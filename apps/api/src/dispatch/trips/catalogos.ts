import {
  AppError,
  ERROR_CODES,
  type CatalogAssistant,
  type CatalogFuelStation,
  type CatalogOperator,
  type CatalogUnit,
  type CatalogWarehouse,
  type DispatchCatalogs,
} from '@geokontrol/core';
import type { DbClient } from '../../db.js';
import { DEFAULT_RESERVATION_MINUTES } from '../reservations.js';
/** Estados que mantienen la unidad tomada por el índice parcial único. */
export const OPEN_TRIP_STATUSES = ['asignado', 'en_curso'] as const;

export const STOP_SERVICE_FALLBACK_MINUTES = 15;

export interface DispatchSettings {
  center: { lat: number; lng: number } | null;
  stopServiceMinutes: number;
  reservationMinutes: number;
}

interface CompanySettingsRow {
  dist_center_lat: string | null;
  dist_center_lng: string | null;
  stop_service_minutes: number | string | null;
  dispatch_reservation_minutes: number | string | null;
}

/**
 * Configuración de despacho de la fila única de empresa (AD-1): centro de
 * distribución, tiempo de servicio por parada y plazo de reserva.
 */
export async function loadDispatchSettings(client: DbClient): Promise<DispatchSettings> {
  const res = await client.query<CompanySettingsRow>(
    `SELECT dist_center_lat,
            dist_center_lng,
            stop_service_minutes,
            dispatch_reservation_minutes
     FROM company_settings
     WHERE id = 1`,
  );
  const row = res.rows[0];
  return {
    center:
      row && row.dist_center_lat !== null && row.dist_center_lng !== null
        ? { lat: Number(row.dist_center_lat), lng: Number(row.dist_center_lng) }
        : null,
    stopServiceMinutes:
      row?.stop_service_minutes === null || row?.stop_service_minutes === undefined
        ? STOP_SERVICE_FALLBACK_MINUTES
        : Number(row.stop_service_minutes),
    reservationMinutes:
      row?.dispatch_reservation_minutes === null ||
      row?.dispatch_reservation_minutes === undefined
        ? DEFAULT_RESERVATION_MINUTES
        : Number(row.dispatch_reservation_minutes),
  };
}

export async function requireCenter(client: DbClient): Promise<{ lat: number; lng: number }> {
  const settings = await loadDispatchSettings(client);
  if (!settings.center) {
    throw new AppError(
      409,
      ERROR_CODES.DISTRIBUTION_CENTER_NOT_CONFIGURED,
      'El centro de distribución no está configurado.',
    );
  }
  return settings.center;
}

/**
 * Una sola llamada devuelve las cinco listas activas y los dos parámetros del
 * despacho (E02-REQ-18, E02-REQ-52).
 */
export async function loadCatalogs(client: DbClient): Promise<DispatchCatalogs> {
  const unitsRes = await client.query<{
    id: string;
    code: string;
    plate: string | null;
    is_active: boolean;
  }>(
    `SELECT id, code, plate, is_active
     FROM units
     WHERE is_active = true
     ORDER BY code ASC`,
  );
  const operatorsRes = await client.query<{
    id: string;
    full_name: string;
    phone: string | null;
    is_active: boolean;
  }>(
    `SELECT id, full_name, phone, is_active
     FROM operators
     WHERE is_active = true
     ORDER BY full_name ASC`,
  );
  const assistantsRes = await client.query<{
    id: string;
    full_name: string;
    is_active: boolean;
  }>(
    `SELECT id, full_name, is_active
     FROM assistants
     WHERE is_active = true
     ORDER BY full_name ASC`,
  );
  const fuelStationsRes = await client.query<{
    id: string;
    name: string;
    lat: string;
    lng: string;
    is_active: boolean;
  }>(
    `SELECT id, name, lat, lng, is_active
     FROM fuel_stations
     WHERE is_active = true
     ORDER BY name ASC`,
  );
  const warehousesRes = await client.query<{
    id: string;
    name: string;
    lat: string;
    lng: string;
    loading_minutes: number | string;
    is_active: boolean;
  }>(
    `SELECT id, name, lat, lng, loading_minutes, is_active
     FROM warehouses
     WHERE is_active = true
     ORDER BY name ASC`,
  );
  const settings = await loadDispatchSettings(client);

  const units: CatalogUnit[] = unitsRes.rows.map((row) => ({
    id: row.id,
    code: row.code,
    plate: row.plate,
    isActive: row.is_active,
  }));
  const operators: CatalogOperator[] = operatorsRes.rows.map((row) => ({
    id: row.id,
    fullName: row.full_name,
    phone: row.phone,
    isActive: row.is_active,
  }));
  const assistants: CatalogAssistant[] = assistantsRes.rows.map((row) => ({
    id: row.id,
    fullName: row.full_name,
    isActive: row.is_active,
  }));
  const fuelStations: CatalogFuelStation[] = fuelStationsRes.rows.map((row) => ({
    id: row.id,
    name: row.name,
    lat: Number(row.lat),
    lng: Number(row.lng),
    isActive: row.is_active,
  }));
  const warehouses: CatalogWarehouse[] = warehousesRes.rows.map((row) => ({
    id: row.id,
    name: row.name,
    lat: Number(row.lat),
    lng: Number(row.lng),
    loadingMinutes: Number(row.loading_minutes),
    isActive: row.is_active,
  }));

  return {
    units,
    operators,
    assistants,
    fuelStations,
    warehouses,
    settings: {
      stopServiceMinutes: settings.stopServiceMinutes,
      dispatchReservationMinutes: settings.reservationMinutes,
    },
  };
}
