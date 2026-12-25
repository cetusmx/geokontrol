import type { Pool, PoolClient } from 'pg';
import {
  isVoltageInRange,
  type DeviceActorRef,
  type DeviceCaptureInfo,
  type DeviceCaptureSource,
  type DeviceHealth,
  type DeviceInstallationSummary,
  type DeviceInventoryItem,
  type DeviceTraccarSync,
  type DeviceTraccarSyncStatus,
  pendingDeviceTraccarSync,
  DEVICE_TRACCAR_SYNC_STATUSES,
  type DeviceLinkCloseReason,
  type DeviceLinkEvent,
  type DeviceLinkRecord,
  type DeviceModel,
  type DevicePhotoKind,
  type DevicePhotoMeta,
  type DevicePhotos,
  type DeviceReadingSource,
  type DeviceReviewDefect,
  type DeviceSimStatus,
  type DeviceUnitRef,
  type DeviceVariant,
  type DeviceVerificationStatus,
  type ReportingStatus,
  type TelemetrySource,
  devicePhotoKindsForModel,
  emptyDevicePhotos,
} from '@geokontrol/core';
import { deriveDeviceStatus } from '../telemetry/live-queries.js';

export interface Queryable {
  query<T = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[]; rowCount: number | null }>;
}

export function iso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function isoRequired(value: Date | string): string {
  const result = iso(value);
  if (result === null) throw new Error('Fecha inválida en la base de datos.');
  return result;
}

export function ageSeconds(now: Date, value: Date | string | null | undefined): number | null {
  const timestamp = iso(value);
  if (timestamp === null) return null;
  const diff = now.getTime() - new Date(timestamp).getTime();
  return Math.max(0, Math.floor(diff / 1000));
}

export function numberOrNull(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? num : null;
}

export function actorRef(
  id: string | null | undefined,
  fullName: string | null | undefined,
): DeviceActorRef | null {
  if (!id) return null;
  return { id, fullName: fullName ?? '' };
}

export interface UnitRow {
  id: string;
  code: string;
  plate: string | null;
  is_active: boolean;
}

export function mapUnitRef(row: UnitRow): DeviceUnitRef {
  return {
    id: row.id,
    code: row.code,
    plate: row.plate,
    isActive: row.is_active,
  };
}

export interface DeviceBaseRow {
  id: string;
  imei: string;
  iccid: string | null;
  model: string;
  variant: string | null;
  is_active: boolean;
  imei_capture_source: string | null;
  iccid_capture_source: string | null;
  manual_exception: boolean;
  manual_exception_confirmed_at: Date | null;
  label_confirmed: boolean;
  created_at: Date;
  registered_by_id: string | null;
  registered_by_name: string | null;
  last_seen_at: Date | null;
  last_point_at: Date | null;
  last_voltage_v: string | number | null;
  last_voltage_at: Date | null;
  last_voltage_source: string | null;
  last_reported_firmware: string | null;
  last_reported_firmware_at: Date | null;
  firmware: string | null;
  firmware_recorded_at: Date | null;
  firmware_recorded_by_name: string | null;
  sim_status: string | null;
  sim_status_updated_at: Date | null;
  sim_status_updated_by_name: string | null;
  last_ignition: boolean | null;
  last_speed_kmh: string | number | null;
  unit_id: string | null;
  unit_code: string | null;
  unit_plate: string | null;
  unit_is_active: boolean | null;
  reporting_last_seen_at: Date | null;
  reporting_last_valid_point_at: Date | null;
  reporting_last_source: string | null;
  traccar_status: string | null;
  traccar_attempts: number | string | null;
  traccar_last_attempt_at: Date | null;
  traccar_last_synced_at: Date | null;
  traccar_last_error: string | null;
  installation_id: string | null;
  installation_unit_id: string | null;
  installation_signed_by: string | null;
  installation_signer_name: string | null;
  installation_signed_at: Date | null;
  installation_signed_by_name: string | null;
  installation_firmware: string | null;
  voltage_off_v: string | number | null;
  voltage_on_v: string | number | null;
  voltage_off_source: string | null;
  voltage_on_source: string | null;
  review_reviewed_by_name: string | null;
  review_recorded_by_name: string | null;
  review_signed_at: Date | null;
  review_result: string | null;
}

