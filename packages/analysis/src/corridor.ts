import {
  ANALYSIS_MIN_PREFERRED_VALID_POINTS,
  type AnalysisCorridorBlock,
  type AnalysisCorridorDeviation,
  type AnalysisCorridorSegment,
  type AnalysisReason,
  type TelemetrySource,
} from '@geokontrol/core';
import {
  GEOFENCE_HYSTERESIS_MINUTES,
  GEOFENCE_HYSTERESIS_POINTS,
  classifyPreferred,
  distanceToPolylineMeters,
  haversineMeters,
  type Coordinates,
} from '@geokontrol/telemetry';
import { analysisReason, isoRequired } from './reasons.js';

export interface CorridorPointInput {
  lat: number;
  lng: number;
  at: Date | string;
  source: TelemetrySource;
  valid: boolean;
}

export interface EvaluateCorridorDeviationInput {
  route: { id: string; version: number; geometry: Coordinates[] } | null;
  corridorWidthM: number | null;
  /** Puntos alrededor de [startedAt, closedAt] para clasificar preferencia. */
  points: CorridorPointInput[];
  startedAt: Date | string | null;
  closedAt: Date | string | null;
  verdictComparable: boolean;
}

interface NormalizedPoint {
  lat: number;
  lng: number;
  at: Date;
  atMs: number;
  source: TelemetrySource;
  valid: boolean;
  preferred: boolean;
}

function toDate(value: Date | string): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function emptyDeviation(
  complete: boolean,
  comparable: boolean,
  reasons: AnalysisReason[],
): AnalysisCorridorDeviation {
  return {
    complete,
    comparable,
    sustainedExits: complete ? 0 : null,
    distanceOutsideM: complete ? 0 : null,
    timeOutsideSeconds: complete ? 0 : null,
    timeOutsideMinutes: complete ? 0 : null,
    maxDistanceOutsideM: complete ? 0 : null,
    segments: [],
    reasons,
  };
}

/**
 * Evalúa el corredor con la geometría, preferencia de fuente e histéresis de
 * E05 (`AD-10`, `AD-61`): fuera si `distance > corridorWidthM`; salida
 * sostenida con dos puntos consecutivos o cinco minutos fuera.
 */
