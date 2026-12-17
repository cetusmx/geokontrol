import type { Pool } from 'pg';
import type { FuelSegmentCompleteness, FuelSegmentReason } from '@geokontrol/core';
import { loadTrackingSettings } from '@geokontrol/telemetry';
import { withTransaction, type DbClient } from '../db.js';
import { parseJsonArray } from './shared.js';
import {
  loadSegmentRowForRecalc,
  type SegmentRecalcRow,
} from './reconciliation-read.js';
import { insertComparisonVersion } from './reconciliation-write.js';

async function segmentFreezeEligible(
  client: DbClient,
  segment: SegmentRecalcRow,
  reconciliationHours: number,
  now: Date,
): Promise<boolean> {
  if (segment.status !== 'cerrado' || segment.frozen_at !== null || segment.closed_at === null) {
    return false;
  }
  const pending = await client.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1
         FROM fuel_segment_recalc_requests
        WHERE segment_id = $1
          AND dead_lettered_at IS NULL
     ) AS exists`,
    [segment.id],
  );
  if (pending.rows[0]?.exists === true) return false;

  const pieces = await client.query<{ total: number | string; unfrozen: number | string }>(
    `SELECT COUNT(*) AS total,
            COUNT(*) FILTER (
              WHERE v.trip_id IS NULL OR v.frozen_at IS NULL
            ) AS unfrozen
       FROM fuel_segment_trips st
       LEFT JOIN trip_verdicts v ON v.trip_id = st.trip_id
      WHERE st.segment_id = $1`,
    [segment.id],
  );
  const total = Number(pieces.rows[0]?.total ?? 0);
  const unfrozen = Number(pieces.rows[0]?.unfrozen ?? 0);
  if (total > 0) return unfrozen === 0;

  const overlappingTrips = await client.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1
         FROM trips t
        WHERE t.unit_id = $1
          AND t.status <> 'cancelado'
          AND t.started_at IS NOT NULL
          AND (
            (t.started_at >= $2 AND t.started_at < $3)
            OR (t.started_at < $2 AND (t.closed_at IS NULL OR t.closed_at > $2))
          )
     ) AS exists`,
    [segment.unit_id, new Date(segment.opened_at), new Date(segment.closed_at)],
  );
  if (overlappingTrips.rows[0]?.exists === true) return false;

  const closedMs = new Date(segment.closed_at).getTime();
  return closedMs <= now.getTime() - reconciliationHours * 3_600_000;
}

export async function freezeEligibleSegments(
  pool: Pool,
  now = new Date(),
): Promise<{ frozen: number; failed: number }> {
  const settings = await loadTrackingSettings(pool);
  const hours = settings.verdictReconciliationHours;
  const candidateRes = await pool.query<{ id: string }>(
    `SELECT s.id
       FROM fuel_segments s
      WHERE s.status = 'cerrado'
        AND s.frozen_at IS NULL
        AND NOT EXISTS (
          SELECT 1
            FROM fuel_segment_recalc_requests r
           WHERE r.segment_id = s.id
             AND r.dead_lettered_at IS NULL
        )
        AND (
          (
            EXISTS (SELECT 1 FROM fuel_segment_trips st WHERE st.segment_id = s.id)
            AND NOT EXISTS (
              SELECT 1
                FROM fuel_segment_trips st
                LEFT JOIN trip_verdicts v ON v.trip_id = st.trip_id
               WHERE st.segment_id = s.id
                 AND (v.trip_id IS NULL OR v.frozen_at IS NULL)
            )
          )
          OR (
            NOT EXISTS (SELECT 1 FROM fuel_segment_trips st WHERE st.segment_id = s.id)
            AND s.closed_at <= $1::timestamptz - ($2::int * interval '1 hour')
            AND NOT EXISTS (
              SELECT 1
                FROM trips t
               WHERE t.unit_id = s.unit_id
                 AND t.status <> 'cancelado'
                 AND t.started_at IS NOT NULL
                 AND (
                   (t.started_at >= s.opened_at AND t.started_at < s.closed_at)
                   OR (t.started_at < s.opened_at AND (t.closed_at IS NULL OR t.closed_at > s.opened_at))
                 )
            )
          )
        )
      ORDER BY s.closed_at ASC, s.id ASC`,
    [now, hours],
  );

  let frozen = 0;
  let failed = 0;
  for (const candidate of candidateRes.rows) {
    try {
      const didFreeze = await withTransaction(pool, async (client) => {
        const segment = await loadSegmentRowForRecalc(client, candidate.id, true);
        if (!segment) return false;
        if (!(await segmentFreezeEligible(client, segment, hours, now))) return false;

        const storedReasons = parseJsonArray<FuelSegmentReason>(segment.incomplete_reasons);
        const effectiveCompleteness: FuelSegmentCompleteness =
          segment.completeness === 'sin_calcular' ? 'incompleto' : segment.completeness;
        const reasons =
          segment.completeness === 'sin_calcular' && storedReasons.length === 0
            ? [{ code: 'sin_viajes' as const, tripId: null, detail: null }]
            : storedReasons;
        const closedAt = new Date(segment.closed_at!);
        const frozenAt = closedAt.getTime() > now.getTime() ? closedAt : now;
        if (segment.completeness === 'sin_calcular') {
          await client.query(
            `UPDATE fuel_segments
                SET completeness = $2,
                    incomplete_reasons = $3::jsonb,
                    calculated_at = COALESCE(calculated_at, $4),
                    updated_at = now()
              WHERE id = $1`,
            [segment.id, effectiveCompleteness, JSON.stringify(reasons), frozenAt],
          );
        }
        await insertComparisonVersion(client, {
          segmentId: segment.id,
          liters: segment.liters,
          distanceM: Number(segment.distance_m),
          completeness: effectiveCompleteness,
          reasons,
          referenceL100km: segment.fuel_reference_l100km,
          evaluatedAt: frozenAt,
        });
        const updated = await client.query(
          `UPDATE fuel_segments
              SET frozen_at = $2,
                  updated_at = now()
            WHERE id = $1
              AND frozen_at IS NULL`,
          [segment.id, frozenAt],
        );
        return (updated.rowCount ?? 0) > 0;
      });
      if (didFreeze) frozen += 1;
    } catch {
      failed += 1;
    }
  }
  return { frozen, failed };
}