export const DEVICE_BASE_SELECT = `
  SELECT
    d.id,
    d.imei,
    d.iccid,
    d.model,
    d.variant,
    d.is_active,
    d.imei_capture_source,
    d.iccid_capture_source,
    d.manual_exception,
    d.manual_exception_confirmed_at,
    d.label_confirmed,
    d.created_at,
    d.registered_by AS registered_by_id,
    reg.full_name AS registered_by_name,
    d.last_seen_at,
    d.last_point_at,
    d.last_voltage_v,
    d.last_voltage_at,
    d.last_voltage_source,
    d.last_reported_firmware,
    d.last_reported_firmware_at,
    d.firmware,
    d.firmware_recorded_at,
    fw_user.full_name AS firmware_recorded_by_name,
    d.sim_status,
    d.sim_status_updated_at,
    sim_user.full_name AS sim_status_updated_by_name,
    tp.ignition AS last_ignition,
    tp.speed_kmh AS last_speed_kmh,
    u.id AS unit_id,
    u.code AS unit_code,
    u.plate AS unit_plate,
    u.is_active AS unit_is_active,
    r.last_seen_at AS reporting_last_seen_at,
    r.last_valid_point_at AS reporting_last_valid_point_at,
    r.last_source AS reporting_last_source,
    s.status AS traccar_status,
    s.attempts AS traccar_attempts,
    s.last_attempt_at AS traccar_last_attempt_at,
    s.last_synced_at AS traccar_last_synced_at,
    s.last_error AS traccar_last_error,
    inst.id AS installation_id,
    inst.unit_id AS installation_unit_id,
    inst.signed_by AS installation_signed_by,
    inst.signer_name AS installation_signer_name,
    inst.signed_at AS installation_signed_at,
    inst_user.full_name AS installation_signed_by_name,
    inst.firmware AS installation_firmware,
    inst.voltage_off_v,
    inst.voltage_on_v,
    inst.voltage_off_source,
    inst.voltage_on_source,
    rev.reviewed_by_name AS review_reviewed_by_name,
    rev_recorded_user.full_name AS review_recorded_by_name,
    rev.signed_at AS review_signed_at,
    rev.result AS review_result
  FROM devices d
  LEFT JOIN users reg ON reg.id = d.registered_by
  LEFT JOIN users fw_user ON fw_user.id = d.firmware_recorded_by
  LEFT JOIN users sim_user ON sim_user.id = d.sim_status_updated_by
  LEFT JOIN units u ON u.id = d.unit_id
  LEFT JOIN unit_reporting r ON r.unit_id = d.unit_id
  LEFT JOIN device_traccar_sync s ON s.device_id = d.id
  LEFT JOIN LATERAL (
    SELECT tpp.ignition, tpp.speed_kmh
      FROM telemetry_points tpp
     WHERE tpp.device_id = d.id
     ORDER BY tpp.origin_time DESC
     LIMIT 1
  ) tp ON true
  LEFT JOIN device_installations inst
    ON inst.device_id = d.id AND inst.signed_at IS NOT NULL
  LEFT JOIN users inst_user ON inst_user.id = inst.signed_by
  LEFT JOIN device_reviews rev ON rev.installation_id = inst.id
  LEFT JOIN users rev_recorded_user ON rev_recorded_user.id = rev.recorded_by
`;

export interface DeviceLinkRow {
  id: string;
  device_id: string;
  unit_id: string;
  linked_at: Date;
  linked_by: string;
  linked_by_name: string;
  unlinked_at: Date | null;
  unlinked_by: string | null;
  unlinked_by_name: string | null;
  close_reason: string | null;
  replaced_device_id: string | null;
  replaced_by_device_id: string | null;
  unit_code: string;
  unit_plate: string | null;
  unit_is_active: boolean;
  event_type: string;
  device_created_at: Date;
}

