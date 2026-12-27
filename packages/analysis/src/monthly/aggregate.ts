import {
  roundSignedMinutes,
  type FuelSegmentCompleteness,
  type FuelSegmentReason,
  type FuelSegmentStatus,
  type FuelTripPortionValue,
  type MonthlyArrivalBlock,
  type MonthlyArrivalFigures,
  type MonthlyConsumptionBlock,
  type MonthlyCoverage,
  type MonthlyDeviationBlock,
  type MonthlyDeviationFigures,
  type MonthlyExpectedTimeBlock,
  type MonthlyExpectedTimeFigures,
  type MonthlyFleetContext,
  type MonthlyReason,
  type MonthlyReasonCode,
  type MonthlyTripMetrics,
  type MonthlyUnitComparabilityState,
} from '@geokontrol/core';
import { computeAccumulatedConsumption, l100kmToKmPerL } from '@geokontrol/fuel';

export interface FuelPieceForMonthly {
  tripId: string;
  segmentId: string;
  unitId: string;
  portion: FuelTripPortionValue;
  distanceM: number;
  shareRatio: string;
  litersAttributed: string;
  costMxnAttributed: string;
  attributionKind: 'reparto_del_tramo';
  calculatedAt: Date | string;
  segmentStatus: FuelSegmentStatus;
  openedAt: Date | string;
  closedAt: Date | string | null;
  segmentFrozenAt: Date | string | null;
  completeness: FuelSegmentCompleteness;
  incompleteReasons: FuelSegmentReason[];
  segmentLiters: string;
  segmentCostMxn: string;
  segmentCalculatedAt: Date | string | null;
  referenceL100km: string | null;
  comparisonEvaluatedAt: Date | string | null;
}

export interface AggregateTripInput {
  tripId: string;
  unitId: string;
  isLoadOnly: boolean;
  comparable: boolean;
  metrics: MonthlyTripMetrics;
}

export interface UnitAggregateIdentity {
  id: string;
  code: string;
  plate: string | null;
  isActive: boolean;
  fuelReferenceL100km: string | null;
}

export interface UnitReferenceSnapshot {
  referenceL100km: string | null;
  referenceKmPerL: string | null;
  hasReference: boolean;
  source: 'fuel_segment_comparisons' | 'units_snapshot' | 'ninguna';
  segmentId: string | null;
  evaluatedAt: string | null;
}

export interface UnitSampleSnapshot {
  minComparableTrips: number;
  minComparableKm: string;
  comparableTrips: number;
  totalTrips: number;
  periodDistanceKm: string;
  meetsThreshold: boolean;
  status: 'suficiente' | 'insuficiente' | 'sin_datos';
}

export type ConsumptionBlockBare = Omit<MonthlyConsumptionBlock, 'comparisons'>;
export type DeviationBlockBare = Omit<MonthlyDeviationBlock, 'comparisons'>;
export type ExpectedTimeBlockBare = Omit<MonthlyExpectedTimeBlock, 'comparisons'>;
export type ArrivalBlockBare = Omit<MonthlyArrivalBlock, 'comparisons'>;

export interface IncompleteSegmentInput {
  unitId: string;
  unitCode: string;
  piece: FuelPieceForMonthly;
}

export interface IncompleteSegmentRow {
  unitId: string;
  unitCode: string;
  segmentId: string;
  segmentStatus: FuelSegmentStatus;
  openedAt: string;
  closedAt: string | null;
  liters: string | null;
  costMxn: string | null;
  attributionKind: 'reparto_del_tramo';
  completeness: FuelSegmentCompleteness;
  incompleteReasons: FuelSegmentReason[];
  reasonCodes: MonthlyReasonCode[];
  frozenAt: string | null;
  calculatedAt: string | null;
}

export interface UnitAggregateResult {
  unit: UnitAggregateIdentity;
  sample: UnitSampleSnapshot;
  comparabilityState: MonthlyUnitComparabilityState;
  comparable: boolean;
  reference: UnitReferenceSnapshot;
  consumption: ConsumptionBlockBare;
  deviation: DeviationBlockBare;
  expectedTime: ExpectedTimeBlockBare;
  arrival: ArrivalBlockBare;
  rawData: Record<string, unknown>;
  incompleteSegments: IncompleteSegmentRow[];
}

