import type { Pool, PoolClient } from 'pg';
import {
  DEVICE_ICCID_PATTERN,
  DEVICE_IMEI_PATTERN,
  type AuthUser,
  type DeviceCaptureSource,
  type DeviceIntakeBatchResult,
  type DeviceIntakeReasonCode,
  type DeviceIntakeRequest,
  type DeviceIntakeRowRequest,
  type DeviceIntakeRowResult,
  type DeviceIntakeRowStatus,
  type DeviceModel,
  type DeviceSimStatus,
  type DeviceUnitRef,
} from '@geokontrol/core';
import { withTransaction } from '../db.js';
import { isoRequired, type UnitRow } from './shared.js';

const REASON_TEXT: Record<DeviceIntakeReasonCode, string> = {
  IMEI_INVALID: 'IMEI inválido: revisa la etiqueta y vuelve a escanear.',
  ICCID_INVALID: 'ICCID inválido: revisa la SIM y vuelve a escanear.',
  MANUAL_CAPTURE_UNCONFIRMED: 'Captura manual sin confirmación explícita.',
  MODEL_NOT_CONFIRMED: 'Falta confirmar el modelo del localizador (FMC130 o FMC003).',
  MODEL_UNKNOWN: 'Modelo desconocido: solo se admiten FMC130 o FMC003; no se instala.',
  VARIANT_NOT_MCIB0: 'Variante incorrecta: el equipo no es MCIB0 y no se instala.',
  VARIANT_NOT_CONFIRMED: 'Falta confirmar la variante MCIB0.',
  LABEL_NOT_CONFIRMED: 'Falta confirmar que el IMEI escaneado coincide con la etiqueta.',
  FIRMWARE_REQUIRED: 'Falta registrar el firmware del equipo.',
  SIM_STATUS_REQUIRED: 'Indica el estado de la SIM.',
  UNIT_NOT_ACTIVE: 'La unidad seleccionada ya no está activa.',
  UNIT_ALREADY_LINKED: 'La unidad seleccionada ya tiene un localizador vigente.',
  IMEI_DUPLICATE: 'IMEI duplicado: ya existe en el inventario.',
  ICCID_DUPLICATE: 'ICCID duplicado: ya está asignado a otro localizador.',
  DEVICE_ALREADY_ACTIVE_IN_UNIT: 'El equipo ya está activo en la misma unidad; no se duplicó.',
};

export interface NormalizedIntakeRow {
  imei: string;
  iccid: string;
  imeiSource: DeviceCaptureSource;
  iccidSource: DeviceCaptureSource;
  manualException: boolean;
  manualConfirmed: boolean;
  rawManualConfirmation: boolean;
  model: DeviceModel | null;
  rawModel: string | null;
  variantConfirmed: 'MCIB0' | 'otra' | null;
  labelConfirmed: boolean;
  firmware: string | null;
  simStatus: DeviceSimStatus | null;
  unitId: string | null;
  staticReason: DeviceIntakeReasonCode | null;
}

/**
 * Validación pura de una fila del lote, con el orden fijado por AD-73. Los
 * chequeos que dependen de la base (unidad, duplicados) se hacen después.
 */
export function normalizeIntakeRow(row: DeviceIntakeRowRequest): NormalizedIntakeRow {
  // La confirmación manual solo es significativa cuando algún origen es manual.
  // Las filas rechazadas también guardan la coherencia real del origen.
  const imei = row.imei.trim();
  const iccid = row.iccid.trim();
  const imeiSource = row.imeiCaptureSource;
  const iccidSource = row.iccidCaptureSource;
  const manualException = imeiSource === 'manual' || iccidSource === 'manual';
  const rawManualConfirmation = row.manualConfirmation === true;
  const rawModel = typeof row.model === 'string' ? row.model.trim() : null;
  const model: DeviceModel | null =
    rawModel === 'FMC130' || rawModel === 'FMC003' ? rawModel : null;
  const variantConfirmed = row.variantConfirmed ?? null;
  const labelConfirmed = row.labelConfirmed === true;
  const firmware = row.firmware?.trim() ? row.firmware.trim() : null;
  const simStatus = row.simStatus ?? null;
  const unitId = row.unitId ? row.unitId.toLowerCase() : null;

  let staticReason: DeviceIntakeReasonCode | null = null;
  if (!DEVICE_IMEI_PATTERN.test(imei)) staticReason = 'IMEI_INVALID';
  else if (!DEVICE_ICCID_PATTERN.test(iccid)) staticReason = 'ICCID_INVALID';
  else if (manualException && !rawManualConfirmation) staticReason = 'MANUAL_CAPTURE_UNCONFIRMED';
  else if (rawModel === null || rawModel === '') staticReason = 'MODEL_NOT_CONFIRMED';
  else if (model === null) staticReason = 'MODEL_UNKNOWN';
  else if (variantConfirmed === 'otra') staticReason = 'VARIANT_NOT_MCIB0';
  else if (variantConfirmed !== 'MCIB0') staticReason = 'VARIANT_NOT_CONFIRMED';
  else if (!labelConfirmed) staticReason = 'LABEL_NOT_CONFIRMED';
  else if (!firmware) staticReason = 'FIRMWARE_REQUIRED';
  else if (!simStatus) staticReason = 'SIM_STATUS_REQUIRED';

  return {
    imei,
    iccid,
    imeiSource,
    iccidSource,
    manualException,
    manualConfirmed: manualException ? rawManualConfirmation : false,
    rawManualConfirmation: manualException ? rawManualConfirmation : false,
    model,
    rawModel,
    variantConfirmed,
    labelConfirmed,
    firmware,
    simStatus,
    unitId,
    staticReason,
  };
}

