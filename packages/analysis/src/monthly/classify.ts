import {
  MONTHLY_REASON_CODES,
  roundSignedMinutes,
  type AnalysisFuelBlock,
  type AnalysisReason,
  type AnalysisSummaryPayload,
  type AnalysisCancelledSummaryPayload,
  type MonthlyReason,
  type MonthlyReasonCode,
  type MonthlyTripFuelSnapshot,
  type MonthlyTripLabel,
  type MonthlyTripMetrics,
  type MonthlyTripReasonCode,
  type TripVerdict,
} from '@geokontrol/core';

export interface TripClassifyInput {
  trip: {
    id: string;
    tripNumber: number;
    operationalDate: string;
    status: 'asignado' | 'en_curso' | 'cerrado' | 'cancelado';
    unitId: string;
    cancelledAt: Date | string | null;
    cancelReason: string | null;
    deliveryStopCount: number;
  };
  verdict: {
    verdict: TripVerdict;
    evaluatedAt: Date | string | null;
    frozenAt: Date | string | null;
    excludedByName: string | null;
    exclusionReason: string | null;
  } | null;
  summary: {
    status: 'pendiente' | 'en_calculo' | 'listo' | null;
    calculatedAt: Date | string | null;
    contentFrozenAt: Date | string | null;
    fuelFrozenAt: Date | string | null;
    payload: AnalysisSummaryPayload | AnalysisCancelledSummaryPayload | null;
  };
  outOfPeriod?: boolean;
  month: string;
}

export interface TripClassification {
  comparable: boolean;
  label: MonthlyTripLabel;
  reasonCode: MonthlyTripReasonCode | null;
  reasonDetail: string | null;
  verdict: TripVerdict | null;
  verdictFrozenAt: Date | string | null;
  excludedByName: string | null;
  excludedAt: Date | string | null;
  exclusionReason: string | null;
  cancelledAt: Date | string | null;
  cancelReason: string | null;
  summaryStatus: 'pendiente' | 'en_calculo' | 'listo' | null;
  summaryCalculatedAt: Date | string | null;
  contentFrozenAt: Date | string | null;
  fuelFrozenAt: Date | string | null;
  isLoadOnly: boolean;
  deliveryStopCount: number;
}

function reasonList(content: AnalysisSummaryPayload | null): AnalysisReason[] {
  return content?.reasons ?? [];
}

function findReasonCode(
  reasons: AnalysisReason[],
  codes: readonly string[],
): AnalysisReason | null {
  for (const reason of reasons) {
    if (codes.includes(reason.code)) return reason;
  }
  return null;
}

function incompleteReasonsDetail(content: AnalysisSummaryPayload | null): string {
  const pieces = reasonList(content)
    .map((reason) => reason.detail ?? reason.code)
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0);
  return pieces.length > 0 ? pieces.join('; ') : 'Veredicto incompleto de continuidad';
}

