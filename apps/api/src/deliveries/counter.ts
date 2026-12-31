import crypto from 'node:crypto';
import type { Pool } from 'pg';
import {
  AppError,
  COUNTER_ELIGIBLE_DEFAULT_WINDOW_DAYS,
  COUNTER_ELIGIBLE_MAX_WINDOW_DAYS,
  COUNTER_PHOTO_PURGE_BATCH_LIMIT,
  ERROR_CODES,
  getTodayInTimezone,
  isValidCalendarDate,
  type CounterCaptureResponse,
  type CounterEligibleOrder,
  type CounterEligibleTrip,
  type CounterEligibleTripsQuery,
  type CounterEligibleTripsResponse,
  type CreateCounterCaptureRequest,
  type DeliveryEventEvidence,
  type DeliveryPhotoMediaType,
  type DeliveryPhotoStatus,
} from '@geokontrol/core';
import { withTransaction } from '../db.js';
import { toIso, toIsoNullable } from '../shared/time.js';
import { TRIP_EVIDENCE_SELECT, mapTripSummary, type TripListRow } from './evidence.js';
import { purgeExpiredDeliveryPhotos } from './photo.js';

export interface CounterActor {
  id: string;
  username: string;
  fullName: string;
  role: string;
}

/** UUIDv7 del servidor para los eventos de mostrador. */
export function newUuidV7(now: Date = new Date()): string {
  const bytes = crypto.randomBytes(16);
  const ms = BigInt(now.getTime());
  bytes[0] = Number((ms >> 40n) & 0xffn);
  bytes[1] = Number((ms >> 32n) & 0xffn);
  bytes[2] = Number((ms >> 24n) & 0xffn);
  bytes[3] = Number((ms >> 16n) & 0xffn);
  bytes[4] = Number((ms >> 8n) & 0xffn);
  bytes[5] = Number(ms & 0xffn);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function shiftCalendarDate(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const shifted = new Date(Date.UTC(year!, month! - 1, day! + days));
  return shifted.toISOString().slice(0, 10);
}

function calendarDaysBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const fromUtc = Date.UTC(fy!, fm! - 1, fd!);
  const toUtc = Date.UTC(ty!, tm! - 1, td!);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

interface CounterOrderRow {
  trip_id: string;
  order_id: string;
  erp_folio: string;
  customer_name: string;
  order_status: CounterEligibleOrder['orderStatus'];
  trip_stop_id: string;
  stop_sequence: number | string;
  stop_label: string | null;
  has_event: boolean;
}

export async function listCounterEligibleTrips(
  pool: Pool,
  options: {
    now: Date;
    appTimezone: string;
    query: CounterEligibleTripsQuery;
  },
): Promise<CounterEligibleTripsResponse> {
  const today = getTodayInTimezone(options.appTimezone, options.now);
  const to = options.query.to ?? today;
  const from =
    options.query.from ??
    shiftCalendarDate(to, -(COUNTER_ELIGIBLE_DEFAULT_WINDOW_DAYS - 1));

  if (!isValidCalendarDate(from)) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'La fecha inicial no es válida.', {
      from: ['La fecha inicial no es válida.'],
    });
  }
  if (!isValidCalendarDate(to)) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'La fecha final no es válida.', {
      to: ['La fecha final no es válida.'],
    });
  }
  const daySpan = calendarDaysBetween(from, to);
  if (daySpan < 0) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'La ventana de fechas está invertida.', {
      from: ['La fecha inicial no puede ser posterior a la fecha final.'],
      to: ['La fecha final no puede ser anterior a la fecha inicial.'],
    });
  }
  if (daySpan + 1 > COUNTER_ELIGIBLE_MAX_WINDOW_DAYS) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      `La ventana de fechas no puede exceder ${COUNTER_ELIGIBLE_MAX_WINDOW_DAYS} días.`,
      {
        from: [`La ventana máxima es de ${COUNTER_ELIGIBLE_MAX_WINDOW_DAYS} días.`],
        to: [`La ventana máxima es de ${COUNTER_ELIGIBLE_MAX_WINDOW_DAYS} días.`],
      },
    );
  }

  await purgeExpiredDeliveryPhotos(pool, COUNTER_PHOTO_PURGE_BATCH_LIMIT);

  const baseConditions = [
    `t.operational_date BETWEEN $1::date AND $2::date`,
    `t.status IN ('en_curso', 'cerrado')`,
    `v.frozen_at IS NULL`,
    `EXISTS (
       SELECT 1 FROM trip_stops ds
        WHERE ds.trip_id = t.id AND ds.stop_type = 'entrega'
     )`,
  ];
  const values: unknown[] = [from, to];
  const add = (value: unknown): string => {
    values.push(value);
    return `$${values.length}`;
  };

  const countResult = await pool.query<{ total: number | string }>(
    `SELECT count(*)::int AS total
       FROM trips t
       LEFT JOIN trip_verdicts v ON v.trip_id = t.id
      WHERE ${baseConditions.join(' AND ')}`,
    values,
  );

  const listConditions = [...baseConditions];
  if (options.query.cursor) {
    const cursorRow = await pool.query<{
      operational_date: string;
      planned_departure_at: Date | string;
      trip_number: number | string;
      id: string;
    }>(
      `SELECT operational_date::text AS operational_date,
              planned_departure_at, trip_number, id
         FROM trips WHERE id = $1`,
      [options.query.cursor],
    );
    const cursor = cursorRow.rows[0];
    if (!cursor) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'cursor inválido.', {
        cursor: ['El cursor de paginación no existe.'],
      });
    }
    const opParam = add(cursor.operational_date);
    const depParam = add(cursor.planned_departure_at);
    const numParam = add(cursor.trip_number);
    const idParam = add(cursor.id);
    listConditions.push(
      `(t.operational_date, t.planned_departure_at, t.trip_number, t.id)
         < (${opParam}::date, ${depParam}::timestamptz, ${numParam}::int, ${idParam}::uuid)`,
    );
  }
  const limitParam = add(options.query.limit + 1);
  const tripResult = await pool.query<TripListRow>(
    `${TRIP_EVIDENCE_SELECT}
      WHERE ${listConditions.join(' AND ')}
      ORDER BY t.operational_date DESC,
               t.planned_departure_at DESC,
               t.trip_number DESC,
               t.id DESC
      LIMIT ${limitParam}`,
    values,
  );
  const hasMore = tripResult.rows.length > options.query.limit;
  const pageRows = hasMore
    ? tripResult.rows.slice(0, options.query.limit)
    : tripResult.rows;
  const total = Number(countResult.rows[0]?.total ?? 0);
  if (pageRows.length === 0) {
    return {
      items: [],
      counts: { total },
      nextCursor: null,
      serverTime: options.now.toISOString(),
    };
  }
  const tripIds = pageRows.map((row) => row.id);
  const ordersResult = await pool.query<CounterOrderRow>(
    `SELECT s.trip_id,
            o.id AS order_id,
            o.erp_folio,
            o.customer_name_snapshot AS customer_name,
            o.status AS order_status,
            s.id AS trip_stop_id,
            s.sequence AS stop_sequence,
            s.label AS stop_label,
            (e.id IS NOT NULL) AS has_event
       FROM trip_stops s
       JOIN trip_stop_orders tso ON tso.trip_stop_id = s.id
       JOIN orders o ON o.id = tso.order_id
       LEFT JOIN delivery_events e ON e.order_id = o.id
      WHERE s.trip_id = ANY($1::uuid[])
        AND s.stop_type = 'entrega'
        AND tso.released_at IS NULL
      ORDER BY s.trip_id ASC, s.sequence ASC, o.erp_folio ASC, o.id ASC`,
    [tripIds],
  );
  const ordersByTrip = new Map<string, CounterEligibleOrder[]>();
  for (const row of ordersResult.rows) {
    const hasEvent = Boolean(row.has_event);
    const reason: CounterEligibleOrder['reason'] =
      row.order_status === 'cancelado' ? 'cancelado' : hasEvent ? 'ya_tiene_evento' : null;
    const list = ordersByTrip.get(row.trip_id) ?? [];
    list.push({
      orderId: row.order_id,
      erpFolio: row.erp_folio,
      customerName: row.customer_name,
      orderStatus: row.order_status,
      tripStopId: row.trip_stop_id,
      stopSequence: Number(row.stop_sequence),
      stopLabel: row.stop_label,
      hasEvent,
      eligible: reason === null,
      reason,
    });
    ordersByTrip.set(row.trip_id, list);
  }
  const items: CounterEligibleTrip[] = pageRows.map((row) => {
    const orders = ordersByTrip.get(row.id) ?? [];
    return {
      // Los pedidos liberados de un viaje cerrado ya no se listan ni cuentan
      // en elegibles de mostrador (ADR decision 3).
      trip: { ...mapTripSummary(row), deliveryOrderCount: orders.length },
      orders,
    };
  });
  return {
    items,
    counts: { total },
    nextCursor: hasMore ? pageRows[pageRows.length - 1]!.id : null,
    serverTime: options.now.toISOString(),
  };
}