interface ExistingDeviceRow {
  id: string;
  is_active: boolean;
  unit_id: string | null;
}

interface RowOutcome {
  result: DeviceIntakeRowResult;
  normalized: NormalizedIntakeRow;
  unitForAudit: string | null;
}

interface UnitsContext {
  map: Map<string, UnitRow>;
}

function unitRef(unit: UnitRow | undefined): DeviceUnitRef | null {
  if (!unit) return null;
  return { id: unit.id, code: unit.code, plate: unit.plate, isActive: unit.is_active };
}

function makeResult(
  rowIndex: number,
  normalized: NormalizedIntakeRow,
  status: DeviceIntakeRowStatus,
  reasonCode: DeviceIntakeReasonCode | null,
  reasonText: string | null,
  deviceId: string | null,
  unit: DeviceUnitRef | null,
): DeviceIntakeRowResult {
  return {
    rowIndex,
    imei: normalized.imei,
    iccid: normalized.iccid,
    model: status === 'rechazada' ? null : normalized.model,
    status,
    reasonCode,
    reasonText,
    deviceId,
    manualException: normalized.manualException,
    capture: {
      imei: normalized.imeiSource,
      iccid: normalized.iccidSource,
    },
    unit,
  };
}

function rejected(
  rowIndex: number,
  normalized: NormalizedIntakeRow,
  reasonCode: DeviceIntakeReasonCode,
  unit: DeviceUnitRef | null,
): RowOutcome {
  return {
    result: makeResult(
      rowIndex,
      normalized,
      'rechazada',
      reasonCode,
      REASON_TEXT[reasonCode],
      null,
      unit,
    ),
    normalized,
    unitForAudit: unit?.id ?? null,
  };
}

function existingLabel(unit: UnitRow | undefined): string {
  return unit ? unit.code : 'Refacción';
}

async function existingDeviceByImei(
  client: PoolClient,
  imei: string,
): Promise<ExistingDeviceRow | undefined> {
  const res = await client.query<ExistingDeviceRow>(
    `SELECT id, is_active, unit_id FROM devices WHERE imei = $1 LIMIT 1`,
    [imei],
  );
  return res.rows[0];
}

function classifyExisting(
  rowIndex: number,
  normalized: NormalizedIntakeRow,
  existing: ExistingDeviceRow | undefined,
  unit: UnitRow | undefined,
  rowUnitId: string | null,
): RowOutcome | null {
  if (!existing) return null;
  const sameUnit = (existing.unit_id ?? null) === (rowUnitId ?? null);
  if (existing.is_active && sameUnit) {
    const text = `El equipo ya está activo en ${existingLabel(unit)}; no se duplicó.`;
    return {
      result: makeResult(
        rowIndex,
        normalized,
        'existente',
        'DEVICE_ALREADY_ACTIVE_IN_UNIT',
        text,
        existing.id,
        unitRef(unit),
      ),
      normalized,
      unitForAudit: unit?.id ?? null,
    };
  }
  return rejected(rowIndex, normalized, 'IMEI_DUPLICATE', unitRef(unit));
}

