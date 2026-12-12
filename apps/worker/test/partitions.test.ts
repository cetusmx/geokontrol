import { describe, expect, it } from 'vitest';
import { runPartitionMaintenance } from '../src/partitions.js';
import { createTraccarClient, createTraccarFromEnv } from '../src/traccar.js';

interface QueryRecord {
  sql: string;
}

function createFakePool() {
  const calls: QueryRecord[] = [];
  let released = 0;
  return {
    calls,
    released: () => released,
    async connect() {
      return {
        async query<T = Record<string, unknown>>(
          sql: string,
        ): Promise<{ rows: T[]; rowCount: number | null }> {
          calls.push({ sql: sql.replace(/\s+/g, ' ').trim() });
          return { rows: [] as T[], rowCount: 0 };
        },
        release() {
          released += 1;
        },
      };
    },
  };
}

describe('runPartitionMaintenance (E05-REQ-14)', () => {
  it('closes abandoned runs, ensures the current month and the next, and releases the client', async () => {
    const pool = createFakePool();

    const ensured = await runPartitionMaintenance(pool, {
      now: new Date('2026-12-11T18:00:00.000Z'),
    });

    expect(ensured).toEqual(['telemetry_points_2026_12', 'telemetry_points_2027_01']);
    // Corrida abandonada primero: el barrido puede estar apagado y este
    // trabajo corre igual.
    expect(pool.calls[0]!.sql).toContain("coalesce(error, 'run_abandoned')");
    expect(pool.calls[0]!.sql).toContain('finished_at IS NULL');
    expect(pool.calls[0]!.sql).toContain('make_interval(mins => $1)');
    // Partición y guardia en una transacción: BEGIN, DDL, disparador, COMMIT.
    expect(pool.calls).toHaveLength(9);
    expect(pool.calls[1]!.sql).toBe('BEGIN');
    expect(pool.calls[2]!.sql).toContain('CREATE TABLE IF NOT EXISTS telemetry_points_2026_12');
    expect(pool.calls[3]!.sql).toContain(
      'CREATE OR REPLACE TRIGGER telemetry_points_2026_12_no_truncate',
    );
    expect(pool.calls[4]!.sql).toBe('COMMIT');
    expect(pool.calls[5]!.sql).toBe('BEGIN');
    expect(pool.calls[6]!.sql).toContain('telemetry_points_2027_01');
    expect(pool.released()).toBe(1);
  });
});

describe('createTraccarClient', () => {
  const from = new Date('2026-12-11T14:00:00.000Z');
  const to = new Date('2026-12-11T15:00:00.000Z');

  it('asks /api/positions with the window and sends the token in the header', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const client = createTraccarClient({
      baseUrl: 'http://traccar:8082/',
      apiToken: 'secreto',
      fetch: async (url, init) => {
        calls.push({ url: String(url), init });
        return new Response(JSON.stringify([]), { status: 200 });
      },
    });

    await client.listPositions({ deviceId: 42, from, to });

    expect(calls[0]!.url).toBe(
      `http://traccar:8082/api/positions?deviceId=42&from=${encodeURIComponent(
        from.toISOString(),
      )}&to=${encodeURIComponent(to.toISOString())}`,
    );
    expect((calls[0]!.init!.headers as Record<string, string>).authorization).toBe(
      'Bearer secreto',
    );
  });

  it('rejects a non-2xx response instead of parsing it as a list', async () => {
    const client = createTraccarClient({
      baseUrl: 'http://traccar:8082',
      apiToken: 'secreto',
      fetch: async () => new Response('{"error":"unauthorized"}', { status: 401 }),
    });

    await expect(client.listDevices()).rejects.toThrow('Traccar respondió 401');
  });

  it('trims a token with stray whitespace before sending it', async () => {
    const headers: string[] = [];
    // El cliente toma `fetch` al construirse: el doble global va primero.
    const original = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      headers.push(String((init?.headers as Record<string, string>).authorization));
      return new Response(JSON.stringify([]), { status: 200 });
    }) as typeof fetch;
    try {
      const client = createTraccarFromEnv({
        TRACCAR_BASE_URL: '  http://traccar:8082  ',
        TRACCAR_API_TOKEN: '  secreto\n',
      });
      expect(client).not.toBeNull();
      await client!.listDevices();
    } finally {
      globalThis.fetch = original;
    }

    expect(headers[0]).toBe('Bearer secreto');
  });
});

describe('createTraccarFromEnv', () => {
  it('is disabled without TRACCAR_BASE_URL', () => {
    expect(createTraccarFromEnv({})).toBeNull();
  });

  it('is disabled with a URL but no token instead of failing every five minutes', () => {
    expect(createTraccarFromEnv({ TRACCAR_BASE_URL: 'http://traccar:8082' })).toBeNull();
    expect(
      createTraccarFromEnv({ TRACCAR_BASE_URL: 'http://traccar:8082', TRACCAR_API_TOKEN: '  ' }),
    ).toBeNull();
    expect(
      createTraccarFromEnv({ TRACCAR_BASE_URL: '   ', TRACCAR_API_TOKEN: 'token' }),
    ).toBeNull();
  });

  it('builds a client when URL and token are configured', () => {
    expect(
      createTraccarFromEnv({
        TRACCAR_BASE_URL: 'http://traccar:8082',
        TRACCAR_API_TOKEN: 'token',
      }),
    ).not.toBeNull();
  });
});
