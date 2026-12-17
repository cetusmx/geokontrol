import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  getTodayInTimezone,
  type FleetFuelSummary,
  type FuelSegmentDetail,
  type FuelUnitListResponse,
} from '@geokontrol/core';
import { l100kmToKmPerL } from '@geokontrol/fuel';
import { loadFuelOverview } from '../../src/fuel/overview.js';
import { loadFuelSegmentDetail } from '../../src/fuel/segments.js';
import {
  TEST_DB_URL,
  cookieFor,
  createIntegrationEnvironment,
  createSessionUser,
  type IntegrationEnvironment,
} from '../support/index.js';

const APP_TIMEZONE = 'America/Mexico_City';

function shiftCalendarDate(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const shifted = new Date(Date.UTC(year!, month! - 1, day! + days));
  return [
    String(shifted.getUTCFullYear()).padStart(4, '0'),
    String(shifted.getUTCMonth() + 1).padStart(2, '0'),
    String(shifted.getUTCDate()).padStart(2, '0'),
  ].join('-');
}

function defaultOverviewRange(): { from: string; to: string } {
  const today = getTodayInTimezone(APP_TIMEZONE);
  return { from: shiftCalendarDate(today, -29), to: today };
}

function localNoon(date: string): Date {
  return new Date(`${date}T18:00:00.000Z`);
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function withPausedPool(
  pool: Pool,
  match: RegExp,
): Promise<{
  wrapped: Pool;
  started: Promise<void>;
  release: () => void;
  statements: string[];
}> {
  const started = deferred();
  const gate = deferred();
  const statements: string[] = [];
  let paused = false;
  const wrapped = {
    connect: async () => {
      const client = await pool.connect();
      return {
        query: async (text: string, params?: unknown[]) => {
          statements.push(text);
          const result = await client.query(text, params as never);
          if (!paused && match.test(text)) {
            paused = true;
            started.resolve();
            await gate.promise;
          }
          return result;
        },
        release: () => client.release(),
      };
    },
  } as unknown as Pool;
  return {
    wrapped,
    started: started.promise,
    release: gate.resolve,
    statements,
  };
}

async function waitForSignal(signal: Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      signal,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error('La lectura no alcanzó el punto de pausa.')),
          5_000,
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration suite - E04-S4 unidades de filtro y vista global',
  () => {
    let env!: IntegrationEnvironment;
    let pool: Pool;
    let app: FastifyInstance;

    let supervisorId: string;
    let supervisorCookie: ReturnType<typeof cookieFor>;
    let duenoCookie: ReturnType<typeof cookieFor>;
    let adminId: string;
    let adminCookie: ReturnType<typeof cookieFor>;

    beforeAll(async () => {
      env = await createIntegrationEnvironment();
      pool = env.pool;
      app = env.app;

      const supervisor = await createSessionUser(pool, {
        username: 'v.supervisor',
        fullName: 'Supervisora Vista Global',
        role: 'supervisor',
        password: 'VistaPass123!',
      });
      supervisorId = supervisor.userId;
      supervisorCookie = cookieFor(supervisor.cookie);
      duenoCookie = cookieFor(
        (
          await createSessionUser(pool, {
            username: 'v.dueno',
            fullName: 'Dueña Vista Global',
            role: 'dueno',
            password: 'VistaPass123!',
          })
        ).cookie,
      );
      const admin = await createSessionUser(pool, {
        username: 'v.admin',
        fullName: 'Admin Vista Global',
        role: 'administrador',
        password: 'VistaPass123!',
      });
      adminId = admin.userId;
      adminCookie = cookieFor(admin.cookie);
    }, 120_000);

    afterAll(async () => {
      await env?.close();
    }, 30_000);

    async function makeUnit(
      code: string,
      options: { isActive?: boolean; reference?: string | null } = {},
    ): Promise<string> {
      const res = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate, is_active, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $4) RETURNING id`,
        [code, `${code}-PL`, options.isActive ?? true, adminId],
      );
      const unitId = res.rows[0]!.id;
      if (options.reference) {
        await pool.query(
          `UPDATE units
              SET fuel_reference_l100km = $2,
                  fuel_reference_updated_by = $3,
                  fuel_reference_updated_at = now()
            WHERE id = $1`,
          [unitId, options.reference, adminId],
        );
      }
      return unitId;
    }

    async function insertClosedSegment(input: {
      unitId: string;
      closedAt: Date;
      liters: string;
      costMxn?: string;
      distanceM: number;
      completeness: 'completo' | 'incompleto' | 'sin_calcular';
      reasons?: unknown[];
      referenceL100km: string | null;
      consumptionL100km: string | null;
      deviationPct: string | null;
      isComplete: boolean;
      comparisonReasons?: unknown[];
      skipComparison?: boolean;
    }): Promise<string> {
      const openedAt = new Date(input.closedAt.getTime() - 3_600_000);
      const opened = (
        await pool.query<{ id: string }>(
          `INSERT INTO fuel_loads (
             unit_id, occurred_at, captured_at, captured_by, liters, cost_mxn, is_full, version
           )
           VALUES ($1, $2, $2, $3, 20.00, 500.00, true, 1) RETURNING id`,
          [input.unitId, openedAt, supervisorId],
        )
      ).rows[0]!.id;
      const closed = (
        await pool.query<{ id: string }>(
          `INSERT INTO fuel_loads (
             unit_id, occurred_at, captured_at, captured_by, liters, cost_mxn, is_full, version
           )
           VALUES ($1, $2, $2, $3, $4, $5, true, 1) RETURNING id`,
          [
            input.unitId,
            input.closedAt,
            supervisorId,
            input.liters,
            input.costMxn ?? '500.00',
          ],
        )
      ).rows[0]!.id;
      const segment = (
        await pool.query<{ id: string }>(
          `INSERT INTO fuel_segments (
             unit_id, opened_by_load_id, closed_by_load_id, opened_at, closed_at,
             status, liters, cost_mxn, observed_distance_m, estimated_distance_m,
             distance_m, completeness, incomplete_reasons, calculated_at
           )
           VALUES ($1, $2, $3, $4, $5, 'cerrado', $6, $7, $8, 0, $8, $9, $10::jsonb, now())
           RETURNING id`,
          [
            input.unitId,
            opened,
            closed,
            openedAt,
            input.closedAt,
            input.liters,
            input.costMxn ?? '500.00',
            input.distanceM,
            input.completeness,
            JSON.stringify(input.reasons ?? []),
          ],
        )
      ).rows[0]!.id;
      if (!input.skipComparison) {
        await pool.query(
          `INSERT INTO fuel_segment_comparisons (
             segment_id, version, evaluated_at, reference_l100km, consumption_l100km,
             deviation_pct, is_complete, incomplete_reasons, is_current
           )
           VALUES ($1, 1, now(), $2, $3, $4, $5, $6::jsonb, true)`,
          [
            segment,
            input.referenceL100km,
            input.consumptionL100km,
            input.deviationPct,
            input.isComplete,
            JSON.stringify(input.comparisonReasons ?? input.reasons ?? []),
          ],
        );
      }
      return segment;
    }

    it('devuelve unidades para filtros y la vista global con promedio ponderado, acumulados y filtros', async () => {
      const today = getTodayInTimezone(APP_TIMEZONE);
      const day = (offset: number) => shiftCalendarDate(today, offset);
      const date10 = day(-5);
      const date11 = day(-4);
      const date12 = day(-3);
      const date13 = day(-2);
      const unit1 = await makeUnit('OV-01', { isActive: true, reference: '8.20' });
      const unit2 = await makeUnit('OV-02', { isActive: true });
      const unit3 = await makeUnit('OV-03', { isActive: false, reference: '10.00' });
      const unit4 = await makeUnit('OV-04', { isActive: true });

      await insertClosedSegment({
        unitId: unit1,
        closedAt: localNoon(date10),
        liters: '40.00',
        distanceM: 500_000,
        completeness: 'completo',
        referenceL100km: '8.20',
        consumptionL100km: '8.0000',
        deviationPct: '-2.44',
        isComplete: true,
      });
      const seg2 = await insertClosedSegment({
        unitId: unit2,
        closedAt: localNoon(date11),
        liters: '30.00',
        distanceM: 300_000,
        completeness: 'completo',
        referenceL100km: null,
        consumptionL100km: '10.0000',
        deviationPct: null,
        isComplete: false,
        comparisonReasons: [{ code: 'sin_referencia', tripId: null, detail: null }],
      });
      await insertClosedSegment({
        unitId: unit3,
        closedAt: localNoon(date12),
        liters: '20.00',
        distanceM: 200_000,
        completeness: 'completo',
        referenceL100km: '10.00',
        consumptionL100km: '10.0000',
        deviationPct: '0.00',
        isComplete: true,
      });
      const seg4 = await insertClosedSegment({
        unitId: unit1,
        closedAt: localNoon(date13),
        liters: '10.00',
        distanceM: 100_000,
        completeness: 'incompleto',
        reasons: [{ code: 'viaje_incompleto', tripId: null, detail: null }],
        referenceL100km: '8.20',
        consumptionL100km: '10.0000',
        deviationPct: null,
        isComplete: false,
        comparisonReasons: [{ code: 'viaje_incompleto', tripId: null, detail: null }],
      });

      const unitsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/fuel/units',
        cookies: supervisorCookie,
      });
      expect(unitsRes.statusCode, unitsRes.body).toBe(200);
      const unitsBody = unitsRes.json() as FuelUnitListResponse;
      expect(unitsBody.items.map((unit) => unit.code)).toEqual([
        'OV-01',
        'OV-02',
        'OV-04',
        'OV-03',
      ]);
      expect(unitsBody.items.map((unit) => unit.isActive)).toEqual([true, true, true, false]);
      expect(unitsBody.items.find((unit) => unit.id === unit3)).toMatchObject({
        plate: 'OV-03-PL',
      });
      const duenoUnits = await app.inject({
        method: 'GET',
        url: '/api/v1/fuel/units',
        cookies: duenoCookie,
      });
      expect(duenoUnits.statusCode, duenoUnits.body).toBe(200);
      const adminUnits = await app.inject({
        method: 'GET',
        url: '/api/v1/fuel/units',
        cookies: adminCookie,
      });
      expect(adminUnits.statusCode).toBe(403);

      const overviewRes = await app.inject({
        method: 'GET',
        url: '/api/v1/fuel/overview',
        cookies: supervisorCookie,
      });
      expect(overviewRes.statusCode, overviewRes.body).toBe(200);
      const overview = overviewRes.json() as FleetFuelSummary;
      const defaultRange = defaultOverviewRange();
      expect(overview.filters).toEqual({
        unitId: null,
        from: defaultRange.from,
        to: defaultRange.to,
      });
      expect(overview.fleet).toEqual({
        averageL100km: '9.0000',
        averageKmPerL: l100kmToKmPerL('9.0000'),
        totalDistanceM: 1_000_000,
        totalLiters: '90.00',
        segmentCount: 3,
        incompleteSegmentCount: 1,
      });
      expect(overview.incompleteSegments.map((segment) => segment.id)).toEqual([seg4]);
      expect(overview.incompleteSegments[0]).toMatchObject({
        unitId: unit1,
        unitCode: 'OV-01',
        completeness: 'incompleto',
        incompleteReasons: [{ code: 'viaje_incompleto', tripId: null, detail: null }],
      });
      expect(overview.incompleteSegments[0]!.comparison).toMatchObject({
        referenceL100km: '8.20',
        referenceKmPerL: l100kmToKmPerL('8.20'),
        isComplete: false,
      });

      const byId = new Map(overview.units.map((unit) => [unit.unitId, unit]));
      expect(byId.get(unit1)).toMatchObject({
        code: 'OV-01',
        isActive: true,
        referenceL100km: '8.20',
        referenceKmPerL: l100kmToKmPerL('8.20'),
        hasReference: true,
        closedSegmentCount: 2,
        completeSegmentCount: 1,
        incompleteSegmentCount: 1,
        totalDistanceM: 500_000,
        totalLiters: '40.00',
        consumptionL100km: '8.0000',
        consumptionKmPerL: l100kmToKmPerL('8.0000'),
        latestSegment: {
          segmentId: seg4,
          closedAt: localNoon(date13).toISOString(),
          comparison: expect.objectContaining({
            referenceL100km: '8.20',
            isComplete: false,
            isCurrent: true,
          }),
        },
      });
      expect(byId.get(unit2)).toMatchObject({
        code: 'OV-02',
        referenceL100km: null,
        referenceKmPerL: null,
        hasReference: false,
        closedSegmentCount: 1,
        completeSegmentCount: 1,
        incompleteSegmentCount: 0,
        totalDistanceM: 300_000,
        totalLiters: '30.00',
        consumptionL100km: '10.0000',
        consumptionKmPerL: l100kmToKmPerL('10.0000'),
        latestSegment: {
          segmentId: seg2,
          comparison: expect.objectContaining({
            referenceL100km: null,
            isComplete: false,
          }),
        },
      });
      expect(byId.get(unit3)).toMatchObject({
        code: 'OV-03',
        isActive: false,
        hasReference: true,
        consumptionL100km: '10.0000',
        completeSegmentCount: 1,
      });
      expect(byId.get(unit4)).toMatchObject({
        code: 'OV-04',
        closedSegmentCount: 0,
        completeSegmentCount: 0,
        incompleteSegmentCount: 0,
        totalDistanceM: 0,
        totalLiters: '0.00',
        consumptionL100km: null,
        consumptionKmPerL: null,
        latestSegment: null,
      });
      expect(overview.units.map((unit) => unit.unitId)).toEqual([
        unit1,
        unit2,
        unit4,
        unit3,
      ]);

      const byUnit = await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/overview?unitId=${unit1}`,
        cookies: duenoCookie,
      });
      expect(byUnit.statusCode, byUnit.body).toBe(200);
      const unitOverview = byUnit.json() as FleetFuelSummary;
      expect(unitOverview.filters.unitId).toBe(unit1);
      expect(unitOverview.units.map((unit) => unit.unitId)).toEqual([unit1]);
      expect(unitOverview.fleet).toEqual({
        averageL100km: '8.0000',
        averageKmPerL: l100kmToKmPerL('8.0000'),
        totalDistanceM: 500_000,
        totalLiters: '40.00',
        segmentCount: 1,
        incompleteSegmentCount: 1,
      });
      expect(unitOverview.incompleteSegments.map((segment) => segment.id)).toEqual([seg4]);

      const byDate = await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/overview?from=${date12}&to=${date12}`,
        cookies: supervisorCookie,
      });
      expect(byDate.statusCode, byDate.body).toBe(200);
      const dateOverview = byDate.json() as FleetFuelSummary;
      expect(dateOverview.filters).toEqual({
        unitId: null,
        from: date12,
        to: date12,
      });
      expect(dateOverview.fleet).toEqual({
        averageL100km: '10.0000',
        averageKmPerL: l100kmToKmPerL('10.0000'),
        totalDistanceM: 200_000,
        totalLiters: '20.00',
        segmentCount: 1,
        incompleteSegmentCount: 0,
      });
      expect(dateOverview.incompleteSegments).toEqual([]);
      const dateById = new Map(dateOverview.units.map((unit) => [unit.unitId, unit]));
      expect(dateById.get(unit3)).toMatchObject({
        closedSegmentCount: 1,
        completeSegmentCount: 1,
        latestSegment: {
          comparison: expect.objectContaining({ referenceL100km: '10.00' }),
        },
      });
      expect(dateById.get(unit1)).toMatchObject({
        closedSegmentCount: 0,
        completeSegmentCount: 0,
        incompleteSegmentCount: 0,
        consumptionL100km: null,
        latestSegment: null,
      });

      const adminOverview = await app.inject({
        method: 'GET',
        url: '/api/v1/fuel/overview',
        cookies: adminCookie,
      });
      expect(adminOverview.statusCode).toBe(403);
      const invalidRange = await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/overview?from=${day(1)}&to=${day(-1)}`,
        cookies: supervisorCookie,
      });
      expect(invalidRange.statusCode).toBe(400);
      expect(invalidRange.json().code).toBe('VALIDATION_ERROR');
      expect(invalidRange.json().fields).toMatchObject({
        from: [expect.any(String)],
        to: [expect.any(String)],
      });

      // 18:00Z de date13 es 12:00 local de date13 y entra en date13.
      const localDay = await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/overview?from=${date13}&to=${date13}`,
        cookies: supervisorCookie,
      });
      expect(localDay.statusCode, localDay.body).toBe(200);
      expect((localDay.json() as FleetFuelSummary).incompleteSegments.map((item) => item.id)).toEqual([
        seg4,
      ]);
    });

    it('aplica los filtros de fecha en la zona local y lista aparte los cerrados sin calcular', async () => {
      const today = getTodayInTimezone(APP_TIMEZONE);
      const localDate = shiftCalendarDate(today, -3);
      const nextDate = shiftCalendarDate(today, -2);
      const pendingDate = shiftCalendarDate(today, -1);
      const localUnit = await makeUnit('OV-05', { isActive: true, reference: '10.00' });
      const localSegment = await insertClosedSegment({
        unitId: localUnit,
        // 03:00 UTC del día siguiente = 21:00 local del día anterior en America/Mexico_City.
        closedAt: new Date(`${nextDate}T03:00:00.000Z`),
        liters: '10.00',
        distanceM: 100_000,
        completeness: 'completo',
        referenceL100km: '10.00',
        consumptionL100km: '10.0000',
        deviationPct: '0.00',
        isComplete: true,
      });

      const localDay12 = await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/overview?unitId=${localUnit}&from=${localDate}&to=${localDate}`,
        cookies: supervisorCookie,
      });
      expect(localDay12.statusCode, localDay12.body).toBe(200);
      const day12 = localDay12.json() as FleetFuelSummary;
      expect(day12.fleet.segmentCount).toBe(1);
      expect(day12.units[0]?.latestSegment?.segmentId).toBe(localSegment);

      const localDay13 = await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/overview?unitId=${localUnit}&from=${nextDate}&to=${nextDate}`,
        cookies: supervisorCookie,
      });
      expect(localDay13.statusCode, localDay13.body).toBe(200);
      const day13 = localDay13.json() as FleetFuelSummary;
      expect(day13.fleet.segmentCount).toBe(0);
      expect(day13.fleet.averageL100km).toBeNull();
      expect(day13.units[0]?.latestSegment).toBeNull();

      const pendingUnit = await makeUnit('OV-06', { isActive: true, reference: '9.00' });
      const pendingSegment = await insertClosedSegment({
        unitId: pendingUnit,
        closedAt: localNoon(pendingDate),
        liters: '10.00',
        distanceM: 100_000,
        completeness: 'sin_calcular',
        referenceL100km: null,
        consumptionL100km: null,
        deviationPct: null,
        isComplete: false,
        skipComparison: true,
      });
      const pending = await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/overview?unitId=${pendingUnit}`,
        cookies: supervisorCookie,
      });
      expect(pending.statusCode, pending.body).toBe(200);
      const pendingOverview = pending.json() as FleetFuelSummary;
      expect(pendingOverview.fleet).toEqual({
        averageL100km: null,
        averageKmPerL: null,
        totalDistanceM: 0,
        totalLiters: '0.00',
        segmentCount: 0,
        incompleteSegmentCount: 1,
      });
      expect(pendingOverview.incompleteSegments.map((segment) => segment.id)).toEqual([
        pendingSegment,
      ]);
      expect(pendingOverview.incompleteSegments[0]).toMatchObject({
        completeness: 'sin_calcular',
        comparison: null,
      });
      expect(pendingOverview.units[0]).toMatchObject({
        closedSegmentCount: 1,
        completeSegmentCount: 0,
        incompleteSegmentCount: 1,
        consumptionL100km: null,
        latestSegment: null,
      });
    });

    it('aplica 30 días locales por defecto y valida rango explícito de ambos extremos y máximo 366 días', async () => {
      const today = getTodayInTimezone(APP_TIMEZONE);
      const unitId = await makeUnit('OV-07', { isActive: true, reference: '10.00' });
      const insertCompleteAt = (date: string) =>
        insertClosedSegment({
          unitId,
          closedAt: localNoon(date),
          liters: '10.00',
          distanceM: 100_000,
          completeness: 'completo',
          referenceL100km: '10.00',
          consumptionL100km: '10.0000',
          deviationPct: '0.00',
          isComplete: true,
        });
      const todaySegment = await insertCompleteAt(today);
      await insertCompleteAt(shiftCalendarDate(today, -30));
      await insertCompleteAt(shiftCalendarDate(today, -365));

      const defaultRes = await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/overview?unitId=${unitId}`,
        cookies: supervisorCookie,
      });
      expect(defaultRes.statusCode, defaultRes.body).toBe(200);
      const defaultBody = defaultRes.json() as FleetFuelSummary & Record<string, unknown>;
      expect(Object.keys(defaultBody).sort()).toEqual([
        'filters',
        'fleet',
        'generatedAt',
        'incompleteSegments',
        'units',
      ]);
      expect(defaultBody.filters).toEqual({
        unitId,
        from: shiftCalendarDate(today, -29),
        to: today,
      });
      expect(defaultBody.fleet.segmentCount).toBe(1);
      expect(defaultBody.units.find((unit) => unit.unitId === unitId)?.latestSegment?.segmentId).toBe(
        todaySegment,
      );

      const maxRangeRes = await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/overview?unitId=${unitId}&from=${shiftCalendarDate(
          today,
          -365,
        )}&to=${today}`,
        cookies: supervisorCookie,
      });
      expect(maxRangeRes.statusCode, maxRangeRes.body).toBe(200);
      const maxRangeBody = maxRangeRes.json() as FleetFuelSummary;
      expect(maxRangeBody.filters).toEqual({
        unitId,
        from: shiftCalendarDate(today, -365),
        to: today,
      });
      expect(maxRangeBody.fleet.segmentCount).toBe(3);

      const tooLong = await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/overview?unitId=${unitId}&from=${shiftCalendarDate(
          today,
          -366,
        )}&to=${today}`,
        cookies: supervisorCookie,
      });
      expect(tooLong.statusCode, tooLong.body).toBe(400);
      expect(tooLong.json()).toMatchObject({
        code: 'VALIDATION_ERROR',
        fields: { from: [expect.any(String)], to: [expect.any(String)] },
      });

      for (const url of [
        `/api/v1/fuel/overview?unitId=${unitId}&from=${today}`,
        `/api/v1/fuel/overview?unitId=${unitId}&to=${today}`,
      ]) {
        const incompleteRange = await app.inject({
          method: 'GET',
          url,
          cookies: supervisorCookie,
        });
        expect(incompleteRange.statusCode, incompleteRange.body).toBe(400);
        expect(incompleteRange.json()).toMatchObject({
          code: 'VALIDATION_ERROR',
          fields: { from: [expect.any(String)], to: [expect.any(String)] },
        });
      }
    });

    it('lee la vista global en una instantánea REPEATABLE READ READ ONLY', async () => {
      const today = getTodayInTimezone(APP_TIMEZONE);
      const unitId = await makeUnit('OV-S1', { isActive: true, reference: '8.20' });
      const originalSegment = await insertClosedSegment({
        unitId,
        closedAt: localNoon(today),
        liters: '40.00',
        distanceM: 500_000,
        completeness: 'completo',
        referenceL100km: '8.20',
        consumptionL100km: '8.0000',
        deviationPct: '-2.44',
        isComplete: true,
      });
      const paused = await withPausedPool(pool, /FROM units u/);
      const pending = loadFuelOverview(paused.wrapped, {
        unitId,
        appTimezone: APP_TIMEZONE,
      });
      try {
        await waitForSignal(paused.started);
        await insertClosedSegment({
          unitId,
          closedAt: new Date(localNoon(today).getTime() + 60_000),
          liters: '20.00',
          distanceM: 200_000,
          completeness: 'completo',
          referenceL100km: '8.20',
          consumptionL100km: '10.0000',
          deviationPct: '21.95',
          isComplete: true,
        });
        await pool.query(
          `UPDATE fuel_segment_comparisons
              SET consumption_l100km = '12.0000',
                  deviation_pct = '46.34'
            WHERE segment_id = $1 AND is_current`,
          [originalSegment],
        );
        await pool.query(`UPDATE units SET fuel_reference_l100km = '9.50' WHERE id = $1`, [
          unitId,
        ]);
      } finally {
        paused.release();
      }
      const overview = await pending;

      expect(
        paused.statements.some(
          (sql) => sql.includes('REPEATABLE READ') && sql.includes('READ ONLY'),
        ),
      ).toBe(true);
      expect(overview.fleet.segmentCount).toBe(1);
      expect(overview.fleet.totalDistanceM).toBe(500_000);
      expect(overview.fleet.totalLiters).toBe('40.00');
      const unitSummary = overview.units.find((unit) => unit.unitId === unitId);
      expect(unitSummary?.closedSegmentCount).toBe(1);
      expect(unitSummary?.latestSegment?.segmentId).toBe(originalSegment);
      expect(unitSummary?.latestSegment?.comparison).toMatchObject({
        consumptionL100km: '8.0000',
        deviationPct: '-2.44',
      });
      expect(unitSummary?.referenceL100km).toBe('8.20');
    });

    it('lee el detalle de tramo en su propia instantánea REPEATABLE READ READ ONLY', async () => {
      const today = getTodayInTimezone(APP_TIMEZONE);
      const unitId = await makeUnit('OV-S2', { isActive: true, reference: '8.20' });
      const segmentId = await insertClosedSegment({
        unitId,
        closedAt: localNoon(today),
        liters: '40.00',
        distanceM: 500_000,
        completeness: 'completo',
        referenceL100km: '8.20',
        consumptionL100km: '8.0000',
        deviationPct: '-2.44',
        isComplete: true,
      });
      const closedLoadId = (
        await pool.query<{ closed_by_load_id: string }>(
          `SELECT closed_by_load_id FROM fuel_segments WHERE id = $1`,
          [segmentId],
        )
      ).rows[0]!.closed_by_load_id;
      const operatorId = (
        await pool.query<{ id: string }>(
          `INSERT INTO operators (full_name, created_by, updated_by)
           VALUES ('Operador Snapshot OV', $1, $1) RETURNING id`,
          [supervisorId],
        )
      ).rows[0]!.id;
      const tripId = (
        await pool.query<{ id: string }>(
          `INSERT INTO trips (
             operational_date, trip_number, unit_id, operator_id, status,
             planned_departure_at, planned_return_at, started_at, closed_at,
             created_by, updated_by
           )
           VALUES ('2026-01-01', 701, $1, $2, 'cerrado', now(), now(), now(), now(), $3, $3)
           RETURNING id`,
          [unitId, operatorId, supervisorId],
        )
      ).rows[0]!.id;
      await pool.query(
        `INSERT INTO fuel_segment_trips (
           segment_id, trip_id, portion, distance_observed_m, distance_estimated_m,
           distance_m, share_ratio, liters_attributed, cost_mxn_attributed, verdict
         )
         VALUES ($1, $2, 'completa', 1234, 0, 1234, 1, '40.00', '1000.00', 'completo')`,
        [segmentId, tripId],
      );

      const paused = await withPausedPool(pool, /FROM fuel_segments s/);
      const pending = loadFuelSegmentDetail(paused.wrapped, segmentId);
      try {
        await waitForSignal(paused.started);
        await pool.query(`UPDATE fuel_loads SET liters = '99.00' WHERE id = $1`, [closedLoadId]);
        await pool.query(`UPDATE fuel_segments SET liters = '99.00' WHERE id = $1`, [segmentId]);
        await pool.query(
          `UPDATE fuel_segment_comparisons SET is_current = false WHERE segment_id = $1`,
          [segmentId],
        );
        await pool.query(
          `INSERT INTO fuel_segment_comparisons (
             segment_id, version, evaluated_at, reference_l100km, consumption_l100km,
             deviation_pct, is_complete, incomplete_reasons, is_current
           )
           VALUES ($1, 2, now(), '8.20', '12.0000', '46.34', true, '[]'::jsonb, true)`,
          [segmentId],
        );
        await pool.query(
          `UPDATE fuel_segment_trips
              SET distance_observed_m = 999, distance_m = 999
            WHERE segment_id = $1`,
          [segmentId],
        );
      } finally {
        paused.release();
      }
      const detail: FuelSegmentDetail = await pending;

      expect(
        paused.statements.some(
          (sql) => sql.includes('REPEATABLE READ') && sql.includes('READ ONLY'),
        ),
      ).toBe(true);
      expect(detail.segment.liters).toBe('40.00');
      expect(detail.segment.comparison?.version).toBe(1);
      expect(detail.segment.comparison?.consumptionL100km).toBe('8.0000');
      expect(detail.loads.find((load) => load.id === closedLoadId)?.liters).toBe('40.00');
      expect(detail.trips).toHaveLength(1);
      expect(detail.trips[0]).toMatchObject({
        tripId,
        portion: 'completa',
        distanceObservedM: 1234,
        distanceM: 1234,
      });
    });
  },
);
