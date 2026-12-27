import type { Pool } from 'pg';
import {
  AppError,
  ERROR_CODES,
  type MonthlyFleetReport,
  type MonthlyPeriodMeta,
  type MonthlyReportView,
  type MonthlyUnitHistoryItem,
  type MonthlyUnitReport,
  type MonthlyUnitView,
  type NonComparableListResponse,
  type NonComparableTripRow,
} from '@geokontrol/core';
import { l100kmToKmPerL } from '@geokontrol/fuel';
import { currentMonthLocal, periodMonthDate } from '@geokontrol/analysis';
import { withRepeatableReadReadOnly, type DbClient } from '../../db.js';
import {
  buildPeriodMeta,
  computeRetentionForOptions,
  iso,
  isoOrNull,
  loadLastClosedMonth,
  loadMonthlySettings,
  loadReportRow,
  mapCoverage,
  mapFleetContext,
  mapIncompleteSegment,
  mapNonComparableTripRow,
  mapOutOfPeriod,
  mapTripRow,
  mapUnitCoverage,
  mapUnitReportRow,
  parseJsonArray,
  parseJsonObject,
  periodNotClosedError,
  resolveEffectiveMonth,
  validateExplicitMonth,
  validationError,
  type MonthlyReportRow,
  type MonthlyReportSegmentRow,
  type MonthlyReportTripRow,
  type MonthlyUnitReportRow,
} from './shared.js';

export interface MonthlyReadOptions {
  appTimezone: string;
  env?: Record<string, string | undefined>;
  now?: Date;
}

interface UnitSourceRow {
  id: string;
  code: string;
  plate: string | null;
  is_active: boolean;
}

async function loadUnit(db: DbClient, unitId: string): Promise<UnitSourceRow> {
  const res = await db.query<UnitSourceRow>(
    `SELECT id, code, plate, is_active FROM units WHERE id = $1::uuid`,
    [unitId],
  );
  const row = res.rows[0];
  if (!row) {
    throw new AppError(404, ERROR_CODES.ANALYSIS_UNIT_NOT_FOUND, 'Unidad no encontrada.');
  }
  return row;
}

export async function loadReportUnitRows(
  db: DbClient,
  reportId: string,
  unitId: string | null = null,
): Promise<MonthlyUnitReportRow[]> {
  const params: unknown[] = [reportId];
  let clause = `WHERE report_id = $1::uuid`;
  if (unitId !== null) {
    params.push(unitId);
    clause += ` AND unit_id = $${params.length}::uuid`;
  }
  const res = await db.query<MonthlyUnitReportRow>(
    `SELECT id, report_id, to_char(period_month, 'YYYY-MM') AS period_month,
            unit_id, unit_code, unit_plate, unit_is_active, has_tracker,
            comparability_state, comparable, sample_status, comparable_trips,
            total_trips, period_distance_km, has_reference, reference_l100km,
            reference_source, consumption, deviation, expected_time, arrival,
            comparisons, coverage, raw_data
       FROM analysis_monthly_unit_reports
       ${clause}
      ORDER BY unit_is_active DESC, unit_code ASC, unit_id ASC`,
    params,
  );
  return res.rows;
}

export async function loadReportSegmentRows(
  db: DbClient,
  reportId: string,
  unitId: string | null = null,
): Promise<MonthlyReportSegmentRow[]> {
  const params: unknown[] = [reportId];
  let clause = `WHERE s.report_id = $1::uuid`;
  if (unitId !== null) {
    params.push(unitId);
    clause += ` AND s.unit_id = $${params.length}::uuid`;
  }
  const res = await db.query<MonthlyReportSegmentRow>(
    `SELECT s.id, s.report_id, to_char(s.period_month, 'YYYY-MM') AS period_month,
            s.unit_id, s.segment_id, s.segment_status, s.opened_at, s.closed_at,
            s.liters, s.cost_mxn, s.completeness, s.incomplete_reasons,
            s.reason_codes, s.frozen_at, s.calculated_at, s.attribution_kind,
            u.code AS unit_code
       FROM analysis_monthly_report_segments s
       JOIN units u ON u.id = s.unit_id
       ${clause}
      ORDER BY s.unit_id ASC, s.segment_id ASC`,
    params,
  );
  return res.rows;
}

