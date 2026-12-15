import { describe, expect, it } from 'vitest';
import { getTodayInTimezone } from '@geokontrol/core';
import {
  closeGateAt,
  deriveCorralonEntryEvidence,
  evaluateGeofences,
  hasCorralonExit,
  type CorralonHistoryPoint,
} from '../src/geofences.js';

/**
 * Evaluación de geocercas contra un doble de base (`AD-35`, historia 5.3).
 *
 * El doble emula las respuestas y los índices que sostienen la regla —la
 * evidencia idempotente de `geofence_events` y la alerta activa única por
 * `dedupe_key`—; la sentencia real se verifica en la suite de PostgreSQL.
 */

const UNIT = '01960000-0000-7000-8000-000000000001';
const TRIP = '01960000-0000-7000-8000-000000000002';
const CORRALON = '01960000-0000-7000-8000-000000000003';
const STOP_1 = '01960000-0000-7000-8000-000000000004';
const STOP_2 = '01960000-0000-7000-8000-000000000005';
const STOP_3 = '01960000-0000-7000-8000-000000000006';
const STOP_MEAL = '01960000-0000-7000-8000-000000000007';
const TZ = 'America/Mexico_City';

const CENTER = { lat: 21.1219, lng: -101.6824 };

interface TripRecord {
  id: string;
  unit_id: string;
  status: string;
  planned_departure_at: Date;
  planned_return_at: Date | null;
  started_at: Date | null;
  operational_date: string;
}

interface StopRecord {
  id: string;
  sequence: number;
  trip_id: string;
  lat: number | null;
  lng: number | null;
  eta_at: Date | null;
}

interface EventRecord {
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
  origin_time: Date;
  dedupe_key: string;
  detail: Record<string, unknown>;
  seq: number;
  resolved_at: Date | null;
  resolved_by: string | null;
  resolution_note: string | null;
}

interface FakeOptions {
  corralon?: { id: string; lat: number; lng: number; radius_m: number } | null;
  trip?: TripRecord | null;
  route?: { version: number; geometry: Array<{ lat: number; lng: number }> } | null;
  stops?: StopRecord[];
  liveNextStopId?: string | null;
  /** Métricas vivas que la 5.4 guardó para la parada actual. */
  liveMetrics?: LiveMetrics | null;
  states?: Array<{ key: string; inside: boolean; since: Date; evidence_count: number }>;
  events?: EventRecord[];
  alerts?: AlertRecord[];
  corridorWidthM?: number;
  stopRadiusM?: number;
}

/**
 * Columnas de `trip_live` que describen una parada. El doble las guarda para
 * comprobar que el avance de parada las limpia (`E05-REQ-44`).
 */
interface LiveMetrics {
  eta_at: Date | null;
  delay_minutes: number | null;
  distance_remaining_m: number | null;
  point_origin_time: Date | null;
  coverage_ratio: number | null;
}

function alert(overrides: Partial<AlertRecord> = {}): AlertRecord {
  return {
    id: crypto.randomUUID(),
    type: 'demora',
    status: 'activa',
    unit_id: UNIT,
    trip_id: TRIP,
    trip_stop_id: null,
    origin_time: new Date('2026-12-11T18:00:00.000Z'),
    dedupe_key: 'llave',
    detail: {},
    seq: 1,
    resolved_at: null,
    resolved_by: null,
    resolution_note: null,
    ...overrides,
  };
}

