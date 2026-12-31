import fs from 'node:fs/promises';
import path from 'node:path';
import { expect } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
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
  {
    version: '202612300001',
    file: '202612300001_trip_stop_order_releases.sql',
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

interface LoadedMigration {
  version: string;
  file: string;
  sql: string;
}

type MigrationPhase = 'down inicial' | 'up inicial' | 'down verificación' | 'up final';

interface MigrationStep {
  phase: MigrationPhase;
  direction: 'down' | 'up';
  migration: LoadedMigration;
  index: number;
  total: number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function executeMigrationStep(
  client: PoolClient,
  sql: string,
  step: MigrationStep,
): Promise<void> {
  try {
    await client.query(sql);
  } catch (error) {
    throw new Error(
      `Ciclo de migraciones: falló ${step.direction} de ${step.migration.file} (${step.index + 1}/${step.total}, versión ${step.migration.version}) en fase '${step.phase}': ${errorMessage(error)}`,
      { cause: error },
    );
  }
}

async function updateMigrationVersion(
  client: PoolClient,
  step: MigrationStep,
  action: 'insertar' | 'borrar',
): Promise<void> {
  const sql =
    action === 'borrar'
      ? 'DELETE FROM schema_migrations WHERE version = $1'
      : 'INSERT INTO schema_migrations (version) VALUES ($1)';
  try {
    await client.query(sql, [step.migration.version]);
  } catch (error) {
    throw new Error(
      `Ciclo de migraciones: falló ${action} la versión ${step.migration.version} de ${step.migration.file} (${step.index + 1}/${step.total}) en fase '${step.phase}': ${errorMessage(error)}`,
      { cause: error },
    );
  }
}

async function readAppliedVersions(client: PoolClient): Promise<string[]> {
  const result = await client.query<{ version: string }>(
    'SELECT version FROM schema_migrations ORDER BY version',
  );
  return result.rows.map((row) => String(row.version));
}

async function readPublicObjects(client: PoolClient): Promise<string[]> {
  const result = await client.query<{ kind: string; name: string }>(
    `SELECT kind, name
       FROM (
         SELECT CASE c.relkind
                  WHEN 'r' THEN 'tabla'
                  WHEN 'p' THEN 'tabla'
                  WHEN 'f' THEN 'tabla'
                  WHEN 'v' THEN 'vista'
                  WHEN 'm' THEN 'vista'
                  WHEN 'S' THEN 'secuencia'
                  ELSE c.relkind::text
                END AS kind,
                c.relname AS name
           FROM pg_class c
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public'
            AND c.relkind IN ('r', 'p', 'f', 'v', 'm', 'S')
            AND c.relname <> 'schema_migrations'
            AND NOT EXISTS (
              SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e'
            )
         UNION ALL
         SELECT 'función' AS kind, p.proname AS name
           FROM pg_proc p
           JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public'
            AND NOT EXISTS (
              SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e'
            )
         UNION ALL
         SELECT 'tipo' AS kind, t.typname AS name
           FROM pg_type t
           JOIN pg_namespace n ON n.oid = t.typnamespace
          WHERE n.nspname = 'public'
            AND t.typtype IN ('e', 'd', 'r')
            AND NOT EXISTS (
              SELECT 1 FROM pg_depend d WHERE d.objid = t.oid AND d.deptype = 'e'
            )
       ) AS objects
      ORDER BY kind, name`,
  );
  return result.rows.map((row) => `${row.kind}:${row.name}`);
}

async function inspectSchema(
  client: PoolClient,
  total: number,
): Promise<string> {
  const versionReport = await readAppliedVersions(client).then(
    (versions) =>
      `schema_migrations ${versions.length}/${total} [${versions.join(', ') || 'ninguna'}]`,
    (error: unknown) =>
      `schema_migrations ilegible (${errorMessage(error)})`,
  );
  const objectReport = await readPublicObjects(client).then(
    (objects) => `objetos públicos [${objects.join(', ') || 'ninguno'}]`,
    (error: unknown) => `objetos públicos ilegibles (${errorMessage(error)})`,
  );
  return `${versionReport}; ${objectReport}`;
}

/**
 * Única definición del arranque de migraciones de la suite de integración:
 * verifica el ciclo reversible (abajo -> arriba -> abajo -> arriba) y deja las
 * migraciones aplicadas sobre la base de pruebas. Cada paso nombra archivo,
 * versión y fase, y al fallar adjunta el estado del esquema para distinguir una
 * migración rota de una limpieza parcial.
 */
export async function prepareDatabase(pool: Pool): Promise<void> {
  const loaded = await Promise.all(
    MIGRATION_FILES.map(
      async (m): Promise<LoadedMigration> => ({
        version: m.version,
        file: m.file,
        sql: await fs.readFile(path.join(MIGRATIONS_DIR, m.file), 'utf8'),
      }),
    ),
  );
  const total = loaded.length;
  let phase: string = 'conectar';
  let client: PoolClient | undefined;
  let failure: Error | undefined;

  try {
    client = await pool.connect();
    phase = 'crear schema_migrations';
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (version VARCHAR(128) PRIMARY KEY)',
    );

    const runDown = async (label: MigrationPhase): Promise<void> => {
      phase = label;
      const reversed = [...loaded].reverse();
      for (const [index, migration] of reversed.entries()) {
        const step: MigrationStep = {
          phase: label,
          direction: 'down',
          migration,
          index,
          total,
        };
        await executeMigrationStep(
          client!,
          extractMigrationSection(migration.sql, 'down'),
          step,
        );
        await updateMigrationVersion(client!, step, 'borrar');
      }
      const versions = await readAppliedVersions(client!);
      const objects = await readPublicObjects(client!);
      if (versions.length > 0 || objects.length > 0) {
        throw new Error(
          `Esquema parcial tras la fase '${label}': schema_migrations tiene ${versions.length}/${total} versiones [${versions.join(', ') || 'ninguna'}]; quedan ${objects.length} objetos públicos [${objects.join(', ') || 'ninguno'}]`,
        );
      }
    };

    const runUp = async (label: MigrationPhase): Promise<void> => {
      phase = label;
      for (const [index, migration] of loaded.entries()) {
        const step: MigrationStep = {
          phase: label,
          direction: 'up',
          migration,
          index,
          total,
        };
        await executeMigrationStep(
          client!,
          extractMigrationSection(migration.sql, 'up'),
          step,
        );
        await updateMigrationVersion(client!, step, 'insertar');
      }
      const versions = await readAppliedVersions(client!);
      const applied = new Set(versions);
      const missing = loaded
        .filter((migration) => !applied.has(migration.version))
        .map((migration) => migration.version);
      if (missing.length > 0 || versions.length !== total) {
        throw new Error(
          `Esquema parcial tras la fase '${label}': schema_migrations tiene ${versions.length}/${total} versiones; faltan [${missing.join(', ') || 'ninguna'}]`,
        );
      }
    };

    // Verify dbmate-style reversible cycle: down (reverse) -> up -> down (reverse) -> up
    await runDown('down inicial');
    await runUp('up inicial');
    await runDown('down verificación');
    await runUp('up final');

    phase = 'verificación final';
    await verifyMigrationsApplied(client, MIGRATIONS_DIR);
  } catch (error) {
    failure = error instanceof Error ? error : new Error(String(error));
    const partial = client
      ? await inspectSchema(client, total)
      : 'no se pudo inspeccionar el esquema (sin conexión)';
    throw new Error(
      `Ciclo reversible de ${total} migraciones falló en fase '${phase}'; posible esquema parcial: ${partial}. Detalle: ${errorMessage(error)}`,
      { cause: error },
    );
  } finally {
    client?.release(failure);
  }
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
