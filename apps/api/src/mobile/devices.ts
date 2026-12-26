import {
  AppError,
  defaultMobileAlias,
  ERROR_CODES,
  isMobileVersionBelowMinimum,
  pairingUriForCode,
  type CreateMobileDeviceRequest,
  type CreatePairingCodeRequest,
  isPermanentQueueErrorCode,
  type DiscardInstruction,
  type DiscardInstructionRequest,
  type DiscardReplacement,
  type MobileDeviceDetail,
  type MobileDeviceListQuery,
  type MobileDeviceListResponse,
  type MobileDeviceStatus,
  type MobileDeviceSummary,
  type PairingCodeIssued,
  type PairingCodeSummary,
  type QueueItemKind,
  type QueueSnapshotReport,
  type TripStatus,
} from '@geokontrol/core';
import type { Pool, PoolClient } from 'pg';
import { withTransaction, type DbClient } from '../db.js';
import { generatePairingCode, pairingCodeExpiry } from './crypto.js';
import { loadReportedQueueItems } from './discards.js';
import type { MobileVersionGate } from './version.js';

function toIso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function requireIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

interface DeviceRow {
  id: string;
  alias: string;
  status: MobileDeviceStatus;
  published_trip_id: string | null;
  app_version: string | null;
  app_build: number | null;
  device_model: string | null;
  os_version: string | null;
  last_contact_at: Date | string | null;
  last_sync_at: Date | string | null;
  last_queue_count: number | null;
  last_queue_pending: number | null;
  last_queue_error: number | null;
  last_queue_deliveries: number | null;
  last_queue_points: number | null;
  last_queue_close_signals: number | null;
  last_queue_oldest_at: Date | string | null;
  last_queue_reported_at: Date | string | null;
  last_revoked_at: Date | string | null;
  last_revoked_by: string | null;
  last_revoked_by_name: string | null;
  created_at: Date | string;
  updated_at: Date | string;
  credential_issued_at: Date | string | null;
  trip_number: number | string | null;
  operational_date: string | null;
  trip_status: TripStatus | null;
  unit_id: string | null;
  unit_code: string | null;
  unit_plate: string | null;
  code_trip_id: string | null;
  code_expires_at: Date | string | null;
  code_trip_number: number | string | null;
}

const DEVICE_SELECT = `
  SELECT d.id, d.alias, d.status, d.published_trip_id,
         d.app_version, d.app_build, d.device_model, d.os_version,
         d.last_contact_at, d.last_sync_at,
         d.last_queue_count, d.last_queue_pending, d.last_queue_error,
         d.last_queue_deliveries, d.last_queue_points, d.last_queue_close_signals,
         d.last_queue_oldest_at, d.last_queue_reported_at,
         d.last_revoked_at, d.last_revoked_by,
         ru.full_name AS last_revoked_by_name,
         d.created_at, d.updated_at,
         cred.issued_at AS credential_issued_at,
         t.trip_number, t.operational_date::text AS operational_date, t.status AS trip_status,
         u.id AS unit_id, u.code AS unit_code, u.plate AS unit_plate,
         ac.trip_id AS code_trip_id, ac.expires_at AS code_expires_at,
         act.trip_number AS code_trip_number
    FROM mobile_devices d
    LEFT JOIN users ru ON ru.id = d.last_revoked_by
    LEFT JOIN trips t ON t.id = d.published_trip_id
    LEFT JOIN units u ON u.id = t.unit_id
    LEFT JOIN LATERAL (
      SELECT c.issued_at
        FROM mobile_device_credentials c
       WHERE c.mobile_device_id = d.id
       ORDER BY c.issued_at DESC
       LIMIT 1
    ) cred ON true
    LEFT JOIN LATERAL (
      SELECT pc.trip_id, pc.expires_at
        FROM mobile_pairing_codes pc
       WHERE pc.mobile_device_id = d.id
         AND pc.consumed_at IS NULL
         AND pc.invalidated_at IS NULL
       ORDER BY pc.created_at DESC
       LIMIT 1
    ) ac ON true
    LEFT JOIN trips act ON act.id = ac.trip_id
`;

