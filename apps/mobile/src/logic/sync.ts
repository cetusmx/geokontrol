import {
  CloseSignalInputSchema,
  DiscardAckInputSchema,
  FieldDeliveryEventInputSchema,
  PhonePointInputSchema,
  SignatureInputSchema,
  SYNC_BODY_MAX_BYTES,
  SYNC_MAX_CLOSE_SIGNALS,
  SYNC_MAX_DISCARD_ACKS,
  SYNC_MAX_EVENTS,
  SYNC_MAX_POINTS,
  SYNC_MAX_SIGNATURES,
  type CloseSignalInput,
  type CloseSignalSyncResult,
  type DeliveredDiscardInstruction,
  type DiscardAckInput,
  type DiscardAckResult,
  type EventSyncResult,
  type FieldDeliveryEventInput,
  type PhonePointInput,
  type PointSyncResult,
  type SignatureInput,
  type SyncRequest,
  type SyncResponse,
} from '@geokontrol/core';
import { MobileApiError, MobileNetworkError, type MobileApiClient } from '../api/client';
import type {
  DiscardApplyResult,
  LocalQueueDb,
  PendingDiscardAckEntry,
  QueueItemKind,
  QueueItemRow,
  StorageUsage,
} from '../storage/localDb';
import type { MobileSecureStore } from '../storage/secureStore';
import { updateRequiredFromError } from './version';
import type {
  CapturedDeliveryBundle,
  LocalDeliveryEvent,
  LocalSignaturePayload,
} from './capture';
import { buildQueueSnapshot } from './session';
import {
  parseCloseSignalPayload,
  saveCloseSignalResult,
} from './closeSignal';

export interface SaveCapturedResult {
  saved: boolean;
  reason: 'ok' | 'storage_blocked' | 'sqlite_full';
  storage: StorageUsage;
}

export const SYNC_BACKOFF_SEQUENCE_MS = [15_000, 30_000, 60_000, 300_000] as const;

/**
 * Espera del reintento automático tras fallos transitorios consecutivos:
 * 15 s, 30 s, 60 s y después cada 5 min como máximo. Un reintento manual
 * reinicia el conteo.
 */
export function nextSyncBackoffDelayMs(consecutiveTransientFailures: number): number {
  const normalized = Number.isFinite(consecutiveTransientFailures)
    ? Math.max(0, Math.floor(consecutiveTransientFailures))
    : 0;
  if (normalized <= 1) return SYNC_BACKOFF_SEQUENCE_MS[0];
  if (normalized === 2) return SYNC_BACKOFF_SEQUENCE_MS[1];
  if (normalized === 3) return SYNC_BACKOFF_SEQUENCE_MS[2];
  return SYNC_BACKOFF_SEQUENCE_MS[3];
}

