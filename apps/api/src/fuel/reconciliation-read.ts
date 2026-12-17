import type { Pool } from 'pg';
import type {
  FuelEstimatedGap,
  FuelSegmentCompleteness,
  FuelUnestimatedGap,
  TripVerdict,
} from '@geokontrol/core';
import {
  computePieceDistance,
  detectTripGaps,
  fuelGapPairKey,
  FuelRouteDeadlineError,
  resolveFuelRoutingVersion,
  type DetectedTripGap,
  type FuelGapCacheEntry,
  type FuelGapCacheWrite,
  type FuelGapRouteAdapter,
  type FuelPoint,
  type FuelTripPortion,
} from '@geokontrol/fuel';
import { PHONE_MATCH_SECONDS } from '@geokontrol/telemetry';
import type { OsrmRouteParams, OsrmRouteResult } from '../routing/osrm-client.js';
import type { DbClient } from '../db.js';
import type { FuelBudget } from './reconciliation-budget.js';

export interface FuelOsrmClient {
  route(
    params: OsrmRouteParams,
    options?: { timeoutMs?: number },
  ): Promise<
    Pick<OsrmRouteResult, 'outcome' | 'distanceMeters'> & {
      incidentDetail?: Record<string, unknown> | null;
    }
  >;
}

export interface FuelRouteBreaker {
  unavailable: boolean;
}

export interface SegmentRecalcRow {
  id: string;
  unit_id: string;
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
  updated_at: Date | string;
  fuel_reference_l100km: string | null;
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
  id: string;
  source: string;
  origin_time: Date | string;
  lat: string | number;
  lng: string | number;
  valid: boolean;
}

interface GapCacheRow {
  from_point_id: string;
  from_origin_time: Date | string;
  to_point_id: string;
  to_origin_time: Date | string;
  outcome: 'ruta_disponible' | 'fuera_de_cobertura';
  distance_m: number | string | null;
}

export interface ComputedPiece {
  tripId: string;
  portion: FuelTripPortion;
  distanceObservedM: number;
  distanceEstimatedM: number;
  distanceM: number;
  estimatedGaps: FuelEstimatedGap[];
  unestimatedGaps: FuelUnestimatedGap[];
  verdict: TripVerdict | null;
}

function createRouteAdapter(
  osrm: FuelOsrmClient,
  breaker: FuelRouteBreaker,
  budget: FuelBudget | undefined,
  osrmTimeoutMs: number,
): FuelGapRouteAdapter {
  return {
    async route(input) {
      if (breaker.unavailable) {
        return { outcome: 'ruteo_no_disponible', distanceMeters: null };
      }
      if (budget?.expired()) throw new FuelRouteDeadlineError();
      const remainingMs = budget?.remainingMs();
      if (remainingMs !== undefined && remainingMs <= 0) {
        throw new FuelRouteDeadlineError();
      }
      try {
        const timeoutMs =
          remainingMs === undefined ? osrmTimeoutMs : Math.min(osrmTimeoutMs, remainingMs);
        const deadlineConstrained = remainingMs !== undefined && remainingMs <= osrmTimeoutMs;
        const result = await new Promise<
          Awaited<ReturnType<FuelOsrmClient['route']>>
        >((resolve, reject) => {
          let settled = false;
          const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            if (deadlineConstrained) reject(new FuelRouteDeadlineError());
            else resolve({ outcome: 'ruteo_no_disponible', distanceMeters: null });
          }, timeoutMs);
          osrm.route(input, { timeoutMs }).then(
            (value) => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              resolve(value);
            },
            (error: unknown) => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              reject(error);
            },
          );
        });
        if (budget?.expired()) throw new FuelRouteDeadlineError();
        if (
          result.outcome === 'ruteo_no_disponible' &&
          deadlineConstrained &&
          result.incidentDetail?.reason === 'timeout'
        ) {
          // La llamada consumió el resto del presupuesto: no es un fallo de
          // OSRM que deba escribirse como comparación incompleta.
          throw new FuelRouteDeadlineError();
        }
        if (result.outcome === 'ruteo_no_disponible') breaker.unavailable = true;
        return { outcome: result.outcome, distanceMeters: result.distanceMeters };
      } catch (error) {
        if (error instanceof FuelRouteDeadlineError) throw error;
        if (budget?.expired()) throw new FuelRouteDeadlineError();
        breaker.unavailable = true;
        return { outcome: 'ruteo_no_disponible', distanceMeters: null };
      }
    },
  };
}

