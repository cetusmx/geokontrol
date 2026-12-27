import type { CloseSignalSyncResult, MobileRouteSheet } from '@geokontrol/core';
import type {
  DiscardAuditRow,
  QueueCounts,
  QueueItemRow,
  StorageUsage,
} from '../../storage/localDb';
import type { SyncAckView } from '../../logic/sync';
import { QueueScreen } from '../QueueScreen';

export function MobileQueueView({
  online,
  counts,
  storage,
  items,
  discardAudit,
  routeSheet,
  onBack,
  onRetryAll,
  onRetryItem,
  syncing,
  acks,
  closeSignalResult,
}: {
  online: boolean;
  counts: QueueCounts;
  storage: StorageUsage;
  items: QueueItemRow[];
  discardAudit: DiscardAuditRow[];
  routeSheet: MobileRouteSheet | null;
  onBack: () => void;
  onRetryAll: () => void;
  onRetryItem: (id: string) => void;
  syncing: boolean;
  acks: SyncAckView[];
  closeSignalResult: CloseSignalSyncResult | null;
}) {
  const orderFolios: Record<string, string> = {};
  for (const stop of routeSheet?.stops ?? []) {
    for (const order of stop.orders) orderFolios[order.id] = order.erpFolio;
  }
  return (
    <QueueScreen
      online={online}
      counts={counts}
      storage={storage}
      items={items}
      discardAudit={discardAudit}
      onBack={onBack}
      onRetryAll={onRetryAll}
      onRetryItem={onRetryItem}
      syncing={syncing}
      acks={acks}
      orderFolios={orderFolios}
      closeSignalResult={closeSignalResult}
    />
  );
}
