import {
  COVERAGE_CELL_MINUTES,
  type FuelEstimatedGap,
  type FuelGapUnestimatedReason,
  type FuelUnestimatedGap,
  type TripVerdict,
} from '@geokontrol/core';
import { classifyPreferred, haversineMeters } from '@geokontrol/telemetry';

export interface FuelPoint {
  id?: string;
  source: 'localizador' | 'telefono';
  originTime: Date;
  lat: number;
  lng: number;
  valid: boolean;
}

interface EffectivePoint {
  id?: string;
  time: number;
  originTime: Date;
  lat: number;
  lng: number;
}

function orderedEffectivePoints(points: readonly FuelPoint[]): EffectivePoint[] {
  const ordered = [...points].sort((left, right) => {
    const timeDiff = left.originTime.getTime() - right.originTime.getTime();
    if (timeDiff !== 0) return timeDiff;
    return left.source < right.source ? -1 : left.source > right.source ? 1 : 0;
  });
  const preferred = classifyPreferred(
    ordered.map((point) => ({
      source: point.source,
      originTime: point.originTime,
      lat: point.lat,
      lng: point.lng,
      valid: point.valid,
    })),
  );
  const effective: EffectivePoint[] = [];
  for (const [index, point] of ordered.entries()) {
    if (!preferred[index] || !point.valid) continue;
    effective.push({
      id: point.id,
      time: point.originTime.getTime(),
      originTime: point.originTime,
      lat: point.lat,
      lng: point.lng,
    });
  }
  return effective;
}

function interpolateAt(points: readonly EffectivePoint[], time: number): EffectivePoint | null {
  if (points.length === 0) return null;
  const first = points[0]!;
  const last = points[points.length - 1]!;

  if (time < first.time || time > last.time) return null;

  let previous: EffectivePoint | null = null;
  let next: EffectivePoint | null = null;
  for (const point of points) {
    if (point.time <= time) {
      previous = point;
      continue;
    }
    next = point;
    break;
  }

  if (previous !== null && previous.time === time) {
    return { ...previous, time };
  }
  if (previous === null || next === null) return null;

  const span = next.time - previous.time;
  if (span <= 0) return { ...previous, time };
  const fraction = (time - previous.time) / span;
  return {
    time,
    originTime: new Date(time),
    lat: previous.lat + fraction * (next.lat - previous.lat),
    lng: previous.lng + fraction * (next.lng - previous.lng),
  };
}

function pushNode(nodes: EffectivePoint[], node: EffectivePoint | null): void {
  if (node === null) return;
  const previous = nodes[nodes.length - 1];
  if (
    previous &&
    previous.time === node.time &&
    previous.lat === node.lat &&
    previous.lng === node.lng
  ) {
    return;
  }
  nodes.push(node);
}

function buildPieceNodes(
  effective: readonly EffectivePoint[],
  fromMs: number,
  toMs: number,
): EffectivePoint[] {
  const nodes: EffectivePoint[] = [];
  pushNode(nodes, interpolateAt(effective, fromMs));
  for (const point of effective) {
    if (point.time > fromMs && point.time < toMs) pushNode(nodes, point);
  }
  pushNode(nodes, interpolateAt(effective, toMs));
  return nodes;
}

/**
 * Distancia observada en metros de una pieza `[from, to]` sobre la trayectoria
 * de puntos preferidos válidos (`E04-REQ-38`..`E04-REQ-42`, `AD-45`).
 *
 * Los cortes que caen dentro de una pierna se interpolan linealmente por tiempo
 * entre los dos puntos que los rodean; un corte antes del primer punto o
 * después del último no extrapola (aporta distancia 0 de ese lado). La
 * distancia se redondea a metros enteros por pieza y nunca usa OSRM.
 */
export function computeObservedDistance(
  points: readonly FuelPoint[],
  from: Date,
  to: Date,
): number {
  const fromMs = from.getTime();
  const toMs = to.getTime();
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) return 0;

  const effective = orderedEffectivePoints(points);
  if (effective.length === 0) return 0;

  const nodes = buildPieceNodes(effective, fromMs, toMs);
  let meters = 0;
  for (let index = 1; index < nodes.length; index += 1) {
    const previous = nodes[index - 1]!;
    const current = nodes[index]!;
    if (current.time < previous.time) continue;
    meters += haversineMeters(previous, current);
  }
  return Math.round(meters);
}

export type GapBoundaryReason = Extract<
  FuelGapUnestimatedReason,
  'sin_punto_antes' | 'sin_punto_despues'
>;

