import {
  AppError,
  ERROR_CODES,
  normalizePairingCode,
  type DeliveredDiscardInstruction,
  type MobileSelf,
  type RedeemPairingRequest,
  type RedeemPairingResponse,
} from '@geokontrol/core';
import type { Pool } from 'pg';
import { withTransaction } from '../db.js';
import { generateMobileCredential, hashPairingCode } from './crypto.js';
import { buildRouteSheet, loadMobileTripRef } from './sheet.js';
import type { MobileAppHeaders } from './version.js';

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export async function redeemPairingCode(
  pool: Pool,
  input: {
    body: RedeemPairingRequest;
    app: MobileAppHeaders;
    now: Date;
  },
): Promise<RedeemPairingResponse> {
  const canonical = normalizePairingCode(input.body.code);
  if (!canonical) {
    throw new AppError(
      400,
      ERROR_CODES.PAIRING_CODE_INVALID,
      'Código inválido, usado o expirado. Pide al supervisor un código nuevo.',
    );
  }
  const codeHash = hashPairingCode(canonical);

  try {
    return await withTransaction(pool, async (client) => {
      const lookupRes = await client.query<{
        id: string;
        mobile_device_id: string;
      }>(
        `SELECT id, mobile_device_id
           FROM mobile_pairing_codes
          WHERE code_hash = $1`,
        [codeHash],
      );
      const lookup = lookupRes.rows[0];
      if (!lookup) {
        throw new AppError(
          400,
          ERROR_CODES.PAIRING_CODE_INVALID,
          'Código inválido, usado o expirado. Pide al supervisor un código nuevo.',
        );
      }
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `mobile-device:${lookup.mobile_device_id}`,
      ]);
      const codeRes = await client.query<{
        id: string;
        mobile_device_id: string;
        trip_id: string;
        consumed_at: Date | null;
        invalidated_at: Date | null;
        expires_at: Date;
        device_status: string;
        device_alias: string;
      }>(
        `SELECT c.id, c.mobile_device_id, c.trip_id, c.consumed_at, c.invalidated_at,
                c.expires_at, d.status AS device_status, d.alias AS device_alias
           FROM mobile_pairing_codes c
           JOIN mobile_devices d ON d.id = c.mobile_device_id
          WHERE c.id = $1 AND c.mobile_device_id = $2
          FOR UPDATE OF c, d`,
        [lookup.id, lookup.mobile_device_id],
      );
      const codeRow = codeRes.rows[0];
      if (
        !codeRow ||
        codeRow.consumed_at !== null ||
        codeRow.invalidated_at !== null ||
        new Date(codeRow.expires_at).getTime() <= input.now.getTime() ||
        codeRow.device_status === 'revocado'
      ) {
        throw new AppError(
          400,
          ERROR_CODES.PAIRING_CODE_INVALID,
          'Código inválido, usado o expirado. Pide al supervisor un código nuevo.',
        );
      }

      const tripRes = await client.query<{
        id: string;
        trip_number: number | string;
        status: string;
      }>(
        `SELECT id, trip_number, status FROM trips WHERE id = $1 FOR SHARE`,
        [codeRow.trip_id],
      );
      const trip = tripRes.rows[0];
      if (!trip || (trip.status !== 'asignado' && trip.status !== 'en_curso')) {
        throw new AppError(
          409,
          ERROR_CODES.PAIRING_TRIP_NOT_ELIGIBLE,
          'El viaje ya no está asignado ni en curso; pide al supervisor un código nuevo.',
        );
      }

      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `mobile-trip:${trip.id}`,
      ]);
      const conflictRes = await client.query(
        `SELECT 1
           FROM mobile_devices d
          WHERE d.id <> $2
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
                     AND c.id <> $4
                )
              )
            )
          LIMIT 1`,
        [trip.id, codeRow.mobile_device_id, input.now, codeRow.id],
      );
      if ((conflictRes.rowCount ?? 0) > 0) {
        const message =
          'El viaje ya tiene otro teléfono activo o un código pendiente de canje. Revoca ese teléfono o publica otro viaje.';
        throw new AppError(409, ERROR_CODES.MOBILE_TRIP_ALREADY_PAIRED, message, {
          tripId: [message],
        });
      }

      const deviceId = codeRow.mobile_device_id;
      await client.query(
        `UPDATE mobile_device_credentials
            SET revoked_at = $2,
                revoked_by = NULL,
                revoke_reason = 'revinculacion'
          WHERE mobile_device_id = $1
            AND revoked_at IS NULL`,
        [deviceId, input.now],
      );

      const { token, tokenHash } = generateMobileCredential();
      const credRes = await client.query<{ id: string; issued_at: Date | string }>(
        `INSERT INTO mobile_device_credentials (
           mobile_device_id, token_hash, client_id, issued_at
         ) VALUES ($1, $2, $3, $4)
         RETURNING id, issued_at`,
        [deviceId, tokenHash, input.body.clientId.toLowerCase(), input.now],
      );
      const credential = credRes.rows[0]!;

      await client.query(
        `UPDATE mobile_pairing_codes
            SET consumed_at = $2,
                consumed_by_credential_id = $3
          WHERE id = $1`,
        [codeRow.id, input.now, credential.id],
      );

      let updated;
      try {
        updated = await client.query<{ alias: string }>(
          `UPDATE mobile_devices
              SET status = 'vinculado',
                  published_trip_id = $2,
                  published_at = $3,
                  app_version = $4,
                  app_build = $5,
                  device_model = COALESCE($6, device_model),
                  os_version = COALESCE($7, os_version),
                  last_contact_at = $3,
                  updated_at = $3
            WHERE id = $1
            RETURNING alias`,
          [
            deviceId,
            trip.id,
            input.now,
            input.app.appVersion,
            input.app.appBuild,
            input.body.deviceModel?.trim() || null,
            input.body.osVersion?.trim() || null,
          ],
        );
      } catch (err) {
        const pgErr = err as { code?: string; constraint?: string };
        if (
          pgErr.code === '23505' &&
          pgErr.constraint === 'mobile_devices_active_trip_uidx'
        ) {
          const message =
            'El viaje ya tiene otro teléfono activo o un código pendiente de canje. Revoca ese teléfono o publica otro viaje.';
          throw new AppError(409, ERROR_CODES.MOBILE_TRIP_ALREADY_PAIRED, message, {
            tripId: [message],
          });
        }
        throw err;
      }

      await client.query(
        `INSERT INTO mobile_publications (
           mobile_device_id, trip_id, first_published_at, last_published_at, last_credential_id
         ) VALUES ($1, $2, $3, $3, $4)
         ON CONFLICT (mobile_device_id, trip_id)
         DO UPDATE SET last_published_at = EXCLUDED.last_published_at,
                       last_credential_id = EXCLUDED.last_credential_id`,
        [deviceId, trip.id, input.now, credential.id],
      );

      const deliveredRes = await client.query<{
        id: string;
        quantity: number;
        requested_at: Date | string;
      }>(
        `WITH pending AS (
           SELECT id
             FROM mobile_discard_instructions
            WHERE mobile_device_id = $1
              AND delivered_at IS NULL
            ORDER BY requested_at ASC, id ASC
            FOR UPDATE
         )
         UPDATE mobile_discard_instructions d
            SET delivered_at = $2,
                delivered_credential_id = $3
           FROM pending
          WHERE d.id = pending.id
         RETURNING d.id, d.quantity, d.requested_at`,
        [deviceId, input.now, credential.id],
      );
      const discardInstructions: DeliveredDiscardInstruction[] = deliveredRes.rows
        .map((row) => ({
          id: row.id,
          quantity: Number(row.quantity),
          requestedAt: toIso(row.requested_at),
        }))
        .sort(
          (a, b) =>
            new Date(a.requestedAt).getTime() - new Date(b.requestedAt).getTime() ||
            a.id.localeCompare(b.id),
        );

      const { routeSheet, sheetRevision } = await buildRouteSheet(client, trip.id);
      const publishedTrip = await loadMobileTripRef(client, trip.id);
      const device: MobileSelf = {
        deviceId,
        alias: updated.rows[0]?.alias ?? codeRow.device_alias,
        status: 'vinculado',
        publishedTrip,
        appVersion: input.app.appVersion,
        appBuild: input.app.appBuild,
      };

      return {
        credential: token,
        device,
        routeSheet,
        sheetRevision,
        serverTime: input.now.toISOString(),
        discardInstructions,
      };
    });
  } catch (err) {
    const pgErr = err as { code?: string; constraint?: string };
    if (pgErr.code === '23505' && pgErr.constraint === 'mobile_devices_active_trip_uidx') {
      const message =
        'El viaje ya tiene otro teléfono activo o un código pendiente de canje. Revoca ese teléfono o publica otro viaje.';
      throw new AppError(409, ERROR_CODES.MOBILE_TRIP_ALREADY_PAIRED, message, {
        tripId: [message],
      });
    }
    throw err;
  }
}
