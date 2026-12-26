import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  ERROR_CODES,
  isUuidV7,
  toAnalysisDeliveryEvent,
  type DeliveryEventForAnalysis,
  type EvidenceTripDetail,
  type EvidenceTripListResponse,
  type SyncResponse,
} from '@geokontrol/core';
import { SESSION_COOKIE_NAME } from '../../src/auth/session.js';
import {
  TEST_DB_URL,
  createIntegrationEnvironment,
  createSessionUser,
  type IntegrationEnvironment,
} from '../support/index.js';

const MOBILE_HEADERS = {
  'x-gk-app-version': '1.0.0',
  'x-gk-app-build': '1',
};

const UUID7_A = '01950000-0000-7000-8000-000000010001';
const UUID7_B = '01950000-0000-7000-8000-000000010002';
const UUID7_C = '01950000-0000-7000-8000-000000010003';
const UUID7_D = '01950000-0000-7000-8000-000000010004';
const UUID7_E = '01950000-0000-7000-8000-000000010005';
const UUID7_INVALID = '550e8400-e29b-41d4-a716-446655440000';
const UUID7_CONCURRENT = '01950000-0000-7000-8000-000000010008';
const UUID7_K = '01950000-0000-7000-8000-000000010009';
const UUID7_L = '01950000-0000-7000-8000-000000010010';
const SIG_ID = '01950000-0000-7000-8000-000000020001';
const SIG_CONFLICT_ID = '01950000-0000-7000-8000-000000020002';
const SIG_RACE_ID = '01950000-0000-7000-8000-000000020003';

