import type { PoolClient } from 'pg';
import {
  ANALYSIS_MONTHLY_CALCULATOR_VERSION,
  ANALYSIS_MONTHLY_METHOD_NOTE,
  ANALYSIS_MONTHLY_TRACKER_DEFINITION_CODE,
  ANALYSIS_MONTHLY_TRACKER_DEFINITION_STATUS,
  type AnalysisFuelBlock,
  type AnalysisSummaryPayload,
  type MonthlyCloseReason,
  type MonthlyTripMetrics,
  type MonthlyUnitSummary,
  type NonComparableTripRow,
} from '@geokontrol/core';
import {
  aggregateFleetContext,
  aggregateUnitMonth,
  buildCoverage,
  buildIncompleteSegments,
  buildTripFuelSnapshot,
  buildTripMetrics,
  buildUnitComparisons,
  buildUnitTrackerCoverage,
  classifyMonthlyTrip,
  emptyTripMetrics,
  isoOrNull,
  monthBoundsLocal,
  periodMonthDate,
  previousMonth,
  resolveTrackedUnitIds,
  sameMonthLastYear,
  type AggregateTripInput,
  type BaseUnitSnapshot,
  type FuelPieceForMonthly,
} from '@geokontrol/analysis';
import { normalizeSummary } from '../detail.js';
import { parseJsonObject, type MonthlySettings } from './shared.js';

interface TripSourceRow {
  id: string;
  trip_number: number | string;
  operational_date: string;
  status: 'asignado' | 'en_curso' | 'cerrado' | 'cancelado';
  unit_id: string;
  cancelled_at: Date | string | null;
  cancel_reason: string | null;
  closed_at: Date | string | null;
  started_at: Date | string | null;
  delivery_stop_count: number | string;
  verdict: 'completo' | 'incompleto' | 'excluido' | null;
  evaluated_at: Date | string | null;
  frozen_at: Date | string | null;
  excluded_by: string | null;
  excluded_by_name: string | null;
  exclusion_reason: string | null;
  summary_status: 'pendiente' | 'en_calculo' | 'listo' | null;
  summary_calculated_at: Date | string | null;
  content_frozen_at: Date | string | null;
  fuel_frozen_at: Date | string | null;
  content: unknown;
  fuel: unknown;
}

interface UnitSourceRow {
  id: string;
  code: string;
  plate: string | null;
  is_active: boolean;
  fuel_reference_l100km: number | string | null;
}

interface FuelPieceRow {
  trip_id: string;
  segment_id: string;
  portion: FuelPieceForMonthly['portion'];
  attribution_kind: 'reparto_del_tramo';
  distance_m: number | string;
  share_ratio: string;
  liters_attributed: string;
  cost_mxn_attributed: string;
  calculated_at: Date | string;
  unit_id: string;
  segment_status: 'abierto' | 'cerrado';
  opened_at: Date | string;
  closed_at: Date | string | null;
  segment_frozen_at: Date | string | null;
  completeness: 'sin_calcular' | 'completo' | 'incompleto';
  incomplete_reasons: unknown;
  segment_liters: number | string;
  segment_cost_mxn: number | string;
  segment_calculated_at: Date | string | null;
  reference_l100km: number | string | null;
  comparison_evaluated_at: Date | string | null;
}

interface PreparedTrip {
  row: TripSourceRow;
  classification: ReturnType<typeof classifyMonthlyTrip>;
  metrics: MonthlyTripMetrics;
  fuel: ReturnType<typeof buildTripFuelSnapshot>;
  payload: AnalysisSummaryPayload | null;
}

export interface BuildMonthlyReportResult {
  reportId: string;
  empty: boolean;
  unitCount: number;
}

