import { describe, expect, it } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import { FUEL_RECONCILE_SERVER_LOCK_KEY } from '@geokontrol/core';
import { withFuelReconcileServerLock } from '../src/fuel/reconciliation-lock.js';

function createLockPool(
  handler: (sql: string, values: unknown[]) => Promise<{ rows: unknown[] }>,
) {
  const queries: Array<{ sql: string; values: unknown[] }> = [];
  const releases: Array<Error | boolean | undefined> = [];
  const client = {
    async query<T = Record<string, unknown>>(sql: string, values: unknown[] = []) {
      queries.push({ sql, values });
      return (await handler(sql, values)) as { rows: T[]; rowCount?: number | null };
    },
    release(error?: Error | boolean) {
      releases.push(error);
    },
  };
  return {
    pool: { connect: async () => client } as unknown as Pool,
    client: client as unknown as PoolClient,
    queries,
    releases,
  };
}

describe('withFuelReconcileServerLock — AD-56', () => {
  it('llama a onBusy y libera la conexión sin mantener el lock cuando está ocupado', async () => {
    const fake = createLockPool(async () => ({ rows: [{ locked: false }] }));
    let ran = false;
    const result = await withFuelReconcileServerLock(
      fake.pool,
      () => 'busy',
      async () => {
        ran = true;
        return 'ran';
      },
    );
    expect(result).toBe('busy');
    expect(ran).toBe(false);
    expect(fake.queries).toHaveLength(1);
    expect(fake.queries[0]).toEqual({
      sql: 'SELECT pg_try_advisory_lock($1) AS locked',
      values: [FUEL_RECONCILE_SERVER_LOCK_KEY],
    });
    expect(fake.releases).toEqual([undefined]);
  });

  it('libera el lock en finally cuando run lanza un error', async () => {
    const fake = createLockPool(async (sql) => {
      if (sql.startsWith('SELECT pg_try_advisory_lock')) {
        return { rows: [{ locked: true }] };
      }
      return { rows: [{ pg_advisory_unlock: true }] };
    });
    await expect(
      withFuelReconcileServerLock(
        fake.pool,
        () => 'busy',
        async () => {
          throw new Error('fallo de recálculo');
        },
      ),
    ).rejects.toThrow('fallo de recálculo');
    expect(fake.queries.some((entry) => entry.sql.startsWith('SELECT pg_advisory_unlock'))).toBe(
      true,
    );
    expect(fake.queries.find((entry) => entry.sql.startsWith('SELECT pg_advisory_unlock'))?.values).toEqual(
      [FUEL_RECONCILE_SERVER_LOCK_KEY],
    );
    expect(fake.releases).toEqual([undefined]);
  });

  it('descarta la conexión con el error si falla la consulta del lock', async () => {
    const lockError = new Error('conexión rota');
    const fake = createLockPool(async () => {
      throw lockError;
    });
    await expect(
      withFuelReconcileServerLock(
        fake.pool,
        () => 'busy',
        async () => 'ran',
      ),
    ).rejects.toThrow('conexión rota');
    expect(fake.releases).toEqual([lockError]);
  });

  it('descarta la conexión con el error si falla o no confirma el unlock', async () => {
    const unlockError = new Error('unlock falló');
    const failingUnlock = createLockPool(async (sql) => {
      if (sql.startsWith('SELECT pg_try_advisory_lock')) {
        return { rows: [{ locked: true }] };
      }
      throw unlockError;
    });
    await expect(
      withFuelReconcileServerLock(
        failingUnlock.pool,
        () => 'busy',
        async () => 'ok',
      ),
    ).resolves.toBe('ok');
    expect(failingUnlock.releases).toEqual([unlockError]);

    const falseUnlock = createLockPool(async (sql) => {
      if (sql.startsWith('SELECT pg_try_advisory_lock')) {
        return { rows: [{ locked: true }] };
      }
      return { rows: [{ pg_advisory_unlock: false }] };
    });
    await expect(
      withFuelReconcileServerLock(
        falseUnlock.pool,
        () => 'busy',
        async () => 'ok',
      ),
    ).resolves.toBe('ok');
    expect(falseUnlock.releases).toHaveLength(1);
    expect(falseUnlock.releases[0]).toBeInstanceOf(Error);
  });
});
