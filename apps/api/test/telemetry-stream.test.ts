import { afterEach, describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import type { FastifyBaseLogger, FastifyInstance, FastifyReply } from 'fastify';
import type { Pool } from 'pg';
import type { Role } from '@geokontrol/core';
import { buildApp } from '../src/app.js';
import { openStream as openStreamResponse } from '../src/telemetry/routes.js';
import { loadDeltas, loadSnapshot, loadTrips } from '../src/telemetry/live-queries.js';

/**
 * Flujo SSE sobre un doble de base: `app.inject` no sirve para una conexión
 * abierta, así que la suite levanta el servidor en un puerto efímero y lee el
 * cuerpo con `fetch` y `AbortController` (notas de diseño).
 */

interface PositionRow {
  seq: number;
  lat: number;
  lng: number;
  origin_time: Date;
  source: 'localizador' | 'telefono';
  speed_kmh: number | null;
  heading_deg: number | null;
  ignition: boolean | null;
  last_seen_at: Date | null;
  last_valid_point_at: Date | null;
  last_source: 'localizador' | 'telefono' | null;
}

const UNIT_A = '01950000-0000-7000-8000-0000000000a1';
const UNIT_B = '01950000-0000-7000-8000-0000000000b1';

interface FakeState {
  seq: number;
  positions: Map<string, PositionRow>;
  alerts: Array<Record<string, unknown>>;
  trips: Array<Record<string, unknown>>;
  revoked: boolean;
  expired: boolean;
  passwordRequired: boolean;
  /** Rol que devuelve la sesión; la revalidación lo compara con el de la ruta. */
  role: Role;
  /** Expiración estable de la sesión vigente, para observar si cambia. */
  sessionExpiresAt: Date;
  /** Lecturas de sesión (`session_peek`) observadas por el doble. */
  sessionPeekCount: number;
  /** `UPDATE` de deslizamiento observados por el doble. */
  sessionUpdateCount: number;
  /** Puerta para detener el `snapshot` y probar el corte antes de abrir. */
  gate: Promise<void> | null;
  onGateHit: (() => void) | null;
}

function createState(): FakeState {
  return {
    seq: 0,
    positions: new Map(),
    alerts: [],
    trips: [],
    revoked: false,
    expired: false,
    passwordRequired: false,
    role: 'supervisor',
    sessionExpiresAt: new Date(Date.now() + 60 * 60_000),
    sessionPeekCount: 0,
    sessionUpdateCount: 0,
    gate: null,
    onGateHit: null,
  };
}

function unitRow(unitId: string, code: string, position: PositionRow | undefined) {
  return {
    unit_id: unitId,
    code,
    plate: `${code}-PL`,
    lat: position ? String(position.lat) : null,
    lng: position ? String(position.lng) : null,
    origin_time: position?.origin_time ?? null,
    source: position?.source ?? null,
    speed_kmh: position?.speed_kmh === null ? null : String(position?.speed_kmh ?? ''),
    heading_deg: position?.heading_deg ?? null,
    ignition: position?.ignition ?? null,
    seq: position?.seq ?? null,
    last_seen_at: position?.last_seen_at ?? null,
    last_valid_point_at: position?.last_valid_point_at ?? null,
    last_source: position?.last_source ?? null,
  };
}

function createFakePool(state: FakeState): Pool {
  const query = async (text: string, values: unknown[] = []) => {
    const sql = text.replace(/\s+/g, ' ').trim();

    if (sql.includes('FROM sessions s')) {
      const timestamp = Date.now();
      state.sessionPeekCount += 1;
      return {
        rows: [
          {
            session_id: 'session-1',
            revoked_at: state.revoked ? new Date(timestamp) : null,
            // Una sesión vencida devuelve sus marcas en el pasado: es lo que
            // `evaluateSession` mira para emitir `expired`.
            expires_at: state.expired
              ? new Date(timestamp - 60_000)
              : state.sessionExpiresAt,
            max_expires_at: state.expired
              ? new Date(timestamp - 120_000)
              : new Date(timestamp + 6 * 24 * 60 * 60_000),
            user_id: 'user-1',
            username: 'a.torres',
            full_name: 'Ana Torres',
            role: state.role,
            must_change_password: state.passwordRequired,
            user_status: 'active',
          },
        ],
        rowCount: 1,
      };
    }

    if (sql.startsWith('UPDATE sessions SET last_activity_at = now(),')) {
      state.sessionUpdateCount += 1;
      return { rows: [{ expires_at: state.sessionExpiresAt }], rowCount: 1 };
    }

    if (sql.includes('FROM telemetry_stream_seq')) {
      if (state.gate) {
        // Avisa que el `snapshot` ya está en curso y espera a que la prueba
        // corte el cliente, para probar la guardia de aborto.
        state.onGateHit?.();
        await state.gate;
      }
      return { rows: [{ last_seq: String(state.seq) }], rowCount: 1 };
    }

    if (sql.includes('FROM units u')) {
      const since = sql.includes('p.seq > $1') ? Number(values[0]) : null;
      const rows = [unitRow(UNIT_A, 'M-01', state.positions.get(UNIT_A))]
        .concat([unitRow(UNIT_B, 'M-02', state.positions.get(UNIT_B))])
        .filter((row) => (since === null ? true : row.seq !== null && Number(row.seq) > since));
      return { rows, rowCount: rows.length };
    }

    if (sql.includes('FROM alerts a')) {
      const since = sql.includes('a.seq > $1') ? Number(values[0]) : null;
      const rows =
        since === null
          ? state.alerts.filter((row) => row.status === 'activa')
          : state.alerts.filter((row) => Number(row.seq) > since);
      return { rows, rowCount: rows.length };
    }

    if (sql.includes('FROM trips t')) {
      const since = sql.includes('l.seq > $1') ? Number(values[0]) : null;
      const rows =
        since === null
          ? state.trips
          : state.trips.filter((row) => row.seq !== null && Number(row.seq) > since);
      return { rows, rowCount: rows.length };
    }

    return { rows: [], rowCount: 0 };
  };

  return { query } as unknown as Pool;
}

interface StreamCollector {
  text: string;
  until: (matcher: (text: string) => boolean, timeoutMs?: number) => Promise<string>;
}

function collect(response: Response): StreamCollector {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  const collector: StreamCollector = {
    text: '',
    async until(matcher, timeoutMs = 2500) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const result = await Promise.race([
          reader.read(),
          new Promise<{ done: true; value: undefined }>((resolve) => {
            setTimeout(() => resolve({ done: true, value: undefined }), Math.max(1, deadline - Date.now()));
          }),
        ]);
        if (result.done) break;
        collector.text += decoder.decode(result.value, { stream: true });
        if (matcher(collector.text)) break;
      }
      return collector.text;
    },
  };
  return collector;
}

