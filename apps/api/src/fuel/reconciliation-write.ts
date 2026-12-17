import type { Pool } from 'pg';
import {
  FUEL_GAP_RETRY_MAX_MINUTES,
  FUEL_GAP_RETRY_MINUTES,
  formatFuelDecimalCents,
  type FuelSegmentCompleteness,
  type FuelSegmentReason,
} from '@geokontrol/core';
import {
  computeSegmentComparison,
  distributeAttribution,
  FuelRouteDeadlineError,
  loadCents,
  type ComputedSegmentComparison,
  type FuelGapCacheWrite,
} from '@geokontrol/fuel';
import { withTransaction, type DbClient } from '../db.js';
import type { FuelBudget } from './reconciliation-budget.js';
import {
  loadSegmentRowForRecalc,
  type ComputedPiece,
} from './reconciliation-read.js';

export async function insertComparisonVersion(
  client: DbClient,
  input: {
    segmentId: string;
    liters: string;
    distanceM: number;
    completeness: FuelSegmentCompleteness;
    reasons: readonly FuelSegmentReason[];
    referenceL100km: string | null;
    evaluatedAt: Date;
  },
): Promise<ComputedSegmentComparison> {
  const versionRes = await client.query<{ max: number | string }>(
    `SELECT COALESCE(MAX(version), 0) AS max
       FROM fuel_segment_comparisons
      WHERE segment_id = $1`,
    [input.segmentId],
  );
  const nextVersion = Number(versionRes.rows[0]?.max ?? 0) + 1;
  await client.query(
    `UPDATE fuel_segment_comparisons
        SET is_current = false
      WHERE segment_id = $1 AND is_current`,
    [input.segmentId],
  );
  const comparison = computeSegmentComparison({
    liters: input.liters,
    distanceM: input.distanceM,
    completeness: input.completeness,
    incompleteReasons: input.reasons,
    referenceL100km: input.referenceL100km,
  });
  await client.query(
    `INSERT INTO fuel_segment_comparisons (
       segment_id, version, evaluated_at, reference_l100km, consumption_l100km,
       deviation_pct, is_complete, incomplete_reasons, is_current
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, true)`,
    [
      input.segmentId,
      nextVersion,
      input.evaluatedAt,
      comparison.referenceL100km,
      comparison.consumptionL100km,
      comparison.deviationPct,
      comparison.isComplete,
      JSON.stringify(comparison.incompleteReasons),
    ],
  );
  return comparison;
}

function retryDelayMinutes(attempts: number): number {
  const index = Math.min(Math.max(attempts - 1, 0), FUEL_GAP_RETRY_MINUTES.length - 1);
  return Math.min(FUEL_GAP_RETRY_MINUTES[index]!, FUEL_GAP_RETRY_MAX_MINUTES);
}

export interface WriteSegmentReconciliationInput {
  segmentId: string;
  openedMs: number;
  closedMs: number;
  initialUpdatedMs: number;
  pieces: readonly ComputedPiece[];
  cacheWrites: Map<string, FuelGapCacheWrite>;
  routeUnavailable: boolean;
  signalSnapshotAt: Date;
  now: Date;
  budget?: FuelBudget;
}

