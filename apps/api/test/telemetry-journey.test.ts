import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import type { Role } from '@geokontrol/core';
import { buildApp } from '../src/app.js';
import { SESSION_COOKIE_NAME, hashSessionToken } from '../src/auth/session.js';

/**
 * Jornada de la unidad y viaje en vivo (`E05-REQ-40`..`46`).
 *
 * Doble de `Pool` en memoria por coincidencia de SQL, como la suite de alertas:
 * el doble honra el `ORDER BY` de cada sentencia para que la prueba observe el
 * orden real que pide el backend, no el de un arreglo ya ordenado. La suite real
 * de PostgreSQL cubre los índices, las particiones y el rendimiento
 * (`api.integration.test.ts`).
 */

interface UserRecord {
  id: string;
  username: string;
  full_name: string;
  role: Role;
  must_change_password: boolean;
}

interface UnitRecord {
  id: string;
  code: string;
  plate: string | null;
  is_active: boolean;
}

interface TripRecord {
  id: string;
  trip_number: number;
  status: 'asignado' | 'en_curso' | 'cerrado' | 'cancelado';
  unit_id: string;
  operational_date: string;
  started_at: Date | null;
  closed_at: Date | null;
  /** Disparador del cierre (`AD-37`); nulo mientras el viaje no se cerró. */
  close_source?: string | null;
}

/** Fila de `trip_verdicts`: el juicio guardado del viaje (`AD-38`). */
interface VerdictRecord {
  trip_id: string;
  verdict: string;
  coverage_ratio: number | null;
}

interface RouteRecord {
  trip_id: string;
  version: number;
  is_current: boolean;
  order_mode: string;
  osrm_service: string;
  geometry: Array<{ lat: number; lng: number }>;
  legs: Array<{
    fromSequence: number | null;
    toSequence: number | null;
    durationSeconds: number;
    distanceMeters: number;
  }>;
  total_duration_seconds: number;
  total_distance_meters: number;
  service_seconds: number;
  computed_at: Date;
}

interface PointRecord {
  id: string;
  unit_id: string;
  origin_time: Date;
  lat: number;
  lng: number;
  source: 'localizador' | 'telefono';
  speed_kmh: number | null;
  valid: boolean;
}

interface GeofenceRecord {
  id: string;
  unit_id: string;
  trip_id: string | null;
  geofence_kind: string;
  geofence_key: string;
  event: 'entrada' | 'salida';
  origin_time: Date;
  point_id: string;
}

interface AlertRecord {
  id: string;
  type: string;
  status: 'activa' | 'resuelta' | 'descartada';
  unit_id: string;
  trip_id: string | null;
  trip_stop_id: string | null;
  opened_at: Date;
  origin_time: Date;
  detail: Record<string, unknown>;
  seq: number;
  resolved_at: Date | null;
  resolved_by: string | null;
  resolution_note: string | null;
}

interface DispatchEventRecord {
  id: string;
  entity_type: string;
  entity_id: string;
  event_type: string;
  payload: Record<string, unknown>;
  author_id: string;
  created_at: Date;
}

interface StopRecord {
  id: string;
  trip_id: string;
  sequence: number;
  lat: number | null;
  lng: number | null;
  eta_at: Date | null;
}

interface TripLiveRecord {
  trip_id: string;
  next_stop_id: string | null;
  eta_at: Date | null;
  delay_minutes: number | null;
  distance_remaining_m: number | null;
  coverage_ratio: number | null;
  point_origin_time: Date | null;
  computed_at: Date | null;
  seq: number;
}

interface LivePositionRecord {
  unit_id: string;
  lat: number;
  lng: number;
  origin_time: Date;
}

const SUPERVISOR_ID = '01960000-0000-7000-8000-000000000101';
const OWNER_ID = '01960000-0000-7000-8000-000000000102';
const VENDOR_ID = '01960000-0000-7000-8000-000000000103';
const UNIT_A = '01960000-0000-7000-8000-0000000000a1';
const UNIT_INACTIVE = '01960000-0000-7000-8000-0000000000a2';
const UNIT_UNKNOWN = '01960000-0000-7000-8000-0000000000ff';
const TRIP_A = '01960000-0000-7000-8000-000000000b01';
const TRIP_B = '01960000-0000-7000-8000-000000000b02';
const TRIP_ASSIGNED = '01960000-0000-7000-8000-000000000b03';
const TRIP_MISSING = '01960000-0000-7000-8000-000000000bff';
const STOP_1 = '01960000-0000-7000-8000-000000000c01';
const STOP_2 = '01960000-0000-7000-8000-000000000c02';
const STOP_3 = '01960000-0000-7000-8000-000000000c03';

const USERS: Record<string, UserRecord> = {
  supervisor: {
    id: SUPERVISOR_ID,
    username: 'a.torres',
    full_name: 'Ana Torres',
    role: 'supervisor',
    must_change_password: false,
  },
  dueno: {
    id: OWNER_ID,
    username: 'r.salazar',
    full_name: 'Roberto Salazar',
    role: 'dueno',
    must_change_password: false,
  },
  vendedor: {
    id: VENDOR_ID,
    username: 'v.mostrador',
    full_name: 'Vendedor',
    role: 'vendedor',
    must_change_password: false,
  },
};

const rawTokenByRole: Record<string, string> = {
  supervisor: 'supervisor-token',
  dueno: 'dueno-token',
  vendedor: 'vendedor-token',
};

/** Día local 2026-12-11 en `America/Mexico_City` (UTC−6). */
const DAY = '2026-12-11';
const DAY_FROM = new Date('2026-12-11T06:00:00.000Z');
const DAY_TO = new Date('2026-12-12T06:00:00.000Z');

interface Fixture {
  units: UnitRecord[];
  trips: TripRecord[];
  routes: RouteRecord[];
  points: PointRecord[];
  geofences: GeofenceRecord[];
  alerts: AlertRecord[];
  dispatchEvents: DispatchEventRecord[];
  stops: StopRecord[];
  tripLive: TripLiveRecord[];
  livePositions: LivePositionRecord[];
  verdicts: VerdictRecord[];
  seq: number;
  /** Escrituras de `trip_live` que la foto aceptó (una consulta, una escritura). */
  tripLiveWrites: number;
  /**
   * Simula otra consulta que avanzó la parada entre la lectura y la escritura:
   * el `INSERT` la aplica antes de comprobar la condición.
   */
  racedNextStopId?: string | null;
}

function baseFixture(): Fixture {
  return {
    units: [
      { id: UNIT_A, code: 'M-01', plate: 'M-01-PL', is_active: true },
      { id: UNIT_INACTIVE, code: 'M-02', plate: null, is_active: false },
    ],
    trips: [
      {
        id: TRIP_A,
        trip_number: 1,
        status: 'cerrado',
        unit_id: UNIT_A,
        operational_date: DAY,
        // 08:00 local, antes del primer punto.
        started_at: new Date('2026-12-11T14:00:00.000Z'),
        closed_at: new Date('2026-12-11T20:00:00.000Z'),
      },
      {
        id: TRIP_B,
        trip_number: 2,
        status: 'en_curso',
        unit_id: UNIT_A,
        operational_date: DAY,
        started_at: new Date('2026-12-11T22:00:00.000Z'),
        closed_at: null,
      },
      {
        id: TRIP_ASSIGNED,
        trip_number: 3,
        status: 'asignado',
        unit_id: UNIT_A,
        operational_date: DAY,
        started_at: null,
        closed_at: null,
      },
    ],
    routes: [
      {
        trip_id: TRIP_A,
        version: 1,
        is_current: true,
        order_mode: 'propuesto',
        osrm_service: 'trip',
        geometry: [
          { lat: 21.1219, lng: -101.6824 },
          { lat: 21.13, lng: -101.69 },
        ],
        legs: [
          { fromSequence: null, toSequence: 1, durationSeconds: 600, distanceMeters: 4200 },
          { fromSequence: 1, toSequence: null, durationSeconds: 700, distanceMeters: 4300 },
        ],
        total_duration_seconds: 1300,
        total_distance_meters: 8500,
        service_seconds: 900,
        computed_at: new Date('2026-12-11T13:00:00.000Z'),
      },
    ],
    points: [
      {
        id: '01960000-0000-7000-8000-000000000d01',
        unit_id: UNIT_A,
        origin_time: new Date('2026-12-11T14:30:00.000Z'),
        lat: 21.1219,
        lng: -101.6824,
        source: 'localizador',
        speed_kmh: 32.5,
        valid: true,
      },
      {
        id: '01960000-0000-7000-8000-000000000d02',
        unit_id: UNIT_A,
        origin_time: new Date('2026-12-11T14:31:00.000Z'),
        lat: 21.1319,
        lng: -101.6824,
        source: 'localizador',
        speed_kmh: 41,
        valid: true,
      },
    ],
    geofences: [
      {
        id: '01960000-0000-7000-8000-000000000e01',
        unit_id: UNIT_A,
        trip_id: TRIP_A,
        geofence_kind: 'parada',
        geofence_key: `parada:${STOP_1}`,
        event: 'entrada',
        origin_time: new Date('2026-12-11T14:31:00.000Z'),
        point_id: '01960000-0000-7000-8000-000000000d02',
      },
    ],
    alerts: [
      {
        id: '01960000-0000-7000-8000-000000000f01',
        type: 'demora',
        status: 'activa',
        unit_id: UNIT_A,
        trip_id: TRIP_A,
        trip_stop_id: STOP_1,
        opened_at: new Date('2026-12-11T16:01:00.000Z'),
        origin_time: new Date('2026-12-11T16:00:00.000Z'),
        detail: { etaAt: '2026-12-11T15:40:00.000Z', delayMinutes: 20 },
        seq: 4,
        resolved_at: null,
        resolved_by: null,
        resolution_note: null,
      },
    ],
    dispatchEvents: [
      {
        id: '01960000-0000-7000-8000-000000000a01',
        entity_type: 'trip',
        entity_id: TRIP_A,
        event_type: 'trip_started',
        payload: { source: 'manual' },
        author_id: SUPERVISOR_ID,
        created_at: new Date('2026-12-11T14:05:00.000Z'),
      },
    ],
    stops: [
      { id: STOP_1, trip_id: TRIP_B, sequence: 1, lat: 21.15, lng: -101.70, eta_at: new Date('2026-12-11T22:30:00.000Z') },
      { id: STOP_2, trip_id: TRIP_B, sequence: 2, lat: 21.16, lng: -101.71, eta_at: new Date('2026-12-11T23:00:00.000Z') },
      { id: STOP_3, trip_id: TRIP_B, sequence: 3, lat: null, lng: null, eta_at: null },
    ],
    tripLive: [],
    livePositions: [],
    verdicts: [],
    seq: 10,
    tripLiveWrites: 0,
  };
}

