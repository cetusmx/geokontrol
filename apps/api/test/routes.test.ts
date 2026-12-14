import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import type { Role, UserStatus } from '@geokontrol/core';
import { buildApp } from '../src/app.js';
import { SESSION_COOKIE_NAME } from '../src/auth/session.js';
import { seedInitialAdmin } from '../src/admin/seed.js';

interface UserRecord {
  id: string;
  username: string;
  full_name: string;
  password_hash: string;
  role: Role;
  status: UserStatus;
  must_change_password: boolean;
  created_at: Date;
  updated_at: Date;
}

interface SessionRecord {
  id: string;
  user_id: string;
  token_hash: Buffer;
  created_at: Date;
  last_activity_at: Date;
  expires_at: Date;
  max_expires_at: Date;
  revoked_at: Date | null;
  revoke_reason: string | null;
}

interface CompanyRecord {
  id: 1;
  legal_name: string;
  trade_name: string;
  rfc: string | null;
  phone: string | null;
  address_text: string;
  dist_center_lat: string | null;
  dist_center_lng: string | null;
  dist_center_updated_at: Date | null;
  updated_at: Date;
}

/**
 * In-memory stateful Pool double supporting transactions and mutex serialization
 * for `FOR UPDATE` so Fastify route handlers, cookies, and concurrency paths can
 * be exercised via `app.inject()` even without a running Postgres daemon.
 */
