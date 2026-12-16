import type { FuelTripPortionValue } from '@geokontrol/core';

export type FuelTripPortion = FuelTripPortionValue;

export interface AttributionPieceInput {
  tripId: string;
  portion: FuelTripPortion;
  distanceM: number;
}

export interface AttributionResult {
  tripId: string;
  portion: FuelTripPortion;
  shareRatio: string;
  litersCents: bigint;
  costCents: bigint;
}

const SHARE_SCALE = 100_000_000n;

function formatScaled(value: bigint, scale: bigint, decimals: number): string {
  const whole = value / scale;
  const fraction = (value % scale).toString().padStart(decimals, '0');
  return `${whole}.${fraction}`;
}

function splitCents(totalCents: bigint, weights: bigint[]): bigint[] {
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0n);
  if (totalWeight <= 0n || totalCents <= 0n) return weights.map(() => 0n);

  const floors: bigint[] = [];
  const remainders: bigint[] = [];
  let distributed = 0n;
  for (const weight of weights) {
    const numerator = totalCents * weight;
    const floor = numerator / totalWeight;
    floors.push(floor);
    remainders.push(numerator % totalWeight);
    distributed += floor;
  }

  let leftover = totalCents - distributed;
  const order = weights
    .map((_, index) => index)
    .sort((left, right) => {
      const diff = remainders[right]! - remainders[left]!;
      if (diff !== 0n) return diff > 0n ? 1 : -1;
      return left - right;
    });
  for (const index of order) {
    if (leftover <= 0n) break;
    floors[index] = floors[index]! + 1n;
    leftover -= 1n;
  }
  return floors;
}

/**
 * Reparte litros y costo del tramo entre sus piezas en proporción a la
 * distancia, en centésimas enteras y restos mayores; los empates se resuelven
 * por `tripId` y `portion` para que el resultado sea determinista y la suma
 * coincida exactamente con los totales del tramo (`E04-REQ-43`..`E04-REQ-45`,
 * `AD-47`).
 */
export function distributeAttribution(
  totalLitersCents: bigint,
  totalCostCents: bigint,
  pieces: readonly AttributionPieceInput[],
): AttributionResult[] {
  if (pieces.length === 0) return [];

  const ordered = pieces
    .map((piece, index) => ({ piece, index }))
    .sort((left, right) => {
      if (left.piece.tripId !== right.piece.tripId) {
        return left.piece.tripId < right.piece.tripId ? -1 : 1;
      }
      if (left.piece.portion !== right.piece.portion) {
        return left.piece.portion < right.piece.portion ? -1 : 1;
      }
      return left.index - right.index;
    })
    .map(({ piece }) => piece);

  const weights = ordered.map((piece) => BigInt(Math.max(0, piece.distanceM)));
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0n);
  const liters = splitCents(totalLitersCents, weights);
  const costs = splitCents(totalCostCents, weights);

  const results = ordered.map((piece, index) => {
    const weight = weights[index]!;
    const shareScaled =
      totalWeight <= 0n
        ? 0n
        : (weight * SHARE_SCALE + totalWeight / 2n) / totalWeight;
    return {
      tripId: piece.tripId,
      portion: piece.portion,
      shareRatio: formatScaled(shareScaled, SHARE_SCALE, 8),
      litersCents: liters[index]!,
      costCents: costs[index]!,
    };
  });

  return results.sort((left, right) => {
    if (left.tripId !== right.tripId) return left.tripId < right.tripId ? -1 : 1;
    if (left.portion !== right.portion) return left.portion < right.portion ? -1 : 1;
    return 0;
  });
}