function createFake(options: FakeOptions = {}) {
  const state = {
    seq: 0,
    corralon:
      options.corralon === undefined
        ? { id: CORRALON, lat: CENTER.lat, lng: CENTER.lng, radius_m: 200 }
        : options.corralon,
    trip:
      options.trip === undefined
        ? {
            id: TRIP,
            unit_id: UNIT,
            status: 'en_curso',
            planned_departure_at: new Date('2026-12-11T20:00:00.000Z'),
            planned_return_at: new Date('2026-12-12T00:00:00.000Z'),
            started_at: new Date('2026-12-11T20:00:00.000Z'),
            operational_date: getTodayInTimezone(TZ, new Date('2026-12-11T20:00:00.000Z')),
          }
        : options.trip,
    route: options.route === undefined ? null : options.route,
    stops: options.stops ?? [],
    live: new Map<string, string | null>(),
    liveMetrics: new Map<string, LiveMetrics>(),
    liveSeq: new Map<string, number>(),
    states: new Map<string, { inside: boolean; since: Date; evidence_count: number }>(),
    events: [...(options.events ?? [])],
    alerts: [...(options.alerts ?? [])],
    corridorWidthM: options.corridorWidthM ?? 500,
    stopRadiusM: options.stopRadiusM ?? 150,
  };
  if (options.liveNextStopId !== undefined) {
    state.live.set(TRIP, options.liveNextStopId);
  }
  if (options.liveMetrics) {
    state.liveMetrics.set(TRIP, { ...options.liveMetrics });
  }
  for (const entry of options.states ?? []) {
    state.states.set(entry.key, {
      inside: entry.inside,
      since: entry.since,
      evidence_count: entry.evidence_count,
    });
  }

  const eventKey = (event: EventRecord) =>
    `${event.geofence_key}|${event.unit_id}|${event.event}|${event.origin_time.toISOString()}`;

  const activeByPrefix = (prefix: string) =>
    state.alerts.filter(
      (row) => row.status === 'activa' && row.dedupe_key.startsWith(prefix),
    );

  const query = async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<{ rows: T[]; rowCount: number | null }> => {
    const flat = sql.replace(/\s+/g, ' ').trim();
    const done = (rows: unknown[]) => ({ rows: rows as T[], rowCount: rows.length });

    if (
      flat.startsWith(
        'SELECT telemetry_corridor_width_m, telemetry_stop_radius_m, to_char(corralon_expected_arrival',
      )
    ) {
      return done([
        {
          telemetry_corridor_width_m: state.corridorWidthM,
          telemetry_stop_radius_m: state.stopRadiusM,
          corralon_expected_arrival: '20:00',
          corralon_tolerance_minutes: 90,
          verdict_min_coverage: 0.8,
          verdict_reconciliation_hours: 72,
        },
      ]);
    }
    if (flat.startsWith('SELECT id, lat, lng, radius_m FROM geofences')) {
      return done(state.corralon ? [state.corralon] : []);
    }
    if (flat.startsWith('SELECT id, status, planned_departure_at, planned_return_at')) {
      const unitId = String(params[0]);
      const trip = state.trip;
      return done(
        trip && trip.unit_id === unitId
          ? [
              {
                id: trip.id,
                status: trip.status,
                planned_departure_at: trip.planned_departure_at,
                planned_return_at: trip.planned_return_at,
                started_at: trip.started_at,
                operational_date: trip.operational_date,
              },
            ]
          : [],
      );
    }
    if (flat.startsWith('SELECT inside, since, evidence_count FROM unit_geofence_state')) {
      const key = String(params[1]);
      const row = state.states.get(key);
      return done(row ? [{ ...row }] : []);
    }
    if (flat.startsWith('INSERT INTO unit_geofence_state')) {
      state.states.set(String(params[1]), {
        inside: Boolean(params[2]),
        since: new Date(String(params[3])),
        evidence_count: Number(params[4]),
      });
      return done([]);
    }
    if (flat.startsWith('SELECT DISTINCT geofence_key FROM geofence_events')) {
      const unitId = String(params[0]);
      const keys = new Set((params[1] as string[]).map((key) => String(key)));
      return done(
        [
          ...new Set(
            state.events
              .filter(
                (event) =>
                  event.unit_id === unitId &&
                  event.event === 'entrada' &&
                  keys.has(event.geofence_key),
              )
              .map((event) => event.geofence_key),
          ),
        ].map((geofence_key) => ({ geofence_key })),
      );
    }
    if (flat.startsWith('WITH exit_candidate AS')) {
      // El predicado del regreso con sus dos candidatas: la ventana de hoy
      // `[arranque − 1 s, hecho juzgado]` y la ausencia vigente —la última
      // `salida` antes de `arranque + 1 s` sin una `entrada` al corralón en
      // medio—. La más nueva gana, igual que el `ORDER BY` de la sentencia.
      const asMs = (value: unknown) =>
        (value instanceof Date ? value : new Date(String(value))).getTime();
      const unitId = String(params[0]);
      const from = asMs(params[1]);
      const to = asMs(params[2]);
      const startBound = asMs(params[3]);
      // La `entrada` intermedia se fecha al completar la permanencia: su ventana
      // llega hasta la histéresis después del arranque (`REQ-01`).
      const entryBound = asMs(params[4]);
      const exits = state.events.filter(
        (event) =>
          event.unit_id === unitId &&
          event.geofence_kind === 'corralon' &&
          event.event === 'salida',
      );
      const hasEntryBetween = (exit: EventRecord) =>
        state.events.some(
          (event) =>
            event.unit_id === unitId &&
            event.geofence_kind === 'corralon' &&
            event.event === 'entrada' &&
            event.origin_time.getTime() > exit.origin_time.getTime() &&
            event.origin_time.getTime() <= entryBound,
        );
      const chosen = exits
        .filter((exit) => {
          const at = exit.origin_time.getTime();
          if (at >= from && at <= to) return true;
          return at <= startBound && at <= to && !hasEntryBetween(exit);
        })
        .sort((left, right) => right.origin_time.getTime() - left.origin_time.getTime())[0];
      return done(
        chosen === undefined
          ? []
          : [{ id: chosen.point_id, origin_time: chosen.origin_time }],
      );
    }
    if (flat.startsWith('SELECT id FROM geofence_events')) {
      const unitId = String(params[0]);
      const key = String(params[1]);
      const since = new Date(String(params[2])).getTime();
      return done(
        state.events
          .filter(
            (event) =>
              event.unit_id === unitId &&
              event.geofence_key === key &&
              event.event === 'entrada' &&
              event.origin_time.getTime() >= since,
          )
          .map(() => ({ id: 'existing-entry' })),
      );
    }
    if (flat.startsWith('INSERT INTO geofence_events')) {
      const event: EventRecord = {
        unit_id: String(params[0]),
        trip_id: params[1] === null ? null : String(params[1]),
        geofence_kind: String(params[2]),
        geofence_key: String(params[3]),
        event: params[4] as 'entrada' | 'salida',
        origin_time: new Date(String(params[5])),
        point_id: String(params[6]),
      };
      const key = eventKey(event);
      if (!state.events.some((row) => eventKey(row) === key)) {
        state.events.push(event);
      }
      return done([]);
    }
    if (flat.startsWith('SELECT geofence_key FROM unit_geofence_state')) {
      const keys = new Set((params[1] as string[]).map((key) => String(key)));
      return done(
        [...state.states.entries()]
          .filter(([key, row]) => keys.has(key) && row.inside)
          .map(([key]) => ({ geofence_key: key })),
      );
    }
    if (flat.startsWith('SELECT version, geometry FROM trip_planned_routes')) {
      return done(state.route ? [state.route] : []);
    }
    if (
      flat.startsWith(
        'SELECT id, sequence, trip_id, lat, lng, eta_at FROM trip_stops WHERE trip_id = $1',
      )
    ) {
      return done(state.stops);
    }
    if (flat.startsWith('SELECT next_stop_id FROM trip_live')) {
      const tripId = String(params[0]);
      return done(
        state.live.has(tripId) ? [{ next_stop_id: state.live.get(tripId) ?? null }] : [],
      );
    }
    if (flat.startsWith('INSERT INTO trip_live')) {
      const tripId = String(params[0]);
      state.live.set(tripId, params[1] === null ? null : String(params[1]));
      state.liveSeq.set(tripId, Number(params[2]));
      // Cada columna se limpia solo si la sentencia la pone en `NULL`: omitir
      // una no puede pasar como si se hubiera limpiado.
      const metrics = state.liveMetrics.get(tripId);
      if (metrics !== undefined) {
        for (const column of [
          'eta_at',
          'delay_minutes',
          'distance_remaining_m',
          'point_origin_time',
          'coverage_ratio',
        ] as const) {
          if (new RegExp(`\\b${column} = NULL\\b`).test(flat)) metrics[column] = null;
        }
      }
      return done([]);
    }
    if (flat.startsWith('SELECT s.id, s.eta_at FROM trip_stops s')) {
      const [tripId, minutes, originTime] = params as [string, number, Date];
      const at = new Date(String(originTime)).getTime();
      return done(
        state.stops
          .filter(
            (stop) =>
              stop.trip_id === tripId &&
              stop.lat !== null &&
              stop.lng !== null &&
              stop.eta_at !== null &&
              stop.eta_at.getTime() + Number(minutes) * 60_000 < at &&
              !state.events.some(
                (event) =>
                  event.geofence_key === `parada:${stop.id}` && event.event === 'entrada',
              ) &&
              !state.alerts.some(
                (row) => row.dedupe_key === `demora:${tripId}:${stop.id}`,
              ),
          )
          .map((stop) => ({ id: stop.id, eta_at: stop.eta_at })),
      );
    }
    if (flat.startsWith('UPDATE telemetry_stream_seq')) {
      state.seq += 1;
      return done([{ last_seq: state.seq }]);
    }
    if (flat.startsWith('SELECT id FROM alerts WHERE dedupe_key = $1')) {
      // Marca de episodio de la sugerencia de cierre: cualquier fila —activa,
      // resuelta o descartada— con hora de origen dentro de la estancia.
      const dedupeKey = String(params[0]);
      const since = new Date(String(params[1])).getTime();
      return done(
        state.alerts
          .filter(
            (row) =>
              row.dedupe_key === dedupeKey && row.origin_time.getTime() >= since,
          )
          .map((row) => ({ id: row.id })),
      );
    }
    if (flat.startsWith('SELECT id FROM alerts WHERE status = \'activa\'')) {
      const exactKey = flat.includes('dedupe_key = $1') ? String(params[0]) : null;
      const prefixParam = flat.includes('dedupe_key LIKE $2')
        ? String(params[1])
        : flat.includes('dedupe_key LIKE $1')
          ? String(params[0])
          : null;
      const prefix = prefixParam === null ? null : prefixParam.replace(/%$/, '');
      const rows = state.alerts.filter((row) => {
        if (row.status !== 'activa') return false;
        if (exactKey !== null && row.dedupe_key === exactKey) return true;
        return prefix !== null && row.dedupe_key.startsWith(prefix);
      });
      return done(rows.map((row) => ({ id: row.id })));
    }
    if (flat.startsWith('UPDATE alerts SET status = \'resuelta\'')) {
      const ids = new Set((params[0] as string[]).map((id) => id));
      const resolved: Array<{ id: string }> = [];
      for (const row of state.alerts) {
        if (row.status !== 'activa' || !ids.has(row.id)) continue;
        row.status = 'resuelta';
        row.resolved_at = new Date();
        row.resolved_by = null;
        row.resolution_note = String(params[1]);
        row.seq = Number(params[2]);
        resolved.push({ id: row.id });
      }
      return done(resolved);
    }
    if (flat.startsWith('INSERT INTO alerts')) {
      const dedupeKey = String(params[5]);
      if (state.alerts.some((row) => row.status === 'activa' && row.dedupe_key === dedupeKey)) {
        return done([]);
      }
      const record = alert({
        id: `alert-${state.alerts.length + 1}`,
        type: String(params[0]),
        status: 'activa',
        unit_id: String(params[1]),
        trip_id: params[2] === null ? null : String(params[2]),
        trip_stop_id: params[3] === null ? null : String(params[3]),
        origin_time: new Date(String(params[4])),
        dedupe_key: dedupeKey,
        detail: JSON.parse(String(params[6])) as Record<string, unknown>,
        seq: Number(params[7]),
      });
      state.alerts.push(record);
      return done([{ id: record.id }]);
    }

    throw new Error(`Unhandled geofence query: ${flat}`);
  };

  return Object.assign(state, {
    query,
    activeAlerts: () => state.alerts.filter((row) => row.status === 'activa'),
    entries: (key?: string) =>
      state.events.filter(
        (event) => event.event === 'entrada' && (key === undefined || event.geofence_key === key),
      ),
    exits: (key?: string) =>
      state.events.filter(
        (event) => event.event === 'salida' && (key === undefined || event.geofence_key === key),
      ),
  });
}

type FakePool = ReturnType<typeof createFake>;

/** Un punto a `meters` al este del centro, que es lo que mueve el corredor. */
function pointAt(originTime: Date, lat = CENTER.lat, lng = CENTER.lng) {
  return {
    unitId: UNIT,
    pointId: `point-${originTime.toISOString()}`,
    originTime,
    lat,
    lng,
  };
}

function corridorTrip(overrides: Partial<TripRecord> = {}): TripRecord {
  return {
    id: TRIP,
    unit_id: UNIT,
    status: 'en_curso',
    planned_departure_at: new Date('2026-12-11T20:00:00.000Z'),
    planned_return_at: new Date('2026-12-12T00:00:00.000Z'),
    started_at: new Date('2026-12-11T20:00:00.000Z'),
    operational_date: getTodayInTimezone(TZ, new Date('2026-12-11T20:00:00.000Z')),
    ...overrides,
  };
}

function straightRoute() {
  return {
    version: 1,
    geometry: [
      { lat: 21.1, lng: -101.68 },
      { lat: 21.14, lng: -101.68 },
    ],
  };
}

