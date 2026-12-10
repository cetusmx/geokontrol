import type { PoolClient } from 'pg';
import type {
  DispatchReservationSummary,
  DispatchShipment,
  ListDispatchShipmentsResponse,
  MergeDispatchShipmentResponse,
  ShipmentOrderRef,
  SuggestedShipmentPair,
} from '@geokontrol/core';
import { AppError, ERROR_CODES } from '@geokontrol/core';
import { distanceMeters, haversineMeters, SHIPMENT_MERGE_RADIUS_M } from './geo.js';

/** Solo los pedidos `capturado` están pendientes de despacho (E02-REQ-01). */
const PENDING_ORDER_STATUS = 'capturado';

/** Estados que ya viven dentro de un viaje y bloquean la fusión (E02-REQ-04). */
const IN_TRIP_ORDER_STATUSES = ['asignado', 'cancelacion_solicitada'] as const;

const MAX_SUGGESTED_PAIRS = 20;

interface PendingOrderRow {
  id: string;
  delivery_lat: string;
  delivery_lng: string;
  delivery_point_id: string;
  created_at: Date | string;
}

interface ShipmentRow {
  id: string;
  delivery_point_id: string | null;
  lat: string;
  lng: string;
  has_trip_orders?: boolean;
}

interface ShipmentOrderRow {
  id: string;
  shipment_id: string;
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
  initial_eta_seconds: number;
  initial_distance_meters: number;
}

interface ReservationRow {
  shipment_id: string;
  supervisor_id: string;
  supervisor_name: string;
  draft_id: string;
  created_at: Date | string;
  expires_at: Date | string;
}

interface MergeOrderRow {
  id: string;
  shipment_id: string;
  status: string;
}

export interface ShipmentRecord {
  shipment: DispatchShipment;
  /** Sin reserva ajena y sin pedidos ya asignados a un viaje. */
  eligibleForMerge: boolean;
}

function normalizeCoordinate(value: string | number): string {
  return Number(value).toFixed(6);
}

/**
 * Materializa el envío por coordenada de cada pedido pendiente que aún no tiene
 * `shipment_id` (AD-20). Es idempotente: `ON CONFLICT (lat, lng) DO NOTHING` más
 * una relectura, para que dos aperturas simultáneas no dejen pedidos huérfanos ni
 * envíos duplicados (E02-REQ-05).
 */
export async function ensureShipmentsForOrders(
  client: PoolClient,
  authorId: string,
  orderIds?: string[],
): Promise<void> {
  const params: unknown[] = [];
  let orderFilter = '';
  if (orderIds && orderIds.length > 0) {
    params.push(orderIds);
    orderFilter = ' AND id = ANY($1::uuid[])';
  }

  const pendingRes = await client.query<PendingOrderRow>(
    `SELECT id, delivery_lat, delivery_lng, delivery_point_id, created_at
     FROM orders
     WHERE shipment_id IS NULL
       AND status = '${PENDING_ORDER_STATUS}'${orderFilter}
     ORDER BY created_at ASC, id ASC`,
    params,
  );

  if (pendingRes.rows.length === 0) {
    return;
  }

  // El pedido más antiguo manda el punto de referencia y la fecha del envío.
  const groups = new Map<string, PendingOrderRow[]>();
  for (const row of pendingRes.rows) {
    const key = `${normalizeCoordinate(row.delivery_lat)}|${normalizeCoordinate(row.delivery_lng)}`;
    const list = groups.get(key);
    if (list) {
      list.push(row);
    } else {
      groups.set(key, [row]);
    }
  }

  for (const group of groups.values()) {
    const first = group[0]!;
    const lat = normalizeCoordinate(first.delivery_lat);
    const lng = normalizeCoordinate(first.delivery_lng);

    const insertRes = await client.query<{ id: string }>(
      `INSERT INTO dispatch_shipments (delivery_point_id, lat, lng, created_by)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (lat, lng) DO NOTHING
       RETURNING id`,
      [first.delivery_point_id, lat, lng, authorId],
    );

    let shipmentId = insertRes.rows[0]?.id;
    if (!shipmentId) {
      const existingRes = await client.query<{ id: string }>(
        `SELECT id FROM dispatch_shipments WHERE lat = $1 AND lng = $2`,
        [lat, lng],
      );
      shipmentId = existingRes.rows[0]?.id;
    }

    if (!shipmentId) {
      throw new AppError(
        500,
        ERROR_CODES.INTERNAL_ERROR,
        'No se pudo materializar el envío de la coordenada.',
      );
    }

    await client.query(
      `UPDATE orders
       SET shipment_id = $1
       WHERE id = ANY($2::uuid[])
         AND shipment_id IS NULL`,
      [shipmentId, group.map((row) => row.id)],
    );
  }
}

