import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import type { MobileStop, MobileStopOrder, SignatureInput } from '@geokontrol/core';
import { MobileApiClient, currentMobileAppInfo } from '../api/client';
import { createExpoSqliteAdapter } from '../storage/expoSqliteAdapter';
import { LocalQueueDb, type QueueCounts, type QueueItemRow, type StorageUsage } from '../storage/localDb';
import { createMobileSecureStore, type MobileSecureStore } from '../storage/secureStore';
import {
  markDeviceRevoked,
  refreshMobileSession,
  redeemAndStore,
  type RefreshOutcome,
} from '../logic/session';
import type {
  CaptureDraft,
  CapturedDeliveryBundle,
  LocalDeliveryEvent,
  LocalSignaturePayload,
} from '../logic/capture';
import {
  localEventFromQueueItem,
  saveCapturedDeliveryLocally,
  syncDeliveryQueue,
} from '../logic/sync';
import { colors } from '../ui/theme';
import { PairingScreen } from './PairingScreen';
import { RouteSheetScreen, type OrderDeliveryEventStatus } from './RouteSheetScreen';
import { QueueScreen } from './QueueScreen';
import { DeliveryCaptureSheet } from './DeliveryCaptureSheet';
import { ImmutableEventCard } from './ImmutableEventCard';
import { NoTripState, RevokedBanner, UpdateRequiredBanner } from './SessionBanners';

interface LocalOrderEventState extends OrderDeliveryEventStatus {
  event: LocalDeliveryEvent;
  erpFolio: string;
  signature: SignatureInput | null;
}

const EMPTY_COUNTS: QueueCounts = {
  total: 0,
  pending: 0,
  error: 0,
  byType: { deliveries: 0, points: 0, closeSignals: 0 },
  oldestAt: null,
};

const EMPTY_STORAGE: StorageUsage = {
  usedBytes: 0,
  budgetBytes: 20_971_520,
  percentage: 0,
  warning: false,
  blocked: false,
};

export interface MobileAppProps {
  api?: MobileApiClient;
  secureStore?: MobileSecureStore;
  db?: LocalQueueDb;
  online?: boolean;
  now?: () => Date;
  onOpenSettings?: () => void;
}