export function evaluateCorridorDeviation(
  input: EvaluateCorridorDeviationInput,
): AnalysisCorridorBlock {
  const routeGeometry = input.route?.geometry ?? [];
  const routeValid = input.route !== null && routeGeometry.length >= 2;

  const allNormalized: Array<NormalizedPoint | null> = input.points.map((point) => {
    const at = toDate(point.at);
    if (at === null) return null;
    return {
      lat: point.lat,
      lng: point.lng,
      at,
      atMs: at.getTime(),
      source: point.source,
      valid: point.valid,
      preferred: false,
    };
  });
  const validForClassification = allNormalized.filter(
    (point): point is NormalizedPoint => point !== null,
  );
  const preferredFlags = classifyPreferred(
    validForClassification.map((point) => ({
      lat: point.lat,
      lng: point.lng,
      source: point.source,
      originTime: point.at,
      valid: point.valid,
    })),
  );
  for (let index = 0; index < validForClassification.length; index += 1) {
    validForClassification[index]!.preferred = preferredFlags[index] === true;
  }

  const startedAt = input.startedAt === null ? null : toDate(input.startedAt);
  const closedAt = input.closedAt === null ? null : toDate(input.closedAt);
  const startMs = startedAt?.getTime() ?? null;
  const endMs = closedAt?.getTime() ?? null;

  const inInterval = validForClassification
    .filter((point) => {
      if (startMs !== null && point.atMs < startMs) return false;
      if (endMs !== null && point.atMs > endMs) return false;
      return true;
    })
    .sort((a, b) => a.atMs - b.atMs || a.source.localeCompare(b.source));

  const preferredValid = inInterval.filter((point) => point.valid && point.preferred);
  const pointCounts = {
    total: inInterval.length,
    preferredValid: preferredValid.length,
    invalid: inInterval.filter((point) => !point.valid).length,
    phone: inInterval.filter((point) => point.source === 'telefono').length,
    localizador: inInterval.filter((point) => point.source === 'localizador').length,
  };

  const baseBlock = (
    deviation: AnalysisCorridorDeviation,
  ): AnalysisCorridorBlock => ({
    routeVersion: input.route?.version ?? null,
    routeVersionId: input.route?.id ?? null,
    corridorWidthM: input.corridorWidthM,
    hysteresis: {
      points: GEOFENCE_HYSTERESIS_POINTS,
      minutes: GEOFENCE_HYSTERESIS_MINUTES,
      minPreferredValidPoints: ANALYSIS_MIN_PREFERRED_VALID_POINTS,
    },
    pointCounts,
    deviation,
  });

  if (!routeValid) {
    return baseBlock(
      emptyDeviation(false, false, [analysisReason('sin_ruta_planeada', 'desvio')]),
    );
  }
  if (input.corridorWidthM === null || input.corridorWidthM <= 0) {
    return baseBlock(
      emptyDeviation(false, false, [
        analysisReason('sin_ruta_planeada', 'desvio', {
          detail: 'Sin ancho de corredor configurado',
        }),
      ]),
    );
  }
  if (preferredValid.length === 0) {
    return baseBlock(
      emptyDeviation(false, false, [analysisReason('sin_puntos_validos', 'desvio')]),
    );
  }
  if (preferredValid.length < ANALYSIS_MIN_PREFERRED_VALID_POINTS) {
    return baseBlock(
      emptyDeviation(false, false, [analysisReason('puntos_insuficientes', 'desvio')]),
    );
  }

  const width = input.corridorWidthM;
  const hysteresisMs = GEOFENCE_HYSTERESIS_MINUTES * 60_000;
  const segments: AnalysisCorridorSegment[] = [];

  interface ActiveExit {
    since: NormalizedPoint;
    points: NormalizedPoint[];
    distances: number[];
    maxDistanceM: number;
    distanceOutsideM: number;
    confirmed: boolean;
  }
  let active: ActiveExit | null = null;

  const closeActive = (endedAtMs: number) => {
    if (active === null) return;
    if (active.confirmed) {
      const timeOutsideSeconds = Math.max(
        0,
        Math.round((endedAtMs - active.since.atMs) / 1000),
      );
      segments.push({
        startedAt: isoRequired(active.since.at),
        endedAt: isoRequired(new Date(endedAtMs)),
        distanceOutsideM: Math.round(active.distanceOutsideM),
        timeOutsideSeconds,
        maxDistanceM: Math.round(active.maxDistanceM),
        geometry: active.points.map((point) => ({ lat: point.lat, lng: point.lng })),
      });
    }
    active = null;
  };

  for (const point of preferredValid) {
    const distance = distanceToPolylineMeters(point, routeGeometry);
    const inside = distance <= width;
    if (inside) {
      if (active !== null) closeActive(point.atMs);
      continue;
    }

    if (active === null) {
      active = {
        since: point,
        points: [point],
        distances: [distance],
        maxDistanceM: distance,
        distanceOutsideM: 0,
        confirmed: false,
      };
    } else {
      const previous = active.points[active.points.length - 1]!;
      active.distanceOutsideM += haversineMeters(previous, point);
      active.points.push(point);
      active.distances.push(distance);
      active.maxDistanceM = Math.max(active.maxDistanceM, distance);
    }
    const evidenceCount = active.points.length;
    const elapsed = point.atMs - active.since.atMs;
    if (
      evidenceCount >= GEOFENCE_HYSTERESIS_POINTS ||
      elapsed >= hysteresisMs
    ) {
      active.confirmed = true;
    }
  }

  if (active !== null) {
    const last = active.points[active.points.length - 1]!;
    const end =
      closedAt !== null && closedAt.getTime() >= last.atMs ? closedAt.getTime() : last.atMs;
    closeActive(end);
  }

  if (segments.length === 0) {
    return baseBlock(emptyDeviation(true, input.verdictComparable, []));
  }

  const distanceOutsideM = segments.reduce((sum, segment) => sum + segment.distanceOutsideM, 0);
  const timeOutsideSeconds = segments.reduce((sum, segment) => sum + segment.timeOutsideSeconds, 0);
  const maxDistanceOutsideM = Math.max(...segments.map((segment) => segment.maxDistanceM));

  return baseBlock({
    complete: true,
    comparable: input.verdictComparable,
    sustainedExits: segments.length,
    distanceOutsideM,
    timeOutsideSeconds,
    timeOutsideMinutes: Math.round(timeOutsideSeconds / 60),
    maxDistanceOutsideM,
    segments,
    reasons: [],
  });
}


