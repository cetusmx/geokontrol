import { roundSignedMinutes, type MonthlyReason, type MonthlyUnitComparabilityState } from '@geokontrol/core';
import { roundSignedValue } from './decimal.js';
import { metricBlocksComparable, withStateReason } from './state-reasons.js';
import type { AggregateTripInput, ExpectedTimeBlockBare } from './types.js';

export function hasCompleteExpectedTime(trip: AggregateTripInput): boolean {
  const expectedTime = trip.metrics.expectedTime;
  return (
    trip.comparable &&
    expectedTime.complete === true &&
    typeof expectedTime.totalDiffSeconds === 'number'
  );
}
export function aggregateExpectedTimeBlock(
  trips: readonly AggregateTripInput[],
  state: MonthlyUnitComparabilityState,
): ExpectedTimeBlockBare {
  const comparableTrips = trips.filter((trip) => trip.comparable);
  const measured = comparableTrips.filter(hasCompleteExpectedTime);
  const incompleteTrips = comparableTrips.length - measured.length;
  let totalDiffSeconds = 0;
  for (const trip of measured) {
    totalDiffSeconds += trip.metrics.expectedTime.totalDiffSeconds ?? 0;
  }
  const measuredTrips = measured.length;
  const totalDiffMinutes = roundSignedMinutes(totalDiffSeconds) ?? 0;
  const averageDiffMinutes =
    measuredTrips > 0 ? roundSignedMinutes(totalDiffSeconds / measuredTrips) ?? 0 : 0;
  const reasons: MonthlyReason[] = [];
  const complete = measuredTrips > 0 && incompleteTrips === 0;
  if (measuredTrips === 0) {
    reasons.push(
      comparableTrips.length > 0
        ? {
            code: 'tiempo_incompleto',
            detail: 'Los viajes comparables tienen tiempo incompleto; no se agrega la diferencia esperada.',
          }
        : {
            code:
              state === 'sin_datos_suficientes' ? 'sin_datos_suficientes' : 'tiempo_incompleto',
            detail: 'Sin viajes comparables para agregar la diferencia esperada.',
          },
    );
  } else if (incompleteTrips > 0) {
    reasons.push({
      code: 'tiempo_incompleto',
      detail: 'Se excluyeron viajes comparables con tiempo incompleto del agregado.',
    });
  }
  withStateReason(reasons, state);
  return {
    totalDiffSeconds,
    totalDiffMinutes,
    averageDiffMinutes,
    measuredTrips,
    complete,
    comparable: metricBlocksComparable(state) && complete,
    reasons,
  };
}
