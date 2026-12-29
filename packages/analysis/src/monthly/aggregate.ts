import { roundSignedMinutes } from '@geokontrol/core';
import { computeAccumulatedConsumption, l100kmToKmPerL } from '@geokontrol/fuel';
import { formatKmFromMeters, roundSignedValue } from './decimal.js';
import { buildIncompleteSegments, resolveReference, selectCompletePieces } from './consumption.js';
import { aggregateDeviationBlock } from './deviation.js';
import { aggregateExpectedTimeBlock } from './expected-time.js';
import { aggregateArrivalBlock } from './arrival.js';
import type {
  AggregateTripInput,
  ConsumptionBlockBare,
  FuelPieceForMonthly,
  UnitAggregateIdentity,
  UnitAggregateResult,
  UnitSampleSnapshot,
} from './types.js';
import type { MonthlyReason, MonthlyReasonCode, MonthlyUnitComparabilityState } from '@geokontrol/core';

export type {
  FuelPieceForMonthly,
  AggregateTripInput,
  UnitAggregateIdentity,
  UnitReferenceSnapshot,
  UnitSampleSnapshot,
  ConsumptionBlockBare,
  DeviationBlockBare,
  ExpectedTimeBlockBare,
  ArrivalBlockBare,
  IncompleteSegmentInput,
  IncompleteSegmentRow,
  UnitAggregateResult,
} from './types.js';
export {
  roundSignedValue,
  formatSignedDecimal,
  formatPlainDecimal,
  normalizeDecimal2,
} from './decimal.js';
export {
  selectCompletePieces,
  resolveReference,
  buildIncompleteSegments,
} from './consumption.js';
export { aggregateFleetContext } from './fleet.js';
export { buildCoverage } from './coverage.js';

