import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  addCalendarDays,
  getTodayInTimezone,
  localWallClockToUtc,
  type DeviceBoardSummary,
  type DeviceDailyLine,
  type DeviceEscalation,
  type DeviceEscalationList,
  type DeviceSettings,
} from '@geokontrol/core';
import { ensureTelemetryPartitions } from '@geokontrol/telemetry';
import { SESSION_COOKIE_NAME } from '../../src/auth/session.js';
import { loadDeviceDailyLine } from '../../src/dispositivos/daily-line.js';
import { runDevicesDailyLine } from '../../../worker/src/daily.js';
import {
  TEST_DB_URL,
  createIntegrationEnvironment,
  createSessionUser,
  type IntegrationEnvironment,
} from '../support/index.js';

const TZ = 'America/Mexico_City';
const CENTER = { lat: 21.10421, lng: -101.62184 };

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration suite - E07-S3 línea diaria, escalamiento y acuse',
  () => {
    let env!: IntegrationEnvironment;
    let pool: Pool;
    let app!: FastifyInstance;
    let supervisor: { userId: string; cookie: string };
    let owner: { userId: string; cookie: string };
    let vendor: { userId: string; cookie: string };
    let admin: { userId: string; cookie: string };
    let imeiSeq = 363000000000000n;

    function nextImei(): string {
      imeiSeq += 1n;
      return imeiSeq.toString();
    }

    const supervisorAuth = () => ({ [SESSION_COOKIE_NAME]: supervisor.cookie });
    const ownerAuth = () => ({ [SESSION_COOKIE_NAME]: owner.cookie });
    const vendorAuth = () => ({ [SESSION_COOKIE_NAME]: vendor.cookie });
    const adminAuth = () => ({ [SESSION_COOKIE_NAME]: admin.cookie });

    async function createUnit(code: string, plate: string, active = true) {
      const res = await pool.query<{ id: string; code: string }>(
        `INSERT INTO units (code, plate, is_active) VALUES ($1, $2, $3) RETURNING id, code`,
        [code, plate, active],
      );
      return res.rows[0]!;
    }

    async function createDevice(unitId: string | null, active = true) {
      const imei = nextImei();
      const res = await pool.query<{ id: string; imei: string }>(
        `INSERT INTO devices (imei, unit_id, is_active) VALUES ($1, $2, $3) RETURNING id, imei`,
        [imei, unitId, active],
      );
      return res.rows[0]!;
    }

    async function insertDevicePoint(deviceId: string, unitId: string, at: Date) {
      const hash = crypto
        .createHash('sha256')
        .update(`e07-s3|${deviceId}|${at.toISOString()}|${Math.random()}`)
        .digest();
      await pool.query(
        `INSERT INTO telemetry_points (
           unit_id, device_id, source, origin_time, lat, lng, speed_kmh,
           ignition, valid, content_hash
         ) VALUES ($1, $2, 'localizador', $3, $4, $5, 12, false, true, $6)`,
        [unitId, deviceId, at, CENTER.lat, CENTER.lng, hash],
      );
    }

    async function dailyLine(
      date: string | null,
      cookies: Record<string, string> = supervisorAuth(),
    ) {
      return app.inject({
        method: 'GET',
        url: `/api/v1/devices/daily-line${date ? `?date=${date}` : ''}`,
        cookies,
      });
    }

    function snapshotFields(line: DeviceDailyLine) {
      const { latestCloseDate: _latestCloseDate, ...snapshot } = line;
      return snapshot;
    }

    beforeAll(async () => {
      env = await createIntegrationEnvironment();
      pool = env.pool;
      app = env.app;

      const client = await pool.connect();
      try {
        await ensureTelemetryPartitions(client, {
          now: new Date('2026-12-18T00:00:00.000Z'),
          ahead: 2,
        });
      } finally {
        client.release();
      }

      await pool.query(
        `INSERT INTO company_settings (
           id, legal_name, trade_name, address_text, dist_center_lat, dist_center_lng
         ) VALUES (1, 'Materiales E07S3 SA', 'Matriz E07S3', 'Blvd 1', $1, $2)`,
        [CENTER.lat, CENTER.lng],
      );

      supervisor = await createSessionUser(pool, {
        username: 's.e07s3',
        fullName: 'Sofía Línea Diaria',
        role: 'supervisor',
        password: 'Dispositivos123!',
      });
      owner = await createSessionUser(pool, {
        username: 'd.e07s3',
        fullName: 'Dueño Línea Diaria',
        role: 'dueno',
        password: 'Dispositivos123!',
      });
      vendor = await createSessionUser(pool, {
        username: 'v.e07s3',
        fullName: 'Vendedor Línea Diaria',
        role: 'vendedor',
        password: 'Dispositivos123!',
      });
      admin = await createSessionUser(pool, {
        username: 'a.e07s3',
        fullName: 'Admin Línea Diaria',
        role: 'administrador',
        password: 'Dispositivos123!',
      });
    }, 120_000);

    afterAll(async () => {
      await env?.close();
    }, 30_000);

    it('enforces roles and returns no_generada with validation errors before any line exists', async () => {
      const settingsSupervisor = await app.inject({
        method: 'GET',
        url: '/api/v1/devices/settings',
        cookies: supervisorAuth(),
      });
      expect(settingsSupervisor.statusCode, settingsSupervisor.body).toBe(200);
      expect(settingsSupervisor.json() as DeviceSettings).toMatchObject({
        dayCloseTime: '20:00',
        timezone: TZ,
      });
      const settingsOwner = await app.inject({
        method: 'GET',
        url: '/api/v1/devices/settings',
        cookies: ownerAuth(),
      });
      expect(settingsOwner.statusCode).toBe(200);
      for (const cookies of [vendorAuth(), adminAuth()]) {
        const forbidden = await app.inject({
          method: 'GET',
          url: '/api/v1/devices/settings',
          cookies,
        });
        expect(forbidden.statusCode).toBe(403);
        expect(forbidden.json().code).toBe('FORBIDDEN');
      }

      const today = getTodayInTimezone(TZ, new Date());
      for (const cookies of [supervisorAuth(), ownerAuth()]) {
        const read = await dailyLine(null, cookies);
        expect(read.statusCode, read.body).toBe(200);
        const body = read.json() as DeviceDailyLine;
        expect(body).toMatchObject({
          state: 'no_generada',
          closeDate: today,
          hasAnyLine: false,
          latestCloseDate: null,
          closeTime: '20:00',
          timezone: TZ,
          closedAt: null,
          windowStart: null,
          generatedAt: null,
          itemCount: 0,
          escalatedCount: 0,
          empty: false,
          items: [],
        });
        expect(body.scheduledCloseAt).toBe(
          localWallClockToUtc(today, '20:00', TZ).toISOString(),
        );

        const escalations = await app.inject({
          method: 'GET',
          url: '/api/v1/devices/escalations',
          cookies,
        });
        expect(escalations.statusCode).toBe(200);
        expect((escalations.json() as DeviceEscalationList).items).toEqual([]);

        const board = await app.inject({
          method: 'GET',
          url: '/api/v1/devices/board-summary',
          cookies,
        });
        expect(board.statusCode, board.body).toBe(200);
        expect(board.json() as DeviceBoardSummary).toMatchObject({
          closeTime: '20:00',
          timezone: TZ,
          dailyLine: { state: 'no_generada', closeDate: today },
          pendingEscalations: [],
        });
      }

      for (const cookies of [vendorAuth(), adminAuth()]) {
        for (const url of [
          '/api/v1/devices/daily-line',
          '/api/v1/devices/escalations',
          '/api/v1/devices/board-summary',
        ]) {
          const forbidden = await app.inject({ method: 'GET', url, cookies });
          expect(forbidden.statusCode).toBe(403);
          expect(forbidden.json().code).toBe('FORBIDDEN');
        }
      }

      const invalid = await dailyLine('2026-02-30');
      expect(invalid.statusCode).toBe(400);
      expect(invalid.json().code).toBe('VALIDATION_ERROR');
      expect(invalid.json().fields.date).toBeDefined();

      const future = await dailyLine(addCalendarDays(today, 1));
      expect(future.statusCode).toBe(400);
      expect(future.json().code).toBe('VALIDATION_ERROR');
      expect(future.json().fields.date).toBeDefined();

      const badStatus = await app.inject({
        method: 'GET',
        url: '/api/v1/devices/escalations?status=otro',
        cookies: supervisorAuth(),
      });
      expect(badStatus.statusCode).toBe(400);
      expect(badStatus.json().code).toBe('VALIDATION_ERROR');

      const missingAck = await app.inject({
        method: 'POST',
        url: '/api/v1/devices/escalations/00000000-0000-7000-8000-000000000099/ack',
        cookies: supervisorAuth(),
        payload: {},
      });
      expect(missingAck.statusCode).toBe(404);
      expect(missingAck.json().code).toBe('DEVICE_ESCALATION_NOT_FOUND');

      const ownerAck = await app.inject({
        method: 'POST',
        url: '/api/v1/devices/escalations/00000000-0000-7000-8000-000000000099/ack',
        cookies: ownerAuth(),
        payload: {},
      });
      expect(ownerAck.statusCode).toBe(403);
      expect(ownerAck.json().code).toBe('FORBIDDEN');
    });

    it('generates an explicit empty line and is idempotent per close_date at a controlled clock', async () => {
      const unit = await createUnit('EMPTY-U1', 'EMPTY-01');
      const device = await createDevice(unit.id);
      // Punto dentro de la ventana de cierre del 2026-12-05.
      await insertDevicePoint(device.id, unit.id, new Date('2026-12-05T12:00:00.000Z'));

      const first = await runDevicesDailyLine({
        pool,
        appTimezone: TZ,
        now: new Date('2026-12-06T02:01:00.000Z'), // 5 dic 20:01 local
      });
      expect(first.generatedDates).toEqual(['2026-12-04', '2026-12-05']);
      expect(first.closeTime).toBe('20:00');

      const emptyLine = await dailyLine('2026-12-05', ownerAuth());
      expect(emptyLine.statusCode, emptyLine.body).toBe(200);
      expect(emptyLine.json() as DeviceDailyLine).toMatchObject({
        state: 'generada',
        closeDate: '2026-12-05',
        hasAnyLine: true,
        closeTime: '20:00',
        timezone: TZ,
        closedAt: '2026-12-06T02:00:00.000Z',
        windowStart: '2026-12-05T02:00:00.000Z',
        itemCount: 0,
        escalatedCount: 0,
        empty: true,
        items: [],
      });

      // El día anterior no tenía punto aceptado todavía: nunca reportado.
      const neverLine = await dailyLine('2026-12-04');
      const neverBody = neverLine.json() as DeviceDailyLine;
      expect(neverBody.itemCount).toBe(1);
      expect(neverBody.items[0]).toMatchObject({
        deviceId: device.id,
        unitId: unit.id,
        imei: device.imei,
        neverReported: true,
        lastSeenAt: null,
        lastSeenAgeSeconds: null,
        escalated: false,
      });

      const snapshotBefore = emptyLine.json() as DeviceDailyLine;
      const second = await runDevicesDailyLine({
        pool,
        appTimezone: TZ,
        now: new Date('2026-12-06T02:02:00.000Z'),
      });
      expect(second.generatedDates).toEqual([]);
      const emptyAgain = await dailyLine('2026-12-05');
      expect(emptyAgain.json()).toEqual(snapshotBefore);

      await pool.query(`UPDATE devices SET is_active = false WHERE id = $1`, [device.id]);
      await pool.query(`UPDATE units SET is_active = false WHERE id = $1`, [unit.id]);
    });

    it('includes active linked devices without a point in 24 h and excludes refacciones and inactives', async () => {
      const recentUnit = await createUnit('SCOPE-U1', 'SCOPE-01');
      const oldUnit = await createUnit('SCOPE-U2', 'SCOPE-02');
      const neverUnit = await createUnit('SCOPE-U3', 'SCOPE-03');
      const inactiveUnit = await createUnit('SCOPE-UX', 'SCOPE-99', false);
      const inactiveDeviceUnit = await createUnit('SCOPE-U4', 'SCOPE-04');

      const recentDevice = await createDevice(recentUnit.id);
      const oldDevice = await createDevice(oldUnit.id);
      const neverDevice = await createDevice(neverUnit.id);
      const refaccionDevice = await createDevice(null);
      const inactiveUnitDevice = await createDevice(inactiveUnit.id);
      const inactiveDevice = await createDevice(inactiveDeviceUnit.id, false);

      // Dos puntos por equipo: debe ganar el más reciente anterior al cierre.
      await insertDevicePoint(
        recentDevice.id,
        recentUnit.id,
        new Date('2026-12-07T12:00:00.000Z'),
      );
      await insertDevicePoint(
        recentDevice.id,
        recentUnit.id,
        new Date('2026-12-08T12:00:00.000Z'),
      );
      await insertDevicePoint(
        oldDevice.id,
        oldUnit.id,
        new Date('2026-12-06T12:00:00.000Z'),
      );
      await insertDevicePoint(
        oldDevice.id,
        oldUnit.id,
        new Date('2026-12-07T12:00:00.000Z'),
      );

      const run = await runDevicesDailyLine({
        pool,
        appTimezone: TZ,
        now: new Date('2026-12-09T15:00:00.000Z'), // 9 dic 09:00 local (antes del cierre)
      });
      expect(run.generatedDates).toEqual(['2026-12-08']);

      const lineRes = await dailyLine('2026-12-08');
      expect(lineRes.statusCode, lineRes.body).toBe(200);
      const line = lineRes.json() as DeviceDailyLine;
      expect(line).toMatchObject({
        state: 'generada',
        closeDate: '2026-12-08',
        closedAt: '2026-12-09T02:00:00.000Z',
        windowStart: '2026-12-08T02:00:00.000Z',
        itemCount: 2,
        escalatedCount: 0,
        empty: false,
      });
      expect(line.items.map((item) => item.deviceId).sort()).toEqual(
        [oldDevice.id, neverDevice.id].sort(),
      );
      const oldItem = line.items.find((item) => item.deviceId === oldDevice.id)!;
      expect(oldItem).toMatchObject({
        unit: {
          id: oldUnit.id,
          code: 'SCOPE-U2',
          plate: 'SCOPE-02',
          isActive: true,
        },
        imei: oldDevice.imei,
        lastSeenAt: '2026-12-07T12:00:00.000Z',
        lastSeenAgeSeconds: 136800,
        neverReported: false,
        escalated: false,
      });
      const neverItem = line.items.find((item) => item.deviceId === neverDevice.id)!;
      expect(neverItem).toMatchObject({
        unit: { id: neverUnit.id, code: 'SCOPE-U3', plate: 'SCOPE-03', isActive: true },
        imei: neverDevice.imei,
        lastSeenAt: null,
        lastSeenAgeSeconds: null,
        neverReported: true,
        escalated: false,
      });

      // La instantánea conserva unidad e IMEI aunque después cambie el catálogo.
      await pool.query(`UPDATE units SET code = 'SCOPE-RENAMED' WHERE id = $1`, [oldUnit.id]);
      await pool.query(`UPDATE devices SET imei = '999999999999999' WHERE id = $1`, [oldDevice.id]);
      const snapshotAgain = (await dailyLine('2026-12-08')).json() as DeviceDailyLine;
      expect(snapshotAgain).toEqual(line);

      // CHECK de ventana de 24 h y triggers append-only del snapshot.
      await expect(
        pool.query(
          `INSERT INTO device_daily_lines (
             close_date, closed_at, window_start, timezone, close_time,
             item_count, escalated_count
           ) VALUES (
             '2026-11-30', '2026-12-01T02:00:00Z', '2026-11-30T00:00:00Z',
             $1, '20:00', 0, 0
           )`,
          [TZ],
        ),
      ).rejects.toThrow(/window_check/i);
      await expect(
        pool.query(
          `UPDATE device_daily_lines SET item_count = 99 WHERE close_date = '2026-12-08'`,
        ),
      ).rejects.toThrow(/append-only/i);
      await expect(
        pool.query(`DELETE FROM device_daily_lines WHERE close_date = '2026-12-08'`),
      ).rejects.toThrow(/append-only/i);
      await expect(
        pool.query(
          `UPDATE device_daily_line_items SET imei = '000000000000000'
            WHERE close_date = '2026-12-08' AND device_id = $1`,
          [neverDevice.id],
        ),
      ).rejects.toThrow(/append-only/i);
      await expect(
        pool.query(
          `DELETE FROM device_daily_line_items
            WHERE close_date = '2026-12-08' AND device_id = $1`,
          [neverDevice.id],
        ),
      ).rejects.toThrow(/append-only/i);

      await pool.query(
        `UPDATE devices SET is_active = false
          WHERE id = ANY($1::uuid[])`,
        [
          [
            recentDevice.id,
            oldDevice.id,
            neverDevice.id,
            refaccionDevice.id,
            inactiveUnitDevice.id,
            inactiveDevice.id,
          ],
        ],
      );
      await pool.query(
        `UPDATE units SET is_active = false
          WHERE id = ANY($1::uuid[])`,
        [[recentUnit.id, oldUnit.id, neverUnit.id, inactiveUnit.id, inactiveDeviceUnit.id]],
      );

      // La baja posterior de la unidad se refleja en isActive, pero el snapshot
      // conserva código, placa e IMEI congelados del cierre.
      const afterDeactivation = (await dailyLine('2026-12-08')).json() as DeviceDailyLine;
      const oldAfter = afterDeactivation.items.find(
        (item) => item.deviceId === oldDevice.id,
      )!;
      expect(oldAfter).toMatchObject({
        imei: oldDevice.imei,
        unit: {
          code: 'SCOPE-U2',
          plate: 'SCOPE-02',
          isActive: false,
        },
      });
    });

    it('escalates the second consecutive day, acknowledges it, keeps the snapshot immutable after a late point and re-escalates on day three', async () => {
      const mainUnit = await createUnit('MAIN-U1', 'MAIN-01');
      const mainDevice = await createDevice(mainUnit.id);

      const day1CloseDate = '2026-12-10';
      const day2CloseDate = '2026-12-11';
      const day3CloseDate = '2026-12-12';

      const day1Run = await runDevicesDailyLine({
        pool,
        appTimezone: TZ,
        now: new Date('2026-12-11T15:00:00.000Z'), // 11 dic 09:00 local
      });
      expect(day1Run.generatedDates).toEqual([day1CloseDate]);
      const line1Before = (await dailyLine(day1CloseDate)).json() as DeviceDailyLine;
      expect(line1Before.items).toHaveLength(1);
      expect(line1Before.items[0]).toMatchObject({
        deviceId: mainDevice.id,
        neverReported: true,
        escalated: false,
      });

      const day2Run = await runDevicesDailyLine({
        pool,
        appTimezone: TZ,
        now: new Date('2026-12-12T15:00:00.000Z'), // 12 dic 09:00 local
      });
      expect(day2Run.generatedDates).toEqual([day2CloseDate]);
      const line2Before = (await dailyLine(day2CloseDate)).json() as DeviceDailyLine;
      expect(line2Before).toMatchObject({
        state: 'generada',
        closeDate: day2CloseDate,
        itemCount: 1,
        escalatedCount: 1,
      });
      expect(line2Before.items[0]).toMatchObject({
        deviceId: mainDevice.id,
        neverReported: true,
        escalated: true,
      });

      const pendingBefore = await app.inject({
        method: 'GET',
        url: '/api/v1/devices/escalations?status=pendiente',
        cookies: ownerAuth(),
      });
      expect(pendingBefore.statusCode).toBe(200);
      const firstEscalation = (pendingBefore.json() as DeviceEscalationList).items[0]!;
      expect(firstEscalation).toMatchObject({
        deviceId: mainDevice.id,
        unitId: mainUnit.id,
        imei: mainDevice.imei,
        closeDate: day2CloseDate,
        previousCloseDate: day1CloseDate,
        status: 'pendiente',
        acknowledgedBy: null,
        acknowledgedAt: null,
      });

      const boardPending = await app.inject({
        method: 'GET',
        url: '/api/v1/devices/board-summary',
        cookies: supervisorAuth(),
      });
      expect(boardPending.statusCode, boardPending.body).toBe(200);
      const boardPendingBody = boardPending.json() as DeviceBoardSummary;
      expect(boardPendingBody.dailyLine.closeDate).toBe(day2CloseDate);
      expect(boardPendingBody.pendingEscalations.map((item) => item.id)).toEqual([
        firstEscalation.id,
      ]);

      const ack = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/escalations/${firstEscalation.id}/ack`,
        cookies: supervisorAuth(),
        payload: {},
      });
      expect(ack.statusCode, ack.body).toBe(200);
      const acknowledged = ack.json() as DeviceEscalation;
      expect(acknowledged.status).toBe('atendido');
      expect(acknowledged.acknowledgedBy).toEqual({
        id: supervisor.userId,
        fullName: 'Sofía Línea Diaria',
      });
      expect(acknowledged.acknowledgedAt).toBeTruthy();
      expect(Math.abs(Date.parse(acknowledged.acknowledgedAt!) - Date.now())).toBeLessThan(
        60_000,
      );

      const ackAgain = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/escalations/${firstEscalation.id}/ack`,
        cookies: supervisorAuth(),
        payload: {},
      });
      expect(ackAgain.statusCode).toBe(409);
      expect(ackAgain.json().code).toBe('DEVICE_ESCALATION_ALREADY_ACKNOWLEDGED');

      const ownerAck = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/escalations/${firstEscalation.id}/ack`,
        cookies: ownerAuth(),
        payload: {},
      });
      expect(ownerAck.statusCode).toBe(403);
      expect(ownerAck.json().code).toBe('FORBIDDEN');

      // Punto atrasado con hora anterior al primer cierre (entra en la ventana
      // de la línea 1). No debe reescribir las líneas ya emitidas (OQ-E07-1).
      await insertDevicePoint(
        mainDevice.id,
        mainUnit.id,
        new Date('2026-12-11T01:00:00.000Z'),
      );

      const line1After = (await dailyLine(day1CloseDate)).json() as DeviceDailyLine;
      const line2After = (await dailyLine(day2CloseDate)).json() as DeviceDailyLine;
      expect(snapshotFields(line1After)).toEqual(snapshotFields(line1Before));
      expect(snapshotFields(line2After)).toEqual(snapshotFields(line2Before));

      const escalationsAfterLate = await app.inject({
        method: 'GET',
        url: '/api/v1/devices/escalations?status=todos',
        cookies: supervisorAuth(),
      });
      expect(escalationsAfterLate.statusCode).toBe(200);
      expect((escalationsAfterLate.json() as DeviceEscalationList).items).toEqual([
        acknowledged,
      ]);

      const day3Run = await runDevicesDailyLine({
        pool,
        appTimezone: TZ,
        now: new Date('2026-12-13T15:00:00.000Z'), // 13 dic 09:00 local
      });
      expect(day3Run.generatedDates).toEqual([day3CloseDate]);

      const line3 = (await dailyLine(day3CloseDate)).json() as DeviceDailyLine;
      expect(line3).toMatchObject({
        state: 'generada',
        closeDate: day3CloseDate,
        closedAt: '2026-12-13T02:00:00.000Z',
        windowStart: '2026-12-12T02:00:00.000Z',
        itemCount: 1,
        escalatedCount: 1,
      });
      expect(line3.items[0]).toMatchObject({
        deviceId: mainDevice.id,
        imei: mainDevice.imei,
        lastSeenAt: '2026-12-11T01:00:00.000Z',
        lastSeenAgeSeconds: 176400,
        neverReported: false,
        escalated: true,
      });

      const allEscalationsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/devices/escalations?status=todos',
        cookies: ownerAuth(),
      });
      expect(allEscalationsRes.statusCode).toBe(200);
      const allEscalations = (allEscalationsRes.json() as DeviceEscalationList).items;
      expect(allEscalations).toHaveLength(2);
      expect(allEscalations.map((item) => item.closeDate)).toEqual([
        day3CloseDate,
        day2CloseDate,
      ]);
      const secondEscalation = allEscalations[0]!;
      expect(secondEscalation).toMatchObject({
        deviceId: mainDevice.id,
        closeDate: day3CloseDate,
        previousCloseDate: day2CloseDate,
        status: 'pendiente',
        acknowledgedBy: null,
        acknowledgedAt: null,
      });
      expect(allEscalations[1]).toEqual(acknowledged);

      const pendingAfterReincidence = await app.inject({
        method: 'GET',
        url: '/api/v1/devices/escalations?status=pendiente',
        cookies: supervisorAuth(),
      });
      expect(
        (pendingAfterReincidence.json() as DeviceEscalationList).items.map((item) => item.id),
      ).toEqual([secondEscalation.id]);
      const attended = await app.inject({
        method: 'GET',
        url: '/api/v1/devices/escalations?status=atendido',
        cookies: supervisorAuth(),
      });
      expect((attended.json() as DeviceEscalationList).items.map((item) => item.id)).toEqual([
        firstEscalation.id,
      ]);

      const boardDay3 = await app.inject({
        method: 'GET',
        url: '/api/v1/devices/board-summary',
        cookies: ownerAuth(),
      });
      expect(boardDay3.statusCode, boardDay3.body).toBe(200);
      expect(boardDay3.json() as DeviceBoardSummary).toMatchObject({
        dailyLine: { closeDate: day3CloseDate, escalatedCount: 1 },
        pendingEscalations: [{ id: secondEscalation.id, closeDate: day3CloseDate }],
      });

      const ackSecond = await app.inject({
        method: 'POST',
        url: `/api/v1/devices/escalations/${secondEscalation.id}/ack`,
        cookies: supervisorAuth(),
        payload: {},
      });
      expect(ackSecond.statusCode, ackSecond.body).toBe(200);
      expect((ackSecond.json() as DeviceEscalation).status).toBe('atendido');
      const boardAfterAck = await app.inject({
        method: 'GET',
        url: '/api/v1/devices/board-summary',
        cookies: ownerAuth(),
      });
      expect((boardAfterAck.json() as DeviceBoardSummary).pendingEscalations).toEqual([]);

      // Trigger de escalamiento: no borra, no edita la instantánea y no reabre.
      await expect(
        pool.query(
          `UPDATE device_daily_line_escalations SET imei = '000000000000000' WHERE id = $1`,
          [firstEscalation.id],
        ),
      ).rejects.toThrow(/ya fue atendido|solo se permite/i);
      await expect(
        pool.query(
          `UPDATE device_daily_line_escalations
              SET status = 'pendiente', acknowledged_by = NULL, acknowledged_at = NULL
            WHERE id = $1`,
          [secondEscalation.id],
        ),
      ).rejects.toThrow(/ya fue atendido|solo se permite/i);
      await expect(
        pool.query(`DELETE FROM device_daily_line_escalations WHERE id = $1`, [
          secondEscalation.id,
        ]),
      ).rejects.toThrow(/no se borra/i);

      // El endpoint sin fecha devuelve la última línea generada.
      const latest = (await dailyLine(null)).json() as DeviceDailyLine;
      expect(latest.closeDate).toBe(day3CloseDate);
      expect(latest.latestCloseDate).toBe(day3CloseDate);
      expect(latest.hasAnyLine).toBe(true);

      await pool.query(`UPDATE devices SET is_active = false WHERE id = $1`, [mainDevice.id]);
      await pool.query(`UPDATE units SET is_active = false WHERE id = $1`, [mainUnit.id]);
    });

    it('uses a different configured close time, reports no_generada before close and handles historical gaps', async () => {
      await pool.query(
        `UPDATE company_settings SET corralon_expected_arrival = '18:00' WHERE id = 1`,
      );
      try {
        const run = await runDevicesDailyLine({
          pool,
          appTimezone: TZ,
          now: new Date('2026-12-14T23:00:00.000Z'), // 14 dic 17:00 local (antes de 18:00)
        });
        expect(run.closeTime).toBe('18:00');
        expect(run.generatedDates).toEqual(['2026-12-13']);

        const line = (await dailyLine('2026-12-13')).json() as DeviceDailyLine;
        expect(line).toMatchObject({
          state: 'generada',
          closeDate: '2026-12-13',
          closeTime: '18:00',
          timezone: TZ,
          closedAt: '2026-12-14T00:00:00.000Z',
          windowStart: '2026-12-13T00:00:00.000Z',
          itemCount: 0,
          empty: true,
        });
      } finally {
        await pool.query(
          `UPDATE company_settings SET corralon_expected_arrival = '20:00' WHERE id = 1`,
        );
      }

      const beforeClose = await loadDeviceDailyLine(
        pool,
        { date: '2026-12-18' },
        new Date('2026-12-18T19:00:00.000Z'), // 18 dic 13:00 local
        TZ,
      );
      expect(beforeClose).toMatchObject({
        state: 'no_generada',
        closeDate: '2026-12-18',
        hasAnyLine: true,
        latestCloseDate: '2026-12-13',
        closeTime: '20:00',
        timezone: TZ,
        scheduledCloseAt: '2026-12-19T02:00:00.000Z',
        closedAt: null,
        windowStart: null,
        generatedAt: null,
        itemCount: 0,
        escalatedCount: 0,
        empty: false,
        items: [],
      });

      const gap = await dailyLine('2026-12-06');
      expect(gap.statusCode, gap.body).toBe(200);
      expect(gap.json() as DeviceDailyLine).toMatchObject({
        state: 'no_generada',
        closeDate: '2026-12-06',
        hasAnyLine: true,
        latestCloseDate: '2026-12-13',
        empty: false,
        items: [],
      });

      const gapBeforeFirst = await dailyLine('2026-11-29');
      expect(gapBeforeFirst.statusCode).toBe(200);
      expect((gapBeforeFirst.json() as DeviceDailyLine).hasAnyLine).toBe(true);
    });
  },
);
