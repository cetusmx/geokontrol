import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import {
  getTodayInTimezone,
  type CrewAvailability,
  type Role,
  type TripDetail,
} from '@geokontrol/core';
import { buildApp } from '../src/app.js';
import { startTripAndWarn } from '../src/dispatch/start-trip.js';
import { SESSION_COOKIE_NAME } from '../src/auth/session.js';
import { hashPassword } from '../src/auth/password.js';
import {
  DEFAULT_STOP_SERVICE_MINUTES,
  DEFAULT_WAREHOUSE_LOADING_MINUTES,
  FUEL_SERVICE_MINUTES,
  MEAL_SERVICE_MINUTES,
  serviceMinutesForStop,
} from '../src/dispatch/plan.js';

const TZ = 'America/Mexico_City';
const TODAY = getTodayInTimezone(TZ);
const INTERNAL_TOKEN = 'internal-test-token';

interface UserRecord {
  id: string;
  username: string;
  full_name: string;
  password_hash: string;
  role: Role;
  status: 'active' | 'inactive';
  must_change_password: boolean;
}

interface SessionRecord {
  id: string;
  user_id: string;
  token_hash: Buffer;
  created_at: Date;
  last_activity_at: Date;
  expires_at: Date;
  max_expires_at: Date;
  revoked_at: Date | null;
}

interface OrderRecord {
  id: string;
  erp_folio: string;
  probable_delivery_date: string;
  customer_id: string;
  customer_name_snapshot: string;
  delivery_point_id: string;
  delivery_address_snapshot: string;
  delivery_lat: string;
  delivery_lng: string;
  contact_phone: string;
  delivery_window_text: string;
  joint_delivery_group_id: string | null;
  status: string;
  shipment_id: string | null;
  created_at: Date;
}

interface ShipmentRecord {
  id: string;
  delivery_point_id: string | null;
  lat: string;
  lng: string;
  created_by: string;
  created_at: Date;
}

interface ReservationRecord {
  id: string;
  shipment_id: string;
  draft_id: string;
  supervisor_id: string;
  expires_at: Date;
  last_action_at: Date;
  released_at: Date | null;
  created_at: Date;
}

interface UnitRecord {
  id: string;
  code: string;
  plate: string | null;
  is_active: boolean;
}

interface OperatorRecord {
  id: string;
  full_name: string;
  phone: string | null;
  is_active: boolean;
}

interface AssistantRecord {
  id: string;
  full_name: string;
  is_active: boolean;
}

interface FuelStationRecord {
  id: string;
  name: string;
  lat: string;
  lng: string;
  is_active: boolean;
}

interface WarehouseRecord {
  id: string;
  name: string;
  lat: string;
  lng: string;
  loading_minutes: number;
  is_active: boolean;
}

interface TripAssistantRecord {
  trip_id: string;
  assistant_id: string;
  position: number;
}

interface TripRecord {
  id: string;
  operational_date: string;
  trip_number: number;
  unit_id: string;
  operator_id: string;
  status: string;
  planned_departure_at: Date;
  planned_return_at: Date | null;
  started_at: Date | null;
  started_by: string | null;
  start_source: string | null;
  closed_at: Date | null;
  cancelled_at: Date | null;
  cancelled_by: string | null;
  cancel_reason: string | null;
  created_by: string;
  /** Disparador del cierre (`AD-37`); nulo en un viaje que no se cerró. */
  close_source?: string | null;
  closed_by?: string | null;
}

interface NoticeRecord {
  id: string;
  order_id: string;
  notice_type: string;
  status: string;
  erp_folio_snapshot: string;
  customer_name_snapshot: string;
  reason: string | null;
  created_by: string;
  created_at: Date;
  resolved_by: string | null;
  resolved_at: Date | null;
}

interface TripStopRecord {
  id: string;
  trip_id: string;
  sequence: number;
  stop_type: string;
  delivery_point_id: string | null;
  fuel_station_id: string | null;
  warehouse_id: string | null;
  label: string | null;
  lat: string | null;
  lng: string | null;
  service_minutes: number;
  eta_at: Date;
}

interface PlannedRouteRecord {
  trip_id: string;
  version: number;
  is_current: boolean;
  order_mode: string;
  osrm_service: string;
  geometry: Array<{ lat: number; lng: number }>;
  legs: Array<{
    fromSequence: number | null;
    toSequence: number | null;
    durationSeconds: number;
    distanceMeters: number;
  }>;
  total_duration_seconds: number;
  total_distance_meters: number;
  service_seconds: number;
  computed_at: Date;
}

interface AuditEventRecord {
  order_id: string;
  event_type: string;
  payload: Record<string, unknown>;
  author_id: string;
}

interface DispatchEventRecord {
  id: string;
  entity_type: string;
  entity_id: string;
  event_type: string;
  payload: Record<string, unknown>;
  author_id: string;
  created_at: Date;
}

const emptyResult = (rows: unknown[] = []) => ({ rows, rowCount: rows.length });

/**
 * Doble de `Pool` en memoria por coincidencia de SQL, como las suites de E01 y
 * E02-S1. Emula los índices parciales que garantizan las reglas: una unidad
 * abierta y una reserva viva por envío.
 */
