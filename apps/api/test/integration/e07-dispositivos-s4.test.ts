import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  DEVICE_FIXTURE_SCHEMA,
  DeviceFixtureV1Schema,
  addCalendarDays,
  getTodayInTimezone,
  type DeviceEligibleTripsResponse,
  type DeviceFixtureExport,
  type DeviceFixtureV1,
  type DeviceGateResponse,
} from '@geokontrol/core';
import { ensureTelemetryPartitions } from '@geokontrol/telemetry';
import { SESSION_COOKIE_NAME } from '../../src/auth/session.js';
import { serializeDeviceFixture } from '../../src/dispositivos/fixture.js';
import {
  TEST_DB_URL,
  addCorralonEvent,
  addDeliveryStop,
  addStop,
  addStopEntry,
  createIntegrationEnvironment,
  createOperator,
  createSessionUser,
  nextTripNumber,
  type IntegrationEnvironment,
} from '../support/index.js';

const TZ = 'America/Mexico_City';
const CENTER = { lat: 21.10421, lng: -101.62184 };
const SUPERVISOR_FULL_NAME = 'Sofía Puerta Fase 1';
type GateResponse = DeviceGateResponse;

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration suite — E07-S4 puerta Fase 1, semáforo y fixture E08',
  () => {
    let env!: IntegrationEnvironment;
    let pool: Pool;
    let app!: FastifyInstance;
    let supervisor: { userId: string; cookie: string };
    let owner: { userId: string; cookie: string };
    let vendor: { userId: string; cookie: string };
    let admin: { userId: string; cookie: string };
    let operatorId: string;
    let imeiSeq = 364000000000000n;
    let startDate: string;
    let linkedBase: Date;
    const units: Array<{
      id: string;
      code: string;
      plate: string;
      deviceId: string;
      imei: string;
      linkedAt: Date;
    }> = [];
    const reviewsByUnit = new Map<
      string,
      { installationId: string; reviewId: string }
    >();

    const supervisorAuth = () => ({ [SESSION_COOKIE_NAME]: supervisor.cookie });
    const ownerAuth = () => ({ [SESSION_COOKIE_NAME]: owner.cookie });
    const vendorAuth = () => ({ [SESSION_COOKIE_NAME]: vendor.cookie });
    const adminAuth = () => ({ [SESSION_COOKIE_NAME]: admin.cookie });

    function nextImei(): string {
      imeiSeq += 1n;
      return imeiSeq.toString();
    }

    async function getGate(cookies: Record<string, string> = supervisorAuth()) {
      return app.inject({
        method: 'GET',
        url: '/api/v1/devices/gate',
        cookies,
      });
    }

    async function insertTrip(options: {
      unitId: string;
      status: 'asignado' | 'en_curso' | 'cerrado' | 'cancelado';
      operationalDate: string;
      startedAt?: Date | null;
      closedAt?: Date | null;
      closeSource?: 'manual' | 'automatico' | null;
      cancelledAt?: Date | null;
      cancelReason?: string | null;
    }): Promise<string> {
      const tripNumber = await nextTripNumber(pool, options.operationalDate);
      const plannedDeparture = new Date(
        (options.startedAt ?? options.cancelledAt ?? new Date()).getTime() - 10 * 60_000,
      );
      const res = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, started_by,
           start_source, closed_at, close_source, cancelled_at, cancel_reason,
           created_by
         )
         VALUES ($1::date, $2, $3, $4, $5, $6, NULL, $7, $8, $9, $10, $11, $12, $13, $14)
         RETURNING id`,
        [
          options.operationalDate,
          tripNumber,
          options.unitId,
          operatorId,
          options.status,
          plannedDeparture,
          options.startedAt ?? null,
          options.startedAt ? supervisor.userId : null,
          options.startedAt ? 'manual' : null,
          options.closedAt ?? null,
          options.closeSource ?? null,
          options.cancelledAt ?? null,
          options.cancelReason ?? null,
          supervisor.userId,
        ],
      );
      return res.rows[0]!.id;
    }

    async function insertVerdict(
      tripId: string,
      verdict: 'completo' | 'incompleto' | 'excluido',
      options: {
        exclusionReason?: string | null;
        coverageRatio?: number | null;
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
          options.coverageRatio === undefined
            ? verdict === 'excluido'
              ? null
              : 1
            : options.coverageRatio,
          options.evaluatedAt ?? new Date(),
          options.frozenAt ?? null,
          options.exclusionReason ?? null,
        ],
      );
    }

    async function insertInstallationAndReview(options: {
      unitIndex: number;
      result: 'sin_defectos' | 'con_defectos';
      withCorrectedDefect: boolean;
    }): Promise<{ installationId: string; reviewId: string }> {
      const unit = units[options.unitIndex]!;
      const localDate = getTodayInTimezone(TZ, new Date());
      const now = new Date();
      const installationRes = await pool.query<{ id: string }>(
        `INSERT INTO device_installations (
           device_id, unit_id, started_at, started_by, voltage_off_v, voltage_on_v,
           voltage_off_source, voltage_on_source, firmware, firmware_source,
           readings_recorded_by, readings_recorded_at, step_evaluation,
           signed_by, signer_name, signed_at, local_date
         )
         VALUES (
           $1, $2, $3, $4, 12.6, 14.2, 'sitio', 'sitio', '03.27.07.Rev.00', 'sitio',
           $4, $3, '[]'::jsonb, $4, 'Supervisor Instalador', $3, $5::date
         )
         RETURNING id`,
        [unit.deviceId, unit.id, now, supervisor.userId, localDate],
      );
      const installationId = installationRes.rows[0]!.id;
      const reviewRes = await pool.query<{ id: string }>(
        `INSERT INTO device_reviews (
           installation_id, device_id, reviewed_by_name, recorded_by, result,
           review_snapshot, signed_at, local_date
         )
         VALUES ($1, $2, 'Revisora Dos', $3, $4, '{}'::jsonb, $5, $6::date)
         RETURNING id`,
        [
          installationId,
          unit.deviceId,
          supervisor.userId,
          options.result,
          now,
          localDate,
        ],
      );
      const reviewId = reviewRes.rows[0]!.id;
      if (options.withCorrectedDefect) {
        await pool.query(
          `INSERT INTO device_review_defects (
             installation_id, review_id, phase, description, correction, status,
             recorded_by, recorded_at, corrected_by, corrected_at
           )
           VALUES ($1, $2, 'revision_dia', 'Cable suelto', 'Cable fijado', 'corregido',
                   $3, $4, $3, $4)`,
          [installationId, reviewId, supervisor.userId, now],
        );
      }
      return { installationId, reviewId };
    }

    async function insertFixturePoint(options: {
      unitId: string;
      source: 'localizador' | 'telefono';
      originTime: Date;
      lat: number;
      lng: number;
      speedKmh?: number | null;
      headingDeg?: number | null;
      ignition?: boolean | null;
      valid?: boolean;
      deviceId?: string | null;
    }): Promise<void> {
      const hash = crypto
        .createHash('sha256')
        .update(
          `e07-s4|${options.unitId}|${options.source}|${options.originTime.toISOString()}|${Math.random()}`,
        )
        .digest();
      await pool.query(
        `INSERT INTO telemetry_points (
           unit_id, device_id, source, origin_time, lat, lng, speed_kmh, heading_deg,
           ignition, valid, content_hash
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          options.unitId,
          options.deviceId ?? null,
          options.source,
          options.originTime,
          options.lat,
          options.lng,
          options.speedKmh ?? null,
          options.headingDeg ?? null,
          options.ignition ?? null,
          options.valid ?? true,
          hash,
        ],
      );
    }

    async function sourceFingerprints(): Promise<{
      telemetry: string;
      routes: string;
      verdicts: string;
    }> {
      const telemetry = await pool.query<{ h: string }>(
        `SELECT md5(coalesce(string_agg(row_to_json(t)::text, '|' ORDER BY t.id, t.origin_time), '')) AS h
           FROM telemetry_points t`,
      );
      const routes = await pool.query<{ h: string }>(
        `SELECT md5(coalesce(string_agg(row_to_json(t)::text, '|' ORDER BY t.id), '')) AS h
           FROM trip_planned_routes t`,
      );
      const verdicts = await pool.query<{ h: string }>(
        `SELECT md5(coalesce(string_agg(row_to_json(t)::text, '|' ORDER BY t.trip_id), '')) AS h
           FROM trip_verdicts t`,
      );
      return {
        telemetry: telemetry.rows[0]!.h,
        routes: routes.rows[0]!.h,
        verdicts: verdicts.rows[0]!.h,
      };
    }

    function assertNoRawEnvelopeKeys(value: unknown): void {
      const forbidden = new Set([
        'raw',
        'position',
        'device_id',
        'deviceId',
        'received_at',
        'receivedAt',
        'point_id',
        'pointId',
        'content_hash',
        'contentHash',
      ]);
      const stack: unknown[] = [value];
      while (stack.length > 0) {
        const current = stack.pop();
        if (Array.isArray(current)) {
          for (const item of current) stack.push(item);
        } else if (current !== null && typeof current === 'object') {
          for (const [key, entry] of Object.entries(current)) {
            expect(forbidden.has(key), `clave prohibida: ${key}`).toBe(false);
            stack.push(entry);
          }
        }
      }
    }

    beforeAll(async () => {
      env = await createIntegrationEnvironment();
      pool = env.pool;
      app = env.app;
      const client = await pool.connect();
      try {
        await ensureTelemetryPartitions(client, {
          now: new Date(Date.now() - 86_400_000),
          ahead: 4,
        });
      } finally {
        client.release();
      }

      await pool.query(
        `INSERT INTO company_settings (
           id, legal_name, trade_name, address_text, dist_center_lat, dist_center_lng
         ) VALUES (1, 'Materiales E07S4 SA', 'Matriz E07S4', 'Blvd 1', $1, $2)`,
        [CENTER.lat, CENTER.lng],
      );

      supervisor = await createSessionUser(pool, {
        username: 's.e07s4',
        fullName: SUPERVISOR_FULL_NAME,
        role: 'supervisor',
        password: 'Dispositivos123!',
      });
      owner = await createSessionUser(pool, {
        username: 'd.e07s4',
        fullName: 'Dueño Puerta Fase 1',
        role: 'dueno',
        password: 'Dispositivos123!',
      });
      vendor = await createSessionUser(pool, {
        username: 'v.e07s4',
        fullName: 'Vendedor Puerta Fase 1',
        role: 'vendedor',
        password: 'Dispositivos123!',
      });
      admin = await createSessionUser(pool, {
        username: 'a.e07s4',
        fullName: 'Admin Puerta Fase 1',
        role: 'administrador',
        password: 'Dispositivos123!',
      });
      operatorId = await createOperator(pool, 'Operador Puerta Fase 1');

      linkedBase = new Date(Date.now() - 10 * 60_000);
      startDate = getTodayInTimezone(TZ, linkedBase);
      for (let i = 0; i < 12; i += 1) {
        const code = `PF1-${String(i + 1).padStart(2, '0')}`;
        const plate = `PF1-PL-${String(i + 1).padStart(2, '0')}`;
        const linkedAt = new Date(linkedBase.getTime() + i * 1000);
        const unitRes = await pool.query<{ id: string }>(
          `INSERT INTO units (code, plate, is_active) VALUES ($1, $2, true) RETURNING id`,
          [code, plate],
        );
        const unitId = unitRes.rows[0]!.id;
        const imei = nextImei();
        const deviceRes = await pool.query<{ id: string }>(
          `INSERT INTO devices (imei, unit_id, is_active) VALUES ($1, $2, true) RETURNING id`,
          [imei, unitId],
        );
        const deviceId = deviceRes.rows[0]!.id;
        await pool.query(
          `INSERT INTO device_links (device_id, unit_id, linked_at, linked_by)
           VALUES ($1, $2, $3, $4)`,
          [deviceId, unitId, linkedAt, supervisor.userId],
        );
        units.push({ id: unitId, code, plate, deviceId, imei, linkedAt });
      }
    }, 120_000);

    afterAll(async () => {
      await env?.close();
    }, 30_000);

    it('protege roles, valida límites y devuelve la puerta vacía en solo lectura', async () => {
      for (const auth of [supervisorAuth(), ownerAuth()]) {
        const gate = await getGate(auth);
        expect(gate.statusCode, gate.body).toBe(200);
        const body = gate.json() as GateResponse;
        expect(body).toMatchObject({
          phase: 'fase_1',
          phaseLabel: 'Fase 1',
          gateOpen: false,
          capture: { status: 'pendiente', exportCount: 0, lastExport: null },
          settings: { gatePhase: 'fase_1', timezone: TZ },
        });
        expect(body.signals.reportingUnits).toMatchObject({
          status: 'rojo',
          reportingUnits: 0,
          cohortUnits: 10,
          targetUnits: 10,
          denominator: 10,
          ratio: 0,
          source: 'unit_reporting',
        });
        expect(body.signals.continuity).toMatchObject({
          status: 'rojo',
          totalTrips: 0,
          excludedTrips: 0,
          nonExcludedTrips: 0,
          completeTrips: 0,
          incompleteTrips: 0,
          missingVerdictTrips: 0,
          ratio: null,
          source: 'trip_verdicts',
        });
        expect(body.signals.installationDefects).toMatchObject({
          status: 'rojo',
          correctedUnits: 0,
          reviewedUnits: 0,
          ratio: null,
          thresholdRatio: 0.1,
          thresholdLabel: '<= 1 de 10',
          source: 'device_reviews',
        });
        expect(Number.isNaN(Date.parse(body.readAt))).toBe(false);
      }

      for (const auth of [vendorAuth(), adminAuth()]) {
        const forbidden = await getGate(auth);
        expect(forbidden.statusCode).toBe(403);
        expect(forbidden.json().code).toBe('FORBIDDEN');
      }

      const eligible = await app.inject({
        method: 'GET',
        url: '/api/v1/devices/gate/eligible-trips',
        cookies: supervisorAuth(),
      });
      expect(eligible.statusCode, eligible.body).toBe(200);
      expect((eligible.json() as DeviceEligibleTripsResponse).items).toEqual([]);

      for (const auth of [ownerAuth(), vendorAuth(), adminAuth()]) {
        const forbidden = await app.inject({
          method: 'GET',
          url: '/api/v1/devices/gate/eligible-trips',
          cookies: auth,
        });
        expect(forbidden.statusCode).toBe(403);
        expect(forbidden.json().code).toBe('FORBIDDEN');
      }

      for (const limit of ['0', '101', 'abc']) {
        const invalid = await app.inject({
          method: 'GET',
          url: `/api/v1/devices/gate/eligible-trips?limit=${limit}`,
          cookies: supervisorAuth(),
        });
        expect(invalid.statusCode).toBe(400);
        expect(invalid.json().code).toBe('VALIDATION_ERROR');
      }

      const missingTripId = '00000000-0000-7000-8000-000000000099';
      for (const auth of [ownerAuth(), vendorAuth(), adminAuth()]) {
        const forbidden = await app.inject({
          method: 'POST',
          url: '/api/v1/devices/gate/fixtures',
          cookies: auth,
          payload: { tripId: missingTripId },
        });
        expect(forbidden.statusCode).toBe(403);
        expect(forbidden.json().code).toBe('FORBIDDEN');
      }

      const invalidBody = await app.inject({
        method: 'POST',
        url: '/api/v1/devices/gate/fixtures',
        cookies: supervisorAuth(),
        payload: { tripId: 'no-uuid' },
      });
      expect(invalidBody.statusCode).toBe(400);
      expect(invalidBody.json().code).toBe('VALIDATION_ERROR');

      const notFound = await app.inject({
        method: 'POST',
        url: '/api/v1/devices/gate/fixtures',
        cookies: supervisorAuth(),
        payload: { tripId: missingTripId },
      });
      expect(notFound.statusCode).toBe(404);
      expect(notFound.json().code).toBe('TRIP_NOT_FOUND');
    });

    it('calcula cohorte estable, tres señales, fase 2+ defensiva y no escribe fuentes', async () => {
      const recent = new Date(Date.now() - 60_000);
      const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
      for (let i = 0; i < 12; i += 1) {
        const unit = units[i]!;
        const seenAt = i < 9 ? recent : i === 9 ? old : recent;
        await pool.query(
          `INSERT INTO unit_reporting (unit_id, last_seen_at, last_valid_point_at, last_source)
           VALUES ($1, $2, $2, 'localizador')
           ON CONFLICT (unit_id) DO UPDATE
             SET last_seen_at = EXCLUDED.last_seen_at,
                 last_valid_point_at = EXCLUDED.last_valid_point_at`,
          [unit.id, seenAt],
        );
      }

      let gate = (await getGate()).json() as GateResponse;
      expect(gate.signals.reportingUnits).toMatchObject({
        status: 'rojo',
        reportingUnits: 9,
        cohortUnits: 10,
        targetUnits: 10,
        denominator: 10,
        ratio: 0.9,
      });
      expect(gate.gateOpen).toBe(false);

      await pool.query(
        `UPDATE unit_reporting SET last_seen_at = $2, last_valid_point_at = $2 WHERE unit_id = $1`,
        [units[9]!.id, recent],
      );
      gate = (await getGate()).json() as GateResponse;
      expect(gate.signals.reportingUnits).toMatchObject({
        status: 'verde',
        reportingUnits: 10,
        cohortUnits: 10,
        ratio: 1,
      });

      // Un localizador inactivo o un vínculo cerrado no cuentan como reportando.
      await pool.query(`UPDATE devices SET is_active = false WHERE id = $1`, [
        units[0]!.deviceId,
      ]);
      gate = (await getGate()).json() as GateResponse;
      expect(gate.signals.reportingUnits).toMatchObject({
        status: 'rojo',
        reportingUnits: 9,
      });
      await pool.query(`UPDATE devices SET is_active = true WHERE id = $1`, [
        units[0]!.deviceId,
      ]);
      const activeLinkRes = await pool.query<{ id: string }>(
        `SELECT id FROM device_links WHERE unit_id = $1 AND unlinked_at IS NULL`,
        [units[0]!.id],
      );
      await pool.query(
        `UPDATE device_links
            SET unlinked_at = now(), unlinked_by = $2, close_reason = 'baja_vinculo'
          WHERE id = $1`,
        [activeLinkRes.rows[0]!.id, supervisor.userId],
      );
      gate = (await getGate()).json() as GateResponse;
      expect(gate.signals.reportingUnits).toMatchObject({
        status: 'rojo',
        reportingUnits: 9,
      });
      await pool.query(
        `INSERT INTO device_links (device_id, unit_id, linked_at, linked_by)
         VALUES ($1, $2, now(), $3)`,
        [units[0]!.deviceId, units[0]!.id, supervisor.userId],
      );
      gate = (await getGate()).json() as GateResponse;
      expect(gate.signals.reportingUnits).toMatchObject({
        status: 'verde',
        reportingUnits: 10,
      });

      const startedAt = new Date(Date.now() - 5 * 60 * 60 * 1000);
      const closedAt = new Date(Date.now() - 2 * 60 * 60 * 1000);
      const completeTrip = await insertTrip({
        unitId: units[0]!.id,
        status: 'cerrado',
        operationalDate: startDate,
        startedAt,
        closedAt,
        closeSource: 'manual',
      });
      await insertVerdict(completeTrip, 'completo', {
        coverageRatio: 1,
        evaluatedAt: new Date(Date.now() - 60 * 60 * 1000),
      });
      const incompleteTrip = await insertTrip({
        unitId: units[1]!.id,
        status: 'cerrado',
        operationalDate: startDate,
        startedAt,
        closedAt,
        closeSource: 'automatico',
      });
      await insertVerdict(incompleteTrip, 'incompleto', {
        coverageRatio: 0.5,
        evaluatedAt: new Date(Date.now() - 60 * 60 * 1000),
      });
      const missingVerdictTrip = await insertTrip({
        unitId: units[2]!.id,
        status: 'cerrado',
        operationalDate: startDate,
        startedAt,
        closedAt,
        closeSource: 'manual',
      });
      expect(missingVerdictTrip).toBeTruthy();
      const cancelledTrip = await insertTrip({
        unitId: units[3]!.id,
        status: 'cancelado',
        operationalDate: startDate,
        cancelledAt: new Date(Date.now() - 4 * 60 * 60 * 1000),
        cancelReason: 'Cancelado en prueba',
      });
      await insertVerdict(cancelledTrip, 'excluido', {
        exclusionReason: 'cancelado',
        evaluatedAt: new Date(Date.now() - 4 * 60 * 60 * 1000),
      });
      const nonCohortTrip = await insertTrip({
        unitId: units[10]!.id,
        status: 'cerrado',
        operationalDate: startDate,
        startedAt,
        closedAt,
        closeSource: 'manual',
      });
      await insertVerdict(nonCohortTrip, 'incompleto', {
        coverageRatio: 0,
        evaluatedAt: new Date(Date.now() - 60 * 60 * 1000),
      });
      const oldTrip = await insertTrip({
        unitId: units[0]!.id,
        status: 'cerrado',
        operationalDate: addCalendarDays(startDate, -1),
        startedAt,
        closedAt,
        closeSource: 'manual',
      });
      await insertVerdict(oldTrip, 'incompleto', {
        coverageRatio: 0,
        evaluatedAt: new Date(Date.now() - 60 * 60 * 1000),
      });

      gate = (await getGate()).json() as GateResponse;
      expect(gate.signals.continuity).toMatchObject({
        status: 'rojo',
        totalTrips: 4,
        excludedTrips: 1,
        nonExcludedTrips: 3,
        completeTrips: 1,
        incompleteTrips: 1,
        missingVerdictTrips: 1,
        source: 'trip_verdicts',
      });
      expect(gate.signals.continuity.ratio).toBeCloseTo(1 / 3, 5);
      expect(gate.signals.installationDefects).toMatchObject({
        status: 'rojo',
        correctedUnits: 0,
        reviewedUnits: 0,
        ratio: null,
      });
      expect(gate.gateOpen).toBe(false);

      reviewsByUnit.set(
        units[0]!.id,
        await insertInstallationAndReview({
          unitIndex: 0,
          result: 'sin_defectos',
          withCorrectedDefect: false,
        }),
      );
      reviewsByUnit.set(
        units[1]!.id,
        await insertInstallationAndReview({
          unitIndex: 1,
          result: 'con_defectos',
          withCorrectedDefect: true,
        }),
      );
      reviewsByUnit.set(
        units[2]!.id,
        await insertInstallationAndReview({
          unitIndex: 2,
          result: 'sin_defectos',
          withCorrectedDefect: false,
        }),
      );
      // Un defecto posterior no cuenta para la señal de defectos de la puerta.
      const unit2Review = reviewsByUnit.get(units[2]!.id)!;
      await pool.query(
        `INSERT INTO device_review_defects (
           installation_id, review_id, phase, description, correction, status,
           recorded_by, recorded_at, corrected_by, corrected_at
         )
         VALUES ($1, NULL, 'posterior', 'Defecto posterior', 'Corregido después', 'corregido',
                 $2, now(), $2, now())`,
        [unit2Review.installationId, supervisor.userId],
      );

      gate = (await getGate()).json() as GateResponse;
      expect(gate.signals.installationDefects).toMatchObject({
        status: 'rojo',
        correctedUnits: 1,
        reviewedUnits: 3,
        thresholdRatio: 0.1,
        thresholdLabel: '<= 1 de 10',
      });
      expect(gate.signals.installationDefects.ratio).toBeCloseTo(1 / 3, 5);

      for (let i = 3; i < 10; i += 1) {
        reviewsByUnit.set(
          units[i]!.id,
          await insertInstallationAndReview({
            unitIndex: i,
            result: 'sin_defectos',
            withCorrectedDefect: false,
          }),
        );
      }

      // Hace falta que todos los viajes no excluidos sean completos para abrir.
      await pool.query(`UPDATE trip_verdicts SET verdict = 'completo', coverage_ratio = 1 WHERE trip_id = $1`, [
        incompleteTrip,
      ]);
      await insertVerdict(missingVerdictTrip, 'completo', {
        coverageRatio: 1,
        evaluatedAt: new Date(Date.now() - 30 * 60 * 1000),
      });

      gate = (await getGate()).json() as GateResponse;
      expect(gate.signals.continuity).toMatchObject({
        status: 'verde',
        totalTrips: 4,
        excludedTrips: 1,
        nonExcludedTrips: 3,
        completeTrips: 3,
        incompleteTrips: 0,
        missingVerdictTrips: 0,
        ratio: 1,
      });
      expect(gate.signals.installationDefects).toMatchObject({
        status: 'verde',
        correctedUnits: 1,
        reviewedUnits: 10,
        ratio: 0.1,
      });
      expect(gate.signals.reportingUnits.status).toBe('verde');
      expect(gate.gateOpen).toBe(true);

      // Un viaje en curso de la cohorte no cuenta como viaje de continuidad.
      await insertTrip({
        unitId: units[4]!.id,
        status: 'en_curso',
        operationalDate: startDate,
        startedAt: new Date(Date.now() - 30 * 60 * 1000),
      });
      gate = (await getGate()).json() as GateResponse;
      expect(gate.signals.continuity.totalTrips).toBe(4);
      expect(gate.signals.continuity.status).toBe('verde');
      expect(gate.gateOpen).toBe(true);

      // Fase 2+ sin tanda definida: rojo defensivo con detalle pedido.
      await pool.query(
        `UPDATE company_settings SET device_gate_phase = 'fase_2_plus' WHERE id = 1`,
      );
      gate = (await getGate(ownerAuth())).json() as GateResponse;
      expect(gate.phase).toBe('fase_2_plus');
      expect(gate.phaseLabel).toBe('Fase 2+');
      expect(gate.signals.reportingUnits).toMatchObject({
        status: 'rojo',
        detail: 'Definición de tanda Fase 2+ pendiente',
        ratio: null,
        source: 'unit_reporting',
      });
      expect(gate.gateOpen).toBe(false);

      const settingsBefore = await pool.query(
        `SELECT device_gate_phase, telemetry_settings_updated_at FROM company_settings WHERE id = 1`,
      );
      const countsBefore = await pool.query<{
        trips: number;
        verdicts: number;
        reviews: number;
        reporting: number;
      }>(
        `SELECT (SELECT count(*)::int FROM trips) AS trips,
                (SELECT count(*)::int FROM trip_verdicts) AS verdicts,
                (SELECT count(*)::int FROM device_reviews) AS reviews,
                (SELECT count(*)::int FROM unit_reporting) AS reporting`,
      );
      await getGate(supervisorAuth());
      await getGate(ownerAuth());
      const settingsAfter = await pool.query(
        `SELECT device_gate_phase, telemetry_settings_updated_at FROM company_settings WHERE id = 1`,
      );
      const countsAfter = await pool.query<{
        trips: number;
        verdicts: number;
        reviews: number;
        reporting: number;
      }>(
        `SELECT (SELECT count(*)::int FROM trips) AS trips,
                (SELECT count(*)::int FROM trip_verdicts) AS verdicts,
                (SELECT count(*)::int FROM device_reviews) AS reviews,
                (SELECT count(*)::int FROM unit_reporting) AS reporting`,
      );
      expect(settingsAfter.rows).toEqual(settingsBefore.rows);
      expect(countsAfter.rows).toEqual(countsBefore.rows);

      await pool.query(
        `UPDATE company_settings SET device_gate_phase = 'fase_1' WHERE id = 1`,
      );
    });

    it('exporta, registra, reexporta con puerta cerrada y deja las fuentes intactas', async () => {
      const unit = units[0]!;
      const tripStarted = new Date(Date.now() - 60 * 60_000);
      const tripClosed = new Date(Date.now() - 10 * 60_000);
      const tripId = await insertTrip({
        unitId: unit.id,
        status: 'cerrado',
        operationalDate: startDate,
        startedAt: tripStarted,
        closedAt: tripClosed,
        closeSource: 'manual',
      });
      await insertVerdict(tripId, 'completo', {
        coverageRatio: 0.96,
        evaluatedAt: new Date(Date.now() - 5 * 60_000),
        frozenAt: new Date(Date.now() - 4 * 60_000),
      });
      const tripNumberRes = await pool.query<{ trip_number: number }>(
        `SELECT trip_number FROM trips WHERE id = $1`,
        [tripId],
      );
      const tripNumber = Number(tripNumberRes.rows[0]!.trip_number);

      const routeGeometry = [
        { lat: CENTER.lat, lng: CENTER.lng },
        { lat: CENTER.lat + 0.05, lng: CENTER.lng + 0.02 },
        { lat: CENTER.lat, lng: CENTER.lng },
      ];
      const routeLegs = [
        { fromSequence: null, toSequence: 1, durationSeconds: 600, distanceMeters: 5200 },
        { fromSequence: 1, toSequence: null, durationSeconds: 700, distanceMeters: 6100 },
      ];
      await pool.query(
        `INSERT INTO trip_planned_routes (
           trip_id, version, is_current, order_mode, osrm_service, geometry, legs,
           total_duration_seconds, total_distance_meters, service_seconds, computed_at
         )
         VALUES ($1, 1, false, 'propuesto', 'trip', $2::jsonb, $3::jsonb, 111, 222, 0, $4)`,
        [
          tripId,
          JSON.stringify([{ lat: 0, lng: 0 }]),
          JSON.stringify([]),
          new Date('2026-12-17T10:00:00.000Z'),
        ],
      );
      const routeComputedAt = new Date('2026-12-17T11:00:00.000Z');
      const routeRes = await pool.query<{ id: string }>(
        `INSERT INTO trip_planned_routes (
           trip_id, version, is_current, order_mode, osrm_service, geometry, legs,
           total_duration_seconds, total_distance_meters, service_seconds, computed_at
         )
         VALUES ($1, 2, true, 'manual', 'route', $2::jsonb, $3::jsonb, 3600, 42000, 900, $4)
         RETURNING id`,
        [
          tripId,
          JSON.stringify(routeGeometry),
          JSON.stringify(routeLegs),
          routeComputedAt,
        ],
      );
      const routeVersionId = routeRes.rows[0]!.id;

      const delivery = await addDeliveryStop(
        pool,
        tripId,
        1,
        { withOrder: true, etaAt: new Date(tripStarted.getTime() + 20 * 60_000) },
        { userId: supervisor.userId, center: CENTER },
      );
      const secondStopId = await addStop(pool, tripId, 2, null, null, null);
      expect(delivery.orderId).toBeTruthy();
      expect(secondStopId).toBeTruthy();
      await addCorralonEvent(
        pool,
        crypto.randomUUID(),
        unit.id,
        tripId,
        'salida',
        new Date(tripStarted.getTime() + 2 * 60_000),
      );
      await addStopEntry(
        pool,
        unit.id,
        tripId,
        delivery.stopId,
        new Date(tripStarted.getTime() + 20 * 60_000),
      );
      // Evento de otro viaje no se mezcla en el fixture.
      await addCorralonEvent(
        pool,
        crypto.randomUUID(),
        unit.id,
        null,
        'entrada',
        new Date(tripStarted.getTime() + 30 * 60_000),
      );

      await insertFixturePoint({
        unitId: unit.id,
        source: 'localizador',
        originTime: new Date(tripStarted.getTime() - 1000),
        lat: 1,
        lng: 1,
        speedKmh: 50,
        headingDeg: 10,
        ignition: true,
        valid: true,
      });
      await insertFixturePoint({
        unitId: unit.id,
        source: 'localizador',
        originTime: tripStarted,
        lat: CENTER.lat,
        lng: CENTER.lng,
        speedKmh: 12.5,
        headingDeg: 90,
        ignition: true,
        valid: true,
        deviceId: unit.deviceId,
      });
      await insertFixturePoint({
        unitId: unit.id,
        source: 'telefono',
        originTime: new Date(tripStarted.getTime() + 10 * 60_000),
        lat: CENTER.lat + 0.01,
        lng: CENTER.lng + 0.01,
        speedKmh: null,
        headingDeg: null,
        ignition: null,
        valid: false,
      });
      await insertFixturePoint({
        unitId: unit.id,
        source: 'localizador',
        originTime: new Date(tripStarted.getTime() + 5 * 60_000),
        lat: CENTER.lat + 0.005,
        lng: CENTER.lng + 0.005,
        speedKmh: 22.5,
        headingDeg: 45,
        ignition: false,
        valid: true,
      });
      await insertFixturePoint({
        unitId: unit.id,
        source: 'localizador',
        originTime: tripClosed,
        lat: CENTER.lat,
        lng: CENTER.lng,
        speedKmh: 0,
        headingDeg: 0,
        ignition: false,
        valid: true,
      });
      await insertFixturePoint({
        unitId: unit.id,
        source: 'localizador',
        originTime: new Date(tripClosed.getTime() + 1000),
        lat: 2,
        lng: 2,
        speedKmh: 60,
        headingDeg: 20,
        ignition: true,
        valid: true,
      });
      await insertFixturePoint({
        unitId: units[10]!.id,
        source: 'localizador',
        originTime: new Date(tripStarted.getTime() + 3 * 60_000),
        lat: 3,
        lng: 3,
        speedKmh: 30,
        headingDeg: 30,
        ignition: true,
        valid: true,
      });

      const eligible = await app.inject({
        method: 'GET',
        url: '/api/v1/devices/gate/eligible-trips?limit=50',
        cookies: supervisorAuth(),
      });
      expect(eligible.statusCode, eligible.body).toBe(200);
      const eligibleBody = eligible.json() as DeviceEligibleTripsResponse;
      const target = eligibleBody.items.find((item) => item.tripId === tripId);
      expect(target).toMatchObject({
        tripId,
        tripNumber,
        operationalDate: startDate,
        unit: { id: unit.id, code: unit.code, plate: unit.plate, isActive: true },
        verdict: 'completo',
        exported: false,
        exportCount: 0,
        lastExportedAt: null,
      });
      expect(target?.closedAt).toBe(tripClosed.toISOString());
      for (let i = 1; i < eligibleBody.items.length; i += 1) {
        expect(Date.parse(eligibleBody.items[i - 1]!.closedAt)).toBeGreaterThanOrEqual(
          Date.parse(eligibleBody.items[i]!.closedAt),
        );
      }

      // Viajes no elegibles y viaje inexistente (fuera de la cohorte para no cerrar la puerta).
      const incompleteTrip = await insertTrip({
        unitId: units[10]!.id,
        status: 'cerrado',
        operationalDate: startDate,
        startedAt: tripStarted,
        closedAt: tripClosed,
        closeSource: 'manual',
      });
      await insertVerdict(incompleteTrip, 'incompleto', {
        coverageRatio: 0.2,
        evaluatedAt: new Date(),
      });
      const openTrip = await insertTrip({
        unitId: units[11]!.id,
        status: 'en_curso',
        operationalDate: startDate,
        startedAt: tripStarted,
      });
      const cancelledTrip = await insertTrip({
        unitId: units[10]!.id,
        status: 'cancelado',
        operationalDate: startDate,
        cancelledAt: new Date(),
        cancelReason: 'Cancelado antes de salir',
      });
      await insertVerdict(cancelledTrip, 'excluido', {
        exclusionReason: 'cancelado',
        evaluatedAt: new Date(),
      });
      const noRouteTrip = await insertTrip({
        unitId: units[10]!.id,
        status: 'cerrado',
        operationalDate: startDate,
        startedAt: tripStarted,
        closedAt: tripClosed,
        closeSource: 'manual',
      });
      await insertVerdict(noRouteTrip, 'completo', {
        coverageRatio: 1,
        evaluatedAt: new Date(),
      });
      const eligibleWithIneligibles = await app.inject({
        method: 'GET',
        url: '/api/v1/devices/gate/eligible-trips?limit=50',
        cookies: supervisorAuth(),
      });
      expect(eligibleWithIneligibles.statusCode, eligibleWithIneligibles.body).toBe(200);
      const listedIds = (
        eligibleWithIneligibles.json() as DeviceEligibleTripsResponse
      ).items.map((item) => item.tripId);
      expect(listedIds).toContain(tripId);
      for (const excludedId of [
        incompleteTrip,
        openTrip,
        cancelledTrip,
        noRouteTrip,
      ]) {
        expect(listedIds).not.toContain(excludedId);
      }
      for (const candidate of [incompleteTrip, openTrip, cancelledTrip, noRouteTrip]) {
        const rejected = await app.inject({
          method: 'POST',
          url: '/api/v1/devices/gate/fixtures',
          cookies: supervisorAuth(),
          payload: { tripId: candidate },
        });
        expect(rejected.statusCode, rejected.body).toBe(409);
        expect(rejected.json().code).toBe('DEVICE_TRIP_NOT_ELIGIBLE');
      }

      const gateBefore = (await getGate()).json() as GateResponse;
      expect(gateBefore.gateOpen).toBe(true);
      const fingerprintsBefore = await sourceFingerprints();

      const exported = await app.inject({
        method: 'POST',
        url: '/api/v1/devices/gate/fixtures',
        cookies: supervisorAuth(),
        payload: { tripId },
      });
      expect(exported.statusCode, exported.body).toBe(200);
      expect(exported.headers['content-type']).toBe('application/json; charset=utf-8');
      expect(exported.headers['content-disposition']).toBe(
        `attachment; filename="traza-real-V${tripNumber}-v1.json"`,
      );
      const exportId = String(exported.headers['x-geokontrol-export-id']);
      const shaHeader = String(exported.headers['x-geokontrol-sha256']);
      expect(exportId).toMatch(/^[0-9a-f-]{36}$/i);
      expect(shaHeader).toMatch(/^[0-9a-f]{64}$/);
      const bytes =
        exported.rawPayload && exported.rawPayload.length > 0
          ? exported.rawPayload
          : Buffer.from(exported.body, 'utf8');
      expect(crypto.createHash('sha256').update(bytes).digest('hex')).toBe(shaHeader);
      expect(Number(exported.headers['content-length'])).toBe(bytes.length);

      const fixture = DeviceFixtureV1Schema.parse(
        JSON.parse(bytes.toString('utf8')),
      ) as DeviceFixtureV1;
      expect(fixture).toMatchObject({
        schema: DEVICE_FIXTURE_SCHEMA,
        schemaVersion: 1,
        trip: {
          id: tripId,
          tripNumber,
          operationalDate: startDate,
          status: 'cerrado',
          unit: { id: unit.id, code: unit.code, plate: unit.plate },
          closeSource: 'manual',
          verdict: {
            verdict: 'completo',
            coverageRatio: 0.96,
            threshold: 0.8,
            ruleVersion: 1,
          },
        },
      });
      expect(fixture.trip.startedAt).toBe(tripStarted.toISOString());
      expect(fixture.trip.closedAt).toBe(tripClosed.toISOString());
      expect(fixture.trip.stops).toHaveLength(2);
      expect(fixture.trip.stops[0]).toMatchObject({
        id: delivery.stopId,
        sequence: 1,
        stopType: 'entrega',
        orders: [
          {
            orderId: delivery.orderId,
            status: 'asignado',
          },
        ],
      });
      expect(fixture.trip.stops[1]).toMatchObject({
        id: secondStopId,
        sequence: 2,
        stopType: 'comida',
        lat: null,
        lng: null,
        orders: [],
      });
      expect(fixture.plannedRoute).toMatchObject({
        id: routeVersionId,
        version: 2,
        isCurrent: true,
        orderMode: 'manual',
        osrmService: 'route',
        geometry: routeGeometry,
        legs: routeLegs,
        totalDurationSeconds: 3600,
        totalDistanceMeters: 42000,
        serviceSeconds: 900,
        computedAt: routeComputedAt.toISOString(),
      });
      expect(fixture.points).toEqual([
        {
          originTime: tripStarted.toISOString(),
          lat: CENTER.lat,
          lng: CENTER.lng,
          speedKmh: 12.5,
          headingDeg: 90,
          ignition: true,
          valid: true,
          source: 'localizador',
        },
        {
          originTime: new Date(tripStarted.getTime() + 5 * 60_000).toISOString(),
          lat: Number((CENTER.lat + 0.005).toFixed(6)),
          lng: Number((CENTER.lng + 0.005).toFixed(6)),
          speedKmh: 22.5,
          headingDeg: 45,
          ignition: false,
          valid: true,
          source: 'localizador',
        },
        {
          originTime: new Date(tripStarted.getTime() + 10 * 60_000).toISOString(),
          lat: Number((CENTER.lat + 0.01).toFixed(6)),
          lng: Number((CENTER.lng + 0.01).toFixed(6)),
          speedKmh: null,
          headingDeg: null,
          ignition: null,
          valid: false,
          source: 'telefono',
        },
        {
          originTime: tripClosed.toISOString(),
          lat: CENTER.lat,
          lng: CENTER.lng,
          speedKmh: 0,
          headingDeg: 0,
          ignition: false,
          valid: true,
          source: 'localizador',
        },
      ]);
      expect(fixture.geofenceEvents).toHaveLength(2);
      expect(fixture.geofenceEvents[0]).toMatchObject({
        geofenceKind: 'corralon',
        event: 'salida',
        originTime: new Date(tripStarted.getTime() + 2 * 60_000).toISOString(),
      });
      expect(fixture.geofenceEvents[1]).toEqual({
        geofenceKind: 'parada',
        geofenceKey: `parada:${delivery.stopId}`,
        event: 'entrada',
        originTime: new Date(tripStarted.getTime() + 20 * 60_000).toISOString(),
      });
      assertNoRawEnvelopeKeys(fixture);

      const rows = await pool.query<{
        id: string;
        trip_id: string;
        unit_id: string;
        route_version_id: string | null;
        schema_name: string;
        schema_version: number;
        filename: string;
        sha256: Buffer;
        byte_size: number;
        content: unknown;
        exported_by: string;
        exported_at: Date;
        gate_open_at_export: boolean;
      }>(
        `SELECT id, trip_id, unit_id, route_version_id, schema_name, schema_version,
                filename, sha256, byte_size, content, exported_by, exported_at,
                gate_open_at_export
           FROM device_fixture_exports
          WHERE trip_id = $1
          ORDER BY exported_at ASC, id ASC`,
        [tripId],
      );
      expect(rows.rows).toHaveLength(1);
      const firstRow = rows.rows[0]!;
      expect(firstRow).toMatchObject({
        id: exportId,
        trip_id: tripId,
        unit_id: unit.id,
        route_version_id: routeVersionId,
        schema_name: DEVICE_FIXTURE_SCHEMA,
        schema_version: 1,
        filename: `traza-real-V${tripNumber}-v1.json`,
        byte_size: bytes.length,
        exported_by: supervisor.userId,
        gate_open_at_export: true,
      });
      expect(Buffer.from(firstRow.sha256).toString('hex')).toBe(shaHeader);
      expect(firstRow.content).toEqual(fixture);
      expect(serializeDeviceFixture(firstRow.content as DeviceFixtureV1)).toBe(
        bytes.toString('utf8'),
      );
      expect(new Date(firstRow.exported_at).toISOString()).toBe(fixture.exportedAt);

      const gateAfterFirst = (await getGate()).json() as GateResponse;
      expect(gateAfterFirst.capture.status).toBe('exportada');
      expect(gateAfterFirst.capture.exportCount).toBe(1);
      expect(gateAfterFirst.capture.lastExport).toMatchObject({
        id: exportId,
        tripId,
        unitId: unit.id,
        routeVersionId,
        schemaName: DEVICE_FIXTURE_SCHEMA,
        schemaVersion: 1,
        filename: `traza-real-V${tripNumber}-v1.json`,
        sha256Hex: shaHeader,
        byteSize: bytes.length,
        exportedBy: { id: supervisor.userId, fullName: SUPERVISOR_FULL_NAME },
        gateOpenAtExport: true,
        exportedAt: fixture.exportedAt,
      } satisfies Partial<DeviceFixtureExport>);
      expect(await sourceFingerprints()).toEqual(fingerprintsBefore);

      // Cerrar la puerta (Fase 2+) no impide reexportar; se agrega otra fila.
      await pool.query(
        `UPDATE company_settings SET device_gate_phase = 'fase_2_plus' WHERE id = 1`,
      );
      const closedGate = (await getGate()).json() as GateResponse;
      expect(closedGate.gateOpen).toBe(false);

      const reexported = await app.inject({
        method: 'POST',
        url: '/api/v1/devices/gate/fixtures',
        cookies: supervisorAuth(),
        payload: { tripId },
      });
      expect(reexported.statusCode, reexported.body).toBe(200);
      const secondExportId = String(reexported.headers['x-geokontrol-export-id']);
      expect(secondExportId).not.toBe(exportId);
      expect(reexported.headers['content-disposition']).toBe(
        `attachment; filename="traza-real-V${tripNumber}-v1.json"`,
      );
      const secondBytes =
        reexported.rawPayload && reexported.rawPayload.length > 0
          ? reexported.rawPayload
          : Buffer.from(reexported.body, 'utf8');
      expect(
        crypto.createHash('sha256').update(secondBytes).digest('hex'),
      ).toBe(String(reexported.headers['x-geokontrol-sha256']));

      const rowsAfter = await pool.query<{
        id: string;
        sha256: Buffer;
        byte_size: number;
        gate_open_at_export: boolean;
        exported_at: Date;
        content: unknown;
      }>(
        `SELECT id, sha256, byte_size, gate_open_at_export, exported_at, content
           FROM device_fixture_exports
          WHERE trip_id = $1
          ORDER BY exported_at ASC, id ASC`,
        [tripId],
      );
      expect(rowsAfter.rows).toHaveLength(2);
      const firstRowAfter = rowsAfter.rows.find((row) => row.id === exportId)!;
      const secondRowAfter = rowsAfter.rows.find((row) => row.id === secondExportId)!;
      expect(firstRowAfter).toMatchObject({
        id: exportId,
        byte_size: firstRow.byte_size,
        gate_open_at_export: true,
      });
      expect(firstRowAfter.sha256.equals(firstRow.sha256)).toBe(true);
      expect(firstRowAfter.exported_at.toISOString()).toBe(
        firstRow.exported_at.toISOString(),
      );
      expect(firstRowAfter.content).toEqual(firstRow.content);
      expect(secondRowAfter).toMatchObject({
        id: secondExportId,
        byte_size: secondBytes.length,
        gate_open_at_export: false,
      });

      const gateAfterSecond = (await getGate(ownerAuth())).json() as GateResponse;
      expect(gateAfterSecond.capture.status).toBe('exportada');
      expect(gateAfterSecond.capture.exportCount).toBe(2);
      expect(gateAfterSecond.capture.lastExport?.id).toBe(secondExportId);
      expect(gateAfterSecond.capture.lastExport?.gateOpenAtExport).toBe(false);

      const eligibleAfter = (
        await app.inject({
          method: 'GET',
          url: '/api/v1/devices/gate/eligible-trips?limit=50',
          cookies: supervisorAuth(),
        })
      ).json() as DeviceEligibleTripsResponse;
      const targetAfter = eligibleAfter.items.find((item) => item.tripId === tripId);
      expect(targetAfter).toMatchObject({
        exported: true,
        exportCount: 2,
        lastExportedAt: new Date(secondRowAfter.exported_at).toISOString(),
      });

      // El registro es append-only: no se actualiza ni se borra.
      await expect(
        pool.query(`UPDATE device_fixture_exports SET filename = 'otro.json' WHERE id = $1`, [
          exportId,
        ]),
      ).rejects.toThrow();
      await expect(
        pool.query(`DELETE FROM device_fixture_exports WHERE id = $1`, [exportId]),
      ).rejects.toThrow();

      expect(await sourceFingerprints()).toEqual(fingerprintsBefore);
      await pool.query(
        `UPDATE company_settings SET device_gate_phase = 'fase_1' WHERE id = 1`,
      );
    });
  },
);