export async function loadSegmentRowForRecalc(
  client: DbClient,
  segmentId: string,
  lock = false,
): Promise<SegmentRecalcRow | null> {
  const res = await client.query<SegmentRecalcRow>(
    `SELECT s.id,
            s.unit_id,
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
            s.calculated_at,
            s.updated_at,
            u.fuel_reference_l100km
       FROM fuel_segments s
       JOIN units u ON u.id = s.unit_id
      WHERE s.id = $1${lock ? ' FOR UPDATE OF s' : ''}`,
    [segmentId],
  );
  return res.rows[0] ?? null;
}

async function loadCachedGaps(
  client: DbClient,
  gaps: readonly DetectedTripGap[],
  routingVersion: string,
): Promise<Map<string, FuelGapCacheEntry>> {
  const pointIds = [
    ...new Set(
      gaps
        .flatMap((gap) => [gap.from?.id, gap.to?.id])
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
    ),
  ];
  const result = new Map<string, FuelGapCacheEntry>();
  if (pointIds.length === 0) return result;
  const res = await client.query<GapCacheRow>(
    `SELECT from_point_id,
            from_origin_time,
            to_point_id,
            to_origin_time,
            outcome,
            distance_m
       FROM fuel_gap_estimates
      WHERE routing_version = $1
        AND from_point_id = ANY($2::uuid[])
        AND to_point_id = ANY($2::uuid[])`,
    [routingVersion, pointIds],
  );
  for (const row of res.rows) {
    const key = fuelGapPairKey(
      row.from_point_id,
      new Date(row.from_origin_time),
      row.to_point_id,
      new Date(row.to_origin_time),
    );
    result.set(key, {
      outcome: row.outcome,
      distanceMeters: row.distance_m === null ? null : Number(row.distance_m),
    });
  }
  return result;
}

