import { PhonePointInputSchema } from '@geokontrol/core';
import type { BufferedGpsFixRow, LocalQueueDb } from '../storage/localDb';
import {
  buildPhonePointInput,
  type RawGpsFix,
} from './gps';
import { generateUuidV7 } from './uuidv7';

export interface BufferedGpsFixPayload {
  latitude: number;
  longitude: number;
  accuracyM: number | null;
  speedMps: number | null;
  headingDeg: number | null;
  hasFix: boolean;
  capturedAt: string;
}

export interface FlushBufferedGpsFixesResult {
  restored: number;
  duplicates: number;
  retained: number;
}

export interface PersistBufferedGpsFixResult {
  saved: boolean;
  duplicate: boolean;
  id: string;
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function gpsFixBufferKey(payload: BufferedGpsFixPayload): string {
  return JSON.stringify([
    payload.capturedAt,
    payload.latitude,
    payload.longitude,
    payload.accuracyM,
    payload.speedMps,
    payload.headingDeg,
    payload.hasFix,
  ]);
}

export function toBufferedGpsFixPayload(
  fix: RawGpsFix,
  capturedAt: Date,
): BufferedGpsFixPayload {
  return {
    latitude: fix.latitude,
    longitude: fix.longitude,
    accuracyM: finiteOrNull(fix.accuracyM),
    speedMps: finiteOrNull(fix.speedMps),
    headingDeg: finiteOrNull(fix.headingDeg),
    hasFix: Boolean(fix.hasFix),
    capturedAt: capturedAt.toISOString(),
  };
}

/**
 * Persiste un fix crudo recibido por la tarea headless en el buffer durable de
 * SQLite. Conserva `capturedAt` crudo (INV-2) y usa el UUIDv7 del dispositivo
 * como id del futuro `PhonePointInput`; el servidor seguirá corrigiendo la hora.
 */
export async function persistBufferedGpsFix(
  db: LocalQueueDb,
  fix: RawGpsFix,
  options: {
    now?: Date;
    generateId?: (now: Date) => Promise<string>;
  } = {},
): Promise<PersistBufferedGpsFixResult> {
  const now = options.now ?? new Date();
  const capturedAt =
    fix.capturedAt && Number.isFinite(fix.capturedAt.getTime())
      ? fix.capturedAt
      : now;
  const payload = toBufferedGpsFixPayload(fix, capturedAt);
  const payloadJson = JSON.stringify(payload);
  const routeCache = await db.getRouteSheetCache();
  const id = await (options.generateId ?? generateUuidV7)(now);
  const result = await db.saveBufferedGpsFix({
    id,
    fixKey: gpsFixBufferKey(payload),
    tripId: routeCache?.tripId ?? null,
    unitId: routeCache?.unitId ?? null,
    capturedAt: payload.capturedAt,
    receivedAt: now.toISOString(),
    payloadJson,
  });
  return { ...result, id };
}

function parseBufferedGpsFixPayload(
  row: BufferedGpsFixRow,
): BufferedGpsFixPayload | null {
  try {
    const raw = JSON.parse(row.payloadJson) as Record<string, unknown>;
    const latitude = raw.latitude;
    const longitude = raw.longitude;
    if (
      typeof latitude !== 'number' ||
      !Number.isFinite(latitude) ||
      typeof longitude !== 'number' ||
      !Number.isFinite(longitude)
    ) {
      return null;
    }
    const capturedAt =
      typeof raw.capturedAt === 'string' ? raw.capturedAt : row.capturedAt;
    return {
      latitude,
      longitude,
      accuracyM: finiteOrNull(raw.accuracyM),
      speedMps: finiteOrNull(raw.speedMps),
      headingDeg: finiteOrNull(raw.headingDeg),
      hasFix: Boolean(raw.hasFix),
      capturedAt,
    };
  } catch {
    return null;
  }
}

/**
 * Vuelca el buffer durable de fixes headless a `queue_items` usando el viaje y
 * la unidad de la hoja publicada en caché (INV-15). Es idempotente: cada fila
 * conserva su UUIDv7 y se retira del buffer al quedar en cola; un vaciado
 * repetido no crea duplicados. Si no hay hoja publicada o el fix está corrupto,
 * la fila se conserva para el siguiente arranque (INV-14).
 */
export async function flushBufferedGpsFixesToQueue(
  db: LocalQueueDb,
  options: { now?: () => Date } = {},
): Promise<FlushBufferedGpsFixesResult> {
  const nowFn = options.now ?? (() => new Date());
  const cache = await db.getRouteSheetCache();
  const rows = await db.listBufferedGpsFixes();
  if (!cache && rows.length > 0 && rows.every((row) => !row.tripId || !row.unitId)) {
    return { restored: 0, duplicates: 0, retained: rows.length };
  }
  let restored = 0;
  let duplicates = 0;
  let retained = 0;
  for (const row of rows) {
    try {
      const tripId = row.tripId ?? cache?.tripId ?? null;
      const unitId = row.unitId ?? cache?.unitId ?? null;
      if (!tripId || !unitId) {
        retained += 1;
        continue;
      }
      const payload = parseBufferedGpsFixPayload(row);
      if (!payload) {
        retained += 1;
        continue;
      }
      const capturedAt = new Date(payload.capturedAt);
      if (!Number.isFinite(capturedAt.getTime())) {
        retained += 1;
        continue;
      }
      const fix: RawGpsFix = {
        latitude: payload.latitude,
        longitude: payload.longitude,
        accuracyM: payload.accuracyM,
        speedMps: payload.speedMps,
        headingDeg: payload.headingDeg,
        hasFix: payload.hasFix,
        capturedAt,
      };
      const input = buildPhonePointInput({
        id: row.id,
        tripId,
        capturedAt,
        fix,
      });
      const parsed = PhonePointInputSchema.safeParse(input);
      if (!parsed.success) {
        retained += 1;
        continue;
      }
      const outcome = await db.restoreBufferedGpsFixToQueue({
        bufferId: row.id,
        itemId: row.id,
        tripId,
        unitId,
        payloadJson: JSON.stringify(parsed.data),
        capturedAt: parsed.data.capturedAt,
        flushedAt: nowFn().toISOString(),
      });
      if (outcome === 'restored') restored += 1;
      else if (outcome === 'duplicate') duplicates += 1;
      else retained += 1;
    } catch {
      // Un fallo de una fila no bloquea las demás ni tumba el arranque; la
      // fila sigue activa en el buffer para el siguiente intento.
      retained += 1;
    }
  }
  return { restored, duplicates, retained };
}
