import {
  CLOSE_GATE_MIN_MINUTES,
  CLOSE_GATE_RATIO,
  closeTrip,
  hasCorralonExit,
  withTransactionOnClient,
} from '@geokontrol/telemetry';
import { withAdvisoryLock, type DailyPool } from './advisory-lock.js';

/** Clave del trabajo de cierres pendientes: una sola corrida a la vez. */
export const PENDING_CLOSE_ADVISORY_LOCK_KEY = 20_261_215;

export interface PendingCloseOptions {
  pool: DailyPool;
  now?: Date;
  log?: (event: Record<string, unknown>) => void;
}

export interface PendingCloseResult {
  /** `true` cuando otro proceso tiene el advisory lock. */
  skipped: boolean;
  /**
   * Viajes con la entrada al corralón en la compuerta y sin cierre. La salida
   * del corralón no filtra aquí: se comprueba por candidato con el predicado
   * compartido del regreso (`REQ-01`), porque la misma consulta sirve al log.
   */
  candidates: number;
  closed: number;
  /**
   * Viajes que no se cerraron porque ninguna `salida` del corralón prueba que
   * la unidad estaba fuera al arrancar (`REQ-02`, `REQ-04`). Va aparte de
   * `skippedTrips` para que el log no confunda «nunca salió» con «el viaje ya
   * no estaba en curso».
   */
  skippedNoExit: number;
  /**
   * Viajes que `closeTrip` no cerró: ya no están `en_curso` (`not_in_progress`),
   * otro proceso los cerró (`already_closed`) o la hora quedó fuera de rango.
   */
  skippedTrips: number;
  failed: number;
}

/**
 * Foto de la consulta de candidatos. `status` y `started_at` pueden envejecer:
 * la decisión usa la relectura bajo `FOR UPDATE` dentro de la transacción.
 */
