import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  formatFuelDecimalCents,
  parseFuelDecimalCents,
  type FuelLoadDetail,
  type FuelSegmentDetail,
  type FuelSegmentSummary,
  type TripFuelAttribution,
} from '@geokontrol/core';
import { haversineMeters } from '@geokontrol/telemetry';
import {
  TEST_DB_URL,
  cookieFor,
  createIntegrationEnvironment,
  createSessionUser,
  type IntegrationEnvironment,
} from '../support/index.js';

describe.skipIf(!TEST_DB_URL)('PostgreSQL 18 integration suite — E04-S2 tramos y reparto', () => {
  let env!: IntegrationEnvironment;
  let pool: Pool;
  let app: FastifyInstance;

  let supervisorId: string;
  let supervisorCookie: ReturnType<typeof cookieFor>;
  let duenoCookie: ReturnType<typeof cookieFor>;
  let adminCookie: ReturnType<typeof cookieFor>;
  let operatorId: string;
  let tripCounter = 0;

  beforeAll(async () => {
    env = await createIntegrationEnvironment();
    pool = env.pool;
    app = env.app;

    const supervisor = await createSessionUser(pool, {
      username: 's.segmentos',
      fullName: 'Supervisora Tramos',
      role: 'supervisor',
      password: 'TramosPass123!',
    });
    supervisorId = supervisor.userId;
    supervisorCookie = cookieFor(supervisor.cookie);
    duenoCookie = cookieFor(
      (
        await createSessionUser(pool, {
          username: 'd.segmentos',
          fullName: 'Dueño Tramos',
          role: 'dueno',
          password: 'TramosPass123!',
        })
      ).cookie,
    );
    adminCookie = cookieFor(
      (
        await createSessionUser(pool, {
          username: 'a.segmentos',
          fullName: 'Admin Tramos',
          role: 'administrador',
          password: 'TramosPass123!',
        })
      ).cookie,
    );

    operatorId = (
      await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name, created_by, updated_by)
         VALUES ('Operador Tramos', $1, $1) RETURNING id`,
        [supervisorId],
      )
    ).rows[0]!.id;
  }, 120_000);

  afterAll(async () => {
    await env?.close();
  }, 30_000);

  async function makeUnit(code: string): Promise<string> {
    return (
      await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate, created_by, updated_by)
         VALUES ($1, $2, $3, $3) RETURNING id`,
        [code, `${code}-PL`, supervisorId],
      )
    ).rows[0]!.id;
  }

  async function createLoad(
    payload: Record<string, unknown>,
    cookie = supervisorCookie,
  ) {
    return app.inject({
      method: 'POST',
      url: '/api/v1/fuel/loads',
      cookies: cookie,
      payload,
    });
  }

  async function insertTrip(input: {
    unitId: string;
    startedAt: Date;
    closedAt: Date | null;
    status?: 'cerrado' | 'en_curso' | 'asignado' | 'cancelado';
  }): Promise<string> {
    tripCounter += 1;
    const status = input.status ?? 'cerrado';
    const res = await pool.query<{ id: string }>(
      `INSERT INTO trips (
         operational_date, trip_number, unit_id, operator_id, status,
         planned_departure_at, planned_return_at, started_at, closed_at,
         created_by, updated_by
       )
       VALUES ('2026-12-20', $1, $2, $3, $4, $5, $6, $5, $6, $7, $7)
       RETURNING id`,
      [
        tripCounter,
        input.unitId,
        operatorId,
        status,
        input.startedAt,
        input.closedAt,
        supervisorId,
      ],
    );
    return res.rows[0]!.id;
  }

  async function insertVerdict(
    tripId: string,
    verdict: 'completo' | 'incompleto' | 'excluido',
    options: { evaluatedAt?: Date; exclusionReason?: string } = {},
  ): Promise<void> {
    await pool.query(
      `INSERT INTO trip_verdicts (
         trip_id, verdict, coverage_ratio, threshold, rule_version, evidence,
         evaluated_at, frozen_at, excluded_by, exclusion_reason
       )
       VALUES ($1, $2, 1.0000, 0.8000, 1, '{}'::jsonb, $3, NULL, NULL, $4)`,
      [
        tripId,
        verdict,
        options.evaluatedAt ?? new Date(),
        verdict === 'excluido' ? (options.exclusionReason ?? 'cancelado') : null,
      ],
    );
  }

  async function addPoint(
    unitId: string,
    at: Date,
    lat: number,
    lng: number,
    options: { valid?: boolean; source?: 'localizador' | 'telefono' } = {},
  ): Promise<void> {
    await pool.query(
      `INSERT INTO telemetry_points (
         unit_id, source, origin_time, lat, lng, valid, content_hash
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        unitId,
        options.source ?? 'localizador',
        at,
        lat,
        lng,
        options.valid ?? true,
        crypto.randomBytes(32),
      ],
    );
  }

  function at(baseMs: number, minutes: number): Date {
    return new Date(baseMs + minutes * 60_000);
  }

  function cents(value: string): bigint {
    const parsed = parseFuelDecimalCents(value);
    if (parsed === null) throw new Error(`decimal inválido: ${value}`);
    return parsed;
  }

  function futureBase(offsetHours = 0): number {
    return Date.now() + (24 + offsetHours) * 3_600_000;
  }

  it('cierra el tramo, incluye viajes de todos los tipos del intervalo y reparte exacto por km observados', async () => {
    const unitId = await makeUnit('S-U1');
    const base = futureBase(0);
    const lat = 21.1;
    const lng = -101.62;

    const trip1 = await insertTrip({ unitId, startedAt: at(base, 40), closedAt: at(base, 100) });
    const trip2 = await insertTrip({ unitId, startedAt: at(base, 110), closedAt: at(base, 140) });
    const trip3 = await insertTrip({ unitId, startedAt: at(base, 150), closedAt: at(base, 170) });
    const outsideTrip = await insertTrip({
      unitId,
      startedAt: at(base, 190),
      closedAt: at(base, 200),
    });
    for (const tripId of [trip1, trip2, trip3]) {
      await insertVerdict(tripId, 'completo');
    }

    await addPoint(unitId, at(base, 40), lat, lng);
    await addPoint(unitId, at(base, 100), lat + 0.01, lng);
    await addPoint(unitId, at(base, 110), lat, lng);
    await addPoint(unitId, at(base, 140), lat + 0.03, lng);
    await addPoint(unitId, at(base, 150), lat, lng);
    await addPoint(unitId, at(base, 170), lat + 0.02, lng);
    await addPoint(unitId, at(base, 190), lat, lng);
    await addPoint(unitId, at(base, 200), lat + 0.05, lng);

    // Una ruta planeada de OSRM muy distinta no debe sustituir lo observado.
    await pool.query(
      `INSERT INTO trip_planned_routes (
         trip_id, version, is_current, order_mode, osrm_service, geometry, legs,
         total_duration_seconds, total_distance_meters, service_seconds, computed_by, computed_at
       )
       VALUES ($1, 1, true, 'manual', 'route', '[]'::jsonb, '[]'::jsonb, 0, 999999, 0, $2, $3)`,
      [trip1, supervisorId, at(base, 35)],
    );

    const pre = await createLoad({
      unitId,
      liters: '5.00',
      costMxn: '100.00',
      isFull: false,
      occurredAt: at(base, 0).toISOString(),
    });
    expect(pre.statusCode, pre.body).toBe(201);
    const preDetail = pre.json() as FuelLoadDetail;
    expect(preDetail.load.outsideSegment).toBe(true);
    expect(preDetail.load.segmentId).toBeNull();

    const opening = await createLoad({
      unitId,
      liters: '40.00',
      costMxn: '1000.00',
      isFull: true,
      occurredAt: at(base, 10).toISOString(),
    });
    expect(opening.statusCode, opening.body).toBe(201);
    expect((opening.json() as FuelLoadDetail).segment?.status).toBe('abierto');

    const partial1 = await createLoad({
      unitId,
      liters: '10.00',
      costMxn: '250.00',
      isFull: false,
      occurredAt: at(base, 20).toISOString(),
    });
    const partial2 = await createLoad({
      unitId,
      liters: '5.50',
      costMxn: '137.50',
      isFull: false,
      occurredAt: at(base, 30).toISOString(),
    });
    expect(partial1.statusCode, partial1.body).toBe(201);
    expect(partial2.statusCode, partial2.body).toBe(201);

    const closing = await createLoad({
      unitId,
      liters: '30.00',
      costMxn: '750.00',
      isFull: true,
      occurredAt: at(base, 180).toISOString(),
    });
    expect(closing.statusCode, closing.body).toBe(201);
    const closingDetail = closing.json() as FuelLoadDetail;
    expect(closingDetail.segment?.status).toBe('cerrado');
    const closedSegmentId = closingDetail.load.segmentId!;

    const listClosed = await app.inject({
      method: 'GET',
      url: `/api/v1/fuel/segments?unitId=${unitId}&status=cerrado`,
      cookies: duenoCookie,
    });
    expect(listClosed.statusCode, listClosed.body).toBe(200);
    const listed = listClosed.json() as { items: FuelSegmentSummary[]; nextCursor: string | null };
    expect(listed.items).toHaveLength(1);
    expect(listed.nextCursor).toBeNull();
    const summary = listed.items[0]!;
    expect(summary).toMatchObject({
      id: closedSegmentId,
      unitId,
      unitCode: 'S-U1',
      status: 'cerrado',
      openedAt: at(base, 10).toISOString(),
      closedAt: at(base, 180).toISOString(),
      liters: '45.50',
      costMxn: '1137.50',
      completeness: 'completo',
      incompleteReasons: [],
      isFrozen: false,
      comparison: expect.objectContaining({
        version: 1,
        referenceL100km: null,
        referenceKmPerL: null,
        isComplete: false,
        isCurrent: true,
      }),
    });
    expect(summary.observedDistanceM).toBe(summary.distanceM);
    expect(summary.estimatedDistanceM).toBe(0);

    const expected1 = Math.round(
      haversineMeters({ lat, lng }, { lat: lat + 0.01, lng }),
    );
    const expected2 = Math.round(
      haversineMeters({ lat, lng }, { lat: lat + 0.03, lng }),
    );
    const expected3 = Math.round(
      haversineMeters({ lat, lng }, { lat: lat + 0.02, lng }),
    );
    expect(summary.distanceM).toBe(expected1 + expected2 + expected3);

    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/fuel/segments/${closedSegmentId}`,
      cookies: supervisorCookie,
    });
    expect(detailRes.statusCode, detailRes.body).toBe(200);
    const detail = detailRes.json() as FuelSegmentDetail;
    expect(detail.loads.map((load) => load.role)).toEqual([
      'apertura',
      'parcial',
      'parcial',
      'cierre',
    ]);
    expect(detail.loads.map((load) => load.liters)).toEqual(['40.00', '10.00', '5.50', '30.00']);
    expect(detail.trips).toHaveLength(3);
    expect(new Set(detail.trips.map((trip) => trip.tripId))).toEqual(
      new Set([trip1, trip2, trip3]),
    );
    expect(detail.trips.some((trip) => trip.tripId === outsideTrip)).toBe(false);
    for (const trip of detail.trips) {
      expect(trip.attributionKind).toBe('reparto_del_tramo');
      expect(trip.portion).toBe('completa');
      expect(trip.verdict).toBe('completo');
      expect(trip.distanceEstimatedM).toBe(0);
    }
    const tripById = new Map(detail.trips.map((trip) => [trip.tripId, trip]));
    expect(tripById.get(trip1)?.distanceM).toBe(expected1);
    expect(tripById.get(trip2)?.distanceM).toBe(expected2);
    expect(tripById.get(trip3)?.distanceM).toBe(expected3);
    expect(Number(tripById.get(trip1)?.shareRatio)).toBeCloseTo(
      expected1 / (expected1 + expected2 + expected3),
      7,
    );
    const litersSum = detail.trips.reduce((sum, trip) => sum + cents(trip.litersAttributed), 0n);
    const costSum = detail.trips.reduce((sum, trip) => sum + cents(trip.costMxnAttributed), 0n);
    expect(formatFuelDecimalCents(litersSum)).toBe('45.50');
    expect(formatFuelDecimalCents(costSum)).toBe('1137.50');
    expect(tripById.get(trip1)?.litersAttributed).toMatch(/^\d+\.\d{2}$/);

    const tripAttributionRes = await app.inject({
      method: 'GET',
      url: `/api/v1/fuel/trips/${trip1}/attribution`,
      cookies: duenoCookie,
    });
    expect(tripAttributionRes.statusCode, tripAttributionRes.body).toBe(200);
    const tripAttribution = tripAttributionRes.json() as TripFuelAttribution;
    expect(tripAttribution.tripId).toBe(trip1);
    expect(tripAttribution.items).toHaveLength(1);
    expect(tripAttribution.items[0]).toMatchObject({
      segmentId: closedSegmentId,
      segmentStatus: 'cerrado',
      portion: 'completa',
      attributionKind: 'reparto_del_tramo',
      verdict: 'completo',
    });
    expect(tripAttribution.totals.liters).toBe(tripAttribution.items[0]!.litersAttributed);
    expect(tripAttribution.totals.costMxn).toBe(tripAttribution.items[0]!.costMxnAttributed);
    expect(tripAttribution.items[0]!.litersAttributed).toBe(
      tripById.get(trip1)!.litersAttributed,
    );

    const missingTrip = await app.inject({
      method: 'GET',
      url: `/api/v1/fuel/trips/${crypto.randomUUID()}/attribution`,
      cookies: supervisorCookie,
    });
    expect(missingTrip.statusCode).toBe(404);
    expect(missingTrip.json().code).toBe('TRIP_NOT_FOUND');

    const missingSegment = await app.inject({
      method: 'GET',
      url: `/api/v1/fuel/segments/${crypto.randomUUID()}`,
      cookies: supervisorCookie,
    });
    expect(missingSegment.statusCode).toBe(404);
    expect(missingSegment.json().code).toBe('FUEL_SEGMENT_NOT_FOUND');

    const adminList = await app.inject({
      method: 'GET',
      url: '/api/v1/fuel/segments',
      cookies: adminCookie,
    });
    expect(adminList.statusCode).toBe(403);

    const adminDetail = await app.inject({
      method: 'GET',
      url: `/api/v1/fuel/segments/${closedSegmentId}`,
      cookies: adminCookie,
    });
    expect(adminDetail.statusCode).toBe(403);
    expect(adminDetail.json().code).toBe('FORBIDDEN');

    const adminTripAttribution = await app.inject({
      method: 'GET',
      url: `/api/v1/fuel/trips/${trip1}/attribution`,
      cookies: adminCookie,
    });
    expect(adminTripAttribution.statusCode).toBe(403);
    expect(adminTripAttribution.json().code).toBe('FORBIDDEN');

    const allSegments = await app.inject({
      method: 'GET',
      url: `/api/v1/fuel/segments?unitId=${unitId}&limit=1`,
      cookies: supervisorCookie,
    });
    expect(allSegments.statusCode, allSegments.body).toBe(200);
    const allBody = allSegments.json() as {
      items: FuelSegmentSummary[];
      nextCursor: string | null;
    };
    expect(allBody.items).toHaveLength(1);
    expect(allBody.items[0]!.status).toBe('abierto');
    expect(allBody.nextCursor).not.toBeNull();
    const secondPage = await app.inject({
      method: 'GET',
      url: `/api/v1/fuel/segments?unitId=${unitId.toUpperCase()}&limit=1&cursor=${allBody.nextCursor}`,
      cookies: supervisorCookie,
    });
    expect(secondPage.statusCode, secondPage.body).toBe(200);
    expect((secondPage.json() as { items: FuelSegmentSummary[] }).items[0]!.id).toBe(
      closedSegmentId,
    );

    const badCursor = await app.inject({
      method: 'GET',
      url: `/api/v1/fuel/segments?cursor=no-es-uuid`,
      cookies: supervisorCookie,
    });
    expect(badCursor.statusCode).toBe(400);
    expect(badCursor.json().code).toBe('VALIDATION_ERROR');
    expect(Object.keys(badCursor.json().fields)).toContain('cursor');

    const mismatchedCursor = await app.inject({
      method: 'GET',
      url: `/api/v1/fuel/segments?unitId=${unitId}&status=cerrado&cursor=${allBody.items[0]!.id}`,
      cookies: supervisorCookie,
    });
    expect(mismatchedCursor.statusCode).toBe(400);
    expect(mismatchedCursor.json().code).toBe('VALIDATION_ERROR');

    const openDetailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/fuel/segments/${allBody.items[0]!.id}`,
      cookies: supervisorCookie,
    });
    expect(openDetailRes.statusCode, openDetailRes.body).toBe(200);
    const openDetail = openDetailRes.json() as FuelSegmentDetail;
    expect(openDetail.segment.status).toBe('abierto');
    expect(openDetail.segment.calculatedAt).toBeNull();
    expect(openDetail.segment.comparison).toBeNull();
    expect(openDetail.trips).toEqual([]);
    expect(openDetail.loads.map((load) => load.role)).toEqual(['apertura']);
    expect(openDetail.loads[0]!.id).toBe(closingDetail.load.id);
  });

  it('parte un viaje abierto en cada llena e interpola el corte entre los puntos que lo rodean', async () => {
    const unitId = await makeUnit('S-U2');
    const base = futureBase(5);
    const lat = 21.1;
    const lng = -101.62;

    const trip = await insertTrip({
      unitId,
      startedAt: at(base, 10),
      closedAt: null,
      status: 'en_curso',
    });
    await insertVerdict(trip, 'completo');

    const p1 = { at: at(base, 20), lat: lat, lng };
    const p2 = { at: at(base, 50), lat: lat + 0.01, lng };
    const p3 = { at: at(base, 70), lat: lat + 0.03, lng };
    const p4 = { at: at(base, 100), lat: lat + 0.05, lng };
    const p5 = { at: at(base, 130), lat: lat + 0.07, lng };
    const p6 = { at: at(base, 140), lat: lat + 0.08, lng };
    for (const point of [p1, p2, p3, p4, p5, p6]) {
      await addPoint(unitId, point.at, point.lat, point.lng);
    }

    const cut1Time = at(base, 60);
    const cut2Time = at(base, 120);
    const cut1 = {
      lat: p2.lat + 0.5 * (p3.lat - p2.lat),
      lng,
    };
    const fraction2 = (cut2Time.getTime() - p4.at.getTime()) / (p5.at.getTime() - p4.at.getTime());
    const cut2 = {
      lat: p4.lat + fraction2 * (p5.lat - p4.lat),
      lng,
    };
    const expected1 = Math.round(
      haversineMeters(p1, p2) + haversineMeters(p2, cut1),
    );
    const expected2 = Math.round(
      haversineMeters(cut1, p3) +
        haversineMeters(p3, p4) +
        haversineMeters(p4, cut2),
    );

    const opening = await createLoad({
      unitId,
      liters: '20.00',
      costMxn: '500.00',
      isFull: true,
      occurredAt: at(base, 0).toISOString(),
    });
    expect(opening.statusCode, opening.body).toBe(201);

    const closing1 = await createLoad({
      unitId,
      liters: '25.00',
      costMxn: '625.00',
      isFull: true,
      occurredAt: cut1Time.toISOString(),
    });
    expect(closing1.statusCode, closing1.body).toBe(201);

    const closing2 = await createLoad({
      unitId,
      liters: '30.00',
      costMxn: '750.00',
      isFull: true,
      occurredAt: cut2Time.toISOString(),
    });
    expect(closing2.statusCode, closing2.body).toBe(201);

    const segmentsRes = await pool.query<{ id: string }>(
      `SELECT id FROM fuel_segments
        WHERE unit_id = $1 AND opened_at = $2::timestamptz AND closed_at = $3::timestamptz`,
      [unitId, at(base, 0), cut1Time],
    );
    const segment1 = segmentsRes.rows[0]!.id;
    const segmentsRes2 = await pool.query<{ id: string }>(
      `SELECT id FROM fuel_segments
        WHERE unit_id = $1 AND opened_at = $2::timestamptz AND closed_at = $3::timestamptz`,
      [unitId, cut1Time, cut2Time],
    );
    const segment2 = segmentsRes2.rows[0]!.id;

    const detail1 = (
      await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/segments/${segment1}`,
        cookies: supervisorCookie,
      })
    ).json() as FuelSegmentDetail;
    expect(detail1.trips).toHaveLength(1);
    expect(detail1.trips[0]).toMatchObject({
      tripId: trip,
      portion: 'antes_del_cierre',
      distanceM: expected1,
      litersAttributed: '25.00',
      costMxnAttributed: '625.00',
      shareRatio: '1.00000000',
      attributionKind: 'reparto_del_tramo',
    });

    const detail2 = (
      await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/segments/${segment2}`,
        cookies: supervisorCookie,
      })
    ).json() as FuelSegmentDetail;
    expect(detail2.trips).toHaveLength(1);
    expect(detail2.trips[0]).toMatchObject({
      tripId: trip,
      portion: 'entre_cortes',
      distanceM: expected2,
      litersAttributed: '30.00',
      costMxnAttributed: '750.00',
      shareRatio: '1.00000000',
      attributionKind: 'reparto_del_tramo',
    });
    expect(expected1 + expected2).toBeLessThan(
      Math.round(
        haversineMeters(p1, p2) +
          haversineMeters(p2, p3) +
          haversineMeters(p3, p4) +
          haversineMeters(p4, p5) +
          haversineMeters(p5, p6),
      ),
    );

    const splitAttributionRes = await app.inject({
      method: 'GET',
      url: `/api/v1/fuel/trips/${trip}/attribution`,
      cookies: supervisorCookie,
    });
    expect(splitAttributionRes.statusCode, splitAttributionRes.body).toBe(200);
    const splitAttribution = splitAttributionRes.json() as TripFuelAttribution;
    expect(splitAttribution.items).toHaveLength(2);
    expect(new Set(splitAttribution.items.map((item) => item.segmentId))).toEqual(
      new Set([segment1, segment2]),
    );
    expect(splitAttribution.items.map((item) => item.portion).sort()).toEqual([
      'antes_del_cierre',
      'entre_cortes',
    ]);
    expect(splitAttribution.totals).toEqual({ liters: '55.00', costMxn: '1375.00' });

    const openSegmentId = (
      await pool.query<{ id: string }>(
        `SELECT id FROM fuel_segments WHERE unit_id = $1 AND status = 'abierto'`,
        [unitId],
      )
    ).rows[0]!.id;
    const openDetail = (
      await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/segments/${openSegmentId}`,
        cookies: supervisorCookie,
      })
    ).json() as FuelSegmentDetail;
    expect(openDetail.trips).toEqual([]);
    expect(openDetail.loads.map((load) => load.role)).toEqual(['apertura']);
    expect(openDetail.loads[0]!.id).toBe(
      (closing2.json() as FuelLoadDetail).load.id,
    );
  });

  it('lee el veredicto guardado sin recalcularlo ni escribir en trip_verdicts', async () => {
    const unitId = await makeUnit('S-U3');
    const base = futureBase(10);
    const lat = 21.1;
    const lng = -101.62;

    const withVerdict = await insertTrip({
      unitId,
      startedAt: at(base, 10),
      closedAt: at(base, 20),
    });
    const withoutVerdict = await insertTrip({
      unitId,
      startedAt: at(base, 25),
      closedAt: at(base, 35),
    });
    const incompleteVerdict = await insertTrip({
      unitId,
      startedAt: at(base, 40),
      closedAt: at(base, 50),
    });
    const excludedVerdict = await insertTrip({
      unitId,
      startedAt: at(base, 55),
      closedAt: at(base, 65),
    });
    const evaluatedAt = new Date('2026-12-15T10:00:00.000Z');
    await insertVerdict(withVerdict, 'completo', { evaluatedAt });
    await insertVerdict(incompleteVerdict, 'incompleto');
    await insertVerdict(excludedVerdict, 'excluido', { exclusionReason: 'manual' });

    await addPoint(unitId, at(base, 10), lat, lng);
    await addPoint(unitId, at(base, 20), lat + 0.01, lng);
    await addPoint(unitId, at(base, 25), lat, lng);
    await addPoint(unitId, at(base, 35), lat + 0.02, lng);
    await addPoint(unitId, at(base, 40), lat, lng);
    await addPoint(unitId, at(base, 50), lat + 0.03, lng);
    await addPoint(unitId, at(base, 55), lat, lng);
    await addPoint(unitId, at(base, 65), lat + 0.04, lng);

    const opening = await createLoad({
      unitId,
      liters: '20.00',
      costMxn: '500.00',
      isFull: true,
      occurredAt: at(base, 0).toISOString(),
    });
    expect(opening.statusCode, opening.body).toBe(201);
    const closing = await createLoad({
      unitId,
      liters: '20.00',
      costMxn: '500.00',
      isFull: true,
      occurredAt: at(base, 100).toISOString(),
    });
    expect(closing.statusCode, closing.body).toBe(201);
    const segmentId = (closing.json() as FuelLoadDetail).load.segmentId!;

    const allTrips = [withVerdict, withoutVerdict, incompleteVerdict, excludedVerdict];
    const verdicts = await pool.query<{
      trip_id: string;
      verdict: string;
      evaluated_at: Date;
    }>(
      `SELECT trip_id, verdict, evaluated_at
         FROM trip_verdicts
        WHERE trip_id = ANY($1::uuid[])
        ORDER BY trip_id`,
      [allTrips],
    );
    expect(verdicts.rows).toHaveLength(3);
    const verdictByTrip = new Map(verdicts.rows.map((row) => [row.trip_id, row]));
    expect(verdictByTrip.get(withVerdict)?.verdict).toBe('completo');
    expect(new Date(verdictByTrip.get(withVerdict)!.evaluated_at).getTime()).toBe(
      evaluatedAt.getTime(),
    );
    expect(verdictByTrip.get(incompleteVerdict)?.verdict).toBe('incompleto');
    expect(verdictByTrip.get(excludedVerdict)?.verdict).toBe('excluido');
    const absent = await pool.query(
      `SELECT 1 FROM trip_verdicts WHERE trip_id = $1`,
      [withoutVerdict],
    );
    expect(absent.rows).toHaveLength(0);

    const detail = (
      await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/segments/${segmentId}`,
        cookies: supervisorCookie,
      })
    ).json() as FuelSegmentDetail;
    const pieceByTrip = new Map(detail.trips.map((trip) => [trip.tripId, trip]));
    expect(pieceByTrip.get(withVerdict)?.verdict).toBe('completo');
    expect(pieceByTrip.get(withoutVerdict)?.verdict).toBeNull();
    expect(pieceByTrip.get(incompleteVerdict)?.verdict).toBe('incompleto');
    expect(pieceByTrip.get(excludedVerdict)?.verdict).toBe('excluido');
    expect(detail.trips).toHaveLength(4);
    expect(detail.segment.completeness).toBe('incompleto');
    expect(detail.segment.incompleteReasons).toEqual([
      { code: 'viaje_sin_veredicto', tripId: withoutVerdict, detail: null },
      { code: 'viaje_incompleto', tripId: incompleteVerdict, detail: null },
      { code: 'viaje_excluido', tripId: excludedVerdict, detail: null },
    ]);
    const litersSum = detail.trips.reduce((sum, trip) => sum + cents(trip.litersAttributed), 0n);
    expect(formatFuelDecimalCents(litersSum)).toBe('20.00');
  });

  it('devuelve lista vacía y rechaza filtros/cursor inválidos al consultar tramos', async () => {
    const unitId = await makeUnit('S-U4');
    const empty = await app.inject({
      method: 'GET',
      url: `/api/v1/fuel/segments?unitId=${unitId}`,
      cookies: supervisorCookie,
    });
    expect(empty.statusCode, empty.body).toBe(200);
    expect(empty.json()).toEqual({ items: [], nextCursor: null });

    const invalidFilter = await app.inject({
      method: 'GET',
      url: '/api/v1/fuel/segments?status=otro',
      cookies: supervisorCookie,
    });
    expect(invalidFilter.statusCode).toBe(400);
    expect(invalidFilter.json().code).toBe('VALIDATION_ERROR');

    const invertedRange = await app.inject({
      method: 'GET',
      url: '/api/v1/fuel/segments?from=2026-12-20&to=2026-12-10',
      cookies: supervisorCookie,
    });
    expect(invertedRange.statusCode).toBe(400);
    expect(invertedRange.json().code).toBe('VALIDATION_ERROR');
    expect(invertedRange.json().fields.from).toBeTruthy();
  });

  it('corrige una carga de tramo cerrado y regenera la atribución en la misma transacción', async () => {
    const unitId = await makeUnit('S-U5');
    const base = futureBase(15);
    const lat = 21.1;
    const lng = -101.62;

    const trip = await insertTrip({
      unitId,
      startedAt: at(base, 20),
      closedAt: at(base, 80),
    });
    await insertVerdict(trip, 'completo');
    await addPoint(unitId, at(base, 20), lat, lng);
    await addPoint(unitId, at(base, 80), lat + 0.02, lng);

    const opening = await createLoad({
      unitId,
      liters: '20.00',
      costMxn: '500.00',
      isFull: true,
      occurredAt: at(base, 0).toISOString(),
    });
    expect(opening.statusCode, opening.body).toBe(201);
    const partial = await createLoad({
      unitId,
      liters: '10.00',
      costMxn: '250.00',
      isFull: false,
      occurredAt: at(base, 10).toISOString(),
    });
    expect(partial.statusCode, partial.body).toBe(201);
    const partialId = (partial.json() as FuelLoadDetail).load.id;
    const closing = await createLoad({
      unitId,
      liters: '20.00',
      costMxn: '500.00',
      isFull: true,
      occurredAt: at(base, 100).toISOString(),
    });
    expect(closing.statusCode, closing.body).toBe(201);
    const segmentId = (closing.json() as FuelLoadDetail).load.segmentId!;

    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/fuel/loads/${partialId}`,
      cookies: supervisorCookie,
      payload: { liters: '12.50', costMxn: '312.50' },
    });
    expect(patch.statusCode, patch.body).toBe(200);

    const detail = (
      await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/segments/${segmentId}`,
        cookies: supervisorCookie,
      })
    ).json() as FuelSegmentDetail;
    expect(detail.segment.id).toBe(segmentId);
    expect(detail.segment.liters).toBe('32.50');
    expect(detail.segment.costMxn).toBe('812.50');
    expect(detail.trips).toHaveLength(1);
    expect(detail.trips[0]!.litersAttributed).toBe('32.50');
    expect(detail.trips[0]!.costMxnAttributed).toBe('812.50');
  });

  it('excluye viajes cancelados y registra los motivos sin_viajes y sin_km', async () => {
    const unitId = await makeUnit('S-U6');
    const base = futureBase(20);
    const lat = 21.1;
    const lng = -101.62;

    const activeTrip = await insertTrip({
      unitId,
      startedAt: at(base, 20),
      closedAt: at(base, 50),
    });
    const cancelledTrip = await insertTrip({
      unitId,
      startedAt: at(base, 60),
      closedAt: null,
      status: 'cancelado',
    });
    await insertVerdict(activeTrip, 'completo');
    await addPoint(unitId, at(base, 20), lat, lng);
    await addPoint(unitId, at(base, 50), lat + 0.01, lng);
    await addPoint(unitId, at(base, 60), lat, lng);
    await addPoint(unitId, at(base, 90), lat + 0.05, lng);

    const opening = await createLoad({
      unitId,
      liters: '20.00',
      costMxn: '500.00',
      isFull: true,
      occurredAt: at(base, 0).toISOString(),
    });
    expect(opening.statusCode, opening.body).toBe(201);
    const closing = await createLoad({
      unitId,
      liters: '20.00',
      costMxn: '500.00',
      isFull: true,
      occurredAt: at(base, 100).toISOString(),
    });
    expect(closing.statusCode, closing.body).toBe(201);
    const segmentId = (closing.json() as FuelLoadDetail).load.segmentId!;

    const detail = (
      await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/segments/${segmentId}`,
        cookies: supervisorCookie,
      })
    ).json() as FuelSegmentDetail;
    expect(detail.trips.map((item) => item.tripId)).toEqual([activeTrip]);
    expect(detail.trips.some((item) => item.tripId === cancelledTrip)).toBe(false);
    expect(detail.segment.completeness).toBe('completo');

    const emptyUnit = await makeUnit('S-U7');
    const emptyOpening = await createLoad({
      unitId: emptyUnit,
      liters: '10.00',
      costMxn: '250.00',
      isFull: true,
      occurredAt: at(base, 0).toISOString(),
    });
    expect(emptyOpening.statusCode, emptyOpening.body).toBe(201);
    const emptyClosing = await createLoad({
      unitId: emptyUnit,
      liters: '10.00',
      costMxn: '250.00',
      isFull: true,
      occurredAt: at(base, 100).toISOString(),
    });
    expect(emptyClosing.statusCode, emptyClosing.body).toBe(201);
    const emptySegmentId = (emptyClosing.json() as FuelLoadDetail).load.segmentId!;
    const emptyDetail = (
      await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/segments/${emptySegmentId}`,
        cookies: supervisorCookie,
      })
    ).json() as FuelSegmentDetail;
    expect(emptyDetail.segment.distanceM).toBe(0);
    expect(emptyDetail.segment.completeness).toBe('incompleto');
    expect(emptyDetail.segment.incompleteReasons).toEqual([
      { code: 'sin_viajes', tripId: null, detail: null },
    ]);

    const noKmUnit = await makeUnit('S-U8');
    const noKmTrip = await insertTrip({
      unitId: noKmUnit,
      startedAt: at(base, 20),
      closedAt: at(base, 50),
    });
    await insertVerdict(noKmTrip, 'completo');
    const noKmOpening = await createLoad({
      unitId: noKmUnit,
      liters: '10.00',
      costMxn: '250.00',
      isFull: true,
      occurredAt: at(base, 0).toISOString(),
    });
    expect(noKmOpening.statusCode, noKmOpening.body).toBe(201);
    const noKmClosing = await createLoad({
      unitId: noKmUnit,
      liters: '10.00',
      costMxn: '250.00',
      isFull: true,
      occurredAt: at(base, 100).toISOString(),
    });
    expect(noKmClosing.statusCode, noKmClosing.body).toBe(201);
    const noKmSegmentId = (noKmClosing.json() as FuelLoadDetail).load.segmentId!;
    const noKmDetail = (
      await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/segments/${noKmSegmentId}`,
        cookies: supervisorCookie,
      })
    ).json() as FuelSegmentDetail;
    expect(noKmDetail.segment.distanceM).toBe(0);
    expect(noKmDetail.segment.completeness).toBe('incompleto');
    expect(noKmDetail.segment.incompleteReasons).toEqual([
      { code: 'sin_km', tripId: null, detail: null },
    ]);
  });

  it('clasifica como despues_de_apertura un viaje que viene abierto y cierra dentro del tramo', async () => {
    const unitId = await makeUnit('S-U9');
    const base = futureBase(25);
    const lat = 21.1;
    const lng = -101.62;

    const trip = await insertTrip({
      unitId,
      startedAt: at(base, -20),
      closedAt: at(base, 30),
    });
    await insertVerdict(trip, 'completo');

    const pBefore = { at: at(base, -10), lat, lng };
    const pOpen = { at: at(base, 0), lat: lat + 0.01, lng };
    const pMid = { at: at(base, 10), lat: lat + 0.02, lng };
    const pNearClose = { at: at(base, 25), lat: lat + 0.03, lng };
    const pAfterClose = { at: at(base, 31), lat: lat + 0.035, lng };
    for (const point of [pBefore, pOpen, pMid, pNearClose, pAfterClose]) {
      await addPoint(unitId, point.at, point.lat, point.lng);
    }
    const fraction = (at(base, 30).getTime() - pNearClose.at.getTime()) /
      (pAfterClose.at.getTime() - pNearClose.at.getTime());
    const cut = {
      lat: pNearClose.lat + fraction * (pAfterClose.lat - pNearClose.lat),
      lng,
    };
    const expected = Math.round(
      haversineMeters(pOpen, pMid) +
        haversineMeters(pMid, pNearClose) +
        haversineMeters(pNearClose, cut),
    );

    const opening = await createLoad({
      unitId,
      liters: '20.00',
      costMxn: '500.00',
      isFull: true,
      occurredAt: at(base, 0).toISOString(),
    });
    expect(opening.statusCode, opening.body).toBe(201);
    const closing = await createLoad({
      unitId,
      liters: '25.00',
      costMxn: '625.00',
      isFull: true,
      occurredAt: at(base, 60).toISOString(),
    });
    expect(closing.statusCode, closing.body).toBe(201);
    const segmentId = (closing.json() as FuelLoadDetail).load.segmentId!;
    const detail = (
      await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/segments/${segmentId}`,
        cookies: supervisorCookie,
      })
    ).json() as FuelSegmentDetail;
    expect(detail.trips).toHaveLength(1);
    expect(detail.trips[0]).toMatchObject({
      tripId: trip,
      portion: 'despues_de_apertura',
      distanceM: expected,
    });
  });

  it('filtra tramos por combinación de unidad, estado, completitud, fecha local, límite y cursor', async () => {
    const unitId = await makeUnit('S-FILTRO1');
    const otherUnitId = await makeUnit('S-FILTRO2');
    const tieUnitId = await makeUnit('S-FILTRO3');

    const insertLoad = async (targetUnitId: string, at: string): Promise<string> =>
      (
        await pool.query<{ id: string }>(
          `INSERT INTO fuel_loads (
             unit_id, occurred_at, captured_at, captured_by, liters, cost_mxn, is_full, version
           )
           VALUES ($1, $2, $2, $3, 20.00, 500.00, true, 1)
           RETURNING id`,
          [targetUnitId, at, supervisorId],
        )
      ).rows[0]!.id;

    const insertSegment = async (input: {
      targetUnitId: string;
      openedAt: string;
      closedAt: string | null;
      status: 'abierto' | 'cerrado';
      completeness: 'sin_calcular' | 'completo' | 'incompleto';
      id?: string;
    }): Promise<string> => {
      const openedBy = await insertLoad(input.targetUnitId, input.openedAt);
      const closedBy = input.closedAt ? await insertLoad(input.targetUnitId, input.closedAt) : null;
      const closed = input.status === 'cerrado';
      return (
        await pool.query<{ id: string }>(
          `INSERT INTO fuel_segments (
             id, unit_id, opened_by_load_id, closed_by_load_id, opened_at, closed_at,
             status, liters, cost_mxn, completeness
           )
           VALUES (COALESCE($10::uuid, uuidv7()), $1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING id`,
          [
            input.targetUnitId,
            openedBy,
            closedBy,
            input.openedAt,
            input.closedAt,
            input.status,
            closed ? '20.00' : '0.00',
            closed ? '500.00' : '0.00',
            input.completeness,
            input.id ?? null,
          ],
        )
      ).rows[0]!.id;
    };

    // America/Mexico_City es UTC-6: la medianoche local del 2026-12-19 es 06:00Z.
    const s1 = await insertSegment({
      targetUnitId: unitId,
      openedAt: '2026-12-19T05:59:59.000Z',
      closedAt: '2026-12-19T08:00:00.000Z',
      status: 'cerrado',
      completeness: 'completo',
    });
    const s2 = await insertSegment({
      targetUnitId: unitId,
      openedAt: '2026-12-19T06:00:00.000Z',
      closedAt: '2026-12-19T09:00:00.000Z',
      status: 'cerrado',
      completeness: 'incompleto',
    });
    const s3 = await insertSegment({
      targetUnitId: unitId,
      openedAt: '2026-12-19T07:00:00.000Z',
      closedAt: '2026-12-19T10:00:00.000Z',
      status: 'cerrado',
      completeness: 'sin_calcular',
    });
    const s4 = await insertSegment({
      targetUnitId: unitId,
      openedAt: '2026-12-20T05:59:59.000Z',
      closedAt: '2026-12-20T06:30:00.000Z',
      status: 'cerrado',
      completeness: 'completo',
    });
    const s5 = await insertSegment({
      targetUnitId: unitId,
      openedAt: '2026-12-20T06:00:00.000Z',
      closedAt: null,
      status: 'abierto',
      completeness: 'sin_calcular',
    });
    const s6 = await insertSegment({
      targetUnitId: unitId,
      openedAt: '2026-12-20T07:00:00.000Z',
      closedAt: '2026-12-20T08:00:00.000Z',
      status: 'cerrado',
      completeness: 'incompleto',
    });
    const s7 = await insertSegment({
      targetUnitId: unitId,
      openedAt: '2026-12-20T08:00:00.000Z',
      closedAt: '2026-12-20T09:00:00.000Z',
      status: 'cerrado',
      completeness: 'completo',
    });
    const otherSegment = await insertSegment({
      targetUnitId: otherUnitId,
      openedAt: '2026-12-19T08:00:00.000Z',
      closedAt: '2026-12-19T09:00:00.000Z',
      status: 'cerrado',
      completeness: 'completo',
    });
    const tieLow = '01950000-0000-7000-8000-000000000101';
    const tieHigh = '01950000-0000-7000-8000-000000000102';
    await insertSegment({
      targetUnitId: tieUnitId,
      openedAt: '2026-12-20T12:00:00.000Z',
      closedAt: '2026-12-20T13:00:00.000Z',
      status: 'cerrado',
      completeness: 'completo',
      id: tieLow,
    });
    await insertSegment({
      targetUnitId: tieUnitId,
      openedAt: '2026-12-20T12:00:00.000Z',
      closedAt: '2026-12-20T13:00:00.000Z',
      status: 'cerrado',
      completeness: 'completo',
      id: tieHigh,
    });

    type SegmentList = {
      items: Array<{ id: string }>;
      nextCursor: string | null;
    };
    const list = async (query: string): Promise<SegmentList> => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/segments?${query}`,
        cookies: duenoCookie,
      });
      expect(res.statusCode, res.body).toBe(200);
      return res.json() as SegmentList;
    };

    const byUnit = await list(`unitId=${unitId}`);
    expect(byUnit.items.map((item) => item.id)).toEqual([s7, s6, s5, s4, s3, s2, s1]);
    expect(byUnit.nextCursor).toBeNull();

    const byOtherUnit = await list(`unitId=${otherUnitId}`);
    expect(byOtherUnit.items.map((item) => item.id)).toEqual([otherSegment]);

    const openOnly = await list(`unitId=${unitId}&status=abierto`);
    expect(openOnly.items.map((item) => item.id)).toEqual([s5]);

    const incompleteOnly = await list(`unitId=${unitId}&completeness=incompleto`);
    expect(incompleteOnly.items.map((item) => item.id)).toEqual([s6, s2]);
    const completeOnly = await list(`unitId=${unitId}&completeness=completo`);
    expect(completeOnly.items.map((item) => item.id)).toEqual([s7, s4, s1]);
    const pendingOnly = await list(`unitId=${unitId}&completeness=sin_calcular`);
    expect(pendingOnly.items.map((item) => item.id)).toEqual([s5, s3]);

    const tieAll = await list(`unitId=${tieUnitId}`);
    expect(tieAll.items.map((item) => item.id)).toEqual([tieHigh, tieLow]);
    const tieFirst = await list(`unitId=${tieUnitId}&limit=1`);
    expect(tieFirst.items.map((item) => item.id)).toEqual([tieHigh]);
    expect(tieFirst.nextCursor).toBe(tieHigh);
    const tieSecond = await list(`unitId=${tieUnitId}&limit=1&cursor=${tieFirst.nextCursor}`);
    expect(tieSecond.items.map((item) => item.id)).toEqual([tieLow]);
    expect(tieSecond.nextCursor).toBeNull();

    const day18 = await list(`unitId=${unitId}&from=2026-12-18&to=2026-12-18`);
    expect(day18.items.map((item) => item.id)).toEqual([s1]);
    const day19 = await list(`unitId=${unitId}&from=2026-12-19&to=2026-12-19`);
    expect(day19.items.map((item) => item.id)).toEqual([s4, s3, s2]);
    const day20 = await list(`unitId=${unitId}&from=2026-12-20&to=2026-12-20`);
    expect(day20.items.map((item) => item.id)).toEqual([s7, s6, s5]);

    const combinedQuery = `unitId=${unitId}&status=cerrado&completeness=completo&from=2026-12-19&to=2026-12-20&limit=1`;
    const combinedFirst = await list(combinedQuery);
    expect(combinedFirst.items.map((item) => item.id)).toEqual([s7]);
    expect(combinedFirst.nextCursor).toBe(s7);

    const combinedSecond = await list(`${combinedQuery}&cursor=${combinedFirst.nextCursor}`);
    expect(combinedSecond.items.map((item) => item.id)).toEqual([s4]);
    expect(combinedSecond.nextCursor).toBeNull();

    const cursorAtFrom = await list(`unitId=${unitId}&from=2026-12-19&cursor=${s2}`);
    expect(cursorAtFrom.items).toEqual([]);
    expect(cursorAtFrom.nextCursor).toBeNull();
    const cursorBeforeTo = await list(`unitId=${unitId}&to=2026-12-19&cursor=${s4}`);
    expect(cursorBeforeTo.items.map((item) => item.id)).toEqual([s3, s2, s1]);
    expect(cursorBeforeTo.nextCursor).toBeNull();

    const snapshotSegments = async () => {
      const unitIds = [unitId, otherUnitId, tieUnitId];
      const rows = await pool.query<{ row: unknown }>(
        `SELECT to_jsonb(s) AS row
           FROM fuel_segments s
          WHERE s.unit_id = ANY($1::uuid[])
          ORDER BY s.id`,
        [unitIds],
      );
      const trips = await pool.query<{ count: number }>(
        `SELECT count(*)::int AS count
           FROM fuel_segment_trips st
           JOIN fuel_segments s ON s.id = st.segment_id
          WHERE s.unit_id = ANY($1::uuid[])`,
        [unitIds],
      );
      const comparisons = await pool.query<{ count: number }>(
        `SELECT count(*)::int AS count
           FROM fuel_segment_comparisons c
           JOIN fuel_segments s ON s.id = c.segment_id
          WHERE s.unit_id = ANY($1::uuid[])`,
        [unitIds],
      );
      const requests = await pool.query<{ count: number }>(
        `SELECT count(*)::int AS count
           FROM fuel_segment_recalc_requests r
           JOIN fuel_segments s ON s.id = r.segment_id
          WHERE s.unit_id = ANY($1::uuid[])`,
        [unitIds],
      );
      return {
        rows: rows.rows,
        trips: trips.rows[0]!.count,
        comparisons: comparisons.rows[0]!.count,
        requests: requests.rows[0]!.count,
      };
    };
    const rowsBefore = await snapshotSegments();
    const invalidCases: Array<[string, string, string[]]> = [
      ['cursor mal formado', 'cursor=no-es-uuid', ['cursor']],
      ['cursor inexistente', `cursor=${crypto.randomUUID()}`, ['cursor']],
      ['cursor de unidad distinta', `unitId=${otherUnitId}&cursor=${s2}`, ['cursor']],
      ['cursor con estado distinto', `unitId=${unitId}&status=cerrado&cursor=${s5}`, ['cursor']],
      [
        'cursor con completitud distinta',
        `unitId=${unitId}&completeness=completo&cursor=${s2}`,
        ['cursor'],
      ],
      ['cursor fuera de from', `unitId=${unitId}&from=2026-12-20&cursor=${s2}`, ['cursor']],
      ['cursor fuera de to', `unitId=${unitId}&to=2026-12-19&cursor=${s7}`, ['cursor']],
      [
        'cursor en el borde superior de to',
        `unitId=${unitId}&to=2026-12-19&cursor=${s5}`,
        ['cursor'],
      ],
      ['rango invertido', 'from=2026-12-20&to=2026-12-19', ['from', 'to']],
      ['fecha con formato inválido', 'from=2026-2-3', ['from']],
      ['fecha de calendario inválida', 'from=2026-13-40', ['from']],
      ['to con calendario inválido', 'to=2026-02-30', ['to']],
      ['unitId inválido', 'unitId=no-es-uuid', ['unitId']],
      ['estado inválido', 'status=otro', ['status']],
      ['completitud inválida', 'completeness=otro', ['completeness']],
      ['límite cero', 'limit=0', ['limit']],
      ['límite excesivo', 'limit=201', ['limit']],
    ];
    for (const [label, query, fields] of invalidCases) {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/segments?${query}`,
        cookies: duenoCookie,
      });
      expect(res.statusCode, `${label}: ${res.body}`).toBe(400);
      expect(res.json().code, label).toBe('VALIDATION_ERROR');
      for (const field of fields) {
        expect(res.json().fields?.[field], `${label} field ${field}`).toBeTruthy();
      }
    }
    expect(await snapshotSegments()).toEqual(rowsBefore);
  });
});
