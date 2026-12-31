import { AppError, ERROR_CODES, type CloseSource } from '@geokontrol/core';
import { openAlert, resolveAlertAutomatically } from './alerts.js';
import type { TelemetryQueryable } from './normalize.js';
import { evaluateTripVerdict, type TripVerdictState } from './verdict.js';

/**
 * Cierre del viaje (`AD-37`, `AD-6`, `E05-REQ-47`).
 *
 * **Un solo escritor.** El cierre manual —el supervisor desde la API— y el
 * automático —la entrada sostenida al corralón— pasan por esta función, y
 * `close_source` dice cuál lo disparó. El automático no tiene autor: `closed_by`
 * queda nulo y **no** escribe `dispatch_events`, porque `author_id` es
 * obligatorio y un acto del sistema no tiene persona detrás (`INV-5`); su rastro
 * es la columna del viaje más los `geofence_events` que lo probaron.
 *
 * Corre en la transacción del llamador: el manual abre la suya desde la ruta y
 * el automático, **después** del commit del punto, en una transacción propia.
 * Un fallo del cierre automático no puede revertir el punto que lo disparó.
 */

export interface OpenDeliveryOrder {
  orderId: string;
  erpFolio: string;
  status: string;
}

export interface OpenDeliveryStop {
  stopId: string;
  sequence: number;
  label: string | null;
  orders: OpenDeliveryOrder[];
}

export type CloseSkipReason =
  | 'already_closed'
  | 'not_in_progress'
  | 'before_start'
  | 'future_point'
  | 'incomplete_delivery';

export interface CloseTripResult {
  tripId: string;
  tripNumber: number;
  unitId: string;
  /** `false` cuando el viaje no era cerrable y no se escribió nada. */
  closed: boolean;
  skippedReason: CloseSkipReason | null;
  closedAt: Date | null;
  closeSource: CloseSource;
  closedBy: string | null;
  verdict: TripVerdictState | null;
  /** Paradas de entrega sin evidencia de arribo al cerrar. */
  openStops: OpenDeliveryStop[];
  /** Pedidos no cancelados sin evento de entrega. */
  openOrders: OpenDeliveryOrder[];
  /** Alerta `envios_abiertos` o `cierre_sugerido` abierta, si hubo. */
  alertId: string | null;
}

export interface IncompleteDeliveryGaps {
  openStops: OpenDeliveryStop[];
  openOrders: OpenDeliveryOrder[];
}

export interface CloseTripOptions {
  tripId: string;
  closeSource: CloseSource;
  /**
   * Hora del cierre. El manual la recibe del supervisor —sin ella, la última
   * entrada al corralón posterior al arranque o, si no la hay, el reloj del
   * backend—; el automático usa la `origin_time` del punto que completó la
   * evidencia, nunca `now()` (`INV-2`, `E05-REQ-52`).
   */
  closedAt?: Date;
  /** Autor de la decisión: obligatorio conceptualmente en el cierre manual. */
  closedBy?: string | null;
  reason?: string | null;
  /** Reloj inyectable para la validación de la hora manual. */
  now?: Date;
}

interface TripRow {
  id: string;
  trip_number: number | string;
  unit_id: string;
  status: string;
  started_at: Date | null;
  closed_at: Date | null;
}

interface OpenStopRow {
  id: string;
  sequence: number | string;
  label: string | null;
  order_id: string | null;
  erp_folio: string | null;
  status: string | null;
}

/**
 * Paradas de entrega del viaje sin evidencia de arribo (`INV-4`).
 *
 * La evidencia es la fila `entrada` de `geofence_events` de esa parada para esa
 * unidad, la misma que usa el seguimiento: un viaje que cierra con entregas sin
 * visita las declara abiertas y **no** impide el cierre (`E05-REQ-55`).
 */
