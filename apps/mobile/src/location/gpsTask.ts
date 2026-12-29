import * as TaskManager from 'expo-task-manager';
import type * as Location from 'expo-location';
import type { RawGpsFix } from '../logic/gps';
import { persistBufferedGpsFix } from '../logic/gpsBuffer';
import { LocalQueueDb } from '../storage/localDb';
import { createExpoSqliteAdapter } from '../storage/expoSqliteAdapter';

export const GPS_TASK_NAME = 'geokontrol-gps-backup';
export const GPS_TASK_ERROR_META_KEY = 'gps_task_last_error';

type GpsTaskListener = (fix: RawGpsFix) => void;
type GpsTaskErrorListener = (error: unknown) => void;
let listener: GpsTaskListener | null = null;
let errorListener: GpsTaskErrorListener | null = null;

export interface GpsTaskStorage {
  db: LocalQueueDb;
  now?: () => Date;
  generateId?: (now: Date) => Promise<string>;
}

export type GpsTaskStorageProvider = () => Promise<GpsTaskStorage | null>;

let storageProvider: GpsTaskStorageProvider | null = null;
let defaultStoragePromise: Promise<GpsTaskStorage> | null = null;

/**
 * Inyecta el almacenamiento durable de la tarea headless. En producción se usa
 * `geokontrol-campo.db` vía expo-sqlite; en pruebas se simula con node:sqlite.
 */
export function setGpsTaskStorageProvider(
  provider: GpsTaskStorageProvider | null,
): void {
  storageProvider = provider;
  defaultStoragePromise = null;
}

async function resolveStorage(): Promise<GpsTaskStorage | null> {
  if (storageProvider) return storageProvider();
  if (!defaultStoragePromise) {
    defaultStoragePromise = (async () => {
      const db = new LocalQueueDb(await createExpoSqliteAdapter());
      await db.initialize();
      return { db };
    })();
  }
  try {
    return await defaultStoragePromise;
  } catch (error) {
    defaultStoragePromise = null;
    throw error;
  }
}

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

function extractLocations(data: unknown): Location.LocationObject[] {
  if (!data || typeof data !== 'object') return [];
  const locations = (data as { locations?: unknown }).locations;
  if (!Array.isArray(locations)) return [];
  return locations.filter(
    (location): location is Location.LocationObject =>
      Boolean(location) && typeof location === 'object',
  );
}

export function handleGpsTaskData(data: unknown): void {
  if (!listener) return;
  for (const location of extractLocations(data)) {
    listener(mapLocationObject(location));
  }
}

async function reportGpsTaskFailure(
  storage: GpsTaskStorage | null | undefined,
  error: unknown,
  now?: Date,
): Promise<void> {
  errorListener?.(error);
  if (!storage) return;
  try {
    const message = error instanceof Error ? error.message : String(error);
    const at = (now ?? (storage.now ? storage.now() : new Date())).toISOString();
    await storage.db.setMeta(
      GPS_TASK_ERROR_META_KEY,
      JSON.stringify({ at, message }),
    );
  } catch {
    // Si el almacenamiento también falló, no hay dónde registrar el aviso.
  }
}

/**
 * Persiste los `locations` recibidos por la tarea cuando no hay app montada
 * (listener en memoria nulo). Cada fix se guarda en el buffer durable de
 * SQLite; si el almacenamiento falla para un fix se informa al error listener
 * y se deja un aviso durable para la próxima apertura sin abortar los demás.
 */
export async function persistGpsTaskData(
  data: unknown,
  storageOverride?: GpsTaskStorage,
): Promise<number> {
  const locations = extractLocations(data);
  if (locations.length === 0) return 0;
  let storage: GpsTaskStorage | null;
  try {
    storage = storageOverride ?? (await resolveStorage());
  } catch (error) {
    await reportGpsTaskFailure(null, error);
    return 0;
  }
  if (!storage) {
    await reportGpsTaskFailure(
      null,
      new Error('Almacenamiento durable de GPS no disponible en la tarea en segundo plano.'),
    );
    return 0;
  }
  let persisted = 0;
  for (const location of locations) {
    let now: Date | undefined;
    try {
      const fix = mapLocationObject(location);
      now = storage.now ? storage.now() : new Date();
      const result = await persistBufferedGpsFix(storage.db, fix, {
        now,
        generateId: storage.generateId,
      });
      if (result.saved) {
        persisted += 1;
      } else if (!result.duplicate) {
        await reportGpsTaskFailure(
          storage,
          new Error('No se pudo persistir el fix GPS en el buffer durable (SQLITE_FULL).'),
          now,
        );
      }
    } catch (error) {
      await reportGpsTaskFailure(storage, error, now);
    }
  }
  return persisted;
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
      if (listener) {
        handleGpsTaskData(data);
        return;
      }
      await persistGpsTaskData(data);
    });
    defined = true;
  } catch {
    // En Expo Go / plataformas sin TaskManager el servicio nativo no aplica.
  }
}

defineGpsTask();
