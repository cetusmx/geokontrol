import {
  AppError,
  ERROR_CODES,
  type TelemetrySource,
  type TripTrack,
  type TripTrackPoint,
} from '@geokontrol/core';
import type { JourneyDb } from './journey.js';

/**
 * Trayectoria real de un viaje (`E05-REQ-42`).
 *
 * Se sirve tal como se guardó: ordenada por hora de origen (`INV-2`) y con la
 * fuente declarada en cada punto (`INV-1`). No se aplica aquí la preferencia de
 * fuentes: esta lectura es la huella completa que `E08` comparará contra el
 * plan, y ocultar el punto del teléfono en ella haría imposible auditar el par
 * (`AD-31`). La presencia —la jornada y el mapa— sí la aplica.
 */

interface TripRow {
  id: string;
  unit_id: string;
  started_at: Date | string | null;
  closed_at: Date | string | null;
}

interface TrackPointRow {
  origin_time: Date | string;
  lat: string | number;
  lng: string | number;
  source: string;
  valid: boolean;
}

export interface LoadTrackOptions {
  tripId: string;
  now?: Date;
}

export async function loadTripTrack(
  db: JourneyDb,
  options: LoadTrackOptions,
): Promise<TripTrack> {
  const now = options.now ?? new Date();
  const tripRes = await db.query<TripRow>(
    `SELECT t.id, t.unit_id, t.started_at, t.closed_at
       FROM trips t
      WHERE t.id = $1`,
    [options.tripId],
  );
  const trip = tripRes.rows[0];
  if (!trip) {
    throw new AppError(404, ERROR_CODES.TRIP_NOT_FOUND, 'Viaje no encontrado.');
  }

  // Un viaje `asignado` todavía no salió: no hay trayectoria que leer, y
  // devolver la de la unidad antes de la salida sería inventarla.
  if (trip.started_at === null) {
    return { tripId: trip.id, points: [] };
  }

  const from = new Date(trip.started_at);
  const to = trip.closed_at === null ? now : new Date(trip.closed_at);
  const res = await db.query<TrackPointRow>(
    `SELECT origin_time, lat, lng, source, valid
       FROM telemetry_points
      WHERE unit_id = $1
        AND origin_time >= $2
        AND origin_time < $3
      ORDER BY origin_time ASC, source ASC`,
    [trip.unit_id, from, to],
  );

  const points: TripTrackPoint[] = res.rows.map((row) => ({
    lat: Number(row.lat),
    lng: Number(row.lng),
    at: new Date(row.origin_time).toISOString(),
    source: row.source as TelemetrySource,
    valid: row.valid,
  }));

  return { tripId: trip.id, points };
}
