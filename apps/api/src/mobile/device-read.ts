import {
  AppError,
  ERROR_CODES,
  isMobileVersionBelowMinimum,
  type DiscardInstruction,
  type DiscardReplacement,
  type MobileDeviceDetail,
  type MobileDeviceListQuery,
  type MobileDeviceListResponse,
  type MobileDeviceStatus,
  type MobileDeviceSummary,
  type PairingCodeSummary,
  type QueueItemKind,
  type QueueSnapshotReport,
  type TripStatus,
} from '@geokontrol/core';

import type { DbClient } from '../db.js';
import { toIso, toIsoNullable } from '../shared/time.js';
import { loadReportedQueueItems } from './discards.js';
import type { MobileVersionGate } from './version.js';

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
          oldestAt: toIsoNullable(row.last_queue_oldest_at),
          reportedAt: toIso(row.last_queue_reported_at),
        }
      : null;

  const activeCode: PairingCodeSummary | null =
    row.code_trip_id !== null && row.code_expires_at !== null && row.code_trip_number !== null
      ? {
          tripId: row.code_trip_id,
          tripNumber: Number(row.code_trip_number),
          expiresAt: toIso(row.code_expires_at),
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
    credentialIssuedAt: toIsoNullable(row.credential_issued_at),
    lastContactAt: toIsoNullable(row.last_contact_at),
    lastSyncAt: toIsoNullable(row.last_sync_at),
    lastQueue,
    lastRevokedAt: toIsoNullable(row.last_revoked_at),
    lastRevokedBy:
      row.last_revoked_by && row.last_revoked_by_name
        ? { id: row.last_revoked_by, fullName: row.last_revoked_by_name }
        : null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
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
            reportedAt: toIso(row.replacement_reported_at),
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
      requestedAt: toIso(row.requested_at),
      status:
        row.applied_at !== null
          ? 'aplicada'
          : row.delivered_at !== null
            ? 'entregada'
            : 'pendiente',
      deliveredAt: toIsoNullable(row.delivered_at),
      deliveredVia: row.delivered_via,
      appliedAt: toIsoNullable(row.applied_at),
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
