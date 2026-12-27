import {
  AppError,
  DiscardAckInputSchema,
  ERROR_CODES,
  isUuidV7,
  type DeliveredDiscardInstruction,
  type DiscardAckInput,
  type DiscardAckResult,
  type DiscardDeliveryVia,
  type QueueItemKind,
  type QueueItemReport,
  type QueueReportRejection,
  type QueueReportResult,
} from '@geokontrol/core';
import type { PoolClient } from 'pg';
import type { DbClient } from '../db.js';
import type { SyncClock, SyncDeviceContext } from '../deliveries/events.js';

function invalidBatch(fields: Record<string, string[]>): AppError {
  return new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Datos de entrada inválidos.', fields);
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toIsoNullable(value: Date | string | null): string | null {
  return value === null ? null : toIso(value);
}

export function parseDiscardAckSlots(rawAcks: unknown[]): DiscardAckInput[] {
  const parsed: DiscardAckInput[] = [];
  for (let index = 0; index < rawAcks.length; index += 1) {
    const result = DiscardAckInputSchema.safeParse(rawAcks[index]);
    if (!result.success) {
      const fields: Record<string, string[]> = {};
      for (const issue of result.error.issues) {
        const path = issue.path.length > 0 ? issue.path.join('.') : '';
        const key = path ? `discardAcks.${index}.${path}` : `discardAcks.${index}`;
        const list = fields[key] ?? [];
        list.push(issue.message);
        fields[key] = list;
      }
      if (Object.keys(fields).length === 0) {
        fields[`discardAcks.${index}`] = ['Acuse de descarte inválido.'];
      }
      throw invalidBatch(fields);
    }
    parsed.push({
      ...result.data,
      instructionId: result.data.instructionId.toLowerCase(),
      itemId: result.data.itemId ? result.data.itemId.toLowerCase() : null,
      itemKind: result.data.itemKind ?? null,
    });
  }
  return parsed;
}

/* ------------------------------------------------------------------ *
 * Inventario reportado por el teléfono y auditoría de reemplazos
 * ------------------------------------------------------------------ */

interface ReplacementInstructionRow {
  id: string;
  scope: string;
  item_id: string | null;
  item_kind: QueueItemKind | null;
  applied_at: Date | string | null;
}

/**
 * Reemplaza el último inventario reportado por el teléfono y audita los
 * vínculos `replacesItemId` válidos. Un reemplazo inválido se lista en
 * `rejected[]` sin borrar el elemento reportado ni la instrucción.
 */
export async function recordQueueReport(
  client: PoolClient,
  params: {
    deviceId: string;
    items: QueueItemReport[] | undefined;
    now: Date;
  },
): Promise<QueueReportResult> {
  const { deviceId, items, now } = params;
  if (items === undefined) {
    return { accepted: 0, rejected: [] };
  }

  await client.query('DELETE FROM mobile_queue_reported_items WHERE mobile_device_id = $1', [
    deviceId,
  ]);

  const rejected: QueueReportRejection[] = [];
  for (const item of items) {
    const itemId = item.id.toLowerCase();
    const kind = item.kind;
    const replacesItemId = item.replacesItemId ? item.replacesItemId.toLowerCase() : null;
    if (replacesItemId) {
      const invalidMessage = await validateAndAuditReplacement(client, {
        deviceId,
        instructionOriginalId: replacesItemId,
        replacementItemId: itemId,
        replacementKind: kind,
        now,
      });
      if (invalidMessage) {
        rejected.push({
          itemId,
          code: ERROR_CODES.DISCARD_REPLACEMENT_INVALID,
          message: invalidMessage,
        });
      }
    }

    const status = item.status;
    await client.query(
      `INSERT INTO mobile_queue_reported_items (
         mobile_device_id, item_id, kind, status, error_code, error_message,
         trip_id, unit_id, captured_at, reported_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (mobile_device_id, item_id) DO UPDATE SET
         kind = excluded.kind,
         status = excluded.status,
         error_code = excluded.error_code,
         error_message = excluded.error_message,
         trip_id = excluded.trip_id,
         unit_id = excluded.unit_id,
         captured_at = excluded.captured_at,
         reported_at = excluded.reported_at`,
      [
        deviceId,
        itemId,
        kind,
        status,
        status === 'error' ? (item.errorCode ?? null) : null,
        status === 'error' ? (item.errorMessage ?? null) : null,
        item.tripId ? item.tripId.toLowerCase() : null,
        item.unitId ? item.unitId.toLowerCase() : null,
        item.capturedAt ? new Date(item.capturedAt) : null,
        now,
      ],
    );
  }

  return { accepted: items.length, rejected };
}

async function validateAndAuditReplacement(
  client: PoolClient,
  params: {
    deviceId: string;
    instructionOriginalId: string;
    replacementItemId: string;
    replacementKind: QueueItemKind;
    now: Date;
  },
): Promise<string | null> {
  const { deviceId, instructionOriginalId, replacementItemId, replacementKind, now } = params;
  const instructionRes = await client.query<ReplacementInstructionRow>(
    `SELECT id, scope, item_id, item_kind, applied_at
       FROM mobile_discard_instructions
      WHERE mobile_device_id = $1
        AND scope = 'elemento'
        AND applied_at IS NOT NULL
        AND item_id = $2
      ORDER BY requested_at DESC, id DESC
      LIMIT 1`,
    [deviceId, instructionOriginalId],
  );
  const instruction = instructionRes.rows[0];
  if (
    !instruction ||
    instruction.item_id === null ||
    instruction.item_kind === null ||
    !isUuidV7(replacementItemId) ||
    replacementItemId === instruction.item_id ||
    replacementKind !== instruction.item_kind
  ) {
    return 'El reemplazo no corresponde a un descarte explícito aplicado válido.';
  }

  const existing = await client.query<{
    instruction_id: string;
    original_item_id: string;
    original_item_kind: string;
    replacement_item_id: string;
    replacement_item_kind: string;
  }>(
    `SELECT instruction_id, original_item_id, original_item_kind,
            replacement_item_id, replacement_item_kind
       FROM mobile_discard_replacements
      WHERE instruction_id = $1 OR replacement_item_id = $2`,
    [instruction.id, replacementItemId],
  );
  if (existing.rows.length > 0) {
    const sameAudit =
      existing.rows.length === 1 &&
      existing.rows[0]!.instruction_id === instruction.id &&
      existing.rows[0]!.original_item_id === instruction.item_id &&
      existing.rows[0]!.original_item_kind === instruction.item_kind &&
      existing.rows[0]!.replacement_item_id === replacementItemId &&
      existing.rows[0]!.replacement_item_kind === replacementKind;
    if (sameAudit) {
      // Reintento idempotente del mismo reemplazo ya auditado.
      return null;
    }
    return 'La instrucción ya tiene reemplazo auditado o el UUID de reemplazo ya fue usado.';
  }

  const inserted = await client.query<{ id: string }>(
    `INSERT INTO mobile_discard_replacements (
       instruction_id, mobile_device_id, original_item_id, original_item_kind,
       replacement_item_id, replacement_item_kind, reported_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [
      instruction.id,
      deviceId,
      instruction.item_id,
      instruction.item_kind,
      replacementItemId,
      replacementKind,
      now,
    ],
  );
  if (!inserted.rows[0]) {
    return 'El reemplazo ya fue auditado.';
  }
  return null;
}

/* ------------------------------------------------------------------ *
 * Entrega de instrucciones
 * ------------------------------------------------------------------ */

export async function markPendingDiscardInstructionsDelivered(
  client: PoolClient,
  params: {
    deviceId: string;
    credentialId: string;
    now: Date;
    via: DiscardDeliveryVia;
  },
): Promise<string[]> {
  const result = await client.query<{ id: string }>(
    `WITH pending AS (
       SELECT id
         FROM mobile_discard_instructions
        WHERE mobile_device_id = $1
          AND delivered_at IS NULL
        ORDER BY requested_at ASC, id ASC
        FOR UPDATE
     )
     UPDATE mobile_discard_instructions d
        SET delivered_at = $2,
            delivered_credential_id = $3,
            delivered_via = $4
       FROM pending
      WHERE d.id = pending.id
      RETURNING d.id`,
    [params.deviceId, params.now, params.credentialId, params.via],
  );
  return result.rows.map((row) => row.id);
}

interface DeliveredInstructionRow {
  id: string;
  scope: 'cantidad' | 'elemento';
  quantity: number | string;
  item_id: string | null;
  item_kind: QueueItemKind | null;
  item_error_code: string | null;
  reason: string | null;
  requested_by: string;
  requested_by_name: string;
  requested_at: Date | string;
}

export async function loadDeliveredDiscardInstructions(
  db: DbClient,
  deviceId: string,
  onlyIds?: string[],
): Promise<DeliveredDiscardInstruction[]> {
  const params: unknown[] = [deviceId];
  let idFilter = '';
  if (onlyIds) {
    if (onlyIds.length === 0) return [];
    params.push(onlyIds);
    idFilter = 'AND i.id = ANY($2::uuid[])';
  }
  const result = await db.query<DeliveredInstructionRow>(
    `SELECT i.id, i.scope, i.quantity, i.item_id, i.item_kind, i.item_error_code,
            i.reason, i.requested_by, u.full_name AS requested_by_name, i.requested_at
       FROM mobile_discard_instructions i
       JOIN users u ON u.id = i.requested_by
      WHERE i.mobile_device_id = $1
        AND i.delivered_at IS NOT NULL
        AND i.applied_at IS NULL
        ${idFilter}
      ORDER BY i.requested_at ASC, i.id ASC`,
    params,
  );
  return result.rows.map((row) => ({
    id: row.id,
    scope: row.scope,
    quantity: Number(row.quantity),
    itemId: row.item_id,
    itemKind: row.item_kind,
    itemErrorCode: row.item_error_code,
    reason: row.reason,
    requestedBy: { id: row.requested_by, fullName: row.requested_by_name },
    requestedAt: toIso(row.requested_at),
  }));
}

export { loadDeliveredDiscardInstructions as loadDeliveredInstructions };

export async function loadReportedQueueItems(
  db: DbClient,
  deviceId: string,
): Promise<
  Array<{
    id: string;
    kind: QueueItemKind;
    status: 'pendiente' | 'error';
    errorCode: string | null;
    errorMessage: string | null;
    tripId: string | null;
    unitId: string | null;
    capturedAt: string | null;
    replacesItemId: string | null;
    reportedAt: string;
  }>
> {
  const result = await db.query<{
    item_id: string;
    kind: QueueItemKind;
    status: 'pendiente' | 'error';
    error_code: string | null;
    error_message: string | null;
    trip_id: string | null;
    unit_id: string | null;
    captured_at: Date | string | null;
    reported_at: Date | string;
  }>(
    `SELECT item_id, kind, status, error_code, error_message, trip_id, unit_id,
            captured_at, reported_at
       FROM mobile_queue_reported_items
      WHERE mobile_device_id = $1
      ORDER BY captured_at ASC NULLS LAST, item_id ASC`,
    [deviceId],
  );
  return result.rows.map((row) => ({
    id: row.item_id,
    kind: row.kind,
    status: row.status,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    tripId: row.trip_id,
    unitId: row.unit_id,
    capturedAt: toIsoNullable(row.captured_at),
    replacesItemId: null,
    reportedAt: toIso(row.reported_at),
  }));
}

/* ------------------------------------------------------------------ *
 * Acuse de descarte
 * ------------------------------------------------------------------ */

interface InstructionRow {
  id: string;
  mobile_device_id: string;
  quantity: number | string;
  scope: 'cantidad' | 'elemento';
  item_id: string | null;
  item_kind: QueueItemKind | null;
  delivered_at: Date | null;
  applied_at: Date | null;
  applied_count: number | string | null;
  applied_remaining_count: number | string | null;
  ack_item_id: string | null;
  ack_item_kind: QueueItemKind | null;
}

export interface ProcessDiscardAckParams {
  device: SyncDeviceContext;
  clock: SyncClock;
  input: DiscardAckInput;
}

function ackError(
  input: DiscardAckInput,
  code: string,
  message: string,
  item?: { itemId: string | null; itemKind: QueueItemKind | null },
): DiscardAckResult {
  return {
    instructionId: input.instructionId,
    itemId: item ? item.itemId : (input.itemId ?? null),
    itemKind: item ? item.itemKind : (input.itemKind ?? null),
    applied: false,
    duplicate: false,
    appliedCount: null,
    remainingCount: null,
    code,
    message,
  };
}

/**
 * Confirma un acuse de descarte en su propia transacción. La instrucción debe
 * pertenecer al teléfono y haber sido entregada; si ya fue aplicada con el
 * mismo resultado es duplicado idempotente y si difiere es conflicto. En
 * `scope='elemento'` exige `itemId`/`itemKind` coincidentes con la instrucción.
 */
export async function processDiscardAck(
  client: PoolClient,
  params: ProcessDiscardAckParams,
): Promise<DiscardAckResult> {
  const { device, clock, input } = params;
  const result = await client.query<InstructionRow>(
    `SELECT id, mobile_device_id, quantity, scope, item_id, item_kind,
            delivered_at, applied_at, applied_count, applied_remaining_count,
            ack_item_id, ack_item_kind
       FROM mobile_discard_instructions
      WHERE id = $1
      FOR UPDATE`,
    [input.instructionId],
  );
  const row = result.rows[0];
  if (!row || row.mobile_device_id !== device.id || row.delivered_at === null) {
    return ackError(
      input,
      ERROR_CODES.DISCARD_INSTRUCTION_NOT_FOUND,
      'La instrucción de descarte no existe o no fue entregada a este teléfono.',
    );
  }

  const responseItemId = row.scope === 'elemento' ? row.item_id : null;
  const responseItemKind = row.scope === 'elemento' ? row.item_kind : null;

  if (row.scope === 'elemento') {
    const inputItemId = input.itemId ?? null;
    const inputItemKind = input.itemKind ?? null;
    if (
      !inputItemId ||
      !inputItemKind ||
      inputItemId !== row.item_id ||
      inputItemKind !== row.item_kind
    ) {
      return ackError(
        input,
        ERROR_CODES.DISCARD_ITEM_MISMATCH,
        'El acuse no coincide con el elemento identificado en la instrucción.',
      );
    }
  }

  if (row.applied_at !== null) {
    const sameCount =
      row.applied_count !== null && Number(row.applied_count) === input.appliedCount;
    const sameItem =
      row.scope !== 'elemento' ||
      (row.ack_item_id !== null &&
        row.ack_item_kind !== null &&
        (input.itemId ?? null) === row.ack_item_id &&
        (input.itemKind ?? null) === row.ack_item_kind);
    if (sameCount && sameItem) {
      return {
        instructionId: input.instructionId,
        itemId: responseItemId,
        itemKind: responseItemKind,
        applied: true,
        duplicate: true,
        appliedCount: Number(row.applied_count),
        remainingCount:
          row.applied_remaining_count === null
            ? null
            : Number(row.applied_remaining_count),
      };
    }
    return ackError(
      input,
      ERROR_CODES.DISCARD_ALREADY_APPLIED,
      'La instrucción ya fue aplicada con un resultado distinto.',
      { itemId: responseItemId, itemKind: responseItemKind },
    );
  }

  const quantity = Number(row.quantity);
  if (row.scope === 'elemento') {
    if (input.appliedCount !== 0 && input.appliedCount !== 1) {
      return ackError(
        input,
        ERROR_CODES.VALIDATION_ERROR,
        'En una instrucción por elemento la cantidad aplicada debe ser 0 o 1.',
        { itemId: responseItemId, itemKind: responseItemKind },
      );
    }
  } else if (input.appliedCount > quantity) {
    return ackError(
      input,
      ERROR_CODES.VALIDATION_ERROR,
      'La cantidad aplicada no puede exceder la cantidad instruida.',
      { itemId: responseItemId, itemKind: responseItemKind },
    );
  }

  await client.query(
    `UPDATE mobile_discard_instructions
        SET applied_at = $2,
            applied_via = 'sync',
            applied_count = $3,
            applied_remaining_count = $4,
            ack_item_id = $5,
            ack_item_kind = $6
      WHERE id = $1`,
    [
      input.instructionId,
      clock.serverNow,
      input.appliedCount,
      input.remainingCount,
      row.scope === 'elemento' ? (input.itemId ?? null) : null,
      row.scope === 'elemento' ? (input.itemKind ?? null) : null,
    ],
  );
  return {
    instructionId: input.instructionId,
    itemId: responseItemId,
    itemKind: responseItemKind,
    applied: true,
    duplicate: false,
    appliedCount: input.appliedCount,
    remainingCount: input.remainingCount,
  };
}
