import type { Pool } from 'pg';
import {
  AppError,
  ERROR_CODES,
  type CrewAvailability,
  type PlanStopInput,
  type PlannedRoute,
  type RoutePoint,
  type TripPlan,
} from '@geokontrol/core';
import { withTransaction, type DbClient } from '../../db.js';
import type { ResolvedStop } from './planificacion.js';
export const MAX_TRIP_ASSISTANTS = 5;

export interface SaveTripAssistant {
  id: string;
  fullName: string;
}

export interface OpenTripRow {
  id: string;
  trip_number: number | string;
  status: string;
}

/**
 * Viaje abierto que ocupa una unidad o un operador. Sin filtro de fecha: un
 * viaje sin cerrar de ayer sigue tomando la unidad (E02-REQ-38, E02-REQ-39).
 */
export async function findOpenTrip(
  client: DbClient,
  column: 'unit_id' | 'operator_id',
  id: string,
  excludeTripId?: string,
): Promise<OpenTripRow | null> {
  const res = excludeTripId
    ? await client.query<OpenTripRow>(
        `SELECT id, trip_number, status
         FROM trips
         WHERE ${column} = $1
           AND id <> $2
           AND status IN ('asignado', 'en_curso')
         ORDER BY trip_number ASC
         LIMIT 1`,
        [id, excludeTripId],
      )
    : await client.query<OpenTripRow>(
        `SELECT id, trip_number, status
         FROM trips
         WHERE ${column} = $1
           AND status IN ('asignado', 'en_curso')
         ORDER BY trip_number ASC
         LIMIT 1`,
        [id],
      );
  return res.rows[0] ?? null;
}

export function toCrewAvailabilityTrip(row: OpenTripRow | null): CrewAvailability['unit'] {
  if (!row) return null;
  return {
    tripId: row.id,
    tripNumber: Number(row.trip_number),
    status: row.status as NonNullable<CrewAvailability['unit']>['status'],
  };
}

/**
 * Ayudantes activos en el orden pedido. El tope, el repetido y el inactivo se
 * rechazan aquí: un `CHECK`/`UNIQUE` de `trip_assistants` sería un 500.
 */
export async function loadAssistantsForSave(
  client: DbClient,
  requestedIds: string[],
): Promise<SaveTripAssistant[]> {
  const ids = requestedIds.map((id) => id.toLowerCase());
  if (ids.length > MAX_TRIP_ASSISTANTS) {
    throw new AppError(
      400,
      ERROR_CODES.TRIP_TOO_MANY_ASSISTANTS,
      `Un viaje lleva como máximo ${MAX_TRIP_ASSISTANTS} ayudantes.`,
    );
  }
  if (new Set(ids).size !== ids.length) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      'Un ayudante no puede ir dos veces en el mismo viaje.',
      { assistantIds: ['Quita los ayudantes repetidos.'] },
    );
  }
  if (ids.length === 0) return [];

  const res = await client.query<{ id: string; full_name: string }>(
    `SELECT id, full_name
     FROM assistants
     WHERE id = ANY($1::uuid[])
       AND is_active = true`,
    [ids],
  );
  const byId = new Map(res.rows.map((row) => [row.id.toLowerCase(), row.full_name]));
  const unknown = ids.filter((id) => !byId.has(id));
  if (unknown.length > 0) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      'Selecciona ayudantes activos del catálogo.',
      { assistantIds: ['Uno o más ayudantes no existen o están inactivos.'] },
    );
  }
  // La posición es el índice de la lista enviada (E02-REQ-37).
  return ids.map((id) => ({ id, fullName: byId.get(id)! }));
}

export interface TripRow {
  id: string;
  trip_number: number | string;
  operational_date: string;
  status: string;
  start_source: string | null;
  planned_departure_at: Date | string;
  planned_return_at: Date | string | null;
  started_at: Date | string | null;
  closed_at: Date | string | null;
  cancelled_at: Date | string | null;
  unit_id: string;
  unit_code: string;
  unit_plate: string | null;
  unit_is_active: boolean;
  operator_id: string;
  operator_full_name: string;
  operator_phone: string | null;
  operator_is_active: boolean;
}

export interface TripStopRow {
  id: string;
  sequence: number | string;
  stop_type: string;
  delivery_point_id: string | null;
  fuel_station_id: string | null;
  warehouse_id: string | null;
  label: string | null;
  lat: string | null;
  lng: string | null;
  service_minutes: number | string;
  eta_at: Date | string | null;
}

export interface TripStopOrderRow {
  trip_stop_id: string;
  id: string;
  erp_folio: string;
  customer_id: string;
  customer_name_snapshot: string;
  delivery_address_snapshot: string;
  delivery_lat: string;
  delivery_lng: string;
  contact_phone: string;
  delivery_window_text: string;
  joint_delivery_group_id: string | null;
  probable_delivery_date: string;
  status: string;
  shipment_id: string | null;
}

