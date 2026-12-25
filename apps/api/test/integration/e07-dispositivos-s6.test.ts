import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  DEVICE_PHOTO_MAX_BYTES,
  getTodayInTimezone,
  type DeviceDetail,
  type DeviceEligibleTripsResponse,
  type DeviceGateResponse,
  type DeviceIntakeBatchResult,
  type DeviceInventoryResponse,
  type DeviceVerification,
} from '@geokontrol/core';
import { ensureTelemetryPartitions } from '@geokontrol/telemetry';
import { SESSION_COOKIE_NAME } from '../../src/auth/session.js';
import {
  TEST_DB_URL,
  createIntegrationEnvironment,
  createOperator,
  createSessionUser,
  nextTripNumber,
  type IntegrationEnvironment,
} from '../support/index.js';

const TZ = 'America/Mexico_City';
const CENTER = { lat: 21.10421, lng: -101.62184 };
const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);

function extractMigrationSection(sql: string, section: 'up' | 'down'): string {
  const upMarker = '-- migrate:up';
  const downMarker = '-- migrate:down';
  const upIdx = sql.indexOf(upMarker);
  const downIdx = sql.indexOf(downMarker);
  if (upIdx === -1 || downIdx === -1) throw new Error('Invalid dbmate migration file');
  return section === 'up'
    ? sql.slice(upIdx + upMarker.length, downIdx)
    : sql.slice(downIdx + downMarker.length);
}

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration suite — E07-S6 soporte de localizadores FMC003',
  () => {
    let env!: IntegrationEnvironment;
    let pool: Pool;
    let app!: FastifyInstance;
    let supervisor: { userId: string; cookie: string };
    let owner: { userId: string; cookie: string };
    let vendor: { userId: string; cookie: string };
    let admin: { userId: string; cookie: string };
    let operatorId: string;
    let unit1: { id: string; code: string };
    let unit2: { id: string; code: string };
    let imeiSeed = 366000000000000n;
    let iccidSeed = 800;
    let fmc130Device: { id: string; imei: string };
    let fmc003Device: { id: string; imei: string };
    let fmc130Refaccion: { id: string; imei: string };

    const supervisorAuth = () => ({ [SESSION_COOKIE_NAME]: supervisor.cookie });
    const ownerAuth = () => ({ [SESSION_COOKIE_NAME]: owner.cookie });
    const vendorAuth = () => ({ [SESSION_COOKIE_NAME]: vendor.cookie });
    const adminAuth = () => ({ [SESSION_COOKIE_NAME]: admin.cookie });

    function nextImei(): string {
      imeiSeed += 1n;
      return imeiSeed.toString();
    }

    function nextIccid(): string {
      iccidSeed += 1;
      return `89521400000020${String(iccidSeed).padStart(5, '0')}`;
    }

    function row(overrides: Record<string, unknown> = {}) {
      return {
        imei: nextImei(),
        iccid: nextIccid(),
        imeiCaptureSource: 'escaneo',
        iccidCaptureSource: 'escaneo',
        manualConfirmation: false,
        model: 'FMC130',
        variantConfirmed: 'MCIB0',
        labelConfirmed: true,
        firmware: '03.27.07.Rev.00',
        simStatus: 'activa',
        unitId: null,
        ...overrides,
      };
    }

    async function uploadPhoto(
      deviceId: string,
      kind: string,
      payload: Buffer,
      contentType: string,
      cookies = supervisorAuth(),
    ) {
      return app.inject({
        method: 'PUT',
        url: `/api/v1/devices/${deviceId}/photos/${kind}`,
        cookies,
        headers: { 'content-type': contentType },
        payload,
      });
    }

    async function insertPoint(options: {
      deviceId: string;
      unitId: string;
      originTime: Date;
      ignition: boolean | null;
      valid?: boolean;
    }) {
      const hash = crypto
        .createHash('sha256')
        .update(`e07-s6|${options.deviceId}|${options.originTime.toISOString()}|${Math.random()}`)
        .digest();
      await pool.query(
        `INSERT INTO telemetry_points (
           unit_id, device_id, source, origin_time, lat, lng, speed_kmh,
           ignition, valid, content_hash
         ) VALUES ($1, $2, 'localizador', $3, $4, $5, 18.52, $6, $7, $8)`,
        [
          options.unitId,
          options.deviceId,
          options.originTime,
          21.1219,
          -101.6824,
          options.ignition,
          options.valid ?? true,
          hash,
        ],
      );
    }

    async function insertTrip(options: {
      unitId: string;
      status: 'cerrado';
      operationalDate: string;
      startedAt: Date;
      closedAt: Date;
    }): Promise<string> {
      const tripNumber = await nextTripNumber(pool, options.operationalDate);
      const tripRes = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, started_by,
           start_source, closed_at, close_source, created_by
         )
         VALUES ($1::date, $2, $3, $4, $5, $6, NULL, $7, $8, 'manual', $9, 'manual', $8)
         RETURNING id`,
        [
          options.operationalDate,
          tripNumber,
          options.unitId,
          operatorId,
          options.status,
          new Date(options.startedAt.getTime() - 10 * 60_000),
          options.startedAt,
          supervisor.userId,
          options.closedAt,
        ],
      );
      const tripId = tripRes.rows[0]!.id;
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
      await pool.query(
        `INSERT INTO trip_verdicts (
           trip_id, verdict, coverage_ratio, threshold, rule_version, evidence,
           evaluated_at, frozen_at, excluded_by, exclusion_reason
         ) VALUES ($1, 'completo', 1, 0.8, 1, '{}'::jsonb, $2, NULL, NULL, NULL)`,
        [tripId, new Date(options.closedAt.getTime() + 60_000)],
      );
      return tripId;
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
         ) VALUES (1, 'Materiales E07S6 SA', 'Matriz E07S6', 'Blvd 1', $1, $2)`,
        [CENTER.lat, CENTER.lng],
      );
      supervisor = await createSessionUser(pool, {
        username: 's.e07s6',
        fullName: 'Sofía FMC003',
        role: 'supervisor',
        password: 'Dispositivos123!',
      });
      owner = await createSessionUser(pool, {
        username: 'd.e07s6',
        fullName: 'Dueño FMC003',
        role: 'dueno',
        password: 'Dispositivos123!',
      });
      vendor = await createSessionUser(pool, {
        username: 'v.e07s6',
        fullName: 'Vendedor FMC003',
        role: 'vendedor',
        password: 'Dispositivos123!',
      });
      admin = await createSessionUser(pool, {
        username: 'a.e07s6',
        fullName: 'Admin FMC003',
        role: 'administrador',
        password: 'Dispositivos123!',
      });
      operatorId = await createOperator(pool, 'Operador FMC003');
      const units = await pool.query<{ id: string; code: string }>(
        `INSERT INTO units (code, plate, is_active)
         VALUES ('E07S6-U1', 'S6-101', true), ('E07S6-U2', 'S6-102', true)
         RETURNING id, code`,
      );
      unit1 = units.rows[0]!;
      unit2 = units.rows[1]!;
    }, 120_000);

    afterAll(async () => {
      await env?.close();
    }, 30_000);

    it('validates model per row in a mixed batch without side effects on rejected rows', async () => {
      const validFmc130 = row({ unitId: unit1.id, model: 'FMC130' });
      const validFmc003 = row({ unitId: unit2.id, model: 'FMC003' });
      const refaccion = row({ model: 'FMC130' });
      const omitted = row();
      delete (omitted as Record<string, unknown>).model;
      const nullModel = row({ model: null });
      const emptyModel = row({ model: '   ' });
      const unknown = row({ model: 'FMC999' });
      const variantOtherFmc003 = row({ model: 'FMC003', variantConfirmed: 'otra' });
      const variantMissingFmc130 = row({ model: 'FMC130', variantConfirmed: null });
      const variantMissingFmc003 = row({ model: 'FMC003', variantConfirmed: null });
      const duplicate = {
        ...validFmc130,
        imei: validFmc130.imei,
        iccid: validFmc130.iccid,
      };
      const fetchSpy = vi.spyOn(globalThis, 'fetch');

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/devices/intake-batches',
        cookies: supervisorAuth(),
        payload: {
          rows: [
            validFmc130,
            validFmc003,
            refaccion,
            omitted,
            nullModel,
            emptyModel,
            unknown,
            variantOtherFmc003,
            variantMissingFmc130,
            variantMissingFmc003,
            duplicate,
          ],
        },
      });
      expect(res.statusCode, res.body).toBe(200);
      expect(fetchSpy).not.toHaveBeenCalled();
      fetchSpy.mockRestore();

      const batch = res.json() as DeviceIntakeBatchResult;
      expect(batch.counts).toEqual({ accepted: 3, rejected: 7, existing: 1 });
      expect(batch.rows).toHaveLength(11);
      expect(batch.rows[0]).toMatchObject({
        status: 'aceptada',
        model: 'FMC130',
        reasonCode: null,
      });
      expect(batch.rows[1]).toMatchObject({
        status: 'aceptada',
        model: 'FMC003',
        reasonCode: null,
      });
      expect(batch.rows[2]).toMatchObject({ status: 'aceptada', model: 'FMC130' });
      for (const index of [3, 4, 5]) {
        expect(batch.rows[index]).toMatchObject({
          status: 'rechazada',
          model: null,
          reasonCode: 'MODEL_NOT_CONFIRMED',
          reasonText: 'Falta confirmar el modelo del localizador (FMC130 o FMC003).',
          deviceId: null,
        });
      }
      expect(batch.rows[6]).toMatchObject({
        status: 'rechazada',
        model: null,
        reasonCode: 'MODEL_UNKNOWN',
        reasonText: 'Modelo desconocido: solo se admiten FMC130 o FMC003; no se instala.',
        deviceId: null,
      });
      expect(batch.rows[7]).toMatchObject({
        status: 'rechazada',
        reasonCode: 'VARIANT_NOT_MCIB0',
      });
      expect(batch.rows[8]).toMatchObject({
        status: 'rechazada',
        reasonCode: 'VARIANT_NOT_CONFIRMED',
      });
      expect(batch.rows[9]).toMatchObject({
        status: 'rechazada',
        reasonCode: 'VARIANT_NOT_CONFIRMED',
      });
      expect(batch.rows[10]).toMatchObject({
        status: 'existente',
        reasonCode: 'DEVICE_ALREADY_ACTIVE_IN_UNIT',
        deviceId: batch.rows[0]!.deviceId,
      });

      fmc130Device = { id: batch.rows[0]!.deviceId!, imei: validFmc130.imei };
      fmc003Device = { id: batch.rows[1]!.deviceId!, imei: validFmc003.imei };
      fmc130Refaccion = { id: batch.rows[2]!.deviceId!, imei: refaccion.imei };

      const devices = await pool.query<{ id: string; model: string; unit_id: string | null }>(
        `SELECT id, model, unit_id FROM devices WHERE id = ANY($1::uuid[]) ORDER BY model, imei`,
        [[fmc130Device.id, fmc003Device.id, fmc130Refaccion.id]],
      );
      expect(devices.rows).toHaveLength(3);
      expect(devices.rows.map((entry) => entry.model).sort()).toEqual([
        'FMC003',
        'FMC130',
        'FMC130',
      ]);
      expect(devices.rows.find((entry) => entry.id === fmc003Device.id)).toMatchObject({
        model: 'FMC003',
        unit_id: unit2.id,
      });
      expect(devices.rows.find((entry) => entry.id === fmc130Refaccion.id)).toMatchObject({
        model: 'FMC130',
        unit_id: null,
      });

      const sync = await pool.query<{
        device_id: string;
        status: string;
        attempts: number;
      }>(
        `SELECT device_id, status, attempts FROM device_traccar_sync WHERE device_id = ANY($1::uuid[])`,
        [[fmc130Device.id, fmc003Device.id, fmc130Refaccion.id]],
      );
      expect(sync.rows).toHaveLength(3);
      expect(sync.rows.every((entry) => entry.status === 'pendiente' && entry.attempts === 0)).toBe(
        true,
      );
      const rejectedIds = batch.rows
        .filter((entry) => entry.status === 'rechazada')
        .map((entry) => entry.deviceId)
        .filter((value): value is string => value !== null);
      expect(rejectedIds).toEqual([]);

      const links = await pool.query<{ device_id: string; unit_id: string }>(
        `SELECT device_id, unit_id FROM device_links
          WHERE device_id = ANY($1::uuid[]) ORDER BY unit_id`,
        [[fmc130Device.id, fmc003Device.id, fmc130Refaccion.id]],
      );
      expect(links.rows).toEqual(
        expect.arrayContaining([
          { device_id: fmc130Device.id, unit_id: unit1.id },
          { device_id: fmc003Device.id, unit_id: unit2.id },
        ]),
      );
      expect(links.rows).toHaveLength(2);

      const intakeRows = await pool.query<{
        row_index: number;
        model: string | null;
        status: string;
        device_id: string | null;
      }>(
        `SELECT row_index, model, status, device_id
           FROM device_intake_rows
          WHERE batch_id = $1
          ORDER BY row_index`,
        [batch.batchId],
      );
      expect(intakeRows.rows.slice(0, 3).map((entry) => entry.model)).toEqual([
        'FMC130',
        'FMC003',
        'FMC130',
      ]);
      for (const entry of intakeRows.rows.filter((item) => item.status === 'rechazada')) {
        expect(entry.model).toBeNull();
        expect(entry.device_id).toBeNull();
      }

      const verificationAttempt = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${fmc130Refaccion.id}/verification`,
        cookies: supervisorAuth(),
      });
      expect(verificationAttempt.statusCode, verificationAttempt.body).toBe(200);
      expect((verificationAttempt.json() as DeviceVerification).eligible).toBe(false);
    });

    it('exposes model and dynamic photos, rejects wrong photo kind and enforces model on read/verification', async () => {
      for (const cookies of [supervisorAuth(), ownerAuth()]) {
        const inventory = await app.inject({
          method: 'GET',
          url: '/api/v1/devices',
          cookies,
        });
        expect(inventory.statusCode, inventory.body).toBe(200);
        const items = (inventory.json() as DeviceInventoryResponse).items;
        const item130 = items.find((entry) => entry.id === fmc130Device.id)!;
        const item003 = items.find((entry) => entry.id === fmc003Device.id)!;
        expect(item130.model).toBe('FMC130');
        expect(Object.keys(item130.photos).sort()).toEqual(['fusible', 'montaje']);
        expect(item003.model).toBe('FMC003');
        expect(Object.keys(item003.photos).sort()).toEqual(['conexion_obd', 'montaje']);
        const detail003 = await app.inject({
          method: 'GET',
          url: `/api/v1/devices/${fmc003Device.id}`,
          cookies,
        });
        expect(detail003.statusCode, detail003.body).toBe(200);
        const detailBody = detail003.json() as DeviceDetail;
        expect(detailBody.model).toBe('FMC003');
        expect(Object.keys(detailBody.photos).sort()).toEqual(['conexion_obd', 'montaje']);
        expect(detailBody.posteriorCorrections).toEqual([]);
        const verification = await app.inject({
          method: 'GET',
          url: `/api/v1/devices/${fmc003Device.id}/verification`,
          cookies,
        });
        expect(verification.statusCode, verification.body).toBe(200);
        const verificationBody = verification.json() as DeviceVerification;
        expect(verificationBody.device.model).toBe('FMC003');
        expect(Object.keys(verificationBody.device.photos).sort()).toEqual([
          'conexion_obd',
          'montaje',
        ]);
        expect(verificationBody.steps).toHaveLength(5);
      }
      for (const cookies of [vendorAuth(), adminAuth()]) {
        for (const url of [
          '/api/v1/devices',
          `/api/v1/devices/${fmc003Device.id}`,
          `/api/v1/devices/${fmc003Device.id}/verification`,
        ]) {
          const forbidden = await app.inject({ method: 'GET', url, cookies });
          expect(forbidden.statusCode).toBe(403);
          expect(forbidden.json().code).toBe('FORBIDDEN');
        }
      }

      const wrong003 = await uploadPhoto(
        fmc003Device.id,
        'fusible',
        JPEG,
        'image/jpeg',
      );
      expect(wrong003.statusCode).toBe(409);
      expect(wrong003.json().code).toBe('DEVICE_PHOTO_KIND_NOT_FOR_MODEL');
      const wrong003Get = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${fmc003Device.id}/photos/fusible`,
        cookies: ownerAuth(),
      });
      expect(wrong003Get.statusCode).toBe(409);
      expect(wrong003Get.json().code).toBe('DEVICE_PHOTO_KIND_NOT_FOR_MODEL');

      const wrong130 = await uploadPhoto(
        fmc130Device.id,
        'conexion_obd',
        JPEG,
        'image/jpeg',
      );
      expect(wrong130.statusCode).toBe(409);
      expect(wrong130.json().code).toBe('DEVICE_PHOTO_KIND_NOT_FOR_MODEL');
      const wrong130Get = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${fmc130Device.id}/photos/conexion_obd`,
        cookies: ownerAuth(),
      });
      expect(wrong130Get.statusCode).toBe(409);
      expect(wrong130Get.json().code).toBe('DEVICE_PHOTO_KIND_NOT_FOR_MODEL');

      const put003 = await uploadPhoto(
        fmc003Device.id,
        'conexion_obd',
        JPEG,
        'image/jpeg',
      );
      expect(put003.statusCode, put003.body).toBe(200);
      expect(put003.json()).toMatchObject({ kind: 'conexion_obd', lockedAt: null });
      const get003 = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${fmc003Device.id}/photos/conexion_obd`,
        cookies: ownerAuth(),
      });
      expect(get003.statusCode).toBe(200);
      expect(get003.rawPayload.equals(JPEG)).toBe(true);

      // FMC130 sigue exigiendo montaje + fusible en fields.missing.
      await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${fmc130Device.id}/verification/start`,
        cookies: supervisorAuth(),
      });
      const sign130 = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${fmc130Device.id}/verification/sign`,
        cookies: supervisorAuth(),
      });
      expect(sign130.statusCode).toBe(409);
      expect(sign130.json().code).toBe('DEVICE_VERIFICATION_INCOMPLETE');
      expect(sign130.json().fields.missing).toEqual(
        expect.arrayContaining(['paso_3', 'foto_montaje', 'foto_fusible']),
      );
      expect(sign130.json().fields.missing).not.toContain('foto_conexion_obd');
    });

    it('verifies FMC003, blocks signature by voltage, locks model photos and records posterior corrections immutably', async () => {
      const started = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${fmc003Device.id}/verification/start`,
        cookies: supervisorAuth(),
      });
      expect(started.statusCode, started.body).toBe(200);
      const startedBody = started.json() as DeviceVerification;
      const startedAt = new Date(startedBody.draft!.startedAt);

      const previousAt = new Date(startedAt.getTime() - 30_000);
      const currentAt = new Date();
      await insertPoint({
        deviceId: fmc003Device.id,
        unitId: unit2.id,
        originTime: previousAt,
        ignition: false,
      });
      await insertPoint({
        deviceId: fmc003Device.id,
        unitId: unit2.id,
        originTime: currentAt,
        ignition: true,
      });
      await pool.query(
        `UPDATE devices SET last_seen_at = $2, last_point_at = $2 WHERE id = $1`,
        [fmc003Device.id, currentAt],
      );

      const evaluation = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${fmc003Device.id}/verification`,
        cookies: ownerAuth(),
      });
      expect(evaluation.statusCode, evaluation.body).toBe(200);
      const evaluationBody = evaluation.json() as DeviceVerification;
      expect(evaluationBody.steps.map((step) => step.step)).toEqual([1, 2, 3, 4, 5]);
      expect(evaluationBody.steps[0]!.status).toBe('aprobado');
      expect(evaluationBody.steps[1]!.status).toBe('aprobado');
      expect(evaluationBody.steps[2]!.status).toBe('pendiente');
      expect(evaluationBody.steps[3]!.status).toBe('aprobado');
      expect(evaluationBody.steps[4]!.status).toBe('aprobado');
      const rawEvaluation = JSON.stringify(evaluationBody);
      for (const forbidden of [
        'ignitionSource',
        'obdEnabled',
        'voltageThreshold',
        'obdEligible',
        'odometer',
      ]) {
        expect(rawEvaluation).not.toContain(forbidden);
      }

      const badReadings = await app.inject({
        method: 'PUT',
        url: `/api/v1/devices/${fmc003Device.id}/verification/readings`,
        cookies: supervisorAuth(),
        payload: {
          voltageOffV: 0,
          voltageOnV: 12.6,
          voltageOffSource: 'sitio',
          voltageOnSource: 'sitio',
          firmware: '03.27.07.Rev.00',
          firmwareSource: 'sitio',
        },
      });
      expect(badReadings.statusCode, badReadings.body).toBe(200);
      const badBody = badReadings.json() as DeviceVerification;
      expect(badBody.steps[2]!.status).toBe('fallido');
      expect(badBody.steps[2]!.probableCause).toBe(
        'Voltaje en 0 o fuera de rango: conector OBD-II flojo o desconectado; puerto sin alimentación.',
      );

      // Limpia la foto conexion_obd subida en la prueba anterior (aún sin firmar)
      // para comprobar los faltantes reales por modelo antes de subir ambas.
      await pool.query(
        `DELETE FROM device_installation_photos WHERE device_id = $1 AND locked_at IS NULL`,
        [fmc003Device.id],
      );
      const montaje = await uploadPhoto(fmc003Device.id, 'montaje', PNG, 'image/png');
      expect(montaje.statusCode, montaje.body).toBe(200);
      const missingConexion = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${fmc003Device.id}/verification/sign`,
        cookies: supervisorAuth(),
      });
      expect(missingConexion.statusCode).toBe(409);
      expect(missingConexion.json().code).toBe('DEVICE_VERIFICATION_INCOMPLETE');
      expect(missingConexion.json().fields.missing).toEqual(['paso_3', 'foto_conexion_obd']);
      expect(missingConexion.json().fields.missing).not.toContain('foto_fusible');

      const wrongTypeConexion = await uploadPhoto(
        fmc003Device.id,
        'conexion_obd',
        JPEG,
        'image/gif',
      );
      expect(wrongTypeConexion.statusCode).toBe(415);
      expect(wrongTypeConexion.json().code).toBe('DEVICE_PHOTO_UNSUPPORTED_TYPE');
      const tooLargeConexion = await uploadPhoto(
        fmc003Device.id,
        'conexion_obd',
        Buffer.alloc(DEVICE_PHOTO_MAX_BYTES + 1, 1),
        'image/jpeg',
      );
      expect(tooLargeConexion.statusCode).toBe(413);
      expect(tooLargeConexion.json().code).toBe('DEVICE_PHOTO_TOO_LARGE');

      const conexion = await uploadPhoto(
        fmc003Device.id,
        'conexion_obd',
        JPEG,
        'image/jpeg',
      );
      expect(conexion.statusCode, conexion.body).toBe(200);

      const blockedByVoltage = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${fmc003Device.id}/verification/sign`,
        cookies: supervisorAuth(),
      });
      expect(blockedByVoltage.statusCode).toBe(409);
      expect(blockedByVoltage.json().code).toBe('DEVICE_VERIFICATION_INCOMPLETE');
      expect(blockedByVoltage.json().fields.missing).toEqual(['paso_3']);

      const goodReadings = await app.inject({
        method: 'PUT',
        url: `/api/v1/devices/${fmc003Device.id}/verification/readings`,
        cookies: supervisorAuth(),
        payload: {
          voltageOffV: 12.6,
          voltageOnV: 14.2,
          voltageOffSource: 'sitio',
          voltageOnSource: 'sitio',
          firmware: '03.27.07.Rev.00',
          firmwareSource: 'sitio',
        },
      });
      expect(goodReadings.statusCode, goodReadings.body).toBe(200);
      expect((goodReadings.json() as DeviceVerification).steps[2]!.status).toBe('aprobado');

      const signed = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${fmc003Device.id}/verification/sign`,
        cookies: supervisorAuth(),
      });
      expect(signed.statusCode, signed.body).toBe(200);
      const signedBody = signed.json() as DeviceVerification;
      expect(signedBody.status).toBe('pendiente_revision');
      expect(signedBody.installation!.stepEvaluation).toHaveLength(5);
      expect(signedBody.installation!.stepEvaluation.every((step) => step.status === 'aprobado')).toBe(
        true,
      );
      expect(signedBody.installation!.photos.montaje?.lockedAt).toBeTruthy();
      expect(signedBody.installation!.photos.conexion_obd?.lockedAt).toBeTruthy();
      expect('fusible' in signedBody.installation!.photos).toBe(false);

      const signAgain = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${fmc003Device.id}/verification/sign`,
        cookies: supervisorAuth(),
      });
      expect(signAgain.statusCode).toBe(409);
      expect(signAgain.json().code).toBe('DEVICE_INSTALLATION_ALREADY_SIGNED');

      const replaceLocked = await uploadPhoto(
        fmc003Device.id,
        'conexion_obd',
        PNG,
        'image/png',
      );
      expect(replaceLocked.statusCode).toBe(409);
      expect(replaceLocked.json().code).toBe('DEVICE_PHOTO_LOCKED');
      await expect(
        pool.query(
          `UPDATE device_installation_photos SET content = $2 WHERE device_id = $1 AND kind = 'conexion_obd'`,
          [fmc003Device.id, PNG],
        ),
      ).rejects.toThrow(/inmutable/i);
      await expect(
        pool.query(
          `DELETE FROM device_installation_photos WHERE device_id = $1 AND kind = 'montaje'`,
          [fmc003Device.id],
        ),
      ).rejects.toThrow(/inmutable/i);

      const review = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${fmc003Device.id}/verification/review`,
        cookies: supervisorAuth(),
        payload: { reviewedByName: 'Revisora Dos', result: 'sin_defectos', defects: [] },
      });
      expect(review.statusCode, review.body).toBe(200);
      expect((review.json() as DeviceVerification).status).toBe('verificada');

      const beforeCorrection = await pool.query<{ row: string }>(
        `SELECT row_to_json(i)::text AS row FROM device_installations i WHERE device_id = $1`,
        [fmc003Device.id],
      );
      const reviewBefore = await pool.query<{ row: string }>(
        `SELECT row_to_json(r)::text AS row FROM device_reviews r WHERE device_id = $1`,
        [fmc003Device.id],
      );
      const photosBefore = await pool.query<{ row: string }>(
        `SELECT row_to_json(p)::text AS row FROM device_installation_photos p WHERE device_id = $1 ORDER BY kind`,
        [fmc003Device.id],
      );
      const gateBefore = (
        await app.inject({
          method: 'GET',
          url: '/api/v1/devices/gate',
          cookies: supervisorAuth(),
        })
      ).json() as DeviceGateResponse;

      const correction = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${fmc003Device.id}/verification/corrections`,
        cookies: supervisorAuth(),
        payload: {
          description: 'Conector OBD-II sin sujetar',
          correction: 'Se aseguró el conector y se sujetó el cable cada 25 cm',
        },
      });
      expect(correction.statusCode, correction.body).toBe(200);
      const correctionBody = correction.json() as DeviceVerification;
      const posterior = correctionBody.review!.defects.find(
        (defect) => defect.phase === 'posterior',
      )!;
      expect(posterior).toMatchObject({
        phase: 'posterior',
        status: 'corregido',
        description: 'Conector OBD-II sin sujetar',
        correction: 'Se aseguró el conector y se sujetó el cable cada 25 cm',
        recordedBy: { id: supervisor.userId, fullName: 'Sofía FMC003' },
        correctedBy: { id: supervisor.userId, fullName: 'Sofía FMC003' },
      });
      expect(posterior.recordedAt).toBeTruthy();
      expect(posterior.correctedAt).toBeTruthy();
      expect(correctionBody.installation).toEqual(signedBody.installation);

      const afterCorrection = await pool.query<{ row: string }>(
        `SELECT row_to_json(i)::text AS row FROM device_installations i WHERE device_id = $1`,
        [fmc003Device.id],
      );
      const reviewAfter = await pool.query<{ row: string }>(
        `SELECT row_to_json(r)::text AS row FROM device_reviews r WHERE device_id = $1`,
        [fmc003Device.id],
      );
      const photosAfter = await pool.query<{ row: string }>(
        `SELECT row_to_json(p)::text AS row FROM device_installation_photos p WHERE device_id = $1 ORDER BY kind`,
        [fmc003Device.id],
      );
      expect(afterCorrection.rows).toEqual(beforeCorrection.rows);
      expect(reviewAfter.rows).toEqual(reviewBefore.rows);
      expect(photosAfter.rows).toEqual(photosBefore.rows);
      const reviewCount = await pool.query<{ count: string }>(
        `SELECT count(*) AS count FROM device_reviews WHERE device_id = $1`,
        [fmc003Device.id],
      );
      expect(Number(reviewCount.rows[0]!.count)).toBe(1);

      const gateAfter = (
        await app.inject({
          method: 'GET',
          url: '/api/v1/devices/gate',
          cookies: supervisorAuth(),
        })
      ).json() as DeviceGateResponse;
      expect(gateAfter.signals.installationDefects).toEqual(
        gateBefore.signals.installationDefects,
      );

      const detail = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${fmc003Device.id}`,
        cookies: ownerAuth(),
      });
      expect(detail.statusCode, detail.body).toBe(200);
      const detailBody = detail.json() as DeviceDetail;
      expect(detailBody.posteriorCorrections).toHaveLength(1);
      expect(detailBody.posteriorCorrections[0]).toMatchObject({
        description: 'Conector OBD-II sin sujetar',
        status: 'corregido',
      });
    });

    it('keeps cohort, defect signal and fixture exports FMC130-only without a fourth indicator', async () => {
      // Revisión del mismo día en FMC130 (unit1) para medir la señal de defectos.
      const installationRes = await pool.query<{ id: string }>(
        `UPDATE device_installations
            SET voltage_off_v = 12.6,
                voltage_on_v = 14.2,
                voltage_off_source = 'sitio',
                voltage_on_source = 'sitio',
                firmware = '03.27.07.Rev.00',
                firmware_source = 'sitio',
                readings_recorded_by = $2,
                readings_recorded_at = now(),
                step_evaluation = '[]'::jsonb,
                signed_by = $2,
                signer_name = 'Sofía FMC003',
                signed_at = now(),
                local_date = $3::date
          WHERE device_id = $1
          RETURNING id`,
        [fmc130Device.id, supervisor.userId, getTodayInTimezone(TZ, new Date())],
      );
      const installationId = installationRes.rows[0]!.id;
      const reviewRes = await pool.query<{ id: string }>(
        `INSERT INTO device_reviews (
           installation_id, device_id, reviewed_by_name, recorded_by, result,
           review_snapshot, signed_at, local_date
         ) VALUES ($1, $2, 'Revisora Dos', $3, 'con_defectos', '{}'::jsonb, now(), $4::date)
         RETURNING id`,
        [
          installationId,
          fmc130Device.id,
          supervisor.userId,
          getTodayInTimezone(TZ, new Date()),
        ],
      );
      await pool.query(
        `INSERT INTO device_review_defects (
           installation_id, review_id, phase, description, correction, status,
           recorded_by, recorded_at, corrected_by, corrected_at
         ) VALUES ($1, $2, 'revision_dia', 'Cable suelto', 'Cable fijado', 'corregido',
                   $3, now(), $3, now())`,
        [installationId, reviewRes.rows[0]!.id, supervisor.userId],
      );

      let gate = (
        await app.inject({
          method: 'GET',
          url: '/api/v1/devices/gate',
          cookies: supervisorAuth(),
        })
      ).json() as DeviceGateResponse;
      expect(Object.keys(gate.signals).sort()).toEqual([
        'continuity',
        'installationDefects',
        'reportingUnits',
      ]);
      expect(gate.signals.reportingUnits.targetUnits).toBe(10);
      expect(gate.signals.reportingUnits.denominator).toBe(10);
      expect(gate.signals.reportingUnits.cohortUnits).toBe(1);
      expect(gate.signals.installationDefects).toMatchObject({
        reviewedUnits: 1,
        correctedUnits: 1,
      });

      const posterior = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${fmc130Device.id}/verification/corrections`,
        cookies: supervisorAuth(),
        payload: { description: 'Posterior', correction: 'Aplicada' },
      });
      expect(posterior.statusCode, posterior.body).toBe(200);
      gate = (
        await app.inject({
          method: 'GET',
          url: '/api/v1/devices/gate',
          cookies: supervisorAuth(),
        })
      ).json() as DeviceGateResponse;
      expect(gate.signals.installationDefects).toMatchObject({
        reviewedUnits: 1,
        correctedUnits: 1,
      });
      const detail130 = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${fmc130Device.id}`,
        cookies: ownerAuth(),
      });
      expect(detail130.statusCode, detail130.body).toBe(200);
      const detail130Body = detail130.json() as DeviceDetail;
      expect(detail130Body.posteriorCorrections).toHaveLength(1);
      expect(detail130Body.posteriorCorrections![0]).toMatchObject({
        phase: 'posterior',
        description: 'Posterior',
      });

      const today = getTodayInTimezone(TZ, new Date());
      const startedAt = new Date(Date.now() - 2 * 60 * 60_000);
      const closedAt = new Date(Date.now() - 60 * 60_000);
      const fmc130Trip = await insertTrip({
        unitId: unit1.id,
        status: 'cerrado',
        operationalDate: today,
        startedAt,
        closedAt,
      });
      const fmc003Trip = await insertTrip({
        unitId: unit2.id,
        status: 'cerrado',
        operationalDate: today,
        startedAt,
        closedAt,
      });

      const eligible = await app.inject({
        method: 'GET',
        url: '/api/v1/devices/gate/eligible-trips',
        cookies: supervisorAuth(),
      });
      expect(eligible.statusCode, eligible.body).toBe(200);
      const eligibleIds = (eligible.json() as DeviceEligibleTripsResponse).items.map(
        (item) => item.tripId,
      );
      expect(eligibleIds).toContain(fmc130Trip);
      expect(eligibleIds).not.toContain(fmc003Trip);

      const export003 = await app.inject({
        method: 'POST',
        url: '/api/v1/devices/gate/fixtures',
        cookies: supervisorAuth(),
        payload: { tripId: fmc003Trip },
      });
      expect(export003.statusCode).toBe(409);
      expect(export003.json().code).toBe('DEVICE_TRIP_NOT_ELIGIBLE');
    });

    it('migration 202612250001 is reversible, backfills FMC130 and enforces CHECK constraints', async () => {
      const legacy = await pool.query<{ id: string; model: string }>(
        `INSERT INTO devices (imei, is_active) VALUES ($1, true) RETURNING id, model`,
        [nextImei()],
      );
      expect(legacy.rows[0]!.model).toBe('FMC130');
      await expect(
        pool.query(
          `INSERT INTO devices (imei, is_active, model) VALUES ($1, true, 'FMC999')`,
          [nextImei()],
        ),
      ).rejects.toThrow(/devices_model_ck/);
      await expect(
        pool.query(`UPDATE devices SET model = 'FMC999' WHERE id = $1`, [legacy.rows[0]!.id]),
      ).rejects.toThrow(/devices_model_ck/);

      const migration = await fs.readFile(
        path.resolve(
          import.meta.dirname,
          '../../../../infra/migrations/202612250001_dispositivos_fmc003.sql',
        ),
        'utf8',
      );
      const beforeDownPhoto = await pool.query<{ count: string }>(
        `SELECT count(*) AS count FROM device_installation_photos WHERE kind = 'conexion_obd'`,
      );
      expect(Number(beforeDownPhoto.rows[0]!.count)).toBeGreaterThan(0);

      await pool.query(extractMigrationSection(migration, 'down'));
      const downColumns = await pool.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
          WHERE table_schema = 'public'
            AND ((table_name = 'devices' AND column_name = 'model')
              OR (table_name = 'device_intake_rows' AND column_name = 'model'))`,
      );
      expect(downColumns.rows).toHaveLength(0);
      const survivingPhoto = await pool.query<{ count: string }>(
        `SELECT count(*) AS count FROM device_installation_photos WHERE kind = 'conexion_obd'`,
      );
      expect(Number(survivingPhoto.rows[0]!.count)).toBe(
        Number(beforeDownPhoto.rows[0]!.count),
      );

      await pool.query(extractMigrationSection(migration, 'up'));
      const upColumns = await pool.query<{ table_name: string; column_name: string }>(
        `SELECT table_name, column_name FROM information_schema.columns
          WHERE table_schema = 'public'
            AND ((table_name = 'devices' AND column_name = 'model')
              OR (table_name = 'device_intake_rows' AND column_name = 'model'))
          ORDER BY table_name`,
      );
      expect(upColumns.rows).toEqual([
        { table_name: 'device_intake_rows', column_name: 'model' },
        { table_name: 'devices', column_name: 'model' },
      ]);
      const backfilled = await pool.query<{ id: string; model: string }>(
        `SELECT id, model FROM devices WHERE id = $1`,
        [legacy.rows[0]!.id],
      );
      expect(backfilled.rows[0]!.model).toBe('FMC130');
      const restoredPhoto = await pool.query<{ count: string }>(
        `SELECT count(*) AS count FROM device_installation_photos WHERE kind = 'conexion_obd'`,
      );
      expect(Number(restoredPhoto.rows[0]!.count)).toBe(
        Number(beforeDownPhoto.rows[0]!.count),
      );
      await expect(
        pool.query(
          `INSERT INTO device_installation_photos (
             device_id, unit_id, installation_id, kind, media_type, byte_size, sha256, content, uploaded_by
           ) VALUES ($1, $2, (SELECT id FROM device_installations WHERE device_id = $1 LIMIT 1),
                     'otra', 'image/png', 1, $3, $4, $5)`,
          [
            fmc130Device.id,
            unit1.id,
            crypto.createHash('sha256').update('x').digest(),
            Buffer.from('x'),
            supervisor.userId,
          ],
        ),
      ).rejects.toThrow(/kind/i);
      expect(DEVICE_PHOTO_MAX_BYTES).toBe(10485760);
    });
  },
);