function createTripPool() {
  const users = new Map<string, UserRecord>();
  const sessions = new Map<string, SessionRecord>();
  const orders = new Map<string, OrderRecord>();
  const shipments = new Map<string, ShipmentRecord>();
  const reservations = new Map<string, ReservationRecord>();
  const units = new Map<string, UnitRecord>();
  const operators = new Map<string, OperatorRecord>();
  const assistants = new Map<string, AssistantRecord>();
  const fuelStations = new Map<string, FuelStationRecord>();
  const warehouses = new Map<string, WarehouseRecord>();
  const trips = new Map<string, TripRecord>();
  const tripAssistants: TripAssistantRecord[] = [];
  const tripStops = new Map<string, TripStopRecord>();
  const tripStopOrders: Array<{
    trip_stop_id: string;
    order_id: string;
    released_at: Date | null;
    released_by: string | null;
    release_reason: string | null;
  }> = [];
  /** Pedidos con evento de entrega; la resolución de abiertos los excluye. */
  const deliveryEvents = new Set<string>();
  const plannedRoutes: PlannedRouteRecord[] = [];
  const auditEvents: AuditEventRecord[] = [];
  const dispatchEvents: DispatchEventRecord[] = [];
  const notices: NoticeRecord[] = [];
  const alerts: Array<{
    id: string;
    type: string;
    status: 'activa' | 'resuelta' | 'descartada';
    unit_id: string;
    trip_id: string | null;
    origin_time: Date;
    dedupe_key: string;
    detail?: Record<string, unknown>;
    seq: number;
  }> = [];
  const telemetryPoints: Array<{ unit_id: string; origin_time: Date; valid: boolean }> = [];
  /** Juicio guardado del viaje (`trip_verdicts`), que el cierre y la anulación escriben. */
  const verdicts = new Map<
    string,
    {
      verdict: string;
      coverage_ratio: number | null;
      threshold: number;
      rule_version: number;
      frozen_at: Date | null;
    }
  >();
  const incidents: Array<{
    incident_type: string;
    severity: string;
    detail: Record<string, unknown>;
  }> = [];

  let company = {
    dist_center_lat: '21.104210' as string | null,
    dist_center_lng: '-101.621840' as string | null,
    stop_service_minutes: 15,
    dispatch_reservation_minutes: 20,
  };
  let txLock: Promise<void> = Promise.resolve();
  // Choque del índice diferible de secuencias: en PostgreSQL revienta al confirmar.
  let commitError: unknown = null;
  // Falla inyectada del aviso de arranque: el `INSERT` de la alerta revienta una
  // vez, como una base que no responde, sin tocar la transición del viaje.
  let alertError: unknown = null;

  // Estado en memoria que `ROLLBACK` debe deshacer (el doble no tiene MVCC).
  const snapshotState = () => ({
    trips: new Map([...trips].map(([id, trip]) => [id, { ...trip }])),
    tripAssistants: tripAssistants.map((row) => ({ ...row })),
    tripStops: new Map([...tripStops].map(([id, stop]) => [id, { ...stop }])),
    tripStopOrders: tripStopOrders.map((row) => ({ ...row })),
    plannedRoutes: plannedRoutes.map((route) => ({ ...route })),
    auditEvents: auditEvents.map((event) => ({ ...event })),
    dispatchEvents: dispatchEvents.map((event) => ({ ...event })),
    notices: notices.map((notice) => ({ ...notice })),
    orders: new Map([...orders].map(([id, order]) => [id, { ...order }])),
    reservations: new Map([...reservations].map(([id, reservation]) => [id, { ...reservation }])),
  });

  const restoreState = (snapshot: ReturnType<typeof snapshotState>) => {
    const replace = <T>(target: Map<string, T>, source: Map<string, T>) => {
      target.clear();
      for (const [key, value] of source) target.set(key, value);
    };
    const replaceList = <T>(target: T[], source: T[]) => {
      target.length = 0;
      target.push(...source);
    };
    replace(trips, snapshot.trips);
    replace(tripStops, snapshot.tripStops);
    replace(orders, snapshot.orders);
    replace(reservations, snapshot.reservations);
    replaceList(tripAssistants, snapshot.tripAssistants);
    replaceList(tripStopOrders, snapshot.tripStopOrders);
    replaceList(plannedRoutes, snapshot.plannedRoutes);
    replaceList(auditEvents, snapshot.auditEvents);
    replaceList(dispatchEvents, snapshot.dispatchEvents);
    replaceList(notices, snapshot.notices);
  };

  const liveReservations = (shipmentIds?: string[]) => {
    const now = Date.now();
    return [...reservations.values()].filter(
      (reservation) =>
        reservation.released_at === null &&
        reservation.expires_at.getTime() > now &&
        (shipmentIds === undefined || shipmentIds.includes(reservation.shipment_id)),
    );
  };

  const unitBusyError = () => {
    const error = new Error('duplicate key value violates unique constraint "trips_open_unit_uidx"') as Error & {
      code: string;
      constraint: string;
      detail: string;
    };
    error.code = '23505';
    error.constraint = 'trips_open_unit_uidx';
    error.detail =
      'Key (unit_id)=(' + 'x' + ') already exists in relation trips_open_unit_uidx';
    return error;
  };

  /** Emula el índice parcial `WHERE status IN ('asignado','en_curso')`. */
  const openTrips = (
    predicate: (trip: TripRecord) => boolean,
    excludeTripId?: string,
  ): TripRecord[] =>
    [...trips.values()]
      .filter(
        (trip) =>
          predicate(trip) &&
          (trip.status === 'asignado' || trip.status === 'en_curso') &&
          (excludeTripId === undefined || trip.id !== excludeTripId),
      )
      .sort((left, right) => left.trip_number - right.trip_number);

  const runQuery = async (sql: string, params: unknown[] = []) => {
    const normalized = sql.replace(/\s+/g, ' ').trim();

    /* ---------------------------- auth ---------------------------------- */
    if (normalized === 'SELECT 1') {
      return emptyResult([{ '?column?': 1 }]);
    }
    if (
      normalized.startsWith(
        'SELECT id, username, full_name, password_hash, role, status, must_change_password FROM users WHERE lower(username) = lower($1)',
      )
    ) {
      const target = String(params[0]).toLowerCase();
      const match = [...users.values()].find((user) => user.username === target);
      return emptyResult(match ? [match] : []);
    }
    if (normalized.startsWith('INSERT INTO sessions (')) {
      const userId = String(params[0]);
      const user = users.get(userId);
      if (!user || user.status !== 'active') return emptyResult();
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 12 * 3600_000);
      const maxExpiresAt = new Date(now.getTime() + 7 * 86400_000);
      const session: SessionRecord = {
        id: crypto.randomUUID(),
        user_id: userId,
        token_hash: params[1] as Buffer,
        created_at: now,
        last_activity_at: now,
        expires_at: expiresAt,
        max_expires_at: maxExpiresAt,
        revoked_at: null,
      };
      sessions.set(session.id, session);
      return emptyResult([{ expires_at: expiresAt, max_expires_at: maxExpiresAt }]);
    }
    if (normalized.startsWith('SELECT s.id AS session_id')) {
      const tokenHash = params[0] as Buffer;
      const session = [...sessions.values()].find((candidate) =>
        candidate.token_hash.equals(tokenHash),
      );
      if (!session) return emptyResult();
      const user = users.get(session.user_id);
      if (!user) return emptyResult();
      return emptyResult([
        {
          session_id: session.id,
          revoked_at: session.revoked_at,
          expires_at: session.expires_at,
          max_expires_at: session.max_expires_at,
          user_id: user.id,
          username: user.username,
          full_name: user.full_name,
          role: user.role,
          must_change_password: user.must_change_password,
          user_status: user.status,
        },
      ]);
    }

    if (normalized.startsWith('UPDATE sessions SET last_activity_at = now(),')) {
      const session = sessions.get(String(params[0]));
      if (!session) return emptyResult();
      const slidingHours = Number(params[1]);
      const now = new Date();
      session.last_activity_at = now;
      const slid = new Date(now.getTime() + slidingHours * 3600_000);
      session.expires_at = slid < session.max_expires_at ? slid : session.max_expires_at;
      return emptyResult([{ expires_at: session.expires_at }]);
    }

    /* ------------------------ company settings -------------------------- */
    if (normalized.startsWith('SELECT dist_center_lat, dist_center_lng')) {
      return emptyResult([{ ...company }]);
    }

    /* ---------------------------- catálogos ----------------------------- */
    if (normalized.startsWith('SELECT id, code, plate, is_active FROM units')) {
      return emptyResult(
        [...units.values()]
          .filter((unit) => unit.is_active)
          .sort((a, b) => a.code.localeCompare(b.code)),
      );
    }
    if (normalized.startsWith('SELECT id, full_name, phone, is_active FROM operators')) {
      return emptyResult(
        [...operators.values()]
          .filter((operator) => operator.is_active)
          .sort((a, b) => a.full_name.localeCompare(b.full_name)),
      );
    }
    if (normalized.startsWith('SELECT id, full_name, is_active FROM assistants')) {
      return emptyResult([]);
    }
    if (normalized.startsWith('SELECT id, name, lat, lng, is_active FROM fuel_stations')) {
      return emptyResult(
        [...fuelStations.values()]
          .filter((station) => station.is_active)
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((station) => ({
            id: station.id,
            name: station.name,
            lat: station.lat,
            lng: station.lng,
            is_active: station.is_active,
          })),
      );
    }
    if (
      normalized.startsWith('SELECT id, name, lat, lng, loading_minutes, is_active FROM warehouses')
    ) {
      return emptyResult(
        [...warehouses.values()]
          .filter((warehouse) => warehouse.is_active)
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((warehouse) => ({
            id: warehouse.id,
            name: warehouse.name,
            lat: warehouse.lat,
            lng: warehouse.lng,
            loading_minutes: warehouse.loading_minutes,
            is_active: warehouse.is_active,
          })),
      );
    }
    // Pines del catálogo por id: solo los activos, como el servicio real
    // (E02-REQ-31, E02-REQ-47).
    if (normalized.startsWith('SELECT id, name, lat, lng FROM fuel_stations')) {
      const ids = new Set((params[0] as string[]).map((id) => id.toLowerCase()));
      return emptyResult(
        [...fuelStations.values()]
          .filter((station) => station.is_active && ids.has(station.id.toLowerCase()))
          .map((station) => ({
            id: station.id,
            name: station.name,
            lat: station.lat,
            lng: station.lng,
          })),
      );
    }
    if (normalized.startsWith('SELECT id, name, lat, lng, loading_minutes FROM warehouses')) {
      const ids = new Set((params[0] as string[]).map((id) => id.toLowerCase()));
      return emptyResult(
        [...warehouses.values()]
          .filter((warehouse) => warehouse.is_active && ids.has(warehouse.id.toLowerCase()))
          .map((warehouse) => ({
            id: warehouse.id,
            name: warehouse.name,
            lat: warehouse.lat,
            lng: warehouse.lng,
            loading_minutes: warehouse.loading_minutes,
          })),
      );
    }

    /* ------------------------- envíos y pines --------------------------- */
    if (
      normalized.startsWith(
        'SELECT s.id, s.delivery_point_id, s.lat, s.lng, (SELECT count(DISTINCT o.customer_id)',
      )
    ) {
      const ids = new Set(params[0] as string[]);
      return emptyResult(
        [...shipments.values()]
          .filter((shipment) => ids.has(shipment.id))
          .map((shipment) => ({
            id: shipment.id,
            delivery_point_id: shipment.delivery_point_id,
            lat: shipment.lat,
            lng: shipment.lng,
            customer_count: new Set(
              [...orders.values()]
                .filter((order) => order.shipment_id === shipment.id)
                .map((order) => order.customer_id),
            ).size,
          })),
      );
    }
    if (normalized.startsWith('SELECT id FROM dispatch_shipments WHERE id = ANY($1::uuid[])')) {
      const ids = new Set(params[0] as string[]);
      return emptyResult(
        [...shipments.values()]
          .filter((shipment) => ids.has(shipment.id))
          .map((shipment) => ({ id: shipment.id })),
      );
    }

    /* --------------------------- reservas ------------------------------- */
    if (
      normalized.startsWith(
        'UPDATE dispatch_reservations SET released_at = now() WHERE released_at IS NULL AND expires_at <= now()',
      )
    ) {
      const now = Date.now();
      const ids =
        normalized.includes('shipment_id = ANY($1::uuid[])') && Array.isArray(params[0])
          ? new Set(params[0] as string[])
          : null;
      let count = 0;
      for (const reservation of reservations.values()) {
        if (
          reservation.released_at === null &&
          reservation.expires_at.getTime() <= now &&
          (ids === null || ids.has(reservation.shipment_id))
        ) {
          reservation.released_at = new Date();
          count += 1;
        }
      }
      return { rows: [], rowCount: count };
    }
    if (normalized.startsWith('INSERT INTO dispatch_reservations')) {
      const shipmentId = String(params[0]);
      const draftId = String(params[1]);
      const supervisorId = String(params[2]);
      const minutes = Number(params[3]);
      const now = new Date();
      const existing = [...reservations.values()].find(
        (reservation) =>
          reservation.shipment_id === shipmentId && reservation.released_at === null,
      );
      if (existing) {
        // ON CONFLICT ... DO NOTHING
        return emptyResult();
      }
      const reservation: ReservationRecord = {
        id: crypto.randomUUID(),
        shipment_id: shipmentId,
        draft_id: draftId,
        supervisor_id: supervisorId,
        expires_at: new Date(now.getTime() + minutes * 60_000),
        last_action_at: now,
        released_at: null,
        created_at: now,
      };
      reservations.set(reservation.id, reservation);
      return emptyResult([{ id: reservation.id }]);
    }
    if (
      normalized.startsWith(
        'UPDATE dispatch_reservations SET draft_id = $1, last_action_at = now()',
      )
    ) {
      const draftId = String(params[0]);
      const ids = new Set(params[1] as string[]);
      const minutes = Number(params[2]);
      const supervisorId = String(params[3]);
      const now = new Date();
      let count = 0;
      for (const reservation of liveReservations([...ids])) {
        if (reservation.supervisor_id !== supervisorId) continue;
        reservation.draft_id = draftId;
        reservation.last_action_at = now;
        reservation.expires_at = new Date(now.getTime() + minutes * 60_000);
        count += 1;
      }
      return { rows: [], rowCount: count };
    }
    if (normalized.startsWith('SELECT r.shipment_id, r.supervisor_id, u.full_name AS supervisor_name')) {
      const ids = new Set(params[0] as string[]);
      return emptyResult(
        liveReservations([...ids]).map((reservation) => ({
          shipment_id: reservation.shipment_id,
          supervisor_id: reservation.supervisor_id,
          supervisor_name: users.get(reservation.supervisor_id)?.full_name ?? '',
          draft_id: reservation.draft_id,
          created_at: reservation.created_at,
          expires_at: reservation.expires_at,
        })),
      );
    }
    if (
      normalized.startsWith(
        'UPDATE dispatch_reservations SET released_at = now() WHERE draft_id = $1 AND supervisor_id = $2',
      )
    ) {
      const draftId = String(params[0]);
      const supervisorId = String(params[1]);
      let count = 0;
      for (const reservation of reservations.values()) {
        if (
          reservation.draft_id === draftId &&
          reservation.supervisor_id === supervisorId &&
          reservation.released_at === null
        ) {
          reservation.released_at = new Date();
          count += 1;
        }
      }
      return { rows: [], rowCount: count };
    }
    if (
      normalized.startsWith('SELECT r.shipment_id, r.supervisor_id, r.draft_id, u.full_name AS supervisor_name')
    ) {
      const ids = new Set(params[0] as string[]);
      return emptyResult(
        liveReservations([...ids])
          .sort((a, b) => a.shipment_id.localeCompare(b.shipment_id))
          .map((reservation) => ({
            shipment_id: reservation.shipment_id,
            supervisor_id: reservation.supervisor_id,
            draft_id: reservation.draft_id,
            supervisor_name: users.get(reservation.supervisor_id)?.full_name ?? '',
          })),
      );
    }

    /* ---------------------------- guardado ------------------------------ */
    if (normalized.startsWith('SELECT pg_advisory_xact_lock')) {
      return emptyResult();
    }
    if (normalized.startsWith('SELECT coalesce(max(trip_number), 0) + 1 AS next_number')) {
      const operationalDate = String(params[0]);
      const numbers = [...trips.values()]
        .filter((trip) => trip.operational_date === operationalDate)
        .map((trip) => trip.trip_number);
      return emptyResult([{ next_number: numbers.length === 0 ? 1 : Math.max(...numbers) + 1 }]);
    }
    if (normalized.startsWith('SELECT t.trip_number, u.code FROM trips t')) {
      const unitId = String(params[0]);
      const open = [...trips.values()].find(
        (trip) =>
          trip.unit_id === unitId && (trip.status === 'asignado' || trip.status === 'en_curso'),
      );
      if (!open) return emptyResult();
      return emptyResult([
        { trip_number: open.trip_number, code: units.get(unitId)?.code ?? '' },
      ]);
    }
    if (normalized.startsWith('SELECT id, code FROM units WHERE id = $1 AND is_active = true')) {
      const unit = units.get(String(params[0]));
      return emptyResult(unit && unit.is_active ? [{ id: unit.id, code: unit.code }] : []);
    }
    if (normalized.startsWith('SELECT id, full_name FROM assistants WHERE id = ANY($1::uuid[])')) {
      const ids = new Set((params[0] as string[]).map((id) => id.toLowerCase()));
      return emptyResult(
        [...assistants.values()]
          .filter((assistant) => ids.has(assistant.id.toLowerCase()) && assistant.is_active)
          .map((assistant) => ({ id: assistant.id, full_name: assistant.full_name })),
      );
    }
    if (normalized.startsWith('SELECT id, trip_number, status FROM trips WHERE unit_id = $1')) {
      const unitId = String(params[0]);
      const byDate = normalized.includes('operational_date = $2');
      const excludeTripId = !byDate && params.length > 1 ? String(params[1]) : undefined;
      return emptyResult(
        openTrips(
          (trip) =>
            trip.unit_id === unitId && (!byDate || trip.operational_date === String(params[1])),
          excludeTripId,
        )
          .slice(0, 1)
          .map((trip) => ({
            id: trip.id,
            trip_number: trip.trip_number,
            status: trip.status,
          })),
      );
    }
    if (normalized.startsWith('SELECT id, trip_number, status FROM trips WHERE operator_id = $1')) {
      const operatorId = String(params[0]);
      const excludeTripId = params.length > 1 ? String(params[1]) : undefined;
      return emptyResult(
        openTrips((trip) => trip.operator_id === operatorId, excludeTripId)
          .slice(0, 1)
          .map((trip) => ({
            id: trip.id,
            trip_number: trip.trip_number,
            status: trip.status,
          })),
      );
    }
    if (normalized.startsWith('INSERT INTO trip_assistants (trip_id, assistant_id, position)')) {
      tripAssistants.push({
        trip_id: String(params[0]),
        assistant_id: String(params[1]),
        position: Number(params[2]),
      });
      return emptyResult();
    }
    if (
      normalized.startsWith(
        'SELECT id, full_name FROM operators WHERE id = $1 AND is_active = true',
      )
    ) {
      const operator = operators.get(String(params[0]));
      return emptyResult(
        operator && operator.is_active
          ? [{ id: operator.id, full_name: operator.full_name }]
          : [],
      );
    }
    if (normalized.startsWith('SELECT id, status, shipment_id FROM orders WHERE shipment_id = ANY($1::uuid[])')) {
      const ids = new Set(params[0] as string[]);
      return emptyResult(
        [...orders.values()]
          .filter(
            (order) =>
              order.shipment_id !== null &&
              ids.has(order.shipment_id) &&
              order.status !== 'cancelado',
          )
          .sort((a, b) => a.id.localeCompare(b.id))
          .map((order) => ({
            id: order.id,
            status: order.status,
            shipment_id: order.shipment_id!,
          })),
      );
    }
    if (normalized.startsWith('INSERT INTO trips (')) {
      const [operationalDate, tripNumber, unitId, operatorId, departureAt, returnAt, createdBy] =
        params as [string, number, string, string, string, string | null, string];
      const conflict = [...trips.values()].find(
        (trip) =>
          trip.unit_id === unitId && (trip.status === 'asignado' || trip.status === 'en_curso'),
      );
      if (conflict) throw unitBusyError();
      const trip: TripRecord = {
        id: crypto.randomUUID(),
        operational_date: String(operationalDate),
        trip_number: Number(tripNumber),
        unit_id: String(unitId),
        operator_id: String(operatorId),
        status: 'asignado',
        planned_departure_at: new Date(String(departureAt)),
        planned_return_at: returnAt === null ? null : new Date(String(returnAt)),
        started_at: null,
        started_by: null,
        start_source: null,
        closed_at: null,
        cancelled_at: null,
        cancelled_by: null,
        cancel_reason: null,
        created_by: String(createdBy),
      };
      trips.set(trip.id, trip);
      return emptyResult([{ id: trip.id }]);
    }
    if (normalized.startsWith('INSERT INTO trip_stops (')) {
      const [
        tripId,
        sequence,
        stopType,
        deliveryPointId,
        fuelStationId,
        warehouseId,
        label,
        lat,
        lng,
        serviceMinutes,
        etaAt,
      ] = params as [
        string,
        number,
        string,
        string | null,
        string | null,
        string | null,
        string | null,
        number | null,
        number | null,
        number,
        string,
      ];
      const stop: TripStopRecord = {
        id: crypto.randomUUID(),
        trip_id: String(tripId),
        sequence: Number(sequence),
        stop_type: String(stopType),
        delivery_point_id: deliveryPointId,
        fuel_station_id: fuelStationId,
        warehouse_id: warehouseId,
        label,
        lat: lat === null ? null : Number(lat).toFixed(6),
        lng: lng === null ? null : Number(lng).toFixed(6),
        service_minutes: Number(serviceMinutes),
        eta_at: new Date(String(etaAt)),
      };
      tripStops.set(stop.id, stop);
      return emptyResult([{ id: stop.id }]);
    }
    if (normalized.startsWith('INSERT INTO trip_stop_orders (trip_stop_id, order_id)')) {
      tripStopOrders.push({
        trip_stop_id: String(params[0]),
        order_id: String(params[1]),
        released_at: null,
        released_by: null,
        release_reason: null,
      });
      return emptyResult();
    }
    if (
      normalized.startsWith(
        'UPDATE trip_stop_orders tso SET released_at = now(), released_by = $2, release_reason = $3',
      )
    ) {
      const tripId = String(params[0]);
      const actorId = String(params[1]);
      const reason = params[2] === null ? null : String(params[2]);
      const orderIds = new Set((params[3] as string[]).map(String));
      for (const link of tripStopOrders) {
        const stop = tripStops.get(link.trip_stop_id);
        if (
          stop?.trip_id === tripId &&
          orderIds.has(link.order_id) &&
          link.released_at === null
        ) {
          link.released_at = new Date();
          link.released_by = actorId;
          link.release_reason = reason;
        }
      }
      return emptyResult();
    }
    if (normalized.startsWith("UPDATE orders SET status = 'asignado'")) {
      const ids = new Set(params[0] as string[]);
      let count = 0;
      for (const order of orders.values()) {
        if (ids.has(order.id)) {
          order.status = 'asignado';
          count += 1;
        }
      }
      return { rows: [], rowCount: count };
    }
    if (normalized.startsWith('INSERT INTO order_audit_events (order_id, event_type, payload, author_id)')) {
      auditEvents.push({
        order_id: String(params[0]),
        event_type: String(params[1]),
        payload: JSON.parse(String(params[2])) as Record<string, unknown>,
        author_id: String(params[3]),
      });
      return emptyResult();
    }
    if (normalized.startsWith('UPDATE trip_planned_routes SET is_current = false')) {
      const tripId = String(params[0]);
      let count = 0;
      for (const route of plannedRoutes) {
        if (route.trip_id === tripId && route.is_current) {
          route.is_current = false;
          count += 1;
        }
      }
      return { rows: [], rowCount: count };
    }
    if (normalized.startsWith('SELECT coalesce(max(version), 0) + 1 AS next_version')) {
      const tripId = String(params[0]);
      const versions = plannedRoutes
        .filter((route) => route.trip_id === tripId)
        .map((route) => route.version);
      return emptyResult([
        { next_version: versions.length === 0 ? 1 : Math.max(...versions) + 1 },
      ]);
    }
    if (normalized.startsWith('INSERT INTO trip_planned_routes (')) {
      const [
        tripId,
        version,
        orderMode,
        osrmService,
        geometry,
        legs,
        totalDuration,
        totalDistance,
        serviceSeconds,
        ,
        computedAt,
      ] = params as [
        string,
        number,
        string,
        string,
        string,
        string,
        number,
        number,
        number,
        string,
        string,
      ];
      plannedRoutes.push({
        trip_id: String(tripId),
        version: Number(version),
        is_current: true,
        order_mode: String(orderMode),
        osrm_service: String(osrmService),
        geometry: JSON.parse(geometry) as Array<{ lat: number; lng: number }>,
        legs: JSON.parse(legs) as PlannedRouteRecord['legs'],
        total_duration_seconds: Number(totalDuration),
        total_distance_meters: Number(totalDistance),
        service_seconds: Number(serviceSeconds),
        computed_at: new Date(String(computedAt)),
      });
      return emptyResult();
    }
    if (
      normalized.startsWith(
        'INSERT INTO dispatch_events (entity_type, entity_id, event_type, payload, author_id)',
      )
    ) {
      // El cierre del paquete (`E05`) fija `event_type` en la sentencia; el
      // despacho lo manda como parámetro. Ambos llegan a la misma bitácora.
      const literalClose = normalized.includes("'trip_closed'");
      dispatchEvents.push({
        id: crypto.randomUUID(),
        entity_type: 'trip',
        entity_id: String(params[0]),
        event_type: literalClose ? 'trip_closed' : String(params[1]),
        payload: JSON.parse(String(literalClose ? params[1] : params[2])) as Record<
          string,
          unknown
        >,
        author_id: String(literalClose ? params[2] : params[3]),
        created_at: new Date(),
      });
      return emptyResult();
    }

    /* ---------------------- vida del viaje (E02-S5) --------------------- */
    // Cierre del paquete compartido (`E05`, AD-37): lee el viaje bloqueado y lo
    // escribe con autor, hora y disparador. Los parámetros son posicionales.
    if (normalized.startsWith('SELECT id, trip_number, unit_id, status, started_at, closed_at FROM trips')) {
      const trip = trips.get(String(params[0]));
      return emptyResult(
        trip
          ? [
              {
                id: trip.id,
                trip_number: trip.trip_number,
                unit_id: trip.unit_id,
                status: trip.status,
                started_at: trip.started_at,
                closed_at: trip.closed_at,
              },
            ]
          : [],
      );
    }
    if (normalized.startsWith("UPDATE trips SET status = 'cerrado'")) {
      const trip = trips.get(String(params[0]));
      if (!trip) return { rows: [], rowCount: 0 };
      trip.status = 'cerrado';
      trip.closed_at = new Date(String(params[1]));
      trip.closed_by = params[2] === null ? null : String(params[2]);
      trip.close_source = params[3] === null ? null : String(params[3]);
      return { rows: [], rowCount: 1 };
    }
    if (normalized.startsWith('SELECT s.id, s.sequence, s.label, o.id AS order_id')) {
      const tripId = String(params[0]);
      const rows: Array<Record<string, unknown>> = [];
      for (const stop of [...tripStops.values()].filter((row) => row.trip_id === tripId)) {
        if (stop.stop_type !== 'entrega') continue;
        const orderIds = tripStopOrders
          .filter((link) => link.trip_stop_id === stop.id)
          .map((link) => link.order_id);
        if (orderIds.length === 0) {
          rows.push({
            id: stop.id,
            sequence: stop.sequence,
            label: stop.label,
            order_id: null,
            erp_folio: null,
            status: null,
          });
          continue;
        }
        for (const orderId of orderIds) {
          const order = orders.get(orderId);
          rows.push({
            id: stop.id,
            sequence: stop.sequence,
            label: stop.label,
            order_id: orderId,
            erp_folio: order?.erp_folio ?? '',
            status: order?.status ?? '',
          });
        }
      }
      return emptyResult(rows.sort((left, right) => Number(left.sequence) - Number(right.sequence)));
    }
    if (normalized.startsWith('SELECT EXISTS (SELECT 1 FROM trip_planned_routes')) {
      const tripId = String(params[0]);
      return emptyResult([{ has_route: plannedRoutes.some((route) => route.trip_id === tripId) }]);
    }
    if (normalized.startsWith('SELECT source, origin_time, lat, lng, valid FROM telemetry_points')) {
      const unitId = String(params[0]);
      const from = params[1] === null ? Number.NEGATIVE_INFINITY : new Date(String(params[1])).getTime();
      const to = params[2] === null ? Number.POSITIVE_INFINITY : new Date(String(params[2])).getTime();
      return emptyResult(
        telemetryPoints
          .filter(
            (row) =>
              row.unit_id === unitId &&
              row.origin_time.getTime() >= from &&
              row.origin_time.getTime() <= to,
          )
          .map((row) => ({
            source: 'localizador',
            origin_time: row.origin_time,
            lat: 21.10421,
            lng: -101.62184,
            valid: row.valid,
          })),
      );
    }
    if (normalized.startsWith('SELECT o.id FROM orders o')) {
      const tripId = String(params[0]);
      const onlyActive = normalized.includes('tso.released_at IS NULL');
      const ids = new Set(
        tripStopOrders
          .filter(
            (link) =>
              tripStops.get(link.trip_stop_id)?.trip_id === tripId &&
              (!onlyActive || link.released_at === null),
          )
          .map((link) => link.order_id),
      );
      return emptyResult([...ids].sort().map((id) => ({ id })));
    }
    if (normalized.startsWith('SELECT o.erp_folio FROM trip_stop_orders tso')) {
      const tripId = String(params[0]);
      const rows = tripStopOrders
        .filter((link) => {
          const stop = tripStops.get(link.trip_stop_id);
          if (stop?.trip_id !== tripId || link.released_at !== null) return false;
          return orders.get(link.order_id)?.status === 'cancelacion_solicitada';
        })
        .map((link) => ({ erp_folio: orders.get(link.order_id)?.erp_folio ?? '' }))
        .sort((left, right) => left.erp_folio.localeCompare(right.erp_folio));
      return emptyResult(rows);
    }
    if (
      normalized.startsWith(
        'SELECT o.id AS order_id, o.erp_folio, o.status, EXISTS (',
      )
    ) {
      const tripId = String(params[0]);
      const rows = tripStopOrders
        .filter((link) => {
          const stop = tripStops.get(link.trip_stop_id);
          return stop?.trip_id === tripId && link.released_at === null;
        })
        .map((link) => {
          const order = orders.get(link.order_id)!;
          return {
            order_id: order.id,
            erp_folio: order.erp_folio,
            status: order.status,
            has_delivery_event: deliveryEvents.has(order.id),
          };
        })
        .sort(
          (left, right) =>
            left.erp_folio.localeCompare(right.erp_folio) ||
            left.order_id.localeCompare(right.order_id),
        );
      return emptyResult(rows);
    }
    if (
      normalized.startsWith(
        'SELECT o.id AS order_id, o.erp_folio, o.status FROM trip_stop_orders tso',
      )
    ) {
      const tripId = String(params[0]);
      const rows = tripStopOrders
        .filter((link) => {
          const stop = tripStops.get(link.trip_stop_id);
          if (stop?.trip_id !== tripId || link.released_at !== null) return false;
          const order = orders.get(link.order_id);
          return (
            order !== undefined &&
            order.status !== 'cancelado' &&
            !deliveryEvents.has(order.id)
          );
        })
        .map((link) => {
          const order = orders.get(link.order_id)!;
          return { order_id: order.id, erp_folio: order.erp_folio, status: order.status };
        })
        .sort(
          (left, right) =>
            left.erp_folio.localeCompare(right.erp_folio) ||
            left.order_id.localeCompare(right.order_id),
        );
      return emptyResult(rows);
    }
    if (
      normalized.startsWith(
        'SELECT DISTINCT o.id AS order_id, o.erp_folio, o.status FROM trip_stop_orders tso',
      )
    ) {
      const tripId = String(params[0]);
      const seen = new Set<string>();
      const rows: Array<{ order_id: string; erp_folio: string; status: string }> = [];
      for (const link of tripStopOrders) {
        const stop = tripStops.get(link.trip_stop_id);
        if (stop?.trip_id !== tripId || link.released_at !== null) continue;
        if (seen.has(link.order_id)) continue;
        const order = orders.get(link.order_id);
        if (
          !order ||
          (order.status !== 'asignado' && order.status !== 'cancelacion_solicitada') ||
          deliveryEvents.has(order.id)
        ) {
          continue;
        }
        seen.add(order.id);
        rows.push({ order_id: order.id, erp_folio: order.erp_folio, status: order.status });
      }
      rows.sort(
        (left, right) =>
          left.erp_folio.localeCompare(right.erp_folio) ||
          left.order_id.localeCompare(right.order_id),
      );
      return emptyResult(rows);
    }
    if (normalized.startsWith('SELECT status FROM orders WHERE id = $1')) {
      const order = orders.get(String(params[0]));
      return emptyResult(order ? [{ status: order.status }] : []);
    }
    if (normalized.startsWith('SELECT erp_folio FROM orders WHERE id = $1')) {
      const order = orders.get(String(params[0]));
      return emptyResult(order ? [{ erp_folio: order.erp_folio }] : []);
    }
    if (
      normalized.startsWith(
        'SELECT tso.order_id, tso.trip_stop_id, ts.sequence, o.status, o.shipment_id',
      )
    ) {
      const tripId = String(params[0]);
      const rows = [];
      for (const link of tripStopOrders) {
        const stop = tripStops.get(link.trip_stop_id);
        if (!stop || stop.trip_id !== tripId) continue;
        const order = orders.get(link.order_id);
        if (!order) continue;
        rows.push({
          order_id: order.id,
          trip_stop_id: stop.id,
          sequence: stop.sequence,
          status: order.status,
          shipment_id: order.shipment_id,
        });
      }
      rows.sort((a, b) => a.sequence - b.sequence || a.order_id.localeCompare(b.order_id));
      return emptyResult(rows);
    }
    if (normalized.startsWith('SELECT ts.id, ts.sequence, ts.stop_type')) {
      const tripId = String(params[0]);
      return emptyResult(
        [...tripStops.values()]
          .filter((stop) => stop.trip_id === tripId)
          .sort((a, b) => a.sequence - b.sequence)
          .map((stop) => ({
            ...stop,
            order_count: tripStopOrders.filter((link) => link.trip_stop_id === stop.id).length,
          })),
      );
    }
    if (
      normalized.startsWith(
        'SELECT count(*)::int AS total FROM trip_stop_orders WHERE trip_stop_id = $1',
      )
    ) {
      const stopId = String(params[0]);
      return emptyResult([
        { total: tripStopOrders.filter((link) => link.trip_stop_id === stopId).length },
      ]);
    }
    if (normalized.startsWith("UPDATE orders SET status = 'capturado'")) {
      const raw = params[0];
      const ids = new Set(Array.isArray(raw) ? raw.map(String) : [String(raw)]);
      let count = 0;
      for (const order of orders.values()) {
        if (ids.has(order.id)) {
          order.status = 'capturado';
          count += 1;
        }
      }
      return { rows: [], rowCount: count };
    }
    if (normalized.startsWith("UPDATE orders SET status = 'cancelado'")) {
      const raw = params[0];
      const ids = new Set(Array.isArray(raw) ? raw.map(String) : [String(raw)]);
      let count = 0;
      for (const order of orders.values()) {
        if (ids.has(order.id)) {
          order.status = 'cancelado';
          count += 1;
        }
      }
      return { rows: [], rowCount: count };
    }
    if (normalized.startsWith("UPDATE trips SET status = 'en_curso'")) {
      const trip = trips.get(String(params[0]));
      if (!trip) return { rows: [], rowCount: 0 };
      trip.status = 'en_curso';
      trip.started_at = new Date(String(params[1]));
      trip.start_source = normalized.includes("'telemetria'") ? 'telemetria' : 'manual';
      trip.started_by = params.length > 2 ? String(params[2]) : null;
      return { rows: [], rowCount: 1 };
    }
    if (normalized.startsWith("UPDATE trips SET status = 'cancelado'")) {
      const trip = trips.get(String(params[0]));
      if (!trip) return { rows: [], rowCount: 0 };
      trip.status = 'cancelado';
      trip.cancelled_at = new Date();
      trip.cancelled_by = params.length > 1 ? String(params[1]) : null;
      trip.cancel_reason =
        params.length > 2 && params[2] !== null ? String(params[2]) : null;
      return { rows: [], rowCount: 1 };
    }
    if (normalized.startsWith('UPDATE trips SET operator_id = $2')) {
      const trip = trips.get(String(params[0]));
      if (!trip) return { rows: [], rowCount: 0 };
      trip.operator_id = String(params[1]);
      return { rows: [], rowCount: 1 };
    }
    if (normalized.startsWith('UPDATE trips SET planned_departure_at = $2')) {
      const trip = trips.get(String(params[0]));
      if (!trip) return { rows: [], rowCount: 0 };
      trip.planned_departure_at = new Date(String(params[1]));
      trip.planned_return_at = params[2] === null ? null : new Date(String(params[2]));
      return { rows: [], rowCount: 1 };
    }
    if (normalized.startsWith('UPDATE trips SET planned_return_at = $2')) {
      const trip = trips.get(String(params[0]));
      if (!trip) return { rows: [], rowCount: 0 };
      trip.planned_return_at = params[1] === null ? null : new Date(String(params[1]));
      return { rows: [], rowCount: 1 };
    }
    if (normalized.startsWith('DELETE FROM trip_stops WHERE trip_id = $1')) {
      const tripId = String(params[0]);
      for (const [id, stop] of [...tripStops]) {
        if (stop.trip_id !== tripId) continue;
        tripStops.delete(id);
        for (let index = tripStopOrders.length - 1; index >= 0; index -= 1) {
          if (tripStopOrders[index]!.trip_stop_id === id) tripStopOrders.splice(index, 1);
        }
      }
      return emptyResult();
    }
    if (normalized.startsWith('DELETE FROM trip_stops WHERE id = $1')) {
      const stopId = String(params[0]);
      tripStops.delete(stopId);
      for (let index = tripStopOrders.length - 1; index >= 0; index -= 1) {
        if (tripStopOrders[index]!.trip_stop_id === stopId) tripStopOrders.splice(index, 1);
      }
      return emptyResult();
    }
    if (normalized.startsWith('DELETE FROM trip_stop_orders WHERE trip_stop_id = $1')) {
      const stopId = String(params[0]);
      const orderId = params.length > 1 ? String(params[1]) : null;
      for (let index = tripStopOrders.length - 1; index >= 0; index -= 1) {
        const link = tripStopOrders[index]!;
        if (link.trip_stop_id === stopId && (orderId === null || link.order_id === orderId)) {
          tripStopOrders.splice(index, 1);
        }
      }
      return emptyResult();
    }
    if (normalized.startsWith('DELETE FROM trip_assistants WHERE trip_id = $1')) {
      const tripId = String(params[0]);
      for (let index = tripAssistants.length - 1; index >= 0; index -= 1) {
        if (tripAssistants[index]!.trip_id === tripId) tripAssistants.splice(index, 1);
      }
      return emptyResult();
    }
    if (normalized.startsWith("UPDATE order_board_notices SET status = 'resolved'")) {
      const ids = new Set((params[0] as string[]).map((id) => id.toLowerCase()));
      let count = 0;
      for (const notice of notices) {
        if (
          ids.has(notice.order_id.toLowerCase()) &&
          notice.status === 'pending' &&
          notice.notice_type === 'cancellation_requested'
        ) {
          notice.status = 'resolved';
          notice.resolved_by = String(params[1]);
          notice.resolved_at = new Date();
          count += 1;
        }
      }
      return { rows: [], rowCount: count };
    }
    if (normalized.startsWith('SELECT t.trip_number FROM trips t WHERE')) {
      const cursorId = String(params[params.length - 1]);
      const date = String(params[0]);
      const statusFilter = normalized.includes('t.status = $2') ? String(params[1]) : null;
      const trip = [...trips.values()].find(
        (candidate) =>
          candidate.id === cursorId &&
          candidate.operational_date === date &&
          (!statusFilter || candidate.status === statusFilter),
      );
      return emptyResult(trip ? [{ trip_number: trip.trip_number }] : []);
    }
    if (normalized.startsWith('SELECT count(*)::int AS total FROM trips t WHERE')) {
      const date = String(params[0]);
      const statusFilter = normalized.includes('t.status = $2') ? String(params[1]) : null;
      const total = [...trips.values()].filter(
        (trip) =>
          trip.operational_date === date && (!statusFilter || trip.status === statusFilter),
      ).length;
      return emptyResult([{ total }]);
    }
    if (
      normalized.startsWith('SELECT t.id, t.trip_number') &&
      normalized.includes('LEFT JOIN LATERAL')
    ) {
      const date = String(params[0]);
      const statusFilter = normalized.includes('t.status = $2') ? String(params[1]) : null;
      const limit = Number(params[params.length - 1]);
      // Con cursor, el consecutivo de la página anterior viaja antes del límite.
      const before =
        params.length > 2 && typeof params[params.length - 2] === 'number'
          ? Number(params[params.length - 2])
          : null;
      const rows = [...trips.values()]
        .filter(
          (trip) =>
            trip.operational_date === date &&
            (!statusFilter || trip.status === statusFilter) &&
            (before === null || trip.trip_number < before),
        )
        .sort((left, right) => right.trip_number - left.trip_number)
        .slice(0, limit)
        .map((trip) => {
          const unit = units.get(trip.unit_id)!;
          const operator = operators.get(trip.operator_id)!;
          const routes = plannedRoutes.filter((route) => route.trip_id === trip.id);
          const route =
            routes.find((candidate) => candidate.is_current) ??
            routes.sort((a, b) => b.version - a.version)[0];
          const stops = [...tripStops.values()].filter((stop) => stop.trip_id === trip.id);
          return {
            id: trip.id,
            trip_number: trip.trip_number,
            operational_date: trip.operational_date,
            status: trip.status,
            start_source: trip.start_source,
            planned_departure_at: trip.planned_departure_at,
            planned_return_at: trip.planned_return_at,
            started_at: trip.started_at,
            closed_at: trip.closed_at,
            cancelled_at: trip.cancelled_at,
            unit_id: unit.id,
            unit_code: unit.code,
            unit_plate: unit.plate,
            unit_is_active: unit.is_active,
            operator_id: operator.id,
            operator_full_name: operator.full_name,
            operator_phone: operator.phone,
            operator_is_active: operator.is_active,
            assistant_count: tripAssistants.filter((row) => row.trip_id === trip.id).length,
            stop_count: stops.length,
            delivery_count: stops.filter((stop) => stop.stop_type === 'entrega').length,
            total_duration_seconds: route?.total_duration_seconds ?? null,
            total_distance_meters: route?.total_distance_meters ?? null,
          };
        });
      return emptyResult(rows);
    }
    if (normalized.startsWith('SELECT n.id, n.order_id')) {
      const rows = [];
      for (const notice of notices) {
        if (notice.status !== 'pending' || notice.notice_type !== 'cancellation_requested') {
          continue;
        }
        for (const link of tripStopOrders) {
          if (link.order_id !== notice.order_id) continue;
          const stop = tripStops.get(link.trip_stop_id);
          if (!stop) continue;
          const trip = trips.get(stop.trip_id);
          if (!trip || (trip.status !== 'asignado' && trip.status !== 'en_curso')) continue;
          rows.push({ ...notice, trip_id: trip.id, trip_number: trip.trip_number });
        }
      }
      return emptyResult(rows);
    }
    if (normalized.startsWith('SELECT t.id, t.trip_number, u.code AS unit_code')) {
      const nowParam = params[1] ?? params[0];
      const now = nowParam instanceof Date ? (nowParam as Date) : new Date(String(nowParam));
      const rows = [...trips.values()]
        .filter(
          (trip) =>
            trip.status === 'asignado' &&
            trip.planned_departure_at.getTime() + 20 * 60_000 < now.getTime(),
        )
        .map((trip) => ({
          id: trip.id,
          trip_number: trip.trip_number,
          unit_code: units.get(trip.unit_id)?.code ?? '',
          operator_full_name: operators.get(trip.operator_id)?.full_name ?? '',
          planned_departure_at: trip.planned_departure_at,
          minutes_late: Math.floor(
            (now.getTime() - trip.planned_departure_at.getTime()) / 60_000,
          ),
        }));
      return emptyResult(rows);
    }

    /* ---------------------------- detalle ------------------------------- */
    if (normalized.startsWith('SELECT t.id, t.trip_number, t.operational_date::text AS operational_date')) {
      const trip = trips.get(String(params[0]));
      if (!trip) return emptyResult();
      const unit = units.get(trip.unit_id)!;
      const operator = operators.get(trip.operator_id)!;
      return emptyResult([
        {
          id: trip.id,
          trip_number: trip.trip_number,
          operational_date: trip.operational_date,
          status: trip.status,
          start_source: trip.start_source,
          planned_departure_at: trip.planned_departure_at,
          planned_return_at: trip.planned_return_at,
          started_at: trip.started_at,
          closed_at: trip.closed_at,
          cancelled_at: trip.cancelled_at,
          unit_id: unit.id,
          unit_code: unit.code,
          unit_plate: unit.plate,
          unit_is_active: unit.is_active,
          operator_id: operator.id,
          operator_full_name: operator.full_name,
          operator_phone: operator.phone,
          operator_is_active: operator.is_active,
        },
      ]);
    }
    if (normalized.startsWith('SELECT ta.assistant_id, a.full_name, ta.position')) {
      const tripId = String(params[0]);
      return emptyResult(
        tripAssistants
          .filter((row) => row.trip_id === tripId)
          .sort((left, right) => left.position - right.position)
          .map((row) => ({
            assistant_id: row.assistant_id,
            full_name: assistants.get(row.assistant_id)?.full_name ?? '',
            position: row.position,
            is_active: assistants.get(row.assistant_id)?.is_active ?? true,
          })),
      );
    }
    if (normalized.startsWith('INSERT INTO operational_incidents')) {
      incidents.push({
        incident_type: 'osrm_unavailable',
        severity: 'high',
        detail: JSON.parse(String(params[0])) as Record<string, unknown>,
      });
      return emptyResult([{ id: crypto.randomUUID() }]);
    }

    if (normalized.startsWith('SELECT id, sequence, stop_type, delivery_point_id, fuel_station_id, warehouse_id')) {
      const tripId = String(params[0]);
      return emptyResult(
        [...tripStops.values()]
          .filter((stop) => stop.trip_id === tripId)
          .sort((a, b) => a.sequence - b.sequence)
          .map((stop) => ({ ...stop })),
      );
    }
    if (normalized.startsWith('SELECT tso.trip_stop_id, o.id, o.erp_folio')) {
      const stopIds = new Set(params[0] as string[]);
      const rows = [];
      for (const link of tripStopOrders) {
        if (!stopIds.has(link.trip_stop_id)) continue;
        const order = orders.get(link.order_id);
        if (!order) continue;
        rows.push({
          trip_stop_id: link.trip_stop_id,
          id: order.id,
          erp_folio: order.erp_folio,
          customer_id: order.customer_id,
          customer_name_snapshot: order.customer_name_snapshot,
          delivery_address_snapshot: order.delivery_address_snapshot,
          delivery_lat: order.delivery_lat,
          delivery_lng: order.delivery_lng,
          contact_phone: order.contact_phone,
          delivery_window_text: order.delivery_window_text,
          joint_delivery_group_id: order.joint_delivery_group_id,
          probable_delivery_date: order.probable_delivery_date,
          status: order.status,
          shipment_id: order.shipment_id,
        });
      }
      return emptyResult(rows);
    }
    if (normalized.startsWith('SELECT order_mode, osrm_service, geometry, legs')) {
      const tripId = String(params[0]);
      const forTrip = plannedRoutes.filter((candidate) => candidate.trip_id === tripId);
      const route =
        forTrip.find((candidate) => candidate.is_current) ??
        forTrip.sort((a, b) => b.version - a.version)[0];
      if (!route) return emptyResult();
      return emptyResult([
        {
          order_mode: route.order_mode,
          osrm_service: route.osrm_service,
          geometry: route.geometry,
          legs: route.legs,
          total_duration_seconds: route.total_duration_seconds,
          total_distance_meters: route.total_distance_meters,
          service_seconds: route.service_seconds,
          computed_at: route.computed_at,
        },
      ]);
    }
    if (
      normalized.startsWith(
        "SELECT id, entity_type, entity_id, event_type, payload, author_id, created_at FROM dispatch_events WHERE entity_type = 'trip'",
      )
    ) {
      const tripId = String(params[0]);
      return emptyResult(
        dispatchEvents
          .filter((event) => event.entity_id === tripId)
          .sort((a, b) => a.created_at.getTime() - b.created_at.getTime()),
      );
    }

    /* ------------------- telemetría: aviso de arranque ------------------- */
    // `startTripAndWarn` lee la hora real del arranque, comprueba si hubo un
    // punto válido en la ventana y abre `arranque_sin_telemetria` (INV-3).
    if (normalized.startsWith('SELECT started_at FROM trips WHERE id = $1')) {
      const trip = trips.get(String(params[0]));
      return emptyResult(trip ? [{ started_at: trip.started_at }] : []);
    }
    if (normalized.startsWith('SELECT 1 FROM telemetry_points')) {
      const [unitId, startedAt, windowMinutes] = params as [string, Date, number];
      const from = new Date(startedAt).getTime() - Number(windowMinutes) * 60_000;
      const to = new Date(startedAt).getTime();
      const match = telemetryPoints.some(
        (point) =>
          point.unit_id === String(unitId) &&
          point.valid &&
          point.origin_time.getTime() >= from &&
          point.origin_time.getTime() <= to,
      );
      return emptyResult(match ? [{ '?column?': 1 }] : []);
    }
    if (normalized.startsWith('UPDATE telemetry_stream_seq')) {
      return emptyResult([{ last_seq: 1 }]);
    }

    if (normalized.startsWith('SELECT origin_time FROM geofence_events')) {
      return emptyResult();
    }

    /* ---------------- veredicto del viaje (E05-S5) ---------------- */
    // La anulación escribe `excluido` y el cierre calcula el juicio: el doble
    // guarda la fila para que la relectura dentro de la misma transacción la vea.
    if (normalized.startsWith('SELECT id, unit_id, status, started_at, closed_at FROM trips')) {
      const trip = trips.get(String(params[0]));
      return emptyResult(
        trip
          ? [
              {
                id: trip.id,
                unit_id: trip.unit_id,
                status: trip.status,
                started_at: trip.started_at,
                closed_at: trip.closed_at,
              },
            ]
          : [],
      );
    }
    if (normalized.startsWith('SELECT verdict, coverage_ratio, threshold, rule_version, frozen_at')) {
      const row = verdicts.get(String(params[0]));
      return emptyResult(row ? [{ ...row }] : []);
    }
    if (
      normalized.startsWith(
        'SELECT telemetry_corridor_width_m, telemetry_stop_radius_m, to_char(corralon_expected_arrival',
      )
    ) {
      return emptyResult([
        {
          telemetry_corridor_width_m: 500,
          telemetry_stop_radius_m: 150,
          corralon_expected_arrival: '20:00',
          corralon_tolerance_minutes: 90,
          verdict_min_coverage: 0.8,
          verdict_reconciliation_hours: 72,
        },
      ]);
    }
    if (normalized.startsWith('INSERT INTO trip_verdicts')) {
      const isExclusion = normalized.includes('excluded_by, exclusion_reason');
      const row = isExclusion
        ? {
            verdict: 'excluido',
            coverage_ratio: null,
            threshold: Number(params[1]),
            rule_version: Number(params[2]),
            frozen_at: new Date(String(params[4])),
          }
        : {
            verdict: String(params[1]),
            coverage_ratio: params[2] === null ? null : Number(params[2]),
            threshold: Number(params[3]),
            rule_version: Number(params[4]),
            frozen_at: null,
          };
      verdicts.set(String(params[0]), row);
      return emptyResult([{ ...row }]);
    }
    if (normalized.startsWith('SELECT id FROM alerts WHERE status = \'activa\'')) {
      const dedupeKey = String(params[0]);
      const active = alerts.find(
        (row) => row.dedupe_key === dedupeKey && row.status === 'activa',
      );
      return emptyResult(active ? [{ id: active.id }] : []);
    }
    if (normalized.startsWith('INSERT INTO alerts')) {
      if (alertError) {
        const error = alertError;
        alertError = null;
        throw error;
      }
      const row = {
        id: crypto.randomUUID(),
        type: String(params[0]),
        status: 'activa' as const,
        unit_id: String(params[1]),
        trip_id: params[2] === null ? null : String(params[2]),
        origin_time: new Date(String(params[4])),
        dedupe_key: String(params[5]),
        detail: JSON.parse(String(params[6])) as Record<string, unknown>,
        seq: Number(params[7]),
      };
      alerts.push(row);
      return emptyResult([{ id: row.id }]);
    }

    throw new Error(`Unhandled query in trips fake pool: ${normalized}`);
  };

  const pool = {
    users,
    sessions,
    orders,
    shipments,
    reservations,
    units,
    operators,
    assistants,
    fuelStations,
    warehouses,
    trips,
    tripAssistants,
    tripStops,
    tripStopOrders,
    plannedRoutes,
    auditEvents,
    dispatchEvents,
    incidents,
    notices,
    alerts,
    telemetryPoints,
    verdicts,
    deliveryEvents,
    setCompany(patch: Partial<typeof company>) {
      company = { ...company, ...patch };
    },
    /** Hace que el próximo `COMMIT` reviente como el índice de secuencias. */
    failCommitWith(error: unknown) {
      commitError = error;
    },
    /** Hace que el próximo `INSERT INTO alerts` reviente: aviso fallido. */
    failNextAlert(error: unknown = new Error('telemetry unavailable')) {
      alertError = error;
    },
    query: (sql: string, params?: unknown[]) => runQuery(sql, params),
    connect: async () => {
      let releasePrev!: () => void;
      const prev = txLock;
      txLock = new Promise<void>((resolve) => {
        releasePrev = resolve;
      });
      await prev;
      // El doble guarda en memoria: para que `ROLLBACK` no deje viajes a medias
      // se captura el estado antes de la transacción y se restaura al revertir.
      let snapshot: ReturnType<typeof snapshotState> | null = null;
      // El índice diferible solo revienta si la transacción escribió algo.
      let wrote = false;
      return {
        query: async (sql: string, params?: unknown[]) => {
          if (sql === 'BEGIN') {
            snapshot = snapshotState();
            return emptyResult();
          }
          if (sql === 'COMMIT') {
            snapshot = null;
            if (commitError && wrote) {
              const error = commitError;
              commitError = null;
              throw error;
            }
            return emptyResult();
          }
          if (sql === 'ROLLBACK') {
            if (snapshot) restoreState(snapshot);
            snapshot = null;
            return emptyResult();
          }
          // El `UPDATE sessions` del plugin de sesión corre en su propia
          // transacción antes de la ruta; el índice diferible de `trip_stops`
          // no lo mira y no debe consumir `failCommitWith`.
          if (
            /^(INSERT|UPDATE|DELETE)/i.test(sql.trim()) &&
            !/^UPDATE sessions\b/i.test(sql.trim())
          ) {
            wrote = true;
          }
          return runQuery(sql, params);
        },
        release: () => {
          releasePrev();
        },
      };
    },
    end: async () => undefined,
  };

  return pool as unknown as Pool & typeof pool;
}

