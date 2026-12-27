import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import type {
  MonthlyReportView,
  MonthlyUnitView,
  MonthlyUnitSummary,
} from '@geokontrol/core';
import {
  addMonthsToMonth,
  currentMonthLocal,
  lastDayOfMonth,
  previousMonth,
} from '@geokontrol/analysis';
import {
  TEST_DB_URL,
  cookieFor,
  createIntegrationEnvironment,
  createSessionUser,
  type IntegrationEnvironment,
} from '../support/index.js';

const TZ = 'America/Mexico_City';
const INTERNAL_TOKEN = 'itest-internal-token';

interface StopSpec {
  diffSeconds?: number;
  orders?: number;
  hasEta?: boolean;
  hasArrival?: boolean;
}

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration suite - E06-S2 desvío, diferencia esperada y arribo',
  () => {
    let env!: IntegrationEnvironment;
    let pool: Pool;
    let app: FastifyInstance;
    let ownerId: string;
    let supervisorId: string;
    let ownerCookie: ReturnType<typeof cookieFor>;
    let supervisorCookie: ReturnType<typeof cookieFor>;
    let operatorId: string;
    let u01: string;
    let u02: string;
    let u03: string;
    let u04: string;
    let month!: string;
    let previous!: string;
    let lastYear!: string;
    let currentMonth!: string;
    let tripCounter = 0;
    let uuidCounter = 1;
    let osrmCalls = 0;
    let u01TripId = '';
    let u01LoadTripId = '';

    function nextUuid(): string {
      const value = uuidCounter;
      uuidCounter += 1;
      return `01950000-0000-7000-8000-${String(value).padStart(12, '0')}`;
    }

    function midDate(m: string, day = 15): string {
      const safeDay = Math.min(day, Number(lastDayOfMonth(m).slice(-2)));
      return `${m}-${String(safeDay).padStart(2, '0')}`;
    }

    function atDay(m: string, day: number, hours = 18): string {
      return `${midDate(m, day)}T${String(hours).padStart(2, '0')}:00:00.000Z`;
    }

    function makeStop(date: string, spec: StopSpec = {}): Record<string, unknown> {
      const hasEta = spec.hasEta ?? true;
      const hasArrival = spec.hasArrival ?? true;
      const diffSeconds =
        hasEta && hasArrival ? (spec.diffSeconds ?? 300) : null;
      const orders = spec.orders ?? 0;
      return {
        tripStopId: nextUuid(),
        sequence: 1,
        stopType: 'entrega',
        label: 'Cliente',
        lat: 21,
        lng: -101,
        etaAt: hasEta ? `${date}T16:00:00.000Z` : null,
        arrivedAt: hasArrival ? `${date}T16:05:00.000Z` : null,
        arrivalDiffSeconds: diffSeconds,
        arrivalDiffMinutes:
          diffSeconds === null ? null : Math.round(diffSeconds / 60),
        hasEta,
        hasArrival,
        complete: hasEta && hasArrival,
        comparable: hasEta && hasArrival,
        reasons: [],
        orders: Array.from({ length: orders }, (_, index) => ({
          orderId: nextUuid(),
          erpFolio: `ERP-${index + 1}`,
          status: 'asignado',
          deliveryEvent: null,
          evidenceReference: null,
        })),
      };
    }

    async function createUnit(code: string, reference: string): Promise<string> {
      const res = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate, is_active, created_by, updated_by)
         VALUES ($1, $2, true, $3, $3) RETURNING id`,
        [code, `${code}-PL`, ownerId],
      );
      const unitId = res.rows[0]!.id;
      await pool.query(
        `UPDATE units
            SET fuel_reference_l100km = $2,
                fuel_reference_updated_by = $3,
                fuel_reference_updated_at = now()
          WHERE id = $1`,
        [unitId, reference, ownerId],
      );
      return unitId;
    }

    async function insertTrip(options: {
      unitId: string;
      operationalDate: string;
      stops: Record<string, unknown>[];
      loadOnly: boolean;
    }): Promise<string> {
      tripCounter += 1;
      const res = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, closed_at,
           close_source, created_by, updated_by
         )
         VALUES ($1::date, $2, $3, $4, 'cerrado', $5, $6, $5, $7, 'manual', $8, $8)
         RETURNING id`,
        [
          options.operationalDate,
          tripCounter,
          options.unitId,
          operatorId,
          `${options.operationalDate}T14:00:00.000Z`,
          `${options.operationalDate}T22:00:00.000Z`,
          `${options.operationalDate}T22:20:00.000Z`,
          supervisorId,
        ],
      );
      const tripId = res.rows[0]!.id;
      if (!options.loadOnly) {
        for (let index = 0; index < options.stops.length; index += 1) {
          const stop = options.stops[index]!;
          await pool.query(
            `INSERT INTO trip_stops (trip_id, sequence, stop_type, label, lat, lng)
             VALUES ($1, $2, 'entrega', $3, $4, $5)`,
            [
              tripId,
              index + 1,
              String(stop.label ?? 'Cliente'),
              Number(stop.lat ?? 21),
              Number(stop.lng ?? -101),
            ],
          );
        }
      }
      return tripId;
    }

    function summaryContent(options: {
      tripId: string;
      unitId: string;
      operationalDate: string;
      sustainedExits: number;
      distanceOutsideM: number;
      timeOutsideSeconds: number;
      totalDiffSeconds: number;
      stops: Record<string, unknown>[];
    }): Record<string, unknown> {
      return {
        tripId: options.tripId,
        unitId: options.unitId,
        operationalDate: options.operationalDate,
        routeVersion: 1,
        routeVersionId: '01950000-0000-7000-8000-000000000501',
        computedAt: atDay(options.operationalDate.slice(0, 7), 16),
        calculatorVersion: 2,
        verdict: {
          verdict: 'completo',
          comparable: true,
          coverageRatio: 1,
          threshold: 0.8,
          ruleVersion: 1,
          evaluatedAt: atDay(options.operationalDate.slice(0, 7), 16),
          frozenAt: atDay(options.operationalDate.slice(0, 7), 17),
          excludedBy: null,
          excludedByName: null,
          excludedAt: null,
          exclusionReason: null,
          reasons: [],
        },
        time: {
          plannedDepartureAt: `${options.operationalDate}T14:00:00.000Z`,
          plannedReturnAt: `${options.operationalDate}T22:00:00.000Z`,
          startedAt: `${options.operationalDate}T14:10:00.000Z`,
          closedAt: `${options.operationalDate}T22:20:00.000Z`,
          plannedDurationSeconds: 28800,
          actualDurationSeconds: 29400,
          departureDiffSeconds: 600,
          departureDiffMinutes: 10,
          returnDiffSeconds: 1200,
          returnDiffMinutes: 20,
          totalDiffSeconds: options.totalDiffSeconds,
          totalDiffMinutes: Math.round(options.totalDiffSeconds / 60),
          complete: true,
          comparable: true,
          reasons: [],
        },
        stops: options.stops,
        specialStops: [],
        corridor: {
          routeVersion: 1,
          routeVersionId: '01950000-0000-7000-8000-000000000501',
          corridorWidthM: 500,
          hysteresis: { points: 2, minutes: 5, minPreferredValidPoints: 2 },
          pointCounts: { total: 10, preferredValid: 8, invalid: 1, phone: 1, localizador: 9 },
          deviation: {
            complete: true,
            comparable: true,
            sustainedExits: options.sustainedExits,
            distanceOutsideM: options.distanceOutsideM,
            timeOutsideSeconds: options.timeOutsideSeconds,
            timeOutsideMinutes: Math.round(options.timeOutsideSeconds / 60),
            maxDistanceOutsideM: options.distanceOutsideM,
            segments: [],
            reasons: [],
          },
        },
        freeze: {
          time: { state: 'firme', frozenAt: atDay(options.operationalDate.slice(0, 7), 17) },
          corridor: { state: 'firme', frozenAt: atDay(options.operationalDate.slice(0, 7), 17) },
          verdict: { state: 'firme', frozenAt: atDay(options.operationalDate.slice(0, 7), 17) },
          fuel: { state: 'firme', frozenAt: atDay(options.operationalDate.slice(0, 7), 17) },
        },
        reasons: [],
        inputs: {
          routeVersionId: '01950000-0000-7000-8000-000000000501',
          tripStopIds: options.stops.map((stop) => String(stop.tripStopId)),
          orderIds: options.stops.flatMap((stop) =>
            (stop.orders as Array<{ orderId: string }>).map((order) => order.orderId),
          ),
          fuelSegmentIds: [],
        },
      };
    }

    async function seedTrip(options: {
      unitId: string;
      operationalDate: string;
      sustainedExits?: number;
      distanceOutsideM?: number;
      timeOutsideSeconds?: number;
      totalDiffSeconds?: number;
      stops?: StopSpec[];
      loadOnly?: boolean;
      liters?: string;
      costMxn?: string;
      distanceM?: number;
      reference?: string;
    }): Promise<string> {
      const loadOnly = options.loadOnly ?? false;
      const stopSpecs = loadOnly ? [] : (options.stops ?? [{}]);
      const stops = stopSpecs.map((spec) => makeStop(options.operationalDate, spec));
      const tripId = await insertTrip({
        unitId: options.unitId,
        operationalDate: options.operationalDate,
        stops,
        loadOnly,
      });
      await pool.query(
        `INSERT INTO trip_verdicts (
           trip_id, verdict, coverage_ratio, threshold, rule_version, evidence,
           evaluated_at, frozen_at, excluded_by, exclusion_reason
         )
         VALUES ($1, 'completo', 1, 0.8, 1, '{}'::jsonb, now(), $2, NULL, NULL)`,
        [tripId, atDay(options.operationalDate.slice(0, 7), 18)],
      );
      const content = summaryContent({
        tripId,
        unitId: options.unitId,
        operationalDate: options.operationalDate,
        sustainedExits: options.sustainedExits ?? 0,
        distanceOutsideM: options.distanceOutsideM ?? 0,
        timeOutsideSeconds: options.timeOutsideSeconds ?? 0,
        totalDiffSeconds: options.totalDiffSeconds ?? 0,
        stops,
      });
      const liters = options.liters ?? '30.00';
      const costMxn = options.costMxn ?? '600.00';
      await pool.query(
        `INSERT INTO analysis_trip_summaries (
           trip_id, status, requested_at, requested_reason, request_version,
           calculated_at, next_attempt_at, calculator_version,
           content_frozen_at, fuel_frozen_at, content, fuel
         )
         VALUES ($1, 'listo', now(), 'cierre', 1, now(), now(), 2, $2, $2, $3::jsonb, $4::jsonb)
         ON CONFLICT (trip_id) DO UPDATE SET
           status = 'listo',
           calculated_at = now(),
           calculator_version = 2,
           content_frozen_at = $2,
           fuel_frozen_at = $2,
           content = $3::jsonb,
           fuel = $4::jsonb`,
        [
          tripId,
          atDay(options.operationalDate.slice(0, 7), 18),
          JSON.stringify(content),
          JSON.stringify({
            status: 'con_atribucion',
            attributionKind: 'reparto_del_tramo',
            complete: true,
            comparable: true,
            items: [],
            totals: { liters, costMxn },
            openSegment: null,
            frozenAt: atDay(options.operationalDate.slice(0, 7), 18),
            isFrozen: true,
            reasons: [],
          }),
        ],
      );
      const distanceM = options.distanceM ?? 400_000;
      const openLoad = await pool.query<{ id: string }>(
        `INSERT INTO fuel_loads (
           unit_id, occurred_at, captured_at, captured_by, liters, cost_mxn, is_full
         ) VALUES ($1, $2, $2, $3, $4, $5, true) RETURNING id`,
        [
          options.unitId,
          atDay(options.operationalDate.slice(0, 7), 5),
          supervisorId,
          liters,
          costMxn,
        ],
      );
      const closeLoad = await pool.query<{ id: string }>(
        `INSERT INTO fuel_loads (
           unit_id, occurred_at, captured_at, captured_by, liters, cost_mxn, is_full
         ) VALUES ($1, $2, $2, $3, $4, $5, true) RETURNING id`,
        [
          options.unitId,
          atDay(options.operationalDate.slice(0, 7), 17),
          supervisorId,
          liters,
          costMxn,
        ],
      );
      const segment = await pool.query<{ id: string }>(
        `INSERT INTO fuel_segments (
           unit_id, opened_by_load_id, closed_by_load_id, opened_at, closed_at,
           status, liters, cost_mxn, observed_distance_m, estimated_distance_m,
           distance_m, completeness, incomplete_reasons, calculated_at
         )
         VALUES ($1, $2, $3, $4, $5, 'cerrado', $6, $7, $8, 0, $8, 'completo', '[]'::jsonb, $5)
         RETURNING id`,
        [
          options.unitId,
          openLoad.rows[0]!.id,
          closeLoad.rows[0]!.id,
          atDay(options.operationalDate.slice(0, 7), 5),
          atDay(options.operationalDate.slice(0, 7), 17),
          liters,
          costMxn,
          distanceM,
        ],
      );
      const segmentId = segment.rows[0]!.id;
      await pool.query(
        `INSERT INTO fuel_segment_trips (
           segment_id, trip_id, portion, distance_observed_m, distance_estimated_m,
           distance_m, verdict, share_ratio, liters_attributed, cost_mxn_attributed,
           attribution_kind, calculated_at
         )
         VALUES ($1, $2, 'completa', $3, 0, $3, 'completo', '1.00000000', $4, $5,
                 'reparto_del_tramo', $6)`,
        [
          segmentId,
          tripId,
          distanceM,
          liters,
          costMxn,
          atDay(options.operationalDate.slice(0, 7), 17),
        ],
      );
      await pool.query(
        `INSERT INTO fuel_segment_comparisons (
           segment_id, version, evaluated_at, reference_l100km,
           consumption_l100km, deviation_pct, is_complete, incomplete_reasons, is_current
         )
         VALUES ($1, 1, $2, $3, '7.5000', '-7.41', true, '[]'::jsonb, true)`,
        [segmentId, atDay(options.operationalDate.slice(0, 7), 17), options.reference ?? '8.10'],
      );
      return tripId;
    }

    async function sourceChecksums(): Promise<Record<string, string>> {
      const tables = [
        'trips',
        'trip_stops',
        'trip_verdicts',
        'analysis_trip_summaries',
        'telemetry_points',
        'trip_planned_routes',
        'fuel_loads',
        'fuel_segments',
        'fuel_segment_trips',
        'fuel_segment_comparisons',
        'units',
        'device_links',
        'devices',
      ];
      const result: Record<string, string> = {};
      for (const table of tables) {
        const res = await pool.query<{ hash: string }>(
          `SELECT md5(coalesce(string_agg(row_to_json(x)::text, '|' ORDER BY row_to_json(x)::text), '')) AS hash
             FROM ${table} x`,
        );
        result[table] = res.rows[0]!.hash;
      }
      return result;
    }

    beforeAll(async () => {
      env = await createIntegrationEnvironment();
      pool = env.pool;
      app = env.app;
      env.osrmMockHandler = async () => {
        osrmCalls += 1;
        return new Response(
          JSON.stringify({
            code: 'Ok',
            routes: [{ duration: 1800, distance: 15_200 }],
            waypoints: [{ distance: 8 }, { distance: 35 }],
          }),
          { status: 200 },
        );
      };

      const owner = await createSessionUser(pool, {
        username: 'e06s2.dueno',
        fullName: 'Dueño E06 S2',
        role: 'dueno',
        password: 'E06Password123!',
      });
      ownerId = owner.userId;
      ownerCookie = cookieFor(owner.cookie);
      const supervisor = await createSessionUser(pool, {
        username: 'e06s2.supervisor',
        fullName: 'Supervisora E06 S2',
        role: 'supervisor',
        password: 'E06Password123!',
      });
      supervisorId = supervisor.userId;
      supervisorCookie = cookieFor(supervisor.cookie);

      await pool.query(
        `INSERT INTO company_settings (id, verdict_reconciliation_hours, monthly_min_comparable_trips, monthly_min_comparable_km)
         VALUES (1, 72, 3, 100.0)
         ON CONFLICT (id) DO UPDATE SET
           verdict_reconciliation_hours = 72,
           monthly_min_comparable_trips = 3,
           monthly_min_comparable_km = 100.0`,
      );
      operatorId = (
        await pool.query<{ id: string }>(
          `INSERT INTO operators (full_name, created_by, updated_by)
           VALUES ('Operador E06 S2', $1, $1) RETURNING id`,
          [supervisorId],
        )
      ).rows[0]!.id;

      currentMonth = currentMonthLocal(new Date(), TZ);
      month = previousMonth(currentMonth);
      previous = previousMonth(month);
      lastYear = addMonthsToMonth(month, -12);

      u01 = await createUnit('U-01', '8.10');
      u02 = await createUnit('U-02', '8.00');
      u03 = await createUnit('U-03', '8.00');
      u04 = await createUnit('U-04', '8.00');

      // U-01: mes anterior y año anterior con ceros válidos y valores base.
      await seedTrip({
        unitId: u01,
        operationalDate: midDate(previous, 10),
        totalDiffSeconds: 300,
        stops: [{ diffSeconds: 120, orders: 1 }],
        liters: '32.00',
        costMxn: '640.00',
        reference: '8.00',
      });
      await seedTrip({
        unitId: u01,
        operationalDate: midDate(lastYear, 10),
        totalDiffSeconds: 300,
        stops: [{ diffSeconds: 120, orders: 1 }],
        liters: '32.00',
        costMxn: '640.00',
        reference: '8.00',
      });
      // U-01 mes objetivo: un viaje con desvío/tiempo/arribo y un viaje solo de carga.
      u01TripId = await seedTrip({
        unitId: u01,
        operationalDate: midDate(month, 10),
        sustainedExits: 1,
        distanceOutsideM: 1200,
        timeOutsideSeconds: 240,
        totalDiffSeconds: 900,
        stops: [
          { diffSeconds: 300, orders: 2 },
          { diffSeconds: 300, orders: 1 },
        ],
        liters: '30.00',
        costMxn: '600.00',
      });
      u01LoadTripId = await seedTrip({
        unitId: u01,
        operationalDate: midDate(month, 11),
        totalDiffSeconds: -180,
        loadOnly: true,
        liters: '10.00',
        costMxn: '200.00',
      });

      // U-02: arribo incompleto (una parada sin ETA).
      await seedTrip({
        unitId: u02,
        operationalDate: midDate(previous, 10),
        totalDiffSeconds: 300,
        stops: [{ diffSeconds: 120, orders: 1 }],
      });
      await seedTrip({
        unitId: u02,
        operationalDate: midDate(month, 10),
        totalDiffSeconds: 900,
        stops: [
          { diffSeconds: 300, orders: 1 },
          { hasEta: false, hasArrival: true, orders: 0 },
        ],
      });

      // U-03: solo viajes de solo carga en el mes.
      await seedTrip({
        unitId: u03,
        operationalDate: midDate(previous, 10),
        totalDiffSeconds: 300,
        stops: [{ diffSeconds: 120, orders: 1 }],
      });
      await seedTrip({
        unitId: u03,
        operationalDate: midDate(month, 10),
        totalDiffSeconds: 120,
        loadOnly: true,
      });

      // U-04: ceros válidos completos en desvío, tiempo y arribo.
      await seedTrip({
        unitId: u04,
        operationalDate: midDate(previous, 10),
        totalDiffSeconds: 0,
        stops: [{ diffSeconds: 0, orders: 1 }],
      });
      await seedTrip({
        unitId: u04,
        operationalDate: midDate(month, 10),
        totalDiffSeconds: 0,
        stops: [{ diffSeconds: 0, orders: 1 }],
      });
    }, 120_000);

    afterAll(async () => {
      await env?.close();
    }, 30_000);

    async function reconcile(body: Record<string, unknown>) {
      return app.inject({
        method: 'POST',
        url: '/api/v1/internal/analysis/monthly/reconcile',
        headers: { 'x-internal-token': INTERNAL_TOKEN },
        payload: body,
      });
    }

    it('closes base months and target month in order without touching sources or OSRM', async () => {
      const before = await sourceChecksums();

      for (const period of [lastYear, previous, month]) {
        const res = await reconcile({ periodMonths: [period] });
        expect(res.statusCode).toBe(200);
        expect(res.json()).toMatchObject({ closed: 1, failed: 0 });
      }

      const reportRes = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly?month=${month}`,
        cookies: ownerCookie,
      });
      expect(reportRes.statusCode).toBe(200);
      const reportView = reportRes.json() as MonthlyReportView;
      expect(reportView.report).not.toBeNull();
      const units = reportView.report!.units;
      const byCode = (code: string): MonthlyUnitSummary =>
        units.find((unit) => unit.code === code)!;

      const unit01 = byCode('U-01');
      expect(unit01.comparabilityState).toBe('comparable');
      expect(unit01.deviation).toMatchObject({
        sustainedExitsTotal: 1,
        distanceOutsideMTotal: 1200,
        timeOutsideSecondsTotal: 240,
        timeOutsideMinutesTotal: 4,
        averageSustainedExits: 0.5,
        averageDistanceOutsideM: 600,
        averageTimeOutsideMinutes: 2,
        measuredTrips: 2,
        complete: true,
        comparable: true,
      });
      expect(unit01.deviation.comparisons.previousMonth).toMatchObject({
        status: 'comparable',
        current: { sustainedExits: 1, distanceOutsideM: 1200, timeOutsideMinutes: 4 },
        basis: { sustainedExits: 0, distanceOutsideM: 0, timeOutsideMinutes: 0 },
        delta: { sustainedExits: 1, distanceOutsideM: 1200, timeOutsideMinutes: 4 },
      });
      expect(unit01.deviation.comparisons.sameMonthLastYear.status).toBe('comparable');
      expect(unit01.expectedTime).toMatchObject({
        totalDiffSeconds: 720,
        totalDiffMinutes: 12,
        averageDiffMinutes: 6,
        measuredTrips: 2,
        complete: true,
        comparable: true,
      });
      expect(unit01.expectedTime.comparisons.previousMonth).toMatchObject({
        status: 'comparable',
        currentAverageDiffMinutes: 6,
        basisAverageDiffMinutes: 5,
        deltaAverageDiffMinutes: 1,
        currentTotalDiffMinutes: 12,
        basisTotalDiffMinutes: 5,
        deltaTotalDiffMinutes: 7,
      });
      expect(unit01.expectedTime.comparisons.sameMonthLastYear.status).toBe('comparable');
      expect(unit01.arrival).toMatchObject({
        measuredStops: 2,
        measuredOrders: 3,
        totalStops: 2,
        excludedStops: 0,
        arrivalDiffSecondsTotal: 600,
        arrivalDiffMinutesTotal: 10,
        averageArrivalDiffMinutes: 5,
        loadOnlyTrips: 1,
        complete: true,
        comparable: true,
      });
      expect(unit01.arrival.comparisons.previousMonth).toMatchObject({
        status: 'comparable',
        currentAverageArrivalDiffMinutes: 5,
        basisAverageArrivalDiffMinutes: 2,
        deltaAverageArrivalDiffMinutes: 3,
        currentMeasuredStops: 2,
        basisMeasuredStops: 1,
      });
      expect(unit01.arrival.comparisons.sameMonthLastYear.status).toBe('comparable');

      const unit02 = byCode('U-02');
      expect(unit02.arrival).toMatchObject({
        measuredStops: 1,
        measuredOrders: 1,
        totalStops: 2,
        excludedStops: 1,
        complete: false,
        comparable: false,
      });
      expect(unit02.arrival.reasons.some((reason) => reason.code === 'arribo_incompleto')).toBe(
        true,
      );
      expect(unit02.arrival.comparisons.previousMonth).toMatchObject({
        status: 'no_comparable',
        reason: 'metrica_incompleta',
        deltaAverageArrivalDiffMinutes: null,
      });
      expect(unit02.arrival.comparisons.sameMonthLastYear).toMatchObject({
        status: 'no_comparable',
        reason: 'sin_datos_suficientes',
      });
      expect(unit02.deviation.complete).toBe(true);
      expect(unit02.expectedTime.complete).toBe(true);

      const unit03 = byCode('U-03');
      expect(unit03.arrival).toMatchObject({
        measuredStops: 0,
        measuredOrders: 0,
        totalStops: 0,
        loadOnlyTrips: 1,
        complete: false,
        comparable: false,
      });
      expect(
        unit03.arrival.reasons.some((reason) => reason.code === 'sin_paradas_de_entrega'),
      ).toBe(true);
      expect(unit03.arrival.comparisons.previousMonth).toMatchObject({
        status: 'no_comparable',
        reason: 'sin_paradas_de_entrega',
        deltaAverageArrivalDiffMinutes: null,
      });
      expect(unit03.deviation).toMatchObject({
        complete: true,
        comparable: true,
        measuredTrips: 1,
      });
      expect(unit03.expectedTime).toMatchObject({
        totalDiffMinutes: 2,
        averageDiffMinutes: 2,
        complete: true,
        comparable: true,
      });

      const unit04 = byCode('U-04');
      expect(unit04.deviation).toMatchObject({
        sustainedExitsTotal: 0,
        distanceOutsideMTotal: 0,
        timeOutsideSecondsTotal: 0,
        timeOutsideMinutesTotal: 0,
        complete: true,
        comparable: true,
      });
      expect(unit04.expectedTime).toMatchObject({
        totalDiffSeconds: 0,
        totalDiffMinutes: 0,
        averageDiffMinutes: 0,
        complete: true,
        comparable: true,
      });
      expect(unit04.arrival).toMatchObject({
        measuredStops: 1,
        measuredOrders: 1,
        arrivalDiffMinutesTotal: 0,
        averageArrivalDiffMinutes: 0,
        complete: true,
        comparable: true,
      });
      expect(unit04.deviation.comparisons.previousMonth).toMatchObject({
        status: 'comparable',
        delta: { sustainedExits: 0, distanceOutsideM: 0, timeOutsideMinutes: 0 },
      });
      expect(unit04.expectedTime.comparisons.previousMonth).toMatchObject({
        status: 'comparable',
        deltaAverageDiffMinutes: 0,
        deltaTotalDiffMinutes: 0,
      });
      expect(unit04.arrival.comparisons.previousMonth).toMatchObject({
        status: 'comparable',
        deltaAverageArrivalDiffMinutes: 0,
      });

      const unitRes = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly/units/${u01}?month=${month}`,
        cookies: supervisorCookie,
      });
      expect(unitRes.statusCode).toBe(200);
      const unitView = unitRes.json() as MonthlyUnitView;
      expect(unitView.unitReport).not.toBeNull();
      const unitReport = unitView.unitReport!;
      expect(unitReport.deviation.comparisons.previousMonth.status).toBe('comparable');
      expect(unitReport.arrival.measuredOrders).toBe(3);
      expect(unitReport.trips).toHaveLength(2);
      const mainTrip = unitReport.trips.find((trip) => trip.tripId === u01TripId)!;
      expect(mainTrip.isLoadOnly).toBe(false);
      expect(mainTrip.fuel.attributionKind).toBe('reparto_del_tramo');
      expect(mainTrip.fuel.totals).toEqual({ liters: '30.00', costMxn: '600.00' });
      expect(mainTrip.metrics.corridor).toMatchObject({
        sustainedExits: 1,
        distanceOutsideM: 1200,
        timeOutsideSeconds: 240,
        complete: true,
      });
      expect(mainTrip.metrics.expectedTime).toEqual({
        totalDiffSeconds: 900,
        totalDiffMinutes: 15,
        complete: true,
      });
      expect(mainTrip.metrics.arrival).toMatchObject({
        measuredStops: 2,
        totalStops: 2,
        measuredOrders: 3,
        totalOrders: 3,
        arrivalDiffSecondsTotal: 600,
        arrivalDiffMinutesTotal: 10,
        complete: true,
      });
      const loadTrip = unitReport.trips.find((trip) => trip.tripId === u01LoadTripId)!;
      expect(loadTrip.isLoadOnly).toBe(true);
      expect(loadTrip.metrics.arrival).toMatchObject({
        measuredStops: 0,
        totalStops: 0,
        measuredOrders: 0,
        totalOrders: 0,
        arrivalDiffSecondsTotal: null,
        arrivalDiffMinutesTotal: null,
        complete: true,
      });

      // Enlace de origen: E08 lista y abre la ficha del viaje de un mes anterior
      // fuera de la ventana inicial de siete días, sin recalcular.
      const from = midDate(month, 10);
      const listRes = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips?unitId=${u01}&from=${from}&to=${from}`,
        cookies: supervisorCookie,
      });
      expect(listRes.statusCode).toBe(200);
      const listBody = listRes.json() as { items: Array<{ id: string }> };
      expect(listBody.items.some((item) => item.id === u01TripId)).toBe(true);

      const detailRes = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips/${u01TripId}`,
        cookies: supervisorCookie,
      });
      expect(detailRes.statusCode).toBe(200);
      const detailBody = detailRes.json() as { id: string };
      expect(detailBody.id).toBe(u01TripId);

      const after = await sourceChecksums();
      expect(after).toEqual(before);
      expect(osrmCalls).toBe(0);
    });
  },
);
