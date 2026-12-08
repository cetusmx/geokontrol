import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { buildApp } from '../src/app.js';
import { createPool, verifyMigrationsApplied } from '../src/db.js';
import { createSession, SESSION_COOKIE_NAME } from '../src/auth/session.js';
import { seedInitialAdmin } from '../src/admin/seed.js';
import { getTodayInTimezone } from '@geokontrol/core';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const MIGRATIONS_DIR = path.join(REPO_ROOT, 'infra', 'migrations');
const TEST_DB_URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;

function extractMigrationSection(sql: string, section: 'up' | 'down'): string {
  const upMarker = '-- migrate:up';
  const downMarker = '-- migrate:down';
  const upIdx = sql.indexOf(upMarker);
  const downIdx = sql.indexOf(downMarker);
  if (upIdx === -1 || downIdx === -1) {
    throw new Error('Invalid dbmate migration file');
  }
  return section === 'up'
    ? sql.slice(upIdx + upMarker.length, downIdx)
    : sql.slice(downIdx + downMarker.length);
}

function parseSetCookieValue(setCookieHeader: string | string[] | undefined): string {
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  for (const entry of list) {
    if (entry.startsWith(`${SESSION_COOKIE_NAME}=`)) {
      return entry.split(';')[0]!.slice(`${SESSION_COOKIE_NAME}=`.length);
    }
  }
  throw new Error('gk_session cookie not found in Set-Cookie');
}

const MIGRATION_FILES = [
  { version: '202612070001', file: '202612070001_auth_company_settings.sql' },
  { version: '202612080001', file: '202612080001_customers_delivery_points.sql' },
  { version: '202612080002', file: '202612080002_osrm_validations_incidents.sql' },
  { version: '202612080003', file: '202612080003_orders_and_audit.sql' },
] as const;

