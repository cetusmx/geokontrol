import { describe, expect, it } from 'vitest';
import {
  TELEMETRY_RETENTION_MONTHS,
  ensureTelemetryPartitions,
  monthPartition,
  partitionNameFor,
} from '../src/partitions.js';

interface QueryRecord {
  sql: string;
  values: unknown[];
}

function createFakeClient() {
  const calls: QueryRecord[] = [];
  return {
    calls,
    async query<T = Record<string, unknown>>(
      sql: string,
      values: unknown[] = [],
    ): Promise<{ rows: T[]; rowCount: number | null }> {
      calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), values });
      return { rows: [] as T[], rowCount: 0 };
    },
  };
}

describe('particiones mensuales (E05-REQ-14, INV-20)', () => {
  it('names the partition with the year and month of its start', () => {
    expect(monthPartition(new Date('2026-12-11T18:00:00.000Z')).name).toBe(
      'telemetry_points_2026_12',
    );
    expect(partitionNameFor(new Date('2026-12-31T23:59:59.000Z'))).toBe(
      'telemetry_points_2026_12',
    );
  });

  it('rolls over the year when asking for the next month', () => {
    const next = monthPartition(new Date('2026-12-11T18:00:00.000Z'), 1);
    expect(next.name).toBe('telemetry_points_2027_01');
    expect(next.from.toISOString()).toBe('2027-01-01T00:00:00.000Z');
    expect(next.to.toISOString()).toBe('2027-02-01T00:00:00.000Z');
  });

  it('uses UTC month bounds so two processes in different zones agree', () => {
    const partition = monthPartition(new Date('2026-12-01T02:00:00.000Z'));
    expect(partition.name).toBe('telemetry_points_2026_12');
    expect(partition.from.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(partition.to.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });

  it('declares 36 months of retention as the floor (INV-20)', () => {
    expect(TELEMETRY_RETENTION_MONTHS).toBe(36);
  });

  it('creates the current month and the next one, with its TRUNCATE guard', async () => {
    const client = createFakeClient();

    const ensured = await ensureTelemetryPartitions(client, {
      now: new Date('2026-12-11T18:00:00.000Z'),
    });

    expect(ensured).toEqual(['telemetry_points_2026_12', 'telemetry_points_2027_01']);

    // La partición y su guardia van en una sola transacción: si el proceso
    // muere entre las dos sentencias, no queda una partición sin guardia.
    const statements = client.calls.map((call) => call.sql);
    expect(statements).toEqual([
      'BEGIN',
      expect.stringContaining(
        'CREATE TABLE IF NOT EXISTS telemetry_points_2026_12 PARTITION OF telemetry_points',
      ),
      expect.stringContaining(
        'CREATE OR REPLACE TRIGGER telemetry_points_2026_12_no_truncate BEFORE TRUNCATE ON telemetry_points_2026_12',
      ),
      'COMMIT',
      'BEGIN',
      expect.stringContaining(
        'CREATE TABLE IF NOT EXISTS telemetry_points_2027_01 PARTITION OF telemetry_points',
      ),
      expect.stringContaining(
        'CREATE OR REPLACE TRIGGER telemetry_points_2027_01_no_truncate BEFORE TRUNCATE ON telemetry_points_2027_01',
      ),
      'COMMIT',
    ]);
    expect(client.calls[1]!.sql).toContain(
      "FOR VALUES FROM ('2026-12-01T00:00:00.000Z') TO ('2027-01-01T00:00:00.000Z')",
    );
    expect(client.calls[2]!.sql).toContain('EXECUTE FUNCTION telemetry_reject_mutation()');
  });

  it('takes and releases a connection when handed a pool', async () => {
    const client = createFakeClient();
    let released = 0;
    const pool = {
      connect: async () => ({
        ...client,
        release: () => {
          released += 1;
        },
      }),
    };

    const ensured = await ensureTelemetryPartitions(pool, {
      now: new Date('2026-12-11T18:00:00.000Z'),
    });

    expect(ensured).toEqual(['telemetry_points_2026_12', 'telemetry_points_2027_01']);
    expect(released).toBe(1);
    // La transacción corre sobre el cliente tomado, no sobre el pool.
    expect(client.calls[0]!.sql).toBe('BEGIN');
    expect(client.calls.at(-1)!.sql).toBe('COMMIT');
  });

  it('rolls back the partition if its guard cannot be installed', async () => {
    const client = createFakeClient();
    const failing = {
      calls: client.calls,
      async query<T = Record<string, unknown>>(
        sql: string,
        values: unknown[] = [],
      ): Promise<{ rows: T[]; rowCount: number | null }> {
        client.calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), values });
        if (sql.includes('CREATE OR REPLACE TRIGGER')) {
          throw new Error('permission denied');
        }
        return { rows: [] as T[], rowCount: 0 };
      },
    };

    await expect(
      ensureTelemetryPartitions(failing, { now: new Date('2026-12-11T18:00:00.000Z') }),
    ).rejects.toThrow('permission denied');
    expect(client.calls.map((call) => call.sql)).toEqual([
      'BEGIN',
      expect.stringContaining('CREATE TABLE IF NOT EXISTS telemetry_points_2026_12'),
      expect.stringContaining('CREATE OR REPLACE TRIGGER'),
      'ROLLBACK',
    ]);
  });

  it('never deletes a partition while ensuring them (INV-17, INV-20)', async () => {
    const client = createFakeClient();
    await ensureTelemetryPartitions(client, {
      now: new Date('2026-12-11T18:00:00.000Z'),
      ahead: 3,
    });

    // Cuatro meses por dos sentencias de DDL, con su transacción cada uno.
    expect(client.calls.filter((call) => call.sql === 'BEGIN')).toHaveLength(4);
    expect(client.calls.filter((call) => call.sql === 'COMMIT')).toHaveLength(4);
    for (const call of client.calls) {
      expect(call.sql.toUpperCase()).not.toContain('DROP');
      expect(call.sql.toUpperCase()).not.toContain('DELETE');
      expect(call.sql.toUpperCase()).not.toContain('TRUNCATE TABLE');
    }
  });
});
