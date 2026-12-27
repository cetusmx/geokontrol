import type { ReconcileMonthlyResponse } from '@geokontrol/core';

export interface AnalysisMonthlyCallerConfig {
  baseUrl: string;
  token: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  measureDecisions?: boolean;
}

export type AnalysisMonthlyCaller = () => Promise<ReconcileMonthlyResponse>;

const DEFAULT_TIMEOUT_MS = 15_000;

function parseCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return -1;
  return Math.trunc(value);
}

export function createAnalysisMonthlyCaller(
  config: AnalysisMonthlyCallerConfig,
): AnalysisMonthlyCaller {
  const doFetch = config.fetch ?? fetch;
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const url = `${config.baseUrl.replace(/\/+$/, '')}/api/v1/internal/analysis/monthly/reconcile`;
  const measureDecisions = config.measureDecisions ?? true;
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
        body: JSON.stringify({ measureDecisions }),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`analysis monthly reconcile respondió ${response.status}`);
      }
      const payload = (await response.json().catch(() => null)) as {
        closed?: unknown;
        remaining?: unknown;
        failed?: unknown;
        decisionsMeasured?: unknown;
        decisionsNextEvaluated?: unknown;
      } | null;
      if (payload === null || typeof payload !== 'object') {
        throw new Error('analysis monthly reconcile respondió un cuerpo ilegible');
      }
      const closed = parseCount(payload.closed);
      const remaining = parseCount(payload.remaining);
      const failed = parseCount(payload.failed);
      const decisionsMeasured = parseCount(payload.decisionsMeasured);
      const decisionsNextEvaluated = parseCount(payload.decisionsNextEvaluated);
      if (
        closed < 0 ||
        remaining < 0 ||
        failed < 0 ||
        decisionsMeasured < 0 ||
        decisionsNextEvaluated < 0
      ) {
        throw new Error('analysis monthly reconcile respondió un cuerpo ilegible');
      }
      return {
        closed,
        remaining,
        failed,
        decisionsMeasured,
        decisionsNextEvaluated,
      };
    } finally {
      clearTimeout(timer);
    }
  };
}

export function createAnalysisMonthlyCallerFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl?: typeof fetch,
): AnalysisMonthlyCaller | null {
  const baseUrl = env.API_BASE_URL;
  const token = env.INTERNAL_API_TOKEN;
  if (!baseUrl || !token) return null;
  return createAnalysisMonthlyCaller({ baseUrl, token, fetch: fetchImpl });
}
