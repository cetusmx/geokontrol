import {
  formatFuelDecimalCents,
  parseFuelDecimalCents,
  type AnalysisFuelBlock,
  type AnalysisFuelItem,
  type AnalysisFuelOpenSegment,
  type AnalysisReason,
  type AnalysisReasonCode,
  type FuelSegmentCompleteness,
  type FuelSegmentReason,
  type FuelTripPortionValue,
  type TripVerdict,
} from '@geokontrol/core';
import { analysisReason, isoOrNull, isoRequired } from './reasons.js';

export interface FuelPieceInput {
  segmentId: string;
  segmentStatus: 'abierto' | 'cerrado';
  openedAt: Date | string;
  closedAt: Date | string | null;
  segmentFrozenAt: Date | string | null;
  portion: FuelTripPortionValue;
  attributionKind: 'reparto_del_tramo';
  distanceObservedM: number;
  distanceEstimatedM: number;
  distanceM: number;
  verdict: TripVerdict | null;
  shareRatio: string;
  litersAttributed: string;
  costMxnAttributed: string;
  calculatedAt: Date | string;
  segmentCompleteness: FuelSegmentCompleteness;
  segmentIncompleteReasons: FuelSegmentReason[];
}

export interface ShapeFuelAttributionInput {
  pieces: FuelPieceInput[];
  /** IDs de tramo con solicitud de recálculo pendiente (`dead_lettered_at IS NULL`). */
  recalcPendingSegmentIds: string[];
  openSegment: { id: string; openedAt: Date | string } | null;
  trip: {
    startedAt: Date | string | null;
    closedAt: Date | string | null;
    plannedDepartureAt: Date | string | null;
    cancelled: boolean;
    now: Date;
  };
  verdictComparable: boolean;
}

const SEGMENT_REASON_CODES: readonly AnalysisReasonCode[] = [
  'sin_viajes',
  'sin_km',
  'viaje_incompleto',
  'viaje_sin_veredicto',
  'viaje_excluido',
  'hueco_sin_estimar',
  'sin_referencia',
  'sin_consumo',
];

