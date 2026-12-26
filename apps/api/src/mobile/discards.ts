import {
  AppError,
  DiscardAckInputSchema,
  ERROR_CODES,
  type DiscardAckInput,
  type DiscardAckResult,
} from '@geokontrol/core';
import type { PoolClient } from 'pg';
import type { SyncClock, SyncDeviceContext } from '../deliveries/events.js';

function invalidBatch(fields: Record<string, string[]>): AppError {
  return new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Datos de entrada inválidos.', fields);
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
    });
  }
  return parsed;
}

interface InstructionRow {
  id: string;
  mobile_device_id: string;
  quantity: number | string;
  delivered_at: Date | null;
  applied_at: Date | null;
  applied_count: number | string | null;
  applied_remaining_count: number | string | null;
}

export interface ProcessDiscardAckParams {
  device: SyncDeviceContext;
  clock: SyncClock;
  input: DiscardAckInput;
}

function ackError(
  instructionId: string,
  code: string,
  message: string,
): DiscardAckResult {
  return {
    instructionId,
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
 * pertenecer al teléfono y haber sido entregada en un canje (`delivered_at`);
 * si ya fue aplicada con el mismo `appliedCount` es duplicado idempotente y si
 * difiere es conflicto. El servidor guarda la hora de aplicación del servidor.
 */
export async function processDiscardAck(
  client: PoolClient,
  params: ProcessDiscardAckParams,
): Promise<DiscardAckResult> {
  const { device, clock, input } = params;
  const result = await client.query<InstructionRow>(
    `SELECT id, mobile_device_id, quantity, delivered_at, applied_at,
            applied_count, applied_remaining_count
       FROM mobile_discard_instructions
      WHERE id = $1
      FOR UPDATE`,
    [input.instructionId],
  );
  const row = result.rows[0];
  if (
    !row ||
    row.mobile_device_id !== device.id ||
    row.delivered_at === null
  ) {
    return ackError(
      input.instructionId,
      ERROR_CODES.DISCARD_INSTRUCTION_NOT_FOUND,
      'La instrucción de descarte no existe o no fue entregada a este teléfono.',
    );
  }

  if (row.applied_at !== null) {
    if (
      row.applied_count !== null &&
      Number(row.applied_count) === input.appliedCount
    ) {
      return {
        instructionId: input.instructionId,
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
      input.instructionId,
      ERROR_CODES.DISCARD_ALREADY_APPLIED,
      'La instrucción ya fue aplicada con una cantidad distinta.',
    );
  }

  const quantity = Number(row.quantity);
  if (input.appliedCount > quantity) {
    return ackError(
      input.instructionId,
      ERROR_CODES.VALIDATION_ERROR,
      'La cantidad aplicada no puede exceder la cantidad instruida.',
    );
  }

  await client.query(
    `UPDATE mobile_discard_instructions
        SET applied_at = $2,
            applied_count = $3,
            applied_remaining_count = $4
      WHERE id = $1`,
    [
      input.instructionId,
      clock.serverNow,
      input.appliedCount,
      input.remainingCount,
    ],
  );
  return {
    instructionId: input.instructionId,
    applied: true,
    duplicate: false,
    appliedCount: input.appliedCount,
    remainingCount: input.remainingCount,
  };
}
