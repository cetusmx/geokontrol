import {
  DEVICE_TRACCAR_SYNC_ADVISORY_LOCK_KEY,
  DEVICE_TRACCAR_SYNC_LAST_ERROR_MAX_LENGTH,
  TRACCAR_CONFLICT_UNRESOLVED,
  TRACCAR_DUPLICATE_UNIQUE_ID,
  TRACCAR_NOT_CONFIGURED,
  deviceTraccarName,
  type DeviceModel,
} from '@geokontrol/core';
import {
  TraccarHttpError,
  createTraccarFromEnv,
  type TraccarClient,
} from '../traccar.js';
import { withAdvisoryLock, type DailyClient, type DailyPool } from './advisory-lock.js';

/**
 * Clave propia del trabajo de sincronización con Traccar (`AD-81`): distinta de
 * `20261222` que comparten `devices-daily-line` y `analysis-reconcile`.
 */
export const DEVICES_TRACCAR_SYNC_ADVISORY_LOCK_KEY = DEVICE_TRACCAR_SYNC_ADVISORY_LOCK_KEY;

const CONFIG_MISSING_ERROR = `${TRACCAR_NOT_CONFIGURED}: Falta configurar TRACCAR_BASE_URL o TRACCAR_API_TOKEN en el worker.`;

export interface DevicesTraccarSyncOptions {
  pool: DailyPool;
  /** Cliente reutilizado del worker; si se omite se construye desde el entorno. */
  traccar?: TraccarClient | null;
  env?: NodeJS.ProcessEnv;
  /** Token solo para redactarlo si un error lo incluyera; nunca se registra. */
  apiToken?: string | null;
  now?: () => Date;
  log?: (event: Record<string, unknown>) => void;
}

export interface DevicesTraccarSyncResult {
  skipped: boolean;
  candidates: number;
  created: number;
  alreadyRegistered: number;
  pending: number;
  errors: number;
  conflicts: number;
}

interface CandidateRow {
  device_id: string;
  imei: string;
  model: string;
  status: string | null;
}

type SyncStatus = 'registrado' | 'pendiente' | 'error';

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error === null || error === undefined) return '';
  return String(error);
}

function truncateError(message: string): string {
  return message.slice(0, DEVICE_TRACCAR_SYNC_LAST_ERROR_MAX_LENGTH);
}

/** Acota a 500 caracteres y redacta el token si llegara a aparecer en el detalle. */
export function sanitizeTraccarError(error: unknown, apiToken?: string | null): string {
  let message = errorMessage(error).trim();
  const token = apiToken?.trim();
  if (token) message = message.split(token).join('[REDACTED]');
  if (!message) message = 'Error al sincronizar con Traccar.';
  return truncateError(message);
}

function httpStatus(error: unknown): number | null {
  if (error instanceof TraccarHttpError) return error.status;
  if (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { status?: unknown }).status === 'number'
  ) {
    return (error as { status: number }).status;
  }
  return null;
}

function isHttpClientError(error: unknown): boolean {
  const status = httpStatus(error);
  return status !== null && status >= 400 && status < 500 && status !== 429;
}

