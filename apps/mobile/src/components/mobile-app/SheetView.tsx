import { View } from 'react-native';
import type {
  CloseSignalSyncResult,
  MobileRouteSheet,
} from '@geokontrol/core';
import type { RefreshOutcome } from '../../logic/session';
import type { GpsCaptureSnapshot } from '../../logic/gps';
import type { QueueCounts, QueueItemRow, StorageUsage } from '../../storage/localDb';
import { RouteSheetScreen } from '../RouteSheetScreen';
import { MobileNoTripScreen, MobileRevokedScreen } from './BootScreens';
import {
  pendingCloseSignalForTrip,
  type LocalOrderEventState,
} from './state';
import { styles } from './styles';

export function MobileSheetView({
  outcome,
  routeSheet,
  online,
  counts,
  storage,
  syncErrorMessage,
  storageErrorMessage,
  gpsSnapshot,
  items,
  closeSignalResults,
  orderEvents,
  onOpenGpsSettings,
  onSignalClose,
  onRetryCloseSignal,
  onRetry,
  onOpenQueue,
  onCaptureOrder,
  onViewEvent,
  onRelink,
}: {
  outcome: RefreshOutcome;
  routeSheet: MobileRouteSheet;
  online: boolean;
  counts: QueueCounts;
  storage: StorageUsage;
  syncErrorMessage: string | null;
  storageErrorMessage: string | null;
  gpsSnapshot: GpsCaptureSnapshot;
  items: QueueItemRow[];
  closeSignalResults: Record<string, CloseSignalSyncResult | null>;
  orderEvents: Record<string, LocalOrderEventState>;
  onOpenGpsSettings: () => void;
  onSignalClose: () => Promise<{ saved: boolean; errorMessage?: string }>;
  onRetryCloseSignal: (id: string) => void;
  onRetry: () => void;
  onOpenQueue: () => void;
  onCaptureOrder: (
    stop: MobileRouteSheet['stops'][number],
    order: MobileRouteSheet['stops'][number]['orders'][number],
  ) => void;
  onViewEvent: (orderId: string) => void;
  onRelink: () => void;
}) {
  if (outcome.revoked) {
    return <MobileRevokedScreen pendingCount={counts.total} onRelink={onRelink} />;
  }
  if (outcome.noTrip) {
    return <MobileNoTripScreen onRelink={onRelink} />;
  }
  const currentTripId = routeSheet.trip.id;
  const closeSignalPending = pendingCloseSignalForTrip(items, currentTripId);
  return (
    <View style={styles.flex}>
      <RouteSheetScreen
        routeSheet={routeSheet}
        sheetRevision={outcome.sheetRevision}
        online={online}
        counts={counts}
        storage={storage}
        updateRequired={outcome.updateRequired}
        errorMessage={outcome.errorMessage}
        syncErrorMessage={syncErrorMessage}
        storageErrorMessage={storageErrorMessage}
        gpsState={gpsSnapshot.state}
        gpsLastAccuracyM={gpsSnapshot.lastAccuracyM}
        gpsLastHasFix={gpsSnapshot.lastHasFix}
        gpsStorageBlocked={gpsSnapshot.storageBlocked}
        onOpenGpsSettings={onOpenGpsSettings}
        closeSignalPending={closeSignalPending}
        closeSignalResult={closeSignalResults[currentTripId] ?? null}
        onSignalClose={onSignalClose}
        onRetryCloseSignal={onRetryCloseSignal}
        onRetry={onRetry}
        onOpenQueue={onOpenQueue}
        deliveryEventsByOrder={Object.fromEntries(
          Object.entries(orderEvents).map(([orderId, state]) => [
            orderId,
            { status: state.status, errorMessage: state.errorMessage },
          ]),
        )}
        onCaptureOrder={onCaptureOrder}
        onViewEvent={onViewEvent}
      />
    </View>
  );
}
