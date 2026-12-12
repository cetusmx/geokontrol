import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import {
  AppError,
  ERROR_CODES,
  IngestRequestSchema,
  IngestStatusSchema,
  IngestSummarySchema,
  STREAM_HEARTBEAT_MS,
  STREAM_MAX_CLIENTS,
  STREAM_POLL_MS,
  STREAM_SESSION_RECHECK_MS,
  TelemetryStreamQuerySchema,
  UnitListSchema,
  type IngestDeviceStatus,
  type IngestRun,
  type IngestStatus,
  type IngestSummary,
  type StreamSessionReason,
} from '@geokontrol/core';
import { mapTraccarEnvelope, normalizeAndStore, storeQuarantine } from '@geokontrol/telemetry';
import { withTransaction } from '../db.js';
import { peekSession } from '../auth/session.js';
import {
  deriveDeviceStatus,
  loadDeltas,
  loadSnapshot,
  loadUnits,
} from './live-queries.js';

export interface TelemetryStreamOptions {
  /** Tope de conexiones simultáneas por instancia (`AD-33`). */
  maxClients?: number;
  pollMs?: number;
  heartbeatMs?: number;
  sessionRecheckMs?: number;
}

export interface TelemetryRoutesOptions {
  pool: Pool;
  appTimezone: string;
  /** Tiempos inyectables para que las pruebas no esperen dos segundos. */
  stream?: TelemetryStreamOptions;
}

function iso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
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
 * `corralonConfigured` es verdadero si hay un corralón administrado en
 * `geofences` o si el centro de distribución ya está configurado: mientras no
 * se administre la geocerca, el centro es lo que hace derivable el corralón
 * (E05-REQ-39). La evaluación de la historia 3 sigue leyendo solo `geofences`.
 */