describe('evaluateGeofences — corralón y arranque (E05-REQ-38, E05-REQ-39)', () => {
  it('does not evaluate the corralón when it is not configured and never invents one', async () => {
    const fake = createFake({
      corralon: null,
      trip: corridorTrip({ status: 'asignado', started_at: null }),
      states: [{ key: `corralon:${CORRALON}`, inside: true, since: new Date(), evidence_count: 2 }],
    });

    const result = await evaluateGeofences(fake, pointAt(new Date('2026-12-11T19:20:00.000Z')), {
      appTimezone: TZ,
    });

    expect(result.startTrip).toBeNull();
    expect(fake.events).toHaveLength(0);
    expect(fake.alerts).toHaveLength(0);
    // No se creó una geocerca: la consulta solo leyó.
    expect(fake.corralon).toBeNull();
  });

  it('starts the assigned trip when the unit leaves within sixty minutes of the planned departure', async () => {
    const fake = createFake({
      trip: corridorTrip({ status: 'asignado', started_at: null }),
      states: [
        {
          key: `corralon:${CORRALON}`,
          inside: true,
          since: new Date('2026-12-11T18:00:00.000Z'),
          evidence_count: 4,
        },
      ],
    });
    const exit = new Date('2026-12-11T19:20:00.000Z'); // 13:20 local, 40 min antes

    const result = await evaluateGeofences(fake, pointAt(exit, 21.13, -101.6824), {
      appTimezone: TZ,
    });

    expect(result.startTrip).toEqual({ unitId: UNIT, occurredAt: exit });
    expect(fake.exits(`corralon:${CORRALON}`)).toHaveLength(1);
    expect(fake.exits(`corralon:${CORRALON}`)[0]!.origin_time.toISOString()).toBe(
      exit.toISOString(),
    );
  });

  it('does not start a trip when the exit is three hours early', async () => {
    const fake = createFake({
      trip: corridorTrip({ status: 'asignado', started_at: null }),
      states: [
        {
          key: `corralon:${CORRALON}`,
          inside: true,
          since: new Date('2026-12-11T16:00:00.000Z'),
          evidence_count: 4,
        },
      ],
    });

    const result = await evaluateGeofences(
      fake,
      pointAt(new Date('2026-12-11T17:00:00.000Z'), 21.13, -101.6824),
      { appTimezone: TZ },
    );

    expect(result.startTrip).toBeNull();
    // El cruce es evidencia aunque no arranque: la salida se registra igual.
    expect(fake.exits(`corralon:${CORRALON}`)).toHaveLength(1);
  });

  it('does not start a trip of another operational date', async () => {
    const fake = createFake({
      trip: corridorTrip({
        status: 'asignado',
        started_at: null,
        operational_date: '2026-12-10',
      }),
      states: [
        {
          key: `corralon:${CORRALON}`,
          inside: true,
          since: new Date('2026-12-11T18:00:00.000Z'),
          evidence_count: 4,
        },
      ],
    });

    const result = await evaluateGeofences(
      fake,
      pointAt(new Date('2026-12-11T19:20:00.000Z'), 21.13, -101.6824),
      { appTimezone: TZ },
    );

    expect(result.startTrip).toBeNull();
  });

  it('requires five minutes and two points inside before writing the entry and resolving the day alert', async () => {
    const localDate = getTodayInTimezone(TZ, new Date('2026-12-11T22:00:00.000Z'));
    const fake = createFake({
      trip: null,
      states: [
        {
          key: `corralon:${CORRALON}`,
          inside: false,
          since: new Date('2026-12-11T21:00:00.000Z'),
          evidence_count: 0,
        },
      ],
      alerts: [
        alert({
          type: 'corralon_fuera_de_hora',
          dedupe_key: `corralon:${UNIT}:${localDate}`,
          trip_id: null,
          origin_time: new Date('2026-12-11T21:30:00.000Z'),
        }),
      ],
    });

    const entry = new Date('2026-12-11T22:00:00.000Z');
    await evaluateGeofences(fake, pointAt(entry), { appTimezone: TZ });
    expect(fake.entries(`corralon:${CORRALON}`)).toHaveLength(0);
    expect(fake.activeAlerts()).toHaveLength(1);

    // Segundo punto cinco minutos después: se completa la estancia.
    const completing = new Date('2026-12-11T22:05:00.000Z');
    await evaluateGeofences(fake, pointAt(completing), { appTimezone: TZ });
    expect(fake.entries(`corralon:${CORRALON}`)).toHaveLength(1);
    // La entrada es del punto que completó la estancia, no del inicio.
    expect(fake.entries(`corralon:${CORRALON}`)[0]!.origin_time.toISOString()).toBe(
      completing.toISOString(),
    );
    expect(fake.entries(`corralon:${CORRALON}`)[0]!.point_id).toBe(
      `point-${completing.toISOString()}`,
    );
    expect(fake.activeAlerts()).toHaveLength(0);
    const resolved = fake.alerts[0]!;
    expect(resolved.status).toBe('resuelta');
    expect(resolved.resolved_by).toBeNull();
    expect(resolved.resolution_note).toBeTruthy();
  });

  it('resuelve el aviso del día del punto que completa la estancia, no el del inicio', async () => {
    // Estancia que cruza la medianoche local: empieza el 11 a las 23:58 y se
    // completa el 12 a las 00:03 (America/Mexico_City, UTC-6).
    const since = new Date('2026-12-12T05:58:00.000Z');
    const completing = new Date('2026-12-12T06:03:00.000Z');
    const completingDate = getTodayInTimezone(TZ, completing);
    const startDate = getTodayInTimezone(TZ, since);
    expect(startDate).toBe('2026-12-11');
    expect(completingDate).toBe('2026-12-12');

    const fake = createFake({
      trip: null,
      states: [
        {
          key: `corralon:${CORRALON}`,
          inside: false,
          since: new Date('2026-12-12T05:00:00.000Z'),
          evidence_count: 0,
        },
      ],
      alerts: [
        alert({
          type: 'corralon_fuera_de_hora',
          dedupe_key: `corralon:${UNIT}:${completingDate}`,
          trip_id: null,
          origin_time: new Date('2026-12-12T03:30:00.000Z'),
        }),
      ],
    });

    await evaluateGeofences(fake, pointAt(since), { appTimezone: TZ });
    await evaluateGeofences(fake, pointAt(completing), { appTimezone: TZ });

    expect(fake.entries(`corralon:${CORRALON}`)).toHaveLength(1);
    expect(fake.entries(`corralon:${CORRALON}`)[0]!.origin_time.toISOString()).toBe(
      completing.toISOString(),
    );
    expect(fake.entries(`corralon:${CORRALON}`)[0]!.point_id).toBe(
      `point-${completing.toISOString()}`,
    );
    // El aviso del día del punto que entró queda cerrado.
    expect(fake.activeAlerts()).toHaveLength(0);
    expect(fake.alerts[0]!.status).toBe('resuelta');
  });

  it('no duplica la entrada con puntos posteriores de la misma estancia', async () => {
    const fake = createFake({
      trip: null,
      states: [
        {
          key: `corralon:${CORRALON}`,
          inside: true,
          since: new Date('2026-12-11T21:55:00.000Z'),
          evidence_count: 2,
        },
      ],
      events: [
        {
          unit_id: UNIT,
          trip_id: null,
          geofence_kind: 'corralon',
          geofence_key: `corralon:${CORRALON}`,
          event: 'entrada',
          origin_time: new Date('2026-12-11T22:00:00.000Z'),
          point_id: 'point-entrada',
        },
      ],
    });

    await evaluateGeofences(fake, pointAt(new Date('2026-12-11T22:06:00.000Z')), {
      appTimezone: TZ,
    });

    expect(fake.entries(`corralon:${CORRALON}`)).toHaveLength(1);
  });

  it('records the exit but not a crossing when there is no previous state', async () => {
    const fake = createFake({
      trip: corridorTrip({ status: 'asignado', started_at: null }),
    });

    const result = await evaluateGeofences(
      fake,
      pointAt(new Date('2026-12-11T19:20:00.000Z'), 21.13, -101.6824),
      { appTimezone: TZ },
    );

    expect(result.startTrip).toBeNull();
    expect(fake.exits()).toHaveLength(0);
  });
});