interface PlannedRouteRow {
  order_mode: string;
  osrm_service: string;
  geometry: unknown;
  legs: unknown;
  total_duration_seconds: number | string;
  total_distance_meters: number | string;
  service_seconds: number | string;
  computed_at: Date | string;
}

export interface DispatchEventRow {
  id: string;
  entity_type: string;
  entity_id: string;
  event_type: string;
  payload: unknown;
  author_id: string;
  created_at: Date | string;
}

interface StoredLeg {
  fromSequence: number | null;
  toSequence: number | null;
  durationSeconds: number;
  distanceMeters: number;
}

export function iso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

export function isUniqueViolation(error: unknown, constraint: string): boolean {
  const pgError = error as { code?: string; constraint?: string; detail?: string };
  if (pgError?.code !== '23505') return false;
  return (
    pgError.constraint === constraint ||
    (typeof pgError.detail === 'string' && pgError.detail.includes(constraint))
  );
}

export async function loadTripRow(
  client: DbClient,
  tripId: string,
  forUpdate = false,
): Promise<TripRow> {
  const res = await client.query<TripRow>(
    `SELECT t.id,
            t.trip_number,
            t.operational_date::text AS operational_date,
            t.status,
            t.start_source,
            t.planned_departure_at,
            t.planned_return_at,
            t.started_at,
            t.closed_at,
            t.cancelled_at,
            u.id AS unit_id,
            u.code AS unit_code,
            u.plate AS unit_plate,
            u.is_active AS unit_is_active,
            o.id AS operator_id,
            o.full_name AS operator_full_name,
            o.phone AS operator_phone,
            o.is_active AS operator_is_active
     FROM trips t
     JOIN units u ON u.id = t.unit_id
     JOIN operators o ON o.id = t.operator_id
     WHERE t.id = $1
     ${forUpdate ? 'FOR UPDATE OF t' : ''}`,
    [tripId],
  );
  const row = res.rows[0];
  if (!row) {
    throw new AppError(404, ERROR_CODES.TRIP_NOT_FOUND, 'Viaje no encontrado.');
  }
  return row;
}

export async function loadCurrentRoute(
  client: DbClient,
  tripId: string,
): Promise<PlannedRoute> {
  const currentRes = await client.query<PlannedRouteRow>(
    `SELECT order_mode,
            osrm_service,
            geometry,
            legs,
            total_duration_seconds,
            total_distance_meters,
            service_seconds,
            computed_at
     FROM trip_planned_routes
     WHERE trip_id = $1
       AND is_current = true`,
    [tripId],
  );
  // Respaldo: si la marca `is_current` quedara sin fila (una anulación o un
  // viaje antiguo), la versión más alta sigue siendo el plan vigente (AD-23).
  const res =
    currentRes.rows.length > 0
      ? currentRes
      : await client.query<PlannedRouteRow>(
          `SELECT order_mode,
                  osrm_service,
                  geometry,
                  legs,
                  total_duration_seconds,
                  total_distance_meters,
                  service_seconds,
                  computed_at
           FROM trip_planned_routes
           WHERE trip_id = $1
           ORDER BY version DESC
           LIMIT 1`,
          [tripId],
        );
  const row = res.rows[0];
  if (!row) {
    throw new AppError(
      500,
      ERROR_CODES.INTERNAL_ERROR,
      'El viaje no tiene una ruta planeada vigente.',
    );
  }

  const geometry = Array.isArray(row.geometry) ? (row.geometry as RoutePoint[]) : [];
  const storedLegs = Array.isArray(row.legs) ? (row.legs as StoredLeg[]) : [];
  const sequenceClientId = (sequence: number | null): string =>
    sequence === null ? 'center' : `stop-${sequence}`;

  return {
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
  };
}

/**
 * Guarda una versión nueva de la ruta planeada: apaga la vigente anterior e
 * inserta la siguiente sin tocar los tramos ni la geometría ya guardados
 * (AD-23, INV-10). Un solo camino para el guardado y para cada recálculo.
 */
