import type { Pool } from 'pg';
import {
  AppError,
  ERROR_CODES,
  formatTripFolio,
  getTodayInTimezone,
  type CrewAvailability,
  type DispatchEvent,
  type OrderMode,
  type PlanStop,
  type PlanStopInput,
  type ResolvableOrder,
  type StopType,
  type TripAssistant,
  type TripDetail,
  type TripListResponse,
  type TripStop,
  type TripSummary,
} from '@geokontrol/core';
import { withTransaction, type DbClient } from '../../db.js';
import type { OsrmClient } from '../../routing/osrm-client.js';
import {
  assertTripShape,
  computeTripPlan,
  type PlanOptions,
} from './planificacion.js';
import { lockLiveReservations, releaseDraftReservations } from '../reservations.js';
import { requireCenter } from './catalogos.js';
import {
  auditOrderAssignmentCancelled,
  findOpenTrip,
  insertDispatchEvent,
  insertRouteVersion,
  isUniqueViolation,
  iso,
  loadAssistantsForSave,
  loadCurrentRoute,
  loadTripOrderRows,
  loadTripRow,
  loadTripStopRows,
  ordersGroupedByShipment,
  replaceTripStops,
  runTripWrite,
  toCrewAvailabilityTrip,
  type DispatchEventRow,
  type TripRow,
  type TripStopOrderRow,
  type TripStopRow,
} from './compartido.js';
/**
 * Ocupación pedida por la UI antes de guardar: el viaje abierto de la unidad y
 * del operador. Es una lectura propia del despacho (no está en el contrato de
 * la épica) y el guardado vuelve a decidir.
 */
export async function loadCrewAvailability(
  client: DbClient,
  options: { unitId?: string | null; operatorId?: string | null },
): Promise<CrewAvailability> {
  const unit = options.unitId
    ? await findOpenTrip(client, 'unit_id', options.unitId.toLowerCase())
    : null;
  const operator = options.operatorId
    ? await findOpenTrip(client, 'operator_id', options.operatorId.toLowerCase())
    : null;
  return {
    unit: toCrewAvailabilityTrip(unit),
    operator: toCrewAvailabilityTrip(operator),
  };
}

export interface SaveTripOptions extends PlanOptions {
  draftId: string;
  unitId: string | null;
  operatorId: string | null;
  assistantIds: string[];
  confirmOperatorBusy: boolean;
  appTimezone: string;
  osrmClient: OsrmClient;
}

/**
 * Detalle completo del viaje: tripulación, paradas con su orden, pedidos, ruta
 * vigente y bitácora; el `dueño` lo lee igual que el supervisor (E02-REQ-41).
 */