// Fase de lectura: sin locks ni transacción abierta durante OSRM (AD-50).
export async function readSegmentPieces(
  pool: Pool,
  input: {
    unitId: string;
    openedAt: Date;
    closedAt: Date;
    osrm: FuelOsrmClient;
    breaker: FuelRouteBreaker;
    budget?: FuelBudget;
    osrmTimeoutMs: number;
    routingVersion?: string;
  },
): Promise<{
  pieces: ComputedPiece[];
  cacheWrites: Map<string, FuelGapCacheWrite>;
  routeUnavailable: boolean;
}> {
  const { unitId, openedAt, closedAt, osrm, breaker, budget, osrmTimeoutMs } = input;
  const routingVersion = resolveFuelRoutingVersion(input.routingVersion);
  const openedMs = openedAt.getTime();
  const closedMs = closedAt.getTime();

  const tripsRes = await pool.query<CandidateTripRow>(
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
    [unitId, openedAt, closedAt],
  );

  const matchMs = PHONE_MATCH_SECONDS * 1000;
  const tripWindows = tripsRes.rows
    .filter(
      (trip): trip is CandidateTripRow & { started_at: Date | string } =>
        trip.started_at !== null,
    )
    .map((trip) => {
      const startedMs = new Date(trip.started_at).getTime();
      const tripClosedMs = trip.closed_at === null ? null : new Date(trip.closed_at).getTime();
      const tripWindowEndMs = tripClosedMs ?? closedMs;
      return {
        tripId: trip.id,
        startedMs,
        tripClosedMs,
        rangeFrom: new Date(startedMs - matchMs),
        windowEnd: new Date(tripWindowEndMs + matchMs),
        isOpen: tripClosedMs === null,
      };
    });

  const pointsByTrip = new Map<string, PointDbRow[]>();
  if (tripWindows.length > 0) {
    const pointsRes = await pool.query<PointDbRow & { trip_id: string }>(
      `WITH trip_windows AS (
         SELECT *
           FROM unnest($1::uuid[], $2::timestamptz[], $3::timestamptz[], $4::boolean[])
             AS w(trip_id, range_from, window_end, is_open)
       )
       SELECT trip_id, id, source, origin_time, lat, lng, valid
         FROM (
           SELECT w.trip_id,
                  tp.id,
                  tp.source,
                  tp.origin_time,
                  tp.lat,
                  tp.lng,
                  tp.valid
             FROM trip_windows w
             JOIN telemetry_points tp
               ON tp.unit_id = $5
              AND tp.origin_time >= w.range_from
              AND tp.origin_time <= w.window_end
           UNION ALL
           SELECT w.trip_id,
                  tail.id,
                  tail.source,
                  tail.origin_time,
                  tail.lat,
                  tail.lng,
                  tail.valid
             FROM trip_windows w
             CROSS JOIN LATERAL (
               SELECT tp.id,
                      tp.source,
                      tp.origin_time,
                      tp.lat,
                      tp.lng,
                      tp.valid
                 FROM telemetry_points tp
                WHERE w.is_open
                  AND tp.unit_id = $5
                  AND tp.origin_time > w.window_end
                ORDER BY tp.origin_time ASC, tp.source ASC
                LIMIT 20
             ) tail
         ) points
        ORDER BY trip_id ASC, origin_time ASC, source ASC`,
      [
        tripWindows.map((window) => window.tripId),
        tripWindows.map((window) => window.rangeFrom),
        tripWindows.map((window) => window.windowEnd),
        tripWindows.map((window) => window.isOpen),
        unitId,
      ],
    );
    for (const row of pointsRes.rows) {
      const existing = pointsByTrip.get(row.trip_id);
      if (existing) existing.push(row);
      else pointsByTrip.set(row.trip_id, [row]);
    }
  }

  const pieces: ComputedPiece[] = [];
  const cacheWrites = new Map<string, FuelGapCacheWrite>();
  let routeUnavailable = false;
  const adapter = createRouteAdapter(osrm, breaker, budget, osrmTimeoutMs);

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

    const tripWindowEndMs = tripClosedMs ?? closedMs;
    const pointRows = pointsByTrip.get(trip.id) ?? [];
    const points: FuelPoint[] = pointRows.map((row) => ({
      id: row.id,
      source: row.source as FuelPoint['source'],
      originTime: new Date(row.origin_time),
      lat: Number(row.lat),
      lng: Number(row.lng),
      valid: row.valid,
    }));

    const tripStartedAt = new Date(startedMs);
    const tripEnd = new Date(tripWindowEndMs);
    let gaps: DetectedTripGap[] | undefined;
    let cachedGaps: Map<string, FuelGapCacheEntry> | undefined;
    if (trip.verdict !== 'completo') {
      gaps = detectTripGaps(points, tripStartedAt, tripEnd);
      cachedGaps = await loadCachedGaps(pool, gaps, routingVersion);
    }

    const computed = await computePieceDistance({
      points,
      tripStartedAt,
      tripEnd,
      pieceFrom: pieceStart,
      pieceTo: pieceEnd,
      verdict: trip.verdict,
      gaps,
      cachedGaps,
      route: adapter,
    });
    if (computed.routeUnavailable) routeUnavailable = true;
    for (const write of computed.cacheWrites) {
      cacheWrites.set(
        fuelGapPairKey(
          write.fromPointId,
          write.fromOriginTime,
          write.toPointId,
          write.toOriginTime,
        ),
        write,
      );
    }
    pieces.push({
      tripId: trip.id,
      portion,
      distanceObservedM: computed.distanceObservedM,
      distanceEstimatedM: computed.distanceEstimatedM,
      distanceM: computed.distanceM,
      estimatedGaps: computed.estimatedGaps,
      unestimatedGaps: computed.unestimatedGaps,
      verdict: trip.verdict,
    });
  }

  return { pieces, cacheWrites, routeUnavailable };
}
