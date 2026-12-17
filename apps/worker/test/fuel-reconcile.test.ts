import { describe, expect, it } from 'vitest';
import {
  createFuelReconcileCaller,
  createFuelReconcileCallerFromEnv,
} from '../src/fuel-reconcile-client.js';
import {
  FUEL_RECONCILE_ADVISORY_LOCK_KEY,
  runFuelReconcileCheck,
} from '../src/jobs/fuel-reconcile.js';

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

describe('createFuelReconcileCaller', () => {
  it('posts an empty body with the internal token and parses the response counts', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const caller = createFuelReconcileCaller({
      baseUrl: 'http://api:3000/',
      token: 'secreto',
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), init: init ?? {} });
        return new Response(
          JSON.stringify({ recalculated: 3, retried: 1, frozen: 2, failed: 0 }),
          { status: 200 },
        );
      }) as typeof fetch,
    });

    await expect(caller()).resolves.toEqual({
      recalculated: 3,
      retried: 1,
      frozen: 2,
      failed: 0,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('http://api:3000/api/v1/internal/fuel/reconcile');
    expect(calls[0]!.url).not.toContain('secreto');
    expect(calls[0]!.init.method).toBe('POST');
    expect((calls[0]!.init.headers as Record<string, string>)['X-Internal-Token']).toBe(
      'secreto',
    );
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({});
  });

  it('aborts a hung request when the timeout expires', async () => {
    let aborted = false;
    const caller = createFuelReconcileCaller({
      baseUrl: 'http://api:3000',
      token: 'x',
      timeoutMs: 10,
      fetch: ((_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            aborted = true;
            reject(new DOMException('Aborted', 'AbortError'));
          });
        })) as typeof fetch,
    });
    await expect(caller()).rejects.toThrow();
    expect(aborted).toBe(true);
  });

  it('stays disabled without base url or token and throws on API/invalid body failures', async () => {
    expect(createFuelReconcileCallerFromEnv({})).toBeNull();
    expect(createFuelReconcileCallerFromEnv({ API_BASE_URL: 'http://api:3000' })).toBeNull();
    expect(createFuelReconcileCallerFromEnv({ INTERNAL_API_TOKEN: 'x' })).toBeNull();
    expect(
      typeof createFuelReconcileCallerFromEnv({
        API_BASE_URL: 'http://api:3000',
        INTERNAL_API_TOKEN: 'x',
      }),
    ).toBe('function');

    const unauthorized = createFuelReconcileCaller({
      baseUrl: 'http://api:3000',
      token: 'malo',
      fetch: (async () => new Response('{}', { status: 401 })) as typeof fetch,
    });
    await expect(unauthorized()).rejects.toThrow('fuel reconcile respondió 401');

    const unreadable = createFuelReconcileCaller({
      baseUrl: 'http://api:3000',
      token: 'x',
      fetch: (async () => new Response('<html>502</html>', { status: 200 })) as typeof fetch,
    });
    await expect(unreadable()).rejects.toThrow('cuerpo ilegible');

    const incomplete = createFuelReconcileCaller({
      baseUrl: 'http://api:3000',
      token: 'x',
      fetch: (async () =>
        new Response(JSON.stringify({ recalculated: 1 }), { status: 200 })) as typeof fetch,
    });
    await expect(incomplete()).rejects.toThrow('cuerpo ilegible');
  });
});

