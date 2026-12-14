import { freezeDueVerdicts, withTransactionOnClient } from '@geokontrol/telemetry';
import { withAdvisoryLock, type DailyPool } from './advisory-lock.js';

/** Clave del congelamiento de veredictos: una sola corrida a la vez. */
export const VERDICT_FREEZE_ADVISORY_LOCK_KEY = 20_261_218;

export interface VerdictFreezeOptions {
  pool: DailyPool;
  now?: Date;
  log?: (event: Record<string, unknown>) => void;
}

export interface VerdictFreezeResult {
  skipped: boolean;
  frozen: number;
}

/**
 * Congela los veredictos cuya ventana de reconciliación venció (`E05-REQ-59`).
 *
 * Es el único camino que cierra la ventana: después de congelar, un punto
 * atrasado entra a la historia pero el juicio ya no cambia, porque el juicio
 * guardado con su umbral es el que se compara en los reportes (`INV-9`).
 */
export async function runVerdictFreezeCheck(
  options: VerdictFreezeOptions,
): Promise<VerdictFreezeResult> {
  const now = options.now ?? new Date();
  const log = options.log ?? (() => undefined);
  const result: VerdictFreezeResult = { skipped: false, frozen: 0 };

  const outcome = await withAdvisoryLock({
    pool: options.pool,
    key: VERDICT_FREEZE_ADVISORY_LOCK_KEY,
    busyEvent: 'telemetry_verdict_freeze_skipped',
    log,
    run: async (client) => {
      const frozen = await withTransactionOnClient(client, (tx) =>
        freezeDueVerdicts(tx, { now }),
      );
      result.frozen = frozen.length;
      log({ event: 'telemetry_verdict_freeze_finished', frozen: result.frozen });
      return result;
    },
  });
  if (!outcome.acquired) return { ...result, skipped: true };
  return outcome.value;
}
