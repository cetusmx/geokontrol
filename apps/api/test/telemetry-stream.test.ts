import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { buildApp } from '../src/app.js';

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
      return {
        rows: [
          {
            session_id: 'session-1',
            revoked_at: state.revoked ? new Date(timestamp) : null,
            // Una sesión vencida devuelve sus marcas en el pasado: es lo que
            // `peekSession` mira para emitir `expired`.
            expires_at: state.expired
              ? new Date(timestamp - 60_000)
              : new Date(timestamp + 60 * 60_000),
            max_expires_at: state.expired
              ? new Date(timestamp - 120_000)
              : new Date(timestamp + 6 * 24 * 60 * 60_000),
            user_id: 'user-1',
            username: 'a.torres',
            full_name: 'Ana Torres',
            role: 'supervisor',
            must_change_password: state.passwordRequired,
            user_status: 'active',
          },
        ],
        rowCount: 1,
      };
    }

    if (sql.includes('FROM telemetry_stream_seq')) {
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
