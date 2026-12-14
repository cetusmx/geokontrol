import { DEVICE_REPORTING_WINDOW_MINUTES, getTodayInTimezone } from '@geokontrol/core';
import {
  CLOSE_GATE_MIN_MINUTES,
  CLOSE_GATE_RATIO,
  START_NO_TELEMETRY_WINDOW_MINUTES,
  START_TELEMETRY_LOOKBACK_MINUTES,
  TRIP_UNCLOSED_HOURS,
  closeTrip,
  freezeDueVerdicts,
  hasCorralonExit,
  loadOpenDeliveryStops,
  openAlert,
  resolveAlertAutomatically,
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
 * 3. Recuperación del aviso mudo: si la alerta de arranque no se pudo escribir
 *    cuando el viaje arrancó, el trabajo la abre después con la hora del
 *    arranque (`E05-REQ-32`).
 */

/** Clave del advisory lock del chequeo nocturno; distinta de la del barrido. */
export const DAILY_ADVISORY_LOCK_KEY = 20_261_212;

/** Clave del trabajo de arranques pendientes: una sola corrida a la vez. */
export const PENDING_START_ADVISORY_LOCK_KEY = 20_261_213;

/** Clave del trabajo del aviso mudo: una sola corrida a la vez. */
export const MUTE_START_ADVISORY_LOCK_KEY = 20_261_214;

/** Clave del trabajo de cierres pendientes: una sola corrida a la vez. */
export const PENDING_CLOSE_ADVISORY_LOCK_KEY = 20_261_215;

/** Clave del aviso de viaje sin cerrar: una sola corrida a la vez. */
export const UNCLOSED_TRIP_ADVISORY_LOCK_KEY = 20_261_216;

/** Clave de la resolución de envíos abiertos: una sola corrida a la vez. */
export const OPEN_SHIPMENTS_ADVISORY_LOCK_KEY = 20_261_217;

/** Clave del congelamiento de veredictos: una sola corrida a la vez. */
export const VERDICT_FREEZE_ADVISORY_LOCK_KEY = 20_261_218;

/**
 * Ventana de recuperación de los arranques pendientes. El trabajo mira cada
 * hora, pero la salida que recupera puede ser de ayer: una que cruzó la
 * medianoche pertenece a la fecha operativa del hecho, no a la del reloj. El
 * tope de un día evita arrancar viajes viejos que quedaron `asignado`.
 */
const PENDING_START_RECOVERY_HOURS = 24;

/** Lo mismo para el aviso mudo: el arranque que se recupera es reciente. */
const MUTE_START_RECOVERY_HOURS = 24;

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
                -- Una unidad con el corralón vigente "inside" no está perdida:
                -- el aviso busca la noche sin registro, no la permanencia. La
                -- evidencia de la estancia —dos puntos y cinco minutos— decide
                -- "KR-3.2", no este aviso, y la llave del corralón vigente hace
                -- que un id viejo o recreado no silencie la noche
                -- ("E05-REQ-33").
                SELECT 1
                  FROM unit_geofence_state s
                 WHERE s.unit_id = u.id
                   AND s.geofence_key = 'corralon:' || $3::text
                   AND s.inside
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
              // El plazo lo calcula el backend con la zona de la instalación: la
              // fila del tablero lo muestra tal cual y no re-deriva la hora.
              deadlineAt: new Date(deadline).toISOString(),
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

export interface PendingStartOptions {
  pool: DailyPool;
  appTimezone: string;
  /** El mismo notificador del barrido: pide el arranque por contrato interno. */
  notifier: StartTripNotifier;
  now?: Date;
  log?: (event: Record<string, unknown>) => void;
}

export interface PendingStartResult {
  /** `true` cuando otro proceso o la corrida anterior tiene el advisory lock. */
  skipped: boolean;
  /** Viajes asignados con salida de corralón registrada dentro de la compuerta. */
  candidates: number;
  /** Arranques que E02 confirmó (`started: true`). */
  started: number;
  /** Llamadas que respondieron 2xx sin arrancar: la evidencia no era de este viaje. */
  skippedTrips: number;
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
 * pendiente: viaje `asignado`, sin `started_at`, salida registrada **de ese
 * viaje** dentro de la compuerta de 60 min.
 *
 * La fecha operativa es la **del hecho**, no la del reloj: el viaje se compara
 * contra la fecha local de la salida (`origin_time`), igual que
 * `startTripByUnit`. Una salida a las 23:58 revisada a las 00:05 sigue siendo
 * del día operativo anterior y se recupera. La ventana de un día acota lo que
 * se mira para no arrancar viajes viejos que quedaron `asignado`.
 *
 * Corre bajo `pg_try_advisory_lock`: dos corridas —la del temporizador anterior
 * y la nueva, o dos procesos— no se solapan ni notifican dos veces. Es
 * idempotente además por partida doble: el viaje que arranca deja de cumplir la
 * condición y `startTripByUnit` no vuelve a tocar un viaje `en_curso`.
 */
export async function runPendingStartCheck(
  options: PendingStartOptions,
): Promise<PendingStartResult> {
  const now = options.now ?? new Date();
  const log = options.log ?? (() => undefined);
  const result: PendingStartResult = {
    skipped: false,
    candidates: 0,
    started: 0,
    skippedTrips: 0,
    failed: 0,
  };

  const client = await options.pool.connect();
  let locked = false;
  try {
    const lock = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS locked',
      [PENDING_START_ADVISORY_LOCK_KEY],
    );
    locked = lock.rows[0]?.locked === true;
    if (!locked) {
      log({ event: 'telemetry_pending_start_check_skipped', reason: 'advisory_lock_busy' });
      return { ...result, skipped: true };
    }

    const pending = await client.query<PendingStartRow>(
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
                  AND g.origin_time >= $2::timestamptz - ($4::int * interval '1 hour')
                ORDER BY g.origin_time DESC
                LIMIT 1
              ) e ON true
         WHERE t.status = 'asignado'
           AND t.started_at IS NULL
           AND t.operational_date = (e.origin_time AT TIME ZONE $1)::date
         ORDER BY e.origin_time ASC`,
      [
        options.appTimezone,
        now,
        START_TELEMETRY_LOOKBACK_MINUTES,
        PENDING_START_RECOVERY_HOURS,
      ],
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
          result.skippedTrips += 1;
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
        candidates: result.candidates,
        started: result.started,
        skipped: result.skippedTrips,
        failed: result.failed,
      });
    }
    return result;
  } finally {
    if (locked) {
      await client
        .query('SELECT pg_advisory_unlock($1)', [PENDING_START_ADVISORY_LOCK_KEY])
        .catch(() => undefined);
    }
    client.release();
  }
}

export interface MuteStartOptions {
  pool: DailyPool;
  now?: Date;
  log?: (event: Record<string, unknown>) => void;
}

export interface MuteStartResult {
  /** `true` cuando otro proceso o la corrida anterior tiene el advisory lock. */
  skipped: boolean;
  /** Viajes de hoy `en_curso` sin aviso de arranque. */
  candidates: number;
  /** Avisos abiertos; un chequeo repetido abre cero. */
  opened: number;
}

interface MuteStartRow {
  trip_id: string;
  unit_id: string;
  started_at: Date;
}

/**
 * Recupera el aviso de arranque mudo que no se pudo escribir (`E05-REQ-32`).
 *
 * El aviso se abre por hechos deterministas —la hora del arranque y los puntos
 * previos—, así que un trabajo puede abrirlo tarde sin inventar nada: viaje
 * `en_curso` con un arranque de las últimas 24 h, sin ninguna fila
 * `arranque:<tripId>` y sin un punto válido en `[started_at − 30 min,
 * started_at]`. La ventana es sobre el hecho y no sobre la fecha operativa: un
 * arranque manual después de la medianoche de un viaje fechado el día anterior
 * también se recupera. La hora del aviso es la del arranque, no la del chequeo.
 * La llave `arranque:<tripId>` y la comprobación previa evitan el duplicado.
 */
export async function runMuteStartCheck(
  options: MuteStartOptions,
): Promise<MuteStartResult> {
  const now = options.now ?? new Date();
  const log = options.log ?? (() => undefined);
  const result: MuteStartResult = { skipped: false, candidates: 0, opened: 0 };

  const client = await options.pool.connect();
  let locked = false;
  try {
    const lock = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS locked',
      [MUTE_START_ADVISORY_LOCK_KEY],
    );
    locked = lock.rows[0]?.locked === true;
    if (!locked) {
      log({ event: 'telemetry_mute_start_check_skipped', reason: 'advisory_lock_busy' });
      return { ...result, skipped: true };
    }

    const candidates = await client.query<MuteStartRow>(
      `SELECT t.id AS trip_id,
              t.unit_id,
              t.started_at
         FROM trips t
        WHERE t.status = 'en_curso'
          AND t.started_at IS NOT NULL
          AND t.started_at >= $1::timestamptz - ($2::int * interval '1 hour')
          AND NOT EXISTS (
                SELECT 1
                  FROM alerts a
                 WHERE a.dedupe_key = 'arranque:' || t.id::text
              )
          AND NOT EXISTS (
                SELECT 1
                  FROM telemetry_points p
                 WHERE p.unit_id = t.unit_id
                   AND p.valid
                   AND p.origin_time >= t.started_at - ($3::int * interval '1 minute')
                   AND p.origin_time <= t.started_at
              )
        ORDER BY t.started_at ASC`,
      [now, MUTE_START_RECOVERY_HOURS, START_NO_TELEMETRY_WINDOW_MINUTES],
    );
    result.candidates = candidates.rows.length;
    if (candidates.rows.length === 0) return result;

    await withTransactionOnClient(client, async (tx) => {
      for (const row of candidates.rows) {
        const startedAt = new Date(row.started_at);
        const id = await openAlert(tx, {
          type: 'arranque_sin_telemetria',
          unitId: row.unit_id,
          tripId: row.trip_id,
          originTime: startedAt,
          dedupeKey: `arranque:${row.trip_id}`,
          detail: {
            startedAt: startedAt.toISOString(),
            windowMinutes: START_NO_TELEMETRY_WINDOW_MINUTES,
          },
        });
        if (id !== null) result.opened += 1;
      }
    });

    log({
      event: 'telemetry_mute_start_check_finished',
      candidates: result.candidates,
      opened: result.opened,
    });
    return result;
  } finally {
    if (locked) {
      await client
        .query('SELECT pg_advisory_unlock($1)', [MUTE_START_ADVISORY_LOCK_KEY])
        .catch(() => undefined);
    }
    client.release();
  }
}


/* ------------------------------------------------------------------ *
 * Cierre del viaje y veredicto (E05-REQ-51..55, E05-REQ-59)
 * ------------------------------------------------------------------ */

export interface PendingCloseOptions {
  pool: DailyPool;
  now?: Date;
  log?: (event: Record<string, unknown>) => void;
}

export interface PendingCloseResult {
  /** `true` cuando otro proceso tiene el advisory lock. */
  skipped: boolean;
  /**
   * Viajes con la entrada al corralón en la compuerta y sin cierre. La salida
   * del corralón no filtra aquí: se comprueba por candidato con el predicado
   * compartido del regreso (`REQ-01`), porque la misma consulta sirve al log.
   */
  candidates: number;
  closed: number;
  /**
   * Viajes que no se cerraron porque ninguna `salida` del corralón prueba que
   * la unidad estaba fuera al arrancar (`REQ-02`, `REQ-04`). Va aparte de
   * `skippedTrips` para que el log no confunda «nunca salió» con «el viaje ya
   * no estaba en curso».
   */
  skippedNoExit: number;
  /**
   * Viajes que `closeTrip` no cerró: ya no están `en_curso` (`not_in_progress`),
   * otro proceso los cerró (`already_closed`) o la hora quedó fuera de rango.
   */
  skippedTrips: number;
  failed: number;
}

/**
 * Foto de la consulta de candidatos. `status` y `started_at` pueden envejecer:
 * la decisión usa la relectura bajo `FOR UPDATE` dentro de la transacción.
 */
interface PendingCloseRow {
  trip_id: string;
  unit_id: string;
  status: string;
  started_at: Date;
  origin_time: Date;
}

/**
 * Cierra los viajes cuyo cierre automático se perdió (`E05-REQ-51`).
 *
 * La evidencia ya está en la base: la fila `entrada` del corralón solo existe
 * después de la permanencia de cinco minutos con dos puntos. Si el cierre falló
 * —la API estaba caída, la transacción se cortó—, el viaje sigue `en_curso` y
 * ningún punto posterior repite la señal, porque la estancia ya está registrada.
 * Este trabajo la usa como intención pendiente: viaje abierto de esa unidad con
 * la entrada en la compuerta del regreso o después.
 *
 * La compuerta se recalcula con la misma fórmula que el ingestor
 * (`planned_return_at − max(30 min, 10 %)`) en la base, para que la zona horaria
 * y los intervalos los resuelva PostgreSQL. `closeTrip` decide si el viaje era
 * cerrable: uno `asignado` se cuenta como salto, no se cierra.
 *
 * La entrada sola no es un regreso: el mismo predicado del ingestor
 * (`hasCorralonExit`) exige una `salida` del corralón de la unidad que pruebe
 * que estaba fuera al arrancar —la de la ventana de hoy o la que abrió la
 * ausencia vigente— y el extremo superior es la entrada del candidato, nunca
 * `now`. Sin ella el viaje no se cierra ni se juzga, se cuenta en
 * `skippedNoExit` con `reason: 'no_exit'` y la única salida operativa sigue
 * siendo `viaje_sin_cerrar` (`REQ-02`, `REQ-04`).
 *
 * La foto de candidatos puede envejecer: el viaje pudo arrancar, cerrarse o
 * cancelarse entre el `SELECT` y este bucle. Por eso la decisión se toma con
 * `status` y `started_at` releídos bajo `FOR UPDATE` dentro de la misma
 * transacción que escribe el cierre, no con las columnas del snapshot.
 */
export async function runPendingCloseCheck(
  options: PendingCloseOptions,
): Promise<PendingCloseResult> {
  const now = options.now ?? new Date();
  const log = options.log ?? (() => undefined);
  const result: PendingCloseResult = {
    skipped: false,
    candidates: 0,
    closed: 0,
    skippedNoExit: 0,
    skippedTrips: 0,
    failed: 0,
  };

  const client = await options.pool.connect();
  let locked = false;
  try {
    const lock = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS locked',
      [PENDING_CLOSE_ADVISORY_LOCK_KEY],
    );
    locked = lock.rows[0]?.locked === true;
    if (!locked) {
      log({ event: 'telemetry_pending_close_check_skipped', reason: 'advisory_lock_busy' });
      return { ...result, skipped: true };
    }

    const pending = await client.query<PendingCloseRow>(
      `SELECT t.id AS trip_id,
              t.unit_id,
              t.status,
              t.started_at,
              e.origin_time
         FROM trips t
         JOIN LATERAL (
               SELECT g.origin_time
                 FROM geofence_events g
                WHERE g.trip_id = t.id
                  AND g.geofence_kind = 'corralon'
                  AND g.event = 'entrada'
                  AND g.origin_time <= $1::timestamptz
                ORDER BY g.origin_time DESC
                LIMIT 1
              ) e ON true
        WHERE t.status IN ('asignado', 'en_curso')
          AND t.started_at IS NOT NULL
          AND t.planned_return_at IS NOT NULL
          AND e.origin_time >= t.started_at
          AND e.origin_time >= t.planned_return_at
              - GREATEST(
                  ($2::int * interval '1 minute'),
                  (t.planned_return_at - t.planned_departure_at) * $3::float8
                )
        ORDER BY e.origin_time ASC`,
      [now, CLOSE_GATE_MIN_MINUTES, CLOSE_GATE_RATIO],
    );
    result.candidates = pending.rows.length;

    for (const row of pending.rows) {
      try {
        const outcome = await withTransactionOnClient(client, async (tx) => {
          // La foto de la consulta envejece: el viaje pudo arrancar, cerrarse o
          // cancelarse entre el `SELECT` de candidatos y este punto. Se decide
          // con la fila bloqueada, en la misma transacción que escribe.
          const fresh = await tx.query<{ status: string; started_at: Date | null }>(
            `SELECT status, started_at
               FROM trips
              WHERE id = $1
              FOR UPDATE`,
            [row.trip_id],
          );
          const trip = fresh.rows[0];
          if (trip !== undefined && trip.status === 'en_curso' && trip.started_at !== null) {
            // La entrada al corralón solo es un regreso si la unidad se había
            // ido: el extremo superior es la entrada juzgada, no el reloj.
            const exit = await hasCorralonExit(tx, {
              unitId: row.unit_id,
              startedAt: new Date(trip.started_at),
              notAfter: new Date(row.origin_time),
            });
            if (exit === null) {
              return { noExit: true, closed: null, exit: null };
            }
            const closed = await closeTrip(tx, {
              tripId: row.trip_id,
              closedAt: new Date(row.origin_time),
              closeSource: 'automatico',
            });
            return { noExit: false, closed, exit };
          }
          // Ya no está en curso (o perdió el arranque): `closeTrip` reporta el
          // motivo real (`not_in_progress`, `already_closed`, `before_start`).
          const closed = await closeTrip(tx, {
            tripId: row.trip_id,
            closedAt: new Date(row.origin_time),
            closeSource: 'automatico',
          });
          return { noExit: false, closed, exit: null };
        });

        if (outcome.noExit) {
          result.skippedNoExit += 1;
          log({
            event: 'telemetry_pending_close_skipped',
            tripId: row.trip_id,
            unitId: row.unit_id,
            reason: 'no_exit',
          });
          continue;
        }
        if (outcome.closed === null) continue;

        if (outcome.closed.closed) {
          result.closed += 1;
          // `INV-5`: el cierre deja enlazada la salida que lo justificó.
          log({
            event: 'telemetry_pending_close_closed',
            tripId: row.trip_id,
            unitId: row.unit_id,
            closedAt: outcome.closed.closedAt?.toISOString() ?? null,
            exitId: outcome.exit?.id ?? null,
            exitOriginTime: outcome.exit?.originTime.toISOString() ?? null,
          });
        } else {
          result.skippedTrips += 1;
          log({
            event: 'telemetry_pending_close_skipped',
            tripId: row.trip_id,
            unitId: row.unit_id,
            reason: outcome.closed.skippedReason,
          });
        }
      } catch (error) {
        result.failed += 1;
        log({
          event: 'telemetry_pending_close_failed',
          tripId: row.trip_id,
          unitId: row.unit_id,
          message: errorMessage(error),
        });
      }
    }

    if (result.candidates > 0) {
      log({
        event: 'telemetry_pending_close_finished',
        candidates: result.candidates,
        closed: result.closed,
        skippedNoExit: result.skippedNoExit,
        skipped: result.skippedTrips,
        failed: result.failed,
      });
    }
    return result;
  } finally {
    if (locked) {
      await client
        .query('SELECT pg_advisory_unlock($1)', [PENDING_CLOSE_ADVISORY_LOCK_KEY])
        .catch(() => undefined);
    }
    client.release();
  }
}

export interface UnclosedTripOptions {
  pool: DailyPool;
  now?: Date;
  log?: (event: Record<string, unknown>) => void;
}

export interface UnclosedTripResult {
  skipped: boolean;
  /** Viajes `en_curso` con el regreso vencido hace más de dos horas. */
  candidates: number;
  opened: number;
}

interface UnclosedTripRow {
  trip_id: string;
  unit_id: string;
  planned_return_at: Date;
  late_minutes: string | number;
  reporting: boolean;
}

/**
 * Avisa el viaje que no vuelve (`E05-REQ-54`).
 *
 * Pasan dos horas del regreso planeado y el viaje sigue `en_curso`: el camión no
 * volvió o volvió fuera del radio del corralón. No se abre si hay un
 * `cierre_sugerido` activo del mismo viaje —la unidad sí volvió y espera la
 * decisión del supervisor— ni si ya hay un `viaje_sin_cerrar` de este viaje.
 * Sin `planned_return_at` no se evalúa: el viaje no declaró cuándo vuelve.
 *
 * El detalle guarda los minutos de retraso y si la unidad sigue reportando,
 * porque «sigue en ruta» y «sin reporte» son problemas distintos.
 */
export async function runUnclosedTripCheck(
  options: UnclosedTripOptions,
): Promise<UnclosedTripResult> {
  const now = options.now ?? new Date();
  const log = options.log ?? (() => undefined);
  const result: UnclosedTripResult = { skipped: false, candidates: 0, opened: 0 };

  const client = await options.pool.connect();
  let locked = false;
  try {
    const lock = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS locked',
      [UNCLOSED_TRIP_ADVISORY_LOCK_KEY],
    );
    locked = lock.rows[0]?.locked === true;
    if (!locked) {
      log({ event: 'telemetry_unclosed_trip_check_skipped', reason: 'advisory_lock_busy' });
      return { ...result, skipped: true };
    }

    const candidates = await client.query<UnclosedTripRow>(
      `SELECT t.id AS trip_id,
              t.unit_id,
              t.planned_return_at,
              -- El atraso se cuenta desde el regreso planeado, no desde el
              -- vencimiento del aviso: un viaje que volvió 5 h tarde declara
              -- 300 minutos, no los 180 que pasaron desde las dos horas.
              (extract(epoch FROM ($1::timestamptz - t.planned_return_at)) / 60)::int
                AS late_minutes,
              EXISTS (
                SELECT 1
                  FROM unit_reporting r
                 WHERE r.unit_id = t.unit_id
                   AND r.last_seen_at >= $1::timestamptz
                       - ($3::int * interval '1 minute')
              ) AS reporting
         FROM trips t
        WHERE t.status = 'en_curso'
          AND t.planned_return_at IS NOT NULL
          AND t.planned_return_at + ($2::int * interval '1 hour') <= $1::timestamptz
          AND NOT EXISTS (
                SELECT 1
                  FROM alerts a
                 WHERE a.dedupe_key = 'cierre_sugerido:' || t.id::text
                   AND a.status = 'activa'
              )
          AND NOT EXISTS (
                SELECT 1
                  FROM alerts a
                 WHERE a.dedupe_key = 'viaje_sin_cerrar:' || t.id::text
              )
        ORDER BY t.planned_return_at ASC`,
      [now, TRIP_UNCLOSED_HOURS, DEVICE_REPORTING_WINDOW_MINUTES],
    );
    result.candidates = candidates.rows.length;
    if (candidates.rows.length === 0) return result;

    await withTransactionOnClient(client, async (tx) => {
      for (const row of candidates.rows) {
        const id = await openAlert(tx, {
          type: 'viaje_sin_cerrar',
          unitId: row.unit_id,
          tripId: row.trip_id,
          // La hora del hecho es el vencimiento del plazo, no la del chequeo.
          originTime: new Date(
            new Date(row.planned_return_at).getTime() + TRIP_UNCLOSED_HOURS * 3_600_000,
          ),
          dedupeKey: `viaje_sin_cerrar:${row.trip_id}`,
          detail: {
            plannedReturnAt: new Date(row.planned_return_at).toISOString(),
            lateMinutes: Number(row.late_minutes),
            reporting: row.reporting === true,
          },
        });
        if (id !== null) result.opened += 1;
      }
    });

    log({
      event: 'telemetry_unclosed_trip_check_finished',
      candidates: result.candidates,
      opened: result.opened,
    });
    return result;
  } finally {
    if (locked) {
      await client
        .query('SELECT pg_advisory_unlock($1)', [UNCLOSED_TRIP_ADVISORY_LOCK_KEY])
        .catch(() => undefined);
    }
    client.release();
  }
}

export interface OpenShipmentsOptions {
  pool: DailyPool;
  now?: Date;
  log?: (event: Record<string, unknown>) => void;
}

export interface OpenShipmentsResult {
  skipped: boolean;
  /** Alertas `envios_abiertos` activas revisadas. */
  candidates: number;
  resolved: number;
  /** Alertas cuyo intento falló; el siguiente chequeo vuelve a intentarlo. */
  failed: number;
}

interface OpenShipmentsRow {
  id: string;
  trip_id: string;
  unit_id: string;
  dedupe_key: string;
}

/**
 * Resuelve el aviso de envíos abiertos cuando la evidencia llega después del
 * cierre (`E05-REQ-55`).
 *
 * El cierre abre la alerta con las paradas de entrega sin visita; una entrega
 * que la unidad hizo y el ingestor registró más tarde deja la alerta abierta sin
 * motivo. La regla es la misma que la del cierre: todas las paradas de entrega
 * del viaje tienen su fila `entrada`.
 */
export async function runOpenShipmentsCheck(
  options: OpenShipmentsOptions,
): Promise<OpenShipmentsResult> {
  const log = options.log ?? (() => undefined);
  const result: OpenShipmentsResult = { skipped: false, candidates: 0, resolved: 0, failed: 0 };

  const client = await options.pool.connect();
  let locked = false;
  try {
    const lock = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS locked',
      [OPEN_SHIPMENTS_ADVISORY_LOCK_KEY],
    );
    locked = lock.rows[0]?.locked === true;
    if (!locked) {
      log({ event: 'telemetry_open_shipments_check_skipped', reason: 'advisory_lock_busy' });
      return { ...result, skipped: true };
    }

    const alerts = await client.query<OpenShipmentsRow>(
      `SELECT id, trip_id, unit_id, dedupe_key
         FROM alerts
        WHERE type = 'envios_abiertos'
          AND status = 'activa'
          AND trip_id IS NOT NULL
        ORDER BY opened_at ASC`,
    );
    result.candidates = alerts.rows.length;

    for (const alert of alerts.rows) {
      // Cada alerta es su propia transacción: una que falla se registra y no
      // aborta la resolución de las demás.
      try {
        const open = await loadOpenDeliveryStops(client, {
          tripId: alert.trip_id,
          unitId: alert.unit_id,
        });
        if (open.length > 0) continue;
        const resolved = await withTransactionOnClient(client, (tx) =>
          resolveAlertAutomatically(tx, {
            // La llave se resuelve por la fila, no reconstruida desde el viaje.
            dedupeKey: alert.dedupe_key,
            note: 'Todas las paradas de entrega tienen evidencia: los envíos se cerraron.',
          }),
        );
        result.resolved += resolved.length;
      } catch (error) {
        result.failed += 1;
        log({
          event: 'telemetry_open_shipments_resolve_failed',
          alertId: alert.id,
          tripId: alert.trip_id,
          message: errorMessage(error),
        });
      }
    }

    if (result.candidates > 0) {
      log({
        event: 'telemetry_open_shipments_check_finished',
        candidates: result.candidates,
        resolved: result.resolved,
        failed: result.failed,
      });
    }
    return result;
  } finally {
    if (locked) {
      await client
        .query('SELECT pg_advisory_unlock($1)', [OPEN_SHIPMENTS_ADVISORY_LOCK_KEY])
        .catch(() => undefined);
    }
    client.release();
  }
}

export interface VerdictFreezeOptions {
  pool: DailyPool;
  now?: Date;
  log?: (event: Record<string, unknown>) => void;
}

export interface VerdictFreezeResult {
  skipped: boolean;
  frozen: number;
}

/**
 * Congela los veredictos cuya ventana de reconciliación venció (`E05-REQ-59`).
 *
 * Es el único camino que cierra la ventana: después de congelar, un punto
 * atrasado entra a la historia pero el juicio ya no cambia, porque el juicio
 * guardado con su umbral es el que se compara en los reportes (`INV-9`).
 */
export async function runVerdictFreezeCheck(
  options: VerdictFreezeOptions,
): Promise<VerdictFreezeResult> {
  const now = options.now ?? new Date();
  const log = options.log ?? (() => undefined);
  const result: VerdictFreezeResult = { skipped: false, frozen: 0 };

  const client = await options.pool.connect();
  let locked = false;
  try {
    const lock = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS locked',
      [VERDICT_FREEZE_ADVISORY_LOCK_KEY],
    );
    locked = lock.rows[0]?.locked === true;
    if (!locked) {
      log({ event: 'telemetry_verdict_freeze_skipped', reason: 'advisory_lock_busy' });
      return { ...result, skipped: true };
    }

    const frozen = await withTransactionOnClient(client, (tx) =>
      freezeDueVerdicts(tx, { now }),
    );
    result.frozen = frozen.length;
    log({ event: 'telemetry_verdict_freeze_finished', frozen: result.frozen });
    return result;
  } finally {
    if (locked) {
      await client
        .query('SELECT pg_advisory_unlock($1)', [VERDICT_FREEZE_ADVISORY_LOCK_KEY])
        .catch(() => undefined);
    }
    client.release();
  }
}
