import { getTodayInTimezone } from '@geokontrol/core';
import {
  START_TELEMETRY_LOOKBACK_MINUTES,
  openAlert,
  withTransactionOnClient,
} from '@geokontrol/telemetry';
import type { StartTripNotifier } from './start-trip-client.js';

/**
 * Trabajos horarios del seguimiento (`E05-REQ-33`, `E05-REQ-38`, `KR-3.2`).
 *
 * 1. Aviso nocturno de corralón: corre bajo `pg_try_advisory_lock` y solo actúa
 *    después de `corralon_expected_arrival + corralon_tolerance_minutes` en la
 *    zona de la instalación (`AD-39`). Abre **una** alerta por unidad y día: la
 *    llave `corralon:<unitId>:<YYYY-MM-DD>` y el índice parcial de `alerts`
 *    hacen que repetir el chequeo cada hora no duplique nada. Sin corralón
 *    configurado no se evalúa ni se inventa la geocerca (`E05-REQ-39`).
 * 2. Recuperación de arranques pendientes: si la llamada de arranque falló tras
 *    registrar la salida del corralón, el viaje sigue `asignado`; este trabajo
 *    lo arranca por el mismo notificador del barrido (`E05-REQ-38`).
 */

/** Clave del advisory lock del chequeo nocturno; distinta de la del barrido. */
export const DAILY_ADVISORY_LOCK_KEY = 20_261_212;

const DEFAULT_EXPECTED_ARRIVAL = '20:00';
const DEFAULT_TOLERANCE_MINUTES = 90;

export interface DailyQueryable {
  query<T = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[]; rowCount: number | null }>;
}

export interface DailyClient extends DailyQueryable {
  release(): void;
}

export interface DailyPool {
  connect(): Promise<DailyClient>;
}

export interface CorralonCheckResult {
  /** `true` cuando otro proceso tiene el advisory lock. */
  skipped: boolean;
  /** `false` cuando no hay corralón: no se evalúa ni se crea (`E05-REQ-39`). */
  corralonConfigured: boolean;
  /** `true` cuando todavía no pasó la hora esperada más la tolerancia. */
  tooEarly: boolean;
  /** Unidades activas sin entrada al corralón ese día. */
  missing: number;
  /** Alertas nuevas; un chequeo repetido abre cero. */
  opened: number;
}

export interface CorralonCheckOptions {
  pool: DailyPool;
  appTimezone: string;
  now?: Date;
  log?: (event: Record<string, unknown>) => void;
}

interface SettingsRow {
  configured: boolean;
  corralon_id: string | null;
  expected: string | null;
  tolerance: number | string | null;
}

interface UnitRow {
  id: string;
  code: string;
}

