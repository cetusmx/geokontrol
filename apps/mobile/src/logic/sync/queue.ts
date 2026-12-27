import {
  type DeliveredDiscardInstruction,
  type SyncResponse,
} from '@geokontrol/core';
import { MobileApiError, MobileNetworkError } from '../../api/client';
import { updateRequiredFromError } from '../version';
import {
  applySuccessfulSyncResponse,
  prepareSyncBatchBody,
  selectSyncBatch,
} from './batch.js';
import { reportQueueStatusSafely } from './transport.js';
import type {
  DeliverySyncOutcome,
  SyncDeliveryDeps,
} from './types.js';

export { SYNC_BACKOFF_SEQUENCE_MS, nextSyncBackoffDelayMs } from './transport.js';

function isEmptyOutcome(outcome: DeliverySyncOutcome): boolean {
  return outcome.attempted === 0 && outcome.batches === 0;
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

  const signatureCache = new Map<string, import('@geokontrol/core').SignatureInput | 'invalid' | null>();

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
    const selection = await selectSyncBatch(deps, {
      allowedUnitId,
      deviceNowIso,
      signatureCache,
    });
    if (selection.ackErrorMessage) {
      outcome.errorMessage = outcome.errorMessage ?? selection.ackErrorMessage;
    }
    const {
      selectedEvents,
      signaturesById,
      selectedPoints,
      selectedSignals,
      selectedAcks,
    } = selection;

    if (
      selectedEvents.length === 0 &&
      selectedPoints.length === 0 &&
      selectedSignals.length === 0 &&
      selectedAcks.length === 0
    ) {
      break;
    }

    const prepared = await prepareSyncBatchBody(deps, {
      deviceNowIso,
      selectedEvents,
      signaturesById,
      selectedPoints,
      selectedSignals,
      selectedAcks,
      outcome,
    });
    if (prepared.emptyAfterTrim) {
      if (prepared.batchBlocked) break;
      continue;
    }
    const body = prepared.body;
    const replacementsToMark = prepared.replacementsToMark;
    const selectedTotal = prepared.selectedTotal;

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
    const applied = await applySuccessfulSyncResponse(deps, {
      deviceNowIso,
      response,
      replacementsToMark,
      selectedEvents,
      selectedPoints,
      selectedSignals,
      selectedAcks,
      outcome,
      deliveredInstructions,
    });
    pendingAcksRemoved += applied.pendingAcksRemoved;
    if (applied.progressed === 0) break;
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
