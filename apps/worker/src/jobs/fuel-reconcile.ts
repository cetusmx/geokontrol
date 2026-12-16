import {
  createFuelReconcileCallerFromEnv,
  type FuelReconcileCaller,
} from '../fuel-reconcile-client.js';
import { withAdvisoryLock, type DailyPool } from './advisory-lock.js';

/** Clave del trabajo de reconciliación de combustible: una sola corrida a la vez. */
export const FUEL_RECONCILE_ADVISORY_LOCK_KEY = 20_261_219;

export interface FuelReconcileOptions {
  pool: DailyPool;
  /** Si se omite, se lee de `API_BASE_URL` e `INTERNAL_API_TOKEN`. */
  caller?: FuelReconcileCaller | null;
  env?: NodeJS.ProcessEnv;
  fetch?: typeof fetch;
  now?: Date;
  log?: (event: Record<string, unknown>) => void;
}

export interface FuelReconcileResult {
  skipped: boolean;
  called: boolean;
  recalculated: number;
  retried: number;
  frozen: number;
  failed: number;
  error: string | null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Trabajo `fuel-reconcile` (`AD-49`, `AD-50`, `E04-REQ-53`..`E04-REQ-55`):
 * cada cinco minutos llama a `POST /api/v1/internal/fuel/reconcile` con `{}`
 * bajo el advisory lock. Sin URL o token solo registra la advertencia y no
 * llama; un fallo de la API deja la cola en la base para el siguiente ciclo.
 */
export async function runFuelReconcileCheck(
  options: FuelReconcileOptions,
): Promise<FuelReconcileResult> {
  const log = options.log ?? (() => undefined);
  const baseResult: FuelReconcileResult = {
    skipped: false,
    called: false,
    recalculated: 0,
    retried: 0,
    frozen: 0,
    failed: 0,
    error: null,
  };

  const caller =
    options.caller !== undefined
      ? options.caller
      : createFuelReconcileCallerFromEnv(options.env ?? process.env, options.fetch);
  if (caller === null) {
    log({
      level: 'warn',
      event: 'fuel_reconcile_disabled',
      message:
        'API_BASE_URL o INTERNAL_API_TOKEN sin configurar; la reconciliación de combustible no corre.',
    });
    return baseResult;
  }

  const outcome = await withAdvisoryLock({
    pool: options.pool,
    key: FUEL_RECONCILE_ADVISORY_LOCK_KEY,
    busyEvent: 'fuel_reconcile_skipped',
    log,
    run: async () => {
      const result: FuelReconcileResult = { ...baseResult };
      try {
        const response = await caller();
        result.called = true;
        result.recalculated = response.recalculated;
        result.retried = response.retried;
        result.frozen = response.frozen;
        result.failed = response.failed;
        log({
          event: 'fuel_reconcile_finished',
          recalculated: result.recalculated,
          retried: result.retried,
          frozen: result.frozen,
          failed: result.failed,
        });
      } catch (error) {
        result.called = true;
        result.failed = 1;
        result.error = errorMessage(error);
        log({
          level: 'error',
          event: 'fuel_reconcile_failed',
          message: result.error,
        });
      }
      return result;
    },
  });
  if (!outcome.acquired) return { ...baseResult, skipped: true };
  return outcome.value;
}
