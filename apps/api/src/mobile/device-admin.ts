import {
  AppError,
  defaultMobileAlias,
  ERROR_CODES,
  type CreateMobileDeviceRequest,
  type MobileDeviceDetail,
  type PairingCodeIssued,
} from '@geokontrol/core';
import type { Pool } from 'pg';
import { withTransaction } from '../db.js';
import { loadDeviceDetail } from './device-read.js';
import {
  assertTripEligible,
  assertTripNotOccupied,
  insertPairingCode,
} from './device-pairing.js';
import type { MobileVersionGate } from './version.js';

export async function createMobileDevice(
  pool: Pool,
  input: {
    body: CreateMobileDeviceRequest;
    actorId: string;
    gate: MobileVersionGate;
    now: Date;
  },
): Promise<{ device: MobileDeviceDetail; pairingCode: PairingCodeIssued }> {
  return withTransaction(pool, async (client) => {
    const trip = await assertTripEligible(client, input.body.tripId);
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `mobile-trip:${trip.id}`,
    ]);
    await assertTripNotOccupied(client, trip.id, null, input.now);

    let alias = input.body.alias?.trim();
    if (!alias) {
      const countRes = await client.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM mobile_devices`,
      );
      alias = defaultMobileAlias(Number(countRes.rows[0]?.count ?? 0) + 1);
    }

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO mobile_devices (alias, status, created_by, created_at, updated_by, updated_at)
       VALUES ($1, 'pendiente_canje', $2, $3, $2, $3)
       RETURNING id`,
      [alias, input.actorId, input.now],
    );
    const deviceId = inserted.rows[0]!.id;
    const pairingCode = await insertPairingCode(client, {
      deviceId,
      tripId: trip.id,
      tripNumber: trip.tripNumber,
      actorId: input.actorId,
      now: input.now,
    });
    const device = await loadDeviceDetail(client, deviceId, input.gate, input.now);
    return { device, pairingCode };
  });
}

export async function updateMobileDeviceAlias(
  pool: Pool,
  input: {
    deviceId: string;
    alias: string;
    actorId: string;
    gate: MobileVersionGate;
    now: Date;
  },
): Promise<MobileDeviceDetail> {
  return withTransaction(pool, async (client) => {
    const updated = await client.query(
      `UPDATE mobile_devices
          SET alias = $2, updated_by = $3, updated_at = $4
        WHERE id = $1`,
      [input.deviceId, input.alias.trim(), input.actorId, input.now],
    );
    if (updated.rowCount === 0) {
      throw new AppError(404, ERROR_CODES.MOBILE_DEVICE_NOT_FOUND, 'Teléfono no encontrado.');
    }
    return loadDeviceDetail(client, input.deviceId, input.gate, input.now);
  });
}
