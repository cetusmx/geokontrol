import type { Pool, PoolClient } from 'pg';
import {
  AppError,
  ERROR_CODES,
  dayRangeInTimezone,
  devicePhotoKindsForModel,
  devicePhotosFromMap,
  getTodayInTimezone,
  type AuthUser,
  type CreateCorrectionRequest,
  type DeviceInstallationDraft,
  type DeviceInstallationSignature,
  type DeviceModel,
  type DevicePhotoMeta,
  type DeviceReadingSource,
  type DeviceReview,
  type DeviceReviewDefect,
  type DeviceReviewResult,
  type DeviceReviewSnapshot,
  type DeviceVerification,
  type DeviceVerificationLastReport,
  type DeviceVerificationStep,
  type SaveReadingsRequest,
  type SignReviewRequest,
} from '@geokontrol/core';
import { withRepeatableReadReadOnly, withTransaction } from '../db.js';
import { evaluateVerification, type VerificationDraftFacts } from './evaluation.js';
import { loadDeviceSettingsWithDb } from './settings.js';
import {
  iso,
  isoRequired,
  loadInventoryItemWithDb,
  numberOrNull,
  type Queryable,
} from './shared.js';

interface InstallationRow {
  id: string;
  device_id: string;
  unit_id: string;
  started_at: Date;
  started_by: string;
  started_by_name: string;
  voltage_off_v: string | number | null;
  voltage_on_v: string | number | null;
  voltage_off_source: string | null;
  voltage_on_source: string | null;
  firmware: string | null;
  firmware_source: string | null;
  readings_recorded_by: string | null;
  readings_recorded_by_name: string | null;
  readings_recorded_at: Date | null;
  step_evaluation: unknown;
  signed_by: string | null;
  signer_name: string | null;
  signed_at: Date | null;
  local_date: string | null;
}

interface ReviewRow {
  id: string;
  reviewed_by_name: string;
  recorded_by: string;
  recorded_by_name: string;
  result: string;
  review_snapshot: unknown;
  signed_at: Date;
  local_date: string;
}

