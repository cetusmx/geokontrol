import {
  roundSignedMinutes,
  type AnalysisReason,
  type AnalysisTimeBlock,
} from '@geokontrol/core';
import { analysisReason, isoOrNull, secondsBetween } from './reasons.js';

export interface CompareTripTimeInput {
  plannedDepartureAt: Date | string | null;
  plannedReturnAt: Date | string | null;
  startedAt: Date | string | null;
  closedAt: Date | string | null;
  hasCurrentRoute: boolean;
  verdictComparable?: boolean;
}

function toDate(value: Date | string | null): Date | null {
  if (value === null) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Compara salida/regreso planeados contra `started_at`/`closed_at` reales.
 * Nunca usa `created_at`; la diferencia total es la «diferencia esperada».
 */
export function compareTripTime(input: CompareTripTimeInput): AnalysisTimeBlock {
  const plannedDepartureAt = toDate(input.plannedDepartureAt);
  const plannedReturnAt = toDate(input.plannedReturnAt);
  const startedAt = toDate(input.startedAt);
  const closedAt = toDate(input.closedAt);
  const reasons: AnalysisReason[] = [];

  if (!input.hasCurrentRoute) {
    reasons.push(analysisReason('sin_ruta_planeada', 'tiempo'));
  }
  if (startedAt === null) reasons.push(analysisReason('sin_started_at', 'tiempo'));
  if (closedAt === null) reasons.push(analysisReason('sin_closed_at', 'tiempo'));
  if (plannedReturnAt === null) reasons.push(analysisReason('sin_regreso_planeado', 'tiempo'));
  if (startedAt !== null && closedAt !== null && closedAt.getTime() < startedAt.getTime()) {
    reasons.push(analysisReason('closed_at_antes_de_started_at', 'tiempo'));
  }

  const plannedDurationSeconds =
    plannedDepartureAt !== null && plannedReturnAt !== null
      ? secondsBetween(plannedDepartureAt, plannedReturnAt)
      : null;
  const intervalValid =
    startedAt !== null && closedAt !== null && closedAt.getTime() >= startedAt.getTime();
  const actualDurationSeconds = intervalValid ? secondsBetween(startedAt!, closedAt!) : null;

  const departureDiffSeconds =
    startedAt !== null && plannedDepartureAt !== null
      ? secondsBetween(plannedDepartureAt, startedAt)
      : null;
  const returnDiffSeconds =
    closedAt !== null && plannedReturnAt !== null
      ? secondsBetween(plannedReturnAt, closedAt)
      : null;
  const totalDiffSeconds =
    actualDurationSeconds !== null && plannedDurationSeconds !== null
      ? actualDurationSeconds - plannedDurationSeconds
      : null;

  const complete = reasons.length === 0;
  const comparable = complete && (input.verdictComparable ?? true);

  return {
    plannedDepartureAt: isoOrNull(plannedDepartureAt),
    plannedReturnAt: isoOrNull(plannedReturnAt),
    startedAt: isoOrNull(startedAt),
    closedAt: isoOrNull(closedAt),
    plannedDurationSeconds,
    actualDurationSeconds,
    departureDiffSeconds,
    departureDiffMinutes: roundSignedMinutes(departureDiffSeconds),
    returnDiffSeconds,
    returnDiffMinutes: roundSignedMinutes(returnDiffSeconds),
    totalDiffSeconds,
    totalDiffMinutes: roundSignedMinutes(totalDiffSeconds),
    complete,
    comparable,
    reasons,
  };
}
