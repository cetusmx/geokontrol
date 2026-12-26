import {
  FieldDeliveryEventInputSchema,
  SignatureInputSchema,
  SYNC_MAX_EVENTS,
  SYNC_MAX_SIGNATURES,
  type EventSyncResult,
  type FieldDeliveryEventInput,
  type SignatureInput,
  type SyncRequest,
  type SyncResponse,
} from '@geokontrol/core';
import { MobileApiError, MobileNetworkError, type MobileApiClient } from '../api/client';
import type { QueueCounts, QueueItemRow, StorageUsage } from '../storage/localDb';
import type { LocalQueueDb } from '../storage/localDb';
import type { MobileSecureStore } from '../storage/secureStore';
import { updateRequiredFromError } from './version';
import type {
  CapturedDeliveryBundle,
  LocalDeliveryEvent,
  LocalSignaturePayload,
} from './capture';
import { buildQueueSnapshot } from './session';

export interface SaveCapturedResult {
  saved: boolean;
  reason: 'ok' | 'storage_blocked' | 'sqlite_full';
  storage: StorageUsage;
}

function utf8Length(value: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(value).length;
  }
  return value.length;
}

export async function saveCapturedDeliveryLocally(
  db: LocalQueueDb,
  input: { unitId: string; bundle: CapturedDeliveryBundle },
): Promise<SaveCapturedResult> {
  const { unitId, bundle } = input;
  const storageBefore = await db.getStorageUsage();
  const payloads = bundle.events.map((event) =>
    JSON.stringify({
      id: event.id,
      tripId: event.tripId,
      orderId: event.orderId,
      signatureId: event.signatureId,
      occurredAt: event.occurredAt,
      recipientName: event.recipientName,
      recipientRole: event.recipientRole,
      recipientNote: event.recipientNote,
      missingItemsNote: event.missingItemsNote,
    }),
  );
  const addedBytes =
    utf8Length(JSON.stringify(bundle.signaturePayload)) +
    payloads.reduce((sum, payload) => sum + utf8Length(payload), 0);
  if (
    storageBefore.blocked ||
    storageBefore.usedBytes + addedBytes > storageBefore.budgetBytes
  ) {
    return { saved: false, reason: 'storage_blocked', storage: storageBefore };
  }

  await db.saveLocalSignature({
    id: bundle.signatureId,
    payloadJson: JSON.stringify(bundle.signaturePayload),
    createdAt: bundle.signature.capturedAt,
  });
  const savedIds: string[] = [];
  try {
    for (let index = 0; index < bundle.events.length; index += 1) {
      const event = bundle.events[index]!;
      const result = await db.saveQueueItem({
        id: event.id,
        kind: 'delivery_event',
        tripId: event.tripId,
        unitId,
        payloadJson: payloads[index]!,
        capturedAt: event.occurredAt,
      });
      if (!result.saved) {
        for (const savedId of savedIds) {
          await db.deleteQueueItem(savedId);
        }
        await db.removeUnusedLocalSignatures();
        return { saved: false, reason: result.reason, storage: result.storage };
      }
      savedIds.push(event.id);
    }
    return { saved: true, reason: 'ok', storage: await db.getStorageUsage() };
  } catch (error) {
    for (const savedId of savedIds) {
      await db.deleteQueueItem(savedId).catch(() => undefined);
    }
    await db.removeUnusedLocalSignatures().catch(() => undefined);
    throw error;
  }
}

export function parseDeliveryEventPayload(row: QueueItemRow): FieldDeliveryEventInput | null {
  try {
    const parsed = JSON.parse(row.payloadJson) as Record<string, unknown>;
    if (
      typeof parsed.id !== 'string' ||
      typeof parsed.tripId !== 'string' ||
      typeof parsed.orderId !== 'string' ||
      typeof parsed.signatureId !== 'string' ||
      typeof parsed.occurredAt !== 'string' ||
      typeof parsed.recipientName !== 'string'
    ) {
      return null;
    }
    return {
      id: parsed.id,
      tripId: parsed.tripId,
      orderId: parsed.orderId,
      signatureId: parsed.signatureId,
      occurredAt: parsed.occurredAt,
      recipientName: parsed.recipientName,
      recipientRole:
        typeof parsed.recipientRole === 'string' ? parsed.recipientRole : null,
      recipientNote:
        typeof parsed.recipientNote === 'string' ? parsed.recipientNote : null,
      missingItemsNote:
        typeof parsed.missingItemsNote === 'string' ? parsed.missingItemsNote : null,
    };
  } catch {
    return null;
  }
}