function createInMemoryPool() {
  const users = new Map<string, UserRecord>();
  const sessions = new Map<string, SessionRecord>();
  const geofences: Array<{
    id: string;
    lat: string;
    lng: string;
    radius_m: number;
    created_by: string;
  }> = [];
  let company: CompanyRecord | null = null;
  let txLock: Promise<void> = Promise.resolve();

  const runQuery = async (sql: string, params: unknown[] = []) => {
    const normalized = sql.replace(/\s+/g, ' ').trim();

    if (normalized === 'SELECT 1') {
      return { rows: [{ '?column?': 1 }], rowCount: 1 };
    }

    if (normalized.startsWith('SELECT id, role FROM users WHERE lower(username) = lower($1)')) {
      const target = String(params[0]).toLowerCase();
      const match = [...users.values()].find((u) => u.username.toLowerCase() === target);
      return { rows: match ? [{ id: match.id, role: match.role }] : [], rowCount: match ? 1 : 0 };
    }

    if (normalized.startsWith('INSERT INTO users (')) {
      const isSeed = normalized.includes('NULL, NULL');
      const username = String(params[0]);
      const duplicate = [...users.values()].find(
        (u) => u.username.toLowerCase() === username.toLowerCase(),
      );
      if (duplicate) {
        if (normalized.includes('ON CONFLICT')) {
          return { rows: [], rowCount: 0 };
        }
        const err = new Error('duplicate key value violates unique constraint') as Error & {
          code: string;
        };
        err.code = '23505';
        throw err;
      }

      const now = new Date();
      const record: UserRecord = {
        id: crypto.randomUUID(),
        username,
        full_name: String(params[1]),
        password_hash: String(params[2]),
        role: isSeed ? 'administrador' : (params[3] as Role),
        status: 'active',
        must_change_password: isSeed ? Boolean(params[3]) : true,
        created_at: now,
        updated_at: now,
      };
      users.set(record.id, record);
      return { rows: [record], rowCount: 1 };
    }

    if (normalized.startsWith('SELECT id, username, full_name, password_hash, role, status, must_change_password FROM users WHERE lower(username) = lower($1)')) {
      const target = String(params[0]).toLowerCase();
      const match = [...users.values()].find((u) => u.username.toLowerCase() === target);
      return { rows: match ? [match] : [], rowCount: match ? 1 : 0 };
    }

    if (normalized.startsWith('INSERT INTO sessions (')) {
      const userId = String(params[0]);
      const tokenHash = params[1] as Buffer;
      const slidingHours = Number(params[2]);
      const maxDays = Number(params[3]);
      const user = users.get(userId);
      if (!user || user.status !== 'active') {
        return { rows: [], rowCount: 0 };
      }
      const now = new Date();
      const expiresAt = new Date(now.getTime() + slidingHours * 3600_000);
      const maxExpiresAt = new Date(now.getTime() + maxDays * 86400_000);
      const sess: SessionRecord = {
        id: crypto.randomUUID(),
        user_id: userId,
        token_hash: tokenHash,
        created_at: now,
        last_activity_at: now,
        expires_at: expiresAt,
        max_expires_at: maxExpiresAt,
        revoked_at: null,
        revoke_reason: null,
      };
      sessions.set(sess.id, sess);
      return { rows: [{ expires_at: expiresAt, max_expires_at: maxExpiresAt }], rowCount: 1 };
    }

    if (normalized.startsWith('SELECT s.id AS session_id')) {
      const tokenHash = params[0] as Buffer;
      const sess = [...sessions.values()].find((s) => s.token_hash.equals(tokenHash));
      if (!sess) return { rows: [], rowCount: 0 };
      const user = users.get(sess.user_id);
      if (!user) return { rows: [], rowCount: 0 };
      return {
        rows: [
          {
            session_id: sess.id,
            revoked_at: sess.revoked_at,
            expires_at: sess.expires_at,
            max_expires_at: sess.max_expires_at,
            user_id: user.id,
            username: user.username,
            full_name: user.full_name,
            role: user.role,
            must_change_password: user.must_change_password,
            user_status: user.status,
          },
        ],
        rowCount: 1,
      };
    }

    if (normalized.startsWith('UPDATE sessions SET last_activity_at = now(),')) {
      const sess = sessions.get(String(params[0]));
      if (!sess) return { rows: [], rowCount: 0 };
      const slidingHours = Number(params[1]);
      const now = new Date();
      sess.last_activity_at = now;
      const slid = new Date(now.getTime() + slidingHours * 3600_000);
      sess.expires_at = slid < sess.max_expires_at ? slid : sess.max_expires_at;
      return { rows: [{ expires_at: sess.expires_at }], rowCount: 1 };
    }

    if (normalized.startsWith('UPDATE sessions SET revoked_at = now(), revoke_reason = $2 WHERE id = $1')) {
      const sess = sessions.get(String(params[0]));
      if (sess && sess.revoked_at === null) {
        sess.revoked_at = new Date();
        sess.revoke_reason = String(params[1]);
      }
      return { rows: [], rowCount: 1 };
    }

    if (normalized.startsWith('UPDATE sessions SET revoked_at = now(), revoke_reason = $2 WHERE user_id = $1')) {
      const userId = String(params[0]);
      const reason = String(params[1]);
      const exceptId = params[2] ? String(params[2]) : undefined;
      for (const s of sessions.values()) {
        if (s.user_id === userId && s.revoked_at === null && s.id !== exceptId) {
          s.revoked_at = new Date();
          s.revoke_reason = reason;
        }
      }
      return { rows: [], rowCount: 1 };
    }

    if (normalized.startsWith('SELECT id, password_hash, status, role FROM users WHERE id = $1')) {
      const user = users.get(String(params[0]));
      return { rows: user ? [user] : [], rowCount: user ? 1 : 0 };
    }

    if (normalized.startsWith('UPDATE users SET password_hash = $2, must_change_password = false')) {
      const user = users.get(String(params[0]));
      if (!user) return { rows: [], rowCount: 0 };
      user.password_hash = String(params[1]);
      user.must_change_password = false;
      user.updated_at = new Date();
      return { rows: [user], rowCount: 1 };
    }

    if (normalized.startsWith('UPDATE users SET password_hash = $2, must_change_password = true')) {
      const user = users.get(String(params[0]));
      if (!user) return { rows: [], rowCount: 0 };
      user.password_hash = String(params[1]);
      user.must_change_password = true;
      user.updated_at = new Date();
      return { rows: [user], rowCount: 1 };
    }

    if (normalized.startsWith('SELECT id, username, full_name, role, status, must_change_password, created_at, updated_at FROM users WHERE id = $1 FOR UPDATE')) {
      const user = users.get(String(params[0]));
      return { rows: user ? [user] : [], rowCount: user ? 1 : 0 };
    }

    if (normalized.startsWith("SELECT id FROM users WHERE role = 'administrador' AND status = 'active'")) {
      const admins = [...users.values()]
        .filter((u) => u.role === 'administrador' && u.status === 'active')
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((u) => ({ id: u.id }));
      return { rows: admins, rowCount: admins.length };
    }

    if (normalized.startsWith('UPDATE users SET full_name = $2, role = $3, status = $4')) {
      const user = users.get(String(params[0]));
      if (!user) return { rows: [], rowCount: 0 };
      user.full_name = String(params[1]);
      user.role = params[2] as Role;
      user.status = params[3] as UserStatus;
      user.updated_at = new Date();
      return { rows: [user], rowCount: 1 };
    }

    if (normalized.startsWith('SELECT id, username, full_name, role, status, must_change_password, created_at, updated_at FROM users ORDER BY id DESC')) {
      const limit = Number(params[0]);
      const list = [...users.values()].sort((a, b) => b.id.localeCompare(a.id)).slice(0, limit);
      return { rows: list, rowCount: list.length };
    }

    if (normalized.startsWith('SELECT dist_center_lat, dist_center_lng FROM company_settings WHERE id = 1')) {
      return {
        rows: company
          ? [{ dist_center_lat: company.dist_center_lat, dist_center_lng: company.dist_center_lng }]
          : [],
        rowCount: company ? 1 : 0,
      };
    }

    if (normalized.startsWith('SELECT legal_name, trade_name, rfc, phone, address_text')) {
      return { rows: company ? [company] : [], rowCount: company ? 1 : 0 };
    }

    if (normalized.startsWith('INSERT INTO company_settings (')) {
      const now = new Date();
      company = {
        id: 1,
        legal_name: String(params[0]),
        trade_name: String(params[1]),
        rfc: (params[2] as string | null) ?? null,
        phone: (params[3] as string | null) ?? null,
        address_text: String(params[4]),
        dist_center_lat: String(params[5]),
        dist_center_lng: String(params[6]),
        dist_center_updated_at: now,
        updated_at: now,
      };
      return { rows: [company], rowCount: 1 };
    }

    // La siembra del corralón al guardar el centro (`REQ-02`): sin fila previa
    // se crea una sola geocerca; con fila, el `INSERT ... SELECT` no escribe.
    if (
      normalized.startsWith(
        `INSERT INTO geofences (kind, name, lat, lng, radius_m, created_by) SELECT 'corralon'`,
      )
    ) {
      if (geofences.length === 0) {
        geofences.push({
          id: String(geofences.length + 1),
          lat: String(params[0]),
          lng: String(params[1]),
          radius_m: 200,
          created_by: String(params[2]),
        });
      }
      return { rows: [], rowCount: 0 };
    }

    throw new Error(`Unhandled query in fake pool: ${normalized}`);
  };

  const pool = {
    users,
    sessions,
    geofences,
    query: (sql: string, params?: unknown[]) => runQuery(sql, params),
    connect: async () => {
      let releasePrev!: () => void;
      const prev = txLock;
      txLock = new Promise<void>((res) => {
        releasePrev = res;
      });
      await prev;
      return {
        query: async (sql: string, params?: unknown[]) => {
          if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
            return { rows: [], rowCount: 0 };
          }
          return runQuery(sql, params);
        },
        release: () => {
          releasePrev();
        },
      };
    },
    end: async () => undefined,
  };

  return pool as unknown as Pool & {
    users: Map<string, UserRecord>;
    sessions: Map<string, SessionRecord>;
    geofences: typeof geofences;
  };
}

