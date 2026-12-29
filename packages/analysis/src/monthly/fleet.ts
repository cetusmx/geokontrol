import { roundSignedMinutes } from '@geokontrol/core';
import { computeAccumulatedConsumption } from '@geokontrol/fuel';
import { roundSignedValue } from './decimal.js';
import { selectCompletePieces } from './consumption.js';
import { hasCompleteDeviation } from './deviation.js';
import { hasCompleteExpectedTime } from './expected-time.js';
import type { MonthlyArrivalFigures, MonthlyDeviationFigures, MonthlyExpectedTimeFigures, MonthlyFleetContext } from '@geokontrol/core';
import type { AggregateTripInput, FuelPieceForMonthly } from './types.js';

export function aggregateFleetContext(options: {
  trips: readonly AggregateTripInput[];
  pieces: readonly FuelPieceForMonthly[];
  incompleteSegmentCount: number;
}): {
  fleetContext: MonthlyFleetContext;
  fleetMetrics: Record<string, unknown>;
} {
  const comparableTrips = options.trips.filter((trip) => trip.comparable);
  const comparableIds = new Set(comparableTrips.map((trip) => trip.tripId));
  const completePieces = selectCompletePieces(options.pieces, comparableIds);
  const accumulated = computeAccumulatedConsumption(
    completePieces.map((piece) => ({
      liters: piece.litersAttributed,
      distanceM: piece.distanceM,
    })),
  );
  const deviationTrips = comparableTrips.filter(hasCompleteDeviation);
  const expectedTimeTrips = comparableTrips.filter(hasCompleteExpectedTime);

  let sustainedExitsTotal = 0;
  let distanceOutsideMTotal = 0;
  let timeOutsideSecondsTotal = 0;
  for (const trip of deviationTrips) {
    sustainedExitsTotal += trip.metrics.corridor.sustainedExits ?? 0;
    distanceOutsideMTotal += trip.metrics.corridor.distanceOutsideM ?? 0;
    timeOutsideSecondsTotal += trip.metrics.corridor.timeOutsideSeconds ?? 0;
  }
  let totalDiffSeconds = 0;
  for (const trip of expectedTimeTrips) {
    totalDiffSeconds += trip.metrics.expectedTime.totalDiffSeconds ?? 0;
  }
  let measuredStops = 0;
  let totalStops = 0;
  let arrivalDiffSecondsTotal = 0;
  for (const trip of comparableTrips) {
    const arrivalTrip = trip.metrics.arrival;
    measuredStops += Number(arrivalTrip.measuredStops ?? 0);
    totalStops += Number(arrivalTrip.totalStops ?? 0);
    arrivalDiffSecondsTotal += arrivalTrip.arrivalDiffSecondsTotal ?? 0;
  }
  const deviation: MonthlyDeviationFigures = {
    sustainedExitsTotal,
    distanceOutsideMTotal,
    timeOutsideSecondsTotal,
    timeOutsideMinutesTotal: roundSignedMinutes(timeOutsideSecondsTotal) ?? 0,
    measuredTrips: deviationTrips.length,
  };
  const expectedTime: MonthlyExpectedTimeFigures = {
    averageDiffMinutes:
      expectedTimeTrips.length > 0
        ? roundSignedMinutes(totalDiffSeconds / expectedTimeTrips.length)
        : null,
    totalDiffMinutes:
      expectedTimeTrips.length > 0 ? roundSignedMinutes(totalDiffSeconds) : null,
    totalDiffSeconds: expectedTimeTrips.length > 0 ? totalDiffSeconds : null,
    measuredTrips: expectedTimeTrips.length,
  };
  const arrival: MonthlyArrivalFigures = {
    averageArrivalDiffMinutes:
      measuredStops > 0 ? roundSignedMinutes(arrivalDiffSecondsTotal / measuredStops) : null,
    measuredStops,
    totalStops,
  };
  const fleetContext: MonthlyFleetContext = {
    contextOnly: true,
    note: 'Promedio de flota (contexto): consumo ponderado por km de los tramos cerrados completos del periodo; no es la vara de comparación ni se usa para calificar a una unidad.',
    consumptionL100km: accumulated.consumptionL100km,
    consumptionKmPerL: accumulated.consumptionKmPerL,
    totalDistanceM: accumulated.totalDistanceM,
    totalLiters: accumulated.totalLiters,
    segmentCount: completePieces.length,
    incompleteSegmentCount: options.incompleteSegmentCount,
    deviation,
    expectedTime,
    arrival,
  };
  const fleetMetrics = {
    consumption: {
      consumptionL100km: accumulated.consumptionL100km,
      consumptionKmPerL: accumulated.consumptionKmPerL,
      totalDistanceM: accumulated.totalDistanceM,
      totalLiters: accumulated.totalLiters,
    },
    deviation,
    expectedTime,
    arrival,
  };
  return { fleetContext, fleetMetrics };
}