export async function loadReportTripRows(
  db: DbClient,
  reportId: string,
  options: {
    unitId?: string | null;
    comparable?: boolean;
    reasonCode?: string | null;
    limit?: number;
    cursor?: {
      operationalDate: string;
      tripNumber: number;
      tripId: string;
    } | null;
  } = {},
): Promise<MonthlyReportTripRow[]> {
  const params: unknown[] = [reportId];
  let clause = `WHERE rt.report_id = $1::uuid`;
  if (options.unitId !== undefined && options.unitId !== null) {
    params.push(options.unitId);
    clause += ` AND rt.unit_id = $${params.length}::uuid`;
  }
  if (options.comparable !== undefined) {
    params.push(options.comparable);
    clause += ` AND rt.comparable = $${params.length}::boolean`;
  }
  if (options.reasonCode !== undefined && options.reasonCode !== null) {
    params.push(options.reasonCode);
    clause += ` AND rt.reason_code = $${params.length}::text`;
  }
  if (options.cursor !== undefined && options.cursor !== null) {
    params.push(
      options.cursor.operationalDate,
      options.cursor.tripNumber,
      options.cursor.tripId,
    );
    const base = params.length - 2;
    clause += ` AND (rt.operational_date, rt.trip_number, rt.trip_id)
      < ($${base}::date, $${base + 1}::integer, $${base + 2}::uuid)`;
  }
  if (options.limit !== undefined) {
    params.push(options.limit);
  }
  const res = await db.query<MonthlyReportTripRow>(
    `SELECT rt.id, rt.report_id, to_char(rt.period_month, 'YYYY-MM') AS period_month,
            rt.unit_id, rt.trip_id, rt.trip_number,
            rt.operational_date::text AS operational_date,
            rt.trip_status, rt.comparable, rt.label, rt.reason_code, rt.reason_detail,
            rt.is_load_only, rt.delivery_stop_count, rt.verdict,
            rt.verdict_frozen_at, rt.excluded_by, rt.excluded_by_name,
            rt.excluded_at, rt.exclusion_reason, rt.cancelled_at, rt.cancel_reason,
            rt.summary_status, rt.summary_calculated_at, rt.content_frozen_at,
            rt.fuel_frozen_at, rt.metrics, rt.fuel,
            u.code AS unit_code, u.plate AS unit_plate
       FROM analysis_monthly_report_trips rt
       JOIN units u ON u.id = rt.unit_id
       ${clause}
      ORDER BY rt.operational_date DESC, rt.trip_number DESC, rt.trip_id DESC
      ${options.limit !== undefined ? `LIMIT $${params.length}` : ''}`,
    params,
  );
  return res.rows;
}

export async function loadFleetReportFromDb(
  db: DbClient,
  report: MonthlyReportRow,
  unitId: string | null = null,
): Promise<MonthlyFleetReport> {
  const thresholds = {
    minComparableTrips: Number(report.min_comparable_trips),
    minComparableKm: Number(report.min_comparable_km).toFixed(1),
  };
  const unitRows = await loadReportUnitRows(db, report.id, unitId);
  const units = unitRows.map((row) => mapUnitReportRow(row, thresholds));
  const segmentRows = await loadReportSegmentRows(db, report.id, unitId);
  const incompleteSegments = segmentRows.map((row) =>
    mapIncompleteSegment(row, report.id, row.unit_code),
  );
  const outOfPeriodStored = mapOutOfPeriod(report.out_of_period);
  const outOfPeriodTrips =
    unitId === null
      ? outOfPeriodStored.trips
      : outOfPeriodStored.trips.filter((trip) => trip.unitId === unitId);
  return {
    reportId: report.id,
    month: report.period_month,
    generatedAt: iso(report.generated_at),
    closedAt: iso(report.closed_at),
    closeReason: report.close_reason,
    timezone: report.timezone,
    reconciliationHours: Number(report.reconciliation_hours),
    thresholds,
    methodNote: report.method_note,
    empty: report.empty,
    coverage: mapCoverage(report.coverage),
    fleetContext: mapFleetContext(report.fleet_context),
    unitCoverage: mapUnitCoverage(report.unit_coverage),
    units,
    incompleteSegments,
    outOfPeriod: {
      count: unitId === null ? outOfPeriodStored.count : outOfPeriodTrips.length,
      trips: outOfPeriodTrips,
    },
    sourceSnapshot: parseJsonObject(report.source_snapshot),
  };
}

async function loadPeriodContext(
  db: DbClient,
  rawMonth: string | undefined,
  options: { now: Date; timezone: string; env?: Record<string, string | undefined> },
): Promise<{
  month: string;
  lastClosedMonth: string | null;
  report: MonthlyReportRow | null;
  meta: MonthlyPeriodMeta;
  settings: Awaited<ReturnType<typeof loadMonthlySettings>>;
}> {
  const settings = await loadMonthlySettings(db);
  const retention = computeRetentionForOptions(options);
  const { month, lastClosedMonth } = await resolveEffectiveMonth(db, rawMonth, options);
  const report = await loadReportRow(db, month);
  const meta = buildPeriodMeta({
    month,
    report,
    settings,
    retention,
    lastClosedMonth,
    now: options.now,
    timezone: options.timezone,
  });
  return { month, lastClosedMonth, report, meta, settings };
}

