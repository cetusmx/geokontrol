import type { Pool } from 'pg';
import {
  FUEL_GAP_RETRY_MAX_MINUTES,
  FUEL_GAP_RETRY_MINUTES,
  FUEL_RECONCILE_BATCH_SIZE,
  formatFuelDecimalCents,
  type FuelEstimatedGap,
  type FuelSegmentCompleteness,
  type FuelSegmentReason,
  type FuelUnestimatedGap,
  type ReconcileFuelRequest,
  type ReconcileFuelResponse,
  type TripVerdict,
} from '@geokontrol/core';
import {
  computePieceDistance,
  computeSegmentComparison,
  detectTripGaps,
  distributeAttribution,
  fuelGapPairKey,
  loadCents,
  type ComputedSegmentComparison,
  type DetectedTripGap,
  type FuelGapCacheEntry,
  type FuelGapCacheWrite,
  type FuelGapRouteAdapter,
  type FuelPoint,
  type FuelTripPortion,
} from '@geokontrol/fuel';
import { PHONE_MATCH_SECONDS, loadTrackingSettings } from '@geokontrol/telemetry';
import type { OsrmRouteParams, OsrmRouteResult } from '../routing/osrm-client.js';
import { withTransaction, type DbClient } from '../db.js';

export interface FuelOsrmClient {
  route(params: OsrmRouteParams): Promise<Pick<OsrmRouteResult, 'outcome' | 'distanceMeters'>>;
}

export interface FuelRouteBreaker {
  unavailable: boolean;
}

