import type {
  AnalysisSummaryPayload,
  MonthlyTripMetrics,
  MonthlyUnitSummary,
  MonthlyUnitTrackerCoverage,
  NonComparableTripRow,
} from '@geokontrol/core';
import {
  aggregateFleetContext,
  aggregateUnitMonth,
  buildCoverage,
  buildTripFuelSnapshot,
  buildTripMetrics,
  buildUnitComparisons,
  buildUnitTrackerCoverage,
  classifyMonthlyTrip,
  emptyTripMetrics,
  isoOrNull,
  type AggregateTripInput,
  type BaseUnitSnapshot,
  type FuelPieceForMonthly,
  type UnitAggregateResult,
  type UnitComparisons,
} from '@geokontrol/analysis';
import {
  parseFuelBlock,
  parsePayload,
  type TripSourceRow,
  type UnitSourceRow,
} from './builder-source.js';
import type { MonthlySettings } from './monthly-period.js';

export interface PreparedTrip {
  row: TripSourceRow;
  classification: ReturnType<typeof classifyMonthlyTrip>;
  metrics: MonthlyTripMetrics;
  fuel: ReturnType<typeof buildTripFuelSnapshot>;
  payload: AnalysisSummaryPayload | null;
}

export interface UnitAggregateBundle {
  aggregate: UnitAggregateResult;
  comparisons: UnitComparisons;
  unit: UnitSourceRow;
}

export function buildReferenceBySegment(
  pieces: readonly FuelPieceForMonthly[],
): Map<string, string | null> {
  const referenceBySegment = new Map<string, string | null>();
  for (const piece of pieces) {
    if (!referenceBySegment.has(piece.segmentId)) {
      referenceBySegment.set(piece.segmentId, piece.referenceL100km);
    }
  }
  return referenceBySegment;
}

export function prepareInPeriodTrips(
  rows: readonly TripSourceRow[],
  month: string,
  referenceBySegment: ReadonlyMap<string, string | null>,
): PreparedTrip[] {
  return rows.map((row) => {
    const payload = parsePayload(row);
    const normalPayload =
      payload !== null && !('cancelled' in payload) ? (payload as AnalysisSummaryPayload) : null;
    const classification = classifyMonthlyTrip({
      trip: {
        id: row.id,
        tripNumber: Number(row.trip_number),
        operationalDate: row.operational_date,
        status: row.status,
        unitId: row.unit_id,
        cancelledAt: row.cancelled_at,
        cancelReason: row.cancel_reason,
        deliveryStopCount: Number(row.delivery_stop_count ?? 0),
      },
      verdict:
        row.verdict === null
          ? null
          : {
              verdict: row.verdict,
              evaluatedAt: row.evaluated_at,
              frozenAt: row.frozen_at,
              excludedByName: row.excluded_by_name,
              exclusionReason: row.exclusion_reason,
            },
      summary: {
        status: row.summary_status,
        calculatedAt: row.summary_calculated_at,
        contentFrozenAt: row.content_frozen_at,
        fuelFrozenAt: row.fuel_frozen_at,
        payload,
      },
      month,
    });
    const fuelBlock = parseFuelBlock(row);
    const cancelled = classification.label === 'cancelado';
    return {
      row,
      classification,
      metrics: cancelled ? emptyTripMetrics() : buildTripMetrics(normalPayload),
      fuel: cancelled
        ? buildTripFuelSnapshot(null, referenceBySegment)
        : buildTripFuelSnapshot(fuelBlock, referenceBySegment),
      payload: cancelled ? null : normalPayload,
    };
  });
}

