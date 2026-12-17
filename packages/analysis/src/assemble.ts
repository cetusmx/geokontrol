import type {
  AnalysisCorridorBlock,
  AnalysisFreeze,
  AnalysisFuelBlock,
  AnalysisReason,
  AnalysisSpecialStop,
  AnalysisStop,
  AnalysisSummaryPayload,
  AnalysisTimeBlock,
  AnalysisVerdictBlock,
} from '@geokontrol/core';
import { collectReasons, isoRequired } from './reasons.js';

export interface AssembleSummaryInput {
  tripId: string;
  unitId: string;
  operationalDate: string;
  routeVersion: number | null;
  routeVersionId: string | null;
  computedAt: Date | string;
  calculatorVersion: number;
  verdict: AnalysisVerdictBlock;
  time: AnalysisTimeBlock;
  stops: AnalysisStop[];
  specialStops: AnalysisSpecialStop[];
  corridor: AnalysisCorridorBlock;
  fuel: AnalysisFuelBlock;
  inputs: {
    routeVersionId: string | null;
    tripStopIds: string[];
    orderIds: string[];
    fuelSegmentIds: string[];
  };
}

export function computeFreeze(
  verdict: AnalysisVerdictBlock,
  fuel: AnalysisFuelBlock,
): AnalysisFreeze {
  const contentFrozenAt = verdict.frozenAt;
  const contentState = contentFrozenAt !== null ? 'firme' : 'en_conciliacion';
  const contentComponent = {
    state: contentState as 'firme' | 'en_conciliacion',
    frozenAt: contentFrozenAt,
  };
  let fuelComponent: AnalysisFreeze['fuel'];
  if (fuel.status === 'sin_atribucion') {
    fuelComponent = { state: 'sin_atribucion', frozenAt: null };
  } else if (fuel.isFrozen && fuel.frozenAt !== null) {
    fuelComponent = { state: 'firme', frozenAt: fuel.frozenAt };
  } else {
    fuelComponent = { state: 'en_conciliacion', frozenAt: null };
  }
  return {
    time: contentComponent,
    corridor: contentComponent,
    verdict: contentComponent,
    fuel: fuelComponent,
  };
}

export function collectSummaryReasons(input: {
  verdict: AnalysisVerdictBlock;
  time: AnalysisTimeBlock;
  stops: AnalysisStop[];
  corridor: AnalysisCorridorBlock;
  fuel: AnalysisFuelBlock;
}): AnalysisReason[] {
  return collectReasons([
    ...input.verdict.reasons,
    ...input.time.reasons,
    ...input.stops.flatMap((stop) => stop.reasons),
    ...input.corridor.deviation.reasons,
    ...input.fuel.reasons,
  ]);
}

export function assembleSummary(input: AssembleSummaryInput): AnalysisSummaryPayload {
  const reasons = collectSummaryReasons({
    verdict: input.verdict,
    time: input.time,
    stops: input.stops,
    corridor: input.corridor,
    fuel: input.fuel,
  });
  return {
    tripId: input.tripId,
    unitId: input.unitId,
    operationalDate: input.operationalDate,
    routeVersion: input.routeVersion,
    routeVersionId: input.routeVersionId,
    computedAt: isoRequired(input.computedAt),
    calculatorVersion: input.calculatorVersion,
    verdict: input.verdict,
    time: input.time,
    stops: input.stops,
    specialStops: input.specialStops,
    corridor: input.corridor,
    fuel: input.fuel,
    freeze: computeFreeze(input.verdict, input.fuel),
    reasons,
    inputs: input.inputs,
  };
}