function createFakePool(fixture: Fixture) {
  const query = async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<{ rows: T[]; rowCount: number | null }> => {
    const flat = sql.replace(/\s+/g, ' ').trim();
    const done = (rows: unknown[]) => ({ rows: rows as T[], rowCount: rows.length });
    const byTime = <Row extends { origin_time: Date }>(left: Row, right: Row) =>
      left.origin_time.getTime() - right.origin_time.getTime();

    if (flat === 'BEGIN' || flat === 'COMMIT' || flat === 'ROLLBACK') return done([]);

    if (flat.startsWith('WITH valid_session AS')) {
      const hash = params[0] as Buffer;
      const entry = Object.values(USERS).find((user) =>
        hashSessionToken(rawTokenByRole[user.role]!).equals(hash),
      );
      if (!entry) return done([]);
      return done([
        {
          session_id: 'session-1',
          expires_at: new Date(Date.now() + 60 * 60_000),
          user_id: entry.id,
          username: entry.username,
          full_name: entry.full_name,
          role: entry.role,
          must_change_password: entry.must_change_password,
        },
      ]);
    }

    // `session_peek` (la ruta del viaje en vivo): valida sin deslizar la sesión.
    if (flat.startsWith('SELECT s.id AS session_id')) {
      const hash = params[0] as Buffer;
      const entry = Object.values(USERS).find((user) =>
        hashSessionToken(rawTokenByRole[user.role]!).equals(hash),
      );
      if (!entry) return done([]);
      return done([
        {
          session_id: 'session-1',
          revoked_at: null,
          expires_at: new Date(Date.now() + 60 * 60_000),
          max_expires_at: new Date(Date.now() + 7 * 24 * 60 * 60_000),
          user_id: entry.id,
          username: entry.username,
          full_name: entry.full_name,
          role: entry.role,
          must_change_password: entry.must_change_password,
          user_status: 'active',
        },
      ]);
    }

    if (flat.startsWith('SELECT id, code, plate, is_active FROM units WHERE id = $1')) {
      const unit = fixture.units.find((row) => row.id === String(params[0]));
      return done(unit ? [unit] : []);
    }

    if (flat.includes('FROM trips t') && flat.includes('t.operational_date = $2::date')) {
      const rows = fixture.trips
        .filter(
          (trip) => trip.unit_id === String(params[0]) && trip.operational_date === params[1],
        )
        // La sentencia ordena por salida real (nulos al final) y el folio desempata.
        .sort((left, right) => {
          const leftAt = left.started_at === null ? Number.POSITIVE_INFINITY : left.started_at.getTime();
          const rightAt =
            right.started_at === null ? Number.POSITIVE_INFINITY : right.started_at.getTime();
          return leftAt - rightAt || left.trip_number - right.trip_number;
        })
        .map((trip) => ({
          id: trip.id,
          trip_number: trip.trip_number,
          status: trip.status,
          started_at: trip.started_at,
          closed_at: trip.closed_at,
          close_source: trip.close_source ?? null,
          verdict: fixture.verdicts.find((verdict) => verdict.trip_id === trip.id)?.verdict ?? null,
          coverage_ratio:
            fixture.verdicts.find((verdict) => verdict.trip_id === trip.id)?.coverage_ratio ?? null,
        }));
      return done(rows);
    }

    if (flat.startsWith('SELECT verdict, coverage_ratio FROM trip_verdicts')) {
      const row = fixture.verdicts.find((verdict) => verdict.trip_id === String(params[0]));
      return done(row ? [{ verdict: row.verdict, coverage_ratio: row.coverage_ratio }] : []);
    }

    if (flat.includes('FROM trip_planned_routes pr')) {
      const ids = params[0] as string[];
      const rows: RouteRecord[] = [];
      for (const id of ids) {
        const candidates = fixture.routes
          .filter((route) => route.trip_id === id)
          .sort(
            (left, right) =>
              Number(right.is_current) - Number(left.is_current) || right.version - left.version,
          );
        const route = candidates[0];
        if (route) rows.push(route);
      }
      return done(rows);
    }

    if (flat.includes('FROM telemetry_points')) {
      const unitId = String(params[0]);
      if (flat.includes('origin_time = $2')) {
        const origin = params[1] as Date;
        const point = fixture.points
          .filter(
            (row) =>
              row.unit_id === unitId &&
              row.origin_time.getTime() === new Date(origin).getTime(),
          )
          // Mismo orden que la sentencia: localizador con fix primero, después
          // cualquier punto con fix y al final el que no lo tiene.
          .sort(
            (left, right) =>
              Number(right.source === 'localizador' && right.valid) -
                Number(left.source === 'localizador' && left.valid) ||
              Number(right.valid) - Number(left.valid) ||
              left.source.localeCompare(right.source),
          )[0];
        return done(point ? [{ lat: String(point.lat), lng: String(point.lng) }] : []);
      }
      const from = new Date(params[1] as Date);
      const to = new Date(params[2] as Date);
      const rows = fixture.points
        .filter(
          (row) => row.unit_id === unitId && row.origin_time >= from && row.origin_time < to,
        )
        .sort((left, right) => byTime(left, right) || left.source.localeCompare(right.source))
        .map((row) => ({
          id: row.id,
          origin_time: row.origin_time,
          lat: String(row.lat),
          lng: String(row.lng),
          source: row.source,
          speed_kmh: row.speed_kmh === null ? null : String(row.speed_kmh),
          valid: row.valid,
        }));
      return done(rows);
    }

    if (flat.includes('FROM geofence_events')) {
      const unitId = String(params[0]);
      if (flat.includes('geofence_key = ANY($2::text[])')) {
        const keys = params[1] as string[];
        const rows = fixture.geofences
          .filter(
            (row) =>
              row.unit_id === unitId && row.event === 'entrada' && keys.includes(row.geofence_key),
          )
          .map((row) => ({ geofence_key: row.geofence_key }));
        return done(rows);
      }
      const from = new Date(params[1] as Date);
      const to = new Date(params[2] as Date);
      const rows = fixture.geofences
        .filter(
          (row) => row.unit_id === unitId && row.origin_time >= from && row.origin_time < to,
        )
        .sort((left, right) => byTime(left, right) || left.id.localeCompare(right.id));
      return done(rows);
    }

    if (flat.includes('FROM alerts a')) {
      const unitId = String(params[0]);
      const from = new Date(params[1] as Date);
      const to = new Date(params[2] as Date);
      const rows = fixture.alerts
        .filter(
          (row) => row.unit_id === unitId && row.origin_time >= from && row.origin_time < to,
        )
        .sort((left, right) => byTime(left, right) || left.id.localeCompare(right.id));
      return done(rows);
    }

    if (flat.includes('FROM dispatch_events')) {
      const ids = params[0] as string[];
      const rows = fixture.dispatchEvents
        .filter((row) => row.entity_type === 'trip' && ids.includes(row.entity_id))
        .sort(
          (left, right) =>
            left.created_at.getTime() - right.created_at.getTime() ||
            left.id.localeCompare(right.id),
        );
      return done(rows);
    }

    if (flat.includes('FROM trip_live')) {
      const row = fixture.tripLive.find((live) => live.trip_id === String(params[0]));
      return done(row ? [row] : []);
    }

    if (flat.startsWith('SELECT lat, lng, origin_time FROM unit_live_position')) {
      const row = fixture.livePositions.find((live) => live.unit_id === String(params[0]));
      return done(row ? [row] : []);
    }

    if (flat.includes('FROM trip_stops')) {
      if (flat.includes('WHERE id = $1')) {
        const row = fixture.stops.find(
          (stop) => stop.id === String(params[0]) && stop.trip_id === String(params[1]),
        );
        return done(row ? [row] : []);
      }
      const rows = fixture.stops
        .filter((stop) => stop.trip_id === String(params[0]) && stop.lat !== null)
        .sort((left, right) => left.sequence - right.sequence);
      return done(rows);
    }

    if (flat.startsWith('SELECT t.id, t.unit_id, t.started_at, t.closed_at FROM trips t')) {
      const trip = fixture.trips.find((row) => row.id === String(params[0]));
      return done(trip ? [trip] : []);
    }

    if (flat.startsWith('SELECT t.id, t.trip_number, t.status, t.unit_id')) {
      const trip = fixture.trips.find((row) => row.id === String(params[0]));
      return done(
        trip
          ? [
              {
                id: trip.id,
                trip_number: trip.trip_number,
                status: trip.status,
                unit_id: trip.unit_id,
                started_at: trip.started_at,
                closed_at: trip.closed_at,
              },
            ]
          : [],
      );
    }

    if (flat.startsWith('UPDATE telemetry_stream_seq')) {
      fixture.seq += 1;
      return done([{ last_seq: fixture.seq }]);
    }

    if (flat.startsWith('INSERT INTO trip_live')) {
      const [tripId, nextStopId, etaAt, delay, distance, pointOrigin, computedAt, seq] =
        params as [
          string,
          string | null,
          Date | null,
          number | null,
          number | null,
          Date | null,
          Date,
          number,
        ];
      const existing = fixture.tripLive.find((live) => live.trip_id === tripId);
      if (!existing) {
        const created: TripLiveRecord = {
          trip_id: tripId,
          next_stop_id: nextStopId,
          eta_at: etaAt,
          delay_minutes: delay,
          distance_remaining_m: distance,
          coverage_ratio: null,
          point_origin_time: pointOrigin,
          computed_at: computedAt,
          seq,
        };
        fixture.tripLive.push(created);
        fixture.tripLiveWrites += 1;
        return done([created]);
      }
      // Otra consulta pudo avanzar la parada entre la lectura y la escritura.
      if (fixture.racedNextStopId !== undefined) {
        existing.next_stop_id = fixture.racedNextStopId;
        fixture.racedNextStopId = undefined;
      }
      const newer =
        existing.computed_at === null ||
        new Date(computedAt).getTime() > existing.computed_at.getTime();
      const sameStop = existing.next_stop_id === nextStopId;
      if (!newer || !sameStop) return done([]);
      existing.eta_at = etaAt;
      existing.delay_minutes = delay;
      existing.distance_remaining_m = distance;
      existing.point_origin_time = pointOrigin;
      existing.computed_at = computedAt;
      existing.seq = seq;
      fixture.tripLiveWrites += 1;
      return done([existing]);
    }

    throw new Error(`Unhandled journey query: ${flat}`);
  };

  const client = {
    query,
    release() {
      // sin recursos que liberar
    },
  };

  return {
    fixture,
    connect: async () => client,
    query,
    end: async () => undefined,
  } as unknown as Pool & { fixture: Fixture };
}

