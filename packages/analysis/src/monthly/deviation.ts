import { roundSignedMinutes, type MonthlyReason, type MonthlyUnitComparabilityState } from '@geokontrol/core';
import { roundSignedValue } from './decimal.js';
import { metricBlocksComparable, withStateReason } from './state-reasons.js';
import type { AggregateTripInput, DeviationBlockBare } from './types.js';

export function hasCompleteDeviation(trip: AggregateTripInput): boolean {
  const corridor = trip.metrics.corridor;
  return (
    trip.comparable &&
    corridor.complete === true &&
    typeof corridor.sustainedExits === 'number' &&
    typeof corridor.distanceOutsideM === 'number' &&
    typeof corridor.timeOutsideSeconds === 'number'
  );
}
export function aggregateDeviationBlock(
  trips: readonly AggregateTripInput[],
  state: MonthlyUnitComparabilityState,
): DeviationBlockBare {
  const comparableTrips = trips.filter((trip) => trip.comparable);
  const measured = comparableTrips.filter(hasCompleteDeviation);
  const incompleteTrips = comparableTrips.length - measured.length;
  let sustainedExitsTotal = 0;
  let distanceOutsideMTotal = 0;
  let timeOutsideSecondsTotal = 0;
  for (const trip of measured) {
    sustainedExitsTotal += trip.metrics.corridor.sustainedExits ?? 0;
    distanceOutsideMTotal += trip.metrics.corridor.distanceOutsideM ?? 0;
    timeOutsideSecondsTotal += trip.metrics.corridor.timeOutsideSeconds ?? 0;
  }
  const measuredTrips = measured.length;
  const timeOutsideMinutesTotal = roundSignedMinutes(timeOutsideSecondsTotal) ?? 0;
  const reasons: MonthlyReason[] = [];
  const complete = measuredTrips > 0 && incompleteTrips === 0;
  if (measuredTrips === 0) {
    reasons.push(
      comparableTrips.length > 0
        ? {
            code: 'desvio_incompleto',
            detail: 'Los viajes comparables tienen el corredor incompleto; no se agrega desvío.',
          }
        : {
            code:
              state === 'sin_datos_suficientes' ? 'sin_datos_suficientes' : 'desvio_incompleto',
            detail: 'Sin viajes comparables para agregar el desvío.',
          },
    );
  } else if (incompleteTrips > 0) {
    reasons.push({
      code: 'desvio_incompleto',
      detail: 'Se excluyeron viajes comparables con corredor incompleto del agregado.',
    });
  }
  withStateReason(reasons, state);
  const comparable = metricBlocksComparable(state) && complete;
  return {
    sustainedExitsTotal,
    distanceOutsideMTotal,
    timeOutsideSecondsTotal,
    timeOutsideMinutesTotal,
    averageSustainedExits:
      measuredTrips > 0 ? roundSignedValue(sustainedExitsTotal / measuredTrips, 2) : 0,
    averageDistanceOutsideM:
      measuredTrips > 0 ? roundSignedValue(distanceOutsideMTotal / measuredTrips, 1) : 0,
    averageTimeOutsideMinutes:
      measuredTrips > 0
        ? roundSignedValue(timeOutsideMinutesTotal / measuredTrips, 0)
        : 0,
    measuredTrips,
    complete,
    comparable,
    reasons,
  };
}
