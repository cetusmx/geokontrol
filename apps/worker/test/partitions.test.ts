import { describe, expect, it } from 'vitest';
import { runPartitionMaintenance } from '../src/partitions.js';
import { createTraccarFromEnv } from '../src/traccar.js';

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
  it('ensures the current month and the next one, and releases the client', async () => {
    const pool = createFakePool();

    const ensured = await runPartitionMaintenance(pool, {
      now: new Date('2026-12-11T18:00:00.000Z'),
    });

    expect(ensured).toEqual(['telemetry_points_2026_12', 'telemetry_points_2027_01']);
    // Partición y guardia en una transacción: BEGIN, DDL, disparador, COMMIT.
    expect(pool.calls).toHaveLength(8);
    expect(pool.calls[0]!.sql).toBe('BEGIN');
    expect(pool.calls[1]!.sql).toContain('CREATE TABLE IF NOT EXISTS telemetry_points_2026_12');
    expect(pool.calls[2]!.sql).toContain(
      'CREATE OR REPLACE TRIGGER telemetry_points_2026_12_no_truncate',
    );
    expect(pool.calls[3]!.sql).toBe('COMMIT');
    expect(pool.calls[4]!.sql).toBe('BEGIN');
    expect(pool.calls[5]!.sql).toContain('telemetry_points_2027_01');
    expect(pool.released()).toBe(1);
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
