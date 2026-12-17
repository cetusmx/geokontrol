import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  FUEL_RECONCILE_SERVER_LOCK_KEY,
  formatFuelDecimalCents,
  parseFuelDecimalCents,
  type FuelLoadDetail,
  type FuelSegmentDetail,
  type FuelSegmentSummary,
  type ReconcileFuelResponse,
} from '@geokontrol/core';
import { enqueueFuelRecalcForPoint, l100kmToKmPerL } from '@geokontrol/fuel';
import { haversineMeters, ensureTelemetryPartitions } from '@geokontrol/telemetry';
import { buildApp } from '../../src/app.js';
import { reconcileFuel } from '../../src/fuel/reconciliation.js';
import { createFuelBudget } from '../../src/fuel/reconciliation-budget.js';
import { writeSegmentReconciliation } from '../../src/fuel/reconciliation-write.js';
import { runFuelReconcileCheck } from '../../../worker/src/daily.js';
import { runSweepOnce } from '../../../worker/src/sweep.js';
import {
  TEST_DB_URL,
  cookieFor,
  createIntegrationEnvironment,
  createSessionUser,
  insertPoint,
  type IntegrationEnvironment,
} from '../support/index.js';

const INTERNAL_TOKEN = 'itest-internal-token';

function osrmOk(distanceMeters: number): Promise<Response> {
  return Promise.resolve(
    new Response(
      JSON.stringify({
        code: 'Ok',
        routes: [{ duration: 1200, distance: distanceMeters }],
        waypoints: [{ distance: 5 }, { distance: 6 }],
      }),
      { status: 200 },
    ),
  );
}

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration suite — E04-S3 huecos, reconciliación y congelamiento',
  () => {
    let env!: IntegrationEnvironment;
    let pool: Pool;
    let app: FastifyInstance;

    let supervisorId: string;
    let supervisorCookie: ReturnType<typeof cookieFor>;
    let operatorId: string;
    let tripCounter = 0;

    beforeAll(async () => {
      env = await createIntegrationEnvironment();
      pool = env.pool;
      app = env.app;

      const client = await pool.connect();
      try {
        await ensureTelemetryPartitions(client, { now: new Date(), ahead: 3 });
      } finally {
        client.release();
      }

      const supervisor = await createSessionUser(pool, {
        username: 's.reconcilia',
        fullName: 'Supervisora Reconciliación',
        role: 'supervisor',
        password: 'ReconciliaPass123!',
      });
      supervisorId = supervisor.userId;
      supervisorCookie = cookieFor(supervisor.cookie);

      operatorId = (
        await pool.query<{ id: string }>(
          `INSERT INTO operators (full_name, created_by, updated_by)
           VALUES ('Operador Reconciliación', $1, $1) RETURNING id`,
          [supervisorId],
        )
      ).rows[0]!.id;
    }, 120_000);

    beforeEach(() => {
      env.osrmMockHandler = () => osrmOk(1000);
    });

    afterAll(async () => {
      await pool
        ?.query(`UPDATE company_settings SET verdict_reconciliation_hours = 72 WHERE id = 1`)
        .catch(() => undefined);
      await env?.close();
    }, 30_000);

    async function makeUnit(code: string, reference: string | null = null): Promise<string> {
      const unitId = (
        await pool.query<{ id: string }>(
          `INSERT INTO units (code, plate, created_by, updated_by)
           VALUES ($1, $2, $3, $3) RETURNING id`,
          [code, `${code}-PL`, supervisorId],
        )
      ).rows[0]!.id;
      if (reference !== null) {
        await pool.query(
          `UPDATE units
              SET fuel_reference_l100km = $2,
                  fuel_reference_updated_by = $3,
                  fuel_reference_updated_at = now()
            WHERE id = $1`,
          [unitId, reference, supervisorId],
        );
      }
      return unitId;
    }

    async function createLoad(payload: Record<string, unknown>) {
      return app.inject({
        method: 'POST',
        url: '/api/v1/fuel/loads',
        cookies: supervisorCookie,
        payload,
      });
    }

    async function insertTrip(input: {
      unitId: string;
      startedAt: Date;
      closedAt: Date | null;
      status?: 'cerrado' | 'en_curso' | 'asignado' | 'cancelado';
    }): Promise<string> {
      tripCounter += 1;
      const status = input.status ?? 'cerrado';
      return (
        await pool.query<{ id: string }>(
          `INSERT INTO trips (
             operational_date, trip_number, unit_id, operator_id, status,
             planned_departure_at, planned_return_at, started_at, closed_at,
             created_by, updated_by
           )
           VALUES ('2026-12-20', $1, $2, $3, $4, $5, $6, $5, $6, $7, $7)
           RETURNING id`,
          [
            tripCounter,
            input.unitId,
            operatorId,
            status,
            input.startedAt,
            input.closedAt,
            supervisorId,
          ],
        )
      ).rows[0]!.id;
    }

    async function insertVerdict(
      tripId: string,
      verdict: 'completo' | 'incompleto' | 'excluido',
      options: { frozenAt?: Date; exclusionReason?: string } = {},
    ): Promise<void> {
      await pool.query(
        `INSERT INTO trip_verdicts (
           trip_id, verdict, coverage_ratio, threshold, rule_version, evidence,
           evaluated_at, frozen_at, excluded_by, exclusion_reason
         )
         VALUES ($1, $2, 1.0000, 0.8000, 1, '{}'::jsonb, $3, $4, NULL, $5)`,
        [
          tripId,
          verdict,
          new Date(),
          verdict === 'excluido' ? (options.frozenAt ?? new Date()) : (options.frozenAt ?? null),
          verdict === 'excluido' ? (options.exclusionReason ?? 'cancelado') : null,
        ],
      );
    }

    async function addPoint(
      unitId: string,
      at: Date,
      lat: number,
      lng = -101.62,
    ): Promise<string> {
      return insertPoint(pool, { unitId, at, lat, lng });
    }

    function at(baseMs: number, minutes: number): Date {
      return new Date(baseMs + minutes * 60_000);
    }

    function futureBase(offsetHours = 0): number {
      return Date.now() + (24 + offsetHours) * 3_600_000;
    }

    function cents(value: string): bigint {
      const parsed = parseFuelDecimalCents(value);
      if (parsed === null) throw new Error(`decimal inválido: ${value}`);
      return parsed;
    }

    async function getSegmentDetail(segmentId: string): Promise<FuelSegmentDetail> {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/segments/${segmentId}`,
        cookies: supervisorCookie,
      });
      expect(res.statusCode, res.body).toBe(200);
      return res.json() as FuelSegmentDetail;
    }

    async function getSegmentSummary(segmentId: string): Promise<FuelSegmentSummary> {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/segments/${segmentId}`,
        cookies: supervisorCookie,
      });
      expect(res.statusCode, res.body).toBe(200);
      return (res.json() as FuelSegmentDetail).segment;
    }

    async function reconcile(body: Record<string, unknown> = {}) {
      return app.inject({
        method: 'POST',
        url: '/api/v1/internal/fuel/reconcile',
        headers: { 'x-internal-token': INTERNAL_TOKEN },
        payload: body,
      });
    }

    async function insertPastLoadsAndSegment(input: {
      unitId: string;
      openedAt: Date;
      closedAt: Date;
      liters?: string;
      costMxn?: string;
    }): Promise<string> {
      const opened = (
        await pool.query<{ id: string }>(
          `INSERT INTO fuel_loads (
             unit_id, occurred_at, captured_at, captured_by, liters, cost_mxn, is_full, version
           )
           VALUES ($1, $2, $2, $3, 20.00, 500.00, true, 1) RETURNING id`,
          [input.unitId, input.openedAt, supervisorId],
        )
      ).rows[0]!.id;
      const closed = (
        await pool.query<{ id: string }>(
          `INSERT INTO fuel_loads (
             unit_id, occurred_at, captured_at, captured_by, liters, cost_mxn, is_full, version
           )
           VALUES ($1, $2, $2, $3, $4, $5, true, 1) RETURNING id`,
          [input.unitId, input.closedAt, supervisorId, input.liters ?? '20.00', input.costMxn ?? '500.00'],
        )
      ).rows[0]!.id;
      return (
        await pool.query<{ id: string }>(
          `INSERT INTO fuel_segments (
             unit_id, opened_by_load_id, closed_by_load_id, opened_at, closed_at,
             status, liters, cost_mxn
           )
           VALUES ($1, $2, $3, $4, $5, 'cerrado', $6, $7)
           RETURNING id`,
          [
            input.unitId,
            opened,
            closed,
            input.openedAt,
            input.closedAt,
            input.liters ?? '20.00',
            input.costMxn ?? '500.00',
          ],
        )
      ).rows[0]!.id;
    }

    async function insertOpenSegment(unitId: string, openedAt: Date): Promise<string> {
      const opened = (
        await pool.query<{ id: string }>(
          `INSERT INTO fuel_loads (
             unit_id, occurred_at, captured_at, captured_by, liters, cost_mxn, is_full, version
           )
           VALUES ($1, $2, $2, $3, 20.00, 500.00, true, 1) RETURNING id`,
          [unitId, openedAt, supervisorId],
        )
      ).rows[0]!.id;
      return (
        await pool.query<{ id: string }>(
          `INSERT INTO fuel_segments (
             unit_id, opened_by_load_id, opened_at, status, liters, cost_mxn
           )
           VALUES ($1, $2, $3, 'abierto', 0.00, 0.00)
           RETURNING id`,
          [unitId, opened, openedAt],
        )
      ).rows[0]!.id;
    }

    async function insertSegmentPiece(segmentId: string, tripId: string): Promise<void> {
      await pool.query(
        `INSERT INTO fuel_segment_trips (
           segment_id, trip_id, portion, distance_observed_m, distance_estimated_m,
           distance_m, share_ratio, liters_attributed, cost_mxn_attributed
         ) VALUES ($1, $2, 'completa', 0, 0, 0, 0, 0, 0)`,
        [segmentId, tripId],
      );
    }

    async function insertGappedSegment(
      code: string,
      offsetHours: number,
    ): Promise<{ unitId: string; segmentId: string; tripId: string }> {
      const unitId = await makeUnit(code);
      const base = futureBase(offsetHours);
      const segmentId = await insertPastLoadsAndSegment({
        unitId,
        openedAt: at(base, 0),
        closedAt: at(base, 120),
      });
      const tripId = await insertTrip({
        unitId,
        startedAt: at(base, 10),
        closedAt: at(base, 100),
      });
      await insertVerdict(tripId, 'incompleto');
      for (const minute of [10, 30, 50, 70, 90]) {
        await addPoint(unitId, at(base, minute), 21.1 + minute / 10_000);
      }
      return { unitId, segmentId, tripId };
    }

    it('un viaje incompleto estima el hueco con OSRM, excluye la cuerda y guarda caché', async () => {
      const unitId = await makeUnit('R-U1');
      const base = futureBase(0);
      const trip = await insertTrip({
        unitId,
        startedAt: at(base, 10),
        closedAt: at(base, 50),
      });
      await insertVerdict(trip, 'incompleto');

      const p1 = await addPoint(unitId, at(base, 10), 21.1);
      const p2 = await addPoint(unitId, at(base, 20), 21.11);
      const p3 = await addPoint(unitId, at(base, 45), 21.13);

      let calls = 0;
      env.osrmMockHandler = () => {
        calls += 1;
        return osrmOk(4321);
      };

      expect(
        (
          await createLoad({
            unitId,
            liters: '20.00',
            costMxn: '500.00',
            isFull: true,
            occurredAt: at(base, 0).toISOString(),
          })
        ).statusCode,
      ).toBe(201);
      const closing = await createLoad({
        unitId,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 60).toISOString(),
      });
      expect(closing.statusCode, closing.body).toBe(201);
      const segmentId = (closing.json() as FuelLoadDetail).load.segmentId!;

      const detail = await getSegmentDetail(segmentId);
      expect(calls).toBe(1);
      expect(detail.trips).toHaveLength(1);
      const piece = detail.trips[0]!;
      const expectedObserved = Math.round(
        haversineMeters({ lat: 21.1, lng: -101.62 }, { lat: 21.11, lng: -101.62 }),
      );
      expect(piece.verdict).toBe('incompleto');
      expect(piece.distanceObservedM).toBe(expectedObserved);
      expect(piece.distanceEstimatedM).toBe(4321);
      expect(piece.distanceM).toBe(expectedObserved + 4321);
      expect(piece.estimatedGaps).toEqual([
        {
          fromAt: at(base, 20).toISOString(),
          toAt: at(base, 45).toISOString(),
          fromPointId: p2,
          fromOriginTime: at(base, 20).toISOString(),
          toPointId: p3,
          toOriginTime: at(base, 45).toISOString(),
          distanceM: 4321,
          estimated: true,
        },
      ]);
      expect(piece.unestimatedGaps).toEqual([]);
      expect(piece.attributionKind).toBe('reparto_del_tramo');
      expect(p1).toBeTruthy();

      expect(detail.segment.observedDistanceM).toBe(expectedObserved);
      expect(detail.segment.estimatedDistanceM).toBe(4321);
      expect(detail.segment.distanceM).toBe(expectedObserved + 4321);
      expect(detail.segment.completeness).toBe('incompleto');
      expect(detail.segment.incompleteReasons).toEqual([
        { code: 'viaje_incompleto', tripId: trip, detail: null },
      ]);
      const litersSum = detail.trips.reduce(
        (sum, item) => sum + cents(item.litersAttributed),
        0n,
      );
      expect(formatFuelDecimalCents(litersSum)).toBe('20.00');

      const cached = await pool.query<{ outcome: string; distance_m: number }>(
        `SELECT outcome, distance_m FROM fuel_gap_estimates
          WHERE from_point_id = $1 AND to_point_id = $2`,
        [p2, p3],
      );
      expect(cached.rows).toEqual([{ outcome: 'ruta_disponible', distance_m: 4321 }]);

      // El reintento posterior usa la caché y no vuelve a consultar OSRM.
      const again = await reconcile({ segmentIds: [segmentId], includeFreeze: false });
      expect(again.statusCode, again.body).toBe(200);
      expect(calls).toBe(1);
    });

    it('un viaje completo no estima huecos y parte el estimado cuando el corte cae dentro', async () => {
      const completeUnit = await makeUnit('R-U2');
      const base = futureBase(5);
      const completeTrip = await insertTrip({
        unitId: completeUnit,
        startedAt: at(base, 10),
        closedAt: at(base, 50),
      });
      await insertVerdict(completeTrip, 'completo');
      await addPoint(completeUnit, at(base, 10), 21.1);
      await addPoint(completeUnit, at(base, 20), 21.11);
      await addPoint(completeUnit, at(base, 45), 21.13);

      let calls = 0;
      env.osrmMockHandler = () => {
        calls += 1;
        return osrmOk(9999);
      };
      await createLoad({
        unitId: completeUnit,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 0).toISOString(),
      });
      const completeClosing = await createLoad({
        unitId: completeUnit,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 60).toISOString(),
      });
      const completeSegment = (completeClosing.json() as FuelLoadDetail).load.segmentId!;
      const completeDetail = await getSegmentDetail(completeSegment);
      expect(calls).toBe(0);
      expect(completeDetail.trips[0]!.distanceEstimatedM).toBe(0);
      expect(completeDetail.trips[0]!.estimatedGaps).toEqual([]);
      expect(completeDetail.trips[0]!.distanceObservedM).toBe(
        completeDetail.trips[0]!.distanceM,
      );
      expect(completeDetail.segment.completeness).toBe('completo');

      // Corte de una llena dentro del hueco estimado del viaje incompleto.
      const splitUnit = await makeUnit('R-U3');
      const splitBase = futureBase(10);
      const splitTrip = await insertTrip({
        unitId: splitUnit,
        startedAt: at(splitBase, 10),
        closedAt: at(splitBase, 100),
      });
      await insertVerdict(splitTrip, 'incompleto');
      await addPoint(splitUnit, at(splitBase, 10), 21.1);
      await addPoint(splitUnit, at(splitBase, 20), 21.11);
      await addPoint(splitUnit, at(splitBase, 50), 21.13);
      await addPoint(splitUnit, at(splitBase, 60), 21.14);
      await addPoint(splitUnit, at(splitBase, 75), 21.145);
      await addPoint(splitUnit, at(splitBase, 80), 21.15);
      await addPoint(splitUnit, at(splitBase, 95), 21.16);

      env.osrmMockHandler = () => osrmOk(3000);
      await createLoad({
        unitId: splitUnit,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(splitBase, 0).toISOString(),
      });
      const cut1 = await createLoad({
        unitId: splitUnit,
        liters: '25.00',
        costMxn: '625.00',
        isFull: true,
        occurredAt: at(splitBase, 35).toISOString(),
      });
      const segment1 = (cut1.json() as FuelLoadDetail).load.segmentId!;
      const cut2 = await createLoad({
        unitId: splitUnit,
        liters: '30.00',
        costMxn: '750.00',
        isFull: true,
        occurredAt: at(splitBase, 90).toISOString(),
      });
      const segment2 = (cut2.json() as FuelLoadDetail).load.segmentId!;
      const detail1 = await getSegmentDetail(segment1);
      const detail2 = await getSegmentDetail(segment2);
      expect(detail1.trips[0]!.distanceEstimatedM).toBe(1500);
      expect(detail2.trips[0]!.distanceEstimatedM).toBe(1500);
      expect(detail1.trips[0]!.estimatedGaps[0]?.distanceM).toBe(1500);
      expect(detail2.trips[0]!.estimatedGaps[0]?.distanceM).toBe(1500);
    });

    it('marca huecos sin punto o fuera de cobertura con 0 km y conserva atribuciones y comparación incompleta', async () => {
      const unitId = await makeUnit('R-U4', '8.20');
      const base = futureBase(15);
      const trip = await insertTrip({
        unitId,
        startedAt: at(base, 10),
        closedAt: at(base, 50),
      });
      await insertVerdict(trip, 'incompleto');
      await addPoint(unitId, at(base, 10), 21.1);
      await addPoint(unitId, at(base, 20), 21.11);
      await addPoint(unitId, at(base, 45), 21.13);

      env.osrmMockHandler = () =>
        Promise.resolve(new Response(JSON.stringify({ code: 'NoRoute' }), { status: 400 }));
      await createLoad({
        unitId,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 0).toISOString(),
      });
      const closing = await createLoad({
        unitId,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 60).toISOString(),
      });
      const segmentId = (closing.json() as FuelLoadDetail).load.segmentId!;
      const detail = await getSegmentDetail(segmentId);
      expect(detail.trips[0]!.verdict).toBe('incompleto');
      expect(detail.trips[0]!.estimatedGaps).toEqual([]);
      expect(detail.trips[0]!.unestimatedGaps).toEqual([
        expect.objectContaining({ reason: 'fuera_de_cobertura' }),
      ]);
      expect(detail.trips[0]!.distanceEstimatedM).toBe(0);
      expect(detail.segment.completeness).toBe('incompleto');
      expect(detail.segment.incompleteReasons).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: 'hueco_sin_estimar', tripId: trip }),
          expect.objectContaining({ code: 'viaje_incompleto', tripId: trip }),
        ]),
      );
      expect(detail.segment.comparison).not.toBeNull();
      expect(detail.segment.comparison?.isComplete).toBe(false);
      expect(detail.segment.comparison?.deviationPct).toBeNull();
      expect(detail.trips).toHaveLength(1);
      expect(detail.trips[0]!.attributionKind).toBe('reparto_del_tramo');

      // Fuera de cobertura se cachea con distance null.
      const cached = await pool.query<{ outcome: string; distance_m: number | null }>(
        `SELECT outcome, distance_m FROM fuel_gap_estimates
          WHERE from_point_id = ANY($1::uuid[])`,
        [
          (
            await pool.query<{ id: string }>(
              `SELECT id FROM telemetry_points WHERE unit_id = $1 ORDER BY origin_time`,
              [unitId],
            )
          ).rows.map((row) => row.id),
        ],
      );
      expect(cached.rows).toEqual([{ outcome: 'fuera_de_cobertura', distance_m: null }]);
    });

    it('reintenta OSRM con espera creciente, cachea éxitos y limpia la cola al reconciliar', async () => {
      const unitId = await makeUnit('R-U5');
      const base = futureBase(20);
      const trip = await insertTrip({
        unitId,
        startedAt: at(base, 10),
        closedAt: at(base, 50),
      });
      await insertVerdict(trip, 'incompleto');
      await addPoint(unitId, at(base, 10), 21.1);
      await addPoint(unitId, at(base, 20), 21.11);
      await addPoint(unitId, at(base, 45), 21.13);

      env.osrmMockHandler = () => Promise.resolve(new Response('{}', { status: 500 }));
      await createLoad({
        unitId,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 0).toISOString(),
      });
      const closing = await createLoad({
        unitId,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 60).toISOString(),
      });
      const segmentId = (closing.json() as FuelLoadDetail).load.segmentId!;

      const queueRow = await pool.query<{
        reason: string;
        attempts: number;
        last_error: string | null;
        delay_minutes: string;
        dead_lettered_at: Date | null;
        terminal_reason: string | null;
      }>(
        `SELECT reason, attempts, last_error,
                EXTRACT(EPOCH FROM (next_attempt_at - requested_at)) / 60 AS delay_minutes,
                dead_lettered_at, terminal_reason
           FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segmentId],
      );
      expect(queueRow.rows[0]).toMatchObject({
        reason: 'reintento_osrm',
        attempts: 1,
        last_error: 'ruteo_no_disponible',
        dead_lettered_at: null,
        terminal_reason: null,
      });
      expect(Number(queueRow.rows[0]!.delay_minutes)).toBe(15);

      // Reintentos fallidos consecutivos: 30 y 60 minutos.
      for (const [expectedAttempts, expectedDelay] of [
        [2, 30],
        [3, 60],
      ] as const) {
        const failedRetry = await reconcile({ segmentIds: [segmentId], includeFreeze: false });
        expect(failedRetry.statusCode, failedRetry.body).toBe(200);
        expect(failedRetry.json()).toMatchObject({ recalculated: 0, retried: 1 });
        const retryRow = await pool.query<{
          attempts: number;
          delay_minutes: string;
          dead_lettered_at: Date | null;
          terminal_reason: string | null;
        }>(
          `SELECT attempts,
                  EXTRACT(EPOCH FROM (next_attempt_at - requested_at)) / 60 AS delay_minutes,
                  dead_lettered_at, terminal_reason
             FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
          [segmentId],
        );
        expect(retryRow.rows[0]!.attempts).toBe(expectedAttempts);
        expect(Number(retryRow.rows[0]!.delay_minutes)).toBe(expectedDelay);
        expect(retryRow.rows[0]!.dead_lettered_at).toBeNull();
        expect(retryRow.rows[0]!.terminal_reason).toBeNull();
      }

      // El cuarto fallo consecutivo pasa a dead-letter terminal y emite el log.
      const logs: Array<Record<string, unknown>> = [];
      const logSpy = vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
        if (typeof line !== 'string') return;
        try {
          logs.push(JSON.parse(line) as Record<string, unknown>);
        } catch {
          // Ignora trazas que no sean JSON estructurado.
        }
      });
      let fourthFailure;
      try {
        fourthFailure = await reconcile({ segmentIds: [segmentId], includeFreeze: false });
      } finally {
        logSpy.mockRestore();
      }
      expect(fourthFailure.statusCode, fourthFailure.body).toBe(200);
      expect(fourthFailure.json()).toMatchObject({ recalculated: 0, retried: 1 });
      const deadLetterRow = await pool.query<{
        attempts: number;
        last_error: string | null;
        dead_lettered_at: Date | null;
        terminal_reason: string | null;
      }>(
        `SELECT attempts, last_error, dead_lettered_at, terminal_reason
           FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segmentId],
      );
      expect(deadLetterRow.rows[0]).toMatchObject({
        attempts: 4,
        last_error: 'ruteo_no_disponible',
        terminal_reason: 'ruteo_no_disponible',
      });
      expect(deadLetterRow.rows[0]!.dead_lettered_at).not.toBeNull();
      expect(logs.filter((entry) => entry.event === 'fuel_reconcile_dead_letter')).toHaveLength(1);
      const deadLetterLog = logs.find((entry) => entry.event === 'fuel_reconcile_dead_letter')!;
      expect(deadLetterLog).toMatchObject({
        segmentId,
        attempts: 4,
        terminalReason: 'ruteo_no_disponible',
      });

      // Los reintentos idénticos no agregaron versiones de comparación.
      const comparisonsDuringRetries = await pool.query<{ count: number }>(
        `SELECT count(*)::int AS count
           FROM fuel_segment_comparisons WHERE segment_id = $1`,
        [segmentId],
      );
      expect(comparisonsDuringRetries.rows[0]!.count).toBe(1);

      // Un reintento explícito sobre una fila ya dead-letter conserva el estado
      // terminal, el timestamp y no duplica el log.
      const deadLetteredAtBefore = new Date(deadLetterRow.rows[0]!.dead_lettered_at!).getTime();
      const extraLogs: Array<Record<string, unknown>> = [];
      const extraLogSpy = vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
        if (typeof line !== 'string') return;
        try {
          extraLogs.push(JSON.parse(line) as Record<string, unknown>);
        } catch {
          // Ignora trazas que no sean JSON estructurado.
        }
      });
      let fifthFailure;
      try {
        fifthFailure = await reconcile({ segmentIds: [segmentId], includeFreeze: false });
      } finally {
        extraLogSpy.mockRestore();
      }
      expect(fifthFailure.statusCode, fifthFailure.body).toBe(200);
      expect(fifthFailure.json()).toMatchObject({ recalculated: 0, retried: 1 });
      const afterFifth = await pool.query<{
        attempts: number;
        dead_lettered_at: Date;
        terminal_reason: string;
      }>(
        `SELECT attempts, dead_lettered_at, terminal_reason
           FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segmentId],
      );
      expect(afterFifth.rows[0]).toMatchObject({
        attempts: 4,
        terminal_reason: 'ruteo_no_disponible',
      });
      expect(new Date(afterFifth.rows[0]!.dead_lettered_at).getTime()).toBe(deadLetteredAtBefore);
      expect(extraLogs.filter((entry) => entry.event === 'fuel_reconcile_dead_letter')).toHaveLength(
        0,
      );

      // 401 sin token interno.
      const unauthorized = await app.inject({
        method: 'POST',
        url: '/api/v1/internal/fuel/reconcile',
        payload: {},
      });
      expect(unauthorized.statusCode).toBe(401);
      expect(unauthorized.json().code).toBe('UNAUTHORIZED');

      // Un reintento explícito exitoso recupera el tramo y limpia la fila.
      env.osrmMockHandler = () => osrmOk(2500);
      const retried = await reconcile({ segmentIds: [segmentId], includeFreeze: false });
      expect(retried.statusCode, retried.body).toBe(200);
      expect(retried.json()).toMatchObject({ recalculated: 1, retried: 0 });
      const afterRetry = await getSegmentDetail(segmentId);
      expect(afterRetry.trips[0]!.distanceEstimatedM).toBe(2500);
      expect(afterRetry.segment.completeness).toBe('incompleto');
      expect(afterRetry.segment.incompleteReasons.some((r) => r.code === 'hueco_sin_estimar')).toBe(
        false,
      );
      expect(afterRetry.segment.incompleteReasons.some((r) => r.code === 'viaje_incompleto')).toBe(
        true,
      );
      const queueAfter = await pool.query(
        `SELECT 1 FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segmentId],
      );
      expect(queueAfter.rows).toHaveLength(0);
    });

    it('un cambio de veredicto reinicia attempts y la espera a 15 minutos tras un fallo de OSRM', async () => {
      const unitId = await makeUnit('R-U13');
      const base = futureBase(35);
      const trip = await insertTrip({
        unitId,
        startedAt: at(base, 10),
        closedAt: at(base, 50),
      });
      await insertVerdict(trip, 'excluido');
      await addPoint(unitId, at(base, 10), 21.1);
      await addPoint(unitId, at(base, 20), 21.11);
      await addPoint(unitId, at(base, 45), 21.13);

      env.osrmMockHandler = () => Promise.resolve(new Response('{}', { status: 500 }));
      await createLoad({
        unitId,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 0).toISOString(),
      });
      const closing = await createLoad({
        unitId,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 60).toISOString(),
      });
      expect(closing.statusCode, closing.body).toBe(201);
      const segmentId = (closing.json() as FuelLoadDetail).load.segmentId!;

      const failed = await reconcile({ segmentIds: [segmentId], includeFreeze: false });
      expect(failed.statusCode, failed.body).toBe(200);
      expect(failed.json()).toMatchObject({ recalculated: 0, retried: 1 });
      const waiting = await pool.query<{ attempts: number; last_error: string | null }>(
        `SELECT attempts, last_error
           FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segmentId],
      );
      expect(waiting.rows).toEqual([{ attempts: 2, last_error: 'ruteo_no_disponible' }]);

      const signalBefore = new Date();
      const changed = await pool.query<{ verdict: string }>(
        `UPDATE trip_verdicts
            SET verdict = 'incompleto',
                frozen_at = NULL,
                excluded_by = NULL,
                exclusion_reason = NULL
          WHERE trip_id = $1
          RETURNING verdict`,
        [trip],
      );
      const signalAfter = new Date();
      expect(changed.rows).toEqual([{ verdict: 'incompleto' }]);

      const queue = await pool.query<{
        reason: string;
        attempts: number;
        last_error: string | null;
        requested_at: Date;
        next_attempt_at: Date;
        total: string;
      }>(
        `SELECT reason, attempts, last_error, requested_at, next_attempt_at,
                COUNT(*) OVER () AS total
           FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segmentId],
      );
      expect(queue.rows).toHaveLength(1);
      const row = queue.rows[0]!;
      expect(Number(row.total)).toBe(1);
      expect(row.reason).toBe('veredicto');
      expect(row.attempts).toBe(0);
      expect(row.last_error).toBeNull();
      expect(new Date(row.next_attempt_at).getTime()).toBe(
        new Date(row.requested_at).getTime(),
      );
      expect(new Date(row.next_attempt_at).getTime()).toBeGreaterThanOrEqual(
        signalBefore.getTime() - 1000,
      );
      expect(new Date(row.next_attempt_at).getTime()).toBeLessThanOrEqual(
        signalAfter.getTime() + 1000,
      );

      const verdictAfter = await pool.query<{ verdict: string }>(
        `SELECT verdict FROM trip_verdicts WHERE trip_id = $1`,
        [trip],
      );
      expect(verdictAfter.rows).toEqual([{ verdict: 'incompleto' }]);

      const retry = await reconcile({ segmentIds: [segmentId], includeFreeze: false });
      expect(retry.statusCode, retry.body).toBe(200);
      expect(retry.json()).toMatchObject({ recalculated: 0, retried: 1 });
      const retryRow = await pool.query<{
        reason: string;
        attempts: number;
        last_error: string | null;
        delay_minutes: string;
      }>(
        `SELECT reason, attempts, last_error,
                EXTRACT(EPOCH FROM (next_attempt_at - requested_at)) / 60 AS delay_minutes
           FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segmentId],
      );
      expect(retryRow.rows[0]).toMatchObject({
        reason: 'reintento_osrm',
        attempts: 1,
        last_error: 'ruteo_no_disponible',
      });
      expect(Number(retryRow.rows[0]!.delay_minutes)).toBe(15);
    });

    it('recalcula la comparación vigente, congela elegibles y bloquea cambios posteriores', async () => {
      const unitId = await makeUnit('R-U6', '8.20');
      const base = futureBase(25);
      const trip = await insertTrip({
        unitId,
        startedAt: at(base, 10),
        closedAt: at(base, 40),
      });
      await insertVerdict(trip, 'completo');
      await addPoint(unitId, at(base, 10), 21.1);
      await addPoint(unitId, at(base, 40), 21.12);
      await createLoad({
        unitId,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 0).toISOString(),
      });
      const closing = await createLoad({
        unitId,
        liters: '8.00',
        costMxn: '200.00',
        isFull: true,
        occurredAt: at(base, 60).toISOString(),
      });
      const segmentId = (closing.json() as FuelLoadDetail).load.segmentId!;

      const first = await getSegmentSummary(segmentId);
      expect(first.comparison).toMatchObject({
        version: 1,
        referenceL100km: '8.20',
        referenceKmPerL: l100kmToKmPerL('8.20'),
        isComplete: true,
        isCurrent: true,
      });
      expect(first.comparison?.consumptionL100km).toMatch(/^\d+\.\d{4}$/);
      expect(first.comparison?.deviationPct).toMatch(/^-?\d+\.\d{2}$/);

      const recalc1 = await reconcile({ segmentIds: [segmentId], includeFreeze: false });
      expect(recalc1.statusCode, recalc1.body).toBe(200);
      expect(recalc1.json()).toMatchObject({ recalculated: 1, frozen: 0 });
      const summary2 = await getSegmentSummary(segmentId);
      expect(summary2.comparison?.version).toBe(2);
      const recalc2 = await reconcile({ segmentIds: [segmentId], includeFreeze: false });
      expect(recalc2.json()).toMatchObject({ recalculated: 1 });
      const detail3 = await getSegmentDetail(segmentId);
      expect(detail3.segment.comparison?.version).toBe(3);
      const versions = await pool.query<{ version: number; is_current: boolean }>(
        `SELECT version, is_current FROM fuel_segment_comparisons
          WHERE segment_id = $1 ORDER BY version`,
        [segmentId],
      );
      expect(versions.rows.map((row) => row.is_current)).toEqual([false, false, true]);
      expect(versions.rows).toHaveLength(3);

      // La unidad sin referencia deja la comparación incompleta con motivo.
      const noRefUnit = await makeUnit('R-U7', null);
      const noRefTrip = await insertTrip({
        unitId: noRefUnit,
        startedAt: at(base, 10),
        closedAt: at(base, 40),
      });
      await insertVerdict(noRefTrip, 'completo');
      await addPoint(noRefUnit, at(base, 10), 21.1);
      await addPoint(noRefUnit, at(base, 40), 21.12);
      await createLoad({
        unitId: noRefUnit,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 0).toISOString(),
      });
      const noRefClosing = await createLoad({
        unitId: noRefUnit,
        liters: '8.00',
        costMxn: '200.00',
        isFull: true,
        occurredAt: at(base, 60).toISOString(),
      });
      const noRefSegment = (noRefClosing.json() as FuelLoadDetail).load.segmentId!;
      const noRefDetail = await getSegmentDetail(noRefSegment);
      expect(noRefDetail.segment.comparison).toMatchObject({
        referenceL100km: null,
        referenceKmPerL: null,
        deviationPct: null,
        isComplete: false,
      });
      expect(
        noRefDetail.segment.comparison?.incompleteReasons.some((r) => r.code === 'sin_referencia'),
      ).toBe(true);

      // Congelar con la referencia vigente de la unidad y fijar la comparación.
      await pool.query(`UPDATE units SET fuel_reference_l100km = 9.50 WHERE id = $1`, [unitId]);
      await pool.query(`UPDATE trip_verdicts SET frozen_at = now() WHERE trip_id = $1`, [trip]);
      const frozenOut = await reconcile({ segmentIds: [segmentId] });
      expect(frozenOut.statusCode, frozenOut.body).toBe(200);
      const frozenBody = frozenOut.json() as ReconcileFuelResponse;
      expect(frozenBody.frozen).toBeGreaterThanOrEqual(1);
      const frozenDetail = await getSegmentDetail(segmentId);
      expect(frozenDetail.segment.frozenAt).not.toBeNull();
      expect(frozenDetail.segment.isFrozen).toBe(true);
      expect(frozenDetail.segment.comparison?.referenceL100km).toBe('9.50');
      expect(frozenDetail.segment.comparison?.isCurrent).toBe(true);
      // Un tramo con viaje aún reconciliable no se congela en el mismo pase.
      expect((await getSegmentSummary(noRefSegment)).frozenAt).toBeNull();

      await expect(
        pool.query(`UPDATE fuel_segment_trips SET distance_m = distance_m + 1 WHERE segment_id = $1`, [
          segmentId,
        ]),
      ).rejects.toThrow(/congelado/);
      await expect(
        pool.query(
          `INSERT INTO fuel_segment_comparisons (
             segment_id, version, reference_l100km, consumption_l100km, is_complete
           ) VALUES ($1, 99, 9.50, 8.0000, true)`,
          [segmentId],
        ),
      ).rejects.toThrow(/congelado/);

      const loadId = (closing.json() as FuelLoadDetail).load.id;
      const patch = await app.inject({
        method: 'PATCH',
        url: `/api/v1/fuel/loads/${loadId}`,
        cookies: supervisorCookie,
        payload: { liters: '9.00' },
      });
      expect(patch.statusCode).toBe(409);
      expect(patch.json().code).toBe('FUEL_SEGMENT_FROZEN');
    });

    it('congela tramos sin viajes solo al cumplirse verdict_reconciliation_hours y respeta includeFreeze=false', async () => {
      await pool.query(
        `INSERT INTO company_settings (id, verdict_reconciliation_hours)
         VALUES (1, 5)
         ON CONFLICT (id) DO UPDATE SET verdict_reconciliation_hours = 5`,
      );
      const unitId = await makeUnit('R-U8');
      const now = Date.now();
      // 4 h cumplidas, ventana de 5 h: no elegible todavía.
      const segmentId = await insertPastLoadsAndSegment({
        unitId,
        openedAt: new Date(now - 10 * 3_600_000),
        closedAt: new Date(now - 4 * 3_600_000),
      });
      const reconcileOpen = await reconcile({ segmentIds: [segmentId] });
      expect(reconcileOpen.statusCode, reconcileOpen.body).toBe(200);
      let summary = await getSegmentSummary(segmentId);
      expect(summary.frozenAt).toBeNull();

      // 6 h cumplidas: el backfill lo calcula y el pase congela.
      await pool.query(
        `UPDATE fuel_segments SET closed_at = $2 WHERE id = $1`,
        [segmentId, new Date(now - 6 * 3_600_000)],
      );
      await pool.query(
        `UPDATE fuel_loads SET occurred_at = $2, captured_at = $2
          WHERE id = (SELECT closed_by_load_id FROM fuel_segments WHERE id = $1)`,
        [segmentId, new Date(now - 6 * 3_600_000)],
      );
      const noFreeze = await reconcile({ segmentIds: [segmentId], includeFreeze: false });
      expect(noFreeze.json()).toMatchObject({ frozen: 0 });
      summary = await getSegmentSummary(segmentId);
      expect(summary.frozenAt).toBeNull();

      const frozen = await reconcile({ segmentIds: [segmentId] });
      expect(frozen.statusCode, frozen.body).toBe(200);
      expect((frozen.json() as ReconcileFuelResponse).frozen).toBeGreaterThanOrEqual(1);
      summary = await getSegmentSummary(segmentId);
      expect(summary.frozenAt).not.toBeNull();
      expect(summary.completeness).toBe('incompleto');
      await pool.query(`UPDATE company_settings SET verdict_reconciliation_hours = 72 WHERE id = 1`);
    });

    it('encola puntos atrasados y veredictos y el trabajo del worker reconcilia el backfill', async () => {
      const unitId = await makeUnit('R-U9');
      const now = Date.now();
      const openedAt = new Date(now - 10 * 3_600_000);
      const closedAt = new Date(now - 8 * 3_600_000);
      const segmentId = await insertPastLoadsAndSegment({ unitId, openedAt, closedAt });
      const trip = await insertTrip({
        unitId,
        startedAt: new Date(openedAt.getTime() + 10 * 60_000),
        closedAt: new Date(openedAt.getTime() + 40 * 60_000),
      });

      // Push de un punto atrasado dentro del viaje y del tramo cerrado.
      const imei = `3569380399${String(Date.now()).slice(-5)}`;
      await pool.query(`INSERT INTO devices (imei, unit_id) VALUES ($1, $2)`, [imei, unitId]);
      const pointTime = new Date(openedAt.getTime() + 20 * 60_000);
      const pushed = await app.inject({
        method: 'POST',
        url: '/api/v1/internal/telemetry/positions',
        headers: { 'x-internal-token': INTERNAL_TOKEN },
        payload: {
          device: { id: 77, uniqueId: imei },
          position: {
            id: 77,
            deviceId: 77,
            fixTime: pointTime.toISOString(),
            latitude: 21.1,
            longitude: -101.62,
            valid: true,
          },
        } as never,
      });
      expect(pushed.statusCode, pushed.body).toBe(200);
      const queued = await pool.query<{ reason: string }>(
        `SELECT reason FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segmentId],
      );
      expect(queued.rows).toEqual([{ reason: 'punto_atrasado' }]);

      // El trigger de veredicto encola cuando el viaje tiene pieza.
      const triggerSegment = await insertPastLoadsAndSegment({
        unitId,
        openedAt: new Date(now - 30 * 3_600_000),
        closedAt: new Date(now - 25 * 3_600_000),
      });
      const triggerTrip = await insertTrip({
        unitId,
        startedAt: new Date(now - 29 * 3_600_000),
        closedAt: new Date(now - 26 * 3_600_000),
      });
      await pool.query(
        `INSERT INTO fuel_segment_trips (
           segment_id, trip_id, portion, distance_observed_m, distance_estimated_m,
           distance_m, share_ratio, liters_attributed, cost_mxn_attributed
         ) VALUES ($1, $2, 'completa', 0, 0, 0, 0, 0, 0)`,
        [triggerSegment, triggerTrip],
      );
      await insertVerdict(triggerTrip, 'completo');
      const verdictQueue = await pool.query<{ reason: string }>(
        `SELECT reason FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [triggerSegment],
      );
      expect(verdictQueue.rows).toEqual([{ reason: 'veredicto' }]);

      // Tramo viejo sin cola ni solicitud: solo el backfill lo puede calcular.
      const backfillUnit = await makeUnit('R-U10');
      const backfillSegment = await insertPastLoadsAndSegment({
        unitId: backfillUnit,
        openedAt: new Date(now - 12 * 3_600_000),
        closedAt: new Date(now - 9 * 3_600_000),
      });
      const beforeBackfill = await pool.query<{ calculated_at: Date | null }>(
        `SELECT calculated_at FROM fuel_segments WHERE id = $1`,
        [backfillSegment],
      );
      expect(beforeBackfill.rows[0]!.calculated_at).toBeNull();

      // Backfill vía trabajo del worker con costura interna real.
      env.osrmMockHandler = () => osrmOk(1500);
      const workerResult = await runFuelReconcileCheck({
        pool,
        caller: async () => {
          const res = await reconcile({});
          expect(res.statusCode, res.body).toBe(200);
          return res.json() as ReconcileFuelResponse;
        },
      });
      expect(workerResult).toMatchObject({ skipped: false, called: true, error: null });
      expect(workerResult.recalculated + workerResult.retried).toBeGreaterThanOrEqual(1);
      const calculated = await pool.query<{ calculated_at: Date | null }>(
        `SELECT calculated_at FROM fuel_segments WHERE id = $1`,
        [segmentId],
      );
      expect(calculated.rows[0]!.calculated_at).not.toBeNull();
      const cleared = await pool.query(
        `SELECT 1 FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segmentId],
      );
      expect(cleared.rows).toHaveLength(0);
      const backfilled = await getSegmentDetail(backfillSegment);
      expect(backfilled.segment.calculatedAt).not.toBeNull();
      expect(backfilled.segment.completeness).toBe('incompleto');
      expect(backfilled.segment.incompleteReasons).toEqual([
        { code: 'sin_viajes', tripId: null, detail: null },
      ]);
      const backfillQueue = await pool.query(
        `SELECT 1 FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [backfillSegment],
      );
      expect(backfillQueue.rows).toHaveLength(0);
      expect(trip).toBeTruthy();
    });

    it('el barrido del worker encola un punto atrasado en un tramo cerrado', async () => {
      const now = Date.now();
      const unitId = await makeUnit('R-U11');
      const imei = `3569380398${String(now).slice(-5)}`;
      await pool.query(`INSERT INTO devices (imei, unit_id) VALUES ($1, $2)`, [imei, unitId]);
      const openedAt = new Date(now - 5 * 3_600_000);
      const closedAt = new Date(now - 1 * 3_600_000);
      const segmentId = await insertPastLoadsAndSegment({ unitId, openedAt, closedAt });
      await insertTrip({
        unitId,
        startedAt: new Date(now - 4 * 3_600_000),
        closedAt: new Date(now - 2 * 3_600_000),
      });
      const pointTime = new Date(now - 3 * 3_600_000);

      const client = await pool.connect();
      try {
        await ensureTelemetryPartitions(client, { now: pointTime, ahead: 2 });
      } finally {
        client.release();
      }

      const result = await runSweepOnce({
        pool,
        traccar: {
          async listDevices() {
            return [{ id: 42, uniqueId: imei }];
          },
          async listPositions() {
            return [
              {
                id: 90210,
                deviceId: 42,
                fixTime: pointTime.toISOString(),
                latitude: 21.11,
                longitude: -101.61,
                speed: 30,
                course: 90,
                valid: true,
                attributes: { ignition: true },
              },
            ];
          },
        },
      });
      expect(result.accepted).toBeGreaterThanOrEqual(1);
      const queued = await pool.query<{ reason: string }>(
        `SELECT reason FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segmentId],
      );
      expect(queued.rows).toEqual([{ reason: 'punto_atrasado' }]);
    });

    it('congela un tramo sin viajes sin calcular y registra su comparación al congelar', async () => {
      const now = Date.now();
      const unitId = await makeUnit('R-U12');
      const segmentId = await insertPastLoadsAndSegment({
        unitId,
        openedAt: new Date(now - 100 * 3_600_000),
        closedAt: new Date(now - 99 * 3_600_000),
      });
      const res = await reconcile({
        segmentIds: ['01950000-0000-7000-8000-000000009999'],
      });
      expect(res.statusCode, res.body).toBe(200);
      expect((res.json() as ReconcileFuelResponse).frozen).toBeGreaterThanOrEqual(1);
      const detail = await getSegmentDetail(segmentId);
      expect(detail.segment.frozenAt).not.toBeNull();
      expect(detail.segment.completeness).toBe('incompleto');
      expect(detail.segment.incompleteReasons).toEqual([
        { code: 'sin_viajes', tripId: null, detail: null },
      ]);
      expect(detail.segment.comparison?.version).toBe(1);
      expect(detail.segment.comparison?.evaluatedAt).toBe(detail.segment.frozenAt);
    });

    it('devuelve 401 sin token interno y acepta cuerpo omitido en la costura', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/internal/fuel/reconcile',
        headers: { 'x-internal-token': 'incorrecto' },
        payload: {},
      });
      expect(res.statusCode).toBe(401);
      expect(res.json().code).toBe('UNAUTHORIZED');

      const withoutBody = await app.inject({
        method: 'POST',
        url: '/api/v1/internal/fuel/reconcile',
        headers: { 'x-internal-token': INTERNAL_TOKEN },
      });
      expect(withoutBody.statusCode, withoutBody.body).toBe(200);
    });

    it('el trigger de veredicto encola solo cerrados no congelados con pieza y coalesce sin tocar trip_verdicts', async () => {
      const unitId = await makeUnit('R-TG1');
      const openUnitId = await makeUnit('R-TG2');
      const now = Date.now();
      const openedAt = new Date(now - 20 * 3_600_000);
      const closedAt = new Date(now - 16 * 3_600_000);

      const targetA = await insertPastLoadsAndSegment({ unitId, openedAt, closedAt });
      const targetB = await insertPastLoadsAndSegment({
        unitId,
        openedAt: new Date(openedAt.getTime() - 2 * 3_600_000),
        closedAt: new Date(openedAt.getTime() - 1 * 3_600_000),
      });
      const frozenSeg = await insertPastLoadsAndSegment({
        unitId,
        openedAt: new Date(openedAt.getTime() - 4 * 3_600_000),
        closedAt: new Date(openedAt.getTime() - 3 * 3_600_000),
      });
      const openSeg = await insertOpenSegment(
        openUnitId,
        new Date(openedAt.getTime() + 1 * 3_600_000),
      );
      const otherSeg = await insertPastLoadsAndSegment({
        unitId,
        openedAt: new Date(closedAt.getTime()),
        closedAt: new Date(closedAt.getTime() + 3_600_000),
      });

      const tripId = await insertTrip({
        unitId,
        startedAt: new Date(openedAt.getTime() + 10 * 60_000),
        closedAt: new Date(openedAt.getTime() + 40 * 60_000),
      });
      const otherTripId = await insertTrip({
        unitId,
        startedAt: new Date(openedAt.getTime() + 10 * 60_000),
        closedAt: new Date(openedAt.getTime() + 40 * 60_000),
      });
      // La pieza del viaje existe en dos cerrados no congelados, uno congelado y uno abierto.
      for (const segmentId of [targetA, targetB, frozenSeg]) {
        await insertSegmentPiece(segmentId, tripId);
      }
      await insertSegmentPiece(openSeg, tripId);
      // otherSeg tiene una pieza de otro viaje, no de tripId.
      await insertSegmentPiece(otherSeg, otherTripId);
      // Se congela después de insertar la pieza (el trigger de hijos bloquea cambios en congelados).
      await pool.query(`UPDATE fuel_segments SET frozen_at = closed_at WHERE id = $1`, [frozenSeg]);

      // otherSeg es cerrado no congelado pero sin pieza de este viaje.
      // Una solicitud previa en targetA debe coalescerse.
      const oldTime = new Date(now - 5 * 3_600_000);
      await pool.query(
        `INSERT INTO fuel_segment_recalc_requests (
           segment_id, reason, requested_at, next_attempt_at, attempts, last_error,
           dead_lettered_at, terminal_reason
         ) VALUES (
           $1, 'reintento_osrm', $2, $2, 3, 'ruteo_no_disponible', $2, 'ruteo_no_disponible'
         )`,
        [targetA, oldTime],
      );

      const signalBefore = new Date();
      await insertVerdict(tripId, 'completo');
      const signalAfter = new Date();

      const queue = await pool.query<{
        segment_id: string;
        reason: string;
        attempts: number;
        last_error: string | null;
        requested_at: Date;
        next_attempt_at: Date;
        dead_lettered_at: Date | null;
        terminal_reason: string | null;
      }>(
        `SELECT segment_id, reason, attempts, last_error, requested_at, next_attempt_at,
                dead_lettered_at, terminal_reason
           FROM fuel_segment_recalc_requests
          WHERE segment_id = ANY($1::uuid[])
          ORDER BY segment_id`,
        [[targetA, targetB, frozenSeg, openSeg, otherSeg]],
      );
      expect(queue.rows).toHaveLength(2);
      const bySegment = new Map(queue.rows.map((row) => [row.segment_id, row]));
      expect(new Set(bySegment.keys())).toEqual(new Set([targetA, targetB]));
      for (const row of queue.rows) {
        expect(row.reason).toBe('veredicto');
        expect(row.attempts).toBe(0);
        expect(row.last_error).toBeNull();
        expect(row.dead_lettered_at).toBeNull();
        expect(row.terminal_reason).toBeNull();
        expect(new Date(row.next_attempt_at).getTime()).toBe(
          new Date(row.requested_at).getTime(),
        );
        expect(new Date(row.requested_at).getTime()).toBeGreaterThanOrEqual(
          signalBefore.getTime() - 1000,
        );
        expect(new Date(row.requested_at).getTime()).toBeLessThanOrEqual(
          signalAfter.getTime() + 1000,
        );
      }
      expect(new Date(bySegment.get(targetA)!.requested_at).getTime()).toBeGreaterThan(
        oldTime.getTime(),
      );

      const verdictAfterInsert = await pool.query<{
        trip_id: string;
        verdict: string;
        coverage_ratio: string;
        threshold: string;
        rule_version: number;
        evidence: unknown;
        evaluated_at: Date;
        frozen_at: Date | null;
        excluded_by: string | null;
        exclusion_reason: string | null;
      }>(
        `SELECT trip_id, verdict, coverage_ratio, threshold, rule_version, evidence,
                evaluated_at, frozen_at, excluded_by, exclusion_reason
           FROM trip_verdicts WHERE trip_id = $1`,
        [tripId],
      );
      expect(verdictAfterInsert.rows).toHaveLength(1);
      expect(verdictAfterInsert.rows[0]).toMatchObject({
        trip_id: tripId,
        verdict: 'completo',
        coverage_ratio: '1.0000',
        threshold: '0.8000',
        rule_version: 1,
        evidence: {},
        frozen_at: null,
        excluded_by: null,
        exclusion_reason: null,
      });
      expect(new Date(verdictAfterInsert.rows[0]!.evaluated_at).getTime()).toBeGreaterThanOrEqual(
        signalBefore.getTime() - 1000,
      );
      expect(new Date(verdictAfterInsert.rows[0]!.evaluated_at).getTime()).toBeLessThanOrEqual(
        signalAfter.getTime() + 1000,
      );

      // Un UPDATE de veredicto vuelve a coalescer ambas solicitudes sin modificar el resto de la fila.
      await pool.query(
        `UPDATE fuel_segment_recalc_requests
            SET reason = 'reintento_osrm', attempts = 2, last_error = 'ruteo_no_disponible',
                requested_at = $2, next_attempt_at = $2,
                dead_lettered_at = $2, terminal_reason = 'ruteo_no_disponible'
          WHERE segment_id = ANY($1::uuid[])`,
        [[targetA, targetB], oldTime],
      );
      const updateBefore = new Date();
      await pool.query(`UPDATE trip_verdicts SET verdict = 'incompleto' WHERE trip_id = $1`, [
        tripId,
      ]);
      const updateAfter = new Date();
      const verdictAfterUpdate = await pool.query(
        `SELECT trip_id, verdict, coverage_ratio, threshold, rule_version, evidence,
                evaluated_at, frozen_at, excluded_by, exclusion_reason
           FROM trip_verdicts WHERE trip_id = $1`,
        [tripId],
      );
      expect(verdictAfterUpdate.rows).toHaveLength(1);
      expect(verdictAfterUpdate.rows[0]).toEqual({
        ...verdictAfterInsert.rows[0]!,
        verdict: 'incompleto',
      });

      const queueAfterUpdate = await pool.query<{
        segment_id: string;
        reason: string;
        attempts: number;
        last_error: string | null;
        requested_at: Date;
        next_attempt_at: Date;
        dead_lettered_at: Date | null;
        terminal_reason: string | null;
      }>(
        `SELECT segment_id, reason, attempts, last_error, requested_at, next_attempt_at,
                dead_lettered_at, terminal_reason
           FROM fuel_segment_recalc_requests
          WHERE segment_id = ANY($1::uuid[])
          ORDER BY segment_id`,
        [[targetA, targetB, frozenSeg, openSeg, otherSeg]],
      );
      expect(queueAfterUpdate.rows).toHaveLength(2);
      expect(new Set(queueAfterUpdate.rows.map((queueRow) => queueRow.segment_id))).toEqual(
        new Set([targetA, targetB]),
      );
      for (const queueRow of queueAfterUpdate.rows) {
        expect(queueRow.reason).toBe('veredicto');
        expect(queueRow.attempts).toBe(0);
        expect(queueRow.last_error).toBeNull();
        expect(queueRow.dead_lettered_at).toBeNull();
        expect(queueRow.terminal_reason).toBeNull();
        expect(new Date(queueRow.next_attempt_at).getTime()).toBe(
          new Date(queueRow.requested_at).getTime(),
        );
        expect(new Date(queueRow.requested_at).getTime()).toBeGreaterThanOrEqual(
          updateBefore.getTime() - 1000,
        );
        expect(new Date(queueRow.requested_at).getTime()).toBeLessThanOrEqual(
          updateAfter.getTime() + 1000,
        );
      }
      for (const segmentId of [frozenSeg, openSeg, otherSeg]) {
        expect(queueAfterUpdate.rows.some((queueRow) => queueRow.segment_id === segmentId)).toBe(
          false,
        );
      }

      // Un UPDATE con la cola vacía inserta las solicitudes sin tocar el resto de la fila.
      await pool.query(
        `DELETE FROM fuel_segment_recalc_requests WHERE segment_id = ANY($1::uuid[])`,
        [[targetA, targetB]],
      );
      const updateClearBefore = new Date();
      await pool.query(`UPDATE trip_verdicts SET verdict = 'completo' WHERE trip_id = $1`, [
        tripId,
      ]);
      const updateClearAfter = new Date();
      const verdictAfterClearUpdate = await pool.query(
        `SELECT trip_id, verdict, coverage_ratio, threshold, rule_version, evidence,
                evaluated_at, frozen_at, excluded_by, exclusion_reason
           FROM trip_verdicts WHERE trip_id = $1`,
        [tripId],
      );
      expect(verdictAfterClearUpdate.rows).toHaveLength(1);
      expect(verdictAfterClearUpdate.rows[0]).toEqual({
        ...verdictAfterInsert.rows[0]!,
        verdict: 'completo',
        coverage_ratio: '1.0000',
      });
      const queueAfterClearUpdate = await pool.query<{
        segment_id: string;
        reason: string;
        attempts: number;
        last_error: string | null;
        requested_at: Date;
        next_attempt_at: Date;
      }>(
        `SELECT segment_id, reason, attempts, last_error, requested_at, next_attempt_at
           FROM fuel_segment_recalc_requests
          WHERE segment_id = ANY($1::uuid[])
          ORDER BY segment_id`,
        [[targetA, targetB, frozenSeg, openSeg, otherSeg]],
      );
      expect(queueAfterClearUpdate.rows).toHaveLength(2);
      expect(new Set(queueAfterClearUpdate.rows.map((queueRow) => queueRow.segment_id))).toEqual(
        new Set([targetA, targetB]),
      );
      for (const queueRow of queueAfterClearUpdate.rows) {
        expect(queueRow.reason).toBe('veredicto');
        expect(queueRow.attempts).toBe(0);
        expect(queueRow.last_error).toBeNull();
        expect(new Date(queueRow.next_attempt_at).getTime()).toBe(
          new Date(queueRow.requested_at).getTime(),
        );
        expect(new Date(queueRow.requested_at).getTime()).toBeGreaterThanOrEqual(
          updateClearBefore.getTime() - 1000,
        );
        expect(new Date(queueRow.requested_at).getTime()).toBeLessThanOrEqual(
          updateClearAfter.getTime() + 1000,
        );
      }

      // Un UPDATE que no toca `verdict` no dispara el trigger.
      await pool.query(
        `DELETE FROM fuel_segment_recalc_requests WHERE segment_id = ANY($1::uuid[])`,
        [[targetA, targetB]],
      );
      await pool.query(
        `UPDATE trip_verdicts SET coverage_ratio = 0.9000 WHERE trip_id = $1`,
        [tripId],
      );
      const queueAfterOtherUpdate = await pool.query(
        `SELECT 1 FROM fuel_segment_recalc_requests WHERE segment_id = ANY($1::uuid[])`,
        [[targetA, targetB, frozenSeg, openSeg, otherSeg]],
      );
      expect(queueAfterOtherUpdate.rows).toHaveLength(0);
    });

    it('enqueueFuelRecalcForPoint encola solo cerrados no congelados afectados y excluye abiertos y congelados', async () => {
      const now = Date.now();
      const openedAt = new Date(now - 20 * 3_600_000);
      const closedAt = new Date(now - 15 * 3_600_000);
      const originTime = new Date(openedAt.getTime() + 20 * 60_000);

      const unitA = await makeUnit('R-PT1');
      const affectedSeg = await insertPastLoadsAndSegment({ unitId: unitA, openedAt, closedAt });
      const openSeg = await insertOpenSegment(unitA, new Date(openedAt.getTime() + 15 * 60_000));
      const frozenSeg = await insertPastLoadsAndSegment({
        unitId: unitA,
        openedAt: new Date(openedAt.getTime() - 10 * 60_000),
        closedAt: new Date(closedAt.getTime() + 10 * 60_000),
      });
      await pool.query(`UPDATE fuel_segments SET frozen_at = closed_at WHERE id = $1`, [frozenSeg]);
      const outsideSeg = await insertPastLoadsAndSegment({
        unitId: unitA,
        openedAt: new Date(closedAt.getTime() + 60 * 60_000),
        closedAt: new Date(closedAt.getTime() + 2 * 3_600_000),
      });
      await insertTrip({
        unitId: unitA,
        startedAt: new Date(openedAt.getTime() + 10 * 60_000),
        closedAt: new Date(closedAt.getTime() + 3 * 3_600_000),
      });

      const otherUnit = await makeUnit('R-PT2');
      const otherUnitSeg = await insertPastLoadsAndSegment({
        unitId: otherUnit,
        openedAt,
        closedAt,
      });
      await insertTrip({
        unitId: otherUnit,
        startedAt: new Date(openedAt.getTime() + 10 * 60_000),
        closedAt: new Date(openedAt.getTime() + 40 * 60_000),
      });

      const canceledUnit = await makeUnit('R-PT3');
      const canceledSeg = await insertPastLoadsAndSegment({
        unitId: canceledUnit,
        openedAt,
        closedAt,
      });
      await insertTrip({
        unitId: canceledUnit,
        startedAt: new Date(openedAt.getTime() + 10 * 60_000),
        closedAt: null,
        status: 'cancelado',
      });

      const tripOutUnit = await makeUnit('R-PT4');
      const tripOutSeg = await insertPastLoadsAndSegment({
        unitId: tripOutUnit,
        openedAt,
        closedAt,
      });
      await insertTrip({
        unitId: tripOutUnit,
        startedAt: new Date(openedAt.getTime() - 30 * 60_000),
        closedAt: new Date(openedAt.getTime() + 10 * 60_000),
      });

      const noTripUnit = await makeUnit('R-PT5');
      const noTripSeg = await insertPastLoadsAndSegment({
        unitId: noTripUnit,
        openedAt,
        closedAt,
      });

      const activeUnit = await makeUnit('R-PT6');
      const activeSeg = await insertPastLoadsAndSegment({
        unitId: activeUnit,
        openedAt,
        closedAt,
      });
      await insertTrip({
        unitId: activeUnit,
        startedAt: new Date(openedAt.getTime() + 10 * 60_000),
        closedAt: null,
        status: 'en_curso',
      });

      const futureTripUnit = await makeUnit('R-PT7');
      const futureTripSeg = await insertPastLoadsAndSegment({
        unitId: futureTripUnit,
        openedAt,
        closedAt,
      });
      await insertTrip({
        unitId: futureTripUnit,
        startedAt: new Date(originTime.getTime() + 60_000),
        closedAt,
      });

      const spanUnit = await makeUnit('R-PT8');
      const spanSeg = await insertPastLoadsAndSegment({ unitId: spanUnit, openedAt, closedAt });
      await insertTrip({
        unitId: spanUnit,
        startedAt: new Date(openedAt.getTime() - 10 * 60_000),
        closedAt,
      });

      const boundaryOpenUnit = await makeUnit('R-PT9');
      const boundaryOpenSeg = await insertPastLoadsAndSegment({
        unitId: boundaryOpenUnit,
        openedAt: originTime,
        closedAt,
      });
      await insertTrip({
        unitId: boundaryOpenUnit,
        startedAt: new Date(openedAt.getTime() - 10 * 60_000),
        closedAt,
      });

      const boundaryCloseUnit = await makeUnit('R-PT10');
      const boundaryCloseSeg = await insertPastLoadsAndSegment({
        unitId: boundaryCloseUnit,
        openedAt,
        closedAt: originTime,
      });
      await insertTrip({
        unitId: boundaryCloseUnit,
        startedAt: openedAt,
        closedAt,
      });

      const boundaryTripStartUnit = await makeUnit('R-PT11');
      const boundaryTripStartSeg = await insertPastLoadsAndSegment({
        unitId: boundaryTripStartUnit,
        openedAt,
        closedAt,
      });
      await insertTrip({
        unitId: boundaryTripStartUnit,
        startedAt: originTime,
        closedAt,
      });

      const boundaryTripCloseUnit = await makeUnit('R-PT12');
      const boundaryTripCloseSeg = await insertPastLoadsAndSegment({
        unitId: boundaryTripCloseUnit,
        openedAt,
        closedAt,
      });
      await insertTrip({
        unitId: boundaryTripCloseUnit,
        startedAt: openedAt,
        closedAt: originTime,
      });

      const multiUnit = await makeUnit('R-PT13');
      const multiSeg1 = await insertPastLoadsAndSegment({
        unitId: multiUnit,
        openedAt,
        closedAt,
      });
      const multiSeg2 = await insertPastLoadsAndSegment({
        unitId: multiUnit,
        openedAt: new Date(openedAt.getTime() - 3_600_000),
        closedAt,
      });
      await insertTrip({
        unitId: multiUnit,
        startedAt: new Date(openedAt.getTime() + 10 * 60_000),
        closedAt,
      });
      await insertTrip({
        unitId: multiUnit,
        startedAt: new Date(openedAt.getTime() + 15 * 60_000),
        closedAt,
      });

      const oldTime = new Date(now - 6 * 3_600_000);
      await pool.query(
        `INSERT INTO fuel_segment_recalc_requests (
           segment_id, reason, requested_at, next_attempt_at, attempts, last_error,
           dead_lettered_at, terminal_reason
         ) VALUES (
           $1, 'veredicto', $2, $2, 2, 'ruteo_no_disponible', $2, 'ruteo_no_disponible'
         )`,
        [affectedSeg, oldTime],
      );

      const callBefore = new Date();
      const affectedCount = await enqueueFuelRecalcForPoint(pool, { unitId: unitA, originTime });
      const callAfter = new Date();
      expect(affectedCount).toBe(1);

      const unitAQueue = await pool.query<{
        segment_id: string;
        reason: string;
        attempts: number;
        last_error: string | null;
        requested_at: Date;
        next_attempt_at: Date;
        dead_lettered_at: Date | null;
        terminal_reason: string | null;
      }>(
        `SELECT r.segment_id, r.reason, r.attempts, r.last_error,
                r.requested_at, r.next_attempt_at,
                r.dead_lettered_at, r.terminal_reason
           FROM fuel_segment_recalc_requests r
           JOIN fuel_segments s ON s.id = r.segment_id
          WHERE s.unit_id = $1`,
        [unitA],
      );
      expect(unitAQueue.rows).toHaveLength(1);
      const row = unitAQueue.rows[0]!;
      expect(row.segment_id).toBe(affectedSeg);
      expect(row.reason).toBe('punto_atrasado');
      expect(row.attempts).toBe(0);
      expect(row.last_error).toBeNull();
      expect(row.dead_lettered_at).toBeNull();
      expect(row.terminal_reason).toBeNull();
      expect(new Date(row.next_attempt_at).getTime()).toBe(
        new Date(row.requested_at).getTime(),
      );
      expect(new Date(row.requested_at).getTime()).toBeGreaterThanOrEqual(
        callBefore.getTime() - 1000,
      );
      expect(new Date(row.requested_at).getTime()).toBeLessThanOrEqual(
        callAfter.getTime() + 1000,
      );
      for (const segmentId of [openSeg, frozenSeg, outsideSeg]) {
        const queued = await pool.query(
          `SELECT 1 FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
          [segmentId],
        );
        expect(queued.rows).toHaveLength(0);
      }
      const otherQueued = await pool.query(
        `SELECT 1 FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [otherUnitSeg],
      );
      expect(otherQueued.rows).toHaveLength(0);

      // La unidad con viaje cancelado no se encola; el punto fuera del viaje tampoco.
      expect(
        await enqueueFuelRecalcForPoint(pool, { unitId: canceledUnit, originTime }),
      ).toBe(0);
      expect(
        await enqueueFuelRecalcForPoint(pool, { unitId: tripOutUnit, originTime }),
      ).toBe(0);
      expect(
        await enqueueFuelRecalcForPoint(pool, { unitId: noTripUnit, originTime }),
      ).toBe(0);
      for (const segmentId of [canceledSeg, tripOutSeg, noTripSeg]) {
        const queued = await pool.query(
          `SELECT 1 FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
          [segmentId],
        );
        expect(queued.rows).toHaveLength(0);
      }

      // Viajes activos o que cruzan la apertura del tramo sí se encolan; los bordes
      // del tramo y del viaje respetan [opened_at, closed_at) y [started_at, closed_at].
      for (const [unit, segment] of [
        [activeUnit, activeSeg],
        [spanUnit, spanSeg],
        [boundaryOpenUnit, boundaryOpenSeg],
        [boundaryTripStartUnit, boundaryTripStartSeg],
        [boundaryTripCloseUnit, boundaryTripCloseSeg],
      ] as const) {
        expect(
          await enqueueFuelRecalcForPoint(pool, { unitId: unit, originTime }),
          `unidad ${unit}`,
        ).toBe(1);
        const queued = await pool.query<{ reason: string; attempts: number }>(
          `SELECT reason, attempts FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
          [segment],
        );
        expect(queued.rows).toEqual([{ reason: 'punto_atrasado', attempts: 0 }]);
      }
      for (const [unit, segment] of [
        [futureTripUnit, futureTripSeg],
        [boundaryCloseUnit, boundaryCloseSeg],
      ] as const) {
        expect(
          await enqueueFuelRecalcForPoint(pool, { unitId: unit, originTime }),
          `unidad ${unit}`,
        ).toBe(0);
        const queued = await pool.query(
          `SELECT 1 FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
          [segment],
        );
        expect(queued.rows).toHaveLength(0);
      }

      // Varios tramos y varios viajes afectados: una fila por tramo y cuenta exacta.
      expect(await enqueueFuelRecalcForPoint(pool, { unitId: multiUnit, originTime })).toBe(2);
      const multiQueue = await pool.query<{
        segment_id: string;
        reason: string;
        attempts: number;
      }>(
        `SELECT segment_id, reason, attempts
           FROM fuel_segment_recalc_requests
          WHERE segment_id = ANY($1::uuid[])
          ORDER BY segment_id`,
        [[multiSeg1, multiSeg2]],
      );
      expect(multiQueue.rows).toHaveLength(2);
      expect(new Set(multiQueue.rows.map((queueRow) => queueRow.segment_id))).toEqual(
        new Set([multiSeg1, multiSeg2]),
      );
      for (const queueRow of multiQueue.rows) {
        expect(queueRow.reason).toBe('punto_atrasado');
        expect(queueRow.attempts).toBe(0);
      }

      // La misma llamada para otra unidad sí encola su tramo afectado.
      expect(
        await enqueueFuelRecalcForPoint(pool, { unitId: otherUnit, originTime }),
      ).toBe(1);
      const otherRow = await pool.query<{ reason: string; attempts: number }>(
        `SELECT reason, attempts FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [otherUnitSeg],
      );
      expect(otherRow.rows).toEqual([{ reason: 'punto_atrasado', attempts: 0 }]);
    });

    it('single-flight: con OSRM lento solo el primer ciclo toma el lock y el segundo responde ceros sin tocar cola ni congelar (AD-56)', async () => {
      const { segmentId } = await insertGappedSegment('R-LCK1', 30);
      const freezeUnit = await makeUnit('R-LCK2');
      const now = Date.now();
      const freezeSegment = await insertPastLoadsAndSegment({
        unitId: freezeUnit,
        openedAt: new Date(now - 100 * 3_600_000),
        closedAt: new Date(now - 90 * 3_600_000),
      });

      let releaseOsrm!: () => void;
      let markStarted!: () => void;
      const started = new Promise<void>((resolve) => {
        markStarted = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        releaseOsrm = resolve;
      });
      let calls = 0;
      env.osrmMockHandler = async () => {
        calls += 1;
        markStarted();
        await gate;
        return osrmOk(1234);
      };

      const first = reconcile({ segmentIds: [segmentId], includeFreeze: false });
      await started;
      const second = await reconcile({ includeFreeze: true });
      expect(second.statusCode, second.body).toBe(200);
      expect(second.json()).toEqual({
        recalculated: 0,
        retried: 0,
        frozen: 0,
        failed: 0,
      });
      expect(calls).toBe(1);
      const notFrozen = await getSegmentSummary(freezeSegment);
      expect(notFrozen.frozenAt).toBeNull();

      releaseOsrm();
      const firstRes = await first;
      expect(firstRes.statusCode, firstRes.body).toBe(200);
      expect(firstRes.json()).toMatchObject({ recalculated: 1, retried: 0 });
      expect((await getSegmentSummary(segmentId)).comparison).not.toBeNull();
    });

    it('agota el presupuesto interno de 6000 ms abandonando el tramo sin escribir, conserva solicitudes, encola restantes explícitos y congela igual (AD-56)', async () => {
      const { segmentId: slowSegment } = await insertGappedSegment('R-BUD1', 35);
      const remaining = await insertGappedSegment('R-BUD2', 40);
      const freezeUnit = await makeUnit('R-BUD3');
      const now = Date.now();
      const freezeSegment = await insertPastLoadsAndSegment({
        unitId: freezeUnit,
        openedAt: new Date(now - 120 * 3_600_000),
        closedAt: new Date(now - 110 * 3_600_000),
      });

      const oldTime = new Date(now - 3_600_000);
      await pool.query(
        `INSERT INTO fuel_segment_recalc_requests (
           segment_id, reason, requested_at, next_attempt_at, attempts, last_error
         ) VALUES ($1, 'carga', $2, $2, 2, NULL)`,
        [slowSegment, oldTime],
      );

      let budgetCalls = 0;
      env.osrmMockHandler = () => {
        budgetCalls += 1;
        if (budgetCalls <= 2) {
          return new Promise<Response>((resolve) => {
            setTimeout(() => resolve(osrmOk(1500)), 2400);
          });
        }
        // El tercer hueco queda colgado: solo el deadline del presupuesto
        // restante puede cortarlo.
        return new Promise<Response>(() => undefined);
      };

      const startedAt = Date.now();
      const res = await reconcile({
        segmentIds: [slowSegment, remaining.segmentId],
      });
      const elapsedMs = Date.now() - startedAt;
      expect(res.statusCode, res.body).toBe(200);
      expect(elapsedMs).toBeGreaterThanOrEqual(5500);
      expect(elapsedMs).toBeLessThan(6800);
      expect(res.json()).toMatchObject({ recalculated: 0, retried: 0, failed: 0 });

      // El tramo en curso se abandonó sin piezas ni comparación.
      const pieces = await pool.query(
        `SELECT 1 FROM fuel_segment_trips WHERE segment_id = $1`,
        [slowSegment],
      );
      expect(pieces.rows).toHaveLength(0);
      const comparisons = await pool.query(
        `SELECT 1 FROM fuel_segment_comparisons WHERE segment_id = $1`,
        [slowSegment],
      );
      expect(comparisons.rows).toHaveLength(0);
      const segRow = await pool.query<{ calculated_at: Date | null }>(
        `SELECT calculated_at FROM fuel_segments WHERE id = $1`,
        [slowSegment],
      );
      expect(segRow.rows[0]!.calculated_at).toBeNull();

      // La solicitud existente del tramo abandonado se conserva intacta.
      const preserved = await pool.query<{
        reason: string;
        attempts: number;
        requested_at: Date;
        next_attempt_at: Date;
      }>(
        `SELECT reason, attempts, requested_at, next_attempt_at
           FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [slowSegment],
      );
      expect(preserved.rows).toHaveLength(1);
      expect(preserved.rows[0]).toMatchObject({ reason: 'carga', attempts: 2 });
      expect(new Date(preserved.rows[0]!.requested_at).getTime()).toBe(oldTime.getTime());

      // El segmentId explícito restante queda encolado con reintento_osrm y attempts 0.
      const remainingQueue = await pool.query<{
        reason: string;
        attempts: number;
        last_error: string | null;
      }>(
        `SELECT reason, attempts, last_error
           FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [remaining.segmentId],
      );
      expect(remainingQueue.rows).toEqual([
        { reason: 'reintento_osrm', attempts: 0, last_error: null },
      ]);

      // El congelamiento corre aunque el presupuesto se haya agotado.
      expect((await getSegmentSummary(freezeSegment)).frozenAt).not.toBeNull();
    });

    it('captura con OSRM lento respeta el presupuesto síncrono de 2000 ms y deja la solicitud carga/attempts 0 sin comparación parcial (AD-56)', async () => {
      const unitId = await makeUnit('R-SYNC1');
      const base = futureBase(43);
      const tripId = await insertTrip({
        unitId,
        startedAt: at(base, 10),
        closedAt: at(base, 50),
      });
      await insertVerdict(tripId, 'incompleto');
      await addPoint(unitId, at(base, 10), 21.1);
      await addPoint(unitId, at(base, 20), 21.11);
      await addPoint(unitId, at(base, 45), 21.13);

      env.osrmMockHandler = () => new Promise<Response>(() => undefined);

      const opening = await createLoad({
        unitId,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 0).toISOString(),
      });
      expect(opening.statusCode, opening.body).toBe(201);

      const startedAt = Date.now();
      const closing = await createLoad({
        unitId,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 60).toISOString(),
      });
      const elapsedMs = Date.now() - startedAt;
      expect(closing.statusCode, closing.body).toBe(201);
      expect(elapsedMs).toBeLessThan(2700);
      const detail = closing.json() as FuelLoadDetail;
      const segmentId = detail.load.segmentId!;
      expect(segmentId).toBeTruthy();
      expect(detail.load.liters).toBe('20.00');
      expect(detail.segment?.status).toBe('cerrado');
      expect(detail.segment?.closedAt).not.toBeNull();

      const segmentRow = await pool.query<{
        calculated_at: Date | null;
        completeness: string;
      }>(`SELECT calculated_at, completeness FROM fuel_segments WHERE id = $1`, [segmentId]);
      expect(segmentRow.rows[0]).toEqual({
        calculated_at: null,
        completeness: 'sin_calcular',
      });
      const pieces = await pool.query(
        `SELECT 1 FROM fuel_segment_trips WHERE segment_id = $1`,
        [segmentId],
      );
      expect(pieces.rows).toHaveLength(0);
      const comparisons = await pool.query(
        `SELECT 1 FROM fuel_segment_comparisons WHERE segment_id = $1`,
        [segmentId],
      );
      expect(comparisons.rows).toHaveLength(0);
      const queue = await pool.query<{
        reason: string;
        attempts: number;
        last_error: string | null;
      }>(
        `SELECT reason, attempts, last_error
           FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segmentId],
      );
      expect(queue.rows).toEqual([
        { reason: 'carga', attempts: 0, last_error: null },
      ]);
    });

    it('corrección con el lock del servidor ocupado queda encolada como correccion/attempts 0 y conserva FuelLoadDetail (AD-56)', async () => {
      env.osrmMockHandler = () => osrmOk(1000);
      const unitId = await makeUnit('R-SYNC2');
      const base = futureBase(41);
      const opening = await createLoad({
        unitId,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 0).toISOString(),
      });
      expect(opening.statusCode, opening.body).toBe(201);
      const closing = await createLoad({
        unitId,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 60).toISOString(),
      });
      expect(closing.statusCode, closing.body).toBe(201);
      const closingDetail = closing.json() as FuelLoadDetail;
      const segmentId = closingDetail.load.segmentId!;
      const comparisonsBefore = await pool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM fuel_segment_comparisons WHERE segment_id = $1`,
        [segmentId],
      );

      const lockClient = await pool.connect();
      try {
        const locked = await lockClient.query<{ locked: boolean }>(
          'SELECT pg_try_advisory_lock($1) AS locked',
          [FUEL_RECONCILE_SERVER_LOCK_KEY],
        );
        expect(locked.rows[0]?.locked).toBe(true);

        const patchStartedAt = Date.now();
        const patched = await app.inject({
          method: 'PATCH',
          url: `/api/v1/fuel/loads/${closingDetail.load.id}`,
          cookies: supervisorCookie,
          payload: { liters: '21.00' },
        });
        expect(patched.statusCode, patched.body).toBe(200);
        expect(Date.now() - patchStartedAt).toBeLessThan(1500);
        const patchedDetail = patched.json() as FuelLoadDetail;
        expect(patchedDetail.load.liters).toBe('21.00');
        expect(patchedDetail.load.version).toBe(2);
        expect(patchedDetail.load.segmentId).toBe(segmentId);
        expect(patchedDetail.segment?.status).toBe('cerrado');
      } finally {
        await lockClient
          .query('SELECT pg_advisory_unlock($1)', [FUEL_RECONCILE_SERVER_LOCK_KEY])
          .catch(() => undefined);
        lockClient.release();
      }

      const comparisonsAfter = await pool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM fuel_segment_comparisons WHERE segment_id = $1`,
        [segmentId],
      );
      expect(comparisonsAfter.rows[0]!.count).toBe(comparisonsBefore.rows[0]!.count);
      const queue = await pool.query<{
        reason: string;
        attempts: number;
        last_error: string | null;
      }>(
        `SELECT reason, attempts, last_error
           FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segmentId],
      );
      expect(queue.rows).toEqual([
        { reason: 'correccion', attempts: 0, last_error: null },
      ]);
    });

    it('corrección con OSRM lento vence el presupuesto síncrono y no agrega comparación parcial (AD-56)', async () => {
      const unitId = await makeUnit('R-SYNC3');
      const base = futureBase(44);
      const tripId = await insertTrip({
        unitId,
        startedAt: at(base, 10),
        closedAt: at(base, 50),
      });
      await insertVerdict(tripId, 'incompleto');
      await addPoint(unitId, at(base, 10), 21.1);
      await addPoint(unitId, at(base, 20), 21.11);
      await addPoint(unitId, at(base, 45), 21.13);

      env.osrmMockHandler = () => osrmOk(1200);
      const opening = await createLoad({
        unitId,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 0).toISOString(),
      });
      expect(opening.statusCode, opening.body).toBe(201);
      const closing = await createLoad({
        unitId,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 60).toISOString(),
      });
      expect(closing.statusCode, closing.body).toBe(201);
      const closingDetail = closing.json() as FuelLoadDetail;
      const segmentId = closingDetail.load.segmentId!;
      const beforeCount = await pool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM fuel_segment_comparisons WHERE segment_id = $1`,
        [segmentId],
      );
      expect(beforeCount.rows[0]!.count).toBeGreaterThanOrEqual(1);

      // Invalida la caché del hueco para forzar la llamada lenta a OSRM.
      await pool.query(
        `DELETE FROM fuel_gap_estimates
          WHERE from_point_id IN (SELECT id FROM telemetry_points WHERE unit_id = $1)`,
        [unitId],
      );

      env.osrmMockHandler = () => new Promise<Response>(() => undefined);
      const patchStartedAt = Date.now();
      const patched = await app.inject({
        method: 'PATCH',
        url: `/api/v1/fuel/loads/${closingDetail.load.id}`,
        cookies: supervisorCookie,
        payload: { liters: '21.00' },
      });
      expect(patched.statusCode, patched.body).toBe(200);
      expect(Date.now() - patchStartedAt).toBeLessThan(2700);
      const patchedDetail = patched.json() as FuelLoadDetail;
      expect(patchedDetail.load.liters).toBe('21.00');
      expect(patchedDetail.load.version).toBe(2);

      const afterCount = await pool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM fuel_segment_comparisons WHERE segment_id = $1`,
        [segmentId],
      );
      expect(afterCount.rows[0]!.count).toBe(beforeCount.rows[0]!.count);
      const queue = await pool.query<{
        reason: string;
        attempts: number;
        last_error: string | null;
      }>(
        `SELECT reason, attempts, last_error
           FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segmentId],
      );
      expect(queue.rows).toEqual([
        { reason: 'correccion', attempts: 0, last_error: null },
      ]);
    });

    it('sin segmentIds el lote vencido conserva intacta su solicitud al agotar el presupuesto interno (AD-56)', async () => {
      // Aísla la selección del lote: solo la solicitud de este tramo está vencida
      // y los demás cerrados no congelados ya no son backfill.
      await pool.query(`DELETE FROM fuel_segment_recalc_requests`);
      await pool.query(
        `UPDATE fuel_segments
            SET calculated_at = now()
          WHERE status = 'cerrado'
            AND frozen_at IS NULL
            AND calculated_at IS NULL`,
      );
      const { segmentId } = await insertGappedSegment('R-BAT1', 46);
      const oldTime = new Date(Date.now() - 2 * 3_600_000);
      await pool.query(
        `INSERT INTO fuel_segment_recalc_requests (
           segment_id, reason, requested_at, next_attempt_at, attempts, last_error
         ) VALUES ($1, 'carga', $2, $2, 2, NULL)`,
        [segmentId, oldTime],
      );
      let batchCalls = 0;
      env.osrmMockHandler = () => {
        batchCalls += 1;
        if (batchCalls <= 2) {
          return new Promise<Response>((resolve) => {
            setTimeout(() => resolve(osrmOk(1600)), 2400);
          });
        }
        return new Promise<Response>(() => undefined);
      };

      const startedAt = Date.now();
      const res = await reconcile({});
      const elapsedMs = Date.now() - startedAt;
      expect(res.statusCode, res.body).toBe(200);
      expect(elapsedMs).toBeGreaterThanOrEqual(5500);
      expect(elapsedMs).toBeLessThan(6800);
      expect(res.json()).toMatchObject({ recalculated: 0, retried: 0, failed: 0 });
      const pieces = await pool.query(
        `SELECT 1 FROM fuel_segment_trips WHERE segment_id = $1`,
        [segmentId],
      );
      expect(pieces.rows).toHaveLength(0);
      const comparisons = await pool.query(
        `SELECT 1 FROM fuel_segment_comparisons WHERE segment_id = $1`,
        [segmentId],
      );
      expect(comparisons.rows).toHaveLength(0);
      const queue = await pool.query<{
        reason: string;
        attempts: number;
        requested_at: Date;
        next_attempt_at: Date;
      }>(
        `SELECT reason, attempts, requested_at, next_attempt_at
           FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segmentId],
      );
      expect(queue.rows).toHaveLength(1);
      expect(queue.rows[0]).toMatchObject({ reason: 'carga', attempts: 2 });
      expect(new Date(queue.rows[0]!.requested_at).getTime()).toBe(oldTime.getTime());
      expect(new Date(queue.rows[0]!.next_attempt_at).getTime()).toBe(oldTime.getTime());
    });

    it('writeSegmentReconciliation revierte sin escribir si el presupuesto ya venció (AD-56)', async () => {
      const unitId = await makeUnit('R-WR1');
      const now = Date.now();
      const openedAt = new Date(now - 10 * 3_600_000);
      const closedAt = new Date(now - 5 * 3_600_000);
      const segmentId = await insertPastLoadsAndSegment({ unitId, openedAt, closedAt });
      const oldTime = new Date(now - 2 * 3_600_000);
      await pool.query(
        `INSERT INTO fuel_segment_recalc_requests (
           segment_id, reason, requested_at, next_attempt_at, attempts, last_error
         ) VALUES ($1, 'veredicto', $2, $2, 1, NULL)`,
        [segmentId, oldTime],
      );
      const segment = await pool.query<{
        opened_at: Date;
        closed_at: Date;
        updated_at: Date;
      }>(
        `SELECT opened_at, closed_at, updated_at FROM fuel_segments WHERE id = $1`,
        [segmentId],
      );
      const outcome = await writeSegmentReconciliation(pool, {
        segmentId,
        openedMs: new Date(segment.rows[0]!.opened_at).getTime(),
        closedMs: new Date(segment.rows[0]!.closed_at).getTime(),
        initialUpdatedMs: new Date(segment.rows[0]!.updated_at).getTime(),
        pieces: [],
        cacheWrites: new Map(),
        routeUnavailable: false,
        signalSnapshotAt: new Date(),
        now: new Date(),
        budget: createFuelBudget(0),
      });
      expect(outcome).toBe('abandoned');
      const pieces = await pool.query(
        `SELECT 1 FROM fuel_segment_trips WHERE segment_id = $1`,
        [segmentId],
      );
      expect(pieces.rows).toHaveLength(0);
      const comparisons = await pool.query(
        `SELECT 1 FROM fuel_segment_comparisons WHERE segment_id = $1`,
        [segmentId],
      );
      expect(comparisons.rows).toHaveLength(0);
      const queue = await pool.query<{
        reason: string;
        attempts: number;
        requested_at: Date;
      }>(
        `SELECT reason, attempts, requested_at
           FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segmentId],
      );
      expect(queue.rows).toHaveLength(1);
      expect(queue.rows[0]).toMatchObject({ reason: 'veredicto', attempts: 1 });
      expect(new Date(queue.rows[0]!.requested_at).getTime()).toBe(oldTime.getTime());
    });

    it('un segmentId explícito abandonado sin solicitud previa queda encolado con reintento_osrm y attempts 0 (AD-56)', async () => {
      const { segmentId } = await insertGappedSegment('R-EXP1', 47);
      const hangingOsrm = {
        route: () =>
          new Promise<{ outcome: 'ruta_disponible'; distanceMeters: number | null }>(
            () => undefined,
          ),
      };
      const result = await reconcileFuel(
        pool,
        hangingOsrm,
        { segmentIds: [segmentId], includeFreeze: false },
        new Date(),
        { budgetMs: 100, osrmTimeoutMs: 3_000 },
      );
      expect(result).toMatchObject({ recalculated: 0, retried: 0, frozen: 0, failed: 0 });
      const pieces = await pool.query(
        `SELECT 1 FROM fuel_segment_trips WHERE segment_id = $1`,
        [segmentId],
      );
      expect(pieces.rows).toHaveLength(0);
      const comparisons = await pool.query(
        `SELECT 1 FROM fuel_segment_comparisons WHERE segment_id = $1`,
        [segmentId],
      );
      expect(comparisons.rows).toHaveLength(0);
      const queue = await pool.query<{
        reason: string;
        attempts: number;
        last_error: string | null;
        requested_at: Date;
        next_attempt_at: Date;
      }>(
        `SELECT reason, attempts, last_error, requested_at, next_attempt_at
           FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segmentId],
      );
      expect(queue.rows).toHaveLength(1);
      expect(queue.rows[0]).toMatchObject({
        reason: 'reintento_osrm',
        attempts: 0,
        last_error: null,
      });
      expect(new Date(queue.rows[0]!.next_attempt_at).getTime()).toBe(
        new Date(queue.rows[0]!.requested_at).getTime(),
      );
    });

    it('versiona la caché por OSRM_ROUTING_VERSION sin borrar filas viejas ni recalcular congelados (AD-57)', async () => {
      const unitId = await makeUnit('R-VER1');
      const base = futureBase(55);
      const trip = await insertTrip({
        unitId,
        startedAt: at(base, 10),
        closedAt: at(base, 50),
      });
      await insertVerdict(trip, 'incompleto');
      await addPoint(unitId, at(base, 10), 21.1);
      const p2 = await addPoint(unitId, at(base, 20), 21.11);
      const p3 = await addPoint(unitId, at(base, 45), 21.13);

      env.osrmMockHandler = () => osrmOk(1111);
      await createLoad({
        unitId,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 0).toISOString(),
      });
      const closing = await createLoad({
        unitId,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 60).toISOString(),
      });
      expect(closing.statusCode, closing.body).toBe(201);
      const segmentId = (closing.json() as FuelLoadDetail).load.segmentId!;

      const v1Cache = await pool.query<{ routing_version: string; distance_m: number }>(
        `SELECT routing_version, distance_m
           FROM fuel_gap_estimates
          WHERE from_point_id = $1 AND to_point_id = $2`,
        [p2, p3],
      );
      expect(v1Cache.rows).toEqual([{ routing_version: 'v1', distance_m: 1111 }]);

      let v2Calls = 0;
      const osrmV2 = {
        async route() {
          v2Calls += 1;
          return { outcome: 'ruta_disponible' as const, distanceMeters: 2222 };
        },
      };
      const v2Result = await reconcileFuel(
        pool,
        osrmV2,
        { segmentIds: [segmentId], includeFreeze: false },
        new Date(),
        { routingVersion: 'v2' },
      );
      expect(v2Result).toMatchObject({ recalculated: 1, retried: 0 });
      expect(v2Calls).toBe(1);
      const cacheAfterV2 = await pool.query<{
        routing_version: string;
        outcome: string;
        distance_m: number;
      }>(
        `SELECT routing_version, outcome, distance_m
           FROM fuel_gap_estimates
          WHERE from_point_id = $1 AND to_point_id = $2
          ORDER BY routing_version`,
        [p2, p3],
      );
      expect(cacheAfterV2.rows).toEqual([
        { routing_version: 'v1', outcome: 'ruta_disponible', distance_m: 1111 },
        { routing_version: 'v2', outcome: 'ruta_disponible', distance_m: 2222 },
      ]);
      const v2Detail = await getSegmentDetail(segmentId);
      expect(v2Detail.trips[0]!.distanceEstimatedM).toBe(2222);

      await pool.query(`UPDATE trip_verdicts SET frozen_at = now() WHERE trip_id = $1`, [trip]);
      const frozenResult = await reconcileFuel(
        pool,
        osrmV2,
        { segmentIds: [segmentId] },
        new Date(),
        { routingVersion: 'v2' },
      );
      expect(frozenResult.frozen).toBeGreaterThanOrEqual(1);
      const beforeV3 = await getSegmentDetail(segmentId);
      expect(beforeV3.segment.frozenAt).not.toBeNull();

      let v3Calls = 0;
      const osrmV3 = {
        async route() {
          v3Calls += 1;
          return { outcome: 'ruta_disponible' as const, distanceMeters: 3333 };
        },
      };
      const frozenAttempt = await reconcileFuel(
        pool,
        osrmV3,
        { segmentIds: [segmentId], includeFreeze: false },
        new Date(),
        { routingVersion: 'v3' },
      );
      expect(frozenAttempt).toMatchObject({ recalculated: 0, retried: 0 });
      expect(v3Calls).toBe(0);
      const afterV3 = await getSegmentDetail(segmentId);
      expect(afterV3.trips[0]!.distanceEstimatedM).toBe(2222);
      expect(afterV3.segment.comparison).toEqual(beforeV3.segment.comparison);
      const cacheAfterV3 = await pool.query<{ routing_version: string }>(
        `SELECT routing_version
           FROM fuel_gap_estimates
          WHERE from_point_id = $1 AND to_point_id = $2
          ORDER BY routing_version`,
        [p2, p3],
      );
      expect(cacheAfterV3.rows.map((row) => row.routing_version)).toEqual(['v1', 'v2']);
    });

    it('un reintento idéntico no agrega versión de comparación y un cambio de datos sí la agrega (AD-57)', async () => {
      const unitId = await makeUnit('R-VCHG', '8.20');
      const base = futureBase(58);
      const trip = await insertTrip({
        unitId,
        startedAt: at(base, 10),
        closedAt: at(base, 50),
      });
      await insertVerdict(trip, 'incompleto');
      await addPoint(unitId, at(base, 10), 21.1);
      await addPoint(unitId, at(base, 20), 21.11);
      await addPoint(unitId, at(base, 45), 21.13);
      env.osrmMockHandler = () => Promise.resolve(new Response('{}', { status: 500 }));

      await createLoad({
        unitId,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 0).toISOString(),
      });
      const closing = await createLoad({
        unitId,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 60).toISOString(),
      });
      expect(closing.statusCode, closing.body).toBe(201);
      const segmentId = (closing.json() as FuelLoadDetail).load.segmentId!;

      const v1 = await pool.query<{
        version: number;
        is_current: boolean;
        reference_l100km: string;
        is_complete: boolean;
      }>(
        `SELECT version, is_current, reference_l100km, is_complete
           FROM fuel_segment_comparisons
          WHERE segment_id = $1 ORDER BY version`,
        [segmentId],
      );
      expect(v1.rows).toEqual([
        { version: 1, is_current: true, reference_l100km: '8.20', is_complete: false },
      ]);

      // Mismo fallo y misma comparación: no debe agregar versión.
      const retry1 = await reconcile({ segmentIds: [segmentId], includeFreeze: false });
      expect(retry1.statusCode, retry1.body).toBe(200);
      expect(retry1.json()).toMatchObject({ recalculated: 0, retried: 1 });
      const sameComparison = await pool.query<{ version: number; is_current: boolean }>(
        `SELECT version, is_current FROM fuel_segment_comparisons
          WHERE segment_id = $1 ORDER BY version`,
        [segmentId],
      );
      expect(sameComparison.rows).toEqual([{ version: 1, is_current: true }]);

      // Cambia la referencia: el reintento sí versiona con is_current coherente.
      await pool.query(`UPDATE units SET fuel_reference_l100km = '9.50' WHERE id = $1`, [unitId]);
      const retry2 = await reconcile({ segmentIds: [segmentId], includeFreeze: false });
      expect(retry2.statusCode, retry2.body).toBe(200);
      expect(retry2.json()).toMatchObject({ recalculated: 0, retried: 1 });
      const changed = await pool.query<{
        version: number;
        is_current: boolean;
        reference_l100km: string;
      }>(
        `SELECT version, is_current, reference_l100km
           FROM fuel_segment_comparisons
          WHERE segment_id = $1 ORDER BY version`,
        [segmentId],
      );
      expect(changed.rows).toEqual([
        { version: 1, is_current: false, reference_l100km: '8.20' },
        { version: 2, is_current: true, reference_l100km: '9.50' },
      ]);
    });

    it('un dead-letter no bloquea el congelamiento y conserva el tramo incompleto (AD-57)', async () => {
      const { segmentId, tripId } = await insertGappedSegment('R-DLF1', 61);
      env.osrmMockHandler = () => Promise.resolve(new Response('{}', { status: 500 }));
      const logs: Array<Record<string, unknown>> = [];
      const logSpy = vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
        if (typeof line !== 'string') return;
        try {
          logs.push(JSON.parse(line) as Record<string, unknown>);
        } catch {
          // Ignora trazas que no sean JSON estructurado.
        }
      });
      try {
        for (let attempt = 1; attempt <= 4; attempt += 1) {
          const res = await reconcile({ segmentIds: [segmentId], includeFreeze: false });
          expect(res.statusCode, res.body).toBe(200);
          expect(res.json()).toMatchObject({ recalculated: 0, retried: 1 });
        }
      } finally {
        logSpy.mockRestore();
      }
      expect(logs.filter((entry) => entry.event === 'fuel_reconcile_dead_letter')).toHaveLength(1);

      const deadRow = await pool.query<{
        attempts: number;
        dead_lettered_at: Date | null;
        terminal_reason: string | null;
      }>(
        `SELECT attempts, dead_lettered_at, terminal_reason
           FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segmentId],
      );
      expect(deadRow.rows[0]).toMatchObject({
        attempts: 4,
        terminal_reason: 'ruteo_no_disponible',
      });
      expect(deadRow.rows[0]!.dead_lettered_at).not.toBeNull();

      await pool.query(`UPDATE trip_verdicts SET frozen_at = now() WHERE trip_id = $1`, [tripId]);
      // Aísla la pasada de solicitudes vencidas o backfill de pruebas previas.
      await pool.query(
        `UPDATE fuel_segment_recalc_requests
            SET next_attempt_at = now() + interval '1 day'
          WHERE segment_id <> $1 AND dead_lettered_at IS NULL`,
        [segmentId],
      );
      await pool.query(
        `UPDATE fuel_segments
            SET calculated_at = now()
          WHERE status = 'cerrado'
            AND frozen_at IS NULL
            AND calculated_at IS NULL
            AND id <> $1`,
        [segmentId],
      );
      const freezePass = await reconcile({});
      expect(freezePass.statusCode, freezePass.body).toBe(200);
      expect(freezePass.json()).toMatchObject({ recalculated: 0, retried: 0 });
      const frozen = await getSegmentDetail(segmentId);
      expect(frozen.segment.frozenAt).not.toBeNull();
      expect(frozen.segment.completeness).toBe('incompleto');
      expect(
        frozen.segment.incompleteReasons.some((reason) => reason.code === 'hueco_sin_estimar'),
      ).toBe(true);
      expect(frozen.trips[0]!.unestimatedGaps).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ reason: 'ruteo_no_disponible' }),
        ]),
      );

      // La fila dead-letter se conserva como evidencia y un congelado no se reabre
      // ni siquiera con el UPDATE del runbook restringido a no congelados.
      await pool.query(
        `UPDATE fuel_segment_recalc_requests r
            SET dead_lettered_at = NULL,
                terminal_reason = NULL,
                attempts = 0,
                reason = 'reintento_osrm',
                requested_at = now(),
                next_attempt_at = now(),
                last_error = NULL
          WHERE r.segment_id = $1
            AND r.dead_lettered_at IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM fuel_segments s
               WHERE s.id = r.segment_id AND s.frozen_at IS NULL
            )`,
        [segmentId],
      );
      const stillDead = await pool.query<{
        attempts: number;
        dead_lettered_at: Date | null;
        terminal_reason: string | null;
      }>(
        `SELECT attempts, dead_lettered_at, terminal_reason
           FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segmentId],
      );
      expect(stillDead.rows[0]).toMatchObject({
        attempts: 4,
        terminal_reason: 'ruteo_no_disponible',
      });
      expect(stillDead.rows[0]!.dead_lettered_at).not.toBeNull();
    });

    it('un fallo de OSRM no sobrescribe una señal nueva que llegó durante la lectura (AD-57)', async () => {
      const { segmentId } = await insertGappedSegment('R-DLF3', 64);
      env.osrmMockHandler = async () => {
        // Simula una señal nueva (p. ej. punto atrasado) durante la lectura.
        await pool.query(
          `INSERT INTO fuel_segment_recalc_requests (
             segment_id, reason, requested_at, next_attempt_at, attempts, last_error
           ) VALUES ($1, 'punto_atrasado', now(), now(), 0, NULL)
           ON CONFLICT (segment_id) DO UPDATE SET
             reason = 'punto_atrasado',
             requested_at = now(),
             next_attempt_at = now(),
             attempts = 0,
             last_error = NULL,
             dead_lettered_at = NULL,
             terminal_reason = NULL`,
          [segmentId],
        );
        return new Response('{}', { status: 500 });
      };
      const res = await reconcile({ segmentIds: [segmentId], includeFreeze: false });
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()).toMatchObject({ recalculated: 0, retried: 1 });
      const row = await pool.query<{
        reason: string;
        attempts: number;
        last_error: string | null;
      }>(
        `SELECT reason, attempts, last_error
           FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segmentId],
      );
      expect(row.rows).toEqual([{ reason: 'punto_atrasado', attempts: 0, last_error: null }]);
    });

    it('el runbook reencola un dead-letter no congelado tras corregir OSRM (AD-57)', async () => {
      const { segmentId } = await insertGappedSegment('R-DLF2', 63);
      const oldTime = new Date(Date.now() - 3_600_000);
      await pool.query(
        `INSERT INTO fuel_segment_recalc_requests (
           segment_id, reason, requested_at, next_attempt_at, attempts, last_error,
           dead_lettered_at, terminal_reason
         ) VALUES (
           $1, 'reintento_osrm', $2, $2, 4, 'ruteo_no_disponible', $2, 'ruteo_no_disponible'
         )`,
        [segmentId, oldTime],
      );
      await pool.query(
        `UPDATE fuel_segment_recalc_requests r
            SET dead_lettered_at = NULL,
                terminal_reason = NULL,
                attempts = 0,
                reason = 'reintento_osrm',
                requested_at = now(),
                next_attempt_at = now(),
                last_error = NULL
          WHERE r.segment_id = $1
            AND r.dead_lettered_at IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM fuel_segments s
               WHERE s.id = r.segment_id AND s.frozen_at IS NULL
            )`,
        [segmentId],
      );
      const requeued = await pool.query<{
        attempts: number;
        reason: string;
        dead_lettered_at: Date | null;
      }>(
        `SELECT attempts, reason, dead_lettered_at
           FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segmentId],
      );
      expect(requeued.rows).toEqual([
        { attempts: 0, reason: 'reintento_osrm', dead_lettered_at: null },
      ]);

      await pool.query(
        `UPDATE fuel_segment_recalc_requests
            SET next_attempt_at = now() + interval '1 day'
          WHERE segment_id <> $1 AND dead_lettered_at IS NULL`,
        [segmentId],
      );
      await pool.query(
        `UPDATE fuel_segments
            SET calculated_at = now()
          WHERE status = 'cerrado'
            AND frozen_at IS NULL
            AND calculated_at IS NULL
            AND id <> $1`,
        [segmentId],
      );
      env.osrmMockHandler = () => osrmOk(1800);
      const recovered = await reconcile({});
      expect(recovered.statusCode, recovered.body).toBe(200);
      expect(recovered.json()).toMatchObject({ recalculated: 1, retried: 0 });
      const detail = await getSegmentDetail(segmentId);
      expect(detail.trips[0]!.distanceEstimatedM).toBeGreaterThan(0);
      const cleared = await pool.query(
        `SELECT 1 FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segmentId],
      );
      expect(cleared.rows).toHaveLength(0);
    });

    it('una corrección limpia dead-letter y reinicia attempts al fallar OSRM (AD-57)', async () => {
      const unitId = await makeUnit('R-SIG1');
      const base = futureBase(65);
      const trip = await insertTrip({
        unitId,
        startedAt: at(base, 10),
        closedAt: at(base, 50),
      });
      await insertVerdict(trip, 'incompleto');
      await addPoint(unitId, at(base, 10), 21.1);
      await addPoint(unitId, at(base, 20), 21.11);
      await addPoint(unitId, at(base, 45), 21.13);
      env.osrmMockHandler = () => Promise.resolve(new Response('{}', { status: 500 }));

      await createLoad({
        unitId,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 0).toISOString(),
      });
      const closing = await createLoad({
        unitId,
        liters: '20.00',
        costMxn: '500.00',
        isFull: true,
        occurredAt: at(base, 60).toISOString(),
      });
      expect(closing.statusCode, closing.body).toBe(201);
      const closingDetail = closing.json() as FuelLoadDetail;
      const segmentId = closingDetail.load.segmentId!;
      await pool.query(
        `UPDATE fuel_segment_recalc_requests
            SET attempts = 4,
                dead_lettered_at = now(),
                terminal_reason = 'ruteo_no_disponible',
                next_attempt_at = now()
          WHERE segment_id = $1`,
        [segmentId],
      );

      const patched = await app.inject({
        method: 'PATCH',
        url: `/api/v1/fuel/loads/${closingDetail.load.id}`,
        cookies: supervisorCookie,
        payload: { liters: '21.00' },
      });
      expect(patched.statusCode, patched.body).toBe(200);
      expect((patched.json() as FuelLoadDetail).load.liters).toBe('21.00');
      const queue = await pool.query<{
        reason: string;
        attempts: number;
        last_error: string | null;
        dead_lettered_at: Date | null;
        terminal_reason: string | null;
        delay_minutes: string;
      }>(
        `SELECT reason, attempts, last_error, dead_lettered_at, terminal_reason,
                EXTRACT(EPOCH FROM (next_attempt_at - requested_at)) / 60 AS delay_minutes
           FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [segmentId],
      );
      expect(queue.rows[0]).toMatchObject({
        reason: 'reintento_osrm',
        attempts: 1,
        last_error: 'ruteo_no_disponible',
        dead_lettered_at: null,
        terminal_reason: null,
      });
      expect(Number(queue.rows[0]!.delay_minutes)).toBe(15);
    });

    it('la app propaga OSRM_ROUTING_VERSION a captura y costura interna (AD-57)', async () => {
      const v2App = await buildApp({
        pool,
        cookieSecure: false,
        appTimezone: 'America/Mexico_City',
        internalApiToken: INTERNAL_TOKEN,
        osrm: {
          baseUrl: 'http://osrm:5000',
          originSnapRadiusM: 500,
          destSnapRadiusM: 2000,
          timeoutMs: 3000,
          routingVersion: 'v2',
          fetch: (input) => env.osrmMockHandler(String(input)),
        },
      });
      try {
        const { segmentId, unitId } = await insertGappedSegment('R-APP1', 67);
        env.osrmMockHandler = () => osrmOk(2600);
        const internal = await v2App.inject({
          method: 'POST',
          url: '/api/v1/internal/fuel/reconcile',
          headers: { 'x-internal-token': INTERNAL_TOKEN },
          payload: { segmentIds: [segmentId], includeFreeze: false },
        });
        expect(internal.statusCode, internal.body).toBe(200);
        expect(internal.json()).toMatchObject({ recalculated: 1, retried: 0 });
        const internalCache = await pool.query<{ routing_version: string }>(
          `SELECT DISTINCT routing_version
             FROM fuel_gap_estimates
            WHERE from_point_id IN (SELECT id FROM telemetry_points WHERE unit_id = $1)`,
          [unitId],
        );
        expect(internalCache.rows).toEqual([{ routing_version: 'v2' }]);

        const captureUnit = await makeUnit('R-APP2');
        const base = futureBase(69);
        const trip = await insertTrip({
          unitId: captureUnit,
          startedAt: at(base, 10),
          closedAt: at(base, 50),
        });
        await insertVerdict(trip, 'incompleto');
        await addPoint(captureUnit, at(base, 10), 21.1);
        await addPoint(captureUnit, at(base, 20), 21.11);
        await addPoint(captureUnit, at(base, 45), 21.13);
        env.osrmMockHandler = () => osrmOk(2700);
        const opened = await v2App.inject({
          method: 'POST',
          url: '/api/v1/fuel/loads',
          cookies: supervisorCookie,
          payload: {
            unitId: captureUnit,
            liters: '20.00',
            costMxn: '500.00',
            isFull: true,
            occurredAt: at(base, 0).toISOString(),
          },
        });
        expect(opened.statusCode, opened.body).toBe(201);
        const closed = await v2App.inject({
          method: 'POST',
          url: '/api/v1/fuel/loads',
          cookies: supervisorCookie,
          payload: {
            unitId: captureUnit,
            liters: '20.00',
            costMxn: '500.00',
            isFull: true,
            occurredAt: at(base, 60).toISOString(),
          },
        });
        expect(closed.statusCode, closed.body).toBe(201);
        const captureCache = await pool.query<{ routing_version: string }>(
          `SELECT DISTINCT routing_version
             FROM fuel_gap_estimates
            WHERE from_point_id IN (SELECT id FROM telemetry_points WHERE unit_id = $1)`,
          [captureUnit],
        );
        expect(captureCache.rows).toEqual([{ routing_version: 'v2' }]);
      } finally {
        await v2App.close();
      }
    });

    it('la migración 202612160002 es reversible, deduplica versiones en down y actualiza el trigger (AD-57)', async () => {
      const migrationSql = await fs.readFile(
        path.resolve(
          import.meta.dirname,
          '../../../../infra/migrations/202612160002_fuel_reconciliation_cache_dead_letter.sql',
        ),
        'utf8',
      );
      const upMarker = '-- migrate:up';
      const downMarker = '-- migrate:down';
      const upSql = migrationSql.slice(
        migrationSql.indexOf(upMarker) + upMarker.length,
        migrationSql.indexOf(downMarker),
      );
      const downSql = migrationSql.slice(migrationSql.indexOf(downMarker) + downMarker.length);
      const fromId = '01950000-0000-7000-8000-00000000a001';
      const toId = '01950000-0000-7000-8000-00000000a002';

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `INSERT INTO fuel_gap_estimates (
             routing_version, from_point_id, from_origin_time, to_point_id, to_origin_time,
             from_lat, from_lng, to_lat, to_lng, outcome, distance_m, estimated_at
           ) VALUES
             ('v1', $1, '2026-12-15T10:00:00Z', $2, '2026-12-15T10:10:00Z',
              21.100000, -101.620000, 21.110000, -101.620000,
              'ruta_disponible', 1111, '2026-12-15T10:20:00Z'),
             ('v2', $1, '2026-12-15T10:00:00Z', $2, '2026-12-15T10:10:00Z',
              21.100000, -101.620000, 21.110000, -101.620000,
              'ruta_disponible', 2222, '2026-12-16T10:20:00Z')`,
          [fromId, toId],
        );

        await client.query(downSql);
        const dedup = await client.query<{ count: number; distance_m: number }>(
          `SELECT count(*)::int AS count, min(distance_m)::int AS distance_m
             FROM fuel_gap_estimates
            WHERE from_point_id = $1 AND to_point_id = $2`,
          [fromId, toId],
        );
        expect(dedup.rows[0]).toEqual({ count: 1, distance_m: 2222 });
        const downColumns = await client.query<{ column_name: string }>(
          `SELECT column_name
             FROM information_schema.columns
            WHERE table_name IN ('fuel_gap_estimates', 'fuel_segment_recalc_requests')
              AND column_name IN ('routing_version', 'dead_lettered_at', 'terminal_reason')`,
        );
        expect(downColumns.rows).toHaveLength(0);
        const downTrigger = await client.query<{ definition: string }>(
          `SELECT pg_get_functiondef('trip_verdicts_fuel_enqueue()'::regprocedure) AS definition`,
        );
        expect(downTrigger.rows[0]!.definition).not.toContain('dead_lettered_at');
        const downPk = await client.query<{ definition: string }>(
          `SELECT pg_get_constraintdef(oid) AS definition
             FROM pg_constraint
            WHERE conrelid = 'fuel_gap_estimates'::regclass AND contype = 'p'`,
        );
        expect(downPk.rows[0]!.definition).not.toContain('routing_version');
        expect(downPk.rows[0]!.definition).toContain('from_point_id');
        expect(downPk.rows[0]!.definition).toContain('to_origin_time');

        // La función restaurada sigue coalesciendo veredictos sin las columnas nuevas.
        const fixture = await client.query<{ segment_id: string; trip_id: string }>(
          `SELECT st.segment_id, st.trip_id
             FROM fuel_segment_trips st
             JOIN fuel_segments s ON s.id = st.segment_id
             JOIN trip_verdicts v ON v.trip_id = st.trip_id
            WHERE s.status = 'cerrado' AND s.frozen_at IS NULL
            ORDER BY st.segment_id
            LIMIT 1`,
        );
        expect(fixture.rows[0]).toBeTruthy();
        const triggerSegment = fixture.rows[0]!.segment_id;
        const triggerTrip = fixture.rows[0]!.trip_id;
        await client.query(
          `INSERT INTO fuel_segment_recalc_requests (
             segment_id, reason, requested_at, next_attempt_at, attempts, last_error
           ) VALUES ($1, 'reintento_osrm', now(), now(), 2, 'ruteo_no_disponible')
           ON CONFLICT (segment_id) DO UPDATE SET
             reason = 'reintento_osrm',
             requested_at = now(),
             next_attempt_at = now(),
             attempts = 2,
             last_error = 'ruteo_no_disponible'`,
          [triggerSegment],
        );
        await client.query(`UPDATE trip_verdicts SET verdict = verdict WHERE trip_id = $1`, [
          triggerTrip,
        ]);
        const downTriggerRow = await client.query<{
          reason: string;
          attempts: number;
          last_error: string | null;
          requested_at: Date;
          next_attempt_at: Date;
        }>(
          `SELECT reason, attempts, last_error, requested_at, next_attempt_at
             FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
          [triggerSegment],
        );
        expect(downTriggerRow.rows[0]).toMatchObject({
          reason: 'veredicto',
          attempts: 0,
          last_error: null,
        });
        expect(new Date(downTriggerRow.rows[0]!.requested_at).getTime()).toBe(
          new Date(downTriggerRow.rows[0]!.next_attempt_at).getTime(),
        );

        await client.query(upSql);
        const upColumns = await client.query<{ column_name: string }>(
          `SELECT column_name
             FROM information_schema.columns
            WHERE table_name IN ('fuel_gap_estimates', 'fuel_segment_recalc_requests')
              AND column_name IN ('routing_version', 'dead_lettered_at', 'terminal_reason')`,
        );
        expect(upColumns.rows.map((row) => row.column_name).sort()).toEqual([
          'dead_lettered_at',
          'routing_version',
          'terminal_reason',
        ]);
        const upBackfill = await client.query<{ routing_version: string }>(
          `SELECT routing_version
             FROM fuel_gap_estimates
            WHERE from_point_id = $1 AND to_point_id = $2`,
          [fromId, toId],
        );
        expect(upBackfill.rows).toEqual([{ routing_version: 'v1' }]);
        const upPk = await client.query<{ definition: string }>(
          `SELECT pg_get_constraintdef(oid) AS definition
             FROM pg_constraint
            WHERE conrelid = 'fuel_gap_estimates'::regclass AND contype = 'p'`,
        );
        expect(upPk.rows[0]!.definition).toContain('routing_version');
        const upTrigger = await client.query<{ definition: string }>(
          `SELECT pg_get_functiondef('trip_verdicts_fuel_enqueue()'::regprocedure) AS definition`,
        );
        expect(upTrigger.rows[0]!.definition).toContain('dead_lettered_at');
        await client.query('ROLLBACK');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    });

    it('agrupa la telemetría de varios viajes candidatos en una consulta sin cambiar distancias ni cortes', async () => {
      const unitId = await makeUnit('R-GRP');
      const base = futureBase(20);
      const segmentId = await insertPastLoadsAndSegment({
        unitId,
        openedAt: at(base, 0),
        closedAt: at(base, 130),
        liters: '20.00',
      });
      const trip1 = await insertTrip({
        unitId,
        startedAt: at(base, 40),
        closedAt: at(base, 100),
      });
      await insertVerdict(trip1, 'completo');
      await addPoint(unitId, at(base, 40), 21.1);
      await addPoint(unitId, at(base, 70), 21.11);
      await addPoint(unitId, at(base, 100), 21.12);
      const trip2 = await insertTrip({
        unitId,
        startedAt: at(base, -20),
        closedAt: at(base, 20),
      });
      await insertVerdict(trip2, 'completo');
      await addPoint(unitId, at(base, -20), 20.0);
      await addPoint(unitId, at(base, 0), 21.0);
      await addPoint(unitId, at(base, 20), 21.05);

      const querySpy = vi.spyOn(pool, 'query');
      let res;
      let executedSql: unknown[] = [];
      try {
        res = await reconcile({ segmentIds: [segmentId], includeFreeze: false });
        executedSql = querySpy.mock.calls.map((call) => call[0]);
      } finally {
        querySpy.mockRestore();
      }
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()).toMatchObject({ recalculated: 1, failed: 0 });
      expect(
        executedSql.filter(
          (sql) => typeof sql === 'string' && sql.includes('WITH trip_windows'),
        ),
      ).toHaveLength(1);

      const expectedTrip1Distance = Math.round(
        haversineMeters({ lat: 21.1, lng: -101.62 }, { lat: 21.11, lng: -101.62 }) +
          haversineMeters({ lat: 21.11, lng: -101.62 }, { lat: 21.12, lng: -101.62 }),
      );
      const expectedTrip2Distance = Math.round(
        haversineMeters({ lat: 21.0, lng: -101.62 }, { lat: 21.05, lng: -101.62 }),
      );
      expect(expectedTrip1Distance).not.toBe(expectedTrip2Distance);
      const detail = await getSegmentDetail(segmentId);
      expect(detail.trips).toHaveLength(2);
      const byTrip = new Map(detail.trips.map((trip) => [trip.tripId, trip]));
      expect(byTrip.get(trip1)).toMatchObject({
        portion: 'completa',
        distanceObservedM: expectedTrip1Distance,
        distanceM: expectedTrip1Distance,
      });
      expect(byTrip.get(trip2)).toMatchObject({
        portion: 'despues_de_apertura',
        distanceObservedM: expectedTrip2Distance,
        distanceM: expectedTrip2Distance,
      });
      expect(detail.segment.distanceM).toBe(expectedTrip1Distance + expectedTrip2Distance);
    });
  },
);
