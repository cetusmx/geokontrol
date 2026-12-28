import {
  ANALYSIS_MONTHLY_DEFAULT_MIN_COMPARABLE_KM,
  ANALYSIS_MONTHLY_DEFAULT_MIN_COMPARABLE_TRIPS,
  ANALYSIS_MONTHLY_METHOD_NOTE,
  ANALYSIS_MONTHLY_TRACKER_DEFINITION_CODE,
  ANALYSIS_MONTHLY_TRACKER_DEFINITION_STATUS,
  ANALYSIS_MONTHLY_TRACKER_DEFINITION_TEXT,
  AppError,
  ERROR_CODES,
  computeAnalysisRetention,
  type AnalysisRetention,
  type IncompleteSegmentSummary,
  type MonthlyArrivalBlock,
  type MonthlyCloseReason,
  type MonthlyConsumptionBlock,
  type MonthlyCoverage,
  type MonthlyDeviationBlock,
  type MonthlyExpectedTimeBlock,
  type MonthlyFleetContext,
  type MonthlyPeriodMeta,
  type MonthlyPeriodStatus,
  type MonthlyReason,
  type MonthlyTripFuelSnapshot,
  type MonthlyTripMetrics,
  type MonthlyTripRow,
  type MonthlyUnitComparabilityState,
  type MonthlyUnitSummary,
  type MonthlyUnitTrackerCoverage,
  type NonComparableTripRow,
} from '@geokontrol/core';
import { l100kmToKmPerL } from '@geokontrol/fuel';
import type { DbClient } from '../../db.js';
import {
  currentMonthLocal,
  lastDayOfMonth,
  monthBoundsLocal,
  parseMonth,
  periodMonthDate,
  previousMonth,
  retentionStartMonth,
  sameMonthLastYear,
} from '@geokontrol/analysis';

export function iso(value: Date | string): string {
  return new Date(value).toISOString();
}

