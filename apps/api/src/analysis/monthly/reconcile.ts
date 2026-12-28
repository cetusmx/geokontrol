import type { Pool, PoolClient } from 'pg';
import {
  ANALYSIS_MONTHLY_BACKFILL_WAIT_HOURS,
  ANALYSIS_MONTHLY_CLAIM_STALE_MINUTES,
  ANALYSIS_MONTHLY_RECONCILE_BATCH_SIZE,
  ANALYSIS_MONTHLY_RECONCILE_RUN_BUDGET_MS,
  ANALYSIS_MONTHLY_RECONCILE_SERVER_LOCK_KEY,
  ANALYSIS_MONTHLY_RETRY_MAX_ATTEMPTS,
  ANALYSIS_MONTHLY_RETRY_MINUTES,
  type MonthlyCloseReason,
  type ReconcileMonthlyRequest,
  type ReconcileMonthlyResponse,
} from '@geokontrol/core';
import {
  currentMonthLocal,
  monthBoundsLocal,
  periodMonthDate,
  previousMonth,
  retentionStartMonth,
} from '@geokontrol/analysis';
import { buildMonthlyReport } from './builder.js';
import { measurePendingDecisions } from './decision-measure.js';
import {
  loadMonthlySettings,
  type MonthlySettings,
} from './shared.js';

export interface ReconcileMonthlyOptions {
  now?: Date;
  appTimezone?: string;
  env?: Record<string, string | undefined>;
  calculatorVersion?: number;
  batchSize?: number;
  budgetMs?: number;
  staleMinutes?: number;
  log?: (event: Record<string, unknown>) => void;
}

interface QueueRow {
  month: string;
  status: 'pendiente' | 'en_proceso';
  attempts: number;
  next_attempt_at: Date | string;
  started_at: Date | string | null;
  first_deferred_at: Date | string | null;
}

interface TripFactRow {
  status: 'asignado' | 'en_curso' | 'cerrado' | 'cancelado';
  verdict_frozen_at: Date | string | null;
  summary_status: 'pendiente' | 'en_calculo' | 'listo' | null;
  content_frozen_at: Date | string | null;
  fuel_frozen_at: Date | string | null;
  fuel_status: string | null;
  next_attempt_at: Date | string | null;
  attempts: number | string | null;
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function zeroResponse(): ReconcileMonthlyResponse {
  return {
    closed: 0,
    remaining: 0,
    failed: 0,
    decisionsMeasured: 0,
    decisionsNextEvaluated: 0,
  };
}

async function withMonthlyReconcileServerLock<T>(
  pool: Pool,
  onBusy: () => Promise<T> | T,
  run: (lockClient: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let acquired = false;
  let released = false;
  let releaseError: Error | undefined;
  try {
    const lockRes = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS locked',
      [ANALYSIS_MONTHLY_RECONCILE_SERVER_LOCK_KEY],
    );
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
          [ANALYSIS_MONTHLY_RECONCILE_SERVER_LOCK_KEY],
        );
        if (unlockRes.rows[0]?.pg_advisory_unlock !== true) {
          releaseError = new Error(
            'No se pudo liberar el advisory lock de cierre mensual.',
          );
        }
      } catch (error) {
        releaseError = asError(error);
      }
    }
    if (!released) client.release(releaseError);
  }
}

async function loadQueueRows(pool: Pool): Promise<Map<string, QueueRow>> {
  const res = await pool.query<{
    month: string;
    status: 'pendiente' | 'en_proceso';
    attempts: number | string;
    next_attempt_at: Date | string;
    started_at: Date | string | null;
    first_deferred_at: Date | string | null;
  }>(
    `SELECT to_char(period_month, 'YYYY-MM') AS month,
            status, attempts, next_attempt_at, started_at, first_deferred_at
       FROM analysis_monthly_close_queue`,
  );
  const map = new Map<string, QueueRow>();
  for (const row of res.rows) {
    map.set(row.month, {
      month: row.month,
      status: row.status,
      attempts: Number(row.attempts),
      next_attempt_at: row.next_attempt_at,
      started_at: row.started_at,
      first_deferred_at: row.first_deferred_at,
    });
  }
  return map;
}

