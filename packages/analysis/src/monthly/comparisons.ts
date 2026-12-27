import type {
  MonthlyArrivalComparisons,
  MonthlyComparisonReason,
  MonthlyComparisonStatus,
  MonthlyConsumptionComparisons,
  MonthlyDeviationComparisons,
  MonthlyTimeComparisons,
  MonthlyUnitComparabilityState,
} from '@geokontrol/core';
import { l100kmToKmPerL } from '@geokontrol/fuel';
import {
  roundSignedValue,
  type ArrivalBlockBare,
  type ConsumptionBlockBare,
  type DeviationBlockBare,
  type ExpectedTimeBlockBare,
} from './aggregate.js';

export interface BaseUnitSnapshot {
  comparabilityState: MonthlyUnitComparabilityState;
  consumption: ConsumptionBlockBare;
  deviation: DeviationBlockBare;
  expectedTime: ExpectedTimeBlockBare;
  arrival: ArrivalBlockBare;
}

export interface UnitComparisons {
  consumption: MonthlyConsumptionComparisons;
  deviation: MonthlyDeviationComparisons;
  expectedTime: MonthlyTimeComparisons;
  arrival: MonthlyArrivalComparisons;
}

type BasisKind = 'previousMonth' | 'sameMonthLastYear';

const STATE_DETAIL: Record<string, string> = {
  sin_referencia: 'sin referencia',
  muestra_insuficiente: 'muestra insuficiente',
  sin_datos_suficientes: 'sin datos suficientes',
};

function baseStatus(options: {
  basisPeriod: string;
  basisKind: BasisKind;
  retentionStartMonth: string;
  baseReportExists: boolean;
  base: BaseUnitSnapshot | null;
}): {
  status: MonthlyComparisonStatus;
  reason: MonthlyComparisonReason | null;
  reasonDetail: string | null;
} {
  const { basisPeriod, basisKind, retentionStartMonth, baseReportExists, base } = options;
  if (basisKind === 'sameMonthLastYear' && basisPeriod < retentionStartMonth) {
    return {
      status: 'sin_comparacion',
      reason: 'fuera_de_retencion',
      reasonDetail: 'El mismo mes del año anterior está fuera de la retención de 3 años.',
    };
  }
  if (!baseReportExists) {
    return {
      status: 'sin_comparacion',
      reason: 'sin_informe',
      reasonDetail: `No hay informe cerrado para ${basisPeriod}.`,
    };
  }
  if (base === null) {
    return {
      status: 'no_comparable',
      reason: 'sin_datos_suficientes',
      reasonDetail: `La unidad no tiene datos en ${basisPeriod}.`,
    };
  }
  if (base.comparabilityState !== 'comparable') {
    return {
      status: 'no_comparable',
      reason: base.comparabilityState,
      reasonDetail: `${STATE_DETAIL[base.comparabilityState] ?? base.comparabilityState} en ${basisPeriod}.`,
    };
  }
  return { status: 'comparable', reason: null, reasonDetail: null };
}

function currentUnavailableReason(
  state: MonthlyUnitComparabilityState,
): { reason: MonthlyComparisonReason; detail: string } | null {
  if (state === 'sin_datos_suficientes') {
    return { reason: 'sin_datos_suficientes', detail: 'Sin datos suficientes en el periodo.' };
  }
  if (state === 'muestra_insuficiente') {
    return { reason: 'muestra_insuficiente', detail: 'Muestra insuficiente en el periodo.' };
  }
  return null;
}

function signedString(value: number, decimals: number): string {
  const rounded = roundSignedValue(value, decimals);
  if (rounded === 0) return (0).toFixed(decimals);
  const fixed = Math.abs(rounded).toFixed(decimals);
  return `${rounded > 0 ? '+' : '-'}${fixed}`;
}

function directionOf(delta: number): 'consume_mas' | 'consume_menos' | 'igual' {
  const rounded = roundSignedValue(delta, 4);
  if (rounded > 0) return 'consume_mas';
  if (rounded < 0) return 'consume_menos';
  return 'igual';
}