export function classifyMonthlyTrip(input: TripClassifyInput): TripClassification {
  const { trip, verdict, summary } = input;
  const payload = summary.payload;
  const normalPayload =
    payload !== null && !('cancelled' in payload) ? (payload as AnalysisSummaryPayload) : null;
  const excludedAt =
    verdict?.verdict === 'excluido'
      ? (verdict.evaluatedAt ?? verdict.frozenAt)
      : null;
  const base = {
    verdict: verdict?.verdict ?? null,
    verdictFrozenAt: verdict?.frozenAt ?? null,
    excludedByName: verdict?.excludedByName ?? null,
    excludedAt,
    exclusionReason: verdict?.exclusionReason ?? null,
    cancelledAt: trip.cancelledAt,
    cancelReason: trip.cancelReason,
    summaryStatus: summary.status,
    summaryCalculatedAt: summary.calculatedAt,
    contentFrozenAt: summary.contentFrozenAt,
    fuelFrozenAt: summary.fuelFrozenAt,
    isLoadOnly: trip.deliveryStopCount === 0,
    deliveryStopCount: trip.deliveryStopCount,
  };

  if (input.outOfPeriod === true) {
    return {
      ...base,
      comparable: false,
      label: 'fuera_de_periodo',
      reasonCode: 'fuera_de_periodo',
      reasonDetail: `Fecha operativa ${trip.operationalDate} fuera de ${input.month}; queda fuera de totales y promedios y se cuenta aparte.`,
    };
  }

  if (trip.status === 'cancelado') {
    return {
      ...base,
      comparable: false,
      label: 'cancelado',
      reasonCode: 'cancelado',
      reasonDetail:
        trip.cancelReason ?? 'Cancelado antes de salir; sin métricas de comparación.',
    };
  }

  if (trip.status === 'asignado' || trip.status === 'en_curso') {
    return {
      ...base,
      comparable: false,
      label: 'viaje_abierto',
      reasonCode: 'viaje_abierto',
      reasonDetail: 'Viaje abierto: no comparable hasta su cierre.',
    };
  }

  if (verdict === null) {
    return {
      ...base,
      comparable: false,
      label: 'sin_veredicto',
      reasonCode: 'sin_veredicto',
      reasonDetail: 'Sin veredicto (pendiente de evaluación).',
    };
  }

  if (verdict.verdict === 'excluido') {
    return {
      ...base,
      comparable: false,
      label: 'excluido',
      reasonCode: 'excluido',
      reasonDetail: verdict.exclusionReason ?? 'Viaje excluido de la comparación.',
    };
  }

  if (verdict.verdict === 'incompleto') {
    return {
      ...base,
      comparable: false,
      label: 'incompleto',
      reasonCode: 'incompleto',
      reasonDetail: incompleteReasonsDetail(normalPayload),
    };
  }

  if (summary.status !== 'listo') {
    if (summary.status === 'en_calculo') {
      return {
        ...base,
        comparable: false,
        label: 'resumen_en_calculo',
        reasonCode: 'resumen_en_calculo',
        reasonDetail: 'Resumen en cálculo: se está actualizando.',
      };
    }
    return {
      ...base,
      comparable: false,
      label: 'resumen_pendiente',
      reasonCode: 'resumen_pendiente',
      reasonDetail:
        'Resumen pendiente: este viaje no tiene resumen materializado; no se calcula al abrir la vista.',
    };
  }

  if (normalPayload === null) {
    return {
      ...base,
      comparable: false,
      label: 'resumen_pendiente',
      reasonCode: 'resumen_pendiente',
      reasonDetail:
        'Resumen pendiente: el contenido materializado no es legible; no se calcula al abrir la vista.',
    };
  }

  if (summary.contentFrozenAt === null) {
    return {
      ...base,
      comparable: false,
      label: 'sin_congelar',
      reasonCode: 'sin_congelar',
      reasonDetail:
        'Viaje sin congelar al vencer la ventana de reconciliación; no comparable.',
    };
  }

  if (normalPayload.time.complete !== true) {
    const timeReasons = reasonList(normalPayload);
    const routeMissing = findReasonCode(timeReasons, ['sin_ruta_planeada']);
    if (routeMissing) {
      return {
        ...base,
        comparable: false,
        label: 'sin_ruta',
        reasonCode: 'sin_ruta_planeada',
        reasonDetail: routeMissing.detail ?? 'Sin ruta planeada vigente.',
      };
    }
    const timeCodes = ['sin_started_at', 'sin_closed_at', 'sin_regreso_planeado', 'closed_at_antes_de_started_at'];
    const timeReason = findReasonCode(timeReasons, timeCodes);
    return {
      ...base,
      comparable: false,
      label: 'evidencia_insuficiente',
      reasonCode: 'tiempo_incompleto',
      reasonDetail: timeReason?.detail ?? 'Tiempo del viaje incompleto.',
    };
  }

  if (normalPayload.corridor.deviation.complete !== true) {
    const reasons = [
      ...normalPayload.corridor.deviation.reasons,
      ...reasonList(normalPayload),
    ];
    const routeMissing = findReasonCode(reasons, ['sin_ruta_planeada']);
    if (routeMissing) {
      return {
        ...base,
        comparable: false,
        label: 'sin_ruta',
        reasonCode: 'sin_ruta_planeada',
        reasonDetail: routeMissing.detail ?? 'Sin ruta planeada vigente.',
      };
    }
    const noValidPoints = findReasonCode(reasons, ['sin_puntos_validos']);
    if (noValidPoints) {
      return {
        ...base,
        comparable: false,
        label: 'evidencia_insuficiente',
        reasonCode: 'sin_puntos_validos',
        reasonDetail: noValidPoints.detail ?? 'Sin puntos válidos de telemetría.',
      };
    }
    const insufficientPoints = findReasonCode(reasons, ['puntos_insuficientes']);
    if (insufficientPoints) {
      return {
        ...base,
        comparable: false,
        label: 'evidencia_insuficiente',
        reasonCode: 'puntos_insuficientes',
        reasonDetail: insufficientPoints.detail ?? 'Sin puntos suficientes para evaluar el corredor.',
      };
    }
    return {
      ...base,
      comparable: false,
      label: 'evidencia_insuficiente',
      reasonCode: 'sin_puntos_validos',
      reasonDetail: 'Evidencia insuficiente para evaluar el corredor.',
    };
  }

  return {
    ...base,
    comparable: true,
    label: 'comparable',
    reasonCode: null,
    reasonDetail: null,
  };
}

const MONTHLY_REASON_CODE_SET = new Set<string>(MONTHLY_REASON_CODES);

