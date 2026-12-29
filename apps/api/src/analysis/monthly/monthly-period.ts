import {
  ANALYSIS_MONTHLY_DEFAULT_MIN_COMPARABLE_KM,
  ANALYSIS_MONTHLY_DEFAULT_MIN_COMPARABLE_TRIPS,
  ANALYSIS_MONTHLY_METHOD_NOTE,
  ANALYSIS_MONTHLY_TRACKER_DEFINITION_CODE,
  ANALYSIS_MONTHLY_TRACKER_DEFINITION_STATUS,
  ANALYSIS_MONTHLY_TRACKER_DEFINITION_TEXT,
  computeAnalysisRetention,
  type AnalysisRetention,
  type MonthlyCloseReason,
  type MonthlyPeriodMeta,
  type MonthlyPeriodStatus,
} from '@geokontrol/core';
import {
  currentMonthLocal,
  lastDayOfMonth,
  monthBoundsLocal,
  parseMonth,
  periodMonthDate,
  retentionStartMonth,
} from '@geokontrol/analysis';
import type { DbClient } from '../../db.js';
import { iso, validationError } from './serialization.js';

export interface MonthlySettings {
  verdictReconciliationHours: number;
  minComparableTrips: number;
  minComparableKm: number;
}

export async function loadMonthlySettings(db: DbClient): Promise<MonthlySettings> {
  const res = await db.query<{
    verdict_reconciliation_hours: number | string | null;
    monthly_min_comparable_trips: number | string | null;
    monthly_min_comparable_km: number | string | null;
  }>(
    `SELECT verdict_reconciliation_hours,
            monthly_min_comparable_trips,
            monthly_min_comparable_km
       FROM company_settings
      WHERE id = 1`,
  );
  const row = res.rows[0];
  const hoursRaw = row?.verdict_reconciliation_hours;
  const tripsRaw = row?.monthly_min_comparable_trips;
  const kmRaw = row?.monthly_min_comparable_km;
  const hours = hoursRaw === null || hoursRaw === undefined ? Number.NaN : Number(hoursRaw);
  const trips = tripsRaw === null || tripsRaw === undefined ? Number.NaN : Number(tripsRaw);
  const km = kmRaw === null || kmRaw === undefined ? Number.NaN : Number(kmRaw);
  return {
    verdictReconciliationHours:
      Number.isFinite(hours) && hours >= 1 ? Math.trunc(hours) : 72,
    minComparableTrips:
      Number.isFinite(trips) && trips >= 1
        ? Math.trunc(trips)
        : ANALYSIS_MONTHLY_DEFAULT_MIN_COMPARABLE_TRIPS,
    minComparableKm:
      Number.isFinite(km) && km >= 0
        ? km
        : ANALYSIS_MONTHLY_DEFAULT_MIN_COMPARABLE_KM,
  };
}

export async function loadLastClosedMonth(db: DbClient): Promise<string | null> {
  const res = await db.query<{ month: string | null }>(
    `SELECT to_char(max(period_month), 'YYYY-MM') AS month
       FROM analysis_monthly_reports`,
  );
  return res.rows[0]?.month ?? null;
}

export function validateExplicitMonth(
  raw: string | undefined,
  options: {
    now: Date;
    timezone: string;
    env?: Record<string, string | undefined>;
  },
): string {
  const month = (raw ?? '').trim();
  let valid = true;
  try {
    parseMonth(month);
  } catch {
    valid = false;
  }
  if (!valid) {
    const message = 'El mes debe tener formato YYYY-MM.';
    throw validationError({ month: [message] }, message);
  }
  const current = currentMonthLocal(options.now, options.timezone);
  if (month > current) {
    const message = 'El mes no puede ser futuro.';
    throw validationError({ month: [message] }, message);
  }
  const retention = computeAnalysisRetention(
    options.now,
    options.timezone,
    options.env ?? process.env,
  );
  const startMonth = retention.startDate.slice(0, 7);
  if (month < startMonth) {
    const period = retention.months === 36 ? '3 años' : `${retention.months} meses`;
    const message = `El mes está fuera de la retención de ${period}. Puedes consultar desde ${startMonth}.`;
    throw validationError({ month: [message] }, message);
  }
  return month;
}

export async function resolveEffectiveMonth(
  db: DbClient,
  raw: string | undefined,
  options: {
    now: Date;
    timezone: string;
    env?: Record<string, string | undefined>;
  },
): Promise<{ month: string; lastClosedMonth: string | null }> {
  const lastClosedMonth = await loadLastClosedMonth(db);
  if (raw !== undefined) {
    const month = validateExplicitMonth(raw, options);
    return { month, lastClosedMonth };
  }
  const current = currentMonthLocal(options.now, options.timezone);
  const retentionStart = computeAnalysisRetention(
    options.now,
    options.timezone,
    options.env ?? process.env,
  ).startDate.slice(0, 7);
  const month =
    lastClosedMonth !== null && lastClosedMonth >= retentionStart
      ? lastClosedMonth
      : current;
  validateExplicitMonth(month, options);
  return { month, lastClosedMonth };
}

