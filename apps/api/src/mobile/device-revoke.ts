import {
  AppError,
  ERROR_CODES,
  type MobileDeviceDetail,
  type MobileDeviceStatus,
} from '@geokontrol/core';
import type { Pool } from 'pg';
import { withTransaction } from '../db.js';
import { loadDeviceDetail } from './device-read.js';
import type { MobileVersionGate } from './version.js';

export async function revokeMobileDevice(
  pool: Pool,
  input: {
    deviceId: string;
    actorId: string;
    gate: MobileVersionGate;
    now: Date;
  },
): Promise<MobileDeviceDetail> {
  return withTransaction(pool, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `mobile-device:${input.deviceId}`,
    ]);
    const locked = await client.query<{ id: string; status: MobileDeviceStatus }>(
      `SELECT id, status FROM mobile_devices WHERE id = $1 FOR UPDATE`,
      [input.deviceId],
    );
    const device = locked.rows[0];
    if (!device) {
      throw new AppError(404, ERROR_CODES.MOBILE_DEVICE_NOT_FOUND, 'Teléfono no encontrado.');
    }
    if (device.status !== 'revocado') {
      await client.query(
        `UPDATE mobile_devices
            SET status = 'revocado',
                last_revoked_at = $2,
                last_revoked_by = $3,
                updated_by = $3,
                updated_at = $2
          WHERE id = $1`,
        [device.id, input.now, input.actorId],
      );
      await client.query(
        `UPDATE mobile_device_credentials
            SET revoked_at = $2,
                revoked_by = $3,
                revoke_reason = 'revocacion'
          WHERE mobile_device_id = $1
            AND revoked_at IS NULL`,
        [device.id, input.now, input.actorId],
      );
      await client.query(
        `UPDATE mobile_pairing_codes
            SET invalidated_at = $2,
                invalidated_by = $3,
                invalidation_reason = 'revocado'
          WHERE mobile_device_id = $1
            AND consumed_at IS NULL
            AND invalidated_at IS NULL`,
        [device.id, input.now, input.actorId],
      );
    }
    return loadDeviceDetail(client, device.id, input.gate, input.now);
  });
}