describe.skipIf(!TEST_DB_URL)('PostgreSQL 18 integration & concurrency suite', () => {
  let pool: Pool;
  let app: FastifyInstance;
  let osrmMockHandler: (url: string) => Promise<Response> = async () =>
    new Response(
      JSON.stringify({
        code: 'Ok',
        routes: [{ duration: 1800, distance: 15200 }],
        waypoints: [{ distance: 8 }, { distance: 35 }],
      }),
      { status: 200 },
    );

  beforeAll(async () => {
    pool = createPool(TEST_DB_URL!);
    const loaded = await Promise.all(
      MIGRATION_FILES.map(async (m) => ({
        version: m.version,
        sql: await fs.readFile(path.join(MIGRATIONS_DIR, m.file), 'utf8'),
      })),
    );

    // Verify dbmate-style reversible cycle: down (reverse) -> up -> down (reverse) -> up
    await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (version VARCHAR(128) PRIMARY KEY)');
    for (const m of [...loaded].reverse()) {
      await pool.query(extractMigrationSection(m.sql, 'down'));
      await pool.query('DELETE FROM schema_migrations WHERE version = $1', [m.version]);
    }

    for (const m of loaded) {
      await pool.query(extractMigrationSection(m.sql, 'up'));
      await pool.query('INSERT INTO schema_migrations (version) VALUES ($1)', [m.version]);
    }

    for (const m of [...loaded].reverse()) {
      await pool.query(extractMigrationSection(m.sql, 'down'));
      await pool.query('DELETE FROM schema_migrations WHERE version = $1', [m.version]);
    }

    for (const m of loaded) {
      await pool.query(extractMigrationSection(m.sql, 'up'));
      await pool.query('INSERT INTO schema_migrations (version) VALUES ($1)', [m.version]);
    }

    await verifyMigrationsApplied(pool, MIGRATIONS_DIR);

    app = await buildApp({
      pool,
      cookieSecure: false,
      appTimezone: 'America/Mexico_City',
      osrm: {
        baseUrl: 'http://osrm:5000',
        originSnapRadiusM: 500,
        destSnapRadiusM: 2000,
        timeoutMs: 3000,
        fetch: (input) => osrmMockHandler(String(input)),
      },
    });
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('verifies INV-15: zero empresa_id columns in database schema', async () => {
    const res = await pool.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name
       FROM information_schema.columns
       WHERE table_schema = 'public' AND column_name = 'empresa_id'`,
    );
    expect(res.rows).toHaveLength(0);
  });

  it('seeds initial admin idempotently without exposing password', async () => {
    const first = await seedInitialAdmin({
      pool,
      username: 'R.Salazar',
      fullName: 'Roberto Salazar',
      password: 'AdminPassword123!',
    });
    expect(first.action).toBe('created');
    expect(first.username).toBe('r.salazar');

    const second = await seedInitialAdmin({
      pool,
      username: 'r.salazar',
      fullName: 'Roberto Salazar',
      password: 'AdminPassword123!',
    });
    expect(second.action).toBe('already_exists');
    expect(second.userId).toBe(first.userId);
  });

  it('handles login (mixed case), sliding expiration, company setup, user creation, password gate, and logout', async () => {
    // Login with mixed-case username
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'R.SALAZAR', password: 'AdminPassword123!' },
    });
    expect(loginRes.statusCode).toBe(200);
    const adminCookie = parseSetCookieValue(loginRes.headers['set-cookie']);
    expect(loginRes.headers['set-cookie']?.toString()).toContain('HttpOnly');
    expect(loginRes.headers['set-cookie']?.toString()).toContain('SameSite=Lax');

    // Initial GET /admin/company returns empty 200
    const getCompEmpty = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/company',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(getCompEmpty.statusCode).toBe(200);
    expect(getCompEmpty.json().distCenterLat).toBeNull();

    // Out-of-range coordinates rejected with 400
    const badComp = await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/company',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        legalName: 'Materiales SA',
        tradeName: 'Matriz',
        addressText: 'Blvd 1',
        distCenterLat: 95,
        distCenterLng: -101.6,
      },
    });
    expect(badComp.statusCode).toBe(400);

    // Valid company save
    const putComp = await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/company',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        legalName: 'Materiales SA',
        tradeName: 'Matriz',
        addressText: 'Blvd 1',
        distCenterLat: 21.10421,
        distCenterLng: -101.62184,
      },
    });
    expect(putComp.statusCode).toBe(200);
    expect(putComp.json().distCenterLat).toBeCloseTo(21.10421, 5);

    // Create seller with policy check
    const shortPassRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/users',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        username: 'c.mendoza',
        fullName: 'Carla Mendoza',
        role: 'vendedor',
        temporaryPassword: 'short',
      },
    });
    expect(shortPassRes.statusCode).toBe(400);
    expect(shortPassRes.json().code).toBe('PASSWORD_POLICY_VIOLATION');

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
    const sellerId = createSeller.json().user.id as string;

    // Duplicate username -> 409 USERNAME_TAKEN
    const dupSeller = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/users',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        username: 'C.MENDOZA',
        fullName: 'Otra Persona',
        role: 'vendedor',
        temporaryPassword: 'TempSeller123!',
      },
    });
    expect(dupSeller.statusCode).toBe(409);
    expect(dupSeller.json().code).toBe('USERNAME_TAKEN');

    // Seller logs in with must_change_password=true
    const sellerLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'c.mendoza', password: 'TempSeller123!' },
    });
    expect(sellerLogin.statusCode).toBe(200);
    expect(sellerLogin.json().redirectTo).toBe('/cambiar-clave');
    const sellerCookie = parseSetCookieValue(sellerLogin.headers['set-cookie']);

    // Blocked outside /auth/{me,change-password,logout} with 403 PASSWORD_CHANGE_REQUIRED
    const blockedRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/users',
      cookies: { [SESSION_COOKIE_NAME]: sellerCookie },
    });
    expect(blockedRes.statusCode).toBe(403);
    expect(blockedRes.json().code).toBe('PASSWORD_CHANGE_REQUIRED');

    // Seller creates a second session to verify change-password revokes prior sessions
    const sellerLogin2 = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'c.mendoza', password: 'TempSeller123!' },
    });
    const sellerCookie2 = parseSetCookieValue(sellerLogin2.headers['set-cookie']);

    // Change password with wrong current password -> 401
    const badChange = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      cookies: { [SESSION_COOKIE_NAME]: sellerCookie2 },
      payload: { currentPassword: 'wrong', newPassword: 'SellerFinalPass123!' },
    });
    expect(badChange.statusCode).toBe(401);
    expect(badChange.json().code).toBe('INVALID_CURRENT_PASSWORD');

    // Valid change password revokes sellerCookie
    const okChange = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      cookies: { [SESSION_COOKIE_NAME]: sellerCookie2 },
      payload: { currentPassword: 'TempSeller123!', newPassword: 'SellerFinalPass123!' },
    });
    expect(okChange.statusCode).toBe(200);
    expect(okChange.json().redirectTo).toBe('/mostrador');

    const oldSessionCheck = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      cookies: { [SESSION_COOKIE_NAME]: sellerCookie },
    });
    expect(oldSessionCheck.statusCode).toBe(401);

    // Non-admin role isolation -> 403 FORBIDDEN on /admin/users
    const forbiddenAdmin = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/users',
      cookies: { [SESSION_COOKIE_NAME]: sellerCookie2 },
    });
    expect(forbiddenAdmin.statusCode).toBe(403);
    expect(forbiddenAdmin.json().code).toBe('FORBIDDEN');

    // Logout revokes sellerCookie2
    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      cookies: { [SESSION_COOKIE_NAME]: sellerCookie2 },
    });
    expect(logoutRes.statusCode).toBe(204);
    expect(String(logoutRes.headers['set-cookie'])).toContain(`${SESSION_COOKIE_NAME}=;`);

    const afterLogout = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      cookies: { [SESSION_COOKIE_NAME]: sellerCookie2 },
    });
    expect(afterLogout.statusCode).toBe(401);

    // Verify sliding expiration clamps strictly to max_expires_at (7d cap)
    const adminRowRes = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE lower(username) = 'r.salazar'`,
    );
    const adminUserId = adminRowRes.rows[0]!.id;
    const capRes = await pool.query<{ max_expires_at: Date }>(
      `UPDATE sessions
       SET max_expires_at = now() + interval '30 minutes',
           expires_at = now() + interval '10 minutes'
       WHERE user_id = $1 AND revoked_at IS NULL
       RETURNING max_expires_at`,
      [adminUserId],
    );
    const adminMeSlide = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(adminMeSlide.statusCode).toBe(200);
    const afterSlide = await pool.query<{ expires_at: Date; max_expires_at: Date }>(
      `SELECT expires_at, max_expires_at FROM sessions WHERE user_id = $1 AND revoked_at IS NULL LIMIT 1`,
      [adminUserId],
    );
    expect(new Date(afterSlide.rows[0]!.expires_at).getTime()).toBeLessThanOrEqual(
      new Date(capRes.rows[0]!.max_expires_at).getTime(),
    );

    // Verify seller deactivation revokes active sessions and blocks subsequent login
    const sellerLogin3 = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'c.mendoza', password: 'SellerFinalPass123!' },
    });
    const sellerCookie3 = parseSetCookieValue(sellerLogin3.headers['set-cookie']);

    await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/users/${sellerId}`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: { status: 'inactive' },
    });

    const afterDeactivate = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      cookies: { [SESSION_COOKIE_NAME]: sellerCookie3 },
    });
    expect(afterDeactivate.statusCode).toBe(401);

    const inactiveLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'c.mendoza', password: 'SellerFinalPass123!' },
    });
    expect(inactiveLogin.statusCode).toBe(401);
    expect(inactiveLogin.json().code).toBe('INVALID_CREDENTIALS');

    // Reactivate seller, log in, then change role -> revokes active session
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/users/${sellerId}`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: { status: 'active' },
    });
    const sellerLogin4 = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'c.mendoza', password: 'SellerFinalPass123!' },
    });
    const sellerCookie4 = parseSetCookieValue(sellerLogin4.headers['set-cookie']);
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/users/${sellerId}`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: { role: 'supervisor' },
    });
    const afterRoleChange = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      cookies: { [SESSION_COOKIE_NAME]: sellerCookie4 },
    });
    expect(afterRoleChange.statusCode).toBe(401);
  }, 15_000);

  it('blocks session creation if account is deactivated concurrently during scrypt', async () => {
    const adminLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'r.salazar', password: 'AdminPassword123!' },
    });
    const adminCookie = parseSetCookieValue(adminLogin.headers['set-cookie']);

    const createUser = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/users',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        username: 'race.user',
        fullName: 'Race User',
        role: 'vendedor',
        temporaryPassword: 'RacePassword123!',
      },
    });
    const userId = createUser.json().user.id as string;

    // Deactivate before createSession runs (simulating deactivation during scrypt)
    await pool.query(`UPDATE users SET status = 'inactive' WHERE id = $1`, [userId]);
    const sessionResult = await createSession(pool, userId);
    expect(sessionResult).toBeNull();
  });

  it('serializes concurrent last-active-admin deactivation/role-change with SELECT ... FOR UPDATE', async () => {
    const adminLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'r.salazar', password: 'AdminPassword123!' },
    });
    const adminCookie = parseSetCookieValue(adminLogin.headers['set-cookie']);

    // Create a second admin so we have 2 active admins
    const createSecondAdmin = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/users',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        username: 'admin.two',
        fullName: 'Segundo Admin',
        role: 'administrador',
        temporaryPassword: 'SecondAdmin123!',
      },
    });
    expect(createSecondAdmin.statusCode).toBe(201);
    const secondAdminId = createSecondAdmin.json().user.id as string;

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/users',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    const rSalazar = (listRes.json().items as Array<{ id: string; username: string }>).find(
      (u) => u.username === 'r.salazar',
    )!;

    // Race: try to deactivate BOTH admins concurrently! Exactly one must succeed and one must get 409 LAST_ACTIVE_ADMIN_PROTECTED.
    const [resA, resB] = await Promise.all([
      app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/users/${secondAdminId}`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { status: 'inactive' },
      }),
      app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/users/${rSalazar.id}`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { role: 'vendedor' },
      }),
    ]);

    const statuses = [resA.statusCode, resB.statusCode].sort();
    expect(statuses).toEqual([200, 409]);

    const failed = resA.statusCode === 409 ? resA : resB;
    expect(failed.json().code).toBe('LAST_ACTIVE_ADMIN_PROTECTED');

    const activeAdmins = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM users WHERE role = 'administrador' AND status = 'active'`,
    );
    expect(Number(activeAdmins.rows[0]!.count)).toBe(1);
  });

  it('persists OSRM validations/incidents, creates order with audit trail, and serializes concurrent POST /orders on PostgreSQL 18', async () => {
    await seedInitialAdmin({
      pool,
      username: 'r.salazar',
      fullName: 'Roberto Salazar',
      password: 'AdminPassword123!',
    });

    const adminLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'r.salazar', password: 'AdminPassword123!' },
    });
    const adminCookie = parseSetCookieValue(adminLogin.headers['set-cookie']);

    const setupCompany = await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/company',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        legalName: 'Materiales SA',
        tradeName: 'Matriz',
        addressText: 'Blvd 1',
        distCenterLat: 21.10421,
        distCenterLng: -101.62184,
      },
    });
    expect(setupCompany.statusCode).toBe(200);

    // Create dedicated vendedor for S2 integration test
    const createVendor = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/users',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        username: 'v.mostrador',
        fullName: 'Vendedor Mostrador',
        role: 'vendedor',
        temporaryPassword: 'VendorTemp123!',
      },
    });
    expect(createVendor.statusCode).toBe(201);

    const vLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'v.mostrador', password: 'VendorTemp123!' },
    });
    const vendorCookie = parseSetCookieValue(vLogin.headers['set-cookie']);

    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: { currentPassword: 'VendorTemp123!', newPassword: 'VendorFinal123!' },
    });

    // NoRoute -> 0 incidents
    osrmMockHandler = async () => new Response(JSON.stringify({ code: 'NoRoute' }), { status: 400 });
    const noRouteRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders/validate-pin',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: { lat: 21.15, lng: -101.7 },
    });
    expect(noRouteRes.statusCode).toBe(200);
    expect(noRouteRes.json().outcome).toBe('fuera_de_cobertura');

    // 500 -> 1 incident
    osrmMockHandler = async () => new Response('down', { status: 500 });
    const downRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders/validate-pin',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: { lat: 21.15, lng: -101.7 },
    });
    expect(downRes.statusCode).toBe(200);
    expect(downRes.json().outcome).toBe('ruteo_no_disponible');

    const incidentsCount = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM operational_incidents`,
    );
    expect(Number(incidentsCount.rows[0]!.count)).toBe(1);

    // Ok -> validationId for concurrent order race
    osrmMockHandler = async () =>
      new Response(
        JSON.stringify({
          code: 'Ok',
          routes: [{ duration: 2280, distance: 24600 }],
          waypoints: [{ distance: 10 }, { distance: 42 }],
        }),
        { status: 200 },
      );

    const okVal = await app.inject({
      method: 'POST',
      url: '/api/v1/orders/validate-pin',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: { lat: 21.1167, lng: -101.6833 },
    });
    expect(okVal.statusCode).toBe(200);
    const validationId = okVal.json().validationId as string;

    const payload = {
      erpFolio: 'REM-PG18-01',
      probableDeliveryDate: getTodayInTimezone('America/Mexico_City'),
      customerName: 'Ferretera León Centro',
      deliveryAddressText: 'Calle Madero 210',
      contactPhone: '477 555 0101',
      deliveryWindowText: '09:00 a 13:00',
      notes: 'Obra esquina',
      lat: 21.1167,
      lng: -101.6833,
      validationId,
    };

    const [c1, c2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
        payload,
      }),
      app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
        payload,
      }),
    ]);

    expect([c1.statusCode, c2.statusCode].sort()).toEqual([201, 409]);
    const conflict = c1.statusCode === 409 ? c1 : c2;
    expect(conflict.json().code).toBe('VALIDATION_ALREADY_USED');

    const dbOrders = await pool.query<{ status: string; initial_eta_seconds: number }>(
      `SELECT status, initial_eta_seconds FROM orders WHERE osrm_validation_id = $1`,
      [validationId],
    );
    expect(dbOrders.rows).toEqual([{ status: 'capturado', initial_eta_seconds: 2280 }]);

    const dbAudit = await pool.query<{ event_type: string }>(
      `SELECT event_type FROM order_audit_events`,
    );
    expect(dbAudit.rows).toEqual([{ event_type: 'created' }]);
  });
});
