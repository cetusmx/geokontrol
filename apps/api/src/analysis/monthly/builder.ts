import type { PoolClient } from 'pg';
import {
  ANALYSIS_MONTHLY_CALCULATOR_VERSION,
  type MonthlyCloseReason,
} from '@geokontrol/core';
import { buildIncompleteSegments, monthBoundsLocal } from '@geokontrol/analysis';
import {
  buildFleetContextForPeriod,
  buildInPeriodTripInputs,
  buildOutOfPeriodNonComparables,
  buildPeriodCoverage,
  buildReferenceBySegment,
  buildUnitAggregation,
  prepareInPeriodTrips,
  prepareOutOfPeriodTrips,
} from './builder-aggregate.js';
import {
  loadBaseReports,
  loadFuelPieceRows,
  loadInPeriodTrips,
  loadOutOfPeriodTrips,
  loadTrackedUnitIds,
  loadUnitSourceRows,
  reportExistsForMonth,
} from './builder-source.js';
import {
  insertIncompleteSegments,
  insertMonthlyReport,
  insertReportTrips,
  insertUnitReports,
  type BuildMonthlyReportResult,
} from './builder-persist.js';
import type { MonthlySettings } from './monthly-period.js';

export type { BuildMonthlyReportResult };

export async function buildMonthlyReport(
  client: PoolClient,
  month: string,
  options: {
    now: Date;
    timezone: string;
    closeReason: MonthlyCloseReason;
    settings: MonthlySettings;
    retentionStartMonth: string;
  },
): Promise<BuildMonthlyReportResult | null> {
  const { now, timezone, closeReason, settings, retentionStartMonth } = options;
  if (await reportExistsForMonth(client, month)) return null;

  const bounds = monthBoundsLocal(month, timezone, settings.verdictReconciliationHours);
  const units = await loadUnitSourceRows(client);
  const unitById = new Map(units.map((unit) => [unit.id, unit]));
  const unitCodeById = new Map(units.map((unit) => [unit.id, unit.code]));

  const inPeriodRows = await loadInPeriodTrips(client, bounds);
  const outOfPeriodRows = await loadOutOfPeriodTrips(client, bounds);
  const trackedUnitIds = await loadTrackedUnitIds(client, bounds);

  const inPeriodTripIds = inPeriodRows.map((row) => row.id);
  const pieces = await loadFuelPieceRows(client, inPeriodTripIds);
  const referenceBySegment = buildReferenceBySegment(pieces);

  const preparedInPeriod = prepareInPeriodTrips(inPeriodRows, month, referenceBySegment);
  const preparedOutOfPeriod = prepareOutOfPeriodTrips(outOfPeriodRows, month, referenceBySegment);
  const inPeriodTripInputs = buildInPeriodTripInputs(preparedInPeriod);
  const incompleteSegments = buildIncompleteSegments(pieces, unitCodeById);

  const { prevMonth, lastYearMonth, baseReportExists, baseByMonth } = await loadBaseReports(
    client,
    month,
  );

  const { unitAggregates, unitSummaries, unitTrackerCoverage } = buildUnitAggregation({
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
  });
  const unitSummaryById = new Map(unitSummaries.map((summary) => [summary.unitId, summary]));
  const coverage = buildPeriodCoverage(preparedInPeriod, preparedOutOfPeriod);
  const fleet = buildFleetContextForPeriod(
    inPeriodTripInputs,
    pieces,
    incompleteSegments.length,
  );
  const empty = preparedInPeriod.length === 0;
  const outOfPeriodTrips = buildOutOfPeriodNonComparables(
    preparedOutOfPeriod,
    unitById,
    month,
  );
  const outOfPeriod = {
    count: outOfPeriodTrips.length,
    trips: outOfPeriodTrips,
  };
  const sourceSnapshot = {
    generatedAt: now.toISOString(),
    calculatorVersion: ANALYSIS_MONTHLY_CALCULATOR_VERSION,
    timezone,
    thresholds: {
      minComparableTrips: settings.minComparableTrips,
      minComparableKm: settings.minComparableKm.toFixed(1),
    },
    reconciliationHours: settings.verdictReconciliationHours,
    inPeriodTripCount: preparedInPeriod.length,
    outOfPeriodTripCount: preparedOutOfPeriod.length,
    unitCount: units.length,
    incompleteSegmentCount: incompleteSegments.length,
  };
  const reportId = await insertMonthlyReport(client, {
    month,
    now,
    timezone,
    closeReason,
    settings,
    empty,
    sourceSnapshot,
    coverage,
    fleetContext: fleet.fleetContext,
    fleetMetrics: fleet.fleetMetrics,
    unitTrackerCoverage,
    outOfPeriod,
  });
  await insertUnitReports(client, reportId, month, unitAggregates, unitSummaryById);
  const allPrepared = [...preparedInPeriod, ...preparedOutOfPeriod];
  await insertReportTrips(client, reportId, month, allPrepared);
  await insertIncompleteSegments(client, reportId, month, incompleteSegments);
  return { reportId, empty, unitCount: units.length };
}
