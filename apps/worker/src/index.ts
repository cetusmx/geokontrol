import fs from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';
import {
  ANALYSIS_MONTHLY_RECONCILE_INTERVAL_SECONDS,
  ANALYSIS_RECONCILE_INTERVAL_SECONDS,
  DEVICE_DAILY_LINE_JOB_INTERVAL_SECONDS,
  DEVICE_TRACCAR_SYNC_JOB_INTERVAL_SECONDS,
  FUEL_RECONCILE_INTERVAL_MINUTES,
} from '@geokontrol/core';
import { DEFAULT_APP_TIMEZONE, SWEEP_INTERVAL_MINUTES } from '@geokontrol/telemetry';
import {
  runAnalysisMonthlyCheck,
  runAnalysisReconcileCheck,
  runCorralonCheck,
  runDevicesDailyLine,
  runDevicesTraccarSync,
  sanitizeTraccarError,
  runFuelReconcileCheck,
  runMuteStartCheck,
  runOpenShipmentsCheck,
  runPendingCloseCheck,
  runPendingStartCheck,
  runUnclosedTripCheck,
  runVerdictFreezeCheck,
} from './daily.js';
import { runPartitionMaintenance } from './partitions.js';
import { runSweepOnce } from './sweep.js';
import { createStartTripNotifierFromEnv } from './start-trip-client.js';
import { createTraccarFromEnv } from './traccar.js';

const HEARTBEAT_INTERVAL_MS = 60_000;
const PARTITION_INTERVAL_MS = 24 * 60 * 60 * 1000;
/**
 * Los chequeos del seguimiento son idempotentes y baratos: cada hora reintentan
 * lo que falló —el aviso del corralón, el arranque perdido, el cierre automático,
 * el viaje sin cerrar, la resolución de envíos abiertos— sin esperar al día
 * siguiente.
 */