// Fase de escritura corta: si otro proceso congeló o cambió el tramo, se
// respeta lo congelado; si las fronteras cambiaron, se abandona para que la
// siguiente señal lo recalcule.
export async function writeSegmentReconciliation(
  pool: Pool,
  input: WriteSegmentReconciliationInput,
): Promise<'recalculated' | 'retried' | 'skipped' | 'abandoned'> {
  const { openedMs, closedMs, initialUpdatedMs, pieces, cacheWrites, routeUnavailable } = input;
  const { signalSnapshotAt, now, budget } = input;
  const failIfBudgetExpired = (): void => {
    if (budget?.expired()) throw new FuelRouteDeadlineError();
  };
  try {
    return await withTransaction(pool, async (client) => {
      const locked = await loadSegmentRowForRecalc(client, input.segmentId, true);
      if (!locked) return 'skipped';
      if (locked.frozen_at !== null) return 'skipped';
      if (locked.status !== 'cerrado' || locked.closed_at === null) return 'skipped';
      if (
        new Date(locked.opened_at).getTime() !== openedMs ||
        new Date(locked.closed_at).getTime() !== closedMs ||
        new Date(locked.updated_at).getTime() !== initialUpdatedMs
      ) {
        return 'skipped';
      }
      failIfBudgetExpired();

      const totalObserved = pieces.reduce((sum, piece) => sum + piece.distanceObservedM, 0);
    const totalEstimated = pieces.reduce((sum, piece) => sum + piece.distanceEstimatedM, 0);
    const totalDistance = totalObserved + totalEstimated;
    const reasons: FuelSegmentReason[] = [];
    if (pieces.length === 0) {
      reasons.push({ code: 'sin_viajes', tripId: null, detail: null });
    } else {
      if (totalDistance === 0) {
        reasons.push({ code: 'sin_km', tripId: null, detail: null });
      }
      for (const piece of pieces) {
        if (piece.verdict === 'incompleto') {
          reasons.push({ code: 'viaje_incompleto', tripId: piece.tripId, detail: null });
        } else if (piece.verdict === 'excluido') {
          reasons.push({ code: 'viaje_excluido', tripId: piece.tripId, detail: null });
        } else if (piece.verdict === null) {
          reasons.push({ code: 'viaje_sin_veredicto', tripId: piece.tripId, detail: null });
        }
      }
      for (const piece of pieces) {
        if (piece.unestimatedGaps.length > 0) {
          reasons.push({ code: 'hueco_sin_estimar', tripId: piece.tripId, detail: null });
        }
      }
    }
    const completeness: FuelSegmentCompleteness =
      reasons.length === 0 ? 'completo' : 'incompleto';

    const totals = loadCents(locked.liters, locked.cost_mxn);
    const attributed = distributeAttribution(
      totals.litersCents,
      totals.costCents,
      pieces.map((piece) => ({
        tripId: piece.tripId,
        portion: piece.portion,
        distanceM: piece.distanceM,
      })),
    );
    const pieceByKey = new Map(
      pieces.map((piece) => [`${piece.tripId}|${piece.portion}`, piece]),
    );
    const calculatedAt = now;

    await client.query(`DELETE FROM fuel_segment_trips WHERE segment_id = $1`, [locked.id]);
    for (const row of attributed) {
      const piece = pieceByKey.get(`${row.tripId}|${row.portion}`)!;
      await client.query(
        `INSERT INTO fuel_segment_trips (
           segment_id, trip_id, portion,
           distance_observed_m, distance_estimated_m, distance_m,
           estimated_gaps, unestimated_gaps, verdict,
           share_ratio, liters_attributed, cost_mxn_attributed,
           attribution_kind, calculated_at
         )
         VALUES (
           $1, $2, $3,
           $4, $5, $6,
           $7::jsonb, $8::jsonb, $9,
           $10, $11, $12,
           'reparto_del_tramo', $13
         )`,
        [
          locked.id,
          row.tripId,
          row.portion,
          piece.distanceObservedM,
          piece.distanceEstimatedM,
          piece.distanceM,
          JSON.stringify(piece.estimatedGaps),
          JSON.stringify(piece.unestimatedGaps),
          piece.verdict,
          row.shareRatio,
          formatFuelDecimalCents(row.litersCents),
          formatFuelDecimalCents(row.costCents),
          calculatedAt,
        ],
      );
    }

    await client.query(
      `UPDATE fuel_segments
          SET observed_distance_m = $2,
              estimated_distance_m = $3,
              distance_m = $4,
              completeness = $5,
              incomplete_reasons = $6::jsonb,
              calculated_at = $7,
              updated_at = now()
        WHERE id = $1 AND frozen_at IS NULL`,
      [
        locked.id,
        totalObserved,
        totalEstimated,
        totalDistance,
        completeness,
        JSON.stringify(reasons),
        calculatedAt,
      ],
    );

    await insertComparisonVersion(client, {
      segmentId: locked.id,
      liters: locked.liters,
      distanceM: totalDistance,
      completeness,
      reasons,
      referenceL100km: locked.fuel_reference_l100km,
      evaluatedAt: calculatedAt,
    });

    for (const write of cacheWrites.values()) {
      await client.query(
        `INSERT INTO fuel_gap_estimates (
           from_point_id, from_origin_time, to_point_id, to_origin_time,
           from_lat, from_lng, to_lat, to_lng, outcome, distance_m, estimated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (from_point_id, from_origin_time, to_point_id, to_origin_time)
         DO UPDATE SET
           outcome = EXCLUDED.outcome,
           distance_m = EXCLUDED.distance_m,
           estimated_at = EXCLUDED.estimated_at`,
        [
          write.fromPointId,
          write.fromOriginTime,
          write.toPointId,
          write.toOriginTime,
          write.fromLat,
          write.fromLng,
          write.toLat,
          write.toLng,
          write.outcome,
          write.distanceMeters,
          calculatedAt,
        ],
      );
    }

      failIfBudgetExpired();
      const existingRequest = await client.query<{ attempts: number | string }>(
        `SELECT attempts
           FROM fuel_segment_recalc_requests
          WHERE segment_id = $1
          FOR UPDATE`,
        [locked.id],
      );
      if (routeUnavailable) {
        const previousAttempts = Number(existingRequest.rows[0]?.attempts ?? 0);
        const attempts = previousAttempts + 1;
        const waitMinutes = retryDelayMinutes(attempts);
        const nextAttemptAt = new Date(now.getTime() + waitMinutes * 60_000);
        await client.query(
          `INSERT INTO fuel_segment_recalc_requests (
             segment_id, reason, requested_at, next_attempt_at, attempts, last_error
           )
           VALUES ($1, 'reintento_osrm', $2, $3, $4, 'ruteo_no_disponible')
           ON CONFLICT (segment_id) DO UPDATE SET
             reason = EXCLUDED.reason,
             requested_at = EXCLUDED.requested_at,
             next_attempt_at = EXCLUDED.next_attempt_at,
             attempts = EXCLUDED.attempts,
             last_error = EXCLUDED.last_error`,
          [locked.id, now, nextAttemptAt, attempts],
        );
        failIfBudgetExpired();
        return 'retried';
      }
      await client.query(
        `DELETE FROM fuel_segment_recalc_requests
          WHERE segment_id = $1
            AND requested_at <= $2`,
        [locked.id, signalSnapshotAt],
      );
      failIfBudgetExpired();
      return 'recalculated';
    });
  } catch (error) {
    if (error instanceof FuelRouteDeadlineError) return 'abandoned';
    throw error;
  }
}