function buildOrderRef(row: ShipmentOrderRow): ShipmentOrderRef {
  return {
    id: row.id,
    erpFolio: row.erp_folio,
    customerId: row.customer_id,
    customerNameSnapshot: row.customer_name_snapshot,
    deliveryAddressSnapshot: row.delivery_address_snapshot,
    deliveryLat: Number(row.delivery_lat),
    deliveryLng: Number(row.delivery_lng),
    contactPhone: row.contact_phone,
    deliveryWindowText: row.delivery_window_text,
    jointDeliveryGroupId: row.joint_delivery_group_id,
    probableDeliveryDate: row.probable_delivery_date,
    status: row.status as ShipmentOrderRef['status'],
  };
}

function buildReservationSummary(
  row: ReservationRow | undefined,
  actorId: string,
): DispatchReservationSummary | null {
  if (!row) return null;
  return {
    supervisorId: row.supervisor_id,
    supervisorName: row.supervisor_name,
    draftId: row.draft_id,
    reservedAt: new Date(row.created_at).toISOString(),
    expiresAt: new Date(row.expires_at).toISOString(),
    mine: row.supervisor_id === actorId,
  };
}

/**
 * Lee los envíos con al menos un pedido pendiente y arma su DTO completo:
 * pedidos, clientes, fecha de entrega más antigua y elegibilidad de fusión.
 */
export async function loadShipments(
  client: PoolClient,
  actorId: string,
  shipmentIds?: string[],
): Promise<ShipmentRecord[]> {
  const params: unknown[] = [];
  let idFilter = '';
  if (shipmentIds && shipmentIds.length > 0) {
    params.push(shipmentIds);
    idFilter = ' AND s.id = ANY($1::uuid[])';
  }

  const shipmentRes = await client.query<ShipmentRow>(
    `SELECT s.id,
            s.delivery_point_id,
            s.lat,
            s.lng,
            EXISTS (
              SELECT 1
              FROM orders o
              WHERE o.shipment_id = s.id
                AND o.status IN ('${IN_TRIP_ORDER_STATUSES.join("', '")}')
            ) AS has_trip_orders
     FROM dispatch_shipments s
     WHERE EXISTS (
       SELECT 1
       FROM orders o
       WHERE o.shipment_id = s.id
         AND o.status = '${PENDING_ORDER_STATUS}'
     )${idFilter}
     ORDER BY s.id ASC`,
    params,
  );

  if (shipmentRes.rows.length === 0) {
    return [];
  }

  const ids = shipmentRes.rows.map((row) => row.id);

  const ordersRes = await client.query<ShipmentOrderRow>(
    `SELECT o.id,
            o.shipment_id,
            o.erp_folio,
            o.customer_id,
            o.customer_name_snapshot,
            o.delivery_address_snapshot,
            o.delivery_lat,
            o.delivery_lng,
            o.contact_phone,
            o.delivery_window_text,
            o.joint_delivery_group_id,
            o.probable_delivery_date::text AS probable_delivery_date,
            o.status,
            o.initial_eta_seconds,
            o.initial_distance_meters
     FROM orders o
     WHERE o.shipment_id = ANY($1::uuid[])
       AND o.status = '${PENDING_ORDER_STATUS}'
     ORDER BY o.created_at ASC, o.id ASC`,
    [ids],
  );

  const reservationsRes = await client.query<ReservationRow>(
    `SELECT r.shipment_id,
            r.supervisor_id,
            u.full_name AS supervisor_name,
            r.draft_id,
            r.created_at,
            r.expires_at
     FROM dispatch_reservations r
     JOIN users u ON u.id = r.supervisor_id
     WHERE r.shipment_id = ANY($1::uuid[])
       AND r.released_at IS NULL
       AND r.expires_at > now()`,
    [ids],
  );

  const ordersByShipment = new Map<string, ShipmentOrderRow[]>();
  for (const row of ordersRes.rows) {
    const list = ordersByShipment.get(row.shipment_id);
    if (list) {
      list.push(row);
    } else {
      ordersByShipment.set(row.shipment_id, [row]);
    }
  }

  const reservationByShipment = new Map<string, ReservationRow>();
  for (const row of reservationsRes.rows) {
    reservationByShipment.set(row.shipment_id, row);
  }

  const records: ShipmentRecord[] = [];
  for (const shipmentRow of shipmentRes.rows) {
    const orders = ordersByShipment.get(shipmentRow.id) ?? [];
    if (orders.length === 0) continue;

    const firstOrder = orders[0]!;
    const earliestDeliveryDate = orders.reduce(
      (earliest, order) =>
        order.probable_delivery_date < earliest ? order.probable_delivery_date : earliest,
      firstOrder.probable_delivery_date,
    );
    const reservationRow = reservationByShipment.get(shipmentRow.id);
    const reservation = buildReservationSummary(reservationRow, actorId);

    records.push({
      shipment: {
        id: shipmentRow.id,
        deliveryPointId: shipmentRow.delivery_point_id,
        lat: Number(shipmentRow.lat),
        lng: Number(shipmentRow.lng),
        orderCount: orders.length,
        customerCount: new Set(orders.map((order) => order.customer_id)).size,
        orderIds: orders.map((order) => order.id),
        jointDelivery: orders.some((order) => order.joint_delivery_group_id !== null),
        earliestDeliveryDate,
        etaSeconds:
          firstOrder.initial_eta_seconds === null ? null : Number(firstOrder.initial_eta_seconds),
        distanceMeters:
          firstOrder.initial_distance_meters === null
            ? null
            : Number(firstOrder.initial_distance_meters),
        orders: orders.map(buildOrderRef),
        reservation,
        // Sin viajes en esta historia: la columna llega con la migración 003.
        activeTrip: null,
      },
      eligibleForMerge:
        shipmentRow.has_trip_orders !== true && (!reservation || reservation.mine),
    });
  }

  return records;
}

