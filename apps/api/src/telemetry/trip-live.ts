import type { Pool } from 'pg';
import {
  AppError,
  DEVICE_REPORTING_WINDOW_MINUTES,
  ERROR_CODES,
  ETA_RECOMPUTE_DISTANCE_M,
  ETA_RECOMPUTE_SECONDS,
  type TripLiveStatus,
} from '@geokontrol/core';
import { haversineMeters, nextSeq } from '@geokontrol/telemetry';
import { withTransaction } from '../db.js';
import type { OsrmClient } from '../routing/osrm-client.js';
import type { JourneyDb } from './journey.js';

/**
 * ETA vivo del viaje (`E05-REQ-44`, `E05-REQ-45`, `E05-REQ-46`; `AD-34`).
 *
 * La foto vive en `trip_live` y la escribe **solo** `apps/api`, que es el único
 * proceso con cliente de OSRM. El plan no se mueve: `trip_stops.eta_at` y
 * `trip_planned_routes` se leen y nunca se escriben aquí (`INV-10`). El cálculo
 * se acota a una vez cada 60 s por viaje, o antes si la unidad se movió más de
 * 200 m desde el punto con el que se calculó.
 */

interface TripRow {
  id: string;
  trip_number: number | string;
  status: string;
  unit_id: string;
  started_at: Date | string | null;
  closed_at: Date | string | null;
}

interface LiveRow {
  next_stop_id: string | null;
  eta_at: Date | string | null;
  delay_minutes: number | null;
  distance_remaining_m: number | null;
  coverage_ratio: string | number | null;
  point_origin_time: Date | string | null;
  computed_at: Date | string | null;
  seq: string | number | null;
}

interface StopRow {
  id: string;
  sequence: number | string;
  lat: string | number | null;
  lng: string | number | null;
  eta_at: Date | string | null;
}

interface PositionRow {
  lat: string | number;
  lng: string | number;
  origin_time: Date | string;
}

/** Juicio guardado del viaje; `null` mientras no exista fila (`AD-38`). */
interface VerdictRow {
  verdict: string;
  coverage_ratio: string | number | null;
}

export interface LoadTripLiveOptions {
  tripId: string;
  /** Reloj inyectable: la prueba del recálculo no espera sesenta segundos. */
  now?: Date;
}

const LIVE_SELECT = `SELECT next_stop_id,
        eta_at,
        delay_minutes,
        distance_remaining_m,
        coverage_ratio,
        point_origin_time,
        computed_at,
        seq
   FROM trip_live
  WHERE trip_id = $1`;

function iso(value: Date | string | null | undefined): string | null {
  return value === null || value === undefined ? null : new Date(value).toISOString();
}

function toNumber(value: string | number | null): number | null {
  return value === null ? null : Number(value);
}

/**
 * Foto devuelta al lector.
 *
 * La cobertura y el veredicto salen **solo** de `trip_verdicts`, que es el
 * juicio guardado (`AD-6`, `AD-38`): mientras no exista la fila, la métrica
 * viaja incompleta (`coverageRatio` nulo) y el veredicto `null`, nunca
 * inventados (`INV-9`). `trip_live.coverage_ratio` no se lee: nadie la escribe
 * y publicarla dejaría una cobertura que un veredicto `excluido` no respalda.
 * El umbral y el congelamiento tampoco viajan: son de E06.
 *
 * `computedAt` fecha un cálculo, así que solo viaja cuando hay métricas vivas
 * que fechar: una foto que solo conserva la parada observada —una limpieza o la
 * parada sin pin— no declara una hora que no corresponde a ningún ETA.
 */
function buildStatus(
  trip: TripRow,
  live: LiveRow | null,
  verdict: VerdictRow | null = null,
): TripLiveStatus {
  return {
    tripId: trip.id,
    tripNumber: Number(trip.trip_number),
    status: trip.status as TripLiveStatus['status'],
    nextStopId: live?.next_stop_id ?? null,
    etaAt: iso(live?.eta_at ?? null),
    delayMinutes: live?.delay_minutes ?? null,
    distanceRemainingM: live?.distance_remaining_m ?? null,
    coverageRatio: toNumber(verdict?.coverage_ratio ?? null),
    verdict: (verdict?.verdict as TripLiveStatus['verdict']) ?? null,
    computedAt: hasLiveValue(live) ? iso(live?.computed_at ?? null) : null,
    seq: live?.seq === null || live?.seq === undefined ? 0 : Number(live.seq),
  };
}

