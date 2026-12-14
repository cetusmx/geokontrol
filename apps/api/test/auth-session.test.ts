import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import type { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { AppError } from '@geokontrol/core';
import type { DbClient } from '../src/db.js';
import {
  SESSION_COOKIE_NAME,
  authenticateAndSlideSession,
  evaluateSession,
  peekSession,
  type SessionRow,
} from '../src/auth/session.js';
import { authPlugin } from '../src/auth/plugin.js';

const NOW = Date.parse('2026-12-14T15:00:00.000Z');

function sessionRow(overrides: Partial<SessionRow> = {}): SessionRow {
  return {
    session_id: 'session-1',
    revoked_at: null,
    expires_at: new Date(NOW + 60 * 60_000),
    max_expires_at: new Date(NOW + 7 * 24 * 60 * 60_000),
    user_id: 'user-1',
    username: 'a.torres',
    full_name: 'Ana Torres',
    role: 'supervisor',
    must_change_password: false,
    user_status: 'active',
    ...overrides,
  };
}

/** Fila vigente respecto al reloj real, para los caminos que evalúan con `Date.now()`. */
function liveSessionRow(overrides: Partial<SessionRow> = {}): SessionRow {
  const now = Date.now();
  return sessionRow({
    expires_at: new Date(now + 60 * 60_000),
    max_expires_at: new Date(now + 7 * 24 * 60 * 60_000),
    ...overrides,
  });
}

interface FakeDb {
  db: DbClient;
  pool: Pool;
  updates: Array<{ sessionId: string; hours: string }>;
  selects: number;
}

/** Doble mínimo que responde la lectura única de sesión y el `UPDATE` de deslizamiento. */
function createFakeDb(row: SessionRow | null): FakeDb {
  const updates: Array<{ sessionId: string; hours: string }> = [];
  let selects = 0;

  const query = async (sql: string, params: unknown[] = []) => {
    const normalized = sql.replace(/\s+/g, ' ').trim();

    if (normalized === 'BEGIN' || normalized === 'COMMIT' || normalized === 'ROLLBACK') {
      return { rows: [], rowCount: 0 };
    }

    if (normalized.startsWith('SELECT s.id AS session_id')) {
      selects += 1;
      return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
    }

    if (normalized.startsWith('UPDATE sessions SET last_activity_at = now(),')) {
      const sessionId = String(params[0]);
      const hours = String(params[1]);
      updates.push({ sessionId, hours });
      if (!row) return { rows: [], rowCount: 0 };
      const now = Date.now();
      const slid = now + Number(hours) * 3600_000;
      const expires = new Date(
        Math.min(slid, new Date(row.max_expires_at).getTime()),
      );
      return { rows: [{ expires_at: expires }], rowCount: 1 };
    }

    throw new Error(`Unhandled session query: ${normalized}`);
  };

  const client = {
    query,
    release() {
      // sin recursos que liberar
    },
  };

  return {
    db: { query } as unknown as DbClient,
    pool: {
      query,
      connect: async () => client,
    } as unknown as Pool,
    get updates() {
      return updates;
    },
    get selects() {
      return selects;
    },
  } as FakeDb;
}

describe('evaluateSession', () => {
  it('accepts a valid row and maps the joined user to AuthUser', () => {
    const row = sessionRow({ must_change_password: true });
    const result = evaluateSession(row, NOW);

    expect(result).toEqual({
      session: {
        sessionId: 'session-1',
        expiresAt: row.expires_at,
        user: {
          id: 'user-1',
          username: 'a.torres',
          fullName: 'Ana Torres',
          role: 'supervisor',
          mustChangePassword: true,
        },
      },
    });
  });

  it('rejects a revoked session before looking at expiration', () => {
    expect(
      evaluateSession(
        sessionRow({
          revoked_at: new Date(NOW - 1000),
          expires_at: new Date(NOW - 1000),
          max_expires_at: new Date(NOW - 2000),
        }),
        NOW,
      ),
    ).toEqual({ reason: 'revoked' });
  });

  it('rejects an inactive user as revoked', () => {
    expect(evaluateSession(sessionRow({ user_status: 'inactive' }), NOW)).toEqual({
      reason: 'revoked',
    });
  });

  it('rejects when expires_at is not after now, including the boundary', () => {
    expect(
      evaluateSession(sessionRow({ expires_at: new Date(NOW - 1) }), NOW),
    ).toEqual({ reason: 'expired' });
    expect(evaluateSession(sessionRow({ expires_at: new Date(NOW) }), NOW)).toEqual({
      reason: 'expired',
    });
  });

  it('rejects when max_expires_at is not after now even if expires_at is later', () => {
    expect(
      evaluateSession(
        sessionRow({
          expires_at: new Date(NOW + 60 * 60_000),
          max_expires_at: new Date(NOW),
        }),
        NOW,
      ),
    ).toEqual({ reason: 'expired' });
  });

  it('accepts a Date as now', () => {
    const row = sessionRow();
    expect('session' in evaluateSession(row, new Date(NOW))).toBe(true);
    expect('session' in evaluateSession(row, new Date(NOW + 8 * 24 * 60 * 60_000))).toBe(
      false,
    );
  });
});

describe('paridad de peekSession y authenticateAndSlideSession', () => {
  const rejectionScenarios: Array<{
    name: string;
    patch: Partial<SessionRow>;
    reason: 'revoked' | 'expired';
  }> = [
    {
      name: 'max_expires_at vencido',
      patch: {
        expires_at: new Date(NOW + 60 * 60_000),
        max_expires_at: new Date(Date.now() - 60_000),
      },
      reason: 'expired',
    },
    {
      name: 'revocación',
      patch: { revoked_at: new Date() },
      reason: 'revoked',
    },
    {
      name: 'usuario inactivo',
      patch: { user_status: 'inactive' },
      reason: 'revoked',
    },
  ];

  for (const scenario of rejectionScenarios) {
    it(`ambos caminos rechazan ${scenario.name} sin UPDATE de deslizamiento`, async () => {
      const fake = createFakeDb(liveSessionRow(scenario.patch));

      const peek = await peekSession(fake.db, 'raw-token');
      expect(peek).toEqual({ reason: scenario.reason });

      const auth = await authenticateAndSlideSession(fake.pool, 'raw-token');
      expect(auth).toBeNull();

      expect(fake.updates).toHaveLength(0);
    });
  }

  it('ambos caminos aceptan una sesión válida con el mismo mapeo; solo el de sesión desliza', async () => {
    const row = liveSessionRow();
    const peekFake = createFakeDb(row);
    const peeked = await peekSession(peekFake.db, 'raw-token');
    expect('session' in peeked).toBe(true);
    if (!('session' in peeked)) return;
    expect(peekFake.updates).toHaveLength(0);

    const slideFake = createFakeDb(row);
    const slid = await authenticateAndSlideSession(slideFake.pool, 'raw-token');
    expect(slid).not.toBeNull();
    expect(slid!.sessionId).toBe(peeked.session.sessionId);
    expect(slid!.user).toEqual(peeked.session.user);
    expect(slid!.expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(slideFake.updates).toEqual([{ sessionId: 'session-1', hours: '12' }]);
  });

  it('ambos caminos rechazan una cookie vacía o sin fila', async () => {
    const missing = createFakeDb(null);
    expect(await peekSession(missing.db, '')).toEqual({ reason: 'expired' });
    expect(await authenticateAndSlideSession(missing.pool, '')).toBeNull();
    expect(await peekSession(missing.db, 'raw-token')).toEqual({ reason: 'expired' });
    expect(await authenticateAndSlideSession(missing.pool, 'raw-token')).toBeNull();
    expect(missing.updates).toHaveLength(0);
  });
});

async function buildGuardApp(row: SessionRow): Promise<{ app: FastifyInstance; fake: FakeDb }> {
  const fake = createFakeDb(row);
  const app = Fastify({ logger: false });

  app.setErrorHandler((err, _request, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send(err.toEnvelope());
    }
    return reply.status(500).send({ code: 'INTERNAL_ERROR', message: 'Error interno.' });
  });

  await app.register(cookie);
  await app.register(authPlugin, {
    pool: fake.pool,
    cookieSecure: false,
  });

  app.get('/session', { config: { auth: 'session' } }, async () => ({ ok: true }));
  app.get('/peek', { config: { auth: 'session_peek' } }, async () => ({ ok: true }));
  app.get(
    '/session-role',
    { config: { auth: 'session', roles: ['supervisor'] } },
    async () => ({ ok: true }),
  );
  app.get(
    '/peek-role',
    { config: { auth: 'session_peek', roles: ['supervisor'] } },
    async () => ({ ok: true }),
  );
  app.get(
    '/session-allow-change',
    { config: { auth: 'session', allowMustChangePassword: true } },
    async () => ({ ok: true }),
  );
  app.get(
    '/peek-allow-change',
    { config: { auth: 'session_peek', allowMustChangePassword: true } },
    async () => ({ ok: true }),
  );

  await app.ready();
  return { app, fake };
}

const AUTH_COOKIES = { [SESSION_COOKIE_NAME]: 'raw-token' };

describe('guarda única del plugin para session y session_peek', () => {
  it('aplica el mismo 403 FORBIDDEN por rol en ambas ramas', async () => {
    const { app } = await buildGuardApp(liveSessionRow({ role: 'vendedor' }));
    try {
      for (const url of ['/session-role', '/peek-role']) {
        const response = await app.inject({ method: 'GET', url, cookies: AUTH_COOKIES });
        expect(response.statusCode).toBe(403);
        expect(response.json().code).toBe('FORBIDDEN');
      }
    } finally {
      await app.close();
    }
  });

  it('aplica el mismo 403 PASSWORD_CHANGE_REQUIRED y respeta allowMustChangePassword', async () => {
    const { app } = await buildGuardApp(liveSessionRow({ must_change_password: true }));
    try {
      for (const url of ['/session', '/peek']) {
        const response = await app.inject({ method: 'GET', url, cookies: AUTH_COOKIES });
        expect(response.statusCode).toBe(403);
        expect(response.json().code).toBe('PASSWORD_CHANGE_REQUIRED');
      }

      for (const url of ['/session-allow-change', '/peek-allow-change']) {
        const response = await app.inject({ method: 'GET', url, cookies: AUTH_COOKIES });
        expect(response.statusCode).toBe(200);
      }
    } finally {
      await app.close();
    }
  });

  it('solo la rama de sesión desliza y reescribe la cookie', async () => {
    const { app, fake } = await buildGuardApp(liveSessionRow());
    try {
      const session = await app.inject({
        method: 'GET',
        url: '/session-role',
        cookies: AUTH_COOKIES,
      });
      expect(session.statusCode).toBe(200);
      expect(String(session.headers['set-cookie'])).toContain(`${SESSION_COOKIE_NAME}=raw-token`);
      expect(fake.updates).toHaveLength(1);

      const peek = await app.inject({
        method: 'GET',
        url: '/peek-role',
        cookies: AUTH_COOKIES,
      });
      expect(peek.statusCode).toBe(200);
      expect(peek.headers['set-cookie']).toBeUndefined();
      expect(fake.updates).toHaveLength(1);
    } finally {
      await app.close();
    }
  });

  it('rechaza con 401 y limpia la cookie cuando la sesión no evalúa en cualquiera de las dos ramas', async () => {
    const { app } = await buildGuardApp(
      liveSessionRow({ max_expires_at: new Date(Date.now() - 60_000) }),
    );
    try {
      for (const url of ['/session', '/peek']) {
        const response = await app.inject({ method: 'GET', url, cookies: AUTH_COOKIES });
        expect(response.statusCode).toBe(401);
        expect(response.json().code).toBe('UNAUTHORIZED');
        expect(String(response.headers['set-cookie'])).toMatch(new RegExp(`${SESSION_COOKIE_NAME}=;`));
      }
    } finally {
      await app.close();
    }
  });
});