const TRIP_SELECT = `SELECT t.id,
       t.trip_number,
       t.operational_date::text AS operational_date,
       t.status,
       t.unit_id,
       t.cancelled_at,
       t.cancel_reason,
       t.closed_at,
       t.started_at,
       (SELECT count(*)
          FROM trip_stops ts
         WHERE ts.trip_id = t.id
           AND ts.stop_type = 'entrega') AS delivery_stop_count,
       v.verdict,
       v.evaluated_at,
       v.frozen_at,
       v.excluded_by,
       ue.full_name AS excluded_by_name,
       v.exclusion_reason,
       s.status AS summary_status,
       s.calculated_at AS summary_calculated_at,
       s.content_frozen_at,
       s.fuel_frozen_at,
       s.content,
       s.fuel
  FROM trips t
  LEFT JOIN trip_verdicts v ON v.trip_id = t.id
  LEFT JOIN users ue ON ue.id = v.excluded_by
  LEFT JOIN analysis_trip_summaries s ON s.trip_id = t.id`;

function parsePayload(row: TripSourceRow) {
  if (row.summary_status !== 'listo') return null;
  const contentObj = parseJsonObject(row.content);
  if (Object.keys(contentObj).length === 0) return null;
  const fuelObj = parseJsonObject(row.fuel);
  return normalizeSummary(contentObj, fuelObj);
}

function parseFuelBlock(row: TripSourceRow): AnalysisFuelBlock | null {
  if (row.summary_status !== 'listo') return null;
  const fuelObj = parseJsonObject(row.fuel);
  if (Object.keys(fuelObj).length === 0) return null;
  const payload = parsePayload(row);
  if (payload && !('cancelled' in payload)) return payload.fuel;
  return null;
}

