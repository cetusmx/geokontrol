import crypto from 'node:crypto';
import type { Pool } from 'pg';
import {
  AppError,
  ERROR_CODES,
  type CounterCaptureResponse,
  type CounterEligibleOrder,
  type CounterEligibleTrip,
  type CounterEligibleTripsResponse,
  type CreateCounterCaptureRequest,
  type DeliveryEventEvidence,
  type DeliveryPhotoMediaType,
} from '@geokontrol/core';
import { withTransaction } from '../db.js';
import { TRIP_EVIDENCE_SELECT, mapTripSummary, type TripListRow } from './evidence.js';

export interface CounterActor {
  id: string;
  username: string;
  fullName: string;
  role: string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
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

interface CounterOrderRow {
  trip_id: string;
  order_id: string;
  erp_folio: string;
  order_status: CounterEligibleOrder['orderStatus'];
  has_event: boolean;
}

export async function listCounterEligibleTrips(
  pool: Pool,
  options: { now: Date },
): Promise<CounterEligibleTripsResponse> {
  const tripResult = await pool.query<TripListRow>(
    `${TRIP_EVIDENCE_SELECT}
      WHERE t.status IN ('en_curso', 'cerrado')
        AND v.frozen_at IS NULL
        AND EXISTS (
          SELECT 1 FROM trip_stops ds
           WHERE ds.trip_id = t.id AND ds.stop_type = 'entrega'
        )
      ORDER BY t.operational_date DESC,
               t.planned_departure_at DESC,
               t.trip_number DESC,
               t.id DESC`,
  );
  if (tripResult.rows.length === 0) {
    return { items: [], serverTime: options.now.toISOString() };
  }
  const tripIds = tripResult.rows.map((row) => row.id);
  const ordersResult = await pool.query<CounterOrderRow>(
    `SELECT s.trip_id,
            o.id AS order_id,
            o.erp_folio,
            o.status AS order_status,
            (e.id IS NOT NULL) AS has_event
       FROM trip_stops s
       JOIN trip_stop_orders tso ON tso.trip_stop_id = s.id
       JOIN orders o ON o.id = tso.order_id
       LEFT JOIN delivery_events e ON e.order_id = o.id
      WHERE s.trip_id = ANY($1::uuid[])
        AND s.stop_type = 'entrega'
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
      orderStatus: row.order_status,
      hasEvent,
      eligible: reason === null,
      reason,
    });
    ordersByTrip.set(row.trip_id, list);
  }
  const items: CounterEligibleTrip[] = tripResult.rows.map((row) => ({
    trip: mapTripSummary(row),
    orders: ordersByTrip.get(row.id) ?? [],
  }));
  return { items, serverTime: options.now.toISOString() };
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
  byte_size: number;
  sha256: Buffer;
  uploaded_by: string;
  uploaded_at: Date | string;
  full_name: string;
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
  const tripId = request.tripId.toLowerCase();
  const photoId = request.photoId.toLowerCase();
  const orderIds = request.orderIds.map((id) => id.toLowerCase());
  const observation = request.observation ?? null;

  return withTransaction(pool, async (client) => {
    const lockKeys = [
      `delivery_trip:${tripId}`,
      `delivery_photo:${photoId}`,
      ...orderIds.map((id) => `delivery_order:${id}`),
    ].sort();
    for (const key of lockKeys) {
      await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [key]);
    }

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
      `SELECT frozen_at FROM trip_verdicts WHERE trip_id = $1 FOR SHARE`,
      [tripId],
    );
    if (verdictResult.rows[0]?.frozen_at != null) {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_VERDICT_FROZEN,
        'El veredicto ya está congelado; la captura en mostrador no está disponible.',
      );
    }

    const photoResult = await client.query<PhotoCaptureRow>(
      `SELECT ph.id, ph.media_type, ph.byte_size, ph.sha256, ph.uploaded_by,
              ph.uploaded_at, u.full_name
         FROM delivery_document_photos ph
         JOIN users u ON u.id = ph.uploaded_by
        WHERE ph.id = $1`,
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
    const usedResult = await client.query(
      `SELECT 1 FROM delivery_events WHERE photo_id = $1 LIMIT 1`,
      [photoId],
    );
    if (usedResult.rows[0]) {
      throw new AppError(
        409,
        ERROR_CODES.DELIVERY_PHOTO_ALREADY_USED,
        'La fotografía ya fue usada en otra captura.',
      );
    }

    const details: Array<{ orderId: string; tripStopId: string }> = [];
    for (const orderId of orderIds) {
      const membership = await client.query<{ trip_stop_id: string; order_status: string }>(
        `SELECT s.id AS trip_stop_id, o.status AS order_status
           FROM trip_stops s
           JOIN trip_stop_orders tso ON tso.trip_stop_id = s.id
           JOIN orders o ON o.id = tso.order_id
          WHERE s.trip_id = $1
            AND s.stop_type = 'entrega'
            AND tso.order_id = $2
          LIMIT 1
          FOR SHARE OF o`,
        [tripId, orderId],
      );
      const member = membership.rows[0];
      if (!member) {
        throw new AppError(
          409,
          ERROR_CODES.DELIVERY_ORDER_NOT_IN_TRIP,
          'El pedido no pertenece a una parada de entrega del viaje.',
        );
      }
      if (member.order_status === 'cancelado') {
        throw new AppError(
          409,
          ERROR_CODES.DELIVERY_ORDER_CANCELLED,
          'El pedido fue cancelado; no admite evento de entrega.',
        );
      }
      const existing = await client.query(
        `SELECT 1 FROM delivery_events WHERE order_id = $1 LIMIT 1`,
        [orderId],
      );
      if (existing.rows[0]) {
        throw new AppError(
          409,
          ERROR_CODES.DELIVERY_EVENT_ALREADY_EXISTS,
          'Este pedido ya tiene evento de entrega.',
        );
      }
      details.push({ orderId, tripStopId: member.trip_stop_id });
    }

    // La hora se toma dentro de la transacción y después de las validaciones y
    // locks, para que `occurred_at`, `received_at` y los UUIDv7 compartan el
    // mismo instante del servidor al crear la evidencia.
    const occurredAt = now();
    const photoMeta = {
      id: photo.id,
      mediaType: photo.media_type,
      byteSize: Number(photo.byte_size),
      sha256Hex: Buffer.from(photo.sha256).toString('hex'),
      uploadedBy: { id: photo.uploaded_by, fullName: photo.full_name },
      uploadedAt: toIso(photo.uploaded_at),
      imageUrl: `/api/v1/deliveries/photos/${photo.id}/content`,
    };
    const operator = { id: trip.operator_id, fullName: trip.operator_full_name };
    const receivedAt = occurredAt.toISOString();
    const events: DeliveryEventEvidence[] = [];

    for (const detail of details) {
      const eventId = newUuidV7(occurredAt);
      try {
        await client.query(
          `INSERT INTO delivery_events (
             id, order_id, trip_id, trip_stop_id, channel, evidence_type,
             occurred_at, received_at, recipient_name, recipient_role,
             recipient_note, missing_items_note, counter_observation,
             signature_id, photo_id, mobile_device_id, recorded_by_user_id
           ) VALUES (
             $1, $2, $3, $4, 'mostrador', 'foto_documento',
             $5, $5, NULL, NULL,
             NULL, NULL, $6,
             NULL, $7, NULL, $8
           )`,
          [eventId, detail.orderId, tripId, detail.tripStopId, occurredAt, observation, photoId, actor.id],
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
          throw new AppError(
            409,
            ERROR_CODES.DELIVERY_PHOTO_ALREADY_USED,
            'La fotografía ya fue usada en otra captura.',
          );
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

      events.push({
        id: eventId,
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
          photoId: photo.id,
          imageUrl: photoMeta.imageUrl,
          mediaType: photoMeta.mediaType,
          byteSize: photoMeta.byteSize,
          sha256Hex: photoMeta.sha256Hex,
        },
      });
    }

    return { events, photo: photoMeta };
  });
}