const COOKIE = { cookie: 'gk_session=flujo-token' };

/** `listen` una sola vez por instancia: el puerto efímero se reutiliza. */
async function ensureAddress(app: FastifyInstance): Promise<string> {
  if (app.server.listening) {
    const address = app.server.address();
    if (address && typeof address === 'object') {
      return `http://127.0.0.1:${address.port}`;
    }
  }
  return app.listen({ port: 0, host: '127.0.0.1' });
}

/**
 * Reintenta abrir el flujo hasta que el cupo liberado por la conexión anterior
 * se note. El `close` del socket es asíncrono: una lectura inmediata todavía
 * vería `503`.
 */
async function openAfterRelease(
  address: string,
): Promise<{ status: number; controller: AbortController }> {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const controller = new AbortController();
    const response = await fetch(`${address}/api/v1/telemetry/stream`, {
      headers: COOKIE,
      signal: controller.signal,
    });
    if (response.status === 200) {
      return { status: response.status, controller };
    }
    controller.abort();
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('el flujo no liberó el cupo');
}

async function openStream(
  app: FastifyInstance,
  options: { headers?: Record<string, string>; since?: string } = {},
): Promise<{ response: Response; controller: AbortController; collector: StreamCollector; url: string }> {
  const address = await ensureAddress(app);
  const controller = new AbortController();
  const query = options.since === undefined ? '' : `?since=${encodeURIComponent(options.since)}`;
  const response = await fetch(`${address}/api/v1/telemetry/stream${query}`, {
    headers: { ...COOKIE, ...(options.headers ?? {}) },
    signal: controller.signal,
  });
  return { response, controller, collector: collect(response), url: address };
}