interface DeadlineRow {
  deadline: Date;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function runCorralonCheck(
  options: CorralonCheckOptions,
): Promise<CorralonCheckResult> {
  const now = options.now ?? new Date();
  const log = options.log ?? (() => undefined);
  const result: CorralonCheckResult = {
    skipped: false,
    corralonConfigured: false,
    tooEarly: false,
    missing: 0,
    opened: 0,
  };

  const client = await options.pool.connect();
  let locked = false;
  try {
    const lock = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS locked',
      [DAILY_ADVISORY_LOCK_KEY],
    );
    locked = lock.rows[0]?.locked === true;
    if (!locked) {
      log({ event: 'telemetry_corralon_check_skipped', reason: 'advisory_lock_busy' });
      return { ...result, skipped: true };
    }

    const settingsRes = await client.query<SettingsRow>(
      `SELECT EXISTS (
                SELECT 1 FROM geofences WHERE kind = 'corralon' AND is_active
              ) AS configured,
              (SELECT id::text
                 FROM geofences
                WHERE kind = 'corralon' AND is_active
                ORDER BY id
                LIMIT 1) AS corralon_id,
              (SELECT corralon_expected_arrival::text
                 FROM company_settings WHERE id = 1) AS expected,
              (SELECT corralon_tolerance_minutes
                 FROM company_settings WHERE id = 1) AS tolerance`,
    );
    const settings = settingsRes.rows[0];
    if (settings?.configured !== true || !settings.corralon_id) {
      log({ event: 'telemetry_corralon_check_not_configured' });
      return result;
    }
    result.corralonConfigured = true;

    const expected = settings.expected ?? DEFAULT_EXPECTED_ARRIVAL;
    const tolerance = Number(settings.tolerance ?? DEFAULT_TOLERANCE_MINUTES);
    const localDate = getTodayInTimezone(options.appTimezone, now);

    // El plazo se calcula en la base para que la hora local y el cambio de
    // horario los resuelva PostgreSQL con la zona de la instalación.
    const deadlineRes = await client.query<DeadlineRow>(
      `SELECT (($1::date + $2::time) + ($3::int * interval '1 minute'))
                AT TIME ZONE $4 AS deadline`,
      [localDate, expected, Number.isFinite(tolerance) ? tolerance : DEFAULT_TOLERANCE_MINUTES, options.appTimezone],
    );
    const deadline = deadlineRes.rows[0]?.deadline;
    if (!deadline) return result;
    if (now.getTime() < new Date(deadline).getTime()) {
      log({ event: 'telemetry_corralon_check_too_early', localDate });
      return { ...result, tooEarly: true };
    }

    const units = await client.query<UnitRow>(
      `SELECT u.id, u.code
         FROM units u
        WHERE u.is_active
          AND NOT EXISTS (
                SELECT 1
                  FROM geofence_events e
                 WHERE e.unit_id = u.id
                   AND e.geofence_kind = 'corralon'
                   AND e.event = 'entrada'
                   AND (e.origin_time AT TIME ZONE $1)::date = $2::date
              )
          AND NOT EXISTS (
                SELECT 1
                  FROM alerts a
                 WHERE a.dedupe_key = 'corralon:' || u.id::text || ':' || $2::text
              )
          AND NOT EXISTS (
                -- La entrada se escribe una sola vez por estancia, cuando ya se
                -- cumplieron los dos puntos y los cinco minutos. Solo una
                -- entrada de esa estancia —la del corralón vigente y con hora
                -- posterior a su inicio— cuenta como noche registrada: el
                -- evidence_count por sí solo no prueba la permanencia y un
                -- id viejo de un corralón recreado no silencia el aviso.
                SELECT 1
                  FROM unit_geofence_state s
                 WHERE s.unit_id = u.id
                   AND s.geofence_key = 'corralon:' || $3::text
                   AND s.inside
                   AND EXISTS (
                         SELECT 1
                           FROM geofence_events e
                          WHERE e.unit_id = u.id
                            AND e.geofence_key = s.geofence_key
                            AND e.event = 'entrada'
                            AND e.origin_time >= s.since
                       )
              )
        ORDER BY u.code ASC`,
      [options.appTimezone, localDate, settings.corralon_id],
    );
    result.missing = units.rows.length;

    if (units.rows.length > 0) {
      await withTransactionOnClient(client, async (tx) => {
        for (const unit of units.rows) {
          const id = await openAlert(tx, {
            type: 'corralon_fuera_de_hora',
            unitId: unit.id,
            originTime: new Date(deadline),
            dedupeKey: `corralon:${unit.id}:${localDate}`,
            detail: {
              date: localDate,
              unitCode: unit.code,
              expectedArrival: expected,
              toleranceMinutes: Number.isFinite(tolerance)
                ? tolerance
                : DEFAULT_TOLERANCE_MINUTES,
            },
          });
          if (id !== null) result.opened += 1;
        }
      });
    }

    log({
      event: 'telemetry_corralon_check_finished',
      localDate,
      missing: result.missing,
      opened: result.opened,
    });
    return result;
  } catch (error) {
    // Un fallo de base no tumba al worker: el siguiente chequeo horario vuelve a
    // intentarlo y la llave de deduplicación evita duplicar lo ya abierto.
    log({ event: 'telemetry_corralon_check_failed', message: errorMessage(error) });
    throw error;
  } finally {
    if (locked) {
      await client
        .query('SELECT pg_advisory_unlock($1)', [DAILY_ADVISORY_LOCK_KEY])
        .catch(() => undefined);
    }
    client.release();
  }
}