function mapSummary(row: DeviceRow, gate: MobileVersionGate, now: Date): MobileDeviceSummary {
  const lastQueue: QueueSnapshotReport | null =
    row.last_queue_count !== null &&
    row.last_queue_pending !== null &&
    row.last_queue_error !== null &&
    row.last_queue_reported_at !== null
      ? {
          total: Number(row.last_queue_count),
          pending: Number(row.last_queue_pending),
          error: Number(row.last_queue_error),
          byType: {
            deliveries: Number(row.last_queue_deliveries ?? 0),
            points: Number(row.last_queue_points ?? 0),
            closeSignals: Number(row.last_queue_close_signals ?? 0),
          },
          oldestAt: toIso(row.last_queue_oldest_at),
          reportedAt: requireIso(row.last_queue_reported_at),
        }
      : null;

  const activeCode: PairingCodeSummary | null =
    row.code_trip_id !== null && row.code_expires_at !== null && row.code_trip_number !== null
      ? {
          tripId: row.code_trip_id,
          tripNumber: Number(row.code_trip_number),
          expiresAt: requireIso(row.code_expires_at),
          expired: new Date(row.code_expires_at).getTime() <= now.getTime(),
        }
      : null;

  const publishedTrip =
    row.published_trip_id !== null &&
    row.trip_number !== null &&
    row.operational_date !== null &&
    row.trip_status !== null &&
    row.unit_id !== null &&
    row.unit_code !== null
      ? {
          tripId: row.published_trip_id,
          tripNumber: Number(row.trip_number),
          operationalDate: row.operational_date,
          status: row.trip_status,
          unit: { id: row.unit_id, code: row.unit_code, plate: row.unit_plate },
        }
      : null;

  return {
    id: row.id,
    alias: row.alias,
    status: row.status,
    appVersion: row.app_version,
    appBuild: row.app_build === null ? null : Number(row.app_build),
    updateRequired: isMobileVersionBelowMinimum(
      row.app_version,
      row.app_build === null ? null : Number(row.app_build),
      gate.minAppVersion,
      gate.minBuild,
    ),
    deviceModel: row.device_model,
    osVersion: row.os_version,
    publishedTrip,
    activeCode,
    credentialIssuedAt: toIso(row.credential_issued_at),
    lastContactAt: toIso(row.last_contact_at),
    lastSyncAt: toIso(row.last_sync_at),
    lastQueue,
    lastRevokedAt: toIso(row.last_revoked_at),
    lastRevokedBy:
      row.last_revoked_by && row.last_revoked_by_name
        ? { id: row.last_revoked_by, fullName: row.last_revoked_by_name }
        : null,
    createdAt: requireIso(row.created_at),
    updatedAt: requireIso(row.updated_at),
  };
}

