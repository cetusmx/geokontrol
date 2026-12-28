import {
  DECISION_METRIC_UNITS,
  type DecisionEffect,
  type DecisionEffectDirection,
  type DecisionMeasurement,
  type DecisionMetric,
  type DecisionNextResult,
  type DecisionScope,
  type DecisionEvaluationState,
  type MonthlySampleStatus,
  type MonthlyUnitComparabilityState,
} from '@geokontrol/core';
import { l100kmToKmPerL } from '@geokontrol/fuel';
import { formatPlainDecimal, formatSignedDecimal, roundSignedValue } from '../monthly/aggregate.js';
import { addMonthsToMonth, parseMonth } from '../monthly/calendar.js';

export interface DecisionUnitSnapshot {
  periodMonth: string;
  reportId: string;
  comparabilityState: MonthlyUnitComparabilityState;
  sampleStatus: MonthlySampleStatus;
  comparableTrips: number;
  consumption: unknown;
  deviation: unknown;
  expectedTime: unknown;
  arrival: unknown;
  recordedAt?: string | null;
}

export interface DecisionFleetSnapshot {
  periodMonth: string;
  reportId: string;
  comparableTrips: number;
  consumption: unknown;
  deviation: unknown;
  expectedTime: unknown;
  arrival: unknown;
  recordedAt?: string | null;
}

export type DecisionPeriodSnapshot =
  | { kind: 'missing'; period: string }
  | { kind: 'unit'; data: DecisionUnitSnapshot }
  | { kind: 'fleet'; data: DecisionFleetSnapshot };

export interface DecisionNextEvaluation {
  result: DecisionNextResult;
  delta: string | number | null;
  deltaUnit: string | null;
  reason: string | null;
  reasonDetail: string | null;
  evaluatedAt: string | null;
}