async function processRow(
  client: PoolClient,
  rowIndex: number,
  row: DeviceIntakeRowRequest,
  actor: AuthUser,
  units: UnitsContext,
): Promise<RowOutcome> {
  const normalized = normalizeIntakeRow(row);
  const requestedUnit = normalized.unitId ? units.map.get(normalized.unitId) : undefined;
  const requestedUnitRef = unitRef(requestedUnit);

  if (normalized.staticReason) {
    return rejected(rowIndex, normalized, normalized.staticReason, requestedUnitRef);
  }

  if (normalized.unitId) {
    // Relectura con bloqueo compartido: una baja concurrente de la unidad no
    // puede colarse entre el snapshot del lote y el alta del localizador.
    const lockedUnitRes = await client.query<UnitRow>(
      `SELECT id, code, plate, is_active
         FROM units
        WHERE id = $1
        FOR SHARE`,
      [normalized.unitId],
    );
    const lockedUnit = lockedUnitRes.rows[0];
    if (!lockedUnit || !lockedUnit.is_active) {
      return rejected(rowIndex, normalized, 'UNIT_NOT_ACTIVE', unitRef(lockedUnit));
    }
    units.map.set(lockedUnit.id, lockedUnit);
  }

  const existing = await existingDeviceByImei(client, normalized.imei);
  const existingOutcome = classifyExisting(
    rowIndex,
    normalized,
    existing,
    requestedUnit,
    normalized.unitId,
  );
  if (existingOutcome) return existingOutcome;

  const iccidRes = await client.query<{ id: string }>(
    `SELECT id FROM devices WHERE iccid = $1 LIMIT 1`,
    [normalized.iccid],
  );
  if (iccidRes.rows[0]) {
    return rejected(rowIndex, normalized, 'ICCID_DUPLICATE', requestedUnitRef);
  }

  if (normalized.unitId) {
    const linkedRes = await client.query<{ id: string }>(
      `SELECT id FROM device_links
        WHERE unit_id = $1 AND unlinked_at IS NULL
        LIMIT 1`,
      [normalized.unitId],
    );
    if (linkedRes.rows[0]) {
      return rejected(rowIndex, normalized, 'UNIT_ALREADY_LINKED', requestedUnitRef);
    }
  }

  const firmware = normalized.firmware!;
  const simStatus = normalized.simStatus!;
  const inserted = await client.query<{ id: string }>(
    `INSERT INTO devices (
       imei, unit_id, is_active, iccid, model, variant, firmware,
       firmware_recorded_by, firmware_recorded_at, sim_status,
       sim_status_updated_by, sim_status_updated_at,
       imei_capture_source, iccid_capture_source, manual_exception,
       manual_exception_confirmed_at, label_confirmed, registered_by
     )
     VALUES (
       $1, $2, true, $3, $11, 'MCIB0', $4,
       $5, now(), $6,
       $5, now(),
       $7, $8, $9,
       CASE WHEN $9 THEN now() ELSE NULL END, $10, $5
     )
     RETURNING id`,
    [
      normalized.imei,
      normalized.unitId,
      normalized.iccid,
      firmware,
      actor.id,
      simStatus,
      normalized.imeiSource,
      normalized.iccidSource,
      normalized.manualException,
      normalized.labelConfirmed,
      normalized.model,
    ],
  );
  const deviceId = inserted.rows[0]!.id;

  await client.query(
    `INSERT INTO device_traccar_sync (device_id, status, attempts)
     VALUES ($1, 'pendiente', 0)`,
    [deviceId],
  );

  await client.query(
    `INSERT INTO device_firmware_changes (
       device_id, previous_firmware, new_firmware, reason, actor_id
     ) VALUES ($1, NULL, $2, 'Alta por lote', $3)`,
    [deviceId, firmware, actor.id],
  );
  await client.query(
    `INSERT INTO device_sim_changes (
       device_id, previous_sim_status, new_sim_status, actor_id
     ) VALUES ($1, NULL, $2, $3)`,
    [deviceId, simStatus, actor.id],
  );

  if (normalized.unitId) {
    await client.query(
      `INSERT INTO device_links (device_id, unit_id, linked_by)
       VALUES ($1, $2, $3)`,
      [deviceId, normalized.unitId, actor.id],
    );
  }

  return {
    result: makeResult(
      rowIndex,
      normalized,
      'aceptada',
      null,
      null,
      deviceId,
      requestedUnitRef,
    ),
    normalized,
    unitForAudit: normalized.unitId,
  };
}

function isPgErrorWithCode(err: unknown): err is { code: string; constraint?: string } {
  return (
    typeof err === 'object' &&
    err !== null &&
    typeof (err as { code?: unknown }).code === 'string'
  );
}

