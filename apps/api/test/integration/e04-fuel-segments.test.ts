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
      comparison: null,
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
      startedAt: at(base, 20),
      closedAt: at(base, 50),
    });
    const withoutVerdict = await insertTrip({
      unitId,
      startedAt: at(base, 60),
      closedAt: at(base, 90),
    });
    const evaluatedAt = new Date('2026-12-15T10:00:00.000Z');
    await insertVerdict(withVerdict, 'completo', { evaluatedAt });

    await addPoint(unitId, at(base, 20), lat, lng);
    await addPoint(unitId, at(base, 50), lat + 0.01, lng);
    await addPoint(unitId, at(base, 60), lat, lng);
    await addPoint(unitId, at(base, 90), lat + 0.02, lng);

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

    const verdicts = await pool.query<{
      trip_id: string;
      verdict: string;
      evaluated_at: Date;
    }>(
      `SELECT trip_id, verdict, evaluated_at
         FROM trip_verdicts
        WHERE trip_id = ANY($1::uuid[])
        ORDER BY trip_id`,
      [[withVerdict, withoutVerdict]],
    );
    expect(verdicts.rows).toHaveLength(1);
    expect(verdicts.rows[0]!.trip_id).toBe(withVerdict);
    expect(verdicts.rows[0]!.verdict).toBe('completo');
    expect(new Date(verdicts.rows[0]!.evaluated_at).getTime()).toBe(evaluatedAt.getTime());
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
    expect(detail.trips).toHaveLength(2);
    expect(detail.segment.completeness).toBe('incompleto');
    expect(detail.segment.incompleteReasons).toEqual([
      { code: 'viaje_sin_veredicto', tripId: withoutVerdict, detail: null },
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
  });
});
