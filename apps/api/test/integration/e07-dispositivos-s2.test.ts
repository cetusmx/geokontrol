import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  DEVICE_PHOTO_MAX_BYTES,
  getTodayInTimezone,
  type DeviceDetail,
  type DeviceIntakeBatchResult,
  type DeviceInventoryResponse,
  type DevicePhotoMeta,
  type DeviceSettings,
  type DeviceVerification,
} from '@geokontrol/core';
import { ensureTelemetryPartitions } from '@geokontrol/telemetry';
import { SESSION_COOKIE_NAME } from '../../src/auth/session.js';
import {
  TEST_DB_URL,
  createIntegrationEnvironment,
  createSessionUser,
  type IntegrationEnvironment,
} from '../support/index.js';

const CENTER = { lat: 21.10421, lng: -101.62184 };
const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const WEBP = Buffer.from('RIFF\x18\x00\x00\x00WEBPVP8 ', 'binary');

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration suite — E07-S2 salud, verificación en sitio y evidencia',
  () => {
    let env!: IntegrationEnvironment;
    let pool: Pool;
    let app!: FastifyInstance;
    let supervisor: { userId: string; cookie: string };
    let owner: { userId: string; cookie: string };
    let vendor: { userId: string; cookie: string };
    let admin: { userId: string; cookie: string };
    let unit1: { id: string; code: string };
    let unit2: { id: string; code: string };
    let deviceId: string;
    let deviceImei: string;
    let device2Id: string;
    let imeiSeed = 362000000000000n;
    let iccidSeed = 100;

    function nextImei(): string {
      imeiSeed += 1n;
      return imeiSeed.toString();
    }

    function nextIccid(): string {
      iccidSeed += 1;
      return `89521400000001${String(iccidSeed).padStart(5, '0')}`;
    }

    function supervisorAuth() {
      return { [SESSION_COOKIE_NAME]: supervisor.cookie };
    }
    function ownerAuth() {
      return { [SESSION_COOKIE_NAME]: owner.cookie };
    }
    function vendorAuth() {
      return { [SESSION_COOKIE_NAME]: vendor.cookie };
    }
    function adminAuth() {
      return { [SESSION_COOKIE_NAME]: admin.cookie };
    }

    async function createUnit(code: string, plate: string) {
      const res = await pool.query<{ id: string; code: string }>(
        `INSERT INTO units (code, plate, is_active) VALUES ($1, $2, true) RETURNING id, code`,
        [code, plate],
      );
      return res.rows[0]!;
    }

    async function createLinkedDevice(unitId: string): Promise<{ id: string; imei: string }> {
      const imei = nextImei();
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/devices/intake-batches',
        cookies: supervisorAuth(),
        payload: {
          rows: [
            {
              imei,
              iccid: nextIccid(),
              imeiCaptureSource: 'escaneo',
              iccidCaptureSource: 'escaneo',
              manualConfirmation: false,
              model: 'FMC130',
              variantConfirmed: 'MCIB0',
              labelConfirmed: true,
              firmware: '03.27.07.Rev.00',
              simStatus: 'activa',
              unitId,
            },
          ],
        },
      });
      expect(res.statusCode, res.body).toBe(200);
      const batch = res.json() as DeviceIntakeBatchResult;
      expect(batch.rows[0]!.status).toBe('aceptada');
      return { id: batch.rows[0]!.deviceId!, imei };
    }

    function forwarded(
      fixTime: string,
      imei: string,
      position: Record<string, unknown> = {},
    ) {
      return {
        device: { id: 77, uniqueId: imei },
        position: {
          id: 123456,
          deviceId: 77,
          fixTime,
          latitude: 21.1219,
          longitude: -101.6824,
          speed: 10,
          course: 90,
          valid: true,
          attributes: { ignition: true },
          ...position,
        },
      };
    }

    async function push(payload: unknown) {
      return app.inject({
        method: 'POST',
        url: '/api/v1/internal/telemetry/positions',
        headers: { 'x-internal-token': 'itest-internal-token' },
        payload: payload as never,
      });
    }

    async function insertRawPoint(options: {
      deviceId: string;
      unitId: string;
      originTime: Date;
      ignition: boolean | null;
      valid?: boolean;
      lat?: number;
      lng?: number;
      voltageV?: number | null;
    }) {
      const hash = crypto
        .createHash('sha256')
        .update(`e07-s2|${options.deviceId}|${options.originTime.toISOString()}|${Math.random()}`)
        .digest();
      await pool.query(
        `INSERT INTO telemetry_points (
           unit_id, device_id, source, origin_time, lat, lng, speed_kmh,
           ignition, valid, content_hash, voltage_v
         ) VALUES ($1, $2, 'localizador', $3, $4, $5, 18.52, $6, $7, $8, $9)`,
        [
          options.unitId,
          options.deviceId,
          options.originTime,
          options.lat ?? 21.1219,
          options.lng ?? -101.6824,
          options.ignition,
          options.valid ?? true,
          hash,
          options.voltageV ?? null,
        ],
      );
    }

    beforeAll(async () => {
      env = await createIntegrationEnvironment();
      pool = env.pool;
      app = env.app;

      const client = await pool.connect();
      try {
        await ensureTelemetryPartitions(client, { now: new Date(), ahead: 2 });
      } finally {
        client.release();
      }

      await pool.query(
        `INSERT INTO company_settings (
           id, legal_name, trade_name, address_text, dist_center_lat, dist_center_lng
         ) VALUES (1, 'Materiales Dispositivos SA', 'Matriz Dispositivos', 'Blvd 1', $1, $2)`,
        [CENTER.lat, CENTER.lng],
      );

      supervisor = await createSessionUser(pool, {
        username: 's.e07s2',
        fullName: 'Sofía Dispositivos',
        role: 'supervisor',
        password: 'Dispositivos123!',
      });
      owner = await createSessionUser(pool, {
        username: 'd.e07s2',
        fullName: 'Dueño Dispositivos',
        role: 'dueno',
        password: 'Dispositivos123!',
      });
      vendor = await createSessionUser(pool, {
        username: 'v.e07s2',
        fullName: 'Vendedor Dispositivos',
        role: 'vendedor',
        password: 'Dispositivos123!',
      });
      admin = await createSessionUser(pool, {
        username: 'a.e07s2',
        fullName: 'Admin Dispositivos',
        role: 'administrador',
        password: 'Dispositivos123!',
      });
      unit1 = await createUnit('E07S2-U1', 'S2-101');
      unit2 = await createUnit('E07S2-U2', 'S2-102');
    }, 120_000);

    afterAll(async () => {
      await env?.close();
    }, 30_000);

    it('projects voltage/firmware through E05 seam without quarantine, second ingest or overwriting registered firmware', async () => {
      const created = await createLinkedDevice(unit1.id);
      deviceId = created.id;
      deviceImei = created.imei;

      const now = new Date();
      await pool.query(`UPDATE devices SET last_seen_at = NULL, last_point_at = NULL WHERE id = $1`, [
        deviceId,
      ]);
      const older = new Date(now.getTime() - 60 * 60_000);
      const mainFixTime = now.toISOString();

      const main = await push(
        forwarded(mainFixTime, deviceImei, {
          attributes: { ignition: true, power: 12.6, softwareVersion: ' 03.28.00.Rev.00 ' },
        }),
      );
      expect(main.statusCode, main.body).toBe(200);
      expect(main.json()).toMatchObject({ accepted: 1, quarantined: 0 });

      // Punto atrasado: se guarda con su voltaje/firmware, pero no pisa la
      // proyección de salud ya avanzada por origin_time.
      const late = await push(
        forwarded(older.toISOString(), deviceImei, {
          ignition: null,
          attributes: { power: 11.1, softwareVersion: '00.01.00' },
        }),
      );
      expect(late.statusCode, late.body).toBe(200);
      expect(late.json()).toMatchObject({ accepted: 1, quarantined: 0 });

      // Punto sin atributos: no se cuarentena y conserva voltaje nulo en el punto.
      const withoutAttributes = await push(
        forwarded(new Date(now.getTime() - 30_000).toISOString(), deviceImei, {
          ignition: null,
          attributes: { ignition: null },
        }),
      );
      expect(withoutAttributes.statusCode, withoutAttributes.body).toBe(200);
      expect(withoutAttributes.json()).toMatchObject({ accepted: 1, quarantined: 0 });

      const points = await pool.query<{
        origin_time: Date;
        voltage_v: string | null;
      }>(
        `SELECT origin_time, voltage_v
           FROM telemetry_points
          WHERE device_id = $1
          ORDER BY origin_time DESC`,
        [deviceId],
      );
      expect(points.rows).toHaveLength(3);
      expect(Number(points.rows[0]!.voltage_v)).toBeCloseTo(12.6, 2);
      expect(points.rows[1]!.voltage_v).toBeNull();
      expect(Number(points.rows[2]!.voltage_v)).toBeCloseTo(11.1, 2);

      const deviceRow = await pool.query<{
        firmware: string;
        last_voltage_v: string | null;
        last_voltage_source: string | null;
        last_reported_firmware: string | null;
        last_seen_at: Date | null;
      }>(
        `SELECT firmware, last_voltage_v, last_voltage_source,
                last_reported_firmware, last_seen_at
           FROM devices WHERE id = $1`,
        [deviceId],
      );
      expect(deviceRow.rows[0]!.firmware).toBe('03.27.07.Rev.00');
      expect(Number(deviceRow.rows[0]!.last_voltage_v)).toBeCloseTo(12.6, 2);
      expect(deviceRow.rows[0]!.last_voltage_source).toBe('reporte');
      expect(deviceRow.rows[0]!.last_reported_firmware).toBe('03.28.00.Rev.00');
      expect(deviceRow.rows[0]!.last_seen_at).toBeInstanceOf(Date);

      const before = await pool.query<{ row: string }>(
        `SELECT row_to_json(t)::text AS row FROM telemetry_points t WHERE device_id = $1 ORDER BY origin_time`,
        [deviceId],
      );
      const devicesBefore = await pool.query<{ row: string }>(
        `SELECT row_to_json(d)::text AS row FROM devices d WHERE id = $1`,
        [deviceId],
      );
      const reportingBefore = await pool.query<{ row: string }>(
        `SELECT row_to_json(r)::text AS row FROM unit_reporting r WHERE unit_id = $1`,
        [unit1.id],
      );

      const inventory = await app.inject({
        method: 'GET',
        url: '/api/v1/devices',
        cookies: ownerAuth(),
      });
      expect(inventory.statusCode, inventory.body).toBe(200);
      const list = inventory.json() as DeviceInventoryResponse;
      const item = list.items.find((entry) => entry.id === deviceId)!;
      expect(item.health).toMatchObject({
        voltageV: 12.6,
        voltageInRange: true,
        voltageSource: 'reporte',
        lastReportedFirmware: '03.28.00.Rev.00',
        firmware: '03.27.07.Rev.00',
        ignition: true,
        speedKmh: 18.52,
      });
      expect(item.health.lastSeenAgeSeconds).toBeLessThan(120);
      expect(item.unitReporting).toMatchObject({ status: 'reportando', lastSource: 'localizador' });

      const detail = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${deviceId}`,
        cookies: ownerAuth(),
      });
      expect(detail.statusCode, detail.body).toBe(200);
      expect((detail.json() as DeviceDetail).photos).toEqual({ montaje: null, fusible: null });

      const verification = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${deviceId}/verification`,
        cookies: ownerAuth(),
      });
      expect(verification.statusCode, verification.body).toBe(200);
      const verificationBody = verification.json() as DeviceVerification;
      expect(verificationBody.steps.map((step) => step.step)).toEqual([1, 2, 3, 4, 5]);
      expect(verificationBody.lastReport).toMatchObject({
        voltageV: 12.6,
        voltageSource: 'reporte',
        firmware: '03.28.00.Rev.00',
      });

      // Leer salud/verificación no toca telemetría, proyecciones ni E05.
      const after = await pool.query<{ row: string }>(
        `SELECT row_to_json(t)::text AS row FROM telemetry_points t WHERE device_id = $1 ORDER BY origin_time`,
        [deviceId],
      );
      const devicesAfter = await pool.query<{ row: string }>(
        `SELECT row_to_json(d)::text AS row FROM devices d WHERE id = $1`,
        [deviceId],
      );
      const reportingAfter = await pool.query<{ row: string }>(
        `SELECT row_to_json(r)::text AS row FROM unit_reporting r WHERE unit_id = $1`,
        [unit1.id],
      );
      expect(after.rows).toEqual(before.rows);
      expect(devicesAfter.rows).toEqual(devicesBefore.rows);
      expect(reportingAfter.rows).toEqual(reportingBefore.rows);
    });

    it('extends admin settings additively and exposes read-only device settings', async () => {
      const base = {
        corridorWidthM: 500,
        stopRadiusM: 150,
        corralonExpectedArrival: '20:00',
        corralonToleranceMinutes: 90,
        verdictMinCoverage: 0.8,
        verdictReconciliationHours: 72,
      };
      const defaults = await app.inject({
        method: 'GET',
        url: '/api/v1/devices/settings',
        cookies: ownerAuth(),
      });
      expect(defaults.statusCode, defaults.body).toBe(200);
      expect(defaults.json()).toMatchObject({
        dayCloseTime: '20:00',
        timezone: 'America/Mexico_City',
        cityRadiusKm: 100,
        gatePhase: 'fase_1',
      });

      const invalid = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/seguimiento/parametros',
        cookies: adminAuth(),
        payload: { ...base, deviceCityRadiusKm: 0 },
      });
      expect(invalid.statusCode).toBe(400);
      expect(invalid.json().fields.deviceCityRadiusKm).toBeTruthy();

      const saved = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/seguimiento/parametros',
        cookies: adminAuth(),
        payload: { ...base, deviceCityRadiusKm: 250, deviceGatePhase: 'fase_2_plus' },
      });
      expect(saved.statusCode, saved.body).toBe(200);
      expect(saved.json()).toMatchObject({
        deviceCityRadiusKm: 250,
        deviceGatePhase: 'fase_2_plus',
        updatedByName: 'Admin Dispositivos',
      });

      // Omitir los campos nuevos conserva el valor vigente.
      const omitted = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/seguimiento/parametros',
        cookies: adminAuth(),
        payload: base,
      });
      expect(omitted.statusCode, omitted.body).toBe(200);
      expect(omitted.json()).toMatchObject({
        deviceCityRadiusKm: 250,
        deviceGatePhase: 'fase_2_plus',
      });

      const read = await app.inject({
        method: 'GET',
        url: '/api/v1/devices/settings',
        cookies: supervisorAuth(),
      });
      expect(read.statusCode, read.body).toBe(200);
      const settings = read.json() as DeviceSettings;
      expect(settings).toMatchObject({
        dayCloseTime: '20:00',
        timezone: 'America/Mexico_City',
        cityRadiusKm: 250,
        gatePhase: 'fase_2_plus',
        updatedByName: 'Admin Dispositivos',
      });
      expect(settings.updatedAt).toBeTruthy();

      for (const cookies of [supervisorAuth(), ownerAuth()]) {
        const forbidden = await app.inject({
          method: 'PUT',
          url: '/api/v1/admin/seguimiento/parametros',
          cookies,
          payload: base,
        });
        expect(forbidden.statusCode).toBe(403);
        expect(forbidden.json().code).toBe('FORBIDDEN');
      }

      // Deja el radio por defecto para el resto de la suite.
      const reset = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/seguimiento/parametros',
        cookies: adminAuth(),
        payload: { ...base, deviceCityRadiusKm: 100, deviceGatePhase: 'fase_1' },
      });
      expect(reset.statusCode).toBe(200);
    });

    it('runs on-site verification, readings, mandatory photos, immutable signature and same-day review', async () => {
      const now = new Date();

      // Punto previo de ignición apagada; el cambio vendrá después de iniciar.
      await insertRawPoint({
        deviceId,
        unitId: unit1.id,
        originTime: now,
        ignition: false,
      });

      // Roles y lectura sin escritura antes de iniciar.
      for (const cookies of [vendorAuth(), adminAuth()]) {
        for (const [method, url] of [
          ['GET', `/api/v1/devices/${deviceId}/verification`],
          ['POST', `/api/v1/devices/${deviceId}/verification/start`],
          ['GET', `/api/v1/devices/${deviceId}/photos/montaje`],
        ] as const) {
          const forbidden = await app.inject({ method, url, cookies });
          expect(forbidden.statusCode, `${method} ${url}`).toBe(403);
          expect(forbidden.json().code).toBe('FORBIDDEN');
        }
      }
      for (const [cookies, label] of [
        [ownerAuth(), 'owner'],
        [vendorAuth(), 'vendor'],
        [adminAuth(), 'admin'],
      ] as const) {
        for (const [method, url, payload] of [
          ['POST', `/api/v1/devices/${deviceId}/verification/sign`, undefined],
          [
            'POST',
            `/api/v1/devices/${deviceId}/verification/review`,
            { reviewedByName: 'a.ramirez', result: 'sin_defectos', defects: [] },
          ],
          [
            'POST',
            `/api/v1/devices/${deviceId}/verification/corrections`,
            { description: 'x', correction: 'y' },
          ],
        ] as const) {
          const forbidden = await app.inject({
            method,
            url,
            cookies,
            ...(payload === undefined ? {} : { payload }),
          });
          expect(forbidden.statusCode, `${label} ${method} ${url}`).toBe(403);
          expect(forbidden.json().code).toBe('FORBIDDEN');
        }
      }
      for (const cookies of [vendorAuth(), adminAuth()]) {
        const forbiddenSettings = await app.inject({
          method: 'GET',
          url: '/api/v1/devices/settings',
          cookies,
        });
        expect(forbiddenSettings.statusCode).toBe(403);
        expect(forbiddenSettings.json().code).toBe('FORBIDDEN');
      }
      const ownerStart = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceId}/verification/start`,
        cookies: ownerAuth(),
      });
      expect(ownerStart.statusCode).toBe(403);

      const started = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceId}/verification/start`,
        cookies: supervisorAuth(),
      });
      expect(started.statusCode, started.body).toBe(200);
      const startedBody = started.json() as DeviceVerification;
      expect(startedBody.draft).toMatchObject({
        deviceId,
        unitId: unit1.id,
        startedBy: { id: supervisor.userId, fullName: 'Sofía Dispositivos' },
      });
      expect(startedBody.steps).toHaveLength(5);

      // Cambio de ignición y punto reciente después de started_at.
      const changedFix = new Date().toISOString();
      const changed = await push(
        forwarded(changedFix, deviceImei, {
          attributes: { ignition: true, power: 12.6, softwareVersion: '03.28.00.Rev.00' },
        }),
      );
      expect(changed.statusCode, changed.body).toBe(200);
      expect(changed.json()).toMatchObject({ accepted: 1, quarantined: 0 });

      const evaluation = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${deviceId}/verification`,
        cookies: ownerAuth(),
      });
      expect(evaluation.statusCode, evaluation.body).toBe(200);
      const evaluationBody = evaluation.json() as DeviceVerification;
      expect(evaluationBody.steps.map((step) => step.step)).toEqual([1, 2, 3, 4, 5]);
      expect(evaluationBody.steps[0]!.status).toBe('aprobado');
      expect(evaluationBody.steps[1]!.status).toBe('aprobado');
      expect(evaluationBody.steps[1]!.measured.distanceKm).toBeLessThan(100);
      expect(evaluationBody.steps[2]!.status).toBe('pendiente');
      expect(evaluationBody.steps[3]!.status).toBe('aprobado');
      expect(evaluationBody.steps[4]!.status).toBe('aprobado');

      // Intento de firma incompleto: pasos 3, fotos y firmware faltantes.
      const incomplete = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceId}/verification/sign`,
        cookies: supervisorAuth(),
      });
      expect(incomplete.statusCode).toBe(409);
      expect(incomplete.json().code).toBe('DEVICE_VERIFICATION_INCOMPLETE');
      expect(incomplete.json().fields.missing).toEqual(
        expect.arrayContaining(['paso_3', 'foto_montaje', 'foto_fusible']),
      );

      const telemetryBefore = await pool.query<{ row: string }>(
        `SELECT row_to_json(t)::text AS row FROM telemetry_points t WHERE device_id = $1 ORDER BY origin_time`,
        [deviceId],
      );
      const readings = await app.inject({
        method: 'PUT',
        url: `/api/v1/devices/${deviceId}/verification/readings`,
        cookies: supervisorAuth(),
        payload: {
          voltageOffV: 12.6,
          voltageOnV: 14.2,
          voltageOffSource: 'sitio',
          voltageOnSource: 'sitio',
          firmware: '03.28.00.Rev.00',
          firmwareSource: 'sitio',
        },
      });
      expect(readings.statusCode, readings.body).toBe(200);
      const readingsBody = readings.json() as DeviceVerification;
      expect(readingsBody.draft).toMatchObject({
        voltageOffV: 12.6,
        voltageOnV: 14.2,
        voltageOffSource: 'sitio',
        voltageOnSource: 'sitio',
        firmware: '03.28.00.Rev.00',
        firmwareSource: 'sitio',
        readingsRecordedBy: { id: supervisor.userId, fullName: 'Sofía Dispositivos' },
      });
      expect(readingsBody.steps[2]!.status).toBe('aprobado');
      const telemetryAfterReadings = await pool.query<{ row: string }>(
        `SELECT row_to_json(t)::text AS row FROM telemetry_points t WHERE device_id = $1 ORDER BY origin_time`,
        [deviceId],
      );
      expect(telemetryAfterReadings.rows).toEqual(telemetryBefore.rows);
      const voltageProj = await pool.query<{
        last_voltage_v: string;
        last_voltage_source: string;
      }>(
        `SELECT last_voltage_v, last_voltage_source FROM devices WHERE id = $1`,
        [deviceId],
      );
      expect(Number(voltageProj.rows[0]!.last_voltage_v)).toBeCloseTo(14.2, 2);
      expect(voltageProj.rows[0]!.last_voltage_source).toBe('sitio');

      const ownerReadings = await app.inject({
        method: 'PUT',
        url: `/api/v1/devices/${deviceId}/verification/readings`,
        cookies: ownerAuth(),
        payload: {
          voltageOffV: 12.6,
          voltageOnV: 14.2,
          voltageOffSource: 'sitio',
          voltageOnSource: 'sitio',
          firmware: '03.28.00.Rev.00',
          firmwareSource: 'sitio',
        },
      });
      expect(ownerReadings.statusCode).toBe(403);

      const upload = (
        kind: 'montaje' | 'fusible',
        payload: Buffer | undefined,
        contentType: string,
        cookie = supervisorAuth(),
      ) =>
        app.inject({
          method: 'PUT',
          url: `/api/v1/devices/${deviceId}/photos/${kind}`,
          cookies: cookie,
          headers: { 'content-type': contentType },
          payload,
        });

      const missingPhoto = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${deviceId}/photos/montaje`,
        cookies: ownerAuth(),
      });
      expect(missingPhoto.statusCode).toBe(404);
      expect(missingPhoto.json().code).toBe('DEVICE_PHOTO_NOT_FOUND');
      const missingPhotoDevice = await app.inject({
        method: 'GET',
        url: '/api/v1/devices/01950000-0000-7000-8000-000000009999/photos/montaje',
        cookies: ownerAuth(),
      });
      expect(missingPhotoDevice.statusCode).toBe(404);
      expect(missingPhotoDevice.json().code).toBe('DEVICE_NOT_FOUND');

      const badType = await upload('montaje', PNG, 'image/gif');
      expect(badType.statusCode).toBe(415);
      expect(badType.json().code).toBe('DEVICE_PHOTO_UNSUPPORTED_TYPE');
      const badMagic = await upload('montaje', Buffer.from('no-es-png'), 'image/png');
      expect(badMagic.statusCode).toBe(400);
      expect(badMagic.json().code).toBe('DEVICE_PHOTO_INVALID');
      const tooLarge = await upload(
        'montaje',
        Buffer.alloc(DEVICE_PHOTO_MAX_BYTES + 1, 1),
        'image/jpeg',
      );
      expect(tooLarge.statusCode).toBe(413);
      expect(tooLarge.json().code).toBe('DEVICE_PHOTO_TOO_LARGE');

      const montaje = await upload('montaje', PNG, 'image/png');
      expect(montaje.statusCode, montaje.body).toBe(200);
      const montajeMeta = montaje.json() as DevicePhotoMeta;
      expect(montajeMeta).toMatchObject({
        deviceId,
        kind: 'montaje',
        mediaType: 'image/png',
        byteSize: PNG.length,
        sha256Hex: crypto.createHash('sha256').update(PNG).digest('hex'),
        uploadedById: supervisor.userId,
        uploadedByName: 'Sofía Dispositivos',
        lockedAt: null,
        url: `/api/v1/devices/${deviceId}/photos/montaje`,
      });

      // Reemplazo antes de firmar permitido.
      const replaceMontaje = await upload('montaje', WEBP, 'image/webp');
      expect(replaceMontaje.statusCode, replaceMontaje.body).toBe(200);
      expect(replaceMontaje.json()).toMatchObject({
        mediaType: 'image/webp',
        sha256Hex: crypto.createHash('sha256').update(WEBP).digest('hex'),
        lockedAt: null,
      });

      const fusible = await upload('fusible', JPEG, 'image/jpeg');
      expect(fusible.statusCode, fusible.body).toBe(200);
      expect(fusible.json()).toMatchObject({ kind: 'fusible', mediaType: 'image/jpeg' });

      const ownerUpload = await upload('fusible', JPEG, 'image/jpeg', ownerAuth());
      expect(ownerUpload.statusCode).toBe(403);
      for (const cookies of [vendorAuth(), adminAuth()]) {
        const forbiddenUpload = await upload('fusible', JPEG, 'image/jpeg', cookies);
        expect(forbiddenUpload.statusCode).toBe(403);
      }

      const ownerPhoto = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${deviceId}/photos/montaje`,
        cookies: ownerAuth(),
      });
      expect(ownerPhoto.statusCode).toBe(200);
      expect(ownerPhoto.headers['content-type']).toContain('image/webp');
      expect(ownerPhoto.headers['cache-control']).toBe('private, no-store');
      expect(ownerPhoto.headers['x-content-type-options']).toBe('nosniff');
      expect(ownerPhoto.headers['content-disposition']).toBe('inline');
      expect(ownerPhoto.rawPayload.equals(WEBP)).toBe(true);
      for (const cookies of [vendorAuth(), adminAuth()]) {
        const forbiddenPhoto = await app.inject({
          method: 'GET',
          url: `/api/v1/devices/${deviceId}/photos/montaje`,
          cookies,
        });
        expect(forbiddenPhoto.statusCode).toBe(403);
        expect(forbiddenPhoto.json().code).toBe('FORBIDDEN');
      }

      const signed = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceId}/verification/sign`,
        cookies: supervisorAuth(),
      });
      expect(signed.statusCode, signed.body).toBe(200);
      const signedBody = signed.json() as DeviceVerification;
      expect(signedBody.status).toBe('pendiente_revision');
      expect(signedBody.draft).toBeNull();
      expect(signedBody.installation).toMatchObject({
        deviceId,
        unitId: unit1.id,
        installedById: supervisor.userId,
        installedByName: 'Sofía Dispositivos',
        localDate: getTodayInTimezone('America/Mexico_City', new Date()),
        firmware: '03.28.00.Rev.00',
        voltageOffV: 12.6,
        voltageOnV: 14.2,
      });
      expect(signedBody.installation!.stepEvaluation).toHaveLength(5);
      expect(signedBody.installation!.stepEvaluation.every((step) => step.status === 'aprobado')).toBe(true);
      expect(signedBody.installation!.photos.montaje?.lockedAt).toBeTruthy();
      expect(signedBody.installation!.photos.fusible?.lockedAt).toBeTruthy();

      const signAgain = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceId}/verification/sign`,
        cookies: supervisorAuth(),
      });
      expect(signAgain.statusCode).toBe(409);
      expect(signAgain.json().code).toBe('DEVICE_INSTALLATION_ALREADY_SIGNED');

      const lockedPhoto = await upload('montaje', PNG, 'image/png');
      expect(lockedPhoto.statusCode).toBe(409);
      expect(lockedPhoto.json().code).toBe('DEVICE_PHOTO_LOCKED');

      const readingsAfterSign = await app.inject({
        method: 'PUT',
        url: `/api/v1/devices/${deviceId}/verification/readings`,
        cookies: supervisorAuth(),
        payload: {
          voltageOffV: 12.6,
          voltageOnV: 14.2,
          voltageOffSource: 'sitio',
          voltageOnSource: 'sitio',
          firmware: '03.28.00.Rev.00',
          firmwareSource: 'sitio',
        },
      });
      expect(readingsAfterSign.statusCode).toBe(409);
      expect(readingsAfterSign.json().code).toBe('DEVICE_INSTALLATION_ALREADY_SIGNED');

      const firmwareAudit = await pool.query<{
        previous_firmware: string | null;
        new_firmware: string;
        reason: string;
        actor_id: string;
      }>(
        `SELECT previous_firmware, new_firmware, reason, actor_id
           FROM device_firmware_changes
          WHERE device_id = $1
          ORDER BY changed_at DESC
          LIMIT 1`,
        [deviceId],
      );
      expect(firmwareAudit.rows[0]).toEqual({
        previous_firmware: '03.27.07.Rev.00',
        new_firmware: '03.28.00.Rev.00',
        reason: 'Verificación en sitio',
        actor_id: supervisor.userId,
      });
      const deviceAfterSign = await pool.query<{ firmware: string }>(
        `SELECT firmware FROM devices WHERE id = $1`,
        [deviceId],
      );
      expect(deviceAfterSign.rows[0]!.firmware).toBe('03.28.00.Rev.00');

      // Triggers de inmutabilidad de instalación firmada y foto bloqueada.
      await expect(
        pool.query(`UPDATE device_installations SET signer_name = 'otro' WHERE device_id = $1`, [
          deviceId,
        ]),
      ).rejects.toThrow(/inmutable/i);
      await expect(
        pool.query(`DELETE FROM device_installations WHERE device_id = $1`, [deviceId]),
      ).rejects.toThrow(/inmutable/i);
      await expect(
        pool.query(
          `UPDATE device_installation_photos SET content = $2 WHERE device_id = $1 AND kind = 'montaje'`,
          [deviceId, JPEG],
        ),
      ).rejects.toThrow(/inmutable/i);
      await expect(
        pool.query(
          `DELETE FROM device_installation_photos WHERE device_id = $1 AND kind = 'fusible'`,
          [deviceId],
        ),
      ).rejects.toThrow(/inmutable/i);

      // Revisión del mismo día: mismo revisor normalizado, defecto sin corregir,
      // luego revisión válida con defecto corregido.
      const sameReviewer = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceId}/verification/review`,
        cookies: supervisorAuth(),
        payload: { reviewedByName: '  SOFÍA   DISPOSITIVOS ', result: 'sin_defectos', defects: [] },
      });
      expect(sameReviewer.statusCode).toBe(409);
      expect(sameReviewer.json().code).toBe('DEVICE_REVIEWER_SAME_AS_INSTALLER');

      const inconsistentSinDefectos = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceId}/verification/review`,
        cookies: supervisorAuth(),
        payload: {
          reviewedByName: 'a.ramirez',
          result: 'sin_defectos',
          defects: [
            { description: 'Cable flojo', correction: 'Se sujetó', status: 'corregido' },
          ],
        },
      });
      expect(inconsistentSinDefectos.statusCode).toBe(400);
      expect(inconsistentSinDefectos.json().code).toBe('VALIDATION_ERROR');
      const inconsistentConDefectos = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceId}/verification/review`,
        cookies: supervisorAuth(),
        payload: { reviewedByName: 'a.ramirez', result: 'con_defectos', defects: [] },
      });
      expect(inconsistentConDefectos.statusCode).toBe(400);
      expect(inconsistentConDefectos.json().code).toBe('VALIDATION_ERROR');

      const uncorrected = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceId}/verification/review`,
        cookies: supervisorAuth(),
        payload: {
          reviewedByName: 'a.ramirez',
          result: 'con_defectos',
          defects: [
            {
              description: 'Cable flojo',
              correction: 'Pendiente de sujetar',
              status: 'sin_corregir',
            },
          ],
        },
      });
      expect(uncorrected.statusCode).toBe(409);
      expect(uncorrected.json().code).toBe('DEVICE_REVIEW_INCOMPLETE');

      const reviewed = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceId}/verification/review`,
        cookies: supervisorAuth(),
        payload: {
          reviewedByName: 'a.ramirez',
          result: 'con_defectos',
          defects: [
            {
              description: 'Cable flojo',
              correction: 'Se sujetó con cinta y terminal',
              status: 'corregido',
            },
          ],
        },
      });
      expect(reviewed.statusCode, reviewed.body).toBe(200);
      const reviewedBody = reviewed.json() as DeviceVerification;
      expect(reviewedBody.status).toBe('verificada');
      expect(reviewedBody.review).toMatchObject({
        reviewedByName: 'a.ramirez',
        recordedBy: { id: supervisor.userId, fullName: 'Sofía Dispositivos' },
        result: 'con_defectos',
        localDate: getTodayInTimezone('America/Mexico_City', new Date()),
      });
      expect(reviewedBody.review!.reviewSnapshot).toMatchObject({
        voltageV: 14.2,
        ignitionCurrent: true,
        speedKmh: 18.52,
      });
      expect(reviewedBody.review!.reviewSnapshot.ignitionOnAt).toBeTruthy();
      expect(reviewedBody.review!.reviewSnapshot.ignitionOffAt).toBeTruthy();
      expect(reviewedBody.review!.defects).toHaveLength(1);
      expect(reviewedBody.review!.defects[0]).toMatchObject({
        phase: 'revision_dia',
        description: 'Cable flojo',
        correction: 'Se sujetó con cinta y terminal',
        status: 'corregido',
        recordedBy: { id: supervisor.userId },
        correctedBy: { id: supervisor.userId },
      });

      const reviewAgain = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceId}/verification/review`,
        cookies: supervisorAuth(),
        payload: { reviewedByName: 'b.ramirez', result: 'sin_defectos', defects: [] },
      });
      expect(reviewAgain.statusCode).toBe(409);
      expect(reviewAgain.json().code).toBe('DEVICE_REVIEW_ALREADY_SIGNED');

      const correction = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceId}/verification/corrections`,
        cookies: supervisorAuth(),
        payload: {
          description: 'Antena mal orientada',
          correction: 'Se reorientó y fijó',
        },
      });
      expect(correction.statusCode, correction.body).toBe(200);
      const correctedBody = correction.json() as DeviceVerification;
      expect(correctedBody.review!.defects.filter((defect) => defect.phase === 'posterior')).toHaveLength(1);
      expect(correctedBody.review!.defects.find((defect) => defect.phase === 'posterior')).toMatchObject({
        phase: 'posterior',
        status: 'corregido',
        description: 'Antena mal orientada',
        correction: 'Se reorientó y fijó',
      });
      const posteriorRow = await pool.query<{ review_id: string | null; phase: string }>(
        `SELECT review_id, phase
           FROM device_review_defects
          WHERE installation_id = (
            SELECT id FROM device_installations WHERE device_id = $1
          )
            AND phase = 'posterior'`,
        [deviceId],
      );
      expect(posteriorRow.rows).toEqual([{ review_id: null, phase: 'posterior' }]);

      const reviewRow = await pool.query<{ row: string }>(
        `SELECT row_to_json(r)::text AS row
           FROM device_reviews r
           JOIN device_installations i ON i.id = r.installation_id
          WHERE i.device_id = $1`,
        [deviceId],
      );
      await expect(
        pool.query(
          `UPDATE device_reviews SET reviewed_by_name = 'otro'
            WHERE device_id = $1`,
          [deviceId],
        ),
      ).rejects.toThrow(/append-only/i);
      await expect(
        pool.query(`DELETE FROM device_reviews WHERE device_id = $1`, [deviceId]),
      ).rejects.toThrow(/append-only/i);
      await expect(
        pool.query(
          `UPDATE device_review_defects SET description = 'otro'
            WHERE installation_id = (
              SELECT id FROM device_installations WHERE device_id = $1
            )`,
          [deviceId],
        ),
      ).rejects.toThrow(/append-only/i);
      await expect(
        pool.query(
          `DELETE FROM device_review_defects
            WHERE installation_id = (
              SELECT id FROM device_installations WHERE device_id = $1
            )`,
          [deviceId],
        ),
      ).rejects.toThrow(/append-only/i);
      const reviewRowAfter = await pool.query<{ row: string }>(
        `SELECT row_to_json(r)::text AS row
           FROM device_reviews r
           JOIN device_installations i ON i.id = r.installation_id
          WHERE i.device_id = $1`,
        [deviceId],
      );
      expect(reviewRowAfter.rows).toEqual(reviewRow.rows);

      // Ficha: estado verificado y metadatos de instalación/revisión + fotos.
      const detailAfter = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${deviceId}`,
        cookies: ownerAuth(),
      });
      expect(detailAfter.statusCode).toBe(200);
      const detailBody = detailAfter.json() as DeviceDetail;
      expect(detailBody.verificationStatus).toBe('verificada');
      expect(detailBody.installation).toMatchObject({
        installedByName: 'Sofía Dispositivos',
        reviewedByName: 'a.ramirez',
        recordedByName: 'Sofía Dispositivos',
        reviewResult: 'con_defectos',
      });
      expect(detailBody.photos.montaje?.lockedAt).toBeTruthy();
      expect(detailBody.photos.fusible?.lockedAt).toBeTruthy();
    });

    it('rejects review before signed installation and on another local day', async () => {
      const created2 = await createLinkedDevice(unit2.id);
      device2Id = created2.id;

      const notAvailable = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${device2Id}/verification/review`,
        cookies: supervisorAuth(),
        payload: { reviewedByName: 'a.ramirez', result: 'sin_defectos', defects: [] },
      });
      expect(notAvailable.statusCode).toBe(409);
      expect(notAvailable.json().code).toBe('DEVICE_REVIEW_NOT_AVAILABLE');

      const corrNotAvailable = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${device2Id}/verification/corrections`,
        cookies: supervisorAuth(),
        payload: { description: 'x', correction: 'y' },
      });
      expect(corrNotAvailable.statusCode).toBe(409);
      expect(corrNotAvailable.json().code).toBe('DEVICE_REVIEW_NOT_AVAILABLE');

      const yesterday = await pool.query<{ local_date: string }>(
        `SELECT ((now() AT TIME ZONE 'America/Mexico_City')::date - 1)::text AS local_date`,
      );
      await pool.query(
        `INSERT INTO device_installations (
           device_id, unit_id, started_at, started_by, voltage_off_v, voltage_on_v,
           voltage_off_source, voltage_on_source, firmware, firmware_source,
           readings_recorded_by, readings_recorded_at, step_evaluation, signed_by,
           signer_name, signed_at, local_date, updated_at
         ) VALUES (
           $1, $2, now() - interval '2 days', $3, 12.6, 14.2,
           'sitio', 'sitio', '03.28.00', 'sitio',
           $3, now() - interval '2 days', '[]'::jsonb, $3,
           'Sofía Dispositivos', now() - interval '2 days', $4::date, now() - interval '2 days'
         )`,
        [device2Id, unit2.id, supervisor.userId, yesterday.rows[0]!.local_date],
      );

      const otherDay = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${device2Id}/verification/review`,
        cookies: supervisorAuth(),
        payload: { reviewedByName: 'a.ramirez', result: 'sin_defectos', defects: [] },
      });
      expect(otherDay.statusCode).toBe(409);
      expect(otherDay.json().code).toBe('DEVICE_REVIEW_NOT_SAME_DAY');
    });

    it('discards an unsigned draft and its photos when the device is relinked to another unit', async () => {
      const unit3 = await createUnit('E07S2-U3', 'S2-103');
      const unit4 = await createUnit('E07S2-U4', 'S2-104');
      const created = await createLinkedDevice(unit3.id);

      const started = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${created.id}/verification/start`,
        cookies: supervisorAuth(),
      });
      expect(started.statusCode, started.body).toBe(200);
      const firstDraft = (started.json() as DeviceVerification).draft!;
      expect(firstDraft.unitId).toBe(unit3.id);

      const photo = await app.inject({
        method: 'PUT',
        url: `/api/v1/devices/${created.id}/photos/montaje`,
        cookies: supervisorAuth(),
        headers: { 'content-type': 'image/png' },
        payload: PNG,
      });
      expect(photo.statusCode, photo.body).toBe(200);

      const relink = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${created.id}/link`,
        cookies: supervisorAuth(),
        payload: { unitId: unit4.id, confirm: true },
      });
      expect(relink.statusCode, relink.body).toBe(200);

      const staleRead = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${created.id}/verification`,
        cookies: supervisorAuth(),
      });
      expect(staleRead.statusCode, staleRead.body).toBe(200);
      const staleBody = staleRead.json() as DeviceVerification;
      expect(staleBody.draft).toBeNull();
      expect(staleBody.device.photos.montaje).toBeNull();

      const restart = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${created.id}/verification/start`,
        cookies: supervisorAuth(),
      });
      expect(restart.statusCode, restart.body).toBe(200);
      const restarted = restart.json() as DeviceVerification;
      expect(restarted.draft).not.toBeNull();
      expect(restarted.draft!.id).not.toBe(firstDraft.id);
      expect(restarted.draft!.unitId).toBe(unit4.id);
      const oldDraft = await pool.query(
        `SELECT id FROM device_installations WHERE id = $1`,
        [firstDraft.id],
      );
      expect(oldDraft.rows).toHaveLength(0);
      const oldPhoto = await pool.query(
        `SELECT id FROM device_installation_photos WHERE device_id = $1 AND kind = 'montaje'`,
        [created.id],
      );
      expect(oldPhoto.rows).toHaveLength(0);
    });
  },
);