/** Superficie mínima de base para el trabajo de arranques pendientes. */
export interface PendingStartPool {
  query<T = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[]; rowCount: number | null }>;
}

export interface PendingStartOptions {
  pool: PendingStartPool;
  appTimezone: string;
  /** El mismo notificador del barrido: pide el arranque por contrato interno. */
  notifier: StartTripNotifier;
  now?: Date;
  log?: (event: Record<string, unknown>) => void;
}

export interface PendingStartResult {
  /** Viajes asignados con salida de corralón registrada dentro de la compuerta. */
  candidates: number;
  /** Arranques que E02 confirmó (`started: true`). */
  started: number;
  /** Llamadas que respondieron 2xx sin arrancar: la evidencia no era de este viaje. */
  skipped: number;
  /** Llamadas rechazadas; el siguiente chequeo vuelve a intentarlo. */
  failed: number;
}

interface PendingStartRow {
  trip_id: string;
  unit_id: string;
  origin_time: Date;
}

/**
 * Recupera los arranques que se perdieron (`E05-REQ-38`).
 *
 * La salida del corralón ya quedó como evidencia en `geofence_events`; si la
 * llamada de arranque falló después —la API estaba caída, por ejemplo— el viaje
 * sigue `asignado` y la unidad ya no es «nueva salida», así que ningún punto
 * posterior la arrancaría. Este trabajo usa esa evidencia como intención
 * pendiente: viaje `asignado`, sin `started_at`, fecha operativa de hoy y salida
 * registrada **de ese viaje** dentro de la compuerta de 60 min. La evidencia se
 * correlaciona por `trip_id` y no por unidad: una salida anterior al viaje o de
 * un viaje cancelado no lo arranca.
 *
 * Es idempotente por partida doble: el viaje que arranca deja de cumplir la
 * condición y `startTripByUnit` no vuelve a tocar un viaje `en_curso`.
 */
export async function runPendingStartCheck(
  options: PendingStartOptions,
): Promise<PendingStartResult> {
  const now = options.now ?? new Date();
  const log = options.log ?? (() => undefined);
  const localDate = getTodayInTimezone(options.appTimezone, now);
  const result: PendingStartResult = { candidates: 0, started: 0, skipped: 0, failed: 0 };

  const pending = await options.pool.query<PendingStartRow>(
    `SELECT t.id AS trip_id,
            t.unit_id,
            e.origin_time
       FROM trips t
       JOIN LATERAL (
             SELECT g.origin_time
               FROM geofence_events g
              WHERE g.trip_id = t.id
                AND g.geofence_kind = 'corralon'
                AND g.event = 'salida'
                AND g.origin_time >= t.planned_departure_at - ($3::int * interval '1 minute')
                AND g.origin_time <= $2::timestamptz
              ORDER BY g.origin_time DESC
              LIMIT 1
            ) e ON true
      WHERE t.status = 'asignado'
        AND t.started_at IS NULL
        AND t.operational_date = $1::date
      ORDER BY e.origin_time ASC`,
    [localDate, now, START_TELEMETRY_LOOKBACK_MINUTES],
  );
  result.candidates = pending.rows.length;

  for (const row of pending.rows) {
    try {
      const outcome = await options.notifier({
        unitId: row.unit_id,
        occurredAt: new Date(row.origin_time),
      });
      if (outcome.started) {
        result.started += 1;
      } else {
        // La costura respondió pero E02 no arrancó: la evidencia no era de este
        // viaje o ya no aplica. Se registra y no se cuenta como recuperado.
        result.skipped += 1;
        log({
          event: 'telemetry_pending_start_skipped',
          tripId: row.trip_id,
          unitId: row.unit_id,
        });
      }
    } catch (error) {
      result.failed += 1;
      log({
        event: 'telemetry_pending_start_failed',
        tripId: row.trip_id,
        unitId: row.unit_id,
        message: errorMessage(error),
      });
    }
  }

  if (result.candidates > 0) {
    log({
      event: 'telemetry_pending_start_finished',
      localDate,
      candidates: result.candidates,
      started: result.started,
      skipped: result.skipped,
      failed: result.failed,
    });
  }
  return result;
}