export async function loadOpenDeliveryStops(
  client: TelemetryQueryable,
  options: { tripId: string; unitId: string },
): Promise<OpenDeliveryStop[]> {
  const res = await client.query<OpenStopRow>(
    `SELECT s.id,
            s.sequence,
            s.label,
            o.id AS order_id,
            o.erp_folio,
            o.status
       FROM trip_stops s
       LEFT JOIN trip_stop_orders tso
              ON tso.trip_stop_id = s.id AND tso.released_at IS NULL
       LEFT JOIN orders o ON o.id = tso.order_id
      WHERE s.trip_id = $1
        AND s.stop_type = 'entrega'
        AND NOT EXISTS (
              SELECT 1
                FROM geofence_events e
               WHERE e.unit_id = $2
                 AND e.geofence_key = 'parada:' || s.id::text
                 AND e.event = 'entrada'
            )
      ORDER BY s.sequence ASC, o.erp_folio ASC`,
    [options.tripId, options.unitId],
  );

  const stops = new Map<string, OpenDeliveryStop>();
  for (const row of res.rows) {
    const stop = stops.get(row.id) ?? {
      stopId: row.id,
      sequence: Number(row.sequence),
      label: row.label,
      orders: [],
    };
    if (row.order_id !== null) {
      stop.orders.push({
        orderId: row.order_id,
        erpFolio: row.erp_folio ?? '',
        status: row.status ?? '',
      });
    }
    stops.set(row.id, stop);
  }
  return [...stops.values()];
}

/**
 * Pedidos no cancelados del viaje que todavía no tienen evento de entrega.
 *
 * Es la otra mitad de la completitud del cierre automático (A1): un arribo
 * registrado no basta si el pedido quedó atrapado en `asignado`.
 */
export async function loadOpenDeliveryOrders(
  client: TelemetryQueryable,
  options: { tripId: string },
): Promise<OpenDeliveryOrder[]> {
  const res = await client.query<{
    order_id: string;
    erp_folio: string;
    status: string;
  }>(
    `SELECT o.id AS order_id,
            o.erp_folio,
            o.status
       FROM trip_stop_orders tso
       JOIN trip_stops ts ON ts.id = tso.trip_stop_id
       JOIN orders o ON o.id = tso.order_id
      WHERE ts.trip_id = $1
        AND tso.released_at IS NULL
        AND o.status <> 'cancelado'
        AND NOT EXISTS (
              SELECT 1
                FROM delivery_events e
               WHERE e.order_id = o.id
            )
      ORDER BY o.erp_folio ASC, o.id ASC`,
    [options.tripId],
  );
  return res.rows.map((row) => ({
    orderId: row.order_id,
    erpFolio: row.erp_folio,
    status: row.status,
  }));
}

/** Paradas de entrega sin arribo y pedidos sin evento que faltan para cerrar (A1). */
export async function loadIncompleteDelivery(
  client: TelemetryQueryable,
  options: { tripId: string; unitId: string },
): Promise<IncompleteDeliveryGaps> {
  const openStops = await loadOpenDeliveryStops(client, options);
  const openOrders = await loadOpenDeliveryOrders(client, options);
  return { openStops, openOrders };
}

/**
 * Folios de pedidos con cancelación solicitada que impiden el cierre manual.
 * El supervisor debe concluirlos primero: cerrar con la solicitud pendiente
 * dejaría el aviso colgado en un viaje histórico.
 */
async function loadPendingCancellationFolios(
  client: TelemetryQueryable,
  tripId: string,
): Promise<string[]> {
  const res = await client.query<{ erp_folio: string }>(
    `SELECT o.erp_folio
       FROM trip_stop_orders tso
       JOIN trip_stops ts ON ts.id = tso.trip_stop_id
       JOIN orders o ON o.id = tso.order_id
      WHERE ts.trip_id = $1
        AND tso.released_at IS NULL
        AND o.status = 'cancelacion_solicitada'
      ORDER BY o.erp_folio ASC, o.id ASC`,
    [tripId],
  );
  return res.rows.map((row) => row.erp_folio);
}

/**
 * Bloquea los pedidos del viaje en orden determinista (`id` ascendente), siempre
 * después del viaje (`FOR UPDATE` en `trips`). Es el mismo orden que usan la
 * conclusión, la captura y la resolución de abiertos: evita intercalados y
 * ciclos de espera entre escrituras que compiten por el mismo pedido.
 */
async function lockTripOrders(client: TelemetryQueryable, tripId: string): Promise<void> {
  await client.query(
    `SELECT o.id
       FROM orders o
       JOIN trip_stop_orders tso ON tso.order_id = o.id
       JOIN trip_stops ts ON ts.id = tso.trip_stop_id
      WHERE ts.trip_id = $1
        AND tso.released_at IS NULL
      ORDER BY o.id ASC
      FOR UPDATE OF o`,
    [tripId],
  );
}

