import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { ERROR_CODES, type SyncRequest, type SyncResponse } from '@geokontrol/core';
import { classifyPreferred as telemetryClassifyPreferred } from '@geokontrol/telemetry';
import { SESSION_COOKIE_NAME } from '../../src/auth/session.js';
import {
  TEST_DB_URL,
  createIntegrationEnvironment,
  createSessionUser,
  ensureCorralon,
  insertPoint,
  type IntegrationEnvironment,
} from '../support/index.js';

const MOBILE_HEADERS = {
  'x-gk-app-version': '1.0.0',
  'x-gk-app-build': '1',
};

const UUID7 = {
  sig: '01950000-0000-7000-8000-000000030001',
  event: '01950000-0000-7000-8000-000000030002',
  p1: '01950000-0000-7000-8000-000000030011',
  p2: '01950000-0000-7000-8000-000000030012',
  p3: '01950000-0000-7000-8000-000000030013',
  p4: '01950000-0000-7000-8000-000000030014',
  quarantine: '01950000-0000-7000-8000-000000030021',
  concurrency: '01950000-0000-7000-8000-000000030031',
  closed: '01950000-0000-7000-8000-000000030041',
  outside: '01950000-0000-7000-8000-000000030042',
  unpublished: '01950000-0000-7000-8000-000000030043',
  cancel: '01950000-0000-7000-8000-000000030044',
  assigned: '01950000-0000-7000-8000-000000030045',
  oldDate: '01950000-0000-7000-8000-000000030046',
  futureDate: '01950000-0000-7000-8000-000000030047',
  prefCovered: '01950000-0000-7000-8000-000000030051',
  prefUncovered: '01950000-0000-7000-8000-000000030052',
  effectClose: '01950000-0000-7000-8000-000000030061',
  recalc: '01950000-0000-7000-8000-000000030071',
  discard: '01950000-0000-7000-8000-000000030081',
  noFix: '01950000-0000-7000-8000-000000030091',
  quarantineOther: '01950000-0000-7000-8000-000000030092',
};
const UUID4 = '550e8400-e29b-41d4-a716-446655440000';

function point(
  id: string,
  tripId: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    tripId,
    capturedAt: '2026-12-25T11:31:00.000Z',
    lat: 21.1219,
    lng: -101.6824,
    accuracyM: 18,
    speedKmh: 32.5,
    headingDeg: 90,
    hasFix: true,
    ...overrides,
  };
}

function queue(overrides: Record<string, unknown> = {}) {
  return {
    total: 0,
    pending: 0,
    error: 0,
    byType: { deliveries: 0, points: 0, closeSignals: 0 },
    oldestAt: null,
    ...overrides,
  };
}

function signature(overrides: Record<string, unknown> = {}) {
  return {
    id: UUID7.sig,
    capturedAt: '2026-12-25T11:29:00.000Z',
    viewBoxWidth: 1000,
    viewBoxHeight: 400,
    strokes: [
      [
        [10.25, 20],
        [30.5, 40.75],
        [50, 60],
      ],
    ],
    ...overrides,
  };
}