type TripPool = ReturnType<typeof createTripPool>;

const fixed = (value: number) => value.toFixed(6);

let sequence = 0;

async function seedUser(
  pool: TripPool,
  options: { username: string; role: Role; fullName: string },
): Promise<UserRecord> {
  const record: UserRecord = {
    id: crypto.randomUUID(),
    username: options.username,
    full_name: options.fullName,
    password_hash: await hashPassword('DispatchPass123!'),
    role: options.role,
    status: 'active',
    must_change_password: false,
  };
  pool.users.set(record.id, record);
  return record;
}

function seedShipmentWithOrders(
  pool: TripPool,
  options: {
    lat: number;
    lng: number;
    orders: Array<{
      erpFolio: string;
      customerName?: string;
      customerId?: string;
      jointDeliveryGroupId?: string | null;
      status?: string;
    }>;
  },
): { shipment: ShipmentRecord; orderIds: string[] } {
  sequence += 1;
  const shipment: ShipmentRecord = {
    id: crypto.randomUUID(),
    delivery_point_id: null,
    lat: fixed(options.lat),
    lng: fixed(options.lng),
    created_by: [...pool.users.values()][0]!.id,
    created_at: new Date(),
  };
  pool.shipments.set(shipment.id, shipment);

  const orderIds: string[] = [];
  for (const entry of options.orders) {
    const order: OrderRecord = {
      id: crypto.randomUUID(),
      erp_folio: entry.erpFolio,
      probable_delivery_date: TODAY,
      customer_id: entry.customerId ?? crypto.randomUUID(),
      customer_name_snapshot: entry.customerName ?? `Cliente ${entry.erpFolio}`,
      delivery_point_id: crypto.randomUUID(),
      delivery_address_snapshot: `Calle ${entry.erpFolio} 100`,
      delivery_lat: fixed(options.lat),
      delivery_lng: fixed(options.lng),
      contact_phone: '477 123 4567',
      delivery_window_text: '09:00 a 14:00',
      joint_delivery_group_id: entry.jointDeliveryGroupId ?? null,
      status: entry.status ?? 'capturado',
      shipment_id: shipment.id,
      created_at: new Date(Date.now() + sequence * 1000 + orderIds.length),
    };
    pool.orders.set(order.id, order);
    orderIds.push(order.id);
  }
  return { shipment, orderIds };
}

function seedUnit(pool: TripPool, code: string): UnitRecord {
  const unit: UnitRecord = { id: crypto.randomUUID(), code, plate: null, is_active: true };
  pool.units.set(unit.id, unit);
  return unit;
}

function seedOperator(pool: TripPool, fullName: string): OperatorRecord {
  const operator: OperatorRecord = {
    id: crypto.randomUUID(),
    full_name: fullName,
    phone: null,
    is_active: true,
  };
  pool.operators.set(operator.id, operator);
  return operator;
}

function seedAssistant(pool: TripPool, fullName: string, isActive = true): AssistantRecord {
  const assistant: AssistantRecord = {
    id: crypto.randomUUID(),
    full_name: fullName,
    is_active: isActive,
  };
  pool.assistants.set(assistant.id, assistant);
  return assistant;
}

function seedFuelStation(
  pool: TripPool,
  options: { name: string; lat: number; lng: number; isActive?: boolean },
): FuelStationRecord {
  const station: FuelStationRecord = {
    id: crypto.randomUUID(),
    name: options.name,
    lat: fixed(options.lat),
    lng: fixed(options.lng),
    is_active: options.isActive ?? true,
  };
  pool.fuelStations.set(station.id, station);
  return station;
}

function seedWarehouse(
  pool: TripPool,
  options: { name: string; lat: number; lng: number; loadingMinutes?: number; isActive?: boolean },
): WarehouseRecord {
  const warehouse: WarehouseRecord = {
    id: crypto.randomUUID(),
    name: options.name,
    lat: fixed(options.lat),
    lng: fixed(options.lng),
    loading_minutes: options.loadingMinutes ?? 30,
    is_active: options.isActive ?? true,
  };
  pool.warehouses.set(warehouse.id, warehouse);
  return warehouse;
}

async function login(app: Awaited<ReturnType<typeof buildApp>>, username: string): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { username, password: 'DispatchPass123!' },
  });
  expect(res.statusCode).toBe(200);
  const header = res.headers['set-cookie'];
  const list = Array.isArray(header) ? header : header ? [header] : [];
  const raw = list.find((item) => item.startsWith(`${SESSION_COOKIE_NAME}=`));
  if (!raw) throw new Error('gk_session cookie not found');
  return raw.split(';')[0]!.slice(`${SESSION_COOKIE_NAME}=`.length);
}

interface OsrmPlanPayload {
  stops: number;
  order?: number[];
  legsSeconds?: number;
  legsMeters?: number;
}

