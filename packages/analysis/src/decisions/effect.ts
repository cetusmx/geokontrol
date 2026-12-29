import {
  DECISION_METRIC_UNITS,
  type DecisionEffect,
  type DecisionEffectDirection,
  type DecisionMeasurement,
  type DecisionMetric,
} from '@geokontrol/core';
import { formatSignedDecimal, roundSignedValue } from '../monthly/aggregate.js';
import { numberOrNull } from './measurement.js';
import type { DecisionNextEvaluation } from './types.js';

function ensurePeriod(text: string): string {
  const trimmed = text.trim();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function directionFromDelta(delta: number): DecisionEffectDirection {
  if (delta < 0) return 'mejora';
  if (delta > 0) return 'empeora';
  return 'sin_cambio';
}

/**
 * Efecto antes/después según A-E06-2/3: delta = después − antes y negativo es mejora.
 */
export function computeDecisionEffect(options: {
  metric: DecisionMetric;
  before: DecisionMeasurement;
  after: DecisionMeasurement;
  measuredAt: string;
}): DecisionEffect {
  const { metric, before, after, measuredAt } = options;
  if (after.status === 'pendiente_cierre' || before.status === 'pendiente_cierre') {
    return {
      state: 'pendiente',
      delta: null,
      deltaUnit: null,
      deltaPct: null,
      direction: null,
      reason: null,
      reasonDetail: null,
      measuredAt: null,
    };
  }

  if (before.status !== 'comparable' || after.status !== 'comparable') {
    const beforeBad = before.status !== 'comparable';
    const source = beforeBad ? before : after;
    const reason =
      source.reason ?? (beforeBad ? 'valor_antes_no_comparable' : 'valor_despues_no_comparable');
    const baseDetail = beforeBad
      ? 'El valor antes no es comparable'
      : 'El valor después no es comparable';
    const detail = source.reasonDetail
      ? `${baseDetail}: ${ensurePeriodText(source.reasonDetail)}`
      : `${baseDetail}.`;
    return {
      state: 'no_medible',
      delta: null,
      deltaUnit: null,
      deltaPct: null,
      direction: null,
      reason,
      reasonDetail: detail,
      measuredAt: after.recordedAt ?? measuredAt,
    };
  }

  const beforeNumber = numberOrNull(before.canonicalValue);
  const afterNumber = numberOrNull(after.canonicalValue);
  if (beforeNumber === null || afterNumber === null) {
    return {
      state: 'no_medible',
      delta: null,
      deltaUnit: null,
      deltaPct: null,
      direction: null,
      reason: 'valor_no_disponible',
      reasonDetail: 'No se pudo calcular el efecto con los valores disponibles.',
      measuredAt: after.recordedAt ?? measuredAt,
    };
  }

  const unit = DECISION_METRIC_UNITS[metric].canonicalUnit;
  if (metric === 'consumo') {
    const deltaNumber = roundSignedValue(afterNumber - beforeNumber, 4);
    const deltaPct =
      beforeNumber !== 0
        ? formatSignedDecimal(((afterNumber - beforeNumber) / beforeNumber) * 100, 2)
        : null;
    return {
      state: 'medido',
      delta: formatSignedDecimal(afterNumber - beforeNumber, 4),
      deltaUnit: unit,
      deltaPct,
      direction: directionFromDelta(deltaNumber),
      reason: null,
      reasonDetail: null,
      measuredAt: after.recordedAt ?? measuredAt,
    };
  }

  const deltaInt = Math.trunc(afterNumber - beforeNumber);
  return {
    state: 'medido',
    delta: deltaInt,
    deltaUnit: unit,
    deltaPct: null,
    direction: directionFromDelta(deltaInt),
    reason: null,
    reasonDetail: null,
    measuredAt: after.recordedAt ?? measuredAt,
  };
}
function ensurePeriodText(text: string): string {
  return ensurePeriod(text);
}

/**
 * Evalúa si el efecto se sostiene dos periodos al cerrar `effectPeriod + 1`.
 */
export function evaluateDecisionNextPeriod(options: {
  metric: DecisionMetric;
  before: DecisionMeasurement;
  effect: DecisionEffect;
  next: DecisionMeasurement;
  evaluatedAt: string;
}): DecisionNextEvaluation {
  const { metric, before, effect, next, evaluatedAt } = options;
  if (next.status === 'pendiente_cierre') {
    return {
      result: 'pendiente',
      delta: null,
      deltaUnit: null,
      reason: null,
      reasonDetail: null,
      evaluatedAt: null,
    };
  }
  if (effect.state !== 'medido') {
    return {
      result: 'no_medible',
      delta: null,
      deltaUnit: null,
      reason: 'sin_efecto_medido',
      reasonDetail: 'No hay un efecto medido que sostener.',
      evaluatedAt,
    };
  }
  if (next.status !== 'comparable') {
    return {
      result: 'no_medible',
      delta: null,
      deltaUnit: null,
      reason: next.reason ?? 'valor_siguiente_no_comparable',
      reasonDetail: next.reasonDetail
        ? `El periodo siguiente no es comparable: ${ensurePeriodText(next.reasonDetail)}`
        : 'El periodo siguiente no es comparable.',
      evaluatedAt,
    };
  }

  const beforeNumber = numberOrNull(before.canonicalValue);
  const nextNumber = numberOrNull(next.canonicalValue);
  if (beforeNumber === null || nextNumber === null) {
    return {
      result: 'no_medible',
      delta: null,
      deltaUnit: null,
      reason: 'valor_no_disponible',
      reasonDetail: 'No se pudo comparar el periodo siguiente contra el valor antes.',
      evaluatedAt,
    };
  }
  const unit = DECISION_METRIC_UNITS[metric].canonicalUnit;
  const improvedEffect = effect.direction === 'mejora';
  if (metric === 'consumo') {
    const deltaNumber = roundSignedValue(nextNumber - beforeNumber, 4);
    return {
      result: improvedEffect && deltaNumber < 0 ? 'sostiene' : 'no_sostiene',
      delta: formatSignedDecimal(nextNumber - beforeNumber, 4),
      deltaUnit: unit,
      reason: null,
      reasonDetail: null,
      evaluatedAt,
    };
  }
  const deltaInt = Math.trunc(nextNumber - beforeNumber);
  return {
    result: improvedEffect && deltaInt < 0 ? 'sostiene' : 'no_sostiene',
    delta: deltaInt,
    deltaUnit: unit,
    reason: null,
    reasonDetail: null,
    evaluatedAt,
  };
}