describe('evaluateGeofences — compuerta del regreso (E05-REQ-51..53)', () => {
  /** Viaje de dos horas: salida 20:00, regreso 22:00, compuerta 21:30. */
  const departed = new Date('2026-12-11T20:00:00.000Z');
  const returning = new Date('2026-12-11T22:00:00.000Z');

  function twoHourTrip(): TripRecord {
    return corridorTrip({
      status: 'en_curso',
      planned_departure_at: departed,
      planned_return_at: returning,
      started_at: departed,
    });
  }

  /** Salida del corralón ya registrada: la prueba de que la unidad se fue. */
  function corralonExit(at: Date): EventRecord {
    return {
      unit_id: UNIT,
      trip_id: TRIP,
      geofence_kind: 'corralon',
      geofence_key: `corralon:${CORRALON}`,
      event: 'salida',
      origin_time: at,
      point_id: `exit-${at.toISOString()}`,
    };
  }

  it('calcula la compuerta como planned_return − max(30 min, 10 % de la duración)', () => {
    // Dos horas: el 10 % son doce minutos y manda el piso de treinta.
    expect(closeGateAt(departed, returning)).toEqual(new Date('2026-12-11T21:30:00.000Z'));
    // Diez horas: el 10 % son sesenta minutos.
    expect(
      closeGateAt(new Date('2026-12-11T20:00:00.000Z'), new Date('2026-12-12T06:00:00.000Z')),
    ).toEqual(new Date('2026-12-12T05:00:00.000Z'));
    // Sin regreso planeado no hay compuerta que evaluar.
    expect(closeGateAt(departed, null)).toBeNull();
  });

  it('abre cierre_sugerido y no cierra cuando la entrada es anterior a la compuerta', async () => {
    const fake = createFake({
      trip: twoHourTrip(),
      // La unidad salió del patio al arrancar y volvió: hay regreso que juzgar.
      events: [corralonExit(new Date('2026-12-11T20:05:00.000Z'))],
      states: [
        {
          key: `corralon:${CORRALON}`,
          inside: true,
          since: new Date('2026-12-11T21:10:00.000Z'),
          evidence_count: 1,
        },
      ],
    });

    const result = await evaluateGeofences(
      fake,
      pointAt(new Date('2026-12-11T21:20:00.000Z')),
      { appTimezone: TZ },
    );

    expect(result.closeTrip).toBeNull();
    expect(fake.activeAlerts()).toHaveLength(1);
    expect(fake.activeAlerts()[0]).toMatchObject({
      type: 'cierre_sugerido',
      trip_id: TRIP,
      dedupe_key: `cierre_sugerido:${TRIP}`,
    });
    expect(fake.activeAlerts()[0]!.detail).toMatchObject({
      plannedReturnAt: returning.toISOString(),
      gateAt: '2026-12-11T21:30:00.000Z',
      minutesBeforeGate: 10,
    });
  });

  it('cierra con la hora del punto cuando la entrada cae en la compuerta', async () => {
    const fake = createFake({
      trip: twoHourTrip(),
      events: [corralonExit(new Date('2026-12-11T20:05:00.000Z'))],
      states: [
        {
          key: `corralon:${CORRALON}`,
          inside: true,
          since: new Date('2026-12-11T21:20:00.000Z'),
          evidence_count: 1,
        },
      ],
    });
    const entered = new Date('2026-12-11T21:30:00.000Z');

    const result = await evaluateGeofences(fake, pointAt(entered), { appTimezone: TZ });

    expect(result.closeTrip).toEqual({ unitId: UNIT, tripId: TRIP, closedAt: entered });
    expect(fake.activeAlerts()).toHaveLength(0);
  });

  it('no juzga el regreso con una salida posterior al punto: la ventana termina en el hecho', async () => {
    const fake = createFake({
      trip: twoHourTrip(),
      // La salida es posterior al punto que se evalúa: todavía no prueba que la
      // unidad regresara, así que la ventana del predicado termina en el punto
      // (`notAfter = point.originTime`) y no en el reloj del servidor.
      events: [corralonExit(new Date('2026-12-11T21:35:00.000Z'))],
      states: [
        {
          key: `corralon:${CORRALON}`,
          inside: true,
          since: new Date('2026-12-11T21:20:00.000Z'),
          evidence_count: 1,
        },
      ],
    });
    const entered = new Date('2026-12-11T21:30:00.000Z');

    const result = await evaluateGeofences(fake, pointAt(entered), { appTimezone: TZ });

    expect(result.closeTrip).toBeNull();
    expect(fake.activeAlerts()).toHaveLength(0);
  });

  it('acepta la salida medio segundo antes del arranque por la tolerancia', async () => {
    const fake = createFake({
      trip: twoHourTrip(),
      // El localizador y la consola no comparten reloj: medio segundo antes es
      // todavía la salida de este viaje, no la del anterior.
      events: [corralonExit(new Date(departed.getTime() - 500))],
      states: [
        {
          key: `corralon:${CORRALON}`,
          inside: true,
          since: new Date('2026-12-11T21:20:00.000Z'),
          evidence_count: 1,
        },
      ],
    });
    const entered = new Date('2026-12-11T21:30:00.000Z');

    const result = await evaluateGeofences(fake, pointAt(entered), { appTimezone: TZ });

    expect(result.closeTrip).toEqual({ unitId: UNIT, tripId: TRIP, closedAt: entered });
  });

  it('cierra el arranque manual tardío con la salida de la ausencia vigente', async () => {
    const manualStart = new Date('2026-12-11T20:30:00.000Z');
    const fake = createFake({
      trip: corridorTrip({
        status: 'en_curso',
        planned_departure_at: departed,
        planned_return_at: returning,
        // La consola arrancó el viaje media hora después de que el camión salió.
        started_at: manualStart,
      }),
      // La salida es anterior al arranque y no hay entrada intermedia: prueba
      // que la unidad ya estaba fuera cuando el viaje arrancó (`REQ-01`).
      events: [corralonExit(new Date(manualStart.getTime() - 15 * 60_000))],
      states: [
        {
          key: `corralon:${CORRALON}`,
          inside: true,
          since: new Date('2026-12-11T21:20:00.000Z'),
          evidence_count: 1,
        },
      ],
    });
    const entered = new Date('2026-12-11T21:30:00.000Z');

    const result = await evaluateGeofences(fake, pointAt(entered), { appTimezone: TZ });

    expect(result.closeTrip).toEqual({ unitId: UNIT, tripId: TRIP, closedAt: entered });
    expect(fake.activeAlerts()).toHaveLength(0);
  });

  it('no cierra con la salida del viaje anterior y su entrada intermedia', async () => {
    const manualStart = new Date('2026-12-11T20:30:00.000Z');
    const fake = createFake({
      trip: corridorTrip({
        status: 'en_curso',
        planned_departure_at: departed,
        planned_return_at: returning,
        started_at: manualStart,
      }),
      events: [
        corralonExit(new Date(manualStart.getTime() - 15 * 60_000)),
        // La unidad volvió al patio antes del arranque: esa salida es del viaje
        // anterior y no prueba dónde estaba la unidad al arrancar (`REQ-02`).
        {
          unit_id: UNIT,
          trip_id: null,
          geofence_kind: 'corralon',
          geofence_key: `corralon:${CORRALON}`,
          event: 'entrada',
          origin_time: new Date(manualStart.getTime() - 10 * 60_000),
          point_id: 'entry-before-start',
        },
      ],
      states: [
        {
          key: `corralon:${CORRALON}`,
          inside: true,
          since: new Date('2026-12-11T21:20:00.000Z'),
          evidence_count: 1,
        },
      ],
    });
    const entered = new Date('2026-12-11T21:30:00.000Z');

    const result = await evaluateGeofences(fake, pointAt(entered), { appTimezone: TZ });

    expect(result.closeTrip).toBeNull();
    // Ni siquiera sugiere el cierre: el viaje no tiene regreso que juzgar.
    expect(fake.activeAlerts()).toHaveLength(0);
  });

  it('no cierra ni sugiere si la entrada intermedia se escribe dentro de la histéresis', async () => {
    // La unidad volvió dos minutos antes del arranque manual y la fila `entrada`
    // se completó tres minutos después (histéresis de cinco): sin la ventana de
    // histéresis esa entrada quedaría fuera y la salida vieja pasaría (`REQ-01`,
    // `REQ-03`).
    const manualStart = new Date('2026-12-11T20:30:00.000Z');
    const fake = createFake({
      trip: corridorTrip({
        status: 'en_curso',
        planned_departure_at: departed,
        planned_return_at: returning,
        started_at: manualStart,
      }),
      events: [
        corralonExit(new Date(manualStart.getTime() - 10 * 60_000)),
        {
          unit_id: UNIT,
          trip_id: null,
          geofence_kind: 'corralon',
          geofence_key: `corralon:${CORRALON}`,
          event: 'entrada',
          // El punto que completó la permanencia de la vuelta, no el regreso.
          origin_time: new Date(manualStart.getTime() + 3 * 60_000),
          point_id: 'entry-inside-hysteresis',
        },
      ],
      states: [
        {
          key: `corralon:${CORRALON}`,
          inside: true,
          // La unidad ya estaba dentro al arrancar: volvió dos minutos antes.
          since: new Date(manualStart.getTime() - 2 * 60_000),
          evidence_count: 1,
        },
      ],
    });
    const point = new Date(manualStart.getTime() + 5 * 60_000);

    const result = await evaluateGeofences(fake, pointAt(point), { appTimezone: TZ });

    expect(result.closeTrip).toBeNull();
    expect(fake.activeAlerts()).toHaveLength(0);
  });

  it('trata el borde de la histéresis como inclusivo', async () => {
    const manualStart = new Date('2026-12-11T20:30:00.000Z');
    const build = (entryAt: Date) =>
      createFake({
        trip: corridorTrip({
          status: 'en_curso',
          planned_departure_at: departed,
          planned_return_at: returning,
          started_at: manualStart,
        }),
        events: [
          corralonExit(new Date(manualStart.getTime() - 10 * 60_000)),
          {
            unit_id: UNIT,
            trip_id: null,
            geofence_kind: 'corralon',
            geofence_key: `corralon:${CORRALON}`,
            event: 'entrada',
            origin_time: entryAt,
            point_id: `entry-${entryAt.getTime()}`,
          },
        ],
        states: [
          {
            key: `corralon:${CORRALON}`,
            inside: true,
            since: new Date(manualStart.getTime() - 2 * 60_000),
            evidence_count: 1,
          },
        ],
      });

    // Justo en el borde entra en la ventana: la estancia está bloqueada.
    const blocked = build(new Date(manualStart.getTime() + 5 * 60_000));
    const blockedResult = await evaluateGeofences(
      blocked,
      pointAt(new Date('2026-12-11T21:00:00.000Z')),
      { appTimezone: TZ },
    );
    expect(blockedResult.closeTrip).toBeNull();
    expect(blocked.activeAlerts()).toHaveLength(0);

    // Un milisegundo después ya no es intermedia: la salida vieja vale y el
    // punto, antes de la compuerta, abre la sugerencia.
    const accepted = build(new Date(manualStart.getTime() + 5 * 60_000 + 1));
    const acceptedResult = await evaluateGeofences(
      accepted,
      pointAt(new Date('2026-12-11T21:00:00.000Z')),
      { appTimezone: TZ },
    );
    expect(acceptedResult.closeTrip).toBeNull();
    expect(accepted.activeAlerts()).toHaveLength(1);
  });

  it('no abre una segunda sugerencia en la misma estancia tras un falso positivo', async () => {
    const fake = createFake({
      trip: twoHourTrip(),
      events: [corralonExit(new Date('2026-12-11T20:05:00.000Z'))],
      states: [
        {
          key: `corralon:${CORRALON}`,
          inside: true,
          since: new Date('2026-12-11T21:10:00.000Z'),
          evidence_count: 1,
        },
      ],
      alerts: [
        alert({
          id: 'alert-descartada',
          type: 'cierre_sugerido',
          status: 'descartada',
          origin_time: new Date('2026-12-11T21:15:00.000Z'),
          dedupe_key: `cierre_sugerido:${TRIP}`,
        }),
      ],
    });

    await evaluateGeofences(fake, pointAt(new Date('2026-12-11T21:22:00.000Z')), {
      appTimezone: TZ,
    });

    expect(fake.alerts).toHaveLength(1);
  });

  it('ancla la permanencia en started_at y no cierra con la estancia anterior', async () => {
    const fake = createFake({
      trip: corridorTrip({
        status: 'en_curso',
        planned_departure_at: departed,
        planned_return_at: returning,
        // Arrancó a mano dos horas después de entrar al patio.
        started_at: new Date('2026-12-11T21:00:00.000Z'),
      }),
      states: [
        {
          key: `corralon:${CORRALON}`,
          inside: true,
          since: new Date('2026-12-11T19:00:00.000Z'),
          evidence_count: 2,
        },
      ],
    });

    const result = await evaluateGeofences(
      fake,
      pointAt(new Date('2026-12-11T21:02:00.000Z')),
      { appTimezone: TZ },
    );

    expect(result.closeTrip).toBeNull();
    expect(fake.alerts).toHaveLength(0);
    // La evidencia de la estancia no depende del viaje: la entrada se escribe
    // igual, con su hora, y `KR-3.2` la cuenta (E05-REQ-26).
    expect(fake.entries(`corralon:${CORRALON}`)).toHaveLength(1);
  });

  it('abre la sugerencia y no cierra cuando el viaje no declaró su regreso', async () => {
    const fake = createFake({
      trip: corridorTrip({
        status: 'en_curso',
        planned_departure_at: departed,
        planned_return_at: null,
        started_at: departed,
      }),
      events: [corralonExit(new Date('2026-12-11T20:05:00.000Z'))],
      states: [
        {
          key: `corralon:${CORRALON}`,
          inside: true,
          since: new Date('2026-12-11T21:10:00.000Z'),
          evidence_count: 1,
        },
      ],
    });

    const result = await evaluateGeofences(
      fake,
      pointAt(new Date('2026-12-11T21:20:00.000Z')),
      { appTimezone: TZ },
    );

    expect(result.closeTrip).toBeNull();
    expect(fake.activeAlerts()[0]).toMatchObject({ type: 'cierre_sugerido' });
    expect(fake.activeAlerts()[0]!.detail).toMatchObject({ gateAt: null });
  });

  it('no cierra ni sugiere con el viaje asignado: la entrada no es un regreso', async () => {
    const fake = createFake({
      trip: corridorTrip({
        status: 'asignado',
        planned_departure_at: departed,
        planned_return_at: returning,
        started_at: null,
      }),
      states: [
        {
          key: `corralon:${CORRALON}`,
          inside: true,
          since: new Date('2026-12-11T21:10:00.000Z'),
          evidence_count: 1,
        },
      ],
    });

    const result = await evaluateGeofences(
      fake,
      pointAt(new Date('2026-12-11T21:35:00.000Z')),
      { appTimezone: TZ },
    );

    expect(result.closeTrip).toBeNull();
    expect(fake.activeAlerts()).toHaveLength(0);
  });

  it('no cierra ni sugiere si la unidad nunca salió del corralón', async () => {
    // El viaje arrancó tarde con el camión todavía en el patio: no hay regreso.
    const fake = createFake({
      trip: twoHourTrip(),
      states: [
        {
          key: `corralon:${CORRALON}`,
          inside: true,
          since: new Date('2026-12-11T19:00:00.000Z'),
          evidence_count: 3,
        },
      ],
    });

    const result = await evaluateGeofences(
      fake,
      pointAt(new Date('2026-12-11T21:40:00.000Z')),
      { appTimezone: TZ },
    );

    expect(result.closeTrip).toBeNull();
    expect(fake.activeAlerts()).toHaveLength(0);
  });
});