function mapReasonCode(code: string): MonthlyReasonCode | null {
  return MONTHLY_REASON_CODE_SET.has(code) ? (code as MonthlyReasonCode) : null;
}

export function mapSummaryReasons(reasons: readonly AnalysisReason[]): MonthlyReason[] {
  const result: MonthlyReason[] = [];
  for (const reason of reasons) {
    const code = mapReasonCode(reason.code);
    if (code && !result.some((entry) => entry.code === code)) {
      result.push({ code, detail: reason.detail });
    }
  }
  return result;
}

export function emptyTripMetrics(): MonthlyTripMetrics {
  return {
    corridor: {
      sustainedExits: null,
      distanceOutsideM: null,
      timeOutsideSeconds: null,
      timeOutsideMinutes: null,
      complete: null,
    },
    expectedTime: {
      totalDiffSeconds: null,
      totalDiffMinutes: null,
      complete: null,
    },
    arrival: {
      measuredStops: 0,
      totalStops: 0,
      measuredOrders: 0,
      totalOrders: 0,
      arrivalDiffSecondsTotal: null,
      arrivalDiffMinutesTotal: null,
      complete: null,
    },
  };
}

export function buildTripMetrics(
  payload: AnalysisSummaryPayload | null,
): MonthlyTripMetrics {
  if (payload === null) return emptyTripMetrics();
  const deviation = payload.corridor.deviation;
  const stops = payload.stops;
  const measured = stops.filter(
    (stop) => stop.hasEta && stop.hasArrival && stop.arrivalDiffSeconds !== null,
  );
  const secondsTotal = measured.reduce(
    (sum, stop) => sum + (stop.arrivalDiffSeconds ?? 0),
    0,
  );
  return {
    corridor: {
      sustainedExits: deviation.sustainedExits,
      distanceOutsideM: deviation.distanceOutsideM,
      timeOutsideSeconds: deviation.timeOutsideSeconds,
      timeOutsideMinutes: deviation.timeOutsideMinutes,
      complete: deviation.complete,
    },
    expectedTime: {
      totalDiffSeconds: payload.time.totalDiffSeconds,
      totalDiffMinutes: payload.time.totalDiffMinutes,
      complete: payload.time.complete,
    },
    arrival: {
      measuredStops: measured.length,
      totalStops: stops.length,
      measuredOrders: measured.reduce((sum, stop) => sum + stop.orders.length, 0),
      totalOrders: stops.reduce((sum, stop) => sum + stop.orders.length, 0),
      arrivalDiffSecondsTotal: measured.length > 0 ? secondsTotal : null,
      arrivalDiffMinutesTotal:
        measured.length > 0 ? roundSignedMinutes(secondsTotal) : null,
      complete: stops.every((stop) => stop.hasEta && stop.hasArrival),
    },
  };
}

function isoOrNull(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function buildTripFuelSnapshot(
  fuelBlock: AnalysisFuelBlock | null,
  referenceBySegment: ReadonlyMap<string, string | null>,
): MonthlyTripFuelSnapshot {
  if (fuelBlock === null) {
    return {
      status: 'sin_atribucion',
      attributionKind: 'reparto_del_tramo',
      complete: false,
      comparable: false,
      items: [],
      totals: null,
      openSegment: null,
      frozenAt: null,
      isFrozen: false,
      reasons: [],
    };
  }
  return {
    status: fuelBlock.status,
    attributionKind: 'reparto_del_tramo',
    complete: fuelBlock.complete,
    comparable: fuelBlock.comparable,
    items: fuelBlock.items.map((item) => ({
      segmentId: item.segmentId,
      segmentStatus: item.segmentStatus,
      openedAt: new Date(item.openedAt).toISOString(),
      closedAt: isoOrNull(item.closedAt),
      segmentFrozenAt: isoOrNull(item.segmentFrozenAt),
      portion: item.portion,
      attributionKind: 'reparto_del_tramo',
      distanceM: item.distanceM,
      shareRatio: item.shareRatio,
      litersAttributed: item.litersAttributed,
      costMxnAttributed: item.costMxnAttributed,
      segmentCompleteness: item.segmentCompleteness,
      segmentIncompleteReasons: item.segmentIncompleteReasons,
      referenceL100km: referenceBySegment.get(item.segmentId) ?? null,
    })),
    totals: fuelBlock.totals
      ? { liters: fuelBlock.totals.liters, costMxn: fuelBlock.totals.costMxn }
      : null,
    openSegment: fuelBlock.openSegment
      ? {
          id: fuelBlock.openSegment.id,
          openedAt: new Date(fuelBlock.openSegment.openedAt).toISOString(),
        }
      : null,
    frozenAt: isoOrNull(fuelBlock.frozenAt),
    isFrozen: fuelBlock.isFrozen,
    reasons: mapSummaryReasons(fuelBlock.reasons),
  };
}
