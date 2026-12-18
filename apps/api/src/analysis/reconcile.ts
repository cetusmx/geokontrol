import type { Pool, PoolClient } from 'pg';
import {
  ANALYSIS_CLAIM_STALE_MINUTES,
  ANALYSIS_RECONCILE_BATCH_SIZE,
  ANALYSIS_RECONCILE_RUN_BUDGET_MS,
  ANALYSIS_RECONCILE_SERVER_LOCK_KEY,
  ANALYSIS_RETRY_MAX_ATTEMPTS,
  ANALYSIS_RETRY_MINUTES,
  ANALYSIS_SUMMARY_CALCULATOR_VERSION,
  computeAnalysisRetention,
  type ReconcileAnalysisRequest,
  type ReconcileAnalysisResponse,
} from '@geokontrol/core';
import { computeAnalysisSummary, persistAnalysisSummary } from './builder.js';

interface ClaimedRow {
  trip_id: string;
  started_version: string | number;
  request_version: string | number;
  attempts: number | string;
}

export interface ReconcileAnalysisOptions {
  now?: Date;
  appTimezone?: string;
  env?: Record<string, string | undefined>;
  calculatorVersion?: number;
  batchSize?: number;
  budgetMs?: number;
  staleMinutes?: number;
  log?: (event: Record<string, unknown>) => void;
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * Autoridad single-flight del reconciliador de análisis (`AD-69`):
 * `pg_try_advisory_lock(ANALYSIS_RECONCILE_SERVER_LOCK_KEY)` en una conexión
 * dedicada; si está ocupado responde con contadores en cero.
 */
export async function withAnalysisReconcileServerLock<T>(
  pool: Pool,
  onBusy: () => Promise<T> | T,
  run: (lockClient: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let acquired = false;
  let released = false;
  let releaseError: Error | undefined;
  try {
    let lockRes: { rows: Array<{ locked: boolean }> };
    try {
      lockRes = await client.query<{ locked: boolean }>(
        'SELECT pg_try_advisory_lock($1) AS locked',
        [ANALYSIS_RECONCILE_SERVER_LOCK_KEY],
      );
    } catch (error) {
      releaseError = asError(error);
      throw error;
    }
    acquired = lockRes.rows[0]?.locked === true;
    if (!acquired) {
      client.release();
      released = true;
      return await onBusy();
    }
    return await run(client);
  } finally {
    if (acquired) {
      try {
        const unlockRes = await client.query<{ pg_advisory_unlock: boolean }>(
          'SELECT pg_advisory_unlock($1)',
          [ANALYSIS_RECONCILE_SERVER_LOCK_KEY],
        );
        if (unlockRes.rows[0]?.pg_advisory_unlock !== true) {
          releaseError = new Error(
            'No se pudo liberar el advisory lock de reconciliación de análisis.',
          );
        }
      } catch (error) {
        releaseError = asError(error);
      }
    }
    if (!released) client.release(releaseError);
  }
}

const ENQUEUE_UPSERT_SQL = `INSERT INTO analysis_trip_summaries (
   trip_id, status, requested_at, requested_reason, request_version,
   started_at, started_version, next_attempt_at, last_error
 )
 SELECT t.id, 'pendiente', $3::timestamptz, $2, 1, NULL, NULL, $3::timestamptz, NULL
   FROM trips t
  WHERE t.id = ANY($1::uuid[])
    AND t.status IN ('cerrado', 'cancelado')
 ON CONFLICT (trip_id) DO UPDATE
   SET status = 'pendiente',
       requested_at = $3::timestamptz,
       requested_reason = EXCLUDED.requested_reason,
       request_version = analysis_trip_summaries.request_version + 1,
       started_at = NULL,
       started_version = NULL,
       next_attempt_at = $3::timestamptz,
       last_error = NULL
 WHERE analysis_trip_summaries.content_frozen_at IS NULL
    OR analysis_trip_summaries.fuel_frozen_at IS NULL
 RETURNING trip_id`;

export async function enqueueAnalysisSummary(
  pool: Pool,
  tripId: string,
  reason: 'cierre' | 'cancelacion' | 'veredicto' | 'puntos' | 'combustible' | 'backfill' | 'version',
  now: Date = new Date(),
): Promise<string | null> {
  const ids = await enqueueAnalysisSummaries(pool, [tripId], reason, now);
  return ids[0] ?? null;
}

export async function enqueueAnalysisSummaries(
  pool: Pool,
  tripIds: readonly string[],
  reason: 'cierre' | 'cancelacion' | 'veredicto' | 'puntos' | 'combustible' | 'backfill' | 'version',
  now: Date = new Date(),
): Promise<string[]> {
  if (tripIds.length === 0) return [];
  const res = await pool.query<{ trip_id: string }>(ENQUEUE_UPSERT_SQL, [
    [...new Set(tripIds)],
    reason,
    now,
  ]);
  return res.rows.map((row) => row.trip_id);
}

async function enqueueBackfill(
  pool: Pool,
  retentionStartDate: string,
  calculatorVersion: number,
  now: Date,
): Promise<number> {
  const res = await pool.query<{ trip_id: string }>(
    `INSERT INTO analysis_trip_summaries (
       trip_id, status, requested_at, requested_reason, request_version,
       started_at, started_version, next_attempt_at, last_error
     )
     SELECT t.id, 'pendiente', $3::timestamptz, 'backfill', 1, NULL, NULL, $3::timestamptz, NULL
       FROM trips t
       LEFT JOIN analysis_trip_summaries s ON s.trip_id = t.id
      WHERE t.status IN ('cerrado', 'cancelado')
        AND t.operational_date >= $1::date
        AND (
          s.trip_id IS NULL
          OR (
            s.calculator_version < $2
            AND (s.content_frozen_at IS NULL OR s.fuel_frozen_at IS NULL)
          )
        )
     ON CONFLICT (trip_id) DO UPDATE
       SET status = 'pendiente',
           requested_at = $3::timestamptz,
           requested_reason = 'backfill',
           request_version = analysis_trip_summaries.request_version + 1,
           started_at = NULL,
           started_version = NULL,
           next_attempt_at = $3::timestamptz,
           last_error = NULL
     WHERE analysis_trip_summaries.status = 'listo'
       AND (
         analysis_trip_summaries.content_frozen_at IS NULL
         OR analysis_trip_summaries.fuel_frozen_at IS NULL
       )
     RETURNING trip_id`,
    [retentionStartDate, calculatorVersion, now],
  );
  return res.rows.length;
}

async function claimBatch(
  pool: Pool,
  options: {
    now: Date;
    staleMinutes: number;
    limit: number;
    tripIds: string[] | null;
  },
): Promise<ClaimedRow[]> {
  const res = await pool.query<ClaimedRow>(
    `WITH candidates AS (
       SELECT trip_id
         FROM analysis_trip_summaries
        WHERE (
                (status = 'pendiente' AND next_attempt_at <= $1)
                OR (
                  status = 'en_calculo'
                  AND started_at < $1::timestamptz - ($2::int * interval '1 minute')
                )
              )
          AND ($3::uuid[] IS NULL OR trip_id = ANY($3::uuid[]))
        ORDER BY next_attempt_at ASC, trip_id ASC
        LIMIT $4
        FOR UPDATE SKIP LOCKED
     )
     UPDATE analysis_trip_summaries s
        SET status = 'en_calculo',
            started_at = $1,
            started_version = s.request_version
       FROM candidates c
      WHERE s.trip_id = c.trip_id
      RETURNING s.trip_id, s.started_version, s.request_version, s.attempts`,
    [options.now, options.staleMinutes, options.tripIds, options.limit],
  );
  return res.rows;
}

async function releaseUnprocessed(
  pool: Pool,
  tripIds: readonly string[],
): Promise<void> {
  if (tripIds.length === 0) return;
  await pool.query(
    `UPDATE analysis_trip_summaries
        SET status = 'pendiente',
            started_at = NULL,
            started_version = NULL
      WHERE trip_id = ANY($1::uuid[])
        AND status = 'en_calculo'`,
    [tripIds],
  );
}

async function countRemaining(pool: Pool): Promise<number> {
  const res = await pool.query<{ total: string }>(
    `SELECT count(*)::text AS total
       FROM analysis_trip_summaries
      WHERE status IN ('pendiente', 'en_calculo')`,
  );
  return Number(res.rows[0]?.total ?? '0');
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function reconcileAnalysis(
  pool: Pool,
  request: ReconcileAnalysisRequest,
  options: ReconcileAnalysisOptions = {},
): Promise<ReconcileAnalysisResponse> {
  const now = options.now ?? new Date();
  const appTimezone =
    options.appTimezone ?? process.env.APP_TIMEZONE ?? 'America/Mexico_City';
  const calculatorVersion =
    options.calculatorVersion ?? ANALYSIS_SUMMARY_CALCULATOR_VERSION;
  const requestedBatchSize = options.batchSize ?? ANALYSIS_RECONCILE_BATCH_SIZE;
  const finiteBatchSize = Number.isFinite(requestedBatchSize)
    ? Math.trunc(requestedBatchSize)
    : ANALYSIS_RECONCILE_BATCH_SIZE;
  const batchSize = Math.min(
    Math.max(finiteBatchSize, 1),
    ANALYSIS_RECONCILE_BATCH_SIZE,
  );
  const budgetMs = options.budgetMs ?? ANALYSIS_RECONCILE_RUN_BUDGET_MS;
  const staleMinutes = options.staleMinutes ?? ANALYSIS_CLAIM_STALE_MINUTES;
  const log = options.log ?? (() => undefined);

  return withAnalysisReconcileServerLock(
    pool,
    () => ({ processed: 0, remaining: 0, failed: 0, backfillEnqueued: 0 }),
    async () => {
      let backfillEnqueued = 0;
      if (request.tripIds !== undefined && request.tripIds.length > 0) {
        await enqueueAnalysisSummaries(pool, request.tripIds, 'backfill', now);
      }
      if (request.includeBackfill === true) {
        const retention = computeAnalysisRetention(now, appTimezone, options.env ?? process.env);
        backfillEnqueued = await enqueueBackfill(
          pool,
          retention.startDate,
          calculatorVersion,
          now,
        );
      }

      const claimed = await claimBatch(pool, {
        now,
        staleMinutes,
        limit: batchSize,
        tripIds: request.tripIds ?? null,
      });

      const startedWall = Date.now();
      let processed = 0;
      let failed = 0;

      for (let index = 0; index < claimed.length; index += 1) {
        if (Date.now() - startedWall >= budgetMs) {
          await releaseUnprocessed(
            pool,
            claimed.slice(index).map((row) => row.trip_id),
          );
          break;
        }
        const row = claimed[index]!;
        try {
          const computed = await computeAnalysisSummary(pool, row.trip_id, {
            now,
            calculatorVersion,
          });
          if (computed === null) {
            throw new Error('El viaje no es un viaje pasado cerrado o cancelado.');
          }
          await persistAnalysisSummary(pool, computed, {
            startedVersion: row.started_version,
            now,
          });
          processed += 1;
        } catch (error) {
          failed += 1;
          const attemptsNew = Number(row.attempts ?? 0) + 1;
          const delayMinutes =
            ANALYSIS_RETRY_MINUTES[
              Math.min(attemptsNew - 1, ANALYSIS_RETRY_MINUTES.length - 1)
            ] ?? 60;
          const exhausted = attemptsNew >= ANALYSIS_RETRY_MAX_ATTEMPTS;
          const nextAttemptAt = exhausted
            ? new Date('9999-12-31T00:00:00.000Z')
            : new Date(now.getTime() + delayMinutes * 60_000);
          const message = errorMessage(error);
          const updated = await pool.query<{ trip_id: string }>(
            `UPDATE analysis_trip_summaries
                SET status = 'pendiente',
                    started_at = NULL,
                    started_version = NULL,
                    attempts = attempts + 1,
                    last_error = $2,
                    next_attempt_at = $3
              WHERE trip_id = $1
                AND status = 'en_calculo'
                AND started_version = $4::bigint
              RETURNING trip_id`,
            [row.trip_id, message, nextAttemptAt, row.started_version],
          );
          if ((updated.rowCount ?? 0) > 0) {
            log({
              level: 'error',
              event: exhausted
                ? 'analysis_reconcile_exhausted'
                : 'analysis_reconcile_failed',
              tripId: row.trip_id,
              attempts: attemptsNew,
              message,
            });
          }
        }
      }

      const remaining = await countRemaining(pool);
      return { processed, remaining, failed, backfillEnqueued };
    },
  );
}

/** Alias de arquitectura para la reconciliación interna. */
export const reconcileAnalysisSummary = reconcileAnalysis;