async function setupApp(options: { internalApiToken?: string } = {}) {
  const pool = createTripPool();
  const supervisor = await seedUser(pool, {
    username: 's.viajes',
    role: 'supervisor',
    fullName: 'Ana Torres',
  });
  await seedUser(pool, { username: 'd.viajes', role: 'dueno', fullName: 'Dueño General' });
  await seedUser(pool, { username: 'v.viajes', role: 'vendedor', fullName: 'Vendedor Uno' });

  const osrmCalls: string[] = [];
  let osrmMode: 'ok' | 'down' | 'coverage' = 'ok';
  let osrmPlan: OsrmPlanPayload = { stops: 0 };

  const app = await buildApp({
    pool,
    cookieSecure: false,
    appTimezone: TZ,
    internalApiToken: options.internalApiToken ?? INTERNAL_TOKEN,
    osrm: {
      baseUrl: 'http://osrm:5000',
      originSnapRadiusM: 500,
      destSnapRadiusM: 2000,
      timeoutMs: 3000,
      fetch: async (input) => {
        const url = String(input);
        osrmCalls.push(url);
        if (osrmMode === 'down') {
          return new Response('down', { status: 500 });
        }
        if (osrmMode === 'coverage') {
          return new Response(JSON.stringify({ code: 'NoRoute' }), { status: 400 });
        }

        const stopCount = osrmPlan.stops;
        const legs = stopCount + 1;
        const seconds = osrmPlan.legsSeconds ?? 600;
        const meters = osrmPlan.legsMeters ?? 10_000;
        const geometry = {
          type: 'LineString',
          coordinates: [
            [-101.62184, 21.10421],
            [-101.65, 21.11],
            [-101.7, 21.12],
          ],
        };
        if (url.includes('/trip/v1/driving/')) {
          const order =
            osrmPlan.order ?? Array.from({ length: stopCount }, (_, index) => index + 1);
          // Índice 0 es el centro; las paradas toman 1..N según su posición.
          const waypoints = [{ waypoint_index: 0 }];
          for (let index = 0; index < stopCount; index += 1) {
            waypoints.push({ waypoint_index: order[index]! });
          }
          return new Response(
            JSON.stringify({
              code: 'Ok',
              trips: [
                {
                  duration: seconds * legs,
                  distance: meters * legs,
                  geometry,
                  legs: Array.from({ length: legs }, () => ({
                    duration: seconds,
                    distance: meters,
                  })),
                },
              ],
              waypoints,
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            code: 'Ok',
            routes: [
              {
                duration: seconds * legs,
                distance: meters * legs,
                geometry,
                legs: Array.from({ length: legs }, () => ({
                  duration: seconds,
                  distance: meters,
                })),
              },
            ],
            waypoints: Array.from({ length: legs + 1 }, () => ({ distance: 5 })),
          }),
          { status: 200 },
        );
      },
    },
  });

  return {
    app,
    pool,
    supervisor,
    osrmCalls,
    supervisorCookie: await login(app, 's.viajes'),
    duenoCookie: await login(app, 'd.viajes'),
    vendorCookie: await login(app, 'v.viajes'),
    setOsrmMode(mode: 'ok' | 'down' | 'coverage') {
      osrmMode = mode;
    },
    setOsrmPlan(plan: OsrmPlanPayload) {
      osrmPlan = plan;
    },
  };
}

type Ctx = Awaited<ReturnType<typeof setupApp>>;

const draftId = () => crypto.randomUUID();

function entregaStop(clientId: string, shipmentId: string) {
  return { clientId, stopType: 'entrega', shipmentIds: [shipmentId] };
}

const mealStop = (clientId: string) => ({ clientId, stopType: 'comida' });

const fuelStop = (clientId: string, fuelStationId: string) => ({
  clientId,
  stopType: 'gasolinera',
  fuelStationId,
});

const warehouseStop = (clientId: string, warehouseId?: string) => ({
  clientId,
  stopType: 'almacen',
  ...(warehouseId ? { warehouseId } : {}),
});

async function post(
  ctx: Ctx,
  url: string,
  cookie: string,
  payload: unknown,
): Promise<{ statusCode: number; body: Record<string, unknown> }> {
  const res = await ctx.app.inject({
    method: 'POST',
    url,
    cookies: { [SESSION_COOKIE_NAME]: cookie },
    payload: payload as Record<string, unknown>,
  });
  return { statusCode: res.statusCode, body: res.json() };
}

async function reserveDraft(ctx: Ctx, draft: string, shipmentIds: string[]): Promise<void> {
  const res = await post(
    ctx,
    `/api/v1/dispatch/drafts/${draft}/reservations`,
    ctx.supervisorCookie,
    { shipmentIds },
  );
  expect(res.statusCode).toBe(200);
}

async function getCrewAvailability(
  ctx: Ctx,
  query: { unitId?: string; operatorId?: string },
  cookie?: string,
) {
  const search = new URLSearchParams();
  if (query.unitId) search.set('unitId', query.unitId);
  if (query.operatorId) search.set('operatorId', query.operatorId);
  const qs = search.toString();
  return ctx.app.inject({
    method: 'GET',
    url: `/api/v1/dispatch/crew-availability${qs ? `?${qs}` : ''}`,
    cookies: { [SESSION_COOKIE_NAME]: cookie ?? ctx.supervisorCookie },
  });
}

async function patch(
  ctx: Ctx,
  url: string,
  cookie: string,
  payload: unknown,
): Promise<{ statusCode: number; body: Record<string, unknown> }> {
  const res = await ctx.app.inject({
    method: 'PATCH',
    url,
    cookies: { [SESSION_COOKIE_NAME]: cookie },
    payload: payload as Record<string, unknown>,
  });
  return { statusCode: res.statusCode, body: res.json() };
}

async function getJson(
  ctx: Ctx,
  url: string,
  options: { cookie?: string; token?: string } = {},
): Promise<{ statusCode: number; body: Record<string, unknown> }> {
  const res = await ctx.app.inject({
    method: 'GET',
    url,
    ...(options.cookie
      ? { cookies: { [SESSION_COOKIE_NAME]: options.cookie } }
      : {}),
    ...(options.token ? { headers: { 'x-internal-token': options.token } } : {}),
  });
  return { statusCode: res.statusCode, body: res.json() };
}

async function postInternal<T extends Record<string, unknown>>(
  ctx: Ctx,
  url: string,
  payload: unknown,
  token?: string,
): Promise<{ statusCode: number; body: T }> {
  const res = await ctx.app.inject({
    method: 'POST',
    url,
    ...(token ? { headers: { 'x-internal-token': token } } : {}),
    payload: payload as Record<string, unknown>,
  });
  return { statusCode: res.statusCode, body: res.json() as T };
}

/** Aviso `pending` del mostrador sobre un pedido ya asignado (E01 → E02). */
function seedCancellationNotice(
  pool: TripPool,
  order: { id: string; erp_folio: string; customer_name_snapshot: string },
  createdBy: string,
): NoticeRecord {
  const notice: NoticeRecord = {
    id: crypto.randomUUID(),
    order_id: order.id,
    notice_type: 'cancellation_requested',
    status: 'pending',
    erp_folio_snapshot: order.erp_folio,
    customer_name_snapshot: order.customer_name_snapshot,
    reason: 'El cliente canceló la compra',
    created_by: createdBy,
    created_at: new Date(),
    resolved_by: null,
    resolved_at: null,
  };
  pool.notices.push(notice);
  return notice;
}


describe('E02-S2 armado de viaje con ruta y tiempos', () => {
  it('planea desde un pivote con orden propuesto y compone tramos, servicio y horas', async () => {
    const ctx = await setupApp();
    try {
      const a = seedShipmentWithOrders(ctx.pool, {
        lat: 21.1,
        lng: -101.6,
        orders: [{ erpFolio: 'F-1001', customerName: 'Materiales Pérez' }],
      });
      const b = seedShipmentWithOrders(ctx.pool, {
        lat: 21.2,
        lng: -101.7,
        orders: [{ erpFolio: 'F-1002', customerName: 'Ferretería El Roble' }],
      });
      const c = seedShipmentWithOrders(ctx.pool, {
        lat: 21.3,
        lng: -101.8,
        orders: [{ erpFolio: 'F-1003', customerName: 'Juan Méndez' }],
      });

      ctx.setOsrmPlan({ stops: 3, order: [2, 3, 1], legsSeconds: 600, legsMeters: 10_000 });
      const stops = [
        entregaStop('s-a', a.shipment.id),
        entregaStop('s-b', b.shipment.id),
        entregaStop('s-c', c.shipment.id),
      ];
      const departureAt = new Date('2026-12-10T14:00:00.000Z').toISOString();

      const res = await post(
        ctx,
        `/api/v1/dispatch/drafts/${draftId()}/plan`,
        ctx.supervisorCookie,
        { departureAt, orderMode: 'propuesto', pivotShipmentId: b.shipment.id, stops },
      );

      expect(res.statusCode).toBe(200);
      const plan = res.body as unknown as import('@geokontrol/core').TripPlan;
      // El pivote entra en la secuencia y no se fija en la primera posición.
      expect(plan.stops.map((stop) => stop.clientId)).toEqual(['s-c', 's-a', 's-b']);
      expect(plan.stops.map((stop) => stop.sequence)).toEqual([1, 2, 3]);

      // Los tramos usan los mismos identificadores que expone el detalle guardado.
      expect(plan.route.legs.map((leg) => leg.fromStopClientId)).toEqual([
        'center',
        'stop-1',
        'stop-2',
        'stop-3',
      ]);

      // Cuatro tramos (salida, dos enlaces y regreso) más 15 min de servicio por
      // parada: 4 * 600 s + 3 * 900 s.
      expect(plan.route.legs).toHaveLength(4);
      expect(plan.route.legs[0]!.fromStopClientId).toBe('center');
      expect(plan.route.legs[3]!.toStopClientId).toBe('center');
      expect(plan.route.serviceSeconds).toBe(2700);
      expect(plan.route.totalDurationSeconds).toBe(4 * 600 + 2700);
      expect(plan.totals).toMatchObject({ stops: 3, deliveries: 3, customers: 3 });
      expect(plan.totals.durationSeconds).toBe(plan.route.totalDurationSeconds);
      expect(plan.route.orderMode).toBe('propuesto');
      expect(plan.route.osrmService).toBe('trip');
      expect(plan.route.geometry).toHaveLength(3);

      // ETA acumulada desde la salida y regreso al centro al final.
      const departure = new Date(departureAt).getTime();
      expect(new Date(plan.stops[0]!.etaAt).getTime()).toBe(departure + 600_000);
      expect(new Date(plan.stops[1]!.etaAt).getTime()).toBe(
        departure + 600_000 + 900_000 + 600_000,
      );
      expect(new Date(plan.returnAt!).getTime()).toBe(departure + 5100_000);

      // OSRM recibió /trip con regreso automático y un radio por coordenada.
      const call = ctx.osrmCalls.at(-1)!;
      expect(call).toContain('/trip/v1/driving/');
      expect(call).toContain('roundtrip=true&source=first');
      expect(call.match(/radiuses=[^&]*/)![0].split(';')).toHaveLength(4);
    } finally {
      await ctx.app.close();
    }
  });

  it('conserva la secuencia manual y no la re-optimiza al agregar otra parada', async () => {
    const ctx = await setupApp();
    try {
      const a = seedShipmentWithOrders(ctx.pool, {
        lat: 21.1,
        lng: -101.6,
        orders: [{ erpFolio: 'F-2001' }],
      });
      const b = seedShipmentWithOrders(ctx.pool, {
        lat: 21.2,
        lng: -101.7,
        orders: [{ erpFolio: 'F-2002' }],
      });
      const c = seedShipmentWithOrders(ctx.pool, {
        lat: 21.3,
        lng: -101.8,
        orders: [{ erpFolio: 'F-2003' }],
      });
      ctx.setOsrmPlan({ stops: 2 });

      const first = await post(
        ctx,
        `/api/v1/dispatch/drafts/${draftId()}/plan`,
        ctx.supervisorCookie,
        {
          departureAt: new Date().toISOString(),
          orderMode: 'manual',
          stops: [entregaStop('s-b', b.shipment.id), entregaStop('s-a', a.shipment.id)],
        },
      );
      expect(first.statusCode).toBe(200);
      const firstPlan = first.body as unknown as import('@geokontrol/core').TripPlan;
      expect(firstPlan.stops.map((stop) => stop.clientId)).toEqual(['s-b', 's-a']);
      expect(firstPlan.route.osrmService).toBe('route');
      expect(ctx.osrmCalls.at(-1)).toContain('/route/v1/driving/');

      ctx.setOsrmPlan({ stops: 3 });
      const second = await post(
        ctx,
        `/api/v1/dispatch/drafts/${draftId()}/plan`,
        ctx.supervisorCookie,
        {
          departureAt: new Date().toISOString(),
          orderMode: 'manual',
          stops: [
            entregaStop('s-b', b.shipment.id),
            entregaStop('s-a', a.shipment.id),
            entregaStop('s-c', c.shipment.id),
          ],
        },
      );
      expect(second.statusCode).toBe(200);
      const secondPlan = second.body as unknown as import('@geokontrol/core').TripPlan;
      // El alta nueva entra al final: el orden manual se conserva.
      expect(secondPlan.stops.map((stop) => stop.clientId)).toEqual(['s-b', 's-a', 's-c']);
    } finally {
      await ctx.app.close();
    }
  });

  it('reserva con conflicto parcial, rechaza reservas ajenas y libera al salir', async () => {
    const ctx = await setupApp();
    try {
      const mine = seedShipmentWithOrders(ctx.pool, {
        lat: 21.1,
        lng: -101.6,
        orders: [{ erpFolio: 'F-3001' }],
      });
      const taken = seedShipmentWithOrders(ctx.pool, {
        lat: 21.2,
        lng: -101.7,
        orders: [{ erpFolio: 'F-3002' }],
      });
      const dueno = [...ctx.pool.users.values()].find((user) => user.username === 'd.viajes')!;
      ctx.pool.reservations.set(crypto.randomUUID(), {
        id: crypto.randomUUID(),
        shipment_id: taken.shipment.id,
        draft_id: draftId(),
        supervisor_id: dueno.id,
        expires_at: new Date(Date.now() + 600_000),
        last_action_at: new Date(),
        released_at: null,
        created_at: new Date(),
      });

      const draft = draftId();
      const res = await post(
        ctx,
        `/api/v1/dispatch/drafts/${draft}/reservations`,
        ctx.supervisorCookie,
        { shipmentIds: [mine.shipment.id, taken.shipment.id] },
      );
      expect(res.statusCode).toBe(200);
      const body = res.body as unknown as {
        reservations: Array<{ supervisorName: string; mine: boolean; expiresAt: string }>;
        conflicts: Array<{ shipmentId: string; supervisorName: string; reservedAt: string }>;
      };
      expect(body.reservations).toHaveLength(1);
      expect(body.reservations[0]!.mine).toBe(true);
      expect(body.conflicts).toHaveLength(1);
      expect(body.conflicts[0]!.shipmentId).toBe(taken.shipment.id);
      expect(body.conflicts[0]!.supervisorName).toBe('Dueño General');

      // Guardar incluyendo el envío ajeno se rechaza con el dueño de la reserva.
      const unit = seedUnit(ctx.pool, '07');
      const operator = seedOperator(ctx.pool, 'Luis Ramírez');
      ctx.setOsrmPlan({ stops: 2 });
      const save = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, {
        draftId: draft,
        departureAt: new Date().toISOString(),
        orderMode: 'manual',
        unitId: unit.id,
        operatorId: operator.id,
        stops: [
          entregaStop('s-1', mine.shipment.id),
          entregaStop('s-2', taken.shipment.id),
        ],
      });
      expect(save.statusCode).toBe(409);
      expect(save.body.code).toBe('SHIPMENT_RESERVED');
      expect(JSON.stringify(save.body.fields)).toContain('Dueño General');
      expect(ctx.pool.trips.size).toBe(0);

      // El armado completo se libera y deja de estar reservado.
      const release = await ctx.app.inject({
        method: 'DELETE',
        url: `/api/v1/dispatch/drafts/${draft}/reservations`,
        cookies: { [SESSION_COOKIE_NAME]: ctx.supervisorCookie },
      });
      expect(release.statusCode).toBe(204);
      expect(
        [...ctx.pool.reservations.values()].filter(
          (reservation) =>
            reservation.shipment_id === mine.shipment.id && reservation.released_at === null,
        ),
      ).toHaveLength(0);
    } finally {
      await ctx.app.close();
    }
  });

  it('renueva el plazo de la reserva sin tocar envíos, pedidos ni reservas', async () => {
    const ctx = await setupApp();
    try {
      const shipment = seedShipmentWithOrders(ctx.pool, {
        lat: 21.1,
        lng: -101.6,
        orders: [{ erpFolio: 'F-3101' }],
      });
      const draft = draftId();
      const first = await post(
        ctx,
        `/api/v1/dispatch/drafts/${draft}/reservations`,
        ctx.supervisorCookie,
        { shipmentIds: [shipment.shipment.id] },
      );
      expect(first.statusCode).toBe(200);

      // El arriendo se acorta a un minuto: una acción real del armado debe
      // renovarlo sin crear una segunda reserva (AD-24, E02-REQ-32).
      const live = [...ctx.pool.reservations.values()].filter(
        (reservation) => reservation.released_at === null,
      );
      expect(live).toHaveLength(1);
      live[0]!.expires_at = new Date(Date.now() + 60_000);
      live[0]!.last_action_at = new Date(Date.now() - 19 * 60_000);

      const renewed = await post(
        ctx,
        `/api/v1/dispatch/drafts/${draft}/reservations`,
        ctx.supervisorCookie,
        { shipmentIds: [shipment.shipment.id] },
      );
      expect(renewed.statusCode).toBe(200);
      const body = renewed.body as unknown as {
        reservations: Array<{ mine: boolean; expiresAt: string }>;
        conflicts: unknown[];
      };
      expect(body.conflicts).toHaveLength(0);
      expect(body.reservations).toHaveLength(1);
      expect(body.reservations[0]!.mine).toBe(true);
      expect(new Date(body.reservations[0]!.expiresAt).getTime()).toBeGreaterThan(
        Date.now() + 5 * 60_000,
      );

      // Nada más cambió: un solo arriendo vivo y los pedidos siguen capturados.
      expect(
        [...ctx.pool.reservations.values()].filter(
          (reservation) => reservation.released_at === null,
        ),
      ).toHaveLength(1);
      expect(
        [...ctx.pool.orders.values()].every((order) => order.status === 'capturado'),
      ).toBe(true);
      expect(ctx.pool.trips.size).toBe(0);
    } finally {
      await ctx.app.close();
    }
  });

  it('guarda el viaje con unidad y operador, audita la asignación y lo deja consultable', async () => {
    const ctx = await setupApp();
    try {
      const first = seedShipmentWithOrders(ctx.pool, {
        lat: 21.1,
        lng: -101.6,
        orders: [
          { erpFolio: 'F-4001', customerName: 'Materiales Pérez' },
          {
            erpFolio: 'F-4002',
            customerName: 'Constructora Vega',
            jointDeliveryGroupId: crypto.randomUUID(),
          },
        ],
      });
      const second = seedShipmentWithOrders(ctx.pool, {
        lat: 21.2,
        lng: -101.7,
        orders: [{ erpFolio: 'F-4003' }],
      });
      const unit = seedUnit(ctx.pool, '07');
      const operator = seedOperator(ctx.pool, 'Luis Ramírez');
      ctx.setOsrmPlan({ stops: 3 });
      const draft = draftId();

      const third = seedShipmentWithOrders(ctx.pool, {
        lat: 21.3,
        lng: -101.8,
        orders: [{ erpFolio: 'F-4004' }],
      });
      const departureAt = new Date('2026-12-10T13:00:00.000Z').toISOString();
      // La fecha operativa sale de la salida planeada, no del reloj de la corrida.
      const expectedOperationalDate = getTodayInTimezone(TZ, new Date(departureAt));
      const stops = [
        entregaStop('s-1', first.shipment.id),
        entregaStop('s-2', second.shipment.id),
        entregaStop('s-3', third.shipment.id),
      ];

      const reserve = await post(
        ctx,
        `/api/v1/dispatch/drafts/${draft}/reservations`,
        ctx.supervisorCookie,
        { shipmentIds: [first.shipment.id, second.shipment.id, third.shipment.id] },
      );
      expect(reserve.statusCode).toBe(200);

      // Sin operador no hay guardado.
      const incomplete = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, {
        draftId: draft,
        departureAt,
        orderMode: 'manual',
        unitId: unit.id,
        stops,
      });
      expect(incomplete.statusCode).toBe(400);
      expect(incomplete.body.code).toBe('TRIP_CREW_INCOMPLETE');
      expect(ctx.pool.trips.size).toBe(0);

      const saved = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, {
        draftId: draft,
        departureAt,
        orderMode: 'manual',
        unitId: unit.id,
        operatorId: operator.id,
        stops,
      });
      expect(saved.statusCode).toBe(201);
      const detail = saved.body as unknown as import('@geokontrol/core').TripDetail;
      expect(detail.trip.tripNumber).toBe(1);
      expect(detail.trip.operationalDate).toBe(expectedOperationalDate);
      expect(detail.trip.status).toBe('asignado');
      expect(detail.trip.unit.code).toBe('07');
      expect(detail.trip.operator.fullName).toBe('Luis Ramírez');
      expect(detail.stops.map((stop) => stop.sequence)).toEqual([1, 2, 3]);
      expect(detail.stops[0]!.orders.map((order) => order.erpFolio).sort()).toEqual([
        'F-4001',
        'F-4002',
      ]);
      expect(detail.stops[0]!.serviceMinutes).toBe(15);
      expect(detail.stops[0]!.etaAt).not.toBeNull();
      expect(detail.plannedRoute.totalDurationSeconds).toBeGreaterThan(0);
      expect(detail.plannedRoute.legs).toHaveLength(4);
      expect(detail.plannedRoute.legs.map((leg) => leg.fromStopClientId)).toEqual([
        'center',
        'stop-1',
        'stop-2',
        'stop-3',
      ]);
      expect(detail.departureCenter.lat).toBeCloseTo(21.10421, 5);
      expect(detail.auditEvents.map((event) => event.eventType)).toEqual(['trip_created']);

      // Los pedidos pasaron a asignado con su evento auditado.
      const assignedOrderIds = [
        ...ctx.pool.orders.values(),
      ]
        .filter((order) => order.status === 'asignado')
        .map((order) => order.id)
        .sort();
      expect(assignedOrderIds).toEqual(
        [first.orderIds, second.orderIds, third.orderIds].flat().sort(),
      );
      expect(ctx.pool.auditEvents).toHaveLength(4);
      expect(ctx.pool.auditEvents.every((event) => event.event_type === 'assigned')).toBe(true);
      expect(ctx.pool.auditEvents[0]!.payload).toMatchObject({ tripNumber: 1, unitCode: '07' });

      // Las reservas del armado quedaron liberadas.
      expect(
        [...ctx.pool.reservations.values()].filter(
          (reservation) => reservation.released_at === null,
        ),
      ).toHaveLength(0);

      // El viaje es consultable por supervisor y por dueño.
      const read = await ctx.app.inject({
        method: 'GET',
        url: `/api/v1/dispatch/trips/${detail.trip.id}`,
        cookies: { [SESSION_COOKIE_NAME]: ctx.duenoCookie },
      });
      expect(read.statusCode).toBe(200);
      expect(read.json().stops).toHaveLength(3);

      const missing = await ctx.app.inject({
        method: 'GET',
        url: `/api/v1/dispatch/trips/${crypto.randomUUID()}`,
        cookies: { [SESSION_COOKIE_NAME]: ctx.supervisorCookie },
      });
      expect(missing.statusCode).toBe(404);
      expect(missing.json().code).toBe('TRIP_NOT_FOUND');

      const writeDenied = await post(ctx, '/api/v1/dispatch/trips', ctx.duenoCookie, {
        draftId: draftId(),
        departureAt,
        orderMode: 'manual',
        unitId: unit.id,
        operatorId: operator.id,
        stops: [entregaStop('s-1', first.shipment.id)],
      });
      expect(writeDenied.statusCode).toBe(403);
    } finally {
      await ctx.app.close();
    }
  });

  it('rechaza el doble guardado del mismo armado y conserva una sola ruta v1', async () => {
    const ctx = await setupApp();
    try {
      const shipment = seedShipmentWithOrders(ctx.pool, {
        lat: 21.1,
        lng: -101.6,
        orders: [{ erpFolio: 'F-5001' }],
      });
      const unit = seedUnit(ctx.pool, '08');
      const operator = seedOperator(ctx.pool, 'Marta Ruiz');
      ctx.setOsrmPlan({ stops: 1 });
      const draft = draftId();
      await post(ctx, `/api/v1/dispatch/drafts/${draft}/reservations`, ctx.supervisorCookie, {
        shipmentIds: [shipment.shipment.id],
      });

      const payload = {
        draftId: draft,
        departureAt: new Date().toISOString(),
        orderMode: 'manual',
        unitId: unit.id,
        operatorId: operator.id,
        stops: [entregaStop('s-1', shipment.shipment.id)],
      };

      const first = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, payload);
      expect(first.statusCode).toBe(201);
      const second = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, payload);
      expect(second.statusCode).toBe(409);
      expect(second.body.code).toBe('DRAFT_EXPIRED');

      expect(ctx.pool.trips.size).toBe(1);
      expect(ctx.pool.plannedRoutes).toHaveLength(1);
      expect(ctx.pool.plannedRoutes[0]!.version).toBe(1);
      expect(ctx.pool.plannedRoutes[0]!.is_current).toBe(true);
      expect(
        [...ctx.pool.reservations.values()].filter(
          (reservation) => reservation.released_at === null,
        ),
      ).toHaveLength(0);
    } finally {
      await ctx.app.close();
    }
  });

  it('rechaza con SHIPMENT_CHANGED el pedido cancelado durante el armado', async () => {
    const ctx = await setupApp();
    try {
      const shipment = seedShipmentWithOrders(ctx.pool, {
        lat: 21.1,
        lng: -101.6,
        orders: [{ erpFolio: 'F-6001' }],
      });
      const unit = seedUnit(ctx.pool, '09');
      const operator = seedOperator(ctx.pool, 'Operador Nueve');
      ctx.setOsrmPlan({ stops: 1 });
      const draft = draftId();
      await post(ctx, `/api/v1/dispatch/drafts/${draft}/reservations`, ctx.supervisorCookie, {
        shipmentIds: [shipment.shipment.id],
      });

      // El mostrador cancela el pedido mientras el armado sigue abierto.
      for (const order of ctx.pool.orders.values()) {
        if (shipment.orderIds.includes(order.id)) order.status = 'cancelado';
      }

      const save = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, {
        draftId: draft,
        departureAt: new Date().toISOString(),
        orderMode: 'manual',
        unitId: unit.id,
        operatorId: operator.id,
        stops: [entregaStop('s-1', shipment.shipment.id)],
      });
      expect(save.statusCode).toBe(409);
      expect(save.body.code).toBe('SHIPMENT_CHANGED');
      expect(ctx.pool.trips.size).toBe(0);
      expect(ctx.pool.tripStops.size).toBe(0);
      expect(ctx.pool.tripStopOrders).toHaveLength(0);
    } finally {
      await ctx.app.close();
    }
  });

  it('rechaza el guardado con OSRM caído o fuera de cobertura sin estimar a mano', async () => {
    const ctx = await setupApp();
    try {
      const shipment = seedShipmentWithOrders(ctx.pool, {
        lat: 21.1,
        lng: -101.6,
        orders: [{ erpFolio: 'F-7001' }],
      });
      const unit = seedUnit(ctx.pool, '10');
      const operator = seedOperator(ctx.pool, 'Operador Diez');
      const draft = draftId();
      await post(ctx, `/api/v1/dispatch/drafts/${draft}/reservations`, ctx.supervisorCookie, {
        shipmentIds: [shipment.shipment.id],
      });
      ctx.setOsrmPlan({ stops: 1 });

      const payload = {
        draftId: draft,
        departureAt: new Date().toISOString(),
        orderMode: 'manual',
        unitId: unit.id,
        operatorId: operator.id,
        stops: [entregaStop('s-1', shipment.shipment.id)],
      };

      ctx.setOsrmMode('down');
      const downPlan = await post(
        ctx,
        `/api/v1/dispatch/drafts/${draft}/plan`,
        ctx.supervisorCookie,
        { departureAt: payload.departureAt, orderMode: 'manual', stops: payload.stops },
      );
      expect(downPlan.statusCode).toBe(409);
      expect(downPlan.body.code).toBe('ROUTE_UNAVAILABLE');
      const downSave = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, payload);
      expect(downSave.statusCode).toBe(409);
      expect(downSave.body.code).toBe('ROUTE_UNAVAILABLE');
      expect(ctx.pool.trips.size).toBe(0);

      // La falla deja rastro operativo: plan y guardado escriben su incidente.
      expect(ctx.pool.incidents).toHaveLength(2);
      expect(ctx.pool.incidents.every((incident) => incident.incident_type === 'osrm_unavailable')).toBe(
        true,
      );
      expect(ctx.pool.incidents[0]!.detail).toMatchObject({
        httpStatus: 500,
        entity: 'trip_plan',
      });

      ctx.setOsrmMode('coverage');
      const coverage = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, payload);
      expect(coverage.statusCode).toBe(409);
      expect(coverage.body.code).toBe('ROUTE_UNAVAILABLE');
      expect(ctx.pool.trips.size).toBe(0);
      // Fuera de cobertura es la frontera del servicio: no es un incidente.
      expect(ctx.pool.incidents).toHaveLength(2);

      // Las reservas siguen vivas: el armado no se perdió.
      expect(
        [...ctx.pool.reservations.values()].filter(
          (reservation) => reservation.released_at === null,
        ),
      ).toHaveLength(1);
    } finally {
      await ctx.app.close();
    }
  });

  it('rechaza el pivote ausente y exige la gasolinera del catálogo con su identificador', async () => {
    const ctx = await setupApp();
    try {
      const shipment = seedShipmentWithOrders(ctx.pool, {
        lat: 21.1,
        lng: -101.6,
        orders: [{ erpFolio: 'F-8001' }],
      });
      ctx.setOsrmPlan({ stops: 1 });

      // E02-REQ-31: sin `fuelStationId` no se planea nada.
      const noId = await post(
        ctx,
        `/api/v1/dispatch/drafts/${draftId()}/plan`,
        ctx.supervisorCookie,
        {
          departureAt: new Date().toISOString(),
          orderMode: 'manual',
          stops: [{ clientId: 's-gas', stopType: 'gasolinera' }],
        },
      );
      expect(noId.statusCode).toBe(400);
      expect(noId.body.code).toBe('VALIDATION_ERROR');
      expect(noId.body.fields).toHaveProperty('fuelStationId');

      // Inexistente o inactiva: mismo código, nunca se adivina el pin.
      const station = seedFuelStation(ctx.pool, { name: 'Pemex Tula', lat: 21.05, lng: -101.6 });
      const inactive = seedFuelStation(ctx.pool, {
        name: 'Pemex Cerrada',
        lat: 21.06,
        lng: -101.61,
        isActive: false,
      });
      for (const fuelStationId of [crypto.randomUUID(), inactive.id]) {
        const invalid = await post(
          ctx,
          `/api/v1/dispatch/drafts/${draftId()}/plan`,
          ctx.supervisorCookie,
          {
            departureAt: new Date().toISOString(),
            orderMode: 'manual',
            stops: [fuelStop('s-gas', fuelStationId)],
          },
        );
        expect(invalid.statusCode).toBe(400);
        expect(invalid.body.code).toBe('VALIDATION_ERROR');
        expect(invalid.body.fields).toHaveProperty('fuelStationId');
      }

      // E02-REQ-48: el almacén sin identificador responde 409 y no se planea.
      const noWarehouse = await post(
        ctx,
        `/api/v1/dispatch/drafts/${draftId()}/plan`,
        ctx.supervisorCookie,
        {
          departureAt: new Date().toISOString(),
          orderMode: 'manual',
          stops: [warehouseStop('s-wh')],
        },
      );
      expect(noWarehouse.statusCode).toBe(409);
      expect(noWarehouse.body.code).toBe('WAREHOUSE_NOT_CONFIGURED');
      expect(ctx.osrmCalls).toHaveLength(0);

      const warehouse = seedWarehouse(ctx.pool, { name: 'Almacén Norte', lat: 21.07, lng: -101.62 });
      const inactiveWarehouse = seedWarehouse(ctx.pool, {
        name: 'Almacén Baja',
        lat: 21.08,
        lng: -101.63,
        isActive: false,
      });
      for (const warehouseId of [crypto.randomUUID(), inactiveWarehouse.id]) {
        const invalid = await post(
          ctx,
          `/api/v1/dispatch/drafts/${draftId()}/plan`,
          ctx.supervisorCookie,
          {
            departureAt: new Date().toISOString(),
            orderMode: 'manual',
            stops: [warehouseStop('s-wh', warehouseId)],
          },
        );
        expect(invalid.statusCode).toBe(400);
        expect(invalid.body.code).toBe('VALIDATION_ERROR');
        expect(invalid.body.fields).toHaveProperty('warehouseId');
      }

      const missingPivot = await post(
        ctx,
        `/api/v1/dispatch/drafts/${draftId()}/plan`,
        ctx.supervisorCookie,
        {
          departureAt: new Date().toISOString(),
          orderMode: 'propuesto',
          pivotShipmentId: crypto.randomUUID(),
          stops: [entregaStop('s-1', shipment.shipment.id)],
        },
      );
      expect(missingPivot.statusCode).toBe(400);
      expect(missingPivot.body.code).toBe('VALIDATION_ERROR');

      ctx.setOsrmPlan({ stops: 2 });
      const valid = await post(
        ctx,
        `/api/v1/dispatch/drafts/${draftId()}/plan`,
        ctx.supervisorCookie,
        {
          departureAt: new Date().toISOString(),
          orderMode: 'manual',
          stops: [fuelStop('s-gas', station.id), warehouseStop('s-wh', warehouse.id)],
        },
      );
      expect(valid.statusCode).toBe(200);
    } finally {
      await ctx.app.close();
    }
  });

  it('compone la comida sin pin: sesenta minutos, horas corridas y ningún tramo', async () => {
    const ctx = await setupApp();
    try {
      const a = seedShipmentWithOrders(ctx.pool, { lat: 21.1, lng: -101.6, orders: [{ erpFolio: 'F-8101' }] });
      const b = seedShipmentWithOrders(ctx.pool, { lat: 21.2, lng: -101.7, orders: [{ erpFolio: 'F-8102' }] });
      const c = seedShipmentWithOrders(ctx.pool, { lat: 21.3, lng: -101.8, orders: [{ erpFolio: 'F-8103' }] });
      const departureAt = new Date('2026-12-10T14:00:00.000Z').toISOString();
      const departureMs = new Date(departureAt).getTime();
      // OSRM solo recibe las tres paradas con pin: la comida no abre tramo.
      ctx.setOsrmPlan({ stops: 3, legsSeconds: 600, legsMeters: 10_000 });

      const plan = async (stops: unknown[]) => {
        const res = await post(
          ctx,
          `/api/v1/dispatch/drafts/${draftId()}/plan`,
          ctx.supervisorCookie,
          { departureAt, orderMode: 'manual', stops },
        );
        expect(res.statusCode).toBe(200);
        return res.body as unknown as import('@geokontrol/core').TripPlan;
      };

      const withoutMeal = await plan([
        entregaStop('s-a', a.shipment.id),
        entregaStop('s-b', b.shipment.id),
        entregaStop('s-c', c.shipment.id),
      ]);
      expect(withoutMeal.route.legs).toHaveLength(4);
      expect(withoutMeal.route.totalDurationSeconds).toBe(4 * 600 + 3 * 900);

      const withMeal = await plan([
        entregaStop('s-a', a.shipment.id),
        entregaStop('s-b', b.shipment.id),
        mealStop('s-meal'),
        entregaStop('s-c', c.shipment.id),
      ]);

      // La comida se numera como una parada más y no trae pin ni referencia.
      expect(withMeal.stops.map((stop) => stop.sequence)).toEqual([1, 2, 3, 4]);
      expect(withMeal.stops.map((stop) => stop.clientId)).toEqual([
        's-a',
        's-b',
        's-meal',
        's-c',
      ]);
      const meal = withMeal.stops[2]!;
      expect(meal.stopType).toBe('comida');
      expect(meal.lat).toBeNull();
      expect(meal.lng).toBeNull();
      expect(meal.label).toBe('Comida');
      expect(meal.serviceMinutes).toBe(60);

      // Un tramo por arista ruteable, con los identificadores de la secuencia.
      expect(withMeal.route.legs).toHaveLength(4);
      expect(withMeal.route.legs.map((leg) => leg.fromStopClientId)).toEqual([
        'center',
        'stop-1',
        'stop-2',
        'stop-4',
      ]);
      expect(withMeal.route.legs.map((leg) => leg.toStopClientId)).toEqual([
        'stop-1',
        'stop-2',
        'stop-4',
        'center',
      ]);

      // Total +60 min y las horas posteriores corridas una hora.
      expect(withMeal.route.serviceSeconds).toBe(3 * 900 + 3600);
      expect(withMeal.route.totalDurationSeconds).toBe(4 * 600 + 3 * 900 + 3600);
      expect(new Date(withMeal.stops[3]!.etaAt).getTime()).toBe(
        new Date(withoutMeal.stops[2]!.etaAt).getTime() + 3600_000,
      );
      expect(new Date(withMeal.returnAt!).getTime()).toBe(
        new Date(withoutMeal.returnAt!).getTime() + 3600_000,
      );
      expect(new Date(meal.etaAt).getTime()).toBe(departureMs + 3000_000);
      expect(withMeal.totals).toMatchObject({ stops: 4, deliveries: 3 });

      // La comida se conserva en su índice aunque el orden sea propuesto.
      ctx.setOsrmPlan({ stops: 3, order: [3, 2, 1], legsSeconds: 600, legsMeters: 10_000 });
      const proposed = await post(
        ctx,
        `/api/v1/dispatch/drafts/${draftId()}/plan`,
        ctx.supervisorCookie,
        {
          departureAt,
          orderMode: 'propuesto',
          stops: [
            mealStop('s-meal'),
            entregaStop('s-a', a.shipment.id),
            entregaStop('s-b', b.shipment.id),
            entregaStop('s-c', c.shipment.id),
          ],
        },
      );
      expect(proposed.statusCode).toBe(200);
      const proposedPlan = proposed.body as unknown as import('@geokontrol/core').TripPlan;
      // OSRM devolvió el orden inverso de las entregas; la comida no se mueve.
      expect(proposedPlan.stops.map((stop) => stop.clientId)).toEqual([
        's-meal',
        's-c',
        's-b',
        's-a',
      ]);

      // Al mover la comida, su secuencia y las horas posteriores se recalculan.
      const moved = await plan([
        mealStop('s-meal'),
        entregaStop('s-a', a.shipment.id),
        entregaStop('s-b', b.shipment.id),
        entregaStop('s-c', c.shipment.id),
      ]);
      expect(moved.stops[0]!.clientId).toBe('s-meal');
      expect(moved.stops[0]!.sequence).toBe(1);
      expect(new Date(moved.stops[0]!.etaAt).getTime()).toBe(departureMs);
      expect(new Date(moved.stops[1]!.etaAt).getTime()).toBe(departureMs + 3600_000 + 600_000);
      expect(new Date(moved.returnAt!).getTime()).toBe(departureMs + 8700_000);

      // OSRM recibió solo las paradas con pin: centro + tres entregas + centro.
      const call = ctx.osrmCalls.at(-1)!;
      const path = call.split('/driving/')[1]!.split('?')[0]!;
      expect(path.split(';')).toHaveLength(5);
    } finally {
      await ctx.app.close();
    }
  });

  it('guarda gasolinera, comida y almacén con sus referencias y sus minutos congelados', async () => {
    const ctx = await setupApp();
    try {
      const delivery = seedShipmentWithOrders(ctx.pool, {
        lat: 21.1,
        lng: -101.6,
        orders: [{ erpFolio: 'F-8201' }],
      });
      const station = seedFuelStation(ctx.pool, { name: 'Pemex Tula Norte', lat: 21.05, lng: -101.55 });
      const warehouse = seedWarehouse(ctx.pool, {
        name: 'Almacén Norte',
        lat: 21.02,
        lng: -101.5,
        loadingMinutes: 45,
      });
      const unit = seedUnit(ctx.pool, '50');
      const operator = seedOperator(ctx.pool, 'Operador Cincuenta');
      ctx.setOsrmPlan({ stops: 3 });
      const draft = draftId();
      await reserveDraft(ctx, draft, [delivery.shipment.id]);

      const saved = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, {
        draftId: draft,
        departureAt: new Date().toISOString(),
        orderMode: 'manual',
        unitId: unit.id,
        operatorId: operator.id,
        stops: [
          warehouseStop('s-wh', warehouse.id),
          fuelStop('s-gas', station.id),
          entregaStop('s-1', delivery.shipment.id),
          mealStop('s-meal'),
        ],
      });
      expect(saved.statusCode).toBe(201);
      const detail = saved.body as unknown as TripDetail;
      expect(detail.stops.map((stop) => stop.stopType)).toEqual([
        'almacen',
        'gasolinera',
        'entrega',
        'comida',
      ]);
      // El rótulo lo compone el backend desde el catálogo.
      expect(detail.stops[0]!.label).toBe('Almacén · Almacén Norte');
      expect(detail.stops[1]!.label).toBe('Gasolinera · Pemex Tula Norte');
      expect(detail.stops[3]!.label).toBe('Comida');
      // Los minutos se congelan por parada (E02-REQ-51).
      expect(detail.stops.map((stop) => stop.serviceMinutes)).toEqual([45, 0, 15, 60]);
      // Pines del catálogo y comida sin coordenadas (E02-REQ-31, E02-REQ-34).
      expect(detail.stops[0]!.lat).toBeCloseTo(21.02, 6);
      expect(detail.stops[0]!.lng).toBeCloseTo(-101.5, 6);
      expect(detail.stops[1]!.lat).toBeCloseTo(21.05, 6);
      expect(detail.stops[3]!.lat).toBeNull();
      expect(detail.stops[3]!.lng).toBeNull();
      // Las referencias de catálogo se leen de verdad en el detalle.
      expect(detail.stops[0]!.warehouseId).toBe(warehouse.id);
      expect(detail.stops[1]!.fuelStationId).toBe(station.id);
      expect(detail.stops[2]!.warehouseId).toBeNull();
      expect(detail.stops[2]!.fuelStationId).toBeNull();

      // El INSERT guardó las dos referencias y lat/lng nulos solo en la comida.
      const stored = [...ctx.pool.tripStops.values()].sort(
        (left, right) => left.sequence - right.sequence,
      );
      expect(stored.map((stop) => stop.warehouse_id)).toEqual([
        warehouse.id,
        null,
        null,
        null,
      ]);
      expect(stored.map((stop) => stop.fuel_station_id)).toEqual([
        null,
        station.id,
        null,
        null,
      ]);
      expect(stored[3]!.lat).toBeNull();
      expect(stored[3]!.lng).toBeNull();
      expect(stored.map((stop) => stop.service_minutes)).toEqual([45, 0, 15, 60]);

      // El total incluye los servicios: 4 tramos + 45 + 0 + 15 + 60 minutos.
      expect(detail.plannedRoute.serviceSeconds).toBe((45 + 15 + 60) * 60);
      expect(detail.plannedRoute.totalDurationSeconds).toBe(4 * 600 + 120 * 60);
      expect(detail.plannedRoute.legs).toHaveLength(4);
    } finally {
      await ctx.app.close();
    }
  });

  it('ordena dos almacenes con OSRM en propuesto y conserva la secuencia manual', async () => {
    const ctx = await setupApp();
    try {
      const first = seedWarehouse(ctx.pool, { name: 'Almacén Uno', lat: 21.01, lng: -101.51 });
      const second = seedWarehouse(ctx.pool, { name: 'Almacén Dos', lat: 21.09, lng: -101.59 });
      ctx.setOsrmPlan({ stops: 2, order: [2, 1], legsSeconds: 300, legsMeters: 5000 });

      const proposed = await post(
        ctx,
        `/api/v1/dispatch/drafts/${draftId()}/plan`,
        ctx.supervisorCookie,
        {
          departureAt: new Date().toISOString(),
          orderMode: 'propuesto',
          stops: [warehouseStop('s-w1', first.id), warehouseStop('s-w2', second.id)],
        },
      );
      expect(proposed.statusCode).toBe(200);
      const proposedPlan = proposed.body as unknown as import('@geokontrol/core').TripPlan;
      // La UI muestra el orden que devolvió el backend (E02-REQ-50).
      expect(proposedPlan.stops.map((stop) => stop.clientId)).toEqual(['s-w2', 's-w1']);
      expect(proposedPlan.route.orderMode).toBe('propuesto');
      expect(ctx.osrmCalls.at(-1)).toContain('/trip/v1/driving/');

      const manual = await post(
        ctx,
        `/api/v1/dispatch/drafts/${draftId()}/plan`,
        ctx.supervisorCookie,
        {
          departureAt: new Date().toISOString(),
          orderMode: 'manual',
          stops: [warehouseStop('s-w1', first.id), warehouseStop('s-w2', second.id)],
        },
      );
      expect(manual.statusCode).toBe(200);
      const manualPlan = manual.body as unknown as import('@geokontrol/core').TripPlan;
      // Con orden manual la secuencia enviada no se re-optimiza (AD-22).
      expect(manualPlan.stops.map((stop) => stop.clientId)).toEqual(['s-w1', 's-w2']);
      expect(manualPlan.route.orderMode).toBe('manual');
      expect(ctx.osrmCalls.at(-1)).toContain('/route/v1/driving/');
      expect(manualPlan.route.legs).toHaveLength(3);
      expect(manualPlan.route.totalDurationSeconds).toBe(3 * 300 + 2 * 30 * 60);
    } finally {
      await ctx.app.close();
    }
  });

  it('guarda un viaje solo de carga y rechaza vacío, sin tripulación y sin entrega ni gasolinera', async () => {
    const ctx = await setupApp();
    try {
      const station = seedFuelStation(ctx.pool, { name: 'Pemex Solo Carga', lat: 21.05, lng: -101.55 });
      const warehouse = seedWarehouse(ctx.pool, { name: 'Almacén Solo', lat: 21.02, lng: -101.5 });
      const unit = seedUnit(ctx.pool, '60');
      const operator = seedOperator(ctx.pool, 'Operador Sesenta');
      ctx.setOsrmPlan({ stops: 1 });
      const departureAt = new Date().toISOString();

      const base = {
        departureAt,
        orderMode: 'manual' as const,
        unitId: unit.id,
        operatorId: operator.id,
      };

      // Sin tripulación la falta gana sobre cualquier regla de paradas.
      const noCrew = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, {
        draftId: draftId(),
        departureAt,
        orderMode: 'manual',
        unitId: unit.id,
        stops: [fuelStop('s-gas', station.id)],
      });
      expect(noCrew.statusCode).toBe(400);
      expect(noCrew.body.code).toBe('TRIP_CREW_INCOMPLETE');

      // Sin ninguna parada, TRIP_EMPTY.
      const empty = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, {
        ...base,
        draftId: draftId(),
        stops: [],
      });
      expect(empty.statusCode).toBe(400);
      expect(empty.body.code).toBe('TRIP_EMPTY');
      expect(empty.body.message).toBe('El viaje no tiene paradas.');

      // Solo un almacén, o gasolinera más comida: forma inválida, sin guardar.
      for (const stops of [
        [warehouseStop('s-wh', warehouse.id)],
        [fuelStop('s-gas', station.id), mealStop('s-meal')],
      ]) {
        const invalid = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, {
          ...base,
          draftId: draftId(),
          stops,
        });
        expect(invalid.statusCode).toBe(400);
        expect(invalid.body.code).toBe('STOP_TYPE_INVALID_FOR_TRIP');
        expect(invalid.body.message).toBe(
          'Un viaje sin entregas solo admite la parada de gasolinera como única parada.',
        );
      }
      expect(ctx.pool.trips.size).toBe(0);

      // La gasolinera como única parada se guarda sin entregas ni reservas.
      const saved = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, {
        ...base,
        draftId: draftId(),
        stops: [fuelStop('s-gas', station.id)],
      });
      expect(saved.statusCode).toBe(201);
      const detail = saved.body as unknown as TripDetail;
      expect(detail.trip.status).toBe('asignado');
      expect(detail.trip.deliveryCount).toBe(0);
      expect(detail.stops).toHaveLength(1);
      expect(detail.stops[0]!.stopType).toBe('gasolinera');
      expect(detail.stops[0]!.fuelStationId).toBe(station.id);
      expect(detail.stops[0]!.serviceMinutes).toBe(0);
      expect(detail.stops[0]!.orders).toEqual([]);
      expect(detail.plannedRoute.legs).toHaveLength(2);
      expect(detail.plannedRoute.serviceSeconds).toBe(0);
      expect(ctx.pool.tripStopOrders).toHaveLength(0);
      expect(ctx.pool.auditEvents).toHaveLength(0);
    } finally {
      await ctx.app.close();
    }
  });

  it('rechaza una unidad con viaje abierto con su folio en los campos', async () => {
    const ctx = await setupApp();
    try {
      const first = seedShipmentWithOrders(ctx.pool, {
        lat: 21.1,
        lng: -101.6,
        orders: [{ erpFolio: 'F-9001' }],
      });
      const second = seedShipmentWithOrders(ctx.pool, {
        lat: 21.2,
        lng: -101.7,
        orders: [{ erpFolio: 'F-9002' }],
      });
      const unit = seedUnit(ctx.pool, '11');
      const operator = seedOperator(ctx.pool, 'Operador Once');
      ctx.setOsrmPlan({ stops: 1 });

      const draftA = draftId();
      await post(ctx, `/api/v1/dispatch/drafts/${draftA}/reservations`, ctx.supervisorCookie, {
        shipmentIds: [first.shipment.id],
      });
      const saved = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, {
        draftId: draftA,
        departureAt: new Date().toISOString(),
        orderMode: 'manual',
        unitId: unit.id,
        operatorId: operator.id,
        stops: [entregaStop('s-1', first.shipment.id)],
      });
      expect(saved.statusCode).toBe(201);

      const draftB = draftId();
      await post(ctx, `/api/v1/dispatch/drafts/${draftB}/reservations`, ctx.supervisorCookie, {
        shipmentIds: [second.shipment.id],
      });
      const busy = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, {
        draftId: draftB,
        departureAt: new Date().toISOString(),
        orderMode: 'manual',
        unitId: unit.id,
        operatorId: operator.id,
        stops: [entregaStop('s-1', second.shipment.id)],
      });
      expect(busy.statusCode).toBe(409);
      expect(busy.body.code).toBe('TRIP_UNIT_BUSY');
      expect(busy.body.fields).toMatchObject({
        unitCode: ['11'],
        conflictTripNumber: ['V-01'],
      });
      expect(ctx.pool.trips.size).toBe(1);
    } finally {
      await ctx.app.close();
    }
  });

  it('devuelve catálogos activos y parámetros del despacho al supervisor y al dueño', async () => {
    const ctx = await setupApp();
    try {
      seedUnit(ctx.pool, '05');
      seedOperator(ctx.pool, 'Ana López');

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/api/v1/dispatch/catalogs',
        cookies: { [SESSION_COOKIE_NAME]: ctx.supervisorCookie },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.units).toHaveLength(1);
      expect(body.operators).toHaveLength(1);
      expect(body.assistants).toEqual([]);
      expect(body.fuelStations).toEqual([]);
      expect(body.warehouses).toEqual([]);
      expect(body.settings).toEqual({
        stopServiceMinutes: 15,
        dispatchReservationMinutes: 20,
      });

      const ownerRead = await ctx.app.inject({
        method: 'GET',
        url: '/api/v1/dispatch/catalogs',
        cookies: { [SESSION_COOKIE_NAME]: ctx.duenoCookie },
      });
      expect(ownerRead.statusCode).toBe(200);

      const vendorRead = await ctx.app.inject({
        method: 'GET',
        url: '/api/v1/dispatch/catalogs',
        cookies: { [SESSION_COOKIE_NAME]: ctx.vendorCookie },
      });
      expect(vendorRead.statusCode).toBe(403);
    } finally {
      await ctx.app.close();
    }
  });

  it('guarda de cero a cinco ayudantes con su posición y los devuelve en el detalle', async () => {
    const ctx = await setupApp();
    try {
      const first = seedShipmentWithOrders(ctx.pool, {
        lat: 21.1,
        lng: -101.6,
        orders: [{ erpFolio: 'F-1101', customerName: 'Materiales Pérez' }],
      });
      const second = seedShipmentWithOrders(ctx.pool, {
        lat: 21.2,
        lng: -101.7,
        orders: [{ erpFolio: 'F-1102', customerName: 'Ferretería El Roble' }],
      });
      const unitWithCrew = seedUnit(ctx.pool, '20');
      const operatorWithCrew = seedOperator(ctx.pool, 'Rosa Ibarra');
      const unitAlone = seedUnit(ctx.pool, '21');
      const operatorAlone = seedOperator(ctx.pool, 'Tomás Vega');
      const jorge = seedAssistant(ctx.pool, 'Jorge Salas');
      const miriam = seedAssistant(ctx.pool, 'Miriam Cruz');
      ctx.setOsrmPlan({ stops: 1 });
      const departureAt = new Date().toISOString();

      // Dos ayudantes activos: dos filas con posición 1 y 2 (E02-REQ-37).
      const draftWith = draftId();
      await reserveDraft(ctx, draftWith, [first.shipment.id]);
      const withCrew = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, {
        draftId: draftWith,
        departureAt,
        orderMode: 'manual',
        unitId: unitWithCrew.id,
        operatorId: operatorWithCrew.id,
        assistantIds: [jorge.id, miriam.id],
        stops: [entregaStop('s-1', first.shipment.id)],
      });
      expect(withCrew.statusCode).toBe(201);
      const detail = withCrew.body as unknown as TripDetail;
      expect(detail.crew.assistants).toEqual([
        { assistantId: jorge.id, fullName: 'Jorge Salas', position: 1, isActive: true },
        { assistantId: miriam.id, fullName: 'Miriam Cruz', position: 2, isActive: true },
      ]);
      expect(detail.trip.assistantCount).toBe(2);
      expect(
        ctx.pool.tripAssistants
          .filter((row) => row.trip_id === detail.trip.id)
          .map((row) => ({ assistantId: row.assistant_id, position: row.position })),
      ).toEqual([
        { assistantId: jorge.id, position: 1 },
        { assistantId: miriam.id, position: 2 },
      ]);

      // Guarda de regresión de E02-REQ-42: datos de entrega por pedido.
      const stop = detail.stops[0]!;
      expect(stop.sequence).toBe(1);
      expect(stop.etaAt).not.toBeNull();
      expect(stop.orders[0]).toMatchObject({
        erpFolio: 'F-1101',
        customerNameSnapshot: 'Materiales Pérez',
        deliveryAddressSnapshot: 'Calle F-1101 100',
        contactPhone: '477 123 4567',
        deliveryWindowText: '09:00 a 14:00',
      });

      // Sin ayudantes el armado sigue guardando.
      const draftAlone = draftId();
      await reserveDraft(ctx, draftAlone, [second.shipment.id]);
      const alone = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, {
        draftId: draftAlone,
        departureAt,
        orderMode: 'manual',
        unitId: unitAlone.id,
        operatorId: operatorAlone.id,
        stops: [entregaStop('s-1', second.shipment.id)],
      });
      expect(alone.statusCode).toBe(201);
      const aloneDetail = alone.body as unknown as TripDetail;
      expect(aloneDetail.crew.assistants).toEqual([]);
      expect(aloneDetail.trip.assistantCount).toBe(0);
    } finally {
      await ctx.app.close();
    }
  });

  it('rechaza más de cinco ayudantes, repetidos, inactivos e inexistentes sin guardar nada', async () => {
    const ctx = await setupApp();
    try {
      const shipment = seedShipmentWithOrders(ctx.pool, {
        lat: 21.1,
        lng: -101.6,
        orders: [{ erpFolio: 'F-1201' }],
      });
      const unit = seedUnit(ctx.pool, '22');
      const operator = seedOperator(ctx.pool, 'Operador Veintidós');
      const active = Array.from({ length: 6 }, (_, index) =>
        seedAssistant(ctx.pool, `Ayudante ${index + 1}`),
      );
      const inactive = seedAssistant(ctx.pool, 'Ayudante Inactivo', false);
      ctx.setOsrmPlan({ stops: 1 });
      const draft = draftId();
      await reserveDraft(ctx, draft, [shipment.shipment.id]);

      const payload = (assistantIds: string[]) => ({
        draftId: draft,
        departureAt: new Date().toISOString(),
        orderMode: 'manual',
        unitId: unit.id,
        operatorId: operator.id,
        assistantIds,
        stops: [entregaStop('s-1', shipment.shipment.id)],
      });

      const tooMany = await post(
        ctx,
        '/api/v1/dispatch/trips',
        ctx.supervisorCookie,
        payload(active.map((assistant) => assistant.id)),
      );
      expect(tooMany.statusCode).toBe(400);
      expect(tooMany.body.code).toBe('TRIP_TOO_MANY_ASSISTANTS');
      expect(tooMany.body.fields).toBeUndefined();

      const repeated = await post(
        ctx,
        '/api/v1/dispatch/trips',
        ctx.supervisorCookie,
        payload([active[0]!.id, active[0]!.id]),
      );
      expect(repeated.statusCode).toBe(400);
      expect(repeated.body.code).toBe('VALIDATION_ERROR');
      expect(repeated.body.fields).toHaveProperty('assistantIds');

      const inactiveAssistant = await post(
        ctx,
        '/api/v1/dispatch/trips',
        ctx.supervisorCookie,
        payload([inactive.id]),
      );
      expect(inactiveAssistant.statusCode).toBe(400);
      expect(inactiveAssistant.body.code).toBe('VALIDATION_ERROR');
      expect(inactiveAssistant.body.fields).toHaveProperty('assistantIds');

      const unknown = await post(
        ctx,
        '/api/v1/dispatch/trips',
        ctx.supervisorCookie,
        payload([crypto.randomUUID()]),
      );
      expect(unknown.statusCode).toBe(400);
      expect(unknown.body.code).toBe('VALIDATION_ERROR');
      expect(unknown.body.fields).toHaveProperty('assistantIds');

      // Nada se guardó y las reservas siguen vivas: el armado no se perdió.
      expect(ctx.pool.trips.size).toBe(0);
      expect(ctx.pool.tripAssistants).toHaveLength(0);
      expect(
        [...ctx.pool.reservations.values()].filter(
          (reservation) => reservation.released_at === null,
        ),
      ).toHaveLength(1);

      // Los cinco justos sí entran, en el orden enviado.
      const five = await post(
        ctx,
        '/api/v1/dispatch/trips',
        ctx.supervisorCookie,
        payload(active.slice(0, 5).map((assistant) => assistant.id)),
      );
      expect(five.statusCode).toBe(201);
      const detail = five.body as unknown as TripDetail;
      expect(detail.crew.assistants.map((assistant) => assistant.position)).toEqual([
        1, 2, 3, 4, 5,
      ]);
    } finally {
      await ctx.app.close();
    }
  });

  it('avisa la ocupación, exige confirmación del operador y la registra con autor y hora', async () => {
    const ctx = await setupApp();
    try {
      const first = seedShipmentWithOrders(ctx.pool, {
        lat: 21.1,
        lng: -101.6,
        orders: [{ erpFolio: 'F-1301' }],
      });
      const second = seedShipmentWithOrders(ctx.pool, {
        lat: 21.2,
        lng: -101.7,
        orders: [{ erpFolio: 'F-1302' }],
      });
      const unitOpen = seedUnit(ctx.pool, '30');
      const unitNext = seedUnit(ctx.pool, '31');
      const busyOperator = seedOperator(ctx.pool, 'Luis Ramírez');
      ctx.setOsrmPlan({ stops: 1 });
      const departureAt = new Date().toISOString();

      const draftA = draftId();
      await reserveDraft(ctx, draftA, [first.shipment.id]);
      const savedA = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, {
        draftId: draftA,
        departureAt,
        orderMode: 'manual',
        unitId: unitOpen.id,
        operatorId: busyOperator.id,
        stops: [entregaStop('s-1', first.shipment.id)],
      });
      expect(savedA.statusCode).toBe(201);

      // La lectura de disponibilidad nombra el viaje abierto del operador.
      const availability = await getCrewAvailability(ctx, {
        unitId: unitNext.id,
        operatorId: busyOperator.id,
      });
      expect(availability.statusCode).toBe(200);
      const occupancy = availability.json() as CrewAvailability;
      expect(occupancy.unit).toBeNull();
      expect(occupancy.operator).toMatchObject({
        tripNumber: 1,
        status: 'asignado',
      });
      expect(occupancy.operator!.tripId).toBe(
        (savedA.body as unknown as TripDetail).trip.id,
      );

      // Sin confirmar, el guardado se rechaza con nombre y folio.
      const draftB = draftId();
      await reserveDraft(ctx, draftB, [second.shipment.id]);
      const payload = {
        draftId: draftB,
        departureAt,
        orderMode: 'manual',
        unitId: unitNext.id,
        operatorId: busyOperator.id,
        stops: [entregaStop('s-1', second.shipment.id)],
      };
      const busy = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, payload);
      expect(busy.statusCode).toBe(409);
      expect(busy.body.code).toBe('TRIP_OPERATOR_BUSY');
      expect(busy.body.fields).toMatchObject({
        operatorName: ['Luis Ramírez'],
        conflictTripNumber: ['V-01'],
      });
      // El rechazo revierte la transacción: no dejó viaje a medias.
      expect(ctx.pool.trips.size).toBe(1);
      expect(ctx.pool.tripStops.size).toBe(1);

      // Confirmar guarda el viaje y deja la confirmación en la bitácora.
      const confirmed = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, {
        ...payload,
        confirmOperatorBusy: true,
      });
      expect(confirmed.statusCode).toBe(201);
      const confirmedDetail = confirmed.body as unknown as TripDetail;
      const created = confirmedDetail.auditEvents.find(
        (event) => event.eventType === 'trip_created',
      )!;
      expect(created.payload).toMatchObject({
        operatorBusyConfirmed: true,
        conflictTripNumber: 'V-01',
        operatorName: 'Luis Ramírez',
        tripNumber: 2,
      });
      expect(created.authorId).toBe(ctx.supervisor.id);
      expect(Number.isNaN(new Date(created.createdAt).getTime())).toBe(false);
      expect(ctx.pool.trips.size).toBe(2);

      // El primer viaje no confirmó nada porque no había conflicto.
      const firstCreated = (savedA.body as unknown as TripDetail).auditEvents[0]!;
      expect(firstCreated.payload).toMatchObject({
        operatorBusyConfirmed: false,
        conflictTripNumber: null,
      });

      // La lectura de ocupación es solo del supervisor.
      const ownerRead = await getCrewAvailability(
        ctx,
        { operatorId: busyOperator.id },
        ctx.duenoCookie,
      );
      expect(ownerRead.statusCode).toBe(403);
      const vendorRead = await getCrewAvailability(
        ctx,
        { operatorId: busyOperator.id },
        ctx.vendorCookie,
      );
      expect(vendorRead.statusCode).toBe(403);
    } finally {
      await ctx.app.close();
    }
  });

  it('libera la unidad cuando su viaje queda cancelado o cerrado', async () => {
    const ctx = await setupApp();
    try {
      const shipments = [1, 2, 3].map((index) =>
        seedShipmentWithOrders(ctx.pool, {
          lat: 21.1 + index * 0.1,
          lng: -101.6 - index * 0.1,
          orders: [{ erpFolio: `F-140${index}` }],
        }),
      );
      const unit = seedUnit(ctx.pool, '40');
      const operators = [1, 2, 3].map((index) =>
        seedOperator(ctx.pool, `Operador Cuarenta ${index}`),
      );
      ctx.setOsrmPlan({ stops: 1 });
      const departureAt = new Date().toISOString();

      const save = async (index: number) => {
        const draft = draftId();
        await reserveDraft(ctx, draft, [shipments[index]!.shipment.id]);
        return post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, {
          draftId: draft,
          departureAt,
          orderMode: 'manual',
          unitId: unit.id,
          operatorId: operators[index]!.id,
          stops: [entregaStop('s-1', shipments[index]!.shipment.id)],
        });
      };

      const first = await save(0);
      expect(first.statusCode).toBe(201);
      const firstTripId = (first.body as unknown as TripDetail).trip.id;

      // Con el viaje abierto la unidad está ocupada y la lectura lo dice.
      const busyAvailability = await getCrewAvailability(ctx, { unitId: unit.id });
      expect(busyAvailability.statusCode).toBe(200);
      expect(busyAvailability.json().unit).toMatchObject({ tripNumber: 1 });

      // Un viaje cancelado libera la unidad para otro viaje el mismo día.
      ctx.pool.trips.get(firstTripId)!.status = 'cancelado';
      const cancelledAvailability = await getCrewAvailability(ctx, { unitId: unit.id });
      expect(cancelledAvailability.json().unit).toBeNull();
      const second = await save(1);
      expect(second.statusCode).toBe(201);
      const secondTripId = (second.body as unknown as TripDetail).trip.id;
      expect((second.body as unknown as TripDetail).trip.tripNumber).toBe(2);

      // Un viaje cerrado también la libera.
      ctx.pool.trips.get(secondTripId)!.status = 'cerrado';
      const closedAvailability = await getCrewAvailability(ctx, { unitId: unit.id });
      expect(closedAvailability.json().unit).toBeNull();
      const third = await save(2);
      expect(third.statusCode).toBe(201);
      expect((third.body as unknown as TripDetail).trip.tripNumber).toBe(3);

      expect(ctx.pool.trips.size).toBe(3);
    } finally {
      await ctx.app.close();
    }
  });
});