export const DEVICE_LINK_SELECT = `
  SELECT
    l.id,
    l.device_id,
    l.unit_id,
    l.linked_at,
    l.linked_by,
    lu.full_name AS linked_by_name,
    l.unlinked_at,
    l.unlinked_by,
    uu.full_name AS unlinked_by_name,
    l.close_reason,
    l.replaced_device_id,
    l.replaced_by_device_id,
    u.code AS unit_code,
    u.plate AS unit_plate,
    u.is_active AS unit_is_active,
    d.created_at AS device_created_at,
    CASE
      WHEN l.close_reason = 'baja_localizador' THEN 'baja_localizador'
      WHEN l.close_reason = 'baja_vinculo' THEN 'baja_vinculo'
      WHEN l.close_reason = 'repuesto' THEN 'repuesto'
      WHEN l.close_reason = 'reasignacion' THEN 'reasignacion'
      WHEN l.replaced_device_id IS NOT NULL THEN 'repuesto'
      WHEN l.linked_at = d.created_at THEN 'alta'
      WHEN EXISTS (
        SELECT 1
          FROM device_links prev
         WHERE prev.device_id = l.device_id
           AND prev.unlinked_at = l.linked_at
           AND prev.close_reason = 'reasignacion'
      ) THEN 'reasignacion'
      ELSE 'vinculo'
    END AS event_type
  FROM device_links l
  JOIN units u ON u.id = l.unit_id
  JOIN users lu ON lu.id = l.linked_by
  LEFT JOIN users uu ON uu.id = l.unlinked_by
  JOIN devices d ON d.id = l.device_id
`;

export function mapLinkRow(row: DeviceLinkRow): DeviceLinkRecord {
  return {
    id: row.id,
    deviceId: row.device_id,
    unit: {
      id: row.unit_id,
      code: row.unit_code,
      plate: row.unit_plate,
      isActive: row.unit_is_active,
    },
    linkedAt: isoRequired(row.linked_at),
    linkedBy: { id: row.linked_by, fullName: row.linked_by_name },
    unlinkedAt: iso(row.unlinked_at),
    unlinkedBy: actorRef(row.unlinked_by, row.unlinked_by_name),
    closeReason: (row.close_reason as DeviceLinkCloseReason | null) ?? null,
    replacedDeviceId: row.replaced_device_id,
    replacedByDeviceId: row.replaced_by_device_id,
    eventType: row.event_type as DeviceLinkEvent,
  };
}

async function loadActiveLinkForDevice(
  db: Queryable,
  deviceId: string,
): Promise<DeviceLinkRecord | null> {
  const res = await db.query<DeviceLinkRow>(
    `${DEVICE_LINK_SELECT}
      WHERE l.device_id = $1 AND l.unlinked_at IS NULL
      LIMIT 1`,
    [deviceId],
  );
  const row = res.rows[0];
  return row ? mapLinkRow(row) : null;
}

async function loadActiveLinksForDevices(
  db: Queryable,
  deviceIds: string[],
): Promise<Map<string, DeviceLinkRecord>> {
  if (deviceIds.length === 0) return new Map();
  const res = await db.query<DeviceLinkRow>(
    `${DEVICE_LINK_SELECT}
      WHERE l.device_id = ANY($1::uuid[]) AND l.unlinked_at IS NULL`,
    [deviceIds],
  );
  const map = new Map<string, DeviceLinkRecord>();
  for (const row of res.rows) map.set(row.device_id, mapLinkRow(row));
  return map;
}

