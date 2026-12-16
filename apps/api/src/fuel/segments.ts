import type { Pool } from 'pg';
import {
  AppError,
  ERROR_CODES,
  dayRangeInTimezone,
  formatFuelDecimalCents,
  parseFuelDecimalCents,
  type FuelEstimatedGap,
  type FuelSegmentCompleteness,
  type FuelSegmentDetail,
  type FuelSegmentListResponse,
  type FuelSegmentLoad,
  type FuelSegmentReason,
  type FuelSegmentSummary,
  type FuelTripAttribution,
  type FuelUnestimatedGap,
  type TripFuelAttribution,
  type TripVerdict,
} from '@geokontrol/core';
import {
  computeObservedDistance,
  distributeAttribution,
  loadCents,
  type FuelPoint,
  type FuelTripPortion,
} from '@geokontrol/fuel';
import { PHONE_MATCH_SECONDS } from '@geokontrol/telemetry';
import { withTransaction, type DbClient } from '../db.js';

interface SegmentDbRow {
  id: string;
  unit_id: string;
  unit_code?: string;
  opened_by_load_id: string;
  closed_by_load_id: string | null;
  opened_at: Date | string;
  closed_at: Date | string | null;
  status: 'abierto' | 'cerrado';
  liters: string;
  cost_mxn: string;
  observed_distance_m: number | string;
  estimated_distance_m: number | string;
  distance_m: number | string;
  completeness: FuelSegmentCompleteness;
  incomplete_reasons: unknown;
  frozen_at: Date | string | null;
  calculated_at: Date | string | null;
}

interface SegmentLoadRow {
  id: string;
  occurred_at: Date | string;
  captured_at: Date | string;
  captured_by: string;
  captured_by_name: string;
  liters: string;
  cost_mxn: string;
  is_full: boolean;
  corrected_at: Date | string | null;
  has_photo: boolean;
}

interface SegmentTripRow {
  id: string;
  segment_id: string;
  trip_id: string;
  trip_number: number | string;
  portion: FuelTripPortion;
  attribution_kind: 'reparto_del_tramo';
  distance_observed_m: number | string;
  distance_estimated_m: number | string;
  distance_m: number | string;
  estimated_gaps: unknown;
  unestimated_gaps: unknown;
  verdict: TripVerdict | null;
  share_ratio: string;
  liters_attributed: string;
  cost_mxn_attributed: string;
  calculated_at: Date | string;
}

interface CandidateTripRow {
  id: string;
  trip_number: number | string;
  status: string;
  started_at: Date | string | null;
  closed_at: Date | string | null;
  verdict: TripVerdict | null;
}

interface PointDbRow {
  source: string;
  origin_time: Date | string;
  lat: string | number;
  lng: string | number;
  valid: boolean;
}

function iso(value: Date | string): string {
  return new Date(value).toISOString();
}

function isoOrNull(value: Date | string | null): string | null {
  return value === null ? null : iso(value);
}

function formatFixed(value: string | number, scale: number): string {
  const raw = String(value).trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) return raw;
  const sign = match[1] ?? '';
  const whole = match[2]!;
  const fraction = ((match[3] ?? '') + '0'.repeat(scale)).slice(0, scale);
  return scale === 0 ? `${sign}${whole}` : `${sign}${whole}.${fraction}`;
}

