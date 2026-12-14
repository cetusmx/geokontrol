import { getTodayInTimezone } from '@geokontrol/core';
import { openAlert, withTransactionOnClient } from '@geokontrol/telemetry';
import { withAdvisoryLock, type DailyPool } from './advisory-lock.js';

/** Clave del advisory lock del chequeo nocturno; distinta de la del barrido. */
export const DAILY_ADVISORY_LOCK_KEY = 20_261_212;

const DEFAULT_EXPECTED_ARRIVAL = '20:00';
const DEFAULT_TOLERANCE_MINUTES = 90;

export interface CorralonCheckResult {
  /** `true` cuando otro proceso tiene el advisory lock. */
  skipped: boolean;
  /** `false` cuando no hay corralón: no se evalúa ni se crea (`E05-REQ-39`). */
  corralonConfigured: boolean;
  /** `true` cuando todavía no pasó la hora esperada más la tolerancia. */
  tooEarly: boolean;
  /** Unidades activas sin entrada al corralón ese día. */
  missing: number;
  /** Alertas nuevas; un chequeo repetido abre cero. */
  opened: number;
}

export interface CorralonCheckOptions {
  pool: DailyPool;
  appTimezone: string;
  now?: Date;
  log?: (event: Record<string, unknown>) => void;
}

interface SettingsRow {
  configured: boolean;
  corralon_id: string | null;
  expected: string | null;
  tolerance: number | string | null;
}

interface UnitRow {
  id: string;
  code: string;
}

interface DeadlineRow {
  deadline: Date;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function runCorralonCheck(
  options: CorralonCheckOptions,
): Promise<CorralonCheckResult> {
  const now = options.now ?? new Date();
  const log = options.log ?? (() => undefined);
  const result: CorralonCheckResult = {
    skipped: false,
    corralonConfigured: false,
    tooEarly: false,
    missing: 0,
    opened: 0,
  };

  const outcome = await withAdvisoryLock({
    pool: options.pool,
    key: DAILY_ADVISORY_LOCK_KEY,
    busyEvent: 'telemetry_corralon_check_skipped',
    log,
    // Un fallo de base no tumba al worker: el siguiente chequeo horario vuelve a
    // intentarlo y la llave de deduplicación evita duplicar lo ya abierto.
    onError: (error) => {
      log({ event: 'telemetry_corralon_check_failed', message: errorMessage(error) });
    },
    run: async (client) => {
        const settingsRes = await client.query<SettingsRow>(
          `SELECT EXISTS (
                SELECT 1 FROM geofences WHERE kind = 'corralon' AND is_active
              ) AS configured,
              (SELECT id::text
                 FROM geofences
                WHERE kind = 'corralon' AND is_active
                ORDER BY id
                LIMIT 1) AS corralon_id,
              (SELECT corralon_expected_arrival::text
                 FROM company_settings WHERE id = 1) AS expected,
              (SELECT corralon_tolerance_minutes
                 FROM company_settings WHERE id = 1) AS tolerance`,
        );
        const settings = settingsRes.rows[0];
        if (settings?.configured !== true || !settings.corralon_id) {
          log({ event: 'telemetry_corralon_check_not_configured' });
          return result;
        }
        result.corralonConfigured = true;

        const expected = settings.expected ?? DEFAULT_EXPECTED_ARRIVAL;
        const tolerance = Number(settings.tolerance ?? DEFAULT_TOLERANCE_MINUTES);
        const localDate = getTodayInTimezone(options.appTimezone, now);

        // El plazo se calcula en la base para que la hora local y el cambio de
        // horario los resuelva PostgreSQL con la zona de la instalación.
        const deadlineRes = await client.query<DeadlineRow>(
          `SELECT (($1::date + $2::time) + ($3::int * interval '1 minute'))
                AT TIME ZONE $4 AS deadline`,
          [localDate, expected, Number.isFinite(tolerance) ? tolerance : DEFAULT_TOLERANCE_MINUTES, options.appTimezone],
        );
        const deadline = deadlineRes.rows[0]?.deadline;
        if (!deadline) return result;
        if (now.getTime() < new Date(deadline).getTime()) {
          log({ event: 'telemetry_corralon_check_too_early', localDate });
          return { ...result, tooEarly: true };
        }

        const units = await client.query<UnitRow>(
          `SELECT u.id, u.code
         FROM units u
        WHERE u.is_active
          AND NOT EXISTS (
                SELECT 1
                  FROM geofence_events e
                 WHERE e.unit_id = u.id
                   AND e.geofence_kind = 'corralon'
                   AND e.event = 'entrada'
                   AND (e.origin_time AT TIME ZONE $1)::date = $2::date
              )
          AND NOT EXISTS (
                SELECT 1
                  FROM alerts a
                 WHERE a.dedupe_key = 'corralon:' || u.id::text || ':' || $2::text
              )
          AND NOT EXISTS (
                -- Una unidad con el corralón vigente "inside" no está perdida:
                -- el aviso busca la noche sin registro, no la permanencia. La
                -- evidencia de la estancia —dos puntos y cinco minutos— decide
                -- "KR-3.2", no este aviso, y la llave del corralón vigente hace
                -- que un id viejo o recreado no silencie la noche
                -- ("E05-REQ-33").
                SELECT 1
                  FROM unit_geofence_state s
                 WHERE s.unit_id = u.id
                   AND s.geofence_key = 'corralon:' || $3::text
                   AND s.inside
              )
        ORDER BY u.code ASC`,
          [options.appTimezone, localDate, settings.corralon_id],
        );
        result.missing = units.rows.length;

        if (units.rows.length > 0) {
          await withTransactionOnClient(client, async (tx) => {
            for (const unit of units.rows) {
              const id = await openAlert(tx, {
                type: 'corralon_fuera_de_hora',
                unitId: unit.id,
                originTime: new Date(deadline),
                dedupeKey: `corralon:${unit.id}:${localDate}`,
                detail: {
                  date: localDate,
                  unitCode: unit.code,
                  expectedArrival: expected,
                  toleranceMinutes: Number.isFinite(tolerance)
                    ? tolerance
                    : DEFAULT_TOLERANCE_MINUTES,
                  // El plazo lo calcula el backend con la zona de la instalación: la
                  // fila del tablero lo muestra tal cual y no re-deriva la hora.
                  deadlineAt: new Date(deadline).toISOString(),
                },
              });
              if (id !== null) result.opened += 1;
            }
          });
        }

        log({
          event: 'telemetry_corralon_check_finished',
          localDate,
          missing: result.missing,
          opened: result.opened,
        });
        return result;
      },
  });
  if (!outcome.acquired) return { ...result, skipped: true };
  return outcome.value;
}