async function buildStreamApp(state: FakeState, stream: Record<string, number> = {}) {
  const app = await buildApp({
    pool: createFakePool(state),
    cookieSecure: false,
    corsOrigin: 'http://localhost:5173',
    telemetryStream: {
      maxClients: 20,
      pollMs: 15,
      heartbeatMs: 50,
      sessionRecheckMs: 10_000,
      ...stream,
    },
  });
  await app.ready();
  return app;
}

/**
 * Socket crudo mínimo: emite `close`/`error` como un `ServerResponse` y su
 * `write` puede fallar a voluntad. Es lo que vuelve observable el cierre que no
 * puede escribir (`CLOSE_FAILS`).
 */
class BreakerRaw extends EventEmitter {
  destroyed = false;
  writableEnded = false;
  /** Cuando es verdadero, `write` lanza como un socket ya cerrado. */
  failWrites = false;
  readonly writes: string[] = [];
  readonly headers: Record<string, string> = {};
  ended = 0;

  setHeader(name: string, value: string): void {
    this.headers[name] = value;
  }

  writeHead(): this {
    return this;
  }

  flushHeaders(): void {
    // Sin búfer en la prueba.
  }

  write(chunk: string): boolean {
    this.writes.push(chunk);
    if (this.failWrites) {
      const error = new Error('write after end') as NodeJS.ErrnoException;
      error.code = 'ERR_STREAM_WRITE_AFTER_END';
      throw error;
    }
    return true;
  }

  end(): this {
    this.ended += 1;
    return this;
  }
}

function fakeReply(raw: BreakerRaw): FastifyReply {
  return {
    hijack: () => undefined,
    getHeaders: () => ({ 'access-control-allow-origin': 'http://localhost:5173' }),
    raw,
  } as unknown as FastifyReply;
}

function streamParams(onClose: () => void, overrides: Record<string, unknown> = {}) {
  return {
    token: 'flujo-token',
    cursor: 5,
    snapshot: {
      units: [],
      alerts: [],
      trips: [],
      serverTime: new Date().toISOString(),
      seq: 5,
    },
    roles: ['supervisor', 'dueno'] as Role[],
    log: { warn: () => undefined } as unknown as FastifyBaseLogger,
    onClose,
    pollMs: 10_000,
    heartbeatMs: 10_000,
    sessionRecheckMs: 10_000,
    ...overrides,
  };
}

