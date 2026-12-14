import {
  START_NO_TELEMETRY_WINDOW_MINUTES,
  openAlert,
  withTransactionOnClient,
} from '@geokontrol/telemetry';
import { withAdvisoryLock, type DailyPool } from './advisory-lock.js';

/** Clave del trabajo del aviso mudo: una sola corrida a la vez. */
export const MUTE_START_ADVISORY_LOCK_KEY = 20_261_214;

/** Lo mismo para el aviso mudo: el arranque que se recupera es reciente. */
const MUTE_START_RECOVERY_HOURS = 24;

export interface MuteStartOptions {
  pool: DailyPool;
  now?: Date;
  log?: (event: Record<string, unknown>) => void;
}

export interface MuteStartResult {
  /** `true` cuando otro proceso o la corrida anterior tiene el advisory lock. */
  skipped: boolean;
  /** Viajes de hoy `en_curso` sin aviso de arranque. */
  candidates: number;
  /** Avisos abiertos; un chequeo repetido abre cero. */
  opened: number;
}

interface MuteStartRow {
  trip_id: string;
  unit_id: string;
  started_at: Date;
}

/**
 * Recupera el aviso de arranque mudo que no se pudo escribir (`E05-REQ-32`).
 *
 * El aviso se abre por hechos deterministas —la hora del arranque y los puntos
 * previos—, así que un trabajo puede abrirlo tarde sin inventar nada: viaje
 * `en_curso` con un arranque de las últimas 24 h, sin ninguna fila
 * `arranque:<tripId>` y sin un punto válido en `[started_at − 30 min,
 * started_at]`. La ventana es sobre el hecho y no sobre la fecha operativa: un
 * arranque manual después de la medianoche de un viaje fechado el día anterior
 * también se recupera. La hora del aviso es la del arranque, no la del chequeo.
 * La llave `arranque:<tripId>` y la comprobación previa evitan el duplicado.
 */
export async function runMuteStartCheck(
  options: MuteStartOptions,
): Promise<MuteStartResult> {
  const now = options.now ?? new Date();
  const log = options.log ?? (() => undefined);
  const result: MuteStartResult = { skipped: false, candidates: 0, opened: 0 };

  const outcome = await withAdvisoryLock({
    pool: options.pool,
    key: MUTE_START_ADVISORY_LOCK_KEY,
    busyEvent: 'telemetry_mute_start_check_skipped',
    log,
    run: async (client) => {
      const candidates = await client.query<MuteStartRow>(
        `SELECT t.id AS trip_id,
              t.unit_id,
              t.started_at
         FROM trips t
        WHERE t.status = 'en_curso'
          AND t.started_at IS NOT NULL
          AND t.started_at >= $1::timestamptz - ($2::int * interval '1 hour')
          AND NOT EXISTS (
                SELECT 1
                  FROM alerts a
                 WHERE a.dedupe_key = 'arranque:' || t.id::text
              )
          AND NOT EXISTS (
                SELECT 1
                  FROM telemetry_points p
                 WHERE p.unit_id = t.unit_id
                   AND p.valid
                   AND p.origin_time >= t.started_at - ($3::int * interval '1 minute')
                   AND p.origin_time <= t.started_at
              )
        ORDER BY t.started_at ASC`,
        [now, MUTE_START_RECOVERY_HOURS, START_NO_TELEMETRY_WINDOW_MINUTES],
      );
      result.candidates = candidates.rows.length;
      if (candidates.rows.length === 0) return result;

      await withTransactionOnClient(client, async (tx) => {
        for (const row of candidates.rows) {
          const startedAt = new Date(row.started_at);
          const id = await openAlert(tx, {
            type: 'arranque_sin_telemetria',
            unitId: row.unit_id,
            tripId: row.trip_id,
            originTime: startedAt,
            dedupeKey: `arranque:${row.trip_id}`,
            detail: {
              startedAt: startedAt.toISOString(),
              windowMinutes: START_NO_TELEMETRY_WINDOW_MINUTES,
            },
          });
          if (id !== null) result.opened += 1;
        }
      });

      log({
        event: 'telemetry_mute_start_check_finished',
        candidates: result.candidates,
        opened: result.opened,
      });
      return result;
    },
  });
  if (!outcome.acquired) return { ...result, skipped: true };
  return outcome.value;
}
