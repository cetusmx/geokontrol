import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import type {
  CloseSignalSyncResult,
  MobileStop,
  MobileStopOrder,
  SignatureInput,
} from '@geokontrol/core';
import { MobileApiClient, currentMobileAppInfo } from '../api/client';
import { createExpoSqliteAdapter } from '../storage/expoSqliteAdapter';
import {
  LocalQueueDb,
  type DiscardAuditRow,
  type QueueCounts,
  type QueueItemRow,
  type StorageUsage,
} from '../storage/localDb';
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
  nextSyncBackoffDelayMs,
  saveCapturedDeliveryLocally,
  syncDeliveryQueue,
  type SyncAckView,
} from '../logic/sync';
import {
  GpsCaptureController,
  type GpsCaptureSnapshot,
  type GpsProvider,
} from '../logic/gps';
import { createExpoGpsProvider } from '../location/expoGpsProvider';
import {
  enqueueCloseSignalLocally,
  loadCloseSignalResult,
} from '../logic/closeSignal';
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

const EMPTY_GPS_SNAPSHOT: GpsCaptureSnapshot = {
  state: 'en_pausa',
  activeTripId: null,
  lastAccuracyM: null,
  lastHasFix: null,
  lastCapturedAt: null,
  storageBlocked: false,
};

export interface MobileAppProps {
  api?: MobileApiClient;
  secureStore?: MobileSecureStore;
  db?: LocalQueueDb;
  online?: boolean;
  now?: () => Date;
  onOpenSettings?: () => void;
  gpsProvider?: GpsProvider;
}

