import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  ERROR_CODES,
  type DecisionDetail,
  type DecisionListResponse,
  type QuarterlyDecisionsResponse,
} from '@geokontrol/core';
import {
  addMonthsToMonth,
  currentMonthLocal,
  previousMonth,
  quarterBounds,
  quarterOfMonth,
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

interface UnitSpec {
  state: 'comparable' | 'sin_referencia' | 'sin_datos_suficientes';
  sampleStatus: 'suficiente' | 'sin_datos';
  referenceL100km: string | null;
  consumptionL100km: string | null;
  deviationM: number;
  timeAvg: number;
  arrivalAvg: number;
}

interface MonthSpec {
  fleet: { consumption: number; deviationM: number; timeAvg: number; arrivalAvg: number };
  u1: UnitSpec;
  u2: UnitSpec;
}

function comparableSpec(
  consumptionL100km: number,
  deviationM: number,
  timeAvg: number,
  arrivalAvg: number,
): UnitSpec {
  return {
    state: 'comparable',
    sampleStatus: 'suficiente',
    referenceL100km: '8.00',
    consumptionL100km: consumptionL100km.toFixed(4),
    deviationM,
    timeAvg,
    arrivalAvg,
  };
}

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration suite - E06-S4 decisiones de gerencia y medición trimestral',
  () => {
    let env!: IntegrationEnvironment;
    let pool!: Pool;
    let app!: FastifyInstance;
    let ownerId!: string;
    let ownerCookie!: ReturnType<typeof cookieFor>;
    let supervisorCookie!: ReturnType<typeof cookieFor>;
    let vendorCookie!: ReturnType<typeof cookieFor>;
    let adminCookie!: ReturnType<typeof cookieFor>;
    let u1!: string;
    let u2!: string;

    let targetQuarterStart!: string;
    let targetYear!: number;
    let targetQuarter!: number;
    let mBefore!: string;
    let m0!: string;
    let m1!: string;
    let m2!: string;
    let m3!: string;
    let m4!: string;
    let mPending!: string;
    let reportIds = new Map<string, string>();

    const decisionIds: Record<string, string> = {};
    let operationalDigestBefore = '';
    let reportsDigestBefore = '';

    function atNoon(month: string): string {
      return `${month}-15T18:00:00.000Z`;
    }

    async function tableDigest(table: string): Promise<string> {
      const res = await pool.query<{ count: string; hash: string }>(
        `SELECT count(*)::text AS count,
                coalesce(md5(string_agg(row_to_json(x)::text, '|' ORDER BY row_to_json(x)::text)), '') AS hash
           FROM (SELECT * FROM ${table}) x`,
      );
      return `${res.rows[0]!.count}:${res.rows[0]!.hash}`;
    }

    async function operationalDigests(): Promise<string> {
      const tables = [
        'trips',
        'trip_verdicts',
        'analysis_trip_summaries',
        'telemetry_points',
        'fuel_segments',
        'fuel_segment_trips',
        'fuel_segment_comparisons',
        'units',
      ];
      const parts: string[] = [];
      for (const table of tables) parts.push(`${table}=${await tableDigest(table)}`);
      return parts.join(';');
    }

    async function reportDigests(): Promise<string> {
      const tables = [
        'analysis_monthly_reports',
        'analysis_monthly_unit_reports',
        'analysis_monthly_report_trips',
        'analysis_monthly_report_segments',
      ];
      const parts: string[] = [];
      for (const table of tables) parts.push(`${table}=${await tableDigest(table)}`);
      return parts.join(';');
    }

    function unitBlocks(spec: UnitSpec) {
      if (spec.state === 'sin_datos_suficientes') {
        return {
          consumption: {
            consumptionL100km: null,
            consumptionKmPerL: null,
            deviationPct: null,
            deviationDirection: null,
            complete: false,
            comparable: false,
            reasons: [{ code: 'sin_datos_suficientes', detail: null }],
          },
          deviation: {
            sustainedExitsTotal: 0,
            distanceOutsideMTotal: 0,
            timeOutsideSecondsTotal: 0,
            timeOutsideMinutesTotal: 0,
            measuredTrips: 0,
            complete: false,
            comparable: false,
            reasons: [{ code: 'sin_datos_suficientes', detail: null }],
          },
          expectedTime: {
            totalDiffSeconds: 0,
            totalDiffMinutes: 0,
            averageDiffMinutes: 0,
            measuredTrips: 0,
            complete: false,
            comparable: false,
            reasons: [{ code: 'sin_datos_suficientes', detail: null }],
          },
          arrival: {
            measuredStops: 0,
            measuredOrders: 0,
            totalStops: 0,
            excludedStops: 0,
            arrivalDiffSecondsTotal: 0,
            arrivalDiffMinutesTotal: 0,
            averageArrivalDiffMinutes: null,
            loadOnlyTrips: 0,
            complete: false,
            comparable: false,
            reasons: [{ code: 'sin_datos_suficientes', detail: null }],
          },
        };
      }
      const hasRef = spec.state === 'comparable' && spec.referenceL100km !== null;
      const consumptionValue = spec.consumptionL100km;
      const kmPerL =
        consumptionValue === null ? null : (100 / Number(consumptionValue)).toFixed(4);
      return {
        consumption: {
          consumptionL100km: consumptionValue,
          consumptionKmPerL: kmPerL,
          deviationPct: hasRef ? '0.00' : null,
          deviationDirection: hasRef ? 'igual' : null,
          complete: consumptionValue !== null,
          comparable: hasRef,
          reasons: hasRef ? [] : [{ code: 'sin_referencia', detail: null }],
        },
        deviation: {
          sustainedExitsTotal: spec.state === 'comparable' ? 1 : 0,
          distanceOutsideMTotal: spec.deviationM,
          timeOutsideSecondsTotal: spec.deviationM > 0 ? 600 : 0,
          timeOutsideMinutesTotal: spec.deviationM > 0 ? 10 : 0,
          measuredTrips: 4,
          complete: true,
          comparable: true,
          reasons: [],
        },
        expectedTime: {
          totalDiffSeconds: spec.timeAvg * 4 * 60,
          totalDiffMinutes: spec.timeAvg * 4,
          averageDiffMinutes: spec.timeAvg,
          measuredTrips: 4,
          complete: true,
          comparable: true,
          reasons: [],
        },
        arrival: {
          measuredStops: 10,
          measuredOrders: 12,
          totalStops: 10,
          excludedStops: 0,
          arrivalDiffSecondsTotal: spec.arrivalAvg * 10 * 60,
          arrivalDiffMinutesTotal: spec.arrivalAvg * 10,
          averageArrivalDiffMinutes: spec.arrivalAvg,
          loadOnlyTrips: 0,
          complete: true,
          comparable: true,
          reasons: [],
        },
      };
    }

    async function insertUnitReport(
      reportId: string,
      month: string,
      unitId: string,
      unitCode: string,
      spec: UnitSpec,
    ): Promise<void> {
      const blocks = unitBlocks(spec);
      const comparable = spec.state === 'comparable';
      const hasReference = spec.referenceL100km !== null;
      await pool.query(
        `INSERT INTO analysis_monthly_unit_reports (
           report_id, period_month, unit_id, unit_code, unit_plate, unit_is_active,
           has_tracker, comparability_state, comparable, sample_status,
           comparable_trips, total_trips, period_distance_km, has_reference,
           reference_l100km, reference_source, consumption, deviation,
           expected_time, arrival, comparisons, coverage, raw_data
         )
         VALUES (
           $1::uuid, $2::date, $3::uuid, $4, $5, true,
           true, $6, $7, $8,
           $9, 6, 800.00, $10,
           $11, $12, $13::jsonb, $14::jsonb,
           $15::jsonb, $16::jsonb, '{}'::jsonb, $17::jsonb, '{}'::jsonb
         )`,
        [
          reportId,
          `${month}-01`,
          unitId,
          unitCode,
          `${unitCode}-PL`,
          spec.state,
          comparable,
          spec.sampleStatus,
          spec.state === 'sin_datos_suficientes' ? 0 : 4,
          hasReference,
          spec.referenceL100km,
          hasReference ? 'fuel_segment_comparisons' : 'ninguna',
          JSON.stringify(blocks.consumption),
          JSON.stringify(blocks.deviation),
          JSON.stringify(blocks.expectedTime),
          JSON.stringify(blocks.arrival),
          JSON.stringify({
            totalTrips: 6,
            comparableTrips: 4,
            nonComparableTrips: 2,
            coverageRatio: 0.6667,
            byReason: { cancelado: 2 },
            outOfPeriodCount: 0,
          }),
        ],
      );
    }

    async function insertClosedReport(month: string, spec: MonthSpec): Promise<string> {
      const now = new Date().toISOString();
      const fleetConsumption = spec.fleet.consumption;
      const fleetDeviation = {
        sustainedExitsTotal: 2,
        distanceOutsideMTotal: spec.fleet.deviationM,
        timeOutsideSecondsTotal: 600,
        timeOutsideMinutesTotal: 10,
        measuredTrips: 4,
      };
      const fleetExpectedTime = {
        averageDiffMinutes: spec.fleet.timeAvg,
        totalDiffMinutes: spec.fleet.timeAvg * 4,
        totalDiffSeconds: spec.fleet.timeAvg * 4 * 60,
        measuredTrips: 4,
      };
      const fleetArrival = {
        averageArrivalDiffMinutes: spec.fleet.arrivalAvg,
        measuredStops: 20,
        totalStops: 20,
      };
      const res = await pool.query<{ id: string }>(
        `INSERT INTO analysis_monthly_reports (
           period_month, generated_at, closed_at, close_reason, timezone,
           reconciliation_hours, min_comparable_trips, min_comparable_km,
           calculator_version, tracker_definition_code, tracker_definition_status,
           method_note, empty, source_snapshot, coverage, fleet_context,
           fleet_metrics, unit_coverage, out_of_period
         )
         VALUES (
           $1::date, $2, $2, 'viajes_congelados', 'America/Mexico_City',
           72, 3, 100.0,
           1, 'vinculo_vigente_en_mes', 'aprobada',
           'Nota de método E06-S4', false, '{}'::jsonb, $3::jsonb, $4::jsonb,
           $5::jsonb, '{}'::jsonb, '{"count":0,"trips":[]}'::jsonb
         )
         RETURNING id`,
        [
          `${month}-01`,
          now,
          JSON.stringify({
            totalTrips: 6,
            comparableTrips: 4,
            nonComparableTrips: 2,
            coverageRatio: 0.6667,
            byReason: { cancelado: 2 },
            outOfPeriodCount: 0,
          }),
          JSON.stringify({
            contextOnly: true,
            note: 'Promedio de flota contexto',
            consumptionL100km: fleetConsumption.toFixed(4),
            consumptionKmPerL: (100 / fleetConsumption).toFixed(4),
            totalDistanceM: 800000,
            totalLiters: ((fleetConsumption * 800000) / 100).toFixed(2),
            segmentCount: 4,
            incompleteSegmentCount: 0,
            deviation: fleetDeviation,
            expectedTime: fleetExpectedTime,
            arrival: fleetArrival,
          }),
          JSON.stringify({
            consumption: {
              consumptionL100km: fleetConsumption.toFixed(4),
              consumptionKmPerL: (100 / fleetConsumption).toFixed(4),
              totalDistanceM: 800000,
              totalLiters: ((fleetConsumption * 800000) / 100).toFixed(2),
            },
            deviation: fleetDeviation,
            expectedTime: fleetExpectedTime,
            arrival: fleetArrival,
          }),
        ],
      );
      const reportId = res.rows[0]!.id;
      reportIds.set(month, reportId);
      await insertUnitReport(reportId, month, u1, 'U-S4-1', spec.u1);
      await insertUnitReport(reportId, month, u2, 'U-S4-2', spec.u2);
      return reportId;
    }

    async function request(
      method: 'GET' | 'POST' | 'PATCH',
      url: string,
      cookie: ReturnType<typeof cookieFor>,
      payload?: unknown,
    ) {
      return app.inject({
        method,
        url,
        cookies: cookie,
        ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
      });
    }

    async function internalReconcile(body: Record<string, unknown>) {
      return app.inject({
        method: 'POST',
        url: '/api/v1/internal/analysis/monthly/reconcile',
        headers: { 'x-internal-token': INTERNAL_TOKEN },
        payload: body,
      });
    }

    beforeAll(async () => {
      env = await createIntegrationEnvironment();
      pool = env.pool;
      app = env.app;

      const owner = await createSessionUser(pool, {
        username: 'e06s4.dueno',
        fullName: 'Dueño E06 S4',
        role: 'dueno',
        password: 'E06Password123!',
      });
      ownerId = owner.userId;
      ownerCookie = cookieFor(owner.cookie);
      supervisorCookie = cookieFor(
        (
          await createSessionUser(pool, {
            username: 'e06s4.supervisor',
            fullName: 'Supervisora E06 S4',
            role: 'supervisor',
            password: 'E06Password123!',
          })
        ).cookie,
      );
      vendorCookie = cookieFor(
        (
          await createSessionUser(pool, {
            username: 'e06s4.vendedor',
            fullName: 'Vendedor E06 S4',
            role: 'vendedor',
            password: 'E06Password123!',
          })
        ).cookie,
      );
      adminCookie = cookieFor(
        (
          await createSessionUser(pool, {
            username: 'e06s4.admin',
            fullName: 'Admin E06 S4',
            role: 'administrador',
            password: 'E06Password123!',
          })
        ).cookie,
      );

      const createUnit = async (code: string, reference: string | null) => {
        const res = await pool.query<{ id: string }>(
          `INSERT INTO units (
             code, plate, is_active, fuel_reference_l100km,
             fuel_reference_updated_by, fuel_reference_updated_at,
             created_by, updated_by
           )
           VALUES ($1, $2, true, $3, $4, now(), $4, $4) RETURNING id`,
          [code, `${code}-PL`, reference, ownerId],
        );
        return res.rows[0]!.id;
      };
      u1 = await createUnit('U-S4-1', '8.00');
      u2 = await createUnit('U-S4-2', null);

      const currentMonth = currentMonthLocal(new Date(), TZ);
      const currentQuarterStart = (() => {
        const { year, quarter } = quarterOfMonth(currentMonth);
        return `${year}-${String((quarter - 1) * 3 + 1).padStart(2, '0')}`;
      })();
      targetQuarterStart = addMonthsToMonth(currentQuarterStart, -3);
      const q = quarterOfMonth(targetQuarterStart);
      targetYear = q.year;
      targetQuarter = q.quarter;
      mBefore = previousMonth(targetQuarterStart);
      m0 = targetQuarterStart;
      m1 = addMonthsToMonth(targetQuarterStart, 1);
      m2 = addMonthsToMonth(targetQuarterStart, 2);
      m3 = addMonthsToMonth(targetQuarterStart, 3);
      m4 = addMonthsToMonth(targetQuarterStart, 4);
      mPending = addMonthsToMonth(targetQuarterStart, 8);

      const specs: Record<string, MonthSpec> = {
        [mBefore]: {
          fleet: { consumption: 8.0, deviationM: 5000, timeAvg: 20, arrivalAvg: 8 },
          u1: comparableSpec(8.0, 5000, 20, 8),
          u2: comparableSpec(8.0, 5000, 20, 8),
        },
        [m0]: {
          fleet: { consumption: 7.0, deviationM: 3000, timeAvg: 14, arrivalAvg: 5 },
          u1: comparableSpec(7.0, 3000, 14, 5),
          u2: {
            state: 'sin_referencia',
            sampleStatus: 'suficiente',
            referenceL100km: null,
            consumptionL100km: '9.0000',
            deviationM: 3000,
            timeAvg: 14,
            arrivalAvg: 5,
          },
        },
        [m1]: {
          fleet: { consumption: 6.5, deviationM: 2000, timeAvg: 12, arrivalAvg: 4 },
          u1: comparableSpec(6.5, 2000, 12, 4),
          u2: comparableSpec(7.5, 2000, 12, 4),
        },
        [m2]: {
          fleet: { consumption: 7.8, deviationM: 2500, timeAvg: 16, arrivalAvg: 6 },
          u1: comparableSpec(7.8, 2500, 16, 6),
          u2: {
            state: 'sin_datos_suficientes',
            sampleStatus: 'sin_datos',
            referenceL100km: null,
            consumptionL100km: null,
            deviationM: 0,
            timeAvg: 0,
            arrivalAvg: 0,
          },
        },
      };
      for (const month of [mBefore, m0, m1, m2]) {
        await insertClosedReport(month, specs[month]!);
      }

      operationalDigestBefore = await operationalDigests();
      reportsDigestBefore = await reportDigests();
    });

    afterAll(async () => {
      await env?.close();
    });

    it('aplica roles, validaciones y errores del contrato', async () => {
      const basePayload = {
        title: 'Decisión válida',
        metric: 'consumo',
        scope: 'unidad',
        unitId: u1,
        effectPeriod: m0,
      };

      for (const cookie of [vendorCookie, adminCookie]) {
        const list = await request('GET', '/api/v1/analysis/decisions', cookie);
        expect(list.statusCode).toBe(403);
        expect(list.json().code).toBe(ERROR_CODES.FORBIDDEN);
        const quarterly = await request(
          'GET',
          `/api/v1/analysis/decisions/quarterly?year=${targetYear}&quarter=${targetQuarter}`,
          cookie,
        );
        expect(quarterly.statusCode).toBe(403);
        const create = await request('POST', '/api/v1/analysis/decisions', cookie, basePayload);
        expect(create.statusCode).toBe(403);
        expect(create.json().code).toBe(ERROR_CODES.FORBIDDEN);
      }

      const supervisorList = await request('GET', '/api/v1/analysis/decisions', supervisorCookie);
      expect(supervisorList.statusCode).toBe(200);
      expect(
        (
          await request(
            'GET',
            `/api/v1/analysis/decisions/quarterly?year=${targetYear}&quarter=${targetQuarter}`,
            supervisorCookie,
          )
        ).statusCode,
      ).toBe(200);

      const supCreate = await request(
        'POST',
        '/api/v1/analysis/decisions',
        supervisorCookie,
        basePayload,
      );
      expect(supCreate.statusCode).toBe(403);
      expect(supCreate.json().code).toBe(ERROR_CODES.DECISION_WRITE_FORBIDDEN);

      const supInvalidCreate = await request(
        'POST',
        '/api/v1/analysis/decisions',
        supervisorCookie,
        {},
      );
      expect(supInvalidCreate.statusCode).toBe(403);
      expect(supInvalidCreate.json().code).toBe(ERROR_CODES.DECISION_WRITE_FORBIDDEN);

      const supInvalidPatch = await request(
        'PATCH',
        '/api/v1/analysis/decisions/no-es-uuid',
        supervisorCookie,
        { metric: 'inventada' },
      );
      expect(supInvalidPatch.statusCode).toBe(403);
      expect(supInvalidPatch.json().code).toBe(ERROR_CODES.DECISION_WRITE_FORBIDDEN);

      const missing = await request('POST', '/api/v1/analysis/decisions', ownerCookie, {});
      expect(missing.statusCode).toBe(400);
      expect(missing.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);
      expect(missing.json().fields).toMatchObject({
        title: expect.any(Array),
        metric: expect.any(Array),
        scope: expect.any(Array),
        effectPeriod: expect.any(Array),
      });

      const badMetric = await request('POST', '/api/v1/analysis/decisions', ownerCookie, {
        ...basePayload,
        metric: 'fuera_de_matriz',
      });
      expect(badMetric.statusCode).toBe(400);
      expect(badMetric.json().fields.metric).toBeDefined();

      const missingUnit = await request('POST', '/api/v1/analysis/decisions', ownerCookie, {
        ...basePayload,
        unitId: null,
      });
      expect(missingUnit.statusCode).toBe(400);
      expect(missingUnit.json().fields.unitId).toBeDefined();

      const fleetWithUnit = await request('POST', '/api/v1/analysis/decisions', ownerCookie, {
        ...basePayload,
        scope: 'flota',
      });
      expect(fleetWithUnit.statusCode).toBe(400);
      expect(fleetWithUnit.json().fields.unitId).toBeDefined();

      const badPeriod = await request('POST', '/api/v1/analysis/decisions', ownerCookie, {
        ...basePayload,
        effectPeriod: '2026-13',
      });
      expect(badPeriod.statusCode).toBe(400);
      expect(badPeriod.json().fields.effectPeriod).toBeDefined();

      const outOfRangePeriod = await request('POST', '/api/v1/analysis/decisions', ownerCookie, {
        ...basePayload,
        effectPeriod: '9999-12',
      });
      expect(outOfRangePeriod.statusCode).toBe(400);
      expect(outOfRangePeriod.json().fields.effectPeriod).toBeDefined();

      const unknownUnit = await request('POST', '/api/v1/analysis/decisions', ownerCookie, {
        ...basePayload,
        unitId: '01950000-0000-7000-8000-000000999999',
      });
      expect(unknownUnit.statusCode).toBe(404);
      expect(unknownUnit.json().code).toBe(ERROR_CODES.ANALYSIS_UNIT_NOT_FOUND);

      const invalidCitation = await request('POST', '/api/v1/analysis/decisions', ownerCookie, {
        ...basePayload,
        citesDecisionId: '01950000-0000-7000-8000-000000888888',
      });
      expect(invalidCitation.statusCode).toBe(409);
      expect(invalidCitation.json().code).toBe(ERROR_CODES.DECISION_CITATION_INVALID);

      const badQuarter = await request(
        'GET',
        '/api/v1/analysis/decisions/quarterly?year=1999&quarter=5',
        supervisorCookie,
      );
      expect(badQuarter.statusCode).toBe(400);
      expect(badQuarter.json().fields.year).toBeDefined();
      expect(badQuarter.json().fields.quarter).toBeDefined();
    });

    it('crea borrador, edita, publica, mide y bloquea inmutabilidad y citas', async () => {
      // 1) Decisión de flota medida al publicar con periodo de efecto ya cerrado.
      const fleetCreate = await request('POST', '/api/v1/analysis/decisions', ownerCookie, {
        title: 'Ruta alterna para flota',
        metric: 'consumo',
        scope: 'flota',
        unitId: null,
        effectPeriod: m0,
      });
      expect(fleetCreate.statusCode).toBe(201);
      const fleetDraft = fleetCreate.json() as DecisionDetail;
      decisionIds.fleet = fleetDraft.id;
      expect(fleetDraft.state).toBe('borrador');
      expect(fleetDraft.before).toMatchObject({
        conserved: true,
        period: mBefore,
        status: 'comparable',
        canonicalValue: '8.0000',
        displayValue: '12.5000',
      });
      expect(fleetDraft.after).toMatchObject({ status: 'pendiente_cierre', filledAt: null });
      expect(fleetDraft.audit.map((e) => e.action)).toEqual(
        expect.arrayContaining(['creada', 'antes_capturado']),
      );
      expect(fleetDraft.createdBy.name).toBe('Dueño E06 S4');

      const emptyPatch = await request(
        'PATCH',
        `/api/v1/analysis/decisions/${decisionIds.fleet}`,
        ownerCookie,
        {},
      );
      expect(emptyPatch.statusCode).toBe(400);
      expect(emptyPatch.json().code).toBe(ERROR_CODES.EMPTY_PATCH_PAYLOAD);

      const patchTitle = await request(
        'PATCH',
        `/api/v1/analysis/decisions/${decisionIds.fleet}`,
        ownerCookie,
        { title: 'Ruta alterna para flota (ajustada)' },
      );
      expect(patchTitle.statusCode).toBe(200);
      expect(patchTitle.json().title).toBe('Ruta alterna para flota (ajustada)');
      expect(patchTitle.json().before.canonicalValue).toBe('8.0000');

      const supPatch = await request(
        'PATCH',
        `/api/v1/analysis/decisions/${decisionIds.fleet}`,
        supervisorCookie,
        { title: 'No permitido' },
      );
      expect(supPatch.statusCode).toBe(403);
      expect(supPatch.json().code).toBe(ERROR_CODES.DECISION_WRITE_FORBIDDEN);

      const fleetPublish = await request(
        'POST',
        `/api/v1/analysis/decisions/${decisionIds.fleet}/publish`,
        ownerCookie,
        {},
      );
      expect(fleetPublish.statusCode).toBe(200);
      const fleetPublished = fleetPublish.json() as DecisionDetail;
      expect(fleetPublished).toMatchObject({
        state: 'medido',
        effect: { state: 'medido', deltaPct: '-12.50', direction: 'mejora' },
      });
      expect(fleetPublished.after).toMatchObject({
        status: 'comparable',
        period: m0,
        canonicalValue: '7.0000',
        displayValue: '14.2857',
      });
      expect(fleetPublished.audit.map((e) => e.action)).toEqual(
        expect.arrayContaining(['publicada', 'estado_cambiado', 'despues_calculado']),
      );

      const supPublish = await request(
        'POST',
        `/api/v1/analysis/decisions/${decisionIds.fleet}/publish`,
        supervisorCookie,
        {},
      );
      expect(supPublish.statusCode).toBe(403);
      expect(supPublish.json().code).toBe(ERROR_CODES.DECISION_WRITE_FORBIDDEN);

      const patchPublished = await request(
        'PATCH',
        `/api/v1/analysis/decisions/${decisionIds.fleet}`,
        ownerCookie,
        { title: 'Intento inválido' },
      );
      expect(patchPublished.statusCode).toBe(409);
      expect(patchPublished.json().code).toBe(ERROR_CODES.DECISION_IMMUTABLE);

      const publishAgain = await request(
        'POST',
        `/api/v1/analysis/decisions/${decisionIds.fleet}/publish`,
        ownerCookie,
        {},
      );
      expect(publishAgain.statusCode).toBe(409);
      expect(publishAgain.json().code).toBe(ERROR_CODES.DECISION_IMMUTABLE);

      // 2) Decisión de unidad con tiempo: publicar también evalúa siguiente ya cerrado.
      const timeCreate = await request('POST', '/api/v1/analysis/decisions', ownerCookie, {
        title: 'Reducir tiempo de carga en U-1',
        metric: 'diferencia_esperada_tiempo',
        scope: 'unidad',
        unitId: u1,
        effectPeriod: m0,
      });
      expect(timeCreate.statusCode).toBe(201);
      decisionIds.time = timeCreate.json().id as string;
      const timePublish = await request(
        'POST',
        `/api/v1/analysis/decisions/${decisionIds.time}/publish`,
        ownerCookie,
        {},
      );
      expect(timePublish.statusCode).toBe(200);
      const timePublished = timePublish.json() as DecisionDetail;
      expect(timePublished).toMatchObject({
        state: 'medido',
        before: { canonicalValue: 20, displayValue: 20 },
        after: { canonicalValue: 14, displayValue: 14 },
        effect: { state: 'medido', delta: -6, deltaUnit: 'min', direction: 'mejora' },
        nextPeriod: {
          period: m1,
          status: 'comparable',
          result: 'sostiene',
          delta: -8,
          deltaUnit: 'min',
        },
      });

      // 3) Editar borrador cambia métrica/periodo y recaptura antes; queda borrador.
      const editCreate = await request('POST', '/api/v1/analysis/decisions', ownerCookie, {
        title: 'Borrador editable',
        metric: 'consumo',
        scope: 'unidad',
        unitId: u1,
        effectPeriod: m0,
      });
      expect(editCreate.statusCode).toBe(201);
      decisionIds.edit = editCreate.json().id as string;
      const recapture = await request(
        'PATCH',
        `/api/v1/analysis/decisions/${decisionIds.edit}`,
        ownerCookie,
        { metric: 'desvio_sostenido', effectPeriod: m1 },
      );
      expect(recapture.statusCode).toBe(200);
      const recaptured = recapture.json() as DecisionDetail;
      expect(recaptured.before).toMatchObject({
        period: m0,
        status: 'comparable',
        canonicalValue: 3000,
        displayValue: '3.0',
      });
      expect(recaptured.effectPeriod).toBe(m1);
      expect(recaptured.audit.filter((e) => e.action === 'antes_capturado').length).toBe(2);

      const scopeOnlyPatch = await request(
        'PATCH',
        `/api/v1/analysis/decisions/${decisionIds.edit}`,
        ownerCookie,
        { scope: 'flota' },
      );
      expect(scopeOnlyPatch.statusCode).toBe(200);
      expect(scopeOnlyPatch.json()).toMatchObject({
        scope: 'flota',
        unit: null,
        before: { period: m0, status: 'comparable', canonicalValue: 3000 },
      });

      const citeDraft = await request('POST', '/api/v1/analysis/decisions', ownerCookie, {
        title: 'Cita inválida a borrador',
        metric: 'consumo',
        scope: 'flota',
        unitId: null,
        effectPeriod: m0,
        citesDecisionId: decisionIds.edit,
      });
      expect(citeDraft.statusCode).toBe(409);
      expect(citeDraft.json().code).toBe(ERROR_CODES.DECISION_CITATION_INVALID);

      const patchCitation = await request(
        'PATCH',
        `/api/v1/analysis/decisions/${decisionIds.edit}`,
        ownerCookie,
        { citesDecisionId: decisionIds.fleet },
      );
      expect(patchCitation.statusCode).toBe(400);
      expect(patchCitation.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);

      const beforePending = await request('POST', '/api/v1/analysis/decisions', ownerCookie, {
        title: 'Periodo previo sin informe',
        metric: 'consumo',
        scope: 'unidad',
        unitId: u1,
        effectPeriod: mPending,
      });
      expect(beforePending.statusCode).toBe(201);
      decisionIds.beforePending = beforePending.json().id as string;
      expect(beforePending.json().before.status).toBe('pendiente_cierre');
      const pendingPublish = await request(
        'POST',
        `/api/v1/analysis/decisions/${decisionIds.beforePending}/publish`,
        ownerCookie,
        {},
      );
      expect(pendingPublish.statusCode).toBe(409);
      expect(pendingPublish.json().code).toBe(ERROR_CODES.DECISION_BEFORE_PENDING);

      // Al cerrarse el periodo previo, editar el borrador recaptura el antes pendiente.
      const pendingPrevMonth = addMonthsToMonth(mPending, -1);
      await insertClosedReport(pendingPrevMonth, {
        fleet: { consumption: 7.0, deviationM: 3000, timeAvg: 14, arrivalAvg: 5 },
        u1: comparableSpec(7.0, 3000, 14, 5),
        u2: comparableSpec(7.0, 3000, 14, 5),
      });
      const pendingRecapture = await request(
        'PATCH',
        `/api/v1/analysis/decisions/${decisionIds.beforePending}`,
        ownerCookie,
        { title: 'Periodo previo ya cerrado' },
      );
      expect(pendingRecapture.statusCode).toBe(200);
      expect(pendingRecapture.json().before).toMatchObject({
        period: pendingPrevMonth,
        status: 'comparable',
        canonicalValue: '7.0000',
      });
      const pendingPublishNow = await request(
        'POST',
        `/api/v1/analysis/decisions/${decisionIds.beforePending}/publish`,
        ownerCookie,
        {},
      );
      expect(pendingPublishNow.statusCode).toBe(200);
      expect(pendingPublishNow.json().state).toBe('en_seguimiento');

      const extraDraft = await request('POST', '/api/v1/analysis/decisions', ownerCookie, {
        title: 'Borrador adicional',
        metric: 'consumo',
        scope: 'flota',
        unitId: null,
        effectPeriod: m0,
      });
      expect(extraDraft.statusCode).toBe(201);
      decisionIds.extraDraft = extraDraft.json().id as string;

      // 4) Antes no comparable y después comparable -> no_medible (migración nueva).
      const noRefCreate = await request('POST', '/api/v1/analysis/decisions', ownerCookie, {
        title: 'Sin referencia en el antes',
        metric: 'consumo',
        scope: 'unidad',
        unitId: u2,
        effectPeriod: m1,
      });
      expect(noRefCreate.statusCode).toBe(201);
      const noRefDraft = noRefCreate.json() as DecisionDetail;
      expect(noRefDraft.before).toMatchObject({
        status: 'no_comparable',
        reason: 'sin_referencia',
        canonicalValue: null,
      });
      decisionIds.noRef = noRefDraft.id;
      const noRefPublish = await request(
        'POST',
        `/api/v1/analysis/decisions/${decisionIds.noRef}/publish`,
        ownerCookie,
        {},
      );
      expect(noRefPublish.statusCode).toBe(200);
      const noRefPublished = noRefPublish.json() as DecisionDetail;
      expect(noRefPublished).toMatchObject({
        state: 'no_medible',
        after: { status: 'comparable', canonicalValue: '7.5000' },
        effect: {
          state: 'no_medible',
          delta: null,
          reason: 'sin_referencia',
        },
        nextPeriod: { period: m2, result: 'no_medible' },
      });
      expect(noRefPublished.effect.reasonDetail).toContain('El valor antes no es comparable');

      // 5) Antes comparable y después no comparable -> no_medible con motivo de después.
      const noDataCreate = await request('POST', '/api/v1/analysis/decisions', ownerCookie, {
        title: 'Sin datos en el después',
        metric: 'desvio_sostenido',
        scope: 'unidad',
        unitId: u2,
        effectPeriod: m2,
      });
      expect(noDataCreate.statusCode).toBe(201);
      decisionIds.noData = noDataCreate.json().id as string;
      const noDataPublish = await request(
        'POST',
        `/api/v1/analysis/decisions/${decisionIds.noData}/publish`,
        ownerCookie,
        {},
      );
      expect(noDataPublish.statusCode).toBe(200);
      const noDataPublished = noDataPublish.json() as DecisionDetail;
      expect(noDataPublished).toMatchObject({
        state: 'no_medible',
        before: { status: 'comparable', canonicalValue: 2000 },
        after: { status: 'no_comparable', reason: 'sin_datos_suficientes' },
        effect: {
          state: 'no_medible',
          reason: 'sin_datos_suficientes',
        },
      });
      expect(noDataPublished.effect.reasonDetail).toContain('El valor después no es comparable');

      // 6) Decisión en seguimiento con efecto aún sin informe.
      const followCreate = await request('POST', '/api/v1/analysis/decisions', ownerCookie, {
        title: 'Decisión a medir al cerrar',
        metric: 'consumo',
        scope: 'unidad',
        unitId: u1,
        effectPeriod: m3,
      });
      expect(followCreate.statusCode).toBe(201);
      decisionIds.follow = followCreate.json().id as string;
      const followPublish = await request(
        'POST',
        `/api/v1/analysis/decisions/${decisionIds.follow}/publish`,
        ownerCookie,
        {},
      );
      expect(followPublish.statusCode).toBe(200);
      expect(followPublish.json()).toMatchObject({
        state: 'en_seguimiento',
        after: { status: 'pendiente_cierre' },
        effect: { state: 'pendiente' },
        nextPeriod: { result: 'pendiente' },
      });
      expect(followPublish.json().publishedBy.name).toBe('Dueño E06 S4');

      const followTimeCreate = await request('POST', '/api/v1/analysis/decisions', ownerCookie, {
        title: 'Decisión de tiempo a medir al cerrar',
        metric: 'diferencia_esperada_tiempo',
        scope: 'unidad',
        unitId: u1,
        effectPeriod: m3,
      });
      expect(followTimeCreate.statusCode).toBe(201);
      decisionIds.followTime = followTimeCreate.json().id as string;
      const followTimePublish = await request(
        'POST',
        `/api/v1/analysis/decisions/${decisionIds.followTime}/publish`,
        ownerCookie,
        {},
      );
      expect(followTimePublish.statusCode).toBe(200);
      expect(followTimePublish.json().state).toBe('en_seguimiento');

      // 7) Corrección: nueva decisión que cita la publicada.
      const correctionCreate = await request('POST', '/api/v1/analysis/decisions', ownerCookie, {
        title: 'Corrección de ruta alterna de flota',
        metric: 'consumo',
        scope: 'flota',
        unitId: null,
        effectPeriod: m0,
        citesDecisionId: decisionIds.fleet,
      });
      expect(correctionCreate.statusCode).toBe(201);
      const correctionDraft = correctionCreate.json() as DecisionDetail;
      decisionIds.correction = correctionDraft.id;
      expect(correctionDraft.citesDecisionId).toBe(decisionIds.fleet);
      expect(correctionDraft.citedDecision).toMatchObject({
        id: decisionIds.fleet,
        title: 'Ruta alterna para flota (ajustada)',
      });
      expect(correctionDraft.audit.map((e) => e.action)).toEqual(
        expect.arrayContaining(['correccion_creada']),
      );
      const correctionPublish = await request(
        'POST',
        `/api/v1/analysis/decisions/${decisionIds.correction}/publish`,
        ownerCookie,
        {},
      );
      expect(correctionPublish.statusCode).toBe(200);
      const originalDetail = await request(
        'GET',
        `/api/v1/analysis/decisions/${decisionIds.fleet}`,
        ownerCookie,
      );
      expect(originalDetail.statusCode).toBe(200);
      const original = originalDetail.json() as DecisionDetail;
      expect(original.citedBy.map((c) => c.id)).toContain(decisionIds.correction);
      expect(original.audit.some((e) => e.action === 'citada_por')).toBe(true);
      const correctionDetail = await request(
        'GET',
        `/api/v1/analysis/decisions/${decisionIds.correction}`,
        ownerCookie,
      );
      expect(correctionDetail.json().citedDecision.id).toBe(decisionIds.fleet);

      // 8) Inmutabilidad directa en base: UPDATE/DELETE/TRUNCATE y auditoría append-only.
      await expect(
        pool.query(`UPDATE analysis_manager_decisions SET title = 'mutado' WHERE id = $1::uuid`, [
          decisionIds.fleet,
        ]),
      ).rejects.toMatchObject({ code: '23001' });
      await expect(
        pool.query(`DELETE FROM analysis_manager_decisions WHERE id = $1::uuid`, [
          decisionIds.fleet,
        ]),
      ).rejects.toMatchObject({ code: '23001' });
      await expect(
        pool.query(`DELETE FROM analysis_manager_decisions WHERE id = $1::uuid`, [
          decisionIds.edit,
        ]),
      ).rejects.toMatchObject({ code: '23001' });
      await expect(pool.query('TRUNCATE analysis_manager_decisions')).rejects.toThrow();
      await expect(
        pool.query('TRUNCATE analysis_manager_decisions CASCADE'),
      ).rejects.toMatchObject({ code: '23001' });
      await expect(pool.query('TRUNCATE analysis_decision_audit_events')).rejects.toMatchObject({
        code: '23001',
      });
      await expect(
        pool.query(
          `UPDATE analysis_decision_audit_events SET actor_name = 'otro' WHERE decision_id = $1::uuid`,
          [decisionIds.fleet],
        ),
      ).rejects.toMatchObject({ code: '23001' });
      await expect(
        pool.query(`DELETE FROM analysis_decision_audit_events WHERE decision_id = $1::uuid`, [
          decisionIds.fleet,
        ]),
      ).rejects.toMatchObject({ code: '23001' });

      // El trigger de truncado de decisiones rechaza por sí mismo aunque el de auditoría esté deshabilitado.
      const truncateClient = await pool.connect();
      try {
        await truncateClient.query('BEGIN');
        await truncateClient.query(
          'ALTER TABLE analysis_decision_audit_events DISABLE TRIGGER analysis_decision_audit_events_no_truncate',
        );
        await expect(
          truncateClient.query('TRUNCATE analysis_manager_decisions CASCADE'),
        ).rejects.toMatchObject({ code: '23001' });
        await truncateClient.query('ROLLBACK');
      } finally {
        truncateClient.release();
      }
    });

    it('mide automáticamente al cerrar periodo de efecto y periodo siguiente sin reescribir', async () => {
      await insertClosedReport(m3, {
        fleet: { consumption: 6.0, deviationM: 1500, timeAvg: 10, arrivalAvg: 3 },
        u1: comparableSpec(6.0, 1500, 10, 3),
        u2: comparableSpec(7.0, 1500, 10, 3),
      });
      const reportsAfterM3Insert = await reportDigests();

      const measureSkipped = await internalReconcile({
        periodMonths: [m3],
        measureDecisions: false,
      });
      expect(measureSkipped.statusCode).toBe(200);
      expect(measureSkipped.json().decisionsMeasured).toBe(0);
      expect(
        (await request('GET', `/api/v1/analysis/decisions/${decisionIds.follow}`, ownerCookie)).json()
          .state,
      ).toBe('en_seguimiento');

      // Omitir measureDecisions usa el default true y completa la medición pendiente.
      const measureEffect = await internalReconcile({ periodMonths: [m3] });
      expect(measureEffect.statusCode).toBe(200);
      const measureEffectBody = measureEffect.json() as {
        closed: number;
        decisionsMeasured: number;
        decisionsNextEvaluated: number;
      };
      expect(measureEffectBody.closed).toBe(0);
      expect(measureEffectBody.decisionsMeasured).toBeGreaterThanOrEqual(2);

      const followDetail = await request(
        'GET',
        `/api/v1/analysis/decisions/${decisionIds.follow}`,
        supervisorCookie,
      );
      expect(followDetail.statusCode).toBe(200);
      const follow = followDetail.json() as DecisionDetail;
      expect(follow).toMatchObject({
        state: 'medido',
        before: { canonicalValue: '7.8000' },
        after: { status: 'comparable', canonicalValue: '6.0000' },
        effect: { state: 'medido', deltaPct: '-23.08', direction: 'mejora' },
        nextPeriod: { result: 'pendiente' },
      });
      expect(follow.audit.map((e) => e.action)).toEqual(
        expect.arrayContaining(['despues_calculado', 'estado_cambiado']),
      );
      expect(follow.audit.find((e) => e.action === 'despues_calculado')?.actorName).toBe(
        'sistema',
      );

      // Cierre del periodo siguiente: sostiene y no_sostiene según el antes.
      await insertClosedReport(m4, {
        fleet: { consumption: 6.2, deviationM: 1600, timeAvg: 16, arrivalAvg: 4 },
        u1: comparableSpec(6.2, 1600, 16, 4),
        u2: comparableSpec(7.2, 1600, 16, 4),
      });
      const reportsAfterM4Insert = await reportDigests();
      const measureNext = await internalReconcile({
        periodMonths: [m4],
        measureDecisions: true,
      });
      expect(measureNext.statusCode).toBe(200);
      const measureNextBody = measureNext.json() as {
        decisionsNextEvaluated: number;
      };
      expect(measureNextBody.decisionsNextEvaluated).toBeGreaterThanOrEqual(2);

      const followNext = (
        await request('GET', `/api/v1/analysis/decisions/${decisionIds.follow}`, ownerCookie)
      ).json() as DecisionDetail;
      expect(followNext.nextPeriod).toMatchObject({
        period: m4,
        status: 'comparable',
        result: 'sostiene',
        delta: '-1.6000',
        deltaUnit: 'L/100km',
      });
      const followTimeNext = (
        await request(
          'GET',
          `/api/v1/analysis/decisions/${decisionIds.followTime}`,
          ownerCookie,
        )
      ).json() as DecisionDetail;
      expect(followTimeNext).toMatchObject({
        state: 'medido',
        before: { canonicalValue: 16 },
        after: { canonicalValue: 10 },
        effect: { state: 'medido', delta: -6, direction: 'mejora' },
        nextPeriod: { result: 'no_sostiene', delta: 0 },
      });

      // Idempotencia: una nueva corrida no reescribe ni vuelve a contar.
      const followBeforeIdempotent = (
        await request('GET', `/api/v1/analysis/decisions/${decisionIds.follow}`, ownerCookie)
      ).json() as DecisionDetail;
      const measureAgain = await internalReconcile({
        periodMonths: [m4],
        measureDecisions: true,
      });
      expect(measureAgain.statusCode).toBe(200);
      expect(measureAgain.json().decisionsMeasured).toBe(0);
      expect(measureAgain.json().decisionsNextEvaluated).toBe(0);
      const followNextAgain = (
        await request('GET', `/api/v1/analysis/decisions/${decisionIds.follow}`, ownerCookie)
      ).json() as DecisionDetail;
      expect(followNextAgain.nextPeriod.evaluatedAt).toBe(followNext.nextPeriod.evaluatedAt);
      expect(followNextAgain.updatedAt).toBe(followBeforeIdempotent.updatedAt);
      expect(followNextAgain.audit.length).toBe(followBeforeIdempotent.audit.length);
      expect(await operationalDigests()).toBe(operationalDigestBefore);
      expect(reportsAfterM3Insert).not.toBe(reportsDigestBefore);
      expect(await reportDigests()).toBe(reportsAfterM4Insert);
    });

    it('lista con filtros, cursor y counts, y expone detalle y trimestral KR-2.2', async () => {
      const all = await request('GET', '/api/v1/analysis/decisions?limit=200', supervisorCookie);
      expect(all.statusCode).toBe(200);
      const list = all.json() as DecisionListResponse;
      expect(list.items.length).toBeGreaterThanOrEqual(8);
      expect(list.counts.total).toBe(list.items.length);
      expect(list.counts.byState.borrador).toBeGreaterThanOrEqual(2);
      expect(list.counts.byState.medido).toBeGreaterThanOrEqual(2);
      expect(list.counts.byState.no_medible).toBeGreaterThanOrEqual(2);
      expect(list.counts.byState.en_seguimiento).toBeGreaterThanOrEqual(0);
      expect(list.items[0]).toHaveProperty('before');
      expect(list.items[0]).toHaveProperty('after');
      expect(list.items[0]).toHaveProperty('effect');
      expect(list.items[0]).toHaveProperty('nextPeriod');
      expect(list.items[0]).toHaveProperty('citedBy');

      const filtered = await request(
        'GET',
        `/api/v1/analysis/decisions?effectPeriod=${m0}&unitId=${u1}&metric=diferencia_esperada_tiempo&state=medido`,
        supervisorCookie,
      );
      expect(filtered.statusCode).toBe(200);
      const filteredBody = filtered.json() as DecisionListResponse;
      expect(filteredBody.items.map((item) => item.id)).toContain(decisionIds.time);
      expect(filteredBody.items.every((item) => item.effectPeriod === m0)).toBe(true);
      expect(filteredBody.items.every((item) => item.metric.key === 'diferencia_esperada_tiempo')).toBe(
        true,
      );
      expect(filteredBody.filters).toMatchObject({
        effectPeriod: m0,
        unitId: u1,
        metric: 'diferencia_esperada_tiempo',
        scope: null,
        state: 'medido',
      });

      const scopeFiltered = await request(
        'GET',
        '/api/v1/analysis/decisions?scope=flota&limit=200',
        supervisorCookie,
      );
      expect(scopeFiltered.statusCode).toBe(200);
      expect((scopeFiltered.json() as DecisionListResponse).items.every((i) => i.scope === 'flota')).toBe(
        true,
      );

      const firstPage = await request(
        'GET',
        '/api/v1/analysis/decisions?limit=2',
        supervisorCookie,
      );
      expect(firstPage.statusCode).toBe(200);
      const page1 = firstPage.json() as DecisionListResponse;
      expect(page1.items).toHaveLength(2);
      expect(page1.nextCursor).toBeTruthy();
      const secondPage = await request(
        'GET',
        `/api/v1/analysis/decisions?limit=2&cursor=${page1.nextCursor}`,
        supervisorCookie,
      );
      expect(secondPage.statusCode).toBe(200);
      const page2 = secondPage.json() as DecisionListResponse;
      expect(page2.items[0]!.id).not.toBe(page1.items[0]!.id);
      expect(page2.items[0]!.id).not.toBe(page1.items[1]!.id);

      const badCursor = await request(
        'GET',
        `/api/v1/analysis/decisions?cursor=${page1.nextCursor}&unitId=${u2}`,
        supervisorCookie,
      );
      expect(badCursor.statusCode).toBe(400);
      expect(badCursor.json().fields.cursor).toBeDefined();

      const uppercaseCursor = await request(
        'GET',
        `/api/v1/analysis/decisions?limit=1&unitId=${u1.toUpperCase()}&cursor=${decisionIds.time.toUpperCase()}`,
        supervisorCookie,
      );
      expect(uppercaseCursor.statusCode).toBe(200);
      expect(uppercaseCursor.json().filters.unitId).toBe(u1);

      const badFilter = await request(
        'GET',
        '/api/v1/analysis/decisions?metric=no_existe',
        supervisorCookie,
      );
      expect(badFilter.statusCode).toBe(400);
      expect(badFilter.json().fields.metric).toBeDefined();

      const detail = await request(
        'GET',
        `/api/v1/analysis/decisions/${decisionIds.fleet}`,
        supervisorCookie,
      );
      expect(detail.statusCode).toBe(200);
      const detailBody = detail.json() as DecisionDetail;
      expect(detailBody.audit.length).toBeGreaterThanOrEqual(3);
      expect(detailBody.citedDecision).toBeNull();
      expect(detailBody.citedBy.map((c) => c.id)).toContain(decisionIds.correction);

      const missingDetail = await request(
        'GET',
        '/api/v1/analysis/decisions/01950000-0000-7000-8000-000000999999',
        supervisorCookie,
      );
      expect(missingDetail.statusCode).toBe(404);
      expect(missingDetail.json().code).toBe(ERROR_CODES.DECISION_NOT_FOUND);

      const badDetail = await request(
        'GET',
        '/api/v1/analysis/decisions/no-es-uuid',
        supervisorCookie,
      );
      expect(badDetail.statusCode).toBe(400);
      expect(badDetail.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);

      const quarterly = await request(
        'GET',
        `/api/v1/analysis/decisions/quarterly?year=${targetYear}&quarter=${targetQuarter}`,
        supervisorCookie,
      );
      expect(quarterly.statusCode).toBe(200);
      const qBody = quarterly.json() as QuarterlyDecisionsResponse;
      expect(qBody).toMatchObject({
        year: targetYear,
        quarter: targetQuarter,
        period: quarterBounds(targetYear, targetQuarter).period,
        grouping: 'periodo_efecto',
        filters: { year: targetYear, quarter: targetQuarter },
      });
      expect(qBody.decisions.every((d) => d.state !== 'borrador')).toBe(true);
      expect(qBody.decisions.map((d) => d.id)).not.toContain(decisionIds.edit);
      expect(qBody.decisions.map((d) => d.id)).toContain(decisionIds.fleet);
      expect(qBody.decisions.map((d) => d.id)).toContain(decisionIds.correction);
      expect(qBody.decisions.map((d) => d.id)).not.toContain(decisionIds.follow);
      expect(qBody.summary.publishedCount).toBe(qBody.decisions.length);
      expect(qBody.summary.measuredCount).toBeGreaterThanOrEqual(2);
      expect(qBody.summary.notMeasurableCount).toBeGreaterThanOrEqual(2);
      expect(qBody.summary.sustainedCount).toBeGreaterThanOrEqual(1);

      const emptyQuarterly = await request(
        'GET',
        '/api/v1/analysis/decisions/quarterly?year=2000&quarter=1',
        ownerCookie,
      );
      expect(emptyQuarterly.statusCode).toBe(200);
      expect(emptyQuarterly.json()).toMatchObject({
        period: '2000-Q1',
        grouping: 'periodo_efecto',
        summary: {
          publishedCount: 0,
          measuredCount: 0,
          sustainedCount: 0,
          inFollowUpCount: 0,
          notMeasurableCount: 0,
        },
        decisions: [],
      });
    });

    it('no escribe fuentes operativas ni informes y no agrega columna de empresa', async () => {
      expect(await operationalDigests()).toBe(operationalDigestBefore);

      // El CRUD de decisiones tampoco modifica los informes ya cerrados.
      const reportsBeforeDecision = await reportDigests();
      const oneMore = await request('POST', '/api/v1/analysis/decisions', ownerCookie, {
        title: 'Solo lectura de fuentes',
        metric: 'arribo_por_parada',
        scope: 'flota',
        unitId: null,
        effectPeriod: m0,
      });
      expect(oneMore.statusCode).toBe(201);
      const id = oneMore.json().id as string;
      expect(
        (
          await request('PATCH', `/api/v1/analysis/decisions/${id}`, ownerCookie, {
            title: 'Solo lectura de fuentes 2',
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (await request('POST', `/api/v1/analysis/decisions/${id}/publish`, ownerCookie, {}))
          .statusCode,
      ).toBe(200);
      expect(await operationalDigests()).toBe(operationalDigestBefore);
      expect(await reportDigests()).toBe(reportsBeforeDecision);

      // Ninguna tabla E06 lleva columna de empresa (INV-15, AD-1).
      const cols = await pool.query<{ table_name: string; column_name: string }>(
        `SELECT table_name, column_name
           FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name IN (
              'analysis_monthly_reports', 'analysis_monthly_unit_reports',
              'analysis_monthly_report_trips', 'analysis_monthly_report_segments',
              'analysis_manager_decisions', 'analysis_decision_audit_events',
              'analysis_export_audit_events', 'analysis_monthly_close_queue'
            )
            AND column_name IN ('company_id', 'empresa_id')`,
      );
      expect(cols.rows).toEqual([]);
    });
  },
);
