import {
  AppError,
  ERROR_CODES,
  formatFuelDecimalCents,
  type FuelLoadSummary,
  type FuelPhotoMediaType,
} from '@geokontrol/core';
import {
  buildLoadSegmentAssignment,
  compareFuelLoadOrder,
  type LoadSegmentAssignment,
} from '@geokontrol/fuel';
import type { DbClient } from '../db.js';
import { iso, isoOrNull } from './shared.js';

export interface FuelAuthActor {
  id: string;
  fullName: string;
}

export interface LoadDbRow {
  id: string;
  unit_id: string;
  unit_code?: string;
  unit_plate?: string | null;
  occurred_at: Date | string;
  captured_at: Date | string;
  captured_by: string;
  captured_by_name?: string;
  liters: string;
  cost_mxn: string;
  is_full: boolean;
  note: string | null;
  corrected_by: string | null;
  corrected_at: Date | string | null;
  version: number;
  has_photo?: boolean;
}

export interface SegmentRow {
  id: string;
  unit_id: string;
  opened_by_load_id: string;
  closed_by_load_id: string | null;
  opened_at: Date | string;
  closed_at: Date | string | null;
  status: 'abierto' | 'cerrado';
  liters: string;
  cost_mxn: string;
  frozen_at: Date | string | null;
  calculated_at?: Date | string | null;
}

export interface PhotoMetaRow {
  fuel_load_id: string;
  media_type: FuelPhotoMediaType;
  byte_size: number;
  sha256: Buffer | string;
  uploaded_by: string;
  uploaded_by_name: string;
  uploaded_at: Date | string;
}

export interface PhotoRecordRow {
  fuel_load_id: string;
  media_type: FuelPhotoMediaType;
  byte_size: number;
  sha256: Buffer | string;
  uploaded_by: string;
  uploaded_at: Date | string;
}

export interface RevisionRow {
  id: string;
  revision: number;
  action: 'captura' | 'correccion' | 'foto_adjuntada' | 'foto_retirada';
  actor_id: string;
  actor_name: string;
  recorded_at: Date | string;
  changed_fields: string[];
  snapshot: Record<string, unknown> | string;
}

export interface SnapshotPhoto {
  mediaType: FuelPhotoMediaType;
  byteSize: number;
  sha256Hex: string;
}

export interface SnapshotLoad {
  unitId: string;
  occurredAt: string;
  capturedAt: string;
  capturedBy: string;
  liters: string;
  costMxn: string;
  isFull: boolean;
  note: string | null;
  correctedById: string | null;
  correctedAt: string | null;
  version: number;
  photo: SnapshotPhoto | null;
}

export function sha256Of(value: Buffer | string): string {
  return Buffer.isBuffer(value) ? value.toString('hex') : String(value);
}

export function decimal2(value: string): string {
  const trimmed = String(value).trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) return trimmed;
  const whole = BigInt(match[1]!);
  const fraction = BigInt((match[2] ?? '').padEnd(2, '0').slice(0, 2));
  return formatFuelDecimalCents(whole * 100n + fraction);
}

export function loadNotFound(): never {
  throw new AppError(404, ERROR_CODES.FUEL_LOAD_NOT_FOUND, 'La carga de combustible no existe.');
}

export function unitNotFound(): never {
  throw new AppError(404, ERROR_CODES.FUEL_UNIT_NOT_FOUND, 'La unidad no existe.');
}

export function photoNotFound(): never {
  throw new AppError(404, ERROR_CODES.FUEL_PHOTO_NOT_FOUND, 'La carga no tiene fotografía.');
}

export function retroactiveError(): AppError {
  const message = 'La fecha de la carga no puede ser anterior a su captura.';
  return new AppError(400, ERROR_CODES.FUEL_LOAD_RETROACTIVE, message, {
    occurredAt: [message],
  });
}

export function segmentFrozenError(): AppError {
  return new AppError(
    409,
    ERROR_CODES.FUEL_SEGMENT_FROZEN,
    'No se guardó la corrección: el tramo al que afecta esta carga ya quedó firme. Los litros, el costo, la marca de tanque y la hora no se pueden cambiar; la nota y la foto sí.',
  );
}

export function snapshotOf(load: LoadDbRow, photo: SnapshotPhoto | null): SnapshotLoad {
  return {
    unitId: load.unit_id,
    occurredAt: iso(load.occurred_at),
    capturedAt: iso(load.captured_at),
    capturedBy: load.captured_by,
    liters: decimal2(load.liters),
    costMxn: decimal2(load.cost_mxn),
    isFull: load.is_full,
    note: load.note,
    correctedById: load.corrected_by ?? null,
    correctedAt: isoOrNull(load.corrected_at ?? null),
    version: load.version,
    photo,
  };
}

