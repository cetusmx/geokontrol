import type { ReconcileAnalysisResponse } from '@geokontrol/core';

/**
 * Costura E08 desde el `worker`: pide a la API reconciliar resúmenes
 * materializados con `X-Internal-Token`, sin OSRM en el worker (`AD-69`).
 */
export interface AnalysisReconcileCallerConfig {
  baseUrl: string;
  token: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  includeBackfill?: boolean;
}

export type AnalysisReconcileCaller = () => Promise<ReconcileAnalysisResponse>;

const DEFAULT_TIMEOUT_MS = 10_000;

function parseCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return -1;
  return Math.trunc(value);
}

export function createAnalysisReconcileCaller(
  config: AnalysisReconcileCallerConfig,
): AnalysisReconcileCaller {
  const doFetch = config.fetch ?? fetch;
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const url = `${config.baseUrl.replace(/\/+$/, '')}/api/v1/internal/analysis/reconcile`;
  const includeBackfill = config.includeBackfill ?? true;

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
        body: JSON.stringify({ includeBackfill }),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`analysis reconcile respondió ${response.status}`);
      }
      const payload = (await response.json().catch(() => null)) as {
        processed?: unknown;
        remaining?: unknown;
        failed?: unknown;
        backfillEnqueued?: unknown;
      } | null;
      if (payload === null || typeof payload !== 'object') {
        throw new Error('analysis reconcile respondió un cuerpo ilegible');
      }
      const processed = parseCount(payload.processed);
      const remaining = parseCount(payload.remaining);
      const failed = parseCount(payload.failed);
      const backfillEnqueued = parseCount(payload.backfillEnqueued);
      if (
        processed < 0 ||
        remaining < 0 ||
        failed < 0 ||
        backfillEnqueued < 0
      ) {
        throw new Error('analysis reconcile respondió un cuerpo ilegible');
      }
      return { processed, remaining, failed, backfillEnqueued };
    } finally {
      clearTimeout(timer);
    }
  };
}

export function createAnalysisReconcileCallerFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl?: typeof fetch,
): AnalysisReconcileCaller | null {
  const baseUrl = env.API_BASE_URL;
  const token = env.INTERNAL_API_TOKEN;
  if (!baseUrl || !token) return null;
  return createAnalysisReconcileCaller({ baseUrl, token, fetch: fetchImpl });
}
