import crypto from 'node:crypto';
import type { QuarantineReason, TelemetrySource } from '@geokontrol/core';
import {
  evaluateGeofences,
  recordCorralonEntryFromHistory,
  type CloseTripSignal,
  type StartTripSignal,
} from './geofences.js';
import {
  advanceLivePosition,
  nextSeq,
  shouldAdvanceLivePosition,
  touchReporting,
} from './live.js';
import { partitionNameFor } from './partitions.js';
import { isPointValid, type TelemetryEvent } from './traccar.js';

/**
 * El normalizador: único camino de escritura de telemetría (`AD-8`, `AD-29`).
 * Corre en la transacción del llamador —el push abre una por posición y el
 * barrido una por punto— y nunca hace `COMMIT` por su cuenta.
 */

/**
 * Superficie mínima de base que necesita el normalizador. Es estructural para
 * que valga un `Pool`, un `PoolClient` o el doble de las pruebas sin arrastrar
 * los tipos de `pg` a la API pública del paquete.
 */
export interface TelemetryQueryable {
  query<T = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[]; rowCount: number | null }>;
}

/** `speed_kmh` es `NUMERIC(6,2)`: por encima de este valor la columna desborda. */
export const MAX_SPEED_KMH = 9999.99;

/** `accuracy_m` es `SMALLINT`. */
export const MAX_ACCURACY_M = 32767;

/**
 * Un punto con la hora más adelante que esto no es telemetría: es un reloj
 * roto. Se cuarentena `fuera_de_ventana` en vez de dejar que envenene el pulso
 * del equipo y el estado de reporte.
 */
export const MAX_CLOCK_SKEW_MS = 24 * 60 * 60_000;

function sanitizeSpeed(value: number | null): number | null {
  if (value === null || !Number.isFinite(value) || value < 0 || value > MAX_SPEED_KMH) return null;
  return Math.round(value * 100) / 100;
}

function sanitizeAccuracy(value: number | null): number | null {
  if (value === null || !Number.isFinite(value) || value < 0) return null;
  return Math.min(Math.round(value), MAX_ACCURACY_M);
}

/** `voltage_v` es `NUMERIC(5,2)` con `CHECK 0..60`; fuera de rango es nulo. */
function sanitizeVoltage(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  if (value < 0 || value > 60) return null;
  return Math.round(value * 100) / 100;
}

export type StoreOutcome = 'accepted' | 'duplicated' | 'quarantined';

export interface StoreResult {
  outcome: StoreOutcome;
  pointId: string | null;
  reason: QuarantineReason | null;
  /** Unidad resuelta del punto ya guardado; `null` en cuarentena o duplicado. */
  unitId: string | null;
  /**
   * Señal de arranque de la unidad cuando el punto probó la salida del
   * corralón. Se dispara **después** del commit: la transición del viaje vive
   * en E02 y abre su propia transacción (`INV-3`, `AD-37`).
   */
  startTrip: StartTripSignal | null;
  /**
   * Señal de cierre cuando el punto completó la permanencia en el corralón
   * dentro de la compuerta del regreso. Se dispara **después** del commit: un
   * fallo del cierre no puede revertir el punto que lo probó (`E05-REQ-51`).
   */
  closeTrip: CloseTripSignal | null;
}

export interface NormalizeOptions {
  /** Zona de la instalación para la fecha operativa y el aviso del corralón. */
  appTimezone?: string;
}

/** La zona por defecto del despliegue; el llamador pasa `APP_TIMEZONE`. */
export const DEFAULT_APP_TIMEZONE = 'America/Mexico_City';

export interface QuarantineEntry {
  imei: string | null;
  source: TelemetrySource;
  originTime: Date | null;
  reason: QuarantineReason;
  payload: unknown;
}

/**
 * Llave de contenido: `sha256(source | identidad | origin_time UTC | lat 6
 * decimales | lng 6 decimales)`. Incluye `source` para que un punto del teléfono
 * y uno del localizador en el mismo segundo no colisionen: se guardan los dos y
 * la deduplicación es de lectura (`AD-31`).
 */
export function computeContentHash(
  point: Pick<TelemetryEvent, 'source' | 'identity' | 'originTime' | 'lat' | 'lng'>,
): Buffer {
  const key = [
    point.source,
    point.identity,
    point.originTime.toISOString(),
    point.lat.toFixed(6),
    point.lng.toFixed(6),
  ].join('|');
  return crypto.createHash('sha256').update(key, 'utf8').digest();
}