function cookieFor(role: 'supervisor' | 'dueno' | 'vendedor'): Record<string, string> {
  return { [SESSION_COOKIE_NAME]: rawTokenByRole[role]! };
}

interface OsrmStub {
  calls: Array<{ url: string }>;
  /** Resultado por consulta; por defecto, ruta disponible de 20 min / 12 km. */
  handler?: (url: string) => Promise<Response>;
}

async function setup(fixture: Fixture = baseFixture()): Promise<{
  app: FastifyInstance;
  pool: Pool & { fixture: Fixture };
  osrm: OsrmStub;
}> {
  const pool = createFakePool(fixture);
  const osrm: OsrmStub = { calls: [] };
  const app = await buildApp({
    pool,
    cookieSecure: false,
    appTimezone: 'America/Mexico_City',
    osrm: {
      baseUrl: 'http://osrm:5000',
      originSnapRadiusM: 500,
      destSnapRadiusM: 2000,
      timeoutMs: 3000,
      fetch: async (input) => {
        osrm.calls.push({ url: String(input) });
        if (osrm.handler) return osrm.handler(String(input));
        return new Response(
          JSON.stringify({
            code: 'Ok',
            routes: [{ duration: 1200, distance: 12_000 }],
            waypoints: [{ distance: 8 }, { distance: 35 }],
          }),
          { status: 200 },
        );
      },
    },
  });
  await app.ready();
  return { app, pool, osrm };
}

function journeyUrl(unitId: string, date?: string): string {
  return `/api/v1/telemetry/units/${unitId}/journey${date ? `?date=${date}` : ''}`;
}