export interface FuelGapEndpoint {
  id?: string;
  originTime: Date;
  lat: number;
  lng: number;
}

export interface DetectedTripGap {
  fromAt: Date;
  toAt: Date;
  from: FuelGapEndpoint | null;
  to: FuelGapEndpoint | null;
  boundaryReason: GapBoundaryReason | null;
}

function toEndpoint(point: EffectivePoint): FuelGapEndpoint {
  return {
    id: point.id,
    originTime: point.originTime,
    lat: point.lat,
    lng: point.lng,
  };
}

/**
 * Detecta los huecos de telemetría de un viaje como rachas máximas de celdas de
 * diez minutos sin punto preferido válido, ancladas en `tripStartedAt`
 * (`E04-REQ-48`, `AD-46`, `AD-38`). Un hueco interno tiene punto real antes y
 * después; los que tocan un borde del intervalo quedan con su motivo
 * (`sin_punto_antes` / `sin_punto_despues`) y no se estiman.
 */
export function detectTripGaps(
  points: readonly FuelPoint[],
  tripStartedAt: Date,
  tripEnd: Date,
): DetectedTripGap[] {
  const startMs = tripStartedAt.getTime();
  const endMs = tripEnd.getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return [];

  const effective = orderedEffectivePoints(points).filter(
    (point) => point.time >= startMs && point.time <= endMs,
  );
  const cellMs = COVERAGE_CELL_MINUTES * 60_000;
  const cells = Math.ceil((endMs - startMs) / cellMs);
  const covered = new Set<number>();
  for (const point of effective) {
    const cell = Math.floor((point.time - startMs) / cellMs);
    if (cell >= 0 && cell < cells) covered.add(cell);
  }

  const gaps: DetectedTripGap[] = [];
  let cell = 0;
  while (cell < cells) {
    if (covered.has(cell)) {
      cell += 1;
      continue;
    }
    const startCell = cell;
    while (cell < cells && !covered.has(cell)) cell += 1;
    const endCell = cell - 1;
    const runStartMs = startMs + startCell * cellMs;
    const runEndMs = Math.min(startMs + (endCell + 1) * cellMs, endMs);

    let before: EffectivePoint | null = null;
    for (const point of effective) {
      if (point.time < runStartMs) before = point;
      else break;
    }
    let after: EffectivePoint | null = null;
    for (const point of effective) {
      if (point.time >= runEndMs) {
        after = point;
        break;
      }
    }

    if (before !== null && after !== null) {
      gaps.push({
        fromAt: before.originTime,
        toAt: after.originTime,
        from: toEndpoint(before),
        to: toEndpoint(after),
        boundaryReason: null,
      });
    } else if (before === null && after !== null) {
      gaps.push({
        fromAt: new Date(startMs),
        toAt: after.originTime,
        from: null,
        to: toEndpoint(after),
        boundaryReason: 'sin_punto_antes',
      });
    } else if (before !== null && after === null) {
      gaps.push({
        fromAt: before.originTime,
        toAt: new Date(endMs),
        from: toEndpoint(before),
        to: null,
        boundaryReason: 'sin_punto_despues',
      });
    } else {
      gaps.push({
        fromAt: new Date(startMs),
        toAt: new Date(endMs),
        from: null,
        to: null,
        boundaryReason: 'sin_punto_antes',
      });
    }
  }
  return gaps;
}

export interface FuelGapCacheEntry {
  outcome: 'ruta_disponible' | 'fuera_de_cobertura';
  distanceMeters: number | null;
}

export interface FuelGapRouteAdapter {
  route(input: {
    originLat: number;
    originLng: number;
    destLat: number;
    destLng: number;
  }): Promise<{
    outcome: 'ruta_disponible' | 'fuera_de_cobertura' | 'ruteo_no_disponible';
    distanceMeters: number | null;
  }>;
}

/**
 * Señal de presupuesto agotado durante la estimación de huecos: no es un
 * fallo de OSRM y debe abortar el tramo sin escribir (`AD-56`).
 */
export class FuelRouteDeadlineError extends Error {
  constructor() {
    super('Presupuesto de reconciliación de combustible agotado.');
    this.name = 'FuelRouteDeadlineError';
  }
}

export interface FuelGapCacheWrite {
  fromPointId: string;
  fromOriginTime: Date;
  toPointId: string;
  toOriginTime: Date;
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  outcome: 'ruta_disponible' | 'fuera_de_cobertura';
  distanceMeters: number | null;
}

