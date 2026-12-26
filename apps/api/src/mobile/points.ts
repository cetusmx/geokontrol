import {
  AppError,
  ERROR_CODES,
  PhonePointInputSchema,
  type PhonePointInput,
  type PointSyncResult,
} from '@geokontrol/core';
import type { PoolClient } from 'pg';
import {
  computeContentHash,
  normalizeAndStore,
  type StoreResult,
  type TelemetryEvent,
} from '@geokontrol/telemetry';
import { correctedDeviceTime, SyncItemError, type SyncClock, type SyncDeviceContext } from '../deliveries/events.js';

const MIN_SAFE_YEAR = 1;
const MAX_SAFE_YEAR = 9999;

function invalidBatch(fields: Record<string, string[]>): AppError {
  return new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Datos de entrada inválidos.', fields);
}

/**
 * Valida la estructura y rangos de cada punto (`PhonePointInput`) antes de
 * abrir transacciones. Un payload inválido rechaza el lote con 400 sin tocar
 * evidencia ni telemetría.
 */
export function parsePointSlots(rawPoints: unknown[]): PhonePointInput[] {
  const parsed: PhonePointInput[] = [];
  for (let index = 0; index < rawPoints.length; index += 1) {
    const result = PhonePointInputSchema.safeParse(rawPoints[index]);
    if (!result.success) {
      const fields: Record<string, string[]> = {};
      for (const issue of result.error.issues) {
        const path = issue.path.length > 0 ? issue.path.join('.') : '';
        const key = path ? `points.${index}.${path}` : `points.${index}`;
        const list = fields[key] ?? [];
        list.push(issue.message);
        fields[key] = list;
      }
      if (Object.keys(fields).length === 0) {
        fields[`points.${index}`] = ['Punto GPS inválido.'];
      }
      throw invalidBatch(fields);
    }
    parsed.push({
      ...result.data,
      id: result.data.id.toLowerCase(),
      tripId: result.data.tripId.toLowerCase(),
    });
  }
  return parsed;
}

/**
 * Aplica la corrección de reloj `capturedAt + (serverNow - deviceNow)` a un
 * punto crudo. Convierte el instante con offset a UTC y valida que el resultado
 * quede en un rango representable para no convertir un dato del teléfono en 500.
 */
export function correctedPointTimes(
  rawCapturedAt: string,
  clockOffsetMs: number,
): { deviceCapturedAt: Date; originTime: Date } {
  const deviceCapturedAt = new Date(rawCapturedAt);
  if (!Number.isFinite(deviceCapturedAt.getTime())) {
    throw new SyncItemError(ERROR_CODES.VALIDATION_ERROR, 'La fecha de captura del punto es inválida.');
  }
  const originTime = correctedDeviceTime(deviceCapturedAt, clockOffsetMs);
  const ms = originTime.getTime();
  if (!Number.isFinite(ms)) {
    throw new SyncItemError(
      ERROR_CODES.VALIDATION_ERROR,
      'La hora del punto queda fuera de rango después de corregir el reloj.',
    );
  }
  const year = originTime.getUTCFullYear();
  if (year < MIN_SAFE_YEAR || year > MAX_SAFE_YEAR) {
    throw new SyncItemError(
      ERROR_CODES.VALIDATION_ERROR,
      'La hora del punto queda fuera de rango después de corregir el reloj.',
    );
  }
  return { deviceCapturedAt, originTime };
}

export interface ProcessPhonePointParams {
  device: SyncDeviceContext;
  clock: SyncClock;
  input: PhonePointInput;
  appTimezone: string;
}

export interface ProcessPhonePointOutcome {
  result: PointSyncResult;
  postCommit: {
    stored: StoreResult;
    originTime: Date;
  } | null;
}

interface TripRow {
  id: string;
  unit_id: string;
  status: string;
}

/**
 * Procesa un punto GPS del teléfono en su transacción propia. La única
 * escritura de telemetría es `normalizeAndStore` de E05; tras aceptar un punto
 * nuevo se guarda la auditoría de reloj en `mobile_point_clock_audit`. Los
 * efectos post-commit quedan para el llamador, después del COMMIT.
 */