interface TripCaptureRow {
  id: string;
  status: string;
  operator_id: string;
  operator_full_name: string;
}

interface PhotoCaptureRow {
  id: string;
  media_type: DeliveryPhotoMediaType;
  byte_size: number | string;
  sha256: Buffer;
  status: DeliveryPhotoStatus;
  expires_at: Date | string;
  referenced_at: Date | string | null;
  uploaded_by: string;
  full_name: string | null;
  uploaded_at: Date | string;
  expired_by_time: boolean;
}

interface StoredCaptureRequestRow {
  request_id: string;
  actor_user_id: string;
  trip_id: string;
  photo_id: string;
  request_hash: Buffer;
  response: CounterCaptureResponse;
}

function canonicalCounterCaptureRequest(request: {
  requestId: string;
  tripId: string;
  orderIds: string[];
  photoId: string;
  observation: string | null;
}): Buffer {
  const canonical = {
    requestId: request.requestId.toLowerCase(),
    tripId: request.tripId.toLowerCase(),
    orderIds: [...request.orderIds].map((id) => id.toLowerCase()).sort(),
    photoId: request.photoId.toLowerCase(),
    observation: request.observation,
  };
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(canonical))
    .digest();
}

function captureConflictError(): AppError {
  return new AppError(
    409,
    ERROR_CODES.COUNTER_CAPTURE_ID_CONFLICT,
    'El requestId ya fue usado con otros datos o por otro usuario.',
  );
}

