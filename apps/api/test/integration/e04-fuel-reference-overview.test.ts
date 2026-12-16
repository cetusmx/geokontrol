import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import type {
  AdminCatalogs,
  AdminUnitFuelReferenceListResponse,
  FleetFuelSummary,
  FuelLoadDetail,
  FuelSegmentDetail,
  FuelUnitListResponse,
} from '@geokontrol/core';
import { l100kmToKmPerL } from '@geokontrol/fuel';
import {
  TEST_DB_URL,
  cookieFor,
  createIntegrationEnvironment,
  createSessionUser,
  type IntegrationEnvironment,
} from '../support/index.js';

const INTERNAL_TOKEN = 'itest-internal-token';

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration suite - E04-S4 referencia, comparación y vista global',
  () => {
    let env!: IntegrationEnvironment;
    let pool: Pool;
    let app: FastifyInstance;

    let supervisorId: string;
    let supervisorCookie: ReturnType<typeof cookieFor>;
    let duenoCookie: ReturnType<typeof cookieFor>;
    let adminId: string;
    let adminCookie: ReturnType<typeof cookieFor>;
    let vendorCookie: ReturnType<typeof cookieFor>;
    let operatorId: string;
    let tripCounter = 0;

    beforeAll(async () => {
      env = await createIntegrationEnvironment();
      pool = env.pool;
      app = env.app;

      const supervisor = await createSessionUser(pool, {
        username: 'o.supervisor',
        fullName: 'Supervisora Referencia',
        role: 'supervisor',
        password: 'ReferenciaPass123!',
      });
      supervisorId = supervisor.userId;
      supervisorCookie = cookieFor(supervisor.cookie);
      duenoCookie = cookieFor(
        (
          await createSessionUser(pool, {
            username: 'o.dueno',
            fullName: 'Dueña Referencia',
            role: 'dueno',
            password: 'ReferenciaPass123!',
          })
        ).cookie,
      );
      const admin = await createSessionUser(pool, {
        username: 'o.admin',
        fullName: 'Admin Referencia',
        role: 'administrador',
        password: 'ReferenciaPass123!',
      });
      adminId = admin.userId;
      adminCookie = cookieFor(admin.cookie);
      vendorCookie = cookieFor(
        (
          await createSessionUser(pool, {
            username: 'o.vendedor',
            fullName: 'Vendedor Referencia',
            role: 'vendedor',
            password: 'ReferenciaPass123!',
          })
        ).cookie,
      );

      await pool.query(
        `INSERT INTO company_settings (
           id, legal_name, trade_name, address_text, dist_center_lat, dist_center_lng
         )
         VALUES (1, 'Materiales Referencia SA', 'Referencia', 'Blvd 1', 21.10421, -101.62184)
         ON CONFLICT (id) DO UPDATE SET
           dist_center_lat = EXCLUDED.dist_center_lat,
           dist_center_lng = EXCLUDED.dist_center_lng`,
      );

      operatorId = (
        await pool.query<{ id: string }>(
          `INSERT INTO operators (full_name, created_by, updated_by)
           VALUES ('Operador Referencia', $1, $1) RETURNING id`,
          [supervisorId],
        )
      ).rows[0]!.id;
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

    async function putReference(
      unitId: string,
      body: Record<string, unknown>,
      cookie = adminCookie,
    ) {
      return app.inject({
        method: 'PUT',
        url: `/api/v1/admin/combustible/unidades/${unitId}/referencia`,
        cookies: cookie,
        payload: body,
      });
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
      closedAt: Date;
    }): Promise<string> {
      tripCounter += 1;
      return (
        await pool.query<{ id: string }>(
          `INSERT INTO trips (
             operational_date, trip_number, unit_id, operator_id, status,
             planned_departure_at, planned_return_at, started_at, closed_at,
             created_by, updated_by
           )
           VALUES ('2026-12-20', $1, $2, $3, 'cerrado', $4, $5, $4, $5, $6, $6)
           RETURNING id`,
          [
            tripCounter,
            input.unitId,
            operatorId,
            input.startedAt,
            input.closedAt,
            supervisorId,
          ],
        )
      ).rows[0]!.id;
    }

    async function addCompleteTrip(
      unitId: string,
      baseMs: number,
      _tripNumber: number,
    ): Promise<{ tripId: string; openedAt: Date; closedAt: Date }> {
      const at = (minutes: number) => new Date(baseMs + minutes * 60_000);
      const startedAt = at(40);
      const closedAt = at(100);
      const tripId = await insertTrip({ unitId, startedAt, closedAt });
      await pool.query(
        `INSERT INTO trip_verdicts (
           trip_id, verdict, coverage_ratio, threshold, rule_version, evidence,
           evaluated_at, frozen_at
         )
         VALUES ($1, 'completo', 1.0000, 0.8000, 1, '{}'::jsonb, $2, NULL)`,
        [tripId, new Date()],
      );
      await pool.query(
        `INSERT INTO telemetry_points (
           unit_id, source, origin_time, lat, lng, valid, content_hash
         )
         VALUES ($1, 'localizador', $2, 21.10, -101.62, true, $3),
                ($1, 'localizador', $4, 21.12, -101.62, true, $5)`,
        [
          unitId,
          startedAt,
          crypto.randomBytes(32),
          closedAt,
          crypto.randomBytes(32),
        ],
      );
      return { tripId, openedAt: at(10), closedAt: at(180) };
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

    async function reconcile(body: Record<string, unknown>) {
      return app.inject({
        method: 'POST',
        url: '/api/v1/internal/fuel/reconcile',
        headers: { 'x-internal-token': INTERNAL_TOKEN },
        payload: body,
      });
    }

    async function insertClosedSegment(input: {
      unitId: string;
      closedAt: Date;
      liters: string;
      costMxn?: string;
      distanceM: number;
      completeness: 'completo' | 'incompleto';
      reasons?: unknown[];
      referenceL100km: string | null;
      consumptionL100km: string | null;
      deviationPct: string | null;
      isComplete: boolean;
      comparisonReasons?: unknown[];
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
      return segment;
    }

    it('administra la referencia por unidad en L/100 km con autor/hora, roles y validación', async () => {
      const unitB = await makeUnit('REF-02', { isActive: true });
      const unitA = await makeUnit('REF-01', { isActive: true });
      const unitInactive = await makeUnit('REF-03', { isActive: false });

      const initialList = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/combustible/referencias',
        cookies: adminCookie,
      });
      expect(initialList.statusCode, initialList.body).toBe(200);
      const initial = initialList.json() as AdminUnitFuelReferenceListResponse;
      expect(initial.items.map((item) => item.code)).toEqual(['REF-01', 'REF-02', 'REF-03']);
      expect(initial.items.find((item) => item.unitId === unitInactive)?.isActive).toBe(false);
      for (const item of initial.items) {
        expect(item.fuelReferenceL100km).toBeNull();
        expect(item.referenceKmPerL).toBeNull();
        expect(item.updatedAt).toBeNull();
        expect(item.updatedByName).toBeNull();
      }

      const set = await putReference(unitB, { fuelReferenceL100km: '8.20' });
      expect(set.statusCode, set.body).toBe(200);
      const setBody = set.json() as AdminUnitFuelReferenceListResponse['items'][number];
      expect(setBody).toMatchObject({
        unitId: unitB,
        code: 'REF-02',
        plate: 'REF-02-PL',
        isActive: true,
        fuelReferenceL100km: '8.20',
        referenceKmPerL: l100kmToKmPerL('8.20'),
        updatedByName: 'Admin Referencia',
      });
      expect(setBody.updatedAt).toEqual(expect.any(String));

      const listedAfterSet = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/combustible/referencias',
        cookies: adminCookie,
      });
      expect(listedAfterSet.statusCode, listedAfterSet.body).toBe(200);
      expect(
        (listedAfterSet.json() as AdminUnitFuelReferenceListResponse).items.find(
          (item) => item.unitId === unitB,
        ),
      ).toMatchObject({
        fuelReferenceL100km: '8.20',
        referenceKmPerL: l100kmToKmPerL('8.20'),
        updatedAt: expect.any(String),
        updatedByName: 'Admin Referencia',
      });

      const dbRow = (
        await pool.query<{
          fuel_reference_l100km: string | null;
          fuel_reference_updated_by: string | null;
          fuel_reference_updated_at: Date | null;
          updated_by: string | null;
          updated_at: Date | null;
        }>(
          `SELECT fuel_reference_l100km, fuel_reference_updated_by,
                  fuel_reference_updated_at, updated_by, updated_at
             FROM units WHERE id = $1`,
          [unitB],
        )
      ).rows[0]!;
      expect(dbRow.fuel_reference_l100km).toBe('8.20');
      expect(dbRow.fuel_reference_updated_by).toBe(adminId);
      expect(dbRow.fuel_reference_updated_at).not.toBeNull();
      expect(dbRow.updated_by).toBe(adminId);
      expect(dbRow.updated_at).not.toBeNull();

      const edited = await putReference(unitB, { fuelReferenceL100km: '8.5' });
      expect(edited.statusCode, edited.body).toBe(200);
      expect(edited.json()).toMatchObject({
        fuelReferenceL100km: '8.50',
        referenceKmPerL: l100kmToKmPerL('8.50'),
      });

      const removed = await putReference(unitB, { fuelReferenceL100km: null });
      expect(removed.statusCode, removed.body).toBe(200);
      const removedBody = removed.json() as AdminUnitFuelReferenceListResponse['items'][number];
      expect(removedBody.fuelReferenceL100km).toBeNull();
      expect(removedBody.referenceKmPerL).toBeNull();
      expect(removedBody.updatedAt).not.toBeNull();
      expect(removedBody.updatedByName).toBe('Admin Referencia');
      const auditAfterRemove = (
        await pool.query<{
          fuel_reference_l100km: string | null;
          fuel_reference_updated_by: string | null;
          fuel_reference_updated_at: Date | null;
        }>(
          `SELECT fuel_reference_l100km, fuel_reference_updated_by, fuel_reference_updated_at
             FROM units WHERE id = $1`,
          [unitB],
        )
      ).rows[0]!;
      expect(auditAfterRemove.fuel_reference_l100km).toBeNull();
      expect(auditAfterRemove.fuel_reference_updated_by).toBe(adminId);
      expect(auditAfterRemove.fuel_reference_updated_at).not.toBeNull();

      const listedAfterRemove = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/combustible/referencias',
        cookies: adminCookie,
      });
      expect(listedAfterRemove.statusCode, listedAfterRemove.body).toBe(200);
      expect(
        (listedAfterRemove.json() as AdminUnitFuelReferenceListResponse).items.find(
          (item) => item.unitId === unitB,
        ),
      ).toMatchObject({
        fuelReferenceL100km: null,
        referenceKmPerL: null,
        updatedAt: expect.any(String),
        updatedByName: 'Admin Referencia',
      });

      for (const cookie of [supervisorCookie, duenoCookie, vendorCookie]) {
        const deniedGet = await app.inject({
          method: 'GET',
          url: '/api/v1/admin/combustible/referencias',
          cookies: cookie,
        });
        expect(deniedGet.statusCode).toBe(403);
        const deniedPut = await putReference(unitA, { fuelReferenceL100km: '8.20' }, cookie);
        expect(deniedPut.statusCode).toBe(403);
      }

      for (const value of ['0', '100.01', '8.205', 'abc', '']) {
        const invalid = await putReference(unitA, { fuelReferenceL100km: value });
        expect(invalid.statusCode, `${value}: ${invalid.body}`).toBe(400);
        const body = invalid.json() as { code: string; fields?: Record<string, string[]> };
        expect(body.code).toBe('VALIDATION_ERROR');
        expect(body.fields?.fuelReferenceL100km?.length).toBeGreaterThan(0);
      }
      const extraField = await putReference(unitA, {
        fuelReferenceL100km: '8.20',
        extra: true,
      });
      expect(extraField.statusCode).toBe(400);
      expect(extraField.json().code).toBe('VALIDATION_ERROR');
      const missing = await putReference(crypto.randomUUID(), { fuelReferenceL100km: '8.20' });
      expect(missing.statusCode).toBe(404);
      expect(missing.json().code).toBe('CATALOG_ENTRY_NOT_FOUND');
      const stillNull = (
        await pool.query<{ fuel_reference_l100km: string | null }>(
          `SELECT fuel_reference_l100km FROM units WHERE id = $1`,
          [unitA],
        )
      ).rows[0]!;
      expect(stillNull.fuel_reference_l100km).toBeNull();

      // E09 sigue intacto: GET /admin/catalogos no cambia ni expone la referencia.
      const catalogs = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/catalogos',
        cookies: adminCookie,
      });
      expect(catalogs.statusCode, catalogs.body).toBe(200);
      const catalogBody = catalogs.json() as AdminCatalogs;
      const listedUnit = catalogBody.units.find((unit) => unit.id === unitA);
      expect(listedUnit).toBeTruthy();
      expect(listedUnit).not.toHaveProperty('fuelReferenceL100km');

      // La captura sigue viendo solo activas del catálogo de despacho.
      const dispatchCatalogs = await app.inject({
        method: 'GET',
        url: '/api/v1/dispatch/catalogs',
        cookies: supervisorCookie,
      });
      expect(dispatchCatalogs.statusCode, dispatchCatalogs.body).toBe(200);
      const dispatchBody = dispatchCatalogs.json() as {
        units: Array<{ id: string; code: string }>;
      };
      expect(dispatchBody.units.some((unit) => unit.id === unitInactive)).toBe(false);
      expect(dispatchBody.units.some((unit) => unit.id === unitA)).toBe(true);
    });

    it('conserva la referencia por comparación, versiona al recalcular y no toca un tramo congelado', async () => {
      const unitId = await makeUnit('REF-CMP');
      const refA = await putReference(unitId, { fuelReferenceL100km: '8.20' });
      expect(refA.statusCode, refA.body).toBe(200);

      const base = Date.now() + 24 * 3_600_000;
      const trip = await addCompleteTrip(unitId, base, 1);
      const opened = await createLoad({
        unitId,
        liters: '40.00',
        costMxn: '1000.00',
        isFull: true,
        occurredAt: trip.openedAt.toISOString(),
      });
      expect(opened.statusCode, opened.body).toBe(201);
      const closing = await createLoad({
        unitId,
        liters: '45.50',
        costMxn: '1137.50',
        isFull: true,
        occurredAt: trip.closedAt.toISOString(),
      });
      expect(closing.statusCode, closing.body).toBe(201);
      const segmentId = (closing.json() as FuelLoadDetail).load.segmentId!;

      const first = await getSegmentDetail(segmentId);
      expect(first.segment.completeness).toBe('completo');
      expect(first.segment.comparison).toMatchObject({
        version: 1,
        referenceL100km: '8.20',
        referenceKmPerL: l100kmToKmPerL('8.20'),
        isComplete: true,
        isCurrent: true,
      });
      const consumptionFirst = first.segment.comparison!.consumptionL100km!;
      const deviationFirst = first.segment.comparison!.deviationPct!;

      const refB = await putReference(unitId, { fuelReferenceL100km: '10.00' });
      expect(refB.statusCode, refB.body).toBe(200);
      const afterPut = await getSegmentDetail(segmentId);
      expect(afterPut.segment.comparison).toMatchObject({
        version: 1,
        referenceL100km: '8.20',
        referenceKmPerL: l100kmToKmPerL('8.20'),
        consumptionL100km: consumptionFirst,
        deviationPct: deviationFirst,
        isCurrent: true,
      });
      const countAfterPut = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM fuel_segment_comparisons WHERE segment_id = $1`,
        [segmentId],
      );
      expect(countAfterPut.rows[0]!.count).toBe('1');

      const recalc = await reconcile({ segmentIds: [segmentId], includeFreeze: false });
      expect(recalc.statusCode, recalc.body).toBe(200);
      const second = await getSegmentDetail(segmentId);
      expect(second.segment.comparison).toMatchObject({
        version: 2,
        referenceL100km: '10.00',
        referenceKmPerL: l100kmToKmPerL('10.00'),
        consumptionL100km: consumptionFirst,
        isComplete: true,
        isCurrent: true,
      });
      expect(second.segment.comparison!.deviationPct).not.toBe(deviationFirst);
      const versions = await pool.query<{
        version: number;
        reference_l100km: string;
        is_current: boolean;
      }>(
        `SELECT version, reference_l100km, is_current
           FROM fuel_segment_comparisons
          WHERE segment_id = $1
          ORDER BY version ASC`,
        [segmentId],
      );
      expect(versions.rows).toEqual([
        { version: 1, reference_l100km: '8.20', is_current: false },
        { version: 2, reference_l100km: '10.00', is_current: true },
      ]);

      // El tramo se congela cuando el veredicto de su viaje ya está firme.
      await pool.query(`UPDATE trip_verdicts SET frozen_at = now() WHERE trip_id = $1`, [
        trip.tripId,
      ]);
      const freeze = await reconcile({ segmentIds: [segmentId], includeFreeze: true });
      expect(freeze.statusCode, freeze.body).toBe(200);
      const frozen = await getSegmentDetail(segmentId);
      expect(frozen.segment.isFrozen).toBe(true);
      const frozenComparison = frozen.segment.comparison!;
      expect(frozenComparison).toMatchObject({
        referenceL100km: '10.00',
        referenceKmPerL: l100kmToKmPerL('10.00'),
        isComplete: true,
        isCurrent: true,
      });

      const refC = await putReference(unitId, { fuelReferenceL100km: '11.00' });
      expect(refC.statusCode, refC.body).toBe(200);
      const afterRefC = await getSegmentDetail(segmentId);
      expect(afterRefC.segment.isFrozen).toBe(true);
      expect(afterRefC.segment.comparison).toMatchObject({
        version: frozenComparison.version,
        referenceL100km: '10.00',
        isCurrent: true,
      });
      const versionsAfter = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM fuel_segment_comparisons WHERE segment_id = $1`,
        [segmentId],
      );
      expect(versionsAfter.rows[0]!.count).toBe(String(frozenComparison.version));
    });

    it('marca sin referencia la unidad y su comparación, conservando las anteriores', async () => {
      const unitId = await makeUnit('REF-NONE');
      const base = Date.now() + 48 * 3_600_000;
      const trip = await addCompleteTrip(unitId, base, 2);
      await createLoad({
        unitId,
        liters: '40.00',
        costMxn: '1000.00',
        isFull: true,
        occurredAt: trip.openedAt.toISOString(),
      });
      const closing = await createLoad({
        unitId,
        liters: '30.00',
        costMxn: '750.00',
        isFull: true,
        occurredAt: trip.closedAt.toISOString(),
      });
      expect(closing.statusCode, closing.body).toBe(201);
      const segmentId = (closing.json() as FuelLoadDetail).load.segmentId!;

      const noRef = await getSegmentDetail(segmentId);
      expect(noRef.segment.comparison).toMatchObject({
        version: 1,
        referenceL100km: null,
        referenceKmPerL: null,
        deviationPct: null,
        isComplete: false,
        isCurrent: true,
      });
      expect(noRef.segment.comparison!.consumptionL100km).not.toBeNull();
      expect(noRef.segment.comparison!.incompleteReasons).toEqual(
        expect.arrayContaining([expect.objectContaining({ code: 'sin_referencia' })]),
      );

      const set = await putReference(unitId, { fuelReferenceL100km: '9.00' });
      expect(set.statusCode, set.body).toBe(200);
      const unchanged = await getSegmentDetail(segmentId);
      expect(unchanged.segment.comparison).toMatchObject({
        version: 1,
        referenceL100km: null,
        isComplete: false,
      });

      const recalc = await reconcile({ segmentIds: [segmentId], includeFreeze: false });
      expect(recalc.statusCode, recalc.body).toBe(200);
      const withRef = await getSegmentDetail(segmentId);
      expect(withRef.segment.comparison).toMatchObject({
        version: 2,
        referenceL100km: '9.00',
        referenceKmPerL: l100kmToKmPerL('9.00'),
        isComplete: true,
        isCurrent: true,
      });

      const removed = await putReference(unitId, { fuelReferenceL100km: null });
      expect(removed.statusCode, removed.body).toBe(200);
      const recalcAgain = await reconcile({ segmentIds: [segmentId], includeFreeze: false });
      expect(recalcAgain.statusCode, recalcAgain.body).toBe(200);
      const afterRemove = await getSegmentDetail(segmentId);
      expect(afterRemove.segment.comparison).toMatchObject({
        version: 3,
        referenceL100km: null,
        referenceKmPerL: null,
        deviationPct: null,
        isComplete: false,
        isCurrent: true,
      });
      const historical = await pool.query<{ version: number; reference_l100km: string | null }>(
        `SELECT version, reference_l100km
           FROM fuel_segment_comparisons
          WHERE segment_id = $1
            AND version IN (1, 2)
          ORDER BY version ASC`,
        [segmentId],
      );
      expect(historical.rows).toEqual([
        { version: 1, reference_l100km: null },
        { version: 2, reference_l100km: '9.00' },
      ]);
    });

  },
);