async function loadTripFacts(pool: Pool, month: string): Promise<TripFactRow[]> {
  const bounds = monthBoundsLocal(month);
  const res = await pool.query<TripFactRow>(
    `SELECT t.status,
            v.frozen_at AS verdict_frozen_at,
            s.status AS summary_status,
            s.content_frozen_at,
            s.fuel_frozen_at,
            s.fuel->>'status' AS fuel_status,
            s.next_attempt_at,
            s.attempts
       FROM trips t
       LEFT JOIN trip_verdicts v ON v.trip_id = t.id
       LEFT JOIN analysis_trip_summaries s ON s.trip_id = t.id
      WHERE t.operational_date >= $1::date
        AND t.operational_date < $2::date`,
    [bounds.periodStartDate, bounds.nextPeriodStartDate],
  );
  return res.rows;
}

function allFrozenAndListo(facts: readonly TripFactRow[]): boolean {
  let openTrips = 0;
  let allTerminalFrozen = true;
  for (const fact of facts) {
    if (fact.status === 'asignado' || fact.status === 'en_curso') {
      openTrips += 1;
      continue;
    }
    const verdictFrozen = fact.verdict_frozen_at !== null;
    const summaryReady =
      fact.summary_status === 'listo' &&
      fact.content_frozen_at !== null &&
      (fact.fuel_frozen_at !== null || fact.fuel_status === 'sin_atribucion');
    if (!verdictFrozen || !summaryReady) {
      allTerminalFrozen = false;
    }
  }
  return openTrips === 0 && allTerminalFrozen;
}

function hasPendingHistoricalSummary(
  facts: readonly TripFactRow[],
  now: Date,
): boolean {
  for (const fact of facts) {
    if (fact.status !== 'cerrado' && fact.status !== 'cancelado') continue;
    if (fact.summary_status === null) return true;
    if (fact.summary_status === 'pendiente' || fact.summary_status === 'en_calculo') {
      const nextAt =
        fact.next_attempt_at === null ? null : new Date(fact.next_attempt_at).getTime();
      const attempts = Number(fact.attempts ?? 0);
      if (
        nextAt === null ||
        nextAt <= now.getTime() ||
        attempts < ANALYSIS_MONTHLY_RETRY_MAX_ATTEMPTS
      ) {
        return true;
      }
    }
  }
  return false;
}

async function discoverCandidateMonths(
  pool: Pool,
  request: ReconcileMonthlyRequest,
  options: {
    now: Date;
    timezone: string;
    env?: Record<string, string | undefined>;
    retentionStart: string;
    queue: Map<string, QueueRow>;
  },
): Promise<string[]> {
  const currentMonth = currentMonthLocal(options.now, options.timezone);
  const reportedRes = await pool.query<{ month: string }>(
    `SELECT to_char(period_month, 'YYYY-MM') AS month FROM analysis_monthly_reports`,
  );
  const reported = new Set(reportedRes.rows.map((row) => row.month));
  if (request.periodMonths !== undefined) {
    return [...new Set(request.periodMonths)]
      .filter(
        (month) =>
          month !== '' &&
          month < currentMonth &&
          month >= options.retentionStart &&
          !reported.has(month),
      )
      .sort((a, b) => b.localeCompare(a));
  }
  const candidates = new Set<string>();
  const previous = previousMonth(currentMonth);
  if (previous >= options.retentionStart) candidates.add(previous);
  const tripMonthsRes = await pool.query<{ month: string }>(
    `SELECT DISTINCT to_char(date_trunc('month', operational_date), 'YYYY-MM') AS month
       FROM trips
      WHERE operational_date >= $1::date
        AND operational_date < $2::date`,
    [periodMonthDate(options.retentionStart), periodMonthDate(currentMonth)],
  );
  for (const row of tripMonthsRes.rows) candidates.add(row.month);
  for (const month of options.queue.keys()) candidates.add(month);
  return [...candidates]
    .filter(
      (month) =>
        month < currentMonth &&
        month >= options.retentionStart &&
        !reported.has(month),
    )
    .sort((a, b) => b.localeCompare(a));
}

function queueIsAvailableForDiscovery(row: QueueRow | undefined, now: Date, staleMinutes: number): boolean {
  if (!row) return true;
  if (row.status === 'pendiente') {
    return new Date(row.next_attempt_at).getTime() <= now.getTime();
  }
  const startedAt = row.started_at === null ? null : new Date(row.started_at).getTime();
  if (startedAt === null) return true;
  return startedAt < now.getTime() - staleMinutes * 60_000;
}

async function eligibleMonth(
  pool: Pool,
  month: string,
  options: {
    now: Date;
    timezone: string;
    settings: MonthlySettings;
  },
): Promise<
  | { eligible: false }
  | { eligible: true; closeReason: MonthlyCloseReason; facts: TripFactRow[] }
