import type { Pool, PoolClient } from 'pg';
import {
  AppError,
  ERROR_CODES,
  type AuthUser,
  type DeviceConfirmRequest,
  type DeviceLinkRequest,
  type DeviceReplaceRequest,
  type UpdateFirmwareRequest,
  type UpdateSimRequest,
} from '@geokontrol/core';
import { withTransaction } from '../db.js';
import { loadDeviceDetailWithDb, type UnitRow } from './shared.js';

interface LockedDeviceRow {
  id: string;
  imei: string;
  is_active: boolean;
  unit_id: string | null;
  firmware: string | null;
  sim_status: string | null;
}

interface ActiveLinkRow {
  id: string;
  device_id: string;
  unit_id: string;
}

async function lockDevice(client: PoolClient, deviceId: string): Promise<LockedDeviceRow> {
  const res = await client.query<LockedDeviceRow>(
    `SELECT id, imei, is_active, unit_id, firmware, sim_status
       FROM devices
      WHERE id = $1
      FOR UPDATE`,
    [deviceId],
  );
  const device = res.rows[0];
  if (!device) {
    throw new AppError(404, ERROR_CODES.DEVICE_NOT_FOUND, 'Localizador no encontrado.');
  }
  return device;
}

async function lockActiveUnit(client: PoolClient, unitId: string): Promise<UnitRow> {
  const res = await client.query<UnitRow>(
    `SELECT id, code, plate, is_active
       FROM units
      WHERE id = $1
      FOR UPDATE`,
    [unitId],
  );
  const unit = res.rows[0];
  if (!unit || !unit.is_active) {
    throw new AppError(
      409,
      ERROR_CODES.DEVICE_UNIT_NOT_ACTIVE,
      'La unidad seleccionada no está activa.',
    );
  }
  return unit;
}

async function activeLinkByDevice(
  client: PoolClient,
  deviceId: string,
): Promise<ActiveLinkRow | undefined> {
  const res = await client.query<ActiveLinkRow>(
    `SELECT id, device_id, unit_id
       FROM device_links
      WHERE device_id = $1 AND unlinked_at IS NULL
      FOR UPDATE`,
    [deviceId],
  );
  return res.rows[0];
}

async function activeLinkByUnit(
  client: PoolClient,
  unitId: string,
): Promise<ActiveLinkRow | undefined> {
  const res = await client.query<ActiveLinkRow>(
    `SELECT id, device_id, unit_id
       FROM device_links
      WHERE unit_id = $1 AND unlinked_at IS NULL
      FOR UPDATE`,
    [unitId],
  );
  return res.rows[0];
}

async function closeLink(
  client: PoolClient,
  linkId: string,
  actorId: string,
  closeReason: 'reasignacion' | 'repuesto' | 'baja_vinculo' | 'baja_localizador',
  replacedByDeviceId: string | null = null,
): Promise<void> {
  await client.query(
    `UPDATE device_links
        SET unlinked_at = now(),
            unlinked_by = $2,
            close_reason = $3,
            replaced_by_device_id = $4
      WHERE id = $1 AND unlinked_at IS NULL`,
    [linkId, actorId, closeReason, replacedByDeviceId],
  );
}

/**
 * Un borrador de verificación sin firmar pertenece a la unidad donde se inició;
 * si el localizador cambia de unidad (o queda como refacción), el borrador y
 * sus fotos aún no bloqueadas se descartan para que la unidad nueva no herede
 * evidencia de la anterior (AD-74).
 */
async function discardUnsignedInstallation(client: PoolClient, deviceId: string): Promise<void> {
  const res = await client.query<{ id: string }>(
    `SELECT id
       FROM device_installations
      WHERE device_id = $1 AND signed_at IS NULL
      FOR UPDATE`,
    [deviceId],
  );
  const installation = res.rows[0];
  if (!installation) return;
  await client.query(
    `DELETE FROM device_installation_photos
      WHERE installation_id = $1 AND locked_at IS NULL`,
    [installation.id],
  );
  await client.query(`DELETE FROM device_installations WHERE id = $1`, [installation.id]);
}

async function detailAfterMutation(client: PoolClient, deviceId: string) {
  const detail = await loadDeviceDetailWithDb(client, deviceId, new Date());
  if (!detail) {
    throw new AppError(404, ERROR_CODES.DEVICE_NOT_FOUND, 'Localizador no encontrado.');
  }
  return detail;
}

function isDeadlock(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: unknown }).code === '40P01'
  );
}

