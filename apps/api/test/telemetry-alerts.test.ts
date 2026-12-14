import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import type { Role } from '@geokontrol/core';
import { buildApp } from '../src/app.js';
import { SESSION_COOKIE_NAME, hashSessionToken } from '../src/auth/session.js';

/**
 * Alertas del tablero (`E05-REQ-35`, `E05-REQ-36`, `E05-REQ-37`).
 *
 * Doble de `Pool` en memoria por coincidencia de SQL, como la suite del flujo:
 * el listado lee la misma fila que el flujo y la resolución guarda decisión,
 * autor y hora con un `seq` nuevo.
 */

interface UserRecord {
  id: string;
  username: string;
  full_name: string;
  role: Role;
  must_change_password: boolean;
}

interface AlertRecord {
  id: string;
  type: string;
  status: 'activa' | 'resuelta' | 'descartada';
  unit_id: string;
  trip_id: string | null;
  trip_stop_id: string | null;
  opened_at: Date;
  origin_time: Date;
  dedupe_key: string;
  detail: Record<string, unknown>;
  seq: number;
  resolved_at: Date | null;
  resolved_by: string | null;
  resolution_note: string | null;
}

const SUPERVISOR_ID = '01960000-0000-7000-8000-000000000101';
const OWNER_ID = '01960000-0000-7000-8000-000000000102';
const VENDOR_ID = '01960000-0000-7000-8000-000000000103';
const UNIT_A = '01960000-0000-7000-8000-0000000000a1';
const UNIT_B = '01960000-0000-7000-8000-0000000000b1';

const USERS: Record<string, UserRecord> = {
  supervisor: {
    id: SUPERVISOR_ID,
    username: 'a.torres',
    full_name: 'Ana Torres',
    role: 'supervisor',
    must_change_password: false,
  },
  dueno: {
    id: OWNER_ID,
    username: 'r.salazar',
    full_name: 'Roberto Salazar',
    role: 'dueno',
    must_change_password: false,
  },
  vendedor: {
    id: VENDOR_ID,
    username: 'v.mostrador',
    full_name: 'Vendedor',
    role: 'vendedor',
    must_change_password: false,
  },
};

const rawTokenByRole: Record<string, string> = {
  supervisor: 'supervisor-token',
  dueno: 'dueno-token',
  vendedor: 'vendedor-token',
};