export async function insertRouteVersion(
  client: DbClient,
  options: {
    tripId: string;
    route: PlannedRoute;
    actorId: string;
    version?: number;
  },
): Promise<number> {
  await client.query(
    `UPDATE trip_planned_routes
     SET is_current = false
     WHERE trip_id = $1
       AND is_current`,
    [options.tripId],
  );

  let version = options.version;
  if (version === undefined) {
    const versionRes = await client.query<{ next_version: number | string }>(
      `SELECT coalesce(max(version), 0) + 1 AS next_version
       FROM trip_planned_routes
       WHERE trip_id = $1`,
      [options.tripId],
    );
    version = Number(versionRes.rows[0]?.next_version ?? 1);
  }

  // El plan ya usa los identificadores estables `center` / `stop-<n>`, los
  // mismos que expone el detalle guardado.
  const sequenceFromNodeId = (nodeId: string): number | null => {
    if (nodeId === 'center') return null;
    const match = /^stop-(\d+)$/.exec(nodeId);
    return match ? Number(match[1]) : null;
  };
  const storedLegs: StoredLeg[] = options.route.legs.map((leg) => ({
    fromSequence: sequenceFromNodeId(leg.fromStopClientId),
    toSequence: sequenceFromNodeId(leg.toStopClientId),
    durationSeconds: leg.durationSeconds,
    distanceMeters: leg.distanceMeters,
  }));

  await client.query(
    `INSERT INTO trip_planned_routes (
       trip_id, version, is_current, order_mode, osrm_service,
       geometry, legs, total_duration_seconds, total_distance_meters,
       service_seconds, computed_by, computed_at
     )
     VALUES ($1, $2, true, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9, $10, $11)`,
    [
      options.tripId,
      version,
      options.route.orderMode,
      options.route.osrmService,
      JSON.stringify(options.route.geometry),
      JSON.stringify(storedLegs),
      options.route.totalDurationSeconds,
      options.route.totalDistanceMeters,
      options.route.serviceSeconds,
      options.actorId,
      options.route.computedAt,
    ],
  );

  return version;
}

