import { resolveAlertAutomatically } from '../alerts.js';
import { haversineMeters } from '../geo.js';
import { nextSeq } from '../live.js';
import type { TelemetryQueryable } from '../normalize.js';
import {
  insertEvent,
  loadState,
  saveState,
  type EvaluateGeofencePoint,
  type GeofenceSettings,
  type StopRow,
  type TripRow,
} from './compartido.js';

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
export async function evaluateNextStop(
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
