import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  ERROR_CODES,
  type CloseSignalSyncResult,
  type EvidenceTripDetail,
  type SyncResponse,
  type TripDetail,
} from '@geokontrol/core';
import { SESSION_COOKIE_NAME } from '../../src/auth/session.js';
import {
  TEST_DB_URL,
  addCorralonEntry,
  addCorralonExit,
  createIntegrationEnvironment,
  createSessionUser,
  ensureCompanyCenter,
  ensureCorralon,
  insertPoint,
  type IntegrationEnvironment,
} from '../support/index.js';

const MOBILE_HEADERS = {
  'x-gk-app-version': '1.0.0',
  'x-gk-app-build': '1',
};

const UUID7 = {
  accepted: '01950000-0000-7000-8000-000000050001',
  maintain: '01950000-0000-7000-8000-000000050002',
  future: '01950000-0000-7000-8000-000000050003',
  conflict: '01950000-0000-7000-8000-000000050004',
  closed: '01950000-0000-7000-8000-000000050005',
  cancelled: '01950000-0000-7000-8000-000000050006',
  assigned: '01950000-0000-7000-8000-000000050007',
  unpublished: '01950000-0000-7000-8000-000000050008',
  noProofWindow: '01950000-0000-7000-8000-000000050009',
  outsideRadius: '01950000-0000-7000-8000-000000050010',
  afterGate: '01950000-0000-7000-8000-000000050011',
  afterGateNoProof: '01950000-0000-7000-8000-000000050022',
  noGate: '01950000-0000-7000-8000-000000050012',
  noCorralon: '01950000-0000-7000-8000-000000050013',
  noStart: '01950000-0000-7000-8000-000000050023',
  noExit: '01950000-0000-7000-8000-000000050024',
  unanchored: '01950000-0000-7000-8000-000000050025',
  gateProof: '01950000-0000-7000-8000-000000050026',
  lateExit: '01950000-0000-7000-8000-000000050027',
  correctedExit: '01950000-0000-7000-8000-000000050028',
  lateStart: '01950000-0000-7000-8000-000000050029',
  entryBlocksExit: '01950000-0000-7000-8000-000000050030',
  concurrentA: '01950000-0000-7000-8000-000000050014',
  concurrentB: '01950000-0000-7000-8000-000000050015',
  sameIdA: '01950000-0000-7000-8000-000000050016',
  sameIdB: '01950000-0000-7000-8000-000000050017',
  signature: '01950000-0000-7000-8000-000000050101',
  event: '01950000-0000-7000-8000-000000050102',
};
const UUID4 = '550e8400-e29b-41d4-a716-446655440000';

function queue(overrides: Record<string, unknown> = {}) {
  return {
    total: 0,
    pending: 0,
    error: 0,
    byType: { deliveries: 0, points: 0, closeSignals: 0 },
    oldestAt: null,
    ...overrides,
  };
}

function closeSignal(id: string, tripId: string, capturedAt = '2026-12-25T11:40:00.000Z') {
  return { id, tripId, capturedAt };
}