const HOURLY_CHECK_INTERVAL_MS = 60 * 60 * 1000;
/** El congelamiento del veredicto es diario, fuera del horario operativo. */
const VERDICT_FREEZE_INTERVAL_MS = 24 * 60 * 60 * 1000;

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
  const appTimezone = process.env.APP_TIMEZONE || DEFAULT_APP_TIMEZONE;
  const startTripNotifier = createStartTripNotifierFromEnv();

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
      await runSweepOnce({
        pool,
        traccar,
        appTimezone,
        // El barrido no abre la transacción del viaje: pide el arranque por el
        // contrato interno y un fallo no revierte el punto (INV-3, AD-30).
        onStartTrip: startTripNotifier ?? undefined,
        log: (extra) => log('info', 'telemetry_sweep', extra),
      });
    } catch (err) {
      // `runSweepOnce` ya deja la corrida con `error` escrito; esto solo cubre
      // un fallo al abrir conexión, que tampoco debe tumbar el proceso.
      log('error', 'telemetry_sweep_crashed', {
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const corralonCheck = async (): Promise<void> => {
    try {
      await runCorralonCheck({
        pool,
        appTimezone,
        log: (extra) => log('info', 'telemetry_corralon_check', extra),
      });
    } catch (err) {
      // El siguiente chequeo horario reintenta; la llave de deduplicación de la
      // alerta evita duplicar lo ya abierto.
      log('error', 'telemetry_corralon_check_crashed', {
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  /**
   * Arranques que se perdieron cuando la API no respondió después de registrar
   * la salida del corralón (`E05-REQ-38`). Sin costura configurada no hay a
   * quién pedírselo: el barrido tampoco arranca viajes en ese caso.
   */
  const pendingStarts = async (): Promise<void> => {
    if (!startTripNotifier) return;
    try {
      await runPendingStartCheck({
        pool,
        appTimezone,
        notifier: startTripNotifier,
        log: (extra) => log('info', 'telemetry_pending_start', extra),
      });
    } catch (err) {
      // La evidencia sigue en la base: el siguiente chequeo vuelve a intentarlo.
      log('error', 'telemetry_pending_start_crashed', {
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  /**
   * Avisos de arranque mudo que no se pudieron escribir al arrancar
   * (`E05-REQ-32`). No depende de la costura: el viaje ya está `en_curso` y la
   * alerta solo se deriva de hechos guardados.
   */
  const muteStarts = async (): Promise<void> => {
    try {
      await runMuteStartCheck({
        pool,
        log: (extra) => log('info', 'telemetry_mute_start', extra),
      });
    } catch (err) {
      log('error', 'telemetry_mute_start_crashed', {
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  /** Cierres automáticos que se perdieron después de registrar la entrada. */
  const pendingCloses = async (): Promise<void> => {
    try {
      await runPendingCloseCheck({
        pool,
        log: (extra) => log('info', 'telemetry_pending_close', extra),
      });
    } catch (err) {
      log('error', 'telemetry_pending_close_crashed', {
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  /** Viajes que pasaron dos horas de su regreso sin cerrar (`E05-REQ-54`). */
  const unclosedTrips = async (): Promise<void> => {
    try {
      await runUnclosedTripCheck({
        pool,
        log: (extra) => log('info', 'telemetry_unclosed_trip', extra),
      });
    } catch (err) {
      log('error', 'telemetry_unclosed_trip_crashed', {
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  /** Envíos abiertos que la evidencia tardía ya cerró (`E05-REQ-55`). */
  const openShipments = async (): Promise<void> => {
    try {
      await runOpenShipmentsCheck({
        pool,
        log: (extra) => log('info', 'telemetry_open_shipments', extra),
      });
    } catch (err) {
      log('error', 'telemetry_open_shipments_crashed', {
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  /** Congelamiento diario del veredicto (`E05-REQ-59`). */
  const freezeVerdicts = async (): Promise<void> => {
    try {
      await runVerdictFreezeCheck({
        pool,
        log: (extra) => log('info', 'telemetry_verdict_freeze', extra),
      });
    } catch (err) {
      log('error', 'telemetry_verdict_freeze_crashed', {
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  /** Reconciliación de resúmenes de análisis cada 60 s (`AD-69`, E08). */
  const analysisReconcile = async (): Promise<void> => {
    try {
      await runAnalysisReconcileCheck({
        pool,
        log: (extra) => {
          const level =
            extra.level === 'warn' ? 'warn' : extra.level === 'error' ? 'error' : 'info';
          const { level: _level, event, ...rest } = extra;
          log(level, typeof event === 'string' ? event : 'analysis_reconcile', rest);
        },
      });
    } catch (err) {
      log('error', 'analysis_reconcile_crashed', {
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  /** Cierre mensual automático de análisis cada 600 s (`AD-105`, E06). */
  const analysisMonthly = async (): Promise<void> => {
    try {
      await runAnalysisMonthlyCheck({
        pool,
        log: (extra) => {
          const level =
            extra.level === 'warn' ? 'warn' : extra.level === 'error' ? 'error' : 'info';
          const { level: _level, event, ...rest } = extra;
          log(level, typeof event === 'string' ? event : 'analysis_monthly', rest);
        },
      });
    } catch (err) {
      log('error', 'analysis_monthly_crashed', {
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  /** Línea diaria de equipos sin reporte cada 60 s (`AD-77`, E07-S3). */
  const devicesDailyLine = async (): Promise<void> => {
    try {
      await runDevicesDailyLine({
        pool,
        appTimezone,
        log: (extra) => log('info', 'devices_daily_line', extra),
      });
    } catch (err) {
      // La línea de cada fecha es idempotente en su propia transacción: un
      // fallo revierte esa fecha y el siguiente ciclo de 60 s la reintenta.
      log('error', 'devices_daily_line_crashed', {
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  /** Sincronización de localizadores activos con Traccar cada 60 s (`AD-81`, E07-S5). */
  const devicesTraccarSync = async (): Promise<void> => {
    try {
      await runDevicesTraccarSync({
        pool,
        traccar,
        apiToken: process.env.TRACCAR_API_TOKEN?.trim() ?? null,
        log: (extra) => {
          const level =
            extra.level === 'warn' ? 'warn' : extra.level === 'error' ? 'error' : 'info';
          const { level: _level, event, ...rest } = extra;
          log(level, typeof event === 'string' ? event : 'devices_traccar_sync', rest);
        },
      });
    } catch (err) {
      // La tabla y la operación idempotente por IMEI son la autoridad: el
      // siguiente ciclo de 60 s reintenta lo que quedó pendiente o en error.
      log('error', 'devices_traccar_sync_crashed', {
        message: sanitizeTraccarError(err, process.env.TRACCAR_API_TOKEN),
      });
    }
  };

  /** Reconciliación de tramos de combustible cada cinco minutos (`E04-REQ-53`). */
  const fuelReconcile = async (): Promise<void> => {
    try {
      await runFuelReconcileCheck({
        pool,
        log: (extra) => {
          const level =
            extra.level === 'warn' ? 'warn' : extra.level === 'error' ? 'error' : 'info';
          const { level: _level, event, ...rest } = extra;
          log(level, typeof event === 'string' ? event : 'fuel_reconcile', rest);
        },
      });
    } catch (err) {
      log('error', 'fuel_reconcile_crashed', {
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  log('info', 'worker_started', {
    sweepEnabled: traccar !== null,
    sweepIntervalMinutes: SWEEP_INTERVAL_MINUTES,
    startTripSeamEnabled: startTripNotifier !== null,
  });

  if (!traccar) {
    log('warn', 'worker_sweep_disabled', {
      message:
        'TRACCAR_BASE_URL o TRACCAR_API_TOKEN sin configurar; el barrido no corre. Rellena ambos al desplegar.',
    });
  }

  if (!startTripNotifier) {
    log('warn', 'worker_start_trip_seam_disabled', {
      message:
        'API_BASE_URL o INTERNAL_API_TOKEN sin configurar; el barrido guarda puntos pero no arranca viajes.',
    });
  }

  void sweep();
  void corralonCheck();
  void pendingStarts();
  void muteStarts();
  void pendingCloses();
  void unclosedTrips();
  void openShipments();
  void freezeVerdicts();
  void fuelReconcile();
  void analysisReconcile();
  void analysisMonthly();
  void devicesDailyLine();
  void devicesTraccarSync();
  const sweepTimer = setInterval(() => void sweep(), SWEEP_INTERVAL_MINUTES * 60_000);
  const devicesDailyLineTimer = setInterval(
    () => void devicesDailyLine(),
    DEVICE_DAILY_LINE_JOB_INTERVAL_SECONDS * 1000,
  );
  const devicesTraccarSyncTimer = setInterval(
    () => void devicesTraccarSync(),
    DEVICE_TRACCAR_SYNC_JOB_INTERVAL_SECONDS * 1000,
  );
  const analysisReconcileTimer = setInterval(
    () => void analysisReconcile(),
    ANALYSIS_RECONCILE_INTERVAL_SECONDS * 1000,
  );
  const analysisMonthlyTimer = setInterval(
    () => void analysisMonthly(),
    ANALYSIS_MONTHLY_RECONCILE_INTERVAL_SECONDS * 1000,
  );
  const fuelReconcileTimer = setInterval(
    () => void fuelReconcile(),
    FUEL_RECONCILE_INTERVAL_MINUTES * 60_000,
  );
  const partitionTimer = setInterval(() => void ensurePartitions(), PARTITION_INTERVAL_MS);
  const corralonTimer = setInterval(() => void corralonCheck(), HOURLY_CHECK_INTERVAL_MS);
  const pendingStartTimer = setInterval(() => void pendingStarts(), HOURLY_CHECK_INTERVAL_MS);
  const muteStartTimer = setInterval(() => void muteStarts(), HOURLY_CHECK_INTERVAL_MS);
  const pendingCloseTimer = setInterval(() => void pendingCloses(), HOURLY_CHECK_INTERVAL_MS);
  const unclosedTripTimer = setInterval(() => void unclosedTrips(), HOURLY_CHECK_INTERVAL_MS);
  const openShipmentsTimer = setInterval(() => void openShipments(), HOURLY_CHECK_INTERVAL_MS);
  const verdictFreezeTimer = setInterval(() => void freezeVerdicts(), VERDICT_FREEZE_INTERVAL_MS);

  const heartbeatTimer = setInterval(() => {
    log('debug', 'worker_heartbeat');
  }, HEARTBEAT_INTERVAL_MS);

  const shutdown = async () => {
    clearInterval(sweepTimer);
    clearInterval(analysisReconcileTimer);
    clearInterval(analysisMonthlyTimer);
    clearInterval(fuelReconcileTimer);
    clearInterval(devicesDailyLineTimer);
    clearInterval(devicesTraccarSyncTimer);
    clearInterval(partitionTimer);
    clearInterval(corralonTimer);
    clearInterval(pendingStartTimer);
    clearInterval(muteStartTimer);
    clearInterval(pendingCloseTimer);
    clearInterval(unclosedTripTimer);
    clearInterval(openShipmentsTimer);
    clearInterval(verdictFreezeTimer);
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
