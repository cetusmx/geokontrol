import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  ERROR_CODES,
  isUuidV7,
  toAnalysisDeliveryEvent,
  type CounterCaptureResponse,
  type CounterEligibleTripsResponse,
  type DeliveryPhotoMeta,
  type EvidenceTripDetail,
  type EvidenceTripListResponse,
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

const FIELD_SIGNATURE_ID = '01950000-0000-7000-8000-000000030001';
const FIELD_EVENT_ID = '01950000-0000-7000-8000-000000030002';

const JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const WEBP_BYTES = Buffer.concat([
  Buffer.from('RIFF', 'ascii'),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from('WEBP', 'ascii'),
  Buffer.from([0x56, 0x50, 0x38, 0x20]),
]);

function sha256HexOf(content: Buffer): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration — E03-S4 mostrador UJ-1a y consulta de evidencia',
  () => {
    let env!: IntegrationEnvironment;
    let pool: Pool;
    let app: FastifyInstance;
    let currentNow = new Date('2026-12-25T18:00:00.000Z');

    let supervisor: { userId: string; cookie: string };
    let dueno: { userId: string; cookie: string };
    let vendedor: { userId: string; cookie: string };
    let administrador: { userId: string; cookie: string };

    let operatorId: string;
    let customerId: string;
    let deliveryPointId: string;

    let unitA: string;
    let unitB: string;
    let unitC: string;
    let unitD: string;
    let unitE: string;
    let unitF: string;
    let unitInactive: string;

    let tripActive: string;
    let tripClosedOpen: string;
    let tripClosedVerdictOpen: string;
    let tripClosedFrozen: string;
    let tripAssigned: string;
    let tripCancelled: string;

    let orderA: string;
    let orderB: string;
    let orderC: string;
    let orderD: string;
    let orderG: string;
    let orderH: string;
    let orderI: string;
    let orderJ: string;
    let orderCancelled: string;
    let orderField: string;
    let orderNoEvent: string;
    let orderSpecial: string;

    let deviceActive: { id: string; token: string };
    let auditCountBefore = 0;

    let photoJpeg: DeliveryPhotoMeta;
    let photoPng: DeliveryPhotoMeta;
    let photoWebp: DeliveryPhotoMeta;
    let photoFourth: DeliveryPhotoMeta;
    let photoReject: DeliveryPhotoMeta;
    let counterEventOrderA = '';
    let counterEventOrderB = '';

    const supervisorCookies = () => ({ [SESSION_COOKIE_NAME]: supervisor.cookie });
    const ownerCookies = () => ({ [SESSION_COOKIE_NAME]: dueno.cookie });

    async function insertOrder(folio: string, status: string): Promise<string> {
      const validation = await pool.query<{ id: string }>(
        `INSERT INTO osrm_validations (
           requested_by, origin_lat, origin_lng, dest_lat, dest_lng, outcome,
           eta_seconds, distance_meters, snap_distance_meters, http_status
         ) VALUES ($1, 21.10, -101.62, 21.11, -101.63, 'ruta_disponible', 1200, 15000, 20, 200)
         RETURNING id`,
        [supervisor.userId],
      );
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
        [folio, customerId, deliveryPointId, validation.rows[0]!.id, status, supervisor.userId],
      );
      return result.rows[0]!.id;
    }

    async function insertUnit(code: string, isActive = true): Promise<string> {
      const result = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate, is_active, created_by)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [code, `PLM-${code.slice(-2)}`, isActive, supervisor.userId],
      );
      return result.rows[0]!.id;
    }

    async function insertTrip(
      tripNumber: number,
      unitId: string,
      status: string,
      plannedDepartureAt: string,
    ): Promise<string> {
      const result = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, closed_at, closed_by,
           close_source, cancelled_at, created_by
         ) VALUES (
           DATE '2026-12-25', $1, $2, $3, $4,
           $5, $5::timestamptz + interval '4 hours',
           CASE WHEN $4 IN ('en_curso', 'cerrado', 'cancelado') THEN $5::timestamptz END,
           CASE WHEN $4 = 'cerrado' THEN $5::timestamptz + interval '3 hours' END,
           CASE WHEN $4 = 'cerrado' THEN $6::uuid END,
           CASE WHEN $4 = 'cerrado' THEN 'manual' END,
           CASE WHEN $4 = 'cancelado' THEN $5::timestamptz END,
           $6::uuid
         ) RETURNING id`,
        [tripNumber, unitId, operatorId, status, plannedDepartureAt, supervisor.userId],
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
        remoteAddress: `10.40.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}`,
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

    async function uploadPhoto(
      bytes: Buffer,
      mediaType: string,
      cookies = supervisorCookies(),
    ) {
      return app.inject({
        method: 'POST',
        url: '/api/v1/deliveries/counter/photos',
        cookies,
        headers: { 'content-type': mediaType },
        payload: bytes,
      });
    }

    async function capture(
      payload: Record<string, unknown>,
      cookies = supervisorCookies(),
    ) {
      return app.inject({
        method: 'POST',
        url: '/api/v1/deliveries/counter',
        cookies,
        payload,
      });
    }

    beforeAll(async () => {
      env = await createIntegrationEnvironment({ mobileNow: () => currentNow });
      pool = env.pool;
      app = env.app;

      supervisor = await createSessionUser(pool, {
        username: 'm.lopez',
        fullName: 'María López',
        role: 'supervisor',
        password: 'DeliveryPassword123!',
      });
      dueno = await createSessionUser(pool, {
        username: 'd.dueno',
        fullName: 'Dueño de Entregas',
        role: 'dueno',
        password: 'DeliveryPassword123!',
      });
      vendedor = await createSessionUser(pool, {
        username: 'v.ventas',
        fullName: 'Vendedor de Entregas',
        role: 'vendedor',
        password: 'DeliveryPassword123!',
      });
      administrador = await createSessionUser(pool, {
        username: 'a.admin',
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

      unitA = await insertUnit('U-01');
      unitB = await insertUnit('U-02');
      unitC = await insertUnit('U-03');
      unitD = await insertUnit('U-04');
      unitE = await insertUnit('U-05');
      unitF = await insertUnit('U-06');
      unitInactive = await insertUnit('U-07', false);

      tripActive = await insertTrip(42, unitA, 'en_curso', '2026-12-25T14:00:00.000Z');
      tripClosedOpen = await insertTrip(40, unitB, 'cerrado', '2026-12-25T13:00:00.000Z');
      tripClosedVerdictOpen = await insertTrip(
        41,
        unitC,
        'cerrado',
        '2026-12-25T12:30:00.000Z',
      );
      tripClosedFrozen = await insertTrip(
        39,
        unitD,
        'cerrado',
        '2026-12-25T12:00:00.000Z',
      );
      tripAssigned = await insertTrip(43, unitE, 'asignado', '2026-12-25T15:00:00.000Z');
      tripCancelled = await insertTrip(44, unitF, 'cancelado', '2026-12-25T15:30:00.000Z');

      orderA = await insertOrder('ERP-30470', 'asignado');
      orderB = await insertOrder('ERP-30471', 'capturado');
      orderC = await insertOrder('ERP-30472', 'asignado');
      orderD = await insertOrder('ERP-30473', 'asignado');
      orderG = await insertOrder('ERP-30474', 'asignado');
      orderH = await insertOrder('ERP-30475', 'asignado');
      orderI = await insertOrder('ERP-30476', 'asignado');
      orderJ = await insertOrder('ERP-30477', 'asignado');
      orderCancelled = await insertOrder('ERP-30478', 'cancelado');
      orderField = await insertOrder('ERP-30479', 'asignado');
      orderNoEvent = await insertOrder('ERP-30480', 'asignado');
      orderSpecial = await insertOrder('ERP-30481', 'asignado');

      const activeStop = await insertStop(tripActive, 1, 'entrega');
      const activeSpecial = await insertStop(tripActive, 2, 'comida');
      await attachOrder(activeStop, orderA);
      await attachOrder(activeStop, orderB);
      await attachOrder(activeStop, orderC);
      await attachOrder(activeStop, orderCancelled);
      await attachOrder(activeStop, orderField);
      await attachOrder(activeStop, orderNoEvent);
      await attachOrder(activeSpecial, orderSpecial);

      const closedOpenStop = await insertStop(tripClosedOpen, 1, 'entrega');
      const closedVerdictOpenStop = await insertStop(tripClosedVerdictOpen, 1, 'entrega');
      const closedFrozenStop = await insertStop(tripClosedFrozen, 1, 'entrega');
      const assignedStop = await insertStop(tripAssigned, 1, 'entrega');
      const cancelledStop = await insertStop(tripCancelled, 1, 'entrega');
      await attachOrder(closedOpenStop, orderD);
      await attachOrder(closedVerdictOpenStop, orderG);
      await attachOrder(closedFrozenStop, orderH);
      await attachOrder(assignedStop, orderI);
      await attachOrder(cancelledStop, orderJ);

      await pool.query(
        `INSERT INTO trip_verdicts (
           trip_id, verdict, coverage_ratio, threshold, rule_version, frozen_at
         ) VALUES
           ($1, 'incompleto', 0.7000, 0.8000, 1, NULL),
           ($2, 'completo', 0.9500, 0.8000, 1, now())`,
        [tripClosedVerdictOpen, tripClosedFrozen],
      );

      deviceActive = await pairDevice(tripActive, 'Teléfono Campo 01');

      const signatureDigest = crypto.createHash('sha256').update('field-signature').digest();
      await pool.query(
        `INSERT INTO delivery_signatures (
           id, mobile_device_id, view_box_width, view_box_height, strokes,
           stroke_count, point_count, sha256, byte_size, received_at,
           device_captured_at, clock_offset_ms, captured_at
         ) VALUES (
           $1, $2, 1000, 400, $3::jsonb, 1, 2, $4, 16, $5, $6, 1800000, $7
         )`,
        [
          FIELD_SIGNATURE_ID,
          deviceActive.id,
          JSON.stringify([[[10, 20], [30, 40]]]),
          signatureDigest,
          new Date('2026-12-25T17:36:00.000Z'),
          new Date('2026-12-25T17:00:00.000Z'),
          new Date('2026-12-25T17:30:00.000Z'),
        ],
      );
      await pool.query(
        `INSERT INTO delivery_events (
           id, order_id, trip_id, trip_stop_id, channel, evidence_type,
           occurred_at, device_occurred_at, clock_offset_ms, received_at,
           recipient_name, recipient_role, recipient_note, missing_items_note,
           counter_observation, signature_id, photo_id, mobile_device_id, recorded_by_user_id
         ) VALUES (
           $1, $2, $3, $4, 'campo', 'firma',
           $5, $6, 1800000, $7,
           'Ana Torres', 'Encargada de obra', NULL, 'Faltó 1 bulto de cemento',
           NULL, $8, NULL, $9, NULL
         )`,
        [
          FIELD_EVENT_ID,
          orderField,
          tripActive,
          activeStop,
          new Date('2026-12-25T17:35:00.000Z'),
          new Date('2026-12-25T17:05:00.000Z'),
          new Date('2026-12-25T17:36:00.000Z'),
          FIELD_SIGNATURE_ID,
          deviceActive.id,
        ],
      );

      await pool.query(
        `INSERT INTO dispatch_events (entity_type, entity_id, event_type, payload, author_id)
         VALUES ('trip', $1, 'crew_corrected', $2::jsonb, $3)`,
        [
          tripClosedOpen,
          JSON.stringify({
            tripNumber: 40,
            unitCode: 'U-02',
            previous: {
              operatorId,
              operatorFullName: 'Luis Ramírez',
              assistantIds: [],
              assistantNames: [],
            },
            next: {
              operatorId,
              operatorFullName: 'Carlos Díaz',
              assistantIds: [],
              assistantNames: [],
            },
            reason: 'Error de captura en el armado',
          }),
          supervisor.userId,
        ],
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

    it('lists eligible counter trips for supervisor only and exposes exclusion reasons', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/deliveries/counter/eligible-trips',
        cookies: supervisorCookies(),
      });
      expect(response.statusCode).toBe(200);
      const body = response.json() as CounterEligibleTripsResponse;
      expect(body.serverTime).toBe(currentNow.toISOString());
      expect(body.items.map((item) => item.trip.tripId)).toEqual([
        tripActive,
        tripClosedOpen,
        tripClosedVerdictOpen,
      ]);
      expect(body.items.map((item) => item.trip.tripId)).not.toContain(tripClosedFrozen);
      expect(body.items.map((item) => item.trip.tripId)).not.toContain(tripAssigned);
      expect(body.items.map((item) => item.trip.tripId)).not.toContain(tripCancelled);

      const active = body.items.find((item) => item.trip.tripId === tripActive)!;
      const byOrder = new Map(active.orders.map((order) => [order.orderId, order]));
      expect(byOrder.get(orderA)).toMatchObject({
        erpFolio: 'ERP-30470',
        orderStatus: 'asignado',
        hasEvent: false,
        eligible: true,
        reason: null,
      });
      expect(byOrder.get(orderField)).toMatchObject({
        hasEvent: true,
        eligible: false,
        reason: 'ya_tiene_evento',
      });
      expect(byOrder.get(orderCancelled)).toMatchObject({
        orderStatus: 'cancelado',
        hasEvent: false,
        eligible: false,
        reason: 'cancelado',
      });
      const closedOpen = body.items.find((item) => item.trip.tripId === tripClosedOpen)!;
      expect(closedOpen.trip.verdict).toBeNull();
      expect(closedOpen.orders.find((order) => order.orderId === orderD)?.eligible).toBe(true);
      const closedVerdict = body.items.find(
        (item) => item.trip.tripId === tripClosedVerdictOpen,
      )!;
      expect(closedVerdict.trip.verdict).toMatchObject({
        verdict: 'incompleto',
        frozen: false,
        frozenAt: null,
      });

      for (const restricted of [dueno, vendedor, administrador]) {
        const denied = await app.inject({
          method: 'GET',
          url: '/api/v1/deliveries/counter/eligible-trips',
          cookies: { [SESSION_COOKIE_NAME]: restricted.cookie },
        });
        expect(denied.statusCode).toBe(403);
        expect(denied.json().code).toBe(ERROR_CODES.FORBIDDEN);
      }
      const noSession = await app.inject({
        method: 'GET',
        url: '/api/v1/deliveries/counter/eligible-trips',
      });
      expect(noSession.statusCode).toBe(401);
      const mobileToken = await app.inject({
        method: 'GET',
        url: '/api/v1/deliveries/counter/eligible-trips',
        headers: { authorization: `Bearer ${deviceActive.token}`, ...MOBILE_HEADERS },
      });
      expect(mobileToken.statusCode).toBe(401);
    });

    it('uploads JPEG/PNG/WebP counter photos into PostgreSQL and rejects invalid types or sizes', async () => {
      currentNow = new Date('2026-12-25T18:00:00.000Z');
      const jpegRes = await uploadPhoto(JPEG_BYTES, 'image/jpeg');
      expect(jpegRes.statusCode).toBe(201);
      photoJpeg = jpegRes.json() as DeliveryPhotoMeta;
      expect(photoJpeg).toMatchObject({
        mediaType: 'image/jpeg',
        byteSize: JPEG_BYTES.length,
        sha256Hex: sha256HexOf(JPEG_BYTES),
        uploadedBy: { id: supervisor.userId, fullName: 'María López' },
        uploadedAt: '2026-12-25T18:00:00.000Z',
        imageUrl: `/api/v1/deliveries/photos/${photoJpeg.id}/content`,
      });

      const pngRes = await uploadPhoto(PNG_BYTES, 'image/png');
      expect(pngRes.statusCode).toBe(201);
      photoPng = pngRes.json() as DeliveryPhotoMeta;
      expect(photoPng.mediaType).toBe('image/png');

      const webpRes = await uploadPhoto(WEBP_BYTES, 'image/webp');
      expect(webpRes.statusCode).toBe(201);
      photoWebp = webpRes.json() as DeliveryPhotoMeta;
      expect(photoWebp.mediaType).toBe('image/webp');

      const stored = await pool.query<{
        media_type: string;
        byte_size: number;
        sha256: Buffer;
        content: Buffer;
        uploaded_by: string;
        octet_length: number;
      }>(
        `SELECT media_type, byte_size, sha256, content, uploaded_by,
                octet_length(content) AS octet_length
           FROM delivery_document_photos WHERE id = $1`,
        [photoJpeg.id],
      );
      expect(stored.rows[0]!.media_type).toBe('image/jpeg');
      expect(stored.rows[0]!.content.equals(JPEG_BYTES)).toBe(true);
      expect(Number(stored.rows[0]!.octet_length)).toBe(JPEG_BYTES.length);
      expect(Number(stored.rows[0]!.byte_size)).toBe(JPEG_BYTES.length);
      expect(Buffer.from(stored.rows[0]!.sha256).toString('hex')).toBe(
        sha256HexOf(JPEG_BYTES),
      );
      expect(stored.rows[0]!.uploaded_by).toBe(supervisor.userId);

      const mismatch = await uploadPhoto(PNG_BYTES, 'image/jpeg');
      expect(mismatch.statusCode).toBe(400);
      expect(mismatch.json().code).toBe(ERROR_CODES.DELIVERY_PHOTO_INVALID);
      const garbage = await uploadPhoto(Buffer.from('no-es-imagen'), 'image/jpeg');
      expect(garbage.statusCode).toBe(400);
      expect(garbage.json().code).toBe(ERROR_CODES.DELIVERY_PHOTO_INVALID);

      const unsupported = await app.inject({
        method: 'POST',
        url: '/api/v1/deliveries/counter/photos',
        cookies: supervisorCookies(),
        headers: { 'content-type': 'image/gif' },
        payload: JPEG_BYTES,
      });
      expect(unsupported.statusCode).toBe(415);
      expect(unsupported.json().code).toBe(ERROR_CODES.DELIVERY_PHOTO_UNSUPPORTED_TYPE);

      const huge = Buffer.alloc(10_485_761, 0xff);
      huge[0] = 0xff;
      huge[1] = 0xd8;
      huge[2] = 0xff;
      const tooLarge = await uploadPhoto(huge, 'image/jpeg');
      expect(tooLarge.statusCode).toBe(413);
      expect(tooLarge.json().code).toBe(ERROR_CODES.DELIVERY_PHOTO_TOO_LARGE);

      for (const restricted of [dueno, vendedor, administrador]) {
        const denied = await uploadPhoto(JPEG_BYTES, 'image/jpeg', {
          [SESSION_COOKIE_NAME]: restricted.cookie,
        });
        expect(denied.statusCode).toBe(403);
      }
    });

    it('captures counter events for covered orders sharing one immutable photo', async () => {
      currentNow = new Date('2026-12-25T18:06:00.000Z');
      const response = await capture({
        tripId: tripActive,
        orderIds: [orderA, orderB],
        photoId: photoJpeg.id,
        observation: '  El teléfono se quedó sin batería  ',
      });
      expect(response.statusCode).toBe(201);
      const body = response.json() as CounterCaptureResponse;
      expect(body.photo).toEqual(photoJpeg);
      expect(body.events).toHaveLength(2);
      expect(body.events.map((event) => event.orderId).sort()).toEqual([orderA, orderB].sort());
      for (const event of body.events) {
        expect(isUuidV7(event.id)).toBe(true);
        expect(event).toMatchObject({
          tripId: tripActive,
          occurredAt: '2026-12-25T18:06:00.000Z',
          deviceOccurredAt: null,
          clockOffsetMs: null,
          receivedAt: '2026-12-25T18:06:00.000Z',
          channel: 'mostrador',
          evidenceType: 'foto_documento',
          recipientName: null,
          recipientRole: null,
          recipientNote: null,
          missingItemsNote: null,
          counterObservation: 'El teléfono se quedó sin batería',
          operator: { id: operatorId, fullName: 'Luis Ramírez' },
          recordedByUser: {
            id: supervisor.userId,
            username: 'm.lopez',
            fullName: 'María López',
            role: 'supervisor',
          },
          recordedByMobileDevice: null,
          evidence: {
            type: 'foto_documento',
            photoId: photoJpeg.id,
            imageUrl: `/api/v1/deliveries/photos/${photoJpeg.id}/content`,
            mediaType: 'image/jpeg',
            byteSize: JPEG_BYTES.length,
            sha256Hex: sha256HexOf(JPEG_BYTES),
          },
        });
      }
      const eventA = body.events.find((event) => event.orderId === orderA)!;
      const eventB = body.events.find((event) => event.orderId === orderB)!;
      expect(eventA.id).not.toBe(eventB.id);
      counterEventOrderA = eventA.id;
      counterEventOrderB = eventB.id;

      const rows = await pool.query<{
        id: string;
        order_id: string;
        channel: string;
        evidence_type: string;
        occurred_at: Date;
        received_at: Date;
        device_occurred_at: Date | null;
        clock_offset_ms: number | null;
        recipient_name: string | null;
        recipient_role: string | null;
        recipient_note: string | null;
        missing_items_note: string | null;
        counter_observation: string | null;
        signature_id: string | null;
        photo_id: string | null;
        mobile_device_id: string | null;
        recorded_by_user_id: string | null;
      }>(
        `SELECT id, order_id, channel, evidence_type, occurred_at, received_at,
                device_occurred_at, clock_offset_ms, recipient_name, recipient_role,
                recipient_note, missing_items_note, counter_observation, signature_id,
                photo_id, mobile_device_id, recorded_by_user_id
           FROM delivery_events
          WHERE order_id = ANY($1::uuid[])
          ORDER BY order_id`,
        [[orderA, orderB]],
      );
      expect(rows.rows).toHaveLength(2);
      for (const row of rows.rows) {
        expect(row.channel).toBe('mostrador');
        expect(row.evidence_type).toBe('foto_documento');
        expect(row.occurred_at.toISOString()).toBe('2026-12-25T18:06:00.000Z');
        expect(row.received_at.toISOString()).toBe('2026-12-25T18:06:00.000Z');
        expect(row.device_occurred_at).toBeNull();
        expect(row.clock_offset_ms).toBeNull();
        expect(row.recipient_name).toBeNull();
        expect(row.recipient_role).toBeNull();
        expect(row.recipient_note).toBeNull();
        expect(row.missing_items_note).toBeNull();
        expect(row.counter_observation).toBe('El teléfono se quedó sin batería');
        expect(row.signature_id).toBeNull();
        expect(row.photo_id).toBe(photoJpeg.id);
        expect(row.mobile_device_id).toBeNull();
        expect(row.recorded_by_user_id).toBe(supervisor.userId);
      }

      const orders = await pool.query<{ id: string; status: string }>(
        `SELECT id, status FROM orders WHERE id = ANY($1::uuid[]) ORDER BY id`,
        [[orderA, orderB]],
      );
      expect(orders.rows.find((row) => row.id === orderA)?.status).toBe('asignado');
      expect(orders.rows.find((row) => row.id === orderB)?.status).toBe('capturado');
      const audit = await pool.query<{ count: string }>(
        `SELECT count(*) AS count FROM order_audit_events WHERE order_id = $1`,
        [orderA],
      );
      expect(Number(audit.rows[0]?.count ?? 0)).toBe(auditCountBefore);
    });

    it('rejects photo reuse, rolls back failed captures and reuses an unreferenced photoId', async () => {
      currentNow = new Date('2026-12-25T18:10:00.000Z');
      const reused = await capture({
        tripId: tripActive,
        orderIds: [orderNoEvent],
        photoId: photoJpeg.id,
      });
      expect(reused.statusCode).toBe(409);
      expect(reused.json().code).toBe(ERROR_CODES.DELIVERY_PHOTO_ALREADY_USED);

      // La captura falla entera por un pedido ajeno: no debe crear el evento del pedido válido.
      const failed = await capture({
        tripId: tripActive,
        orderIds: [orderC, orderD],
        photoId: photoPng.id,
      });
      expect(failed.statusCode).toBe(409);
      expect(failed.json().code).toBe(ERROR_CODES.DELIVERY_ORDER_NOT_IN_TRIP);
      const noC = await pool.query(`SELECT 1 FROM delivery_events WHERE order_id = $1`, [orderC]);
      expect(noC.rows).toEqual([]);
      const unused = await pool.query(
        `SELECT 1 FROM delivery_events WHERE photo_id = $1`,
        [photoPng.id],
      );
      expect(unused.rows).toEqual([]);

      // La misma foto no referenciada puede reintentarse para la captura corregida.
      const retried = await capture({
        tripId: tripActive,
        orderIds: [orderC],
        photoId: photoPng.id,
      });
      expect(retried.statusCode).toBe(201);
      expect((retried.json() as CounterCaptureResponse).events).toHaveLength(1);
      expect((retried.json() as CounterCaptureResponse).events[0]!.orderId).toBe(orderC);

      // Viaje cerrado sin veredicto (fila ausente) admite mostrador y observación opcional nula.
      const closedAbsent = await capture({
        tripId: tripClosedOpen,
        orderIds: [orderD],
        photoId: photoWebp.id,
      });
      expect(closedAbsent.statusCode).toBe(201);
      const closedBody = closedAbsent.json() as CounterCaptureResponse;
      expect(closedBody.events[0]).toMatchObject({
        orderId: orderD,
        channel: 'mostrador',
        evidenceType: 'foto_documento',
        counterObservation: null,
        occurredAt: '2026-12-25T18:10:00.000Z',
        receivedAt: '2026-12-25T18:10:00.000Z',
      });
      expect(closedBody.photo.id).toBe(photoWebp.id);

      // Viaje cerrado con veredicto presente y frozen_at IS NULL admite mostrador; observación vacía → null.
      const fourth = await uploadPhoto(JPEG_BYTES, 'image/jpeg');
      expect(fourth.statusCode).toBe(201);
      photoFourth = fourth.json() as DeliveryPhotoMeta;
      const closedVerdict = await capture({
        tripId: tripClosedVerdictOpen,
        orderIds: [orderG],
        photoId: photoFourth.id,
        observation: '   ',
      });
      expect(closedVerdict.statusCode).toBe(201);
      expect((closedVerdict.json() as CounterCaptureResponse).events[0]!.counterObservation).toBeNull();
    });

    it('rejects out-of-window trips, frozen verdicts, cancelled/foreign/existing orders and bad payloads', async () => {
      currentNow = new Date('2026-12-25T18:15:00.000Z');
      const rejectPhotoRes = await uploadPhoto(JPEG_BYTES, 'image/jpeg');
      expect(rejectPhotoRes.statusCode).toBe(201);
      photoReject = rejectPhotoRes.json() as DeliveryPhotoMeta;

      const expectCode = async (
        tripId: string,
        orderIds: string[],
        photoId: string,
        status: number,
        code: string,
        extra: Record<string, unknown> = {},
      ) => {
        const response = await capture({ tripId, orderIds, photoId, ...extra });
        expect(response.statusCode).toBe(status);
        expect(response.json().code).toBe(code);
      };

      await expectCode(tripAssigned, [orderI], photoReject.id, 409, ERROR_CODES.COUNTER_TRIP_NOT_ELIGIBLE);
      await expectCode(tripCancelled, [orderJ], photoReject.id, 409, ERROR_CODES.COUNTER_TRIP_NOT_ELIGIBLE);
      await expectCode(tripClosedFrozen, [orderH], photoReject.id, 409, ERROR_CODES.TRIP_VERDICT_FROZEN);
      await expectCode(
        tripActive,
        [orderCancelled],
        photoReject.id,
        409,
        ERROR_CODES.DELIVERY_ORDER_CANCELLED,
      );
      await expectCode(
        tripActive,
        [orderSpecial],
        photoReject.id,
        409,
        ERROR_CODES.DELIVERY_ORDER_NOT_IN_TRIP,
      );
      await expectCode(
        tripActive,
        [orderField],
        photoReject.id,
        409,
        ERROR_CODES.DELIVERY_EVENT_ALREADY_EXISTS,
      );
      await expectCode(
        '01950000-0000-7000-8000-000000099999',
        [orderA],
        photoReject.id,
        404,
        ERROR_CODES.TRIP_NOT_FOUND,
      );
      await expectCode(
        tripActive,
        [orderA],
        '01950000-0000-7000-8000-000000099998',
        404,
        ERROR_CODES.DELIVERY_PHOTO_NOT_FOUND,
      );
      await expectCode(
        tripActive,
        [orderNoEvent],
        photoJpeg.id,
        409,
        ERROR_CODES.DELIVERY_PHOTO_ALREADY_USED,
      );

      // Campos no aceptados por contrato: fecha retroactiva, receptor o campos extra.
      for (const extra of [
        { occurredAt: '2026-12-25T10:00:00.000Z' },
        { date: '2026-12-25' },
        { retroactiveDate: '2026-12-25' },
        { recipientName: 'Ana Torres' },
        { recipientRole: 'Encargada' },
        { recipientNote: 'Nota' },
        { missingItemsNote: 'Faltó' },
      ]) {
        const response = await capture({
          tripId: tripActive,
          orderIds: [orderNoEvent],
          photoId: photoReject.id,
          ...extra,
        });
        expect(response.statusCode).toBe(400);
        expect(response.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);
      }
      const duplicates = await capture({
        tripId: tripActive,
        orderIds: [orderNoEvent, orderNoEvent],
        photoId: photoReject.id,
      });
      expect(duplicates.statusCode).toBe(400);
      expect(duplicates.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);
      const caseDuplicates = await capture({
        tripId: tripActive,
        orderIds: [orderNoEvent.toUpperCase(), orderNoEvent],
        photoId: photoReject.id,
      });
      expect(caseDuplicates.statusCode).toBe(400);
      expect(caseDuplicates.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);
      const emptyOrders = await capture({
        tripId: tripActive,
        orderIds: [],
        photoId: photoReject.id,
      });
      expect(emptyOrders.statusCode).toBe(400);
      const longObservation = await capture({
        tripId: tripActive,
        orderIds: [orderNoEvent],
        photoId: photoReject.id,
        observation: 'x'.repeat(501),
      });
      expect(longObservation.statusCode).toBe(400);

      for (const restricted of [dueno, vendedor, administrador]) {
        const denied = await capture(
          { tripId: tripActive, orderIds: [orderNoEvent], photoId: photoReject.id },
          { [SESSION_COOKIE_NAME]: restricted.cookie },
        );
        expect(denied.statusCode).toBe(403);
      }
      const mobileDenied = await app.inject({
        method: 'POST',
        url: '/api/v1/deliveries/counter',
        headers: { authorization: `Bearer ${deviceActive.token}`, ...MOBILE_HEADERS },
        payload: { tripId: tripActive, orderIds: [orderNoEvent], photoId: photoReject.id },
      });
      expect(mobileDenied.statusCode).toBe(401);

      const noEvent = await pool.query(`SELECT 1 FROM delivery_events WHERE order_id = $1`, [
        orderNoEvent,
      ]);
      expect(noEvent.rows).toEqual([]);
      const rejectPhotoUnused = await pool.query(
        `SELECT 1 FROM delivery_events WHERE photo_id = $1`,
        [photoReject.id],
      );
      expect(rejectPhotoUnused.rows).toEqual([]);
    });

    it('excludes trips without delivery stops from counter eligibility', async () => {
      const unit = await insertUnit('U-90');
      const trip = await insertTrip(90, unit, 'en_curso', '2026-12-25T16:00:00.000Z');
      await insertStop(trip, 1, 'comida');
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/deliveries/counter/eligible-trips',
        cookies: supervisorCookies(),
      });
      expect(response.statusCode).toBe(200);
      expect(
        (response.json() as CounterEligibleTripsResponse).items.map(
          (item) => item.trip.tripId,
        ),
      ).not.toContain(trip);
    });

    it('serializes concurrent captures sharing a photo and rejects one with ALREADY_USED', async () => {
      const unitA = await insertUnit('U-91');
      const unitB = await insertUnit('U-92');
      const tripA = await insertTrip(91, unitA, 'en_curso', '2026-12-25T16:10:00.000Z');
      const tripB = await insertTrip(92, unitB, 'cerrado', '2026-12-25T16:20:00.000Z');
      const stopA = await insertStop(tripA, 1, 'entrega');
      const stopB = await insertStop(tripB, 1, 'entrega');
      const orderA = await insertOrder('ERP-30500', 'asignado');
      const orderB = await insertOrder('ERP-30501', 'asignado');
      await attachOrder(stopA, orderA);
      await attachOrder(stopB, orderB);

      const photoRes = await uploadPhoto(JPEG_BYTES, 'image/jpeg');
      expect(photoRes.statusCode).toBe(201);
      const photo = photoRes.json() as DeliveryPhotoMeta;
      const [first, second] = await Promise.all([
        capture({ tripId: tripA, orderIds: [orderA], photoId: photo.id }),
        capture({ tripId: tripB, orderIds: [orderB], photoId: photo.id }),
      ]);
      expect([first.statusCode, second.statusCode].sort()).toEqual([201, 409]);
      const rejected = first.statusCode === 409 ? first : second;
      expect(rejected.json().code).toBe(ERROR_CODES.DELIVERY_PHOTO_ALREADY_USED);
      const events = await pool.query<{ count: string }>(
        `SELECT count(*) AS count FROM delivery_events WHERE photo_id = $1`,
        [photo.id],
      );
      expect(Number(events.rows[0]?.count ?? 0)).toBe(1);
    });

    it('locks rows so a concurrent verdict freeze rejects the pending counter capture', async () => {
      const unit = await insertUnit('U-93');
      const trip = await insertTrip(93, unit, 'cerrado', '2026-12-25T16:30:00.000Z');
      const stop = await insertStop(trip, 1, 'entrega');
      const order = await insertOrder('ERP-30502', 'asignado');
      await attachOrder(stop, order);
      await pool.query(
        `INSERT INTO trip_verdicts (
           trip_id, verdict, coverage_ratio, threshold, rule_version, frozen_at
         ) VALUES ($1, 'completo', 0.9500, 0.8000, 1, NULL)`,
        [trip],
      );
      const photoRes = await uploadPhoto(JPEG_BYTES, 'image/jpeg');
      expect(photoRes.statusCode).toBe(201);
      const photo = photoRes.json() as DeliveryPhotoMeta;

      const locker = await pool.connect();
      try {
        await locker.query('BEGIN');
        await locker.query(
          `UPDATE trip_verdicts SET frozen_at = now() WHERE trip_id = $1`,
          [trip],
        );
        const pending = capture({ tripId: trip, orderIds: [order], photoId: photo.id });
        await new Promise((resolve) => setTimeout(resolve, 150));
        await locker.query('COMMIT');
        const response = await pending;
        expect(response.statusCode).toBe(409);
        expect(response.json().code).toBe(ERROR_CODES.TRIP_VERDICT_FROZEN);
      } finally {
        await locker.query('ROLLBACK').catch(() => undefined);
        locker.release();
      }
      const events = await pool.query(
        `SELECT 1 FROM delivery_events WHERE order_id = $1`,
        [order],
      );
      expect(events.rows).toEqual([]);
    });

    it('serves evidence list/detail for field and counter events with filters and authenticated photo/signature', async () => {
      currentNow = new Date('2026-12-25T18:20:00.000Z');
      const list = await app.inject({
        method: 'GET',
        url: '/api/v1/deliveries/evidence/trips?date=2026-12-25',
        cookies: supervisorCookies(),
      });
      expect(list.statusCode).toBe(200);
      const listBody = list.json() as EvidenceTripListResponse;
      const summary = listBody.items.find((item) => item.tripId === tripActive)!;
      expect(summary.ordersWithEvidenceCount).toBe(4);
      expect(summary.deliveryOrderCount).toBe(6);
      expect(summary.channels).toEqual(['campo', 'mostrador']);
      expect(listBody.serverTime).toBe('2026-12-25T18:20:00.000Z');

      const ownerList = await app.inject({
        method: 'GET',
        url: '/api/v1/deliveries/evidence/trips?date=2026-12-25',
        cookies: ownerCookies(),
      });
      expect(ownerList.statusCode).toBe(200);
      expect((ownerList.json() as EvidenceTripListResponse).items.map((item) => item.tripId)).toEqual(
        listBody.items.map((item) => item.tripId),
      );

      const filteredChannel = await app.inject({
        method: 'GET',
        url: '/api/v1/deliveries/evidence/trips?date=2026-12-25&channel=mostrador',
        cookies: supervisorCookies(),
      });
      expect(filteredChannel.statusCode).toBe(200);
      const channelTrips = (filteredChannel.json() as EvidenceTripListResponse).items;
      expect(channelTrips.map((item) => item.tripId)).toEqual(
        expect.arrayContaining([tripActive, tripClosedOpen, tripClosedVerdictOpen]),
      );
      expect(channelTrips.map((item) => item.tripId)).not.toContain(tripClosedFrozen);

      const filteredUnit = await app.inject({
        method: 'GET',
        url: `/api/v1/deliveries/evidence/trips?date=2026-12-25&unitId=${unitB}`,
        cookies: supervisorCookies(),
      });
      expect(filteredUnit.statusCode).toBe(200);
      expect((filteredUnit.json() as EvidenceTripListResponse).items.map((item) => item.tripId)).toEqual(
        [tripClosedOpen],
      );

      const filteredStatus = await app.inject({
        method: 'GET',
        url: '/api/v1/deliveries/evidence/trips?date=2026-12-25&status=cerrado',
        cookies: supervisorCookies(),
      });
      expect(filteredStatus.statusCode).toBe(200);
      expect((filteredStatus.json() as EvidenceTripListResponse).items.map((item) => item.tripId)).toEqual(
        expect.arrayContaining([tripClosedOpen, tripClosedVerdictOpen, tripClosedFrozen]),
      );

      const filteredSearch = await app.inject({
        method: 'GET',
        url: '/api/v1/deliveries/evidence/trips?date=2026-12-25&search=ERP-30473',
        cookies: supervisorCookies(),
      });
      expect(filteredSearch.statusCode).toBe(200);
      expect((filteredSearch.json() as EvidenceTripListResponse).items.map((item) => item.tripId)).toEqual(
        [tripClosedOpen],
      );

      const firstPage = await app.inject({
        method: 'GET',
        url: '/api/v1/deliveries/evidence/trips?date=2026-12-25&limit=1',
        cookies: supervisorCookies(),
      });
      const firstBody = firstPage.json() as EvidenceTripListResponse;
      expect(firstBody.items).toHaveLength(1);
      expect(firstBody.nextCursor).toBeTruthy();
      const secondPage = await app.inject({
        method: 'GET',
        url: `/api/v1/deliveries/evidence/trips?date=2026-12-25&limit=1&cursor=${firstBody.nextCursor}`,
        cookies: supervisorCookies(),
      });
      expect(secondPage.statusCode).toBe(200);
      expect((secondPage.json() as EvidenceTripListResponse).items[0]!.tripId).not.toBe(
        firstBody.items[0]!.tripId,
      );

      const invalidDate = await app.inject({
        method: 'GET',
        url: '/api/v1/deliveries/evidence/trips?date=2026-02-31',
        cookies: supervisorCookies(),
      });
      expect(invalidDate.statusCode).toBe(400);

      const detail = await app.inject({
        method: 'GET',
        url: `/api/v1/deliveries/evidence/trips/${tripActive}`,
        cookies: supervisorCookies(),
      });
      expect(detail.statusCode).toBe(200);
      const detailBody = detail.json() as EvidenceTripDetail;
      expect(detailBody.crew.operator.id).toBe(operatorId);
      expect(detailBody.stops).toHaveLength(1);
      const orders = detailBody.stops[0]!.orders;
      const fieldOrder = orders.find((order) => order.orderId === orderField)!;
      expect(fieldOrder.event).toMatchObject({
        id: FIELD_EVENT_ID,
        channel: 'campo',
        evidenceType: 'firma',
        occurredAt: '2026-12-25T17:35:00.000Z',
        deviceOccurredAt: '2026-12-25T17:05:00.000Z',
        clockOffsetMs: 1_800_000,
        receivedAt: '2026-12-25T17:36:00.000Z',
        recipientName: 'Ana Torres',
        recipientRole: 'Encargada de obra',
        missingItemsNote: 'Faltó 1 bulto de cemento',
        operator: { id: operatorId, fullName: 'Luis Ramírez' },
        recordedByUser: null,
        recordedByMobileDevice: { id: deviceActive.id, alias: 'Teléfono Campo 01' },
        evidence: {
          type: 'firma',
          signatureId: FIELD_SIGNATURE_ID,
          capturedAt: '2026-12-25T17:30:00.000Z',
          deviceCapturedAt: '2026-12-25T17:00:00.000Z',
          clockOffsetMs: 1_800_000,
          imageUrl: `/api/v1/deliveries/signatures/${FIELD_SIGNATURE_ID}/image`,
        },
      });
      const counterOrder = orders.find((order) => order.orderId === orderA)!;
      expect(counterOrder.event).toMatchObject({
        id: counterEventOrderA,
        channel: 'mostrador',
        evidenceType: 'foto_documento',
        occurredAt: '2026-12-25T18:06:00.000Z',
        receivedAt: '2026-12-25T18:06:00.000Z',
        deviceOccurredAt: null,
        clockOffsetMs: null,
        recipientName: null,
        recipientRole: null,
        recipientNote: null,
        missingItemsNote: null,
        counterObservation: 'El teléfono se quedó sin batería',
        recordedByUser: {
          id: supervisor.userId,
          username: 'm.lopez',
          fullName: 'María López',
          role: 'supervisor',
        },
        recordedByMobileDevice: null,
        evidence: {
          type: 'foto_documento',
          photoId: photoJpeg.id,
          imageUrl: `/api/v1/deliveries/photos/${photoJpeg.id}/content`,
          mediaType: 'image/jpeg',
          byteSize: JPEG_BYTES.length,
          sha256Hex: sha256HexOf(JPEG_BYTES),
        },
      });
      expect(orders.find((order) => order.orderId === orderNoEvent)?.event).toBeNull();
      expect(orders.find((order) => order.orderId === orderCancelled)?.event).toBeNull();
      expect(orders.find((order) => order.orderId === orderB)?.event?.id).toBe(counterEventOrderB);

      const closedDetail = await app.inject({
        method: 'GET',
        url: `/api/v1/deliveries/evidence/trips/${tripClosedOpen}`,
        cookies: ownerCookies(),
      });
      expect(closedDetail.statusCode).toBe(200);
      const closedDetailBody = closedDetail.json() as EvidenceTripDetail;
      expect(closedDetailBody.crewHistory).toHaveLength(1);
      expect(closedDetailBody.crewHistory[0]).toMatchObject({
        author: { id: supervisor.userId, fullName: 'María López' },
        reason: 'Error de captura en el armado',
        previous: { operatorFullName: 'Luis Ramírez' },
        next: { operatorFullName: 'Carlos Díaz' },
      });
      expect(closedDetailBody.eligibility).toMatchObject({
        canCaptureCounter: true,
        counterBlockReason: null,
        canCorrectCrew: true,
        crewBlockReason: null,
      });
      expect(closedDetailBody.trip.verdict).toBeNull();

      const frozenDetail = await app.inject({
        method: 'GET',
        url: `/api/v1/deliveries/evidence/trips/${tripClosedFrozen}`,
        cookies: supervisorCookies(),
      });
      const frozenBody = frozenDetail.json() as EvidenceTripDetail;
      expect(frozenBody.eligibility).toMatchObject({
        canCaptureCounter: false,
        counterBlockReason: 'veredicto_congelado',
        canCorrectCrew: false,
        crewBlockReason: 'veredicto_congelado',
      });
      expect(frozenBody.trip.verdict?.frozen).toBe(true);
      const assignedDetail = await app.inject({
        method: 'GET',
        url: `/api/v1/deliveries/evidence/trips/${tripAssigned}`,
        cookies: supervisorCookies(),
      });
      expect((assignedDetail.json() as EvidenceTripDetail).eligibility.counterBlockReason).toBe(
        'asignado',
      );
      const cancelledDetail = await app.inject({
        method: 'GET',
        url: `/api/v1/deliveries/evidence/trips/${tripCancelled}`,
        cookies: supervisorCookies(),
      });
      expect((cancelledDetail.json() as EvidenceTripDetail).eligibility.counterBlockReason).toBe(
        'cancelado',
      );

      for (const cookies of [supervisorCookies(), ownerCookies()]) {
        const photo = await app.inject({
          method: 'GET',
          url: `/api/v1/deliveries/photos/${photoJpeg.id}/content`,
          cookies,
        });
        expect(photo.statusCode).toBe(200);
        expect(photo.headers['content-type']).toBe('image/jpeg');
        expect(photo.headers['cache-control']).toBe('private, no-store');
        expect(photo.headers['x-content-type-options']).toBe('nosniff');
        expect(photo.headers['content-disposition']).toBe('inline');
        expect(photo.rawPayload.equals(JPEG_BYTES)).toBe(true);

        const signature = await app.inject({
          method: 'GET',
          url: `/api/v1/deliveries/signatures/${FIELD_SIGNATURE_ID}/image`,
          cookies,
        });
        expect(signature.statusCode).toBe(200);
        expect(signature.headers['content-type']).toContain('image/svg+xml');
        expect(signature.headers['cache-control']).toBe('private, no-store');
        expect(signature.body).toContain('<svg');
      }

      for (const restricted of [vendedor, administrador]) {
        const cookies = { [SESSION_COOKIE_NAME]: restricted.cookie };
        for (const url of [
          '/api/v1/deliveries/evidence/trips?date=2026-12-25',
          `/api/v1/deliveries/evidence/trips/${tripActive}`,
          `/api/v1/deliveries/photos/${photoJpeg.id}/content`,
          `/api/v1/deliveries/signatures/${FIELD_SIGNATURE_ID}/image`,
        ]) {
          const denied = await app.inject({ method: 'GET', url, cookies });
          expect(denied.statusCode).toBe(403);
          expect(denied.json().code).toBe(ERROR_CODES.FORBIDDEN);
        }
      }
      const missingPhoto = await app.inject({
        method: 'GET',
        url: '/api/v1/deliveries/photos/01950000-0000-7000-8000-000000099997/content',
        cookies: supervisorCookies(),
      });
      expect(missingPhoto.statusCode).toBe(404);
      expect(missingPhoto.json().code).toBe(ERROR_CODES.DELIVERY_PHOTO_NOT_FOUND);

      const fuelUnits = await app.inject({
        method: 'GET',
        url: '/api/v1/fuel/units',
        cookies: ownerCookies(),
      });
      expect(fuelUnits.statusCode).toBe(200);
      const unitItems = fuelUnits.json().items as Array<{ id: string; isActive: boolean }>;
      expect(unitItems.find((unit) => unit.id === unitInactive)).toMatchObject({
        isActive: false,
      });
      expect(unitItems.find((unit) => unit.id === unitA)).toMatchObject({ isActive: true });
    });

    it('enforces append-only triggers on events and document photos', async () => {
      const reject = async (sql: string, params: unknown[] = []) => {
        let error: unknown;
        try {
          await pool.query(sql, params);
        } catch (err) {
          error = err;
        }
        expect(error).toBeTruthy();
        return error as { code?: string; message?: string };
      };
      const updateEvent = await reject(
        `UPDATE delivery_events SET counter_observation = 'cambiado' WHERE id = $1`,
        [counterEventOrderA],
      );
      expect(updateEvent.code).toBe('23001');
      const deleteEvent = await reject(`DELETE FROM delivery_events WHERE id = $1`, [
        counterEventOrderA,
      ]);
      expect(deleteEvent.code).toBe('23001');
      const truncateEvents = await reject(`TRUNCATE delivery_events CASCADE`);
      expect(truncateEvents.code).toBe('23001');

      const updatePhoto = await reject(
        `UPDATE delivery_document_photos SET byte_size = byte_size WHERE id = $1`,
        [photoJpeg.id],
      );
      expect(updatePhoto.code).toBe('23001');
      const deletePhoto = await reject(`DELETE FROM delivery_document_photos WHERE id = $1`, [
        photoJpeg.id,
      ]);
      expect(deletePhoto.code).toBe('23001');
      const truncatePhotos = await reject(`TRUNCATE delivery_document_photos CASCADE`);
      expect(truncatePhotos.code).toBe('23001');

      const columns = await pool.query<{ table_name: string; column_name: string }>(
        `SELECT table_name, column_name
           FROM information_schema.columns
          WHERE table_name IN ('delivery_events', 'delivery_document_photos', 'delivery_signatures')
            AND column_name = 'empresa_id'`,
      );
      expect(columns.rows).toEqual([]);
    });

    it('exposes counter events to the optional E08 view/DTO without touching E08 or other epics', async () => {
      const viewRows = await pool.query<{
        delivery_event_id: string;
        order_id: string;
        occurred_at: Date;
        channel: string;
        evidence: string;
        signature_id: string | null;
        photo_id: string | null;
      }>(
        `SELECT delivery_event_id, order_id, occurred_at, channel, evidence,
                signature_id, photo_id
           FROM delivery_event_analysis_v
          WHERE order_id = ANY($1::uuid[])`,
        [[orderA, orderField, orderNoEvent]],
      );
      expect(viewRows.rows).toHaveLength(2);
      const viewA = viewRows.rows.find((row) => row.order_id === orderA)!;
      expect(viewA).toMatchObject({
        delivery_event_id: counterEventOrderA,
        occurred_at: new Date('2026-12-25T18:06:00.000Z'),
        channel: 'mostrador',
        evidence: 'foto_documento',
        signature_id: null,
        photo_id: photoJpeg.id,
      });
      const viewField = viewRows.rows.find((row) => row.order_id === orderField)!;
      expect(viewField).toMatchObject({
        channel: 'campo',
        evidence: 'firma',
        signature_id: FIELD_SIGNATURE_ID,
        photo_id: null,
      });
      expect(viewRows.rows.some((row) => row.order_id === orderNoEvent)).toBe(false);

      const { loadDeliveryEventForAnalysis } = await import(
        '../../src/deliveries/evidence.js'
      );
      const analysisA = await loadDeliveryEventForAnalysis(pool, orderA);
      expect(analysisA).toEqual({
        orderId: orderA,
        eventId: counterEventOrderA,
        occurredAt: '2026-12-25T18:06:00.000Z',
        channel: 'mostrador',
        evidenceType: 'foto_documento',
        evidenceReference: `foto:${photoJpeg.id}`,
        receivedAt: '2026-12-25T18:06:00.000Z',
      });
      expect(toAnalysisDeliveryEvent(analysisA)).toEqual({
        occurredAt: '2026-12-25T18:06:00.000Z',
        channel: 'mostrador',
        evidence: 'foto_documento',
      });
      expect(await loadDeliveryEventForAnalysis(pool, orderNoEvent)).toBeNull();
      expect(toAnalysisDeliveryEvent(null)).toBeNull();

      const telemetry = await pool.query<{ count: string }>(
        `SELECT count(*) AS count FROM telemetry_points`,
      );
      expect(Number(telemetry.rows[0]?.count ?? 0)).toBe(0);
      const alerts = await pool.query<{ count: string }>(
        `SELECT count(*) AS count FROM alerts`,
      );
      expect(Number(alerts.rows[0]?.count ?? 0)).toBe(0);
      const geofenceEvents = await pool.query<{ count: string }>(
        `SELECT count(*) AS count FROM geofence_events`,
      );
      expect(Number(geofenceEvents.rows[0]?.count ?? 0)).toBe(0);
      const fuelLoads = await pool.query<{ count: string }>(
        `SELECT count(*) AS count FROM fuel_loads`,
      );
      expect(Number(fuelLoads.rows[0]?.count ?? 0)).toBe(0);
      const summaries = await pool.query<{ count: string }>(
        `SELECT count(*) AS count FROM analysis_trip_summaries WHERE trip_id = $1`,
        [tripActive],
      );
      expect(Number(summaries.rows[0]?.count ?? 0)).toBe(0);
      const verdicts = await pool.query<{ count: string }>(
        `SELECT count(*) AS count FROM trip_verdicts WHERE trip_id = $1`,
        [tripActive],
      );
      expect(Number(verdicts.rows[0]?.count ?? 0)).toBe(0);
      const tripRow = await pool.query<{
        status: string;
        closed_at: Date | null;
        close_source: string | null;
      }>(`SELECT status, closed_at, close_source FROM trips WHERE id = $1`, [tripActive]);
      expect(tripRow.rows[0]).toMatchObject({
        status: 'en_curso',
        closed_at: null,
        close_source: null,
      });
      const orderRows = await pool.query<{ id: string; status: string }>(
        `SELECT id, status FROM orders WHERE id = ANY($1::uuid[])`,
        [[orderA, orderB, orderC, orderD, orderG]],
      );
      expect(orderRows.rows.find((row) => row.id === orderA)?.status).toBe('asignado');
      expect(orderRows.rows.find((row) => row.id === orderB)?.status).toBe('capturado');
      expect(orderRows.rows.find((row) => row.id === orderC)?.status).toBe('asignado');
      expect(orderRows.rows.find((row) => row.id === orderD)?.status).toBe('asignado');
      expect(orderRows.rows.find((row) => row.id === orderG)?.status).toBe('asignado');
    });
  },
);