describe('Flujo en vivo (E05-REQ-21..E05-REQ-24)', () => {
  let app: FastifyInstance | null = null;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = null;
    }
  });

  it('emits the snapshot first and then orders position and alert by seq (E05-REQ-21, E05-REQ-22)', async () => {
    const state = createState();
    state.positions.set(UNIT_A, {
      seq: 4,
      lat: 21.1219,
      lng: -101.6824,
      origin_time: new Date(Date.now() - 60_000),
      source: 'localizador',
      speed_kmh: 45.74,
      heading_deg: 188,
      ignition: true,
      last_seen_at: new Date(Date.now() - 60_000),
      last_valid_point_at: new Date(Date.now() - 60_000),
      last_source: 'localizador',
    });
    state.seq = 4;
    app = await buildStreamApp(state);

    const { response, controller, collector } = await openStream(app, {
      headers: { origin: 'http://localhost:5173' },
    });
    try {
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('text/event-stream');
      expect(response.headers.get('cache-control')).toContain('no-transform');
      // `hijack()` no puede llevarse los encabezados de CORS: sin ellos el
      // flujo falla con una API en otro origen.
      expect(response.headers.get('access-control-allow-origin')).toBe(
        'http://localhost:5173',
      );

      let text = await collector.until((buffer) => buffer.includes('event: snapshot'));
      expect(text).toContain('event: snapshot');
      expect(text).toContain('id: 4');
      expect(text).toContain('"units"');
      expect(text).toContain('"alerts"');
      expect(text).toContain('"trips"');
      expect(text).toContain('"serverTime"');
      // El `snapshot` es el primer evento: ningún delta se le adelanta.
      expect(text.split('\n\n')[0]).toContain('event: snapshot');

      // Una posición que avanza y una alerta sembrada, con seq mayor.
      state.positions.set(UNIT_A, {
        seq: 5,
        lat: 21.13,
        lng: -101.69,
        origin_time: new Date(),
        source: 'localizador',
        speed_kmh: 20,
        heading_deg: 90,
        ignition: true,
        last_seen_at: new Date(),
        last_valid_point_at: new Date(),
        last_source: 'localizador',
      });
      state.seq = 6;
      state.alerts.push({
        id: '01950000-0000-7000-8000-0000000000c1',
        type: 'salida_de_corredor',
        status: 'activa',
        unit_id: UNIT_A,
        unit_code: 'M-01',
        trip_id: null,
        trip_stop_id: null,
        opened_at: new Date(),
        origin_time: new Date(),
        detail: {},
        seq: 6,
        resolved_at: null,
        resolved_by: null,
        resolution_note: null,
      });

      text = await collector.until((buffer) => buffer.includes('event: alert'));
      expect(text).toContain('event: position');
      expect(text).toContain('id: 5');
      expect(text).toContain('event: alert');
      expect(text).toContain('id: 6');
      expect(text.indexOf('id: 5')).toBeLessThan(text.indexOf('id: 6'));
    } finally {
      controller.abort();
    }
  });

  it('replays the snapshot on reconnect and clamps a cursor ahead of the server (E05-REQ-23)', async () => {
    const state = createState();
    state.seq = 3;
    app = await buildStreamApp(state);

    const lower = await openStream(app, { headers: { 'last-event-id': '1' } });
    expect(lower.response.status).toBe(200);
    const lowerText = await lower.collector.until((buffer) => buffer.includes('event: snapshot'));
    expect(lowerText).toContain('event: snapshot');
    // El snapshot es la verdad completa: el cursor vive en `snapshot.seq`.
    expect(lowerText).toContain('"seq":3');
    lower.controller.abort();

    const ahead = await openStream(app, { headers: { 'last-event-id': '999' } });
    expect(ahead.response.status).toBe(200);
    const aheadText = await ahead.collector.until((buffer) => buffer.includes('event: snapshot'));
    // Un cursor adelantado —un reinicio del servidor— se acota, no deja mudo
    // al lector.
    expect(aheadText).toContain('event: snapshot');
    expect(aheadText).toContain('"seq":3');
    ahead.controller.abort();
  });

  it('rejects a cursor that is not a non-negative integer (E05-REQ-23)', async () => {
    const state = createState();
    app = await buildStreamApp(state);

    const address = await ensureAddress(app);
    const badQuery = await fetch(`${address}/api/v1/telemetry/stream?since=abc`, {
      headers: COOKIE,
    });
    expect(badQuery.status).toBe(400);
    expect((await badQuery.json()).code).toBe('VALIDATION_ERROR');

    const badHeader = await fetch(`${address}/api/v1/telemetry/stream`, {
      headers: { ...COOKIE, 'last-event-id': '-3' },
    });
    expect(badHeader.status).toBe(400);
    expect((await badHeader.json()).code).toBe('VALIDATION_ERROR');

    // El cursor compartido con la lista exige un entero seguro: un número más
    // allá de `Number.MAX_SAFE_INTEGER` deja de ser exacto y es un `400` por los
    // dos caminos, no una consulta rara (E05-REQ-35).
    const unsafeQuery = await fetch(
      `${address}/api/v1/telemetry/stream?since=${'9'.repeat(19)}`,
      { headers: COOKIE },
    );
    expect(unsafeQuery.status).toBe(400);
    expect((await unsafeQuery.json()).code).toBe('VALIDATION_ERROR');

    const unsafeHeader = await fetch(`${address}/api/v1/telemetry/stream`, {
      headers: { ...COOKIE, 'last-event-id': '9'.repeat(19) },
    });
    expect(unsafeHeader.status).toBe(400);
    expect((await unsafeHeader.json()).code).toBe('VALIDATION_ERROR');
  });

  it('emits session and closes when the session is revoked without sliding (E05-REQ-24)', async () => {
    const state = createState();
    app = await buildStreamApp(state, { sessionRecheckMs: 25 });

    const { response, controller, collector } = await openStream(app);
    expect(response.status).toBe(200);
    await collector.until((buffer) => buffer.includes('event: snapshot'));

    state.revoked = true;
    const text = await collector.until((buffer) => buffer.includes('event: session'), 3000);
    expect(text).toContain('event: session');
    expect(text).toContain('"reason":"revoked"');

    controller.abort();
  });

  it('revalidates the stream session without sliding or rewriting the session (E05-REQ-24)', async () => {
    const state = createState();
    app = await buildStreamApp(state, { sessionRecheckMs: 20 });

    const { response, controller, collector } = await openStream(app);
    expect(response.status).toBe(200);
    await collector.until((buffer) => buffer.includes('event: snapshot'));

    const initialExpiresAt = state.sessionExpiresAt.getTime();
    const deadline = Date.now() + 2000;
    while (state.sessionPeekCount < 3 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    // La conexión y al menos dos revalidaciones periódicas leyeron la sesión.
    expect(state.sessionPeekCount).toBeGreaterThanOrEqual(3);
    // Ninguna revalidación deslizó la sesión ni reescribió la cookie.
    expect(state.sessionUpdateCount).toBe(0);
    expect(state.sessionExpiresAt.getTime()).toBe(initialExpiresAt);
    expect(response.headers.get('set-cookie')).toBeNull();

    controller.abort();
  });

  it('emits expired and password_required session reasons (E05-REQ-24)', async () => {
    const state = createState();
    app = await buildStreamApp(state, { sessionRecheckMs: 25 });

    // Sesión vencida: el `peekSession` de la revalidación ve las marcas en el
    // pasado y cierra el flujo con `expired`.
    const expired = await openStream(app);
    expect(expired.response.status).toBe(200);
    await expired.collector.until((buffer) => buffer.includes('event: snapshot'));
    state.expired = true;
    const expiredText = await expired.collector.until(
      (buffer) => buffer.includes('event: session'),
      3000,
    );
    expect(expiredText).toContain('event: session');
    expect(expiredText).toContain('"reason":"expired"');
    expired.controller.abort();

    // Contraseña temporal pendiente: si aparece durante el flujo (un
    // restablecimiento), la revalidación cierra con `password_required`.
    state.expired = false;
    state.passwordRequired = false;
    const required = await openStream(app);
    expect(required.response.status).toBe(200);
    await required.collector.until((buffer) => buffer.includes('event: snapshot'));
    state.passwordRequired = true;
    const requiredText = await required.collector.until(
      (buffer) => buffer.includes('event: session'),
      3000,
    );
    expect(requiredText).toContain('event: session');
    expect(requiredText).toContain('"reason":"password_required"');
    required.controller.abort();
  });

  it('caps concurrent streams with 503 STREAM_UNAVAILABLE', async () => {
    const state = createState();
    app = await buildApp({
      pool: createFakePool(state),
      cookieSecure: false,
      telemetryStream: { maxClients: 1, pollMs: 50, heartbeatMs: 1000, sessionRecheckMs: 10_000 },
    });
    await app.ready();

    const first = await openStream(app);
    await first.collector.until((buffer) => buffer.includes('event: snapshot'));

    const address = await ensureAddress(app);
    const second = await fetch(`${address}/api/v1/telemetry/stream`, { headers: COOKIE });
    expect(second.status).toBe(503);
    expect((await second.json()).code).toBe('STREAM_UNAVAILABLE');

    first.controller.abort();
  });

  it('rejects an unauthorized role or a pending password at connect (E05-REQ-24)', async () => {
    const state = createState();
    state.role = 'vendedor';
    app = await buildStreamApp(state);
    const address = await ensureAddress(app);

    const forbidden = await fetch(`${address}/api/v1/telemetry/stream`, { headers: COOKIE });
    expect(forbidden.status).toBe(403);
    expect((await forbidden.json()).code).toBe('FORBIDDEN');

    state.role = 'supervisor';
    state.passwordRequired = true;
    const password = await fetch(`${address}/api/v1/telemetry/stream`, { headers: COOKIE });
    expect(password.status).toBe(403);
    expect((await password.json()).code).toBe('PASSWORD_CHANGE_REQUIRED');
  });

  it('clears an expired cookie instead of letting the browser retry with it (E05-REQ-24)', async () => {
    const state = createState();
    state.expired = true;
    app = await buildStreamApp(state);
    const address = await ensureAddress(app);

    const response = await fetch(`${address}/api/v1/telemetry/stream`, { headers: COOKIE });
    expect(response.status).toBe(401);
    const cookie = response.headers.get('set-cookie') ?? '';
    expect(cookie).toContain('gk_session=');
    // La cookie se vacía: no queda una credencial muerta que el navegador
    // vuelva a presentar en cada reintento.
    expect(cookie).toMatch(/gk_session=;/);
  });

  it('closes the stream when the owner role is demoted (E05-REQ-24)', async () => {
    const state = createState();
    app = await buildStreamApp(state, { sessionRecheckMs: 25 });

    const { controller, collector } = await openStream(app);
    await collector.until((buffer) => buffer.includes('event: snapshot'));

    state.role = 'vendedor';
    const text = await collector.until((buffer) => buffer.includes('event: session'), 3000);
    expect(text).toContain('event: session');
    expect(text).toContain('"reason":"revoked"');
    controller.abort();
  });

  it('releases the quota when the client closes the stream (E05-REQ-24)', async () => {
    const state = createState();
    app = await buildApp({
      pool: createFakePool(state),
      cookieSecure: false,
      telemetryStream: { maxClients: 1, pollMs: 50, heartbeatMs: 1000, sessionRecheckMs: 10_000 },
    });
    await app.ready();
    const address = await ensureAddress(app);

    const first = await openStream(app);
    await first.collector.until((buffer) => buffer.includes('event: snapshot'));
    first.controller.abort();

    // El cupo se libera en cuanto el socket cierra: otra conexión entra sin
    // esperar a que la anterior expire sola.
    const second = await openAfterRelease(address);
    expect(second.status).toBe(200);
    second.controller.abort();
  });

  it('releases the quota when the client aborts before the snapshot is written (E05-REQ-24)', async () => {
    const state = createState();
    let releaseGate: () => void = () => undefined;
    const gateReached = new Promise<void>((resolve) => {
      state.onGateHit = () => resolve();
    });
    state.gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });

    app = await buildApp({
      pool: createFakePool(state),
      cookieSecure: false,
      telemetryStream: { maxClients: 1, pollMs: 50, heartbeatMs: 1000, sessionRecheckMs: 10_000 },
    });
    await app.ready();
    const address = await ensureAddress(app);

    const controller = new AbortController();
    const pending = fetch(`${address}/api/v1/telemetry/stream`, {
      headers: COOKIE,
      signal: controller.signal,
    }).catch(() => null);

    // El `snapshot` ya está en curso y el cliente corta: el socket queda
    // destruido antes de escribir la cabecera SSE.
    await gateReached;
    controller.abort();
    state.gate = null;
    releaseGate();
    await pending;

    const second = await openAfterRelease(address);
    expect(second.status).toBe(200);
    second.controller.abort();
  });

  it('closes open streams on shutdown so the process can terminate (E05-REQ-21)', async () => {
    const state = createState();
    const instance = await buildStreamApp(state);
    const { response, controller, collector } = await openStream(instance);
    expect(response.status).toBe(200);
    await collector.until((buffer) => buffer.includes('event: snapshot'));

    const outcome = await Promise.race([
      instance.close().then(() => 'closed' as const),
      new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 5000)),
    ]);
    expect(outcome).toBe('closed');
    controller.abort();
  });

  it('keeps the stream open with a ping comment and requires the read roles', async () => {
    const state = createState();
    app = await buildStreamApp(state, { heartbeatMs: 20, pollMs: 1000 });

    const { response, controller, collector } = await openStream(app);
    const text = await collector.until((buffer) => buffer.includes(': ping'));
    expect(text).toContain(': ping');
    controller.abort();

    const address = await ensureAddress(app);
    const withoutSession = await fetch(`${address}/api/v1/telemetry/stream`);
    expect(withoutSession.status).toBe(401);
  });
});