async function classifyConflict(
  client: PoolClient,
  rowIndex: number,
  row: DeviceIntakeRowRequest,
  err: { code: string; constraint?: string },
  units: UnitsContext,
): Promise<RowOutcome> {
  const normalized = normalizeIntakeRow(row);
  const requestedUnit = normalized.unitId ? units.map.get(normalized.unitId) : undefined;
  const requestedUnitRef = unitRef(requestedUnit);
  const constraint = err.constraint ?? '';

  switch (constraint) {
    case 'devices_imei_uidx': {
      const existing = await existingDeviceByImei(client, normalized.imei);
      const outcome = classifyExisting(
        rowIndex,
        normalized,
        existing,
        requestedUnit,
        normalized.unitId,
      );
      if (outcome) return outcome;
      return rejected(rowIndex, normalized, 'IMEI_DUPLICATE', requestedUnitRef);
    }
    case 'devices_iccid_uidx':
      return rejected(rowIndex, normalized, 'ICCID_DUPLICATE', requestedUnitRef);
    case 'device_links_active_unit_uidx':
      return rejected(rowIndex, normalized, 'UNIT_ALREADY_LINKED', requestedUnitRef);
    case 'device_links_active_device_uidx': {
      const existing = await existingDeviceByImei(client, normalized.imei);
      const outcome = classifyExisting(
        rowIndex,
        normalized,
        existing,
        requestedUnit,
        normalized.unitId,
      );
      if (outcome) return outcome;
      throw err;
    }
    default:
      throw err;
  }
}

export async function createIntakeBatch(
  pool: Pool,
  actor: AuthUser,
  request: DeviceIntakeRequest,
): Promise<DeviceIntakeBatchResult> {
  return withTransaction(pool, async (client) => {
    const unitsRes = await client.query<UnitRow>(
      `SELECT id, code, plate, is_active FROM units`,
    );
    const units: UnitsContext = {
      map: new Map(unitsRes.rows.map((unit) => [unit.id, unit])),
    };

    const outcomes: RowOutcome[] = [];
    for (let rowIndex = 0; rowIndex < request.rows.length; rowIndex += 1) {
      const row = request.rows[rowIndex]!;
      const savepoint = `intake_row_${rowIndex}`;
      await client.query(`SAVEPOINT ${savepoint}`);
      try {
        const outcome = await processRow(client, rowIndex, row, actor, units);
        await client.query(`RELEASE SAVEPOINT ${savepoint}`);
        outcomes.push(outcome);
      } catch (err) {
        await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        await client.query(`RELEASE SAVEPOINT ${savepoint}`);
        if (isPgErrorWithCode(err) && err.code === '23505') {
          const outcome = await classifyConflict(client, rowIndex, row, err, units);
          outcomes.push(outcome);
        } else {
          throw err;
        }
      }
    }

    const accepted = outcomes.filter((entry) => entry.result.status === 'aceptada').length;
    const rejectedCount = outcomes.filter((entry) => entry.result.status === 'rechazada').length;
    const existingCount = outcomes.filter((entry) => entry.result.status === 'existente').length;

    const batchRes = await client.query<{ id: string; created_at: Date }>(
      `INSERT INTO device_intake_batches (
         created_by, row_count, accepted_count, rejected_count, existing_count
       ) VALUES ($1, $2, $3, $4, $5)
       RETURNING id, created_at`,
      [actor.id, request.rows.length, accepted, rejectedCount, existingCount],
    );
    const batch = batchRes.rows[0]!;

    for (let rowIndex = 0; rowIndex < request.rows.length; rowIndex += 1) {
      const outcome = outcomes[rowIndex]!;
      const normalized = outcome.normalized;
      await client.query(
        `INSERT INTO device_intake_rows (
           batch_id, row_index, imei, iccid, imei_capture_source,
           iccid_capture_source, manual_confirmed, model, variant_confirmed,
           label_confirmed, firmware, sim_status, unit_id, status,
           reason_code, reason_text, device_id
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $8, $9,
           $10, $11, $12, $13, $14,
           $15, $16, $17
         )`,
        [
          batch.id,
          rowIndex,
          normalized.imei,
          normalized.iccid,
          normalized.imeiSource,
          normalized.iccidSource,
          normalized.manualConfirmed,
          outcome.result.status === 'rechazada' ? null : normalized.model,
          normalized.variantConfirmed,
          normalized.labelConfirmed,
          normalized.firmware,
          normalized.simStatus,
          outcome.unitForAudit,
          outcome.result.status,
          outcome.result.reasonCode,
          outcome.result.reasonText,
          outcome.result.deviceId,
        ],
      );
    }

    return {
      batchId: batch.id,
      createdAt: isoRequired(batch.created_at),
      actor: { id: actor.id, fullName: actor.fullName },
      counts: {
        accepted,
        rejected: rejectedCount,
        existing: existingCount,
      },
      rows: outcomes.map((entry) => entry.result),
    };
  });
}