export async function getMonthlyReport(
  pool: Pool,
  query: { month?: string; unitId?: string },
  options: MonthlyReadOptions,
): Promise<MonthlyReportView> {
  const now = options.now ?? new Date();
  const timezone = options.appTimezone;
  if (query.month !== undefined) {
    validateExplicitMonth(query.month, { now, timezone, env: options.env });
  }
  return withRepeatableReadReadOnly(pool, async (client) => {
    const context = await loadPeriodContext(client, query.month, {
      now,
      timezone,
      env: options.env,
    });
    const unitId = query.unitId ?? null;
    if (context.report === null) {
      return {
        filters: { month: context.month, unitId },
        period: context.meta,
        report: null,
      };
    }
    const report = await loadFleetReportFromDb(client, context.report, unitId);
    return {
      filters: { month: context.month, unitId },
      period: context.meta,
      report,
    };
  });
}

export async function getMonthlyUnitView(
  pool: Pool,
  unitId: string,
  query: { month?: string },
  options: MonthlyReadOptions,
): Promise<MonthlyUnitView> {
  const now = options.now ?? new Date();
  const timezone = options.appTimezone;
  if (query.month !== undefined) {
    validateExplicitMonth(query.month, { now, timezone, env: options.env });
  }
  return withRepeatableReadReadOnly(pool, async (client) => {
    const context = await loadPeriodContext(client, query.month, {
      now,
      timezone,
      env: options.env,
    });
    const unit = await loadUnit(client, unitId);
    const retention = computeRetentionForOptions({ now, timezone, env: options.env });
    const currentMonth = currentMonthLocal(now, timezone);
    const historyRes = await client.query<{
      report_id: string;
      month: string;
      comparability_state: MonthlyUnitReportRow['comparability_state'];
      comparable: boolean;
      consumption: unknown;
      reference_l100km: number | string | null;
      has_tracker: boolean;
    }>(
      `SELECT r.id AS report_id,
              to_char(r.period_month, 'YYYY-MM') AS month,
              ur.comparability_state,
              ur.comparable,
              ur.consumption,
              ur.reference_l100km,
              ur.has_tracker
         FROM analysis_monthly_reports r
         JOIN analysis_monthly_unit_reports ur
           ON ur.report_id = r.id AND ur.period_month = r.period_month
        WHERE ur.unit_id = $1::uuid
          AND r.period_month >= $2::date
          AND r.period_month <= $3::date
        ORDER BY r.period_month DESC
        LIMIT $4`,
      [
        unitId,
        retention.startDate,
        periodMonthDate(currentMonth),
        retention.months,
      ],
    );
    const history: MonthlyUnitHistoryItem[] = historyRes.rows.map((row) => {
      const consumption = parseJsonObject(row.consumption);
      const reference =
        row.reference_l100km === null ? null : Number(row.reference_l100km).toFixed(2);
      return {
        month: row.month,
        status: 'cerrado',
        comparabilityState: row.comparability_state,
        comparable: row.comparable,
        consumptionKmPerL:
          consumption.consumptionKmPerL === null ||
          consumption.consumptionKmPerL === undefined
            ? null
            : String(consumption.consumptionKmPerL),
        referenceKmPerL: l100kmToKmPerL(reference),
        deviationPct:
          consumption.deviationPct === null || consumption.deviationPct === undefined
            ? null
            : String(consumption.deviationPct),
        hasTracker: row.has_tracker,
        reportId: row.report_id,
      };
    });
    const baseView = {
      filters: { month: context.month, unitId },
      period: context.meta,
      unit: {
        id: unit.id,
        code: unit.code,
        plate: unit.plate,
        isActive: unit.is_active,
      },
      history,
    };
    if (context.report === null) {
      return { ...baseView, unitReport: null };
    }
    const rows = await loadReportUnitRows(client, context.report.id, unitId);
    const row = rows[0];
    if (!row) {
      return { ...baseView, unitReport: null };
    }
    const thresholds = {
      minComparableTrips: Number(context.report.min_comparable_trips),
      minComparableKm: Number(context.report.min_comparable_km).toFixed(1),
    };
    const summary = mapUnitReportRow(row, thresholds);
    const rawData = parseJsonObject(row.raw_data);
    const referenceMeta = parseJsonObject(rawData.reference);
    const tripRows = await loadReportTripRows(client, context.report.id, {
      unitId,
      comparable: true,
    });
    const nonComparableRows = await loadReportTripRows(client, context.report.id, {
      unitId,
      comparable: false,
    });
    const segmentRows = await loadReportSegmentRows(client, context.report.id, unitId);
    const unitReport: MonthlyUnitReport = {
      ...summary,
      reportId: context.report.id,
      month: context.report.period_month,
      generatedAt: iso(context.report.generated_at),
      reference: {
        referenceL100km: summary.referenceL100km,
        referenceKmPerL: summary.referenceKmPerL,
        hasReference: summary.hasReference,
        source: row.reference_source,
        segmentId:
          typeof referenceMeta.segmentId === 'string' ? referenceMeta.segmentId : null,
        evaluatedAt:
          typeof referenceMeta.evaluatedAt === 'string' ? referenceMeta.evaluatedAt : null,
        preserved: true,
      },
      rawData,
      trips: tripRows.map(mapTripRow),
      nonComparableTrips: nonComparableRows.map((trip) =>
        mapNonComparableTripRow(trip, row.unit_code, row.unit_plate),
      ),
      incompleteSegments: segmentRows.map((segment) =>
        mapIncompleteSegment(segment, context.report!.id, segment.unit_code),
      ),
    };
    return { ...baseView, unitReport };
  });
}

