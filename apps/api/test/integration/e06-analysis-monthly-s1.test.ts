import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  ANALYSIS_MONTHLY_RECONCILE_SERVER_LOCK_KEY,
  type MonthlyReportView,
  type MonthlyUnitView,
  type NonComparableListResponse,
} from '@geokontrol/core';
import {
  addMonthsToMonth,
  currentMonthLocal,
  lastDayOfMonth,
  previousMonth,
  retentionStartMonth,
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
const STOP_ID = '01950000-0000-7000-8000-000000000301';

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration suite - E06-S1 informe mensual de consumo, referencia y periodos',
  () => {
    let env!: IntegrationEnvironment;
    let pool: Pool;
    let app: FastifyInstance;
    let ownerId: string;
    let supervisorId: string;
    let ownerCookie: ReturnType<typeof cookieFor>;
    let supervisorCookie: ReturnType<typeof cookieFor>;
    let vendorCookie: ReturnType<typeof cookieFor>;
    let adminCookie: ReturnType<typeof cookieFor>;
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

    function midDate(m: string, day = 15): string {
      const safeDay = Math.min(day, Number(lastDayOfMonth(m).slice(-2)));
      return `${m}-${String(safeDay).padStart(2, '0')}`;
    }

    function atDay(m: string, day: number, hours = 18): string {
      return `${midDate(m, day)}T${String(hours).padStart(2, '0')}:00:00.000Z`;
    }

    async function createUnit(
      code: string,
      options: { active?: boolean; reference?: string | null } = {},
    ): Promise<string> {
      const res = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate, is_active, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $4) RETURNING id`,
        [code, `${code}-PL`, options.active ?? true, ownerId],
      );
      const unitId = res.rows[0]!.id;
      if (options.reference) {
        await pool.query(
          `UPDATE units
              SET fuel_reference_l100km = $2,
                  fuel_reference_updated_by = $3,
                  fuel_reference_updated_at = now()
            WHERE id = $1`,
          [unitId, options.reference, ownerId],
        );
      }
      return unitId;
    }

    async function insertTrip(options: {
      unitId: string;
      operationalDate: string;
      status: 'asignado' | 'en_curso' | 'cerrado' | 'cancelado';
      closedAt?: string | null;
      cancelledAt?: string | null;
      cancelReason?: string | null;
    }): Promise<string> {
      tripCounter += 1;
      const res = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, closed_at,
           close_source, cancelled_at, cancel_reason, created_by, updated_by
         )
         VALUES ($1::date, $2, $3, $4, $5, $6, $7, $6, $8, $9, $10, $11, $12, $12)
         RETURNING id`,
        [
          options.operationalDate,
          tripCounter,
          options.unitId,
          operatorId,
          options.status,
          `${options.operationalDate}T14:00:00.000Z`,
          `${options.operationalDate}T22:00:00.000Z`,
          options.closedAt ?? null,
          options.status === 'cerrado' ? 'manual' : null,
          options.cancelledAt ?? null,
          options.cancelReason ?? null,
          supervisorId,
        ],
      );
      return res.rows[0]!.id;
    }

    async function insertVerdict(
      tripId: string,
      verdict: 'completo' | 'incompleto' | 'excluido',
      options: { frozenAt?: string | null; exclusionReason?: string | null } = {},
    ): Promise<void> {
      await pool.query(
        `INSERT INTO trip_verdicts (
           trip_id, verdict, coverage_ratio, threshold, rule_version, evidence,
           evaluated_at, frozen_at, excluded_by, exclusion_reason
         )
         VALUES ($1, $2, $3, 0.8, 1, '{}'::jsonb, now(), $4, NULL, $5)`,
        [
          tripId,
          verdict,
          verdict === 'excluido' ? null : 1,
          options.frozenAt ?? null,
          options.exclusionReason ?? null,
        ],
      );
    }

    function summaryContent(
      tripId: string,
      unitId: string,
      operationalDate: string,
      overrides: {
        deviationComplete?: boolean;
        deviationReasons?: unknown[];
        timeComplete?: boolean;
        stops?: unknown[];
      } = {},
    ): Record<string, unknown> {
      return {
        tripId,
        unitId,
        operationalDate,
        routeVersion: 1,
        routeVersionId: '01950000-0000-7000-8000-000000000501',
        computedAt: atDay(operationalDate.slice(0, 7), 16),
        calculatorVersion: 2,
        verdict: {
          verdict: 'completo',
          comparable: true,
          coverageRatio: 1,
          threshold: 0.8,
          ruleVersion: 1,
          evaluatedAt: atDay(operationalDate.slice(0, 7), 16),
          frozenAt: atDay(operationalDate.slice(0, 7), 17),
          excludedBy: null,
          excludedByName: null,
          excludedAt: null,
          exclusionReason: null,
          reasons: [],
        },
        time: {
          plannedDepartureAt: `${operationalDate}T14:00:00.000Z`,
          plannedReturnAt: `${operationalDate}T22:00:00.000Z`,
          startedAt: `${operationalDate}T14:10:00.000Z`,
          closedAt: `${operationalDate}T22:20:00.000Z`,
          plannedDurationSeconds: 28800,
          actualDurationSeconds: 29400,
          departureDiffSeconds: 600,
          departureDiffMinutes: 10,
          returnDiffSeconds: 1200,
          returnDiffMinutes: 20,
          totalDiffSeconds: 900,
          totalDiffMinutes: 15,
          complete: overrides.timeComplete ?? true,
          comparable: overrides.timeComplete ?? true,
          reasons: [],
        },
        stops:
          overrides.stops ?? [
            {
              tripStopId: STOP_ID,
              sequence: 1,
              stopType: 'entrega',
              label: 'Cliente',
              lat: 21,
              lng: -101,
              etaAt: `${operationalDate}T16:00:00.000Z`,
              arrivedAt: `${operationalDate}T16:05:00.000Z`,
              arrivalDiffSeconds: 300,
              arrivalDiffMinutes: 5,
              hasEta: true,
              hasArrival: true,
              complete: true,
              comparable: true,
              reasons: [],
              orders: [],
            },
          ],
        specialStops: [],
        corridor: {
          routeVersion: 1,
          routeVersionId: '01950000-0000-7000-8000-000000000501',
          corridorWidthM: 500,
          hysteresis: { points: 2, minutes: 5, minPreferredValidPoints: 2 },
          pointCounts: { total: 10, preferredValid: 8, invalid: 1, phone: 1, localizador: 9 },
          deviation: {
            complete: overrides.deviationComplete ?? true,
            comparable: overrides.deviationComplete ?? true,
            sustainedExits: 1,
            distanceOutsideM: 1200,
            timeOutsideSeconds: 240,
            timeOutsideMinutes: 4,
            maxDistanceOutsideM: 800,
            segments: [],
            reasons: overrides.deviationReasons ?? [],
          },
        },
        freeze: {
          time: { state: 'firme', frozenAt: atDay(operationalDate.slice(0, 7), 17) },
          corridor: { state: 'firme', frozenAt: atDay(operationalDate.slice(0, 7), 17) },
          verdict: { state: 'firme', frozenAt: atDay(operationalDate.slice(0, 7), 17) },
          fuel: { state: 'firme', frozenAt: atDay(operationalDate.slice(0, 7), 17) },
        },
        reasons: [],
        inputs: {
          routeVersionId: '01950000-0000-7000-8000-000000000501',
          tripStopIds: [STOP_ID],
          orderIds: [],
          fuelSegmentIds: [],
        },
      };
    }

    function summaryFuel(totals: { liters: string; costMxn: string }): Record<string, unknown> {
      return {
        status: 'con_atribucion',
        attributionKind: 'reparto_del_tramo',
        complete: true,
        comparable: true,
        items: [],
        totals,
        openSegment: null,
        frozenAt: atDay(month, 16),
        isFrozen: true,
        reasons: [],
      };
    }

    async function insertSummary(options: {
      tripId: string;
      unitId: string;
      operationalDate: string;
      contentFrozenAt: string | null;
      fuelFrozenAt?: string | null;
      status?: 'pendiente' | 'en_calculo' | 'listo';
      content?: Record<string, unknown>;
      fuel?: Record<string, unknown>;
    }): Promise<void> {
      const status = options.status ?? 'listo';
      if (status !== 'listo') {
        await pool.query(
          `INSERT INTO analysis_trip_summaries (
             trip_id, status, requested_at, requested_reason, request_version,
             next_attempt_at, calculator_version
           )
           VALUES ($1, $2, now(), 'cierre', 1, now(), 2)
           ON CONFLICT (trip_id) DO UPDATE SET status = EXCLUDED.status, content = NULL, fuel = NULL,
             content_frozen_at = NULL, fuel_frozen_at = NULL`,
          [options.tripId, status],
        );
        return;
      }
      const content =
        options.content ??
        summaryContent(options.tripId, options.unitId, options.operationalDate);
      await pool.query(
        `INSERT INTO analysis_trip_summaries (
           trip_id, status, requested_at, requested_reason, request_version,
           calculated_at, next_attempt_at, calculator_version,
           content_frozen_at, fuel_frozen_at, content, fuel
         )
         VALUES ($1, 'listo', now(), 'cierre', 1, now(), now(), 2, $2, $3, $4::jsonb, $5::jsonb)
         ON CONFLICT (trip_id) DO UPDATE SET
           status = 'listo',
           calculated_at = now(),
           content_frozen_at = $2,
           fuel_frozen_at = $3,
           content = $4::jsonb,
           fuel = $5::jsonb`,
        [
          options.tripId,
          options.contentFrozenAt,
          options.fuelFrozenAt ?? options.contentFrozenAt,
          JSON.stringify(content),
          JSON.stringify(options.fuel ?? summaryFuel({ liters: '10.00', costMxn: '200.00' })),
        ],
      );
    }

    async function createSegmentWithPiece(options: {
      unitId: string;
      tripId: string;
      liters: string;
      costMxn: string;
      distanceM: number;
      referenceL100km: string | null;
      completeness?: 'completo' | 'incompleto' | 'sin_calcular';
      incompleteReasons?: unknown[];
      openedAt: string;
      closedAt: string;
    }): Promise<string> {
      const openLoad = await pool.query<{ id: string }>(
        `INSERT INTO fuel_loads (
           unit_id, occurred_at, captured_at, captured_by, liters, cost_mxn, is_full
         ) VALUES ($1, $2, $2, $3, $4, $5, true) RETURNING id`,
        [options.unitId, options.openedAt, supervisorId, options.liters, options.costMxn],
      );
      const closeLoad = await pool.query<{ id: string }>(
        `INSERT INTO fuel_loads (
           unit_id, occurred_at, captured_at, captured_by, liters, cost_mxn, is_full
         ) VALUES ($1, $2, $2, $3, $4, $5, true) RETURNING id`,
        [options.unitId, options.closedAt, supervisorId, options.liters, options.costMxn],
      );
      const segment = await pool.query<{ id: string }>(
        `INSERT INTO fuel_segments (
           unit_id, opened_by_load_id, closed_by_load_id, opened_at, closed_at,
           status, liters, cost_mxn, observed_distance_m, estimated_distance_m,
           distance_m, completeness, incomplete_reasons, calculated_at
         )
         VALUES ($1, $2, $3, $4, $5, 'cerrado', $6, $7, $8, 0, $8, $9, $10::jsonb, $5)
         RETURNING id`,
        [
          options.unitId,
          openLoad.rows[0]!.id,
          closeLoad.rows[0]!.id,
          options.openedAt,
          options.closedAt,
          options.liters,
          options.costMxn,
          options.distanceM,
          options.completeness ?? 'completo',
          JSON.stringify(options.incompleteReasons ?? []),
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
          options.tripId,
          options.distanceM,
          options.liters,
          options.costMxn,
          options.closedAt,
        ],
      );
      if (options.completeness === undefined || options.completeness === 'completo') {
        if (options.referenceL100km !== null) {
          await pool.query(
            `INSERT INTO fuel_segment_comparisons (
               segment_id, version, evaluated_at, reference_l100km,
               consumption_l100km, deviation_pct, is_complete, incomplete_reasons, is_current
             )
             VALUES ($1, 1, $2, $3, '7.5000', '-7.41', true, '[]'::jsonb, true)`,
            [segmentId, options.closedAt, options.referenceL100km],
          );
        }
      }
      return segmentId;
    }

    async function seedComparableTrip(options: {
      unitId: string;
      operationalDate: string;
      liters: string;
      costMxn: string;
      distanceM: number;
      reference: string | null;
      summaryMonth?: string;
    }): Promise<string> {
      const tripId = await insertTrip({
        unitId: options.unitId,
        operationalDate: options.operationalDate,
        status: 'cerrado',
        closedAt: atDay(options.operationalDate.slice(0, 7), 16, 20),
      });
      await insertVerdict(tripId, 'completo', {
        frozenAt: atDay(options.operationalDate.slice(0, 7), 18),
      });
      await insertSummary({
        tripId,
        unitId: options.unitId,
        operationalDate: options.operationalDate,
        contentFrozenAt: atDay(options.operationalDate.slice(0, 7), 18),
        fuelFrozenAt: atDay(options.operationalDate.slice(0, 7), 18),
        fuel: summaryFuel({ liters: options.liters, costMxn: options.costMxn }),
      });
      await createSegmentWithPiece({
        unitId: options.unitId,
        tripId,
        liters: options.liters,
        costMxn: options.costMxn,
        distanceM: options.distanceM,
        referenceL100km: options.reference,
        openedAt: atDay(options.operationalDate.slice(0, 7), 5),
        closedAt: atDay(options.operationalDate.slice(0, 7), 17),
      });
      return tripId;
    }

    beforeAll(async () => {
      env = await createIntegrationEnvironment();
      pool = env.pool;
      app = env.app;

      const owner = await createSessionUser(pool, {
        username: 'e06.dueno',
        fullName: 'Dueño E06',
        role: 'dueno',
        password: 'E06Password123!',
      });
      ownerId = owner.userId;
      ownerCookie = cookieFor(owner.cookie);
      const supervisor = await createSessionUser(pool, {
        username: 'e06.supervisor',
        fullName: 'Supervisora E06',
        role: 'supervisor',
        password: 'E06Password123!',
      });
      supervisorId = supervisor.userId;
      supervisorCookie = cookieFor(supervisor.cookie);
      vendorCookie = cookieFor(
        (
          await createSessionUser(pool, {
            username: 'e06.vendedor',
            fullName: 'Vendedor E06',
            role: 'vendedor',
            password: 'E06Password123!',
          })
        ).cookie,
      );
      adminCookie = cookieFor(
        (
          await createSessionUser(pool, {
            username: 'e06.admin',
            fullName: 'Admin E06',
            role: 'administrador',
            password: 'E06Password123!',
          })
        ).cookie,
      );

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
           VALUES ('Operador E06', $1, $1) RETURNING id`,
          [supervisorId],
        )
      ).rows[0]!.id;

      currentMonth = currentMonthLocal(new Date(), TZ);
      month = previousMonth(currentMonth);
      previous = previousMonth(month);
      lastYear = addMonthsToMonth(month, -12);

      u01 = await createUnit('U-01', { reference: '8.10' });
      u02 = await createUnit('U-02', { active: false, reference: null });
      u03 = await createUnit('U-03', { reference: '8.00' });
      u04 = await createUnit('U-04', { reference: '8.00' });

      // Mes base anterior: U-01 con 8.0 L/100 km.
      await seedComparableTrip({
        unitId: u01,
        operationalDate: midDate(previous, 10),
        liters: '32.00',
        costMxn: '640.00',
        distanceM: 400_000,
        reference: '8.00',
      });
      // Mismo mes del año anterior: U-01 con 8.0 L/100 km.
      await seedComparableTrip({
        unitId: u01,
        operationalDate: midDate(lastYear, 10),
        liters: '32.00',
        costMxn: '640.00',
        distanceM: 400_000,
        reference: '8.00',
      });

      // Mes objetivo: U-01 comparable 7.5 L/100 km contra referencia 8.10.
      await seedComparableTrip({
        unitId: u01,
        operationalDate: midDate(month, 10),
        liters: '30.00',
        costMxn: '600.00',
        distanceM: 400_000,
        reference: '8.10',
      });
      // Tramo incompleto del mismo mes de U-01 (fuera del consumo comparable).
      const incompleteTrip = await insertTrip({
        unitId: u01,
        operationalDate: midDate(month, 11),
        status: 'cerrado',
        closedAt: atDay(month, 11, 20),
      });
      await insertVerdict(incompleteTrip, 'completo', { frozenAt: atDay(month, 12) });
      await insertSummary({
        tripId: incompleteTrip,
        unitId: u01,
        operationalDate: midDate(month, 11),
        contentFrozenAt: atDay(month, 12),
        fuelFrozenAt: atDay(month, 12),
        fuel: summaryFuel({ liters: '62.40', costMxn: '1248.00' }),
      });
      await createSegmentWithPiece({
        unitId: u01,
        tripId: incompleteTrip,
        liters: '62.40',
        costMxn: '1248.00',
        distanceM: 700_000,
        referenceL100km: null,
        completeness: 'incompleto',
        incompleteReasons: [{ code: 'hueco_sin_estimar', tripId: null, detail: null }],
        openedAt: atDay(month, 5),
        closedAt: atDay(month, 11, 20),
      });

      // Pendiente de resumen (no bloquea cierre al vencer ventana).
      const pendingTrip = await insertTrip({
        unitId: u01,
        operationalDate: midDate(month, 12),
        status: 'cerrado',
        closedAt: atDay(month, 12, 20),
      });
      await insertVerdict(pendingTrip, 'completo', { frozenAt: atDay(month, 13) });
      // Sin congelar al vencer ventana.
      const unfrozenTrip = await insertTrip({
        unitId: u01,
        operationalDate: midDate(month, 13),
        status: 'cerrado',
        closedAt: atDay(month, 13, 20),
      });
      await insertVerdict(unfrozenTrip, 'completo', { frozenAt: atDay(month, 14) });
      await insertSummary({
        tripId: unfrozenTrip,
        unitId: u01,
        operationalDate: midDate(month, 13),
        contentFrozenAt: null,
        fuelFrozenAt: null,
      });
      // Cancelado sin métricas.
      const cancelledTrip = await insertTrip({
        unitId: u01,
        operationalDate: midDate(month, 14),
        status: 'cancelado',
        cancelledAt: atDay(month, 14, 8),
        cancelReason: 'El pedido se canceló antes de salir',
      });
      await insertVerdict(cancelledTrip, 'excluido', {
        frozenAt: atDay(month, 14, 8),
        exclusionReason: 'cancelado',
      });
      // Excluido con motivo.
      const excludedTrip = await insertTrip({
        unitId: u01,
        operationalDate: midDate(month, 15),
        status: 'cerrado',
        closedAt: atDay(month, 15, 20),
      });
      await pool.query(
        `INSERT INTO trip_verdicts (
           trip_id, verdict, coverage_ratio, threshold, rule_version, evidence,
           evaluated_at, frozen_at, excluded_by, exclusion_reason
         )
         VALUES ($1, 'excluido', NULL, 0.8, 1, '{}'::jsonb, $2, $2, $3, 'La unidad salió con carga ajena al viaje')`,
        [excludedTrip, atDay(month, 15, 21), supervisorId],
      );
      // Fuera de periodo: operational_date fuera del mes, closed_at dentro del mes.
      await insertTrip({
        unitId: u01,
        operationalDate: midDate(addMonthsToMonth(month, 1), 1),
        status: 'cerrado',
        closedAt: `${month}-${lastDayOfMonth(month).slice(-2)}T18:00:00.000Z`,
      });

      // U-02 inactiva con rastreador (vínculo vigente en el mes, dispositivo activo).
      await seedComparableTrip({
        unitId: u02,
        operationalDate: midDate(month, 10),
        liters: '40.00',
        costMxn: '800.00',
        distanceM: 400_000,
        reference: null,
      });
      const device = await pool.query<{ id: string }>(
        `INSERT INTO devices (imei, unit_id, is_active)
         VALUES ('865111111111111', $1, true) RETURNING id`,
        [u02],
      );
      await pool.query(
        `INSERT INTO device_links (device_id, unit_id, linked_at, linked_by)
         VALUES ($1, $2, $3, $4)`,
        [device.rows[0]!.id, u02, atDay(previous, 10), ownerId],
      );

      // U-04 muestra insuficiente: 1 viaje y 10 km.
      await seedComparableTrip({
        unitId: u04,
        operationalDate: midDate(month, 10),
        liters: '1.00',
        costMxn: '20.00',
        distanceM: 10_000,
        reference: '8.00',
      });
      // U-03 no tiene viajes (sin datos suficientes).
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

    it('closes base months and the target month automatically, idempotently and under lock', async () => {
      const baseYear = await reconcile({ periodMonths: [lastYear] });
      expect(baseYear.statusCode).toBe(200);
      expect(baseYear.json()).toMatchObject({ closed: 1, failed: 0 });

      const basePrevious = await reconcile({ periodMonths: [previous] });
      expect(basePrevious.statusCode).toBe(200);
      expect(basePrevious.json()).toMatchObject({ closed: 1, failed: 0 });

      const baseReasons = await pool.query<{ month: string; close_reason: string }>(
        `SELECT to_char(period_month, 'YYYY-MM') AS month, close_reason
           FROM analysis_monthly_reports
          WHERE period_month IN ($1::date, $2::date)`,
        [`${previous}-01`, `${lastYear}-01`],
      );
      expect(baseReasons.rows).toHaveLength(2);
      expect(baseReasons.rows.every((row) => row.close_reason === 'viajes_congelados')).toBe(true);

      // Lock de servidor ocupado: responde contadores en cero.
      const lockClient = await pool.connect();
      try {
        const locked = await lockClient.query<{ locked: boolean }>(
          'SELECT pg_try_advisory_lock($1) AS locked',
          [ANALYSIS_MONTHLY_RECONCILE_SERVER_LOCK_KEY],
        );
        expect(locked.rows[0]?.locked).toBe(true);
        const busy = await reconcile({ periodMonths: [month] });
        expect(busy.statusCode).toBe(200);
        expect(busy.json()).toEqual({
          closed: 0,
          remaining: 0,
          failed: 0,
          decisionsMeasured: 0,
          decisionsNextEvaluated: 0,
        });
      } finally {
        await lockClient.query('SELECT pg_advisory_unlock($1)', [
          ANALYSIS_MONTHLY_RECONCILE_SERVER_LOCK_KEY,
        ]);
        lockClient.release();
      }

      const target = await reconcile({ periodMonths: [month] });
      expect(target.statusCode).toBe(200);
      expect(target.json()).toMatchObject({ closed: 1, failed: 0 });

      const repeat = await reconcile({ periodMonths: [month] });
      expect(repeat.statusCode).toBe(200);
      expect(repeat.json()).toMatchObject({ closed: 0, failed: 0 });

      const reportRow = await pool.query<{ id: string; close_reason: string; generated_at: Date }>(
        `SELECT id, close_reason, generated_at FROM analysis_monthly_reports WHERE period_month = $1::date`,
        [`${month}-01`],
      );
      expect(reportRow.rows).toHaveLength(1);
      expect(reportRow.rows[0]!.close_reason).toBe('ventana_vencida');
      const queue = await pool.query(
        `SELECT 1 FROM analysis_monthly_close_queue WHERE period_month = $1::date`,
        [`${month}-01`],
      );
      expect(queue.rows).toHaveLength(0);
    });

    it('enforces roles, month validation and en_conciliacion without figures', async () => {
      for (const cookie of [vendorCookie, adminCookie]) {
        for (const request of [
          { method: 'GET' as const, url: `/api/v1/analysis/monthly?month=${month}` },
          { method: 'GET' as const, url: `/api/v1/analysis/monthly/units/${u01}?month=${month}` },
          { method: 'GET' as const, url: `/api/v1/analysis/monthly/non-comparables?month=${month}` },
          { method: 'GET' as const, url: `/api/v1/analysis/monthly/export?month=${month}` },
          {
            method: 'POST' as const,
            url: '/api/v1/analysis/monthly/print-audit',
            payload: { month },
          },
        ]) {
          const denied = await app.inject({ ...request, cookies: cookie });
          expect(denied.statusCode).toBe(403);
          expect(denied.json().code).toBe('FORBIDDEN');
        }
      }
      const supervisorOk = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly?month=${month}`,
        cookies: supervisorCookie,
      });
      expect(supervisorOk.statusCode).toBe(200);

      for (const [badMonth, expectedMessage] of [
        ['2026-13', 'El mes debe tener formato YYYY-MM.'],
        [addMonthsToMonth(currentMonth, 1), 'El mes no puede ser futuro.'],
        [
          addMonthsToMonth(retentionStartMonth(new Date(), TZ), -1),
          'El mes está fuera de la retención de 3 años.',
        ],
      ] as const) {
        const res = await app.inject({
          method: 'GET',
          url: `/api/v1/analysis/monthly?month=${encodeURIComponent(badMonth)}`,
          cookies: ownerCookie,
        });
        expect(res.statusCode).toBe(400);
        expect(res.json().code).toBe('VALIDATION_ERROR');
        expect(res.json().fields.month[0]).toContain(expectedMessage);
      }

      const open = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly?month=${currentMonth}`,
        cookies: ownerCookie,
      });
      expect(open.statusCode).toBe(200);
      const openBody = open.json() as MonthlyReportView;
      expect(openBody.period.status).toBe('en_conciliacion');
      expect(openBody.report).toBeNull();
      expect(openBody.period.generatedAt).toBeNull();
    });

    it('returns the immutable monthly report with reference, comparisons, coverage and states', async () => {
      // Cambiar la referencia vigente después del cierre no reescribe el informe.
      await pool.query(
        `UPDATE units SET fuel_reference_l100km = '9.99', fuel_reference_updated_at = now()
          WHERE id = $1`,
        [u01],
      );
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly?month=${month}`,
        cookies: ownerCookie,
      });
      expect(res.statusCode).toBe(200);
      const body = res.json() as MonthlyReportView;
      expect(body.filters).toEqual({ month, unitId: null });
      expect(body.period.status).toBe('cerrado');
      expect(body.period.generatedAt).not.toBeNull();
      expect(body.period.calculatorVersion).toBe(1);
      expect(body.period.reportId).toBeTruthy();
      expect(body.report).not.toBeNull();
      const report = body.report!;
      expect(report.empty).toBe(false);
      expect(report.generatedAt).toBe(body.period.generatedAt);
      expect(report.units.map((u) => u.code)).toEqual(['U-01', 'U-03', 'U-04', 'U-02']);

      const unit01 = report.units.find((u) => u.unitId === u01)!;
      expect(unit01.comparabilityState).toBe('comparable');
      expect(unit01.consumption.consumptionL100km).toBe('7.5000');
      expect(unit01.consumption.consumptionKmPerL).toBe('13.3333');
      expect(unit01.referenceL100km).toBe('8.10');
      expect(unit01.referenceKmPerL).toBe('12.3457');
      expect(unit01.consumption.deviationPct).toBe('-7.41');
      expect(unit01.consumption.deviationDirection).toBe('consume_menos');
      expect(unit01.consumption.comparisons.previousMonth.status).toBe('comparable');
      expect(unit01.consumption.comparisons.previousMonth.deltaPct).toBe('-6.25');
      expect(unit01.consumption.comparisons.previousMonth.direction).toBe('consume_menos');
      expect(unit01.consumption.comparisons.sameMonthLastYear.status).toBe('comparable');
      expect(unit01.consumption.comparisons.sameMonthLastYear.deltaPct).toBe('-6.25');
      expect(unit01.sample.comparableTrips).toBe(2);
      expect(unit01.sample.totalTrips).toBe(6);
      expect(unit01.coverage.outOfPeriodCount).toBe(1);

      const unit02 = report.units.find((u) => u.unitId === u02)!;
      expect(unit02.isActive).toBe(false);
      expect(unit02.comparabilityState).toBe('sin_referencia');
      expect(unit02.hasTracker).toBe(true);
      expect(unit02.consumption.deviationPct).toBeNull();

      const unit03 = report.units.find((u) => u.unitId === u03)!;
      expect(unit03.comparabilityState).toBe('sin_datos_suficientes');
      expect(unit03.consumption.consumptionL100km).toBeNull();

      const unit04 = report.units.find((u) => u.unitId === u04)!;
      expect(unit04.comparabilityState).toBe('muestra_insuficiente');
      expect(unit04.sample.periodDistanceKm).toBe('10.00');
      expect(unit04.consumption.consumptionL100km).not.toBeNull();
      expect(unit04.consumption.deviationPct).toBeNull();

      expect(report.unitCoverage.unitsIncluded).toBe(4);
      expect(report.unitCoverage.unitsWithData).toBe(3);
      expect(report.unitCoverage.unitsByState).toEqual({
        comparable: 1,
        sin_referencia: 1,
        muestra_insuficiente: 1,
        sin_datos_suficientes: 1,
      });
      expect(report.unitCoverage.unitsWithTracker).toBe(1);
      expect(report.unitCoverage.unitsWithTrackerComparable).toBe(0);
      expect(report.fleetContext.contextOnly).toBe(true);
      expect(report.fleetContext.consumptionL100km).toBe('8.7654');
      expect(report.fleetContext.incompleteSegmentCount).toBe(1);
      expect(report.outOfPeriod.count).toBe(1);
      expect(report.coverage.totalTrips).toBe(8);
      expect(report.coverage.outOfPeriodCount).toBe(1);
      expect(report.coverage.byReason.fuera_de_periodo).toBe(1);
      expect(report.coverage.byReason.resumen_pendiente).toBe(1);
      expect(report.coverage.byReason.sin_congelar).toBe(1);
      expect(report.coverage.byReason.cancelado).toBe(1);
      expect(report.coverage.byReason.excluido).toBe(1);

      expect(report.incompleteSegments).toHaveLength(1);
      expect(report.incompleteSegments[0]!.attributionKind).toBe('reparto_del_tramo');
      expect(report.incompleteSegments[0]!.reasonCodes).toContain('tramo_incompleto');
    });

    it('defaults to lastClosedMonth when month is omitted', async () => {
      const fleet = await app.inject({
        method: 'GET',
        url: '/api/v1/analysis/monthly',
        cookies: ownerCookie,
      });
      expect(fleet.statusCode).toBe(200);
      const fleetBody = fleet.json() as MonthlyReportView;
      expect(fleetBody.filters.month).toBe(month);
      expect(fleetBody.period.status).toBe('cerrado');

      const unit = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly/units/${u01}`,
        cookies: ownerCookie,
      });
      expect(unit.statusCode).toBe(200);
      const unitBody = unit.json() as MonthlyUnitView;
      expect(unitBody.filters.month).toBe(month);
    });

    it('serves unit detail with preserved reference, history, trips and atribution snapshot', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly/units/${u01}?month=${month}`,
        cookies: supervisorCookie,
      });
      expect(res.statusCode).toBe(200);
      const body = res.json() as MonthlyUnitView;
      expect(body.unit.code).toBe('U-01');
      expect(body.unitReport).not.toBeNull();
      const report = body.unitReport!;
      expect(report.reference).toMatchObject({
        referenceL100km: '8.10',
        hasReference: true,
        preserved: true,
        source: 'fuel_segment_comparisons',
      });
      expect(report.trips).toHaveLength(2);
      expect(report.trips.every((trip) => trip.fuel.attributionKind === 'reparto_del_tramo')).toBe(
        true,
      );
      const mainTrip = report.trips.find((trip) => trip.operationalDate === midDate(month, 10))!;
      expect(mainTrip.fuel.totals).toEqual({ liters: '30.00', costMxn: '600.00' });
      expect(mainTrip.fuel.attributionKind).toBe('reparto_del_tramo');
      const reasons = report.nonComparableTrips.map((trip) => trip.reasonCode);
      expect(reasons).toEqual(
        expect.arrayContaining([
          'resumen_pendiente',
          'sin_congelar',
          'cancelado',
          'excluido',
          'fuera_de_periodo',
        ]),
      );
      expect(report.incompleteSegments).toHaveLength(1);
      expect(body.history.map((item) => item.month)).toEqual(
        expect.arrayContaining([month, previous, lastYear]),
      );
      expect(
        body.history[0]!.month.localeCompare(
          body.history[body.history.length - 1]!.month,
        ),
      ).toBeGreaterThanOrEqual(0);

      const missing = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly/units/01950000-0000-7000-8000-000000009999?month=${month}`,
        cookies: ownerCookie,
      });
      expect(missing.statusCode).toBe(404);
      expect(missing.json().code).toBe('ANALYSIS_UNIT_NOT_FOUND');

      const fleetFiltered = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly?month=${month}&unitId=${u01}`,
        cookies: ownerCookie,
      });
      expect(fleetFiltered.statusCode).toBe(200);
      const filtered = fleetFiltered.json() as MonthlyReportView;
      expect(filtered.report!.units).toHaveLength(1);
      expect(filtered.report!.units[0]!.unitId).toBe(u01);
      expect(filtered.report!.coverage.totalTrips).toBe(8);
    });

    it('lists non comparable trips with filters, cursor pagination and counts', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly/non-comparables?month=${month}&limit=2`,
        cookies: ownerCookie,
      });
      expect(res.statusCode).toBe(200);
      const body = res.json() as NonComparableListResponse;
      expect(body.items).toHaveLength(2);
      expect(body.nextCursor).toBeTruthy();
      expect(body.counts.total).toBe(5);
      expect(body.counts.byReason.fuera_de_periodo).toBe(1);
      expect(body.counts.byReason.resumen_pendiente).toBe(1);

      const page2 = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly/non-comparables?month=${month}&limit=2&cursor=${body.nextCursor}`,
        cookies: ownerCookie,
      });
      expect(page2.statusCode).toBe(200);
      const body2 = page2.json() as NonComparableListResponse;
      expect(body2.items).toHaveLength(2);
      expect(body2.items[0]!.tripId).not.toBe(body.items[0]!.tripId);

      const filtered = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly/non-comparables?month=${month}&reason=fuera_de_periodo`,
        cookies: ownerCookie,
      });
      expect(filtered.statusCode).toBe(200);
      const filteredBody = filtered.json() as NonComparableListResponse;
      expect(filteredBody.items).toHaveLength(1);
      expect(filteredBody.items[0]!.reasonCode).toBe('fuera_de_periodo');
      expect(filteredBody.items[0]!.operationalDateOriginal).toBe(midDate(addMonthsToMonth(month, 1), 1));
      expect(filteredBody.counts.total).toBe(1);
      expect(filteredBody.counts.byReason.fuera_de_periodo).toBe(1);

      const invalidCursor = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly/non-comparables?month=${month}&cursor=${u01}`,
        cookies: ownerCookie,
      });
      expect(invalidCursor.statusCode).toBe(400);
      expect(invalidCursor.json().fields.cursor).toBeTruthy();

      const openMonth = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly/non-comparables?month=${currentMonth}`,
        cookies: ownerCookie,
      });
      expect(openMonth.statusCode).toBe(409);
      expect(openMonth.json().code).toBe('MONTHLY_PERIOD_NOT_CLOSED');
    });

    it('exports CSV and registers print audit with author, time and scope', async () => {
      const csvRes = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly/export?month=${month}`,
        cookies: ownerCookie,
      });
      expect(csvRes.statusCode).toBe(200);
      expect(csvRes.headers['content-type']).toContain('text/csv');
      expect(csvRes.headers['content-disposition']).toContain(
        `informe-mensual-${month}-flota.csv`,
      );
      expect(csvRes.headers['x-export-audit-id']).toBeTruthy();
      expect(csvRes.headers['x-export-audit-at']).toBeTruthy();
      const csv = csvRes.body;
      expect(csv).toContain('consumo_km_l');
      expect(csv).toContain('U-01');
      expect(csv).toContain('7.5000');
      expect(csv).toContain('13.3333');
      expect(csv).toContain('8.10');
      expect(csv).toContain('-7.41');
      expect(csv).toContain('muestra_insuficiente');
      expect(csv).toContain('sin_referencia');

      const audited = await pool.query<{
        format: string;
        scope: string;
        row_count: number;
        actor_id: string;
        actor_name: string;
      }>(
        `SELECT format, scope, row_count, actor_id, actor_name
           FROM analysis_export_audit_events WHERE id = $1::uuid`,
        [csvRes.headers['x-export-audit-id']],
      );
      expect(audited.rows[0]).toMatchObject({
        format: 'csv',
        scope: 'flota',
        row_count: 4,
        actor_id: ownerId,
        actor_name: 'Dueño E06',
      });

      const unitCsv = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly/export?month=${month}&unitId=${u01}`,
        cookies: supervisorCookie,
      });
      expect(unitCsv.statusCode).toBe(200);
      expect(unitCsv.headers['content-disposition']).toContain(
        `informe-mensual-${month}-unidad-U-01.csv`,
      );
      expect(unitCsv.body).toContain('viaje_id');
      expect(unitCsv.body).toContain('reparto_del_tramo');

      const printRes = await app.inject({
        method: 'POST',
        url: '/api/v1/analysis/monthly/print-audit',
        cookies: supervisorCookie,
        payload: { month, unitId: u01 },
      });
      expect(printRes.statusCode).toBe(201);
      const event = printRes.json();
      expect(event).toMatchObject({
        format: 'impresion',
        scope: 'unidad',
        unitId: u01,
        unitCode: 'U-01',
        rowCount: null,
        actorName: 'Supervisora E06',
      });

      const printRow = await pool.query<{ format: string; row_count: number | null }>(
        `SELECT format, row_count FROM analysis_export_audit_events WHERE id = $1::uuid`,
        [event.id],
      );
      expect(printRow.rows[0]).toEqual({ format: 'impresion', row_count: null });

      const openExport = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly/export?month=${currentMonth}`,
        cookies: ownerCookie,
      });
      expect(openExport.statusCode).toBe(409);
      expect(openExport.json().code).toBe('MONTHLY_PERIOD_NOT_CLOSED');
      const openPrint = await app.inject({
        method: 'POST',
        url: '/api/v1/analysis/monthly/print-audit',
        cookies: ownerCookie,
        payload: { month: currentMonth },
      });
      expect(openPrint.statusCode).toBe(409);

      const vendorExport = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly/export?month=${month}`,
        cookies: vendorCookie,
      });
      expect(vendorExport.statusCode).toBe(403);
    });

    it('does not deliver CSV or print event when audit insertion fails', async () => {
      await pool.query(
        `CREATE OR REPLACE FUNCTION e06_test_fail_audit() RETURNS trigger AS $$
         BEGIN
           RAISE EXCEPTION 'e06 audit insert failure for test';
         END;
         $$ LANGUAGE plpgsql`,
      );
      await pool.query(
        `CREATE TRIGGER e06_test_fail_audit_trigger
           BEFORE INSERT ON analysis_export_audit_events
           FOR EACH ROW EXECUTE FUNCTION e06_test_fail_audit()`,
      );
      try {
        const csv = await app.inject({
          method: 'GET',
          url: `/api/v1/analysis/monthly/export?month=${month}`,
          cookies: ownerCookie,
        });
        expect(csv.statusCode).toBe(500);
        expect(csv.body).not.toContain('consumo_km_l');
        expect(csv.headers['x-export-audit-id']).toBeUndefined();

        const print = await app.inject({
          method: 'POST',
          url: '/api/v1/analysis/monthly/print-audit',
          cookies: ownerCookie,
          payload: { month },
        });
        expect(print.statusCode).toBe(500);
        expect(print.json().code).toBe('INTERNAL_ERROR');
      } finally {
        await pool.query(
          'DROP TRIGGER IF EXISTS e06_test_fail_audit_trigger ON analysis_export_audit_events',
        );
        await pool.query('DROP FUNCTION IF EXISTS e06_test_fail_audit()');
      }
    });

    it('rejects mutations on immutable report tables and audit events', async () => {
      await expect(
        pool.query(`UPDATE analysis_monthly_reports SET method_note = 'otro' WHERE period_month = $1::date`, [
          `${month}-01`,
        ]),
      ).rejects.toThrow(/inmutable|no está permitido/i);
      await expect(
        pool.query(`DELETE FROM analysis_monthly_reports WHERE period_month = $1::date`, [
          `${month}-01`,
        ]),
      ).rejects.toThrow(/inmutable|no está permitido/i);
      await expect(
        pool.query(`UPDATE analysis_monthly_unit_reports SET unit_code = 'X' WHERE unit_id = $1`, [
          u01,
        ]),
      ).rejects.toThrow(/inmutable|no está permitido/i);
      await expect(
        pool.query(`DELETE FROM analysis_monthly_report_trips WHERE unit_id = $1`, [u01]),
      ).rejects.toThrow(/inmutable|no está permitido/i);
      await expect(
        pool.query(`UPDATE analysis_export_audit_events SET actor_name = 'otro'`),
      ).rejects.toThrow(/inmutable|no está permitido/i);
    });

    it('includes attached catalog units even when no trips exist', async () => {
      const report = await pool.query<{ unit_code: string; comparability_state: string }>(
        `SELECT unit_code, comparability_state
           FROM analysis_monthly_unit_reports
          WHERE period_month = $1::date AND unit_id = $2`,
        [`${month}-01`, u03],
      );
      expect(report.rows[0]).toEqual({
        unit_code: 'U-03',
        comparability_state: 'sin_datos_suficientes',
      });
    });

    it('closes an explicitly requested empty month with empty=true and catalog units', async () => {
      const emptyMonth = addMonthsToMonth(month, -3);
      const closed = await reconcile({ periodMonths: [emptyMonth] });
      expect(closed.statusCode).toBe(200);
      expect(closed.json()).toMatchObject({ closed: 1, failed: 0 });

      const persisted = await pool.query<{ empty: boolean }>(
        `SELECT empty FROM analysis_monthly_reports WHERE period_month = $1::date`,
        [`${emptyMonth}-01`],
      );
      expect(persisted.rows[0]?.empty).toBe(true);

      const view = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly?month=${emptyMonth}`,
        cookies: ownerCookie,
      });
      expect(view.statusCode).toBe(200);
      const body = view.json() as MonthlyReportView;
      expect(body.report?.empty).toBe(true);
      expect(body.report?.coverage.totalTrips).toBe(0);
      expect(body.report?.coverage.coverageRatio).toBeNull();
      expect(body.report?.units).toHaveLength(4);
      expect(
        body.report?.units.every((unit) => unit.comparabilityState === 'sin_datos_suficientes'),
      ).toBe(true);
    });

    it('auto-discovers a month with trips when periodMonths is omitted', async () => {
      const autoMonth = addMonthsToMonth(month, -2);
      await seedComparableTrip({
        unitId: u01,
        operationalDate: midDate(autoMonth, 10),
        liters: '30.00',
        costMxn: '600.00',
        distanceM: 400_000,
        reference: '8.10',
      });
      const first = await reconcile({ measureDecisions: true });
      expect(first.statusCode).toBe(200);
      expect(first.json()).toMatchObject({ closed: 1, failed: 0 });
      const report = await pool.query<{ close_reason: string }>(
        `SELECT close_reason FROM analysis_monthly_reports WHERE period_month = $1::date`,
        [`${autoMonth}-01`],
      );
      expect(report.rows[0]?.close_reason).toBe('viajes_congelados');

      const second = await reconcile({ measureDecisions: true });
      expect(second.statusCode).toBe(200);
      expect(second.json()).toMatchObject({ closed: 0, failed: 0 });
    });

    it('defers historical months with pending E08 summaries for up to 24 hours', async () => {
      const deferMonth = addMonthsToMonth(month, -4);
      const tripId = await insertTrip({
        unitId: u01,
        operationalDate: midDate(deferMonth, 10),
        status: 'cerrado',
        closedAt: atDay(deferMonth, 10, 20),
      });
      await insertVerdict(tripId, 'completo', { frozenAt: atDay(deferMonth, 11) });

      const deferred = await reconcile({ periodMonths: [deferMonth] });
      expect(deferred.statusCode).toBe(200);
      expect(deferred.json()).toMatchObject({ closed: 0, failed: 0 });
      const queue = await pool.query<{
        status: string;
        attempts: number;
        last_error: string | null;
        first_deferred_at: Date | null;
      }>(
        `SELECT status, attempts, last_error, first_deferred_at
           FROM analysis_monthly_close_queue WHERE period_month = $1::date`,
        [`${deferMonth}-01`],
      );
      expect(queue.rows[0]).toMatchObject({
        status: 'pendiente',
        attempts: 0,
        last_error: 'espera_resumen_e08',
      });
      expect(queue.rows[0]?.first_deferred_at).not.toBeNull();
      const noReport = await pool.query(
        `SELECT 1 FROM analysis_monthly_reports WHERE period_month = $1::date`,
        [`${deferMonth}-01`],
      );
      expect(noReport.rows).toHaveLength(0);

      await pool.query(
        `UPDATE analysis_monthly_close_queue
            SET first_deferred_at = now() - interval '25 hours',
                next_attempt_at = now() - interval '1 minute'
          WHERE period_month = $1::date`,
        [`${deferMonth}-01`],
      );
      const closed = await reconcile({ periodMonths: [deferMonth] });
      expect(closed.statusCode).toBe(200);
      expect(closed.json()).toMatchObject({ closed: 1, failed: 0 });
      const report = await pool.query(
        `SELECT 1 FROM analysis_monthly_reports WHERE period_month = $1::date`,
        [`${deferMonth}-01`],
      );
      expect(report.rows).toHaveLength(1);
    });

    it('records queue attempts and 15/30 minute backoff when the builder fails', async () => {
      const failMonth = addMonthsToMonth(month, -5);
      await seedComparableTrip({
        unitId: u01,
        operationalDate: midDate(failMonth, 10),
        liters: '30.00',
        costMxn: '600.00',
        distanceM: 400_000,
        reference: '8.10',
      });
      await pool.query(
        `CREATE OR REPLACE FUNCTION e06_test_fail_monthly_report() RETURNS trigger AS $$
         BEGIN
           RAISE EXCEPTION 'e06 monthly report insert failure for test';
         END;
         $$ LANGUAGE plpgsql`,
      );
      await pool.query(
        `CREATE TRIGGER e06_test_fail_monthly_report_trigger
           BEFORE INSERT ON analysis_monthly_reports
           FOR EACH ROW EXECUTE FUNCTION e06_test_fail_monthly_report()`,
      );
      try {
        const first = await reconcile({ periodMonths: [failMonth] });
        expect(first.statusCode).toBe(200);
        expect(first.json()).toMatchObject({ closed: 0, failed: 1 });
        const queue1 = await pool.query<{
          status: string;
          attempts: number;
          last_error: string | null;
          next_attempt_at: Date;
        }>(
          `SELECT status, attempts, last_error, next_attempt_at
             FROM analysis_monthly_close_queue WHERE period_month = $1::date`,
          [`${failMonth}-01`],
        );
        expect(queue1.rows[0]).toMatchObject({ status: 'pendiente', attempts: 1 });
        expect(queue1.rows[0]?.last_error).toContain('e06 monthly report insert failure');
        const delta1 = new Date(queue1.rows[0]!.next_attempt_at).getTime() - Date.now();
        expect(delta1).toBeGreaterThan(10 * 60_000);
        expect(delta1).toBeLessThan(20 * 60_000);

        await pool.query(
          `UPDATE analysis_monthly_close_queue
              SET next_attempt_at = now() - interval '1 minute'
            WHERE period_month = $1::date`,
          [`${failMonth}-01`],
        );
        const second = await reconcile({ periodMonths: [failMonth] });
        expect(second.statusCode).toBe(200);
        expect(second.json()).toMatchObject({ closed: 0, failed: 1 });
        const queue2 = await pool.query<{ attempts: number; next_attempt_at: Date }>(
          `SELECT attempts, next_attempt_at
             FROM analysis_monthly_close_queue WHERE period_month = $1::date`,
          [`${failMonth}-01`],
        );
        expect(queue2.rows[0]?.attempts).toBe(2);
        const delta2 = new Date(queue2.rows[0]!.next_attempt_at).getTime() - Date.now();
        expect(delta2).toBeGreaterThan(25 * 60_000);
        expect(delta2).toBeLessThan(35 * 60_000);
      } finally {
        await pool.query(
          'DROP TRIGGER IF EXISTS e06_test_fail_monthly_report_trigger ON analysis_monthly_reports',
        );
        await pool.query('DROP FUNCTION IF EXISTS e06_test_fail_monthly_report()');
      }
      await pool.query(
        `UPDATE analysis_monthly_close_queue
            SET next_attempt_at = now() - interval '1 minute'
          WHERE period_month = $1::date`,
        [`${failMonth}-01`],
      );
      const closed = await reconcile({ periodMonths: [failMonth] });
      expect(closed.statusCode).toBe(200);
      expect(closed.json()).toMatchObject({ closed: 1, failed: 0 });
      const queueAfter = await pool.query(
        `SELECT 1 FROM analysis_monthly_close_queue WHERE period_month = $1::date`,
        [`${failMonth}-01`],
      );
      expect(queueAfter.rows).toHaveLength(0);
    });
  },
);
