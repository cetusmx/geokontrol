import { describe, expect, it } from 'vitest';
import {
  createAnalysisMonthlyCaller,
  createAnalysisMonthlyCallerFromEnv,
} from '../src/analysis-monthly-client.js';
import {
  ANALYSIS_MONTHLY_ADVISORY_LOCK_KEY,
  runAnalysisMonthlyCheck,
} from '../src/jobs/analysis-monthly.js';

function createFakePool(options: { locked?: boolean } = {}) {
  const queries: Array<{ sql: string; values: unknown[] }> = [];
  const client = {
    async query<T = Record<string, unknown>>(sql: string, values: unknown[] = []) {
      queries.push({ sql, values });
      const flat = sql.replace(/\s+/g, ' ').trim();
      if (flat.startsWith('SELECT pg_try_advisory_lock')) {
        return { rows: [{ locked: options.locked ?? true }] as T[], rowCount: 1 };
      }
      if (flat.startsWith('SELECT pg_advisory_unlock')) {
        return { rows: [{ pg_advisory_unlock: true }] as T[], rowCount: 1 };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
    release() {
      // sin recursos que liberar
    },
  };
  return { queries, pool: { connect: async () => client } };
}

describe('createAnalysisMonthlyCaller', () => {
  it('posts measureDecisions with the internal token and parses the response counts', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const caller = createAnalysisMonthlyCaller({
      baseUrl: 'http://api:3000/',
      token: 'secreto',
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), init: init ?? {} });
        return new Response(
          JSON.stringify({
            closed: 2,
            remaining: 1,
            failed: 0,
            decisionsMeasured: 3,
            decisionsNextEvaluated: 1,
          }),
          { status: 200 },
        );
      }) as typeof fetch,
    });

    await expect(caller()).resolves.toEqual({
      closed: 2,
      remaining: 1,
      failed: 0,
      decisionsMeasured: 3,
      decisionsNextEvaluated: 1,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('http://api:3000/api/v1/internal/analysis/monthly/reconcile');
    expect(calls[0]!.url).not.toContain('secreto');
    expect(calls[0]!.init.method).toBe('POST');
    expect((calls[0]!.init.headers as Record<string, string>)['X-Internal-Token']).toBe(
      'secreto',
    );
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ measureDecisions: true });
  });

  it('stays disabled without env and rejects invalid responses', async () => {
    expect(createAnalysisMonthlyCallerFromEnv({})).toBeNull();
    expect(createAnalysisMonthlyCallerFromEnv({ API_BASE_URL: 'http://api:3000' })).toBeNull();
    expect(createAnalysisMonthlyCallerFromEnv({ INTERNAL_API_TOKEN: 'x' })).toBeNull();
    expect(
      typeof createAnalysisMonthlyCallerFromEnv({
        API_BASE_URL: 'http://api:3000',
        INTERNAL_API_TOKEN: 'x',
      }),
    ).toBe('function');
    const invalid = createAnalysisMonthlyCaller({
      baseUrl: 'http://api:3000',
      token: 'x',
      fetch: (async () =>
        new Response(JSON.stringify({ closed: -1, remaining: 0, failed: 0 }), {
          status: 200,
        })) as typeof fetch,
    });
    await expect(invalid()).rejects.toThrow(/cuerpo ilegible/);
  });
});

describe('runAnalysisMonthlyCheck', () => {
  it('calls the seam under the local lock and propagates counters', async () => {
    const fake = createFakePool();
    const result = await runAnalysisMonthlyCheck({
      pool: fake.pool,
      caller: async () => ({
        closed: 1,
        remaining: 0,
        failed: 0,
        decisionsMeasured: 0,
        decisionsNextEvaluated: 0,
      }),
    });
    expect(result).toEqual({
      skipped: false,
      called: true,
      closed: 1,
      remaining: 0,
      failed: 0,
      decisionsMeasured: 0,
      decisionsNextEvaluated: 0,
      error: null,
    });
    expect(fake.queries[0]!.values).toEqual([ANALYSIS_MONTHLY_ADVISORY_LOCK_KEY]);
    expect(ANALYSIS_MONTHLY_ADVISORY_LOCK_KEY).toBe(20261229);
  });

  it('skips when the local lock is busy and logs a warning without env', async () => {
    const fake = createFakePool({ locked: false });
    const result = await runAnalysisMonthlyCheck({
      pool: fake.pool,
      caller: async () => ({
        closed: 1,
        remaining: 0,
        failed: 0,
        decisionsMeasured: 0,
        decisionsNextEvaluated: 0,
      }),
    });
    expect(result.skipped).toBe(true);
    expect(result.called).toBe(false);

    const events: Array<Record<string, unknown>> = [];
    const disabled = await runAnalysisMonthlyCheck({
      pool: fake.pool,
      env: {},
      log: (event) => events.push(event),
    });
    expect(disabled.called).toBe(false);
    expect(disabled.skipped).toBe(false);
    expect(events[0]!.event).toBe('analysis_monthly_disabled');
  });

  it('reports a failed call without throwing', async () => {
    const fake = createFakePool();
    const result = await runAnalysisMonthlyCheck({
      pool: fake.pool,
      caller: async () => {
        throw new Error('api caída');
      },
    });
    expect(result.called).toBe(true);
    expect(result.failed).toBe(1);
    expect(result.error).toBe('api caída');
  });
});
