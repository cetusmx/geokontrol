import type { TelemetryQueryable } from '../normalize.js';

/** Histéresis de entrada al corralón y de apertura de la salida de corredor. */
export const GEOFENCE_HYSTERESIS_MINUTES = 5;
export const GEOFENCE_HYSTERESIS_POINTS = 2;

/** Ventana del aviso de viaje sin cerrar tras el regreso planeado. */
export const TRIP_UNCLOSED_HOURS = 2;

export interface EvaluateGeofencePoint {
  unitId: string;
  pointId: string;
  originTime: Date;
  lat: number;
  lng: number;
}

export interface GeofenceEvaluationOptions {
  appTimezone: string;
}

/** Señal de arranque que el llamador dispara **después** del commit. */
export interface StartTripSignal {
  unitId: string;
  occurredAt: Date;
}

/**
 * Señal de cierre automático. Se dispara **después** del commit del punto: el
 * cierre abre su propia transacción y un fallo no revierte la evidencia
 * (`E05-REQ-51`). La hora es la del punto que completó la permanencia, nunca la
 * del servidor (`E05-REQ-52`).
 */
export interface CloseTripSignal {
  unitId: string;
  tripId: string;
  closedAt: Date;
}

export interface GeofenceEvaluation {
  startTrip: StartTripSignal | null;
  closeTrip: CloseTripSignal | null;
}

export interface SettingsRow {
  telemetry_corridor_width_m: number | string;
  telemetry_stop_radius_m: number | string;
}

export interface CorralonRow {
  id: string;
  lat: string | number;
  lng: string | number;
  radius_m: number | string;
}

export interface TripRow {
  id: string;
  status: string;
  planned_departure_at: Date;
  planned_return_at: Date | null;
  started_at: Date | null;
  operational_date: string;
}

export interface RouteRow {
  version: number;
  geometry: unknown;
}

export interface StopRow {
  id: string;
  sequence: number;
  trip_id?: string;
  lat: string | number | null;
  lng: string | number | null;
  eta_at: Date | null;
}

export interface StateRow {
  inside: boolean;
  since: Date;
  evidence_count: number;
}

export interface GeofenceSettings {
  corridorWidthM: number;
  stopRadiusM: number;
}

const DEFAULT_SETTINGS: GeofenceSettings = { corridorWidthM: 500, stopRadiusM: 150 };

export function toNumber(value: string | number | null | undefined, fallback: number): number {
  if (value === null || value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function minutesBetween(from: Date, to: Date): number {
  return (to.getTime() - from.getTime()) / 60_000;
}

/**
 * `evidence_count` es `SMALLINT` y solo importa hasta la histéresis: una unidad
 * estacionada días no debe desbordar la columna y convertir el punto en un 5xx.
 */
export function capEvidence(count: number): number {
  return Math.min(count, GEOFENCE_HYSTERESIS_POINTS);
}

export async function loadSettings(client: TelemetryQueryable): Promise<GeofenceSettings> {
  const res = await client.query<SettingsRow>(
    `SELECT telemetry_corridor_width_m, telemetry_stop_radius_m
       FROM company_settings
      WHERE id = 1`,
  );
  const row = res.rows[0];
  if (!row) return DEFAULT_SETTINGS;
  return {
    corridorWidthM: toNumber(row.telemetry_corridor_width_m, DEFAULT_SETTINGS.corridorWidthM),
    stopRadiusM: toNumber(row.telemetry_stop_radius_m, DEFAULT_SETTINGS.stopRadiusM),
  };
}

/** Sin corralón no se evalúa esa geocerca y no se inventa una (`E05-REQ-39`). */
export async function loadCorralon(client: TelemetryQueryable): Promise<CorralonRow | null> {
  const res = await client.query<CorralonRow>(
    `SELECT id, lat, lng, radius_m
       FROM geofences
      WHERE kind = 'corralon' AND is_active
      ORDER BY id
      LIMIT 1`,
  );
  return res.rows[0] ?? null;
}

export async function loadOpenTrip(
  client: TelemetryQueryable,
  unitId: string,
): Promise<TripRow | null> {
  const res = await client.query<TripRow>(
    `SELECT id, status, planned_departure_at, planned_return_at, started_at,
            operational_date::text AS operational_date
       FROM trips
      WHERE unit_id = $1
        AND status IN ('asignado', 'en_curso')
      ORDER BY trip_number ASC
      LIMIT 1`,
    [unitId],
  );
  return res.rows[0] ?? null;
}

export async function loadState(
  client: TelemetryQueryable,
  unitId: string,
  key: string,
): Promise<StateRow | null> {
  const res = await client.query<StateRow>(
    `SELECT inside, since, evidence_count
       FROM unit_geofence_state
      WHERE unit_id = $1 AND geofence_key = $2`,
    [unitId, key],
  );
  const row = res.rows[0];
  if (!row) return null;
  return {
    inside: row.inside,
    since: new Date(row.since),
    evidence_count: Number(row.evidence_count),
  };
}

export async function saveState(
  client: TelemetryQueryable,
  point: EvaluateGeofencePoint,
  key: string,
  state: StateRow,
): Promise<void> {
  await client.query(
    `INSERT INTO unit_geofence_state (
       unit_id, geofence_key, inside, since, evidence_count, last_point_id
     )
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (unit_id, geofence_key) DO UPDATE
       SET inside = EXCLUDED.inside,
           since = EXCLUDED.since,
           evidence_count = EXCLUDED.evidence_count,
           last_point_id = EXCLUDED.last_point_id`,
    [point.unitId, key, state.inside, state.since, state.evidence_count, point.pointId],
  );
}

/**
 * Escribe el cruce como evidencia. La llave de idempotencia incluye la hora de
 * origen, así que volver a evaluar el mismo cruce no agrega una fila
 * (`E05-REQ-26`). En el corralón la fila `entrada` se fecha con el punto que
 * completó la permanencia —el mismo `originTime` que recibe esta función—, no
 * con el inicio de la estancia: el `since` solo sirve para decidir si la
 * permanencia ya se cumplió.
 */
export async function insertEvent(
  client: TelemetryQueryable,
  options: {
    point: EvaluateGeofencePoint;
    tripId: string | null;
    kind: 'corredor' | 'parada' | 'corralon';
    key: string;
    event: 'entrada' | 'salida';
    originTime: Date;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO geofence_events (
       unit_id, trip_id, geofence_kind, geofence_key, event, origin_time, point_id
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT ON CONSTRAINT geofence_events_idempotent DO NOTHING`,
    [
      options.point.unitId,
      options.tripId,
      options.kind,
      options.key,
      options.event,
      options.originTime,
      options.point.pointId,
    ],
  );
}