async function recordSyncState(
  client: DailyClient,
  candidate: CandidateRow,
  update: {
    status: SyncStatus;
    lastAttemptAt: Date;
    lastSyncedAt: Date | null;
    lastError: string | null;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO device_traccar_sync (
       device_id, status, attempts, last_attempt_at, last_synced_at, last_error, updated_at
     )
     SELECT d.id, $2, 1, $3::timestamptz, $4::timestamptz, $5, $3::timestamptz
       FROM devices d
      WHERE d.id = $1::uuid
        AND d.is_active = true
     ON CONFLICT (device_id) DO UPDATE
       SET status = EXCLUDED.status,
           attempts = device_traccar_sync.attempts + 1,
           last_attempt_at = EXCLUDED.last_attempt_at,
           last_synced_at = COALESCE(EXCLUDED.last_synced_at, device_traccar_sync.last_synced_at),
           last_error = EXCLUDED.last_error,
           updated_at = EXCLUDED.updated_at`,
    [
      candidate.device_id,
      update.status,
      update.lastAttemptAt,
      update.lastSyncedAt,
      update.lastError,
    ],
  );
}

async function updateCandidatesForCycleFailure(
  client: DailyClient,
  input: {
    status: SyncStatus;
    now: Date;
    lastError: string;
    candidateIds: string[];
  },
): Promise<void> {
  if (input.candidateIds.length === 0) return;
  await client.query(
    `UPDATE device_traccar_sync s
        SET status = $1,
            attempts = s.attempts + 1,
            last_attempt_at = $2::timestamptz,
            last_error = $3,
            updated_at = $2::timestamptz
       FROM devices d
      WHERE d.id = s.device_id
        AND d.is_active = true
        AND s.status <> 'registrado'
        AND s.device_id = ANY($4::uuid[])`,
    [input.status, input.now, input.lastError, input.candidateIds],
  );
}

function zeroResult(skipped: boolean): DevicesTraccarSyncResult {
  return {
    skipped,
    candidates: 0,
    created: 0,
    alreadyRegistered: 0,
    pending: 0,
    errors: 0,
    conflicts: 0,
  };
}

/**
 * Job `devices-traccar-sync` (`E07-REQ-113..125`, `AD-81`): cada 60 s bajo el
 * advisory lock `20261224`, asegura la fila de sincronización de los activos y
 * registra en Traccar por `uniqueId = IMEI` a los que no están `registrado`.
 * Nunca borra en Traccar ni toca dispositivos inactivos.
 */
export async function runDevicesTraccarSync(
  options: DevicesTraccarSyncOptions,
): Promise<DevicesTraccarSyncResult> {
  const log = options.log ?? (() => undefined);
  const clock = options.now ?? (() => new Date());
  const traccar =
    options.traccar === undefined ? createTraccarFromEnv(options.env) : options.traccar;
  const apiToken =
    options.apiToken ??
    (options.env?.TRACCAR_API_TOKEN ?? process.env.TRACCAR_API_TOKEN)?.trim() ??
    null;

  const outcome = await withAdvisoryLock({
    pool: options.pool,
    key: DEVICES_TRACCAR_SYNC_ADVISORY_LOCK_KEY,
    busyEvent: 'devices_traccar_sync_skipped',
    log,
    onError: (error) => {
      log({
        level: 'error',
        event: 'devices_traccar_sync_failed',
        message: sanitizeTraccarError(error, apiToken),
      });
    },
    run: async (client) => {
      const result = zeroResult(false);
      const now = clock();

      // Todo activo debe tener una fila de sincronización; los inactivos no se tocan.
      await client.query(
        `INSERT INTO device_traccar_sync (device_id, status, attempts)
         SELECT d.id, 'pendiente', 0
           FROM devices d
           LEFT JOIN device_traccar_sync s ON s.device_id = d.id
          WHERE d.is_active = true
            AND s.device_id IS NULL
         ON CONFLICT (device_id) DO NOTHING`,
      );

      const candidatesRes = await client.query<CandidateRow>(
        `SELECT d.id AS device_id, d.imei, d.model, s.status
           FROM devices d
           LEFT JOIN device_traccar_sync s ON s.device_id = d.id
          WHERE d.is_active = true
            AND (s.device_id IS NULL OR s.status <> 'registrado')
          ORDER BY d.imei ASC`,
      );
      const candidates = candidatesRes.rows;
      result.candidates = candidates.length;

      if (!traccar) {
        log({
          level: 'warn',
          event: 'devices_traccar_sync_config_missing',
          message:
            'TRACCAR_BASE_URL o TRACCAR_API_TOKEN sin configurar; la sincronización queda pendiente y se reintenta.',
        });
        if (candidates.length > 0) {
          await updateCandidatesForCycleFailure(client, {
            status: 'pendiente',
            now,
            lastError: truncateError(CONFIG_MISSING_ERROR),
            candidateIds: candidates.map((candidate) => candidate.device_id),
          });
          result.pending = candidates.length;
        }
        log({ event: 'devices_traccar_sync_finished', ...stripSkipped(result) });
        return result;
      }

      if (candidates.length === 0) {
        log({ event: 'devices_traccar_sync_finished', ...stripSkipped(result) });
        return result;
      }

      let traccarDevices;
      try {
        traccarDevices = await traccar.listDevices();
      } catch (error) {
        const clientError = isHttpClientError(error);
        const status: SyncStatus = clientError ? 'error' : 'pendiente';
        const lastError = sanitizeTraccarError(error, apiToken);
        await updateCandidatesForCycleFailure(client, {
          status,
          now,
          lastError,
          candidateIds: candidates.map((candidate) => candidate.device_id),
        });
        if (clientError) result.errors = candidates.length;
        else result.pending = candidates.length;
        log({ event: 'devices_traccar_sync_finished', ...stripSkipped(result) });
        return result;
      }

      const byUniqueId = new Map<string, number>();
      for (const device of traccarDevices) {
        byUniqueId.set(device.uniqueId, (byUniqueId.get(device.uniqueId) ?? 0) + 1);
      }

      for (const candidate of candidates) {
        const attemptsAt = clock();
        const matches = byUniqueId.get(candidate.imei) ?? 0;

        if (matches > 1) {
          result.errors += 1;
          result.conflicts += 1;
          await recordSyncState(client, candidate, {
            status: 'error',
            lastAttemptAt: attemptsAt,
            lastSyncedAt: null,
            lastError: truncateError(
              `${TRACCAR_DUPLICATE_UNIQUE_ID}: Traccar devolvió más de un dispositivo con este IMEI.`,
            ),
          });
          continue;
        }

        if (matches === 1) {
          result.alreadyRegistered += 1;
          await recordSyncState(client, candidate, {
            status: 'registrado',
            lastAttemptAt: attemptsAt,
            lastSyncedAt: attemptsAt,
            lastError: null,
          });
          continue;
        }

        try {
          await traccar.createDevice({
            name: deviceTraccarName(candidate.model as DeviceModel, candidate.imei),
            uniqueId: candidate.imei,
          });
          result.created += 1;
          await recordSyncState(client, candidate, {
            status: 'registrado',
            lastAttemptAt: attemptsAt,
            lastSyncedAt: attemptsAt,
            lastError: null,
          });
        } catch (error) {
          const status = httpStatus(error);
          if (status === 409) {
            result.conflicts += 1;
            let reread: Awaited<ReturnType<TraccarClient['listDevices']>> | null = null;
            try {
              reread = await traccar.listDevices();
            } catch (rereadError) {
              reread = null;
              const rereadClientError = isHttpClientError(rereadError);
              if (rereadClientError) result.errors += 1;
              else result.pending += 1;
              await recordSyncState(client, candidate, {
                status: rereadClientError ? 'error' : 'pendiente',
                lastAttemptAt: attemptsAt,
                lastSyncedAt: null,
                lastError: sanitizeTraccarError(rereadError, apiToken),
              });
              continue;
            }
            const rereadMatches = reread.filter((device) => device.uniqueId === candidate.imei).length;
            if (rereadMatches === 1) {
              result.alreadyRegistered += 1;
              await recordSyncState(client, candidate, {
                status: 'registrado',
                lastAttemptAt: attemptsAt,
                lastSyncedAt: attemptsAt,
                lastError: null,
              });
            } else if (rereadMatches > 1) {
              result.errors += 1;
              await recordSyncState(client, candidate, {
                status: 'error',
                lastAttemptAt: attemptsAt,
                lastSyncedAt: null,
                lastError: truncateError(
                  `${TRACCAR_DUPLICATE_UNIQUE_ID}: Traccar devolvió más de un dispositivo con este IMEI.`,
                ),
              });
            } else {
              result.errors += 1;
              await recordSyncState(client, candidate, {
                status: 'error',
                lastAttemptAt: attemptsAt,
                lastSyncedAt: null,
                lastError: truncateError(
                  `${TRACCAR_CONFLICT_UNRESOLVED}: Traccar rechazó el registro por conflicto de IMEI y la relectura no confirmó un único dispositivo.`,
                ),
              });
            }
            continue;
          }

          if (status === null || status === 429 || status >= 500) {
            result.pending += 1;
            await recordSyncState(client, candidate, {
              status: 'pendiente',
              lastAttemptAt: attemptsAt,
              lastSyncedAt: null,
              lastError: sanitizeTraccarError(error, apiToken),
            });
          } else if (isHttpClientError(error)) {
            result.errors += 1;
            await recordSyncState(client, candidate, {
              status: 'error',
              lastAttemptAt: attemptsAt,
              lastSyncedAt: null,
              lastError: sanitizeTraccarError(error, apiToken),
            });
          } else {
            result.pending += 1;
            await recordSyncState(client, candidate, {
              status: 'pendiente',
              lastAttemptAt: attemptsAt,
              lastSyncedAt: null,
              lastError: sanitizeTraccarError(error, apiToken),
            });
          }
        }
      }

      log({ event: 'devices_traccar_sync_finished', ...stripSkipped(result) });
      return result;
    },
  });

  if (!outcome.acquired) return zeroResult(true);
  return outcome.value;
}

function stripSkipped(result: DevicesTraccarSyncResult): Omit<DevicesTraccarSyncResult, 'skipped'> {
  const { skipped: _skipped, ...rest } = result;
  return rest;
}
