import { z } from 'zod';
import {
  AppError,
  ERROR_CODES,
  FieldDeliveryEventInputSchema,
  isUuidV7,
  type ErrorCode,
  type EventSyncResult,
  type FieldDeliveryEventInput,
} from '@geokontrol/core';
import type { PoolClient } from 'pg';
import { invalidBatch } from '../shared/validation.js';
import { canonicalizeSignature } from './signature.js';

export class SyncItemError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'SyncItemError';
    this.code = code;
  }
}

export interface SyncDeviceContext {
  id: string;
  credentialId: string;
  clientId: string;
  publishedTripId: string | null;
}

export interface SyncClock {
  serverNow: Date;
  clockOffsetMs: number;
}

export interface ParsedEventSlot {
  index: number;
  id: string;
  raw: unknown;
}

const UuidSchema = z.string().uuid();

export const MAX_CLOCK_OFFSET_MS = 2_147_483_647;

export function computeClockOffsetMs(serverNow: Date, deviceNow: Date): number {
  return Math.round(serverNow.getTime() - deviceNow.getTime());
}

function safeCorrectedTime(raw: Date, clockOffsetMs: number, label: string): Date {
  const corrected = correctedDeviceTime(raw, clockOffsetMs);
  if (!Number.isFinite(corrected.getTime())) {
    throw new SyncItemError(
      ERROR_CODES.VALIDATION_ERROR,
      `${label} fuera de rango después de corregir el reloj.`,
    );
  }
  return corrected;
}

export function normalizeDeviceTime(raw: string): Date {
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Fecha de dispositivo inválida.');
  }
  return parsed;
}

export function correctedDeviceTime(raw: Date, clockOffsetMs: number): Date {
  return new Date(raw.getTime() + clockOffsetMs);
}

/**
 * Valida la parte estructural de cada evento del lote (identificadores y
 * UUIDv7). Los errores de contenido se devuelven por ítem más adelante.
 */
export function parseEventSlots(rawEvents: unknown[]): ParsedEventSlot[] {
  const slots: ParsedEventSlot[] = [];
  for (let index = 0; index < rawEvents.length; index += 1) {
    const raw = rawEvents[index];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw invalidBatch({ [`events.${index}`]: ['El evento debe ser un objeto.'] });
    }
    const record = raw as Record<string, unknown>;
    const id = record.id;
    const tripId = record.tripId;
    const orderId = record.orderId;
    const signatureId = record.signatureId;
    if (typeof id !== 'string' || !UuidSchema.safeParse(id).success || !isUuidV7(id)) {
      throw invalidBatch({ [`events.${index}.id`]: ['El id debe ser un UUIDv7 válido.'] });
    }
    if (typeof tripId !== 'string' || !UuidSchema.safeParse(tripId).success) {
      throw invalidBatch({ [`events.${index}.tripId`]: ['tripId inválido.'] });
    }
    if (typeof orderId !== 'string' || !UuidSchema.safeParse(orderId).success) {
      throw invalidBatch({ [`events.${index}.orderId`]: ['orderId inválido.'] });
    }
    if (
      typeof signatureId !== 'string' ||
      !UuidSchema.safeParse(signatureId).success ||
      !isUuidV7(signatureId)
    ) {
      throw invalidBatch({
        [`events.${index}.signatureId`]: ['El signatureId debe ser un UUIDv7 válido.'],
      });
    }
    slots.push({ index, id: id.toLowerCase(), raw });
  }
  return slots;
}

export function parseSignatureCandidates(rawSignatures: unknown[]): Map<string, unknown[]> {
  const map = new Map<string, unknown[]>();
  for (let index = 0; index < rawSignatures.length; index += 1) {
    const raw = rawSignatures[index];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw invalidBatch({ [`signatures.${index}`]: ['La firma debe ser un objeto.'] });
    }
    const id = (raw as Record<string, unknown>).id;
    if (typeof id !== 'string' || !UuidSchema.safeParse(id).success || !isUuidV7(id)) {
      throw invalidBatch({ [`signatures.${index}.id`]: ['El id debe ser un UUIDv7 válido.'] });
    }
    const key = id.toLowerCase();
    const list = map.get(key) ?? [];
    list.push(raw);
    map.set(key, list);
  }
  return map;
}

