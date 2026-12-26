import crypto from 'node:crypto';
import type { Pool } from 'pg';
import {
  AppError,
  DELIVERY_PHOTO_MAX_BYTES,
  DELIVERY_PHOTO_MEDIA_TYPES,
  ERROR_CODES,
  type DeliveryPhotoMediaType,
  type DeliveryPhotoMeta,
} from '@geokontrol/core';
import type { DbClient } from '../db.js';

function isJpeg(buffer: Buffer): boolean {
  return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
}

function isPng(buffer: Buffer): boolean {
  return (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  );
}

function isWebp(buffer: Buffer): boolean {
  return (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}

const SIGNATURES: Record<DeliveryPhotoMediaType, (buffer: Buffer) => boolean> = {
  'image/jpeg': isJpeg,
  'image/png': isPng,
  'image/webp': isWebp,
};

export function isDeliveryPhotoMediaType(value: string): value is DeliveryPhotoMediaType {
  return (DELIVERY_PHOTO_MEDIA_TYPES as readonly string[]).includes(value);
}

export function deliveryPhotoInvalidError(message = 'El archivo no es una imagen válida.'): AppError {
  return new AppError(400, ERROR_CODES.DELIVERY_PHOTO_INVALID, message, { photo: [message] });
}

export function deliveryPhotoTooLargeError(): AppError {
  const message = 'La foto supera el máximo de 10 MiB.';
  return new AppError(413, ERROR_CODES.DELIVERY_PHOTO_TOO_LARGE, message, { photo: [message] });
}

export function deliveryPhotoUnsupportedTypeError(): AppError {
  const message = 'Formato no admitido: usa JPEG, PNG o WebP.';
  return new AppError(415, ERROR_CODES.DELIVERY_PHOTO_UNSUPPORTED_TYPE, message, {
    photo: [message],
  });
}

export function validateDeliveryPhoto(
  mediaType: string,
  content: Buffer,
  maxBytes = DELIVERY_PHOTO_MAX_BYTES,
): asserts mediaType is DeliveryPhotoMediaType {
  if (!isDeliveryPhotoMediaType(mediaType)) {
    throw deliveryPhotoUnsupportedTypeError();
  }
  if (content.length > maxBytes) {
    throw deliveryPhotoTooLargeError();
  }
  if (content.length === 0 || !SIGNATURES[mediaType](content)) {
    throw deliveryPhotoInvalidError();
  }
}

export function deliveryPhotoSha256Hex(content: Buffer): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export async function storeDeliveryPhoto(
  pool: Pool,
  input: {
    actor: { id: string; fullName: string };
    mediaType: string;
    content: Buffer;
    now?: Date;
  },
): Promise<DeliveryPhotoMeta> {
  validateDeliveryPhoto(input.mediaType, input.content);
  const digest = crypto.createHash('sha256').update(input.content).digest();
  const uploadedAt = input.now ?? new Date();
  const inserted = await pool.query<{ id: string; uploaded_at: Date | string }>(
    `INSERT INTO delivery_document_photos (
       media_type, byte_size, sha256, content, uploaded_by, uploaded_at
     ) VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, uploaded_at`,
    [
      input.mediaType,
      input.content.length,
      digest,
      input.content,
      input.actor.id,
      uploadedAt,
    ],
  );
  const row = inserted.rows[0]!;
  return {
    id: row.id,
    mediaType: input.mediaType,
    byteSize: input.content.length,
    sha256Hex: digest.toString('hex'),
    uploadedBy: { id: input.actor.id, fullName: input.actor.fullName },
    uploadedAt: toIso(row.uploaded_at),
    imageUrl: `/api/v1/deliveries/photos/${row.id}/content`,
  };
}

export async function loadDeliveryPhotoMeta(
  db: DbClient,
  photoId: string,
): Promise<DeliveryPhotoMeta | null> {
  const result = await db.query<{
    id: string;
    media_type: DeliveryPhotoMediaType;
    byte_size: number;
    sha256: Buffer;
    uploaded_by: string;
    uploaded_at: Date | string;
    full_name: string;
  }>(
    `SELECT ph.id, ph.media_type, ph.byte_size, ph.sha256, ph.uploaded_by,
            ph.uploaded_at, u.full_name
       FROM delivery_document_photos ph
       JOIN users u ON u.id = ph.uploaded_by
      WHERE ph.id = $1`,
    [photoId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    mediaType: row.media_type,
    byteSize: Number(row.byte_size),
    sha256Hex: Buffer.from(row.sha256).toString('hex'),
    uploadedBy: { id: row.uploaded_by, fullName: row.full_name },
    uploadedAt: toIso(row.uploaded_at),
    imageUrl: `/api/v1/deliveries/photos/${row.id}/content`,
  };
}

export async function loadDeliveryPhotoBinary(
  pool: Pool,
  photoId: string,
): Promise<{ mediaType: DeliveryPhotoMediaType; content: Buffer; byteSize: number }> {
  const result = await pool.query<{
    media_type: DeliveryPhotoMediaType;
    content: Buffer;
    byte_size: number;
  }>(
    `SELECT media_type, content, byte_size
       FROM delivery_document_photos
      WHERE id = $1`,
    [photoId],
  );
  const row = result.rows[0];
  if (!row) {
    throw new AppError(
      404,
      ERROR_CODES.DELIVERY_PHOTO_NOT_FOUND,
      'Fotografía de entrega no encontrada.',
    );
  }
  return {
    mediaType: row.media_type,
    content: Buffer.from(row.content),
    byteSize: Number(row.byte_size),
  };
}