interface DefectRow {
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

interface PointRow {
  origin_time: Date;
  unit_id: string;
  lat: string | number;
  lng: string | number;
  valid: boolean;
}

interface IgnitionRow {
  origin_time: Date;
  ignition: boolean;
}

interface IgnitionTransitionRow {
  origin_time: Date;
  ignition: boolean;
  prev_ignition: boolean;
}

interface DeviceLockRow {
  id: string;
  imei: string;
  model: string;
  is_active: boolean;
  unit_id: string | null;
  firmware: string | null;
  sim_status: string | null;
}

const INSTALLATION_SELECT = `
  SELECT i.id,
         i.device_id,
         i.unit_id,
         i.started_at,
         i.started_by,
         su.full_name AS started_by_name,
         i.voltage_off_v,
         i.voltage_on_v,
         i.voltage_off_source,
         i.voltage_on_source,
         i.firmware,
         i.firmware_source,
         i.readings_recorded_by,
         ru.full_name AS readings_recorded_by_name,
         i.readings_recorded_at,
         i.step_evaluation,
         i.signed_by,
         i.signer_name,
         i.signed_at,
         i.local_date::text AS local_date
    FROM device_installations i
    JOIN users su ON su.id = i.started_by
    LEFT JOIN users ru ON ru.id = i.readings_recorded_by
`;

function normalizeReviewerName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function parseStepEvaluation(value: unknown): DeviceVerificationStep[] {
  if (Array.isArray(value)) return value as DeviceVerificationStep[];
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? (parsed as DeviceVerificationStep[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseSnapshot(value: unknown): DeviceReviewSnapshot {
  const raw =
    typeof value === 'string'
      ? (() => {
          try {
            return JSON.parse(value) as Record<string, unknown>;
          } catch {
            return {};
          }
        })()
      : value !== null && typeof value === 'object'
        ? (value as Record<string, unknown>)
        : {};
  return {
    lastSeenAt: typeof raw.lastSeenAt === 'string' ? raw.lastSeenAt : null,
    lastSeenAgeSeconds:
      typeof raw.lastSeenAgeSeconds === 'number' ? raw.lastSeenAgeSeconds : null,
    voltageV: typeof raw.voltageV === 'number' ? raw.voltageV : null,
    voltageAt: typeof raw.voltageAt === 'string' ? raw.voltageAt : null,
    ignitionCurrent: typeof raw.ignitionCurrent === 'boolean' ? raw.ignitionCurrent : null,
    ignitionOnAt: typeof raw.ignitionOnAt === 'string' ? raw.ignitionOnAt : null,
    ignitionOffAt: typeof raw.ignitionOffAt === 'string' ? raw.ignitionOffAt : null,
    speedKmh: typeof raw.speedKmh === 'number' ? raw.speedKmh : null,
  };
}

function mapDefect(row: DefectRow): DeviceReviewDefect {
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

function mapDraft(row: InstallationRow): DeviceInstallationDraft {
  return {
    id: row.id,
    deviceId: row.device_id,
    unitId: row.unit_id,
    startedAt: isoRequired(row.started_at),
    startedBy: { id: row.started_by, fullName: row.started_by_name },
    voltageOffV: numberOrNull(row.voltage_off_v),
    voltageOnV: numberOrNull(row.voltage_on_v),
    voltageOffSource: (row.voltage_off_source as DeviceReadingSource | null) ?? null,
    voltageOnSource: (row.voltage_on_source as DeviceReadingSource | null) ?? null,
    firmware: row.firmware,
    firmwareSource: (row.firmware_source as DeviceReadingSource | null) ?? null,
    readingsRecordedBy:
      row.readings_recorded_by !== null
        ? {
            id: row.readings_recorded_by,
            fullName: row.readings_recorded_by_name ?? '',
          }
        : null,
    readingsRecordedAt: iso(row.readings_recorded_at),
  };
}

function draftFactsFromRow(row: InstallationRow | null): VerificationDraftFacts | null {
  if (!row || row.signed_at !== null) return null;
  return {
    startedAt: new Date(row.started_at),
    voltageOffV: numberOrNull(row.voltage_off_v),
    voltageOnV: numberOrNull(row.voltage_on_v),
    voltageOffSource: (row.voltage_off_source as DeviceReadingSource | null) ?? null,
    voltageOnSource: (row.voltage_on_source as DeviceReadingSource | null) ?? null,
    firmware: row.firmware,
    firmwareSource: (row.firmware_source as DeviceReadingSource | null) ?? null,
  };
}

function mapInstallation(
  row: InstallationRow,
  photos: DeviceVerification['device']['photos'],
  model: DeviceModel,
): DeviceInstallationSignature {
  return {
    id: row.id,
    deviceId: row.device_id,
    unitId: row.unit_id,
    installedById: row.signed_by!,
    installedByName: row.signer_name ?? '',
    installedAt: isoRequired(row.signed_at!),
    localDate: row.local_date ?? '',
    firmware: row.firmware ?? '',
    voltageOffV: numberOrNull(row.voltage_off_v) ?? 0,
    voltageOnV: numberOrNull(row.voltage_on_v) ?? 0,
    voltageOffSource: (row.voltage_off_source as DeviceReadingSource) ?? 'sitio',
    voltageOnSource: (row.voltage_on_source as DeviceReadingSource) ?? 'sitio',
    stepEvaluation: parseStepEvaluation(row.step_evaluation),
    photos: devicePhotosFromMap(
      model,
      photos as Partial<Record<'montaje' | 'fusible' | 'conexion_obd', DevicePhotoMeta | null>>,
    ),
  };
}

async function loadReviewWithDb(
  db: Queryable,
  installationId: string,
): Promise<DeviceReview | null> {
  const reviewRes = await db.query<ReviewRow>(
    `SELECT r.id,
            r.reviewed_by_name,
            r.recorded_by,
            u.full_name AS recorded_by_name,
            r.result,
            r.review_snapshot,
            r.signed_at,
            r.local_date::text AS local_date
       FROM device_reviews r
       JOIN users u ON u.id = r.recorded_by
      WHERE r.installation_id = $1
      LIMIT 1`,
    [installationId],
  );
  const row = reviewRes.rows[0];
  if (!row) return null;
  const defectsRes = await db.query<DefectRow>(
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
       JOIN users rbu ON rbu.id = d.recorded_by
       LEFT JOIN users cbu ON cbu.id = d.corrected_by
      WHERE d.installation_id = $1
      ORDER BY d.recorded_at ASC, d.id ASC`,
    [installationId],
  );
  return {
    id: row.id,
    reviewedByName: row.reviewed_by_name,
    recordedBy: { id: row.recorded_by, fullName: row.recorded_by_name },
    result: row.result as DeviceReviewResult,
    signedAt: isoRequired(row.signed_at),
    localDate: row.local_date,
    reviewSnapshot: parseSnapshot(row.review_snapshot),
    defects: defectsRes.rows.map(mapDefect),
  };
}

interface CompanyCenterRow {
  dist_center_lat: string | number | null;
  dist_center_lng: string | number | null;
}

export async function loadDeviceVerificationWithDb(
  db: Queryable,
  deviceId: string,
  now: Date,
  appTimezone: string,
): Promise<DeviceVerification | null> {
  const item = await loadInventoryItemWithDb(db, deviceId, now);
  if (!item) return null;

  const settings = await loadDeviceSettingsWithDb(db, appTimezone);
  const centerRes = await db.query<CompanyCenterRow>(
    `SELECT dist_center_lat, dist_center_lng FROM company_settings WHERE id = 1`,
  );
  const installationRes = await db.query<InstallationRow>(
    `${INSTALLATION_SELECT}
      WHERE i.device_id = $1
      LIMIT 1`,
    [deviceId],
  );
  const lastValidFixRes = await db.query<PointRow>(
    `SELECT origin_time, unit_id, lat, lng, valid
       FROM telemetry_points
      WHERE device_id = $1 AND valid = true
      ORDER BY origin_time DESC
      LIMIT 1`,
    [deviceId],
  );
  const ignitionRes = await db.query<IgnitionRow>(
    `SELECT origin_time, ignition
       FROM telemetry_points
      WHERE device_id = $1
        AND source = 'localizador'
        AND ignition IS NOT NULL
      ORDER BY origin_time DESC
      LIMIT 2`,
    [deviceId],
  );
  const latestPointRes = await db.query<PointRow>(
    `SELECT origin_time, unit_id, lat, lng, valid
       FROM telemetry_points
      WHERE device_id = $1
      ORDER BY origin_time DESC
      LIMIT 1`,
    [deviceId],
  );
  const transitionRes = await db.query<IgnitionTransitionRow>(
    `SELECT origin_time, ignition, prev_ignition
       FROM (
         SELECT origin_time,
                ignition,
                lag(ignition) OVER (ORDER BY origin_time) AS prev_ignition
           FROM telemetry_points
          WHERE device_id = $1
            AND source = 'localizador'
            AND ignition IS NOT NULL
       ) transitions
      WHERE prev_ignition IS NOT NULL
        AND ignition IS DISTINCT FROM prev_ignition
      ORDER BY origin_time DESC
      LIMIT 1`,
    [deviceId],
  );

  const rawInstallationRow = installationRes.rows[0] ?? null;
  // Un borrador sin firmar de otra unidad quedó obsoleto tras un vínculo o
  // reasignación: no se muestra ni se firma como evidencia de la unidad nueva.
  const staleDraft =
    rawInstallationRow !== null &&
    rawInstallationRow.signed_at === null &&
    rawInstallationRow.unit_id !== item.unit?.id;
  const installationRow = staleDraft ? null : rawInstallationRow;
  const draft = installationRow ? mapDraft(installationRow) : null;
  const draftFacts = draftFactsFromRow(installationRow);
  const installation =
    installationRow && installationRow.signed_at !== null
      ? mapInstallation(installationRow, item.photos, item.model)
      : null;
  const review =
    installation && installationRow ? await loadReviewWithDb(db, installationRow.id) : null;

  const centerRow = centerRes.rows[0];
  const centerLat = numberOrNull(centerRow?.dist_center_lat ?? null);
  const centerLng = numberOrNull(centerRow?.dist_center_lng ?? null);
  const center =
    centerLat !== null && centerLng !== null ? { lat: centerLat, lng: centerLng } : null;

  const today = getTodayInTimezone(appTimezone, now);
  const dayRange = dayRangeInTimezone(appTimezone, today);
  const linkedUnit = item.unit?.isActive ? item.unit : null;

  const lastValidFixRow = lastValidFixRes.rows[0] ?? null;
  const lastValidFix =
    lastValidFixRow !== null
      ? {
          originTime: new Date(lastValidFixRow.origin_time),
          unitId: lastValidFixRow.unit_id,
          lat: Number(lastValidFixRow.lat),
          lng: Number(lastValidFixRow.lng),
          valid: lastValidFixRow.valid,
        }
      : null;
  const latestPointRow = latestPointRes.rows[0] ?? null;
  const latestPoint =
    latestPointRow !== null
      ? {
          originTime: new Date(latestPointRow.origin_time),
          unitId: latestPointRow.unit_id,
          lat: Number(latestPointRow.lat),
          lng: Number(latestPointRow.lng),
          valid: latestPointRow.valid,
        }
      : null;

  const steps = installation
    ? installation.stepEvaluation
    : evaluateVerification({
        now,
        deviceModel: item.model,
        hasPriorReport:
          latestPoint !== null || lastValidFix !== null || item.health.lastSeenAt !== null,
        cityRadiusKm: settings.cityRadiusKm,
        center,
        lastSeenAt: item.health.lastSeenAt ? new Date(item.health.lastSeenAt) : null,
        lastValidFix,
        draft: draftFacts,
        ignitionPoints: ignitionRes.rows.map((row) => ({
          originTime: new Date(row.origin_time),
          ignition: row.ignition,
        })),
        ignitionTransition: transitionRes.rows[0]
          ? {
              originTime: new Date(transitionRes.rows[0].origin_time),
              ignition: transitionRes.rows[0].ignition,
              previousIgnition: transitionRes.rows[0].prev_ignition,
            }
          : null,
        latestPoint,
        linkedUnitId: linkedUnit?.id ?? null,
        linkedUnitCode: linkedUnit?.code ?? null,
        dayWindow: {
          from: new Date(dayRange.from),
          to: new Date(dayRange.to),
        },
      });

  const lastReport: DeviceVerificationLastReport = {
    voltageV: item.health.voltageV,
    voltageAt: item.health.voltageAt,
    voltageSource: item.health.voltageSource,
    firmware: item.health.lastReportedFirmware,
    firmwareAt: item.health.lastReportedFirmwareAt,
  };

  const eligible = item.isActive && item.unit !== null && item.unit.isActive;
  const ineligibleReason = !item.isActive
    ? 'El localizador está inactivo; no se puede verificar en sitio.'
    : !eligible
      ? 'Vincula el localizador a una unidad activa para verificar en sitio.'
      : null;

  return {
    device: item,
    serverTime: now.toISOString(),
    status: item.verificationStatus,
    eligible,
    ineligibleReason,
    settings: {
      dayCloseTime: settings.dayCloseTime,
      timezone: settings.timezone,
      cityRadiusKm: settings.cityRadiusKm,
    },
    lastReport,
    steps,
    draft: installation ? null : draft,
    installation,
    review,
  };
}

export async function loadDeviceVerification(
  pool: Pool,
  deviceId: string,
  now: Date = new Date(),
  appTimezone = 'America/Mexico_City',
): Promise<DeviceVerification> {
  const verification = await withRepeatableReadReadOnly(pool, (client) =>
    loadDeviceVerificationWithDb(client, deviceId, now, appTimezone),
  );
  if (!verification) {
    throw new AppError(404, ERROR_CODES.DEVICE_NOT_FOUND, 'Localizador no encontrado.');
  }
  return verification;
}

async function lockDevice(client: PoolClient, deviceId: string): Promise<DeviceLockRow> {
  const res = await client.query<DeviceLockRow>(
    `SELECT id, imei, model, is_active, unit_id, firmware, sim_status
       FROM devices
      WHERE id = $1
      FOR UPDATE`,
    [deviceId],
  );
  const row = res.rows[0];
  if (!row) {
    throw new AppError(404, ERROR_CODES.DEVICE_NOT_FOUND, 'Localizador no encontrado.');
  }
  return row;
}

async function requireActiveLink(client: PoolClient, device: DeviceLockRow): Promise<void> {
  if (!device.is_active) {
    throw new AppError(409, ERROR_CODES.DEVICE_INACTIVE, 'El localizador está inactivo.');
  }
  if (device.unit_id === null) {
    throw new AppError(
      409,
      ERROR_CODES.DEVICE_NOT_LINKED,
      'Vincula el localizador a una unidad activa para verificar en sitio.',
    );
  }
  const res = await client.query<{ id: string }>(
    `SELECT l.id
       FROM device_links l
       JOIN units u ON u.id = l.unit_id
      WHERE l.device_id = $1
        AND l.unlinked_at IS NULL
        AND l.unit_id = $2
        AND u.is_active
      LIMIT 1`,
    [device.id, device.unit_id],
  );
  if (!res.rows[0]) {
    throw new AppError(
      409,
      ERROR_CODES.DEVICE_NOT_LINKED,
      'Vincula el localizador a una unidad activa para verificar en sitio.',
    );
  }
}

async function loadInstallationForUpdate(
  client: PoolClient,
  deviceId: string,
): Promise<InstallationRow | null> {
  const res = await client.query<InstallationRow>(
    `${INSTALLATION_SELECT}
      WHERE i.device_id = $1
      FOR UPDATE OF i`,
    [deviceId],
  );
  return res.rows[0] ?? null;
}

/**
 * Elimina un borrador sin firmar que quedó atado a otra unidad tras un
 * vínculo/reasignación; sus fotos aún no bloqueadas se van con él para que la
 * verificación nueva nazca limpia en la unidad vigente (AD-74).
 */
async function discardStaleDraft(
  client: PoolClient,
  deviceId: string,
  currentUnitId: string,
  existing: InstallationRow | null,
): Promise<InstallationRow | null> {
  if (!existing || existing.signed_at !== null || existing.unit_id === currentUnitId) {
    return existing;
  }
  await client.query(
    `DELETE FROM device_installation_photos
      WHERE installation_id = $1 AND locked_at IS NULL`,
    [existing.id],
  );
  await client.query(`DELETE FROM device_installations WHERE id = $1`, [existing.id]);
  return null;
}

export async function startDeviceVerification(
  pool: Pool,
  actor: AuthUser,
  deviceId: string,
  appTimezone: string,
): Promise<DeviceVerification> {
  const now = new Date();
  return withTransaction(pool, async (client) => {
    const device = await lockDevice(client, deviceId);
    await requireActiveLink(client, device);
    let existing = await loadInstallationForUpdate(client, device.id);
    existing = await discardStaleDraft(client, device.id, device.unit_id!, existing);
    if (!existing) {
      await client.query(
        `INSERT INTO device_installations (
           device_id, unit_id, started_at, started_by, updated_at
         ) VALUES ($1, $2, $3, $4, $3)`,
        [device.id, device.unit_id, now, actor.id],
      );
    }
    const state = await loadDeviceVerificationWithDb(client, device.id, now, appTimezone);
    if (!state) {
      throw new AppError(404, ERROR_CODES.DEVICE_NOT_FOUND, 'Localizador no encontrado.');
    }
    return state;
  });
}

export async function saveDeviceVerificationReadings(
  pool: Pool,
  actor: AuthUser,
  deviceId: string,
  request: SaveReadingsRequest,
  appTimezone: string,
): Promise<DeviceVerification> {
  const now = new Date();
  return withTransaction(pool, async (client) => {
    const device = await lockDevice(client, deviceId);
    await requireActiveLink(client, device);
    let existing = await loadInstallationForUpdate(client, device.id);
    if (existing && existing.signed_at !== null) {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_INSTALLATION_ALREADY_SIGNED,
        'La instalación ya está firmada y no admite cambios.',
      );
    }
    existing = await discardStaleDraft(client, device.id, device.unit_id!, existing);
    let installationId: string;
    if (existing) {
      installationId = existing.id;
    } else {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO device_installations (
           device_id, unit_id, started_at, started_by, updated_at
         ) VALUES ($1, $2, $3, $4, $3)
         RETURNING id`,
        [device.id, device.unit_id, now, actor.id],
      );
      installationId = inserted.rows[0]!.id;
    }

    const voltageOffV = request.voltageOffV;
    const voltageOnV = request.voltageOnV;
    const voltageOffSource = voltageOffV !== null ? (request.voltageOffSource ?? 'sitio') : null;
    const voltageOnSource = voltageOnV !== null ? (request.voltageOnSource ?? 'sitio') : null;
    const firmware = request.firmware?.trim() ? request.firmware.trim() : null;
    const firmwareSource = firmware !== null ? (request.firmwareSource ?? 'sitio') : null;

    await client.query(
      `UPDATE device_installations
          SET voltage_off_v = $2,
              voltage_on_v = $3,
              voltage_off_source = $4,
              voltage_on_source = $5,
              firmware = $6,
              firmware_source = $7,
              readings_recorded_by = $8,
              readings_recorded_at = $9,
              updated_at = $9
        WHERE id = $1`,
      [
        installationId,
        voltageOffV,
        voltageOnV,
        voltageOffSource,
        voltageOnSource,
        firmware,
        firmwareSource,
        actor.id,
        now,
      ],
    );

    const preferredVoltage = voltageOnV ?? voltageOffV;
    if (preferredVoltage !== null) {
      await client.query(
        `UPDATE devices
            SET last_voltage_v = $2,
                last_voltage_at = $3,
                last_voltage_source = 'sitio',
                updated_at = $3
          WHERE id = $1`,
        [device.id, preferredVoltage, now],
      );
    }

    const state = await loadDeviceVerificationWithDb(client, device.id, now, appTimezone);
    if (!state) {
      throw new AppError(404, ERROR_CODES.DEVICE_NOT_FOUND, 'Localizador no encontrado.');
    }
    return state;
  });
}

export function missingSignatureFields(
  steps: DeviceVerificationStep[],
  photos: DeviceVerification['device']['photos'],
  draft: DeviceInstallationDraft | null,
  model: DeviceModel,
): string[] {
  const missing: string[] = [];
  for (const step of steps) {
    if (step.status !== 'aprobado') missing.push(`paso_${step.step}`);
  }
  if (!draft || draft.firmware === null || draft.firmware.trim() === '') {
    missing.push('firmware');
  }
  for (const kind of devicePhotoKindsForModel(model)) {
    if ((photos[kind] ?? null) === null) missing.push(`foto_${kind}`);
  }
  return missing;
}

export async function signDeviceInstallation(
  pool: Pool,
  actor: AuthUser,
  deviceId: string,
  appTimezone: string,
): Promise<DeviceVerification> {
  const now = new Date();
  const localDate = getTodayInTimezone(appTimezone, now);
  return withTransaction(pool, async (client) => {
    const device = await lockDevice(client, deviceId);
    await requireActiveLink(client, device);
    const existing = await loadInstallationForUpdate(client, device.id);
    if (existing && existing.signed_at !== null) {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_INSTALLATION_ALREADY_SIGNED,
        'La instalación ya está firmada y no admite cambios.',
      );
    }
    if (existing && existing.unit_id !== device.unit_id) {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_VERIFICATION_INCOMPLETE,
        'El borrador de verificación pertenece a otra unidad; inicia de nuevo la verificación en sitio.',
        { missing: ['unidad'] },
      );
    }

    const state = await loadDeviceVerificationWithDb(client, device.id, now, appTimezone);
    if (!state) {
      throw new AppError(404, ERROR_CODES.DEVICE_NOT_FOUND, 'Localizador no encontrado.');
    }
    const draft = state.draft;
    const missing = missingSignatureFields(
      state.steps,
      state.device.photos,
      draft,
      state.device.model,
    );
    if (missing.length > 0 || !existing || draft === null) {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_VERIFICATION_INCOMPLETE,
        `Faltan requisitos para firmar la verificación: ${missing.join(', ')}.`,
        { missing },
      );
    }

    await client.query(
      `UPDATE device_installations
          SET step_evaluation = $2::jsonb,
              signed_by = $3,
              signer_name = $4,
              signed_at = $5,
              local_date = $6::date,
              updated_at = $5
        WHERE id = $1`,
      [
        existing.id,
        JSON.stringify(state.steps),
        actor.id,
        actor.fullName,
        now,
        localDate,
      ],
    );

    await client.query(
      `UPDATE device_installation_photos
          SET locked_at = $2
        WHERE device_id = $1
          AND installation_id = $3
          AND kind = ANY($4::text[])
          AND locked_at IS NULL`,
      [device.id, now, existing.id, devicePhotoKindsForModel(state.device.model)],
    );

    if (draft.firmware !== null && draft.firmware !== device.firmware) {
      await client.query(
        `INSERT INTO device_firmware_changes (
           device_id, previous_firmware, new_firmware, reason, actor_id, changed_at
         ) VALUES ($1, $2, $3, 'Verificación en sitio', $4, $5)`,
        [device.id, device.firmware, draft.firmware, actor.id, now],
      );
      await client.query(
        `UPDATE devices
            SET firmware = $2,
                firmware_recorded_by = $3,
                firmware_recorded_at = $4,
                updated_at = $4
          WHERE id = $1`,
        [device.id, draft.firmware, actor.id, now],
      );
    }

    const preferredVoltage = draft.voltageOnV ?? draft.voltageOffV;
    if (preferredVoltage !== null) {
      await client.query(
        `UPDATE devices
            SET last_voltage_v = $2,
                last_voltage_at = $3,
                last_voltage_source = 'sitio',
                updated_at = $3
          WHERE id = $1`,
        [device.id, preferredVoltage, now],
      );
    }

    const signed = await loadDeviceVerificationWithDb(client, device.id, now, appTimezone);
    if (!signed) {
      throw new AppError(404, ERROR_CODES.DEVICE_NOT_FOUND, 'Localizador no encontrado.');
    }
    return signed;
  });
}

