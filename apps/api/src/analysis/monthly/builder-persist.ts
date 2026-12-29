import type { PoolClient } from 'pg';
import {
  ANALYSIS_MONTHLY_CALCULATOR_VERSION,
  ANALYSIS_MONTHLY_METHOD_NOTE,
  ANALYSIS_MONTHLY_TRACKER_DEFINITION_CODE,
  ANALYSIS_MONTHLY_TRACKER_DEFINITION_STATUS,
  type MonthlyCloseReason,
  type MonthlyCoverage,
  type MonthlyFleetContext,
  type MonthlyUnitSummary,
  type MonthlyUnitTrackerCoverage,
  type NonComparableTripRow,
} from '@geokontrol/core';
import { periodMonthDate, type IncompleteSegmentRow } from '@geokontrol/analysis';
import {
  mapPreparedTrip,
  type PreparedTrip,
  type UnitAggregateBundle,
} from './builder-aggregate.js';
import type { MonthlySettings } from './monthly-period.js';

export interface BuildMonthlyReportResult {
  reportId: string;
  empty: boolean;
  unitCount: number;
}

async function insertMonthlyReport(
  client: PoolClient,
  params: {
    month: string;
    now: Date;
    timezone: string;
    closeReason: MonthlyCloseReason;
    settings: MonthlySettings;
    empty: boolean;
    sourceSnapshot: Record<string, unknown>;
    coverage: MonthlyCoverage;
    fleetContext: MonthlyFleetContext;
    fleetMetrics: Record<string, unknown>;
    unitTrackerCoverage: MonthlyUnitTrackerCoverage;
    outOfPeriod: { count: number; trips: NonComparableTripRow[] };
  },
): Promise<string> {
  const {
    month,
    now,
    timezone,
    closeReason,
    settings,
    empty,
    sourceSnapshot,
    coverage,
    fleetContext,
    fleetMetrics,
    unitTrackerCoverage,
    outOfPeriod,
  } = params;
  const reportRes = await client.query<{ id: string }>(
    `INSERT INTO analysis_monthly_reports (
       period_month, generated_at, closed_at, close_reason, timezone,
       reconciliation_hours, min_comparable_trips, min_comparable_km,
       calculator_version, tracker_definition_code, tracker_definition_status,
       method_note, empty, source_snapshot, coverage, fleet_context,
       fleet_metrics, unit_coverage, out_of_period
     )
     VALUES (
       $1::date, $2, $2, $3, $4,
       $5, $6, $7,
       $8, $9, $10,
       $11, $12, $13::jsonb, $14::jsonb, $15::jsonb,
       $16::jsonb, $17::jsonb, $18::jsonb
     )
     RETURNING id`,
    [
      periodMonthDate(month),
      now,
      closeReason,
      timezone,
      settings.verdictReconciliationHours,
      settings.minComparableTrips,
      settings.minComparableKm.toFixed(1),
      ANALYSIS_MONTHLY_CALCULATOR_VERSION,
      ANALYSIS_MONTHLY_TRACKER_DEFINITION_CODE,
      ANALYSIS_MONTHLY_TRACKER_DEFINITION_STATUS,
      ANALYSIS_MONTHLY_METHOD_NOTE,
      empty,
      JSON.stringify(sourceSnapshot),
      JSON.stringify(coverage),
      JSON.stringify(fleetContext),
      JSON.stringify(fleetMetrics),
      JSON.stringify(unitTrackerCoverage),
      JSON.stringify(outOfPeriod),
    ],
  );
  return reportRes.rows[0]!.id;
}

async function insertUnitReports(
  client: PoolClient,
  reportId: string,
  month: string,
  unitAggregates: readonly UnitAggregateBundle[],
  unitSummaryById: ReadonlyMap<string, MonthlyUnitSummary>,
): Promise<void> {
  for (const { aggregate, comparisons } of unitAggregates) {
    const summary = unitSummaryById.get(aggregate.unit.id)!;
    await client.query(
      `INSERT INTO analysis_monthly_unit_reports (
         report_id, period_month, unit_id, unit_code, unit_plate, unit_is_active,
         has_tracker, comparability_state, comparable, sample_status,
         comparable_trips, total_trips, period_distance_km, has_reference,
         reference_l100km, reference_source, consumption, deviation,
         expected_time, arrival, comparisons, coverage, raw_data
       )
       VALUES (
         $1, $2::date, $3, $4, $5, $6,
         $7, $8, $9, $10,
         $11, $12, $13, $14,
         $15, $16, $17::jsonb, $18::jsonb,
         $19::jsonb, $20::jsonb, $21::jsonb, $22::jsonb, $23::jsonb
       )`,
      [
        reportId,
        periodMonthDate(month),
        aggregate.unit.id,
        aggregate.unit.code,
        aggregate.unit.plate,
        aggregate.unit.isActive,
        summary.hasTracker,
        summary.comparabilityState,
        summary.comparable,
        summary.sample.status,
        summary.sample.comparableTrips,
        summary.sample.totalTrips,
        summary.sample.periodDistanceKm,
        summary.hasReference,
        summary.referenceL100km,
        aggregate.reference.source,
        JSON.stringify(summary.consumption),
        JSON.stringify(summary.deviation),
        JSON.stringify(summary.expectedTime),
        JSON.stringify(summary.arrival),
        JSON.stringify(comparisons),
        JSON.stringify(summary.coverage),
        JSON.stringify(aggregate.rawData),
      ],
    );
  }
}