function consumptionComparison(options: {
  current: ConsumptionBlockBare;
  state: MonthlyUnitComparabilityState;
  basisPeriod: string;
  basisKind: BasisKind;
  retentionStartMonth: string;
  baseReportExists: boolean;
  base: BaseUnitSnapshot | null;
}) {
  const base = baseStatus(options);
  const currentValues = {
    currentConsumptionL100km: options.current.consumptionL100km,
    currentConsumptionKmPerL: options.current.consumptionKmPerL,
    basisConsumptionL100km: options.base?.consumption.consumptionL100km ?? null,
    basisConsumptionKmPerL:
      options.base?.consumption.consumptionKmPerL ??
      (options.base?.consumption.consumptionL100km
        ? l100kmToKmPerL(options.base.consumption.consumptionL100km)
        : null),
  };
  const baseReason =
    base.status !== 'comparable'
      ? { status: base.status, reason: base.reason, reasonDetail: base.reasonDetail }
      : null;
  const unavailable = currentUnavailableReason(options.state);
  let status = base.status;
  let reason = base.reason;
  let reasonDetail = base.reasonDetail;
  if (baseReason === null && unavailable !== null) {
    status = 'no_comparable';
    reason = unavailable.reason;
    reasonDetail = unavailable.detail;
  }
  if (status === 'comparable') {
    const currentL = options.current.consumptionL100km;
    const basisL = options.base?.consumption.consumptionL100km ?? null;
    if (currentL === null || basisL === null || Number(basisL) <= 0) {
      status = 'no_comparable';
      reason = 'metrica_incompleta';
      reasonDetail = 'Consumo incompleto en el periodo actual o base.';
    }
  }
  if (status !== 'comparable') {
    return {
      ...currentValues,
      status,
      basisPeriod: options.basisPeriod,
      reason,
      reasonDetail,
      deltaL100km: null,
      deltaPct: null,
      direction: null,
    };
  }
  const currentL = Number(options.current.consumptionL100km);
  const basisL = Number(options.base!.consumption.consumptionL100km);
  const deltaL = currentL - basisL;
  const deltaPct = ((currentL - basisL) / basisL) * 100;
  return {
    ...currentValues,
    status,
    basisPeriod: options.basisPeriod,
    reason: null,
    reasonDetail: null,
    deltaL100km: signedString(deltaL, 4),
    deltaPct: signedString(deltaPct, 2),
    direction: directionOf(deltaL),
  };
}

function deviationComparison(options: {
  current: DeviationBlockBare;
  state: MonthlyUnitComparabilityState;
  basisPeriod: string;
  basisKind: BasisKind;
  retentionStartMonth: string;
  baseReportExists: boolean;
  base: BaseUnitSnapshot | null;
}) {
  const base = baseStatus(options);
  const zero = { sustainedExits: 0, distanceOutsideM: 0, timeOutsideMinutes: 0 };
  const currentValues = {
    sustainedExits: options.current.sustainedExitsTotal,
    distanceOutsideM: options.current.distanceOutsideMTotal,
    timeOutsideMinutes: options.current.timeOutsideMinutesTotal,
  };
  const basisValues = options.base
    ? {
        sustainedExits: options.base.deviation.sustainedExitsTotal,
        distanceOutsideM: options.base.deviation.distanceOutsideMTotal,
        timeOutsideMinutes: options.base.deviation.timeOutsideMinutesTotal,
      }
    : zero;
  const unavailable = currentUnavailableReason(options.state);
  let status = base.status;
  let reason = base.reason;
  let reasonDetail = base.reasonDetail;
  if (
    status === 'no_comparable' &&
    reason === 'sin_referencia' &&
    options.base &&
    options.base.deviation.complete &&
    options.base.deviation.comparable !== false &&
    options.base.deviation.measuredTrips > 0
  ) {
    status = 'comparable';
    reason = null;
    reasonDetail = null;
  }
  if (status === 'comparable' && unavailable !== null) {
    status = 'no_comparable';
    reason = unavailable.reason;
    reasonDetail = unavailable.detail;
  }
  if (
    status === 'comparable' &&
    (!options.current.complete ||
      !options.current.comparable ||
      options.current.measuredTrips === 0)
  ) {
    status = 'no_comparable';
    reason = 'metrica_incompleta';
    reasonDetail = 'Desvío incompleto en el periodo.';
  }
  if (
    status === 'comparable' &&
    options.base &&
    (!options.base.deviation.complete ||
      options.base.deviation.comparable === false ||
      options.base.deviation.measuredTrips === 0)
  ) {
    status = 'no_comparable';
    reason = 'metrica_incompleta';
    reasonDetail = 'Desvío incompleto en el periodo base.';
  }
  const comparable = status === 'comparable';
  return {
    status,
    basisPeriod: options.basisPeriod,
    reason,
    reasonDetail,
    current: currentValues,
    basis: basisValues,
    delta: comparable
      ? {
          sustainedExits: currentValues.sustainedExits - basisValues.sustainedExits,
          distanceOutsideM: currentValues.distanceOutsideM - basisValues.distanceOutsideM,
          timeOutsideMinutes:
            currentValues.timeOutsideMinutes - basisValues.timeOutsideMinutes,
        }
      : zero,
  };
}

