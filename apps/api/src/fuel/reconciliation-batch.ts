import type { Pool } from 'pg';
import {
  FUEL_RECONCILE_BATCH_SIZE,
  FUEL_RECONCILE_RUN_BUDGET_MS,
  type ReconcileFuelRequest,
  type ReconcileFuelResponse,
} from '@geokontrol/core';
import { FuelRouteDeadlineError, resolveFuelRoutingVersion } from '@geokontrol/fuel';
import {
  loadSegmentRowForRecalc,
  readSegmentPieces,
  type FuelOsrmClient,
  type FuelRouteBreaker,
} from './reconciliation-read.js';
import { writeSegmentReconciliation } from './reconciliation-write.js';
import { freezeEligibleSegments } from './reconciliation-freeze.js';
import { createFuelBudget, type FuelBudget } from './reconciliation-budget.js';
import { withFuelReconcileServerLock } from './reconciliation-lock.js';
import type { FuelReconcileLog } from './reconciliation-log.js';

const DEFAULT_OSRM_TIMEOUT_MS = 3_000;

export async function recalculateSegment(
  pool: Pool,
  segmentId: string,
  osrm: FuelOsrmClient,
  options: {
    now?: Date;
    breaker?: FuelRouteBreaker;
    budget?: FuelBudget;
    osrmTimeoutMs?: number;
    routingVersion?: string;
    signalReason?: 'carga' | 'correccion';
    log?: FuelReconcileLog;
  } = {},
): Promise<'recalculated' | 'retried' | 'skipped' | 'abandoned'> {
  const now = options.now ?? new Date();
  const breaker = options.breaker ?? { unavailable: false };
  const budget = options.budget;
  const osrmTimeoutMs = options.osrmTimeoutMs ?? DEFAULT_OSRM_TIMEOUT_MS;
  const routingVersion = resolveFuelRoutingVersion(options.routingVersion);
  const id = segmentId.toLowerCase();

  if (budget?.expired()) return 'abandoned';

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

  let readResult: Awaited<ReturnType<typeof readSegmentPieces>>;
  try {
    readResult = await readSegmentPieces(pool, {
      unitId: initial.unit_id,
      openedAt,
      closedAt,
      osrm,
      breaker,
      budget,
      osrmTimeoutMs,
      routingVersion,
    });
  } catch (error) {
    if (error instanceof FuelRouteDeadlineError) return 'abandoned';
    throw error;
  }
  if (budget?.expired()) return 'abandoned';
  const { pieces, cacheWrites, routeUnavailable } = readResult;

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
    routingVersion,
    signalReason: options.signalReason,
    budget,
    log: options.log,
  });
}

export interface RecalculateSegmentsResult {
  recalculated: number;
  retried: number;
  failed: number;
  /** IDs no procesados porque se agotó el presupuesto (incluye el abandonado). */
  unprocessed: string[];
  /** Tramo en curso que se abandonó sin escribir piezas ni comparación. */
  abandonedSegmentId: string | null;
}

export async function enqueueDeferredRecalc(
  pool: Pool,
  segmentIds: readonly string[],
  reason: 'carga' | 'correccion',
): Promise<void> {
  const unique = [...new Set(segmentIds.map((id) => id.toLowerCase()))];
  for (const segmentId of unique) {
    await upsertRecalcRequest(pool, segmentId, reason, null);
  }
}

async function upsertRecalcRequest(
  pool: Pool,
  segmentId: string,
  reason: 'carga' | 'correccion' | 'reintento_osrm',
  lastError: string | null,
): Promise<void> {
  await pool
    .query(
      `INSERT INTO fuel_segment_recalc_requests (
         segment_id, reason, requested_at, next_attempt_at, attempts, last_error
       )
       SELECT s.id, $2, now(), now(), 0, $3
         FROM fuel_segments s
        WHERE s.id = $1
          AND s.status = 'cerrado'
          AND s.frozen_at IS NULL
       ON CONFLICT (segment_id) DO UPDATE SET
         reason = EXCLUDED.reason,
         requested_at = now(),
         next_attempt_at = now(),
         attempts = 0,
         last_error = EXCLUDED.last_error,
         dead_lettered_at = NULL,
         terminal_reason = NULL`,
      [segmentId, reason, lastError],
    );
}

