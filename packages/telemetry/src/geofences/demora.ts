import { DELIVERY_ALERT_MINUTES } from '@geokontrol/core';
import { openAlert } from '../alerts.js';
import type { TelemetryQueryable } from '../normalize.js';
import { minutesBetween, type EvaluateGeofencePoint, type TripRow } from './compartido.js';

interface DelayRow {
  id: string;
  eta_at: Date;
}

/**
 * Demora: la parada con pin cuyo ETA planeado más veinte minutos ya pasó y que
 * no tiene evidencia de arribo. Una sola alerta por parada; un `eta_at` nulo no
 * abre (`E05-REQ-31`).
 */
export async function evaluateDelays(
  client: TelemetryQueryable,
  options: { point: EvaluateGeofencePoint; trip: TripRow },
): Promise<void> {
  const { point, trip } = options;
  const delayed = await client.query<DelayRow>(
    `SELECT s.id, s.eta_at
       FROM trip_stops s
      WHERE s.trip_id = $1
        AND s.lat IS NOT NULL
        AND s.lng IS NOT NULL
        AND s.eta_at IS NOT NULL
        AND s.eta_at + ($2::int * interval '1 minute') < $3
        AND NOT EXISTS (
              SELECT 1
                FROM geofence_events e
               WHERE e.unit_id = $4
                 AND e.geofence_key = 'parada:' || s.id::text
                 AND e.event = 'entrada'
            )
        AND NOT EXISTS (
              SELECT 1
                FROM alerts a
               WHERE a.dedupe_key = 'demora:' || $1::uuid::text || ':' || s.id::text
            )
      ORDER BY s.sequence ASC`,
    [trip.id, DELIVERY_ALERT_MINUTES, point.originTime, point.unitId],
  );

  for (const stop of delayed.rows) {
    const etaAt = new Date(stop.eta_at);
    const dueAt = new Date(etaAt.getTime() + DELIVERY_ALERT_MINUTES * 60_000);
    await openAlert(client, {
      type: 'demora',
      unitId: point.unitId,
      tripId: trip.id,
      tripStopId: stop.id,
      originTime: dueAt,
      dedupeKey: `demora:${trip.id}:${stop.id}`,
      detail: {
        etaAt: etaAt.toISOString(),
        delayMinutes: Math.max(
          DELIVERY_ALERT_MINUTES,
          Math.floor(minutesBetween(etaAt, point.originTime)),
        ),
      },
    });
  }
}
