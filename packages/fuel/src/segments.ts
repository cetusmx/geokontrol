import { formatFuelDecimalCents, parseFuelDecimalCents } from '@geokontrol/core';

export interface SegmentLoadInput {
  id: string;
  occurredAt: Date;
  capturedAt: Date;
  litersCents: bigint;
  costCents: bigint;
  isFull: boolean;
}

export interface DerivedSegment {
  openedByLoadId: string;
  closedByLoadId: string | null;
  openedAt: Date;
  closedAt: Date | null;
  status: 'abierto' | 'cerrado';
  litersCents: bigint;
  costCents: bigint;
}

export function compareFuelLoadOrder(
  a: { occurredAt: Date; capturedAt: Date; id: string },
  b: { occurredAt: Date; capturedAt: Date; id: string },
): number {
  const occurredDiff = a.occurredAt.getTime() - b.occurredAt.getTime();
  if (occurredDiff !== 0) return occurredDiff;
  const capturedDiff = a.capturedAt.getTime() - b.capturedAt.getTime();
  if (capturedDiff !== 0) return capturedDiff;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function loadCents(
  liters: string,
  costMxn: string,
): { litersCents: bigint; costCents: bigint } {
  const litersCents = parseFuelDecimalCents(liters);
  const costCents = parseFuelDecimalCents(costMxn);
  if (litersCents === null || costCents === null) {
    throw new Error('Carga con decimales inválidos en la base.');
  }
  return { litersCents, costCents };
}

/**
 * Deriva la secuencia de tramos de una unidad desde sus cargas:
 * cada carga llena abre un tramo y, si había uno abierto, lo cierra en la
 * misma carga; la llena de apertura no suma y las parciales entre fronteras
 * suman al tramo abierto. Las parciales previas a la primera llena quedan
 * fuera de tramo (`E04-REQ-26`..`E04-REQ-34`, `AD-44`).
 */
export function deriveUnitSegments(loads: SegmentLoadInput[]): DerivedSegment[] {
  const ordered = [...loads].sort(compareFuelLoadOrder);
  const segments: DerivedSegment[] = [];
  let current: DerivedSegment | null = null;

  for (const load of ordered) {
    if (load.isFull) {
      if (current !== null) {
        current.closedByLoadId = load.id;
        current.closedAt = load.occurredAt;
        current.status = 'cerrado';
        current.litersCents += load.litersCents;
        current.costCents += load.costCents;
        segments.push(current);
      }
      current = {
        openedByLoadId: load.id,
        closedByLoadId: null,
        openedAt: load.occurredAt,
        closedAt: null,
        status: 'abierto',
        litersCents: 0n,
        costCents: 0n,
      };
    } else if (current !== null) {
      current.litersCents += load.litersCents;
      current.costCents += load.costCents;
    }
  }

  if (current !== null) segments.push(current);
  return segments;
}

export function segmentTotals(segment: DerivedSegment): { liters: string; costMxn: string } {
  return {
    liters: formatFuelDecimalCents(segment.litersCents),
    costMxn: formatFuelDecimalCents(segment.costCents),
  };
}

export interface LoadSegmentAssignment {
  segmentId: string | null;
  outsideSegment: boolean;
}

/**
 * Mapa carga → tramo para los DTOs. Una llena que cierra un tramo pertenece
 * al tramo que cierra (allí aporta sus litros/costo); la primera llena, que no
 * cierra ninguno, pertenece al tramo que abre. Una parcial pertenece al tramo
 * abierto en su momento, o queda fuera si precede a la primera llena.
 */
export function buildLoadSegmentAssignment(
  loads: Array<{ id: string; isFull: boolean }>,
  segments: Array<{
    id: string;
    opened_by_load_id: string;
    closed_by_load_id: string | null;
  }>,
): Map<string, LoadSegmentAssignment> {
  const openedBy = new Map<string, string>();
  const closedBy = new Map<string, string>();
  for (const segment of segments) {
    openedBy.set(segment.opened_by_load_id, segment.id);
    if (segment.closed_by_load_id !== null) {
      closedBy.set(segment.closed_by_load_id, segment.id);
    }
  }

  const result = new Map<string, LoadSegmentAssignment>();
  let activeSegmentId: string | null = null;

  for (const load of loads) {
    if (load.isFull) {
      const closingSegmentId = closedBy.get(load.id) ?? null;
      const openingSegmentId = openedBy.get(load.id) ?? null;
      const assigned = closingSegmentId ?? openingSegmentId;
      result.set(load.id, {
        segmentId: assigned,
        outsideSegment: false,
      });
      activeSegmentId = openingSegmentId;
    } else if (activeSegmentId !== null) {
      result.set(load.id, { segmentId: activeSegmentId, outsideSegment: false });
    } else {
      result.set(load.id, { segmentId: null, outsideSegment: true });
    }
  }

  return result;
}
