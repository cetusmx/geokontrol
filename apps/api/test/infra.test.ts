import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { verifyMigrationsApplied } from '../src/db.js';
import { hashPassword, verifyDummyPassword, verifyPassword } from '../src/auth/password.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');

describe('Infrastructure, INV-15 DDL, and OSRM isolation', () => {
  it('verifies docker-compose.yml exposes no ports on osrm', async () => {
    const composePath = path.join(REPO_ROOT, 'infra', 'docker-compose.yml');
    const content = await fs.readFile(composePath, 'utf8');

    const osrmSectionMatch = content.match(/^  osrm:\r?\n([\s\S]*?)(?=^  [a-z]+:|(?![\s\S]))/m);
    expect(osrmSectionMatch).not.toBeNull();
    const osrmSection = osrmSectionMatch![1]!;
    expect(osrmSection).toContain('osrm-routed');
    expect(osrmSection).not.toMatch(/^\s+ports:/m);
    expect(osrmSection).toMatch(/expose:/);
    expect(content).toMatch(/^  postgres:/m);
    expect(content).toMatch(/^  api:/m);
    expect(content).toMatch(/^  worker:/m);
    expect(content).toMatch(/^  proxy:/m);
  });

  it('verifies migration 202612070001 is reversible and contains zero empresa_id (INV-15)', async () => {
    const migPath = path.join(
      REPO_ROOT,
      'infra',
      'migrations',
      '202612070001_auth_company_settings.sql',
    );
    const sql = await fs.readFile(migPath, 'utf8');

    expect(sql).toContain('-- migrate:up');
    expect(sql).toContain('-- migrate:down');
    expect(sql.toLowerCase()).not.toContain('empresa_id');
    expect(sql).toContain('CHECK (id = 1)');
    expect(sql).toContain('CREATE UNIQUE INDEX users_username_lower_uidx ON users (lower(username))');
    expect(sql).toContain('DROP TABLE IF EXISTS company_settings');
    expect(sql).toContain('DROP TABLE IF EXISTS sessions');
    expect(sql).toContain('DROP TABLE IF EXISTS users');
  });

  it('verifies E01-S2 migrations 202612080001..0003 are reversible and contain zero empresa_id (INV-15)', async () => {
    const migrationsDir = path.join(REPO_ROOT, 'infra', 'migrations');
    const files = [
      '202612080001_customers_delivery_points.sql',
      '202612080002_osrm_validations_incidents.sql',
      '202612080003_orders_and_audit.sql',
      '202612080004_delivery_references.sql',
      '202612080005_order_board_notices.sql',
    ];
    for (const file of files) {
      const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
      expect(sql).toContain('-- migrate:up');
      expect(sql).toContain('-- migrate:down');
      expect(sql.toLowerCase()).not.toContain('empresa_id');
    }

    const m1 = await fs.readFile(path.join(migrationsDir, files[0]!), 'utf8');
    expect(m1).toContain('CREATE EXTENSION IF NOT EXISTS pg_trgm');
    expect(m1).toContain('gin_trgm_ops');
    expect(m1).toContain('DROP TABLE IF EXISTS delivery_points');
    expect(m1).toContain('DROP TABLE IF EXISTS customers');

    const m2 = await fs.readFile(path.join(migrationsDir, files[1]!), 'utf8');
    expect(m2).toContain('osrm_validations');
    expect(m2).toContain('operational_incidents');
    expect(m2).toContain('DROP TABLE IF EXISTS operational_incidents');
    expect(m2).toContain('DROP TABLE IF EXISTS osrm_validations');

    const m3 = await fs.readFile(path.join(migrationsDir, files[2]!), 'utf8');
    expect(m3).toContain('osrm_validation_id UUID NOT NULL UNIQUE REFERENCES osrm_validations(id)');
    expect(m3).toContain('order_audit_events');
    expect(m3).toContain('DROP TABLE IF EXISTS order_audit_events');
    expect(m3).toContain('DROP TABLE IF EXISTS orders');

    const m5 = await fs.readFile(path.join(migrationsDir, files[4]!), 'utf8');
    expect(m5).toContain('CREATE TABLE order_board_notices');
    expect(m5).toContain("WHERE status = 'pending'");
    expect(m5).toContain('(created_at DESC, id DESC)');
    expect(m5).toContain('(order_id)');
    expect(m5).toContain('DROP TABLE IF EXISTS order_board_notices');
  });
  it('verifies E02-S1 migrations 202612090001..0002 are reversible and contain zero empresa_id (INV-15)', async () => {
    const migrationsDir = path.join(REPO_ROOT, 'infra', 'migrations');
    const catalogs = await fs.readFile(
      path.join(migrationsDir, '202612090001_dispatch_catalogs.sql'),
      'utf8',
    );
    const shipments = await fs.readFile(
      path.join(migrationsDir, '202612090002_dispatch_shipments.sql'),
      'utf8',
    );

    for (const sql of [catalogs, shipments]) {
      expect(sql).toContain('-- migrate:up');
      expect(sql).toContain('-- migrate:down');
      expect(sql.toLowerCase()).not.toContain('empresa_id');
    }

    expect(catalogs).toContain('CREATE TABLE units');
    expect(catalogs).toContain('CREATE TABLE operators');
    expect(catalogs).toContain('CREATE TABLE assistants');
    expect(catalogs).toContain('CREATE TABLE fuel_stations');
    expect(catalogs).toContain('CREATE TABLE warehouses');
    expect(catalogs).toContain('loading_minutes INTEGER NOT NULL DEFAULT 30');
    expect(catalogs).toContain('stop_service_minutes INTEGER NOT NULL DEFAULT 15');
    expect(catalogs).toContain('dispatch_reservation_minutes INTEGER NOT NULL DEFAULT 20');
    expect(catalogs).toContain('dispatch_settings_updated_by UUID REFERENCES users(id)');
    expect(catalogs).toContain('DROP TABLE IF EXISTS warehouses');
    expect(catalogs).toContain('DROP COLUMN IF EXISTS stop_service_minutes');

    expect(shipments).toContain('CREATE TABLE dispatch_shipments');
    expect(shipments).toContain(
      'CREATE UNIQUE INDEX dispatch_shipments_lat_lng_uidx ON dispatch_shipments (lat, lng)',
    );
    expect(shipments).toContain(
      'ALTER TABLE orders ADD COLUMN shipment_id UUID REFERENCES dispatch_shipments(id)',
    );
    expect(shipments).toContain('CREATE TABLE dispatch_reservations');
    expect(shipments).toContain('CREATE UNIQUE INDEX dispatch_reservations_active_shipment_uidx');
    expect(shipments).toContain('WHERE released_at IS NULL');
    expect(shipments).toContain('CREATE TABLE dispatch_events');
    expect(shipments).toContain("CHECK (entity_type IN ('trip', 'shipment'))");
    expect(shipments).toContain('DROP TABLE IF EXISTS dispatch_events');
    expect(shipments).toContain('DROP COLUMN IF EXISTS shipment_id');
    expect(shipments).toContain('DROP TABLE IF EXISTS dispatch_reservations');
    expect(shipments).toContain('DROP TABLE IF EXISTS dispatch_shipments');
  });

  it('verifies E02-S2 migration 202612090003 is reversible and contains zero empresa_id (INV-15)', async () => {
    const migrationsDir = path.join(REPO_ROOT, 'infra', 'migrations');
    const trips = await fs.readFile(
      path.join(migrationsDir, '202612090003_dispatch_trips.sql'),
      'utf8',
    );

    expect(trips).toContain('-- migrate:up');
    expect(trips).toContain('-- migrate:down');
    expect(trips.toLowerCase()).not.toContain('empresa_id');

    expect(trips).toContain('CREATE TABLE trips');
    expect(trips).toContain('CREATE UNIQUE INDEX trips_operational_date_trip_number_uidx');
    expect(trips).toContain('CREATE UNIQUE INDEX trips_open_unit_uidx');
    expect(trips).toContain("WHERE status IN ('asignado', 'en_curso')");
    expect(trips).toContain('CHECK (start_source IS NULL OR started_at IS NOT NULL)');

    expect(trips).toContain('CREATE TABLE trip_assistants');
    expect(trips).toContain('CHECK (position BETWEEN 1 AND 5)');
    expect(trips).toContain('CONSTRAINT trip_assistants_trip_position_key UNIQUE (trip_id, position)');

    expect(trips).toContain('CREATE TABLE trip_stops');
    expect(trips).toContain('CONSTRAINT trip_stops_trip_sequence_key UNIQUE (trip_id, sequence)');
    expect(trips).toContain('DEFERRABLE INITIALLY DEFERRED');
    expect(trips).toContain("CHECK (stop_type = 'comida' OR (lat IS NOT NULL AND lng IS NOT NULL))");
    expect(trips).toContain('CONSTRAINT trip_stops_reference_check');

    expect(trips).toContain('CREATE TABLE trip_stop_orders');
    expect(trips).toContain('CREATE TABLE trip_planned_routes');
    expect(trips).toContain('CONSTRAINT trip_planned_routes_trip_version_key UNIQUE (trip_id, version)');
    expect(trips).toContain('CREATE UNIQUE INDEX trip_planned_routes_current_uidx');

    expect(trips).toContain('DROP TABLE IF EXISTS trip_planned_routes');
    expect(trips).toContain('DROP TABLE IF EXISTS trip_stop_orders');
    expect(trips).toContain('DROP TABLE IF EXISTS trip_stops');
    expect(trips).toContain('DROP TABLE IF EXISTS trip_assistants');
    expect(trips).toContain('DROP TABLE IF EXISTS trips');
  });
});