function createFakePool() {
  let seq = 10;
  const units = new Map([
    [UNIT_A, { code: 'M-01' }],
    [UNIT_B, { code: 'M-02' }],
  ]);
  const alerts: AlertRecord[] = [
    {
      id: '01960000-0000-7000-8000-000000000201',
      type: 'salida_de_corredor',
      status: 'activa',
      unit_id: UNIT_A,
      trip_id: null,
      trip_stop_id: null,
      opened_at: new Date('2026-12-11T21:00:00.000Z'),
      origin_time: new Date('2026-12-11T20:30:00.000Z'),
      dedupe_key: 'corredor:t:1:1',
      detail: { routeVersion: 1 },
      seq: 8,
      resolved_at: null,
      resolved_by: null,
      resolution_note: null,
    },
    {
      id: '01960000-0000-7000-8000-000000000202',
      type: 'demora',
      status: 'activa',
      unit_id: UNIT_B,
      trip_id: null,
      trip_stop_id: null,
      opened_at: new Date('2026-12-11T21:05:00.000Z'),
      origin_time: new Date('2026-12-11T20:00:00.000Z'),
      dedupe_key: 'demora:t:s',
      detail: {},
      seq: 9,
      resolved_at: null,
      resolved_by: null,
      resolution_note: null,
    },
    {
      id: '01960000-0000-7000-8000-000000000203',
      type: 'corralon_fuera_de_hora',
      status: 'resuelta',
      unit_id: UNIT_A,
      trip_id: null,
      trip_stop_id: null,
      opened_at: new Date('2026-12-10T21:00:00.000Z'),
      origin_time: new Date('2026-12-10T20:00:00.000Z'),
      dedupe_key: 'corralon:u:2026-12-10',
      detail: {},
      seq: 7,
      resolved_at: new Date('2026-12-10T23:00:00.000Z'),
      resolved_by: SUPERVISOR_ID,
      resolution_note: 'Entró tarde.',
    },
  ];

  const alertRow = (row: AlertRecord) => ({
    id: row.id,
    type: row.type,
    status: row.status,
    unit_id: row.unit_id,
    unit_code: units.get(row.unit_id)?.code ?? '??',
    trip_id: row.trip_id,
    trip_stop_id: row.trip_stop_id,
    opened_at: row.opened_at,
    origin_time: row.origin_time,
    detail: row.detail,
    seq: row.seq,
    resolved_at: row.resolved_at,
    resolved_by: row.resolved_by,
    resolution_note: row.resolution_note,
  });

  const query = async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<{ rows: T[]; rowCount: number | null }> => {
    const flat = sql.replace(/\s+/g, ' ').trim();
    const done = (rows: unknown[]) => ({ rows: rows as T[], rowCount: rows.length });

    if (flat === 'BEGIN' || flat === 'COMMIT' || flat === 'ROLLBACK') return done([]);

    if (flat.startsWith('SELECT s.id AS session_id')) {
      const hash = params[0] as Buffer;
      const entry = Object.values(USERS).find((user) =>
        hashSessionToken(rawTokenByRole[user.role]!).equals(hash),
      );
      if (!entry) return done([]);
      return done([
        {
          session_id: 'session-1',
          revoked_at: null,
          expires_at: new Date(Date.now() + 60 * 60_000),
          max_expires_at: new Date(Date.now() + 7 * 24 * 60 * 60_000),
          user_id: entry.id,
          username: entry.username,
          full_name: entry.full_name,
          role: entry.role,
          must_change_password: entry.must_change_password,
          user_status: 'active',
        },
      ]);
    }

    if (flat.startsWith('UPDATE sessions SET last_activity_at = now(),')) {
      return done([{ expires_at: new Date(Date.now() + 12 * 60 * 60_000) }]);
    }

    if (flat.startsWith('SELECT count(*)::text AS activa FROM alerts')) {
      return done([{ activa: String(alerts.filter((row) => row.status === 'activa').length) }]);
    }

    if (flat.includes('FROM alerts a') && flat.includes('JOIN units u')) {
      if (flat.includes('WHERE a.id = $1')) {
        const row = alerts.find((candidate) => candidate.id === String(params[0]));
        return done(row ? [alertRow(row)] : []);
      }
      const status = String(params[0]);
      const hasSince = flat.includes('a.seq > $2');
      const since = hasSince ? Number(params[1]) : null;
      const limit = Number(params[params.length - 1]);
      const rows = alerts
        .filter(
          (row) =>
            row.status === status && (since === null || row.seq > since),
        )
        .sort((left, right) =>
          // Con cursor el backend ordena por `seq`; sin cursor, por hora de
          // origen. El doble honra la sentencia para que la prueba observe el
          // orden real.
          flat.includes('ORDER BY a.seq ASC')
            ? left.seq - right.seq || left.id.localeCompare(right.id)
            : left.origin_time.getTime() - right.origin_time.getTime() ||
              left.id.localeCompare(right.id),
        )
        .slice(0, limit);
      return done(rows.map(alertRow));
    }

    if (flat.startsWith('SELECT status FROM alerts WHERE id = $1')) {
      const row = alerts.find((candidate) => candidate.id === String(params[0]));
      return done(row ? [{ status: row.status }] : []);
    }

    if (flat.startsWith('UPDATE telemetry_stream_seq')) {
      seq += 1;
      return done([{ last_seq: seq }]);
    }

    if (flat.startsWith('UPDATE alerts SET status = $2')) {
      const row = alerts.find((candidate) => candidate.id === String(params[0]));
      // La decisión es el `UPDATE … WHERE status = 'activa'`: una fila ya
      // cerrada no se toca y la lectura posterior distingue 404 de 409.
      if (!row || row.status !== 'activa') return done([]);
      row.status = params[1] as AlertRecord['status'];
      row.resolved_at = new Date();
      row.resolved_by = String(params[2]);
      row.resolution_note = params[3] === null ? null : String(params[3]);
      row.seq = Number(params[4]);
      return done([{ id: row.id }]);
    }

    throw new Error(`Unhandled alert route query: ${flat}`);
  };

  const client = {
    query,
    release() {
      // sin recursos que liberar
    },
  };

  return {
    alerts,
    lastSeq: () => seq,
    connect: async () => client,
    query,
    end: async () => undefined,
  } as unknown as Pool & { alerts: AlertRecord[]; lastSeq: () => number };
}