export async function loadIngestStatus(
  pool: Pool,
  now: Date = new Date(),
): Promise<IngestStatus> {
  const [runResult, devicesResult, quarantineResult, corralonResult] = await Promise.all([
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
    pool.query<{ configured: boolean }>(
      `SELECT (
                EXISTS (
                  SELECT 1 FROM geofences WHERE kind = 'corralon' AND is_active
                )
                OR EXISTS (
                  SELECT 1
                    FROM company_settings
                   WHERE id = 1
                     AND dist_center_lat IS NOT NULL
                     AND dist_center_lng IS NOT NULL
                )
              ) AS configured`,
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
    corralonConfigured: corralonResult.rows[0]?.configured === true,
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

interface StreamHandlers {
  /** Escribe un evento con el `id` del `seq` sobre la respuesta cruda. */
  writeEvent: (event: string, data: unknown, id?: number) => void;
}

/**
 * Exporta el flujo de solo lectura (`AD-9`, `AD-33`): `snapshot` primero y
 * después deltas por `seq`, con pulso cada 15 s y revalidación de sesión cada
 * 5 min **sin** *sliding*. El `snapshot` es la verdad completa, así que el
 * cursor arranca en `snapshot.seq`; un `Last-Event-ID` viejo no pierde estado y
 * uno adelantado —un reinicio del servidor— no deja al lector mudo.
 */
function openStream(
  options: TelemetryRoutesOptions,
  reply: FastifyReply,
  params: {
    token: string;
    cursor: number;
    snapshot: unknown;
    onClose: () => void;
    pollMs: number;
    heartbeatMs: number;
    sessionRecheckMs: number;
  },
): StreamHandlers {
  reply.hijack();
  const raw = reply.raw;
  // `hijack()` deja fuera a Fastify, incluidos los encabezados que
  // `@fastify/cors` puso en la respuesta: se copian al socket para que un
  // `VITE_API_BASE_URL` absoluto con `CORS_ORIGIN` siga funcionando.
  for (const [name, value] of Object.entries(reply.getHeaders())) {
    if (value !== undefined) raw.setHeader(name, value);
  }
  raw.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    // Sin búfer en el proxy: Caddy sirve esta ruta fuera de `encode gzip`.
    'X-Accel-Buffering': 'no',
  });
  raw.flushHeaders?.();

  let closed = false;
  let cursor = params.cursor;
  // Un ciclo lento no puede solaparse con el siguiente: dos lecturas en vuelo
  // podrían retroceder el cursor y reemitir.
  let polling = false;
  const timers: Array<ReturnType<typeof setInterval>> = [];

  const cleanup = (): void => {
    if (closed) return;
    closed = true;
    for (const timer of timers) clearInterval(timer);
    params.onClose();
  };

  const close = (reason?: StreamSessionReason): void => {
    if (closed) return;
    if (reason !== undefined) writeEvent('session', { reason });
    cleanup();
    try {
      raw.end();
    } catch {
      // El socket ya estaba cerrado: no hay nada que terminar.
    }
  };

  const writeEvent = (event: string, data: unknown, id?: number): void => {
    if (closed) return;
    const lines: string[] = [];
    if (id !== undefined) lines.push(`id: ${id}`);
    lines.push(`event: ${event}`);
    lines.push(`data: ${JSON.stringify(data)}`);
    raw.write(`${lines.join('\n')}\n\n`);
  };

  raw.on('close', cleanup);
  raw.on('error', cleanup);

  // El `snapshot` va primero, siempre, también al reanudar: es la verdad
  // completa y fija el cursor antes de cualquier delta (`E05-REQ-21`).
  writeEvent('snapshot', params.snapshot, cursor);

  const poll = async (): Promise<void> => {
    if (closed || polling) return;
    polling = true;
    try {
      const deltas = await loadDeltas(options.pool, cursor);
      if (closed) return;

      // Los tres tipos comparten un solo contador: se emiten ordenados por
      // `seq`, que es el orden de confirmación (`E05-REQ-22`).
      const events: Array<{ seq: number; event: string; data: unknown }> = [];
      for (const unit of deltas.positions) {
        events.push({ seq: unit.position?.seq ?? cursor, event: 'position', data: unit });
      }
      for (const alert of deltas.alerts) {
        events.push({ seq: alert.seq, event: 'alert', data: alert });
      }
      for (const trip of deltas.trips) {
        events.push({ seq: trip.seq, event: 'trip', data: trip });
      }
      events.sort((a, b) => a.seq - b.seq);
      for (const entry of events) {
        writeEvent(entry.event, entry.data, entry.seq);
      }
      // El cursor avanza solo cuando este ciclo ya escribió todo lo leído.
      cursor = deltas.seq;
    } catch {
      // Una lectura fallida no cierra el flujo: el siguiente ciclo reintenta y
      // el `snapshot`/cursor sigue siendo la verdad.
    } finally {
      polling = false;
    }
  };

  const recheckSession = async (): Promise<void> => {
    if (closed) return;
    const peeked = await peekSession(options.pool, params.token);
    if (!('session' in peeked)) {
      close(peeked.reason);
      return;
    }
    if (peeked.session.user.mustChangePassword) {
      close('password_required');
    }
  };

  timers.push(setInterval(() => void poll(), params.pollMs));
  timers.push(
    setInterval(() => {
      if (!closed) raw.write(': ping\n\n');
    }, params.heartbeatMs),
  );
  timers.push(
    setInterval(() => {
      // Un fallo transitorio de base no puede convertirse en una promesa
      // rechazada sin manejar: el flujo sigue abierto y se reintenta.
      void recheckSession().catch(() => undefined);
    }, params.sessionRecheckMs),
  );

  return { writeEvent };
}

/**
 * Telemetría de lectura y push (`E05-S1` y `E05-S2`).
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

  const maxClients = options.stream?.maxClients ?? STREAM_MAX_CLIENTS;
  const pollMs = options.stream?.pollMs ?? STREAM_POLL_MS;
  const heartbeatMs = options.stream?.heartbeatMs ?? STREAM_HEARTBEAT_MS;
  const sessionRecheckMs = options.stream?.sessionRecheckMs ?? STREAM_SESSION_RECHECK_MS;

  // El tope es por instancia, no por pantalla: dos supervisores son dos
  // conexiones y el navegador reconecta solo (AD-33).
  let activeStreams = 0;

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

  app.get(
    '/api/v1/telemetry/units',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: { response: { 200: UnitListSchema } },
    },
    async () => loadUnits(options.pool),
  );

  app.get(
    '/api/v1/telemetry/stream',
    {
      // `session_peek`: el flujo no desliza ni reescribe la cookie (AD-33).
      config: { auth: 'session_peek', roles: ['supervisor', 'dueno'] },
      schema: { querystring: TelemetryStreamQuerySchema },
    },
    async (request, reply) => {
      // El cursor puede llegar por `Last-Event-ID` o por `?since`. Cualquier
      // cosa que no sea un entero no negativo es un error de entrada: el
      // cliente no puede quedar reconectando sobre un cursor corrupto.
      const lastEventId = request.headers['last-event-id'];
      const headerCursor = Array.isArray(lastEventId) ? lastEventId[0] : lastEventId;
      const requestedCursor = headerCursor ?? request.query.since;
      if (requestedCursor !== undefined && !/^\d+$/.test(requestedCursor)) {
        throw new AppError(
          400,
          ERROR_CODES.VALIDATION_ERROR,
          'El cursor del flujo debe ser un entero no negativo.',
          { since: ['El cursor debe ser un entero no negativo.'] },
        );
      }

      if (activeStreams >= maxClients) {
        throw new AppError(
          503,
          ERROR_CODES.STREAM_UNAVAILABLE,
          'El tablero en vivo alcanzó su máximo de conexiones. Reintenta en un momento.',
        );
      }
      activeStreams += 1;
      let released = false;
      const release = (): void => {
        if (released) return;
        released = true;
        activeStreams -= 1;
      };

      let snapshot;
      try {
        snapshot = await loadSnapshot(options.pool);
      } catch (error) {
        release();
        throw error;
      }

      const token = request.sessionToken;
      if (token === null) {
        release();
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Tu sesión expiró o fue revocada.');
      }

      // El `snapshot` es la verdad completa: fija el cursor. Un
      // `Last-Event-ID` viejo reenvía un snapshot que ya lo incluye; uno
      // adelantado —un reinicio del servidor— se acota aquí.
      openStream(options, reply, {
        token,
        cursor: snapshot.seq,
        snapshot,
        onClose: release,
        pollMs,
        heartbeatMs,
        sessionRecheckMs,
      });

      return reply;
    },
  );
}