export function prepareOutOfPeriodTrips(
  rows: readonly TripSourceRow[],
  month: string,
  referenceBySegment: ReadonlyMap<string, string | null>,
): PreparedTrip[] {
  return rows.map((row) => {
    const payload = parsePayload(row);
    const classification = classifyMonthlyTrip({
      trip: {
        id: row.id,
        tripNumber: Number(row.trip_number),
        operationalDate: row.operational_date,
        status: row.status,
        unitId: row.unit_id,
        cancelledAt: row.cancelled_at,
        cancelReason: row.cancel_reason,
        deliveryStopCount: Number(row.delivery_stop_count ?? 0),
      },
      verdict:
        row.verdict === null
          ? null
          : {
              verdict: row.verdict,
              evaluatedAt: row.evaluated_at,
              frozenAt: row.frozen_at,
              excludedByName: row.excluded_by_name,
              exclusionReason: row.exclusion_reason,
            },
      summary: {
        status: row.summary_status,
        calculatedAt: row.summary_calculated_at,
        contentFrozenAt: row.content_frozen_at,
        fuelFrozenAt: row.fuel_frozen_at,
        payload,
      },
      outOfPeriod: true,
      month,
    });
    return {
      row,
      classification,
      metrics: buildTripMetrics(null),
      fuel: buildTripFuelSnapshot(null, referenceBySegment),
      payload: null,
    };
  });
}

export function buildInPeriodTripInputs(
  preparedInPeriod: readonly PreparedTrip[],
): AggregateTripInput[] {
  return preparedInPeriod.map((trip) => ({
    tripId: trip.row.id,
    unitId: trip.row.unit_id,
    isLoadOnly: trip.classification.isLoadOnly,
    comparable: trip.classification.comparable,
    metrics: trip.metrics,
  }));
}

export function buildCoverageForUnit(
  preparedInPeriod: readonly PreparedTrip[],
  preparedOutOfPeriod: readonly PreparedTrip[],
  unitId: string,
) {
  return buildCoverage({
    inPeriodTrips: preparedInPeriod
      .filter((trip) => trip.row.unit_id === unitId)
      .map((trip) => ({
        comparable: trip.classification.comparable,
        reasonCode: trip.classification.reasonCode,
      })),
    outOfPeriodCount: preparedOutOfPeriod.filter((trip) => trip.row.unit_id === unitId).length,
  });
}

export function buildUnitAggregation(options: {
  units: readonly UnitSourceRow[];
  inPeriodTripInputs: readonly AggregateTripInput[];
  pieces: readonly FuelPieceForMonthly[];
  settings: MonthlySettings;
  unitCodeById: ReadonlyMap<string, string>;
  prevMonth: string;
  lastYearMonth: string;
  retentionStartMonth: string;
  baseReportExists: ReadonlySet<string>;
  baseByMonth: ReadonlyMap<string, Map<string, BaseUnitSnapshot>>;
  trackedUnitIds: ReadonlySet<string>;
  preparedInPeriod: readonly PreparedTrip[];
  preparedOutOfPeriod: readonly PreparedTrip[];
}): {
  unitAggregates: UnitAggregateBundle[];
  unitSummaries: MonthlyUnitSummary[];
  unitTrackerCoverage: MonthlyUnitTrackerCoverage;
} {
  const {
    units,
    inPeriodTripInputs,
    pieces,
    settings,
    unitCodeById,
    prevMonth,
    lastYearMonth,
    retentionStartMonth,
    baseReportExists,
    baseByMonth,
    trackedUnitIds,
    preparedInPeriod,
    preparedOutOfPeriod,
  } = options;
  const unitAggregates = units.map((unit) => {
    const unitTrips = inPeriodTripInputs.filter((trip) => trip.unitId === unit.id);
    const unitPieces = pieces.filter((piece) => piece.unitId === unit.id);
    const aggregate = aggregateUnitMonth({
      unit: {
        id: unit.id,
        code: unit.code,
        plate: unit.plate,
        isActive: unit.is_active,
        fuelReferenceL100km:
          unit.fuel_reference_l100km === null
            ? null
            : Number(unit.fuel_reference_l100km).toFixed(2),
      },
      trips: unitTrips,
      pieces: unitPieces,
      minComparableTrips: settings.minComparableTrips,
      minComparableKm: settings.minComparableKm,
      unitCodeById,
    });
    const comparisons = buildUnitComparisons({
      currentState: aggregate.comparabilityState,
      current: {
        consumption: aggregate.consumption,
        deviation: aggregate.deviation,
        expectedTime: aggregate.expectedTime,
        arrival: aggregate.arrival,
      },
      previousMonth: prevMonth,
      sameMonthLastYear: lastYearMonth,
      retentionStartMonth,
      previousReportExists: baseReportExists.has(prevMonth),
      sameMonthLastYearReportExists: baseReportExists.has(lastYearMonth),
      previousBase: baseByMonth.get(prevMonth)?.get(unit.id) ?? null,
      sameMonthLastYearBase: baseByMonth.get(lastYearMonth)?.get(unit.id) ?? null,
    });
    return { aggregate, comparisons, unit };
  });
  const unitSummaries: MonthlyUnitSummary[] = unitAggregates.map(({ aggregate, comparisons }) => ({
    unitId: aggregate.unit.id,
    code: aggregate.unit.code,
    plate: aggregate.unit.plate,
    isActive: aggregate.unit.isActive,
    hasTracker: trackedUnitIds.has(aggregate.unit.id),
    comparabilityState: aggregate.comparabilityState,
    comparable: aggregate.comparable,
    sample: aggregate.sample,
    coverage: buildCoverageForUnit(preparedInPeriod, preparedOutOfPeriod, aggregate.unit.id),
    hasReference: aggregate.reference.hasReference,
    referenceL100km: aggregate.reference.referenceL100km,
    referenceKmPerL: aggregate.reference.referenceKmPerL,
    consumption: { ...aggregate.consumption, comparisons: comparisons.consumption },
    deviation: { ...aggregate.deviation, comparisons: comparisons.deviation },
    expectedTime: { ...aggregate.expectedTime, comparisons: comparisons.expectedTime },
    arrival: { ...aggregate.arrival, comparisons: comparisons.arrival },
  }));
  const unitTrackerCoverage = buildUnitTrackerCoverage(
    unitSummaries.map((summary) => ({
      unitId: summary.unitId,
      comparabilityState: summary.comparabilityState,
      hasTracker: summary.hasTracker,
    })),
  );
  return { unitAggregates, unitSummaries, unitTrackerCoverage };
}

