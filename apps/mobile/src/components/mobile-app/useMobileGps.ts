import { useCallback, useEffect, useState, type MutableRefObject } from 'react';
import { AppState, Linking } from 'react-native';
import {
  GpsCaptureController,
  type GpsCaptureSnapshot,
  type GpsProvider,
} from '../../logic/gps';
import { createExpoGpsProvider } from '../../location/expoGpsProvider';
import type { LocalQueueDb } from '../../storage/localDb';
import type { ScreenName } from './state';
import {
  EMPTY_GPS_SNAPSHOT,
  type CredentialRef,
  type OnlineRef,
  type RouteSheetRef,
  type RunSyncRef,
} from './state';

export function useMobileGps(options: {
  db: LocalQueueDb | null;
  gpsProvider?: GpsProvider;
  now?: () => Date;
  onOpenSettings?: () => void;
  routeSheetRef: RouteSheetRef;
  credentialRef: CredentialRef;
  onlineRef: OnlineRef;
  runSyncRef: RunSyncRef;
  gpsControllerRef: MutableRefObject<GpsCaptureController | null>;
  refreshLocal: (
    database: LocalQueueDb,
    tripIdOverride?: string | null,
  ) => Promise<void>;
  setStorageErrorMessage: (value: string | null) => void;
  hasCredential: boolean;
  tripId: string | undefined;
  tripStatus: string | undefined;
  ready: boolean;
  screen: ScreenName;
}) {
  const {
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
    tripId,
    tripStatus,
    ready,
    screen,
  } = options;
  const [gpsSnapshot, setGpsSnapshot] =
    useState<GpsCaptureSnapshot>(EMPTY_GPS_SNAPSHOT);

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
  }, [hasCredential, tripId, tripStatus, ready, screen]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void gpsControllerRef.current?.retryPermission();
      }
    });
    return () => subscription.remove();
  }, []);

  const openGpsSettings = useCallback(() => {
    if (onOpenSettings) onOpenSettings();
    else void Linking.openSettings();
    void gpsControllerRef.current?.retryPermission();
  }, [onOpenSettings]);

  return { gpsSnapshot, openGpsSettings };
}