export function snapshotPhoto(
  photo: PhotoRecordRow | PhotoMetaRow | null,
): SnapshotPhoto | null {
  if (!photo) return null;
  return {
    mediaType: photo.media_type,
    byteSize: photo.byte_size,
    sha256Hex: sha256Of(photo.sha256),
  };
}

export function parseSnapshot(snapshot: Record<string, unknown> | string): Record<string, unknown> {
  if (typeof snapshot !== 'string') return snapshot;
  try {
    const parsed = JSON.parse(snapshot) as unknown;
    return parsed !== null && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function mapSummaryRow(
  row: LoadDbRow,
  assignment: LoadSegmentAssignment | undefined,
): FuelLoadSummary {
  return {
    id: row.id,
    unitId: row.unit_id,
    unitCode: row.unit_code ?? '',
    unitPlate: row.unit_plate ?? null,
    occurredAt: iso(row.occurred_at),
    capturedAt: iso(row.captured_at),
    capturedById: row.captured_by,
    capturedByName: row.captured_by_name ?? '',
    liters: decimal2(row.liters),
    costMxn: decimal2(row.cost_mxn),
    isFull: row.is_full,
    note: row.note,
    hasPhoto: row.has_photo === true,
    correctedAt: isoOrNull(row.corrected_at ?? null),
    correctedById: row.corrected_by ?? null,
    version: row.version,
    segmentId: assignment?.segmentId ?? null,
    outsideSegment:
      assignment?.outsideSegment ??
      (row.is_full === false && assignment === undefined),
  };
}

export async function loadAssignmentsForUnits(
  client: DbClient,
  unitIds: string[],
): Promise<Map<string, LoadSegmentAssignment>> {
  const result = new Map<string, LoadSegmentAssignment>();
  if (unitIds.length === 0) return result;
  const uniqueUnits = [...new Set(unitIds)];
  const [loadsRes, segmentsRes] = await Promise.all([
    client.query<{
      id: string;
      unit_id: string;
      occurred_at: Date | string;
      captured_at: Date | string;
      is_full: boolean;
    }>(
      `SELECT id, unit_id, occurred_at, captured_at, is_full
         FROM fuel_loads
        WHERE unit_id = ANY($1::uuid[])
        ORDER BY unit_id, occurred_at, captured_at, id`,
      [uniqueUnits],
    ),
    client.query<SegmentRow>(
      `SELECT id, unit_id, opened_by_load_id, closed_by_load_id, opened_at, closed_at,
              status, liters, cost_mxn, frozen_at
         FROM fuel_segments
        WHERE unit_id = ANY($1::uuid[])
        ORDER BY unit_id, opened_at, id`,
      [uniqueUnits],
    ),
  ]);

  const loadsByUnit = new Map<
    string,
    Array<{ id: string; occurredAt: Date; capturedAt: Date; isFull: boolean }>
  >();
  for (const row of loadsRes.rows) {
    const list = loadsByUnit.get(row.unit_id) ?? [];
    list.push({
      id: row.id,
      occurredAt: new Date(row.occurred_at),
      capturedAt: new Date(row.captured_at),
      isFull: row.is_full,
    });
    loadsByUnit.set(row.unit_id, list);
  }
  const segmentsByUnit = new Map<string, SegmentRow[]>();
  for (const row of segmentsRes.rows) {
    const list = segmentsByUnit.get(row.unit_id) ?? [];
    list.push(row);
    segmentsByUnit.set(row.unit_id, list);
  }

  for (const [unitId, unitLoads] of loadsByUnit) {
    const ordered = [...unitLoads].sort(compareFuelLoadOrder);
    const unitSegments = (segmentsByUnit.get(unitId) ?? []).map((segment) => ({
      id: segment.id,
      opened_by_load_id: segment.opened_by_load_id,
      closed_by_load_id: segment.closed_by_load_id,
    }));
    const assignments = buildLoadSegmentAssignment(
      ordered.map((load) => ({
        id: load.id,
        isFull: load.isFull,
        // `buildLoadSegmentAssignment` solo mira id e isFull.
      })),
      unitSegments,
    );
    for (const [loadId, assignment] of assignments) {
      result.set(loadId, assignment);
    }
  }
  return result;
}
