import crypto from 'node:crypto';
import type { Pool } from 'pg';
import {
  FUEL_PHOTO_MAX_BYTES,
  type FuelLoadPhotoMeta,
  type FuelPhotoMediaType,
} from '@geokontrol/core';
import { withTransaction, type DbClient } from '../db.js';
import { validatePhoto } from './photo.js';
import { iso } from './shared.js';
import {
  loadNotFound,
  photoNotFound,
  sha256Of,
  snapshotOf,
  snapshotPhoto,
  type FuelAuthActor,
  type LoadDbRow,
  type PhotoMetaRow,
  type PhotoRecordRow,
  type SnapshotPhoto,
} from './load-shared.js';

export async function loadPhotoMetaByLoad(
  client: DbClient,
  loadId: string,
): Promise<FuelLoadPhotoMeta | null> {
  const res = await client.query<PhotoMetaRow>(
    `SELECT p.fuel_load_id,
            p.media_type,
            p.byte_size,
            p.sha256,
            p.uploaded_by,
            u.full_name AS uploaded_by_name,
            p.uploaded_at
       FROM fuel_load_photos p
       JOIN users u ON u.id = p.uploaded_by
      WHERE p.fuel_load_id = $1`,
    [loadId],
  );
  const row = res.rows[0];
  if (!row) return null;
  return {
    fuelLoadId: row.fuel_load_id,
    mediaType: row.media_type,
    byteSize: row.byte_size,
    sha256Hex: sha256Of(row.sha256),
    uploadedById: row.uploaded_by,
    uploadedByName: row.uploaded_by_name,
    uploadedAt: iso(row.uploaded_at),
  };
}

export async function loadPhotoRecord(
  client: DbClient,
  loadId: string,
): Promise<PhotoRecordRow | null> {
  const res = await client.query<PhotoRecordRow>(
    `SELECT fuel_load_id, media_type, byte_size, sha256, uploaded_by, uploaded_at
       FROM fuel_load_photos
      WHERE fuel_load_id = $1`,
    [loadId],
  );
  return res.rows[0] ?? null;
}

export async function storeFuelPhoto(
  pool: Pool,
  input: {
    loadId: string;
    actor: FuelAuthActor;
    mediaType: FuelPhotoMediaType;
    content: Buffer;
  },
): Promise<FuelLoadPhotoMeta> {
  const { loadId, actor, mediaType, content } = input;
  const uploadedAt = new Date();
  const digest = crypto.createHash('sha256').update(content).digest();

  return withTransaction(pool, async (client) => {
    const loadRes = await client.query<LoadDbRow>(
      `SELECT id, unit_id, occurred_at, captured_at, captured_by, liters, cost_mxn,
              is_full, note, corrected_by, corrected_at, version
         FROM fuel_loads
        WHERE id = $1
        FOR UPDATE`,
      [loadId],
    );
    const current = loadRes.rows[0];
    if (!current) loadNotFound();
    validatePhoto(mediaType, content, FUEL_PHOTO_MAX_BYTES);

    const previousPhoto = await loadPhotoRecord(client, loadId);
    const beforeSnapshot = snapshotOf(current, snapshotPhoto(previousPhoto));

    await client.query(
      `INSERT INTO fuel_load_photos (
         fuel_load_id, media_type, byte_size, sha256, content, uploaded_by, uploaded_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (fuel_load_id) DO UPDATE SET
         media_type = EXCLUDED.media_type,
         byte_size = EXCLUDED.byte_size,
         sha256 = EXCLUDED.sha256,
         content = EXCLUDED.content,
         uploaded_by = EXCLUDED.uploaded_by,
         uploaded_at = EXCLUDED.uploaded_at`,
      [loadId, mediaType, content.length, digest, content, actor.id, uploadedAt],
    );

    const updatedRes = await client.query<LoadDbRow>(
      `UPDATE fuel_loads
          SET version = version + 1
        WHERE id = $1
        RETURNING id, unit_id, occurred_at, captured_at, captured_by,
                  liters, cost_mxn, is_full, note, corrected_by, corrected_at, version`,
      [loadId],
    );
    const updated = updatedRes.rows[0]!;
    const afterPhoto: SnapshotPhoto = {
      mediaType,
      byteSize: content.length,
      sha256Hex: digest.toString('hex'),
    };
    const afterSnapshot = snapshotOf(updated, afterPhoto);

    await client.query(
      `INSERT INTO fuel_load_revisions (
         fuel_load_id, revision, action, actor_id, recorded_at, changed_fields, snapshot
       )
       VALUES ($1, $2, 'foto_adjuntada', $3, $4, $5, $6::jsonb)`,
      [
        loadId,
        updated.version,
        actor.id,
        uploadedAt,
        ['photo'],
        JSON.stringify({ ...afterSnapshot, previous: beforeSnapshot }),
      ],
    );

    return {
      fuelLoadId: loadId,
      mediaType,
      byteSize: content.length,
      sha256Hex: digest.toString('hex'),
      uploadedById: actor.id,
      uploadedByName: actor.fullName,
      uploadedAt: uploadedAt.toISOString(),
    };
  });
}