export function isoOrNull(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function parseJsonObject(value: unknown): Record<string, unknown> {
  if (value === null || value === undefined) return {};
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function parseJsonArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function validationError(
  fields: Record<string, string[]>,
  message = 'Datos de entrada inválidos.',
): AppError {
  return new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, fields);
}

export function periodNotClosedError(): AppError {
  return new AppError(
    409,
    ERROR_CODES.MONTHLY_PERIOD_NOT_CLOSED,
    'El periodo aún está en conciliación; el informe definitivo no está disponible.',
  );
}

export function monthFromDate(value: Date | string): string {
  if (typeof value === 'string') return value.slice(0, 7);
  return value.toISOString().slice(0, 7);
}

export function periodMonthLabel(value: Date | string): string {
  const month = monthFromDate(value);
  return month;
}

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

/* ------------------------------------------------------------------ *
 * Filas y mapeo a DTO
 * ------------------------------------------------------------------ */

export interface MonthlyUnitReportRow {
  id: string;
  report_id: string;
  period_month: string;
  unit_id: string;
  unit_code: string;
  unit_plate: string | null;
  unit_is_active: boolean;
  has_tracker: boolean;
  comparability_state: MonthlyUnitComparabilityState;
  comparable: boolean;
  sample_status: 'suficiente' | 'insuficiente' | 'sin_datos';
  comparable_trips: number | string;
  total_trips: number | string;
  period_distance_km: number | string;
  has_reference: boolean;
  reference_l100km: number | string | null;
  reference_source: 'fuel_segment_comparisons' | 'units_snapshot' | 'ninguna';
  consumption: unknown;
  deviation: unknown;
  expected_time: unknown;
  arrival: unknown;
  comparisons: unknown;
  coverage: unknown;
  raw_data: unknown;
}

export interface MonthlyReportTripRow {
  id: string;
  report_id: string;
  period_month: string;
  unit_id: string;
  trip_id: string;
  trip_number: number | string;
  operational_date: string;
  trip_status: 'asignado' | 'en_curso' | 'cerrado' | 'cancelado';
  comparable: boolean;
  label: MonthlyTripRow['label'];
  reason_code: MonthlyTripRow['reasonCode'];
  reason_detail: string | null;
  is_load_only: boolean;
  delivery_stop_count: number | string;
  verdict: MonthlyTripRow['verdict'];
  verdict_frozen_at: Date | string | null;
  excluded_by: string | null;
  excluded_by_name: string | null;
  excluded_at: Date | string | null;
  exclusion_reason: string | null;
  cancelled_at: Date | string | null;
  cancel_reason: string | null;
  summary_status: MonthlyTripRow['summaryStatus'];
  summary_calculated_at: Date | string | null;
  content_frozen_at: Date | string | null;
  fuel_frozen_at: Date | string | null;
  metrics: unknown;
  fuel: unknown;
  unit_code?: string | null;
  unit_plate?: string | null;
}

export interface MonthlyReportSegmentRow {
  id: string;
  report_id: string;
  period_month: string;
  unit_id: string;
  segment_id: string;
  segment_status: 'abierto' | 'cerrado';
  opened_at: Date | string;
  closed_at: Date | string | null;
  liters: number | string | null;
  cost_mxn: number | string | null;
  completeness: 'sin_calcular' | 'completo' | 'incompleto';
  incomplete_reasons: unknown;
  reason_codes: unknown;
  frozen_at: Date | string | null;
  calculated_at: Date | string | null;
  attribution_kind: 'reparto_del_tramo';
  unit_code?: string | null;
}

function mapMetrics(raw: unknown): MonthlyTripMetrics {
  const obj = parseJsonObject(raw);
  const corridor = parseJsonObject(obj.corridor);
  const expectedTime = parseJsonObject(obj.expectedTime);
  const arrival = parseJsonObject(obj.arrival);
  return {
    corridor: {
      sustainedExits: numberOrNull(corridor.sustainedExits),
      distanceOutsideM: numberOrNull(corridor.distanceOutsideM),
      timeOutsideSeconds: numberOrNull(corridor.timeOutsideSeconds),
      timeOutsideMinutes: numberOrNull(corridor.timeOutsideMinutes),
      complete: booleanOrNull(corridor.complete),
    },
    expectedTime: {
      totalDiffSeconds: numberOrNull(expectedTime.totalDiffSeconds),
      totalDiffMinutes: numberOrNull(expectedTime.totalDiffMinutes),
      complete: booleanOrNull(expectedTime.complete),
    },
    arrival: {
      measuredStops: Number(arrival.measuredStops ?? 0),
      totalStops: Number(arrival.totalStops ?? 0),
      measuredOrders: Number(arrival.measuredOrders ?? 0),
      totalOrders: Number(arrival.totalOrders ?? 0),
      arrivalDiffSecondsTotal: numberOrNull(arrival.arrivalDiffSecondsTotal),
      arrivalDiffMinutesTotal: numberOrNull(arrival.arrivalDiffMinutesTotal),
      complete: booleanOrNull(arrival.complete),
    },
  };
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function booleanOrNull(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

function mapFuel(raw: unknown): MonthlyTripFuelSnapshot {
  const obj = parseJsonObject(raw);
  if (Object.keys(obj).length === 0) {
    return {
      status: 'sin_atribucion',
      attributionKind: 'reparto_del_tramo',
      complete: false,
      comparable: false,
      items: [],
      totals: null,
      openSegment: null,
      frozenAt: null,
      isFrozen: false,
      reasons: [],
    };
  }
  const totals = parseJsonObject(obj.totals);
  const openSegment = parseJsonObject(obj.openSegment);
  return {
    status:
      (obj.status as MonthlyTripFuelSnapshot['status']) ?? 'sin_atribucion',
    attributionKind: 'reparto_del_tramo',
    complete: obj.complete === true,
    comparable: obj.comparable === true,
    items: parseJsonArray<MonthlyTripFuelSnapshot['items'][number]>(obj.items),
    totals:
      obj.totals === null || obj.totals === undefined
        ? null
        : {
            liters: String(totals.liters ?? '0.00'),
            costMxn: String(totals.costMxn ?? '0.00'),
          },
    openSegment:
      obj.openSegment === null || obj.openSegment === undefined
        ? null
        : {
            id: String(openSegment.id ?? ''),
            openedAt: isoRequired(openSegment.openedAt),
          },
    frozenAt: isoOrNull(obj.frozenAt as string | null | undefined),
    isFrozen: obj.isFrozen === true,
    reasons: parseJsonArray<MonthlyReason>(obj.reasons),
  };
}

function isoRequired(value: unknown): string {
  if (value === null || value === undefined) return new Date(0).toISOString();
  const date = new Date(value as string | Date);
  return Number.isNaN(date.getTime()) ? new Date(0).toISOString() : date.toISOString();
}

export function mapTripRow(row: MonthlyReportTripRow): MonthlyTripRow {
  return {
    tripId: row.trip_id,
    tripNumber: Number(row.trip_number),
    operationalDate: row.operational_date,
    status: row.trip_status,
    isLoadOnly: row.is_load_only,
    comparable: row.comparable,
    label: row.label,
    reasonCode: row.reason_code,
    reasonDetail: row.reason_detail,
    verdict: row.verdict,
    verdictFrozenAt: isoOrNull(row.verdict_frozen_at),
    excludedByName: row.excluded_by_name,
    excludedAt: isoOrNull(row.excluded_at),
    exclusionReason: row.exclusion_reason,
    cancelledAt: isoOrNull(row.cancelled_at),
    cancelReason: row.cancel_reason,
    summaryStatus: row.summary_status,
    summaryCalculatedAt: isoOrNull(row.summary_calculated_at),
    contentFrozenAt: isoOrNull(row.content_frozen_at),
    fuelFrozenAt: isoOrNull(row.fuel_frozen_at),
    metrics: mapMetrics(row.metrics),
    fuel: mapFuel(row.fuel),
  };
}

export function mapNonComparableTripRow(
  row: MonthlyReportTripRow,
  unitCode?: string | null,
  unitPlate?: string | null,
): NonComparableTripRow {
  return {
    ...mapTripRow(row),
    unitId: row.unit_id,
    unitCode: row.unit_code ?? unitCode ?? '',
    unitPlate: row.unit_plate ?? unitPlate ?? null,
    periodMonth: mapPeriodMonth(row.period_month),
    operationalDateOriginal: row.operational_date,
  };
}

export function mapPeriodMonth(value: Date | string): string {
  if (typeof value === 'string') return value.slice(0, 7);
  return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function mapIncompleteSegment(
  row: MonthlyReportSegmentRow,
  reportId: string,
  unitCode?: string | null,
): IncompleteSegmentSummary {
  return {
    reportId,
    periodMonth: mapPeriodMonth(row.period_month),
    unitId: row.unit_id,
    unitCode: row.unit_code ?? unitCode ?? '',
    segmentId: row.segment_id,
    segmentStatus: row.segment_status,
    openedAt: iso(row.opened_at),
    closedAt: isoOrNull(row.closed_at),
    liters:
      row.liters === null ? null : Number(row.liters).toFixed(2),
    costMxn:
      row.cost_mxn === null ? null : Number(row.cost_mxn).toFixed(2),
    attributionKind: 'reparto_del_tramo',
    completeness: row.completeness,
    incompleteReasons: parseJsonArray(row.incomplete_reasons),
    reasonCodes: parseJsonArray(row.reason_codes),
    frozenAt: isoOrNull(row.frozen_at),
    calculatedAt: isoOrNull(row.calculated_at),
  };
}

export function mapCoverage(raw: unknown): MonthlyCoverage {
  const obj = parseJsonObject(raw);
  const byReasonRaw = parseJsonObject(obj.byReason);
  const byReason: Record<string, number> = {};
  for (const [key, value] of Object.entries(byReasonRaw)) {
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > 0) byReason[key] = numeric;
  }
  const totalTrips = Number(obj.totalTrips ?? 0);
  const comparableTrips = Number(obj.comparableTrips ?? 0);
  return {
    totalTrips,
    comparableTrips,
    nonComparableTrips: Number(obj.nonComparableTrips ?? totalTrips - comparableTrips),
    coverageRatio:
      obj.coverageRatio === null || obj.coverageRatio === undefined
        ? null
        : Number(obj.coverageRatio),
    byReason,
    outOfPeriodCount: Number(obj.outOfPeriodCount ?? 0),
  };
}

function defaultComparisonBase(basisPeriod: string) {
  return {
    status: 'sin_comparacion' as const,
    basisPeriod,
    reason: 'sin_informe' as const,
    reasonDetail: null,
  };
}

function defaultConsumptionComparisons(month: string) {
  const make = (basisPeriod: string) => ({
    ...defaultComparisonBase(basisPeriod),
    currentConsumptionL100km: null,
    currentConsumptionKmPerL: null,
    basisConsumptionL100km: null,
    basisConsumptionKmPerL: null,
    deltaL100km: null,
    deltaPct: null,
    direction: null,
  });
  return {
    previousMonth: make(previousMonth(month)),
    sameMonthLastYear: make(sameMonthLastYear(month)),
  };
}

function defaultDeviationComparisons(month: string) {
  const make = (basisPeriod: string) => {
    const zero = { sustainedExits: 0, distanceOutsideM: 0, timeOutsideMinutes: 0 };
    return {
      ...defaultComparisonBase(basisPeriod),
      current: { ...zero },
      basis: { ...zero },
      delta: { ...zero },
    };
  };
  return {
    previousMonth: make(previousMonth(month)),
    sameMonthLastYear: make(sameMonthLastYear(month)),
  };
}

function defaultTimeComparisons(month: string) {
  const make = (basisPeriod: string) => ({
    ...defaultComparisonBase(basisPeriod),
    currentAverageDiffMinutes: null,
    basisAverageDiffMinutes: null,
    deltaAverageDiffMinutes: null,
    currentTotalDiffMinutes: null,
    basisTotalDiffMinutes: null,
    deltaTotalDiffMinutes: null,
  });
  return {
    previousMonth: make(previousMonth(month)),
    sameMonthLastYear: make(sameMonthLastYear(month)),
  };
}

function defaultArrivalComparisons(month: string) {
  const make = (basisPeriod: string) => ({
    ...defaultComparisonBase(basisPeriod),
    currentAverageArrivalDiffMinutes: null,
    basisAverageArrivalDiffMinutes: null,
    deltaAverageArrivalDiffMinutes: null,
    currentMeasuredStops: 0,
    basisMeasuredStops: 0,
  });
  return {
    previousMonth: make(previousMonth(month)),
    sameMonthLastYear: make(sameMonthLastYear(month)),
  };
}

export function mapUnitReportRow(
  row: MonthlyUnitReportRow,
  thresholds: { minComparableTrips: number; minComparableKm: string },
): MonthlyUnitSummary {
  const month = mapPeriodMonth(row.period_month);
  const consumptionObj = parseJsonObject(row.consumption);
  const deviationObj = parseJsonObject(row.deviation);
  const expectedTimeObj = parseJsonObject(row.expected_time);
  const arrivalObj = parseJsonObject(row.arrival);
  const rowComparisons = parseJsonObject(row.comparisons);
  const pickEmbeddedOrRowComparisons = (
    block: Record<string, unknown>,
    rowKey: string,
  ): Record<string, unknown> | null => {
    const embedded = parseJsonObject(block.comparisons);
    if (Object.keys(embedded).length > 0) return embedded;
    const fromRow = parseJsonObject(rowComparisons[rowKey]);
    return Object.keys(fromRow).length > 0 ? fromRow : null;
  };
  const consumptionComparisons = pickEmbeddedOrRowComparisons(consumptionObj, 'consumption');
  const deviationComparisons = pickEmbeddedOrRowComparisons(deviationObj, 'deviation');
  const expectedTimeComparisons = pickEmbeddedOrRowComparisons(expectedTimeObj, 'expectedTime');
  const arrivalComparisons = pickEmbeddedOrRowComparisons(arrivalObj, 'arrival');
  const consumption = {
    ...(consumptionObj as unknown as Omit<MonthlyConsumptionBlock, 'comparisons'>),
    comparisons:
      consumptionComparisons !== null
        ? (consumptionComparisons as MonthlyConsumptionBlock['comparisons'])
        : defaultConsumptionComparisons(month),
  } as MonthlyConsumptionBlock;
  const deviation = {
    ...(deviationObj as unknown as Omit<MonthlyDeviationBlock, 'comparisons'>),
    comparisons:
      deviationComparisons !== null
        ? (deviationComparisons as MonthlyDeviationBlock['comparisons'])
        : defaultDeviationComparisons(month),
  } as MonthlyDeviationBlock;
  const expectedTime = {
    ...(expectedTimeObj as unknown as Omit<MonthlyExpectedTimeBlock, 'comparisons'>),
    comparisons:
      expectedTimeComparisons !== null
        ? (expectedTimeComparisons as MonthlyExpectedTimeBlock['comparisons'])
        : defaultTimeComparisons(month),
  } as MonthlyExpectedTimeBlock;
  const arrival = {
    ...(arrivalObj as unknown as Omit<MonthlyArrivalBlock, 'comparisons'>),
    comparisons:
      arrivalComparisons !== null
        ? (arrivalComparisons as MonthlyArrivalBlock['comparisons'])
        : defaultArrivalComparisons(month),
  } as MonthlyArrivalBlock;
  const referenceL100km =
    row.reference_l100km === null ? null : Number(row.reference_l100km).toFixed(2);
  return {
    unitId: row.unit_id,
    code: row.unit_code,
    plate: row.unit_plate,
    isActive: row.unit_is_active,
    hasTracker: row.has_tracker,
    comparabilityState: row.comparability_state,
    comparable: row.comparable,
    sample: {
      minComparableTrips: thresholds.minComparableTrips,
      minComparableKm: thresholds.minComparableKm,
      comparableTrips: Number(row.comparable_trips),
      totalTrips: Number(row.total_trips),
      periodDistanceKm: Number(row.period_distance_km).toFixed(2),
      meetsThreshold: row.sample_status === 'suficiente',
      status: row.sample_status,
    },
    coverage: mapCoverage(row.coverage),
    hasReference: row.has_reference,
    referenceL100km,
    referenceKmPerL: l100kmToKmPerL(referenceL100km),
    consumption,
    deviation,
    expectedTime,
    arrival,
  };
}

export function mapFleetContext(raw: unknown): MonthlyFleetContext {
  const obj = parseJsonObject(raw);
  const deviation = parseJsonObject(obj.deviation);
  const expectedTime = parseJsonObject(obj.expectedTime);
  const arrival = parseJsonObject(obj.arrival);
  return {
    contextOnly: true,
    note: String(obj.note ?? ''),
    consumptionL100km:
      obj.consumptionL100km === null || obj.consumptionL100km === undefined
        ? null
        : String(obj.consumptionL100km),
    consumptionKmPerL:
      obj.consumptionKmPerL === null || obj.consumptionKmPerL === undefined
        ? null
        : String(obj.consumptionKmPerL),
    totalDistanceM: Number(obj.totalDistanceM ?? 0),
    totalLiters: String(obj.totalLiters ?? '0.00'),
    segmentCount: Number(obj.segmentCount ?? 0),
    incompleteSegmentCount: Number(obj.incompleteSegmentCount ?? 0),
    deviation: {
      sustainedExitsTotal: Number(deviation.sustainedExitsTotal ?? 0),
      distanceOutsideMTotal: Number(deviation.distanceOutsideMTotal ?? 0),
      timeOutsideSecondsTotal: Number(deviation.timeOutsideSecondsTotal ?? 0),
      timeOutsideMinutesTotal: Number(deviation.timeOutsideMinutesTotal ?? 0),
      measuredTrips: Number(deviation.measuredTrips ?? 0),
    },
    expectedTime: {
      averageDiffMinutes: numberOrNull(expectedTime.averageDiffMinutes),
      totalDiffMinutes: numberOrNull(expectedTime.totalDiffMinutes),
      totalDiffSeconds: numberOrNull(expectedTime.totalDiffSeconds),
      measuredTrips: Number(expectedTime.measuredTrips ?? 0),
    },
    arrival: {
      averageArrivalDiffMinutes: numberOrNull(arrival.averageArrivalDiffMinutes),
      measuredStops: Number(arrival.measuredStops ?? 0),
      totalStops: Number(arrival.totalStops ?? 0),
    },
  };
}

export function mapUnitCoverage(raw: unknown): MonthlyUnitTrackerCoverage {
  const obj = parseJsonObject(raw);
  const states = parseJsonObject(obj.unitsByState);
  return {
    definitionCode:
      (obj.definitionCode as MonthlyUnitTrackerCoverage['definitionCode']) ??
      ANALYSIS_MONTHLY_TRACKER_DEFINITION_CODE,
    definitionStatus:
      (obj.definitionStatus as MonthlyUnitTrackerCoverage['definitionStatus']) ??
      ANALYSIS_MONTHLY_TRACKER_DEFINITION_STATUS,
    definitionText: String(obj.definitionText ?? ANALYSIS_MONTHLY_TRACKER_DEFINITION_TEXT),
    unitsIncluded: Number(obj.unitsIncluded ?? 0),
    unitsWithData: Number(obj.unitsWithData ?? 0),
    unitsByState: {
      comparable: Number(states.comparable ?? 0),
      sin_referencia: Number(states.sin_referencia ?? 0),
      muestra_insuficiente: Number(states.muestra_insuficiente ?? 0),
      sin_datos_suficientes: Number(states.sin_datos_suficientes ?? 0),
    },
    unitsWithTracker: Number(obj.unitsWithTracker ?? 0),
    unitsWithTrackerWithData: Number(obj.unitsWithTrackerWithData ?? 0),
    unitsWithTrackerComparable: Number(obj.unitsWithTrackerComparable ?? 0),
  };
}

export function normalizeDecimal2OrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  return numeric.toFixed(2);
}

export function normalizeDecimal1(value: unknown): string {
  return Number(value ?? 0).toFixed(1);
}

export function mapOutOfPeriod(raw: unknown): {
  count: number;
  trips: NonComparableTripRow[];
} {
  const obj = parseJsonObject(raw);
  const trips = parseJsonArray<NonComparableTripRow>(obj.trips);
  return {
    count: Number(obj.count ?? trips.length),
    trips,
  };
}