export function MobileApp({
  api: apiProp,
  secureStore: secureProp,
  db: dbProp,
  online: onlineProp,
  now,
  onOpenSettings,
}: MobileAppProps) {
  const [api] = useState(() => apiProp ?? new MobileApiClient());
  const [secureStore] = useState(() => secureProp ?? createMobileSecureStore());
  const [db, setDb] = useState<LocalQueueDb | null>(dbProp ?? null);
  const [ready, setReady] = useState(false);
  const [online, setOnline] = useState(onlineProp ?? true);
  const [screen, setScreen] = useState<
    | 'boot'
    | 'pairing'
    | 'sheet'
    | 'queue'
    | 'revoked'
    | 'no-trip'
    | 'offline-empty'
    | 'capture'
    | 'event'
  >('boot');
  const [outcome, setOutcome] = useState<RefreshOutcome | null>(null);
  const [counts, setCounts] = useState<QueueCounts>(EMPTY_COUNTS);
  const [storage, setStorage] = useState<StorageUsage>(EMPTY_STORAGE);
  const [items, setItems] = useState<QueueItemRow[]>([]);
  const [bootError, setBootError] = useState<string | null>(null);
  const [orderEvents, setOrderEvents] = useState<Record<string, LocalOrderEventState>>({});
  const [captureTarget, setCaptureTarget] = useState<{
    stop: MobileStop;
    order: MobileStopOrder;
  } | null>(null);
  const [eventOrderIds, setEventOrderIds] = useState<string[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [syncErrorMessage, setSyncErrorMessage] = useState<string | null>(null);
  const syncPromiseRef = useRef<Promise<void> | null>(null);
  const previousOnlineRef = useRef(onlineProp ?? true);

  useEffect(() => {
    if (onlineProp !== undefined) {
      setOnline(onlineProp);
      return;
    }
    const unsubscribe = NetInfo.addEventListener((state) => {
      setOnline(Boolean(state.isConnected && state.isInternetReachable !== false));
    });
    return () => unsubscribe();
  }, [onlineProp]);

  const refreshLocal = useCallback(
    async (database: LocalQueueDb) => {
      const [nextCounts, nextStorage, nextItems, nextSignatures] = await Promise.all([
        database.getQueueCounts(),
        database.getStorageUsage(),
        database.listQueueItems(),
        database.listLocalSignatures(),
      ]);
      setCounts(nextCounts);
      setStorage(nextStorage);
      setItems(nextItems);
      const signatures = new Map<string, SignatureInput>();
      for (const row of nextSignatures) {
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
      setOrderEvents((prev) => {
        const next: Record<string, LocalOrderEventState> = {};
        for (const [orderId, state] of Object.entries(prev)) {
          const stillQueued = nextItems.some((item) => item.id === state.event.id);
          if (state.status === 'sincronizado' || stillQueued) {
            next[orderId] = state;
          }
        }
        for (const item of nextItems) {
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
        return next;
      });
    },
    [],
  );

  const runSync = useCallback(
    async (databaseArg?: LocalQueueDb) => {
      if (syncPromiseRef.current) return syncPromiseRef.current;
      const database = databaseArg ?? db;
      if (!database) return;
      const task = (async () => {
        setSyncing(true);
        try {
          const result = await syncDeliveryQueue({
            db: database,
            api,
            secureStore,
            now,
            online,
          });
          setSyncErrorMessage(result.errorMessage);
          if (result.revoked) {
            await markDeviceRevoked({ db: database, secureStore });
            setScreen('revoked');
          } else if (result.updateRequired) {
            setOutcome((prev) =>
              prev ? { ...prev, updateRequired: result.updateRequired } : prev,
            );
          }
          const tripState = result.response?.tripState;
          if (tripState) {
            setOutcome((prev) =>
              prev?.routeSheet
                ? {
                    ...prev,
                    sheetRevision: result.response?.sheetRevision ?? prev.sheetRevision,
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
                  }
                : prev,
            );
          }
          if (result.attempted > 0) {
            setOrderEvents((prev) => {
              const next = { ...prev };
              for (const orderId of Object.keys(next)) {
                const state = next[orderId]!;
                const itemResult = result.resultsById[state.event.id];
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
            });
          }
          await refreshLocal(database);
        } finally {
          setSyncing(false);
        }
      })();
      const guarded = task.finally(() => {
        syncPromiseRef.current = null;
      });
      syncPromiseRef.current = guarded;
      return guarded;
    },
    [api, db, now, online, refreshLocal, secureStore],
  );

  const refreshFromServer = useCallback(
    async (
      database: LocalQueueDb,
      store: MobileSecureStore,
      isOnline: boolean,
    ): Promise<RefreshOutcome> => {
      const result = await refreshMobileSession(
        {
          api,
          secureStore: store,
          db: database,
          now,
          deviceModel: currentMobileAppInfo().deviceModel,
          osVersion: currentMobileAppInfo().osVersion,
        },
        { online: isOnline },
      );
      setOutcome(result);
      await refreshLocal(database);
      if (result.revoked) setScreen('revoked');
      else if (result.noTrip) setScreen('no-trip');
      else if (result.routeSheet) setScreen('sheet');
      else if (!isOnline) setScreen('offline-empty');
      else if (await store.getCredential()) setScreen('offline-empty');
      else setScreen('pairing');
      return result;
    },
    [api, now, refreshLocal],
  );

  useEffect(() => {
    const wasOnline = previousOnlineRef.current;
    previousOnlineRef.current = online;
    if (!ready || !db || wasOnline || !online) return;
    void (async () => {
      const result = await refreshFromServer(db, secureStore, true);
      if (result.routeSheet) await runSync(db);
    })();
  }, [online, ready, db, secureStore, refreshFromServer, runSync]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const database = dbProp ?? new LocalQueueDb(await createExpoSqliteAdapter());
        await database.initialize();
        if (!active) return;
        setDb(database);
        await refreshLocal(database);
        const credential = await secureStore.getCredential();
        const revokedFlag = (await database.getMeta('device_revoked')) === '1';
        if (!credential && revokedFlag) {
          setScreen('revoked');
          setOutcome(null);
          setReady(true);
          return;
        }
        if (!credential) {
          setScreen('pairing');
          setReady(true);
          return;
        }
        const result = await refreshFromServer(database, secureStore, onlineProp ?? online);
        if (!active) return;
        if (!result.routeSheet && !result.revoked && !result.noTrip) {
          setScreen('offline-empty');
        } else if (result.routeSheet && (onlineProp ?? online)) {
          await runSync(database);
        }
      } catch (error) {
        if (!active) return;
        setBootError(
          error instanceof Error ? error.message : 'No se pudo iniciar el almacenamiento local.',
        );
      } finally {
        if (active) setReady(true);
      }
    })();
    return () => {
      active = false;
    };
    // Solo al montar; los refrescos posteriores los disparan las acciones.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRedeem = useCallback(
    async (code: string) => {
      if (!db) throw new Error('Almacenamiento local no disponible.');
      const result = await redeemAndStore(
        {
          api,
          secureStore,
          db,
          now,
          deviceModel: currentMobileAppInfo().deviceModel,
          osVersion: currentMobileAppInfo().osVersion,
        },
        code,
      );
      await refreshLocal(db);
      setOutcome({
        routeSheet: result.routeSheet,
        sheetRevision: result.sheetRevision,
        pendingDiscardInstructions: [],
        revoked: false,
        updateRequired: null,
        noTrip: false,
        offline: false,
        errorMessage: null,
      });
      setScreen('sheet');
    },
    [api, db, now, refreshLocal, secureStore],
  );

  const handleSaveCapture = useCallback(
    async (
      bundle: CapturedDeliveryBundle,
      _draft: CaptureDraft,
    ): Promise<{ saved: boolean; errorMessage?: string }> => {
      if (!db) {
        return { saved: false, errorMessage: 'Almacenamiento local no disponible.' };
      }
      const routeSheet = outcome?.routeSheet;
      if (!routeSheet) {
        return { saved: false, errorMessage: 'No hay hoja de ruta publicada.' };
      }
      const saveResult = await saveCapturedDeliveryLocally(db, {
        unitId: routeSheet.trip.unit.id,
        bundle,
      });
      if (!saveResult.saved) {
        return {
          saved: false,
          errorMessage:
            saveResult.reason === 'sqlite_full'
              ? 'Sin espacio en este teléfono. Conserva el borrador y libera espacio antes de guardar.'
              : 'Sin espacio local para guardar. Conserva el borrador y sincroniza o libera espacio antes de guardar.',
        };
      }
      const folios = new Map<string, string>();
      for (const stop of routeSheet.stops) {
        for (const order of stop.orders) folios.set(order.id, order.erpFolio);
      }
      setOrderEvents((prev) => {
        const next = { ...prev };
        for (const event of bundle.events) {
          next[event.orderId] = {
            event,
            erpFolio:
              folios.get(event.orderId) ??
              captureTarget?.order.erpFolio ??
              event.orderId.slice(0, 8),
            signature: bundle.signature,
            status: 'pendiente',
            errorMessage: null,
          };
        }
        return next;
      });
      setEventOrderIds(bundle.events.map((event) => event.orderId));
      setCaptureTarget(null);
      setScreen('event');
      await refreshLocal(db);
      if (online) await runSync(db);
      return { saved: true };
    },
    [captureTarget, db, online, outcome, refreshLocal, runSync],
  );

  const handleRetryAll = useCallback(async () => {
    if (!db) return;
    const list = await db.listQueueItems();
    for (const item of list) {
      if (item.status === 'error' && item.kind === 'delivery_event') {
        await db.markQueueItemPending(item.id);
      }
    }
    await runSync(db);
  }, [db, runSync]);

  const handleRetryItem = useCallback(
    async (itemId: string) => {
      if (!db) return;
      await db.markQueueItemPending(itemId);
      await runSync(db);
    },
    [db, runSync],
  );

  if (!ready || (screen === 'boot' && !bootError)) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator />
        <Text style={styles.mutedText}>Preparando teléfono…</Text>
      </View>
    );
  }

  if (bootError) {
    return (
      <View style={styles.centered}>
        <View role="alert" style={styles.bootErrorCard}>
          <Text style={styles.title}>No se pudo iniciar el almacenamiento local</Text>
          <Text style={styles.mutedText}>{bootError}</Text>
        </View>
      </View>
    );
  }

  if (screen === 'pairing') {
    return <PairingScreen onSubmit={handleRedeem} onOpenSettings={onOpenSettings} />;
  }

  if (screen === 'revoked') {
    return (
      <View style={styles.screen}>
        <RevokedBanner
          pendingCount={counts.total}
          onRelink={() => setScreen('pairing')}
        />
      </View>
    );
  }

  if (screen === 'no-trip') {
    return (
      <View style={styles.screen}>
        <NoTripState onRelink={() => setScreen('pairing')} />
      </View>
    );
  }

  if (screen === 'offline-empty' && outcome?.updateRequired) {
    return (
      <View style={styles.screen}>
        <UpdateRequiredBanner
          minVersion={outcome.updateRequired.minVersion}
          minBuild={outcome.updateRequired.minBuild}
        />
        <Pressable
          accessibilityRole="button"
          style={styles.button}
          onPress={() => {
            if (db) void refreshFromServer(db, secureStore, online);
          }}
        >
          <Text style={styles.buttonText}>Reintentar</Text>
        </Pressable>
      </View>
    );
  }

  if (screen === 'offline-empty') {
    const title = outcome?.errorMessage && online ? 'No se pudo actualizar la hoja' : 'Sin conexión';
    return (
      <View style={styles.centered}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.mutedText}>
          {outcome?.errorMessage && online
            ? outcome.errorMessage
            : 'No hay hoja de ruta descargada en este teléfono. La cola local se conserva.'}
        </Text>
        <Pressable
          accessibilityRole="button"
          style={styles.button}
          onPress={() => {
            if (db) void refreshFromServer(db, secureStore, online);
          }}
        >
          <Text style={styles.buttonText}>Reintentar</Text>
        </Pressable>
      </View>
    );
  }

  if (screen === 'queue') {
    return (
      <QueueScreen
        online={online}
        counts={counts}
        storage={storage}
        items={items}
        onBack={() => setScreen(outcome?.routeSheet ? 'sheet' : 'offline-empty')}
        onRetryAll={() => void handleRetryAll()}
        onRetryItem={(id) => void handleRetryItem(id)}
        syncing={syncing}
      />
    );
  }

  if (
    screen === 'capture' &&
    captureTarget &&
    outcome?.routeSheet
  ) {
    return (
      <DeliveryCaptureSheet
        tripId={outcome.routeSheet.trip.id}
        stop={captureTarget.stop}
        order={captureTarget.order}
        existingEventOrderIds={Object.keys(orderEvents)}
        canCapture={outcome.routeSheet.canCaptureDeliveries}
        now={now}
        onSave={handleSaveCapture}
        onCancel={() => {
          setCaptureTarget(null);
          setScreen('sheet');
        }}
      />
    );
  }

  if (screen === 'event' && eventOrderIds.length > 0) {
    const views = eventOrderIds
      .map((orderId) => orderEvents[orderId])
      .filter((state): state is LocalOrderEventState => Boolean(state));
    const back = () => setScreen(outcome?.routeSheet ? 'sheet' : 'offline-empty');
    if (views.length === 0) {
      return (
        <View style={styles.centered}>
          <Text style={styles.mutedText}>El evento ya no está disponible en este teléfono.</Text>
          <Pressable accessibilityRole="button" style={styles.button} onPress={back}>
            <Text style={styles.buttonText}>Volver a la parada</Text>
          </Pressable>
        </View>
      );
    }
    const folioFor = (orderId: string, fallback: string): string => {
      for (const stop of outcome?.routeSheet?.stops ?? []) {
        for (const order of stop.orders) {
          if (order.id === orderId) return order.erpFolio;
        }
      }
      return fallback;
    };
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.eventContent}>
        {views.map((state) => (
          <ImmutableEventCard
            key={state.event.id}
            view={{
              event: state.event,
              erpFolio: folioFor(state.event.orderId, state.erpFolio),
              signature: state.signature,
              status: state.status,
              errorMessage: state.errorMessage,
            }}
            onBack={back}
            onRetry={() => void handleRetryItem(state.event.id)}
          />
        ))}
      </ScrollView>
    );
  }

  if (screen === 'sheet' && outcome?.routeSheet) {
    if (outcome.revoked) {
      return (
        <View style={styles.screen}>
          <RevokedBanner
            pendingCount={counts.total}
            onRelink={() => setScreen('pairing')}
          />
        </View>
      );
    }
    if (outcome.noTrip) {
      return (
        <View style={styles.screen}>
          <NoTripState onRelink={() => setScreen('pairing')} />
        </View>
      );
    }
    return (
      <View style={styles.flex}>
        <RouteSheetScreen
          routeSheet={outcome.routeSheet}
          sheetRevision={outcome.sheetRevision}
          online={online}
          counts={counts}
          storage={storage}
          updateRequired={outcome.updateRequired}
          errorMessage={outcome.errorMessage}
          syncErrorMessage={syncErrorMessage}
          onRetry={() => {
            if (db) void refreshFromServer(db, secureStore, online);
          }}
          onOpenQueue={() => setScreen('queue')}
          deliveryEventsByOrder={Object.fromEntries(
            Object.entries(orderEvents).map(([orderId, state]) => [
              orderId,
              { status: state.status, errorMessage: state.errorMessage },
            ]),
          )}
          onCaptureOrder={(stop, order) => {
            setCaptureTarget({ stop, order });
            setScreen('capture');
          }}
          onViewEvent={(orderId) => {
            setEventOrderIds([orderId]);
            setScreen('event');
          }}
        />
      </View>
    );
  }

  return <PairingScreen onSubmit={handleRedeem} onOpenSettings={onOpenSettings} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface, padding: 16 },
  flex: { flex: 1, backgroundColor: colors.surface },
  eventContent: { padding: 14, gap: 10, paddingBottom: 28 },
  centered: {
    flex: 1,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    gap: 10,
  },
  title: { fontSize: 18, fontWeight: '700', color: colors.ink },
  bootErrorCard: {
    borderWidth: 1,
    borderColor: colors.dangerFg,
    backgroundColor: colors.dangerBg,
    borderRadius: 12,
    padding: 14,
    gap: 6,
  },
  mutedText: { fontSize: 12.5, color: colors.inkMuted, textAlign: 'center' },
  button: {
    minHeight: 48,
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: colors.primary,
    paddingHorizontal: 14,
  },
  buttonText: { color: colors.primaryFg, fontSize: 13, fontWeight: '700' },
});
