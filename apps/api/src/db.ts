import fs from 'node:fs/promises';
import path from 'node:path';
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';

export type DbClient = Pick<Pool, 'query'> | Pick<PoolClient, 'query'>;

export function createPool(databaseUrl: string): Pool {
  return new Pool({ connectionString: databaseUrl });
}

export async function withTransaction<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Instantánea consistente de solo lectura para lecturas de combustible
 * (`AD-58`): todas las consultas del callback se ejecutan en una sola conexión
 * y ven exactamente el mismo estado confirmado al iniciar la transacción.
 */
export async function withRepeatableReadReadOnly<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let releaseError: Error | undefined;
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      releaseError =
        rollbackError instanceof Error ? rollbackError : new Error(String(rollbackError));
    }
    throw error;
  } finally {
    client.release(releaseError);
  }
}

/**
 * Verifies that every migration file prefix in `migrationsDir` is recorded
 * in dbmate's `schema_migrations` table before the API begins listening.
 */
export async function verifyMigrationsApplied(
  db: DbClient,
  migrationsDir: string,
): Promise<void> {
  let entries: string[];
  try {
    entries = await fs.readdir(migrationsDir);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Cannot read migrations directory '${migrationsDir}': ${message}`);
  }

  const expectedVersions = entries
    .filter((file) => file.endsWith('.sql'))
    .map((file) => path.basename(file, '.sql').split('_')[0] ?? '')
    .filter((prefix) => prefix.length > 0)
    .sort();

  if (expectedVersions.length === 0) {
    throw new Error(`No SQL migration files found in '${migrationsDir}'.`);
  }

  let appliedResult: QueryResult<{ version: string }>;
  try {
    appliedResult = await db.query<{ version: string }>('SELECT version FROM schema_migrations');
  } catch (err) {
    const pgErr = err as { code?: string; message?: string };
    if (pgErr.code === '42P01') {
      throw new Error(
        `Pending database migrations (${expectedVersions.join(', ')}): schema_migrations table does not exist. Run dbmate up first.`,
      );
    }
    throw err;
  }

  const applied = new Set(appliedResult.rows.map((row: QueryResultRow) => String(row.version)));
  const missing = expectedVersions.filter((version) => !applied.has(version));

  if (missing.length > 0) {
    throw new Error(
      `Pending database migrations detected: ${missing.join(', ')}. Aborting startup; run dbmate up first.`,
    );
  }
}