function comparePendingShipments(a: DispatchShipment, b: DispatchShipment): number {
  if (a.earliestDeliveryDate !== b.earliestDeliveryDate) {
    return a.earliestDeliveryDate < b.earliestDeliveryDate ? -1 : 1;
  }
  const aDistance = a.distanceMeters ?? Number.MAX_SAFE_INTEGER;
  const bDistance = b.distanceMeters ?? Number.MAX_SAFE_INTEGER;
  if (aDistance !== bDistance) {
    return aDistance - bDistance;
  }
  return a.id.localeCompare(b.id);
}

/**
 * Propone —nunca une— los pares de pines que están a 30 m o menos (E02-REQ-04).
 */
export function computeSuggestedPairs(records: ShipmentRecord[]): SuggestedShipmentPair[] {
  const eligible = records.filter((record) => record.eligibleForMerge);
  const pairs: SuggestedShipmentPair[] = [];

  for (let i = 0; i < eligible.length; i += 1) {
    for (let j = i + 1; j < eligible.length; j += 1) {
      const a = eligible[i]!.shipment;
      const b = eligible[j]!.shipment;
      const meters = distanceMeters({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng });
      if (meters <= SHIPMENT_MERGE_RADIUS_M) {
        pairs.push({ aShipmentId: a.id, bShipmentId: b.id, distanceMeters: meters });
      }
    }
  }

  return pairs
    .sort(
      (left, right) =>
        left.distanceMeters - right.distanceMeters ||
        left.aShipmentId.localeCompare(right.aShipmentId) ||
        left.bShipmentId.localeCompare(right.bShipmentId),
    )
    .slice(0, MAX_SUGGESTED_PAIRS);
}

/**
 * Lista los envíos por fecha de entrega pendiente más antigua: hoy y fechas
 * futuras en `items`, anteriores en `overdue` (E02-REQ-01, E02-REQ-02).
 */
export async function listShipments(
  client: PoolClient,
  options: { date: string; includeOverdue: boolean; actorId: string },
): Promise<ListDispatchShipmentsResponse> {
  const records = await loadShipments(client, options.actorId);
  const shipments = records.map((record) => record.shipment);

  const upcoming = shipments
    .filter((shipment) => shipment.earliestDeliveryDate > options.date)
    .sort(comparePendingShipments);
  const today = shipments
    .filter((shipment) => shipment.earliestDeliveryDate === options.date)
    .sort(comparePendingShipments);
  const overdue = shipments
    .filter((shipment) => shipment.earliestDeliveryDate < options.date)
    .sort(comparePendingShipments);

  const returned = options.includeOverdue
    ? [...today, ...upcoming, ...overdue]
    : [...today, ...upcoming];
  const returnedIds = new Set(returned.map((shipment) => shipment.id));
  const suggestedPairs = computeSuggestedPairs(records).filter(
    (pair) => returnedIds.has(pair.aShipmentId) && returnedIds.has(pair.bShipmentId),
  );

  return {
    items: [...today, ...upcoming],
    overdue: options.includeOverdue ? overdue : [],
    suggestedPairs,
    counts: {
      today: today.length,
      upcoming: upcoming.length,
      overdue: overdue.length,
    },
  };
}