async function loadReviewSnapshot(
  client: PoolClient,
  deviceId: string,
  now: Date,
): Promise<DeviceReviewSnapshot> {
  const item = await loadInventoryItemWithDb(client, deviceId, now);
  if (!item) {
    throw new AppError(404, ERROR_CODES.DEVICE_NOT_FOUND, 'Localizador no encontrado.');
  }
  const ignitionRes = await client.query<{
    ignition_on_at: Date | null;
    ignition_off_at: Date | null;
  }>(
    `SELECT max(origin_time) FILTER (WHERE ignition IS TRUE) AS ignition_on_at,
            max(origin_time) FILTER (WHERE ignition IS FALSE) AS ignition_off_at
       FROM telemetry_points
      WHERE device_id = $1
        AND source = 'localizador'
        AND ignition IS NOT NULL`,
    [deviceId],
  );
  const ignition = ignitionRes.rows[0];
  return {
    lastSeenAt: item.health.lastSeenAt,
    lastSeenAgeSeconds: item.health.lastSeenAgeSeconds,
    voltageV: item.health.voltageV,
    voltageAt: item.health.voltageAt,
    ignitionCurrent: item.health.ignition,
    ignitionOnAt: iso(ignition?.ignition_on_at ?? null),
    ignitionOffAt: iso(ignition?.ignition_off_at ?? null),
    speedKmh: item.health.speedKmh,
  };
}