describe('hasCorralonExit — el predicado único del regreso (REQ-01)', () => {
  function stubClient(rows: Array<{ id: string; origin_time: Date }>) {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    return {
      calls,
      async query<T>(sql: string, params: unknown[] = []) {
        calls.push({ sql, params });
        return { rows: rows as T[], rowCount: rows.length };
      },
    };
  }

  it('consulta las dos candidatas, la entrada intermedia y los cinco parámetros', async () => {
    const exitAt = new Date('2026-12-11T20:05:00.000Z');
    const client = stubClient([{ id: 'exit-1', origin_time: exitAt }]);
    const startedAt = new Date('2026-12-11T20:00:00.000Z');
    const notAfter = new Date('2026-12-11T21:30:00.000Z');

    const found = await hasCorralonExit(client, { unitId: UNIT, startedAt, notAfter });

    // Devuelve la evidencia, no un booleano: `INV-5` enlaza la salida usada.
    expect(found).toEqual({ id: 'exit-1', originTime: exitAt });
    // Una sola ida a la base: las dos ventanas viajan en la misma sentencia.
    expect(client.calls).toHaveLength(1);
    const flat = client.calls[0]!.sql.replace(/\s+/g, ' ');
    expect(flat).toContain('UNION ALL');
    // La salida es del corralón y del evento `salida`: una entrada o una salida
    // de parada no prueban que la unidad se fue.
    expect(flat).toContain("geofence_kind = 'corralon'");
    expect(flat).toContain("event = 'salida'");
    // El ancla es la unidad, no el viaje: una salida registrada mientras el
    // viaje aún era `asignado` (o sin viaje abierto) también es evidencia.
    expect(flat).toContain('unit_id = $1');
    expect(flat).not.toContain('trip_id');
    // Ventana de hoy: ambos extremos inclusivos —el arranque por telemetría y
    // la entrada que completó la permanencia—.
    expect(flat).toContain('origin_time >= $2');
    expect(flat).toContain('origin_time <= $3');
    // Ausencia vigente: sin borde inferior; la acota la `entrada` intermedia y
    // el hecho juzgado, para no aceptar una salida posterior a él.
    expect(flat).toContain('origin_time <= $4');
    expect(flat.match(/origin_time <= \$3/g)).toHaveLength(2);
    expect(flat).toContain('NOT EXISTS');
    expect(flat).toContain("i.event = 'entrada'");
    expect(flat).toContain('i.origin_time > e.origin_time');
    // La `entrada` intermedia se fecha al completar la permanencia: su ventana
    // llega hasta la histéresis después del arranque, no hasta el segundo.
    expect(flat).toContain('i.origin_time <= $5');
    expect(flat).toContain('ORDER BY origin_time DESC LIMIT 1');
    // El borde de hoy lleva un segundo menos y el de la ausencia uno más; la
    // entrada intermedia llega hasta la histéresis después del arranque.
    expect(client.calls[0]!.params).toEqual([
      UNIT,
      new Date(startedAt.getTime() - 1_000),
      notAfter,
      new Date(startedAt.getTime() + 1_000),
      new Date(startedAt.getTime() + 5 * 60_000),
    ]);
  });

  it('devuelve nulo cuando no hay ninguna salida', async () => {
    const client = stubClient([]);

    const found = await hasCorralonExit(client, {
      unitId: UNIT,
      startedAt: new Date('2026-12-11T20:00:00.000Z'),
      notAfter: new Date('2026-12-11T21:30:00.000Z'),
    });

    expect(found).toBeNull();
  });

  describe('las dos ventanas contra el doble de evidencia', () => {
    const startedAt = new Date('2026-12-11T20:00:00.000Z');
    const notAfter = new Date('2026-12-11T21:30:00.000Z');

    function corralonEvent(event: 'entrada' | 'salida', at: Date): EventRecord {
      return {
        unit_id: UNIT,
        trip_id: TRIP,
        geofence_kind: 'corralon',
        geofence_key: `corralon:${CORRALON}`,
        event,
        origin_time: at,
        point_id: `${event}-${at.toISOString()}`,
      };
    }

    it('acepta la salida de quince minutos antes sin entrada intermedia (REQ-01)', async () => {
      const exitAt = new Date(startedAt.getTime() - 15 * 60_000);
      const fake = createFake({ events: [corralonEvent('salida', exitAt)] });

      const found = await hasCorralonExit(fake, { unitId: UNIT, startedAt, notAfter });

      // La ausencia vigente no tiene borde inferior: la salida que dejó la
      // unidad fuera sigue probando que estaba fuera al arrancar.
      expect(found).toEqual({ id: `salida-${exitAt.toISOString()}`, originTime: exitAt });
    });

    it('no acepta la salida del viaje anterior con su entrada intermedia (REQ-02)', async () => {
      const exitAt = new Date(startedAt.getTime() - 15 * 60_000);
      const fake = createFake({
        events: [
          corralonEvent('salida', exitAt),
          // La unidad volvió antes del arranque: la entrada prueba que estaba
          // dentro, así que esa salida no explica su ausencia.
          corralonEvent('entrada', new Date(startedAt.getTime() - 10 * 60_000)),
        ],
      });

      const found = await hasCorralonExit(fake, { unitId: UNIT, startedAt, notAfter });

      expect(found).toBeNull();
    });

    it('prefiere la salida nueva cuando la vieja tiene su entrada (REQ-01, REQ-02)', async () => {
      const oldExit = new Date(startedAt.getTime() - 15 * 60_000);
      const newExit = new Date(startedAt.getTime() - 3 * 60_000);
      const fake = createFake({
        events: [
          corralonEvent('salida', oldExit),
          corralonEvent('entrada', new Date(startedAt.getTime() - 10 * 60_000)),
          corralonEvent('salida', newExit),
        ],
      });

      const found = await hasCorralonExit(fake, { unitId: UNIT, startedAt, notAfter });

      expect(found).toEqual({ id: `salida-${newExit.toISOString()}`, originTime: newExit });
    });

    it('acepta la igualdad exacta con el arranque (REQ-03)', async () => {
      const fake = createFake({ events: [corralonEvent('salida', startedAt)] });

      const found = await hasCorralonExit(fake, { unitId: UNIT, startedAt, notAfter });

      expect(found).toEqual({ id: `salida-${startedAt.toISOString()}`, originTime: startedAt });
    });

    it('ignora una entrada de parada: solo el corralón prueba que la unidad se fue', async () => {
      const exitAt = new Date(startedAt.getTime() - 15 * 60_000);
      const fake = createFake({
        events: [
          corralonEvent('salida', exitAt),
          {
            unit_id: UNIT,
            trip_id: TRIP,
            geofence_kind: 'parada',
            geofence_key: `parada:${STOP_1}`,
            event: 'entrada',
            origin_time: new Date(startedAt.getTime() - 10 * 60_000),
            point_id: 'stop-entry',
          },
        ],
      });

      const found = await hasCorralonExit(fake, { unitId: UNIT, startedAt, notAfter });

      expect(found).toEqual({ id: `salida-${exitAt.toISOString()}`, originTime: exitAt });
    });
  });
});