function getCookie(setCookie: string | string[] | undefined): string {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const raw = list.find((item) => item.startsWith(`${SESSION_COOKIE_NAME}=`));
  if (!raw) throw new Error('Expected gk_session cookie');
  return raw.split(';')[0]!.slice(`${SESSION_COOKIE_NAME}=`.length);
}

describe('Fastify HTTP routes E01-S1 (in-process transactional double)', () => {
  it('covers seed-admin idempotency, login cookie attributes, password gate, role isolation, company setup, and last-admin race', async () => {
    const pool = createInMemoryPool();
    const app = await buildApp({ pool, cookieSecure: false });

    const s1 = await seedInitialAdmin({
      pool,
      username: 'R.Salazar',
      fullName: 'Roberto Salazar',
      password: 'AdminPassword123!',
    });
    expect(s1.action).toBe('created');
    const s2 = await seedInitialAdmin({
      pool,
      username: 'r.salazar',
      fullName: 'Roberto Salazar',
      password: 'AdminPassword123!',
    });
    expect(s2.action).toBe('already_exists');

    // Invalid login returns 401 INVALID_CREDENTIALS
    const badLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'r.salazar', password: 'WrongPassword1!' },
    });
    expect(badLogin.statusCode).toBe(401);
    expect(badLogin.json().code).toBe('INVALID_CREDENTIALS');

    // Valid mixed-case login sets HttpOnly SameSite=Lax cookie
    const adminLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'R.SaLaZaR', password: 'AdminPassword123!' },
    });
    expect(adminLogin.statusCode).toBe(200);
    expect(adminLogin.json().redirectTo).toBe('/admin/cuentas');
    const setCookieStr = String(adminLogin.headers['set-cookie']);
    expect(setCookieStr).toContain('HttpOnly');
    expect(setCookieStr).toContain('SameSite=Lax');
    const adminCookie = getCookie(adminLogin.headers['set-cookie']);

    // Empty company GET returns 200 with null coords
    const emptyCompany = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/company',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(emptyCompany.statusCode).toBe(200);
    expect(emptyCompany.json().distCenterLat).toBeNull();

    // Out-of-range coordinates rejected with 400
    const badCompany = await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/company',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        legalName: 'Materiales del Bajío SA',
        tradeName: 'Matriz Norte',
        addressText: 'Blvd Aeropuerto Km 3.2',
        distCenterLat: 95,
        distCenterLng: -101.62184,
      },
    });
    expect(badCompany.statusCode).toBe(400);

    // Valid company PUT persists single row id=1
    const putCompany = await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/company',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        legalName: 'Materiales del Bajío SA',
        tradeName: 'Matriz Norte',
        addressText: 'Blvd Aeropuerto Km 3.2',
        distCenterLat: 21.10421,
        distCenterLng: -101.62184,
      },
    });
    expect(putCompany.statusCode).toBe(200);
    expect(putCompany.json().distCenterLat).toBeCloseTo(21.10421, 5);
    // Guardar el centro siembra el corralón (`REQ-02`); el segundo guardado ya
    // no lo duplica.
    expect(pool.geofences).toHaveLength(1);
    expect(pool.geofences[0]).toMatchObject({ radius_m: 200, lat: '21.10421' });

    // Create seller & test must_change_password gate + session revocation
    const createSeller = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/users',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        username: 'c.mendoza',
        fullName: 'Carla Mendoza',
        role: 'vendedor',
        temporaryPassword: 'TempSeller123!',
      },
    });
    expect(createSeller.statusCode).toBe(201);

    const sellerLogin1 = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'c.mendoza', password: 'TempSeller123!' },
    });
    expect(sellerLogin1.json().redirectTo).toBe('/cambiar-clave');
    const sellerCookie1 = getCookie(sellerLogin1.headers['set-cookie']);

    const sellerLogin2 = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'c.mendoza', password: 'TempSeller123!' },
    });
    const sellerCookie2 = getCookie(sellerLogin2.headers['set-cookie']);

    // Seller blocked from /admin/users with 403 PASSWORD_CHANGE_REQUIRED before changing password
    const blockedGate = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/users',
      cookies: { [SESSION_COOKIE_NAME]: sellerCookie2 },
    });
    expect(blockedGate.statusCode).toBe(403);
    expect(blockedGate.json().code).toBe('PASSWORD_CHANGE_REQUIRED');

    // Change password revokes sellerCookie1 and allows sellerCookie2
    const changed = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      cookies: { [SESSION_COOKIE_NAME]: sellerCookie2 },
      payload: { currentPassword: 'TempSeller123!', newPassword: 'SellerFinalPass123!' },
    });
    expect(changed.statusCode).toBe(200);
    expect(changed.json().redirectTo).toBe('/mostrador');

    const oldCookieCheck = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      cookies: { [SESSION_COOKIE_NAME]: sellerCookie1 },
    });
    expect(oldCookieCheck.statusCode).toBe(401);

    // After password change, seller accessing admin route gets 403 FORBIDDEN
    const roleCheck = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/users',
      cookies: { [SESSION_COOKIE_NAME]: sellerCookie2 },
    });
    expect(roleCheck.statusCode).toBe(403);
    expect(roleCheck.json().code).toBe('FORBIDDEN');

    // Concurrent last-admin protection
    const admin2 = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/users',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        username: 'admin.two',
        fullName: 'Admin Two',
        role: 'administrador',
        temporaryPassword: 'SecondAdmin123!',
      },
    });
    const admin2Id = admin2.json().user.id as string;

    const [r1, r2] = await Promise.all([
      app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/users/${s1.userId}`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { status: 'inactive' },
      }),
      app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/users/${admin2Id}`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { role: 'vendedor' },
      }),
    ]);

    expect([r1.statusCode, r2.statusCode].sort()).toEqual([200, 409]);
    const conflict = r1.statusCode === 409 ? r1 : r2;
    expect(conflict.json().code).toBe('LAST_ACTIVE_ADMIN_PROTECTED');

    // Determine which admin remains active after the race
    let activeAdminCookie = adminCookie;
    if (r1.statusCode === 200) {
      // r.salazar was deactivated, so adminCookie must now be revoked (401)
      const revokedSelf = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(revokedSelf.statusCode).toBe(401);

      const admin2Login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { username: 'admin.two', password: 'SecondAdmin123!' },
      });
      activeAdminCookie = getCookie(admin2Login.headers['set-cookie']);
      // Clear mustChangePassword for admin.two
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/change-password',
        cookies: { [SESSION_COOKIE_NAME]: activeAdminCookie },
        payload: { currentPassword: 'SecondAdmin123!', newPassword: 'SecondAdminFinal123!' },
      });
    }

    // Reset password sets mustChangePassword=true and revokes active sessions
    const sellerId = createSeller.json().user.id as string;
    const resetRes = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/users/${sellerId}/reset-password`,
      cookies: { [SESSION_COOKIE_NAME]: activeAdminCookie },
      payload: { temporaryPassword: 'ResetTempPass123!' },
    });
    expect(resetRes.statusCode).toBe(200);
    expect(resetRes.json().user.mustChangePassword).toBe(true);

    const sellerAfterReset = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      cookies: { [SESSION_COOKIE_NAME]: sellerCookie2 },
    });
    expect(sellerAfterReset.statusCode).toBe(401);

    // Logout revokes current session and subsequent request gets 401
    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      cookies: { [SESSION_COOKIE_NAME]: activeAdminCookie },
    });
    expect(logoutRes.statusCode).toBe(204);
    const afterLogout = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      cookies: { [SESSION_COOKIE_NAME]: activeAdminCookie },
    });
    expect(afterLogout.statusCode).toBe(401);

    await app.close();
  }, 20_000);
});