async function loadDiscardInstructions(
  db: DbClient,
  deviceId: string,
): Promise<DiscardInstruction[]> {
  const result = await db.query<{
    id: string;
    scope: 'cantidad' | 'elemento';
    quantity: number;
    known_queue_count: number;
    item_id: string | null;
    item_kind: QueueItemKind | null;
    item_error_code: string | null;
    reason: string | null;
    requested_by: string;
    requested_by_name: string;
    requested_at: Date | string;
    delivered_at: Date | string | null;
    delivered_via: 'canje' | 'route_sheet' | 'sync' | null;
    applied_at: Date | string | null;
    applied_via: 'sync' | null;
    applied_count: number | null;
    applied_remaining_count: number | null;
    ack_item_id: string | null;
    ack_item_kind: QueueItemKind | null;
    replacement_id: string | null;
    replacement_original_item_id: string | null;
    replacement_original_item_kind: QueueItemKind | null;
    replacement_item_id: string | null;
    replacement_item_kind: QueueItemKind | null;
    replacement_reported_at: Date | string | null;
  }>(
    `SELECT i.id, i.scope, i.quantity, i.known_queue_count,
            i.item_id, i.item_kind, i.item_error_code, i.reason,
            i.requested_by, u.full_name AS requested_by_name,
            i.requested_at, i.delivered_at, i.delivered_via,
            i.applied_at, i.applied_via,
            i.applied_count, i.applied_remaining_count,
            i.ack_item_id, i.ack_item_kind,
            r.id AS replacement_id,
            r.original_item_id AS replacement_original_item_id,
            r.original_item_kind AS replacement_original_item_kind,
            r.replacement_item_id AS replacement_item_id,
            r.replacement_item_kind AS replacement_item_kind,
            r.reported_at AS replacement_reported_at
       FROM mobile_discard_instructions i
       JOIN users u ON u.id = i.requested_by
       LEFT JOIN mobile_discard_replacements r ON r.instruction_id = i.id
      WHERE i.mobile_device_id = $1
      ORDER BY i.requested_at DESC, i.id DESC`,
    [deviceId],
  );
  return result.rows.map((row) => {
    const replacement: DiscardReplacement | null =
      row.replacement_id !== null &&
      row.replacement_original_item_id !== null &&
      row.replacement_original_item_kind !== null &&
      row.replacement_item_id !== null &&
      row.replacement_item_kind !== null &&
      row.replacement_reported_at !== null
        ? {
            id: row.replacement_id,
            instructionId: row.id,
            originalItemId: row.replacement_original_item_id,
            originalItemKind: row.replacement_original_item_kind,
            replacementItemId: row.replacement_item_id,
            replacementItemKind: row.replacement_item_kind,
            reportedAt: requireIso(row.replacement_reported_at),
          }
        : null;
    return {
      id: row.id,
      scope: row.scope,
      quantity: Number(row.quantity),
      knownQueueCount: Number(row.known_queue_count),
      itemId: row.item_id,
      itemKind: row.item_kind,
      itemErrorCode: row.item_error_code,
      reason: row.reason,
      requestedBy: { id: row.requested_by, fullName: row.requested_by_name },
      requestedAt: requireIso(row.requested_at),
      status:
        row.applied_at !== null
          ? 'aplicada'
          : row.delivered_at !== null
            ? 'entregada'
            : 'pendiente',
      deliveredAt: toIso(row.delivered_at),
      deliveredVia: row.delivered_via,
      appliedAt: toIso(row.applied_at),
      appliedVia: row.applied_via,
      appliedCount: row.applied_count === null ? null : Number(row.applied_count),
      appliedRemainingCount:
        row.applied_remaining_count === null ? null : Number(row.applied_remaining_count),
      ackItemId: row.ack_item_id,
      ackItemKind: row.ack_item_kind,
      replacement,
    };
  });
}

export async function loadDeviceDetail(
  db: DbClient,
  deviceId: string,
  gate: MobileVersionGate,
  now: Date,
): Promise<MobileDeviceDetail> {
  const result = await db.query<DeviceRow>(`${DEVICE_SELECT} WHERE d.id = $1`, [deviceId]);
  const row = result.rows[0];
  if (!row) {
    throw new AppError(404, ERROR_CODES.MOBILE_DEVICE_NOT_FOUND, 'Teléfono no encontrado.');
  }
  return {
    ...mapSummary(row, gate, now),
    queueItems: await loadReportedQueueItems(db, deviceId),
    discardInstructions: await loadDiscardInstructions(db, deviceId),
  };
}