function mapHealth(row: DeviceBaseRow, now: Date): DeviceHealth {
  const voltageV = numberOrNull(row.last_voltage_v);
  return {
    lastSeenAt: iso(row.last_seen_at),
    lastSeenAgeSeconds: ageSeconds(now, row.last_seen_at),
    lastFixAt: iso(row.last_point_at),
    lastFixAgeSeconds: ageSeconds(now, row.last_point_at),
    voltageV,
    voltageAt: iso(row.last_voltage_at),
    voltageSource: (row.last_voltage_source as DeviceReadingSource | null) ?? null,
    voltageInRange: isVoltageInRange(voltageV),
    ignition: row.last_ignition,
    speedKmh: numberOrNull(row.last_speed_kmh),
    firmware: row.firmware,
    firmwareRecordedByName: row.firmware_recorded_by_name,
    firmwareRecordedAt: iso(row.firmware_recorded_at),
    lastReportedFirmware: row.last_reported_firmware,
    lastReportedFirmwareAt: iso(row.last_reported_firmware_at),
    simStatus: (row.sim_status as DeviceSimStatus | null) ?? null,
    simStatusUpdatedByName: row.sim_status_updated_by_name,
    simStatusUpdatedAt: iso(row.sim_status_updated_at),
  };
}

function mapCapture(row: DeviceBaseRow): DeviceCaptureInfo {
  return {
    imeiSource: (row.imei_capture_source as DeviceCaptureSource | null) ?? null,
    iccidSource: (row.iccid_capture_source as DeviceCaptureSource | null) ?? null,
    manualException: row.manual_exception,
    manualExceptionConfirmedAt: iso(row.manual_exception_confirmed_at),
    labelConfirmed: row.label_confirmed,
    registeredBy: actorRef(row.registered_by_id, row.registered_by_name),
    registeredAt: isoRequired(row.created_at),
  };
}

function mapUnitReporting(row: DeviceBaseRow, now: Date): ReportingStatus | null {
  if (row.reporting_last_seen_at === null) return null;
  return {
    lastSeenAt: iso(row.reporting_last_seen_at),
    lastValidPointAt: iso(row.reporting_last_valid_point_at),
    lastSource: (row.reporting_last_source as TelemetrySource | null) ?? null,
    status: deriveDeviceStatus(row.reporting_last_seen_at, now),
  };
}

function mapTraccarSync(row: DeviceBaseRow): DeviceTraccarSync {
  if (row.traccar_status === null || row.traccar_status === undefined) {
    return pendingDeviceTraccarSync();
  }
  const status = DEVICE_TRACCAR_SYNC_STATUSES.includes(
    row.traccar_status as DeviceTraccarSyncStatus,
  )
    ? (row.traccar_status as DeviceTraccarSyncStatus)
    : 'pendiente';
  const rawAttempts = row.traccar_attempts;
  const attempts =
    typeof rawAttempts === 'number'
      ? rawAttempts
      : typeof rawAttempts === 'string'
        ? Number.parseInt(rawAttempts, 10) || 0
        : 0;
  return {
    status,
    attempts: Math.max(0, attempts),
    lastAttemptAt: iso(row.traccar_last_attempt_at),
    lastSyncedAt: iso(row.traccar_last_synced_at),
    lastError: row.traccar_last_error ?? null,
  };
}

function mapVerificationStatus(row: DeviceBaseRow): DeviceVerificationStatus {
  if (row.review_signed_at !== null) return 'verificada';
  if (row.installation_signed_at !== null) return 'pendiente_revision';
  return 'sin_verificar';
}

function mapInstallation(row: DeviceBaseRow): DeviceInstallationSummary | null {
  if (
    row.installation_id === null ||
    row.installation_unit_id === null ||
    row.installation_signed_by === null ||
    row.installation_signed_at === null ||
    row.installation_firmware === null ||
    row.voltage_off_v === null ||
    row.voltage_on_v === null ||
    row.voltage_off_source === null ||
    row.voltage_on_source === null
  ) {
    return null;
  }
  return {
    id: row.installation_id,
    unitId: row.installation_unit_id,
    installedById: row.installation_signed_by,
    installedByName: row.installation_signer_name ?? row.installation_signed_by_name ?? '',
    installedAt: isoRequired(row.installation_signed_at),
    reviewedByName: row.review_reviewed_by_name,
    recordedByName: row.review_recorded_by_name,
    reviewedAt: iso(row.review_signed_at),
    reviewResult: (row.review_result as 'sin_defectos' | 'con_defectos' | null) ?? null,
    firmware: row.installation_firmware,
    voltageOffV: numberOrNull(row.voltage_off_v) ?? 0,
    voltageOnV: numberOrNull(row.voltage_on_v) ?? 0,
    voltageOffSource: row.voltage_off_source as DeviceReadingSource,
    voltageOnSource: row.voltage_on_source as DeviceReadingSource,
  };
}