export function localEventFromQueueItem(row: QueueItemRow): LocalDeliveryEvent | null {
  const payload = parseDeliveryEventPayload(row);
  if (!payload) return null;
  return {
    id: payload.id,
    orderId: payload.orderId,
    tripId: payload.tripId,
    signatureId: payload.signatureId,
    occurredAt: payload.occurredAt,
    channel: 'campo',
    evidenceType: 'firma',
    recipientName: payload.recipientName,
    recipientRole: payload.recipientRole ?? null,
    recipientNote: payload.recipientNote ?? null,
    missingItemsNote: payload.missingItemsNote ?? null,
  };
}

export interface DeliverySyncOutcome {
  attempted: number;
  synced: string[];
  duplicates: string[];
  errors: Array<{ id: string; code: string; message: string }>;
  pending: number;
  offline: boolean;
  revoked: boolean;
  updateRequired: { minVersion: string; minBuild: number } | null;
  errorMessage: string | null;
  response: SyncResponse | null;
  resultsById: Record<string, EventSyncResult>;
}

export interface SyncDeliveryDeps {
  db: LocalQueueDb;
  api: MobileApiClient;
  secureStore: MobileSecureStore;
  now?: () => Date;
  online: boolean;
}

export async function syncDeliveryQueue(
  deps: SyncDeliveryDeps,
): Promise<DeliverySyncOutcome> {
  const now = (deps.now ?? (() => new Date()))();
  const deviceNowIso = now.toISOString();
  const empty: DeliverySyncOutcome = {
    attempted: 0,
    synced: [],
    duplicates: [],
    errors: [],
    pending: 0,
    offline: false,
    revoked: false,
    updateRequired: null,
    errorMessage: null,
    response: null,
    resultsById: {},
  };
  const token = await deps.secureStore.getCredential();
  if (!token) {
    return { ...empty, pending: (await deps.db.getQueueCounts()).total };
  }
  if (!deps.online) {
    const counts = await deps.db.getQueueCounts();
    return { ...empty, offline: true, pending: counts.total };
  }

  const allItems = await deps.db.listQueueItems();
  const pendingEvents = allItems.filter(
    (item) => item.kind === 'delivery_event' && item.status === 'pendiente',
  );
  if (pendingEvents.length === 0) {
    return { ...empty, pending: allItems.length };
  }

  const signatureCache = new Map<string, SignatureInput | 'invalid' | null>();
  const loadSignature = async (id: string, capturedAtFallback: string) => {
    if (signatureCache.has(id)) return signatureCache.get(id)!;
    const local = await deps.db.getLocalSignature(id);
    if (!local) {
      signatureCache.set(id, null);
      return null;
    }
    try {
      const payload = JSON.parse(local.payloadJson) as LocalSignaturePayload;
      const parsed = SignatureInputSchema.safeParse({
        id,
        capturedAt: local.createdAt || capturedAtFallback,
        viewBoxWidth: payload.viewBoxWidth,
        viewBoxHeight: payload.viewBoxHeight,
        strokes: payload.strokes,
      });
      if (!parsed.success) {
        signatureCache.set(id, 'invalid');
        return 'invalid';
      }
      signatureCache.set(id, parsed.data);
      return parsed.data;
    } catch {
      signatureCache.set(id, 'invalid');
      return 'invalid';
    }
  };

  const selectedEvents: Array<{ item: QueueItemRow; payload: FieldDeliveryEventInput }> = [];
  const signaturesById = new Map<string, SignatureInput>();
  for (const item of pendingEvents) {
    if (selectedEvents.length >= SYNC_MAX_EVENTS) break;
    const payload = parseDeliveryEventPayload(item);
    const parsedEvent = payload
      ? FieldDeliveryEventInputSchema.safeParse(payload)
      : null;
    if (!payload || !parsedEvent || !parsedEvent.success) {
      await deps.db.markQueueItemError(item.id, {
        code: 'VALIDATION_ERROR',
        message: 'El evento guardado localmente no es válido.',
        attemptedAt: deviceNowIso,
      });
      continue;
    }
    const eventPayload = parsedEvent.data;
    if (!signaturesById.has(eventPayload.signatureId)) {
      if (signaturesById.size >= SYNC_MAX_SIGNATURES) break;
      const signature = await loadSignature(eventPayload.signatureId, eventPayload.occurredAt);
      if (signature === 'invalid') {
        await deps.db.markQueueItemError(item.id, {
          code: 'SIGNATURE_INVALID',
          message: 'La firma local del evento no es válida.',
          attemptedAt: deviceNowIso,
        });
        continue;
      }
      if (!signature) {
        await deps.db.markQueueItemError(item.id, {
          code: 'DELIVERY_SIGNATURE_NOT_FOUND',
          message: 'La firma local del evento no está disponible.',
          attemptedAt: deviceNowIso,
        });
        continue;
      }
      signaturesById.set(eventPayload.signatureId, signature);
    }
    selectedEvents.push({ item, payload: eventPayload });
  }
  if (selectedEvents.length === 0) {
    return { ...empty, pending: (await deps.db.getQueueCounts()).total };
  }

  const counts: QueueCounts = await deps.db.getQueueCounts();
  const body: SyncRequest = {
    deviceNow: deviceNowIso,
    queue: buildQueueSnapshot(counts),
    signatures: [...signaturesById.values()],
    events: selectedEvents.map((entry) => entry.payload),
    points: [],
    closeSignals: [],
    discardAcks: [],
  };

  let response: SyncResponse;
  try {
    response = await deps.api.sync(token, body);
  } catch (error) {
    if (error instanceof MobileNetworkError) {
      for (const entry of selectedEvents) {
        await deps.db.recordQueueItemAttempt(entry.item.id, deviceNowIso);
      }
      return {
        ...empty,
        attempted: selectedEvents.length,
        pending: (await deps.db.getQueueCounts()).total,
        offline: true,
      };
    }
    if (error instanceof MobileApiError) {
      if (error.code === 'MOBILE_DEVICE_REVOKED') {
        return {
          ...empty,
          attempted: selectedEvents.length,
          pending: (await deps.db.getQueueCounts()).total,
          revoked: true,
          errorMessage: error.message,
        };
      }
      if (error.code === 'APP_UPDATE_REQUIRED' || error.status === 426) {
        return {
          ...empty,
          attempted: selectedEvents.length,
          pending: (await deps.db.getQueueCounts()).total,
          updateRequired: updateRequiredFromError(error),
          errorMessage: error.message,
        };
      }
      for (const entry of selectedEvents) {
        await deps.db.recordQueueItemAttempt(entry.item.id, deviceNowIso);
      }
      return {
        ...empty,
        attempted: selectedEvents.length,
        pending: (await deps.db.getQueueCounts()).total,
        errorMessage: error.message,
      };
    }
    throw error;
  }

  const resultsById: Record<string, EventSyncResult> = {};
  const synced: string[] = [];
  const duplicates: string[] = [];
  const errors: Array<{ id: string; code: string; message: string }> = [];
  const resultsByEvent = new Map(response.results.events.map((result) => [result.id, result]));
  for (const entry of selectedEvents) {
    const result = resultsByEvent.get(entry.item.id);
    if (!result) {
      await deps.db.recordQueueItemAttempt(entry.item.id, deviceNowIso);
      continue;
    }
    resultsById[entry.item.id] = result;
    if (result.status === 'sincronizado') {
      await deps.db.deleteQueueItem(entry.item.id);
      if (result.duplicate) duplicates.push(entry.item.id);
      else synced.push(entry.item.id);
    } else {
      const code = result.code ?? 'SYNC_ERROR';
      const message = result.message ?? 'Error de sincronización.';
      await deps.db.markQueueItemError(entry.item.id, {
        code,
        message,
        attemptedAt: deviceNowIso,
      });
      errors.push({ id: entry.item.id, code, message });
    }
  }
  return {
    attempted: selectedEvents.length,
    synced,
    duplicates,
    errors,
    pending: (await deps.db.getQueueCounts()).total,
    offline: false,
    revoked: false,
    updateRequired: null,
    errorMessage: null,
    response,
    resultsById,
  };
}

export async function retryDeliveryQueueItem(
  deps: SyncDeliveryDeps,
  itemId: string,
): Promise<DeliverySyncOutcome> {
  const now = (deps.now ?? (() => new Date()))();
  await deps.db.markQueueItemPending(itemId, now.toISOString());
  return syncDeliveryQueue({ ...deps, now: deps.now });
}