describe('E02-S4 tiempo de servicio por parada (AD-27)', () => {
  it('congela los minutos por tipo y respalda 30 minutos para el almacén sin dato', () => {
    // La comida suma una hora donde se coloque (E02-REQ-34).
    expect(MEAL_SERVICE_MINUTES).toBe(60);
    expect(serviceMinutesForStop('comida', { stopServiceMinutes: 15 })).toBe(60);

    // La gasolinera suma cero: optimismo declarado, se anuncia sin tiempo.
    expect(FUEL_SERVICE_MINUTES).toBe(0);
    expect(serviceMinutesForStop('gasolinera', { stopServiceMinutes: 15 })).toBe(0);

    // La entrega sale de la configuración de la empresa (E02-REQ-18).
    expect(DEFAULT_STOP_SERVICE_MINUTES).toBe(15);
    expect(serviceMinutesForStop('entrega', { stopServiceMinutes: 20 })).toBe(20);

    // El almacén toma los minutos de su catálogo (E02-REQ-51).
    expect(serviceMinutesForStop('almacen', {
      stopServiceMinutes: 15,
      warehouseLoadingMinutes: 45,
    })).toBe(45);

    // Respaldo de 30 minutos cuando la parada llega sin el dato de carga, aunque
    // la columna sea `NOT NULL DEFAULT 30`.
    expect(DEFAULT_WAREHOUSE_LOADING_MINUTES).toBe(30);
    expect(serviceMinutesForStop('almacen', { stopServiceMinutes: 15 })).toBe(30);
    expect(
      serviceMinutesForStop('almacen', {
        stopServiceMinutes: 15,
        warehouseLoadingMinutes: null,
      }),
    ).toBe(30);
  });
});
describe('E02-S5 vida del viaje y cancelación', () => {
  /** Guarda un viaje de N entregas con la tripulación mínima y su reserva. */
  async function saveTripWith(
    ctx: Ctx,
    options: {
      stops: Array<{ lat: number; lng: number; folio: string }>;
      departureAt?: string;
      unitCode?: string;
      operatorName?: string;
    },
  ) {
    const seeded = options.stops.map((stop) =>
      seedShipmentWithOrders(ctx.pool, {
        lat: stop.lat,
        lng: stop.lng,
        orders: [{ erpFolio: stop.folio, customerName: `Cliente ${stop.folio}` }],
      }),
    );
    const unit = seedUnit(ctx.pool, options.unitCode ?? 'U-90');
    const operator = seedOperator(ctx.pool, options.operatorName ?? 'Ana Torres');
    const draft = draftId();
    await reserveDraft(
      ctx,
      draft,
      seeded.map((item) => item.shipment.id),
    );
    ctx.setOsrmPlan({
      stops: seeded.length,
      order: seeded.map((_, index) => index + 1),
    });
    const saved = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, {
      draftId: draft,
      departureAt: options.departureAt ?? new Date().toISOString(),
      orderMode: 'manual',
      unitId: unit.id,
      operatorId: operator.id,
      stops: seeded.map((item, index) => entregaStop(`s-${index + 1}`, item.shipment.id)),
    });
    expect(saved.statusCode).toBe(201);
    return {
      detail: saved.body as unknown as TripDetail,
      seeded,
      unit,
      operator,
      stops: seeded.map((item, index) => entregaStop(`s-${index + 1}`, item.shipment.id)),
    };
  }

  it('lista los viajes del día con sus conteos', async () => {
    const ctx = await setupApp();
    try {
      const { detail } = await saveTripWith(ctx, {
        stops: [{ lat: 21.15, lng: -101.65, folio: 'F-9001' }],
      });

      const res = await getJson(ctx, '/api/v1/dispatch/trips', { cookie: ctx.supervisorCookie });
      expect(res.statusCode).toBe(200);
      const list = res.body as unknown as import('@geokontrol/core').TripListResponse;
      expect(list.items).toHaveLength(1);
      expect(list.items[0]!.id).toBe(detail.trip.id);
      expect(list.items[0]!.stopCount).toBe(1);
      expect(list.items[0]!.deliveryCount).toBe(1);
      expect(list.counts.total).toBe(1);
      expect(list.nextCursor).toBeNull();

      // El dueño lee la lista; el vendedor no.
      const owner = await getJson(ctx, '/api/v1/dispatch/trips', { cookie: ctx.duenoCookie });
      expect(owner.statusCode).toBe(200);
      const vendor = await getJson(ctx, '/api/v1/dispatch/trips', { cookie: ctx.vendorCookie });
      expect(vendor.statusCode).toBe(403);
    } finally {
      await ctx.app.close();
    }
  });

  it('edita paradas y salida con una versión nueva y bloquea la edición tras el arranque', async () => {
    const ctx = await setupApp();
    try {
      const first = await saveTripWith(ctx, {
        stops: [
          { lat: 21.15, lng: -101.65, folio: 'F-9001' },
          { lat: 21.2, lng: -101.7, folio: 'F-9002' },
        ],
      });
      // Salida dentro del día operativo del viaje: no debe cruzar la medianoche
      // local cuando la prueba corre al final del día.
      const tripDay = getTodayInTimezone(TZ, new Date(first.detail.trip.plannedDepartureAt));
      const departureAt = new Date(`${tripDay}T12:00:00-06:00`).toISOString();

      const res = await patch(
        ctx,
        `/api/v1/dispatch/trips/${first.detail.trip.id}/stops`,
        ctx.supervisorCookie,
        { departureAt, orderMode: 'manual', stops: first.stops },
      );
      expect(res.statusCode).toBe(200);
      const detail = res.body as unknown as TripDetail;
      expect(detail.trip.plannedDepartureAt).toBe(departureAt);
      expect(ctx.pool.plannedRoutes.filter((route) => route.trip_id === detail.trip.id)).toHaveLength(2);
      const current = ctx.pool.plannedRoutes.filter(
        (route) => route.trip_id === detail.trip.id && route.is_current,
      );
      expect(current).toHaveLength(1);
      expect(current[0]!.version).toBe(2);
      expect(
        detail.auditEvents.some((event) => event.eventType === 'stops_updated'),
      ).toBe(true);

      // Tras arrancar, la edición se rechaza (E02-REQ-25).
      const depart = await post(
        ctx,
        `/api/v1/dispatch/trips/${detail.trip.id}/depart`,
        ctx.supervisorCookie,
        {},
      );
      expect(depart.statusCode).toBe(200);
      const locked = await patch(
        ctx,
        `/api/v1/dispatch/trips/${detail.trip.id}/stops`,
        ctx.supervisorCookie,
        { departureAt, orderMode: 'manual', stops: first.stops },
      );
      expect(locked.statusCode).toBe(409);
      expect(locked.body.code).toBe('TRIP_NOT_EDITABLE_IN_STATUS');
    } finally {
      await ctx.app.close();
    }
  });

  it('corrige la tripulación sin cambiar la unidad y rechaza el intento de cambiarla', async () => {
    const ctx = await setupApp();
    try {
      const trip = await saveTripWith(ctx, {
        stops: [{ lat: 21.15, lng: -101.65, folio: 'F-9001' }],
      });
      const next = seedOperator(ctx.pool, 'Luis Ramírez');
      const assistant = seedAssistant(ctx.pool, 'Rubén');

      const res = await patch(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/crew`,
        ctx.supervisorCookie,
        { operatorId: next.id, assistantIds: [assistant.id] },
      );
      expect(res.statusCode).toBe(200);
      const detail = res.body as unknown as TripDetail;
      expect(detail.crew.operator.id).toBe(next.id);
      const event = detail.auditEvents.find((item) => item.eventType === 'crew_corrected');
      expect(event).toBeDefined();
      expect(event!.payload).toMatchObject({
        previous: { operatorId: trip.operator.id },
        next: { operatorId: next.id, assistantIds: [assistant.id] },
      });

      const otherUnit = seedUnit(ctx.pool, 'U-91');
      const immutable = await patch(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/crew`,
        ctx.supervisorCookie,
        { operatorId: next.id, unitId: otherUnit.id },
      );
      expect(immutable.statusCode).toBe(409);
      expect(immutable.body.code).toBe('TRIP_UNIT_IMMUTABLE');

      // Con el viaje anulado ya no se corrige (E02-REQ-26/27).
      const cancelled = await post(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/cancel`,
        ctx.supervisorCookie,
        { reason: 'Cambio de plan' },
      );
      expect(cancelled.statusCode).toBe(200);
      const afterCancel = await patch(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/crew`,
        ctx.supervisorCookie,
        { operatorId: next.id },
      );
      expect(afterCancel.statusCode).toBe(409);
      expect(afterCancel.body.code).toBe('TRIP_NOT_EDITABLE_IN_STATUS');
    } finally {
      await ctx.app.close();
    }
  });

  it('registra la salida a mano con autor y hora y no la repite', async () => {
    const ctx = await setupApp();
    try {
      const trip = await saveTripWith(ctx, {
        stops: [{ lat: 21.15, lng: -101.65, folio: 'F-9001' }],
      });
      const res = await post(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/depart`,
        ctx.supervisorCookie,
        {},
      );
      expect(res.statusCode).toBe(200);
      const detail = res.body as unknown as TripDetail;
      expect(detail.trip.status).toBe('en_curso');
      expect(detail.trip.startSource).toBe('manual');
      const event = detail.auditEvents.find((item) => item.eventType === 'trip_started');
      expect(event).toBeDefined();
      expect(event!.payload).toMatchObject({ source: 'manual' });

      const again = await post(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/depart`,
        ctx.supervisorCookie,
        {},
      );
      expect(again.statusCode).toBe(409);
      expect(again.body.code).toBe('TRIP_NOT_STARTABLE');
    } finally {
      await ctx.app.close();
    }
  });

  it('arranca por la costura interna de forma idempotente y exige token', async () => {
    const ctx = await setupApp();
    try {
      const trip = await saveTripWith(ctx, {
        stops: [{ lat: 21.15, lng: -101.65, folio: 'F-9001' }],
      });
      const url = '/api/v1/internal/dispatch/trips/start-by-unit';
      const occurredAt = new Date().toISOString();

      const noToken = await postInternal(ctx, url, { unitId: trip.unit.id, occurredAt });
      expect(noToken.statusCode).toBe(401);
      const wrong = await postInternal(ctx, url, { unitId: trip.unit.id, occurredAt }, 'otro');
      expect(wrong.statusCode).toBe(401);

      const first = await postInternal<{ started: boolean }>(
        ctx,
        url,
        { unitId: trip.unit.id, occurredAt },
        INTERNAL_TOKEN,
      );
      expect(first.statusCode).toBe(200);
      expect(first.body.started).toBe(true);
      expect(ctx.pool.trips.get(trip.detail.trip.id)!.start_source).toBe('telemetria');

      const again = await postInternal<{ started: boolean }>(
        ctx,
        url,
        { unitId: trip.unit.id, occurredAt },
        INTERNAL_TOKEN,
      );
      expect(again.statusCode).toBe(200);
      expect(again.body.started).toBe(false);

      const stranger = await postInternal<{ started: boolean; trip: unknown }>(
        ctx,
        url,
        { unitId: crypto.randomUUID(), occurredAt },
        INTERNAL_TOKEN,
      );
      expect(stranger.statusCode).toBe(200);
      expect(stranger.body.started).toBe(false);
      expect(stranger.body.trip).toBeNull();
    } finally {
      await ctx.app.close();
    }
  });

  it('anula el viaje asignado: pedidos al mostrador y unidad libre', async () => {
    const ctx = await setupApp();
    try {
      const trip = await saveTripWith(ctx, {
        stops: [{ lat: 21.15, lng: -101.65, folio: 'F-9001' }],
      });
      const orderId = trip.seeded[0]!.orderIds[0]!;

      const res = await post(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/cancel`,
        ctx.supervisorCookie,
        { reason: 'La obra cerró' },
      );
      expect(res.statusCode).toBe(200);
      const detail = res.body as unknown as TripDetail;
      expect(detail.trip.status).toBe('cancelado');
      expect(ctx.pool.orders.get(orderId)!.status).toBe('capturado');
      expect(ctx.pool.trips.get(trip.detail.trip.id)!.cancel_reason).toBe('La obra cerró');

      // La unidad queda libre: otro viaje del día se guarda (E02-REQ-29).
      const next = seedShipmentWithOrders(ctx.pool, {
        lat: 21.3,
        lng: -101.8,
        orders: [{ erpFolio: 'F-9003', customerName: 'Cliente F-9003' }],
      });
      const draft = draftId();
      await reserveDraft(ctx, draft, [next.shipment.id]);
      ctx.setOsrmPlan({ stops: 1, order: [1] });
      const again = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, {
        draftId: draft,
        departureAt: new Date().toISOString(),
        orderMode: 'manual',
        unitId: trip.unit.id,
        operatorId: trip.operator.id,
        stops: [entregaStop('s-1', next.shipment.id)],
      });
      expect(again.statusCode).toBe(201);

      // Tras el arranque la anulación se rechaza (E02-REQ-30).
      const secondTripId = (again.body as unknown as TripDetail).trip.id;
      const started = await post(
        ctx,
        `/api/v1/dispatch/trips/${secondTripId}/depart`,
        ctx.supervisorCookie,
        {},
      );
      expect(started.statusCode).toBe(200);
      const blocked = await post(
        ctx,
        `/api/v1/dispatch/trips/${secondTripId}/cancel`,
        ctx.supervisorCookie,
        {},
      );
      expect(blocked.statusCode).toBe(409);
      expect(blocked.body.code).toBe('TRIP_NOT_CANCELLABLE');
    } finally {
      await ctx.app.close();
    }
  });

  it('anula con solicitud pendiente: el pedido queda cancelado y su aviso resuelto', async () => {
    const ctx = await setupApp();
    try {
      const trip = await saveTripWith(ctx, {
        stops: [
          { lat: 21.15, lng: -101.65, folio: 'F-9001' },
          { lat: 21.2, lng: -101.7, folio: 'F-9002' },
        ],
      });
      const requested = trip.seeded[0]!.orderIds[0]!;
      const other = trip.seeded[1]!.orderIds[0]!;
      ctx.pool.orders.get(requested)!.status = 'cancelacion_solicitada';
      const notice = seedCancellationNotice(
        ctx.pool,
        ctx.pool.orders.get(requested)!,
        ctx.supervisor.id,
      );

      const res = await post(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/cancel`,
        ctx.supervisorCookie,
        {},
      );
      expect(res.statusCode).toBe(200);
      expect(ctx.pool.orders.get(requested)!.status).toBe('cancelado');
      expect(ctx.pool.orders.get(other)!.status).toBe('capturado');
      expect(ctx.pool.notices.find((item) => item.id === notice.id)!.status).toBe('resolved');
    } finally {
      await ctx.app.close();
    }
  });

  it('concluye la cancelación con el viaje asignado: recalcula y elimina la parada vacía', async () => {
    const ctx = await setupApp();
    try {
      const trip = await saveTripWith(ctx, {
        stops: [
          { lat: 21.15, lng: -101.65, folio: 'F-9001' },
          { lat: 21.2, lng: -101.7, folio: 'F-9002' },
        ],
      });
      const orderId = trip.seeded[0]!.orderIds[0]!;
      // BUG-01/05: el recálculo automático no absorbe un parámetro cambiado
      // después de guardar; la entrega conserva los 15 minutos del alta.
      ctx.pool.setCompany({ stop_service_minutes: 45 });
      ctx.pool.orders.get(orderId)!.status = 'cancelacion_solicitada';
      const notice = seedCancellationNotice(ctx.pool, ctx.pool.orders.get(orderId)!, ctx.supervisor.id);
      ctx.setOsrmPlan({ stops: 1, order: [1] });

      const res = await post(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/conclude-cancellation`,
        ctx.supervisorCookie,
        { orderId },
      );
      expect(res.statusCode).toBe(200);
      const detail = res.body as unknown as TripDetail;
      expect(detail.stops).toHaveLength(1);
      expect(detail.stops[0]!.serviceMinutes).toBe(15);
      expect(ctx.pool.orders.get(orderId)!.status).toBe('cancelado');
      expect(ctx.pool.notices.find((item) => item.id === notice.id)!.status).toBe('resolved');
      const current = ctx.pool.plannedRoutes.filter(
        (route) => route.trip_id === detail.trip.id && route.is_current,
      );
      expect(current).toHaveLength(1);
      expect(current[0]!.version).toBe(2);
      expect(current[0]!.service_seconds).toBe(15 * 60);
      const event = detail.auditEvents.find((item) => item.eventType === 'cancellation_concluded');
      expect(event).toBeDefined();
      expect(event!.payload).toMatchObject({ orderId, stopRemoved: true });
    } finally {
      await ctx.app.close();
    }
  });

  it('el replan explícito del supervisor lee el parámetro vigente, no el congelado', async () => {
    const ctx = await setupApp();
    try {
      const trip = await saveTripWith(ctx, {
        stops: [{ lat: 21.15, lng: -101.65, folio: 'F-9001' }],
      });
      ctx.pool.setCompany({ stop_service_minutes: 45 });
      ctx.setOsrmPlan({ stops: 1 });

      const res = await patch(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/stops`,
        ctx.supervisorCookie,
        { orderMode: 'manual', stops: trip.stops },
      );
      expect(res.statusCode).toBe(200);
      const detail = res.body as unknown as TripDetail;
      expect(detail.stops[0]!.serviceMinutes).toBe(45);
    } finally {
      await ctx.app.close();
    }
  });

  it('congela cada parada superviviente con sus propios minutos y pin', async () => {
    const ctx = await setupApp();
    try {
      const first = seedShipmentWithOrders(ctx.pool, {
        lat: 21.1,
        lng: -101.6,
        orders: [{ erpFolio: 'F-9105' }],
      });
      const second = seedShipmentWithOrders(ctx.pool, {
        lat: 21.2,
        lng: -101.7,
        orders: [{ erpFolio: 'F-9106' }],
      });
      const warehouse = seedWarehouse(ctx.pool, {
        name: 'Almacén Sur',
        lat: 21.02,
        lng: -101.5,
        loadingMinutes: 45,
      });
      const unit = seedUnit(ctx.pool, '51');
      const operator = seedOperator(ctx.pool, 'Operador Cincuenta y Uno');
      ctx.setOsrmPlan({ stops: 3 });
      const draft = draftId();
      await reserveDraft(ctx, draft, [first.shipment.id, second.shipment.id]);
      const saved = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, {
        draftId: draft,
        departureAt: new Date().toISOString(),
        orderMode: 'manual',
        unitId: unit.id,
        operatorId: operator.id,
        stops: [
          entregaStop('s-1', first.shipment.id),
          entregaStop('s-2', second.shipment.id),
          warehouseStop('s-wh', warehouse.id),
        ],
      });
      expect(saved.statusCode).toBe(201);
      const trip = saved.body as unknown as TripDetail;

      // La parada cancelada es la primera: la superviviente del almacén
      // conserva la secuencia 3 y delata un mapa congelado armado por índice.
      const cancelled = first.orderIds[0]!;
      ctx.pool.orders.get(cancelled)!.status = 'cancelacion_solicitada';
      seedCancellationNotice(ctx.pool, ctx.pool.orders.get(cancelled)!, ctx.supervisor.id);
      ctx.setOsrmPlan({ stops: 2 });

      const res = await post(
        ctx,
        `/api/v1/dispatch/trips/${trip.trip.id}/conclude-cancellation`,
        ctx.supervisorCookie,
        { orderId: cancelled },
      );
      expect(res.statusCode).toBe(200);
      const detail = res.body as unknown as TripDetail;
      expect(detail.stops.map((stop) => stop.stopType)).toEqual(['entrega', 'almacen']);
      expect(detail.stops.map((stop) => stop.serviceMinutes)).toEqual([15, 45]);
      expect(detail.stops[1]!.lat).toBeCloseTo(21.02, 6);
      expect(detail.stops[1]!.lng).toBeCloseTo(-101.5, 6);
    } finally {
      await ctx.app.close();
    }
  });

  it('el alta de un viaje nuevo lee el parámetro vigente, no un valor congelado', async () => {
    const ctx = await setupApp();
    try {
      ctx.pool.setCompany({ stop_service_minutes: 45 });
      const trip = await saveTripWith(ctx, {
        stops: [{ lat: 21.15, lng: -101.65, folio: 'F-9107' }],
      });
      expect(trip.detail.stops[0]!.serviceMinutes).toBe(45);
    } finally {
      await ctx.app.close();
    }
  });

  it('concluye la cancelación con el viaje en curso y conserva la ruta vigente', async () => {
    const ctx = await setupApp();
    try {
      const trip = await saveTripWith(ctx, {
        stops: [
          { lat: 21.15, lng: -101.65, folio: 'F-9001' },
          { lat: 21.2, lng: -101.7, folio: 'F-9002' },
        ],
      });
      await post(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/depart`,
        ctx.supervisorCookie,
        {},
      );
      const orderId = trip.seeded[0]!.orderIds[0]!;
      ctx.pool.orders.get(orderId)!.status = 'cancelacion_solicitada';
      seedCancellationNotice(ctx.pool, ctx.pool.orders.get(orderId)!, ctx.supervisor.id);

      const res = await post(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/conclude-cancellation`,
        ctx.supervisorCookie,
        { orderId },
      );
      expect(res.statusCode).toBe(200);
      const detail = res.body as unknown as TripDetail;
      expect(detail.stops).toHaveLength(1);
      // La ruta no se reescribe y la parada restante conserva su secuencia.
      expect(detail.plannedRoute.legs).toHaveLength(3);
      expect(detail.stops[0]!.sequence).toBe(2);
      expect(
        ctx.pool.plannedRoutes.filter((route) => route.trip_id === detail.trip.id),
      ).toHaveLength(1);
    } finally {
      await ctx.app.close();
    }
  });

  it('concluye la última parada y anula el viaje; rechaza pedido ajeno o ya concluido', async () => {
    const ctx = await setupApp();
    try {
      const trip = await saveTripWith(ctx, {
        stops: [{ lat: 21.15, lng: -101.65, folio: 'F-9001' }],
      });
      const orderId = trip.seeded[0]!.orderIds[0]!;
      ctx.pool.orders.get(orderId)!.status = 'cancelacion_solicitada';
      seedCancellationNotice(ctx.pool, ctx.pool.orders.get(orderId)!, ctx.supervisor.id);

      const foreign = await post(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/conclude-cancellation`,
        ctx.supervisorCookie,
        { orderId: crypto.randomUUID() },
      );
      expect(foreign.statusCode).toBe(404);
      expect(foreign.body.code).toBe('ORDER_NOT_IN_TRIP');

      const res = await post(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/conclude-cancellation`,
        ctx.supervisorCookie,
        { orderId },
      );
      expect(res.statusCode).toBe(200);
      const detail = res.body as unknown as TripDetail;
      expect(detail.trip.status).toBe('cancelado');
      expect(detail.stops).toHaveLength(0);

      const stale = await post(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/conclude-cancellation`,
        ctx.supervisorCookie,
        { orderId },
      );
      expect(stale.statusCode).toBe(409);
      expect(stale.body.code).toBe('TRIP_NOT_EDITABLE_IN_STATUS');
    } finally {
      await ctx.app.close();
    }
  });

  it('arma el tablero con la cancelación pendiente y el viaje sin arrancar', async () => {
    const ctx = await setupApp();
    try {
      const late = new Date(Date.now() - 30 * 60_000).toISOString();
      const trip = await saveTripWith(ctx, {
        stops: [{ lat: 21.15, lng: -101.65, folio: 'F-9001' }],
        departureAt: late,
      });
      const orderId = trip.seeded[0]!.orderIds[0]!;
      ctx.pool.orders.get(orderId)!.status = 'cancelacion_solicitada';
      const notice = seedCancellationNotice(ctx.pool, ctx.pool.orders.get(orderId)!, ctx.supervisor.id);

      const res = await getJson(ctx, '/api/v1/dispatch/board', { cookie: ctx.supervisorCookie });
      expect(res.statusCode).toBe(200);
      const board = res.body as unknown as import('@geokontrol/core').DispatchBoard;
      expect(board.pendingCancellations).toHaveLength(1);
      expect(board.pendingCancellations[0]).toMatchObject({
        id: notice.id,
        tripId: trip.detail.trip.id,
        tripNumber: trip.detail.trip.tripNumber,
      });
      expect(board.notStarted).toHaveLength(1);
      expect(board.notStarted[0]).toMatchObject({
        kind: 'trip_not_started',
        tripId: trip.detail.trip.id,
        unitCode: 'U-90',
      });
      expect(board.notStarted[0]!.minutesLate).toBeGreaterThanOrEqual(20);
      expect(board.serverTime).toBeTruthy();

      // Al arrancar, el aviso derivado desaparece sin escribir nada.
      await post(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/depart`,
        ctx.supervisorCookie,
        {},
      );
      const after = await getJson(ctx, '/api/v1/dispatch/board', { cookie: ctx.supervisorCookie });
      const afterBoard = after.body as unknown as import('@geokontrol/core').DispatchBoard;
      expect(afterBoard.notStarted).toHaveLength(0);
      expect(ctx.pool.dispatchEvents.filter((event) => event.event_type === 'trip_closed')).toHaveLength(0);
    } finally {
      await ctx.app.close();
    }
  });

  /* ---------------- E05: cierre y exclusión del veredicto ---------------- */

  it('cierra el viaje en curso con autor, hora y bitácora (E05-REQ-48)', async () => {
    const ctx = await setupApp();
    try {
      const trip = await saveTripWith(ctx, {
        stops: [{ lat: 21.15, lng: -101.65, folio: 'F-9001' }],
      });
      const tripId = trip.detail.trip.id;
      await post(ctx, `/api/v1/dispatch/trips/${tripId}/depart`, ctx.supervisorCookie, {});

      const res = await post(ctx, `/api/v1/dispatch/trips/${tripId}/close`, ctx.supervisorCookie, {
        reason: 'Regresó antes',
      });
      expect(res.statusCode).toBe(200);
      const detail = res.body as unknown as TripDetail;
      expect(detail.trip.status).toBe('cerrado');
      expect(detail.trip.closedAt).not.toBeNull();

      const stored = ctx.pool.trips.get(tripId)!;
      expect(stored.close_source).toBe('manual');
      expect(stored.closed_by).toBe(ctx.supervisor.id);
      const event = ctx.pool.dispatchEvents.find((row) => row.event_type === 'trip_closed');
      expect(event).toBeDefined();
      expect(event!.payload).toMatchObject({ reason: 'Regresó antes' });
      expect(event!.author_id).toBe(ctx.supervisor.id);
    } finally {
      await ctx.app.close();
    }
  });

  it('rechaza el cierre fuera de curso, el segundo cierre y la hora imposible (E05-REQ-49, E05-REQ-50)', async () => {
    const ctx = await setupApp();
    try {
      const trip = await saveTripWith(ctx, {
        stops: [{ lat: 21.15, lng: -101.65, folio: 'F-9001' }],
      });
      const tripId = trip.detail.trip.id;

      const assigned = await post(ctx, `/api/v1/dispatch/trips/${tripId}/close`, ctx.supervisorCookie, {});
      expect(assigned.statusCode).toBe(409);
      expect(assigned.body.code).toBe('TRIP_NOT_CLOSABLE');
      expect(ctx.pool.trips.get(tripId)!.status).toBe('asignado');

      await post(ctx, `/api/v1/dispatch/trips/${tripId}/depart`, ctx.supervisorCookie, {});

      const before = await post(ctx, `/api/v1/dispatch/trips/${tripId}/close`, ctx.supervisorCookie, {
        closedAt: new Date(Date.now() - 48 * 3_600_000).toISOString(),
      });
      expect(before.statusCode).toBe(400);
      expect(before.body.code).toBe('VALIDATION_ERROR');
      expect((before.body.fields as Record<string, string[]>).closedAt).toBeTruthy();

      const future = await post(ctx, `/api/v1/dispatch/trips/${tripId}/close`, ctx.supervisorCookie, {
        closedAt: new Date(Date.now() + 3_600_000).toISOString(),
      });
      expect(future.statusCode).toBe(400);
      expect((future.body.fields as Record<string, string[]>).closedAt).toBeTruthy();

      expect(
        (await post(ctx, `/api/v1/dispatch/trips/${tripId}/close`, ctx.supervisorCookie, {})).statusCode,
      ).toBe(200);

      const again = await post(ctx, `/api/v1/dispatch/trips/${tripId}/close`, ctx.supervisorCookie, {});
      expect(again.statusCode).toBe(409);
      expect(again.body.code).toBe('TRIP_ALREADY_CLOSED');
    } finally {
      await ctx.app.close();
    }
  });

  it('excluye el veredicto de un viaje cerrado y rechaza el no excluible (E05-REQ-57)', async () => {
    const ctx = await setupApp();
    try {
      const trip = await saveTripWith(ctx, {
        stops: [{ lat: 21.15, lng: -101.65, folio: 'F-9001' }],
      });
      const tripId = trip.detail.trip.id;

      const open = await post(ctx, `/api/v1/dispatch/trips/${tripId}/exclude`, ctx.supervisorCookie, {
        reason: 'Ruta de prueba',
      });
      expect(open.statusCode).toBe(409);
      expect(open.body.code).toBe('TRIP_NOT_EXCLUDABLE');

      await post(ctx, `/api/v1/dispatch/trips/${tripId}/depart`, ctx.supervisorCookie, {});
      await post(ctx, `/api/v1/dispatch/trips/${tripId}/close`, ctx.supervisorCookie, {});

      const noReason = await post(ctx, `/api/v1/dispatch/trips/${tripId}/exclude`, ctx.supervisorCookie, {
        reason: '   ',
      });
      expect(noReason.statusCode).toBe(400);
      expect((noReason.body.fields as Record<string, string[]>).reason).toBeTruthy();

      const excluded = await post(ctx, `/api/v1/dispatch/trips/${tripId}/exclude`, ctx.supervisorCookie, {
        reason: 'Ruta de prueba',
      });
      expect(excluded.statusCode).toBe(200);
      const detail = excluded.body as unknown as TripDetail;
      // Excluir no cambia el estado del viaje.
      expect(detail.trip.status).toBe('cerrado');
      expect(ctx.pool.verdicts.get(tripId)).toMatchObject({ verdict: 'excluido' });
    } finally {
      await ctx.app.close();
    }
  });

  it('MANUAL_PENDING_CANCEL: rechaza el cierre manual con folios y concluir primero', async () => {
    const ctx = await setupApp();
    try {
      const trip = await saveTripWith(ctx, {
        stops: [{ lat: 21.15, lng: -101.65, folio: 'F-PEND-1' }],
      });
      const tripId = trip.detail.trip.id;
      await post(ctx, `/api/v1/dispatch/trips/${tripId}/depart`, ctx.supervisorCookie, {});
      const orderId = trip.seeded[0]!.orderIds[0]!;
      const order = ctx.pool.orders.get(orderId)!;
      order.status = 'cancelacion_solicitada';
      seedCancellationNotice(ctx.pool, order, ctx.supervisor.id);

      const res = await post(ctx, `/api/v1/dispatch/trips/${tripId}/close`, ctx.supervisorCookie, {
        reason: 'Intento de cierre',
      });
      expect(res.statusCode).toBe(409);
      expect(res.body.code).toBe('TRIP_HAS_PENDING_CANCELLATIONS');
      expect(String(res.body.message)).toContain('F-PEND-1');
      expect(String(res.body.message)).toMatch(/concluir primero/i);
      expect(ctx.pool.trips.get(tripId)!.status).toBe('en_curso');
      expect(
        ctx.pool.dispatchEvents.filter((event) => event.event_type === 'trip_closed'),
      ).toHaveLength(0);
    } finally {
      await ctx.app.close();
    }
  });

  it('B1: resuelve pedidos abiertos de un viaje cerrado con dos destinos, historia y auditoría', async () => {
    const ctx = await setupApp();
    try {
      const trip = await saveTripWith(ctx, {
        stops: [
          { lat: 21.15, lng: -101.65, folio: 'F-RES-1' },
          { lat: 21.25, lng: -101.75, folio: 'F-RES-2' },
          { lat: 21.35, lng: -101.85, folio: 'F-RES-3' },
        ],
      });
      const tripId = trip.detail.trip.id;
      await post(ctx, `/api/v1/dispatch/trips/${tripId}/depart`, ctx.supervisorCookie, {});
      const closed = await post(ctx, `/api/v1/dispatch/trips/${tripId}/close`, ctx.supervisorCookie, {});
      expect(closed.statusCode).toBe(200);

      const [order1, order2, order3] = trip.seeded.map((item) => item.orderIds[0]!);
      const order2Record = ctx.pool.orders.get(order2!)!;
      order2Record.status = 'cancelacion_solicitada';
      const notice = seedCancellationNotice(ctx.pool, order2Record, ctx.supervisor.id);
      // Pedido ya entregado: es inconsistencia histórica y no se toca.
      ctx.pool.deliveryEvents.add(order3!);

      const before = await getJson(ctx, `/api/v1/dispatch/trips/${tripId}`, {
        cookie: ctx.supervisorCookie,
      });
      expect(before.statusCode).toBe(200);
      expect((before.body as unknown as TripDetail).resolvableOrders).toEqual([
        { orderId: order1, erpFolio: 'F-RES-1', effect: 'capturado' },
        { orderId: order2, erpFolio: 'F-RES-2', effect: 'cancelado' },
      ]);

      const resolved = await post(
        ctx,
        `/api/v1/dispatch/trips/${tripId}/resolve-open-orders`,
        ctx.supervisorCookie,
        { reason: 'Dependencia cerrada' },
      );
      expect(resolved.statusCode).toBe(200);
      const body = resolved.body as unknown as {
        trip: TripDetail;
        resolvedOrders: Array<{ orderId: string; erpFolio: string; effect: string }>;
      };
      expect(body.resolvedOrders).toEqual([
        { orderId: order1, erpFolio: 'F-RES-1', effect: 'capturado' },
        { orderId: order2, erpFolio: 'F-RES-2', effect: 'cancelado' },
      ]);
      expect(body.trip.trip.status).toBe('cerrado');
      expect(body.trip.resolvableOrders).toEqual([]);

      expect(ctx.pool.orders.get(order1!)!.status).toBe('capturado');
      expect(ctx.pool.orders.get(order2!)!.status).toBe('cancelado');
      expect(ctx.pool.orders.get(order3!)!.status).toBe('asignado');
      expect(notice.status).toBe('resolved');
      expect(notice.resolved_by).toBe(ctx.supervisor.id);

      // La fila histórica permanece: los resueltos se marcan liberados y el
      // entregado conserva su vínculo activo.
      expect(ctx.pool.tripStopOrders).toHaveLength(3);
      const released = ctx.pool.tripStopOrders.filter((link) => link.released_at !== null);
      expect(released.map((link) => link.order_id).sort()).toEqual([order1, order2].sort());
      for (const link of released) {
        expect(link.released_by).toBe(ctx.supervisor.id);
        expect(link.release_reason).toBe('Dependencia cerrada');
      }
      const untouched = ctx.pool.tripStopOrders.find((link) => link.order_id === order3)!;
      expect(untouched.released_at).toBeNull();

      const audit = ctx.pool.auditEvents.filter(
        (event) => event.event_type === 'released_from_closed_trip',
      );
      expect(audit).toHaveLength(2);
      expect(audit.find((event) => event.order_id === order1)!.payload).toMatchObject({
        tripId,
        previousStatus: 'asignado',
        nextStatus: 'capturado',
        reason: 'Dependencia cerrada',
      });
      expect(audit.find((event) => event.order_id === order2)!.payload).toMatchObject({
        tripId,
        previousStatus: 'cancelacion_solicitada',
        nextStatus: 'cancelado',
        reason: 'Dependencia cerrada',
      });
      expect(audit.some((event) => event.order_id === order3)).toBe(false);

      const dispatchEvent = ctx.pool.dispatchEvents.find(
        (event) => event.event_type === 'open_orders_resolved',
      );
      expect(dispatchEvent).toBeDefined();
      expect(dispatchEvent!.author_id).toBe(ctx.supervisor.id);
      expect(dispatchEvent!.payload).toMatchObject({
        reason: 'Dependencia cerrada',
        resolvedOrders: body.resolvedOrders,
        releasedCount: 2,
      });

      const again = await post(
        ctx,
        `/api/v1/dispatch/trips/${tripId}/resolve-open-orders`,
        ctx.supervisorCookie,
        {},
      );
      expect(again.statusCode).toBe(409);
      expect(again.body.code).toBe('TRIP_NOT_RESOLVABLE');
    } finally {
      await ctx.app.close();
    }
  });

  it('B1 RESOLVE_EMPTY_OR_STATE: rechaza viaje no cerrado o sin pedidos elegibles sin cambios', async () => {
    const ctx = await setupApp();
    try {
      const openTrip = await saveTripWith(ctx, {
        stops: [{ lat: 21.15, lng: -101.65, folio: 'F-OPEN-1' }],
      });
      const openId = openTrip.detail.trip.id;
      const notClosed = await post(
        ctx,
        `/api/v1/dispatch/trips/${openId}/resolve-open-orders`,
        ctx.supervisorCookie,
        {},
      );
      expect(notClosed.statusCode).toBe(409);
      expect(notClosed.body.code).toBe('TRIP_NOT_RESOLVABLE');
      expect(ctx.pool.orders.get(openTrip.seeded[0]!.orderIds[0]!)!.status).toBe('asignado');
      expect(ctx.pool.tripStopOrders.every((link) => link.released_at === null)).toBe(true);

      // Viaje cerrado cuyos pedidos ya tienen evento: no hay nada elegible.
      const deliveredTrip = await saveTripWith(ctx, {
        stops: [{ lat: 21.25, lng: -101.75, folio: 'F-DEL-1' }],
        unitCode: 'U-91',
        operatorName: 'Luis Segundo',
      });
      const deliveredId = deliveredTrip.detail.trip.id;
      const deliveredOrderId = deliveredTrip.seeded[0]!.orderIds[0]!;
      ctx.pool.deliveryEvents.add(deliveredOrderId);
      ctx.pool.trips.get(deliveredId)!.status = 'cerrado';
      ctx.pool.trips.get(deliveredId)!.closed_at = new Date();

      const empty = await post(
        ctx,
        `/api/v1/dispatch/trips/${deliveredId}/resolve-open-orders`,
        ctx.supervisorCookie,
        {},
      );
      expect(empty.statusCode).toBe(409);
      expect(empty.body.code).toBe('TRIP_NOT_RESOLVABLE');
      expect(ctx.pool.orders.get(deliveredOrderId)!.status).toBe('asignado');
      expect(
        ctx.pool.dispatchEvents.filter((event) => event.event_type === 'open_orders_resolved'),
      ).toHaveLength(0);
      expect(
        ctx.pool.auditEvents.filter((event) => event.event_type === 'released_from_closed_trip'),
      ).toHaveLength(0);

      // El dueño no ejecuta la escritura de despacho.
      const owner = await post(
        ctx,
        `/api/v1/dispatch/trips/${deliveredId}/resolve-open-orders`,
        ctx.duenoCookie,
        {},
      );
      expect(owner.statusCode).toBe(403);
    } finally {
      await ctx.app.close();
    }
  });
});

