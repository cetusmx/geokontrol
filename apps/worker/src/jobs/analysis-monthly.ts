import { ANALYSIS_MONTHLY_RECONCILE_ADVISORY_LOCK_KEY } from '@geokontrol/core';
import {
  createAnalysisMonthlyCallerFromEnv,
  type AnalysisMonthlyCaller,
} from '../analysis-monthly-client.js';
import { withAdvisoryLock, type DailyPool } from './advisory-lock.js';

/** Clave del trabajo local de cierre mensual (no colisiona con E04/E07/E08). */
export const ANALYSIS_MONTHLY_ADVISORY_LOCK_KEY =
  ANALYSIS_MONTHLY_RECONCILE_ADVISORY_LOCK_KEY;

export interface AnalysisMonthlyOptions {
  pool: DailyPool;
  caller?: AnalysisMonthlyCaller | null;
  env?: NodeJS.ProcessEnv;
  fetch?: typeof fetch;
  log?: (event: Record<string, unknown>) => void;
}

export interface AnalysisMonthlyResult {
  skipped: boolean;
  called: boolean;
  closed: number;
  remaining: number;
  failed: number;
  decisionsMeasured: number;
  decisionsNextEvaluated: number;
  error: string | null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Trabajo `analysis-monthly` (`E06-REQ-16`, `AD-105`): cada 600 s bajo lock
 * local llama a la costura interna con `measureDecisions: true`; sin URL o
 * token solo registra advertencia y no llama. Sin aritmética ni OSRM.
 */
export async function runAnalysisMonthlyCheck(
  options: AnalysisMonthlyOptions,
): Promise<AnalysisMonthlyResult> {
  const log = options.log ?? (() => undefined);
  const baseResult: AnalysisMonthlyResult = {
    skipped: false,
    called: false,
    closed: 0,
    remaining: 0,
    failed: 0,
    decisionsMeasured: 0,
    decisionsNextEvaluated: 0,
    error: null,
  };
  const caller =
    options.caller !== undefined
      ? options.caller
      : createAnalysisMonthlyCallerFromEnv(options.env ?? process.env, options.fetch);
  if (caller === null) {
    log({
      level: 'warn',
      event: 'analysis_monthly_disabled',
      message:
        'API_BASE_URL o INTERNAL_API_TOKEN sin configurar; el cierre mensual de análisis no corre.',
    });
    return baseResult;
  }
  const outcome = await withAdvisoryLock({
    pool: options.pool,
    key: ANALYSIS_MONTHLY_ADVISORY_LOCK_KEY,
    busyEvent: 'analysis_monthly_skipped',
    log,
    run: async () => {
      const result: AnalysisMonthlyResult = { ...baseResult };
      try {
        const response = await caller();
        result.called = true;
        result.closed = response.closed;
        result.remaining = response.remaining;
        result.failed = response.failed;
        result.decisionsMeasured = response.decisionsMeasured;
        result.decisionsNextEvaluated = response.decisionsNextEvaluated;
        log({
          event: 'analysis_monthly_finished',
          closed: result.closed,
          remaining: result.remaining,
          failed: result.failed,
          decisionsMeasured: result.decisionsMeasured,
          decisionsNextEvaluated: result.decisionsNextEvaluated,
        });
      } catch (error) {
        result.called = true;
        result.failed = 1;
        result.error = errorMessage(error);
        log({
          level: 'error',
          event: 'analysis_monthly_failed',
          message: result.error,
        });
      }
      return result;
    },
  });
  if (!outcome.acquired) return { ...baseResult, skipped: true };
  return outcome.value;
}