export async function processPhonePoint(
  client: PoolClient,
  params: ProcessPhonePointParams,
): Promise<ProcessPhonePointOutcome> {
  const { device, clock, input } = params;
  const { deviceCapturedAt, originTime } = correctedPointTimes(
    input.capturedAt,
    clock.clockOffsetMs,
  );

  if (!device.publishedTripId) {
    throw new SyncItemError(
      ERROR_CODES.SYNC_ITEM_OUTSIDE_AUTHORIZED_UNIT,
      'El teléfono no tiene un viaje publicado vigente.',
    );
  }
  const published = await client.query<{ unit_id: string }>(
    `SELECT unit_id FROM trips WHERE id = $1`,
    [device.publishedTripId],
  );
  const publishedUnitId = published.rows[0]?.unit_id;
  if (!publishedUnitId) {
    throw new SyncItemError(
      ERROR_CODES.SYNC_ITEM_OUTSIDE_AUTHORIZED_UNIT,
      'El viaje publicado del teléfono no existe.',
    );
  }

  const publication = await client.query<{ trip_id: string }>(
    `SELECT trip_id FROM mobile_publications
      WHERE mobile_device_id = $1 AND trip_id = $2`,
    [device.id, input.tripId],
  );
  if (!publication.rows[0]) {
    throw new SyncItemError(
      ERROR_CODES.SYNC_ITEM_OUTSIDE_AUTHORIZED_UNIT,
      'El viaje no está publicado para este teléfono.',
    );
  }

  const tripResult = await client.query<TripRow>(
    `SELECT id, unit_id, status FROM trips WHERE id = $1`,
    [input.tripId],
  );
  const trip = tripResult.rows[0];
  if (!trip || trip.unit_id !== publishedUnitId) {
    throw new SyncItemError(
      ERROR_CODES.SYNC_ITEM_OUTSIDE_AUTHORIZED_UNIT,
      'El viaje no pertenece a la unidad autorizada del teléfono.',
    );
  }
  if (trip.status === 'cancelado') {
    throw new SyncItemError(
      ERROR_CODES.DELIVERY_TRIP_CANCELLED,
      'El viaje fue cancelado; no admite puntos GPS.',
    );
  }
  if (trip.status === 'asignado') {
    throw new SyncItemError(
      ERROR_CODES.DELIVERY_TRIP_NOT_STARTED,
      'El viaje aún no está en curso.',
    );
  }
  if (trip.status !== 'en_curso' && trip.status !== 'cerrado') {
    throw new SyncItemError(
      ERROR_CODES.DELIVERY_TRIP_CANCELLED,
      'El viaje no admite puntos GPS.',
    );
  }

  // E05 deduplica la cuarentena por `payload.position.fixTime|latitude|longitude`.
  // El sobre crudo del teléfono no trae `position`; se añade una huella estable
  // por dispositivo y captura para que dos puntos distintos no colisionen en
  // cuarentena, conservando todos los campos originales del punto.
  const quarantineFixTime = `${input.capturedAt}|${device.clientId}`;
  const rawPayload = {
    ...input,
    position: {
      fixTime: quarantineFixTime,
      latitude: input.lat,
      longitude: input.lng,
    },
  };

  const event: TelemetryEvent = {
    source: 'telefono',
    identity: device.clientId,
    imei: null,
    unitId: trip.unit_id,
    deviceId: null,
    originTime,
    lat: input.lat,
    lng: input.lng,
    speedKmh: input.speedKmh,
    headingDeg: input.headingDeg,
    ignition: null,
    valid: input.hasFix,
    accuracyM: input.accuracyM,
    raw: rawPayload,
  };

  const stored = await normalizeAndStore(client, event, {
    appTimezone: params.appTimezone,
  });

  if (stored.outcome === 'accepted') {
    if (stored.pointId === null) {
      throw new Error('normalizeAndStore aceptó un punto sin pointId.');
    }
    await client.query(
      `INSERT INTO mobile_point_clock_audit (
         point_id, mobile_device_id, mobile_credential_id, unit_id,
         device_captured_at, clock_offset_ms, origin_time, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        stored.pointId,
        device.id,
        device.credentialId,
        trip.unit_id,
        deviceCapturedAt,
        clock.clockOffsetMs,
        originTime,
        clock.serverNow,
      ],
    );
    return {
      result: {
        id: input.id,
        status: 'sincronizado',
        duplicate: false,
        pointId: stored.pointId,
      },
      postCommit: { stored, originTime },
    };
  }

  if (stored.outcome === 'duplicated') {
    const hash = computeContentHash(event);
    const existingPoint = await client.query(
      `SELECT 1
         FROM telemetry_points
        WHERE origin_time = $1
          AND content_hash = $2
        LIMIT 1`,
      [originTime, hash],
    );
    if (existingPoint.rows.length > 0) {
      return {
        result: {
          id: input.id,
          status: 'sincronizado',
          duplicate: true,
          pointId: null,
        },
        postCommit: null,
      };
    }
    // Si no existe el punto, el duplicado es una cuarentena ya registrada:
    // se reporta como error permanente para no sacar el ítem en silencio.
    const quarantine = await client.query<{ reason: string | null }>(
      `SELECT reason
         FROM telemetry_quarantine
        WHERE source = 'telefono'
          AND imei IS NULL
          AND origin_time = $1
          AND payload->'position'->>'fixTime' = $2
        ORDER BY received_at DESC
        LIMIT 1`,
      [originTime, quarantineFixTime],
    );
    const reason = quarantine.rows[0]?.reason ?? 'fuera_de_ventana';
    return {
      result: {
        id: input.id,
        status: 'error',
        duplicate: false,
        pointId: null,
        code: ERROR_CODES.TELEMETRY_QUARANTINED,
        message: `Punto en cuarentena de E05: ${reason}.`,
      },
      postCommit: null,
    };
  }

  return {
    result: {
      id: input.id,
      status: 'error',
      duplicate: false,
      pointId: null,
      code: ERROR_CODES.TELEMETRY_QUARANTINED,
      message: `Punto en cuarentena de E05: ${stored.reason ?? 'fuera_de_ventana'}.`,
    },
    postCommit: null,
  };
}
