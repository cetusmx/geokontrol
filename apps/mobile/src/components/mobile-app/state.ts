import type { MutableRefObject } from 'react';
import type {
  EventSyncResult,
  MobileRouteSheet,
  MobileStop,
  MobileStopOrder,
  SignatureInput,
} from '@geokontrol/core';
import type { MobileApiClient } from '../../api/client';
import type {
  LocalQueueDb,
  QueueCounts,
  QueueItemRow,
  StorageUsage,
  SyncedDeliveryEventRow,
} from '../../storage/localDb';
import type { MobileSecureStore } from '../../storage/secureStore';
import type { RefreshOutcome } from '../../logic/session';
import type { LocalDeliveryEvent, LocalSignaturePayload } from '../../logic/capture';
import { localEventFromQueueItem } from '../../logic/sync';
import type { GpsCaptureSnapshot, GpsProvider } from '../../logic/gps';
import type { OrderDeliveryEventStatus } from '../RouteSheetScreen';

export interface LocalOrderEventState extends OrderDeliveryEventStatus {
  event: LocalDeliveryEvent;
  erpFolio: string;
  signature: SignatureInput | null;
}

export type ScreenName =
  | 'boot'
  | 'pairing'
  | 'sheet'
  | 'queue'
  | 'revoked'
  | 'no-trip'
  | 'offline-empty'
  | 'capture'
  | 'event';

export interface MobileAppProps {
  api?: MobileApiClient;
  secureStore?: MobileSecureStore;
  db?: LocalQueueDb;
  online?: boolean;
  now?: () => Date;
  onOpenSettings?: () => void;
  gpsProvider?: GpsProvider;
}

export interface CaptureTarget {
  stop: MobileStop;
  order: MobileStopOrder;
}

export type RouteSheetRef = MutableRefObject<RefreshOutcome['routeSheet']>;
export type RunSyncRef = MutableRefObject<
  | ((databaseArg?: LocalQueueDb, options?: { manual?: boolean }) => Promise<void>)
  | null
>;
export type CredentialRef = MutableRefObject<boolean>;
export type OnlineRef = MutableRefObject<boolean>;

export const EMPTY_COUNTS: QueueCounts = {
  total: 0,
  pending: 0,
  error: 0,
  byType: { deliveries: 0, points: 0, closeSignals: 0 },
  oldestAt: null,
};

export const EMPTY_STORAGE: StorageUsage = {
  usedBytes: 0,
  budgetBytes: 20_971_520,
  percentage: 0,
  warning: false,
  blocked: false,
};

export const EMPTY_GPS_SNAPSHOT: GpsCaptureSnapshot = {
  state: 'en_pausa',
  activeTripId: null,
  lastAccuracyM: null,
  lastHasFix: null,
  lastCapturedAt: null,
  storageBlocked: false,
};

export function buildLocalSignatures(
  rows: Array<{ id: string; payloadJson: string; createdAt: string }>,
): Map<string, SignatureInput> {
  const signatures = new Map<string, SignatureInput>();
  for (const row of rows) {
    try {
      const payload = JSON.parse(row.payloadJson) as LocalSignaturePayload;
      signatures.set(row.id, {
        id: row.id,
        capturedAt: row.createdAt,
        viewBoxWidth: payload.viewBoxWidth,
        viewBoxHeight: payload.viewBoxHeight,
        strokes: payload.strokes,
      });
    } catch {
      // Una firma local corrupta se ignora; el ítem queda en error al sincronizar.
    }
  }
  return signatures;
}