interface PendingCloseRow {
  trip_id: string;
  unit_id: string;
  status: string;
  started_at: Date;
  origin_time: Date;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Cierra los viajes cuyo cierre automático se perdió (`E05-REQ-51`).
 *
 * La evidencia ya está en la base: la fila `entrada` del corralón solo existe
 * después de la permanencia de cinco minutos con dos puntos. Si el cierre falló
 * —la API estaba caída, la transacción se cortó—, el viaje sigue `en_curso` y
 * ningún punto posterior repite la señal, porque la estancia ya está registrada.
 * Este trabajo la usa como intención pendiente: viaje abierto de esa unidad con
 * la entrada en la compuerta del regreso o después.
 *
 * La compuerta se recalcula con la misma fórmula que el ingestor
 * (`planned_return_at − max(30 min, 10 %)`) en la base, para que la zona horaria
 * y los intervalos los resuelva PostgreSQL. `closeTrip` decide si el viaje era
 * cerrable: uno `asignado` se cuenta como salto, no se cierra.
 *
 * La entrada sola no es un regreso: el mismo predicado del ingestor
 * (`hasCorralonExit`) exige una `salida` del corralón de la unidad que pruebe
 * que estaba fuera al arrancar —la de la ventana de hoy o la que abrió la
 * ausencia vigente— y el extremo superior es la entrada del candidato, nunca
 * `now`. Sin ella el viaje no se cierra ni se juzga, se cuenta en
 * `skippedNoExit` con `reason: 'no_exit'` y la única salida operativa sigue
 * siendo `viaje_sin_cerrar` (`REQ-02`, `REQ-04`).
 *
 * La foto de candidatos puede envejecer: el viaje pudo arrancar, cerrarse o
 * cancelarse entre el `SELECT` y este bucle. Por eso la decisión se toma con
 * `status` y `started_at` releídos bajo `FOR UPDATE` dentro de la misma
 * transacción que escribe el cierre, no con las columnas del snapshot.
 */
export async function runPendingCloseCheck(
  options: PendingCloseOptions,
): Promise<PendingCloseResult> {
  const now = options.now ?? new Date();
  const log = options.log ?? (() => undefined);
  const result: PendingCloseResult = {
    skipped: false,
    candidates: 0,
    closed: 0,
    skippedNoExit: 0,
    skippedTrips: 0,
    failed: 0,
  };

  const outcome = await withAdvisoryLock({
    pool: options.pool,
    key: PENDING_CLOSE_ADVISORY_LOCK_KEY,
    busyEvent: 'telemetry_pending_close_check_skipped',
    log,
    run: async (client) => {
      const pending = await client.query<PendingCloseRow>(
        `SELECT t.id AS trip_id,
              t.unit_id,
              t.status,
              t.started_at,
              e.origin_time
         FROM trips t
         JOIN LATERAL (
               SELECT g.origin_time
                 FROM geofence_events g
                WHERE g.trip_id = t.id
                  AND g.geofence_kind = 'corralon'
                  AND g.event = 'entrada'
                  AND g.origin_time <= $1::timestamptz
                ORDER BY g.origin_time DESC
                LIMIT 1
              ) e ON true
        WHERE t.status IN ('asignado', 'en_curso')
          AND t.started_at IS NOT NULL
          AND t.planned_return_at IS NOT NULL
          AND e.origin_time >= t.started_at
          AND e.origin_time >= t.planned_return_at
              - GREATEST(
                  ($2::int * interval '1 minute'),
                  (t.planned_return_at - t.planned_departure_at) * $3::float8
                )
        ORDER BY e.origin_time ASC`,
        [now, CLOSE_GATE_MIN_MINUTES, CLOSE_GATE_RATIO],
      );
      result.candidates = pending.rows.length;

      for (const row of pending.rows) {
        try {
          const outcome = await withTransactionOnClient(client, async (tx) => {
            // La foto de la consulta envejece: el viaje pudo arrancar, cerrarse o
            // cancelarse entre el `SELECT` de candidatos y este punto. Se decide
            // con la fila bloqueada, en la misma transacción que escribe.
            const fresh = await tx.query<{ status: string; started_at: Date | null }>(
              `SELECT status, started_at
               FROM trips
              WHERE id = $1
              FOR UPDATE`,
              [row.trip_id],
            );
            const trip = fresh.rows[0];
            if (trip !== undefined && trip.status === 'en_curso' && trip.started_at !== null) {
              // La entrada al corralón solo es un regreso si la unidad se había
              // ido: el extremo superior es la entrada juzgada, no el reloj.
              const exit = await hasCorralonExit(tx, {
                unitId: row.unit_id,
                startedAt: new Date(trip.started_at),
                notAfter: new Date(row.origin_time),
              });
              if (exit === null) {
                return { noExit: true, closed: null, exit: null };
              }
              const closed = await closeTrip(tx, {
                tripId: row.trip_id,
                closedAt: new Date(row.origin_time),
                closeSource: 'automatico',
              });
              return { noExit: false, closed, exit };
            }
            // Ya no está en curso (o perdió el arranque): `closeTrip` reporta el
            // motivo real (`not_in_progress`, `already_closed`, `before_start`).
            const closed = await closeTrip(tx, {
              tripId: row.trip_id,
              closedAt: new Date(row.origin_time),
              closeSource: 'automatico',
            });
            return { noExit: false, closed, exit: null };
          });

          if (outcome.noExit) {
            result.skippedNoExit += 1;
            log({
              event: 'telemetry_pending_close_skipped',
              tripId: row.trip_id,
              unitId: row.unit_id,
              reason: 'no_exit',
            });
            continue;
          }
          if (outcome.closed === null) continue;

          if (outcome.closed.closed) {
            result.closed += 1;
            // `INV-5`: el cierre deja enlazada la salida que lo justificó.
            log({
              event: 'telemetry_pending_close_closed',
              tripId: row.trip_id,
              unitId: row.unit_id,
              closedAt: outcome.closed.closedAt?.toISOString() ?? null,
              exitId: outcome.exit?.id ?? null,
              exitOriginTime: outcome.exit?.originTime.toISOString() ?? null,
            });
          } else {
            result.skippedTrips += 1;
            log({
              event: 'telemetry_pending_close_skipped',
              tripId: row.trip_id,
              unitId: row.unit_id,
              reason: outcome.closed.skippedReason,
            });
          }
        } catch (error) {
          result.failed += 1;
          log({
            event: 'telemetry_pending_close_failed',
            tripId: row.trip_id,
            unitId: row.unit_id,
            message: errorMessage(error),
          });
        }
      }

      if (result.candidates > 0) {
        log({
          event: 'telemetry_pending_close_finished',
          candidates: result.candidates,
          closed: result.closed,
          skippedNoExit: result.skippedNoExit,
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
