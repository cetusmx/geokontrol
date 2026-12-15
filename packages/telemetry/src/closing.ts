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

export type CloseSkipReason = 'already_closed' | 'not_in_progress' | 'before_start' | 'future_point';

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
  /** Alerta `envios_abiertos` abierta por este cierre, si hubo. */
  alertId: string | null;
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
       LEFT JOIN trip_stop_orders tso ON tso.trip_stop_id = s.id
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
  },
): Promise<string | null> {
  if (options.stops.length === 0) return null;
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
      orderCount: options.stops.reduce((total, stop) => total + stop.orders.length, 0),
      stops: options.stops.map((stop) => ({
        stopId: stop.stopId,
        sequence: stop.sequence,
        label: stop.label,
        orderIds: stop.orders.map((order) => order.orderId),
        folios: stop.orders.map((order) => order.erpFolio),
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
          openOrders: openStops.map((stop) => ({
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
    alertId,
  };
}
