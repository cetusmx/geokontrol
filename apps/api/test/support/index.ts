import fs from 'node:fs/promises';
import path from 'node:path';
import { expect } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import type { Role } from '@geokontrol/core';
import { buildApp } from '../../src/app.js';
import { createPool, verifyMigrationsApplied } from '../../src/db.js';
import { createSession, SESSION_COOKIE_NAME } from '../../src/auth/session.js';
import { hashPassword } from '../../src/auth/password.js';
import { seedInitialAdmin } from '../../src/admin/seed.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const MIGRATIONS_DIR = path.join(REPO_ROOT, 'infra', 'migrations');
export const TEST_DB_URL = process.env.TEST_DATABASE_URL;

export const MIGRATION_FILES = [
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
  { version: '202612150001', file: '202612150001_unit_fuel_reference.sql' },
  { version: '202612150002', file: '202612150002_fuel_loads.sql' },
  { version: '202612150003', file: '202612150003_fuel_load_photos.sql' },
  { version: '202612150004', file: '202612150004_fuel_segments.sql' },
  { version: '202612150005', file: '202612150005_fuel_reconciliation.sql' },
  { version: '202612160001', file: '202612160001_fuel_reconciliation_verdict_attempts.sql' },
  {
    version: '202612160002',
    file: '202612160002_fuel_reconciliation_cache_dead_letter.sql',
  },
  { version: '202612170001', file: '202612170001_analysis_trip_summaries.sql' },
  { version: '202612170002', file: '202612170002_dispositivos_devices.sql' },
  { version: '202612170003', file: '202612170003_dispositivos_operations.sql' },
  { version: '202612170004', file: '202612170004_dispositivos_intake_schema.sql' },
  { version: '202612240001', file: '202612240001_dispositivos_traccar_sync.sql' },
  { version: '202612250001', file: '202612250001_dispositivos_fmc003.sql' },
  { version: '202612260001', file: '202612260001_mobile_devices.sql' },
  { version: '202612260002', file: '202612260002_delivery_evidence.sql' },
  { version: '202612260003', file: '202612260003_close_signals.sql' },
  { version: '202612260004', file: '202612260004_crew_correction_audit.sql' },
  {
    version: '202612260005',
    file: '202612260005_mobile_single_phone_and_clock_audit.sql',
  },
  {
    version: '202612260006',
    file: '202612260006_counter_hardening.sql',
  },
  {
    version: '202612260007',
    file: '202612260007_mobile_discard_items_audit.sql',
  },
  {
    version: '202612270001',
    file: '202612270001_analysis_monthly_reports.sql',
  },
  {
    version: '202612280001',
    file: '202612280001_analysis_decision_measurement_fix.sql',
  },
] as const;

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

/**
 * Única definición del arranque de migraciones de la suite de integración:
 * verifica el ciclo reversible (abajo -> arriba -> abajo -> arriba) y deja las
 * migraciones aplicadas sobre la base de pruebas.
 */
export async function prepareDatabase(pool: Pool): Promise<void> {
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
}

export type OsrmMockHandler = (url: string) => Promise<Response>;

function defaultOsrmHandler(): Promise<Response> {
  return Promise.resolve(
    new Response(
      JSON.stringify({
        code: 'Ok',
        routes: [{ duration: 1800, distance: 15200 }],
        waypoints: [{ distance: 8 }, { distance: 35 }],
      }),
      { status: 200 },
    ),
  );
}

export interface IntegrationEnvironment {
  pool: Pool;
  app: FastifyInstance;
  osrmMockHandler: OsrmMockHandler;
  close(): Promise<void>;
}

export async function createIntegrationEnvironment(options: {
  mobileNow?: () => Date;
} = {}): Promise<IntegrationEnvironment> {
  if (!TEST_DB_URL) {
    throw new Error('TEST_DATABASE_URL is required to run integration suites');
  }
  const pool = createPool(TEST_DB_URL);
  await prepareDatabase(pool);

  const env: IntegrationEnvironment = {
    pool,
    app: undefined as unknown as FastifyInstance,
    osrmMockHandler: () => defaultOsrmHandler(),
    async close() {
      await env.app?.close();
      await pool.end();
    },
  };

  env.app = await buildApp({
    pool,
    cookieSecure: false,
    appTimezone: 'America/Mexico_City',
    // La costura E05 → E02 solo existe con este token (E02-REQ-24, INV-3).
    internalApiToken: 'itest-internal-token',
    mobile: {
      now: options.mobileNow,
    },
    osrm: {
      baseUrl: 'http://osrm:5000',
      originSnapRadiusM: 500,
      destSnapRadiusM: 2000,
      timeoutMs: 3000,
      routingVersion: 'v1',
      fetch: (input) => env.osrmMockHandler(String(input)),
    },
  });
  return env;
}

export function parseSetCookieValue(setCookieHeader: string | string[] | undefined): string {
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

export function cookieFor(token: string): Record<string, string> {
  return { [SESSION_COOKIE_NAME]: token };
}

export const BASE_ADMIN = {
  username: 'r.salazar',
  fullName: 'Roberto Salazar',
  password: 'AdminPassword123!',
};

export async function seedBaseAdmin(pool: Pool) {
  return seedInitialAdmin({
    pool,
    username: BASE_ADMIN.username,
    fullName: BASE_ADMIN.fullName,
    password: BASE_ADMIN.password,
  });
}

export async function ensureBaseAdmin(pool: Pool): Promise<void> {
  const existingAdmin = await pool.query<{ id: string }>(
    `SELECT id FROM users WHERE lower(username) = 'r.salazar'`,
  );
  if (!existingAdmin.rows[0]) {
    await seedBaseAdmin(pool);
  }
}

export async function ensureUser(
  pool: Pool,
  username: string,
  fullName: string,
  role: Role,
  password: string,
): Promise<string> {
  const existing = await pool.query<{ id: string }>(
    `SELECT id FROM users WHERE lower(username) = lower($1)`,
    [username],
  );
  if (existing.rows[0]) return existing.rows[0].id;
  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO users (
       username, full_name, password_hash, role, status, must_change_password
     )
     VALUES ($1, $2, $3, $4, 'active', false)
     RETURNING id`,
    [username, fullName, await hashPassword(password), role],
  );
  return inserted.rows[0]!.id;
}

export async function createUser(
  pool: Pool,
  input: { username: string; fullName: string; role: Role; password: string },
): Promise<string> {
  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO users (username, full_name, password_hash, role, status, must_change_password)
     VALUES ($1, $2, $3, $4, 'active', false)
     RETURNING id`,
    [input.username, input.fullName, await hashPassword(input.password), input.role],
  );
  return inserted.rows[0]!.id;
}

export async function createSessionUser(
  pool: Pool,
  input: { username: string; fullName: string; role: Role; password: string },
): Promise<{ userId: string; cookie: string }> {
  const userId = await createUser(pool, input);
  const session = await createSession(pool, userId);
  return { userId, cookie: session!.rawToken };
}

export async function loginAs(
  app: FastifyInstance,
  username: string,
  password: string,
): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { username, password },
  });
  expect(res.statusCode).toBe(200);
  return parseSetCookieValue(res.headers['set-cookie']);
}

export * from './telemetry.js';