describe('E02-S5 huecos de la matriz', () => {
  async function tripWith(
    ctx: Ctx,
    stops: Array<{ lat: number; lng: number; folio: string }>,
  ) {
    const seeded = stops.map((stop) =>
      seedShipmentWithOrders(ctx.pool, {
        lat: stop.lat,
        lng: stop.lng,
        orders: [{ erpFolio: stop.folio, customerName: `Cliente ${stop.folio}` }],
      }),
    );
    const unit = seedUnit(ctx.pool, 'U-95');
    const operator = seedOperator(ctx.pool, 'Ana Torres');
    const draft = draftId();
    await reserveDraft(
      ctx,
      draft,
      seeded.map((item) => item.shipment.id),
    );
    ctx.setOsrmPlan({ stops: seeded.length, order: seeded.map((_, index) => index + 1) });
    const saved = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, {
      draftId: draft,
      departureAt: new Date().toISOString(),
      orderMode: 'manual',
      unitId: unit.id,
      operatorId: operator.id,
      stops: seeded.map((item, index) => entregaStop(`s-${index + 1}`, item.shipment.id)),
    });
    expect(saved.statusCode).toBe(201);
    return {
      detail: saved.body as unknown as TripDetail,
      seeded,
      unit,
      operator,
      stops: seeded.map((item, index) => entregaStop(`s-${index + 1}`, item.shipment.id)),
    };
  }

  it('rechaza agregar un envío cuyos pedidos ya no están capturado', async () => {
    const ctx = await setupApp();
    try {
      const trip = await tripWith(ctx, [{ lat: 21.15, lng: -101.65, folio: 'F-9101' }]);
      const extra = seedShipmentWithOrders(ctx.pool, {
        lat: 21.25,
        lng: -101.75,
        orders: [{ erpFolio: 'F-9102', customerName: 'Cliente F-9102', status: 'asignado' }],
      });
      ctx.setOsrmPlan({ stops: 2, order: [1, 2] });

      const res = await patch(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/stops`,
        ctx.supervisorCookie,
        {
          orderMode: 'manual',
          stops: [...trip.stops, entregaStop('s-x', extra.shipment.id)],
        },
      );
      expect(res.statusCode).toBe(409);
      expect(res.body.code).toBe('SHIPMENT_CHANGED');
    } finally {
      await ctx.app.close();
    }
  });

  it('rechaza quitar un envío con cancelación solicitada pendiente', async () => {
    const ctx = await setupApp();
    try {
      const trip = await tripWith(ctx, [
        { lat: 21.15, lng: -101.65, folio: 'F-9103' },
        { lat: 21.25, lng: -101.75, folio: 'F-9104' },
      ]);
      const requested = trip.seeded[0]!.orderIds[0]!;
      ctx.pool.orders.get(requested)!.status = 'cancelacion_solicitada';
      ctx.setOsrmPlan({ stops: 1, order: [1] });

      const res = await patch(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/stops`,
        ctx.supervisorCookie,
        { orderMode: 'manual', stops: [trip.stops[1]!] },
      );
      expect(res.statusCode).toBe(409);
      expect(res.body.code).toBe('SHIPMENT_CHANGED');
    } finally {
      await ctx.app.close();
    }
  });

  it('rechaza la edición con el ruteo caído', async () => {
    const ctx = await setupApp();
    try {
      const trip = await tripWith(ctx, [{ lat: 21.15, lng: -101.65, folio: 'F-9105' }]);
      ctx.setOsrmMode('down');
      const res = await patch(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/stops`,
        ctx.supervisorCookie,
        { orderMode: 'manual', stops: trip.stops },
      );
      expect(res.statusCode).toBe(409);
      expect(res.body.code).toBe('ROUTE_UNAVAILABLE');
    } finally {
      await ctx.app.close();
    }
  });

  it('rechaza concluir un pedido que ya no está en cancelación solicitada', async () => {
    const ctx = await setupApp();
    try {
      const trip = await tripWith(ctx, [
        { lat: 21.15, lng: -101.65, folio: 'F-9106' },
        { lat: 21.25, lng: -101.75, folio: 'F-9107' },
      ]);
      const res = await post(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/conclude-cancellation`,
        ctx.supervisorCookie,
        { orderId: trip.seeded[0]!.orderIds[0]! },
      );
      expect(res.statusCode).toBe(409);
      expect(res.body.code).toBe('SHIPMENT_CHANGED');
    } finally {
      await ctx.app.close();
    }
  });

  it('rechaza concluir con el ruteo caído cuando hay que recalcular', async () => {
    const ctx = await setupApp();
    try {
      const trip = await tripWith(ctx, [
        { lat: 21.15, lng: -101.65, folio: 'F-9108' },
        { lat: 21.25, lng: -101.75, folio: 'F-9109' },
      ]);
      const orderId = trip.seeded[0]!.orderIds[0]!;
      ctx.pool.orders.get(orderId)!.status = 'cancelacion_solicitada';
      ctx.setOsrmMode('down');
      const res = await post(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/conclude-cancellation`,
        ctx.supervisorCookie,
        { orderId },
      );
      expect(res.statusCode).toBe(409);
      expect(res.body.code).toBe('ROUTE_UNAVAILABLE');
    } finally {
      await ctx.app.close();
    }
  });

  it('con la última parada cancelada y el viaje en curso, el viaje sigue abierto', async () => {
    const ctx = await setupApp();
    try {
      const trip = await tripWith(ctx, [{ lat: 21.15, lng: -101.65, folio: 'F-9110' }]);
      await post(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/depart`,
        ctx.supervisorCookie,
        {},
      );
      const orderId = trip.seeded[0]!.orderIds[0]!;
      ctx.pool.orders.get(orderId)!.status = 'cancelacion_solicitada';
      seedCancellationNotice(ctx.pool, ctx.pool.orders.get(orderId)!, ctx.supervisor.id);

      const res = await post(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/conclude-cancellation`,
        ctx.supervisorCookie,
        { orderId },
      );
      expect(res.statusCode).toBe(200);
      const detail = res.body as unknown as TripDetail;
      expect(detail.stops).toHaveLength(0);
      expect(detail.trip.status).toBe('en_curso');
      expect(ctx.pool.orders.get(orderId)!.status).toBe('cancelado');
    } finally {
      await ctx.app.close();
    }
  });

  it('rechaza un cursor de otro listado en vez de devolver una página vacía', async () => {
    const ctx = await setupApp();
    try {
      const trip = await tripWith(ctx, [{ lat: 21.15, lng: -101.65, folio: 'F-9111' }]);
      const foreign = await getJson(
        ctx,
        `/api/v1/dispatch/trips?cursor=${crypto.randomUUID()}`,
        { cookie: ctx.supervisorCookie },
      );
      expect(foreign.statusCode).toBe(400);
      expect(foreign.body.code).toBe('VALIDATION_ERROR');

      // Un viaje de la lista sí pagina: la página siguiente empieza después de él.
      const first = await getJson(ctx, `/api/v1/dispatch/trips?cursor=${trip.detail.trip.id}`, {
        cookie: ctx.supervisorCookie,
      });
      expect(first.statusCode).toBe(200);
      const page = first.body as unknown as import('@geokontrol/core').TripListResponse;
      expect(page.items).toHaveLength(0);
      expect(page.counts.total).toBe(1);
    } finally {
      await ctx.app.close();
    }
  });

  it('traduce el choque del índice de secuencias a STOP_SEQUENCE_CONFLICT', async () => {
    const ctx = await setupApp();
    try {
      const trip = await tripWith(ctx, [{ lat: 21.15, lng: -101.65, folio: 'F-9112' }]);
      ctx.pool.failCommitWith(
        Object.assign(new Error('duplicate key value violates unique constraint'), {
          code: '23505',
          constraint: 'trip_stops_trip_sequence_key',
        }),
      );
      const res = await patch(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/stops`,
        ctx.supervisorCookie,
        { orderMode: 'manual', stops: trip.stops },
      );
      expect(res.statusCode).toBe(409);
      expect(res.body.code).toBe('STOP_SEQUENCE_CONFLICT');
    } finally {
      await ctx.app.close();
    }
  });

  it('muestra los totales del listado desde la versión más alta si falta la vigente', async () => {
    const ctx = await setupApp();
    try {
      const trip = await tripWith(ctx, [{ lat: 21.15, lng: -101.65, folio: 'F-9113' }]);
      // La marca `is_current` se pierde: el respaldo del detalle ya cae a la
      // versión más alta y el listado debe responder lo mismo (AD-23).
      for (const route of ctx.pool.plannedRoutes) {
        if (route.trip_id === trip.detail.trip.id) route.is_current = false;
      }
      const res = await getJson(ctx, '/api/v1/dispatch/trips', { cookie: ctx.supervisorCookie });
      expect(res.statusCode).toBe(200);
      const list = res.body as unknown as import('@geokontrol/core').TripListResponse;
      expect(list.items[0]!.totalDurationSeconds).toBe(
        trip.detail.plannedRoute.totalDurationSeconds,
      );
      expect(list.items[0]!.totalDistanceMeters).toBe(trip.detail.plannedRoute.totalDistanceMeters);
    } finally {
      await ctx.app.close();
    }
  });
});