/**
 * Aviso de envíos abiertos (`E05-REQ-55`).
 *
 * Se abre con la lista de paradas y pedidos y no bloquea el cierre: el PRD pide
 * visibilizar lo que quedó sin entregar, no impedir que el turno termine. La
 * llave `envios:<tripId>` hace que un cierre repetido no duplique la alerta.
 */
async function openOpenShipmentsAlert(
  client: TelemetryQueryable,
  options: {
    tripId: string;
    tripNumber: number;
    unitId: string;
    closedAt: Date;
    stops: OpenDeliveryStop[];
    orders: OpenDeliveryOrder[];
  },
): Promise<string | null> {
  if (options.stops.length === 0 && options.orders.length === 0) return null;
  const uniqueOrderIds = new Set<string>();
  for (const stop of options.stops) {
    for (const order of stop.orders) uniqueOrderIds.add(order.orderId);
  }
  for (const order of options.orders) uniqueOrderIds.add(order.orderId);
  return openAlert(client, {
    type: 'envios_abiertos',
    unitId: options.unitId,
    tripId: options.tripId,
    originTime: options.closedAt,
    dedupeKey: `envios:${options.tripId}`,
    detail: {
      tripNumber: options.tripNumber,
      closedAt: options.closedAt.toISOString(),
      stopCount: options.stops.length,
      orderCount: uniqueOrderIds.size,
      stops: options.stops.map((stop) => ({
        stopId: stop.stopId,
        sequence: stop.sequence,
        label: stop.label,
        orderIds: stop.orders.map((order) => order.orderId),
        folios: stop.orders.map((order) => order.erpFolio),
      })),
      openOrders: options.orders.map((order) => ({
        orderId: order.orderId,
        erpFolio: order.erpFolio,
        status: order.status,
      })),
    },
  });
}

function validationError(field: string, message: string): AppError {
  return new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Datos de entrada inválidos.', {
    [field]: [message],
  });
}

/**
 * Última evidencia de regreso al corralón de la unidad dentro del viaje
 * (`REQ-01`): la `origin_time` de la `entrada` más reciente posterior al
 * arranque y no posterior a `now`. `null` deja que el cierre manual use `now`.
 */
async function loadLatestCorralonReturn(
  client: TelemetryQueryable,
  options: { unitId: string; after: Date; now: Date },
): Promise<Date | null> {
  const res = await client.query<{ origin_time: Date }>(
    `SELECT origin_time
       FROM geofence_events
      WHERE unit_id = $1
        AND geofence_kind = 'corralon'
        AND event = 'entrada'
        AND origin_time > $2
        AND origin_time <= $3
      ORDER BY origin_time DESC
      LIMIT 1`,
    [options.unitId, options.after, options.now],
  );
  const row = res.rows[0];
  return row ? new Date(row.origin_time) : null;
}

/**
 * Cierra el viaje: estado, hora, autor y fuente; bitácora solo si es manual; el
 * veredicto; los avisos de la compuerta y los envíos abiertos.
 *
 * El viaje se bloquea antes de decidir, así que dos cierres en carrera —el
 * manual del supervisor y el automático del ingestor— no pueden escribir dos
 * veces: el segundo ve el estado ya escrito y responde según su disparador.
 * El manual rechaza con `409`; el automático se retira en silencio, porque su
 * señal llegó tarde y el viaje ya está cerrado.
 */
