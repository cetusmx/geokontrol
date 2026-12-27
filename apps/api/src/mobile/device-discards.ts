import {
  AppError,
  ERROR_CODES,
  isPermanentQueueErrorCode,
  type DiscardInstruction,
  type DiscardInstructionRequest,
  type QueueItemKind,
} from '@geokontrol/core';
import type { Pool } from 'pg';
import { withTransaction } from '../db.js';
import { toIso } from '../shared/time.js';

export async function createDiscardInstruction(
  pool: Pool,
  input: {
    deviceId: string;
    request: DiscardInstructionRequest;
    actorId: string;
    actorFullName: string;
    now: Date;
  },
): Promise<DiscardInstruction> {
  return withTransaction(pool, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `mobile-device:${input.deviceId}`,
    ]);
    const locked = await client.query<{
      id: string;
      last_queue_count: number | null;
    }>(
      `SELECT id, last_queue_count FROM mobile_devices WHERE id = $1 FOR UPDATE`,
      [input.deviceId],
    );
    const device = locked.rows[0];
    if (!device) {
      throw new AppError(404, ERROR_CODES.MOBILE_DEVICE_NOT_FOUND, 'Teléfono no encontrado.');
    }
    if (device.last_queue_count === null) {
      throw new AppError(
        409,
        ERROR_CODES.MOBILE_QUEUE_WITHOUT_DATA,
        'El teléfono aún no reporta un conteo de cola.',
      );
    }
    const knownCount = Number(device.last_queue_count);
    if (knownCount <= 0) {
      throw new AppError(
        409,
        ERROR_CODES.MOBILE_QUEUE_EMPTY,
        'El último conteo conocido de la cola está vacío.',
      );
    }
    const pendingRes = await client.query<{ total: string | null }>(
      `SELECT COALESCE(sum(quantity), 0)::text AS total
         FROM mobile_discard_instructions
        WHERE mobile_device_id = $1
          AND applied_at IS NULL`,
      [device.id],
    );
    const alreadyInstructed = Number(pendingRes.rows[0]?.total ?? 0);
    const remaining = knownCount - alreadyInstructed;
    const request = input.request;
    if ('itemId' in request) {
      const itemId = request.itemId.toLowerCase();
      const reportedRes = await client.query<{
        item_id: string;
        kind: QueueItemKind;
        status: 'pendiente' | 'error';
        error_code: string | null;
      }>(
        `SELECT item_id, kind, status, error_code
           FROM mobile_queue_reported_items
          WHERE mobile_device_id = $1 AND item_id = $2`,
        [device.id, itemId],
      );
      const reported = reportedRes.rows[0];
      if (!reported || reported.kind !== request.itemKind) {
        throw new AppError(
          409,
          ERROR_CODES.DISCARD_ITEM_NOT_REPORTED,
          'El elemento no existe en el último inventario reportado por el teléfono.',
          { itemId: ['El elemento identificado no coincide con el inventario reportado.'] },
        );
      }
      if (
        reported.status !== 'error' ||
        !reported.error_code ||
        !isPermanentQueueErrorCode(reported.error_code)
      ) {
        throw new AppError(
          409,
          ERROR_CODES.DISCARD_ITEM_INELIGIBLE,
          'Solo se puede instruir el descarte de elementos en error permanente.',
          {
            itemId: [
              'El elemento está pendiente o su error es transitorio y no admite descarte.',
            ],
          },
        );
      }
      const activeRes = await client.query(
        `SELECT 1
           FROM mobile_discard_instructions
          WHERE mobile_device_id = $1
            AND scope = 'elemento'
            AND item_id = $2
            AND applied_at IS NULL
          LIMIT 1`,
        [device.id, itemId],
      );
      if ((activeRes.rowCount ?? 0) > 0) {
        throw new AppError(
          409,
          ERROR_CODES.DISCARD_ITEM_ALREADY_INSTRUCTED,
          'Ya existe una instrucción activa para este elemento.',
        );
      }
      if (1 > remaining) {
        throw new AppError(
          409,
          ERROR_CODES.DISCARD_QUANTITY_EXCEEDS_KNOWN,
          `La cantidad excede el saldo no instruido (${Math.max(0, remaining)}).`,
          { quantity: [`Solo hay ${Math.max(0, remaining)} elementos disponibles para instruir.`] },
        );
      }
      try {
        const inserted = await client.query<{ id: string; requested_at: Date | string }>(
          `INSERT INTO mobile_discard_instructions (
             mobile_device_id, scope, quantity, known_queue_count,
             item_id, item_kind, item_error_code, reason,
             requested_by, requested_at
           ) VALUES ($1, 'elemento', 1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id, requested_at`,
          [
            device.id,
            knownCount,
            itemId,
            reported.kind,
            reported.error_code,
            request.reason.trim(),
            input.actorId,
            input.now,
          ],
        );
        const row = inserted.rows[0]!;
        return {
          id: row.id,
          scope: 'elemento',
          quantity: 1,
          knownQueueCount: knownCount,
          itemId,
          itemKind: reported.kind,
          itemErrorCode: reported.error_code,
          reason: request.reason.trim(),
          requestedBy: { id: input.actorId, fullName: input.actorFullName },
          requestedAt: toIso(row.requested_at),
          status: 'pendiente',
          deliveredAt: null,
          deliveredVia: null,
          appliedAt: null,
          appliedVia: null,
          appliedCount: null,
          appliedRemainingCount: null,
          ackItemId: null,
          ackItemKind: null,
          replacement: null,
        };
      } catch (error) {
        const pgError = error as { code?: string; constraint?: string };
        if (
          pgError.code === '23505' &&
          pgError.constraint === 'mobile_discard_instructions_active_item_uidx'
        ) {
          throw new AppError(
            409,
            ERROR_CODES.DISCARD_ITEM_ALREADY_INSTRUCTED,
            'Ya existe una instrucción activa para este elemento.',
          );
        }
        throw error;
      }
    }

    const quantity = request.quantity;
    if (quantity > remaining) {
      throw new AppError(
        409,
        ERROR_CODES.DISCARD_QUANTITY_EXCEEDS_KNOWN,
        `La cantidad excede el saldo no instruido (${Math.max(0, remaining)}).`,
        { quantity: [`Solo hay ${Math.max(0, remaining)} elementos disponibles para instruir.`] },
      );
    }
    const inserted = await client.query<{ id: string; requested_at: Date | string }>(
      `INSERT INTO mobile_discard_instructions (
         mobile_device_id, scope, quantity, known_queue_count, requested_by, requested_at
       ) VALUES ($1, 'cantidad', $2, $3, $4, $5)
       RETURNING id, requested_at`,
      [device.id, quantity, knownCount, input.actorId, input.now],
    );
    const row = inserted.rows[0]!;
    return {
      id: row.id,
      scope: 'cantidad',
      quantity,
      knownQueueCount: knownCount,
      itemId: null,
      itemKind: null,
      itemErrorCode: null,
      reason: null,
      requestedBy: { id: input.actorId, fullName: input.actorFullName },
      requestedAt: toIso(row.requested_at),
      status: 'pendiente',
      deliveredAt: null,
      deliveredVia: null,
      appliedAt: null,
      appliedVia: null,
      appliedCount: null,
      appliedRemainingCount: null,
      ackItemId: null,
      ackItemKind: null,
      replacement: null,
    };
  });
}
