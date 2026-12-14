import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { buildApp } from '../src/app.js';
import { createPool, verifyMigrationsApplied } from '../src/db.js';
import { createSession, SESSION_COOKIE_NAME } from '../src/auth/session.js';
import { hashPassword } from '../src/auth/password.js';
import { seedInitialAdmin } from '../src/admin/seed.js';
import { getTodayInTimezone, dayRangeInTimezone } from '@geokontrol/core';
import {
  closeTrip,
  ensureTelemetryPartitions,
  evaluateGeofences,
  evaluateTripVerdict,
  normalizeAndStore,
  withTransactionOnClient,
} from '@geokontrol/telemetry';
import {
  runCorralonCheck,
  runMuteStartCheck,
  runPendingCloseCheck,
  runPendingStartCheck,
  runUnclosedTripCheck,
  runVerdictFreezeCheck,
} from '../../worker/src/daily.js';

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
  { version: '202612080004', file: '202612080004_delivery_references.sql' },
  { version: '202612080005', file: '202612080005_order_board_notices.sql' },
  { version: '202612090001', file: '202612090001_dispatch_catalogs.sql' },
  { version: '202612090002', file: '202612090002_dispatch_shipments.sql' },
  { version: '202612090003', file: '202612090003_dispatch_trips.sql' },
  { version: '202612110001', file: '202612110001_telemetry_devices.sql' },
  { version: '202612110002', file: '202612110002_telemetry_points.sql' },
  { version: '202612110003', file: '202612110003_telemetry_live.sql' },
  { version: '202612110004', file: '202612110004_telemetry_geofences_alerts.sql' },
  { version: '202612110005', file: '202612110005_geofences_active_corralon.sql' },
  { version: '202612110006', file: '202612110006_telemetry_settings.sql' },
  { version: '202612110007', file: '202612110007_trip_live_next_stop_fk.sql' },
  { version: '202612110008', file: '202612110008_soft_refs_deploy_safety.sql' },
  { version: '202612110009', file: '202612110009_alerts_unit_time.sql' },
  { version: '202612110010', file: '202612110010_trip_verdicts.sql' },
  { version: '202612140001', file: '202612140001_telemetry_settings_audit.sql' },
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
      // La costura E05 → E02 solo existe con este token (E02-REQ-24, INV-3).
      internalApiToken: 'itest-internal-token',
      osrm: {
        baseUrl: 'http://osrm:5000',
        originSnapRadiusM: 500,
        destSnapRadiusM: 2000,
        timeoutMs: 3000,
        fetch: (input) => osrmMockHandler(String(input)),
      },
    });
    // Aplicar migraciones arriba y abajo dos veces tarda más que el timeout por
    // defecto cuando la suite corre en paralelo con las demás.
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  }, 30_000);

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
          routes: [
            {
              duration: 2280,
              distance: 24600,
              geometry: {
                type: 'LineString',
                coordinates: [
                  [-101.62184, 21.10421],
                  [-101.65, 21.11],
                  [-101.6833, 21.1167],
                ],
              },
            },
          ],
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
    expect(okVal.json().routeGeometry).toEqual([
      { lat: 21.10421, lng: -101.62184 },
      { lat: 21.11, lng: -101.65 },
      { lat: 21.1167, lng: -101.6833 },
    ]);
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

  it('verifies pg_trgm customer search, APP_TIMEZONE crossover, delivery_points update vs INV-12 snapshot preservation, 422 rejections, and joint delivery on PostgreSQL 18', async () => {
    const adminLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'r.salazar', password: 'AdminPassword123!' },
    });
    const adminCookie = parseSetCookieValue(adminLogin.headers['set-cookie']);

    const vLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'v.mostrador', password: 'VendorFinal123!' },
    });
    const vendorCookie = parseSetCookieValue(vLogin.headers['set-cookie']);

    // Role check, <2 chars 400, diacritics-only []
    const forbiddenSearch = await app.inject({
      method: 'GET',
      url: '/api/v1/customers/search?q=Leon',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(forbiddenSearch.statusCode).toBe(403);

    const shortSearch = await app.inject({
      method: 'GET',
      url: '/api/v1/customers/search?q=%20%20a%20',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
    });
    expect(shortSearch.statusCode).toBe(400);
    expect(shortSearch.json().code).toBe('VALIDATION_ERROR');

    const diacriticSearch = await app.inject({
      method: 'GET',
      url: `/api/v1/customers/search?q=${encodeURIComponent('\u0301\u0301')}`,
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
    });
    expect(diacriticSearch.statusCode).toBe(200);
    expect(diacriticSearch.json()).toEqual({ items: [] });

    // pg_trgm accent-insensitive search finds 'Ferretera León Centro' created in previous test
    const searchRes = await app.inject({
      method: 'GET',
      url: '/api/v1/customers/search?q=Leon',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
    });
    expect(searchRes.statusCode).toBe(200);
    expect(searchRes.json().items).toHaveLength(1);
    const leonItem = searchRes.json().items[0];
    expect(leonItem.name).toBe('Ferretera León Centro');
    expect(leonItem.deliveryPoints).toHaveLength(1);
    expect(leonItem.activeTodayOrders).toHaveLength(1);
    const firstOrderId = leonItem.activeTodayOrders[0].id as string;
    const point1Id = leonItem.deliveryPoints[0].id as string;

    // Create a second customer + order for cross-customer mismatch tests
    osrmMockHandler = async () =>
      new Response(
        JSON.stringify({
          code: 'Ok',
          routes: [{ duration: 2700, distance: 28000 }],
          waypoints: [{ distance: 10 }, { distance: 25 }],
        }),
        { status: 200 },
      );

    const validate = async (lat: number, lng: number) => {
      const r = await app.inject({
        method: 'POST',
        url: '/api/v1/orders/validate-pin',
        cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
        payload: { lat, lng },
      });
      expect(r.statusCode).toBe(200);
      return r.json().validationId as string;
    };

    const todayMx = getTodayInTimezone('America/Mexico_City');
    const valOther = await validate(21.14, -101.66);
    const otherOrderRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: {
        erpFolio: 'REM-PG18-OTHER',
        probableDeliveryDate: todayMx,
        customerName: 'Cliente Secundario 100% Real',
        deliveryAddressText: 'Blvd Secundario 50',
        contactPhone: '477 888 9999',
        deliveryWindowText: '10:00 a 14:00',
        lat: 21.14,
        lng: -101.66,
        validationId: valOther,
      },
    });
    expect(otherOrderRes.statusCode).toBe(201);
    const otherOrder = otherOrderRes.json().order;

    // Escaped LIKE '%' search
    const pctSearch = await app.inject({
      method: 'GET',
      url: `/api/v1/customers/search?q=${encodeURIComponent('100%')}`,
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
    });
    expect(pctSearch.statusCode).toBe(200);
    expect(pctSearch.json().items).toHaveLength(1);
    expect(pctSearch.json().items[0].name).toBe('Cliente Secundario 100% Real');

    // Add 2nd delivery point for Ferretera León Centro (no deliveryPointId)
    const valP2 = await validate(21.13, -101.69);
    const p2OrderRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: {
        erpFolio: 'REM-PG18-P2',
        probableDeliveryDate: todayMx,
        customerId: leonItem.id,
        customerName: leonItem.name,
        deliveryAddressText: 'Sucursal Norte 900',
        contactPhone: '477 555 0101',
        deliveryWindowText: '11:00 a 15:00',
        lat: 21.13,
        lng: -101.69,
        validationId: valP2,
      },
    });
    expect(p2OrderRes.statusCode).toBe(201);
    const p2Order = p2OrderRes.json().order;
    expect(p2Order.deliveryPointId).not.toBe(point1Id);

    // 422 rejections in PostgreSQL 18
    const valRej = await validate(21.119, -101.686);

    const badCustomerRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: {
        erpFolio: 'REM-PG18-REJ1',
        probableDeliveryDate: todayMx,
        customerId: '01950000-0000-7000-8000-000000009999',
        customerName: 'No Existe',
        deliveryAddressText: 'Dir',
        contactPhone: '477 555 0101',
        deliveryWindowText: '11:00',
        lat: 21.119,
        lng: -101.686,
        validationId: valRej,
      },
    });
    expect(badCustomerRes.statusCode).toBe(422);
    expect(badCustomerRes.json().code).toBe('VALIDATION_ERROR');

    const foreignPointRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: {
        erpFolio: 'REM-PG18-REJ2',
        probableDeliveryDate: todayMx,
        customerId: leonItem.id,
        customerName: leonItem.name,
        deliveryPointId: otherOrder.deliveryPointId,
        deliveryAddressText: 'Dir',
        contactPhone: '477 555 0101',
        deliveryWindowText: '11:00',
        lat: 21.119,
        lng: -101.686,
        validationId: valRej,
      },
    });
    expect(foreignPointRes.statusCode).toBe(422);
    expect(foreignPointRes.json().code).toBe('DELIVERY_POINT_CUSTOMER_MISMATCH');

    const diffPointJointRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: {
        erpFolio: 'REM-PG18-REJ3',
        probableDeliveryDate: todayMx,
        customerId: leonItem.id,
        customerName: leonItem.name,
        deliveryPointId: p2Order.deliveryPointId,
        deliveryAddressText: 'Sucursal Norte 900',
        contactPhone: '477 555 0101',
        deliveryWindowText: '11:00',
        lat: 21.119,
        lng: -101.686,
        validationId: valRej,
        jointDeliveryWithOrderId: firstOrderId,
      },
    });
    expect(diffPointJointRes.statusCode).toBe(422);
    expect(diffPointJointRes.json().code).toBe('JOINT_DELIVERY_DIFFERENT_POINT');

    const foreignJointRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: {
        erpFolio: 'REM-PG18-REJ4',
        probableDeliveryDate: todayMx,
        customerId: leonItem.id,
        customerName: leonItem.name,
        deliveryPointId: point1Id,
        deliveryAddressText: 'Calle Madero 210',
        contactPhone: '477 555 0101',
        deliveryWindowText: '11:00',
        lat: 21.119,
        lng: -101.686,
        validationId: valRej,
        jointDeliveryWithOrderId: otherOrder.id,
      },
    });
    expect(foreignJointRes.statusCode).toBe(422);
    expect(foreignJointRes.json().code).toBe('JOINT_DELIVERY_INELIGIBLE');

    // Mark p2Order cancelado -> ineligible
    await pool.query(`UPDATE orders SET status = 'cancelado' WHERE id = $1`, [p2Order.id]);
    const cancelledJointRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: {
        erpFolio: 'REM-PG18-REJ5',
        probableDeliveryDate: todayMx,
        customerId: leonItem.id,
        customerName: leonItem.name,
        deliveryPointId: p2Order.deliveryPointId,
        deliveryAddressText: 'Sucursal Norte 900',
        contactPhone: '477 555 0101',
        deliveryWindowText: '11:00',
        lat: 21.119,
        lng: -101.686,
        validationId: valRej,
        jointDeliveryWithOrderId: p2Order.id,
      },
    });
    expect(cancelledJointRes.statusCode).toBe(422);
    expect(cancelledJointRes.json().code).toBe('JOINT_DELIVERY_INELIGIBLE');

    // Concurrent joint delivery on point1Id with moved pin -> updates delivery_points, preserves firstOrderId snapshot (INV-12)
    const valJ1 = await validate(21.119, -101.686);
    const valJ2 = await validate(21.119, -101.686);

    const [jointRes1, jointRes2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
        payload: {
          erpFolio: 'REM-PG18-J1',
          probableDeliveryDate: todayMx,
          customerId: leonItem.id,
          customerName: leonItem.name,
          deliveryPointId: point1Id,
          deliveryAddressText: 'Calle Madero 210 (Acceso B)',
          deliveryReferencesText: 'Portón lateral verde',
          contactPhone: '477 555 0101',
          deliveryWindowText: '14:00 a 18:00',
          lat: 21.119,
          lng: -101.686,
          validationId: valJ1,
          jointDeliveryWithOrderId: firstOrderId,
        },
      }),
      app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
        payload: {
          erpFolio: 'REM-PG18-J2',
          probableDeliveryDate: todayMx,
          customerId: leonItem.id,
          customerName: leonItem.name,
          deliveryPointId: point1Id,
          deliveryAddressText: 'Calle Madero 210 (Acceso B)',
          deliveryReferencesText: 'Portón lateral verde',
          contactPhone: '477 555 0101',
          deliveryWindowText: '14:00 a 18:00',
          lat: 21.119,
          lng: -101.686,
          validationId: valJ2,
          jointDeliveryWithOrderId: firstOrderId,
        },
      }),
    ]);

    expect(jointRes1.statusCode).toBe(201);
    expect(jointRes2.statusCode).toBe(201);
    const groupId = jointRes1.json().order.jointDeliveryGroupId as string;
    expect(groupId).toBeTruthy();
    expect(jointRes2.json().order.jointDeliveryGroupId).toBe(groupId);

    const dbFirstOrder = await pool.query<{
      delivery_address_snapshot: string;
      delivery_references_snapshot: string | null;
      delivery_lat: string;
      delivery_lng: string;
      initial_eta_seconds: number;
      joint_delivery_group_id: string | null;
    }>(
      `SELECT delivery_address_snapshot, delivery_references_snapshot, delivery_lat, delivery_lng, initial_eta_seconds, joint_delivery_group_id
       FROM orders WHERE id = $1`,
      [firstOrderId],
    );
    expect(dbFirstOrder.rows[0]).toMatchObject({
      delivery_address_snapshot: 'Calle Madero 210',
      delivery_references_snapshot: null,
      initial_eta_seconds: 2280,
      joint_delivery_group_id: groupId,
    });
    expect(Number(dbFirstOrder.rows[0]!.delivery_lat)).toBeCloseTo(21.1167, 6);
    expect(Number(dbFirstOrder.rows[0]!.delivery_lng)).toBeCloseTo(-101.6833, 6);

    const dbPoint1 = await pool.query<{ address_text: string; references_text: string | null; lat: string; lng: string }>(
      `SELECT address_text, references_text, lat, lng FROM delivery_points WHERE id = $1`,
      [point1Id],
    );
    expect(dbPoint1.rows[0]!.address_text).toBe('Calle Madero 210 (Acceso B)');
    expect(dbPoint1.rows[0]!.references_text).toBe('Portón lateral verde');
    expect(Number(dbPoint1.rows[0]!.lat)).toBeCloseTo(21.119, 6);
    expect(Number(dbPoint1.rows[0]!.lng)).toBeCloseTo(-101.686, 6);

    // Search returns updated referencesText on the saved delivery point
    const searchAfterRefs = await app.inject({
      method: 'GET',
      url: '/api/v1/customers/search?q=Leon',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
    });
    expect(searchAfterRefs.statusCode).toBe(200);
    expect(searchAfterRefs.json().items[0].deliveryPoints[0].referencesText).toBe('Portón lateral verde');

    // Verify APP_TIMEZONE day boundary in PostgreSQL 18 (yesterday in MX is excluded from activeTodayOrders & rejected)
    await pool.query(
      `UPDATE orders
       SET created_at = (
         ((now() AT TIME ZONE 'America/Mexico_City')::date - interval '1 day' + time '20:00')
         AT TIME ZONE 'America/Mexico_City'
       )
       WHERE id = $1`,
      [otherOrder.id],
    );

    const searchOtherYesterday = await app.inject({
      method: 'GET',
      url: '/api/v1/customers/search?q=Secundario',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
    });
    expect(searchOtherYesterday.statusCode).toBe(200);
    expect(searchOtherYesterday.json().items[0].activeTodayOrders).toEqual([]);

    const valYesterday = await validate(21.14, -101.66);
    const yesterdayJointRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: {
        erpFolio: 'REM-PG18-YDAY',
        probableDeliveryDate: todayMx,
        customerId: otherOrder.customerId,
        customerName: otherOrder.customerNameSnapshot,
        deliveryPointId: otherOrder.deliveryPointId,
        deliveryAddressText: 'Blvd Secundario 50',
        contactPhone: '477 888 9999',
        deliveryWindowText: '10:00 a 14:00',
        lat: 21.14,
        lng: -101.66,
        validationId: valYesterday,
        jointDeliveryWithOrderId: otherOrder.id,
      },
    });
    expect(yesterdayJointRes.statusCode).toBe(422);
    expect(yesterdayJointRes.json().code).toBe('JOINT_DELIVERY_INELIGIBLE');
  });

  it('supports E01-S4 order listing, detail, PATCH immutability, direct/requested cancellations, board-notices, and FOR UPDATE concurrency on PostgreSQL 18', async () => {
    const adminLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'r.salazar', password: 'AdminPassword123!' },
    });
    const adminCookie = parseSetCookieValue(adminLogin.headers['set-cookie']);

    const createRoleUser = async (username: string, role: 'supervisor' | 'dueno') => {
      await app.inject({
        method: 'POST',
        url: '/api/v1/admin/users',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: {
          username,
          fullName: username,
          role,
          temporaryPassword: 'TempRolePass123!',
        },
      });
      const l = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { username, password: 'TempRolePass123!' },
      });
      const cookie = parseSetCookieValue(l.headers['set-cookie']);
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/change-password',
        cookies: { [SESSION_COOKIE_NAME]: cookie },
        payload: { currentPassword: 'TempRolePass123!', newPassword: 'FinalRolePass123!' },
      });
      return cookie;
    };

    const supervisorCookie = await createRoleUser('s.s4', 'supervisor');
    const duenoCookie = await createRoleUser('d.s4', 'dueno');

    const vLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'v.mostrador', password: 'VendorFinal123!' },
    });
    const vendorCookie = parseSetCookieValue(vLogin.headers['set-cookie']);

    const todayMx = getTodayInTimezone('America/Mexico_City');
    const createOne = async (folio: string, jointWithId?: string, customerId?: string, deliveryPointId?: string) => {
      const val = await app.inject({
        method: 'POST',
        url: '/api/v1/orders/validate-pin',
        cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
        payload: { lat: 21.12, lng: -101.67 },
      });
      expect(val.statusCode).toBe(200);
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
        payload: {
          erpFolio: folio,
          probableDeliveryDate: todayMx,
          ...(customerId ? { customerId } : {}),
          customerName: 'Cliente S4 PG18',
          ...(deliveryPointId ? { deliveryPointId } : {}),
          deliveryAddressText: 'Av. S4 100',
          deliveryReferencesText: 'Portón S4',
          contactPhone: '477 222 3344',
          deliveryWindowText: '09:00 a 14:00',
          notes: 'Nota S4',
          lat: 21.12,
          lng: -101.67,
          validationId: val.json().validationId,
          ...(jointWithId ? { jointDeliveryWithOrderId: jointWithId } : {}),
        },
      });
      expect(res.statusCode).toBe(201);
      return res.json().order;
    };

    const o1 = await createOne('REM-S4-1');
    const o2 = await createOne('REM-S4-2', o1.id, o1.customerId, o1.deliveryPointId);

    // List orders: admin -> 403; vendedor/supervisor/dueno -> 200 with counts.total independent of limit
    const adminList = await app.inject({
      method: 'GET',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(adminList.statusCode).toBe(403);

    const pagedList = await app.inject({
      method: 'GET',
      url: `/api/v1/orders?q=REM-S4&status=capturado&date=${todayMx}&limit=1`,
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
    });
    expect(pagedList.statusCode).toBe(200);
    expect(pagedList.json().items).toHaveLength(1);
    expect(pagedList.json().counts.total).toBe(2);
    expect(pagedList.json().nextCursor).toBeTruthy();

    const page2List = await app.inject({
      method: 'GET',
      url: `/api/v1/orders?q=REM-S4&status=capturado&date=${todayMx}&limit=1&cursor=${pagedList.json().nextCursor}`,
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
    });
    expect(page2List.statusCode).toBe(200);
    expect(page2List.json().items).toHaveLength(1);
    expect(page2List.json().items[0].id).not.toBe(pagedList.json().items[0].id);

    // PATCH validation: location immutable + empty {} + valid partial edit
    const locPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orders/${o1.id}`,
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: { deliveryLat: 21.5 },
    });
    expect(locPatch.statusCode).toBe(400);
    expect(locPatch.json().code).toBe('LOCATION_FIELDS_IMMUTABLE');

    const emptyPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orders/${o1.id}`,
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: {},
    });
    expect(emptyPatch.statusCode).toBe(400);
    expect(emptyPatch.json().code).toBe('EMPTY_PATCH_PAYLOAD');

    const validPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orders/${o1.id}`,
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: { customerName: 'Nombre Snapshot Editado', deliveryReferencesText: 'Portón Nuevo' },
    });
    expect(validPatch.statusCode).toBe(200);
    expect(validPatch.json().order.customerNameSnapshot).toBe('Nombre Snapshot Editado');

    const custCheck = await pool.query<{ name: string }>(`SELECT name FROM customers WHERE id = $1`, [
      o1.customerId,
    ]);
    expect(custCheck.rows[0]!.name).toBe('Cliente S4 PG18');

    // No-op PATCH matching current values must not add another 'edited' audit event on PG18
    const editCountBefore = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM order_audit_events WHERE order_id = $1 AND event_type = 'edited'`,
      [o1.id],
    );
    const noopPgPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orders/${o1.id}`,
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: { customerName: 'Nombre Snapshot Editado', notes: 'Nota S4' },
    });
    expect(noopPgPatch.statusCode).toBe(200);
    const editCountAfter = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM order_audit_events WHERE order_id = $1 AND event_type = 'edited'`,
      [o1.id],
    );
    expect(Number(editCountAfter.rows[0]!.count)).toBe(Number(editCountBefore.rows[0]!.count));

    // Concurrent PATCH + /cancel on o1 serialized via FOR UPDATE
    const [patchRace, cancelRace] = await Promise.all([
      app.inject({
        method: 'PATCH',
        url: `/api/v1/orders/${o1.id}`,
        cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
        payload: { notes: 'Edit concurrente' },
      }),
      app.inject({
        method: 'POST',
        url: `/api/v1/orders/${o1.id}/cancel`,
        cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      }),
    ]);
    expect([patchRace.statusCode, cancelRace.statusCode]).toContain(200);
    expect(cancelRace.statusCode).toBe(200);
    expect(cancelRace.json().order.status).toBe('cancelado');
    expect(cancelRace.json().order.jointDeliveryGroupId).toBeNull();

    const survivingGroupRes = await pool.query<{ joint_delivery_group_id: string | null }>(
      `SELECT joint_delivery_group_id FROM orders WHERE id = $1`,
      [o2.id],
    );
    expect(survivingGroupRes.rows[0]!.joint_delivery_group_id).toBeNull();

    // Fixture SQL: set o2 to asignado -> PATCH 409, /cancel 409 ORDER_ALREADY_ASSIGNED, /request-cancellation 200
    await pool.query(`UPDATE orders SET status = 'asignado' WHERE id = $1`, [o2.id]);

    const patchAssigned = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orders/${o2.id}`,
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: { notes: 'No debe dejar' },
    });
    expect(patchAssigned.statusCode).toBe(409);
    expect(patchAssigned.json().code).toBe('ORDER_NOT_EDITABLE_IN_STATUS');

    const cancelAssigned = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${o2.id}/cancel`,
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: { reason: 'Intento directo' },
    });
    expect(cancelAssigned.statusCode).toBe(409);
    expect(cancelAssigned.json().code).toBe('ORDER_ALREADY_ASSIGNED');

    const reqCancelRes = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${o2.id}/request-cancellation`,
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: { reason: 'Cliente canceló por teléfono' },
    });
    expect(reqCancelRes.statusCode).toBe(200);
    expect(reqCancelRes.json().order.status).toBe('cancelacion_solicitada');
    expect(reqCancelRes.json().order.cancelledBy).toBeNull();

    // Board notices visible to supervisor & dueno; forbidden to vendedor
    const vendorNotices = await app.inject({
      method: 'GET',
      url: '/api/v1/board-notices',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
    });
    expect(vendorNotices.statusCode).toBe(403);

    const supNotices = await app.inject({
      method: 'GET',
      url: '/api/v1/board-notices?status=pending',
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    expect(supNotices.statusCode).toBe(200);
    expect(supNotices.json().items.some((n: { orderId: string }) => n.orderId === o2.id)).toBe(true);

    const duenoNotices = await app.inject({
      method: 'GET',
      url: '/api/v1/board-notices?noticeType=direct_cancellation_notice',
      cookies: { [SESSION_COOKIE_NAME]: duenoCookie },
    });
    expect(duenoNotices.statusCode).toBe(200);
    expect(duenoNotices.json().items.some((n: { orderId: string }) => n.orderId === o1.id)).toBe(
      true,
    );

    // PG18 cursor pagination and since filtering on GET /api/v1/board-notices
    const noticesPage1 = await app.inject({
      method: 'GET',
      url: '/api/v1/board-notices?limit=1',
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    expect(noticesPage1.statusCode).toBe(200);
    expect(noticesPage1.json().items).toHaveLength(1);
    expect(noticesPage1.json().nextCursor).toBeTruthy();

    const noticesPage2 = await app.inject({
      method: 'GET',
      url: `/api/v1/board-notices?limit=1&cursor=${noticesPage1.json().nextCursor}`,
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    expect(noticesPage2.statusCode).toBe(200);
    expect(noticesPage2.json().items).toHaveLength(1);
    expect(noticesPage2.json().items[0].id).not.toBe(noticesPage1.json().items[0].id);

    const futureNotices = await app.inject({
      method: 'GET',
      url: `/api/v1/board-notices?since=${encodeURIComponent('2099-01-01T00:00:00.000Z')}`,
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    expect(futureNotices.statusCode).toBe(200);
    expect(futureNotices.json().items).toEqual([]);
  });

  it('supports E02-S1 shipment grouping by coordinate, unique pin index, merge, and reservation/trip fixtures on PostgreSQL 18', async () => {
    await seedInitialAdmin({
      pool,
      username: 'r.salazar',
      fullName: 'Roberto Salazar',
      password: 'AdminPassword123!',
    });

    osrmMockHandler = async () =>
      new Response(
        JSON.stringify({
          code: 'Ok',
          routes: [
            {
              duration: 1800,
              distance: 24600,
              geometry: {
                type: 'LineString',
                coordinates: [
                  [-101.62184, 21.10421],
                  [-101.65, 21.11],
                  [-101.6833, 21.1167],
                ],
              },
            },
          ],
          waypoints: [{ distance: 8 }, { distance: 35 }],
        }),
        { status: 200 },
      );

    const adminLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'r.salazar', password: 'AdminPassword123!' },
    });
    expect(adminLogin.statusCode).toBe(200);
    const adminCookie = parseSetCookieValue(adminLogin.headers['set-cookie']);

    const setCompany = await app.inject({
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
    expect(setCompany.statusCode).toBe(200);

    const createRoleUser = async (username: string, role: 'supervisor' | 'dueno' | 'vendedor') => {
      const created = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/users',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: {
          username,
          fullName: username,
          role,
          temporaryPassword: 'TempDispatch123!',
        },
      });
      expect(created.statusCode).toBe(201);
      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { username, password: 'TempDispatch123!' },
      });
      const cookie = parseSetCookieValue(loginRes.headers['set-cookie']);
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/change-password',
        cookies: { [SESSION_COOKIE_NAME]: cookie },
        payload: { currentPassword: 'TempDispatch123!', newPassword: 'DispatchFinal123!' },
      });
      return cookie;
    };

    const supervisorCookie = await createRoleUser('s.dispatch', 'supervisor');
    const duenoCookie = await createRoleUser('d.dispatch', 'dueno');
    const vendorCookie = await createRoleUser('v.dispatch', 'vendedor');

    const todayMx = getTodayInTimezone('America/Mexico_City');
    const yesterdayMx = getTodayInTimezone(
      'America/Mexico_City',
      new Date(Date.now() - 86_400_000),
    );

    const createOrder = async (
      folio: string,
      coords: { lat: number; lng: number },
      date = todayMx,
    ) => {
      const validation = await app.inject({
        method: 'POST',
        url: '/api/v1/orders/validate-pin',
        cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
        payload: coords,
      });
      expect(validation.statusCode).toBe(200);
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
        payload: {
          erpFolio: folio,
          probableDeliveryDate: date,
          customerName: `Cliente ${folio}`,
          deliveryAddressText: `Calle ${folio} 100`,
          contactPhone: '477 222 3344',
          deliveryWindowText: '09:00 a 14:00',
          lat: coords.lat,
          lng: coords.lng,
          validationId: validation.json().validationId,
        },
      });
      expect(res.statusCode).toBe(201);
      return res.json().order as { id: string; customerId: string; deliveryPointId: string };
    };

    const shared = { lat: 21.11, lng: -101.63 };
    const o1 = await createOrder('DSP-1', shared);
    const o2 = await createOrder('DSP-2', shared);
    const nearby = await createOrder('DSP-3', { lat: 21.1101, lng: -101.63 });
    const far = await createOrder('DSP-4', { lat: 21.25, lng: -101.75 });
    const overdueOrder = await createOrder('DSP-5', { lat: 21.35, lng: -101.85 });
    await pool.query('UPDATE orders SET probable_delivery_date = $2::date WHERE id = $1', [
      overdueOrder.id,
      yesterdayMx,
    ]);
    const cancelledOrder = await createOrder('DSP-6', { lat: 21.45, lng: -101.95 });
    await pool.query(`UPDATE orders SET status = 'cancelado' WHERE id = $1`, [cancelledOrder.id]);

    // Vendedor no puede leer el despacho.
    const vendorList = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
    });
    expect(vendorList.statusCode).toBe(403);

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    expect(listRes.statusCode).toBe(200);
    const list = listRes.json() as {
      items: Array<{
        id: string;
        orderCount: number;
        customerCount: number;
        orderIds: string[];
        jointDelivery: boolean;
        earliestDeliveryDate: string;
      }>;
      overdue: Array<{ id: string; orderIds: string[]; earliestDeliveryDate: string }>;
      suggestedPairs: Array<{ aShipmentId: string; bShipmentId: string; distanceMeters: number }>;
      counts: { today: number; upcoming: number; overdue: number };
    };

    const ownerList = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: { [SESSION_COOKIE_NAME]: duenoCookie },
    });
    expect(ownerList.statusCode).toBe(200);

    const sharedShipment = list.items.find((item) => item.orderIds.includes(o1.id))!;
    expect(sharedShipment).toBeDefined();
    expect(sharedShipment.orderCount).toBe(2);
    expect(sharedShipment.customerCount).toBe(2);
    expect(sharedShipment.orderIds.sort()).toEqual([o1.id, o2.id].sort());
    expect(sharedShipment.earliestDeliveryDate).toBe(todayMx);

    expect(list.overdue).toHaveLength(1);
    expect(list.overdue[0]!.orderIds).toEqual([overdueOrder.id]);
    expect(list.counts.overdue).toBe(1);

    // Los pedidos cancelados nunca se materializan.
    const cancelledRow = await pool.query<{ shipment_id: string | null }>(
      'SELECT shipment_id FROM orders WHERE id = $1',
      [cancelledOrder.id],
    );
    expect(cancelledRow.rows[0]!.shipment_id).toBeNull();

    // El índice único (lat, lng) es la garantía de AD-20.
    const sharedRow = await pool.query<{ lat: string; lng: string }>(
      'SELECT lat, lng FROM dispatch_shipments WHERE id = $1',
      [sharedShipment.id],
    );
    await expect(
      pool.query('INSERT INTO dispatch_shipments (lat, lng) VALUES ($1, $2)', [
        sharedRow.rows[0]!.lat,
        sharedRow.rows[0]!.lng,
      ]),
    ).rejects.toMatchObject({ code: '23505' });

    // El par a 30 m se propone, no se une.
    const nearbyShipmentId = (
      await pool.query<{ shipment_id: string }>('SELECT shipment_id FROM orders WHERE id = $1', [
        nearby.id,
      ])
    ).rows[0]!.shipment_id;
    expect(nearbyShipmentId).not.toBe(sharedShipment.id);
    expect(
      list.suggestedPairs.some(
        (pair) =>
          (pair.aShipmentId === sharedShipment.id && pair.bShipmentId === nearbyShipmentId) ||
          (pair.bShipmentId === sharedShipment.id && pair.aShipmentId === nearbyShipmentId),
      ),
    ).toBe(true);

    // Ruta efímera: no escribe validaciones ni incidentes.
    const validationsBefore = await pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM osrm_validations',
    );
    const routeRes = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/shipments/${sharedShipment.id}/route`,
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    expect(routeRes.statusCode).toBe(200);
    expect(routeRes.json().outcome).toBe('ruta_disponible');
    expect(routeRes.json().durationSeconds).toBe(1800);
    expect(routeRes.json().geometry).toHaveLength(3);
    const validationsAfter = await pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM osrm_validations',
    );
    expect(validationsAfter.rows[0]!.count).toBe(validationsBefore.rows[0]!.count);

    // Dos aperturas simultáneas: la materialización no duplica el envío ni deja
    // pedidos huérfanos, porque la coordenada es la identidad (AD-20, E02-REQ-05).
    const raceOrder = await createOrder('DSP-7', { lat: 21.52, lng: -101.42 });
    const [openA, openB] = await Promise.all([
      app.inject({
        method: 'GET',
        url: '/api/v1/dispatch/shipments',
        cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
      }),
      app.inject({
        method: 'GET',
        url: '/api/v1/dispatch/shipments',
        cookies: { [SESSION_COOKIE_NAME]: duenoCookie },
      }),
    ]);
    expect(openA.statusCode).toBe(200);
    expect(openB.statusCode).toBe(200);
    const raceShipment = await pool.query<{ shipment_id: string | null }>(
      'SELECT shipment_id FROM orders WHERE id = $1',
      [raceOrder.id],
    );
    expect(raceShipment.rows[0]!.shipment_id).not.toBeNull();
    const raceShipmentCount = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM dispatch_shipments WHERE lat = $1 AND lng = $2',
      [21.52, -101.42],
    );
    expect(raceShipmentCount.rows[0]!.count).toBe(1);
    const orphanOrders = await pool.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM orders WHERE status = 'capturado' AND shipment_id IS NULL",
    );
    expect(orphanOrders.rows[0]!.count).toBe(0);

    // Fusión real: pedidos al conservado, sobrante eliminado y bitácora con autor.
    const mergeRes = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${sharedShipment.id}/merge`,
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
      payload: { targetShipmentId: nearbyShipmentId },
    });
    expect(mergeRes.statusCode).toBe(200);
    expect(mergeRes.json().mergedShipmentIds).toEqual([nearbyShipmentId]);
    expect(mergeRes.json().shipment.orderCount).toBe(3);
    expect(mergeRes.json().shipment.customerCount).toBe(3);

    const absorbedOrders = await pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM orders WHERE shipment_id = $1',
      [nearbyShipmentId],
    );
    expect(absorbedOrders.rows[0]!.count).toBe('0');
    const absorbedShipment = await pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM dispatch_shipments WHERE id = $1',
      [nearbyShipmentId],
    );
    expect(absorbedShipment.rows[0]!.count).toBe('0');
    const mergedEvent = await pool.query<{
      event_type: string;
      entity_id: string;
      author_id: string;
      payload: { absorbedShipmentId: string };
    }>(
      `SELECT event_type, entity_id, author_id, payload
       FROM dispatch_events
       WHERE entity_type = 'shipment' AND entity_id = $1`,
      [sharedShipment.id],
    );
    expect(mergedEvent.rows).toHaveLength(1);
    expect(mergedEvent.rows[0]!.event_type).toBe('shipment_merged');
    expect(mergedEvent.rows[0]!.payload.absorbedShipmentId).toBe(nearbyShipmentId);

    // Fusionar pines lejanos se rechaza sin mover pedidos.
    const farShipmentId = (
      await pool.query<{ shipment_id: string }>('SELECT shipment_id FROM orders WHERE id = $1', [
        far.id,
      ])
    ).rows[0]!.shipment_id;
    const tooFar = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${sharedShipment.id}/merge`,
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
      payload: { targetShipmentId: farShipmentId },
    });
    expect(tooFar.statusCode).toBe(409);
    expect(tooFar.json().code).toBe('SHIPMENT_MERGE_TOO_FAR');
    const farOrders = await pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM orders WHERE shipment_id = $1',
      [farShipmentId],
    );
    expect(farOrders.rows[0]!.count).toBe('1');

    // Fixture de reserva ajena: bloquea la fusión.
    const duenoRow = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE lower(username) = 'd.dispatch'`,
    );
    await pool.query(
      `INSERT INTO dispatch_reservations (shipment_id, draft_id, supervisor_id, expires_at, last_action_at)
       VALUES ($1, uuidv7(), $2, now() + interval '10 minutes', now())`,
      [farShipmentId, duenoRow.rows[0]!.id],
    );
    const reservedMerge = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${sharedShipment.id}/merge`,
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
      payload: { targetShipmentId: farShipmentId },
    });
    expect(reservedMerge.statusCode).toBe(409);
    expect(reservedMerge.json().code).toBe('SHIPMENT_RESERVED');
    await pool.query('DELETE FROM dispatch_reservations WHERE shipment_id = $1', [farShipmentId]);

    // Fixture de pedido `asignado`: bloquea la fusión con otro envío a 30 m.
    const tripOrder = await createOrder('DSP-7', { lat: 21.1101, lng: -101.63 });
    await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    const tripShipmentRes = await pool.query<{ shipment_id: string }>(
      'SELECT shipment_id FROM orders WHERE id = $1',
      [tripOrder.id],
    );
    await pool.query(`UPDATE orders SET status = 'asignado' WHERE id = $1`, [tripOrder.id]);
    const tripMerge = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${sharedShipment.id}/merge`,
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
      payload: { targetShipmentId: tripShipmentRes.rows[0]!.shipment_id },
    });
    expect(tripMerge.statusCode).toBe(409);
    expect(tripMerge.json().code).toBe('SHIPMENT_MERGE_DIFFERENT_TRIP');
  }, 60_000);

  it('supports E02-S2 trip assembly: folio, unit index, double save, cancelled order and audit on PostgreSQL 18', async () => {
    const adminLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'r.salazar', password: 'AdminPassword123!' },
    });
    expect(adminLogin.statusCode).toBe(200);
    const adminCookie = parseSetCookieValue(adminLogin.headers['set-cookie']);

    const createRoleUser = async (username: string, role: 'supervisor' | 'dueno' | 'vendedor') => {
      const created = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/users',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: {
          username,
          fullName: `Usuario ${username}`,
          role,
          temporaryPassword: 'TempTrips123!',
        },
      });
      expect(created.statusCode).toBe(201);
      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { username, password: 'TempTrips123!' },
      });
      const cookie = parseSetCookieValue(loginRes.headers['set-cookie']);
      const changed = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/change-password',
        cookies: { [SESSION_COOKIE_NAME]: cookie },
        payload: { currentPassword: 'TempTrips123!', newPassword: 'TripsFinal123!' },
      });
      expect(changed.statusCode).toBe(200);
      return cookie;
    };

    const supervisorCookie = await createRoleUser('s.trips', 'supervisor');
    const duenoCookie = await createRoleUser('d.trips', 'dueno');
    const vendorCookie = await createRoleUser('v.trips', 'vendedor');

    const supervisorRow = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE lower(username) = 's.trips'`,
    );
    const supervisorId = supervisorRow.rows[0]!.id;

    const createOrder = async (folio: string, coords: { lat: number; lng: number }) => {
      const validation = await app.inject({
        method: 'POST',
        url: '/api/v1/orders/validate-pin',
        cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
        payload: coords,
      });
      expect(validation.statusCode).toBe(200);
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
        payload: {
          erpFolio: folio,
          probableDeliveryDate: getTodayInTimezone('America/Mexico_City'),
          customerName: `Cliente ${folio}`,
          deliveryAddressText: `Calle ${folio} 100`,
          contactPhone: '477 555 1122',
          deliveryWindowText: '09:00 a 14:00',
          lat: coords.lat,
          lng: coords.lng,
          validationId: validation.json().validationId,
        },
      });
      expect(res.statusCode).toBe(201);
      return res.json().order as { id: string; deliveryPointId: string };
    };

    const tripA1 = await createOrder('TRP-1', { lat: 21.61, lng: -101.41 });
    const tripA2 = await createOrder('TRP-2', { lat: 21.62, lng: -101.42 });
    const tripB = await createOrder('TRP-3', { lat: 21.63, lng: -101.43 });
    const tripC = await createOrder('TRP-4', { lat: 21.64, lng: -101.44 });

    const materialize = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    expect(materialize.statusCode).toBe(200);

    const shipmentFor = async (orderId: string): Promise<string> => {
      const res = await pool.query<{ shipment_id: string }>(
        'SELECT shipment_id FROM orders WHERE id = $1',
        [orderId],
      );
      return res.rows[0]!.shipment_id;
    };
    const shipmentA1 = await shipmentFor(tripA1.id);
    const shipmentA2 = await shipmentFor(tripA2.id);
    const shipmentB = await shipmentFor(tripB.id);
    const shipmentC = await shipmentFor(tripC.id);
    expect(new Set([shipmentA1, shipmentA2, shipmentB, shipmentC]).size).toBe(4);

    const unitOne = (
      await pool.query<{ id: string }>(`INSERT INTO units (code) VALUES ('TRIP-01') RETURNING id`)
    ).rows[0]!.id;
    const unitTwo = (
      await pool.query<{ id: string }>(`INSERT INTO units (code) VALUES ('TRIP-02') RETURNING id`)
    ).rows[0]!.id;
    const unitThree = (
      await pool.query<{ id: string }>(`INSERT INTO units (code) VALUES ('TRIP-03') RETURNING id`)
    ).rows[0]!.id;
    const operatorOne = (
      await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name) VALUES ('Operador Uno') RETURNING id`,
      )
    ).rows[0]!.id;

    // /trip devuelve las paradas en orden inverso: el pivote nunca se fija primero.
    osrmMockHandler = async (url) => {
      const isTrip = url.includes('/trip/v1/driving/');
      const path = url.split('/driving/')[1]!.split('?')[0]!;
      const coordinateCount = path.split(';').length;
      const legCount = isTrip ? coordinateCount : coordinateCount - 1;
      const legs = Array.from({ length: legCount }, () => ({ duration: 600, distance: 9000 }));
      const geometry = {
        type: 'LineString',
        coordinates: [
          [-101.62184, 21.10421],
          [-101.5, 21.5],
          [-101.41, 21.61],
        ],
      };
      if (isTrip) {
        const stopCount = coordinateCount - 1;
        const waypoints = [{ waypoint_index: 0 }];
        for (let index = 0; index < stopCount; index += 1) {
          waypoints.push({ waypoint_index: stopCount - index });
        }
        return new Response(
          JSON.stringify({
            code: 'Ok',
            trips: [{ duration: legCount * 600, distance: legCount * 9000, geometry, legs }],
            waypoints,
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          code: 'Ok',
          routes: [{ duration: legCount * 600, distance: legCount * 9000, geometry, legs }],
          waypoints: Array.from({ length: coordinateCount }, () => ({ distance: 6 })),
        }),
        { status: 200 },
      );
    };

    const reserve = async (draftId: string, shipmentIds: string[]) => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/drafts/${draftId}/reservations`,
        cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
        payload: { shipmentIds },
      });
      expect(res.statusCode).toBe(200);
      return res.json() as {
        reservations: Array<{ mine: boolean; expiresAt: string }>;
        conflicts: unknown[];
      };
    };

    const draftA = crypto.randomUUID();
    const reservedA = await reserve(draftA, [shipmentA1, shipmentA2]);
    expect(reservedA.reservations).toHaveLength(2);
    expect(reservedA.reservations.every((reservation) => reservation.mine)).toBe(true);

    const departureAt = new Date().toISOString();
    const planRes = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/drafts/${draftA}/plan`,
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
      payload: {
        departureAt,
        orderMode: 'propuesto',
        pivotShipmentId: shipmentA1,
        stops: [
          { clientId: 's-1', stopType: 'entrega', shipmentIds: [shipmentA1] },
          { clientId: 's-2', stopType: 'entrega', shipmentIds: [shipmentA2] },
        ],
      },
    });
    expect(planRes.statusCode).toBe(200);
    const plan = planRes.json() as {
      stops: Array<{ clientId: string; sequence: number; etaAt: string }>;
      route: { totalDurationSeconds: number; serviceSeconds: number; legs: unknown[] };
      returnAt: string;
    };
    expect(plan.stops.map((stop) => stop.clientId)).toEqual(['s-2', 's-1']);
    expect(plan.route.legs).toHaveLength(3);
    expect(plan.route.serviceSeconds).toBe(1800);
    expect(plan.route.totalDurationSeconds).toBe(3 * 600 + 1800);

    const saveTrip = (body: Record<string, unknown>) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/dispatch/trips',
        cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
        payload: body,
      });

    const savedA = await saveTrip({
      draftId: draftA,
      departureAt,
      orderMode: 'propuesto',
      pivotShipmentId: shipmentA1,
      unitId: unitOne,
      operatorId: operatorOne,
      stops: [
        { clientId: 's-1', stopType: 'entrega', shipmentIds: [shipmentA1] },
        { clientId: 's-2', stopType: 'entrega', shipmentIds: [shipmentA2] },
      ],
    });
    expect(savedA.statusCode).toBe(201);
    const detailA = savedA.json() as {
      trip: { id: string; tripNumber: number; status: string; totalDurationSeconds: number };
      stops: Array<{ sequence: number; etaAt: string | null; serviceMinutes: number }>;
      plannedRoute: { legs: unknown[]; geometry: unknown[]; orderMode: string };
      auditEvents: Array<{ eventType: string }>;
    };
    expect(detailA.trip.tripNumber).toBe(1);
    expect(detailA.trip.status).toBe('asignado');
    expect(detailA.stops.map((stop) => stop.sequence)).toEqual([1, 2]);
    expect(detailA.stops.every((stop) => stop.etaAt !== null)).toBe(true);
    expect(detailA.stops[0]!.serviceMinutes).toBe(15);
    expect(detailA.plannedRoute.geometry.length).toBe(3);
    expect(detailA.plannedRoute.legs).toHaveLength(3);
    expect(detailA.plannedRoute.orderMode).toBe('propuesto');
    expect(detailA.auditEvents.map((event) => event.eventType)).toEqual(['trip_created']);

    // Ruta v1 persistida en su propia tabla, con geometría de corredor.
    const routeRow = await pool.query<{
      version: number;
      is_current: boolean;
      osrm_service: string;
      services: number;
      geometry: unknown;
      legs: unknown;
    }>(
      `SELECT version, is_current, osrm_service, service_seconds AS services, geometry, legs
       FROM trip_planned_routes WHERE trip_id = $1`,
      [detailA.trip.id],
    );
    expect(routeRow.rows).toHaveLength(1);
    expect(routeRow.rows[0]!.version).toBe(1);
    expect(routeRow.rows[0]!.osrm_service).toBe('trip');
    expect(routeRow.rows[0]!.geometry).toHaveLength(3);
    expect(routeRow.rows[0]!.legs).toHaveLength(3);

    // Pedidos asignados con evento auditado por autor y hora.
    const assignedRes = await pool.query<{ status: string; shipment_id: string }>(
      'SELECT status, shipment_id FROM orders WHERE id = ANY($1::uuid[])',
      [[tripA1.id, tripA2.id]],
    );
    expect(assignedRes.rows.every((row) => row.status === 'asignado')).toBe(true);
    const auditRes = await pool.query<{
      event_type: string;
      author_id: string;
      payload: { tripNumber: number };
    }>(
      `SELECT event_type, author_id, payload
       FROM order_audit_events
       WHERE order_id = ANY($1::uuid[])
         AND event_type = 'assigned'`,
      [[tripA1.id, tripA2.id]],
    );
    expect(auditRes.rows).toHaveLength(2);
    expect(auditRes.rows.every((row) => row.event_type === 'assigned')).toBe(true);
    expect(auditRes.rows.every((row) => row.author_id === supervisorId)).toBe(true);
    expect(auditRes.rows.every((row) => row.payload.tripNumber === 1)).toBe(true);

    // Detalle consultable por el dueño, con paradas, orden, ruta y horas.
    const readDetail = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/trips/${detailA.trip.id}`,
      cookies: { [SESSION_COOKIE_NAME]: duenoCookie },
    });
    expect(readDetail.statusCode).toBe(200);
    expect(readDetail.json().stops).toHaveLength(2);
    expect(readDetail.json().plannedRoute.legs).toHaveLength(3);

    // Escribir el viaje sigue siendo exclusivo del supervisor.
    const vendorSave = await app.inject({
      method: 'POST',
      url: '/api/v1/dispatch/trips',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: {
        draftId: draftA,
        departureAt,
        orderMode: 'manual',
        unitId: unitOne,
        operatorId: operatorOne,
        stops: [{ clientId: 's-1', stopType: 'entrega', shipmentIds: [shipmentA1] }],
      },
    });
    expect(vendorSave.statusCode).toBe(403);

    // Unidad con viaje abierto: el índice parcial único responde con su folio.
    const draftB = crypto.randomUUID();
    await reserve(draftB, [shipmentB]);
    const busy = await saveTrip({
      draftId: draftB,
      departureAt,
      orderMode: 'manual',
      unitId: unitOne,
      operatorId: operatorOne,
      stops: [{ clientId: 's-1', stopType: 'entrega', shipmentIds: [shipmentB] }],
    });
    expect(busy.statusCode).toBe(409);
    expect(busy.json().code).toBe('TRIP_UNIT_BUSY');
    expect(busy.json().fields).toMatchObject({
      unitCode: ['TRIP-01'],
      conflictTripNumber: ['V-01'],
    });

    // Folio consecutivo por fecha: el segundo viaje es V-02. El operador ya va
    // en V-01, así que se confirma explícitamente (E02-REQ-40).
    const savedB = await saveTrip({
      draftId: draftB,
      departureAt,
      orderMode: 'manual',
      unitId: unitTwo,
      operatorId: operatorOne,
      confirmOperatorBusy: true,
      stops: [{ clientId: 's-1', stopType: 'entrega', shipmentIds: [shipmentB] }],
    });
    expect(savedB.statusCode).toBe(201);
    expect(savedB.json().trip.tripNumber).toBe(2);

    // Doble guardado del mismo armado: sin segundo viaje ni reservas activas.
    const doubleSave = await saveTrip({
      draftId: draftA,
      departureAt,
      orderMode: 'propuesto',
      unitId: unitOne,
      operatorId: operatorOne,
      stops: [
        { clientId: 's-1', stopType: 'entrega', shipmentIds: [shipmentA1] },
        { clientId: 's-2', stopType: 'entrega', shipmentIds: [shipmentA2] },
      ],
    });
    expect(doubleSave.statusCode).toBe(409);
    expect(doubleSave.json().code).toBe('DRAFT_EXPIRED');

    const tripsCount = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM trips',
    );
    expect(tripsCount.rows[0]!.count).toBe(2);
    const routeCount = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM trip_planned_routes WHERE trip_id = $1',
      [detailA.trip.id],
    );
    expect(routeCount.rows[0]!.count).toBe(1);
    const activeReservations = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM dispatch_reservations WHERE released_at IS NULL AND expires_at > now()',
    );
    expect(activeReservations.rows[0]!.count).toBe(0);

    // Pedido cancelado durante el armado: nada se guarda.
    const draftC = crypto.randomUUID();
    await reserve(draftC, [shipmentC]);
    await pool.query(`UPDATE orders SET status = 'cancelado' WHERE shipment_id = $1`, [shipmentC]);
    const changed = await saveTrip({
      draftId: draftC,
      departureAt,
      orderMode: 'manual',
      unitId: unitThree,
      operatorId: operatorOne,
      stops: [{ clientId: 's-1', stopType: 'entrega', shipmentIds: [shipmentC] }],
    });
    expect(changed.statusCode).toBe(409);
    expect(changed.json().code).toBe('SHIPMENT_CHANGED');
    const tripsAfterChanged = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM trips',
    );
    expect(tripsAfterChanged.rows[0]!.count).toBe(2);
    const emptyStops = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM trip_stops WHERE trip_id NOT IN (SELECT id FROM trips)',
    );
    expect(emptyStops.rows[0]!.count).toBe(0);

    // ---------------------------------------------------------------
    // E02-S3: ayudantes, operador ocupado confirmado y unidad liberada
    // ---------------------------------------------------------------
    const assistantOne = (
      await pool.query<{ id: string }>(
        `INSERT INTO assistants (full_name) VALUES ('Jorge Salas') RETURNING id`,
      )
    ).rows[0]!.id;
    const assistantTwo = (
      await pool.query<{ id: string }>(
        `INSERT INTO assistants (full_name) VALUES ('Miriam Cruz') RETURNING id`,
      )
    ).rows[0]!.id;
    const unitFour = (
      await pool.query<{ id: string }>(`INSERT INTO units (code) VALUES ('TRIP-04') RETURNING id`)
    ).rows[0]!.id;
    const operatorTwo = (
      await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name) VALUES ('Operador Dos') RETURNING id`,
      )
    ).rows[0]!.id;
    const operatorThree = (
      await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name) VALUES ('Operador Tres') RETURNING id`,
      )
    ).rows[0]!.id;
    const operatorFour = (
      await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name) VALUES ('Operador Cuatro') RETURNING id`,
      )
    ).rows[0]!.id;

    const crewOrder = await createOrder('TRP-5', { lat: 21.65, lng: -101.45 });
    const confirmOrder = await createOrder('TRP-6', { lat: 21.66, lng: -101.46 });
    const cancelReleaseOrder = await createOrder('TRP-7', { lat: 21.67, lng: -101.47 });
    const closeReleaseOrder = await createOrder('TRP-8', { lat: 21.68, lng: -101.48 });
    await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    const crewShipment = await shipmentFor(crewOrder.id);
    const confirmShipment = await shipmentFor(confirmOrder.id);
    const cancelShipment = await shipmentFor(cancelReleaseOrder.id);
    const closeShipment = await shipmentFor(closeReleaseOrder.id);

    // Los ayudantes se guardan en el orden enviado, con posición 1..5.
    const draftCrew = crypto.randomUUID();
    await reserve(draftCrew, [crewShipment]);
    const savedCrew = await saveTrip({
      draftId: draftCrew,
      departureAt,
      orderMode: 'manual',
      unitId: unitThree,
      operatorId: operatorTwo,
      assistantIds: [assistantTwo, assistantOne],
      stops: [{ clientId: 's-1', stopType: 'entrega', shipmentIds: [crewShipment] }],
    });
    expect(savedCrew.statusCode).toBe(201);
    const crewDetail = savedCrew.json() as {
      trip: { id: string; tripNumber: number; assistantCount: number };
      crew: { assistants: Array<{ assistantId: string; fullName: string; position: number }> };
      stops: Array<{
        sequence: number;
        etaAt: string | null;
        orders: Array<{
          erpFolio: string;
          customerNameSnapshot: string;
          deliveryAddressSnapshot: string;
          contactPhone: string;
          deliveryWindowText: string;
        }>;
      }>;
    };
    expect(crewDetail.trip.tripNumber).toBe(3);
    expect(crewDetail.crew.assistants).toEqual([
      { assistantId: assistantTwo, fullName: 'Miriam Cruz', position: 1, isActive: true },
      { assistantId: assistantOne, fullName: 'Jorge Salas', position: 2, isActive: true },
    ]);
    expect(crewDetail.trip.assistantCount).toBe(2);
    const assistantRows = await pool.query<{ assistant_id: string; position: number }>(
      'SELECT assistant_id, position FROM trip_assistants WHERE trip_id = $1 ORDER BY position',
      [crewDetail.trip.id],
    );
    expect(assistantRows.rows.map((row) => row.assistant_id)).toEqual([
      assistantTwo,
      assistantOne,
    ]);
    expect(assistantRows.rows.map((row) => row.position)).toEqual([1, 2]);
    // E02-REQ-42: el detalle trae paradas, horas y datos de entrega por pedido.
    expect(crewDetail.stops[0]!.sequence).toBe(1);
    expect(crewDetail.stops[0]!.etaAt).not.toBeNull();
    expect(crewDetail.stops[0]!.orders[0]).toMatchObject({
      erpFolio: 'TRP-5',
      customerNameSnapshot: 'Cliente TRP-5',
      deliveryAddressSnapshot: 'Calle TRP-5 100',
      contactPhone: '477 555 1122',
      deliveryWindowText: '09:00 a 14:00',
    });

    // Operador ya en otro viaje abierto: sin confirmar se rechaza (E02-REQ-40).
    const draftConfirm = crypto.randomUUID();
    await reserve(draftConfirm, [confirmShipment]);
    const operatorBusy = await saveTrip({
      draftId: draftConfirm,
      departureAt,
      orderMode: 'manual',
      unitId: unitFour,
      operatorId: operatorOne,
      stops: [{ clientId: 's-1', stopType: 'entrega', shipmentIds: [confirmShipment] }],
    });
    expect(operatorBusy.statusCode).toBe(409);
    expect(operatorBusy.json().code).toBe('TRIP_OPERATOR_BUSY');
    expect(operatorBusy.json().fields).toMatchObject({
      operatorName: ['Operador Uno'],
      conflictTripNumber: ['V-01'],
    });
    const tripsAfterOperatorRejection = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM trips',
    );
    expect(tripsAfterOperatorRejection.rows[0]!.count).toBe(3);

    const confirmed = await saveTrip({
      draftId: draftConfirm,
      departureAt,
      orderMode: 'manual',
      unitId: unitFour,
      operatorId: operatorOne,
      confirmOperatorBusy: true,
      stops: [{ clientId: 's-1', stopType: 'entrega', shipmentIds: [confirmShipment] }],
    });
    expect(confirmed.statusCode).toBe(201);
    const confirmedTrip = confirmed.json() as {
      trip: { id: string; tripNumber: number };
    };
    expect(confirmedTrip.trip.tripNumber).toBe(4);
    const tripCreated = await pool.query<{
      payload: { operatorBusyConfirmed: boolean; conflictTripNumber: string | null };
      author_id: string;
      created_at: Date;
    }>(
      `SELECT payload, author_id, created_at
       FROM dispatch_events
       WHERE entity_type = 'trip'
         AND entity_id = $1
         AND event_type = 'trip_created'`,
      [confirmedTrip.trip.id],
    );
    expect(tripCreated.rows).toHaveLength(1);
    expect(tripCreated.rows[0]!.payload.operatorBusyConfirmed).toBe(true);
    expect(tripCreated.rows[0]!.payload.conflictTripNumber).toBe('V-01');
    expect(tripCreated.rows[0]!.author_id).toBe(supervisorId);
    expect(tripCreated.rows[0]!.created_at).toBeInstanceOf(Date);

    // La ocupación se lee antes de guardar y es solo del supervisor.
    const availabilityBusy = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/crew-availability?unitId=${unitFour}`,
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    expect(availabilityBusy.statusCode).toBe(200);
    expect(availabilityBusy.json().unit).toMatchObject({ tripNumber: 4, status: 'asignado' });
    const availabilityDenied = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/crew-availability?unitId=${unitFour}`,
      cookies: { [SESSION_COOKIE_NAME]: duenoCookie },
    });
    expect(availabilityDenied.statusCode).toBe(403);

    // Un viaje cancelado libera la unidad para otro viaje el mismo día.
    await pool.query(
      `UPDATE trips SET status = 'cancelado', cancelled_at = now(), cancelled_by = $2 WHERE id = $1`,
      [confirmedTrip.trip.id, supervisorId],
    );
    const availabilityCancelled = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/crew-availability?unitId=${unitFour}`,
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    expect(availabilityCancelled.json().unit).toBeNull();

    const draftCancelRelease = crypto.randomUUID();
    await reserve(draftCancelRelease, [cancelShipment]);
    const afterCancel = await saveTrip({
      draftId: draftCancelRelease,
      departureAt,
      orderMode: 'manual',
      unitId: unitFour,
      operatorId: operatorThree,
      stops: [{ clientId: 's-1', stopType: 'entrega', shipmentIds: [cancelShipment] }],
    });
    expect(afterCancel.statusCode).toBe(201);
    const afterCancelTrip = afterCancel.json() as { trip: { id: string; tripNumber: number } };
    expect(afterCancelTrip.trip.tripNumber).toBe(5);

    // Un viaje cerrado también libera la unidad.
    await pool.query(
      `UPDATE trips SET status = 'cerrado', closed_at = now() WHERE id = $1`,
      [afterCancelTrip.trip.id],
    );
    const availabilityClosed = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/crew-availability?unitId=${unitFour}`,
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    expect(availabilityClosed.json().unit).toBeNull();

    const draftCloseRelease = crypto.randomUUID();
    await reserve(draftCloseRelease, [closeShipment]);
    const afterClose = await saveTrip({
      draftId: draftCloseRelease,
      departureAt,
      orderMode: 'manual',
      unitId: unitFour,
      operatorId: operatorFour,
      stops: [{ clientId: 's-1', stopType: 'entrega', shipmentIds: [closeShipment] }],
    });
    expect(afterClose.statusCode).toBe(201);
    expect((afterClose.json() as { trip: { tripNumber: number } }).trip.tripNumber).toBe(6);

    // La migración 003 dejó las cinco tablas del viaje.
    const tables = await pool.query<{ table_name: string }>(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public'
         AND table_name = ANY($1::text[])`,
      [['trips', 'trip_assistants', 'trip_stops', 'trip_stop_orders', 'trip_planned_routes']],
    );
    expect(tables.rows.map((row) => row.table_name).sort()).toEqual([
      'trip_assistants',
      'trip_planned_routes',
      'trip_stop_orders',
      'trip_stops',
      'trips',
    ]);
  }, 60_000);

  it('supports E02-S4 special stops: fuel, meal and warehouse on PostgreSQL 18', async () => {
    // La historia reutiliza la sesión y los datos de los casos anteriores.
    const login = async (username: string, password: string) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { username, password },
      });
      expect(res.statusCode).toBe(200);
      return parseSetCookieValue(res.headers['set-cookie']);
    };
    const supervisorCookie = await login('s.trips', 'TripsFinal123!');
    const vendorCookie = await login('v.trips', 'TripsFinal123!');

    const createOrder = async (folio: string, coords: { lat: number; lng: number }) => {
      const validation = await app.inject({
        method: 'POST',
        url: '/api/v1/orders/validate-pin',
        cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
        payload: coords,
      });
      expect(validation.statusCode).toBe(200);
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
        payload: {
          erpFolio: folio,
          probableDeliveryDate: getTodayInTimezone('America/Mexico_City'),
          customerName: `Cliente ${folio}`,
          deliveryAddressText: `Calle ${folio} 100`,
          contactPhone: '477 555 1122',
          deliveryWindowText: '09:00 a 14:00',
          lat: coords.lat,
          lng: coords.lng,
          validationId: validation.json().validationId,
        },
      });
      expect(res.statusCode).toBe(201);
      return res.json().order as { id: string };
    };

    const shipmentFor = async (orderId: string): Promise<string> => {
      const res = await pool.query<{ shipment_id: string }>(
        'SELECT shipment_id FROM orders WHERE id = $1',
        [orderId],
      );
      return res.rows[0]!.shipment_id;
    };

    const deliveries = [
      await createOrder('SPC-1', { lat: 21.91, lng: -101.71 }),
      await createOrder('SPC-2', { lat: 21.92, lng: -101.72 }),
      await createOrder('SPC-3', { lat: 21.93, lng: -101.73 }),
    ];
    // El envío se materializa al leer el despacho (AD-20).
    const materialized = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    expect(materialized.statusCode).toBe(200);
    const shipments = [
      await shipmentFor(deliveries[0]!.id),
      await shipmentFor(deliveries[1]!.id),
      await shipmentFor(deliveries[2]!.id),
    ];
    expect(new Set(shipments).size).toBe(3);

    // Catálogo de paradas especiales: el tiempo de carga vive en el almacén
    // (E02-REQ-51).
    const fuelStation = (
      await pool.query<{ id: string }>(
        `INSERT INTO fuel_stations (name, lat, lng)
         VALUES ('Pemex Tula Norte', 21.05, -101.55) RETURNING id`,
      )
    ).rows[0]!.id;
    const warehouseThirty = (
      await pool.query<{ id: string }>(
        `INSERT INTO warehouses (name, lat, lng, loading_minutes)
         VALUES ('Almacén Norte', 21.02, -101.5, 30) RETURNING id`,
      )
    ).rows[0]!.id;
    const warehouseFortyFive = (
      await pool.query<{ id: string }>(
        `INSERT INTO warehouses (name, lat, lng, loading_minutes)
         VALUES ('Almacén Sur', 21.18, -101.42, 45) RETURNING id`,
      )
    ).rows[0]!.id;
    // El valor por defecto de la columna es 30 minutos.
    const warehouseDefault = (
      await pool.query<{ id: string; loading_minutes: number }>(
        `INSERT INTO warehouses (name, lat, lng)
         VALUES ('Almacén Centro', 21.06, -101.56) RETURNING id, loading_minutes`,
      )
    ).rows[0]!;
    expect(warehouseDefault.loading_minutes).toBe(30);

    const unitOne = (
      await pool.query<{ id: string }>(`INSERT INTO units (code) VALUES ('SPC-01') RETURNING id`)
    ).rows[0]!.id;
    const unitTwo = (
      await pool.query<{ id: string }>(`INSERT INTO units (code) VALUES ('SPC-02') RETURNING id`)
    ).rows[0]!.id;
    const operatorOne = (
      await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name) VALUES ('Operador Especial Uno') RETURNING id`,
      )
    ).rows[0]!.id;
    const operatorTwo = (
      await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name) VALUES ('Operador Especial Dos') RETURNING id`,
      )
    ).rows[0]!.id;

    let osrmCalls = 0;
    osrmMockHandler = async (url) => {
      osrmCalls += 1;
      const isTrip = url.includes('/trip/v1/driving/');
      const path = url.split('/driving/')[1]!.split('?')[0]!;
      const coordinateCount = path.split(';').length;
      const legCount = isTrip ? coordinateCount : coordinateCount - 1;
      const legs = Array.from({ length: legCount }, () => ({ duration: 600, distance: 9000 }));
      const geometry = {
        type: 'LineString',
        coordinates: [
          [-101.62184, 21.10421],
          [-101.5, 21.45],
          [-101.4, 21.58],
        ],
      };
      if (isTrip) {
        const stopCount = coordinateCount - 1;
        const waypoints = [{ waypoint_index: 0 }];
        for (let index = 0; index < stopCount; index += 1) {
          waypoints.push({ waypoint_index: stopCount - index });
        }
        return new Response(
          JSON.stringify({
            code: 'Ok',
            trips: [{ duration: legCount * 600, distance: legCount * 9000, geometry, legs }],
            waypoints,
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          code: 'Ok',
          routes: [{ duration: legCount * 600, distance: legCount * 9000, geometry, legs }],
          waypoints: Array.from({ length: coordinateCount }, () => ({ distance: 6 })),
        }),
        { status: 200 },
      );
    };

    const plan = (body: Record<string, unknown>) =>
      app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/drafts/${crypto.randomUUID()}/plan`,
        cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
        payload: body,
      });
    const saveTrip = (body: Record<string, unknown>) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/dispatch/trips',
        cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
        payload: body,
      });
    const reserve = async (draftId: string, shipmentIds: string[]) => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/drafts/${draftId}/reservations`,
        cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
        payload: { shipmentIds },
      });
      expect(res.statusCode).toBe(200);
    };

    const entrega = (clientId: string, shipmentId: string) => ({
      clientId,
      stopType: 'entrega',
      shipmentIds: [shipmentId],
    });
    const meal = { clientId: 's-meal', stopType: 'comida' };
    const departureAt = new Date().toISOString();

    // Una comida como única parada: sin ids de catálogo, sin pin y sin OSRM.
    const callsBeforeMealOnly = osrmCalls;
    const mealOnly = await plan({
      departureAt,
      orderMode: 'manual',
      stops: [meal],
    });
    expect(mealOnly.statusCode).toBe(200);
    expect(osrmCalls).toBe(callsBeforeMealOnly);
    const mealOnlyPlan = mealOnly.json() as {
      stops: Array<{ lat: number | null; lng: number | null; serviceMinutes: number }>;
      route: { legs: unknown[]; geometry: unknown[]; totalDurationSeconds: number };
      returnAt: string;
    };
    expect(mealOnlyPlan.stops[0]!.lat).toBeNull();
    expect(mealOnlyPlan.stops[0]!.lng).toBeNull();
    expect(mealOnlyPlan.stops[0]!.serviceMinutes).toBe(60);
    expect(mealOnlyPlan.route.legs).toEqual([]);
    expect(mealOnlyPlan.route.geometry).toEqual([]);
    expect(mealOnlyPlan.route.totalDurationSeconds).toBe(3600);
    expect(new Date(mealOnlyPlan.returnAt).getTime()).toBe(
      new Date(departureAt).getTime() + 3600_000,
    );

    // Tres entregas con una comida entre la segunda y la tercera: +60 minutos.
    const plainPlan = await plan({
      departureAt,
      orderMode: 'manual',
      stops: [
        entrega('s-1', shipments[0]!),
        entrega('s-2', shipments[1]!),
        entrega('s-3', shipments[2]!),
      ],
    });
    expect(plainPlan.statusCode).toBe(200);
    const plainBody = plainPlan.json() as {
      route: { legs: unknown[]; totalDurationSeconds: number };
      returnAt: string;
    };

    const mealPlan = await plan({
      departureAt,
      orderMode: 'manual',
      stops: [
        entrega('s-1', shipments[0]!),
        entrega('s-2', shipments[1]!),
        meal,
        entrega('s-3', shipments[2]!),
      ],
    });
    expect(mealPlan.statusCode).toBe(200);
    const mealBody = mealPlan.json() as {
      stops: Array<{ sequence: number; clientId: string; etaAt: string }>;
      route: { legs: unknown[]; totalDurationSeconds: number };
      returnAt: string;
    };
    expect(mealBody.stops.map((stop) => stop.sequence)).toEqual([1, 2, 3, 4]);
    expect(mealBody.stops.map((stop) => stop.clientId)).toEqual(['s-1', 's-2', 's-meal', 's-3']);
    // Un tramo por arista ruteable: la comida no abre tramo.
    expect(mealBody.route.legs).toHaveLength(4);
    expect(plainBody.route.legs).toHaveLength(4);
    expect(mealBody.route.totalDurationSeconds).toBe(
      plainBody.route.totalDurationSeconds + 3600,
    );
    expect(new Date(mealBody.stops[3]!.etaAt).getTime()).toBe(
      new Date(plainPlan.json().stops[2].etaAt).getTime() + 3600_000,
    );
    expect(new Date(mealBody.returnAt).getTime()).toBe(
      new Date(plainBody.returnAt).getTime() + 3600_000,
    );

    // El viaje se guarda con las tres paradas especiales y sus minutos.
    const draftFull = crypto.randomUUID();
    await reserve(draftFull, [shipments[0]!]);
    const fullStops = [
      { clientId: 's-wh', stopType: 'almacen', warehouseId: warehouseFortyFive },
      { clientId: 's-gas', stopType: 'gasolinera', fuelStationId: fuelStation },
      entrega('s-1', shipments[0]!),
      meal,
    ];
    const fullSaved = await saveTrip({
      draftId: draftFull,
      departureAt,
      orderMode: 'manual',
      unitId: unitOne,
      operatorId: operatorOne,
      stops: fullStops,
    });
    expect(fullSaved.statusCode, JSON.stringify(fullSaved.json())).toBe(201);
    const fullDetail = fullSaved.json() as {
      trip: { id: string; deliveryCount: number };
      stops: Array<{
        stopType: string;
        sequence: number;
        warehouseId: string | null;
        fuelStationId: string | null;
        lat: number | null;
        lng: number | null;
        serviceMinutes: number;
        etaAt: string | null;
        label: string | null;
      }>;
      plannedRoute: { serviceSeconds: number; legs: unknown[]; totalDurationSeconds: number };
    };
    expect(fullDetail.trip.deliveryCount).toBe(1);
    expect(fullDetail.stops.map((stop) => stop.stopType)).toEqual([
      'almacen',
      'gasolinera',
      'entrega',
      'comida',
    ]);
    expect(fullDetail.stops[0]!.warehouseId).toBe(warehouseFortyFive);
    expect(fullDetail.stops[0]!.label).toBe('Almacén · Almacén Sur');
    expect(fullDetail.stops[1]!.fuelStationId).toBe(fuelStation);
    expect(fullDetail.stops[1]!.label).toBe('Gasolinera · Pemex Tula Norte');
    expect(fullDetail.stops[3]!.label).toBe('Comida');
    expect(fullDetail.stops[3]!.lat).toBeNull();
    expect(fullDetail.stops[3]!.lng).toBeNull();
    expect(fullDetail.stops.map((stop) => stop.serviceMinutes)).toEqual([45, 0, 15, 60]);
    expect(fullDetail.plannedRoute.serviceSeconds).toBe(120 * 60);
    expect(fullDetail.plannedRoute.totalDurationSeconds).toBe(4 * 600 + 120 * 60);
    expect(fullDetail.stops.every((stop) => stop.etaAt !== null)).toBe(true);

    const storedStops = await pool.query<{
      sequence: number;
      stop_type: string;
      warehouse_id: string | null;
      fuel_station_id: string | null;
      lat: string | null;
      lng: string | null;
      service_minutes: number;
    }>(
      `SELECT sequence, stop_type, warehouse_id, fuel_station_id, lat, lng, service_minutes
       FROM trip_stops
       WHERE trip_id = $1
       ORDER BY sequence`,
      [fullDetail.trip.id],
    );
    expect(storedStops.rows.map((row) => row.stop_type)).toEqual([
      'almacen',
      'gasolinera',
      'entrega',
      'comida',
    ]);
    expect(storedStops.rows[0]!.warehouse_id).toBe(warehouseFortyFive);
    expect(storedStops.rows[1]!.fuel_station_id).toBe(fuelStation);
    expect(storedStops.rows[2]!.warehouse_id).toBeNull();
    expect(storedStops.rows[3]!.lat).toBeNull();
    expect(storedStops.rows[3]!.lng).toBeNull();
    expect(storedStops.rows.map((row) => row.service_minutes)).toEqual([45, 0, 15, 60]);

    const tripsBefore = (
      await pool.query<{ count: number }>('SELECT count(*)::int AS count FROM trips')
    ).rows[0]!.count;

    // Sin `warehouseId` el plan y el guardado se rechazan con 409.
    for (const response of [
      await plan({
        departureAt,
        orderMode: 'manual',
        stops: [{ clientId: 's-wh', stopType: 'almacen' }],
      }),
      await saveTrip({
        draftId: crypto.randomUUID(),
        departureAt,
        orderMode: 'manual',
        unitId: unitTwo,
        operatorId: operatorTwo,
        stops: [{ clientId: 's-wh', stopType: 'almacen' }],
      }),
    ]) {
      expect(response.statusCode).toBe(409);
      expect(response.json().code).toBe('WAREHOUSE_NOT_CONFIGURED');
    }

    // Sin ninguna parada: TRIP_EMPTY. Solo un almacén: forma inválida.
    const empty = await saveTrip({
      draftId: crypto.randomUUID(),
      departureAt,
      orderMode: 'manual',
      unitId: unitTwo,
      operatorId: operatorTwo,
      stops: [],
    });
    expect(empty.statusCode).toBe(400);
    expect(empty.json().code).toBe('TRIP_EMPTY');

    const warehouseOnly = await saveTrip({
      draftId: crypto.randomUUID(),
      departureAt,
      orderMode: 'manual',
      unitId: unitTwo,
      operatorId: operatorTwo,
      stops: [{ clientId: 's-wh', stopType: 'almacen', warehouseId: warehouseThirty }],
    });
    expect(warehouseOnly.statusCode).toBe(400);
    expect(warehouseOnly.json().code).toBe('STOP_TYPE_INVALID_FOR_TRIP');

    // Solo carga de combustible: se guarda `asignado` sin entregas.
    const fuelOnly = await saveTrip({
      draftId: crypto.randomUUID(),
      departureAt,
      orderMode: 'manual',
      unitId: unitTwo,
      operatorId: operatorTwo,
      stops: [{ clientId: 's-gas', stopType: 'gasolinera', fuelStationId: fuelStation }],
    });
    expect(fuelOnly.statusCode).toBe(201);
    const fuelOnlyDetail = fuelOnly.json() as {
      trip: { id: string; status: string; deliveryCount: number; stopCount: number };
      stops: Array<{ stopType: string; orders: unknown[] }>;
      plannedRoute: { legs: unknown[]; serviceSeconds: number };
    };
    expect(fuelOnlyDetail.trip.status).toBe('asignado');
    expect(fuelOnlyDetail.trip.deliveryCount).toBe(0);
    expect(fuelOnlyDetail.trip.stopCount).toBe(1);
    expect(fuelOnlyDetail.stops[0]!.stopType).toBe('gasolinera');
    expect(fuelOnlyDetail.stops[0]!.orders).toEqual([]);
    expect(fuelOnlyDetail.plannedRoute.legs).toHaveLength(2);
    expect(fuelOnlyDetail.plannedRoute.serviceSeconds).toBe(0);
    const fuelOnlyOrders = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count
       FROM trip_stop_orders tso
       JOIN trip_stops ts ON ts.id = tso.trip_stop_id
       WHERE ts.trip_id = $1`,
      [fuelOnlyDetail.trip.id],
    );
    expect(fuelOnlyOrders.rows[0]!.count).toBe(0);

    // Los rechazos no dejaron viajes: solo el completo y el de carga.
    const tripsAfterNegatives = (
      await pool.query<{ count: number }>('SELECT count(*)::int AS count FROM trips')
    ).rows[0]!.count;
    expect(tripsAfterNegatives).toBe(tripsBefore + 1);

    // Dos almacenes: OSRM ordena en propuesto y el manual conserva lo enviado.
    const twoWarehouses = [
      { clientId: 's-w1', stopType: 'almacen', warehouseId: warehouseThirty },
      { clientId: 's-w2', stopType: 'almacen', warehouseId: warehouseFortyFive },
    ];
    const proposed = await plan({
      departureAt,
      orderMode: 'propuesto',
      stops: twoWarehouses,
    });
    expect(proposed.statusCode).toBe(200);
    expect(
      (proposed.json() as { stops: Array<{ clientId: string }> }).stops.map(
        (stop) => stop.clientId,
      ),
    ).toEqual(['s-w2', 's-w1']);

    const manual = await plan({ departureAt, orderMode: 'manual', stops: twoWarehouses });
    expect(manual.statusCode).toBe(200);
    const manualBodyPlan = manual.json() as {
      stops: Array<{ clientId: string }>;
      route: { orderMode: string; totalDurationSeconds: number };
    };
    expect(manualBodyPlan.stops.map((stop) => stop.clientId)).toEqual(['s-w1', 's-w2']);
    expect(manualBodyPlan.route.orderMode).toBe('manual');
    // 30 + 45 minutos de carga en el total (E02-REQ-51).
    expect(manualBodyPlan.route.totalDurationSeconds).toBe(3 * 600 + (30 + 45) * 60);
  }, 60_000);

  it('supports E02-S5 trip life cycle: edit, start, crew, cancel, conclude and board on PostgreSQL 18', async () => {
    const login = async (username: string, password: string) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { username, password },
      });
      expect(res.statusCode).toBe(200);
      return parseSetCookieValue(res.headers['set-cookie']);
    };
    const supervisorCookie = await login('s.trips', 'TripsFinal123!');
    const vendorCookie = await login('v.trips', 'TripsFinal123!');
    const duenoCookie = await login('d.trips', 'TripsFinal123!');
    const auth = { [SESSION_COOKIE_NAME]: supervisorCookie };
    const today = getTodayInTimezone('America/Mexico_City');
    // Una salida fija del día operativo: mover la hora no debe cruzar la fecha.
    const midday = new Date(`${today}T12:00:00-06:00`).toISOString();

    const createOrder = async (folio: string, coords: { lat: number; lng: number }) => {
      const validation = await app.inject({
        method: 'POST',
        url: '/api/v1/orders/validate-pin',
        cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
        payload: coords,
      });
      expect(validation.statusCode).toBe(200);
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
        payload: {
          erpFolio: folio,
          probableDeliveryDate: today,
          customerName: `Cliente ${folio}`,
          deliveryAddressText: `Calle ${folio} 200`,
          contactPhone: '477 555 3344',
          deliveryWindowText: '09:00 a 14:00',
          lat: coords.lat,
          lng: coords.lng,
          validationId: validation.json().validationId,
        },
      });
      expect(res.statusCode).toBe(201);
      return res.json().order as { id: string };
    };

    const shipmentFor = async (orderId: string): Promise<string> => {
      const res = await pool.query<{ shipment_id: string }>(
        'SELECT shipment_id FROM orders WHERE id = $1',
        [orderId],
      );
      return res.rows[0]!.shipment_id;
    };

    const seedUnit = async (code: string) =>
      (
        await pool.query<{ id: string }>('INSERT INTO units (code) VALUES ($1) RETURNING id', [code])
      ).rows[0]!.id;
    const seedOperator = async (fullName: string) =>
      (
        await pool.query<{ id: string }>(
          'INSERT INTO operators (full_name) VALUES ($1) RETURNING id',
          [fullName],
        )
      ).rows[0]!.id;

    const osrmMockPlan = async (url: string) => {
      const isTrip = url.includes('/trip/v1/driving/');
      const path = url.split('/driving/')[1]!.split('?')[0]!;
      const coordinateCount = path.split(';').length;
      const legCount = isTrip ? coordinateCount : coordinateCount - 1;
      const legs = Array.from({ length: legCount }, () => ({ duration: 600, distance: 9000 }));
      const geometry = {
        type: 'LineString',
        coordinates: [
          [-101.62184, 21.10421],
          [-101.35, 21.3],
          [-101.11, 21.43],
        ],
      };
      if (isTrip) {
        const stopCount = coordinateCount - 1;
        const waypoints = [{ waypoint_index: 0 }];
        for (let index = 0; index < stopCount; index += 1) {
          waypoints.push({ waypoint_index: stopCount - index });
        }
        return new Response(
          JSON.stringify({
            code: 'Ok',
            trips: [{ duration: legCount * 600, distance: legCount * 9000, geometry, legs }],
            waypoints,
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          code: 'Ok',
          routes: [{ duration: legCount * 600, distance: legCount * 9000, geometry, legs }],
          waypoints: Array.from({ length: coordinateCount }, () => ({ distance: 6 })),
        }),
        { status: 200 },
      );
    };
    osrmMockHandler = osrmMockPlan;

    /** Arma, reserva y guarda un viaje manual de una parada por envío. */
    const saveTrip = async (options: {
      unitId: string;
      operatorId: string;
      orderIds: string[];
      departureAt?: string;
    }) => {
      // El envío se materializa al leer el despacho (AD-20).
      const materialize = await app.inject({
        method: 'GET',
        url: '/api/v1/dispatch/shipments',
        cookies: auth,
      });
      expect(materialize.statusCode).toBe(200);
      const shipmentIds = await Promise.all(options.orderIds.map((id) => shipmentFor(id)));
      const draftId = crypto.randomUUID();
      const reserved = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/drafts/${draftId}/reservations`,
        cookies: auth,
        payload: { shipmentIds },
      });
      expect(reserved.statusCode, JSON.stringify(reserved.json())).toBe(200);
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/dispatch/trips',
        cookies: auth,
        payload: {
          draftId,
          departureAt: options.departureAt ?? midday,
          orderMode: 'manual',
          unitId: options.unitId,
          operatorId: options.operatorId,
          stops: shipmentIds.map((shipmentId, index) => ({
            clientId: `s-${index + 1}`,
            stopType: 'entrega',
            shipmentIds: [shipmentId],
          })),
        },
      });
      expect(res.statusCode, JSON.stringify(res.json())).toBe(201);
      return res.json() as {
        trip: { id: string; tripNumber: number; status: string };
        stops: Array<{ sequence: number; shipmentIds: string[]; etaAt: string | null }>;
        plannedRoute: { totalDurationSeconds: number; legs: unknown[] };
      };
    };

    const requestCancellation = async (orderId: string) => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/orders/${orderId}/request-cancellation`,
        cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
        payload: { reason: 'El cliente canceló' },
      });
      expect(res.statusCode, JSON.stringify(res.json())).toBe(200);
    };

    const orderStatus = async (orderId: string) =>
      (
        await pool.query<{ status: string }>('SELECT status FROM orders WHERE id = $1', [orderId])
      ).rows[0]!.status;

    const noticeStatus = async (orderId: string) =>
      (
        await pool.query<{ status: string }>(
          `SELECT status FROM order_board_notices WHERE order_id = $1 ORDER BY created_at DESC LIMIT 1`,
          [orderId],
        )
      ).rows[0]?.status ?? null;

    const routeVersions = async (tripId: string) =>
      (
        await pool.query<{ version: number; is_current: boolean }>(
          `SELECT version, is_current FROM trip_planned_routes
           WHERE trip_id = $1 ORDER BY version`,
          [tripId],
        )
      ).rows;

    const dispatchEvents = async (tripId: string) =>
      (
        await pool.query<{ event_type: string; author_id: string | null }>(
          'SELECT event_type, author_id FROM dispatch_events WHERE entity_id = $1',
          [tripId],
        )
      ).rows;

    // ---- E02-REQ-23: editar paradas y salida deja versión nueva ----
    const editOrders = [
      await createOrder('LIFE-1', { lat: 21.41, lng: -101.11 }),
      await createOrder('LIFE-2', { lat: 21.42, lng: -101.12 }),
      await createOrder('LIFE-3', { lat: 21.43, lng: -101.13 }),
    ];
    const materialized = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: auth,
    });
    expect(materialized.statusCode).toBe(200);
    const editShipments = await Promise.all(editOrders.map((order) => shipmentFor(order.id)));

    const unitEdit = await seedUnit('LIFE-01');
    const operatorEdit = await seedOperator('Operador Vida Uno');
    const editTrip = await saveTrip({
      unitId: unitEdit,
      operatorId: operatorEdit,
      orderIds: editOrders.map((order) => order.id),
    });
    expect(editTrip.stops).toHaveLength(3);
    expect(await routeVersions(editTrip.trip.id)).toHaveLength(1);

    const reversed = [...editShipments].reverse();
    const moved = await app.inject({
      method: 'PATCH',
      url: `/api/v1/dispatch/trips/${editTrip.trip.id}/stops`,
      cookies: auth,
      payload: {
        departureAt: new Date(`${today}T13:30:00-06:00`).toISOString(),
        orderMode: 'manual',
        stops: reversed.map((shipmentId, index) => ({
          clientId: `s-${index + 1}`,
          stopType: 'entrega',
          shipmentIds: [shipmentId],
        })),
      },
    });
    expect(moved.statusCode, JSON.stringify(moved.json())).toBe(200);
    const movedDetail = moved.json() as {
      trip: { plannedDepartureAt: string };
      stops: Array<{ sequence: number; shipmentIds: string[] }>;
      auditEvents: Array<{ eventType: string }>;
    };
    expect(movedDetail.trip.plannedDepartureAt).toBe(
      new Date(`${today}T13:30:00-06:00`).toISOString(),
    );
    expect(movedDetail.stops.map((stop) => stop.shipmentIds[0])).toEqual(reversed);
    expect(movedDetail.auditEvents.some((event) => event.eventType === 'stops_updated')).toBe(true);
    const versionsAfterEdit = await routeVersions(editTrip.trip.id);
    expect(versionsAfterEdit.map((row) => row.version)).toEqual([1, 2]);
    expect(versionsAfterEdit.map((row) => row.is_current)).toEqual([false, true]);

    // ---- E02-REQ-24: salida manual con autor y hora ----
    const departed = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${editTrip.trip.id}/depart`,
      cookies: auth,
      payload: {},
    });
    expect(departed.statusCode).toBe(200);
    const departedDetail = departed.json() as {
      trip: { status: string; startSource: string | null; startedAt: string | null };
    };
    expect(departedDetail.trip.status).toBe('en_curso');
    expect(departedDetail.trip.startSource).toBe('manual');
    expect(departedDetail.trip.startedAt).toBeTruthy();
    const editEvents = await dispatchEvents(editTrip.trip.id);
    expect(editEvents.some((event) => event.event_type === 'trip_started' && event.author_id)).toBe(
      true,
    );

    // ---- E02-REQ-23, E02-REQ-25: con el viaje en curso no se editan paradas ----
    const lockedEdit = await app.inject({
      method: 'PATCH',
      url: `/api/v1/dispatch/trips/${editTrip.trip.id}/stops`,
      cookies: auth,
      payload: {
        orderMode: 'manual',
        stops: reversed.map((shipmentId, index) => ({
          clientId: `s-${index + 1}`,
          stopType: 'entrega',
          shipmentIds: [shipmentId],
        })),
      },
    });
    expect(lockedEdit.statusCode).toBe(409);
    expect(lockedEdit.json().code).toBe('TRIP_NOT_EDITABLE_IN_STATUS');
    expect(await routeVersions(editTrip.trip.id)).toHaveLength(2);

    // ---- E02-REQ-26, E02-REQ-27: corregir tripulación sin cambiar la unidad ----
    const crewOrders = [
      await createOrder('LIFE-4', { lat: 21.44, lng: -101.14 }),
      await createOrder('LIFE-5', { lat: 21.45, lng: -101.15 }),
    ];
    const unitCrew = await seedUnit('LIFE-02');
    const operatorCrew = await seedOperator('Operador Vida Dos');
    const replacementOperator = await seedOperator('Operador Vida Tres');
    const assistant = (
      await pool.query<{ id: string }>(
        `INSERT INTO assistants (full_name) VALUES ('Ayudante Vida') RETURNING id`,
      )
    ).rows[0]!.id;
    const crewTrip = await saveTrip({
      unitId: unitCrew,
      operatorId: operatorCrew,
      orderIds: crewOrders.map((order) => order.id),
    });

    const crewAsignado = await app.inject({
      method: 'PATCH',
      url: `/api/v1/dispatch/trips/${crewTrip.trip.id}/crew`,
      cookies: auth,
      payload: { operatorId: replacementOperator, assistantIds: [assistant] },
    });
    expect(crewAsignado.statusCode, JSON.stringify(crewAsignado.json())).toBe(200);
    const crewDetail = crewAsignado.json() as {
      crew: { operator: { id: string }; assistants: Array<{ assistantId: string }> };
      auditEvents: Array<{ eventType: string; payload: Record<string, unknown> }>;
    };
    expect(crewDetail.crew.operator.id).toBe(replacementOperator);
    expect(crewDetail.crew.assistants.map((row) => row.assistantId)).toEqual([assistant]);
    const crewEvent = crewDetail.auditEvents.find((event) => event.eventType === 'crew_corrected');
    expect(crewEvent?.payload).toMatchObject({
      previous: { operatorId: operatorCrew },
      next: { operatorId: replacementOperator, assistantIds: [assistant] },
    });

    // ---- BUG-01..BUG-06: un ayudante desactivado no bloquea la corrección ----
    // El miembro inactivo sigue asignado y el detalle lo declara (BUG-01); la
    // escritura conserva la regla del dueño y lo rechaza mientras siga en el
    // payload (BUG-05), y acepta en cuanto el supervisor lo quita (BUG-02..04).
    await pool.query('UPDATE assistants SET is_active = false WHERE id = $1', [assistant]);
    const detailWithInactive = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/trips/${crewTrip.trip.id}`,
      cookies: auth,
    });
    expect(detailWithInactive.statusCode).toBe(200);
    const detailWithInactiveBody = detailWithInactive.json() as {
      crew: {
        assistants: Array<{
          assistantId: string;
          fullName: string;
          position: number;
          isActive: boolean;
        }>;
      };
    };
    expect(detailWithInactiveBody.crew.assistants).toEqual([
      { assistantId: assistant, fullName: 'Ayudante Vida', position: 1, isActive: false },
    ]);

    const rejectedInactive = await app.inject({
      method: 'PATCH',
      url: `/api/v1/dispatch/trips/${crewTrip.trip.id}/crew`,
      cookies: auth,
      payload: { operatorId: replacementOperator, assistantIds: [assistant] },
    });
    expect(rejectedInactive.statusCode).toBe(400);
    expect(rejectedInactive.json().code).toBe('VALIDATION_ERROR');
    expect(rejectedInactive.json().fields).toMatchObject({ assistantIds: expect.any(Array) });

    const acceptedWithoutInactive = await app.inject({
      method: 'PATCH',
      url: `/api/v1/dispatch/trips/${crewTrip.trip.id}/crew`,
      cookies: auth,
      payload: { operatorId: replacementOperator, assistantIds: [] },
    });
    expect(acceptedWithoutInactive.statusCode, JSON.stringify(acceptedWithoutInactive.json())).toBe(
      200,
    );
    const cleanedCrew = acceptedWithoutInactive.json() as {
      trip: { unit: { id: string } };
      crew: { operator: { id: string }; assistants: unknown[] };
    };
    expect(cleanedCrew.crew.operator.id).toBe(replacementOperator);
    expect(cleanedCrew.crew.assistants).toEqual([]);
    // La unidad del viaje no se toca al cambiar la tripulación (BUG-06, INV-19).
    expect(cleanedCrew.trip.unit.id).toBe(unitCrew);

    const cleanedEvent = (
      await pool.query<{
        author_id: string | null;
        created_at: Date;
        payload: Record<string, unknown>;
      }>(
        `SELECT author_id, created_at, payload FROM dispatch_events
         WHERE entity_id = $1 AND event_type = 'crew_corrected'
         ORDER BY created_at DESC
         LIMIT 1`,
        [crewTrip.trip.id],
      )
    ).rows[0]!;
    expect(cleanedEvent.author_id).toBeTruthy();
    expect(cleanedEvent.created_at).toBeInstanceOf(Date);
    expect(cleanedEvent.payload).toMatchObject({
      previous: { assistantIds: [assistant] },
      next: { assistantIds: [] },
    });

    // La baja se revierte para no afectar a los casos que siguen.
    await pool.query('UPDATE assistants SET is_active = true WHERE id = $1', [assistant]);

    // ---- E02-REQ-24: costura interna idempotente y unidad sin viaje ----
    const seam = await app.inject({
      method: 'POST',
      url: '/api/v1/internal/dispatch/trips/start-by-unit',
      headers: { 'x-internal-token': 'itest-internal-token' },
      payload: { unitId: unitCrew, occurredAt: new Date().toISOString() },
    });
    expect(seam.statusCode).toBe(200);
    expect(seam.json()).toMatchObject({ started: true, trip: { status: 'en_curso' } });
    const startedAtSeam = (
      await pool.query<{ started_at: Date; start_source: string }>(
        'SELECT started_at, start_source FROM trips WHERE id = $1',
        [crewTrip.trip.id],
      )
    ).rows[0]!;
    expect(startedAtSeam.start_source).toBe('telemetria');
    expect(
      (await dispatchEvents(crewTrip.trip.id)).some((event) => event.event_type === 'trip_started'),
    ).toBe(false);

    const repeatedSeam = await app.inject({
      method: 'POST',
      url: '/api/v1/internal/dispatch/trips/start-by-unit',
      headers: { 'x-internal-token': 'itest-internal-token' },
      payload: { unitId: unitCrew, occurredAt: new Date().toISOString() },
    });
    expect(repeatedSeam.statusCode).toBe(200);
    expect(repeatedSeam.json().started).toBe(false);
    const startedAtAfter = (
      await pool.query<{ started_at: Date }>('SELECT started_at FROM trips WHERE id = $1', [
        crewTrip.trip.id,
      ])
    ).rows[0]!.started_at;
    expect(startedAtAfter.getTime()).toBe(startedAtSeam.started_at.getTime());

    const freeUnit = await seedUnit('LIFE-03');
    const orphanSeam = await app.inject({
      method: 'POST',
      url: '/api/v1/internal/dispatch/trips/start-by-unit',
      headers: { 'x-internal-token': 'itest-internal-token' },
      payload: { unitId: freeUnit, occurredAt: new Date().toISOString() },
    });
    expect(orphanSeam.statusCode).toBe(200);
    expect(orphanSeam.json()).toEqual({ trip: null, started: false });

    const withoutToken = await app.inject({
      method: 'POST',
      url: '/api/v1/internal/dispatch/trips/start-by-unit',
      payload: { unitId: freeUnit, occurredAt: new Date().toISOString() },
    });
    expect(withoutToken.statusCode).toBe(401);

    // ---- E02-REQ-26, E02-REQ-27: en curso sí, otra unidad no, cerrado no ----
    const crewEnCurso = await app.inject({
      method: 'PATCH',
      url: `/api/v1/dispatch/trips/${crewTrip.trip.id}/crew`,
      cookies: auth,
      payload: { operatorId: operatorCrew, assistantIds: [] },
    });
    expect(crewEnCurso.statusCode, JSON.stringify(crewEnCurso.json())).toBe(200);
    expect((crewEnCurso.json() as { crew: { operator: { id: string } } }).crew.operator.id).toBe(
      operatorCrew,
    );

    const otherUnit = await seedUnit('LIFE-04');
    const unitImmutable = await app.inject({
      method: 'PATCH',
      url: `/api/v1/dispatch/trips/${crewTrip.trip.id}/crew`,
      cookies: auth,
      payload: { operatorId: operatorCrew, unitId: otherUnit },
    });
    expect(unitImmutable.statusCode).toBe(409);
    expect(unitImmutable.json().code).toBe('TRIP_UNIT_IMMUTABLE');

    // El cierre es de E05: aquí se simula el estado para comprobar el rechazo.
    await pool.query(`UPDATE trips SET status = 'cerrado', closed_at = now() WHERE id = $1`, [
      crewTrip.trip.id,
    ]);
    const closedCrew = await app.inject({
      method: 'PATCH',
      url: `/api/v1/dispatch/trips/${crewTrip.trip.id}/crew`,
      cookies: auth,
      payload: { operatorId: operatorCrew },
    });
    expect(closedCrew.statusCode).toBe(409);
    expect(closedCrew.json().code).toBe('TRIP_NOT_EDITABLE_IN_STATUS');

    // ---- E02-REQ-43: el pedido en cancelación solicitada llega al tablero ----
    const cancelOrders = [
      await createOrder('LIFE-6', { lat: 21.46, lng: -101.16 }),
      await createOrder('LIFE-7', { lat: 21.47, lng: -101.17 }),
    ];
    const unitCancel = await seedUnit('LIFE-05');
    const operatorCancel = await seedOperator('Operador Vida Cinco');
    const cancelTrip = await saveTrip({
      unitId: unitCancel,
      operatorId: operatorCancel,
      orderIds: cancelOrders.map((order) => order.id),
    });
    await requestCancellation(cancelOrders[0]!.id);
    const boardWithNotice = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/board',
      cookies: auth,
    });
    expect(boardWithNotice.statusCode).toBe(200);
    const boardBody = boardWithNotice.json() as {
      pendingCancellations: Array<{ orderId: string; tripId: string; tripNumber: number }>;
      notStarted: Array<{ tripId: string }>;
      serverTime: string;
    };
    expect(boardBody.serverTime).toBeTruthy();
    const notice = boardBody.pendingCancellations.find(
      (item) => item.orderId === cancelOrders[0]!.id,
    );
    expect(notice?.tripId).toBe(cancelTrip.trip.id);
    expect(notice?.tripNumber).toBe(cancelTrip.trip.tripNumber);

    // ---- E02-REQ-29, E02-REQ-30: anular antes del arranque libera unidad ----
    const cancelled = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${cancelTrip.trip.id}/cancel`,
      cookies: auth,
      payload: { reason: 'Camión averiado' },
    });
    expect(cancelled.statusCode, JSON.stringify(cancelled.json())).toBe(200);
    const cancelledDetail = cancelled.json() as {
      trip: { status: string; cancelledAt: string | null };
      stops: Array<{ orders: Array<{ id: string; status: string }> }>;
    };
    expect(cancelledDetail.trip.status).toBe('cancelado');
    expect(cancelledDetail.trip.cancelledAt).toBeTruthy();
    expect(await orderStatus(cancelOrders[0]!.id)).toBe('cancelado');
    expect(await orderStatus(cancelOrders[1]!.id)).toBe('capturado');
    expect(await noticeStatus(cancelOrders[0]!.id)).toBe('resolved');
    const cancelReason = (
      await pool.query<{ cancel_reason: string; cancelled_by: string }>(
        'SELECT cancel_reason, cancelled_by FROM trips WHERE id = $1',
        [cancelTrip.trip.id],
      )
    ).rows[0]!;
    expect(cancelReason.cancel_reason).toBe('Camión averiado');
    expect(cancelReason.cancelled_by).toBeTruthy();
    // Los pedidos devueltos y la unidad quedan libres para otro viaje del día.
    const reuseTrip = await saveTrip({
      unitId: unitCancel,
      operatorId: operatorCancel,
      orderIds: [cancelOrders[1]!.id],
    });
    expect(reuseTrip.trip.status).toBe('asignado');

    const startedCancelOrders = [await createOrder('LIFE-8', { lat: 21.48, lng: -101.18 })];
    const unitStarted = await seedUnit('LIFE-06');
    const operatorStarted = await seedOperator('Operador Vida Seis');
    const startedTrip = await saveTrip({
      unitId: unitStarted,
      operatorId: operatorStarted,
      orderIds: startedCancelOrders.map((order) => order.id),
    });
    const startIt = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${startedTrip.trip.id}/depart`,
      cookies: auth,
      payload: {},
    });
    expect(startIt.statusCode).toBe(200);
    const cancelStarted = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${startedTrip.trip.id}/cancel`,
      cookies: auth,
      payload: { reason: 'Ya salió' },
    });
    expect(cancelStarted.statusCode).toBe(409);
    expect(cancelStarted.json().code).toBe('TRIP_NOT_CANCELLABLE');

    // ---- E02-REQ-44, E02-REQ-45: concluir con el viaje asignado recalcula ----
    const concludeOrders = [
      await createOrder('LIFE-9', { lat: 21.49, lng: -101.19 }),
      await createOrder('LIFE-10', { lat: 21.5, lng: -101.2 }),
    ];
    const unitConclude = await seedUnit('LIFE-07');
    const operatorConclude = await seedOperator('Operador Vida Siete');
    const concludeTrip = await saveTrip({
      unitId: unitConclude,
      operatorId: operatorConclude,
      orderIds: concludeOrders.map((order) => order.id),
    });
    const etaBefore = (
      await pool.query<{ eta_at: Date }>(
        `SELECT eta_at FROM trip_stops WHERE trip_id = $1 ORDER BY sequence LIMIT 1`,
        [concludeTrip.trip.id],
      )
    ).rows[0]!.eta_at;
    await requestCancellation(concludeOrders[1]!.id);
    const concluded = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${concludeTrip.trip.id}/conclude-cancellation`,
      cookies: auth,
      payload: { orderId: concludeOrders[1]!.id, reason: 'Cliente canceló' },
    });
    expect(concluded.statusCode, JSON.stringify(concluded.json())).toBe(200);
    const concludedDetail = concluded.json() as {
      trip: { id: string; status: string; stopCount: number };
      stops: Array<{ sequence: number; etaAt: string | null }>;
    };
    expect(concludedDetail.trip.status).toBe('asignado');
    expect(concludedDetail.trip.stopCount).toBe(1);
    expect(concludedDetail.stops).toHaveLength(1);
    expect(await orderStatus(concludeOrders[1]!.id)).toBe('cancelado');
    expect(await noticeStatus(concludeOrders[1]!.id)).toBe('resolved');
    const versionsAfterConclude = await routeVersions(concludeTrip.trip.id);
    expect(versionsAfterConclude.map((row) => row.version)).toEqual([1, 2]);
    expect(versionsAfterConclude[1]!.is_current).toBe(true);
    const etaAfter = new Date(concludedDetail.stops[0]!.etaAt!).getTime();
    expect(etaAfter).toBeLessThanOrEqual(etaBefore.getTime());
    expect(
      (await dispatchEvents(concludeTrip.trip.id)).some(
        (event) => event.event_type === 'cancellation_concluded',
      ),
    ).toBe(true);

    // ---- E02-REQ-44, E02-REQ-46: con el viaje en curso no se reescribe la ruta ----
    const enCursoOrders = [
      await createOrder('LIFE-11', { lat: 21.51, lng: -101.21 }),
      await createOrder('LIFE-12', { lat: 21.52, lng: -101.22 }),
    ];
    const unitEnCurso = await seedUnit('LIFE-08');
    const operatorEnCurso = await seedOperator('Operador Vida Ocho');
    const enCursoTrip = await saveTrip({
      unitId: unitEnCurso,
      operatorId: operatorEnCurso,
      orderIds: enCursoOrders.map((order) => order.id),
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${enCursoTrip.trip.id}/depart`,
      cookies: auth,
      payload: {},
    });
    await requestCancellation(enCursoOrders[1]!.id);
    const concludedEnCurso = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${enCursoTrip.trip.id}/conclude-cancellation`,
      cookies: auth,
      payload: { orderId: enCursoOrders[1]!.id },
    });
    expect(concludedEnCurso.statusCode, JSON.stringify(concludedEnCurso.json())).toBe(200);
    const enCursoDetail = concludedEnCurso.json() as {
      trip: { status: string };
      stops: Array<{ sequence: number }>;
    };
    expect(enCursoDetail.trip.status).toBe('en_curso');
    expect(enCursoDetail.stops).toHaveLength(1);
    // La parada retirada no renumera: su hueco queda como rastro.
    expect(enCursoDetail.stops[0]!.sequence).toBe(1);
    expect(await routeVersions(enCursoTrip.trip.id)).toHaveLength(1);

    // ---- E02-REQ-46: concluir la última parada anula el viaje y libera ----
    const lastOrders = [await createOrder('LIFE-13', { lat: 21.53, lng: -101.23 })];
    const unitLast = await seedUnit('LIFE-09');
    const operatorLast = await seedOperator('Operador Vida Nueve');
    const lastTrip = await saveTrip({
      unitId: unitLast,
      operatorId: operatorLast,
      orderIds: lastOrders.map((order) => order.id),
    });
    await requestCancellation(lastOrders[0]!.id);
    const lastConcluded = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${lastTrip.trip.id}/conclude-cancellation`,
      cookies: auth,
      payload: { orderId: lastOrders[0]!.id },
    });
    expect(lastConcluded.statusCode, JSON.stringify(lastConcluded.json())).toBe(200);
    const lastDetail = lastConcluded.json() as {
      trip: { status: string; cancelledAt: string | null };
      stops: unknown[];
    };
    expect(lastDetail.trip.status).toBe('cancelado');
    expect(lastDetail.trip.cancelledAt).toBeTruthy();
    expect(lastDetail.stops).toHaveLength(0);
    const afterLastCancel = await createOrder('LIFE-14', { lat: 21.54, lng: -101.24 });
    const reusedAfterLastCancel = await saveTrip({
      unitId: unitLast,
      operatorId: operatorLast,
      orderIds: [afterLastCancel.id],
    });
    expect(reusedAfterLastCancel.trip.status).toBe('asignado');

    // ---- E02-REQ-44 (fallo): sin solicitud pendiente y con el ruteo caído ----
    const noRequestOrders = [await createOrder('LIFE-15', { lat: 21.55, lng: -101.25 })];
    const unitNoRequest = await seedUnit('LIFE-10');
    const operatorNoRequest = await seedOperator('Operador Vida Diez');
    const noRequestTrip = await saveTrip({
      unitId: unitNoRequest,
      operatorId: operatorNoRequest,
      orderIds: noRequestOrders.map((order) => order.id),
    });
    const withoutRequest = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${noRequestTrip.trip.id}/conclude-cancellation`,
      cookies: auth,
      payload: { orderId: noRequestOrders[0]!.id },
    });
    expect(withoutRequest.statusCode).toBe(409);
    expect(withoutRequest.json().code).toBe('SHIPMENT_CHANGED');

    const routeDownOrders = [
      await createOrder('LIFE-16', { lat: 21.56, lng: -101.26 }),
      await createOrder('LIFE-17', { lat: 21.57, lng: -101.27 }),
    ];
    const unitRouteDown = await seedUnit('LIFE-11');
    const operatorRouteDown = await seedOperator('Operador Vida Once');
    const routeDownTrip = await saveTrip({
      unitId: unitRouteDown,
      operatorId: operatorRouteDown,
      orderIds: routeDownOrders.map((order) => order.id),
    });
    await requestCancellation(routeDownOrders[1]!.id);
    osrmMockHandler = async () => new Response('{"code":"Error"}', { status: 500 });
    const routeDown = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${routeDownTrip.trip.id}/conclude-cancellation`,
      cookies: auth,
      payload: { orderId: routeDownOrders[1]!.id },
    });
    expect(routeDown.statusCode).toBe(409);
    expect(routeDown.json().code).toBe('ROUTE_UNAVAILABLE');
    expect(await orderStatus(routeDownOrders[1]!.id)).toBe('cancelacion_solicitada');
    expect(await routeVersions(routeDownTrip.trip.id)).toHaveLength(1);
    osrmMockHandler = osrmMockPlan;

    // ---- E02-REQ-54: el viaje veintiún minutos tarde aparece en el tablero ----
    const lateOrders = [await createOrder('LIFE-18', { lat: 21.58, lng: -101.28 })];
    const unitLate = await seedUnit('LIFE-12');
    const operatorLate = await seedOperator('Operador Vida Doce');
    const lateTrip = await saveTrip({
      unitId: unitLate,
      operatorId: operatorLate,
      orderIds: lateOrders.map((order) => order.id),
    });
    // La salida se corre sin tocar la fecha operativa (E02-REQ-54).
    await pool.query(
      `UPDATE trips SET planned_departure_at = planned_departure_at - interval '25 minutes'
       WHERE id = $1`,
      [lateTrip.trip.id],
    );
    const boardLate = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/board',
      cookies: auth,
    });
    expect(boardLate.statusCode).toBe(200);
    const notStarted = (boardLate.json() as { notStarted: Array<{ tripId: string; minutesLate: number }> })
      .notStarted;
    const lateNotice = notStarted.find((item) => item.tripId === lateTrip.trip.id);
    expect(lateNotice?.minutesLate).toBeGreaterThanOrEqual(20);
    await app.inject({
      method: 'POST',
      url: `/api/v1/internal/dispatch/trips/start-by-unit`,
      headers: { 'x-internal-token': 'itest-internal-token' },
      payload: { unitId: unitLate, occurredAt: new Date().toISOString() },
    });
    const boardAfterStart = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/board',
      cookies: auth,
    });
    expect(
      (boardAfterStart.json() as { notStarted: Array<{ tripId: string }> }).notStarted.some(
        (item) => item.tripId === lateTrip.trip.id,
      ),
    ).toBe(false);

    // ---- Listado del día: conteo, cursor y roles ----
    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/trips?date=${today}`,
      cookies: auth,
    });
    expect(list.statusCode).toBe(200);
    const listBody = list.json() as {
      items: Array<{ id: string; totalDurationSeconds: number }>;
      counts: { total: number };
      nextCursor: string | null;
    };
    expect(listBody.items.some((item) => item.id === editTrip.trip.id)).toBe(true);
    expect(listBody.counts.total).toBeGreaterThanOrEqual(listBody.items.length);
    expect(
      listBody.items.find((item) => item.id === editTrip.trip.id)!.totalDurationSeconds,
    ).toBeGreaterThan(0);

    const foreignCursor = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/trips?date=${today}&cursor=${crypto.randomUUID()}`,
      cookies: auth,
    });
    expect(foreignCursor.statusCode).toBe(400);
    expect(foreignCursor.json().code).toBe('VALIDATION_ERROR');

    const ownerList = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/trips?date=${today}`,
      cookies: { [SESSION_COOKIE_NAME]: duenoCookie },
    });
    expect(ownerList.statusCode).toBe(200);
    const vendorList = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/trips?date=${today}`,
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
    });
    expect(vendorList.statusCode).toBe(403);
  }, 120_000);

  it('supports E09-S1 catálogos: audit columns, resolved author, deactivation and open trip intact on PostgreSQL 18', async () => {
    // Autosuficiente: esta prueba corre sola o después de las de E01/E02.
    const existingAdmin = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE lower(username) = 'r.salazar'`,
    );
    if (!existingAdmin.rows[0]) {
      await seedInitialAdmin({
        pool,
        username: 'r.salazar',
        fullName: 'Roberto Salazar',
        password: 'AdminPassword123!',
      });
    }

    // El pedido y el viaje exigen centro de distribución configurado.
    await pool.query(
      `INSERT INTO company_settings (
         id, legal_name, trade_name, address_text, dist_center_lat, dist_center_lng
       )
       VALUES (1, 'Materiales del Bajío SA', 'Matriz Norte', 'Blvd Aeropuerto Km 3.2', 21.10421, -101.62184)
       ON CONFLICT (id) DO UPDATE SET
         dist_center_lat = EXCLUDED.dist_center_lat,
         dist_center_lng = EXCLUDED.dist_center_lng`,
    );

    const ensureUser = async (
      username: string,
      fullName: string,
      role: 'supervisor' | 'vendedor' | 'administrador',
    ): Promise<void> => {
      const existing = await pool.query<{ id: string }>(
        `SELECT id FROM users WHERE lower(username) = lower($1)`,
        [username],
      );
      if (existing.rows[0]) return;
      await pool.query(
        `INSERT INTO users (
           username, full_name, password_hash, role, status, must_change_password
         )
         VALUES ($1, $2, $3, $4, 'active', false)`,
        [username, fullName, await hashPassword('CatalogFinal123!'), role],
      );
    };
    await ensureUser('s.catalogos', 'Sofía Catálogos', 'supervisor');
    await ensureUser('v.catalogos', 'Vendedor Catálogos', 'vendedor');
    await ensureUser('a.catalogos', 'Ana Administradora', 'administrador');

    const login = async (username: string, password: string) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { username, password },
      });
      expect(res.statusCode).toBe(200);
      return parseSetCookieValue(res.headers['set-cookie']);
    };

    const adminCookie = await login('r.salazar', 'AdminPassword123!');
    const supervisorCookie = await login('s.catalogos', 'CatalogFinal123!');
    const vendorCookie = await login('v.catalogos', 'CatalogFinal123!');
    const secondAdminCookie = await login('a.catalogos', 'CatalogFinal123!');
    const adminAuth = { [SESSION_COOKIE_NAME]: adminCookie };
    const supervisorAuth = { [SESSION_COOKIE_NAME]: supervisorCookie };
    const vendorAuth = { [SESSION_COOKIE_NAME]: vendorCookie };
    const secondAdminAuth = { [SESSION_COOKIE_NAME]: secondAdminCookie };

    const adminRow = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE lower(username) = 'r.salazar'`,
    );
    const adminId = adminRow.rows[0]!.id;
    const secondAdminRow = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE lower(username) = 'a.catalogos'`,
    );
    const secondAdminId = secondAdminRow.rows[0]!.id;

    const osrmMockPlan = async (url: string) => {
      const isTrip = url.includes('/trip/v1/driving/');
      const path = url.split('/driving/')[1]!.split('?')[0]!;
      const coordinateCount = path.split(';').length;
      const legCount = isTrip ? coordinateCount : coordinateCount - 1;
      const legs = Array.from({ length: legCount }, () => ({ duration: 600, distance: 9000 }));
      const geometry = {
        type: 'LineString',
        coordinates: [
          [-101.62184, 21.10421],
          [-101.35, 21.3],
          [-101.11, 21.43],
        ],
      };
      if (isTrip) {
        const stopCount = coordinateCount - 1;
        const waypoints = [{ waypoint_index: 0 }];
        for (let index = 0; index < stopCount; index += 1) {
          waypoints.push({ waypoint_index: stopCount - index });
        }
        return new Response(
          JSON.stringify({
            code: 'Ok',
            trips: [{ duration: legCount * 600, distance: legCount * 9000, geometry, legs }],
            waypoints,
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          code: 'Ok',
          routes: [{ duration: legCount * 600, distance: legCount * 9000, geometry, legs }],
          waypoints: Array.from({ length: coordinateCount }, () => ({ distance: 6 })),
        }),
        { status: 200 },
      );
    };
    osrmMockHandler = osrmMockPlan;

    // ---- Alta de unidad, operador y ayudante con su autor resuelto ----
    const unitRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/unidades',
      cookies: adminAuth,
      payload: { code: 'CAT-01', plate: 'JHM-9000-A' },
    });
    expect(unitRes.statusCode, JSON.stringify(unitRes.json())).toBe(201);
    const unit = unitRes.json() as { id: string; code: string; updatedByName: string | null };
    expect(unit).toMatchObject({ code: 'CAT-01', updatedByName: 'Roberto Salazar' });

    const operatorRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/operadores',
      cookies: adminAuth,
      payload: { fullName: 'Catalina Operadora', phone: '477 111 0000' },
    });
    expect(operatorRes.statusCode, JSON.stringify(operatorRes.json())).toBe(201);
    const operator = operatorRes.json() as { id: string; updatedByName: string | null };
    expect(operator.updatedByName).toBe('Roberto Salazar');

    const assistantRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/ayudantes',
      cookies: adminAuth,
      payload: { fullName: 'Ayudante Catálogo' },
    });
    expect(assistantRes.statusCode, JSON.stringify(assistantRes.json())).toBe(201);
    const assistant = assistantRes.json() as { id: string; updatedByName: string | null };
    expect(assistant.updatedByName).toBe('Roberto Salazar');

    // ---- Las cuatro columnas de auditoría en cada alta (E09-REQ-03, 26) ----
    for (const [table, row] of [
      ['units', unit],
      ['operators', operator],
      ['assistants', assistant],
    ] as const) {
      const audit = await pool.query<{
        created_by: string;
        created_at: Date;
        updated_by: string;
        updated_at: Date;
      }>(
        `SELECT created_by, created_at, updated_by, updated_at FROM ${table} WHERE id = $1`,
        [row.id],
      );
      expect(audit.rows[0]!.created_by).toBe(adminId);
      expect(audit.rows[0]!.updated_by).toBe(adminId);
      expect(audit.rows[0]!.created_at).toBeInstanceOf(Date);
      expect(audit.rows[0]!.updated_at).toBeInstanceOf(Date);
    }

    // ---- Orden fijo por SQL y autor resuelto en las tres listas (E09-REQ-01, 26) ----
    const extraUnitRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/unidades',
      cookies: adminAuth,
      payload: { code: 'CAT-00' },
    });
    expect(extraUnitRes.statusCode, JSON.stringify(extraUnitRes.json())).toBe(201);
    const extraUnit = extraUnitRes.json() as { id: string };

    // El índice único real responde 409 en alta y en edición (E09-REQ-06).
    const duplicateUnit = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/unidades',
      cookies: adminAuth,
      payload: { code: 'CAT-01' },
    });
    expect(duplicateUnit.statusCode).toBe(409);
    expect(duplicateUnit.json().code).toBe('UNIT_CODE_TAKEN');

    const duplicateOnEdit = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/unidades/${extraUnit.id}`,
      cookies: adminAuth,
      payload: { code: 'CAT-01' },
    });
    expect(duplicateOnEdit.statusCode).toBe(409);
    expect(duplicateOnEdit.json().code).toBe('UNIT_CODE_TAKEN');

    const extraOperatorRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/operadores',
      cookies: adminAuth,
      payload: { fullName: 'Abel Catálogo' },
    });
    expect(extraOperatorRes.statusCode, JSON.stringify(extraOperatorRes.json())).toBe(201);

    const extraAssistantRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/ayudantes',
      cookies: adminAuth,
      payload: { fullName: 'Abel Ayudante' },
    });
    expect(extraAssistantRes.statusCode, JSON.stringify(extraAssistantRes.json())).toBe(201);

    const ordered = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/catalogos',
      cookies: adminAuth,
    });
    expect(ordered.statusCode).toBe(200);
    const orderedBody = ordered.json() as {
      units: Array<{ id: string; code: string; updatedByName: string | null }>;
      operators: Array<{ fullName: string; updatedByName: string | null }>;
      assistants: Array<{ id: string; fullName: string; updatedByName: string | null }>;
    };
    const unitCodes = orderedBody.units.map((row) => row.code);
    expect(unitCodes).toContain('CAT-00');
    expect(unitCodes).toContain('CAT-01');
    expect(unitCodes.indexOf('CAT-00')).toBeLessThan(unitCodes.indexOf('CAT-01'));
    const operatorNames = orderedBody.operators.map((row) => row.fullName);
    expect(operatorNames).toContain('Abel Catálogo');
    expect(operatorNames).toContain('Catalina Operadora');
    expect(operatorNames.indexOf('Abel Catálogo')).toBeLessThan(
      operatorNames.indexOf('Catalina Operadora'),
    );
    const assistantNames = orderedBody.assistants.map((row) => row.fullName);
    expect(assistantNames).toContain('Abel Ayudante');
    expect(assistantNames).toContain('Ayudante Catálogo');
    expect(assistantNames.indexOf('Abel Ayudante')).toBeLessThan(
      assistantNames.indexOf('Ayudante Catálogo'),
    );
    expect(orderedBody.units.find((row) => row.id === unit.id)!.updatedByName).toBe(
      'Roberto Salazar',
    );
    expect(
      orderedBody.operators.find((row) => row.fullName === 'Catalina Operadora')!.updatedByName,
    ).toBe('Roberto Salazar');
    expect(orderedBody.assistants.find((row) => row.id === assistant.id)!.updatedByName).toBe(
      'Roberto Salazar',
    );

    // ---- Una edición de otro administrador mueve autor y hora (E09-REQ-03, 26) ----
    const editedBySecond = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/unidades/${extraUnit.id}`,
      cookies: secondAdminAuth,
      payload: { plate: 'GTO-0000-Z' },
    });
    expect(editedBySecond.statusCode, JSON.stringify(editedBySecond.json())).toBe(200);
    expect(editedBySecond.json().updatedByName).toBe('Ana Administradora');

    const auditAfterEdit = await pool.query<{
      updated_by: string;
      created_by: string;
      moved: boolean;
    }>(
      `SELECT updated_by, created_by, updated_at > created_at AS moved FROM units WHERE id = $1`,
      [extraUnit.id],
    );
    expect(auditAfterEdit.rows[0]!.updated_by).toBe(secondAdminId);
    expect(auditAfterEdit.rows[0]!.created_by).toBe(adminId);
    expect(auditAfterEdit.rows[0]!.moved).toBe(true);

    // ---- La misma auditoría en operadores y ayudantes (E09-REQ-03, 26) ----
    const editedOperator = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/operadores/${operator.id}`,
      cookies: secondAdminAuth,
      payload: { phone: '477 000 1111' },
    });
    expect(editedOperator.statusCode, JSON.stringify(editedOperator.json())).toBe(200);
    expect(editedOperator.json().updatedByName).toBe('Ana Administradora');

    const editedAssistant = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/ayudantes/${assistant.id}`,
      cookies: secondAdminAuth,
      payload: { fullName: 'Ayudante Catálogo Editado' },
    });
    expect(editedAssistant.statusCode, JSON.stringify(editedAssistant.json())).toBe(200);
    expect(editedAssistant.json().updatedByName).toBe('Ana Administradora');

    for (const [table, id] of [
      ['operators', operator.id],
      ['assistants', assistant.id],
    ] as const) {
      const audit = await pool.query<{ updated_by: string; created_by: string; moved: boolean }>(
        `SELECT updated_by, created_by, updated_at > created_at AS moved FROM ${table} WHERE id = $1`,
        [id],
      );
      expect(audit.rows[0]!.updated_by).toBe(secondAdminId);
      expect(audit.rows[0]!.created_by).toBe(adminId);
      expect(audit.rows[0]!.moved).toBe(true);
    }

    const afterEdits = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/catalogos',
      cookies: adminAuth,
    });
    const editedOperatorRow = (afterEdits.json().operators as Array<{
      id: string;
      updatedByName: string | null;
    }>).find((row) => row.id === operator.id);
    const editedAssistantRow = (afterEdits.json().assistants as Array<{
      id: string;
      updatedByName: string | null;
    }>).find((row) => row.id === assistant.id);
    expect(editedOperatorRow!.updatedByName).toBe('Ana Administradora');
    expect(editedAssistantRow!.updatedByName).toBe('Ana Administradora');

    // ---- Edición con autor y hora, y viaje abierto que usa la fila ----
    const today = getTodayInTimezone('America/Mexico_City');
    const midday = new Date(`${today}T12:00:00-06:00`).toISOString();

    const validation = await app.inject({
      method: 'POST',
      url: '/api/v1/orders/validate-pin',
      cookies: vendorAuth,
      payload: { lat: 21.5, lng: -101.5 },
    });
    expect(validation.statusCode).toBe(200);
    const orderRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: vendorAuth,
      payload: {
        erpFolio: 'CAT-TRIP-1',
        probableDeliveryDate: today,
        customerName: 'Cliente Catálogo',
        deliveryAddressText: 'Calle Catálogo 300',
        contactPhone: '477 555 7788',
        deliveryWindowText: '09:00 a 14:00',
        lat: 21.5,
        lng: -101.5,
        validationId: validation.json().validationId,
      },
    });
    expect(orderRes.statusCode, JSON.stringify(orderRes.json())).toBe(201);
    const orderId = orderRes.json().order.id as string;

    // El envío se materializa al leer el despacho (AD-20).
    const materialize = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: supervisorAuth,
    });
    expect(materialize.statusCode).toBe(200);
    const shipmentRow = await pool.query<{ shipment_id: string }>(
      'SELECT shipment_id FROM orders WHERE id = $1',
      [orderId],
    );
    const shipmentId = shipmentRow.rows[0]!.shipment_id;

    const draftId = crypto.randomUUID();
    const reserved = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/drafts/${draftId}/reservations`,
      cookies: supervisorAuth,
      payload: { shipmentIds: [shipmentId] },
    });
    expect(reserved.statusCode, JSON.stringify(reserved.json())).toBe(200);

    const tripRes = await app.inject({
      method: 'POST',
      url: '/api/v1/dispatch/trips',
      cookies: supervisorAuth,
      payload: {
        draftId,
        departureAt: midday,
        orderMode: 'manual',
        unitId: unit.id,
        operatorId: operator.id,
        assistantIds: [assistant.id],
        stops: [{ clientId: 'e-1', stopType: 'entrega', shipmentIds: [shipmentId] }],
      },
    });
    expect(tripRes.statusCode, JSON.stringify(tripRes.json())).toBe(201);
    const tripId = tripRes.json().trip.id as string;
    const stopsBefore = tripRes.json().stops.length as number;

    const countRows = async () => {
      const trips = await pool.query<{ count: string }>('SELECT count(*)::text AS count FROM trips');
      const stops = await pool.query<{ count: string }>(
        'SELECT count(*)::text AS count FROM trip_stops WHERE trip_id = $1',
        [tripId],
      );
      return { trips: trips.rows[0]!.count, stops: stops.rows[0]!.count };
    };
    const before = await countRows();

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/unidades/${unit.id}`,
      cookies: adminAuth,
      payload: { plate: 'GTO-1111-B', isActive: false },
    });
    expect(patched.statusCode, JSON.stringify(patched.json())).toBe(200);
    expect(patched.json()).toMatchObject({
      id: unit.id,
      code: 'CAT-01',
      plate: 'GTO-1111-B',
      isActive: false,
      updatedByName: 'Roberto Salazar',
    });

    // ---- El viaje y sus paradas quedan intactos y el detalle resuelve la
    // unidad inactiva por id, sin filtro de estado (E09-REQ-25) ----
    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/trips/${tripId}`,
      cookies: supervisorAuth,
    });
    expect(detail.statusCode, JSON.stringify(detail.json())).toBe(200);
    const detailBody = detail.json();
    expect(detailBody.trip.status).toBe('asignado');
    expect(detailBody.crew.unit).toMatchObject({ id: unit.id, code: 'CAT-01', isActive: false });
    expect(detailBody.stops).toHaveLength(stopsBefore);
    expect(await countRows()).toEqual(before);

    // ---- La lectura del despacho deja de ofrecerla y la devuelve al
    // reactivarla (E09-REQ-04, 08, 23, 24) ----
    const dispatchAfter = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/catalogs',
      cookies: supervisorAuth,
    });
    expect(dispatchAfter.statusCode).toBe(200);
    expect(
      dispatchAfter.json().units.some((row: { code: string }) => row.code === 'CAT-01'),
    ).toBe(false);
    expect(
      dispatchAfter
        .json()
        .assistants.some((row: { id: string }) => row.id === assistant.id),
    ).toBe(true);

    const reactivated = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/unidades/${unit.id}`,
      cookies: adminAuth,
      payload: { isActive: true },
    });
    expect(reactivated.statusCode).toBe(200);
    expect(reactivated.json().isActive).toBe(true);

    const dispatchBack = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/catalogs',
      cookies: supervisorAuth,
    });
    expect(
      dispatchBack.json().units.some((row: { code: string }) => row.code === 'CAT-01'),
    ).toBe(true);

    // ---- La lectura de administración conserva la fila y su autor ----
    const adminList = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/catalogos',
      cookies: adminAuth,
    });
    expect(adminList.statusCode).toBe(200);
    const listed = adminList
      .json()
      .units.find((row: { id: string }) => row.id === unit.id) as {
      plate: string;
      updatedByName: string;
    };
    expect(listed.plate).toBe('GTO-1111-B');
    expect(listed.updatedByName).toBe('Roberto Salazar');

    // INV-15: ninguna de las cinco tablas lleva columna de empresa.
    const isolation = await pool.query<{ table_name: string }>(
      `SELECT table_name
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND column_name = 'empresa_id'
         AND table_name IN ('units', 'operators', 'assistants', 'fuel_stations', 'warehouses')`,
    );
    expect(isolation.rows).toHaveLength(0);
  }, 120_000);

  it('supports E09-S2: warehouse pin and minutes frozen in a saved trip on PostgreSQL 18', async () => {
    // Autosuficiente: corre sola o después de E01/E02/E09-S1.
    const existingAdmin = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE lower(username) = 'r.salazar'`,
    );
    if (!existingAdmin.rows[0]) {
      await seedInitialAdmin({
        pool,
        username: 'r.salazar',
        fullName: 'Roberto Salazar',
        password: 'AdminPassword123!',
      });
    }
    await pool.query(
      `INSERT INTO company_settings (
         id, legal_name, trade_name, address_text, dist_center_lat, dist_center_lng
       )
       VALUES (1, 'Materiales del Bajío SA', 'Matriz Norte', 'Blvd Aeropuerto Km 3.2', 21.10421, -101.62184)
       ON CONFLICT (id) DO UPDATE SET
         dist_center_lat = EXCLUDED.dist_center_lat,
         dist_center_lng = EXCLUDED.dist_center_lng`,
    );

    const ensureUser = async (
      username: string,
      fullName: string,
      role: 'supervisor' | 'vendedor' | 'administrador',
    ): Promise<void> => {
      const existing = await pool.query<{ id: string }>(
        `SELECT id FROM users WHERE lower(username) = lower($1)`,
        [username],
      );
      if (existing.rows[0]) return;
      await pool.query(
        `INSERT INTO users (
           username, full_name, password_hash, role, status, must_change_password
         )
         VALUES ($1, $2, $3, $4, 'active', false)`,
        [username, fullName, await hashPassword('CatalogFinal123!'), role],
      );
    };
    await ensureUser('s.almacenes', 'Sofía Almacenes', 'supervisor');
    await ensureUser('v.almacenes', 'Vendedor Almacenes', 'vendedor');

    const login = async (username: string, password: string) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { username, password },
      });
      expect(res.statusCode).toBe(200);
      return parseSetCookieValue(res.headers['set-cookie']);
    };

    const adminCookie = await login('r.salazar', 'AdminPassword123!');
    const supervisorCookie = await login('s.almacenes', 'CatalogFinal123!');
    const vendorCookie = await login('v.almacenes', 'CatalogFinal123!');
    const adminAuth = { [SESSION_COOKIE_NAME]: adminCookie };
    const supervisorAuth = { [SESSION_COOKIE_NAME]: supervisorCookie };
    const vendorAuth = { [SESSION_COOKIE_NAME]: vendorCookie };

    const osrmMockPlan = async (url: string) => {
      const isTrip = url.includes('/trip/v1/driving/');
      const path = url.split('/driving/')[1]!.split('?')[0]!;
      const coordinateCount = path.split(';').length;
      const legCount = isTrip ? coordinateCount : coordinateCount - 1;
      const legs = Array.from({ length: legCount }, () => ({ duration: 600, distance: 9000 }));
      const geometry = {
        type: 'LineString',
        coordinates: [
          [-101.62184, 21.10421],
          [-101.35, 21.3],
          [-101.11, 21.43],
        ],
      };
      if (isTrip) {
        const stopCount = coordinateCount - 1;
        const waypoints = [{ waypoint_index: 0 }];
        for (let index = 0; index < stopCount; index += 1) {
          waypoints.push({ waypoint_index: stopCount - index });
        }
        return new Response(
          JSON.stringify({
            code: 'Ok',
            trips: [{ duration: legCount * 600, distance: legCount * 9000, geometry, legs }],
            waypoints,
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          code: 'Ok',
          routes: [{ duration: legCount * 600, distance: legCount * 9000, geometry, legs }],
          waypoints: Array.from({ length: coordinateCount }, () => ({ distance: 6 })),
        }),
        { status: 200 },
      );
    };
    osrmMockHandler = osrmMockPlan;

    // ---- Alta de gasolinera y almacén con pin y minutos desde la API (E09-REQ-13, 15) ----
    const warehouseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/almacenes',
      cookies: adminAuth,
      payload: {
        name: 'Bodega Cuarenta y Cinco',
        lat: 21.1308,
        lng: -101.6905,
        loadingMinutes: 45,
      },
    });
    expect(warehouseRes.statusCode, JSON.stringify(warehouseRes.json())).toBe(201);
    const warehouse = warehouseRes.json() as {
      id: string;
      name: string;
      lat: number;
      lng: number;
      loadingMinutes: number;
      updatedByName: string | null;
    };
    expect(warehouse).toMatchObject({
      loadingMinutes: 45,
      lat: 21.1308,
      lng: -101.6905,
      updatedByName: 'Roberto Salazar',
    });

    // El alta sin minutos deja que la base aplique 30 (E09-REQ-16).
    const defaultWarehouseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/almacenes',
      cookies: adminAuth,
      payload: { name: 'Bodega Treinta', lat: 21.135, lng: -101.695 },
    });
    expect(defaultWarehouseRes.statusCode, JSON.stringify(defaultWarehouseRes.json())).toBe(201);
    const defaultWarehouse = defaultWarehouseRes.json() as {
      id: string;
      loadingMinutes: number;
    };
    expect(defaultWarehouse.loadingMinutes).toBe(30);
    const defaultWarehouseRow = await pool.query<{ loading_minutes: number }>(
      'SELECT loading_minutes FROM warehouses WHERE id = $1',
      [defaultWarehouse.id],
    );
    expect(defaultWarehouseRow.rows[0]!.loading_minutes).toBe(30);

    const stationRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/gasolineras',
      cookies: adminAuth,
      payload: { name: 'Pemex Carretera Cuarenta y Cinco', lat: 21.1219, lng: -101.6824 },
    });
    expect(stationRes.statusCode, JSON.stringify(stationRes.json())).toBe(201);
    const station = stationRes.json() as { id: string; updatedByName: string | null };
    expect(station.updatedByName).toBe('Roberto Salazar');

    // ---- La lectura del despacho las ofrece al armado (E09-REQ-04, 23; OKR-1) ----
    const dispatchCatalogs = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/catalogs',
      cookies: supervisorAuth,
    });
    expect(dispatchCatalogs.statusCode).toBe(200);
    expect(
      dispatchCatalogs
        .json()
        .warehouses.find((row: { id: string }) => row.id === warehouse.id),
    ).toMatchObject({ loadingMinutes: 45, lat: 21.1308, lng: -101.6905 });
    expect(
      dispatchCatalogs.json().fuelStations.some((row: { id: string }) => row.id === station.id),
    ).toBe(true);

    // ---- Unidad, operador y pedidos para el viaje guardado ----
    const unitRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/unidades',
      cookies: adminAuth,
      payload: { code: 'S2-01' },
    });
    expect(unitRes.statusCode, JSON.stringify(unitRes.json())).toBe(201);
    const unit = unitRes.json() as { id: string };
    const secondUnitRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/unidades',
      cookies: adminAuth,
      payload: { code: 'S2-02' },
    });
    expect(secondUnitRes.statusCode, JSON.stringify(secondUnitRes.json())).toBe(201);
    const secondUnit = secondUnitRes.json() as { id: string };
    const operatorRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/operadores',
      cookies: adminAuth,
      payload: { fullName: 'Operador Almacenes' },
    });
    expect(operatorRes.statusCode, JSON.stringify(operatorRes.json())).toBe(201);
    const operator = operatorRes.json() as { id: string };

    const today = getTodayInTimezone('America/Mexico_City');
    const midday = new Date(`${today}T12:00:00-06:00`).toISOString();

    const createOrder = async (folio: string, coords: { lat: number; lng: number }) => {
      const validation = await app.inject({
        method: 'POST',
        url: '/api/v1/orders/validate-pin',
        cookies: vendorAuth,
        payload: coords,
      });
      expect(validation.statusCode).toBe(200);
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        cookies: vendorAuth,
        payload: {
          erpFolio: folio,
          probableDeliveryDate: today,
          customerName: `Cliente ${folio}`,
          deliveryAddressText: `Calle ${folio} 450`,
          contactPhone: '477 555 9900',
          deliveryWindowText: '09:00 a 14:00',
          lat: coords.lat,
          lng: coords.lng,
          validationId: validation.json().validationId,
        },
      });
      expect(res.statusCode, JSON.stringify(res.json())).toBe(201);
      return res.json().order as { id: string };
    };

    const orderA = await createOrder('CATS2-1', { lat: 21.7711, lng: -101.4411 });
    const orderB = await createOrder('CATS2-2', { lat: 21.7722, lng: -101.4422 });

    const materialize = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: supervisorAuth,
    });
    expect(materialize.statusCode).toBe(200);
    const shipmentFor = async (orderId: string): Promise<string> => {
      const res = await pool.query<{ shipment_id: string }>(
        'SELECT shipment_id FROM orders WHERE id = $1',
        [orderId],
      );
      return res.rows[0]!.shipment_id;
    };
    const shipmentA = await shipmentFor(orderA.id);
    const shipmentB = await shipmentFor(orderB.id);

    const draftId = crypto.randomUUID();
    const reserved = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/drafts/${draftId}/reservations`,
      cookies: supervisorAuth,
      payload: { shipmentIds: [shipmentA, shipmentB] },
    });
    expect(reserved.statusCode, JSON.stringify(reserved.json())).toBe(200);

    const tripRes = await app.inject({
      method: 'POST',
      url: '/api/v1/dispatch/trips',
      cookies: supervisorAuth,
      payload: {
        draftId,
        departureAt: midday,
        orderMode: 'manual',
        unitId: unit.id,
        operatorId: operator.id,
        stops: [
          { clientId: 's-a', stopType: 'entrega', shipmentIds: [shipmentA] },
          { clientId: 's-wh', stopType: 'almacen', warehouseId: warehouse.id },
          { clientId: 's-gas', stopType: 'gasolinera', fuelStationId: station.id },
          { clientId: 's-b', stopType: 'entrega', shipmentIds: [shipmentB] },
        ],
      },
    });
    expect(tripRes.statusCode, JSON.stringify(tripRes.json())).toBe(201);
    const tripId = tripRes.json().trip.id as string;

    interface StoredStop {
      stopType: string;
      warehouseId: string | null;
      fuelStationId: string | null;
      lat: number | null;
      lng: number | null;
      serviceMinutes: number;
      label: string | null;
    }
    const warehouseStop = (stops: StoredStop[]) =>
      stops.find((stop) => stop.stopType === 'almacen')!;
    const fuelStationStop = (stops: StoredStop[]) =>
      stops.find((stop) => stop.stopType === 'gasolinera')!;

    const savedWarehouseStop = warehouseStop(tripRes.json().stops as StoredStop[]);
    expect(savedWarehouseStop).toMatchObject({
      warehouseId: warehouse.id,
      lat: 21.1308,
      lng: -101.6905,
      serviceMinutes: 45,
    });
    expect(savedWarehouseStop.label).toContain('Bodega Cuarenta y Cinco');

    const savedFuelStop = fuelStationStop(tripRes.json().stops as StoredStop[]);
    expect(savedFuelStop).toMatchObject({
      fuelStationId: station.id,
      lat: 21.1219,
      lng: -101.6824,
      // La gasolinera suma 0 minutos por diseño (AD-27): el optimismo declarado.
      serviceMinutes: 0,
    });
    expect(savedFuelStop.label).toContain('Pemex Carretera Cuarenta y Cinco');

    // ---- Editar el almacén no mueve la parada guardada (E09-REQ-18) ----
    const editedWarehouse = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/almacenes/${warehouse.id}`,
      cookies: adminAuth,
      payload: { lat: 21.1401, lng: -101.7002, loadingMinutes: 60 },
    });
    expect(editedWarehouse.statusCode, JSON.stringify(editedWarehouse.json())).toBe(200);
    expect(editedWarehouse.json()).toMatchObject({
      loadingMinutes: 60,
      lat: 21.1401,
      lng: -101.7002,
      updatedByName: 'Roberto Salazar',
    });

    const detailAfterEdit = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/trips/${tripId}`,
      cookies: supervisorAuth,
    });
    expect(detailAfterEdit.statusCode).toBe(200);
    expect(warehouseStop(detailAfterEdit.json().stops as StoredStop[])).toMatchObject({
      warehouseId: warehouse.id,
      lat: 21.1308,
      lng: -101.6905,
      serviceMinutes: 45,
    });

    const storedStops = await pool.query<{
      lat: string;
      lng: string;
      service_minutes: number;
    }>(
      `SELECT lat, lng, service_minutes
       FROM trip_stops
       WHERE trip_id = $1 AND stop_type = 'almacen'`,
      [tripId],
    );
    expect(Number(storedStops.rows[0]!.lat)).toBe(21.1308);
    expect(Number(storedStops.rows[0]!.lng)).toBe(-101.6905);
    expect(storedStops.rows[0]!.service_minutes).toBe(45);

    // ---- La gasolinera se edita y se desactiva: la parada guardada manda ----
    const editedStation = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/gasolineras/${station.id}`,
      cookies: adminAuth,
      payload: { name: 'Pemex Renombrada', lat: 21.098812, lng: -101.6743 },
    });
    expect(editedStation.statusCode, JSON.stringify(editedStation.json())).toBe(200);

    const deactivatedStation = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/gasolineras/${station.id}`,
      cookies: adminAuth,
      payload: { isActive: false },
    });
    expect(deactivatedStation.statusCode, JSON.stringify(deactivatedStation.json())).toBe(200);

    // ---- Concluir una cancelación recalcula con los valores congelados ----
    const cancellation = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${orderB.id}/request-cancellation`,
      cookies: vendorAuth,
      payload: { reason: 'El cliente canceló' },
    });
    expect(cancellation.statusCode, JSON.stringify(cancellation.json())).toBe(200);

    const board = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/board',
      cookies: supervisorAuth,
    });
    expect(board.statusCode).toBe(200);
    expect(
      board
        .json()
        .pendingCancellations.some(
          (notice: { orderId: string; tripId: string }) =>
            notice.orderId === orderB.id && notice.tripId === tripId,
        ),
    ).toBe(true);

    const concluded = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${tripId}/conclude-cancellation`,
      cookies: supervisorAuth,
      payload: { orderId: orderB.id },
    });
    expect(concluded.statusCode, JSON.stringify(concluded.json())).toBe(200);
    const concludedBody = concluded.json() as {
      trip: { status: string };
      stops: StoredStop[];
    };
    expect(concludedBody.trip.status).toBe('asignado');
    expect(concludedBody.stops).toHaveLength(3);
    expect(warehouseStop(concludedBody.stops)).toMatchObject({
      warehouseId: warehouse.id,
      lat: 21.1308,
      lng: -101.6905,
      serviceMinutes: 45,
    });
    expect(fuelStationStop(concludedBody.stops)).toMatchObject({
      fuelStationId: station.id,
      lat: 21.1219,
      lng: -101.6824,
      serviceMinutes: 0,
    });
    expect(fuelStationStop(concludedBody.stops).label).toContain('Pemex Carretera Cuarenta y Cinco');

    const versions = await pool.query<{ version: number; is_current: boolean }>(
      `SELECT version, is_current FROM trip_planned_routes WHERE trip_id = $1 ORDER BY version`,
      [tripId],
    );
    expect(
      versions.rows.map((row) => ({ version: row.version, isCurrent: row.is_current })),
    ).toEqual([
      { version: 1, isCurrent: false },
      { version: 2, isCurrent: true },
    ]);
    expect(
      (await pool.query<{ service_minutes: number; lat: string }>(
        `SELECT service_minutes, lat FROM trip_stops
         WHERE trip_id = $1 AND stop_type = 'almacen'`,
        [tripId],
      )).rows[0]!,
    ).toMatchObject({ service_minutes: 45 });

    const cancelledOrder = await pool.query<{ status: string }>(
      'SELECT status FROM orders WHERE id = $1',
      [orderB.id],
    );
    expect(cancelledOrder.rows[0]!.status).toBe('cancelado');

    // ---- Un viaje nuevo sí suma los minutos vigentes (E09-REQ-17; OKR-1) ----
    const orderC = await createOrder('CATS2-3', { lat: 21.7733, lng: -101.4433 });
    const materializeC = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: supervisorAuth,
    });
    expect(materializeC.statusCode).toBe(200);
    const shipmentC = await shipmentFor(orderC.id);
    const secondDraft = crypto.randomUUID();
    const reservedC = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/drafts/${secondDraft}/reservations`,
      cookies: supervisorAuth,
      payload: { shipmentIds: [shipmentC] },
    });
    expect(reservedC.statusCode, JSON.stringify(reservedC.json())).toBe(200);
    const nextTrip = await app.inject({
      method: 'POST',
      url: '/api/v1/dispatch/trips',
      cookies: supervisorAuth,
      payload: {
        draftId: secondDraft,
        departureAt: midday,
        orderMode: 'manual',
        unitId: secondUnit.id,
        operatorId: operator.id,
        confirmOperatorBusy: true,
        stops: [
          { clientId: 's-c', stopType: 'entrega', shipmentIds: [shipmentC] },
          { clientId: 's-wh', stopType: 'almacen', warehouseId: warehouse.id },
        ],
      },
    });
    expect(nextTrip.statusCode, JSON.stringify(nextTrip.json())).toBe(201);
    expect(warehouseStop(nextTrip.json().stops as StoredStop[])).toMatchObject({
      lat: 21.1401,
      lng: -101.7002,
      serviceMinutes: 60,
    });

    // ---- Desactivar el almacén lo saca de la lectura del despacho (E09-REQ-04) ----
    const deactivatedWarehouse = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/almacenes/${warehouse.id}`,
      cookies: adminAuth,
      payload: { isActive: false },
    });
    expect(deactivatedWarehouse.statusCode, JSON.stringify(deactivatedWarehouse.json())).toBe(200);
    expect(deactivatedWarehouse.json().isActive).toBe(false);
    expect(
      (
        await pool.query<{ is_active: boolean }>(
          'SELECT is_active FROM warehouses WHERE id = $1',
          [warehouse.id],
        )
      ).rows[0]!.is_active,
    ).toBe(false);

    const dispatchAfterWarehouseOff = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/catalogs',
      cookies: supervisorAuth,
    });
    expect(dispatchAfterWarehouseOff.statusCode).toBe(200);
    expect(
      dispatchAfterWarehouseOff
        .json()
        .warehouses.some((row: { id: string }) => row.id === warehouse.id),
    ).toBe(false);
  }, 120_000);

  it('supports E09-S3: dispatch parameters drive the plan and the reservation expiry on PostgreSQL 18', async () => {
    // Autosuficiente: corre sola o después de E01/E02/E09-S1/S2.
    const existingAdmin = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE lower(username) = 'r.salazar'`,
    );
    if (!existingAdmin.rows[0]) {
      await seedInitialAdmin({
        pool,
        username: 'r.salazar',
        fullName: 'Roberto Salazar',
        password: 'AdminPassword123!',
      });
    }

    const ensureUser = async (
      username: string,
      fullName: string,
      role: 'supervisor' | 'vendedor' | 'administrador',
    ): Promise<void> => {
      const existing = await pool.query<{ id: string }>(
        `SELECT id FROM users WHERE lower(username) = lower($1)`,
        [username],
      );
      if (existing.rows[0]) return;
      await pool.query(
        `INSERT INTO users (
           username, full_name, password_hash, role, status, must_change_password
         )
         VALUES ($1, $2, $3, $4, 'active', false)`,
        [username, fullName, await hashPassword('ParametrosFinal123!'), role],
      );
    };
    await ensureUser('s.parametros', 'Sofía Parámetros', 'supervisor');
    await ensureUser('v.parametros', 'Vendedor Parámetros', 'vendedor');

    const login = async (username: string, password: string) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { username, password },
      });
      expect(res.statusCode).toBe(200);
      return parseSetCookieValue(res.headers['set-cookie']);
    };

    const adminCookie = await login('r.salazar', 'AdminPassword123!');
    const supervisorCookie = await login('s.parametros', 'ParametrosFinal123!');
    const vendorCookie = await login('v.parametros', 'ParametrosFinal123!');
    const adminAuth = { [SESSION_COOKIE_NAME]: adminCookie };
    const supervisorAuth = { [SESSION_COOKIE_NAME]: supervisorCookie };
    const vendorAuth = { [SESSION_COOKIE_NAME]: vendorCookie };

    const adminRow = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE lower(username) = 'r.salazar'`,
    );
    const adminId = adminRow.rows[0]!.id;

    const osrmMockPlan = async (url: string) => {
      const isTrip = url.includes('/trip/v1/driving/');
      const path = url.split('/driving/')[1]!.split('?')[0]!;
      const coordinateCount = path.split(';').length;
      const legCount = isTrip ? coordinateCount : coordinateCount - 1;
      const legs = Array.from({ length: legCount }, () => ({ duration: 600, distance: 9000 }));
      const geometry = {
        type: 'LineString',
        coordinates: [
          [-101.62184, 21.10421],
          [-101.35, 21.3],
          [-101.11, 21.43],
        ],
      };
      if (isTrip) {
        const stopCount = coordinateCount - 1;
        const waypoints = [{ waypoint_index: 0 }];
        for (let index = 0; index < stopCount; index += 1) {
          waypoints.push({ waypoint_index: stopCount - index });
        }
        return new Response(
          JSON.stringify({
            code: 'Ok',
            trips: [{ duration: legCount * 600, distance: legCount * 9000, geometry, legs }],
            waypoints,
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          code: 'Ok',
          routes: [{ duration: legCount * 600, distance: legCount * 9000, geometry, legs }],
          waypoints: Array.from({ length: coordinateCount }, () => ({ distance: 6 })),
        }),
        { status: 200 },
      );
    };
    osrmMockHandler = osrmMockPlan;

    const settingsRow = async () =>
      (
        await pool.query<{
          stop_service_minutes: number;
          dispatch_reservation_minutes: number;
          dispatch_settings_updated_by: string | null;
          dispatch_settings_updated_at: Date | null;
        }>(
          `SELECT stop_service_minutes,
                  dispatch_reservation_minutes,
                  dispatch_settings_updated_by,
                  dispatch_settings_updated_at
           FROM company_settings
           WHERE id = 1`,
        )
      ).rows[0];

    // Estado previo de la fila única: se restituye entera al final, con o sin
    // fallo, para no dejar la empresa vacía a las pruebas siguientes.
    const companySnapshot = (
      await pool.query<Record<string, unknown>>('SELECT * FROM company_settings WHERE id = 1')
    ).rows[0];
    const restoreCompany = async () => {
      if (!companySnapshot) {
        await pool.query('DELETE FROM company_settings WHERE id = 1');
        return;
      }
      const columns = Object.keys(companySnapshot);
      const assignments = columns
        .filter((column) => column !== 'id')
        .map((column) => `${column} = EXCLUDED.${column}`)
        .join(', ');
      await pool.query(
        `INSERT INTO company_settings (${columns.join(', ')})
         VALUES (${columns.map((_, index) => `$${index + 1}`).join(', ')})
         ON CONFLICT (id) DO UPDATE SET ${assignments}`,
        columns.map((column) => companySnapshot[column]),
      );
    };

    try {
      // ---- Sin fila de empresa, el PUT la crea con los valores y el autor ----
      await pool.query('DELETE FROM company_settings WHERE id = 1');
      expect(await settingsRow()).toBeUndefined();

      const created = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/catalogos/parametros',
        cookies: adminAuth,
        payload: { stopServiceMinutes: 20, dispatchReservationMinutes: 30 },
      });
      expect(created.statusCode, JSON.stringify(created.json())).toBe(200);
      expect(created.json()).toMatchObject({
        stopServiceMinutes: 20,
        dispatchReservationMinutes: 30,
        updatedByName: 'Roberto Salazar',
      });

      const createdRow = await settingsRow();
      expect(createdRow).toMatchObject({
        stop_service_minutes: 20,
        dispatch_reservation_minutes: 30,
        dispatch_settings_updated_by: adminId,
      });
      expect(createdRow!.dispatch_settings_updated_at).toBeInstanceOf(Date);
      const createdAuditAt = createdRow!.dispatch_settings_updated_at!.getTime();

      // ---- Los valores inválidos no escriben (E09-REQ-19, 20) ----
      for (const payload of [
        { stopServiceMinutes: 0, dispatchReservationMinutes: 30 },
        { stopServiceMinutes: 241, dispatchReservationMinutes: 30 },
        { stopServiceMinutes: 15.5, dispatchReservationMinutes: 30 },
        { stopServiceMinutes: 20, dispatchReservationMinutes: 241 },
      ]) {
        const invalid = await app.inject({
          method: 'PUT',
          url: '/api/v1/admin/catalogos/parametros',
          cookies: adminAuth,
          payload,
        });
        expect(invalid.statusCode, JSON.stringify(invalid.json())).toBe(400);
        expect(invalid.json().code).toBe('VALIDATION_ERROR');
      }
      expect(await settingsRow()).toMatchObject({
        stop_service_minutes: 20,
        dispatch_reservation_minutes: 30,
        dispatch_settings_updated_by: adminId,
      });

      // El centro de distribución se configura para poder armar el viaje.
      await pool.query(
        `UPDATE company_settings
         SET dist_center_lat = 21.10421, dist_center_lng = -101.62184
         WHERE id = 1`,
      );

      // ---- Con autor previo, guardar los mismos valores no mueve el pie ----
      const sameValues = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/catalogos/parametros',
        cookies: adminAuth,
        payload: { stopServiceMinutes: 20, dispatchReservationMinutes: 30 },
      });
      expect(sameValues.statusCode, JSON.stringify(sameValues.json())).toBe(200);
      expect(sameValues.json()).toMatchObject({
        stopServiceMinutes: 20,
        dispatchReservationMinutes: 30,
        updatedByName: 'Roberto Salazar',
      });
      expect((await settingsRow())!.dispatch_settings_updated_at!.getTime()).toBe(createdAuditAt);

      // ---- El despacho lee el valor vigente en la misma llamada ----
      const dispatchWithParams = await app.inject({
        method: 'GET',
        url: '/api/v1/dispatch/catalogs',
        cookies: supervisorAuth,
      });
      expect(dispatchWithParams.statusCode).toBe(200);
      expect(dispatchWithParams.json().settings).toEqual({
        stopServiceMinutes: 20,
        dispatchReservationMinutes: 30,
      });

      // ---- Catálogo y pedidos para el viaje ----
      const unitRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/catalogos/unidades',
        cookies: adminAuth,
        payload: { code: 'S3-01' },
      });
      expect(unitRes.statusCode, JSON.stringify(unitRes.json())).toBe(201);
      const unit = unitRes.json() as { id: string };
      const operatorRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/catalogos/operadores',
        cookies: adminAuth,
        payload: { fullName: 'Operador Parámetros' },
      });
      expect(operatorRes.statusCode, JSON.stringify(operatorRes.json())).toBe(201);
      const operator = operatorRes.json() as { id: string };

      const today = getTodayInTimezone('America/Mexico_City');
      const midday = new Date(`${today}T12:00:00-06:00`).toISOString();

      const createOrder = async (folio: string, coords: { lat: number; lng: number }) => {
        const validation = await app.inject({
          method: 'POST',
          url: '/api/v1/orders/validate-pin',
          cookies: vendorAuth,
          payload: coords,
        });
        expect(validation.statusCode, JSON.stringify(validation.json())).toBe(200);
        const res = await app.inject({
          method: 'POST',
          url: '/api/v1/orders',
          cookies: vendorAuth,
          payload: {
            erpFolio: folio,
            probableDeliveryDate: today,
            customerName: `Cliente ${folio}`,
            deliveryAddressText: `Calle ${folio} 700`,
            contactPhone: '477 555 3131',
            deliveryWindowText: '09:00 a 14:00',
            lat: coords.lat,
            lng: coords.lng,
            validationId: validation.json().validationId,
          },
        });
        expect(res.statusCode, JSON.stringify(res.json())).toBe(201);
        return res.json().order as { id: string };
      };

      const orderA = await createOrder('CATP-1', { lat: 21.7811, lng: -101.4511 });
      const orderB = await createOrder('CATP-2', { lat: 21.7822, lng: -101.4522 });

      const materialize = await app.inject({
        method: 'GET',
        url: '/api/v1/dispatch/shipments',
        cookies: supervisorAuth,
      });
      expect(materialize.statusCode, JSON.stringify(materialize.json())).toBe(200);
      const shipmentFor = async (orderId: string): Promise<string> => {
        const res = await pool.query<{ shipment_id: string }>(
          'SELECT shipment_id FROM orders WHERE id = $1',
          [orderId],
        );
        return res.rows[0]!.shipment_id;
      };
      const shipmentA = await shipmentFor(orderA.id);
      const shipmentB = await shipmentFor(orderB.id);

      // ---- El viaje con dos entregas suma 2 × 20 minutos sobre OSRM (E09-REQ-22) ----
      const draftId = crypto.randomUUID();
      const reserved = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/drafts/${draftId}/reservations`,
        cookies: supervisorAuth,
        payload: { shipmentIds: [shipmentA, shipmentB] },
      });
      expect(reserved.statusCode, JSON.stringify(reserved.json())).toBe(200);

      const tripRes = await app.inject({
        method: 'POST',
        url: '/api/v1/dispatch/trips',
        cookies: supervisorAuth,
        payload: {
          draftId,
          departureAt: midday,
          orderMode: 'manual',
          unitId: unit.id,
          operatorId: operator.id,
          stops: [
            { clientId: 'p-a', stopType: 'entrega', shipmentIds: [shipmentA] },
            { clientId: 'p-b', stopType: 'entrega', shipmentIds: [shipmentB] },
          ],
        },
      });
      expect(tripRes.statusCode, JSON.stringify(tripRes.json())).toBe(201);
      const savedTrip = tripRes.json() as {
        trip: { id: string; totalDurationSeconds: number; plannedReturnAt: string };
        stops: Array<{ stopType: string; serviceMinutes: number; etaAt: string }>;
        plannedRoute: { serviceSeconds: number; totalDurationSeconds: number; computedAt: string };
      };
      const tripId = savedTrip.trip.id;
      const deliveries = savedTrip.stops.filter((stop) => stop.stopType === 'entrega');
      expect(deliveries).toHaveLength(2);
      expect(deliveries.map((stop) => stop.serviceMinutes)).toEqual([20, 20]);
      const osrmSeconds = 3 * 600; // salida → entrega → entrega → centro
      const serviceSeconds = 40 * 60; // 2 × 20 minutos de servicio
      expect(savedTrip.plannedRoute.serviceSeconds).toBe(serviceSeconds);
      expect(savedTrip.plannedRoute.totalDurationSeconds).toBe(osrmSeconds + serviceSeconds);
      expect(savedTrip.trip.totalDurationSeconds).toBe(osrmSeconds + serviceSeconds);
      expect(savedTrip.trip.plannedReturnAt).toBe(
        new Date(new Date(midday).getTime() + (osrmSeconds + serviceSeconds) * 1000).toISOString(),
      );
      const savedEtas = savedTrip.stops.map((stop) => stop.etaAt);
      const savedComputedAt = savedTrip.plannedRoute.computedAt;

      // ---- El plazo de 30 minutos vence la reserva de un envío nuevo ----
      const orderC = await createOrder('CATP-3', { lat: 21.7833, lng: -101.4533 });
      const materializeC = await app.inject({
        method: 'GET',
        url: '/api/v1/dispatch/shipments',
        cookies: supervisorAuth,
      });
      expect(materializeC.statusCode).toBe(200);
      const shipmentC = await shipmentFor(orderC.id);
      const expiryDraft = crypto.randomUUID();
      const reservedC = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/drafts/${expiryDraft}/reservations`,
        cookies: supervisorAuth,
        payload: { shipmentIds: [shipmentC] },
      });
      expect(reservedC.statusCode, JSON.stringify(reservedC.json())).toBe(200);
      const reservation = reservedC.json().reservations[0] as {
        reservedAt: string;
        expiresAt: string;
      };
      expect(
        (new Date(reservation.expiresAt).getTime() - new Date(reservation.reservedAt).getTime()) /
          1000,
      ).toBe(30 * 60);
      const storedExpiry = await pool.query<{ seconds: number }>(
        `SELECT EXTRACT(EPOCH FROM (expires_at - last_action_at))::int AS seconds
         FROM dispatch_reservations
         WHERE shipment_id = $1 AND released_at IS NULL`,
        [shipmentC],
      );
      expect(storedExpiry.rows[0]!.seconds).toBe(30 * 60);
      await app.inject({
        method: 'DELETE',
        url: `/api/v1/dispatch/drafts/${expiryDraft}/reservations`,
        cookies: supervisorAuth,
      });

      // ---- Mover los parámetros no toca el viaje ya guardado (E09-REQ-22) ----
      const changed = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/catalogos/parametros',
        cookies: adminAuth,
        payload: { stopServiceMinutes: 45, dispatchReservationMinutes: 60 },
      });
      expect(changed.statusCode, JSON.stringify(changed.json())).toBe(200);
      expect(changed.json()).toMatchObject({
        stopServiceMinutes: 45,
        dispatchReservationMinutes: 60,
        updatedByName: 'Roberto Salazar',
      });
      const movedRow = await settingsRow();
      expect(movedRow).toMatchObject({
        stop_service_minutes: 45,
        dispatch_reservation_minutes: 60,
        dispatch_settings_updated_by: adminId,
      });
      expect(movedRow!.dispatch_settings_updated_at!.getTime()).toBeGreaterThan(createdAuditAt);

      const detailAfterChange = await app.inject({
        method: 'GET',
        url: `/api/v1/dispatch/trips/${tripId}`,
        cookies: supervisorAuth,
      });
      expect(detailAfterChange.statusCode, JSON.stringify(detailAfterChange.json())).toBe(200);
      const unchanged = detailAfterChange.json() as {
        trip: { totalDurationSeconds: number };
        stops: Array<{ serviceMinutes: number; etaAt: string }>;
        plannedRoute: { serviceSeconds: number; totalDurationSeconds: number; computedAt: string };
      };
      expect(unchanged.stops.map((stop) => stop.serviceMinutes)).toEqual(
        savedTrip.stops.map((stop) => stop.serviceMinutes),
      );
      expect(unchanged.stops.map((stop) => stop.etaAt)).toEqual(savedEtas);
      expect(unchanged.plannedRoute.serviceSeconds).toBe(serviceSeconds);
      expect(unchanged.plannedRoute.totalDurationSeconds).toBe(osrmSeconds + serviceSeconds);
      expect(unchanged.plannedRoute.computedAt).toBe(savedComputedAt);
      expect(unchanged.trip.totalDurationSeconds).toBe(osrmSeconds + serviceSeconds);

      const storedStops = await pool.query<{ service_minutes: number }>(
        `SELECT service_minutes FROM trip_stops WHERE trip_id = $1 ORDER BY sequence`,
        [tripId],
      );
      expect(storedStops.rows.map((row) => row.service_minutes)).toEqual([20, 20]);

      // ---- BUG-01/02: la conclusión de una cancelación no absorbe el parámetro ----
      const cancelRequest = await app.inject({
        method: 'POST',
        url: `/api/v1/orders/${orderA.id}/request-cancellation`,
        cookies: vendorAuth,
        payload: { reason: 'Prueba de costura' },
      });
      expect(cancelRequest.statusCode, JSON.stringify(cancelRequest.json())).toBe(200);
      const concludedTrip = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/trips/${tripId}/conclude-cancellation`,
        cookies: supervisorAuth,
        payload: { orderId: orderA.id, reason: 'Prueba de costura' },
      });
      expect(concludedTrip.statusCode, JSON.stringify(concludedTrip.json())).toBe(200);
      const afterCancellation = concludedTrip.json() as {
        trip: { status: string; totalDurationSeconds: number; plannedReturnAt: string };
        stops: Array<{ stopType: string; serviceMinutes: number }>;
        plannedRoute: { serviceSeconds: number; totalDurationSeconds: number };
      };
      expect(afterCancellation.trip.status).toBe('asignado');
      expect(afterCancellation.stops).toHaveLength(1);
      expect(afterCancellation.stops[0]).toMatchObject({ stopType: 'entrega', serviceMinutes: 20 });
      const remainingOsrmSeconds = 2 * 600; // salida → entrega → centro
      expect(afterCancellation.plannedRoute.serviceSeconds).toBe(20 * 60);
      expect(afterCancellation.plannedRoute.totalDurationSeconds).toBe(
        remainingOsrmSeconds + 20 * 60,
      );
      expect(afterCancellation.trip.totalDurationSeconds).toBe(remainingOsrmSeconds + 20 * 60);
      expect(afterCancellation.trip.plannedReturnAt).toBe(
        new Date(new Date(midday).getTime() + (remainingOsrmSeconds + 20 * 60) * 1000).toISOString(),
      );
      const routeVersions = await pool.query<{
        version: number;
        is_current: boolean;
        service_seconds: number;
      }>(
        `SELECT version, is_current, service_seconds
         FROM trip_planned_routes
         WHERE trip_id = $1
         ORDER BY version`,
        [tripId],
      );
      expect(
        routeVersions.rows.map((row) => ({
          version: row.version,
          isCurrent: row.is_current,
          serviceSeconds: row.service_seconds,
        })),
      ).toEqual([
        { version: 1, isCurrent: false, serviceSeconds: 40 * 60 },
        { version: 2, isCurrent: true, serviceSeconds: 20 * 60 },
      ]);
      const remainingStops = await pool.query<{ service_minutes: number }>(
        `SELECT service_minutes FROM trip_stops WHERE trip_id = $1 ORDER BY sequence`,
        [tripId],
      );
      expect(remainingStops.rows.map((row) => row.service_minutes)).toEqual([20]);

      // INV-15: `company_settings` conserva exactamente sus columnas, sin
      // `empresa_id` ni ninguna otra llave de empresa. Los seis parámetros del
      // seguimiento llegan con E05 (`AD-39`) y su par de auditoría con la
      // migración aditiva de E09-S4, que no duplica el `updated_by` genérico.
      const companyColumns = await pool.query<{ column_name: string }>(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'company_settings'`,
      );
      expect(companyColumns.rows.map((row) => row.column_name).sort()).toEqual([
        'address_text',
        'corralon_expected_arrival',
        'corralon_tolerance_minutes',
        'dispatch_reservation_minutes',
        'dispatch_settings_updated_at',
        'dispatch_settings_updated_by',
        'dist_center_lat',
        'dist_center_lng',
        'dist_center_updated_at',
        'dist_center_updated_by',
        'id',
        'legal_name',
        'phone',
        'rfc',
        'stop_service_minutes',
        'telemetry_corridor_width_m',
        'telemetry_settings_updated_at',
        'telemetry_settings_updated_by',
        'telemetry_stop_radius_m',
        'trade_name',
        'updated_at',
        'updated_by',
        'verdict_min_coverage',
        'verdict_reconciliation_hours',
      ]);
    } finally {
      await restoreCompany();
    }
  }, 120_000);

  /* ------------------------------------------------------------------ *
   * E09-S4 — Corralón y parámetros del seguimiento (REQ-01..06, AD-39)
   * ------------------------------------------------------------------ */

  it('supports E09-S4: corralón y parámetros del seguimiento con autor y hora (REQ-01..06)', async () => {
    // Autosuficiente: corre sola o después de E01/E02/E09-S1..S3.
    const TZ_E09 = 'America/Mexico_City';
    const existingAdmin = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE lower(username) = 'r.salazar'`,
    );
    if (!existingAdmin.rows[0]) {
      await seedInitialAdmin({
        pool,
        username: 'r.salazar',
        fullName: 'Roberto Salazar',
        password: 'AdminPassword123!',
      });
    }

    const ensureUser = async (
      username: string,
      fullName: string,
      role: 'supervisor' | 'dueno' | 'administrador',
    ): Promise<void> => {
      const existing = await pool.query<{ id: string }>(
        `SELECT id FROM users WHERE lower(username) = lower($1)`,
        [username],
      );
      if (existing.rows[0]) return;
      await pool.query(
        `INSERT INTO users (
           username, full_name, password_hash, role, status, must_change_password
         )
         VALUES ($1, $2, $3, $4, 'active', false)`,
        [username, fullName, await hashPassword('Seguimiento123!'), role],
      );
    };
    await ensureUser('s.corralon', 'Sofía Corralón', 'supervisor');
    await ensureUser('d.corralon', 'Dueña Corralón', 'dueno');

    const login = async (username: string, password: string) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { username, password },
      });
      expect(res.statusCode, JSON.stringify(res.json())).toBe(200);
      return parseSetCookieValue(res.headers['set-cookie']);
    };

    const adminAuth = {
      [SESSION_COOKIE_NAME]: await login('r.salazar', 'AdminPassword123!'),
    };
    const supervisorAuth = {
      [SESSION_COOKIE_NAME]: await login('s.corralon', 'Seguimiento123!'),
    };
    const ownerAuth = {
      [SESSION_COOKIE_NAME]: await login('d.corralon', 'Seguimiento123!'),
    };
    const adminId = (
      await pool.query<{ id: string }>(
        `SELECT id FROM users WHERE lower(username) = 'r.salazar'`,
      )
    ).rows[0]!.id;

    const companySnapshot = (
      await pool.query<Record<string, unknown>>('SELECT * FROM company_settings WHERE id = 1')
    ).rows[0];
    const restoreCompany = async () => {
      if (!companySnapshot) {
        await pool.query('DELETE FROM company_settings WHERE id = 1');
        return;
      }
      const columns = Object.keys(companySnapshot);
      const assignments = columns
        .filter((column) => column !== 'id')
        .map((column) => `${column} = EXCLUDED.${column}`)
        .join(', ');
      await pool.query(
        `INSERT INTO company_settings (${columns.join(', ')})
         VALUES (${columns.map((_, index) => `$${index + 1}`).join(', ')})
         ON CONFLICT (id) DO UPDATE SET ${assignments}`,
        columns.map((column) => companySnapshot[column]),
      );
    };

    const center = { lat: 21.10421, lng: -101.62184 };
    const corralonRows = () =>
      pool.query<{
        id: string;
        name: string;
        lat: string;
        lng: string;
        radius_m: number;
        is_active: boolean;
        created_by: string | null;
        updated_by: string | null;
        updated_at: Date;
      }>(
        `SELECT id, name, lat, lng, radius_m, is_active, created_by, updated_by, updated_at
           FROM geofences
          WHERE kind = 'corralon'
          ORDER BY created_at`,
      );
    const saveCenter = (lat: number, lng: number) =>
      app.inject({
        method: 'PUT',
        url: '/api/v1/admin/company',
        cookies: adminAuth,
        payload: {
          legalName: 'Materiales del Bajío SA',
          tradeName: 'Matriz Norte',
          addressText: 'Blvd Aeropuerto Km 3.2',
          distCenterLat: lat,
          distCenterLng: lng,
        },
      });

    const unitIds: string[] = [];
    /** La unidad de la evidencia no se borra: `geofence_events` es append-only. */
    const retiredUnitIds: string[] = [];
    const operatorIds: string[] = [];
    let closedTripId: string | null = null;
    let evalTripId: string | null = null;

    // La prueba borra y recrea corralones y abre avisos: se fotografía lo que
    // había para devolverlo tal cual y no tocar lo ajeno.
    const corralonSnapshot = (
      await pool.query<Record<string, unknown>>(
        `SELECT * FROM geofences WHERE kind = 'corralon' ORDER BY created_at`,
      )
    ).rows;
    const restoreCorralones = async () => {
      await pool.query(`DELETE FROM geofences WHERE kind = 'corralon'`);
      for (const row of corralonSnapshot) {
        const columns = Object.keys(row);
        await pool.query(
          `INSERT INTO geofences (${columns.join(', ')})
           VALUES (${columns.map((_, index) => `$${index + 1}`).join(', ')})`,
          columns.map((column) => row[column]),
        );
      }
    };
    const alertsBefore = new Set(
      (await pool.query<{ id: string }>(`SELECT id FROM alerts`)).rows.map((row) => row.id),
    );
    const nonce = () => Math.floor(Math.random() * 90_000) + 1;

    try {
      // ---- Una instalación sin corralón gana la geocerca al guardar el centro ----
      await pool.query(`DELETE FROM company_settings WHERE id = 1`);
      await pool.query(`DELETE FROM geofences WHERE kind = 'corralon'`);

      const savedCenter = await saveCenter(center.lat, center.lng);
      expect(savedCenter.statusCode, JSON.stringify(savedCenter.json())).toBe(200);

      const seeded = await corralonRows();
      expect(seeded.rows).toHaveLength(1);
      expect(seeded.rows[0]).toMatchObject({
        name: 'Corralón',
        radius_m: 200,
        is_active: true,
        // La siembra es un acto humano: lleva autor de alta (REQ-02).
        created_by: adminId,
        updated_by: null,
      });
      expect(Number(seeded.rows[0]!.lat)).toBeCloseTo(center.lat, 5);
      expect(Number(seeded.rows[0]!.lng)).toBeCloseTo(center.lng, 5);
      const corralonId = seeded.rows[0]!.id;

      // `corralonConfigured` sale de la geocerca, no del centro (REQ-05).
      const statusAfterSeed = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/ingest/status',
        cookies: supervisorAuth,
      });
      expect(statusAfterSeed.statusCode).toBe(200);
      expect(statusAfterSeed.json().corralonConfigured).toBe(true);

      // ---- La pantalla lee el corralón y los parámetros con su autor ----
      const tracking = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/seguimiento',
        cookies: adminAuth,
      });
      expect(tracking.statusCode, JSON.stringify(tracking.json())).toBe(200);
      expect(tracking.json().corralon).toMatchObject({
        id: corralonId,
        name: 'Corralón',
        radiusM: 200,
        isActive: true,
        // Sin `updated_by`, el autor del alta.
        updatedByName: 'Roberto Salazar',
      });
      expect(tracking.json().settings).toMatchObject({
        // Fila sembrada por migración: nadie la ha firmado (REQ-03).
        updatedAt: null,
        updatedByName: null,
        corridorWidthM: 500,
        stopRadiusM: 150,
        verdictMinCoverage: 0.8,
        verdictReconciliationHours: 72,
      });
      expect(tracking.json().settings.corralonExpectedArrival).toMatch(/^\d{2}:\d{2}$/);

      // ---- El corralón sembrado lo consume el evaluador (REQ-02, REQ-05) ----
      // Un viaje asignado de hoy y dos puntos —dentro del pin sembrado y fuera—
      // deben producir la salida y la señal de arranque: la geocerca que creó
      // guardar el centro es la misma que lee el ingestor.
      const evalUnit = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate) VALUES ('COR-EVAL', 'COR-EV-PL') RETURNING id`,
      );
      const evalUnitId = evalUnit.rows[0]!.id;
      retiredUnitIds.push(evalUnitId);
      const evalOperator = await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name) VALUES ('Operador Evaluador') RETURNING id`,
      );
      const evalNow = new Date();
      const insideAt = new Date(evalNow.getTime() - 120_000);
      const outsideAt = new Date(evalNow.getTime() - 60_000);
      const evalDay = getTodayInTimezone(TZ_E09, outsideAt);
      const evalTripNumber = (
        await pool.query<{ next: string }>(
          `SELECT (coalesce(max(trip_number), 0) + 1)::text AS next
             FROM trips
            WHERE operational_date = $1::date`,
          [evalDay],
        )
      ).rows[0]!.next;
      const evalTrip = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, created_by
         )
         VALUES ($1::date, $2, $3, $4, 'asignado', $5, $6, $7)
         RETURNING id`,
        [
          evalDay,
          Number(evalTripNumber),
          evalUnitId,
          evalOperator.rows[0]!.id,
          new Date(evalNow.getTime() + 30 * 60_000),
          new Date(evalNow.getTime() + 90 * 60_000),
          adminId,
        ],
      );
      // El viaje del evaluador no se borra —`geofence_events.trip_id` lo
      // referencia y la evidencia es append-only—: se cancela en la limpieza.
      evalTripId = evalTrip.rows[0]!.id;
      const evalClient = await pool.connect();
      try {
        await withTransactionOnClient(evalClient, async (tx) => {
          await evaluateGeofences(
            tx,
            {
              unitId: evalUnitId,
              pointId: crypto.randomUUID(),
              originTime: insideAt,
              lat: center.lat,
              lng: center.lng,
            },
            { appTimezone: TZ_E09 },
          );
          const exit = await evaluateGeofences(
            tx,
            {
              unitId: evalUnitId,
              pointId: crypto.randomUUID(),
              originTime: outsideAt,
              lat: center.lat + 0.004,
              lng: center.lng,
            },
            { appTimezone: TZ_E09 },
          );
          expect(exit.startTrip).toEqual({ unitId: evalUnitId, occurredAt: outsideAt });
        });
      } finally {
        evalClient.release();
      }
      const exitEvents = await pool.query<{ event: string; geofence_key: string }>(
        `SELECT event, geofence_key
           FROM geofence_events
          WHERE unit_id = $1 AND event = 'salida'`,
        [evalUnitId],
      );
      expect(exitEvents.rows).toEqual([
        { event: 'salida', geofence_key: `corralon:${corralonId}` },
      ]);

      // ---- Mover el centro no pisa ni duplica el corralón (REQ-02) ----
      const moved = await saveCenter(21.2, -101.7);
      expect(moved.statusCode, JSON.stringify(moved.json())).toBe(200);
      const afterMove = await corralonRows();
      expect(afterMove.rows).toHaveLength(1);
      expect(afterMove.rows[0]!.id).toBe(corralonId);
      expect(Number(afterMove.rows[0]!.lat)).toBeCloseTo(center.lat, 5);
      expect(Number(afterMove.rows[0]!.lng)).toBeCloseTo(center.lng, 5);

      // ---- Alta manual: nombre, pin y radio con autor y hora (REQ-01) ----
      const manual = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/seguimiento/corralon',
        cookies: adminAuth,
        payload: { name: 'Patio Norte', lat: 21.11, lng: -101.63, radiusM: 5000 },
      });
      expect(manual.statusCode, JSON.stringify(manual.json())).toBe(200);
      expect(manual.json()).toMatchObject({
        id: corralonId,
        name: 'Patio Norte',
        lat: 21.11,
        lng: -101.63,
        radiusM: 5000,
        isActive: true,
        updatedByName: 'Roberto Salazar',
      });
      const afterManual = await corralonRows();
      expect(afterManual.rows[0]).toMatchObject({
        created_by: adminId,
        updated_by: adminId,
      });
      expect(afterManual.rows[0]!.updated_at).toBeInstanceOf(Date);

      // Pin vacío, media coordenada, `(0, 0)` y radio fuera del CHECK no escriben.
      for (const payload of [
        { name: 'Patio', lat: null, lng: null, radiusM: 200 },
        { name: 'Patio', lat: 21.1, lng: null, radiusM: 200 },
        { name: 'Patio', lat: 0, lng: 0, radiusM: 200 },
        { name: 'Patio', lat: 21.1, lng: -101.6, radiusM: 9 },
        { name: 'Patio', lat: 21.1, lng: -101.6, radiusM: 5001 },
      ]) {
        const invalid = await app.inject({
          method: 'PUT',
          url: '/api/v1/admin/seguimiento/corralon',
          cookies: adminAuth,
          payload,
        });
        expect(invalid.statusCode, JSON.stringify(payload)).toBe(400);
        expect(invalid.json().code).toBe('VALIDATION_ERROR');
        expect(
          Object.keys(invalid.json().fields).some((key) => key === 'pin' || key === 'radiusM'),
        ).toBe(true);
      }
      const unchanged = await corralonRows();
      expect(unchanged.rows).toHaveLength(1);
      expect(unchanged.rows[0]).toMatchObject({
        name: 'Patio Norte',
        radius_m: 5000,
        is_active: true,
      });
      expect(Number(unchanged.rows[0]!.lat)).toBeCloseTo(21.11, 5);

      // Solo un corralón activo (el índice parcial no se sortea).
      await expect(
        pool.query(
          `INSERT INTO geofences (kind, name, lat, lng, radius_m)
           VALUES ('corralon', 'Patio duplicado', 21.2, -101.7, 200)`,
        ),
      ).rejects.toMatchObject({ code: '23505' });

      // ---- La evidencia histórica sobrevive a la edición del pin (REQ-01) ----
      const evidenceUnit = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate) VALUES ('COR-EVIDENCIA', 'COR-EV-PL') RETURNING id`,
      );
      const evidenceUnitId = evidenceUnit.rows[0]!.id;
      retiredUnitIds.push(evidenceUnitId);
      await pool.query(
        `INSERT INTO geofence_events (
           unit_id, trip_id, geofence_kind, geofence_key, event, origin_time, point_id
         )
         VALUES ($1, NULL, 'corralon', $2, 'entrada', now() - interval '2 hours', $3)`,
        [evidenceUnitId, `corralon:${corralonId}`, crypto.randomUUID()],
      );

      // Estado derivado de una permanencia anterior: editar el pin debe
      // invalidarlo para que el siguiente punto no emita un cruce fantasma.
      await pool.query(
        `INSERT INTO unit_geofence_state (unit_id, geofence_key, inside, since, evidence_count)
         VALUES ($1, $2, true, now() - interval '10 minutes', 2)
         ON CONFLICT (unit_id, geofence_key) DO UPDATE SET
           inside = true,
           since = now() - interval '10 minutes',
           evidence_count = 2`,
        [evalUnitId, `corralon:${corralonId}`],
      );

      const pinEdit = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/seguimiento/corralon',
        cookies: adminAuth,
        payload: { name: 'Patio Norte', lat: 21.12, lng: -101.64, radiusM: 300 },
      });
      expect(pinEdit.statusCode, JSON.stringify(pinEdit.json())).toBe(200);
      const staleState = await pool.query(
        `SELECT 1 FROM unit_geofence_state WHERE geofence_key = $1`,
        [`corralon:${corralonId}`],
      );
      expect(staleState.rows).toHaveLength(0);

      const survived = await pool.query<{ geofence_key: string; event: string }>(
        `SELECT geofence_key, event
           FROM geofence_events
          WHERE unit_id = $1`,
        [evidenceUnitId],
      );
      expect(survived.rows).toHaveLength(1);
      expect(survived.rows[0]).toEqual({
        geofence_key: `corralon:${corralonId}`,
        event: 'entrada',
      });

      // ---- Los seis parámetros se validan contra el CHECK (REQ-03) ----
      const validParams = {
        corridorWidthM: 500,
        stopRadiusM: 150,
        corralonExpectedArrival: '00:00',
        corralonToleranceMinutes: 0,
        verdictMinCoverage: 0.95,
        verdictReconciliationHours: 48,
      };
      for (const payload of [
        { ...validParams, corridorWidthM: 50 },
        { ...validParams, corridorWidthM: 5001 },
        { ...validParams, stopRadiusM: 10 },
        { ...validParams, stopRadiusM: 1001 },
        { ...validParams, corralonExpectedArrival: '25:00' },
        { ...validParams, corralonToleranceMinutes: 721 },
        { ...validParams, verdictMinCoverage: 0 },
        { ...validParams, verdictMinCoverage: 1.5 },
        { ...validParams, verdictReconciliationHours: 0 },
        { ...validParams, verdictReconciliationHours: 721 },
      ]) {
        const invalid = await app.inject({
          method: 'PUT',
          url: '/api/v1/admin/seguimiento/parametros',
          cookies: adminAuth,
          payload,
        });
        expect(invalid.statusCode, JSON.stringify(payload)).toBe(400);
        expect(invalid.json().code).toBe('VALIDATION_ERROR');
        expect(Object.keys(invalid.json().fields).length).toBeGreaterThan(0);
      }

      const dispatchBefore = await pool.query<{
        stop_service_minutes: number;
        dispatch_reservation_minutes: number;
        dispatch_settings_updated_by: string | null;
        dispatch_settings_updated_at: Date | null;
      }>(
        `SELECT stop_service_minutes, dispatch_reservation_minutes,
                dispatch_settings_updated_by, dispatch_settings_updated_at
           FROM company_settings
          WHERE id = 1`,
      );

      const savedParams = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/seguimiento/parametros',
        cookies: adminAuth,
        payload: validParams,
      });
      expect(savedParams.statusCode, JSON.stringify(savedParams.json())).toBe(200);
      expect(savedParams.json()).toMatchObject({
        corridorWidthM: 500,
        stopRadiusM: 150,
        corralonExpectedArrival: '00:00',
        corralonToleranceMinutes: 0,
        verdictMinCoverage: 0.95,
        verdictReconciliationHours: 48,
        updatedByName: 'Roberto Salazar',
      });
      expect(savedParams.json().updatedAt).toEqual(expect.any(String));

      const settingsRow = await pool.query<{
        telemetry_settings_updated_by: string | null;
        telemetry_settings_updated_at: Date | null;
        stop_service_minutes: number;
        dispatch_reservation_minutes: number;
        dispatch_settings_updated_by: string | null;
        dispatch_settings_updated_at: Date | null;
        verdict_min_coverage: string;
        corralon_expected_arrival: string;
      }>(
        `SELECT telemetry_settings_updated_by, telemetry_settings_updated_at,
                stop_service_minutes, dispatch_reservation_minutes,
                dispatch_settings_updated_by, dispatch_settings_updated_at,
                verdict_min_coverage, corralon_expected_arrival::text
           FROM company_settings
          WHERE id = 1`,
      );
      expect(settingsRow.rows[0]).toMatchObject({
        telemetry_settings_updated_by: adminId,
        // El despacho conserva su propio autor y hora: otro grupo, otra fila.
        dispatch_settings_updated_by: dispatchBefore.rows[0]!.dispatch_settings_updated_by,
        stop_service_minutes: dispatchBefore.rows[0]!.stop_service_minutes,
      });
      expect(settingsRow.rows[0]!.telemetry_settings_updated_at).toBeInstanceOf(Date);
      expect(Number(settingsRow.rows[0]!.verdict_min_coverage)).toBeCloseTo(0.95, 4);
      expect(settingsRow.rows[0]!.corralon_expected_arrival).toBe('00:00:00');

      // ---- El alta habilita el aviso nocturno (REQ-05, KR-3.2) ----
      // Una unidad sin registro de entrada: la de la evidencia ya tiene uno y el
      // aviso busca la noche sin registro, no la permanencia.
      const alertUnit = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate) VALUES ('COR-ALERTA', 'COR-AL-PL') RETURNING id`,
      );
      const alertUnitId = alertUnit.rows[0]!.id;
      unitIds.push(alertUnitId);
      const checkRun = await runCorralonCheck({
        pool,
        appTimezone: TZ_E09,
        now: new Date(),
      });
      expect(checkRun.corralonConfigured).toBe(true);
      const outOfTimeAlerts = await pool.query<{ dedupe_key: string }>(
        `SELECT dedupe_key
           FROM alerts
          WHERE unit_id = $1 AND type = 'corralon_fuera_de_hora'`,
        [alertUnitId],
      );
      expect(outOfTimeAlerts.rows).toHaveLength(1);
      expect(outOfTimeAlerts.rows[0]!.dedupe_key).toMatch(/^corralon:/);

      // ---- El siguiente cierre usa el umbral vigente (0,95) (REQ-03) ----
      const operator = await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name) VALUES ('Operador Corralón') RETURNING id`,
      );
      operatorIds.push(operator.rows[0]!.id);
      const closeOperatorId = operator.rows[0]!.id;
      const closeUnit = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate) VALUES ('COR-CIERRE', 'COR-CI-PL') RETURNING id`,
      );
      const closeUnitId = closeUnit.rows[0]!.id;
      unitIds.push(closeUnitId);

      const startedAt = new Date(Date.now() - 4 * 3600_000);
      const closedAt = new Date(Date.now() - 2 * 3600_000);
      // Fecha operativa y folio propios de la corrida: ninguna otra prueba ni
      // otra corrida simultánea puede chocar con este viaje.
      const closeDay = new Date(
        Date.UTC(2001, 0, 1) + Math.floor(Math.random() * 3650) * 86_400_000,
      )
        .toISOString()
        .slice(0, 10);
      const trip = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, start_source, created_by
         )
         VALUES ($1::date, $2, $3, $4, 'en_curso', $5, $6, $5, 'manual', $7)
         RETURNING id`,
        [closeDay, nonce(), closeUnitId, closeOperatorId, startedAt, closedAt, adminId],
      );
      closedTripId = trip.rows[0]!.id;
      await pool.query(
        `INSERT INTO trip_planned_routes (
           trip_id, version, is_current, order_mode, osrm_service, geometry, legs,
           total_duration_seconds, total_distance_meters, service_seconds, computed_at
         )
         VALUES ($1, 1, true, 'manual', 'route', '[]'::jsonb, '[]'::jsonb, 0, 0, 0, now())`,
        [closedTripId],
      );

      const closeClient = await pool.connect();
      try {
        await withTransactionOnClient(closeClient, (tx) =>
          closeTrip(tx, {
            tripId: closedTripId!,
            closeSource: 'manual',
            closedBy: adminId,
            closedAt,
          }),
        );
      } finally {
        closeClient.release();
      }

      const verdictRows = () =>
        pool.query<{
          verdict: string;
          threshold: string;
          evaluated_at: Date;
          frozen_at: Date | null;
        }>(
          `SELECT verdict, threshold, evaluated_at, frozen_at
             FROM trip_verdicts
            WHERE trip_id = $1`,
          [closedTripId],
        );
      const firstVerdict = await verdictRows();
      expect(firstVerdict.rows).toHaveLength(1);
      // El umbral guardado es el vigente al cerrar, no el de la migración.
      expect(Number(firstVerdict.rows[0]!.threshold)).toBeCloseTo(0.95, 4);

      // ---- Historia inmutable: congelado, umbral, rutas y viajes intactos (REQ-04) ----
      await pool.query(`UPDATE trip_verdicts SET frozen_at = now() WHERE trip_id = $1`, [
        closedTripId,
      ]);
      const frozenBefore = (await verdictRows()).rows[0]!;
      const tripBefore = (
        await pool.query<{ status: string; closed_at: Date; close_source: string }>(
          `SELECT status, closed_at, close_source FROM trips WHERE id = $1`,
          [closedTripId],
        )
      ).rows[0]!;
      const routesBefore = (
        await pool.query<{ version: number; is_current: boolean; geometry: unknown }>(
          `SELECT version, is_current, geometry
             FROM trip_planned_routes
            WHERE trip_id = $1`,
          [closedTripId],
        )
      ).rows;

      const lowerThreshold = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/seguimiento/parametros',
        cookies: adminAuth,
        payload: { ...validParams, verdictMinCoverage: 0.7, verdictReconciliationHours: 72 },
      });
      expect(lowerThreshold.statusCode, JSON.stringify(lowerThreshold.json())).toBe(200);

      const frozenAfter = (await verdictRows()).rows[0]!;
      expect(frozenAfter).toMatchObject({
        verdict: frozenBefore.verdict,
        threshold: frozenBefore.threshold,
      });
      expect(frozenAfter.evaluated_at.toISOString()).toBe(frozenBefore.evaluated_at.toISOString());
      expect(frozenAfter.frozen_at!.toISOString()).toBe(frozenBefore.frozen_at!.toISOString());
      const tripAfter = (
        await pool.query<{ status: string; closed_at: Date; close_source: string }>(
          `SELECT status, closed_at, close_source FROM trips WHERE id = $1`,
          [closedTripId],
        )
      ).rows[0]!;
      expect(tripAfter.status).toBe(tripBefore.status);
      expect(tripAfter.closed_at.toISOString()).toBe(tripBefore.closed_at.toISOString());
      expect(tripAfter.close_source).toBe(tripBefore.close_source);
      const routesAfter = (
        await pool.query<{ version: number; is_current: boolean; geometry: unknown }>(
          `SELECT version, is_current, geometry
             FROM trip_planned_routes
            WHERE trip_id = $1`,
          [closedTripId],
        )
      ).rows;
      expect(routesAfter).toEqual(routesBefore);

      // El evaluador tampoco reescribe un veredicto congelado: devuelve el
      // juicio guardado con `written: false` aunque el umbral vigente sea otro.
      const frozenEvalClient = await pool.connect();
      try {
        const frozenState = await evaluateTripVerdict(frozenEvalClient, {
          tripId: closedTripId,
        });
        expect(frozenState).toMatchObject({
          written: false,
          verdict: frozenBefore.verdict,
          threshold: Number(frozenBefore.threshold),
        });
        expect(frozenState!.frozenAt?.toISOString()).toBe(frozenBefore.frozen_at!.toISOString());
      } finally {
        frozenEvalClient.release();
      }
      const frozenRowAfterEval = (await verdictRows()).rows[0]!;
      expect(frozenRowAfterEval).toMatchObject({
        verdict: frozenBefore.verdict,
        threshold: frozenBefore.threshold,
      });
      expect(frozenRowAfterEval.evaluated_at.toISOString()).toBe(
        frozenBefore.evaluated_at.toISOString(),
      );

      // ---- Roles: supervisor y dueño leen el estado, no editan (REQ-06) ----
      for (const auth of [supervisorAuth, ownerAuth]) {
        const stateRead = await app.inject({
          method: 'GET',
          url: '/api/v1/telemetry/ingest/status',
          cookies: auth,
        });
        expect(stateRead.statusCode).toBe(200);

        const screen = await app.inject({
          method: 'GET',
          url: '/api/v1/admin/seguimiento',
          cookies: auth,
        });
        expect(screen.statusCode).toBe(403);
        expect(screen.json().code).toBe('FORBIDDEN');

        for (const [url, payload] of [
          [
            '/api/v1/admin/seguimiento/corralon',
            { name: 'Patio', lat: 21.1, lng: -101.6, radiusM: 200 },
          ],
          ['/api/v1/admin/seguimiento/parametros', validParams],
        ] as const) {
          const forbidden = await app.inject({
            method: 'PUT',
            url,
            cookies: auth,
            payload,
          });
          expect(forbidden.statusCode, url).toBe(403);
          expect(forbidden.json().code).toBe('FORBIDDEN');
        }
      }

      // ---- Un corralón de baja no se duplica y se reactiva al guardar (REQ-02) ----
      await pool.query(`UPDATE geofences SET is_active = false WHERE kind = 'corralon'`);
      const notSeeded = await saveCenter(center.lat, center.lng);
      expect(notSeeded.statusCode, JSON.stringify(notSeeded.json())).toBe(200);
      const afterDowngrade = await corralonRows();
      expect(afterDowngrade.rows).toHaveLength(1);
      expect(afterDowngrade.rows[0]).toMatchObject({ id: corralonId, is_active: false });

      const statusDowngraded = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/ingest/status',
        cookies: supervisorAuth,
      });
      expect(statusDowngraded.json().corralonConfigured).toBe(false);

      const reactivated = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/seguimiento/corralon',
        cookies: adminAuth,
        payload: { name: 'Patio Norte', lat: 21.12, lng: -101.64, radiusM: 300 },
      });
      expect(reactivated.statusCode, JSON.stringify(reactivated.json())).toBe(200);
      expect(reactivated.json()).toMatchObject({ id: corralonId, radiusM: 300, isActive: true });
      const afterReactivate = await corralonRows();
      expect(afterReactivate.rows).toHaveLength(1);
      expect(afterReactivate.rows[0]).toMatchObject({ id: corralonId, is_active: true });

      const statusReactivated = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/ingest/status',
        cookies: supervisorAuth,
      });
      expect(statusReactivated.json().corralonConfigured).toBe(true);

      // ---- El índice del nombre se traduce por la ruta (REQ-01) ----
      // Una segunda fila de baja con otro nombre hace saltar de verdad
      // `geofences_kind_name_uidx` al renombrar el corralón activo.
      const otherCorralon = await pool.query<{ id: string }>(
        `INSERT INTO geofences (kind, name, lat, lng, radius_m, is_active)
         VALUES ('corralon', 'Patio de apoyo', 21.3, -101.8, 100, false)
         RETURNING id`,
      );
      const nameTaken = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/seguimiento/corralon',
        cookies: adminAuth,
        payload: { name: 'Patio de apoyo', lat: 21.12, lng: -101.64, radiusM: 300 },
      });
      expect(nameTaken.statusCode, JSON.stringify(nameTaken.json())).toBe(400);
      expect(nameTaken.json().code).toBe('VALIDATION_ERROR');
      expect(nameTaken.json().fields.name).toBeTruthy();
      expect(JSON.stringify(nameTaken.json())).not.toMatch(/geofences_kind_name_uidx/);
      const afterNameConflict = await corralonRows();
      expect(afterNameConflict.rows).toHaveLength(2);
      expect(afterNameConflict.rows.find((row) => row.id === corralonId)).toMatchObject({
        name: 'Patio Norte',
        is_active: true,
      });
      expect(
        afterNameConflict.rows.some((row) => row.id === otherCorralon.rows[0]!.id),
      ).toBe(true);
    } finally {
      const alertUnitIds = [...unitIds, ...retiredUnitIds];
      if (alertUnitIds.length > 0) {
        await pool.query(`DELETE FROM alerts WHERE unit_id = ANY($1::uuid[])`, [alertUnitIds]);
      }
      // Solo las `corralon_fuera_de_hora` que no existían al empezar: las que
      // ya estaban no se tocan, y tampoco se borra por tipo a ciegas.
      await pool.query(
        `DELETE FROM alerts
          WHERE type = 'corralon_fuera_de_hora'
            AND NOT (id = ANY($1::uuid[]))`,
        [[...alertsBefore]],
      );
      if (closedTripId !== null) {
        await pool.query(`DELETE FROM dispatch_events WHERE entity_id = $1`, [closedTripId]);
        await pool.query(`DELETE FROM trips WHERE id = $1`, [closedTripId]);
      }
      // El viaje del evaluador queda referenciado por la evidencia: se cierra
      // como cancelado para que no cuente como abierto en el tablero.
      if (evalTripId !== null) {
        await pool.query(
          `UPDATE trips SET status = 'cancelado', cancelled_at = now() WHERE id = $1`,
          [evalTripId],
        );
      }
      if (unitIds.length > 0) {
        await pool.query(`DELETE FROM units WHERE id = ANY($1::uuid[])`, [unitIds]);
      }
      // La evidencia es append-only (`INV-17`): no se borra, así que la unidad
      // que la produjo se retira del barrido en vez de desaparecer con la fila.
      if (retiredUnitIds.length > 0) {
        await pool.query(`UPDATE units SET is_active = false WHERE id = ANY($1::uuid[])`, [
          retiredUnitIds,
        ]);
      }
      if (operatorIds.length > 0) {
        await pool.query(`DELETE FROM operators WHERE id = ANY($1::uuid[])`, [operatorIds]);
      }
      // Los corralones vuelven a como estaban antes de la prueba.
      await restoreCorralones();
      await restoreCompany();
    }
  }, 120_000);

  /* ------------------------------------------------------------------ *
   * E05-S1 — Ingesta de telemetría con Traccar (AD-29, AD-30, AD-40)
   * ------------------------------------------------------------------ */

  describe('Telemetría: push de Traccar, cuarentena y estado de ingesta', () => {
    const INTERNAL_TOKEN = 'itest-internal-token';
    const IMEI = '356938035643809';
    // Horas relativas: la hora de origen es del equipo y la de recepción del
    // servidor, así que el orden entre ambas no puede depender del reloj del
    // entorno de pruebas.
    const baseTime = new Date(Date.now() - 60 * 60_000);
    const lateTime = new Date(Date.now() - 3 * 60 * 60_000);
    const partitionFor = (date: Date): string =>
      `telemetry_points_${date.getUTCFullYear()}_${String(date.getUTCMonth() + 1).padStart(2, '0')}`;

    let unitId: string;
    let deviceId: string;
    let supervisorCookie: string;
    let ownerCookie: string;
    let vendorCookie: string;

    function forwarded(
      fixTime: string,
      positionOverrides: Record<string, unknown> = {},
      imei: string = IMEI,
    ) {
      return {
        device: { id: 42, uniqueId: imei },
        position: {
          id: 918273,
          deviceId: 42,
          fixTime,
          latitude: 21.1219,
          longitude: -101.6824,
          speed: 24.7,
          course: 187.5,
          valid: true,
          attributes: { ignition: true },
          ...positionOverrides,
        },
      };
    }

    async function push(payload: unknown, token: string | null = INTERNAL_TOKEN) {
      return app.inject({
        method: 'POST',
        url: '/api/v1/internal/telemetry/positions',
        headers: token === null ? {} : { 'x-internal-token': token },
        payload: payload as never,
      });
    }

    beforeAll(async () => {
      // Las particiones del mes del punto y las siguientes, por si la suite
      // corre lejos de la fecha con la que se escribió la migración.
      const partitionClient = await pool.connect();
      try {
        await ensureTelemetryPartitions(partitionClient, { now: baseTime, ahead: 2 });
      } finally {
        partitionClient.release();
      }

      const unit = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate) VALUES ('TEL-01', 'TEL-123-A') RETURNING id`,
      );
      unitId = unit.rows[0]!.id;

      const device = await pool.query<{ id: string }>(
        `INSERT INTO devices (imei, unit_id) VALUES ($1, $2) RETURNING id`,
        [IMEI, unitId],
      );
      deviceId = device.rows[0]!.id;

      const passwordHash = await hashPassword('TelemetriaSupervisor123!');
      const user = await pool.query<{ id: string }>(
        `INSERT INTO users (username, full_name, password_hash, role, status, must_change_password)
         VALUES ('t.supervisor', 'Supervisora de Telemetría', $1, 'supervisor', 'active', false)
         RETURNING id`,
        [passwordHash],
      );
      const session = await createSession(pool, user.rows[0]!.id);
      supervisorCookie = session!.rawToken;

      const owner = await pool.query<{ id: string }>(
        `INSERT INTO users (username, full_name, password_hash, role, status, must_change_password)
         VALUES ('t.dueno', 'Dueño de Telemetría', $1, 'dueno', 'active', false)
         RETURNING id`,
        [passwordHash],
      );
      const ownerSession = await createSession(pool, owner.rows[0]!.id);
      ownerCookie = ownerSession!.rawToken;

      const vendor = await pool.query<{ id: string }>(
        `INSERT INTO users (username, full_name, password_hash, role, status, must_change_password)
         VALUES ('t.vendedor', 'Vendedor de Telemetría', $1, 'vendedor', 'active', false)
         RETURNING id`,
        [passwordHash],
      );
      const vendorSession = await createSession(pool, vendor.rows[0]!.id);
      vendorCookie = vendorSession!.rawToken;
    });

    it('stores the pushed point with the same shape the sweep writes (E05-REQ-01, E05-REQ-02, INV-2)', async () => {
      const response = await push(forwarded(baseTime.toISOString()));
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ accepted: 1, duplicated: 0, quarantined: 0 });

      const result = await pool.query<Record<string, unknown>>(
        `SELECT unit_id, device_id, source, origin_time, received_at, lat, lng,
                speed_kmh, heading_deg, ignition, valid, accuracy_m, content_hash
           FROM telemetry_points
          WHERE unit_id = $1 AND origin_time = $2`,
        [unitId, baseTime.toISOString()],
      );
      expect(result.rows).toHaveLength(1);
      const row = result.rows[0]!;

      expect(row.device_id).toBe(deviceId);
      expect(row.source).toBe('localizador');
      expect(Number(row.lat)).toBeCloseTo(21.1219, 6);
      expect(Number(row.lng)).toBeCloseTo(-101.6824, 6);
      expect(String(row.speed_kmh)).toBe('45.74');
      expect(row.heading_deg).toBe(188);
      expect(row.ignition).toBe(true);
      expect(row.valid).toBe(true);
      expect(row.accuracy_m).toBeNull();
      expect(Buffer.from(row.content_hash as Buffer)).toHaveLength(32);

      expect(new Date(row.origin_time as Date).toISOString()).toBe(baseTime.toISOString());
      expect(new Date(row.received_at as Date).getTime()).toBeGreaterThan(
        new Date(row.origin_time as Date).getTime(),
      );

      const device = await pool.query<{ last_seen_at: Date; last_point_at: Date }>(
        `SELECT last_seen_at, last_point_at FROM devices WHERE id = $1`,
        [deviceId],
      );
      expect(new Date(device.rows[0]!.last_seen_at).toISOString()).toBe(baseTime.toISOString());
      expect(new Date(device.rows[0]!.last_point_at).toISOString()).toBe(baseTime.toISOString());

      // El push crea el cursor con su primer punto (AD-30).
      const cursor = await pool.query<{ last_origin_time: Date; last_swept_at: Date }>(
        `SELECT last_origin_time, last_swept_at FROM ingest_cursors WHERE device_id = $1`,
        [deviceId],
      );
      expect(cursor.rows).toHaveLength(1);
      expect(new Date(cursor.rows[0]!.last_origin_time).toISOString()).toBe(
        baseTime.toISOString(),
      );
      expect(cursor.rows[0]!.last_swept_at).not.toBeNull();
    });

    it('counts the same envelope twice as a duplicate and keeps one row (E05-REQ-07)', async () => {
      const before = await pool.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM telemetry_points WHERE unit_id = $1`,
        [unitId],
      );

      const response = await push(forwarded(baseTime.toISOString()));
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ accepted: 0, duplicated: 1, quarantined: 0 });

      const after = await pool.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM telemetry_points WHERE unit_id = $1`,
        [unitId],
      );
      expect(Number(after.rows[0]!.total)).toBe(Number(before.rows[0]!.total));
    });

    it('answers a mixed batch with accepted, duplicated and quarantined (E05-REQ-06)', async () => {
      const response = await push({
        positions: [
          forwarded(new Date(baseTime.getTime() + 5 * 60_000).toISOString()),
          forwarded(baseTime.toISOString()),
          forwarded(new Date(baseTime.getTime() + 6 * 60_000).toISOString(), {}, '356938035643810'),
        ],
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ accepted: 1, duplicated: 1, quarantined: 1 });

      const quarantine = await pool.query<{ imei: string; reason: string; source: string }>(
        `SELECT imei, reason, source FROM telemetry_quarantine WHERE imei = '356938035643810'`,
      );
      expect(quarantine.rows).toHaveLength(1);
      expect(quarantine.rows[0]!.reason).toBe('imei_sin_unidad');
      expect(quarantine.rows[0]!.source).toBe('localizador');
    });

    it('quarantines a malformed envelope and still answers 200 (E05-REQ-05)', async () => {
      const response = await push({
        device: { id: 42, uniqueId: 'flota-norte-1' },
        position: { fixTime: 'ayer a las cinco', latitude: 21.1, longitude: -101.6 },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ accepted: 0, duplicated: 0, quarantined: 1 });

      const quarantine = await pool.query<{ reason: string; payload: unknown }>(
        `SELECT reason, payload FROM telemetry_quarantine WHERE imei = 'flota-norte-1'`,
      );
      expect(quarantine.rows).toHaveLength(1);
      expect(quarantine.rows[0]!.reason).toBe('payload_invalido');
      expect(quarantine.rows[0]!.payload).toMatchObject({ device: { uniqueId: 'flota-norte-1' } });

      // El mismo sobre repetido no vuelve a insertarse: la cuarentena no se
      // puede limpiar (INV-17) y el barrido lo reenvía cada cinco minutos.
      const repeated = await push({
        device: { id: 42, uniqueId: 'flota-norte-1' },
        position: { fixTime: 'ayer a las cinco', latitude: 21.1, longitude: -101.6 },
      });
      expect(repeated.statusCode).toBe(200);
      expect(repeated.json()).toEqual({ accepted: 0, duplicated: 1, quarantined: 0 });
      const stillOne = await pool.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM telemetry_quarantine WHERE imei = 'flota-norte-1'`,
      );
      expect(Number(stillOne.rows[0]!.total)).toBe(1);

      // Otro sobre con hora ilegible distinta sí se guarda: la huella usa el
      // `fixTime` crudo, no los ids que Traccar renumera en cada reenvío.
      await push({
        device: { id: 99, uniqueId: 'flota-norte-1' },
        position: { fixTime: 'otra vez sin hora', latitude: 21.1, longitude: -101.6 },
      });
      const distinct = await pool.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM telemetry_quarantine WHERE imei = 'flota-norte-1'`,
      );
      expect(Number(distinct.rows[0]!.total)).toBe(2);
    });

    it('quarantines an inactive device instead of failing the push (E05-REQ-04)', async () => {
      const inactiveImei = '356938035643899';
      await pool.query(
        `INSERT INTO devices (imei, unit_id, is_active) VALUES ($1, $2, false)`,
        [inactiveImei, unitId],
      );

      const response = await push(
        forwarded(new Date(baseTime.getTime() + 7 * 60_000).toISOString(), {}, inactiveImei),
      );
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ accepted: 0, duplicated: 0, quarantined: 1 });

      const quarantine = await pool.query<{ reason: string }>(
        `SELECT reason FROM telemetry_quarantine WHERE imei = $1`,
        [inactiveImei],
      );
      expect(quarantine.rows).toHaveLength(1);
      expect(quarantine.rows[0]!.reason).toBe('imei_sin_unidad');
    });

    it('requires X-Internal-Token and no session (AD-40, E01 plugin untouched)', async () => {
      const withoutToken = await push(forwarded(baseTime.toISOString()), null);
      expect(withoutToken.statusCode).toBe(401);
      expect(withoutToken.json().code).toBe('UNAUTHORIZED');

      const wrongToken = await push(forwarded(baseTime.toISOString()), 'otro-token');
      expect(wrongToken.statusCode).toBe(401);

      const statusWithoutSession = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/ingest/status',
      });
      expect(statusWithoutSession.statusCode).toBe(401);
    });

    it('rejects a batch over 500 positions instead of silently accepting it', async () => {
      const oversized = {
        positions: Array.from({ length: 501 }, () => forwarded(baseTime.toISOString())),
      };
      const response = await push(oversized);
      expect(response.statusCode).toBe(400);
      expect(response.json().code).toBe('VALIDATION_ERROR');
    });

    it('keeps a late point next to the newer ones (INV-6)', async () => {
      const response = await push(
        forwarded(lateTime.toISOString(), { latitude: 21.2, longitude: -101.7 }),
      );
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ accepted: 1, duplicated: 0, quarantined: 0 });

      const rows = await pool.query<{ origin_time: Date }>(
        `SELECT origin_time FROM telemetry_points
          WHERE unit_id = $1 AND origin_time >= $2
          ORDER BY origin_time`,
        [unitId, lateTime.toISOString()],
      );
      // El atrasado y el más nuevo conviven: se inserta por su hora de origen.
      expect(rows.rows.map((row) => new Date(row.origin_time).toISOString())).toContain(
        lateTime.toISOString(),
      );
      expect(rows.rows.length).toBeGreaterThan(1);
    });

    it('writes a phone point through the same normalizer (E05-REQ-08, E05-REQ-10)', async () => {
      const phoneTime = new Date(baseTime.getTime() + 10 * 60_000);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const outcome = await normalizeAndStore(client, {
          source: 'telefono',
          identity: 'telefono-operador-7',
          imei: null,
          unitId,
          originTime: phoneTime,
          lat: 21.13,
          lng: -101.69,
          speedKmh: 12.5,
          headingDeg: 90,
          ignition: null,
          valid: true,
          accuracyM: 800,
        });
        expect(outcome.outcome).toBe('accepted');
        await client.query('COMMIT');
      } finally {
        client.release();
      }

      const rows = await pool.query<Record<string, unknown>>(
        `SELECT source, device_id, valid, accuracy_m, received_at FROM telemetry_points
          WHERE unit_id = $1 AND origin_time = $2 AND source = 'telefono'`,
        [unitId, phoneTime.toISOString()],
      );
      expect(rows.rows).toHaveLength(1);
      const row = rows.rows[0]!;
      expect(row.device_id).toBeNull();
      // Ochenta por ciento de precisión perdida: se guarda sin validez.
      expect(row.valid).toBe(false);
      expect(row.accuracy_m).toBe(800);
      expect(new Date(row.received_at as Date).getTime()).toBeGreaterThan(phoneTime.getTime());
    });

    it('refuses to update, delete or truncate telemetry (INV-17)', async () => {
      const partition = partitionFor(baseTime);
      const immutable = /append-only/i;

      await expect(
        pool.query(`UPDATE telemetry_points SET valid = true WHERE unit_id = $1`, [unitId]),
      ).rejects.toThrow(immutable);
      await expect(
        pool.query(`DELETE FROM telemetry_points WHERE unit_id = $1`, [unitId]),
      ).rejects.toThrow(immutable);
      // Directo a la partición hija: el disparador de fila viaja con ella.
      await expect(
        pool.query(`UPDATE ${partition} SET valid = true`),
      ).rejects.toThrow(immutable);
      await expect(pool.query(`DELETE FROM ${partition}`)).rejects.toThrow(immutable);
      // El truncado de la hija no pasa por el disparador del padre.
      await expect(pool.query(`TRUNCATE ${partition}`)).rejects.toThrow(immutable);
      await expect(pool.query(`TRUNCATE telemetry_points`)).rejects.toThrow(immutable);

      await expect(
        pool.query(`UPDATE telemetry_quarantine SET reason = reason`),
      ).rejects.toThrow(immutable);
      await expect(pool.query(`DELETE FROM telemetry_quarantine`)).rejects.toThrow(immutable);
      await expect(pool.query(`TRUNCATE telemetry_quarantine`)).rejects.toThrow(immutable);
    });

    it('has no company column and fixes the devices schema E07 administers (INV-15, AD-41)', async () => {
      const columns = await pool.query<{
        table_name: string;
        column_name: string;
        is_nullable: string;
      }>(
        `SELECT table_name, column_name, is_nullable
           FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name IN ('devices', 'telemetry_points', 'telemetry_quarantine',
                               'ingest_cursors', 'ingest_runs', 'unit_live_position',
                               'unit_reporting', 'unit_geofence_state', 'trip_live',
                               'telemetry_stream_seq', 'geofences', 'geofence_events',
                               'alerts')`,
      );
      expect(columns.rows.filter((row) => /empresa/i.test(row.column_name))).toHaveLength(0);

      const deviceColumns = new Map(
        columns.rows
          .filter((row) => row.table_name === 'devices')
          .map((row) => [row.column_name, row.is_nullable]),
      );
      for (const name of ['imei', 'unit_id', 'is_active', 'last_seen_at', 'last_point_at']) {
        expect(deviceColumns.has(name)).toBe(true);
      }
      expect(deviceColumns.get('imei')).toBe('NO');
      expect(deviceColumns.get('unit_id')).toBe('YES');
    });

    it('recreates a dropped month partition without deleting any (E05-REQ-14, INV-20)', async () => {
      const nextMonth = new Date(Date.UTC(baseTime.getUTCFullYear(), baseTime.getUTCMonth() + 1, 1));
      const nextPartition = partitionFor(nextMonth);

      const countPartitions = async (): Promise<number> => {
        const result = await pool.query<{ total: number }>(
          `SELECT count(*)::int AS total
             FROM pg_class
            WHERE relname LIKE 'telemetry_points_20%' AND relkind = 'r'`,
        );
        return result.rows[0]!.total;
      };

      const before = await countPartitions();
      await pool.query(`DROP TABLE ${nextPartition}`);

      const missing = await pool.query<{ name: string | null }>(
        `SELECT to_regclass($1)::text AS name`,
        [nextPartition],
      );
      expect(missing.rows[0]!.name).toBeNull();

      const partitionClient = await pool.connect();
      let ensured: string[];
      try {
        ensured = await ensureTelemetryPartitions(partitionClient, { now: baseTime });
      } finally {
        partitionClient.release();
      }
      expect(ensured).toContain(nextPartition);

      const recreated = await pool.query<{ name: string | null }>(
        `SELECT to_regclass($1)::text AS name`,
        [nextPartition],
      );
      expect(recreated.rows[0]!.name).toBe(nextPartition);

      const triggers = await pool.query<{ tgname: string }>(
        `SELECT tgname FROM pg_trigger WHERE tgrelid = $1::regclass`,
        [nextPartition],
      );
      expect(triggers.rows.map((row) => row.tgname)).toContain(`${nextPartition}_no_truncate`);

      expect(await countPartitions()).toBe(before);
    });

    it('reports the last sweep run, each active device and the 24 h quarantine (E05-REQ-13)', async () => {
      // El equipo inactivo se crea aquí, no en otra prueba: la aserción de
      // exclusión tiene que valer aunque esta prueba corra sola.
      await pool.query(
        `INSERT INTO devices (imei, unit_id, is_active) VALUES ('356938035643897', $1, false)
         ON CONFLICT (imei) DO NOTHING`,
        [unitId],
      );

      // Un equipo reportando, uno mudo y uno sin telemetría.
      await pool.query(
        `UPDATE devices
            SET last_seen_at = now() - interval '2 minutes',
                last_point_at = now() - interval '2 minutes'
          WHERE id = $1`,
        [deviceId],
      );
      await pool.query(
        `INSERT INTO devices (imei, unit_id, last_seen_at)
         VALUES ('356938035643811', $1, now() - interval '2 hours')`,
        [unitId],
      );
      await pool.query(`INSERT INTO devices (imei) VALUES ('356938035643812')`);

      const withoutRun = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/ingest/status',
        cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
      });
      expect(withoutRun.statusCode).toBe(200);
      const withoutRunBody = withoutRun.json();
      // `null` antes de la primera corrida del barrido.
      expect(withoutRunBody.lastSweepRun).toBeNull();
      expect(withoutRunBody.quarantinedLast24h).toBeGreaterThanOrEqual(1);

      const devices = withoutRunBody.devices as Array<Record<string, unknown>>;
      const byImei = new Map(devices.map((device) => [String(device.imei), device]));
      expect(byImei.get(IMEI)).toMatchObject({ unitCode: 'TEL-01', status: 'reportando' });
      expect(byImei.get('356938035643811')).toMatchObject({ unitCode: 'TEL-01', status: 'mudo' });
      expect(byImei.get('356938035643812')).toMatchObject({
        unitCode: null,
        status: 'sin_telemetria',
      });
      // El equipo inactivo no aparece en la pantalla de ingesta.
      expect(byImei.has('356938035643897')).toBe(false);

      // La cuarentena contada es la de las últimas 24 h, no la de por vida.
      await pool.query(
        `INSERT INTO telemetry_quarantine (imei, source, origin_time, reason, payload, received_at)
         VALUES ('356938035643888', 'localizador', now() - interval '25 hours', 'imei_sin_unidad',
                 '{}'::jsonb, now() - interval '25 hours')`,
      );
      const afterOldRow = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/ingest/status',
        cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
      });
      expect(afterOldRow.json().quarantinedLast24h).toBe(withoutRunBody.quarantinedLast24h);

      // `corralonConfigured` se deriva **solo** de `geofences`: la geocerca es
      // la única verdad del corralón y su ausencia se declara como tal
      // (E05-REQ-39, AD-35).
      await pool.query(`DELETE FROM geofences WHERE kind = 'corralon'`);
      await pool.query(`INSERT INTO company_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
      await pool.query(
        `UPDATE company_settings SET dist_center_lat = NULL, dist_center_lng = NULL WHERE id = 1`,
      );
      const unconfigured = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/ingest/status',
        cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
      });
      expect(unconfigured.json().corralonConfigured).toBe(false);

      // Un centro configurado sin geocerca **no** es un corralón: la siembra la
      // hace guardar el centro por la API (REQ-02) o la migración cuando el
      // centro ya existía. Un `UPDATE` directo por SQL no siembra nada, así que
      // la geocerca sigue siendo la única verdad del patio.
      await pool.query(
        `UPDATE company_settings SET dist_center_lat = 21.10421, dist_center_lng = -101.62184
          WHERE id = 1`,
      );
      const centerOnly = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/ingest/status',
        cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
      });
      expect(centerOnly.json().corralonConfigured).toBe(false);

      // La geocerca es lo que configura el corralón.
      await pool.query(
        `INSERT INTO geofences (kind, name, lat, lng, radius_m)
         VALUES ('corralon', 'Corralón de pruebas', 21.10421, -101.62184, 200)`,
      );
      const configured = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/ingest/status',
        cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
      });
      expect(configured.json().corralonConfigured).toBe(true);

      // Un segundo corralón activo es imposible: el índice parcial único deja
      // una sola verdad (AD-35).
      await expect(
        pool.query(
          `INSERT INTO geofences (kind, name, lat, lng, radius_m)
           VALUES ('corralon', 'Corralón duplicado', 21.2, -101.7, 200)`,
        ),
      ).rejects.toMatchObject({ code: '23505' });

      // Dado de baja, deja de competir con el activo.
      await pool.query(`UPDATE geofences SET is_active = false WHERE kind = 'corralon'`);
      await pool.query(
        `INSERT INTO geofences (kind, name, lat, lng, radius_m)
         VALUES ('corralon', 'Corralón nuevo', 21.2, -101.7, 200)`,
      );
      const replaced = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/ingest/status',
        cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
      });
      expect(replaced.json().corralonConfigured).toBe(true);

      // La prueba no deja el corralón configurado a su gusto.
      await pool.query(`DELETE FROM geofences WHERE kind = 'corralon'`);

      // Dos corridas: la pantalla muestra la más reciente, no una cualquiera.
      await pool.query(
        `INSERT INTO ingest_runs (started_at, finished_at, devices, accepted, duplicated, quarantined)
         VALUES (now() - interval '10 minutes', now() - interval '9 minutes', 9, 99, 9, 9)`,
      );
      await pool.query(
        `INSERT INTO ingest_runs (started_at, finished_at, devices, accepted, duplicated, quarantined)
         VALUES (now() - interval '1 minute', now(), 2, 3, 1, 1)`,
      );
      const withRun = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/ingest/status',
        cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
      });
      expect(withRun.json().lastSweepRun).toMatchObject({
        devices: 2,
        accepted: 3,
        duplicated: 1,
        quarantined: 1,
        error: null,
      });
      expect(withRun.json().lastSweepRun.finishedAt).not.toBeNull();
    });

    it('restricts the ingest status to supervisor and owner (E05-REQ-13)', async () => {
      const owner = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/ingest/status',
        cookies: { [SESSION_COOKIE_NAME]: ownerCookie },
      });
      expect(owner.statusCode).toBe(200);

      const vendor = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/ingest/status',
        cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      });
      expect(vendor.statusCode).toBe(403);
      expect(vendor.json().code).toBe('FORBIDDEN');

      const anonymous = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/ingest/status',
      });
      expect(anonymous.statusCode).toBe(401);
    });

    /* ---------------------------------------------------------------- *
     * Historia 2: posición viva y flujo (E05-REQ-16..25)
     * ---------------------------------------------------------------- */

    async function createTelemetryUnit(code: string, imei: string | null) {
      const unit = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate) VALUES ($1, $2) RETURNING id`,
        [code, `${code}-PL`],
      );
      const unitId = unit.rows[0]!.id;
      if (imei !== null) {
        await pool.query(`INSERT INTO devices (imei, unit_id) VALUES ($1, $2)`, [imei, unitId]);
      }
      return unitId;
    }

    async function liveRow(unitId: string) {
      const res = await pool.query<{
        lat: string;
        lng: string;
        origin_time: Date;
        source: string;
        seq: string;
        point_id: string;
      }>(
        `SELECT lat, lng, origin_time, source, seq, point_id
           FROM unit_live_position
          WHERE unit_id = $1`,
        [unitId],
      );
      return res.rows[0] ?? null;
    }

    async function currentSeq(): Promise<number> {
      const res = await pool.query<{ last_seq: string }>(
        `SELECT last_seq FROM telemetry_stream_seq WHERE id = 1`,
      );
      return Number(res.rows[0]!.last_seq);
    }

    async function alertCount(unitId: string): Promise<number> {
      const res = await pool.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM alerts WHERE unit_id = $1`,
        [unitId],
      );
      return Number(res.rows[0]!.total);
    }

    it('advances the live position only with a newer origin time (E05-REQ-16, E05-REQ-17, INV-1, INV-6)', async () => {
      const liveUnitId = await createTelemetryUnit('TEL-LIVE-01', '356938035643820');
      const start = new Date(Date.now() - 40 * 60_000);
      const newer = new Date(start.getTime() + 10 * 60_000);

      await push(forwarded(start.toISOString(), { latitude: 21.12, longitude: -101.62 }, '356938035643820'));
      const first = await liveRow(liveUnitId);
      expect(first).not.toBeNull();
      expect(first!.source).toBe('localizador');
      expect(new Date(first!.origin_time).toISOString()).toBe(start.toISOString());

      await push(forwarded(newer.toISOString(), { latitude: 21.121, longitude: -101.621 }, '356938035643820'));
      const second = await liveRow(liveUnitId);
      expect(new Date(second!.origin_time).toISOString()).toBe(newer.toISOString());
      expect(Number(second!.seq)).toBe(Number(first!.seq) + 1);
      expect(Number(second!.lat)).toBeCloseTo(21.121, 6);

      // Un lote de puntos atrasados: se inserta por su hora de origen, no mueve
      // la posición viva, no consume `seq` y no abre alertas (INV-6).
      const lateDay = new Date(Date.now() - 2 * 24 * 60 * 60_000);
      const partitionClient = await pool.connect();
      try {
        await ensureTelemetryPartitions(partitionClient, { now: lateDay, ahead: 1 });
      } finally {
        partitionClient.release();
      }
      const seqBeforeLate = await currentSeq();
      const alertsBefore = await alertCount(liveUnitId);

      const latePush = await push({
        positions: [
          forwarded(new Date(lateDay.getTime()).toISOString(), { latitude: 21.2, longitude: -101.7 }, '356938035643820'),
          forwarded(
            new Date(lateDay.getTime() + 10 * 60_000).toISOString(),
            { latitude: 21.21, longitude: -101.71 },
            '356938035643820',
          ),
        ],
      });
      expect(latePush.statusCode).toBe(200);
      expect(latePush.json().accepted).toBe(2);

      const afterLate = await liveRow(liveUnitId);
      expect(new Date(afterLate!.origin_time).toISOString()).toBe(newer.toISOString());
      expect(Number(afterLate!.seq)).toBe(Number(second!.seq));
      expect(await currentSeq()).toBe(seqBeforeLate);
      expect(await alertCount(liveUnitId)).toBe(alertsBefore);

      const lateRows = await pool.query<{ total: string }>(
        `SELECT count(*)::text AS total
           FROM telemetry_points
          WHERE unit_id = $1 AND origin_time < $2`,
        [liveUnitId, start.toISOString()],
      );
      expect(Number(lateRows.rows[0]!.total)).toBe(2);
    });

    it('stores a phone point covered by the localizer without moving the live position (E05-REQ-20, INV-1, INV-6)', async () => {
      const coveredUnitId = await createTelemetryUnit('TEL-LIVE-02', '356938035643821');
      const base = new Date(Date.now() - 20 * 60_000);
      const lat = 21.1219;
      const lng = -101.6824;
      await push(forwarded(base.toISOString(), { latitude: lat, longitude: lng }, '356938035643821'));
      const localizerRow = await liveRow(coveredUnitId);
      const seqBefore = await currentSeq();

      const phoneTime = new Date(base.getTime() + 40_000);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const outcome = await normalizeAndStore(client, {
          source: 'telefono',
          identity: 'telefono-operador-9',
          imei: null,
          unitId: coveredUnitId,
          originTime: phoneTime,
          // 0.00027° de latitud son ~30 m.
          lat: lat + 0.00027,
          lng,
          speedKmh: 12,
          headingDeg: 90,
          ignition: null,
          valid: true,
          accuracyM: 10,
        });
        expect(outcome.outcome).toBe('accepted');
        await client.query('COMMIT');
      } finally {
        client.release();
      }

      const afterCovered = await liveRow(coveredUnitId);
      expect(new Date(afterCovered!.origin_time).toISOString()).toBe(base.toISOString());
      expect(Number(afterCovered!.seq)).toBe(Number(localizerRow!.seq));
      expect(await currentSeq()).toBe(seqBefore);

      const phoneRows = await pool.query<{ total: string }>(
        `SELECT count(*)::text AS total
           FROM telemetry_points
          WHERE unit_id = $1 AND source = 'telefono' AND origin_time = $2`,
        [coveredUnitId, phoneTime.toISOString()],
      );
      expect(Number(phoneRows.rows[0]!.total)).toBe(1);

      // El pulso sí lo registra: la unidad está reportando por teléfono
      // (`E05-REQ-19`) aunque el pin se haya quedado en el localizador.
      const reporting = await pool.query<{ last_source: string; last_seen_at: Date }>(
        `SELECT last_source, last_seen_at FROM unit_reporting WHERE unit_id = $1`,
        [coveredUnitId],
      );
      expect(reporting.rows[0]!.last_source).toBe('telefono');
      expect(new Date(reporting.rows[0]!.last_seen_at).toISOString()).toBe(phoneTime.toISOString());

      // Un punto del teléfono fuera de la ventana de 50 m sí mueve la posición,
      // y la fila declara su fuente real (INV-1).
      const farTime = new Date(base.getTime() + 80_000);
      const farClient = await pool.connect();
      try {
        await farClient.query('BEGIN');
        await normalizeAndStore(farClient, {
          source: 'telefono',
          identity: 'telefono-operador-9',
          imei: null,
          unitId: coveredUnitId,
          originTime: farTime,
          lat: lat + 0.009,
          lng,
          speedKmh: null,
          headingDeg: null,
          ignition: null,
          valid: true,
          accuracyM: 10,
        });
        await farClient.query('COMMIT');
      } finally {
        farClient.release();
      }
      const afterFar = await liveRow(coveredUnitId);
      expect(new Date(afterFar!.origin_time).toISOString()).toBe(farTime.toISOString());
      expect(afterFar!.source).toBe('telefono');
      expect(Number(afterFar!.seq)).toBeGreaterThan(Number(localizerRow!.seq));
    });

    it('lists each active unit with its position and derives reporting from unit_reporting (E05-REQ-18, E05-REQ-19)', async () => {
      const reportingUnitId = await createTelemetryUnit('TEL-REP-01', '356938035643830');
      const silentUnitId = await createTelemetryUnit('TEL-REP-02', '356938035643831');
      const emptyUnitId = await createTelemetryUnit('TEL-REP-03', null);

      await pool.query(
        `INSERT INTO unit_reporting (unit_id, last_seen_at, last_valid_point_at, last_source)
         VALUES ($1, now() - interval '5 minutes', now() - interval '5 minutes', 'localizador')
         ON CONFLICT (unit_id) DO UPDATE
           SET last_seen_at = EXCLUDED.last_seen_at,
               last_valid_point_at = EXCLUDED.last_valid_point_at,
               last_source = EXCLUDED.last_source`,
        [reportingUnitId],
      );
      await pool.query(
        `INSERT INTO unit_reporting (unit_id, last_seen_at, last_valid_point_at, last_source)
         VALUES ($1, now() - interval '30 minutes', now() - interval '30 minutes', 'telefono')
         ON CONFLICT (unit_id) DO UPDATE
           SET last_seen_at = EXCLUDED.last_seen_at,
               last_valid_point_at = EXCLUDED.last_valid_point_at,
               last_source = EXCLUDED.last_source`,
        [silentUnitId],
      );

      const sessionHash = crypto.createHash('sha256').update(supervisorCookie, 'utf8').digest();
      const expiresBeforeUnits = await pool.query<{ expires_at: Date }>(
        `SELECT expires_at FROM sessions WHERE token_hash = $1`,
        [sessionHash],
      );

      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/units',
        cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
      });
      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.serverTime).toBeTruthy();
      expect(typeof body.seq).toBe('number');

      const byCode = new Map(
        (body.units as Array<Record<string, unknown>>).map((unit) => [unit.code, unit]),
      );
      expect(byCode.get('TEL-REP-01')).toMatchObject({
        unitId: reportingUnitId,
        position: null,
        reporting: { status: 'reportando', lastSource: 'localizador' },
      });
      expect(byCode.get('TEL-REP-02')).toMatchObject({
        unitId: silentUnitId,
        position: null,
        reporting: { status: 'mudo' },
      });
      expect(byCode.get('TEL-REP-03')).toMatchObject({
        unitId: emptyUnitId,
        position: null,
        reporting: {
          status: 'sin_telemetria',
          lastSeenAt: null,
          lastValidPointAt: null,
          lastSource: null,
        },
      });

      // La reconciliación del mapa no desliza la sesión: `GET /telemetry/units`
      // es un lector periódico y una conexión abierta no mantiene viva la
      // sesión (AD-14, E05-REQ-19).
      const expiresAfterUnits = await pool.query<{ expires_at: Date }>(
        `SELECT expires_at FROM sessions WHERE token_hash = $1`,
        [sessionHash],
      );
      expect(new Date(expiresAfterUnits.rows[0]!.expires_at).toISOString()).toBe(
        expiresBeforeUnits.rows[0]!.expires_at.toISOString(),
      );

      const ownerResponse = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/units',
        cookies: { [SESSION_COOKIE_NAME]: ownerCookie },
      });
      expect(ownerResponse.statusCode).toBe(200);

      const vendorResponse = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/units',
        cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      });
      expect(vendorResponse.statusCode).toBe(403);
    });

    it('serves the snapshot first, emits an alert delta by seq and never slides the session (E05-REQ-21..24)', async () => {
      const streamRole = await pool.query<{ id: string }>(
        `INSERT INTO users (username, full_name, password_hash, role, status, must_change_password)
         VALUES ('t.flujo', 'Supervisora del flujo', $1, 'supervisor', 'active', false)
         RETURNING id`,
        [await hashPassword('FlujoSupervisor123!')],
      );
      const streamSession = await createSession(pool, streamRole.rows[0]!.id);
      const streamCookie = streamSession!.rawToken;
      const expiresBefore = streamSession!.expiresAt.toISOString();

      const streamApp = await buildApp({
        pool,
        cookieSecure: false,
        appTimezone: 'America/Mexico_City',
        internalApiToken: 'itest-internal-token',
        telemetryStream: {
          pollMs: 50,
          heartbeatMs: 100,
          // Sin revalidación durante esta prueba: la sesión no puede cortar el
          // flujo antes de leer los deltas.
          sessionRecheckMs: 60_000,
        },
      });
      await streamApp.ready();

      const unit = await pool.query<{ id: string }>(
        `SELECT id FROM units WHERE code = 'TEL-LIVE-01'`,
      );
      const alertUnitId = unit.rows[0]!.id;

      const seedAlert = async (dedupeKey: string) => {
        const seqRes = await pool.query<{ last_seq: string }>(
          `UPDATE telemetry_stream_seq SET last_seq = last_seq + 1 WHERE id = 1 RETURNING last_seq`,
        );
        const seq = Number(seqRes.rows[0]!.last_seq);
        const alert = await pool.query<{ id: string }>(
          `INSERT INTO alerts (type, status, unit_id, origin_time, dedupe_key, detail, seq)
           VALUES ('demora', 'activa', $1, now(), $2, '{}'::jsonb, $3)
           RETURNING id`,
          [alertUnitId, dedupeKey, seq],
        );
        return { id: alert.rows[0]!.id, seq };
      };

      const seeded = await seedAlert(`demora:prueba:${Date.now()}`);

      const base = await streamApp.listen({ port: 0, host: '127.0.0.1' });
      const controller = new AbortController();
      try {
        const response = await fetch(`${base}/api/v1/telemetry/stream`, {
          headers: {
            cookie: `${SESSION_COOKIE_NAME}=${streamCookie}`,
            'last-event-id': '1',
          },
          signal: controller.signal,
        });
        expect(response.status).toBe(200);
        expect(response.headers.get('content-type')).toContain('text/event-stream');
        const reader = response.body!.getReader();
        const decoder = new TextDecoder();
        let text = '';
        const until = async (matcher: (value: string) => boolean, timeoutMs = 4000) => {
          const deadline = Date.now() + timeoutMs;
          while (Date.now() < deadline && !matcher(text)) {
            const result = await Promise.race([
              reader.read(),
              new Promise<{ done: true; value: undefined }>((resolve) => {
                setTimeout(
                  () => resolve({ done: true, value: undefined }),
                  Math.max(1, deadline - Date.now()),
                );
              }),
            ]);
            if (result.done) break;
            text += decoder.decode(result.value, { stream: true });
          }
          return text;
        };

        text = await until((value) => value.includes('event: snapshot'));
        // Siempre hay `snapshot`, aunque el cliente reconecte con un cursor.
        expect(text.split('\n\n')[0]).toContain('event: snapshot');
        expect(text).toContain(seeded.id);

        const second = await seedAlert(`demora:prueba:${Date.now()}:b`);
        text = await until((value) => value.includes('event: alert'));
        expect(text).toContain('event: alert');
        expect(text).toContain(`id: ${second.seq}`);

        controller.abort();
      } finally {
        controller.abort();
        await streamApp.close();
      }

      // El flujo no deslizó la sesión (AD-14, AD-33).
      const after = await pool.query<{ expires_at: Date }>(
        `SELECT expires_at FROM sessions WHERE token_hash = $1`,
        [crypto.createHash('sha256').update(streamCookie, 'utf8').digest()],
      );
      expect(new Date(after.rows[0]!.expires_at).toISOString()).toBe(expiresBefore);

      // Sesión revocada con el flujo abierto: evento `session` y cierre.
      const revocationApp = await buildApp({
        pool,
        cookieSecure: false,
        appTimezone: 'America/Mexico_City',
        internalApiToken: 'itest-internal-token',
        telemetryStream: { pollMs: 50, heartbeatMs: 500, sessionRecheckMs: 50 },
      });
      await revocationApp.ready();
      const revocationBase = await revocationApp.listen({ port: 0, host: '127.0.0.1' });
      const revocationController = new AbortController();
      try {
        const response = await fetch(`${revocationBase}/api/v1/telemetry/stream`, {
          headers: { cookie: `${SESSION_COOKIE_NAME}=${streamCookie}` },
          signal: revocationController.signal,
        });
        expect(response.status).toBe(200);
        const reader = response.body!.getReader();
        const decoder = new TextDecoder();
        let text = '';
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline && !text.includes('event: session')) {
          const result = await Promise.race([
            reader.read(),
            new Promise<{ done: true; value: undefined }>((resolve) => {
              setTimeout(() => resolve({ done: true, value: undefined }), 200);
            }),
          ]);
          if (result.done) break;
          text += decoder.decode(result.value, { stream: true });
          if (!text.includes('event: snapshot')) continue;
          await pool.query(
            `UPDATE sessions SET revoked_at = now() WHERE token_hash = $1`,
            [crypto.createHash('sha256').update(streamCookie, 'utf8').digest()],
          );
        }
        expect(text).toContain('event: session');
        expect(text).toContain('"reason":"revoked"');
      } finally {
        revocationController.abort();
        await revocationApp.close();
      }
    });

    /* ---------------------------------------------------------------- *
     * Historia 3: geocercas, arranque por salida y alertas (E05-REQ-26..39)
     * ---------------------------------------------------------------- */

    describe('Geocercas, arranque y alertas (E05-REQ-26..39)', () => {
      const TZ = 'America/Mexico_City';
      const CENTER = { lat: 21.10421, lng: -101.62184 };
      let operatorId: string;
      let authorId: string;
      let corralonId: string | null = null;

      /** Un punto ~,45 m al este: fuera de un radio de 200 m sin salir del mapa. */
      const nearby = (base: Date, seconds: number, lat = CENTER.lat, lng = CENTER.lng) =>
        new Date(base.getTime() + seconds * 1000);

      /**
       * 10:00 local de un día completo, en UTC. Los casos del arranque por
       * telemetría se anclan a una hora fija del día operativo en vez de
       * `now - X`: así la salida, su llegada y la salida planeada caen siempre
       * en el mismo día operativo y el guardián no rechaza el arranque cuando la
       * suite corre cerca de la medianoche.
       *
       * Si la corrida ocurre antes de esa hora se usa el mismo bloque del día
       * anterior: un punto con hora futura se cuarentena como
       * `fuera_de_ventana` y el caso dejaría de probar lo que dice probar.
       */
      function localMorningAnchor(now: Date = new Date()): Date {
        const atTen = (date: string): Date =>
          new Date(new Date(dayRangeInTimezone(TZ, date).from).getTime() + 10 * 3_600_000);
        const today = getTodayInTimezone(TZ, now);
        const anchor = atTen(today);
        if (anchor.getTime() <= now.getTime()) return anchor;
        // Una hora antes de la medianoche local cae en el día anterior.
        const dayStart = new Date(dayRangeInTimezone(TZ, today).from);
        return atTen(getTodayInTimezone(TZ, new Date(dayStart.getTime() - 3_600_000)));
      }

      async function createUnitWithDevice(code: string, imei: string): Promise<string> {
        const unit = await pool.query<{ id: string }>(
          `INSERT INTO units (code, plate) VALUES ($1, $2) RETURNING id`,
          [code, `${code}-PL`],
        );
        const unitId = unit.rows[0]!.id;
        await pool.query(`INSERT INTO devices (imei, unit_id) VALUES ($1, $2)`, [imei, unitId]);
        return unitId;
      }

      async function createTrip(options: {
        unitId: string;
        status: 'asignado' | 'en_curso' | 'cancelado';
        plannedDepartureAt: Date;
        startedAt?: Date | null;
        /** Fecha operativa explícita: una salida a las 23:58 pertenece al día anterior. */
        operationalDate?: string;
      }): Promise<string> {
        const operationalDate =
          options.operationalDate ?? getTodayInTimezone(TZ, options.plannedDepartureAt);
        const next = await pool.query<{ next: number }>(
          `SELECT coalesce(max(trip_number), 0) + 1 AS next
             FROM trips
            WHERE operational_date = $1`,
          [operationalDate],
        );
        const startedAt = options.startedAt ?? null;
        const trip = await pool.query<{ id: string }>(
          `INSERT INTO trips (
             operational_date, trip_number, unit_id, operator_id, status,
             planned_departure_at, planned_return_at, started_at, started_by,
             start_source, created_by
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           RETURNING id`,
          [
            operationalDate,
            Number(next.rows[0]!.next),
            options.unitId,
            operatorId,
            options.status,
            options.plannedDepartureAt,
            new Date(options.plannedDepartureAt.getTime() + 4 * 3600_000),
            startedAt,
            startedAt === null ? null : authorId,
            startedAt === null ? null : 'manual',
            authorId,
          ],
        );
        return trip.rows[0]!.id;
      }

      async function addRoute(
        tripId: string,
        version: number,
        geometry: Array<{ lat: number; lng: number }>,
      ): Promise<void> {
        await pool.query(
          `INSERT INTO trip_planned_routes (
             trip_id, version, is_current, order_mode, osrm_service, geometry, legs,
             total_duration_seconds, total_distance_meters, service_seconds, computed_at
           )
           VALUES ($1, $2, true, 'propuesto', 'trip', $3::jsonb, '[]'::jsonb, 3600, 50000, 0, now())`,
          [tripId, version, JSON.stringify(geometry)],
        );
      }

      async function addStop(
        tripId: string,
        sequence: number,
        lat: number | null,
        lng: number | null,
        etaAt: Date | null,
      ): Promise<string> {
        const stop = await pool.query<{ id: string }>(
          `INSERT INTO trip_stops (
             trip_id, sequence, stop_type, label, lat, lng, service_minutes, eta_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, 15, $7)
           RETURNING id`,
          [
            tripId,
            sequence,
            lat === null ? 'comida' : 'entrega',
            lat === null ? 'Comida' : `Parada ${sequence}`,
            lat,
            lng,
            etaAt,
          ],
        );
        return stop.rows[0]!.id;
      }

      /** Salida o entrada del corralón ya registrada: la evidencia del hecho. */
      async function addCorralonEvent(
        unitId: string,
        tripId: string | null,
        event: 'entrada' | 'salida',
        originTime: Date,
      ): Promise<void> {
        await pool.query(
          `INSERT INTO geofence_events (
             unit_id, trip_id, geofence_kind, geofence_key, event, origin_time, point_id
           )
           VALUES ($1, $2, 'corralon', $3, $4, $5, $6)`,
          [unitId, tripId, `corralon:${corralonId}`, event, originTime, crypto.randomUUID()],
        );
      }

      /** Entrada de una parada: la evidencia de la visita. */
      async function addStopEntry(
        unitId: string,
        tripId: string,
        stopId: string,
        originTime: Date,
      ): Promise<void> {
        await pool.query(
          `INSERT INTO geofence_events (
             unit_id, trip_id, geofence_kind, geofence_key, event, origin_time, point_id
           )
           VALUES ($1, $2, 'parada', $3, 'entrada', $4, $5)`,
          [unitId, tripId, `parada:${stopId}`, originTime, crypto.randomUUID()],
        );
      }

      /** Un punto válido guardado sin pasar por la evaluación de geocercas. */
      async function addValidPoint(unitId: string, originTime: Date): Promise<void> {
        await pool.query(
          `INSERT INTO telemetry_points (unit_id, source, origin_time, lat, lng, valid, content_hash)
           VALUES ($1, 'localizador', $2, $3, $4, true,
                   decode(md5($1::uuid::text || $2::timestamptz::text), 'hex'))`,
          [unitId, originTime, CENTER.lat, CENTER.lng],
        );
      }

      async function activeAlerts(unitId: string, type?: string) {
        const res = await pool.query<{ id: string; type: string; status: string; dedupe_key: string; origin_time: Date; resolved_by: string | null; resolution_note: string | null }>(
          `SELECT id, type, status, dedupe_key, origin_time, resolved_by, resolution_note
             FROM alerts
            WHERE unit_id = $1
              AND ($2::text IS NULL OR type = $2)
            ORDER BY origin_time ASC`,
          [unitId, type ?? null],
        );
        return res.rows;
      }

      beforeAll(async () => {
        const operator = await pool.query<{ id: string }>(
          `INSERT INTO operators (full_name) VALUES ('Operador de geocercas') RETURNING id`,
        );
        operatorId = operator.rows[0]!.id;
        const author = await pool.query<{ id: string }>(
          `INSERT INTO users (username, full_name, password_hash, role, status, must_change_password)
           VALUES ('t.geoautor', 'Autor de geocercas', $1, 'supervisor', 'active', false)
           RETURNING id`,
          [await hashPassword('GeoCercas123!')],
        );
        authorId = author.rows[0]!.id;

        // Un run filtrado de esta suite no ejecuta el alta de empresa de E01 y
        // el pedido de la parada necesita el centro configurado; en una corrida
        // completa esto no cambia nada.
        await pool.query(`INSERT INTO company_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
        await pool.query(
          `UPDATE company_settings
              SET dist_center_lat = coalesce(dist_center_lat, $1),
                  dist_center_lng = coalesce(dist_center_lng, $2)
            WHERE id = 1`,
          [CENTER.lat, CENTER.lng],
        );

        // El corralón del despliegue: la fila que la migración no sembró porque
        // el centro se configuró después.
        const existing = await pool.query<{ id: string }>(
          `SELECT id FROM geofences WHERE kind = 'corralon' AND is_active LIMIT 1`,
        );
        if (existing.rows[0]) {
          corralonId = existing.rows[0].id;
        } else {
          const corralon = await pool.query<{ id: string }>(
            `INSERT INTO geofences (kind, name, lat, lng, radius_m)
             VALUES ('corralon', 'Corralón de pruebas', $1, $2, 200)
             RETURNING id`,
            [CENTER.lat, CENTER.lng],
          );
          corralonId = corralon.rows[0]!.id;
        }
      });

      it('arranca el viaje asignado al salir del corralón y deja la evidencia sin bitácora (E05-REQ-38, INV-3)', async () => {
        const unitId = await createUnitWithDevice('TEL-GEO-01', '356938035643840');
        // Salida, llegada y salida planeada en el mismo día operativo.
        const base = localMorningAnchor();
        const inside = nearby(base, 0);
        const exit = nearby(base, 5 * 60);
        const tripId = await createTrip({
          unitId,
          status: 'asignado',
          plannedDepartureAt: nearby(exit, 40 * 60),
        });

        await push(forwarded(inside.toISOString(), { latitude: CENTER.lat, longitude: CENTER.lng }, '356938035643840'));
        const beforeExit = await pool.query<{ status: string }>(
          `SELECT status FROM trips WHERE id = $1`,
          [tripId],
        );
        expect(beforeExit.rows[0]!.status).toBe('asignado');

        const response = await push(
          forwarded(exit.toISOString(), { latitude: CENTER.lat + 0.004, longitude: CENTER.lng }, '356938035643840'),
        );
        expect(response.statusCode).toBe(200);

        const trip = await pool.query<{
          status: string;
          started_at: Date | null;
          started_by: string | null;
          start_source: string | null;
        }>(`SELECT status, started_at, started_by, start_source FROM trips WHERE id = $1`, [tripId]);
        expect(trip.rows[0]!.status).toBe('en_curso');
        expect(new Date(trip.rows[0]!.started_at!).toISOString()).toBe(exit.toISOString());
        expect(trip.rows[0]!.started_by).toBeNull();
        expect(trip.rows[0]!.start_source).toBe('telemetria');

        const events = await pool.query<{ event: string; origin_time: Date }>(
          `SELECT event, origin_time
             FROM geofence_events
            WHERE trip_id = $1 AND geofence_kind = 'corralon'`,
          [tripId],
        );
        expect(events.rows.map((row) => row.event)).toEqual(['salida']);
        expect(new Date(events.rows[0]!.origin_time).toISOString()).toBe(exit.toISOString());

        const audit = await pool.query<{ total: string }>(
          `SELECT count(*)::text AS total
             FROM dispatch_events
            WHERE entity_type = 'trip' AND entity_id = $1`,
          [tripId],
        );
        expect(Number(audit.rows[0]!.total)).toBe(0);

        // El punto de la salida cuenta como telemetría viva: no hay aviso mudo.
        expect(await activeAlerts(unitId, 'arranque_sin_telemetria')).toHaveLength(0);
      });

      it('no arranca cuando la salida ocurre tres horas antes de la salida planeada (E05-REQ-38)', async () => {
        const unitId = await createUnitWithDevice('TEL-GEO-02', '356938035643841');
        // Mismo día operativo que la salida planeada: lo que decide es la
        // ventana de sesenta minutos, no la fecha del viaje.
        const base = localMorningAnchor();
        const inside = nearby(base, 0);
        const exit = nearby(base, 5 * 60);
        const tripId = await createTrip({
          unitId,
          status: 'asignado',
          plannedDepartureAt: nearby(exit, 3 * 3600_000),
        });

        await push(forwarded(inside.toISOString(), { latitude: CENTER.lat, longitude: CENTER.lng }, '356938035643841'));
        await push(forwarded(exit.toISOString(), { latitude: CENTER.lat + 0.004, longitude: CENTER.lng }, '356938035643841'));

        const trip = await pool.query<{ status: string }>(`SELECT status FROM trips WHERE id = $1`, [tripId]);
        expect(trip.rows[0]!.status).toBe('asignado');
      });

      it('recupera el arranque de una salida que cruzó la medianoche y no arranca señuelos (E05-REQ-38)', async () => {
        const now = new Date();
        const exit = new Date(now.getTime() - 6 * 60_000);
        const exitDate = getTodayInTimezone(TZ, exit);
        const notified: Array<{ unitId: string; occurredAt: Date }> = [];

        // El viaje pertenece al día operativo del hecho: aunque la corrida caiga
        // después de la medianoche, se recupera con la hora de la salida.
        const realUnit = await createUnitWithDevice('TEL-GEO-14', '356938035643853');
        const realTrip = await createTrip({
          unitId: realUnit,
          status: 'asignado',
          plannedDepartureAt: new Date(exit.getTime() + 2 * 60_000),
          operationalDate: exitDate,
        });
        await addCorralonEvent(realUnit, realTrip, 'salida', exit);

        // El notificador real pide el arranque a E02; el doble lo confirma y
        // marca el viaje, como haría la costura.
        const notifier = async (signal: {
          unitId: string;
          occurredAt: Date;
        }): Promise<{ started: boolean }> => {
          notified.push(signal);
          await pool.query(
            `UPDATE trips SET status = 'en_curso', started_at = $2 WHERE id = $1`,
            [realTrip, signal.occurredAt],
          );
          return { started: true };
        };

        // Señuelo 1: la salida pertenece a otro viaje de la misma unidad.
        const decoyUnit = await createUnitWithDevice('TEL-GEO-15', '356938035643854');
        const cancelledTrip = await createTrip({
          unitId: decoyUnit,
          status: 'cancelado',
          plannedDepartureAt: new Date(exit.getTime() + 2 * 60_000),
          operationalDate: exitDate,
        });
        await createTrip({
          unitId: decoyUnit,
          status: 'asignado',
          plannedDepartureAt: new Date(exit.getTime() + 2 * 60_000),
          operationalDate: exitDate,
        });
        await addCorralonEvent(decoyUnit, cancelledTrip, 'salida', exit);

        // Señuelo 2: la salida quedó fuera de la compuerta de 60 min.
        const earlyUnit = await createUnitWithDevice('TEL-GEO-18', '356938035643857');
        const earlyTrip = await createTrip({
          unitId: earlyUnit,
          status: 'asignado',
          plannedDepartureAt: new Date(exit.getTime() + 3 * 3600_000),
          operationalDate: exitDate,
        });
        await addCorralonEvent(earlyUnit, earlyTrip, 'salida', exit);

        // Señuelo 3: la salida es de otro día operativo que el del viaje.
        const otherDayUnit = await createUnitWithDevice('TEL-GEO-19', '356938035643858');
        const otherDayTrip = await createTrip({
          unitId: otherDayUnit,
          status: 'asignado',
          plannedDepartureAt: new Date(exit.getTime() + 2 * 60_000),
          operationalDate: getTodayInTimezone(TZ, new Date(exit.getTime() - 26 * 3600_000)),
        });
        await addCorralonEvent(otherDayUnit, otherDayTrip, 'salida', exit);

        const result = await runPendingStartCheck({
          pool,
          appTimezone: TZ,
          notifier,
          now,
        });

        expect(result.skipped).toBe(false);
        expect(result.candidates).toBe(1);
        expect(result.started).toBe(1);
        expect(result.failed).toBe(0);
        // La fecha del hecho, no la del reloj: la salida es la hora con la que se
        // pide el arranque y la evidencia se correlaciona por viaje.
        expect(notified).toEqual([{ unitId: realUnit, occurredAt: exit }]);
      });

      it('no solapa dos recuperaciones de arranque y no duplica la notificación (E05-REQ-38)', async () => {
        const now = new Date();
        const exit = new Date(now.getTime() - 6 * 60_000);
        const unitId = await createUnitWithDevice('TEL-GEO-20', '356938035643859');
        const tripId = await createTrip({
          unitId,
          status: 'asignado',
          plannedDepartureAt: new Date(exit.getTime() + 2 * 60_000),
          operationalDate: getTodayInTimezone(TZ, exit),
        });
        await addCorralonEvent(unitId, tripId, 'salida', exit);

        const notified: string[] = [];
        const notifier = async (signal: { unitId: string }): Promise<{ started: boolean }> => {
          notified.push(signal.unitId);
          // La llamada es lenta: la segunda corrida llega con el lock tomado.
          await new Promise((resolve) => setTimeout(resolve, 150));
          return { started: true };
        };

        const [first, second] = await Promise.all([
          runPendingStartCheck({ pool, appTimezone: TZ, notifier, now }),
          runPendingStartCheck({ pool, appTimezone: TZ, notifier, now }),
        ]);

        const runs = [first, second];
        expect(runs.filter((run) => run.skipped)).toHaveLength(1);
        expect(notified).toEqual([unitId]);
      });

      it('abre el aviso mudo que no se pudo escribir en el siguiente chequeo horario (E05-REQ-32)', async () => {
        const now = new Date();
        const startedAt = new Date(now.getTime() - 30 * 60_000);

        // Arrancó sin punto válido previo y sin su aviso: el fallo deja de ser
        // definitivo.
        const muteUnit = await createUnitWithDevice('TEL-GEO-16', '356938035643855');
        const muteTrip = await createTrip({
          unitId: muteUnit,
          status: 'en_curso',
          plannedDepartureAt: startedAt,
          startedAt,
        });
        // Con un punto válido en la ventana previa no hay aviso.
        const heardUnit = await createUnitWithDevice('TEL-GEO-21', '356938035643860');
        await createTrip({
          unitId: heardUnit,
          status: 'en_curso',
          plannedDepartureAt: startedAt,
          startedAt,
        });
        await addValidPoint(heardUnit, new Date(startedAt.getTime() - 2 * 60_000));
        // Un aviso ya decidido no se reabre.
        const decidedUnit = await createUnitWithDevice('TEL-GEO-22', '356938035643861');
        const decidedTrip = await createTrip({
          unitId: decidedUnit,
          status: 'en_curso',
          plannedDepartureAt: startedAt,
          startedAt,
        });
        const seqRes = await pool.query<{ last_seq: string }>(
          `UPDATE telemetry_stream_seq SET last_seq = last_seq + 1 WHERE id = 1 RETURNING last_seq`,
        );
        await pool.query(
          `INSERT INTO alerts (type, status, unit_id, trip_id, origin_time, dedupe_key, detail, seq)
           VALUES ('arranque_sin_telemetria', 'descartada', $1, $2, $3, $4, '{}'::jsonb, $5)`,
          [decidedUnit, decidedTrip, startedAt, `arranque:${decidedTrip}`, Number(seqRes.rows[0]!.last_seq)],
        );
        // Un arranque de hace dos días queda fuera de la ventana de recuperación.
        const oldUnit = await createUnitWithDevice('TEL-GEO-23', '356938035643862');
        const oldStartedAt = new Date(now.getTime() - 48 * 3600_000);
        await createTrip({
          unitId: oldUnit,
          status: 'en_curso',
          plannedDepartureAt: oldStartedAt,
          startedAt: oldStartedAt,
        });

        const first = await runMuteStartCheck({ pool, now });
        expect(first.skipped).toBe(false);

        const warnings = async (unitId: string) => {
          const res = await pool.query<{
            status: string;
            dedupe_key: string;
            origin_time: Date;
            detail: { startedAt?: string; windowMinutes?: number };
          }>(
            `SELECT status, dedupe_key, origin_time, detail
               FROM alerts
              WHERE unit_id = $1 AND type = 'arranque_sin_telemetria'`,
            [unitId],
          );
          return res.rows;
        };

        const muteWarnings = await warnings(muteUnit);
        expect(muteWarnings).toHaveLength(1);
        expect(muteWarnings[0]!.status).toBe('activa');
        expect(muteWarnings[0]!.dedupe_key).toBe(`arranque:${muteTrip}`);
        // La hora del aviso es la del arranque, no la del chequeo.
        expect(new Date(muteWarnings[0]!.origin_time).toISOString()).toBe(startedAt.toISOString());
        expect(muteWarnings[0]!.detail).toMatchObject({
          startedAt: startedAt.toISOString(),
          windowMinutes: 30,
        });

        expect(await warnings(heardUnit)).toHaveLength(0);
        const decidedWarnings = await warnings(decidedUnit);
        expect(decidedWarnings).toHaveLength(1);
        expect(decidedWarnings[0]!.status).toBe('descartada');
        expect(await warnings(oldUnit)).toHaveLength(0);

        // Repetir el chequeo no duplica ni reabre.
        const second = await runMuteStartCheck({ pool, now });
        expect(second.opened).toBe(0);
        expect(await warnings(muteUnit)).toHaveLength(1);
      });

      it('recupera el aviso mudo de un arranque manual después de la medianoche (E05-REQ-32)', async () => {
        const now = new Date();
        const localDate = getTodayInTimezone(TZ, now);
        // La salida manual ocurre después de la medianoche de un viaje fechado el
        // día operativo anterior: no hay punto válido ni aviso. La ventana es
        // sobre `started_at` —24 h—, así que la fecha operativa no lo descarta.
        const midnight = await pool.query<{ at: Date }>(
          `SELECT ($1::date::timestamp AT TIME ZONE $2) AS at`,
          [localDate, TZ],
        );
        const midnightAt = new Date(midnight.rows[0]!.at);
        const startedAt = new Date(
          Math.min(now.getTime() - 60_000, midnightAt.getTime() + 5 * 60_000),
        );
        const tripDate = getTodayInTimezone(TZ, new Date(startedAt.getTime() - 24 * 3600_000));
        expect(tripDate).not.toBe(getTodayInTimezone(TZ, startedAt));

        const unitId = await createUnitWithDevice('TEL-GEO-24', '356938035643863');
        const tripId = await createTrip({
          unitId,
          status: 'en_curso',
          plannedDepartureAt: startedAt,
          startedAt,
          operationalDate: tripDate,
        });

        await runMuteStartCheck({ pool, now });

        const warnings = await pool.query<{ dedupe_key: string; origin_time: Date }>(
          `SELECT dedupe_key, origin_time
             FROM alerts
            WHERE unit_id = $1 AND type = 'arranque_sin_telemetria'`,
          [unitId],
        );
        expect(warnings.rows).toHaveLength(1);
        expect(warnings.rows[0]!.dedupe_key).toBe(`arranque:${tripId}`);
        expect(new Date(warnings.rows[0]!.origin_time).toISOString()).toBe(
          startedAt.toISOString(),
        );
      });

      it('abre el aviso de arranque mudo y lo resuelve con un punto válido (E05-REQ-32, INV-3)', async () => {
        const unitId = await createUnitWithDevice('TEL-GEO-03', '356938035643842');
        const lastPoint = new Date(Date.now() - 70 * 60_000);
        const startedAt = new Date(Date.now() - 20 * 60_000);
        const tripId = await createTrip({
          unitId,
          status: 'asignado',
          plannedDepartureAt: startedAt,
        });

        await push(forwarded(lastPoint.toISOString(), { latitude: CENTER.lat, longitude: CENTER.lng }, '356938035643842'));

        const started = await app.inject({
          method: 'POST',
          url: '/api/v1/internal/dispatch/trips/start-by-unit',
          headers: { 'x-internal-token': INTERNAL_TOKEN },
          payload: { unitId, occurredAt: startedAt.toISOString() },
        });
        expect(started.statusCode).toBe(200);
        expect(started.json().started).toBe(true);

        const warning = await activeAlerts(unitId, 'arranque_sin_telemetria');
        expect(warning).toHaveLength(1);
        expect(warning[0]!.status).toBe('activa');
        expect(warning[0]!.dedupe_key).toBe(`arranque:${tripId}`);
        expect(new Date(warning[0]!.origin_time).toISOString()).toBe(startedAt.toISOString());

        // Un punto válido dentro de los treinta minutos siguientes la resuelve.
        await push(
          forwarded(
            new Date(Date.now() - 10 * 60_000).toISOString(),
            { latitude: CENTER.lat + 0.01, longitude: CENTER.lng + 0.01 },
            '356938035643842',
          ),
        );
        const resolved = await activeAlerts(unitId, 'arranque_sin_telemetria');
        expect(resolved).toHaveLength(1);
        expect(resolved[0]!.status).toBe('resuelta');
        expect(resolved[0]!.resolved_by).toBeNull();
        expect(resolved[0]!.resolution_note).toBeTruthy();
      });

      it('abre una sola alerta de corredor por salida y la resuelve al volver (E05-REQ-28, E05-REQ-29, E05-REQ-34)', async () => {
        const unitId = await createUnitWithDevice('TEL-GEO-04', '356938035643843');
        const startedAt = new Date(Date.now() - 60 * 60_000);
        const tripId = await createTrip({ unitId, status: 'en_curso', plannedDepartureAt: startedAt, startedAt });
        await addRoute(tripId, 1, [
          { lat: 21.1, lng: -101.68 },
          { lat: 21.14, lng: -101.68 },
        ]);
        // La unidad empieza dentro del corredor: el primer punto fuera es un
        // cruce real y la salida se escribe una sola vez.
        await pool.query(
          `INSERT INTO unit_geofence_state (unit_id, geofence_key, inside, since, evidence_count)
           VALUES ($1, $2, true, $3, 0)`,
          [unitId, `corredor:${tripId}:1`, startedAt],
        );

        const first = new Date(Date.now() - 40 * 60_000);
        for (let index = 0; index < 5; index += 1) {
          await push(
            forwarded(
              nearby(first, index * 60).toISOString(),
              { latitude: 21.12, longitude: -101.66 },
              '356938035643843',
            ),
          );
        }

        const alerts = await activeAlerts(unitId, 'salida_de_corredor');
        expect(alerts).toHaveLength(1);
        expect(alerts[0]!.status).toBe('activa');
        expect(alerts[0]!.dedupe_key).toBe(
          `corredor:${tripId}:1:${Math.floor(first.getTime() / 1000)}`,
        );

        const exits = await pool.query<{ total: string }>(
          `SELECT count(*)::text AS total
             FROM geofence_events
            WHERE trip_id = $1 AND geofence_kind = 'corredor' AND event = 'salida'`,
          [tripId],
        );
        expect(Number(exits.rows[0]!.total)).toBe(1);

        await push(
          forwarded(
            nearby(first, 6 * 60).toISOString(),
            { latitude: 21.12, longitude: -101.68 },
            '356938035643843',
          ),
        );

        const afterReturn = await activeAlerts(unitId, 'salida_de_corredor');
        expect(afterReturn[0]!.status).toBe('resuelta');
        expect(afterReturn[0]!.resolved_by).toBeNull();
        expect(afterReturn[0]!.resolution_note).toBeTruthy();
      });

      it('deja las referencias a paradas como llaves blandas resueltas por la migración (E05-REQ-30)', async () => {
        // La migración 007 resuelve la llave por catálogo y la reemplaza: el
        // borrado de una parada no puede bloquear `trip_live` ni `alerts`.
        const fks = await pool.query<{ table: string; definition: string }>(
          `SELECT t.relname AS table, pg_get_constraintdef(c.oid) AS definition
             FROM pg_constraint c
             JOIN pg_class t ON t.oid = c.conrelid
             JOIN pg_class r ON r.oid = c.confrelid
            WHERE c.contype = 'f'
              AND r.relname = 'trip_stops'
              AND t.relname IN ('trip_live', 'alerts')
            ORDER BY t.relname ASC`,
        );
        expect(fks.rows.map((row) => row.table)).toEqual(['alerts', 'trip_live']);
        for (const row of fks.rows) {
          expect(row.definition).toContain('ON DELETE SET NULL');
        }
      });

      it('concluye la cancelación con la parada referenciada por trip_live y deja la proyección sin parada (E05-REQ-30)', async () => {
        const unitId = await createUnitWithDevice('TEL-GEO-08', '356938035643847');
        const startedAt = new Date(Date.now() - 30 * 60_000);
        const tripId = await createTrip({
          unitId,
          status: 'en_curso',
          plannedDepartureAt: startedAt,
          startedAt,
        });
        await addRoute(tripId, 1, [
          { lat: 21.1, lng: -101.68 },
          { lat: 21.14, lng: -101.68 },
        ]);
        const stopId = await addStop(tripId, 1, 21.12, -101.68, null);

        // Un pedido real del mostrador: el pin validado y el pedido guardado.
        const pin = await app.inject({
          method: 'POST',
          url: '/api/v1/orders/validate-pin',
          cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
          payload: { lat: 21.12, lng: -101.68 },
        });
        expect(pin.statusCode).toBe(200);
        const created = await app.inject({
          method: 'POST',
          url: '/api/v1/orders',
          cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
          payload: {
            erpFolio: `GEO-LIVE-${Date.now()}`,
            probableDeliveryDate: getTodayInTimezone(TZ),
            customerName: 'Ferretera de la Parada Proyectada',
            deliveryAddressText: 'Calle Proyección 8',
            contactPhone: '477 555 0808',
            deliveryWindowText: '09:00 a 13:00',
            lat: 21.12,
            lng: -101.68,
            validationId: pin.json().validationId,
          },
        });
        expect(created.statusCode, JSON.stringify(created.json())).toBe(201);
        const orderId = created.json().order.id as string;
        await pool.query(
          `INSERT INTO trip_stop_orders (trip_stop_id, order_id) VALUES ($1, $2)`,
          [stopId, orderId],
        );
        await pool.query(`UPDATE orders SET status = 'cancelacion_solicitada' WHERE id = $1`, [
          orderId,
        ]);

        // La proyección apunta a esa parada, como después de la primera
        // evaluación de geocercas.
        const seqRes = await pool.query<{ last_seq: string }>(
          `UPDATE telemetry_stream_seq SET last_seq = last_seq + 1 WHERE id = 1 RETURNING last_seq`,
        );
        await pool.query(
          `INSERT INTO trip_live (trip_id, next_stop_id, seq) VALUES ($1, $2, $3)`,
          [tripId, stopId, Number(seqRes.rows[0]!.last_seq)],
        );

        // Una demora real de esa parada: la alerta también la referencia.
        const alertSeq = await pool.query<{ last_seq: string }>(
          `UPDATE telemetry_stream_seq SET last_seq = last_seq + 1 WHERE id = 1 RETURNING last_seq`,
        );
        const demora = await pool.query<{ id: string }>(
          `INSERT INTO alerts (
             type, unit_id, trip_id, trip_stop_id, origin_time, dedupe_key, detail, seq
           )
           VALUES ('demora', $1, $2, $3, now(), $4, '{}'::jsonb, $5)
           RETURNING id`,
          [unitId, tripId, stopId, `demora:${tripId}:${stopId}`, Number(alertSeq.rows[0]!.last_seq)],
        );

        const concluded = await app.inject({
          method: 'POST',
          url: `/api/v1/dispatch/trips/${tripId}/conclude-cancellation`,
          cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
          payload: { orderId, reason: 'El cliente canceló la compra' },
        });
        // Antes de la llave blanda esto era una violación de llave foránea.
        expect(concluded.statusCode, JSON.stringify(concluded.json())).toBe(200);

        const live = await pool.query<{ next_stop_id: string | null }>(
          `SELECT next_stop_id FROM trip_live WHERE trip_id = $1`,
          [tripId],
        );
        expect(live.rows[0]!.next_stop_id).toBeNull();

        const stops = await pool.query<{ total: string }>(
          `SELECT count(*)::text AS total FROM trip_stops WHERE trip_id = $1`,
          [tripId],
        );
        expect(Number(stops.rows[0]!.total)).toBe(0);

        // La demora sobrevive sin parada: la decisión no se pierde porque el
        // plan cambió.
        const demoraAfter = await pool.query<{
          trip_stop_id: string | null;
          status: string;
        }>(`SELECT trip_stop_id, status FROM alerts WHERE id = $1`, [demora.rows[0]!.id]);
        expect(demoraAfter.rows[0]!.trip_stop_id).toBeNull();
        expect(demoraAfter.rows[0]!.status).toBe('activa');
      });

      it('registra entrada y salida de la parada sin mover el pedido y resuelve su demora (E05-REQ-26, E05-REQ-27, E05-REQ-30, E05-REQ-31)', async () => {
        const unitId = await createUnitWithDevice('TEL-GEO-05', '356938035643844');
        const startedAt = new Date(Date.now() - 90 * 60_000);
        const tripId = await createTrip({ unitId, status: 'en_curso', plannedDepartureAt: startedAt, startedAt });
        await addRoute(tripId, 1, [
          { lat: 21.1, lng: -101.68 },
          { lat: 21.14, lng: -101.68 },
        ]);
        const lateStop = await addStop(tripId, 1, 21.12, -101.68, new Date(Date.now() - 45 * 60_000));
        const nextStop = await addStop(tripId, 2, 21.15, -101.7, null);
        await addStop(tripId, 3, null, null, null);

        // Un pedido real en la parada: es lo que permite observar que el arribo
        // no mueve su estado (E05-REQ-27). Se crea con el patrón de mostrador
        // —validar el pin y guardar el pedido— y se liga a la parada.
        osrmMockHandler = async () =>
          new Response(
            JSON.stringify({
              code: 'Ok',
              routes: [
                {
                  duration: 900,
                  distance: 8000,
                  geometry: {
                    type: 'LineString',
                    coordinates: [
                      [-101.62184, 21.10421],
                      [-101.68, 21.12],
                    ],
                  },
                },
              ],
              waypoints: [{ distance: 5 }, { distance: 8 }],
            }),
            { status: 200 },
          );
        const pin = await app.inject({
          method: 'POST',
          url: '/api/v1/orders/validate-pin',
          cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
          payload: { lat: 21.12, lng: -101.68 },
        });
        expect(pin.statusCode).toBe(200);
        expect(pin.json().outcome).toBe('ruta_disponible');

        const createdOrder = await app.inject({
          method: 'POST',
          url: '/api/v1/orders',
          cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
          payload: {
            erpFolio: `GEO-${Date.now()}`,
            probableDeliveryDate: getTodayInTimezone(TZ),
            customerName: 'Ferretera de la Geocerca',
            deliveryAddressText: 'Calle Parada 1',
            contactPhone: '477 555 0101',
            deliveryWindowText: '09:00 a 13:00',
            lat: 21.12,
            lng: -101.68,
            validationId: pin.json().validationId,
          },
        });
        expect(createdOrder.statusCode).toBe(201);
        const orderId = createdOrder.json().order.id as string;
        await pool.query(
          `INSERT INTO trip_stop_orders (trip_stop_id, order_id) VALUES ($1, $2)`,
          [lateStop, orderId],
        );
        await pool.query(`UPDATE trip_stops SET delivery_point_id = $2 WHERE id = $1`, [
          lateStop,
          createdOrder.json().order.deliveryPointId,
        ]);
        const orderBefore = await pool.query<{ status: string }>(
          `SELECT status FROM orders WHERE id = $1`,
          [orderId],
        );
        expect(orderBefore.rows[0]!.status).toBe('capturado');

        const far = new Date(Date.now() - 10 * 60_000);
        await push(forwarded(far.toISOString(), { latitude: 21.3, longitude: -101.9 }, '356938035643844'));
        await push(
          forwarded(nearby(far, 60).toISOString(), { latitude: 21.3, longitude: -101.9 }, '356938035643844'),
        );

        const delays = await activeAlerts(unitId, 'demora');
        expect(delays).toHaveLength(1);
        expect(delays[0]!.status).toBe('activa');

        // La llegada a la parada resuelve su demora y avanza la siguiente.
        const arrivalTime = nearby(far, 120);
        await push(
          forwarded(
            arrivalTime.toISOString(),
            { latitude: 21.1201, longitude: -101.6801 },
            '356938035643844',
          ),
        );

        const afterArrival = await activeAlerts(unitId, 'demora');
        expect(afterArrival[0]!.status).toBe('resuelta');
        expect(afterArrival[0]!.resolved_by).toBeNull();

        const live = await pool.query<{ next_stop_id: string | null }>(
          `SELECT next_stop_id FROM trip_live WHERE trip_id = $1`,
          [tripId],
        );
        expect(live.rows[0]!.next_stop_id).toBe(nextStop);

        // Un segundo punto fuera del radio de la parada cierra el cruce con su
        // `salida`: las dos filas de `geofence_events` son la evidencia.
        const exitTime = nearby(far, 180);
        await push(
          forwarded(exitTime.toISOString(), { latitude: 21.13, longitude: -101.68 }, '356938035643844'),
        );

        const crossings = await pool.query<{
          event: string;
          origin_time: Date;
          point_id: string;
        }>(
          `SELECT event, origin_time, point_id
             FROM geofence_events
            WHERE unit_id = $1 AND geofence_key = $2
            ORDER BY origin_time ASC`,
          [unitId, `parada:${lateStop}`],
        );
        expect(crossings.rows.map((row) => row.event)).toEqual(['entrada', 'salida']);
        expect(crossings.rows.map((row) => new Date(row.origin_time).toISOString())).toEqual([
          arrivalTime.toISOString(),
          exitTime.toISOString(),
        ]);

        const crossingPoints = await pool.query<{ id: string; origin_time: Date }>(
          `SELECT id, origin_time
             FROM telemetry_points
            WHERE unit_id = $1 AND origin_time = ANY($2::timestamptz[])`,
          [unitId, [arrivalTime, exitTime]],
        );
        const pointIdByTime = new Map(
          crossingPoints.rows.map((row) => [new Date(row.origin_time).toISOString(), row.id]),
        );
        expect(crossings.rows[0]!.point_id).toBe(pointIdByTime.get(arrivalTime.toISOString()));
        expect(crossings.rows[1]!.point_id).toBe(pointIdByTime.get(exitTime.toISOString()));

        // El arribo no toca el pedido ni escribe bitácora (E05-REQ-27, INV-4).
        const orderAfter = await pool.query<{ status: string }>(
          `SELECT status FROM orders WHERE id = $1`,
          [orderId],
        );
        expect(orderAfter.rows[0]!.status).toBe('capturado');
        expect(orderAfter.rows[0]!.status).toBe(orderBefore.rows[0]!.status);

        const audit = await pool.query<{ total: string }>(
          `SELECT count(*)::text AS total
             FROM dispatch_events
            WHERE entity_type = 'trip' AND entity_id = $1`,
          [tripId],
        );
        expect(Number(audit.rows[0]!.total)).toBe(0);
      });

      it('continúa con la primera parada con pin sin entrada cuando la proyectada se borra (E05-REQ-30)', async () => {
        const unitId = await createUnitWithDevice('TEL-GEO-13', '356938035643852');
        const startedAt = new Date(Date.now() - 40 * 60_000);
        const tripId = await createTrip({
          unitId,
          status: 'en_curso',
          plannedDepartureAt: startedAt,
          startedAt,
        });
        const visited = await addStop(tripId, 1, 21.12, -101.68, null);
        // La parada 2 se retiró con la cancelación: solo quedan la 1 visitada y
        // la 3 pendiente, y la proyección quedó sin siguiente parada.
        const pending = await addStop(tripId, 3, 21.18, -101.72, null);
        await addStopEntry(unitId, tripId, visited, new Date(startedAt.getTime() + 5 * 60_000));

        const seqRes = await pool.query<{ last_seq: string }>(
          `UPDATE telemetry_stream_seq SET last_seq = last_seq + 1 WHERE id = 1 RETURNING last_seq`,
        );
        await pool.query(
          `INSERT INTO trip_live (trip_id, next_stop_id, seq) VALUES ($1, NULL, $2)`,
          [tripId, Number(seqRes.rows[0]!.last_seq)],
        );

        await push(
          forwarded(
            new Date(Date.now() - 10 * 60_000).toISOString(),
            { latitude: 21.1801, longitude: -101.7201 },
            '356938035643852',
          ),
        );

        const entries = await pool.query<{ geofence_key: string }>(
          `SELECT geofence_key
             FROM geofence_events
            WHERE trip_id = $1 AND geofence_kind = 'parada' AND event = 'entrada'
            ORDER BY origin_time ASC`,
          [tripId],
        );
        const keys = entries.rows.map((row) => row.geofence_key);
        // Se registró la 3 —la primera con pin sin entrada— y no se reabrió la 1.
        expect(keys).toEqual([`parada:${visited}`, `parada:${pending}`]);

        const live = await pool.query<{ next_stop_id: string | null }>(
          `SELECT next_stop_id FROM trip_live WHERE trip_id = $1`,
          [tripId],
        );
        // Después de la última parada con pin no hay siguiente.
        expect(live.rows[0]!.next_stop_id).toBeNull();
      });

      it('no evalúa ninguna parada cuando todas las que tienen pin ya tienen su entrada (E05-REQ-30)', async () => {
        const unitId = await createUnitWithDevice('TEL-GEO-17', '356938035643856');
        const startedAt = new Date(Date.now() - 40 * 60_000);
        const tripId = await createTrip({
          unitId,
          status: 'en_curso',
          plannedDepartureAt: startedAt,
          startedAt,
        });
        const first = await addStop(tripId, 1, 21.12, -101.68, null);
        const second = await addStop(tripId, 2, 21.15, -101.7, null);
        await addStopEntry(unitId, tripId, first, new Date(startedAt.getTime() + 5 * 60_000));
        await addStopEntry(unitId, tripId, second, new Date(startedAt.getTime() + 10 * 60_000));

        const seqRes = await pool.query<{ last_seq: string }>(
          `UPDATE telemetry_stream_seq SET last_seq = last_seq + 1 WHERE id = 1 RETURNING last_seq`,
        );
        await pool.query(
          `INSERT INTO trip_live (trip_id, next_stop_id, seq) VALUES ($1, NULL, $2)`,
          [tripId, Number(seqRes.rows[0]!.last_seq)],
        );

        await push(
          forwarded(
            new Date(Date.now() - 10 * 60_000).toISOString(),
            { latitude: 21.1201, longitude: -101.6801 },
            '356938035643856',
          ),
        );

        const entries = await pool.query<{ total: string }>(
          `SELECT count(*)::text AS total
             FROM geofence_events
            WHERE trip_id = $1 AND geofence_kind = 'parada' AND event = 'entrada'`,
          [tripId],
        );
        // El recorrido terminó: ningún arribo nuevo y la proyección sigue sin
        // siguiente parada.
        expect(Number(entries.rows[0]!.total)).toBe(2);
        const live = await pool.query<{ next_stop_id: string | null }>(
          `SELECT next_stop_id FROM trip_live WHERE trip_id = $1`,
          [tripId],
        );
        expect(live.rows[0]!.next_stop_id).toBeNull();
      });

      it('lista solo las activas y guarda la decisión con autor y hora (E05-REQ-35, E05-REQ-36, E05-REQ-37)', async () => {
        const unitId = await createUnitWithDevice('TEL-GEO-06', '356938035643845');
        const tripId = await createTrip({
          unitId,
          status: 'asignado',
          plannedDepartureAt: new Date(Date.now() + 60 * 60_000),
        });
        const seqRes = await pool.query<{ last_seq: string }>(
          `UPDATE telemetry_stream_seq SET last_seq = last_seq + 1 WHERE id = 1 RETURNING last_seq`,
        );
        const alert = await pool.query<{ id: string }>(
          `INSERT INTO alerts (type, unit_id, trip_id, origin_time, dedupe_key, detail, seq)
           VALUES ('viaje_sin_cerrar', $1, $2, now(), $3, '{}'::jsonb, $4)
           RETURNING id`,
          [unitId, tripId, `viaje_sin_cerrar:${tripId}`, Number(seqRes.rows[0]!.last_seq)],
        );

        const list = await app.inject({
          method: 'GET',
          url: '/api/v1/telemetry/alerts',
          cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
        });
        expect(list.statusCode).toBe(200);
        const body = list.json();
        expect(body.items.every((row: { status: string }) => row.status === 'activa')).toBe(true);
        expect(body.counts.activa).toBe(body.items.length);
        const originTimes = body.items.map((row: { originTime: string }) => row.originTime);
        expect([...originTimes].sort()).toEqual(originTimes);

        const ownerRead = await app.inject({
          method: 'GET',
          url: '/api/v1/telemetry/alerts?limit=1',
          cookies: { [SESSION_COOKIE_NAME]: ownerCookie },
        });
        expect(ownerRead.statusCode).toBe(200);
        expect(ownerRead.json().items).toHaveLength(1);

        const vendorRead = await app.inject({
          method: 'GET',
          url: '/api/v1/telemetry/alerts',
          cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
        });
        expect(vendorRead.statusCode).toBe(403);

        const resolved = await app.inject({
          method: 'POST',
          url: `/api/v1/telemetry/alerts/${alert.rows[0]!.id}/resolve`,
          cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
          payload: { resolution: 'falso_positivo', note: 'El viaje sigue en ruta.' },
        });
        expect(resolved.statusCode).toBe(200);
        expect(resolved.json().status).toBe('descartada');
        expect(resolved.json().resolvedBy).toBeTruthy();
        expect(resolved.json().resolutionNote).toBe('El viaje sigue en ruta.');
        expect(Number(resolved.json().seq)).toBeGreaterThan(0);

        const again = await app.inject({
          method: 'POST',
          url: `/api/v1/telemetry/alerts/${alert.rows[0]!.id}/resolve`,
          cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
          payload: { resolution: 'atendido' },
        });
        expect(again.statusCode).toBe(409);
        expect(again.json().code).toBe('ALERT_ALREADY_RESOLVED');

        const closed = await pool.query<{ status: string; resolved_by: string | null; resolution_note: string | null }>(
          `SELECT status, resolved_by, resolution_note FROM alerts WHERE id = $1`,
          [alert.rows[0]!.id],
        );
        expect(closed.rows[0]!.status).toBe('descartada');
        expect(closed.rows[0]!.resolved_by).toBeTruthy();
        expect(closed.rows[0]!.resolution_note).toBe('El viaje sigue en ruta.');

        const ownerWrite = await app.inject({
          method: 'POST',
          url: `/api/v1/telemetry/alerts/${alert.rows[0]!.id}/resolve`,
          cookies: { [SESSION_COOKIE_NAME]: ownerCookie },
          payload: { resolution: 'atendido' },
        });
        expect(ownerWrite.statusCode).toBe(403);
      });

      it('abre una sola vez el aviso nocturno por unidad y día y excluye a la unidad dentro del corralón vigente (E05-REQ-33, KR-3.2)', async () => {
        expect(corralonId).not.toBeNull();
        const previous = await pool.query<{ expected: string; tolerance: number }>(
          `SELECT corralon_expected_arrival::text AS expected,
                  corralon_tolerance_minutes AS tolerance
             FROM company_settings
            WHERE id = 1`,
        );
        // El plazo se corre a la medianoche para que el chequeo corra siempre
        // después de la hora esperada, sin depender de la hora de la corrida.
        await pool.query(
          `UPDATE company_settings
              SET corralon_expected_arrival = '00:00',
                  corralon_tolerance_minutes = 0
            WHERE id = 1`,
        );

        try {
          const now = new Date();
          const localDate = getTodayInTimezone(TZ, now);
          const inside = await createUnitWithDevice('TEL-GEO-09', '356938035643848');
          const confirmed = await createUnitWithDevice('TEL-GEO-10', '356938035643849');
          const stale = await createUnitWithDevice('TEL-GEO-11', '356938035643850');
          const outside = await createUnitWithDevice('TEL-GEO-12', '356938035643851');
          const since = new Date(now.getTime() - 30 * 60_000);

          // Dentro del corralón vigente, con un solo punto y sin la `entrada` de
          // la permanencia: no está perdida y el aviso no se abre. La
          // permanencia confirmada decide la evidencia de `KR-3.2`, no este aviso.
          await pool.query(
            `INSERT INTO unit_geofence_state (unit_id, geofence_key, inside, since, evidence_count)
             VALUES ($1, $2, true, $3, 1)`,
            [inside, `corralon:${corralonId}`, since],
          );
          // Dos puntos dentro y su entrada escrita: la unidad ya está registrada.
          await pool.query(
            `INSERT INTO unit_geofence_state (unit_id, geofence_key, inside, since, evidence_count)
             VALUES ($1, $2, true, $3, 2)`,
            [confirmed, `corralon:${corralonId}`, since],
          );
          await pool.query(
            `INSERT INTO geofence_events (
               unit_id, geofence_kind, geofence_key, event, origin_time, point_id
             )
             VALUES ($1, 'corralon', $2, 'entrada', $3, $4)`,
            [confirmed, `corralon:${corralonId}`, new Date(since.getTime() + 5 * 60_000), crypto.randomUUID()],
          );
          // La llave de un corralón viejo no silencia la noche de esta corrida:
          // el estado se lee contra el corralón vigente.
          const staleKey = `corralon:${crypto.randomUUID()}`;
          await pool.query(
            `INSERT INTO unit_geofence_state (unit_id, geofence_key, inside, since, evidence_count)
             VALUES ($1, $2, true, $3, 2)`,
            [stale, staleKey, since],
          );
          await pool.query(
            `INSERT INTO geofence_events (
               unit_id, geofence_kind, geofence_key, event, origin_time, point_id
             )
             VALUES ($1, 'corralon', $2, 'entrada', $3, $4)`,
            [
              stale,
              staleKey,
              new Date(since.getTime() - 24 * 3600_000),
              crypto.randomUUID(),
            ],
          );

          const first = await runCorralonCheck({ pool, appTimezone: TZ, now });
          expect(first.corralonConfigured).toBe(true);
          expect(first.tooEarly).toBe(false);

          const dayAlerts = async (unitId: string) => {
            const res = await pool.query<{ dedupe_key: string; origin_time: Date }>(
              `SELECT dedupe_key, origin_time FROM alerts WHERE unit_id = $1 AND type = 'corralon_fuera_de_hora'`,
              [unitId],
            );
            return res.rows;
          };

          expect(await dayAlerts(inside)).toHaveLength(0);
          expect(await dayAlerts(confirmed)).toHaveLength(0);
          const outsideAlerts = await dayAlerts(outside);
          expect(outsideAlerts).toHaveLength(1);
          expect(outsideAlerts[0]!.dedupe_key).toBe(`corralon:${outside}:${localDate}`);
          expect(await dayAlerts(stale)).toHaveLength(1);

          // El plazo lo escribe el backend en `detail`: la fila del tablero no lo
          // re-deriva. Aquí coincide con la hora del hecho de la alerta.
          const detail = await pool.query<{
            detail: {
              deadlineAt?: string;
              expectedArrival?: string;
              toleranceMinutes?: number;
            };
          }>(
            `SELECT detail FROM alerts WHERE unit_id = $1 AND type = 'corralon_fuera_de_hora'`,
            [outside],
          );
          expect(detail.rows[0]!.detail.deadlineAt).toBeTruthy();
          expect(new Date(detail.rows[0]!.detail.deadlineAt!).toISOString()).toBe(
            new Date(outsideAlerts[0]!.origin_time).toISOString(),
          );
          expect(detail.rows[0]!.detail.expectedArrival).toBe('00:00:00');
          expect(detail.rows[0]!.detail.toleranceMinutes).toBe(0);

          // Repetir el chequeo cada hora no duplica ni reabre.
          const second = await runCorralonCheck({ pool, appTimezone: TZ, now });
          expect(second.opened).toBe(0);
          expect(await dayAlerts(outside)).toHaveLength(1);
        } finally {
          await pool.query(
            `UPDATE company_settings
                SET corralon_expected_arrival = $1,
                    corralon_tolerance_minutes = $2
              WHERE id = 1`,
            [previous.rows[0]?.expected ?? '20:00', previous.rows[0]?.tolerance ?? 90],
          );
        }
      });

      it('sin corralón no evalúa esa geocerca, no arranca y el estado de ingesta lo declara (E05-REQ-39)', async () => {
        if (corralonId !== null) {
          await pool.query(`DELETE FROM geofences WHERE id = $1`, [corralonId]);
          corralonId = null;
        }

        const status = await app.inject({
          method: 'GET',
          url: '/api/v1/telemetry/ingest/status',
          cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
        });
        expect(status.statusCode).toBe(200);
        expect(status.json().corralonConfigured).toBe(false);

        const unitId = await createUnitWithDevice('TEL-GEO-07', '356938035643846');
        // El viaje habría arrancado con corralón: sin geocerca, la salida y su
        // salida planeada siguen en el mismo día operativo y lo único que
        // impide el arranque es la ausencia de la geocerca.
        const base = localMorningAnchor();
        const tripId = await createTrip({
          unitId,
          status: 'asignado',
          plannedDepartureAt: nearby(base, 10 * 60),
        });
        await push(forwarded(base.toISOString(), { latitude: CENTER.lat, longitude: CENTER.lng }, '356938035643846'));

        const trip = await pool.query<{ status: string }>(`SELECT status FROM trips WHERE id = $1`, [tripId]);
        expect(trip.rows[0]!.status).toBe('asignado');
        const events = await pool.query<{ total: string }>(
          `SELECT count(*)::text AS total FROM geofence_events WHERE unit_id = $1`,
          [unitId],
        );
        expect(Number(events.rows[0]!.total)).toBe(0);
      });
    });

  describe('Telemetría: jornada de la unidad y viaje en vivo (E05-REQ-40..46)', () => {
    const TZ = 'America/Mexico_City';
    const CENTER = { lat: 21.1219, lng: -101.6824 };

    /** Respuesta de `/route` que usa el doble salvo en las pruebas de fallo. */
    const defaultRouteResponse = () =>
      new Response(
        JSON.stringify({
          code: 'Ok',
          routes: [{ duration: 1800, distance: 15200 }],
          waypoints: [{ distance: 8 }, { distance: 35 }],
        }),
        { status: 200 },
      );

    let supervisorCookie: string;
    let ownerCookie: string;
    let vendorCookie: string;
    let userId: string;
    let unitId: string;
    let assignedUnitId: string;
    let operatorId: string;
    let closedTripId: string;
    let closedTripNumber: number;
    let liveTripId: string;
    let assignedTripId: string;
    let stop1: string;
    let stop2: string;
    let day: string;
    let dayFrom: Date;
    let dayTo: Date;
    let plannedStopEta: Date;
    let plannedRouteSnapshot: Record<string, unknown>;

    async function createJourneyUnit(code: string): Promise<string> {
      const res = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate) VALUES ($1, $2) RETURNING id`,
        [code, `${code}-PL`],
      );
      return res.rows[0]!.id;
    }

    /**
     * Consecutivo libre de la fecha operativa. Otras suites de la misma corrida
     * ya crearon viajes hoy sobre una base compartida, así que el número se
     * toma del máximo en vez de fijarse a mano.
     */
    async function nextTripNumber(date: string): Promise<number> {
      const res = await pool.query<{ next: number | string }>(
        `SELECT COALESCE(MAX(trip_number), 0) + 1 AS next
           FROM trips
          WHERE operational_date = $1::date`,
        [date],
      );
      return Number(res.rows[0]!.next);
    }

    async function insertPoint(options: {
      unitId: string;
      at: Date;
      lat?: number;
      lng?: number;
      source?: 'localizador' | 'telefono';
      valid?: boolean;
    }): Promise<string> {
      const lat = options.lat ?? CENTER.lat;
      const lng = options.lng ?? CENTER.lng;
      const source = options.source ?? 'localizador';
      const res = await pool.query<{ id: string }>(
        `INSERT INTO telemetry_points (
           unit_id, source, origin_time, lat, lng, speed_kmh, valid, content_hash
         )
         VALUES ($1, $2, $3, $4, $5, 30, $6, sha256(convert_to($7, 'UTF8')))
         RETURNING id`,
        [
          options.unitId,
          source,
          options.at,
          lat,
          lng,
          options.valid ?? true,
          `${options.unitId}:${source}:${options.at.toISOString()}:${lat}:${lng}`,
        ],
      );
      return res.rows[0]!.id;
    }

    function cookieFor(token: string): Record<string, string> {
      return { [SESSION_COOKIE_NAME]: token };
    }

    beforeAll(async () => {
      // El doble de OSRM es compartido con las suites anteriores: esta historia
      // fija el suyo (ruta de treinta minutos y quince kilómetros).
      osrmMockHandler = async () => defaultRouteResponse();

      const passwordHash = await hashPassword('JornadaSupervisor123!');
      const supervisor = await pool.query<{ id: string }>(
        `INSERT INTO users (username, full_name, password_hash, role, status, must_change_password)
         VALUES ('j.supervisor', 'Supervisora de Jornada', $1, 'supervisor', 'active', false)
         RETURNING id`,
        [passwordHash],
      );
      userId = supervisor.rows[0]!.id;
      supervisorCookie = (await createSession(pool, userId))!.rawToken;

      const owner = await pool.query<{ id: string }>(
        `INSERT INTO users (username, full_name, password_hash, role, status, must_change_password)
         VALUES ('j.dueno', 'Dueño de Jornada', $1, 'dueno', 'active', false)
         RETURNING id`,
        [passwordHash],
      );
      ownerCookie = (await createSession(pool, owner.rows[0]!.id))!.rawToken;

      const vendor = await pool.query<{ id: string }>(
        `INSERT INTO users (username, full_name, password_hash, role, status, must_change_password)
         VALUES ('j.vendedor', 'Vendedor de Jornada', $1, 'vendedor', 'active', false)
         RETURNING id`,
        [passwordHash],
      );
      vendorCookie = (await createSession(pool, vendor.rows[0]!.id))!.rawToken;

      unitId = await createJourneyUnit('TEL-JRN-01');
      assignedUnitId = await createJourneyUnit('TEL-JRN-02');
      const operator = await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name) VALUES ('Operador de Jornada') RETURNING id`,
      );
      operatorId = operator.rows[0]!.id;

      day = getTodayInTimezone(TZ);
      const range = dayRangeInTimezone(TZ, day);
      dayFrom = new Date(range.from);
      dayTo = new Date(range.to);
      const at = (hoursFrom: number, extraMinutes = 0) =>
        new Date(dayFrom.getTime() + hoursFrom * 3_600_000 + extraMinutes * 60_000);

      // Viaje cerrado del día, con su plan vigente.
      const baseTripNumber = await nextTripNumber(day);
      const closed = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, closed_at, created_by
         )
         VALUES ($1::date, $6, $2, $3, 'cerrado', $4, $5, $4, $5, $7)
         RETURNING id`,
        [day, unitId, operatorId, at(8), at(12), baseTripNumber, userId],
      );
      closedTripId = closed.rows[0]!.id;
      closedTripNumber = baseTripNumber;

      const routeGeometry = [
        { lat: CENTER.lat, lng: CENTER.lng },
        { lat: CENTER.lat + 0.01, lng: CENTER.lng + 0.01 },
      ];
      const routeLegs = [
        { fromSequence: null, toSequence: 1, durationSeconds: 600, distanceMeters: 4200 },
        { fromSequence: 1, toSequence: null, durationSeconds: 700, distanceMeters: 4300 },
      ];
      await pool.query(
        `INSERT INTO trip_planned_routes (
           trip_id, version, is_current, order_mode, osrm_service, geometry, legs,
           total_duration_seconds, total_distance_meters, service_seconds, computed_at
         )
         VALUES ($1, 1, true, 'propuesto', 'trip', $2::jsonb, $3::jsonb, 1300, 8500, 900, $4)`,
        [closedTripId, JSON.stringify(routeGeometry), JSON.stringify(routeLegs), at(7)],
      );

      // Viaje en curso con dos paradas con pin y una ruta vigente.
      const live = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, created_by
         )
         VALUES ($1::date, $6, $2, $3, 'en_curso', $4, $5, $4, $7)
         RETURNING id`,
        [
          day,
          unitId,
          operatorId,
          new Date(Date.now() - 60 * 60_000),
          new Date(Date.now() + 3 * 60 * 60_000),
          baseTripNumber + 1,
          userId,
        ],
      );
      liveTripId = live.rows[0]!.id;

      plannedStopEta = new Date(Date.now() + 5 * 60_000);
      const stops = await pool.query<{ id: string; sequence: number }>(
        `INSERT INTO trip_stops (trip_id, sequence, stop_type, lat, lng, service_minutes, eta_at)
         VALUES ($1, 1, 'entrega', $2, $3, 15, $4),
                ($1, 2, 'entrega', $5, $6, 15, $7)
         RETURNING id, sequence`,
        [
          liveTripId,
          CENTER.lat + 0.01,
          CENTER.lng + 0.01,
          plannedStopEta,
          CENTER.lat + 0.02,
          CENTER.lng + 0.02,
          new Date(Date.now() + 60 * 60_000),
        ],
      );
      const bySequence = new Map(
        stops.rows.map((row) => [Number(row.sequence), row.id] as const),
      );
      stop1 = bySequence.get(1)!;
      stop2 = bySequence.get(2)!;

      plannedRouteSnapshot = {
        version: 1,
        geometry: JSON.stringify(routeGeometry),
      };
      await pool.query(
        `INSERT INTO trip_planned_routes (
           trip_id, version, is_current, order_mode, osrm_service, geometry, legs,
           total_duration_seconds, total_distance_meters, service_seconds, computed_at
         )
         VALUES ($1, 1, true, 'propuesto', 'trip', $2::jsonb, $3::jsonb, 1800, 15200, 900, $4)`,
        [liveTripId, JSON.stringify(routeGeometry), JSON.stringify(routeLegs), at(6)],
      );

      // Viaje asignado de otra unidad: no ha salido, su trayectoria va vacía.
      const assigned = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, created_by
         )
         VALUES ($1::date, $6, $2, $3, 'asignado', $4, $5)
         RETURNING id`,
        [day, assignedUnitId, operatorId, at(16), userId, baseTripNumber + 2],
      );
      assignedTripId = assigned.rows[0]!.id;
      await pool.query(
        `INSERT INTO trip_stops (trip_id, sequence, stop_type, lat, lng, service_minutes, eta_at)
         VALUES ($1, 1, 'entrega', $2, $3, 15, $4)`,
        [assignedTripId, CENTER.lat + 0.01, CENTER.lng + 0.01, at(17)],
      );

      // Hechos del día: dos puntos del localizador, un cruce de geocerca, una
      // alerta y una entrada de bitácora.
      const pointA = await insertPoint({ unitId, at: at(8, 2) });
      await insertPoint({ unitId, at: at(8, 3), lat: CENTER.lat + 0.001 });
      await pool.query(
        `INSERT INTO geofence_events (
           unit_id, trip_id, geofence_kind, geofence_key, event, origin_time, point_id
         )
         VALUES ($1, $2, 'corredor', $3, 'entrada', $4, $5)`,
        [unitId, closedTripId, `corredor:${closedTripId}:1`, at(8, 4), pointA],
      );
      const seq = await pool.query<{ last_seq: string }>(
        `UPDATE telemetry_stream_seq SET last_seq = last_seq + 1 WHERE id = 1 RETURNING last_seq`,
      );
      await pool.query(
        `INSERT INTO alerts (
           type, status, unit_id, trip_id, trip_stop_id, opened_at, origin_time, dedupe_key, detail, seq
         )
         VALUES ('demora', 'activa', $1, $2, $3, $4, $4, $5, '{}'::jsonb, $6)`,
        [
          unitId,
          closedTripId,
          stop1,
          at(8, 5),
          `demora:${closedTripId}:${stop1}`,
          Number(seq.rows[0]!.last_seq),
        ],
      );
      await pool.query(
        `INSERT INTO dispatch_events (entity_type, entity_id, event_type, payload, author_id, created_at)
         VALUES ('trip', $1, 'trip_started', '{"source":"manual"}'::jsonb, $2, $3)`,
        [closedTripId, userId, at(8, 1)],
      );

      // Puntos del viaje en curso y la posición viva de la unidad.
      const trackFrom = new Date(Date.now() - 60 * 60_000);
      await insertPoint({ unitId, at: new Date(trackFrom.getTime() + 5 * 60_000) });
      await insertPoint({
        unitId,
        at: new Date(trackFrom.getTime() + 10 * 60_000),
        lat: CENTER.lat + 0.002,
      });
      const liveAt = new Date(Date.now() - 2 * 60_000);
      const livePoint = await insertPoint({
        unitId,
        at: liveAt,
        lat: CENTER.lat + 0.01,
        lng: CENTER.lng + 0.01,
      });
      await pool.query(
        `INSERT INTO unit_live_position (
           unit_id, lat, lng, origin_time, source, speed_kmh, point_id, seq
         )
         VALUES ($1, $2, $3, $4, 'localizador', 30, $5, 1)`,
        [unitId, CENTER.lat + 0.01, CENTER.lng + 0.01, liveAt, livePoint],
      );
    });

    it('compone la jornada del día y la ordena por hora de origen (E05-REQ-40)', async () => {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/units/${unitId}/journey?date=${day}`,
        cookies: cookieFor(ownerCookie),
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.date).toBe(day);
      expect(body.unit).toMatchObject({ id: unitId, code: 'TEL-JRN-01' });

      // Los dos viajes del día operativo, con su plan y sin cierre ni veredicto
      // inventados: la columna y la tabla llegan con la historia del cierre.
      expect(body.trips).toHaveLength(2);
      const closed = body.trips.find((trip: { tripId: string }) => trip.tripId === closedTripId);
      expect(closed).toMatchObject({
        tripNumber: closedTripNumber,
        status: 'cerrado',
        closeSource: null,
        verdict: null,
      });
      expect(closed.plannedRoute).toMatchObject({
        totalDistanceMeters: 8500,
        geometry: expect.any(Array),
      });

      // Los hechos del día, en el orden que compuso el backend.
      const stamps = body.entries.map((entry: { originTime: string }) =>
        Date.parse(entry.originTime),
      );
      expect(stamps).toEqual([...stamps].sort((left, right) => left - right));
      const kinds = body.entries.map((entry: { kind: string }) => entry.kind);
      expect(kinds).toEqual(
        expect.arrayContaining(['viaje', 'bitacora', 'punto', 'geocerca', 'alerta']),
      );
      const bitacora = body.entries.find((entry: { kind: string }) => entry.kind === 'bitacora');
      expect(bitacora.payload).toMatchObject({ eventType: 'trip_started', tripId: closedTripId });
      const geofence = body.entries.find((entry: { kind: string }) => entry.kind === 'geocerca');
      expect(geofence.payload).toMatchObject({ geofenceKind: 'corredor', event: 'entrada' });
      const alert = body.entries.find((entry: { kind: string }) => entry.kind === 'alerta');
      expect(alert.payload).toMatchObject({
        type: 'demora',
        status: 'activa',
        unitCode: 'TEL-JRN-01',
      });

      // Presencia y trazo: cada punto declara su fuente (INV-1).
      expect(body.points.length).toBeGreaterThanOrEqual(2);
      for (const point of body.points) {
        expect(point.source).toBe('localizador');
        expect(point.valid).toBe(true);
      }
      expect(body.summary.pointCount).toBe(body.points.length);
      expect(body.summary.distanceMeters).toBeGreaterThan(0);
      expect(Date.parse(body.summary.firstAt)).toBeLessThanOrEqual(
        Date.parse(body.summary.lastAt),
      );
    });

    it('responde la jornada de treinta días sembrados en menos de un segundo (E05-REQ-41)', async () => {
      const perfUnit = await createJourneyUnit('TEL-JRN-30');
      const partitionClient = await pool.connect();
      try {
        await ensureTelemetryPartitions(partitionClient, {
          now: new Date(dayFrom.getTime() - 35 * 24 * 3_600_000),
          ahead: 2,
        });
      } finally {
        partitionClient.release();
      }

      const from = new Date(dayFrom.getTime() - 29 * 24 * 3_600_000);
      // Treinta días con las dos fuentes: un localizador por minuto y un
      // teléfono cada dos minutos, 40 s después y ~30 m al norte del localizador
      // (el par que la deduplicación de lectura tiene que resolver).
      const inserted = await pool.query<{ localizador: string; telefono: string }>(
        `WITH localizador AS (
           INSERT INTO telemetry_points (
             unit_id, source, origin_time, lat, lng, speed_kmh, valid, content_hash
           )
           SELECT $1, 'localizador', ts, $4, $5, 30, true,
                  sha256(convert_to(ts::text || ':jornada-30d-localizador', 'UTF8'))
             FROM generate_series(
                    $2::timestamptz, $3::timestamptz - interval '1 minute', interval '1 minute'
                  ) ts
           RETURNING 1
         ), telefono AS (
           INSERT INTO telemetry_points (
             unit_id, source, origin_time, lat, lng, speed_kmh, valid, content_hash
           )
           SELECT $1, 'telefono', ts + interval '40 seconds', $4::numeric + 0.00027, $5, 0, true,
                  sha256(convert_to(ts::text || ':jornada-30d-telefono', 'UTF8'))
             FROM generate_series(
                    $2::timestamptz, $3::timestamptz - interval '1 minute', interval '2 minutes'
                  ) ts
           RETURNING 1
         )
         SELECT (SELECT count(*) FROM localizador)::text AS localizador,
                (SELECT count(*) FROM telefono)::text AS telefono`,
        [perfUnit, from, dayTo, CENTER.lat, CENTER.lng],
      );
      // Un punto por minuto y su corroboración cada dos minutos.
      expect(Number(inserted.rows[0]!.localizador)).toBe(30 * 1440);
      expect(Number(inserted.rows[0]!.telefono)).toBe(30 * 720);

      // Dos alertas del día, para que la jornada también componga esa fuente.
      const alertSeq = await pool.query<{ last_seq: string }>(
        `UPDATE telemetry_stream_seq SET last_seq = last_seq + 2 WHERE id = 1 RETURNING last_seq`,
      );
      const firstAlertSeq = Number(alertSeq.rows[0]!.last_seq) - 1;
      for (const [index, offsetMinutes] of [60, 600].entries()) {
        await pool.query(
          `INSERT INTO alerts (
             type, status, unit_id, opened_at, origin_time, dedupe_key, detail, seq
           )
           VALUES ('demora', 'activa', $1, $2, $2, $3, '{}'::jsonb, $4)`,
          [
            perfUnit,
            new Date(dayFrom.getTime() + offsetMinutes * 60_000),
            `demora:perf:${day}:${index}`,
            firstAlertSeq + index,
          ],
        );
      }

      const url = `/api/v1/telemetry/units/${perfUnit}/journey?date=${day}`;
      // Calentamiento: la primera lectura paga la preparación de la consulta.
      const warm = await app.inject({
        method: 'GET',
        url,
        cookies: cookieFor(supervisorCookie),
      });
      expect(warm.statusCode).toBe(200);

      const started = performance.now();
      const response = await app.inject({
        method: 'GET',
        url,
        cookies: cookieFor(supervisorCookie),
      });
      const elapsedMs = performance.now() - started;

      expect(response.statusCode).toBe(200);
      // El día consultado tiene sus 1 440 puntos y la lectura queda por debajo
      // del segundo, medida en el servidor.
      expect(response.json().summary.pointCount).toBe(1440);
      expect(elapsedMs, `jornada de 30 días en ${Math.round(elapsedMs)} ms`).toBeLessThan(1000);

      // La deduplicación se aplicó también en el volumen: los teléfonos quedan
      // como corroboración y solo los localizadores aportan presencia.
      const body = response.json();
      const phones = body.entries.filter(
        (entry: { kind: string; payload: Record<string, unknown> }) =>
          entry.kind === 'punto' && entry.payload.source === 'telefono',
      );
      expect(phones).toHaveLength(720);
      expect(phones.every((entry: { payload: Record<string, unknown> }) => entry.payload.preferred === false)).toBe(true);
      expect(
        body.points.every((point: { source: string }) => point.source === 'localizador'),
      ).toBe(true);
      // Y la jornada compone la fuente de alertas del día.
      expect(body.entries.filter((entry: { kind: string }) => entry.kind === 'alerta')).toHaveLength(2);
    });

    it('muestra el punto del teléfono cubierto como corroboración, cruzando el borde del día (E05-REQ-43)', async () => {
      const edgeUnit = await createJourneyUnit('TEL-JRN-EDGE');
      const phoneAt = new Date(dayTo.getTime() - 30_000); // 23:59:30 local
      const localizerAt = new Date(dayTo.getTime() + 10_000); // 00:00:10 local del día siguiente
      await insertPoint({ unitId: edgeUnit, at: phoneAt, source: 'telefono' });
      await insertPoint({
        unitId: edgeUnit,
        at: localizerAt,
        lat: CENTER.lat + 0.00027, // ~30 m al norte
      });

      const today = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/units/${edgeUnit}/journey?date=${day}`,
        cookies: cookieFor(supervisorCookie),
      });
      expect(today.statusCode).toBe(200);
      const todayBody = today.json();
      // El localizador que cubre el punto está fuera del día: no entra como
      // presencia, pero el punto del teléfono no desaparece (AD-31).
      expect(todayBody.points).toHaveLength(0);
      expect(todayBody.summary.pointCount).toBe(0);
      const puntos = todayBody.entries.filter(
        (entry: { kind: string }) => entry.kind === 'punto',
      );
      expect(puntos).toHaveLength(1);
      expect(puntos[0].payload).toMatchObject({ source: 'telefono', preferred: false });

      const nextDay = getTodayInTimezone(TZ, new Date(dayTo.getTime() + 3_600_000));
      const tomorrow = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/units/${edgeUnit}/journey?date=${nextDay}`,
        cookies: cookieFor(supervisorCookie),
      });
      expect(tomorrow.statusCode).toBe(200);
      expect(tomorrow.json().points).toHaveLength(1);
      expect(tomorrow.json().points[0].source).toBe('localizador');
    });

    it('devuelve la trayectoria del viaje por hora de origen y vacía la de un asignado (E05-REQ-42)', async () => {
      const track = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${liveTripId}/track`,
        cookies: cookieFor(supervisorCookie),
      });
      expect(track.statusCode).toBe(200);
      const points = track.json().points as Array<{ at: string; source: string }>;
      expect(points.length).toBeGreaterThanOrEqual(2);
      const stamps = points.map((point) => Date.parse(point.at));
      expect(stamps).toEqual([...stamps].sort((left, right) => left - right));
      expect(points.every((point) => point.source === 'localizador')).toBe(true);

      const assigned = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${assignedTripId}/track`,
        cookies: cookieFor(supervisorCookie),
      });
      expect(assigned.statusCode).toBe(200);
      expect(assigned.json().points).toEqual([]);
    });

    it('escribe el ETA vivo en su proyección sin tocar el plan ni pisar la parada (E05-REQ-44, E05-REQ-46)', async () => {
      // Sin fila previa: la parada viva se deriva de la evidencia.
      await pool.query(`DELETE FROM trip_live WHERE trip_id = $1`, [liveTripId]);

      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${liveTripId}/live`,
        cookies: cookieFor(supervisorCookie),
      });
      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.nextStopId).toBe(stop1);
      expect(body.distanceRemainingM).toBe(15200);
      expect(body.etaAt).toBeTruthy();
      expect(body.computedAt).toBeTruthy();
      expect(body.coverageRatio).toBeNull();
      expect(body.verdict).toBeNull();
      // Llegada proyectada treinta minutos después, plan a cinco: 25 de demora
      // contra el umbral de veinte de E02.
      expect(body.delayMinutes).toBeGreaterThanOrEqual(24);
      expect(body.delayMinutes).toBeLessThanOrEqual(26);

      const live = await pool.query<{
        next_stop_id: string;
        eta_at: Date;
        computed_at: Date;
        seq: string;
      }>(`SELECT next_stop_id, eta_at, computed_at, seq FROM trip_live WHERE trip_id = $1`, [
        liveTripId,
      ]);
      expect(live.rows).toHaveLength(1);
      expect(live.rows[0]!.next_stop_id).toBe(stop1);
      expect(Number(live.rows[0]!.seq)).toBeGreaterThan(0);

      // El plan no se movió (INV-10).
      const stop = await pool.query<{ eta_at: Date }>(
        `SELECT eta_at FROM trip_stops WHERE id = $1`,
        [stop1],
      );
      expect(new Date(stop.rows[0]!.eta_at).getTime()).toBe(plannedStopEta.getTime());
      const route = await pool.query<{ version: number; geometry: unknown }>(
        `SELECT version, geometry FROM trip_planned_routes WHERE trip_id = $1`,
        [liveTripId],
      );
      expect(route.rows).toHaveLength(1);
      expect(Number(route.rows[0]!.version)).toBe(plannedRouteSnapshot.version);
      expect(JSON.stringify(route.rows[0]!.geometry)).toBe(plannedRouteSnapshot.geometry);

      // La 5.3 avanzó la parada: la lectura la conserva y recalcula sobre ella
      // en vez de retroceder a la anterior.
      await pool.query(
        `UPDATE trip_live
            SET next_stop_id = $2,
                computed_at = now() - interval '2 minutes'
          WHERE trip_id = $1`,
        [liveTripId, stop2],
      );
      const advanced = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${liveTripId}/live`,
        cookies: cookieFor(supervisorCookie),
      });
      expect(advanced.statusCode).toBe(200);
      expect(advanced.json().nextStopId).toBe(stop2);
      const kept = await pool.query<{ next_stop_id: string }>(
        `SELECT next_stop_id FROM trip_live WHERE trip_id = $1`,
        [liveTripId],
      );
      expect(kept.rows[0]!.next_stop_id).toBe(stop2);
    });

    it('no recalcula dentro de sesenta segundos sin movimiento y sí tras doscientos metros (E05-REQ-45)', async () => {
      const original = osrmMockHandler;
      let calls = 0;
      osrmMockHandler = async () => {
        calls += 1;
        return defaultRouteResponse();
      };
      try {
        // Vuelve a la parada 1 y a un cálculo limpio.
        await pool.query(
          `UPDATE trip_live SET next_stop_id = $2, computed_at = NULL WHERE trip_id = $1`,
          [liveTripId, stop1],
        );
        const first = await app.inject({
          method: 'GET',
          url: `/api/v1/telemetry/trips/${liveTripId}/live`,
          cookies: cookieFor(supervisorCookie),
        });
        expect(first.statusCode).toBe(200);
        expect(calls).toBe(1);
        const firstComputedAt = first.json().computedAt;
        const firstSeq = first.json().seq;

        // Dos consultas sin movimiento: no hay ruta nueva ni escritura nueva.
        const second = await app.inject({
          method: 'GET',
          url: `/api/v1/telemetry/trips/${liveTripId}/live`,
          cookies: cookieFor(supervisorCookie),
        });
        expect(second.statusCode).toBe(200);
        expect(calls).toBe(1);
        expect(second.json().computedAt).toBe(firstComputedAt);
        expect(second.json().seq).toBe(firstSeq);

        // La unidad se movió ~250 m: el cálculo se rehace desde la posición nueva.
        await pool.query(
          `UPDATE unit_live_position
              SET lat = lat + 0.00225,
                  origin_time = $2
            WHERE unit_id = $1`,
          [unitId, new Date(Date.now() - 60_000)],
        );
        const third = await app.inject({
          method: 'GET',
          url: `/api/v1/telemetry/trips/${liveTripId}/live`,
          cookies: cookieFor(supervisorCookie),
        });
        expect(third.statusCode).toBe(200);
        expect(calls).toBe(2);
        expect(Date.parse(third.json().computedAt)).toBeGreaterThan(
          Date.parse(firstComputedAt),
        );
        expect(third.json().seq).toBeGreaterThan(firstSeq);
      } finally {
        osrmMockHandler = original;
      }
    });

    it('conserva el último ETA guardado cuando OSRM no responde (INV-9)', async () => {
      const original = osrmMockHandler;
      osrmMockHandler = async () =>
        new Response(JSON.stringify({ code: 'NoRoute' }), { status: 400 });
      try {
        const before = await pool.query<{ eta_at: Date; distance_remaining_m: number }>(
          `SELECT eta_at, distance_remaining_m FROM trip_live WHERE trip_id = $1`,
          [liveTripId],
        );
        const storedEta = new Date(before.rows[0]!.eta_at);

        // Se mueve otra vez para forzar el recálculo, que ahora falla.
        await pool.query(
          `UPDATE unit_live_position
              SET lat = lat + 0.00225,
                  origin_time = $2
            WHERE unit_id = $1`,
          [unitId, new Date(Date.now() - 30_000)],
        );

        const response = await app.inject({
          method: 'GET',
          url: `/api/v1/telemetry/trips/${liveTripId}/live`,
          cookies: cookieFor(supervisorCookie),
        });
        expect(response.statusCode).toBe(200);
        // La foto guardada se devuelve intacta, con su hora de cálculo.
        expect(new Date(response.json().etaAt).getTime()).toBe(storedEta.getTime());
        expect(response.json().distanceRemainingM).toBe(15200);
        expect(response.json().computedAt).toBeTruthy();

        const after = await pool.query<{ eta_at: Date }>(
          `SELECT eta_at FROM trip_live WHERE trip_id = $1`,
          [liveTripId],
        );
        expect(new Date(after.rows[0]!.eta_at).getTime()).toBe(storedEta.getTime());
      } finally {
        osrmMockHandler = original;
      }
    });

    it('no desliza la sesión al leer el viaje en vivo (AD-14, AD-33)', async () => {
      const sessionRow = async () => {
        const res = await pool.query<{ last_activity_at: Date; expires_at: Date }>(
          `SELECT last_activity_at, expires_at
             FROM sessions
            WHERE user_id = $1 AND revoked_at IS NULL
            ORDER BY created_at DESC
            LIMIT 1`,
          [userId],
        );
        return res.rows[0]!;
      };

      const before = await sessionRow();
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${liveTripId}/live`,
        cookies: cookieFor(supervisorCookie),
      });
      expect(response.statusCode).toBe(200);
      const after = await sessionRow();
      // La tarjeta relee cada minuto: `session_peek` valida sin extender la
      // sesión ni tocar su última actividad.
      expect(after.expires_at).toEqual(before.expires_at);
      expect(after.last_activity_at).toEqual(before.last_activity_at);
    });

    it('corta la trayectoria de un viaje cerrado en su hora de cierre (E05-REQ-42)', async () => {
      // Viaje cerrado propio, anclado a la mañana local del día consultado: la
      // salida y el cierre quedan dentro del día aunque la corrida empiece de
      // madrugada.
      const trackUnit = await createJourneyUnit('TEL-JRN-CLOSED');
      const trackTripNumber = await nextTripNumber(day);
      const startedAt = new Date(dayFrom.getTime() + 9 * 3_600_000);
      const closedAt = new Date(dayFrom.getTime() + 11 * 3_600_000);
      const closed = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, closed_at, created_by
         )
         VALUES ($1::date, $6, $2, $3, 'cerrado', $4, $5, $4, $5, $7)
         RETURNING id`,
        [day, trackUnit, operatorId, startedAt, closedAt, trackTripNumber, userId],
      );
      const trackTripId = closed.rows[0]!.id;

      await insertPoint({ unitId: trackUnit, at: new Date(startedAt.getTime() + 10 * 60_000) });
      await insertPoint({ unitId: trackUnit, at: new Date(closedAt.getTime() - 1_000) });
      // Los dos puntos siguientes son de la unidad, no de su trayectoria.
      await insertPoint({ unitId: trackUnit, at: closedAt });
      await insertPoint({ unitId: trackUnit, at: new Date(closedAt.getTime() + 90 * 60_000) });

      const track = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${trackTripId}/track`,
        cookies: cookieFor(supervisorCookie),
      });
      expect(track.statusCode).toBe(200);
      expect(track.json().points.map((point: { at: string }) => point.at)).toEqual([
        new Date(startedAt.getTime() + 10 * 60_000).toISOString(),
        new Date(closedAt.getTime() - 1_000).toISOString(),
      ]);
    });

    it('sirve la jornada de una unidad dada de baja y solo da 404 si no existe (E05-REQ-40)', async () => {
      const retiredUnit = await createJourneyUnit('TEL-JRN-BAJA');
      await insertPoint({
        unitId: retiredUnit,
        at: new Date(dayFrom.getTime() + 10 * 3_600_000),
      });
      await pool.query(`UPDATE units SET is_active = false WHERE id = $1`, [retiredUnit]);

      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/units/${retiredUnit}/journey?date=${day}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(response.statusCode).toBe(200);
      const body = response.json();
      // La historia se conserva: la unidad sale del catálogo con `isActive`
      // falso, no como si no existiera.
      expect(body.unit).toMatchObject({ id: retiredUnit, code: 'TEL-JRN-BAJA', isActive: false });
      expect(body.points).toHaveLength(1);

      const missing = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/units/01960000-0000-7000-8000-0000000000ff/journey',
        cookies: cookieFor(ownerCookie),
      });
      expect(missing.statusCode).toBe(404);
      expect(missing.json().code).toBe('TELEMETRY_UNIT_UNKNOWN');
    });

    it('usa el índice de alertas por unidad y hora de origen en la jornada (E05-REQ-41)', async () => {
      const index = await pool.query<{ indexdef: string }>(
        `SELECT indexdef FROM pg_indexes
          WHERE schemaname = 'public'
            AND tablename = 'alerts'
            AND indexname = 'alerts_unit_time_idx'`,
      );
      expect(index.rows).toHaveLength(1);
      expect(index.rows[0]!.indexdef).toContain('(unit_id, origin_time DESC)');

      // El planificador puede servir la ventana de la jornada con ese índice.
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SET LOCAL enable_seqscan = off');
        const plan = await client.query<{ 'QUERY PLAN': string }>(
          `EXPLAIN SELECT id
             FROM alerts
            WHERE unit_id = $1
              AND origin_time >= $2
              AND origin_time < $3`,
          [unitId, dayFrom, dayTo],
        );
        expect(plan.rows.map((row) => row['QUERY PLAN']).join('\n')).toContain(
          'alerts_unit_time_idx',
        );
      } finally {
        await client.query('ROLLBACK');
        client.release();
      }
    });

    it('niega la jornada, la trayectoria y el viaje en vivo al vendedor (INV-15)', async () => {
      const requests = [
        `/api/v1/telemetry/units/${unitId}/journey?date=${day}`,
        `/api/v1/telemetry/trips/${liveTripId}/track`,
        `/api/v1/telemetry/trips/${liveTripId}/live`,
      ];
      for (const url of requests) {
        const response = await app.inject({
          method: 'GET',
          url,
          cookies: cookieFor(vendorCookie),
        });
        expect(response.statusCode).toBe(403);
        expect(response.json().code).toBe('FORBIDDEN');
      }
    });
  });
  });

  /* ------------------------------------------------------------------ *
   * E05-S5 — Cierre del viaje y veredicto de continuidad (E05-REQ-47..60)
   * ------------------------------------------------------------------ */

  describe('Cierre del viaje y veredicto (E05-REQ-47..60)', () => {
    const TZ = 'America/Mexico_City';
    const INTERNAL_TOKEN = 'itest-internal-token';
    const CENTER = { lat: 21.10421, lng: -101.62184 };
    const HOUR = 3_600_000;

    let supervisorCookie: string;
    let ownerCookie: string;
    let userId: string;
    let operatorId: string;
    let corralonId: string;
    let imeiSeq = 0;

    const cookieFor = (token: string): Record<string, string> => ({
      [SESSION_COOKIE_NAME]: token,
    });

    function forwarded(fixTime: string, imei: string, position: Record<string, unknown> = {}) {
      return {
        device: { id: 42, uniqueId: imei },
        position: {
          id: 918273,
          deviceId: 42,
          fixTime,
          latitude: CENTER.lat,
          longitude: CENTER.lng,
          speed: 0,
          course: 0,
          valid: true,
          ...position,
        },
      };
    }

    async function push(payload: unknown) {
      return app.inject({
        method: 'POST',
        url: '/api/v1/internal/telemetry/positions',
        headers: { 'x-internal-token': INTERNAL_TOKEN },
        payload: payload as never,
      });
    }

    async function createUnitWithDevice(code: string): Promise<{ unitId: string; imei: string }> {
      imeiSeq += 1;
      const imei = `3569380399${String(imeiSeq).padStart(5, '0')}`;
      const unit = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate) VALUES ($1, $2) RETURNING id`,
        [code, `${code}-PL`],
      );
      const unitId = unit.rows[0]!.id;
      await pool.query(`INSERT INTO devices (imei, unit_id) VALUES ($1, $2)`, [imei, unitId]);
      return { unitId, imei };
    }

    async function nextTripNumber(date: string): Promise<number> {
      const res = await pool.query<{ next: string | number }>(
        `SELECT COALESCE(MAX(trip_number), 0) + 1 AS next
           FROM trips
          WHERE operational_date = $1::date`,
        [date],
      );
      return Number(res.rows[0]!.next);
    }

    async function createTrip(options: {
      unitId: string;
      status?: 'asignado' | 'en_curso' | 'cerrado' | 'cancelado';
      plannedDepartureAt: Date;
      plannedReturnAt?: Date | null;
      startedAt?: Date | null;
      withRoute?: boolean;
    }): Promise<string> {
      const operationalDate = getTodayInTimezone(TZ, options.plannedDepartureAt);
      const trip = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, started_by,
           start_source, created_by
         )
         VALUES ($1::date, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING id`,
        [
          operationalDate,
          await nextTripNumber(operationalDate),
          options.unitId,
          operatorId,
          options.status ?? 'en_curso',
          options.plannedDepartureAt,
          options.plannedReturnAt ?? null,
          options.startedAt ?? null,
          options.startedAt === undefined || options.startedAt === null ? null : userId,
          options.startedAt === undefined || options.startedAt === null ? null : 'manual',
          userId,
        ],
      );
      const tripId = trip.rows[0]!.id;
      if (options.withRoute !== false) {
        await pool.query(
          `INSERT INTO trip_planned_routes (
             trip_id, version, is_current, order_mode, osrm_service, geometry, legs,
             total_duration_seconds, total_distance_meters, service_seconds, computed_at
           )
           VALUES ($1, 1, true, 'propuesto', 'trip', $2::jsonb, '[]'::jsonb, 7200, 60000, 0, now())`,
          [
            tripId,
            JSON.stringify([
              { lat: CENTER.lat, lng: CENTER.lng },
              { lat: CENTER.lat + 0.05, lng: CENTER.lng },
            ]),
          ],
        );
      }
      return tripId;
    }

    /** Parada de entrega, con su pedido cuando se pide uno. */
    async function addDeliveryStop(
      tripId: string,
      sequence: number,
      options: { withOrder?: boolean; etaAt?: Date | null } = {},
    ): Promise<{ stopId: string; orderId: string | null }> {
      const stop = await pool.query<{ id: string }>(
        `INSERT INTO trip_stops (
           trip_id, sequence, stop_type, label, lat, lng, service_minutes, eta_at
         )
         VALUES ($1, $2, 'entrega', $3, $4, $5, 15, $6)
         RETURNING id`,
        [
          tripId,
          sequence,
          `Parada ${sequence}`,
          CENTER.lat + sequence * 0.01,
          CENTER.lng + sequence * 0.01,
          options.etaAt ?? null,
        ],
      );
      const stopId = stop.rows[0]!.id;
      if (!options.withOrder) return { stopId, orderId: null };

      const customer = await pool.query<{ id: string }>(
        `INSERT INTO customers (name, normalized_name, phone, created_by)
         VALUES ('Cliente cierre', 'cliente cierre', '5550000000', $1) RETURNING id`,
        [userId],
      );
      const point = await pool.query<{ id: string }>(
        `INSERT INTO delivery_points (
           customer_id, address_text, lat, lng, last_verified_at, created_by, updated_by
         )
         VALUES ($1, 'Calle de prueba', $2, $3, now(), $4, $4) RETURNING id`,
        [customer.rows[0]!.id, CENTER.lat + sequence * 0.01, CENTER.lng + sequence * 0.01, userId],
      );
      const validation = await pool.query<{ id: string }>(
        `INSERT INTO osrm_validations (
           requested_by, origin_lat, origin_lng, dest_lat, dest_lng, outcome
         )
         VALUES ($1, $2, $3, $4, $5, 'ruta_disponible') RETURNING id`,
        [userId, CENTER.lat, CENTER.lng, CENTER.lat + sequence * 0.01, CENTER.lng],
      );
      const order = await pool.query<{ id: string }>(
        `INSERT INTO orders (
           erp_folio, probable_delivery_date, customer_id, customer_name_snapshot,
           delivery_point_id, delivery_address_snapshot, delivery_lat, delivery_lng,
           contact_phone, delivery_window_text, dist_center_lat, dist_center_lng,
           initial_eta_seconds, initial_distance_meters, osrm_snap_distance_meters,
           osrm_validation_id, status, created_by
         )
         VALUES (
           $1, CURRENT_DATE, $2, 'Cliente cierre', $3, 'Calle de prueba',
           $4, $5, '5550000000', '09:00-18:00', $6, $7, 900, 5000, 10, $8, 'asignado', $9
         )
         RETURNING id`,
        [
          `CIERRE-${stopId.slice(0, 8)}`,
          customer.rows[0]!.id,
          point.rows[0]!.id,
          CENTER.lat + sequence * 0.01,
          CENTER.lng + sequence * 0.01,
          CENTER.lat,
          CENTER.lng,
          validation.rows[0]!.id,
          userId,
        ],
      );
      const orderId = order.rows[0]!.id;
      await pool.query(`INSERT INTO trip_stop_orders (trip_stop_id, order_id) VALUES ($1, $2)`, [
        stopId,
        orderId,
      ]);
      return { stopId, orderId };
    }

    async function addStopEntry(unitId: string, tripId: string, stopId: string, at: Date) {
      await pool.query(
        `INSERT INTO geofence_events (
           unit_id, trip_id, geofence_kind, geofence_key, event, origin_time, point_id
         )
         VALUES ($1, $2, 'parada', $3, 'entrada', $4, $5)`,
        [unitId, tripId, `parada:${stopId}`, at, crypto.randomUUID()],
      );
    }

    /**
     * Salida del corralón: la evidencia de que la unidad se fue. Sin ella la
     * compuerta no juzga un regreso (E05-REQ-53).
     */
    async function addCorralonExit(unitId: string, tripId: string | null, at: Date) {
      await pool.query(
        `INSERT INTO geofence_events (
           unit_id, trip_id, geofence_kind, geofence_key, event, origin_time, point_id
         )
         VALUES ($1, $2, 'corralon', $3, 'salida', $4, $5)`,
        [unitId, tripId, `corralon:${corralonId}`, at, crypto.randomUUID()],
      );
    }

    /** Entrada al corralón ya registrada: la permanencia que dispara el cierre. */
    async function addCorralonEntry(unitId: string, tripId: string | null, at: Date) {
      await pool.query(
        `INSERT INTO geofence_events (
           unit_id, trip_id, geofence_kind, geofence_key, event, origin_time, point_id
         )
         VALUES ($1, $2, 'corralon', $3, 'entrada', $4, $5)`,
        [unitId, tripId, `corralon:${corralonId}`, at, crypto.randomUUID()],
      );
    }

    /**
     * Limpieza de las pruebas que deben dejar un viaje abierto: cierra por el
     * mismo camino que la producción para no dejar una alerta activa, un
     * `close_source` nulo ni un viaje sin veredicto en la base compartida.
     */
    async function closeForCleanup(tripId: string) {
      const client = await pool.connect();
      try {
        await withTransactionOnClient(client, (tx) =>
          closeTrip(tx, {
            tripId,
            closeSource: 'manual',
            closedBy: userId,
            closedAt: new Date(),
            reason: 'limpieza de la prueba',
          }),
        );
      } finally {
        client.release();
      }
    }

    async function insertPoint(options: {
      unitId: string;
      at: Date;
      lat?: number;
      lng?: number;
      source?: 'localizador' | 'telefono';
      valid?: boolean;
    }) {
      await pool.query(
        `INSERT INTO telemetry_points (
           unit_id, source, origin_time, lat, lng, speed_kmh, valid, content_hash
         )
         VALUES ($1, $2, $3, $4, $5, 20, $6, sha256(convert_to($7, 'UTF8')))`,
        [
          options.unitId,
          options.source ?? 'localizador',
          options.at,
          options.lat ?? CENTER.lat,
          options.lng ?? CENTER.lng,
          options.valid ?? true,
          `${options.unitId}:${options.source ?? 'localizador'}:${options.at.toISOString()}:${Math.random()}`,
        ],
      );
    }

    async function verdictOf(tripId: string) {
      const res = await pool.query<{
        verdict: string;
        coverage_ratio: string | null;
        threshold: string;
        rule_version: number;
        frozen_at: Date | null;
        excluded_by: string | null;
        exclusion_reason: string | null;
        evidence: Record<string, unknown>;
      }>(
        `SELECT verdict, coverage_ratio, threshold, rule_version, frozen_at,
                excluded_by, exclusion_reason, evidence
           FROM trip_verdicts
          WHERE trip_id = $1`,
        [tripId],
      );
      return res.rows[0] ?? null;
    }

    async function tripRow(tripId: string) {
      const res = await pool.query<{
        status: string;
        closed_at: Date | null;
        closed_by: string | null;
        close_source: string | null;
      }>(`SELECT status, closed_at, closed_by, close_source FROM trips WHERE id = $1`, [tripId]);
      return res.rows[0]!;
    }

    function close(tripId: string, body: Record<string, unknown> = {}) {
      return app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/trips/${tripId}/close`,
        cookies: cookieFor(supervisorCookie),
        payload: body as never,
      });
    }

    function exclude(tripId: string, body: Record<string, unknown>) {
      return app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/trips/${tripId}/exclude`,
        cookies: cookieFor(supervisorCookie),
        payload: body as never,
      });
    }

    beforeAll(async () => {
      const partitionClient = await pool.connect();
      try {
        await ensureTelemetryPartitions(partitionClient, { now: new Date(), ahead: 2 });
      } finally {
        partitionClient.release();
      }

      const passwordHash = await hashPassword('CierreSupervisor123!');
      const supervisor = await pool.query<{ id: string }>(
        `INSERT INTO users (username, full_name, password_hash, role, status, must_change_password)
         VALUES ('c.supervisor', 'Supervisora de Cierre', $1, 'supervisor', 'active', false)
         RETURNING id`,
        [passwordHash],
      );
      userId = supervisor.rows[0]!.id;
      supervisorCookie = (await createSession(pool, userId))!.rawToken;

      const owner = await pool.query<{ id: string }>(
        `INSERT INTO users (username, full_name, password_hash, role, status, must_change_password)
         VALUES ('c.dueno', 'Dueño de Cierre', $1, 'dueno', 'active', false)
         RETURNING id`,
        [passwordHash],
      );
      ownerCookie = (await createSession(pool, owner.rows[0]!.id))!.rawToken;

      const operator = await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name) VALUES ('Operador de Cierre') RETURNING id`,
      );
      operatorId = operator.rows[0]!.id;

      // El corralón de esta suite, en el centro de distribución de la prueba.
      // Idempotente: un filtro (`-t`) puede volver a ejecutar el bloque y la
      // clave única del corralón activo no admite un segundo insert.
      const corralon = await pool.query<{ id: string }>(
        `INSERT INTO geofences (kind, name, lat, lng, radius_m)
         VALUES ('corralon', 'Corralón de cierre', $1, $2, 200)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [CENTER.lat, CENTER.lng],
      );
      corralonId =
        corralon.rows[0]?.id ??
        (
          await pool.query<{ id: string }>(
            `SELECT id
               FROM geofences
              WHERE kind = 'corralon' AND is_active
              ORDER BY id
              LIMIT 1`,
          )
        ).rows[0]!.id;
      const center = await pool.query(`SELECT 1 FROM company_settings WHERE id = 1`);
      if (center.rows.length === 0) {
        await pool.query(`INSERT INTO company_settings (id) VALUES (1)`);
      }
      await pool.query(
        `UPDATE company_settings
            SET dist_center_lat = $1, dist_center_lng = $2
          WHERE id = 1`,
        [CENTER.lat, CENTER.lng],
      );
    });

    it('cierra a mano con autor, hora, fuente y bitácora (E05-REQ-48)', async () => {
      const { unitId } = await createUnitWithDevice('CIE-01');
      const startedAt = new Date(Date.now() - 3 * HOUR);
      const tripId = await createTrip({
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(startedAt.getTime() + 2 * HOUR),
        startedAt,
      });

      const response = await close(tripId, { reason: 'Volvió antes' });
      expect(response.statusCode).toBe(200);

      const trip = await tripRow(tripId);
      expect(trip.status).toBe('cerrado');
      expect(trip.close_source).toBe('manual');
      expect(trip.closed_by).toBe(userId);
      expect(trip.closed_at).not.toBeNull();

      const events = await pool.query<{ payload: Record<string, unknown> }>(
        `SELECT payload FROM dispatch_events
          WHERE entity_type = 'trip' AND entity_id = $1 AND event_type = 'trip_closed'`,
        [tripId],
      );
      expect(events.rows).toHaveLength(1);
      expect(events.rows[0]!.payload.reason).toBe('Volvió antes');

      // El juicio se guarda en la misma transacción del cierre.
      const verdict = await verdictOf(tripId);
      expect(verdict).not.toBeNull();
      expect(verdict!.rule_version).toBe(1);
      expect(Number(verdict!.threshold)).toBeCloseTo(0.8, 4);
    });

    it('rechaza el cierre fuera de curso y el segundo cierre (E05-REQ-49)', async () => {
      const { unitId } = await createUnitWithDevice('CIE-02');
      const assigned = await createTrip({
        unitId,
        status: 'asignado',
        plannedDepartureAt: new Date(Date.now() + HOUR),
      });

      const notClosable = await close(assigned, {});
      expect(notClosable.statusCode).toBe(409);
      expect(notClosable.json().code).toBe('TRIP_NOT_CLOSABLE');
      expect((await tripRow(assigned)).status).toBe('asignado');

      const another = await createUnitWithDevice('CIE-02B');
      const notClosableTrip = assigned;
      const startedAt = new Date(Date.now() - 2 * HOUR);
      const tripId = await createTrip({
        unitId: another.unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(startedAt.getTime() + HOUR),
        startedAt,
      });
      expect((await close(tripId, {})).statusCode).toBe(200);

      const again = await close(tripId, {});
      expect(again.statusCode).toBe(409);
      expect(again.json().code).toBe('TRIP_ALREADY_CLOSED');
      expect(notClosableTrip).toBe(assigned);
    });

    it('valida la hora del cierre declarada (E05-REQ-50)', async () => {
      const { unitId } = await createUnitWithDevice('CIE-03');
      const startedAt = new Date(Date.now() - 2 * HOUR);
      const tripId = await createTrip({
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(startedAt.getTime() + HOUR),
        startedAt,
      });

      const before = await close(tripId, {
        closedAt: new Date(startedAt.getTime() - 60_000).toISOString(),
      });
      expect(before.statusCode).toBe(400);
      expect(before.json().code).toBe('VALIDATION_ERROR');
      expect(before.json().fields.closedAt).toBeTruthy();

      const future = await close(tripId, {
        closedAt: new Date(Date.now() + HOUR).toISOString(),
      });
      expect(future.statusCode).toBe(400);
      expect(future.json().fields.closedAt).toBeTruthy();

      // El viaje sigue intacto después de los dos rechazos.
      expect((await tripRow(tripId)).status).toBe('en_curso');
    });

    it('solo el supervisor cierra y opera la exclusión (AD-14)', async () => {
      const { unitId } = await createUnitWithDevice('CIE-04');
      const startedAt = new Date(Date.now() - 2 * HOUR);
      const tripId = await createTrip({
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(startedAt.getTime() + HOUR),
        startedAt,
      });

      const ownerClose = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/trips/${tripId}/close`,
        cookies: cookieFor(ownerCookie),
        payload: {},
      });
      expect(ownerClose.statusCode).toBe(403);
      expect((await tripRow(tripId)).status).toBe('en_curso');
    });

    it('cierra solo al volver al corralón con la hora del punto y sin bitácora (E05-REQ-51, E05-REQ-52, INV-5)', async () => {
      const { unitId, imei } = await createUnitWithDevice('CIE-05');
      const startedAt = new Date(Date.now() - 4 * HOUR);
      const tripId = await createTrip({
        unitId,
        plannedDepartureAt: startedAt,
        // Regreso hace una hora: la entrada de ahora cae dentro de la compuerta.
        plannedReturnAt: new Date(Date.now() - HOUR),
        startedAt,
      });

      const first = new Date(Date.now() - 8 * 60_000);
      const second = new Date(Date.now() - 1 * 60_000);
      // La unidad salió del patio al arrancar: hay regreso que juzgar.
      await addCorralonExit(unitId, tripId, new Date(startedAt.getTime() + 60_000));
      expect((await push(forwarded(first.toISOString(), imei))).statusCode).toBe(200);
      // Con un punto no hay permanencia: el viaje sigue en curso.
      expect((await tripRow(tripId)).status).toBe('en_curso');

      expect((await push(forwarded(second.toISOString(), imei))).statusCode).toBe(200);

      const trip = await tripRow(tripId);
      expect(trip.status).toBe('cerrado');
      expect(trip.close_source).toBe('automatico');
      expect(trip.closed_by).toBeNull();
      // La hora del hecho es la del punto que completó la evidencia.
      expect(trip.closed_at!.toISOString()).toBe(second.toISOString());

      const events = await pool.query(
        `SELECT 1 FROM dispatch_events
          WHERE entity_type = 'trip' AND entity_id = $1`,
        [tripId],
      );
      expect(events.rows).toHaveLength(0);
      expect(await verdictOf(tripId)).not.toBeNull();
    });

    it('confirma el punto aunque el cierre automático falle (E05-REQ-51)', async () => {
      const { unitId, imei } = await createUnitWithDevice('CIE-05B');
      const startedAt = new Date(Date.now() - 4 * HOUR);
      const tripId = await createTrip({
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(Date.now() - HOUR),
        startedAt,
      });

      // El cierre se fuerza a fallar con un disparador: la señal llega después
      // del commit y su excepción no puede revertir el punto que la produjo
      // (`INV-6`, `E05-REQ-51`). La recuperación horaria lo reintenta luego.
      await pool.query(
        `CREATE FUNCTION itest_fail_close() RETURNS trigger AS $$
         BEGIN
           RAISE EXCEPTION 'simulated automatic close failure';
         END $$ LANGUAGE plpgsql`,
      );
      await pool.query(
        `CREATE TRIGGER itest_fail_close BEFORE UPDATE ON trips
           FOR EACH ROW
           WHEN (OLD.id = '${tripId}'::uuid AND NEW.status = 'cerrado')
         EXECUTE FUNCTION itest_fail_close()`,
      );

      let second: Date;
      try {
        const first = new Date(Date.now() - 8 * 60_000);
        second = new Date(Date.now() - 1 * 60_000);
        // La unidad salió del patio: la entrada de ahora es un regreso real.
        await addCorralonExit(unitId, tripId, new Date(startedAt.getTime() + 60_000));
        expect((await push(forwarded(first.toISOString(), imei))).statusCode).toBe(200);
        const response = await push(forwarded(second.toISOString(), imei));
        expect(response.statusCode).toBe(200);
        expect(response.json().accepted).toBe(1);
      } finally {
        await pool.query('DROP TRIGGER IF EXISTS itest_fail_close ON trips');
        await pool.query('DROP FUNCTION IF EXISTS itest_fail_close()');
      }

      // El viaje sigue abierto —el cierre no ocurrió— pero el punto es historia.
      expect((await tripRow(tripId)).status).toBe('en_curso');
      const stored = await pool.query(
        `SELECT 1 FROM telemetry_points WHERE unit_id = $1 AND origin_time = $2`,
        [unitId, second],
      );
      expect(stored.rows).toHaveLength(1);

      // Se cierra aquí: su entrada al corralón quedó dentro de la compuerta y no
      // debe convertirse en candidato permanente de la recuperación de otra
      // prueba.
      await pool.query(
        `UPDATE trips SET status = 'cerrado', closed_at = now(), close_source = 'automatico'
          WHERE id = $1`,
        [tripId],
      );
    });

    it('sugiere el cierre antes de la compuerta y cierra en ella (E05-REQ-53)', async () => {
      const early = await createUnitWithDevice('CIE-06');
      const earlyStart = new Date(Date.now() - 60 * 60_000);
      const earlyTrip = await createTrip({
        unitId: early.unitId,
        plannedDepartureAt: earlyStart,
        // Dos horas de viaje que regresa en una hora: la compuerta es a +30 min.
        plannedReturnAt: new Date(earlyStart.getTime() + 2 * HOUR),
        startedAt: earlyStart,
      });

      await addCorralonExit(early.unitId, earlyTrip, new Date(earlyStart.getTime() + 60_000));
      await push(forwarded(new Date(Date.now() - 6 * 60_000).toISOString(), early.imei));
      await push(forwarded(new Date(Date.now() - 1 * 60_000).toISOString(), early.imei));

      expect((await tripRow(earlyTrip)).status).toBe('en_curso');
      const suggestion = await pool.query<{ detail: Record<string, unknown> }>(
        `SELECT detail FROM alerts
          WHERE type = 'cierre_sugerido' AND status = 'activa' AND trip_id = $1`,
        [earlyTrip],
      );
      expect(suggestion.rows).toHaveLength(1);
      expect(suggestion.rows[0]!.detail.gateAt).toBeTruthy();

      // La misma unidad registra otra entrada después de la compuerta: un viaje
      // nuevo con el regreso hace una hora cierra al completar la permanencia.
      const unit = await createUnitWithDevice('CIE-07');
      const start = new Date(Date.now() - 4 * HOUR);
      const tripId = await createTrip({
        unitId: unit.unitId,
        plannedDepartureAt: start,
        plannedReturnAt: new Date(Date.now() - HOUR),
        startedAt: start,
      });
      await addCorralonExit(unit.unitId, tripId, new Date(start.getTime() + 60_000));
      await push(forwarded(new Date(Date.now() - 9 * 60_000).toISOString(), unit.imei));
      await push(forwarded(new Date(Date.now() - 2 * 60_000).toISOString(), unit.imei));

      expect((await tripRow(tripId)).status).toBe('cerrado');
    });

    it('abre envíos abiertos con paradas y pedidos sin impedir el cierre (E05-REQ-55)', async () => {
      const { unitId } = await createUnitWithDevice('CIE-08');
      const startedAt = new Date(Date.now() - 3 * HOUR);
      const tripId = await createTrip({
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(startedAt.getTime() + 2 * HOUR),
        startedAt,
      });
      const visited = await addDeliveryStop(tripId, 1, { withOrder: true });
      const missed = await addDeliveryStop(tripId, 2, { withOrder: true });
      await addStopEntry(unitId, tripId, visited.stopId, new Date(Date.now() - 2 * HOUR));

      const response = await close(tripId, { reason: 'Fin del turno' });
      expect(response.statusCode).toBe(200);

      const alert = await pool.query<{ detail: Record<string, unknown> }>(
        `SELECT detail FROM alerts
          WHERE type = 'envios_abiertos' AND status = 'activa' AND trip_id = $1`,
        [tripId],
      );
      expect(alert.rows).toHaveLength(1);
      const detail = alert.rows[0]!.detail as {
        stopCount: number;
        stops: Array<{ stopId: string; orderIds: string[] }>;
      };
      expect(detail.stopCount).toBe(1);
      expect(detail.stops[0]!.stopId).toBe(missed.stopId);
      expect(detail.stops[0]!.orderIds).toEqual([missed.orderId]);
    });

    it('guarda el veredicto con cobertura, umbral y versión (E05-REQ-56)', async () => {
      const { unitId } = await createUnitWithDevice('CIE-09');
      const startedAt = new Date(Date.now() - 4 * HOUR);
      const closedAt = new Date(Date.now() - 2 * HOUR);
      const tripId = await createTrip({
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: closedAt,
        startedAt,
      });
      // Una hora y cincuenta minutos de puntos cada cinco minutos: > 80 % de las
      // doce celdas de la ventana de dos horas.
      for (let minute = 0; minute < 110; minute += 5) {
        await insertPoint({ unitId, at: new Date(startedAt.getTime() + minute * 60_000) });
      }

      expect((await close(tripId, { closedAt: closedAt.toISOString() })).statusCode).toBe(200);

      const verdict = await verdictOf(tripId);
      expect(verdict!.verdict).toBe('completo');
      expect(Number(verdict!.coverage_ratio)).toBeGreaterThanOrEqual(0.8);
      expect(Number(verdict!.threshold)).toBeCloseTo(0.8, 4);
      expect(verdict!.rule_version).toBe(1);
      expect(verdict!.evidence).toMatchObject({ rule: 'coverage-cells', cells: 12 });
    });

    it('nunca declara completo un viaje cuya ruta dejó de existir (E05-REQ-56)', async () => {
      const { unitId, imei } = await createUnitWithDevice('CIE-10');
      const startedAt = new Date(Date.now() - 4 * HOUR);
      const closedAt = new Date(Date.now() - 2 * HOUR);
      const tripId = await createTrip({
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: closedAt,
        startedAt,
      });
      for (let minute = 0; minute < 110; minute += 5) {
        await insertPoint({ unitId, at: new Date(startedAt.getTime() + minute * 60_000) });
      }
      expect((await close(tripId, { closedAt: closedAt.toISOString() })).statusCode).toBe(200);
      expect((await verdictOf(tripId))!.verdict).toBe('completo');

      // Sin ruta vigente el juicio se corrige: nunca se declara completo.
      await pool.query(`DELETE FROM trip_planned_routes WHERE trip_id = $1`, [tripId]);
      const late = new Date(startedAt.getTime() + 100 * 60_000);
      expect((await push(forwarded(late.toISOString(), imei))).statusCode).toBe(200);

      const verdict = await verdictOf(tripId);
      expect(verdict!.verdict).toBe('incompleto');
      expect(verdict!.evidence).toMatchObject({ hasRoute: false });
    });

    it('excluye el viaje cancelado y el que decide el supervisor (E05-REQ-57)', async () => {
      const { unitId } = await createUnitWithDevice('CIE-11');
      const cancelled = await createTrip({
        unitId,
        status: 'asignado',
        plannedDepartureAt: new Date(Date.now() + HOUR),
      });
      const cancelResponse = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/trips/${cancelled}/cancel`,
        cookies: cookieFor(supervisorCookie),
        payload: { reason: 'Cliente cerró' },
      });
      expect(cancelResponse.statusCode).toBe(200);

      const cancelledVerdict = await verdictOf(cancelled);
      expect(cancelledVerdict).toMatchObject({
        verdict: 'excluido',
        excluded_by: null,
        exclusion_reason: 'cancelado',
      });
      expect(cancelledVerdict!.frozen_at).not.toBeNull();

      const startedAt = new Date(Date.now() - 2 * HOUR);
      const closedUnit = await createUnitWithDevice('CIE-11B');
      const closedTrip = await createTrip({
        unitId: closedUnit.unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(startedAt.getTime() + HOUR),
        startedAt,
      });
      expect((await close(closedTrip, {})).statusCode).toBe(200);

      const excluded = await exclude(closedTrip, { reason: 'Equipo de prueba' });
      expect(excluded.statusCode).toBe(200);
      const manual = await verdictOf(closedTrip);
      expect(manual).toMatchObject({
        verdict: 'excluido',
        excluded_by: userId,
        exclusion_reason: 'Equipo de prueba',
      });
      expect(manual!.frozen_at).not.toBeNull();

      // Solo un viaje cerrado se excluye, y el motivo es obligatorio.
      const open = await createTrip({
        unitId: await createUnitWithDevice('CIE-12').then((unit) => unit.unitId),
        status: 'asignado',
        plannedDepartureAt: new Date(Date.now() + HOUR),
      });
      const notExcludable = await exclude(open, { reason: 'Sin cerrar' });
      expect(notExcludable.statusCode).toBe(409);
      expect(notExcludable.json().code).toBe('TRIP_NOT_EXCLUDABLE');

      const noReason = await exclude(closedTrip, { reason: '   ' });
      expect(noReason.statusCode).toBe(400);
      expect(noReason.json().fields.reason).toBeTruthy();
    });

    it('no reescribe un veredicto congelado al excluirlo (E05-REQ-57, E05-REQ-59)', async () => {
      const { unitId } = await createUnitWithDevice('CIE-11C');
      const startedAt = new Date(Date.now() - 2 * HOUR);
      const tripId = await createTrip({
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(startedAt.getTime() + HOUR),
        startedAt,
      });
      expect((await close(tripId, {})).statusCode).toBe(200);

      // La ventana de reconciliación venció: el juicio guardado es historia.
      await pool.query(`UPDATE trip_verdicts SET frozen_at = now() WHERE trip_id = $1`, [tripId]);
      const before = await verdictOf(tripId);

      const rejected = await exclude(tripId, { reason: 'Fuera de plazo' });
      expect(rejected.statusCode).toBe(409);
      expect(rejected.json().code).toBe('TRIP_NOT_EXCLUDABLE');

      const after = await verdictOf(tripId);
      expect(after).toMatchObject({
        verdict: before!.verdict,
        excluded_by: null,
        exclusion_reason: null,
      });
      expect(after!.frozen_at!.toISOString()).toBe(before!.frozen_at!.toISOString());
    });

    it('cierra una sola vez con dos cierres en carrera (E05-REQ-47, E05-REQ-49)', async () => {
      const { unitId } = await createUnitWithDevice('CIE-19');
      const startedAt = new Date(Date.now() - 2 * HOUR);
      const tripId = await createTrip({
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(startedAt.getTime() + HOUR),
        startedAt,
      });

      const responses = await Promise.all([close(tripId, {}), close(tripId, {})]);
      const statuses = responses.map((response) => response.statusCode).sort();
      expect(statuses).toEqual([200, 409]);
      const rejected = responses.find((response) => response.statusCode === 409)!;
      expect(rejected.json().code).toBe('TRIP_ALREADY_CLOSED');

      // El viaje quedó cerrado una sola vez: una hora de cierre, un autor y una
      // sola fila de bitácora y de veredicto.
      const trip = await tripRow(tripId);
      expect(trip.status).toBe('cerrado');
      expect(trip.close_source).toBe('manual');
      expect(trip.closed_by).toBe(userId);

      const events = await pool.query(
        `SELECT 1 FROM dispatch_events
          WHERE entity_type = 'trip' AND entity_id = $1 AND event_type = 'trip_closed'`,
        [tripId],
      );
      expect(events.rows).toHaveLength(1);
      const verdicts = await pool.query(`SELECT 1 FROM trip_verdicts WHERE trip_id = $1`, [tripId]);
      expect(verdicts.rows).toHaveLength(1);
    });

    it('recalcula el veredicto con telemetría atrasada (E05-REQ-58)', async () => {
      const { unitId, imei } = await createUnitWithDevice('CIE-13');
      const startedAt = new Date(Date.now() - 4 * HOUR);
      const closedAt = new Date(startedAt.getTime() + 2 * HOUR);
      const tripId = await createTrip({
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: closedAt,
        startedAt,
      });
      // Solo la primera mitad del viaje: seis de doce celdas.
      for (let minute = 0; minute < 55; minute += 5) {
        await insertPoint({ unitId, at: new Date(startedAt.getTime() + minute * 60_000) });
      }
      expect((await close(tripId, { closedAt: closedAt.toISOString() })).statusCode).toBe(200);
      expect((await verdictOf(tripId))!.verdict).toBe('incompleto');

      // Los puntos que faltaban llegan atrasados por el push.
      for (let minute = 60; minute < 115; minute += 5) {
        const at = new Date(startedAt.getTime() + minute * 60_000);
        expect((await push(forwarded(at.toISOString(), imei))).statusCode).toBe(200);
      }

      const verdict = await verdictOf(tripId);
      expect(verdict!.verdict).toBe('completo');
      expect(verdict!.frozen_at).toBeNull();
      // El viaje no se reabrió: sigue cerrado con su hora original.
      const trip = await tripRow(tripId);
      expect(trip.status).toBe('cerrado');
      expect(trip.closed_at!.toISOString()).toBe(closedAt.toISOString());
    });

    it('congela el veredicto al vencer la ventana y deja de recalcularlo (E05-REQ-59)', async () => {
      const { unitId, imei } = await createUnitWithDevice('CIE-14');
      const startedAt = new Date(Date.now() - 82 * HOUR);
      const closedAt = new Date(Date.now() - 80 * HOUR);
      const tripId = await createTrip({
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: closedAt,
        startedAt,
      });
      for (let minute = 0; minute < 55; minute += 5) {
        await insertPoint({ unitId, at: new Date(startedAt.getTime() + minute * 60_000) });
      }
      expect((await close(tripId, { closedAt: closedAt.toISOString() })).statusCode).toBe(200);
      expect((await verdictOf(tripId))!.verdict).toBe('incompleto');

      const frozen = await runVerdictFreezeCheck({ pool });
      expect(frozen.frozen).toBeGreaterThanOrEqual(1);
      const afterFreeze = await verdictOf(tripId);
      expect(afterFreeze!.frozen_at).not.toBeNull();

      // Un punto atrasado entra a la historia pero ya no mueve el juicio.
      const late = new Date(startedAt.getTime() + 70 * 60_000);
      expect((await push(forwarded(late.toISOString(), imei))).statusCode).toBe(200);
      expect((await verdictOf(tripId))!.verdict).toBe('incompleto');
    });

    it('abre viaje_sin_cerrar a las dos horas y lo omite con sugerencia activa (E05-REQ-54)', async () => {
      const withoutSuggestion = await createUnitWithDevice('CIE-15');
      const start = new Date(Date.now() - 5 * HOUR);
      const tripId = await createTrip({
        unitId: withoutSuggestion.unitId,
        plannedDepartureAt: start,
        plannedReturnAt: new Date(Date.now() - 3 * HOUR),
        startedAt: start,
      });

      const withSuggestion = await createUnitWithDevice('CIE-16');
      const suggestedStart = new Date(Date.now() - 5 * HOUR);
      const suggestedTrip = await createTrip({
        unitId: withSuggestion.unitId,
        plannedDepartureAt: suggestedStart,
        plannedReturnAt: new Date(Date.now() - 3 * HOUR),
        startedAt: suggestedStart,
      });
      await pool.query(
        `INSERT INTO alerts (type, status, unit_id, trip_id, origin_time, dedupe_key, detail, seq)
         SELECT 'cierre_sugerido', 'activa', $1, $2, now(), $3, '{}'::jsonb, last_seq
           FROM (SELECT last_seq FROM telemetry_stream_seq WHERE id = 1) AS counter`,
        [withSuggestion.unitId, suggestedTrip, `cierre_sugerido:${suggestedTrip}`],
      );

      await runUnclosedTripCheck({ pool });

      const opened = await pool.query(
        `SELECT 1 FROM alerts
          WHERE type = 'viaje_sin_cerrar' AND status = 'activa' AND trip_id = $1`,
        [tripId],
      );
      expect(opened.rows).toHaveLength(1);
      expect(await verdictOf(tripId)).toBeNull();

      const skipped = await pool.query(
        `SELECT 1 FROM alerts
          WHERE type = 'viaje_sin_cerrar' AND trip_id = $1`,
        [suggestedTrip],
      );
      expect(skipped.rows).toHaveLength(0);
    });

    it('recupera el cierre pendiente solo si la entrada cae en la compuerta (E05-REQ-51)', async () => {
      const inside = await createUnitWithDevice('CIE-20');
      const insideStart = new Date(Date.now() - 4 * HOUR);
      const insideTrip = await createTrip({
        unitId: inside.unitId,
        plannedDepartureAt: insideStart,
        // El regreso planeado quedó hace una hora: la compuerta, hace 1 h 30.
        plannedReturnAt: new Date(Date.now() - HOUR),
        startedAt: insideStart,
      });
      const outside = await createUnitWithDevice('CIE-21');
      const outsideStart = new Date(Date.now() - 2 * HOUR);
      const outsideTrip = await createTrip({
        unitId: outside.unitId,
        plannedDepartureAt: outsideStart,
        // Dos horas de viaje con el regreso en este momento: compuerta a −30 min.
        plannedReturnAt: new Date(outsideStart.getTime() + 2 * HOUR),
        startedAt: outsideStart,
      });

      const insideExit = new Date(insideStart.getTime() + 60_000);
      await addCorralonExit(inside.unitId, insideTrip, insideExit);
      const insideEntry = new Date(Date.now() - 20 * 60_000);
      await addCorralonEntry(inside.unitId, insideTrip, insideEntry);
      await addCorralonExit(outside.unitId, outsideTrip, new Date(outsideStart.getTime() + 60_000));
      await addCorralonEntry(outside.unitId, outsideTrip, new Date(Date.now() - 40 * 60_000));

      const logs: Array<Record<string, unknown>> = [];
      const result = await runPendingCloseCheck({
        pool,
        log: (event) => logs.push(event),
      });

      expect(result.skipped).toBe(false);
      expect(result.failed).toBe(0);
      // Se afirma por viaje y por log: los contadores globales de una base
      // compartida dependen de qué otros casos dejaron candidatos.
      expect(logs).toContainEqual({
        event: 'telemetry_pending_close_closed',
        tripId: insideTrip,
        unitId: inside.unitId,
        closedAt: insideEntry.toISOString(),
        exitId: expect.any(String),
        exitOriginTime: insideExit.toISOString(),
      });
      expect(logs.filter((event) => event.tripId === outsideTrip)).toHaveLength(0);
      const closed = await tripRow(insideTrip);
      expect(closed).toMatchObject({
        status: 'cerrado',
        close_source: 'automatico',
        closed_by: null,
      });
      // La hora del hecho es la de la entrada y el juicio se guarda con ella.
      expect(closed.closed_at!.toISOString()).toBe(insideEntry.toISOString());
      expect(await verdictOf(insideTrip)).not.toBeNull();
      expect((await tripRow(outsideTrip)).status).toBe('en_curso');
    });

    it('no cierra sin salida del corralón y deja viaje_sin_cerrar como única salida (REQ-01, REQ-02)', async () => {
      const { unitId } = await createUnitWithDevice('CIE-25');
      const startedAt = new Date(Date.now() - 5 * HOUR);
      const tripId = await createTrip({
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(Date.now() - 3 * HOUR),
        startedAt,
      });
      // La entrada está en la compuerta, pero la unidad nunca salió: el viaje
      // arrancó a mano con el camión todavía en el patio.
      await addCorralonEntry(unitId, tripId, new Date(Date.now() - 2 * HOUR));

      const logs: Array<Record<string, unknown>> = [];
      await runPendingCloseCheck({ pool, log: (event) => logs.push(event) });

      // La recuperación salta el viaje, no lo escribe: ni estado ni veredicto.
      expect(logs).toContainEqual({
        event: 'telemetry_pending_close_skipped',
        tripId,
        unitId,
        reason: 'no_exit',
      });
      expect(await tripRow(tripId)).toMatchObject({ status: 'en_curso', closed_at: null });
      expect(await verdictOf(tripId)).toBeNull();

      // La única salida operativa del viaje sin salida es el aviso.
      await runUnclosedTripCheck({ pool });
      const opened = await pool.query(
        `SELECT 1 FROM alerts
          WHERE type = 'viaje_sin_cerrar' AND status = 'activa' AND trip_id = $1`,
        [tripId],
      );
      expect(opened.rows).toHaveLength(1);

      // Limpieza: el viaje no se cierra en esta prueba y no debe quedar como
      // candidato permanente de las corridas siguientes de la suite.
      await closeForCleanup(tripId);
    });

    it('cierra con la salida posterior al arranque y no reescribe en la segunda corrida (REQ-01, REQ-03)', async () => {
      const { unitId } = await createUnitWithDevice('CIE-26');
      const startedAt = new Date(Date.now() - 4 * HOUR);
      const tripId = await createTrip({
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(Date.now() - HOUR),
        startedAt,
      });
      // La unidad se fue un minuto después de arrancar y volvió hoy: hay regreso.
      const exit = new Date(startedAt.getTime() + 60_000);
      await addCorralonExit(unitId, tripId, exit);
      const entry = new Date(Date.now() - 20 * 60_000);
      await addCorralonEntry(unitId, tripId, entry);

      const closedLogs: Array<Record<string, unknown>> = [];
      await runPendingCloseCheck({ pool, log: (event) => closedLogs.push(event) });

      // INV-5: el cierre enlaza la salida que lo justificó.
      expect(closedLogs).toContainEqual({
        event: 'telemetry_pending_close_closed',
        tripId,
        unitId,
        closedAt: entry.toISOString(),
        exitId: expect.any(String),
        exitOriginTime: exit.toISOString(),
      });
      const closed = await tripRow(tripId);
      expect(closed).toMatchObject({
        status: 'cerrado',
        close_source: 'automatico',
        closed_by: null,
      });
      expect(closed.closed_at!.toISOString()).toBe(entry.toISOString());
      const judged = await pool.query<{ evaluated_at: Date }>(
        `SELECT evaluated_at FROM trip_verdicts WHERE trip_id = $1`,
        [tripId],
      );
      expect(judged.rows).toHaveLength(1);
      const evaluatedAt = judged.rows[0]!.evaluated_at.toISOString();

      // Segunda corrida: el viaje ya cerró y nadie reescribe su cierre ni su juicio.
      const logs: Array<Record<string, unknown>> = [];
      await runPendingCloseCheck({ pool, log: (event) => logs.push(event) });
      expect(logs.filter((event) => event.tripId === tripId)).toHaveLength(0);
      expect((await tripRow(tripId)).closed_at!.toISOString()).toBe(entry.toISOString());
      const again = await pool.query<{ evaluated_at: Date }>(
        `SELECT evaluated_at FROM trip_verdicts WHERE trip_id = $1`,
        [tripId],
      );
      expect(again.rows).toHaveLength(1);
      expect(again.rows[0]!.evaluated_at.toISOString()).toBe(evaluatedAt);
    });

    it('acepta la salida que coincide con el arranque y la de la ausencia vigente (REQ-01, REQ-03)', async () => {
      // Arranque por telemetría: `startTripByUnit` copia la hora de la salida,
      // así que la igualdad cuenta como salida válida (`REQ-03`).
      const onStart = await createUnitWithDevice('CIE-27');
      const onStartAt = new Date(Date.now() - 4 * HOUR);
      const onStartTrip = await createTrip({
        unitId: onStart.unitId,
        plannedDepartureAt: onStartAt,
        plannedReturnAt: new Date(Date.now() - HOUR),
        startedAt: onStartAt,
      });
      await addCorralonExit(onStart.unitId, onStartTrip, onStartAt);
      const onStartEntry = new Date(Date.now() - 15 * 60_000);
      await addCorralonEntry(onStart.unitId, onStartTrip, onStartEntry);

      // Arranque manual tardío: la salida es quince minutos anterior al
      // arranque y **no** hay entrada intermedia (la única entrada es el
      // regreso que se juzga). Cambio de regla del 2026-12-14
      // (`story-cierre-automatico-arranque-tardio`): este caso afirmaba el
      // rechazo de la salida anterior, que el ticket previo documentó como
      // comportamiento temporal. El arranque manual tardío es el caso común
      // cuando la telemetría no ve la salida, y la ausencia vigente —la última
      // salida antes del arranque sin una `entrada` después— sí prueba que la
      // unidad estaba fuera. El viaje cierra con la hora de su entrada, igual
      // que el cierre normal, y la igualdad exacta de arriba no cambia.
      const earlier = await createUnitWithDevice('CIE-28');
      const earlierStart = new Date(Date.now() - 4 * HOUR);
      const earlierTrip = await createTrip({
        unitId: earlier.unitId,
        plannedDepartureAt: earlierStart,
        plannedReturnAt: new Date(Date.now() - HOUR),
        startedAt: earlierStart,
      });
      const earlierExit = new Date(earlierStart.getTime() - 15 * 60_000);
      await addCorralonExit(earlier.unitId, earlierTrip, earlierExit);
      const earlierEntry = new Date(Date.now() - 15 * 60_000);
      await addCorralonEntry(earlier.unitId, earlierTrip, earlierEntry);

      const logs: Array<Record<string, unknown>> = [];
      await runPendingCloseCheck({ pool, log: (event) => logs.push(event) });

      const closed = await tripRow(onStartTrip);
      expect(closed.status).toBe('cerrado');
      expect(closed.closed_at!.toISOString()).toBe(onStartEntry.toISOString());
      expect(logs).toContainEqual({
        event: 'telemetry_pending_close_closed',
        tripId: onStartTrip,
        unitId: onStart.unitId,
        closedAt: onStartEntry.toISOString(),
        exitId: expect.any(String),
        exitOriginTime: onStartAt.toISOString(),
      });

      // La evidencia enlazada por `INV-5` es la salida de la ausencia, no la
      // entrada del regreso.
      const late = await tripRow(earlierTrip);
      expect(late).toMatchObject({ status: 'cerrado', close_source: 'automatico' });
      expect(late.closed_at!.toISOString()).toBe(earlierEntry.toISOString());
      expect(await verdictOf(earlierTrip)).not.toBeNull();
      expect(logs).toContainEqual({
        event: 'telemetry_pending_close_closed',
        tripId: earlierTrip,
        unitId: earlier.unitId,
        closedAt: earlierEntry.toISOString(),
        exitId: expect.any(String),
        exitOriginTime: earlierExit.toISOString(),
      });
    });

    it('no cierra con la salida del viaje anterior y deja viaje_sin_cerrar como única salida (REQ-02, REQ-04)', async () => {
      const { unitId } = await createUnitWithDevice('CIE-29');
      const startedAt = new Date(Date.now() - 5 * HOUR);
      const tripId = await createTrip({
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(Date.now() - 4 * HOUR),
        startedAt,
      });
      // Viaje anterior de la misma unidad: salió del patio y volvió antes de
      // que este viaje arrancara. Sin una salida nueva, su salida no prueba
      // dónde estaba la unidad al arrancar: la `entrada` intermedia lo impide.
      // Las dos filas van sin viaje abierto (`trip_id` nulo): el ancla es la
      // unidad y una implementación por viaje no debe pasar esta prueba.
      await addCorralonExit(unitId, null, new Date(startedAt.getTime() - 15 * 60_000));
      await addCorralonEntry(unitId, null, new Date(startedAt.getTime() - 10 * 60_000));
      // El regreso de este viaje sí cae en la compuerta: sin salida que lo
      // justifique, ni se cierra ni se juzga.
      await addCorralonEntry(unitId, tripId, new Date(Date.now() - 3 * HOUR));

      const logs: Array<Record<string, unknown>> = [];
      await runPendingCloseCheck({ pool, log: (event) => logs.push(event) });

      expect(logs).toContainEqual({
        event: 'telemetry_pending_close_skipped',
        tripId,
        unitId,
        reason: 'no_exit',
      });
      expect(await tripRow(tripId)).toMatchObject({ status: 'en_curso', closed_at: null });
      expect(await verdictOf(tripId)).toBeNull();

      // La única salida operativa sigue siendo el aviso de viaje sin cerrar.
      await runUnclosedTripCheck({ pool });
      const opened = await pool.query(
        `SELECT 1 FROM alerts
          WHERE type = 'viaje_sin_cerrar' AND status = 'activa' AND trip_id = $1`,
        [tripId],
      );
      expect(opened.rows).toHaveLength(1);

      await closeForCleanup(tripId);
    });

    it('usa la salida nueva cuando la del viaje anterior tiene su entrada (REQ-01, REQ-02)', async () => {
      const { unitId } = await createUnitWithDevice('CIE-30');
      const startedAt = new Date(Date.now() - 4 * HOUR);
      const tripId = await createTrip({
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(Date.now() - HOUR),
        startedAt,
      });
      // Viaje anterior: su salida y la entrada que prueba que la unidad estaba
      // de vuelta. La salida nueva —posterior a esa entrada y anterior al
      // arranque— es la que abre la ausencia vigente y la única que vale. Las
      // del viaje anterior van sin viaje abierto, para probar el ancla en unidad.
      const oldExit = new Date(startedAt.getTime() - 15 * 60_000);
      await addCorralonExit(unitId, null, oldExit);
      await addCorralonEntry(unitId, null, new Date(startedAt.getTime() - 10 * 60_000));
      const newExit = new Date(startedAt.getTime() - 3 * 60_000);
      await addCorralonExit(unitId, null, newExit);
      const entry = new Date(Date.now() - 20 * 60_000);
      await addCorralonEntry(unitId, tripId, entry);

      const logs: Array<Record<string, unknown>> = [];
      await runPendingCloseCheck({ pool, log: (event) => logs.push(event) });

      expect((await tripRow(tripId)).status).toBe('cerrado');
      expect((await tripRow(tripId)).closed_at!.toISOString()).toBe(entry.toISOString());
      expect(logs).toContainEqual({
        event: 'telemetry_pending_close_closed',
        tripId,
        unitId,
        closedAt: entry.toISOString(),
        exitId: expect.any(String),
        exitOriginTime: newExit.toISOString(),
      });
    });

    it('no cierra ni sugiere si la estancia se completó dentro de la histéresis (REQ-01, REQ-03)', async () => {
      const { unitId } = await createUnitWithDevice('CIE-31');
      const startedAt = new Date(Date.now() - 4 * HOUR);
      const tripId = await createTrip({
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(Date.now() - HOUR),
        startedAt,
      });
      // La salida del viaje anterior y la vuelta al patio dos minutos antes del
      // arranque manual. La fila `entrada` se completa con el punto que cierra
      // los cinco minutos de permanencia, tres minutos después del arranque:
      // sin la ventana de histéresis quedaría fuera y la salida vieja pasaría.
      await addCorralonExit(unitId, null, new Date(startedAt.getTime() - 10 * 60_000));
      await addCorralonEntry(unitId, null, new Date(startedAt.getTime() + 3 * 60_000));
      // El regreso que se juzga, ya dentro de la compuerta.
      await addCorralonEntry(unitId, tripId, new Date(Date.now() - 20 * 60_000));

      const logs: Array<Record<string, unknown>> = [];
      await runPendingCloseCheck({ pool, log: (event) => logs.push(event) });

      expect(logs).toContainEqual({
        event: 'telemetry_pending_close_skipped',
        tripId,
        unitId,
        reason: 'no_exit',
      });
      expect(await tripRow(tripId)).toMatchObject({ status: 'en_curso', closed_at: null });
      expect(await verdictOf(tripId)).toBeNull();
      const suggested = await pool.query(
        `SELECT 1 FROM alerts
          WHERE type = 'cierre_sugerido' AND status = 'activa' AND trip_id = $1`,
        [tripId],
      );
      expect(suggested.rows).toHaveLength(0);

      await closeForCleanup(tripId);
    });

    it('no sugiere el cierre con una estancia completada dentro de la histéresis (REQ-01, REQ-03)', async () => {
      const { unitId, imei } = await createUnitWithDevice('CIE-32');
      const startedAt = new Date(Date.now() - 10 * 60_000);
      const tripId = await createTrip({
        unitId,
        plannedDepartureAt: startedAt,
        // El regreso planeado queda lejos: el punto aún no alcanza la compuerta.
        plannedReturnAt: new Date(Date.now() + HOUR),
        startedAt,
      });
      // El viaje anterior dejó la unidad fuera. Vuelve dos minutos antes del
      // arranque; la fila `entrada` se completa cinco minutos después de la
      // vuelta —tres minutos después del arranque— y bloquea esa salida vieja.
      await addCorralonExit(unitId, null, new Date(startedAt.getTime() - 10 * 60_000));
      await push(forwarded(new Date(startedAt.getTime() - 2 * 60_000).toISOString(), imei));
      await push(forwarded(new Date(startedAt.getTime() + 3 * 60_000).toISOString(), imei));
      await push(forwarded(new Date(startedAt.getTime() + 5 * 60_000).toISOString(), imei));

      expect((await tripRow(tripId)).status).toBe('en_curso');
      const suggested = await pool.query(
        `SELECT 1 FROM alerts
          WHERE type = 'cierre_sugerido' AND status = 'activa' AND trip_id = $1`,
        [tripId],
      );
      expect(suggested.rows).toHaveLength(0);
      const entry = await pool.query<{ origin_time: Date }>(
        `SELECT origin_time
           FROM geofence_events
          WHERE unit_id = $1 AND geofence_kind = 'corralon' AND event = 'entrada'
          ORDER BY origin_time ASC`,
        [unitId],
      );
      // La fila quedó fechada al completar la permanencia, no al regreso.
      expect(entry.rows).toHaveLength(1);
      expect(entry.rows[0]!.origin_time.toISOString()).toBe(
        new Date(startedAt.getTime() + 3 * 60_000).toISOString(),
      );

      await closeForCleanup(tripId);
    });

    it('excluye el veredicto al concluir una cancelación que deja el viaje sin paradas (E05-REQ-57)', async () => {
      const { unitId } = await createUnitWithDevice('CIE-22');
      const tripId = await createTrip({
        unitId,
        status: 'asignado',
        plannedDepartureAt: new Date(Date.now() + HOUR),
      });
      const stop = await addDeliveryStop(tripId, 1, { withOrder: true });
      await pool.query(`UPDATE orders SET status = 'cancelacion_solicitada' WHERE id = $1`, [
        stop.orderId,
      ]);

      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/trips/${tripId}/conclude-cancellation`,
        cookies: cookieFor(supervisorCookie),
        payload: { orderId: stop.orderId },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json().trip.status).toBe('cancelado');

      const verdict = await verdictOf(tripId);
      expect(verdict).toMatchObject({
        verdict: 'excluido',
        excluded_by: null,
        exclusion_reason: 'cancelado',
      });
      expect(verdict!.frozen_at).not.toBeNull();
    });

    it('conserva el autor humano de la última edición al cerrarse solo (E05-REQ-52)', async () => {
      const { unitId, imei } = await createUnitWithDevice('CIE-23');
      const startedAt = new Date(Date.now() - 4 * HOUR);
      const tripId = await createTrip({
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(Date.now() - HOUR),
        startedAt,
      });
      await pool.query(`UPDATE trips SET updated_by = $2 WHERE id = $1`, [tripId, userId]);
      await addCorralonExit(unitId, tripId, new Date(startedAt.getTime() + 60_000));

      await push(forwarded(new Date(Date.now() - 8 * 60_000).toISOString(), imei));
      await push(forwarded(new Date(Date.now() - 1 * 60_000).toISOString(), imei));

      const trip = await tripRow(tripId);
      expect(trip).toMatchObject({ status: 'cerrado', close_source: 'automatico', closed_by: null });
      const updated = await pool.query<{ updated_by: string | null }>(
        `SELECT updated_by FROM trips WHERE id = $1`,
        [tripId],
      );
      // El cierre del sistema no borra al supervisor que editó antes.
      expect(updated.rows[0]!.updated_by).toBe(userId);
    });

    it('niega la exclusión al dueño y deja el veredicto intacto (INV-15)', async () => {
      const { unitId } = await createUnitWithDevice('CIE-24');
      const startedAt = new Date(Date.now() - 2 * HOUR);
      const tripId = await createTrip({
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(startedAt.getTime() + HOUR),
        startedAt,
      });
      expect((await close(tripId, {})).statusCode).toBe(200);
      const before = await verdictOf(tripId);

      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/trips/${tripId}/exclude`,
        cookies: cookieFor(ownerCookie),
        payload: { reason: 'No debería poder' },
      });

      expect(response.statusCode).toBe(403);
      expect(await verdictOf(tripId)).toEqual(before);
    });

    it('lee el cierre y el veredicto en la jornada y en el viaje en vivo (E05-REQ-56, E05-REQ-60)', async () => {
      const { unitId } = await createUnitWithDevice('CIE-17');
      const startedAt = new Date(Date.now() - 2 * HOUR);
      const tripId = await createTrip({
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(startedAt.getTime() + HOUR),
        startedAt,
      });
      expect((await close(tripId, {})).statusCode).toBe(200);

      // Un segundo viaje sin fila en `trip_verdicts`: la jornada lo muestra sin
      // juzgar, que es distinto de un incompleto (E05-REQ-60).
      const unjudgedUnit = await createUnitWithDevice('CIE-18');
      const unjudged = await createTrip({
        unitId: unjudgedUnit.unitId,
        plannedDepartureAt: new Date(Date.now() + HOUR),
        withRoute: false,
        status: 'asignado',
      });

      const date = getTodayInTimezone(TZ);
      const journey = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/units/${unitId}/journey?date=${date}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(journey.statusCode).toBe(200);
      const trip = journey
        .json()
        .trips.find((candidate: { tripId: string }) => candidate.tripId === tripId);
      expect(trip).toMatchObject({
        status: 'cerrado',
        closeSource: 'manual',
        verdict: 'incompleto',
      });

      const unjudgedJourney = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/units/${unjudgedUnit.unitId}/journey?date=${date}`,
        cookies: cookieFor(ownerCookie),
      });
      const unjudgedTrip = unjudgedJourney
        .json()
        .trips.find((candidate: { tripId: string }) => candidate.tripId === unjudged);
      expect(unjudgedTrip).toMatchObject({ verdict: null, closeSource: null });

      const live = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${tripId}/live`,
        cookies: cookieFor(ownerCookie),
      });
      expect(live.statusCode).toBe(200);
      expect(live.json()).toMatchObject({ status: 'cerrado', verdict: 'incompleto' });
      expect(typeof live.json().coverageRatio).toBe('number');
    });
  });
});
