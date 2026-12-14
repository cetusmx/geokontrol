import {
  VERDICT_MIN_COVERAGE_DEFAULT,
  VERDICT_RECONCILIATION_HOURS_DEFAULT,
} from '@geokontrol/core';
import type { TelemetryQueryable } from './normalize.js';

/**
 * Lector único de los seis parámetros del seguimiento (`AD-39`, REQ-01 de
 * `story-refactor-lector-unico-de-ajustes`).
 *
 * Es el único lugar donde se consultan las seis columnas de `company_settings`
 * para decidir comportamiento; la pantalla de administración queda fuera y
 * conserva su propio acceso. La política de respaldo es por campo: corredor,
 * radio de parada, cobertura mínima y horas de reconciliación exigen un número
 * finito mayor que cero; la tolerancia del corralón admite 0 («sin tolerancia»)
 * porque su `CHECK` es 0..720; la hora esperada exige `HH:MM` de 00:00 a 23:59.
 */
export interface TrackingSettings {
  corridorWidthM: number;
  stopRadiusM: number;
  corralonExpectedArrival: string;
  corralonToleranceMinutes: number;
  verdictMinCoverage: number;
  verdictReconciliationHours: number;
}

interface TrackingSettingsRow {
  telemetry_corridor_width_m: number | string | null;
  telemetry_stop_radius_m: number | string | null;
  corralon_expected_arrival: string | null;
  corralon_tolerance_minutes: number | string | null;
  verdict_min_coverage: number | string | null;
  verdict_reconciliation_hours: number | string | null;
}

/** Valores por defecto del contrato; coinciden con la siembra de la migración. */
const DEFAULTS: TrackingSettings = {
  corridorWidthM: 500,
  stopRadiusM: 150,
  corralonExpectedArrival: '20:00',
  corralonToleranceMinutes: 90,
  verdictMinCoverage: VERDICT_MIN_COVERAGE_DEFAULT,
  verdictReconciliationHours: VERDICT_RECONCILIATION_HOURS_DEFAULT,
};

/**
 * Acepta `HH:MM` o el texto completo de `TIME` con segundos en cero. Un
 * segundo distinto de cero no cabe en el contrato `HH:MM` y cae al defecto en
 * vez de truncarse en silencio.
 */
const ARRIVAL_HHMM = /^([01]\d|2[0-3]):[0-5]\d(?::00)?$/;

function parseFinite(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function positiveOr(value: number | string | null | undefined, fallback: number): number {
  const parsed = parseFinite(value);
  return parsed !== null && parsed > 0 ? parsed : fallback;
}

function nonNegativeOr(value: number | string | null | undefined, fallback: number): number {
  const parsed = parseFinite(value);
  return parsed !== null && parsed >= 0 ? parsed : fallback;
}

function arrivalOr(value: string | null | undefined, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const match = ARRIVAL_HHMM.exec(value);
  return match ? value.slice(0, 5) : fallback;
}

export async function loadTrackingSettings(
  client: TelemetryQueryable,
): Promise<TrackingSettings> {
  const res = await client.query<TrackingSettingsRow>(
    `SELECT telemetry_corridor_width_m,
            telemetry_stop_radius_m,
            to_char(corralon_expected_arrival, 'HH24:MI:SS') AS corralon_expected_arrival,
            corralon_tolerance_minutes,
            verdict_min_coverage,
            verdict_reconciliation_hours
       FROM company_settings
      WHERE id = 1`,
  );
  const row = res.rows[0];
  if (!row) return { ...DEFAULTS };
  return {
    corridorWidthM: positiveOr(row.telemetry_corridor_width_m, DEFAULTS.corridorWidthM),
    stopRadiusM: positiveOr(row.telemetry_stop_radius_m, DEFAULTS.stopRadiusM),
    corralonExpectedArrival: arrivalOr(
      row.corralon_expected_arrival,
      DEFAULTS.corralonExpectedArrival,
    ),
    corralonToleranceMinutes: nonNegativeOr(
      row.corralon_tolerance_minutes,
      DEFAULTS.corralonToleranceMinutes,
    ),
    verdictMinCoverage: positiveOr(row.verdict_min_coverage, DEFAULTS.verdictMinCoverage),
    verdictReconciliationHours: positiveOr(
      row.verdict_reconciliation_hours,
      DEFAULTS.verdictReconciliationHours,
    ),
  };
}
