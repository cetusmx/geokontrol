import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  ANALYSIS_RECONCILE_SERVER_LOCK_KEY,
  addCalendarDays,
  getTodayInTimezone,
  dayRangeInTimezone,
} from '@geokontrol/core';
import {
  computeAnalysisSummary,
  persistAnalysisSummary,
} from '../../src/analysis/builder.js';
import {
  TEST_DB_URL,
  addDeliveryStop,
  addStop,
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

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration suite — E08-S1 ficha del viaje, resumen materializado y API',
  () => {
    let env!: IntegrationEnvironment;
    let pool: Pool;
    let app: FastifyInstance;
    let supervisorCookie: string;
    let ownerCookie: string;
    let vendorCookie: string;
    let adminCookie: string;
    let supervisorId: string;
    let unitId: string;
    let operatorId: string;
    let unitEmptyId: string;
    let day: string;
    let dayFrom: Date;
    let closedTripId: string;
    let loadOnlyTripId: string;
    let cancelledTripId: string;
    let openTripId: string;
    let oldTripId: string;
    let deliveryStopId: string;

    const at = (hours: number, minutes = 0) =>
      new Date(dayFrom.getTime() + hours * 3_600_000 + minutes * 60_000);

    async function insertTrip(options: {
      unit: string;
      status: 'asignado' | 'en_curso' | 'cerrado' | 'cancelado';
      operationalDate: string;
      plannedDepartureAt: Date;
      plannedReturnAt: Date | null;
      startedAt?: Date | null;
      closedAt?: Date | null;
      closeSource?: 'manual' | 'automatico' | null;
      closedBy?: string | null;
      cancelledAt?: Date | null;
      cancelReason?: string | null;
      withRoute?: boolean;
    }): Promise<string> {
      const tripNumber = await nextTripNumber(pool, options.operationalDate);
      const res = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, started_by,
           start_source, closed_at, closed_by, close_source, cancelled_at,
           cancel_reason, created_by
         )
         VALUES ($1::date, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
         RETURNING id`,
        [
          options.operationalDate,
          tripNumber,
          options.unit,
          operatorId,
          options.status,
          options.plannedDepartureAt,
          options.plannedReturnAt,
          options.startedAt ?? null,
          options.startedAt ? supervisorId : null,
          options.startedAt ? 'manual' : null,
          options.closedAt ?? null,
          options.closedBy ?? null,
          options.closeSource ?? null,
          options.cancelledAt ?? null,
          options.cancelReason ?? null,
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
      return tripId;
    }

    async function insertVerdict(
      tripId: string,
      verdict: 'completo' | 'incompleto' | 'excluido',
      options: {
        exclusionReason?: string | null;
        evaluatedAt?: Date;
        frozenAt?: Date | null;
      } = {},
    ): Promise<void> {
      await pool.query(
        `INSERT INTO trip_verdicts (
           trip_id, verdict, coverage_ratio, threshold, rule_version, evidence,
           evaluated_at, frozen_at, excluded_by, exclusion_reason
         )
         VALUES ($1, $2, $3, 0.8, 1, '{}'::jsonb, $4, $5, NULL, $6)`,
        [
          tripId,
          verdict,
          verdict === 'excluido' ? null : 1,
          options.evaluatedAt ?? at(18),
          options.frozenAt ?? null,
          options.exclusionReason ?? null,
        ],
      );
    }

    beforeAll(async () => {
      env = await createIntegrationEnvironment();
      pool = env.pool;
      app = env.app;
      await ensureCompanyCenter(pool, CENTER, { overwrite: true });

      const supervisor = await createSessionUser(pool, {
        username: 'a.supervisor',
        fullName: 'Supervisora Análisis',
        role: 'supervisor',
        password: 'AnalisisSupervisor123!',
      });
      supervisorId = supervisor.userId;
      supervisorCookie = supervisor.cookie;
      ownerCookie = (
        await createSessionUser(pool, {
          username: 'a.dueno',
          fullName: 'Dueño Análisis',
          role: 'dueno',
          password: 'AnalisisSupervisor123!',
        })
      ).cookie;
      vendorCookie = (
        await createSessionUser(pool, {
          username: 'a.vendedor',
          fullName: 'Vendedor Análisis',
          role: 'vendedor',
          password: 'AnalisisSupervisor123!',
        })
      ).cookie;
      adminCookie = (
        await createSessionUser(pool, {
          username: 'a.admin',
          fullName: 'Admin Análisis',
          role: 'administrador',
          password: 'AnalisisSupervisor123!',
        })
      ).cookie;

      const unit = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate) VALUES ('ANA-01', 'ANA-01-PL') RETURNING id`,
      );
      unitId = unit.rows[0]!.id;
      const empty = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate) VALUES ('ANA-02', 'ANA-02-PL') RETURNING id`,
      );
      unitEmptyId = empty.rows[0]!.id;
      operatorId = await createOperator(pool, 'Operador Análisis');

      day = getTodayInTimezone(TZ);
      dayFrom = new Date(dayRangeInTimezone(TZ, day).from);

      closedTripId = await insertTrip({
        unit: unitId,
        status: 'en_curso',
        operationalDate: day,
        plannedDepartureAt: at(8),
        plannedReturnAt: at(17),
        startedAt: at(8, 12),
      });
      const stop = await addDeliveryStop(
        pool,
        closedTripId,
        1,
        { withOrder: true, etaAt: at(9) },
        { userId: supervisorId, center: CENTER },
      );
      deliveryStopId = stop.stopId;
      await addStopEntry(pool, unitId, closedTripId, deliveryStopId, at(9, 14));
      await addStop(pool, closedTripId, 2, null, null, null);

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
      await insertPoint(pool, {
        unitId,
        at: at(8, 29),
        lat: CENTER.lat,
        lng: CENTER.lng,
      });

      await pool.query(
        `UPDATE trips
            SET status = 'cerrado',
                closed_at = $2,
                closed_by = $3,
                close_source = 'manual'
          WHERE id = $1`,
        [closedTripId, at(17, 35), supervisorId],
      );
      await pool.query(
        `INSERT INTO dispatch_events (entity_type, entity_id, event_type, payload, author_id)
         VALUES ('trip', $1, 'trip_closed', $2::jsonb, $3)`,
        [closedTripId, JSON.stringify({ reason: 'Cierre de prueba' }), supervisorId],
      );
      await insertVerdict(closedTripId, 'completo');

      loadOnlyTripId = await insertTrip({
        unit: unitId,
        status: 'en_curso',
        operationalDate: day,
        plannedDepartureAt: at(7),
        plannedReturnAt: at(10),
        startedAt: at(7),
      });
      await pool.query(
        `UPDATE trips
            SET status = 'cerrado',
                closed_at = $2,
                close_source = 'automatico'
          WHERE id = $1`,
        [loadOnlyTripId, at(10, 5)],
      );
      await insertVerdict(loadOnlyTripId, 'completo');

      cancelledTripId = await insertTrip({
        unit: unitId,
        status: 'asignado',
        operationalDate: day,
        plannedDepartureAt: at(18),
        plannedReturnAt: at(21),
      });
      await pool.query(
        `UPDATE trips
            SET status = 'cancelado',
                cancelled_at = $2,
                cancel_reason = 'El pedido se canceló antes de salir'
          WHERE id = $1`,
        [cancelledTripId, at(7, 45)],
      );
      await insertVerdict(cancelledTripId, 'excluido', {
        exclusionReason: 'cancelado',
        evaluatedAt: at(7, 45),
        frozenAt: at(7, 45),
      });

      openTripId = await insertTrip({
        unit: unitId,
        status: 'asignado',
        operationalDate: day,
        plannedDepartureAt: at(19),
        plannedReturnAt: at(22),
      });

      const oldDate = addCalendarDays(day, -7);
      oldTripId = await insertTrip({
        unit: unitId,
        status: 'cerrado',
        operationalDate: oldDate,
        plannedDepartureAt: new Date(at(8).getTime() - 7 * 86_400_000),
        plannedReturnAt: new Date(at(10).getTime() - 7 * 86_400_000),
        startedAt: new Date(at(8).getTime() - 7 * 86_400_000),
        closedAt: new Date(at(10, 5).getTime() - 7 * 86_400_000),
        closeSource: 'automatico',
      });
      await insertVerdict(oldTripId, 'completo', {
        evaluatedAt: new Date(at(18).getTime() - 7 * 86_400_000),
      });
    }, 120_000);

    afterAll(async () => {
      await env?.close();
    }, 30_000);

    it('rechaza vendedor y administrador en la API de análisis y permite dueño/supervisor', async () => {
      for (const cookie of [vendorCookie, adminCookie]) {
        for (const url of [
          '/api/v1/analysis/trips',
          `/api/v1/analysis/trips/${closedTripId}`,
        ]) {
          const res = await app.inject({
            method: 'GET',
            url,
            cookies: cookieFor(cookie),
          });
          expect(res.statusCode).toBe(403);
          expect(res.json()).toMatchObject({ code: 'FORBIDDEN' });
        }
      }
      for (const cookie of [supervisorCookie, ownerCookie]) {
        for (const url of [
          '/api/v1/analysis/trips',
          `/api/v1/analysis/trips/${closedTripId}`,
        ]) {
          const res = await app.inject({
            method: 'GET',
            url,
            cookies: cookieFor(cookie),
          });
          expect(res.statusCode).toBe(200);
        }
      }
    });

    it('lista por operational_date con ventana inicial, jornada, vacío, paginación y validaciones', async () => {
      const list = await app.inject({
        method: 'GET',
        url: '/api/v1/analysis/trips?includeCount=true',
        cookies: cookieFor(ownerCookie),
      });
      expect(list.statusCode).toBe(200);
      const body = list.json();
      expect(body.today).toBe(day);
      expect(body.filters).toEqual({
        mode: 'lista',
        unitId: null,
        from: addCalendarDays(day, -6),
        to: day,
        date: null,
      });
      expect(body.retention.months).toBeGreaterThanOrEqual(36);
      expect(body.items.map((item: { id: string }) => item.id)).toEqual(
        expect.arrayContaining([closedTripId, loadOnlyTripId, cancelledTripId]),
      );
      expect(body.items.map((item: { id: string }) => item.id)).not.toContain(oldTripId);
      expect(body.items.map((item: { id: string }) => item.id)).not.toContain(openTripId);
      expect(body.counts.total).toBeGreaterThanOrEqual(3);
      const loadOnly = body.items.find((item: { id: string }) => item.id === loadOnlyTripId);
      expect(loadOnly).toMatchObject({
        isLoadOnly: true,
        deliveryStopCount: 0,
        nonComparable: false,
        verdict: 'completo',
      });
      const cancelled = body.items.find((item: { id: string }) => item.id === cancelledTripId);
      expect(cancelled).toMatchObject({
        status: 'cancelado',
        nonComparable: true,
        nonComparableCode: 'cancelado',
        cancelReason: 'El pedido se canceló antes de salir',
      });

      const older = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips?from=${addCalendarDays(day, -8)}&to=${addCalendarDays(day, -6)}`,
        cookies: cookieFor(supervisorCookie),
      });
      expect(older.statusCode).toBe(200);
      expect(
        older
          .json()
          .items.every(
            (item: { operationalDate: string }) =>
              item.operationalDate <= addCalendarDays(day, -6),
          ),
      ).toBe(true);
      expect(older.json().items.map((item: { id: string }) => item.id)).toEqual([oldTripId]);

      const page1 = await app.inject({
        method: 'GET',
        url: '/api/v1/analysis/trips?limit=1&includeCount=true',
        cookies: cookieFor(ownerCookie),
      });
      expect(page1.statusCode).toBe(200);
      expect(page1.json().items).toHaveLength(1);
      expect(page1.json().nextCursor).toBe(page1.json().items[0].id);
      const page2 = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips?limit=1&cursor=${page1.json().nextCursor}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(page2.statusCode).toBe(200);
      expect(page2.json().items[0].id).not.toBe(page1.json().items[0].id);

      const journey = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips?unitId=${unitId}&date=${day}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(journey.statusCode).toBe(200);
      expect(journey.json().filters).toEqual({
        mode: 'jornada',
        unitId,
        from: day,
        to: day,
        date: day,
      });

      const empty = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips?unitId=${unitEmptyId}&date=${day}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(empty.statusCode).toBe(200);
      expect(empty.json().items).toEqual([]);
      expect(empty.json().nextCursor).toBeNull();
      expect(empty.json().filters.unitId).toBe(unitEmptyId);
      expect(empty.json().filters.date).toBe(day);

      const future = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips?from=2099-01-01&to=2099-01-02`,
        cookies: cookieFor(ownerCookie),
      });
      expect(future.statusCode).toBe(400);
      expect(future.json().code).toBe('VALIDATION_ERROR');
      expect(future.json().fields.to).toBeTruthy();

      const invalidRange = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips?from=${day}&to=${addCalendarDays(day, -1)}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(invalidRange.statusCode).toBe(400);
      expect(invalidRange.json().fields.from).toBeTruthy();

      const retention = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips?unitId=${unitId}&date=2020-01-01`,
        cookies: cookieFor(ownerCookie),
      });
      expect(retention.statusCode).toBe(400);
      expect(retention.json().code).toBe('VALIDATION_ERROR');
      expect(retention.json().fields.date[0]).toContain('retención');

      const badCursor = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips?cursor=${crypto.randomUUID()}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(badCursor.statusCode).toBe(400);
      expect(badCursor.json().fields.cursor).toBeTruthy();

      const mixed = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips?date=${day}&unitId=${unitId}&from=${day}&to=${day}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(mixed.statusCode).toBe(400);
      expect(mixed.json().fields.date).toBeTruthy();

      const missingUnit = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips?date=${day}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(missingUnit.statusCode).toBe(400);
      expect(missingUnit.json().fields.unitId).toBeTruthy();

      const oneSided = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips?from=${day}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(oneSided.statusCode).toBe(400);
      expect(oneSided.json().fields.from).toBeTruthy();
      expect(oneSided.json().fields.to).toBeTruthy();

      const foreignCursor = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips?unitId=${unitEmptyId}&date=${day}&cursor=${closedTripId}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(foreignCursor.statusCode).toBe(400);
      expect(foreignCursor.json().fields.cursor).toBeTruthy();
    });

    it('rechaza viaje inexistente con 404 y abierto con 409 TRIP_NOT_PAST', async () => {
      const missing = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips/${crypto.randomUUID()}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(missing.statusCode).toBe(404);
      expect(missing.json().code).toBe('TRIP_NOT_FOUND');

      const open = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips/${openTripId}`,
        cookies: cookieFor(supervisorCookie),
      });
      expect(open.statusCode).toBe(409);
      expect(open.json().code).toBe('TRIP_NOT_PAST');
      expect(open.json().message).toBe(
        'Este viaje no es un viaje pasado: solo se pueden consultar viajes cerrados o cancelados.',
      );
    });

    it('sirve resumen pendiente/en_calculo sin calcular y materializa al reconciliar', async () => {
      const pendingRow = await pool.query<{ status: string }>(
        `SELECT status FROM analysis_trip_summaries WHERE trip_id = $1`,
        [closedTripId],
      );
      expect(pendingRow.rows[0]?.status).toBe('pendiente');

      const pending = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips/${closedTripId}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(pending.statusCode).toBe(200);
      expect(pending.json()).toMatchObject({
        id: closedTripId,
        summaryStatus: 'pendiente',
        summary: null,
        map: null,
        status: 'cerrado',
        closeSource: 'manual',
        closedByName: 'Supervisora Análisis',
        closeReason: 'Cierre de prueba',
      });
      expect(pending.json().reasons).toEqual([
        expect.objectContaining({ code: 'resumen_pendiente', scope: 'resumen' }),
      ]);

      await pool.query(
        `UPDATE analysis_trip_summaries
            SET status = 'en_calculo', started_at = now(), started_version = request_version
          WHERE trip_id = $1`,
        [closedTripId],
      );
      const calculating = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips/${closedTripId}`,
        cookies: cookieFor(supervisorCookie),
      });
      expect(calculating.statusCode).toBe(200);
      expect(calculating.json()).toMatchObject({
        summaryStatus: 'en_calculo',
        summary: null,
        map: null,
      });
      expect(calculating.json().reasons[0].code).toBe('resumen_en_calculo');
      await pool.query(
        `UPDATE analysis_trip_summaries
            SET status = 'pendiente', started_at = NULL, started_version = NULL
          WHERE trip_id = $1`,
        [closedTripId],
      );

      const before = {
        route: await pool.query(`SELECT geometry, total_duration_seconds FROM trip_planned_routes WHERE trip_id = $1`, [closedTripId]),
        points: await pool.query(`SELECT count(*)::text AS count FROM telemetry_points WHERE unit_id = $1`, [unitId]),
        stops: await pool.query(`SELECT count(*)::text AS count FROM trip_stops WHERE trip_id = $1`, [closedTripId]),
        verdict: await pool.query(`SELECT * FROM trip_verdicts WHERE trip_id = $1`, [closedTripId]),
      };

      const reconcile = await app.inject({
        method: 'POST',
        url: '/api/v1/internal/analysis/reconcile',
        headers: { 'x-internal-token': 'itest-internal-token' },
        payload: { tripIds: [closedTripId] },
      });
      expect(reconcile.statusCode).toBe(200);
      expect(reconcile.json()).toMatchObject({ processed: 1, failed: 0 });

      const row = await pool.query<{
        status: string;
        content: Record<string, unknown>;
        fuel: Record<string, unknown>;
        calculated_at: Date;
      }>(
        `SELECT status, content, fuel, calculated_at FROM analysis_trip_summaries WHERE trip_id = $1`,
        [closedTripId],
      );
      expect(row.rows[0]?.status).toBe('listo');
      expect(row.rows[0]?.content).toMatchObject({
        tripId: closedTripId,
        routeVersion: 1,
        operationalDate: day,
      });
      expect(row.rows[0]?.fuel).toMatchObject({
        status: 'sin_atribucion',
        attributionKind: 'reparto_del_tramo',
        totals: null,
      });

      const after = {
        route: await pool.query(`SELECT geometry, total_duration_seconds FROM trip_planned_routes WHERE trip_id = $1`, [closedTripId]),
        points: await pool.query(`SELECT count(*)::text AS count FROM telemetry_points WHERE unit_id = $1`, [unitId]),
        stops: await pool.query(`SELECT count(*)::text AS count FROM trip_stops WHERE trip_id = $1`, [closedTripId]),
        verdict: await pool.query(`SELECT * FROM trip_verdicts WHERE trip_id = $1`, [closedTripId]),
      };
      expect(after).toEqual(before);

      const detail = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips/${closedTripId}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(detail.statusCode).toBe(200);
      const payload = detail.json();
      expect(payload.summaryStatus).toBe('listo');
      expect(payload.nonComparable).toBe(false);
      expect(payload.verdict).toBe('completo');
      expect(payload.summary.time).toMatchObject({
        complete: true,
        comparable: true,
        departureDiffMinutes: 12,
        returnDiffMinutes: 35,
        totalDiffMinutes: 23,
      });
      expect(payload.summary.stops).toHaveLength(1);
      expect(payload.summary.stops[0]).toMatchObject({
        tripStopId: deliveryStopId,
        hasEta: true,
        hasArrival: true,
        arrivalDiffMinutes: 14,
        comparable: true,
      });
      expect(payload.summary.stops[0].orders[0]).toMatchObject({
        erpFolio: expect.any(String),
        deliveryEvent: null,
        evidenceReference: null,
      });
      expect(payload.summary.specialStops).toHaveLength(1);
      expect(payload.summary.specialStops[0]).toMatchObject({
        stopType: 'comida',
        arrivalEvaluated: false,
      });
      expect(payload.summary.corridor.deviation).toMatchObject({
        complete: true,
        comparable: true,
        sustainedExits: 1,
      });
      expect(payload.summary.corridor.pointCounts.preferredValid).toBe(4);
      expect(payload.map.plannedRoute).toMatchObject({ version: 1 });
      expect(payload.map.deviationSegments).toHaveLength(1);
      expect(payload.summary.fuel.status).toBe('sin_atribucion');
    });

    it('backfill encola viajes dentro de retención y sirve cancelado sin métricas', async () => {
      // El viaje antiguo se insertó directo sin trigger de cierre: simula un
      // viaje previo al despliegue que el barrido de retención debe encolar.
      await pool.query(`DELETE FROM analysis_trip_summaries WHERE trip_id = $1`, [oldTripId]);
      const reconcile = await app.inject({
        method: 'POST',
        url: '/api/v1/internal/analysis/reconcile',
        headers: { 'x-internal-token': 'itest-internal-token' },
        payload: { includeBackfill: true },
      });
      expect(reconcile.statusCode).toBe(200);
      expect(reconcile.json().processed).toBeGreaterThanOrEqual(3);
      expect(reconcile.json().backfillEnqueued).toBeGreaterThanOrEqual(1);

      const cancelled = await app.inject({
        method: 'GET',
        url: `/api/v1/analysis/trips/${cancelledTripId}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(cancelled.statusCode).toBe(200);
      expect(cancelled.json()).toMatchObject({
        status: 'cancelado',
        summaryStatus: 'listo',
        nonComparable: true,
        nonComparableCode: 'cancelado',
        map: null,
      });
      expect(cancelled.json().summary).toMatchObject({
        cancelled: true,
        tripId: cancelledTripId,
        cancelReason: 'El pedido se canceló antes de salir',
      });
      expect(cancelled.json().summary.time).toBeUndefined();

      const internalNoToken = await app.inject({
        method: 'POST',
        url: '/api/v1/internal/analysis/reconcile',
        payload: { includeBackfill: false },
      });
      expect(internalNoToken.statusCode).toBe(401);
    });

    it('no encola viajes abiertos, reintenta fallos con backoff y respeta el lock de servidor', async () => {
      await insertVerdict(openTripId, 'completo');
      const openSummary = await pool.query<{ trip_id: string }>(
        `SELECT trip_id FROM analysis_trip_summaries WHERE trip_id = $1`,
        [openTripId],
      );
      expect(openSummary.rows).toHaveLength(0);

      await pool.query(
        `INSERT INTO analysis_trip_summaries (
           trip_id, status, requested_at, requested_reason, request_version,
           next_attempt_at, calculator_version
         )
         VALUES ($1, 'pendiente', now() - interval '1 minute', 'backfill', 1,
                 now() - interval '1 minute', 1)`,
        [openTripId],
      );
      const failure = await app.inject({
        method: 'POST',
        url: '/api/v1/internal/analysis/reconcile',
        headers: { 'x-internal-token': 'itest-internal-token' },
        payload: { tripIds: [openTripId] },
      });
      expect(failure.statusCode).toBe(200);
      expect(failure.json()).toMatchObject({ processed: 0, failed: 1 });

      const failedRow = await pool.query<{
        status: string;
        attempts: number;
        last_error: string | null;
        remaining_ms: string;
      }>(
        `SELECT status, attempts, last_error,
                (extract(epoch from (next_attempt_at - now())) * 1000)::text AS remaining_ms
           FROM analysis_trip_summaries
          WHERE trip_id = $1`,
        [openTripId],
      );
      expect(failedRow.rows[0]).toMatchObject({
        status: 'pendiente',
        attempts: 1,
        last_error: expect.any(String),
      });
      expect(Number(failedRow.rows[0]!.remaining_ms)).toBeGreaterThan(14 * 60_000);
      await pool.query(`DELETE FROM analysis_trip_summaries WHERE trip_id = $1`, [openTripId]);

      const lockClient = await pool.connect();
      try {
        await lockClient.query('SELECT pg_advisory_lock($1)', [
          ANALYSIS_RECONCILE_SERVER_LOCK_KEY,
        ]);
        const busy = await app.inject({
          method: 'POST',
          url: '/api/v1/internal/analysis/reconcile',
          headers: { 'x-internal-token': 'itest-internal-token' },
          payload: { includeBackfill: false },
        });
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
    });

    it('conserva content congelado al reconciliar y deja pendiente si cambia request_version', async () => {
      const before = await pool.query<{ content: Record<string, unknown> }>(
        `SELECT content FROM analysis_trip_summaries WHERE trip_id = $1`,
        [closedTripId],
      );
      expect(before.rows[0]?.content).toBeTruthy();
      await pool.query(
        `UPDATE analysis_trip_summaries
            SET content_frozen_at = now()
          WHERE trip_id = $1`,
        [closedTripId],
      );
      await pool.query(
        `UPDATE trips
            SET planned_return_at = planned_return_at + interval '10 minutes'
          WHERE id = $1`,
        [closedTripId],
      );
      const reconcile = await app.inject({
        method: 'POST',
        url: '/api/v1/internal/analysis/reconcile',
        headers: { 'x-internal-token': 'itest-internal-token' },
        payload: { tripIds: [closedTripId] },
      });
      expect(reconcile.statusCode).toBe(200);
      expect(reconcile.json()).toMatchObject({ processed: 1, failed: 0 });
      const after = await pool.query<{ content: Record<string, unknown>; status: string }>(
        `SELECT content, status FROM analysis_trip_summaries WHERE trip_id = $1`,
        [closedTripId],
      );
      expect(after.rows[0]?.status).toBe('listo');
      expect(after.rows[0]?.content).toEqual(before.rows[0]?.content);

      const computed = await computeAnalysisSummary(pool, closedTripId);
      expect(computed).not.toBeNull();
      await pool.query(
        `UPDATE analysis_trip_summaries
            SET status = 'pendiente', request_version = request_version + 1
          WHERE trip_id = $1`,
        [closedTripId],
      );
      const versioned = await persistAnalysisSummary(pool, computed!, {
        startedVersion: '1',
        now: new Date(),
      });
      expect(versioned).toBe('pendiente');
    });
  },
);
