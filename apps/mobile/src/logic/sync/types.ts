import type {
  CloseSignalInput,
  CloseSignalSyncResult,
  DiscardAckInput,
  DiscardAckResult,
  EventSyncResult,
  FieldDeliveryEventInput,
  PhonePointInput,
  PointSyncResult,
  SyncResponse,
} from '@geokontrol/core';
import type { MobileApiClient } from '../../api/client';
import type {
  DiscardApplyResult,
  LocalQueueDb,
  QueueItemKind,
  QueueItemRow,
  StorageUsage,
} from '../../storage/localDb';
import type { MobileSecureStore } from '../../storage/secureStore';

export interface SaveCapturedResult {
  saved: boolean;
  reason: 'ok' | 'storage_blocked' | 'sqlite_full';
  storage: StorageUsage;
}

export interface SyncAckView {
  id: string;
  kind: QueueItemKind;
  syncedAt: string;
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

export interface SelectedEvent {
  item: QueueItemRow;
  payload: FieldDeliveryEventInput;
}

export interface SelectedPoint {
  item: QueueItemRow;
  payload: PhonePointInput;
}

export interface SelectedSignal {
  item: QueueItemRow;
  payload: CloseSignalInput;
}

export interface SelectedAck {
  input: DiscardAckInput;
}

export function utf8Length(value: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(value).length;
  }
  return value.length;
}
