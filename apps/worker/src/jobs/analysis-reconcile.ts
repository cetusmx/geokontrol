import {
  createAnalysisReconcileCallerFromEnv,
  type AnalysisReconcileCaller,
} from '../analysis-reconcile-client.js';
import { withAdvisoryLock, type DailyPool } from './advisory-lock.js';

/** Clave del trabajo local de análisis: una sola corrida a la vez por worker. */
export const ANALYSIS_RECONCILE_ADVISORY_LOCK_KEY = 20_261_222;

export interface AnalysisReconcileOptions {
  pool: DailyPool;
  /** Si se omite, se lee de `API_BASE_URL` e `INTERNAL_API_TOKEN`. */
  caller?: AnalysisReconcileCaller | null;
  env?: NodeJS.ProcessEnv;
  fetch?: typeof fetch;
  log?: (event: Record<string, unknown>) => void;
}

export interface AnalysisReconcileResult {
  skipped: boolean;
  called: boolean;
  processed: number;
  remaining: number;
  failed: number;
  backfillEnqueued: number;
  error: string | null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Trabajo `analysis-reconcile` (`AD-69`, `E08-REQ-58`, `E08-REQ-59`): llama
 * cada 60 s a la costura interna con `includeBackfill: true` bajo el lock
 * local. Sin URL o token solo registra advertencia y no llama.
 */
export async function runAnalysisReconcileCheck(
  options: AnalysisReconcileOptions,
): Promise<AnalysisReconcileResult> {
  const log = options.log ?? (() => undefined);
  const baseResult: AnalysisReconcileResult = {
    skipped: false,
    called: false,
    processed: 0,
    remaining: 0,
    failed: 0,
    backfillEnqueued: 0,
    error: null,
  };

  const caller =
    options.caller !== undefined
      ? options.caller
      : createAnalysisReconcileCallerFromEnv(options.env ?? process.env, options.fetch);
  if (caller === null) {
    log({
      level: 'warn',
      event: 'analysis_reconcile_disabled',
      message:
        'API_BASE_URL o INTERNAL_API_TOKEN sin configurar; la reconciliación de análisis no corre.',
    });
    return baseResult;
  }

  const outcome = await withAdvisoryLock({
    pool: options.pool,
    key: ANALYSIS_RECONCILE_ADVISORY_LOCK_KEY,
    busyEvent: 'analysis_reconcile_skipped',
    log,
    run: async () => {
      const result: AnalysisReconcileResult = { ...baseResult };
      try {
        const response = await caller();
        result.called = true;
        result.processed = response.processed;
        result.remaining = response.remaining;
        result.failed = response.failed;
        result.backfillEnqueued = response.backfillEnqueued;
        log({
          event: 'analysis_reconcile_finished',
          processed: result.processed,
          remaining: result.remaining,
          failed: result.failed,
          backfillEnqueued: result.backfillEnqueued,
        });
      } catch (error) {
        result.called = true;
        result.failed = 1;
        result.error = errorMessage(error);
        log({
          level: 'error',
          event: 'analysis_reconcile_failed',
          message: result.error,
        });
      }
      return result;
    },
  });
  if (!outcome.acquired) return { ...baseResult, skipped: true };
  return outcome.value;
}