describe('Cierre del flujo (E05-REQ-24)', () => {
  it('reports the stream inactive when the snapshot write already cleaned up (CLOSE_FAILS)', () => {
    const raw = new BreakerRaw();
    // El socket falla desde la primera escritura: el `snapshot` no llega.
    raw.failWrites = true;
    let releases = 0;
    const handlers = openStreamResponse(
      { pool: createFakePool(createState()), appTimezone: 'America/Mexico_City' },
      fakeReply(raw),
      streamParams(() => {
        releases += 1;
      }),
    );

    // El cupo ya se liberó y el flujo no queda registrado: un cierre muerto no
    // puede quedarse en el conjunto de flujos abiertos.
    expect(handlers.active).toBe(false);
    expect(releases).toBe(1);
    expect(raw.writes.some((chunk) => chunk.includes('event: snapshot'))).toBe(true);
  });

  it('releases the quota when the socket fails writing the heartbeat', async () => {
    const raw = new BreakerRaw();
    let releases = 0;
    openStreamResponse(
      { pool: createFakePool(createState()), appTimezone: 'America/Mexico_City' },
      fakeReply(raw),
      streamParams(
        () => {
          releases += 1;
        },
        { heartbeatMs: 10 },
      ),
    );

    expect(releases).toBe(0);
    // El pulso usa la misma escritura capturada que el cierre: si el socket ya
    // está muerto, el cupo se libera sin esperar al `close`.
    raw.failWrites = true;
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(releases).toBe(1);
    expect(raw.writes.some((chunk) => chunk.includes(': ping'))).toBe(true);
  });

  it('releases the quota when the socket fails writing the session close (CLOSE_FAILS)', () => {
    const raw = new BreakerRaw();
    let releases = 0;
    const handlers = openStreamResponse(
      { pool: createFakePool(createState()), appTimezone: 'America/Mexico_City' },
      fakeReply(raw),
      streamParams(() => {
        releases += 1;
      }),
    );

    expect(handlers.active).toBe(true);
    // El `snapshot` sí se escribió: la falla es del cierre, no de la apertura.
    expect(raw.writes.some((chunk) => chunk.includes('event: snapshot'))).toBe(true);
    expect(releases).toBe(0);

    // El socket empieza a fallar: la escritura del evento `session` lanza.
    raw.failWrites = true;
    expect(() => handlers.close('revoked')).not.toThrow();
    expect(raw.writes[raw.writes.length - 1]).toContain('event: session');

    // `cleanup` y la liberación del cupo ocurren igual, y el socket se termina.
    expect(releases).toBe(1);
    expect(raw.ended).toBe(1);

    // El cierre es idempotente: repetirlo no libera dos veces ni vuelve a
    // escribir sobre el socket muerto.
    const writes = raw.writes.length;
    handlers.close('revoked');
    handlers.close();
    handlers.writeEvent('position', { unitId: 'x' });
    expect(releases).toBe(1);
    expect(raw.ended).toBe(1);
    expect(raw.writes).toHaveLength(writes);
  });
});