export function validateEventContent(
  raw: unknown,
): { ok: true; value: FieldDeliveryEventInput } | { ok: false; message: string } {
  const parsed = FieldDeliveryEventInputSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? 'Evento de entrega inválido.',
    };
  }
  return {
    ok: true,
    value: {
      ...parsed.data,
      id: parsed.data.id.toLowerCase(),
      tripId: parsed.data.tripId.toLowerCase(),
      orderId: parsed.data.orderId.toLowerCase(),
      signatureId: parsed.data.signatureId.toLowerCase(),
    },
  };
}

interface ExistingEventRow {
  id: string;
  order_id: string;
  trip_id: string;
  mobile_device_id: string | null;
}

interface SignatureRow {
  id: string;
  sha256: Buffer;
}

function toSyncError(error: unknown): SyncItemError {
  if (error instanceof SyncItemError) return error;
  if (error instanceof AppError) {
    return new SyncItemError(error.code, error.message);
  }
  throw error;
}

function canonicalForContext(raw: unknown) {
  try {
    return canonicalizeSignature(raw);
  } catch (error) {
    throw toSyncError(error);
  }
}

async function resolveSignature(
  client: PoolClient,
  params: {
    signatureId: string;
    candidates: unknown[];
    deviceId: string;
    clock: SyncClock;
  },
): Promise<string> {
  const existing = await client.query<SignatureRow>(
    `SELECT id, sha256 FROM delivery_signatures WHERE id = $1`,
    [params.signatureId],
  );
  const stored = existing.rows[0];
  if (stored) {
    const storedHash = Buffer.from(stored.sha256);
    for (const candidate of params.candidates) {
      const canonical = canonicalForContext(candidate);
      if (!canonical.sha256.equals(storedHash)) {
        throw new SyncItemError(
          ERROR_CODES.SIGNATURE_ID_CONFLICT,
          'La firma ya existe con contenido distinto.',
        );
      }
    }
    return stored.id;
  }

  if (params.candidates.length === 0) {
    throw new SyncItemError(
      ERROR_CODES.DELIVERY_SIGNATURE_NOT_FOUND,
      'La firma referenciada no está en la base ni en el lote.',
    );
  }

  const canonical = canonicalForContext(params.candidates[0]);
  for (const other of params.candidates.slice(1)) {
    const otherCanonical = canonicalForContext(other);
    if (!otherCanonical.sha256.equals(canonical.sha256)) {
      throw new SyncItemError(
        ERROR_CODES.SIGNATURE_ID_CONFLICT,
        'El mismo id de firma llega con contenido distinto en el lote.',
      );
    }
  }

  const deviceCapturedAt = normalizeDeviceTime(canonical.input.capturedAt);
  const capturedAt = safeCorrectedTime(
    deviceCapturedAt,
    params.clock.clockOffsetMs,
    'La hora de firma',
  );
  let inserted: { rows: Array<{ id: string }> };
  try {
    inserted = await client.query<{ id: string }>(
      `INSERT INTO delivery_signatures (
         id, mobile_device_id, view_box_width, view_box_height, strokes,
         stroke_count, point_count, sha256, byte_size, received_at,
         device_captured_at, clock_offset_ms, captured_at
       ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11, $12, $13)
       ON CONFLICT (id) DO NOTHING
       RETURNING id`,
      [
        params.signatureId,
        params.deviceId,
        canonical.input.viewBoxWidth,
        canonical.input.viewBoxHeight,
        JSON.stringify(canonical.strokes),
        canonical.strokeCount,
        canonical.pointCount,
        canonical.sha256,
        canonical.byteSize,
        params.clock.serverNow,
        deviceCapturedAt,
        params.clock.clockOffsetMs,
        capturedAt,
      ],
    );
  } catch (error) {
    const pgError = error as { code?: string };
    if (
      pgError.code === '22003' ||
      pgError.code === '22007' ||
      pgError.code === '22008' ||
      pgError.code === '23514'
    ) {
      throw new SyncItemError(ERROR_CODES.VALIDATION_ERROR, 'Firma inválida.');
    }
    throw error;
  }
  if (inserted.rows[0]) {
    return inserted.rows[0].id;
  }
  const raced = await client.query<SignatureRow>(
    `SELECT id, sha256 FROM delivery_signatures WHERE id = $1`,
    [params.signatureId],
  );
  const racedRow = raced.rows[0];
  if (!racedRow || !Buffer.from(racedRow.sha256).equals(canonical.sha256)) {
    throw new SyncItemError(
      ERROR_CODES.SIGNATURE_ID_CONFLICT,
      'La firma ya existe con contenido distinto.',
    );
  }
  return racedRow.id;
}

