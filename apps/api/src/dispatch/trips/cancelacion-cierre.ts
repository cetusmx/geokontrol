import type { Pool } from 'pg';
import { AppError, ERROR_CODES, type TripDetail } from '@geokontrol/core';
import type { OsrmClient } from '../../routing/osrm-client.js';
import { withTransaction } from '../../db.js';
import { closeTrip, excludeTripVerdict, loadStoredVerdict } from '@geokontrol/telemetry';
import {
  assertTripShape,
  computeTripPlan,
  type ComputedPlan,
  type FrozenPlanStop,
} from './planificacion.js';
import {
  auditOrderAssignmentCancelled,
  insertDispatchEvent,
  insertRouteVersion,
  loadCurrentRoute,
  loadTripOrderRows,
  loadTripRow,
  loadTripStopRows,
  ordersGroupedByShipment,
  planInputFromStop,
  replaceTripStops,
  resolvePendingNotices,
  runTripWrite,
  shipmentsByStop,
  type TripOrderRow,
  type TripStopWithCountRow,
} from './compartido.js';
import { loadTripDetail } from './guardado.js';
export interface CloseTripManuallyOptions {
  tripId: string;
  actorId: string;
  /** Sin hora, el cierre usa la última entrada al corralón posterior al arranque o el reloj del backend. */
  closedAt?: Date;
  reason?: string | null;
}

/**
 * Cierre manual del viaje (`E05-REQ-48`).
 *
 * Delegado en `closeTrip` del paquete compartido: el cierre tiene **un solo
 * escritor** (`AD-37`) y aquí solo se aporta el autor y la validación de la
 * hora con la fila bloqueada. El viaje tiene que estar `en_curso`; el cierre
 * escribe la bitácora porque es un acto con persona detrás (`INV-5`).
 */
export async function closeTripManually(
  pool: Pool,
  options: CloseTripManuallyOptions,
): Promise<TripDetail> {
  await withTransaction(pool, async (client) => {
    await closeTrip(client, {
      tripId: options.tripId,
      closeSource: 'manual',
      closedAt: options.closedAt,
      closedBy: options.actorId,
      reason: options.reason ?? null,
    });
  });
  return withTransaction(pool, (client) => loadTripDetail(client, options.tripId));
}

export interface ExcludeTripOptions {
  tripId: string;
  actorId: string;
  reason: string;
}

/**
 * Exclusión manual del veredicto (`E05-REQ-57`).
 *
 * Solo un viaje `cerrado` se excluye: el que nunca terminó no tiene juicio que
 * excluir y el que se anuló ya se excluyó con razón `cancelado`. Un veredicto
 * **congelado** tampoco: su ventana de reconciliación venció y el juicio
 * guardado es historia (`INV-9`), así que la decisión responde `409` sin tocar
 * la fila. No cambia el estado del viaje —excluir no es cancelar— y la decisión
 * queda con autor, motivo y hora.
 */
export async function excludeTripFromVerdict(
  pool: Pool,
  options: ExcludeTripOptions,
): Promise<TripDetail> {
  await withTransaction(pool, async (client) => {
    const trip = await loadTripRow(client, options.tripId, true);
    if (trip.status !== 'cerrado') {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_NOT_EXCLUDABLE,
        'Solo un viaje cerrado se excluye del veredicto.',
      );
    }
    const stored = await loadStoredVerdict(client, options.tripId);
    if (stored !== null && stored.verdict !== 'excluido' && stored.frozenAt !== null) {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_NOT_EXCLUDABLE,
        'El veredicto del viaje ya está congelado: no se puede excluir.',
      );
    }
    const state = await excludeTripVerdict(client, {
      tripId: options.tripId,
      reason: options.reason,
      excludedBy: options.actorId,
    });
    // El `ON CONFLICT` vuelve a exigir que la fila no esté congelada: si otra
    // transacción la congeló en medio, la escritura no ocurrió y la respuesta no
    // puede decir que sí.
    if (state.verdict !== 'excluido') {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_NOT_EXCLUDABLE,
        'El veredicto del viaje ya está congelado: no se puede excluir.',
      );
    }
  });
  return withTransaction(pool, (client) => loadTripDetail(client, options.tripId));
}

/* ------------------------------------------------------------------ *
 * Anulación antes del arranque (E02-REQ-29, E02-REQ-30)
 * ------------------------------------------------------------------ */

export interface CancelTripOptions {
  tripId: string;
  actorId: string;
  reason?: string | null;
}

/**
 * Anula un viaje sin arrancar: los pedidos vuelven al mostrador, salvo el que
 * tiene una solicitud pendiente, que se cumple y queda `cancelado` con su aviso
 * resuelto (E02-REQ-29, decisión del dueño 2026-12-10).
 */
