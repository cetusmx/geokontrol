import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { SESSION_COOKIE_NAME } from '../../src/auth/session.js';
import { getTodayInTimezone, dayRangeInTimezone } from '@geokontrol/core';
import { ensureTelemetryPartitions } from '@geokontrol/telemetry';
import {
  runPendingCloseCheck,
  runUnclosedTripCheck,
  runVerdictFreezeCheck,
} from '../../../worker/src/daily.js';
import {
  TEST_DB_URL,
  createIntegrationEnvironment,
  createSessionUser,
  cookieFor,
  type IntegrationEnvironment,
  addCorralonEntry,
  addCorralonExit,
  addDeliveryStop,
  addStopEntry,
  closeForCleanup,
  createOperator,
  createTrip,
  createUnitWithDevice,
  ensureCompanyCenter,
  ensureCorralon,
  insertPoint,
  nextTripNumber,
  tripRow,
  verdictOf,
} from '../support/index.js';

describe.skipIf(!TEST_DB_URL)('PostgreSQL 18 integration & concurrency suite — E05 jornada, cierre y veredicto', () => {
  let env!: IntegrationEnvironment;
  let pool: Pool;
  let app: FastifyInstance;

  beforeAll(async () => {
    env = await createIntegrationEnvironment();
    pool = env.pool;
    app = env.app;
  }, 120_000);

  afterAll(async () => {
    await env?.close();
  }, 30_000);

  describe('Telemetría: jornada de la unidad y viaje en vivo (E05-REQ-40..46)', () => {
    const TZ = 'America/Mexico_City';
    const CENTER = { lat: 21.1219, lng: -101.6824 };

    /** Respuesta de `/route` que usa el doble salvo en las pruebas de fallo. */
    const defaultRouteResponse = () =>
      new Response(
        JSON.stringify({
          code: 'Ok',
          routes: [{ duration: 1800, distance: 15200 }],
          waypoints: [{ distance: 8 }, { distance: 35 }],
        }),
        { status: 200 },
      );

    let supervisorCookie: string;
    let ownerCookie: string;
    let vendorCookie: string;
    let userId: string;
    let unitId: string;
    let assignedUnitId: string;
    let operatorId: string;
    let closedTripId: string;
    let closedTripNumber: number;
    let liveTripId: string;
    let assignedTripId: string;
    let stop1: string;
    let stop2: string;
    let day: string;
    let dayFrom: Date;
    let dayTo: Date;
    let plannedStopEta: Date;
    let plannedRouteSnapshot: Record<string, unknown>;

    async function createJourneyUnit(code: string): Promise<string> {
      const res = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate) VALUES ($1, $2) RETURNING id`,
        [code, `${code}-PL`],
      );
      return res.rows[0]!.id;
    }




    beforeAll(async () => {
      // El doble de OSRM es compartido con las suites anteriores: esta historia
      // fija el suyo (ruta de treinta minutos y quince kilómetros).
      env.osrmMockHandler = async () => defaultRouteResponse();

      const supervisor = await createSessionUser(pool, {
        username: 'j.supervisor',
        fullName: 'Supervisora de Jornada',
        role: 'supervisor',
        password: 'JornadaSupervisor123!',
      });
      userId = supervisor.userId;
      supervisorCookie = supervisor.cookie;

      ownerCookie = (
        await createSessionUser(pool, {
          username: 'j.dueno',
          fullName: 'Dueño de Jornada',
          role: 'dueno',
          password: 'JornadaSupervisor123!',
        })
      ).cookie;

      vendorCookie = (
        await createSessionUser(pool, {
          username: 'j.vendedor',
          fullName: 'Vendedor de Jornada',
          role: 'vendedor',
          password: 'JornadaSupervisor123!',
        })
      ).cookie;

      unitId = await createJourneyUnit('TEL-JRN-01');
      assignedUnitId = await createJourneyUnit('TEL-JRN-02');
      operatorId = await createOperator(pool, 'Operador de Jornada');

      day = getTodayInTimezone(TZ);
      const range = dayRangeInTimezone(TZ, day);
      dayFrom = new Date(range.from);
      dayTo = new Date(range.to);
      const at = (hoursFrom: number, extraMinutes = 0) =>
        new Date(dayFrom.getTime() + hoursFrom * 3_600_000 + extraMinutes * 60_000);

      // Viaje cerrado del día, con su plan vigente.
      const baseTripNumber = await nextTripNumber(pool, day);
      const closed = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, closed_at, created_by
         )
         VALUES ($1::date, $6, $2, $3, 'cerrado', $4, $5, $4, $5, $7)
         RETURNING id`,
        [day, unitId, operatorId, at(8), at(12), baseTripNumber, userId],
      );
      closedTripId = closed.rows[0]!.id;
      closedTripNumber = baseTripNumber;

      const routeGeometry = [
        { lat: CENTER.lat, lng: CENTER.lng },
        { lat: CENTER.lat + 0.01, lng: CENTER.lng + 0.01 },
      ];
      const routeLegs = [
        { fromSequence: null, toSequence: 1, durationSeconds: 600, distanceMeters: 4200 },
        { fromSequence: 1, toSequence: null, durationSeconds: 700, distanceMeters: 4300 },
      ];
      await pool.query(
        `INSERT INTO trip_planned_routes (
           trip_id, version, is_current, order_mode, osrm_service, geometry, legs,
           total_duration_seconds, total_distance_meters, service_seconds, computed_at
         )
         VALUES ($1, 1, true, 'propuesto', 'trip', $2::jsonb, $3::jsonb, 1300, 8500, 900, $4)`,
        [closedTripId, JSON.stringify(routeGeometry), JSON.stringify(routeLegs), at(7)],
      );

      // Viaje en curso con dos paradas con pin y una ruta vigente.
      const live = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, created_by
         )
         VALUES ($1::date, $6, $2, $3, 'en_curso', $4, $5, $4, $7)
         RETURNING id`,
        [
          day,
          unitId,
          operatorId,
          new Date(Date.now() - 60 * 60_000),
          new Date(Date.now() + 3 * 60 * 60_000),
          baseTripNumber + 1,
          userId,
        ],
      );
      liveTripId = live.rows[0]!.id;

      plannedStopEta = new Date(Date.now() + 5 * 60_000);
      const stops = await pool.query<{ id: string; sequence: number }>(
        `INSERT INTO trip_stops (trip_id, sequence, stop_type, lat, lng, service_minutes, eta_at)
         VALUES ($1, 1, 'entrega', $2, $3, 15, $4),
                ($1, 2, 'entrega', $5, $6, 15, $7)
         RETURNING id, sequence`,
        [
          liveTripId,
          CENTER.lat + 0.01,
          CENTER.lng + 0.01,
          plannedStopEta,
          CENTER.lat + 0.02,
          CENTER.lng + 0.02,
          new Date(Date.now() + 60 * 60_000),
        ],
      );
      const bySequence = new Map(
        stops.rows.map((row) => [Number(row.sequence), row.id] as const),
      );
      stop1 = bySequence.get(1)!;
      stop2 = bySequence.get(2)!;

      plannedRouteSnapshot = {
        version: 1,
        geometry: JSON.stringify(routeGeometry),
      };
      await pool.query(
        `INSERT INTO trip_planned_routes (
           trip_id, version, is_current, order_mode, osrm_service, geometry, legs,
           total_duration_seconds, total_distance_meters, service_seconds, computed_at
         )
         VALUES ($1, 1, true, 'propuesto', 'trip', $2::jsonb, $3::jsonb, 1800, 15200, 900, $4)`,
        [liveTripId, JSON.stringify(routeGeometry), JSON.stringify(routeLegs), at(6)],
      );

      // Viaje asignado de otra unidad: no ha salido, su trayectoria va vacía.
      const assigned = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, created_by
         )
         VALUES ($1::date, $6, $2, $3, 'asignado', $4, $5)
         RETURNING id`,
        [day, assignedUnitId, operatorId, at(16), userId, baseTripNumber + 2],
      );
      assignedTripId = assigned.rows[0]!.id;
      await pool.query(
        `INSERT INTO trip_stops (trip_id, sequence, stop_type, lat, lng, service_minutes, eta_at)
         VALUES ($1, 1, 'entrega', $2, $3, 15, $4)`,
        [assignedTripId, CENTER.lat + 0.01, CENTER.lng + 0.01, at(17)],
      );

      // Hechos del día: dos puntos del localizador, un cruce de geocerca, una
      // alerta y una entrada de bitácora.
      const pointA = await insertPoint(pool, { unitId, at: at(8, 2) }, { center: CENTER, speedKmh: 30 });
      await insertPoint(pool, { unitId, at: at(8, 3), lat: CENTER.lat + 0.001 }, { center: CENTER, speedKmh: 30 });
      await pool.query(
        `INSERT INTO geofence_events (
           unit_id, trip_id, geofence_kind, geofence_key, event, origin_time, point_id
         )
         VALUES ($1, $2, 'corredor', $3, 'entrada', $4, $5)`,
        [unitId, closedTripId, `corredor:${closedTripId}:1`, at(8, 4), pointA],
      );
      const seq = await pool.query<{ last_seq: string }>(
        `UPDATE telemetry_stream_seq SET last_seq = last_seq + 1 WHERE id = 1 RETURNING last_seq`,
      );
      await pool.query(
        `INSERT INTO alerts (
           type, status, unit_id, trip_id, trip_stop_id, opened_at, origin_time, dedupe_key, detail, seq
         )
         VALUES ('demora', 'activa', $1, $2, $3, $4, $4, $5, '{}'::jsonb, $6)`,
        [
          unitId,
          closedTripId,
          stop1,
          at(8, 5),
          `demora:${closedTripId}:${stop1}`,
          Number(seq.rows[0]!.last_seq),
        ],
      );
      await pool.query(
        `INSERT INTO dispatch_events (entity_type, entity_id, event_type, payload, author_id, created_at)
         VALUES ('trip', $1, 'trip_started', '{"source":"manual"}'::jsonb, $2, $3)`,
        [closedTripId, userId, at(8, 1)],
      );

      // Puntos del viaje en curso y la posición viva de la unidad.
      const trackFrom = new Date(Date.now() - 60 * 60_000);
      await insertPoint(pool, { unitId, at: new Date(trackFrom.getTime() + 5 * 60_000) }, { center: CENTER, speedKmh: 30 });
      await insertPoint(pool, {
        unitId,
        at: new Date(trackFrom.getTime() + 10 * 60_000),
        lat: CENTER.lat + 0.002,
      }, { center: CENTER, speedKmh: 30 });
      const liveAt = new Date(Date.now() - 2 * 60_000);
      const livePoint = await insertPoint(pool, {
        unitId,
        at: liveAt,
        lat: CENTER.lat + 0.01,
        lng: CENTER.lng + 0.01,
      }, { center: CENTER, speedKmh: 30 });
      await pool.query(
        `INSERT INTO unit_live_position (
           unit_id, lat, lng, origin_time, source, speed_kmh, point_id, seq
         )
         VALUES ($1, $2, $3, $4, 'localizador', 30, $5, 1)`,
        [unitId, CENTER.lat + 0.01, CENTER.lng + 0.01, liveAt, livePoint],
      );
    });

    it('compone la jornada del día y la ordena por hora de origen (E05-REQ-40)', async () => {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/units/${unitId}/journey?date=${day}`,
        cookies: cookieFor(ownerCookie),
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.date).toBe(day);
      expect(body.unit).toMatchObject({ id: unitId, code: 'TEL-JRN-01' });

      // Los dos viajes del día operativo, con su plan y sin cierre ni veredicto
      // inventados: la columna y la tabla llegan con la historia del cierre.
      expect(body.trips).toHaveLength(2);
      const closed = body.trips.find((trip: { tripId: string }) => trip.tripId === closedTripId);
      expect(closed).toMatchObject({
        tripNumber: closedTripNumber,
        status: 'cerrado',
        closeSource: null,
        verdict: null,
      });
      expect(closed.plannedRoute).toMatchObject({
        totalDistanceMeters: 8500,
        geometry: expect.any(Array),
      });

      // Los hechos del día, en el orden que compuso el backend.
      const stamps = body.entries.map((entry: { originTime: string }) =>
        Date.parse(entry.originTime),
      );
      expect(stamps).toEqual([...stamps].sort((left, right) => left - right));
      const kinds = body.entries.map((entry: { kind: string }) => entry.kind);
      expect(kinds).toEqual(
        expect.arrayContaining(['viaje', 'bitacora', 'punto', 'geocerca', 'alerta']),
      );
      const bitacora = body.entries.find((entry: { kind: string }) => entry.kind === 'bitacora');
      expect(bitacora.payload).toMatchObject({ eventType: 'trip_started', tripId: closedTripId });
      const geofence = body.entries.find((entry: { kind: string }) => entry.kind === 'geocerca');
      expect(geofence.payload).toMatchObject({ geofenceKind: 'corredor', event: 'entrada' });
      const alert = body.entries.find((entry: { kind: string }) => entry.kind === 'alerta');
      expect(alert.payload).toMatchObject({
        type: 'demora',
        status: 'activa',
        unitCode: 'TEL-JRN-01',
      });

      // Presencia y trazo: cada punto declara su fuente (INV-1).
      expect(body.points.length).toBeGreaterThanOrEqual(2);
      for (const point of body.points) {
        expect(point.source).toBe('localizador');
        expect(point.valid).toBe(true);
      }
      expect(body.summary.pointCount).toBe(body.points.length);
      expect(body.summary.distanceMeters).toBeGreaterThan(0);
      expect(Date.parse(body.summary.firstAt)).toBeLessThanOrEqual(
        Date.parse(body.summary.lastAt),
      );
    });

    it('responde la jornada de treinta días sembrados en menos de un segundo (E05-REQ-41)', async () => {
      const perfUnit = await createJourneyUnit('TEL-JRN-30');
      const partitionClient = await pool.connect();
      try {
        await ensureTelemetryPartitions(partitionClient, {
          now: new Date(dayFrom.getTime() - 35 * 24 * 3_600_000),
          ahead: 2,
        });
      } finally {
        partitionClient.release();
      }

      const from = new Date(dayFrom.getTime() - 29 * 24 * 3_600_000);
      // Treinta días con las dos fuentes: un localizador por minuto y un
      // teléfono cada dos minutos, 40 s después y ~30 m al norte del localizador
      // (el par que la deduplicación de lectura tiene que resolver).
      const inserted = await pool.query<{ localizador: string; telefono: string }>(
        `WITH localizador AS (
           INSERT INTO telemetry_points (
             unit_id, source, origin_time, lat, lng, speed_kmh, valid, content_hash
           )
           SELECT $1, 'localizador', ts, $4, $5, 30, true,
                  sha256(convert_to(ts::text || ':jornada-30d-localizador', 'UTF8'))
             FROM generate_series(
                    $2::timestamptz, $3::timestamptz - interval '1 minute', interval '1 minute'
                  ) ts
           RETURNING 1
         ), telefono AS (
           INSERT INTO telemetry_points (
             unit_id, source, origin_time, lat, lng, speed_kmh, valid, content_hash
           )
           SELECT $1, 'telefono', ts + interval '40 seconds', $4::numeric + 0.00027, $5, 0, true,
                  sha256(convert_to(ts::text || ':jornada-30d-telefono', 'UTF8'))
             FROM generate_series(
                    $2::timestamptz, $3::timestamptz - interval '1 minute', interval '2 minutes'
                  ) ts
           RETURNING 1
         )
         SELECT (SELECT count(*) FROM localizador)::text AS localizador,
                (SELECT count(*) FROM telefono)::text AS telefono`,
        [perfUnit, from, dayTo, CENTER.lat, CENTER.lng],
      );
      // Un punto por minuto y su corroboración cada dos minutos.
      expect(Number(inserted.rows[0]!.localizador)).toBe(30 * 1440);
      expect(Number(inserted.rows[0]!.telefono)).toBe(30 * 720);

      // Dos alertas del día, para que la jornada también componga esa fuente.
      const alertSeq = await pool.query<{ last_seq: string }>(
        `UPDATE telemetry_stream_seq SET last_seq = last_seq + 2 WHERE id = 1 RETURNING last_seq`,
      );
      const firstAlertSeq = Number(alertSeq.rows[0]!.last_seq) - 1;
      for (const [index, offsetMinutes] of [60, 600].entries()) {
        await pool.query(
          `INSERT INTO alerts (
             type, status, unit_id, opened_at, origin_time, dedupe_key, detail, seq
           )
           VALUES ('demora', 'activa', $1, $2, $2, $3, '{}'::jsonb, $4)`,
          [
            perfUnit,
            new Date(dayFrom.getTime() + offsetMinutes * 60_000),
            `demora:perf:${day}:${index}`,
            firstAlertSeq + index,
          ],
        );
      }

      const url = `/api/v1/telemetry/units/${perfUnit}/journey?date=${day}`;
      // Calentamiento: la primera lectura paga la preparación de la consulta.
      const warm = await app.inject({
        method: 'GET',
        url,
        cookies: cookieFor(supervisorCookie),
      });
      expect(warm.statusCode).toBe(200);

      const started = performance.now();
      const response = await app.inject({
        method: 'GET',
        url,
        cookies: cookieFor(supervisorCookie),
      });
      const elapsedMs = performance.now() - started;

      expect(response.statusCode).toBe(200);
      // El día consultado tiene sus 1 440 puntos y la lectura queda por debajo
      // del segundo, medida en el servidor.
      expect(response.json().summary.pointCount).toBe(1440);
      expect(elapsedMs, `jornada de 30 días en ${Math.round(elapsedMs)} ms`).toBeLessThan(1000);

      // La deduplicación se aplicó también en el volumen: los teléfonos quedan
      // como corroboración y solo los localizadores aportan presencia.
      const body = response.json();
      const phones = body.entries.filter(
        (entry: { kind: string; payload: Record<string, unknown> }) =>
          entry.kind === 'punto' && entry.payload.source === 'telefono',
      );
      expect(phones).toHaveLength(720);
      expect(phones.every((entry: { payload: Record<string, unknown> }) => entry.payload.preferred === false)).toBe(true);
      expect(
        body.points.every((point: { source: string }) => point.source === 'localizador'),
      ).toBe(true);
      // Y la jornada compone la fuente de alertas del día.
      expect(body.entries.filter((entry: { kind: string }) => entry.kind === 'alerta')).toHaveLength(2);
    });

    it('muestra el punto del teléfono cubierto como corroboración, cruzando el borde del día (E05-REQ-43)', async () => {
      const edgeUnit = await createJourneyUnit('TEL-JRN-EDGE');
      const phoneAt = new Date(dayTo.getTime() - 30_000); // 23:59:30 local
      const localizerAt = new Date(dayTo.getTime() + 10_000); // 00:00:10 local del día siguiente
      await insertPoint(pool, { unitId: edgeUnit, at: phoneAt, source: 'telefono' }, { center: CENTER, speedKmh: 30 });
      await insertPoint(pool, {
        unitId: edgeUnit,
        at: localizerAt,
        lat: CENTER.lat + 0.00027, // ~30 m al norte
      }, { center: CENTER, speedKmh: 30 });

      const today = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/units/${edgeUnit}/journey?date=${day}`,
        cookies: cookieFor(supervisorCookie),
      });
      expect(today.statusCode).toBe(200);
      const todayBody = today.json();
      // El localizador que cubre el punto está fuera del día: no entra como
      // presencia, pero el punto del teléfono no desaparece (AD-31).
      expect(todayBody.points).toHaveLength(0);
      expect(todayBody.summary.pointCount).toBe(0);
      const puntos = todayBody.entries.filter(
        (entry: { kind: string }) => entry.kind === 'punto',
      );
      expect(puntos).toHaveLength(1);
      expect(puntos[0].payload).toMatchObject({ source: 'telefono', preferred: false });

      const nextDay = getTodayInTimezone(TZ, new Date(dayTo.getTime() + 3_600_000));
      const tomorrow = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/units/${edgeUnit}/journey?date=${nextDay}`,
        cookies: cookieFor(supervisorCookie),
      });
      expect(tomorrow.statusCode).toBe(200);
      expect(tomorrow.json().points).toHaveLength(1);
      expect(tomorrow.json().points[0].source).toBe('localizador');
    });

    it('devuelve la trayectoria del viaje por hora de origen y vacía la de un asignado (E05-REQ-42)', async () => {
      const track = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${liveTripId}/track`,
        cookies: cookieFor(supervisorCookie),
      });
      expect(track.statusCode).toBe(200);
      const points = track.json().points as Array<{ at: string; source: string }>;
      expect(points.length).toBeGreaterThanOrEqual(2);
      const stamps = points.map((point) => Date.parse(point.at));
      expect(stamps).toEqual([...stamps].sort((left, right) => left - right));
      expect(points.every((point) => point.source === 'localizador')).toBe(true);

      const assigned = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${assignedTripId}/track`,
        cookies: cookieFor(supervisorCookie),
      });
      expect(assigned.statusCode).toBe(200);
      expect(assigned.json().points).toEqual([]);
    });

    it('escribe el ETA vivo en su proyección sin tocar el plan ni pisar la parada (E05-REQ-44, E05-REQ-46)', async () => {
      // Sin fila previa: la parada viva se deriva de la evidencia.
      await pool.query(`DELETE FROM trip_live WHERE trip_id = $1`, [liveTripId]);

      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${liveTripId}/live`,
        cookies: cookieFor(supervisorCookie),
      });
      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.nextStopId).toBe(stop1);
      expect(body.distanceRemainingM).toBe(15200);
      expect(body.etaAt).toBeTruthy();
      expect(body.computedAt).toBeTruthy();
      expect(body.coverageRatio).toBeNull();
      expect(body.verdict).toBeNull();
      // Llegada proyectada treinta minutos después, plan a cinco: 25 de demora
      // contra el umbral de veinte de E02.
      expect(body.delayMinutes).toBeGreaterThanOrEqual(24);
      expect(body.delayMinutes).toBeLessThanOrEqual(26);

      const live = await pool.query<{
        next_stop_id: string;
        eta_at: Date;
        computed_at: Date;
        seq: string;
      }>(`SELECT next_stop_id, eta_at, computed_at, seq FROM trip_live WHERE trip_id = $1`, [
        liveTripId,
      ]);
      expect(live.rows).toHaveLength(1);
      expect(live.rows[0]!.next_stop_id).toBe(stop1);
      expect(Number(live.rows[0]!.seq)).toBeGreaterThan(0);

      // El plan no se movió (INV-10).
      const stop = await pool.query<{ eta_at: Date }>(
        `SELECT eta_at FROM trip_stops WHERE id = $1`,
        [stop1],
      );
      expect(new Date(stop.rows[0]!.eta_at).getTime()).toBe(plannedStopEta.getTime());
      const route = await pool.query<{ version: number; geometry: unknown }>(
        `SELECT version, geometry FROM trip_planned_routes WHERE trip_id = $1`,
        [liveTripId],
      );
      expect(route.rows).toHaveLength(1);
      expect(Number(route.rows[0]!.version)).toBe(plannedRouteSnapshot.version);
      expect(JSON.stringify(route.rows[0]!.geometry)).toBe(plannedRouteSnapshot.geometry);

      // La 5.3 avanzó la parada: la lectura la conserva y recalcula sobre ella
      // en vez de retroceder a la anterior.
      await pool.query(
        `UPDATE trip_live
            SET next_stop_id = $2,
                computed_at = now() - interval '2 minutes'
          WHERE trip_id = $1`,
        [liveTripId, stop2],
      );
      const advanced = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${liveTripId}/live`,
        cookies: cookieFor(supervisorCookie),
      });
      expect(advanced.statusCode).toBe(200);
      expect(advanced.json().nextStopId).toBe(stop2);
      const kept = await pool.query<{ next_stop_id: string }>(
        `SELECT next_stop_id FROM trip_live WHERE trip_id = $1`,
        [liveTripId],
      );
      expect(kept.rows[0]!.next_stop_id).toBe(stop2);
    });

    it('no recalcula dentro de sesenta segundos sin movimiento y sí tras doscientos metros (E05-REQ-45)', async () => {
      const original = env.osrmMockHandler;
      let calls = 0;
      env.osrmMockHandler = async () => {
        calls += 1;
        return defaultRouteResponse();
      };
      try {
        // Vuelve a la parada 1 y a un cálculo limpio.
        await pool.query(
          `UPDATE trip_live SET next_stop_id = $2, computed_at = NULL WHERE trip_id = $1`,
          [liveTripId, stop1],
        );
        const first = await app.inject({
          method: 'GET',
          url: `/api/v1/telemetry/trips/${liveTripId}/live`,
          cookies: cookieFor(supervisorCookie),
        });
        expect(first.statusCode).toBe(200);
        expect(calls).toBe(1);
        const firstComputedAt = first.json().computedAt;
        const firstSeq = first.json().seq;

        // Dos consultas sin movimiento: no hay ruta nueva ni escritura nueva.
        const second = await app.inject({
          method: 'GET',
          url: `/api/v1/telemetry/trips/${liveTripId}/live`,
          cookies: cookieFor(supervisorCookie),
        });
        expect(second.statusCode).toBe(200);
        expect(calls).toBe(1);
        expect(second.json().computedAt).toBe(firstComputedAt);
        expect(second.json().seq).toBe(firstSeq);

        // La unidad se movió ~250 m: el cálculo se rehace desde la posición nueva.
        await pool.query(
          `UPDATE unit_live_position
              SET lat = lat + 0.00225,
                  origin_time = $2
            WHERE unit_id = $1`,
          [unitId, new Date(Date.now() - 60_000)],
        );
        const third = await app.inject({
          method: 'GET',
          url: `/api/v1/telemetry/trips/${liveTripId}/live`,
          cookies: cookieFor(supervisorCookie),
        });
        expect(third.statusCode).toBe(200);
        expect(calls).toBe(2);
        expect(Date.parse(third.json().computedAt)).toBeGreaterThan(
          Date.parse(firstComputedAt),
        );
        expect(third.json().seq).toBeGreaterThan(firstSeq);
      } finally {
        env.osrmMockHandler = original;
      }
    });

    it('conserva el último ETA guardado cuando OSRM no responde (INV-9)', async () => {
      const original = env.osrmMockHandler;
      env.osrmMockHandler = async () =>
        new Response(JSON.stringify({ code: 'NoRoute' }), { status: 400 });
      try {
        const before = await pool.query<{ eta_at: Date; distance_remaining_m: number }>(
          `SELECT eta_at, distance_remaining_m FROM trip_live WHERE trip_id = $1`,
          [liveTripId],
        );
        const storedEta = new Date(before.rows[0]!.eta_at);

        // Se mueve otra vez para forzar el recálculo, que ahora falla.
        await pool.query(
          `UPDATE unit_live_position
              SET lat = lat + 0.00225,
                  origin_time = $2
            WHERE unit_id = $1`,
          [unitId, new Date(Date.now() - 30_000)],
        );

        const response = await app.inject({
          method: 'GET',
          url: `/api/v1/telemetry/trips/${liveTripId}/live`,
          cookies: cookieFor(supervisorCookie),
        });
        expect(response.statusCode).toBe(200);
        // La foto guardada se devuelve intacta, con su hora de cálculo.
        expect(new Date(response.json().etaAt).getTime()).toBe(storedEta.getTime());
        expect(response.json().distanceRemainingM).toBe(15200);
        expect(response.json().computedAt).toBeTruthy();

        const after = await pool.query<{ eta_at: Date }>(
          `SELECT eta_at FROM trip_live WHERE trip_id = $1`,
          [liveTripId],
        );
        expect(new Date(after.rows[0]!.eta_at).getTime()).toBe(storedEta.getTime());
      } finally {
        env.osrmMockHandler = original;
      }
    });

    it('no desliza la sesión al leer el viaje en vivo (AD-14, AD-33)', async () => {
      const sessionRow = async () => {
        const res = await pool.query<{ last_activity_at: Date; expires_at: Date }>(
          `SELECT last_activity_at, expires_at
             FROM sessions
            WHERE user_id = $1 AND revoked_at IS NULL
            ORDER BY created_at DESC
            LIMIT 1`,
          [userId],
        );
        return res.rows[0]!;
      };

      const before = await sessionRow();
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${liveTripId}/live`,
        cookies: cookieFor(supervisorCookie),
      });
      expect(response.statusCode).toBe(200);
      const after = await sessionRow();
      // La tarjeta relee cada minuto: `session_peek` valida sin extender la
      // sesión ni tocar su última actividad.
      expect(after.expires_at).toEqual(before.expires_at);
      expect(after.last_activity_at).toEqual(before.last_activity_at);
    });

    it('corta la trayectoria de un viaje cerrado en su hora de cierre (E05-REQ-42)', async () => {
      // Viaje cerrado propio, anclado a la mañana local del día consultado: la
      // salida y el cierre quedan dentro del día aunque la corrida empiece de
      // madrugada.
      const trackUnit = await createJourneyUnit('TEL-JRN-CLOSED');
      const trackTripNumber = await nextTripNumber(pool, day);
      const startedAt = new Date(dayFrom.getTime() + 9 * 3_600_000);
      const closedAt = new Date(dayFrom.getTime() + 11 * 3_600_000);
      const closed = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, closed_at, created_by
         )
         VALUES ($1::date, $6, $2, $3, 'cerrado', $4, $5, $4, $5, $7)
         RETURNING id`,
        [day, trackUnit, operatorId, startedAt, closedAt, trackTripNumber, userId],
      );
      const trackTripId = closed.rows[0]!.id;

      await insertPoint(pool, { unitId: trackUnit, at: new Date(startedAt.getTime() + 10 * 60_000) }, { center: CENTER, speedKmh: 30 });
      await insertPoint(pool, { unitId: trackUnit, at: new Date(closedAt.getTime() - 1_000) }, { center: CENTER, speedKmh: 30 });
      // Los dos puntos siguientes son de la unidad, no de su trayectoria.
      await insertPoint(pool, { unitId: trackUnit, at: closedAt }, { center: CENTER, speedKmh: 30 });
      await insertPoint(pool, { unitId: trackUnit, at: new Date(closedAt.getTime() + 90 * 60_000) }, { center: CENTER, speedKmh: 30 });

      const track = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${trackTripId}/track`,
        cookies: cookieFor(supervisorCookie),
      });
      expect(track.statusCode).toBe(200);
      expect(track.json().points.map((point: { at: string }) => point.at)).toEqual([
        new Date(startedAt.getTime() + 10 * 60_000).toISOString(),
        new Date(closedAt.getTime() - 1_000).toISOString(),
      ]);
    });

    it('sirve la jornada de una unidad dada de baja y solo da 404 si no existe (E05-REQ-40)', async () => {
      const retiredUnit = await createJourneyUnit('TEL-JRN-BAJA');
      await insertPoint(pool, {
        unitId: retiredUnit,
        at: new Date(dayFrom.getTime() + 10 * 3_600_000),
      }, { center: CENTER, speedKmh: 30 });
      await pool.query(`UPDATE units SET is_active = false WHERE id = $1`, [retiredUnit]);

      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/units/${retiredUnit}/journey?date=${day}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(response.statusCode).toBe(200);
      const body = response.json();
      // La historia se conserva: la unidad sale del catálogo con `isActive`
      // falso, no como si no existiera.
      expect(body.unit).toMatchObject({ id: retiredUnit, code: 'TEL-JRN-BAJA', isActive: false });
      expect(body.points).toHaveLength(1);

      const missing = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/units/01960000-0000-7000-8000-0000000000ff/journey',
        cookies: cookieFor(ownerCookie),
      });
      expect(missing.statusCode).toBe(404);
      expect(missing.json().code).toBe('TELEMETRY_UNIT_UNKNOWN');
    });

    it('usa el índice de alertas por unidad y hora de origen en la jornada (E05-REQ-41)', async () => {
      const index = await pool.query<{ indexdef: string }>(
        `SELECT indexdef FROM pg_indexes
          WHERE schemaname = 'public'
            AND tablename = 'alerts'
            AND indexname = 'alerts_unit_time_idx'`,
      );
      expect(index.rows).toHaveLength(1);
      expect(index.rows[0]!.indexdef).toContain('(unit_id, origin_time DESC)');

      // El planificador puede servir la ventana de la jornada con ese índice.
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SET LOCAL enable_seqscan = off');
        const plan = await client.query<{ 'QUERY PLAN': string }>(
          `EXPLAIN SELECT id
             FROM alerts
            WHERE unit_id = $1
              AND origin_time >= $2
              AND origin_time < $3`,
          [unitId, dayFrom, dayTo],
        );
        expect(plan.rows.map((row) => row['QUERY PLAN']).join('\n')).toContain(
          'alerts_unit_time_idx',
        );
      } finally {
        await client.query('ROLLBACK');
        client.release();
      }
    });

    it('niega la jornada, la trayectoria y el viaje en vivo al vendedor (INV-15)', async () => {
      const requests = [
        `/api/v1/telemetry/units/${unitId}/journey?date=${day}`,
        `/api/v1/telemetry/trips/${liveTripId}/track`,
        `/api/v1/telemetry/trips/${liveTripId}/live`,
      ];
      for (const url of requests) {
        const response = await app.inject({
          method: 'GET',
          url,
          cookies: cookieFor(vendorCookie),
        });
        expect(response.statusCode).toBe(403);
        expect(response.json().code).toBe('FORBIDDEN');
      }
    });
  });

  /* ------------------------------------------------------------------ *
   * E05-S5 — Cierre del viaje y veredicto de continuidad (E05-REQ-47..60)
   * ------------------------------------------------------------------ */


  describe('Cierre del viaje y veredicto (E05-REQ-47..60)', () => {
    const TZ = 'America/Mexico_City';
    const INTERNAL_TOKEN = 'itest-internal-token';
    const CENTER = { lat: 21.10421, lng: -101.62184 };
    const HOUR = 3_600_000;

    let supervisorCookie: string;
    let ownerCookie: string;
    let userId: string;
    let operatorId: string;
    let corralonId: string;
    let imeiSeq = 0;


    function forwarded(fixTime: string, imei: string, position: Record<string, unknown> = {}) {
      return {
        device: { id: 42, uniqueId: imei },
        position: {
          id: 918273,
          deviceId: 42,
          fixTime,
          latitude: CENTER.lat,
          longitude: CENTER.lng,
          speed: 0,
          course: 0,
          valid: true,
          ...position,
        },
      };
    }

    async function push(payload: unknown) {
      return app.inject({
        method: 'POST',
        url: '/api/v1/internal/telemetry/positions',
        headers: { 'x-internal-token': INTERNAL_TOKEN },
        payload: payload as never,
      });
    }










    function close(tripId: string, body: Record<string, unknown> = {}) {
      return app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/trips/${tripId}/close`,
        cookies: cookieFor(supervisorCookie),
        payload: body as never,
      });
    }

    function exclude(tripId: string, body: Record<string, unknown>) {
      return app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/trips/${tripId}/exclude`,
        cookies: cookieFor(supervisorCookie),
        payload: body as never,
      });
    }

    beforeAll(async () => {
      const partitionClient = await pool.connect();
      try {
        await ensureTelemetryPartitions(partitionClient, { now: new Date(), ahead: 2 });
      } finally {
        partitionClient.release();
      }

      const supervisor = await createSessionUser(pool, {
        username: 'c.supervisor',
        fullName: 'Supervisora de Cierre',
        role: 'supervisor',
        password: 'CierreSupervisor123!',
      });
      userId = supervisor.userId;
      supervisorCookie = supervisor.cookie;

      ownerCookie = (
        await createSessionUser(pool, {
          username: 'c.dueno',
          fullName: 'Dueño de Cierre',
          role: 'dueno',
          password: 'CierreSupervisor123!',
        })
      ).cookie;

      operatorId = await createOperator(pool, 'Operador de Cierre');

      corralonId = await ensureCorralon(pool, {
        name: 'Corralón de cierre',
        lat: CENTER.lat,
        lng: CENTER.lng,
      });
      await ensureCompanyCenter(pool, CENTER, { overwrite: true });
    });

    it('cierra a mano con autor, hora, fuente y bitácora (E05-REQ-48)', async () => {
      const { unitId } = await createUnitWithDevice(pool, { code: 'CIE-01' });
      const startedAt = new Date(Date.now() - 3 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(startedAt.getTime() + 2 * HOUR),
        startedAt,
      });

      const response = await close(tripId, { reason: 'Volvió antes' });
      expect(response.statusCode).toBe(200);

      const trip = await tripRow(pool, tripId);
      expect(trip.status).toBe('cerrado');
      expect(trip.close_source).toBe('manual');
      expect(trip.closed_by).toBe(userId);
      expect(trip.closed_at).not.toBeNull();

      const events = await pool.query<{ payload: Record<string, unknown> }>(
        `SELECT payload FROM dispatch_events
          WHERE entity_type = 'trip' AND entity_id = $1 AND event_type = 'trip_closed'`,
        [tripId],
      );
      expect(events.rows).toHaveLength(1);
      expect(events.rows[0]!.payload.reason).toBe('Volvió antes');

      // El juicio se guarda en la misma transacción del cierre.
      const verdict = await verdictOf(pool, tripId);
      expect(verdict).not.toBeNull();
      expect(verdict!.rule_version).toBe(1);
      expect(Number(verdict!.threshold)).toBeCloseTo(0.8, 4);
    });

    it('rechaza el cierre fuera de curso y el segundo cierre (E05-REQ-49)', async () => {
      const { unitId } = await createUnitWithDevice(pool, { code: 'CIE-02' });
      const assigned = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        status: 'asignado',
        plannedDepartureAt: new Date(Date.now() + HOUR),
      });

      const notClosable = await close(assigned, {});
      expect(notClosable.statusCode).toBe(409);
      expect(notClosable.json().code).toBe('TRIP_NOT_CLOSABLE');
      expect((await tripRow(pool, assigned)).status).toBe('asignado');

      const another = await createUnitWithDevice(pool, { code: 'CIE-02B' });
      const notClosableTrip = assigned;
      const startedAt = new Date(Date.now() - 2 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId: another.unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(startedAt.getTime() + HOUR),
        startedAt,
      });
      expect((await close(tripId, {})).statusCode).toBe(200);

      const again = await close(tripId, {});
      expect(again.statusCode).toBe(409);
      expect(again.json().code).toBe('TRIP_ALREADY_CLOSED');
      expect(notClosableTrip).toBe(assigned);
    });

    it('valida la hora del cierre declarada (E05-REQ-50)', async () => {
      const { unitId } = await createUnitWithDevice(pool, { code: 'CIE-03' });
      const startedAt = new Date(Date.now() - 2 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(startedAt.getTime() + HOUR),
        startedAt,
      });

      const before = await close(tripId, {
        closedAt: new Date(startedAt.getTime() - 60_000).toISOString(),
      });
      expect(before.statusCode).toBe(400);
      expect(before.json().code).toBe('VALIDATION_ERROR');
      expect(before.json().fields.closedAt).toBeTruthy();

      const future = await close(tripId, {
        closedAt: new Date(Date.now() + HOUR).toISOString(),
      });
      expect(future.statusCode).toBe(400);
      expect(future.json().fields.closedAt).toBeTruthy();

      // El viaje sigue intacto después de los dos rechazos.
      expect((await tripRow(pool, tripId)).status).toBe('en_curso');
    });

    it('sin hora manual usa la entrada al corralón y juzga igual que el cierre automático (REQ-01, REQ-03, REQ-04)', async () => {
      const manual = await createUnitWithDevice(pool, { code: 'CIE-40' });
      const automatic = await createUnitWithDevice(pool, { code: 'CIE-41' });
      const startedAt = new Date(Date.now() - 4 * HOUR);
      const entryAt = new Date(startedAt.getTime() + 220 * 60_000); // hace ~20 min
      const plannedReturnAt = new Date(Date.now() - HOUR);
      const tripIds: string[] = [];
      for (const unitId of [manual.unitId, automatic.unitId]) {
        const tripId = await createTrip(pool, {
          operatorId,
          authorId: userId,
          routeCenter: CENTER,
          unitId,
          plannedDepartureAt: startedAt,
          plannedReturnAt,
          startedAt,
        });
        tripIds.push(tripId);
        // Puntos solo hasta T: con T la cobertura es 19/22 (> 80 %); si el
        // cierre usara «ahora», bajaría por debajo del umbral.
        for (let minute = 0; minute <= 180; minute += 5) {
          await insertPoint(pool, {
            unitId,
            at: new Date(startedAt.getTime() + minute * 60_000),
          });
        }
        await addCorralonExit(
          pool,
          corralonId,
          unitId,
          tripId,
          new Date(startedAt.getTime() + 60_000),
        );
        await addCorralonEntry(pool, corralonId, unitId, tripId, entryAt);
      }
      const [manualTrip, automaticTrip] = tripIds as [string, string];

      const before = Date.now();
      const response = await close(manualTrip, { reason: 'Volvió con evidencia' });
      const after = Date.now();
      expect(response.statusCode).toBe(200);
      expect(response.json().trip.closedAt).toBe(entryAt.toISOString());

      const manualRow = await tripRow(pool, manualTrip);
      expect(manualRow.closed_at!.toISOString()).toBe(entryAt.toISOString());
      const manualVerdict = await verdictOf(pool, manualTrip);
      expect(manualVerdict!.verdict).toBe('completo');

      const events = await pool.query<{
        payload: Record<string, unknown>;
        author_id: string;
        created_at: Date;
      }>(
        `SELECT payload, author_id, created_at
           FROM dispatch_events
          WHERE entity_type = 'trip' AND entity_id = $1 AND event_type = 'trip_closed'`,
        [manualTrip],
      );
      expect(events.rows).toHaveLength(1);
      expect(events.rows[0]!.author_id).toBe(userId);
      expect(events.rows[0]!.payload).toMatchObject({
        closedAt: entryAt.toISOString(),
        reason: 'Volvió con evidencia',
      });
      // La marca de tiempo del evento es la del acto, no la del regreso.
      const eventAt = new Date(events.rows[0]!.created_at).getTime();
      expect(eventAt).toBeGreaterThanOrEqual(before - 5_000);
      expect(eventAt).toBeLessThanOrEqual(after + 5_000);
      expect(eventAt).toBeGreaterThan(entryAt.getTime() + 60_000);

      const logs: Array<Record<string, unknown>> = [];
      await runPendingCloseCheck({ pool, log: (event) => logs.push(event) });
      expect(logs).toContainEqual({
        event: 'telemetry_pending_close_closed',
        tripId: automaticTrip,
        unitId: automatic.unitId,
        closedAt: entryAt.toISOString(),
        exitId: expect.any(String),
        exitOriginTime: new Date(startedAt.getTime() + 60_000).toISOString(),
      });
      const automaticRow = await tripRow(pool, automaticTrip);
      expect(automaticRow).toMatchObject({ status: 'cerrado', close_source: 'automatico' });
      expect(automaticRow.closed_at!.toISOString()).toBe(entryAt.toISOString());
      const automaticVerdict = await verdictOf(pool, automaticTrip);
      expect(automaticVerdict!.verdict).toBe(manualVerdict!.verdict);
      expect(Number(automaticVerdict!.coverage_ratio)).toBe(
        Number(manualVerdict!.coverage_ratio),
      );
    });

    it('sin entradas posteriores al arranque cierra con la hora del acto (REQ-01)', async () => {
      const { unitId } = await createUnitWithDevice(pool, { code: 'CIE-42' });
      const startedAt = new Date(Date.now() - 2 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(startedAt.getTime() + HOUR),
        startedAt,
      });
      // Una entrada anterior al arranque no es el regreso de este viaje.
      await addCorralonEntry(
        pool,
        corralonId,
        unitId,
        null,
        new Date(startedAt.getTime() - 5 * 60_000),
      );

      const before = Date.now();
      const response = await close(tripId, {});
      const after = Date.now();
      expect(response.statusCode).toBe(200);

      const closedAt = (await tripRow(pool, tripId)).closed_at!.getTime();
      expect(closedAt).toBeGreaterThanOrEqual(before - 5_000);
      expect(closedAt).toBeLessThanOrEqual(after + 5_000);
    });

    it('con dos entradas posteriores a la salida usa la última (REQ-01)', async () => {
      const { unitId } = await createUnitWithDevice(pool, { code: 'CIE-43' });
      const startedAt = new Date(Date.now() - 4 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(Date.now() - HOUR),
        startedAt,
      });
      await addCorralonExit(
        pool,
        corralonId,
        unitId,
        tripId,
        new Date(startedAt.getTime() + 60_000),
      );
      await addCorralonEntry(pool, corralonId, unitId, tripId, new Date(Date.now() - 2 * HOUR));
      const latest = new Date(Date.now() - HOUR);
      await addCorralonEntry(pool, corralonId, unitId, tripId, latest);

      expect((await close(tripId, {})).statusCode).toBe(200);
      expect((await tripRow(pool, tripId)).closed_at!.toISOString()).toBe(latest.toISOString());
    });

    it('respeta el closedAt explícito aunque haya una entrada al corralón (REQ-02)', async () => {
      const { unitId } = await createUnitWithDevice(pool, { code: 'CIE-44' });
      const startedAt = new Date(Date.now() - 4 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(Date.now() - HOUR),
        startedAt,
      });
      await addCorralonEntry(pool, corralonId, unitId, tripId, new Date(Date.now() - 2 * HOUR));
      const explicit = new Date(Date.now() - HOUR);

      const response = await close(tripId, { closedAt: explicit.toISOString() });
      expect(response.statusCode).toBe(200);
      expect(response.json().trip.closedAt).toBe(explicit.toISOString());
      expect((await tripRow(pool, tripId)).closed_at!.toISOString()).toBe(explicit.toISOString());
    });

    it('rechaza closedAt anterior a la salida o futuro aun con entrada presente (REQ-02)', async () => {
      const { unitId } = await createUnitWithDevice(pool, { code: 'CIE-45' });
      const startedAt = new Date(Date.now() - 2 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(startedAt.getTime() + HOUR),
        startedAt,
      });
      await addCorralonEntry(pool, corralonId, unitId, tripId, new Date(Date.now() - HOUR));

      const before = await close(tripId, {
        closedAt: new Date(startedAt.getTime() - 60_000).toISOString(),
      });
      expect(before.statusCode).toBe(400);
      expect(before.json().code).toBe('VALIDATION_ERROR');
      expect(before.json().fields.closedAt).toBeTruthy();

      const future = await close(tripId, {
        closedAt: new Date(Date.now() + HOUR).toISOString(),
      });
      expect(future.statusCode).toBe(400);
      expect(future.json().code).toBe('VALIDATION_ERROR');
      expect(future.json().fields.closedAt).toBeTruthy();
      expect(await tripRow(pool, tripId)).toMatchObject({
        status: 'en_curso',
        closed_at: null,
      });
      await closeForCleanup(pool, tripId, userId);
    });

    it('solo el supervisor cierra y opera la exclusión (AD-14)', async () => {
      const { unitId } = await createUnitWithDevice(pool, { code: 'CIE-04' });
      const startedAt = new Date(Date.now() - 2 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(startedAt.getTime() + HOUR),
        startedAt,
      });

      const ownerClose = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/trips/${tripId}/close`,
        cookies: cookieFor(ownerCookie),
        payload: {},
      });
      expect(ownerClose.statusCode).toBe(403);
      expect((await tripRow(pool, tripId)).status).toBe('en_curso');
    });

    it('cierra solo al volver al corralón con la hora del punto y sin bitácora (E05-REQ-51, E05-REQ-52, INV-5)', async () => {
      const { unitId, imei } = await createUnitWithDevice(pool, { code: 'CIE-05' });
      const startedAt = new Date(Date.now() - 4 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        // Regreso hace una hora: la entrada de ahora cae dentro de la compuerta.
        plannedReturnAt: new Date(Date.now() - HOUR),
        startedAt,
      });

      const first = new Date(Date.now() - 8 * 60_000);
      const second = new Date(Date.now() - 1 * 60_000);
      // La unidad salió del patio al arrancar: hay regreso que juzgar.
      await addCorralonExit(pool, corralonId, unitId, tripId, new Date(startedAt.getTime() + 60_000));
      expect((await push(forwarded(first.toISOString(), imei))).statusCode).toBe(200);
      // Con un punto no hay permanencia: el viaje sigue en curso.
      expect((await tripRow(pool, tripId)).status).toBe('en_curso');

      expect((await push(forwarded(second.toISOString(), imei))).statusCode).toBe(200);

      const trip = await tripRow(pool, tripId);
      expect(trip.status).toBe('cerrado');
      expect(trip.close_source).toBe('automatico');
      expect(trip.closed_by).toBeNull();
      // La hora del hecho es la del punto que completó la evidencia.
      expect(trip.closed_at!.toISOString()).toBe(second.toISOString());

      const events = await pool.query(
        `SELECT 1 FROM dispatch_events
          WHERE entity_type = 'trip' AND entity_id = $1`,
        [tripId],
      );
      expect(events.rows).toHaveLength(0);
      expect(await verdictOf(pool, tripId)).not.toBeNull();
    });

    it('confirma el punto aunque el cierre automático falle (E05-REQ-51)', async () => {
      const { unitId, imei } = await createUnitWithDevice(pool, { code: 'CIE-05B' });
      const startedAt = new Date(Date.now() - 4 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(Date.now() - HOUR),
        startedAt,
      });

      // El cierre se fuerza a fallar con un disparador: la señal llega después
      // del commit y su excepción no puede revertir el punto que la produjo
      // (`INV-6`, `E05-REQ-51`). La recuperación horaria lo reintenta luego.
      await pool.query(
        `CREATE FUNCTION itest_fail_close() RETURNS trigger AS $$
         BEGIN
           RAISE EXCEPTION 'simulated automatic close failure';
         END $$ LANGUAGE plpgsql`,
      );
      await pool.query(
        `CREATE TRIGGER itest_fail_close BEFORE UPDATE ON trips
           FOR EACH ROW
           WHEN (OLD.id = '${tripId}'::uuid AND NEW.status = 'cerrado')
         EXECUTE FUNCTION itest_fail_close()`,
      );

      let second: Date;
      try {
        const first = new Date(Date.now() - 8 * 60_000);
        second = new Date(Date.now() - 1 * 60_000);
        // La unidad salió del patio: la entrada de ahora es un regreso real.
        await addCorralonExit(pool, corralonId, unitId, tripId, new Date(startedAt.getTime() + 60_000));
        expect((await push(forwarded(first.toISOString(), imei))).statusCode).toBe(200);
        const response = await push(forwarded(second.toISOString(), imei));
        expect(response.statusCode).toBe(200);
        expect(response.json().accepted).toBe(1);
      } finally {
        await pool.query('DROP TRIGGER IF EXISTS itest_fail_close ON trips');
        await pool.query('DROP FUNCTION IF EXISTS itest_fail_close()');
      }

      // El viaje sigue abierto —el cierre no ocurrió— pero el punto es historia.
      expect((await tripRow(pool, tripId)).status).toBe('en_curso');
      const stored = await pool.query(
        `SELECT 1 FROM telemetry_points WHERE unit_id = $1 AND origin_time = $2`,
        [unitId, second],
      );
      expect(stored.rows).toHaveLength(1);

      // Se cierra aquí: su entrada al corralón quedó dentro de la compuerta y no
      // debe convertirse en candidato permanente de la recuperación de otra
      // prueba.
      await pool.query(
        `UPDATE trips SET status = 'cerrado', closed_at = now(), close_source = 'automatico'
          WHERE id = $1`,
        [tripId],
      );
    });

    it('sugiere el cierre antes de la compuerta y cierra en ella (E05-REQ-53)', async () => {
      const early = await createUnitWithDevice(pool, { code: 'CIE-06' });
      const earlyStart = new Date(Date.now() - 60 * 60_000);
      const earlyTrip = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId: early.unitId,
        plannedDepartureAt: earlyStart,
        // Dos horas de viaje que regresa en una hora: la compuerta es a +30 min.
        plannedReturnAt: new Date(earlyStart.getTime() + 2 * HOUR),
        startedAt: earlyStart,
      });

      await addCorralonExit(pool, corralonId, early.unitId, earlyTrip, new Date(earlyStart.getTime() + 60_000));
      await push(forwarded(new Date(Date.now() - 6 * 60_000).toISOString(), early.imei));
      await push(forwarded(new Date(Date.now() - 1 * 60_000).toISOString(), early.imei));

      expect((await tripRow(pool, earlyTrip)).status).toBe('en_curso');
      const suggestion = await pool.query<{ detail: Record<string, unknown> }>(
        `SELECT detail FROM alerts
          WHERE type = 'cierre_sugerido' AND status = 'activa' AND trip_id = $1`,
        [earlyTrip],
      );
      expect(suggestion.rows).toHaveLength(1);
      expect(suggestion.rows[0]!.detail.gateAt).toBeTruthy();

      // La misma unidad registra otra entrada después de la compuerta: un viaje
      // nuevo con el regreso hace una hora cierra al completar la permanencia.
      const unit = await createUnitWithDevice(pool, { code: 'CIE-07' });
      const start = new Date(Date.now() - 4 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId: unit.unitId,
        plannedDepartureAt: start,
        plannedReturnAt: new Date(Date.now() - HOUR),
        startedAt: start,
      });
      await addCorralonExit(pool, corralonId, unit.unitId, tripId, new Date(start.getTime() + 60_000));
      await push(forwarded(new Date(Date.now() - 9 * 60_000).toISOString(), unit.imei));
      await push(forwarded(new Date(Date.now() - 2 * 60_000).toISOString(), unit.imei));

      expect((await tripRow(pool, tripId)).status).toBe('cerrado');
    });

    it('abre envíos abiertos con paradas y pedidos sin impedir el cierre (E05-REQ-55)', async () => {
      const { unitId } = await createUnitWithDevice(pool, { code: 'CIE-08' });
      const startedAt = new Date(Date.now() - 3 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(startedAt.getTime() + 2 * HOUR),
        startedAt,
      });
      const visited = await addDeliveryStop(pool, tripId, 1, { withOrder: true }, { userId, center: CENTER });
      const missed = await addDeliveryStop(pool, tripId, 2, { withOrder: true }, { userId, center: CENTER });
      await addStopEntry(pool, unitId, tripId, visited.stopId, new Date(Date.now() - 2 * HOUR));

      const response = await close(tripId, { reason: 'Fin del turno' });
      expect(response.statusCode).toBe(200);

      const alert = await pool.query<{ detail: Record<string, unknown> }>(
        `SELECT detail FROM alerts
          WHERE type = 'envios_abiertos' AND status = 'activa' AND trip_id = $1`,
        [tripId],
      );
      expect(alert.rows).toHaveLength(1);
      const detail = alert.rows[0]!.detail as {
        stopCount: number;
        stops: Array<{ stopId: string; orderIds: string[] }>;
      };
      expect(detail.stopCount).toBe(1);
      expect(detail.stops[0]!.stopId).toBe(missed.stopId);
      expect(detail.stops[0]!.orderIds).toEqual([missed.orderId]);
    });

    it('guarda el veredicto con cobertura, umbral y versión (E05-REQ-56)', async () => {
      const { unitId } = await createUnitWithDevice(pool, { code: 'CIE-09' });
      const startedAt = new Date(Date.now() - 4 * HOUR);
      const closedAt = new Date(Date.now() - 2 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: closedAt,
        startedAt,
      });
      // Una hora y cincuenta minutos de puntos cada cinco minutos: > 80 % de las
      // doce celdas de la ventana de dos horas.
      for (let minute = 0; minute < 110; minute += 5) {
        await insertPoint(pool, { unitId, at: new Date(startedAt.getTime() + minute * 60_000) });
      }

      expect((await close(tripId, { closedAt: closedAt.toISOString() })).statusCode).toBe(200);

      const verdict = await verdictOf(pool, tripId);
      expect(verdict!.verdict).toBe('completo');
      expect(Number(verdict!.coverage_ratio)).toBeGreaterThanOrEqual(0.8);
      expect(Number(verdict!.threshold)).toBeCloseTo(0.8, 4);
      expect(verdict!.rule_version).toBe(1);
      expect(verdict!.evidence).toMatchObject({ rule: 'coverage-cells', cells: 12 });
    });

    it('nunca declara completo un viaje cuya ruta dejó de existir (E05-REQ-56)', async () => {
      const { unitId, imei } = await createUnitWithDevice(pool, { code: 'CIE-10' });
      const startedAt = new Date(Date.now() - 4 * HOUR);
      const closedAt = new Date(Date.now() - 2 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: closedAt,
        startedAt,
      });
      for (let minute = 0; minute < 110; minute += 5) {
        await insertPoint(pool, { unitId, at: new Date(startedAt.getTime() + minute * 60_000) });
      }
      expect((await close(tripId, { closedAt: closedAt.toISOString() })).statusCode).toBe(200);
      expect((await verdictOf(pool, tripId))!.verdict).toBe('completo');

      // Sin ruta vigente el juicio se corrige: nunca se declara completo.
      await pool.query(`DELETE FROM trip_planned_routes WHERE trip_id = $1`, [tripId]);
      const late = new Date(startedAt.getTime() + 100 * 60_000);
      expect((await push(forwarded(late.toISOString(), imei))).statusCode).toBe(200);

      const verdict = await verdictOf(pool, tripId);
      expect(verdict!.verdict).toBe('incompleto');
      expect(verdict!.evidence).toMatchObject({ hasRoute: false });
    });

    it('excluye el viaje cancelado y el que decide el supervisor (E05-REQ-57)', async () => {
      const { unitId } = await createUnitWithDevice(pool, { code: 'CIE-11' });
      const cancelled = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        status: 'asignado',
        plannedDepartureAt: new Date(Date.now() + HOUR),
      });
      const cancelResponse = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/trips/${cancelled}/cancel`,
        cookies: cookieFor(supervisorCookie),
        payload: { reason: 'Cliente cerró' },
      });
      expect(cancelResponse.statusCode).toBe(200);

      const cancelledVerdict = await verdictOf(pool, cancelled);
      expect(cancelledVerdict).toMatchObject({
        verdict: 'excluido',
        excluded_by: null,
        exclusion_reason: 'cancelado',
      });
      expect(cancelledVerdict!.frozen_at).not.toBeNull();

      const startedAt = new Date(Date.now() - 2 * HOUR);
      const closedUnit = await createUnitWithDevice(pool, { code: 'CIE-11B' });
      const closedTrip = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId: closedUnit.unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(startedAt.getTime() + HOUR),
        startedAt,
      });
      expect((await close(closedTrip, {})).statusCode).toBe(200);

      const excluded = await exclude(closedTrip, { reason: 'Equipo de prueba' });
      expect(excluded.statusCode).toBe(200);
      const manual = await verdictOf(pool, closedTrip);
      expect(manual).toMatchObject({
        verdict: 'excluido',
        excluded_by: userId,
        exclusion_reason: 'Equipo de prueba',
      });
      expect(manual!.frozen_at).not.toBeNull();

      // Solo un viaje cerrado se excluye, y el motivo es obligatorio.
      const open = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId: await createUnitWithDevice(pool, { code: 'CIE-12' }).then((unit) => unit.unitId),
        status: 'asignado',
        plannedDepartureAt: new Date(Date.now() + HOUR),
      });
      const notExcludable = await exclude(open, { reason: 'Sin cerrar' });
      expect(notExcludable.statusCode).toBe(409);
      expect(notExcludable.json().code).toBe('TRIP_NOT_EXCLUDABLE');

      const noReason = await exclude(closedTrip, { reason: '   ' });
      expect(noReason.statusCode).toBe(400);
      expect(noReason.json().fields.reason).toBeTruthy();
    });

    it('no reescribe un veredicto congelado al excluirlo (E05-REQ-57, E05-REQ-59)', async () => {
      const { unitId } = await createUnitWithDevice(pool, { code: 'CIE-11C' });
      const startedAt = new Date(Date.now() - 2 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(startedAt.getTime() + HOUR),
        startedAt,
      });
      expect((await close(tripId, {})).statusCode).toBe(200);

      // La ventana de reconciliación venció: el juicio guardado es historia.
      await pool.query(`UPDATE trip_verdicts SET frozen_at = now() WHERE trip_id = $1`, [tripId]);
      const before = await verdictOf(pool, tripId);

      const rejected = await exclude(tripId, { reason: 'Fuera de plazo' });
      expect(rejected.statusCode).toBe(409);
      expect(rejected.json().code).toBe('TRIP_NOT_EXCLUDABLE');

      const after = await verdictOf(pool, tripId);
      expect(after).toMatchObject({
        verdict: before!.verdict,
        excluded_by: null,
        exclusion_reason: null,
      });
      expect(after!.frozen_at!.toISOString()).toBe(before!.frozen_at!.toISOString());
    });

    it('cierra una sola vez con dos cierres en carrera (E05-REQ-47, E05-REQ-49)', async () => {
      const { unitId } = await createUnitWithDevice(pool, { code: 'CIE-19' });
      const startedAt = new Date(Date.now() - 2 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(startedAt.getTime() + HOUR),
        startedAt,
      });

      const responses = await Promise.all([close(tripId, {}), close(tripId, {})]);
      const statuses = responses.map((response) => response.statusCode).sort();
      expect(statuses).toEqual([200, 409]);
      const rejected = responses.find((response) => response.statusCode === 409)!;
      expect(rejected.json().code).toBe('TRIP_ALREADY_CLOSED');

      // El viaje quedó cerrado una sola vez: una hora de cierre, un autor y una
      // sola fila de bitácora y de veredicto.
      const trip = await tripRow(pool, tripId);
      expect(trip.status).toBe('cerrado');
      expect(trip.close_source).toBe('manual');
      expect(trip.closed_by).toBe(userId);

      const events = await pool.query(
        `SELECT 1 FROM dispatch_events
          WHERE entity_type = 'trip' AND entity_id = $1 AND event_type = 'trip_closed'`,
        [tripId],
      );
      expect(events.rows).toHaveLength(1);
      const verdicts = await pool.query(`SELECT 1 FROM trip_verdicts WHERE trip_id = $1`, [tripId]);
      expect(verdicts.rows).toHaveLength(1);
    });

    it('recalcula el veredicto con telemetría atrasada (E05-REQ-58)', async () => {
      const { unitId, imei } = await createUnitWithDevice(pool, { code: 'CIE-13' });
      const startedAt = new Date(Date.now() - 4 * HOUR);
      const closedAt = new Date(startedAt.getTime() + 2 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: closedAt,
        startedAt,
      });
      // Solo la primera mitad del viaje: seis de doce celdas.
      for (let minute = 0; minute < 55; minute += 5) {
        await insertPoint(pool, { unitId, at: new Date(startedAt.getTime() + minute * 60_000) });
      }
      expect((await close(tripId, { closedAt: closedAt.toISOString() })).statusCode).toBe(200);
      expect((await verdictOf(pool, tripId))!.verdict).toBe('incompleto');

      // Los puntos que faltaban llegan atrasados por el push.
      for (let minute = 60; minute < 115; minute += 5) {
        const at = new Date(startedAt.getTime() + minute * 60_000);
        expect((await push(forwarded(at.toISOString(), imei))).statusCode).toBe(200);
      }

      const verdict = await verdictOf(pool, tripId);
      expect(verdict!.verdict).toBe('completo');
      expect(verdict!.frozen_at).toBeNull();
      // El viaje no se reabrió: sigue cerrado con su hora original.
      const trip = await tripRow(pool, tripId);
      expect(trip.status).toBe('cerrado');
      expect(trip.closed_at!.toISOString()).toBe(closedAt.toISOString());
    });

    it('congela el veredicto al vencer la ventana y deja de recalcularlo (E05-REQ-59)', async () => {
      const { unitId, imei } = await createUnitWithDevice(pool, { code: 'CIE-14' });
      const startedAt = new Date(Date.now() - 82 * HOUR);
      const closedAt = new Date(Date.now() - 80 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: closedAt,
        startedAt,
      });
      for (let minute = 0; minute < 55; minute += 5) {
        await insertPoint(pool, { unitId, at: new Date(startedAt.getTime() + minute * 60_000) });
      }
      expect((await close(tripId, { closedAt: closedAt.toISOString() })).statusCode).toBe(200);
      expect((await verdictOf(pool, tripId))!.verdict).toBe('incompleto');

      const frozen = await runVerdictFreezeCheck({ pool });
      expect(frozen.frozen).toBeGreaterThanOrEqual(1);
      const afterFreeze = await verdictOf(pool, tripId);
      expect(afterFreeze!.frozen_at).not.toBeNull();

      // Un punto atrasado entra a la historia pero ya no mueve el juicio.
      const late = new Date(startedAt.getTime() + 70 * 60_000);
      expect((await push(forwarded(late.toISOString(), imei))).statusCode).toBe(200);
      expect((await verdictOf(pool, tripId))!.verdict).toBe('incompleto');
    });

    it('abre viaje_sin_cerrar a las dos horas y lo omite con sugerencia activa (E05-REQ-54)', async () => {
      const withoutSuggestion = await createUnitWithDevice(pool, { code: 'CIE-15' });
      const start = new Date(Date.now() - 5 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId: withoutSuggestion.unitId,
        plannedDepartureAt: start,
        plannedReturnAt: new Date(Date.now() - 3 * HOUR),
        startedAt: start,
      });

      const withSuggestion = await createUnitWithDevice(pool, { code: 'CIE-16' });
      const suggestedStart = new Date(Date.now() - 5 * HOUR);
      const suggestedTrip = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId: withSuggestion.unitId,
        plannedDepartureAt: suggestedStart,
        plannedReturnAt: new Date(Date.now() - 3 * HOUR),
        startedAt: suggestedStart,
      });
      await pool.query(
        `INSERT INTO alerts (type, status, unit_id, trip_id, origin_time, dedupe_key, detail, seq)
         SELECT 'cierre_sugerido', 'activa', $1, $2, now(), $3, '{}'::jsonb, last_seq
           FROM (SELECT last_seq FROM telemetry_stream_seq WHERE id = 1) AS counter`,
        [withSuggestion.unitId, suggestedTrip, `cierre_sugerido:${suggestedTrip}`],
      );

      await runUnclosedTripCheck({ pool });

      const opened = await pool.query(
        `SELECT 1 FROM alerts
          WHERE type = 'viaje_sin_cerrar' AND status = 'activa' AND trip_id = $1`,
        [tripId],
      );
      expect(opened.rows).toHaveLength(1);
      expect(await verdictOf(pool, tripId)).toBeNull();

      const skipped = await pool.query(
        `SELECT 1 FROM alerts
          WHERE type = 'viaje_sin_cerrar' AND trip_id = $1`,
        [suggestedTrip],
      );
      expect(skipped.rows).toHaveLength(0);
    });

    it('recupera el cierre pendiente solo si la entrada cae en la compuerta (E05-REQ-51)', async () => {
      const inside = await createUnitWithDevice(pool, { code: 'CIE-20' });
      const insideStart = new Date(Date.now() - 4 * HOUR);
      const insideTrip = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId: inside.unitId,
        plannedDepartureAt: insideStart,
        // El regreso planeado quedó hace una hora: la compuerta, hace 1 h 30.
        plannedReturnAt: new Date(Date.now() - HOUR),
        startedAt: insideStart,
      });
      const outside = await createUnitWithDevice(pool, { code: 'CIE-21' });
      const outsideStart = new Date(Date.now() - 2 * HOUR);
      const outsideTrip = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId: outside.unitId,
        plannedDepartureAt: outsideStart,
        // Dos horas de viaje con el regreso en este momento: compuerta a −30 min.
        plannedReturnAt: new Date(outsideStart.getTime() + 2 * HOUR),
        startedAt: outsideStart,
      });

      const insideExit = new Date(insideStart.getTime() + 60_000);
      await addCorralonExit(pool, corralonId, inside.unitId, insideTrip, insideExit);
      const insideEntry = new Date(Date.now() - 20 * 60_000);
      await addCorralonEntry(pool, corralonId, inside.unitId, insideTrip, insideEntry);
      await addCorralonExit(pool, corralonId, outside.unitId, outsideTrip, new Date(outsideStart.getTime() + 60_000));
      await addCorralonEntry(pool, corralonId, outside.unitId, outsideTrip, new Date(Date.now() - 40 * 60_000));

      const logs: Array<Record<string, unknown>> = [];
      const result = await runPendingCloseCheck({
        pool,
        log: (event) => logs.push(event),
      });

      expect(result.skipped).toBe(false);
      expect(result.failed).toBe(0);
      // Se afirma por viaje y por log: los contadores globales de una base
      // compartida dependen de qué otros casos dejaron candidatos.
      expect(logs).toContainEqual({
        event: 'telemetry_pending_close_closed',
        tripId: insideTrip,
        unitId: inside.unitId,
        closedAt: insideEntry.toISOString(),
        exitId: expect.any(String),
        exitOriginTime: insideExit.toISOString(),
      });
      expect(logs.filter((event) => event.tripId === outsideTrip)).toHaveLength(0);
      const closed = await tripRow(pool, insideTrip);
      expect(closed).toMatchObject({
        status: 'cerrado',
        close_source: 'automatico',
        closed_by: null,
      });
      // La hora del hecho es la de la entrada y el juicio se guarda con ella.
      expect(closed.closed_at!.toISOString()).toBe(insideEntry.toISOString());
      expect(await verdictOf(pool, insideTrip)).not.toBeNull();
      expect((await tripRow(pool, outsideTrip)).status).toBe('en_curso');
    });

    it('no cierra sin salida del corralón y deja viaje_sin_cerrar como única salida (REQ-01, REQ-02)', async () => {
      const { unitId } = await createUnitWithDevice(pool, { code: 'CIE-25' });
      const startedAt = new Date(Date.now() - 5 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(Date.now() - 3 * HOUR),
        startedAt,
      });
      // La entrada está en la compuerta, pero la unidad nunca salió: el viaje
      // arrancó a mano con el camión todavía en el patio.
      await addCorralonEntry(pool, corralonId, unitId, tripId, new Date(Date.now() - 2 * HOUR));

      const logs: Array<Record<string, unknown>> = [];
      await runPendingCloseCheck({ pool, log: (event) => logs.push(event) });

      // La recuperación salta el viaje, no lo escribe: ni estado ni veredicto.
      expect(logs).toContainEqual({
        event: 'telemetry_pending_close_skipped',
        tripId,
        unitId,
        reason: 'no_exit',
      });
      expect(await tripRow(pool, tripId)).toMatchObject({ status: 'en_curso', closed_at: null });
      expect(await verdictOf(pool, tripId)).toBeNull();

      // La única salida operativa del viaje sin salida es el aviso.
      await runUnclosedTripCheck({ pool });
      const opened = await pool.query(
        `SELECT 1 FROM alerts
          WHERE type = 'viaje_sin_cerrar' AND status = 'activa' AND trip_id = $1`,
        [tripId],
      );
      expect(opened.rows).toHaveLength(1);

      // Limpieza: el viaje no se cierra en esta prueba y no debe quedar como
      // candidato permanente de las corridas siguientes de la suite.
      await closeForCleanup(pool, tripId, userId);
    });

    it('cierra con la salida posterior al arranque y no reescribe en la segunda corrida (REQ-01, REQ-03)', async () => {
      const { unitId } = await createUnitWithDevice(pool, { code: 'CIE-26' });
      const startedAt = new Date(Date.now() - 4 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(Date.now() - HOUR),
        startedAt,
      });
      // La unidad se fue un minuto después de arrancar y volvió hoy: hay regreso.
      const exit = new Date(startedAt.getTime() + 60_000);
      await addCorralonExit(pool, corralonId, unitId, tripId, exit);
      const entry = new Date(Date.now() - 20 * 60_000);
      await addCorralonEntry(pool, corralonId, unitId, tripId, entry);

      const closedLogs: Array<Record<string, unknown>> = [];
      await runPendingCloseCheck({ pool, log: (event) => closedLogs.push(event) });

      // INV-5: el cierre enlaza la salida que lo justificó.
      expect(closedLogs).toContainEqual({
        event: 'telemetry_pending_close_closed',
        tripId,
        unitId,
        closedAt: entry.toISOString(),
        exitId: expect.any(String),
        exitOriginTime: exit.toISOString(),
      });
      const closed = await tripRow(pool, tripId);
      expect(closed).toMatchObject({
        status: 'cerrado',
        close_source: 'automatico',
        closed_by: null,
      });
      expect(closed.closed_at!.toISOString()).toBe(entry.toISOString());
      const judged = await pool.query<{ evaluated_at: Date }>(
        `SELECT evaluated_at FROM trip_verdicts WHERE trip_id = $1`,
        [tripId],
      );
      expect(judged.rows).toHaveLength(1);
      const evaluatedAt = judged.rows[0]!.evaluated_at.toISOString();

      // Segunda corrida: el viaje ya cerró y nadie reescribe su cierre ni su juicio.
      const logs: Array<Record<string, unknown>> = [];
      await runPendingCloseCheck({ pool, log: (event) => logs.push(event) });
      expect(logs.filter((event) => event.tripId === tripId)).toHaveLength(0);
      expect((await tripRow(pool, tripId)).closed_at!.toISOString()).toBe(entry.toISOString());
      const again = await pool.query<{ evaluated_at: Date }>(
        `SELECT evaluated_at FROM trip_verdicts WHERE trip_id = $1`,
        [tripId],
      );
      expect(again.rows).toHaveLength(1);
      expect(again.rows[0]!.evaluated_at.toISOString()).toBe(evaluatedAt);
    });

    it('acepta la salida que coincide con el arranque y la de la ausencia vigente (REQ-01, REQ-03)', async () => {
      // Arranque por telemetría: `startTripByUnit` copia la hora de la salida,
      // así que la igualdad cuenta como salida válida (`REQ-03`).
      const onStart = await createUnitWithDevice(pool, { code: 'CIE-27' });
      const onStartAt = new Date(Date.now() - 4 * HOUR);
      const onStartTrip = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId: onStart.unitId,
        plannedDepartureAt: onStartAt,
        plannedReturnAt: new Date(Date.now() - HOUR),
        startedAt: onStartAt,
      });
      await addCorralonExit(pool, corralonId, onStart.unitId, onStartTrip, onStartAt);
      const onStartEntry = new Date(Date.now() - 15 * 60_000);
      await addCorralonEntry(pool, corralonId, onStart.unitId, onStartTrip, onStartEntry);

      // Arranque manual tardío: la salida es quince minutos anterior al
      // arranque y **no** hay entrada intermedia (la única entrada es el
      // regreso que se juzga). Cambio de regla del 2026-12-14
      // (`story-cierre-automatico-arranque-tardio`): este caso afirmaba el
      // rechazo de la salida anterior, que el ticket previo documentó como
      // comportamiento temporal. El arranque manual tardío es el caso común
      // cuando la telemetría no ve la salida, y la ausencia vigente —la última
      // salida antes del arranque sin una `entrada` después— sí prueba que la
      // unidad estaba fuera. El viaje cierra con la hora de su entrada, igual
      // que el cierre normal, y la igualdad exacta de arriba no cambia.
      const earlier = await createUnitWithDevice(pool, { code: 'CIE-28' });
      const earlierStart = new Date(Date.now() - 4 * HOUR);
      const earlierTrip = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId: earlier.unitId,
        plannedDepartureAt: earlierStart,
        plannedReturnAt: new Date(Date.now() - HOUR),
        startedAt: earlierStart,
      });
      const earlierExit = new Date(earlierStart.getTime() - 15 * 60_000);
      await addCorralonExit(pool, corralonId, earlier.unitId, earlierTrip, earlierExit);
      const earlierEntry = new Date(Date.now() - 15 * 60_000);
      await addCorralonEntry(pool, corralonId, earlier.unitId, earlierTrip, earlierEntry);

      const logs: Array<Record<string, unknown>> = [];
      await runPendingCloseCheck({ pool, log: (event) => logs.push(event) });

      const closed = await tripRow(pool, onStartTrip);
      expect(closed.status).toBe('cerrado');
      expect(closed.closed_at!.toISOString()).toBe(onStartEntry.toISOString());
      expect(logs).toContainEqual({
        event: 'telemetry_pending_close_closed',
        tripId: onStartTrip,
        unitId: onStart.unitId,
        closedAt: onStartEntry.toISOString(),
        exitId: expect.any(String),
        exitOriginTime: onStartAt.toISOString(),
      });

      // La evidencia enlazada por `INV-5` es la salida de la ausencia, no la
      // entrada del regreso.
      const late = await tripRow(pool, earlierTrip);
      expect(late).toMatchObject({ status: 'cerrado', close_source: 'automatico' });
      expect(late.closed_at!.toISOString()).toBe(earlierEntry.toISOString());
      expect(await verdictOf(pool, earlierTrip)).not.toBeNull();
      expect(logs).toContainEqual({
        event: 'telemetry_pending_close_closed',
        tripId: earlierTrip,
        unitId: earlier.unitId,
        closedAt: earlierEntry.toISOString(),
        exitId: expect.any(String),
        exitOriginTime: earlierExit.toISOString(),
      });
    });

    it('no cierra con la salida del viaje anterior y deja viaje_sin_cerrar como única salida (REQ-02, REQ-04)', async () => {
      const { unitId } = await createUnitWithDevice(pool, { code: 'CIE-29' });
      const startedAt = new Date(Date.now() - 5 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(Date.now() - 4 * HOUR),
        startedAt,
      });
      // Viaje anterior de la misma unidad: salió del patio y volvió antes de
      // que este viaje arrancara. Sin una salida nueva, su salida no prueba
      // dónde estaba la unidad al arrancar: la `entrada` intermedia lo impide.
      // Las dos filas van sin viaje abierto (`trip_id` nulo): el ancla es la
      // unidad y una implementación por viaje no debe pasar esta prueba.
      await addCorralonExit(pool, corralonId, unitId, null, new Date(startedAt.getTime() - 15 * 60_000));
      await addCorralonEntry(pool, corralonId, unitId, null, new Date(startedAt.getTime() - 10 * 60_000));
      // El regreso de este viaje sí cae en la compuerta: sin salida que lo
      // justifique, ni se cierra ni se juzga.
      await addCorralonEntry(pool, corralonId, unitId, tripId, new Date(Date.now() - 3 * HOUR));

      const logs: Array<Record<string, unknown>> = [];
      await runPendingCloseCheck({ pool, log: (event) => logs.push(event) });

      expect(logs).toContainEqual({
        event: 'telemetry_pending_close_skipped',
        tripId,
        unitId,
        reason: 'no_exit',
      });
      expect(await tripRow(pool, tripId)).toMatchObject({ status: 'en_curso', closed_at: null });
      expect(await verdictOf(pool, tripId)).toBeNull();

      // La única salida operativa sigue siendo el aviso de viaje sin cerrar.
      await runUnclosedTripCheck({ pool });
      const opened = await pool.query(
        `SELECT 1 FROM alerts
          WHERE type = 'viaje_sin_cerrar' AND status = 'activa' AND trip_id = $1`,
        [tripId],
      );
      expect(opened.rows).toHaveLength(1);

      await closeForCleanup(pool, tripId, userId);
    });

    it('usa la salida nueva cuando la del viaje anterior tiene su entrada (REQ-01, REQ-02)', async () => {
      const { unitId } = await createUnitWithDevice(pool, { code: 'CIE-30' });
      const startedAt = new Date(Date.now() - 4 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(Date.now() - HOUR),
        startedAt,
      });
      // Viaje anterior: su salida y la entrada que prueba que la unidad estaba
      // de vuelta. La salida nueva —posterior a esa entrada y anterior al
      // arranque— es la que abre la ausencia vigente y la única que vale. Las
      // del viaje anterior van sin viaje abierto, para probar el ancla en unidad.
      const oldExit = new Date(startedAt.getTime() - 15 * 60_000);
      await addCorralonExit(pool, corralonId, unitId, null, oldExit);
      await addCorralonEntry(pool, corralonId, unitId, null, new Date(startedAt.getTime() - 10 * 60_000));
      const newExit = new Date(startedAt.getTime() - 3 * 60_000);
      await addCorralonExit(pool, corralonId, unitId, null, newExit);
      const entry = new Date(Date.now() - 20 * 60_000);
      await addCorralonEntry(pool, corralonId, unitId, tripId, entry);

      const logs: Array<Record<string, unknown>> = [];
      await runPendingCloseCheck({ pool, log: (event) => logs.push(event) });

      expect((await tripRow(pool, tripId)).status).toBe('cerrado');
      expect((await tripRow(pool, tripId)).closed_at!.toISOString()).toBe(entry.toISOString());
      expect(logs).toContainEqual({
        event: 'telemetry_pending_close_closed',
        tripId,
        unitId,
        closedAt: entry.toISOString(),
        exitId: expect.any(String),
        exitOriginTime: newExit.toISOString(),
      });
    });

    it('no cierra ni sugiere si la estancia se completó dentro de la histéresis (REQ-01, REQ-03)', async () => {
      const { unitId } = await createUnitWithDevice(pool, { code: 'CIE-31' });
      const startedAt = new Date(Date.now() - 4 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(Date.now() - HOUR),
        startedAt,
      });
      // La salida del viaje anterior y la vuelta al patio dos minutos antes del
      // arranque manual. La fila `entrada` se completa con el punto que cierra
      // los cinco minutos de permanencia, tres minutos después del arranque:
      // sin la ventana de histéresis quedaría fuera y la salida vieja pasaría.
      await addCorralonExit(pool, corralonId, unitId, null, new Date(startedAt.getTime() - 10 * 60_000));
      await addCorralonEntry(pool, corralonId, unitId, null, new Date(startedAt.getTime() + 3 * 60_000));
      // El regreso que se juzga, ya dentro de la compuerta.
      await addCorralonEntry(pool, corralonId, unitId, tripId, new Date(Date.now() - 20 * 60_000));

      const logs: Array<Record<string, unknown>> = [];
      await runPendingCloseCheck({ pool, log: (event) => logs.push(event) });

      expect(logs).toContainEqual({
        event: 'telemetry_pending_close_skipped',
        tripId,
        unitId,
        reason: 'no_exit',
      });
      expect(await tripRow(pool, tripId)).toMatchObject({ status: 'en_curso', closed_at: null });
      expect(await verdictOf(pool, tripId)).toBeNull();
      const suggested = await pool.query(
        `SELECT 1 FROM alerts
          WHERE type = 'cierre_sugerido' AND status = 'activa' AND trip_id = $1`,
        [tripId],
      );
      expect(suggested.rows).toHaveLength(0);

      await closeForCleanup(pool, tripId, userId);
    });

    it('no sugiere el cierre con una estancia completada dentro de la histéresis (REQ-01, REQ-03)', async () => {
      const { unitId, imei } = await createUnitWithDevice(pool, { code: 'CIE-32' });
      const startedAt = new Date(Date.now() - 10 * 60_000);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        // El regreso planeado queda lejos: el punto aún no alcanza la compuerta.
        plannedReturnAt: new Date(Date.now() + HOUR),
        startedAt,
      });
      // El viaje anterior dejó la unidad fuera. Vuelve dos minutos antes del
      // arranque; la fila `entrada` se completa cinco minutos después de la
      // vuelta —tres minutos después del arranque— y bloquea esa salida vieja.
      await addCorralonExit(pool, corralonId, unitId, null, new Date(startedAt.getTime() - 10 * 60_000));
      await push(forwarded(new Date(startedAt.getTime() - 2 * 60_000).toISOString(), imei));
      await push(forwarded(new Date(startedAt.getTime() + 3 * 60_000).toISOString(), imei));
      await push(forwarded(new Date(startedAt.getTime() + 5 * 60_000).toISOString(), imei));

      expect((await tripRow(pool, tripId)).status).toBe('en_curso');
      const suggested = await pool.query(
        `SELECT 1 FROM alerts
          WHERE type = 'cierre_sugerido' AND status = 'activa' AND trip_id = $1`,
        [tripId],
      );
      expect(suggested.rows).toHaveLength(0);
      const entry = await pool.query<{ origin_time: Date }>(
        `SELECT origin_time
           FROM geofence_events
          WHERE unit_id = $1 AND geofence_kind = 'corralon' AND event = 'entrada'
          ORDER BY origin_time ASC`,
        [unitId],
      );
      // La fila quedó fechada al completar la permanencia, no al regreso.
      expect(entry.rows).toHaveLength(1);
      expect(entry.rows[0]!.origin_time.toISOString()).toBe(
        new Date(startedAt.getTime() + 3 * 60_000).toISOString(),
      );

      await closeForCleanup(pool, tripId, userId);
    });

    it('excluye el veredicto al concluir una cancelación que deja el viaje sin paradas (E05-REQ-57)', async () => {
      const { unitId } = await createUnitWithDevice(pool, { code: 'CIE-22' });
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        status: 'asignado',
        plannedDepartureAt: new Date(Date.now() + HOUR),
      });
      const stop = await addDeliveryStop(pool, tripId, 1, { withOrder: true }, { userId, center: CENTER });
      await pool.query(`UPDATE orders SET status = 'cancelacion_solicitada' WHERE id = $1`, [
        stop.orderId,
      ]);

      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/trips/${tripId}/conclude-cancellation`,
        cookies: cookieFor(supervisorCookie),
        payload: { orderId: stop.orderId },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json().trip.status).toBe('cancelado');

      const verdict = await verdictOf(pool, tripId);
      expect(verdict).toMatchObject({
        verdict: 'excluido',
        excluded_by: null,
        exclusion_reason: 'cancelado',
      });
      expect(verdict!.frozen_at).not.toBeNull();
    });

    it('conserva el autor humano de la última edición al cerrarse solo (E05-REQ-52)', async () => {
      const { unitId, imei } = await createUnitWithDevice(pool, { code: 'CIE-23' });
      const startedAt = new Date(Date.now() - 4 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(Date.now() - HOUR),
        startedAt,
      });
      await pool.query(`UPDATE trips SET updated_by = $2 WHERE id = $1`, [tripId, userId]);
      await addCorralonExit(pool, corralonId, unitId, tripId, new Date(startedAt.getTime() + 60_000));

      await push(forwarded(new Date(Date.now() - 8 * 60_000).toISOString(), imei));
      await push(forwarded(new Date(Date.now() - 1 * 60_000).toISOString(), imei));

      const trip = await tripRow(pool, tripId);
      expect(trip).toMatchObject({ status: 'cerrado', close_source: 'automatico', closed_by: null });
      const updated = await pool.query<{ updated_by: string | null }>(
        `SELECT updated_by FROM trips WHERE id = $1`,
        [tripId],
      );
      // El cierre del sistema no borra al supervisor que editó antes.
      expect(updated.rows[0]!.updated_by).toBe(userId);
    });

    it('niega la exclusión al dueño y deja el veredicto intacto (INV-15)', async () => {
      const { unitId } = await createUnitWithDevice(pool, { code: 'CIE-24' });
      const startedAt = new Date(Date.now() - 2 * HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(startedAt.getTime() + HOUR),
        startedAt,
      });
      expect((await close(tripId, {})).statusCode).toBe(200);
      const before = await verdictOf(pool, tripId);

      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/trips/${tripId}/exclude`,
        cookies: cookieFor(ownerCookie),
        payload: { reason: 'No debería poder' },
      });

      expect(response.statusCode).toBe(403);
      expect(await verdictOf(pool, tripId)).toEqual(before);
    });

    it('lee el cierre y el veredicto en la jornada y en el viaje en vivo (E05-REQ-56, E05-REQ-60)', async () => {
      // Día operativo pasado y fijo: no depende de la hora local ni cruza la
      // medianoche, y los dos viajes quedan en la misma fecha de jornada.
      const journeyDay = getTodayInTimezone(TZ, new Date(Date.now() - 2 * 24 * HOUR));
      const dayStart = new Date(dayRangeInTimezone(TZ, journeyDay).from);
      const { unitId } = await createUnitWithDevice(pool, { code: 'CIE-17' });
      const startedAt = new Date(dayStart.getTime() + 8 * HOUR);
      const closedAt = new Date(startedAt.getTime() + HOUR);
      const tripId = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId,
        plannedDepartureAt: startedAt,
        plannedReturnAt: closedAt,
        startedAt,
      });
      expect((await close(tripId, { closedAt: closedAt.toISOString() })).statusCode).toBe(200);

      // Un segundo viaje sin fila en `trip_verdicts`: la jornada lo muestra sin
      // juzgar, que es distinto de un incompleto (E05-REQ-60).
      const unjudgedUnit = await createUnitWithDevice(pool, { code: 'CIE-18' });
      const unjudged = await createTrip(pool, {
        operatorId,
        authorId: userId,
        routeCenter: CENTER,
        unitId: unjudgedUnit.unitId,
        plannedDepartureAt: new Date(dayStart.getTime() + 10 * HOUR),
        withRoute: false,
        status: 'asignado',
      });

      const date = journeyDay;
      const journey = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/units/${unitId}/journey?date=${date}`,
        cookies: cookieFor(ownerCookie),
      });
      expect(journey.statusCode).toBe(200);
      const trip = journey
        .json()
        .trips.find((candidate: { tripId: string }) => candidate.tripId === tripId);
      expect(trip).toMatchObject({
        status: 'cerrado',
        closeSource: 'manual',
        verdict: 'incompleto',
      });

      const unjudgedJourney = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/units/${unjudgedUnit.unitId}/journey?date=${date}`,
        cookies: cookieFor(ownerCookie),
      });
      const unjudgedTrip = unjudgedJourney
        .json()
        .trips.find((candidate: { tripId: string }) => candidate.tripId === unjudged);
      expect(unjudgedTrip).toMatchObject({ verdict: null, closeSource: null });

      const live = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${tripId}/live`,
        cookies: cookieFor(ownerCookie),
      });
      expect(live.statusCode).toBe(200);
      expect(live.json()).toMatchObject({ status: 'cerrado', verdict: 'incompleto' });
      expect(typeof live.json().coverageRatio).toBe('number');
    });
  });
});