export interface SyncAckView {
  id: string;
  kind: QueueItemKind;
  syncedAt: string;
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

export interface DeliverySyncOutcome {
  attempted: number;
  batches: number;
  synced: string[];
  duplicates: string[];
  errors: Array<{ id: string; code: string; message: string }>;
  pending: number;
  /** Pendientes elegibles para la unidad publicada actual (para el reintento automático). */
  remainingEligible: number;
  offline: boolean;
  revoked: boolean;
  updateRequired: { minVersion: string; minBuild: number } | null;
  errorMessage: string | null;
  transientFailure: boolean;
  response: SyncResponse | null;
  resultsById: Record<string, EventSyncResult>;
  pointResultsById: Record<string, PointSyncResult>;
  closeSignalResultsById: Record<string, CloseSignalSyncResult>;
  discardAckResults: DiscardAckResult[];
  discardResults: DiscardApplyResult[];
  acks: SyncAckView[];
}

export interface SyncDeliveryDeps {
  db: LocalQueueDb;
  api: MobileApiClient;
  secureStore: MobileSecureStore;
  now?: () => Date;
  online: boolean;
}

interface SelectedEvent {
  item: QueueItemRow;
  payload: FieldDeliveryEventInput;
}

interface SelectedPoint {
  item: QueueItemRow;
  payload: PhonePointInput;
}

interface SelectedSignal {
  item: QueueItemRow;
  payload: CloseSignalInput;
}

interface SelectedAck {
  input: DiscardAckInput;
}

function isEmptyOutcome(outcome: DeliverySyncOutcome): boolean {
  return outcome.attempted === 0 && outcome.batches === 0;
}

async function reportQueueStatusSafely(
  api: MobileApiClient,
  token: string,
  db: LocalQueueDb,
): Promise<void> {
  if (typeof api.reportQueueStatus !== 'function') return;
  try {
    const counts = await db.getQueueCounts();
    const report = await db.buildQueueItemReports();
    const response = await api.reportQueueStatus(
      token,
      buildQueueSnapshot(counts, report.items),
    );
    const rejected = new Set(
      (response.queueReport?.rejected ?? []).map((entry) => entry.itemId.toLowerCase()),
    );
    await db.markQueueItemReplacementsReported(
      report.replacementsToMark.filter((id) => !rejected.has(id.toLowerCase())),
    );
  } catch {
    // El reporte es de cortesía; un fallo de red no revierte lo sincronizado.
  }
}

export async function syncDeliveryQueue(
  deps: SyncDeliveryDeps,
): Promise<DeliverySyncOutcome> {
  const nowFn = deps.now ?? (() => new Date());
  const token = await deps.secureStore.getCredential();
  const empty: DeliverySyncOutcome = {
    attempted: 0,
    batches: 0,
    synced: [],
    duplicates: [],
    errors: [],
    pending: 0,
    remainingEligible: 0,
    offline: false,
    revoked: false,
    updateRequired: null,
    errorMessage: null,
    transientFailure: false,
    response: null,
    resultsById: {},
    pointResultsById: {},
    closeSignalResultsById: {},
    discardAckResults: [],
    discardResults: [],
    acks: [],
  };
  if (!token) {
    return { ...empty, pending: (await deps.db.getQueueCounts()).total };
  }
  if (!deps.online) {
    const counts = await deps.db.getQueueCounts();
    return { ...empty, offline: true, pending: counts.total };
  }

  const routeCache = await deps.db.getRouteSheetCache();
  const allowedUnitId = routeCache?.unitId ?? null;
  const countRemainingEligible = async (): Promise<number> => {
    const remaining = await deps.db.listQueueItems();
    return remaining.filter(
      (item) =>
        item.status === 'pendiente' && (!allowedUnitId || item.unitId === allowedUnitId),
    ).length;
  };
  const buildQueueSnapshotNow = async (): Promise<{
    queue: SyncRequest['queue'];
    replacementsToMark: string[];
  }> => {
    const counts = await deps.db.getQueueCounts();
    const report = await deps.db.buildQueueItemReports();
    return {
      queue: buildQueueSnapshot(counts, report.items),
      replacementsToMark: report.replacementsToMark,
    };
  };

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

  const outcome = { ...empty };
  let pendingAcksRemoved = 0;
  const deliveredInstructions: DeliveredDiscardInstruction[] = [];
  let deliveredApplied = false;
  const applyDeliveredInstructions = async (): Promise<void> => {
    if (deliveredApplied || deliveredInstructions.length === 0) return;
    deliveredApplied = true;
    const applied = await deps.db.applyDiscardInstructions(deliveredInstructions, nowFn());
    outcome.discardResults.push(...applied);
    for (const result of applied) {
      if (result.warning) {
        outcome.errorMessage = outcome.errorMessage ?? result.warning;
      }
    }
  };

  while (true) {
    const deviceNowIso = nowFn().toISOString();
    const allItems = await deps.db.listQueueItems();
    const eligibleItems = allowedUnitId
      ? allItems.filter((item) => item.unitId === allowedUnitId)
      : allItems;
    const pendingEvents = eligibleItems.filter(
      (item) => item.kind === 'delivery_event' && item.status === 'pendiente',
    );
    const pendingPoints = eligibleItems.filter(
      (item) => item.kind === 'gps_point' && item.status === 'pendiente',
    );
    const pendingCloseSignals = eligibleItems.filter(
      (item) => item.kind === 'close_signal' && item.status === 'pendiente',
    );

    const selectedEvents: SelectedEvent[] = [];
    const signaturesById = new Map<string, SignatureInput>();
    for (const item of pendingEvents) {
      if (selectedEvents.length >= SYNC_MAX_EVENTS) break;
      const payload = parseDeliveryEventPayload(item);
      const parsedEvent = payload ? FieldDeliveryEventInputSchema.safeParse(payload) : null;
      if (!payload || !parsedEvent || !parsedEvent.success) {
        await deps.db.markQueueItemError(item.id, {
          code: 'SYNC_ITEM_INVALID_PAYLOAD',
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

    const selectedPoints: SelectedPoint[] = [];
    for (const item of pendingPoints) {
      if (selectedPoints.length >= SYNC_MAX_POINTS) break;
      const payload = parsePhonePointPayload(item);
      if (!payload) {
        await deps.db.markQueueItemError(item.id, {
          code: 'SYNC_ITEM_INVALID_PAYLOAD',
          message: 'El punto GPS guardado localmente no es válido.',
          attemptedAt: deviceNowIso,
        });
        continue;
      }
      selectedPoints.push({ item, payload });
    }

    const selectedSignals: SelectedSignal[] = [];
    for (const item of pendingCloseSignals) {
      if (selectedSignals.length >= SYNC_MAX_CLOSE_SIGNALS) break;
      const payload = parseCloseSignalPayload(item);
      const parsedSignal = payload ? CloseSignalInputSchema.safeParse(payload) : null;
      if (!payload || !parsedSignal || !parsedSignal.success) {
        await deps.db.markQueueItemError(item.id, {
          code: 'SYNC_ITEM_INVALID_PAYLOAD',
          message: 'La señal de cierre guardada localmente no es válida.',
          attemptedAt: deviceNowIso,
        });
        continue;
      }
      selectedSignals.push({ item, payload });
    }

    const selectedAcks: SelectedAck[] = [];
    const rawAcks = (await deps.db.getPendingDiscardAckEntries()) as PendingDiscardAckEntry[];
    for (const rawAck of rawAcks) {
      if (selectedAcks.length >= SYNC_MAX_DISCARD_ACKS) break;
      if (!rawAck || typeof rawAck !== 'object' || Array.isArray(rawAck)) {
        outcome.errorMessage =
          outcome.errorMessage ??
          'Hay un acuse de descarte local malformado; no se descartó ni olvidó.';
        continue;
      }
      const candidate: Record<string, unknown> = {
        instructionId: rawAck.instructionId,
        appliedCount: rawAck.appliedCount,
        remainingCount: rawAck.remainingCount,
        appliedAt: rawAck.appliedAt ?? deviceNowIso,
      };
      if (rawAck.itemId !== undefined) candidate.itemId = rawAck.itemId;
      if (rawAck.itemKind !== undefined) candidate.itemKind = rawAck.itemKind;
      const parsedAck = DiscardAckInputSchema.safeParse(candidate);
      if (!parsedAck.success) {
        // Un acuse malformado no se borra en silencio; se conserva local para
        // revisión/reintento y no se incluye en el lote hasta que sea válido.
        outcome.errorMessage =
          outcome.errorMessage ??
          'Hay un acuse de descarte local malformado; no se descartó ni olvidó.';
        continue;
      }
      selectedAcks.push({ input: parsedAck.data });
    }

    if (
      selectedEvents.length === 0 &&
      selectedPoints.length === 0 &&
      selectedSignals.length === 0 &&
      selectedAcks.length === 0
    ) {
      break;
    }

    const activeSignatures = new Map<string, SignatureInput>();
    for (const event of selectedEvents) {
      const signature = signaturesById.get(event.payload.signatureId);
      if (signature && !activeSignatures.has(signature.id)) {
        activeSignatures.set(signature.id, signature);
      }
    }

    const buildBody = (): SyncRequest => ({
      deviceNow: deviceNowIso,
      queue: buildQueueSnapshot({
        total: 0,
        pending: 0,
        error: 0,
        byType: { deliveries: 0, points: 0, closeSignals: 0 },
        oldestAt: null,
      }),
      signatures: [...activeSignatures.values()],
      events: selectedEvents.map((entry) => entry.payload),
      points: selectedPoints.map((entry) => entry.payload),
      closeSignals: selectedSignals.map((entry) => entry.payload),
      discardAcks: selectedAcks.map((entry) => entry.input),
    });

    // El conteo se toma en el momento de armar el lote (incluye los ítems que
    // viajan en este cuerpo). Si el lote excede 2 MiB se recorta por el final
    // y los elementos recortados permanecen pendientes para el siguiente lote.
    let replacementsToMark: string[] = [];
    let body = buildBody();
    {
      const snapshot = await buildQueueSnapshotNow();
      body.queue = snapshot.queue;
      replacementsToMark = snapshot.replacementsToMark;
    }
    let bodyBytes = utf8Length(JSON.stringify(body));
    let batchBlocked = false;
    while (bodyBytes > SYNC_BODY_MAX_BYTES) {
      const total =
        selectedEvents.length +
        selectedPoints.length +
        selectedSignals.length +
        selectedAcks.length;
      if (total <= 1) {
        const single =
          selectedPoints[0]?.item ??
          selectedEvents[0]?.item ??
          selectedSignals[0]?.item;
        if (single) {
          await deps.db.markQueueItemError(single.id, {
            code: 'PAYLOAD_TOO_LARGE',
            message: 'El elemento supera el máximo de 2 MiB del lote.',
            attemptedAt: deviceNowIso,
          });
          if (selectedPoints.length > 0) selectedPoints.pop();
          if (selectedEvents.length > 0) selectedEvents.pop();
          if (selectedSignals.length > 0) selectedSignals.pop();
        }
        if (selectedAcks.length === 1) {
          // Un acuse que solo no cabe en 2 MiB no se borra en silencio: se
          // conserva en local y se detiene este ciclo para no entrar en bucle.
          batchBlocked = true;
          selectedAcks.pop();
          outcome.errorMessage =
            outcome.errorMessage ??
            'El acuse de descarte supera el máximo de 2 MiB del lote y se conserva local.';
        }
        body = buildBody();
        {
          const snapshot = await buildQueueSnapshotNow();
          body.queue = snapshot.queue;
          replacementsToMark = snapshot.replacementsToMark;
        }
        bodyBytes = utf8Length(JSON.stringify(body));
        if (total <= 1 && bodyBytes > SYNC_BODY_MAX_BYTES) {
          selectedEvents.length = 0;
          selectedPoints.length = 0;
          selectedSignals.length = 0;
          selectedAcks.length = 0;
          break;
        }
        continue;
      }
      if (selectedPoints.length > 1) {
        selectedPoints.pop();
      } else if (selectedPoints.length === 1) {
        selectedPoints.pop();
      } else if (selectedEvents.length > 1) {
        selectedEvents.pop();
        for (const key of [...activeSignatures.keys()]) {
          if (!selectedEvents.some((entry) => entry.payload.signatureId === key)) {
            activeSignatures.delete(key);
          }
        }
      } else if (selectedEvents.length === 1) {
        selectedEvents.pop();
        activeSignatures.clear();
      } else if (selectedSignals.length > 0) {
        selectedSignals.pop();
      } else if (selectedAcks.length > 0) {
        selectedAcks.pop();
      }
      body = buildBody();
      {
        const snapshot = await buildQueueSnapshotNow();
        body.queue = snapshot.queue;
        replacementsToMark = snapshot.replacementsToMark;
      }
      bodyBytes = utf8Length(JSON.stringify(body));
    }
    if (
      selectedEvents.length === 0 &&
      selectedPoints.length === 0 &&
      selectedSignals.length === 0 &&
      selectedAcks.length === 0
    ) {
      if (batchBlocked) break;
      continue;
    }
    // Recalcular el snapshot con el cuerpo final y los conteos actuales.
    {
      const snapshot = await buildQueueSnapshotNow();
      body.queue = snapshot.queue;
      replacementsToMark = snapshot.replacementsToMark;
    }

    const selectedTotal =
      selectedEvents.length +
      selectedPoints.length +
      selectedSignals.length +
      selectedAcks.length;

    let response: SyncResponse;
    try {
      response = await deps.api.sync(token, body);
    } catch (error) {
      if (error instanceof MobileNetworkError) {
        for (const entry of [...selectedEvents, ...selectedPoints, ...selectedSignals]) {
          await deps.db.recordQueueItemAttempt(entry.item.id, deviceNowIso);
        }
        outcome.attempted += selectedTotal;
        outcome.offline = true;
        outcome.transientFailure = true;
        await applyDeliveredInstructions();
        outcome.pending = (await deps.db.getQueueCounts()).total;
        outcome.remainingEligible = await countRemainingEligible();
        return outcome;
      }
      if (error instanceof MobileApiError) {
        if (error.code === 'MOBILE_DEVICE_REVOKED') {
          outcome.attempted += selectedTotal;
          await applyDeliveredInstructions();
          outcome.pending = (await deps.db.getQueueCounts()).total;
          outcome.remainingEligible = await countRemainingEligible();
          outcome.revoked = true;
          outcome.errorMessage = error.message;
          return outcome;
        }
        if (error.code === 'APP_UPDATE_REQUIRED' || error.status === 426) {
          outcome.attempted += selectedTotal;
          await applyDeliveredInstructions();
          outcome.pending = (await deps.db.getQueueCounts()).total;
          outcome.remainingEligible = await countRemainingEligible();
          outcome.updateRequired = updateRequiredFromError(error);
          outcome.errorMessage = error.message;
          return outcome;
        }
        if (
          error.status >= 500 ||
          error.status === 429 ||
          error.code === 'RATE_LIMITED'
        ) {
          for (const entry of [...selectedEvents, ...selectedPoints, ...selectedSignals]) {
            await deps.db.recordQueueItemAttempt(entry.item.id, deviceNowIso);
          }
          outcome.attempted += selectedTotal;
          await applyDeliveredInstructions();
          outcome.pending = (await deps.db.getQueueCounts()).total;
          outcome.remainingEligible = await countRemainingEligible();
          outcome.errorMessage = error.message;
          outcome.transientFailure = true;
          return outcome;
        }
        const fieldKeys = Object.keys(error.fields ?? {});
        if (
          error.status === 400 &&
          error.code === 'VALIDATION_ERROR' &&
          fieldKeys.some((key) => key.startsWith('discardAcks'))
        ) {
          // El servidor rechazó el lote por un acuse malformado: no procesó
          // los elementos, así que se conservan pendientes y el acuse local.
          outcome.attempted += selectedTotal;
          outcome.pending = (await deps.db.getQueueCounts()).total;
          outcome.remainingEligible = await countRemainingEligible();
          outcome.errorMessage = error.message;
          break;
        }
        // Error de dominio del lote (validación/conflicto): es permanente para
        // los elementos enviados; se conservan en cola como error con motivo.
        for (const entry of selectedEvents) {
          await deps.db.markQueueItemError(entry.item.id, {
            code: error.code,
            message: error.message,
            attemptedAt: deviceNowIso,
          });
          outcome.errors.push({ id: entry.item.id, code: error.code, message: error.message });
        }
        for (const entry of selectedPoints) {
          await deps.db.markQueueItemError(entry.item.id, {
            code: error.code,
            message: error.message,
            attemptedAt: deviceNowIso,
          });
          outcome.errors.push({ id: entry.item.id, code: error.code, message: error.message });
        }
        for (const entry of selectedSignals) {
          await deps.db.markQueueItemError(entry.item.id, {
            code: error.code,
            message: error.message,
            attemptedAt: deviceNowIso,
          });
          outcome.errors.push({ id: entry.item.id, code: error.code, message: error.message });
        }
        outcome.attempted += selectedTotal;
        outcome.pending = (await deps.db.getQueueCounts()).total;
        outcome.errorMessage = error.message;
        // Los acuses no tienen estado de error por elemento: se conservan y se
        // corta el ciclo para no reenviar el mismo lote indefinidamente.
        if (selectedAcks.length > 0) break;
        continue;
      }
      throw error;
    }

    outcome.batches += 1;
    outcome.attempted += selectedTotal;
    outcome.response = response;
    const rejectedReplacements = new Set(
      (response.queueReport?.rejected ?? []).map((entry) => entry.itemId.toLowerCase()),
    );
    if (replacementsToMark.length > 0) {
      await deps.db.markQueueItemReplacementsReported(
        replacementsToMark.filter((id) => !rejectedReplacements.has(id.toLowerCase())),
      );
    }
    for (const rejection of response.queueReport?.rejected ?? []) {
      outcome.errorMessage = outcome.errorMessage ?? rejection.message;
    }
    for (const instruction of response.pendingDiscardInstructions ?? []) {
      deliveredInstructions.push(instruction);
    }
    const syncedAt = response.serverTime ?? deviceNowIso;
    let progressed = 0;

    const resultsByEvent = new Map(
      response.results.events.map((result) => [result.id.toLowerCase(), result]),
    );
    for (const entry of selectedEvents) {
      const result = resultsByEvent.get(entry.item.id.toLowerCase());
      if (!result) {
        await deps.db.recordQueueItemAttempt(entry.item.id, deviceNowIso);
        continue;
      }
      outcome.resultsById[entry.item.id] = result;
      if (result.status === 'sincronizado') {
        await deps.db.deleteQueueItem(entry.item.id);
        progressed += 1;
        if (result.duplicate) outcome.duplicates.push(entry.item.id);
        else outcome.synced.push(entry.item.id);
        outcome.acks.push({ id: entry.item.id, kind: 'delivery_event', syncedAt });
      } else {
        const code = result.code ?? 'SYNC_ERROR';
        const message = result.message ?? 'Error de sincronización.';
        await deps.db.markQueueItemError(entry.item.id, {
          code,
          message,
          attemptedAt: deviceNowIso,
        });
        progressed += 1;
        outcome.errors.push({ id: entry.item.id, code, message });
      }
    }

    const resultsByPoint = new Map(
      response.results.points.map((result) => [result.id.toLowerCase(), result]),
    );
    for (const entry of selectedPoints) {
      const result = resultsByPoint.get(entry.item.id.toLowerCase());
      if (!result) {
        await deps.db.recordQueueItemAttempt(entry.item.id, deviceNowIso);
        continue;
      }
      outcome.pointResultsById[entry.item.id] = result;
      if (result.status === 'sincronizado') {
        await deps.db.deleteQueueItem(entry.item.id);
        progressed += 1;
        if (result.duplicate) outcome.duplicates.push(entry.item.id);
        else outcome.synced.push(entry.item.id);
        outcome.acks.push({ id: entry.item.id, kind: 'gps_point', syncedAt });
      } else {
        const code = result.code ?? 'SYNC_ERROR';
        const message = result.message ?? 'Error de sincronización.';
        await deps.db.markQueueItemError(entry.item.id, {
          code,
          message,
          attemptedAt: deviceNowIso,
        });
        progressed += 1;
        outcome.errors.push({ id: entry.item.id, code, message });
      }
    }

    const resultsBySignal = new Map(
      response.results.closeSignals.map((result) => [result.id.toLowerCase(), result]),
    );
    for (const entry of selectedSignals) {
      const result = resultsBySignal.get(entry.item.id.toLowerCase());
      if (!result) {
        await deps.db.recordQueueItemAttempt(entry.item.id, deviceNowIso);
        continue;
      }
      outcome.closeSignalResultsById[entry.item.id] = result;
      if (result.status === 'aceptada') {
        await saveCloseSignalResult(deps.db, entry.payload.tripId, result);
        await deps.db.deleteQueueItem(entry.item.id);
        progressed += 1;
        if (result.duplicate) outcome.duplicates.push(entry.item.id);
        else outcome.synced.push(entry.item.id);
        outcome.acks.push({ id: entry.item.id, kind: 'close_signal', syncedAt });
      } else if (result.status === 'no_procede') {
        await saveCloseSignalResult(deps.db, entry.payload.tripId, result);
        await deps.db.deleteQueueItem(entry.item.id);
        progressed += 1;
      } else {
        const code = result.code ?? 'SYNC_ERROR';
        const message = result.message ?? 'Error de sincronización.';
        await deps.db.markQueueItemError(entry.item.id, {
          code,
          message,
          attemptedAt: deviceNowIso,
        });
        progressed += 1;
        outcome.errors.push({ id: entry.item.id, code, message });
      }
    }

    const resultsByAck = new Map(
      response.results.discardAcks.map((result) => [
        result.instructionId.toLowerCase(),
        result,
      ]),
    );
    const resolvedAckIds: string[] = [];
    for (const entry of selectedAcks) {
      const result = resultsByAck.get(entry.input.instructionId.toLowerCase());
      if (!result) continue;
      outcome.discardAckResults.push(result);
      if (result.applied) {
        resolvedAckIds.push(entry.input.instructionId);
      } else if (result.code) {
        outcome.errorMessage =
          outcome.errorMessage ??
          result.message ??
          `No se pudo confirmar el descarte: ${result.code}`;
      }
    }
    if (resolvedAckIds.length > 0) {
      await deps.db.removePendingDiscardAcks(resolvedAckIds);
      progressed += resolvedAckIds.length;
      pendingAcksRemoved += resolvedAckIds.length;
    }

    if (progressed === 0) break;
  }

  await applyDeliveredInstructions();

  outcome.pending = (await deps.db.getQueueCounts()).total;
  outcome.remainingEligible = await countRemainingEligible();
  if (outcome.batches > 0 || pendingAcksRemoved > 0 || outcome.discardResults.length > 0) {
    await reportQueueStatusSafely(deps.api, token, deps.db);
  }
  if (isEmptyOutcome(outcome)) {
    outcome.pending = (await deps.db.getQueueCounts()).total;
  }
  return outcome;
}

export async function retryDeliveryQueueItem(
  deps: SyncDeliveryDeps,
  itemId: string,
): Promise<DeliverySyncOutcome> {
  const now = (deps.now ?? (() => new Date()))();
  await deps.db.markQueueItemPending(itemId, now.toISOString());
  return syncDeliveryQueue({ ...deps, now: deps.now });
}