/** Reintenta una transacción de vínculo si PostgreSQL elige abortar por deadlock. */
async function withLinkTransaction<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await withTransaction(pool, fn);
    } catch (err) {
      if (isDeadlock(err) && attempt < 2) continue;
      throw err;
    }
  }
  throw new AppError(
    409,
    ERROR_CODES.DEVICE_CONFIRMATION_REQUIRED,
    'No se pudo completar el vínculo por concurrencia; intenta de nuevo.',
  );
}

export async function linkDevice(
  pool: Pool,
  actor: AuthUser,
  deviceId: string,
  request: DeviceLinkRequest,
) {
  const id = deviceId.toLowerCase();
  const targetUnitId = request.unitId.toLowerCase();
  return withLinkTransaction(pool, async (client) => {
    const device = await lockDevice(client, id);
    if (!device.is_active) {
      throw new AppError(409, ERROR_CODES.DEVICE_INACTIVE, 'El localizador está inactivo.');
    }

    const targetUnit = await lockActiveUnit(client, targetUnitId);
    const currentLink = await activeLinkByDevice(client, id);
    const targetLink = await activeLinkByUnit(client, targetUnitId);

    if (currentLink && currentLink.unit_id === targetUnitId) {
      return detailAfterMutation(client, id);
    }

    const needsConfirmation =
      (currentLink !== undefined && currentLink.unit_id !== targetUnitId) ||
      (targetLink !== undefined && targetLink.device_id !== id);
    if (needsConfirmation && !request.confirm) {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_CONFIRMATION_REQUIRED,
        'Confirma la reasignación o el reemplazo del localizador en la unidad destino.',
      );
    }

    if (currentLink) {
      await closeLink(client, currentLink.id, actor.id, 'reasignacion');
    }
    if (targetLink) {
      await closeLink(client, targetLink.id, actor.id, 'repuesto', id);
      await client.query(
        `UPDATE devices SET unit_id = NULL, updated_at = now() WHERE id = $1`,
        [targetLink.device_id],
      );
    }

    await client.query(
      `INSERT INTO device_links (
         device_id, unit_id, linked_by, replaced_device_id
       ) VALUES ($1, $2, $3, $4)`,
      [id, targetUnit.id, actor.id, targetLink ? targetLink.device_id : null],
    );
    await client.query(
      `UPDATE devices SET unit_id = $2, updated_at = now() WHERE id = $1`,
      [id, targetUnitId],
    );
    await discardUnsignedInstallation(client, id);
    if (targetLink) {
      await discardUnsignedInstallation(client, targetLink.device_id);
    }

    return detailAfterMutation(client, id);
  });
}

export async function replaceDevice(
  pool: Pool,
  actor: AuthUser,
  deviceId: string,
  request: DeviceReplaceRequest,
) {
  const oldId = deviceId.toLowerCase();
  const replacementId = request.replacementDeviceId.toLowerCase();
  return withLinkTransaction(pool, async (client) => {
    const oldDevice = await lockDevice(client, oldId);
    if (!oldDevice.is_active) {
      throw new AppError(409, ERROR_CODES.DEVICE_INACTIVE, 'El localizador está inactivo.');
    }
    if (oldId === replacementId) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Datos de entrada inválidos.', {
        replacementDeviceId: ['El localizador de repuesto debe ser distinto del vigente.'],
      });
    }
    const replacement = await lockDevice(client, replacementId);
    if (!replacement.is_active) {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_INACTIVE,
        'El localizador de repuesto está inactivo.',
      );
    }
    const oldLink = await activeLinkByDevice(client, oldId);
    if (!oldLink) {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_NOT_LINKED,
        'El localizador no tiene un vínculo vigente.',
      );
    }
    if (!request.confirm) {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_CONFIRMATION_REQUIRED,
        'Confirma el reemplazo por repuesto en la unidad.',
      );
    }
    const unit = await lockActiveUnit(client, oldLink.unit_id);
    const replacementLink = await activeLinkByDevice(client, replacementId);
    if (replacementLink) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Datos de entrada inválidos.', {
        replacementDeviceId: [
          'El localizador de repuesto debe estar activo y sin unidad vigente.',
        ],
      });
    }

    await closeLink(client, oldLink.id, actor.id, 'repuesto', replacementId);
    await client.query(
      `INSERT INTO device_links (
         device_id, unit_id, linked_by, replaced_device_id
       ) VALUES ($1, $2, $3, $4)`,
      [replacementId, unit.id, actor.id, oldId],
    );
    await client.query(
      `UPDATE devices SET unit_id = NULL, updated_at = now() WHERE id = $1`,
      [oldId],
    );
    await client.query(
      `UPDATE devices SET unit_id = $2, updated_at = now() WHERE id = $1`,
      [replacementId, unit.id],
    );
    await discardUnsignedInstallation(client, oldId);
    await discardUnsignedInstallation(client, replacementId);

    return detailAfterMutation(client, oldId);
  });
}