function timeComparison(options: {
  current: ExpectedTimeBlockBare;
  state: MonthlyUnitComparabilityState;
  basisPeriod: string;
  basisKind: BasisKind;
  retentionStartMonth: string;
  baseReportExists: boolean;
  base: BaseUnitSnapshot | null;
}) {
  const base = baseStatus(options);
  const unavailable = currentUnavailableReason(options.state);
  const currentAverage = options.current.measuredTrips > 0 ? options.current.averageDiffMinutes : null;
  const currentTotal = options.current.measuredTrips > 0 ? options.current.totalDiffMinutes : null;
  const basisAverage =
    options.base && options.base.expectedTime.measuredTrips > 0
      ? options.base.expectedTime.averageDiffMinutes
      : null;
  const basisTotal =
    options.base && options.base.expectedTime.measuredTrips > 0
      ? options.base.expectedTime.totalDiffMinutes
      : null;
  let status = base.status;
  let reason = base.reason;
  let reasonDetail = base.reasonDetail;
  if (
    status === 'no_comparable' &&
    reason === 'sin_referencia' &&
    options.base &&
    options.base.expectedTime.complete &&
    options.base.expectedTime.comparable !== false &&
    options.base.expectedTime.measuredTrips > 0
  ) {
    status = 'comparable';
    reason = null;
    reasonDetail = null;
  }
  if (status === 'comparable' && unavailable !== null) {
    status = 'no_comparable';
    reason = unavailable.reason;
    reasonDetail = unavailable.detail;
  }
  if (
    status === 'comparable' &&
    (!options.current.complete ||
      !options.current.comparable ||
      options.current.measuredTrips === 0 ||
      currentAverage === null)
  ) {
    status = 'no_comparable';
    reason = 'metrica_incompleta';
    reasonDetail = 'Tiempo incompleto en el periodo.';
  }
  if (
    status === 'comparable' &&
    options.base &&
    (!options.base.expectedTime.complete ||
      options.base.expectedTime.comparable === false ||
      options.base.expectedTime.measuredTrips === 0)
  ) {
    status = 'no_comparable';
    reason = 'metrica_incompleta';
    reasonDetail = 'Tiempo incompleto en el periodo base.';
  }
  const comparable =
    status === 'comparable' &&
    currentAverage !== null &&
    basisAverage !== null &&
    currentTotal !== null &&
    basisTotal !== null;
  if (status === 'comparable' && !comparable) {
    status = 'no_comparable';
    reason = 'metrica_incompleta';
    reasonDetail = 'Tiempo incompleto en el periodo actual o base.';
  }
  return {
    status,
    basisPeriod: options.basisPeriod,
    reason,
    reasonDetail,
    currentAverageDiffMinutes: currentAverage,
    basisAverageDiffMinutes: basisAverage,
    deltaAverageDiffMinutes:
      status === 'comparable' && currentAverage !== null && basisAverage !== null
        ? currentAverage - basisAverage
        : null,
    currentTotalDiffMinutes: currentTotal,
    basisTotalDiffMinutes: basisTotal,
    deltaTotalDiffMinutes:
      status === 'comparable' && currentTotal !== null && basisTotal !== null
        ? currentTotal - basisTotal
        : null,
  };
}