async function readVerdict(db: JourneyDb, tripId: string): Promise<VerdictRow | null> {
  const res = await db.query<VerdictRow>(
    `SELECT verdict, coverage_ratio FROM trip_verdicts WHERE trip_id = $1`,
    [tripId],
  );
  return res.rows[0] ?? null;
}

async function readLiveRow(db: JourneyDb, tripId: string): Promise<LiveRow | null> {
  const res = await db.query<LiveRow>(LIVE_SELECT, [tripId]);
  return res.rows[0] ?? null;
}

/**
 * Foto con la parada guardada pero sin métricas vivas: la parada existe y es la
 * próxima, aunque no se pueda rutear (no tiene pin) o su fila se haya retirado.
 * El ETA y la demora guardados pertenecen a otra parada, así que no se publican.
 */
function maskLiveFields(
  trip: TripRow,
  live: LiveRow | null,
  stopId: string | null,
  verdict: VerdictRow | null = null,
): TripLiveStatus {
  return {
    ...buildStatus(trip, live, verdict),
    nextStopId: stopId,
    etaAt: null,
    delayMinutes: null,
    distanceRemainingM: null,
    computedAt: null,
  };
}

/**
 * Parada viva.
 *
 * Con fila en la proyección manda `next_stop_id`: la 5.3 (el ingestor) es su
 * dueña y aquí solo se lee. Sin fila, se deriva de la evidencia igual que el
 * ingestor —primera parada con pin sin `entrada` de esa unidad—, sin escribir
 * ningún avance de parada.
 */
type ResolvedLiveStop =
  | { outcome: 'stop'; stop: StopRow }
  /** La secuencia terminó o el viaje no tiene paradas con pin. */
  | { outcome: 'none' }
  /**
   * La parada guardada existe pero no tiene pin (o su fila desapareció): no hay
   * destino al que rutear y la escritura condicional no puede cambiar la parada.
   */
  | { outcome: 'unroutable'; stopId: string };

async function resolveLiveStop(
  db: JourneyDb,
  trip: TripRow,
  stored: LiveRow | null,
): Promise<ResolvedLiveStop> {
  if (stored !== null) {
    if (stored.next_stop_id === null) return { outcome: 'none' };
    const res = await db.query<StopRow>(
      `SELECT id, sequence, lat, lng, eta_at
         FROM trip_stops
        WHERE id = $1
          AND trip_id = $2`,
      [stored.next_stop_id, trip.id],
    );
    const stop = res.rows[0] ?? null;
    if (stop === null) return { outcome: 'none' };
    // Una parada sin pin no se rutea: sin destino no hay ETA que inventar.
    if (stop.lat === null || stop.lng === null) {
      return { outcome: 'unroutable', stopId: stop.id };
    }
    return { outcome: 'stop', stop };
  }

  const stopsRes = await db.query<StopRow>(
    `SELECT id, sequence, lat, lng, eta_at
       FROM trip_stops
      WHERE trip_id = $1
        AND lat IS NOT NULL
        AND lng IS NOT NULL
      ORDER BY sequence ASC`,
    [trip.id],
  );
  const routable = stopsRes.rows;
  if (routable.length === 0) return { outcome: 'none' };

  const visitedRes = await db.query<{ geofence_key: string }>(
    `SELECT DISTINCT geofence_key
       FROM geofence_events
      WHERE unit_id = $1
        AND event = 'entrada'
        AND geofence_key = ANY($2::text[])`,
    [trip.unit_id, routable.map((stop) => `parada:${stop.id}`)],
  );
  const visited = new Set(visitedRes.rows.map((row) => row.geofence_key.slice('parada:'.length)));
  const stop = routable.find((candidate) => !visited.has(candidate.id));
  return stop ? { outcome: 'stop', stop } : { outcome: 'none' };
}