async function insertReportTrips(
  client: PoolClient,
  reportId: string,
  month: string,
  allPrepared: readonly PreparedTrip[],
): Promise<void> {
  for (const trip of allPrepared) {
    const row = trip.row;
    const classification = trip.classification;
    const dto = mapPreparedTrip(trip);
    await client.query(
      `INSERT INTO analysis_monthly_report_trips (
         report_id, period_month, unit_id, trip_id, trip_number, operational_date,
         trip_status, comparable, label, reason_code, reason_detail,
         is_load_only, delivery_stop_count, verdict, verdict_frozen_at,
         excluded_by, excluded_by_name, excluded_at, exclusion_reason,
         cancelled_at, cancel_reason, summary_status, summary_calculated_at,
         content_frozen_at, fuel_frozen_at, metrics, fuel
       )
       VALUES (
         $1, $2::date, $3, $4, $5, $6::date,
         $7, $8, $9, $10, $11,
         $12, $13, $14, $15,
         $16, $17, $18, $19,
         $20, $21, $22, $23,
         $24, $25, $26::jsonb, $27::jsonb
       )`,
      [
        reportId,
        periodMonthDate(month),
        row.unit_id,
        row.id,
        Number(row.trip_number),
        row.operational_date,
        row.status,
        classification.comparable,
        classification.label,
        classification.reasonCode,
        classification.reasonDetail,
        classification.isLoadOnly,
        classification.deliveryStopCount,
        classification.verdict,
        row.frozen_at,
        row.excluded_by,
        classification.excludedByName,
        classification.excludedAt,
        classification.exclusionReason,
        row.cancelled_at,
        row.cancel_reason,
        row.summary_status,
        row.summary_calculated_at,
        row.content_frozen_at,
        row.fuel_frozen_at,
        JSON.stringify(dto.metrics),
        JSON.stringify(dto.fuel),
      ],
    );
  }
}

async function insertIncompleteSegments(
  client: PoolClient,
  reportId: string,
  month: string,
  incompleteSegments: readonly IncompleteSegmentRow[],
): Promise<void> {
  for (const segment of incompleteSegments) {
    await client.query(
      `INSERT INTO analysis_monthly_report_segments (
         report_id, period_month, unit_id, segment_id, segment_status,
         opened_at, closed_at, liters, cost_mxn, completeness,
         incomplete_reasons, reason_codes, frozen_at, calculated_at,
         attribution_kind
       )
       VALUES (
         $1, $2::date, $3, $4, $5,
         $6, $7, $8, $9, $10,
         $11::jsonb, $12::jsonb, $13, $14,
         'reparto_del_tramo'
       )`,
      [
        reportId,
        periodMonthDate(month),
        segment.unitId,
        segment.segmentId,
        segment.segmentStatus,
        segment.openedAt,
        segment.closedAt,
        segment.liters,
        segment.costMxn,
        segment.completeness,
        JSON.stringify(segment.incompleteReasons),
        JSON.stringify(segment.reasonCodes),
        segment.frozenAt,
        segment.calculatedAt,
      ],
    );
  }
}

export async function persistMonthlyReport(
  client: PoolClient,
  params: {
    month: string;
    now: Date;
    timezone: string;
    closeReason: MonthlyCloseReason;
    settings: MonthlySettings;
    empty: boolean;
    sourceSnapshot: Record<string, unknown>;
    coverage: MonthlyCoverage;
    fleetContext: MonthlyFleetContext;
    fleetMetrics: Record<string, unknown>;
    unitTrackerCoverage: MonthlyUnitTrackerCoverage;
    outOfPeriod: { count: number; trips: NonComparableTripRow[] };
    unitAggregates: readonly UnitAggregateBundle[];
    unitSummaryById: ReadonlyMap<string, MonthlyUnitSummary>;
    preparedInPeriod: readonly PreparedTrip[];
    preparedOutOfPeriod: readonly PreparedTrip[];
    incompleteSegments: readonly IncompleteSegmentRow[];
  },
): Promise<string> {
  const reportId = await insertMonthlyReport(client, params);
  await insertUnitReports(
    client,
    reportId,
    params.month,
    params.unitAggregates,
    params.unitSummaryById,
  );
  const allPrepared = [...params.preparedInPeriod, ...params.preparedOutOfPeriod];
  await insertReportTrips(client, reportId, params.month, allPrepared);
  await insertIncompleteSegments(client, reportId, params.month, params.incompleteSegments);
  return reportId;
}