function parseJsonArray<T>(value: unknown): T[] {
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

function decimalCents(value: string): bigint {
  const cents = parseFuelDecimalCents(value);
  if (cents === null) {
    throw new Error('Valor decimal de combustible inválido en la base.');
  }
  return cents;
}

function mapSegmentSummary(row: SegmentDbRow): FuelSegmentSummary {
  const reasons = parseJsonArray<FuelSegmentReason>(row.incomplete_reasons);
  return {
    id: row.id,
    unitId: row.unit_id,
    unitCode: row.unit_code ?? '',
    status: row.status,
    openedAt: iso(row.opened_at),
    closedAt: isoOrNull(row.closed_at),
    openedByLoadId: row.opened_by_load_id,
    closedByLoadId: row.closed_by_load_id,
    liters: formatFixed(row.liters, 2),
    costMxn: formatFixed(row.cost_mxn, 2),
    distanceM: Number(row.distance_m),
    observedDistanceM: Number(row.observed_distance_m),
    estimatedDistanceM: Number(row.estimated_distance_m),
    completeness: row.completeness,
    incompleteReasons: reasons,
    frozenAt: isoOrNull(row.frozen_at),
    isFrozen: row.frozen_at !== null,
    calculatedAt: isoOrNull(row.calculated_at),
    comparison: null,
  };
}

function mapTripAttribution(row: SegmentTripRow): FuelTripAttribution {
  return {
    id: row.id,
    segmentId: row.segment_id,
    tripId: row.trip_id,
    tripNumber: Number(row.trip_number),
    portion: row.portion,
    attributionKind: row.attribution_kind,
    distanceObservedM: Number(row.distance_observed_m),
    distanceEstimatedM: Number(row.distance_estimated_m),
    distanceM: Number(row.distance_m),
    estimatedGaps: parseJsonArray<FuelEstimatedGap>(row.estimated_gaps),
    unestimatedGaps: parseJsonArray<FuelUnestimatedGap>(row.unestimated_gaps),
    verdict: row.verdict,
    shareRatio: formatFixed(row.share_ratio, 8),
    litersAttributed: formatFixed(row.liters_attributed, 2),
    costMxnAttributed: formatFixed(row.cost_mxn_attributed, 2),
    calculatedAt: iso(row.calculated_at),
  };
}

const SEGMENT_SELECT = `SELECT s.id,
       s.unit_id,
       u.code AS unit_code,
       s.opened_by_load_id,
       s.closed_by_load_id,
       s.opened_at,
       s.closed_at,
       s.status,
       s.liters,
       s.cost_mxn,
       s.observed_distance_m,
       s.estimated_distance_m,
       s.distance_m,
       s.completeness,
       s.incomplete_reasons,
       s.frozen_at,
       s.calculated_at
  FROM fuel_segments s
  JOIN units u ON u.id = s.unit_id`;

async function loadSegmentRow(
  client: DbClient,
  segmentId: string,
  lock = false,
): Promise<SegmentDbRow | null> {
  const res = await client.query<SegmentDbRow>(
    `${SEGMENT_SELECT} WHERE s.id = $1${lock ? ' FOR UPDATE OF s' : ''}`,
    [segmentId],
  );
  return res.rows[0] ?? null;
}

function segmentNotFound(): never {
  throw new AppError(404, ERROR_CODES.FUEL_SEGMENT_NOT_FOUND, 'El tramo de consumo no existe.');
}

function tripNotFound(): never {
  throw new AppError(404, ERROR_CODES.TRIP_NOT_FOUND, 'El viaje no existe.');
}

/**
 * Recalcula un tramo cerrado no congelado a partir de sus viajes y puntos de
 * telemetría. Lee el veredicto guardado de `trip_verdicts` sin recalcularlo ni
 * escribirlo (`E04-REQ-46`, `AD-48`); el tramo abierto no se toca.
 */
export async function recalculateSegmentWithClient(
  client: DbClient,
  segmentId: string,
): Promise<void> {
    const segment = await loadSegmentRow(client, segmentId, true);
    if (!segment) return;
    if (segment.frozen_at !== null) return;
    if (segment.status !== 'cerrado' || segment.closed_at === null) return;

    const openedAt = new Date(segment.opened_at);
    const closedAt = new Date(segment.closed_at);
    const openedMs = openedAt.getTime();
    const closedMs = closedAt.getTime();

    const tripsRes = await client.query<CandidateTripRow>(
      `SELECT t.id, t.trip_number, t.status, t.started_at, t.closed_at, v.verdict
         FROM trips t
         LEFT JOIN trip_verdicts v ON v.trip_id = t.id
        WHERE t.unit_id = $1
          AND t.status <> 'cancelado'
          AND t.started_at IS NOT NULL
          AND (
            (t.started_at >= $2 AND t.started_at < $3)
            OR (t.started_at < $2 AND (t.closed_at IS NULL OR t.closed_at > $2))
          )
        ORDER BY t.started_at ASC, t.trip_number ASC, t.id ASC`,
      [segment.unit_id, openedAt, closedAt],
    );

    const matchMs = PHONE_MATCH_SECONDS * 1000;
    interface ComputedPiece {
      tripId: string;
      portion: FuelTripPortion;
      distanceM: number;
      verdict: TripVerdict | null;
    }
    const pieces: ComputedPiece[] = [];

    for (const trip of tripsRes.rows) {
      if (trip.started_at === null) continue;
      const startedMs = new Date(trip.started_at).getTime();
      const tripClosedMs = trip.closed_at === null ? null : new Date(trip.closed_at).getTime();
      const startedBefore = startedMs < openedMs;
      const pieceStartMs = Math.max(startedMs, openedMs);
      const rawEnd = tripClosedMs === null ? closedMs : Math.min(tripClosedMs, closedMs);
      const pieceEndMs = Math.max(pieceStartMs, rawEnd);
      const pieceStart = new Date(pieceStartMs);
      const pieceEnd = new Date(pieceEndMs);

      let portion: FuelTripPortion;
      const remainsOpenAtClose = tripClosedMs === null || tripClosedMs > closedMs;
      if (startedBefore) {
        portion = remainsOpenAtClose ? 'entre_cortes' : 'despues_de_apertura';
      } else {
        portion = remainsOpenAtClose ? 'antes_del_cierre' : 'completa';
      }

      // Los puntos se leen en la ventana del viaje con los vecinos de
      // deduplicación a cada lado; así el corte en un borde del tramo puede
      // interpolar con los puntos del otro lado del corte.
      const tripWindowEndMs = tripClosedMs ?? closedMs;
      const windowEnd = new Date(tripWindowEndMs + matchMs);
      const pointsRes = await client.query<PointDbRow>(
        `SELECT source, origin_time, lat, lng, valid
           FROM telemetry_points
          WHERE unit_id = $1
            AND origin_time >= $2
            AND origin_time <= $3
          ORDER BY origin_time ASC, source ASC`,
        [segment.unit_id, new Date(startedMs - matchMs), windowEnd],
      );
      const pointRows = [...pointsRes.rows];
      if (tripClosedMs === null) {
        // Un viaje todavía abierto al cerrar el tramo necesita puntos
        // posteriores al corte para interpolar el borde de la pieza y para que
        // classifyPreferred vea los vecinos de esos puntos.
        const nextRes = await client.query<PointDbRow>(
          `SELECT source, origin_time, lat, lng, valid
             FROM telemetry_points
            WHERE unit_id = $1
              AND origin_time > $2
            ORDER BY origin_time ASC, source ASC
            LIMIT 20`,
          [segment.unit_id, windowEnd],
        );
        pointRows.push(...nextRes.rows);
      }
      const points: FuelPoint[] = pointRows.map((row) => ({
        source: row.source as FuelPoint['source'],
        originTime: new Date(row.origin_time),
        lat: Number(row.lat),
        lng: Number(row.lng),
        valid: row.valid,
      }));
      const distanceM = computeObservedDistance(points, pieceStart, pieceEnd);
      pieces.push({
        tripId: trip.id,
        portion,
        distanceM,
        verdict: trip.verdict,
      });
    }

    const totalDistance = pieces.reduce((sum, piece) => sum + piece.distanceM, 0);
    const reasons: FuelSegmentReason[] = [];
    if (pieces.length === 0) {
      reasons.push({ code: 'sin_viajes', tripId: null, detail: null });
    } else {
      if (totalDistance === 0) {
        reasons.push({ code: 'sin_km', tripId: null, detail: null });
      }
      for (const piece of pieces) {
        if (piece.verdict === 'incompleto') {
          reasons.push({ code: 'viaje_incompleto', tripId: piece.tripId, detail: null });
        } else if (piece.verdict === 'excluido') {
          reasons.push({ code: 'viaje_excluido', tripId: piece.tripId, detail: null });
        } else if (piece.verdict === null) {
          reasons.push({ code: 'viaje_sin_veredicto', tripId: piece.tripId, detail: null });
        }
      }
    }
    const completeness: FuelSegmentCompleteness =
      reasons.length === 0 ? 'completo' : 'incompleto';

    const totals = loadCents(segment.liters, segment.cost_mxn);
    const attributed = distributeAttribution(
      totals.litersCents,
      totals.costCents,
      pieces.map((piece) => ({
        tripId: piece.tripId,
        portion: piece.portion,
        distanceM: piece.distanceM,
      })),
    );
    const pieceByKey = new Map(
      pieces.map((piece) => [`${piece.tripId}|${piece.portion}`, piece]),
    );
    const calculatedAt = new Date();

    await client.query(`DELETE FROM fuel_segment_trips WHERE segment_id = $1`, [segment.id]);
    for (const row of attributed) {
      const piece = pieceByKey.get(`${row.tripId}|${row.portion}`)!;
      await client.query(
        `INSERT INTO fuel_segment_trips (
           segment_id, trip_id, portion,
           distance_observed_m, distance_estimated_m, distance_m,
           estimated_gaps, unestimated_gaps, verdict,
           share_ratio, liters_attributed, cost_mxn_attributed,
           attribution_kind, calculated_at
         )
         VALUES (
           $1, $2, $3,
           $4, 0, $4,
           '[]'::jsonb, '[]'::jsonb, $5,
           $6, $7, $8,
           'reparto_del_tramo', $9
         )`,
        [
          segment.id,
          row.tripId,
          row.portion,
          piece.distanceM,
          piece.verdict,
          row.shareRatio,
          formatFuelDecimalCents(row.litersCents),
          formatFuelDecimalCents(row.costCents),
          calculatedAt,
        ],
      );
    }

    await client.query(
      `UPDATE fuel_segments
          SET observed_distance_m = $2,
              estimated_distance_m = 0,
              distance_m = $2,
              completeness = $3,
              incomplete_reasons = $4::jsonb,
              calculated_at = $5,
              updated_at = now()
        WHERE id = $1 AND frozen_at IS NULL`,
      [
        segment.id,
        totalDistance,
        completeness,
        JSON.stringify(reasons),
        calculatedAt,
      ],
    );
}

export async function recalculateSegment(pool: Pool, segmentId: string): Promise<void> {
  await withTransaction(pool, async (client) => {
    await recalculateSegmentWithClient(client, segmentId);
  });
}

export async function recalculateSegmentsWithClient(
  client: DbClient,
  segmentIds: string[],
): Promise<void> {
  const unique = [...new Set(segmentIds)];
  for (const segmentId of unique) {
    await recalculateSegmentWithClient(client, segmentId);
  }
}

export async function recalculateSegments(pool: Pool, segmentIds: string[]): Promise<void> {
  await withTransaction(pool, async (client) => {
    await recalculateSegmentsWithClient(client, segmentIds);
  });
}

export interface ListFuelSegmentsOptions {
  unitId?: string;
  status?: 'abierto' | 'cerrado';
  completeness?: FuelSegmentCompleteness;
  from?: string;
  to?: string;
  limit: number;
  cursor?: string;
  appTimezone: string;
}

export async function listFuelSegments(
  pool: Pool,
  options: ListFuelSegmentsOptions,
): Promise<FuelSegmentListResponse> {
  if (options.from && options.to && options.from > options.to) {
    const message = 'La fecha Desde no puede ser posterior a Hasta.';
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, {
      from: [message],
      to: [message],
    });
  }
  const filters: string[] = [];
  const params: unknown[] = [];
  const push = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };

  if (options.unitId) filters.push(`s.unit_id = ${push(options.unitId.toLowerCase())}`);
  if (options.status) filters.push(`s.status = ${push(options.status)}`);
  if (options.completeness) filters.push(`s.completeness = ${push(options.completeness)}`);
  if (options.from) {
    const range = dayRangeInTimezone(options.appTimezone, options.from);
    filters.push(`s.opened_at >= ${push(range.from)}::timestamptz`);
  }
  if (options.to) {
    const range = dayRangeInTimezone(options.appTimezone, options.to);
    filters.push(`s.opened_at < ${push(range.to)}::timestamptz`);
  }
  const filterSql = filters.length > 0 ? `WHERE ${filters.join(' AND ')}` : '';
  const filterParams = [...params];

  let cursorSql = '';
  if (options.cursor) {
    const cursorRes = await pool.query<{
      id: string;
      unit_id: string;
      opened_at: Date | string;
      status: 'abierto' | 'cerrado';
      completeness: FuelSegmentCompleteness;
    }>(
      `SELECT id, unit_id, opened_at, status, completeness
         FROM fuel_segments
        WHERE id = $1`,
      [options.cursor],
    );
    const cursorRow = cursorRes.rows[0];
    if (!cursorRow) {
      const message = 'El cursor no corresponde a un tramo válido.';
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, { cursor: [message] });
    }
    let cursorValid = true;
    if (options.unitId && cursorRow.unit_id !== options.unitId.toLowerCase()) cursorValid = false;
    if (options.status && cursorRow.status !== options.status) cursorValid = false;
    if (options.completeness && cursorRow.completeness !== options.completeness) {
      cursorValid = false;
    }
    if (options.from) {
      const range = dayRangeInTimezone(options.appTimezone, options.from);
      if (new Date(cursorRow.opened_at).getTime() < new Date(range.from).getTime()) {
        cursorValid = false;
      }
    }
    if (options.to) {
      const range = dayRangeInTimezone(options.appTimezone, options.to);
      if (new Date(cursorRow.opened_at).getTime() >= new Date(range.to).getTime()) {
        cursorValid = false;
      }
    }
    if (!cursorValid) {
      const message = 'El cursor no corresponde al filtro de la consulta.';
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, { cursor: [message] });
    }
    const openedParam = push(cursorRow.opened_at);
    const idParam = push(cursorRow.id);
    cursorSql = `AND (s.opened_at, s.id) < (${openedParam}::timestamptz, ${idParam}::uuid)`;
  }

  const limitParam = push(options.limit + 1);
  const pageRes = await pool.query<SegmentDbRow>(
    `${SEGMENT_SELECT}
       ${filterSql}
       ${cursorSql}
      ORDER BY s.opened_at DESC, s.id DESC
      LIMIT ${limitParam}`,
    params,
  );
  const hasMore = pageRes.rows.length > options.limit;
  const pageRows = hasMore ? pageRes.rows.slice(0, options.limit) : pageRes.rows;
  const items = pageRows.map(mapSegmentSummary);
  const nextCursor = hasMore && pageRows.length > 0 ? pageRows[pageRows.length - 1]!.id : null;
  return { items, nextCursor };
}