async function loadLivePosition(db: JourneyDb, unitId: string): Promise<PositionRow | null> {
  const res = await db.query<PositionRow>(
    `SELECT lat, lng, origin_time
       FROM unit_live_position
      WHERE unit_id = $1`,
    [unitId],
  );
  return res.rows[0] ?? null;
}

/**
 * Punto con el que se calculó el ETA guardado, para medir cuánto se movió.
 *
 * Dos fuentes pueden compartir la hora de origen; el ancla de la proyección es
 * el localizador con fix, que es el que movió la posición viva. Sin él, vale
 * cualquier punto con fix, y solo después el que no lo tiene.
 */
async function loadReferencePoint(
  db: JourneyDb,
  unitId: string,
  originTime: Date | string,
): Promise<{ lat: number; lng: number } | null> {
  const res = await db.query<{ lat: string | number; lng: string | number }>(
    `SELECT lat, lng
       FROM telemetry_points
      WHERE unit_id = $1
        AND origin_time = $2
      ORDER BY (source = 'localizador' AND valid) DESC,
               valid DESC,
               source ASC
      LIMIT 1`,
    [unitId, originTime],
  );
  const row = res.rows[0];
  return row ? { lat: Number(row.lat), lng: Number(row.lng) } : null;
}

function hasLiveValue(row: LiveRow | null): boolean {
  return (
    row !== null &&
    (row.eta_at !== null ||
      row.delay_minutes !== null ||
      row.distance_remaining_m !== null ||
      row.point_origin_time !== null)
  );
}

interface TripLiveWrite {
  tripId: string;
  nextStopId: string | null;
  etaAt: Date | null;
  delayMinutes: number | null;
  distanceRemainingM: number | null;
  pointOriginTime: Date | null;
  now: Date;
}

/**
 * Escritura condicional de la foto.
 *
 * El contador se toma **antes** del `INSERT`: si otra consulta ganó la carrera,
 * el `WHERE` no actualiza y el número queda como hueco inocuo —el lector pide
 * `seq > cursor` y nunca espera consecutivos—. En la rama de actualización
 * `next_stop_id` no está en el `SET`: la 5.3 lo posee y la 5.4 nunca lo pisa;
 * la condición exige que sea la misma parada con la que se calculó.
 */
async function writeTripLive(pool: Pool, write: TripLiveWrite): Promise<LiveRow | null> {
  return withTransaction(pool, async (client) => {
    const seq = (await nextSeq(client)) ?? 0;
    const res = await client.query<LiveRow>(
      `INSERT INTO trip_live (
         trip_id, next_stop_id, eta_at, delay_minutes, distance_remaining_m,
         point_origin_time, computed_at, seq
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (trip_id) DO UPDATE
         SET eta_at = EXCLUDED.eta_at,
             delay_minutes = EXCLUDED.delay_minutes,
             distance_remaining_m = EXCLUDED.distance_remaining_m,
             point_origin_time = EXCLUDED.point_origin_time,
             computed_at = EXCLUDED.computed_at,
             seq = EXCLUDED.seq
       WHERE (trip_live.computed_at IS NULL OR trip_live.computed_at < EXCLUDED.computed_at)
         AND trip_live.next_stop_id IS NOT DISTINCT FROM EXCLUDED.next_stop_id
       RETURNING next_stop_id,
                 eta_at,
                 delay_minutes,
                 distance_remaining_m,
                 coverage_ratio,
                 point_origin_time,
                 computed_at,
                 seq`,
      [
        write.tripId,
        write.nextStopId,
        write.etaAt,
        write.delayMinutes,
        write.distanceRemainingM,
        write.pointOriginTime,
        write.now,
        seq,
      ],
    );
    return res.rows[0] ?? null;
  });
}

/**
 * Limpieza de una foto que ya no describe una parada viva: escribe las métricas
 * en `NULL` con el id observado —la escritura condicional exige la misma parada
 * que la foto y con `null` nunca aplicaría— y devuelve la fila escrita, o `null`
 * si otra consulta ganó la carrera. El `seq` se toma, así que la limpieza viaja
 * por el flujo (`E05-REQ-44`).
 */