export async function closeTrip(
  client: TelemetryQueryable,
  options: CloseTripOptions,
): Promise<CloseTripResult> {
  const manual = options.closeSource === 'manual';
  const now = options.now ?? new Date();

  const tripRes = await client.query<TripRow>(
    `SELECT id, trip_number, unit_id, status, started_at, closed_at
       FROM trips
      WHERE id = $1
      FOR UPDATE`,
    [options.tripId],
  );
  const trip = tripRes.rows[0];
  if (!trip) {
    throw new AppError(404, ERROR_CODES.TRIP_NOT_FOUND, 'Viaje no encontrado.');
  }

  const tripNumber = Number(trip.trip_number);
  const skipped = (reason: CloseSkipReason): CloseTripResult => ({
    tripId: trip.id,
    tripNumber,
    unitId: trip.unit_id,
    closed: false,
    skippedReason: reason,
    closedAt: null,
    closeSource: options.closeSource,
    closedBy: manual ? (options.closedBy ?? null) : null,
    verdict: null,
    openStops: [],
    openOrders: [],
    alertId: null,
  });

  if (trip.status === 'cerrado') {
    if (manual) {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_ALREADY_CLOSED,
        'El viaje ya está cerrado.',
      );
    }
    return skipped('already_closed');
  }
  if (trip.status !== 'en_curso' || trip.started_at === null) {
    if (manual) {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_NOT_CLOSABLE,
        'El viaje no está en curso: no se puede cerrar.',
      );
    }
    return skipped('not_in_progress');
  }

  // El viaje ya está bloqueado: ahora los pedidos, en orden determinista. Así
  // una solicitud de cancelación o una captura concurrente termina antes de
  // que el cierre lea el estado y decida (RACE CLOSE_VS_CONCLUDE /
  // AUTO_CLOSE_VS_REQUEST).
  await lockTripOrders(client, trip.id);

  const pendingFolios = await loadPendingCancellationFolios(client, trip.id);
  const startedAt = new Date(trip.started_at);
  let closedAt: Date;
  if (manual && options.closedAt === undefined) {
    const returnAt = await loadLatestCorralonReturn(client, {
      unitId: trip.unit_id,
      after: startedAt,
      now,
    });
    closedAt = returnAt ?? now;
  } else {
    closedAt = options.closedAt ?? now;
  }

  if (manual) {
    // `INV-18`: la hora del cierre es un hecho del viaje, no del reloj de la
    // pantalla. Antes de la salida o en el futuro no describe un cierre.
    if (closedAt.getTime() < startedAt.getTime()) {
      throw validationError('closedAt', 'La hora del cierre no puede ser anterior a la salida.');
    }
    if (closedAt.getTime() > now.getTime()) {
      throw validationError('closedAt', 'La hora del cierre no puede estar en el futuro.');
    }
    if ((options.closedBy ?? null) === null) {
      // La bitácora del cierre manual lleva autor y `dispatch_events.author_id`
      // es `NOT NULL`: sin autor no hay acto humano que registrar.
      throw validationError('closedBy', 'El cierre manual necesita el autor de la sesión.');
    }
    if (pendingFolios.length > 0) {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_HAS_PENDING_CANCELLATIONS,
        `El viaje tiene cancelaciones solicitadas pendientes (${pendingFolios.join(', ')}). Debes concluir primero cada solicitud desde el tablero antes de cerrar.`,
      );
    }
  } else {
    if (closedAt.getTime() > now.getTime()) {
      // Un punto con el reloj adelantado no fecha hechos que todavía no
      // ocurrieron: el cierre espera a que su hora sea pasada y la recuperación
      // horaria lo cierra entonces.
      return skipped('future_point');
    }
    if (closedAt.getTime() < startedAt.getTime()) {
      // La entrada al corralón es anterior al arranque: no es el regreso de este
      // viaje y el cierre no se inventa.
      return skipped('before_start');
    }

    // El cierre automático tampoco deja un viaje cerrado con una cancelación
    // pendiente: aunque el pedido ya tuviera evento (inconsistencia histórica),
    // se mantiene `en_curso` y `cierre_sugerido` para que el supervisor decida.
    const gaps = await loadIncompleteDelivery(client, {
      tripId: trip.id,
      unitId: trip.unit_id,
    });
    const hasPendingCancellation = pendingFolios.length > 0;
    const hasGaps = gaps.openStops.length > 0 || gaps.openOrders.length > 0;
    if (hasPendingCancellation || hasGaps) {
      const suggestionId = await openAlert(client, {
        type: 'cierre_sugerido',
        unitId: trip.unit_id,
        tripId: trip.id,
        originTime: closedAt,
        dedupeKey: `cierre_sugerido:${trip.id}`,
        detail: {
          tripNumber,
          closedAt: closedAt.toISOString(),
          reason: hasPendingCancellation ? 'pending_cancellation' : 'incomplete_delivery',
          ...(hasPendingCancellation ? { pendingCancellations: pendingFolios } : {}),
          openStopCount: gaps.openStops.length,
          openOrderCount: gaps.openOrders.length,
          openStops: gaps.openStops.map((stop) => ({
            stopId: stop.stopId,
            sequence: stop.sequence,
            label: stop.label,
            orderIds: stop.orders.map((order) => order.orderId),
            folios: stop.orders.map((order) => order.erpFolio),
          })),
          openOrders: gaps.openOrders.map((order) => ({
            orderId: order.orderId,
            erpFolio: order.erpFolio,
            status: order.status,
          })),
        },
      });
      return {
        tripId: trip.id,
        tripNumber,
        unitId: trip.unit_id,
        closed: false,
        skippedReason: 'incomplete_delivery',
        closedAt: null,
        closeSource: options.closeSource,
        closedBy: null,
        verdict: null,
        openStops: gaps.openStops,
        openOrders: gaps.openOrders,
        alertId: suggestionId,
      };
    }
  }

  const closedBy = manual ? (options.closedBy ?? null) : null;
  const reason = manual ? (options.reason ?? null) : null;

  await client.query(
    `UPDATE trips
        SET status = 'cerrado',
            closed_at = $2,
            closed_by = $3,
            close_source = $4,
            -- Solo el acto humano deja autor de la última edición: el cierre
            -- automático no borra al supervisor que corrigió la tripulación
            -- antes (mismo criterio que el arranque por telemetría).
            updated_by = CASE WHEN $4::text = 'manual' THEN $3 ELSE updated_by END,
            updated_at = now()
      WHERE id = $1`,
    [trip.id, closedAt, closedBy, options.closeSource],
  );

  const openStops = await loadOpenDeliveryStops(client, {
    tripId: trip.id,
    unitId: trip.unit_id,
  });
  const openOrders = await loadOpenDeliveryOrders(client, { tripId: trip.id });

  if (manual) {
    // Acto humano con autor y hora (`INV-3`). El cierre automático no escribe
    // aquí: `author_id` es `NOT NULL` y su prueba son los `geofence_events`.
    await client.query(
      `INSERT INTO dispatch_events (entity_type, entity_id, event_type, payload, author_id)
       VALUES ('trip', $1, 'trip_closed', $2::jsonb, $3)`,
      [
        trip.id,
        JSON.stringify({
          tripNumber,
          closedAt: closedAt.toISOString(),
          reason,
          openOrders: openOrders.map((order) => ({
            orderId: order.orderId,
            erpFolio: order.erpFolio,
            status: order.status,
          })),
          openStops: openStops.map((stop) => ({
            stopId: stop.stopId,
            sequence: stop.sequence,
            orderIds: stop.orders.map((order) => order.orderId),
          })),
        }),
        closedBy,
      ],
    );
  }

  // Un cierre resuelve los avisos que esperaban este hecho: la sugerencia de
  // cierre y el viaje sin cerrar. Sus llaves son por viaje, así que la misma
  // resolución sirve para el cierre manual y para el automático.
  await resolveAlertAutomatically(client, {
    dedupePrefix: `cierre_sugerido:${trip.id}`,
    note: 'El viaje se cerró: la sugerencia queda atendida.',
  });
  await resolveAlertAutomatically(client, {
    dedupePrefix: `viaje_sin_cerrar:${trip.id}`,
    note: 'El viaje se cerró: el aviso de viaje sin cerrar queda atendido.',
  });

  const alertId = await openOpenShipmentsAlert(client, {
    tripId: trip.id,
    tripNumber,
    unitId: trip.unit_id,
    closedAt,
    stops: openStops,
    orders: openOrders,
  });

  // El veredicto se calcula en la misma transacción del cierre: la fila del
  // viaje ya tiene hora real y los puntos del intervalo son historia.
  const verdict = await evaluateTripVerdict(client, { tripId: trip.id, now });

  return {
    tripId: trip.id,
    tripNumber,
    unitId: trip.unit_id,
    closed: true,
    skippedReason: null,
    closedAt,
    closeSource: options.closeSource,
    closedBy,
    verdict,
    openStops,
    openOrders,
    alertId,
  };
}
