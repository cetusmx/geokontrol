import type { TelemetrySource } from '@geokontrol/core';
import { isPreferred, PHONE_MATCH_SECONDS, type PreferredPoint } from './geo.js';
import type { TelemetryQueryable } from './normalize.js';

/**
 * Escritura de la posición viva y de su pulso (`AD-31`, `AD-32`).
 *
 * La proyección es una fila por unidad que solo avanza por `origin_time`: un
 * punto atrasado se guarda en la historia y no la toca (`INV-6`). El estado de
 * reporte vive en `unit_reporting`, que se escribe con todo punto aceptado, de
 * cualquier fuente, y es lo que `KR-3.1` mide; nunca se infiere de aquí.
 */

export interface LivePositionPoint {
  unitId: string;
  pointId: string;
  seq: number;
  originTime: Date;
  lat: number;
  lng: number;
  source: TelemetrySource;
  speedKmh: number | null;
  headingDeg: number | null;
  ignition: boolean | null;
}

export interface ReportingPoint {
  unitId: string;
  originTime: Date;
  source: TelemetrySource;
  valid: boolean;
}

export interface SeqOptions {
  /**
   * Unidad y hora del punto que va a avanzar la posición. El contador solo
   * incrementa si la posición viva de esa unidad todavía está por detrás
   * (`AD-32`); sin unidad (una alerta o un viaje) siempre incrementa.
   */
  unitId?: string;
  originTime?: Date;
}

/**
 * Avanza la posición viva de la unidad. El `WHERE` del `DO UPDATE` es la regla
 * de `INV-6`: con un punto atrasado la sentencia no devuelve fila y no se emite
 * nada por el flujo. La fila guarda su fuente para que la pantalla la declare
 * (`INV-1`).
 */
export async function advanceLivePosition(
  client: TelemetryQueryable,
  point: LivePositionPoint,
): Promise<boolean> {
  const res = await client.query<{ unit_id: string }>(
    `INSERT INTO unit_live_position (
       unit_id, lat, lng, origin_time, source, speed_kmh, heading_deg,
       ignition, point_id, seq, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now())
     ON CONFLICT (unit_id) DO UPDATE
       SET lat = EXCLUDED.lat,
           lng = EXCLUDED.lng,
           origin_time = EXCLUDED.origin_time,
           source = EXCLUDED.source,
           speed_kmh = EXCLUDED.speed_kmh,
           heading_deg = EXCLUDED.heading_deg,
           ignition = EXCLUDED.ignition,
           point_id = EXCLUDED.point_id,
           seq = EXCLUDED.seq,
           updated_at = now()
     WHERE EXCLUDED.origin_time > unit_live_position.origin_time
     RETURNING unit_id`,
    [
      point.unitId,
      point.lat,
      point.lng,
      point.originTime,
      point.source,
      point.speedKmh,
      point.headingDeg,
      point.ignition,
      point.pointId,
      point.seq,
    ],
  );
  return res.rows.length > 0;
}

/**
 * Toma el siguiente número del contador único del despliegue (`AD-32`).
 *
 * Se incrementa bajo el bloqueo de fila, en orden de confirmación, y su `WHERE`
 * exige que la posición viva vaya a avanzar. Así un punto atrasado —o uno del
 * teléfono cubierto por el localizador— no consume número y el lector nunca
 * pierde un `seq` confirmado después.
 */
export async function nextSeq(
  client: TelemetryQueryable,
  options: SeqOptions = {},
): Promise<number | null> {
  const unitId = options.unitId ?? null;
  const originTime = options.originTime ?? null;
  const res = await client.query<{ last_seq: string | number }>(
    `UPDATE telemetry_stream_seq
        SET last_seq = last_seq + 1
      WHERE id = 1
        AND ($1::uuid IS NULL OR NOT EXISTS (
              SELECT 1
                FROM unit_live_position
               WHERE unit_id = $1::uuid
                 AND origin_time >= $2::timestamptz))
      RETURNING last_seq`,
    [unitId, originTime],
  );
  const row = res.rows[0];
  return row ? Number(row.last_seq) : null;
}

