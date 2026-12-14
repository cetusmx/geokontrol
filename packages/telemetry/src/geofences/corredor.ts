import { openAlert, resolveAlertAutomatically } from '../alerts.js';
import { distanceToPolylineMeters, type Coordinates } from '../geo.js';
import type { TelemetryQueryable } from '../normalize.js';
import {
  capEvidence,
  GEOFENCE_HYSTERESIS_MINUTES,
  GEOFENCE_HYSTERESIS_POINTS,
  insertEvent,
  loadState,
  minutesBetween,
  saveState,
  type EvaluateGeofencePoint,
  type GeofenceSettings,
  type RouteRow,
  type TripRow,
} from './compartido.js';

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
export async function evaluateCorridor(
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