async function clearStoredPhoto(
  pool: Pool,
  trip: TripRow,
  stored: LiveRow,
  now: Date,
): Promise<LiveRow | null> {
  if (!hasLiveValue(stored)) return null;
  return writeTripLive(pool, {
    tripId: trip.id,
    nextStopId: stored.next_stop_id,
    etaAt: null,
    delayMinutes: null,
    distanceRemainingM: null,
    pointOriginTime: null,
    now,
  });
}

/**
 * Foto de un viaje que no está en curso.
 *
 * Un viaje `asignado` no ha salido y uno `cerrado` o `cancelado` ya terminó: su
 * ETA guardado no es una proyección vigente. Se limpia una sola vez con el id
 * observado y se publica enmascarada, para no seguir anunciando una hora de
 * llegada de una parada que la unidad ya no va a visitar (`E05-REQ-44`).
 */
async function finishStoredPhoto(
  pool: Pool,
  trip: TripRow,
  stored: LiveRow | null,
  now: Date,
  verdict: VerdictRow | null,
): Promise<TripLiveStatus> {
  if (stored === null) return buildStatus(trip, null, verdict);
  const cleared = await clearStoredPhoto(pool, trip, stored, now);
  return maskLiveFields(trip, cleared ?? stored, stored.next_stop_id, verdict);
}

/**
 * Cálculos en vuelo por viaje (`E05-REQ-45`). Es estado de esta instancia, no un
 * candado distribuido: entre procesos decide la escritura condicional.
 */
const inFlightByTrip = new Map<string, Promise<TripLiveStatus>>();

/**
 * Viaje en vivo: próxima parada, ETA, demora y distancia restante.
 *
 * Devuelve siempre una foto; nunca un error salvo que el viaje no exista. Si
 * OSRM no responde, se conserva lo último guardado y la pantalla lo declara con
 * su `computedAt` (`INV-9`): un fallo de ruteo no puede borrar el ETA que ya se
 * conocía.
 *
 * Una guarda en proceso por viaje comparte el cálculo entre dos consultas
 * simultáneas: la segunda espera la foto de la primera en vez de abrir otro
 * cálculo y otra escritura.
 */
export async function loadTripLive(
  pool: Pool,
  osrm: OsrmClient,
  options: LoadTripLiveOptions,
): Promise<TripLiveStatus> {
  const pending = inFlightByTrip.get(options.tripId);
  if (pending !== undefined) return pending;

  const started = computeTripLive(pool, osrm, options);
  inFlightByTrip.set(options.tripId, started);
  try {
    return await started;
  } finally {
    if (inFlightByTrip.get(options.tripId) === started) {
      inFlightByTrip.delete(options.tripId);
    }
  }
}