export function fuelGapPairKey(
  fromPointId: string,
  fromOriginTime: Date | string,
  toPointId: string,
  toOriginTime: Date | string,
): string {
  const fromIso =
    typeof fromOriginTime === 'string'
      ? new Date(fromOriginTime).toISOString()
      : fromOriginTime.toISOString();
  const toIso =
    typeof toOriginTime === 'string'
      ? new Date(toOriginTime).toISOString()
      : toOriginTime.toISOString();
  return `${fromPointId}|${fromIso}|${toPointId}|${toIso}`;
}

export interface ComputePieceDistanceOptions {
  points: readonly FuelPoint[];
  tripStartedAt: Date;
  tripEnd: Date;
  pieceFrom: Date;
  pieceTo: Date;
  verdict: TripVerdict | null;
  gaps?: readonly DetectedTripGap[];
  cachedGaps?: ReadonlyMap<string, FuelGapCacheEntry>;
  route?: FuelGapRouteAdapter;
}

export interface ComputedPieceDistance {
  distanceObservedM: number;
  distanceEstimatedM: number;
  distanceM: number;
  estimatedGaps: FuelEstimatedGap[];
  unestimatedGaps: FuelUnestimatedGap[];
  /** `true` si algún hueco quedó con `ruteo_no_disponible` y debe reintentarse. */
  routeUnavailable: boolean;
  cacheWrites: FuelGapCacheWrite[];
}

interface ResolvedGap {
  gap: DetectedTripGap;
  estimated: boolean;
  distanceM: number;
  reason: FuelGapUnestimatedReason | null;
}

function decisiveRound(value: number): number {
  return Math.round(value);
}

/**
 * Distancia de una pieza `[pieceFrom, pieceTo]` con detección de huecos y
 * estimación OSRM solo para viajes cuyo veredicto guardado no es `completo`
 * (`E04-REQ-47`..`E04-REQ-49`, `AD-46`).
 *
 * La cuerda entre los extremos de un hueco nunca se suma como observada; si el
 * hueco se estima, su distancia se reparte entre las piezas por la misma
 * fracción temporal del corte. Un fallo `ruteo_no_disponible` no se cachea y
 * detiene las llamadas restantes de la corrida.
 */
