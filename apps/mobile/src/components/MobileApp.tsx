import { useCallback, useEffect, useRef, useState } from 'react';
import NetInfo from '@react-native-community/netinfo';
import type { CloseSignalSyncResult } from '@geokontrol/core';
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
} from '../logic/capture';
import {
  nextSyncBackoffDelayMs,
  saveCapturedDeliveryLocally,
  syncDeliveryQueue,
  type SyncAckView,
} from '../logic/sync';
import {
  enqueueCloseSignalLocally,
  loadCloseSignalResult,
} from '../logic/closeSignal';
import { flushBufferedGpsFixesToQueue } from '../logic/gpsBuffer';
import { GPS_TASK_ERROR_META_KEY } from '../location/gpsTask';
import { PairingScreen } from './PairingScreen';
import {
  MobileBootError,
  MobileBootLoading,
  MobileNoTripScreen,
  MobileOfflineEmptyScreen,
  MobileRevokedScreen,
} from './mobile-app/BootScreens';
import { MobileCaptureView } from './mobile-app/CaptureView';
import { MobileEventView } from './mobile-app/EventView';
import { MobileQueueView } from './mobile-app/QueueView';
import { MobileSheetView } from './mobile-app/SheetView';
import {
  EMPTY_COUNTS,
  EMPTY_STORAGE,
  applySyncResultsToOrderEvents,
  applyTripStateToOutcome,
  buildLocalSignatures,
  buildOrderEventsFromQueue,
  orderFoliosFromRouteSheet,
  type CaptureTarget,
  type LocalOrderEventState,
  type MobileAppProps,
  type ScreenName,
} from './mobile-app/state';
import { useMobileGps } from './mobile-app/useMobileGps';

export type { MobileAppProps };