export async function listMobileDevices(
  db: DbClient,
  query: MobileDeviceListQuery,
  gate: MobileVersionGate,
  now: Date,
): Promise<MobileDeviceListResponse> {
  const conditions: string[] = [];
  const params: unknown[] = [];
  if (query.status) {
    params.push(query.status);
    conditions.push(`d.status = $${params.length}`);
  }
  if (query.search && query.search.trim() !== '') {
    params.push(`%${query.search.trim()}%`);
    conditions.push(`d.alias ILIKE $${params.length}`);
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const result = await db.query<DeviceRow>(
    `${DEVICE_SELECT} ${where} ORDER BY d.updated_at DESC, d.created_at DESC`,
    params,
  );
  const countsResult = await db.query<{ status: MobileDeviceStatus; count: string }>(
    `SELECT status, count(*)::text AS count FROM mobile_devices GROUP BY status`,
  );
  const counts = {
    total: 0,
    vinculado: 0,
    pendiente_canje: 0,
    revocado: 0,
  };
  for (const row of countsResult.rows) {
    const count = Number(row.count);
    counts.total += count;
    if (row.status === 'vinculado') counts.vinculado += count;
    else if (row.status === 'pendiente_canje') counts.pendiente_canje += count;
    else if (row.status === 'revocado') counts.revocado += count;
  }
  return {
    items: result.rows.map((row) => mapSummary(row, gate, now)),
    counts,
    serverTime: now.toISOString(),
  };
}

async function assertTripEligible(db: DbClient, tripId: string): Promise<{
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

async function assertTripNotOccupied(
  db: DbClient,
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

async function insertPairingCode(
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

export async function createDiscardInstruction(
  pool: Pool,
  input: {
    deviceId: string;
    request: DiscardInstructionRequest;
    actorId: string;
    actorFullName: string;
    now: Date;
  },
): Promise<DiscardInstruction> {
  return withTransaction(pool, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `mobile-device:${input.deviceId}`,
    ]);
    const locked = await client.query<{
      id: string;
      last_queue_count: number | null;
    }>(
      `SELECT id, last_queue_count FROM mobile_devices WHERE id = $1 FOR UPDATE`,
      [input.deviceId],
    );
    const device = locked.rows[0];
    if (!device) {
      throw new AppError(404, ERROR_CODES.MOBILE_DEVICE_NOT_FOUND, 'Teléfono no encontrado.');
    }
    if (device.last_queue_count === null) {
      throw new AppError(
        409,
        ERROR_CODES.MOBILE_QUEUE_WITHOUT_DATA,
        'El teléfono aún no reporta un conteo de cola.',
      );
    }
    const knownCount = Number(device.last_queue_count);
    if (knownCount <= 0) {
      throw new AppError(
        409,
        ERROR_CODES.MOBILE_QUEUE_EMPTY,
        'El último conteo conocido de la cola está vacío.',
      );
    }
    const pendingRes = await client.query<{ total: string | null }>(
      `SELECT COALESCE(sum(quantity), 0)::text AS total
         FROM mobile_discard_instructions
        WHERE mobile_device_id = $1
          AND applied_at IS NULL`,
      [device.id],
    );
    const alreadyInstructed = Number(pendingRes.rows[0]?.total ?? 0);
    const remaining = knownCount - alreadyInstructed;
    const request = input.request;
    if ('itemId' in request) {
      const itemId = request.itemId.toLowerCase();
      const reportedRes = await client.query<{
        item_id: string;
        kind: QueueItemKind;
        status: 'pendiente' | 'error';
        error_code: string | null;
      }>(
        `SELECT item_id, kind, status, error_code
           FROM mobile_queue_reported_items
          WHERE mobile_device_id = $1 AND item_id = $2`,
        [device.id, itemId],
      );
      const reported = reportedRes.rows[0];
      if (!reported || reported.kind !== request.itemKind) {
        throw new AppError(
          409,
          ERROR_CODES.DISCARD_ITEM_NOT_REPORTED,
          'El elemento no existe en el último inventario reportado por el teléfono.',
          { itemId: ['El elemento identificado no coincide con el inventario reportado.'] },
        );
      }
      if (
        reported.status !== 'error' ||
        !reported.error_code ||
        !isPermanentQueueErrorCode(reported.error_code)
      ) {
        throw new AppError(
          409,
          ERROR_CODES.DISCARD_ITEM_INELIGIBLE,
          'Solo se puede instruir el descarte de elementos en error permanente.',
          {
            itemId: [
              'El elemento está pendiente o su error es transitorio y no admite descarte.',
            ],
          },
        );
      }
      const activeRes = await client.query(
        `SELECT 1
           FROM mobile_discard_instructions
          WHERE mobile_device_id = $1
            AND scope = 'elemento'
            AND item_id = $2
            AND applied_at IS NULL
          LIMIT 1`,
        [device.id, itemId],
      );
      if ((activeRes.rowCount ?? 0) > 0) {
        throw new AppError(
          409,
          ERROR_CODES.DISCARD_ITEM_ALREADY_INSTRUCTED,
          'Ya existe una instrucción activa para este elemento.',
        );
      }
      if (1 > remaining) {
        throw new AppError(
          409,
          ERROR_CODES.DISCARD_QUANTITY_EXCEEDS_KNOWN,
          `La cantidad excede el saldo no instruido (${Math.max(0, remaining)}).`,
          { quantity: [`Solo hay ${Math.max(0, remaining)} elementos disponibles para instruir.`] },
        );
      }
      try {
        const inserted = await client.query<{ id: string; requested_at: Date | string }>(
          `INSERT INTO mobile_discard_instructions (
             mobile_device_id, scope, quantity, known_queue_count,
             item_id, item_kind, item_error_code, reason,
             requested_by, requested_at
           ) VALUES ($1, 'elemento', 1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id, requested_at`,
          [
            device.id,
            knownCount,
            itemId,
            reported.kind,
            reported.error_code,
            request.reason.trim(),
            input.actorId,
            input.now,
          ],
        );
        const row = inserted.rows[0]!;
        return {
          id: row.id,
          scope: 'elemento',
          quantity: 1,
          knownQueueCount: knownCount,
          itemId,
          itemKind: reported.kind,
          itemErrorCode: reported.error_code,
          reason: request.reason.trim(),
          requestedBy: { id: input.actorId, fullName: input.actorFullName },
          requestedAt: requireIso(row.requested_at),
          status: 'pendiente',
          deliveredAt: null,
          deliveredVia: null,
          appliedAt: null,
          appliedVia: null,
          appliedCount: null,
          appliedRemainingCount: null,
          ackItemId: null,
          ackItemKind: null,
          replacement: null,
        };
      } catch (error) {
        const pgError = error as { code?: string; constraint?: string };
        if (
          pgError.code === '23505' &&
          pgError.constraint === 'mobile_discard_instructions_active_item_uidx'
        ) {
          throw new AppError(
            409,
            ERROR_CODES.DISCARD_ITEM_ALREADY_INSTRUCTED,
            'Ya existe una instrucción activa para este elemento.',
          );
        }
        throw error;
      }
    }

    const quantity = request.quantity;
    if (quantity > remaining) {
      throw new AppError(
        409,
        ERROR_CODES.DISCARD_QUANTITY_EXCEEDS_KNOWN,
        `La cantidad excede el saldo no instruido (${Math.max(0, remaining)}).`,
        { quantity: [`Solo hay ${Math.max(0, remaining)} elementos disponibles para instruir.`] },
      );
    }
    const inserted = await client.query<{ id: string; requested_at: Date | string }>(
      `INSERT INTO mobile_discard_instructions (
         mobile_device_id, scope, quantity, known_queue_count, requested_by, requested_at
       ) VALUES ($1, 'cantidad', $2, $3, $4, $5)
       RETURNING id, requested_at`,
      [device.id, quantity, knownCount, input.actorId, input.now],
    );
    const row = inserted.rows[0]!;
    return {
      id: row.id,
      scope: 'cantidad',
      quantity,
      knownQueueCount: knownCount,
      itemId: null,
      itemKind: null,
      itemErrorCode: null,
      reason: null,
      requestedBy: { id: input.actorId, fullName: input.actorFullName },
      requestedAt: requireIso(row.requested_at),
      status: 'pendiente',
      deliveredAt: null,
      deliveredVia: null,
      appliedAt: null,
      appliedVia: null,
      appliedCount: null,
      appliedRemainingCount: null,
      ackItemId: null,
      ackItemKind: null,
      replacement: null,
    };
  });
}
