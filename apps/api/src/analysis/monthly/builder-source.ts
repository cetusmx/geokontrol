import type { PoolClient } from 'pg';
import type { AnalysisFuelBlock, AnalysisSummaryPayload } from '@geokontrol/core';
import {
  periodMonthDate,
  previousMonth,
  resolveTrackedUnitIds,
  sameMonthLastYear,
  type BaseUnitSnapshot,
  type FuelPieceForMonthly,
  type MonthlyBounds,
} from '@geokontrol/analysis';
import { normalizeSummary } from '../detail.js';
import { parseJsonObject } from './serialization.js';

export interface TripSourceRow {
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

export interface UnitSourceRow {
  id: string;
  code: string;
  plate: string | null;
  is_active: boolean;
  fuel_reference_l100km: number | string | null;
}

export interface FuelPieceRow {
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

export function parsePayload(row: TripSourceRow) {
  if (row.summary_status !== 'listo') return null;
  const contentObj = parseJsonObject(row.content);
  if (Object.keys(contentObj).length === 0) return null;
  const fuelObj = parseJsonObject(row.fuel);
  return normalizeSummary(contentObj, fuelObj);
}
export function parseFuelBlock(row: TripSourceRow): AnalysisFuelBlock | null {
  if (row.summary_status !== 'listo') return null;
  const fuelObj = parseJsonObject(row.fuel);
  if (Object.keys(fuelObj).length === 0) return null;
  const payload = parsePayload(row);
  if (payload && !('cancelled' in payload)) return payload.fuel;
  return null;
}
export function parseBaseSnapshot(raw: {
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

export async function reportExistsForMonth(client: PoolClient, month: string): Promise<boolean> {
  const existing = await client.query<{ id: string }>(
    `SELECT id FROM analysis_monthly_reports WHERE period_month = $1::date`,
    [periodMonthDate(month)],
  );
  return (existing.rowCount ?? 0) > 0;
}

export async function loadUnitSourceRows(client: PoolClient): Promise<UnitSourceRow[]> {
  const unitsRes = await client.query<UnitSourceRow>(
    `SELECT id, code, plate, is_active, fuel_reference_l100km
       FROM units
      ORDER BY is_active DESC, code ASC, id ASC`,
  );
  return unitsRes.rows;
}

export async function loadInPeriodTrips(client: PoolClient, bounds: MonthlyBounds): Promise<TripSourceRow[]> {
  const inPeriodRes = await client.query<TripSourceRow>(
    `${TRIP_SELECT}
      WHERE t.operational_date >= $1::date
        AND t.operational_date < $2::date
      ORDER BY t.operational_date ASC, t.trip_number ASC, t.id ASC`,
    [bounds.periodStartDate, bounds.nextPeriodStartDate],
  );
  return inPeriodRes.rows;
}

export async function loadOutOfPeriodTrips(client: PoolClient, bounds: MonthlyBounds): Promise<TripSourceRow[]> {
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
  return outOfPeriodRes.rows;
}

export async function loadTrackedUnitIds(client: PoolClient, bounds: MonthlyBounds): Promise<Set<string>> {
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
  return trackedUnitIds;
}

export async function loadFuelPieceRows(
  client: PoolClient,
  inPeriodTripIds: string[],
): Promise<FuelPieceForMonthly[]> {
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
  return pieces;
}

export async function loadBaseReports(
  client: PoolClient,
  month: string,
): Promise<{
  prevMonth: string;
  lastYearMonth: string;
  baseReportExists: Set<string>;
  baseByMonth: Map<string, Map<string, BaseUnitSnapshot>>;
}> {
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
  return { prevMonth, lastYearMonth, baseReportExists, baseByMonth };
}
