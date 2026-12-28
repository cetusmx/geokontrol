import {
  DECISION_METRICS,
  DECISION_METRIC_LABELS,
  type DecisionEffect,
  type DecisionMeasurement,
  type DecisionMetric,
  type DecisionNextPeriod,
  type DecisionState,
} from '@geokontrol/core';

export const DECISION_STATE_LABELS: Record<DecisionState, string> = {
  borrador: 'borrador',
  en_seguimiento: 'en seguimiento',
  medido: 'medido',
  no_medible: 'no medible',
};

export function decisionStateLabel(state: DecisionState): string {
  return DECISION_STATE_LABELS[state];
}

export function decisionStateVariant(
  state: DecisionState,
): 'ok' | 'warn' | 'danger' | 'neutral' {
  if (state === 'medido') return 'ok';
  if (state === 'en_seguimiento' || state === 'no_medible') return 'warn';
  return 'neutral';
}

export function metricOptions(): Array<{ value: DecisionMetric; label: string }> {
  return DECISION_METRICS.map((value) => ({
    value,
    label: DECISION_METRIC_LABELS[value],
  }));
}

export function nextResultLabel(result: DecisionNextPeriod['result']): string {
  switch (result) {
    case 'sostiene':
      return 'Sostiene efecto';
    case 'no_sostiene':
      return 'No sostiene el efecto';
    case 'no_medible':
      return 'No medible';
    default:
      return 'Pendiente';
  }
}

export function formatSignedNumber(value: string | number | null | undefined, unit = ''): string {
  if (value === null || value === undefined || value === '') return '—';
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return `${String(value)}${unit ? ` ${unit}` : ''}`;
  const raw = String(value);
  const unsigned = raw.replace(/^[+-]/, '');
  const prefix = numeric > 0 ? '+' : '';
  const rendered = numeric < 0 ? `−${unsigned}` : unsigned;
  return `${prefix}${rendered}${unit ? ` ${unit}` : ''}`;
}

export function formatMeasurementValue(
  measurement: DecisionMeasurement,
  metric: DecisionMetric,
): string {
  if (measurement.status === 'pendiente_cierre') return 'Pendiente';
  if (measurement.status === 'no_comparable') return 'No comparable';
  if (measurement.displayValue === null || measurement.displayValue === undefined) return '—';
  if (metric === 'consumo') {
    return `${String(measurement.displayValue)} ${measurement.displayUnit ?? 'km/L'}`;
  }
  if (metric === 'desvio_sostenido') {
    return `${String(measurement.displayValue)} ${measurement.displayUnit ?? 'km'}`;
  }
  const numeric = Number(measurement.displayValue);
  const signed = Number.isFinite(numeric)
    ? `${numeric > 0 ? '+' : ''}${numeric < 0 ? '−' + Math.abs(numeric) : numeric}`
    : String(measurement.displayValue);
  return `${signed} ${measurement.displayUnit ?? 'min'}`;
}

export function measurementReasonText(measurement: DecisionMeasurement): string | null {
  if (measurement.status !== 'no_comparable') return null;
  return measurement.reasonDetail ?? measurement.reason ?? 'No comparable';
}

export function formatEffectSummary(effect: DecisionEffect, metric: DecisionMetric): string {
  if (effect.state === 'pendiente') return 'Pendiente';
  if (effect.state === 'no_medible') return 'No medible';
  if (metric === 'consumo') {
    const pct = effect.deltaPct ? formatSignedNumber(effect.deltaPct, '%') : '—';
    return `${pct} · ${directionLabel(effect.direction)}`;
  }
  if (metric === 'desvio_sostenido') {
    const meters = Number(effect.delta);
    if (effect.deltaUnit === 'm' && Number.isFinite(meters)) {
      const km = (meters / 1000).toFixed(1);
      return `${formatSignedNumber(effect.delta, 'm')} (${formatSignedNumber(km, 'km')})`;
    }
    return formatSignedNumber(effect.delta, effect.deltaUnit ?? '');
  }
  return formatSignedNumber(effect.delta, effect.deltaUnit ?? 'min');
}

export function directionLabel(direction: DecisionEffect['direction']): string {
  if (direction === 'mejora') return 'mejora';
  if (direction === 'empeora') return 'empeora';
  if (direction === 'sin_cambio') return 'sin cambio';
  return '—';
}

export function formatNextSummary(next: DecisionNextPeriod, metric: DecisionMetric): string {
  if (next.result === 'pendiente') return 'Pendiente';
  if (next.result === 'no_medible') {
    return next.reasonDetail ? `No medible: ${next.reasonDetail}` : 'No medible';
  }
  const value = formatMeasurementValue(next.value, metric);
  const result = nextResultLabel(next.result);
  return `${result} (${value})`;
}

export function formatDecisionPeriod(month: string | null | undefined): string {
  if (!month) return '—';
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return month;
  const names = [
    'enero',
    'febrero',
    'marzo',
    'abril',
    'mayo',
    'junio',
    'julio',
    'agosto',
    'septiembre',
    'octubre',
    'noviembre',
    'diciembre',
  ];
  const name = names[Number(match[2]) - 1] ?? match[2]!;
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${match[1]}`;
}

export function currentQuarterLocal(todayIso: string): { year: number; quarter: number } {
  const [yearRaw, monthRaw] = todayIso.slice(0, 7).split('-');
  const year = Number(yearRaw);
  const month = Number(monthRaw);
  return { year, quarter: Math.floor((month - 1) / 3) + 1 };
}
