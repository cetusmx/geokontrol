import {
  formatFuelDecimalCents,
  parseFuelDecimalCents,
  type FuelSegmentCompleteness,
  type FuelSegmentReason,
} from '@geokontrol/core';

export interface SegmentComparisonInput {
  liters: string;
  distanceM: number;
  completeness: FuelSegmentCompleteness;
  incompleteReasons: readonly FuelSegmentReason[];
  referenceL100km: string | null;
}

export interface ComputedSegmentComparison {
  referenceL100km: string | null;
  consumptionL100km: string | null;
  deviationPct: string | null;
  isComplete: boolean;
  incompleteReasons: FuelSegmentReason[];
}

function divRound(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) return 0n;
  const half = denominator / 2n;
  if (numerator >= 0n) return (numerator + half) / denominator;
  return -((-numerator + half) / denominator);
}

function formatScaled(value: bigint, decimals: number): string {
  const scale = 10n ** BigInt(decimals);
  const sign = value < 0n ? '-' : '';
  const abs = value < 0n ? -value : value;
  const whole = abs / scale;
  const fraction = (abs % scale).toString().padStart(decimals, '0');
  return `${sign}${whole}.${fraction}`;
}

/**
 * Comparación vigente de un tramo cerrado (`E04-REQ-63`..`E04-REQ-68`,
 * `E04-REQ-73`, `AD-53`): consumo en L/100 km desde litros y metros, referencia
 * copiada de la unidad y desviación solo si el tramo es completo y tiene
 * referencia. Sin referencia o sin consumo el tramo queda incompleto con su
 * motivo (`INV-9`).
 */
export function computeSegmentComparison(
  input: SegmentComparisonInput,
): ComputedSegmentComparison {
  const reasons: FuelSegmentReason[] = input.incompleteReasons.map((reason) => ({ ...reason }));

  let referenceL100km: string | null = null;
  let referenceCents: bigint | null = null;
  if (input.referenceL100km !== null) {
    const parsed = parseFuelDecimalCents(input.referenceL100km);
    if (parsed !== null && parsed > 0n) {
      referenceCents = parsed;
      referenceL100km = formatFuelDecimalCents(parsed);
    }
  }

  let consumptionL100km: string | null = null;
  let consumption4: bigint | null = null;
  const litersCents = parseFuelDecimalCents(input.liters);
  if (litersCents !== null && input.distanceM > 0) {
    // consumption L/100 km * 10^4 = (litersCents / 100) * 100000 / distance * 10^4
    consumption4 = divRound(litersCents * 10_000_000n, BigInt(input.distanceM));
    consumptionL100km = formatScaled(consumption4, 4);
  }

  if (referenceL100km === null) {
    reasons.push({ code: 'sin_referencia', tripId: null, detail: null });
  }
  if (consumptionL100km === null) {
    reasons.push({ code: 'sin_consumo', tripId: null, detail: null });
  }

  let deviationPct: string | null = null;
  if (
    input.completeness === 'completo' &&
    referenceCents !== null &&
    consumption4 !== null &&
    consumption4 > 0n
  ) {
    // deviation % = (consumption4 / referenceCents - 100); con dos decimales:
    const deviation2 = divRound((consumption4 - 100n * referenceCents) * 100n, referenceCents);
    deviationPct = formatScaled(deviation2, 2);
  }

  const isComplete =
    input.completeness === 'completo' &&
    referenceL100km !== null &&
    consumptionL100km !== null &&
    deviationPct !== null;

  return {
    referenceL100km,
    consumptionL100km,
    deviationPct,
    isComplete,
    incompleteReasons: reasons,
  };
}
