import type { Pool } from 'pg';
import {
  AppError,
  ERROR_CODES,
  devicePhotoKindsForModel,
  isDevicePhotoKindForModel,
  type AuthUser,
  type DeviceModel,
  type DevicePhotoKind,
  type DevicePhotoMeta,
  type DevicePhotoMediaType,
} from '@geokontrol/core';
import { withTransaction } from '../db.js';
import { devicePhotoDigest, validateDevicePhoto } from './photo.js';
import { isoRequired } from './shared.js';

function photoMetaUrl(deviceId: string, kind: DevicePhotoKind): string {
  return `/api/v1/devices/${deviceId}/photos/${kind}`;
}

function photoKindNotForModelError(kind: DevicePhotoKind, model: DeviceModel): AppError {
  const allowed = devicePhotoKindsForModel(model).join(' + ');
  return new AppError(
    409,
    ERROR_CODES.DEVICE_PHOTO_KIND_NOT_FOR_MODEL,
    `El tipo de foto ${kind} no corresponde al modelo ${model}; usa ${allowed}.`,
  );
}

interface PhotoRow {
  device_id: string;
  installation_id: string;
  kind: string;
  media_type: string;
  byte_size: number;
  sha256: Buffer;
  uploaded_by: string;
  uploaded_at: Date;
  locked_at: Date | null;
}

function mapMeta(row: PhotoRow, uploadedByName: string): DevicePhotoMeta {
  const kind = row.kind as DevicePhotoKind;
  return {
    deviceId: row.device_id,
    installationId: row.installation_id,
    kind,
    mediaType: row.media_type,
    byteSize: row.byte_size,
    sha256Hex: Buffer.from(row.sha256).toString('hex'),
    uploadedById: row.uploaded_by,
    uploadedByName,
    uploadedAt: isoRequired(row.uploaded_at),
    lockedAt: row.locked_at ? isoRequired(row.locked_at) : null,
    url: photoMetaUrl(row.device_id, kind),
  };
}