export type DevicePhotosByKind = DevicePhotos;

interface DevicePhotoRow {
  device_id: string;
  device_model: string;
  installation_id: string;
  kind: string;
  media_type: string;
  byte_size: number;
  sha256: Buffer;
  uploaded_by: string;
  uploaded_by_name: string;
  uploaded_at: Date;
  locked_at: Date | null;
}

function mapDevicePhotoMeta(row: DevicePhotoRow): DevicePhotoMeta {
  const kind = row.kind as DevicePhotoKind;
  return {
    deviceId: row.device_id,
    installationId: row.installation_id,
    kind,
    mediaType: row.media_type,
    byteSize: row.byte_size,
    sha256Hex: Buffer.from(row.sha256).toString('hex'),
    uploadedById: row.uploaded_by,
    uploadedByName: row.uploaded_by_name,
    uploadedAt: isoRequired(row.uploaded_at),
    lockedAt: iso(row.locked_at),
    url: `/api/v1/devices/${row.device_id}/photos/${kind}`,
  };
}

export function emptyPhotos(model: DeviceModel): DevicePhotosByKind {
  return emptyDevicePhotos(model);
}

export async function loadDevicePhotosWithDb(
  db: Queryable,
  deviceIds: string[],
): Promise<Map<string, DevicePhotosByKind>> {
  const result = new Map<string, DevicePhotosByKind>();
  if (deviceIds.length === 0) return result;
  const res = await db.query<DevicePhotoRow>(
    `SELECT p.device_id,
            d.model AS device_model,
            p.installation_id,
            p.kind,
            p.media_type,
            p.byte_size,
            p.sha256,
            p.uploaded_by,
            u.full_name AS uploaded_by_name,
            p.uploaded_at,
            p.locked_at
       FROM device_installation_photos p
       JOIN devices d ON d.id = p.device_id
       JOIN users u ON u.id = p.uploaded_by
      WHERE p.device_id = ANY($1::uuid[])`,
    [deviceIds],
  );
  for (const row of res.rows) {
    const model = row.device_model as DeviceModel;
    const kind = row.kind as DevicePhotoKind;
    if (!devicePhotoKindsForModel(model).includes(kind)) continue;
    const entry = result.get(row.device_id) ?? emptyPhotos(model);
    entry[kind] = mapDevicePhotoMeta(row);
    result.set(row.device_id, entry);
  }
  return result;
}

function mapInventoryItem(
  row: DeviceBaseRow,
  link: DeviceLinkRecord | null,
  photos: DevicePhotosByKind,
  now: Date,
): DeviceInventoryItem {
  return {
    id: row.id,
    imei: row.imei,
    iccid: row.iccid,
    model: row.model as DeviceModel,
    variant: (row.variant as DeviceVariant | null) ?? null,
    isActive: row.is_active,
    capture: mapCapture(row),
    unit:
      row.unit_id !== null && row.unit_code !== null
        ? {
            id: row.unit_id,
            code: row.unit_code,
            plate: row.unit_plate,
            isActive: row.unit_is_active === true,
          }
        : null,
    link,
    health: mapHealth(row, now),
    unitReporting: mapUnitReporting(row, now),
    traccarSync: mapTraccarSync(row),
    verificationStatus: mapVerificationStatus(row),
    installation: mapInstallation(row),
    photos,
  };
}