function signature(id = SIG_ID, overrides: Record<string, unknown> = {}) {
  return {
    id,
    capturedAt: '2026-12-25T11:25:00.000Z',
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

function event(
  id: string,
  orderId: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    tripId: '',
    orderId,
    signatureId: SIG_ID,
    occurredAt: '2026-12-25T05:26:00.000-06:00',
    recipientName: '  Ana Torres  ',
    recipientRole: '  Encargada de obra  ',
    recipientNote: null,
    missingItemsNote: '  Faltó 1 bulto de cemento  ',
    ...overrides,
  };
}

function queueFor(events: number) {
  return {
    total: events,
    pending: events,
    error: 0,
    byType: { deliveries: events, points: 0, closeSignals: 0 },
    oldestAt: events > 0 ? '2026-12-25T11:26:00.000Z' : null,
  };
}

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration — E03-S2 captura de firma, eventos de campo e inmutabilidad',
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
    let deliveryPointId: string;
    let customerId: string;

    let tripActive: string;
    let tripClosedFrozen: string;
    let tripAssigned: string;
    let tripCancelled: string;
    let tripOtherUnit: string;

    let orderA: string;
    let orderB: string;
    let orderC: string;
    let orderD: string;
    let orderE: string;
    let orderF: string;
    let orderG: string;
    let orderH: string;
    let orderJ: string;
    let orderK: string;
    let orderL: string;

    let deviceActive: { id: string; token: string };
    let deviceClosed: { id: string; token: string };
    let deviceAssigned: { id: string; token: string };
    let deviceCancelled: { id: string; token: string };
    let signatureIdFromServer = '';
    let auditCountBefore = 0;

    const supervisorCookies = () => ({ [SESSION_COOKIE_NAME]: supervisor.cookie });
    const mobileHeaders = (token: string, extra: Record<string, string> = {}) => ({
      ...MOBILE_HEADERS,
      authorization: `Bearer ${token}`,
      ...extra,
    });

    async function insertOrder(folio: string, status: string): Promise<string> {
      const validation = await pool.query<{ id: string }>(
        `INSERT INTO osrm_validations (
           requested_by, origin_lat, origin_lng, dest_lat, dest_lng, outcome,
           eta_seconds, distance_meters, snap_distance_meters, http_status
         ) VALUES ($1, 21.10, -101.62, 21.11, -101.63, 'ruta_disponible', 1200, 15000, 20, 200)
         RETURNING id`,
        [supervisor.userId],
      );
      const validationId = validation.rows[0]!.id;
      const result = await pool.query<{ id: string }>(
        `INSERT INTO orders (
           erp_folio, probable_delivery_date, customer_id, customer_name_snapshot,
           delivery_point_id, delivery_address_snapshot, delivery_references_snapshot,
           delivery_lat, delivery_lng, contact_phone, delivery_window_text,
           dist_center_lat, dist_center_lng, initial_eta_seconds, initial_distance_meters,
           osrm_snap_distance_meters, osrm_validation_id, status, created_by
         ) VALUES (
           $1, DATE '2026-12-25', $2, 'Ferretería del Norte',
           $3, 'Av. Industria 120', 'Portón azul',
           21.11, -101.63, '477 222 3344', '09:00 a 14:00',
           21.10, -101.62, 1200, 15000,
           20, $4, $5, $6
         ) RETURNING id`,
        [folio, customerId, deliveryPointId, validationId, status, supervisor.userId],
      );
      return result.rows[0]!.id;
    }

    async function insertUnit(code: string): Promise<string> {
      const result = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate, created_by) VALUES ($1, $2, $3) RETURNING id`,
        [code, `PLM-${code.slice(-2)}`, supervisor.userId],
      );
      return result.rows[0]!.id;
    }

    async function insertTrip(
      tripNumber: number,
      unitId: string,
      status: string,
    ): Promise<string> {
      const result = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, closed_at, cancelled_at,
           created_by
         ) VALUES (
           DATE '2026-12-25', $1, $2, $3, $4,
           now(), now() + interval '4 hours',
           CASE WHEN $4 IN ('en_curso', 'cerrado', 'cancelado') THEN now() END,
           CASE WHEN $4 = 'cerrado' THEN now() END,
           CASE WHEN $4 = 'cancelado' THEN now() END,
           $5
         ) RETURNING id`,
        [tripNumber, unitId, operatorId, status, supervisor.userId],
      );
      return result.rows[0]!.id;
    }

    async function insertStop(
      tripId: string,
      sequence: number,
      stopType: 'entrega' | 'comida',
    ): Promise<string> {
      const result =
        stopType === 'entrega'
          ? await pool.query<{ id: string }>(
              `INSERT INTO trip_stops (
                 trip_id, sequence, stop_type, delivery_point_id, label, lat, lng
               ) VALUES ($1, $2, 'entrega', $3, 'Ferretería del Norte', 21.11, -101.63)
               RETURNING id`,
              [tripId, sequence, deliveryPointId],
            )
          : await pool.query<{ id: string }>(
              `INSERT INTO trip_stops (trip_id, sequence, stop_type, label)
               VALUES ($1, $2, 'comida', 'Comida en ruta')
               RETURNING id`,
              [tripId, sequence],
            );
      return result.rows[0]!.id;
    }

    async function attachOrder(stopId: string, orderId: string): Promise<void> {
      await pool.query(
        `INSERT INTO trip_stop_orders (trip_stop_id, order_id) VALUES ($1, $2)`,
        [stopId, orderId],
      );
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
      const redeemed = await app.inject({
        method: 'POST',
        url: '/api/v1/mobile/pairing/redeem',
        headers: MOBILE_HEADERS,
        remoteAddress: `10.20.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}`,
        payload: {
          code: body.pairingCode.code,
          clientId: crypto.randomUUID(),
          deviceModel: 'Pixel 8',
          osVersion: 'Android 15',
        },
      });
      expect(redeemed.statusCode).toBe(200);
      return {
        id: body.device.id as string,
        token: redeemed.json().credential as string,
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

    beforeAll(async () => {
      env = await createIntegrationEnvironment({ mobileNow: () => currentNow });
      pool = env.pool;
      app = env.app;

      supervisor = await createSessionUser(pool, {
        username: 's.entrega',
        fullName: 'Supervisora de Entregas',
        role: 'supervisor',
        password: 'DeliveryPassword123!',
      });
      dueno = await createSessionUser(pool, {
        username: 'd.entrega',
        fullName: 'Dueño de Entregas',
        role: 'dueno',
        password: 'DeliveryPassword123!',
      });
      vendedor = await createSessionUser(pool, {
        username: 'v.entrega',
        fullName: 'Vendedor de Entregas',
        role: 'vendedor',
        password: 'DeliveryPassword123!',
      });
      administrador = await createSessionUser(pool, {
        username: 'a.entrega',
        fullName: 'Administrador de Entregas',
        role: 'administrador',
        password: 'DeliveryPassword123!',
      });

      const operator = await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name, created_by) VALUES ('Luis Ramírez', $1) RETURNING id`,
        [supervisor.userId],
      );
      operatorId = operator.rows[0]!.id;

      const customer = await pool.query<{ id: string }>(
        `INSERT INTO customers (name, normalized_name, phone, created_by)
         VALUES ('Ferretería del Norte', 'ferreteria del norte', '477 222 3344', $1)
         RETURNING id`,
        [supervisor.userId],
      );
      customerId = customer.rows[0]!.id;
      const deliveryPoint = await pool.query<{ id: string }>(
        `INSERT INTO delivery_points (
           customer_id, address_text, lat, lng, last_verified_at, created_by, updated_by
         ) VALUES ($1, 'Av. Industria 120', 21.11, -101.63, now(), $2, $2)
         RETURNING id`,
        [customerId, supervisor.userId],
      );
      deliveryPointId = deliveryPoint.rows[0]!.id;
      const unitActive = await insertUnit('UE-01');
      const unitClosed = await insertUnit('UE-02');
      const unitAssigned = await insertUnit('UE-03');
      const unitCancelled = await insertUnit('UE-04');
      const unitOther = await insertUnit('UE-05');

      tripActive = await insertTrip(101, unitActive, 'en_curso');
      tripClosedFrozen = await insertTrip(102, unitClosed, 'en_curso');
      tripAssigned = await insertTrip(103, unitAssigned, 'asignado');
      tripCancelled = await insertTrip(104, unitCancelled, 'en_curso');
      tripOtherUnit = await insertTrip(105, unitOther, 'en_curso');

      orderA = await insertOrder('ERP-20482', 'asignado');
      orderB = await insertOrder('ERP-20483', 'capturado');
      orderC = await insertOrder('ERP-20484', 'asignado');
      orderD = await insertOrder('ERP-20485', 'asignado');
      orderE = await insertOrder('ERP-20486', 'capturado');
      orderF = await insertOrder('ERP-20487', 'asignado');
      orderG = await insertOrder('ERP-20488', 'asignado');
      orderH = await insertOrder('ERP-20489', 'cancelado');
      orderJ = await insertOrder('ERP-20490', 'asignado');
      orderK = await insertOrder('ERP-20491', 'asignado');
      orderL = await insertOrder('ERP-20492', 'asignado');

      const activeStop = await insertStop(tripActive, 1, 'entrega');
      const specialStop = await insertStop(tripActive, 2, 'comida');
      await attachOrder(activeStop, orderA);
      await attachOrder(activeStop, orderB);
      await attachOrder(activeStop, orderC);
      await attachOrder(activeStop, orderH);
      await attachOrder(activeStop, orderJ);
      await attachOrder(activeStop, orderK);
      await attachOrder(activeStop, orderL);
      await attachOrder(specialStop, orderD);

      const closedStop = await insertStop(tripClosedFrozen, 1, 'entrega');
      const assignedStop = await insertStop(tripAssigned, 1, 'entrega');
      const cancelledStop = await insertStop(tripCancelled, 1, 'entrega');
      const otherStop = await insertStop(tripOtherUnit, 1, 'entrega');
      await attachOrder(closedStop, orderE);
      await attachOrder(assignedStop, orderF);
      await attachOrder(cancelledStop, orderG);
      await attachOrder(otherStop, orderH);
      await attachOrder(otherStop, orderA);

      deviceActive = await pairDevice(tripActive, 'Teléfono Campo 01');
      deviceClosed = await pairDevice(tripClosedFrozen, 'Teléfono Campo 02');
      deviceAssigned = await pairDevice(tripAssigned, 'Teléfono Campo 03');
      deviceCancelled = await pairDevice(tripCancelled, 'Teléfono Campo 04');

      await pool.query(
        `UPDATE trips SET status = 'cerrado', closed_at = now(), closed_by = $2, close_source = 'manual'
          WHERE id = $1`,
        [tripClosedFrozen, supervisor.userId],
      );
      await pool.query(
        `INSERT INTO trip_verdicts (
           trip_id, verdict, coverage_ratio, threshold, rule_version, frozen_at
         ) VALUES ($1, 'completo', 0.9500, 0.8000, 1, now())`,
        [tripClosedFrozen],
      );
      await pool.query(
        `UPDATE trips SET status = 'cancelado', cancelled_at = now() WHERE id = $1`,
        [tripCancelled],
      );

      const audit = await pool.query<{ count: string }>(
        `SELECT count(*) AS count FROM order_audit_events WHERE order_id = $1`,
        [orderA],
      );
      auditCountBefore = Number(audit.rows[0]?.count ?? 0);
    }, 120_000);

    afterAll(async () => {
      await env?.close();
    }, 30_000);

    it('rejects invalid batches and roles/version on sync before mutating evidence', async () => {
      const invalidId = await sync(deviceActive.token, {
        deviceNow: currentNow.toISOString(),
        queue: queueFor(1),
        signatures: [signature()],
        events: [event(UUID7_INVALID, orderA, { tripId: tripActive })],
        points: [],
        closeSignals: [],
        discardAcks: [],
      });
      expect(invalidId.statusCode).toBe(400);
      expect(invalidId.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);

      const oldApp = await app.inject({
        method: 'POST',
        url: '/api/v1/mobile/sync',
        headers: mobileHeaders(deviceActive.token, {
          'x-gk-app-version': '0.9.0',
          'x-gk-app-build': '1',
        }),
        payload: {
          deviceNow: currentNow.toISOString(),
          queue: queueFor(0),
          signatures: [],
          events: [],
          points: [],
          closeSignals: [],
          discardAcks: [],
        },
      });
      expect(oldApp.statusCode).toBe(426);
      expect(oldApp.json().code).toBe(ERROR_CODES.APP_UPDATE_REQUIRED);

      const cookieOnly = await app.inject({
        method: 'POST',
        url: '/api/v1/mobile/sync',
        cookies: supervisorCookies(),
        headers: MOBILE_HEADERS,
        payload: {
          deviceNow: currentNow.toISOString(),
          queue: queueFor(0),
          signatures: [],
          events: [],
          points: [],
          closeSignals: [],
          discardAcks: [],
        },
      });
      expect(cookieOnly.statusCode).toBe(401);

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

      const clockOverflow = await sync(deviceActive.token, {
        deviceNow: '1970-01-01T00:00:00.000Z',
        queue: queueFor(1),
        signatures: [signature()],
        events: [event(UUID7_A, orderA, { tripId: tripActive })],
        points: [],
        closeSignals: [],
        discardAcks: [],
      });
      expect(clockOverflow.statusCode).toBe(400);
      expect(clockOverflow.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);

      const unsupportedPoints = await sync(deviceActive.token, {
        deviceNow: currentNow.toISOString(),
        queue: queueFor(0),
        signatures: [],
        events: [],
        points: [{ id: UUID7_A }],
        closeSignals: [],
        discardAcks: [],
      });
      expect(unsupportedPoints.statusCode).toBe(400);
      expect(unsupportedPoints.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);

      const noRows = await pool.query(`SELECT id FROM delivery_events`);
      expect(noRows.rows).toEqual([]);
    });

    it('saves a field event per order with a shared signature and corrected clock audit', async () => {
      const body = {
        deviceNow: '2026-12-25T11:30:00.000Z',
        queue: queueFor(2),
        signatures: [signature()],
        events: [
          event(UUID7_A, orderA, { tripId: tripActive }),
          event(UUID7_B, orderB, {
            tripId: tripActive,
            occurredAt: '2026-12-25T11:27:00.000Z',
            missingItemsNote: null,
          }),
        ],
        points: [],
        closeSignals: [],
        discardAcks: [],
      };
      const response = await sync(deviceActive.token, body);
      expect(response.statusCode).toBe(200);
      const json = response.json() as SyncResponse;
      expect(json.clockOffsetMs).toBe(1_800_000);
      expect(json.serverTime).toBe('2026-12-25T12:00:00.000Z');
      expect(json.results.events).toEqual([
        { id: UUID7_A, status: 'sincronizado', duplicate: false },
        { id: UUID7_B, status: 'sincronizado', duplicate: false },
      ]);
      expect(json.tripState?.tripId).toBe(tripActive);
      expect(json.sheetRevision).toBeTruthy();

      const events = await pool.query<{
        id: string;
        order_id: string;
        channel: string;
        evidence_type: string;
        occurred_at: Date;
        device_occurred_at: Date;
        clock_offset_ms: number;
        received_at: Date;
        recipient_name: string | null;
        recipient_role: string | null;
        recipient_note: string | null;
        missing_items_note: string | null;
        signature_id: string | null;
        photo_id: string | null;
        mobile_device_id: string | null;
        recorded_by_user_id: string | null;
        counter_observation: string | null;
      }>(
        `SELECT id, order_id, channel, evidence_type, occurred_at, device_occurred_at,
                clock_offset_ms, received_at, recipient_name, recipient_role, recipient_note,
                missing_items_note, signature_id, photo_id, mobile_device_id,
                recorded_by_user_id, counter_observation
           FROM delivery_events
          ORDER BY id`,
      );
      expect(events.rows).toHaveLength(2);
      const rowA = events.rows.find((row) => row.id === UUID7_A)!;
      expect(rowA.order_id).toBe(orderA);
      expect(rowA.channel).toBe('campo');
      expect(rowA.evidence_type).toBe('firma');
      expect(rowA.occurred_at.toISOString()).toBe('2026-12-25T11:56:00.000Z');
      expect(rowA.device_occurred_at.toISOString()).toBe('2026-12-25T11:26:00.000Z');
      expect(Number(rowA.clock_offset_ms)).toBe(1_800_000);
      expect(rowA.received_at.toISOString()).toBe('2026-12-25T12:00:00.000Z');
      expect(rowA.recipient_name).toBe('Ana Torres');
      expect(rowA.recipient_role).toBe('Encargada de obra');
      expect(rowA.recipient_note).toBeNull();
      expect(rowA.missing_items_note).toBe('Faltó 1 bulto de cemento');
      expect(rowA.photo_id).toBeNull();
      expect(rowA.mobile_device_id).toBe(deviceActive.id);
      expect(rowA.recorded_by_user_id).toBeNull();
      expect(rowA.counter_observation).toBeNull();
      expect(isUuidV7(rowA.id)).toBe(true);
      signatureIdFromServer = rowA.signature_id!;

      const rowB = events.rows.find((row) => row.id === UUID7_B)!;
      expect(rowB.signature_id).toBe(rowA.signature_id);
      expect(rowB.occurred_at.toISOString()).toBe('2026-12-25T11:57:00.000Z');
      expect(rowB.device_occurred_at.toISOString()).toBe('2026-12-25T11:27:00.000Z');
      expect(rowB.missing_items_note).toBeNull();

      const deviceRow = await pool.query<{
        last_sync_at: Date;
        last_contact_at: Date;
        last_queue_count: number;
        last_queue_pending: number;
        last_queue_error: number;
        last_queue_deliveries: number;
        last_queue_points: number;
        last_queue_close_signals: number;
        last_queue_oldest_at: Date;
        last_queue_reported_at: Date;
      }>(
        `SELECT last_sync_at, last_contact_at, last_queue_count, last_queue_pending,
                last_queue_error, last_queue_deliveries, last_queue_points,
                last_queue_close_signals, last_queue_oldest_at, last_queue_reported_at
           FROM mobile_devices WHERE id = $1`,
        [deviceActive.id],
      );
      expect(deviceRow.rows[0]).toMatchObject({
        last_queue_count: 2,
        last_queue_pending: 2,
        last_queue_error: 0,
        last_queue_deliveries: 2,
        last_queue_points: 0,
        last_queue_close_signals: 0,
      });
      expect(deviceRow.rows[0]!.last_sync_at.toISOString()).toBe('2026-12-25T12:00:00.000Z');
      expect(deviceRow.rows[0]!.last_contact_at.toISOString()).toBe('2026-12-25T12:00:00.000Z');
      expect(deviceRow.rows[0]!.last_queue_reported_at.toISOString()).toBe(
        '2026-12-25T12:00:00.000Z',
      );
      expect(deviceRow.rows[0]!.last_queue_oldest_at.toISOString()).toBe(
        '2026-12-25T11:26:00.000Z',
      );

      const signatures = await pool.query<{
        id: string;
        mobile_device_id: string;
        view_box_width: number;
        view_box_height: number;
        stroke_count: number;
        point_count: number;
        sha256: Buffer;
        byte_size: number;
        captured_at: Date;
        device_captured_at: Date;
        clock_offset_ms: number;
        received_at: Date;
      }>(
        `SELECT id, mobile_device_id, view_box_width, view_box_height, stroke_count,
                point_count, sha256, byte_size, captured_at, device_captured_at,
                clock_offset_ms, received_at
           FROM delivery_signatures`,
      );
      expect(signatures.rows).toHaveLength(1);
      const sig = signatures.rows[0]!;
      expect(sig.id).toBe(SIG_ID);
      expect(sig.mobile_device_id).toBe(deviceActive.id);
      expect(sig.stroke_count).toBe(1);
      expect(sig.point_count).toBe(3);
      expect(sig.sha256).toHaveLength(32);
      expect(Number(sig.byte_size)).toBeGreaterThan(0);
      expect(sig.captured_at.toISOString()).toBe('2026-12-25T11:55:00.000Z');
      expect(sig.device_captured_at.toISOString()).toBe('2026-12-25T11:25:00.000Z');
      expect(Number(sig.clock_offset_ms)).toBe(1_800_000);
      expect(sig.received_at.toISOString()).toBe('2026-12-25T12:00:00.000Z');

      const orders = await pool.query<{ id: string; status: string }>(
        `SELECT id, status FROM orders WHERE id = ANY($1::uuid[]) ORDER BY id`,
        [[orderA, orderB, orderC, orderH]],
      );
      expect(orders.rows.find((row) => row.id === orderA)?.status).toBe('asignado');
      expect(orders.rows.find((row) => row.id === orderB)?.status).toBe('capturado');
      expect(orders.rows.find((row) => row.id === orderC)?.status).toBe('asignado');
      expect(orders.rows.find((row) => row.id === orderH)?.status).toBe('cancelado');
      const audit = await pool.query<{ count: string }>(
        `SELECT count(*) AS count FROM order_audit_events WHERE order_id = $1`,
        [orderA],
      );
      expect(Number(audit.rows[0]?.count ?? 0)).toBe(auditCountBefore);

      const telemetry = await pool.query<{ count: string }>(
        `SELECT count(*) AS count FROM telemetry_points`,
      );
      expect(Number(telemetry.rows[0]?.count ?? 0)).toBe(0);
      const verdicts = await pool.query<{ count: string }>(
        `SELECT count(*) AS count FROM trip_verdicts WHERE trip_id = $1`,
        [tripActive],
      );
      expect(Number(verdicts.rows[0]?.count ?? 0)).toBe(0);
    });

    it('is idempotent by UUIDv7 and rejects a second distinct event for the same order', async () => {
      currentNow = new Date('2026-12-25T12:10:00.000Z');
      const retry = await sync(deviceActive.token, {
        deviceNow: '2026-12-25T11:40:00.000Z',
        queue: queueFor(1),
        signatures: [
          signature(SIG_ID, {
            capturedAt: '2026-12-25T11:39:00.000Z',
            strokes: [
              [
                [10.25, 20],
                [30.5, 40.75],
                [50, 60],
              ],
            ],
          }),
        ],
        events: [event(UUID7_A, orderA, { tripId: tripActive, recipientName: 'Otro Nombre' })],
        points: [],
        closeSignals: [],
        discardAcks: [],
      });
      expect(retry.statusCode).toBe(200);
      const retryJson = retry.json() as SyncResponse;
      expect(retryJson.clockOffsetMs).toBe(1_800_000);
      expect(retryJson.results.events).toEqual([
        { id: UUID7_A, status: 'sincronizado', duplicate: true },
      ]);

      const stored = await pool.query<{
        occurred_at: Date;
        device_occurred_at: Date;
        clock_offset_ms: number;
        received_at: Date;
        recipient_name: string;
      }>(
        `SELECT occurred_at, device_occurred_at, clock_offset_ms, received_at, recipient_name
           FROM delivery_events WHERE id = $1`,
        [UUID7_A],
      );
      expect(stored.rows[0]!.occurred_at.toISOString()).toBe('2026-12-25T11:56:00.000Z');
      expect(stored.rows[0]!.device_occurred_at.toISOString()).toBe('2026-12-25T11:26:00.000Z');
      expect(Number(stored.rows[0]!.clock_offset_ms)).toBe(1_800_000);
      expect(stored.rows[0]!.received_at.toISOString()).toBe('2026-12-25T12:00:00.000Z');
      expect(stored.rows[0]!.recipient_name).toBe('Ana Torres');

      const uppercaseRetry = await sync(deviceActive.token, {
        deviceNow: '2026-12-25T11:40:00.000Z',
        queue: queueFor(1),
        signatures: [],
        events: [event(UUID7_A.toUpperCase(), orderA, { tripId: tripActive })],
        points: [],
        closeSignals: [],
        discardAcks: [],
      });
      expect(uppercaseRetry.statusCode).toBe(200);
      expect((uppercaseRetry.json() as SyncResponse).results.events).toEqual([
        { id: UUID7_A, status: 'sincronizado', duplicate: true },
      ]);

      const sig = await pool.query<{ captured_at: Date; clock_offset_ms: number; count: string }>(
        `SELECT captured_at, clock_offset_ms, count(*) OVER () AS count
           FROM delivery_signatures WHERE id = $1`,
        [SIG_ID],
      );
      expect(sig.rows[0]!.captured_at.toISOString()).toBe('2026-12-25T11:55:00.000Z');
      expect(Number(sig.rows[0]!.clock_offset_ms)).toBe(1_800_000);
      expect(Number(sig.rows[0]!.count)).toBe(1);

      const second = await sync(deviceActive.token, {
        deviceNow: currentNow.toISOString(),
        queue: queueFor(1),
        signatures: [signature()],
        events: [
          event(UUID7_C, orderA, {
            tripId: tripActive,
            signatureId: SIG_ID,
          }),
        ],
        points: [],
        closeSignals: [],
        discardAcks: [],
      });
      expect(second.statusCode).toBe(200);
      const secondJson = second.json() as SyncResponse;
      expect(secondJson.clockOffsetMs).toBe(0);
      expect(secondJson.results.events).toEqual([
        {
          id: UUID7_C,
          status: 'error',
          duplicate: false,
          code: ERROR_CODES.DELIVERY_EVENT_ALREADY_EXISTS,
          message: expect.any(String),
        },
      ]);

      const sameIdDifferentOrder = await sync(deviceActive.token, {
        deviceNow: currentNow.toISOString(),
        queue: queueFor(1),
        signatures: [],
        events: [
          event(UUID7_A, orderC, {
            tripId: tripActive,
            signatureId: SIG_ID,
            occurredAt: currentNow.toISOString(),
          }),
        ],
        points: [],
        closeSignals: [],
        discardAcks: [],
      });
      expect(sameIdDifferentOrder.json().results.events[0]).toMatchObject({
        id: UUID7_A,
        status: 'error',
        code: ERROR_CODES.SYNC_ITEM_ID_CONFLICT,
      });
    });

    it('rejects cancelled, not-started, foreign, special-stop and cancelled-order cases', async () => {
      const response = await sync(deviceActive.token, {
        deviceNow: currentNow.toISOString(),
        queue: queueFor(6),
        signatures: [],
        events: [
          event(UUID7_C, orderD, { tripId: tripActive }),
          event(UUID7_D, orderH, { tripId: tripActive }),
          event('01950000-0000-7000-8000-000000010006', orderC, {
            tripId: tripOtherUnit,
          }),
          event('01950000-0000-7000-8000-000000010007', orderC, {
            tripId: tripAssigned,
            signatureId: SIG_ID,
          }),
        ],
        points: [],
        closeSignals: [],
        discardAcks: [],
      });
      expect(response.statusCode).toBe(200);
      const results = (response.json() as SyncResponse).results.events;
      expect(results[0]).toMatchObject({
        id: UUID7_C,
        code: ERROR_CODES.DELIVERY_ORDER_NOT_IN_TRIP,
      });
      expect(results[1]).toMatchObject({
        id: UUID7_D,
        code: ERROR_CODES.DELIVERY_ORDER_CANCELLED,
      });
      expect(results[2]).toMatchObject({
        id: '01950000-0000-7000-8000-000000010006',
        code: ERROR_CODES.SYNC_ITEM_OUTSIDE_AUTHORIZED_UNIT,
      });
      expect(results[3]).toMatchObject({
        id: '01950000-0000-7000-8000-000000010007',
        code: ERROR_CODES.SYNC_ITEM_OUTSIDE_AUTHORIZED_UNIT,
      });

      const assigned = await sync(deviceAssigned.token, {
        deviceNow: currentNow.toISOString(),
        queue: queueFor(1),
        signatures: [signature()],
        events: [event(UUID7_D, orderF, { tripId: tripAssigned })],
        points: [],
        closeSignals: [],
        discardAcks: [],
      });
      expect(assigned.json().results.events[0]).toMatchObject({
        id: UUID7_D,
        status: 'error',
        code: ERROR_CODES.DELIVERY_TRIP_NOT_STARTED,
      });

      const cancelled = await sync(deviceCancelled.token, {
        deviceNow: currentNow.toISOString(),
        queue: queueFor(1),
        signatures: [signature()],
        events: [event(UUID7_D, orderG, { tripId: tripCancelled })],
        points: [],
        closeSignals: [],
        discardAcks: [],
      });
      expect(cancelled.json().results.events[0]).toMatchObject({
        id: UUID7_D,
        status: 'error',
        code: ERROR_CODES.DELIVERY_TRIP_CANCELLED,
      });

      const missingSignature = await sync(deviceActive.token, {
        deviceNow: currentNow.toISOString(),
        queue: queueFor(2),
        signatures: [],
        events: [
          event(UUID7_D, orderC, {
            tripId: tripActive,
            signatureId: '01950000-0000-7000-8000-000000020099',
          }),
          event(UUID7_E, orderC, {
            tripId: tripActive,
            signatureId: SIG_CONFLICT_ID,
          }),
        ],
        points: [],
        closeSignals: [],
        discardAcks: [],
      });
      expect(missingSignature.json().results.events[0]).toMatchObject({
        id: UUID7_D,
        code: ERROR_CODES.DELIVERY_SIGNATURE_NOT_FOUND,
      });
      expect(missingSignature.json().results.events[1]).toMatchObject({
        id: UUID7_E,
        code: ERROR_CODES.DELIVERY_SIGNATURE_NOT_FOUND,
      });

      const invalidSignature = await sync(deviceActive.token, {
        deviceNow: currentNow.toISOString(),
        queue: queueFor(1),
        signatures: [
          signature(SIG_CONFLICT_ID, {
            strokes: [
              [
                [10, 10],
                [2000, 10],
              ],
            ],
          }),
        ],
        events: [
          event(UUID7_D, orderC, {
            tripId: tripActive,
            signatureId: SIG_CONFLICT_ID,
          }),
        ],
        points: [],
        closeSignals: [],
        discardAcks: [],
      });
      expect(invalidSignature.json().results.events[0]).toMatchObject({
        id: UUID7_D,
        code: ERROR_CODES.SIGNATURE_INVALID,
      });

      const conflict = await sync(deviceActive.token, {
        deviceNow: currentNow.toISOString(),
        queue: queueFor(1),
        signatures: [
          signature(SIG_ID, {
            strokes: [
              [
                [10, 10],
                [40, 50],
              ],
            ],
          }),
        ],
        events: [event(UUID7_D, orderC, { tripId: tripActive })],
        points: [],
        closeSignals: [],
        discardAcks: [],
      });
      expect(conflict.json().results.events[0]).toMatchObject({
        id: UUID7_D,
        code: ERROR_CODES.SIGNATURE_ID_CONFLICT,
      });

      const invalidContent = await sync(deviceActive.token, {
        deviceNow: currentNow.toISOString(),
        queue: queueFor(1),
        signatures: [signature()],
        events: [
          event(UUID7_D, orderC, {
            tripId: tripActive,
            recipientName: '   ',
          }),
        ],
        points: [],
        closeSignals: [],
        discardAcks: [],
      });
      expect(invalidContent.statusCode).toBe(200);
      expect(invalidContent.json().results.events[0]).toMatchObject({
        id: UUID7_D,
        status: 'error',
        code: ERROR_CODES.VALIDATION_ERROR,
      });

      const rows = await pool.query<{ order_id: string }>(
        `SELECT order_id FROM delivery_events ORDER BY order_id`,
      );
      expect(rows.rows.map((row) => row.order_id).sort()).toEqual([orderA, orderB].sort());
    });

    it('accepts a pending field event for a closed trip with frozen verdict', async () => {
      const response = await sync(deviceClosed.token, {
        deviceNow: currentNow.toISOString(),
        queue: queueFor(1),
        signatures: [
          signature(SIG_CONFLICT_ID, {
            capturedAt: currentNow.toISOString(),
          }),
        ],
        events: [
          event(UUID7_E, orderE, {
            tripId: tripClosedFrozen,
            signatureId: SIG_CONFLICT_ID,
            occurredAt: currentNow.toISOString(),
          }),
        ],
        points: [],
        closeSignals: [],
        discardAcks: [],
      });
      expect(response.statusCode).toBe(200);
      expect(response.json().results.events).toEqual([
        { id: UUID7_E, status: 'sincronizado', duplicate: false },
      ]);
      const stored = await pool.query<{ occurred_at: Date; clock_offset_ms: number }>(
        `SELECT occurred_at, clock_offset_ms FROM delivery_events WHERE id = $1`,
        [UUID7_E],
      );
      expect(stored.rows[0]!.occurred_at.toISOString()).toBe(currentNow.toISOString());
      expect(Number(stored.rows[0]!.clock_offset_ms)).toBe(0);
    });

    it('enforces append-only triggers and clock/channel/order constraints', async () => {
      const reject = async (sql: string, params: unknown[] = []) => {
        let error: unknown;
        try {
          await pool.query(sql, params);
        } catch (err) {
          error = err;
        }
        expect(error).toBeTruthy();
        return error as { code?: string; constraint?: string; message?: string };
      };

      const updateEvent = await reject(
        `UPDATE delivery_events SET recipient_name = 'Cambiado' WHERE id = $1`,
        [UUID7_A],
      );
      expect(updateEvent.code).toBe('23001');
      const deleteEvent = await reject(`DELETE FROM delivery_events WHERE id = $1`, [UUID7_A]);
      expect(deleteEvent.code).toBe('23001');
      const truncateEvents = await reject(`TRUNCATE delivery_events CASCADE`);
      expect(truncateEvents).toBeTruthy();
      const updateSig = await reject(
        `UPDATE delivery_signatures SET stroke_count = 2 WHERE id = $1`,
        [SIG_ID],
      );
      expect(updateSig.code).toBe('23001');
      const deleteSig = await reject(`DELETE FROM delivery_signatures WHERE id = $1`, [SIG_ID]);
      expect(deleteSig.code).toBe('23001');
      const truncateSig = await reject(`TRUNCATE delivery_signatures CASCADE`);
      expect(truncateSig).toBeTruthy();

      // CHECK de canal/tipo incoherente.
      const wrongChannel = await reject(
        `INSERT INTO delivery_events (
           id, order_id, trip_id, trip_stop_id, channel, evidence_type, occurred_at,
           device_occurred_at, clock_offset_ms, received_at, recipient_name,
           signature_id, mobile_device_id
         ) SELECT $1, $2, trip_id, trip_stop_id, 'campo', 'foto_documento', now(),
                  now(), 0, now(), 'Ana', $3, mobile_device_id
             FROM delivery_events WHERE id = $4`,
        ['01950000-0000-7000-8000-000000019999', orderC, '01950000-0000-7000-8000-000000020099', UUID7_A],
      );
      expect(wrongChannel.code).toBe('23514');

      // CHECK de fórmula de reloj: occurred_at debe ser crudo + offset ms.
      const wrongClock = await reject(
        `INSERT INTO delivery_events (
           id, order_id, trip_id, trip_stop_id, channel, evidence_type, occurred_at,
           device_occurred_at, clock_offset_ms, received_at, recipient_name,
           signature_id, mobile_device_id
         ) SELECT $1, $2, trip_id, trip_stop_id, 'campo', 'firma',
                now() + interval '10 seconds', now(), 0, now(), 'Ana',
                signature_id, mobile_device_id
             FROM delivery_events WHERE id = $3`,
        ['01950000-0000-7000-8000-000000019998', orderC, UUID7_A],
      );
      expect(wrongClock.code).toBe('23514');

      // UNIQUE un evento por pedido.
      const duplicateOrder = await reject(
        `INSERT INTO delivery_events (
           id, order_id, trip_id, trip_stop_id, channel, evidence_type, occurred_at,
           device_occurred_at, clock_offset_ms, received_at, recipient_name,
           signature_id, mobile_device_id
         ) SELECT $1, order_id, trip_id, trip_stop_id, channel, evidence_type,
                  occurred_at, device_occurred_at, clock_offset_ms, received_at,
                  recipient_name, signature_id, mobile_device_id
             FROM delivery_events WHERE id = $2`,
        ['01950000-0000-7000-8000-000000019997', UUID7_A],
      );
      expect(duplicateOrder.code).toBe('23505');
      expect(duplicateOrder.constraint).toBe('delivery_events_one_per_order');
    });

    it('exposes the analysis view/DTO, optional E08 mapping and delivery evidence read API', async () => {
      const viewRows = await pool.query<{
        delivery_event_id: string;
        order_id: string;
        trip_id: string;
        occurred_at: Date;
        received_at: Date;
        channel: string;
        evidence: string;
        signature_id: string | null;
        photo_id: string | null;
      }>(
        `SELECT delivery_event_id, order_id, trip_id, occurred_at, received_at,
                channel, evidence, signature_id, photo_id
           FROM delivery_event_analysis_v ORDER BY order_id`,
      );
      expect(viewRows.rows).toHaveLength(3);
      const viewA = viewRows.rows.find((row) => row.order_id === orderA)!;
      expect(viewA.delivery_event_id).toBe(UUID7_A);
      expect(viewA.occurred_at.toISOString()).toBe('2026-12-25T11:56:00.000Z');
      expect(viewA.received_at.toISOString()).toBe('2026-12-25T12:00:00.000Z');
      expect(viewA.channel).toBe('campo');
      expect(viewA.evidence).toBe('firma');
      expect(viewA.signature_id).toBe(SIG_ID);
      expect(viewA.photo_id).toBeNull();
      expect(viewRows.rows.some((row) => row.order_id === orderC)).toBe(false);

      const { loadDeliveryEventForAnalysis } = await import('../../src/deliveries/evidence.js');
      const analysisA = await loadDeliveryEventForAnalysis(pool, orderA);
      expect(analysisA).toEqual({
        orderId: orderA,
        eventId: UUID7_A,
        occurredAt: '2026-12-25T11:56:00.000Z',
        channel: 'campo',
        evidenceType: 'firma',
        evidenceReference: `firma:${SIG_ID}`,
        receivedAt: '2026-12-25T12:00:00.000Z',
      });
      const mapped = toAnalysisDeliveryEvent(analysisA as DeliveryEventForAnalysis);
      expect(mapped).toEqual({
        occurredAt: '2026-12-25T11:56:00.000Z',
        channel: 'campo',
        evidence: 'firma',
      });
      expect(await loadDeliveryEventForAnalysis(pool, orderC)).toBeNull();
      expect(toAnalysisDeliveryEvent(null)).toBeNull();

      const list = await app.inject({
        method: 'GET',
        url: '/api/v1/deliveries/evidence/trips?date=2026-12-25',
        cookies: supervisorCookies(),
      });
      expect(list.statusCode).toBe(200);
      const listBody = list.json() as EvidenceTripListResponse;
      const summary = listBody.items.find((item) => item.tripId === tripActive)!;
      expect(summary.ordersWithEvidenceCount).toBe(2);
      expect(summary.deliveryOrderCount).toBe(7);
      expect(summary.channels).toEqual(['campo']);
      expect(summary.verdict).toBeNull();
      const closedSummary = listBody.items.find((item) => item.tripId === tripClosedFrozen)!;
      expect(closedSummary.verdict?.frozen).toBe(true);

      const listOwner = await app.inject({
        method: 'GET',
        url: '/api/v1/deliveries/evidence/trips?date=2026-12-25',
        cookies: { [SESSION_COOKIE_NAME]: dueno.cookie },
      });
      expect(listOwner.statusCode).toBe(200);

      const detail = await app.inject({
        method: 'GET',
        url: `/api/v1/deliveries/evidence/trips/${tripActive}`,
        cookies: supervisorCookies(),
      });
      expect(detail.statusCode).toBe(200);
      const detailBody = detail.json() as EvidenceTripDetail;
      expect(detailBody.crew.operator.id).toBe(operatorId);
      expect(detailBody.crew.operator.fullName).toBe('Luis Ramírez');
      expect(detailBody.stops).toHaveLength(1);
      const orderEventA = detailBody.stops[0]!.orders.find((order) => order.orderId === orderA)!;
      expect(orderEventA.orderStatus).toBe('asignado');
      expect(orderEventA.event).toMatchObject({
        id: UUID7_A,
        channel: 'campo',
        evidenceType: 'firma',
        occurredAt: '2026-12-25T11:56:00.000Z',
        deviceOccurredAt: '2026-12-25T11:26:00.000Z',
        clockOffsetMs: 1_800_000,
        receivedAt: '2026-12-25T12:00:00.000Z',
        recipientName: 'Ana Torres',
        recipientRole: 'Encargada de obra',
        recipientNote: null,
        missingItemsNote: 'Faltó 1 bulto de cemento',
        operator: { id: operatorId, fullName: 'Luis Ramírez' },
        recordedByUser: null,
        recordedByMobileDevice: { id: deviceActive.id, alias: 'Teléfono Campo 01' },
        evidence: {
          type: 'firma',
          signatureId: SIG_ID,
          capturedAt: '2026-12-25T11:55:00.000Z',
          deviceCapturedAt: '2026-12-25T11:25:00.000Z',
          clockOffsetMs: 1_800_000,
          imageUrl: `/api/v1/deliveries/signatures/${SIG_ID}/image`,
          viewBoxWidth: 1000,
          viewBoxHeight: 400,
          pointCount: 3,
        },
      });
      const orderWithoutEvent = detailBody.stops[0]!.orders.find(
        (order) => order.orderId === orderC,
      )!;
      expect(orderWithoutEvent.event).toBeNull();
      expect(orderWithoutEvent.orderStatus).toBe('asignado');

      const detailOwner = await app.inject({
        method: 'GET',
        url: `/api/v1/deliveries/evidence/trips/${tripActive}`,
        cookies: { [SESSION_COOKIE_NAME]: dueno.cookie },
      });
      expect(detailOwner.statusCode).toBe(200);

      const detailOther = await app.inject({
        method: 'GET',
        url: `/api/v1/deliveries/evidence/trips/${tripOtherUnit}`,
        cookies: supervisorCookies(),
      });
      expect(detailOther.statusCode).toBe(200);
      const otherBody = detailOther.json() as EvidenceTripDetail;
      const otherOrderA = otherBody.stops[0]!.orders.find((order) => order.orderId === orderA)!;
      expect(otherOrderA.event).toBeNull();
      expect(otherBody.trip.ordersWithEvidenceCount).toBe(0);

      for (const capped of [vendedor, administrador]) {
        const cookies = { [SESSION_COOKIE_NAME]: capped.cookie };
        expect(
          (
            await app.inject({
              method: 'GET',
              url: '/api/v1/deliveries/evidence/trips?date=2026-12-25',
              cookies,
            })
          ).statusCode,
        ).toBe(403);
        expect(
          (
            await app.inject({
              method: 'GET',
              url: `/api/v1/deliveries/evidence/trips/${tripActive}`,
              cookies,
            })
          ).statusCode,
        ).toBe(403);
        expect(
          (
            await app.inject({
              method: 'GET',
              url: `/api/v1/deliveries/signatures/${SIG_ID}/image`,
              cookies,
            })
          ).statusCode,
        ).toBe(403);
      }

      const image = await app.inject({
        method: 'GET',
        url: `/api/v1/deliveries/signatures/${SIG_ID}/image`,
        cookies: supervisorCookies(),
      });
      expect(image.statusCode).toBe(200);
      expect(image.headers['content-type']).toContain('image/svg+xml');
      expect(image.headers['cache-control']).toBe('private, no-store');
      expect(image.headers['x-content-type-options']).toBe('nosniff');
      expect(image.body).toContain('<svg');
      expect(image.body).toContain('<path');

      const imageOwner = await app.inject({
        method: 'GET',
        url: `/api/v1/deliveries/signatures/${SIG_ID}/image`,
        cookies: { [SESSION_COOKIE_NAME]: dueno.cookie },
      });
      expect(imageOwner.statusCode).toBe(200);

      const missingImage = await app.inject({
        method: 'GET',
        url: '/api/v1/deliveries/signatures/01950000-0000-7000-8000-000000029999/image',
        cookies: supervisorCookies(),
      });
      expect(missingImage.statusCode).toBe(404);
      expect(missingImage.json().code).toBe(ERROR_CODES.DELIVERY_SIGNATURE_NOT_FOUND);

      const columns = await pool.query<{ table_name: string; column_name: string }>(
        `SELECT table_name, column_name
           FROM information_schema.columns
          WHERE table_name IN (
            'delivery_events', 'delivery_signatures', 'delivery_document_photos',
            'mobile_point_clock_audit'
          ) AND column_name = 'empresa_id'`,
      );
      expect(columns.rows).toEqual([]);
    });

    it('validates evidence filters, calendar dates and cursor pagination', async () => {
      const invalidDate = await app.inject({
        method: 'GET',
        url: '/api/v1/deliveries/evidence/trips?date=2026-02-31',
        cookies: supervisorCookies(),
      });
      expect(invalidDate.statusCode).toBe(400);
      expect(invalidDate.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);

      const unknownCursor = await app.inject({
        method: 'GET',
        url: '/api/v1/deliveries/evidence/trips?date=2026-12-25&cursor=01950000-0000-7000-8000-000000099999',
        cookies: supervisorCookies(),
      });
      expect(unknownCursor.statusCode).toBe(400);
      expect(unknownCursor.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);

      const filtered = await app.inject({
        method: 'GET',
        url: '/api/v1/deliveries/evidence/trips?date=2026-12-25&channel=campo&status=cerrado&search=ERP-20486',
        cookies: supervisorCookies(),
      });
      expect(filtered.statusCode).toBe(200);
      const filteredBody = filtered.json() as EvidenceTripListResponse;
      expect(filteredBody.items.map((item) => item.tripId)).toEqual([tripClosedFrozen]);

      const firstPage = await app.inject({
        method: 'GET',
        url: '/api/v1/deliveries/evidence/trips?date=2026-12-25&limit=1',
        cookies: supervisorCookies(),
      });
      expect(firstPage.statusCode).toBe(200);
      const firstBody = firstPage.json() as EvidenceTripListResponse;
      expect(firstBody.items).toHaveLength(1);
      expect(firstBody.nextCursor).toBeTruthy();
      const secondPage = await app.inject({
        method: 'GET',
        url: `/api/v1/deliveries/evidence/trips?date=2026-12-25&limit=1&cursor=${firstBody.nextCursor}`,
        cookies: supervisorCookies(),
      });
      expect(secondPage.statusCode).toBe(200);
      const secondBody = secondPage.json() as EvidenceTripListResponse;
      expect(secondBody.items).toHaveLength(1);
      expect(secondBody.items[0]!.tripId).not.toBe(firstBody.items[0]!.tripId);
    });

    it('handles concurrent sync of the same UUIDv7 and of two events for one order', async () => {
      currentNow = new Date('2026-12-25T12:15:00.000Z');
      const sameIdBody = (recipientName: string) => ({
        deviceNow: currentNow.toISOString(),
        queue: queueFor(1),
        signatures: [],
        events: [
          event(UUID7_CONCURRENT, orderJ, {
            tripId: tripActive,
            signatureId: SIG_ID,
            occurredAt: currentNow.toISOString(),
            recipientName,
          }),
        ],
        points: [],
        closeSignals: [],
        discardAcks: [],
      });
      const [first, second] = await Promise.all([
        sync(deviceActive.token, sameIdBody('Ana Torres')),
        sync(deviceActive.token, sameIdBody('Ana Torres')),
      ]);
      expect(first.statusCode).toBe(200);
      expect(second.statusCode).toBe(200);
      const results = [first, second].map(
        (response) => (response.json() as SyncResponse).results.events[0]!,
      );
      expect(results.every((result) => result.status === 'sincronizado')).toBe(true);
      expect(results.filter((result) => !result.duplicate)).toHaveLength(1);
      expect(results.filter((result) => result.duplicate)).toHaveLength(1);
      const storedJ = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM delivery_events WHERE order_id = $1`,
        [orderJ],
      );
      expect(storedJ.rows[0]!.count).toBe('1');

      const distinctBody = (id: string) => ({
        deviceNow: currentNow.toISOString(),
        queue: queueFor(1),
        signatures: [],
        events: [
          event(id, orderC, {
            tripId: tripActive,
            signatureId: SIG_ID,
            occurredAt: currentNow.toISOString(),
          }),
        ],
        points: [],
        closeSignals: [],
        discardAcks: [],
      });
      const [one, two] = await Promise.all([
        sync(deviceActive.token, distinctBody(UUID7_C)),
        sync(deviceActive.token, distinctBody(UUID7_D)),
      ]);
      expect(one.statusCode).toBe(200);
      expect(two.statusCode).toBe(200);
      const distinctResults = [one, two].map(
        (response) => (response.json() as SyncResponse).results.events[0]!,
      );
      expect(distinctResults.filter((result) => result.status === 'sincronizado')).toHaveLength(1);
      expect(
        distinctResults.filter(
          (result) =>
            result.status === 'error' && result.code === ERROR_CODES.DELIVERY_EVENT_ALREADY_EXISTS,
        ),
      ).toHaveLength(1);
      const storedC = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM delivery_events WHERE order_id = $1`,
        [orderC],
      );
      expect(storedC.rows[0]!.count).toBe('1');

      const sharedRaceBody = (id: string, orderId: string) => ({
        deviceNow: currentNow.toISOString(),
        queue: queueFor(1),
        signatures: [signature(SIG_RACE_ID, { capturedAt: currentNow.toISOString() })],
        events: [
          event(id, orderId, {
            tripId: tripActive,
            signatureId: SIG_RACE_ID,
            occurredAt: currentNow.toISOString(),
          }),
        ],
        points: [],
        closeSignals: [],
        discardAcks: [],
      });
      const [sharedOne, sharedTwo] = await Promise.all([
        sync(deviceActive.token, sharedRaceBody(UUID7_K, orderK)),
        sync(deviceActive.token, sharedRaceBody(UUID7_L, orderL)),
      ]);
      expect(sharedOne.statusCode).toBe(200);
      expect(sharedTwo.statusCode).toBe(200);
      expect((sharedOne.json() as SyncResponse).results.events[0]).toMatchObject({
        id: UUID7_K,
        status: 'sincronizado',
        duplicate: false,
      });
      expect((sharedTwo.json() as SyncResponse).results.events[0]).toMatchObject({
        id: UUID7_L,
        status: 'sincronizado',
        duplicate: false,
      });
      const raceSignatures = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM delivery_signatures WHERE id = $1`,
        [SIG_RACE_ID],
      );
      expect(raceSignatures.rows[0]!.count).toBe('1');
      const raceEvents = await pool.query<{ order_id: string; signature_id: string }>(
        `SELECT order_id, signature_id FROM delivery_events
          WHERE order_id = ANY($1::uuid[]) ORDER BY order_id`,
        [[orderK, orderL]],
      );
      expect(raceEvents.rows).toHaveLength(2);
      expect(raceEvents.rows.every((row) => row.signature_id === SIG_RACE_ID)).toBe(true);
    });
  },
);
