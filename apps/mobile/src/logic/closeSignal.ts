import {
  CloseSignalInputSchema,
  CloseSignalSyncResultSchema,
  type CloseSignalInput,
  type CloseSignalReason,
  type CloseSignalSyncResult,
} from '@geokontrol/core';
import type { LocalQueueDb, QueueItemRow, SaveQueueResult } from '../storage/localDb';
import { generateUuidV7 } from './uuidv7';

const RESULT_KEY_PREFIX = 'close_signal_result:';

export function closeSignalResultKey(tripId: string): string {
  return `${RESULT_KEY_PREFIX}${tripId}`;
}

export function parseCloseSignalPayload(row: QueueItemRow): CloseSignalInput | null {
  if (row.kind !== 'close_signal') return null;
  try {
    const parsed = CloseSignalInputSchema.safeParse(JSON.parse(row.payloadJson));
    if (!parsed.success) return null;
    return {
      ...parsed.data,
      id: parsed.data.id.toLowerCase(),
      tripId: parsed.data.tripId.toLowerCase(),
    };
  } catch {
    return null;
  }
}

export async function saveCloseSignalLocally(
  db: LocalQueueDb,
  input: { tripId: string; unitId: string; payload: CloseSignalInput },
): Promise<SaveQueueResult> {
  return db.saveQueueItem({
    id: input.payload.id,
    kind: 'close_signal',
    tripId: input.tripId,
    unitId: input.unitId,
    payloadJson: JSON.stringify(input.payload),
    capturedAt: input.payload.capturedAt,
  });
}

export interface EnqueueCloseSignalResult {
  saved: boolean;
  reason?: SaveQueueResult['reason'];
  id: string | null;
  duplicate: boolean;
}

const enqueueLocks = new WeakMap<LocalQueueDb, Map<string, Promise<unknown>>>();

async function withTripEnqueueLock<T>(
  db: LocalQueueDb,
  tripId: string,
  task: () => Promise<T>,
): Promise<T> {
  let locks = enqueueLocks.get(db);
  if (!locks) {
    locks = new Map();
    enqueueLocks.set(db, locks);
  }
  const previous = locks.get(tripId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  locks.set(tripId, next);
  try {
    return await next;
  } finally {
    if (locks.get(tripId) === next) {
      locks.delete(tripId);
    }
  }
}

/**
 * Encola una única señal de cierre sugerido por viaje mientras exista una
 * pendiente o en error. Genera UUIDv7 y usa la hora cruda del teléfono; borra el
 * último resultado terminal para mostrar el nuevo estado "en cola". Las
 * llamadas concurrentes del mismo viaje se serializan para no duplicar.
 */
export async function enqueueCloseSignalLocally(
  db: LocalQueueDb,
  input: {
    tripId: string;
    unitId: string;
    now: Date;
    generateId?: (now: Date) => Promise<string>;
  },
): Promise<EnqueueCloseSignalResult> {
  return withTripEnqueueLock(db, input.tripId, async () => {
    const existing = (await db.listQueueItems()).find(
      (item) =>
        item.kind === 'close_signal' &&
        item.tripId === input.tripId &&
        (item.status === 'pendiente' || item.status === 'error'),
    );
    if (existing) {
      return { saved: true, id: existing.id, duplicate: true };
    }
    const id = await (input.generateId ?? generateUuidV7)(input.now);
    const capturedAt = input.now.toISOString();
    const result = await saveCloseSignalLocally(db, {
      tripId: input.tripId,
      unitId: input.unitId,
      payload: { id, tripId: input.tripId, capturedAt },
    });
    if (!result.saved) {
      return { saved: false, reason: result.reason, id: null, duplicate: false };
    }
    await db.deleteMeta(closeSignalResultKey(input.tripId));
    await db.linkReplacementForDiscard({
      replacementItemId: id,
      kind: 'close_signal',
      now: input.now,
      tripId: input.tripId,
      orderId: null,
    });
    return { saved: true, id, duplicate: false };
  });
}

export async function saveCloseSignalResult(
  db: LocalQueueDb,
  tripId: string,
  result: CloseSignalSyncResult,
): Promise<void> {
  await db.setMeta(closeSignalResultKey(tripId), JSON.stringify(result));
}

export async function loadCloseSignalResult(
  db: LocalQueueDb,
  tripId: string,
): Promise<CloseSignalSyncResult | null> {
  const raw = await db.getMeta(closeSignalResultKey(tripId));
  if (!raw) return null;
  try {
    const parsed = CloseSignalSyncResultSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;
    if (parsed.data.status !== 'aceptada' && parsed.data.status !== 'no_procede') {
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

export function closeSignalReasonMessage(
  reasonCode: CloseSignalReason | null | undefined,
): string {
  switch (reasonCode) {
    case 'trip_no_en_curso':
      return 'Viaje ya no está en curso.';
    case 'trip_no_publicado':
      return 'Viaje no publicado en este teléfono.';
    case 'sin_prueba_corralon':
      return 'Sin prueba de regreso al corralón: falta arranque, salida o telemetría preferida en el corralón antes de la compuerta.';
    case 'en_o_despues_de_compuerta':
      return 'La señal ocurrió en o después de la compuerta: no se abre cierre_sugerido y el cierre sigue el camino de E05.';
    default:
      return 'La señal no procedió.';
  }
}