function photoExpiredError(): AppError {
  return new AppError(
    409,
    ERROR_CODES.DELIVERY_PHOTO_EXPIRED,
    'La fotografía de mostrador expiró; sube una fotografía nueva.',
  );
}

function photoAlreadyUsedError(existingPhotoId: string): AppError {
  const message = 'La fotografía ya fue usada en otra captura.';
  return new AppError(
    409,
    ERROR_CODES.DELIVERY_PHOTO_ALREADY_USED,
    message,
    { photo: [message] },
    { existingPhotoId },
  );
}

function mapCapturePhoto(row: PhotoCaptureRow) {
  return {
    id: row.id,
    mediaType: row.media_type,
    byteSize: Number(row.byte_size),
    sha256Hex: Buffer.from(row.sha256).toString('hex'),
    status: row.status,
    expiresAt: toIso(row.expires_at),
    referencedAt: toIsoNullable(row.referenced_at),
    uploadedBy: { id: row.uploaded_by, fullName: row.full_name ?? '' },
    uploadedAt: toIso(row.uploaded_at),
    imageUrl: `/api/v1/deliveries/photos/${row.id}/content`,
  };
}

export async function createCounterCapture(
  pool: Pool,
  input: {
    actor: CounterActor;
    request: CreateCounterCaptureRequest;
    now: () => Date;
  },
): Promise<CounterCaptureResponse> {
  const { actor, request, now } = input;
  const requestId = request.requestId.toLowerCase();
  const tripId = request.tripId.toLowerCase();
  const photoId = request.photoId.toLowerCase();
  const orderIds = request.orderIds.map((id) => id.toLowerCase());
  const observation = request.observation ?? null;
  const requestHash = canonicalCounterCaptureRequest({
    requestId,
    tripId,
    orderIds,
    photoId,
    observation,
  });

  return withTransaction(pool, async (client) => {
    // Orden fijo de locks: request -> viaje -> foto/huella -> pedidos ordenados.
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
      `delivery_request:${requestId}`,
    ]);
    const existingRequest = await client.query<StoredCaptureRequestRow>(
      `SELECT request_id, actor_user_id, trip_id, photo_id, request_hash, response
         FROM delivery_counter_capture_requests
        WHERE request_id = $1`,
      [requestId],
    );
    const stored = existingRequest.rows[0];
    if (stored) {
      if (
        stored.actor_user_id !== actor.id ||
        stored.trip_id !== tripId ||
        stored.photo_id !== photoId ||
        !Buffer.from(stored.request_hash).equals(requestHash)
      ) {
        throw captureConflictError();
      }
      return { ...stored.response, duplicate: true };
    }

    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
      `delivery_trip:${tripId}`,
    ]);
    const tripResult = await client.query<TripCaptureRow>(
      `SELECT t.id, t.status, t.operator_id, op.full_name AS operator_full_name
         FROM trips t
         JOIN operators op ON op.id = t.operator_id
        WHERE t.id = $1
        FOR SHARE OF t`,
      [tripId],
    );
    const trip = tripResult.rows[0];
    if (!trip) {
      throw new AppError(404, ERROR_CODES.TRIP_NOT_FOUND, 'Viaje no encontrado.');
    }
    if (trip.status === 'cancelado') {
      throw new AppError(
        409,
        ERROR_CODES.COUNTER_TRIP_NOT_ELIGIBLE,
        'Un viaje cancelado no admite captura en mostrador.',
      );
    }
    if (trip.status !== 'en_curso' && trip.status !== 'cerrado') {
      throw new AppError(
        409,
        ERROR_CODES.COUNTER_TRIP_NOT_ELIGIBLE,
        'La captura en mostrador solo está disponible para viajes en curso o cerrados con el veredicto de E05 sin congelar.',
      );
    }
    const verdictResult = await client.query<{ frozen_at: Date | string | null }>(
      `SELECT frozen_at FROM trip_verdicts WHERE trip_id = $1`,
      [tripId],
    );
    if (verdictResult.rows[0]?.frozen_at != null) {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_VERDICT_FROZEN,
        'El veredicto ya está congelado; la captura en mostrador no está disponible.',
      );
    }

    const prePhoto = await client.query<{ id: string; sha256: Buffer }>(
      `SELECT id, sha256 FROM delivery_document_photos WHERE id = $1`,
      [photoId],
    );
    const prePhotoRow = prePhoto.rows[0];
    if (!prePhotoRow) {
      throw new AppError(
        404,
        ERROR_CODES.DELIVERY_PHOTO_NOT_FOUND,
        'Fotografía de entrega no encontrada.',
      );
    }
    const photoLockKeys = [
      `delivery_photo:${photoId}`,
      `delivery_photo_sha:${Buffer.from(prePhotoRow.sha256).toString('hex')}`,
    ].sort();
    await client.query(
      `SELECT pg_advisory_xact_lock(hashtextextended(lock_key, 0))
         FROM (SELECT unnest($1::text[]) AS lock_key ORDER BY lock_key) keys`,
      [photoLockKeys],
    );

    const photoResult = await client.query<PhotoCaptureRow>(
      `SELECT ph.id, ph.media_type, ph.byte_size, ph.sha256, ph.status,
              ph.expires_at, ph.referenced_at, ph.uploaded_by,
              u.full_name, ph.uploaded_at,
              (ph.expires_at <= now()) AS expired_by_time
         FROM delivery_document_photos ph
         JOIN users u ON u.id = ph.uploaded_by
        WHERE ph.id = $1
        FOR UPDATE OF ph`,
      [photoId],
    );
    const photo = photoResult.rows[0];
    if (!photo) {
      throw new AppError(
        404,
        ERROR_CODES.DELIVERY_PHOTO_NOT_FOUND,
        'Fotografía de entrega no encontrada.',
      );
    }
    if (photo.status === 'expirada' || (photo.status === 'pendiente' && photo.expired_by_time)) {
      throw photoExpiredError();
    }
    if (photo.status === 'referenciada') {
      throw photoAlreadyUsedError(photo.id);
    }

    const sortedOrderIds = [...orderIds].sort();
    if (sortedOrderIds.length > 0) {
      await client.query(
        `SELECT pg_advisory_xact_lock(hashtextextended(lock_key, 0))
           FROM (SELECT unnest($1::text[]) AS lock_key ORDER BY lock_key) keys`,
        [sortedOrderIds.map((orderId) => `delivery_order:${orderId}`)],
      );
    }
    const membershipResult = await client.query<{
      order_id: string;
      trip_stop_id: string;
      order_status: string;
      has_event: boolean;
    }>(
      `SELECT tso.order_id,
              s.id AS trip_stop_id,
              o.status AS order_status,
              EXISTS (
                SELECT 1 FROM delivery_events e WHERE e.order_id = o.id
              ) AS has_event
         FROM trip_stops s
         JOIN trip_stop_orders tso ON tso.trip_stop_id = s.id
         JOIN orders o ON o.id = tso.order_id
        WHERE s.trip_id = $1
          AND s.stop_type = 'entrega'
          AND tso.order_id = ANY($2::uuid[])
          AND tso.released_at IS NULL
        ORDER BY tso.order_id ASC, s.sequence ASC, s.id ASC
        FOR SHARE OF o, s, tso`,
      [tripId, orderIds],
    );
    const membershipByOrder = new Map<
      string,
      { tripStopId: string; orderStatus: string; hasEvent: boolean }
    >();
    for (const row of membershipResult.rows) {
      if (!membershipByOrder.has(row.order_id)) {
        membershipByOrder.set(row.order_id, {
          tripStopId: row.trip_stop_id,
          orderStatus: row.order_status,
          hasEvent: Boolean(row.has_event),
        });
      }
    }
    const details: Array<{ orderId: string; tripStopId: string }> = [];
    for (const orderId of orderIds) {
      const member = membershipByOrder.get(orderId);
      if (!member) {
        throw new AppError(
          409,
          ERROR_CODES.DELIVERY_ORDER_NOT_IN_TRIP,
          'El pedido no pertenece a una parada de entrega del viaje.',
        );
      }
      if (member.orderStatus === 'cancelado') {
        throw new AppError(
          409,
          ERROR_CODES.DELIVERY_ORDER_CANCELLED,
          'El pedido fue cancelado; no admite evento de entrega.',
        );
      }
      if (member.hasEvent) {
        throw new AppError(
          409,
          ERROR_CODES.DELIVERY_EVENT_ALREADY_EXISTS,
          'Este pedido ya tiene evento de entrega.',
        );
      }
      details.push({ orderId, tripStopId: member.tripStopId });
    }

    // La hora se toma dentro de la transacción y después de las validaciones y
    // locks, para que `occurred_at`, `received_at` y los UUIDv7 compartan el
    // mismo instante del servidor al crear la evidencia.
    const occurredAt = now();
    const receivedAt = occurredAt.toISOString();
    const eventIds = details.map(() => newUuidV7(occurredAt));
    try {
      await client.query(
        `INSERT INTO delivery_events (
           id, order_id, trip_id, trip_stop_id, channel, evidence_type,
           occurred_at, received_at, recipient_name, recipient_role,
           recipient_note, missing_items_note, counter_observation,
           signature_id, photo_id, mobile_device_id, recorded_by_user_id
         )
         SELECT t.id, t.order_id, $1::uuid, t.trip_stop_id,
                'mostrador', 'foto_documento',
                $2::timestamptz, $2::timestamptz, NULL, NULL,
                NULL, NULL, $3::text,
                NULL, $4::uuid, NULL, $5::uuid
           FROM unnest($6::uuid[], $7::uuid[], $8::uuid[])
             AS t(id, order_id, trip_stop_id)`,
        [
          tripId,
          occurredAt,
          observation,
          photoId,
          actor.id,
          eventIds,
          details.map((detail) => detail.orderId),
          details.map((detail) => detail.tripStopId),
        ],
      );
    } catch (error) {
      const pgError = error as { code?: string; constraint?: string };
      if (pgError.code === '23505') {
        if (pgError.constraint === 'delivery_events_one_per_order') {
          throw new AppError(
            409,
            ERROR_CODES.DELIVERY_EVENT_ALREADY_EXISTS,
            'Este pedido ya tiene evento de entrega.',
          );
        }
        throw photoAlreadyUsedError(photoId);
      }
      if (pgError.code === '23514' && pgError.constraint === 'delivery_events_photo_active_ck') {
        throw photoExpiredError();
      }
      if (
        pgError.code === '22003' ||
        pgError.code === '22007' ||
        pgError.code === '22008' ||
        pgError.code === '23514'
      ) {
        throw new AppError(
          400,
          ERROR_CODES.VALIDATION_ERROR,
          'Datos de captura en mostrador inválidos.',
        );
      }
      throw error;
    }

    const referencedPhoto = await client.query<PhotoCaptureRow>(
      `SELECT ph.id, ph.media_type, ph.byte_size, ph.sha256, ph.status,
              ph.expires_at, ph.referenced_at, ph.uploaded_by,
              u.full_name, ph.uploaded_at,
              (ph.expires_at <= now()) AS expired_by_time
         FROM delivery_document_photos ph
         JOIN users u ON u.id = ph.uploaded_by
        WHERE ph.id = $1`,
      [photoId],
    );
    const photoRow = referencedPhoto.rows[0]!;
    const photoMeta = mapCapturePhoto(photoRow);
    const operator = { id: trip.operator_id, fullName: trip.operator_full_name };
    const events: DeliveryEventEvidence[] = details.map((detail, index) => ({
      id: eventIds[index]!,
      orderId: detail.orderId,
      tripId,
      tripStopId: detail.tripStopId,
      occurredAt: receivedAt,
      deviceOccurredAt: null,
      clockOffsetMs: null,
      receivedAt,
      channel: 'mostrador',
      evidenceType: 'foto_documento',
      recipientName: null,
      recipientRole: null,
      recipientNote: null,
      missingItemsNote: null,
      counterObservation: observation,
      operator,
      recordedByUser: {
        id: actor.id,
        username: actor.username,
        fullName: actor.fullName,
        role: actor.role,
      },
      recordedByMobileDevice: null,
      evidence: {
        type: 'foto_documento',
        photoId: photoMeta.id,
        imageUrl: photoMeta.imageUrl,
        mediaType: photoMeta.mediaType,
        byteSize: photoMeta.byteSize,
        sha256Hex: photoMeta.sha256Hex,
      },
    }));
    const response: CounterCaptureResponse = {
      events,
      photo: photoMeta,
      duplicate: false,
    };

    try {
      await client.query(
        `INSERT INTO delivery_counter_capture_requests (
           request_id, actor_user_id, trip_id, photo_id, request_hash, response
         ) VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
        [
          requestId,
          actor.id,
          tripId,
          photoId,
          requestHash,
          JSON.stringify(response),
        ],
      );
    } catch (error) {
      const pgError = error as { code?: string; constraint?: string };
      if (
        pgError.code === '23505' &&
        pgError.constraint === 'delivery_counter_capture_requests_photo_uidx'
      ) {
        throw photoAlreadyUsedError(photoId);
      }
      if (pgError.code === '23505') {
        throw captureConflictError();
      }
      throw error;
    }
    return response;
  });
}
