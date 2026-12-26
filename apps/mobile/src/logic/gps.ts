import {
  PHONE_GPS_INTERVAL_MOVING_SECONDS,
  PHONE_GPS_INTERVAL_STOPPED_SECONDS,
  PHONE_MOVING_SPEED_THRESHOLD_KMH,
  type PhonePointInput,
  type TripStatus,
} from '@geokontrol/core';
import type { LocalQueueDb, SaveQueueResult } from '../storage/localDb';
import { generateUuidV7 } from './uuidv7';

export type GpsUiState = 'activo' | 'en_pausa' | 'sin_permiso';

export interface RawGpsFix {
  latitude: number;
  longitude: number;
  accuracyM: number | null;
  speedMps: number | null;
  headingDeg: number | null;
  hasFix: boolean;
  capturedAt?: Date;
}

export interface GpsProvider {
  getPermissionStatus(): Promise<'granted' | 'denied'>;
  startForeground(
    onFix: (fix: RawGpsFix) => void,
    intervalSeconds: number,
    onError?: (error: unknown) => void,
  ): Promise<void>;
  stopForeground(): Promise<void>;
  getCurrentFix(): Promise<RawGpsFix | null>;
}

export interface GpsCaptureSnapshot {
  state: GpsUiState;
  activeTripId: string | null;
  lastAccuracyM: number | null;
  lastHasFix: boolean | null;
  lastCapturedAt: string | null;
  storageBlocked: boolean;
}

export interface GpsTripContext {
  tripId: string;
  unitId: string;
  tripStatus: TripStatus;
  credentialValid: boolean;
}

export interface GpsCaptureDeps {
  db: LocalQueueDb;
  provider: GpsProvider;
  now?: () => Date;
  generateId?: (now: Date) => Promise<string>;
  getTripContext: () => GpsTripContext | null;
  onSnapshot?: (snapshot: GpsCaptureSnapshot) => void;
  onQueueChanged?: () => void | Promise<void>;
  onSaveBlocked?: (reason: 'storage_blocked' | 'sqlite_full') => void;
  onError?: (error: unknown) => void;
}

/** Convierte m/s del sensor a km/h redondeado a 2 decimales. */
export function speedMpsToKmh(speedMps: number | null): number | null {
  if (speedMps === null || !Number.isFinite(speedMps) || speedMps < 0) return null;
  return Math.round(speedMps * 3.6 * 100) / 100;
}

/** Velocidad conocida >= 5 km/h usa 60 s; menor o desconocida usa 300 s. */
export function gpsIntervalSecondsForSpeed(speedKmh: number | null | undefined): number {
  if (
    typeof speedKmh === 'number' &&
    Number.isFinite(speedKmh) &&
    speedKmh >= PHONE_MOVING_SPEED_THRESHOLD_KMH
  ) {
    return PHONE_GPS_INTERVAL_MOVING_SECONDS;
  }
  return PHONE_GPS_INTERVAL_STOPPED_SECONDS;
}

export function normalizeGpsHeading(headingDeg: number | null): number | null {
  if (headingDeg === null || !Number.isFinite(headingDeg)) return null;
  const rounded = Math.round(headingDeg);
  return ((rounded % 360) + 360) % 360;
}

export function normalizeGpsAccuracy(accuracyM: number | null): number | null {
  if (accuracyM === null || !Number.isFinite(accuracyM) || accuracyM < 0) return null;
  return Math.round(accuracyM);
}

export function buildPhonePointInput(options: {
  id: string;
  tripId: string;
  capturedAt: Date;
  fix: RawGpsFix;
}): PhonePointInput {
  return {
    id: options.id,
    tripId: options.tripId,
    capturedAt: options.capturedAt.toISOString(),
    lat: options.fix.latitude,
    lng: options.fix.longitude,
    accuracyM: normalizeGpsAccuracy(options.fix.accuracyM),
    speedKmh: speedMpsToKmh(options.fix.speedMps),
    headingDeg: normalizeGpsHeading(options.fix.headingDeg),
    hasFix: options.fix.hasFix,
  };
}

