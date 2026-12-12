import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import {
  DEVICE_REPORTING_WINDOW_MINUTES,
  IngestRequestSchema,
  IngestStatusSchema,
  IngestSummarySchema,
  type DeviceStatus,
  type IngestDeviceStatus,
  type IngestRun,
  type IngestStatus,
  type IngestSummary,
} from '@geokontrol/core';
import { mapTraccarEnvelope, normalizeAndStore, storeQuarantine } from '@geokontrol/telemetry';
import { withTransaction } from '../db.js';

export interface TelemetryRoutesOptions {
  pool: Pool;
  appTimezone: string;
}

function iso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

/**
 * Estado de reporte de un equipo: `reportando` si su última posición aceptada
 * cae dentro de los últimos quince minutos, `mudo` después y `sin_telemetria`
 * cuando no hay ninguna. `devices.last_seen_at` describe el equipo, no la
 * unidad: `KR-3.1` se mide en `unit_reporting`, que llega con la historia 2.
 */
export function deriveDeviceStatus(
  lastSeenAt: Date | string | null | undefined,
  now: Date = new Date(),
): DeviceStatus {
  if (lastSeenAt === null || lastSeenAt === undefined) return 'sin_telemetria';
  const seen = new Date(lastSeenAt);
  if (Number.isNaN(seen.getTime())) return 'sin_telemetria';
  const ageMs = now.getTime() - seen.getTime();
  return ageMs <= DEVICE_REPORTING_WINDOW_MINUTES * 60_000 ? 'reportando' : 'mudo';
}

interface IngestRunRow {
  id: string;
  started_at: Date;
  finished_at: Date | null;
  devices: number;
  accepted: number;
  duplicated: number;
  quarantined: number;
  error: string | null;
}

interface DeviceStatusRow {
  imei: string;
  unit_code: string | null;
  last_seen_at: Date | null;
  last_point_at: Date | null;
}

/**
 * Estado de ingesta (`E05-REQ-13`): la última corrida —`null` antes de la
 * primera—, cada equipo activo con su última marca, la cuarentena de 24 h y si
 * el corralón está configurado.
 *
 * `corralonConfigured` se deriva de `company_settings.dist_center_lat/lng`
 * mientras la historia 2 no cree `geofences`; entonces cambia la lectura.
 */
export async function loadIngestStatus(
  pool: Pool,
  now: Date = new Date(),
): Promise<IngestStatus> {
  const [runResult, devicesResult, quarantineResult, settingsResult] = await Promise.all([
    pool.query<IngestRunRow>(
      `SELECT id, started_at, finished_at, devices, accepted, duplicated, quarantined, error
         FROM ingest_runs
        ORDER BY started_at DESC, id DESC
        LIMIT 1`,
    ),
    pool.query<DeviceStatusRow>(
      `SELECT d.imei, u.code AS unit_code, d.last_seen_at, d.last_point_at
         FROM devices d
         LEFT JOIN units u ON u.id = d.unit_id
        WHERE d.is_active
        ORDER BY d.imei`,
    ),
    pool.query<{ total: string }>(
      `SELECT count(*)::text AS total
         FROM telemetry_quarantine
        WHERE received_at >= now() - interval '24 hours'`,
    ),
    pool.query<{ configured: boolean | null }>(
      `SELECT (dist_center_lat IS NOT NULL AND dist_center_lng IS NOT NULL) AS configured
         FROM company_settings
        WHERE id = 1`,
    ),
  ]);

  const runRow = runResult.rows[0];
  const lastSweepRun: IngestRun | null = runRow
    ? {
        id: runRow.id,
        startedAt: new Date(runRow.started_at).toISOString(),
        finishedAt: iso(runRow.finished_at),
        devices: runRow.devices,
        accepted: runRow.accepted,
        duplicated: runRow.duplicated,
        quarantined: runRow.quarantined,
        error: runRow.error,
      }
    : null;

  const devices: IngestDeviceStatus[] = devicesResult.rows.map((row) => ({
    imei: row.imei,
    unitCode: row.unit_code,
    lastSeenAt: iso(row.last_seen_at),
    lastPointAt: iso(row.last_point_at),
    status: deriveDeviceStatus(row.last_seen_at, now),
  }));

  const quarantinedLast24h = Number(quarantineResult.rows[0]?.total ?? '0');

  return {
    lastSweepRun,
    devices,
    quarantinedLast24h: Number.isFinite(quarantinedLast24h) ? quarantinedLast24h : 0,
    corralonConfigured: settingsResult.rows[0]?.configured === true,
  };
}

/** Un lote `{ positions: [...] }` o una sola posición: Traccar envía una. */
function ingestItems(body: unknown): unknown[] {
  if (body !== null && typeof body === 'object' && !Array.isArray(body)) {
    const positions = (body as { positions?: unknown }).positions;
    if (Array.isArray(positions)) return positions;
  }
  return [body];
}

/**
 * Push interno de Traccar y estado de la ingesta (`E05-S1`).
 *
 * El push se autentica solo con `X-Internal-Token`, que el reenvío envía y el
 * plugin de E01 compara en tiempo constante; no se acepta Basic porque E01 no lo
 * expone y su plugin es intocable. Es el desvío consciente del contrato: si la
 * versión fijada de Traccar no puede enviar la cabecera, la decisión se reabre.
 */
export async function telemetryRoutes(
  fastify: FastifyInstance,
  options: TelemetryRoutesOptions,
): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.post(
    '/api/v1/internal/telemetry/positions',
    {
      config: { auth: 'internal' },
      schema: {
        body: IngestRequestSchema,
        response: { 200: IngestSummarySchema },
      },
    },
    async (request) => {
      const summary: IngestSummary = { accepted: 0, duplicated: 0, quarantined: 0 };

      for (const item of ingestItems(request.body)) {
        const mapped = mapTraccarEnvelope(item);
        // Una transacción por posición: si no confirma no hay 200 y Traccar
        // reintenta el lote, que es idempotente por la llave de contenido.
        const outcome = await withTransaction(options.pool, async (client) => {
          if (mapped.kind === 'event') {
            const stored = await normalizeAndStore(client, mapped.event);
            return stored.outcome;
          }
          const stored = await storeQuarantine(client, {
            imei: mapped.imei,
            source: mapped.source,
            originTime: mapped.originTime,
            reason: mapped.reason,
            payload: mapped.raw,
          });
          return stored.outcome;
        });

        if (outcome === 'accepted') summary.accepted += 1;
        else if (outcome === 'duplicated') summary.duplicated += 1;
        else summary.quarantined += 1;
      }

      return summary;
    },
  );

  app.get(
    '/api/v1/telemetry/ingest/status',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: { response: { 200: IngestStatusSchema } },
    },
    async () => loadIngestStatus(options.pool),
  );
}