export async function signDeviceReview(
  pool: Pool,
  actor: AuthUser,
  deviceId: string,
  request: SignReviewRequest,
  appTimezone: string,
): Promise<DeviceVerification> {
  if (request.result === 'sin_defectos' && request.defects.length > 0) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Datos de entrada inválidos.', {
      defects: ['Una revisión sin defectos no admite defectos.'],
    });
  }
  if (request.result === 'con_defectos' && request.defects.length === 0) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Datos de entrada inválidos.', {
      defects: ['Registra al menos un defecto cuando el resultado es con defectos.'],
    });
  }
  if (request.defects.some((defect) => defect.status !== 'corregido')) {
    throw new AppError(
      409,
      ERROR_CODES.DEVICE_REVIEW_INCOMPLETE,
      'No se puede firmar la revisión: hay un defecto sin corregir. Corrígelo o registra su corrección.',
      { missing: request.defects.filter((defect) => defect.status !== 'corregido').map((defect) => defect.description) },
    );
  }

  const now = new Date();
  const localDate = getTodayInTimezone(appTimezone, now);
  return withTransaction(pool, async (client) => {
    const deviceRes = await client.query<{ id: string }>(
      `SELECT id FROM devices WHERE id = $1 FOR UPDATE`,
      [deviceId],
    );
    if (!deviceRes.rows[0]) {
      throw new AppError(404, ERROR_CODES.DEVICE_NOT_FOUND, 'Localizador no encontrado.');
    }

    const installationRes = await client.query<{
      id: string;
      device_id: string;
      signer_name: string | null;
      signed_at: Date | null;
      local_date: string;
    }>(
      `SELECT id, device_id, signer_name, signed_at, local_date::text AS local_date
         FROM device_installations
        WHERE device_id = $1
          AND signed_at IS NOT NULL
        LIMIT 1`,
      [deviceId],
    );
    const installation = installationRes.rows[0];
    if (!installation) {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_REVIEW_NOT_AVAILABLE,
        'La revisión del mismo día requiere una instalación firmada.',
      );
    }

    const existingReview = await client.query<{ id: string }>(
      `SELECT id FROM device_reviews WHERE installation_id = $1 LIMIT 1`,
      [installation.id],
    );
    if (existingReview.rows[0]) {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_REVIEW_ALREADY_SIGNED,
        'La revisión del mismo día ya está firmada.',
      );
    }
    if (localDate !== installation.local_date) {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_REVIEW_NOT_SAME_DAY,
        'La revisión debe realizarse el mismo día local de la instalación.',
      );
    }
    if (
      normalizeReviewerName(request.reviewedByName) ===
      normalizeReviewerName(installation.signer_name ?? '')
    ) {
      const message = 'El revisor debe ser una persona distinta de quien instaló.';
      throw new AppError(409, ERROR_CODES.DEVICE_REVIEWER_SAME_AS_INSTALLER, message, {
        reviewedByName: [message],
      });
    }

    const snapshot = await loadReviewSnapshot(client, deviceId, now);
    const reviewRes = await client.query<{ id: string }>(
      `INSERT INTO device_reviews (
         installation_id, device_id, reviewed_by_name, recorded_by, result,
         review_snapshot, signed_at, local_date, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8::date, $7)
       RETURNING id`,
      [
        installation.id,
        deviceId,
        request.reviewedByName.trim(),
        actor.id,
        request.result,
        JSON.stringify(snapshot),
        now,
        installation.local_date,
      ],
    );
    const reviewId = reviewRes.rows[0]!.id;

    for (const defect of request.defects) {
      await client.query(
        `INSERT INTO device_review_defects (
           installation_id, review_id, phase, description, correction, status,
           recorded_by, recorded_at, corrected_by, corrected_at
         ) VALUES ($1, $2, 'revision_dia', $3, $4, 'corregido', $5, $6, $5, $6)`,
        [
          installation.id,
          reviewId,
          defect.description.trim(),
          defect.correction.trim(),
          actor.id,
          now,
        ],
      );
    }

    const state = await loadDeviceVerificationWithDb(client, deviceId, now, appTimezone);
    if (!state) {
      throw new AppError(404, ERROR_CODES.DEVICE_NOT_FOUND, 'Localizador no encontrado.');
    }
    return state;
  });
}