export interface ProcessEventParams {
  device: SyncDeviceContext;
  clock: SyncClock;
  input: FieldDeliveryEventInput;
  signatureCandidates: Map<string, unknown[]>;
}

/**
 * Procesa un evento de campo dentro de una transacción propia. Lanza
 * `SyncItemError` para fallos de dominio permanentes del ítem.
 */
export async function processFieldDeliveryEvent(
  client: PoolClient,
  params: ProcessEventParams,
): Promise<EventSyncResult> {
  const { device, clock, input } = params;

  // Serializa concurrencia sobre el mismo evento y el mismo pedido sin escribir
  // tablas de otras épicas (el advisory lock es transaccional y de solo lectura).
  const lockKeys = [`event:${input.id}`, `order:${input.orderId}`].sort();
  for (const key of lockKeys) {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [key]);
  }

  const existingById = await client.query<ExistingEventRow>(
    `SELECT id, order_id, trip_id, mobile_device_id
       FROM delivery_events
      WHERE id = $1`,
    [input.id],
  );
  const existing = existingById.rows[0];
  if (existing) {
    if (
      existing.order_id === input.orderId &&
      existing.trip_id === input.tripId &&
      existing.mobile_device_id === device.id
    ) {
      return { id: input.id, status: 'sincronizado', duplicate: true };
    }
    throw new SyncItemError(
      ERROR_CODES.SYNC_ITEM_ID_CONFLICT,
      'El UUIDv7 del evento ya existe para otro pedido, viaje o teléfono.',
    );
  }

  if (!device.publishedTripId) {
    throw new SyncItemError(
      ERROR_CODES.SYNC_ITEM_OUTSIDE_AUTHORIZED_UNIT,
      'El teléfono no tiene un viaje publicado vigente.',
    );
  }
  const published = await client.query<{ unit_id: string }>(
    `SELECT unit_id FROM trips WHERE id = $1`,
    [device.publishedTripId],
  );
  const publishedUnitId = published.rows[0]?.unit_id;
  if (!publishedUnitId) {
    throw new SyncItemError(
      ERROR_CODES.SYNC_ITEM_OUTSIDE_AUTHORIZED_UNIT,
      'El viaje publicado del teléfono no existe.',
    );
  }

  const publication = await client.query<{ trip_id: string }>(
    `SELECT trip_id FROM mobile_publications
      WHERE mobile_device_id = $1 AND trip_id = $2`,
    [device.id, input.tripId],
  );
  if (!publication.rows[0]) {
    throw new SyncItemError(
      ERROR_CODES.SYNC_ITEM_OUTSIDE_AUTHORIZED_UNIT,
      'El viaje no está publicado para este teléfono.',
    );
  }

  // Bloqueo compartido del viaje: la resolución de abiertos y el cierre toman
  // el viaje en exclusiva y luego los pedidos, así la captura espera y ve el
  // estado/liberación definitivos en lugar de colarse en la carrera.
  const tripResult = await client.query<{
    id: string;
    unit_id: string;
    status: string;
  }>(`SELECT id, unit_id, status FROM trips WHERE id = $1 FOR SHARE`, [input.tripId]);
  const trip = tripResult.rows[0];
  if (!trip || trip.unit_id !== publishedUnitId) {
    throw new SyncItemError(
      ERROR_CODES.SYNC_ITEM_OUTSIDE_AUTHORIZED_UNIT,
      'El viaje no pertenece a la unidad autorizada del teléfono.',
    );
  }
  if (trip.status === 'cancelado') {
    throw new SyncItemError(
      ERROR_CODES.DELIVERY_TRIP_CANCELLED,
      'El viaje fue cancelado; no admite eventos de entrega.',
    );
  }
  if (trip.status === 'asignado') {
    throw new SyncItemError(
      ERROR_CODES.DELIVERY_TRIP_NOT_STARTED,
      'El viaje aún no está en curso.',
    );
  }
  if (trip.status !== 'en_curso' && trip.status !== 'cerrado') {
    throw new SyncItemError(
      ERROR_CODES.DELIVERY_TRIP_CANCELLED,
      'El viaje no admite eventos de entrega.',
    );
  }

  const membership = await client.query<{
    trip_stop_id: string;
    order_status: string;
  }>(
    `SELECT s.id AS trip_stop_id, o.status AS order_status
       FROM trip_stops s
       JOIN trip_stop_orders tso ON tso.trip_stop_id = s.id
       JOIN orders o ON o.id = tso.order_id
      WHERE s.trip_id = $1
        AND s.stop_type = 'entrega'
        AND tso.order_id = $2
        AND tso.released_at IS NULL
      ORDER BY s.sequence ASC, s.id ASC
      FOR SHARE OF o, s, tso`,
    [input.tripId, input.orderId],
  );
  const member = membership.rows[0];
  if (!member) {
    throw new SyncItemError(
      ERROR_CODES.DELIVERY_ORDER_NOT_IN_TRIP,
      'El pedido no pertenece a una parada de entrega del viaje.',
    );
  }
  if (member.order_status === 'cancelado') {
    throw new SyncItemError(
      ERROR_CODES.DELIVERY_ORDER_CANCELLED,
      'El pedido fue cancelado; no admite evento de entrega.',
    );
  }

  const existingOrder = await client.query<{ id: string }>(
    `SELECT id FROM delivery_events WHERE order_id = $1`,
    [input.orderId],
  );
  if (existingOrder.rows[0]) {
    throw new SyncItemError(
      ERROR_CODES.DELIVERY_EVENT_ALREADY_EXISTS,
      'Este pedido ya tiene evento de entrega.',
    );
  }

  const signatureId = await resolveSignature(client, {
    signatureId: input.signatureId,
    candidates: params.signatureCandidates.get(input.signatureId) ?? [],
    deviceId: device.id,
    clock,
  });

  const deviceOccurredAt = normalizeDeviceTime(input.occurredAt);
  const occurredAt = safeCorrectedTime(deviceOccurredAt, clock.clockOffsetMs, 'La hora del evento');

  try {
    await client.query(
      `INSERT INTO delivery_events (
         id, order_id, trip_id, trip_stop_id, channel, evidence_type,
         occurred_at, device_occurred_at, clock_offset_ms, received_at,
         recipient_name, recipient_role, recipient_note, missing_items_note,
         signature_id, photo_id, mobile_device_id, recorded_by_user_id,
         counter_observation
       ) VALUES (
         $1, $2, $3, $4, 'campo', 'firma',
         $5, $6, $7, $8,
         $9, $10, $11, $12,
         $13, NULL, $14, NULL,
         NULL
       )`,
      [
        input.id,
        input.orderId,
        input.tripId,
        member.trip_stop_id,
        occurredAt,
        deviceOccurredAt,
        clock.clockOffsetMs,
        clock.serverNow,
        input.recipientName,
        input.recipientRole,
        input.recipientNote,
        input.missingItemsNote,
        signatureId,
        device.id,
      ],
    );
  } catch (error) {
    const pgError = error as { code?: string; constraint?: string };
    if (pgError.code === '23505') {
      if (pgError.constraint === 'delivery_events_one_per_order') {
        throw new SyncItemError(
          ERROR_CODES.DELIVERY_EVENT_ALREADY_EXISTS,
          'Este pedido ya tiene evento de entrega.',
        );
      }
      throw new SyncItemError(
        ERROR_CODES.SYNC_ITEM_ID_CONFLICT,
        'El UUIDv7 del evento ya existe.',
      );
    }
    if (
      pgError.code === '22003' ||
      pgError.code === '22007' ||
      pgError.code === '22008' ||
      pgError.code === '23514'
    ) {
      throw new SyncItemError(ERROR_CODES.VALIDATION_ERROR, 'Evento de entrega inválido.');
    }
    throw error;
  }

  return { id: input.id, status: 'sincronizado', duplicate: false };
}
