import type { Pool } from 'pg';
import {
  AppError,
  ERROR_CODES,
  type DeviceDetail,
  type DeviceInventoryResponse,
  type DeviceListQuery,
} from '@geokontrol/core';
import { withRepeatableReadReadOnly } from '../db.js';
import { listDevicesWithDb, loadDeviceDetailWithDb } from './shared.js';

export async function listDevices(
  pool: Pool,
  query: DeviceListQuery,
  now: Date = new Date(),
): Promise<DeviceInventoryResponse> {
  return withRepeatableReadReadOnly(pool, (client) =>
    listDevicesWithDb(client, query, now),
  );
}

export async function loadDeviceDetail(
  pool: Pool,
  deviceId: string,
  now: Date = new Date(),
): Promise<DeviceDetail> {
  const detail = await withRepeatableReadReadOnly(pool, (client) =>
    loadDeviceDetailWithDb(client, deviceId.toLowerCase(), now),
  );
  if (!detail) {
    throw new AppError(404, ERROR_CODES.DEVICE_NOT_FOUND, 'Localizador no encontrado.');
  }
  return detail;
}