export function MobileApp({
  api: apiProp,
  secureStore: secureProp,
  db: dbProp,
  online: onlineProp,
  now,
  onOpenSettings,
  gpsProvider: gpsProviderProp,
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
  const [discardAudit, setDiscardAudit] = useState<DiscardAuditRow[]>([]);
  const [bootError, setBootError] = useState<string | null>(null);
  const [orderEvents, setOrderEvents] = useState<Record<string, LocalOrderEventState>>({});
  const [closeSignalResults, setCloseSignalResults] = useState<
    Record<string, CloseSignalSyncResult | null>
  >({});
  const [captureTarget, setCaptureTarget] = useState<{
    stop: MobileStop;
    order: MobileStopOrder;
  } | null>(null);
  const [eventOrderIds, setEventOrderIds] = useState<string[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [syncErrorMessage, setSyncErrorMessage] = useState<string | null>(null);
  const [storageErrorMessage, setStorageErrorMessage] = useState<string | null>(null);
  const [syncAcks, setSyncAcks] = useState<SyncAckView[]>([]);
  const [hasCredential, setHasCredential] = useState(false);
  const [gpsSnapshot, setGpsSnapshot] =
    useState<GpsCaptureSnapshot>(EMPTY_GPS_SNAPSHOT);
  const syncPromiseRef = useRef<Promise<void> | null>(null);
  const syncRequestedAgainRef = useRef(false);
  const previousOnlineRef = useRef(onlineProp ?? true);
  const routeSheetRef = useRef<RefreshOutcome['routeSheet']>(null);
  const credentialRef = useRef(false);
  const gpsControllerRef = useRef<GpsCaptureController | null>(null);
  const backoffAttemptsRef = useRef(0);
  const backoffTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runSyncRef = useRef<
    ((databaseArg?: LocalQueueDb, options?: { manual?: boolean }) => Promise<void>) | null
  >(null);
  const onlineRef = useRef(online);
  routeSheetRef.current = outcome?.routeSheet ?? null;
  credentialRef.current = hasCredential;
  onlineRef.current = online;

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
    async (database: LocalQueueDb, tripIdOverride?: string | null) => {
      const [nextCounts, nextStorage, nextItems, nextSignatures, nextAudit] = await Promise.all([
        database.getQueueCounts(),
        database.getStorageUsage(),
        database.listQueueItems(),
        database.listLocalSignatures(),
        database.listDiscardAudit(),
      ]);
      setCounts(nextCounts);
      setStorage(nextStorage);
      setItems(nextItems);
      setDiscardAudit(nextAudit);
      const resultTripId = tripIdOverride ?? routeSheetRef.current?.trip.id ?? null;
      if (resultTripId) {
        const signalResult = await loadCloseSignalResult(database, resultTripId);
        setCloseSignalResults((prev) =>
          prev[resultTripId] === signalResult
            ? prev
            : { ...prev, [resultTripId]: signalResult },
        );
      }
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

  const clearBackoffTimer = useCallback(() => {
    if (backoffTimerRef.current !== null) {
      clearTimeout(backoffTimerRef.current);
      backoffTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearBackoffTimer(), [clearBackoffTimer]);

  const runSync = useCallback(
    async (databaseArg?: LocalQueueDb, options: { manual?: boolean } = {}) => {
      if (syncPromiseRef.current) {
        syncRequestedAgainRef.current = true;
        return syncPromiseRef.current;
      }
      const database = databaseArg ?? db;
      if (!database) return;
      if (options.manual) {
        clearBackoffTimer();
        backoffAttemptsRef.current = 0;
      }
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
          if (result.attempted > 0) {
            setSyncAcks(result.acks);
          }
          if (result.acks.length > 0) {
            setStorageErrorMessage(null);
          }
          if (result.revoked) {
            await markDeviceRevoked({ db: database, secureStore });
            setHasCredential(false);
            void gpsControllerRef.current?.stop();
            clearBackoffTimer();
            setScreen('revoked');
          } else if (result.updateRequired) {
            clearBackoffTimer();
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
          await refreshLocal(database, tripState?.tripId ?? routeSheetRef.current?.trip.id);
          if (!result.revoked && !result.updateRequired) {
            if (result.transientFailure || result.offline) {
              backoffAttemptsRef.current += 1;
              const delay = nextSyncBackoffDelayMs(backoffAttemptsRef.current);
              clearBackoffTimer();
              backoffTimerRef.current = setTimeout(() => {
                backoffTimerRef.current = null;
                void runSync(database);
              }, delay);
            } else {
              const pendingAcks = await database.getPendingDiscardAcks();
              if (result.remainingEligible > 0 || pendingAcks.length > 0) {
                backoffAttemptsRef.current += 1;
                const delay = nextSyncBackoffDelayMs(backoffAttemptsRef.current);
                clearBackoffTimer();
                backoffTimerRef.current = setTimeout(() => {
                  backoffTimerRef.current = null;
                  void runSync(database);
                }, delay);
              } else {
                backoffAttemptsRef.current = 0;
                clearBackoffTimer();
              }
            }
          }
        } finally {
          setSyncing(false);
        }
      })();
      const guarded = task.finally(() => {
        syncPromiseRef.current = null;
        if (syncRequestedAgainRef.current) {
          syncRequestedAgainRef.current = false;
          void runSyncRef.current?.(databaseArg, options);
        }
      });
      syncPromiseRef.current = guarded;
      return guarded;
    },
    [api, clearBackoffTimer, db, now, online, refreshLocal, secureStore],
  );
  runSyncRef.current = runSync;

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
          attemptSyncEligible: async () => {
            await runSync(database);
          },
        },
        { online: isOnline },
      );
      setOutcome(result);
      const credentialAvailable = Boolean(await store.getCredential());
      setHasCredential(credentialAvailable);
      await refreshLocal(database, result.routeSheet?.trip.id);
      if (result.revoked) {
        setHasCredential(false);
        setScreen('revoked');
      } else if (result.noTrip) setScreen('no-trip');
      else if (result.routeSheet) setScreen('sheet');
      else if (!isOnline) setScreen('offline-empty');
      else if (credentialAvailable) setScreen('offline-empty');
      else setScreen('pairing');
      return result;
    },
    [api, now, refreshLocal, runSync],
  );

  useEffect(() => {
    if (!db) return;
    const provider = gpsProviderProp ?? createExpoGpsProvider();
    const controller = new GpsCaptureController({
      db,
      provider,
      now,
      getTripContext: () => {
        const sheet = routeSheetRef.current;
        if (!sheet) return null;
        return {
          tripId: sheet.trip.id,
          unitId: sheet.trip.unit.id,
          tripStatus: sheet.trip.status,
          credentialValid: credentialRef.current,
        };
      },
      onSnapshot: (snapshot) => setGpsSnapshot(snapshot),
      onQueueChanged: async () => {
        setStorageErrorMessage(null);
        await refreshLocal(db);
        if (onlineRef.current) {
          await runSyncRef.current?.(db);
        }
      },
      onSaveBlocked: (reason) => {
        setStorageErrorMessage(
          reason === 'sqlite_full'
            ? 'Sin espacio en este teléfono para guardar el punto GPS. Conserva la evidencia; sincroniza o libera espacio antes de guardar. No se descartó nada.'
            : 'Sin espacio local para guardar el punto GPS. Sincroniza o libera espacio antes de guardar. No se descartó nada.',
        );
      },
    });
    gpsControllerRef.current = controller;
    return () => {
      if (gpsControllerRef.current === controller) {
        gpsControllerRef.current = null;
      }
      void controller.stop();
    };
  }, [db, gpsProviderProp, now, refreshLocal]);

  useEffect(() => {
    const controller = gpsControllerRef.current;
    if (!controller) return;
    void controller.syncState();
  }, [
    hasCredential,
    outcome?.routeSheet?.trip.id,
    outcome?.routeSheet?.trip.status,
    ready,
    screen,
  ]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void gpsControllerRef.current?.retryPermission();
      }
    });
    return () => subscription.remove();
  }, []);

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
        setHasCredential(Boolean(credential));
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
          attemptSyncEligible: async () => {
            await runSync(db);
          },
        },
        code,
      );
      setHasCredential(true);
      await refreshLocal(db, result.routeSheet.trip.id);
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
      if (online) await runSync(db);
    },
    [api, db, now, online, refreshLocal, runSync, secureStore],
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
      const replacementAt = now ? now() : new Date();
      for (const event of bundle.events) {
        await db.linkReplacementForDiscard({
          replacementItemId: event.id,
          kind: 'delivery_event',
          now: replacementAt,
        });
      }
      setEventOrderIds(bundle.events.map((event) => event.orderId));
      setCaptureTarget(null);
      setScreen('event');
      await refreshLocal(db);
      if (online) await runSync(db);
      return { saved: true };
    },
    [captureTarget, db, now, online, outcome, refreshLocal, runSync],
  );

  const handleSignalClose = useCallback(async (): Promise<{
    saved: boolean;
    errorMessage?: string;
  }> => {
    if (!db) {
      return { saved: false, errorMessage: 'Almacenamiento local no disponible.' };
    }
    const routeSheet = outcome?.routeSheet;
    if (!routeSheet) {
      return { saved: false, errorMessage: 'No hay hoja de ruta publicada.' };
    }
    if (routeSheet.trip.status !== 'en_curso' || !routeSheet.canSignalClose) {
      return { saved: false, errorMessage: 'El viaje no está en curso para señalar el cierre.' };
    }
    const current = now ? now() : new Date();
    const saveResult = await enqueueCloseSignalLocally(db, {
      tripId: routeSheet.trip.id,
      unitId: routeSheet.trip.unit.id,
      now: current,
    });
    if (!saveResult.saved) {
      return {
        saved: false,
        errorMessage:
          saveResult.reason === 'sqlite_full'
            ? 'Sin espacio en este teléfono. Conserva la hoja y sincroniza o libera espacio antes de guardar la señal.'
            : 'Sin espacio local para guardar la señal. Sincroniza o libera espacio antes de guardar. No se descartó nada.',
      };
    }
    setStorageErrorMessage(null);
    await refreshLocal(db, routeSheet.trip.id);
    if (online) void runSync(db);
    return { saved: true };
  }, [db, now, online, outcome, refreshLocal, runSync]);

  const handleRetryAll = useCallback(async () => {
    if (!db) return;
    clearBackoffTimer();
    backoffAttemptsRef.current = 0;
    const list = await db.listQueueItems();
    for (const item of list) {
      if (item.status === 'error') {
        await db.markQueueItemPending(item.id);
      }
    }
    await refreshLocal(db);
    await runSync(db, { manual: true });
  }, [clearBackoffTimer, db, refreshLocal, runSync]);

  const handleRetryItem = useCallback(
    async (itemId: string) => {
      if (!db) return;
      clearBackoffTimer();
      backoffAttemptsRef.current = 0;
      await db.markQueueItemPending(itemId);
      await refreshLocal(db);
      await runSync(db, { manual: true });
    },
    [clearBackoffTimer, db, refreshLocal, runSync],
  );

  const openGpsSettings = useCallback(() => {
    if (onOpenSettings) onOpenSettings();
    else void Linking.openSettings();
    void gpsControllerRef.current?.retryPermission();
  }, [onOpenSettings]);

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
    const orderFolios: Record<string, string> = {};
    for (const stop of outcome?.routeSheet?.stops ?? []) {
      for (const order of stop.orders) orderFolios[order.id] = order.erpFolio;
    }
    const queueTripId = outcome?.routeSheet?.trip.id;
    return (
      <QueueScreen
        online={online}
        counts={counts}
        storage={storage}
        items={items}
        discardAudit={discardAudit}
        onBack={() => setScreen(outcome?.routeSheet ? 'sheet' : 'offline-empty')}
        onRetryAll={() => void handleRetryAll()}
        onRetryItem={(id) => void handleRetryItem(id)}
        syncing={syncing}
        acks={syncAcks}
        orderFolios={orderFolios}
        closeSignalResult={queueTripId ? closeSignalResults[queueTripId] ?? null : null}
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
    const currentTripId = outcome.routeSheet.trip.id;
    const pendingCloseSignalRow = items.find(
      (item) => item.kind === 'close_signal' && item.tripId === currentTripId,
    );
    const closeSignalPending = pendingCloseSignalRow
      ? {
          id: pendingCloseSignalRow.id,
          capturedAt: pendingCloseSignalRow.capturedAt,
          status: pendingCloseSignalRow.status,
          errorMessage: pendingCloseSignalRow.errorMessage,
          errorCode: pendingCloseSignalRow.errorCode,
        }
      : null;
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
          storageErrorMessage={storageErrorMessage}
          gpsState={gpsSnapshot.state}
          gpsLastAccuracyM={gpsSnapshot.lastAccuracyM}
          gpsLastHasFix={gpsSnapshot.lastHasFix}
          gpsStorageBlocked={gpsSnapshot.storageBlocked}
          onOpenGpsSettings={openGpsSettings}
          closeSignalPending={closeSignalPending}
          closeSignalResult={closeSignalResults[currentTripId] ?? null}
          onSignalClose={handleSignalClose}
          onRetryCloseSignal={(id) => void handleRetryItem(id)}
          onRetry={() => {
            if (!db) return;
            void (async () => {
              const result = await refreshFromServer(db, secureStore, online);
              if (result.routeSheet && online) await runSync(db, { manual: true });
            })();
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
