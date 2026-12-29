import type { MonthlyReason, MonthlyUnitComparabilityState } from '@geokontrol/core';

export function stateReason(state: MonthlyUnitComparabilityState): MonthlyReason | null {
  if (state === 'comparable' || state === 'sin_referencia') return null;
  return {
    code: state,
    detail:
      state === 'muestra_insuficiente'
        ? 'No alcanza la muestra mínima configurada.'
        : 'La Unidad no tiene viajes comparables en el periodo.',
  };
}

export function metricBlocksComparable(state: MonthlyUnitComparabilityState): boolean {
  return state === 'comparable' || state === 'sin_referencia';
}

export function withStateReason(
  reasons: MonthlyReason[],
  state: MonthlyUnitComparabilityState,
): MonthlyReason[] {
  const reason = stateReason(state);
  if (reason && !reasons.some((entry) => entry.code === reason.code)) {
    reasons.push(reason);
  }
  return reasons;
}