async function loadSegmentLoads(
  client: DbClient,
  segment: SegmentDbRow,
): Promise<FuelSegmentLoad[]> {
  const loadsRes = await client.query<SegmentLoadRow>(
    `SELECT fl.id,
            fl.occurred_at,
            fl.captured_at,
            fl.captured_by,
            cb.full_name AS captured_by_name,
            fl.liters,
            fl.cost_mxn,
            fl.is_full,
            fl.corrected_at,
            EXISTS (SELECT 1 FROM fuel_load_photos p WHERE p.fuel_load_id = fl.id) AS has_photo
       FROM fuel_loads fl
       JOIN users cb ON cb.id = fl.captured_by
      WHERE fl.unit_id = $1
        AND (fl.occurred_at, fl.captured_at, fl.id) >= (
          SELECT occurred_at, captured_at, id FROM fuel_loads WHERE id = $2
        )
        AND (
          $3::uuid IS NULL
          OR (fl.occurred_at, fl.captured_at, fl.id) <= (
            SELECT occurred_at, captured_at, id FROM fuel_loads WHERE id = $3
          )
        )
      ORDER BY fl.occurred_at ASC, fl.captured_at ASC, fl.id ASC`,
    [segment.unit_id, segment.opened_by_load_id, segment.closed_by_load_id],
  );

  const rows = loadsRes.rows;
  if (!rows.some((row) => row.id === segment.opened_by_load_id)) {
    throw new AppError(
      500,
      ERROR_CODES.INTERNAL_ERROR,
      'El tramo no tiene su carga de apertura.',
    );
  }
  if (
    segment.status === 'cerrado' &&
    (segment.closed_by_load_id === null ||
      !rows.some((row) => row.id === segment.closed_by_load_id))
  ) {
    throw new AppError(500, ERROR_CODES.INTERNAL_ERROR, 'El tramo no tiene su carga de cierre.');
  }

  return rows.map((row) => ({
    id: row.id,
    role:
      row.id === segment.opened_by_load_id
        ? 'apertura'
        : segment.status === 'cerrado' && row.id === segment.closed_by_load_id
          ? 'cierre'
          : 'parcial',
    occurredAt: iso(row.occurred_at),
    capturedAt: iso(row.captured_at),
    liters: formatFixed(row.liters, 2),
    costMxn: formatFixed(row.cost_mxn, 2),
    isFull: row.is_full,
    capturedById: row.captured_by,
    capturedByName: row.captured_by_name,
    hasPhoto: row.has_photo === true,
    correctedAt: isoOrNull(row.corrected_at),
  }));
}