export function buildPeriodCoverage(
  preparedInPeriod: readonly PreparedTrip[],
  preparedOutOfPeriod: readonly PreparedTrip[],
) {
  return buildCoverage({
    inPeriodTrips: preparedInPeriod.map((trip) => ({
      comparable: trip.classification.comparable,
      reasonCode: trip.classification.reasonCode,
    })),
    outOfPeriodCount: preparedOutOfPeriod.length,
  });
}

export function buildFleetContextForPeriod(
  trips: readonly AggregateTripInput[],
  pieces: readonly FuelPieceForMonthly[],
  incompleteSegmentCount: number,
) {
  return aggregateFleetContext({
    trips,
    pieces,
    incompleteSegmentCount,
  });
}

export function buildOutOfPeriodNonComparables(
  preparedOutOfPeriod: readonly PreparedTrip[],
  unitById: ReadonlyMap<string, UnitSourceRow>,
  month: string,
): NonComparableTripRow[] {
  return preparedOutOfPeriod.map((trip) => {
    const unit = unitById.get(trip.row.unit_id);
    return {
      ...mapPreparedTrip(trip),
      unitId: trip.row.unit_id,
      unitCode: unit?.code ?? '',
      unitPlate: unit?.plate ?? null,
      periodMonth: month,
      operationalDateOriginal: trip.row.operational_date,
    };
  });
}

export function mapPreparedTrip(trip: PreparedTrip) {
  const row = trip.row;
  const classification = trip.classification;
  return {
    tripId: row.id,
    tripNumber: Number(row.trip_number),
    operationalDate: row.operational_date,
    status: row.status,
    isLoadOnly: classification.isLoadOnly,
    comparable: classification.comparable,
    label: classification.label,
    reasonCode: classification.reasonCode,
    reasonDetail: classification.reasonDetail,
    verdict: classification.verdict,
    verdictFrozenAt: isoOrNull(classification.verdictFrozenAt),
    excludedByName: classification.excludedByName,
    excludedAt: isoOrNull(classification.excludedAt),
    exclusionReason: classification.exclusionReason,
    cancelledAt: isoOrNull(classification.cancelledAt),
    cancelReason: classification.cancelReason,
    summaryStatus: classification.summaryStatus,
    summaryCalculatedAt: isoOrNull(classification.summaryCalculatedAt),
    contentFrozenAt: isoOrNull(classification.contentFrozenAt),
    fuelFrozenAt: isoOrNull(classification.fuelFrozenAt),
    metrics: trip.metrics,
    fuel: trip.fuel,
  };
}