describe('E02-S5 auditoría: costura, autoría y forma del viaje', () => {
  async function tripWith(
    ctx: Ctx,
    stops: Array<{ lat: number; lng: number; folio: string }>,
    departureAt?: string,
  ) {
    const seeded = stops.map((stop) =>
      seedShipmentWithOrders(ctx.pool, {
        lat: stop.lat,
        lng: stop.lng,
        orders: [{ erpFolio: stop.folio, customerName: `Cliente ${stop.folio}` }],
      }),
    );
    const unit = seedUnit(ctx.pool, 'U-97');
    const operator = seedOperator(ctx.pool, 'Ana Torres');
    const draft = draftId();
    await reserveDraft(
      ctx,
      draft,
      seeded.map((item) => item.shipment.id),
    );
    ctx.setOsrmPlan({ stops: seeded.length, order: seeded.map((_, index) => index + 1) });
    const saved = await post(ctx, '/api/v1/dispatch/trips', ctx.supervisorCookie, {
      draftId: draft,
      departureAt: departureAt ?? new Date().toISOString(),
      orderMode: 'manual',
      unitId: unit.id,
      operatorId: operator.id,
      stops: seeded.map((item, index) => entregaStop(`s-${index + 1}`, item.shipment.id)),
    });
    expect(saved.statusCode).toBe(201);
    return {
      detail: saved.body as unknown as TripDetail,
      seeded,
      unit,
      operator,
      stops: seeded.map((item, index) => entregaStop(`s-${index + 1}`, item.shipment.id)),
    };
  }

  it('la costura queda cerrada cuando INTERNAL_API_TOKEN no está configurado', async () => {
    const ctx = await setupApp({ internalApiToken: '' });
    try {
      const trip = await tripWith(ctx, [{ lat: 21.15, lng: -101.65, folio: 'F-9201' }]);
      const url = '/api/v1/internal/dispatch/trips/start-by-unit';
      const occurredAt = new Date().toISOString();

      const noHeader = await postInternal(ctx, url, { unitId: trip.unit.id, occurredAt });
      expect(noHeader.statusCode).toBe(401);
      const anyToken = await postInternal(ctx, url, { unitId: trip.unit.id, occurredAt }, 'lo-que-sea');
      expect(anyToken.statusCode).toBe(401);
      expect(ctx.pool.trips.get(trip.detail.trip.id)!.status).toBe('asignado');
    } finally {
      await ctx.app.close();
    }
  });

  it('la salida manual deja autor y hora, y la de telemetría no inventa autor', async () => {
    const ctx = await setupApp();
    try {
      const manual = await tripWith(ctx, [{ lat: 21.15, lng: -101.65, folio: 'F-9202' }]);
      const occurredAt = new Date(Date.now() - 60_000).toISOString();
      const res = await post(
        ctx,
        `/api/v1/dispatch/trips/${manual.detail.trip.id}/depart`,
        ctx.supervisorCookie,
        { occurredAt },
      );
      expect(res.statusCode).toBe(200);
      const record = ctx.pool.trips.get(manual.detail.trip.id)!;
      expect(record.started_at?.toISOString().slice(0, 19)).toBe(occurredAt.slice(0, 19));
      expect(record.started_by).toBe(ctx.supervisor.id);

      const telemetry = await tripWith(ctx, [{ lat: 21.25, lng: -101.75, folio: 'F-9203' }]);
      const telemetryAt = new Date(Date.now() - 30_000).toISOString();
      const seam = await postInternal<{ started: boolean }>(
        ctx,
        '/api/v1/internal/dispatch/trips/start-by-unit',
        { unitId: telemetry.unit.id, occurredAt: telemetryAt },
        INTERNAL_TOKEN,
      );
      expect(seam.statusCode).toBe(200);
      expect(seam.body.started).toBe(true);
      const telemetryRecord = ctx.pool.trips.get(telemetry.detail.trip.id)!;
      expect(telemetryRecord.started_at?.toISOString().slice(0, 19)).toBe(telemetryAt.slice(0, 19));
      expect(telemetryRecord.started_by).toBeNull();
    } finally {
      await ctx.app.close();
    }
  });

  it('evalúa el aviso de arranque mudo en la salida manual, con y sin punto válido (E05-REQ-32)', async () => {
    const ctx = await setupApp();
    try {
      // Sin milisegundos: el doble guarda la hora con la precisión de `String(Date)`.
      const occurredAt = new Date(Math.floor((Date.now() - 60_000) / 1000) * 1000);
      const mute = await tripWith(ctx, [{ lat: 21.15, lng: -101.65, folio: 'F-9210' }]);
      const started = await post(
        ctx,
        `/api/v1/dispatch/trips/${mute.detail.trip.id}/depart`,
        ctx.supervisorCookie,
        { occurredAt: occurredAt.toISOString() },
      );
      expect(started.statusCode).toBe(200);
      const warning = ctx.pool.alerts.filter(
        (row) => row.dedupe_key === `arranque:${mute.detail.trip.id}`,
      );
      expect(warning).toHaveLength(1);
      expect(warning[0]!.type).toBe('arranque_sin_telemetria');
      expect(warning[0]!.unit_id).toBe(mute.unit.id);
      expect(warning[0]!.origin_time.toISOString()).toBe(occurredAt.toISOString());

      // Con un punto válido en los treinta minutos previos no hay aviso.
      const heard = await tripWith(ctx, [{ lat: 21.25, lng: -101.75, folio: 'F-9211' }]);
      const heardAt = new Date(Math.floor((Date.now() - 30_000) / 1000) * 1000);
      ctx.pool.telemetryPoints.push({
        unit_id: heard.unit.id,
        origin_time: new Date(heardAt.getTime() - 2 * 60_000),
        valid: true,
      });
      const second = await post(
        ctx,
        `/api/v1/dispatch/trips/${heard.detail.trip.id}/depart`,
        ctx.supervisorCookie,
        { occurredAt: heardAt.toISOString() },
      );
      expect(second.statusCode).toBe(200);
      expect(
        ctx.pool.alerts.filter((row) => row.dedupe_key === `arranque:${heard.detail.trip.id}`),
      ).toHaveLength(0);
    } finally {
      await ctx.app.close();
    }
  });

  it('la costura devuelve el arranque de E02 aunque falle el aviso de arranque mudo (E05-REQ-32)', async () => {
    const ctx = await setupApp();
    try {
      const trip = await tripWith(ctx, [{ lat: 21.15, lng: -101.65, folio: 'F-9212' }]);
      const occurredAt = new Date(Date.now() - 45_000);
      ctx.pool.failNextAlert();

      const seam = await postInternal<{ started: boolean; trip: { tripId: string } | null }>(
        ctx,
        '/api/v1/internal/dispatch/trips/start-by-unit',
        { unitId: trip.unit.id, occurredAt: occurredAt.toISOString() },
        INTERNAL_TOKEN,
      );

      // El aviso es de E05: su fallo no convierte en `500` una salida que ya
      // ocurrió ni revierte la transición.
      expect(seam.statusCode).toBe(200);
      expect(seam.body.started).toBe(true);
      expect(ctx.pool.trips.get(trip.detail.trip.id)!.status).toBe('en_curso');
      expect(
        ctx.pool.alerts.filter((row) => row.dedupe_key === `arranque:${trip.detail.trip.id}`),
      ).toHaveLength(0);
    } finally {
      await ctx.app.close();
    }
  });

  it('la costura responde el arranque aunque el colector del aviso reviente (E05-REQ-32)', async () => {
    const ctx = await setupApp();
    try {
      const trip = await tripWith(ctx, [{ lat: 21.15, lng: -101.65, folio: 'F-9213' }]);
      const occurredAt = new Date(Date.now() - 45_000);
      // El aviso falla y el colector del error también: ninguna de las dos cosas
      // puede convertir en error una transición de E02 ya confirmada.
      ctx.pool.failNextAlert();
      let collected = 0;

      const response = await startTripAndWarn(ctx.pool, {
        unitId: trip.unit.id,
        occurredAt,
        appTimezone: TZ,
        onWarnError: () => {
          collected += 1;
          throw new Error('logger roto');
        },
      });

      expect(collected).toBe(1);
      expect(response.started).toBe(true);
      expect(response.trip?.status).toBe('en_curso');
      expect(ctx.pool.trips.get(trip.detail.trip.id)!.status).toBe('en_curso');
    } finally {
      await ctx.app.close();
    }
  });

  it('la costura no arranca un viaje abierto de otro día', async () => {
    const ctx = await setupApp();
    try {
      const yesterday = new Date(Date.now() - 26 * 3600_000).toISOString();
      const trip = await tripWith(
        ctx,
        [{ lat: 21.15, lng: -101.65, folio: 'F-9204' }],
        yesterday,
      );
      const seam = await postInternal<{ started: boolean; trip: unknown }>(
        ctx,
        '/api/v1/internal/dispatch/trips/start-by-unit',
        { unitId: trip.unit.id, occurredAt: new Date().toISOString() },
        INTERNAL_TOKEN,
      );
      expect(seam.statusCode).toBe(200);
      expect(seam.body.started).toBe(false);
      expect(seam.body.trip).toBeNull();
      expect(ctx.pool.trips.get(trip.detail.trip.id)!.status).toBe('asignado');
    } finally {
      await ctx.app.close();
    }
  });

  it('rechaza corregir la tripulación con un operador que ya va en otro viaje', async () => {
    const ctx = await setupApp();
    try {
      const first = await tripWith(ctx, [{ lat: 21.15, lng: -101.65, folio: 'F-9205' }]);
      const second = await tripWith(ctx, [{ lat: 21.25, lng: -101.75, folio: 'F-9206' }]);
      const res = await patch(
        ctx,
        `/api/v1/dispatch/trips/${second.detail.trip.id}/crew`,
        ctx.supervisorCookie,
        { operatorId: first.operator.id },
      );
      expect(res.statusCode).toBe(409);
      expect(res.body.code).toBe('TRIP_OPERATOR_BUSY');
      expect(res.body.fields).toMatchObject({ conflictTripNumber: ['V-01'] });
    } finally {
      await ctx.app.close();
    }
  });

  it('la edición no admite dejar el viaje sin entregas ni pedir una comida sola', async () => {
    const ctx = await setupApp();
    try {
      const trip = await tripWith(ctx, [{ lat: 21.15, lng: -101.65, folio: 'F-9207' }]);
      ctx.setOsrmPlan({ stops: 0 });
      const res = await patch(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/stops`,
        ctx.supervisorCookie,
        { orderMode: 'manual', stops: [mealStop('s-comida')] },
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.code).toBe('STOP_TYPE_INVALID_FOR_TRIP');
    } finally {
      await ctx.app.close();
    }
  });

  it('rechaza una salida editada que cae en otro día operativo', async () => {
    const ctx = await setupApp();
    try {
      const trip = await tripWith(ctx, [{ lat: 21.15, lng: -101.65, folio: 'F-9208' }]);
      const nextDay = new Date(new Date(trip.detail.trip.plannedDepartureAt).getTime() + 86_400_000);
      const res = await patch(
        ctx,
        `/api/v1/dispatch/trips/${trip.detail.trip.id}/stops`,
        ctx.supervisorCookie,
        {
          departureAt: nextDay.toISOString(),
          orderMode: 'manual',
          stops: trip.stops,
        },
      );
      expect(res.statusCode).toBe(409);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(res.body.message).toContain('día operativo');
    } finally {
      await ctx.app.close();
    }
  });
});