export async function createDeviceReviewCorrection(
  pool: Pool,
  actor: AuthUser,
  deviceId: string,
  request: CreateCorrectionRequest,
  appTimezone: string,
): Promise<DeviceVerification> {
  const now = new Date();
  return withTransaction(pool, async (client) => {
    const deviceRes = await client.query<{ id: string }>(
      `SELECT id FROM devices WHERE id = $1`,
      [deviceId],
    );
    if (!deviceRes.rows[0]) {
      throw new AppError(404, ERROR_CODES.DEVICE_NOT_FOUND, 'Localizador no encontrado.');
    }
    const reviewRes = await client.query<{ installation_id: string }>(
      `SELECT r.installation_id
         FROM device_reviews r
         JOIN device_installations i ON i.id = r.installation_id
        WHERE r.device_id = $1
          AND i.signed_at IS NOT NULL
        ORDER BY r.signed_at DESC
        LIMIT 1`,
      [deviceId],
    );
    const review = reviewRes.rows[0];
    if (!review) {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_REVIEW_NOT_AVAILABLE,
        'La corrección posterior requiere una revisión firmada.',
      );
    }
    await client.query(
      `INSERT INTO device_review_defects (
         installation_id, review_id, phase, description, correction, status,
         recorded_by, recorded_at, corrected_by, corrected_at
       ) VALUES ($1, NULL, 'posterior', $2, $3, 'corregido', $4, $5, $4, $5)`,
      [
        review.installation_id,
        request.description.trim(),
        request.correction.trim(),
        actor.id,
        now,
      ],
    );
    const state = await loadDeviceVerificationWithDb(client, deviceId, now, appTimezone);
    if (!state) {
      throw new AppError(404, ERROR_CODES.DEVICE_NOT_FOUND, 'Localizador no encontrado.');
    }
    return state;
  });
}