interface SegmentRecalcRow {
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

interface ComputedPiece {
  tripId: string;
  portion: FuelTripPortion;
  distanceObservedM: number;
  distanceEstimatedM: number;
  distanceM: number;
  estimatedGaps: FuelEstimatedGap[];
  unestimatedGaps: FuelUnestimatedGap[];
  verdict: TripVerdict | null;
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

function createRouteAdapter(
  osrm: FuelOsrmClient,
  breaker: FuelRouteBreaker,
): FuelGapRouteAdapter {
  return {
    async route(input) {
      if (breaker.unavailable) {
        return { outcome: 'ruteo_no_disponible', distanceMeters: null };
      }
      try {
        const result = await osrm.route(input);
        if (result.outcome === 'ruteo_no_disponible') breaker.unavailable = true;
        return { outcome: result.outcome, distanceMeters: result.distanceMeters };
      } catch {
        breaker.unavailable = true;
        return { outcome: 'ruteo_no_disponible', distanceMeters: null };
      }
    },
  };
}

async function loadSegmentRowForRecalc(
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

async function insertComparisonVersion(
  client: DbClient,
  input: {
    segmentId: string;
    liters: string;
    distanceM: number;
    completeness: FuelSegmentCompleteness;
    reasons: readonly FuelSegmentReason[];
    referenceL100km: string | null;
    evaluatedAt: Date;
  },
): Promise<ComputedSegmentComparison> {
  const versionRes = await client.query<{ max: number | string }>(
    `SELECT COALESCE(MAX(version), 0) AS max
       FROM fuel_segment_comparisons
      WHERE segment_id = $1`,
    [input.segmentId],
  );
  const nextVersion = Number(versionRes.rows[0]?.max ?? 0) + 1;
  await client.query(
    `UPDATE fuel_segment_comparisons
        SET is_current = false
      WHERE segment_id = $1 AND is_current`,
    [input.segmentId],
  );
  const comparison = computeSegmentComparison({
    liters: input.liters,
    distanceM: input.distanceM,
    completeness: input.completeness,
    incompleteReasons: input.reasons,
    referenceL100km: input.referenceL100km,
  });
  await client.query(
    `INSERT INTO fuel_segment_comparisons (
       segment_id, version, evaluated_at, reference_l100km, consumption_l100km,
       deviation_pct, is_complete, incomplete_reasons, is_current
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, true)`,
    [
      input.segmentId,
      nextVersion,
      input.evaluatedAt,
      comparison.referenceL100km,
      comparison.consumptionL100km,
      comparison.deviationPct,
      comparison.isComplete,
      JSON.stringify(comparison.incompleteReasons),
    ],
  );
  return comparison;
}

async function loadCachedGaps(
  client: DbClient,
  gaps: readonly DetectedTripGap[],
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
      WHERE from_point_id = ANY($1::uuid[])
        AND to_point_id = ANY($1::uuid[])`,
    [pointIds],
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

function retryDelayMinutes(attempts: number): number {
  const index = Math.min(Math.max(attempts - 1, 0), FUEL_GAP_RETRY_MINUTES.length - 1);
  return Math.min(FUEL_GAP_RETRY_MINUTES[index]!, FUEL_GAP_RETRY_MAX_MINUTES);
}

export async function recalculateSegment(
  pool: Pool,
  segmentId: string,
  osrm: FuelOsrmClient,
  options: { now?: Date; breaker?: FuelRouteBreaker } = {},
): Promise<'recalculated' | 'retried' | 'skipped'> {
  const now = options.now ?? new Date();
  const breaker = options.breaker ?? { unavailable: false };
  const id = segmentId.toLowerCase();

  // Marca de tiempo de la base para no borrar una solicitud que llegue
  // mientras se consulta OSRM (se preserva para el siguiente ciclo).
  const snapshotRes = await pool.query<{ snapshot: Date | string }>(
    'SELECT now() AS snapshot',
  );
  const signalSnapshotAt = new Date(snapshotRes.rows[0]?.snapshot ?? now);

  // Fase de lectura: sin locks ni transacción abierta durante OSRM (AD-50).
  const initial = await loadSegmentRowForRecalc(pool, id);
  if (!initial) return 'skipped';
  if (initial.frozen_at !== null) return 'skipped';
  if (initial.status !== 'cerrado' || initial.closed_at === null) return 'skipped';
  const initialUpdatedMs = new Date(initial.updated_at).getTime();

  const openedAt = new Date(initial.opened_at);
  const closedAt = new Date(initial.closed_at);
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
    [initial.unit_id, openedAt, closedAt],
  );

  const matchMs = PHONE_MATCH_SECONDS * 1000;
  const pieces: ComputedPiece[] = [];
  const cacheWrites = new Map<string, FuelGapCacheWrite>();
  let routeUnavailable = false;
  const adapter = createRouteAdapter(osrm, breaker);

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
    const windowEnd = new Date(tripWindowEndMs + matchMs);
    const pointsRes = await pool.query<PointDbRow>(
      `SELECT id, source, origin_time, lat, lng, valid
         FROM telemetry_points
        WHERE unit_id = $1
          AND origin_time >= $2
          AND origin_time <= $3
        ORDER BY origin_time ASC, source ASC`,
      [initial.unit_id, new Date(startedMs - matchMs), windowEnd],
    );
    const pointRows = [...pointsRes.rows];
    if (tripClosedMs === null) {
      const nextRes = await pool.query<PointDbRow>(
        `SELECT id, source, origin_time, lat, lng, valid
           FROM telemetry_points
          WHERE unit_id = $1
            AND origin_time > $2
          ORDER BY origin_time ASC, source ASC
          LIMIT 20`,
        [initial.unit_id, windowEnd],
      );
      pointRows.push(...nextRes.rows);
    }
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
      cachedGaps = await loadCachedGaps(pool, gaps);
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

  // Fase de escritura corta: si otro proceso congeló o cambió el tramo, se
  // respeta lo congelado; si las fronteras cambiaron, se abandona para que la
  // siguiente señal lo recalcule.
  return withTransaction(pool, async (client) => {
    const locked = await loadSegmentRowForRecalc(client, id, true);
    if (!locked) return 'skipped';
    if (locked.frozen_at !== null) return 'skipped';
    if (locked.status !== 'cerrado' || locked.closed_at === null) return 'skipped';
    if (
      new Date(locked.opened_at).getTime() !== openedMs ||
      new Date(locked.closed_at).getTime() !== closedMs ||
      new Date(locked.updated_at).getTime() !== initialUpdatedMs
    ) {
      return 'skipped';
    }

    const totalObserved = pieces.reduce((sum, piece) => sum + piece.distanceObservedM, 0);
    const totalEstimated = pieces.reduce((sum, piece) => sum + piece.distanceEstimatedM, 0);
    const totalDistance = totalObserved + totalEstimated;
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
      for (const piece of pieces) {
        if (piece.unestimatedGaps.length > 0) {
          reasons.push({ code: 'hueco_sin_estimar', tripId: piece.tripId, detail: null });
        }
      }
    }
    const completeness: FuelSegmentCompleteness =
      reasons.length === 0 ? 'completo' : 'incompleto';

    const totals = loadCents(locked.liters, locked.cost_mxn);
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
    const calculatedAt = now;

    await client.query(`DELETE FROM fuel_segment_trips WHERE segment_id = $1`, [locked.id]);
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
           $4, $5, $6,
           $7::jsonb, $8::jsonb, $9,
           $10, $11, $12,
           'reparto_del_tramo', $13
         )`,
        [
          locked.id,
          row.tripId,
          row.portion,
          piece.distanceObservedM,
          piece.distanceEstimatedM,
          piece.distanceM,
          JSON.stringify(piece.estimatedGaps),
          JSON.stringify(piece.unestimatedGaps),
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
              estimated_distance_m = $3,
              distance_m = $4,
              completeness = $5,
              incomplete_reasons = $6::jsonb,
              calculated_at = $7,
              updated_at = now()
        WHERE id = $1 AND frozen_at IS NULL`,
      [
        locked.id,
        totalObserved,
        totalEstimated,
        totalDistance,
        completeness,
        JSON.stringify(reasons),
        calculatedAt,
      ],
    );

    await insertComparisonVersion(client, {
      segmentId: locked.id,
      liters: locked.liters,
      distanceM: totalDistance,
      completeness,
      reasons,
      referenceL100km: locked.fuel_reference_l100km,
      evaluatedAt: calculatedAt,
    });

    for (const write of cacheWrites.values()) {
      await client.query(
        `INSERT INTO fuel_gap_estimates (
           from_point_id, from_origin_time, to_point_id, to_origin_time,
           from_lat, from_lng, to_lat, to_lng, outcome, distance_m, estimated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (from_point_id, from_origin_time, to_point_id, to_origin_time)
         DO UPDATE SET
           outcome = EXCLUDED.outcome,
           distance_m = EXCLUDED.distance_m,
           estimated_at = EXCLUDED.estimated_at`,
        [
          write.fromPointId,
          write.fromOriginTime,
          write.toPointId,
          write.toOriginTime,
          write.fromLat,
          write.fromLng,
          write.toLat,
          write.toLng,
          write.outcome,
          write.distanceMeters,
          calculatedAt,
        ],
      );
    }

    const existingRequest = await client.query<{ attempts: number | string }>(
      `SELECT attempts
         FROM fuel_segment_recalc_requests
        WHERE segment_id = $1
        FOR UPDATE`,
      [locked.id],
    );
    if (routeUnavailable) {
      const previousAttempts = Number(existingRequest.rows[0]?.attempts ?? 0);
      const attempts = previousAttempts + 1;
      const waitMinutes = retryDelayMinutes(attempts);
      const nextAttemptAt = new Date(now.getTime() + waitMinutes * 60_000);
      await client.query(
        `INSERT INTO fuel_segment_recalc_requests (
           segment_id, reason, requested_at, next_attempt_at, attempts, last_error
         )
         VALUES ($1, 'reintento_osrm', $2, $3, $4, 'ruteo_no_disponible')
         ON CONFLICT (segment_id) DO UPDATE SET
           reason = EXCLUDED.reason,
           requested_at = EXCLUDED.requested_at,
           next_attempt_at = EXCLUDED.next_attempt_at,
           attempts = EXCLUDED.attempts,
           last_error = EXCLUDED.last_error`,
        [locked.id, now, nextAttemptAt, attempts],
      );
      return 'retried';
    }
    await client.query(
      `DELETE FROM fuel_segment_recalc_requests
        WHERE segment_id = $1
          AND requested_at <= $2`,
      [locked.id, signalSnapshotAt],
    );
    return 'recalculated';
  });
}

export interface RecalculateSegmentsResult {
  recalculated: number;
  retried: number;
  failed: number;
}

export async function recalculateSegments(
  pool: Pool,
  segmentIds: string[],
  osrm: FuelOsrmClient,
  options: {
    now?: Date;
    breaker?: FuelRouteBreaker;
    failureReason?: 'carga' | 'correccion';
  } = {},
): Promise<RecalculateSegmentsResult> {
  const result: RecalculateSegmentsResult = { recalculated: 0, retried: 0, failed: 0 };
  const breaker = options.breaker ?? { unavailable: false };
  const now = options.now ?? new Date();
  const unique = [...new Set(segmentIds.map((id) => id.toLowerCase()))];
  for (const segmentId of unique) {
    try {
      const outcome = await recalculateSegment(pool, segmentId, osrm, { now, breaker });
      if (outcome === 'recalculated') result.recalculated += 1;
      else if (outcome === 'retried') result.retried += 1;
    } catch {
      result.failed += 1;
      if (options.failureReason !== undefined) {
        await pool
          .query(
            `INSERT INTO fuel_segment_recalc_requests (
               segment_id, reason, requested_at, next_attempt_at, attempts, last_error
             )
             VALUES ($1, $2, now(), now(), 0, 'recalculo_fallido')
             ON CONFLICT (segment_id) DO UPDATE SET
               reason = EXCLUDED.reason,
               requested_at = now(),
               next_attempt_at = now(),
               attempts = 0,
               last_error = EXCLUDED.last_error`,
            [segmentId, options.failureReason],
          )
          .catch(() => undefined);
      }
    }
  }
  return result;
}

async function selectReconcileBatch(pool: Pool, now: Date): Promise<string[]> {
  const due = await pool.query<{ segment_id: string }>(
    `SELECT r.segment_id
       FROM fuel_segment_recalc_requests r
       JOIN fuel_segments s ON s.id = r.segment_id
      WHERE r.next_attempt_at <= $1
        AND s.status = 'cerrado'
        AND s.frozen_at IS NULL
      ORDER BY r.next_attempt_at ASC, r.segment_id ASC
      LIMIT $2`,
    [now, FUEL_RECONCILE_BATCH_SIZE],
  );
  const ids = due.rows.map((row) => row.segment_id);
  const remaining = FUEL_RECONCILE_BATCH_SIZE - ids.length;
  if (remaining <= 0) return ids;
  const backfill = await pool.query<{ id: string }>(
    `SELECT s.id
       FROM fuel_segments s
      WHERE s.status = 'cerrado'
        AND s.frozen_at IS NULL
        AND s.calculated_at IS NULL
        AND NOT (s.id = ANY($1::uuid[]))
      ORDER BY s.closed_at ASC, s.id ASC
      LIMIT $2`,
    [ids, remaining],
  );
  for (const row of backfill.rows) ids.push(row.id);
  return ids;
}

async function segmentFreezeEligible(
  client: DbClient,
  segment: SegmentRecalcRow,
  reconciliationHours: number,
  now: Date,
): Promise<boolean> {
  if (segment.status !== 'cerrado' || segment.frozen_at !== null || segment.closed_at === null) {
    return false;
  }
  const pending = await client.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM fuel_segment_recalc_requests WHERE segment_id = $1
     ) AS exists`,
    [segment.id],
  );
  if (pending.rows[0]?.exists === true) return false;

  const pieces = await client.query<{ total: number | string; unfrozen: number | string }>(
    `SELECT COUNT(*) AS total,
            COUNT(*) FILTER (
              WHERE v.trip_id IS NULL OR v.frozen_at IS NULL
            ) AS unfrozen
       FROM fuel_segment_trips st
       LEFT JOIN trip_verdicts v ON v.trip_id = st.trip_id
      WHERE st.segment_id = $1`,
    [segment.id],
  );
  const total = Number(pieces.rows[0]?.total ?? 0);
  const unfrozen = Number(pieces.rows[0]?.unfrozen ?? 0);
  if (total > 0) return unfrozen === 0;

  const overlappingTrips = await client.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1
         FROM trips t
        WHERE t.unit_id = $1
          AND t.status <> 'cancelado'
          AND t.started_at IS NOT NULL
          AND (
            (t.started_at >= $2 AND t.started_at < $3)
            OR (t.started_at < $2 AND (t.closed_at IS NULL OR t.closed_at > $2))
          )
     ) AS exists`,
    [segment.unit_id, new Date(segment.opened_at), new Date(segment.closed_at)],
  );
  if (overlappingTrips.rows[0]?.exists === true) return false;

  const closedMs = new Date(segment.closed_at).getTime();
  return closedMs <= now.getTime() - reconciliationHours * 3_600_000;
}

export async function freezeEligibleSegments(
  pool: Pool,
  now = new Date(),
): Promise<{ frozen: number; failed: number }> {
  const settings = await loadTrackingSettings(pool);
  const hours = settings.verdictReconciliationHours;
  const candidateRes = await pool.query<{ id: string }>(
    `SELECT s.id
       FROM fuel_segments s
      WHERE s.status = 'cerrado'
        AND s.frozen_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM fuel_segment_recalc_requests r WHERE r.segment_id = s.id
        )
        AND (
          (
            EXISTS (SELECT 1 FROM fuel_segment_trips st WHERE st.segment_id = s.id)
            AND NOT EXISTS (
              SELECT 1
                FROM fuel_segment_trips st
                LEFT JOIN trip_verdicts v ON v.trip_id = st.trip_id
               WHERE st.segment_id = s.id
                 AND (v.trip_id IS NULL OR v.frozen_at IS NULL)
            )
          )
          OR (
            NOT EXISTS (SELECT 1 FROM fuel_segment_trips st WHERE st.segment_id = s.id)
            AND s.closed_at <= $1::timestamptz - ($2::int * interval '1 hour')
            AND NOT EXISTS (
              SELECT 1
                FROM trips t
               WHERE t.unit_id = s.unit_id
                 AND t.status <> 'cancelado'
                 AND t.started_at IS NOT NULL
                 AND (
                   (t.started_at >= s.opened_at AND t.started_at < s.closed_at)
                   OR (t.started_at < s.opened_at AND (t.closed_at IS NULL OR t.closed_at > s.opened_at))
                 )
            )
          )
        )
      ORDER BY s.closed_at ASC, s.id ASC`,
    [now, hours],
  );

  let frozen = 0;
  let failed = 0;
  for (const candidate of candidateRes.rows) {
    try {
      const didFreeze = await withTransaction(pool, async (client) => {
        const segment = await loadSegmentRowForRecalc(client, candidate.id, true);
        if (!segment) return false;
        if (!(await segmentFreezeEligible(client, segment, hours, now))) return false;

        const storedReasons = parseJsonArray<FuelSegmentReason>(segment.incomplete_reasons);
        const effectiveCompleteness: FuelSegmentCompleteness =
          segment.completeness === 'sin_calcular' ? 'incompleto' : segment.completeness;
        const reasons =
          segment.completeness === 'sin_calcular' && storedReasons.length === 0
            ? [{ code: 'sin_viajes' as const, tripId: null, detail: null }]
            : storedReasons;
        const closedAt = new Date(segment.closed_at!);
        const frozenAt = closedAt.getTime() > now.getTime() ? closedAt : now;
        if (segment.completeness === 'sin_calcular') {
          await client.query(
            `UPDATE fuel_segments
                SET completeness = $2,
                    incomplete_reasons = $3::jsonb,
                    calculated_at = COALESCE(calculated_at, $4),
                    updated_at = now()
              WHERE id = $1`,
            [segment.id, effectiveCompleteness, JSON.stringify(reasons), frozenAt],
          );
        }
        await insertComparisonVersion(client, {
          segmentId: segment.id,
          liters: segment.liters,
          distanceM: Number(segment.distance_m),
          completeness: effectiveCompleteness,
          reasons,
          referenceL100km: segment.fuel_reference_l100km,
          evaluatedAt: frozenAt,
        });
        const updated = await client.query(
          `UPDATE fuel_segments
              SET frozen_at = $2,
                  updated_at = now()
            WHERE id = $1
              AND frozen_at IS NULL`,
          [segment.id, frozenAt],
        );
        return (updated.rowCount ?? 0) > 0;
      });
      if (didFreeze) frozen += 1;
    } catch {
      failed += 1;
    }
  }
  return { frozen, failed };
}

export async function reconcileFuel(
  pool: Pool,
  osrm: FuelOsrmClient,
  request: ReconcileFuelRequest,
  now = new Date(),
): Promise<ReconcileFuelResponse> {
  const breaker: FuelRouteBreaker = { unavailable: false };
  let segmentIds: string[];
  if (request.segmentIds !== undefined && request.segmentIds.length > 0) {
    segmentIds = [...new Set(request.segmentIds.map((id) => id.toLowerCase()))];
  } else {
    segmentIds = await selectReconcileBatch(pool, now);
  }

  const recalculated = await recalculateSegments(pool, segmentIds, osrm, {
    now,
    breaker,
  });
  let frozen = 0;
  let freezeFailed = 0;
  if (request.includeFreeze !== false) {
    const freezeResult = await freezeEligibleSegments(pool, now);
    frozen = freezeResult.frozen;
    freezeFailed = freezeResult.failed;
  }
  return {
    recalculated: recalculated.recalculated,
    retried: recalculated.retried,
    frozen,
    failed: recalculated.failed + freezeFailed,
  };
}
