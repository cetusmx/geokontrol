import { classifyPreferred, haversineMeters } from '@geokontrol/telemetry';

export interface FuelPoint {
  source: 'localizador' | 'telefono';
  originTime: Date;
  lat: number;
  lng: number;
  valid: boolean;
}

interface TimedNode {
  time: number;
  lat: number;
  lng: number;
}

function orderedEffectivePoints(points: readonly FuelPoint[]): TimedNode[] {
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
  const effective: TimedNode[] = [];
  for (const [index, point] of ordered.entries()) {
    if (!preferred[index] || !point.valid) continue;
    effective.push({
      time: point.originTime.getTime(),
      lat: point.lat,
      lng: point.lng,
    });
  }
  return effective;
}

function interpolateAt(points: readonly TimedNode[], time: number): TimedNode | null {
  if (points.length === 0) return null;
  const first = points[0]!;
  const last = points[points.length - 1]!;

  if (time < first.time || time > last.time) return null;

  let previous: TimedNode | null = null;
  let next: TimedNode | null = null;
  for (const point of points) {
    if (point.time <= time) {
      previous = point;
      continue;
    }
    next = point;
    break;
  }

  if (previous !== null && previous.time === time) {
    return { time, lat: previous.lat, lng: previous.lng };
  }
  if (previous === null || next === null) return null;

  const span = next.time - previous.time;
  if (span <= 0) return { time, lat: previous.lat, lng: previous.lng };
  const fraction = (time - previous.time) / span;
  return {
    time,
    lat: previous.lat + fraction * (next.lat - previous.lat),
    lng: previous.lng + fraction * (next.lng - previous.lng),
  };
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

  const nodes: TimedNode[] = [];
  const pushNode = (node: TimedNode | null) => {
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
  };

  pushNode(interpolateAt(effective, fromMs));
  for (const point of effective) {
    if (point.time > fromMs && point.time < toMs) pushNode(point);
  }
  pushNode(interpolateAt(effective, toMs));

  let meters = 0;
  for (let index = 1; index < nodes.length; index += 1) {
    const previous = nodes[index - 1]!;
    const current = nodes[index]!;
    if (current.time < previous.time) continue;
    meters += haversineMeters(previous, current);
  }
  return Math.round(meters);
}