> {
  const bounds = monthBoundsLocal(month, options.timezone, options.settings.verdictReconciliationHours);
  if (options.now.getTime() < bounds.nextMonthStartUtc.getTime()) {
    return { eligible: false };
  }
  const facts = await loadTripFacts(pool, month);
  const allFrozen = allFrozenAndListo(facts);
  const deadlinePassed = options.now.getTime() >= bounds.closeDeadlineAt.getTime();
  if (!allFrozen && !deadlinePassed) return { eligible: false };
  const closeReason: MonthlyCloseReason = allFrozen
    ? 'viajes_congelados'
    : 'ventana_vencida';
  return { eligible: true, closeReason, facts };
}

async function upsertQueueDeferred(
  pool: Pool,
  month: string,
  options: {
    now: Date;
    firstDeferredAt: Date | string | null;
    delayMinutes: number;
    lastError: string;
  },
): Promise<void> {
  const firstDeferred =
    options.firstDeferredAt === null
      ? options.now
      : new Date(options.firstDeferredAt);
  const nextAttempt = new Date(options.now.getTime() + options.delayMinutes * 60_000);
  await pool.query(
    `INSERT INTO analysis_monthly_close_queue (
       period_month, status, requested_at, started_at, attempts,
       next_attempt_at, last_error, first_deferred_at
     )
     VALUES ($1::date, 'pendiente', $2, NULL, 0, $3, $4, $5)
     ON CONFLICT (period_month) DO UPDATE
       SET status = 'pendiente',
           started_at = NULL,
           next_attempt_at = $3,
           last_error = $4,
           first_deferred_at = COALESCE(analysis_monthly_close_queue.first_deferred_at, $5)`,
    [
      periodMonthDate(month),
      options.now,
      nextAttempt,
      options.lastError,
      firstDeferred,
    ],
  );
}

async function claimQueue(
  pool: Pool,
  month: string,
  now: Date,
): Promise<void> {
  await pool.query(
    `INSERT INTO analysis_monthly_close_queue (
       period_month, status, requested_at, started_at, attempts, next_attempt_at
     )
     VALUES ($1::date, 'en_proceso', $2, $2, 0, $2)
     ON CONFLICT (period_month) DO UPDATE
       SET status = 'en_proceso',
           started_at = $2,
           last_error = NULL`,
    [periodMonthDate(month), now],
  );
}

async function recordFailure(
  pool: Pool,
  month: string,
  options: { now: Date; attempts: number; message: string },
): Promise<void> {
  const attemptsNew = options.attempts + 1;
  const delay =
    ANALYSIS_MONTHLY_RETRY_MINUTES[
      Math.min(attemptsNew - 1, ANALYSIS_MONTHLY_RETRY_MINUTES.length - 1)
    ] ?? 60;
  const nextAttempt = new Date(options.now.getTime() + delay * 60_000);
  await pool.query(
    `INSERT INTO analysis_monthly_close_queue (
       period_month, status, requested_at, started_at, attempts,
       next_attempt_at, last_error
     )
     VALUES ($1::date, 'pendiente', $2, NULL, $3, $4, $5)
     ON CONFLICT (period_month) DO UPDATE
       SET status = 'pendiente',
           started_at = NULL,
           attempts = $3,
           next_attempt_at = $4,
           last_error = $5`,
    [
      periodMonthDate(month),
      options.now,
      attemptsNew,
      nextAttempt,
      options.message.slice(0, 2000),
    ],
  );
}