function asObject(value: unknown): Record<string, unknown> {
  if (value === null || value === undefined) return {};
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function firstBlockReason(block: Record<string, unknown>): { code: string; detail: string | null } | null {
  const reasons = Array.isArray(block.reasons) ? block.reasons : [];
  for (const entry of reasons) {
    const obj = asObject(entry);
    if (typeof obj.code === 'string' && obj.code.length > 0) {
      return {
        code: obj.code,
        detail: typeof obj.detail === 'string' && obj.detail.trim().length > 0 ? obj.detail : null,
      };
    }
  }
  return null;
}

function ensurePeriod(text: string): string {
  const trimmed = text.trim();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function defaultReasonDetail(period: string, reason: string): string {
  switch (reason) {
    case 'sin_datos_suficientes':
      return `Sin datos suficientes en ${period}.`;
    case 'muestra_insuficiente':
      return `Muestra insuficiente en ${period}.`;
    case 'sin_referencia':
      return `Sin referencia en ${period}.`;
    case 'sin_paradas_de_entrega':
      return `Sin paradas de entrega en ${period}.`;
    case 'desvio_incompleto':
      return `Desvío incompleto en ${period}.`;
    case 'tiempo_incompleto':
      return `Diferencia esperada de tiempo incompleta en ${period}.`;
    case 'arribo_incompleto':
      return `Arribo incompleto en ${period}.`;
    case 'sin_consumo':
      return `Sin consumo comparable en ${period}.`;
    default:
      return `Métrica incompleta en ${period}.`;
  }
}

function makeMeasurementBase(
  metric: DecisionMetric,
  period: string,
  status: DecisionEvaluationState,
  options: {
    reportId?: string | null;
    recordedAt?: string | null;
  } = {},
): DecisionMeasurement {
  const units = DECISION_METRIC_UNITS[metric];
  return {
    period,
    status,
    metric,
    canonicalValue: null,
    canonicalUnit: units.canonicalUnit,
    displayValue: null,
    displayUnit: units.displayUnit,
    reason: null,
    reasonDetail: null,
    context: null,
    reportId: options.reportId ?? null,
    recordedAt: options.recordedAt ?? null,
  };
}

function noComparableMeasurement(
  metric: DecisionMetric,
  period: string,
  reason: string,
  reasonDetail: string | null,
  options: { reportId?: string | null; recordedAt?: string | null; context?: Record<string, unknown> | null } = {},
): DecisionMeasurement {
  return {
    ...makeMeasurementBase(metric, period, 'no_comparable', options),
    reason,
    reasonDetail: reasonDetail ?? defaultReasonDetail(period, reason),
    context: options.context ?? null,
  };
}

function unitStateReason(
  state: MonthlyUnitComparabilityState,
  sampleStatus: MonthlySampleStatus,
  block: Record<string, unknown>,
  fallbackReason: string,
  period: string,
  options: { includeReferenceReason?: boolean } = {},
): { reason: string; reasonDetail: string | null } {
  if (sampleStatus === 'insuficiente' || state === 'muestra_insuficiente') {
    return { reason: 'muestra_insuficiente', reasonDetail: defaultReasonDetail(period, 'muestra_insuficiente') };
  }
  if (sampleStatus === 'sin_datos' || state === 'sin_datos_suficientes') {
    return {
      reason: 'sin_datos_suficientes',
      reasonDetail: defaultReasonDetail(period, 'sin_datos_suficientes'),
    };
  }
  if (options.includeReferenceReason === true && state === 'sin_referencia') {
    return { reason: 'sin_referencia', reasonDetail: defaultReasonDetail(period, 'sin_referencia') };
  }
  const blockReason = firstBlockReason(block);
  if (blockReason) {
    return {
      reason: blockReason.code,
      reasonDetail: blockReason.detail ?? defaultReasonDetail(period, blockReason.code),
    };
  }
  return { reason: fallbackReason, reasonDetail: defaultReasonDetail(period, fallbackReason) };
}

function measureUnit(
  metric: DecisionMetric,
  snapshot: DecisionUnitSnapshot,
): DecisionMeasurement {
  const period = snapshot.periodMonth;
  const reportId = snapshot.reportId;
  const recordedAt = snapshot.recordedAt ?? null;
  const base = { reportId, recordedAt };

  if (metric === 'consumo') {
    const block = asObject(snapshot.consumption);
    const raw = numberOrNull(block.consumptionL100km);
    const comparable =
      snapshot.comparabilityState === 'comparable' &&
      block.complete === true &&
      block.comparable === true &&
      raw !== null &&
      raw > 0;
    if (!comparable) {
      const reason = unitStateReason(
        snapshot.comparabilityState,
        snapshot.sampleStatus,
        block,
        'metrica_incompleta',
        period,
        { includeReferenceReason: true },
      );
      return noComparableMeasurement(metric, period, reason.reason, reason.reasonDetail, {
        ...base,
        context: {
          comparabilityState: snapshot.comparabilityState,
          sampleStatus: snapshot.sampleStatus,
          consumptionL100km: raw === null ? null : formatPlainDecimal(raw, 4),
        },
      });
    }
    const canonical = formatPlainDecimal(raw, 4);
    return {
      ...makeMeasurementBase(metric, period, 'comparable', base),
      canonicalValue: canonical,
      displayValue: l100kmToKmPerL(canonical),
      context: {
        comparabilityState: snapshot.comparabilityState,
        sampleStatus: snapshot.sampleStatus,
        consumptionL100km: canonical,
        deviationPct: typeof block.deviationPct === 'string' ? block.deviationPct : null,
      },
    };
  }

  if (metric === 'desvio_sostenido') {
    const block = asObject(snapshot.deviation);
    const distance = numberOrNull(block.distanceOutsideMTotal);
    const measuredTrips = numberOrNull(block.measuredTrips) ?? 0;
    const comparable =
      snapshot.sampleStatus === 'suficiente' &&
      block.complete === true &&
      block.comparable === true &&
      measuredTrips > 0 &&
      distance !== null;
    if (!comparable) {
      const reason = unitStateReason(
        snapshot.comparabilityState,
        snapshot.sampleStatus,
        block,
        'desvio_incompleto',
        period,
      );
      return noComparableMeasurement(metric, period, reason.reason, reason.reasonDetail, {
        ...base,
        context: {
          comparabilityState: snapshot.comparabilityState,
          sampleStatus: snapshot.sampleStatus,
        },
      });
    }
    const meters = Math.trunc(distance);
    return {
      ...makeMeasurementBase(metric, period, 'comparable', base),
      canonicalValue: meters,
      displayValue: (meters / 1000).toFixed(1),
      context: {
        sustainedExitsTotal: numberOrNull(block.sustainedExitsTotal) ?? 0,
        timeOutsideMinutesTotal: numberOrNull(block.timeOutsideMinutesTotal) ?? 0,
        measuredTrips,
      },
    };
  }

  if (metric === 'diferencia_esperada_tiempo') {
    const block = asObject(snapshot.expectedTime);
    const average = numberOrNull(block.averageDiffMinutes);
    const measuredTrips = numberOrNull(block.measuredTrips) ?? 0;
    const comparable =
      snapshot.sampleStatus === 'suficiente' &&
      block.complete === true &&
      block.comparable === true &&
      measuredTrips > 0 &&
      average !== null;
    if (!comparable) {
      const reason = unitStateReason(
        snapshot.comparabilityState,
        snapshot.sampleStatus,
        block,
        'tiempo_incompleto',
        period,
      );
      return noComparableMeasurement(metric, period, reason.reason, reason.reasonDetail, {
        ...base,
        context: {
          comparabilityState: snapshot.comparabilityState,
          sampleStatus: snapshot.sampleStatus,
        },
      });
    }
    const minutes = Math.trunc(average);
    return {
      ...makeMeasurementBase(metric, period, 'comparable', base),
      canonicalValue: minutes,
      displayValue: minutes,
      context: {
        totalDiffMinutes: numberOrNull(block.totalDiffMinutes),
        totalDiffSeconds: numberOrNull(block.totalDiffSeconds),
        measuredTrips,
      },
    };
  }

  // arribo_por_parada
  const block = asObject(snapshot.arrival);
  const average = numberOrNull(block.averageArrivalDiffMinutes);
  const measuredStops = numberOrNull(block.measuredStops) ?? 0;
  const blockReason = firstBlockReason(block);
  const sinParadas = blockReason?.code === 'sin_paradas_de_entrega';
  const comparable =
    snapshot.sampleStatus === 'suficiente' &&
    block.complete === true &&
    block.comparable === true &&
    measuredStops > 0 &&
    average !== null;
  if (!comparable) {
    const reason = unitStateReason(
      snapshot.comparabilityState,
      snapshot.sampleStatus,
      block,
      sinParadas ? 'sin_paradas_de_entrega' : 'arribo_incompleto',
      period,
    );
    return noComparableMeasurement(metric, period, reason.reason, reason.reasonDetail, {
      ...base,
      context: {
        comparabilityState: snapshot.comparabilityState,
        sampleStatus: snapshot.sampleStatus,
        measuredStops,
        totalStops: numberOrNull(block.totalStops) ?? 0,
      },
    });
  }
  const minutes = Math.trunc(average);
  return {
    ...makeMeasurementBase(metric, period, 'comparable', base),
    canonicalValue: minutes,
    displayValue: minutes,
    context: {
      measuredStops,
      measuredOrders: numberOrNull(block.measuredOrders) ?? 0,
      totalStops: numberOrNull(block.totalStops) ?? measuredStops,
    },
  };
}

function measureFleet(metric: DecisionMetric, snapshot: DecisionFleetSnapshot): DecisionMeasurement {
  const period = snapshot.periodMonth;
  const base = { reportId: snapshot.reportId, recordedAt: snapshot.recordedAt ?? null };
  const comparableTrips = snapshot.comparableTrips;

  if (metric === 'consumo') {
    const block = asObject(snapshot.consumption);
    const raw = numberOrNull(block.consumptionL100km);
    if (comparableTrips <= 0) {
      return noComparableMeasurement(metric, period, 'sin_datos_suficientes', null, {
        ...base,
        context: {
          totalDistanceM: numberOrNull(block.totalDistanceM) ?? 0,
          totalLiters: block.totalLiters === null || block.totalLiters === undefined ? null : String(block.totalLiters),
        },
      });
    }
    if (raw === null || raw <= 0) {
      return noComparableMeasurement(metric, period, 'sin_consumo', defaultReasonDetail(period, 'sin_consumo'), {
        ...base,
        context: {
          totalDistanceM: numberOrNull(block.totalDistanceM) ?? 0,
          totalLiters: block.totalLiters === null || block.totalLiters === undefined ? null : String(block.totalLiters),
        },
      });
    }
    const canonical = formatPlainDecimal(raw, 4);
    return {
      ...makeMeasurementBase(metric, period, 'comparable', base),
      canonicalValue: canonical,
      displayValue: l100kmToKmPerL(canonical),
      context: {
        totalDistanceM: numberOrNull(block.totalDistanceM) ?? 0,
        totalLiters: block.totalLiters === null || block.totalLiters === undefined ? null : String(block.totalLiters),
      },
    };
  }

  if (metric === 'desvio_sostenido') {
    const block = asObject(snapshot.deviation);
    const distance = numberOrNull(block.distanceOutsideMTotal);
    const measuredTrips = numberOrNull(block.measuredTrips) ?? 0;
    if (comparableTrips <= 0) {
      return noComparableMeasurement(metric, period, 'sin_datos_suficientes', null, base);
    }
    if (distance === null || measuredTrips <= 0 || measuredTrips !== comparableTrips) {
      return noComparableMeasurement(metric, period, 'desvio_incompleto', null, base);
    }
    const meters = Math.trunc(distance);
    return {
      ...makeMeasurementBase(metric, period, 'comparable', base),
      canonicalValue: meters,
      displayValue: (meters / 1000).toFixed(1),
      context: {
        sustainedExitsTotal: numberOrNull(block.sustainedExitsTotal) ?? 0,
        timeOutsideMinutesTotal: numberOrNull(block.timeOutsideMinutesTotal) ?? 0,
        measuredTrips,
      },
    };
  }

  if (metric === 'diferencia_esperada_tiempo') {
    const block = asObject(snapshot.expectedTime);
    const average = numberOrNull(block.averageDiffMinutes);
    const measuredTrips = numberOrNull(block.measuredTrips) ?? 0;
    if (comparableTrips <= 0) {
      return noComparableMeasurement(metric, period, 'sin_datos_suficientes', null, base);
    }
    if (average === null || measuredTrips <= 0 || measuredTrips !== comparableTrips) {
      return noComparableMeasurement(metric, period, 'tiempo_incompleto', null, base);
    }
    const minutes = Math.trunc(average);
    return {
      ...makeMeasurementBase(metric, period, 'comparable', base),
      canonicalValue: minutes,
      displayValue: minutes,
      context: {
        totalDiffMinutes: numberOrNull(block.totalDiffMinutes),
        totalDiffSeconds: numberOrNull(block.totalDiffSeconds),
        measuredTrips,
      },
    };
  }

  const block = asObject(snapshot.arrival);
  const average = numberOrNull(block.averageArrivalDiffMinutes);
  const measuredStops = numberOrNull(block.measuredStops) ?? 0;
  const totalStops = numberOrNull(block.totalStops) ?? 0;
  if (comparableTrips <= 0) {
    return noComparableMeasurement(metric, period, 'sin_datos_suficientes', null, base);
  }
  if (measuredStops <= 0 || average === null) {
    const reason = totalStops === 0 ? 'sin_paradas_de_entrega' : 'arribo_incompleto';
    return noComparableMeasurement(metric, period, reason, null, base);
  }
  if (totalStops !== measuredStops) {
    return noComparableMeasurement(metric, period, 'arribo_incompleto', null, base);
  }
  const minutes = Math.trunc(average);
  return {
    ...makeMeasurementBase(metric, period, 'comparable', base),
    canonicalValue: minutes,
    displayValue: minutes,
    context: { measuredStops, totalStops },
  };
}

/**
 * Construye la instantánea de una métrica de decisión desde un informe cerrado.
 * Un informe ausente devuelve `pendiente_cierre` y nunca inventa ceros.
 */
export function buildDecisionMeasurement(options: {
  metric: DecisionMetric;
  period: string;
  scope: DecisionScope;
  snapshot: DecisionPeriodSnapshot | null;
  pendingDetail?: string | null;
}): DecisionMeasurement {
  const { metric, period, scope, snapshot, pendingDetail } = options;
  if (snapshot === null || snapshot.kind === 'missing') {
    return {
      ...makeMeasurementBase(metric, period, 'pendiente_cierre', {
        reportId: null,
        recordedAt: null,
      }),
      reasonDetail: pendingDetail ?? null,
    };
  }
  if (snapshot.kind === 'unit') {
    if (scope !== 'unidad') {
      return noComparableMeasurement(metric, period, 'sin_datos_suficientes', null);
    }
    return measureUnit(metric, snapshot.data);
  }
  if (scope !== 'flota') {
    return noComparableMeasurement(metric, period, 'sin_datos_suficientes', null);
  }
  return measureFleet(metric, snapshot.data);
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

export function quarterOfMonth(month: string): { year: number; quarter: number } {
  const { year, month: monthNumber } = parseMonth(month);
  return { year, quarter: Math.floor((monthNumber - 1) / 3) + 1 };
}

export function quarterBounds(
  year: number,
  quarter: number,
): { startMonth: string; endMonthExclusive: string; period: string } {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new RangeError(`Año de trimestre inválido: ${year}`);
  }
  if (!Number.isInteger(quarter) || quarter < 1 || quarter > 4) {
    throw new RangeError(`Trimestre inválido: ${quarter}`);
  }
  const firstMonth = (quarter - 1) * 3 + 1;
  const startMonth = `${String(year).padStart(4, '0')}-${String(firstMonth).padStart(2, '0')}`;
  return {
    startMonth,
    endMonthExclusive: addMonthsToMonth(startMonth, 3),
    period: `${String(year).padStart(4, '0')}-Q${quarter}`,
  };
}