export function buildOrderEventsFromQueue(
  prev: Record<string, LocalOrderEventState>,
  items: QueueItemRow[],
  signatures: Map<string, SignatureInput>,
  syncedEvents: SyncedDeliveryEventRow[] = [],
): Record<string, LocalOrderEventState> {
  const next: Record<string, LocalOrderEventState> = {};
  for (const [orderId, state] of Object.entries(prev)) {
    const stillQueued = items.some((item) => item.id === state.event.id);
    if (state.status === 'sincronizado' || stillQueued) {
      next[orderId] = state;
    }
  }
  for (const item of items) {
    if (item.kind !== 'delivery_event') continue;
    const event = localEventFromQueueItem(item);
    if (!event) continue;
    const existing = next[event.orderId] ?? prev[event.orderId];
    next[event.orderId] = {
      event,
      erpFolio: existing?.erpFolio ?? event.orderId.slice(0, 8),
      signature: existing?.signature ?? signatures.get(event.signatureId) ?? null,
      status: item.status === 'error' ? 'error' : 'pendiente',
      errorMessage: item.errorMessage,
    };
  }
  for (const row of syncedEvents) {
    const event = localEventFromQueueItem({
      id: row.eventId,
      kind: 'delivery_event',
      tripId: row.tripId,
      unitId: '',
      payloadJson: row.payloadJson,
      status: 'pendiente',
      errorCode: null,
      errorMessage: null,
      attempts: 0,
      capturedAt: row.syncedAt,
      lastAttemptAt: null,
    });
    if (!event || next[event.orderId]) continue;
    let signature: SignatureInput | null = null;
    if (row.signaturePayloadJson) {
      try {
        const payload = JSON.parse(row.signaturePayloadJson) as LocalSignaturePayload;
        signature = {
          id: row.signatureId,
          capturedAt: row.signatureCapturedAt ?? event.occurredAt,
          viewBoxWidth: payload.viewBoxWidth,
          viewBoxHeight: payload.viewBoxHeight,
          strokes: payload.strokes,
        };
      } catch {
        signature = null;
      }
    }
    next[event.orderId] = {
      event,
      erpFolio: event.orderId.slice(0, 8),
      signature,
      status: 'sincronizado',
      errorMessage: null,
    };
  }
  return next;
}

export function applySyncResultsToOrderEvents(
  prev: Record<string, LocalOrderEventState>,
  resultsById: Record<string, EventSyncResult>,
): Record<string, LocalOrderEventState> {
  const next = { ...prev };
  for (const orderId of Object.keys(next)) {
    const state = next[orderId]!;
    const itemResult = resultsById[state.event.id];
    if (!itemResult) continue;
    if (itemResult.status === 'sincronizado') {
      next[orderId] = { ...state, status: 'sincronizado', errorMessage: null };
    } else {
      next[orderId] = {
        ...state,
        status: 'error',
        errorMessage: itemResult.message ?? 'Error de sincronización.',
      };
    }
  }
  return next;
}

export function applyTripStateToOutcome(
  prev: RefreshOutcome | null,
  tripState:
    | {
        tripId?: string;
        sheetState: MobileRouteSheet['sheetState'];
        canCaptureDeliveries: boolean;
        canCaptureGps: boolean;
        canSignalClose: boolean;
        status: MobileRouteSheet['trip']['status'];
        operator: MobileRouteSheet['trip']['operator'];
      }
    | null
    | undefined,
  sheetRevision: string | null | undefined,
): RefreshOutcome | null {
  if (!tripState) return prev;
  if (!prev?.routeSheet) return prev;
  return {
    ...prev,
    sheetRevision: sheetRevision ?? prev.sheetRevision,
    routeSheet: {
      ...prev.routeSheet,
      sheetState: tripState.sheetState,
      canCaptureDeliveries: tripState.canCaptureDeliveries,
      canCaptureGps: tripState.canCaptureGps,
      canSignalClose: tripState.canSignalClose,
      trip: {
        ...prev.routeSheet.trip,
        status: tripState.status,
        operator: tripState.operator,
      },
    },
  };
}

export function pendingCloseSignalForTrip(
  items: QueueItemRow[],
  tripId: string,
): {
  id: string;
  capturedAt: string;
  status: 'pendiente' | 'error';
  errorMessage: string | null;
  errorCode: string | null;
} | null {
  const row = items.find(
    (item) => item.kind === 'close_signal' && item.tripId === tripId,
  );
  return row
    ? {
        id: row.id,
        capturedAt: row.capturedAt,
        status: row.status,
        errorMessage: row.errorMessage,
        errorCode: row.errorCode,
      }
    : null;
}

export function orderFoliosFromRouteSheet(
  routeSheet: MobileRouteSheet,
): Map<string, string> {
  const folios = new Map<string, string>();
  for (const stop of routeSheet.stops) {
    for (const order of stop.orders) folios.set(order.id, order.erpFolio);
  }
  return folios;
}

export function orderFolioForOrder(
  routeSheet: MobileRouteSheet | null,
  orderId: string,
  fallback: string,
): string {
  for (const stop of routeSheet?.stops ?? []) {
    for (const order of stop.orders) {
      if (order.id === orderId) return order.erpFolio;
    }
  }
  return fallback;
}
