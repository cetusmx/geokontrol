import type { Pool } from 'pg';
import {
  formatFuelDecimalCents,
  type FuelSegmentCompleteness,
  type FuelSegmentReason,
} from '@geokontrol/core';
import {
  computeSegmentComparison,
  decideFuelGapRetry,
  distributeAttribution,
  FuelRouteDeadlineError,
  loadCents,
  resolveFuelRoutingVersion,
  type ComputedSegmentComparison,
  type FuelGapCacheWrite,
} from '@geokontrol/fuel';
import { withTransaction, type DbClient } from '../db.js';
import type { FuelBudget } from './reconciliation-budget.js';
import { defaultFuelReconcileLog, type FuelReconcileLog } from './reconciliation-log.js';
import {
  loadSegmentRowForRecalc,
  type ComputedPiece,
} from './reconciliation-read.js';

interface CurrentComparisonRow {
  reference_l100km: string | null;
  consumption_l100km: string | null;
  deviation_pct: string | null;
  is_complete: boolean;
  incomplete_reasons: unknown;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) =>
      left < right ? -1 : left > right ? 1 : 0,
    );
    return `{${entries
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function comparisonMatchesCurrent(
  comparison: ComputedSegmentComparison,
  current: CurrentComparisonRow,
): boolean {
  return (
    current.is_complete === comparison.isComplete &&
    current.reference_l100km === comparison.referenceL100km &&
    current.consumption_l100km === comparison.consumptionL100km &&
    current.deviation_pct === comparison.deviationPct &&
    canonicalJson(current.incomplete_reasons) === canonicalJson(comparison.incompleteReasons)
  );
}

async function loadCurrentComparison(
  client: DbClient,
  segmentId: string,
): Promise<CurrentComparisonRow | null> {
  const currentRes = await client.query<CurrentComparisonRow>(
    `SELECT reference_l100km, consumption_l100km, deviation_pct,
            is_complete, incomplete_reasons
       FROM fuel_segment_comparisons
      WHERE segment_id = $1 AND is_current`,
    [segmentId],
  );
  return currentRes.rows[0] ?? null;
}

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
    comparison?: ComputedSegmentComparison;
    skipIfCurrentMatches?: boolean;
  },
): Promise<ComputedSegmentComparison> {
  const comparison =
    input.comparison ??
    computeSegmentComparison({
      liters: input.liters,
      distanceM: input.distanceM,
      completeness: input.completeness,
      incompleteReasons: input.reasons,
      referenceL100km: input.referenceL100km,
    });
  if (input.skipIfCurrentMatches === true) {
    const current = await loadCurrentComparison(client, input.segmentId);
    if (current && comparisonMatchesCurrent(comparison, current)) {
      return comparison;
    }
  }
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
  routingVersion?: string;
  signalReason?: 'carga' | 'correccion';
  budget?: FuelBudget;
  log?: FuelReconcileLog;
}

// Fase de escritura corta: si otro proceso congeló o cambió el tramo, se
// respeta lo congelado; si las fronteras cambiaron, se abandona para que la
// siguiente señal lo recalcule.
export async function writeSegmentReconciliation(
  pool: Pool,
  input: WriteSegmentReconciliationInput,
): Promise<'recalculated' | 'retried' | 'skipped' | 'abandoned'> {
  const {
    openedMs,
    closedMs,
    initialUpdatedMs,
    pieces,
    cacheWrites,
    routeUnavailable,
  } = input;
  const { signalSnapshotAt, now, budget } = input;
  const routingVersion = resolveFuelRoutingVersion(input.routingVersion);
  const failIfBudgetExpired = (): void => {
    if (budget?.expired()) throw new FuelRouteDeadlineError();
  };
  let deadLetterEvent: {
    segmentId: string;
    attempts: number;
    terminalReason: 'ruteo_no_disponible';
  } | null = null;
  try {
    const outcome = await withTransaction(pool, async (client) => {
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

    const calculatedAt = now;
    const comparison = computeSegmentComparison({
      liters: locked.liters,
      distanceM: totalDistance,
      completeness,
      incompleteReasons: reasons,
      referenceL100km: locked.fuel_reference_l100km,
    });
    const currentComparison = routeUnavailable
      ? await loadCurrentComparison(client, locked.id)
      : null;
    const skipOperationalWrite =
      routeUnavailable &&
      currentComparison !== null &&
      comparisonMatchesCurrent(comparison, currentComparison);

    if (!skipOperationalWrite) {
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
        comparison,
      });
    }

    for (const write of cacheWrites.values()) {
      await client.query(
        `INSERT INTO fuel_gap_estimates (
           routing_version, from_point_id, from_origin_time, to_point_id, to_origin_time,
           from_lat, from_lng, to_lat, to_lng, outcome, distance_m, estimated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (
           routing_version, from_point_id, from_origin_time, to_point_id, to_origin_time
         )
         DO UPDATE SET
           outcome = EXCLUDED.outcome,
           distance_m = EXCLUDED.distance_m,
           estimated_at = EXCLUDED.estimated_at`,
        [
          routingVersion,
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
      const existingRequest = await client.query<{
        reason: string;
        requested_at: Date | string;
        attempts: number | string;
        dead_lettered_at: Date | string | null;
      }>(
        `SELECT reason, requested_at, attempts, dead_lettered_at
           FROM fuel_segment_recalc_requests
          WHERE segment_id = $1
          FOR UPDATE`,
        [locked.id],
      );
      const existing = existingRequest.rows[0];
      const hasNewerSignal =
        existing !== undefined &&
        new Date(existing.requested_at).getTime() > signalSnapshotAt.getTime();
      if (routeUnavailable) {
        if (!hasNewerSignal) {
          const alreadyDeadLettered =
            input.signalReason === undefined &&
            existing?.dead_lettered_at !== undefined &&
            existing.dead_lettered_at !== null;
          const previousAttempts =
            input.signalReason !== undefined ? 0 : Number(existing?.attempts ?? 0);
          const decision = decideFuelGapRetry(previousAttempts, alreadyDeadLettered);
          if (decision.deadLetter) {
            const deadLetteredAt =
              alreadyDeadLettered && existing?.dead_lettered_at
                ? new Date(existing.dead_lettered_at)
                : now;
            const nextAttemptAt = deadLetteredAt;
            await client.query(
              `INSERT INTO fuel_segment_recalc_requests (
                 segment_id, reason, requested_at, next_attempt_at, attempts, last_error,
                 dead_lettered_at, terminal_reason
               )
               VALUES ($1, 'reintento_osrm', $2, $3, $4, 'ruteo_no_disponible', $5, $6)
               ON CONFLICT (segment_id) DO UPDATE SET
                 reason = EXCLUDED.reason,
                 requested_at = EXCLUDED.requested_at,
                 next_attempt_at = EXCLUDED.next_attempt_at,
                 attempts = EXCLUDED.attempts,
                 last_error = EXCLUDED.last_error,
                 dead_lettered_at = EXCLUDED.dead_lettered_at,
                 terminal_reason = EXCLUDED.terminal_reason`,
              [
                locked.id,
                now,
                nextAttemptAt,
                decision.attempts,
                deadLetteredAt,
                'ruteo_no_disponible',
              ],
            );
            if (!alreadyDeadLettered) {
              deadLetterEvent = {
                segmentId: locked.id,
                attempts: decision.attempts,
                terminalReason: 'ruteo_no_disponible',
              };
            }
          } else {
            const waitMinutes = decision.waitMinutes ?? 0;
            const nextAttemptAt = new Date(now.getTime() + waitMinutes * 60_000);
            await client.query(
              `INSERT INTO fuel_segment_recalc_requests (
                 segment_id, reason, requested_at, next_attempt_at, attempts, last_error,
                 dead_lettered_at, terminal_reason
               )
               VALUES ($1, 'reintento_osrm', $2, $3, $4, 'ruteo_no_disponible', NULL, NULL)
               ON CONFLICT (segment_id) DO UPDATE SET
                 reason = EXCLUDED.reason,
                 requested_at = EXCLUDED.requested_at,
                 next_attempt_at = EXCLUDED.next_attempt_at,
                 attempts = EXCLUDED.attempts,
                 last_error = EXCLUDED.last_error,
                 dead_lettered_at = NULL,
                 terminal_reason = NULL`,
              [locked.id, now, nextAttemptAt, decision.attempts],
            );
          }
        }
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
    const deadLetter = deadLetterEvent as {
      segmentId: string;
      attempts: number;
      terminalReason: 'ruteo_no_disponible';
    } | null;
    if (deadLetter !== null) {
      const emit = input.log ?? defaultFuelReconcileLog;
      try {
        emit({
          event: 'fuel_reconcile_dead_letter',
          segmentId: deadLetter.segmentId,
          attempts: deadLetter.attempts,
          terminalReason: deadLetter.terminalReason,
        });
      } catch {
        // Un logger que falla no revierte ni cambia el resultado ya confirmado.
      }
    }
    return outcome;
  } catch (error) {
    if (error instanceof FuelRouteDeadlineError) return 'abandoned';
    throw error;
  }
}
