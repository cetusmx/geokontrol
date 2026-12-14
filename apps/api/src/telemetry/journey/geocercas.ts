import type { JourneyEntry } from '@geokontrol/core';
import type { JourneyDb } from './compartido.js';

export interface GeofenceRow {
  id: string;
  trip_id: string | null;
  geofence_kind: string;
  geofence_key: string;
  event: string;
  origin_time: Date | string;
  point_id: string;
}

export async function loadGeofenceRows(
  db: JourneyDb,
  unitId: string,
  from: Date,
  to: Date,
): Promise<GeofenceRow[]> {
  const geofenceRes = await db.query<GeofenceRow>(
    `SELECT id, trip_id, geofence_kind, geofence_key, event, origin_time, point_id
         FROM geofence_events
        WHERE unit_id = $1
          AND origin_time >= $2
          AND origin_time < $3
        ORDER BY origin_time ASC, id ASC`,
    [unitId, from, to],
  );
  return geofenceRes.rows;
}

export function geofenceEntries(rows: GeofenceRow[]): JourneyEntry[] {
  const entries: JourneyEntry[] = [];
  for (const row of rows) {
    entries.push({
      kind: 'geocerca',
      originTime: new Date(row.origin_time).toISOString(),
      payload: {
        id: row.id,
        tripId: row.trip_id,
        geofenceKind: row.geofence_kind,
        geofenceKey: row.geofence_key,
        event: row.event,
        pointId: row.point_id,
      },
    });
  }
  return entries;
}