describe('evaluateGeofences — corredor (E05-REQ-28, E05-REQ-29, E05-REQ-34)', () => {
  const farEast = { lat: 21.12, lng: -101.66 }; // ~2,3 km al este del corredor

  it('opens one alert after two points outside and keeps it deduplicated', async () => {
    const start = new Date('2026-12-11T21:00:00.000Z');
    // La unidad venía dentro del corredor: el primer punto fuera es un cruce
    // real y escribe la salida una sola vez.
    const fake = createFake({
      trip: corridorTrip(),
      route: straightRoute(),
      states: [
        {
          key: `corredor:${TRIP}:1`,
          inside: true,
          since: new Date('2026-12-11T20:00:00.000Z'),
          evidence_count: 0,
        },
      ],
    });

    await evaluateGeofences(fake, pointAt(start, farEast.lat, farEast.lng), { appTimezone: TZ });
    expect(fake.activeAlerts()).toHaveLength(0);
    expect(fake.exits(`corredor:${TRIP}:1`)).toHaveLength(1);

    await evaluateGeofences(fake, pointAt(new Date(start.getTime() + 60_000), farEast.lat, farEast.lng), {
      appTimezone: TZ,
    });
    const active = fake.activeAlerts();
    expect(active).toHaveLength(1);
    expect(active[0]!.type).toBe('salida_de_corredor');
    expect(active[0]!.dedupe_key).toBe(
      `corredor:${TRIP}:1:${Math.floor(start.getTime() / 1000)}`,
    );
    expect(active[0]!.detail.routeVersion).toBe(1);

    // Tres puntos más fuera: sigue habiendo una sola activa.
    for (let index = 2; index <= 4; index += 1) {
      await evaluateGeofences(
        fake,
        pointAt(new Date(start.getTime() + index * 60_000), farEast.lat, farEast.lng),
        { appTimezone: TZ },
      );
    }
    expect(fake.activeAlerts()).toHaveLength(1);
    expect(fake.alerts).toHaveLength(1);
    // La salida es evidencia única: el primer punto fuera.
    const exits = fake.events.filter(
      (event) => event.geofence_kind === 'corredor' && event.event === 'salida',
    );
    expect(exits).toHaveLength(1);
  });

  it('uses the configured corridor width instead of the contract default', async () => {
    const start = new Date('2026-12-11T21:00:00.000Z');
    const fake = createFake({
      trip: corridorTrip(),
      route: straightRoute(),
      corridorWidthM: 100,
      states: [
        {
          key: `corredor:${TRIP}:1`,
          inside: true,
          since: new Date('2026-12-11T20:00:00.000Z'),
          evidence_count: 0,
        },
      ],
    });

    // ~300 m al este de la ruta: fuera del corredor configurado de 100 m,
    // dentro del default de 500 m.
    await evaluateGeofences(fake, pointAt(start, 21.12, -101.6765), { appTimezone: TZ });

    expect(fake.exits(`corredor:${TRIP}:1`)).toHaveLength(1);
  });

  it('no inventa una salida sin entrada previa y aun así abre la alerta', async () => {
    const fake = createFake({ trip: corridorTrip(), route: straightRoute() });
    const start = new Date('2026-12-11T21:00:00.000Z');

    await evaluateGeofences(fake, pointAt(start, farEast.lat, farEast.lng), { appTimezone: TZ });
    await evaluateGeofences(fake, pointAt(new Date(start.getTime() + 60_000), farEast.lat, farEast.lng), {
      appTimezone: TZ,
    });

    // Sin estado previo no hay cruce: la unidad pudo salir antes de que el
    // sistema la viera. La evidencia no se inventa; la alerta sí se abre.
    expect(fake.exits(`corredor:${TRIP}:1`)).toHaveLength(0);
    expect(fake.activeAlerts()).toHaveLength(1);
    expect(fake.activeAlerts()[0]!.dedupe_key).toBe(
      `corredor:${TRIP}:1:${Math.floor(start.getTime() / 1000)}`,
    );
  });

  it('resolves the alert without author when the unit comes back inside', async () => {
    const fake = createFake({
      trip: corridorTrip(),
      route: straightRoute(),
      states: [
        {
          key: `corredor:${TRIP}:1`,
          inside: true,
          since: new Date('2026-12-11T20:00:00.000Z'),
          evidence_count: 0,
        },
      ],
    });
    const start = new Date('2026-12-11T21:00:00.000Z');
    await evaluateGeofences(fake, pointAt(start, farEast.lat, farEast.lng), { appTimezone: TZ });
    await evaluateGeofences(fake, pointAt(new Date(start.getTime() + 60_000), farEast.lat, farEast.lng), {
      appTimezone: TZ,
    });
    expect(fake.activeAlerts()).toHaveLength(1);

    await evaluateGeofences(fake, pointAt(new Date(start.getTime() + 120_000), 21.12, -101.68), {
      appTimezone: TZ,
    });

    expect(fake.activeAlerts()).toHaveLength(0);
    const resolved = fake.alerts[0]!;
    expect(resolved.status).toBe('resuelta');
    expect(resolved.resolved_by).toBeNull();
    expect(resolved.resolution_note).toContain('corredor');
    expect(
      fake.events.filter((event) => event.geofence_kind === 'corredor' && event.event === 'entrada'),
    ).toHaveLength(1);
  });

  it('does not evaluate the corridor for an assigned trip or without a two-point route', async () => {
    const assigned = createFake({
      trip: corridorTrip({ status: 'asignado', started_at: null }),
      route: straightRoute(),
      states: [{ key: `corralon:${CORRALON}`, inside: true, since: new Date(), evidence_count: 3 }],
    });
    await evaluateGeofences(assigned, pointAt(new Date('2026-12-11T21:00:00.000Z'), farEast.lat, farEast.lng), {
      appTimezone: TZ,
    });
    expect(assigned.events.filter((event) => event.geofence_kind === 'corredor')).toHaveLength(0);
    expect(assigned.alerts).toHaveLength(0);

    const single = createFake({
      trip: corridorTrip(),
      route: { version: 3, geometry: [{ lat: 21.12, lng: -101.68 }] },
    });
    await evaluateGeofences(single, pointAt(new Date('2026-12-11T21:00:00.000Z'), farEast.lat, farEast.lng), {
      appTimezone: TZ,
    });
    expect(single.alerts).toHaveLength(0);
  });
});