function resultFor(response: { json(): unknown }, id: string): CloseSignalSyncResult {
  const body = response.json() as SyncResponse;
  const found = body.results.closeSignals.find((item) => item.id === id);
  if (!found) throw new Error(`No close signal result for ${id}`);
  return found;
}

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration - E03-S5 cierre sugerido del operador y corrección de tripulación',
  () => {
    let env!: IntegrationEnvironment;
    let pool: Pool;
    let app: FastifyInstance;
    let currentNow = new Date('2026-12-25T12:00:00.000Z');

    let supervisor: { userId: string; cookie: string };
    let dueno: { userId: string; cookie: string };
    let vendedor: { userId: string; cookie: string };
    let administrador: { userId: string; cookie: string };

    let operatorA: string;
    let operatorB: string;
    let operatorC: string;
    let operatorD: string;
    let assistant1: string;
    let assistant2: string;
    let assistantInactive: string;

    let tripAccepted: string;
    let tripOther: string;
    let tripNoGate: string;
    let tripGate: string;
    let tripClosedAfter: string;
    let tripCancelAfter: string;
    let tripAssigned: string;
    let tripNoCorral: string;
    let tripConcurrent: string;
    let tripSameId: string;
    let tripOutside: string;
    let tripNoStart: string;
    let tripNoExit: string;
    let tripUnanchored: string;
    let tripGateProof: string;
    let tripLateExit: string;
    let tripCorrectedExit: string;
    let tripLateStart: string;
    let tripEntryBlocksExit: string;
    let tripCrewClosedNoVerdict: string;
    let tripCrewClosedOpenVerdict: string;
    let tripCrewClosedFrozen: string;
    let tripCrewCancelled: string;
    let tripCrewEnCurso: string;
    let tripBusyOther: string;
    let tripCrewAssigned: string;

    let unitAccepted: string;
    let unitOther: string;
    let unitNoGate: string;
    let unitGate: string;
    let unitClosedAfter: string;
    let unitCancelAfter: string;
    let unitAssigned: string;
    let unitNoCorral: string;
    let unitConcurrent: string;
    let unitSameId: string;
    let unitOutside: string;
    let unitNoStart: string;
    let unitNoExit: string;
    let unitUnanchored: string;
    let unitGateProof: string;
    let unitLateExit: string;
    let unitCorrectedExit: string;
    let unitLateStart: string;
    let unitEntryBlocksExit: string;
    let unitCrewClosed: string;
    let unitCrewOpenVerdict: string;
    let unitCrewFrozen: string;
    let unitCrewCancelled: string;
    let unitCrewEnCurso: string;
    let unitBusyOther: string;
    let unitCrewAssigned: string;
    let orderEvidence: string;
    let stopEvidence: string;
    let evidenceRouteSnapshot: unknown;
    let evidenceEventSnapshot: unknown;
    let evidenceSignatureSnapshot: unknown;
    let stopSnapshot: unknown;
    let orderSnapshot: unknown;
    let tripHoursSnapshot: unknown;

    let deviceAccepted: { id: string; token: string; clientId: string };
    let deviceOther: { id: string; token: string; clientId: string };
    let deviceNoGate: { id: string; token: string; clientId: string };
    let deviceGate: { id: string; token: string; clientId: string };
    let deviceClosedAfter: { id: string; token: string; clientId: string };
    let deviceCancelAfter: { id: string; token: string; clientId: string };
    let deviceAssigned: { id: string; token: string; clientId: string };
    let deviceNoCorral: { id: string; token: string; clientId: string };
    let deviceConcurrent: { id: string; token: string; clientId: string };
    let deviceSameId: { id: string; token: string; clientId: string };
    let deviceOutside: { id: string; token: string; clientId: string };
    let deviceNoStart: { id: string; token: string; clientId: string };
    let deviceNoExit: { id: string; token: string; clientId: string };
    let deviceUnanchored: { id: string; token: string; clientId: string };
    let deviceGateProof: { id: string; token: string; clientId: string };
    let deviceLateExit: { id: string; token: string; clientId: string };
    let deviceCorrectedExit: { id: string; token: string; clientId: string };
    let deviceLateStart: { id: string; token: string; clientId: string };
    let deviceEntryBlocksExit: { id: string; token: string; clientId: string };
    let corralonId: string;
    let tripCounter = 500;
    let ipCounter = 1;

    const supervisorCookies = () => ({ [SESSION_COOKIE_NAME]: supervisor.cookie });
    const mobileHeaders = (token: string, extra: Record<string, string> = {}) => ({
      ...MOBILE_HEADERS,
      authorization: `Bearer ${token}`,
      ...extra,
    });

    async function insertUnit(code: string): Promise<string> {
      const result = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate, created_by) VALUES ($1, $2, $3) RETURNING id`,
        [code, `S5-${code.slice(-2)}`, supervisor.userId],
      );
      return result.rows[0]!.id;
    }

    async function insertTrip(options: {
      unitId: string;
      operatorId?: string;
      status: string;
      plannedDepartureAt?: string;
      plannedReturnAt?: string | null;
      startedAt?: string | null;
      closedAt?: string | null;
      cancelledAt?: string | null;
      route?: boolean;
    }): Promise<string> {
      const tripNumber = tripCounter++;
      const dep = options.plannedDepartureAt ?? '2026-12-25T10:00:00.000Z';
      const ret = options.plannedReturnAt === undefined ? '2026-12-25T13:00:00.000Z' : options.plannedReturnAt;
      const started =
        options.startedAt !== undefined
          ? options.startedAt
          : options.status === 'en_curso' || options.status === 'cerrado'
            ? dep
            : null;
      const closed =
        options.closedAt !== undefined
          ? options.closedAt
          : options.status === 'cerrado'
            ? '2026-12-25T12:45:00.000Z'
            : null;
      const cancelled =
        options.cancelledAt !== undefined
          ? options.cancelledAt
          : options.status === 'cancelado'
            ? '2026-12-25T11:10:00.000Z'
            : null;
      const result = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, started_by, start_source,
           closed_at, closed_by, close_source, cancelled_at, cancelled_by, cancel_reason,
           created_by
         ) VALUES (
           DATE '2026-12-25', $1, $2, $3, $4,
           $5, $6, $7, $8, $9,
           $10, $11, $12, $13, $14, $15,
           $16
         ) RETURNING id`,
        [
          tripNumber,
          options.unitId,
          options.operatorId ?? operatorA,
          options.status,
          dep,
          ret,
          started,
          started === null ? null : supervisor.userId,
          started === null ? null : 'manual',
          closed,
          closed === null ? null : supervisor.userId,
          closed === null ? null : 'manual',
          cancelled,
          cancelled === null ? null : supervisor.userId,
          cancelled === null ? null : 'cancelado en prueba',
          supervisor.userId,
        ],
      );
      const tripId = result.rows[0]!.id;
      if (options.route !== false) {
        await pool.query(
          `INSERT INTO trip_planned_routes (
             trip_id, version, is_current, order_mode, osrm_service, geometry, legs,
             total_duration_seconds, total_distance_meters, service_seconds, computed_at
           ) VALUES ($1, 1, true, 'propuesto', 'trip', $2::jsonb, '[]'::jsonb, 3600, 25000, 0, $3)`,
          [
            tripId,
            JSON.stringify([
              { lat: 21.10421, lng: -101.62184 },
              { lat: 21.11, lng: -101.63 },
            ]),
            dep,
          ],
        );
      }
      return tripId;
    }

    async function pairDevice(tripId: string, alias: string) {
      const created = await app.inject({
        method: 'POST',
        url: '/api/v1/mobile-devices',
        cookies: supervisorCookies(),
        payload: { tripId, alias },
      });
      expect(created.statusCode, JSON.stringify(created.json())).toBe(201);
      const body = created.json();
      const clientId = crypto.randomUUID();
      const ip = `10.50.${Math.floor(ipCounter / 200) + 1}.${(ipCounter++ % 200) + 1}`;
      const redeemed = await app.inject({
        method: 'POST',
        url: '/api/v1/mobile/pairing/redeem',
        headers: MOBILE_HEADERS,
        remoteAddress: ip,
        payload: {
          code: body.pairingCode.code,
          clientId,
          deviceModel: 'Pixel 8',
          osVersion: 'Android 15',
        },
      });
      expect(redeemed.statusCode, JSON.stringify(redeemed.json())).toBe(200);
      return {
        id: body.device.id as string,
        token: redeemed.json().credential as string,
        clientId,
      };
    }

    async function sync(token: string, body: Record<string, unknown>, extraHeaders = {}) {
      return app.inject({
        method: 'POST',
        url: '/api/v1/mobile/sync',
        headers: mobileHeaders(token, extraHeaders),
        payload: body,
      });
    }

    async function currentCounts() {
      const result = await pool.query<{
        telemetry: string;
        geofence_events: string;
        trip_verdicts: string;
      }>(
        `SELECT
           (SELECT count(*) FROM telemetry_points)::text AS telemetry,
           (SELECT count(*) FROM geofence_events)::text AS geofence_events,
           (SELECT count(*) FROM trip_verdicts)::text AS trip_verdicts`,
      );
      return result.rows[0]!;
    }

    beforeAll(async () => {
      env = await createIntegrationEnvironment({ mobileNow: () => currentNow });
      pool = env.pool;
      app = env.app;

      corralonId = await ensureCorralon(pool, {
        name: 'Corralón S5',
        lat: 21.10421,
        lng: -101.62184,
        radiusM: 200,
      });
      await ensureCompanyCenter(pool, { lat: 21.10421, lng: -101.62184 });

      supervisor = await createSessionUser(pool, {
        username: 's.s5',
        fullName: 'Supervisora S5',
        role: 'supervisor',
        password: 'S5Password123!',
      });
      dueno = await createSessionUser(pool, {
        username: 'd.s5',
        fullName: 'Dueño S5',
        role: 'dueno',
        password: 'S5Password123!',
      });
      vendedor = await createSessionUser(pool, {
        username: 'v.s5',
        fullName: 'Vendedor S5',
        role: 'vendedor',
        password: 'S5Password123!',
      });
      administrador = await createSessionUser(pool, {
        username: 'a.s5',
        fullName: 'Administrador S5',
        role: 'administrador',
        password: 'S5Password123!',
      });

      const operator = async (fullName: string) => {
        const result = await pool.query<{ id: string }>(
          `INSERT INTO operators (full_name, created_by) VALUES ($1, $2) RETURNING id`,
          [fullName, supervisor.userId],
        );
        return result.rows[0]!.id;
      };
      operatorA = await operator('Luis S5');
      operatorB = await operator('Carlos S5');
      operatorC = await operator('María S5');
      operatorD = await operator('Pedro S5 Libre');
      const assistant = async (fullName: string, active = true) => {
        const result = await pool.query<{ id: string }>(
          `INSERT INTO assistants (full_name, is_active, created_by)
           VALUES ($1, $2, $3) RETURNING id`,
          [fullName, active, supervisor.userId],
        );
        return result.rows[0]!.id;
      };
      assistant1 = await assistant('Juan S5');
      assistant2 = await assistant('Ana S5');
      assistantInactive = await assistant('Pedro S5 Inactivo', false);

      unitAccepted = await insertUnit('US5-01');
      unitOther = await insertUnit('US5-02');
      unitNoGate = await insertUnit('US5-03');
      unitGate = await insertUnit('US5-04');
      unitClosedAfter = await insertUnit('US5-05');
      unitCancelAfter = await insertUnit('US5-06');
      unitAssigned = await insertUnit('US5-07');
      unitNoCorral = await insertUnit('US5-08');
      unitConcurrent = await insertUnit('US5-09');
      unitSameId = await insertUnit('US5-10');
      unitOutside = await insertUnit('US5-18');
      unitNoStart = await insertUnit('US5-21');
      unitNoExit = await insertUnit('US5-22');
      unitUnanchored = await insertUnit('US5-23');
      unitGateProof = await insertUnit('US5-24');
      unitLateExit = await insertUnit('US5-28');
      unitCorrectedExit = await insertUnit('US5-29');
      unitLateStart = await insertUnit('US5-30');
      unitEntryBlocksExit = await insertUnit('US5-31');
      unitCrewClosed = await insertUnit('US5-11');
      unitCrewOpenVerdict = await insertUnit('US5-12');
      unitCrewFrozen = await insertUnit('US5-13');
      unitCrewCancelled = await insertUnit('US5-14');
      unitCrewEnCurso = await insertUnit('US5-15');
      unitBusyOther = await insertUnit('US5-16');
      unitCrewAssigned = await insertUnit('US5-17');

      tripAccepted = await insertTrip({ unitId: unitAccepted, status: 'en_curso' });
      tripOther = await insertTrip({ unitId: unitOther, status: 'en_curso' });
      tripNoGate = await insertTrip({
        unitId: unitNoGate,
        status: 'en_curso',
        plannedReturnAt: null,
      });
      tripGate = await insertTrip({ unitId: unitGate, status: 'en_curso' });
      tripClosedAfter = await insertTrip({ unitId: unitClosedAfter, status: 'en_curso' });
      tripCancelAfter = await insertTrip({ unitId: unitCancelAfter, status: 'en_curso' });
      tripAssigned = await insertTrip({
        unitId: unitAssigned,
        status: 'asignado',
        startedAt: null,
      });
      tripNoCorral = await insertTrip({ unitId: unitNoCorral, status: 'en_curso' });
      tripConcurrent = await insertTrip({ unitId: unitConcurrent, status: 'en_curso' });
      tripSameId = await insertTrip({ unitId: unitSameId, status: 'en_curso' });
      tripOutside = await insertTrip({ unitId: unitOutside, status: 'en_curso' });
      tripNoStart = await insertTrip({
        unitId: unitNoStart,
        status: 'en_curso',
        startedAt: null,
      });
      tripNoExit = await insertTrip({ unitId: unitNoExit, status: 'en_curso' });
      tripUnanchored = await insertTrip({
        unitId: unitUnanchored,
        status: 'en_curso',
        startedAt: '2026-12-25T11:54:00.000Z',
      });
      tripGateProof = await insertTrip({
        unitId: unitGateProof,
        status: 'en_curso',
        plannedReturnAt: '2026-12-25T12:26:00.000Z',
      });
      tripLateExit = await insertTrip({ unitId: unitLateExit, status: 'en_curso' });
      tripCorrectedExit = await insertTrip({ unitId: unitCorrectedExit, status: 'en_curso' });
      tripLateStart = await insertTrip({
        unitId: unitLateStart,
        status: 'en_curso',
        startedAt: '2026-12-25T11:30:00.000Z',
      });
      tripEntryBlocksExit = await insertTrip({
        unitId: unitEntryBlocksExit,
        status: 'en_curso',
        startedAt: '2026-12-25T11:30:00.000Z',
      });

      tripCrewClosedNoVerdict = await insertTrip({
        unitId: unitCrewClosed,
        status: 'cerrado',
        plannedDepartureAt: '2026-12-25T09:00:00.000Z',
        plannedReturnAt: '2026-12-25T11:00:00.000Z',
        startedAt: '2026-12-25T09:00:00.000Z',
        closedAt: '2026-12-25T10:50:00.000Z',
      });
      tripCrewClosedOpenVerdict = await insertTrip({
        unitId: unitCrewOpenVerdict,
        status: 'cerrado',
        plannedDepartureAt: '2026-12-25T09:00:00.000Z',
        plannedReturnAt: '2026-12-25T11:00:00.000Z',
        startedAt: '2026-12-25T09:00:00.000Z',
        closedAt: '2026-12-25T10:50:00.000Z',
      });
      tripCrewClosedFrozen = await insertTrip({
        unitId: unitCrewFrozen,
        status: 'cerrado',
        plannedDepartureAt: '2026-12-25T09:00:00.000Z',
        plannedReturnAt: '2026-12-25T11:00:00.000Z',
        startedAt: '2026-12-25T09:00:00.000Z',
        closedAt: '2026-12-25T10:50:00.000Z',
      });
      tripCrewCancelled = await insertTrip({
        unitId: unitCrewCancelled,
        status: 'cancelado',
        startedAt: null,
      });
      tripCrewEnCurso = await insertTrip({ unitId: unitCrewEnCurso, status: 'en_curso' });
      tripBusyOther = await insertTrip({
        unitId: unitBusyOther,
        operatorId: operatorB,
        status: 'en_curso',
      });
      tripCrewAssigned = await insertTrip({
        unitId: unitCrewAssigned,
        status: 'asignado',
        startedAt: null,
      });

      await pool.query(
        `INSERT INTO trip_verdicts (
           trip_id, verdict, coverage_ratio, threshold, rule_version, frozen_at
         ) VALUES
           ($1, 'incompleto', 0.7000, 0.8000, 1, NULL),
           ($2, 'completo', 0.9500, 0.8000, 1, now())`,
        [tripCrewClosedOpenVerdict, tripCrewClosedFrozen],
      );

      await pool.query(
        `INSERT INTO trip_assistants (trip_id, assistant_id, position)
         VALUES ($1, $2, 1)`,
        [tripCrewClosedNoVerdict, assistant1],
      );

      deviceAccepted = await pairDevice(tripAccepted, 'Teléfono S5 Aceptada');
      deviceOther = await pairDevice(tripOther, 'Teléfono S5 Otro');
      deviceNoGate = await pairDevice(tripNoGate, 'Teléfono S5 Sin Compuerta');
      deviceGate = await pairDevice(tripGate, 'Teléfono S5 Compuerta');
      deviceClosedAfter = await pairDevice(tripClosedAfter, 'Teléfono S5 Cerrado Después');
      deviceCancelAfter = await pairDevice(tripCancelAfter, 'Teléfono S5 Cancelado Después');
      deviceAssigned = await pairDevice(tripAssigned, 'Teléfono S5 Asignado');
      deviceNoCorral = await pairDevice(tripNoCorral, 'Teléfono S5 Sin Corralón');
      deviceConcurrent = await pairDevice(tripConcurrent, 'Teléfono S5 Concurrente');
      deviceSameId = await pairDevice(tripSameId, 'Teléfono S5 Mismo ID');
      deviceOutside = await pairDevice(tripOutside, 'Teléfono S5 Fuera de Radio');
      deviceNoStart = await pairDevice(tripNoStart, 'Teléfono S5 Sin Arranque');
      deviceNoExit = await pairDevice(tripNoExit, 'Teléfono S5 Sin Salida');
      deviceUnanchored = await pairDevice(tripUnanchored, 'Teléfono S5 Sin Anclaje');
      deviceGateProof = await pairDevice(tripGateProof, 'Teléfono S5 Prueba en Compuerta');
      deviceLateExit = await pairDevice(tripLateExit, 'Teléfono S5 Salida Tardía');
      deviceCorrectedExit = await pairDevice(tripCorrectedExit, 'Teléfono S5 Salida Corregida');
      deviceLateStart = await pairDevice(tripLateStart, 'Teléfono S5 Arranque Tardío');
      deviceEntryBlocksExit = await pairDevice(
        tripEntryBlocksExit,
        'Teléfono S5 Entrada Intermedia',
      );

      await pool.query(
        `UPDATE trips
            SET status = 'cerrado', started_at = '2026-12-25T10:00:00.000Z',
                closed_at = '2026-12-25T11:50:00.000Z', closed_by = $2,
                close_source = 'manual'
          WHERE id = $1`,
        [tripClosedAfter, supervisor.userId],
      );
      await pool.query(
        `UPDATE trips
            SET status = 'cancelado', started_at = '2026-12-25T10:00:00.000Z',
                cancelled_at = '2026-12-25T11:10:00.000Z', cancelled_by = $2,
                cancel_reason = 'Cancelado tras encolar'
          WHERE id = $1`,
        [tripCancelAfter, supervisor.userId],
      );

      // Puntos de telemetría preferida dentro del corralón para las ventanas
      // de prueba. Los viajes de otro estado no necesitan prueba.
      await insertPoint(pool, {
        unitId: unitAccepted,
        at: new Date('2026-12-25T11:55:00.000Z'),
        lat: 21.10421,
        lng: -101.62184,
      });
      await insertPoint(pool, {
        unitId: unitNoGate,
        at: new Date('2026-12-25T11:55:00.000Z'),
        lat: 21.10421,
        lng: -101.62184,
      });
      await insertPoint(pool, {
        unitId: unitGate,
        at: new Date('2026-12-25T12:29:00.000Z'),
        lat: 21.10421,
        lng: -101.62184,
      });
      await insertPoint(pool, {
        unitId: unitNoCorral,
        at: new Date('2026-12-25T11:55:00.000Z'),
        lat: 21.10421,
        lng: -101.62184,
      });
      await insertPoint(pool, {
        unitId: unitConcurrent,
        at: new Date('2026-12-25T11:55:00.000Z'),
        lat: 21.10421,
        lng: -101.62184,
      });
      await insertPoint(pool, {
        unitId: unitSameId,
        at: new Date('2026-12-25T11:55:00.000Z'),
        lat: 21.10421,
        lng: -101.62184,
      });
      await insertPoint(pool, {
        unitId: unitNoStart,
        at: new Date('2026-12-25T11:55:00.000Z'),
        lat: 21.10421,
        lng: -101.62184,
      });
      await insertPoint(pool, {
        unitId: unitNoExit,
        at: new Date('2026-12-25T11:55:00.000Z'),
        lat: 21.10421,
        lng: -101.62184,
      });
      // Punto dentro de la ventana de captura, pero antes de started_at - 1 s.
      await insertPoint(pool, {
        unitId: unitUnanchored,
        at: new Date('2026-12-25T11:51:00.000Z'),
        lat: 21.10421,
        lng: -101.62184,
      });
      // Punto preferido justo en la compuerta (11:56): no cuenta por ser estricto.
      await insertPoint(pool, {
        unitId: unitGateProof,
        at: new Date('2026-12-25T11:56:00.000Z'),
        lat: 21.10421,
        lng: -101.62184,
      });
      for (const unitId of [
        unitLateExit,
        unitCorrectedExit,
        unitLateStart,
        unitEntryBlocksExit,
      ]) {
        await insertPoint(pool, {
          unitId,
          at: new Date('2026-12-25T11:55:00.000Z'),
          lat: 21.10421,
          lng: -101.62184,
        });
      }

      // Salidas del corralón de los viajes que sí deben probar regreso. Los
      // viajes sin salida (tripNoExit) y sin started_at no reciben evento.
      for (const [unitId, tripId] of [
        [unitAccepted, tripAccepted],
        [unitNoGate, tripNoGate],
        [unitGate, tripGate],
        [unitNoCorral, tripNoCorral],
        [unitConcurrent, tripConcurrent],
        [unitSameId, tripSameId],
        [unitOutside, tripOutside],
        [unitGateProof, tripGateProof],
      ] as const) {
        await addCorralonExit(
          pool,
          corralonId,
          unitId,
          tripId,
          new Date('2026-12-25T10:05:00.000Z'),
        );
      }
      await addCorralonExit(
        pool,
        corralonId,
        unitUnanchored,
        tripUnanchored,
        new Date('2026-12-25T11:54:30.000Z'),
      );
      // Salida posterior a la captura corregida (11:55): el predicado con
      // notAfter=capturedAtCorregido debe rechazarla.
      await addCorralonExit(
        pool,
        corralonId,
        unitLateExit,
        tripLateExit,
        new Date('2026-12-25T11:58:00.000Z'),
      );
      // Salida entre la captura cruda (11:40) y la corregida (11:55): debe contar.
      await addCorralonExit(
        pool,
        corralonId,
        unitCorrectedExit,
        tripCorrectedExit,
        new Date('2026-12-25T11:50:00.000Z'),
      );
      // Arranque manual tardío (11:30): la salida previa de las 10:05 abre una
      // ausencia vigente válida si no hay entrada intermedia.
      await addCorralonExit(
        pool,
        corralonId,
        unitLateStart,
        tripLateStart,
        new Date('2026-12-25T10:05:00.000Z'),
      );
      await addCorralonExit(
        pool,
        corralonId,
        unitEntryBlocksExit,
        tripEntryBlocksExit,
        new Date('2026-12-25T10:05:00.000Z'),
      );
      await addCorralonEntry(
        pool,
        corralonId,
        unitEntryBlocksExit,
        tripEntryBlocksExit,
        new Date('2026-12-25T11:32:00.000Z'),
      );

      // Evidencia previa del viaje cerrado sin veredicto: debe quedar intacta
      // al corregir la tripulación y leer al operador vigente.
      const customer = await pool.query<{ id: string }>(
        `INSERT INTO customers (name, normalized_name, phone, created_by)
         VALUES ('Cliente S5', 'cliente s5', '5550000000', $1) RETURNING id`,
        [supervisor.userId],
      );
      const deliveryPoint = await pool.query<{ id: string }>(
        `INSERT INTO delivery_points (
           customer_id, address_text, lat, lng, last_verified_at, created_by, updated_by
         ) VALUES ($1, 'Calle S5 100', 21.11, -101.63, now(), $2, $2) RETURNING id`,
        [customer.rows[0]!.id, supervisor.userId],
      );
      const validation = await pool.query<{ id: string }>(
        `INSERT INTO osrm_validations (
           requested_by, origin_lat, origin_lng, dest_lat, dest_lng, outcome,
           eta_seconds, distance_meters, snap_distance_meters, http_status
         ) VALUES ($1, 21.10, -101.62, 21.11, -101.63, 'ruta_disponible', 1200, 15000, 20, 200)
         RETURNING id`,
        [supervisor.userId],
      );
      const order = await pool.query<{ id: string }>(
        `INSERT INTO orders (
           erp_folio, probable_delivery_date, customer_id, customer_name_snapshot,
           delivery_point_id, delivery_address_snapshot, delivery_references_snapshot,
           delivery_lat, delivery_lng, contact_phone, delivery_window_text,
           dist_center_lat, dist_center_lng, initial_eta_seconds, initial_distance_meters,
           osrm_snap_distance_meters, osrm_validation_id, status, created_by
         ) VALUES (
           'ERP-S5-001', DATE '2026-12-25', $1, 'Cliente S5',
           $2, 'Calle S5 100', 'Portón azul',
           21.11, -101.63, '5550000000', '09:00 a 14:00',
           21.10, -101.62, 1200, 15000,
           20, $3, 'asignado', $4
         ) RETURNING id`,
        [
          customer.rows[0]!.id,
          deliveryPoint.rows[0]!.id,
          validation.rows[0]!.id,
          supervisor.userId,
        ],
      );
      orderEvidence = order.rows[0]!.id;
      const stop = await pool.query<{ id: string }>(
        `INSERT INTO trip_stops (trip_id, sequence, stop_type, label, lat, lng)
         VALUES ($1, 1, 'entrega', 'Cliente S5', 21.11, -101.63) RETURNING id`,
        [tripCrewClosedNoVerdict],
      );
      stopEvidence = stop.rows[0]!.id;
      await pool.query(
        `INSERT INTO trip_stop_orders (trip_stop_id, order_id) VALUES ($1, $2)`,
        [stopEvidence, orderEvidence],
      );
      const digest = crypto.createHash('sha256').update('s5-signature').digest();
      await pool.query(
        `INSERT INTO delivery_signatures (
           id, mobile_device_id, view_box_width, view_box_height, strokes,
           stroke_count, point_count, sha256, byte_size, received_at,
           device_captured_at, clock_offset_ms, captured_at
         ) VALUES (
           $1, $2, 1000, 400, $3::jsonb, 1, 2, $4, 12, $5, $6, 1800000, $7
         )`,
        [
          UUID7.signature,
          deviceAccepted.id,
          JSON.stringify([[[10, 20], [30, 40]]]),
          digest,
          new Date('2026-12-25T10:40:00.000Z'),
          new Date('2026-12-25T10:10:00.000Z'),
          new Date('2026-12-25T10:40:00.000Z'),
        ],
      );
      await pool.query(
        `INSERT INTO delivery_events (
           id, order_id, trip_id, trip_stop_id, channel, evidence_type,
           occurred_at, device_occurred_at, clock_offset_ms, received_at,
           recipient_name, recipient_role, recipient_note, missing_items_note,
           counter_observation, signature_id, photo_id, mobile_device_id, recorded_by_user_id
         ) VALUES (
           $1, $2, $3, $4, 'campo', 'firma',
           $5, $6, 1800000, $7,
           'Ana Torres', 'Encargada de obra', NULL, 'Faltó 1 bulto de cemento',
           NULL, $8, NULL, $9, NULL
         )`,
        [
          UUID7.event,
          orderEvidence,
          tripCrewClosedNoVerdict,
          stopEvidence,
          new Date('2026-12-25T10:40:00.000Z'),
          new Date('2026-12-25T10:10:00.000Z'),
          new Date('2026-12-25T10:40:00.000Z'),
          UUID7.signature,
          deviceAccepted.id,
        ],
      );

      const route = await pool.query(
        `SELECT id, version, is_current, order_mode, osrm_service, geometry, legs,
                total_duration_seconds, total_distance_meters, service_seconds, computed_by, computed_at
           FROM trip_planned_routes WHERE trip_id = $1 ORDER BY version`,
        [tripCrewClosedNoVerdict],
      );
      const event = await pool.query(
        `SELECT * FROM delivery_events WHERE id = $1`,
        [UUID7.event],
      );
      const signature = await pool.query(
        `SELECT * FROM delivery_signatures WHERE id = $1`,
        [UUID7.signature],
      );
      const stopRows = await pool.query(
        `SELECT * FROM trip_stops WHERE trip_id = $1 ORDER BY sequence`,
        [tripCrewClosedNoVerdict],
      );
      const orderRows = await pool.query(
        `SELECT o.* FROM orders o JOIN trip_stop_orders tso ON tso.order_id = o.id
          WHERE tso.trip_stop_id = $1 ORDER BY o.id`,
        [stopEvidence],
      );
      const tripHours = await pool.query(
        `SELECT planned_departure_at, planned_return_at, started_at, closed_at
           FROM trips WHERE id = $1`,
        [tripCrewClosedNoVerdict],
      );
      evidenceRouteSnapshot = route.rows;
      evidenceEventSnapshot = event.rows;
      evidenceSignatureSnapshot = signature.rows;
      stopSnapshot = stopRows.rows;
      orderSnapshot = orderRows.rows;
      tripHoursSnapshot = tripHours.rows;
    }, 120_000);

    afterAll(async () => {
      await env?.close();
    }, 30_000);

    it('validates close signal batches, version gate, roles and revoked devices without mutating telemetry', async () => {
      currentNow = new Date('2026-12-25T12:00:00.000Z');
      const before = await currentCounts();

      const invalid = await sync(deviceAccepted.token, {
        deviceNow: '2026-12-25T11:45:00.000Z',
        queue: queue(),
        closeSignals: [{ id: UUID4, tripId: tripAccepted, capturedAt: '2026-12-25T11:40:00.000Z' }],
      });
      expect(invalid.statusCode).toBe(400);
      expect(invalid.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);
      expect(invalid.json().fields).toHaveProperty('closeSignals.0.id');

      const tooMany = await sync(deviceAccepted.token, {
        deviceNow: '2026-12-25T11:45:00.000Z',
        queue: queue(),
        closeSignals: Array.from({ length: 6 }, (_, index) =>
          closeSignal(
            `01950000-0000-7000-8000-${String(600000 + index).padStart(12, '0')}`,
            tripAccepted,
          ),
        ),
      });
      expect(tooMany.statusCode).toBe(400);

      const oldApp = await sync(
        deviceAccepted.token,
        { deviceNow: '2026-12-25T11:45:00.000Z', queue: queue() },
        { 'x-gk-app-version': '0.9.0', 'x-gk-app-build': '1' },
      );
      expect(oldApp.statusCode).toBe(426);
      expect(oldApp.json().code).toBe(ERROR_CODES.APP_UPDATE_REQUIRED);

      for (const cookie of [supervisor.cookie, dueno.cookie, vendedor.cookie, administrador.cookie]) {
        const cookieOnMobile = await app.inject({
          method: 'POST',
          url: '/api/v1/mobile/sync',
          cookies: { [SESSION_COOKIE_NAME]: cookie },
          headers: MOBILE_HEADERS,
          payload: { deviceNow: '2026-12-25T11:45:00.000Z', queue: queue() },
        });
        expect(cookieOnMobile.statusCode).toBe(401);
      }

      await app.inject({
        method: 'POST',
        url: `/api/v1/mobile-devices/${deviceOther.id}/revoke`,
        cookies: supervisorCookies(),
      });
      const revoked = await sync(deviceOther.token, {
        deviceNow: '2026-12-25T11:45:00.000Z',
        queue: queue(),
      });
      expect(revoked.statusCode).toBe(401);
      expect(revoked.json().code).toBe(ERROR_CODES.MOBILE_DEVICE_REVOKED);
      // Re-vincular el otro teléfono no es posible en la prueba; se deja el
      // dispositivo revocado para el resto de casos y se usa deviceAccepted
      // como teléfono "ajeno" en el conflicto de id.
      const after = await currentCounts();
      expect(after).toEqual(before);
    });

    it('accepts a signal before the gate, opens or maintains cierre_sugerido, audits raw+offset, dedupes retries and never closes the trip', async () => {
      currentNow = new Date('2026-12-25T12:00:00.000Z');
      const before = await currentCounts();
      const tripsBefore = await pool.query(
        `SELECT id, status, closed_at, closed_by, close_source FROM trips ORDER BY id`,
      );
      const verdictsBefore = await pool.query(`SELECT * FROM trip_verdicts ORDER BY trip_id`);

      const acceptedResponse = await sync(deviceAccepted.token, {
        deviceNow: '2026-12-25T11:45:00.000Z', // offset +15 min
        queue: queue(),
        closeSignals: [closeSignal(UUID7.accepted, tripAccepted, '2026-12-25T11:40:00.000Z')],
      });
      expect(acceptedResponse.statusCode, JSON.stringify(acceptedResponse.json())).toBe(200);
      const accepted = resultFor(acceptedResponse, UUID7.accepted);
      expect(accepted).toMatchObject({
        id: UUID7.accepted,
        status: 'aceptada',
        duplicate: false,
        reasonCode: 'corralon_probado_antes_de_compuerta',
        alertOpened: true,
        capturedAt: '2026-12-25T11:55:00.000Z',
        deviceCapturedAt: '2026-12-25T11:40:00.000Z',
        clockOffsetMs: 900_000,
      });
      expect(accepted.alertId).toBeTruthy();

      const alert = await pool.query<{
        id: string;
        type: string;
        status: string;
        unit_id: string;
        trip_id: string;
        origin_time: Date;
        dedupe_key: string;
        detail: Record<string, unknown>;
      }>(
        `SELECT id, type, status, unit_id, trip_id, origin_time, dedupe_key, detail
           FROM alerts WHERE id = $1`,
        [accepted.alertId],
      );
      expect(alert.rows[0]).toMatchObject({
        type: 'cierre_sugerido',
        status: 'activa',
        unit_id: unitAccepted,
        trip_id: tripAccepted,
        dedupe_key: `cierre_sugerido:${tripAccepted}`,
      });
      expect(new Date(alert.rows[0]!.origin_time).toISOString()).toBe('2026-12-25T11:55:00.000Z');
      const acceptedExit = await pool.query<{ id: string }>(
        `SELECT id
           FROM geofence_events
          WHERE unit_id = $1
            AND geofence_kind = 'corralon'
            AND event = 'salida'
          ORDER BY origin_time DESC
          LIMIT 1`,
        [unitAccepted],
      );
      expect(alert.rows[0]!.detail).toMatchObject({
        source: 'senal_operador',
        signalId: UUID7.accepted,
        mobileDeviceId: deviceAccepted.id,
        deviceAlias: 'Teléfono S5 Aceptada',
        capturedAt: '2026-12-25T11:55:00.000Z',
        deviceCapturedAt: '2026-12-25T11:40:00.000Z',
        clockOffsetMs: 900_000,
        receivedAt: '2026-12-25T12:00:00.000Z',
        plannedReturnAt: '2026-12-25T13:00:00.000Z',
        gateAt: '2026-12-25T12:30:00.000Z',
        startedAt: '2026-12-25T10:00:00.000Z',
        exitEvidenceId: acceptedExit.rows[0]!.id,
        exitEvidenceAt: '2026-12-25T10:05:00.000Z',
      });
      expect(typeof alert.rows[0]!.detail.evidencePointId).toBe('string');

      const stored = await pool.query<{
        outcome: string;
        reason_code: string;
        alert_id: string;
        alert_opened: boolean;
        captured_at: Date;
        device_captured_at: Date;
        clock_offset_ms: number;
        received_at: Date;
        unit_id: string;
      }>(
        `SELECT outcome, reason_code, alert_id, alert_opened, captured_at,
                device_captured_at, clock_offset_ms, received_at, unit_id
           FROM mobile_close_signals WHERE id = $1`,
        [UUID7.accepted],
      );
      expect(stored.rows[0]).toMatchObject({
        outcome: 'aceptada',
        reason_code: 'corralon_probado_antes_de_compuerta',
        alert_id: accepted.alertId,
        alert_opened: true,
        clock_offset_ms: 900_000,
        unit_id: unitAccepted,
      });
      expect(new Date(stored.rows[0]!.captured_at).toISOString()).toBe(
        '2026-12-25T11:55:00.000Z',
      );
      expect(new Date(stored.rows[0]!.device_captured_at).toISOString()).toBe(
        '2026-12-25T11:40:00.000Z',
      );
      expect(new Date(stored.rows[0]!.received_at).toISOString()).toBe(
        '2026-12-25T12:00:00.000Z',
      );

      // Reintento con el mismo id: devuelve el resultado guardado sin duplicar.
      const retryResponse = await sync(deviceAccepted.token, {
        deviceNow: '2026-12-25T11:45:00.000Z',
        queue: queue(),
        closeSignals: [closeSignal(UUID7.accepted, tripAccepted, '2026-12-25T11:40:00.000Z')],
      });
      const retry = resultFor(retryResponse, UUID7.accepted);
      expect(retry).toMatchObject({
        status: 'aceptada',
        duplicate: true,
        alertId: accepted.alertId,
        alertOpened: true,
        reasonCode: 'corralon_probado_antes_de_compuerta',
        capturedAt: '2026-12-25T11:55:00.000Z',
        deviceCapturedAt: '2026-12-25T11:40:00.000Z',
        clockOffsetMs: 900_000,
      });

      // Segunda señal distinta del mismo viaje mantiene la alerta activa.
      const maintainResponse = await sync(deviceAccepted.token, {
        deviceNow: '2026-12-25T12:00:00.000Z',
        queue: queue(),
        closeSignals: [closeSignal(UUID7.maintain, tripAccepted, '2026-12-25T12:00:00.000Z')],
      });
      const maintain = resultFor(maintainResponse, UUID7.maintain);
      expect(maintain).toMatchObject({
        status: 'aceptada',
        duplicate: false,
        alertId: accepted.alertId,
        alertOpened: false,
        capturedAt: '2026-12-25T12:00:00.000Z',
        deviceCapturedAt: '2026-12-25T12:00:00.000Z',
        clockOffsetMs: 0,
      });
      const activeAlerts = await pool.query(
        `SELECT id FROM alerts WHERE type = 'cierre_sugerido' AND trip_id = $1 AND status = 'activa'`,
        [tripAccepted],
      );
      expect(activeAlerts.rows).toHaveLength(1);

      // Futuro > serverNow + 300 s: error permanente, sin fila.
      const futureResponse = await sync(deviceAccepted.token, {
        deviceNow: '2026-12-25T11:45:00.000Z',
        queue: queue(),
        closeSignals: [closeSignal(UUID7.future, tripAccepted, '2026-12-25T11:51:00.000Z')],
      });
      const future = resultFor(futureResponse, UUID7.future);
      expect(future).toMatchObject({
        status: 'error',
        duplicate: false,
        code: ERROR_CODES.CLOSE_SIGNAL_TIME_IN_FUTURE,
        alertId: null,
        alertOpened: null,
      });
      expect(
        (await pool.query(`SELECT 1 FROM mobile_close_signals WHERE id = $1`, [UUID7.future]))
          .rows,
      ).toHaveLength(0);

      // Conflicto: el id ya pertenece a otro teléfono. deviceOther fue
      // revocado; se usa un teléfono con credencial activa (deviceNoGate) para
      // que el ítem llegue al procesamiento.
      const conflictResponse = await sync(deviceNoGate.token, {
        deviceNow: '2026-12-25T12:00:00.000Z',
        queue: queue(),
        closeSignals: [closeSignal(UUID7.accepted, tripAccepted, '2026-12-25T11:40:00.000Z')],
      });
      const conflict = resultFor(conflictResponse, UUID7.accepted);
      expect(conflict).toMatchObject({
        status: 'error',
        duplicate: false,
        code: ERROR_CODES.SYNC_ITEM_ID_CONFLICT,
      });

      const after = await currentCounts();
      expect(after).toEqual(before);
      const tripsAfter = await pool.query(
        `SELECT id, status, closed_at, closed_by, close_source FROM trips ORDER BY id`,
      );
      expect(tripsAfter.rows).toEqual(tripsBefore.rows);
      expect(
        (
          await pool.query(
            `SELECT status, closed_at, closed_by, close_source FROM trips WHERE id = $1`,
            [tripAccepted],
          )
        ).rows[0],
      ).toEqual({
        status: 'en_curso',
        closed_at: null,
        closed_by: null,
        close_source: null,
      });
      const verdictsAfter = await pool.query(`SELECT * FROM trip_verdicts ORDER BY trip_id`);
      expect(verdictsAfter.rows).toEqual(verdictsBefore.rows);

      // Triggers append-only de mobile_close_signals.
      const reject = async (sql: string) => {
        try {
          await pool.query(sql);
          return null;
        } catch (error) {
          return error as { code?: string };
        }
      };
      expect((await reject(`UPDATE mobile_close_signals SET outcome = 'no_procede'`))?.code).toBe(
        '23001',
      );
      expect((await reject(`DELETE FROM mobile_close_signals`))?.code).toBe('23001');
      expect((await reject(`TRUNCATE mobile_close_signals`))?.code).toBe('23001');
    });

    it('bounds exit evidence by corrected capture and reuses the E05 current-absence predicate', async () => {
      currentNow = new Date('2026-12-25T12:00:00.000Z');
      const syncSignal = async (token: string, signalId: string, tripId: string) =>
        sync(token, {
          deviceNow: '2026-12-25T11:45:00.000Z', // offset +15 min -> corregido 11:55
          queue: queue(),
          closeSignals: [closeSignal(signalId, tripId, '2026-12-25T11:40:00.000Z')],
        });

      // Salida a las 11:50: después de la captura cruda (11:40) y antes de la
      // corregida (11:55). Debe aceptarse y reportar esa evidencia.
      const correctedResponse = await syncSignal(
        deviceCorrectedExit.token,
        UUID7.correctedExit,
        tripCorrectedExit,
      );
      expect(correctedResponse.statusCode, JSON.stringify(correctedResponse.json())).toBe(200);
      const corrected = resultFor(correctedResponse, UUID7.correctedExit);
      expect(corrected).toMatchObject({
        status: 'aceptada',
        reasonCode: 'corralon_probado_antes_de_compuerta',
        alertOpened: true,
        capturedAt: '2026-12-25T11:55:00.000Z',
        deviceCapturedAt: '2026-12-25T11:40:00.000Z',
      });
      const correctedAlert = await pool.query<{ detail: Record<string, unknown> }>(
        `SELECT detail FROM alerts WHERE id = $1`,
        [corrected.alertId],
      );
      expect(correctedAlert.rows[0]!.detail).toMatchObject({
        startedAt: '2026-12-25T10:00:00.000Z',
        exitEvidenceAt: '2026-12-25T11:50:00.000Z',
      });

      // Arranque manual tardío (11:30) con salida previa (10:05) y sin entrada
      // intermedia: la ausencia vigente de E05 prueba el regreso.
      const lateStartResponse = await syncSignal(
        deviceLateStart.token,
        UUID7.lateStart,
        tripLateStart,
      );
      expect(lateStartResponse.statusCode, JSON.stringify(lateStartResponse.json())).toBe(200);
      const lateStart = resultFor(lateStartResponse, UUID7.lateStart);
      expect(lateStart).toMatchObject({
        status: 'aceptada',
        reasonCode: 'corralon_probado_antes_de_compuerta',
        alertOpened: true,
      });
      const lateStartAlert = await pool.query<{ detail: Record<string, unknown> }>(
        `SELECT detail FROM alerts WHERE id = $1`,
        [lateStart.alertId],
      );
      expect(lateStartAlert.rows[0]!.detail).toMatchObject({
        startedAt: '2026-12-25T11:30:00.000Z',
        exitEvidenceAt: '2026-12-25T10:05:00.000Z',
      });

      // Salida a las 11:58 (> captura corregida 11:55): el predicado con
      // notAfter=capturedAtCorregido no puede usarla.
      const lateExitResponse = await syncSignal(
        deviceLateExit.token,
        UUID7.lateExit,
        tripLateExit,
      );
      expect(lateExitResponse.statusCode).toBe(200);
      expect(resultFor(lateExitResponse, UUID7.lateExit)).toMatchObject({
        status: 'no_procede',
        reasonCode: 'sin_prueba_corralon',
        alertId: null,
        alertOpened: false,
      });

      // Entrada intermedia (11:32) invalida la ausencia previa (10:05).
      const entryBlocksResponse = await syncSignal(
        deviceEntryBlocksExit.token,
        UUID7.entryBlocksExit,
        tripEntryBlocksExit,
      );
      expect(entryBlocksResponse.statusCode).toBe(200);
      expect(resultFor(entryBlocksResponse, UUID7.entryBlocksExit)).toMatchObject({
        status: 'no_procede',
        reasonCode: 'sin_prueba_corralon',
        alertId: null,
        alertOpened: false,
      });

      const closedColumns = await pool.query(
        `SELECT id, status, closed_at, closed_by, close_source
           FROM trips
          WHERE id = ANY($1::uuid[])
          ORDER BY id`,
        [[tripCorrectedExit, tripLateStart, tripLateExit, tripEntryBlocksExit]],
      );
      for (const row of closedColumns.rows) {
        expect(row).toMatchObject({
          status: 'en_curso',
          closed_at: null,
          closed_by: null,
          close_source: null,
        });
      }
    });

    it('returns no_procede for each reason: status, publication, proof window/radius, gate and active corralon', async () => {
      currentNow = new Date('2026-12-25T12:00:00.000Z');
      const before = await currentCounts();

      const expectNoProceed = async (
        token: string,
        signalId: string,
        tripId: string,
        reasonCode: string,
        capturedAt = '2026-12-25T11:40:00.000Z',
        deviceNow = '2026-12-25T11:45:00.000Z',
      ) => {
        const response = await sync(token, {
          deviceNow,
          queue: queue(),
          closeSignals: [closeSignal(signalId, tripId, capturedAt)],
        });
        expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
        const result = resultFor(response, signalId);
        expect(result).toMatchObject({
          status: 'no_procede',
          duplicate: false,
          reasonCode,
          alertId: null,
          alertOpened: false,
        });
        expect(result.message.toLowerCase()).not.toContain('viaje cerrado');
        return result;
      };

      // Viajes que salieron en_curso y se cerraron/cancelaron después de encolar.
      await expectNoProceed(
        deviceClosedAfter.token,
        UUID7.closed,
        tripClosedAfter,
        'trip_no_en_curso',
      );
      await expectNoProceed(
        deviceCancelAfter.token,
        UUID7.cancelled,
        tripCancelAfter,
        'trip_no_en_curso',
      );
      await expectNoProceed(
        deviceAssigned.token,
        UUID7.assigned,
        tripAssigned,
        'trip_no_en_curso',
      );

      // Viaje en_curso pero no publicado en el teléfono de la credencial.
      await expectNoProceed(
        deviceAccepted.token,
        UUID7.unpublished,
        tripOther,
        'trip_no_publicado',
      );

      // Sin punto preferido en la ventana de prueba.
      await expectNoProceed(
        deviceAccepted.token,
        UUID7.noProofWindow,
        tripAccepted,
        'sin_prueba_corralon',
        '2026-12-25T11:48:00.000Z', // corregido 12:03, ventana [11:58, 12:05]
      );

      // Punto preferido fuera del radio del corralón.
      await pool.query(
        `INSERT INTO telemetry_points (unit_id, source, origin_time, lat, lng, valid, content_hash)
         VALUES ($1, 'localizador', '2026-12-25T11:55:00.000Z', 21.30, -101.90, true,
                 sha256(convert_to($2, 'UTF8')))`,
        [unitOutside, `outside-radius:${crypto.randomUUID()}`],
      );
      const outsideId = UUID7.outsideRadius;
      const outsideResponse = await sync(deviceOutside.token, {
        deviceNow: '2026-12-25T11:45:00.000Z',
        queue: queue(),
        closeSignals: [closeSignal(outsideId, tripOutside, '2026-12-25T11:40:00.000Z')],
      });
      expect(resultFor(outsideResponse, outsideId)).toMatchObject({
        status: 'no_procede',
        reasonCode: 'sin_prueba_corralon',
        alertId: null,
        alertOpened: false,
      });

      // En o después de la compuerta: corregido 12:31, compuerta 12:30, con
      // prueba anclada a las 12:29 (antes de la compuerta).
      currentNow = new Date('2026-12-25T12:40:00.000Z');
      await expectNoProceed(
        deviceGate.token,
        UUID7.afterGate,
        tripGate,
        'en_o_despues_de_compuerta',
        '2026-12-25T12:16:00.000Z',
        '2026-12-25T12:25:00.000Z',
      );
      expect(
        (await pool.query(`SELECT 1 FROM alerts WHERE trip_id = $1`, [tripGate])).rows,
      ).toHaveLength(0);

      // gateAt null = antes de la compuerta, aceptada.
      currentNow = new Date('2026-12-25T12:00:00.000Z');
      const noGateResponse = await sync(deviceNoGate.token, {
        deviceNow: '2026-12-25T11:45:00.000Z',
        queue: queue(),
        closeSignals: [closeSignal(UUID7.noGate, tripNoGate, '2026-12-25T11:40:00.000Z')],
      });
      const noGate = resultFor(noGateResponse, UUID7.noGate);
      expect(noGate).toMatchObject({
        status: 'aceptada',
        alertOpened: true,
        reasonCode: 'corralon_probado_antes_de_compuerta',
      });

      // Sin corralón activo: sin_prueba_corralon.
      await pool.query(`UPDATE geofences SET is_active = false WHERE id = $1`, [corralonId]);
      try {
        await expectNoProceed(
          deviceNoCorral.token,
          UUID7.noCorralon,
          tripNoCorral,
          'sin_prueba_corralon',
        );
      } finally {
        await pool.query(`UPDATE geofences SET is_active = true WHERE id = $1`, [corralonId]);
      }

      // Las filas no_procede quedaron auditadas con crudo/offset/corregido.
      const noProceedRows = await pool.query<{
        outcome: string;
        reason_code: string;
        alert_id: string | null;
        alert_opened: boolean;
      }>(
        `SELECT outcome, reason_code, alert_id, alert_opened
           FROM mobile_close_signals
          WHERE id = ANY($1::uuid[])`,
        [[UUID7.closed, UUID7.unpublished, UUID7.afterGate, UUID7.noCorralon]],
      );
      expect(noProceedRows.rows).toHaveLength(4);
      for (const row of noProceedRows.rows) {
        expect(row.outcome).toBe('no_procede');
        expect(row.alert_id).toBeNull();
        expect(row.alert_opened).toBe(false);
      }

      // La señal no inserta telemetría ni geofence_events (el punto sembrado
      // arriba es el único cambio de telemetría hecho por la prueba).
      const after = await currentCounts();
      expect(Number(after.geofence_events)).toBe(Number(before.geofence_events));
      expect(Number(after.trip_verdicts)).toBe(Number(before.trip_verdicts));
      expect(Number(after.telemetry)).toBe(Number(before.telemetry) + 1);
    });

    it('rejects signals without started_at, exit evidence, anchored proof or proof before the gate with sin_prueba_corralon', async () => {
      currentNow = new Date('2026-12-25T12:00:00.000Z');
      const before = await currentCounts();
      const tripRowsBefore = await pool.query(
        `SELECT id, status, closed_at, closed_by, close_source FROM trips ORDER BY id`,
      );
      const beforeAlerts = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM alerts`,
      );

      const expectProofFailure = async (
        token: string,
        signalId: string,
        tripId: string,
        capturedAt = '2026-12-25T11:40:00.000Z',
        deviceNow = '2026-12-25T11:45:00.000Z',
      ) => {
        const response = await sync(token, {
          deviceNow,
          queue: queue(),
          closeSignals: [closeSignal(signalId, tripId, capturedAt)],
        });
        expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
        expect(resultFor(response, signalId)).toMatchObject({
          status: 'no_procede',
          duplicate: false,
          reasonCode: 'sin_prueba_corralon',
          alertId: null,
          alertOpened: false,
        });
      };

      await expectProofFailure(deviceNoStart.token, UUID7.noStart, tripNoStart);
      await expectProofFailure(deviceNoExit.token, UUID7.noExit, tripNoExit);
      await expectProofFailure(deviceUnanchored.token, UUID7.unanchored, tripUnanchored);
      await expectProofFailure(deviceGateProof.token, UUID7.gateProof, tripGateProof);

      // Corregido 12:35 (gate 12:30): la única prueba (12:29) queda fuera de
      // [capturedAt - 5 min, gateAt) y sin prueba prevalece sin_prueba_corralon.
      currentNow = new Date('2026-12-25T12:40:00.000Z');
      await expectProofFailure(
        deviceGate.token,
        UUID7.afterGateNoProof,
        tripGate,
        '2026-12-25T12:20:00.000Z',
        '2026-12-25T12:25:00.000Z',
      );

      expect(
        (await pool.query(`SELECT id, status, closed_at, closed_by, close_source FROM trips ORDER BY id`))
          .rows,
      ).toEqual(tripRowsBefore.rows);
      expect(
        (
          await pool.query<{ count: string }>(`SELECT count(*)::text AS count FROM alerts`)
        ).rows[0]!.count,
      ).toBe(beforeAlerts.rows[0]!.count);
      const after = await currentCounts();
      expect(after).toEqual(before);
    });

    it('handles concurrency: two signals open one alert and one id is processed once', async () => {
      currentNow = new Date('2026-12-25T12:00:00.000Z');
      const [firstResponse, secondResponse] = await Promise.all([
        sync(deviceConcurrent.token, {
          deviceNow: '2026-12-25T11:45:00.000Z',
          queue: queue(),
          closeSignals: [closeSignal(UUID7.concurrentA, tripConcurrent, '2026-12-25T11:40:00.000Z')],
        }),
        sync(deviceConcurrent.token, {
          deviceNow: '2026-12-25T11:45:00.000Z',
          queue: queue(),
          closeSignals: [closeSignal(UUID7.concurrentB, tripConcurrent, '2026-12-25T11:40:00.000Z')],
        }),
      ]);
      expect(firstResponse.statusCode).toBe(200);
      expect(secondResponse.statusCode).toBe(200);
      const first = resultFor(firstResponse, UUID7.concurrentA);
      const second = resultFor(secondResponse, UUID7.concurrentB);
      expect(first.status).toBe('aceptada');
      expect(second.status).toBe('aceptada');
      expect(first.alertId).toBe(second.alertId);
      expect([first.alertOpened, second.alertOpened].sort()).toEqual([false, true]);
      expect(
        (
          await pool.query(
            `SELECT id FROM alerts WHERE type = 'cierre_sugerido' AND trip_id = $1 AND status = 'activa'`,
            [tripConcurrent],
          )
        ).rows,
      ).toHaveLength(1);

      const [sameIdA, sameIdB] = await Promise.all([
        sync(deviceSameId.token, {
          deviceNow: '2026-12-25T11:45:00.000Z',
          queue: queue(),
          closeSignals: [closeSignal(UUID7.sameIdA, tripSameId, '2026-12-25T11:40:00.000Z')],
        }),
        sync(deviceSameId.token, {
          deviceNow: '2026-12-25T11:45:00.000Z',
          queue: queue(),
          closeSignals: [closeSignal(UUID7.sameIdA, tripSameId, '2026-12-25T11:40:00.000Z')],
        }),
      ]);
      expect(sameIdA.statusCode).toBe(200);
      expect(sameIdB.statusCode).toBe(200);
      const a = resultFor(sameIdA, UUID7.sameIdA);
      const b = resultFor(sameIdB, UUID7.sameIdA);
      expect(a.status).toBe('aceptada');
      expect(b.status).toBe('aceptada');
      expect([a.duplicate, b.duplicate].sort()).toEqual([false, true]);
      expect(a.alertId).toBe(b.alertId);
      expect(
        (
          await pool.query(
            `SELECT id FROM mobile_close_signals WHERE id = $1`,
            [UUID7.sameIdA],
          )
        ).rows,
      ).toHaveLength(1);
      void UUID7.sameIdB;
    });

    it('corrects crew of a closed trip without verdict with reason, ignores busy operator, keeps evidence intact and builds append-only history', async () => {
      currentNow = new Date('2026-12-25T12:00:00.000Z');
      const usersBefore = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM users`,
      );
      const patch = (payload: Record<string, unknown>, cookie = supervisor.cookie) =>
        app.inject({
          method: 'PATCH',
          url: `/api/v1/dispatch/trips/${tripCrewClosedNoVerdict}/crew`,
          cookies: { [SESSION_COOKIE_NAME]: cookie },
          payload,
        });

      // Para otros roles está prohibido.
      for (const cookie of [dueno.cookie, vendedor.cookie, administrador.cookie]) {
        const forbidden = await patch({ operatorId: operatorB, assistantIds: [] }, cookie);
        expect(forbidden.statusCode).toBe(403);
        expect(forbidden.json().code).toBe(ERROR_CODES.FORBIDDEN);
      }

      // Unit distinta siempre TRIP_UNIT_IMMUTABLE (devuelve la unidad actual).
      const unitMismatch = await patch({
        operatorId: operatorB,
        assistantIds: [assistant2],
        unitId: unitAccepted,
        reason: 'No debe cambiar unidad',
      });
      expect(unitMismatch.statusCode).toBe(409);
      expect(unitMismatch.json().code).toBe(ERROR_CODES.TRIP_UNIT_IMMUTABLE);
      expect(
        (
          await pool.query<{ unit_id: string }>(`SELECT unit_id FROM trips WHERE id = $1`, [
            tripCrewClosedNoVerdict,
          ])
        ).rows[0]!.unit_id,
      ).toBe(unitCrewClosed);

      // Razón demasiado larga y ayudante inactivo: rechazo de validación.
      const longReason = await patch({
        operatorId: operatorB,
        assistantIds: [],
        reason: 'x'.repeat(501),
      });
      expect(longReason.statusCode).toBe(400);
      expect(longReason.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);
      const inactiveAssistant = await patch({
        operatorId: operatorB,
        assistantIds: [assistantInactive],
      });
      expect(inactiveAssistant.statusCode).toBe(400);
      expect(inactiveAssistant.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);

      // operatorB está en otro viaje abierto (tripBusyOther): en cerrado NO
      // aplica TRIP_OPERATOR_BUSY.
      const firstCorrection = await patch({
        operatorId: operatorB,
        assistantIds: [assistant2],
        unitId: unitCrewClosed,
        reason: '  El operador real fue Carlos  ',
      });
      expect(firstCorrection.statusCode, JSON.stringify(firstCorrection.json())).toBe(200);
      const firstDetail = firstCorrection.json() as TripDetail;
      expect(firstDetail.crew.operator.id).toBe(operatorB);
      expect(firstDetail.crew.assistants.map((row) => row.assistantId)).toEqual([assistant2]);
      const firstEvent = firstDetail.auditEvents.find(
        (event) => event.eventType === 'crew_corrected',
      );
      expect(firstEvent).toMatchObject({
        authorId: supervisor.userId,
        payload: {
          tripNumber: expect.any(Number),
          unitCode: 'US5-11',
          previous: {
            operatorId: operatorA,
            operatorFullName: 'Luis S5',
            assistantIds: [assistant1],
            assistantNames: ['Juan S5'],
          },
          next: {
            operatorId: operatorB,
            operatorFullName: 'Carlos S5',
            assistantIds: [assistant2],
            assistantNames: ['Ana S5'],
          },
          reason: 'El operador real fue Carlos',
        },
      });
      expect(firstEvent?.createdAt).toBeTruthy();
      expect(firstDetail.trip.unit.id).toBe(unitCrewClosed);

      // Segunda corrección sin motivo: historial append-only con dos entradas.
      const secondCorrection = await patch({
        operatorId: operatorC,
        assistantIds: [],
      });
      expect(secondCorrection.statusCode, JSON.stringify(secondCorrection.json())).toBe(200);
      const secondDetail = secondCorrection.json() as TripDetail;
      expect(secondDetail.crew.operator.id).toBe(operatorC);
      expect(secondDetail.crew.assistants).toEqual([]);
      const crewEvents = secondDetail.auditEvents.filter(
        (event) => event.eventType === 'crew_corrected',
      );
      expect(crewEvents).toHaveLength(2);
      expect(crewEvents[1]!.payload).toMatchObject({
        previous: {
          operatorId: operatorB,
          operatorFullName: 'Carlos S5',
          assistantIds: [assistant2],
          assistantNames: ['Ana S5'],
        },
        next: {
          operatorId: operatorC,
          operatorFullName: 'María S5',
          assistantIds: [],
          assistantNames: [],
        },
        reason: null,
      });

      // Evidencia, firma, paradas, pedidos, ruta y horas del viaje intactos.
      expect(
        (
          await pool.query(
            `SELECT id, version, is_current, order_mode, osrm_service, geometry, legs,
                    total_duration_seconds, total_distance_meters, service_seconds, computed_by, computed_at
               FROM trip_planned_routes WHERE trip_id = $1 ORDER BY version`,
            [tripCrewClosedNoVerdict],
          )
        ).rows,
      ).toEqual(evidenceRouteSnapshot);
      expect(
        (await pool.query(`SELECT * FROM delivery_events WHERE id = $1`, [UUID7.event])).rows,
      ).toEqual(evidenceEventSnapshot);
      expect(
        (await pool.query(`SELECT * FROM delivery_signatures WHERE id = $1`, [UUID7.signature]))
          .rows,
      ).toEqual(evidenceSignatureSnapshot);
      expect(
        (
          await pool.query(
            `SELECT * FROM trip_stops WHERE trip_id = $1 ORDER BY sequence`,
            [tripCrewClosedNoVerdict],
          )
        ).rows,
      ).toEqual(stopSnapshot);
      expect(
        (
          await pool.query(
            `SELECT o.* FROM orders o JOIN trip_stop_orders tso ON tso.order_id = o.id
              WHERE tso.trip_stop_id = $1 ORDER BY o.id`,
            [stopEvidence],
          )
        ).rows,
      ).toEqual(orderSnapshot);
      expect(
        (
          await pool.query(
            `SELECT planned_departure_at, planned_return_at, started_at, closed_at
               FROM trips WHERE id = $1`,
            [tripCrewClosedNoVerdict],
          )
        ).rows,
      ).toEqual(tripHoursSnapshot);
      expect(
        (await pool.query(`SELECT 1 FROM trip_verdicts WHERE trip_id = $1`, [tripCrewClosedNoVerdict]))
          .rows,
      ).toHaveLength(0);
      expect((await currentCounts()).telemetry).toBeDefined();

      // Lectura de evidencia: operador vigente, historial y evidencia intacta.
      for (const cookie of [supervisor.cookie, dueno.cookie]) {
        const evidenceResponse = await app.inject({
          method: 'GET',
          url: `/api/v1/deliveries/evidence/trips/${tripCrewClosedNoVerdict}`,
          cookies: { [SESSION_COOKIE_NAME]: cookie },
        });
        expect(evidenceResponse.statusCode).toBe(200);
        const evidence = evidenceResponse.json() as EvidenceTripDetail;
        expect(evidence.crew.operator).toMatchObject({
          id: operatorC,
          fullName: 'María S5',
        });
        expect(evidence.crew.assistants).toEqual([]);
        expect(evidence.crewHistory).toHaveLength(2);
        expect(evidence.crewHistory[0]).toMatchObject({
          author: { id: supervisor.userId, fullName: 'Supervisora S5' },
          previous: {
            operatorId: operatorA,
            operatorFullName: 'Luis S5',
            assistantIds: [assistant1],
          },
          next: {
            operatorId: operatorB,
            operatorFullName: 'Carlos S5',
            assistantIds: [assistant2],
          },
          reason: 'El operador real fue Carlos',
        });
        expect(evidence.crewHistory[1]).toMatchObject({
          previous: { operatorId: operatorB },
          next: { operatorId: operatorC },
          reason: null,
        });
        expect(evidence.stops[0]!.orders[0]!.event?.operator).toEqual({
          id: operatorC,
          fullName: 'María S5',
        });
        expect(evidence.stops[0]!.orders[0]!.event?.id).toBe(UUID7.event);
        expect(evidence.stops[0]!.orders[0]!.event?.missingItemsNote).toBe(
          'Faltó 1 bulto de cemento',
        );
        expect(evidence.stops[0]!.orders[0]!.event?.evidence).toMatchObject({
          type: 'firma',
          signatureId: UUID7.signature,
        });
        expect(evidence.eligibility.canCorrectCrew).toBe(true);
      }

      // Sin cuenta ni sesión de operador: ningún usuario nuevo.
      const usersAfter = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM users`,
      );
      expect(usersAfter.rows[0]!.count).toBe(usersBefore.rows[0]!.count);

      // dispatch_events es append-only.
      const reject = async (sql: string) => {
        try {
          await pool.query(sql);
          return null;
        } catch (error) {
          return error as { code?: string };
        }
      };
      expect((await reject(`UPDATE dispatch_events SET event_type = 'otro'`))?.code).toBe(
        '23001',
      );
      expect((await reject(`DELETE FROM dispatch_events`))?.code).toBe('23001');
      expect((await reject(`TRUNCATE dispatch_events`))?.code).toBe('23001');
    });

    it('handles closed open verdict, frozen, cancelled, unit immutability and open-trip busy regressions', async () => {
      currentNow = new Date('2026-12-25T12:00:00.000Z');
      const patch = (tripId: string, payload: Record<string, unknown>) =>
        app.inject({
          method: 'PATCH',
          url: `/api/v1/dispatch/trips/${tripId}/crew`,
          cookies: supervisorCookies(),
          payload,
        });

      const openVerdict = await patch(tripCrewClosedOpenVerdict, {
        operatorId: operatorC,
        assistantIds: [],
      });
      expect(openVerdict.statusCode, JSON.stringify(openVerdict.json())).toBe(200);
      expect((openVerdict.json() as TripDetail).crew.operator.id).toBe(operatorC);

      const frozen = await patch(tripCrewClosedFrozen, {
        operatorId: operatorB,
        assistantIds: [],
      });
      expect(frozen.statusCode).toBe(409);
      expect(frozen.json().code).toBe(ERROR_CODES.TRIP_VERDICT_FROZEN);
      expect(
        (
          await pool.query<{ operator_id: string }>(
            `SELECT operator_id FROM trips WHERE id = $1`,
            [tripCrewClosedFrozen],
          )
        ).rows[0]!.operator_id,
      ).toBe(operatorA);
      expect(
        (
          await pool.query(
            `SELECT 1 FROM dispatch_events WHERE entity_id = $1 AND event_type = 'crew_corrected'`,
            [tripCrewClosedFrozen],
          )
        ).rows,
      ).toHaveLength(0);

      const cancelled = await patch(tripCrewCancelled, {
        operatorId: operatorB,
        assistantIds: [],
      });
      expect(cancelled.statusCode).toBe(409);
      expect(cancelled.json().code).toBe(ERROR_CODES.TRIP_NOT_EDITABLE_IN_STATUS);

      const cancelledUnit = await patch(tripCrewCancelled, {
        operatorId: operatorB,
        assistantIds: [],
        unitId: unitAccepted,
      });
      expect(cancelledUnit.statusCode).toBe(409);
      expect(cancelledUnit.json().code).toBe(ERROR_CODES.TRIP_UNIT_IMMUTABLE);

      const frozenUnit = await patch(tripCrewClosedFrozen, {
        operatorId: operatorB,
        assistantIds: [],
        unitId: unitAccepted,
      });
      expect(frozenUnit.statusCode).toBe(409);
      expect(frozenUnit.json().code).toBe(ERROR_CODES.TRIP_UNIT_IMMUTABLE);

      // en_curso conserva la regla vigente: operador ocupado en otro abierto.
      const busy = await patch(tripCrewEnCurso, {
        operatorId: operatorB,
        assistantIds: [],
      });
      expect(busy.statusCode).toBe(409);
      expect(busy.json().code).toBe(ERROR_CODES.TRIP_OPERATOR_BUSY);

      const enCursoOk = await patch(tripCrewEnCurso, {
        operatorId: operatorC,
        assistantIds: [assistant1],
      });
      expect(enCursoOk.statusCode, JSON.stringify(enCursoOk.json())).toBe(200);
      expect((enCursoOk.json() as TripDetail).crew.operator.id).toBe(operatorC);

      // asignado conserva la regla vigente (acepta y registra evento).
      const assignedOk = await patch(tripCrewAssigned, {
        operatorId: operatorD,
        assistantIds: [],
        reason: 'Ajuste antes de salir',
      });
      expect(assignedOk.statusCode, JSON.stringify(assignedOk.json())).toBe(200);
      expect((assignedOk.json() as TripDetail).crew.operator.id).toBe(operatorD);
    });

    it('rejects crew correction with no real change and preserves precedence over unit, state, validation and occupancy', async () => {
      currentNow = new Date('2026-12-25T12:00:00.000Z');
      const unitNoOp = await insertUnit('US5-25');
      const tripNoOp = await insertTrip({
        unitId: unitNoOp,
        status: 'asignado',
        startedAt: null,
        route: false,
      });
      // Para el cambio real posterior la ruta vigente debe existir en el detalle.
      await pool.query(
        `INSERT INTO trip_planned_routes (
           trip_id, version, is_current, order_mode, osrm_service, geometry, legs,
           total_duration_seconds, total_distance_meters, service_seconds, computed_at
         ) VALUES ($1, 1, true, 'propuesto', 'trip', '[]'::jsonb, '[]'::jsonb, 3600, 25000, 0, $2)`,
        [tripNoOp, '2026-12-25T10:00:00.000Z'],
      );
      await pool.query(
        `INSERT INTO trip_assistants (trip_id, assistant_id, position)
         VALUES ($1, $2, 1), ($1, $3, 2)`,
        [tripNoOp, assistant1, assistant2],
      );
      const unitNoOpClosed = await insertUnit('US5-26');
      const tripNoOpClosed = await insertTrip({
        unitId: unitNoOpClosed,
        status: 'cerrado',
        plannedDepartureAt: '2026-12-25T09:00:00.000Z',
        plannedReturnAt: '2026-12-25T11:00:00.000Z',
        startedAt: '2026-12-25T09:00:00.000Z',
        closedAt: '2026-12-25T10:50:00.000Z',
      });
      const unitNoOpInactive = await insertUnit('US5-27');
      const tripNoOpInactive = await insertTrip({
        unitId: unitNoOpInactive,
        status: 'asignado',
        startedAt: null,
      });
      await pool.query(
        `INSERT INTO trip_assistants (trip_id, assistant_id, position)
         VALUES ($1, $2, 1)`,
        [tripNoOpInactive, assistantInactive],
      );
      const unitNoOpOpen = await insertUnit('US5-32');
      const tripNoOpOpen = await insertTrip({
        unitId: unitNoOpOpen,
        status: 'en_curso',
      });
      await pool.query(
        `INSERT INTO trip_assistants (trip_id, assistant_id, position)
         VALUES ($1, $2, 1)`,
        [tripNoOpOpen, assistant1],
      );
      const inactiveOperator = await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name, created_by)
         VALUES ('Operador No-op Inactivo', $1) RETURNING id`,
        [supervisor.userId],
      );
      const inactiveOperatorId = inactiveOperator.rows[0]!.id;
      const unitNoOpInactiveOperator = await insertUnit('US5-33');
      const tripNoOpInactiveOperator = await insertTrip({
        unitId: unitNoOpInactiveOperator,
        status: 'asignado',
        startedAt: null,
        operatorId: inactiveOperatorId,
      });
      await pool.query(`UPDATE operators SET is_active = false WHERE id = $1`, [
        inactiveOperatorId,
      ]);

      const patch = (tripId: string, payload: Record<string, unknown>) =>
        app.inject({
          method: 'PATCH',
          url: `/api/v1/dispatch/trips/${tripId}/crew`,
          cookies: supervisorCookies(),
          payload,
        });

      const noOpTripIds = [
        tripNoOp,
        tripNoOpClosed,
        tripNoOpInactive,
        tripNoOpOpen,
        tripNoOpInactiveOperator,
        tripCrewClosedFrozen,
        tripCrewCancelled,
      ];
      const tripsBefore = await pool.query(
        `SELECT id, operator_id, updated_by, updated_at FROM trips WHERE id = ANY($1::uuid[]) ORDER BY id`,
        [noOpTripIds],
      );
      const assistantsBefore = await pool.query(
        `SELECT trip_id, assistant_id, position FROM trip_assistants WHERE trip_id = ANY($1::uuid[]) ORDER BY trip_id, position`,
        [noOpTripIds],
      );
      const eventsBefore = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM dispatch_events WHERE entity_id = ANY($1::uuid[])`,
        [noOpTripIds],
      );

      // No-op con motivo distinto, sin motivo, mismo unitId y distinto casing/orden.
      for (const payload of [
        { operatorId: operatorA, assistantIds: [assistant1, assistant2], reason: 'Motivo distinto' },
        { operatorId: operatorA, assistantIds: [assistant1, assistant2] },
        { operatorId: operatorA, assistantIds: [assistant1, assistant2], unitId: unitNoOp },
        { operatorId: operatorA.toUpperCase(), assistantIds: [assistant2.toUpperCase(), assistant1] },
      ]) {
        const noChange = await patch(tripNoOp, payload);
        expect(noChange.statusCode).toBe(409);
        expect(noChange.json().code).toBe(ERROR_CODES.TRIP_CREW_NO_CHANGE);
      }

      // No-op en viaje en_curso con el mismo unitId del formulario real.
      const openNoChange = await patch(tripNoOpOpen, {
        operatorId: operatorA,
        assistantIds: [assistant1],
        unitId: unitNoOpOpen,
        reason: 'Sin cambio en curso',
      });
      expect(openNoChange.statusCode).toBe(409);
      expect(openNoChange.json().code).toBe(ERROR_CODES.TRIP_CREW_NO_CHANGE);

      // El no-op tampoco valida que el operador vigente siga activo.
      const inactiveOperatorNoChange = await patch(tripNoOpInactiveOperator, {
        operatorId: inactiveOperatorId.toUpperCase(),
        assistantIds: [],
      });
      expect(inactiveOperatorNoChange.statusCode).toBe(409);
      expect(inactiveOperatorNoChange.json().code).toBe(ERROR_CODES.TRIP_CREW_NO_CHANGE);

      // Unidad distinta precede al no-op (en cualquier estado).
      const unitFirst = await patch(tripNoOp, {
        operatorId: operatorA,
        assistantIds: [assistant1, assistant2],
        unitId: unitAccepted,
      });
      expect(unitFirst.statusCode).toBe(409);
      expect(unitFirst.json().code).toBe(ERROR_CODES.TRIP_UNIT_IMMUTABLE);

      // Estado no editable precede al no-op.
      const frozenNoChange = await patch(tripCrewClosedFrozen, {
        operatorId: operatorA,
        assistantIds: [],
      });
      expect(frozenNoChange.statusCode).toBe(409);
      expect(frozenNoChange.json().code).toBe(ERROR_CODES.TRIP_VERDICT_FROZEN);
      const cancelledNoChange = await patch(tripCrewCancelled, {
        operatorId: operatorA,
        assistantIds: [],
      });
      expect(cancelledNoChange.statusCode).toBe(409);
      expect(cancelledNoChange.json().code).toBe(ERROR_CODES.TRIP_NOT_EDITABLE_IN_STATUS);

      // Cerrado no congelado también responde no-op si la tripulación es igual.
      const closedNoChange = await patch(tripNoOpClosed, {
        operatorId: operatorA,
        assistantIds: [],
        reason: 'Sin cambio en cerrado',
      });
      expect(closedNoChange.statusCode).toBe(409);
      expect(closedNoChange.json().code).toBe(ERROR_CODES.TRIP_CREW_NO_CHANGE);

      // El no-op no valida activos ni ocupación: ayudante inactivo y operador
      // ocupado siguen respondiendo TRIP_CREW_NO_CHANGE.
      const inactiveNoChange = await patch(tripNoOpInactive, {
        operatorId: operatorA,
        assistantIds: [assistantInactive],
      });
      expect(inactiveNoChange.statusCode).toBe(409);
      expect(inactiveNoChange.json().code).toBe(ERROR_CODES.TRIP_CREW_NO_CHANGE);

      // Validación de forma (400) precede a 404; viaje inexistente válido -> 404.
      const invalidShape = await patch('01950000-0000-7000-8000-000000059999', {
        operatorId: operatorA,
        assistantIds: [assistant1, assistant1],
      });
      expect(invalidShape.statusCode).toBe(400);
      expect(invalidShape.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);
      const missingTrip = await patch('01950000-0000-7000-8000-000000059999', {
        operatorId: operatorA,
      });
      expect(missingTrip.statusCode).toBe(404);
      expect(missingTrip.json().code).toBe(ERROR_CODES.TRIP_NOT_FOUND);

      expect(tripsBefore.rows).toEqual(
        (
          await pool.query(
            `SELECT id, operator_id, updated_by, updated_at FROM trips WHERE id = ANY($1::uuid[]) ORDER BY id`,
            [noOpTripIds],
          )
        ).rows,
      );
      expect(assistantsBefore.rows).toEqual(
        (
          await pool.query(
            `SELECT trip_id, assistant_id, position FROM trip_assistants WHERE trip_id = ANY($1::uuid[]) ORDER BY trip_id, position`,
            [noOpTripIds],
          )
        ).rows,
      );
      expect(
        (
          await pool.query<{ count: string }>(
            `SELECT count(*)::text AS count FROM dispatch_events WHERE entity_id = ANY($1::uuid[])`,
            [noOpTripIds],
          )
        ).rows[0]!.count,
      ).toBe(eventsBefore.rows[0]!.count);

      // Cambio real: sí inserta crew_corrected con motivo recortado.
      const freshOperator = await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name, created_by) VALUES ('Elena S5 No-op', $1) RETURNING id`,
        [supervisor.userId],
      );
      const operatorNoOp = freshOperator.rows[0]!.id;
      const realChange = await patch(tripNoOp, {
        operatorId: operatorNoOp,
        assistantIds: [assistant1],
        reason: '  Corrección real  ',
      });
      expect(realChange.statusCode, JSON.stringify(realChange.json())).toBe(200);
      const detail = realChange.json() as TripDetail;
      expect(detail.crew.operator.id).toBe(operatorNoOp);
      expect(detail.crew.assistants.map((row) => row.assistantId)).toEqual([assistant1]);
      const events = await pool.query<{ payload: Record<string, unknown> }>(
        `SELECT payload FROM dispatch_events
          WHERE entity_id = $1 AND event_type = 'crew_corrected'`,
        [tripNoOp],
      );
      expect(events.rows).toHaveLength(1);
      expect(events.rows[0]!.payload).toMatchObject({
        previous: {
          operatorId: operatorA,
          assistantIds: [assistant1, assistant2],
        },
        next: {
          operatorId: operatorNoOp,
          assistantIds: [assistant1],
        },
        reason: 'Corrección real',
      });
    });

    it('isolates close signal items in a batch and maps an unknown trip to SYNC_ITEM_OUTSIDE_AUTHORIZED_UNIT', async () => {
      currentNow = new Date('2026-12-25T12:00:00.000Z');
      const unit = await insertUnit('US5-19');
      const trip = await insertTrip({ unitId: unit, status: 'en_curso' });
      const device = await pairDevice(trip, 'Teléfono S5 Lote Mixto');
      await insertPoint(pool, {
        unitId: unit,
        at: new Date('2026-12-25T11:55:00.000Z'),
        lat: 21.10421,
        lng: -101.62184,
      });
      await addCorralonExit(
        pool,
        corralonId,
        unit,
        trip,
        new Date('2026-12-25T10:05:00.000Z'),
      );
      const goodId = '01950000-0000-7000-8000-000000050020';
      const unknownTripId = '01950000-0000-7000-8000-000000050099';
      const response = await sync(device.token, {
        deviceNow: '2026-12-25T11:45:00.000Z',
        queue: queue({ total: 2, pending: 2, byType: { deliveries: 0, points: 0, closeSignals: 2 } }),
        closeSignals: [
          closeSignal(goodId, trip, '2026-12-25T11:40:00.000Z'),
          closeSignal(UUID7.conflict, unknownTripId, '2026-12-25T11:40:00.000Z'),
        ],
      });
      expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
      const good = resultFor(response, goodId);
      const bad = resultFor(response, UUID7.conflict);
      expect(good).toMatchObject({
        status: 'aceptada',
        duplicate: false,
        alertOpened: true,
        reasonCode: 'corralon_probado_antes_de_compuerta',
      });
      expect(bad).toMatchObject({
        status: 'error',
        duplicate: false,
        code: ERROR_CODES.SYNC_ITEM_OUTSIDE_AUTHORIZED_UNIT,
        reasonCode: null,
        alertId: null,
        alertOpened: null,
      });
      expect(
        (
          await pool.query(
            `SELECT id FROM mobile_close_signals WHERE id = ANY($1::uuid[]) ORDER BY id`,
            [[goodId, UUID7.conflict]],
          )
        ).rows.map((row: { id: string }) => row.id),
      ).toEqual([goodId]);
      expect(
        (
          await pool.query(
            `SELECT id FROM alerts WHERE type = 'cierre_sugerido' AND trip_id = $1 AND status = 'activa'`,
            [trip],
          )
        ).rows,
      ).toHaveLength(1);
    });

    it('serializes a concurrent trip close against an in-flight close signal', async () => {
      currentNow = new Date('2026-12-25T12:00:00.000Z');
      const unit = await insertUnit('US5-20');
      const trip = await insertTrip({ unitId: unit, status: 'en_curso' });
      const device = await pairDevice(trip, 'Teléfono S5 Carrera Cierre');
      await insertPoint(pool, {
        unitId: unit,
        at: new Date('2026-12-25T11:55:00.000Z'),
        lat: 21.10421,
        lng: -101.62184,
      });
      await addCorralonExit(
        pool,
        corralonId,
        unit,
        trip,
        new Date('2026-12-25T10:05:00.000Z'),
      );
      const raceId = '01950000-0000-7000-8000-000000050021';
      const lockClient = await pool.connect();
      let response: Awaited<ReturnType<typeof sync>>;
      try {
        await lockClient.query('BEGIN');
        await lockClient.query(`SELECT id FROM trips WHERE id = $1 FOR UPDATE`, [trip]);
        const pendingResponse = sync(device.token, {
          deviceNow: '2026-12-25T11:45:00.000Z',
          queue: queue(),
          closeSignals: [closeSignal(raceId, trip, '2026-12-25T11:40:00.000Z')],
        });
        await new Promise((resolve) => setTimeout(resolve, 150));
        await lockClient.query(
          `UPDATE trips
              SET status = 'cerrado',
                  closed_at = '2026-12-25T11:50:00.000Z',
                  closed_by = $2,
                  close_source = 'manual'
            WHERE id = $1`,
          [trip, supervisor.userId],
        );
        await lockClient.query('COMMIT');
        response = await pendingResponse;
      } catch (error) {
        await lockClient.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        lockClient.release();
      }
      expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
      expect(resultFor(response, raceId)).toMatchObject({
        status: 'no_procede',
        reasonCode: 'trip_no_en_curso',
        alertId: null,
        alertOpened: false,
      });
      expect(
        (await pool.query(`SELECT 1 FROM alerts WHERE trip_id = $1`, [trip])).rows,
      ).toHaveLength(0);
    });
  },
);
