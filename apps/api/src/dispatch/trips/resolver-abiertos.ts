import type { Pool } from 'pg';
import {
  AppError,
  ERROR_CODES,
  type ResolvableOrder,
  type ResolveOpenOrdersResponse,
} from '@geokontrol/core';
import { withTransaction } from '../../db.js';
import {
  insertDispatchEvent,
  loadTripRow,
  resolvePendingNotices,
} from './compartido.js';
import { loadTripDetail } from './guardado.js';

export interface ResolveOpenOrdersOptions {
  tripId: string;
  actorId: string;
  reason?: string | null;
}

interface OpenOrderRow {
  order_id: string;
  erp_folio: string;
  status: string;
  has_delivery_event: boolean;
}

/**
 * Resuelve los pedidos abiertos de un viaje `cerrado` (B1).
 *
 * Un pedido sin evento de entrega queda con dos destinos explícitos:
 * `asignado` vuelve a `capturado` y `cancelacion_solicitada` se concluye a
 * `cancelado` con su aviso resuelto. La fila de `trip_stop_orders` no se borra:
 * se marca liberada con autor, hora y motivo opcional para conservar la
 * historia del viaje y bloquear la captura en él. Los pedidos con evento de
 * entrega o en otro estado no se tocan.
 *
 * Bloquea el viaje y luego los pedidos activos en orden determinista (`id`
 * ascendente), el mismo orden que el cierre y la captura, para no liberar un
 * pedido que a la vez está recibiendo su evento.
 */
export async function resolveOpenOrders(
  pool: Pool,
  options: ResolveOpenOrdersOptions,
): Promise<ResolveOpenOrdersResponse> {
  const reason =
    options.reason === undefined || options.reason === null || options.reason.trim() === ''
      ? null
      : options.reason.trim();

  const resolvedOrders = await withTransaction(pool, async (client) => {
    const trip = await loadTripRow(client, options.tripId, true);
    if (trip.status !== 'cerrado') {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_NOT_RESOLVABLE,
        'Solo un viaje cerrado admite resolver pedidos abiertos.',
      );
    }

    // Mismo orden de bloqueo que cierre y captura: viaje y después pedidos.
    await client.query(
      `SELECT o.id
         FROM orders o
         JOIN trip_stop_orders tso ON tso.order_id = o.id
         JOIN trip_stops ts ON ts.id = tso.trip_stop_id
        WHERE ts.trip_id = $1
          AND tso.released_at IS NULL
        ORDER BY o.id ASC
        FOR UPDATE OF o`,
      [options.tripId],
    );

    const rowsRes = await client.query<OpenOrderRow>(
      `SELECT o.id AS order_id,
              o.erp_folio,
              o.status,
              EXISTS (
                SELECT 1
                  FROM delivery_events e
                 WHERE e.order_id = o.id
              ) AS has_delivery_event
         FROM trip_stop_orders tso
         JOIN trip_stops ts ON ts.id = tso.trip_stop_id
         JOIN orders o ON o.id = tso.order_id
        WHERE ts.trip_id = $1
          AND tso.released_at IS NULL
        ORDER BY o.erp_folio ASC, o.id ASC`,
      [options.tripId],
    );

    // Solo sin evento y en estado abierto: `cancelado` y los que ya tienen
    // entrega no se tocan (incluida la inconsistencia histórica reportada).
    const eligible = rowsRes.rows.filter(
      (row) =>
        !row.has_delivery_event &&
        (row.status === 'asignado' || row.status === 'cancelacion_solicitada'),
    );
    if (eligible.length === 0) {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_NOT_RESOLVABLE,
        'El viaje no tiene pedidos abiertos sin entrega para resolver.',
      );
    }

    const toCapturar = eligible.filter((row) => row.status === 'asignado');
    const toCancelar = eligible.filter((row) => row.status === 'cancelacion_solicitada');
    const resolvedOrders: ResolvableOrder[] = eligible.map((row) => ({
      orderId: row.order_id,
      erpFolio: row.erp_folio,
      effect: row.status === 'cancelacion_solicitada' ? 'cancelado' : 'capturado',
    }));

    if (toCapturar.length > 0) {
      await client.query(
        `UPDATE orders
            SET status = 'capturado',
                updated_by = $2,
                updated_at = now()
          WHERE id = ANY($1::uuid[])`,
        [toCapturar.map((row) => row.order_id), options.actorId],
      );
    }
    if (toCancelar.length > 0) {
      await client.query(
        `UPDATE orders
            SET status = 'cancelado',
                cancelled_by = $2,
                cancelled_at = now(),
                updated_by = $2,
                updated_at = now()
          WHERE id = ANY($1::uuid[])`,
        [toCancelar.map((row) => row.order_id), options.actorId],
      );
    }

    const noticesResolved = await resolvePendingNotices(
      client,
      toCancelar.map((row) => row.order_id),
      options.actorId,
    );

    await client.query(
      `UPDATE trip_stop_orders tso
          SET released_at = now(),
              released_by = $2,
              release_reason = $3
         FROM trip_stops ts
        WHERE tso.trip_stop_id = ts.id
          AND ts.trip_id = $1
          AND tso.order_id = ANY($4::uuid[])
          AND tso.released_at IS NULL`,
      [
        options.tripId,
        options.actorId,
        reason,
        eligible.map((row) => row.order_id),
      ],
    );

    const tripNumber = Number(trip.trip_number);
    for (const row of eligible) {
      const nextStatus = row.status === 'cancelacion_solicitada' ? 'cancelado' : 'capturado';
      await client.query(
        `INSERT INTO order_audit_events (order_id, event_type, payload, author_id)
         VALUES ($1, $2, $3::jsonb, $4)`,
        [
          row.order_id,
          'released_from_closed_trip',
          JSON.stringify({
            tripId: options.tripId,
            tripNumber,
            previousStatus: row.status,
            nextStatus,
            reason,
          }),
          options.actorId,
        ],
      );
    }

    await insertDispatchEvent(client, {
      tripId: options.tripId,
      eventType: 'open_orders_resolved',
      payload: {
        tripNumber,
        reason,
        releasedCount: eligible.length,
        returnedToCaptureCount: toCapturar.length,
        cancelledCount: toCancelar.length,
        noticesResolved,
        resolvedOrders,
      },
      authorId: options.actorId,
    });

    return resolvedOrders;
  });

  const trip = await withTransaction(pool, (client) =>
    loadTripDetail(client, options.tripId),
  );
  return { trip, resolvedOrders };
}