function parseBaseSnapshot(raw: {
  comparability_state: string;
  consumption: unknown;
  deviation: unknown;
  expected_time: unknown;
  arrival: unknown;
}): BaseUnitSnapshot {
  const consumption = parseJsonObject(raw.consumption);
  const deviation = parseJsonObject(raw.deviation);
  const expectedTime = parseJsonObject(raw.expected_time);
  const arrival = parseJsonObject(raw.arrival);
  return {
    comparabilityState: raw.comparability_state as BaseUnitSnapshot['comparabilityState'],
    consumption: consumption as unknown as BaseUnitSnapshot['consumption'],
    deviation: deviation as unknown as BaseUnitSnapshot['deviation'],
    expectedTime: expectedTime as unknown as BaseUnitSnapshot['expectedTime'],
    arrival: arrival as unknown as BaseUnitSnapshot['arrival'],
  };
}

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
  const existing = await client.query<{ id: string }>(
    `SELECT id FROM analysis_monthly_reports WHERE period_month = $1::date`,
    [periodMonthDate(month)],
  );
  if ((existing.rowCount ?? 0) > 0) return null;

  const bounds = monthBoundsLocal(month, timezone, settings.verdictReconciliationHours);
  const unitsRes = await client.query<UnitSourceRow>(
    `SELECT id, code, plate, is_active, fuel_reference_l100km
       FROM units
      ORDER BY is_active DESC, code ASC, id ASC`,
  );
  const units = unitsRes.rows;
  const unitById = new Map(units.map((unit) => [unit.id, unit]));
  const unitCodeById = new Map(units.map((unit) => [unit.id, unit.code]));

  const inPeriodRes = await client.query<TripSourceRow>(
    `${TRIP_SELECT}
      WHERE t.operational_date >= $1::date
        AND t.operational_date < $2::date
      ORDER BY t.operational_date ASC, t.trip_number ASC, t.id ASC`,
    [bounds.periodStartDate, bounds.nextPeriodStartDate],
  );
  const outOfPeriodRes = await client.query<TripSourceRow>(
    `${TRIP_SELECT}
      WHERE (t.operational_date < $1::date OR t.operational_date >= $2::date)
        AND (
          (t.closed_at IS NOT NULL AND t.closed_at >= $3::timestamptz AND t.closed_at < $4::timestamptz)
          OR (t.cancelled_at IS NOT NULL AND t.cancelled_at >= $3::timestamptz AND t.cancelled_at < $4::timestamptz)
        )
      ORDER BY t.operational_date ASC, t.trip_number ASC, t.id ASC`,
    [
      bounds.periodStartDate,
      bounds.nextPeriodStartDate,
      bounds.monthStartUtc,
      bounds.nextMonthStartUtc,
    ],
  );

  const linksRes = await client.query<{
    unit_id: string;
    device_id: string;
    linked_at: Date | string;
    unlinked_at: Date | string | null;
    device_is_active: boolean;
  }>(
    `SELECT dl.unit_id, dl.device_id, dl.linked_at, dl.unlinked_at,
            d.is_active AS device_is_active
       FROM device_links dl
       JOIN devices d ON d.id = dl.device_id
      WHERE d.is_active = true
        AND dl.linked_at < $2::timestamptz
        AND (dl.unlinked_at IS NULL OR dl.unlinked_at > $1::timestamptz)`,
    [bounds.monthStartUtc, bounds.nextMonthStartUtc],
  );
  const trackedUnitIds = resolveTrackedUnitIds(
    linksRes.rows.map((row) => ({
      unitId: row.unit_id,
      deviceId: row.device_id,
      linkedAt: row.linked_at,
      unlinkedAt: row.unlinked_at,
      deviceIsActive: row.device_is_active,
    })),
    bounds.monthStartUtc,
    bounds.nextMonthStartUtc,
  );

  const inPeriodTripIds = inPeriodRes.rows.map((row) => row.id);
  let pieces: FuelPieceForMonthly[] = [];
  if (inPeriodTripIds.length > 0) {
    const piecesRes = await client.query<FuelPieceRow>(
      `SELECT st.trip_id,
              st.segment_id,
              st.portion,
              st.attribution_kind,
              st.distance_m,
              st.share_ratio,
              st.liters_attributed,
              st.cost_mxn_attributed,
              st.calculated_at,
              s.unit_id,
              s.status AS segment_status,
              s.opened_at,
              s.closed_at,
              s.frozen_at AS segment_frozen_at,
              s.completeness,
              s.incomplete_reasons,
              s.liters AS segment_liters,
              s.cost_mxn AS segment_cost_mxn,
              s.calculated_at AS segment_calculated_at,
              sc.reference_l100km,
              sc.evaluated_at AS comparison_evaluated_at
         FROM fuel_segment_trips st
         JOIN fuel_segments s ON s.id = st.segment_id
         LEFT JOIN fuel_segment_comparisons sc
           ON sc.segment_id = s.id AND sc.is_current
        WHERE st.trip_id = ANY($1::uuid[])
          AND st.attribution_kind = 'reparto_del_tramo'
        ORDER BY s.opened_at ASC, st.id ASC`,
      [inPeriodTripIds],
    );
    pieces = piecesRes.rows.map((row) => ({
      tripId: row.trip_id,
      segmentId: row.segment_id,
      unitId: row.unit_id,
      portion: row.portion,
      distanceM: Number(row.distance_m),
      shareRatio: String(row.share_ratio),
      litersAttributed: String(row.liters_attributed),
      costMxnAttributed: String(row.cost_mxn_attributed),
      attributionKind: 'reparto_del_tramo',
      calculatedAt: row.calculated_at,
      segmentStatus: row.segment_status,
      openedAt: row.opened_at,
      closedAt: row.closed_at,
      segmentFrozenAt: row.segment_frozen_at,
      completeness: row.completeness,
      incompleteReasons: Array.isArray(row.incomplete_reasons)
        ? (row.incomplete_reasons as FuelPieceForMonthly['incompleteReasons'])
        : typeof row.incomplete_reasons === 'string'
          ? (JSON.parse(row.incomplete_reasons) as FuelPieceForMonthly['incompleteReasons'])
          : [],
      segmentLiters: String(row.segment_liters),
      segmentCostMxn: String(row.segment_cost_mxn),
      segmentCalculatedAt: row.segment_calculated_at,
      referenceL100km:
        row.reference_l100km === null
          ? null
          : Number(row.reference_l100km).toFixed(2),
      comparisonEvaluatedAt: row.comparison_evaluated_at,
    }));
  }
  const referenceBySegment = new Map<string, string | null>();
  for (const piece of pieces) {
    if (!referenceBySegment.has(piece.segmentId)) {
      referenceBySegment.set(piece.segmentId, piece.referenceL100km);
    }
  }

  const preparedInPeriod: PreparedTrip[] = inPeriodRes.rows.map((row) => {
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

  const preparedOutOfPeriod: PreparedTrip[] = outOfPeriodRes.rows.map((row) => {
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

  const inPeriodTripInputs: AggregateTripInput[] = preparedInPeriod.map((trip) => ({
    tripId: trip.row.id,
    unitId: trip.row.unit_id,
    isLoadOnly: trip.classification.isLoadOnly,
    comparable: trip.classification.comparable,
    metrics: trip.metrics,
  }));

  const incompleteSegments = buildIncompleteSegments(pieces, unitCodeById);

  // Informes base para comparaciones (mes anterior y mismo mes del año anterior).
  const prevMonth = previousMonth(month);
  const lastYearMonth = sameMonthLastYear(month);
  const baseMonths = [prevMonth, lastYearMonth];
  const baseReportsRes = await client.query<{
    period_month: string;
    id: string;
  }>(
    `SELECT to_char(period_month, 'YYYY-MM') AS period_month, id
       FROM analysis_monthly_reports
      WHERE period_month IN ($1::date, $2::date)`,
    [periodMonthDate(prevMonth), periodMonthDate(lastYearMonth)],
  );
  const baseReportExists = new Set(baseReportsRes.rows.map((row) => row.period_month));
  const baseUnitRes = await client.query<{
    period_month: string;
    unit_id: string;
    comparability_state: string;
    consumption: unknown;
    deviation: unknown;
    expected_time: unknown;
    arrival: unknown;
  }>(
    `SELECT to_char(period_month, 'YYYY-MM') AS period_month,
            unit_id,
            comparability_state,
            consumption,
            deviation,
            expected_time,
            arrival
       FROM analysis_monthly_unit_reports
      WHERE period_month IN ($1::date, $2::date)`,
    [periodMonthDate(prevMonth), periodMonthDate(lastYearMonth)],
  );
  const baseByMonth = new Map<string, Map<string, BaseUnitSnapshot>>();
  for (const row of baseUnitRes.rows) {
    const mapMonth = baseByMonth.get(row.period_month) ?? new Map<string, BaseUnitSnapshot>();
    mapMonth.set(row.unit_id, parseBaseSnapshot(row));
    baseByMonth.set(row.period_month, mapMonth);
  }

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
  const unitSummaryById = new Map(unitSummaries.map((summary) => [summary.unitId, summary]));

  const unitTrackerCoverage = buildUnitTrackerCoverage(
    unitSummaries.map((summary) => ({
      unitId: summary.unitId,
      comparabilityState: summary.comparabilityState,
      hasTracker: summary.hasTracker,
    })),
  );
  const coverage = buildCoverage({
    inPeriodTrips: preparedInPeriod.map((trip) => ({
      comparable: trip.classification.comparable,
      reasonCode: trip.classification.reasonCode,
    })),
    outOfPeriodCount: preparedOutOfPeriod.length,
  });
  const fleet = aggregateFleetContext({
    trips: inPeriodTripInputs,
    pieces,
    incompleteSegmentCount: incompleteSegments.length,
  });
  const empty = preparedInPeriod.length === 0;

  const outOfPeriodTrips: NonComparableTripRow[] = preparedOutOfPeriod.map((trip) => {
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
      JSON.stringify(fleet.fleetContext),
      JSON.stringify(fleet.fleetMetrics),
      JSON.stringify(unitTrackerCoverage),
      JSON.stringify(outOfPeriod),
    ],
  );
  const reportId = reportRes.rows[0]!.id;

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

  const allPrepared = [...preparedInPeriod, ...preparedOutOfPeriod];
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

  return { reportId, empty, unitCount: units.length };
}

function buildCoverageForUnit(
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

function mapPreparedTrip(trip: PreparedTrip) {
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