async function insertRecalcRequestIfAbsent(
  pool: Pool,
  segmentId: string,
  reason: 'reintento_osrm',
): Promise<void> {
  await pool
    .query(
      `INSERT INTO fuel_segment_recalc_requests (
         segment_id, reason, requested_at, next_attempt_at, attempts, last_error
       )
       SELECT s.id, $2, now(), now(), 0, NULL
         FROM fuel_segments s
        WHERE s.id = $1
          AND s.status = 'cerrado'
          AND s.frozen_at IS NULL
       ON CONFLICT (segment_id) DO NOTHING`,
      [segmentId, reason],
    );
}

export async function recalculateSegments(
  pool: Pool,
  segmentIds: string[],
  osrm: FuelOsrmClient,
  options: {
    now?: Date;
    breaker?: FuelRouteBreaker;
    failureReason?: 'carga' | 'correccion';
    budget?: FuelBudget;
    osrmTimeoutMs?: number;
    routingVersion?: string;
    log?: FuelReconcileLog;
  } = {},
): Promise<RecalculateSegmentsResult> {
  const result: RecalculateSegmentsResult = {
    recalculated: 0,
    retried: 0,
    failed: 0,
    unprocessed: [],
    abandonedSegmentId: null,
  };
  const breaker = options.breaker ?? { unavailable: false };
  const now = options.now ?? new Date();
  const budget = options.budget;
  const unique = [...new Set(segmentIds.map((id) => id.toLowerCase()))];
  for (let index = 0; index < unique.length; index += 1) {
    const segmentId = unique[index]!;
    if (budget?.expired()) {
      result.unprocessed = unique.slice(index);
      break;
    }
    try {
      const outcome = await recalculateSegment(pool, segmentId, osrm, {
        now,
        breaker,
        budget,
        osrmTimeoutMs: options.osrmTimeoutMs,
        routingVersion: options.routingVersion,
        signalReason: options.failureReason,
        log: options.log,
      });
      if (outcome === 'recalculated') result.recalculated += 1;
      else if (outcome === 'retried') result.retried += 1;
      else if (outcome === 'abandoned') {
        result.abandonedSegmentId = segmentId;
        result.unprocessed = unique.slice(index);
        break;
      }
    } catch {
      result.failed += 1;
      if (options.failureReason !== undefined) {
        await upsertRecalcRequest(pool, segmentId, options.failureReason, 'recalculo_fallido');
      }
    }
  }
  if (options.failureReason !== undefined && result.unprocessed.length > 0) {
    for (const segmentId of result.unprocessed) {
      await upsertRecalcRequest(pool, segmentId, options.failureReason, null);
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
        AND r.dead_lettered_at IS NULL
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
        AND NOT EXISTS (
          SELECT 1
            FROM fuel_segment_recalc_requests r
           WHERE r.segment_id = s.id
             AND r.dead_lettered_at IS NOT NULL
        )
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
  options: {
    budgetMs?: number;
    osrmTimeoutMs?: number;
    routingVersion?: string;
    log?: FuelReconcileLog;
  } = {},
): Promise<ReconcileFuelResponse> {
  const zero: ReconcileFuelResponse = {
    recalculated: 0,
    retried: 0,
    frozen: 0,
    failed: 0,
  };
  return withFuelReconcileServerLock(
    pool,
    () => zero,
    async () => {
      const budget = createFuelBudget(options.budgetMs ?? FUEL_RECONCILE_RUN_BUDGET_MS);
      const breaker: FuelRouteBreaker = { unavailable: false };
      const explicit = request.segmentIds !== undefined && request.segmentIds.length > 0;
      let segmentIds: string[];
      if (explicit) {
        segmentIds = [...new Set(request.segmentIds!.map((id) => id.toLowerCase()))];
      } else {
        segmentIds = await selectReconcileBatch(pool, now);
      }

      const recalculated = await recalculateSegments(pool, segmentIds, osrm, {
        now,
        breaker,
        budget,
        osrmTimeoutMs: options.osrmTimeoutMs,
        routingVersion: options.routingVersion,
        log: options.log,
      });

      if (explicit && recalculated.unprocessed.length > 0) {
        const abandoned = recalculated.abandonedSegmentId;
        const remaining = abandoned === null
          ? recalculated.unprocessed
          : recalculated.unprocessed.slice(1);
        if (abandoned !== null) {
          // El tramo en curso se abandona sin escribir: su solicitud previa,
          // si existe, se conserva intacta; si no tenía fila, se deja una
          // solicitud de reintento para el siguiente ciclo.
          await insertRecalcRequestIfAbsent(pool, abandoned, 'reintento_osrm');
        }
        for (const segmentId of remaining) {
          await upsertRecalcRequest(pool, segmentId, 'reintento_osrm', null);
        }
      }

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
    },
  );
}