describe('GET /api/v1/telemetry/units/:id/journey (E05-REQ-40, E05-REQ-43)', () => {
  it('compone viajes, puntos, geocercas, alertas y bitácora ordenados por hora de origen', async () => {
    const { app } = await setup();
    try {
      const response = await app.inject({
        method: 'GET',
        url: journeyUrl(UNIT_A, DAY),
        cookies: cookieFor('supervisor'),
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();

      expect(body.unit).toEqual({ id: UNIT_A, code: 'M-01', plate: 'M-01-PL', isActive: true });
      expect(body.date).toBe(DAY);

      // Los tres viajes del día operativo, con la ruta vigente del primero y
      // sin inventar cierre ni veredicto (AD-37, AD-38).
      expect(body.trips.map((trip: { tripNumber: number }) => trip.tripNumber)).toEqual([1, 2, 3]);
      expect(body.trips[0].plannedRoute).toMatchObject({
        orderMode: 'propuesto',
        osrmService: 'trip',
        totalDistanceMeters: 8500,
      });
      expect(body.trips[1].plannedRoute).toBeNull();
      expect(body.trips[0].closeSource).toBeNull();
      expect(body.trips[0].verdict).toBeNull();
      expect(body.trips[2].startedAt).toBeNull();

      // La línea de tiempo mezcla las cinco fuentes por hora de origen.
      expect(
        body.entries.map((entry: { kind: string; originTime: string }) => [
          entry.kind,
          entry.originTime,
        ]),
      ).toEqual([
        ['viaje', '2026-12-11T14:00:00.000Z'],
        ['bitacora', '2026-12-11T14:05:00.000Z'],
        ['punto', '2026-12-11T14:30:00.000Z'],
        ['punto', '2026-12-11T14:31:00.000Z'],
        ['geocerca', '2026-12-11T14:31:00.000Z'],
        ['alerta', '2026-12-11T16:00:00.000Z'],
        ['viaje', '2026-12-11T20:00:00.000Z'],
        ['viaje', '2026-12-11T22:00:00.000Z'],
      ]);

      // Presencia y trazo: solo los puntos efectivos, con su fuente (INV-1).
      expect(body.points).toHaveLength(2);
      expect(body.points[0]).toMatchObject({ source: 'localizador', valid: true, speedKmh: 32.5 });

      // El resumen se calcula sobre los preferidos y declara la distancia.
      expect(body.summary.pointCount).toBe(2);
      expect(body.summary.firstAt).toBe('2026-12-11T14:30:00.000Z');
      expect(body.summary.lastAt).toBe('2026-12-11T14:31:00.000Z');
      // ~1.11 km entre 21.1219 y 21.1319 de latitud, separados por un minuto.
      expect(body.summary.distanceMeters).toBeGreaterThan(1000);
      expect(body.summary.distanceMeters).toBeLessThan(1200);
    } finally {
      await app.close();
    }
  });

  it('declara el disparador del cierre y el veredicto guardado (E05-REQ-56, E05-REQ-60)', async () => {
    const fixture = baseFixture();
    fixture.trips[0]!.close_source = 'manual';
    fixture.verdicts.push({ trip_id: TRIP_A, verdict: 'completo', coverage_ratio: 0.9 });
    const { app } = await setup(fixture);
    try {
      const response = await app.inject({
        method: 'GET',
        url: journeyUrl(UNIT_A, DAY),
        cookies: cookieFor('supervisor'),
      });
      expect(response.statusCode).toBe(200);
      const body = response.json();

      expect(body.trips[0]).toMatchObject({ closeSource: 'manual', verdict: 'completo' });
      // La cobertura es la del juicio guardado, no una métrica recalculada.
      expect(body.trips[0].coverageRatio).toBe(0.9);
      // Un viaje sin fila en `trip_verdicts` todavía no está juzgado: viaja
      // `null`, no hay estado `pendiente` (AD-38, E05-REQ-60).
      expect(body.trips[1]).toMatchObject({
        closeSource: null,
        verdict: null,
        coverageRatio: null,
      });
    } finally {
      await app.close();
    }
  });

  it('muestra el punto del teléfono cubierto como corroboración, cruzando el borde del día (E05-REQ-43)', async () => {
    const fixture = baseFixture();
    fixture.points = [
      // 23:59:30 local del día consultado.
      {
        id: '01960000-0000-7000-8000-000000000d11',
        unit_id: UNIT_A,
        origin_time: new Date('2026-12-12T05:59:30.000Z'),
        lat: 21.1219,
        lng: -101.6824,
        source: 'telefono',
        speed_kmh: 10,
        valid: true,
      },
      // 00:00:10 local del día siguiente: 40 s y ~30 m después.
      {
        id: '01960000-0000-7000-8000-000000000d12',
        unit_id: UNIT_A,
        origin_time: new Date('2026-12-12T06:00:10.000Z'),
        lat: 21.12217,
        lng: -101.6824,
        source: 'localizador',
        speed_kmh: 12,
        valid: true,
      },
    ];
    fixture.geofences = [];
    fixture.alerts = [];
    fixture.dispatchEvents = [];
    fixture.trips = [];

    const { app } = await setup(fixture);
    try {
      const response = await app.inject({
        method: 'GET',
        url: journeyUrl(UNIT_A, DAY),
        cookies: cookieFor('dueno'),
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      // El localizador que cubre el punto vive fuera del día: no entra como
      // presencia, pero sirvió para decidir.
      expect(body.points).toHaveLength(0);
      expect(body.summary.pointCount).toBe(0);
      expect(body.summary.firstAt).toBeNull();

      const puntos = body.entries.filter((entry: { kind: string }) => entry.kind === 'punto');
      expect(puntos).toHaveLength(1);
      expect(puntos[0].originTime).toBe('2026-12-12T05:59:30.000Z');
      expect(puntos[0].payload).toMatchObject({ source: 'telefono', preferred: false });

      // El borde opuesto: el localizador es del día siguiente y su punto sí es
      // presencia ahí.
      const nextDay = await app.inject({
        method: 'GET',
        url: journeyUrl(UNIT_A, '2026-12-12'),
        cookies: cookieFor('dueno'),
      });
      expect(nextDay.statusCode).toBe(200);
      expect(nextDay.json().points).toHaveLength(1);
      expect(nextDay.json().points[0].source).toBe('localizador');
    } finally {
      await app.close();
    }
  });

  it('no da presencia a un punto sin fix ni deja que un localizador sin fix cubra al teléfono (E05-REQ-43, INV-9)', async () => {
    const fixture = baseFixture();
    fixture.trips = [];
    fixture.routes = [];
    fixture.geofences = [];
    fixture.alerts = [];
    fixture.dispatchEvents = [];
    fixture.points = [
      // Localizador sin fix en la misma ventana que el teléfono: no puede
      // cubrirlo, porque la deduplicación solo compara contra un localizador
      // con fix —la misma regla que aplicó el ingestor—.
      {
        id: '01960000-0000-7000-8000-000000000d51',
        unit_id: UNIT_A,
        origin_time: new Date('2026-12-11T14:30:00.000Z'),
        lat: 21.1219,
        lng: -101.6824,
        source: 'localizador',
        speed_kmh: null,
        valid: false,
      },
      {
        id: '01960000-0000-7000-8000-000000000d52',
        unit_id: UNIT_A,
        origin_time: new Date('2026-12-11T14:30:20.000Z'),
        lat: 21.1219,
        lng: -101.6824,
        source: 'telefono',
        speed_kmh: 12,
        valid: true,
      },
      // Teléfono sin fix: preferido —ningún localizador lo cubre— pero no es
      // presencia, porque un punto sin fix no describe dónde está la unidad.
      {
        id: '01960000-0000-7000-8000-000000000d53',
        unit_id: UNIT_A,
        origin_time: new Date('2026-12-11T14:40:00.000Z'),
        lat: 21.13,
        lng: -101.6824,
        source: 'telefono',
        speed_kmh: null,
        valid: false,
      },
    ];

    const { app } = await setup(fixture);
    try {
      const response = await app.inject({
        method: 'GET',
        url: journeyUrl(UNIT_A, DAY),
        cookies: cookieFor('supervisor'),
      });
      expect(response.statusCode).toBe(200);
      const body = response.json();

      // La presencia es `preferred && valid`: solo el teléfono con fix.
      expect(body.points).toHaveLength(1);
      expect(body.points[0]).toMatchObject({ source: 'telefono', valid: true });
      expect(body.summary.pointCount).toBe(1);

      const puntos = body.entries.filter((entry: { kind: string }) => entry.kind === 'punto');
      expect(puntos).toHaveLength(3);
      // El teléfono no quedó cubierto por el localizador sin fix.
      expect(puntos[0].payload).toMatchObject({
        source: 'localizador',
        preferred: true,
        valid: false,
      });
      expect(puntos[1].payload).toMatchObject({
        source: 'telefono',
        preferred: true,
        valid: true,
      });
      // El sin fix no desaparece: queda como corroboración (AD-31).
      expect(puntos[2].payload).toMatchObject({
        source: 'telefono',
        preferred: true,
        valid: false,
      });
    } finally {
      await app.close();
    }
  });

  it('no suma el salto entre dos puntos separados por horas (INV-9)', async () => {
    const fixture = baseFixture();
    fixture.trips = [];
    fixture.routes = [];
    fixture.geofences = [];
    fixture.alerts = [];
    fixture.dispatchEvents = [];
    fixture.points = [
      {
        id: '01960000-0000-7000-8000-000000000d61',
        unit_id: UNIT_A,
        origin_time: new Date('2026-12-11T14:00:00.000Z'),
        lat: 21.1219,
        lng: -101.6824,
        source: 'localizador',
        speed_kmh: 30,
        valid: true,
      },
      {
        id: '01960000-0000-7000-8000-000000000d62',
        unit_id: UNIT_A,
        origin_time: new Date('2026-12-11T14:05:00.000Z'),
        lat: 21.1319,
        lng: -101.6824,
        source: 'localizador',
        speed_kmh: 30,
        valid: true,
      },
      // Cuatro horas después, a treinta kilómetros: es un hueco sin telemetría,
      // no un recorrido.
      {
        id: '01960000-0000-7000-8000-000000000d63',
        unit_id: UNIT_A,
        origin_time: new Date('2026-12-11T18:05:00.000Z'),
        lat: 21.4019,
        lng: -101.6824,
        source: 'localizador',
        speed_kmh: 30,
        valid: true,
      },
    ];

    const { app } = await setup(fixture);
    try {
      const response = await app.inject({
        method: 'GET',
        url: journeyUrl(UNIT_A, DAY),
        cookies: cookieFor('supervisor'),
      });
      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.points).toHaveLength(3);
      // Solo el segmento contiguo de cinco minutos suma; el salto de horas no.
      expect(body.summary.distanceMeters).toBeGreaterThan(1000);
      expect(body.summary.distanceMeters).toBeLessThan(1200);
    } finally {
      await app.close();
    }
  });

  it('ordena los viajes por hora de arranque y usa el folio solo para desempatar (E05-REQ-40)', async () => {
    const fixture = baseFixture();
    fixture.points = [];
    fixture.geofences = [];
    fixture.alerts = [];
    fixture.dispatchEvents = [];
    fixture.routes = [];
    fixture.trips = [
      {
        id: TRIP_A,
        trip_number: 5,
        status: 'cerrado',
        unit_id: UNIT_A,
        operational_date: DAY,
        started_at: new Date('2026-12-11T16:00:00.000Z'),
        closed_at: new Date('2026-12-11T18:00:00.000Z'),
      },
      {
        id: TRIP_B,
        trip_number: 4,
        status: 'cerrado',
        unit_id: UNIT_A,
        operational_date: DAY,
        started_at: new Date('2026-12-11T14:00:00.000Z'),
        closed_at: new Date('2026-12-11T15:00:00.000Z'),
      },
      {
        id: TRIP_ASSIGNED,
        trip_number: 3,
        status: 'asignado',
        unit_id: UNIT_A,
        operational_date: DAY,
        started_at: null,
        closed_at: null,
      },
    ];

    const { app } = await setup(fixture);
    try {
      const response = await app.inject({
        method: 'GET',
        url: journeyUrl(UNIT_A, DAY),
        cookies: cookieFor('supervisor'),
      });
      expect(response.statusCode).toBe(200);
      // El folio no ordena la jornada: manda la salida real y el viaje sin
      // arrancar queda al final.
      expect(response.json().trips.map((trip: { tripId: string }) => trip.tripId)).toEqual([
        TRIP_B,
        TRIP_A,
        TRIP_ASSIGNED,
      ]);
    } finally {
      await app.close();
    }
  });

  it('usa hoy en la zona de la aplicación cuando no hay fecha', async () => {
    const fixture = baseFixture();
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Mexico_City',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const { app } = await setup(fixture);
    try {
      const response = await app.inject({
        method: 'GET',
        url: journeyUrl(UNIT_A),
        cookies: cookieFor('supervisor'),
      });
      expect(response.statusCode).toBe(200);
      expect(response.json().date).toBe(today);
    } finally {
      await app.close();
    }
  });

  it('rechaza una fecha imposible y una unidad desconocida, y sirve la unidad inactiva (E05-REQ-40)', async () => {
    const { app } = await setup();
    try {
      const badDate = await app.inject({
        method: 'GET',
        url: journeyUrl(UNIT_A, '2026-02-31'),
        cookies: cookieFor('supervisor'),
      });
      expect(badDate.statusCode).toBe(400);
      expect(badDate.json().code).toBe('VALIDATION_ERROR');

      const unknown = await app.inject({
        method: 'GET',
        url: journeyUrl(UNIT_UNKNOWN, DAY),
        cookies: cookieFor('supervisor'),
      });
      expect(unknown.statusCode).toBe(404);
      expect(unknown.json().code).toBe('TELEMETRY_UNIT_UNKNOWN');

      // Una unidad dada de baja conserva su historia: la jornada se sirve y el
      // catálogo declara que ya no está activa. El 404 es solo para la que no
      // existe.
      const inactive = await app.inject({
        method: 'GET',
        url: journeyUrl(UNIT_INACTIVE, DAY),
        cookies: cookieFor('supervisor'),
      });
      expect(inactive.statusCode).toBe(200);
      expect(inactive.json().unit).toEqual({
        id: UNIT_INACTIVE,
        code: 'M-02',
        plate: null,
        isActive: false,
      });
      expect(inactive.json().date).toBe(DAY);
    } finally {
      await app.close();
    }
  });

  it('niega la jornada al vendedor y a quien no tiene sesión (INV-15)', async () => {
    const { app } = await setup();
    try {
      const vendor = await app.inject({
        method: 'GET',
        url: journeyUrl(UNIT_A, DAY),
        cookies: cookieFor('vendedor'),
      });
      expect(vendor.statusCode).toBe(403);
      expect(vendor.json().code).toBe('FORBIDDEN');

      const anonymous = await app.inject({ method: 'GET', url: journeyUrl(UNIT_A, DAY) });
      expect(anonymous.statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });
});

describe('GET /api/v1/telemetry/trips/:id/track (E05-REQ-42)', () => {
  it('devuelve los puntos por hora de origen con su fuente', async () => {
    const fixture = baseFixture();
    // El doble los entrega desordenados: la sentencia pide el orden.
    fixture.points = [
      {
        id: '01960000-0000-7000-8000-000000000d22',
        unit_id: UNIT_A,
        origin_time: new Date('2026-12-11T22:30:00.000Z'),
        lat: 21.14,
        lng: -101.69,
        source: 'localizador',
        speed_kmh: 30,
        valid: true,
      },
      {
        id: '01960000-0000-7000-8000-000000000d21',
        unit_id: UNIT_A,
        origin_time: new Date('2026-12-11T22:10:00.000Z'),
        lat: 21.13,
        lng: -101.68,
        source: 'telefono',
        speed_kmh: 25,
        valid: true,
      },
    ];

    const { app } = await setup(fixture);
    try {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/track`,
        cookies: cookieFor('supervisor'),
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.tripId).toBe(TRIP_B);
      expect(body.points).toEqual([
        {
          lat: 21.13,
          lng: -101.68,
          at: '2026-12-11T22:10:00.000Z',
          source: 'telefono',
          valid: true,
        },
        {
          lat: 21.14,
          lng: -101.69,
          at: '2026-12-11T22:30:00.000Z',
          source: 'localizador',
          valid: true,
        },
      ]);
    } finally {
      await app.close();
    }
  });

  it('devuelve lista vacía para un viaje asignado y 404 para uno desconocido', async () => {
    const { app } = await setup();
    try {
      const assigned = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_ASSIGNED}/track`,
        cookies: cookieFor('supervisor'),
      });
      expect(assigned.statusCode).toBe(200);
      expect(assigned.json()).toEqual({ tripId: TRIP_ASSIGNED, points: [] });

      const missing = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_MISSING}/track`,
        cookies: cookieFor('dueno'),
      });
      expect(missing.statusCode).toBe(404);
      expect(missing.json().code).toBe('TRIP_NOT_FOUND');
    } finally {
      await app.close();
    }
  });

  it('corta la trayectoria de un viaje cerrado en su hora de cierre (E05-REQ-42)', async () => {
    const fixture = baseFixture();
    // El viaje 1 ya cerró: los puntos posteriores pertenecen a la unidad, no a
    // su trayectoria, y sumarlos inventaría recorrido después del cierre.
    fixture.points = [
      {
        id: '01960000-0000-7000-8000-000000000d71',
        unit_id: UNIT_A,
        origin_time: new Date('2026-12-11T14:10:00.000Z'),
        lat: 21.13,
        lng: -101.68,
        source: 'localizador',
        speed_kmh: 30,
        valid: true,
      },
      {
        id: '01960000-0000-7000-8000-000000000d72',
        unit_id: UNIT_A,
        origin_time: new Date('2026-12-11T19:59:59.000Z'),
        lat: 21.14,
        lng: -101.69,
        source: 'localizador',
        speed_kmh: 30,
        valid: true,
      },
      // Justo en el borde del cierre: el rango es semiabierto, como el del día.
      {
        id: '01960000-0000-7000-8000-000000000d73',
        unit_id: UNIT_A,
        origin_time: new Date('2026-12-11T20:00:00.000Z'),
        lat: 21.15,
        lng: -101.7,
        source: 'localizador',
        speed_kmh: 30,
        valid: true,
      },
      {
        id: '01960000-0000-7000-8000-000000000d74',
        unit_id: UNIT_A,
        origin_time: new Date('2026-12-11T21:30:00.000Z'),
        lat: 21.16,
        lng: -101.71,
        source: 'localizador',
        speed_kmh: 30,
        valid: true,
      },
    ];

    const { app } = await setup(fixture);
    try {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_A}/track`,
        cookies: cookieFor('supervisor'),
      });
      expect(response.statusCode).toBe(200);
      expect(response.json().points.map((point: { at: string }) => point.at)).toEqual([
        '2026-12-11T14:10:00.000Z',
        '2026-12-11T19:59:59.000Z',
      ]);
    } finally {
      await app.close();
    }
  });

  it('niega la trayectoria al vendedor (INV-15)', async () => {
    const { app } = await setup();
    try {
      const vendor = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/track`,
        cookies: cookieFor('vendedor'),
      });
      expect(vendor.statusCode).toBe(403);
    } finally {
      await app.close();
    }
  });
});

describe('GET /api/v1/telemetry/trips/:id/live (E05-REQ-44..46, INV-9)', () => {
  /**
   * Foto viva del viaje 2 con posición reciente.
   *
   * La posición se ancla al reloj: el ETA vivo no se calcula desde un punto de
   * hace horas (`E05-REQ-45`), así que una hora fija dejaría todas estas
   * pruebas sin cálculo. El punto de referencia existe en `telemetry_points`
   * para medir el movimiento entre dos cálculos.
   */
  function liveFixture(): Fixture {
    const fixture = baseFixture();
    const liveAt = new Date(Date.now() - 2 * 60_000);
    // La evidencia de geocerca del viaje 1 marcaría la primera parada del viaje
    // 2 como visitada; el viaje en vivo arranca sin entradas previas.
    fixture.geofences = [];
    fixture.livePositions = [
      {
        unit_id: UNIT_A,
        lat: 21.1305,
        lng: -101.6824,
        origin_time: liveAt,
      },
    ];
    fixture.points.push({
      id: '01960000-0000-7000-8000-000000000d31',
      unit_id: UNIT_A,
      origin_time: liveAt,
      lat: 21.1305,
      lng: -101.6824,
      source: 'localizador',
      speed_kmh: 40,
      valid: true,
    });
    return fixture;
  }

  /** Punto en movimiento: la posición viva y su referencia se mueven juntas. */
  function movePosition(fixture: Fixture, lat: number, originTime: Date): void {
    fixture.livePositions[0] = { ...fixture.livePositions[0]!, lat, origin_time: originTime };
    fixture.points.push({
      id: `01960000-0000-7000-8000-${originTime.getTime().toString(16).padStart(12, '0')}`,
      unit_id: UNIT_A,
      origin_time: originTime,
      lat,
      lng: -101.6824,
      source: 'localizador',
      speed_kmh: 40,
      valid: true,
    });
  }

  it('deriva la parada de la evidencia, escribe el ETA y no toca el plan (E05-REQ-44)', async () => {
    const fixture = liveFixture();
    const plannedEta = new Date(fixture.stops[0]!.eta_at!);
    const { app, pool } = await setup(fixture);
    try {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
        cookies: cookieFor('supervisor'),
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      // La primera parada con pin sin evidencia de entrada.
      expect(body.nextStopId).toBe(STOP_1);
      expect(body.tripNumber).toBe(2);
      expect(body.status).toBe('en_curso');
      expect(body.distanceRemainingM).toBe(12_000);
      expect(body.etaAt).toBeTruthy();
      expect(body.computedAt).toBeTruthy();
      expect(body.coverageRatio).toBeNull();
      expect(body.verdict).toBeNull();

      // La proyección quedó escrita; el plan conserva su ETA (INV-10).
      expect(pool.fixture.tripLive).toHaveLength(1);
      expect(pool.fixture.tripLive[0]).toMatchObject({
        trip_id: TRIP_B,
        next_stop_id: STOP_1,
        distance_remaining_m: 12_000,
      });
      expect(pool.fixture.stops[0]!.eta_at!.getTime()).toBe(plannedEta.getTime());
      expect(pool.fixture.routes).toHaveLength(1);
      expect(pool.fixture.routes[0]!.computed_at).toEqual(
        new Date('2026-12-11T13:00:00.000Z'),
      );
      // El ETA vivo es la salida de OSRM contada desde el cálculo.
      expect(Date.parse(body.etaAt) - Date.parse(body.computedAt)).toBe(20 * 60_000);
    } finally {
      await app.close();
    }
  });

  it('publica el veredicto guardado con su cobertura (E05-REQ-56)', async () => {
    const fixture = liveFixture();
    fixture.verdicts.push({ trip_id: TRIP_B, verdict: 'incompleto', coverage_ratio: 0.5 });
    const { app } = await setup(fixture);
    try {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
        cookies: cookieFor('supervisor'),
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        verdict: 'incompleto',
        coverageRatio: 0.5,
      });
    } finally {
      await app.close();
    }
  });

  it('informa la demora en minutos contra el ETA planeado de la parada (E05-REQ-46)', async () => {
    const osrmThirtyMinutes = async () =>
      new Response(
        JSON.stringify({
          code: 'Ok',
          routes: [{ duration: 30 * 60, distance: 9000 }],
          waypoints: [{ distance: 8 }, { distance: 35 }],
        }),
        { status: 200 },
      );

    // La llegada proyectada es ahora + 30 min y el plan de la parada la espera
    // en ahora + 5 min: veinticinco minutos de demora.
    const onTimeFixture = liveFixture();
    onTimeFixture.stops[0]!.eta_at = new Date(Date.now() + 5 * 60_000);
    const onTime = await setup(onTimeFixture);
    onTime.osrm.handler = osrmThirtyMinutes;
    try {
      const response = await onTime.app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
        cookies: cookieFor('supervisor'),
      });
      expect(response.statusCode).toBe(200);
      expect(response.json().delayMinutes).toBe(25);
      expect(response.json().distanceRemainingM).toBe(9000);
    } finally {
      await onTime.app.close();
    }

    // La misma llegada con el plan en ahora + 30 min: sin demora, no un número
    // negativo.
    const aheadFixture = liveFixture();
    aheadFixture.stops[0]!.eta_at = new Date(Date.now() + 30 * 60_000);
    const ahead = await setup(aheadFixture);
    ahead.osrm.handler = osrmThirtyMinutes;
    try {
      const response = await ahead.app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
        cookies: cookieFor('supervisor'),
      });
      expect(response.statusCode).toBe(200);
      expect(response.json().delayMinutes).toBe(0);
    } finally {
      await ahead.app.close();
    }
  });

  it('no recalcula dentro de sesenta segundos ni bajo doscientos metros, y sí al moverse (E05-REQ-45)', async () => {
    const fixture = liveFixture();
    const { app, osrm } = await setup(fixture);
    try {
      const first = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
        cookies: cookieFor('supervisor'),
      });
      expect(first.statusCode).toBe(200);
      expect(osrm.calls).toHaveLength(1);
      const firstEta = first.json().etaAt;
      const firstSeq = first.json().seq;

      // Sin movimiento: no hay consulta a OSRM ni escritura nueva.
      const second = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
        cookies: cookieFor('supervisor'),
      });
      expect(second.statusCode).toBe(200);
      expect(osrm.calls).toHaveLength(1);
      expect(second.json().etaAt).toBe(firstEta);
      expect(second.json().seq).toBe(firstSeq);

      // 250 m al norte: la posición viva se movió y el cálculo se rehace.
      const moved = 0.00225; // ~250 m de latitud
      const movedLat = 21.1305 + moved;
      movePosition(fixture, movedLat, new Date());
      const third = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
        cookies: cookieFor('supervisor'),
      });
      expect(third.statusCode).toBe(200);
      expect(osrm.calls).toHaveLength(2);
      expect(third.json().seq).toBeGreaterThan(firstSeq);
      // El nuevo cálculo usa la posición nueva como origen.
      expect(osrm.calls[1]!.url).toContain(String(movedLat));
    } finally {
      await app.close();
    }
  });

  it('conserva el último ETA cuando OSRM no responde (INV-9)', async () => {
    const fixture = liveFixture();
    const { app, osrm } = await setup(fixture);
    try {
      const first = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
        cookies: cookieFor('supervisor'),
      });
      expect(first.statusCode).toBe(200);
      const storedEta = first.json().etaAt;
      const storedDistance = first.json().distanceRemainingM;

      // El servicio interno deja de responder y la unidad se movió: el
      // recálculo falla y lo guardado no se borra.
      osrm.handler = async () =>
        new Response(JSON.stringify({ code: 'NoRoute' }), { status: 400 });
      movePosition(fixture, 21.14, new Date());

      const second = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
        cookies: cookieFor('supervisor'),
      });
      expect(second.statusCode).toBe(200);
      expect(osrm.calls.length).toBeGreaterThan(1);
      expect(second.json().etaAt).toBe(storedEta);
      expect(second.json().distanceRemainingM).toBe(storedDistance);
      expect(second.json().nextStopId).toBe(STOP_1);
    } finally {
      await app.close();
    }
  });

  it('devuelve los campos vivos nulos cuando no hay posición ni ETA planeado (INV-13)', async () => {
    const fixture = liveFixture();
    fixture.livePositions = [];
    fixture.stops[0]!.eta_at = null;
    const { app, osrm } = await setup(fixture);
    try {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
        cookies: cookieFor('supervisor'),
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        tripId: TRIP_B,
        nextStopId: null,
        etaAt: null,
        delayMinutes: null,
        distanceRemainingM: null,
        coverageRatio: null,
        computedAt: null,
        seq: 0,
      });
      expect(osrm.calls).toHaveLength(0);
      expect(fixture.tripLive).toHaveLength(0);
    } finally {
      await app.close();
    }
  });

  it('no devuelve un ETA vivo para un viaje asignado o cerrado', async () => {
    const fixture = liveFixture();
    const { app, osrm } = await setup(fixture);
    try {
      const assigned = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_ASSIGNED}/live`,
        cookies: cookieFor('dueno'),
      });
      expect(assigned.statusCode).toBe(200);
      expect(assigned.json()).toMatchObject({ status: 'asignado', etaAt: null, seq: 0 });
      expect(osrm.calls).toHaveLength(0);

      const closed = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_A}/live`,
        cookies: cookieFor('dueno'),
      });
      expect(closed.statusCode).toBe(200);
      expect(closed.json().status).toBe('cerrado');
      expect(osrm.calls).toHaveLength(0);
      expect(fixture.tripLive).toHaveLength(0);
    } finally {
      await app.close();
    }
  });

  it('no pisa la próxima parada que posee el ingestor', async () => {
    const fixture = liveFixture();
    // La 5.3 ya avanzó la parada: la 1 quedó visitada y la próxima es la 2.
    fixture.geofences.push({
      id: '01960000-0000-7000-8000-000000000e02',
      unit_id: UNIT_A,
      trip_id: TRIP_B,
      geofence_kind: 'parada',
      geofence_key: `parada:${STOP_1}`,
      event: 'entrada',
      origin_time: new Date('2026-12-11T22:05:00.000Z'),
      point_id: '01960000-0000-7000-8000-000000000d02',
    });
    fixture.tripLive = [
      {
        trip_id: TRIP_B,
        next_stop_id: STOP_2,
        eta_at: null,
        delay_minutes: null,
        distance_remaining_m: null,
        coverage_ratio: null,
        point_origin_time: null,
        computed_at: null,
        seq: 7,
      },
    ];

    const { app, pool } = await setup(fixture);
    try {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
        cookies: cookieFor('supervisor'),
      });
      expect(response.statusCode).toBe(200);
      expect(response.json().nextStopId).toBe(STOP_2);
      expect(pool.fixture.tripLive[0]!.next_stop_id).toBe(STOP_2);
      expect(pool.fixture.tripLive[0]!.eta_at).not.toBeNull();
    } finally {
      await app.close();
    }
  });

  it('limpia la foto cuando la secuencia de paradas terminó', async () => {
    const fixture = liveFixture();
    // El ingestor dejó la próxima parada en nulo al visitar la última: el ETA
    // que quedó guardado ya no pertenece a ninguna parada pendiente.
    fixture.tripLive = [
      {
        trip_id: TRIP_B,
        next_stop_id: null,
        eta_at: new Date('2026-12-11T22:30:00.000Z'),
        delay_minutes: 12,
        distance_remaining_m: 3000,
        coverage_ratio: null,
        point_origin_time: new Date('2026-12-11T22:10:00.000Z'),
        computed_at: new Date('2026-12-11T22:10:00.000Z'),
        seq: 12,
      },
    ];

    const { app, pool, osrm } = await setup(fixture);
    try {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
        cookies: cookieFor('supervisor'),
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        nextStopId: null,
        etaAt: null,
        delayMinutes: null,
        distanceRemainingM: null,
      });
      // La limpieza no pide ruta: no hay destino al que estimar.
      expect(osrm.calls).toHaveLength(0);
      expect(pool.fixture.tripLive[0]).toMatchObject({
        next_stop_id: null,
        eta_at: null,
        delay_minutes: null,
        distance_remaining_m: null,
      });
    } finally {
      await app.close();
    }
  });

  it('publica la parada guardada sin pin con los campos vivos nulos (INV-9)', async () => {
    const fixture = liveFixture();
    // STOP_3 es la comida: existe en el plan, no tiene pin y no se rutea.
    const staleEta = new Date('2026-12-11T23:30:00.000Z');
    fixture.tripLive = [
      {
        trip_id: TRIP_B,
        next_stop_id: STOP_3,
        eta_at: staleEta,
        delay_minutes: 18,
        distance_remaining_m: 4200,
        coverage_ratio: null,
        point_origin_time: new Date('2026-12-11T22:10:00.000Z'),
        computed_at: new Date('2026-12-11T22:10:00.000Z'),
        seq: 9,
      },
    ];

    const { app, pool, osrm } = await setup(fixture);
    try {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
        cookies: cookieFor('supervisor'),
      });
      expect(response.statusCode).toBe(200);
      // El ETA guardado pertenece a otra parada: no se empareja con esta.
      expect(response.json()).toMatchObject({
        nextStopId: STOP_3,
        etaAt: null,
        delayMinutes: null,
        distanceRemainingM: null,
        computedAt: null,
      });
      expect(osrm.calls).toHaveLength(0);
      // La fila no se toca: la escritura condicional no puede cambiar la parada
      // y la 5.4 no la pisa (AD-34).
      expect(pool.fixture.tripLive[0]).toMatchObject({
        next_stop_id: STOP_3,
        eta_at: staleEta,
        delay_minutes: 18,
      });
    } finally {
      await app.close();
    }
  });

  it('mide el movimiento contra el localizador con fix cuando dos fuentes comparten la hora', async () => {
    const fixture = liveFixture();
    const computedAt = new Date();
    const originTime = new Date(computedAt.getTime() - 10_000);
    // A la misma hora, el localizador está en la posición viva y el teléfono a
    // ~300 m: si la referencia fuera el teléfono, el viaje se recalcularía.
    fixture.points.push(
      {
        id: '01960000-0000-7000-8000-000000000d41',
        unit_id: UNIT_A,
        origin_time: originTime,
        lat: 21.1305,
        lng: -101.6824,
        source: 'localizador',
        speed_kmh: 40,
        valid: true,
      },
      {
        id: '01960000-0000-7000-8000-000000000d42',
        unit_id: UNIT_A,
        origin_time: originTime,
        lat: 21.1332,
        lng: -101.6824,
        source: 'telefono',
        speed_kmh: 0,
        valid: true,
      },
    );
    fixture.livePositions = [
      { unit_id: UNIT_A, lat: 21.1305, lng: -101.6824, origin_time: originTime },
    ];
    fixture.tripLive = [
      {
        trip_id: TRIP_B,
        next_stop_id: STOP_1,
        eta_at: new Date('2026-12-11T22:30:00.000Z'),
        delay_minutes: 1,
        distance_remaining_m: 1200,
        coverage_ratio: null,
        point_origin_time: originTime,
        computed_at: computedAt,
        seq: 20,
      },
    ];

    const { app, osrm } = await setup(fixture);
    try {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
        cookies: cookieFor('supervisor'),
      });
      expect(response.statusCode).toBe(200);
      // El ancla es el localizador: la unidad no se movió y no hay recálculo.
      expect(osrm.calls).toHaveLength(0);
      expect(response.json().seq).toBe(20);
    } finally {
      await app.close();
    }
  });

  it('calcula el ETA vivo y deja la demora nula cuando la parada no tiene ETA planeado (E05-REQ-46)', async () => {
    const fixture = liveFixture();
    fixture.stops[0]!.eta_at = null;
    const { app, pool } = await setup(fixture);
    try {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
        cookies: cookieFor('supervisor'),
      });
      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.nextStopId).toBe(STOP_1);
      expect(body.etaAt).toBeTruthy();
      expect(body.distanceRemainingM).toBe(12_000);
      // Sin ETA planeado no hay contra qué comparar: nulo, no un cero que se
      // leería como «a tiempo».
      expect(body.delayMinutes).toBeNull();
      expect(pool.fixture.tripLive[0]).toMatchObject({ delay_minutes: null });
    } finally {
      await app.close();
    }
  });

  it('no recalcula desde una posición viva de hace horas (E05-REQ-45)', async () => {
    const fixture = liveFixture();
    const storedEta = new Date('2026-12-11T22:30:00.000Z');
    const staleAt = new Date(Date.now() - 3 * 60 * 60_000);
    // La foto guardada es válida; la posición viva quedó vieja hace tres horas.
    fixture.livePositions = [
      {
        unit_id: UNIT_A,
        lat: 21.1305,
        lng: -101.6824,
        origin_time: staleAt,
      },
    ];
    fixture.tripLive = [
      {
        trip_id: TRIP_B,
        next_stop_id: STOP_1,
        eta_at: storedEta,
        delay_minutes: 4,
        distance_remaining_m: 2400,
        coverage_ratio: null,
        point_origin_time: staleAt,
        computed_at: staleAt,
        seq: 18,
      },
    ];

    const { app, osrm, pool } = await setup(fixture);
    try {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
        cookies: cookieFor('supervisor'),
      });
      expect(response.statusCode).toBe(200);
      // Ni ruta ni escritura: se devuelve la última foto, que la pantalla
      // declara con su hora.
      expect(osrm.calls).toHaveLength(0);
      expect(pool.fixture.tripLiveWrites).toBe(0);
      expect(response.json()).toMatchObject({
        nextStopId: STOP_1,
        etaAt: storedEta.toISOString(),
        delayMinutes: 4,
        distanceRemainingM: 2400,
        computedAt: staleAt.toISOString(),
        seq: 18,
      });
    } finally {
      await app.close();
    }
  });

  it('comparte un solo cálculo entre dos consultas simultáneas (E05-REQ-45)', async () => {
    const fixture = liveFixture();
    const { app, osrm, pool } = await setup(fixture);
    // La ruta tarda: la primera consulta sigue en vuelo cuando llega la segunda.
    let calls = 0;
    osrm.handler = async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 50));
      return new Response(
        JSON.stringify({
          code: 'Ok',
          routes: [{ duration: 1200, distance: 12_000 }],
          waypoints: [{ distance: 8 }, { distance: 35 }],
        }),
        { status: 200 },
      );
    };
    try {
      const [first, second] = await Promise.all([
        app.inject({
          method: 'GET',
          url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
          cookies: cookieFor('supervisor'),
        }),
        app.inject({
          method: 'GET',
          url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
          cookies: cookieFor('dueno'),
        }),
      ]);
      expect(first.statusCode).toBe(200);
      expect(second.statusCode).toBe(200);
      // Una sola llamada a OSRM y una sola escritura para las dos consultas.
      expect(calls).toBe(1);
      expect(pool.fixture.tripLiveWrites).toBe(1);
      expect(pool.fixture.tripLive).toHaveLength(1);
      expect(first.json().etaAt).toBe(second.json().etaAt);
    } finally {
      await app.close();
    }
  });

  it('conserva lo guardado cuando la escritura la rechaza una foto más nueva (E05-REQ-45)', async () => {
    const fixture = liveFixture();
    const storedEta = new Date('2026-12-11T22:30:00.000Z');
    // Otra consulta calculó con un reloj posterior y su foto es la verdad
    // confirmada; sin punto de referencia hay que recalcular, y la escritura
    // pierde la carrera.
    fixture.tripLive = [
      {
        trip_id: TRIP_B,
        next_stop_id: STOP_1,
        eta_at: storedEta,
        delay_minutes: 2,
        distance_remaining_m: 1100,
        coverage_ratio: null,
        point_origin_time: null,
        computed_at: new Date(Date.now() + 60_000),
        seq: 25,
      },
    ];

    const { app, osrm, pool } = await setup(fixture);
    try {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
        cookies: cookieFor('supervisor'),
      });
      expect(response.statusCode).toBe(200);
      expect(osrm.calls).toHaveLength(1);
      // La escritura no aplicó: se publica la foto guardada, no la calculada.
      expect(pool.fixture.tripLiveWrites).toBe(0);
      expect(response.json()).toMatchObject({
        nextStopId: STOP_1,
        etaAt: storedEta.toISOString(),
        distanceRemainingM: 1100,
        seq: 25,
      });
    } finally {
      await app.close();
    }
  });

  it('no publica un ETA cuando la parada cambió entre la lectura y la escritura (E05-REQ-45)', async () => {
    const fixture = liveFixture();
    const { app, pool } = await setup(fixture);
    try {
      const first = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
        cookies: cookieFor('supervisor'),
      });
      expect(first.statusCode).toBe(200);
      const firstEta = first.json().etaAt;
      expect(pool.fixture.tripLiveWrites).toBe(1);

      // El ingestor avanzó la parada mientras esta consulta calculaba: la
      // escritura exige la misma parada y no publica un ETA ajeno.
      pool.fixture.tripLive[0]!.computed_at = new Date(Date.now() - 5 * 60_000);
      pool.fixture.racedNextStopId = STOP_2;
      const second = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
        cookies: cookieFor('supervisor'),
      });
      expect(second.statusCode).toBe(200);
      expect(pool.fixture.tripLiveWrites).toBe(1);
      // La verdad confirmada es la de la fila: la parada nueva, sin el ETA que
      // esta consulta calculó para la anterior.
      expect(second.json().nextStopId).toBe(STOP_2);
      expect(second.json().etaAt).toBe(firstEta);
    } finally {
      await app.close();
    }
  });

  it('devuelve el id observado con campos nulos cuando la parada guardada ya no existe (E05-REQ-44)', async () => {
    const fixture = liveFixture();
    // La parada se retiró del plan con una cancelación: la fila queda apuntando
    // a un id que ya no existe y su ETA no pertenece a ninguna parada viva.
    const missingStopId = '01960000-0000-7000-8000-000000000cff';
    fixture.tripLive = [
      {
        trip_id: TRIP_B,
        next_stop_id: missingStopId,
        eta_at: new Date('2026-12-11T22:30:00.000Z'),
        delay_minutes: 9,
        distance_remaining_m: 5100,
        coverage_ratio: null,
        point_origin_time: new Date('2026-12-11T22:10:00.000Z'),
        computed_at: new Date('2026-12-11T22:10:00.000Z'),
        seq: 15,
      },
    ];

    const { app, osrm, pool } = await setup(fixture);
    try {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
        cookies: cookieFor('supervisor'),
      });
      expect(response.statusCode).toBe(200);
      // El id observado viaja con los campos vivos nulos: la pantalla ve a qué
      // parada se refería la foto sin recibir el ETA de otra.
      expect(response.json()).toMatchObject({
        nextStopId: missingStopId,
        etaAt: null,
        delayMinutes: null,
        distanceRemainingM: null,
        computedAt: null,
      });
      expect(osrm.calls).toHaveLength(0);
      // La limpieza usa el id observado y aplica una sola vez.
      expect(pool.fixture.tripLiveWrites).toBe(1);
      expect(pool.fixture.tripLive[0]).toMatchObject({
        next_stop_id: missingStopId,
        eta_at: null,
        delay_minutes: null,
        distance_remaining_m: null,
        point_origin_time: null,
      });

      const second = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
        cookies: cookieFor('supervisor'),
      });
      expect(second.statusCode).toBe(200);
      expect(pool.fixture.tripLiveWrites).toBe(1);
    } finally {
      await app.close();
    }
  });

  it('limpia la foto de un viaje cerrado o cancelado y la publica enmascarada (E05-REQ-44)', async () => {
    const fixture = liveFixture();
    const cancelledTripId = '01960000-0000-7000-8000-000000000b04';
    fixture.trips.push({
      id: cancelledTripId,
      trip_number: 4,
      status: 'cancelado',
      unit_id: UNIT_A,
      operational_date: DAY,
      started_at: new Date('2026-12-11T21:00:00.000Z'),
      closed_at: null,
    });
    const photo = (tripId: string): TripLiveRecord => ({
      trip_id: tripId,
      next_stop_id: STOP_2,
      eta_at: new Date('2026-12-11T23:30:00.000Z'),
      delay_minutes: 7,
      distance_remaining_m: 4200,
      coverage_ratio: null,
      point_origin_time: new Date('2026-12-11T22:10:00.000Z'),
      computed_at: new Date('2026-12-11T22:10:00.000Z'),
      seq: 22,
    });
    fixture.tripLive = [photo(TRIP_A), photo(cancelledTripId)];

    const { app, osrm, pool } = await setup(fixture);
    try {
      for (const [tripId, status] of [
        [TRIP_A, 'cerrado'],
        [cancelledTripId, 'cancelado'],
      ] as const) {
        const response = await app.inject({
          method: 'GET',
          url: `/api/v1/telemetry/trips/${tripId}/live`,
          cookies: cookieFor('supervisor'),
        });
        expect(response.statusCode).toBe(200);
        // La foto de una parada no vale fuera de curso: se limpia y se publica
        // sin ETA, demora ni distancia.
        expect(response.json()).toMatchObject({
          status,
          nextStopId: STOP_2,
          etaAt: null,
          delayMinutes: null,
          distanceRemainingM: null,
          computedAt: null,
        });
      }
      expect(osrm.calls).toHaveLength(0);
      expect(pool.fixture.tripLiveWrites).toBe(2);
      expect(pool.fixture.tripLive.every((row) => row.eta_at === null)).toBe(true);

      // La segunda lectura ya no escribe: se limpia una sola vez.
      await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_A}/live`,
        cookies: cookieFor('dueno'),
      });
      expect(pool.fixture.tripLiveWrites).toBe(2);
    } finally {
      await app.close();
    }
  });

  it('responde 404 al viaje desconocido y niega el vendedor (INV-15)', async () => {
    const { app } = await setup();
    try {
      const missing = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_MISSING}/live`,
        cookies: cookieFor('supervisor'),
      });
      expect(missing.statusCode).toBe(404);
      expect(missing.json().code).toBe('TRIP_NOT_FOUND');

      const vendor = await app.inject({
        method: 'GET',
        url: `/api/v1/telemetry/trips/${TRIP_B}/live`,
        cookies: cookieFor('vendedor'),
      });
      expect(vendor.statusCode).toBe(403);
      expect(vendor.json().code).toBe('FORBIDDEN');
    } finally {
      await app.close();
    }
  });
});
