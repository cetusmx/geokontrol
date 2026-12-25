import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { MobileApiClient, currentMobileAppInfo } from '../api/client';
import { createExpoSqliteAdapter } from '../storage/expoSqliteAdapter';
import { LocalQueueDb, type QueueCounts, type QueueItemRow, type StorageUsage } from '../storage/localDb';
import { createMobileSecureStore, type MobileSecureStore } from '../storage/secureStore';
import {
  refreshMobileSession,
  redeemAndStore,
  type RefreshOutcome,
} from '../logic/session';
import { colors } from '../ui/theme';
import { PairingScreen } from './PairingScreen';
import { RouteSheetScreen } from './RouteSheetScreen';
import { QueueScreen } from './QueueScreen';
import { NoTripState, RevokedBanner, UpdateRequiredBanner } from './SessionBanners';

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
    'boot' | 'pairing' | 'sheet' | 'queue' | 'revoked' | 'no-trip' | 'offline-empty'
  >('boot');
  const [outcome, setOutcome] = useState<RefreshOutcome | null>(null);
  const [counts, setCounts] = useState<QueueCounts>(EMPTY_COUNTS);
  const [storage, setStorage] = useState<StorageUsage>(EMPTY_STORAGE);
  const [items, setItems] = useState<QueueItemRow[]>([]);
  const [bootError, setBootError] = useState<string | null>(null);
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
      const [nextCounts, nextStorage, nextItems] = await Promise.all([
        database.getQueueCounts(),
        database.getStorageUsage(),
        database.listQueueItems(),
      ]);
      setCounts(nextCounts);
      setStorage(nextStorage);
      setItems(nextItems);
    },
    [],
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
    void refreshFromServer(db, secureStore, true);
  }, [online, ready, db, secureStore, refreshFromServer]);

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
      />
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
          onRetry={() => {
            if (db) void refreshFromServer(db, secureStore, online);
          }}
          onOpenQueue={() => setScreen('queue')}
        />
      </View>
    );
  }

  return <PairingScreen onSubmit={handleRedeem} onOpenSettings={onOpenSettings} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface, padding: 16 },
  flex: { flex: 1, backgroundColor: colors.surface },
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
