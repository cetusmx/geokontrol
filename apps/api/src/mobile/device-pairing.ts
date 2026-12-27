import {
  AppError,
  ERROR_CODES,
  pairingUriForCode,
  type CreatePairingCodeRequest,
  type MobileDeviceDetail,
  type MobileDeviceStatus,
  type PairingCodeIssued,
} from '@geokontrol/core';
import type { Pool, PoolClient } from 'pg';
import { withTransaction } from '../db.js';
import { generatePairingCode, pairingCodeExpiry } from './crypto.js';
import { loadDeviceDetail } from './device-read.js';
import type { MobileVersionGate } from './version.js';

export async function assertTripEligible(db: PoolClient, tripId: string): Promise<{
  id: string;
  tripNumber: number;
  status: string;
}> {
  const result = await db.query<{ id: string; trip_number: number | string; status: string }>(
    `SELECT id, trip_number, status FROM trips WHERE id = $1 FOR SHARE`,
    [tripId],
  );
  const row = result.rows[0];
  if (!row) {
    throw new AppError(404, ERROR_CODES.TRIP_NOT_FOUND, 'Viaje no encontrado.');
  }
  if (row.status !== 'asignado' && row.status !== 'en_curso') {
    throw new AppError(
      409,
      ERROR_CODES.PAIRING_TRIP_NOT_ELIGIBLE,
      'El viaje debe estar asignado o en curso para publicar un teléfono.',
      { tripId: ['El viaje no admite emparejamiento en su estado actual.'] },
    );
  }
  return { id: row.id, tripNumber: Number(row.trip_number), status: row.status };
}

export async function assertTripNotOccupied(
  db: PoolClient,
  tripId: string,
  excludeDeviceId: string | null,
  now: Date,
): Promise<void> {
  const result = await db.query(
    `SELECT 1
       FROM mobile_devices d
      WHERE ($2::uuid IS NULL OR d.id <> $2::uuid)
        AND (
          (d.status = 'vinculado' AND d.published_trip_id = $1)
          OR (
            d.status <> 'revocado'
            AND EXISTS (
              SELECT 1
                FROM mobile_pairing_codes c
               WHERE c.mobile_device_id = d.id
                 AND c.trip_id = $1
                 AND c.consumed_at IS NULL
                 AND c.invalidated_at IS NULL
                 AND c.expires_at > $3
            )
          )
        )
      LIMIT 1`,
    [tripId, excludeDeviceId, now],
  );
  if ((result.rowCount ?? 0) > 0) {
    const message =
      'El viaje ya tiene otro teléfono activo o un código pendiente de canje. Revoca ese teléfono o publica otro viaje.';
    throw new AppError(409, ERROR_CODES.MOBILE_TRIP_ALREADY_PAIRED, message, {
      tripId: [message],
    });
  }
}

export async function insertPairingCode(
  client: PoolClient,
  input: {
    deviceId: string;
    tripId: string;
    tripNumber: number;
    actorId: string;
    now: Date;
  },
): Promise<PairingCodeIssued> {
  await client.query(
    `UPDATE mobile_pairing_codes
        SET invalidated_at = $2,
            invalidated_by = $3,
            invalidation_reason = 'reemitido'
      WHERE mobile_device_id = $1
        AND consumed_at IS NULL
        AND invalidated_at IS NULL`,
    [input.deviceId, input.now, input.actorId],
  );

  const expiresAt = pairingCodeExpiry(input.now);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { code, codeHash } = generatePairingCode();
    try {
      await client.query(
        `INSERT INTO mobile_pairing_codes (
           mobile_device_id, trip_id, code_hash, created_by, created_at, expires_at
         ) VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          input.deviceId,
          input.tripId,
          codeHash,
          input.actorId,
          input.now,
          expiresAt,
        ],
      );
      return {
        code,
        pairingUri: pairingUriForCode(code),
        expiresAt: expiresAt.toISOString(),
        tripId: input.tripId,
        tripNumber: input.tripNumber,
      };
    } catch (err) {
      const pgErr = err as { code?: string; constraint?: string };
      if (pgErr.code === '23505' && pgErr.constraint === 'mobile_pairing_codes_code_hash_key') {
        continue;
      }
      throw err;
    }
  }
  throw new AppError(500, ERROR_CODES.INTERNAL_ERROR, 'No se pudo generar el código de emparejamiento.');
}

export async function reissuePairingCode(
  pool: Pool,
  input: {
    deviceId: string;
    body: CreatePairingCodeRequest;
    actorId: string;
    gate: MobileVersionGate;
    now: Date;
  },
): Promise<{ device: MobileDeviceDetail; pairingCode: PairingCodeIssued }> {
  return withTransaction(pool, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `mobile-device:${input.deviceId}`,
    ]);
    const locked = await client.query<{
      id: string;
      status: MobileDeviceStatus;
      published_trip_id: string | null;
    }>(
      `SELECT id, status, published_trip_id FROM mobile_devices WHERE id = $1 FOR UPDATE`,
      [input.deviceId],
    );
    const device = locked.rows[0];
    if (!device) {
      throw new AppError(404, ERROR_CODES.MOBILE_DEVICE_NOT_FOUND, 'Teléfono no encontrado.');
    }
    const tripId = input.body.tripId ?? device.published_trip_id ?? null;
    if (!tripId) {
      throw new AppError(
        409,
        ERROR_CODES.PAIRING_TRIP_REQUIRED,
        'Selecciona el viaje publicado para generar el código.',
      );
    }
    const trip = await assertTripEligible(client, tripId);
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `mobile-trip:${trip.id}`,
    ]);
    await assertTripNotOccupied(client, trip.id, device.id, input.now);

    if (device.status === 'revocado') {
      await client.query(
        `UPDATE mobile_devices
            SET status = 'pendiente_canje', updated_by = $2, updated_at = $3
          WHERE id = $1`,
        [device.id, input.actorId, input.now],
      );
    }

    const pairingCode = await insertPairingCode(client, {
      deviceId: device.id,
      tripId: trip.id,
      tripNumber: trip.tripNumber,
      actorId: input.actorId,
      now: input.now,
    });
    const detail = await loadDeviceDetail(client, device.id, input.gate, input.now);
    return { device: detail, pairingCode };
  });
}