export async function listDevicesWithDb(
  db: Queryable,
  query: {
    search?: string;
    unitId?: string;
    link?: 'con_unidad' | 'refaccion';
    verification?: DeviceVerificationStatus;
    status?: 'activo' | 'inactivo';
  },
  now: Date,
) {
  const conditions: string[] = [];
  const params: unknown[] = [];
  const push = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };

  const search = query.search?.trim();
  if (search) {
    const p = push(search);
    conditions.push(
      `(strpos(lower(d.imei), lower(${p})) > 0 OR strpos(lower(COALESCE(d.iccid, '')), lower(${p})) > 0)`,
    );
  }
  const unitId = query.unitId?.toLowerCase();
  if (unitId) conditions.push(`d.unit_id = ${push(unitId)}`);
  if (query.link === 'con_unidad') conditions.push('d.unit_id IS NOT NULL');
  if (query.link === 'refaccion') conditions.push('d.unit_id IS NULL');
  if (query.status === 'activo') conditions.push('d.is_active = true');
  if (query.status === 'inactivo') conditions.push('d.is_active = false');
  if (query.verification === 'sin_verificar') {
    conditions.push(
      `NOT EXISTS (SELECT 1 FROM device_installations i WHERE i.device_id = d.id AND i.signed_at IS NOT NULL)`,
    );
  } else if (query.verification === 'pendiente_revision') {
    conditions.push(
      `EXISTS (SELECT 1 FROM device_installations i WHERE i.device_id = d.id AND i.signed_at IS NOT NULL)
       AND NOT EXISTS (
         SELECT 1 FROM device_reviews rev
           JOIN device_installations i ON i.id = rev.installation_id
          WHERE i.device_id = d.id AND i.signed_at IS NOT NULL
       )`,
    );
  } else if (query.verification === 'verificada') {
    conditions.push(
      `EXISTS (
         SELECT 1 FROM device_reviews rev
           JOIN device_installations i ON i.id = rev.installation_id
          WHERE i.device_id = d.id AND i.signed_at IS NOT NULL
       )`,
    );
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const res = await db.query<DeviceBaseRow>(
    `${DEVICE_BASE_SELECT}
      ${where}
      ORDER BY d.is_active DESC, u.code ASC NULLS LAST, d.imei ASC`,
    params,
  );
  const deviceIds = res.rows.map((row) => row.id);
  const links = await loadActiveLinksForDevices(db, deviceIds);
  const photos = await loadDevicePhotosWithDb(db, deviceIds);
  const items = res.rows.map((row) =>
    mapInventoryItem(
      row,
      links.get(row.id) ?? null,
      photos.get(row.id) ?? emptyPhotos(row.model as DeviceModel),
      now,
    ),
  );
  return {
    items,
    total: items.length,
    serverTime: now.toISOString(),
    filters: {
      search: query.search?.trim() ? query.search.trim() : null,
      unitId: query.unitId ?? null,
      link: query.link ?? null,
      verification: query.verification ?? null,
      status: query.status ?? null,
    },
  };
}

