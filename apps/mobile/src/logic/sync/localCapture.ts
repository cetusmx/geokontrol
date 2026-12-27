import {
  PhonePointInputSchema,
  type FieldDeliveryEventInput,
  type PhonePointInput,
} from '@geokontrol/core';
import type { LocalQueueDb, QueueItemRow } from '../../storage/localDb';
import type {
  CapturedDeliveryBundle,
  LocalDeliveryEvent,
} from '../capture';
import { utf8Length, type SaveCapturedResult } from './types.js';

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
    for (const event of bundle.events) {
      await db.linkReplacementForDiscard({
        replacementItemId: event.id,
        kind: 'delivery_event',
        now: new Date(event.occurredAt),
        tripId: event.tripId,
        orderId: event.orderId,
      });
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

export function parsePhonePointPayload(row: QueueItemRow): PhonePointInput | null {
  try {
    const parsed = PhonePointInputSchema.safeParse(JSON.parse(row.payloadJson));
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

