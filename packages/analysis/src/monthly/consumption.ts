import type { MonthlyReasonCode } from '@geokontrol/core';
import { l100kmToKmPerL } from '@geokontrol/fuel';
import { normalizeDecimal2 } from './decimal.js';
import type { FuelPieceForMonthly, IncompleteSegmentRow, UnitAggregateIdentity, UnitReferenceSnapshot } from './types.js';

function isoOrNull(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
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
