import crypto from 'node:crypto';
import type { Pool } from 'pg';
import {
  AppError,
  COUNTER_PHOTO_MAX_DIMENSION_PX,
  COUNTER_PHOTO_MAX_PIXELS,
  COUNTER_PHOTO_PURGE_BATCH_LIMIT,
  DELIVERY_PHOTO_MAX_BYTES,
  DELIVERY_PHOTO_MEDIA_TYPES,
  ERROR_CODES,
  type CounterPhotoUploadResponse,
  type DeliveryPhotoMediaType,
  type DeliveryPhotoMeta,
  type DeliveryPhotoStatus,
} from '@geokontrol/core';
import { withTransaction } from '../db.js';

export interface DeliveryPhotoStructure {
  width: number;
  height: number;
}

const JPEG_SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function checkDimensions(width: number, height: number): void {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new Error('Dimensiones de imagen inválidas.');
  }
  if (width > COUNTER_PHOTO_MAX_DIMENSION_PX || height > COUNTER_PHOTO_MAX_DIMENSION_PX) {
    throw new Error('La imagen supera las dimensiones permitidas.');
  }
  if (width * height > COUNTER_PHOTO_MAX_PIXELS) {
    throw new Error('La imagen supera el total de píxeles permitido.');
  }
}

function parseJpegStructure(buffer: Buffer): DeliveryPhotoStructure {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    throw new Error('Firma JPEG inválida.');
  }
  let position = 2;
  let width = 0;
  let height = 0;
  let sawSof = false;
  let sawSos = false;
  let sawEoi = false;
  let guard = 0;

  while (position < buffer.length) {
    guard += 1;
    if (guard > 1_000_000) throw new Error('JPEG con demasiados segmentos.');
    if (buffer[position] !== 0xff) throw new Error('Segmento JPEG inválido.');
    let pointer = position + 1;
    while (pointer < buffer.length && buffer[pointer] === 0xff) pointer += 1;
    if (pointer >= buffer.length) throw new Error('JPEG truncado.');
    const marker = buffer[pointer]!;
    pointer += 1;
    if (marker === 0x00) throw new Error('Marcador JPEG inválido.');
    if (marker === 0xd9) {
      sawEoi = true;
      break;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      position = pointer;
      continue;
    }
    if (pointer + 2 > buffer.length) throw new Error('Segmento JPEG truncado.');
    const segmentLength = (buffer[pointer]! << 8) | buffer[pointer + 1]!;
    if (segmentLength < 2 || pointer + segmentLength > buffer.length) {
      throw new Error('Longitud de segmento JPEG inválida.');
    }
    if (JPEG_SOF_MARKERS.has(marker)) {
      if (sawSof) throw new Error('SOF JPEG duplicado.');
      if (segmentLength < 8) throw new Error('Cabecera SOF inválida.');
      const precision = buffer[pointer + 2]!;
      const candidateHeight = (buffer[pointer + 3]! << 8) | buffer[pointer + 4]!;
      const candidateWidth = (buffer[pointer + 5]! << 8) | buffer[pointer + 6]!;
      const components = buffer[pointer + 7]!;
      if (precision < 8 || precision > 16) throw new Error('Precisión JPEG inválida.');
      if (components < 1 || components > 4) throw new Error('Componentes JPEG inválidos.');
      if (segmentLength < 8 + components * 3) throw new Error('SOF JPEG truncado.');
      checkDimensions(candidateWidth, candidateHeight);
      width = candidateWidth;
      height = candidateHeight;
      sawSof = true;
    }
    if (marker === 0xda) {
      if (!sawSof) throw new Error('SOS sin SOF.');
      if (segmentLength < 6) throw new Error('Cabecera SOS inválida.');
      const components = buffer[pointer + 2]!;
      if (components < 1 || components > 4) throw new Error('Componentes SOS inválidos.');
      if (segmentLength < 6 + components * 2) throw new Error('SOS truncado.');
      sawSos = true;
      position = pointer + segmentLength;
      let foundMarker = false;
      while (position < buffer.length) {
        if (buffer[position] !== 0xff) {
          position += 1;
          continue;
        }
        let next = position + 1;
        while (next < buffer.length && buffer[next] === 0xff) next += 1;
        if (next >= buffer.length) throw new Error('JPEG truncado en entropía.');
        const nextMarker = buffer[next]!;
        if (nextMarker === 0x00 || (nextMarker >= 0xd0 && nextMarker <= 0xd7)) {
          position = next + 1;
          continue;
        }
        foundMarker = true;
        break;
      }
      if (!foundMarker) throw new Error('JPEG sin marca de fin.');
      continue;
    }
    position = pointer + segmentLength;
  }

  if (!sawSof || !sawSos || !sawEoi) {
    throw new Error('JPEG incompleto.');
  }
  return { width, height };
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer, start: number, end: number): number {
  let crc = 0xffffffff;
  for (let index = start; index < end; index += 1) {
    crc = CRC32_TABLE[(crc ^ buffer[index]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function parsePngStructure(buffer: Buffer): DeliveryPhotoStructure {
  if (buffer.length < 8 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Firma PNG inválida.');
  }
  let position = 8;
  let width = 0;
  let height = 0;
  let sawIhdr = false;
  let sawIdat = false;
  let sawIend = false;
  let guard = 0;

  while (position < buffer.length) {
    guard += 1;
    if (guard > 100_000) throw new Error('PNG con demasiados chunks.');
    if (position + 12 > buffer.length) throw new Error('Chunk PNG truncado.');
    const length = buffer.readUInt32BE(position);
    if (length > buffer.length - position - 12) {
      throw new Error('Longitud de chunk PNG inválida.');
    }
    const typeStart = position + 4;
    const type = buffer.subarray(typeStart, typeStart + 4).toString('latin1');
    if (!/^[A-Za-z]{4}$/.test(type)) throw new Error('Tipo de chunk PNG inválido.');
    const dataStart = position + 8;
    const dataEnd = dataStart + length;
    const expectedCrc = buffer.readUInt32BE(dataEnd);
    if (crc32(buffer, typeStart, dataEnd) !== expectedCrc) {
      throw new Error('CRC PNG inválido.');
    }
    if (position === 8) {
      if (type !== 'IHDR' || length !== 13) throw new Error('PNG sin IHDR válido.');
      width = buffer.readUInt32BE(dataStart);
      height = buffer.readUInt32BE(dataStart + 4);
      checkDimensions(width, height);
      sawIhdr = true;
    } else if (type === 'IHDR') {
      throw new Error('IHDR PNG duplicado.');
    } else if (type === 'IDAT') {
      sawIdat = true;
    } else if (type === 'IEND') {
      if (length !== 0) throw new Error('IEND PNG inválido.');
      sawIend = true;
      position = dataEnd + 4;
      break;
    }
    position = dataEnd + 4;
  }

  if (!sawIhdr || !sawIdat || !sawIend) throw new Error('PNG incompleto.');
  if (position !== buffer.length) throw new Error('Contenido después de IEND.');
  return { width, height };
}

function parseWebpStructure(buffer: Buffer): DeliveryPhotoStructure {
  if (
    buffer.length < 12 ||
    buffer.subarray(0, 4).toString('latin1') !== 'RIFF' ||
    buffer.subarray(8, 12).toString('latin1') !== 'WEBP'
  ) {
    throw new Error('Firma WebP inválida.');
  }
  const riffSize = buffer.readUInt32LE(4);
  if (riffSize + 8 !== buffer.length) {
    throw new Error('Tamaño RIFF WebP inexacto.');
  }
  let position = 12;
  let dimensions: DeliveryPhotoStructure | null = null;
  let sawChunk = false;
  let guard = 0;
  const assignDimensions = (width: number, height: number) => {
    checkDimensions(width, height);
    if (dimensions && (dimensions.width !== width || dimensions.height !== height)) {
      throw new Error('Dimensiones WebP inconsistentes.');
    }
    dimensions = { width, height };
  };

  while (position < buffer.length) {
    guard += 1;
    if (guard > 100_000) throw new Error('WebP con demasiados chunks.');
    if (position + 8 > buffer.length) throw new Error('Chunk WebP truncado.');
    const fourcc = buffer.subarray(position, position + 4).toString('latin1');
    const size = buffer.readUInt32LE(position + 4);
    const dataStart = position + 8;
    const dataEnd = dataStart + size;
    const paddedEnd = dataEnd + (size & 1);
    if (dataEnd > buffer.length || paddedEnd > buffer.length) {
      throw new Error('Longitud de chunk WebP inválida.');
    }
    sawChunk = true;

    if (fourcc === 'VP8 ') {
      if (size < 10) throw new Error('VP8 truncado.');
      if (
        buffer[dataStart + 3] !== 0x9d ||
        buffer[dataStart + 4] !== 0x01 ||
        buffer[dataStart + 5] !== 0x2a
      ) {
        throw new Error('VP8 sin código de inicio válido.');
      }
      const width = buffer.readUInt16LE(dataStart + 6) & 0x3fff;
      const height = buffer.readUInt16LE(dataStart + 8) & 0x3fff;
      assignDimensions(width, height);
    } else if (fourcc === 'VP8L') {
      if (size < 5) throw new Error('VP8L truncado.');
      if (buffer[dataStart] !== 0x2f) throw new Error('VP8L sin firma válida.');
      const bits = buffer.readUInt32LE(dataStart + 1);
      const version = (bits >>> 29) & 0x7;
      if (version !== 0) throw new Error('Versión VP8L inválida.');
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >>> 14) & 0x3fff) + 1;
      assignDimensions(width, height);
    } else if (fourcc === 'VP8X') {
      if (size < 10) throw new Error('VP8X truncado.');
      const width =
        1 +
        (buffer[dataStart + 4]! |
          (buffer[dataStart + 5]! << 8) |
          (buffer[dataStart + 6]! << 16));
      const height =
        1 +
        (buffer[dataStart + 7]! |
          (buffer[dataStart + 8]! << 8) |
          (buffer[dataStart + 9]! << 16));
      assignDimensions(width, height);
    }
    position = paddedEnd;
  }

  if (!sawChunk || !dimensions) throw new Error('WebP sin dimensiones.');
  return dimensions;
}

export function inspectDeliveryPhotoStructure(
  mediaType: DeliveryPhotoMediaType,
  content: Buffer,
): DeliveryPhotoStructure {
  if (mediaType === 'image/jpeg') return parseJpegStructure(content);
  if (mediaType === 'image/png') return parsePngStructure(content);
  return parseWebpStructure(content);
}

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
  if (content.length === 0) {
    throw deliveryPhotoInvalidError();
  }
  try {
    inspectDeliveryPhotoStructure(mediaType, content);
  } catch (error) {
    const message = error instanceof Error ? error.message : undefined;
    throw deliveryPhotoInvalidError(message || undefined);
  }
}

export function deliveryPhotoSha256Hex(content: Buffer): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toIsoNullable(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return toIso(value);
}

interface DeliveryPhotoRow {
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
}

function mapPhotoMeta(
  row: DeliveryPhotoRow,
  fallbackFullName?: string,
): DeliveryPhotoMeta {
  return {
    id: row.id,
    mediaType: row.media_type,
    byteSize: Number(row.byte_size),
    sha256Hex: Buffer.from(row.sha256).toString('hex'),
    status: row.status,
    expiresAt: toIso(row.expires_at),
    referencedAt: toIsoNullable(row.referenced_at),
    uploadedBy: {
      id: row.uploaded_by,
      fullName: row.full_name ?? fallbackFullName ?? '',
    },
    uploadedAt: toIso(row.uploaded_at),
    imageUrl: `/api/v1/deliveries/photos/${row.id}/content`,
  };
}

export async function purgeExpiredDeliveryPhotos(
  db: Pick<Pool, 'query'>,
  limit = COUNTER_PHOTO_PURGE_BATCH_LIMIT,
): Promise<number> {
  const result = await db.query<{ purged: number | string }>(
    `SELECT delivery_document_photos_purge_expired($1) AS purged`,
    [limit],
  );
  return Number(result.rows[0]?.purged ?? 0);
}

const PHOTO_SELECT = `
  SELECT ph.id, ph.media_type, ph.byte_size, ph.sha256, ph.status,
         ph.expires_at, ph.referenced_at, ph.uploaded_by,
         u.full_name, ph.uploaded_at
    FROM delivery_document_photos ph
    JOIN users u ON u.id = ph.uploaded_by
`;

export async function storeDeliveryPhoto(
  pool: Pool,
  input: {
    actor: { id: string; fullName: string };
    mediaType: string;
    content: Buffer;
    now?: Date;
  },
): Promise<CounterPhotoUploadResponse> {
  validateDeliveryPhoto(input.mediaType, input.content);
  const digest = crypto.createHash('sha256').update(input.content).digest();
  const digestHex = digest.toString('hex');
  const uploadedAt = input.now ?? new Date();

  return withTransaction(pool, async (client) => {
    await purgeExpiredDeliveryPhotos(client, COUNTER_PHOTO_PURGE_BATCH_LIMIT);
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
      `delivery_photo_sha:${digestHex}`,
    ]);

    const handleExisting = (rows: DeliveryPhotoRow[]): CounterPhotoUploadResponse | null => {
      const referenced = rows.find((row) => row.status === 'referenciada');
      if (referenced) {
        const message = 'La fotografía ya fue usada en otra captura.';
        throw new AppError(
          409,
          ERROR_CODES.DELIVERY_PHOTO_ALREADY_USED,
          message,
          { photo: [message] },
          { existingPhotoId: referenced.id },
        );
      }
      const pending = rows.find((row) => row.status === 'pendiente');
      if (pending) {
        return { ...mapPhotoMeta(pending), reused: true };
      }
      return null;
    };

    const active = await client.query<DeliveryPhotoRow>(
      `${PHOTO_SELECT}
        WHERE ph.sha256 = $1
          AND ph.status IN ('pendiente', 'referenciada')
        ORDER BY CASE ph.status WHEN 'referenciada' THEN 0 ELSE 1 END,
                 ph.uploaded_at ASC, ph.id ASC
        FOR UPDATE`,
      [digest],
    );
    const existing = handleExisting(active.rows);
    if (existing) return existing;

    const inserted = await client.query<DeliveryPhotoRow>(
      `INSERT INTO delivery_document_photos (
         media_type, byte_size, sha256, content, uploaded_by, uploaded_at, status
       ) VALUES ($1, $2, $3, $4, $5, $6, 'pendiente')
       ON CONFLICT (sha256) WHERE status = 'pendiente' DO NOTHING
       RETURNING id, media_type, byte_size, sha256, status, expires_at,
                 referenced_at, uploaded_by, NULL::text AS full_name, uploaded_at`,
      [
        input.mediaType,
        input.content.length,
        digest,
        input.content,
        input.actor.id,
        uploadedAt,
      ],
    );
    const insertedRow = inserted.rows[0];
    if (insertedRow) {
      return { ...mapPhotoMeta(insertedRow, input.actor.fullName), reused: false };
    }

    const raced = await client.query<DeliveryPhotoRow>(
      `${PHOTO_SELECT}
        WHERE ph.sha256 = $1
          AND ph.status IN ('pendiente', 'referenciada')
        ORDER BY CASE ph.status WHEN 'referenciada' THEN 0 ELSE 1 END,
                 ph.uploaded_at ASC, ph.id ASC
        FOR UPDATE`,
      [digest],
    );
    const racedExisting = handleExisting(raced.rows);
    if (racedExisting) return racedExisting;
    throw deliveryPhotoInvalidError('No se pudo registrar la fotografía.');
  });
}

export async function loadDeliveryPhotoBinary(
  pool: Pool,
  photoId: string,
): Promise<{ mediaType: DeliveryPhotoMediaType; content: Buffer; byteSize: number }> {
  const result = await pool.query<{
    media_type: DeliveryPhotoMediaType;
    content: Buffer | null;
    byte_size: number | string;
    status: DeliveryPhotoStatus;
  }>(
    `SELECT media_type, content, byte_size, status
       FROM delivery_document_photos
      WHERE id = $1`,
    [photoId],
  );
  const row = result.rows[0];
  if (!row || row.status === 'expirada' || row.content === null) {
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