function arrivalComparison(options: {
  current: ArrivalBlockBare;
  state: MonthlyUnitComparabilityState;
  basisPeriod: string;
  basisKind: BasisKind;
  retentionStartMonth: string;
  baseReportExists: boolean;
  base: BaseUnitSnapshot | null;
}) {
  const base = baseStatus(options);
  const unavailable = currentUnavailableReason(options.state);
  const currentAverage = options.current.averageArrivalDiffMinutes;
  const basisAverage = options.base ? options.base.arrival.averageArrivalDiffMinutes : null;
  const currentMeasuredStops = options.current.measuredStops;
  const basisMeasuredStops = options.base?.arrival.measuredStops ?? 0;
  const currentSinParadas = options.current.reasons.some(
    (reason) => reason.code === 'sin_paradas_de_entrega',
  );
  const baseSinParadas =
    options.base?.arrival.reasons?.some(
      (reason) => reason.code === 'sin_paradas_de_entrega',
    ) ?? false;
  let status = base.status;
  let reason = base.reason;
  let reasonDetail = base.reasonDetail;
  if (
    status === 'no_comparable' &&
    reason === 'sin_referencia' &&
    options.base &&
    options.base.arrival.complete &&
    options.base.arrival.comparable !== false &&
    options.base.arrival.measuredStops > 0
  ) {
    status = 'comparable';
    reason = null;
    reasonDetail = null;
  }
  if (status === 'comparable' && unavailable !== null) {
    status = 'no_comparable';
    reason = unavailable.reason;
    reasonDetail = unavailable.detail;
  }
  if (status === 'comparable' && currentSinParadas && currentMeasuredStops === 0) {
    status = 'no_comparable';
    reason = 'sin_paradas_de_entrega';
    reasonDetail = 'Sin paradas de entrega medidas en el periodo.';
  } else if (
    status === 'comparable' &&
    (!options.current.complete ||
      !options.current.comparable ||
      currentAverage === null ||
      currentMeasuredStops === 0)
  ) {
    status = 'no_comparable';
    reason = 'metrica_incompleta';
    reasonDetail = 'Arribo incompleto en el periodo.';
  }
  if (status === 'comparable' && options.base) {
    if (basisMeasuredStops === 0 && baseSinParadas) {
      status = 'no_comparable';
      reason = 'sin_paradas_de_entrega';
      reasonDetail = 'Sin paradas de entrega medidas en el periodo base.';
    } else if (
      basisMeasuredStops === 0 ||
      !options.base.arrival.complete ||
      options.base.arrival.comparable === false ||
      basisAverage === null
    ) {
      status = 'no_comparable';
      reason = 'metrica_incompleta';
      reasonDetail = 'Arribo incompleto en el periodo base.';
    }
  }
  const comparable = status === 'comparable' && currentAverage !== null && basisAverage !== null;
  if (status === 'comparable' && !comparable) {
    status = 'no_comparable';
    reason = 'metrica_incompleta';
    reasonDetail = 'Arribo incompleto en el periodo actual o base.';
  }
  return {
    status,
    basisPeriod: options.basisPeriod,
    reason,
    reasonDetail,
    currentAverageArrivalDiffMinutes: currentAverage,
    basisAverageArrivalDiffMinutes: basisAverage,
    deltaAverageArrivalDiffMinutes: comparable
      ? currentAverage! - basisAverage!
      : null,
    currentMeasuredStops,
    basisMeasuredStops,
  };
}

export function buildUnitComparisons(options: {
  currentState: MonthlyUnitComparabilityState;
  current: {
    consumption: ConsumptionBlockBare;
    deviation: DeviationBlockBare;
    expectedTime: ExpectedTimeBlockBare;
    arrival: ArrivalBlockBare;
  };
  previousMonth: string;
  sameMonthLastYear: string;
  retentionStartMonth: string;
  previousReportExists: boolean;
  sameMonthLastYearReportExists: boolean;
  previousBase: BaseUnitSnapshot | null;
  sameMonthLastYearBase: BaseUnitSnapshot | null;
}): UnitComparisons {
  const build = (
    basisKind: BasisKind,
    basisPeriod: string,
    baseReportExists: boolean,
    base: BaseUnitSnapshot | null,
  ) => {
    const common = {
      state: options.currentState,
      basisPeriod,
      basisKind,
      retentionStartMonth: options.retentionStartMonth,
      baseReportExists,
      base,
    };
    return {
      consumption: consumptionComparison({ ...common, current: options.current.consumption }),
      deviation: deviationComparison({ ...common, current: options.current.deviation }),
      expectedTime: timeComparison({ ...common, current: options.current.expectedTime }),
      arrival: arrivalComparison({ ...common, current: options.current.arrival }),
    };
  };
  const previous = build(
    'previousMonth',
    options.previousMonth,
    options.previousReportExists,
    options.previousBase,
  );
  const interannual = build(
    'sameMonthLastYear',
    options.sameMonthLastYear,
    options.sameMonthLastYearReportExists,
    options.sameMonthLastYearBase,
  );
  return {
    consumption: {
      previousMonth: previous.consumption,
      sameMonthLastYear: interannual.consumption,
    },
    deviation: {
      previousMonth: previous.deviation,
      sameMonthLastYear: interannual.deviation,
    },
    expectedTime: {
      previousMonth: previous.expectedTime,
      sameMonthLastYear: interannual.expectedTime,
    },
    arrival: {
      previousMonth: previous.arrival,
      sameMonthLastYear: interannual.arrival,
    },
  };
}
