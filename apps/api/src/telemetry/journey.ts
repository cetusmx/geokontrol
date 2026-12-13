import {
  AppError,
  DEVICE_REPORTING_WINDOW_MINUTES,
  ERROR_CODES,
  dayRangeInTimezone,
  getTodayInTimezone,
  type CatalogUnit,
  type JourneyEntry,
  type JourneyPoint,
  type JourneyTrip,
  type PlannedRoute,
  type RoutePoint,
  type TelemetrySource,
  type UnitJourney,
} from '@geokontrol/core';
import {
  PHONE_MATCH_SECONDS,
  distanceMeters,
  isPreferred,
  type PreferredPoint,
} from '@geokontrol/telemetry';

/**
 * Jornada de la unidad (`E05-REQ-40`, `E05-REQ-41`, `E05-REQ-43`).
 *
 * El backend compone y ordena lo que el supervisor necesita —viajes, puntos
 * efectivos, cruces de geocerca, alertas y bitácora—, así que la pantalla pinta
 * y no une fuentes (`KR-1.1`). La ventana del día se calcula en `APP_TIMEZONE` y
 * se consulta como rango UTC semiabierto, que es lo que el índice por unidad y
 * hora de origen puede servir: nada se filtra con `date_trunc` ni se ordena por
 * hora de recepción (`INV-2`).
 */

/** Superficie mínima de base: vale un `Pool`, un cliente o un doble. */
export interface JourneyDb {
  query<T = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[]; rowCount: number | null }>;
}

export interface LoadJourneyOptions {
  unitId: string;
  /** `YYYY-MM-DD` ya validado por el esquema de la ruta; sin ella, hoy. */
  date?: string;
  appTimezone: string;
  now?: Date;
}

interface UnitRow {
  id: string;
  code: string;
  plate: string | null;
  is_active: boolean;
}

interface TripRow {
  id: string;
  trip_number: number | string;
  status: string;
  started_at: Date | string | null;
  closed_at: Date | string | null;
}