/**
 * Escribe el pulso de la unidad. Se llama con todo punto aceptado —también con
 * el atrasado y con el que no tiene fix—, porque mide el conducto y no el dato.
 * `last_seen_at` es la marca más reciente y no retrocede; `last_source` describe
 * el punto que la fijó.
 */
export async function touchReporting(
  client: TelemetryQueryable,
  point: ReportingPoint,
): Promise<void> {
  await client.query(
    `INSERT INTO unit_reporting (
       unit_id, last_seen_at, last_valid_point_at, last_source, updated_at
     )
     VALUES (
       $1,
       LEAST($2::timestamptz, now()),
       CASE WHEN $4 THEN LEAST($2::timestamptz, now()) END,
       $3,
       now()
     )
     ON CONFLICT (unit_id) DO UPDATE
       SET last_seen_at = GREATEST(unit_reporting.last_seen_at, EXCLUDED.last_seen_at),
           last_valid_point_at = CASE
             WHEN EXCLUDED.last_valid_point_at IS NULL THEN unit_reporting.last_valid_point_at
             ELSE GREATEST(
               COALESCE(unit_reporting.last_valid_point_at, EXCLUDED.last_valid_point_at),
               EXCLUDED.last_valid_point_at
             )
           END,
           last_source = CASE
             WHEN EXCLUDED.last_seen_at >= unit_reporting.last_seen_at THEN EXCLUDED.last_source
             ELSE unit_reporting.last_source
           END,
           updated_at = now()`,
    [point.unitId, point.originTime, point.source, point.valid],
  );
}

interface LocalizerRow {
  source: TelemetrySource;
  origin_time: Date | string;
  lat: string | number;
  lng: string | number;
}

/**
 * Localizadores válidos de la unidad en `[t - 90 s, t + 90 s]` (`AD-31`). La
 * ventana la acota la consulta y la regla de 50 m la confirma `isPreferred`,
 * que es la misma que aplican los lectores.
 */
export async function loadCoveringLocalizer(
  client: TelemetryQueryable,
  point: { unitId: string; originTime: Date; lat: number; lng: number },
): Promise<PreferredPoint[]> {
  const res = await client.query<LocalizerRow>(
    `SELECT source, origin_time, lat, lng
       FROM telemetry_points
      WHERE unit_id = $1
        AND source = 'localizador'
        AND valid
        AND origin_time BETWEEN
              $2::timestamptz - ($3::int * interval '1 second')
              AND $2::timestamptz + ($3::int * interval '1 second')`,
    [point.unitId, point.originTime, PHONE_MATCH_SECONDS],
  );
  return res.rows.map((row) => ({
    source: row.source,
    originTime: new Date(row.origin_time),
    lat: Number(row.lat),
    lng: Number(row.lng),
  }));
}

/**
 * ¿La posición viva debe avanzar con este punto? Un punto sin fix no la mueve
 * (es evidencia de bloqueo), uno del teléfono cubierto por el localizador se
 * guarda sin moverla (`E05-REQ-20`) y uno con hora futura tampoco: avanzaría la
 * proyección por delante del reloj y ningún punto real podría volver a moverla.
 * En los tres casos el punto se guarda y el pulso se escribe.
 */
export async function shouldAdvanceLivePosition(
  client: TelemetryQueryable,
  point: {
    unitId: string;
    originTime: Date;
    lat: number;
    lng: number;
    source: TelemetrySource;
    valid: boolean;
  },
  now: Date = new Date(),
): Promise<boolean> {
  if (!point.valid) return false;
  if (point.originTime.getTime() > now.getTime()) return false;
  if (point.source === 'localizador') return true;
  const neighbors = await loadCoveringLocalizer(client, point);
  return isPreferred(
    {
      source: point.source,
      originTime: point.originTime,
      lat: point.lat,
      lng: point.lng,
    },
    neighbors,
  );
}