export async function storeDevicePhoto(
  pool: Pool,
  input: {
    actor: AuthUser;
    deviceId: string;
    kind: DevicePhotoKind;
    mediaType: DevicePhotoMediaType;
    content: Buffer;
  },
): Promise<DevicePhotoMeta> {
  const { actor, deviceId, kind, mediaType, content } = input;
  validateDevicePhoto(mediaType, content);
  const now = new Date();
  const digest = devicePhotoDigest(content);

  return withTransaction(pool, async (client) => {
    const deviceRes = await client.query<{
      id: string;
      model: string;
      is_active: boolean;
      unit_id: string | null;
    }>(
      `SELECT id, model, is_active, unit_id FROM devices WHERE id = $1 FOR UPDATE`,
      [deviceId],
    );
    const device = deviceRes.rows[0];
    if (!device) {
      throw new AppError(404, ERROR_CODES.DEVICE_NOT_FOUND, 'Localizador no encontrado.');
    }
    if (!device.is_active) {
      throw new AppError(409, ERROR_CODES.DEVICE_INACTIVE, 'El localizador está inactivo.');
    }
    if (!isDevicePhotoKindForModel(kind, device.model as DeviceModel)) {
      throw photoKindNotForModelError(kind, device.model as DeviceModel);
    }
    if (device.unit_id === null) {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_NOT_LINKED,
        'Vincula el localizador a una unidad activa para guardar evidencia.',
      );
    }
    const linkRes = await client.query<{ unit_id: string }>(
      `SELECT l.unit_id
         FROM device_links l
         JOIN units u ON u.id = l.unit_id
        WHERE l.device_id = $1
          AND l.unlinked_at IS NULL
          AND l.unit_id = $2
          AND u.is_active
        LIMIT 1`,
      [device.id, device.unit_id],
    );
    if (!linkRes.rows[0]) {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_NOT_LINKED,
        'Vincula el localizador a una unidad activa para guardar evidencia.',
      );
    }

    const installationRes = await client.query<{
      id: string;
      unit_id: string;
      signed_at: Date | null;
    }>(
      `SELECT id, unit_id, signed_at
         FROM device_installations
        WHERE device_id = $1
        FOR UPDATE`,
      [device.id],
    );
    let installation: { id: string; unit_id: string; signed_at: Date | null } | undefined =
      installationRes.rows[0];
    if (installation && installation.signed_at !== null) {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_PHOTO_LOCKED,
        'La foto está bloqueada porque la instalación ya está firmada.',
      );
    }
    if (installation && installation.unit_id !== device.unit_id) {
      await client.query(
        `DELETE FROM device_installation_photos
          WHERE installation_id = $1 AND locked_at IS NULL`,
        [installation.id],
      );
      await client.query(`DELETE FROM device_installations WHERE id = $1`, [installation.id]);
      installation = undefined;
    }
    if (!installation) {
      const inserted = await client.query<{ id: string; unit_id: string }>(
        `INSERT INTO device_installations (
           device_id, unit_id, started_at, started_by, updated_at
         ) VALUES ($1, $2, $3, $4, $3)
         RETURNING id, unit_id`,
        [device.id, device.unit_id, now, actor.id],
      );
      installation = { ...inserted.rows[0]!, signed_at: null };
    }

    const existingPhoto = await client.query<{ locked_at: Date | null }>(
      `SELECT locked_at
         FROM device_installation_photos
        WHERE device_id = $1 AND kind = $2
        FOR UPDATE`,
      [device.id, kind],
    );
    if (existingPhoto.rows[0]?.locked_at) {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_PHOTO_LOCKED,
        'La foto está bloqueada porque la instalación ya está firmada.',
      );
    }

    const saved = await client.query<PhotoRow>(
      `INSERT INTO device_installation_photos (
         device_id, unit_id, installation_id, kind, media_type, byte_size,
         sha256, content, uploaded_by, uploaded_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (device_id, kind) DO UPDATE SET
         unit_id = EXCLUDED.unit_id,
         installation_id = EXCLUDED.installation_id,
         media_type = EXCLUDED.media_type,
         byte_size = EXCLUDED.byte_size,
         sha256 = EXCLUDED.sha256,
         content = EXCLUDED.content,
         uploaded_by = EXCLUDED.uploaded_by,
         uploaded_at = EXCLUDED.uploaded_at
       RETURNING device_id, installation_id, kind, media_type, byte_size,
                 sha256, uploaded_by, uploaded_at, locked_at`,
      [
        device.id,
        installation.unit_id,
        installation.id,
        kind,
        mediaType,
        content.length,
        digest,
        content,
        actor.id,
        now,
      ],
    );
    return mapMeta(saved.rows[0]!, actor.fullName);
  });
}

export async function loadDevicePhotoBinary(
  pool: Pool,
  deviceId: string,
  kind: DevicePhotoKind,
): Promise<{ mediaType: string; content: Buffer; byteSize: number }> {
  const res = await pool.query<{
    device_exists: string | null;
    device_model: string | null;
    media_type: string | null;
    content: Buffer | null;
    byte_size: number | null;
  }>(
    `SELECT d.id AS device_exists,
            d.model AS device_model,
            p.media_type,
            p.content,
            p.byte_size
       FROM devices d
       LEFT JOIN device_installation_photos p
         ON p.device_id = d.id AND p.kind = $2
      WHERE d.id = $1`,
    [deviceId, kind],
  );
  const row = res.rows[0];
  if (!row || row.device_exists === null) {
    throw new AppError(404, ERROR_CODES.DEVICE_NOT_FOUND, 'Localizador no encontrado.');
  }
  if (!isDevicePhotoKindForModel(kind, row.device_model as DeviceModel)) {
    throw photoKindNotForModelError(kind, row.device_model as DeviceModel);
  }
  if (!row.media_type || !row.content || row.byte_size === null) {
    throw new AppError(404, ERROR_CODES.DEVICE_PHOTO_NOT_FOUND, 'Sin fotografía registrada.');
  }
  return {
    mediaType: row.media_type,
    content: row.content,
    byteSize: row.byte_size,
  };
}
