import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  ensureTelemetryPartitions,
  normalizeAndStore,
  withTransactionOnClient,
  type TelemetryEvent,
} from '@geokontrol/telemetry';
import { runPendingCloseCheck } from '../../../worker/src/daily.js';
import {
  TEST_DB_URL,
  addCorralonExit,
  addStop,
  createIntegrationEnvironment,
  createOperator,
  createTrip,
  createUnitWithDevice,
  createUser,
  ensureCorralon,
  insertPoint,
  tripRow,
  verdictOf,
  type IntegrationEnvironment,
} from '../support/index.js';

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration & concurrency suite - E05 evidencia de corralón desde punto atrasado',
  () => {
    const TZ = 'America/Mexico_City';
    const HOUR = 60 * 60_000;
    const CENTER = { lat: 21.1219, lng: -101.6824 };
    const OUTSIDE = { lat: CENTER.lat + 0.02, lng: CENTER.lng };

    let env!: IntegrationEnvironment;
    let pool: Pool;
    let app!: FastifyInstance;
    let corralonId: string;
    let operatorId: string;
    let userId: string;

    beforeAll(async () => {
      env = await createIntegrationEnvironment();
      pool = env.pool;
      app = env.app;
      corralonId = await ensureCorralon(pool, {
        lat: CENTER.lat,
        lng: CENTER.lng,
        radiusM: 200,
      });
      operatorId = await createOperator(pool, 'Operador evidencia atrasada');
      userId = await createUser(pool, {
        username: 'evidencia.atrasada',
        fullName: 'Evidencia Atrasada',
        role: 'supervisor',
        password: 'Evidencia123!',
      });
      const client = await pool.connect();
      try {
        await ensureTelemetryPartitions(client, {
          now: new Date(Date.now() - 4 * HOUR),
          ahead: 2,
        });
      } finally {
        client.release();
      }
    }, 120_000);

    afterAll(async () => {
      await env?.close();
    }, 30_000);

    function localizerEvent(
      imei: string,
      at: Date,
      point: { lat: number; lng: number } = CENTER,
    ): TelemetryEvent {
      return {
        source: 'localizador',
        identity: imei,
        imei,
        originTime: at,
        lat: point.lat,
        lng: point.lng,
        speedKmh: 20,
        headingDeg: 90,
        ignition: true,
        valid: true,
        accuracyM: null,
      };
    }

    function phoneEvent(unitId: string, at: Date): TelemetryEvent {
      return {
        source: 'telefono',
        identity: 'telefono-evidencia',
        imei: null,
        unitId,
        originTime: at,
        lat: CENTER.lat,
        lng: CENTER.lng,
        speedKmh: 10,
        headingDeg: 90,
        ignition: null,
        valid: true,
        accuracyM: 10,
      };
    }

    async function store(event: TelemetryEvent) {
      const client = await pool.connect();
      try {
        return await withTransactionOnClient(client, (tx) =>
          normalizeAndStore(tx, event, { appTimezone: TZ }),
        );
      } finally {
        client.release();
      }
    }

    async function corralonEntries(unitId: string) {
      const res = await pool.query<{
        origin_time: Date;
        point_id: string;
        trip_id: string | null;
        geofence_key: string;
      }>(
        `SELECT origin_time, point_id, trip_id, geofence_key
           FROM geofence_events
          WHERE unit_id = $1
            AND geofence_kind = 'corralon'
            AND event = 'entrada'
          ORDER BY origin_time ASC`,
        [unitId],
      );
      return res.rows;
    }

    it('writes one entrada with the completing point for a late batch and is idempotent (REQ-01)', async () => {
      const { unitId, imei } = await createUnitWithDevice(pool, { code: 'EVC-01' });
      const now = Date.now();
      const liveAt = new Date(now - 10 * 60_000);
      const firstAt = new Date(now - 120 * 60_000);
      const secondAt = new Date(firstAt.getTime() + 6 * 60_000);

      await store(localizerEvent(imei, liveAt, OUTSIDE));
      const first = await store(localizerEvent(imei, firstAt));
      const second = await store(localizerEvent(imei, secondAt));

      expect(first.outcome).toBe('accepted');
      expect(second.outcome).toBe('accepted');
      const entries = await corralonEntries(unitId);
      expect(entries).toHaveLength(1);
      expect(new Date(entries[0]!.origin_time).toISOString()).toBe(secondAt.toISOString());
      expect(entries[0]!.point_id).toBe(second.pointId);
      expect(entries[0]!.geofence_key).toBe(`corralon:${corralonId}`);

      const duplicatedFirst = await store(localizerEvent(imei, firstAt));
      const duplicatedSecond = await store(localizerEvent(imei, secondAt));
      expect(duplicatedFirst.outcome).toBe('duplicated');
      expect(duplicatedSecond.outcome).toBe('duplicated');
      expect(await corralonEntries(unitId)).toHaveLength(1);

      // Un punto atrasado que llega después y desplaza el punto que completa
      // no agrega otra entrada a la misma estancia.
      const between = await store(
        localizerEvent(imei, new Date(firstAt.getTime() + 5 * 60_000)),
      );
      expect(between.outcome).toBe('accepted');
      const afterShift = await corralonEntries(unitId);
      expect(afterShift).toHaveLength(1);
      expect(new Date(afterShift[0]!.origin_time).toISOString()).toBe(secondAt.toISOString());
    });

    it('does not write entrada for an isolated late point without dwell (REQ-01)', async () => {
      const { unitId, imei } = await createUnitWithDevice(pool, { code: 'EVC-02' });
      const now = Date.now();
      const liveAt = new Date(now - 10 * 60_000);
      const isolatedAt = new Date(now - 90 * 60_000);

      await store(localizerEvent(imei, liveAt, OUTSIDE));
      const isolated = await store(localizerEvent(imei, isolatedAt));

      expect(isolated.outcome).toBe('accepted');
      expect(await corralonEntries(unitId)).toHaveLength(0);
    });

    it('keeps live position, seq, state, next stop and alerts intact for the late batch (REQ-02)', async () => {
      const { unitId, imei } = await createUnitWithDevice(pool, { code: 'EVC-03' });
      const now = Date.now();
      const liveAt = new Date(now - 10 * 60_000);
      const firstAt = new Date(now - 120 * 60_000);
      const secondAt = new Date(firstAt.getTime() + 6 * 60_000);
      const startedAt = new Date(now - 4 * HOUR);

      await store(localizerEvent(imei, liveAt, OUTSIDE));
      const tripId = await createTrip(pool, {
        unitId,
        operatorId,
        authorId: userId,
        status: 'en_curso',
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(now - HOUR),
        startedAt,
        routeCenter: CENTER,
      });
      const stopId = await addStop(
        pool,
        tripId,
        1,
        CENTER.lat + 0.01,
        CENTER.lng,
        new Date(startedAt.getTime() + HOUR),
      );
      await pool.query(
        `INSERT INTO trip_live (trip_id, next_stop_id, seq) VALUES ($1, $2, $3)`,
        [tripId, stopId, 99],
      );

      const liveBefore = await pool.query(
        `SELECT unit_id, lat::text, lng::text, origin_time, source, point_id, seq
           FROM unit_live_position
          WHERE unit_id = $1`,
        [unitId],
      );
      const seqBefore = await pool.query(`SELECT last_seq FROM telemetry_stream_seq WHERE id = 1`);
      const stateBefore = await pool.query(
        `SELECT unit_id, geofence_key, inside, since, evidence_count, last_point_id
           FROM unit_geofence_state
          WHERE unit_id = $1
          ORDER BY geofence_key`,
        [unitId],
      );
      const tripLiveBefore = await pool.query(
        `SELECT next_stop_id, seq FROM trip_live WHERE trip_id = $1`,
        [tripId],
      );
      const alertsBefore = await pool.query(
        `SELECT count(*)::int AS total FROM alerts WHERE unit_id = $1`,
        [unitId],
      );

      await store(localizerEvent(imei, firstAt));
      await store(localizerEvent(imei, secondAt));

      expect(await corralonEntries(unitId)).toHaveLength(1);
      expect(
        (
          await pool.query(
            `SELECT unit_id, lat::text, lng::text, origin_time, source, point_id, seq
               FROM unit_live_position
              WHERE unit_id = $1`,
            [unitId],
          )
        ).rows,
      ).toEqual(liveBefore.rows);
      expect(
        (await pool.query(`SELECT last_seq FROM telemetry_stream_seq WHERE id = 1`)).rows,
      ).toEqual(seqBefore.rows);
      expect(
        (
          await pool.query(
            `SELECT unit_id, geofence_key, inside, since, evidence_count, last_point_id
               FROM unit_geofence_state
              WHERE unit_id = $1
              ORDER BY geofence_key`,
            [unitId],
          )
        ).rows,
      ).toEqual(stateBefore.rows);
      expect(
        (
          await pool.query(`SELECT next_stop_id, seq FROM trip_live WHERE trip_id = $1`, [
            tripId,
          ])
        ).rows,
      ).toEqual(tripLiveBefore.rows);
      expect(
        (await pool.query(`SELECT count(*)::int AS total FROM alerts WHERE unit_id = $1`, [unitId]))
          .rows,
      ).toEqual(alertsBefore.rows);
    });

    it('does not derive permanence from a phone point covered by a localizer (REQ-03)', async () => {
      const { unitId } = await createUnitWithDevice(pool, { code: 'EVC-04' });
      const phoneAt = new Date(Date.now() - 30 * 60_000);
      await insertPoint(
        pool,
        {
          unitId,
          at: new Date(phoneAt.getTime() - 10_000),
          source: 'localizador',
          lat: CENTER.lat,
          lng: CENTER.lng,
        },
        { center: CENTER },
      );

      const outcome = await store(phoneEvent(unitId, phoneAt));

      expect(outcome.outcome).toBe('accepted');
      expect(await corralonEntries(unitId)).toHaveLength(0);
    });

    it('closes an en_curso trip from the late entrada via runPendingCloseCheck (REQ-04)', async () => {
      const { unitId, imei } = await createUnitWithDevice(pool, { code: 'EVC-05' });
      const now = Date.now();
      const liveAt = new Date(now - 10 * 60_000);
      const startedAt = new Date(now - 4 * HOUR);
      const plannedReturnAt = new Date(now - HOUR);
      const exitAt = new Date(startedAt.getTime() + 60_000);
      const firstAt = new Date(now - (HOUR + 21 * 60_000));
      const secondAt = new Date(now - (HOUR + 15 * 60_000));

      await store(localizerEvent(imei, liveAt, OUTSIDE));
      const tripId = await createTrip(pool, {
        unitId,
        operatorId,
        authorId: userId,
        status: 'en_curso',
        plannedDepartureAt: startedAt,
        plannedReturnAt,
        startedAt,
        routeCenter: CENTER,
      });
      await addCorralonExit(pool, corralonId, unitId, tripId, exitAt);

      await store(localizerEvent(imei, firstAt));
      const second = await store(localizerEvent(imei, secondAt));

      const entries = await corralonEntries(unitId);
      expect(entries).toHaveLength(1);
      expect(entries[0]!.trip_id).toBe(tripId);
      expect(new Date(entries[0]!.origin_time).toISOString()).toBe(secondAt.toISOString());
      expect(entries[0]!.point_id).toBe(second.pointId);
      expect((await tripRow(pool, tripId)).status).toBe('en_curso');

      const logs: Array<Record<string, unknown>> = [];
      const result = await runPendingCloseCheck({
        pool,
        log: (event) => logs.push(event),
      });

      expect(result.failed).toBe(0);
      expect(logs).toContainEqual({
        event: 'telemetry_pending_close_closed',
        tripId,
        unitId,
        closedAt: secondAt.toISOString(),
        exitId: expect.any(String),
        exitOriginTime: exitAt.toISOString(),
      });
      const closed = await tripRow(pool, tripId);
      expect(closed).toMatchObject({
        status: 'cerrado',
        close_source: 'automatico',
        closed_by: null,
      });
      expect(closed.closed_at!.toISOString()).toBe(secondAt.toISOString());
      expect(await verdictOf(pool, tripId)).not.toBeNull();
    });
  },
);
