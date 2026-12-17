import { describe, expect, it } from 'vitest';
import {
  createAnalysisReconcileCaller,
  createAnalysisReconcileCallerFromEnv,
} from '../src/analysis-reconcile-client.js';
import {
  ANALYSIS_RECONCILE_ADVISORY_LOCK_KEY,
  runAnalysisReconcileCheck,
} from '../src/jobs/analysis-reconcile.js';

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
  return {
    queries,
    pool: { connect: async () => client },
  };
}

describe('createAnalysisReconcileCaller', () => {
  it('posts includeBackfill with the internal token and parses the response counts', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const caller = createAnalysisReconcileCaller({
      baseUrl: 'http://api:3000/',
      token: 'secreto',
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), init: init ?? {} });
        return new Response(
          JSON.stringify({ processed: 2, remaining: 5, failed: 0, backfillEnqueued: 3 }),
          { status: 200 },
        );
      }) as typeof fetch,
    });

    await expect(caller()).resolves.toEqual({
      processed: 2,
      remaining: 5,
      failed: 0,
      backfillEnqueued: 3,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('http://api:3000/api/v1/internal/analysis/reconcile');
    expect(calls[0]!.url).not.toContain('secreto');
    expect(calls[0]!.init.method).toBe('POST');
    expect((calls[0]!.init.headers as Record<string, string>)['X-Internal-Token']).toBe(
      'secreto',
    );
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ includeBackfill: true });
  });

  it('stays disabled without base url or token and throws on invalid responses', async () => {
    expect(createAnalysisReconcileCallerFromEnv({})).toBeNull();
    expect(createAnalysisReconcileCallerFromEnv({ API_BASE_URL: 'http://api:3000' })).toBeNull();
    expect(createAnalysisReconcileCallerFromEnv({ INTERNAL_API_TOKEN: 'x' })).toBeNull();
    expect(
      typeof createAnalysisReconcileCallerFromEnv({
        API_BASE_URL: 'http://api:3000',
        INTERNAL_API_TOKEN: 'x',
      }),
    ).toBe('function');

    const unauthorized = createAnalysisReconcileCaller({
      baseUrl: 'http://api:3000',
      token: 'malo',
      fetch: (async () => new Response('{}', { status: 401 })) as typeof fetch,
    });
    await expect(unauthorized()).rejects.toThrow('analysis reconcile respondió 401');

    const unreadable = createAnalysisReconcileCaller({
      baseUrl: 'http://api:3000',
      token: 'x',
      fetch: (async () => new Response('<html>502</html>', { status: 200 })) as typeof fetch,
    });
    await expect(unreadable()).rejects.toThrow('cuerpo ilegible');

    const incomplete = createAnalysisReconcileCaller({
      baseUrl: 'http://api:3000',
      token: 'x',
      fetch: (async () =>
        new Response(JSON.stringify({ processed: 1 }), { status: 200 })) as typeof fetch,
    });
    await expect(incomplete()).rejects.toThrow('cuerpo ilegible');
  });
});

describe('runAnalysisReconcileCheck — trabajo analysis-reconcile (AD-69, E08)', () => {
  it('llama a la costura bajo el advisory lock y devuelve los conteos', async () => {
    const fake = createFakePool();
    const logs: Array<Record<string, unknown>> = [];
    let called = 0;
    const result = await runAnalysisReconcileCheck({
      pool: fake.pool,
      caller: async () => {
        called += 1;
        return { processed: 2, remaining: 1, failed: 0, backfillEnqueued: 4 };
      },
      log: (event) => logs.push(event),
    });
    expect(called).toBe(1);
    expect(result).toMatchObject({
      skipped: false,
      called: true,
      processed: 2,
      remaining: 1,
      failed: 0,
      backfillEnqueued: 4,
    });
    expect(fake.queries[0]!.values).toEqual([ANALYSIS_RECONCILE_ADVISORY_LOCK_KEY]);
    expect(fake.queries[0]!.sql).toBe('SELECT pg_try_advisory_lock($1) AS locked');
    expect(logs).toContainEqual({
      event: 'analysis_reconcile_finished',
      processed: 2,
      remaining: 1,
      failed: 0,
      backfillEnqueued: 4,
    });
  });

  it('sin API_BASE_URL o INTERNAL_API_TOKEN registra advertencia y no llama', async () => {
    const fake = createFakePool();
    const logs: Array<Record<string, unknown>> = [];
    let called = 0;
    const result = await runAnalysisReconcileCheck({
      pool: fake.pool,
      env: {},
      fetch: (async () => {
        called += 1;
        return new Response('{}', { status: 200 });
      }) as typeof fetch,
      log: (event) => logs.push(event),
    });
    expect(called).toBe(0);
    expect(result).toMatchObject({ skipped: false, called: false, failed: 0 });
    expect(fake.queries).toHaveLength(0);
    expect(logs[0]).toMatchObject({
      level: 'warn',
      event: 'analysis_reconcile_disabled',
    });
  });

  it('no llama cuando otro proceso tiene el lock y libera al terminar', async () => {
    const busy = createFakePool({ locked: false });
    let called = 0;
    const result = await runAnalysisReconcileCheck({
      pool: busy.pool,
      caller: async () => {
        called += 1;
        return { processed: 0, remaining: 0, failed: 0, backfillEnqueued: 0 };
      },
    });
    expect(called).toBe(0);
    expect(result).toMatchObject({ skipped: true, called: false });

    const ok = createFakePool();
    const logs: Array<Record<string, unknown>> = [];
    const failed = await runAnalysisReconcileCheck({
      pool: ok.pool,
      caller: async () => {
        throw new Error('API caída');
      },
      log: (event) => logs.push(event),
    });
    expect(failed).toMatchObject({ skipped: false, called: true, failed: 1 });
    expect(failed.error).toContain('API caída');
    expect(logs).toContainEqual(
      expect.objectContaining({ level: 'error', event: 'analysis_reconcile_failed' }),
    );
    expect(ok.queries.some((entry) => entry.sql.startsWith('SELECT pg_advisory_unlock'))).toBe(true);
  });
});
