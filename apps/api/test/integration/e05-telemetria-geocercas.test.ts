import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { buildApp } from '../../src/app.js';
import { createSession, SESSION_COOKIE_NAME } from '../../src/auth/session.js';
import { hashPassword } from '../../src/auth/password.js';
import { getTodayInTimezone, dayRangeInTimezone } from '@geokontrol/core';
import { ensureTelemetryPartitions, normalizeAndStore } from '@geokontrol/telemetry';
import {
  runCorralonCheck,
  runMuteStartCheck,
  runPendingStartCheck,
} from '../../../worker/src/daily.js';
import {
  TEST_DB_URL,
  createIntegrationEnvironment,
  createSessionUser,
  createUser,
  type IntegrationEnvironment,
  activeAlerts,
  addCorralonEvent,
  addRoute,
  addStop,
  addStopEntry,
  addValidPoint,
  createOperator,
  createTrip,
  createUnitWithDevice,
  ensureCompanyCenter,
  ensureCorralon,
} from '../support/index.js';
import { openSseStream, waitForOrderedDelta, waitForSseEvent } from '../support/sse.js';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

describe.skipIf(!TEST_DB_URL)('PostgreSQL 18 integration & concurrency suite — E05 telemetría, ingesta y geocercas', () => {
  let env!: IntegrationEnvironment;
  let pool: Pool;
  let app: FastifyInstance;

  beforeAll(async () => {
    env = await createIntegrationEnvironment();
    pool = env.pool;
    app = env.app;
  }, 120_000);

  afterAll(async () => {
    await env?.close();
  }, 30_000);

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

      supervisorCookie = (
        await createSessionUser(pool, {
          username: 't.supervisor',
          fullName: 'Supervisora de Telemetría',
          role: 'supervisor',
          password: 'TelemetriaSupervisor123!',
        })
      ).cookie;

      ownerCookie = (
        await createSessionUser(pool, {
          username: 't.dueno',
          fullName: 'Dueño de Telemetría',
          role: 'dueno',
          password: 'TelemetriaSupervisor123!',
        })
      ).cookie;

      vendorCookie = (
        await createSessionUser(pool, {
          username: 't.vendedor',
          fullName: 'Vendedor de Telemetría',
          role: 'vendedor',
          password: 'TelemetriaSupervisor123!',
        })
      ).cookie;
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
        // El contador y la alerta se confirman en la misma transacción: si el
        // contador avanzara solo, un poll del flujo actualizaría su cursor al
        // `seq` nuevo y la alerta quedaría fuera del delta siguiente.
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const seqRes = await client.query<{ last_seq: string }>(
            `UPDATE telemetry_stream_seq SET last_seq = last_seq + 1 WHERE id = 1 RETURNING last_seq`,
          );
          const seq = Number(seqRes.rows[0]!.last_seq);
          const alert = await client.query<{ id: string }>(
            `INSERT INTO alerts (type, status, unit_id, origin_time, dedupe_key, detail, seq)
             VALUES ('demora', 'activa', $1, now(), $2, '{}'::jsonb, $3)
             RETURNING id`,
            [alertUnitId, dedupeKey, seq],
          );
          await client.query('COMMIT');
          return { id: alert.rows[0]!.id, seq };
        } catch (error) {
          await client.query('ROLLBACK').catch(() => undefined);
          throw error;
        } finally {
          client.release();
        }
      };

      const seeded = await seedAlert(`demora:prueba:${Date.now()}`);

      const base = await streamApp.listen({ port: 0, host: '127.0.0.1' });
      try {
        const stream = await openSseStream(`${base}/api/v1/telemetry/stream`, {
          headers: {
            cookie: `${SESSION_COOKIE_NAME}=${streamCookie}`,
            'last-event-id': '1',
          },
        });
        try {
          expect(stream.response.status).toBe(200);
          expect(stream.response.headers.get('content-type')).toContain('text/event-stream');

          const snapshot = await stream.nextEvent();
          // Siempre hay `snapshot`, primero, aunque el cliente reconecte con un cursor.
          expect(snapshot.event).toBe('snapshot');
          expect(snapshot.id).toBe(seeded.seq);
          expect(snapshot.data).toContain(seeded.id);

          const second = await seedAlert(`demora:prueba:${Date.now()}:b`);
          const { event: alertEvent } = await waitForOrderedDelta(stream, {
            fromSeq: snapshot.id!,
            event: 'alert',
            expectedSeq: second.seq,
            label: 'SSE E05 delta de alerta',
          });
          expect(alertEvent.event).toBe('alert');
          expect(alertEvent.id).toBe(second.seq);
          expect(alertEvent.data).toContain(second.id);
        } finally {
          await stream.close();
        }
      } finally {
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
      try {
        const revocationStream = await openSseStream(
          `${revocationBase}/api/v1/telemetry/stream`,
          { headers: { cookie: `${SESSION_COOKIE_NAME}=${streamCookie}` } },
        );
        try {
          expect(revocationStream.response.status).toBe(200);
          const snapshot = await revocationStream.nextEvent();
          expect(snapshot.event).toBe('snapshot');

          await pool.query(
            `UPDATE sessions SET revoked_at = now() WHERE token_hash = $1`,
            [crypto.createHash('sha256').update(streamCookie, 'utf8').digest()],
          );
          const sessionEvent = await waitForSseEvent(revocationStream, {
            event: 'session',
            label: 'SSE E05 revocación de sesión',
          });
          expect(sessionEvent.event).toBe('session');
          expect(sessionEvent.data).toContain('"reason":"revoked"');

          // El servidor cierra el socket tras el evento `session`: el lector
          // debe observar el fin sin quedarse esperando otro delta.
          const afterSession = await revocationStream
            .nextEvent(1000)
            .then(
              (event) => `evento inesperado: ${event.event}#${event.id ?? 'sin-id'}`,
              (error: unknown) => errorMessage(error),
            );
          expect(afterSession).toContain('El flujo SSE terminó antes de recibir el siguiente evento');
        } finally {
          await revocationStream.close();
        }
      } finally {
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





      /** Salida o entrada del corralón ya registrada: la evidencia del hecho. */

      /** Entrada de una parada: la evidencia de la visita. */

      /** Un punto válido guardado sin pasar por la evaluación de geocercas. */


      beforeAll(async () => {
        operatorId = await createOperator(pool, 'Operador de geocercas');
        authorId = await createUser(pool, {
          username: 't.geoautor',
          fullName: 'Autor de geocercas',
          role: 'supervisor',
          password: 'GeoCercas123!',
        });

        await ensureCompanyCenter(pool, CENTER);

        corralonId = await ensureCorralon(pool, {
          name: 'Corralón de pruebas',
          lat: CENTER.lat,
          lng: CENTER.lng,
        });
      });

      it('arranca el viaje asignado al salir del corralón y deja la evidencia sin bitácora (E05-REQ-38, INV-3)', async () => {
        const { unitId } = await createUnitWithDevice(pool, { code: 'TEL-GEO-01', imei: '356938035643840' });
        // Salida, llegada y salida planeada en el mismo día operativo.
        const base = localMorningAnchor();
        const inside = nearby(base, 0);
        const exit = nearby(base, 5 * 60);
        const tripId = await createTrip(pool, {
        operatorId,
        authorId,
        withRoute: false,
        defaultReturnAfterMs: 4 * 3600_000,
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
        expect(await activeAlerts(pool, unitId, 'arranque_sin_telemetria')).toHaveLength(0);
      });

      it('no arranca cuando la salida ocurre tres horas antes de la salida planeada (E05-REQ-38)', async () => {
        const { unitId } = await createUnitWithDevice(pool, { code: 'TEL-GEO-02', imei: '356938035643841' });
        // Mismo día operativo que la salida planeada: lo que decide es la
        // ventana de sesenta minutos, no la fecha del viaje.
        const base = localMorningAnchor();
        const inside = nearby(base, 0);
        const exit = nearby(base, 5 * 60);
        const tripId = await createTrip(pool, {
        operatorId,
        authorId,
        withRoute: false,
        defaultReturnAfterMs: 4 * 3600_000,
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
        const { unitId: realUnit } = await createUnitWithDevice(pool, { code: 'TEL-GEO-14', imei: '356938035643853' });
        const realTrip = await createTrip(pool, {
        operatorId,
        authorId,
        withRoute: false,
        defaultReturnAfterMs: 4 * 3600_000,
          unitId: realUnit,
          status: 'asignado',
          plannedDepartureAt: new Date(exit.getTime() + 2 * 60_000),
          operationalDate: exitDate,
        });
        await addCorralonEvent(pool, corralonId, realUnit, realTrip, 'salida', exit);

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
        const { unitId: decoyUnit } = await createUnitWithDevice(pool, { code: 'TEL-GEO-15', imei: '356938035643854' });
        const cancelledTrip = await createTrip(pool, {
        operatorId,
        authorId,
        withRoute: false,
        defaultReturnAfterMs: 4 * 3600_000,
          unitId: decoyUnit,
          status: 'cancelado',
          plannedDepartureAt: new Date(exit.getTime() + 2 * 60_000),
          operationalDate: exitDate,
        });
        await createTrip(pool, {
        operatorId,
        authorId,
        withRoute: false,
        defaultReturnAfterMs: 4 * 3600_000,
          unitId: decoyUnit,
          status: 'asignado',
          plannedDepartureAt: new Date(exit.getTime() + 2 * 60_000),
          operationalDate: exitDate,
        });
        await addCorralonEvent(pool, corralonId, decoyUnit, cancelledTrip, 'salida', exit);

        // Señuelo 2: la salida quedó fuera de la compuerta de 60 min.
        const { unitId: earlyUnit } = await createUnitWithDevice(pool, { code: 'TEL-GEO-18', imei: '356938035643857' });
        const earlyTrip = await createTrip(pool, {
        operatorId,
        authorId,
        withRoute: false,
        defaultReturnAfterMs: 4 * 3600_000,
          unitId: earlyUnit,
          status: 'asignado',
          plannedDepartureAt: new Date(exit.getTime() + 3 * 3600_000),
          operationalDate: exitDate,
        });
        await addCorralonEvent(pool, corralonId, earlyUnit, earlyTrip, 'salida', exit);

        // Señuelo 3: la salida es de otro día operativo que el del viaje.
        const { unitId: otherDayUnit } = await createUnitWithDevice(pool, { code: 'TEL-GEO-19', imei: '356938035643858' });
        const otherDayTrip = await createTrip(pool, {
        operatorId,
        authorId,
        withRoute: false,
        defaultReturnAfterMs: 4 * 3600_000,
          unitId: otherDayUnit,
          status: 'asignado',
          plannedDepartureAt: new Date(exit.getTime() + 2 * 60_000),
          operationalDate: getTodayInTimezone(TZ, new Date(exit.getTime() - 26 * 3600_000)),
        });
        await addCorralonEvent(pool, corralonId, otherDayUnit, otherDayTrip, 'salida', exit);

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
        const { unitId } = await createUnitWithDevice(pool, { code: 'TEL-GEO-20', imei: '356938035643859' });
        const tripId = await createTrip(pool, {
        operatorId,
        authorId,
        withRoute: false,
        defaultReturnAfterMs: 4 * 3600_000,
          unitId,
          status: 'asignado',
          plannedDepartureAt: new Date(exit.getTime() + 2 * 60_000),
          operationalDate: getTodayInTimezone(TZ, exit),
        });
        await addCorralonEvent(pool, corralonId, unitId, tripId, 'salida', exit);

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
        const { unitId: muteUnit } = await createUnitWithDevice(pool, { code: 'TEL-GEO-16', imei: '356938035643855' });
        const muteTrip = await createTrip(pool, {
        operatorId,
        authorId,
        withRoute: false,
        defaultReturnAfterMs: 4 * 3600_000,
          unitId: muteUnit,
          status: 'en_curso',
          plannedDepartureAt: startedAt,
          startedAt,
        });
        // Con un punto válido en la ventana previa no hay aviso.
        const { unitId: heardUnit } = await createUnitWithDevice(pool, { code: 'TEL-GEO-21', imei: '356938035643860' });
        await createTrip(pool, {
        operatorId,
        authorId,
        withRoute: false,
        defaultReturnAfterMs: 4 * 3600_000,
          unitId: heardUnit,
          status: 'en_curso',
          plannedDepartureAt: startedAt,
          startedAt,
        });
        await addValidPoint(pool, heardUnit, new Date(startedAt.getTime() - 2 * 60_000));
        // Un aviso ya decidido no se reabre.
        const { unitId: decidedUnit } = await createUnitWithDevice(pool, { code: 'TEL-GEO-22', imei: '356938035643861' });
        const decidedTrip = await createTrip(pool, {
        operatorId,
        authorId,
        withRoute: false,
        defaultReturnAfterMs: 4 * 3600_000,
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
        const { unitId: oldUnit } = await createUnitWithDevice(pool, { code: 'TEL-GEO-23', imei: '356938035643862' });
        const oldStartedAt = new Date(now.getTime() - 48 * 3600_000);
        await createTrip(pool, {
        operatorId,
        authorId,
        withRoute: false,
        defaultReturnAfterMs: 4 * 3600_000,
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

        const { unitId } = await createUnitWithDevice(pool, { code: 'TEL-GEO-24', imei: '356938035643863' });
        const tripId = await createTrip(pool, {
        operatorId,
        authorId,
        withRoute: false,
        defaultReturnAfterMs: 4 * 3600_000,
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
        const { unitId } = await createUnitWithDevice(pool, { code: 'TEL-GEO-03', imei: '356938035643842' });
        const lastPoint = new Date(Date.now() - 70 * 60_000);
        const startedAt = new Date(Date.now() - 20 * 60_000);
        const tripId = await createTrip(pool, {
        operatorId,
        authorId,
        withRoute: false,
        defaultReturnAfterMs: 4 * 3600_000,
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

        const warning = await activeAlerts(pool, unitId, 'arranque_sin_telemetria');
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
        const resolved = await activeAlerts(pool, unitId, 'arranque_sin_telemetria');
        expect(resolved).toHaveLength(1);
        expect(resolved[0]!.status).toBe('resuelta');
        expect(resolved[0]!.resolved_by).toBeNull();
        expect(resolved[0]!.resolution_note).toBeTruthy();
      });

      it('abre una sola alerta de corredor por salida y la resuelve al volver (E05-REQ-28, E05-REQ-29, E05-REQ-34)', async () => {
        const { unitId } = await createUnitWithDevice(pool, { code: 'TEL-GEO-04', imei: '356938035643843' });
        const startedAt = new Date(Date.now() - 60 * 60_000);
        const tripId = await createTrip(pool, { operatorId, authorId, withRoute: false, defaultReturnAfterMs: 4 * 3600_000, unitId, status: 'en_curso', plannedDepartureAt: startedAt, startedAt });
        await addRoute(pool, tripId, 1, [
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

        const alerts = await activeAlerts(pool, unitId, 'salida_de_corredor');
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

        const afterReturn = await activeAlerts(pool, unitId, 'salida_de_corredor');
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
        const { unitId } = await createUnitWithDevice(pool, { code: 'TEL-GEO-08', imei: '356938035643847' });
        const startedAt = new Date(Date.now() - 30 * 60_000);
        const tripId = await createTrip(pool, {
        operatorId,
        authorId,
        withRoute: false,
        defaultReturnAfterMs: 4 * 3600_000,
          unitId,
          status: 'en_curso',
          plannedDepartureAt: startedAt,
          startedAt,
        });
        await addRoute(pool, tripId, 1, [
          { lat: 21.1, lng: -101.68 },
          { lat: 21.14, lng: -101.68 },
        ]);
        const stopId = await addStop(pool, tripId, 1, 21.12, -101.68, null);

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
        const { unitId } = await createUnitWithDevice(pool, { code: 'TEL-GEO-05', imei: '356938035643844' });
        const startedAt = new Date(Date.now() - 90 * 60_000);
        const tripId = await createTrip(pool, { operatorId, authorId, withRoute: false, defaultReturnAfterMs: 4 * 3600_000, unitId, status: 'en_curso', plannedDepartureAt: startedAt, startedAt });
        await addRoute(pool, tripId, 1, [
          { lat: 21.1, lng: -101.68 },
          { lat: 21.14, lng: -101.68 },
        ]);
        const lateStop = await addStop(pool, tripId, 1, 21.12, -101.68, new Date(Date.now() - 45 * 60_000));
        const nextStop = await addStop(pool, tripId, 2, 21.15, -101.7, null);
        await addStop(pool, tripId, 3, null, null, null);

        // Un pedido real en la parada: es lo que permite observar que el arribo
        // no mueve su estado (E05-REQ-27). Se crea con el patrón de mostrador
        // —validar el pin y guardar el pedido— y se liga a la parada.
        env.osrmMockHandler = async () =>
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

        const delays = await activeAlerts(pool, unitId, 'demora');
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

        const afterArrival = await activeAlerts(pool, unitId, 'demora');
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
        const { unitId } = await createUnitWithDevice(pool, { code: 'TEL-GEO-13', imei: '356938035643852' });
        const startedAt = new Date(Date.now() - 40 * 60_000);
        const tripId = await createTrip(pool, {
        operatorId,
        authorId,
        withRoute: false,
        defaultReturnAfterMs: 4 * 3600_000,
          unitId,
          status: 'en_curso',
          plannedDepartureAt: startedAt,
          startedAt,
        });
        const visited = await addStop(pool, tripId, 1, 21.12, -101.68, null);
        // La parada 2 se retiró con la cancelación: solo quedan la 1 visitada y
        // la 3 pendiente, y la proyección quedó sin siguiente parada.
        const pending = await addStop(pool, tripId, 3, 21.18, -101.72, null);
        await addStopEntry(pool, unitId, tripId, visited, new Date(startedAt.getTime() + 5 * 60_000));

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
        const { unitId } = await createUnitWithDevice(pool, { code: 'TEL-GEO-17', imei: '356938035643856' });
        const startedAt = new Date(Date.now() - 40 * 60_000);
        const tripId = await createTrip(pool, {
        operatorId,
        authorId,
        withRoute: false,
        defaultReturnAfterMs: 4 * 3600_000,
          unitId,
          status: 'en_curso',
          plannedDepartureAt: startedAt,
          startedAt,
        });
        const first = await addStop(pool, tripId, 1, 21.12, -101.68, null);
        const second = await addStop(pool, tripId, 2, 21.15, -101.7, null);
        await addStopEntry(pool, unitId, tripId, first, new Date(startedAt.getTime() + 5 * 60_000));
        await addStopEntry(pool, unitId, tripId, second, new Date(startedAt.getTime() + 10 * 60_000));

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
        const { unitId } = await createUnitWithDevice(pool, { code: 'TEL-GEO-06', imei: '356938035643845' });
        const tripId = await createTrip(pool, {
        operatorId,
        authorId,
        withRoute: false,
        defaultReturnAfterMs: 4 * 3600_000,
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
          const { unitId: inside } = await createUnitWithDevice(pool, { code: 'TEL-GEO-09', imei: '356938035643848' });
          const { unitId: confirmed } = await createUnitWithDevice(pool, { code: 'TEL-GEO-10', imei: '356938035643849' });
          const { unitId: stale } = await createUnitWithDevice(pool, { code: 'TEL-GEO-11', imei: '356938035643850' });
          const { unitId: outside } = await createUnitWithDevice(pool, { code: 'TEL-GEO-12', imei: '356938035643851' });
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

        const { unitId } = await createUnitWithDevice(pool, { code: 'TEL-GEO-07', imei: '356938035643846' });
        // El viaje habría arrancado con corralón: sin geocerca, la salida y su
        // salida planeada siguen en el mismo día operativo y lo único que
        // impide el arranque es la ausencia de la geocerca.
        const base = localMorningAnchor();
        const tripId = await createTrip(pool, {
        operatorId,
        authorId,
        withRoute: false,
        defaultReturnAfterMs: 4 * 3600_000,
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
  });
});
