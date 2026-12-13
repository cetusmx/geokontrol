import type { StartTripSignal } from '@geokontrol/telemetry';

/**
 * Costura E05 → E02 desde el `worker` (`AD-26` de E02, `AD-30`).
 *
 * El barrido corre en otro proceso y no puede abrir la transacción del viaje:
 * pide el arranque por el contrato interno con `X-Internal-Token`, igual que lo
 * haría cualquier otro consumidor. Un fallo aquí no revierte el punto —ya está
 * confirmado—; el siguiente punto de la unidad lo reintenta y, si ya no hay
 * siguiente punto, lo recupera el trabajo horario de arranques pendientes
 * (`runPendingStartCheck`, E05-REQ-38).
 */

export interface StartTripNotifierConfig {
  /** Base de la API, por ejemplo `http://api:3000`. */
  baseUrl: string;
  /** `INTERNAL_API_TOKEN`; sin él la costura responde 401. */
  token: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export type StartTripNotifier = (signal: StartTripSignal) => Promise<StartTripOutcome>;

/**
 * Respuesta de la costura: `started` es la confirmación de E02. Un `200` con
 * `started: false` es una llamada correcta que no arrancó nada —viaje de otro
 * día, unidad sin viaje abierto— y el llamador no debe contarla como arranque.
 */
export interface StartTripOutcome {
  started: boolean;
}

const DEFAULT_TIMEOUT_MS = 5000;

export function createStartTripNotifier(config: StartTripNotifierConfig): StartTripNotifier {
  const doFetch = config.fetch ?? fetch;
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const url = `${config.baseUrl.replace(/\/+$/, '')}/api/v1/internal/dispatch/trips/start-by-unit`;

  return async (signal: StartTripSignal): Promise<StartTripOutcome> => {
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
      // El cuerpo es el contrato de la costura: `started` es un booleano y un
      // cuerpo ilegible no es un «no arrancó». Se lanza para que la corrida lo
      // cuente como fallo y lo reintente el siguiente chequeo, en vez de dar por
      // perdido un arranque que quizá sí ocurrió.
      const payload = (await response.json().catch(() => null)) as { started?: unknown } | null;
      if (payload === null || typeof payload.started !== 'boolean') {
        throw new Error('start-by-unit respondió un cuerpo ilegible');
      }
      return { started: payload.started };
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