describe('runFuelReconcileCheck — trabajo fuel-reconcile (E04-REQ-53..55)', () => {
  it('llama a la costura bajo el advisory lock y devuelve los conteos', async () => {
    const fake = createFakePool();
    const logs: Array<Record<string, unknown>> = [];
    let called = 0;
    const result = await runFuelReconcileCheck({
      pool: fake.pool,
      caller: async () => {
        called += 1;
        return { recalculated: 2, retried: 1, frozen: 3, failed: 0 };
      },
      log: (event) => logs.push(event),
    });

    expect(called).toBe(1);
    expect(result).toMatchObject({
      skipped: false,
      called: true,
      recalculated: 2,
      retried: 1,
      frozen: 3,
      failed: 0,
    });
    expect(fake.queries.map((entry) => entry.sql.trim())).toContain(
      'SELECT pg_try_advisory_lock($1) AS locked',
    );
    expect(fake.queries[0]!.values).toEqual([FUEL_RECONCILE_ADVISORY_LOCK_KEY]);
    expect(logs).toContainEqual({
      event: 'fuel_reconcile_finished',
      recalculated: 2,
      retried: 1,
      frozen: 3,
      failed: 0,
    });
  });

  it('sin API_BASE_URL o INTERNAL_API_TOKEN registra advertencia y no llama', async () => {
    const fake = createFakePool();
    const logs: Array<Record<string, unknown>> = [];
    let called = 0;
    const result = await runFuelReconcileCheck({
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
      event: 'fuel_reconcile_disabled',
    });
  });

  it('no llama cuando otro proceso tiene el lock', async () => {
    const fake = createFakePool({ locked: false });
    let called = 0;
    const result = await runFuelReconcileCheck({
      pool: fake.pool,
      caller: async () => {
        called += 1;
        return { recalculated: 0, retried: 0, frozen: 0, failed: 0 };
      },
    });
    expect(called).toBe(0);
    expect(result).toMatchObject({ skipped: true, called: false });
  });

  it('corta un cliente lento por timeout y el siguiente ciclo vuelve a intentar', async () => {
    const fake = createFakePool();
    const logs: Array<Record<string, unknown>> = [];
    const slowCaller = createFuelReconcileCaller({
      baseUrl: 'http://api:3000',
      token: 'x',
      timeoutMs: 20,
      fetch: ((_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        })) as typeof fetch,
    });
    const first = await runFuelReconcileCheck({
      pool: fake.pool,
      caller: slowCaller,
      log: (event) => logs.push(event),
    });
    expect(first).toMatchObject({ skipped: false, called: true, failed: 1 });
    expect(first.error).toBeTruthy();
    expect(logs).toContainEqual(
      expect.objectContaining({ level: 'error', event: 'fuel_reconcile_failed' }),
    );

    const second = await runFuelReconcileCheck({
      pool: fake.pool,
      caller: async () => ({ recalculated: 1, retried: 0, frozen: 0, failed: 0 }),
      log: (event) => logs.push(event),
    });
    expect(second).toMatchObject({
      skipped: false,
      called: true,
      recalculated: 1,
      failed: 0,
      error: null,
    });
  });

  it('dos ciclos concurrentes no se solapan y el lock local se libera al terminar', async () => {
    let locked = false;
    const queries: Array<{ sql: string; values: unknown[] }> = [];
    const client = {
      async query<T = Record<string, unknown>>(sql: string, values: unknown[] = []) {
        queries.push({ sql, values });
        const flat = sql.replace(/\s+/g, ' ').trim();
        if (flat.startsWith('SELECT pg_try_advisory_lock')) {
          if (locked) return { rows: [{ locked: false }] as T[], rowCount: 1 };
          locked = true;
          return { rows: [{ locked: true }] as T[], rowCount: 1 };
        }
        if (flat.startsWith('SELECT pg_advisory_unlock')) {
          locked = false;
          return { rows: [{ pg_advisory_unlock: true }] as T[], rowCount: 1 };
        }
        return { rows: [] as T[], rowCount: 0 };
      },
      release() {
        // sin recursos que liberar
      },
    };
    const pool = { connect: async () => client };

    let markStarted!: () => void;
    let releaseCaller!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      releaseCaller = resolve;
    });
    let calls = 0;
    const first = runFuelReconcileCheck({
      pool,
      caller: async () => {
        calls += 1;
        markStarted();
        await gate;
        return { recalculated: 1, retried: 0, frozen: 0, failed: 0 };
      },
    });
    await started;
    const second = await runFuelReconcileCheck({
      pool,
      caller: async () => {
        calls += 1;
        return { recalculated: 9, retried: 0, frozen: 0, failed: 0 };
      },
    });
    expect(second).toMatchObject({ skipped: true, called: false });
    expect(calls).toBe(1);
    expect(locked).toBe(true);

    releaseCaller();
    const firstResult = await first;
    expect(firstResult).toMatchObject({
      skipped: false,
      called: true,
      recalculated: 1,
      failed: 0,
    });
    expect(locked).toBe(false);
    expect(
      queries.some((entry) =>
        entry.sql.replace(/\s+/g, ' ').trim().startsWith('SELECT pg_advisory_unlock'),
      ),
    ).toBe(true);

    const third = await runFuelReconcileCheck({
      pool,
      caller: async () => {
        calls += 1;
        return { recalculated: 2, retried: 0, frozen: 0, failed: 0 };
      },
    });
    expect(third).toMatchObject({ skipped: false, called: true, recalculated: 2 });
    expect(calls).toBe(2);
  });

  it('un fallo de la API se registra y deja la cola para el siguiente ciclo', async () => {
    const fake = createFakePool();
    const logs: Array<Record<string, unknown>> = [];
    let failures = 0;
    const result = await runFuelReconcileCheck({
      pool: fake.pool,
      caller: async () => {
        failures += 1;
        throw new Error('fuel reconcile respondió 503');
      },
      log: (event) => logs.push(event),
    });
    expect(failures).toBe(1);
    expect(result).toMatchObject({
      skipped: false,
      called: true,
      failed: 1,
      error: 'fuel reconcile respondió 503',
    });
    expect(logs).toContainEqual({
      level: 'error',
      event: 'fuel_reconcile_failed',
      message: 'fuel reconcile respondió 503',
    });

    const retry = await runFuelReconcileCheck({
      pool: fake.pool,
      caller: async () => ({ recalculated: 1, retried: 0, frozen: 0, failed: 0 }),
    });
    expect(retry).toMatchObject({ called: true, recalculated: 1, error: null });
  });
});