export async function unlinkDevice(
  pool: Pool,
  actor: AuthUser,
  deviceId: string,
  request: DeviceConfirmRequest,
) {
  const id = deviceId.toLowerCase();
  return withTransaction(pool, async (client) => {
    const device = await lockDevice(client, id);
    const activeLink = await activeLinkByDevice(client, id);
    if (!activeLink) {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_NOT_LINKED,
        'El localizador no tiene un vínculo vigente.',
      );
    }
    if (!request.confirm) {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_CONFIRMATION_REQUIRED,
        'Confirma la baja del vínculo.',
      );
    }
    await closeLink(client, activeLink.id, actor.id, 'baja_vinculo');
    await client.query(
      `UPDATE devices SET unit_id = NULL, updated_at = now() WHERE id = $1`,
      [device.id],
    );
    await discardUnsignedInstallation(client, device.id);
    return detailAfterMutation(client, device.id);
  });
}

export async function deactivateDevice(
  pool: Pool,
  actor: AuthUser,
  deviceId: string,
  request: DeviceConfirmRequest,
) {
  const id = deviceId.toLowerCase();
  return withTransaction(pool, async (client) => {
    const device = await lockDevice(client, id);
    if (!device.is_active) {
      throw new AppError(409, ERROR_CODES.DEVICE_INACTIVE, 'El localizador ya está inactivo.');
    }
    if (!request.confirm) {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_CONFIRMATION_REQUIRED,
        'Confirma la baja del localizador.',
      );
    }
    const activeLink = await activeLinkByDevice(client, id);
    if (activeLink) {
      await closeLink(client, activeLink.id, actor.id, 'baja_localizador');
    }
    await client.query(
      `UPDATE devices
          SET is_active = false,
              unit_id = NULL,
              deactivated_by = $2,
              deactivated_at = now(),
              updated_at = now()
        WHERE id = $1`,
      [device.id, actor.id],
    );
    await discardUnsignedInstallation(client, device.id);
    return detailAfterMutation(client, device.id);
  });
}

export async function updateDeviceFirmware(
  pool: Pool,
  actor: AuthUser,
  deviceId: string,
  request: UpdateFirmwareRequest,
) {
  const id = deviceId.toLowerCase();
  return withTransaction(pool, async (client) => {
    const device = await lockDevice(client, id);
    if (!device.is_active) {
      throw new AppError(409, ERROR_CODES.DEVICE_INACTIVE, 'El localizador está inactivo.');
    }
    if (device.firmware === request.firmware) {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_NO_CHANGE,
        'El firmware registrado ya es esa versión.',
      );
    }
    await client.query(
      `INSERT INTO device_firmware_changes (
         device_id, previous_firmware, new_firmware, reason, actor_id
       ) VALUES ($1, $2, $3, $4, $5)`,
      [device.id, device.firmware, request.firmware, request.reason, actor.id],
    );
    await client.query(
      `UPDATE devices
          SET firmware = $2,
              firmware_recorded_by = $3,
              firmware_recorded_at = now(),
              updated_at = now()
        WHERE id = $1`,
      [device.id, request.firmware, actor.id],
    );
    return detailAfterMutation(client, device.id);
  });
}

export async function updateDeviceSim(
  pool: Pool,
  actor: AuthUser,
  deviceId: string,
  request: UpdateSimRequest,
) {
  const id = deviceId.toLowerCase();
  return withTransaction(pool, async (client) => {
    const device = await lockDevice(client, id);
    if (!device.is_active) {
      throw new AppError(409, ERROR_CODES.DEVICE_INACTIVE, 'El localizador está inactivo.');
    }
    if (device.sim_status === request.simStatus) {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_NO_CHANGE,
        'El estado de SIM registrado ya es ese valor.',
      );
    }
    await client.query(
      `INSERT INTO device_sim_changes (
         device_id, previous_sim_status, new_sim_status, actor_id
       ) VALUES ($1, $2, $3, $4)`,
      [device.id, device.sim_status, request.simStatus, actor.id],
    );
    await client.query(
      `UPDATE devices
          SET sim_status = $2,
              sim_status_updated_by = $3,
              sim_status_updated_at = now(),
              updated_at = now()
        WHERE id = $1`,
      [device.id, request.simStatus, actor.id],
    );
    return detailAfterMutation(client, device.id);
  });
}
