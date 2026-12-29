import {
  ANALYSIS_MONTHLY_TRACKER_DEFINITION_CODE,
  ANALYSIS_MONTHLY_TRACKER_DEFINITION_STATUS,
  ANALYSIS_MONTHLY_TRACKER_DEFINITION_TEXT,
  type IncompleteSegmentSummary,
  type MonthlyArrivalBlock,
  type MonthlyConsumptionBlock,
  type MonthlyCoverage,
  type MonthlyDeviationBlock,
  type MonthlyExpectedTimeBlock,
  type MonthlyFleetContext,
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
import { previousMonth, sameMonthLastYear } from '@geokontrol/analysis';
import { iso, isoOrNull, parseJsonArray, parseJsonObject } from './serialization.js';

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
