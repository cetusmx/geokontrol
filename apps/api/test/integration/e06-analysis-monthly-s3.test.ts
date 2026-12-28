import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  MONTHLY_TRIP_REASON_CODES,
  type MonthlyReportView,
  type MonthlyUnitView,
  type NonComparableListResponse,
  type NonComparableTripRow,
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
const STOP_ID = '01950000-0000-7000-8000-000000000301';

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration suite - E06-S3 no comparables, muestra mínima y cobertura',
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
    let u06: string;
    let month!: string;
    let previous!: string;
    let customMonth!: string;
    let emptyMonth!: string;
    let currentMonth!: string;
    let tripCounter = 0;
    let osrmCalls = 0;
    const tripIdsByReason = new Map<string, string>();
    let u01ComparableTripId = '';
    let u01LoadTripId = '';
    let excludedTripId = '';
    let excludedAtIso = '';
    let cancelledTripId = '';
    let outOfPeriodTripId = '';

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
      startedAt?: string | null;
    }): Promise<string> {
      tripCounter += 1;
      const defaultClosedAt =
        options.status === 'cerrado'
          ? (options.closedAt ?? atDay(options.operationalDate.slice(0, 7), 16, 20))
          : options.closedAt ?? null;
      const res = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, closed_at,
           close_source, cancelled_at, cancel_reason, created_by, updated_by
         )
         VALUES ($1::date, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13)
         RETURNING id`,
        [
          options.operationalDate,
          tripCounter,
          options.unitId,
          operatorId,
          options.status,
          `${options.operationalDate}T14:00:00.000Z`,
          `${options.operationalDate}T22:00:00.000Z`,
          options.startedAt ??
            (options.status === 'asignado'
              ? null
              : `${options.operationalDate}T14:10:00.000Z`),
          defaultClosedAt,
          options.status === 'cerrado' ? 'manual' : null,
          options.cancelledAt ?? null,
          options.cancelReason ?? null,
          supervisorId,
        ],
      );
      return res.rows[0]!.id;
    }

    async function insertDeliveryStop(tripId: string): Promise<void> {
      await pool.query(
        `INSERT INTO trip_stops (trip_id, sequence, stop_type, label, lat, lng)
         VALUES ($1, 1, 'entrega', 'Cliente', 21, -101)`,
        [tripId],
      );
    }

    async function insertVerdict(
      tripId: string,
      verdict: 'completo' | 'incompleto' | 'excluido',
      options: {
        evaluatedAt?: string | null;
        frozenAt?: string | null;
        excludedBy?: string | null;
        exclusionReason?: string | null;
      } = {},
    ): Promise<void> {
      await pool.query(
        `INSERT INTO trip_verdicts (
           trip_id, verdict, coverage_ratio, threshold, rule_version, evidence,
           evaluated_at, frozen_at, excluded_by, exclusion_reason
         )
         VALUES ($1, $2, $3, 0.8, 1, '{}'::jsonb, $4, $5, $6, $7)`,
        [
          tripId,
          verdict,
          verdict === 'excluido' ? null : 1,
          options.evaluatedAt ?? '2026-11-20T00:00:00.000Z',
          options.frozenAt ?? null,
          options.excludedBy ?? null,
          options.exclusionReason ?? null,
        ],
      );
    }

    function summaryContent(
      tripId: string,
      unitId: string,
      operationalDate: string,
      overrides: {
        timeComplete?: boolean;
        deviationComplete?: boolean;
        deviationReasons?: unknown[];
        timeReasons?: unknown[];
        verdictReasons?: unknown[];
        stops?: unknown[];
        sustainedExits?: number;
        distanceOutsideM?: number;
        timeOutsideSeconds?: number;
        totalDiffSeconds?: number;
      } = {},
    ): Record<string, unknown> {
      const monthOfTrip = operationalDate.slice(0, 7);
      return {
        tripId,
        unitId,
        operationalDate,
        routeVersion: 1,
        routeVersionId: '01950000-0000-7000-8000-000000000501',
        computedAt: atDay(monthOfTrip, 16),
        calculatorVersion: 2,
        verdict: {
          verdict: 'completo',
          comparable: true,
          coverageRatio: 1,
          threshold: 0.8,
          ruleVersion: 1,
          evaluatedAt: atDay(monthOfTrip, 16),
          frozenAt: atDay(monthOfTrip, 17),
          excludedBy: null,
          excludedByName: null,
          excludedAt: null,
          exclusionReason: null,
          reasons: overrides.verdictReasons ?? [],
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
          totalDiffSeconds: overrides.totalDiffSeconds ?? 900,
          totalDiffMinutes: Math.round((overrides.totalDiffSeconds ?? 900) / 60),
          complete: overrides.timeComplete ?? true,
          comparable: overrides.timeComplete ?? true,
          reasons: overrides.timeReasons ?? [],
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
              orders: [
                {
                  orderId: '01950000-0000-7000-8000-000000000401',
                  erpFolio: 'ERP-1',
                  status: 'asignado',
                  deliveryEvent: null,
                  evidenceReference: null,
                },
                {
                  orderId: '01950000-0000-7000-8000-000000000402',
                  erpFolio: 'ERP-2',
                  status: 'asignado',
                  deliveryEvent: null,
                  evidenceReference: null,
                },
              ],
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
            sustainedExits: overrides.sustainedExits ?? 1,
            distanceOutsideM: overrides.distanceOutsideM ?? 1200,
            timeOutsideSeconds: overrides.timeOutsideSeconds ?? 240,
            timeOutsideMinutes: Math.round((overrides.timeOutsideSeconds ?? 240) / 60),
            maxDistanceOutsideM: 800,
            segments: [],
            reasons: overrides.deviationReasons ?? [],
          },
        },
        freeze: {
          time: { state: 'firme', frozenAt: atDay(monthOfTrip, 17) },
          corridor: { state: 'firme', frozenAt: atDay(monthOfTrip, 17) },
          verdict: { state: 'firme', frozenAt: atDay(monthOfTrip, 17) },
          fuel: { state: 'firme', frozenAt: atDay(monthOfTrip, 17) },
        },
        reasons: [
          ...(overrides.verdictReasons ?? []),
          ...(overrides.timeReasons ?? []),
          ...(overrides.deviationReasons ?? []),
        ],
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
             started_at, started_version, attempts, next_attempt_at, calculator_version
           )
           VALUES (
             $1, $2, now(), 'cierre', 1,
             CASE WHEN $2 = 'en_calculo' THEN now() ELSE NULL END,
             CASE WHEN $2 = 'en_calculo' THEN 1 ELSE NULL END,
             4, now() + interval '1 day', 2
           )
           ON CONFLICT (trip_id) DO UPDATE SET status = EXCLUDED.status, content = NULL,
             fuel = NULL, content_frozen_at = NULL, fuel_frozen_at = NULL,
             started_at = EXCLUDED.started_at, started_version = EXCLUDED.started_version,
             attempts = EXCLUDED.attempts, next_attempt_at = EXCLUDED.next_attempt_at`,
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
      loadOnly?: boolean;
      totalDiffSeconds?: number;
      sustainedExits?: number;
      distanceOutsideM?: number;
      timeOutsideSeconds?: number;
      stops?: unknown[];
      extraIncompleteSegment?: {
        distanceM: number;
        liters: string;
        costMxn: string;
        completeness: 'incompleto' | 'sin_calcular';
        incompleteReasons: unknown[];
      };
    }): Promise<string> {
      const loadOnly = options.loadOnly ?? false;
      const tripId = await insertTrip({
        unitId: options.unitId,
        operationalDate: options.operationalDate,
        status: 'cerrado',
        closedAt: atDay(options.operationalDate.slice(0, 7), 16, 20),
      });
      if (!loadOnly) {
        await insertDeliveryStop(tripId);
      }
      const frozenAt = atDay(options.operationalDate.slice(0, 7), 18);
      await insertVerdict(tripId, 'completo', { frozenAt });
      await insertSummary({
        tripId,
        unitId: options.unitId,
        operationalDate: options.operationalDate,
        contentFrozenAt: frozenAt,
        fuelFrozenAt: frozenAt,
        content: summaryContent(tripId, options.unitId, options.operationalDate, {
          stops: loadOnly ? [] : options.stops,
          totalDiffSeconds: options.totalDiffSeconds,
          sustainedExits: options.sustainedExits ?? (loadOnly ? 0 : undefined),
          distanceOutsideM: options.distanceOutsideM ?? (loadOnly ? 0 : undefined),
          timeOutsideSeconds: options.timeOutsideSeconds ?? (loadOnly ? 0 : undefined),
        }),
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
      if (options.extraIncompleteSegment) {
        await createSegmentWithPiece({
          unitId: options.unitId,
          tripId,
          liters: options.extraIncompleteSegment.liters,
          costMxn: options.extraIncompleteSegment.costMxn,
          distanceM: options.extraIncompleteSegment.distanceM,
          referenceL100km: null,
          completeness: options.extraIncompleteSegment.completeness,
          incompleteReasons: options.extraIncompleteSegment.incompleteReasons,
          openedAt: atDay(options.operationalDate.slice(0, 7), 20),
          closedAt: atDay(options.operationalDate.slice(0, 7), 21),
        });
      }
      return tripId;
    }

    async function createClosedTripWithVerdict(options: {
      unitId: string;
      operationalDate: string;
      day: number;
    }): Promise<{ tripId: string; frozenAt: string }> {
      const tripId = await insertTrip({
        unitId: options.unitId,
        operationalDate: options.operationalDate,
        status: 'cerrado',
        closedAt: atDay(month, options.day, 20),
      });
      await insertDeliveryStop(tripId);
      const frozenAt = atDay(month, options.day + 1, 18);
      await insertVerdict(tripId, 'completo', { frozenAt });
      return { tripId, frozenAt };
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
        username: 'e06s3.dueno',
        fullName: 'Dueño E06 S3',
        role: 'dueno',
        password: 'E06Password123!',
      });
      ownerId = owner.userId;
      ownerCookie = cookieFor(owner.cookie);
      const supervisor = await createSessionUser(pool, {
        username: 'e06s3.supervisor',
        fullName: 'Supervisora E06 S3',
        role: 'supervisor',
        password: 'E06Password123!',
      });
      supervisorId = supervisor.userId;
      supervisorCookie = cookieFor(supervisor.cookie);
      vendorCookie = cookieFor(
        (
          await createSessionUser(pool, {
            username: 'e06s3.vendedor',
            fullName: 'Vendedor E06 S3',
            role: 'vendedor',
            password: 'E06Password123!',
          })
        ).cookie,
      );
      adminCookie = cookieFor(
        (
          await createSessionUser(pool, {
            username: 'e06s3.admin',
            fullName: 'Admin E06 S3',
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
           VALUES ('Operador E06 S3', $1, $1) RETURNING id`,
          [supervisorId],
        )
      ).rows[0]!.id;

      currentMonth = currentMonthLocal(new Date(), TZ);
      // Mes objetivo con al menos un mes calendario completo de ventaja para que
      // el deadline de 72 h ya haya vencido a cualquier hora local del año.
      month = addMonthsToMonth(currentMonth, -2);
      previous = previousMonth(month);
      customMonth = addMonthsToMonth(month, -2);
      emptyMonth = addMonthsToMonth(month, -4);

      u01 = await createUnit('U-01', { reference: '8.10' });
      u02 = await createUnit('U-02', { reference: '8.00' });
      u03 = await createUnit('U-03', { reference: '8.00' });
      u04 = await createUnit('U-04', { reference: '8.00' });
      u06 = await createUnit('U-06', { reference: '8.00' });

      // Mes anterior: U-01 con un viaje corto -> unidad muestra_insuficiente en el periodo base.
      await seedComparableTrip({
        unitId: u01,
        operationalDate: midDate(previous, 10),
        liters: '1.00',
        costMxn: '20.00',
        distanceM: 10_000,
        reference: '8.00',
      });

      // Mes objetivo U-01: dos comparables (uno solo carga) y 12 motivos no comparables.
      u01ComparableTripId = await seedComparableTrip({
        unitId: u01,
        operationalDate: midDate(month, 2),
        liters: '16.00',
        costMxn: '320.00',
        distanceM: 200_000,
        reference: '8.10',
        totalDiffSeconds: 900,
        sustainedExits: 1,
        distanceOutsideM: 1200,
        timeOutsideSeconds: 240,
      });
      u01LoadTripId = await seedComparableTrip({
        unitId: u01,
        operationalDate: midDate(month, 3),
        liters: '16.00',
        costMxn: '320.00',
        distanceM: 200_000,
        reference: '8.10',
        loadOnly: true,
        totalDiffSeconds: -180,
      });

      // Cancelado con resumen presente: debe salir sin métricas ni combustible comparable.
      cancelledTripId = await insertTrip({
        unitId: u01,
        operationalDate: midDate(month, 11),
        status: 'cancelado',
        cancelledAt: atDay(month, 11, 8),
        cancelReason: 'El pedido se canceló antes de salir',
      });
      await insertDeliveryStop(cancelledTripId);
      await insertVerdict(cancelledTripId, 'excluido', {
        evaluatedAt: atDay(month, 11, 8),
        frozenAt: atDay(month, 11, 8),
        exclusionReason: 'cancelado',
      });
      await insertSummary({
        tripId: cancelledTripId,
        unitId: u01,
        operationalDate: midDate(month, 11),
        contentFrozenAt: atDay(month, 11, 9),
        fuelFrozenAt: atDay(month, 11, 9),
        fuel: summaryFuel({ liters: '50.00', costMxn: '1000.00' }),
      });
      tripIdsByReason.set('cancelado', cancelledTripId);

      // Excluido con motivo, autor y hora.
      excludedTripId = await insertTrip({
        unitId: u01,
        operationalDate: midDate(month, 12),
        status: 'cerrado',
        closedAt: atDay(month, 12, 20),
      });
      await insertDeliveryStop(excludedTripId);
      excludedAtIso = atDay(month, 12, 21);
      await insertVerdict(excludedTripId, 'excluido', {
        evaluatedAt: excludedAtIso,
        frozenAt: atDay(month, 12, 22),
        excludedBy: supervisorId,
        exclusionReason: 'La unidad salió con carga ajena al viaje',
      });
      await insertSummary({
        tripId: excludedTripId,
        unitId: u01,
        operationalDate: midDate(month, 12),
        contentFrozenAt: atDay(month, 12, 22),
      });
      tripIdsByReason.set('excluido', excludedTripId);

      // Incompleto con motivo del veredicto.
      {
        const tripId = await insertTrip({
          unitId: u01,
          operationalDate: midDate(month, 13),
          status: 'cerrado',
          closedAt: atDay(month, 13, 20),
        });
        await insertDeliveryStop(tripId);
        await insertVerdict(tripId, 'incompleto', {
          evaluatedAt: atDay(month, 13, 21),
          frozenAt: atDay(month, 13, 21),
        });
        await insertSummary({
          tripId,
          unitId: u01,
          operationalDate: midDate(month, 13),
          contentFrozenAt: atDay(month, 13, 21),
          content: summaryContent(tripId, u01, midDate(month, 13), {
            verdictReasons: [
              {
                code: 'cobertura_insuficiente',
                scope: 'veredicto',
                tripStopId: null,
                orderId: null,
                detail: 'Cobertura de telemetría insuficiente: 62 % (mínimo 80 %).',
              },
            ],
          }),
        });
        tripIdsByReason.set('incompleto', tripId);
      }

      // Sin veredicto.
      {
        const tripId = await insertTrip({
          unitId: u01,
          operationalDate: midDate(month, 14),
          status: 'cerrado',
          closedAt: atDay(month, 14, 20),
        });
        await insertDeliveryStop(tripId);
        await insertSummary({
          tripId,
          unitId: u01,
          operationalDate: midDate(month, 14),
          contentFrozenAt: atDay(month, 14, 21),
        });
        tripIdsByReason.set('sin_veredicto', tripId);
      }

      // Resumen pendiente.
      {
        const { tripId, frozenAt } = await createClosedTripWithVerdict({
          unitId: u01,
          operationalDate: midDate(month, 15),
          day: 15,
        });
        await insertSummary({
          tripId,
          unitId: u01,
          operationalDate: midDate(month, 15),
          contentFrozenAt: null,
          status: 'pendiente',
        });
        expect(frozenAt).toBeTruthy();
        tripIdsByReason.set('resumen_pendiente', tripId);
      }

      // Resumen en cálculo.
      {
        const { tripId } = await createClosedTripWithVerdict({
          unitId: u01,
          operationalDate: midDate(month, 16),
          day: 16,
        });
        await insertSummary({
          tripId,
          unitId: u01,
          operationalDate: midDate(month, 16),
          contentFrozenAt: null,
          status: 'en_calculo',
        });
        tripIdsByReason.set('resumen_en_calculo', tripId);
      }

      // Sin congelar al vencer la ventana.
      {
        const { tripId } = await createClosedTripWithVerdict({
          unitId: u01,
          operationalDate: midDate(month, 17),
          day: 17,
        });
        await insertSummary({
          tripId,
          unitId: u01,
          operationalDate: midDate(month, 17),
          contentFrozenAt: null,
          fuelFrozenAt: null,
        });
        tripIdsByReason.set('sin_congelar', tripId);
      }

      // Viaje abierto.
      {
        const tripId = await insertTrip({
          unitId: u01,
          operationalDate: midDate(month, 18),
          status: 'asignado',
          startedAt: null,
        });
        await insertDeliveryStop(tripId);
        tripIdsByReason.set('viaje_abierto', tripId);
      }

      // Sin ruta planeada.
      {
        const { tripId, frozenAt } = await createClosedTripWithVerdict({
          unitId: u01,
          operationalDate: midDate(month, 19),
          day: 19,
        });
        await insertSummary({
          tripId,
          unitId: u01,
          operationalDate: midDate(month, 19),
          contentFrozenAt: frozenAt,
          content: summaryContent(tripId, u01, midDate(month, 19), {
            deviationComplete: false,
            deviationReasons: [
              {
                code: 'sin_ruta_planeada',
                scope: 'desvio',
                tripStopId: null,
                orderId: null,
                detail: 'Sin ruta planeada vigente.',
              },
            ],
          }),
        });
        tripIdsByReason.set('sin_ruta_planeada', tripId);
      }

      // Evidencia insuficiente: sin puntos válidos.
      {
        const { tripId, frozenAt } = await createClosedTripWithVerdict({
          unitId: u01,
          operationalDate: midDate(month, 20),
          day: 20,
        });
        await insertSummary({
          tripId,
          unitId: u01,
          operationalDate: midDate(month, 20),
          contentFrozenAt: frozenAt,
          content: summaryContent(tripId, u01, midDate(month, 20), {
            deviationComplete: false,
            deviationReasons: [
              {
                code: 'sin_puntos_validos',
                scope: 'desvio',
                tripStopId: null,
                orderId: null,
                detail: 'Sin puntos válidos de telemetría.',
              },
            ],
          }),
        });
        tripIdsByReason.set('sin_puntos_validos', tripId);
      }

      // Evidencia insuficiente: puntos insuficientes.
      {
        const { tripId, frozenAt } = await createClosedTripWithVerdict({
          unitId: u01,
          operationalDate: midDate(month, 21),
          day: 21,
        });
        await insertSummary({
          tripId,
          unitId: u01,
          operationalDate: midDate(month, 21),
          contentFrozenAt: frozenAt,
          content: summaryContent(tripId, u01, midDate(month, 21), {
            deviationComplete: false,
            deviationReasons: [
              {
                code: 'puntos_insuficientes',
                scope: 'desvio',
                tripStopId: null,
                orderId: null,
                detail: 'Sin puntos suficientes para evaluar el corredor.',
              },
            ],
          }),
        });
        tripIdsByReason.set('puntos_insuficientes', tripId);
      }

      // Evidencia insuficiente: tiempo incompleto.
      {
        const { tripId, frozenAt } = await createClosedTripWithVerdict({
          unitId: u01,
          operationalDate: midDate(month, 22),
          day: 22,
        });
        const timeReason = {
          code: 'sin_started_at',
          scope: 'tiempo',
          tripStopId: null,
          orderId: null,
          detail: 'Sin salida real.',
        };
        await insertSummary({
          tripId,
          unitId: u01,
          operationalDate: midDate(month, 22),
          contentFrozenAt: frozenAt,
          content: summaryContent(tripId, u01, midDate(month, 22), {
            timeComplete: false,
            timeReasons: [timeReason],
          }),
        });
        tripIdsByReason.set('tiempo_incompleto', tripId);
      }

      // Fuera de periodo: operational_date del mes siguiente, closed_at dentro del
      // mes; se siembra como viaje materializado "comparable" para probar que
      // queda fuera de totales, consumo y promedios por su fecha operativa.
      {
        const outDate = midDate(addMonthsToMonth(month, 1), 1);
        const outClosedAt = `${month}-${lastDayOfMonth(month).slice(-2)}T18:00:00.000Z`;
        outOfPeriodTripId = await insertTrip({
          unitId: u01,
          operationalDate: outDate,
          status: 'cerrado',
          closedAt: outClosedAt,
        });
        await insertDeliveryStop(outOfPeriodTripId);
        const outFrozenAt = `${month}-${lastDayOfMonth(month).slice(-2)}T19:00:00.000Z`;
        await insertVerdict(outOfPeriodTripId, 'completo', { frozenAt: outFrozenAt });
        await insertSummary({
          tripId: outOfPeriodTripId,
          unitId: u01,
          operationalDate: outDate,
          contentFrozenAt: outFrozenAt,
          fuelFrozenAt: outFrozenAt,
          fuel: summaryFuel({ liters: '999.00', costMxn: '19980.00' }),
        });
        await createSegmentWithPiece({
          unitId: u01,
          tripId: outOfPeriodTripId,
          liters: '999.00',
          costMxn: '19980.00',
          distanceM: 9_000_000,
          referenceL100km: '8.10',
          openedAt: `${month}-01T06:00:00.000Z`,
          closedAt: outClosedAt,
        });
        tripIdsByReason.set('fuera_de_periodo', outOfPeriodTripId);
      }

      // U-06: muestra insuficiente (2 viajes, 60 km) con un tramo incompleto aparte.
      await seedComparableTrip({
        unitId: u06,
        operationalDate: midDate(month, 8),
        liters: '2.40',
        costMxn: '48.00',
        distanceM: 30_000,
        reference: '8.00',
        extraIncompleteSegment: {
          distanceM: 500_000,
          liters: '50.00',
          costMxn: '1000.00',
          completeness: 'incompleto',
          incompleteReasons: [
            { code: 'hueco_sin_estimar', tripId: null, detail: 'Hueco sin estimar en el tramo' },
          ],
        },
      });
      await seedComparableTrip({
        unitId: u06,
        operationalDate: midDate(month, 9),
        liters: '2.40',
        costMxn: '48.00',
        distanceM: 30_000,
        reference: '8.00',
      });

      // Mes con umbral configurable: 1 viaje / 10 km.
      await seedComparableTrip({
        unitId: u04,
        operationalDate: midDate(customMonth, 10),
        liters: '1.00',
        costMxn: '20.00',
        distanceM: 10_000,
        reference: '8.00',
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

    it('cierra periodos con umbrales configurables, vacíos y el mes objetivo sin tocar fuentes ni OSRM', async () => {
      const before = await sourceChecksums();

      await pool.query(
        `UPDATE company_settings
            SET monthly_min_comparable_trips = 1,
                monthly_min_comparable_km = 10.0
          WHERE id = 1`,
      );
      const custom = await reconcile({ periodMonths: [customMonth] });
      expect(custom.statusCode).toBe(200);
      expect(custom.json()).toMatchObject({ closed: 1, failed: 0 });
      await pool.query(
        `UPDATE company_settings
            SET monthly_min_comparable_trips = 3,
                monthly_min_comparable_km = 100.0
          WHERE id = 1`,
      );

      for (const period of [emptyMonth, previous, month]) {
        const res = await reconcile({ periodMonths: [period] });
        expect(res.statusCode).toBe(200);
        expect(res.json()).toMatchObject({ closed: 1, failed: 0 });
      }

      const reports = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly?month=${customMonth}`,
        cookies: ownerCookie,
      });
      expect(reports.statusCode).toBe(200);
      const customView = reports.json() as MonthlyReportView;
      expect(customView.report!.thresholds).toEqual({
        minComparableTrips: 1,
        minComparableKm: '10.0',
      });
      const u04Custom = customView.report!.units.find((unit) => unit.unitId === u04)!;
      expect(u04Custom.comparabilityState).toBe('comparable');
      expect(u04Custom.sample).toMatchObject({
        minComparableTrips: 1,
        minComparableKm: '10.0',
        comparableTrips: 1,
        periodDistanceKm: '10.00',
        meetsThreshold: true,
        status: 'suficiente',
      });

      const empty = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly?month=${emptyMonth}`,
        cookies: ownerCookie,
      });
      expect(empty.statusCode).toBe(200);
      const emptyView = empty.json() as MonthlyReportView;
      expect(emptyView.report!.empty).toBe(true);
      expect(emptyView.report!.coverage).toEqual({
        totalTrips: 0,
        comparableTrips: 0,
        nonComparableTrips: 0,
        coverageRatio: null,
        byReason: {},
        outOfPeriodCount: 0,
      });
      expect(
        emptyView.report!.units.every(
          (unit) => unit.comparabilityState === 'sin_datos_suficientes',
        ),
      ).toBe(true);
      const emptyList = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly/non-comparables?month=${emptyMonth}`,
        cookies: ownerCookie,
      });
      expect(emptyList.statusCode).toBe(200);
      expect(emptyList.json()).toMatchObject({
        items: [],
        nextCursor: null,
        counts: { total: 0, byReason: {} },
      });

      const reportRes = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly?month=${month}`,
        cookies: ownerCookie,
      });
      expect(reportRes.statusCode).toBe(200);
      const reportView = reportRes.json() as MonthlyReportView;
      const report = reportView.report!;
      expect(report.empty).toBe(false);
      expect(report.thresholds).toEqual({ minComparableTrips: 3, minComparableKm: '100.0' });
      expect(report.coverage).toMatchObject({
        totalTrips: 16,
        comparableTrips: 4,
        nonComparableTrips: 12,
        coverageRatio: 0.25,
        outOfPeriodCount: 1,
      });
      expect(report.coverage.byReason).toEqual({
        cancelado: 1,
        excluido: 1,
        incompleto: 1,
        sin_veredicto: 1,
        resumen_pendiente: 1,
        resumen_en_calculo: 1,
        sin_congelar: 1,
        viaje_abierto: 1,
        sin_ruta_planeada: 1,
        sin_puntos_validos: 1,
        puntos_insuficientes: 1,
        tiempo_incompleto: 1,
        fuera_de_periodo: 1,
      });
      expect(report.outOfPeriod.count).toBe(1);
      expect(report.outOfPeriod.trips[0]!.tripId).toBe(outOfPeriodTripId);
      expect(report.outOfPeriod.trips[0]!.metrics.corridor.complete).toBeNull();
      expect(report.outOfPeriod.trips[0]!.fuel.status).toBe('sin_atribucion');
      expect(report.incompleteSegments).toHaveLength(1);
      expect(report.incompleteSegments[0]).toMatchObject({
        unitId: u06,
        unitCode: 'U-06',
        segmentStatus: 'cerrado',
        completeness: 'incompleto',
        attributionKind: 'reparto_del_tramo',
      });
      expect(report.incompleteSegments[0]!.reasonCodes).toContain('tramo_incompleto');

      const unit01 = report.units.find((unit) => unit.unitId === u01)!;
      expect(unit01.comparabilityState).toBe('comparable');
      expect(unit01.consumption.consumptionL100km).toBe('8.0000');
      expect(unit01.consumption.deviationPct).toBe('-1.23');
      expect(unit01.deviation).toMatchObject({
        sustainedExitsTotal: 1,
        distanceOutsideMTotal: 1200,
        timeOutsideMinutesTotal: 4,
        measuredTrips: 2,
        complete: true,
        comparable: true,
      });
      expect(unit01.expectedTime).toMatchObject({
        totalDiffSeconds: 720,
        totalDiffMinutes: 12,
        averageDiffMinutes: 6,
        measuredTrips: 2,
        complete: true,
        comparable: true,
      });
      expect(unit01.arrival).toMatchObject({
        measuredStops: 1,
        measuredOrders: 2,
        totalStops: 1,
        excludedStops: 0,
        averageArrivalDiffMinutes: 5,
        loadOnlyTrips: 1,
        complete: true,
        comparable: true,
      });
      expect(unit01.arrival.reasons.some((reason) => reason.code === 'sin_paradas_de_entrega')).toBe(
        false,
      );
      expect(unit01.consumption.comparisons.previousMonth).toMatchObject({
        status: 'no_comparable',
        reason: 'muestra_insuficiente',
        deltaPct: null,
      });
      expect(unit01.consumption.comparisons.sameMonthLastYear).toMatchObject({
        status: 'sin_comparacion',
        reason: 'sin_informe',
      });

      const unit06 = report.units.find((unit) => unit.unitId === u06)!;
      expect(unit06.comparabilityState).toBe('muestra_insuficiente');
      expect(unit06.comparable).toBe(false);
      expect(unit06.sample).toMatchObject({
        minComparableTrips: 3,
        minComparableKm: '100.0',
        comparableTrips: 2,
        periodDistanceKm: '60.00',
        meetsThreshold: false,
        status: 'insuficiente',
      });
      expect(unit06.consumption.consumptionL100km).not.toBeNull();
      expect(unit06.consumption.deviationPct).toBeNull();
      expect(unit06.consumption.comparable).toBe(false);
      expect(unit06.deviation.comparable).toBe(false);
      expect(unit06.deviation.reasons.some((reason) => reason.code === 'muestra_insuficiente')).toBe(
        true,
      );
      expect(unit06.expectedTime.comparable).toBe(false);
      expect(unit06.arrival.comparable).toBe(false);

      const unit03 = report.units.find((unit) => unit.unitId === u03)!;
      expect(unit03.comparabilityState).toBe('sin_datos_suficientes');
      expect(unit03.consumption.consumptionL100km).toBeNull();
      expect(unit03.deviation).toMatchObject({ complete: false, comparable: false });
      expect(
        unit03.deviation.reasons.some((reason) => reason.code === 'sin_datos_suficientes'),
      ).toBe(true);

      const unitRes = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly/units/${u06}?month=${month}`,
        cookies: supervisorCookie,
      });
      expect(unitRes.statusCode).toBe(200);
      const unitView = unitRes.json() as MonthlyUnitView;
      expect(unitView.unitReport).not.toBeNull();
      const unitReport = unitView.unitReport!;
      expect(unitReport.trips).toHaveLength(2);
      expect(unitReport.trips.some((trip) => trip.isLoadOnly)).toBe(false);
      expect(unitReport.rawData).toMatchObject({
        comparableTrips: 2,
        totalTrips: 2,
        periodDistanceKm: '60.00',
      });
      expect(unitReport.rawData.consumptionKmPerL).not.toBeNull();
      expect(unitReport.incompleteSegments).toHaveLength(1);
      expect(unitReport.incompleteSegments[0]!.attributionKind).toBe('reparto_del_tramo');

      const u01Unit = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly/units/${u01}?month=${month}`,
        cookies: ownerCookie,
      });
      expect(u01Unit.statusCode).toBe(200);
      const u01Report = (u01Unit.json() as MonthlyUnitView).unitReport!;
      expect(u01Report.trips).toHaveLength(2);
      const loadTrip = u01Report.trips.find((trip) => trip.tripId === u01LoadTripId)!;
      expect(loadTrip.isLoadOnly).toBe(true);
      expect(loadTrip.tripId).not.toBe(u01ComparableTripId);
      expect(loadTrip.metrics.arrival.measuredStops).toBe(0);
      expect(
        u01Report.nonComparableTrips.map((trip) => trip.reasonCode).sort(),
      ).toEqual(
        [
          'cancelado',
          'excluido',
          'incompleto',
          'sin_veredicto',
          'resumen_pendiente',
          'resumen_en_calculo',
          'sin_congelar',
          'viaje_abierto',
          'sin_ruta_planeada',
          'sin_puntos_validos',
          'puntos_insuficientes',
          'tiempo_incompleto',
          'fuera_de_periodo',
        ].sort(),
      );

      const after = await sourceChecksums();
      expect(after).toEqual(before);
      expect(osrmCalls).toBe(0);
      const verdictCheck = await pool.query<{ frozen_at: Date | null }>(
        `SELECT frozen_at FROM trip_verdicts WHERE trip_id = $1`,
        [excludedTripId],
      );
      expect(verdictCheck.rows[0]!.frozen_at).not.toBeNull();
    });

    it('lista no comparables con cada motivo, filtros, cursor, counts y roles', async () => {
      const before = await sourceChecksums();
      for (const cookie of [vendorCookie, adminCookie]) {
        const denied = await app.inject({
          method: 'GET',
          url: `/api/v1/analysis/monthly/non-comparables?month=${month}`,
          cookies: cookie,
        });
        expect(denied.statusCode).toBe(403);
        expect(denied.json().code).toBe('FORBIDDEN');
      }
      for (const cookie of [ownerCookie, supervisorCookie]) {
        const ok = await app.inject({
          method: 'GET',
          url: `/api/v1/analysis/monthly/non-comparables?month=${month}`,
          cookies: cookie,
        });
        expect(ok.statusCode).toBe(200);
      }

      const collected: NonComparableTripRow[] = [];
      let cursor: string | undefined;
      let first: NonComparableListResponse | null = null;
      let pages = 0;
      while (pages < 10) {
        const url = new URL(
          `/api/v1/analysis/monthly/non-comparables?month=${month}&limit=5${
            cursor ? `&cursor=${cursor}` : ''
          }`,
          'http://localhost',
        );
        const res = await app.inject({
          method: 'GET',
          url: `${url.pathname}${url.search}`,
          cookies: ownerCookie,
        });
        expect(res.statusCode).toBe(200);
        const body = res.json() as NonComparableListResponse;
        if (first === null) first = body;
        collected.push(...body.items);
        pages += 1;
        if (body.nextCursor === null) break;
        cursor = body.nextCursor;
      }
      expect(pages).toBe(3);
      expect(collected).toHaveLength(13);
      expect(new Set(collected.map((item) => item.tripId)).size).toBe(13);
      expect(first!.counts.total).toBe(13);
      const allReasons = [...MONTHLY_TRIP_REASON_CODES].sort();
      expect(Object.keys(first!.counts.byReason).sort()).toEqual(allReasons);
      expect(Object.values(first!.counts.byReason).every((count) => count === 1)).toBe(true);
      expect(collected.map((item) => item.reasonCode).sort()).toEqual(allReasons);

      const byReason = new Map(collected.map((item) => [item.reasonCode!, item]));
      for (const reason of MONTHLY_TRIP_REASON_CODES) {
        const res = await app.inject({
          method: 'GET',
          url: `/api/v1/analysis/monthly/non-comparables?month=${month}&reason=${reason}`,
          cookies: ownerCookie,
        });
        expect(res.statusCode).toBe(200);
        const body = res.json() as NonComparableListResponse;
        expect(body.items).toHaveLength(1);
        expect(body.items[0]!.tripId).toBe(tripIdsByReason.get(reason));
        expect(body.counts.total).toBe(1);
        // counts.byReason cuenta todos los no comparables del mes/unidad sin filtro reason.
        expect(body.counts.byReason.cancelado).toBe(1);
        expect(body.counts.byReason.fuera_de_periodo).toBe(1);
      }

      const cancelado = byReason.get('cancelado')!;
      expect(cancelado).toMatchObject({
        label: 'cancelado',
        reasonCode: 'cancelado',
        cancelReason: 'El pedido se canceló antes de salir',
        comparable: false,
      });
      expect(cancelado.cancelledAt).not.toBeNull();
      expect(cancelado.metrics.corridor.complete).toBeNull();
      expect(cancelado.metrics.expectedTime.complete).toBeNull();
      expect(cancelado.metrics.arrival.measuredStops).toBe(0);
      expect(cancelado.fuel.status).toBe('sin_atribucion');
      expect(cancelado.fuel.totals).toBeNull();

      const excluido = byReason.get('excluido')!;
      expect(excluido).toMatchObject({
        label: 'excluido',
        reasonCode: 'excluido',
        excludedByName: 'Supervisora E06 S3',
        exclusionReason: 'La unidad salió con carga ajena al viaje',
      });
      expect(excluido.excludedAt).toBe(new Date(excludedAtIso).toISOString());

      const incompleto = byReason.get('incompleto')!;
      expect(incompleto.reasonDetail).toContain('Cobertura de telemetría insuficiente');

      const sinCongelar = byReason.get('sin_congelar')!;
      expect(sinCongelar).toMatchObject({
        label: 'sin_congelar',
        reasonCode: 'sin_congelar',
        comparable: false,
      });
      expect(sinCongelar.reasonDetail).toContain('ventana de reconciliación');

      const sinRuta = byReason.get('sin_ruta_planeada')!;
      expect(sinRuta).toMatchObject({ label: 'sin_ruta', reasonCode: 'sin_ruta_planeada' });
      expect(sinRuta.reasonDetail).toContain('Sin ruta planeada vigente');

      const sinPuntos = byReason.get('sin_puntos_validos')!;
      expect(sinPuntos).toMatchObject({
        label: 'evidencia_insuficiente',
        reasonCode: 'sin_puntos_validos',
      });
      const puntos = byReason.get('puntos_insuficientes')!;
      expect(puntos).toMatchObject({
        label: 'evidencia_insuficiente',
        reasonCode: 'puntos_insuficientes',
      });
      const tiempo = byReason.get('tiempo_incompleto')!;
      expect(tiempo).toMatchObject({
        label: 'evidencia_insuficiente',
        reasonCode: 'tiempo_incompleto',
      });
      expect(tiempo.reasonDetail).toBe('Sin salida real.');

      const fuera = byReason.get('fuera_de_periodo')!;
      expect(fuera).toMatchObject({
        label: 'fuera_de_periodo',
        reasonCode: 'fuera_de_periodo',
        unitCode: 'U-01',
        periodMonth: month,
      });
      expect(fuera.operationalDateOriginal).toBe(midDate(addMonthsToMonth(month, 1), 1));
      expect(fuera.operationalDate).toBe(fuera.operationalDateOriginal);

      const unitEmpty = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly/non-comparables?month=${month}&unitId=${u06}`,
        cookies: ownerCookie,
      });
      expect(unitEmpty.statusCode).toBe(200);
      expect(unitEmpty.json()).toMatchObject({
        items: [],
        counts: { total: 0, byReason: {} },
        filters: { month, unitId: u06, reason: null },
      });

      const mismatchReason = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly/non-comparables?month=${month}&reason=cancelado&cursor=${excludedTripId}`,
        cookies: ownerCookie,
      });
      expect(mismatchReason.statusCode).toBe(400);
      expect(mismatchReason.json().code).toBe('VALIDATION_ERROR');
      expect(mismatchReason.json().fields.cursor).toBeTruthy();

      const mismatchUnit = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly/non-comparables?month=${month}&unitId=${u06}&cursor=${cancelledTripId}`,
        cookies: ownerCookie,
      });
      expect(mismatchUnit.statusCode).toBe(400);

      const comparableCursor = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly/non-comparables?month=${month}&cursor=${u01ComparableTripId}`,
        cookies: ownerCookie,
      });
      expect(comparableCursor.statusCode).toBe(400);
      expect(comparableCursor.json().fields.cursor).toBeTruthy();

      const openMonth = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/monthly/non-comparables?month=${currentMonth}`,
        cookies: ownerCookie,
      });
      expect(openMonth.statusCode).toBe(409);
      expect(openMonth.json().code).toBe('MONTHLY_PERIOD_NOT_CLOSED');

      const defaultMonth = await app.inject({
        method: 'GET',
        url: '/api/v1/analysis/monthly/non-comparables',
        cookies: ownerCookie,
      });
      expect(defaultMonth.statusCode).toBe(200);
      expect((defaultMonth.json() as NonComparableListResponse).filters.month).toBe(month);

      // La lectura repetida sigue sin tocar fuentes ni llamar OSRM.
      const after = await sourceChecksums();
      expect(after).toEqual(before);
      expect(osrmCalls).toBe(0);
    });
  },
);
