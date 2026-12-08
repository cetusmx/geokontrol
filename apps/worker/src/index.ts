import fs from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';

const HEARTBEAT_INTERVAL_MS = 60_000;

async function verifyMigrationsApplied(pool: Pool, migrationsDir: string): Promise<void> {
  const entries = await fs.readdir(migrationsDir);
  const expected = entries
    .filter((file) => file.endsWith('.sql'))
    .map((file) => path.basename(file, '.sql').split('_')[0] ?? '')
    .filter((v) => v.length > 0);

  if (expected.length === 0) {
    throw new Error(`No SQL migrations found in '${migrationsDir}'.`);
  }

  const res = await pool.query<{ version: string }>('SELECT version FROM schema_migrations');
  const applied = new Set(res.rows.map((r) => String(r.version)));
  const missing = expected.filter((v) => !applied.has(v));
  if (missing.length > 0) {
    throw new Error(`Pending migrations detected in worker: ${missing.join(', ')}`);
  }
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required.');
  }

  const migrationsDir =
    process.env.MIGRATIONS_DIR || path.resolve(import.meta.dirname, '../../../infra/migrations');

  const pool = new Pool({ connectionString: databaseUrl });

  try {
    await verifyMigrationsApplied(pool, migrationsDir);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(JSON.stringify({ level: 'fatal', event: 'worker_migration_guard_failed', message }));
    await pool.end();
    process.exit(1);
  }

  console.log(
    JSON.stringify({
      level: 'info',
      event: 'worker_started',
      note: 'Worker skeleton online; background ingestion jobs reserved for E05.',
      timestamp: new Date().toISOString(),
    }),
  );

  const timer = setInterval(() => {
    console.log(
      JSON.stringify({
        level: 'debug',
        event: 'worker_heartbeat',
        timestamp: new Date().toISOString(),
      }),
    );
  }, HEARTBEAT_INTERVAL_MS);

  const shutdown = async () => {
    clearInterval(timer);
    await pool.end();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
