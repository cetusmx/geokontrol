import type { JourneyEntry } from '@geokontrol/core';
import type { JourneyDb } from './compartido.js';

export interface DispatchEventRow {
  id: string;
  entity_id: string;
  event_type: string;
  payload: unknown;
  author_id: string;
  created_at: Date | string;
}

export async function loadDispatchEventRows(
  db: JourneyDb,
  tripIds: string[],
): Promise<DispatchEventRow[]> {
  const eventRes = await db.query<DispatchEventRow>(
    // La bitácora se ordena por su hora de creación, que es la hora del
    // acto: un evento no se fecha con el reloj de la pantalla (`INV-2`).
    `SELECT id, entity_id, event_type, payload, author_id, created_at
               FROM dispatch_events
              WHERE entity_type = 'trip'
                AND entity_id = ANY($1::uuid[])
              ORDER BY created_at ASC, id ASC`,
    [tripIds],
  );
  return eventRes.rows;
}

export function dispatchEventEntries(rows: DispatchEventRow[]): JourneyEntry[] {
  const entries: JourneyEntry[] = [];
  for (const row of rows) {
    entries.push({
      kind: 'bitacora',
      originTime: new Date(row.created_at).toISOString(),
      payload: {
        id: row.id,
        tripId: row.entity_id,
        eventType: row.event_type,
        payload:
          row.payload !== null && typeof row.payload === 'object'
            ? (row.payload as Record<string, unknown>)
            : {},
        authorId: row.author_id,
        createdAt: new Date(row.created_at).toISOString(),
      },
    });
  }
  return entries;
}