describe('evaluateGeofences — parada y demora (E05-REQ-26, E05-REQ-30, E05-REQ-31)', () => {
  const stopOne: StopRecord = {
    id: STOP_1,
    sequence: 1,
    trip_id: TRIP,
    lat: 21.12,
    lng: -101.68,
    eta_at: new Date('2026-12-11T20:30:00.000Z'),
  };
  const stopTwo: StopRecord = {
    id: STOP_2,
    sequence: 2,
    trip_id: TRIP,
    lat: 21.15,
    lng: -101.7,
    eta_at: new Date('2026-12-11T21:30:00.000Z'),
  };
  /** La parada 3: la que sigue cuando la 2 se borró del plan. */
  const stopThree: StopRecord = {
    id: STOP_3,
    sequence: 3,
    trip_id: TRIP,
    lat: 21.15,
    lng: -101.7,
    eta_at: null,
  };

  it('registers the arrival, resolves its delay and advances the next stop without touching orders', async () => {
    const fake = createFake({
      trip: corridorTrip(),
      route: straightRoute(),
      stops: [stopOne, stopTwo],
      liveNextStopId: STOP_1,
      alerts: [
        alert({
          type: 'demora',
          trip_stop_id: STOP_1,
          dedupe_key: `demora:${TRIP}:${STOP_1}`,
        }),
      ],
    });

    await evaluateGeofences(fake, pointAt(new Date('2026-12-11T21:00:00.000Z'), 21.1201, -101.6801), {
      appTimezone: TZ,
    });

    expect(fake.entries(`parada:${STOP_1}`)).toHaveLength(1);
    expect(fake.activeAlerts()).toHaveLength(0);
    expect(fake.live.get(TRIP)).toBe(STOP_2);
  });

  it('uses the configured stop radius instead of the contract default', async () => {
    const fake = createFake({
      trip: corridorTrip(),
      route: straightRoute(),
      stops: [stopOne],
      liveNextStopId: STOP_1,
      stopRadiusM: 50,
    });

    // ~100 m de la parada: fuera del radio configurado de 50 m, dentro del
    // default de 150 m.
    await evaluateGeofences(fake, pointAt(new Date('2026-12-11T21:00:00.000Z'), 21.12, -101.6791), {
      appTimezone: TZ,
    });

    expect(fake.entries(`parada:${STOP_1}`)).toHaveLength(0);
  });

  it('limpia las métricas de la parada anterior al avanzar la siguiente (E05-REQ-44)', async () => {
    // La 5.4 ya había calculado el ETA de la parada 1: al entrar a ella y
    // avanzar a la 2, esa foto no puede sobrevivir con el id nuevo.
    const fake = createFake({
      trip: corridorTrip(),
      route: straightRoute(),
      stops: [stopOne, stopTwo],
      liveNextStopId: STOP_1,
      liveMetrics: {
        eta_at: new Date('2026-12-11T21:20:00.000Z'),
        delay_minutes: 12,
        distance_remaining_m: 3400,
        point_origin_time: new Date('2026-12-11T20:58:00.000Z'),
        coverage_ratio: 0.9,
      },
    });

    await evaluateGeofences(fake, pointAt(new Date('2026-12-11T21:00:00.000Z'), 21.1201, -101.6801), {
      appTimezone: TZ,
    });

    expect(fake.live.get(TRIP)).toBe(STOP_2);
    // Una métrica pertenece a una parada y no sobrevive al avance.
    expect(fake.liveMetrics.get(TRIP)).toEqual({
      eta_at: null,
      delay_minutes: null,
      distance_remaining_m: null,
      point_origin_time: null,
      coverage_ratio: null,
    });
    // El `seq` sí se consume: el cambio de parada viaja por el flujo (AD-32).
    expect(fake.liveSeq.get(TRIP)).toBe(fake.seq);
  });

  it('records the exit when the unit leaves the radius of the visited stop', async () => {
    const fake = createFake({
      trip: corridorTrip(),
      route: straightRoute(),
      stops: [stopOne],
      liveNextStopId: STOP_1,
      states: [
        {
          key: `parada:${STOP_1}`,
          inside: true,
          since: new Date('2026-12-11T21:00:00.000Z'),
          evidence_count: 1,
        },
      ],
    });

    await evaluateGeofences(fake, pointAt(new Date('2026-12-11T21:10:00.000Z'), 21.14, -101.68), {
      appTimezone: TZ,
    });

    expect(fake.exits(`parada:${STOP_1}`)).toHaveLength(1);
    expect(fake.exits(`parada:${STOP_1}`)[0]!.point_id).toBe(
      'point-2026-12-11T21:10:00.000Z',
    );
  });

  it('opens one delay alert per stop after the planned ETA plus twenty minutes and skips null ETAs', async () => {
    const lateStop: StopRecord = {
      ...stopOne,
      eta_at: new Date('2026-12-11T20:40:00.000Z'),
    };
    const withoutEta: StopRecord = { ...stopTwo, eta_at: null };
    const fake = createFake({
      trip: corridorTrip(),
      route: straightRoute(),
      stops: [lateStop, withoutEta],
      liveNextStopId: STOP_1,
    });
    const at = new Date('2026-12-11T21:10:00.000Z'); // ETA + 30 min

    await evaluateGeofences(fake, pointAt(at, 21.3, -101.9), { appTimezone: TZ });
    await evaluateGeofences(fake, pointAt(new Date(at.getTime() + 60_000), 21.3, -101.9), {
      appTimezone: TZ,
    });

    const alerts = fake.activeAlerts().filter((row) => row.type === 'demora');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.trip_stop_id).toBe(STOP_1);
    expect(alerts[0]!.dedupe_key).toBe(`demora:${TRIP}:${STOP_1}`);
    expect(alerts[0]!.origin_time.toISOString()).toBe('2026-12-11T21:00:00.000Z');
    expect(alerts[0]!.detail.delayMinutes).toBeGreaterThanOrEqual(20);
  });

  it('resolves the start warning when a valid point arrives within thirty minutes', async () => {
    const startedAt = new Date('2026-12-11T21:00:00.000Z');
    const fake = createFake({
      trip: corridorTrip({ started_at: startedAt }),
      route: straightRoute(),
      stops: [],
      alerts: [
        alert({
          type: 'arranque_sin_telemetria',
          dedupe_key: `arranque:${TRIP}`,
          trip_stop_id: null,
          origin_time: startedAt,
        }),
      ],
    });

    await evaluateGeofences(fake, pointAt(new Date(startedAt.getTime() + 10 * 60_000), 21.12, -101.68), {
      appTimezone: TZ,
    });
    expect(fake.activeAlerts().filter((row) => row.type === 'arranque_sin_telemetria')).toHaveLength(
      0,
    );

    // Fuera de la ventana no toca nada.
    const late = createFake({
      trip: corridorTrip({ started_at: startedAt }),
      route: straightRoute(),
      stops: [],
      alerts: [
        alert({
          type: 'arranque_sin_telemetria',
          dedupe_key: `arranque:${TRIP}`,
          trip_stop_id: null,
          origin_time: startedAt,
        }),
      ],
    });
    await evaluateGeofences(late, pointAt(new Date(startedAt.getTime() + 45 * 60_000), 21.12, -101.68), {
      appTimezone: TZ,
    });
    expect(late.activeAlerts()).toHaveLength(1);
  });

  it('takes the next stop with a pin by sequence when next_stop_id points to a stop without one (E05-REQ-30)', async () => {
    const meal: StopRecord = {
      id: STOP_MEAL,
      sequence: 2,
      trip_id: TRIP,
      lat: null,
      lng: null,
      eta_at: null,
    };
    const fake = createFake({
      trip: corridorTrip(),
      route: straightRoute(),
      stops: [stopOne, meal, stopThree],
      liveNextStopId: STOP_MEAL,
    });

    await evaluateGeofences(fake, pointAt(new Date('2026-12-11T21:20:00.000Z'), 21.1501, -101.7001), {
      appTimezone: TZ,
    });

    // Se avanzó a la 3, no se retrocedió a la 1 (que era la primera con pin).
    expect(fake.entries(`parada:${STOP_3}`)).toHaveLength(1);
    expect(fake.entries(`parada:${STOP_1}`)).toHaveLength(0);
    // Después de la última con pin no hay siguiente: no se reabre la primera.
    expect(fake.live.get(TRIP)).toBeNull();
  });

  it('continues with the first routable stop without an entry when next_stop_id is null because the planned stop was deleted (E05-REQ-30)', async () => {
    // La parada 2 se retiró con la conclusión de una cancelación: la secuencia
    // salta de la 1 a la 3 y `trip_live` quedó sin siguiente parada. El
    // recorrido no terminó: la 1 ya tiene su entrada y la 3 sigue pendiente, así
    // que la evaluación continúa en la 3.
    const fake = createFake({
      trip: corridorTrip(),
      route: straightRoute(),
      stops: [stopOne, stopThree],
      liveNextStopId: null,
      events: [
        {
          unit_id: UNIT,
          trip_id: TRIP,
          geofence_kind: 'parada',
          geofence_key: `parada:${STOP_1}`,
          event: 'entrada',
          origin_time: new Date('2026-12-11T20:50:00.000Z'),
          point_id: 'point-earlier',
        },
      ],
    });

    await evaluateGeofences(fake, pointAt(new Date('2026-12-11T21:20:00.000Z'), 21.1501, -101.7001), {
      appTimezone: TZ,
    });

    // No se reabre la 1 —ya visitada— y sí se registra la 3, la primera con pin
    // sin entrada.
    expect(fake.entries(`parada:${STOP_1}`)).toHaveLength(1);
    expect(fake.entries(`parada:${STOP_3}`)).toHaveLength(1);
    expect(fake.entries(`parada:${STOP_2}`)).toHaveLength(0);
    expect(fake.live.get(TRIP)).toBeNull();
  });

  it('does not evaluate any stop when every stop with a pin already has its entry (E05-REQ-30)', async () => {
    const fake = createFake({
      trip: corridorTrip(),
      route: straightRoute(),
      stops: [stopOne, stopThree],
      liveNextStopId: null,
      events: [STOP_1, STOP_3].map((id, index) => ({
        unit_id: UNIT,
        trip_id: TRIP,
        geofence_kind: 'parada',
        geofence_key: `parada:${id}`,
        event: 'entrada' as const,
        origin_time: new Date(`2026-12-11T20:5${index}:00.000Z`),
        point_id: `point-${id}`,
      })),
    });

    await evaluateGeofences(fake, pointAt(new Date('2026-12-11T21:20:00.000Z'), 21.1201, -101.6801), {
      appTimezone: TZ,
    });

    // Todas las paradas con pin tienen su entrada: no se reabre ninguna y la
    // proyección sigue sin siguiente parada.
    expect(fake.entries()).toHaveLength(2);
    expect(fake.entries(`parada:${STOP_1}`)).toHaveLength(1);
    expect(fake.entries(`parada:${STOP_3}`)).toHaveLength(1);
    expect(fake.live.get(TRIP)).toBeNull();
  });

  it('starts from the first routable stop only when there is no live row, and never guesses an unknown id', async () => {
    const first = createFake({
      trip: corridorTrip(),
      route: straightRoute(),
      stops: [stopOne, stopTwo],
    });
    await evaluateGeofences(first, pointAt(new Date('2026-12-11T21:05:00.000Z'), 21.1201, -101.6801), {
      appTimezone: TZ,
    });
    expect(first.entries(`parada:${STOP_1}`)).toHaveLength(1);
    expect(first.live.get(TRIP)).toBe(STOP_2);

    // Un id que no está en el plan no se interpreta como «vuelve a la primera».
    const unknown = '01960000-0000-7000-8000-0000000000ff';
    const stray = createFake({
      trip: corridorTrip(),
      route: straightRoute(),
      stops: [stopOne, stopTwo],
      liveNextStopId: unknown,
    });
    await evaluateGeofences(stray, pointAt(new Date('2026-12-11T21:05:00.000Z'), 21.1201, -101.6801), {
      appTimezone: TZ,
    });
    expect(stray.entries()).toHaveLength(0);
    expect(stray.live.get(TRIP)).toBe(unknown);
  });
});

