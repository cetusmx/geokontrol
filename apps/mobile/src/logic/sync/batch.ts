import {
  CloseSignalInputSchema,
  DiscardAckInputSchema,
  FieldDeliveryEventInputSchema,
  SignatureInputSchema,
  SYNC_BODY_MAX_BYTES,
  SYNC_MAX_CLOSE_SIGNALS,
  SYNC_MAX_DISCARD_ACKS,
  SYNC_MAX_EVENTS,
  SYNC_MAX_POINTS,
  SYNC_MAX_SIGNATURES,
  type SignatureInput,
  type SyncRequest,
  type SyncResponse,
} from '@geokontrol/core';
import type {
  LocalQueueDb,
  PendingDiscardAckEntry,
} from '../../storage/localDb';
import type { LocalSignaturePayload } from '../capture';
import { buildQueueSnapshot } from '../session';
import { parseCloseSignalPayload, saveCloseSignalResult } from '../closeSignal';
import {
  parseDeliveryEventPayload,
  parsePhonePointPayload,
} from './localCapture';
import {
  utf8Length,
  type DeliverySyncOutcome,
  type SelectedAck,
  type SelectedEvent,
  type SelectedPoint,
  type SelectedSignal,
  type SyncDeliveryDeps,
} from './types';

export interface SelectSyncBatchResult {
  selectedEvents: SelectedEvent[];
  signaturesById: Map<string, SignatureInput>;
  selectedPoints: SelectedPoint[];
  selectedSignals: SelectedSignal[];
  selectedAcks: SelectedAck[];
  ackErrorMessage: string | null;
}

export async function selectSyncBatch(
  deps: SyncDeliveryDeps,
  options: {
    allowedUnitId: string | null;
    deviceNowIso: string;
    signatureCache: Map<string, SignatureInput | 'invalid' | null>;
  },
): Promise<SelectSyncBatchResult> {
  const { allowedUnitId, deviceNowIso, signatureCache } = options;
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
  let ackErrorMessage: string | null = null;
  const rawAcks = (await deps.db.getPendingDiscardAckEntries()) as PendingDiscardAckEntry[];
  for (const rawAck of rawAcks) {
    if (selectedAcks.length >= SYNC_MAX_DISCARD_ACKS) break;
    if (!rawAck || typeof rawAck !== 'object' || Array.isArray(rawAck)) {
      ackErrorMessage =
        ackErrorMessage ??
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
      ackErrorMessage =
        ackErrorMessage ??
        'Hay un acuse de descarte local malformado; no se descartó ni olvidó.';
      continue;
    }
    selectedAcks.push({ input: parsedAck.data });
  }

  return {
    selectedEvents,
    signaturesById,
    selectedPoints,
    selectedSignals,
    selectedAcks,
    ackErrorMessage,
  };
}

async function buildQueueSnapshotNow(db: LocalQueueDb): Promise<{
  queue: SyncRequest['queue'];
  replacementsToMark: string[];
}> {
  const counts = await db.getQueueCounts();
  const report = await db.buildQueueItemReports();
  return {
    queue: buildQueueSnapshot(counts, report.items),
    replacementsToMark: report.replacementsToMark,
  };
}

export interface PreparedSyncBatch {
  emptyAfterTrim: boolean;
  batchBlocked: boolean;
  body: SyncRequest;
  replacementsToMark: string[];
  selectedTotal: number;
}

export async function prepareSyncBatchBody(
  deps: SyncDeliveryDeps,
  input: {
    deviceNowIso: string;
    selectedEvents: SelectedEvent[];
    signaturesById: Map<string, SignatureInput>;
    selectedPoints: SelectedPoint[];
    selectedSignals: SelectedSignal[];
    selectedAcks: SelectedAck[];
    outcome: DeliverySyncOutcome;
  },
): Promise<PreparedSyncBatch> {
  const {
    deviceNowIso,
    selectedEvents,
    signaturesById,
    selectedPoints,
    selectedSignals,
    selectedAcks,
    outcome,
  } = input;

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
    const snapshot = await buildQueueSnapshotNow(deps.db);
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
        const snapshot = await buildQueueSnapshotNow(deps.db);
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
      const snapshot = await buildQueueSnapshotNow(deps.db);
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
    return {
      emptyAfterTrim: true,
      batchBlocked,
      body,
      replacementsToMark,
      selectedTotal: 0,
    };
  }
  // Recalcular el snapshot con el cuerpo final y los conteos actuales.
  {
    const snapshot = await buildQueueSnapshotNow(deps.db);
    body.queue = snapshot.queue;
    replacementsToMark = snapshot.replacementsToMark;
  }
  const selectedTotal =
    selectedEvents.length +
    selectedPoints.length +
    selectedSignals.length +
    selectedAcks.length;
  return {
    emptyAfterTrim: false,
    batchBlocked,
    body,
    replacementsToMark,
    selectedTotal,
  };
}

export async function applySuccessfulSyncResponse(
  deps: SyncDeliveryDeps,
  input: {
    deviceNowIso: string;
    response: SyncResponse;
    replacementsToMark: string[];
    selectedEvents: SelectedEvent[];
    selectedPoints: SelectedPoint[];
    selectedSignals: SelectedSignal[];
    selectedAcks: SelectedAck[];
    outcome: DeliverySyncOutcome;
    deliveredInstructions: Array<import('@geokontrol/core').DeliveredDiscardInstruction>;
  },
): Promise<{ progressed: number; pendingAcksRemoved: number }> {
  const {
    deviceNowIso,
    response,
    replacementsToMark,
    selectedEvents,
    selectedPoints,
    selectedSignals,
    selectedAcks,
    outcome,
    deliveredInstructions,
  } = input;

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
      try {
        const localSignature = await deps.db.getLocalSignature(entry.payload.signatureId);
        await deps.db.saveSyncedDeliveryEvent({
          eventId: entry.payload.id,
          orderId: entry.payload.orderId,
          tripId: entry.payload.tripId,
          signatureId: entry.payload.signatureId,
          payloadJson: JSON.stringify(entry.payload),
          signaturePayloadJson: localSignature?.payloadJson ?? null,
          signatureCapturedAt: localSignature?.createdAt ?? null,
          syncedAt,
        });
      } catch {
        // La proyección local es una caché de lectura; un fallo al guardarla
        // no revierte ni bloquea el evento ya confirmado por el servidor.
      }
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
  let pendingAcksRemoved = 0;
  if (resolvedAckIds.length > 0) {
    await deps.db.removePendingDiscardAcks(resolvedAckIds);
    progressed += resolvedAckIds.length;
    pendingAcksRemoved += resolvedAckIds.length;
  }
  return { progressed, pendingAcksRemoved };
}
