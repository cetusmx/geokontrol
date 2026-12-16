import type { Pool } from 'pg';
import {
  FUEL_RECONCILE_BATCH_SIZE,
  type ReconcileFuelRequest,
  type ReconcileFuelResponse,
} from '@geokontrol/core';
import {
  loadSegmentRowForRecalc,
  readSegmentPieces,
  type FuelOsrmClient,
  type FuelRouteBreaker,
} from './reconciliation-read.js';
import { writeSegmentReconciliation } from './reconciliation-write.js';
import { freezeEligibleSegments } from './reconciliation-freeze.js';

export async function recalculateSegment(
  pool: Pool,
  segmentId: string,
  osrm: FuelOsrmClient,
  options: { now?: Date; breaker?: FuelRouteBreaker } = {},
): Promise<'recalculated' | 'retried' | 'skipped'> {
  const now = options.now ?? new Date();
  const breaker = options.breaker ?? { unavailable: false };
  const id = segmentId.toLowerCase();

  // Marca de tiempo de la base para no borrar una solicitud que llegue
  // mientras se consulta OSRM (se preserva para el siguiente ciclo).
  const snapshotRes = await pool.query<{ snapshot: Date | string }>(
    'SELECT now() AS snapshot',
  );
  const signalSnapshotAt = new Date(snapshotRes.rows[0]?.snapshot ?? now);

  // Fase de lectura: sin locks ni transacción abierta durante OSRM (AD-50).
  const initial = await loadSegmentRowForRecalc(pool, id);
  if (!initial) return 'skipped';
  if (initial.frozen_at !== null) return 'skipped';
  if (initial.status !== 'cerrado' || initial.closed_at === null) return 'skipped';
  const initialUpdatedMs = new Date(initial.updated_at).getTime();

  const openedAt = new Date(initial.opened_at);
  const closedAt = new Date(initial.closed_at);
  const openedMs = openedAt.getTime();
  const closedMs = closedAt.getTime();

  const { pieces, cacheWrites, routeUnavailable } = await readSegmentPieces(pool, {
    unitId: initial.unit_id,
    openedAt,
    closedAt,
    osrm,
    breaker,
  });

  // Fase de escritura corta: si otro proceso congeló o cambió el tramo, se
  // respeta lo congelado; si las fronteras cambiaron, se abandona para que la
  // siguiente señal lo recalcule.
  return writeSegmentReconciliation(pool, {
    segmentId: id,
    openedMs,
    closedMs,
    initialUpdatedMs,
    pieces,
    cacheWrites,
    routeUnavailable,
    signalSnapshotAt,
    now,
  });
}

export interface RecalculateSegmentsResult {
  recalculated: number;
  retried: number;
  failed: number;
}

export async function recalculateSegments(
  pool: Pool,
  segmentIds: string[],
  osrm: FuelOsrmClient,
  options: {
    now?: Date;
    breaker?: FuelRouteBreaker;
    failureReason?: 'carga' | 'correccion';
  } = {},
): Promise<RecalculateSegmentsResult> {
  const result: RecalculateSegmentsResult = { recalculated: 0, retried: 0, failed: 0 };
  const breaker = options.breaker ?? { unavailable: false };
  const now = options.now ?? new Date();
  const unique = [...new Set(segmentIds.map((id) => id.toLowerCase()))];
  for (const segmentId of unique) {
    try {
      const outcome = await recalculateSegment(pool, segmentId, osrm, { now, breaker });
      if (outcome === 'recalculated') result.recalculated += 1;
      else if (outcome === 'retried') result.retried += 1;
    } catch {
      result.failed += 1;
      if (options.failureReason !== undefined) {
        await pool
          .query(
            `INSERT INTO fuel_segment_recalc_requests (
               segment_id, reason, requested_at, next_attempt_at, attempts, last_error
             )
             VALUES ($1, $2, now(), now(), 0, 'recalculo_fallido')
             ON CONFLICT (segment_id) DO UPDATE SET
               reason = EXCLUDED.reason,
               requested_at = now(),
               next_attempt_at = now(),
               attempts = 0,
               last_error = EXCLUDED.last_error`,
            [segmentId, options.failureReason],
          )
          .catch(() => undefined);
      }
    }
  }
  return result;
}

async function selectReconcileBatch(pool: Pool, now: Date): Promise<string[]> {
  const due = await pool.query<{ segment_id: string }>(
    `SELECT r.segment_id
       FROM fuel_segment_recalc_requests r
       JOIN fuel_segments s ON s.id = r.segment_id
      WHERE r.next_attempt_at <= $1
        AND s.status = 'cerrado'
        AND s.frozen_at IS NULL
      ORDER BY r.next_attempt_at ASC, r.segment_id ASC
      LIMIT $2`,
    [now, FUEL_RECONCILE_BATCH_SIZE],
  );
  const ids = due.rows.map((row) => row.segment_id);
  const remaining = FUEL_RECONCILE_BATCH_SIZE - ids.length;
  if (remaining <= 0) return ids;
  const backfill = await pool.query<{ id: string }>(
    `SELECT s.id
       FROM fuel_segments s
      WHERE s.status = 'cerrado'
        AND s.frozen_at IS NULL
        AND s.calculated_at IS NULL
        AND NOT (s.id = ANY($1::uuid[]))
      ORDER BY s.closed_at ASC, s.id ASC
      LIMIT $2`,
    [ids, remaining],
  );
  for (const row of backfill.rows) ids.push(row.id);
  return ids;
}

export async function reconcileFuel(
  pool: Pool,
  osrm: FuelOsrmClient,
  request: ReconcileFuelRequest,
  now = new Date(),
): Promise<ReconcileFuelResponse> {
  const breaker: FuelRouteBreaker = { unavailable: false };
  let segmentIds: string[];
  if (request.segmentIds !== undefined && request.segmentIds.length > 0) {
    segmentIds = [...new Set(request.segmentIds.map((id) => id.toLowerCase()))];
  } else {
    segmentIds = await selectReconcileBatch(pool, now);
  }

  const recalculated = await recalculateSegments(pool, segmentIds, osrm, {
    now,
    breaker,
  });
  let frozen = 0;
  let freezeFailed = 0;
  if (request.includeFreeze !== false) {
    const freezeResult = await freezeEligibleSegments(pool, now);
    frozen = freezeResult.frozen;
    freezeFailed = freezeResult.failed;
  }
  return {
    recalculated: recalculated.recalculated,
    retried: recalculated.retried,
    frozen,
    failed: recalculated.failed + freezeFailed,
  };
}