export async function loadDeviceDetailWithDb(
  db: Queryable,
  deviceId: string,
  now: Date,
) {
  const res = await db.query<DeviceBaseRow>(
    `${DEVICE_BASE_SELECT}
      WHERE d.id = $1
      LIMIT 1`,
    [deviceId],
  );
  const row = res.rows[0];
  if (!row) return null;

  const activeLink = await loadActiveLinkForDevice(db, deviceId);
  const linksRes = await db.query<DeviceLinkRow>(
    `${DEVICE_LINK_SELECT}
      WHERE l.device_id = $1
      ORDER BY l.linked_at DESC, l.id DESC`,
    [deviceId],
  );
  const firmwareRes = await db.query<{
    id: string;
    previous_firmware: string | null;
    new_firmware: string;
    reason: string;
    actor_id: string;
    actor_name: string;
    changed_at: Date;
  }>(
    `SELECT fc.id, fc.previous_firmware, fc.new_firmware, fc.reason,
            fc.actor_id, u.full_name AS actor_name, fc.changed_at
       FROM device_firmware_changes fc
       JOIN users u ON u.id = fc.actor_id
      WHERE fc.device_id = $1
      ORDER BY fc.changed_at DESC, fc.id DESC`,
    [deviceId],
  );
  const simRes = await db.query<{
    id: string;
    previous_sim_status: string | null;
    new_sim_status: string;
    actor_id: string;
    actor_name: string;
    changed_at: Date;
  }>(
    `SELECT sc.id, sc.previous_sim_status, sc.new_sim_status,
            sc.actor_id, u.full_name AS actor_name, sc.changed_at
       FROM device_sim_changes sc
       JOIN users u ON u.id = sc.actor_id
      WHERE sc.device_id = $1
      ORDER BY sc.changed_at DESC, sc.id DESC`,
    [deviceId],
  );

  const posteriorRes = await db.query<PosteriorDefectRow>(
    `SELECT d.id,
            d.phase,
            d.description,
            d.correction,
            d.status,
            d.recorded_by,
            rbu.full_name AS recorded_by_name,
            d.recorded_at,
            d.corrected_by,
            cbu.full_name AS corrected_by_name,
            d.corrected_at
       FROM device_review_defects d
       JOIN device_installations i ON i.id = d.installation_id
       JOIN users rbu ON rbu.id = d.recorded_by
       LEFT JOIN users cbu ON cbu.id = d.corrected_by
      WHERE i.device_id = $1
        AND d.phase = 'posterior'
      ORDER BY d.recorded_at ASC, d.id ASC`,
    [deviceId],
  );

  const photos = await loadDevicePhotosWithDb(db, [deviceId]);
  const item = mapInventoryItem(
    row,
    activeLink,
    photos.get(deviceId) ?? emptyPhotos(row.model as DeviceModel),
    now,
  );
  return {
    ...item,
    posteriorCorrections: posteriorRes.rows.map(mapPosteriorDefectRow),
    linksHistory: linksRes.rows.map(mapLinkRow),
    firmwareChanges: firmwareRes.rows.map((change) => ({
      id: change.id,
      previousFirmware: change.previous_firmware,
      newFirmware: change.new_firmware,
      reason: change.reason,
      actor: { id: change.actor_id, fullName: change.actor_name },
      changedAt: isoRequired(change.changed_at),
    })),
    simChanges: simRes.rows.map((change) => ({
      id: change.id,
      previousSimStatus: (change.previous_sim_status as DeviceSimStatus | null) ?? null,
      newSimStatus: change.new_sim_status as DeviceSimStatus,
      actor: { id: change.actor_id, fullName: change.actor_name },
      changedAt: isoRequired(change.changed_at),
    })),
  };
}

export async function loadInventoryItemWithDb(
  db: Queryable,
  deviceId: string,
  now: Date,
): Promise<DeviceInventoryItem | null> {
  const res = await db.query<DeviceBaseRow>(
    `${DEVICE_BASE_SELECT}
      WHERE d.id = $1
      LIMIT 1`,
    [deviceId],
  );
  const row = res.rows[0];
  if (!row) return null;
  const activeLink = await loadActiveLinkForDevice(db, deviceId);
  const photos = await loadDevicePhotosWithDb(db, [deviceId]);
  return mapInventoryItem(
    row,
    activeLink,
    photos.get(deviceId) ?? emptyPhotos(row.model as DeviceModel),
    now,
  );
}

interface PosteriorDefectRow {
  id: string;
  phase: string;
  description: string;
  correction: string | null;
  status: string;
  recorded_by: string;
  recorded_by_name: string;
  recorded_at: Date;
  corrected_by: string | null;
  corrected_by_name: string | null;
  corrected_at: Date | null;
}

function mapPosteriorDefectRow(row: PosteriorDefectRow): DeviceReviewDefect {
  return {
    id: row.id,
    phase: row.phase as DeviceReviewDefect['phase'],
    description: row.description,
    correction: row.correction,
    status: row.status as DeviceReviewDefect['status'],
    recordedBy: { id: row.recorded_by, fullName: row.recorded_by_name },
    recordedAt: isoRequired(row.recorded_at),
    correctedBy:
      row.corrected_by !== null
        ? { id: row.corrected_by, fullName: row.corrected_by_name ?? '' }
        : null,
    correctedAt: iso(row.corrected_at),
  };
}

export type DeviceTransactionClient = PoolClient;
export type DevicePool = Pool;
