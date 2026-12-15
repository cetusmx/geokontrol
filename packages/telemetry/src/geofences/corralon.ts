import { getTodayInTimezone, type TelemetrySource } from '@geokontrol/core';
import { openAlert, resolveAlertAutomatically } from '../alerts.js';
import { haversineMeters, type Coordinates } from '../geo.js';
import type { TelemetryQueryable } from '../normalize.js';
import { classifyPreferred } from '../preference.js';
import {
  capEvidence, GEOFENCE_HYSTERESIS_MINUTES, GEOFENCE_HYSTERESIS_POINTS, insertEvent,
  loadCorralon, loadOpenTrip, loadState, minutesBetween, saveState,
} from './compartido.js';
import type {
  CloseTripSignal, CorralonRow, EvaluateGeofencePoint, StartTripSignal, TripRow,
} from './compartido.js';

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
export async function evaluateCorralon(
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

export interface CorralonHistoryPoint {
  id: string;
  source: TelemetrySource;
  originTime: Date;
  lat: number;
  lng: number;
  valid: boolean;
}

export interface CorralonEntryEvidence {
  key: string;
  pointId: string;
  originTime: Date;
  tripId: string | null;
}

interface HistoryPointRow {
  id: string;
  source: string;
  origin_time: Date | string;
  lat: string | number;
  lng: string | number;
  valid: boolean;
}

interface CorralonStayEvidence {
  since: Date;
  until: Date;
  completion: { pointId: string; originTime: Date };
}

/**
 * Deriva la evidencia de entrada al corralón desde la historia de puntos, sin
 * `unit_geofence_state` (`INV-4`, `INV-6`). Solo cuentan los puntos preferidos
 * y válidos; la estancia que contiene al punto actual se delimita por los
 * puntos preferidos fuera del radio. El punto que completa la permanencia es
 * el primero de esa estancia que alcanza dos puntos y cinco minutos.
 */
function deriveCorralonStay(
  corralon: CorralonRow,
  points: readonly CorralonHistoryPoint[],
  currentPointId: string,
): CorralonStayEvidence | null {
  if (points.length === 0) return null;
  const ordered = [...points].sort(
    (left, right) =>
      left.originTime.getTime() - right.originTime.getTime() || left.id.localeCompare(right.id),
  );
  const preferred = classifyPreferred(ordered);
  const center: Coordinates = { lat: Number(corralon.lat), lng: Number(corralon.lng) };
  const radius = Number(corralon.radius_m);
  const present: CorralonHistoryPoint[] = [];
  for (const [index, candidate] of ordered.entries()) {
    if (candidate.valid && preferred[index]) present.push(candidate);
  }
  const currentIndex = present.findIndex((candidate) => candidate.id === currentPointId);
  if (currentIndex === -1) return null;
  const inside = (candidate: CorralonHistoryPoint): boolean =>
    haversineMeters(candidate, center) <= radius;
  if (!inside(present[currentIndex]!)) return null;

  let start = currentIndex;
  while (start > 0 && inside(present[start - 1]!)) start -= 1;
  let end = currentIndex;
  while (end + 1 < present.length && inside(present[end + 1]!)) end += 1;
  const episode = present.slice(start, end + 1);
  const since = episode[0]!.originTime;
  for (const [index, candidate] of episode.entries()) {
    if (
      index + 1 >= GEOFENCE_HYSTERESIS_POINTS &&
      minutesBetween(since, candidate.originTime) >= GEOFENCE_HYSTERESIS_MINUTES
    ) {
      return {
        since,
        until: episode[episode.length - 1]!.originTime,
        completion: { pointId: candidate.id, originTime: candidate.originTime },
      };
    }
  }
  return null;
}

export function deriveCorralonEntryEvidence(
  corralon: CorralonRow,
  points: readonly CorralonHistoryPoint[],
  currentPointId: string,
): { pointId: string; originTime: Date } | null {
  return deriveCorralonStay(corralon, points, currentPointId)?.completion ?? null;
}

/**
 * Registra la evidencia de entrada para un punto aceptado que no avanzó la
 * posición viva. Solo escribe `geofence_events`: no lee ni escribe
 * `unit_geofence_state`, no abre ni resuelve alertas y no toca el viaje. La
 * estancia ya evidenciada no se duplica y la restricción única de
 * `geofence_events` cubre el reintento del mismo punto.
 */
export async function recordCorralonEntryFromHistory(
  client: TelemetryQueryable,
  point: EvaluateGeofencePoint,
): Promise<CorralonEntryEvidence | null> {
  const corralon = await loadCorralon(client);
  if (corralon === null) return null;
  const center: Coordinates = { lat: Number(corralon.lat), lng: Number(corralon.lng) };
  if (haversineMeters(point, center) > Number(corralon.radius_m)) return null;

  const res = await client.query<HistoryPointRow>(
    `SELECT id, source, origin_time, lat, lng, valid
       FROM telemetry_points
      WHERE unit_id = $1
      ORDER BY origin_time ASC`,
    [point.unitId],
  );
  const history: CorralonHistoryPoint[] = res.rows.map((row) => ({
    id: row.id,
    source: row.source as TelemetrySource,
    originTime: new Date(row.origin_time),
    lat: Number(row.lat),
    lng: Number(row.lng),
    valid: row.valid,
  }));
  const stay = deriveCorralonStay(corralon, history, point.pointId);
  if (stay === null) return null;

  const key = `corralon:${corralon.id}`;
  const existing = await client.query<{ id: string }>(
    `SELECT id
       FROM geofence_events
      WHERE unit_id = $1
        AND geofence_key = $2
        AND event = 'entrada'
        AND origin_time >= $3
        AND origin_time <= $4
      LIMIT 1`,
    [point.unitId, key, stay.since, stay.until],
  );
  if (existing.rows.length > 0) return null;

  const trip = await loadOpenTrip(client, point.unitId);
  await insertEvent(client, {
    point: {
      ...point,
      pointId: stay.completion.pointId,
      originTime: stay.completion.originTime,
    },
    tripId: trip?.id ?? null,
    kind: 'corralon',
    key,
    event: 'entrada',
    originTime: stay.completion.originTime,
  });
  return {
    key,
    pointId: stay.completion.pointId,
    originTime: stay.completion.originTime,
    tripId: trip?.id ?? null,
  };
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