export async function cancelTrip(pool: Pool, options: CancelTripOptions): Promise<TripDetail> {
  await withTransaction(pool, async (client) => {
    const trip = await loadTripRow(client, options.tripId, true);
    if (trip.status !== 'asignado') {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_NOT_CANCELLABLE,
        'El viaje ya arrancó: se cierra al regreso.',
      );
    }
    // Los pedidos se bloquean por id ascendente, el mismo orden que usa el
    // guardado, para no cruzarse con otra escritura (AD-21).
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
    const rows = await loadTripOrderRows(client, options.tripId, true);
    // Un pedido en otro estado no se toca: devolverlo a `capturado` resucitaría
    // uno ya cancelado y la auditoría mentiría (E02-REQ-29).
    const unexpected = rows.filter(
      (row) => row.status !== 'asignado' && row.status !== 'cancelacion_solicitada',
    );
    if (unexpected.length > 0) {
      throw new AppError(
        409,
        ERROR_CODES.SHIPMENT_CHANGED,
        'Un pedido del viaje cambió de estado: vuelve a leerlo.',
      );
    }
    const returned = rows.filter((row) => row.status !== 'cancelacion_solicitada');
    const cancelled = rows.filter((row) => row.status === 'cancelacion_solicitada');

    if (returned.length > 0) {
      await client.query(
        `UPDATE orders
         SET status = 'capturado',
             updated_by = $2,
             updated_at = now()
         WHERE id = ANY($1::uuid[])`,
        [returned.map((row) => row.order_id), options.actorId],
      );
    }
    if (cancelled.length > 0) {
      await client.query(
        `UPDATE orders
         SET status = 'cancelado',
             cancelled_by = $2,
             cancelled_at = now(),
             updated_by = $2,
             updated_at = now()
         WHERE id = ANY($1::uuid[])`,
        [cancelled.map((row) => row.order_id), options.actorId],
      );
      await resolvePendingNotices(
        client,
        cancelled.map((row) => row.order_id),
        options.actorId,
      );
    }
    for (const row of rows) {
      await auditOrderAssignmentCancelled(client, {
        orderId: row.order_id,
        tripId: options.tripId,
        tripNumber: Number(trip.trip_number),
        previousStatus: row.status,
        nextStatus: row.status === 'cancelacion_solicitada' ? 'cancelado' : 'capturado',
        actorId: options.actorId,
      });
    }

    await client.query(
      `UPDATE trips
       SET status = 'cancelado',
           cancelled_at = now(),
           cancelled_by = $2,
           cancel_reason = $3,
           updated_by = $2,
           updated_at = now()
       WHERE id = $1`,
      [options.tripId, options.actorId, options.reason ?? null],
    );

    // Un viaje anulado no se juzga: su veredicto es `excluido` con razón
    // `cancelado` y autor nulo, porque la decisión no es de una persona sobre la
    // cobertura sino del hecho de que el viaje no ocurrió (`E05-REQ-57`).
    await excludeTripVerdict(client, {
      tripId: options.tripId,
      reason: 'cancelado',
      excludedBy: null,
    });

    await insertDispatchEvent(client, {
      tripId: options.tripId,
      eventType: 'trip_cancelled',
      payload: {
        tripNumber: Number(trip.trip_number),
        reason: options.reason ?? null,
        returnedOrderIds: returned.map((row) => row.order_id),
        cancelledOrderIds: cancelled.map((row) => row.order_id),
      },
      authorId: options.actorId,
    });
  });

  return withTransaction(pool, (client) => loadTripDetail(client, options.tripId));
}

/* ------------------------------------------------------------------ *
 * Cancelación solicitada desde mostrador (E02-REQ-43..46)
 * ------------------------------------------------------------------ */

export interface ConcludeCancellationOptions {
  tripId: string;
  actorId: string;
  orderId: string;
  reason?: string | null;
  osrmClient: OsrmClient;
}

/**
 * Retira el pedido de su parada y concluye la solicitud. Con el viaje
 * `asignado` recalcula desde el centro y versiona la ruta; con el viaje
 * `en_curso` conserva el plan vigente y las secuencias restantes (E02-REQ-46).
 */
