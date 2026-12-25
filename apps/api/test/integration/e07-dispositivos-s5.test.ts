import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  type DeviceDetail,
  type DeviceIntakeBatchResult,
  type DeviceInventoryResponse,
  type DeviceVerification,
} from '@geokontrol/core';
import { ensureTelemetryPartitions } from '@geokontrol/telemetry';
import { SESSION_COOKIE_NAME } from '../../src/auth/session.js';
import { runDevicesTraccarSync } from '../../../worker/src/daily.js';
import {
  TraccarHttpError,
  type TraccarClient,
  type TraccarDeviceDto,
} from '../../../worker/src/traccar.js';
import {
  TEST_DB_URL,
  createIntegrationEnvironment,
  createSessionUser,
  type IntegrationEnvironment,
} from '../support/index.js';

const NOW = new Date('2026-12-24T18:00:00.000Z');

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
  'PostgreSQL 18 integration suite — E07-S5 registro automático en Traccar',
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
    let imeiSeed = 365000000000000n;
    let iccidSeed = 700;
    let deviceA: { id: string; imei: string };
    let deviceB: { id: string; imei: string };
    let deviceC: { id: string; imei: string };
    let deviceD: { id: string; imei: string };
    let deviceG: { id: string; imei: string };

    function nextImei(): string {
      imeiSeed += 1n;
      return imeiSeed.toString();
    }

    function nextIccid(): string {
      iccidSeed += 1;
      return `89521400000090${String(iccidSeed).padStart(5, '0')}`;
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

    const supervisorAuth = () => ({ [SESSION_COOKIE_NAME]: supervisor.cookie });
    const ownerAuth = () => ({ [SESSION_COOKIE_NAME]: owner.cookie });
    const vendorAuth = () => ({ [SESSION_COOKIE_NAME]: vendor.cookie });
    const adminAuth = () => ({ [SESSION_COOKIE_NAME]: admin.cookie });

    async function intakeOne(row: Record<string, unknown>) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/devices/intake-batches',
        cookies: supervisorAuth(),
        payload: { rows: [row] },
      });
      expect(res.statusCode, res.body).toBe(200);
      const body = res.json() as DeviceIntakeBatchResult;
      expect(body.rows[0]?.status, res.body).toBe('aceptada');
      return { id: body.rows[0]!.deviceId!, imei: String(row.imei) };
    }

    async function syncRow(deviceId: string) {
      const res = await pool.query<{
        status: string;
        attempts: number;
        last_attempt_at: Date | null;
        last_synced_at: Date | null;
        last_error: string | null;
      }>(
        `SELECT status, attempts, last_attempt_at, last_synced_at, last_error
           FROM device_traccar_sync
          WHERE device_id = $1`,
        [deviceId],
      );
      return res.rows[0];
    }

    beforeAll(async () => {
      env = await createIntegrationEnvironment();
      pool = env.pool;
      app = env.app;
      await ensureTelemetryPartitions(pool);
      supervisor = await createSessionUser(pool, {
        username: 's.e07s5',
        fullName: 'Sofía Traccar',
        role: 'supervisor',
        password: 'Dispositivos123!',
      });
      owner = await createSessionUser(pool, {
        username: 'd.e07s5',
        fullName: 'Dueño Traccar',
        role: 'dueno',
        password: 'Dispositivos123!',
      });
      vendor = await createSessionUser(pool, {
        username: 'v.e07s5',
        fullName: 'Vendedor Traccar',
        role: 'vendedor',
        password: 'Dispositivos123!',
      });
      admin = await createSessionUser(pool, {
        username: 'a.e07s5',
        fullName: 'Admin Traccar',
        role: 'administrador',
        password: 'Dispositivos123!',
      });
      const units = await pool.query<{ id: string; code: string }>(
        `INSERT INTO units (code, plate, is_active)
         VALUES ('E07S5-U1', 'PL-S51', true), ('E07S5-U2', 'PL-S52', true)
         RETURNING id, code`,
      );
      unit1 = units.rows[0]!;
      unit2 = units.rows[1]!;
    }, 120_000);

    afterAll(async () => {
      await env?.close();
    }, 30_000);

    it('creates pending sync rows only for accepted intake rows and exposes traccarSync additively', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');
      const rowA = validRow({ unitId: unit1.id });
      const rowB = validRow();
      const rowRejected = validRow({ imei: '123' });

      const batchRes = await app.inject({
        method: 'POST',
        url: '/api/v1/devices/intake-batches',
        cookies: supervisorAuth(),
        payload: {
          rows: [
            rowA,
            rowB,
            rowRejected,
            validRow({ imei: rowA.imei, iccid: rowA.iccid, unitId: unit1.id }),
          ],
        },
      });
      expect(batchRes.statusCode, batchRes.body).toBe(200);
      const batch = batchRes.json() as DeviceIntakeBatchResult;
      expect(batch.counts).toEqual({ accepted: 2, rejected: 1, existing: 1 });
      expect(fetchSpy).not.toHaveBeenCalled();
      fetchSpy.mockRestore();

      deviceA = { id: batch.rows[0]!.deviceId!, imei: rowA.imei };
      deviceB = { id: batch.rows[1]!.deviceId!, imei: rowB.imei };

      expect(await syncRow(deviceA.id)).toMatchObject({
        status: 'pendiente',
        attempts: 0,
        last_attempt_at: null,
        last_synced_at: null,
        last_error: null,
      });
      expect(await syncRow(deviceB.id)).toMatchObject({
        status: 'pendiente',
        attempts: 0,
        last_attempt_at: null,
        last_synced_at: null,
        last_error: null,
      });
      const rejectedDevices = await pool.query(
        `SELECT id FROM devices WHERE imei = $1 OR iccid = $2`,
        [rowRejected.imei, rowRejected.iccid],
      );
      expect(rejectedDevices.rows).toHaveLength(0);
      const syncCount = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM device_traccar_sync`,
      );
      expect(syncCount.rows[0]!.count).toBe('2');

      const list = await app.inject({
        method: 'GET',
        url: '/api/v1/devices',
        cookies: supervisorAuth(),
      });
      expect(list.statusCode, list.body).toBe(200);
      const listed = (list.json() as DeviceInventoryResponse).items.find(
        (item) => item.id === deviceA.id,
      )!;
      expect(listed.traccarSync).toEqual({
        status: 'pendiente',
        attempts: 0,
        lastAttemptAt: null,
        lastSyncedAt: null,
        lastError: null,
      });

      const ownerList = await app.inject({
        method: 'GET',
        url: '/api/v1/devices',
        cookies: ownerAuth(),
      });
      expect(ownerList.statusCode, ownerList.body).toBe(200);
      const ownerDetail = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${deviceA.id}`,
        cookies: ownerAuth(),
      });
      expect(ownerDetail.statusCode, ownerDetail.body).toBe(200);
      expect((ownerDetail.json() as DeviceDetail).traccarSync.status).toBe('pendiente');

      const verification = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${deviceA.id}/verification`,
        cookies: ownerAuth(),
      });
      expect(verification.statusCode, verification.body).toBe(200);
      expect((verification.json() as DeviceVerification).device.traccarSync).toEqual({
        status: 'pendiente',
        attempts: 0,
        lastAttemptAt: null,
        lastSyncedAt: null,
        lastError: null,
      });

      for (const cookies of [vendorAuth(), adminAuth()]) {
        for (const url of [
          '/api/v1/devices',
          `/api/v1/devices/${deviceA.id}`,
          `/api/v1/devices/${deviceA.id}/verification`,
        ]) {
          const forbidden = await app.inject({ method: 'GET', url, cookies });
          expect(forbidden.statusCode).toBe(403);
          expect(forbidden.json().code).toBe('FORBIDDEN');
        }
      }

      // Sin fila de sincronización el backend sintetiza pendiente/0/null.
      await pool.query(`DELETE FROM device_traccar_sync WHERE device_id = $1`, [deviceB.id]);
      const synthesized = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${deviceB.id}`,
        cookies: supervisorAuth(),
      });
      expect(synthesized.statusCode, synthesized.body).toBe(200);
      expect((synthesized.json() as DeviceDetail).traccarSync).toEqual({
        status: 'pendiente',
        attempts: 0,
        lastAttemptAt: null,
        lastSyncedAt: null,
        lastError: null,
      });
      const synthesizedList = await app.inject({
        method: 'GET',
        url: '/api/v1/devices',
        cookies: supervisorAuth(),
      });
      expect(synthesizedList.statusCode, synthesizedList.body).toBe(200);
      expect(
        (synthesizedList.json() as DeviceInventoryResponse).items.find(
          (item) => item.id === deviceB.id,
        )?.traccarSync,
      ).toEqual({
        status: 'pendiente',
        attempts: 0,
        lastAttemptAt: null,
        lastSyncedAt: null,
        lastError: null,
      });
      const synthesizedVerification = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${deviceB.id}/verification`,
        cookies: ownerAuth(),
      });
      expect(synthesizedVerification.statusCode, synthesizedVerification.body).toBe(200);
      expect(
        (synthesizedVerification.json() as DeviceVerification).device.traccarSync,
      ).toEqual({
        status: 'pendiente',
        attempts: 0,
        lastAttemptAt: null,
        lastSyncedAt: null,
        lastError: null,
      });

      const columns = await pool.query<{ column_name: string }>(
        `SELECT column_name
           FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'device_traccar_sync'
          ORDER BY ordinal_position`,
      );
      expect(columns.rows.map((row) => row.column_name)).toEqual([
        'device_id',
        'status',
        'attempts',
        'last_attempt_at',
        'last_synced_at',
        'last_error',
        'created_at',
        'updated_at',
      ]);
      const noCompanyOrTraccarId = await pool.query(
        `SELECT column_name
           FROM information_schema.columns
          WHERE table_schema = 'public'
            AND (table_name = 'devices' OR table_name LIKE 'device_%')
            AND (column_name ILIKE '%empresa%' OR column_name ILIKE '%company%'
                 OR column_name ILIKE '%traccar_device%' OR column_name = 'traccar_id')`,
      );
      expect(noCompanyOrTraccarId.rows).toHaveLength(0);
    });

    it('keeps the intake active when Traccar is down and registers, recognizes, resolves conflicts and rejects duplicates on recovery', async () => {
      const rowC = validRow();
      deviceC = await intakeOne(rowC);
      const rowD = validRow();
      deviceD = await intakeOne(rowD);
      const rowG = validRow();
      deviceG = await intakeOne(rowG);

      // Traccar caído: 503 en GET deja los activos pendientes, incluido B cuya fila se crea.
      const downCalls: string[] = [];
      const downClient: TraccarClient = {
        async listDevices() {
          downCalls.push('GET');
          throw new TraccarHttpError(503, '/api/devices');
        },
        async createDevice() {
          downCalls.push('POST');
        },
        async listPositions() {
          throw new Error('unused');
        },
      };
      const down = await runDevicesTraccarSync({
        pool,
        traccar: downClient,
        now: () => NOW,
      });
      expect(down).toMatchObject({ candidates: 5, pending: 5, created: 0, errors: 0 });
      expect(downCalls).toEqual(['GET']);
      expect(await syncRow(deviceA.id)).toMatchObject({
        status: 'pendiente',
        attempts: 1,
        last_attempt_at: NOW,
        last_synced_at: null,
      });
      expect((await syncRow(deviceA.id))?.last_error).toContain('Traccar respondió 503');
      expect(await syncRow(deviceB.id)).toMatchObject({
        status: 'pendiente',
        attempts: 1,
        last_attempt_at: NOW,
      });
      expect(await syncRow(deviceC.id)).toMatchObject({ status: 'pendiente', attempts: 1 });
      const stillActive = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${deviceA.id}`,
        cookies: supervisorAuth(),
      });
      expect((stillActive.json() as DeviceDetail).isActive).toBe(true);
      expect((stillActive.json() as DeviceDetail).traccarSync.status).toBe('pendiente');

      // Recuperación: B existe, A se crea, C resuelve 409 con relectura,
      // D es duplicado en GET y G es 409 sin resolver.
      const calls: Array<{ method: string; path: string; body?: unknown }> = [];
      let initialGet = true;
      const recoveryDevices: TraccarDeviceDto[] = [
        { id: 2, uniqueId: deviceD.imei },
        { id: 3, uniqueId: deviceD.imei },
        { id: 4, uniqueId: deviceB.imei },
      ];
      const rereadDevices: TraccarDeviceDto[] = [
        { id: 4, uniqueId: deviceB.imei },
        { id: 5, uniqueId: deviceC.imei },
      ];
      const recoveryClient: TraccarClient = {
        async listDevices() {
          calls.push({ method: 'GET', path: '/api/devices' });
          if (initialGet) {
            initialGet = false;
            return recoveryDevices;
          }
          return rereadDevices;
        },
        async createDevice(input) {
          calls.push({ method: 'POST', path: '/api/devices', body: input });
          if (input.uniqueId === deviceA.imei) return;
          if (input.uniqueId === deviceC.imei || input.uniqueId === deviceG.imei) {
            throw new TraccarHttpError(409, '/api/devices');
          }
          throw new Error(`POST inesperado para ${input.uniqueId}`);
        },
        async listPositions() {
          throw new Error('unused');
        },
      };

      const recovered = await runDevicesTraccarSync({
        pool,
        traccar: recoveryClient,
        now: () => NOW,
      });
      expect(recovered).toMatchObject({
        candidates: 5,
        created: 1,
        alreadyRegistered: 2,
        pending: 0,
        errors: 2,
      });
      expect(calls.filter((call) => call.method === 'DELETE')).toHaveLength(0);
      expect(calls.filter((call) => call.method === 'POST')).toEqual([
        {
          method: 'POST',
          path: '/api/devices',
          body: { name: `FMC130 ${deviceA.imei}`, uniqueId: deviceA.imei },
        },
        {
          method: 'POST',
          path: '/api/devices',
          body: { name: `FMC130 ${deviceC.imei}`, uniqueId: deviceC.imei },
        },
        {
          method: 'POST',
          path: '/api/devices',
          body: { name: `FMC130 ${deviceG.imei}`, uniqueId: deviceG.imei },
        },
      ]);
      expect(calls.filter((call) => call.method === 'GET')).toHaveLength(3);

      for (const registered of [deviceA, deviceB, deviceC]) {
        expect(await syncRow(registered.id)).toMatchObject({
          status: 'registrado',
          attempts: 2,
          last_synced_at: NOW,
          last_error: null,
        });
      }
      expect(await syncRow(deviceD.id)).toMatchObject({
        status: 'error',
        attempts: 2,
        last_synced_at: null,
      });
      expect((await syncRow(deviceD.id))?.last_error).toMatch(/^TRACCAR_DUPLICATE_UNIQUE_ID/);
      expect(await syncRow(deviceG.id)).toMatchObject({
        status: 'error',
        attempts: 2,
        last_synced_at: null,
      });
      expect((await syncRow(deviceG.id))?.last_error).toMatch(/^TRACCAR_CONFLICT_UNRESOLVED/);

      const detailD = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${deviceD.id}`,
        cookies: ownerAuth(),
      });
      expect(detailD.statusCode, detailD.body).toBe(200);
      expect((detailD.json() as DeviceDetail).traccarSync).toMatchObject({
        status: 'error',
        attempts: 2,
        lastSyncedAt: null,
        lastError: expect.stringMatching(/^TRACCAR_DUPLICATE_UNIQUE_ID/),
      });
      const detailG = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${deviceG.id}`,
        cookies: supervisorAuth(),
      });
      expect(detailG.statusCode, detailG.body).toBe(200);
      expect((detailG.json() as DeviceDetail).traccarSync).toMatchObject({
        status: 'error',
        attempts: 2,
        lastSyncedAt: null,
        lastError: expect.stringMatching(/^TRACCAR_CONFLICT_UNRESOLVED/),
      });
      const verificationD = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${deviceD.id}/verification`,
        cookies: ownerAuth(),
      });
      expect(verificationD.statusCode, verificationD.body).toBe(200);
      expect((verificationD.json() as DeviceVerification).device.traccarSync).toMatchObject({
        status: 'error',
        attempts: 2,
        lastError: expect.stringMatching(/^TRACCAR_DUPLICATE_UNIQUE_ID/),
      });

      const detailA = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${deviceA.id}`,
        cookies: supervisorAuth(),
      });
      expect((detailA.json() as DeviceDetail).traccarSync).toMatchObject({
        status: 'registrado',
        attempts: 2,
        lastError: null,
      });
      const verificationA = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${deviceA.id}/verification`,
        cookies: ownerAuth(),
      });
      expect((verificationA.json() as DeviceVerification).device.traccarSync.status).toBe(
        'registrado',
      );

      // Ambos estados se reintentan en el siguiente ciclo y pasan a registrado.
      const retryCalls: string[] = [];
      const retryClient: TraccarClient = {
        async listDevices() {
          retryCalls.push('GET');
          return [
            { id: 2, uniqueId: deviceD.imei },
            { id: 6, uniqueId: deviceG.imei },
          ];
        },
        async createDevice() {
          retryCalls.push('POST');
          throw new Error('No debe crear: ya existen tras GET');
        },
        async listPositions() {
          throw new Error('unused');
        },
      };
      const retried = await runDevicesTraccarSync({
        pool,
        traccar: retryClient,
        now: () => new Date(NOW.getTime() + 60_000),
      });
      expect(retried).toMatchObject({ candidates: 2, alreadyRegistered: 2, errors: 0 });
      expect(retryCalls).toEqual(['GET']);
      for (const recoveredDevice of [deviceD, deviceG]) {
        expect(await syncRow(recoveredDevice.id)).toMatchObject({
          status: 'registrado',
          attempts: 3,
          last_error: null,
        });
      }
    });

    it('deactivate preserves the sync row without deleting in Traccar, unlink does not touch sync, and inactive devices are omitted', async () => {
      const beforeUnlink = await syncRow(deviceA.id);
      const unlink = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${deviceA.id}/unlink`,
        cookies: supervisorAuth(),
        payload: { confirm: true },
      });
      expect(unlink.statusCode, unlink.body).toBe(200);
      expect(await syncRow(deviceA.id)).toEqual(beforeUnlink);

      const rowInactive = validRow();
      const inactiveDevice = await intakeOne(rowInactive);
      const deactivate = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/${inactiveDevice.id}/deactivate`,
        cookies: supervisorAuth(),
        payload: { confirm: true },
      });
      expect(deactivate.statusCode, deactivate.body).toBe(200);
      const deactivated = deactivate.json() as DeviceDetail;
      expect(deactivated.isActive).toBe(false);
      expect(deactivated.traccarSync.status).toBe('pendiente');
      expect(await syncRow(inactiveDevice.id)).toMatchObject({
        status: 'pendiente',
        attempts: 0,
        last_attempt_at: null,
        last_error: null,
      });

      const rowActive = validRow({ unitId: unit2.id });
      const activeDevice = await intakeOne(rowActive);
      const calls: Array<{ method: string; uniqueId?: string }> = [];
      const client: TraccarClient = {
        async listDevices() {
          calls.push({ method: 'GET' });
          return [];
        },
        async createDevice(input) {
          calls.push({ method: 'POST', uniqueId: input.uniqueId });
        },
        async listPositions() {
          throw new Error('unused');
        },
      };
      const result = await runDevicesTraccarSync({ pool, traccar: client, now: () => NOW });
      expect(result).toMatchObject({ candidates: 1, created: 1 });
      expect(calls).toEqual([
        { method: 'GET' },
        { method: 'POST', uniqueId: activeDevice.imei },
      ]);
      expect(calls.some((call) => call.uniqueId === inactiveDevice.imei)).toBe(false);
      expect(await syncRow(inactiveDevice.id)).toMatchObject({
        status: 'pendiente',
        attempts: 0,
      });
      expect(await syncRow(activeDevice.id)).toMatchObject({ status: 'registrado', attempts: 1 });
      expect(calls.some((call) => call.method === 'DELETE')).toBe(false);
    });

    it('stores truncated token-free lastError through real PostgreSQL and exposes it via API', async () => {
      const rowH = validRow();
      const deviceH = await intakeOne(rowH);
      const token = 'integration-secret-traccar-token';
      const client: TraccarClient = {
        async listDevices() {
          return [];
        },
        async createDevice() {
          throw new Error(`fallo ${token} ${'x'.repeat(900)}`);
        },
        async listPositions() {
          throw new Error('unused');
        },
      };
      const result = await runDevicesTraccarSync({
        pool,
        traccar: client,
        apiToken: token,
        now: () => NOW,
      });
      expect(result).toMatchObject({ candidates: 1, pending: 1 });
      const row = await syncRow(deviceH.id);
      expect(row).toMatchObject({ status: 'pendiente', attempts: 1 });
      expect((row?.last_error ?? '').length).toBeLessThanOrEqual(500);
      expect(row?.last_error).not.toContain(token);
      expect(row?.last_error).toContain('[REDACTED]');

      const detail = await app.inject({
        method: 'GET',
        url: `/api/v1/devices/${deviceH.id}`,
        cookies: ownerAuth(),
      });
      expect(detail.statusCode, detail.body).toBe(200);
      const sync = (detail.json() as DeviceDetail).traccarSync;
      expect(sync.status).toBe('pendiente');
      expect(sync.lastError).toBe(row?.last_error);
      expect((sync.lastError ?? '').length).toBeLessThanOrEqual(500);
      expect(sync.lastError).not.toContain(token);
    });

    it('migration down/up backfills active and inactive devices as pendiente and restores reversible table', async () => {
      const devicesRes = await pool.query<{ id: string; is_active: boolean }>(
        `SELECT id, is_active FROM devices`,
      );
      expect(devicesRes.rows.some((device) => device.is_active)).toBe(true);
      expect(devicesRes.rows.some((device) => !device.is_active)).toBe(true);

      const migration = await fs.readFile(
        path.resolve(
          import.meta.dirname,
          '../../../../infra/migrations/202612240001_dispositivos_traccar_sync.sql',
        ),
        'utf8',
      );
      await pool.query(extractMigrationSection(migration, 'down'));
      const downTable = await pool.query<{ name: string | null }>(
        `SELECT to_regclass('public.device_traccar_sync') AS name`,
      );
      expect(downTable.rows[0]!.name).toBeNull();

      await pool.query(extractMigrationSection(migration, 'up'));
      const rows = await pool.query<{
        device_id: string;
        status: string;
        attempts: number;
        last_error: string | null;
      }>(`SELECT device_id, status, attempts, last_error FROM device_traccar_sync`);
      expect(rows.rows).toHaveLength(devicesRes.rows.length);
      expect(
        rows.rows.every(
          (row) => row.status === 'pendiente' && row.attempts === 0 && row.last_error === null,
        ),
      ).toBe(true);
      const inactive = devicesRes.rows.find((device) => !device.is_active)!;
      expect(rows.rows.some((row) => row.device_id === inactive.id)).toBe(true);
      const index = await pool.query(
        `SELECT indexname
           FROM pg_indexes
          WHERE tablename = 'device_traccar_sync'
            AND indexname = 'device_traccar_sync_pending_idx'`,
      );
      expect(index.rows).toHaveLength(1);
    });
  },
);