async function drainBufferedGpsFixes(database: LocalQueueDb): Promise<void> {
  try {
    await flushBufferedGpsFixesToQueue(database);
  } catch {
    // El buffer durable se conserva si el vaciado falla; no bloquea el arranque.
  }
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
  const [screen, setScreen] = useState<ScreenName>('boot');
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
  const [captureTarget, setCaptureTarget] = useState<CaptureTarget | null>(null);
  const [eventOrderIds, setEventOrderIds] = useState<string[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [syncErrorMessage, setSyncErrorMessage] = useState<string | null>(null);
  const [storageErrorMessage, setStorageErrorMessage] = useState<string | null>(null);
  const [syncAcks, setSyncAcks] = useState<SyncAckView[]>([]);
  const [hasCredential, setHasCredential] = useState(false);
  const syncPromiseRef = useRef<Promise<void> | null>(null);
  const syncRequestedAgainRef = useRef(false);
  const previousOnlineRef = useRef(onlineProp ?? true);
  const routeSheetRef = useRef<RefreshOutcome['routeSheet']>(null);
  const credentialRef = useRef(false);
  const gpsControllerRef = useRef<import('../logic/gps').GpsCaptureController | null>(null);
  const backoffAttemptsRef = useRef(0);
  const backoffTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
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
      const resultTripId = tripIdOverride ?? routeSheetRef.current?.trip.id ?? null;
      const [nextCounts, nextStorage, nextItems, nextSignatures, nextAudit, nextSynced] =
        await Promise.all([
          database.getQueueCounts(),
          database.getStorageUsage(),
          database.listQueueItems(),
          database.listLocalSignatures(),
          database.listDiscardAudit(),
          database.listSyncedDeliveryEvents(resultTripId),
        ]);
      setCounts(nextCounts);
      setStorage(nextStorage);
      setItems(nextItems);
      setDiscardAudit(nextAudit);
      if (resultTripId) {
        const signalResult = await loadCloseSignalResult(database, resultTripId);
        setCloseSignalResults((prev) =>
          prev[resultTripId] === signalResult
            ? prev
            : { ...prev, [resultTripId]: signalResult },
        );
      }
      const signatures = buildLocalSignatures(nextSignatures);
      setOrderEvents((prev) =>
        buildOrderEventsFromQueue(prev, nextItems, signatures, nextSynced),
      );
    },
    [],
  );

  const clearBackoffTimer = useCallback(() => {
    if (backoffTimerRef.current !== null) {
      clearTimeout(backoffTimerRef.current);
      backoffTimerRef.current = null;
    }
  }, []);

  useEffect(
    () => () => {
      mountedRef.current = false;
      clearBackoffTimer();
    },
    [clearBackoffTimer],
  );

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
          if (!mountedRef.current) return;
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
              applyTripStateToOutcome(
                prev,
                tripState,
                result.response?.sheetRevision,
              ),
            );
          }
          if (result.attempted > 0) {
            setOrderEvents((prev) =>
              applySyncResultsToOrderEvents(prev, result.resultsById),
            );
          }
          await refreshLocal(database, tripState?.tripId ?? routeSheetRef.current?.trip.id);
          if (!mountedRef.current) return;
          if (!result.revoked && !result.updateRequired) {
            if (result.transientFailure || result.offline) {
              backoffAttemptsRef.current += 1;
              const delay = nextSyncBackoffDelayMs(backoffAttemptsRef.current);
              clearBackoffTimer();
              backoffTimerRef.current = setTimeout(() => {
                backoffTimerRef.current = null;
                if (mountedRef.current) void runSync(database);
              }, delay);
            } else {
              const pendingAcks = await database.getPendingDiscardAcks();
              if (!mountedRef.current) return;
              if (result.remainingEligible > 0 || pendingAcks.length > 0) {
                backoffAttemptsRef.current += 1;
                const delay = nextSyncBackoffDelayMs(backoffAttemptsRef.current);
                clearBackoffTimer();
                backoffTimerRef.current = setTimeout(() => {
                  backoffTimerRef.current = null;
                  if (mountedRef.current) void runSync(database);
                }, delay);
              } else {
                backoffAttemptsRef.current = 0;
                clearBackoffTimer();
              }
            }
          }
        } finally {
          if (mountedRef.current) setSyncing(false);
        }
      })();
      const guarded = task.finally(() => {
        syncPromiseRef.current = null;
        if (syncRequestedAgainRef.current) {
          syncRequestedAgainRef.current = false;
          if (mountedRef.current) void runSyncRef.current?.(databaseArg, options);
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

  const refreshAndDrain = useCallback(
    async (
      database: LocalQueueDb,
      store: MobileSecureStore,
      isOnline: boolean,
      options: { manual?: boolean } = {},
    ): Promise<RefreshOutcome> => {
      const result = await refreshFromServer(database, store, isOnline);
      if (result.routeSheet) {
        await drainBufferedGpsFixes(database);
        await refreshLocal(database, result.routeSheet.trip.id);
        if (isOnline) {
          await runSync(database, options.manual ? { manual: true } : {});
        }
      }
      return result;
    },
    [refreshFromServer, refreshLocal, runSync],
  );

  const gps = useMobileGps({
    db,
    gpsProvider: gpsProviderProp,
    now,
    onOpenSettings,
    routeSheetRef,
    credentialRef,
    onlineRef,
    runSyncRef,
    gpsControllerRef,
    refreshLocal,
    setStorageErrorMessage,
    hasCredential,
    tripId: outcome?.routeSheet?.trip.id,
    tripStatus: outcome?.routeSheet?.trip.status,
    ready,
    screen,
  });

  useEffect(() => {
    const wasOnline = previousOnlineRef.current;
    previousOnlineRef.current = online;
    if (!ready || !db || wasOnline || !online) return;
    void refreshAndDrain(db, secureStore, true);
  }, [online, ready, db, secureStore, refreshAndDrain]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const database = dbProp ?? new LocalQueueDb(await createExpoSqliteAdapter());
        await database.initialize();
        await drainBufferedGpsFixes(database);
        if (!active) return;
        setDb(database);
        const taskErrorRaw = await database.getMeta(GPS_TASK_ERROR_META_KEY);
        if (taskErrorRaw) {
          await database.deleteMeta(GPS_TASK_ERROR_META_KEY);
          setStorageErrorMessage(
            'No se pudo guardar un fix GPS recibido en segundo plano. La evidencia se conserva; sincroniza o libera espacio e inténtalo de nuevo.',
          );
        }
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
        await drainBufferedGpsFixes(database);
        if (!active) return;
        if (result.routeSheet) {
          await refreshLocal(database, result.routeSheet.trip.id);
        }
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
      await drainBufferedGpsFixes(db);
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
      const folios = orderFoliosFromRouteSheet(routeSheet);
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

  if (!ready || (screen === 'boot' && !bootError)) {
    return <MobileBootLoading />;
  }

  if (bootError) {
    return <MobileBootError bootError={bootError} />;
  }

  if (screen === 'pairing') {
    return <PairingScreen onSubmit={handleRedeem} onOpenSettings={onOpenSettings} />;
  }

  if (screen === 'revoked') {
    return (
      <MobileRevokedScreen
        pendingCount={counts.total}
        onRelink={() => setScreen('pairing')}
      />
    );
  }

  if (screen === 'no-trip') {
    return <MobileNoTripScreen onRelink={() => setScreen('pairing')} />;
  }

  if (screen === 'offline-empty') {
    return (
      <MobileOfflineEmptyScreen
        outcome={outcome}
        online={online}
        onRetry={() => {
          if (db) void refreshAndDrain(db, secureStore, online);
        }}
      />
    );
  }

  if (screen === 'queue') {
    const queueTripId = outcome?.routeSheet?.trip.id;
    return (
      <MobileQueueView
        online={online}
        counts={counts}
        storage={storage}
        items={items}
        discardAudit={discardAudit}
        routeSheet={outcome?.routeSheet ?? null}
        onBack={() => setScreen(outcome?.routeSheet ? 'sheet' : 'offline-empty')}
        onRetryAll={() => void handleRetryAll()}
        onRetryItem={(id) => void handleRetryItem(id)}
        syncing={syncing}
        acks={syncAcks}
        closeSignalResult={queueTripId ? closeSignalResults[queueTripId] ?? null : null}
      />
    );
  }

  if (screen === 'capture' && captureTarget && outcome?.routeSheet) {
    return (
      <MobileCaptureView
        routeSheet={outcome.routeSheet}
        captureTarget={captureTarget}
        existingEventOrderIds={Object.keys(orderEvents)}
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
    const back = () => setScreen(outcome?.routeSheet ? 'sheet' : 'offline-empty');
    return (
      <MobileEventView
        eventOrderIds={eventOrderIds}
        orderEvents={orderEvents}
        routeSheet={outcome?.routeSheet ?? null}
        onBack={back}
        onRetry={(id) => void handleRetryItem(id)}
      />
    );
  }

  if (screen === 'sheet' && outcome?.routeSheet) {
    const currentTripId = outcome.routeSheet.trip.id;
    return (
      <MobileSheetView
        outcome={outcome}
        routeSheet={outcome.routeSheet}
        online={online}
        counts={counts}
        storage={storage}
        syncErrorMessage={syncErrorMessage}
        storageErrorMessage={storageErrorMessage}
        gpsSnapshot={gps.gpsSnapshot}
        items={items}
        closeSignalResults={closeSignalResults}
        orderEvents={orderEvents}
        onOpenGpsSettings={gps.openGpsSettings}
        onSignalClose={handleSignalClose}
        onRetryCloseSignal={(id) => void handleRetryItem(id)}
        onRetry={() => {
          if (!db) return;
          void refreshAndDrain(db, secureStore, online, { manual: true });
        }}
        onOpenQueue={() => setScreen('queue')}
        onCaptureOrder={(stop, order) => {
          setCaptureTarget({ stop, order });
          setScreen('capture');
        }}
        onViewEvent={(orderId) => {
          setEventOrderIds([orderId]);
          setScreen('event');
        }}
        onRelink={() => setScreen('pairing')}
      />
    );
  }

  return <PairingScreen onSubmit={handleRedeem} onOpenSettings={onOpenSettings} />;
}
