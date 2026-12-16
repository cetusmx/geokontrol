import crypto from 'node:crypto';
import type { Pool } from 'pg';
import {
  AppError,
  ERROR_CODES,
  FUEL_PHOTO_MAX_BYTES,
  dayRangeInTimezone,
  formatFuelDecimalCents,
  type CreateFuelLoadRequest,
  type FuelLoadDetail,
  type FuelLoadListResponse,
  type FuelLoadPhotoMeta,
  type FuelLoadSummary,
  type FuelPhotoMediaType,
  type UpdateFuelLoadRequest,
} from '@geokontrol/core';
import {
  buildLoadSegmentAssignment,
  compareFuelLoadOrder,
  deriveUnitSegments,
  loadCents,
  segmentTotals,
  type LoadSegmentAssignment,
} from '@geokontrol/fuel';
import { withTransaction, type DbClient } from '../db.js';
import { validatePhoto } from './photo.js';
import { recalculateSegments, type FuelOsrmClient } from './reconciliation.js';

export interface FuelAuthActor {
  id: string;
  fullName: string;
}

interface LoadDbRow {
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

interface SegmentRow {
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

interface PhotoMetaRow {
  fuel_load_id: string;
  media_type: FuelPhotoMediaType;
  byte_size: number;
  sha256: Buffer | string;
  uploaded_by: string;
  uploaded_by_name: string;
  uploaded_at: Date | string;
}

interface PhotoRecordRow {
  fuel_load_id: string;
  media_type: FuelPhotoMediaType;
  byte_size: number;
  sha256: Buffer | string;
  uploaded_by: string;
  uploaded_at: Date | string;
}

interface RevisionRow {
  id: string;
  revision: number;
  action: 'captura' | 'correccion' | 'foto_adjuntada' | 'foto_retirada';
  actor_id: string;
  actor_name: string;
  recorded_at: Date | string;
  changed_fields: string[];
  snapshot: Record<string, unknown> | string;
}

interface SnapshotPhoto {
  mediaType: FuelPhotoMediaType;
  byteSize: number;
  sha256Hex: string;
}

interface SnapshotLoad {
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

function iso(value: Date | string): string {
  return new Date(value).toISOString();
}

function isoOrNull(value: Date | string | null): string | null {
  return value === null ? null : iso(value);
}

function sha256Of(value: Buffer | string): string {
  return Buffer.isBuffer(value) ? value.toString('hex') : String(value);
}

function decimal2(value: string): string {
  const trimmed = String(value).trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) return trimmed;
  const whole = BigInt(match[1]!);
  const fraction = BigInt((match[2] ?? '').padEnd(2, '0').slice(0, 2));
  return formatFuelDecimalCents(whole * 100n + fraction);
}

function loadNotFound(): never {
  throw new AppError(404, ERROR_CODES.FUEL_LOAD_NOT_FOUND, 'La carga de combustible no existe.');
}

function unitNotFound(): never {
  throw new AppError(404, ERROR_CODES.FUEL_UNIT_NOT_FOUND, 'La unidad no existe.');
}

function photoNotFound(): never {
  throw new AppError(404, ERROR_CODES.FUEL_PHOTO_NOT_FOUND, 'La carga no tiene fotografía.');
}

function retroactiveError(): AppError {
  const message = 'La fecha de la carga no puede ser anterior a su captura.';
  return new AppError(400, ERROR_CODES.FUEL_LOAD_RETROACTIVE, message, {
    occurredAt: [message],
  });
}

function segmentFrozenError(): AppError {
  return new AppError(
    409,
    ERROR_CODES.FUEL_SEGMENT_FROZEN,
    'No se guardó la corrección: el tramo al que afecta esta carga ya quedó firme. Los litros, el costo, la marca de tanque y la hora no se pueden cambiar; la nota y la foto sí.',
  );
}

function snapshotOf(load: LoadDbRow, photo: SnapshotPhoto | null): SnapshotLoad {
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

function snapshotPhoto(photo: PhotoRecordRow | PhotoMetaRow | null): SnapshotPhoto | null {
  if (!photo) return null;
  return {
    mediaType: photo.media_type,
    byteSize: photo.byte_size,
    sha256Hex: sha256Of(photo.sha256),
  };
}

function parseSnapshot(snapshot: Record<string, unknown> | string): Record<string, unknown> {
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

function mapSummaryRow(row: LoadDbRow, assignment: LoadSegmentAssignment | undefined): FuelLoadSummary {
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

async function loadPhotoMetaByLoad(
  client: DbClient,
  loadId: string,
): Promise<FuelLoadPhotoMeta | null> {
  const res = await client.query<PhotoMetaRow>(
    `SELECT p.fuel_load_id,
            p.media_type,
            p.byte_size,
            p.sha256,
            p.uploaded_by,
            u.full_name AS uploaded_by_name,
            p.uploaded_at
       FROM fuel_load_photos p
       JOIN users u ON u.id = p.uploaded_by
      WHERE p.fuel_load_id = $1`,
    [loadId],
  );
  const row = res.rows[0];
  if (!row) return null;
  return {
    fuelLoadId: row.fuel_load_id,
    mediaType: row.media_type,
    byteSize: row.byte_size,
    sha256Hex: sha256Of(row.sha256),
    uploadedById: row.uploaded_by,
    uploadedByName: row.uploaded_by_name,
    uploadedAt: iso(row.uploaded_at),
  };
}

async function loadPhotoRecord(
  client: DbClient,
  loadId: string,
): Promise<PhotoRecordRow | null> {
  const res = await client.query<PhotoRecordRow>(
    `SELECT fuel_load_id, media_type, byte_size, sha256, uploaded_by, uploaded_at
       FROM fuel_load_photos
      WHERE fuel_load_id = $1`,
    [loadId],
  );
  return res.rows[0] ?? null;
}

async function loadAssignmentsForUnits(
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

export async function loadFuelLoadDetail(
  client: DbClient,
  loadId: string,
): Promise<FuelLoadDetail> {
  const loadRes = await client.query<LoadDbRow>(
    `SELECT fl.id,
            fl.unit_id,
            u.code AS unit_code,
            u.plate AS unit_plate,
            fl.occurred_at,
            fl.captured_at,
            fl.captured_by,
            cb.full_name AS captured_by_name,
            fl.liters,
            fl.cost_mxn,
            fl.is_full,
            fl.note,
            fl.corrected_by,
            fl.corrected_at,
            fl.version,
            EXISTS (SELECT 1 FROM fuel_load_photos p WHERE p.fuel_load_id = fl.id) AS has_photo
       FROM fuel_loads fl
       JOIN units u ON u.id = fl.unit_id
       JOIN users cb ON cb.id = fl.captured_by
      WHERE fl.id = $1`,
    [loadId],
  );
  const row = loadRes.rows[0];
  if (!row) loadNotFound();

  const assignments = await loadAssignmentsForUnits(client, [row.unit_id]);
  const assignment = assignments.get(row.id) ?? {
    segmentId: null,
    outsideSegment: !row.is_full,
  };

  const [photo, revisionsRes, segmentRes] = await Promise.all([
    loadPhotoMetaByLoad(client, row.id),
    client.query<RevisionRow>(
      `SELECT r.id,
              r.revision,
              r.action,
              r.actor_id,
              u.full_name AS actor_name,
              r.recorded_at,
              r.changed_fields,
              r.snapshot
         FROM fuel_load_revisions r
         JOIN users u ON u.id = r.actor_id
        WHERE r.fuel_load_id = $1
        ORDER BY r.revision ASC`,
      [row.id],
    ),
    assignment.segmentId
      ? client.query<{
          id: string;
          status: 'abierto' | 'cerrado';
          opened_at: Date | string;
          closed_at: Date | string | null;
        }>(
          `SELECT id, status, opened_at, closed_at
             FROM fuel_segments
            WHERE id = $1`,
          [assignment.segmentId],
        )
      : Promise.resolve({ rows: [] as Array<{ id: string; status: 'abierto' | 'cerrado'; opened_at: Date | string; closed_at: Date | string | null }> }),
  ]);

  const segmentRow = segmentRes.rows[0];
  const segment = segmentRow
    ? {
        id: segmentRow.id,
        status: segmentRow.status,
        openedAt: iso(segmentRow.opened_at),
        closedAt: isoOrNull(segmentRow.closed_at),
      }
    : null;

  return {
    load: mapSummaryRow(row, assignment),
    revisions: revisionsRes.rows.map((revision) => ({
      id: revision.id,
      revision: revision.revision,
      action: revision.action,
      actorId: revision.actor_id,
      actorName: revision.actor_name,
      recordedAt: iso(revision.recorded_at),
      changedFields: Array.isArray(revision.changed_fields) ? revision.changed_fields : [],
      snapshot: parseSnapshot(revision.snapshot),
    })),
    photo,
    segment,
  };
}

export interface ListFuelLoadsOptions {
  unitId?: string;
  isFull?: boolean;
  from?: string;
  to?: string;
  limit: number;
  cursor?: string;
  appTimezone: string;
}

export async function listFuelLoads(
  pool: Pool,
  options: ListFuelLoadsOptions,
): Promise<FuelLoadListResponse> {
  const filters: string[] = [];
  const params: unknown[] = [];
  const push = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };

  if (options.unitId) {
    filters.push(`fl.unit_id = ${push(options.unitId)}`);
  }
  if (options.isFull !== undefined) {
    filters.push(`fl.is_full = ${push(options.isFull)}`);
  }
  if (options.from) {
    const range = dayRangeInTimezone(options.appTimezone, options.from);
    filters.push(`fl.occurred_at >= ${push(range.from)}::timestamptz`);
  }
  if (options.to) {
    const range = dayRangeInTimezone(options.appTimezone, options.to);
    filters.push(`fl.occurred_at < ${push(range.to)}::timestamptz`);
  }
  const filterSql = filters.length > 0 ? `WHERE ${filters.join(' AND ')}` : '';
  const filterParams = [...params];

  let cursorSql = '';
  if (options.cursor) {
    const cursorRes = await pool.query<{
      id: string;
      unit_id: string;
      occurred_at: Date | string;
      captured_at: Date | string;
      is_full: boolean;
    }>(
      `SELECT id, unit_id, occurred_at, captured_at, is_full
         FROM fuel_loads
        WHERE id = $1`,
      [options.cursor],
    );
    const cursorRow = cursorRes.rows[0];
    if (!cursorRow) {
      const message = 'El cursor no corresponde a una carga válida.';
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, { cursor: [message] });
    }
    let cursorValid = true;
    if (options.unitId && cursorRow.unit_id !== options.unitId.toLowerCase()) cursorValid = false;
    if (options.isFull !== undefined && cursorRow.is_full !== options.isFull) cursorValid = false;
    if (options.from) {
      const range = dayRangeInTimezone(options.appTimezone, options.from);
      if (new Date(cursorRow.occurred_at).getTime() < new Date(range.from).getTime()) {
        cursorValid = false;
      }
    }
    if (options.to) {
      const range = dayRangeInTimezone(options.appTimezone, options.to);
      if (new Date(cursorRow.occurred_at).getTime() >= new Date(range.to).getTime()) {
        cursorValid = false;
      }
    }
    if (!cursorValid) {
      const message = 'El cursor no corresponde al filtro de la consulta.';
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, { cursor: [message] });
    }
    const occurredParam = push(cursorRow.occurred_at);
    const capturedParam = push(cursorRow.captured_at);
    const idParam = push(cursorRow.id);
    cursorSql = `AND (
      fl.occurred_at, fl.captured_at, fl.id
    ) < (${occurredParam}::timestamptz, ${capturedParam}::timestamptz, ${idParam}::uuid)`;
  }

  const totalRes = await pool.query<{ total: number | string }>(
    `SELECT count(*)::int AS total FROM fuel_loads fl ${filterSql}`,
    filterParams,
  );
  const total = Number(totalRes.rows[0]?.total ?? 0);

  const limitParam = push(options.limit + 1);
  const pageRes = await pool.query<LoadDbRow>(
    `SELECT fl.id,
            fl.unit_id,
            u.code AS unit_code,
            u.plate AS unit_plate,
            fl.occurred_at,
            fl.captured_at,
            fl.captured_by,
            cb.full_name AS captured_by_name,
            fl.liters,
            fl.cost_mxn,
            fl.is_full,
            fl.note,
            fl.corrected_by,
            fl.corrected_at,
            fl.version,
            EXISTS (SELECT 1 FROM fuel_load_photos p WHERE p.fuel_load_id = fl.id) AS has_photo
       FROM fuel_loads fl
       JOIN units u ON u.id = fl.unit_id
       JOIN users cb ON cb.id = fl.captured_by
       ${filterSql}
       ${cursorSql}
      ORDER BY fl.occurred_at DESC, fl.captured_at DESC, fl.id DESC
      LIMIT ${limitParam}`,
    params,
  );

  const hasMore = pageRes.rows.length > options.limit;
  const pageRows = hasMore ? pageRes.rows.slice(0, options.limit) : pageRes.rows;
  const assignments = await loadAssignmentsForUnits(
    pool,
    pageRows.map((row) => row.unit_id),
  );
  const items = pageRows.map((row) => mapSummaryRow(row, assignments.get(row.id)));
  const nextCursor =
    hasMore && pageRows.length > 0 ? pageRows[pageRows.length - 1]!.id : null;
  return { items, counts: { total }, nextCursor };
}

export async function createFuelLoad(
  pool: Pool,
  input: {
    actor: FuelAuthActor;
    request: CreateFuelLoadRequest;
    osrm: FuelOsrmClient;
  },
): Promise<FuelLoadDetail> {
  const { actor, request } = input;
  const capturedAt = new Date();
  const occurredAt = request.occurredAt ? new Date(request.occurredAt) : capturedAt;
  if (occurredAt.getTime() < capturedAt.getTime()) throw retroactiveError();
  const note = request.note ?? null;

  const result = await withTransaction(pool, async (client) => {
    const unitRes = await client.query<{ id: string }>(
      `SELECT id FROM units WHERE id = $1 AND is_active = true FOR UPDATE`,
      [request.unitId],
    );
    if (!unitRes.rows[0]) unitNotFound();

    const inserted = await client.query<LoadDbRow>(
      `INSERT INTO fuel_loads (
         unit_id, occurred_at, captured_at, captured_by,
         liters, cost_mxn, is_full, note, version
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1)
       RETURNING id, unit_id, occurred_at, captured_at, captured_by,
                 liters, cost_mxn, is_full, note, corrected_by, corrected_at, version`,
      [
        request.unitId,
        occurredAt,
        capturedAt,
        actor.id,
        request.liters,
        request.costMxn,
        request.isFull,
        note,
      ],
    );
    const row = inserted.rows[0]!;
    const after = snapshotOf(row, null);
    await client.query(
      `INSERT INTO fuel_load_revisions (
         fuel_load_id, revision, action, actor_id, recorded_at, changed_fields, snapshot
       )
       VALUES ($1, 1, 'captura', $2, $3, $4, $5::jsonb)`,
      [
        row.id,
        actor.id,
        capturedAt,
        ['unitId', 'occurredAt', 'liters', 'costMxn', 'isFull', 'note'],
        JSON.stringify({ ...after, previous: null }),
      ],
    );

    const affectedSegmentIds = await rebuildUnitSegments(client, request.unitId);
    return { id: row.id, affected: affectedSegmentIds };
  });

  // El recálculo consulta OSRM fuera de la transacción que escribe el tramo
  // (`AD-50`); la captura ya quedó confirmada y el detalle devuelve su estado.
  await recalculateSegments(pool, result.affected, input.osrm, {
    failureReason: 'carga',
  });
  return loadFuelLoadDetail(pool, result.id);
}

async function loadAllUnitLoads(
  client: DbClient,
  unitId: string,
): Promise<
  Array<{
    id: string;
    occurredAt: Date;
    capturedAt: Date;
    litersCents: bigint;
    costCents: bigint;
    isFull: boolean;
  }>
> {
  const res = await client.query<{
    id: string;
    occurred_at: Date | string;
    captured_at: Date | string;
    liters: string;
    cost_mxn: string;
    is_full: boolean;
  }>(
    `SELECT id, occurred_at, captured_at, liters, cost_mxn, is_full
       FROM fuel_loads
      WHERE unit_id = $1
      ORDER BY occurred_at, captured_at, id`,
    [unitId],
  );
  return res.rows.map((row) => {
    const cents = loadCents(row.liters, row.cost_mxn);
    return {
      id: row.id,
      occurredAt: new Date(row.occurred_at),
      capturedAt: new Date(row.captured_at),
      litersCents: cents.litersCents,
      costCents: cents.costCents,
      isFull: row.is_full,
    };
  });
}

async function loadUnitSegments(client: DbClient, unitId: string): Promise<SegmentRow[]> {
  const res = await client.query<SegmentRow>(
    `SELECT id, unit_id, opened_by_load_id, closed_by_load_id, opened_at, closed_at,
            status, liters, cost_mxn, frozen_at, calculated_at
       FROM fuel_segments
      WHERE unit_id = $1
      ORDER BY opened_at, id`,
    [unitId],
  );
  return res.rows;
}

/**
 * Reconstruye la cola no congelada de tramos de la unidad desde la secuencia
 * de cargas. Los tramos con `frozen_at` no se tocan; los no congelados con las
 * mismas fronteras conservan su id y solo actualizan totales/fechas.
 */
export async function rebuildUnitSegments(
  client: DbClient,
  unitId: string,
): Promise<string[]> {
  const [loads, segments] = await Promise.all([
    loadAllUnitLoads(client, unitId),
    loadUnitSegments(client, unitId),
  ]);
  const desired = deriveUnitSegments(loads);
  for (const segment of desired) {
    if (
      segment.closedAt !== null &&
      segment.closedAt.getTime() <= segment.openedAt.getTime()
    ) {
      const message =
        'La hora de la carga llena debe ser posterior a la carga llena que abrió el tramo.';
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, {
        occurredAt: [message],
      });
    }
  }
  const frozen = segments.filter((segment) => segment.frozen_at !== null);
  const keyOf = (opened: string, closed: string | null): string => `${opened}|${closed ?? ''}`;
  const frozenKeys = new Set(
    frozen.map((segment) => keyOf(segment.opened_by_load_id, segment.closed_by_load_id)),
  );
  const desiredNonFrozen = desired.filter(
    (segment) => !frozenKeys.has(keyOf(segment.openedByLoadId, segment.closedByLoadId)),
  );
  const existingNonFrozen = segments.filter((segment) => segment.frozen_at === null);
  const desiredKeys = new Set(
    desiredNonFrozen.map((segment) => keyOf(segment.openedByLoadId, segment.closedByLoadId)),
  );
  const existingByKey = new Map(
    existingNonFrozen.map((segment) => [
      keyOf(segment.opened_by_load_id, segment.closed_by_load_id),
      segment,
    ]),
  );
  const affected = new Set<string>();

  for (const segment of existingNonFrozen) {
    if (!desiredKeys.has(keyOf(segment.opened_by_load_id, segment.closed_by_load_id))) {
      await client.query(`DELETE FROM fuel_segments WHERE id = $1 AND frozen_at IS NULL`, [
        segment.id,
      ]);
    }
  }

  for (const segment of desiredNonFrozen) {
    const totals = segmentTotals(segment);
    const existing = existingByKey.get(keyOf(segment.openedByLoadId, segment.closedByLoadId));
    if (existing) {
      const changed =
        existing.status !== segment.status ||
        existing.liters !== totals.liters ||
        existing.cost_mxn !== totals.costMxn ||
        new Date(existing.opened_at).getTime() !== segment.openedAt.getTime() ||
        (existing.closed_at === null) !== (segment.closedAt === null) ||
        (existing.closed_at !== null &&
          segment.closedAt !== null &&
          new Date(existing.closed_at).getTime() !== segment.closedAt.getTime());
      await client.query(
        `UPDATE fuel_segments
            SET opened_at = $2,
                closed_at = $3,
                status = $4,
                liters = $5,
                cost_mxn = $6,
                updated_at = now()
          WHERE id = $1 AND frozen_at IS NULL`,
        [
          existing.id,
          segment.openedAt,
          segment.closedAt,
          segment.status,
          totals.liters,
          totals.costMxn,
        ],
      );
      if (changed && segment.status === 'cerrado') affected.add(existing.id);
    } else {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO fuel_segments (
           unit_id, opened_by_load_id, closed_by_load_id, opened_at, closed_at,
           status, liters, cost_mxn
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id`,
        [
          unitId,
          segment.openedByLoadId,
          segment.closedByLoadId,
          segment.openedAt,
          segment.closedAt,
          segment.status,
          totals.liters,
          totals.costMxn,
        ],
      );
      if (segment.status === 'cerrado') affected.add(inserted.rows[0]!.id);
    }
  }
  for (const segment of existingNonFrozen) {
    if (
      desiredKeys.has(keyOf(segment.opened_by_load_id, segment.closed_by_load_id)) &&
      segment.status === 'cerrado' &&
      segment.calculated_at === null
    ) {
      affected.add(segment.id);
    }
  }
  return [...affected];
}

async function correctionAffectsFrozen(
  client: DbClient,
  unitId: string,
  loadId: string,
  nextOccurredAt: Date | null,
): Promise<boolean> {
  const segments = await loadUnitSegments(client, unitId);
  const frozen = segments.filter((segment) => segment.frozen_at !== null);
  if (frozen.length === 0) return false;

  const allLoads = await client.query<{
    id: string;
    occurred_at: Date | string;
    captured_at: Date | string;
    is_full: boolean;
  }>(
    `SELECT id, occurred_at, captured_at, is_full
       FROM fuel_loads
      WHERE unit_id = $1
      ORDER BY occurred_at, captured_at, id`,
    [unitId],
  );
  const assignments = buildLoadSegmentAssignment(
    allLoads.rows.map((row) => ({ id: row.id, isFull: row.is_full })),
    segments.map((segment) => ({
      id: segment.id,
      opened_by_load_id: segment.opened_by_load_id,
      closed_by_load_id: segment.closed_by_load_id,
    })),
  );
  const frozenIds = new Set(frozen.map((segment) => segment.id));
  if (
    frozen.some(
      (segment) =>
        segment.opened_by_load_id === loadId || segment.closed_by_load_id === loadId,
    )
  ) {
    return true;
  }
  const currentAssignment = assignments.get(loadId);
  if (currentAssignment?.segmentId && frozenIds.has(currentAssignment.segmentId)) {
    return true;
  }

  if (nextOccurredAt !== null) {
    const nextMs = nextOccurredAt.getTime();
    for (const segment of frozen) {
      const openedMs = new Date(segment.opened_at).getTime();
      const closedMs =
        segment.closed_at === null ? Number.POSITIVE_INFINITY : new Date(segment.closed_at).getTime();
      if (nextMs >= openedMs && nextMs <= closedMs) return true;
    }
  }
  return false;
}

export async function updateFuelLoad(
  pool: Pool,
  input: {
    loadId: string;
    actor: FuelAuthActor;
    request: UpdateFuelLoadRequest;
    osrm: FuelOsrmClient;
  },
): Promise<FuelLoadDetail> {
  const { loadId, actor, request } = input;
  let affectedSegments: string[] = [];
  const bodyKeys = Object.keys(request);
  if (bodyKeys.length === 0) {
    throw new AppError(
      400,
      ERROR_CODES.EMPTY_PATCH_PAYLOAD,
      'Envía al menos un campo para corregir.',
    );
  }

  await withTransaction(pool, async (client) => {
    const initialRes = await client.query<LoadDbRow>(
      `SELECT id, unit_id, occurred_at, captured_at, captured_by, liters, cost_mxn,
              is_full, note, corrected_by, corrected_at, version
         FROM fuel_loads
        WHERE id = $1`,
      [loadId],
    );
    const initial = initialRes.rows[0];
    if (!initial) loadNotFound();

    await client.query(`SELECT id FROM units WHERE id = $1 FOR UPDATE`, [initial.unit_id]);
    const lockedRes = await client.query<LoadDbRow>(
      `SELECT id, unit_id, occurred_at, captured_at, captured_by, liters, cost_mxn,
              is_full, note, corrected_by, corrected_at, version
         FROM fuel_loads
        WHERE id = $1
        FOR UPDATE`,
      [loadId],
    );
    const current = lockedRes.rows[0]!;

    const currentOccurred = new Date(current.occurred_at);
    const currentLiters = decimal2(current.liters);
    const currentCost = decimal2(current.cost_mxn);

    const nextOccurred =
      request.occurredAt !== undefined ? new Date(request.occurredAt) : currentOccurred;
    const nextLiters = request.liters !== undefined ? request.liters : currentLiters;
    const nextCost = request.costMxn !== undefined ? request.costMxn : currentCost;
    const nextIsFull = request.isFull !== undefined ? request.isFull : current.is_full;
    const nextNote = request.note !== undefined ? request.note : current.note;

    if (nextOccurred.getTime() < new Date(current.captured_at).getTime()) {
      throw retroactiveError();
    }

    const changedFields: string[] = [];
    if (nextOccurred.getTime() !== currentOccurred.getTime()) changedFields.push('occurredAt');
    if (nextLiters !== currentLiters) changedFields.push('liters');
    if (nextCost !== currentCost) changedFields.push('costMxn');
    if (nextIsFull !== current.is_full) changedFields.push('isFull');
    if (nextNote !== current.note) changedFields.push('note');

    if (changedFields.length === 0) return;

    const metricsChanged = changedFields.some((field) => field !== 'note');
    if (metricsChanged) {
      const affectsFrozen = await correctionAffectsFrozen(
        client,
        current.unit_id,
        loadId,
        changedFields.includes('occurredAt') ? nextOccurred : null,
      );
      if (affectsFrozen) throw segmentFrozenError();
    }

    const correctedAt = new Date();
    const previousPhoto = await loadPhotoRecord(client, loadId);
    const beforeSnapshot = snapshotOf(current, snapshotPhoto(previousPhoto));

    const updatedRes = await client.query<LoadDbRow>(
      `UPDATE fuel_loads
          SET occurred_at = $2,
              liters = $3,
              cost_mxn = $4,
              is_full = $5,
              note = $6,
              corrected_by = $7,
              corrected_at = $8,
              version = version + 1
        WHERE id = $1
        RETURNING id, unit_id, occurred_at, captured_at, captured_by,
                  liters, cost_mxn, is_full, note, corrected_by, corrected_at, version`,
      [
        loadId,
        nextOccurred,
        nextLiters,
        nextCost,
        nextIsFull,
        nextNote,
        actor.id,
        correctedAt,
      ],
    );
    const updated = updatedRes.rows[0]!;
    const afterSnapshot = snapshotOf(updated, snapshotPhoto(previousPhoto));

    await client.query(
      `INSERT INTO fuel_load_revisions (
         fuel_load_id, revision, action, actor_id, recorded_at, changed_fields, snapshot
       )
       VALUES ($1, $2, 'correccion', $3, $4, $5, $6::jsonb)`,
      [
        loadId,
        updated.version,
        actor.id,
        correctedAt,
        changedFields,
        JSON.stringify({ ...afterSnapshot, previous: beforeSnapshot }),
      ],
    );

    if (metricsChanged) {
      affectedSegments = await rebuildUnitSegments(client, current.unit_id);
    }
  });

  if (affectedSegments.length > 0) {
    await recalculateSegments(pool, affectedSegments, input.osrm, {
      failureReason: 'correccion',
    });
  }
  return loadFuelLoadDetail(pool, loadId);
}

export async function storeFuelPhoto(
  pool: Pool,
  input: {
    loadId: string;
    actor: FuelAuthActor;
    mediaType: FuelPhotoMediaType;
    content: Buffer;
  },
): Promise<FuelLoadPhotoMeta> {
  const { loadId, actor, mediaType, content } = input;
  const uploadedAt = new Date();
  const digest = crypto.createHash('sha256').update(content).digest();

  return withTransaction(pool, async (client) => {
    const loadRes = await client.query<LoadDbRow>(
      `SELECT id, unit_id, occurred_at, captured_at, captured_by, liters, cost_mxn,
              is_full, note, corrected_by, corrected_at, version
         FROM fuel_loads
        WHERE id = $1
        FOR UPDATE`,
      [loadId],
    );
    const current = loadRes.rows[0];
    if (!current) loadNotFound();
    validatePhoto(mediaType, content, FUEL_PHOTO_MAX_BYTES);

    const previousPhoto = await loadPhotoRecord(client, loadId);
    const beforeSnapshot = snapshotOf(current, snapshotPhoto(previousPhoto));

    await client.query(
      `INSERT INTO fuel_load_photos (
         fuel_load_id, media_type, byte_size, sha256, content, uploaded_by, uploaded_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (fuel_load_id) DO UPDATE SET
         media_type = EXCLUDED.media_type,
         byte_size = EXCLUDED.byte_size,
         sha256 = EXCLUDED.sha256,
         content = EXCLUDED.content,
         uploaded_by = EXCLUDED.uploaded_by,
         uploaded_at = EXCLUDED.uploaded_at`,
      [loadId, mediaType, content.length, digest, content, actor.id, uploadedAt],
    );

    const updatedRes = await client.query<LoadDbRow>(
      `UPDATE fuel_loads
          SET version = version + 1
        WHERE id = $1
        RETURNING id, unit_id, occurred_at, captured_at, captured_by,
                  liters, cost_mxn, is_full, note, corrected_by, corrected_at, version`,
      [loadId],
    );
    const updated = updatedRes.rows[0]!;
    const afterPhoto: SnapshotPhoto = {
      mediaType,
      byteSize: content.length,
      sha256Hex: digest.toString('hex'),
    };
    const afterSnapshot = snapshotOf(updated, afterPhoto);

    await client.query(
      `INSERT INTO fuel_load_revisions (
         fuel_load_id, revision, action, actor_id, recorded_at, changed_fields, snapshot
       )
       VALUES ($1, $2, 'foto_adjuntada', $3, $4, $5, $6::jsonb)`,
      [
        loadId,
        updated.version,
        actor.id,
        uploadedAt,
        ['photo'],
        JSON.stringify({ ...afterSnapshot, previous: beforeSnapshot }),
      ],
    );

    return {
      fuelLoadId: loadId,
      mediaType,
      byteSize: content.length,
      sha256Hex: digest.toString('hex'),
      uploadedById: actor.id,
      uploadedByName: actor.fullName,
      uploadedAt: uploadedAt.toISOString(),
    };
  });
}

export async function removeFuelPhoto(
  pool: Pool,
  input: { loadId: string; actor: FuelAuthActor },
): Promise<void> {
  const { loadId, actor } = input;
  const removedAt = new Date();
  await withTransaction(pool, async (client) => {
    const loadRes = await client.query<LoadDbRow>(
      `SELECT id, unit_id, occurred_at, captured_at, captured_by, liters, cost_mxn,
              is_full, note, corrected_by, corrected_at, version
         FROM fuel_loads
        WHERE id = $1
        FOR UPDATE`,
      [loadId],
    );
    const current = loadRes.rows[0];
    if (!current) loadNotFound();

    const photoRes = await client.query<PhotoRecordRow>(
      `SELECT fuel_load_id, media_type, byte_size, sha256, uploaded_by, uploaded_at
         FROM fuel_load_photos
        WHERE fuel_load_id = $1
        FOR UPDATE`,
      [loadId],
    );
    const photo = photoRes.rows[0];
    if (!photo) photoNotFound();
    const beforeSnapshot = snapshotOf(current, snapshotPhoto(photo));

    await client.query(`DELETE FROM fuel_load_photos WHERE fuel_load_id = $1`, [loadId]);

    const updatedRes = await client.query<LoadDbRow>(
      `UPDATE fuel_loads
          SET version = version + 1
        WHERE id = $1
        RETURNING id, unit_id, occurred_at, captured_at, captured_by,
                  liters, cost_mxn, is_full, note, corrected_by, corrected_at, version`,
      [loadId],
    );
    const updated = updatedRes.rows[0]!;
    const afterSnapshot = snapshotOf(updated, null);

    await client.query(
      `INSERT INTO fuel_load_revisions (
         fuel_load_id, revision, action, actor_id, recorded_at, changed_fields, snapshot
       )
       VALUES ($1, $2, 'foto_retirada', $3, $4, $5, $6::jsonb)`,
      [
        loadId,
        updated.version,
        actor.id,
        removedAt,
        ['photo'],
        JSON.stringify({ ...afterSnapshot, previous: beforeSnapshot }),
      ],
    );
  });
}

export async function loadFuelPhotoBinary(
  pool: Pool,
  loadId: string,
): Promise<{ mediaType: FuelPhotoMediaType; content: Buffer; byteSize: number }> {
  const res = await pool.query<{
    load_exists: string | null;
    media_type: FuelPhotoMediaType | null;
    content: Buffer | null;
    byte_size: number | null;
  }>(
    `SELECT fl.id AS load_exists,
            p.media_type,
            p.content,
            p.byte_size
       FROM fuel_loads fl
       LEFT JOIN fuel_load_photos p ON p.fuel_load_id = fl.id
      WHERE fl.id = $1`,
    [loadId],
  );
  const row = res.rows[0];
  if (!row) loadNotFound();
  if (!row.media_type || !row.content || row.byte_size === null) photoNotFound();
  return {
    mediaType: row.media_type,
    content: row.content,
    byteSize: row.byte_size,
  };
}
