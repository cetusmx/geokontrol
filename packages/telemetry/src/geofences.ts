import { getTodayInTimezone } from '@geokontrol/core';
import {
  loadCorralon,
  loadOpenTrip,
  type CloseTripSignal,
  type EvaluateGeofencePoint,
  type GeofenceEvaluation,
  type GeofenceEvaluationOptions,
  type StartTripSignal,
} from './geofences/compartido.js';
import { evaluateCorralon } from './geofences/corralon.js';
import { evaluateCorridor } from './geofences/corredor.js';
import { evaluateNextStop } from './geofences/paradas.js';
import { evaluateDelays } from './geofences/demora.js';
import { resolveStartAlert } from './geofences/arranque.js';
import { loadTrackingSettings } from './settings.js';
import type { TelemetryQueryable } from './normalize.js';

/**
 * Evaluación de geocercas por punto que avanza la posición viva (`AD-35`).
 *
 * Corre dentro de la transacción del punto: la evidencia (`geofence_events`),
 * el estado de trabajo (`unit_geofence_state`) y las alertas se escriben con el
 * mismo `client`. La geocerca es evidencia, no estado: un arribo no toca el
 * estado de ningún pedido (`INV-4`) y el cruce no reescribe el plan (`INV-10`).
 *
 * La histéresis es de entrada: al corralón hay que estar dentro cinco minutos y
 * con dos puntos; al corredor, fuera dos puntos o cinco minutos antes de abrir
 * la alerta. La salida es el paso de dentro a fuera, sin tiempo mínimo.
 * La ignición no participa: la regla vale igual para localizador y teléfono.
 */

export {
  GEOFENCE_HYSTERESIS_MINUTES,
  GEOFENCE_HYSTERESIS_POINTS,
  TRIP_UNCLOSED_HOURS,
} from './geofences/compartido.js';
export type {
  EvaluateGeofencePoint,
  GeofenceEvaluationOptions,
  StartTripSignal,
  CloseTripSignal,
  GeofenceEvaluation,
} from './geofences/compartido.js';
export {
  START_TELEMETRY_LOOKBACK_MINUTES,
  CLOSE_GATE_MIN_MINUTES,
  CLOSE_GATE_RATIO,
  closeGateAt,
  CORRALON_EXIT_TOLERANCE_MS,
  hasCorralonExit,
  deriveCorralonEntryEvidence,
  recordCorralonEntryFromHistory,
} from './geofences/corralon.js';
export type {
  CorralonExitWindow,
  CorralonExitEvidence,
  CorralonHistoryPoint,
  CorralonEntryEvidence,
} from './geofences/corralon.js';
export { START_NO_TELEMETRY_WINDOW_MINUTES } from './geofences/arranque.js';

/**
 * Umbral de demora de E02. Vive en `@geokontrol/core` porque lo comparten la
 * ingesta, el servidor y la pantalla: el contrato de despacho lo fija en
 * `delivery_alert_minutes = 20` y redefinirlo aquí sería una segunda verdad
 * sobre el mismo atraso. Se re-exporta para no cambiar los consumidores.
 */
export { DELIVERY_ALERT_MINUTES } from '@geokontrol/core';

/**
 * Evalúa el punto contra el corralón, el corredor, la siguiente parada y la
 * demora del viaje abierto. Devuelve la señal de arranque y la de cierre para
 * que el llamador las dispare después del commit: la transición del viaje vive
 * en E02 y en el cierre compartido, y no se reimplementa aquí (`INV-3`,
 * `AD-37`).
 */
export async function evaluateGeofences(
  client: TelemetryQueryable,
  point: EvaluateGeofencePoint,
  options: GeofenceEvaluationOptions,
): Promise<GeofenceEvaluation> {
  const localDate = getTodayInTimezone(options.appTimezone, point.originTime);

  // Lecturas secuenciales sobre el mismo cliente: `pg` encola las sentencias,
  // pero llamarlas en paralelo mientras una está en vuelo está deprecado.
  const settings = await loadTrackingSettings(client);
  const corralon = await loadCorralon(client);
  const trip = await loadOpenTrip(client, point.unitId);

  let startTrip: StartTripSignal | null = null;
  let closeTrip: CloseTripSignal | null = null;
  if (corralon !== null) {
    const corralonEvaluation = await evaluateCorralon(client, {
      point,
      corralon,
      trip,
      localDate,
      appTimezone: options.appTimezone,
    });
    startTrip = corralonEvaluation.startTrip;
    closeTrip = corralonEvaluation.closeTrip;
  }

  // Corredor, parada y demora solo con el viaje en curso: un viaje `asignado`
  // en el patio no puede «salirse del corredor» (diseño de la historia).
  if (trip !== null && trip.status === 'en_curso') {
    await resolveStartAlert(client, trip, point);
    await evaluateCorridor(client, { point, trip, settings });
    await evaluateNextStop(client, { point, trip, settings });
    await evaluateDelays(client, { point, trip });
  }

  return { startTrip, closeTrip };
}