/**
 * Fusiona dos envíos a 30 m o menos: los pedidos del absorbido pasan al
 * conservado, el sobrante se elimina y queda la bitácora con autor y hora
 * (E02-REQ-04). `:id` siempre es el que conserva.
 */
export async function mergeShipments(
  client: PoolClient,
  options: { survivorId: string; absorbedId: string; authorId: string },
): Promise<MergeDispatchShipmentResponse> {
  // Los ids llegan del cliente y `pg` devuelve minúsculas: normalizar antes de comparar.
  const survivorId = options.survivorId.toLowerCase();
  const absorbedId = options.absorbedId.toLowerCase();
  const { authorId } = options;

  const shipmentsRes = await client.query<ShipmentRow>(
    `SELECT id, delivery_point_id, lat, lng
     FROM dispatch_shipments
     WHERE id = ANY($1::uuid[])
     FOR UPDATE`,
    [[survivorId, absorbedId]],
  );
  const survivor = shipmentsRes.rows.find((row) => row.id === survivorId);
  const absorbed = shipmentsRes.rows.find((row) => row.id === absorbedId);

  if (!survivor || !absorbed) {
    throw new AppError(404, ERROR_CODES.SHIPMENT_NOT_FOUND, 'Envío no encontrado.');
  }

  const foreignReservationRes = await client.query<{ shipment_id: string }>(
    `SELECT shipment_id
     FROM dispatch_reservations
     WHERE shipment_id = ANY($1::uuid[])
       AND released_at IS NULL
       AND expires_at > now()
       AND supervisor_id <> $2`,
    [[survivorId, absorbedId], authorId],
  );
  if (foreignReservationRes.rows.length > 0) {
    throw new AppError(
      409,
      ERROR_CODES.SHIPMENT_RESERVED,
      'Uno de los envíos está reservado por otro supervisor.',
    );
  }

  // La comparación usa la distancia sin redondear: 30.4 m no puede pasar por 30.
  const exactMeters = haversineMeters(
    { lat: Number(survivor.lat), lng: Number(survivor.lng) },
    { lat: Number(absorbed.lat), lng: Number(absorbed.lng) },
  );
  const meters = Math.round(exactMeters);
  if (exactMeters > SHIPMENT_MERGE_RADIUS_M) {
    throw new AppError(
      409,
      ERROR_CODES.SHIPMENT_MERGE_TOO_FAR,
      'Los pines están demasiado lejos para unirlos en una parada.',
      {
        distanceMeters: [
          `La distancia entre pines es de ${meters} m y el máximo es ${SHIPMENT_MERGE_RADIUS_M} m.`,
        ],
      },
    );
  }

  const ordersRes = await client.query<MergeOrderRow>(
    `SELECT id, shipment_id, status
     FROM orders
     WHERE shipment_id = ANY($1::uuid[])
     FOR UPDATE`,
    [[survivorId, absorbedId]],
  );
  const inTrip = ordersRes.rows.some((row) =>
    (IN_TRIP_ORDER_STATUSES as readonly string[]).includes(row.status),
  );
  if (inTrip) {
    throw new AppError(
      409,
      ERROR_CODES.SHIPMENT_MERGE_DIFFERENT_TRIP,
      'Uno de los envíos ya tiene pedidos en un viaje.',
    );
  }

  const movedOrderIds = ordersRes.rows
    .filter((row) => row.shipment_id === absorbedId)
    .map((row) => row.id);

  if (movedOrderIds.length > 0) {
    await client.query(
      `UPDATE orders
       SET shipment_id = $1
       WHERE shipment_id = $2`,
      [survivorId, absorbedId],
    );
  }

  await client.query(`DELETE FROM dispatch_shipments WHERE id = $1`, [absorbedId]);

  await client.query(
    `INSERT INTO dispatch_events (entity_type, entity_id, event_type, payload, author_id)
     VALUES ('shipment', $1, 'shipment_merged', $2::jsonb, $3)`,
    [
      survivorId,
      JSON.stringify({
        survivorShipmentId: survivorId,
        absorbedShipmentId: absorbedId,
        movedOrderIds,
        distanceMeters: meters,
        lat: Number(survivor.lat),
        lng: Number(survivor.lng),
      }),
      authorId,
    ],
  );

  const [record] = await loadShipments(client, authorId, [survivorId]);
  if (!record) {
    throw new AppError(
      500,
      ERROR_CODES.INTERNAL_ERROR,
      'No se pudo releer el envío conservado tras la fusión.',
    );
  }

  return { shipment: record.shipment, mergedShipmentIds: [absorbedId] };
}