export async function reconcileMonthly(
  pool: Pool,
  request: ReconcileMonthlyRequest,
  options: ReconcileMonthlyOptions = {},
): Promise<ReconcileMonthlyResponse> {
  const now = options.now ?? new Date();
  const timezone =
    options.appTimezone ?? process.env.APP_TIMEZONE ?? 'America/Mexico_City';
  const env = options.env ?? process.env;
  const requestedBatchSize = options.batchSize ?? ANALYSIS_MONTHLY_RECONCILE_BATCH_SIZE;
  const batchSize = Math.min(
    Math.max(Number.isFinite(requestedBatchSize) ? Math.trunc(requestedBatchSize) : 3, 1),
    ANALYSIS_MONTHLY_RECONCILE_BATCH_SIZE,
  );
  const budgetMs = options.budgetMs ?? ANALYSIS_MONTHLY_RECONCILE_RUN_BUDGET_MS;
  const staleMinutes = options.staleMinutes ?? ANALYSIS_MONTHLY_CLAIM_STALE_MINUTES;
  const log = options.log ?? (() => undefined);
  const retentionStart = retentionStartMonth(now, timezone, env);

  return withMonthlyReconcileServerLock(
    pool,
    () => zeroResponse(),
    async () => {
      const settings = await loadMonthlySettings(pool);
      const queue = await loadQueueRows(pool);
      const candidateMonths = await discoverCandidateMonths(pool, request, {
        now,
        timezone,
        env,
        retentionStart,
        queue,
      });
      const ordered = [...candidateMonths].sort((a, b) => {
        const aQueue = queueIsAvailableForDiscovery(queue.get(a), now, staleMinutes);
        const bQueue = queueIsAvailableForDiscovery(queue.get(b), now, staleMinutes);
        if (aQueue !== bQueue) return aQueue ? -1 : 1;
        return b.localeCompare(a);
      });
      const startedWall = Date.now();
      let closed = 0;
      let failed = 0;
      let processed = 0;
      let remaining = 0;
      const currentMonth = currentMonthLocal(now, timezone);
      const liveMonth = previousMonth(currentMonth);

      for (let index = 0; index < ordered.length; index += 1) {
        const month = ordered[index]!;
        if (closed >= batchSize && failed >= batchSize) {
          remaining += 1;
          continue;
        }
        if (closed + failed >= batchSize) {
          remaining += 1;
          continue;
        }
        if (Date.now() - startedWall >= budgetMs) {
          remaining += 1;
          continue;
        }
        const queueRow = queue.get(month);
        if (!queueIsAvailableForDiscovery(queueRow, now, staleMinutes)) {
          continue;
        }
        const eligibility = await eligibleMonth(pool, month, {
          now,
          timezone,
          settings,
        });
        if (!eligibility.eligible) continue;

        // Backfill histórico: espera cola E08 hasta 24 h; el mes vivo nunca espera.
        if (
          month < liveMonth &&
          hasPendingHistoricalSummary(eligibility.facts, now)
        ) {
          const firstDeferred = queueRow?.first_deferred_at ?? null;
          const deferredUntil =
            firstDeferred === null
              ? null
              : new Date(firstDeferred).getTime() +
                ANALYSIS_MONTHLY_BACKFILL_WAIT_HOURS * 3_600_000;
          if (deferredUntil === null || now.getTime() < deferredUntil) {
            await upsertQueueDeferred(pool, month, {
              now,
              firstDeferredAt: firstDeferred,
              delayMinutes: 15,
              lastError: 'espera_resumen_e08',
            });
            log({
              level: 'info',
              event: 'analysis_monthly_deferred',
              month,
            });
            continue;
          }
        }

        const andAttempt = queueRow?.attempts ?? 0;
        try {
          await claimQueue(pool, month, now);
          const client = await pool.connect();
          try {
            await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
            const result = await buildMonthlyReport(client, month, {
              now,
              timezone,
              closeReason: eligibility.closeReason,
              settings,
              retentionStartMonth: retentionStart,
            });
            await client.query(
              `DELETE FROM analysis_monthly_close_queue WHERE period_month = $1::date`,
              [periodMonthDate(month)],
            );
            await client.query('COMMIT');
            if (result !== null) {
              closed += 1;
              log({
                event: 'analysis_monthly_closed',
                month,
                closeReason: eligibility.closeReason,
                reportId: result.reportId,
              });
            }
          } catch (error) {
            await client.query('ROLLBACK').catch(() => undefined);
            throw error;
          } finally {
            client.release();
          }
          processed += 1;
        } catch (error) {
          failed += 1;
          const message = errorMessage(error);
          await recordFailure(pool, month, {
            now,
            attempts: andAttempt,
            message,
          });
          log({
            level: 'error',
            event: 'analysis_monthly_failed',
            month,
            attempts: andAttempt + 1,
            message,
          });
        }
      }

      let decisionsMeasured = 0;
      let decisionsNextEvaluated = 0;
      if (request.measureDecisions !== false) {
        try {
          const measured = await measurePendingDecisions(pool, { now, log });
          decisionsMeasured = measured.decisionsMeasured;
          decisionsNextEvaluated = measured.decisionsNextEvaluated;
        } catch (error) {
          log({
            level: 'error',
            event: 'analysis_decisions_measure_failed',
            message: errorMessage(error),
          });
        }
      }

      log({
        level: 'info',
        event: 'analysis_monthly_reconcile_finished',
        closed,
        remaining,
        failed,
        decisionsMeasured,
        decisionsNextEvaluated,
      });
      return {
        closed,
        remaining,
        failed,
        decisionsMeasured,
        decisionsNextEvaluated,
      };
    },
  );
}

export const reconcileMonthlyReports = reconcileMonthly;