export function aggregateUnitMonth(options: {
  unit: UnitAggregateIdentity;
  trips: readonly AggregateTripInput[];
  pieces: readonly FuelPieceForMonthly[];
  minComparableTrips: number;
  minComparableKm: number;
  unitCodeById: ReadonlyMap<string, string>;
}): UnitAggregateResult {
  const { unit, trips, pieces, minComparableTrips, minComparableKm, unitCodeById } = options;
  const comparableTrips = trips.filter((trip) => trip.comparable);
  const comparableIds = new Set(comparableTrips.map((trip) => trip.tripId));
  const completePieces = selectCompletePieces(
    pieces.filter((piece) => piece.unitId === unit.id),
    comparableIds,
  );
  const accumulated = computeAccumulatedConsumption(
    completePieces.map((piece) => ({
      liters: piece.litersAttributed,
      distanceM: piece.distanceM,
    })),
  );
  const periodDistanceKm = formatKmFromMeters(accumulated.totalDistanceM);
  const meetsThreshold =
    comparableTrips.length >= minComparableTrips ||
    Number(periodDistanceKm) >= minComparableKm;
  const sampleStatus: UnitSampleSnapshot['status'] =
    comparableTrips.length === 0 ? 'sin_datos' : meetsThreshold ? 'suficiente' : 'insuficiente';
  const reference = resolveReference(completePieces, unit);
  let comparabilityState: MonthlyUnitComparabilityState;
  if (comparableTrips.length === 0) comparabilityState = 'sin_datos_suficientes';
  else if (!meetsThreshold) comparabilityState = 'muestra_insuficiente';
  else if (!reference.hasReference) comparabilityState = 'sin_referencia';
  else comparabilityState = 'comparable';

  const incompleteSegments = buildIncompleteSegments(
    pieces.filter((piece) => piece.unitId === unit.id),
    unitCodeById,
  );

  const consumptionReasons: MonthlyReason[] = [];
  let consumptionL100km: string | null = accumulated.consumptionL100km;
  if (comparableTrips.length === 0) {
    consumptionL100km = null;
    consumptionReasons.push({
      code: 'sin_datos_suficientes',
      detail: 'La Unidad no tiene viajes comparables en el periodo.',
    });
  } else if (completePieces.length === 0) {
    consumptionL100km = null;
    const incompleteCodes = new Set<MonthlyReasonCode>();
    for (const segment of incompleteSegments) {
      for (const code of segment.reasonCodes) incompleteCodes.add(code);
    }
    if (incompleteCodes.size > 0) {
      for (const code of incompleteCodes) {
        consumptionReasons.push({
          code,
          detail: 'Tramo abierto o incompleto excluido del consumo comparable.',
        });
      }
    } else {
      consumptionReasons.push({
        code: 'sin_atribucion',
        detail: 'Sin atribución de combustible para los viajes comparables.',
      });
    }
  } else if (consumptionL100km === null) {
    consumptionReasons.push({
      code: accumulated.totalDistanceM === 0 ? 'sin_km' : 'sin_consumo',
      detail: 'No hay distancia o consumo suficiente para el agregado mensual.',
    });
  }
  if (comparabilityState === 'muestra_insuficiente') {
    consumptionReasons.push({
      code: 'muestra_insuficiente',
      detail: 'Muestra insuficiente: los datos se muestran como crudos y no comparables.',
    });
  }
  if (comparabilityState === 'sin_referencia') {
    consumptionReasons.push({
      code: 'sin_referencia',
      detail: 'La Unidad no tiene referencia conservada para este periodo.',
    });
  }
  const consumptionComparable = comparabilityState === 'comparable' && consumptionL100km !== null;
  const consumption: ConsumptionBlockBare = {
    consumptionL100km,
    consumptionKmPerL: l100kmToKmPerL(consumptionL100km),
    deviationPct: null,
    deviationDirection: null,
    complete: consumptionL100km !== null,
    comparable: consumptionComparable,
    reasons: consumptionReasons,
  };
  if (
    consumptionComparable &&
    consumptionL100km !== null &&
    reference.referenceL100km !== null
  ) {
    const current = Number(consumptionL100km);
    const ref = Number(reference.referenceL100km);
    if (ref > 0) {
      const pct = ((current - ref) / ref) * 100;
      const rounded = roundSignedValue(pct, 2);
      if (rounded === 0) {
        consumption.deviationPct = '0.00';
        consumption.deviationDirection = 'igual';
      } else if (rounded > 0) {
        consumption.deviationPct = `+${rounded.toFixed(2)}`;
        consumption.deviationDirection = 'consume_mas';
      } else {
        consumption.deviationPct = rounded.toFixed(2);
        consumption.deviationDirection = 'consume_menos';
      }
    }
  }

  const deviation = aggregateDeviationBlock(trips, comparabilityState);
  const expectedTime = aggregateExpectedTimeBlock(trips, comparabilityState);
  const arrival = aggregateArrivalBlock(trips, comparabilityState);

  const rawData: Record<string, unknown> = {
    comparableTrips: comparableTrips.length,
    totalTrips: trips.length,
    periodDistanceKm,
    totalLiters: accumulated.totalLiters,
    totalDistanceM: accumulated.totalDistanceM,
    completePieceCount: completePieces.length,
    incompleteSegmentCount: incompleteSegments.length,
    consumptionL100km,
    consumptionKmPerL: l100kmToKmPerL(consumptionL100km),
    reference: {
      referenceL100km: reference.referenceL100km,
      referenceKmPerL: reference.referenceKmPerL,
      source: reference.source,
      segmentId: reference.segmentId,
      evaluatedAt: reference.evaluatedAt,
      preserved: true,
    },
  };

  return {
    unit,
    sample: {
      minComparableTrips,
      minComparableKm: minComparableKm.toFixed(1),
      comparableTrips: comparableTrips.length,
      totalTrips: trips.length,
      periodDistanceKm,
      meetsThreshold,
      status: sampleStatus,
    },
    comparabilityState,
    comparable: comparabilityState === 'comparable',
    reference,
    consumption,
    deviation,
    expectedTime,
    arrival,
    rawData,
    incompleteSegments,
  };
}
