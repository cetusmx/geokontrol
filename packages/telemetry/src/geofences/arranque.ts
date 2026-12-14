import { resolveAlertAutomatically } from '../alerts.js';
import type { TelemetryQueryable } from '../normalize.js';
import type { EvaluateGeofencePoint, TripRow } from './compartido.js';

/** Ventana del aviso de arranque mudo, en los dos sentidos. */
export const START_NO_TELEMETRY_WINDOW_MINUTES = 30;

/**
 * Un punto válido dentro de los treinta minutos siguientes al arranque cierra
 * el aviso de arranque mudo (`E05-REQ-32`).
 */
export async function resolveStartAlert(
  client: TelemetryQueryable,
  trip: TripRow,
  point: EvaluateGeofencePoint,
): Promise<void> {
  if (trip.started_at === null) return;
  const startedAt = new Date(trip.started_at);
  const windowMs = START_NO_TELEMETRY_WINDOW_MINUTES * 60_000;
  const originMs = point.originTime.getTime();
  if (originMs < startedAt.getTime() || originMs > startedAt.getTime() + windowMs) return;

  await resolveAlertAutomatically(client, {
    dedupeKey: `arranque:${trip.id}`,
    note: 'Llegó telemetría válida dentro de los treinta minutos siguientes al arranque.',
  });
}
