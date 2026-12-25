import {
  AppError,
  ERROR_CODES,
  type MobileRouteSheet,
  type MobileStop,
  type MobileStopOrder,
  type MobileTripRef,
  type SheetState,
  type TripState,
  type TripStatus,
} from '@geokontrol/core';
import type { DbClient } from '../db.js';
import { hashSheetRevision } from './crypto.js';

function toIso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toDateOnly(value: string | Date): string {
  if (typeof value === 'string') return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

export function sheetStateForTripStatus(status: TripStatus): SheetState {
  if (status === 'cerrado') return 'cerrada_solo_lectura';
  if (status === 'cancelado') return 'cancelada_solo_lectura';
  return 'activa';
}

interface TripRow {
  id: string;
  trip_number: number | string;
  operational_date: string | Date;
  status: TripStatus;
  started_at: Date | string | null;
  closed_at: Date | string | null;
  unit_id: string;
  unit_code: string;
  unit_plate: string | null;
  operator_id: string;
  operator_full_name: string;
}

export async function loadMobileTripRef(
  db: DbClient,
  tripId: string,
): Promise<MobileTripRef | null> {
  const result = await db.query<TripRow>(
    `SELECT t.id, t.trip_number, t.operational_date::text AS operational_date, t.status,
            t.started_at, t.closed_at,
            u.id AS unit_id, u.code AS unit_code, u.plate AS unit_plate,
            o.id AS operator_id, o.full_name AS operator_full_name
       FROM trips t
       JOIN units u ON u.id = t.unit_id
       JOIN operators o ON o.id = t.operator_id
      WHERE t.id = $1`,
    [tripId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    tripId: row.id,
    tripNumber: Number(row.trip_number),
    operationalDate: toDateOnly(row.operational_date),
    status: row.status,
    unit: { id: row.unit_id, code: row.unit_code, plate: row.unit_plate },
  };
}

export interface BuiltRouteSheet {
  routeSheet: MobileRouteSheet;
  sheetRevision: string;
}

export async function buildRouteSheet(
  db: DbClient,
  tripId: string,
): Promise<BuiltRouteSheet> {
  const tripResult = await db.query<TripRow>(
    `SELECT t.id, t.trip_number, t.operational_date::text AS operational_date, t.status,
            t.started_at, t.closed_at,
            u.id AS unit_id, u.code AS unit_code, u.plate AS unit_plate,
            o.id AS operator_id, o.full_name AS operator_full_name
       FROM trips t
       JOIN units u ON u.id = t.unit_id
       JOIN operators o ON o.id = t.operator_id
      WHERE t.id = $1`,
    [tripId],
  );
  const trip = tripResult.rows[0];
  if (!trip) {
    throw new AppError(
      404,
      ERROR_CODES.MOBILE_TRIP_NOT_PUBLISHED,
      'Este teléfono no tiene un viaje publicado.',
    );
  }

  const assistantsResult = await db.query<{
    assistant_id: string;
    full_name: string;
    position: number;
  }>(
    `SELECT ta.assistant_id, a.full_name, ta.position
       FROM trip_assistants ta
       JOIN assistants a ON a.id = ta.assistant_id
      WHERE ta.trip_id = $1
      ORDER BY ta.position ASC`,
    [tripId],
  );

  const stopsResult = await db.query<{
    id: string;
    sequence: number;
    stop_type: MobileStop['stopType'];
    label: string | null;
  }>(
    `SELECT id, sequence, stop_type, label
       FROM trip_stops
      WHERE trip_id = $1
      ORDER BY sequence ASC`,
    [tripId],
  );

  const stops: MobileStop[] = stopsResult.rows.map((stop) => ({
    id: stop.id,
    sequence: Number(stop.sequence),
    stopType: stop.stop_type,
    label: stop.label,
    orders: [],
  }));

  if (stops.length > 0) {
    const ordersResult = await db.query<{
      trip_stop_id: string;
      id: string;
      erp_folio: string;
      customer_name_snapshot: string;
      delivery_address_snapshot: string;
      delivery_references_snapshot: string | null;
      contact_phone: string;
      delivery_window_text: string;
      status: MobileStopOrder['status'];
    }>(
      `SELECT tso.trip_stop_id,
              o.id, o.erp_folio, o.customer_name_snapshot,
              o.delivery_address_snapshot, o.delivery_references_snapshot,
              o.contact_phone, o.delivery_window_text, o.status
         FROM trip_stop_orders tso
         JOIN orders o ON o.id = tso.order_id
        WHERE tso.trip_stop_id = ANY($1::uuid[])
        ORDER BY o.erp_folio ASC, o.id ASC`,
      [stops.map((stop) => stop.id)],
    );
    const ordersByStop = new Map<string, MobileStopOrder[]>();
    for (const row of ordersResult.rows) {
      const list = ordersByStop.get(row.trip_stop_id) ?? [];
      list.push({
        id: row.id,
        erpFolio: row.erp_folio,
        customerNameSnapshot: row.customer_name_snapshot,
        deliveryAddressSnapshot: row.delivery_address_snapshot,
        deliveryReferencesSnapshot: row.delivery_references_snapshot,
        contactPhone: row.contact_phone,
        deliveryWindowText: row.delivery_window_text,
        status: row.status,
      });
      ordersByStop.set(row.trip_stop_id, list);
    }
    for (const stop of stops) {
      stop.orders = ordersByStop.get(stop.id) ?? [];
    }
  }

  const sheetState = sheetStateForTripStatus(trip.status);
  const canOperate = trip.status === 'en_curso';
  const routeSheet: MobileRouteSheet = {
    sheetState,
    trip: {
      id: trip.id,
      tripNumber: Number(trip.trip_number),
      operationalDate: toDateOnly(trip.operational_date),
      status: trip.status,
      unit: { id: trip.unit_id, code: trip.unit_code, plate: trip.unit_plate },
      operator: { id: trip.operator_id, fullName: trip.operator_full_name },
      assistants: assistantsResult.rows.map((row) => ({
        assistantId: row.assistant_id,
        fullName: row.full_name,
        position: Number(row.position),
      })),
      startedAt: toIso(trip.started_at),
      closedAt: toIso(trip.closed_at),
    },
    canCaptureDeliveries: canOperate,
    canCaptureGps: canOperate,
    canSignalClose: canOperate,
    stops,
  };

  return { routeSheet, sheetRevision: hashSheetRevision(routeSheet) };
}

export function tripStateFromSheet(
  routeSheet: MobileRouteSheet,
  sheetRevision: string,
): TripState {
  return {
    tripId: routeSheet.trip.id,
    tripNumber: routeSheet.trip.tripNumber,
    status: routeSheet.trip.status,
    sheetState: routeSheet.sheetState,
    unitId: routeSheet.trip.unit.id,
    unitCode: routeSheet.trip.unit.code,
    operator: routeSheet.trip.operator,
    canCaptureDeliveries: routeSheet.canCaptureDeliveries,
    canCaptureGps: routeSheet.canCaptureGps,
    canSignalClose: routeSheet.canSignalClose,
    sheetRevision,
  };
}