function toDate(value: Date | string | null): Date | null {
  if (value === null) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDecimal2(value: string): string {
  const cents = parseFuelDecimalCents(value);
  return cents === null ? value : formatFuelDecimalCents(cents);
}

function formatShareRatio(value: string): string {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return value;
  return parsed.toFixed(8);
}

function sumDecimal2(values: readonly string[]): string {
  let total = 0n;
  for (const value of values) {
    const cents = parseFuelDecimalCents(value);
    if (cents === null) continue;
    total += cents;
  }
  return formatFuelDecimalCents(total);
}

function mapSegmentReasons(reasons: readonly FuelSegmentReason[]): AnalysisReason[] {
  return reasons.map((reason) => {
    const known = (SEGMENT_REASON_CODES as readonly string[]).includes(reason.code);
    const code = known ? (reason.code as AnalysisReasonCode) : 'sin_consumo';
    return analysisReason(code, 'combustible', {
      detail: reason.detail ?? undefined,
    });
  });
}

function mapPiece(piece: FuelPieceInput): AnalysisFuelItem {
  const segmentIncompleteReasons = [...(piece.segmentIncompleteReasons ?? [])];
  return {
    segmentId: piece.segmentId,
    segmentStatus: piece.segmentStatus,
    openedAt: isoRequired(piece.openedAt),
    closedAt: isoOrNull(piece.closedAt),
    segmentFrozenAt: isoOrNull(piece.segmentFrozenAt),
    portion: piece.portion,
    attributionKind: piece.attributionKind ?? 'reparto_del_tramo',
    distanceObservedM: piece.distanceObservedM,
    distanceEstimatedM: piece.distanceEstimatedM,
    distanceM: piece.distanceM,
    verdict: piece.verdict,
    shareRatio: formatShareRatio(piece.shareRatio),
    litersAttributed: formatDecimal2(piece.litersAttributed),
    costMxnAttributed: formatDecimal2(piece.costMxnAttributed),
    calculatedAt: isoRequired(piece.calculatedAt),
    segmentCompleteness: piece.segmentCompleteness,
    segmentIncompleteReasons,
    isComplete: piece.segmentCompleteness === 'completo',
    isFrozen: piece.segmentFrozenAt !== null,
  };
}

function applicableOpenSegment(
  input: ShapeFuelAttributionInput,
): AnalysisFuelOpenSegment | null {
  const open = input.openSegment;
  if (open === null || input.trip.cancelled) return null;
  const openedAt = toDate(open.openedAt);
  if (openedAt === null) return null;
  const tripStart = toDate(input.trip.startedAt ?? input.trip.plannedDepartureAt);
  if (tripStart === null) return null;
  const tripEnd = toDate(input.trip.closedAt) ?? input.trip.now;
  const openEnd = input.trip.now;
  // Mismo criterio de intervalos que E04: [openedAt, now] y [tripStart, tripEnd]
  // solo se solapan si cada extremo estrictamente cruza el del otro.
  if (tripStart.getTime() >= openEnd.getTime()) return null;
  if (tripEnd.getTime() <= openedAt.getTime()) return null;
  return { id: open.id, openedAt: open.openedAt instanceof Date ? open.openedAt.toISOString() : new Date(open.openedAt).toISOString() };
}

/**
 * Copia la atribución guardada por E04 sin recalcularla (`AD-63`, `INV-7`).
 * El bloque completo con estados finos se termina en E08-S2; esta base ya
 * distingue con atribución, en cálculo, tramo abierto y sin atribución.
 */
export function shapeFuelAttribution(
  input: ShapeFuelAttributionInput,
): AnalysisFuelBlock {
  const pieces = input.pieces.filter((piece) => piece.segmentStatus === 'cerrado');
  const pending = new Set(input.recalcPendingSegmentIds);
  const openSegment = applicableOpenSegment(input);
  // Prioridad de estado (`AD-63`): cualquier tramo cerrado aplicable en cálculo
  // gana a `con_atribucion`, aunque ya existan piezas de otros tramos.
  const inCalculation =
    pending.size > 0 ||
    pieces.some((piece) => piece.segmentCompleteness === 'sin_calcular');

  const items = pieces.map(mapPiece);

  if (inCalculation) {
    const reasons: AnalysisReason[] = [
      analysisReason('atribucion_en_calculo', 'combustible'),
      ...items.flatMap((item) => mapSegmentReasons(item.segmentIncompleteReasons)),
    ];
    return {
      status: 'atribucion_en_calculo',
      attributionKind: 'reparto_del_tramo',
      complete: false,
      comparable: false,
      items,
      totals:
        items.length > 0
          ? {
              liters: sumDecimal2(items.map((item) => item.litersAttributed)),
              costMxn: sumDecimal2(items.map((item) => item.costMxnAttributed)),
            }
          : null,
      openSegment,
      frozenAt: null,
      isFrozen: false,
      reasons,
    };
  }

  if (items.length > 0) {
    const complete = items.every((item) => item.isComplete);
    const isFrozen = items.every((item) => item.isFrozen);
    const frozenTimes = items
      .map((item) => item.segmentFrozenAt)
      .filter((value): value is string => value !== null)
      .sort();
    const reasons = items.flatMap((item) => mapSegmentReasons(item.segmentIncompleteReasons));
    return {
      status: 'con_atribucion',
      attributionKind: 'reparto_del_tramo',
      complete,
      comparable: complete && input.verdictComparable,
      items,
      totals: {
        liters: sumDecimal2(items.map((item) => item.litersAttributed)),
        costMxn: sumDecimal2(items.map((item) => item.costMxnAttributed)),
      },
      openSegment: null,
      frozenAt: isFrozen && frozenTimes.length > 0 ? frozenTimes[frozenTimes.length - 1]! : null,
      isFrozen: isFrozen && frozenTimes.length > 0,
      reasons,
    };
  }

  if (openSegment !== null) {
    return {
      status: 'tramo_abierto',
      attributionKind: 'reparto_del_tramo',
      complete: false,
      comparable: false,
      items: [],
      totals: null,
      openSegment,
      frozenAt: null,
      isFrozen: false,
      reasons: [analysisReason('tramo_abierto', 'combustible')],
    };
  }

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
    reasons: [analysisReason('sin_atribucion', 'combustible')],
  };
}
