import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  addCalendarDays,
  dayRangeInTimezone,
  getTodayInTimezone,
  type AnalysisSummaryPayload,
  type AnalysisTripDetail,
} from '@geokontrol/core';
import {
  TEST_DB_URL,
  addDeliveryStop,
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

const SOURCE_TABLES = [
  'trips',
  'trip_stops',
  'trip_stop_orders',
  'orders',
  'trip_planned_routes',
  'telemetry_points',
  'geofence_events',
  'trip_verdicts',
  'company_settings',
  'dispatch_events',
  'fuel_loads',
  'fuel_load_revisions',
  'fuel_segments',
  'fuel_segment_trips',
  'fuel_segment_comparisons',
  'fuel_segment_recalc_requests',
  'fuel_gap_estimates',
] as const;

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration suite — E08-S2 combustible atribuido desde E04 sin recalcular',
  () => {
    let env!: IntegrationEnvironment;
    let pool: Pool;
    let app: FastifyInstance;
    let supervisorId: string;
    let supervisorCookie: string;
    let ownerCookie: string;
    let operatorId: string;
    let day: string;
    let dayFrom: Date;

    let sinTripId: string;

    let conTripId: string;
    let conSeg1Id: string;
    let conSeg2Id: string;

    let openTripId: string;
    let openSegmentId: string;

    let calcNoPieceTripId: string;

    let calcWithPieceTripId: string;
    let calcWithPieceSeg1Id: string;
    let calcWithPieceSeg2Id: string;

    let incompleteTripId: string;
    let incompleteSeg1Id: string;
    let incompleteSeg2Id: string;

    let deadLetterTripId: string;

    let boundaryTripId: string;
    let boundarySegId: string;

    let allTripIds: string[] = [];

    const at = (hours: number, minutes = 0) =>
      new Date(dayFrom.getTime() + hours * 3_600_000 + minutes * 60_000);

    function summaryOf(detail: AnalysisTripDetail): AnalysisSummaryPayload {
      if (!detail.summary || 'cancelled' in detail.summary) {
        throw new Error(`Se esperaba un resumen normal para ${detail.id}`);
      }
      return detail.summary;
    }

    async function makeUnit(code: string): Promise<string> {
      const res = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate) VALUES ($1, $2) RETURNING id`,
        [code, `${code}-PL`],
      );
      return res.rows[0]!.id;
    }

    async function insertClosedTrip(
      unitId: string,
      options: {
        startedAt?: Date;
        closedAt?: Date;
        plannedDepartureAt?: Date;
        plannedReturnAt?: Date;
      } = {},
    ): Promise<string> {
      const tripNumber = await nextTripNumber(pool, day);
      const res = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, started_by,
           start_source, closed_at, closed_by, close_source, created_by, updated_by
         )
         VALUES ($1::date, $2, $3, $4, 'cerrado', $5, $6, $7, $8, 'manual', $9, $8, 'manual', $8, $8)
         RETURNING id`,
        [
          day,
          tripNumber,
          unitId,
          operatorId,
          options.plannedDepartureAt ?? at(8),
          options.plannedReturnAt ?? at(17),
          options.startedAt ?? at(8, 12),
          supervisorId,
          options.closedAt ?? at(17, 35),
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

    async function insertVerdict(tripId: string): Promise<void> {
      await pool.query(
        `INSERT INTO trip_verdicts (
           trip_id, verdict, coverage_ratio, threshold, rule_version, evidence,
           evaluated_at, frozen_at, excluded_by, exclusion_reason
         )
         VALUES ($1, 'completo', 1, 0.8, 1, '{}'::jsonb, $2, NULL, NULL, NULL)`,
        [tripId, at(18)],
      );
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
      incompleteReasons?: unknown[];
    }): Promise<string> {
      const openedBy = await insertLoad(options.unitId, options.openedAt);
      const closedBy = await insertLoad(options.unitId, options.closedAt);
      const res = await pool.query<{ id: string }>(
        `INSERT INTO fuel_segments (
           unit_id, opened_by_load_id, closed_by_load_id, opened_at, closed_at,
           status, liters, cost_mxn, observed_distance_m, estimated_distance_m,
           distance_m, completeness, incomplete_reasons, calculated_at
         )
         VALUES ($1, $2, $3, $4, $5, 'cerrado', '45.50', '1137.50', 12000, 0,
                 12000, $6, $7::jsonb, $5)
         RETURNING id`,
        [
          options.unitId,
          openedBy,
          closedBy,
          options.openedAt,
          options.closedAt,
          options.completeness ?? 'completo',
          JSON.stringify(options.incompleteReasons ?? []),
        ],
      );
      return res.rows[0]!.id;
    }

    async function insertOpenSegment(unitId: string, openedAt: Date): Promise<string> {
      const openedBy = await insertLoad(unitId, openedAt);
      const res = await pool.query<{ id: string }>(
        `INSERT INTO fuel_segments (
           unit_id, opened_by_load_id, closed_by_load_id, opened_at, closed_at,
           status, liters, cost_mxn, observed_distance_m, estimated_distance_m,
           distance_m, completeness, incomplete_reasons
         )
         VALUES ($1, $2, NULL, $3, NULL, 'abierto', 0, 0, 0, 0, 0,
                 'sin_calcular', '[]'::jsonb)
         RETURNING id`,
        [unitId, openedBy, openedAt],
      );
      return res.rows[0]!.id;
    }

    async function insertPiece(options: {
      segmentId: string;
      tripId: string;
      portion: 'completa' | 'antes_del_cierre' | 'despues_de_apertura' | 'entre_cortes';
      distanceObservedM: number;
      distanceEstimatedM: number;
      shareRatio: string;
      litersAttributed: string;
      costMxnAttributed: string;
    }): Promise<void> {
      await pool.query(
        `INSERT INTO fuel_segment_trips (
           segment_id, trip_id, portion, distance_observed_m, distance_estimated_m,
           distance_m, verdict, share_ratio, liters_attributed, cost_mxn_attributed,
           attribution_kind, calculated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'completo', $7, $8, $9,
                 'reparto_del_tramo', now())`,
        [
          options.segmentId,
          options.tripId,
          options.portion,
          options.distanceObservedM,
          options.distanceEstimatedM,
          options.distanceObservedM + options.distanceEstimatedM,
          options.shareRatio,
          options.litersAttributed,
          options.costMxnAttributed,
        ],
      );
    }

    async function freezeSegment(segmentId: string, frozenAt: Date): Promise<void> {
      await pool.query(
        `UPDATE fuel_segments
            SET frozen_at = $2, updated_at = now()
          WHERE id = $1`,
        [segmentId, frozenAt],
      );
    }

    async function insertPendingRequest(segmentId: string): Promise<void> {
      await pool.query(
        `INSERT INTO fuel_segment_recalc_requests (
           segment_id, reason, requested_at, next_attempt_at, attempts,
           last_error, dead_lettered_at, terminal_reason
         )
         VALUES ($1, 'punto_atrasado', now(), now(), 0, NULL, NULL, NULL)`,
        [segmentId],
      );
    }

    async function insertDeadLetterRequest(segmentId: string): Promise<void> {
      await pool.query(
        `INSERT INTO fuel_segment_recalc_requests (
           segment_id, reason, requested_at, next_attempt_at, attempts,
           last_error, dead_lettered_at, terminal_reason
         )
         VALUES ($1, 'reintento_osrm', now(), now(), 4,
                 'OSRM no disponible', now(), 'ruteo_no_disponible')`,
        [segmentId],
      );
    }

    async function dumpTables(
      tables: readonly string[],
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

    async function getDetail(
      tripId: string,
      cookie: string,
    ): Promise<AnalysisTripDetail> {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips/${tripId}`,
        cookies: cookieFor(cookie),
      });
      expect(res.statusCode, res.body).toBe(200);
      return res.json() as AnalysisTripDetail;
    }

    beforeAll(async () => {
      env = await createIntegrationEnvironment();
      pool = env.pool;
      app = env.app;
      await ensureCompanyCenter(pool, CENTER, { overwrite: true });

      const supervisor = await createSessionUser(pool, {
        username: 's.combustible',
        fullName: 'Supervisora Combustible',
        role: 'supervisor',
        password: 'Combustible123!',
      });
      supervisorId = supervisor.userId;
      supervisorCookie = supervisor.cookie;
      ownerCookie = (
        await createSessionUser(pool, {
          username: 'd.combustible',
          fullName: 'Dueño Combustible',
          role: 'dueno',
          password: 'Combustible123!',
        })
      ).cookie;
      operatorId = await createOperator(pool, 'Operador Combustible');

      // Día anterior a ayer: todos los instantes del fixture quedan en el pasado
      // sin depender de la hora local en que corra la suite.
      day = addCalendarDays(getTodayInTimezone(TZ), -2);
      dayFrom = new Date(dayRangeInTimezone(TZ, day).from);

      // A — sin piezas, sin tramo en cálculo ni tramo abierto aplicable.
      const sinUnitId = await makeUnit('FL-SIN');
      sinTripId = await insertClosedTrip(sinUnitId);
      await insertVerdict(sinTripId);

      // B — viaje de solo carga con dos piezas completas congeladas.
      const conUnitId = await makeUnit('FL-CON');
      conTripId = await insertClosedTrip(conUnitId);
      await insertVerdict(conTripId);
      conSeg1Id = await insertClosedSegment({
        unitId: conUnitId,
        openedAt: at(9),
        closedAt: at(12),
      });
      conSeg2Id = await insertClosedSegment({
        unitId: conUnitId,
        openedAt: at(12, 30),
        closedAt: at(18),
      });
      await insertPiece({
        segmentId: conSeg1Id,
        tripId: conTripId,
        portion: 'completa',
        distanceObservedM: 16200,
        distanceEstimatedM: 100,
        shareRatio: '0.37',
        litersAttributed: '10.50',
        costMxnAttributed: '250.50',
      });
      await insertPiece({
        segmentId: conSeg2Id,
        tripId: conTripId,
        portion: 'entre_cortes',
        distanceObservedM: 27000,
        distanceEstimatedM: 0,
        shareRatio: '0.63',
        litersAttributed: '17.90',
        costMxnAttributed: '459.50',
      });
      await freezeSegment(conSeg1Id, at(20));
      await freezeSegment(conSeg2Id, at(21));
      // Una solicitud dead-letter no debe volver «en cálculo» una atribución vigente.
      await insertDeadLetterRequest(conSeg2Id);

      // C — tramo abierto de la unidad que solapa el viaje, sin piezas cerradas.
      const openUnitId = await makeUnit('FL-OPEN');
      openTripId = await insertClosedTrip(openUnitId);
      await insertVerdict(openTripId);
      openSegmentId = await insertOpenSegment(openUnitId, at(12));

      // D — tramo cerrado aplicable sin_calcular, todavía sin pieza.
      const calcNoPieceUnitId = await makeUnit('FL-CALC1');
      calcNoPieceTripId = await insertClosedTrip(calcNoPieceUnitId);
      await insertVerdict(calcNoPieceTripId);
      await insertClosedSegment({
        unitId: calcNoPieceUnitId,
        openedAt: at(9),
        closedAt: at(18),
        completeness: 'sin_calcular',
      });

      // E — ya hay una pieza de otro tramo y además un tramo aplicable con solicitud pendiente.
      const calcWithPieceUnitId = await makeUnit('FL-CALC2');
      calcWithPieceTripId = await insertClosedTrip(calcWithPieceUnitId);
      await insertVerdict(calcWithPieceTripId);
      calcWithPieceSeg1Id = await insertClosedSegment({
        unitId: calcWithPieceUnitId,
        openedAt: at(9),
        closedAt: at(12),
      });
      calcWithPieceSeg2Id = await insertClosedSegment({
        unitId: calcWithPieceUnitId,
        openedAt: at(12, 30),
        closedAt: at(18),
      });
      await insertPiece({
        segmentId: calcWithPieceSeg1Id,
        tripId: calcWithPieceTripId,
        portion: 'completa',
        distanceObservedM: 12000,
        distanceEstimatedM: 0,
        shareRatio: '1',
        litersAttributed: '12.50',
        costMxnAttributed: '300.00',
      });
      await insertPendingRequest(calcWithPieceSeg2Id);

      // F — viaje de entrega con una pieza completa y otra incompleta con motivos E04.
      const incompleteUnitId = await makeUnit('FL-INC');
      incompleteTripId = await insertClosedTrip(incompleteUnitId);
      await insertVerdict(incompleteTripId);
      await addDeliveryStop(
        pool,
        incompleteTripId,
        1,
        { withOrder: false },
        { userId: supervisorId, center: CENTER },
      );
      incompleteSeg1Id = await insertClosedSegment({
        unitId: incompleteUnitId,
        openedAt: at(9),
        closedAt: at(12),
      });
      incompleteSeg2Id = await insertClosedSegment({
        unitId: incompleteUnitId,
        openedAt: at(12, 30),
        closedAt: at(18),
        completeness: 'incompleto',
        incompleteReasons: [
          {
            code: 'viaje_incompleto',
            tripId: incompleteTripId,
            detail: 'Veredicto incompleto en E04',
          },
          { code: 'sin_km', tripId: null, detail: null },
        ],
      });
      await insertPiece({
        segmentId: incompleteSeg1Id,
        tripId: incompleteTripId,
        portion: 'completa',
        distanceObservedM: 10000,
        distanceEstimatedM: 0,
        shareRatio: '0.40',
        litersAttributed: '10.50',
        costMxnAttributed: '250.50',
      });
      await insertPiece({
        segmentId: incompleteSeg2Id,
        tripId: incompleteTripId,
        portion: 'antes_del_cierre',
        distanceObservedM: 15000,
        distanceEstimatedM: 500,
        shareRatio: '0.60',
        litersAttributed: '17.90',
        costMxnAttributed: '459.50',
      });
      await freezeSegment(incompleteSeg1Id, at(20));
      await freezeSegment(incompleteSeg2Id, at(21));

      // G — solo hay una solicitud dead-letter sobre un tramo completo sin pieza: sin atribución.
      const deadLetterUnitId = await makeUnit('FL-DL');
      deadLetterTripId = await insertClosedTrip(deadLetterUnitId);
      await insertVerdict(deadLetterTripId);
      const deadLetterSegId = await insertClosedSegment({
        unitId: deadLetterUnitId,
        openedAt: at(9),
        closedAt: at(18),
        completeness: 'completo',
      });
      await insertDeadLetterRequest(deadLetterSegId);

      // H — viaje que cierra exactamente cuando abre un tramo sin_calcular
      // contiguo: el tramo vecino no debe volver la atribución «en cálculo».
      const boundaryUnitId = await makeUnit('FL-BOUND');
      boundaryTripId = await insertClosedTrip(boundaryUnitId, {
        startedAt: at(8, 12),
        closedAt: at(12),
        plannedReturnAt: at(13),
      });
      await insertVerdict(boundaryTripId);
      boundarySegId = await insertClosedSegment({
        unitId: boundaryUnitId,
        openedAt: at(8),
        closedAt: at(12),
      });
      await insertPiece({
        segmentId: boundarySegId,
        tripId: boundaryTripId,
        portion: 'completa',
        distanceObservedM: 8000,
        distanceEstimatedM: 0,
        shareRatio: '1',
        litersAttributed: '5.00',
        costMxnAttributed: '100.00',
      });
      await insertClosedSegment({
        unitId: boundaryUnitId,
        openedAt: at(12),
        closedAt: at(18),
        completeness: 'sin_calcular',
      });

      allTripIds = [
        sinTripId,
        conTripId,
        openTripId,
        calcNoPieceTripId,
        calcWithPieceTripId,
        incompleteTripId,
        deadLetterTripId,
        boundaryTripId,
      ];
    }, 120_000);

    afterAll(async () => {
      await env?.close();
    }, 30_000);

    it('materializa los estados de combustible desde E04 sin escribir fuentes y sirve solo GET', async () => {
      const sourcesBefore = await dumpTables(SOURCE_TABLES);

      const reconcile = await app.inject({
        method: 'POST',
        url: '/api/v1/internal/analysis/reconcile',
        headers: { 'x-internal-token': 'itest-internal-token' },
        payload: { tripIds: allTripIds },
      });
      expect(reconcile.statusCode, reconcile.body).toBe(200);
      expect(reconcile.json()).toMatchObject({
        processed: allTripIds.length,
        failed: 0,
        remaining: 0,
      });

      const sourcesAfterReconcile = await dumpTables(SOURCE_TABLES);
      expect(sourcesAfterReconcile).toEqual(sourcesBefore);

      const summariesBeforeReads = await dumpTables(['analysis_trip_summaries']);

      const sinDetail = await getDetail(sinTripId, ownerCookie);
      expect(sinDetail.summaryStatus).toBe('listo');
      const sinFuel = summaryOf(sinDetail).fuel;
      expect(sinFuel).toMatchObject({
        status: 'sin_atribucion',
        attributionKind: 'reparto_del_tramo',
        complete: false,
        comparable: false,
        items: [],
        totals: null,
        openSegment: null,
        frozenAt: null,
        isFrozen: false,
      });
      expect(sinFuel.reasons).toEqual([
        expect.objectContaining({ code: 'sin_atribucion', scope: 'combustible' }),
      ]);

      const conDetail = await getDetail(conTripId, supervisorCookie);
      expect(conDetail.isLoadOnly).toBe(true);
      const conFuel = summaryOf(conDetail).fuel;
      expect(conFuel).toMatchObject({
        status: 'con_atribucion',
        attributionKind: 'reparto_del_tramo',
        complete: true,
        comparable: true,
        openSegment: null,
        frozenAt: at(21).toISOString(),
        isFrozen: true,
        reasons: [],
      });
      expect(conFuel.totals).toEqual({ liters: '28.40', costMxn: '710.00' });
      expect(conFuel.items).toHaveLength(2);
      expect(conFuel.items[0]).toEqual({
        segmentId: conSeg1Id,
        segmentStatus: 'cerrado',
        openedAt: at(9).toISOString(),
        closedAt: at(12).toISOString(),
        segmentFrozenAt: at(20).toISOString(),
        portion: 'completa',
        attributionKind: 'reparto_del_tramo',
        distanceObservedM: 16200,
        distanceEstimatedM: 100,
        distanceM: 16300,
        verdict: 'completo',
        shareRatio: '0.37000000',
        litersAttributed: '10.50',
        costMxnAttributed: '250.50',
        calculatedAt: expect.any(String),
        segmentCompleteness: 'completo',
        segmentIncompleteReasons: [],
        isComplete: true,
        isFrozen: true,
      });
      expect(conFuel.items[1]).toMatchObject({
        segmentId: conSeg2Id,
        segmentStatus: 'cerrado',
        openedAt: at(12, 30).toISOString(),
        closedAt: at(18).toISOString(),
        segmentFrozenAt: at(21).toISOString(),
        portion: 'entre_cortes',
        attributionKind: 'reparto_del_tramo',
        shareRatio: '0.63000000',
        litersAttributed: '17.90',
        costMxnAttributed: '459.50',
        segmentCompleteness: 'completo',
        segmentIncompleteReasons: [],
        isComplete: true,
        isFrozen: true,
      });

      const openFuel = summaryOf(await getDetail(openTripId, supervisorCookie)).fuel;
      expect(openFuel).toMatchObject({
        status: 'tramo_abierto',
        attributionKind: 'reparto_del_tramo',
        complete: false,
        comparable: false,
        items: [],
        totals: null,
        openSegment: { id: openSegmentId, openedAt: at(12).toISOString() },
        frozenAt: null,
        isFrozen: false,
      });
      expect(openFuel.reasons.map((reason) => reason.code)).toEqual(['tramo_abierto']);

      const calcNoPieceFuel = summaryOf(
        await getDetail(calcNoPieceTripId, supervisorCookie),
      ).fuel;
      expect(calcNoPieceFuel).toMatchObject({
        status: 'atribucion_en_calculo',
        attributionKind: 'reparto_del_tramo',
        complete: false,
        comparable: false,
        items: [],
        totals: null,
        openSegment: null,
        frozenAt: null,
        isFrozen: false,
      });
      expect(calcNoPieceFuel.reasons.map((reason) => reason.code)).toContain(
        'atribucion_en_calculo',
      );
      expect(calcNoPieceFuel.reasons.map((reason) => reason.code)).not.toContain(
        'sin_atribucion',
      );

      const boundaryFuel = summaryOf(
        await getDetail(boundaryTripId, supervisorCookie),
      ).fuel;
      expect(boundaryFuel).toMatchObject({
        status: 'con_atribucion',
        attributionKind: 'reparto_del_tramo',
        complete: true,
        totals: { liters: '5.00', costMxn: '100.00' },
      });
      expect(boundaryFuel.items).toHaveLength(1);
      expect(boundaryFuel.items[0]).toMatchObject({
        segmentId: boundarySegId,
        attributionKind: 'reparto_del_tramo',
      });

      const calcWithPieceFuel = summaryOf(
        await getDetail(calcWithPieceTripId, supervisorCookie),
      ).fuel;
      expect(calcWithPieceFuel).toMatchObject({
        status: 'atribucion_en_calculo',
        attributionKind: 'reparto_del_tramo',
        complete: false,
        comparable: false,
        openSegment: null,
        frozenAt: null,
        isFrozen: false,
      });
      expect(calcWithPieceFuel.items).toHaveLength(1);
      expect(calcWithPieceFuel.items[0]).toMatchObject({
        segmentId: calcWithPieceSeg1Id,
        attributionKind: 'reparto_del_tramo',
        shareRatio: '1.00000000',
        litersAttributed: '12.50',
        costMxnAttributed: '300.00',
        segmentCompleteness: 'completo',
        isComplete: true,
        isFrozen: false,
        segmentFrozenAt: null,
      });
      expect(calcWithPieceFuel.totals).toEqual({ liters: '12.50', costMxn: '300.00' });
      expect(calcWithPieceFuel.reasons.map((reason) => reason.code)).toContain(
        'atribucion_en_calculo',
      );

      const incompleteDetail = await getDetail(incompleteTripId, ownerCookie);
      expect(incompleteDetail.isLoadOnly).toBe(false);
      const incompleteFuel = summaryOf(incompleteDetail).fuel;
      expect(incompleteFuel).toMatchObject({
        status: 'con_atribucion',
        attributionKind: 'reparto_del_tramo',
        complete: false,
        comparable: false,
        openSegment: null,
        frozenAt: at(21).toISOString(),
        isFrozen: true,
      });
      expect(incompleteFuel.totals).toEqual({ liters: '28.40', costMxn: '710.00' });
      expect(incompleteFuel.items).toHaveLength(2);
      expect(incompleteFuel.items[0]).toMatchObject({
        segmentId: incompleteSeg1Id,
        portion: 'completa',
        segmentCompleteness: 'completo',
        segmentIncompleteReasons: [],
        isComplete: true,
        isFrozen: true,
        attributionKind: 'reparto_del_tramo',
      });
      expect(incompleteFuel.items[1]).toMatchObject({
        segmentId: incompleteSeg2Id,
        portion: 'antes_del_cierre',
        attributionKind: 'reparto_del_tramo',
        shareRatio: '0.60000000',
        litersAttributed: '17.90',
        costMxnAttributed: '459.50',
        segmentCompleteness: 'incompleto',
        segmentIncompleteReasons: [
          {
            code: 'viaje_incompleto',
            tripId: incompleteTripId,
            detail: 'Veredicto incompleto en E04',
          },
          { code: 'sin_km', tripId: null, detail: null },
        ],
        isComplete: false,
        isFrozen: true,
      });
      expect(incompleteFuel.reasons).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'viaje_incompleto',
            scope: 'combustible',
            detail: 'Veredicto incompleto en E04',
          }),
          expect.objectContaining({
            code: 'sin_km',
            scope: 'combustible',
            detail: 'Sin kilómetros de telemetría en el tramo',
          }),
        ]),
      );

      const deadLetterFuel = summaryOf(
        await getDetail(deadLetterTripId, supervisorCookie),
      ).fuel;
      expect(deadLetterFuel).toMatchObject({
        status: 'sin_atribucion',
        items: [],
        totals: null,
        openSegment: null,
      });
      expect(deadLetterFuel.reasons.map((reason) => reason.code)).toEqual([
        'sin_atribucion',
      ]);

      const summariesAfterReads = await dumpTables(['analysis_trip_summaries']);
      expect(summariesAfterReads).toEqual(summariesBeforeReads);
      const sourcesAfterReads = await dumpTables(SOURCE_TABLES);
      expect(sourcesAfterReads).toEqual(sourcesBefore);
    });

    it('relee sin calcular en la lectura y actualiza cuando E04 termina el tramo pendiente', async () => {
      // E04 termina el recálculo del segundo tramo: drena la solicitud y agrega
      // la pieza; el trigger de E08 encola el resumen, no la lectura GET.
      await pool.query(
        `DELETE FROM fuel_segment_recalc_requests WHERE segment_id = $1`,
        [calcWithPieceSeg2Id],
      );
      await insertPiece({
        segmentId: calcWithPieceSeg2Id,
        tripId: calcWithPieceTripId,
        portion: 'entre_cortes',
        distanceObservedM: 15000,
        distanceEstimatedM: 0,
        shareRatio: '0.50',
        litersAttributed: '7.50',
        costMxnAttributed: '200.00',
      });

      const sourcesBefore = await dumpTables(SOURCE_TABLES);

      const pendingRead = await getDetail(calcWithPieceTripId, ownerCookie);
      expect(pendingRead.summaryStatus).toBe('pendiente');
      expect(pendingRead.summary).toBeNull();

      const reconcile = await app.inject({
        method: 'POST',
        url: '/api/v1/internal/analysis/reconcile',
        headers: { 'x-internal-token': 'itest-internal-token' },
        payload: { tripIds: [calcWithPieceTripId] },
      });
      expect(reconcile.statusCode, reconcile.body).toBe(200);
      expect(reconcile.json()).toMatchObject({ processed: 1, failed: 0 });

      const detail = await getDetail(calcWithPieceTripId, supervisorCookie);
      const fuel = summaryOf(detail).fuel;
      expect(fuel).toMatchObject({
        status: 'con_atribucion',
        attributionKind: 'reparto_del_tramo',
        complete: true,
        comparable: true,
        isFrozen: false,
        frozenAt: null,
      });
      expect(fuel.items.map((item) => item.segmentId)).toEqual([
        calcWithPieceSeg1Id,
        calcWithPieceSeg2Id,
      ]);
      expect(fuel.totals).toEqual({ liters: '20.00', costMxn: '500.00' });
      expect(fuel.reasons.map((reason) => reason.code)).not.toContain(
        'atribucion_en_calculo',
      );

      expect(await dumpTables(SOURCE_TABLES)).toEqual(sourcesBefore);
    });
  },
);
