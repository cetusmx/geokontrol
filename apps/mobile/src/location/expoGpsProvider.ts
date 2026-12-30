import { PermissionsAndroid, Platform } from 'react-native';
import * as Location from 'expo-location';
import type { GpsProvider, RawGpsFix } from '../logic/gps';
import {
  defineGpsTask,
  GPS_TASK_NAME,
  mapLocationObject,
  setGpsTaskErrorListener,
  setGpsTaskListener,
} from './gpsTask';

/**
 * En Android 13+ la notificación del servicio de ubicación en primer plano
 * solo se muestra si la app tiene POST_NOTIFICATIONS concedido. El permiso no
 * bloquea la captura GPS si se niega; solo oculta la notificación del sistema.
 */
async function ensureAndroidNotificationPermission(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const apiLevel = Number(Platform.Version);
  if (!Number.isFinite(apiLevel) || apiLevel < 33) return;
  try {
    const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
    if (await PermissionsAndroid.check(permission)) return;
    await PermissionsAndroid.request(permission);
  } catch {
    // Sin permiso de notificaciones la captura y la cola siguen operando.
  }
}

export function createExpoGpsProvider(): GpsProvider {
  return {
    async getPermissionStatus() {
      let permission = await Location.getForegroundPermissionsAsync();
      if (
        permission.status === 'undetermined' &&
        permission.canAskAgain !== false
      ) {
        permission = await Location.requestForegroundPermissionsAsync();
      }
      const granted = permission.status === 'granted';
      if (!granted) return 'denied';
      await ensureAndroidNotificationPermission();
      return 'granted';
    },

    async startForeground(
      onFix: (fix: RawGpsFix) => void,
      intervalSeconds: number,
      onError?: (error: unknown) => void,
    ) {
      defineGpsTask();
      setGpsTaskListener(onFix);
      setGpsTaskErrorListener(onError ?? null);
      try {
        const already = await Location.hasStartedLocationUpdatesAsync(GPS_TASK_NAME);
        if (already) await Location.stopLocationUpdatesAsync(GPS_TASK_NAME);
      } catch {
        // Si no estaba iniciada, se continúa con el arranque normal.
      }
      await Location.startLocationUpdatesAsync(GPS_TASK_NAME, {
        accuracy: Location.Accuracy.High,
        timeInterval: intervalSeconds * 1000,
        distanceInterval: 0,
        pausesUpdatesAutomatically: false,
        foregroundService: {
          notificationTitle: 'GPS de respaldo activo',
          notificationBody: 'Capturando ubicación mientras el viaje está en curso.',
          notificationColor: '#0B4F8A',
          killServiceOnDestroy: false,
        },
      });
    },

    async stopForeground() {
      setGpsTaskListener(null);
      setGpsTaskErrorListener(null);
      try {
        const started = await Location.hasStartedLocationUpdatesAsync(GPS_TASK_NAME);
        if (started) await Location.stopLocationUpdatesAsync(GPS_TASK_NAME);
      } catch {
        // Detener cuando ya no está activo es idempotente.
      }
    },

    async getCurrentFix() {
      try {
        const last = await Location.getLastKnownPositionAsync({
          maxAge: 30_000,
          requiredAccuracy: 500,
        });
        if (last) return mapLocationObject(last);
        const current = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High,
        });
        return mapLocationObject(current);
      } catch {
        return null;
      }
    },
  };
}