export async function listMonthlyNonComparables(
  pool: Pool,
  query: {
    month?: string;
    unitId?: string;
    reason?: NonComparableListResponse['filters']['reason'];
    limit?: number;
    cursor?: string;
  },
  options: MonthlyReadOptions,
): Promise<NonComparableListResponse> {
  const now = options.now ?? new Date();
  const timezone = options.appTimezone;
  if (query.month !== undefined) {
    validateExplicitMonth(query.month, { now, timezone, env: options.env });
  }
  return withRepeatableReadReadOnly(pool, async (client) => {
    const context = await loadPeriodContext(client, query.month, {
      now,
      timezone,
      env: options.env,
    });
    if (context.report === null) {
      throw periodNotClosedError();
    }
    const report = context.report;
    const unitId = query.unitId ?? null;
    const reason = query.reason ?? null;
    const limit = query.limit ?? 50;

    let cursor: {
      operationalDate: string;
      tripNumber: number;
      tripId: string;
    } | null = null;
    if (query.cursor !== undefined) {
      const cursorRes = await client.query<{
        trip_id: string;
        report_id: string;
        unit_id: string;
        reason_code: string | null;
        comparable: boolean;
        operational_date: string;
        trip_number: number | string;
      }>(
        `SELECT trip_id, report_id, unit_id, reason_code, comparable,
                operational_date::text AS operational_date, trip_number
           FROM analysis_monthly_report_trips
          WHERE report_id = $1::uuid AND trip_id = $2::uuid`,
        [report.id, query.cursor],
      );
      const row = cursorRes.rows[0];
      const belongs =
        row !== undefined &&
        row.report_id === report.id &&
        row.comparable === false &&
        (unitId === null || row.unit_id === unitId) &&
        (reason === null || row.reason_code === reason);
      if (!row || !belongs) {
        throw validationError(
          { cursor: ['El cursor no corresponde al filtro.'] },
          'El cursor no corresponde al filtro.',
        );
      }
      cursor = {
        operationalDate: row.operational_date,
        tripNumber: Number(row.trip_number),
        tripId: row.trip_id,
      };
    }

    const byReasonRes = await client.query<{ reason_code: string; total: string }>(
      `SELECT reason_code, count(*)::text AS total
         FROM analysis_monthly_report_trips
        WHERE report_id = $1::uuid
          AND comparable = false
          AND ($2::uuid IS NULL OR unit_id = $2::uuid)
        GROUP BY reason_code`,
      [report.id, unitId],
    );
    const byReason: Record<string, number> = {};
    for (const row of byReasonRes.rows) {
      if (row.reason_code !== null) byReason[row.reason_code] = Number(row.total);
    }

    const totalRes = await client.query<{ total: string }>(
      `SELECT count(*)::text AS total
         FROM analysis_monthly_report_trips
        WHERE report_id = $1::uuid
          AND comparable = false
          AND ($2::uuid IS NULL OR unit_id = $2::uuid)
          AND ($3::text IS NULL OR reason_code = $3::text)`,
      [report.id, unitId, reason],
    );
    const total = Number(totalRes.rows[0]?.total ?? '0');

    const rows = await loadReportTripRows(client, report.id, {
      unitId,
      comparable: false,
      reasonCode: reason,
      limit: limit + 1,
      cursor,
    });
    const hasMore = rows.length > limit;
    const selected = hasMore ? rows.slice(0, limit) : rows;
    const items: NonComparableTripRow[] = selected.map((row) =>
      mapNonComparableTripRow(row, row.unit_code, row.unit_plate),
    );
    const nextCursor = hasMore && items.length > 0 ? items[items.length - 1]!.tripId : null;
    return {
      items,
      nextCursor,
      counts: { total, byReason },
      filters: { month: context.month, unitId, reason },
      period: context.meta,
    };
  });
}