export async function loadTripDetail(client: DbClient, tripId: string): Promise<TripDetail> {
  const trip = await loadTripRow(client, tripId);
  const route = await loadCurrentRoute(client, tripId);

  const assistantsRes = await client.query<{
    assistant_id: string;
    full_name: string;
    position: number | string;
    is_active: boolean;
  }>(
    `SELECT ta.assistant_id, a.full_name, ta.position, a.is_active
     FROM trip_assistants ta
     JOIN assistants a ON a.id = ta.assistant_id
     WHERE ta.trip_id = $1
     ORDER BY ta.position ASC`,
    [tripId],
  );
  const assistants: TripAssistant[] = assistantsRes.rows.map((row) => ({
    assistantId: row.assistant_id,
    fullName: row.full_name,
    position: Number(row.position),
    // La baja del catálogo no borra la asignación: el detalle la declara para
    // que la corrección pueda quitarla (BUG-01).
    isActive: row.is_active,
  }));

  const stopsRes = await client.query<TripStopRow>(
    `SELECT id,
            sequence,
            stop_type,
            delivery_point_id,
            fuel_station_id,
            warehouse_id,
            label,
            lat,
            lng,
            service_minutes,
            eta_at
     FROM trip_stops
     WHERE trip_id = $1
     ORDER BY sequence ASC`,
    [tripId],
  );
  const stopIds = stopsRes.rows.map((row) => row.id);

  const ordersRes =
    stopIds.length === 0
      ? { rows: [] as TripStopOrderRow[] }
      : await client.query<TripStopOrderRow>(
          `SELECT tso.trip_stop_id,
                  o.id,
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
                  o.shipment_id
           FROM trip_stop_orders tso
           JOIN orders o ON o.id = tso.order_id
           WHERE tso.trip_stop_id = ANY($1::uuid[])
           ORDER BY o.created_at ASC, o.id ASC`,
          [stopIds],
        );

  const ordersByStop = new Map<string, TripStopOrderRow[]>();
  for (const row of ordersRes.rows) {
    const list = ordersByStop.get(row.trip_stop_id);
    if (list) {
      list.push(row);
    } else {
      ordersByStop.set(row.trip_stop_id, [row]);
    }
  }

  const stops: TripStop[] = stopsRes.rows.map((row) => ({
    id: row.id,
    sequence: Number(row.sequence),
    stopType: row.stop_type as StopType,
    deliveryPointId: row.delivery_point_id,
    fuelStationId: row.fuel_station_id,
    warehouseId: row.warehouse_id,
    label: row.label,
    lat: row.lat === null ? null : Number(row.lat),
    lng: row.lng === null ? null : Number(row.lng),
    serviceMinutes: Number(row.service_minutes),
    etaAt: iso(row.eta_at),
    orders: (ordersByStop.get(row.id) ?? []).map((order) => ({
      id: order.id,
      erpFolio: order.erp_folio,
      customerId: order.customer_id,
      customerNameSnapshot: order.customer_name_snapshot,
      deliveryAddressSnapshot: order.delivery_address_snapshot,
      deliveryLat: Number(order.delivery_lat),
      deliveryLng: Number(order.delivery_lng),
      contactPhone: order.contact_phone,
      deliveryWindowText: order.delivery_window_text,
      jointDeliveryGroupId: order.joint_delivery_group_id,
      probableDeliveryDate: order.probable_delivery_date,
      status: order.status as TripStop['orders'][number]['status'],
    })),
    // Identidad del envío por parada: la edición reenvía la parada con ellos y
    // nunca vuelve a geocodificar (E02-REQ-23, INV-12).
    shipmentIds: [
      ...new Set(
        (ordersByStop.get(row.id) ?? [])
          .map((order) => order.shipment_id)
          .filter((value): value is string => value !== null),
      ),
    ],
  }));

  const eventsRes = await client.query<DispatchEventRow>(
    `SELECT id, entity_type, entity_id, event_type, payload, author_id, created_at
     FROM dispatch_events
     WHERE entity_type = 'trip'
       AND entity_id = $1
     ORDER BY created_at ASC, id ASC`,
    [tripId],
  );
  const auditEvents: DispatchEvent[] = eventsRes.rows.map((row) => ({
    id: row.id,
    entityType: row.entity_type as DispatchEvent['entityType'],
    entityId: row.entity_id,
    eventType: row.event_type as DispatchEvent['eventType'],
    payload:
      row.payload && typeof row.payload === 'object'
        ? (row.payload as Record<string, unknown>)
        : {},
    authorId: row.author_id,
    createdAt: new Date(row.created_at).toISOString(),
  }));

  const center = await requireCenter(client);

  // Pedidos abiertos sin evento que la acción de resolver puede atender con dos
  // destinos. Solo aplica al viaje `cerrado`; en otro estado la lista va vacía.
  let resolvableOrders: ResolvableOrder[] = [];
  if (trip.status === 'cerrado') {
    const resolvableRes = await client.query<{
      order_id: string;
      erp_folio: string;
      status: string;
    }>(
      `SELECT DISTINCT o.id AS order_id,
              o.erp_folio,
              o.status
         FROM trip_stop_orders tso
         JOIN trip_stops ts ON ts.id = tso.trip_stop_id
         JOIN orders o ON o.id = tso.order_id
        WHERE ts.trip_id = $1
          AND tso.released_at IS NULL
          AND o.status IN ('asignado', 'cancelacion_solicitada')
          AND NOT EXISTS (
                SELECT 1
                  FROM delivery_events e
                 WHERE e.order_id = o.id
              )
        ORDER BY o.erp_folio ASC, o.id ASC`,
      [tripId],
    );
    resolvableOrders = resolvableRes.rows.map((row) => ({
      orderId: row.order_id,
      erpFolio: row.erp_folio,
      effect: row.status === 'cancelacion_solicitada' ? 'cancelado' : 'capturado',
    }));
  }

  const summary: TripSummary = {
    id: trip.id,
    tripNumber: Number(trip.trip_number),
    operationalDate: trip.operational_date,
    status: trip.status as TripSummary['status'],
    startSource: trip.start_source as TripSummary['startSource'],
    unit: {
      id: trip.unit_id,
      code: trip.unit_code,
      plate: trip.unit_plate,
      isActive: trip.unit_is_active,
    },
    operator: {
      id: trip.operator_id,
      fullName: trip.operator_full_name,
      phone: trip.operator_phone,
      isActive: trip.operator_is_active,
    },
    assistantCount: assistants.length,
    stopCount: stops.length,
    deliveryCount: stops.filter((stop) => stop.stopType === 'entrega').length,
    plannedDepartureAt: new Date(trip.planned_departure_at).toISOString(),
    plannedReturnAt: iso(trip.planned_return_at),
    startedAt: iso(trip.started_at),
    closedAt: iso(trip.closed_at),
    cancelledAt: iso(trip.cancelled_at),
    totalDurationSeconds: route.totalDurationSeconds,
    totalDistanceMeters: route.totalDistanceMeters,
  };

  return {
    trip: summary,
    crew: {
      unit: summary.unit,
      operator: summary.operator,
      assistants,
    },
    stops,
    plannedRoute: route,
    departureCenter: center,
    auditEvents,
    resolvableOrders,
  };
}

