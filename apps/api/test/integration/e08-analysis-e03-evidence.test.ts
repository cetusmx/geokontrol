import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { dayRangeInTimezone, getTodayInTimezone } from '@geokontrol/core';
import {
  TEST_DB_URL,
  addDeliveryStop,
  addStopEntry,
  cookieFor,
  createIntegrationEnvironment,
  createOperator,
  createSessionUser,
  ensureCompanyCenter,
  nextTripNumber,
  type IntegrationEnvironment,
} from '../support/index.js';

const TZ = 'America/Mexico_City';
const CENTER = { lat: 21.1219, lng: -101.6824 };

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration suite — E08 adopción de evidencia de E03 (E08-REQ-26/27)',
  () => {
    let env!: IntegrationEnvironment;
    let pool: Pool;
    let app: FastifyInstance;
    let supervisorId: string;
    let ownerCookie: string;
    let unitId: string;
    let operatorId: string;
    let day: string;
    let dayFrom: Date;

    const at = (hours: number, minutes = 0) =>
      new Date(dayFrom.getTime() + hours * 3_600_000 + minutes * 60_000);

    async function insertTrip(options: {
      status: 'asignado' | 'en_curso' | 'cerrado';
      plannedDepartureAt: Date;
      plannedReturnAt: Date | null;
      startedAt?: Date | null;
      closedAt?: Date | null;
    }): Promise<string> {
      const tripNumber = await nextTripNumber(pool, day);
      const res = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, started_by,
           start_source, closed_at, close_source, created_by
         )
         VALUES ($1::date, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING id`,
        [
          day,
          tripNumber,
          unitId,
          operatorId,
          options.status,
          options.plannedDepartureAt,
          options.plannedReturnAt,
          options.startedAt ?? null,
          options.startedAt ? supervisorId : null,
          options.startedAt ? 'manual' : null,
          options.closedAt ?? null,
          options.closedAt ? 'automatico' : null,
          supervisorId,
        ],
      );
      const tripId = res.rows[0]!.id;
      await pool.query(
        `INSERT INTO trip_planned_routes (
           trip_id, version, is_current, order_mode, osrm_service, geometry, legs,
           total_duration_seconds, total_distance_meters, service_seconds, computed_at
         )
         VALUES ($1, 1, true, 'propuesto', 'trip', $2::jsonb, '[]'::jsonb, 32400, 50000, 0, $3)`,
        [
          tripId,
          JSON.stringify([
            { lat: CENTER.lat, lng: CENTER.lng },
            { lat: CENTER.lat, lng: CENTER.lng + 0.05 },
          ]),
          at(7),
        ],
      );
      return tripId;
    }

    async function insertVerdict(
      tripId: string,
      options: { frozenAt?: Date | null } = {},
    ): Promise<void> {
      await pool.query(
        `INSERT INTO trip_verdicts (
           trip_id, verdict, coverage_ratio, threshold, rule_version, evidence,
           evaluated_at, frozen_at, excluded_by, exclusion_reason
         )
         VALUES ($1, 'completo', 1, 0.8, 1, '{}'::jsonb, $2, $3, NULL, NULL)`,
        [tripId, at(18), options.frozenAt ?? null],
      );
    }

    async function seedClosedTrip(options: {
      frozenAt?: Date | null;
    } = {}): Promise<{ tripId: string; stopId: string; orderId: string }> {
      const tripId = await insertTrip({
        status: 'en_curso',
        plannedDepartureAt: at(8),
        plannedReturnAt: at(17),
        startedAt: at(8, 5),
      });
      const stop = await addDeliveryStop(
        pool,
        tripId,
        1,
        { withOrder: true, etaAt: at(9) },
        { userId: supervisorId, center: CENTER },
      );
      await addStopEntry(pool, unitId, tripId, stop.stopId, at(9, 14));
      await pool.query(
        `UPDATE trips
            SET status = 'cerrado',
                closed_at = $2,
                close_source = 'automatico'
          WHERE id = $1`,
        [tripId, at(17, 5)],
      );
      await insertVerdict(tripId, { frozenAt: options.frozenAt });
      return { tripId, stopId: stop.stopId, orderId: stop.orderId! };
    }

    async function insertDeviceForTrip(tripId: string, alias: string): Promise<string> {
      const res = await pool.query<{ id: string }>(
        `INSERT INTO mobile_devices (alias, status, published_trip_id, created_by)
         VALUES ($1, 'vinculado', $2, $3)
         RETURNING id`,
        [alias, tripId, supervisorId],
      );
      return res.rows[0]!.id;
    }

    async function insertFieldEvent(input: {
      eventId: string;
      signatureId: string;
      deviceId: string;
      tripId: string;
      stopId: string;
      orderId: string;
      deviceOccurredAt: Date;
      occurredAt: Date;
      receivedAt: Date;
    }): Promise<void> {
      const offsetMs = input.occurredAt.getTime() - input.deviceOccurredAt.getTime();
      const signatureDigest = crypto
        .createHash('sha256')
        .update(`e08-field-signature:${input.signatureId}`)
        .digest();
      await pool.query(
        `INSERT INTO delivery_signatures (
           id, mobile_device_id, view_box_width, view_box_height, strokes,
           stroke_count, point_count, sha256, byte_size, received_at,
           device_captured_at, clock_offset_ms, captured_at
         ) VALUES (
           $1, $2, 1000, 400, $3::jsonb, 1, 2, $4, 16, $5, $6, $7, $8
         )`,
        [
          input.signatureId,
          input.deviceId,
          JSON.stringify([[[10, 20], [30, 40]]]),
          signatureDigest,
          input.receivedAt,
          input.deviceOccurredAt,
          offsetMs,
          input.occurredAt,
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
           $5, $6, $7, $8,
           'Ana Torres', NULL, NULL, NULL,
           NULL, $9, NULL, $10, NULL
         )`,
        [
          input.eventId,
          input.orderId,
          input.tripId,
          input.stopId,
          input.occurredAt,
          input.deviceOccurredAt,
          offsetMs,
          input.receivedAt,
          input.signatureId,
          input.deviceId,
        ],
      );
    }

    async function getDetail(tripId: string) {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips/${tripId}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(res.statusCode).toBe(200);
      return res.json();
    }

    beforeAll(async () => {
      env = await createIntegrationEnvironment();
      pool = env.pool;
      app = env.app;
      await ensureCompanyCenter(pool, CENTER, { overwrite: true });

      const supervisor = await createSessionUser(pool, {
        username: 'e08.ev.supervisor',
        fullName: 'Supervisora Evidencia E08',
        role: 'supervisor',
        password: 'EvidenciaSupervisor123!',
      });
      supervisorId = supervisor.userId;
      ownerCookie = (
        await createSessionUser(pool, {
          username: 'e08.ev.dueno',
          fullName: 'Dueño Evidencia E08',
          role: 'dueno',
          password: 'EvidenciaSupervisor123!',
        })
      ).cookie;

      const unit = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate) VALUES ('E08-EV', 'E08-EV-PL') RETURNING id`,
      );
      unitId = unit.rows[0]!.id;
      operatorId = await createOperator(pool, 'Operador Evidencia E08');
      day = getTodayInTimezone(TZ);
      dayFrom = new Date(dayRangeInTimezone(TZ, day).from);
    }, 120_000);

    afterAll(async () => {
      await env?.close();
    }, 30_000);

    it('muestra campo, mostrador y ausencia sin marca de incompletitud y respeta el congelamiento', async () => {
      const fieldTrip = await seedClosedTrip();
      const counterTrip = await seedClosedTrip();
      const absenceTrip = await seedClosedTrip();
      const frozenTrip = await seedClosedTrip({ frozenAt: at(18) });

      const fieldDeviceId = await insertDeviceForTrip(fieldTrip.tripId, 'Teléfono E08 campo');
      const signatureId = '01960000-0000-7000-8000-000000090001';
      const fieldEventId = '01960000-0000-7000-8000-000000090002';
      const fieldDeviceOccurredAt = at(9, 30);
      const fieldOccurredAt = at(10);
      await insertFieldEvent({
        eventId: fieldEventId,
        signatureId,
        deviceId: fieldDeviceId,
        tripId: fieldTrip.tripId,
        stopId: fieldTrip.stopId,
        orderId: fieldTrip.orderId,
        deviceOccurredAt: fieldDeviceOccurredAt,
        occurredAt: fieldOccurredAt,
        receivedAt: at(10, 5),
      });

      const photoId = '01960000-0000-7000-8000-000000090003';
      const counterEventId = '01960000-0000-7000-8000-000000090004';
      const photoContent = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
      const photoDigest = crypto.createHash('sha256').update(photoContent).digest();
      await pool.query(
        `INSERT INTO delivery_document_photos (
           id, media_type, byte_size, sha256, content, uploaded_by, uploaded_at
         ) VALUES ($1, 'image/jpeg', $2, $3, $4, $5, $6)`,
        [photoId, photoContent.length, photoDigest, photoContent, supervisorId, at(11)],
      );
      const counterOccurredAt = at(12);
      await pool.query(
        `INSERT INTO delivery_events (
           id, order_id, trip_id, trip_stop_id, channel, evidence_type,
           occurred_at, device_occurred_at, clock_offset_ms, received_at,
           recipient_name, recipient_role, recipient_note, missing_items_note,
           counter_observation, signature_id, photo_id, mobile_device_id, recorded_by_user_id
         ) VALUES (
           $1, $2, $3, $4, 'mostrador', 'foto_documento',
           $5, NULL, NULL, $5,
           NULL, NULL, NULL, NULL,
           'Documento firmado', NULL, $6, NULL, $7
         )`,
        [
          counterEventId,
          counterTrip.orderId,
          counterTrip.tripId,
          counterTrip.stopId,
          counterOccurredAt,
          photoId,
          supervisorId,
        ],
      );

      const reconcile = await app.inject({
        method: 'POST',
        url: '/api/v1/internal/analysis/reconcile',
        headers: { 'x-internal-token': 'itest-internal-token' },
        payload: {
          tripIds: [
            fieldTrip.tripId,
            counterTrip.tripId,
            absenceTrip.tripId,
            frozenTrip.tripId,
          ],
        },
      });
      expect(reconcile.statusCode).toBe(200);
      expect(reconcile.json()).toMatchObject({ processed: 4, failed: 0 });

      const fieldDetail = await getDetail(fieldTrip.tripId);
      const fieldStop = fieldDetail.summary.stops[0];
      expect(fieldDetail.summaryStatus).toBe('listo');
      expect(fieldStop).toMatchObject({
        complete: true,
        comparable: true,
        reasons: [],
        arrivedAt: at(9, 14).toISOString(),
        arrivalDiffMinutes: 14,
      });
      expect(fieldStop.orders).toHaveLength(1);
      expect(fieldStop.orders[0]).toMatchObject({
        orderId: fieldTrip.orderId,
        deliveryEvent: {
          occurredAt: fieldOccurredAt.toISOString(),
          channel: 'campo',
          evidence: 'firma',
        },
        evidenceReference: `firma:${signatureId}`,
      });
      expect(Object.keys(fieldStop.orders[0].deliveryEvent).sort()).toEqual([
        'channel',
        'evidence',
        'occurredAt',
      ]);

      const counterDetail = await getDetail(counterTrip.tripId);
      const counterStop = counterDetail.summary.stops[0];
      expect(counterStop).toMatchObject({
        complete: true,
        comparable: true,
        reasons: [],
        arrivedAt: at(9, 14).toISOString(),
        arrivalDiffMinutes: 14,
      });
      expect(counterStop.orders[0]).toMatchObject({
        orderId: counterTrip.orderId,
        deliveryEvent: {
          occurredAt: counterOccurredAt.toISOString(),
          channel: 'mostrador',
          evidence: 'foto_documento',
        },
        evidenceReference: `foto:${photoId}`,
      });

      const absenceDetail = await getDetail(absenceTrip.tripId);
      const absenceStop = absenceDetail.summary.stops[0];
      expect(absenceStop).toMatchObject({
        complete: true,
        comparable: true,
        reasons: [],
        arrivedAt: at(9, 14).toISOString(),
        arrivalDiffMinutes: 14,
      });
      expect(absenceStop.orders[0]).toMatchObject({
        orderId: absenceTrip.orderId,
        deliveryEvent: null,
        evidenceReference: null,
      });
      const stopShape = (stop: typeof fieldStop) => ({
        complete: stop.complete,
        comparable: stop.comparable,
        reasons: stop.reasons,
        etaAt: stop.etaAt,
        arrivedAt: stop.arrivedAt,
        arrivalDiffSeconds: stop.arrivalDiffSeconds,
        arrivalDiffMinutes: stop.arrivalDiffMinutes,
      });
      expect(stopShape(fieldStop)).toEqual(stopShape(absenceStop));
      expect(stopShape(counterStop)).toEqual(stopShape(absenceStop));

      const frozenBefore = await pool.query<{ content: Record<string, unknown> }>(
        `SELECT content FROM analysis_trip_summaries WHERE trip_id = $1`,
        [frozenTrip.tripId],
      );
      const legacyFrozenContent = JSON.parse(
        JSON.stringify(frozenBefore.rows[0]!.content),
      ) as { stops: Array<{ orders: Array<Record<string, unknown>> }> };
      delete legacyFrozenContent.stops[0]!.orders[0]!.evidenceReference;
      await pool.query(
        `UPDATE analysis_trip_summaries SET content = $2::jsonb WHERE trip_id = $1`,
        [frozenTrip.tripId, JSON.stringify(legacyFrozenContent)],
      );
      const frozenLegacyBefore = await pool.query<{ content: Record<string, unknown> }>(
        `SELECT content FROM analysis_trip_summaries WHERE trip_id = $1`,
        [frozenTrip.tripId],
      );
      expect(frozenLegacyBefore.rows[0]?.content).toEqual(legacyFrozenContent);
      const frozenInitial = await getDetail(frozenTrip.tripId);
      expect(frozenInitial.summary.stops[0].orders[0]).toMatchObject({
        deliveryEvent: null,
        evidenceReference: null,
      });

      const frozenDeviceId = await insertDeviceForTrip(
        frozenTrip.tripId,
        'Teléfono E08 congelado',
      );
      const frozenSignatureId = '01960000-0000-7000-8000-000000090005';
      await insertFieldEvent({
        eventId: '01960000-0000-7000-8000-000000090006',
        signatureId: frozenSignatureId,
        deviceId: frozenDeviceId,
        tripId: frozenTrip.tripId,
        stopId: frozenTrip.stopId,
        orderId: frozenTrip.orderId,
        deviceOccurredAt: at(9, 30),
        occurredAt: at(10),
        receivedAt: at(10, 5),
      });
      await pool.query(
        `UPDATE analysis_trip_summaries
            SET status = 'pendiente',
                next_attempt_at = now()
          WHERE trip_id = $1`,
        [frozenTrip.tripId],
      );
      const frozenRebuild = await app.inject({
        method: 'POST',
        url: '/api/v1/internal/analysis/reconcile',
        headers: { 'x-internal-token': 'itest-internal-token' },
        payload: { tripIds: [frozenTrip.tripId] },
      });
      expect(frozenRebuild.statusCode).toBe(200);
      expect(frozenRebuild.json()).toMatchObject({ processed: 1, failed: 0 });

      const frozenAfter = await pool.query<{ content: Record<string, unknown> }>(
        `SELECT content FROM analysis_trip_summaries WHERE trip_id = $1`,
        [frozenTrip.tripId],
      );
      expect(frozenAfter.rows[0]?.content).toEqual(legacyFrozenContent);
      const frozenDetail = await getDetail(frozenTrip.tripId);
      expect(frozenDetail.summaryStatus).toBe('listo');
      expect(frozenDetail.summary.stops[0].orders[0]).toMatchObject({
        deliveryEvent: null,
        evidenceReference: null,
      });

      const absenceStored = await pool.query<{ content: Record<string, unknown> }>(
        `SELECT content FROM analysis_trip_summaries WHERE trip_id = $1`,
        [absenceTrip.tripId],
      );
      const legacyContent = JSON.parse(
        JSON.stringify(absenceStored.rows[0]!.content),
      ) as { stops: Array<{ orders: Array<Record<string, unknown>> }> };
      delete legacyContent.stops[0]!.orders[0]!.evidenceReference;
      await pool.query(
        `UPDATE analysis_trip_summaries SET content = $2::jsonb WHERE trip_id = $1`,
        [absenceTrip.tripId, JSON.stringify(legacyContent)],
      );
      const legacyDetail = await getDetail(absenceTrip.tripId);
      expect(legacyDetail.summaryStatus).toBe('listo');
      expect(legacyDetail.summary.stops[0].orders[0]).toMatchObject({
        deliveryEvent: null,
        evidenceReference: null,
      });
    });
  },
);