export async function loadFuelSegmentDetail(
  client: DbClient,
  segmentId: string,
): Promise<FuelSegmentDetail> {
  const segment = await loadSegmentRow(client, segmentId);
  if (!segment) segmentNotFound();

  const [loads, tripsRes] = await Promise.all([
    loadSegmentLoads(client, segment),
    client.query<SegmentTripRow>(
      `SELECT st.id,
              st.segment_id,
              st.trip_id,
              t.trip_number,
              st.portion,
              st.attribution_kind,
              st.distance_observed_m,
              st.distance_estimated_m,
              st.distance_m,
              st.estimated_gaps,
              st.unestimated_gaps,
              st.verdict,
              st.share_ratio,
              st.liters_attributed,
              st.cost_mxn_attributed,
              st.calculated_at
         FROM fuel_segment_trips st
         JOIN trips t ON t.id = st.trip_id
        WHERE st.segment_id = $1
        ORDER BY t.started_at ASC NULLS LAST, t.trip_number ASC, st.id ASC`,
      [segment.id],
    ),
  ]);

  return {
    segment: mapSegmentSummary(segment),
    loads,
    trips: tripsRes.rows.map(mapTripAttribution),
  };
}

export async function loadTripFuelAttribution(
  pool: Pool,
  tripId: string,
): Promise<TripFuelAttribution> {
  const tripRes = await pool.query<{ id: string; trip_number: number | string }>(
    `SELECT id, trip_number FROM trips WHERE id = $1`,
    [tripId],
  );
  const trip = tripRes.rows[0];
  if (!trip) tripNotFound();

  const res = await pool.query<{
    segment_id: string;
    segment_status: 'abierto' | 'cerrado';
    opened_at: Date | string;
    closed_at: Date | string | null;
    segment_frozen_at: Date | string | null;
    portion: FuelTripPortion;
    attribution_kind: 'reparto_del_tramo';
    distance_observed_m: number | string;
    distance_estimated_m: number | string;
    distance_m: number | string;
    estimated_gaps: unknown;
    unestimated_gaps: unknown;
    verdict: TripVerdict | null;
    share_ratio: string;
    liters_attributed: string;
    cost_mxn_attributed: string;
  }>(
    `SELECT st.segment_id,
            s.status AS segment_status,
            s.opened_at,
            s.closed_at,
            s.frozen_at AS segment_frozen_at,
            st.portion,
            st.attribution_kind,
            st.distance_observed_m,
            st.distance_estimated_m,
            st.distance_m,
            st.estimated_gaps,
            st.unestimated_gaps,
            st.verdict,
            st.share_ratio,
            st.liters_attributed,
            st.cost_mxn_attributed
       FROM fuel_segment_trips st
       JOIN fuel_segments s ON s.id = st.segment_id
      WHERE st.trip_id = $1
        AND s.status = 'cerrado'
      ORDER BY s.opened_at ASC, s.id ASC`,
    [tripId],
  );

  let litersCents = 0n;
  let costCents = 0n;
  const items = res.rows.map((row) => {
    const liters = formatFixed(row.liters_attributed, 2);
    const costMxn = formatFixed(row.cost_mxn_attributed, 2);
    litersCents += decimalCents(liters);
    costCents += decimalCents(costMxn);
    return {
      segmentId: row.segment_id,
      segmentStatus: row.segment_status,
      openedAt: iso(row.opened_at),
      closedAt: isoOrNull(row.closed_at),
      segmentFrozenAt: isoOrNull(row.segment_frozen_at),
      portion: row.portion,
      attributionKind: row.attribution_kind,
      distanceObservedM: Number(row.distance_observed_m),
      distanceEstimatedM: Number(row.distance_estimated_m),
      distanceM: Number(row.distance_m),
      estimatedGaps: parseJsonArray<FuelEstimatedGap>(row.estimated_gaps),
      unestimatedGaps: parseJsonArray<FuelUnestimatedGap>(row.unestimated_gaps),
      verdict: row.verdict,
      shareRatio: formatFixed(row.share_ratio, 8),
      litersAttributed: liters,
      costMxnAttributed: costMxn,
    };
  });

  return {
    tripId: trip.id,
    tripNumber: Number(trip.trip_number),
    items,
    totals: {
      liters: formatFuelDecimalCents(litersCents),
      costMxn: formatFuelDecimalCents(costCents),
    },
  };
}