describe('Flota con posición (E05-REQ-18, E05-REQ-19)', () => {
  let app: FastifyInstance | null = null;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = null;
    }
  });

  it('lists every active unit with position or null and derives reporting from unit_reporting', async () => {
    const state = createState();
    state.positions.set(UNIT_A, {
      seq: 2,
      lat: 21.12,
      lng: -101.68,
      origin_time: new Date(Date.now() - 10 * 60_000),
      source: 'telefono',
      speed_kmh: null,
      heading_deg: null,
      ignition: null,
      last_seen_at: new Date(Date.now() - 10 * 60_000),
      last_valid_point_at: new Date(Date.now() - 10 * 60_000),
      last_source: 'telefono',
    });
    // La segunda unidad no tiene posición viva ni pulso: `sin_telemetria`.
    state.seq = 2;

    app = await buildStreamApp(state);
    const address = await ensureAddress(app);
    const response = await fetch(`${address}/api/v1/telemetry/units`, { headers: COOKIE });
    expect(response.status).toBe(200);

    const body = await response.json();
    expect(body.units).toHaveLength(2);
    expect(body.serverTime).toBeTruthy();
    expect(body.seq).toBe(2);

    const [first, second] = body.units;
    expect(first).toMatchObject({
      unitId: UNIT_A,
      code: 'M-01',
      position: { source: 'telefono', seq: 2 },
      reporting: { status: 'reportando', lastSource: 'telefono' },
    });
    // Una unidad sin puntos aparece `sin_telemetria` y sin posición.
    expect(second).toMatchObject({
      unitId: UNIT_B,
      code: 'M-02',
      position: null,
      reporting: { status: 'sin_telemetria', lastSource: null, lastSeenAt: null },
    });
  });
});

