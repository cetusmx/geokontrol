import type {
  JourneyEntry,
  JourneyTrip,
  PlannedRoute,
  RoutePoint,
} from '@geokontrol/core';
import { isInside, iso, toNumber, type JourneyDb } from './compartido.js';

export interface TripRow {
  id: string;
  trip_number: number | string;
  status: string;
  started_at: Date | string | null;
  closed_at: Date | string | null;
  close_source: string | null;
  verdict: string | null;
  coverage_ratio: string | number | null;
}

export interface PlannedRouteRow {
  trip_id: string;
  order_mode: string;
  osrm_service: string;
  geometry: unknown;
  legs: unknown;
  total_duration_seconds: number | string;
  total_distance_meters: number | string;
  service_seconds: number | string;
  computed_at: Date | string;
}

export interface StoredLeg {
  fromSequence: number | null;
  toSequence: number | null;
  durationSeconds: number;
  distanceMeters: number;
}

export async function loadTripRows(
  db: JourneyDb,
  unitId: string,
  date: string,
): Promise<TripRow[]> {
  const tripRes = await db.query<TripRow>(
    `SELECT t.id, t.trip_number, t.status, t.started_at, t.closed_at,
              t.close_source, v.verdict, v.coverage_ratio
         FROM trips t
         LEFT JOIN trip_verdicts v ON v.trip_id = t.id
        WHERE t.unit_id = $1
          AND t.operational_date = $2::date
        ORDER BY t.started_at ASC NULLS LAST, t.trip_number ASC`,
    [unitId, date],
  );
  return tripRes.rows;
}

/**
 * La ruta vigente de cada viaje, con el mismo respaldo que el detalle de E02:
 * si la marca `is_current` quedara sin fila, la versión más alta sigue siendo el
 * plan (`AD-23`). Una sola consulta para todos los viajes del día.
 */
export async function loadCurrentRoutes(
  db: JourneyDb,
  tripIds: string[],
): Promise<Map<string, PlannedRoute>> {
  const routes = new Map<string, PlannedRoute>();
  if (tripIds.length === 0) return routes;

  const res = await db.query<PlannedRouteRow>(
    `SELECT DISTINCT ON (pr.trip_id)
            pr.trip_id,
            pr.order_mode,
            pr.osrm_service,
            pr.geometry,
            pr.legs,
            pr.total_duration_seconds,
            pr.total_distance_meters,
            pr.service_seconds,
            pr.computed_at
       FROM trip_planned_routes pr
      WHERE pr.trip_id = ANY($1::uuid[])
      ORDER BY pr.trip_id, pr.is_current DESC, pr.version DESC`,
    [tripIds],
  );

  const sequenceClientId = (sequence: number | null): string =>
    sequence === null ? 'center' : `stop-${sequence}`;

  for (const row of res.rows) {
    const geometry = Array.isArray(row.geometry) ? (row.geometry as RoutePoint[]) : [];
    const storedLegs = Array.isArray(row.legs) ? (row.legs as StoredLeg[]) : [];
    routes.set(row.trip_id, {
      orderMode: row.order_mode as PlannedRoute['orderMode'],
      osrmService: row.osrm_service as PlannedRoute['osrmService'],
      geometry,
      legs: storedLegs.map((leg) => ({
        fromStopClientId: sequenceClientId(leg.fromSequence ?? null),
        toStopClientId: sequenceClientId(leg.toSequence ?? null),
        durationSeconds: Number(leg.durationSeconds ?? 0),
        distanceMeters: Number(leg.distanceMeters ?? 0),
      })),
      totalDurationSeconds: Number(row.total_duration_seconds),
      totalDistanceMeters: Number(row.total_distance_meters),
      serviceSeconds: Number(row.service_seconds),
      computedAt: new Date(row.computed_at).toISOString(),
    });
  }
  return routes;
}

export function toJourneyTrips(
  rows: TripRow[],
  routes: Map<string, PlannedRoute>,
): JourneyTrip[] {
  return rows.map((row) => ({
    tripId: row.id,
    tripNumber: Number(row.trip_number),
    status: row.status as JourneyTrip['status'],
    startedAt: iso(row.started_at),
    closedAt: iso(row.closed_at),
    // `close_source` distingue el disparador del cierre (`AD-37`); un viaje sin
    // cierre no declara fuente.
    closeSource: (row.close_source as JourneyTrip['closeSource']) ?? null,
    // Un viaje sin fila en `trip_verdicts` todavía no está juzgado (`AD-38`): su
    // veredicto y su cobertura viajan nulos, sin inventar una métrica (`INV-9`).
    verdict: (row.verdict as JourneyTrip['verdict']) ?? null,
    coverageRatio: toNumber(row.coverage_ratio ?? null),
    plannedRoute: routes.get(row.id) ?? null,
  }));
}

export function tripEntries(
  trips: JourneyTrip[],
  from: Date,
  to: Date,
): JourneyEntry[] {
  const entries: JourneyEntry[] = [];
  for (const trip of trips) {
    if (trip.startedAt !== null && isInside(trip.startedAt, from, to)) {
      entries.push({
        kind: 'viaje',
        originTime: trip.startedAt,
        payload: {
          tripId: trip.tripId,
          tripNumber: trip.tripNumber,
          status: trip.status,
          event: 'arranque',
        },
      });
    }
    if (trip.closedAt !== null && isInside(trip.closedAt, from, to)) {
      entries.push({
        kind: 'viaje',
        originTime: trip.closedAt,
        payload: {
          tripId: trip.tripId,
          tripNumber: trip.tripNumber,
          status: trip.status,
          event: 'cierre',
        },
      });
    }
  }
  return entries;
}
