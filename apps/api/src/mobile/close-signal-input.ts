import {
  CloseSignalInputSchema,
  ERROR_CODES,
  type CloseSignalInput,
} from '@geokontrol/core';
import {
  correctedDeviceTime,
  SyncItemError,
} from '../deliveries/events.js';
import { invalidBatch, isSafeCorrectedDate } from '../shared/validation.js';

export function parseCloseSignalSlots(rawSignals: unknown[]): CloseSignalInput[] {
  const parsed: CloseSignalInput[] = [];
  for (let index = 0; index < rawSignals.length; index += 1) {
    const result = CloseSignalInputSchema.safeParse(rawSignals[index]);
    if (!result.success) {
      const fields: Record<string, string[]> = {};
      for (const issue of result.error.issues) {
        const path = issue.path.length > 0 ? issue.path.join('.') : '';
        const key = path ? `closeSignals.${index}.${path}` : `closeSignals.${index}`;
        const list = fields[key] ?? [];
        list.push(issue.message);
        fields[key] = list;
      }
      if (Object.keys(fields).length === 0) {
        fields[`closeSignals.${index}`] = ['Señal de cierre inválida.'];
      }
      throw invalidBatch(fields);
    }
    parsed.push({
      ...result.data,
      id: result.data.id.toLowerCase(),
      tripId: result.data.tripId.toLowerCase(),
    });
  }
  return parsed;
}

export function correctedCloseSignalTimes(
  rawCapturedAt: string,
  clockOffsetMs: number,
): { deviceCapturedAt: Date; capturedAt: Date } {
  const deviceCapturedAt = new Date(rawCapturedAt);
  if (!Number.isFinite(deviceCapturedAt.getTime())) {
    throw new SyncItemError(
      ERROR_CODES.VALIDATION_ERROR,
      'La fecha de captura de la señal es inválida.',
    );
  }
  const capturedAt = correctedDeviceTime(deviceCapturedAt, clockOffsetMs);
  if (!isSafeCorrectedDate(capturedAt)) {
    throw new SyncItemError(
      ERROR_CODES.VALIDATION_ERROR,
      'La hora de la señal queda fuera de rango después de corregir el reloj.',
    );
  }
  return { deviceCapturedAt, capturedAt };
}