describe('Password scrypt hashing & migration guard', () => {
  it('hashes and verifies scrypt passwords with 16-byte random salt', async () => {
    const hash1 = await hashPassword('ClaveSegura123!');
    const hash2 = await hashPassword('ClaveSegura123!');

    expect(hash1).not.toBe(hash2);
    expect(hash1.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('ClaveSegura123!', hash1)).toBe(true);
    expect(await verifyPassword('otra-clave', hash1)).toBe(false);
    expect(await verifyPassword('cualquier', 'malformed-hash')).toBe(false);
    await expect(verifyDummyPassword('test')).resolves.toBeUndefined();
  });

  it('aborts startup if schema_migrations is missing or has pending migrations', async () => {
    const migrationsDir = path.join(REPO_ROOT, 'infra', 'migrations');

    await expect(
      verifyMigrationsApplied(
        {
          query: async () => {
            const err = new Error('relation "schema_migrations" does not exist') as Error & {
              code: string;
            };
            err.code = '42P01';
            throw err;
          },
        } as never,
        migrationsDir,
      ),
    ).rejects.toThrow(/schema_migrations table does not exist/);

    await expect(
      verifyMigrationsApplied(
        {
          query: async () => ({ rows: [] }),
        } as never,
        migrationsDir,
      ),
    ).rejects.toThrow(/202612070001/);

    await expect(
      verifyMigrationsApplied(
        {
          query: async () => ({
            rows: [
              { version: '202612070001' },
              { version: '202612080001' },
              { version: '202612080002' },
              { version: '202612080003' },
              { version: '202612080004' },
              { version: '202612080005' },
              { version: '202612090001' },
              { version: '202612090002' },
              { version: '202612090003' },
            ],
          }),
        } as never,
        migrationsDir,
      ),
    ).resolves.toBeUndefined();
  });
});
