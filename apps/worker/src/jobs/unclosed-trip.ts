import { DEVICE_REPORTING_WINDOW_MINUTES } from '@geokontrol/core';
import { TRIP_UNCLOSED_HOURS, openAlert, withTransactionOnClient } from '@geokontrol/telemetry';
import { withAdvisoryLock, type DailyPool } from './advisory-lock.js';

/** Clave del aviso de viaje sin cerrar: una sola corrida a la vez. */
export const UNCLOSED_TRIP_ADVISORY_LOCK_KEY = 20_261_216;

export interface UnclosedTripOptions {
  pool: DailyPool;
  now?: Date;
  log?: (event: Record<string, unknown>) => void;
}

export interface UnclosedTripResult {
  skipped: boolean;
  /** Viajes `en_curso` con el regreso vencido hace más de dos horas. */
  candidates: number;
  opened: number;
}

interface UnclosedTripRow {
  trip_id: string;
  unit_id: string;
  planned_return_at: Date;
  late_minutes: string | number;
  reporting: boolean;
}

/**
 * Avisa el viaje que no vuelve (`E05-REQ-54`).
 *
 * Pasan dos horas del regreso planeado y el viaje sigue `en_curso`: el camión no
 * volvió o volvió fuera del radio del corralón. No se abre si hay un
 * `cierre_sugerido` activo del mismo viaje —la unidad sí volvió y espera la
 * decisión del supervisor— ni si ya hay un `viaje_sin_cerrar` de este viaje.
 * Sin `planned_return_at` no se evalúa: el viaje no declaró cuándo vuelve.
 *
 * El detalle guarda los minutos de retraso y si la unidad sigue reportando,
 * porque «sigue en ruta» y «sin reporte» son problemas distintos.
 */
export async function runUnclosedTripCheck(
  options: UnclosedTripOptions,
): Promise<UnclosedTripResult> {
  const now = options.now ?? new Date();
  const log = options.log ?? (() => undefined);
  const result: UnclosedTripResult = { skipped: false, candidates: 0, opened: 0 };

  const outcome = await withAdvisoryLock({
    pool: options.pool,
    key: UNCLOSED_TRIP_ADVISORY_LOCK_KEY,
    busyEvent: 'telemetry_unclosed_trip_check_skipped',
    log,
    run: async (client) => {
      const candidates = await client.query<UnclosedTripRow>(
        `SELECT t.id AS trip_id,
              t.unit_id,
              t.planned_return_at,
              -- El atraso se cuenta desde el regreso planeado, no desde el
              -- vencimiento del aviso: un viaje que volvió 5 h tarde declara
              -- 300 minutos, no los 180 que pasaron desde las dos horas.
              (extract(epoch FROM ($1::timestamptz - t.planned_return_at)) / 60)::int
                AS late_minutes,
              EXISTS (
                SELECT 1
                  FROM unit_reporting r
                 WHERE r.unit_id = t.unit_id
                   AND r.last_seen_at >= $1::timestamptz
                       - ($3::int * interval '1 minute')
              ) AS reporting
         FROM trips t
        WHERE t.status = 'en_curso'
          AND t.planned_return_at IS NOT NULL
          AND t.planned_return_at + ($2::int * interval '1 hour') <= $1::timestamptz
          AND NOT EXISTS (
                SELECT 1
                  FROM alerts a
                 WHERE a.dedupe_key = 'cierre_sugerido:' || t.id::text
                   AND a.status = 'activa'
              )
          AND NOT EXISTS (
                SELECT 1
                  FROM alerts a
                 WHERE a.dedupe_key = 'viaje_sin_cerrar:' || t.id::text
              )
        ORDER BY t.planned_return_at ASC`,
        [now, TRIP_UNCLOSED_HOURS, DEVICE_REPORTING_WINDOW_MINUTES],
      );
      result.candidates = candidates.rows.length;
      if (candidates.rows.length === 0) return result;

      await withTransactionOnClient(client, async (tx) => {
        for (const row of candidates.rows) {
          const id = await openAlert(tx, {
            type: 'viaje_sin_cerrar',
            unitId: row.unit_id,
            tripId: row.trip_id,
            // La hora del hecho es el vencimiento del plazo, no la del chequeo.
            originTime: new Date(
              new Date(row.planned_return_at).getTime() + TRIP_UNCLOSED_HOURS * 3_600_000,
            ),
            dedupeKey: `viaje_sin_cerrar:${row.trip_id}`,
            detail: {
              plannedReturnAt: new Date(row.planned_return_at).toISOString(),
              lateMinutes: Number(row.late_minutes),
              reporting: row.reporting === true,
            },
          });
          if (id !== null) result.opened += 1;
        }
      });

      log({
        event: 'telemetry_unclosed_trip_check_finished',
        candidates: result.candidates,
        opened: result.opened,
      });
      return result;
    },
  });
  if (!outcome.acquired) return { ...result, skipped: true };
  return outcome.value;
}