interface PlannedRouteRow {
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

interface StoredLeg {
  fromSequence: number | null;
  toSequence: number | null;
  durationSeconds: number;
  distanceMeters: number;
}

interface PointRow {
  id: string;
  origin_time: Date | string;
  lat: string | number;
  lng: string | number;
  source: string;
  speed_kmh: string | number | null;
  valid: boolean;
}

interface GeofenceRow {
  id: string;
  trip_id: string | null;
  geofence_kind: string;
  geofence_key: string;
  event: string;
  origin_time: Date | string;
  point_id: string;
}

interface AlertRow {
  id: string;
  type: string;
  status: string;
  unit_id: string;
  trip_id: string | null;
  trip_stop_id: string | null;
  opened_at: Date | string;
  origin_time: Date | string;
  detail: unknown;
  seq: string | number;
  resolved_at: Date | string | null;
  resolved_by: string | null;
  resolution_note: string | null;
}

interface DispatchEventRow {
  id: string;
  entity_id: string;
  event_type: string;
  payload: unknown;
  author_id: string;
  created_at: Date | string;
}

function iso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

function toNumber(value: string | number | null): number | null {
  return value === null ? null : Number(value);
}

/**
 * La ruta vigente de cada viaje, con el mismo respaldo que el detalle de E02:
 * si la marca `is_current` quedara sin fila, la versión más alta sigue siendo el
 * plan (`AD-23`). Una sola consulta para todos los viajes del día.
 */
async function loadCurrentRoutes(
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

interface ClassifiedPoint {
  row: PointRow;
  at: Date;
  lat: number;
  lng: number;
  source: TelemetrySource;
  preferred: boolean;
  insideDay: boolean;
}

/**
 * Preferencia de fuente al leer (`AD-31`, `E05-REQ-43`).
 *
 * La ventana trae noventa segundos de vecinos a cada lado para que el par
 * teléfono/localizador no se corte en el borde del día; la regla de los 50 m la
 * decide la misma `isPreferred` que aplicó el ingestor, no una copia en SQL.
 * Solo cubre un localizador **con fix**, igual que `loadCoveringLocalizer`, y el
 * barrido es una ventana deslizante sobre la lista ordenada por hora: comparar
 * cada teléfono contra todos los localizadores del día crecería al cuadrado.
 * Después se emite solo lo que cae dentro del día: el vecino que sirvió para
 * decidir no se pinta como si fuera de la jornada.
 */
function classifyPoints(
  rows: PointRow[],
  range: { from: number; to: number },
): ClassifiedPoint[] {
  const classified: ClassifiedPoint[] = rows.map((row) => ({
    row,
    at: new Date(row.origin_time),
    lat: Number(row.lat),
    lng: Number(row.lng),
    source: row.source as TelemetrySource,
    preferred: false,
    insideDay: false,
  }));

  const asPreferred = (point: ClassifiedPoint): PreferredPoint => ({
    source: point.source,
    originTime: point.at,
    lat: point.lat,
    lng: point.lng,
  });

  // Solo un localizador con fix puede cubrir a un teléfono. Se ordena por hora
  // para que la ventana de cada teléfono sea un tramo contiguo.
  const covering = classified
    .filter((point) => point.source === 'localizador' && point.row.valid)
    .map((point) => ({ at: point.at.getTime(), point: asPreferred(point) }))
    .sort((left, right) => left.at - right.at);

  const neighborMs = PHONE_MATCH_SECONDS * 1000;
  // La hora avanza en este recorrido, así que los dos punteros solo avanzan:
  // cada teléfono compara contra los localizadores de su ventana de ±90 s, no
  // contra todos los del día.
  let low = 0;
  let high = 0;
  for (const point of [...classified].sort((left, right) => left.at.getTime() - right.at.getTime())) {
    const candidate = asPreferred(point);
    if (point.source === 'localizador') {
      // `isPreferred` declara preferido a todo localizador; no gasta ventana.
      point.preferred = isPreferred(candidate);
      continue;
    }
    const at = point.at.getTime();
    while (low < covering.length && covering[low]!.at < at - neighborMs) low += 1;
    if (high < low) high = low;
    while (high < covering.length && covering[high]!.at <= at + neighborMs) high += 1;
    point.preferred = isPreferred(
      candidate,
      covering.slice(low, high).map((neighbor) => neighbor.point),
    );
  }

  for (const point of classified) {
    const at = point.at.getTime();
    point.insideDay = at >= range.from && at < range.to;
  }
  return classified;
}

export async function loadUnitJourney(
  db: JourneyDb,
  options: LoadJourneyOptions,
): Promise<UnitJourney> {
  const now = options.now ?? new Date();
  const date = options.date ?? getTodayInTimezone(options.appTimezone, now);
  const range = dayRangeInTimezone(options.appTimezone, date);
  const from = new Date(range.from);
  const to = new Date(range.to);
  // Los vecinos del borde: la deducción de `isPreferred` necesita el par
  // completo aunque uno de los dos caiga fuera del día.
  const neighborMs = PHONE_MATCH_SECONDS * 1000;
  const windowFrom = new Date(from.getTime() - neighborMs);
  const windowTo = new Date(to.getTime() + neighborMs);

  const unitRes = await db.query<UnitRow>(
    `SELECT id, code, plate, is_active
       FROM units
      WHERE id = $1`,
    [options.unitId],
  );
  const unitRow = unitRes.rows[0];
  // Una unidad dada de baja conserva su historia y la jornada se sigue sirviendo
  // (`E05-REQ-40`): el 404 es solo para la unidad que no existe, no para la que
  // ya no opera. El catálogo viaja con `isActive: false` y la pantalla lo dice.
  if (!unitRow) {
    throw new AppError(404, ERROR_CODES.TELEMETRY_UNIT_UNKNOWN, 'Unidad no encontrada.');
  }

  const [tripRes, pointRes, geofenceRes, alertRes] = await Promise.all([
    db.query<TripRow>(
      `SELECT t.id, t.trip_number, t.status, t.started_at, t.closed_at
         FROM trips t
        WHERE t.unit_id = $1
          AND t.operational_date = $2::date
        ORDER BY t.started_at ASC NULLS LAST, t.trip_number ASC`,
      [options.unitId, date],
    ),
    db.query<PointRow>(
      `SELECT id, origin_time, lat, lng, source, speed_kmh, valid
         FROM telemetry_points
        WHERE unit_id = $1
          AND origin_time >= $2
          AND origin_time < $3
        ORDER BY origin_time ASC, source ASC`,
      [options.unitId, windowFrom, windowTo],
    ),
    db.query<GeofenceRow>(
      `SELECT id, trip_id, geofence_kind, geofence_key, event, origin_time, point_id
         FROM geofence_events
        WHERE unit_id = $1
          AND origin_time >= $2
          AND origin_time < $3
        ORDER BY origin_time ASC, id ASC`,
      [options.unitId, from, to],
    ),
    db.query<AlertRow>(
      `SELECT a.id, a.type, a.status, a.unit_id, a.trip_id, a.trip_stop_id,
              a.opened_at, a.origin_time, a.detail, a.seq, a.resolved_at,
              a.resolved_by, a.resolution_note
         FROM alerts a
        WHERE a.unit_id = $1
          AND a.origin_time >= $2
          AND a.origin_time < $3
        ORDER BY a.origin_time ASC, a.id ASC`,
      [options.unitId, from, to],
    ),
  ]);

  const tripIds = tripRes.rows.map((row) => row.id);
  const [routes, eventRes] =
    tripIds.length === 0
      ? [new Map<string, PlannedRoute>(), { rows: [] as DispatchEventRow[] }]
      : await Promise.all([
          loadCurrentRoutes(db, tripIds),
          db.query<DispatchEventRow>(
            // La bitácora se ordena por su hora de creación, que es la hora del
            // acto: un evento no se fecha con el reloj de la pantalla (`INV-2`).
            `SELECT id, entity_id, event_type, payload, author_id, created_at
               FROM dispatch_events
              WHERE entity_type = 'trip'
                AND entity_id = ANY($1::uuid[])
              ORDER BY created_at ASC, id ASC`,
            [tripIds],
          ),
        ]);

  const unit: CatalogUnit = {
    id: unitRow.id,
    code: unitRow.code,
    plate: unitRow.plate,
    isActive: unitRow.is_active,
  };

  const classified = classifyPoints(pointRes.rows, {
    from: from.getTime(),
    to: to.getTime(),
  });
  const dayPoints = classified.filter((point) => point.insideDay);

  // Presencia y trazo: preferidos y con fix (punto efectivo, D-3).
  const effective = dayPoints.filter((point) => point.preferred && point.row.valid);
  const points: JourneyPoint[] = effective.map((point) => ({
    lat: point.lat,
    lng: point.lng,
    at: point.at.toISOString(),
    source: point.source,
    speedKmh: toNumber(point.row.speed_kmh),
    valid: point.row.valid,
  }));

  const trips: JourneyTrip[] = tripRes.rows.map((row) => ({
    tripId: row.id,
    tripNumber: Number(row.trip_number),
    status: row.status as JourneyTrip['status'],
    startedAt: iso(row.started_at),
    closedAt: iso(row.closed_at),
    // La columna llega con la historia del cierre; hasta entonces no hay valor
    // que declarar y la jornada no lo inventa (`AD-37`).
    closeSource: null,
    // Un viaje sin fila en `trip_verdicts` todavía no está juzgado (`AD-38`).
    verdict: null,
    plannedRoute: routes.get(row.id) ?? null,
  }));

  const entries: JourneyEntry[] = [];
  for (const point of dayPoints) {
    entries.push({
      kind: 'punto',
      originTime: point.at.toISOString(),
      payload: {
        pointId: point.row.id,
        lat: point.lat,
        lng: point.lng,
        source: point.source,
        speedKmh: toNumber(point.row.speed_kmh),
        valid: point.row.valid,
        // El cubierto no desaparece: se declara como corroboración (`AD-31`).
        preferred: point.preferred,
      },
    });
  }
  for (const row of geofenceRes.rows) {
    entries.push({
      kind: 'geocerca',
      originTime: new Date(row.origin_time).toISOString(),
      payload: {
        id: row.id,
        tripId: row.trip_id,
        geofenceKind: row.geofence_kind,
        geofenceKey: row.geofence_key,
        event: row.event,
        pointId: row.point_id,
      },
    });
  }
  for (const row of alertRes.rows) {
    entries.push({
      kind: 'alerta',
      originTime: new Date(row.origin_time).toISOString(),
      payload: {
        id: row.id,
        type: row.type,
        status: row.status,
        unitId: row.unit_id,
        unitCode: unit.code,
        tripId: row.trip_id,
        tripStopId: row.trip_stop_id,
        openedAt: new Date(row.opened_at).toISOString(),
        originTime: new Date(row.origin_time).toISOString(),
        detail:
          row.detail !== null && typeof row.detail === 'object'
            ? (row.detail as Record<string, unknown>)
            : {},
        seq: Number(row.seq),
        resolvedAt: iso(row.resolved_at),
        resolvedBy: row.resolved_by,
        resolutionNote: row.resolution_note,
      },
    });
  }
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
  for (const row of eventRes.rows) {
    entries.push({
      kind: 'bitacora',
      originTime: new Date(row.created_at).toISOString(),
      payload: {
        id: row.id,
        tripId: row.entity_id,
        eventType: row.event_type,
        payload:
          row.payload !== null && typeof row.payload === 'object'
            ? (row.payload as Record<string, unknown>)
            : {},
        authorId: row.author_id,
        createdAt: new Date(row.created_at).toISOString(),
      },
    });
  }

  // `Array.prototype.sort` es estable: dos hechos de la misma hora conservan el
  // orden en que se compusieron y la jornada no cambia entre dos lecturas.
  entries.sort((left, right) => Date.parse(left.originTime) - Date.parse(right.originTime));

  /**
   * Distancia de la jornada: suma de segmentos entre puntos preferidos.
   *
   * Un salto de más de quince minutos entre dos puntos no es trayectoria —es un
   * hueco sin telemetría— y sumarlo inventaría kilómetros que la unidad no
   * recorrió (`INV-9`). Además la suma es en línea recta entre puntos, no el
   * kilometraje ruteado del plan, y la pantalla lo rotula así para que nadie las
   * compare como si fueran lo mismo.
   */
  const gapLimitMs = DEVICE_REPORTING_WINDOW_MINUTES * 60_000;
  let distanceMetersTotal = 0;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]!;
    const current = points[index]!;
    if (Date.parse(current.at) - Date.parse(previous.at) > gapLimitMs) continue;
    distanceMetersTotal += distanceMeters(previous, current);
  }

  return {
    unit,
    date,
    trips,
    points,
    entries,
    summary: {
      pointCount: points.length,
      distanceMeters: distanceMetersTotal,
      firstAt: points[0]?.at ?? null,
      lastAt: points[points.length - 1]?.at ?? null,
    },
  };
}

function isInside(value: string, from: Date, to: Date): boolean {
  const at = Date.parse(value);
  return at >= from.getTime() && at < to.getTime();
}
