import { enqueueFuelRecalcForPoint } from '@geokontrol/fuel';
import {
  DEFAULT_APP_TIMEZONE,
  closeTrip,
  computeSweepWindow,
  mapTraccarEnvelope,
  normalizeAndStore,
  recalculateVerdictsForPoint,
  storeQuarantine,
  withTransactionOnClient,
  type StoreResult,
} from '@geokontrol/telemetry';
import type { TraccarClient, TraccarPositionDto } from './traccar.js';
import type { StartTripNotifier } from './start-trip-client.js';
import { withAdvisoryLock } from './jobs/advisory-lock.js';

/**
 * Barrido de recuperación: completa lo que el push perdió y comparte el
 * normalizador con él (`AD-30`). Corre cada cinco minutos bajo el candado
 * compartido, pide `cursor - 10 min` por equipo —`now() - 24 h` si no hay
 * cursor— y avanza el cursor solo después de confirmar cada equipo.
 */

/** Clave del advisory lock del barrido: un solo barrido a la vez por despliegue. */
export const SWEEP_ADVISORY_LOCK_KEY = 20_261_211;

export interface SweepQueryable {
  query<T = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[]; rowCount: number | null }>;
}

export interface SweepClient extends SweepQueryable {
  release(): void;
}

export interface SweepPool {
  connect(): Promise<SweepClient>;
}

export interface SweepProgress {
  devices: number;
  accepted: number;
  duplicated: number;
  quarantined: number;
}

export interface SweepResult extends SweepProgress {
  /** `true` cuando otro proceso tiene el advisory lock. */
  skipped: boolean;
  runId: string | null;
  error: string | null;
}

export interface SweepOptions {
  pool: SweepPool;
  traccar: TraccarClient;
  now?: () => Date;
  log?: (event: Record<string, unknown>) => void;
  /** Zona de la instalación para la fecha operativa del arranque. */
  appTimezone?: string;
  /**
   * Dispara el arranque del viaje del punto que probó la salida del corralón.
   * El `worker` no puede abrir esa transacción: la pide por el contrato interno
   * de E02 después del commit (AD-30, INV-3).
   */
  onStartTrip?: StartTripNotifier;
}

interface DeviceRow {
  id: string;
  imei: string;
}

