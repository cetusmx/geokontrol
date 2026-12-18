import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  ANALYSIS_RECONCILE_SERVER_LOCK_KEY,
  addCalendarDays,
  dayRangeInTimezone,
  getTodayInTimezone,
  type AnalysisSummariesResponse,
  type AnalysisSummaryPayload,
  type AnalysisTripDetail,
  type AnalysisTripListResponse,
} from '@geokontrol/core';
import {
  reconcileAnalysis,
  withAnalysisReconcileServerLock,
} from '../../src/analysis/reconcile.js';
import {
  TEST_DB_URL,
  addDeliveryStop,
  addStopEntry,
  cookieFor,
  createIntegrationEnvironment,
  createOperator,
  createSessionUser,
  ensureCompanyCenter,
  insertPoint,
  nextTripNumber,
  type IntegrationEnvironment,
} from '../support/index.js';

const TZ = 'America/Mexico_City';
const CENTER = { lat: 21.1219, lng: -101.6824 };

const SOURCE_TABLES = [
  'trips',
  'trip_stops',
  'trip_stop_orders',
  'orders',
  'trip_planned_routes',
  'telemetry_points',
  'geofence_events',
  'trip_verdicts',
  'fuel_loads',
  'fuel_segments',
  'fuel_segment_trips',
  'fuel_segment_comparisons',
  'fuel_segment_recalc_requests',
] as const;

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration suite — E08-S3 no comparables, reconciliación y base E06',
  () => {
    let env!: IntegrationEnvironment;
    let pool: Pool;
    let app: FastifyInstance;
    let supervisorId: string;
    let supervisorCookie: string;
    let ownerCookie: string;
    let vendorCookie: string;
    let adminCookie: string;
    let operatorId: string;
    let day: string;
    let dayFrom: Date;

    const at = (hours: number, minutes = 0) =>
      new Date(dayFrom.getTime() + hours * 3_600_000 + minutes * 60_000);

    async function makeUnit(code: string): Promise<string> {
      const res = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate) VALUES ($1, $2) RETURNING id`,
        [code, `${code}-PL`],
      );
      return res.rows[0]!.id;
    }

    async function insertTrip(
      unitId: string,
      options: {
        status?: 'asignado' | 'en_curso' | 'cerrado' | 'cancelado';
        operationalDate?: string;
        plannedDepartureAt?: Date;
        plannedReturnAt?: Date;
        startedAt?: Date | null;
        closedAt?: Date;
        cancelledAt?: Date;
        cancelReason?: string;
        fireTrigger?: boolean;
        withRoute?: boolean;
      } = {},
    ): Promise<string> {
      const operationalDate = options.operationalDate ?? day;
      const desiredStatus = options.status ?? 'cerrado';
      const fireTrigger = options.fireTrigger ?? true;
      const tripNumber = await nextTripNumber(pool, operationalDate);
      const startedAt =
        options.startedAt !== undefined
          ? options.startedAt
          : desiredStatus === 'asignado'
            ? null
            : at(8, 12);
      const closedAt =
        options.closedAt ??
        (desiredStatus === 'cerrado'
          ? new Date((options.plannedReturnAt ?? at(17)).getTime() + 35 * 60_000)
          : null);
      const directTerminal = !fireTrigger && (desiredStatus === 'cerrado' || desiredStatus === 'cancelado');
      const insertStatus = directTerminal
        ? desiredStatus
        : desiredStatus === 'asignado'
          ? 'asignado'
          : 'en_curso';
      const res = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, started_by,
           start_source, closed_at, closed_by, close_source, cancelled_at,
           cancel_reason, created_by, updated_by
         )
         VALUES ($1::date, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $16)
         RETURNING id`,
        [
          operationalDate,
          tripNumber,
          unitId,
          operatorId,
          insertStatus,
          options.plannedDepartureAt ?? at(8),
          options.plannedReturnAt ?? at(17),
          startedAt,
          startedAt === null ? null : supervisorId,
          startedAt === null ? null : 'manual',
          directTerminal && desiredStatus === 'cerrado' ? closedAt : null,
          directTerminal && desiredStatus === 'cerrado' ? supervisorId : null,
          directTerminal && desiredStatus === 'cerrado' ? 'manual' : null,
          directTerminal && desiredStatus === 'cancelado' ? (options.cancelledAt ?? at(7, 45)) : null,
          directTerminal && desiredStatus === 'cancelado'
            ? (options.cancelReason ?? 'Cancelado en prueba')
            : null,
          supervisorId,
        ],
      );
      const tripId = res.rows[0]!.id;
      if (options.withRoute !== false) {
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
      }
      if (fireTrigger && desiredStatus === 'cerrado') {
        await pool.query(
          `UPDATE trips
              SET status = 'cerrado',
                  closed_at = $2,
                  closed_by = $3,
                  close_source = 'manual'
            WHERE id = $1`,
          [tripId, closedAt, supervisorId],
        );
      } else if (fireTrigger && desiredStatus === 'cancelado') {
        await pool.query(
          `UPDATE trips
              SET status = 'cancelado',
                  cancelled_at = $2,
                  cancel_reason = $3
            WHERE id = $1`,
          [tripId, options.cancelledAt ?? at(7, 45), options.cancelReason ?? 'Cancelado en prueba'],
        );
      }
      return tripId;
    }

    async function upsertVerdict(
      tripId: string,
      verdict: 'completo' | 'incompleto' | 'excluido',
      options: {
        frozenAt?: Date | null;
        excludedBy?: string | null;
        exclusionReason?: string | null;
        evaluatedAt?: Date;
        coverageRatio?: number | null;
      } = {},
    ): Promise<void> {
      const coverage =
        options.coverageRatio !== undefined
          ? options.coverageRatio
          : verdict === 'excluido'
            ? null
            : verdict === 'incompleto'
              ? 0.5
              : 1;
      await pool.query(
        `INSERT INTO trip_verdicts (
           trip_id, verdict, coverage_ratio, threshold, rule_version, evidence,
           evaluated_at, frozen_at, excluded_by, exclusion_reason
         )
         VALUES ($1, $2, $3, 0.8, 1, '{}'::jsonb, $4, $5, $6, $7)
         ON CONFLICT (trip_id) DO UPDATE
           SET verdict = EXCLUDED.verdict,
               coverage_ratio = EXCLUDED.coverage_ratio,
               threshold = EXCLUDED.threshold,
               rule_version = EXCLUDED.rule_version,
               evaluated_at = EXCLUDED.evaluated_at,
               frozen_at = EXCLUDED.frozen_at,
               excluded_by = EXCLUDED.excluded_by,
               exclusion_reason = EXCLUDED.exclusion_reason`,
        [
          tripId,
          verdict,
          coverage,
          options.evaluatedAt ?? at(18),
          options.frozenAt ?? null,
          options.excludedBy ?? null,
          options.exclusionReason ?? null,
        ],
      );
    }

    async function insertPointsForTrip(unitId: string, tripId: string): Promise<void> {
      await insertPoint(pool, { unitId, at: at(8, 22), lat: CENTER.lat, lng: CENTER.lng });
      await insertPoint(pool, {
        unitId,
        at: at(8, 23),
        lat: CENTER.lat + 0.01,
        lng: CENTER.lng,
      });
      await insertPoint(pool, {
        unitId,
        at: at(8, 24),
        lat: CENTER.lat + 0.01,
        lng: CENTER.lng + 0.01,
      });
      await insertPoint(pool, { unitId, at: at(8, 29), lat: CENTER.lat, lng: CENTER.lng });
      void tripId;
    }

    async function insertLoad(unitId: string, occurredAt: Date): Promise<string> {
      const res = await pool.query<{ id: string }>(
        `INSERT INTO fuel_loads (
           unit_id, occurred_at, captured_at, captured_by, liters, cost_mxn, is_full
         )
         VALUES ($1, $2, $2, $3, '40.00', '1000.00', true)
         RETURNING id`,
        [unitId, occurredAt, supervisorId],
      );
      return res.rows[0]!.id;
    }

    async function insertClosedSegment(options: {
      unitId: string;
      openedAt: Date;
      closedAt: Date;
      completeness?: 'sin_calcular' | 'completo' | 'incompleto';
      frozenAt?: Date | null;
      incompleteReasons?: unknown[];
    }): Promise<string> {
      const openedBy = await insertLoad(options.unitId, options.openedAt);
      const closedBy = await insertLoad(options.unitId, options.closedAt);
      const res = await pool.query<{ id: string }>(
        `INSERT INTO fuel_segments (
           unit_id, opened_by_load_id, closed_by_load_id, opened_at, closed_at,
           status, liters, cost_mxn, observed_distance_m, estimated_distance_m,
           distance_m, completeness, incomplete_reasons, frozen_at, calculated_at
         )
         VALUES ($1, $2, $3, $4, $5, 'cerrado', '45.50', '1137.50', 12000, 0,
                 12000, $6, $7::jsonb, $8, $5)
         RETURNING id`,
        [
          options.unitId,
          openedBy,
          closedBy,
          options.openedAt,
          options.closedAt,
          options.completeness ?? 'completo',
          JSON.stringify(options.incompleteReasons ?? []),
          options.frozenAt ?? null,
        ],
      );
      return res.rows[0]!.id;
    }

    async function insertPiece(options: {
      segmentId: string;
      tripId: string;
      portion?: 'completa' | 'antes_del_cierre' | 'despues_de_apertura' | 'entre_cortes';
      shareRatio?: string;
      litersAttributed?: string;
      costMxnAttributed?: string;
    }): Promise<void> {
      await pool.query(
        `INSERT INTO fuel_segment_trips (
           segment_id, trip_id, portion, distance_observed_m, distance_estimated_m,
           distance_m, verdict, share_ratio, liters_attributed, cost_mxn_attributed,
           attribution_kind, calculated_at
         )
         VALUES ($1, $2, $3, 12000, 0, 12000, 'completo', $4, $5, $6,
                 'reparto_del_tramo', now())`,
        [
          options.segmentId,
          options.tripId,
          options.portion ?? 'completa',
          options.shareRatio ?? '1',
          options.litersAttributed ?? '10.00',
          options.costMxnAttributed ?? '250.00',
        ],
      );
    }

    async function dumpTables(
      tables: readonly string[] = SOURCE_TABLES,
    ): Promise<Record<string, string>> {
      const result: Record<string, string> = {};
      for (const table of tables) {
        const res = await pool.query<{ snapshot: string }>(
          `SELECT COALESCE(
                    jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),
                    '[]'::jsonb
                  )::text AS snapshot
             FROM ${table} t`,
        );
        result[table] = res.rows[0]!.snapshot;
      }
      return result;
    }

    async function reconcileViaHttp(
      payload: { tripIds?: string[]; includeBackfill?: boolean },
      token = 'itest-internal-token',
    ) {
      return app.inject({
        method: 'POST',
        url: '/api/v1/internal/analysis/reconcile',
        headers: token ? { 'x-internal-token': token } : {},
        payload,
      });
    }

    async function getDetail(tripId: string): Promise<AnalysisTripDetail> {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips/${tripId}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(res.statusCode, res.body).toBe(200);
      return res.json() as AnalysisTripDetail;
    }

    async function getSummaries(
      query: string,
      cookie = ownerCookie,
    ): Promise<AnalysisSummariesResponse> {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/summaries?${query}`,
        cookies: cookieFor(cookie),
      });
      expect(res.statusCode, res.body).toBe(200);
      return res.json() as AnalysisSummariesResponse;
    }

    function summaryOf(detail: AnalysisTripDetail): AnalysisSummaryPayload {
      if (!detail.summary || 'cancelled' in detail.summary) {
        throw new Error(`Se esperaba un resumen normal para ${detail.id}`);
      }
      return detail.summary;
    }

    beforeAll(async () => {
      env = await createIntegrationEnvironment();
      pool = env.pool;
      app = env.app;
      await ensureCompanyCenter(pool, CENTER, { overwrite: true });

      const supervisor = await createSessionUser(pool, {
        username: 's.analisis3',
        fullName: 'Supervisora Análisis Tres',
        role: 'supervisor',
        password: 'AnalisisTres123!',
      });
      supervisorId = supervisor.userId;
      supervisorCookie = supervisor.cookie;
      ownerCookie = (
        await createSessionUser(pool, {
          username: 'd.analisis3',
          fullName: 'Dueño Análisis Tres',
          role: 'dueno',
          password: 'AnalisisTres123!',
        })
      ).cookie;
      vendorCookie = (
        await createSessionUser(pool, {
          username: 'v.analisis3',
          fullName: 'Vendedor Análisis Tres',
          role: 'vendedor',
          password: 'AnalisisTres123!',
        })
      ).cookie;
      adminCookie = (
        await createSessionUser(pool, {
          username: 'a.analisis3',
          fullName: 'Admin Análisis Tres',
          role: 'administrador',
          password: 'AnalisisTres123!',
        })
      ).cookie;
      operatorId = await createOperator(pool, 'Operador Análisis Tres');
      day = getTodayInTimezone(TZ);
      dayFrom = new Date(dayRangeInTimezone(TZ, day).from);
    }, 120_000);

    afterAll(async () => {
      await env?.close();
    }, 30_000);

    it('migración: sin columna de empresa y cinco triggers de encolado presentes', async () => {
      const columns = await pool.query<{ column_name: string }>(
        `SELECT column_name
           FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'analysis_trip_summaries'`,
      );
      const names = columns.rows.map((row) => row.column_name);
      expect(names).toEqual(
        expect.arrayContaining([
          'trip_id',
          'status',
          'request_version',
          'started_version',
          'next_attempt_at',
          'calculator_version',
          'content_frozen_at',
          'fuel_frozen_at',
          'content',
          'fuel',
        ]),
      );
      expect(names.some((name) => /empresa/i.test(name))).toBe(false);

      const triggers = await pool.query<{ tgname: string }>(
        `SELECT t.tgname
           FROM pg_trigger t
           JOIN pg_class c ON c.oid = t.tgrelid
          WHERE NOT t.tgisinternal
            AND t.tgname LIKE '%analysis_enqueue'
          ORDER BY t.tgname ASC`,
      );
      expect(triggers.rows.map((row) => row.tgname)).toEqual([
        'fuel_recalc_requests_analysis_enqueue',
        'fuel_segment_trips_analysis_enqueue',
        'fuel_segments_analysis_enqueue',
        'trip_verdicts_analysis_enqueue',
        'trips_analysis_enqueue',
      ]);
    });

    it('lista y ficha: cancelado sin métricas frente a excluido, incompleto y sin veredicto no comparables', async () => {
      const unitId = await makeUnit('S3-NC');

      const cancelledTripId = await insertTrip(unitId, {
        status: 'cancelado',
        plannedDepartureAt: at(18),
        plannedReturnAt: at(21),
        startedAt: null,
        cancelledAt: at(7, 45),
        cancelReason: 'El pedido se canceló antes de salir',
      });
      await upsertVerdict(cancelledTripId, 'excluido', {
        excludedBy: null,
        exclusionReason: 'cancelado',
        evaluatedAt: at(7, 45),
        frozenAt: at(7, 45),
      });

      const excludedTripId = await insertTrip(unitId);
      await insertPointsForTrip(unitId, excludedTripId);
      const excludedStop = await addDeliveryStop(
        pool,
        excludedTripId,
        1,
        { withOrder: true, etaAt: at(9) },
        { userId: supervisorId, center: CENTER },
      );
      await addStopEntry(pool, unitId, excludedTripId, excludedStop.stopId, at(9, 14));
      await upsertVerdict(excludedTripId, 'excluido', {
        excludedBy: supervisorId,
        exclusionReason: 'La unidad salió con carga ajena al viaje',
        evaluatedAt: at(18, 5),
      });

      const incompleteTripId = await insertTrip(unitId);
      await insertPointsForTrip(unitId, incompleteTripId);
      await upsertVerdict(incompleteTripId, 'incompleto', {
        evaluatedAt: at(18),
        coverageRatio: 0.5,
      });

      const noVerdictTripId = await insertTrip(unitId);
      await insertPointsForTrip(unitId, noVerdictTripId);

      const reconcile = await reconcileViaHttp({
        tripIds: [cancelledTripId, excludedTripId, incompleteTripId, noVerdictTripId],
      });
      expect(reconcile.statusCode, reconcile.body).toBe(200);
      expect(reconcile.json()).toMatchObject({ processed: 4, failed: 0 });

      const listRes = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips?unitId=${unitId}&date=${day}`,
        cookies: cookieFor(supervisorCookie),
      });
      expect(listRes.statusCode).toBe(200);
      const list = listRes.json() as AnalysisTripListResponse;
      const byId = new Map(list.items.map((item) => [item.id, item]));

      expect(byId.get(cancelledTripId)).toMatchObject({
        status: 'cancelado',
        nonComparable: true,
        nonComparableCode: 'cancelado',
        nonComparableReason: 'El pedido se canceló antes de salir',
        cancelReason: 'El pedido se canceló antes de salir',
        summaryStatus: 'listo',
      });
      expect(byId.get(cancelledTripId)?.cancelledAt).toBeTruthy();

      expect(byId.get(excludedTripId)).toMatchObject({
        status: 'cerrado',
        verdict: 'excluido',
        nonComparable: true,
        nonComparableCode: 'excluido',
        nonComparableReason: 'La unidad salió con carga ajena al viaje',
        excludedByName: 'Supervisora Análisis Tres',
        exclusionReason: 'La unidad salió con carga ajena al viaje',
      });
      expect(byId.get(excludedTripId)?.excludedAt).toBe(at(18, 5).toISOString());

      expect(byId.get(incompleteTripId)).toMatchObject({
        verdict: 'incompleto',
        nonComparable: true,
        nonComparableCode: 'incompleto',
        nonComparableReason: 'Veredicto incompleto de continuidad',
      });

      expect(byId.get(noVerdictTripId)).toMatchObject({
        verdict: null,
        nonComparable: true,
        nonComparableCode: 'sin_veredicto',
        nonComparableReason: 'Sin veredicto (pendiente de evaluación)',
      });

      const cancelledDetail = await getDetail(cancelledTripId);
      expect(cancelledDetail).toMatchObject({
        status: 'cancelado',
        nonComparable: true,
        nonComparableCode: 'cancelado',
        summaryStatus: 'listo',
        map: null,
        cancelledAt: at(7, 45).toISOString(),
        cancelReason: 'El pedido se canceló antes de salir',
      });
      expect(cancelledDetail.summary).toMatchObject({
        cancelled: true,
        cancelReason: 'El pedido se canceló antes de salir',
        reasons: [expect.objectContaining({ code: 'viaje_cancelado' })],
      });
      expect(cancelledDetail.summary && 'time' in cancelledDetail.summary).toBe(false);

      const excludedDetail = await getDetail(excludedTripId);
      const excludedSummary = summaryOf(excludedDetail);
      expect(excludedSummary.verdict).toMatchObject({
        verdict: 'excluido',
        comparable: false,
        excludedByName: 'Supervisora Análisis Tres',
        excludedAt: at(18, 5).toISOString(),
        exclusionReason: 'La unidad salió con carga ajena al viaje',
      });
      expect(excludedSummary.verdict.reasons).toEqual([
        expect.objectContaining({ code: 'veredicto_excluido', scope: 'veredicto' }),
      ]);
      expect(excludedSummary.time.comparable).toBe(false);
      expect(excludedSummary.stops[0]).toMatchObject({
        comparable: false,
        hasArrival: true,
        arrivalDiffMinutes: 14,
      });
      expect(excludedSummary.corridor.deviation.comparable).toBe(false);
      expect(excludedSummary.fuel.comparable).toBe(false);
      expect(excludedDetail.map?.plannedRoute?.version).toBe(1);

      const incompleteDetail = await getDetail(incompleteTripId);
      const incompleteSummary = summaryOf(incompleteDetail);
      expect(incompleteSummary.verdict).toMatchObject({
        verdict: 'incompleto',
        comparable: false,
      });
      expect(incompleteSummary.verdict.reasons).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: 'veredicto_incompleto', scope: 'veredicto' }),
          expect.objectContaining({ code: 'cobertura_insuficiente', scope: 'veredicto' }),
        ]),
      );
      expect(incompleteSummary.time.comparable).toBe(false);
      expect(incompleteSummary.reasons).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: 'veredicto_incompleto', scope: 'veredicto' }),
          expect.objectContaining({ code: 'cobertura_insuficiente', scope: 'veredicto' }),
        ]),
      );

      const noVerdictDetail = await getDetail(noVerdictTripId);
      const noVerdictSummary = summaryOf(noVerdictDetail);
      expect(noVerdictSummary.verdict).toMatchObject({ verdict: null, comparable: false });
      expect(noVerdictSummary.verdict.reasons).toEqual([
        expect.objectContaining({ code: 'veredicto_pendiente', scope: 'veredicto' }),
      ]);
      expect(noVerdictSummary.time.comparable).toBe(false);
      expect(noVerdictDetail.reasons).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: 'veredicto_pendiente', scope: 'veredicto' }),
        ]),
      );
    }, 60_000);

    it('triggers solo encolan y los cambios antes de congelar recalculan la parte afectada', async () => {
      const unitId = await makeUnit('S3-TRG');
      const tripId = await insertTrip(unitId);
      await insertPointsForTrip(unitId, tripId);
      await upsertVerdict(tripId, 'completo');

      const queued = await pool.query<{
        status: string;
        requested_reason: string;
        request_version: string;
      }>(
        `SELECT status, requested_reason, request_version
           FROM analysis_trip_summaries WHERE trip_id = $1`,
        [tripId],
      );
      expect(queued.rows[0]).toMatchObject({
        status: 'pendiente',
        requested_reason: 'veredicto',
      });
      const versionAfterVerdict = Number(queued.rows[0]!.request_version);
      expect(versionAfterVerdict).toBeGreaterThanOrEqual(2);

      const sourcesBefore = await dumpTables();
      const first = await reconcileViaHttp({ tripIds: [tripId] });
      expect(first.statusCode, first.body).toBe(200);
      expect(first.json()).toMatchObject({ processed: 1, failed: 0 });
      expect(await dumpTables()).toEqual(sourcesBefore);

      const ready = await pool.query<{
        status: string;
        content_frozen_at: Date | null;
        fuel_frozen_at: Date | null;
      }>(
        `SELECT status, content_frozen_at, fuel_frozen_at
           FROM analysis_trip_summaries WHERE trip_id = $1`,
        [tripId],
      );
      expect(ready.rows[0]).toMatchObject({
        status: 'listo',
        content_frozen_at: null,
        fuel_frozen_at: null,
      });
      const initial = summaryOf(await getDetail(tripId));
      expect(initial.verdict.verdict).toBe('completo');
      expect(initial.freeze.time).toEqual({ state: 'en_conciliacion', frozenAt: null });
      expect(initial.freeze.fuel).toEqual({ state: 'sin_atribucion', frozenAt: null });

      // Cambiar el veredicto (punto atrasado recalculado por E05) solo encola.
      const beforeVerdictSources = await dumpTables([
        'trips',
        'telemetry_points',
        'geofence_events',
        'fuel_segments',
        'fuel_segment_trips',
      ]);
      await upsertVerdict(tripId, 'incompleto', {
        evaluatedAt: at(19),
        coverageRatio: 0.5,
      });
      expect(
        await dumpTables([
          'trips',
          'telemetry_points',
          'geofence_events',
          'fuel_segments',
          'fuel_segment_trips',
        ]),
      ).toEqual(beforeVerdictSources);
      const afterIncompleteQueue = await pool.query<{
        status: string;
        request_version: string;
      }>(
        `SELECT status, request_version FROM analysis_trip_summaries WHERE trip_id = $1`,
        [tripId],
      );
      expect(afterIncompleteQueue.rows[0]?.status).toBe('pendiente');
      expect(Number(afterIncompleteQueue.rows[0]?.request_version)).toBeGreaterThan(
        versionAfterVerdict,
      );

      const second = await reconcileViaHttp({ tripIds: [tripId] });
      expect(second.statusCode, second.body).toBe(200);
      expect(second.json()).toMatchObject({ processed: 1, failed: 0 });
      const afterIncomplete = summaryOf(await getDetail(tripId));
      expect(afterIncomplete.verdict.verdict).toBe('incompleto');
      expect(afterIncomplete.verdict.comparable).toBe(false);
      expect(afterIncomplete.freeze.time.state).toBe('en_conciliacion');
      expect(
        afterIncomplete.reasons.some((reason) => reason.code === 'veredicto_incompleto'),
      ).toBe(true);

      // Punto atrasado: E05 actualiza el veredicto y el trigger reencola el resumen.
      const beforeLatePoint = await dumpTables(['telemetry_points', 'geofence_events']);
      await insertPoint(pool, { unitId, at: at(9, 30), lat: CENTER.lat, lng: CENTER.lng });
      expect(await dumpTables(['geofence_events'])).toEqual({
        geofence_events: beforeLatePoint.geofence_events,
      });
      const geofenceCount = await pool.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM geofence_events WHERE trip_id = $1`,
        [tripId],
      );
      expect(geofenceCount.rows[0]?.total).toBe('0');
      await upsertVerdict(tripId, 'completo', { evaluatedAt: at(19, 30) });
      const third = await reconcileViaHttp({ tripIds: [tripId] });
      expect(third.statusCode, third.body).toBe(200);
      expect(third.json()).toMatchObject({ processed: 1, failed: 0 });
      const recomputed = summaryOf(await getDetail(tripId));
      expect(recomputed.verdict.verdict).toBe('completo');
      expect(recomputed.corridor.pointCounts.total).toBeGreaterThanOrEqual(5);

      // Señales de combustible: tablas fuente intactas por los triggers, solo encolan.
      const fuelSegmentId = await insertClosedSegment({
        unitId,
        openedAt: at(8, 30),
        closedAt: at(16),
      });
      const sourcesBeforeSegmentTrigger = await dumpTables([
        'trips',
        'trip_verdicts',
        'telemetry_points',
        'geofence_events',
        'fuel_segment_trips',
      ]);
      await pool.query(
        `UPDATE fuel_segments
            SET completeness = 'completo', updated_at = now()
          WHERE id = $1`,
        [fuelSegmentId],
      );
      expect(
        await dumpTables([
          'trips',
          'trip_verdicts',
          'telemetry_points',
          'geofence_events',
          'fuel_segment_trips',
        ]),
      ).toEqual(sourcesBeforeSegmentTrigger);
      const afterSegment = await pool.query<{ status: string; requested_reason: string }>(
        `SELECT status, requested_reason FROM analysis_trip_summaries WHERE trip_id = $1`,
        [tripId],
      );
      expect(afterSegment.rows[0]).toMatchObject({
        status: 'pendiente',
        requested_reason: 'combustible',
      });
      const fuelSources = await dumpTables([
        'trips',
        'trip_verdicts',
        'telemetry_points',
        'geofence_events',
        'fuel_segment_trips',
      ]);
      await pool.query(
        `UPDATE fuel_segments
            SET completeness = 'incompleto',
                incomplete_reasons = $2::jsonb,
                updated_at = now()
          WHERE id = $1`,
        [
          fuelSegmentId,
          JSON.stringify([{ code: 'sin_km', tripId: null, detail: null }]),
        ],
      );
      expect(
        await dumpTables([
          'trips',
          'trip_verdicts',
          'telemetry_points',
          'geofence_events',
          'fuel_segment_trips',
        ]),
      ).toEqual(fuelSources);
      const queuedBySegment = await pool.query<{ status: string; request_version: string }>(
        `SELECT status, request_version FROM analysis_trip_summaries WHERE trip_id = $1`,
        [tripId],
      );
      expect(queuedBySegment.rows[0]?.status).toBe('pendiente');
      const versionAfterSegment = Number(queuedBySegment.rows[0]!.request_version);

      await insertPiece({ segmentId: fuelSegmentId, tripId });
      const queuedByPiece = await pool.query<{ request_version: string }>(
        `SELECT request_version FROM analysis_trip_summaries WHERE trip_id = $1`,
        [tripId],
      );
      expect(Number(queuedByPiece.rows[0]?.request_version)).toBeGreaterThan(
        versionAfterSegment,
      );
      const versionAfterPiece = Number(queuedByPiece.rows[0]!.request_version);
      const afterPieceSources = await dumpTables([
        'trips',
        'trip_verdicts',
        'telemetry_points',
        'geofence_events',
      ]);

      await pool.query(
        `INSERT INTO fuel_segment_recalc_requests (
           segment_id, reason, requested_at, next_attempt_at, attempts,
           last_error, dead_lettered_at, terminal_reason
         )
         VALUES ($1, 'punto_atrasado', now(), now(), 0, NULL, NULL, NULL)`,
        [fuelSegmentId],
      );
      const queuedByRequest = await pool.query<{ request_version: string }>(
        `SELECT request_version FROM analysis_trip_summaries WHERE trip_id = $1`,
        [tripId],
      );
      expect(Number(queuedByRequest.rows[0]?.request_version)).toBeGreaterThan(
        versionAfterPiece,
      );
      expect(
        await dumpTables([
          'trips',
          'trip_verdicts',
          'telemetry_points',
          'geofence_events',
        ]),
      ).toEqual(afterPieceSources);
    }, 60_000);

    it('congela por componentes: contenido con el veredicto, combustible con sus tramos y sin_atribucion no bloquea', async () => {
      const unitId = await makeUnit('S3-FRZ');
      const tripId = await insertTrip(unitId);
      await insertPointsForTrip(unitId, tripId);
      await upsertVerdict(tripId, 'completo');
      const seg1 = await insertClosedSegment({
        unitId,
        openedAt: at(8, 30),
        closedAt: at(12),
      });
      const seg2 = await insertClosedSegment({
        unitId,
        openedAt: at(12, 30),
        closedAt: at(17),
      });
      await insertPiece({
        segmentId: seg1,
        tripId,
        portion: 'antes_del_cierre',
        shareRatio: '0.4',
        litersAttributed: '10.00',
        costMxnAttributed: '250.00',
      });
      await insertPiece({
        segmentId: seg2,
        tripId,
        portion: 'entre_cortes',
        shareRatio: '0.6',
        litersAttributed: '15.00',
        costMxnAttributed: '350.00',
      });

      const first = await reconcileViaHttp({ tripIds: [tripId] });
      expect(first.statusCode, first.body).toBe(200);
      expect(first.json()).toMatchObject({ processed: 1, failed: 0 });
      const beforeFreeze = summaryOf(await getDetail(tripId));
      expect(beforeFreeze.freeze.time).toEqual({ state: 'en_conciliacion', frozenAt: null });
      expect(beforeFreeze.freeze.fuel).toEqual({ state: 'en_conciliacion', frozenAt: null });
      expect(beforeFreeze.fuel.isFrozen).toBe(false);

      const verdictFrozenAt = at(20);
      await upsertVerdict(tripId, 'completo', {
        evaluatedAt: at(18),
        frozenAt: verdictFrozenAt,
      });
      const freezeContent = await reconcileViaHttp({ tripIds: [tripId] });
      expect(freezeContent.statusCode, freezeContent.body).toBe(200);
      expect(freezeContent.json()).toMatchObject({ processed: 1, failed: 0 });
      const contentFrozen = await pool.query<{
        content_frozen_at: Date;
        fuel_frozen_at: Date | null;
        content: Record<string, unknown>;
      }>(
        `SELECT content_frozen_at, fuel_frozen_at, content
           FROM analysis_trip_summaries WHERE trip_id = $1`,
        [tripId],
      );
      expect(contentFrozen.rows[0]?.content_frozen_at.toISOString()).toBe(
        verdictFrozenAt.toISOString(),
      );
      expect(contentFrozen.rows[0]?.fuel_frozen_at).toBeNull();
      const frozenDetail = summaryOf(await getDetail(tripId));
      expect(frozenDetail.freeze.time).toEqual({
        state: 'firme',
        frozenAt: verdictFrozenAt.toISOString(),
      });
      expect(frozenDetail.freeze.corridor).toEqual(frozenDetail.freeze.time);
      expect(frozenDetail.freeze.verdict).toEqual(frozenDetail.freeze.time);
      expect(frozenDetail.freeze.fuel).toEqual({
        state: 'en_conciliacion',
        frozenAt: null,
      });
      const savedContent = contentFrozen.rows[0]!.content;

      // Cambian fuentes de contenido con el contenido firme: no se recalcula ni se reabre.
      await pool.query(
        `UPDATE trips SET planned_return_at = planned_return_at + interval '10 minutes' WHERE id = $1`,
        [tripId],
      );
      await upsertVerdict(tripId, 'incompleto', {
        evaluatedAt: at(19),
        frozenAt: verdictFrozenAt,
      });
      // E04 reencola sus tramos por el cambio de veredicto; el worker de E04
      // los habría drenado antes de esta nueva foto del resumen.
      await pool.query(
        `DELETE FROM fuel_segment_recalc_requests WHERE segment_id = ANY($1::uuid[])`,
        [[seg1, seg2]],
      );
      const contentStillFrozen = await reconcileViaHttp({ tripIds: [tripId] });
      expect(contentStillFrozen.statusCode, contentStillFrozen.body).toBe(200);
      expect(contentStillFrozen.json()).toMatchObject({ processed: 1, failed: 0 });
      const contentAfter = await pool.query<{ content: Record<string, unknown>; fuel: Record<string, unknown> }>(
        `SELECT content, fuel FROM analysis_trip_summaries WHERE trip_id = $1`,
        [tripId],
      );
      const afterContent = contentAfter.rows[0]!.content;
      expect({
        time: afterContent.time,
        stops: afterContent.stops,
        corridor: afterContent.corridor,
        verdict: afterContent.verdict,
      }).toEqual({
        time: savedContent.time,
        stops: savedContent.stops,
        corridor: savedContent.corridor,
        verdict: savedContent.verdict,
      });
      expect(contentAfter.rows[0]!.fuel.status).toBe('con_atribucion');

      // Congelar un solo tramo no congela el combustible completo.
      const seg1FrozenAt = at(21);
      await pool.query(
        `UPDATE fuel_segments SET frozen_at = $2, updated_at = now() WHERE id = $1`,
        [seg1, seg1FrozenAt],
      );
      const partial = await reconcileViaHttp({ tripIds: [tripId] });
      expect(partial.statusCode, partial.body).toBe(200);
      expect(partial.json()).toMatchObject({ processed: 1, failed: 0 });
      const partialRow = await pool.query<{ fuel_frozen_at: Date | null }>(
        `SELECT fuel_frozen_at FROM analysis_trip_summaries WHERE trip_id = $1`,
        [tripId],
      );
      expect(partialRow.rows[0]?.fuel_frozen_at).toBeNull();
      const partialDetail = summaryOf(await getDetail(tripId));
      expect(partialDetail.freeze.fuel).toEqual({
        state: 'en_conciliacion',
        frozenAt: null,
      });
      expect(partialDetail.fuel.items[0]).toMatchObject({ isFrozen: true });
      expect(partialDetail.fuel.items[1]).toMatchObject({ isFrozen: false });

      const seg2FrozenAt = at(22);
      await pool.query(
        `UPDATE fuel_segments SET frozen_at = $2, updated_at = now() WHERE id = $1`,
        [seg2, seg2FrozenAt],
      );
      const complete = await reconcileViaHttp({ tripIds: [tripId] });
      expect(complete.statusCode, complete.body).toBe(200);
      expect(complete.json()).toMatchObject({ processed: 1, failed: 0 });
      const completeRow = await pool.query<{
        fuel_frozen_at: Date;
        status: string;
        request_version: string;
      }>(
        `SELECT fuel_frozen_at, status, request_version
           FROM analysis_trip_summaries WHERE trip_id = $1`,
        [tripId],
      );
      expect(completeRow.rows[0]?.fuel_frozen_at.toISOString()).toBe(
        seg2FrozenAt.toISOString(),
      );
      const completeDetail = summaryOf(await getDetail(tripId));
      expect(completeDetail.freeze.fuel).toEqual({
        state: 'firme',
        frozenAt: seg2FrozenAt.toISOString(),
      });
      expect(completeDetail.fuel.isFrozen).toBe(true);
      expect(completeDetail.fuel.frozenAt).toBe(seg2FrozenAt.toISOString());

      // Ambos componentes firmes: los triggers ya no tocan la fila.
      const frozenSnapshot = await pool.query(
        `SELECT status, request_version, content, fuel, content_frozen_at, fuel_frozen_at
           FROM analysis_trip_summaries WHERE trip_id = $1`,
        [tripId],
      );
      await pool.query(
        `UPDATE trips SET planned_return_at = planned_return_at + interval '5 minutes' WHERE id = $1`,
        [tripId],
      );
      await upsertVerdict(tripId, 'completo', {
        evaluatedAt: at(19, 45),
        frozenAt: verdictFrozenAt,
      });
      await pool.query(
        `UPDATE trips SET planned_return_at = planned_return_at + interval '1 minute' WHERE id = $1`,
        [tripId],
      );
      const frozenAfter = await pool.query(
        `SELECT status, request_version, content, fuel, content_frozen_at, fuel_frozen_at
           FROM analysis_trip_summaries WHERE trip_id = $1`,
        [tripId],
      );
      expect(frozenAfter.rows).toEqual(frozenSnapshot.rows);

      // Sin atribución no bloquea el congelamiento del contenido.
      const unitSin = await makeUnit('S3-SIN');
      const sinTripId = await insertTrip(unitSin);
      await insertPointsForTrip(unitSin, sinTripId);
      await upsertVerdict(sinTripId, 'completo', {
        evaluatedAt: at(18),
        frozenAt: verdictFrozenAt,
      });
      const sinReconcile = await reconcileViaHttp({ tripIds: [sinTripId] });
      expect(sinReconcile.statusCode, sinReconcile.body).toBe(200);
      expect(sinReconcile.json()).toMatchObject({ processed: 1, failed: 0 });
      const sinDetail = summaryOf(await getDetail(sinTripId));
      expect(sinDetail.freeze.time).toEqual({
        state: 'firme',
        frozenAt: verdictFrozenAt.toISOString(),
      });
      expect(sinDetail.freeze.fuel).toEqual({ state: 'sin_atribucion', frozenAt: null });
      const sinRow = await pool.query<{
        content_frozen_at: Date;
        fuel_frozen_at: Date | null;
        content: Record<string, unknown>;
      }>(
        `SELECT content_frozen_at, fuel_frozen_at, content
           FROM analysis_trip_summaries WHERE trip_id = $1`,
        [sinTripId],
      );
      expect(sinRow.rows[0]?.content_frozen_at.toISOString()).toBe(
        verdictFrozenAt.toISOString(),
      );
      expect(sinRow.rows[0]?.fuel_frozen_at).toBeNull();
      const sinSaved = sinRow.rows[0]!.content;
      await pool.query(
        `UPDATE trips SET planned_return_at = planned_return_at + interval '4 minutes' WHERE id = $1`,
        [sinTripId],
      );
      const sinAgain = await reconcileViaHttp({ tripIds: [sinTripId] });
      expect(sinAgain.statusCode, sinAgain.body).toBe(200);
      expect(sinAgain.json()).toMatchObject({ processed: 1, failed: 0 });
      const sinAfter = await pool.query<{ content: Record<string, unknown> }>(
        `SELECT content FROM analysis_trip_summaries WHERE trip_id = $1`,
        [sinTripId],
      );
      expect({
        time: sinAfter.rows[0]!.content.time,
        stops: sinAfter.rows[0]!.content.stops,
        corridor: sinAfter.rows[0]!.content.corridor,
        verdict: sinAfter.rows[0]!.content.verdict,
      }).toEqual({
        time: sinSaved.time,
        stops: sinSaved.stops,
        corridor: sinSaved.corridor,
        verdict: sinSaved.verdict,
      });

      // El contenido sigue firme, pero los motivos e insumos agregados del
      // combustible vigente se actualizan con el bloque `fuel` separado.
      const sinSeg = await insertClosedSegment({
        unitId: unitSin,
        openedAt: at(8, 30),
        closedAt: at(16),
      });
      await insertPiece({ segmentId: sinSeg, tripId: sinTripId });
      const sinWithFuelReconcile = await reconcileViaHttp({ tripIds: [sinTripId] });
      expect(sinWithFuelReconcile.statusCode, sinWithFuelReconcile.body).toBe(200);
      expect(sinWithFuelReconcile.json()).toMatchObject({ processed: 1, failed: 0 });
      const sinWithFuel = summaryOf(await getDetail(sinTripId));
      expect(sinWithFuel.fuel.status).toBe('con_atribucion');
      expect(sinWithFuel.time).toEqual(sinDetail.time);
      expect(sinWithFuel.freeze.time).toEqual({
        state: 'firme',
        frozenAt: verdictFrozenAt.toISOString(),
      });
      expect(
        sinWithFuel.reasons.some((reason) => reason.code === 'sin_atribucion'),
      ).toBe(false);
      expect(sinWithFuel.reasons.some((reason) => reason.code === 'atribucion_en_calculo')).toBe(
        false,
      );
      expect(sinWithFuel.inputs.fuelSegmentIds).toEqual([sinSeg]);

      const persistedSin = await pool.query<{
        content: Record<string, unknown>;
        fuel: Record<string, unknown>;
      }>(
        `SELECT content, fuel FROM analysis_trip_summaries WHERE trip_id = $1`,
        [sinTripId],
      );
      const persistedContent = persistedSin.rows[0]!.content as {
        reasons: Array<{ code: string }>;
        inputs: { fuelSegmentIds: string[] };
        freeze: { fuel: { state: string; frozenAt: string | null } };
      };
      expect(persistedContent.reasons.some((reason) => reason.code === 'sin_atribucion')).toBe(
        false,
      );
      expect(persistedContent.inputs.fuelSegmentIds).toEqual([sinSeg]);
      expect(persistedContent.freeze.fuel).toEqual({
        state: 'en_conciliacion',
        frozenAt: null,
      });
      expect(persistedSin.rows[0]!.fuel.status).toBe('con_atribucion');

      // Lectura sin reconciliar: una fila con content añejo y fuel nuevo se
      // recompone solo en la proyección de detalle y summaries.
      await pool.query(
        `UPDATE analysis_trip_summaries SET content = $2::jsonb WHERE trip_id = $1`,
        [sinTripId, JSON.stringify(sinSaved)],
      );
      const readRecomposed = summaryOf(await getDetail(sinTripId));
      expect(
        readRecomposed.reasons.some((reason) => reason.code === 'sin_atribucion'),
      ).toBe(false);
      expect(readRecomposed.inputs.fuelSegmentIds).toEqual([sinSeg]);
      expect(readRecomposed.freeze.fuel).toEqual({ state: 'en_conciliacion', frozenAt: null });
      const summariesRecomposed = await getSummaries(`from=${day}&to=${day}&unitId=${unitSin}`);
      const record = summariesRecomposed.items.find((item) => item.id === sinTripId);
      const recordSummary = record?.summary as AnalysisSummaryPayload;
      expect(recordSummary.reasons.some((reason) => reason.code === 'sin_atribucion')).toBe(
        false,
      );
      expect(recordSummary.inputs.fuelSegmentIds).toEqual([sinSeg]);
      expect(record?.freeze?.fuel).toEqual({ state: 'en_conciliacion', frozenAt: null });

      // Contenido congelado corrupto no se reescribe al reconciliar.
      const corruptUnit = await makeUnit('S3-COR');
      const corruptTrip = await insertTrip(corruptUnit);
      await insertPointsForTrip(corruptUnit, corruptTrip);
      await upsertVerdict(corruptTrip, 'completo', {
        evaluatedAt: at(18),
        frozenAt: verdictFrozenAt,
      });
      const corruptFirst = await reconcileViaHttp({ tripIds: [corruptTrip] });
      expect(corruptFirst.statusCode, corruptFirst.body).toBe(200);
      expect(corruptFirst.json()).toMatchObject({ processed: 1, failed: 0 });
      const corruptBefore = await pool.query<{ content_frozen_at: Date }>(
        `UPDATE analysis_trip_summaries
            SET content = '[]'::jsonb
          WHERE trip_id = $1
          RETURNING content_frozen_at`,
        [corruptTrip],
      );
      await pool.query(
        `UPDATE trips SET planned_return_at = planned_return_at + interval '3 minutes' WHERE id = $1`,
        [corruptTrip],
      );
      const corruptAgain = await reconcileViaHttp({ tripIds: [corruptTrip] });
      expect(corruptAgain.statusCode, corruptAgain.body).toBe(200);
      expect(corruptAgain.json()).toMatchObject({ processed: 1, failed: 0 });
      const corruptAfter = await pool.query<{
        content: unknown;
        content_frozen_at: Date;
      }>(
        `SELECT content, content_frozen_at
           FROM analysis_trip_summaries WHERE trip_id = $1`,
        [corruptTrip],
      );
      expect(corruptAfter.rows[0]!.content).toEqual([]);
      expect(corruptAfter.rows[0]!.content_frozen_at.toISOString()).toBe(
        corruptBefore.rows[0]!.content_frozen_at.toISOString(),
      );
    }, 60_000);

    it('GET /analysis/summaries por rango para E06: roles, validación, filtros, paginación, freeze e insumos sin recalcular', async () => {
      const unitId = await makeUnit('S3-RNG');
      const otherUnitId = await makeUnit('S3-OTH');

      const readyTripId = await insertTrip(unitId, {
        plannedDepartureAt: at(9),
        plannedReturnAt: at(18),
      });
      const readyStop = await addDeliveryStop(
        pool,
        readyTripId,
        1,
        { withOrder: true, etaAt: at(10) },
        { userId: supervisorId, center: CENTER },
      );
      await addStopEntry(pool, unitId, readyTripId, readyStop.stopId, at(10, 5));
      await insertPointsForTrip(unitId, readyTripId);
      await upsertVerdict(readyTripId, 'completo', {
        evaluatedAt: at(18, 30),
        frozenAt: at(20),
      });
      const readySeg = await insertClosedSegment({
        unitId,
        openedAt: at(8, 30),
        closedAt: at(18),
      });
      await insertPiece({ segmentId: readySeg, tripId: readyTripId });
      await pool.query(
        `UPDATE fuel_segments SET frozen_at = $2, updated_at = now() WHERE id = $1`,
        [readySeg, at(21)],
      );
      await pool.query(
        `DELETE FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [readySeg],
      );

      const cancelledTripId = await insertTrip(unitId, {
        status: 'cancelado',
        plannedDepartureAt: at(7),
        plannedReturnAt: at(8),
        startedAt: null,
        cancelledAt: at(6, 30),
        cancelReason: 'Cancelado antes de rango',
      });
      await upsertVerdict(cancelledTripId, 'excluido', {
        excludedBy: null,
        exclusionReason: 'cancelado',
        evaluatedAt: at(6, 30),
        frozenAt: at(6, 30),
      });

      // Viaje terminal sin fila de resumen: la lectura lo expone como pendiente.
      const pendingTripId = await insertTrip(unitId, {
        plannedDepartureAt: at(6),
        plannedReturnAt: at(7),
        fireTrigger: false,
      });

      // Fila en cálculo expuesta sin resumen.
      const calculatingTripId = await insertTrip(unitId, {
        plannedDepartureAt: at(5),
        plannedReturnAt: at(6),
        startedAt: null,
      });
      await upsertVerdict(calculatingTripId, 'completo', { evaluatedAt: at(6, 30) });
      await pool.query(
        `UPDATE analysis_trip_summaries
            SET status = 'en_calculo', started_at = now(), started_version = request_version
          WHERE trip_id = $1`,
        [calculatingTripId],
      );

      const otherTripId = await insertTrip(otherUnitId, {
        plannedDepartureAt: at(11),
        plannedReturnAt: at(20),
      });
      await upsertVerdict(otherTripId, 'completo', { evaluatedAt: at(20, 30) });

      const readyReconcile = await reconcileViaHttp({
        tripIds: [readyTripId, cancelledTripId],
      });
      expect(readyReconcile.statusCode, readyReconcile.body).toBe(200);
      expect(readyReconcile.json()).toMatchObject({ processed: 2, failed: 0 });

      for (const cookie of [vendorCookie, adminCookie]) {
        const forbidden = await app.inject({
          method: 'GET',
          url: `/api/v1/analysis/summaries?from=${day}&to=${day}`,
          cookies: cookieFor(cookie),
        });
        expect(forbidden.statusCode).toBe(403);
        expect(forbidden.json()).toMatchObject({ code: 'FORBIDDEN' });
      }

      const missingRange = await app.inject({
        method: 'GET',
        url: '/api/v1/analysis/summaries',
        cookies: cookieFor(ownerCookie),
      });
      expect(missingRange.statusCode).toBe(400);
      expect(missingRange.json().code).toBe('VALIDATION_ERROR');
      expect(missingRange.json().fields.from).toBeTruthy();
      expect(missingRange.json().fields.to).toBeTruthy();

      const inverted = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/summaries?from=${day}&to=${addCalendarDays(day, -1)}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(inverted.statusCode).toBe(400);
      expect(inverted.json().fields.from).toBeTruthy();

      const future = await app.inject({
        method: 'GET',
        url: '/api/v1/analysis/summaries?from=2099-01-01&to=2099-01-02',
        cookies: cookieFor(ownerCookie),
      });
      expect(future.statusCode).toBe(400);
      expect(future.json().fields.to).toBeTruthy();

      const outOfRetention = await app.inject({
        method: 'GET',
        url: '/api/v1/analysis/summaries?from=2020-01-01&to=2020-01-02',
        cookies: cookieFor(ownerCookie),
      });
      expect(outOfRetention.statusCode).toBe(400);
      expect(outOfRetention.json().fields.from[0]).toContain('retención');

      const invalidDate = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/summaries?from=2026-13-01&to=${day}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(invalidDate.statusCode).toBe(400);
      expect(invalidDate.json().fields.from).toBeTruthy();

      const summariesBefore = await dumpTables(['analysis_trip_summaries']);
      const sourcesBefore = await dumpTables();

      const all = await getSummaries(`from=${day}&to=${day}&unitId=${unitId}`, supervisorCookie);
      expect(Object.keys(all).sort()).toEqual(['filters', 'items', 'nextCursor', 'retention']);
      expect(all.filters).toEqual({
        unitId,
        from: day,
        to: day,
        verdict: null,
        summaryStatus: null,
      });
      expect(all.retention.months).toBeGreaterThanOrEqual(36);
      expect(all.nextCursor).toBeNull();
      expect(all.items).toHaveLength(4);
      expect(new Set(all.items.map((item) => item.id))).toEqual(
        new Set([readyTripId, cancelledTripId, pendingTripId, calculatingTripId]),
      );
      const byId = new Map(all.items.map((item) => [item.id, item]));

      const ready = byId.get(readyTripId)!;
      expect(ready).toMatchObject({
        id: readyTripId,
        unit: { id: unitId, code: 'S3-RNG' },
        operationalDate: day,
        status: 'cerrado',
        verdict: 'completo',
        summaryStatus: 'listo',
        nonComparable: false,
        freeze: {
          time: { state: 'firme', frozenAt: at(20).toISOString() },
          corridor: { state: 'firme', frozenAt: at(20).toISOString() },
          verdict: { state: 'firme', frozenAt: at(20).toISOString() },
          fuel: { state: 'firme', frozenAt: at(21).toISOString() },
        },
      });
      expect(ready.calculatedAt).toBeTruthy();
      const readySummary = ready.summary as AnalysisSummaryPayload;
      expect(readySummary).toMatchObject({
        tripId: readyTripId,
        unitId,
        operationalDate: day,
        routeVersion: 1,
        calculatorVersion: 1,
        verdict: {
          verdict: 'completo',
          comparable: true,
          frozenAt: at(20).toISOString(),
        },
        inputs: {
          routeVersionId: expect.any(String),
          tripStopIds: [readyStop.stopId],
          orderIds: [readyStop.orderId],
          fuelSegmentIds: [readySeg],
        },
      });
      expect(readySummary.stops[0]).toMatchObject({
        tripStopId: readyStop.stopId,
        arrivedAt: at(10, 5).toISOString(),
      });
      expect(readySummary.fuel.status).toBe('con_atribucion');
      expect(readySummary.reasons).toEqual(expect.any(Array));

      const cancelled = byId.get(cancelledTripId)!;
      expect(cancelled).toMatchObject({
        status: 'cancelado',
        nonComparable: true,
        nonComparableCode: 'cancelado',
        summaryStatus: 'listo',
        freeze: null,
        summary: {
          cancelled: true,
          tripId: cancelledTripId,
          cancelReason: 'Cancelado antes de rango',
        },
      });

      const pending = byId.get(pendingTripId)!;
      expect(pending).toMatchObject({
        summaryStatus: 'pendiente',
        summary: null,
        freeze: null,
        calculatedAt: null,
      });

      const calculating = byId.get(calculatingTripId)!;
      expect(calculating).toMatchObject({
        summaryStatus: 'en_calculo',
        summary: null,
        freeze: null,
      });

      const completo = await getSummaries(
        `from=${day}&to=${day}&unitId=${unitId}&verdict=completo`,
      );
      expect(completo.items.map((item) => item.id).sort()).toEqual(
        [calculatingTripId, readyTripId].sort(),
      );
      const excluido = await getSummaries(
        `from=${day}&to=${day}&unitId=${unitId}&verdict=excluido`,
      );
      expect(excluido.items.map((item) => item.id)).toEqual([cancelledTripId]);
      const incompleto = await getSummaries(
        `from=${day}&to=${day}&unitId=${unitId}&verdict=incompleto`,
      );
      expect(incompleto.items).toEqual([]);
      const sinVeredicto = await getSummaries(
        `from=${day}&to=${day}&unitId=${unitId}&verdict=sin_veredicto`,
      );
      expect(sinVeredicto.items.map((item) => item.id)).toEqual([pendingTripId]);

      const listo = await getSummaries(
        `from=${day}&to=${day}&unitId=${unitId}&summaryStatus=listo`,
      );
      expect(listo.items.map((item) => item.id).sort()).toEqual(
        [cancelledTripId, readyTripId].sort(),
      );
      const enCalculo = await getSummaries(
        `from=${day}&to=${day}&unitId=${unitId}&summaryStatus=en_calculo`,
      );
      expect(enCalculo.items.map((item) => item.id)).toEqual([calculatingTripId]);
      const pendiente = await getSummaries(
        `from=${day}&to=${day}&unitId=${unitId}&summaryStatus=pendiente`,
      );
      expect(pendiente.items.map((item) => item.id)).toEqual([pendingTripId]);

      const page1 = await getSummaries(`from=${day}&to=${day}&unitId=${unitId}&limit=1`);
      expect(page1.items).toHaveLength(1);
      expect(page1.nextCursor).toBe(page1.items[0]!.id);
      const page2 = await getSummaries(
        `from=${day}&to=${day}&unitId=${unitId}&limit=1&cursor=${page1.nextCursor}`,
      );
      expect(page2.items).toHaveLength(1);
      expect(page2.items[0]!.id).not.toBe(page1.items[0]!.id);

      const foreignCursor = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/summaries?from=${day}&to=${day}&unitId=${unitId}&cursor=${otherTripId}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(foreignCursor.statusCode).toBe(400);
      expect(foreignCursor.json().fields.cursor).toBeTruthy();

      const mismatchedCursor = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/summaries?from=${day}&to=${day}&unitId=${unitId}&verdict=excluido&cursor=${readyTripId}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(mismatchedCursor.statusCode).toBe(400);
      expect(mismatchedCursor.json().fields.cursor).toBeTruthy();

      const mismatchedStatusCursor = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/summaries?from=${day}&to=${day}&unitId=${unitId}&summaryStatus=pendiente&cursor=${readyTripId}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(mismatchedStatusCursor.statusCode).toBe(400);
      expect(mismatchedStatusCursor.json().fields.cursor).toBeTruthy();

      const outsideRangeCursor = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/summaries?from=${addCalendarDays(day, -1)}&to=${addCalendarDays(day, -1)}&unitId=${unitId}&cursor=${readyTripId}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(outsideRangeCursor.statusCode).toBe(400);
      expect(outsideRangeCursor.json().fields.cursor).toBeTruthy();

      const unauthenticated = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/summaries?from=${day}&to=${day}`,
      });
      expect(unauthenticated.statusCode).toBe(401);
      expect(unauthenticated.json()).toMatchObject({ code: 'UNAUTHORIZED' });

      const badCursor = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/summaries?from=${day}&to=${day}&cursor=${crypto.randomUUID()}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(badCursor.statusCode).toBe(400);
      expect(badCursor.json().fields.cursor).toBeTruthy();

      const other = await getSummaries(`from=${day}&to=${day}&unitId=${otherUnitId}`);
      expect(other.items.map((item) => item.id)).toEqual([otherTripId]);
      expect(other.items[0]).toMatchObject({ summaryStatus: 'pendiente', summary: null });

      expect(await dumpTables(['analysis_trip_summaries'])).toEqual(summariesBefore);
      expect(await dumpTables()).toEqual(sourcesBefore);
    }, 60_000);

    it('costura interna: token por header, lock de servidor y ciclos concurrentes', async () => {
      const noToken = await reconcileViaHttp({ includeBackfill: false }, '');
      expect(noToken.statusCode).toBe(401);
      expect(noToken.json()).toMatchObject({ code: 'UNAUTHORIZED' });

      const wrongToken = await reconcileViaHttp({ includeBackfill: false }, 'incorrecto');
      expect(wrongToken.statusCode).toBe(401);

      const tokenInQuery = await app.inject({
        method: 'POST',
        url: '/api/v1/internal/analysis/reconcile?token=itest-internal-token',
        cookies: cookieFor(ownerCookie),
        payload: { includeBackfill: false },
      });
      expect(tokenInQuery.statusCode).toBe(401);

      const lockClient = await pool.connect();
      try {
        await lockClient.query('SELECT pg_advisory_lock($1)', [
          ANALYSIS_RECONCILE_SERVER_LOCK_KEY,
        ]);
        const busy = await reconcileViaHttp({ includeBackfill: false });
        expect(busy.statusCode).toBe(200);
        expect(busy.json()).toEqual({
          processed: 0,
          remaining: 0,
          failed: 0,
          backfillEnqueued: 0,
        });
      } finally {
        await lockClient
          .query('SELECT pg_advisory_unlock($1)', [ANALYSIS_RECONCILE_SERVER_LOCK_KEY])
          .catch(() => undefined);
        lockClient.release();
      }

      // Dos ciclos simultáneos: el primero mantiene el lock de sesión y el
      // segundo responde ocupado con contadores en cero.
      let signalAcquired!: () => void;
      const acquired = new Promise<void>((resolve) => {
        signalAcquired = resolve;
      });
      let releaseFirst!: () => void;
      const hold = new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
      const first = withAnalysisReconcileServerLock(
        pool,
        async () => ({ result: 'busy' as const }),
        async () => {
          signalAcquired();
          await hold;
          return { result: 'processed' as const };
        },
      );
      await acquired;
      const concurrent = await reconcileViaHttp({ includeBackfill: false });
      expect(concurrent.statusCode).toBe(200);
      expect(concurrent.json()).toEqual({
        processed: 0,
        remaining: 0,
        failed: 0,
        backfillEnqueued: 0,
      });
      releaseFirst();
      await expect(first).resolves.toEqual({ result: 'processed' });
    }, 30_000);

    it('lote máximo 20 y presupuesto comprobado antes de cada viaje', async () => {
      const unitId = await makeUnit('S3-BAT');
      const tripIds: string[] = [];
      for (let index = 0; index < 22; index += 1) {
        const tripId = await insertTrip(unitId, {
          plannedDepartureAt: at(8),
          plannedReturnAt: at(17),
          fireTrigger: false,
        });
        await upsertVerdict(tripId, 'completo', { evaluatedAt: at(18) });
        tripIds.push(tripId);
      }

      const now = new Date();
      const first = await reconcileAnalysis(
        pool,
        { tripIds, includeBackfill: false },
        { now, budgetMs: 60_000, batchSize: 50 },
      );
      expect(first.processed).toBe(20);
      expect(first.failed).toBe(0);
      expect(first.remaining).toBeGreaterThanOrEqual(2);
      const batchRows = await pool.query<{ trip_id: string; status: string }>(
        `SELECT trip_id, status FROM analysis_trip_summaries WHERE trip_id = ANY($1::uuid[])`,
        [tripIds],
      );
      expect(batchRows.rows.filter((row) => row.status === 'listo')).toHaveLength(20);
      const stillPending = batchRows.rows
        .filter((row) => row.status === 'pendiente')
        .map((row) => row.trip_id);
      expect(stillPending).toHaveLength(2);

      const second = await reconcileAnalysis(
        pool,
        { tripIds: stillPending, includeBackfill: false },
        { now: new Date(now.getTime() + 1000), budgetMs: 60_000 },
      );
      expect(second.processed).toBe(2);
      expect(second.failed).toBe(0);

      const budgetUnit = await makeUnit('S3-BGT');
      const budgetTrips: string[] = [];
      for (let index = 0; index < 3; index += 1) {
        const tripId = await insertTrip(budgetUnit, { fireTrigger: false });
        await upsertVerdict(tripId, 'completo', { evaluatedAt: at(18) });
        budgetTrips.push(tripId);
      }
      // Límite inferior del lote: 0 se acota a 1.
      const minBatchRun = await reconcileAnalysis(
        pool,
        { tripIds: budgetTrips, includeBackfill: false },
        { now: new Date(now.getTime() + 1500), budgetMs: 60_000, batchSize: 0 },
      );
      expect(minBatchRun).toMatchObject({ processed: 1, failed: 0 });
      const afterMinBatch = await pool.query<{ trip_id: string; status: string }>(
        `SELECT trip_id, status FROM analysis_trip_summaries WHERE trip_id = ANY($1::uuid[])`,
        [budgetTrips],
      );
      expect(afterMinBatch.rows.filter((row) => row.status === 'listo')).toHaveLength(1);
      const remainingBudgetTrips = afterMinBatch.rows
        .filter((row) => row.status === 'pendiente')
        .map((row) => row.trip_id);
      expect(remainingBudgetTrips).toHaveLength(2);

      const budgetRun = await reconcileAnalysis(
        pool,
        { tripIds: remainingBudgetTrips, includeBackfill: false },
        { now: new Date(now.getTime() + 2000), budgetMs: 0 },
      );
      expect(budgetRun).toMatchObject({ processed: 0, failed: 0 });
      const budgetRows = await pool.query<{
        status: string;
        started_at: Date | null;
        started_version: string | null;
      }>(
        `SELECT status, started_at, started_version
           FROM analysis_trip_summaries WHERE trip_id = ANY($1::uuid[])`,
        [remainingBudgetTrips],
      );
      expect(budgetRows.rows).toEqual([
        { status: 'pendiente', started_at: null, started_version: null },
        { status: 'pendiente', started_at: null, started_version: null },
      ]);

      // Presupuesto agotado a mitad del lote: conserva lo procesado y libera el resto.
      const midUnit = await makeUnit('S3-MID');
      const midTrips: string[] = [];
      for (let index = 0; index < 3; index += 1) {
        const tripId = await insertTrip(midUnit, { fireTrigger: false });
        await upsertVerdict(tripId, 'completo', { evaluatedAt: at(18) });
        midTrips.push(tripId);
      }
      const nowSpy = vi.spyOn(Date, 'now');
      let clockCalls = 0;
      nowSpy.mockImplementation(() => {
        clockCalls += 1;
        return clockCalls <= 2 ? 1000 : 2000;
      });
      try {
        const midRun = await reconcileAnalysis(
          pool,
          { tripIds: midTrips, includeBackfill: false },
          { now: new Date(now.getTime() + 2500), budgetMs: 50 },
        );
        expect(midRun.processed).toBe(1);
        expect(midRun.failed).toBe(0);
      } finally {
        nowSpy.mockRestore();
      }
      const midRows = await pool.query<{
        trip_id: string;
        status: string;
        started_at: Date | null;
        started_version: string | null;
      }>(
        `SELECT trip_id, status, started_at, started_version
           FROM analysis_trip_summaries WHERE trip_id = ANY($1::uuid[])`,
        [midTrips],
      );
      expect(midRows.rows.filter((row) => row.status === 'listo')).toHaveLength(1);
      const releasedRows = midRows.rows.filter((row) => row.status === 'pendiente');
      expect(releasedRows).toHaveLength(2);
      expect(releasedRows.every((row) => row.started_at === null && row.started_version === null)).toBe(
        true,
      );
      await pool.query(
        `DELETE FROM analysis_trip_summaries WHERE trip_id = ANY($1::uuid[])`,
        [[...budgetTrips, ...midTrips]],
      );
    }, 120_000);

    it('reintentos con espera 15/30/60 hasta 4 intentos y reclamo de en_calculo abandonado', async () => {
      const unitId = await makeUnit('S3-RTY');
      const openTripId = await insertTrip(unitId, {
        status: 'asignado',
        startedAt: null,
        fireTrigger: false,
        withRoute: false,
      });
      await pool.query(
        `INSERT INTO analysis_trip_summaries (
           trip_id, status, requested_at, requested_reason, request_version,
           next_attempt_at, calculator_version
         )
         VALUES ($1, 'pendiente', now() - interval '1 minute', 'backfill', 1,
                 now() - interval '1 minute', 1)`,
        [openTripId],
      );

      let now = new Date();
      for (let attempt = 1; attempt <= 4; attempt += 1) {
        const failure = await reconcileAnalysis(
          pool,
          { tripIds: [openTripId], includeBackfill: false },
          { now, budgetMs: 60_000 },
        );
        expect(failure.failed, failure).toBe(1);
        const row = await pool.query<{
          status: string;
          attempts: number;
          remaining_ms: string;
        }>(
          `SELECT status, attempts,
                  (extract(epoch from (next_attempt_at - $2::timestamptz)) * 1000)::text AS remaining_ms
             FROM analysis_trip_summaries WHERE trip_id = $1`,
          [openTripId, now],
        );
        expect(row.rows[0]?.status).toBe('pendiente');
        expect(row.rows[0]?.attempts).toBe(attempt);
        if (attempt < 4) {
          const delay = [15, 30, 60][attempt - 1]!;
          expect(Number(row.rows[0]!.remaining_ms)).toBe(delay * 60_000);
          now = new Date(now.getTime() + delay * 60_000 + 1000);
        } else {
          expect(Number(row.rows[0]!.remaining_ms)).toBeGreaterThan(100 * 365 * 86_400_000);
        }
      }
      await pool.query(`DELETE FROM analysis_trip_summaries WHERE trip_id = $1`, [openTripId]);

      const staleUnit = await makeUnit('S3-STL');
      const staleTripId = await insertTrip(staleUnit);
      await upsertVerdict(staleTripId, 'completo', { evaluatedAt: at(18) });
      const actualNow = new Date();
      await pool.query(
        `UPDATE analysis_trip_summaries
            SET status = 'en_calculo',
                started_at = $2::timestamptz - interval '6 minutes',
                started_version = request_version
          WHERE trip_id = $1`,
        [staleTripId, actualNow],
      );
      // Aísla la cola global: solo la fila abandonada debe reclamarse en esta corrida.
      await pool.query(
        `DELETE FROM analysis_trip_summaries
          WHERE trip_id <> $1
            AND status IN ('pendiente', 'en_calculo')`,
        [staleTripId],
      );
      const staleRun = await reconcileAnalysis(
        pool,
        { includeBackfill: false },
        { now: actualNow, budgetMs: 60_000 },
      );
      expect(staleRun.processed).toBe(1);
      const staleRow = await pool.query<{ status: string }>(
        `SELECT status FROM analysis_trip_summaries WHERE trip_id = $1`,
        [staleTripId],
      );
      expect(staleRow.rows[0]?.status).toBe('listo');

      const freshTripId = await insertTrip(staleUnit);
      await upsertVerdict(freshTripId, 'completo', { evaluatedAt: at(18) });
      await pool.query(
        `UPDATE analysis_trip_summaries
            SET status = 'en_calculo',
                started_at = $2::timestamptz,
                started_version = request_version
          WHERE trip_id = $1`,
        [freshTripId, actualNow],
      );
      const freshRun = await reconcileAnalysis(
        pool,
        { includeBackfill: false },
        { now: new Date(actualNow.getTime() + 1000), budgetMs: 60_000 },
      );
      expect(freshRun.processed).toBe(0);
      const freshRow = await pool.query<{ status: string }>(
        `SELECT status FROM analysis_trip_summaries WHERE trip_id = $1`,
        [freshTripId],
      );
      expect(freshRow.rows[0]?.status).toBe('en_calculo');
      await pool.query(
        `DELETE FROM analysis_trip_summaries WHERE trip_id = ANY($1::uuid[])`,
        [[staleTripId, freshTripId]],
      );
    }, 120_000);

    it('backfill de retención encola solo terminales dentro de retención sin tocar congelados', async () => {
      const unitId = await makeUnit('S3-BKF');
      const now = new Date();
      const currentDay = getTodayInTimezone(TZ, now);

      const outsideTrip = await insertTrip(unitId, {
        operationalDate: '2020-01-01',
        plannedDepartureAt: new Date('2020-01-01T14:00:00.000Z'),
        plannedReturnAt: new Date('2020-01-01T23:00:00.000Z'),
        startedAt: new Date('2020-01-01T14:00:00.000Z'),
        closedAt: new Date('2020-01-01T23:00:00.000Z'),
        fireTrigger: false,
        withRoute: false,
      });
      const insideOldTrip = await insertTrip(unitId, {
        operationalDate: addCalendarDays(currentDay, -40),
        plannedDepartureAt: new Date(at(8).getTime() - 40 * 86_400_000),
        plannedReturnAt: new Date(at(17).getTime() - 40 * 86_400_000),
        startedAt: new Date(at(8, 12).getTime() - 40 * 86_400_000),
        closedAt: new Date(at(17, 35).getTime() - 40 * 86_400_000),
        fireTrigger: false,
      });
      const pendingMissingTrip = await insertTrip(unitId, {
        fireTrigger: false,
      });
      const openTripId = await insertTrip(unitId, {
        status: 'en_curso',
        fireTrigger: false,
      });
      const frozenTrip = await insertTrip(unitId, {
        fireTrigger: false,
      });
      const frozenRow = await pool.query<{ request_version: string }>(
        `INSERT INTO analysis_trip_summaries (
           trip_id, status, requested_at, requested_reason, request_version,
           calculated_at, next_attempt_at, calculator_version,
           content_frozen_at, fuel_frozen_at, content, fuel
         )
         VALUES ($1, 'listo', now(), 'cierre', 7, now(), now(), 1,
                 now(), now(), '{}'::jsonb, '{}'::jsonb)
         RETURNING request_version`,
        [frozenTrip],
      );
      const oldVersionTrip = await insertTrip(unitId, {
        fireTrigger: false,
      });
      await pool.query(
        `INSERT INTO analysis_trip_summaries (
           trip_id, status, requested_at, requested_reason, request_version,
           calculated_at, next_attempt_at, calculator_version, content, fuel
         )
         VALUES ($1, 'listo', now(), 'cierre', 3, now(), now(), 1,
                 '{}'::jsonb, '{}'::jsonb)`,
        [oldVersionTrip],
      );

      let backfillEnqueued = 0;
      let failed = 0;
      for (let cycle = 0; cycle < 12; cycle += 1) {
        const result = await reconcileAnalysis(
          pool,
          { includeBackfill: true },
          { now, calculatorVersion: 2, budgetMs: 120_000 },
        );
        backfillEnqueued += result.backfillEnqueued;
        failed += result.failed;
        const pending = await pool.query<{ total: string }>(
          `SELECT count(*)::text AS total
             FROM analysis_trip_summaries
            WHERE status IN ('pendiente', 'en_calculo')`,
        );
        if (Number(pending.rows[0]?.total ?? '0') === 0) break;
      }
      expect(backfillEnqueued).toBeGreaterThanOrEqual(3);
      expect(failed).toBe(0);

      const outsideRow = await pool.query(
        `SELECT trip_id FROM analysis_trip_summaries WHERE trip_id = $1`,
        [outsideTrip],
      );
      expect(outsideRow.rows).toHaveLength(0);
      const openRow = await pool.query(
        `SELECT trip_id FROM analysis_trip_summaries WHERE trip_id = $1`,
        [openTripId],
      );
      expect(openRow.rows).toHaveLength(0);

      for (const tripId of [insideOldTrip, pendingMissingTrip, oldVersionTrip]) {
        const row = await pool.query<{ status: string; calculator_version: number }>(
          `SELECT status, calculator_version FROM analysis_trip_summaries WHERE trip_id = $1`,
          [tripId],
        );
        expect(row.rows[0]).toEqual({ status: 'listo', calculator_version: 2 });
      }
      const frozenAfter = await pool.query<{
        status: string;
        request_version: string;
        calculator_version: number;
      }>(
        `SELECT status, request_version, calculator_version
           FROM analysis_trip_summaries WHERE trip_id = $1`,
        [frozenTrip],
      );
      expect(frozenAfter.rows[0]).toEqual({
        status: 'listo',
        request_version: frozenRow.rows[0]!.request_version,
        calculator_version: 1,
      });

      // Backfill no pisa el backoff de reintentos ni una fila en_calculo fresca.
      const backoffTrip = await insertTrip(unitId, { fireTrigger: false });
      const inflightTrip = await insertTrip(unitId, { fireTrigger: false });
      const backoffNext = new Date(now.getTime() + 30 * 60_000);
      await pool.query(
        `INSERT INTO analysis_trip_summaries (
           trip_id, status, requested_at, requested_reason, request_version,
           next_attempt_at, attempts, last_error, calculator_version, content, fuel
         )
         VALUES ($1, 'pendiente', now(), 'backfill', 5, $2, 2, 'fallo previo', 1,
                 NULL, NULL)`,
        [backoffTrip, backoffNext],
      );
      const inflightStarted = new Date(now.getTime() + 1000);
      await pool.query(
        `INSERT INTO analysis_trip_summaries (
           trip_id, status, requested_at, requested_reason, request_version,
           started_at, started_version, next_attempt_at, calculator_version
         )
         VALUES ($1, 'en_calculo', now(), 'backfill', 4, $2, 4, now(), 1)`,
        [inflightTrip, inflightStarted],
      );
      const guardedBackfill = await reconcileAnalysis(
        pool,
        { includeBackfill: true },
        { now, calculatorVersion: 2, budgetMs: 120_000 },
      );
      expect(guardedBackfill.processed).toBe(0);
      expect(guardedBackfill.failed).toBe(0);
      const backoffAfter = await pool.query<{
        status: string;
        attempts: number;
        request_version: string;
        last_error: string | null;
        next_attempt_at: Date;
      }>(
        `SELECT status, attempts, request_version, last_error, next_attempt_at
           FROM analysis_trip_summaries WHERE trip_id = $1`,
        [backoffTrip],
      );
      expect(backoffAfter.rows[0]).toMatchObject({
        status: 'pendiente',
        attempts: 2,
        request_version: '5',
        last_error: 'fallo previo',
      });
      expect(backoffAfter.rows[0]!.next_attempt_at.toISOString()).toBe(
        backoffNext.toISOString(),
      );
      const inflightAfter = await pool.query<{
        status: string;
        started_at: Date;
        request_version: string;
      }>(
        `SELECT status, started_at, request_version
           FROM analysis_trip_summaries WHERE trip_id = $1`,
        [inflightTrip],
      );
      expect(inflightAfter.rows[0]?.status).toBe('en_calculo');
      expect(inflightAfter.rows[0]?.request_version).toBe('4');
      expect(inflightAfter.rows[0]!.started_at.toISOString()).toBe(
        inflightStarted.toISOString(),
      );
    }, 120_000);
  },
);