/**
 * Encola un punto GPS de respaldo con su UUIDv7. Nunca descarta puntos por
 * precisión ni borra evidencia: si el almacenamiento está bloqueado o lleno,
 * devuelve `saved=false` y el punto simplemente no se guarda a medias.
 */
export async function saveGpsPointLocally(
  db: LocalQueueDb,
  input: { tripId: string; unitId: string; payload: PhonePointInput },
): Promise<SaveQueueResult> {
  return db.saveQueueItem({
    id: input.payload.id,
    kind: 'gps_point',
    tripId: input.tripId,
    unitId: input.unitId,
    payloadJson: JSON.stringify(input.payload),
    capturedAt: input.payload.capturedAt,
  });
}

/**
 * Controlador de captura GPS de respaldo. Solo captura mientras el viaje
 * publicado esté `en_curso` y la credencial sea válida; siempre envía puntos
 * como respaldo aunque la unidad tenga localizador. La cadencia se decide con
 * la última velocidad conocida (60 s / 300 s). No calcula ETA, alertas ni rutas.
 */
export class GpsCaptureController {
  private readonly deps: GpsCaptureDeps;
  private running = false;
  private providerStarted = false;
  private generation = 0;
  private state: GpsUiState = 'en_pausa';
  private activeTripId: string | null = null;
  private lastAccuracyM: number | null = null;
  private lastHasFix: boolean | null = null;
  private lastCapturedAt: string | null = null;
  private lastCaptureMs: number | null = null;
  private lastSpeedKmh: number | null = null;
  private storageBlocked = false;
  private ingestChain: Promise<unknown> = Promise.resolve();

  constructor(deps: GpsCaptureDeps) {
    this.deps = deps;
  }

  snapshot(): GpsCaptureSnapshot {
    return {
      state: this.state,
      activeTripId: this.activeTripId,
      lastAccuracyM: this.lastAccuracyM,
      lastHasFix: this.lastHasFix,
      lastCapturedAt: this.lastCapturedAt,
      storageBlocked: this.storageBlocked,
    };
  }

  private emit(): void {
    this.deps.onSnapshot?.(this.snapshot());
  }

  private now(): Date {
    return this.deps.now ? this.deps.now() : new Date();
  }

  private isCurrentTripActive(ctx: GpsTripContext | null): ctx is GpsTripContext {
    return (
      ctx !== null &&
      ctx.credentialValid &&
      ctx.tripStatus === 'en_curso'
    );
  }

  /** Sincroniza el servicio con el viaje/credencial vigentes. */
  async syncState(): Promise<void> {
    const ctx = this.deps.getTripContext();
    if (!this.isCurrentTripActive(ctx)) {
      // Siempre se detiene el proveedor nativo: tras morir el proceso el
      // controlador arranca sin memoria de un servicio huérfano de la corrida
      // anterior y debe apagarlo igualmente.
      await this.stop(true);
      return;
    }
    if (this.running && this.activeTripId === ctx.tripId) return;
    await this.start(ctx);
  }

  /** Reintenta la captura tras volver de ajustes del sistema. */
  async retryPermission(): Promise<void> {
    if (this.state === 'sin_permiso') {
      this.state = 'en_pausa';
      this.emit();
    }
    await this.syncState();
  }