interface CursorRow {
  last_origin_time: Date | string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function runSweepOnce(options: SweepOptions): Promise<SweepResult> {
  const now = options.now ?? (() => new Date());
  const log = options.log ?? (() => undefined);
  const progress: SweepProgress = { devices: 0, accepted: 0, duplicated: 0, quarantined: 0 };

  const outcome = await withAdvisoryLock({
    pool: options.pool,
    key: SWEEP_ADVISORY_LOCK_KEY,
    busyEvent: 'telemetry_sweep_skipped',
    log,
    run: async (client) => {
      // La corrida abandonada se cierra en el mantenimiento de particiones, que
      // corre aunque el barrido esté apagado.

      const startedAt = now();
      const run = await client.query<{ id: string }>(
        'INSERT INTO ingest_runs (started_at) VALUES ($1) RETURNING id',
        [startedAt],
      );
      const runId: string | null = run.rows[0]?.id ?? null;

      try {
        const errors = await sweepDevices(client, options.traccar, startedAt, progress, {
          log,
          appTimezone: options.appTimezone ?? DEFAULT_APP_TIMEZONE,
          onStartTrip: options.onStartTrip,
        });
        // Un equipo que falla no aborta a los que ordenan después: la corrida
        // cierra con su `error` escrito y el cursor del equipo fallido quieto.
        const errorText = errors.length > 0 ? errors.join('; ') : null;
        await client.query(
          `UPDATE ingest_runs
            SET finished_at = $2, devices = $3, accepted = $4, duplicated = $5,
                quarantined = $6, error = $7
          WHERE id = $1`,
          [
            runId,
            now(),
            progress.devices,
            progress.accepted,
            progress.duplicated,
            progress.quarantined,
            errorText,
          ],
        );
        log({ event: 'telemetry_sweep_finished', error: errorText, ...progress });
        return { skipped: false, runId, error: errorText, ...progress };
      } catch (error) {
        const message = errorMessage(error);
        // El cursor del equipo en curso no se toca: el siguiente intento vuelve a
        // pedir la misma ventana (E05-REQ-12).
        await client
          .query(
            `UPDATE ingest_runs
              SET finished_at = $2, devices = $3, accepted = $4, duplicated = $5,
                  quarantined = $6, error = $7
            WHERE id = $1`,
            [
              runId,
              now(),
              progress.devices,
              progress.accepted,
              progress.duplicated,
              progress.quarantined,
              message,
            ],
          )
          .catch(() => undefined);
        log({ event: 'telemetry_sweep_failed', message, ...progress });
        return { skipped: false, runId, error: message, ...progress };
      }
    },
  });
  if (!outcome.acquired) {
    // Otro proceso ya barre: esta corrida se salta sin dejar rastro en
    // `ingest_runs`, que solo registra corridas que de verdad corrieron.
    return { skipped: true, runId: null, error: null, ...progress };
  }
  return outcome.value;
}

/**
 * Recorre los equipos uno por uno. El fallo de un equipo se aísla: se anota, se
 * sigue con los demás y su cursor queda quieto, así que el siguiente intento
 * vuelve a pedir la misma ventana para él (E05-REQ-12). Solo un fallo de la
 * propia corrida —listar equipos, abrir el `ingest_runs`— la aborta.
 */
async function sweepDevices(
  client: SweepQueryable,
  traccar: TraccarClient,
  now: Date,
  progress: SweepProgress,
  options: {
    log: (event: Record<string, unknown>) => void;
    appTimezone: string;
    onStartTrip?: StartTripNotifier;
  },
): Promise<string[]> {
  // Solo equipos con fila en `devices`: un IMEI que Traccar conoce y Geokontrol
  // no es un alta pendiente de E07 y no produce punto.
  const devices = await client.query<DeviceRow>(
    'SELECT id, imei FROM devices WHERE is_active ORDER BY imei',
  );
  // `uniqueId -> id` se resuelve en cada corrida: el id numérico de Traccar es
  // interno y no se guarda.
  const traccarDevices = await traccar.listDevices();
  const idByUniqueId = new Map<string, number>();
  for (const device of traccarDevices) {
    idByUniqueId.set(device.uniqueId, device.id);
  }

  const errors: string[] = [];

  for (const device of devices.rows) {
    progress.devices += 1;
    const traccarId = idByUniqueId.get(device.imei);
    if (traccarId === undefined) continue;

    try {
      await sweepDevice(client, traccar, device, traccarId, now, progress, options);
    } catch (error) {
      errors.push(`${device.imei}: ${errorMessage(error)}`);
    }
  }

  return errors;
}

async function sweepDevice(
  client: SweepQueryable,
  traccar: TraccarClient,
  device: DeviceRow,
  traccarId: number,
  now: Date,
  progress: SweepProgress,
  options: {
    log: (event: Record<string, unknown>) => void;
    appTimezone: string;
    onStartTrip?: StartTripNotifier;
  },
): Promise<void> {
  const cursor = await client.query<CursorRow>(
    'SELECT last_origin_time FROM ingest_cursors WHERE device_id = $1',
    [device.id],
  );
  const window = computeSweepWindow(cursor.rows[0]?.last_origin_time ?? null, now);

  const positions = await traccar.listPositions({
    deviceId: traccarId,
    from: window.from,
    to: window.to,
  });

  let lastConfirmed: Date | null = null;
  for (const position of positions) {
    const stored = await storePosition(
      client,
      device.imei,
      traccarId,
      position,
      options.appTimezone,
    );
    progress[stored.outcome] += 1;

    // El punto ya está confirmado: el arranque se pide al `api` y un fallo de
    // la llamada no revierte la telemetría, solo se registra.
    if (stored.startTrip !== null && options.onStartTrip !== undefined) {
      try {
        await options.onStartTrip(stored.startTrip);
      } catch (error) {
        options.log({
          event: 'telemetry_sweep_start_trip_failed',
          message: errorMessage(error),
          unitId: stored.startTrip.unitId,
        });
      }
    }

    const originTime = originTimeOf(position);

    // El cierre corre en su propia transacción sobre el mismo cliente, después
    // del commit del punto: un fallo se registra y el trabajo horario lo
    // reintenta con la misma evidencia (`E05-REQ-51`, `INV-5`).
    if (stored.closeTrip !== null) {
      const signal = stored.closeTrip;
      try {
        const closed = await withTransactionOnClient(client, (tx) =>
          closeTrip(tx, {
            tripId: signal.tripId,
            closedAt: signal.closedAt,
            closeSource: 'automatico',
          }),
        );
        if (!closed.closed) {
          options.log({
            event: 'telemetry_sweep_close_skipped',
            tripId: signal.tripId,
            reason: closed.skippedReason,
          });
        }
      } catch (error) {
        options.log({
          event: 'telemetry_sweep_close_failed',
          message: errorMessage(error),
          tripId: signal.tripId,
        });
      }
    }

    // Historia atrasada (`E05-REQ-58`): el punto aceptado recalcula el veredicto
    // de un viaje cerrado no congelado, en su propia transacción y sin cortar
    // el barrido si falla.
    if (stored.outcome === 'accepted' && stored.unitId !== null && originTime !== null) {
      try {
        await withTransactionOnClient(client, async (tx) => {
          await recalculateVerdictsForPoint(tx, {
            unitId: stored.unitId!,
            originTime: originTime,
          });
          await enqueueFuelRecalcForPoint(tx, {
            unitId: stored.unitId!,
            originTime: originTime,
          });
        });
      } catch (error) {
        options.log({
          event: 'telemetry_sweep_verdict_failed',
          message: errorMessage(error),
          unitId: stored.unitId,
        });
      }
    }

    // La cuarentena también se confirma: el cursor avanza para no volver a
    // guardar el mismo sobre cada cinco minutos.
    if (originTime !== null && (lastConfirmed === null || originTime > lastConfirmed)) {
      lastConfirmed = originTime;
    }
  }

  if (lastConfirmed !== null) {
    // `LEAST(..., now())`: un punto con la hora adelantada no deja el cursor por
    // delante del reloj, que es lo que vaciaría la ventana del barrido.
    await client.query(
      `INSERT INTO ingest_cursors (device_id, last_origin_time, last_swept_at)
       VALUES ($1, LEAST($2, now()), now())
       ON CONFLICT (device_id) DO UPDATE
         SET last_origin_time = LEAST(
               GREATEST(ingest_cursors.last_origin_time, EXCLUDED.last_origin_time),
               now()
             ),
             last_swept_at = now(),
             updated_at = now()`,
      [device.id, lastConfirmed],
    );
  }
}

async function storePosition(
  client: SweepQueryable,
  imei: string,
  traccarId: number,
  position: TraccarPositionDto,
  appTimezone: string,
): Promise<StoreResult> {
  const mapped = mapTraccarEnvelope({ device: { id: traccarId, uniqueId: imei }, position });
  return withTransactionOnClient(client, async (tx) => {
    if (mapped.kind === 'event') {
      return normalizeAndStore(tx, mapped.event, { appTimezone });
    }
    return storeQuarantine(tx, {
      imei: mapped.imei,
      source: mapped.source,
      originTime: mapped.originTime,
      reason: mapped.reason,
      payload: mapped.raw,
    });
  });
}

function originTimeOf(position: TraccarPositionDto): Date | null {
  if (typeof position.fixTime !== 'string') return null;
  const parsed = new Date(position.fixTime);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
