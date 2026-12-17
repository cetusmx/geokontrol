import type { Pool } from 'pg';
import {
  AppError,
  ERROR_CODES,
  FUEL_SYNC_RECALC_BUDGET_MS,
  type CreateFuelLoadRequest,
  type FuelLoadDetail,
  type UpdateFuelLoadRequest,
} from '@geokontrol/core';
import {
  buildLoadSegmentAssignment,
  deriveUnitSegments,
  loadCents,
  segmentTotals,
} from '@geokontrol/fuel';
import { withTransaction, type DbClient } from '../db.js';
import {
  enqueueDeferredRecalc,
  recalculateSegments,
  type FuelOsrmClient,
} from './reconciliation.js';
import { createFuelBudget } from './reconciliation-budget.js';
import { withFuelReconcileServerLock } from './reconciliation-lock.js';
import { loadFuelLoadDetail } from './load-detail.js';
import { loadPhotoRecord } from './load-photo.js';
import {
  decimal2,
  loadNotFound,
  retroactiveError,
  segmentFrozenError,
  snapshotOf,
  snapshotPhoto,
  unitNotFound,
  type FuelAuthActor,
  type LoadDbRow,
  type SegmentRow,
} from './load-shared.js';

async function attemptSyncRecalculation(
  pool: Pool,
  segmentIds: readonly string[],
  osrm: FuelOsrmClient,
  failureReason: 'carga' | 'correccion',
  osrmTimeoutMs?: number,
  routingVersion?: string,
): Promise<void> {
  if (segmentIds.length === 0) return;
  // El presupuesto síncrono cuenta desde el intento, incluida la espera por
  // la conexión dedicada donde se intenta el lock del servidor (`AD-56`).
  const budget = createFuelBudget(FUEL_SYNC_RECALC_BUDGET_MS);
  try {
    // La captura/corrección es una señal nueva: limpia un eventual dead-letter
    // previo y reinicia `attempts` antes de intentar el recálculo (AD-57).
    await enqueueDeferredRecalc(pool, segmentIds, failureReason);
    await withFuelReconcileServerLock(
      pool,
      () => undefined,
      async () => {
        await recalculateSegments(pool, [...segmentIds], osrm, {
          failureReason,
          budget,
          osrmTimeoutMs,
          routingVersion,
        });
      },
    );
  } catch {
    // La carga/corrección ya quedó confirmada: un fallo de infraestructura del
    // recálculo no cambia el contrato público; se intenta dejar en cola para el
    // worker sin volver a fallar la respuesta ya comprometida.
    await enqueueDeferredRecalc(pool, segmentIds, failureReason).catch(() => undefined);
  }
}

export async function createFuelLoad(
  pool: Pool,
  input: {
    actor: FuelAuthActor;
    request: CreateFuelLoadRequest;
    osrm: FuelOsrmClient;
    osrmTimeoutMs?: number;
    routingVersion?: string;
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
  // Si el lock del servidor está ocupado o vence el presupuesto de 2 s, la
  // solicitud queda en cola sin escribir una comparación parcial (`AD-56`).
  await attemptSyncRecalculation(
    pool,
    result.affected,
    input.osrm,
    'carga',
    input.osrmTimeoutMs,
    input.routingVersion,
  );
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
    osrmTimeoutMs?: number;
    routingVersion?: string;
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
    await attemptSyncRecalculation(
      pool,
      affectedSegments,
      input.osrm,
      'correccion',
      input.osrmTimeoutMs,
      input.routingVersion,
    );
  }
  return loadFuelLoadDetail(pool, loadId);
}
