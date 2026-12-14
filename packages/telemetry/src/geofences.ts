import { DELIVERY_ALERT_MINUTES, getTodayInTimezone } from '@geokontrol/core';
import {
  openAlert,
  resolveAlertAutomatically,
} from './alerts.js';
import { distanceToPolylineMeters, haversineMeters, type Coordinates } from './geo.js';
import { nextSeq } from './live.js';
import type { TelemetryQueryable } from './normalize.js';

/**
 * Evaluación de geocercas por punto que avanza la posición viva (`AD-35`).
 *
 * Corre dentro de la transacción del punto: la evidencia (`geofence_events`),
 * el estado de trabajo (`unit_geofence_state`) y las alertas se escriben con el
 * mismo `client`. La geocerca es evidencia, no estado: un arribo no toca el
 * estado de ningún pedido (`INV-4`) y el cruce no reescribe el plan (`INV-10`).
 *
 * La histéresis es de entrada: al corralón hay que estar dentro cinco minutos y
 * con dos puntos; al corredor, fuera dos puntos o cinco minutos antes de abrir
 * la alerta. La salida es el paso de dentro a fuera, sin tiempo mínimo.
 * La ignición no participa: la regla vale igual para localizador y teléfono.
 */

/** Histéresis de entrada al corralón y de apertura de la salida de corredor. */
export const GEOFENCE_HYSTERESIS_MINUTES = 5;
export const GEOFENCE_HYSTERESIS_POINTS = 2;

/** La salida del corralón arranca el viaje solo dentro de esta ventana. */
export const START_TELEMETRY_LOOKBACK_MINUTES = 60;

/**
 * Compuerta del regreso: `planned_return_at − max(30 min, 10 % de la duración
 * planeada)`. Antes de la compuerta la entrada al corralón es una vuelta a
 * cargar a media ruta y solo abre `cierre_sugerido`; en la compuerta o después
 * es el final del turno y cierra (`E05-REQ-51`..`53`, `AD-37`).
 */
export const CLOSE_GATE_MIN_MINUTES = 30;
export const CLOSE_GATE_RATIO = 0.1;

/** Ventana del aviso de viaje sin cerrar tras el regreso planeado. */
export const TRIP_UNCLOSED_HOURS = 2;

/**
 * Instante de la compuerta. Sin `planned_return_at` no hay compuerta —el viaje
 * no declaró cuándo vuelve— y el cierre automático se abstiene: la entrada
 * abre la sugerencia y decide el supervisor.
 */
export function closeGateAt(
  plannedDepartureAt: Date | string | null,
  plannedReturnAt: Date | string | null,
): Date | null {
  if (plannedReturnAt === null || plannedReturnAt === undefined) return null;
  const returnMs = new Date(plannedReturnAt).getTime();
  if (!Number.isFinite(returnMs)) return null;
  const departureMs =
    plannedDepartureAt === null || plannedDepartureAt === undefined
      ? returnMs
      : new Date(plannedDepartureAt).getTime();
  const durationMs = Number.isFinite(departureMs) ? Math.max(0, returnMs - departureMs) : 0;
  const marginMs = Math.max(CLOSE_GATE_MIN_MINUTES * 60_000, durationMs * CLOSE_GATE_RATIO);
  return new Date(returnMs - marginMs);
}

/** Ventana del aviso de arranque mudo, en los dos sentidos. */
export const START_NO_TELEMETRY_WINDOW_MINUTES = 30;

/**
 * Umbral de demora de E02. Vive en `@geokontrol/core` porque lo comparten la
 * ingesta, el servidor y la pantalla: el contrato de despacho lo fija en
 * `delivery_alert_minutes = 20` y redefinirlo aquí sería una segunda verdad
 * sobre el mismo atraso. Se re-exporta para no cambiar los consumidores.
 */
export { DELIVERY_ALERT_MINUTES };

export interface EvaluateGeofencePoint {
  unitId: string;
  pointId: string;
  originTime: Date;
  lat: number;
  lng: number;
}

export interface GeofenceEvaluationOptions {
  appTimezone: string;
}

/** Señal de arranque que el llamador dispara **después** del commit. */
export interface StartTripSignal {
  unitId: string;
  occurredAt: Date;
}

/**
 * Señal de cierre automático. Se dispara **después** del commit del punto: el
 * cierre abre su propia transacción y un fallo no revierte la evidencia
 * (`E05-REQ-51`). La hora es la del punto que completó la permanencia, nunca la
 * del servidor (`E05-REQ-52`).
 */
export interface CloseTripSignal {
  unitId: string;
  tripId: string;
  closedAt: Date;
}

export interface GeofenceEvaluation {
  startTrip: StartTripSignal | null;
  closeTrip: CloseTripSignal | null;
}

interface SettingsRow {
  telemetry_corridor_width_m: number | string;
  telemetry_stop_radius_m: number | string;
}

interface CorralonRow {
  id: string;
  lat: string | number;
  lng: string | number;
  radius_m: number | string;
}

interface TripRow {
  id: string;
  status: string;
  planned_departure_at: Date;
  planned_return_at: Date | null;
  started_at: Date | null;
  operational_date: string;
}

interface RouteRow {
  version: number;
  geometry: unknown;
}

interface StopRow {
  id: string;
  sequence: number;
  trip_id?: string;
  lat: string | number | null;
  lng: string | number | null;
  eta_at: Date | null;
}

