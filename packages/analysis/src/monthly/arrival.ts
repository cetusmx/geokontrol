import { roundSignedMinutes, type MonthlyReason, type MonthlyUnitComparabilityState } from '@geokontrol/core';
import { metricBlocksComparable, withStateReason } from './state-reasons.js';
import type { AggregateTripInput, ArrivalBlockBare } from './types.js';

export function aggregateArrivalBlock(
  trips: readonly AggregateTripInput[],
  state: MonthlyUnitComparabilityState,
): ArrivalBlockBare {
  const measured = trips.filter((trip) => trip.comparable);
  let measuredStops = 0;
  let measuredOrders = 0;
  let totalStops = 0;
  let excludedStops = 0;
  let arrivalDiffSecondsTotal = 0;
  let loadOnlyTrips = 0;
  let incompleteArrivalTrips = 0;
  for (const trip of measured) {
    const arrival = trip.metrics.arrival;
    const stops = Number(arrival.totalStops ?? 0);
    const measuredCount = Number(arrival.measuredStops ?? 0);
    totalStops += stops;
    measuredStops += measuredCount;
    measuredOrders += Number(arrival.measuredOrders ?? 0);
    excludedStops += Math.max(0, stops - measuredCount);
    arrivalDiffSecondsTotal += arrival.arrivalDiffSecondsTotal ?? 0;
    if (trip.isLoadOnly) loadOnlyTrips += 1;
    if (
      arrival.complete === false ||
      (arrival.complete !== true && !(trip.isLoadOnly && stops === 0))
    ) {
      incompleteArrivalTrips += 1;
    }
  }
  const reasons: MonthlyReason[] = [];
  const measuredTrips = measured.length;
  if (measuredTrips === 0) {
    reasons.push({
      code: state === 'sin_datos_suficientes' ? 'sin_datos_suficientes' : 'arribo_incompleto',
      detail: 'Sin viajes comparables para agregar el arribo.',
    });
  } else if (excludedStops > 0 || incompleteArrivalTrips > 0) {
    reasons.push({
      code: 'arribo_incompleto',
      detail: 'Hay paradas sin arribo o sin ETA fuera del agregado.',
    });
  } else if (measuredStops === 0) {
    reasons.push({
      code: 'sin_paradas_de_entrega',
      detail: 'Los viajes comparables no tienen paradas de entrega medidas.',
    });
  }
  const complete =
    measuredTrips > 0 &&
    excludedStops === 0 &&
    incompleteArrivalTrips === 0 &&
    measuredStops > 0;
  withStateReason(reasons, state);
  const arrivalDiffMinutesTotal =
    measuredStops > 0 ? roundSignedMinutes(arrivalDiffSecondsTotal) ?? 0 : 0;
  const averageArrivalDiffMinutes =
    measuredStops > 0
      ? roundSignedMinutes(arrivalDiffSecondsTotal / measuredStops)
      : null;
  const comparable = metricBlocksComparable(state) && complete && measuredStops > 0;
  return {
    measuredStops,
    measuredOrders,
    totalStops,
    excludedStops,
    arrivalDiffSecondsTotal,
    arrivalDiffMinutesTotal,
    averageArrivalDiffMinutes,
    loadOnlyTrips,
    complete,
    comparable,
    reasons,
  };
}