export async function concludeCancellation(
  pool: Pool,
  options: ConcludeCancellationOptions,
): Promise<TripDetail> {
  const pre = await withTransaction(pool, async (client) => {
    const trip = await loadTripRow(client, options.tripId);
    if (trip.status !== 'asignado' && trip.status !== 'en_curso') {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_NOT_EDITABLE_IN_STATUS,
        'El viaje ya no admite la conclusión de una cancelación.',
      );
    }
    const rows = await loadTripOrderRows(client, options.tripId);
    const target = rows.find(
      (row) => row.order_id.toLowerCase() === options.orderId.toLowerCase(),
    );
    if (!target) {
      throw new AppError(
        404,
        ERROR_CODES.ORDER_NOT_IN_TRIP,
        'El pedido no pertenece a este viaje.',
      );
    }
    const stops = await loadTripStopRows(client, options.tripId);
    const route = await loadCurrentRoute(client, options.tripId);
    return { trip, rows, target, stops, route };
  });

  // Huella de paradas y pedidos: si otra escritura las movió entre la lectura y
  // el bloqueo, se rechaza y se vuelve a leer en lugar de pisar su cambio.
  const fingerprint = (rows: TripOrderRow[], stops: TripStopWithCountRow[]): string =>
    JSON.stringify({
      rows: rows
        .map((row) => `${row.order_id}:${row.trip_stop_id}:${row.status}`)
        .sort(),
      // Los minutos congelados son entrada del recálculo: si otra escritura los
      // mueve entre la lectura y el bloqueo, se rechaza en vez de pisarlos.
      stops: stops.map((stop) => `${stop.id}:${stop.sequence}:${Number(stop.service_minutes)}`),
    });
  const snapshot = fingerprint(pre.rows, pre.stops);

  if (pre.target.status !== 'cancelacion_solicitada') {
    throw new AppError(
      409,
      ERROR_CODES.SHIPMENT_CHANGED,
      'El pedido ya no tiene una cancelación solicitada pendiente.',
    );
  }

  const targetStop = pre.stops.find((stop) => stop.id === pre.target.trip_stop_id);
  if (!targetStop) {
    throw new AppError(404, ERROR_CODES.ORDER_NOT_IN_TRIP, 'El pedido no pertenece a este viaje.');
  }
  const stopIsOnlyThisOrder = Number(targetStop.order_count) <= 1;
  const remainingStops = stopIsOnlyThisOrder
    ? pre.stops.filter((stop) => stop.id !== targetStop.id)
    : pre.stops;
  const assignments = shipmentsByStop(pre.rows);
  const remainingOrdersByShipment = ordersGroupedByShipment(pre.rows, options.orderId);
  const remainingInputs = remainingStops.map((stop) =>
    planInputFromStop(stop, assignments.get(stop.id) ?? []),
  );
  // El recálculo reutiliza los minutos guardados de cada parada que permanece
  // (entrega incluida) y el pin de las especiales: ni el catálogo ni el
  // parámetro pueden cambiar sus minutos ni sus pines (AD-27, E09-REQ-18,
  // E09-REQ-22). La ruta sí se recompone y versiona porque la parada cancelada
  // desaparece (AD-23).
  const frozenStops = new Map<string, FrozenPlanStop>();
  for (const [index, stop] of remainingStops.entries()) {
    const input = remainingInputs[index]!;
    frozenStops.set(input.clientId, {
      lat: stop.lat === null ? null : Number(stop.lat),
      lng: stop.lng === null ? null : Number(stop.lng),
      serviceMinutes: Number(stop.service_minutes),
      label: stop.label,
    });
  }
  // Un viaje que se queda solo con paradas especiales no es válido: se anula
  // en lugar de persistir una forma que `saveTrip` nunca aceptaría (E02-REQ-33).
  let shapeValid = true;
  if (remainingInputs.length > 0) {
    try {
      assertTripShape(remainingInputs);
    } catch {
      shapeValid = false;
    }
  }
  const willCancelTrip = remainingStops.length === 0 || !shapeValid;

  let computed: ComputedPlan | null = null;
  if (pre.trip.status === 'asignado' && !willCancelTrip) {
    computed = await computeTripPlan(pool, options.osrmClient, {
      actorId: options.actorId,
      stops: remainingInputs,
      orderMode: pre.route.orderMode,
      departureAt: new Date(pre.trip.planned_departure_at),
      frozenStops,
    });
  }

  const tripNumber = Number(pre.trip.trip_number);
  let stopRemoved = stopIsOnlyThisOrder;
  let tripCancelled = false;

  await runTripWrite(pool, async (client) => {
    const trip = await loadTripRow(client, options.tripId, true);
    if (trip.status !== pre.trip.status) {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_NOT_EDITABLE_IN_STATUS,
        'El viaje cambió de estado: vuelve a leerlo.',
      );
    }
    const liveRows = await loadTripOrderRows(client, options.tripId);
    const liveStops = await loadTripStopRows(client, options.tripId);
    if (fingerprint(liveRows, liveStops) !== snapshot) {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_NOT_EDITABLE_IN_STATUS,
        'Los datos del viaje cambiaron mientras se atendía la cancelación: vuelve a leerlo.',
      );
    }
    const orderRes = await client.query<{ status: string }>(
      `SELECT status FROM orders WHERE id = $1 FOR UPDATE`,
      [options.orderId],
    );
    if (orderRes.rows[0]?.status !== 'cancelacion_solicitada') {
      throw new AppError(
        409,
        ERROR_CODES.SHIPMENT_CHANGED,
        'El pedido ya no tiene una cancelación solicitada pendiente.',
      );
    }

    if (trip.status === 'en_curso') {
      await client.query(
        `DELETE FROM trip_stop_orders
         WHERE trip_stop_id = $1
           AND order_id = $2`,
        [targetStop!.id, options.orderId],
      );
      const leftRes = await client.query<{ total: number | string }>(
        `SELECT count(*)::int AS total FROM trip_stop_orders WHERE trip_stop_id = $1`,
        [targetStop!.id],
      );
      if (Number(leftRes.rows[0]?.total ?? 0) === 0) {
        await client.query('DELETE FROM trip_stops WHERE id = $1', [targetStop!.id]);
        stopRemoved = true;
      }
    } else if (willCancelTrip) {
      await client.query('DELETE FROM trip_stops WHERE trip_id = $1', [options.tripId]);
      await client.query(
        `UPDATE trips
         SET status = 'cancelado',
             cancelled_at = now(),
             cancelled_by = $2,
             cancel_reason = $3,
             updated_by = $2,
             updated_at = now()
         WHERE id = $1`,
        [
          options.tripId,
          options.actorId,
          options.reason ??
            (remainingStops.length === 0
              ? 'Cancelación de la última parada del viaje.'
              : 'El viaje se quedó sin paradas de entrega.'),
        ],
      );
      tripCancelled = true;
      stopRemoved = true;
      // Mismo criterio que la anulación explícita: un viaje que se queda sin
      // paradas no ocurrió y su veredicto es `excluido` con razón `cancelado`.
      await excludeTripVerdict(client, {
        tripId: options.tripId,
        reason: 'cancelado',
        excludedBy: null,
      });
      await insertDispatchEvent(client, {
        tripId: options.tripId,
        eventType: 'trip_cancelled',
        payload: {
          tripNumber,
          reason:
            options.reason ??
            (remainingStops.length === 0
              ? 'Cancelación de la última parada del viaje.'
              : 'El viaje se quedó sin paradas de entrega.'),
          cause: remainingStops.length === 0 ? 'last_stop_cancelled' : 'no_delivery_stops',
        },
        authorId: options.actorId,
      });
    } else if (computed) {
      await replaceTripStops(client, {
        tripId: options.tripId,
        stops: computed.stops,
        plan: computed.plan,
        ordersByShipment: remainingOrdersByShipment,
      });
      await client.query(
        `UPDATE trips
         SET planned_return_at = $2,
             updated_by = $3,
             updated_at = now()
         WHERE id = $1`,
        [options.tripId, computed.plan.returnAt, options.actorId],
      );
      await insertRouteVersion(client, {
        tripId: options.tripId,
        route: computed.plan.route,
        actorId: options.actorId,
      });
    }

    await client.query(
      `UPDATE orders
       SET status = 'cancelado',
           cancelled_by = $2,
           cancelled_at = now(),
           updated_by = $2,
           updated_at = now()
       WHERE id = $1`,
      [options.orderId, options.actorId],
    );
    const noticeResolved = (await resolvePendingNotices(
      client,
      [options.orderId],
      options.actorId,
    )) > 0;
    const folioRes = await client.query<{ erp_folio: string }>(
      `SELECT erp_folio FROM orders WHERE id = $1`,
      [options.orderId],
    );
    const recalculation =
      trip.status === 'asignado' && remainingStops.length > 0 ? 'v+1' : 'ninguna';
    await auditOrderAssignmentCancelled(client, {
      orderId: options.orderId,
      tripId: options.tripId,
      tripNumber,
      previousStatus: 'cancelacion_solicitada',
      nextStatus: 'cancelado',
      actorId: options.actorId,
    });

    await insertDispatchEvent(client, {
      tripId: options.tripId,
      eventType: 'cancellation_concluded',
      payload: {
        tripNumber,
        orderId: options.orderId,
        erpFolio: folioRes.rows[0]?.erp_folio ?? null,
        tripStopId: targetStop!.id,
        sequence: Number(targetStop!.sequence),
        stopRemoved,
        tripCancelled,
        recalculation,
        noticeResolved,
        reason: options.reason ?? null,
      },
      authorId: options.actorId,
    });
  });

  return withTransaction(pool, (client) => loadTripDetail(client, options.tripId));
}
