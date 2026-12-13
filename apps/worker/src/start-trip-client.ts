import type { StartTripSignal } from '@geokontrol/telemetry';

/**
 * Costura E05 → E02 desde el `worker` (`AD-26` de E02, `AD-30`).
 *
 * El barrido corre en otro proceso y no puede abrir la transacción del viaje:
 * pide el arranque por el contrato interno con `X-Internal-Token`, igual que lo
 * haría cualquier otro consumidor. Un fallo aquí no revierte el punto —ya está
 * confirmado— y el siguiente punto de la unidad vuelve a intentarlo.
 */

export interface StartTripNotifierConfig {
  /** Base de la API, por ejemplo `http://api:3000`. */
  baseUrl: string;
  /** `INTERNAL_API_TOKEN`; sin él la costura responde 401. */
  token: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export type StartTripNotifier = (signal: StartTripSignal) => Promise<void>;

const DEFAULT_TIMEOUT_MS = 5000;

export function createStartTripNotifier(config: StartTripNotifierConfig): StartTripNotifier {
  const doFetch = config.fetch ?? fetch;
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const url = `${config.baseUrl.replace(/\/+$/, '')}/api/v1/internal/dispatch/trips/start-by-unit`;

  return async (signal: StartTripSignal): Promise<void> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await doFetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          // El token nunca viaja en la URL (AD-40).
          'X-Internal-Token': config.token,
        },
        body: JSON.stringify({
          unitId: signal.unitId,
          occurredAt: signal.occurredAt.toISOString(),
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`start-by-unit respondió ${response.status}`);
      }
    } finally {
      clearTimeout(timer);
    }
  };
}

/** Sin URL o sin token no hay costura: el barrido sigue y no arranca viajes. */
export function createStartTripNotifierFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl?: typeof fetch,
): StartTripNotifier | null {
  const baseUrl = env.API_BASE_URL;
  const token = env.INTERNAL_API_TOKEN;
  if (!baseUrl || !token) return null;
  return createStartTripNotifier({ baseUrl, token, fetch: fetchImpl });
}
