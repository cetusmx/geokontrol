import {
  ANALYSIS_MONTHLY_TRACKER_DEFINITION_CODE,
  ANALYSIS_MONTHLY_TRACKER_DEFINITION_STATUS,
  ANALYSIS_MONTHLY_TRACKER_DEFINITION_TEXT,
  type MonthlyUnitComparabilityState,
  type MonthlyUnitTrackerCoverage,
} from '@geokontrol/core';

export interface DeviceLinkInterval {
  unitId: string;
  deviceId: string;
  linkedAt: Date | string;
  unlinkedAt: Date | string | null;
  deviceIsActive: boolean;
}

/**
 * `A-E06-1` aprobada (`E06-OQ-09`): el vínculo se solapa con el mes local y su
 * localizador está activo al cierre; incluye unidades hoy inactivas con historia.
 */
export function intervalOverlapsMonth(
  linkedAt: Date | string,
  unlinkedAt: Date | string | null,
  monthStartUtc: Date,
  nextMonthStartUtc: Date,
): boolean {
  const start = new Date(linkedAt).getTime();
  const end = unlinkedAt === null ? Number.POSITIVE_INFINITY : new Date(unlinkedAt).getTime();
  return start < nextMonthStartUtc.getTime() && end > monthStartUtc.getTime();
}

export function trackerCoversMonth(
  link: DeviceLinkInterval,
  monthStartUtc: Date,
  nextMonthStartUtc: Date,
): boolean {
  if (!link.deviceIsActive) return false;
  if (!Number.isFinite(new Date(link.linkedAt).getTime())) return false;
  if (link.unlinkedAt !== null && !Number.isFinite(new Date(link.unlinkedAt).getTime())) {
    return false;
  }
  return intervalOverlapsMonth(
    link.linkedAt,
    link.unlinkedAt,
    monthStartUtc,
    nextMonthStartUtc,
  );
}

export function resolveTrackedUnitIds(
  links: readonly DeviceLinkInterval[],
  monthStartUtc: Date,
  nextMonthStartUtc: Date,
): Set<string> {
  const result = new Set<string>();
  for (const link of links) {
    if (trackerCoversMonth(link, monthStartUtc, nextMonthStartUtc)) {
      result.add(link.unitId);
    }
  }
  return result;
}

export interface TrackerCoverageUnitRow {
  unitId: string;
  comparabilityState: MonthlyUnitComparabilityState;
  hasTracker: boolean;
}

export function buildUnitTrackerCoverage(
  units: readonly TrackerCoverageUnitRow[],
): MonthlyUnitTrackerCoverage {
  const unitsByState = {
    comparable: 0,
    sin_referencia: 0,
    muestra_insuficiente: 0,
    sin_datos_suficientes: 0,
  };
  let unitsWithData = 0;
  let unitsWithTracker = 0;
  let unitsWithTrackerWithData = 0;
  let unitsWithTrackerComparable = 0;
  for (const unit of units) {
    unitsByState[unit.comparabilityState] += 1;
    const hasData = unit.comparabilityState !== 'sin_datos_suficientes';
    if (hasData) unitsWithData += 1;
    if (unit.hasTracker) {
      unitsWithTracker += 1;
      if (hasData) unitsWithTrackerWithData += 1;
      if (unit.comparabilityState === 'comparable') unitsWithTrackerComparable += 1;
    }
  }
  return {
    definitionCode: ANALYSIS_MONTHLY_TRACKER_DEFINITION_CODE,
    definitionStatus: ANALYSIS_MONTHLY_TRACKER_DEFINITION_STATUS,
    definitionText: ANALYSIS_MONTHLY_TRACKER_DEFINITION_TEXT,
    unitsIncluded: units.length,
    unitsWithData,
    unitsByState,
    unitsWithTracker,
    unitsWithTrackerWithData,
    unitsWithTrackerComparable,
  };
}
