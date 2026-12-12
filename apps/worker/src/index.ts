import fs from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';
import { SWEEP_INTERVAL_MINUTES } from '@geokontrol/telemetry';
import { runPartitionMaintenance } from './partitions.js';
import { runSweepOnce } from './sweep.js';
import { createTraccarFromEnv } from './traccar.js';

const HEARTBEAT_INTERVAL_MS = 60_000;
const PARTITION_INTERVAL_MS = 24 * 60 * 60 * 1000;

function log(level: 'info' | 'debug' | 'warn' | 'error', event: string, extra = {}): void {
  console.log(JSON.stringify({ level, event, timestamp: new Date().toISOString(), ...extra }));
}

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
    log('error', 'worker_migration_guard_failed', { message });
    await pool.end();
    process.exit(1);
  }

  const traccar = createTraccarFromEnv();

  const ensurePartitions = async (): Promise<void> => {
    try {
      const ensured = await runPartitionMaintenance(pool);
      log('debug', 'telemetry_partitions_ensured', { partitions: ensured });
    } catch (err) {
      // Una partición que falta no tumba el worker: el siguiente intento lo
      // vuelve a pedir y mientras tanto el push sigue escribiendo.
      log('error', 'telemetry_partitions_failed', {
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  await ensurePartitions();

  const sweep = async (): Promise<void> => {
    if (!traccar) return;
    try {
      await runSweepOnce({ pool, traccar, log: (extra) => log('info', 'telemetry_sweep', extra) });
    } catch (err) {
      // `runSweepOnce` ya deja la corrida con `error` escrito; esto solo cubre
      // un fallo al abrir conexión, que tampoco debe tumbar el proceso.
      log('error', 'telemetry_sweep_crashed', {
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  log('info', 'worker_started', {
    sweepEnabled: traccar !== null,
    sweepIntervalMinutes: SWEEP_INTERVAL_MINUTES,
  });

  if (!traccar) {
    log('warn', 'worker_sweep_disabled', {
      message:
        'TRACCAR_BASE_URL o TRACCAR_API_TOKEN sin configurar; el barrido no corre. Rellena ambos al desplegar.',
    });
  }

  void sweep();
  const sweepTimer = setInterval(() => void sweep(), SWEEP_INTERVAL_MINUTES * 60_000);
  const partitionTimer = setInterval(() => void ensurePartitions(), PARTITION_INTERVAL_MS);

  const heartbeatTimer = setInterval(() => {
    log('debug', 'worker_heartbeat');
  }, HEARTBEAT_INTERVAL_MS);

  const shutdown = async () => {
    clearInterval(sweepTimer);
    clearInterval(partitionTimer);
    clearInterval(heartbeatTimer);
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
