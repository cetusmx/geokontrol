import type { DeviceGatePhase, DeviceSettings } from '@geokontrol/core';
import {
  DEVICE_VERIFY_CITY_RADIUS_DEFAULT_KM,
  DEVICE_VERIFY_CITY_RADIUS_MAX_KM,
  DEVICE_VERIFY_CITY_RADIUS_MIN_KM,
} from '@geokontrol/core';
import { iso, type Queryable } from './shared.js';

interface DeviceSettingsRow {
  day_close_time: string | null;
  device_city_radius_km: number | string | null;
  device_gate_phase: string | null;
  telemetry_settings_updated_at: Date | null;
  updated_by_name: string | null;
}

const DEFAULT_CLOSE_TIME = '20:00';

function closeTimeOr(value: string | null): string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
    ? value
    : DEFAULT_CLOSE_TIME;
}

function radiusOr(value: number | string | null | undefined): number {
  const parsed = value === null || value === undefined ? NaN : Number(value);
  if (!Number.isFinite(parsed) || parsed < DEVICE_VERIFY_CITY_RADIUS_MIN_KM) {
    return DEVICE_VERIFY_CITY_RADIUS_DEFAULT_KM;
  }
  return Math.min(Math.round(parsed), DEVICE_VERIFY_CITY_RADIUS_MAX_KM);
}

function gatePhaseOr(value: string | null | undefined): DeviceGatePhase {
  return value === 'fase_2_plus' ? 'fase_2_plus' : 'fase_1';
}

/**
 * Lectura de solo lectura de la configuración operativa que E07 consume
 * (AD-76). E07 nunca escribe `company_settings`: la hora de cierre es la única
 * columna `corralon_expected_arrival` y el radio y la fase son aditivos.
 */
export async function loadDeviceSettingsWithDb(
  db: Queryable,
  appTimezone: string,
): Promise<DeviceSettings> {
  const res = await db.query<DeviceSettingsRow>(
    `SELECT to_char(c.corralon_expected_arrival, 'HH24:MI') AS day_close_time,
            c.device_city_radius_km,
            c.device_gate_phase,
            c.telemetry_settings_updated_at,
            u.full_name AS updated_by_name
       FROM company_settings c
       LEFT JOIN users u ON u.id = c.telemetry_settings_updated_by
      WHERE c.id = 1`,
  );
  const row = res.rows[0];
  if (!row) {
    return {
      dayCloseTime: DEFAULT_CLOSE_TIME,
      timezone: appTimezone,
      cityRadiusKm: DEVICE_VERIFY_CITY_RADIUS_DEFAULT_KM,
      gatePhase: 'fase_1',
      updatedAt: null,
      updatedByName: null,
    };
  }
  return {
    dayCloseTime: closeTimeOr(row.day_close_time),
    timezone: appTimezone,
    cityRadiusKm: radiusOr(row.device_city_radius_km),
    gatePhase: gatePhaseOr(row.device_gate_phase),
    updatedAt: iso(row.telemetry_settings_updated_at),
    updatedByName: row.updated_by_name ?? null,
  };
}
