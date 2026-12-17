import type { Pool, PoolClient } from 'pg';
import { FUEL_RECONCILE_SERVER_LOCK_KEY } from '@geokontrol/core';

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * Autoridad single-flight de la reconciliación de combustible (`AD-56`): toma
 * `pg_try_advisory_lock(FUEL_RECONCILE_SERVER_LOCK_KEY)` en una conexión
 * dedicada del pool de la API y lo libera en `finally`. Si la conexión muere,
 * PostgreSQL libera el lock de sesión.
 */
export async function withFuelReconcileServerLock<T>(
  pool: Pool,
  onBusy: () => Promise<T> | T,
  run: (lockClient: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let acquired = false;
  let released = false;
  let releaseError: Error | undefined;
  try {
    let lockRes: { rows: Array<{ locked: boolean }> };
    try {
      lockRes = await client.query<{ locked: boolean }>(
        'SELECT pg_try_advisory_lock($1) AS locked',
        [FUEL_RECONCILE_SERVER_LOCK_KEY],
      );
    } catch (error) {
      releaseError = asError(error);
      throw error;
    }
    acquired = lockRes.rows[0]?.locked === true;
    if (!acquired) {
      client.release();
      released = true;
      return await onBusy();
    }
    return await run(client);
  } finally {
    if (acquired) {
      try {
        const unlockRes = await client.query<{ pg_advisory_unlock: boolean }>(
          'SELECT pg_advisory_unlock($1)',
          [FUEL_RECONCILE_SERVER_LOCK_KEY],
        );
        if (unlockRes.rows[0]?.pg_advisory_unlock !== true) {
          releaseError = new Error(
            'No se pudo liberar el advisory lock de reconciliación de combustible.',
          );
        }
      } catch (error) {
        releaseError = asError(error);
      }
    }
    if (!released) client.release(releaseError);
  }
}