/** Base que solo registra las sentencias: no hay PostgreSQL en esta suite. */
function recordingDb(statements: string[]) {
  return {
    query: async <T>(text: string): Promise<{ rows: T[]; rowCount: number }> => {
      statements.push(text.replace(/\s+/g, ' ').trim());
      return { rows: [], rowCount: 0 };
    },
  };
}

describe('Lecturas del flujo (E05-REQ-21, E05-REQ-22)', () => {
  it('reads the counter before the projections in snapshot and deltas', async () => {
    const statements: string[] = [];
    const db = recordingDb(statements);

    await loadSnapshot(db, new Date('2026-12-12T10:00:00.000Z'));
    // El contador primero: una fila confirmada después de esta lectura tiene
    // un `seq` mayor y llega como delta; al revés se perdería.
    expect(statements[0]).toContain('FROM telemetry_stream_seq');
    expect(statements.slice(1).some((sql) => sql.includes('FROM units u'))).toBe(true);
    expect(statements.slice(1).some((sql) => sql.includes('FROM alerts a'))).toBe(true);
    expect(statements.slice(1).some((sql) => sql.includes('FROM trips t'))).toBe(true);

    statements.length = 0;
    await loadDeltas(db, 7, new Date('2026-12-12T10:00:00.000Z'));
    expect(statements[0]).toContain('FROM telemetry_stream_seq');
    // El cursor avanzado viaja como parámetro de las tres lecturas.
    expect(statements.filter((sql) => sql.includes('> $1'))).toHaveLength(3);
  });

  it('filters the same active trips in the snapshot and in the deltas', async () => {
    const statements: string[] = [];
    const db = recordingDb(statements);

    await loadTrips(db);
    await loadTrips(db, { sinceSeq: 4 });

    expect(statements).toHaveLength(2);
    for (const sql of statements) {
      expect(sql).toContain("t.status IN ('asignado', 'en_curso')");
    }
    // El delta además exige un `seq` mayor que el cursor.
    expect(statements[1]).toContain('l.seq > $1');
    expect(statements[0]).not.toContain('l.seq > $1');
  });
});