  private async start(ctx: GpsTripContext): Promise<void> {
    const session = ++this.generation;
    if (this.providerStarted) {
      this.providerStarted = false;
      await this.deps.provider.stopForeground().catch(() => undefined);
    }
    this.running = false;
    this.activeTripId = ctx.tripId;

    let permission: 'granted' | 'denied';
    try {
      permission = await this.deps.provider.getPermissionStatus();
    } catch (error) {
      this.deps.onError?.(error);
      this.state = 'en_pausa';
      this.emit();
      return;
    }
    if (session !== this.generation) return;
    if (permission !== 'granted') {
      this.state = 'sin_permiso';
      this.emit();
      return;
    }

    this.running = true;
    this.state = 'activo';
    this.providerStarted = true;
    this.lastCaptureMs = null;
    this.lastSpeedKmh = null;
    this.storageBlocked = false;
    this.emit();
    try {
      await this.deps.provider.startForeground(
        (fix) => {
          void this.ingestFix(fix);
        },
        PHONE_GPS_INTERVAL_MOVING_SECONDS,
        (error) => this.handleProviderError(error),
      );
    } catch (error) {
      if (session === this.generation) {
        this.running = false;
        this.providerStarted = false;
        this.state = 'en_pausa';
        this.deps.onError?.(error);
        this.emit();
      }
      return;
    }
    if (session !== this.generation) {
      await this.deps.provider.stopForeground().catch(() => undefined);
      return;
    }
    try {
      const current = await this.deps.provider.getCurrentFix();
      if (current && session === this.generation && this.running) {
        await this.ingestFix(current);
      }
    } catch (error) {
      this.deps.onError?.(error);
    }
  }

  private handleProviderError(error: unknown): void {
    this.generation += 1;
    this.running = false;
    this.providerStarted = false;
    this.state = 'sin_permiso';
    this.deps.onError?.(error);
    void this.deps.provider.stopForeground().catch(() => undefined);
    this.emit();
  }

  async stop(forceProviderStop = false): Promise<void> {
    this.generation += 1;
    const wasStarted = this.providerStarted;
    this.running = false;
    this.providerStarted = false;
    this.activeTripId = null;
    this.state = 'en_pausa';
    if (wasStarted || forceProviderStop) {
      await this.deps.provider.stopForeground().catch(() => undefined);
    }
    this.emit();
  }

  /**
   * Recibe un fix del proveedor de ubicación (o de la prueba). Serializa las
   * entregas, aplica la cadencia de E05 según la velocidad del fix actual y
   * guarda el punto como respaldo si el viaje sigue en curso.
   */
  ingestFix(fix: RawGpsFix): Promise<boolean> {
    const next = this.ingestChain.then(() => this.ingestFixSerialized(fix));
    this.ingestChain = next.catch(() => undefined);
    return next;
  }

  private async ingestFixSerialized(fix: RawGpsFix): Promise<boolean> {
    if (!this.running || this.state !== 'activo') return false;
    const ctx = this.deps.getTripContext();
    if (!this.isCurrentTripActive(ctx)) {
      await this.stop();
      return false;
    }
    const now = this.now();
    const capturedAt = fix.capturedAt ?? now;
    const capturedMs = capturedAt.getTime();
    if (!Number.isFinite(capturedMs)) return false;
    const currentSpeedKmh = speedMpsToKmh(fix.speedMps);
    if (this.lastCaptureMs !== null) {
      const requiredMs = gpsIntervalSecondsForSpeed(currentSpeedKmh) * 1000;
      if (capturedMs - this.lastCaptureMs < requiredMs) return false;
    }
    const generateId = this.deps.generateId ?? generateUuidV7;
    const id = await generateId(now);
    const payload = buildPhonePointInput({
      id,
      tripId: ctx.tripId,
      capturedAt,
      fix,
    });
    const result = await saveGpsPointLocally(this.deps.db, {
      tripId: ctx.tripId,
      unitId: ctx.unitId,
      payload,
    });
    if (!result.saved) {
      this.storageBlocked = true;
      this.deps.onSaveBlocked?.(result.reason === 'sqlite_full' ? 'sqlite_full' : 'storage_blocked');
      this.emit();
      return false;
    }
    this.storageBlocked = false;
    this.lastAccuracyM = payload.accuracyM;
    this.lastHasFix = payload.hasFix;
    this.lastCapturedAt = payload.capturedAt;
    this.lastCaptureMs = capturedMs;
    this.lastSpeedKmh = payload.speedKmh;
    this.emit();
    await this.deps.onQueueChanged?.();
    return true;
  }
}
