import type { FastifyBaseLogger, FastifyInstance, FastifyReply } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import {
  AlertIdParamsSchema,
  AlertListQuerySchema,
  AlertListSchema,
  AppError,
  ERROR_CODES,
  IngestRequestSchema,
  IngestStatusSchema,
  IngestSummarySchema,
  JourneyQuerySchema,
  ResolveAlertRequestSchema,
  STREAM_HEARTBEAT_MS,
  STREAM_MAX_CLIENTS,
  STREAM_POLL_MS,
  STREAM_SESSION_RECHECK_MS,
  StreamCursorSchema,
  TelemetryAlertSchema,
  TelemetryStreamQuerySchema,
  TelemetryUnitIdParamsSchema,
  TripIdParamsSchema,
  TripLiveStatusSchema,
  TripTrackSchema,
  UnitJourneySchema,
  UnitListSchema,
  type IngestDeviceStatus,
  type IngestRun,
  type IngestStatus,
  type IngestSummary,
  type Role,
  type StreamSessionReason,
} from '@geokontrol/core';
import {
  closeTrip,
  mapTraccarEnvelope,
  normalizeAndStore,
  recalculateVerdictsForPoint,
  resolveAlertManually,
  storeQuarantine,
} from '@geokontrol/telemetry';
import { withTransaction } from '../db.js';
import { enqueueFuelRecalcForPoint } from '@geokontrol/fuel';
import { peekSession } from '../auth/session.js';
import { startTripAndWarn } from '../dispatch/start-trip.js';
import type { OsrmClient } from '../routing/osrm-client.js';
import { loadUnitJourney } from './journey.js';
import {
  deriveDeviceStatus,
  loadAlertById,
  loadAlertList,
  loadDeltas,
  loadSnapshot,
  loadUnits,
} from './live-queries.js';
import { loadTripLive } from './trip-live.js';
import { loadTripTrack } from './trip-track.js';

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
  /**
   * Cliente de OSRM. El ETA vivo lo calcula solo este proceso, que es el único
   * que lo tiene (`AD-11`, `AD-34`).
   */
  osrm: OsrmClient;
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
 * `corralonConfigured` se deriva **solo** de `geofences`: la geocerca es la
 * única verdad del corralón y su ausencia se declara como tal (`E05-REQ-39`,
 * `AD-35`). Un centro configurado sin geocerca no es un corralón: la siembra de
 * la migración es la que crea la fila cuando el centro ya existía.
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
      `SELECT EXISTS (
                SELECT 1 FROM geofences WHERE kind = 'corralon' AND is_active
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
  /** Termina el flujo y libera el cupo; es idempotente. */
  close: () => void;
  /** Falso cuando el cliente ya se había ido antes de abrir. */
  active: boolean;
}

interface StreamParams {
  token: string;
  cursor: number;
  snapshot: unknown;
  /** La misma lista de `roles` que declara la ruta (`AD-14`, `AD-33`). */
  roles: readonly Role[];
  log: FastifyBaseLogger;
  onClose: () => void;
  pollMs: number;
  heartbeatMs: number;
  sessionRecheckMs: number;
}

/**
 * Exporta el flujo de solo lectura (`AD-9`, `AD-33`): `snapshot` primero y
 * después deltas por `seq`, con pulso cada 15 s y revalidación de sesión cada
 * 5 min **sin** *sliding*. El `snapshot` es la verdad completa, así que el
 * cursor arranca en `snapshot.seq`; un `Last-Event-ID` viejo no pierde estado y
 * uno adelantado —un reinicio del servidor— no deja al lector mudo.
 *
 * Se exporta **solo para las pruebas del flujo**: no es una ruta ni forma parte
 * del contrato; permite observar el cierre y la liberación del cupo cuando el
 * socket falla al escribir (`CLOSE_FAILS`, `E05-REQ-24`).
 */
export function openStream(
  options: TelemetryRoutesOptions,
  reply: FastifyReply,
  params: StreamParams,
): StreamHandlers {
  reply.hijack();
  const raw = reply.raw;
  // El cliente pudo cortar entre la petición y el `snapshot`: sin socket no se
  // escribe nada y el cupo se libera en el acto, sin fuga (`E05-REQ-24`).
  if (raw.destroyed || raw.writableEnded) {
    params.onClose();
    return { writeEvent: () => undefined, close: () => undefined, active: false };
  }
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
    raw.off('close', cleanup);
    raw.off('error', cleanup);
    params.onClose();
  };

  const writeChunk = (chunk: string): void => {
    if (closed) return;
    try {
      raw.write(chunk);
    } catch {
      // Un socket muerto a media escritura no puede dejar el cupo tomado: la
      // misma salida para el evento, el pulso y el cierre (`E05-REQ-24`).
      cleanup();
    }
  };

  const writeEvent = (event: string, data: unknown, id?: number): void => {
    if (closed) return;
    const lines: string[] = [];
    if (id !== undefined) lines.push(`id: ${id}`);
    lines.push(`event: ${event}`);
    lines.push(`data: ${JSON.stringify(data)}`);
    writeChunk(`${lines.join('\n')}\n\n`);
  };

  const close = (reason?: StreamSessionReason): void => {
    if (closed) return;
    try {
      if (reason !== undefined) writeEvent('session', { reason });
    } finally {
      // `cleanup` y la liberación del cupo ocurren aunque la escritura del
      // cierre falle (`E05-REQ-24`).
      cleanup();
      try {
        raw.end();
      } catch {
        // El socket ya estaba cerrado: no hay nada que terminar.
      }
    }
  };

  raw.on('close', cleanup);
  raw.on('error', cleanup);

  // El `snapshot` va primero, siempre, también al reanudar: es la verdad
  // completa y fija el cursor antes de cualquier delta (`E05-REQ-21`).
  writeEvent('snapshot', params.snapshot, cursor);
  if (closed) {
    // La primera escritura ya falló y liberó el cupo: no se arman temporizadores
    // para un flujo muerto ni se deja un cierre vivo en el registro.
    return { writeEvent, close, active: false };
  }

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
    } catch (error) {
      // Una lectura fallida no cierra el flujo: el siguiente ciclo reintenta y
      // el `snapshot`/cursor sigue siendo la verdad. Se registra para que el
      // fallo no sea invisible.
      params.log.warn({ err: error }, 'telemetry stream poll failed');
    } finally {
      polling = false;
    }
  };

  const recheckSession = async (): Promise<void> => {
    if (closed) return;
    const peeked = await peekSession(options.pool, params.token);
    if (closed) return;
    if (!('session' in peeked)) {
      close(peeked.reason);
      return;
    }
    if (peeked.session.user.mustChangePassword) {
      close('password_required');
      return;
    }
    // El rol se revalida contra la misma lista de la ruta: un supervisor
    // degradado con el flujo abierto lo pierde en el siguiente chequeo
    // (`E05-REQ-24`, `AD-14`).
    if (!params.roles.includes(peeked.session.user.role)) {
      params.log.warn(
        { username: peeked.session.user.username, role: peeked.session.user.role },
        'telemetry stream closed: role no longer authorized',
      );
      close('revoked');
    }
  };

  timers.push(setInterval(() => void poll(), params.pollMs));
  timers.push(
    setInterval(() => {
      // El pulso pasa por la escritura capturada: un socket muerto en el
      // heartbeat libera el cupo igual que el cierre.
      writeChunk(': ping\n\n');
    }, params.heartbeatMs),
  );
  timers.push(
    setInterval(() => {
      // Un fallo transitorio de base no puede convertirse en una promesa
      // rechazada sin manejar: el flujo sigue abierto y se reintenta.
      void recheckSession().catch((error: unknown) => {
        params.log.warn({ err: error }, 'telemetry stream session recheck failed');
      });
    }, params.sessionRecheckMs),
  );

  return { writeEvent, close, active: !closed };
}

/**
 * Roles del flujo: una sola lista para la ruta y para la revalidación, para que
 * el chequeo periódico compare contra lo que la ruta declara (`AD-14`).
 */
const STREAM_ROLES: readonly Role[] = ['supervisor', 'dueno'];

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
  // Los flujos abiertos se registran para cerrarlos al apagar: Fastify espera a
  // que las conexiones terminen y una SSE viva no termina sola.
  const streamClosers = new Set<() => void>();
  const closeOpenStreams = (): void => {
    for (const closer of [...streamClosers]) closer();
  };
  // `preClose` corre antes de que el servidor deje de aceptar y espere
  // conexiones: sin esto, un `SIGTERM` con flujos abiertos no termina.
  app.addHook('preClose', async () => closeOpenStreams());
  app.addHook('onClose', async () => closeOpenStreams());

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
        const stored = await withTransaction(options.pool, async (client) => {
          if (mapped.kind === 'event') {
            return normalizeAndStore(client, mapped.event, {
              appTimezone: options.appTimezone,
            });
          }
          return storeQuarantine(client, {
            imei: mapped.imei,
            source: mapped.source,
            originTime: mapped.originTime,
            reason: mapped.reason,
            payload: mapped.raw,
          });
        });

        if (stored.outcome === 'accepted') summary.accepted += 1;
        else if (stored.outcome === 'duplicated') summary.duplicated += 1;
        else summary.quarantined += 1;

        // El arranque se dispara **después** del commit: el punto ya está
        // guardado y la transición del viaje abre la suya. Un fallo al
        // arrancar no puede deshacer un punto confirmado; queda en el log y el
        // siguiente punto de la unidad vuelve a intentarlo (`INV-3`).
        if (stored.startTrip !== null) {
          try {
            await startTripAndWarn(options.pool, {
              unitId: stored.startTrip.unitId,
              occurredAt: stored.startTrip.occurredAt,
              appTimezone: options.appTimezone,
              // Un fallo del aviso no convierte en error el punto confirmado ni
              // el arranque: solo queda registrado (E05-REQ-32, INV-3).
              onWarnError: (error) =>
                request.log.error(
                  { err: error, unitId: stored.startTrip!.unitId },
                  'telemetry start trip warning failed',
                ),
            });
          } catch (error) {
            request.log.error(
              { err: error, unitId: stored.startTrip.unitId },
              'telemetry start trip failed',
            );
          }
        }

        // El cierre automático también va después del commit y en su propia
        // transacción: el punto que lo probó está confirmado y un fallo del
        // cierre no puede perderlo. La recuperación horaria del worker vuelve a
        // intentarlo con la misma evidencia (`E05-REQ-51`, `INV-5`).
        if (stored.closeTrip !== null) {
          const signal = stored.closeTrip;
          try {
            const closed = await withTransaction(options.pool, (client) =>
              closeTrip(client, {
                tripId: signal.tripId,
                closedAt: signal.closedAt,
                closeSource: 'automatico',
              }),
            );
            if (!closed.closed) {
              request.log.info(
                { tripId: signal.tripId, reason: closed.skippedReason },
                'telemetry automatic close skipped',
              );
            }
          } catch (error) {
            request.log.error(
              { err: error, tripId: signal.tripId, unitId: signal.unitId },
              'telemetry automatic close failed',
            );
          }
        }

        // Historia atrasada (`E05-REQ-58`, `INV-6`): un punto aceptado que cae
        // dentro de un viaje cerrado y todavía no congelado recalcula su
        // veredicto, sin reabrir el viaje y sin cortar la ingesta. Su fallo se
        // registra y no cambia la respuesta del push.
        if (stored.outcome === 'accepted' && stored.unitId !== null && mapped.kind === 'event') {
          try {
            await withTransaction(options.pool, async (client) => {
              await recalculateVerdictsForPoint(client, {
                unitId: stored.unitId!,
                originTime: mapped.event.originTime,
              });
              await enqueueFuelRecalcForPoint(client, {
                unitId: stored.unitId!,
                originTime: mapped.event.originTime,
              });
            });
          } catch (error) {
            request.log.warn(
              { err: error, unitId: stored.unitId },
              'telemetry verdict recalculation failed',
            );
          }
        }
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

  // Alertas del tablero (E05-REQ-35..37). La lista y el flujo leen la misma
  // fila; resolver guarda decisión, autor y hora (INV-3).
  app.get(
    '/api/v1/telemetry/alerts',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        querystring: AlertListQuerySchema,
        response: { 200: AlertListSchema },
      },
    },
    async (request) => {
      const since = request.query.since;
      return loadAlertList(options.pool, {
        status: request.query.status,
        sinceSeq: since === undefined ? undefined : Number(since),
        limit: request.query.limit,
      });
    },
  );

  app.post(
    '/api/v1/telemetry/alerts/:id/resolve',
    {
      // Solo el supervisor decide: el dueño lee el tablero (AD-14).
      config: { roles: ['supervisor'] },
      schema: {
        params: AlertIdParamsSchema,
        body: ResolveAlertRequestSchema,
        response: { 200: TelemetryAlertSchema },
      },
    },
    async (request) => {
      const user = request.authUser!;
      const alertId = request.params.id.toLowerCase();
      return withTransaction(options.pool, async (client) => {
        await resolveAlertManually(client, {
          alertId,
          userId: user.id,
          resolution: request.body.resolution,
          note: request.body.note ?? null,
        });
        // La misma transacción devuelve la fila ya resuelta, con su `seq`.
        // `resolveAlertManually` ya respondió `404`/`409` si la fila no existía
        // o ya estaba cerrada: la relectura dentro de esta transacción siempre
        // la encuentra, así que no hay una segunda guarda que pueda mentir.
        const alert = await loadAlertById(client, alertId);
        return alert!;
      });
    },
  );

  app.get(
    '/api/v1/telemetry/units',
    {
      // La reconciliación del mapa es una lectura periódica: si deslizara la
      // sesión, el flujo dejaría de ser el único camino que no la extiende
      // (`AD-14`, `AD-33`).
      config: { auth: 'session_peek', roles: ['supervisor', 'dueno'] },
      schema: { response: { 200: UnitListSchema } },
    },
    async () => loadUnits(options.pool),
  );

  // Jornada compuesta (`E05-REQ-40`..`43`): viajes del día operativo, puntos
  // con la preferencia de fuente aplicada, geocercas, alertas y bitácora, todo
  // ordenado por hora de origen. El cliente pinta; no une fuentes (`KR-1.1`).
  app.get(
    '/api/v1/telemetry/units/:id/journey',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        params: TelemetryUnitIdParamsSchema,
        querystring: JourneyQuerySchema,
        response: { 200: UnitJourneySchema },
      },
    },
    async (request) =>
      loadUnitJourney(options.pool, {
        unitId: request.params.id.toLowerCase(),
        date: request.query.date,
        appTimezone: options.appTimezone,
      }),
  );

  // Trayectoria real del viaje (`E05-REQ-42`): ordenada por hora de origen y
  // con la fuente declarada. E08 la comparará contra el plan (`INV-10`).
  app.get(
    '/api/v1/telemetry/trips/:id/track',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        params: TripIdParamsSchema,
        response: { 200: TripTrackSchema },
      },
    },
    async (request) =>
      loadTripTrack(options.pool, { tripId: request.params.id.toLowerCase() }),
  );

  // Viaje en vivo (`E05-REQ-44`..`46`): el ETA y la demora los calcula el
  // backend con OSRM y se guardan en su proyección; el plan no se toca
  // (`INV-10`, `INV-13`, `AD-34`). La tarjeta la relee cada minuto, así que
  // valida sin deslizar la sesión, igual que la flota (`AD-14`, `AD-33`).
  app.get(
    '/api/v1/telemetry/trips/:id/live',
    {
      config: { auth: 'session_peek', roles: ['supervisor', 'dueno'] },
      schema: {
        params: TripIdParamsSchema,
        response: { 200: TripLiveStatusSchema },
      },
    },
    async (request) =>
      loadTripLive(options.pool, options.osrm, {
        tripId: request.params.id.toLowerCase(),
      }),
  );

  app.get(
    '/api/v1/telemetry/stream',
    {
      // `session_peek`: el flujo no desliza ni reescribe la cookie (AD-33).
      config: { auth: 'session_peek', roles: STREAM_ROLES },
      schema: { querystring: TelemetryStreamQuerySchema },
    },
    async (request, reply) => {
      // El cursor puede llegar por `Last-Event-ID` o por `?since`. El query lo
      // valida el esquema compartido con la lista de alertas; la cabecera se
      // valida con el mismo esquema para que un cursor imposible sea `400` por
      // los dos caminos.
      const lastEventId = request.headers['last-event-id'];
      const headerCursor = Array.isArray(lastEventId) ? lastEventId[0] : lastEventId;
      const requestedCursor = headerCursor ?? request.query.since;
      if (requestedCursor !== undefined && !StreamCursorSchema.safeParse(requestedCursor).success) {
        throw new AppError(
          400,
          ERROR_CODES.VALIDATION_ERROR,
          'El cursor del flujo debe ser un entero no negativo.',
          { since: ['El cursor debe ser un entero no negativo.'] },
        );
      }

      if (activeStreams >= maxClients) {
        request.log.warn(
          { activeStreams, maxClients },
          'telemetry stream rejected: capacity reached',
        );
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
      let closeStream: () => void = () => undefined;
      const stream = openStream(options, reply, {
        token,
        cursor: snapshot.seq,
        snapshot,
        roles: STREAM_ROLES,
        log: request.log,
        // El registro se limpia cuando el flujo termina: el cupo y el conjunto
        // de cierres no crecen con cada reconexión.
        onClose: () => {
          streamClosers.delete(closeStream);
          release();
        },
        pollMs,
        heartbeatMs,
        sessionRecheckMs,
      });
      if (stream.active) {
        closeStream = stream.close;
        streamClosers.add(closeStream);
      }

      return reply;
    },
  );
}