function cookieFor(role: 'supervisor' | 'dueno' | 'vendedor'): Record<string, string> {
  return { [SESSION_COOKIE_NAME]: rawTokenByRole[role]! };
}

async function setup(): Promise<{
  app: FastifyInstance;
  pool: Pool & { alerts: AlertRecord[]; lastSeq: () => number };
}> {
  const pool = createFakePool();
  const app = await buildApp({
    pool,
    cookieSecure: false,
    appTimezone: 'America/Mexico_City',
  });
  await app.ready();
  return { app, pool };
}

describe('GET /api/v1/telemetry/alerts (E05-REQ-35)', () => {
  it('lists only active alerts ordered by origin time with the active count', async () => {
    const { app } = await setup();
    try {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/alerts',
        cookies: cookieFor('supervisor'),
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.items).toHaveLength(2);
      expect(body.items.map((row: { type: string }) => row.type)).toEqual([
        'demora',
        'salida_de_corredor',
      ]);
      expect(body.counts).toEqual({ activa: 2 });
      expect(body.items[0]).toMatchObject({ unitCode: 'M-02', status: 'activa' });
    } finally {
      await app.close();
    }
  });

  it('filters by status, cursor and limit; the count stays over every active alert', async () => {
    const { app } = await setup();
    try {
      const resolved = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/alerts?status=resuelta',
        cookies: cookieFor('dueno'),
      });
      expect(resolved.statusCode).toBe(200);
      expect(resolved.json().items.map((row: { id: string }) => row.id)).toEqual([
        '01960000-0000-7000-8000-000000000203',
      ]);
      expect(resolved.json().counts).toEqual({ activa: 2 });

      const paged = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/alerts?limit=1&since=8',
        cookies: cookieFor('dueno'),
      });
      expect(paged.statusCode).toBe(200);
      expect(paged.json().items).toHaveLength(1);
      expect(paged.json().items[0].seq).toBe(9);

      // Con cursor el orden es el del `seq`, no la hora de origen: una página
      // truncada por `limit` no puede perder filas.
      const cursorOrdered = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/alerts?since=0&limit=2',
        cookies: cookieFor('dueno'),
      });
      expect(cursorOrdered.statusCode).toBe(200);
      expect(cursorOrdered.json().items.map((row: { seq: number }) => row.seq)).toEqual([8, 9]);
    } finally {
      await app.close();
    }
  });

  it('rejects an invalid cursor and an unauthorized role', async () => {
    const { app } = await setup();
    try {
      const badCursor = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/alerts?since=abc',
        cookies: cookieFor('supervisor'),
      });
      expect(badCursor.statusCode).toBe(400);
      expect(badCursor.json().code).toBe('VALIDATION_ERROR');

      // Un cursor que ya no es un entero seguro no es una consulta rara: es un
      // error de entrada (E05-REQ-35).
      const unsafeCursor = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/alerts?since=${'9'.repeat(19)}`,
        cookies: cookieFor('supervisor'),
      });
      expect(unsafeCursor.statusCode).toBe(400);
      expect(unsafeCursor.json().code).toBe('VALIDATION_ERROR');

      const vendor = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/alerts',
        cookies: cookieFor('vendedor'),
      });
      expect(vendor.statusCode).toBe(403);

      const anonymous = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/alerts',
      });
      expect(anonymous.statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });
});

describe('POST /api/v1/telemetry/alerts/:id/resolve (E05-REQ-36, E05-REQ-37)', () => {
  it('keeps decision, note, author and hour, and moves the stream seq', async () => {
    const { app, pool } = await setup();
    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/alerts/01960000-0000-7000-8000-000000000201/resolve',
        cookies: cookieFor('supervisor'),
        payload: { resolution: 'atendido', note: 'Se revisó la ruta.' },
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.status).toBe('resuelta');
      expect(body.resolvedBy).toBe(SUPERVISOR_ID);
      expect(body.resolutionNote).toBe('Se revisó la ruta.');
      expect(body.resolvedAt).toBeTruthy();
      expect(body.seq).toBe(11);
      expect(pool.alerts[0]!.status).toBe('resuelta');
    } finally {
      await app.close();
    }
  });

  it('maps falso_positivo to descartada and accepts a missing note', async () => {
    const { app, pool } = await setup();
    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/alerts/01960000-0000-7000-8000-000000000202/resolve',
        cookies: cookieFor('supervisor'),
        payload: { resolution: 'falso_positivo' },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().status).toBe('descartada');
      expect(response.json().resolutionNote).toBeNull();
      expect(pool.alerts[1]!.resolved_by).toBe(SUPERVISOR_ID);
    } finally {
      await app.close();
    }
  });

  it('answers 409 on a second resolution and leaves the first decision intact', async () => {
    const { app, pool } = await setup();
    try {
      const first = await app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/alerts/01960000-0000-7000-8000-000000000201/resolve',
        cookies: cookieFor('supervisor'),
        payload: { resolution: 'atendido', note: 'primera' },
      });
      expect(first.statusCode).toBe(200);

      const second = await app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/alerts/01960000-0000-7000-8000-000000000201/resolve',
        cookies: cookieFor('supervisor'),
        payload: { resolution: 'falso_positivo', note: 'segunda' },
      });
      expect(second.statusCode).toBe(409);
      expect(second.json().code).toBe('ALERT_ALREADY_RESOLVED');
      expect(pool.alerts[0]!.resolution_note).toBe('primera');
      expect(pool.alerts[0]!.status).toBe('resuelta');
    } finally {
      await app.close();
    }
  });

  it('answers 404 and 409 without moving the stream cursor (E05-REQ-37)', async () => {
    const { app, pool } = await setup();
    try {
      const before = pool.lastSeq();

      const missing = await app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/alerts/01960000-0000-7000-8000-0000000002ff/resolve',
        cookies: cookieFor('supervisor'),
        payload: { resolution: 'atendido' },
      });
      expect(missing.statusCode).toBe(404);
      expect(missing.json().code).toBe('ALERT_NOT_FOUND');
      // Un 404 no numera nada: la fila se lee antes de tomar el `seq`.
      expect(pool.lastSeq()).toBe(before);

      const first = await app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/alerts/01960000-0000-7000-8000-000000000201/resolve',
        cookies: cookieFor('supervisor'),
        payload: { resolution: 'atendido', note: 'primera' },
      });
      expect(first.statusCode).toBe(200);
      const afterFirst = pool.lastSeq();
      expect(afterFirst).toBeGreaterThan(before);

      const second = await app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/alerts/01960000-0000-7000-8000-000000000201/resolve',
        cookies: cookieFor('supervisor'),
        payload: { resolution: 'falso_positivo', note: 'segunda' },
      });
      expect(second.statusCode).toBe(409);
      expect(second.json().code).toBe('ALERT_ALREADY_RESOLVED');
      // Tampoco el 409 consume un número nuevo.
      expect(pool.lastSeq()).toBe(afterFirst);
    } finally {
      await app.close();
    }
  });

  it('answers 404 for an unknown alert and refuses the owner', async () => {
    const { app } = await setup();
    try {
      const missing = await app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/alerts/01960000-0000-7000-8000-0000000002ff/resolve',
        cookies: cookieFor('supervisor'),
        payload: { resolution: 'atendido' },
      });
      expect(missing.statusCode).toBe(404);
      expect(missing.json().code).toBe('ALERT_NOT_FOUND');

      const owner = await app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/alerts/01960000-0000-7000-8000-000000000201/resolve',
        cookies: cookieFor('dueno'),
        payload: { resolution: 'atendido' },
      });
      expect(owner.statusCode).toBe(403);
    } finally {
      await app.close();
    }
  });

  it('rejects an unknown resolution with a validation error', async () => {
    const { app } = await setup();
    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/alerts/01960000-0000-7000-8000-000000000201/resolve',
        cookies: cookieFor('supervisor'),
        payload: { resolution: 'ignorar' },
      });
      expect(response.statusCode).toBe(400);
    } finally {
      await app.close();
    }
  });
});