/**
 * Guarda el viaje: OSRM primero, fuera de la transacción; después una sola
 * transacción con el orden de bloqueo folio → reservas → pedidos (AD-21, AD-24).
 */
export async function saveTrip(pool: Pool, options: SaveTripOptions): Promise<TripDetail> {
  if (!options.unitId || !options.operatorId) {
    throw new AppError(
      400,
      ERROR_CODES.TRIP_CREW_INCOMPLETE,
      'Falta la unidad o el operador para guardar el viaje.',
      { crew: ['Elige la unidad y el operador antes de guardar.'] },
    );
  }
  const unitId = options.unitId;
  const operatorId = options.operatorId;

  // La tripulación manda (E02-REQ-33): sin unidad u operador nada más se evalúa.
  const computed = await computeTripPlan(pool, options.osrmClient, options);
  // La forma se evalúa al guardar y después de resolver las referencias de
  // catálogo, así el almacén sin `warehouseId` gana con su propio código
  // (E02-REQ-48) y el armado sigue calculando planes mientras se agregan paradas.
  assertTripShape(options.stops);
  const requiredShipmentIds = [
    ...new Set(computed.stops.flatMap((stop) => stop.shipmentIds)),
  ];

  let tripId: string;
  try {
    tripId = await withTransaction(pool, async (client) => {
      const operationalDate = getTodayInTimezone(options.appTimezone, options.departureAt);

      // El folio es un consecutivo por fecha: el advisory lock serializa a dos
      // supervisores que guardan a la vez sin tabla de contadores.
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [operationalDate]);

      const reservationRows = await lockLiveReservations(client, requiredShipmentIds);
      const reservationByShipment = new Map(
        reservationRows.map((row) => [row.shipment_id, row]),
      );
      for (const shipmentId of requiredShipmentIds) {
        const reservation = reservationByShipment.get(shipmentId);
        if (!reservation) {
          throw new AppError(
            409,
            ERROR_CODES.DRAFT_EXPIRED,
            'La reserva del armado venció. Retoma el viaje para reservar los envíos otra vez.',
          );
        }
        if (reservation.supervisor_id !== options.actorId) {
          throw new AppError(
            409,
            ERROR_CODES.SHIPMENT_RESERVED,
            `El envío está reservado por ${reservation.supervisor_name}.`,
            { shipmentId: [`Reservado por ${reservation.supervisor_name}.`] },
          );
        }
      }

      const unitRes = await client.query<{ id: string; code: string }>(
        `SELECT id, code FROM units WHERE id = $1 AND is_active = true`,
        [unitId],
      );
      const unit = unitRes.rows[0];
      if (!unit) {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Selecciona una unidad activa.', {
          unitId: ['La unidad no existe o está inactiva.'],
        });
      }
      const operatorRes = await client.query<{ id: string; full_name: string }>(
        `SELECT id, full_name FROM operators WHERE id = $1 AND is_active = true`,
        [operatorId],
      );
      const operator = operatorRes.rows[0];
      if (!operator) {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Selecciona un operador activo.', {
          operatorId: ['El operador no existe o está inactivo.'],
        });
      }

      // La tripulación se valida antes del folio y de los pedidos: así el
      // rechazo por ayudante no deja rastro y no cambia el orden de las reglas
      // que ya ganan con su propio código (E02-REQ-37).
      const assistants = await loadAssistantsForSave(client, options.assistantIds);

      const numberRes = await client.query<{ next_number: number | string }>(
        `SELECT coalesce(max(trip_number), 0) + 1 AS next_number
         FROM trips
         WHERE operational_date = $1`,
        [operationalDate],
      );
      const tripNumber = Number(numberRes.rows[0]?.next_number ?? 1);

      // Los pedidos se bloquean por id ascendente; cualquiera que dejó de estar
      // `capturado` impide el guardado (E02-REQ-28).
      const orderRes = await client.query<{
        id: string;
        status: string;
        shipment_id: string;
      }>(
        `SELECT id, status, shipment_id
         FROM orders
         WHERE shipment_id = ANY($1::uuid[])
           AND status <> 'cancelado'
         ORDER BY id ASC
         FOR UPDATE`,
        [requiredShipmentIds],
      );
      const ordersByShipment = new Map<string, string[]>();
      for (const row of orderRes.rows) {
        if (row.status !== 'capturado') {
          throw new AppError(
            409,
            ERROR_CODES.SHIPMENT_CHANGED,
            'Un pedido del armado dejó de estar pendiente de despacho.',
          );
        }
        const list = ordersByShipment.get(row.shipment_id);
        if (list) {
          list.push(row.id);
        } else {
          ordersByShipment.set(row.shipment_id, [row.id]);
        }
      }
      for (const shipmentId of requiredShipmentIds) {
        if ((ordersByShipment.get(shipmentId) ?? []).length === 0) {
          throw new AppError(
            409,
            ERROR_CODES.SHIPMENT_CHANGED,
            'Un envío del armado ya no tiene pedidos pendientes de despacho.',
          );
        }
      }

      const tripRes = await client.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, created_by
         )
         VALUES ($1, $2, $3, $4, 'asignado', $5, $6, $7)
         RETURNING id`,
        [
          operationalDate,
          tripNumber,
          unitId,
          operatorId,
          computed.plan.departureAt,
          computed.plan.returnAt,
          options.actorId,
        ],
      );
      const tripIdValue = tripRes.rows[0]!.id;

      // El operador ocupado se avisa y se confirma; nunca se impide con un
      // índice (E02-REQ-40). Se excluye el viaje recién creado para no
      // encontrarse a sí mismo.
      const operatorOpenTrip = await findOpenTrip(
        client,
        'operator_id',
        operatorId,
        tripIdValue,
      );
      if (operatorOpenTrip && !options.confirmOperatorBusy) {
        throw new AppError(
          409,
          ERROR_CODES.TRIP_OPERATOR_BUSY,
          `${operator.full_name} ya va en un viaje abierto.`,
          {
            operatorName: [operator.full_name],
            conflictTripNumber: [formatTripFolio(Number(operatorOpenTrip.trip_number))],
          },
        );
      }
      const operatorBusyConfirmed = operatorOpenTrip !== null;
      const conflictTripNumber = operatorOpenTrip
        ? formatTripFolio(Number(operatorOpenTrip.trip_number))
        : null;

      for (const [index, assistant] of assistants.entries()) {
        await client.query(
          `INSERT INTO trip_assistants (trip_id, assistant_id, position)
           VALUES ($1, $2, $3)`,
          [tripIdValue, assistant.id, index + 1],
        );
      }

      const assignedOrderIds: string[] = [];
      const stopRows: Array<{
        sequence: number;
        stopType: StopType;
        deliveryPointId: string | null;
        fuelStationId: string | null;
        warehouseId: string | null;
        label: string | null;
        lat: number | null;
        lng: number | null;
        serviceMinutes: number;
        etaAt: string;
      }> = [];

      for (const [index, stop] of computed.stops.entries()) {
        const planStop: PlanStop | undefined = computed.plan.stops[index];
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
            tripIdValue,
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
          const orderIds = ordersByShipment.get(shipmentId) ?? [];
          for (const orderId of orderIds) {
            await client.query(
              `INSERT INTO trip_stop_orders (trip_stop_id, order_id)
               VALUES ($1, $2)`,
              [tripStopId, orderId],
            );
            assignedOrderIds.push(orderId);
          }
        }

        stopRows.push({
          sequence: index + 1,
          stopType: stop.stopType,
          deliveryPointId: stop.deliveryPointId,
          fuelStationId: stop.fuelStationId,
          warehouseId: stop.warehouseId,
          label: stop.label,
          lat: stop.lat,
          lng: stop.lng,
          serviceMinutes: stop.serviceMinutes,
          etaAt: planStop.etaAt,
        });
      }

      await client.query(
        `UPDATE orders
         SET status = 'asignado',
             updated_by = $2,
             updated_at = now()
         WHERE id = ANY($1::uuid[])`,
        [assignedOrderIds, options.actorId],
      );

      for (const orderId of assignedOrderIds) {
        await client.query(
          `INSERT INTO order_audit_events (order_id, event_type, payload, author_id)
           VALUES ($1, $2, $3::jsonb, $4)`,
          [
            orderId,
            'assigned',
            JSON.stringify({
              tripId: tripIdValue,
              tripNumber,
              operationalDate,
              plannedDepartureAt: computed.plan.departureAt,
              unitCode: unit.code,
              previousStatus: 'capturado',
            }),
            options.actorId,
          ],
        );
      }

      // Una versión inicial `v1` por el mismo camino que cada recálculo.
      await insertRouteVersion(client, {
        tripId: tripIdValue,
        route: computed.plan.route,
        actorId: options.actorId,
        version: 1,
      });

      await insertDispatchEvent(client, {
        tripId: tripIdValue,
        eventType: 'trip_created',
        payload: {
          tripNumber,
          operationalDate,
          stopCount: stopRows.length,
          shipmentIds: requiredShipmentIds,
          pivotShipmentId: options.pivotShipmentId ?? null,
          orderMode: computed.plan.route.orderMode,
          unitCode: unit.code,
          operatorName: operator.full_name,
          assistantIds: assistants.map((assistant) => assistant.id),
          operatorBusyConfirmed,
          conflictTripNumber,
          plannedDepartureAt: computed.plan.departureAt,
          totalDurationSeconds: computed.plan.route.totalDurationSeconds,
        },
        authorId: options.actorId,
      });

      await releaseDraftReservations(client, {
        draftId: options.draftId,
        supervisorId: options.actorId,
      });

      return tripIdValue;
    });
  } catch (error) {
    if (isUniqueViolation(error, 'trips_open_unit_uidx')) {
      const openRes = await pool.query<{ trip_number: number | string; code: string }>(
        `SELECT t.trip_number, u.code
         FROM trips t
         JOIN units u ON u.id = t.unit_id
         WHERE t.unit_id = $1
           AND t.status IN ('asignado', 'en_curso')
         LIMIT 1`,
        [unitId],
      );
      const open = openRes.rows[0];
      const unitCode = open?.code ?? '';
      const conflictTripNumber =
        open === undefined ? '' : formatTripFolio(Number(open.trip_number));
      throw new AppError(
        409,
        ERROR_CODES.TRIP_UNIT_BUSY,
        `La unidad ${unitCode} ya tiene un viaje sin cerrar.`,
        {
          unitCode: [unitCode],
          conflictTripNumber: [conflictTripNumber],
        },
      );
    }
    throw error;
  }

  return withTransaction(pool, (client) => loadTripDetail(client, tripId));
}

/* ------------------------------------------------------------------ *
 * Vida del viaje y cancelación (E02-REQ-23..30, E02-REQ-43..46)
 * ------------------------------------------------------------------ */

export interface ListTripsOptions {
  appTimezone: string;
  date?: string;
  status?: string;
  limit?: number;
  cursor?: string;
  now?: Date;
}

interface TripListRow extends TripRow {
  assistant_count: number | string;
  stop_count: number | string;
  delivery_count: number | string;
  total_duration_seconds: number | string | null;
  total_distance_meters: number | string | null;
}

/** Resumen del listado con los mismos campos que el detalle (E02-REQ-23). */
function toTripSummaryFromRow(row: TripListRow): TripSummary {
  return {
    id: row.id,
    tripNumber: Number(row.trip_number),
    operationalDate: row.operational_date,
    status: row.status as TripSummary['status'],
    startSource: row.start_source as TripSummary['startSource'],
    unit: {
      id: row.unit_id,
      code: row.unit_code,
      plate: row.unit_plate,
      isActive: row.unit_is_active,
    },
    operator: {
      id: row.operator_id,
      fullName: row.operator_full_name,
      phone: row.operator_phone,
      isActive: row.operator_is_active,
    },
    assistantCount: Number(row.assistant_count),
    stopCount: Number(row.stop_count),
    deliveryCount: Number(row.delivery_count),
    plannedDepartureAt: new Date(row.planned_departure_at).toISOString(),
    plannedReturnAt: iso(row.planned_return_at),
    startedAt: iso(row.started_at),
    closedAt: iso(row.closed_at),
    cancelledAt: iso(row.cancelled_at),
    totalDurationSeconds: Number(row.total_duration_seconds ?? 0),
    totalDistanceMeters: Number(row.total_distance_meters ?? 0),
  };
}

/**
 * Consecutivo del viaje que abre la página. Un cursor de otro viaje, de otra
 * fecha o de otro estado se rechaza: una página vacía se leería como «no hay
 * más» y el cliente perdería el resto del listado (E02-REQ-23).
 */
async function resolveCursorTripNumber(
  client: DbClient,
  cursor: string,
  filters: string[],
  params: unknown[],
): Promise<number> {
  const res = await client.query<{ trip_number: number | string }>(
    `SELECT t.trip_number
     FROM trips t
     WHERE ${filters.join(' AND ')} AND t.id = $${params.length + 1}`,
    [...params, cursor],
  );
  const row = res.rows[0];
  if (!row) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      'El cursor no corresponde a este listado: vuelve a empezar la paginación.',
      { cursor: ['cursor fuera de la fecha o el estado pedidos.'] },
    );
  }
  return Number(row.trip_number);
}

/**
 * Listado de viajes del día operativo con su folio, tripulación, paradas y
 * totales de la ruta vigente (E02-REQ-23). La llave del cursor es
 * `(operational_date, trip_number)`, así que la página siguiente empieza en el
 * consecutivo anterior al último de la página.
 */
export async function listTrips(
  client: DbClient,
  options: ListTripsOptions,
): Promise<TripListResponse> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const date =
    options.date ?? getTodayInTimezone(options.appTimezone, options.now ?? new Date());
  const params: unknown[] = [date];
  // El día operativo manda, pero un viaje abierto de un día anterior sigue
  // ocupando su unidad y debe poder verse y atenderse (E02-REQ-39, tablero).
  const filters = [`(t.operational_date = $1 OR t.status IN ('asignado', 'en_curso'))`];
  if (options.status) {
    params.push(options.status);
    filters.push(`t.status = $${params.length}`);
  }

  const countRes = await client.query<{ total: number | string }>(
    `SELECT count(*)::int AS total FROM trips t WHERE ${filters.join(' AND ')}`,
    [...params],
  );

  const pageFilters = [...filters];
  if (options.cursor) {
    params.push(await resolveCursorTripNumber(client, options.cursor, filters, params));
    pageFilters.push(`t.trip_number < $${params.length}`);
  }
  params.push(limit + 1);

  const res = await client.query<TripListRow>(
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
            o.is_active AS operator_is_active,
            (SELECT count(*)::int FROM trip_assistants ta WHERE ta.trip_id = t.id) AS assistant_count,
            (SELECT count(*)::int FROM trip_stops ts WHERE ts.trip_id = t.id) AS stop_count,
            (SELECT count(*)::int FROM trip_stops ts
              WHERE ts.trip_id = t.id AND ts.stop_type = 'entrega') AS delivery_count,
            r.total_duration_seconds,
            r.total_distance_meters
     FROM trips t
     JOIN units u ON u.id = t.unit_id
     JOIN operators o ON o.id = t.operator_id
     -- Mismo respaldo que loadCurrentRoute: si la marca is_current quedó sin
     -- fila, la versión más alta sigue siendo el plan vigente (AD-23), así que el
     -- listado no muestra totales en cero mientras el detalle sí los trae.
     LEFT JOIN LATERAL (
       SELECT pr.total_duration_seconds,
              pr.total_distance_meters
       FROM trip_planned_routes pr
       WHERE pr.trip_id = t.id
       ORDER BY pr.is_current DESC, pr.version DESC
       LIMIT 1
     ) r ON true
     WHERE ${pageFilters.join(' AND ')}
     ORDER BY t.trip_number DESC
     LIMIT $${params.length}`,
    params,
  );

  const rows = res.rows.slice(0, limit);
  return {
    items: rows.map(toTripSummaryFromRow),
    counts: { total: Number(countRes.rows[0]?.total ?? 0) },
    nextCursor: res.rows.length > limit ? (rows[rows.length - 1]?.id ?? null) : null,
  };
}