export async function removeFuelPhoto(
  pool: Pool,
  input: { loadId: string; actor: FuelAuthActor },
): Promise<void> {
  const { loadId, actor } = input;
  const removedAt = new Date();
  await withTransaction(pool, async (client) => {
    const loadRes = await client.query<LoadDbRow>(
      `SELECT id, unit_id, occurred_at, captured_at, captured_by, liters, cost_mxn,
              is_full, note, corrected_by, corrected_at, version
         FROM fuel_loads
        WHERE id = $1
        FOR UPDATE`,
      [loadId],
    );
    const current = loadRes.rows[0];
    if (!current) loadNotFound();

    const photoRes = await client.query<PhotoRecordRow>(
      `SELECT fuel_load_id, media_type, byte_size, sha256, uploaded_by, uploaded_at
         FROM fuel_load_photos
        WHERE fuel_load_id = $1
        FOR UPDATE`,
      [loadId],
    );
    const photo = photoRes.rows[0];
    if (!photo) photoNotFound();
    const beforeSnapshot = snapshotOf(current, snapshotPhoto(photo));

    await client.query(`DELETE FROM fuel_load_photos WHERE fuel_load_id = $1`, [loadId]);

    const updatedRes = await client.query<LoadDbRow>(
      `UPDATE fuel_loads
          SET version = version + 1
        WHERE id = $1
        RETURNING id, unit_id, occurred_at, captured_at, captured_by,
                  liters, cost_mxn, is_full, note, corrected_by, corrected_at, version`,
      [loadId],
    );
    const updated = updatedRes.rows[0]!;
    const afterSnapshot = snapshotOf(updated, null);

    await client.query(
      `INSERT INTO fuel_load_revisions (
         fuel_load_id, revision, action, actor_id, recorded_at, changed_fields, snapshot
       )
       VALUES ($1, $2, 'foto_retirada', $3, $4, $5, $6::jsonb)`,
      [
        loadId,
        updated.version,
        actor.id,
        removedAt,
        ['photo'],
        JSON.stringify({ ...afterSnapshot, previous: beforeSnapshot }),
      ],
    );
  });
}

export async function loadFuelPhotoBinary(
  pool: Pool,
  loadId: string,
): Promise<{ mediaType: FuelPhotoMediaType; content: Buffer; byteSize: number }> {
  const res = await pool.query<{
    load_exists: string | null;
    media_type: FuelPhotoMediaType | null;
    content: Buffer | null;
    byte_size: number | null;
  }>(
    `SELECT fl.id AS load_exists,
            p.media_type,
            p.content,
            p.byte_size
       FROM fuel_loads fl
       LEFT JOIN fuel_load_photos p ON p.fuel_load_id = fl.id
      WHERE fl.id = $1`,
    [loadId],
  );
  const row = res.rows[0];
  if (!row) loadNotFound();
  if (!row.media_type || !row.content || row.byte_size === null) photoNotFound();
  return {
    mediaType: row.media_type,
    content: row.content,
    byteSize: row.byte_size,
  };
}
