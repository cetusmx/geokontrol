import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import type {
  DeviceDetail,
  DeviceIntakeBatchResult,
  DeviceInventoryResponse,
} from '@geokontrol/core';
import { SESSION_COOKIE_NAME } from '../../src/auth/session.js';
import {
  TEST_DB_URL,
  createIntegrationEnvironment,
  createOperator,
  createSessionUser,
  createTrip,
  type IntegrationEnvironment,
} from '../support/index.js';

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration suite — E07-S1 Dispositivos: alta por lote, vínculo y repuesto',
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
    let unitInactive: { id: string; code: string };
    let unitFree: { id: string; code: string };
    let batch: DeviceIntakeBatchResult;
    let deviceLinkedId: string;
    let deviceRefaccionId: string;
    let deviceManualId: string;
    let imeiSeed = 360000000000000n;
    let iccidSeed = 0;

    function nextImei(): string {
      imeiSeed += 1n;
      return imeiSeed.toString();
    }

    function nextIccid(): string {
      iccidSeed += 1;
      return `89521400000000${String(iccidSeed).padStart(5, '0')}`;
    }

    function validRow(overrides: Record<string, unknown> = {}) {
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

    async function createUnit(code: string, plate: string, active = true) {
      const res = await pool.query<{ id: string; code: string }>(
        `INSERT INTO units (code, plate, is_active) VALUES ($1, $2, $3) RETURNING id, code`,
        [code, plate, active],
      );
      return res.rows[0]!;
    }

    beforeAll(async () => {
      env = await createIntegrationEnvironment();
      pool = env.pool;
      app = env.app;
      supervisor = await createSessionUser(pool, {
        username: 's.e07',
        fullName: 'Sofía Dispositivos',
        role: 'supervisor',
        password: 'Dispositivos123!',
      });
      owner = await createSessionUser(pool, {
        username: 'd.e07',
        fullName: 'Dueño Dispositivos',
        role: 'dueno',
        password: 'Dispositivos123!',
      });
      vendor = await createSessionUser(pool, {
        username: 'v.e07',
        fullName: 'Vendedor Dispositivos',
        role: 'vendedor',
        password: 'Dispositivos123!',
      });
      admin = await createSessionUser(pool, {
        username: 'a.e07',
        fullName: 'Admin Dispositivos',
        role: 'administrador',
        password: 'Dispositivos123!',
      });
      unit1 = await createUnit('E07-U1', 'PL-101');
      unit2 = await createUnit('E07-U2', 'PL-102');
      unitFree = await createUnit('E07-U3', 'PL-103');
      unitInactive = await createUnit('E07-UX', 'PL-999', false);
    }, 120_000);

    afterAll(async () => {
      await env?.close();
    }, 30_000);

    const supervisorAuth = () => ({ [SESSION_COOKIE_NAME]: supervisor.cookie });
    const ownerAuth = () => ({ [SESSION_COOKIE_NAME]: owner.cookie });
    const vendorAuth = () => ({ [SESSION_COOKIE_NAME]: vendor.cookie });
    const adminAuth = () => ({ [SESSION_COOKIE_NAME]: admin.cookie });

    it('enforces E07 roles and keeps deployment isolation without company columns or fixed-column changes', async () => {
      const supervisorGet = await app.inject({
        method: 'GET',
        url: '/api/v1/devices',
        cookies: supervisorAuth(),
      });
      expect(supervisorGet.statusCode, supervisorGet.body).toBe(200);

      const ownerGet = await app.inject({
        method: 'GET',
        url: '/api/v1/devices',
        cookies: ownerAuth(),
      });
      expect(ownerGet.statusCode, ownerGet.body).toBe(200);

      for (const cookies of [vendorAuth(), adminAuth()]) {
        const forbidden = await app.inject({
          method: 'GET',
          url: '/api/v1/devices',
          cookies,
        });
        expect(forbidden.statusCode).toBe(403);
        expect(forbidden.json().code).toBe('FORBIDDEN');
      }

      const missing = await app.inject({
        method: 'GET',
        url: '/api/v1/devices/00000000-0000-7000-8000-000000000099',
        cookies: supervisorAuth(),
      });
      expect(missing.statusCode).toBe(404);
      expect(missing.json().code).toBe('DEVICE_NOT_FOUND');

      const ownerMissing = await app.inject({
        method: 'GET',
        url: '/api/v1/devices/00000000-0000-7000-8000-000000000099',
        cookies: ownerAuth(),
      });
      expect(ownerMissing.statusCode).toBe(404);
      for (const cookies of [vendorAuth(), adminAuth()]) {
        const detailForbidden = await app.inject({
          method: 'GET',
          url: '/api/v1/devices/00000000-0000-7000-8000-000000000099',
          cookies,
        });
        expect(detailForbidden.statusCode).toBe(403);
        const writeForbidden = await app.inject({
          method: 'POST',
          url: '/api/v1/devices/00000000-0000-7000-8000-000000000099/link',
          cookies,
          payload: { unitId: '00000000-0000-7000-8000-000000000098', confirm: true },
        });
        expect(writeForbidden.statusCode).toBe(403);
      }

      const ownerWrite = await app.inject({
        method: 'POST',
        url: '/api/v1/devices/intake-batches',
        cookies: ownerAuth(),
        payload: { rows: [validRow()] },
      });
      expect(ownerWrite.statusCode).toBe(403);
      expect(ownerWrite.json().code).toBe('FORBIDDEN');

      for (const cookies of [vendorAuth(), adminAuth()]) {
        const write = await app.inject({
          method: 'POST',
          url: '/api/v1/devices/intake-batches',
          cookies,
          payload: { rows: [validRow()] },
        });
        expect(write.statusCode).toBe(403);
        expect(write.json().code).toBe('FORBIDDEN');
      }

      const columns = await pool.query<{ table_name: string; column_name: string }>(
        `SELECT table_name, column_name
           FROM information_schema.columns
          WHERE table_schema = 'public'
            AND (table_name = 'devices' OR table_name LIKE 'device_%')
            AND (column_name ILIKE '%empresa%' OR column_name ILIKE '%company%')`,
      );
      expect(columns.rows).toHaveLength(0);

      const fixed = await pool.query<{
        column_name: string;
        data_type: string;
        is_nullable: string;
      }>(
        `SELECT column_name, data_type, is_nullable
           FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'devices'
            AND column_name IN ('imei', 'unit_id', 'is_active', 'last_seen_at', 'last_point_at')
          ORDER BY column_name`,
      );
      expect(fixed.rows).toEqual([
        { column_name: 'imei', data_type: 'text', is_nullable: 'NO' },
        { column_name: 'is_active', data_type: 'boolean', is_nullable: 'NO' },
        { column_name: 'last_point_at', data_type: 'timestamp with time zone', is_nullable: 'YES' },
        { column_name: 'last_seen_at', data_type: 'timestamp with time zone', is_nullable: 'YES' },
        { column_name: 'unit_id', data_type: 'uuid', is_nullable: 'YES' },
      ]);
    });

    it('processes a mixed intake batch partially with per-row reasons, manual exception audit and refacción', async () => {
      const row0 = validRow({ unitId: unit1.id });
      const row1 = validRow();
      const row2 = validRow({
        imeiCaptureSource: 'manual',
        iccidCaptureSource: 'manual',
        manualConfirmation: true,
      });
      const row3 = validRow({
        imeiCaptureSource: 'manual',
        manualConfirmation: false,
      });
      const row4 = validRow({ imei: '123' });
      const row5 = validRow({ iccid: '123' });
      const row6 = validRow({ variantConfirmed: 'otra', firmware: '03.27.07.Rev.00' });
      const row7 = validRow({ variantConfirmed: null });
      const row8 = validRow({ labelConfirmed: false });
      const row9 = validRow({ firmware: null });
      const row10 = validRow({ simStatus: null });
      const row11 = validRow({ unitId: unitInactive.id });
      const row12 = validRow({ unitId: unit1.id });
      const row13 = validRow({
        imei: row0.imei,
        iccid: row0.iccid,
        unitId: unit1.id,
      });
      const row14 = validRow({
        imei: row0.imei,
        iccid: row0.iccid,
        unitId: unit2.id,
      });
      const row15 = validRow({ iccid: row0.iccid });

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/devices/intake-batches',
        cookies: supervisorAuth(),
        payload: {
          rows: [
            row0,
            row1,
            row2,
            row3,
            row4,
            row5,
            row6,
            row7,
            row8,
            row9,
            row10,
            row11,
            row12,
            row13,
            row14,
            row15,
          ],
        },
      });
      expect(res.statusCode, res.body).toBe(200);
      batch = res.json() as DeviceIntakeBatchResult;
      expect(batch.actor).toEqual({ id: supervisor.userId, fullName: 'Sofía Dispositivos' });
      expect(batch.counts).toEqual({ accepted: 3, rejected: 12, existing: 1 });
      expect(batch.rows).toHaveLength(16);

      expect(batch.rows[0]).toMatchObject({
        status: 'aceptada',
        reasonCode: null,
        manualException: false,
        capture: { imei: 'escaneo', iccid: 'escaneo' },
        unit: { id: unit1.id, code: 'E07-U1', isActive: true },
      });
      expect(batch.rows[1]).toMatchObject({
        status: 'aceptada',
        manualException: false,
        unit: null,
      });
      expect(batch.rows[2]).toMatchObject({
        status: 'aceptada',
        manualException: true,
        capture: { imei: 'manual', iccid: 'manual' },
      });
      expect(batch.rows[3]).toMatchObject({
        status: 'rechazada',
        reasonCode: 'MANUAL_CAPTURE_UNCONFIRMED',
        reasonText: 'Captura manual sin confirmación explícita.',
        deviceId: null,
        manualException: true,
      });
      expect(batch.rows[4]).toMatchObject({ status: 'rechazada', reasonCode: 'IMEI_INVALID' });
      expect(batch.rows[5]).toMatchObject({ status: 'rechazada', reasonCode: 'ICCID_INVALID' });
      expect(batch.rows[6]).toMatchObject({ status: 'rechazada', reasonCode: 'VARIANT_NOT_MCIB0' });
      expect(batch.rows[7]).toMatchObject({ status: 'rechazada', reasonCode: 'VARIANT_NOT_CONFIRMED' });
      expect(batch.rows[8]).toMatchObject({ status: 'rechazada', reasonCode: 'LABEL_NOT_CONFIRMED' });
      expect(batch.rows[9]).toMatchObject({ status: 'rechazada', reasonCode: 'FIRMWARE_REQUIRED' });
      expect(batch.rows[10]).toMatchObject({ status: 'rechazada', reasonCode: 'SIM_STATUS_REQUIRED' });
      expect(batch.rows[11]).toMatchObject({ status: 'rechazada', reasonCode: 'UNIT_NOT_ACTIVE' });
      expect(batch.rows[12]).toMatchObject({ status: 'rechazada', reasonCode: 'UNIT_ALREADY_LINKED' });
      expect(batch.rows[13]).toMatchObject({
        status: 'existente',
        reasonCode: 'DEVICE_ALREADY_ACTIVE_IN_UNIT',
        deviceId: batch.rows[0]!.deviceId,
      });
      expect(batch.rows[13]!.reasonText).toContain('E07-U1');
      expect(batch.rows[14]).toMatchObject({ status: 'rechazada', reasonCode: 'IMEI_DUPLICATE' });
      expect(batch.rows[15]).toMatchObject({ status: 'rechazada', reasonCode: 'ICCID_DUPLICATE' });
      expect(batch.rows.filter((row) => row.status === 'rechazada').every((row) => row.deviceId === null)).toBe(true);
      expect(batch.rows[0]!.deviceId).toBeTruthy();
      expect(batch.rows[1]!.deviceId).toBeTruthy();
      expect(batch.rows[2]!.deviceId).toBeTruthy();
      deviceLinkedId = batch.rows[0]!.deviceId!;
      deviceRefaccionId = batch.rows[1]!.deviceId!;
      deviceManualId = batch.rows[2]!.deviceId!;

      const devices = await pool.query<{
        id: string;
        imei: string;
        iccid: string;
        variant: string;
        firmware: string;
        sim_status: string;
        unit_id: string | null;
        is_active: boolean;
        imei_capture_source: string;
        iccid_capture_source: string;
        manual_exception: boolean;
        manual_exception_confirmed_at: Date | null;
        label_confirmed: boolean;
        registered_by: string;
      }>(
        `SELECT id, imei, iccid, variant, firmware, sim_status, unit_id, is_active,
                imei_capture_source, iccid_capture_source, manual_exception,
                manual_exception_confirmed_at, label_confirmed, registered_by
           FROM devices
          WHERE id = ANY($1::uuid[])
          ORDER BY id`,
        [[deviceLinkedId, deviceRefaccionId, deviceManualId]],
      );
      expect(devices.rows).toHaveLength(3);
      const linked = devices.rows.find((row) => row.id === deviceLinkedId)!;
      expect(linked).toMatchObject({
        imei: row0.imei,
        iccid: row0.iccid,
        variant: 'MCIB0',
        firmware: '03.27.07.Rev.00',
        sim_status: 'activa',
        unit_id: unit1.id,
        is_active: true,
        imei_capture_source: 'escaneo',
        iccid_capture_source: 'escaneo',
        manual_exception: false,
        manual_exception_confirmed_at: null,
        label_confirmed: true,
        registered_by: supervisor.userId,
      });
      const refaccion = devices.rows.find((row) => row.id === deviceRefaccionId)!;
      expect(refaccion.unit_id).toBeNull();
      const manual = devices.rows.find((row) => row.id === deviceManualId)!;
      expect(manual.manual_exception).toBe(true);
      expect(manual.manual_exception_confirmed_at).toBeInstanceOf(Date);
      expect(manual.imei_capture_source).toBe('manual');
      expect(manual.iccid_capture_source).toBe('manual');

      const links = await pool.query<{
        device_id: string;
        unit_id: string;
        linked_by: string;
        unlinked_at: Date | null;
      }>(`SELECT device_id, unit_id, linked_by, unlinked_at FROM device_links`);
      expect(links.rows).toEqual([
        {
          device_id: deviceLinkedId,
          unit_id: unit1.id,
          linked_by: supervisor.userId,
          unlinked_at: null,
        },
      ]);

      const fwChanges = await pool.query<{
        device_id: string;
        previous_firmware: string | null;
        new_firmware: string;
        reason: string;
        actor_id: string;
      }>(
        `SELECT device_id, previous_firmware, new_firmware, reason, actor_id
           FROM device_firmware_changes
          WHERE device_id = $1`,
        [deviceLinkedId],
      );
      expect(fwChanges.rows).toEqual([
        {
          device_id: deviceLinkedId,
          previous_firmware: null,
          new_firmware: '03.27.07.Rev.00',
          reason: 'Alta por lote',
          actor_id: supervisor.userId,
        },
      ]);
      const simChanges = await pool.query<{
        device_id: string;
        previous_sim_status: string | null;
        new_sim_status: string;
        actor_id: string;
      }>(
        `SELECT device_id, previous_sim_status, new_sim_status, actor_id
           FROM device_sim_changes
          WHERE device_id = $1`,
        [deviceLinkedId],
      );
      expect(simChanges.rows).toEqual([
        {
          device_id: deviceLinkedId,
          previous_sim_status: null,
          new_sim_status: 'activa',
          actor_id: supervisor.userId,
        },
      ]);

      const batchRow = await pool.query<{
        row_count: number;
        accepted_count: number;
        rejected_count: number;
        existing_count: number;
        created_by: string;
      }>(
        `SELECT row_count, accepted_count, rejected_count, existing_count, created_by
           FROM device_intake_batches WHERE id = $1`,
        [batch.batchId],
      );
      expect(batchRow.rows[0]).toEqual({
        row_count: 16,
        accepted_count: 3,
        rejected_count: 12,
        existing_count: 1,
        created_by: supervisor.userId,
      });
      const intakeRows = await pool.query<{
        row_index: number;
        status: string;
        reason_code: string | null;
        reason_text: string | null;
        device_id: string | null;
        manual_confirmed: boolean;
        imei_capture_source: string;
        variant_confirmed: string | null;
        unit_id: string | null;
      }>(
        `SELECT row_index, status, reason_code, reason_text, device_id, manual_confirmed,
                imei_capture_source, variant_confirmed, unit_id
           FROM device_intake_rows
          WHERE batch_id = $1
          ORDER BY row_index`,
        [batch.batchId],
      );
      expect(intakeRows.rows).toHaveLength(16);
      expect(intakeRows.rows[3]).toMatchObject({
        row_index: 3,
        status: 'rechazada',
        reason_code: 'MANUAL_CAPTURE_UNCONFIRMED',
        device_id: null,
        manual_confirmed: false,
        imei_capture_source: 'manual',
      });
      expect(intakeRows.rows[6]).toMatchObject({
        row_index: 6,
        status: 'rechazada',
        variant_confirmed: 'otra',
      });
      expect(intakeRows.rows[11]).toMatchObject({
        row_index: 11,
        status: 'rechazada',
        reason_code: 'UNIT_NOT_ACTIVE',
        unit_id: unitInactive.id,
      });
      expect(intakeRows.rows[13]).toMatchObject({
        row_index: 13,
        status: 'existente',
        device_id: deviceLinkedId,
      });
      expect(intakeRows.rows.filter((row) => row.status === 'rechazada').every((row) => row.reason_text !== null && row.device_id === null)).toBe(true);

      const installations = await pool.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM device_installations`,
      );
      expect(installations.rows[0]!.total).toBe('0');

      const inventory = await app.inject({
        method: 'GET',
        url: '/api/v1/devices',
        cookies: ownerAuth(),
      });
      expect(inventory.statusCode, inventory.body).toBe(200);
      const list = inventory.json() as DeviceInventoryResponse;
      expect(list.total).toBe(3);
      expect(list.serverTime).toBeTruthy();
      expect(list.filters).toEqual({
        search: null,
        unitId: null,
        link: null,
        verification: null,
        status: null,
      });
      expect(list.items[0]).toMatchObject({
        id: deviceLinkedId,
        isActive: true,
        variant: 'MCIB0',
        unit: { id: unit1.id, code: 'E07-U1', plate: 'PL-101', isActive: true },
        verificationStatus: 'sin_verificar',
        photos: { montaje: null, fusible: null },
      });
      expect(list.items[0]!.link?.unit.id).toBe(unit1.id);
      expect(list.items[0]!.health).toMatchObject({
        lastSeenAt: null,
        lastSeenAgeSeconds: null,
        lastFixAt: null,
        lastFixAgeSeconds: null,
        voltageV: null,
        voltageInRange: null,
        ignition: null,
        speedKmh: null,
        firmware: '03.27.07.Rev.00',
        simStatus: 'activa',
      });
      expect(list.items[0]!.unitReporting).toBeNull();
      const refaccionItem = list.items.find((item) => item.id === deviceRefaccionId)!;
      expect(refaccionItem.unit).toBeNull();
      expect(refaccionItem.link).toBeNull();
      const manualItem = list.items.find((item) => item.id === deviceManualId)!;
      expect(manualItem.capture.manualException).toBe(true);

      const refacciones = await app.inject({
        method: 'GET',
        url: '/api/v1/devices?link=refaccion',
        cookies: supervisorAuth(),
      });
      expect(refacciones.statusCode).toBe(200);
      expect((refacciones.json() as DeviceInventoryResponse).items.map((item) => item.id).sort()).toEqual(
        [deviceRefaccionId, deviceManualId].sort(),
      );

      const byUnit = await app.inject({
        method: 'GET',
        url: `/api/v1/devices?unitId=${unit1.id}`,
        cookies: supervisorAuth(),
      });
      expect((byUnit.json() as DeviceInventoryResponse).total).toBe(1);

      const search = await app.inject({
        method: 'GET',
        url: `/api/v1/devices?search=${row0.imei}`,
        cookies: supervisorAuth(),
      });
      expect((search.json() as DeviceInventoryResponse).items.map((item) => item.id)).toEqual([
        deviceLinkedId,
      ]);

      const searchByIccid = await app.inject({
        method: 'GET',
        url: `/api/v1/devices?search=${row0.iccid}`,
        cookies: supervisorAuth(),
      });
      expect((searchByIccid.json() as DeviceInventoryResponse).items.map((item) => item.id)).toEqual([
        deviceLinkedId,
      ]);

      const wildcardLiteral = await app.inject({
        method: 'GET',
        url: '/api/v1/devices?search=%25',
        cookies: supervisorAuth(),
      });
      expect((wildcardLiteral.json() as DeviceInventoryResponse).total).toBe(0);

      const linkedOnly = await app.inject({
        method: 'GET',
        url: '/api/v1/devices?link=con_unidad',
        cookies: supervisorAuth(),
      });
      expect((linkedOnly.json() as DeviceInventoryResponse).items.map((item) => item.id)).toEqual([
        deviceLinkedId,
      ]);

      const activeOnly = await app.inject({
        method: 'GET',
        url: '/api/v1/devices?status=activo',
        cookies: supervisorAuth(),
      });
      expect((activeOnly.json() as DeviceInventoryResponse).total).toBe(3);

      const filteredVerification = await app.inject({
        method: 'GET',
        url: '/api/v1/devices?verification=verificada',
        cookies: supervisorAuth(),
      });
      expect((filteredVerification.json() as DeviceInventoryResponse).total).toBe(0);
    });

    it('audits firmware and SIM changes with reason, actor and server time', async () => {
      const firmwareChange = await app.inject({
        method: 'PATCH',
        url: `/api/v1/devices/${deviceLinkedId}/firmware`,
        cookies: supervisorAuth(),
        payload: { firmware: '03.28.00.Rev.00', reason: 'Actualización programada' },
      });
      expect(firmwareChange.statusCode, firmwareChange.body).toBe(200);
      const detail = firmwareChange.json() as DeviceDetail;
      expect(detail.health.firmware).toBe('03.28.00.Rev.00');
      expect(detail.health.firmwareRecordedByName).toBe('Sofía Dispositivos');
      expect(detail.health.firmwareRecordedAt).toBeTruthy();
      expect(detail.firmwareChanges).toHaveLength(2);
      expect(detail.firmwareChanges[0]).toMatchObject({
        previousFirmware: '03.27.07.Rev.00',
        newFirmware: '03.28.00.Rev.00',
        reason: 'Actualización programada',
        actor: { id: supervisor.userId, fullName: 'Sofía Dispositivos' },
      });

      const sameFirmware = await app.inject({
        method: 'PATCH',
        url: `/api/v1/devices/${deviceLinkedId}/firmware`,
        cookies: supervisorAuth(),
        payload: { firmware: '03.28.00.Rev.00', reason: 'Repetido' },
      });
      expect(sameFirmware.statusCode).toBe(409);
      expect(sameFirmware.json().code).toBe('DEVICE_NO_CHANGE');

      const missingReason = await app.inject({
        method: 'PATCH',
        url: `/api/v1/devices/${deviceLinkedId}/firmware`,
        cookies: supervisorAuth(),
        payload: { firmware: '03.29.00.Rev.00', reason: '   ' },
      });
      expect(missingReason.statusCode).toBe(400);
      expect(missingReason.json().code).toBe('VALIDATION_ERROR');

      const ownerFirmware = await app.inject({
        method: 'PATCH',
        url: `/api/v1/devices/${deviceLinkedId}/firmware`,
        cookies: ownerAuth(),
        payload: { firmware: '03.29.00.Rev.00', reason: 'Dueño no escribe' },
      });
      expect(ownerFirmware.statusCode).toBe(403);

      const simChange = await app.inject({
        method: 'PATCH',
        url: `/api/v1/devices/${deviceLinkedId}/sim`,
        cookies: supervisorAuth(),
        payload: { simStatus: 'sin_datos' },
      });
      expect(simChange.statusCode, simChange.body).toBe(200);
      const simDetail = simChange.json() as DeviceDetail;
      expect(simDetail.health.simStatus).toBe('sin_datos');
      expect(simDetail.health.simStatusUpdatedByName).toBe('Sofía Dispositivos');
      expect(simDetail.simChanges).toHaveLength(2);
      expect(simDetail.simChanges[0]).toMatchObject({
        previousSimStatus: 'activa',
        newSimStatus: 'sin_datos',
        actor: { id: supervisor.userId },
      });

      const sameSim = await app.inject({
        method: 'PATCH',
        url: `/api/v1/devices/${deviceLinkedId}/sim`,
        cookies: supervisorAuth(),
        payload: { simStatus: 'sin_datos' },
      });
      expect(sameSim.statusCode).toBe(409);
      expect(sameSim.json().code).toBe('DEVICE_NO_CHANGE');

      const invalidSim = await app.inject({
        method: 'PATCH',
        url: `/api/v1/devices/${deviceLinkedId}/sim`,
        cookies: supervisorAuth(),
        payload: { simStatus: 'otra_cosa' },
      });
      expect(invalidSim.statusCode).toBe(400);

      const audit = await pool.query<{ reason: string; actor_id: string; changed_at: Date }>(
        `SELECT reason, actor_id, changed_at
           FROM device_firmware_changes
          WHERE device_id = $1
          ORDER BY changed_at DESC
          LIMIT 1`,
        [deviceLinkedId],
      );
      expect(audit.rows[0]!.reason).toBe('Actualización programada');
      expect(audit.rows[0]!.actor_id).toBe(supervisor.userId);
      expect(audit.rows[0]!.changed_at).toBeInstanceOf(Date);
    });

    it('links, reassigns, replaces by spare, unlinks and deactivates preserving history, telemetry and trips', async () => {
      // Vincular sin conflicto no pide confirmación.
      const linkFirst = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceRefaccionId}/link`,
        cookies: supervisorAuth(),
        payload: { unitId: unit2.id, confirm: false },
      });
      expect(linkFirst.statusCode, linkFirst.body).toBe(200);
      const linkedDetail = linkFirst.json() as DeviceDetail;
      expect(linkedDetail.unit?.id).toBe(unit2.id);
      expect(linkedDetail.link?.unit.id).toBe(unit2.id);
      expect(linkedDetail.link?.linkedBy.id).toBe(supervisor.userId);
      expect(linkedDetail.linksHistory).toHaveLength(1);
      expect(linkedDetail.linksHistory[0]!.eventType).toBe('vinculo');

      // Unidad destino ocupada: exige confirmación y cierra el vínculo desplazado.
      const occupiedNoConfirm = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceManualId}/link`,
        cookies: supervisorAuth(),
        payload: { unitId: unit2.id, confirm: false },
      });
      expect(occupiedNoConfirm.statusCode).toBe(409);
      expect(occupiedNoConfirm.json().code).toBe('DEVICE_CONFIRMATION_REQUIRED');

      const occupiedConfirm = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceManualId}/link`,
        cookies: supervisorAuth(),
        payload: { unitId: unit2.id, confirm: true },
      });
      expect(occupiedConfirm.statusCode, occupiedConfirm.body).toBe(200);
      const occupiedDetail = occupiedConfirm.json() as DeviceDetail;
      expect(occupiedDetail.unit?.id).toBe(unit2.id);
      expect(occupiedDetail.link?.replacedDeviceId).toBe(deviceRefaccionId);
      expect(occupiedDetail.linksHistory[0]!.eventType).toBe('repuesto');

      const displaced = await pool.query<{
        unlinked_at: Date | null;
        unlinked_by: string | null;
        close_reason: string | null;
        replaced_by_device_id: string | null;
      }>(
        `SELECT unlinked_at, unlinked_by, close_reason, replaced_by_device_id
           FROM device_links WHERE device_id = $1`,
        [deviceRefaccionId],
      );
      expect(displaced.rows[0]!.unlinked_at).toBeInstanceOf(Date);
      expect(displaced.rows[0]!.unlinked_by).toBe(supervisor.userId);
      expect(displaced.rows[0]!.close_reason).toBe('repuesto');
      expect(displaced.rows[0]!.replaced_by_device_id).toBe(deviceManualId);
      const displacedDevice = await pool.query<{ unit_id: string | null }>(
        `SELECT unit_id FROM devices WHERE id = $1`,
        [deviceRefaccionId],
      );
      expect(displacedDevice.rows[0]!.unit_id).toBeNull();

      // Reasignación desde otra unidad a una unidad libre: exige confirmación.
      const reassignNoConfirm = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceManualId}/link`,
        cookies: supervisorAuth(),
        payload: { unitId: unitFree.id, confirm: false },
      });
      expect(reassignNoConfirm.statusCode).toBe(409);
      expect(reassignNoConfirm.json().code).toBe('DEVICE_CONFIRMATION_REQUIRED');

      const reassign = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceManualId}/link`,
        cookies: supervisorAuth(),
        payload: { unitId: unitFree.id, confirm: true },
      });
      expect(reassign.statusCode, reassign.body).toBe(200);
      const reassigned = reassign.json() as DeviceDetail;
      expect(reassigned.unit?.id).toBe(unitFree.id);
      expect(reassigned.linksHistory.filter((link) => link.closeReason === 'reasignacion')).toHaveLength(1);
      const closedReassign = await pool.query<{
        unlinked_at: Date | null;
        unlinked_by: string | null;
        close_reason: string | null;
      }>(
        `SELECT unlinked_at, unlinked_by, close_reason
           FROM device_links
          WHERE device_id = $1 AND close_reason = 'reasignacion'`,
        [deviceManualId],
      );
      expect(closedReassign.rows[0]!.unlinked_at).toBeInstanceOf(Date);
      expect(closedReassign.rows[0]!.unlinked_by).toBe(supervisor.userId);

      // Historia intacta: punto y viaje previos de la unidad no cambian al reemplazar el localizador.
      const operatorId = await createOperator(pool, 'Operador E07');
      const tripId = await createTrip(pool, {
        unitId: unitFree.id,
        operatorId,
        authorId: supervisor.userId,
        status: 'en_curso',
        plannedDepartureAt: new Date('2026-12-17T15:00:00.000Z'),
        startedAt: new Date('2026-12-17T15:05:00.000Z'),
      });
      const pointRes = await pool.query<{ id: string }>(
        `INSERT INTO telemetry_points (
           unit_id, device_id, source, origin_time, lat, lng, speed_kmh, ignition, valid, content_hash
         )
         VALUES ($1, $2, 'localizador', '2026-12-17T15:10:00.000Z', 21.10421, -101.62184, 20, true, true,
                 sha256(convert_to($3, 'UTF8')))
         RETURNING id`,
        [unitFree.id, deviceManualId, `e07-s1-${Date.now()}`],
      );
      const pointId = pointRes.rows[0]!.id;
      const pointBefore = await pool.query<{ row: string }>(
        `SELECT row_to_json(t)::text AS row FROM telemetry_points t WHERE t.id = $1`,
        [pointId],
      );
      const tripBefore = await pool.query<{ row: string }>(
        `SELECT row_to_json(t)::text AS row FROM trips t WHERE t.id = $1`,
        [tripId],
      );

      // Repuesto: cierra el vínculo anterior y activa el repuesto en la misma unidad.
      const replaceNoConfirm = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceManualId}/replace`,
        cookies: supervisorAuth(),
        payload: { replacementDeviceId: deviceRefaccionId, confirm: false },
      });
      expect(replaceNoConfirm.statusCode).toBe(409);
      expect(replaceNoConfirm.json().code).toBe('DEVICE_CONFIRMATION_REQUIRED');

      const replace = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceManualId}/replace`,
        cookies: supervisorAuth(),
        payload: { replacementDeviceId: deviceRefaccionId, confirm: true },
      });
      expect(replace.statusCode, replace.body).toBe(200);
      const replacedDetail = replace.json() as DeviceDetail;
      expect(replacedDetail.id).toBe(deviceManualId);
      expect(replacedDetail.unit).toBeNull();
      expect(replacedDetail.link).toBeNull();

      const replacementDetailRes = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${deviceRefaccionId}`,
        cookies: supervisorAuth(),
      });
      expect(replacementDetailRes.statusCode).toBe(200);
      const replacementDetail = replacementDetailRes.json() as DeviceDetail;
      expect(replacementDetail.unit?.id).toBe(unitFree.id);
      expect(replacementDetail.link?.replacedDeviceId).toBe(deviceManualId);
      expect(replacementDetail.link?.linkedBy.id).toBe(supervisor.userId);

      const oldClosed = await pool.query<{
        unit_id: string;
        close_reason: string;
        replaced_by_device_id: string;
        unlinked_by: string;
        unlinked_at: Date;
      }>(
        `SELECT unit_id, close_reason, replaced_by_device_id, unlinked_by, unlinked_at
           FROM device_links
          WHERE device_id = $1 AND unlinked_at IS NOT NULL
          ORDER BY unlinked_at DESC
          LIMIT 1`,
        [deviceManualId],
      );
      expect(oldClosed.rows[0]).toMatchObject({
        unit_id: unitFree.id,
        close_reason: 'repuesto',
        replaced_by_device_id: deviceRefaccionId,
        unlinked_by: supervisor.userId,
      });
      expect(oldClosed.rows[0]!.unlinked_at).toBeInstanceOf(Date);

      const pointAfter = await pool.query<{ row: string }>(
        `SELECT row_to_json(t)::text AS row FROM telemetry_points t WHERE t.id = $1`,
        [pointId],
      );
      const tripAfter = await pool.query<{ row: string }>(
        `SELECT row_to_json(t)::text AS row FROM trips t WHERE t.id = $1`,
        [tripId],
      );
      expect(pointAfter.rows[0]!.row).toBe(pointBefore.rows[0]!.row);
      expect(tripAfter.rows[0]!.row).toBe(tripBefore.rows[0]!.row);
      const pointProvenance = await pool.query<{ device_id: string; unit_id: string }>(
        `SELECT device_id, unit_id FROM telemetry_points WHERE id = $1`,
        [pointId],
      );
      expect(pointProvenance.rows[0]).toEqual({
        device_id: deviceManualId,
        unit_id: unitFree.id,
      });

      await expect(
        pool.query(`UPDATE telemetry_points SET speed_kmh = 1 WHERE id = $1`, [pointId]),
      ).rejects.toThrow(/append-only|no está permitido/i);
      await expect(
        pool.query(`DELETE FROM telemetry_points WHERE id = $1`, [pointId]),
      ).rejects.toThrow(/append-only|no está permitido/i);
      await expect(
        pool.query(
          `UPDATE device_links SET close_reason = 'baja_vinculo' WHERE device_id = $1 AND unlinked_at IS NOT NULL`,
          [deviceManualId],
        ),
      ).rejects.toThrow(/inmutable|solo se permite cerrar/i);
      await expect(
        pool.query(`DELETE FROM device_links WHERE device_id = $1 AND unlinked_at IS NOT NULL`, [
          deviceManualId,
        ]),
      ).rejects.toThrow(/historial de vínculos no se borra/i);

      // Unidad inactiva rechaza vínculo; localizador inactivo rechaza vínculo, firmware y baja.
      const inactiveUnitLink = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceRefaccionId}/link`,
        cookies: supervisorAuth(),
        payload: { unitId: unitInactive.id, confirm: true },
      });
      expect(inactiveUnitLink.statusCode).toBe(409);
      expect(inactiveUnitLink.json().code).toBe('DEVICE_UNIT_NOT_ACTIVE');

      // Baja de vínculo exige confirmación y deja refacción activa.
      const unlinkNoConfirm = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceRefaccionId}/unlink`,
        cookies: supervisorAuth(),
        payload: { confirm: false },
      });
      expect(unlinkNoConfirm.statusCode).toBe(409);
      expect(unlinkNoConfirm.json().code).toBe('DEVICE_CONFIRMATION_REQUIRED');

      const unlink = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceRefaccionId}/unlink`,
        cookies: supervisorAuth(),
        payload: { confirm: true },
      });
      expect(unlink.statusCode, unlink.body).toBe(200);
      const unlinked = unlink.json() as DeviceDetail;
      expect(unlinked.unit).toBeNull();
      expect(unlinked.link).toBeNull();
      expect(unlinked.isActive).toBe(true);
      expect(unlinked.linksHistory.some((link) => link.closeReason === 'baja_vinculo')).toBe(true);

      const unlinkAgain = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceRefaccionId}/unlink`,
        cookies: supervisorAuth(),
        payload: { confirm: true },
      });
      expect(unlinkAgain.statusCode).toBe(409);
      expect(unlinkAgain.json().code).toBe('DEVICE_NOT_LINKED');

      // Volver a vincular y dar de baja el localizador.
      const relink = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceRefaccionId}/link`,
        cookies: supervisorAuth(),
        payload: { unitId: unitFree.id, confirm: true },
      });
      expect(relink.statusCode, relink.body).toBe(200);

      const deactivateNoConfirm = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceRefaccionId}/deactivate`,
        cookies: supervisorAuth(),
        payload: { confirm: false },
      });
      expect(deactivateNoConfirm.statusCode).toBe(409);
      expect(deactivateNoConfirm.json().code).toBe('DEVICE_CONFIRMATION_REQUIRED');

      const deactivate = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceRefaccionId}/deactivate`,
        cookies: supervisorAuth(),
        payload: { confirm: true },
      });
      expect(deactivate.statusCode, deactivate.body).toBe(200);
      const deactivated = deactivate.json() as DeviceDetail;
      expect(deactivated.isActive).toBe(false);
      expect(deactivated.unit).toBeNull();
      expect(deactivated.link).toBeNull();
      expect(deactivated.linksHistory.some((link) => link.closeReason === 'baja_localizador')).toBe(true);
      const deactivatedRow = await pool.query<{
        is_active: boolean;
        unit_id: string | null;
        deactivated_by: string | null;
        deactivated_at: Date | null;
      }>(
        `SELECT is_active, unit_id, deactivated_by, deactivated_at FROM devices WHERE id = $1`,
        [deviceRefaccionId],
      );
      expect(deactivatedRow.rows[0]).toMatchObject({
        is_active: false,
        unit_id: null,
        deactivated_by: supervisor.userId,
      });
      expect(deactivatedRow.rows[0]!.deactivated_at).toBeInstanceOf(Date);

      const linkInactive = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceRefaccionId}/link`,
        cookies: supervisorAuth(),
        payload: { unitId: unitFree.id, confirm: true },
      });
      expect(linkInactive.statusCode).toBe(409);
      expect(linkInactive.json().code).toBe('DEVICE_INACTIVE');

      const firmwareInactive = await app.inject({
        method: 'PATCH',
        url: `/api/v1/devices/${deviceRefaccionId}/firmware`,
        cookies: supervisorAuth(),
        payload: { firmware: '09.99.99', reason: 'No permitido' },
      });
      expect(firmwareInactive.statusCode).toBe(409);
      expect(firmwareInactive.json().code).toBe('DEVICE_INACTIVE');

      const deactivateAgain = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceRefaccionId}/deactivate`,
        cookies: supervisorAuth(),
        payload: { confirm: true },
      });
      expect(deactivateAgain.statusCode).toBe(409);
      expect(deactivateAgain.json().code).toBe('DEVICE_INACTIVE');

      const inactiveList = await app.inject({
        method: 'GET',
        url: '/api/v1/devices?status=inactivo',
        cookies: ownerAuth(),
      });
      expect((inactiveList.json() as DeviceInventoryResponse).items.map((item) => item.id)).toEqual([
        deviceRefaccionId,
      ]);

      // Verificación de triggers append-only en tablas de alta y auditoría.
      await expect(
        pool.query(`UPDATE device_intake_batches SET accepted_count = 0 WHERE id = $1`, [
          batch.batchId,
        ]),
      ).rejects.toThrow(/append-only/i);
      await expect(
        pool.query(`DELETE FROM device_sim_changes WHERE device_id = $1`, [deviceLinkedId]),
      ).rejects.toThrow(/append-only/i);
    });
  },
);
