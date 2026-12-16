import { formatFuelDecimalCents, parseFuelDecimalCents } from '@geokontrol/core';
import { l100kmToKmPerL } from './conversion.js';
import { divRound, formatScaled } from './decimal.js';

export interface ConsumptionSegmentInput {
  liters: string;
  distanceM: number;
}

export interface AccumulatedConsumption {
  totalDistanceM: number;
  totalLiters: string;
  consumptionL100km: string | null;
  consumptionKmPerL: string | null;
}

export interface ComputedFleetContext extends AccumulatedConsumption {
  averageL100km: string | null;
  averageKmPerL: string | null;
  segmentCount: number;
  incompleteSegmentCount: number;
}

/**
 * Consumo acumulado de una unidad sobre sus tramos completos (`E04-REQ-69`,
 * `E04-REQ-70`): `Σ litros / Σ km * 100` en L/100 km con cuatro decimales.
 * La conversión a km/L sale del helper único del backend (`AD-53`).
 */
export function computeAccumulatedConsumption(
  segments: readonly ConsumptionSegmentInput[],
): AccumulatedConsumption {
  let litersCents = 0n;
  let distanceM = 0;
  for (const segment of segments) {
    const cents = parseFuelDecimalCents(segment.liters);
    if (cents === null) {
      throw new Error(`Litros inválidos en el agregado de consumo: ${segment.liters}`);
    }
    litersCents += cents;
    distanceM += segment.distanceM;
  }

  let consumptionL100km: string | null = null;
  if (distanceM > 0) {
    const consumption4 = divRound(litersCents * 10_000_000n, BigInt(distanceM));
    consumptionL100km = formatScaled(consumption4, 4);
  }

  return {
    totalDistanceM: distanceM,
    totalLiters: formatFuelDecimalCents(litersCents),
    consumptionL100km,
    consumptionKmPerL: l100kmToKmPerL(consumptionL100km),
  };
}

/**
 * Promedio de flota como contexto (`E04-REQ-69`..`E04-REQ-72`): los tramos
 * recibidos son los cerrados completos con distancia > 0 y comparación
 * vigente; los incompletos solo se cuentan aparte y nunca entran al promedio.
 */
export function computeFleetContext(
  segments: readonly ConsumptionSegmentInput[],
  incompleteSegmentCount: number,
): ComputedFleetContext {
  const accumulated = computeAccumulatedConsumption(segments);
  return {
    ...accumulated,
    averageL100km: accumulated.consumptionL100km,
    averageKmPerL: accumulated.consumptionKmPerL,
    segmentCount: segments.length,
    incompleteSegmentCount,
  };
}
