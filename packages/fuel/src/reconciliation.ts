import {
  FUEL_GAP_MAX_ATTEMPTS,
  FUEL_GAP_RETRY_MAX_MINUTES,
  FUEL_GAP_RETRY_MINUTES,
} from '@geokontrol/core';

export const DEFAULT_FUEL_ROUTING_VERSION = 'v1';

/**
 * Versión vigente de la caché de huecos (`AD-57`): vacío o ausente usa `v1`.
 */
export function resolveFuelRoutingVersion(raw: string | null | undefined): string {
  const value = raw?.trim();
  return value !== undefined && value.length > 0 ? value : DEFAULT_FUEL_ROUTING_VERSION;
}

export interface FuelGapRetryDecision {
  attempts: number;
  waitMinutes: number | null;
  deadLetter: boolean;
}

/**
 * Decide el siguiente estado de la cola ante `ruteo_no_disponible`
 * (`AD-57`): esperas 15/30/60 y dead-letter terminal en el cuarto fallo
 * consecutivo (inicial más tres reintentos).
 */
export function decideFuelGapRetry(
  previousAttempts: number,
  alreadyDeadLettered = false,
): FuelGapRetryDecision {
  if (alreadyDeadLettered) {
    return { attempts: FUEL_GAP_MAX_ATTEMPTS, waitMinutes: null, deadLetter: true };
  }
  const normalized = Number.isFinite(previousAttempts)
    ? Math.max(0, Math.floor(previousAttempts))
    : 0;
  const attempts = Math.min(normalized + 1, FUEL_GAP_MAX_ATTEMPTS);
  if (attempts >= FUEL_GAP_MAX_ATTEMPTS) {
    return { attempts: FUEL_GAP_MAX_ATTEMPTS, waitMinutes: null, deadLetter: true };
  }
  const index = Math.min(attempts - 1, FUEL_GAP_RETRY_MINUTES.length - 1);
  const waitMinutes = Math.min(FUEL_GAP_RETRY_MINUTES[index]!, FUEL_GAP_RETRY_MAX_MINUTES);
  return { attempts, waitMinutes, deadLetter: false };
}

export interface FuelReconciliationQueryable {
  query<T = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[]; rowCount?: number | null }>;
}

/**
 * Gancho posterior al recálculo del veredicto de un punto atrasado
 * (`E04-REQ-53`, `AD-50`): coalesce una solicitud `punto_atrasado` por tramo
 * cerrado no congelado de la unidad cuyo intervalo y un viaje contienen la hora
 * del punto. Se llama en la misma transacción que el veredicto. Una señal nueva
 * limpia el estado dead-letter y reinicia `attempts` (`AD-57`).
 */
export async function enqueueFuelRecalcForPoint(
  client: FuelReconciliationQueryable,
  options: { unitId: string; originTime: Date },
): Promise<number> {
  const result = await client.query(
    `INSERT INTO fuel_segment_recalc_requests (
       segment_id, reason, requested_at, next_attempt_at, attempts, last_error
     )
     SELECT DISTINCT s.id, 'punto_atrasado', now(), now(), 0, NULL
       FROM fuel_segments s
       JOIN trips t ON t.unit_id = s.unit_id
      WHERE s.unit_id = $1
        AND s.status = 'cerrado'
        AND s.frozen_at IS NULL
        AND s.opened_at <= $2
        AND s.closed_at > $2
        AND t.status <> 'cancelado'
        AND t.started_at IS NOT NULL
        AND t.started_at <= $2
        AND (t.closed_at IS NULL OR t.closed_at >= $2)
        AND (
          (t.started_at >= s.opened_at AND t.started_at < s.closed_at)
          OR (t.started_at < s.opened_at AND (t.closed_at IS NULL OR t.closed_at > s.opened_at))
        )
     ON CONFLICT (segment_id) DO UPDATE SET
       reason = EXCLUDED.reason,
       requested_at = now(),
       next_attempt_at = now(),
       attempts = 0,
       last_error = NULL,
       dead_lettered_at = NULL,
       terminal_reason = NULL`,
    [options.unitId, options.originTime],
  );
  return result.rowCount ?? 0;
}