export interface UpdateTripStopsOptions {
  tripId: string;
  actorId: string;
  orderMode: OrderMode;
  stops: PlanStopInput[];
  departureAt?: Date;
  osrmClient: OsrmClient;
  appTimezone: string;
}

/**
 * Reemplaza paradas y orden de un viaje `asignado` con una versión nueva de la
 * ruta (AD-23). La edición no reserva envíos: los nuevos deben seguir
 * `capturado` y los retirados vuelven a `capturado` con auditoría.
 *
 * Es un replan intencional: resuelve otra vez el catálogo y el parámetro
 * vigente y no recibe `frozenStops`, a diferencia del recálculo automático de
 * `concludeCancellation` (`E09-REQ-18`, `E09-REQ-22`).
 */
export async function updateTripStops(
  pool: Pool,
  options: UpdateTripStopsOptions,
): Promise<TripDetail> {
  const current = await withTransaction(pool, (client) => loadTripRow(client, options.tripId));
  if (current.status !== 'asignado') {
    throw new AppError(
      409,
      ERROR_CODES.TRIP_NOT_EDITABLE_IN_STATUS,
      'Solo un viaje sin arrancar admite cambios de paradas u orden.',
    );
  }
  // La forma del viaje se mantiene al editar: sin entregas solo vale la
  // gasolinera como parada única (E02-REQ-33).
  assertTripShape(options.stops);
  const departureAt = options.departureAt ?? new Date(current.planned_departure_at);
  // La salida no puede mudar el viaje a otro día operativo: el folio, la lista y
  // el tablero quedarían desalineados (E02-REQ-23).
  if (getTodayInTimezone(options.appTimezone, departureAt) !== current.operational_date) {
    throw new AppError(
      409,
      ERROR_CODES.VALIDATION_ERROR,
      'La hora de salida debe seguir en el día operativo del viaje.',
    );
  }
  const computed = await computeTripPlan(pool, options.osrmClient, {
    actorId: options.actorId,
    stops: options.stops,
    orderMode: options.orderMode,
    departureAt,
  });

  await runTripWrite(pool, async (client) => {
    const trip = await loadTripRow(client, options.tripId, true);
    if (trip.status !== 'asignado') {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_NOT_EDITABLE_IN_STATUS,
        'El viaje dejó de estar asignado: ya no admite cambios.',
      );
    }
    const tripNumber = Number(trip.trip_number);
    // Mismo orden de bloqueo que el guardado: pedidos por id ascendente.
    await client.query(
      `SELECT o.id
       FROM orders o
       JOIN trip_stop_orders tso ON tso.order_id = o.id
       JOIN trip_stops ts ON ts.id = tso.trip_stop_id
       WHERE ts.trip_id = $1
       ORDER BY o.id ASC
       FOR UPDATE OF o`,
      [options.tripId],
    );
    const existing = await loadTripOrderRows(client, options.tripId, true);
    const requiredShipments = [
      ...new Set(computed.stops.flatMap((stop) => stop.shipmentIds)),
    ];
    const requiredSet = new Set(requiredShipments);
    const existingShipments = new Set(
      existing
        .map((row) => row.shipment_id)
        .filter((value): value is string => value !== null),
    );
    const newShipments = requiredShipments.filter((id) => !existingShipments.has(id));

    const ordersByShipment = new Map<string, string[]>();

    // Los envíos nuevos se toman de sus pedidos pendientes; la edición no reserva.
    if (newShipments.length > 0) {
      const res = await client.query<{ id: string; status: string; shipment_id: string }>(
        `SELECT id, status, shipment_id
         FROM orders
         WHERE shipment_id = ANY($1::uuid[])
           AND status <> 'cancelado'
         ORDER BY id ASC
         FOR UPDATE`,
        [newShipments],
      );
      for (const row of res.rows) {
        if (row.status !== 'capturado') {
          throw new AppError(
            409,
            ERROR_CODES.SHIPMENT_CHANGED,
            'Un envío agregado ya no está pendiente de despacho.',
          );
        }
        const list = ordersByShipment.get(row.shipment_id) ?? [];
        list.push(row.id);
        ordersByShipment.set(row.shipment_id, list);
      }
      for (const shipmentId of newShipments) {
        if ((ordersByShipment.get(shipmentId) ?? []).length === 0) {
          throw new AppError(
            409,
            ERROR_CODES.SHIPMENT_CHANGED,
            'Un envío agregado ya no tiene pedidos pendientes de despacho.',
          );
        }
      }
    }

    // Los envíos que se quedan conservan sus pedidos tal como estaban.
    const keptByShipment = ordersGroupedByShipment(existing).entries();
    for (const [shipmentId, orderIds] of keptByShipment) {
      if (!requiredSet.has(shipmentId)) continue;
      const list = ordersByShipment.get(shipmentId) ?? [];
      list.push(...orderIds);
      ordersByShipment.set(shipmentId, list);
    }

    const keptOrderIds = new Set([...ordersByShipment.values()].flat());
    const removed = existing.filter(
      (row) => !keptOrderIds.has(row.order_id) && row.status !== 'cancelado',
    );
    for (const row of removed) {
      if (row.status === 'cancelacion_solicitada') {
        throw new AppError(
          409,
          ERROR_CODES.SHIPMENT_CHANGED,
          'El pedido tiene una cancelación solicitada: conclúyela desde el tablero.',
        );
      }
      if (row.status !== 'asignado') {
        throw new AppError(
          409,
          ERROR_CODES.SHIPMENT_CHANGED,
          'Un pedido retirado dejó de estar asignado a este viaje.',
        );
      }
    }
    if (removed.length > 0) {
      const removedIds = removed.map((row) => row.order_id);
      await client.query(
        `UPDATE orders
         SET status = 'capturado',
             updated_by = $2,
             updated_at = now()
         WHERE id = ANY($1::uuid[])`,
        [removedIds, options.actorId],
      );
      for (const row of removed) {
        await auditOrderAssignmentCancelled(client, {
          orderId: row.order_id,
          tripId: options.tripId,
          tripNumber,
          previousStatus: row.status,
          nextStatus: 'capturado',
          actorId: options.actorId,
        });
      }
    }

    const assignedOrderIds = newShipments.flatMap(
      (shipmentId) => ordersByShipment.get(shipmentId) ?? [],
    );
    if (assignedOrderIds.length > 0) {
      await client.query(
        `UPDATE orders
         SET status = 'asignado',
             updated_by = $2,
             updated_at = now()
         WHERE id = ANY($1::uuid[])`,
        [assignedOrderIds, options.actorId],
      );
      for (const orderId of assignedOrderIds) {
        await client.query(
          `INSERT INTO order_audit_events (order_id, event_type, payload, author_id)
           VALUES ($1, 'assigned', $2::jsonb, $3)`,
          [
            orderId,
            JSON.stringify({
              tripId: options.tripId,
              tripNumber,
              operationalDate: trip.operational_date,
              plannedDepartureAt: computed.plan.departureAt,
              unitCode: trip.unit_code,
              previousStatus: 'capturado',
            }),
            options.actorId,
          ],
        );
      }
    }

    await replaceTripStops(client, {
      tripId: options.tripId,
      stops: computed.stops,
      plan: computed.plan,
      ordersByShipment,
    });

    await client.query(
      `UPDATE trips
       SET planned_departure_at = $2,
           planned_return_at = $3,
           updated_by = $4,
           updated_at = now()
       WHERE id = $1`,
      [
        options.tripId,
        computed.plan.departureAt,
        computed.plan.returnAt,
        options.actorId,
      ],
    );

    await insertRouteVersion(client, {
      tripId: options.tripId,
      route: computed.plan.route,
      actorId: options.actorId,
    });

    await insertDispatchEvent(client, {
      tripId: options.tripId,
      eventType: 'stops_updated',
      payload: {
        tripNumber,
        stopCount: computed.stops.length,
        orderMode: computed.plan.route.orderMode,
        plannedDepartureAt: computed.plan.departureAt,
        shipmentIds: requiredShipments,
        returnedOrderIds: removed.map((row) => row.order_id),
        assignedOrderIds,
        totalDurationSeconds: computed.plan.route.totalDurationSeconds,
      },
      authorId: options.actorId,
    });
  });

  return withTransaction(pool, (client) => loadTripDetail(client, options.tripId));
}
