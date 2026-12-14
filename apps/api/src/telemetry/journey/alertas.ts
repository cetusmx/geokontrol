import type { JourneyEntry } from '@geokontrol/core';
import { iso, type JourneyDb } from './compartido.js';

export interface AlertRow {
  id: string;
  type: string;
  status: string;
  unit_id: string;
  trip_id: string | null;
  trip_stop_id: string | null;
  opened_at: Date | string;
  origin_time: Date | string;
  detail: unknown;
  seq: string | number;
  resolved_at: Date | string | null;
  resolved_by: string | null;
  resolution_note: string | null;
}

export async function loadAlertRows(
  db: JourneyDb,
  unitId: string,
  from: Date,
  to: Date,
): Promise<AlertRow[]> {
  const alertRes = await db.query<AlertRow>(
    `SELECT a.id, a.type, a.status, a.unit_id, a.trip_id, a.trip_stop_id,
              a.opened_at, a.origin_time, a.detail, a.seq, a.resolved_at,
              a.resolved_by, a.resolution_note
         FROM alerts a
        WHERE a.unit_id = $1
          AND a.origin_time >= $2
          AND a.origin_time < $3
        ORDER BY a.origin_time ASC, a.id ASC`,
    [unitId, from, to],
  );
  return alertRes.rows;
}

export function alertEntries(
  rows: AlertRow[],
  unitCode: string,
): JourneyEntry[] {
  const entries: JourneyEntry[] = [];
  for (const row of rows) {
    entries.push({
      kind: 'alerta',
      originTime: new Date(row.origin_time).toISOString(),
      payload: {
        id: row.id,
        type: row.type,
        status: row.status,
        unitId: row.unit_id,
        unitCode,
        tripId: row.trip_id,
        tripStopId: row.trip_stop_id,
        openedAt: new Date(row.opened_at).toISOString(),
        originTime: new Date(row.origin_time).toISOString(),
        detail:
          row.detail !== null && typeof row.detail === 'object'
            ? (row.detail as Record<string, unknown>)
            : {},
        seq: Number(row.seq),
        resolvedAt: iso(row.resolved_at),
        resolvedBy: row.resolved_by,
        resolutionNote: row.resolution_note,
      },
    });
  }
  return entries;
}
