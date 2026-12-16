import type { ReconcileFuelResponse } from '@geokontrol/core';

/**
 * Costura E04 desde el `worker`: pide a la API reconciliar la cola de tramos y
 * congelar los elegibles con `X-Internal-Token`, sin OSRM en el worker
 * (`AD-49`, `AD-50`).
 */
export interface FuelReconcileCallerConfig {
  baseUrl: string;
  token: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export type FuelReconcileCaller = () => Promise<ReconcileFuelResponse>;

const DEFAULT_TIMEOUT_MS = 10_000;

function parseCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return -1;
  return Math.trunc(value);
}

export function createFuelReconcileCaller(
  config: FuelReconcileCallerConfig,
): FuelReconcileCaller {
  const doFetch = config.fetch ?? fetch;
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const url = `${config.baseUrl.replace(/\/+$/, '')}/api/v1/internal/fuel/reconcile`;

  return async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await doFetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Token': config.token,
        },
        body: JSON.stringify({}),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`fuel reconcile respondió ${response.status}`);
      }
      const payload = (await response.json().catch(() => null)) as {
        recalculated?: unknown;
        retried?: unknown;
        frozen?: unknown;
        failed?: unknown;
      } | null;
      if (payload === null || typeof payload !== 'object') {
        throw new Error('fuel reconcile respondió un cuerpo ilegible');
      }
      const recalculated = parseCount(payload.recalculated);
      const retried = parseCount(payload.retried);
      const frozen = parseCount(payload.frozen);
      const failed = parseCount(payload.failed);
      if (recalculated < 0 || retried < 0 || frozen < 0 || failed < 0) {
        throw new Error('fuel reconcile respondió un cuerpo ilegible');
      }
      return { recalculated, retried, frozen, failed };
    } finally {
      clearTimeout(timer);
    }
  };
}

export function createFuelReconcileCallerFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl?: typeof fetch,
): FuelReconcileCaller | null {
  const baseUrl = env.API_BASE_URL;
  const token = env.INTERNAL_API_TOKEN;
  if (!baseUrl || !token) return null;
  return createFuelReconcileCaller({ baseUrl, token, fetch: fetchImpl });
}