export interface MonthlyReportRow {
  id: string;
  period_month: string;
  generated_at: Date | string;
  closed_at: Date | string;
  close_reason: MonthlyCloseReason;
  timezone: string;
  reconciliation_hours: number | string;
  min_comparable_trips: number | string;
  min_comparable_km: number | string;
  calculator_version: number | string;
  tracker_definition_code: string;
  tracker_definition_status: 'propuesta_pendiente' | 'aprobada';
  method_note: string;
  empty: boolean;
  source_snapshot: unknown;
  coverage: unknown;
  fleet_context: unknown;
  fleet_metrics: unknown;
  unit_coverage: unknown;
  out_of_period: unknown;
}

export async function loadReportRow(
  db: DbClient,
  month: string,
): Promise<MonthlyReportRow | null> {
  const res = await db.query<MonthlyReportRow>(
    `SELECT id,
            to_char(period_month, 'YYYY-MM') AS period_month,
            generated_at,
            closed_at,
            close_reason,
            timezone,
            reconciliation_hours,
            min_comparable_trips,
            min_comparable_km,
            calculator_version,
            tracker_definition_code,
            tracker_definition_status,
            method_note,
            empty,
            source_snapshot,
            coverage,
            fleet_context,
            fleet_metrics,
            unit_coverage,
            out_of_period
       FROM analysis_monthly_reports
      WHERE period_month = $1::date`,
    [periodMonthDate(month)],
  );
  return res.rows[0] ?? null;
}

export function buildPeriodMeta(options: {
  month: string;
  report: MonthlyReportRow | null;
  settings: MonthlySettings;
  retention: AnalysisRetention;
  lastClosedMonth: string | null;
  now: Date;
  timezone: string;
}): MonthlyPeriodMeta {
  const { month, report, settings, retention, lastClosedMonth, now, timezone } = options;
  const effectiveTimezone = report?.timezone ?? timezone;
  const effectiveHours = report
    ? Number(report.reconciliation_hours)
    : settings.verdictReconciliationHours;
  const bounds = monthBoundsLocal(month, effectiveTimezone, effectiveHours);
  const status: MonthlyPeriodStatus = report ? 'cerrado' : 'en_conciliacion';
  const thresholds = report
    ? {
        minComparableTrips: Number(report.min_comparable_trips),
        minComparableKm: Number(report.min_comparable_km).toFixed(1),
      }
    : {
        minComparableTrips: settings.minComparableTrips,
        minComparableKm: settings.minComparableKm.toFixed(1),
      };
  return {
    month,
    periodStartDate: bounds.periodStartDate,
    periodEndDate: lastDayOfMonth(month),
    timezone: effectiveTimezone,
    status,
    generatedAt: report ? iso(report.generated_at) : null,
    closedAt: report ? iso(report.closed_at) : null,
    closeReason: report ? report.close_reason : null,
    closeDeadlineAt: bounds.closeDeadlineAt.toISOString(),
    deadlinePassed: now.getTime() >= bounds.closeDeadlineAt.getTime(),
    reconciliationHours: effectiveHours,
    thresholds,
    retention,
    retentionStartMonth: retention.startDate.slice(0, 7),
    lastClosedMonth,
    reportId: report?.id ?? null,
    calculatorVersion: report ? Number(report.calculator_version) : null,
    methodNote: report?.method_note ?? ANALYSIS_MONTHLY_METHOD_NOTE,
    trackerDefinition: {
      code: (report?.tracker_definition_code ??
        ANALYSIS_MONTHLY_TRACKER_DEFINITION_CODE) as MonthlyPeriodMeta['trackerDefinition']['code'],
      status: report?.tracker_definition_status ?? ANALYSIS_MONTHLY_TRACKER_DEFINITION_STATUS,
      text: ANALYSIS_MONTHLY_TRACKER_DEFINITION_TEXT,
    },
  };
}

export function computeRetentionForOptions(options: {
  now: Date;
  timezone: string;
  env?: Record<string, string | undefined>;
}): AnalysisRetention {
  return computeAnalysisRetention(options.now, options.timezone, options.env ?? process.env);
}

export function assertRetentionMonth(month: string, retention: AnalysisRetention): void {
  const startMonth = retention.startDate.slice(0, 7);
  if (month < startMonth) {
    const period = retention.months === 36 ? '3 años' : `${retention.months} meses`;
    const message = `El mes está fuera de la retención de ${period}. Puedes consultar desde ${startMonth}.`;
    throw validationError({ month: [message] }, message);
  }
}

export function retentionStartMonthFromOptions(options: {
  now: Date;
  timezone: string;
  env?: Record<string, string | undefined>;
}): string {
  return retentionStartMonth(options.now, options.timezone, options.env ?? process.env);
}
