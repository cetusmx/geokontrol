import * as TaskManager from 'expo-task-manager';
import type * as Location from 'expo-location';
import type { RawGpsFix } from '../logic/gps';

export const GPS_TASK_NAME = 'geokontrol-gps-backup';

type GpsTaskListener = (fix: RawGpsFix) => void;
type GpsTaskErrorListener = (error: unknown) => void;
let listener: GpsTaskListener | null = null;
let errorListener: GpsTaskErrorListener | null = null;

export function setGpsTaskListener(next: GpsTaskListener | null): void {
  listener = next;
}

export function setGpsTaskErrorListener(next: GpsTaskErrorListener | null): void {
  errorListener = next;
}

export function mapLocationObject(location: Location.LocationObject): RawGpsFix {
  const { coords, timestamp } = location;
  const hasFix =
    coords.accuracy !== null &&
    Number.isFinite(coords.latitude) &&
    Number.isFinite(coords.longitude);
  return {
    latitude: coords.latitude,
    longitude: coords.longitude,
    accuracyM: coords.accuracy,
    speedMps: coords.speed,
    headingDeg: coords.heading,
    hasFix,
    capturedAt: Number.isFinite(timestamp) ? new Date(timestamp) : undefined,
  };
}

export function handleGpsTaskData(data: unknown): void {
  if (!listener || !data || typeof data !== 'object') return;
  const locations = (data as { locations?: Location.LocationObject[] }).locations;
  if (!Array.isArray(locations)) return;
  for (const location of locations) {
    listener(mapLocationObject(location));
  }
}

let defined = false;
export function defineGpsTask(): void {
  if (defined) return;
  try {
    if (TaskManager.isTaskDefined(GPS_TASK_NAME)) {
      defined = true;
      return;
    }
    TaskManager.defineTask(GPS_TASK_NAME, async ({ data, error }) => {
      if (error) {
        errorListener?.(error);
        return;
      }
      handleGpsTaskData(data);
    });
    defined = true;
  } catch {
    // En Expo Go / plataformas sin TaskManager el servicio nativo no aplica.
  }
}

defineGpsTask();