function isoOrNull(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function roundSignedValue(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return 0;
  const scale = 10 ** decimals;
  // El epsilon neutraliza el error binario en fronteras como 1.005 * 100.
  const rounded = Math.floor(Math.abs(value) * scale + 0.5 + 1e-9) / scale;
  return rounded === 0 ? 0 : (value < 0 ? -1 : 1) * rounded;
}

export function formatSignedDecimal(value: number, decimals: number): string {
  const rounded = roundSignedValue(value, decimals);
  const fixed = Math.abs(rounded).toFixed(decimals);
  if (Number(fixed) === 0) return (0).toFixed(decimals);
  return `${rounded > 0 ? '+' : '-'}${fixed}`;
}

export function formatPlainDecimal(value: number, decimals: number): string {
  const rounded = roundSignedValue(value, decimals);
  return (rounded === 0 ? 0 : rounded).toFixed(decimals);
}

export function normalizeDecimal2(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  return numeric.toFixed(2);
}

function isCompleteUsablePiece(piece: FuelPieceForMonthly): boolean {
  return piece.segmentStatus === 'cerrado' && piece.completeness === 'completo';
}

export function selectCompletePieces(
  pieces: readonly FuelPieceForMonthly[],
  comparableTripIds: ReadonlySet<string>,
): FuelPieceForMonthly[] {
  return pieces.filter(
    (piece) => comparableTripIds.has(piece.tripId) && isCompleteUsablePiece(piece),
  );
}

function formatKmFromMeters(distanceM: number): string {
  const cents = Math.floor((Math.max(0, distanceM) + 5) / 10);
  const whole = Math.floor(cents / 100);
  const fraction = String(cents % 100).padStart(2, '0');
  return `${whole}.${fraction}`;
}

export function resolveReference(
  pieces: readonly FuelPieceForMonthly[],
  unit: UnitAggregateIdentity,
): UnitReferenceSnapshot {
  let chosen: FuelPieceForMonthly | null = null;
  let chosenTime = -Infinity;
  for (const piece of pieces) {
    if (piece.referenceL100km === null || piece.comparisonEvaluatedAt === null) continue;
    const time = new Date(piece.comparisonEvaluatedAt).getTime();
    if (!Number.isFinite(time)) continue;
    if (
      chosen === null ||
      time > chosenTime ||
      (time === chosenTime && piece.segmentId > chosen.segmentId)
    ) {
      chosen = piece;
      chosenTime = time;
    }
  }
  if (chosen !== null) {
    const referenceL100km = normalizeDecimal2(chosen.referenceL100km);
    return {
      referenceL100km,
      referenceKmPerL: l100kmToKmPerL(referenceL100km),
      hasReference: referenceL100km !== null,
      source: referenceL100km !== null ? 'fuel_segment_comparisons' : 'ninguna',
      segmentId: referenceL100km !== null ? chosen.segmentId : null,
      evaluatedAt:
        referenceL100km !== null ? isoOrNull(chosen.comparisonEvaluatedAt) : null,
    };
  }
  const snapshot = normalizeDecimal2(unit.fuelReferenceL100km);
  if (snapshot !== null) {
    return {
      referenceL100km: snapshot,
      referenceKmPerL: l100kmToKmPerL(snapshot),
      hasReference: true,
      source: 'units_snapshot',
      segmentId: null,
      evaluatedAt: null,
    };
  }
  return {
    referenceL100km: null,
    referenceKmPerL: null,
    hasReference: false,
    source: 'ninguna',
    segmentId: null,
    evaluatedAt: null,
  };
}

const INCOMPLETE_REASON_MAP: Record<string, MonthlyReasonCode> = {
  sin_km: 'sin_km',
  sin_consumo: 'sin_consumo',
  sin_referencia: 'referencia_no_disponible',
  hueco_sin_estimar: 'tramo_incompleto',
  viaje_incompleto: 'tramo_incompleto',
  viaje_sin_veredicto: 'tramo_incompleto',
  viaje_excluido: 'tramo_incompleto',
  sin_viajes: 'sin_atribucion',
};

export function buildIncompleteSegments(
  pieces: readonly FuelPieceForMonthly[],
  unitCodeById: ReadonlyMap<string, string>,
): IncompleteSegmentRow[] {
  const bySegment = new Map<string, FuelPieceForMonthly>();
  for (const piece of pieces) {
    if (isCompleteUsablePiece(piece)) continue;
    if (!bySegment.has(piece.segmentId)) bySegment.set(piece.segmentId, piece);
  }
  const result: IncompleteSegmentRow[] = [];
  for (const piece of bySegment.values()) {
    const reasonCodes: MonthlyReasonCode[] = [];
    const add = (code: MonthlyReasonCode) => {
      if (!reasonCodes.includes(code)) reasonCodes.push(code);
    };
    if (piece.segmentStatus === 'abierto') add('tramo_abierto');
    if (piece.completeness === 'sin_calcular') add('atribucion_en_calculo');
    if (piece.completeness === 'incompleto') add('tramo_incompleto');
    for (const reason of piece.incompleteReasons) {
      const mapped = INCOMPLETE_REASON_MAP[reason.code];
      if (mapped) add(mapped);
    }
    if (reasonCodes.length === 0) add('tramo_incompleto');
    result.push({
      unitId: piece.unitId,
      unitCode: unitCodeById.get(piece.unitId) ?? '',
      segmentId: piece.segmentId,
      segmentStatus: piece.segmentStatus,
      openedAt: new Date(piece.openedAt).toISOString(),
      closedAt: isoOrNull(piece.closedAt),
      liters: normalizeDecimal2(piece.segmentLiters),
      costMxn: normalizeDecimal2(piece.segmentCostMxn),
      attributionKind: 'reparto_del_tramo',
      completeness: piece.completeness,
      incompleteReasons: piece.incompleteReasons,
      reasonCodes,
      frozenAt: isoOrNull(piece.segmentFrozenAt),
      calculatedAt: isoOrNull(piece.segmentCalculatedAt),
    });
  }
  return result.sort((a, b) => a.segmentId.localeCompare(b.segmentId));
}

function stateReason(state: MonthlyUnitComparabilityState): MonthlyReason | null {
  if (state === 'comparable' || state === 'sin_referencia') return null;
  return {
    code: state,
    detail:
      state === 'muestra_insuficiente'
        ? 'No alcanza la muestra mínima configurada.'
        : 'La Unidad no tiene viajes comparables en el periodo.',
  };
}

function metricBlocksComparable(state: MonthlyUnitComparabilityState): boolean {
  return state === 'comparable' || state === 'sin_referencia';
}

function withStateReason(
  reasons: MonthlyReason[],
  state: MonthlyUnitComparabilityState,
): MonthlyReason[] {
  const reason = stateReason(state);
  if (reason && !reasons.some((entry) => entry.code === reason.code)) {
    reasons.push(reason);
  }
  return reasons;
}

function hasCompleteDeviation(trip: AggregateTripInput): boolean {
  const corridor = trip.metrics.corridor;
  return (
    trip.comparable &&
    corridor.complete === true &&
    typeof corridor.sustainedExits === 'number' &&
    typeof corridor.distanceOutsideM === 'number' &&
    typeof corridor.timeOutsideSeconds === 'number'
  );
}

function hasCompleteExpectedTime(trip: AggregateTripInput): boolean {
  const expectedTime = trip.metrics.expectedTime;
  return (
    trip.comparable &&
    expectedTime.complete === true &&
    typeof expectedTime.totalDiffSeconds === 'number'
  );
}

function aggregateDeviationBlock(
  trips: readonly AggregateTripInput[],
  state: MonthlyUnitComparabilityState,
): DeviationBlockBare {
  const comparableTrips = trips.filter((trip) => trip.comparable);
  const measured = comparableTrips.filter(hasCompleteDeviation);
  const incompleteTrips = comparableTrips.length - measured.length;
  let sustainedExitsTotal = 0;
  let distanceOutsideMTotal = 0;
  let timeOutsideSecondsTotal = 0;
  for (const trip of measured) {
    sustainedExitsTotal += trip.metrics.corridor.sustainedExits ?? 0;
    distanceOutsideMTotal += trip.metrics.corridor.distanceOutsideM ?? 0;
    timeOutsideSecondsTotal += trip.metrics.corridor.timeOutsideSeconds ?? 0;
  }
  const measuredTrips = measured.length;
  const timeOutsideMinutesTotal = roundSignedMinutes(timeOutsideSecondsTotal) ?? 0;
  const reasons: MonthlyReason[] = [];
  const complete = measuredTrips > 0 && incompleteTrips === 0;
  if (measuredTrips === 0) {
    reasons.push(
      comparableTrips.length > 0
        ? {
            code: 'desvio_incompleto',
            detail: 'Los viajes comparables tienen el corredor incompleto; no se agrega desvío.',
          }
        : {
            code:
              state === 'sin_datos_suficientes' ? 'sin_datos_suficientes' : 'desvio_incompleto',
            detail: 'Sin viajes comparables para agregar el desvío.',
          },
    );
  } else if (incompleteTrips > 0) {
    reasons.push({
      code: 'desvio_incompleto',
      detail: 'Se excluyeron viajes comparables con corredor incompleto del agregado.',
    });
  }
  withStateReason(reasons, state);
  const comparable = metricBlocksComparable(state) && complete;
  return {
    sustainedExitsTotal,
    distanceOutsideMTotal,
    timeOutsideSecondsTotal,
    timeOutsideMinutesTotal,
    averageSustainedExits:
      measuredTrips > 0 ? roundSignedValue(sustainedExitsTotal / measuredTrips, 2) : 0,
    averageDistanceOutsideM:
      measuredTrips > 0 ? roundSignedValue(distanceOutsideMTotal / measuredTrips, 1) : 0,
    averageTimeOutsideMinutes:
      measuredTrips > 0
        ? roundSignedValue(timeOutsideMinutesTotal / measuredTrips, 0)
        : 0,
    measuredTrips,
    complete,
    comparable,
    reasons,
  };
}

function aggregateExpectedTimeBlock(
  trips: readonly AggregateTripInput[],
  state: MonthlyUnitComparabilityState,
): ExpectedTimeBlockBare {
  const comparableTrips = trips.filter((trip) => trip.comparable);
  const measured = comparableTrips.filter(hasCompleteExpectedTime);
  const incompleteTrips = comparableTrips.length - measured.length;
  let totalDiffSeconds = 0;
  for (const trip of measured) {
    totalDiffSeconds += trip.metrics.expectedTime.totalDiffSeconds ?? 0;
  }
  const measuredTrips = measured.length;
  const totalDiffMinutes = roundSignedMinutes(totalDiffSeconds) ?? 0;
  const averageDiffMinutes =
    measuredTrips > 0 ? roundSignedMinutes(totalDiffSeconds / measuredTrips) ?? 0 : 0;
  const reasons: MonthlyReason[] = [];
  const complete = measuredTrips > 0 && incompleteTrips === 0;
  if (measuredTrips === 0) {
    reasons.push(
      comparableTrips.length > 0
        ? {
            code: 'tiempo_incompleto',
            detail: 'Los viajes comparables tienen tiempo incompleto; no se agrega la diferencia esperada.',
          }
        : {
            code:
              state === 'sin_datos_suficientes' ? 'sin_datos_suficientes' : 'tiempo_incompleto',
            detail: 'Sin viajes comparables para agregar la diferencia esperada.',
          },
    );
  } else if (incompleteTrips > 0) {
    reasons.push({
      code: 'tiempo_incompleto',
      detail: 'Se excluyeron viajes comparables con tiempo incompleto del agregado.',
    });
  }
  withStateReason(reasons, state);
  return {
    totalDiffSeconds,
    totalDiffMinutes,
    averageDiffMinutes,
    measuredTrips,
    complete,
    comparable: metricBlocksComparable(state) && complete,
    reasons,
  };
}

function aggregateArrivalBlock(
  trips: readonly AggregateTripInput[],
  state: MonthlyUnitComparabilityState,
): ArrivalBlockBare {
  const measured = trips.filter((trip) => trip.comparable);
  let measuredStops = 0;
  let measuredOrders = 0;
  let totalStops = 0;
  let excludedStops = 0;
  let arrivalDiffSecondsTotal = 0;
  let loadOnlyTrips = 0;
  let incompleteArrivalTrips = 0;
  for (const trip of measured) {
    const arrival = trip.metrics.arrival;
    const stops = Number(arrival.totalStops ?? 0);
    const measuredCount = Number(arrival.measuredStops ?? 0);
    totalStops += stops;
    measuredStops += measuredCount;
    measuredOrders += Number(arrival.measuredOrders ?? 0);
    excludedStops += Math.max(0, stops - measuredCount);
    arrivalDiffSecondsTotal += arrival.arrivalDiffSecondsTotal ?? 0;
    if (trip.isLoadOnly) loadOnlyTrips += 1;
    if (
      arrival.complete === false ||
      (arrival.complete !== true && !(trip.isLoadOnly && stops === 0))
    ) {
      incompleteArrivalTrips += 1;
    }
  }
  const reasons: MonthlyReason[] = [];
  const measuredTrips = measured.length;
  if (measuredTrips === 0) {
    reasons.push({
      code: state === 'sin_datos_suficientes' ? 'sin_datos_suficientes' : 'arribo_incompleto',
      detail: 'Sin viajes comparables para agregar el arribo.',
    });
  } else if (excludedStops > 0 || incompleteArrivalTrips > 0) {
    reasons.push({
      code: 'arribo_incompleto',
      detail: 'Hay paradas sin arribo o sin ETA fuera del agregado.',
    });
  } else if (measuredStops === 0) {
    reasons.push({
      code: 'sin_paradas_de_entrega',
      detail: 'Los viajes comparables no tienen paradas de entrega medidas.',
    });
  }
  const complete =
    measuredTrips > 0 &&
    excludedStops === 0 &&
    incompleteArrivalTrips === 0 &&
    measuredStops > 0;
  withStateReason(reasons, state);
  const arrivalDiffMinutesTotal =
    measuredStops > 0 ? roundSignedMinutes(arrivalDiffSecondsTotal) ?? 0 : 0;
  const averageArrivalDiffMinutes =
    measuredStops > 0
      ? roundSignedMinutes(arrivalDiffSecondsTotal / measuredStops)
      : null;
  const comparable = metricBlocksComparable(state) && complete && measuredStops > 0;
  return {
    measuredStops,
    measuredOrders,
    totalStops,
    excludedStops,
    arrivalDiffSecondsTotal,
    arrivalDiffMinutesTotal,
    averageArrivalDiffMinutes,
    loadOnlyTrips,
    complete,
    comparable,
    reasons,
  };
}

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

export function aggregateFleetContext(options: {
  trips: readonly AggregateTripInput[];
  pieces: readonly FuelPieceForMonthly[];
  incompleteSegmentCount: number;
}): {
  fleetContext: MonthlyFleetContext;
  fleetMetrics: Record<string, unknown>;
} {
  const comparableTrips = options.trips.filter((trip) => trip.comparable);
  const comparableIds = new Set(comparableTrips.map((trip) => trip.tripId));
  const completePieces = selectCompletePieces(options.pieces, comparableIds);
  const accumulated = computeAccumulatedConsumption(
    completePieces.map((piece) => ({
      liters: piece.litersAttributed,
      distanceM: piece.distanceM,
    })),
  );
  const deviationTrips = comparableTrips.filter(hasCompleteDeviation);
  const expectedTimeTrips = comparableTrips.filter(hasCompleteExpectedTime);

  let sustainedExitsTotal = 0;
  let distanceOutsideMTotal = 0;
  let timeOutsideSecondsTotal = 0;
  for (const trip of deviationTrips) {
    sustainedExitsTotal += trip.metrics.corridor.sustainedExits ?? 0;
    distanceOutsideMTotal += trip.metrics.corridor.distanceOutsideM ?? 0;
    timeOutsideSecondsTotal += trip.metrics.corridor.timeOutsideSeconds ?? 0;
  }
  let totalDiffSeconds = 0;
  for (const trip of expectedTimeTrips) {
    totalDiffSeconds += trip.metrics.expectedTime.totalDiffSeconds ?? 0;
  }
  let measuredStops = 0;
  let totalStops = 0;
  let arrivalDiffSecondsTotal = 0;
  for (const trip of comparableTrips) {
    const arrivalTrip = trip.metrics.arrival;
    measuredStops += Number(arrivalTrip.measuredStops ?? 0);
    totalStops += Number(arrivalTrip.totalStops ?? 0);
    arrivalDiffSecondsTotal += arrivalTrip.arrivalDiffSecondsTotal ?? 0;
  }
  const deviation: MonthlyDeviationFigures = {
    sustainedExitsTotal,
    distanceOutsideMTotal,
    timeOutsideSecondsTotal,
    timeOutsideMinutesTotal: roundSignedMinutes(timeOutsideSecondsTotal) ?? 0,
    measuredTrips: deviationTrips.length,
  };
  const expectedTime: MonthlyExpectedTimeFigures = {
    averageDiffMinutes:
      expectedTimeTrips.length > 0
        ? roundSignedMinutes(totalDiffSeconds / expectedTimeTrips.length)
        : null,
    totalDiffMinutes:
      expectedTimeTrips.length > 0 ? roundSignedMinutes(totalDiffSeconds) : null,
    totalDiffSeconds: expectedTimeTrips.length > 0 ? totalDiffSeconds : null,
    measuredTrips: expectedTimeTrips.length,
  };
  const arrival: MonthlyArrivalFigures = {
    averageArrivalDiffMinutes:
      measuredStops > 0 ? roundSignedMinutes(arrivalDiffSecondsTotal / measuredStops) : null,
    measuredStops,
    totalStops,
  };
  const fleetContext: MonthlyFleetContext = {
    contextOnly: true,
    note: 'Promedio de flota (contexto): consumo ponderado por km de los tramos cerrados completos del periodo; no es la vara de comparación ni se usa para calificar a una unidad.',
    consumptionL100km: accumulated.consumptionL100km,
    consumptionKmPerL: accumulated.consumptionKmPerL,
    totalDistanceM: accumulated.totalDistanceM,
    totalLiters: accumulated.totalLiters,
    segmentCount: completePieces.length,
    incompleteSegmentCount: options.incompleteSegmentCount,
    deviation,
    expectedTime,
    arrival,
  };
  const fleetMetrics = {
    consumption: {
      consumptionL100km: accumulated.consumptionL100km,
      consumptionKmPerL: accumulated.consumptionKmPerL,
      totalDistanceM: accumulated.totalDistanceM,
      totalLiters: accumulated.totalLiters,
    },
    deviation,
    expectedTime,
    arrival,
  };
  return { fleetContext, fleetMetrics };
}

export function buildCoverage(options: {
  inPeriodTrips: readonly { comparable: boolean; reasonCode: string | null }[];
  outOfPeriodCount: number;
}): MonthlyCoverage {
  const totalTrips = options.inPeriodTrips.length;
  const comparableTrips = options.inPeriodTrips.filter((trip) => trip.comparable).length;
  const nonComparableTrips = totalTrips - comparableTrips;
  const byReason: Record<string, number> = {};
  for (const trip of options.inPeriodTrips) {
    if (trip.comparable || trip.reasonCode === null) continue;
    byReason[trip.reasonCode] = (byReason[trip.reasonCode] ?? 0) + 1;
  }
  if (options.outOfPeriodCount > 0) {
    byReason.fuera_de_periodo =
      (byReason.fuera_de_periodo ?? 0) + options.outOfPeriodCount;
  }
  const coverageRatio =
    totalTrips === 0
      ? null
      : roundSignedValue(comparableTrips / totalTrips, 4);
  return {
    totalTrips,
    comparableTrips,
    nonComparableTrips,
    coverageRatio,
    byReason,
    outOfPeriodCount: options.outOfPeriodCount,
  };
}