function event(tripId: string, orderId: string, overrides: Record<string, unknown> = {}) {
  return {
    id: UUID7.event,
    tripId,
    orderId,
    signatureId: UUID7.sig,
    occurredAt: '2026-12-25T11:30:00.000Z',
    recipientName: 'Ana Torres',
    recipientRole: 'Encargada de obra',
    recipientNote: null,
    missingItemsNote: 'Faltó 1 bulto de cemento',
    ...overrides,
  };
}

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration — E03-S3 cola offline, GPS de respaldo y sincronización',
  () => {
    let env!: IntegrationEnvironment;
    let pool: Pool;
    let app: FastifyInstance;
    let currentNow = new Date('2026-12-25T12:00:00.000Z');

    let supervisor: { userId: string; cookie: string };
    let dueno: { userId: string; cookie: string };
    let vendedor: { userId: string; cookie: string };
    let administrador: { userId: string; cookie: string };

    let operatorId: string;
    let orderActive: string;

    let tripActive: string;
    let tripClosedFrozen: string;
    let tripCancelled: string;
    let tripAssigned: string;
    let tripOtherUnit: string;
    let tripUnpublished: string;
    let tripRecalc: string;
    let tripEffect: string;
    let tripPref: string;
    let tripDiscard: string;
    let tripRevoked: string;
    let unitActive: string;
    let unitClosed: string;
    let unitCancelled: string;
    let unitAssigned: string;
    let unitOther: string;
    let unitRecalc: string;
    let unitEffect: string;
    let unitPref: string;
    let unitDiscard: string;
    let unitRevoked: string;
    let unitUnpublished: string;
    let corralonId: string;

    let deviceActive: { id: string; token: string; clientId: string };
    let deviceClosed: { id: string; token: string; clientId: string };
    let deviceCancelled: { id: string; token: string; clientId: string };
    let deviceAssigned: { id: string; token: string; clientId: string };
    let deviceOther: { id: string; token: string; clientId: string };
    let deviceRecalc: { id: string; token: string; clientId: string };
    let deviceEffect: { id: string; token: string; clientId: string };
    let devicePref: { id: string; token: string; clientId: string };
    let deviceDiscard: { id: string; token: string; clientId: string };
    let deviceRevoked: { id: string; token: string; clientId: string };

    const supervisorCookies = () => ({ [SESSION_COOKIE_NAME]: supervisor.cookie });
    const mobileHeaders = (token: string, extra: Record<string, string> = {}) => ({
      ...MOBILE_HEADERS,
      authorization: `Bearer ${token}`,
      ...extra,
    });

    async function insertOrder(folio: string, status = 'asignado'): Promise<string> {
      const customer = await pool.query<{ id: string }>(
        `INSERT INTO customers (name, normalized_name, phone, created_by)
         VALUES ('Cliente S3', 'cliente s3', '5550000000', $1) RETURNING id`,
        [supervisor.userId],
      );
      const pointRow = await pool.query<{ id: string }>(
        `INSERT INTO delivery_points (
           customer_id, address_text, lat, lng, last_verified_at, created_by, updated_by
         ) VALUES ($1, 'Calle S3 100', 21.11, -101.63, now(), $2, $2) RETURNING id`,
        [customer.rows[0]!.id, supervisor.userId],
      );
      const validation = await pool.query<{ id: string }>(
        `INSERT INTO osrm_validations (
           requested_by, origin_lat, origin_lng, dest_lat, dest_lng, outcome,
           eta_seconds, distance_meters, snap_distance_meters, http_status
         ) VALUES ($1, 21.10, -101.62, 21.11, -101.63, 'ruta_disponible', 1200, 15000, 20, 200)
         RETURNING id`,
        [supervisor.userId],
      );
      const order = await pool.query<{ id: string }>(
        `INSERT INTO orders (
           erp_folio, probable_delivery_date, customer_id, customer_name_snapshot,
           delivery_point_id, delivery_address_snapshot, delivery_references_snapshot,
           delivery_lat, delivery_lng, contact_phone, delivery_window_text,
           dist_center_lat, dist_center_lng, initial_eta_seconds, initial_distance_meters,
           osrm_snap_distance_meters, osrm_validation_id, status, created_by
         ) VALUES (
           $1, DATE '2026-12-25', $2, 'Cliente S3',
           $3, 'Calle S3 100', 'Portón azul',
           21.11, -101.63, '5550000000', '09:00 a 14:00',
           21.10, -101.62, 1200, 15000,
           20, $4, $5, $6
         ) RETURNING id`,
        [
          folio,
          customer.rows[0]!.id,
          pointRow.rows[0]!.id,
          validation.rows[0]!.id,
          status,
          supervisor.userId,
        ],
      );
      return order.rows[0]!.id;
    }

    async function insertUnit(code: string): Promise<string> {
      const result = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate, created_by) VALUES ($1, $2, $3) RETURNING id`,
        [code, `S3-${code.slice(-2)}`, supervisor.userId],
      );
      return result.rows[0]!.id;
    }

    async function insertTrip(
      tripNumber: number,
      unitId: string,
      status: string,
      times: {
        plannedDepartureAt?: string;
        plannedReturnAt?: string;
        startedAt?: string | null;
        closedAt?: string | null;
        cancelledAt?: string | null;
      } = {},
    ): Promise<string> {
      const dep = times.plannedDepartureAt ?? '2026-12-25T11:00:00.000Z';
      const ret = times.plannedReturnAt ?? '2026-12-25T13:00:00.000Z';
      const started =
        times.startedAt !== undefined
          ? times.startedAt
          : status === 'en_curso' || status === 'cerrado' || status === 'cancelado'
            ? '2026-12-25T11:00:00.000Z'
            : null;
      const closed = times.closedAt !== undefined ? times.closedAt : null;
      const cancelled = times.cancelledAt !== undefined ? times.cancelledAt : null;
      const result = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, closed_at, cancelled_at,
           created_by
         ) VALUES (
           DATE '2026-12-25', $1, $2, $3, $4,
           $5, $6, $7, $8, $9, $10
         ) RETURNING id`,
        [
          tripNumber,
          unitId,
          operatorId,
          status,
          dep,
          ret,
          started,
          closed,
          cancelled,
          supervisor.userId,
        ],
      );
      return result.rows[0]!.id;
    }

    async function pairDevice(tripId: string, alias: string) {
      const created = await app.inject({
        method: 'POST',
        url: '/api/v1/mobile-devices',
        cookies: supervisorCookies(),
        payload: { tripId, alias },
      });
      expect(created.statusCode).toBe(201);
      const body = created.json();
      const clientId = crypto.randomUUID();
      const redeemed = await app.inject({
        method: 'POST',
        url: '/api/v1/mobile/pairing/redeem',
        headers: MOBILE_HEADERS,
        remoteAddress: `10.40.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}`,
        payload: {
          code: body.pairingCode.code,
          clientId,
          deviceModel: 'Pixel 8',
          osVersion: 'Android 15',
        },
      });
      expect(redeemed.statusCode).toBe(200);
      return {
        id: body.device.id as string,
        token: redeemed.json().credential as string,
        clientId,
      };
    }

    async function sync(token: string, body: Record<string, unknown>) {
      return app.inject({
        method: 'POST',
        url: '/api/v1/mobile/sync',
        headers: mobileHeaders(token),
        payload: body,
      });
    }

    async function queueStatus(token: string, q: Record<string, unknown>) {
      return app.inject({
        method: 'POST',
        url: '/api/v1/mobile/queue-status',
        headers: mobileHeaders(token),
        payload: { queue: q },
      });
    }

    beforeAll(async () => {
      env = await createIntegrationEnvironment({ mobileNow: () => currentNow });
      pool = env.pool;
      app = env.app;
      corralonId = await ensureCorralon(pool, {
        name: 'Corralón S3',
        lat: 21.10421,
        lng: -101.62184,
        radiusM: 200,
      });

      supervisor = await createSessionUser(pool, {
        username: 's.s3',
        fullName: 'Supervisora S3',
        role: 'supervisor',
        password: 'S3Password123!',
      });
      dueno = await createSessionUser(pool, {
        username: 'd.s3',
        fullName: 'Dueño S3',
        role: 'dueno',
        password: 'S3Password123!',
      });
      vendedor = await createSessionUser(pool, {
        username: 'v.s3',
        fullName: 'Vendedor S3',
        role: 'vendedor',
        password: 'S3Password123!',
      });
      administrador = await createSessionUser(pool, {
        username: 'a.s3',
        fullName: 'Administrador S3',
        role: 'administrador',
        password: 'S3Password123!',
      });

      const operator = await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name, created_by) VALUES ('Luis S3', $1) RETURNING id`,
        [supervisor.userId],
      );
      operatorId = operator.rows[0]!.id;
      orderActive = await insertOrder('ERP-S3-001');

      unitActive = await insertUnit('US3-01');
      unitClosed = await insertUnit('US3-02');
      unitCancelled = await insertUnit('US3-03');
      unitAssigned = await insertUnit('US3-04');
      unitOther = await insertUnit('US3-05');
      unitRecalc = await insertUnit('US3-06');
      unitEffect = await insertUnit('US3-07');
      unitPref = await insertUnit('US3-08');
      unitDiscard = await insertUnit('US3-09');
      unitRevoked = await insertUnit('US3-10');
      unitUnpublished = await insertUnit('US3-11');

      tripActive = await insertTrip(301, unitActive, 'en_curso');
      tripClosedFrozen = await insertTrip(302, unitClosed, 'en_curso');
      tripCancelled = await insertTrip(303, unitCancelled, 'en_curso');
      tripAssigned = await insertTrip(304, unitAssigned, 'asignado', {
        startedAt: null,
      });
      tripOtherUnit = await insertTrip(305, unitOther, 'en_curso');
      tripUnpublished = await insertTrip(306, unitUnpublished, 'en_curso');
      tripRecalc = await insertTrip(307, unitRecalc, 'en_curso', {
        plannedDepartureAt: '2026-12-25T11:30:00.000Z',
        plannedReturnAt: '2026-12-25T13:00:00.000Z',
        startedAt: '2026-12-25T11:30:00.000Z',
      });
      tripEffect = await insertTrip(308, unitEffect, 'en_curso', {
        plannedDepartureAt: '2026-12-25T11:00:00.000Z',
        plannedReturnAt: '2026-12-25T12:00:00.000Z',
        startedAt: '2026-12-25T11:00:00.000Z',
      });
      tripPref = await insertTrip(309, unitPref, 'en_curso');
      tripDiscard = await insertTrip(310, unitDiscard, 'en_curso');
      tripRevoked = await insertTrip(311, unitRevoked, 'en_curso');

      const stopActive = await pool.query<{ id: string }>(
        `INSERT INTO trip_stops (
           trip_id, sequence, stop_type, label, lat, lng
         ) VALUES ($1, 1, 'entrega', 'Cliente S3', 21.11, -101.63) RETURNING id`,
        [tripActive],
      );
      await pool.query(
        `INSERT INTO trip_stop_orders (trip_stop_id, order_id) VALUES ($1, $2)`,
        [stopActive.rows[0]!.id, orderActive],
      );

      deviceActive = await pairDevice(tripActive, 'Teléfono S3 Activo');
      deviceClosed = await pairDevice(tripClosedFrozen, 'Teléfono S3 Cerrado');
      deviceCancelled = await pairDevice(tripCancelled, 'Teléfono S3 Cancelado');
      deviceAssigned = await pairDevice(tripAssigned, 'Teléfono S3 Asignado');
      deviceOther = await pairDevice(tripOtherUnit, 'Teléfono S3 Otra Unidad');
      deviceRecalc = await pairDevice(tripRecalc, 'Teléfono S3 Recálculo');
      deviceEffect = await pairDevice(tripEffect, 'Teléfono S3 Cierre');
      devicePref = await pairDevice(tripPref, 'Teléfono S3 Preferencia');
      deviceDiscard = await pairDevice(tripDiscard, 'Teléfono S3 Descarte');
      deviceRevoked = await pairDevice(tripRevoked, 'Teléfono S3 Revocado');

      // Publicación manual para probar el rechazo por unidad aunque el viaje
      // conste publicado en el teléfono.
      await pool.query(
        `INSERT INTO mobile_publications (mobile_device_id, trip_id)
         VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [deviceActive.id, tripOtherUnit],
      );

      await pool.query(
        `UPDATE trips SET status = 'cerrado', closed_at = '2026-12-25T11:55:00.000Z',
                closed_by = $2, close_source = 'manual'
          WHERE id = $1`,
        [tripClosedFrozen, supervisor.userId],
      );
      await pool.query(
        `INSERT INTO trip_verdicts (
           trip_id, verdict, coverage_ratio, threshold, rule_version, frozen_at
         ) VALUES ($1, 'completo', 0.95, 0.80, 1, now())`,
        [tripClosedFrozen],
      );
      await pool.query(
        `UPDATE trips SET status = 'cancelado', cancelled_at = '2026-12-25T11:10:00.000Z'
          WHERE id = $1`,
        [tripCancelled],
      );
      await pool.query(
        `UPDATE trips SET status = 'cerrado', closed_at = '2026-12-25T11:55:00.000Z',
                closed_by = $2, close_source = 'manual'
          WHERE id = $1`,
        [tripRecalc, supervisor.userId],
      );

      const revoked = await app.inject({
        method: 'POST',
        url: `/api/v1/mobile-devices/${deviceRevoked.id}/revoke`,
        cookies: supervisorCookies(),
      });
      expect(revoked.statusCode).toBe(200);
    }, 120_000);

    afterAll(async () => {
      await env?.close();
    }, 30_000);

    it('rejects invalid batches, roles/version/size, malformed closeSignals and array limits without mutating telemetry', async () => {
      currentNow = new Date('2026-12-25T12:00:00.000Z');
      const before = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM telemetry_points`,
      );

      const badQueue = await sync(deviceActive.token, {
        deviceNow: currentNow.toISOString(),
        queue: queue({ total: 2, pending: 1, error: 0 }),
        points: [],
      });
      expect(badQueue.statusCode).toBe(400);
      expect(badQueue.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);

      for (const badPoint of [
        point(UUID7.p1, tripActive, { lat: 91 }),
        point(UUID7.p1, tripActive, { lng: -181 }),
        point(UUID7.p1, tripActive, { accuracyM: -1 }),
        point(UUID7.p1, tripActive, { headingDeg: 360 }),
        point(UUID4, tripActive),
        point(UUID7.p1, tripActive, { hasFix: 'sí' }),
        { id: UUID7.p1 },
      ]) {
        const res = await sync(deviceActive.token, {
          deviceNow: currentNow.toISOString(),
          queue: queue(),
          points: [badPoint],
        });
        expect(res.statusCode).toBe(400);
        expect(res.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);
      }

      const tooManyPoints = await sync(deviceActive.token, {
        deviceNow: currentNow.toISOString(),
        queue: queue(),
        points: Array.from({ length: 301 }, (_, index) =>
          point(`01950000-0000-7000-8000-${String(400000 + index).padStart(12, '0')}`, tripActive),
        ),
      });
      expect(tooManyPoints.statusCode).toBe(400);
      expect(tooManyPoints.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);

      const tooManyEvents = await sync(deviceActive.token, {
        deviceNow: currentNow.toISOString(),
        queue: queue(),
        events: Array.from({ length: 26 }, () => ({ id: UUID7.event })),
      });
      expect(tooManyEvents.statusCode).toBe(400);
      expect(tooManyEvents.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);

      const closeSignal = await sync(deviceActive.token, {
        deviceNow: currentNow.toISOString(),
        queue: queue(),
        closeSignals: [{ id: UUID7.p1, tripId: tripActive }],
      });
      expect(closeSignal.statusCode).toBe(400);
      expect(closeSignal.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);
      expect(
        Object.keys(closeSignal.json().fields as Record<string, string[]>).some((key) =>
          key.startsWith('closeSignals'),
        ),
      ).toBe(true);

      const oldVersion = await sync(deviceActive.token, {
        deviceNow: currentNow.toISOString(),
        queue: queue(),
      });
      expect(oldVersion.statusCode).toBe(200);
      const oldApp = await app.inject({
        method: 'POST',
        url: '/api/v1/mobile/sync',
        headers: mobileHeaders(deviceActive.token, {
          'x-gk-app-version': '0.9.0',
          'x-gk-app-build': '1',
        }),
        payload: { deviceNow: currentNow.toISOString(), queue: queue() },
      });
      expect(oldApp.statusCode).toBe(426);
      expect(oldApp.json().code).toBe(ERROR_CODES.APP_UPDATE_REQUIRED);

      for (const cookie of [dueno.cookie, vendedor.cookie, administrador.cookie, supervisor.cookie]) {
        const cookieOnMobile = await app.inject({
          method: 'POST',
          url: '/api/v1/mobile/sync',
          cookies: { [SESSION_COOKIE_NAME]: cookie },
          headers: MOBILE_HEADERS,
          payload: { deviceNow: currentNow.toISOString(), queue: queue() },
        });
        expect(cookieOnMobile.statusCode).toBe(401);
      }

      const revoked = await sync(deviceRevoked.token, {
        deviceNow: currentNow.toISOString(),
        queue: queue(),
      });
      expect(revoked.statusCode).toBe(401);
      expect(revoked.json().code).toBe(ERROR_CODES.MOBILE_DEVICE_REVOKED);

      const tooLarge = await app.inject({
        method: 'POST',
        url: '/api/v1/mobile/sync',
        headers: {
          ...mobileHeaders(deviceActive.token),
          'content-type': 'application/json',
        },
        payload: JSON.stringify({ padding: 'x'.repeat(2_100_000) }),
      });
      expect(tooLarge.statusCode).toBe(413);
      expect(tooLarge.json().code).toBe(ERROR_CODES.PAYLOAD_TOO_LARGE);

      const after = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM telemetry_points`,
      );
      expect(after.rows[0]!.count).toBe(before.rows[0]!.count);
      expect(await pool.query(`SELECT point_id FROM mobile_point_clock_audit`)).toMatchObject({
        rows: [],
      });
    });

    it('saves a mixed batch with corrected clock, phone points through E05, audit, precision and coverage preference', async () => {
      currentNow = new Date('2026-12-25T12:00:00.000Z');
      const deviceNow = '2026-12-25T11:45:00.000Z'; // offset +15 min
      const localizerTime = new Date('2026-12-25T11:46:00.000Z');

      // Localizador que cubre el primer punto del teléfono (misma hora ±90 s y <50 m).
      const localizerId = await insertPoint(pool, {
        unitId: unitPref,
        at: localizerTime,
        lat: 21.2001,
        lng: -101.5001,
        source: 'localizador',
        valid: true,
      });

      const response = await sync(devicePref.token, {
        deviceNow,
        queue: queue({
          total: 2,
          pending: 2,
          error: 0,
          byType: { deliveries: 0, points: 2, closeSignals: 0 },
          oldestAt: '2026-12-25T11:31:00.000Z',
        }),
        points: [
          point(UUID7.prefCovered, tripPref, {
            capturedAt: '2026-12-25T11:31:00.000Z',
            lat: 21.2,
            lng: -101.5,
            accuracyM: 12,
            speedKmh: 21.5,
            headingDeg: 45,
          }),
          point(UUID7.prefUncovered, tripPref, {
            capturedAt: '2026-12-25T11:32:00.000Z',
            lat: 21.2006,
            lng: -101.5006,
            accuracyM: 30,
            speedKmh: 8,
            headingDeg: 120,
          }),
        ],
      });
      expect(response.statusCode).toBe(200);
      const prefJson = response.json() as SyncResponse;
      expect(prefJson.clockOffsetMs).toBe(900_000);
      expect(prefJson.results.points.map((p) => p.status)).toEqual([
        'sincronizado',
        'sincronizado',
      ]);
      const prefRows = await pool.query<{
        id: string;
        source: string;
        origin_time: Date;
        lat: string;
        lng: string;
        valid: boolean;
      }>(
        `SELECT id, source, origin_time, lat, lng, valid
           FROM telemetry_points
          WHERE unit_id = $1
          ORDER BY origin_time ASC, source ASC`,
        [unitPref],
      );
      const classified = telemetryClassifyPreferred(
        prefRows.rows.map((row) => ({
          source: row.source as 'localizador' | 'telefono',
          originTime: new Date(row.origin_time),
          lat: Number(row.lat),
          lng: Number(row.lng),
          valid: row.valid,
        })),
      );
      const locIndex = prefRows.rows.findIndex((row) => row.id === localizerId);
      expect(classified[locIndex]).toBe(true);
      const coveredRowIndex = prefRows.rows.findIndex(
        (row) => row.source === 'telefono' && row.origin_time.toISOString() === '2026-12-25T11:46:00.000Z',
      );
      expect(coveredRowIndex).toBeGreaterThanOrEqual(0);
      expect(classified[coveredRowIndex]).toBe(false);

      // Lote mixto principal: evento + firma + puntos con el mismo offset.
      const mixed = await sync(deviceActive.token, {
        deviceNow,
        queue: queue({
          total: 4,
          pending: 4,
          error: 0,
          byType: { deliveries: 1, points: 3, closeSignals: 0 },
          oldestAt: '2026-12-25T11:29:00.000Z',
        }),
        signatures: [signature()],
        events: [event(tripActive, orderActive)],
        points: [
          point(UUID7.p1, tripActive, { capturedAt: '2026-12-25T11:31:00.000Z', lat: 21.1219, lng: -101.6824 }),
          point(UUID7.p2, tripActive, {
            capturedAt: '2026-12-25T11:32:00.000Z',
            lat: 21.1221,
            lng: -101.6822,
            accuracyM: 100,
          }),
          point(UUID7.p3, tripActive, {
            capturedAt: '2026-12-25T11:33:00.000Z',
            lat: 21.123,
            lng: -101.681,
            accuracyM: 101,
          }),
        ],
      });
      expect(mixed.statusCode).toBe(200);
      const mixedJson = mixed.json() as SyncResponse;
      expect(mixedJson.clockOffsetMs).toBe(900_000);
      expect(mixedJson.serverTime).toBe('2026-12-25T12:00:00.000Z');
      expect(mixedJson.results.events).toEqual([
        { id: UUID7.event, status: 'sincronizado', duplicate: false },
      ]);
      expect(mixedJson.results.points).toHaveLength(3);
      expect(mixedJson.results.points.every((p) => p.status === 'sincronizado' && !p.duplicate)).toBe(true);
      const p1PointId = mixedJson.results.points[0]!.pointId!;
      expect(p1PointId).toMatch(/^[0-9a-f-]{36}$/);

      const points = await pool.query<{
        id: string;
        unit_id: string;
        device_id: string | null;
        source: string;
        origin_time: Date;
        lat: string;
        lng: string;
        valid: boolean;
        accuracy_m: number | null;
        speed_kmh: string | null;
        heading_deg: number | null;
      }>(
        `SELECT id, unit_id, device_id, source, origin_time, lat, lng, valid,
                accuracy_m, speed_kmh, heading_deg
           FROM telemetry_points
          WHERE unit_id = $1
          ORDER BY origin_time ASC`,
        [unitActive],
      );
      expect(points.rows).toHaveLength(3);
      const p1 = points.rows[0]!;
      expect(p1.id).toBe(p1PointId);
      expect(p1).toMatchObject({
        unit_id: unitActive,
        device_id: null,
        source: 'telefono',
        valid: true,
        accuracy_m: 18,
        heading_deg: 90,
      });
      expect(p1.origin_time.toISOString()).toBe('2026-12-25T11:46:00.000Z');
      expect(Number(p1.speed_kmh)).toBe(32.5);
      expect(points.rows[1]!.valid).toBe(true);
      expect(points.rows[1]!.origin_time.toISOString()).toBe('2026-12-25T11:47:00.000Z');
      expect(points.rows[2]!.valid).toBe(false);
      expect(points.rows[2]!.origin_time.toISOString()).toBe('2026-12-25T11:48:00.000Z');

      // La posición viva avanza con el punto de 100 m, no con el de 101 m.
      const live = await pool.query<{ lat: string; lng: string; source: string }>(
        `SELECT lat, lng, source FROM unit_live_position WHERE unit_id = $1`,
        [unitActive],
      );
      expect(live.rows[0]!.source).toBe('telefono');
      expect(Number(live.rows[0]!.lat)).toBeCloseTo(21.1221, 4);
      expect(Number(live.rows[0]!.lng)).toBeCloseTo(-101.6822, 4);

      // Auditoría de reloj crudo + offset + corregido.
      const audits = await pool.query<{
        point_id: string;
        mobile_device_id: string;
        mobile_credential_id: string;
        unit_id: string;
        device_captured_at: Date;
        clock_offset_ms: number;
        origin_time: Date;
      }>(
        `SELECT point_id, mobile_device_id, mobile_credential_id, unit_id,
                device_captured_at, clock_offset_ms, origin_time
           FROM mobile_point_clock_audit
          WHERE unit_id = $1
          ORDER BY origin_time ASC`,
        [unitActive],
      );
      expect(audits.rows).toHaveLength(3);
      expect(audits.rows[0]).toMatchObject({
        point_id: p1PointId,
        mobile_device_id: deviceActive.id,
        unit_id: unitActive,
        clock_offset_ms: 900_000,
      });
      expect(audits.rows[0]!.mobile_credential_id).toBeTruthy();
      expect(audits.rows[0]!.device_captured_at.toISOString()).toBe('2026-12-25T11:31:00.000Z');
      expect(audits.rows[0]!.origin_time.toISOString()).toBe('2026-12-25T11:46:00.000Z');

      // Evento y firma con reloj corregido (E03-S2 integrado al lote mixto).
      const eventRow = await pool.query<{
        occurred_at: Date;
        device_occurred_at: Date;
        clock_offset_ms: number;
      }>(
        `SELECT occurred_at, device_occurred_at, clock_offset_ms
           FROM delivery_events WHERE id = $1`,
        [UUID7.event],
      );
      expect(eventRow.rows[0]!.occurred_at.toISOString()).toBe('2026-12-25T11:45:00.000Z');
      expect(eventRow.rows[0]!.device_occurred_at.toISOString()).toBe('2026-12-25T11:30:00.000Z');
      expect(Number(eventRow.rows[0]!.clock_offset_ms)).toBe(900_000);

      // Reintento con otro id de cola pero mismo contenido: duplicado por llave E05.
      const retry = await sync(deviceActive.token, {
        deviceNow,
        queue: queue({ total: 1, pending: 1, error: 0, byType: { deliveries: 0, points: 1, closeSignals: 0 } }),
        points: [
          point(UUID7.p4, tripActive, {
            capturedAt: '2026-12-25T11:31:00.000Z',
            lat: 21.1219,
            lng: -101.6824,
          }),
        ],
      });
      expect(retry.statusCode).toBe(200);
      const retryJson = retry.json() as SyncResponse;
      expect(retryJson.results.points[0]).toMatchObject({
        id: UUID7.p4,
        status: 'sincronizado',
        duplicate: true,
        pointId: null,
      });
      const countsAfterRetry = await pool.query<{ points: string; audits: string }>(
        `SELECT (SELECT count(*)::text FROM telemetry_points WHERE unit_id = $1) AS points,
                (SELECT count(*)::text FROM mobile_point_clock_audit WHERE unit_id = $1) AS audits`,
        [unitActive],
      );
      expect(countsAfterRetry.rows[0]).toEqual({ points: '3', audits: '3' });

      // Acuse de descarte y actualización de contacto/sync del teléfono.
      const deviceRow = await pool.query<{
        last_contact_at: Date;
        last_sync_at: Date;
        last_queue_count: number;
        last_queue_points: number;
      }>(
        `SELECT last_contact_at, last_sync_at, last_queue_count, last_queue_points
           FROM mobile_devices WHERE id = $1`,
        [deviceActive.id],
      );
      expect(deviceRow.rows[0]).toMatchObject({
        last_queue_count: 1,
        last_queue_points: 1,
      });
      expect(deviceRow.rows[0]!.last_contact_at.toISOString()).toBe('2026-12-25T12:00:00.000Z');
      expect(deviceRow.rows[0]!.last_sync_at.toISOString()).toBe('2026-12-25T12:00:00.000Z');
    });

    it('handles quarantine, closed/frozen/cancelled/assigned trips, outside unit and extreme dates', async () => {
      currentNow = new Date('2026-12-25T12:00:00.000Z');
      const deviceNow = currentNow.toISOString();
      const quarantine = await sync(deviceActive.token, {
        deviceNow,
        queue: queue({ total: 1, pending: 1, error: 0, byType: { deliveries: 0, points: 1, closeSignals: 0 } }),
        points: [
          point(UUID7.quarantine, tripActive, {
            capturedAt: '2027-06-01T10:00:00.000Z',
            lat: 21.2,
            lng: -101.5,
          }),
        ],
      });
      expect(quarantine.statusCode).toBe(200);
      const quarantineResult = (quarantine.json() as SyncResponse).results.points[0]!;
      expect(quarantineResult).toMatchObject({
        id: UUID7.quarantine,
        status: 'error',
        duplicate: false,
        pointId: null,
        code: ERROR_CODES.TELEMETRY_QUARANTINED,
      });
      expect(quarantineResult.message).toContain('fuera_de_ventana');
      const quarantineRow = await pool.query<{ source: string; reason: string; payload: Record<string, unknown> }>(
        `SELECT source, reason, payload
           FROM telemetry_quarantine
          WHERE source = 'telefono' AND imei IS NULL
          ORDER BY received_at DESC LIMIT 1`,
      );
      expect(quarantineRow.rows[0]).toMatchObject({
        source: 'telefono',
        reason: 'fuera_de_ventana',
      });
      expect(quarantineRow.rows[0]!.payload.id).toBe(UUID7.quarantine);
      const quarantineRetry = await sync(deviceActive.token, {
        deviceNow,
        queue: queue({ total: 1, pending: 1, error: 0, byType: { deliveries: 0, points: 1, closeSignals: 0 } }),
        points: [
          point(UUID7.quarantine, tripActive, {
            capturedAt: '2027-06-01T10:00:00.000Z',
            lat: 21.2,
            lng: -101.5,
          }),
        ],
      });
      expect((quarantineRetry.json() as SyncResponse).results.points[0]).toMatchObject({
        status: 'error',
        code: ERROR_CODES.TELEMETRY_QUARANTINED,
      });

      // Otro teléfono con la misma hora de cuarentena no colisiona en crudo.
      const quarantineOther = await sync(devicePref.token, {
        deviceNow,
        queue: queue({ total: 1, pending: 1, error: 0, byType: { deliveries: 0, points: 1, closeSignals: 0 } }),
        points: [
          point(UUID7.quarantineOther, tripPref, {
            capturedAt: '2027-06-01T10:00:00.000Z',
            lat: 21.3,
            lng: -101.4,
          }),
        ],
      });
      expect((quarantineOther.json() as SyncResponse).results.points[0]).toMatchObject({
        status: 'error',
        code: ERROR_CODES.TELEMETRY_QUARANTINED,
      });
      const quarantineCount = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count
           FROM telemetry_quarantine
          WHERE source = 'telefono'
            AND imei IS NULL
            AND origin_time = '2027-06-01T10:00:00.000Z'`,
      );
      expect(Number(quarantineCount.rows[0]!.count)).toBeGreaterThanOrEqual(2);

      const denied = await sync(deviceActive.token, {
        deviceNow,
        queue: queue({ total: 6, pending: 6, error: 0, byType: { deliveries: 0, points: 6, closeSignals: 0 } }),
        points: [
          point(UUID7.outside, tripOtherUnit, { capturedAt: '2026-12-25T11:30:00.000Z' }),
          point(UUID7.unpublished, tripUnpublished, { capturedAt: '2026-12-25T11:30:00.000Z' }),
          point(UUID7.oldDate, tripActive, { capturedAt: '1970-01-01T00:00:00.000Z' }),
          point(UUID7.futureDate, tripActive, { capturedAt: '9999-12-31T23:59:59.000Z' }),
        ],
      });
      expect(denied.statusCode).toBe(200);
      const deniedResults = (denied.json() as SyncResponse).results.points;
      expect(deniedResults[0]).toMatchObject({ id: UUID7.outside, code: ERROR_CODES.SYNC_ITEM_OUTSIDE_AUTHORIZED_UNIT });
      expect(deniedResults[1]).toMatchObject({ id: UUID7.unpublished, code: ERROR_CODES.SYNC_ITEM_OUTSIDE_AUTHORIZED_UNIT });
      expect(deniedResults[2]).toMatchObject({ id: UUID7.oldDate, code: ERROR_CODES.TELEMETRY_QUARANTINED });
      expect(deniedResults[3]).toMatchObject({ id: UUID7.futureDate, code: ERROR_CODES.TELEMETRY_QUARANTINED });

      const cancelled = await sync(deviceCancelled.token, {
        deviceNow,
        queue: queue({ total: 1, pending: 1, error: 0, byType: { deliveries: 0, points: 1, closeSignals: 0 } }),
        points: [point(UUID7.cancel, tripCancelled)],
      });
      expect((cancelled.json() as SyncResponse).results.points[0]).toMatchObject({
        status: 'error',
        code: ERROR_CODES.DELIVERY_TRIP_CANCELLED,
      });
      const assigned = await sync(deviceAssigned.token, {
        deviceNow,
        queue: queue({ total: 1, pending: 1, error: 0, byType: { deliveries: 0, points: 1, closeSignals: 0 } }),
        points: [point(UUID7.assigned, tripAssigned)],
      });
      expect((assigned.json() as SyncResponse).results.points[0]).toMatchObject({
        status: 'error',
        code: ERROR_CODES.DELIVERY_TRIP_NOT_STARTED,
      });

      const closed = await sync(deviceClosed.token, {
        deviceNow,
        queue: queue({ total: 1, pending: 1, error: 0, byType: { deliveries: 0, points: 1, closeSignals: 0 } }),
        points: [point(UUID7.closed, tripClosedFrozen, { capturedAt: '2026-12-25T11:50:00.000Z' })],
      });
      expect(closed.statusCode).toBe(200);
      expect((closed.json() as SyncResponse).results.points[0]).toMatchObject({
        status: 'sincronizado',
        duplicate: false,
      });
      const closedPoint = await pool.query<{ source: string; valid: boolean }>(
        `SELECT p.source, p.valid
           FROM mobile_point_clock_audit a JOIN telemetry_points p ON p.id = a.point_id
          WHERE a.unit_id = $1`,
        [unitClosed],
      );
      expect(closedPoint.rows[0]).toEqual({ source: 'telefono', valid: true });

      // hasFix=false queda inválido y no mueve la posición viva.
      const liveBeforeNoFix = await pool.query<{ lat: string; lng: string }>(
        `SELECT lat, lng FROM unit_live_position WHERE unit_id = $1`,
        [unitActive],
      );
      const noFix = await sync(deviceActive.token, {
        deviceNow,
        queue: queue({ total: 1, pending: 1, error: 0, byType: { deliveries: 0, points: 1, closeSignals: 0 } }),
        points: [
          point(UUID7.noFix, tripActive, {
            capturedAt: '2026-12-25T11:49:00.000Z',
            lat: 21.13,
            lng: -101.68,
            accuracyM: 18,
            hasFix: false,
          }),
        ],
      });
      expect((noFix.json() as SyncResponse).results.points[0]).toMatchObject({
        status: 'sincronizado',
        duplicate: false,
      });
      const noFixRow = await pool.query<{ valid: boolean; source: string }>(
        `SELECT p.valid, p.source
           FROM mobile_point_clock_audit a JOIN telemetry_points p ON p.id = a.point_id
          WHERE a.unit_id = $1 AND a.origin_time = '2026-12-25T11:49:00.000Z'`,
        [unitActive],
      );
      expect(noFixRow.rows[0]).toEqual({ valid: false, source: 'telefono' });
      const liveAfterNoFix = await pool.query<{ lat: string; lng: string }>(
        `SELECT lat, lng FROM unit_live_position WHERE unit_id = $1`,
        [unitActive],
      );
      expect(liveAfterNoFix.rows[0]).toEqual(liveBeforeNoFix.rows[0]);
    });

    it('runs shared E05 post-commit effects once: automatic close, verdict recalculation and fuel enqueue', async () => {
      currentNow = new Date('2026-12-25T12:00:00.000Z');

      // Estado dentro del corralón con salida previa y permanencia completa.
      await pool.query(
        `INSERT INTO unit_geofence_state (
           unit_id, geofence_key, inside, since, evidence_count, last_point_id
         ) VALUES ($1, $2, true, '2026-12-25T11:35:00.000Z', 2, NULL)
         ON CONFLICT (unit_id, geofence_key) DO UPDATE
           SET inside = true, since = EXCLUDED.since, evidence_count = 2`,
        [unitEffect, `corralon:${corralonId}`],
      );
      await pool.query(
        `INSERT INTO geofence_events (
           unit_id, trip_id, geofence_kind, geofence_key, event, origin_time, point_id
         ) VALUES ($1, $2, 'corralon', $3, 'salida', '2026-12-25T11:01:00.000Z', $4)
         ON CONFLICT DO NOTHING`,
        [unitEffect, tripEffect, `corralon:${corralonId}`, crypto.randomUUID()],
      );
      const closeEffect = await sync(deviceEffect.token, {
        deviceNow: '2026-12-25T12:00:00.000Z',
        queue: queue({ total: 1, pending: 1, error: 0, byType: { deliveries: 0, points: 1, closeSignals: 0 } }),
        points: [
          point(UUID7.effectClose, tripEffect, {
            capturedAt: '2026-12-25T11:40:00.000Z',
            lat: 21.10421,
            lng: -101.62184,
            accuracyM: 10,
          }),
        ],
      });
      expect(closeEffect.statusCode).toBe(200);
      expect((closeEffect.json() as SyncResponse).results.points[0]).toMatchObject({
        status: 'sincronizado',
        duplicate: false,
      });
      const closedTrip = await pool.query<{
        status: string;
        closed_at: Date;
        closed_by: string | null;
        close_source: string | null;
      }>(
        `SELECT status, closed_at, closed_by, close_source FROM trips WHERE id = $1`,
        [tripEffect],
      );
      expect(closedTrip.rows[0]).toMatchObject({
        status: 'cerrado',
        closed_by: null,
        close_source: 'automatico',
      });
      expect(closedTrip.rows[0]!.closed_at.toISOString()).toBe('2026-12-25T11:40:00.000Z');

      // Reintento del mismo punto: duplicado sin repetir cierre ni efectos.
      const closeRetry = await sync(deviceEffect.token, {
        deviceNow: '2026-12-25T12:00:00.000Z',
        queue: queue({ total: 1, pending: 1, error: 0, byType: { deliveries: 0, points: 1, closeSignals: 0 } }),
        points: [
          point(UUID7.effectClose, tripEffect, {
            capturedAt: '2026-12-25T11:40:00.000Z',
            lat: 21.10421,
            lng: -101.62184,
            accuracyM: 10,
          }),
        ],
      });
      expect((closeRetry.json() as SyncResponse).results.points[0]).toMatchObject({
        status: 'sincronizado',
        duplicate: true,
        pointId: null,
      });
      const closedTripAgain = await pool.query<{ closed_at: Date }>(
        `SELECT closed_at FROM trips WHERE id = $1`,
        [tripEffect],
      );
      expect(closedTripAgain.rows[0]!.closed_at.toISOString()).toBe('2026-12-25T11:40:00.000Z');

      // Viaje cerrado no congelado: un punto del teléfono recalcula veredicto y
      // encola el recálculo de combustible (en la misma transacción del helper).
      const load = await pool.query<{ id: string }>(
        `INSERT INTO fuel_loads (
           unit_id, occurred_at, captured_at, captured_by, liters, cost_mxn, is_full
         ) VALUES ($1, '2026-12-25T09:00:00.000Z', '2026-12-25T09:00:00.000Z', $2, 50, 100, true)
         RETURNING id`,
        [unitRecalc, supervisor.userId],
      );
      const segment = await pool.query<{ id: string }>(
        `INSERT INTO fuel_segments (
           unit_id, opened_by_load_id, closed_by_load_id, opened_at, closed_at, status,
           liters, cost_mxn, observed_distance_m, estimated_distance_m, distance_m,
           completeness, incomplete_reasons
         ) VALUES (
           $1, $2, $2, '2026-12-25T10:00:00.000Z', '2026-12-25T12:30:00.000Z', 'cerrado',
           50, 100, 1000, 0, 1000, 'sin_calcular', '[]'::jsonb
         ) RETURNING id`,
        [unitRecalc, load.rows[0]!.id],
      );
      const recalc = await sync(deviceRecalc.token, {
        deviceNow: '2026-12-25T12:00:00.000Z',
        queue: queue({ total: 1, pending: 1, error: 0, byType: { deliveries: 0, points: 1, closeSignals: 0 } }),
        points: [
          point(UUID7.recalc, tripRecalc, {
            capturedAt: '2026-12-25T11:50:00.000Z',
            lat: 21.25,
            lng: -101.45,
            accuracyM: 15,
          }),
        ],
      });
      expect(recalc.statusCode).toBe(200);
      expect((recalc.json() as SyncResponse).results.points[0]).toMatchObject({
        status: 'sincronizado',
        duplicate: false,
      });
      const verdict = await pool.query<{ verdict: string; point_count: string | null }>(
        `SELECT verdict, evidence->>'pointCount' AS point_count
           FROM trip_verdicts WHERE trip_id = $1`,
        [tripRecalc],
      );
      expect(verdict.rows).toHaveLength(1);
      expect(Number(verdict.rows[0]!.point_count)).toBeGreaterThanOrEqual(1);
      const fuelRequest = await pool.query<{ reason: string }>(
        `SELECT reason FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segment.rows[0]!.id],
      );
      expect(fuelRequest.rows[0]).toEqual({ reason: 'punto_atrasado' });
      const evaluatedAt = await pool.query<{ evaluated_at: Date }>(
        `SELECT evaluated_at FROM trip_verdicts WHERE trip_id = $1`,
        [tripRecalc],
      );

      // Reintento duplicado: no ejecuta de nuevo los efectos post-commit.
      const recalcRetry = await sync(deviceRecalc.token, {
        deviceNow: '2026-12-25T12:00:00.000Z',
        queue: queue({ total: 1, pending: 1, error: 0, byType: { deliveries: 0, points: 1, closeSignals: 0 } }),
        points: [
          point(UUID7.recalc, tripRecalc, {
            capturedAt: '2026-12-25T11:50:00.000Z',
            lat: 21.25,
            lng: -101.45,
            accuracyM: 15,
          }),
        ],
      });
      expect((recalcRetry.json() as SyncResponse).results.points[0]).toMatchObject({
        status: 'sincronizado',
        duplicate: true,
      });
      const evaluatedAtAgain = await pool.query<{ evaluated_at: Date }>(
        `SELECT evaluated_at FROM trip_verdicts WHERE trip_id = $1`,
        [tripRecalc],
      );
      expect(evaluatedAtAgain.rows[0]!.evaluated_at.toISOString()).toBe(
        evaluatedAt.rows[0]!.evaluated_at.toISOString(),
      );
    });

    it('processes discardAcks until quantity with idempotency, conflicts and validation errors', async () => {
      currentNow = new Date('2026-12-25T12:30:00.000Z');
      const q5 = queue({
        total: 5,
        pending: 4,
        error: 1,
        byType: { deliveries: 2, points: 2, closeSignals: 1 },
        oldestAt: '2026-12-25T11:00:00.000Z',
      });
      const statusResponse = await queueStatus(deviceDiscard.token, q5);
      expect(statusResponse.statusCode).toBe(200);

      const createInstruction = async (quantity: number) => {
        const res = await app.inject({
          method: 'POST',
          url: `/api/v1/mobile-devices/${deviceDiscard.id}/discard-instructions`,
          cookies: supervisorCookies(),
          payload: { quantity },
        });
        expect(res.statusCode).toBe(201);
        return res.json().id as string;
      };
      const instruction1 = await createInstruction(3);
      const instruction2 = await createInstruction(2);

      const notDelivered = await sync(deviceDiscard.token, {
        deviceNow: currentNow.toISOString(),
        queue: q5,
        discardAcks: [
          {
            instructionId: instruction1,
            appliedCount: 2,
            remainingCount: 3,
            appliedAt: currentNow.toISOString(),
          },
        ],
      });
      expect(notDelivered.statusCode).toBe(200);
      expect((notDelivered.json() as SyncResponse).results.discardAcks[0]).toMatchObject({
        instructionId: instruction1,
        applied: false,
        duplicate: false,
        code: ERROR_CODES.DISCARD_INSTRUCTION_NOT_FOUND,
      });

      // Re-vincular el mismo teléfono entrega las instrucciones pendientes.
      const reissued = await app.inject({
        method: 'POST',
        url: `/api/v1/mobile-devices/${deviceDiscard.id}/pairing-codes`,
        cookies: supervisorCookies(),
        payload: { tripId: tripDiscard },
      });
      expect(reissued.statusCode).toBe(201);
      const newToken = (
        await app.inject({
          method: 'POST',
          url: '/api/v1/mobile/pairing/redeem',
          headers: MOBILE_HEADERS,
          remoteAddress: `10.41.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}`,
          payload: {
            code: reissued.json().pairingCode.code,
            clientId: deviceDiscard.clientId,
            deviceModel: 'Pixel 8',
            osVersion: 'Android 15',
          },
        })
      ).json().credential as string;
      deviceDiscard.token = newToken;

      const unknownId = await sync(deviceDiscard.token, {
        deviceNow: currentNow.toISOString(),
        queue: q5,
        discardAcks: [
          {
            instructionId: '01950000-0000-7000-8000-000000039999',
            appliedCount: 1,
            remainingCount: 0,
            appliedAt: currentNow.toISOString(),
          },
        ],
      });
      expect((unknownId.json() as SyncResponse).results.discardAcks[0]).toMatchObject({
        code: ERROR_CODES.DISCARD_INSTRUCTION_NOT_FOUND,
      });

      const tooMany = await sync(deviceDiscard.token, {
        deviceNow: currentNow.toISOString(),
        queue: q5,
        discardAcks: [
          {
            instructionId: instruction2,
            appliedCount: 3,
            remainingCount: 0,
            appliedAt: currentNow.toISOString(),
          },
        ],
      });
      expect((tooMany.json() as SyncResponse).results.discardAcks[0]).toMatchObject({
        instructionId: instruction2,
        applied: false,
        code: ERROR_CODES.VALIDATION_ERROR,
      });

      const applied = await sync(deviceDiscard.token, {
        deviceNow: currentNow.toISOString(),
        queue: q5,
        discardAcks: [
          {
            instructionId: instruction1,
            appliedCount: 3,
            remainingCount: 2,
            appliedAt: '2026-12-25T12:00:00.000Z',
          },
        ],
      });
      expect(applied.statusCode).toBe(200);
      expect((applied.json() as SyncResponse).results.discardAcks).toEqual([
        {
          instructionId: instruction1,
          itemId: null,
          itemKind: null,
          applied: true,
          duplicate: false,
          appliedCount: 3,
          remainingCount: 2,
        },
      ]);
      const stored = await pool.query<{
        applied_at: Date;
        applied_count: number;
        applied_remaining_count: number;
      }>(
        `SELECT applied_at, applied_count, applied_remaining_count
           FROM mobile_discard_instructions WHERE id = $1`,
        [instruction1],
      );
      expect(stored.rows[0]).toMatchObject({
        applied_count: 3,
        applied_remaining_count: 2,
      });
      expect(stored.rows[0]!.applied_at.toISOString()).toBe('2026-12-25T12:30:00.000Z');

      const duplicate = await sync(deviceDiscard.token, {
        deviceNow: currentNow.toISOString(),
        queue: q5,
        discardAcks: [
          {
            instructionId: instruction1,
            appliedCount: 3,
            remainingCount: 2,
            appliedAt: currentNow.toISOString(),
          },
        ],
      });
      expect((duplicate.json() as SyncResponse).results.discardAcks[0]).toEqual({
        instructionId: instruction1,
        itemId: null,
        itemKind: null,
        applied: true,
        duplicate: true,
        appliedCount: 3,
        remainingCount: 2,
      });
      const conflict = await sync(deviceDiscard.token, {
        deviceNow: currentNow.toISOString(),
        queue: q5,
        discardAcks: [
          {
            instructionId: instruction1,
            appliedCount: 2,
            remainingCount: 3,
            appliedAt: currentNow.toISOString(),
          },
        ],
      });
      expect((conflict.json() as SyncResponse).results.discardAcks[0]).toMatchObject({
        instructionId: instruction1,
        applied: false,
        code: ERROR_CODES.DISCARD_ALREADY_APPLIED,
      });
      const storedAgain = await pool.query<{ applied_at: Date }>(
        `SELECT applied_at FROM mobile_discard_instructions WHERE id = $1`,
        [instruction1],
      );
      expect(storedAgain.rows[0]!.applied_at.toISOString()).toBe('2026-12-25T12:30:00.000Z');
    });

    it('reports queue-status without moving last_sync_at and sync updates contact/sync/last queue', async () => {
      currentNow = new Date('2026-12-25T12:40:00.000Z');
      const before = await pool.query<{ last_sync_at: Date | null }>(
        `SELECT last_sync_at FROM mobile_devices WHERE id = $1`,
        [deviceActive.id],
      );
      const noSync = await queueStatus(deviceActive.token, {
        total: 3,
        pending: 2,
        error: 1,
        byType: { deliveries: 1, points: 1, closeSignals: 1 },
        oldestAt: '2026-12-25T11:00:00.000Z',
      });
      expect(noSync.statusCode).toBe(200);
      const noSyncJson = noSync.json();
      expect(noSyncJson.serverTime).toBe('2026-12-25T12:40:00.000Z');
      expect(noSyncJson.tripState?.tripId).toBe(tripActive);
      expect(noSyncJson.sheetRevision).toBeTruthy();
      const afterStatus = await pool.query<{
        last_contact_at: Date;
        last_sync_at: Date | null;
        last_queue_count: number;
        last_queue_pending: number;
        last_queue_error: number;
        last_queue_deliveries: number;
        last_queue_points: number;
        last_queue_close_signals: number;
        last_queue_oldest_at: Date;
        last_queue_reported_at: Date;
      }>(
        `SELECT last_contact_at, last_sync_at, last_queue_count, last_queue_pending,
                last_queue_error, last_queue_deliveries, last_queue_points,
                last_queue_close_signals, last_queue_oldest_at, last_queue_reported_at
           FROM mobile_devices WHERE id = $1`,
        [deviceActive.id],
      );
      expect(afterStatus.rows[0]!.last_queue_count).toBe(3);
      expect(afterStatus.rows[0]!.last_queue_pending).toBe(2);
      expect(afterStatus.rows[0]!.last_queue_error).toBe(1);
      expect(afterStatus.rows[0]!.last_queue_deliveries).toBe(1);
      expect(afterStatus.rows[0]!.last_queue_points).toBe(1);
      expect(afterStatus.rows[0]!.last_queue_close_signals).toBe(1);
      expect(afterStatus.rows[0]!.last_queue_reported_at.toISOString()).toBe(
        '2026-12-25T12:40:00.000Z',
      );
      expect(afterStatus.rows[0]!.last_contact_at.toISOString()).toBe(
        '2026-12-25T12:40:00.000Z',
      );
      expect(afterStatus.rows[0]!.last_sync_at?.toISOString()).toBe(
        before.rows[0]!.last_sync_at?.toISOString(),
      );

      const invalidStatus = await queueStatus(deviceActive.token, {
        total: 2,
        pending: 1,
        error: 0,
        byType: { deliveries: 0, points: 0, closeSignals: 0 },
        oldestAt: null,
      });
      expect(invalidStatus.statusCode).toBe(400);
      expect(invalidStatus.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);

      currentNow = new Date('2026-12-25T12:45:00.000Z');
      const synced = await sync(deviceActive.token, {
        deviceNow: currentNow.toISOString(),
        queue: {
          total: 1,
          pending: 1,
          error: 0,
          byType: { deliveries: 1, points: 0, closeSignals: 0 },
          oldestAt: null,
        },
      });
      expect(synced.statusCode).toBe(200);
      const afterSync = await pool.query<{
        last_contact_at: Date;
        last_sync_at: Date;
        last_queue_count: number;
        last_queue_pending: number;
        last_queue_reported_at: Date;
      }>(
        `SELECT last_contact_at, last_sync_at, last_queue_count, last_queue_pending,
                last_queue_reported_at
           FROM mobile_devices WHERE id = $1`,
        [deviceActive.id],
      );
      expect(afterSync.rows[0]).toMatchObject({ last_queue_count: 1, last_queue_pending: 1 });
      expect(afterSync.rows[0]!.last_sync_at.toISOString()).toBe('2026-12-25T12:45:00.000Z');
      expect(afterSync.rows[0]!.last_contact_at.toISOString()).toBe('2026-12-25T12:45:00.000Z');

      const detail = await app.inject({
        method: 'GET',
        url: `/api/v1/mobile-devices/${deviceActive.id}`,
        cookies: supervisorCookies(),
      });
      expect(detail.statusCode).toBe(200);
      expect(detail.json().lastQueue).toMatchObject({
        total: 1,
        pending: 1,
        error: 0,
        reportedAt: '2026-12-25T12:45:00.000Z',
      });
      expect(detail.json().lastSyncAt).toBe('2026-12-25T12:45:00.000Z');
    });

    it('deduplicates concurrent point syncs and keeps audit/projection triggers append-only', async () => {
      currentNow = new Date('2026-12-25T12:50:00.000Z');
      const body = {
        deviceNow: currentNow.toISOString(),
        queue: queue({ total: 1, pending: 1, error: 0, byType: { deliveries: 0, points: 1, closeSignals: 0 } }),
        points: [
          point(UUID7.concurrency, tripActive, {
            capturedAt: '2026-12-25T11:59:00.000Z',
            lat: 21.15,
            lng: -101.66,
            accuracyM: 20,
          }),
        ],
      };
      const [first, second] = await Promise.all([
        sync(deviceActive.token, body),
        sync(deviceActive.token, body),
      ]);
      expect(first.statusCode).toBe(200);
      expect(second.statusCode).toBe(200);
      const results = [first, second].map(
        (response) => (response.json() as SyncResponse).results.points[0]!,
      );
      expect(results.every((result) => result.status === 'sincronizado')).toBe(true);
      expect(results.filter((result) => !result.duplicate)).toHaveLength(1);
      expect(results.filter((result) => result.duplicate)).toHaveLength(1);
      const counts = await pool.query<{ points: string; audits: string }>(
        `SELECT (SELECT count(*)::text FROM telemetry_points
                  WHERE origin_time = '2026-12-25T11:59:00.000Z' AND lat = 21.15 AND lng = -101.66) AS points,
                (SELECT count(*)::text FROM mobile_point_clock_audit
                  WHERE origin_time = '2026-12-25T11:59:00.000Z') AS audits`,
      );
      expect(counts.rows[0]).toEqual({ points: '1', audits: '1' });

      const reject = async (sql: string) => {
        let error: unknown;
        try {
          await pool.query(sql);
        } catch (err) {
          error = err;
        }
        expect(error).toBeTruthy();
        return error as { code?: string };
      };
      expect(
        (await reject(`UPDATE mobile_point_clock_audit SET clock_offset_ms = 0`)).code,
      ).toBe('23001');
      expect((await reject(`DELETE FROM mobile_point_clock_audit`)).code).toBe('23001');
      expect((await reject(`TRUNCATE mobile_point_clock_audit CASCADE`)).code).toBeTruthy();
      const columns = await pool.query<{ table_name: string; column_name: string }>(
        `SELECT table_name, column_name
           FROM information_schema.columns
          WHERE table_name IN (
            'mobile_point_clock_audit', 'mobile_devices', 'mobile_discard_instructions',
            'delivery_events', 'delivery_signatures'
          ) AND column_name = 'empresa_id'`,
      );
      expect(columns.rows).toEqual([]);
    });
  },
);