/** `BEGIN`/`COMMIT` sobre un cliente ya tomado (el barrido sostiene su advisory lock ahí). */
export async function withTransactionOnClient<T>(
  client: TelemetryQueryable,
  fn: (client: TelemetryQueryable) => Promise<T>,
): Promise<T> {
  await client.query('BEGIN');
  try {
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

/** Lo que no resuelve se guarda crudo y visible; nunca se descarta (D-6). */
export async function storeQuarantine(
  client: TelemetryQueryable,
  entry: QuarantineEntry,
): Promise<StoreResult> {
  // El mismo sobre puede llegar dos veces: el solape de 10 minutos del barrido
  // y un reintento de Traccar repiten puntos ya guardados. La cuarentena no
  // tiene llave de idempotencia ni admite limpieza (INV-17), así que una fila
  // idéntica no se vuelve a insertar.
  //
  // La comparación usa una huella estable de lo que importa —el `fixTime` crudo
  // y las coordenadas—, no el JSON completo: Traccar renumera `position.id` y
  // recalcula `serverTime` entre reintentos, y esos campos volátiles harían que
  // cada reenvío pareciera distinto y la tabla creciera sin techo.
  const inserted = await client.query<{ id: string }>(
    `INSERT INTO telemetry_quarantine (imei, source, origin_time, reason, payload)
     SELECT $1, $2, $3, $4, $5::jsonb
      WHERE NOT EXISTS (
        SELECT 1
          FROM telemetry_quarantine
         WHERE imei IS NOT DISTINCT FROM $1
           AND source = $2
           AND origin_time IS NOT DISTINCT FROM $3
           AND reason = $4
           AND md5(concat_ws('|',
                 coalesce(payload->'position'->>'fixTime', ''),
                 coalesce(payload->'position'->>'latitude', ''),
                 coalesce(payload->'position'->>'longitude', '')
               )) = md5(concat_ws('|',
                 coalesce(($5::jsonb)->'position'->>'fixTime', ''),
                 coalesce(($5::jsonb)->'position'->>'latitude', ''),
                 coalesce(($5::jsonb)->'position'->>'longitude', '')
               ))
      )
     RETURNING id`,
    [
      entry.imei,
      entry.source,
      entry.originTime,
      entry.reason,
      JSON.stringify(entry.payload ?? null),
    ],
  );
  return inserted.rows[0]
    ? {
        outcome: 'quarantined',
        pointId: null,
        reason: entry.reason,
        unitId: null,
        startTrip: null,
        closeTrip: null,
      }
    : {
        outcome: 'duplicated',
        pointId: null,
        reason: null,
        unitId: null,
        startTrip: null,
        closeTrip: null,
      };
}

/** Un evento que no se puede guardar como punto se cuarentena con su sobre original. */
export async function quarantineEvent(
  client: TelemetryQueryable,
  event: TelemetryEvent,
  reason: QuarantineReason,
): Promise<StoreResult> {
  return storeQuarantine(client, {
    imei: event.imei,
    source: event.source,
    originTime: event.originTime,
    reason,
    payload: serializablePayload(event),
  });
}

function serializablePayload(event: TelemetryEvent): unknown {
  if (event.raw !== undefined) return event.raw;
  const { raw: _raw, ...rest } = event;
  return { ...rest, originTime: event.originTime.toISOString() };
}

interface DeviceRow {
  id: string;
  unit_id: string | null;
}

async function loadDevice(
  client: TelemetryQueryable,
  imei: string,
): Promise<DeviceRow | null> {
  const res = await client.query<DeviceRow>(
    'SELECT id, unit_id FROM devices WHERE imei = $1 AND is_active',
    [imei],
  );
  return res.rows[0] ?? null;
}

/**
 * ¿Existe la partición mensual del punto? Un `fixTime` fuera del rango sembrado
 * —un equipo con la hora muy corrida, o un mes que la migración todavía no
 * cubre— haría fallar el `INSERT` y el push respondería 5xx, así que Traccar
 * reintentaría el mismo sobre para siempre. El punto se cuarentena en vez de
 * romper la ingesta entera.
 */
async function hasMonthPartition(
  client: TelemetryQueryable,
  originTime: Date,
): Promise<boolean> {
  const res = await client.query<{ name: string | null }>(
    'SELECT to_regclass($1)::text AS name',
    [partitionNameFor(originTime)],
  );
  return res.rows[0]?.name != null;
}

/**
 * Guarda el punto, o lo repite sin efecto si ya existe.
 *
 * La inserción es idempotente por la llave de contenido (D-5): un reintento de
 * Traccar no duplica. Un punto atrasado se inserta por su hora de origen sin
 * mover la posición viva ni abrir alertas (`INV-6`). La proyección se escribe
 * solo cuando el `INSERT` devolvió fila: un duplicado no vuelve a tocar el pulso
 * ni el contador del flujo.
 */
export async function normalizeAndStore(
  client: TelemetryQueryable,
  event: TelemetryEvent,
  options: NormalizeOptions = {},
): Promise<StoreResult> {
  let unitId = event.unitId ?? null;
  let deviceId = event.deviceId ?? null;

  if (event.source === 'localizador') {
    const device = event.imei === null ? null : await loadDevice(client, event.imei);
    if (!device || device.unit_id === null) {
      // IMEI sin fila, inactivo o sin unidad: nunca es 4xx (D-6).
      return await quarantineEvent(client, event, 'imei_sin_unidad');
    }
    deviceId = device.id;
    unitId = device.unit_id;
  }

  if (unitId === null) {
    // Un punto del teléfono llega con su unidad resuelta por E03.
    return await quarantineEvent(client, event, 'imei_sin_unidad');
  }

  if (!(await hasMonthPartition(client, event.originTime))) {
    return await quarantineEvent(client, event, 'fuera_de_ventana');
  }

  if (event.originTime.getTime() > Date.now() + MAX_CLOCK_SKEW_MS) {
    // Un reloj un día adelantado no es telemetría: se cuarentena para que no
    // deje el pulso del equipo en el futuro ni el estado en «reportando».
    return await quarantineEvent(client, event, 'fuera_de_ventana');
  }

  const valid = isPointValid(event);
  const contentHash = computeContentHash(event);

  const voltageV = sanitizeVoltage(event.voltageV);
  const inserted = await client.query<{ id: string }>(
    `INSERT INTO telemetry_points (
       unit_id, device_id, source, origin_time, lat, lng,
       speed_kmh, heading_deg, ignition, valid, accuracy_m, content_hash,
       voltage_v
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT ON CONSTRAINT telemetry_points_content_key DO NOTHING
     RETURNING id`,
    [
      unitId,
      deviceId,
      event.source,
      event.originTime,
      event.lat,
      event.lng,
      sanitizeSpeed(event.speedKmh),
      event.headingDeg,
      event.ignition,
      valid,
      // `accuracy_m` es SMALLINT: una precisión absurda no debe desbordar la
      // columna y convertir el punto en un 5xx que Traccar reintenta sin fin.
      sanitizeAccuracy(event.accuracyM),
      contentHash,
      voltageV,
    ],
  );

  const row = inserted.rows[0];
  if (!row) {
    return {
      outcome: 'duplicated',
      pointId: null,
      reason: null,
      unitId: null,
      startTrip: null,
      closeTrip: null,
    };
  }

  // La proyección se escribe solo cuando el INSERT devolvió fila: un duplicado
  // no vuelve a tocar el pulso, el cursor ni la salud del equipo.
  if (deviceId !== null) {
    await touchDevice(
      client,
      deviceId,
      event.originTime,
      valid,
      voltageV,
      event.firmware ?? null,
    );
    await upsertCursor(client, deviceId, event.originTime);
  }

  // El pulso es de la unidad y de cualquier fuente (AD-32): un punto del
  // teléfono movió `unit_reporting` en la historia 1 y un punto atrasado
  // describe igual el conducto. Se escribe fuera del `if (deviceId !== null)`:
  // un punto del teléfono no tiene equipo.
  await touchReporting(client, {
    unitId,
    originTime: event.originTime,
    source: event.source,
    valid,
  });

  // La posición viva solo avanza si el punto es válido y no está cubierto por
  // un localizador (AD-31); el `seq` se toma antes de escribir y su `WHERE`
  // exige que la posición vaya a avanzar, así que un atrasado no consume
  // número ni emite evento (INV-6, AD-32).
  let advanced = false;
  if (await shouldAdvanceLivePosition(client, { ...event, unitId, valid })) {
    const seq = await nextSeq(client, { unitId, originTime: event.originTime });
    if (seq !== null) {
      advanced = await advanceLivePosition(client, {
        unitId,
        pointId: row.id,
        seq,
        originTime: event.originTime,
        lat: event.lat,
        lng: event.lng,
        source: event.source,
        speedKmh: sanitizeSpeed(event.speedKmh),
        headingDeg: event.headingDeg,
        ignition: event.ignition,
      });
    }
  }

  // Solo el punto que de verdad movió la posición viva evalúa todas las
  // geocercas y abre alertas. El atrasado válido solo deriva la evidencia de
  // entrada al corralón desde sus puntos preferidos, sin estado ni viaje
  // (`INV-4`, `INV-6`). La evaluación corre en esta misma transacción; el
  // arranque y el cierre se disparan después del commit.
  const point = {
    unitId,
    pointId: row.id,
    originTime: event.originTime,
    lat: event.lat,
    lng: event.lng,
  };
  let startTrip: StartTripSignal | null = null;
  let closeTrip: CloseTripSignal | null = null;
  if (advanced) {
    const evaluation = await evaluateGeofences(
      client,
      point,
      { appTimezone: options.appTimezone ?? DEFAULT_APP_TIMEZONE },
    );
    startTrip = evaluation.startTrip;
    closeTrip = evaluation.closeTrip;
  } else if (valid && event.originTime.getTime() <= Date.now()) {
    await recordCorralonEntryFromHistory(client, point);
  }

  return {
    outcome: 'accepted',
    pointId: row.id,
    reason: null,
    unitId,
    startTrip,
    closeTrip,
  };
}

/**
 * `last_seen_at` es la última posición aceptada —con o sin fix— y
 * `last_point_at` la última con `valid = true`. `KR-3.1` no se mide aquí: se
 * mide en `unit_reporting`, que llega con la historia 2 (`AD-32`).
 */
async function touchDevice(
  client: TelemetryQueryable,
  deviceId: string,
  originTime: Date,
  valid: boolean,
  voltageV: number | null,
  firmware: string | null,
): Promise<void> {
  // La proyección de voltaje y firmware reportado avanza sólo si el punto es
  // más nuevo por `origin_time` que lo ya proyectado (AD-71). Un punto atrasado
  // actualiza `last_seen_at` con la misma regla, pero no pisa el último voltaje
  // ni la sugerencia de firmware.
  await client.query(
    `UPDATE devices
        SET last_seen_at = LEAST(GREATEST(last_seen_at, $2), now()),
            last_point_at = CASE
              WHEN $3 THEN LEAST(GREATEST(last_point_at, $2), now())
              ELSE last_point_at
            END,
            last_voltage_v = CASE
              WHEN $4::numeric IS NOT NULL
               AND (last_voltage_at IS NULL OR $2 > last_voltage_at)
              THEN $4::numeric
              ELSE last_voltage_v
            END,
            last_voltage_at = CASE
              WHEN $4::numeric IS NOT NULL
               AND (last_voltage_at IS NULL OR $2 > last_voltage_at)
              THEN LEAST($2, now())
              ELSE last_voltage_at
            END,
            last_voltage_source = CASE
              WHEN $4::numeric IS NOT NULL
               AND (last_voltage_at IS NULL OR $2 > last_voltage_at)
              THEN 'reporte'
              ELSE last_voltage_source
            END,
            last_reported_firmware = CASE
              WHEN $5::text IS NOT NULL
               AND (last_reported_firmware_at IS NULL OR $2 > last_reported_firmware_at)
              THEN $5::text
              ELSE last_reported_firmware
            END,
            last_reported_firmware_at = CASE
              WHEN $5::text IS NOT NULL
               AND (last_reported_firmware_at IS NULL OR $2 > last_reported_firmware_at)
              THEN LEAST($2, now())
              ELSE last_reported_firmware_at
            END,
            updated_at = now()
      WHERE id = $1`,
    [deviceId, originTime, valid, voltageV, firmware],
  );
}

/**
 * El cursor vive en la base y lo comparten push y barrido (`AD-11`, `AD-30`).
 * El push solo crea la fila con su primer punto y la empuja hacia adelante; la
 * marca de barrido la escribe el worker.
 *
 * Un `origin_time` futuro —un equipo con la hora adelantada— dejaría el cursor
 * por delante de `now()`, y el barrido pediría `from > to`: el equipo se quedaría
 * sin barrido. Por eso el valor se limita a `now()`.
 */
async function upsertCursor(
  client: TelemetryQueryable,
  deviceId: string,
  originTime: Date,
): Promise<void> {
  await client.query(
    `INSERT INTO ingest_cursors (device_id, last_origin_time, last_swept_at)
     VALUES ($1, LEAST($2, now()), now())
     ON CONFLICT (device_id) DO UPDATE
       SET last_origin_time = LEAST(
             GREATEST(ingest_cursors.last_origin_time, EXCLUDED.last_origin_time),
             now()
           ),
           updated_at = now()`,
    [deviceId, originTime],
  );
}