describe('deriveCorralonEntryEvidence - permanencia derivada de los puntos (REQ-01, REQ-03)', () => {
  const CORRALON_ROW = { id: CORRALON, lat: CENTER.lat, lng: CENTER.lng, radius_m: 200 };
  const at = (minute: number): Date => new Date(Date.UTC(2026, 11, 11, 20, minute));

  function point(
    id: string,
    minute: number,
    overrides: Partial<CorralonHistoryPoint> = {},
  ): CorralonHistoryPoint {
    return {
      id,
      source: 'localizador',
      originTime: at(minute),
      lat: CENTER.lat,
      lng: CENTER.lng,
      valid: true,
      ...overrides,
    };
  }

  it('requires five minutes and two preferred inside points and returns the completing point', () => {
    expect(deriveCorralonEntryEvidence(CORRALON_ROW, [point('p1', 0)], 'p1')).toBeNull();
    expect(
      deriveCorralonEntryEvidence(CORRALON_ROW, [point('p1', 0), point('p2', 4)], 'p2'),
    ).toBeNull();

    const exact = deriveCorralonEntryEvidence(
      CORRALON_ROW,
      [point('p1', 0), point('p2', 5)],
      'p2',
    );
    expect(exact).toEqual({ pointId: 'p2', originTime: at(5) });

    const later = deriveCorralonEntryEvidence(
      CORRALON_ROW,
      [point('p1', 0), point('p2', 2), point('p3', 5), point('p4', 9)],
      'p4',
    );
    expect(later).toEqual({ pointId: 'p3', originTime: at(5) });
  });

  it('resets the stay when a preferred point falls outside the radius', () => {
    const outside = point('p-out', 3, { lat: CENTER.lat + 0.01 });
    expect(
      deriveCorralonEntryEvidence(
        CORRALON_ROW,
        [point('p1', 0), outside, point('p2', 6)],
        'p2',
      ),
    ).toBeNull();
  });

  it('does not count a phone covered by a localizer as preferred presence', () => {
    const localizer = point('l1', 0);
    const covered = point('phone', 0, {
      source: 'telefono',
      originTime: new Date(at(0).getTime() + 30_000),
    });
    expect(deriveCorralonEntryEvidence(CORRALON_ROW, [localizer, covered], 'phone')).toBeNull();

    const laterLocalizer = point('l2', 6);
    const coveredAgain = point('phone-2', 6, {
      source: 'telefono',
      originTime: new Date(at(6).getTime() + 20_000),
    });
    expect(
      deriveCorralonEntryEvidence(
        CORRALON_ROW,
        [localizer, laterLocalizer, coveredAgain],
        'phone-2',
      ),
    ).toBeNull();
  });

  it('ignores invalid points and accepts a phone not covered by a localizer', () => {
    const base = [point('p1', 0), point('p2', 6)];
    expect(
      deriveCorralonEntryEvidence(CORRALON_ROW, [point('p1', 0, { valid: false }), point('p2', 6)], 'p2'),
    ).toBeNull();
    expect(
      deriveCorralonEntryEvidence(
        CORRALON_ROW,
        [point('phone', 0, { source: 'telefono' }), point('phone-2', 6, { source: 'telefono' })],
        'phone-2',
      ),
    ).toEqual({ pointId: 'phone-2', originTime: at(6) });
    expect(deriveCorralonEntryEvidence(CORRALON_ROW, base, 'p2')).toEqual({
      pointId: 'p2',
      originTime: at(6),
    });
  });
});
