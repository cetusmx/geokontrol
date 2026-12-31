import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { verifyMigrationsApplied } from '../src/db.js';
import { hashPassword, verifyDummyPassword, verifyPassword } from '../src/auth/password.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');

/**
 * Extrae la sección de un servicio del compose. El nombre admite guiones
 * (`traccar-db`), que es justo lo que el patrón anterior no contemplaba.
 */
function composeSection(content: string, service: string): string {
  const escaped = service.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(
    `^  ${escaped}:\\r?\\n([\\s\\S]*?)(?=^  [a-z][a-z0-9-]*:|(?![\\s\\S]))`,
    'm',
  ).exec(content);
  if (match === null) throw new Error(`Service '${service}' not found in docker-compose.yml`);
  return match[1]!;
}

describe('Infrastructure, INV-15 DDL, and OSRM isolation', () => {
  it('verifies docker-compose.yml exposes no ports on osrm', async () => {
    const composePath = path.join(REPO_ROOT, 'infra', 'docker-compose.yml');
    const content = await fs.readFile(composePath, 'utf8');

    const osrmSection = composeSection(content, 'osrm');
    expect(osrmSection).toContain('osrm-routed');
    expect(osrmSection).not.toMatch(/^\s+ports:/m);
    expect(osrmSection).toMatch(/expose:/);
    expect(content).toMatch(/^  postgres:/m);
    expect(content).toMatch(/^  api:/m);
    expect(content).toMatch(/^  worker:/m);
    expect(content).toMatch(/^  proxy:/m);
  });

  it('verifies Traccar has its own database and publishes only the protocol port (AD-40)', async () => {
    const composePath = path.join(REPO_ROOT, 'infra', 'docker-compose.yml');
    const content = await fs.readFile(composePath, 'utf8');

    const traccar = composeSection(content, 'traccar');
    const traccarDb = composeSection(content, 'traccar-db');
    const worker = composeSection(content, 'worker');

    expect(traccar).toContain('traccar/traccar:${TRACCAR_VERSION');
    expect(traccar).toContain('jdbc:postgresql://traccar-db:5432/');
    // Solo el puerto del protocolo Teltonika queda accesible desde el host.
    expect(traccar).toContain('- "${TRACCAR_TELTONIKA_PORT:-5027}:5027"');
    // El panel se administra por túnel: publicado en loopback, nunca abierto.
    expect(traccar).toContain('- "127.0.0.1:${TRACCAR_PANEL_PORT:-8082}:8082"');
    const portsBlock = /^ {4}ports:\r?\n((?: {6}.*\r?\n)+)/m.exec(traccar)?.[1] ?? '';
    const portEntries = portsBlock
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.startsWith('- '));
    expect(portEntries).toHaveLength(2);
    expect(portEntries[0]).toBe('- "${TRACCAR_TELTONIKA_PORT:-5027}:5027"');
    expect(portEntries[1]).toBe('- "127.0.0.1:${TRACCAR_PANEL_PORT:-8082}:8082"');
    expect(traccar).not.toMatch(/^\s+expose:/m);

    expect(traccarDb).not.toMatch(/^\s+ports:/m);
    expect(traccarDb).toContain('traccar_db_data:/var/lib/postgresql');
    expect(traccarDb).toContain('networks:');

    expect(worker).toContain('TRACCAR_BASE_URL:');
    expect(worker).toContain('TRACCAR_API_TOKEN:');
    // La costura E05 -> E02 del barrido: URL y token del contrato interno, sin
    // cerrar la ruta cuando faltan (INV-3, AD-30).
    expect(worker).toContain('API_BASE_URL: ${API_BASE_URL:-http://api:3000}');
    expect(worker).toContain('INTERNAL_API_TOKEN: ${INTERNAL_API_TOKEN:-}');
    expect(content).toContain('traccar_db_data:');
  });

  it('keeps a 14-day position history for Traccar and leaves the sweep opt-in (AD-40)', async () => {
    const composePath = path.join(REPO_ROOT, 'infra', 'docker-compose.yml');
    const content = await fs.readFile(composePath, 'utf8');
    const env = await fs.readFile(path.join(REPO_ROOT, '.env.example'), 'utf8');

    // La versión fijada de Traccar ya no tiene clave de retención: la limpieza
    // del histórico corre por fuera y respeta la última posición de cada equipo.
    const cleanup = composeSection(content, 'traccar-cleanup');
    expect(cleanup).toContain('TRACCAR_HISTORY_DAYS: ${TRACCAR_HISTORY_DAYS:-14}');
    expect(cleanup).toContain('DELETE FROM tc_positions');
    expect(cleanup).toContain('fixtime < now() - make_interval(days => $${TRACCAR_HISTORY_DAYS})');
    expect(cleanup).toContain('id NOT IN (SELECT positionid FROM tc_devices');
    expect(cleanup).toContain('PGHOST: traccar-db');
    expect(cleanup).not.toMatch(/^\s+ports:/m);

    expect(env).toContain('TRACCAR_HISTORY_DAYS=14');
    // El barrido es opt-in: sin URL configurada el worker no barre.
    expect(env).toMatch(/^TRACCAR_BASE_URL=\r?$/m);
  });

  it('verifies the proxy closes the internal seam before publishing /api/* (AD-40)', async () => {
    const caddyPath = path.join(REPO_ROOT, 'infra', 'Caddyfile');
    const caddy = await fs.readFile(caddyPath, 'utf8');

    const internalAt = caddy.indexOf('handle /api/v1/internal/*');
    const apiAt = caddy.indexOf('handle /api/*');
    expect(internalAt).toBeGreaterThan(-1);
    expect(apiAt).toBeGreaterThan(-1);
    expect(internalAt).toBeLessThan(apiAt);
    expect(caddy.slice(internalAt, apiAt)).toContain('respond 404');
  });

  it('serves the live stream without gzip and flushed, before /api/* (AD-33, AD-40)', async () => {
    const caddyPath = path.join(REPO_ROOT, 'infra', 'Caddyfile');
    const caddy = await fs.readFile(caddyPath, 'utf8');

    const streamAt = caddy.indexOf('handle /api/v1/telemetry/stream*');
    const internalAt = caddy.indexOf('handle /api/v1/internal/*');
    const apiAt = caddy.indexOf('handle /api/*');
    expect(streamAt).toBeGreaterThan(-1);
    expect(streamAt).toBeLessThan(internalAt);
    expect(internalAt).toBeLessThan(apiAt);

    // El `encode gzip` global retendría los eventos: la ruta del flujo queda
    // fuera de la compresión y entrega cada escritura con `flush_interval -1`.
    const streamBlock = caddy.slice(streamAt, internalAt);
    expect(streamBlock).toContain('reverse_proxy api:3000');
    expect(streamBlock).toContain('flush_interval -1');
    expect(streamBlock).not.toContain('encode gzip');

    const apiBlock = caddy.slice(apiAt);
    expect(apiBlock).toContain('encode gzip');
    // La compresión ya no se declara para todo el sitio: el `encode` global
    // retendría los eventos del flujo.
    expect(caddy.slice(0, streamAt)).not.toMatch(/^\s*encode gzip\r?$/m);
  });

  it('passes the stream limit and poll cadence from the environment to the api (AD-33)', async () => {
    const composePath = path.join(REPO_ROOT, 'infra', 'docker-compose.yml');
    const content = await fs.readFile(composePath, 'utf8');
    const env = await fs.readFile(path.join(REPO_ROOT, '.env.example'), 'utf8');
    const api = composeSection(content, 'api');

    expect(api).toContain('TELEMETRY_STREAM_MAX_CLIENTS: ${TELEMETRY_STREAM_MAX_CLIENTS:-20}');
    expect(api).toContain('TELEMETRY_STREAM_POLL_MS: ${TELEMETRY_STREAM_POLL_MS:-2000}');
    expect(env).toMatch(/^TELEMETRY_STREAM_MAX_CLIENTS=20\r?$/m);
    expect(env).toMatch(/^TELEMETRY_STREAM_POLL_MS=2000\r?$/m);
  });

  it('verifies the image knows the telemetry package and builds it before api and worker', async () => {
    const dockerfile = await fs.readFile(path.join(REPO_ROOT, 'infra', 'Dockerfile'), 'utf8');

    expect(dockerfile).toContain('COPY packages/telemetry/package.json packages/telemetry/tsconfig.json');
    expect(dockerfile).toContain('COPY packages/telemetry/src ./packages/telemetry/src');
    expect(dockerfile).toContain('pnpm --filter @geokontrol/telemetry build');
    expect(dockerfile.indexOf('@geokontrol/core build')).toBeLessThan(
      dockerfile.indexOf('@geokontrol/telemetry build'),
    );
    expect(dockerfile.indexOf('@geokontrol/telemetry build')).toBeLessThan(
      dockerfile.indexOf('@geokontrol/api build'),
    );
    expect(dockerfile).toContain('COPY --from=build /app/packages/telemetry/dist');
    expect(dockerfile).toContain('COPY --from=build /app/packages/telemetry/node_modules');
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

  it('verifies E05-S1 migrations 202612110001..0002 are reversible and contain zero empresa_id (INV-15)', async () => {
    const migrationsDir = path.join(REPO_ROOT, 'infra', 'migrations');
    const devices = await fs.readFile(
      path.join(migrationsDir, '202612110001_telemetry_devices.sql'),
      'utf8',
    );
    const points = await fs.readFile(
      path.join(migrationsDir, '202612110002_telemetry_points.sql'),
      'utf8',
    );

    for (const sql of [devices, points]) {
      expect(sql).toContain('-- migrate:up');
      expect(sql).toContain('-- migrate:down');
      // Ninguna tabla de telemetría lleva columna de empresa (INV-15, AD-1).
      expect(sql.toLowerCase()).not.toContain('empresa_id');
    }

    expect(devices).toContain('CREATE TABLE devices');
    expect(devices).toContain('unit_id UUID REFERENCES units(id)');
    expect(devices).toContain('CREATE UNIQUE INDEX devices_imei_uidx ON devices (imei)');
    expect(devices).toContain('DROP TABLE IF EXISTS devices');

    expect(points).toContain('CREATE TABLE telemetry_points');
    expect(points).toContain('PARTITION BY RANGE (origin_time)');
    expect(points).toContain('PRIMARY KEY (id, origin_time)');
    expect(points).toContain(
      'CONSTRAINT telemetry_points_content_key UNIQUE (origin_time, content_hash)',
    );
    expect(points).toContain("CHECK (source IN ('localizador', 'telefono'))");
    expect(points).toContain('CREATE TABLE telemetry_quarantine');
    expect(points).toContain(
      "CHECK (reason IN ('imei_sin_unidad', 'payload_invalido', 'fuera_de_ventana'))",
    );
    expect(points).toContain('CREATE TABLE ingest_cursors');
    expect(points).toContain('CREATE TABLE ingest_runs');
    expect(points).toContain('CREATE FUNCTION telemetry_reject_mutation()');
    expect(points).toContain('BEFORE UPDATE OR DELETE ON telemetry_points');
    expect(points).toContain('BEFORE TRUNCATE ON telemetry_points');
    // El guardia de truncado se instala en cada partición: un truncado directo a
    // la hija no pasa por el disparador del padre.
    expect(points).toContain('BEFORE TRUNCATE ON telemetry_points_2026_12');
    expect(points).toContain('BEFORE TRUNCATE ON telemetry_points_2027_03');
    expect(points).toContain('CREATE TABLE telemetry_points_2027_03 PARTITION OF telemetry_points');
    expect(points).toContain('DROP TABLE IF EXISTS telemetry_points');
    expect(points).toContain('DROP FUNCTION IF EXISTS telemetry_reject_mutation() CASCADE');
  });

  it('verifies E05-S2 migrations 202612110003..0004 are reversible and contain zero empresa_id (INV-15)', async () => {
    const migrationsDir = path.join(REPO_ROOT, 'infra', 'migrations');
    const live = await fs.readFile(
      path.join(migrationsDir, '202612110003_telemetry_live.sql'),
      'utf8',
    );
    const geofences = await fs.readFile(
      path.join(migrationsDir, '202612110004_telemetry_geofences_alerts.sql'),
      'utf8',
    );

    for (const sql of [live, geofences]) {
      expect(sql).toContain('-- migrate:up');
      expect(sql).toContain('-- migrate:down');
      // Ninguna tabla de telemetría lleva columna de empresa (INV-15, AD-1).
      expect(sql.toLowerCase()).not.toContain('empresa_id');
    }

    // La proyección que solo avanza y su contador único (AD-4, AD-32).
    expect(live).toContain('CREATE TABLE unit_live_position');
    expect(live).toContain('CREATE TABLE unit_reporting');
    expect(live).toContain('CREATE TABLE unit_geofence_state');
    expect(live).toContain('CREATE TABLE trip_live');
    expect(live).toContain('CREATE TABLE telemetry_stream_seq');
    expect(live).toContain('CHECK (id = 1)');
    expect(live).toContain('INSERT INTO telemetry_stream_seq (id, last_seq) VALUES (1, 0)');
    expect(live).toContain('CHECK (source IN (\'localizador\', \'telefono\'))');
    expect(live).toContain('DROP TABLE IF EXISTS unit_live_position');
    expect(live).toContain('DROP TABLE IF EXISTS telemetry_stream_seq');

    // Geocercas y alertas: el corralón es la única fila y su índice parcial
    // deja una alerta activa por condición (AD-35, AD-36).
    expect(geofences).toContain('CREATE TABLE geofences');
    expect(geofences).toContain("CHECK (kind IN ('corralon', 'sitio'))");
    expect(geofences).toContain('CREATE UNIQUE INDEX geofences_kind_name_uidx');
    expect(geofences).toContain('CREATE TABLE geofence_events');
    expect(geofences).toContain('CONSTRAINT geofence_events_idempotent UNIQUE');
    expect(geofences).toContain('BEFORE UPDATE OR DELETE ON geofence_events');
    expect(geofences).toContain('CREATE TABLE alerts');
    expect(geofences).toContain(
      'CREATE UNIQUE INDEX alerts_active_dedupe_uidx ON alerts (dedupe_key) WHERE status = \'activa\'',
    );
    expect(geofences).toContain('FROM company_settings cs');
    expect(geofences).toContain('DROP TABLE IF EXISTS alerts');
    expect(geofences).toContain('DROP TABLE IF EXISTS geofence_events');
    expect(geofences).toContain('DROP TABLE IF EXISTS geofences');
    // La migración de la 5.2 ya se aplicó: el índice del corralón va en la
    // suya, no aquí, para que llegue a las instalaciones existentes.
    expect(geofences).not.toContain('geofences_active_corralon_uidx');
  });

  it('guarantees a single active corralón in its own reversible migration (AD-35)', async () => {
    const migrationsDir = path.join(REPO_ROOT, 'infra', 'migrations');
    const sql = await fs.readFile(
      path.join(migrationsDir, '202612110005_geofences_active_corralon.sql'),
      'utf8',
    );

    expect(sql).toContain('-- migrate:up');
    expect(sql).toContain('-- migrate:down');
    expect(sql.toLowerCase()).not.toContain('empresa_id');
    expect(sql).toContain('CREATE UNIQUE INDEX geofences_active_corralon_uidx');
    expect(sql).toContain("WHERE kind = 'corralon' AND is_active");
    expect(sql).toContain('DROP INDEX IF EXISTS geofences_active_corralon_uidx');
  });

  it('keeps the four telemetry parameters in company_settings with bounds and a down (AD-39)', async () => {
    const migrationsDir = path.join(REPO_ROOT, 'infra', 'migrations');
    const sql = await fs.readFile(
      path.join(migrationsDir, '202612110006_telemetry_settings.sql'),
      'utf8',
    );

    expect(sql).toContain('-- migrate:up');
    expect(sql).toContain('-- migrate:down');
    expect(sql.toLowerCase()).not.toContain('empresa_id');
    expect(sql).toContain('ADD COLUMN telemetry_corridor_width_m INTEGER NOT NULL DEFAULT 500');
    expect(sql).toContain('CHECK (telemetry_corridor_width_m BETWEEN 100 AND 5000)');
    expect(sql).toContain('ADD COLUMN telemetry_stop_radius_m INTEGER NOT NULL DEFAULT 150');
    expect(sql).toContain('CHECK (telemetry_stop_radius_m BETWEEN 20 AND 1000)');
    expect(sql).toContain("ADD COLUMN corralon_expected_arrival TIME NOT NULL DEFAULT '20:00'");
    expect(sql).toContain('ADD COLUMN corralon_tolerance_minutes INTEGER NOT NULL DEFAULT 90');
    expect(sql).toContain('CHECK (corralon_tolerance_minutes BETWEEN 0 AND 720)');
    expect(sql).toContain('DROP COLUMN IF EXISTS corralon_tolerance_minutes');
    expect(sql).toContain('DROP COLUMN IF EXISTS telemetry_corridor_width_m');
  });

  it('relaja las referencias a paradas en 007 y endurece el despliegue en 008 (E05-REQ-30)', async () => {
    const migrationsDir = path.join(REPO_ROOT, 'infra', 'migrations');
    const softSql = await fs.readFile(
      path.join(migrationsDir, '202612110007_trip_live_next_stop_fk.sql'),
      'utf8',
    );
    const safeSql = await fs.readFile(
      path.join(migrationsDir, '202612110008_soft_refs_deploy_safety.sql'),
      'utf8',
    );

    for (const sql of [softSql, safeSql]) {
      expect(sql).toContain('-- migrate:up');
      expect(sql).toContain('-- migrate:down');
      expect(sql.toLowerCase()).not.toContain('empresa_id');
    }

    // La 007 relaja las dos llaves a `ON DELETE SET NULL`: la cancelación de E02
    // borra la parada y ni la proyección ni la demora pueden bloquearla.
    expect(softSql).toContain(
      'FOREIGN KEY (next_stop_id) REFERENCES trip_stops (id) ON DELETE SET NULL',
    );
    expect(softSql).toContain(
      'FOREIGN KEY (trip_stop_id) REFERENCES trip_stops (id) ON DELETE SET NULL',
    );
    const softDown = softSql.slice(softSql.indexOf('-- migrate:down'));
    expect(softDown).toContain('FOREIGN KEY (next_stop_id) REFERENCES trip_stops (id)');
    expect(softDown).toContain('FOREIGN KEY (trip_stop_id) REFERENCES trip_stops (id)');
    expect(softDown).not.toContain('ON DELETE SET NULL');

    // La 008 no cambia la semántica: resuelve el nombre por catálogo, acota la
    // espera del candado y valida aparte para no bloquear la ingesta.
    expect(safeSql).toContain('FROM pg_constraint');
    expect(safeSql).toContain('DROP CONSTRAINT %I');
    expect(safeSql).not.toContain('DROP CONSTRAINT IF EXISTS trip_live_next_stop_id_fkey');
    expect(safeSql).toContain("SET lock_timeout = '5s'");
    expect(safeSql).toContain('ON DELETE SET NULL NOT VALID');
    expect(safeSql).toContain('VALIDATE CONSTRAINT trip_live_next_stop_id_fkey');
    expect(safeSql).toContain('VALIDATE CONSTRAINT alerts_trip_stop_id_fkey');
    // Su `down` vuelve a la forma simple de 007 y tolera una base sin tablas.
    const safeDown = safeSql.slice(safeSql.indexOf('-- migrate:down'));
    expect(safeDown).toContain('to_regclass');
    expect(safeDown).toContain('ON DELETE SET NULL NOT VALID');
    expect(safeDown).toContain('VALIDATE CONSTRAINT trip_live_next_stop_id_fkey');
    expect(safeDown).toContain('VALIDATE CONSTRAINT alerts_trip_stop_id_fkey');
  });

  it('indexa las alertas por unidad y hora de origen para la jornada (E05-REQ-41)', async () => {
    const migrationsDir = path.join(REPO_ROOT, 'infra', 'migrations');
    const sql = await fs.readFile(
      path.join(migrationsDir, '202612110009_alerts_unit_time.sql'),
      'utf8',
    );

    expect(sql).toContain('-- migrate:up');
    expect(sql).toContain('-- migrate:down');
    expect(sql.toLowerCase()).not.toContain('empresa_id');
    // El índice compone con el de los puntos: mismo patrón, misma ventana.
    expect(sql).toContain('CREATE INDEX alerts_unit_time_idx ON alerts (unit_id, origin_time DESC)');
    expect(sql).toContain('DROP INDEX IF EXISTS alerts_unit_time_idx');
    // La migración no reescribe la tabla ni la semántica de las alertas.
    expect(sql).not.toContain('ALTER TABLE');
  });

  it('crea el veredicto del viaje con su exclusión coherente y el cierre (AD-37, AD-38)', async () => {
    const migrationsDir = path.join(REPO_ROOT, 'infra', 'migrations');
    const sql = await fs.readFile(
      path.join(migrationsDir, '202612110010_trip_verdicts.sql'),
      'utf8',
    );

    expect(sql).toContain('-- migrate:up');
    expect(sql).toContain('-- migrate:down');
    expect(sql.toLowerCase()).not.toContain('empresa_id');
    // La tabla del juicio, con sus llaves y el CHECK de exclusión coherente.
    expect(sql).toContain('CREATE TABLE trip_verdicts');
    expect(sql).toContain('CONSTRAINT trip_verdicts_exclusion_coherent CHECK');
    expect(sql).toContain("verdict <> 'excluido' AND exclusion_reason IS NULL AND excluded_by IS NULL");
    // El cierre del viaje: autor, disparador y la coherencia con `closed_at`.
    expect(sql).toContain('ADD COLUMN closed_by UUID REFERENCES users(id)');
    expect(sql).toContain("ADD COLUMN close_source TEXT");
    expect(sql).toContain('ADD CONSTRAINT trips_close_coherent CHECK');
    expect(sql).toContain('RAISE EXCEPTION');
    // Los dos parámetros del veredicto, con su rango.
    expect(sql).toContain('verdict_min_coverage NUMERIC(5, 4) NOT NULL DEFAULT 0.8000');
    expect(sql).toContain('verdict_reconciliation_hours INTEGER NOT NULL DEFAULT 72');
    expect(sql).toContain('CREATE INDEX trips_unit_started_idx ON trips (unit_id, started_at)');
    // El `down` revierte todo lo que el `up` creó.
    expect(sql).toContain('DROP TABLE IF EXISTS trip_verdicts');
    expect(sql).toContain('DROP CONSTRAINT IF EXISTS trips_close_coherent');
    expect(sql).toContain('DROP COLUMN IF EXISTS verdict_min_coverage');
  });

  it('añade el autor y la hora de los parámetros y del corralón sin backfill (AD-39)', async () => {
    const migrationsDir = path.join(REPO_ROOT, 'infra', 'migrations');
    const sql = await fs.readFile(
      path.join(migrationsDir, '202612140001_telemetry_settings_audit.sql'),
      'utf8',
    );

    expect(sql).toContain('-- migrate:up');
    expect(sql).toContain('-- migrate:down');
    expect(sql.toLowerCase()).not.toContain('empresa_id');
    // El par propio de los parámetros: guardar el centro ya no mueve su autor.
    expect(sql).toContain('ADD COLUMN telemetry_settings_updated_by UUID REFERENCES users(id)');
    expect(sql).toContain('ADD COLUMN telemetry_settings_updated_at TIMESTAMPTZ');
    // El corralón pinta el último cambio y, sin él, el alta.
    expect(sql).toContain('ADD COLUMN updated_by UUID REFERENCES users(id)');
    // Aditiva y sin backfill: ninguna columna es obligatoria y nada se rellena.
    expect(sql).not.toContain('NOT NULL');
    expect(sql).not.toMatch(/UPDATE\s+company_settings/i);
    expect(sql).not.toMatch(/UPDATE\s+geofences/i);
    // El `down` revierte las tres columnas.
    expect(sql).toContain('DROP COLUMN IF EXISTS updated_by');
    expect(sql).toContain('DROP COLUMN IF EXISTS telemetry_settings_updated_at');
    expect(sql).toContain('DROP COLUMN IF EXISTS telemetry_settings_updated_by');
  });

  it('declara la migración reversible de resúmenes con cinco triggers de solo encolado (E08)', async () => {
    const migrationsDir = path.join(REPO_ROOT, 'infra', 'migrations');
    const sql = await fs.readFile(
      path.join(migrationsDir, '202612170001_analysis_trip_summaries.sql'),
      'utf8',
    );

    expect(sql).toContain('-- migrate:up');
    expect(sql).toContain('-- migrate:down');
    expect(sql.toLowerCase()).not.toContain('empresa_id');
    expect(sql).toContain('CREATE TABLE analysis_trip_summaries');
    expect(sql).toContain('TRIGGER trips_analysis_enqueue');
    expect(sql).toContain('TRIGGER trip_verdicts_analysis_enqueue');
    expect(sql).toContain('TRIGGER fuel_segment_trips_analysis_enqueue');
    expect(sql).toContain('TRIGGER fuel_segments_analysis_enqueue');
    expect(sql).toContain('TRIGGER fuel_recalc_requests_analysis_enqueue');
    expect(sql).toContain('content_frozen_at TIMESTAMPTZ');
    expect(sql).toContain('fuel_frozen_at TIMESTAMPTZ');
    expect(sql).toContain('request_version BIGINT NOT NULL DEFAULT 1');
    expect(sql).toContain('analysis_summary_claim_coherent');
    expect(sql).toContain('analysis_summary_listo_coherent');
    // Solo encola la fila de resumen: no escribe tablas fuente.
    expect(sql).not.toMatch(/UPDATE\s+(trips|trip_verdicts|telemetry_points|geofence_events|fuel_segments|fuel_segment_trips)\b/i);
    expect(sql).not.toMatch(/DELETE\s+FROM\s+(trips|trip_verdicts|telemetry_points|geofence_events|fuel_segments|fuel_segment_trips)\b/i);
    const down = sql.slice(sql.indexOf('-- migrate:down'));
    for (const name of [
      'trips_analysis_enqueue',
      'trip_verdicts_analysis_enqueue',
      'fuel_segment_trips_analysis_enqueue',
      'fuel_segments_analysis_enqueue',
      'fuel_recalc_requests_analysis_enqueue',
    ]) {
      expect(down).toContain(`DROP TRIGGER IF EXISTS ${name}`);
    }
    expect(down).toContain('DROP FUNCTION IF EXISTS analysis_request_summary(UUID, TEXT)');
    expect(down).toContain('DROP INDEX IF EXISTS trips_analysis_list_idx');
    expect(down).toContain('DROP TABLE IF EXISTS analysis_trip_summaries');
  });

  it('declara las migraciones reversibles de Dispositivos sin empresa_id ni escritura de telemetría (E07-S1)', async () => {
    const migrationsDir = path.join(REPO_ROOT, 'infra', 'migrations');
    const files = [
      '202612170002_dispositivos_devices.sql',
      '202612170003_dispositivos_operations.sql',
      '202612170004_dispositivos_intake_schema.sql',
    ];
    for (const file of files) {
      const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
      expect(sql).toContain('-- migrate:up');
      expect(sql).toContain('-- migrate:down');
      expect(sql.toLowerCase()).not.toContain('empresa_id');
      expect(sql).not.toMatch(/UPDATE\s+(telemetry_points|trips|trip_planned_routes|trip_verdicts|geofence_events|unit_reporting)\b/i);
      expect(sql).not.toMatch(/DELETE\s+FROM\s+(telemetry_points|trips|trip_planned_routes|trip_verdicts|geofence_events|unit_reporting)\b/i);
    }
    const devices = await fs.readFile(path.join(migrationsDir, files[0]!), 'utf8');
    expect(devices).toContain('ADD COLUMN voltage_v NUMERIC(5, 2)');
    expect(devices).toContain('ADD COLUMN iccid TEXT');
    expect(devices).toContain('devices_iccid_uidx');
    expect(devices).toContain('device_city_radius_km');
    expect(devices).toContain('device_gate_phase');
    expect(devices).not.toMatch(/ALTER TABLE devices[\s\S]*ALTER COLUMN (imei|unit_id|is_active|last_seen_at|last_point_at)/i);

    const operations = await fs.readFile(path.join(migrationsDir, files[1]!), 'utf8');
    for (const table of [
      'device_intake_batches',
      'device_intake_rows',
      'device_links',
      'device_firmware_changes',
      'device_sim_changes',
    ]) {
      expect(operations).toContain(`CREATE TABLE ${table}`);
      expect(operations).toContain(`DROP TABLE IF EXISTS ${table}`);
    }
    expect(operations).toContain('device_links_active_unit_uidx');
    expect(operations).toContain('device_links_active_device_uidx');
    expect(operations).toContain('dispositivos_links_guard');
    expect(operations).toContain('dispositivos_reject_mutation');

    const intakeFix = await fs.readFile(path.join(migrationsDir, files[2]!), 'utf8');
    expect(intakeFix).toContain('device_intake_rows_manual_exception_check');
    expect(intakeFix).toContain('device_intake_rows_variant_confirmed_check');
    expect(intakeFix).toContain("status = 'rechazada'");
  });

  it('declara la migración reversible de sincronización con Traccar del delta E07 v1.2.0 (AD-81)', async () => {
    const migrationsDir = path.join(REPO_ROOT, 'infra', 'migrations');
    const sql = await fs.readFile(
      path.join(migrationsDir, '202612240001_dispositivos_traccar_sync.sql'),
      'utf8',
    );

    expect(sql).toContain('-- migrate:up');
    expect(sql).toContain('-- migrate:down');
    expect(sql.toLowerCase()).not.toContain('empresa_id');
    expect(sql).not.toMatch(/UPDATE\s+(telemetry_points|trips|trip_planned_routes|trip_verdicts|geofence_events|unit_reporting|devices)\b/i);
    expect(sql).not.toMatch(/DELETE\s+FROM\s+(telemetry_points|trips|trip_planned_routes|trip_verdicts|geofence_events|unit_reporting|devices)\b/i);
    expect(sql).toContain('CREATE TABLE device_traccar_sync');
    expect(sql).toContain('device_id UUID PRIMARY KEY REFERENCES devices(id)');
    expect(sql).toContain("CHECK (status IN ('registrado', 'pendiente', 'error'))");
    expect(sql).toContain('attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0)');
    expect(sql).toContain('last_error TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 500)');
    expect(sql).not.toContain('traccar_device_id');
    expect(sql).toContain('INSERT INTO device_traccar_sync');
    expect(sql).toContain('ON CONFLICT (device_id) DO NOTHING');

    const down = sql.slice(sql.indexOf('-- migrate:down'));
    expect(down).toContain('DROP INDEX IF EXISTS device_traccar_sync_pending_idx');
    expect(down).toContain('DROP TABLE IF EXISTS device_traccar_sync');
  });

  it('declara reversible la migración E06-S4 y tolerante el down de decisiones', async () => {
    const migrationsDir = path.join(REPO_ROOT, 'infra', 'migrations');
    const fix = await fs.readFile(
      path.join(migrationsDir, '202612280001_analysis_decision_measurement_fix.sql'),
      'utf8',
    );
    expect(fix).toContain('-- migrate:up');
    expect(fix).toContain('-- migrate:down');
    expect(fix.toLowerCase()).not.toContain('empresa_id');
    expect(fix).toContain('analysis_manager_decisions_effect_check');
    expect(fix).toContain('analysis_manager_decisions_no_truncate');
    expect(fix).toContain('analysis_immutable_reject_mutation()');
    expect(fix).toContain("to_regclass('analysis_manager_decisions')");
    expect(fix).toContain('NOT VALID');
    expect(fix).not.toMatch(
      /UPDATE\s+(trips|trip_verdicts|analysis_trip_summaries|telemetry_points|fuel_segments|fuel_segment_trips|fuel_segment_comparisons|units)\b/i,
    );

    const base = await fs.readFile(
      path.join(migrationsDir, '202612270001_analysis_monthly_reports.sql'),
      'utf8',
    );
    expect(base).toContain('-- migrate:up');
    expect(base).toContain('-- migrate:down');
    expect(base).toContain('CREATE TABLE analysis_manager_decisions');
    expect(base).toContain('CREATE TABLE analysis_decision_audit_events');
    const down = base.slice(base.indexOf('-- migrate:down'));
    expect(down).toContain('to_regclass');
    expect(down).toContain('DROP TABLE IF EXISTS analysis_manager_decisions');
    expect(down).toContain('DROP COLUMN IF EXISTS monthly_min_comparable_km');
  });

  it('declara la migración reversible de FMC003 del delta E07 v1.3.0 (AD-82)', async () => {
    const migrationsDir = path.join(REPO_ROOT, 'infra', 'migrations');
    const sql = await fs.readFile(
      path.join(migrationsDir, '202612250001_dispositivos_fmc003.sql'),
      'utf8',
    );

    expect(sql).toContain('-- migrate:up');
    expect(sql).toContain('-- migrate:down');
    expect(sql.toLowerCase()).not.toContain('empresa_id');
    expect(sql).not.toMatch(/UPDATE\s+(telemetry_points|trips|trip_planned_routes|trip_verdicts|geofence_events|unit_reporting)\b/i);
    expect(sql).not.toMatch(/DELETE\s+FROM\s+(telemetry_points|trips|trip_planned_routes|trip_verdicts|geofence_events|unit_reporting)\b/i);
    expect(sql).toContain("ADD COLUMN model TEXT NOT NULL DEFAULT 'FMC130'");
    expect(sql).toContain("CHECK (model IN ('FMC130', 'FMC003'))");
    expect(sql).toContain('device_intake_rows_model_ck');
    expect(sql).toContain('device_installation_photos_kind_ck');
    expect(sql).toContain("kind IN ('montaje', 'fusible', 'conexion_obd')");

    const down = sql.slice(sql.indexOf('-- migrate:down'));
    expect(down).toContain('DROP CONSTRAINT IF EXISTS device_installation_photos_kind_ck');
    expect(down).toContain('DROP CONSTRAINT IF EXISTS device_intake_rows_model_ck');
    expect(down).toContain('DROP COLUMN IF EXISTS model');
    expect(down).toContain('DROP CONSTRAINT IF EXISTS devices_model_ck');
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
              { version: '202612110001' },
              { version: '202612110002' },
              { version: '202612110003' },
              { version: '202612110004' },
              { version: '202612110005' },
              { version: '202612110006' },
              { version: '202612110007' },
              { version: '202612110008' },
              { version: '202612110009' },
              { version: '202612110010' },
              { version: '202612140001' },
              { version: '202612150001' },
              { version: '202612150002' },
              { version: '202612150003' },
              { version: '202612150004' },
              { version: '202612150005' },
              { version: '202612160001' },
              { version: '202612160002' },
              { version: '202612170001' },
              { version: '202612170002' },
              { version: '202612170003' },
              { version: '202612170004' },
              { version: '202612240001' },
              { version: '202612250001' },
              { version: '202612260001' },
              { version: '202612260002' },
              { version: '202612260003' },
              { version: '202612260004' },
              { version: '202612260005' },
              { version: '202612260006' },
              { version: '202612260007' },
              { version: '202612270001' },
              { version: '202612280001' },
              { version: '202612300001' },
            ],
          }),
        } as never,
        migrationsDir,
      ),
    ).resolves.toBeUndefined();
  });
});