/** Acto manual del despacho con autor y hora en `dispatch_events`. */
export async function insertDispatchEvent(
  client: DbClient,
  options: {
    tripId: string;
    eventType: string;
    payload: Record<string, unknown>;
    authorId: string;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO dispatch_events (entity_type, entity_id, event_type, payload, author_id)
     VALUES ('trip', $1, $2, $3::jsonb, $4)`,
    [options.tripId, options.eventType, JSON.stringify(options.payload), options.authorId],
  );
}

/**
 * Traduce el choque del índice único de secuencias a su código: la restricción
 * es diferible y revienta al confirmar, así que se mapea al cerrar la
 * transacción (E02-REQ-23).
 */
export async function runTripWrite<T>(
  pool: Pool,
  fn: Parameters<typeof withTransaction<T>>[1],
): Promise<T> {
  try {
    return await withTransaction(pool, fn);
  } catch (error) {
    if (isUniqueViolation(error, 'trip_stops_trip_sequence_key')) {
      throw new AppError(
        409,
        ERROR_CODES.STOP_SEQUENCE_CONFLICT,
        'La secuencia de paradas choca con otra ya guardada en el viaje.',
      );
    }
    throw error;
  }
}

export interface TripOrderRow {
  order_id: string;
  trip_stop_id: string;
  sequence: number | string;
  status: string;
  shipment_id: string | null;
}

/** Pedidos del viaje con su parada y su envío; se bloquean cuando se escribe. */
export async function loadTripOrderRows(
  client: DbClient,
  tripId: string,
  forUpdate = false,
): Promise<TripOrderRow[]> {
  const res = await client.query<TripOrderRow>(
    `SELECT tso.order_id,
            tso.trip_stop_id,
            ts.sequence,
            o.status,
            o.shipment_id
     FROM trip_stop_orders tso
     JOIN trip_stops ts ON ts.id = tso.trip_stop_id
     JOIN orders o ON o.id = tso.order_id
     WHERE ts.trip_id = $1
     ORDER BY ts.sequence ASC, o.id ASC
     ${forUpdate ? 'FOR UPDATE OF o' : ''}`,
    [tripId],
  );
  return res.rows;
}

export interface TripStopWithCountRow extends TripStopRow {
  order_count: number | string;
}

export async function loadTripStopRows(
  client: DbClient,
  tripId: string,
): Promise<TripStopWithCountRow[]> {
  const res = await client.query<TripStopWithCountRow>(
    `SELECT ts.id,
            ts.sequence,
            ts.stop_type,
            ts.delivery_point_id,
            ts.fuel_station_id,
            ts.warehouse_id,
            ts.label,
            ts.lat,
            ts.lng,
            ts.service_minutes,
            ts.eta_at,
            (SELECT count(*)::int FROM trip_stop_orders tso
              WHERE tso.trip_stop_id = ts.id) AS order_count
     FROM trip_stops ts
     WHERE ts.trip_id = $1
     ORDER BY ts.sequence ASC`,
    [tripId],
  );
  return res.rows;
}

/** Envíos por parada, sin repetir y sin nulos, para reenviar la parada. */
export function shipmentsByStop(rows: TripOrderRow[], excludeOrderId?: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const row of rows) {
    if (excludeOrderId && row.order_id.toLowerCase() === excludeOrderId.toLowerCase()) continue;
    if (!row.shipment_id) continue;
    const list = map.get(row.trip_stop_id) ?? [];
    if (!list.includes(row.shipment_id)) list.push(row.shipment_id);
    map.set(row.trip_stop_id, list);
  }
  return map;
}

/** Parada guardada → entrada del cálculo, sin volver a geocodificar (INV-12). */
export function planInputFromStop(
  stop: TripStopWithCountRow,
  shipmentIds: string[],
): PlanStopInput {
  const base = { clientId: `stop-${stop.sequence}`, label: stop.label ?? undefined };
  if (stop.stop_type === 'entrega') {
    return { ...base, stopType: 'entrega', shipmentIds };
  }
  if (stop.stop_type === 'gasolinera') {
    return { ...base, stopType: 'gasolinera', fuelStationId: stop.fuel_station_id ?? undefined };
  }
  if (stop.stop_type === 'almacen') {
    return { ...base, stopType: 'almacen', warehouseId: stop.warehouse_id ?? undefined };
  }
  return { ...base, stopType: 'comida' };
}

/** Pedidos por envío, para ligar cada parada nueva con los suyos. */
export function ordersGroupedByShipment(
  rows: TripOrderRow[],
  excludeOrderId?: string,
): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const row of rows) {
    if (excludeOrderId && row.order_id.toLowerCase() === excludeOrderId.toLowerCase()) continue;
    if (!row.shipment_id) continue;
    const list = map.get(row.shipment_id) ?? [];
    list.push(row.order_id);
    map.set(row.shipment_id, list);
  }
  return map;
}

/**
 * Reescribe la secuencia del viaje con el plan calculado: las paradas viejas se
 * van con sus ligas (cascada) y las nuevas entran numeradas de 1 a n, en el
 * orden del plan, con sus minutos y su hora.
 */
export async function replaceTripStops(
  client: DbClient,
  options: {
    tripId: string;
    stops: ResolvedStop[];
    plan: TripPlan;
    ordersByShipment: Map<string, string[]>;
  },
): Promise<void> {
  await client.query('DELETE FROM trip_stops WHERE trip_id = $1', [options.tripId]);

  for (const [index, stop] of options.stops.entries()) {
    const planStop = options.plan.stops[index];
    if (!planStop) {
      throw new AppError(
        500,
        ERROR_CODES.INTERNAL_ERROR,
        'El plan calculado no coincide con la secuencia de paradas.',
      );
    }
    const stopRes = await client.query<{ id: string }>(
      `INSERT INTO trip_stops (
         trip_id, sequence, stop_type, delivery_point_id, fuel_station_id,
         warehouse_id, label, lat, lng, service_minutes, eta_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id`,
      [
        options.tripId,
        index + 1,
        stop.stopType,
        stop.deliveryPointId,
        stop.fuelStationId,
        stop.warehouseId,
        stop.label,
        stop.lat,
        stop.lng,
        stop.serviceMinutes,
        planStop.etaAt,
      ],
    );
    const tripStopId = stopRes.rows[0]!.id;
    for (const shipmentId of stop.shipmentIds) {
      for (const orderId of options.ordersByShipment.get(shipmentId) ?? []) {
        await client.query(
          `INSERT INTO trip_stop_orders (trip_stop_id, order_id)
           VALUES ($1, $2)`,
          [tripStopId, orderId],
        );
      }
    }
  }
}

/**
 * Marca resueltos los avisos de cancelación pendientes de esos pedidos
 * (E02-REQ-43..45). El aviso se resuelve con autor y hora.
 */
export async function resolvePendingNotices(
  client: DbClient,
  orderIds: string[],
  actorId: string,
): Promise<number> {
  if (orderIds.length === 0) return 0;
  const res = await client.query(
    `UPDATE order_board_notices
     SET status = 'resolved',
         resolved_by = $2,
         resolved_at = now()
     WHERE order_id = ANY($1::uuid[])
       AND status = 'pending'
       AND notice_type = 'cancellation_requested'`,
    [orderIds, actorId],
  );
  return res.rowCount ?? 0;
}

/** Auditoría del pedido que deja el viaje y vuelve al mostrador o se cancela. */
export async function auditOrderAssignmentCancelled(
  client: DbClient,
  options: {
    orderId: string;
    tripId: string;
    tripNumber: number;
    previousStatus: string;
    nextStatus: string;
    actorId: string;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO order_audit_events (order_id, event_type, payload, author_id)
     VALUES ($1, $2, $3::jsonb, $4)`,
    [
      options.orderId,
      'assignment_cancelled',
      JSON.stringify({
        tripId: options.tripId,
        tripNumber: options.tripNumber,
        previousStatus: options.previousStatus,
        nextStatus: options.nextStatus,
      }),
      options.actorId,
    ],
  );
}