async function computeTripLive(
  pool: Pool,
  osrm: OsrmClient,
  options: LoadTripLiveOptions,
): Promise<TripLiveStatus> {
  const now = options.now ?? new Date();

  const tripRes = await pool.query<TripRow>(
    `SELECT t.id, t.trip_number, t.status, t.unit_id, t.started_at, t.closed_at
       FROM trips t
      WHERE t.id = $1`,
    [options.tripId],
  );
  const trip = tripRes.rows[0];
  if (!trip) {
    throw new AppError(404, ERROR_CODES.TRIP_NOT_FOUND, 'Viaje no encontrado.');
  }

  const stored = await readLiveRow(pool, trip.id);
  const verdict = await readVerdict(pool, trip.id);

  // Solo un viaje en curso tiene ETA vivo: uno `asignado` no ha salido y uno
  // cerrado —o cancelado— ya terminó. Devolver la foto guardada no inventa nada,
  // pero dejarla con su ETA sí anunciaría una llegada que no va a ocurrir, así
  // que se limpia y se publica enmascarada.
  if (trip.status !== 'en_curso') {
    return finishStoredPhoto(pool, trip, stored, now, verdict);
  }

  const resolved = await resolveLiveStop(pool, trip, stored);

  if (resolved.outcome === 'unroutable') {
    // La próxima parada guardada no tiene pin: no hay destino al que estimar y
    // la escritura condicional no puede cambiar la parada. Se publica la parada
    // guardada con los campos vivos nulos, en vez de emparejar el ETA de la
    // parada anterior con una parada que ya no es la próxima.
    return maskLiveFields(trip, stored, resolved.stopId, verdict);
  }

  if (resolved.outcome === 'none') {
    // No hay próxima parada: el viaje terminó su secuencia, o la parada guardada
    // ya no existe. Si la foto conserva un ETA de la parada anterior, se limpia
    // una sola vez —no en cada consulta— para no publicar una demora que ya no
    // existe. La limpieza usa el id observado, no `null`: la escritura exige la
    // misma parada que la foto y con `null` nunca aplicaría (`E05-REQ-44`).
    if (stored !== null && hasLiveValue(stored)) {
      const cleared = await clearStoredPhoto(pool, trip, stored, now);
      return buildStatus(trip, cleared ?? (await readLiveRow(pool, trip.id)) ?? stored, verdict);
    }
    return buildStatus(trip, stored, verdict);
  }

  const stop = resolved.stop;

  const position = await loadLivePosition(pool, trip.unit_id);
  if (position === null) {
    // Sin posición viva no hay desde dónde rutear: campos nulos o el último
    // cálculo, nunca una estimación a ojo (`INV-9`, `INV-13`).
    return buildStatus(trip, stored, verdict);
  }

  // Una posición de hace más de quince minutos no describe dónde está la unidad:
  // proyectar desde ella inventaría un ETA (`E05-REQ-45`). Se devuelve la foto
  // guardada —la pantalla la declara con su hora— y no se recalcula.
  const positionAgeMs = now.getTime() - new Date(position.origin_time).getTime();
  if (positionAgeMs > DEVICE_REPORTING_WINDOW_MINUTES * 60_000) {
    return buildStatus(trip, stored, verdict);
  }

  const recompute = await shouldRecompute(pool, trip, stored, position, now);
  if (!recompute) {
    return buildStatus(trip, stored, verdict);
  }

  const route = await osrm.route({
    originLat: Number(position.lat),
    originLng: Number(position.lng),
    destLat: Number(stop.lat),
    destLng: Number(stop.lng),
  });

  if (route.outcome !== 'ruta_disponible' || route.etaSeconds === null) {
    return buildStatus(trip, stored, verdict);
  }

  const etaAt = new Date(now.getTime() + route.etaSeconds * 1000);
  // La demora se mide contra el ETA planeado de esa parada, que es de E02 y no
  // se recalcula (AD-27). Sin ETA planeado la demora es nula: no hay contra qué
  // comparar y no se inventa un cero que se leería como «a tiempo».
  const delayMinutes =
    stop.eta_at === null
      ? null
      : Math.max(
          0,
          Math.round((etaAt.getTime() - new Date(stop.eta_at).getTime()) / 60_000),
        );

  const written = await writeTripLive(pool, {
    tripId: trip.id,
    nextStopId: stop.id,
    etaAt,
    delayMinutes,
    distanceRemainingM: route.distanceMeters,
    pointOriginTime: new Date(position.origin_time),
    now,
  });

  if (written !== null) {
    return buildStatus(trip, written, verdict);
  }

  // Otra consulta escribió con una foto más nueva o con otra parada: se
  // conserva lo guardado, que es la verdad confirmada.
  return buildStatus(trip, (await readLiveRow(pool, trip.id)) ?? stored, verdict);
}

/** Recálculo acotado: sin cálculo, con sesenta segundos, o tras doscientos metros. */
async function shouldRecompute(
  db: JourneyDb,
  trip: TripRow,
  stored: LiveRow | null,
  position: PositionRow,
  now: Date,
): Promise<boolean> {
  if (stored === null || stored.computed_at === null) return true;

  const computedAt = new Date(stored.computed_at).getTime();
  if (now.getTime() - computedAt >= ETA_RECOMPUTE_SECONDS * 1000) return true;

  // Sin el punto de referencia —una partición archivada, un cálculo de otra
  // instalación— no se puede afirmar que la unidad no se movió: se recalcula.
  if (stored.point_origin_time === null) return true;
  const reference = await loadReferencePoint(db, trip.unit_id, stored.point_origin_time);
  if (reference === null) return true;

  return (
    haversineMeters(reference, {
      lat: Number(position.lat),
      lng: Number(position.lng),
    }) > ETA_RECOMPUTE_DISTANCE_M
  );
}
