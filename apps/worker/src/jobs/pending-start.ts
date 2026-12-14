import { START_TELEMETRY_LOOKBACK_MINUTES } from '@geokontrol/telemetry';
import type { StartTripNotifier } from '../start-trip-client.js';
import { withAdvisoryLock, type DailyPool } from './advisory-lock.js';

/** Clave del trabajo de arranques pendientes: una sola corrida a la vez. */
export const PENDING_START_ADVISORY_LOCK_KEY = 20_261_213;

/**
 * Ventana de recuperación de los arranques pendientes. El trabajo mira cada
 * hora, pero la salida que recupera puede ser de ayer: una que cruzó la
 * medianoche pertenece a la fecha operativa del hecho, no a la del reloj. El
 * tope de un día evita arrancar viajes viejos que quedaron `asignado`.
 */
const PENDING_START_RECOVERY_HOURS = 24;

export interface PendingStartOptions {
  pool: DailyPool;
  appTimezone: string;
  /** El mismo notificador del barrido: pide el arranque por contrato interno. */
  notifier: StartTripNotifier;
  now?: Date;
  log?: (event: Record<string, unknown>) => void;
}

export interface PendingStartResult {
  /** `true` cuando otro proceso o la corrida anterior tiene el advisory lock. */
  skipped: boolean;
  /** Viajes asignados con salida de corralón registrada dentro de la compuerta. */
  candidates: number;
  /** Arranques que E02 confirmó (`started: true`). */
  started: number;
  /** Llamadas que respondieron 2xx sin arrancar: la evidencia no era de este viaje. */
  skippedTrips: number;
  /** Llamadas rechazadas; el siguiente chequeo vuelve a intentarlo. */
  failed: number;
}

interface PendingStartRow {
  trip_id: string;
  unit_id: string;
  origin_time: Date;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Recupera los arranques que se perdieron (`E05-REQ-38`).
 *
 * La salida del corralón ya quedó como evidencia en `geofence_events`; si la
 * llamada de arranque falló después —la API estaba caída, por ejemplo— el viaje
 * sigue `asignado` y la unidad ya no es «nueva salida», así que ningún punto
 * posterior la arrancaría. Este trabajo usa esa evidencia como intención
 * pendiente: viaje `asignado`, sin `started_at`, salida registrada **de ese
 * viaje** dentro de la compuerta de 60 min.
 *
 * La fecha operativa es la **del hecho**, no la del reloj: el viaje se compara
 * contra la fecha local de la salida (`origin_time`), igual que
 * `startTripByUnit`. Una salida a las 23:58 revisada a las 00:05 sigue siendo
 * del día operativo anterior y se recupera. La ventana de un día acota lo que
 * se mira para no arrancar viajes viejos que quedaron `asignado`.
 *
 * Corre bajo el candado compartido: dos corridas —la del temporizador anterior
 * y la nueva, o dos procesos— no se solapan ni notifican dos veces. Es
 * idempotente además por partida doble: el viaje que arranca deja de cumplir la
 * condición y `startTripByUnit` no vuelve a tocar un viaje `en_curso`.
 */
export async function runPendingStartCheck(
  options: PendingStartOptions,
): Promise<PendingStartResult> {
  const now = options.now ?? new Date();
  const log = options.log ?? (() => undefined);
  const result: PendingStartResult = {
    skipped: false,
    candidates: 0,
    started: 0,
    skippedTrips: 0,
    failed: 0,
  };

  const outcome = await withAdvisoryLock({
    pool: options.pool,
    key: PENDING_START_ADVISORY_LOCK_KEY,
    busyEvent: 'telemetry_pending_start_check_skipped',
    log,
    run: async (client) => {
      const pending = await client.query<PendingStartRow>(
        `SELECT t.id AS trip_id,
              t.unit_id,
              e.origin_time
         FROM trips t
         JOIN LATERAL (
               SELECT g.origin_time
                 FROM geofence_events g
                WHERE g.trip_id = t.id
                  AND g.geofence_kind = 'corralon'
                  AND g.event = 'salida'
                  AND g.origin_time >= t.planned_departure_at - ($3::int * interval '1 minute')
                  AND g.origin_time <= $2::timestamptz
                  AND g.origin_time >= $2::timestamptz - ($4::int * interval '1 hour')
                ORDER BY g.origin_time DESC
                LIMIT 1
              ) e ON true
         WHERE t.status = 'asignado'
           AND t.started_at IS NULL
           AND t.operational_date = (e.origin_time AT TIME ZONE $1)::date
         ORDER BY e.origin_time ASC`,
        [
          options.appTimezone,
          now,
          START_TELEMETRY_LOOKBACK_MINUTES,
          PENDING_START_RECOVERY_HOURS,
        ],
      );
      result.candidates = pending.rows.length;

      for (const row of pending.rows) {
        try {
          const outcome = await options.notifier({
            unitId: row.unit_id,
            occurredAt: new Date(row.origin_time),
          });
          if (outcome.started) {
            result.started += 1;
          } else {
            // La costura respondió pero E02 no arrancó: la evidencia no era de este
            // viaje o ya no aplica. Se registra y no se cuenta como recuperado.
            result.skippedTrips += 1;
            log({
              event: 'telemetry_pending_start_skipped',
              tripId: row.trip_id,
              unitId: row.unit_id,
            });
          }
        } catch (error) {
          result.failed += 1;
          log({
            event: 'telemetry_pending_start_failed',
            tripId: row.trip_id,
            unitId: row.unit_id,
            message: errorMessage(error),
          });
        }
      }

      if (result.candidates > 0) {
        log({
          event: 'telemetry_pending_start_finished',
          candidates: result.candidates,
          started: result.started,
          skipped: result.skippedTrips,
          failed: result.failed,
        });
      }
      return result;
    },
  });
  if (!outcome.acquired) return { ...result, skipped: true };
  return outcome.value;
}