interface StateRow {
  inside: boolean;
  since: Date;
  evidence_count: number;
}

interface GeofenceSettings {
  corridorWidthM: number;
  stopRadiusM: number;
}

const DEFAULT_SETTINGS: GeofenceSettings = { corridorWidthM: 500, stopRadiusM: 150 };

function toNumber(value: string | number | null | undefined, fallback: number): number {
  if (value === null || value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function minutesBetween(from: Date, to: Date): number {
  return (to.getTime() - from.getTime()) / 60_000;
}

/**
 * `evidence_count` es `SMALLINT` y solo importa hasta la histéresis: una unidad
 * estacionada días no debe desbordar la columna y convertir el punto en un 5xx.
 */
function capEvidence(count: number): number {
  return Math.min(count, GEOFENCE_HYSTERESIS_POINTS);
}

async function loadSettings(client: TelemetryQueryable): Promise<GeofenceSettings> {
  const res = await client.query<SettingsRow>(
    `SELECT telemetry_corridor_width_m, telemetry_stop_radius_m
       FROM company_settings
      WHERE id = 1`,
  );
  const row = res.rows[0];
  if (!row) return DEFAULT_SETTINGS;
  return {
    corridorWidthM: toNumber(row.telemetry_corridor_width_m, DEFAULT_SETTINGS.corridorWidthM),
    stopRadiusM: toNumber(row.telemetry_stop_radius_m, DEFAULT_SETTINGS.stopRadiusM),
  };
}

/** Sin corralón no se evalúa esa geocerca y no se inventa una (`E05-REQ-39`). */
async function loadCorralon(client: TelemetryQueryable): Promise<CorralonRow | null> {
  const res = await client.query<CorralonRow>(
    `SELECT id, lat, lng, radius_m
       FROM geofences
      WHERE kind = 'corralon' AND is_active
      ORDER BY id
      LIMIT 1`,
  );
  return res.rows[0] ?? null;
}

async function loadOpenTrip(
  client: TelemetryQueryable,
  unitId: string,
): Promise<TripRow | null> {
  const res = await client.query<TripRow>(
    `SELECT id, status, planned_departure_at, planned_return_at, started_at,
            operational_date::text AS operational_date
       FROM trips
      WHERE unit_id = $1
        AND status IN ('asignado', 'en_curso')
      ORDER BY trip_number ASC
      LIMIT 1`,
    [unitId],
  );
  return res.rows[0] ?? null;
}

async function loadState(
  client: TelemetryQueryable,
  unitId: string,
  key: string,
): Promise<StateRow | null> {
  const res = await client.query<StateRow>(
    `SELECT inside, since, evidence_count
       FROM unit_geofence_state
      WHERE unit_id = $1 AND geofence_key = $2`,
    [unitId, key],
  );
  const row = res.rows[0];
  if (!row) return null;
  return {
    inside: row.inside,
    since: new Date(row.since),
    evidence_count: Number(row.evidence_count),
  };
}

async function saveState(
  client: TelemetryQueryable,
  point: EvaluateGeofencePoint,
  key: string,
  state: StateRow,
): Promise<void> {
  await client.query(
    `INSERT INTO unit_geofence_state (
       unit_id, geofence_key, inside, since, evidence_count, last_point_id
     )
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (unit_id, geofence_key) DO UPDATE
       SET inside = EXCLUDED.inside,
           since = EXCLUDED.since,
           evidence_count = EXCLUDED.evidence_count,
           last_point_id = EXCLUDED.last_point_id`,
    [point.unitId, key, state.inside, state.since, state.evidence_count, point.pointId],
  );
}

/**
 * Escribe el cruce como evidencia. La llave de idempotencia incluye la hora de
 * origen, así que volver a evaluar el mismo cruce no agrega una fila
 * (`E05-REQ-26`). En el corralón la fila `entrada` se fecha con el punto que
 * completó la permanencia —el mismo `originTime` que recibe esta función—, no
 * con el inicio de la estancia: el `since` solo sirve para decidir si la
 * permanencia ya se cumplió.
 */
async function insertEvent(
  client: TelemetryQueryable,
  options: {
    point: EvaluateGeofencePoint;
    tripId: string | null;
    kind: 'corredor' | 'parada' | 'corralon';
    key: string;
    event: 'entrada' | 'salida';
    originTime: Date;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO geofence_events (
       unit_id, trip_id, geofence_kind, geofence_key, event, origin_time, point_id
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT ON CONSTRAINT geofence_events_idempotent DO NOTHING`,
    [
      options.point.unitId,
      options.tripId,
      options.kind,
      options.key,
      options.event,
      options.originTime,
      options.point.pointId,
    ],
  );
}

interface CorralonEvaluationOptions {
  point: EvaluateGeofencePoint;
  corralon: CorralonRow;
  trip: TripRow | null;
  localDate: string;
  appTimezone: string;
}

interface CorralonResult {
  startTrip: StartTripSignal | null;
  closeTrip: CloseTripSignal | null;
}

/**
 * Corralón: se evalúa siempre, con o sin viaje, porque de su salida depende el
 * arranque. La entrada exige permanencia real (cinco minutos y dos puntos) y la
 * salida es el paso de dentro a fuera.
 *
 * La permanencia que decide el **cierre** se ancla en `started_at`: un viaje que
 * salió del patio a mano no puede cerrarse con la estancia anterior a su salida.
 * El hecho de la estancia —para `KR-3.2`— se sigue midiendo desde que la unidad
 * entró.
 */
async function evaluateCorralon(
  client: TelemetryQueryable,
  options: CorralonEvaluationOptions,
): Promise<CorralonResult> {
  const { point, corralon, trip, localDate, appTimezone } = options;
  const key = `corralon:${corralon.id}`;
  const center: Coordinates = {
    lat: Number(corralon.lat),
    lng: Number(corralon.lng),
  };
  const inside = haversineMeters(point, center) <= Number(corralon.radius_m);
  const state = await loadState(client, point.unitId, key);

  if (inside) {
    const newEpisode = state === null || !state.inside;
    const since = newEpisode ? point.originTime : state.since;
    const evidenceCount = capEvidence(newEpisode ? 1 : state.evidence_count + 1);
    await saveState(client, point, key, { inside: true, since, evidence_count: evidenceCount });

    // La evidencia de la estancia —la fila `entrada`, el aviso del día y
    // `KR-3.2`— se mide desde que la unidad entró, como siempre: una unidad que
    // arrancó el viaje estando dentro y sale antes de cinco minutos igual deja
    // su entrada. La compuerta del cierre sí se ancla en `started_at`.
    const dwelled =
      evidenceCount >= GEOFENCE_HYSTERESIS_POINTS &&
      minutesBetween(since, point.originTime) >= GEOFENCE_HYSTERESIS_MINUTES;
    if (dwelled) {
      // La entrada es evidencia del punto que completó la estancia —su hora de
      // origen y su `point_id`— y se escribe una sola vez por estancia: un
      // punto posterior de la misma estancia ya tiene su entrada desde `since`.
      const alreadyEntered = await client.query<{ id: string }>(
        `SELECT id
           FROM geofence_events
          WHERE unit_id = $1
            AND geofence_key = $2
            AND event = 'entrada'
            AND origin_time >= $3
          LIMIT 1`,
        [point.unitId, key, since],
      );
      if (alreadyEntered.rows.length === 0) {
        await insertEvent(client, {
          point,
          tripId: trip?.id ?? null,
          kind: 'corralon',
          key,
          event: 'entrada',
          originTime: point.originTime,
        });
      }
      // El aviso se resuelve con la fecha local del punto que entró, no con la
      // del inicio de la estancia: una estancia que cruza la medianoche no deja
      // abierto el aviso de esa misma noche.
      const entryLocalDate = getTodayInTimezone(appTimezone, point.originTime);
      await resolveAlertAutomatically(client, {
        dedupeKey: `corralon:${point.unitId}:${entryLocalDate}`,
        note: 'Entrada al corralón registrada: el aviso del día se cierra solo.',
      });
    }

    // La permanencia que decide el **cierre** empieza en la salida real del
    // viaje, no en la entrada al patio: si el viaje arrancó estando dentro, los
    // minutos previos son carga en el centro, no viaje (`E05-REQ-51`). Con el
    // ancla en `started_at` la permanencia nunca es menor que la evidencia, así
    // que esto solo puede retrasar —nunca adelantar— el cierre.
    const startedAt = trip === null ? null : toDate(trip.started_at);
    const closeDwellFrom =
      trip !== null && trip.status === 'en_curso' && startedAt !== null
        ? new Date(Math.max(since.getTime(), startedAt.getTime()))
        : since;
    const closeDwelled =
      evidenceCount >= GEOFENCE_HYSTERESIS_POINTS &&
      minutesBetween(closeDwellFrom, point.originTime) >= GEOFENCE_HYSTERESIS_MINUTES;
    if (!closeDwelled) return { startTrip: null, closeTrip: null };

    const closeTrip = await evaluateReturnGate(client, {
      point,
      trip,
      dwellFrom: closeDwellFrom,
    });
    return { startTrip: null, closeTrip };
  }

  const wasInside = state !== null && state.inside;
  await saveState(client, point, key, {
    inside: false,
    since: point.originTime,
    evidence_count: 0,
  });

  if (!wasInside) {
    // Sin estado previo no hay cruce: la unidad pudo salir antes de que el
    // sistema la viera. Se registra el estado, no un hecho inventado.
    return { startTrip: null, closeTrip: null };
  }

  await insertEvent(client, {
    point,
    tripId: trip?.id ?? null,
    kind: 'corralon',
    key,
    event: 'salida',
    originTime: point.originTime,
  });

  if (trip === null || trip.status !== 'asignado') return { startTrip: null, closeTrip: null };

  // Compuerta del arranque: misma fecha operativa que `startTripByUnit` y
  // salida hasta sesenta minutos antes de la salida planeada. Una salida más
  // temprana no arranca (`E05-REQ-38`).
  if (trip.operational_date !== localDate) return { startTrip: null, closeTrip: null };
  const lookbackMs = START_TELEMETRY_LOOKBACK_MINUTES * 60_000;
  const departureMs = new Date(trip.planned_departure_at).getTime();
  if (point.originTime.getTime() < departureMs - lookbackMs) {
    return { startTrip: null, closeTrip: null };
  }

  return { startTrip: { unitId: point.unitId, occurredAt: point.originTime }, closeTrip: null };
}

function toDate(value: Date | string | null): Date | null {
  if (value === null || value === undefined) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export interface CorralonExitWindow {
  unitId: string;
  /**
   * Arranque del viaje. La ventana de hoy empieza aquí menos un segundo, y la
   * de la ausencia admite la última salida anterior a `started_at + 1 s`, así
   * que una salida anterior al arranque **sí** puede ser evidencia.
   */
  startedAt: Date;
  /**
   * Hecho que se juzga. En la compuerta es el punto dentro del corralón; en la
   * recuperación horaria es la `entrada` del candidato y **nunca** `now`.
   */
  notAfter: Date;
}

/**
 * Tolerancia del arranque: un segundo. Cubre el desfase de reloj entre el
 * localizador y la consola; es la misma tolerancia con la que E02 reconoce
 * «este arranque». Se aplica a los dos bordes que dependen de `started_at`:
 * el inferior de la ventana de hoy y el superior de la ausencia vigente.
 */
export const CORRALON_EXIT_TOLERANCE_MS = 1_000;

/** La salida que justificó el regreso: la prueba que enlaza `INV-5`. */
export interface CorralonExitEvidence {
  id: string;
  originTime: Date;
}

/**
 * ¿Prueba alguna salida del corralón que la unidad estaba fuera al arrancar?
 *
 * Es el predicado único del regreso (`REQ-01`): lo consumen la compuerta del
 * ingestor —`notAfter` es el punto que completa la permanencia— y la
 * recuperación horaria —`notAfter` es la `entrada` del candidato, no el reloj—.
 * Sin salida no hay regreso que juzgar: una unidad que nunca se fue —un viaje
 * que arrancó a mano con el camión todavía en el patio— no cierra ni sugiere, y
 * la única salida operativa queda en `viaje_sin_cerrar` (`REQ-04`).
 *
 * La regla acepta dos ventanas, ambas inclusivas:
 *
 * - **La de hoy**: `[started_at − 1 s, notAfter]`. `origin_time = started_at`
 *   es el arranque por telemetría (`startTripByUnit` copia la hora de la salida,
 *   `REQ-03`) y `origin_time = notAfter` es la entrada que completó la
 *   permanencia. El borde inferior tolera un segundo de desfase de reloj.
 * - **La ausencia vigente**: la última `salida` anterior a `started_at + 1 s`
 *   sin ninguna `entrada` al corralón intermedia. Cubre el arranque manual
 *   tardío: la unidad ya estaba fuera cuando el viaje arrancó, así que la salida
 *   que abrió esa ausencia —la del viaje anterior, en el reloj— sí justifica el
 *   regreso de este. No tiene borde inferior a propósito: lo que la acota es la
 *   `entrada` que prueba que la unidad volvió, no una antigüedad. La `entrada`
 *   se fecha con el punto que completa la permanencia, así que su borde superior
 *   llega hasta `started_at + GEOFENCE_HYSTERESIS_MINUTES`: una vuelta minutos
 *   antes del arranque también cuenta como intermedia (`REQ-01`). Una `entrada`
 *   entre la salida y el arranque dice que la unidad estaba dentro al salir y
 *   esa salida no vale (`REQ-02`).
 *
 * El ancla es la **unidad**, igual que la compuerta: la `entrada` intermedia se
 * busca por unidad y geocerca de corralón, no por `trip_id`, porque el viaje al
 * que pertenece el hecho no prueba dónde estaba el camión.
 *
 * Devuelve la fila usada, no un booleano: el cierre automático la registra para
 * que `INV-5` pueda decir qué evidencia lo justificó. Si las dos ventanas
 * contienen la misma salida, la `UNION ALL` la repite y el `ORDER BY` elige una.
 */
export async function hasCorralonExit(
  client: TelemetryQueryable,
  options: CorralonExitWindow,
): Promise<CorralonExitEvidence | null> {
  const exit = await client.query<{ id: string; origin_time: Date }>(
    // Las dos candidatas en una sola ida a la base y en el mismo predicado para
    // los dos caminos: la ventana de hoy y la ausencia vigente.
    `WITH exit_candidate AS (
       SELECT e.id, e.origin_time
         FROM geofence_events e
        WHERE e.unit_id = $1
          AND e.geofence_kind = 'corralon'
          AND e.event = 'salida'
          AND e.origin_time >= $2
          AND e.origin_time <= $3
       UNION ALL
       SELECT e.id, e.origin_time
         FROM geofence_events e
        WHERE e.unit_id = $1
          AND e.geofence_kind = 'corralon'
          AND e.event = 'salida'
          AND e.origin_time <= $4
          AND e.origin_time <= $3
          AND NOT EXISTS (
                SELECT 1
                  FROM geofence_events i
                 WHERE i.unit_id = e.unit_id
                   AND i.geofence_kind = 'corralon'
                   AND i.event = 'entrada'
                   AND i.origin_time > e.origin_time
                   AND i.origin_time <= $5
              )
     )
     SELECT id, origin_time
       FROM exit_candidate
      ORDER BY origin_time DESC
      LIMIT 1`,
    [
      options.unitId,
      // Borde inferior de la ventana de hoy: el arranque menos la tolerancia.
      new Date(options.startedAt.getTime() - CORRALON_EXIT_TOLERANCE_MS),
      options.notAfter,
      // Borde superior de la ausencia: el arranque más la misma tolerancia.
      new Date(options.startedAt.getTime() + CORRALON_EXIT_TOLERANCE_MS),
      // La `entrada` intermedia se fecha al completar la permanencia, así que su
      // borde llega hasta la histéresis después del arranque (`REQ-01`).
      new Date(options.startedAt.getTime() + GEOFENCE_HYSTERESIS_MINUTES * 60_000),
    ],
  );
  const row = exit.rows[0];
  return row === undefined ? null : { id: row.id, originTime: new Date(row.origin_time) };
}

interface ReturnGateOptions {
  point: EvaluateGeofencePoint;
  trip: TripRow | null;
  /** Inicio de la permanencia que cuenta para el cierre. */
  dwellFrom: Date;
}

/**
 * Compuerta del regreso (`E05-REQ-53`).
 *
 * Con el viaje `en_curso` y la permanencia completa, la entrada al corralón
 * antes de la compuerta es una vuelta a cargar: abre `cierre_sugerido` una vez
 * por estancia y **no** cierra. En la compuerta o después devuelve la señal de
 * cierre con la hora del punto. Sin `planned_return_at` no hay compuerta y
 * decide el supervisor.
 *
 * Sin una `salida` que pruebe que la unidad estaba fuera al arrancar no hay
 * regreso que juzgar: el viaje que arrancó con el camión dentro y sin una salida
 * anterior —o con una `entrada` intermedia que prueba que volvió— no cierra ni
 * sugiere cinco minutos después de arrancar. La salida es la evidencia de
 * `INV-4`; la del arranque manual tardío es la que abrió la ausencia vigente.
 *
 * La sugerencia no se reabre tras un `falso_positivo` dentro de la misma
 * estancia —la fila resuelta conserva su hora de origen— y una entrada nueva sí
 * puede abrirla otra vez.
 */
async function evaluateReturnGate(
  client: TelemetryQueryable,
  options: ReturnGateOptions,
): Promise<CloseTripSignal | null> {
  const { point, trip, dwellFrom } = options;
  if (trip === null || trip.status !== 'en_curso') return null;

  const startedAt = toDate(trip.started_at);
  if (startedAt === null) return null;

  // El regreso exige haber salido: el mismo predicado de la recuperación
  // horaria, con el punto de la compuerta como extremo superior. Vale la salida
  // posterior al arranque o la que abrió la ausencia vigente —el arranque
  // manual tardío—, nunca la de un viaje anterior con su entrada intermedia.
  const exit = await hasCorralonExit(client, {
    unitId: point.unitId,
    startedAt,
    notAfter: point.originTime,
  });
  if (exit === null) return null;

  const gateAt = closeGateAt(trip.planned_departure_at, trip.planned_return_at);
  if (gateAt !== null && point.originTime.getTime() >= gateAt.getTime()) {
    return { unitId: point.unitId, tripId: trip.id, closedAt: point.originTime };
  }

  const dedupeKey = `cierre_sugerido:${trip.id}`;
  const alreadySuggested = await client.query<{ id: string }>(
    `SELECT id
       FROM alerts
      WHERE dedupe_key = $1
        AND origin_time >= $2
      LIMIT 1`,
    [dedupeKey, dwellFrom],
  );
  if (alreadySuggested.rows.length > 0) return null;

  const plannedReturnAt = toDate(trip.planned_return_at);
  await openAlert(client, {
    type: 'cierre_sugerido',
    unitId: point.unitId,
    tripId: trip.id,
    originTime: point.originTime,
    dedupeKey,
    detail: {
      // La compuerta viaja en el detalle para que el supervisor vea cuánto
      // falta y decida: antes de esa hora el viaje no se cierra solo.
      plannedReturnAt: plannedReturnAt === null ? null : plannedReturnAt.toISOString(),
      gateAt: gateAt === null ? null : gateAt.toISOString(),
      enteredAt: point.originTime.toISOString(),
      startedAt: toDate(trip.started_at)?.toISOString() ?? null,
      minutesBeforeGate:
        gateAt === null
          ? null
          : Math.round((gateAt.getTime() - point.originTime.getTime()) / 60_000),
    },
  });
  return null;
}

function parseGeometry(raw: unknown): Coordinates[] {
  if (!Array.isArray(raw)) return [];
  const path: Coordinates[] = [];
  for (const entry of raw) {
    if (entry === null || typeof entry !== 'object') continue;
    const lat = Number((entry as { lat?: unknown }).lat);
    const lng = Number((entry as { lng?: unknown }).lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) path.push({ lat, lng });
  }
  return path;
}

interface CorridorEvaluationOptions {
  point: EvaluateGeofencePoint;
  trip: TripRow;
  settings: GeofenceSettings;
}

/**
 * Corredor: la versión vigente de la ruta planeada y el ancho configurado
 * (`AD-23`, `AD-39`). La salida abre una alerta por versión y por salida; la
 * vuelta la resuelve sola con autor nulo y la nota del motivo (`E05-REQ-28`,
 * `E05-REQ-29`).
 */
async function evaluateCorridor(
  client: TelemetryQueryable,
  options: CorridorEvaluationOptions,
): Promise<void> {
  const { point, trip, settings } = options;

  const routeRes = await client.query<RouteRow>(
    `SELECT version, geometry
       FROM trip_planned_routes
      WHERE trip_id = $1 AND is_current`,
    [trip.id],
  );
  const route = routeRes.rows[0];
  if (!route) return;

  const path = parseGeometry(route.geometry);
  const distance = distanceToPolylineMeters(point, path);
  // Menos de dos vértices no es un corredor evaluable: no hay alerta.
  if (!Number.isFinite(distance)) return;

  const key = `corredor:${trip.id}:${route.version}`;
  const inside = distance <= settings.corridorWidthM;
  const state = await loadState(client, point.unitId, key);

  if (inside) {
    const wasOutside = state !== null && !state.inside;
    await saveState(client, point, key, {
      inside: true,
      since: point.originTime,
      evidence_count: 0,
    });
    if (wasOutside) {
      await insertEvent(client, {
        point,
        tripId: trip.id,
        kind: 'corredor',
        key,
        event: 'entrada',
        originTime: point.originTime,
      });
      await resolveAlertAutomatically(client, {
        dedupePrefix: `corredor:${trip.id}:${route.version}:`,
        note: 'La unidad volvió al corredor vigente: la salida se cierra sola.',
      });
    }
    return;
  }

  // Solo un cruce real escribe la salida: sin estado previo la unidad pudo
  // salir antes de que el sistema la viera, y con el estado ya fuera la
  // salida viene de un punto anterior. En ambos casos se registra el estado y
  // se cuenta la evidencia para la alerta, sin inventar el hecho.
  const wasInside = state !== null && state.inside;
  if (wasInside) {
    await insertEvent(client, {
      point,
      tripId: trip.id,
      kind: 'corredor',
      key,
      event: 'salida',
      originTime: point.originTime,
    });
  }
  const continuing = state !== null && !state.inside;
  const since = continuing ? state.since : point.originTime;
  const evidenceCount = capEvidence(continuing ? state.evidence_count + 1 : 1);
  await saveState(client, point, key, {
    inside: false,
    since,
    evidence_count: evidenceCount,
  });

  const confirmed =
    evidenceCount >= GEOFENCE_HYSTERESIS_POINTS ||
    minutesBetween(since, point.originTime) >= GEOFENCE_HYSTERESIS_MINUTES;
  if (!confirmed) return;

  await openAlert(client, {
    type: 'salida_de_corredor',
    unitId: point.unitId,
    tripId: trip.id,
    originTime: since,
    // La versión de la ruta va en la llave: un recálculo con otra versión es
    // otra salida y no reabre la anterior (`AD-36`).
    dedupeKey: `corredor:${trip.id}:${route.version}:${Math.floor(since.getTime() / 1000)}`,
    detail: {
      routeVersion: route.version,
      distanceM: Math.round(distance),
      corridorWidthM: settings.corridorWidthM,
    },
  });
}

interface StopEvaluationOptions {
  point: EvaluateGeofencePoint;
  trip: TripRow;
  settings: GeofenceSettings;
}

interface NextStopRow {
  next_stop_id: string | null;
}

/**
 * Avanza `trip_live.next_stop_id` y su `seq`.
 *
 * El ingestor también escribe la proyección del viaje, pero **solo** la parada y
 * este borrado: el ETA vivo, la demora y la cobertura los calcula y escribe
 * `apps/api` (`AD-34`, desvío registrado en `deferred-work.md`). Una métrica
 * pertenece a una parada y no sobrevive al avance: al cambiar de parada se
 * limpian el ETA, la demora, la distancia, el punto de referencia y la
 * cobertura, para que el lector no publique el ETA de la parada anterior con el
 * id nuevo (`E05-REQ-44`). El `seq` sí se toma: el cambio de parada viaja por el
 * flujo. La próxima lectura de `apps/api` recalcula desde cero, porque sin
 * `point_origin_time` no hay foto que conservar.
 */
async function advanceNextStop(
  client: TelemetryQueryable,
  tripId: string,
  nextStopId: string | null,
): Promise<void> {
  const seq = await nextSeq(client);
  if (seq === null) return;
  await client.query(
    `INSERT INTO trip_live (trip_id, next_stop_id, seq)
     VALUES ($1, $2, $3)
     ON CONFLICT (trip_id) DO UPDATE
       SET next_stop_id = EXCLUDED.next_stop_id,
           eta_at = NULL,
           delay_minutes = NULL,
           distance_remaining_m = NULL,
           point_origin_time = NULL,
           coverage_ratio = NULL,
           seq = EXCLUDED.seq`,
    [tripId, nextStopId, seq],
  );
}

/**
 * Salidas de las paradas ya visitadas: la salida es el paso de dentro a fuera,
 * sin tiempo mínimo (`E05-REQ-26`). Se evalúan las paradas de este viaje que el
 * estado aún marca dentro; una parada de un viaje anterior no se evalúa aquí.
 */
async function evaluateStopExits(
  client: TelemetryQueryable,
  options: {
    point: EvaluateGeofencePoint;
    stops: StopRow[];
    settings: GeofenceSettings;
  },
): Promise<void> {
  const { point, stops, settings } = options;
  // Solo las paradas de este viaje: el estado de una parada de un viaje
  // anterior no se evalúa ni se recorre en cada punto.
  if (stops.length === 0) return;
  const keys = stops.map((stop) => `parada:${stop.id}`);
  const insideRes = await client.query<{ geofence_key: string }>(
    `SELECT geofence_key
       FROM unit_geofence_state
      WHERE unit_id = $1
        AND inside
        AND geofence_key = ANY($2::text[])`,
    [point.unitId, keys],
  );

  for (const row of insideRes.rows) {
    const stopId = row.geofence_key.slice('parada:'.length);
    const stop = stops.find((candidate) => candidate.id === stopId);
    if (!stop || stop.lat === null || stop.lng === null) continue;
    const distance = haversineMeters(point, {
      lat: Number(stop.lat),
      lng: Number(stop.lng),
    });
    if (distance <= settings.stopRadiusM) continue;

    await insertEvent(client, {
      point,
      tripId: stop.trip_id ?? null,
      kind: 'parada',
      key: row.geofence_key,
      event: 'salida',
      originTime: point.originTime,
    });
    await saveState(client, point, row.geofence_key, {
      inside: false,
      since: point.originTime,
      evidence_count: 0,
    });
  }
}

/**
 * Siguiente parada ruteable a partir de la proyección viva.
 *
 * Con fila viva el id solo avanza: si apunta a una parada sin pin (la comida)
 * se toma la siguiente por secuencia, y si no está en el plan no se adivina
 * —nunca se retrocede a una parada anterior (`E05-REQ-30`)—. Un id nulo no
 * significa «el recorrido terminó»: lo decide la evidencia, no el `NULL`
 * (ver `nextStopFromProjection`).
 */
function nextRoutableStop(
  stops: StopRow[],
  routable: StopRow[],
  liveNextStopId: string,
): StopRow | null {
  const direct = routable.find((stop) => stop.id === liveNextStopId);
  if (direct) return direct;
  const referenced = stops.find((stop) => stop.id === liveNextStopId);
  if (!referenced) return null;
  return routable.find((stop) => stop.sequence > referenced.sequence) ?? null;
}

/**
 * Paradas con pin que la unidad ya visitó: la evidencia es la fila `entrada` de
 * `geofence_events` de esa parada (`E05-REQ-26`).
 */
async function loadVisitedStopIds(
  client: TelemetryQueryable,
  unitId: string,
  stopIds: string[],
): Promise<Set<string>> {
  if (stopIds.length === 0) return new Set();
  const res = await client.query<{ geofence_key: string }>(
    `SELECT DISTINCT geofence_key
       FROM geofence_events
      WHERE unit_id = $1
        AND event = 'entrada'
        AND geofence_key = ANY($2::text[])`,
    [unitId, stopIds.map((id) => `parada:${id}`)],
  );
  return new Set(res.rows.map((row) => row.geofence_key.slice('parada:'.length)));
}

/**
 * La siguiente parada cuando la proyección viva existe.
 *
 * Un `next_stop_id` nulo es ambiguo: E02 lo deja así cuando la primera parada
 * del plan se borra —cancelación o replan—, y también después de visitar la
 * última. El final se **deriva de la evidencia**: la siguiente es la primera
 * parada con pin sin fila `entrada` de la unidad, y el recorrido terminó solo
 * cuando todas la tienen. Así una parada borrada no apaga el seguimiento y un
 * `NULL` no reabre una parada ya visitada (`E05-REQ-30`).
 */
async function nextStopFromProjection(
  client: TelemetryQueryable,
  unitId: string,
  stops: StopRow[],
  routable: StopRow[],
  liveNextStopId: string | null,
): Promise<StopRow | null> {
  if (liveNextStopId === null) {
    const visited = await loadVisitedStopIds(
      client,
      unitId,
      routable.map((stop) => stop.id),
    );
    return routable.find((stop) => !visited.has(stop.id)) ?? null;
  }
  return nextRoutableStop(stops, routable, liveNextStopId);
}

/**
 * Parada: solo la siguiente con pin. La entrada es **evidencia** (`INV-4`):
 * escribe la geocerca, resuelve la demora de esa parada y avanza la siguiente,
 * sin tocar el estado de ningún pedido ni la bitácora.
 */
async function evaluateNextStop(
  client: TelemetryQueryable,
  options: StopEvaluationOptions,
): Promise<void> {
  const { point, trip, settings } = options;

  const stopsRes = await client.query<StopRow>(
    `SELECT id, sequence, trip_id, lat, lng, eta_at
       FROM trip_stops
      WHERE trip_id = $1
      ORDER BY sequence ASC`,
    [trip.id],
  );
  const stops = stopsRes.rows;
  const routable = stops.filter((stop) => stop.lat !== null && stop.lng !== null);

  await evaluateStopExits(client, { point, stops, settings });
  if (routable.length === 0) return;

  const liveRes = await client.query<NextStopRow>(
    'SELECT next_stop_id FROM trip_live WHERE trip_id = $1',
    [trip.id],
  );
  const hasLiveRow = liveRes.rows.length > 0;
  const liveNextStopId = liveRes.rows[0]?.next_stop_id ?? null;
  const next = hasLiveRow
    ? await nextStopFromProjection(client, point.unitId, stops, routable, liveNextStopId)
    : (routable[0] ?? null);
  if (next === null) return;

  const distance = haversineMeters(point, {
    lat: Number(next.lat),
    lng: Number(next.lng),
  });
  if (distance > settings.stopRadiusM) return;

  // Ya dentro de esa parada: un segundo punto no inventa otro cruce.
  const stopState = await loadState(client, point.unitId, `parada:${next.id}`);
  if (stopState !== null && stopState.inside) return;

  await insertEvent(client, {
    point,
    tripId: trip.id,
    kind: 'parada',
    key: `parada:${next.id}`,
    event: 'entrada',
    originTime: point.originTime,
  });
  await saveState(client, point, `parada:${next.id}`, {
    inside: true,
    since: point.originTime,
    evidence_count: 1,
  });
  await resolveAlertAutomatically(client, {
    dedupeKey: `demora:${trip.id}:${next.id}`,
    note: 'Entrada a la parada registrada: la demora se cierra sola.',
  });

  const following = routable.find((stop) => stop.sequence > next.sequence) ?? null;
  await advanceNextStop(client, trip.id, following?.id ?? null);
}

interface DelayRow {
  id: string;
  eta_at: Date;
}

/**
 * Demora: la parada con pin cuyo ETA planeado más veinte minutos ya pasó y que
 * no tiene evidencia de arribo. Una sola alerta por parada; un `eta_at` nulo no
 * abre (`E05-REQ-31`).
 */
async function evaluateDelays(
  client: TelemetryQueryable,
  options: { point: EvaluateGeofencePoint; trip: TripRow },
): Promise<void> {
  const { point, trip } = options;
  const delayed = await client.query<DelayRow>(
    `SELECT s.id, s.eta_at
       FROM trip_stops s
      WHERE s.trip_id = $1
        AND s.lat IS NOT NULL
        AND s.lng IS NOT NULL
        AND s.eta_at IS NOT NULL
        AND s.eta_at + ($2::int * interval '1 minute') < $3
        AND NOT EXISTS (
              SELECT 1
                FROM geofence_events e
               WHERE e.unit_id = $4
                 AND e.geofence_key = 'parada:' || s.id::text
                 AND e.event = 'entrada'
            )
        AND NOT EXISTS (
              SELECT 1
                FROM alerts a
               WHERE a.dedupe_key = 'demora:' || $1::uuid::text || ':' || s.id::text
            )
      ORDER BY s.sequence ASC`,
    [trip.id, DELIVERY_ALERT_MINUTES, point.originTime, point.unitId],
  );

  for (const stop of delayed.rows) {
    const etaAt = new Date(stop.eta_at);
    const dueAt = new Date(etaAt.getTime() + DELIVERY_ALERT_MINUTES * 60_000);
    await openAlert(client, {
      type: 'demora',
      unitId: point.unitId,
      tripId: trip.id,
      tripStopId: stop.id,
      originTime: dueAt,
      dedupeKey: `demora:${trip.id}:${stop.id}`,
      detail: {
        etaAt: etaAt.toISOString(),
        delayMinutes: Math.max(
          DELIVERY_ALERT_MINUTES,
          Math.floor(minutesBetween(etaAt, point.originTime)),
        ),
      },
    });
  }
}

/**
 * Un punto válido dentro de los treinta minutos siguientes al arranque cierra
 * el aviso de arranque mudo (`E05-REQ-32`).
 */
async function resolveStartAlert(
  client: TelemetryQueryable,
  trip: TripRow,
  point: EvaluateGeofencePoint,
): Promise<void> {
  if (trip.started_at === null) return;
  const startedAt = new Date(trip.started_at);
  const windowMs = START_NO_TELEMETRY_WINDOW_MINUTES * 60_000;
  const originMs = point.originTime.getTime();
  if (originMs < startedAt.getTime() || originMs > startedAt.getTime() + windowMs) return;

  await resolveAlertAutomatically(client, {
    dedupeKey: `arranque:${trip.id}`,
    note: 'Llegó telemetría válida dentro de los treinta minutos siguientes al arranque.',
  });
}

/**
 * Evalúa el punto contra el corralón, el corredor, la siguiente parada y la
 * demora del viaje abierto. Devuelve la señal de arranque y la de cierre para
 * que el llamador las dispare después del commit: la transición del viaje vive
 * en E02 y en el cierre compartido, y no se reimplementa aquí (`INV-3`,
 * `AD-37`).
 */
export async function evaluateGeofences(
  client: TelemetryQueryable,
  point: EvaluateGeofencePoint,
  options: GeofenceEvaluationOptions,
): Promise<GeofenceEvaluation> {
  const localDate = getTodayInTimezone(options.appTimezone, point.originTime);

  // Lecturas secuenciales sobre el mismo cliente: `pg` encola las sentencias,
  // pero llamarlas en paralelo mientras una está en vuelo está deprecado.
  const settings = await loadSettings(client);
  const corralon = await loadCorralon(client);
  const trip = await loadOpenTrip(client, point.unitId);

  let startTrip: StartTripSignal | null = null;
  let closeTrip: CloseTripSignal | null = null;
  if (corralon !== null) {
    const corralonEvaluation = await evaluateCorralon(client, {
      point,
      corralon,
      trip,
      localDate,
      appTimezone: options.appTimezone,
    });
    startTrip = corralonEvaluation.startTrip;
    closeTrip = corralonEvaluation.closeTrip;
  }

  // Corredor, parada y demora solo con el viaje en curso: un viaje `asignado`
  // en el patio no puede «salirse del corredor» (diseño de la historia).
  if (trip !== null && trip.status === 'en_curso') {
    await resolveStartAlert(client, trip, point);
    await evaluateCorridor(client, { point, trip, settings });
    await evaluateNextStop(client, { point, trip, settings });
    await evaluateDelays(client, { point, trip });
  }

  return { startTrip, closeTrip };
}