export async function computePieceDistance(
  options: ComputePieceDistanceOptions,
): Promise<ComputedPieceDistance> {
  const {
    points,
    tripStartedAt,
    tripEnd,
    pieceFrom,
    pieceTo,
    verdict,
    cachedGaps,
    route,
  } = options;

  if (verdict === 'completo') {
    const observed = computeObservedDistance(points, pieceFrom, pieceTo);
    return {
      distanceObservedM: observed,
      distanceEstimatedM: 0,
      distanceM: observed,
      estimatedGaps: [],
      unestimatedGaps: [],
      routeUnavailable: false,
      cacheWrites: [],
    };
  }

  const pieceFromMs = pieceFrom.getTime();
  const pieceToMs = pieceTo.getTime();
  const gaps = (options.gaps ?? detectTripGaps(points, tripStartedAt, tripEnd)).filter(
    (gap) =>
      Math.min(pieceToMs, gap.toAt.getTime()) > Math.max(pieceFromMs, gap.fromAt.getTime()),
  );
  const cacheWrites: FuelGapCacheWrite[] = [];
  let routeUnavailable = false;
  const resolved: ResolvedGap[] = [];

  for (const gap of gaps) {
    if (gap.boundaryReason !== null || gap.from === null || gap.to === null) {
      resolved.push({
        gap,
        estimated: false,
        distanceM: 0,
        reason: gap.boundaryReason ?? 'sin_punto_antes',
      });
      continue;
    }

    const fromId = gap.from.id ?? '';
    const toId = gap.to.id ?? '';
    const key = fuelGapPairKey(fromId, gap.from.originTime, toId, gap.to.originTime);
    const cached = cachedGaps?.get(key);
    if (cached !== undefined) {
      const distance =
        cached.outcome === 'ruta_disponible' && typeof cached.distanceMeters === 'number'
          ? Math.max(0, Math.round(cached.distanceMeters))
          : null;
      resolved.push({
        gap,
        estimated: cached.outcome === 'ruta_disponible' && distance !== null,
        distanceM: distance ?? 0,
        reason: cached.outcome === 'ruta_disponible' && distance !== null ? null : 'fuera_de_cobertura',
      });
      continue;
    }

    if (routeUnavailable || route === undefined) {
      resolved.push({
        gap,
        estimated: false,
        distanceM: 0,
        reason: 'ruteo_no_disponible',
      });
      continue;
    }

    let outcome: 'ruta_disponible' | 'fuera_de_cobertura' | 'ruteo_no_disponible';
    let distanceMeters: number | null = null;
    try {
      const result = await route.route({
        originLat: gap.from.lat,
        originLng: gap.from.lng,
        destLat: gap.to.lat,
        destLng: gap.to.lng,
      });
      outcome = result.outcome;
      distanceMeters = result.distanceMeters;
    } catch (error) {
      if (error instanceof FuelRouteDeadlineError) throw error;
      outcome = 'ruteo_no_disponible';
      distanceMeters = null;
    }

    if (
      outcome === 'ruta_disponible' &&
      (typeof distanceMeters !== 'number' ||
        !Number.isFinite(distanceMeters) ||
        distanceMeters < 0)
    ) {
      outcome = 'ruteo_no_disponible';
      distanceMeters = null;
    }

    if (outcome === 'ruteo_no_disponible') {
      routeUnavailable = true;
      resolved.push({
        gap,
        estimated: false,
        distanceM: 0,
        reason: 'ruteo_no_disponible',
      });
      continue;
    }

    const rounded = outcome === 'ruta_disponible' ? Math.round(distanceMeters!) : null;
    cacheWrites.push({
      fromPointId: fromId,
      fromOriginTime: gap.from.originTime,
      toPointId: toId,
      toOriginTime: gap.to.originTime,
      fromLat: gap.from.lat,
      fromLng: gap.from.lng,
      toLat: gap.to.lat,
      toLng: gap.to.lng,
      outcome,
      distanceMeters: rounded,
    });
    resolved.push({
      gap,
      estimated: outcome === 'ruta_disponible',
      distanceM: rounded ?? 0,
      reason: outcome === 'ruta_disponible' ? null : 'fuera_de_cobertura',
    });
  }

  const estimatedGaps: FuelEstimatedGap[] = [];
  const unestimatedGaps: FuelUnestimatedGap[] = [];
  let distanceEstimatedM = 0;

  for (const entry of resolved) {
    const gapFromMs = entry.gap.fromAt.getTime();
    const gapToMs = entry.gap.toAt.getTime();
    const overlapStart = Math.max(pieceFromMs, gapFromMs);
    const overlapEnd = Math.min(pieceToMs, gapToMs);
    if (overlapEnd <= overlapStart) continue;

    if (entry.estimated && entry.gap.from !== null && entry.gap.to !== null) {
      const span = gapToMs - gapFromMs;
      const allocationAt = (timeMs: number): number => {
        if (span <= 0) return entry.distanceM;
        const ratio = (timeMs - gapFromMs) / span;
        return decisiveRound(entry.distanceM * ratio);
      };
      const share = Math.max(0, allocationAt(overlapEnd) - allocationAt(overlapStart));
      const fromId = entry.gap.from.id ?? '';
      const toId = entry.gap.to.id ?? '';
      estimatedGaps.push({
        fromAt: entry.gap.fromAt.toISOString(),
        toAt: entry.gap.toAt.toISOString(),
        fromPointId: fromId,
        fromOriginTime: entry.gap.from.originTime.toISOString(),
        toPointId: toId,
        toOriginTime: entry.gap.to.originTime.toISOString(),
        distanceM: share,
        estimated: true,
      });
      distanceEstimatedM += share;
    } else {
      unestimatedGaps.push({
        fromAt: entry.gap.fromAt.toISOString(),
        toAt: entry.gap.toAt.toISOString(),
        reason: entry.reason ?? 'sin_punto_antes',
        fromPointId: entry.gap.from?.id ?? null,
        toPointId: entry.gap.to?.id ?? null,
      });
    }
  }

  const effective = orderedEffectivePoints(points);
  const nodes = buildPieceNodes(effective, pieceFromMs, pieceToMs);
  const excluded = gaps.map(
    (gap) => [gap.fromAt.getTime(), gap.toAt.getTime()] as const,
  );
  let meters = 0;
  for (let index = 1; index < nodes.length; index += 1) {
    const previous = nodes[index - 1]!;
    const current = nodes[index]!;
    if (current.time < previous.time) continue;
    const insideGap = excluded.some(
      ([start, end]) => previous.time >= start && current.time <= end,
    );
    if (insideGap) continue;
    meters += haversineMeters(previous, current);
  }
  const distanceObservedM = Math.round(meters);

  return {
    distanceObservedM,
    distanceEstimatedM,
    distanceM: distanceObservedM + distanceEstimatedM,
    estimatedGaps,
    unestimatedGaps,
    routeUnavailable,
    cacheWrites,
  };
}
