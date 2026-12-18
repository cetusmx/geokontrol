import { describe, expect, it } from 'vitest';
import { computeContentHash, normalizeAndStore, storeQuarantine } from '../src/normalize.js';
import type { TelemetryEvent } from '../src/traccar.js';

interface QueryRecord {
  sql: string;
  values: unknown[];
}

interface RouteResult {
  rows: unknown[];
  rowCount: number | null;
}

interface Route {
  contains: string;
  result: (values: unknown[]) => RouteResult;
}

/**
 * Doble de cliente por coincidencia de SQL, como las suites de E01 y E02. Solo
 * emula las respuestas de la base; lo que se prueba es el normalizador, no
 * PostgreSQL (de eso se encarga la suite real de `apps/api`).
 */
const DEFAULT_ROUTES: Route[] = [
  {
    // El normalizador comprueba que exista la partición del mes del punto.
    contains: 'to_regclass',
    result: () => ({ rows: [{ name: 'telemetry_points_2026_12' }], rowCount: 1 }),
  },
  {
    // La cuarentena inserta con `RETURNING id`: un insert sin fila es un
    // duplicado que no se volvió a escribir.
    contains: 'INSERT INTO telemetry_quarantine',
    result: () => ({ rows: [{ id: 'quarantine-1' }], rowCount: 1 }),
  },
];

function createFakeClient(routes: Route[] = []) {
  const allRoutes = [...routes, ...DEFAULT_ROUTES];
  const calls: QueryRecord[] = [];
  return {
    calls,
    async query<T = Record<string, unknown>>(
      sql: string,
      values: unknown[] = [],
    ): Promise<{ rows: T[]; rowCount: number | null }> {
      const flat = sql.replace(/\s+/g, ' ').trim();
      calls.push({ sql: flat, values });
      for (const route of allRoutes) {
        if (flat.includes(route.contains)) {
          const result = route.result(values);
          return { rows: result.rows as T[], rowCount: result.rowCount };
        }
      }
      return { rows: [], rowCount: 0 };
    },
  };
}

function callsFor(client: { calls: QueryRecord[] }, fragment: string): QueryRecord[] {
  return client.calls.filter((call) => call.sql.includes(fragment));
}

const DEVICE_ID = '0193a5d0-0000-7000-8000-000000000001';
const UNIT_ID = '0193a5d0-0000-7000-8000-000000000002';
const POINT_ID = '0193a5d0-0000-7000-8000-000000000003';

function localizadorEvent(overrides: Partial<TelemetryEvent> = {}): TelemetryEvent {
  return {
    source: 'localizador',
    identity: '356938035643809',
    imei: '356938035643809',
    originTime: new Date('2026-12-11T14:32:10.000Z'),
    lat: 21.1219,
    lng: -101.6824,
    speedKmh: 45.74,
    headingDeg: 188,
    ignition: true,
    valid: true,
    accuracyM: null,
    ...overrides,
  };
}

function phoneEvent(overrides: Partial<TelemetryEvent> = {}): TelemetryEvent {
  return {
    source: 'telefono',
    identity: 'telefono-operador-7',
    imei: null,
    unitId: UNIT_ID,
    originTime: new Date('2026-12-11T15:00:00.000Z'),
    lat: 21.1301,
    lng: -101.6902,
    speedKmh: 12.5,
    headingDeg: 90,
    ignition: null,
    valid: true,
    accuracyM: 12,
    ...overrides,
  };
}

function activeDeviceRoute(unitId: string | null = UNIT_ID): Route {
  return {
    contains: 'FROM devices WHERE imei',
    result: () => ({ rows: [{ id: DEVICE_ID, unit_id: unitId }], rowCount: 1 }),
  };
}

function acceptedPointRoute(): Route {
  return {
    contains: 'INSERT INTO telemetry_points',
    result: () => ({ rows: [{ id: POINT_ID }], rowCount: 1 }),
  };
}

describe('normalizeAndStore — escritura única (AD-29, E05-REQ-01, E05-REQ-03)', () => {
  it('stores a localizador point, touches the device and the cursor', async () => {
    const client = createFakeClient([activeDeviceRoute(), acceptedPointRoute()]);

    const result = await normalizeAndStore(client, localizadorEvent());

    expect(result).toEqual({
      outcome: 'accepted',
      pointId: POINT_ID,
      reason: null,
      unitId: UNIT_ID,
      startTrip: null,
      closeTrip: null,
    });

    const deviceLookup = callsFor(client, 'FROM devices WHERE imei')[0]!;
    expect(deviceLookup.sql).toContain('is_active');
    expect(deviceLookup.values).toEqual(['356938035643809']);

    const insert = callsFor(client, 'INSERT INTO telemetry_points')[0]!;
    expect(insert.sql).toContain('ON CONFLICT ON CONSTRAINT telemetry_points_content_key DO NOTHING');
    expect(insert.values).toEqual([
      UNIT_ID,
      DEVICE_ID,
      'localizador',
      new Date('2026-12-11T14:32:10.000Z'),
      21.1219,
      -101.6824,
      45.74,
      188,
      true,
      true,
      null,
      computeContentHash(localizadorEvent()),
      null,
    ]);

    const touch = callsFor(client, 'UPDATE devices')[0]!;
    // Un reloj adelantado no deja `last_seen_at` en el futuro: la pantalla
    // mostraría `reportando` a un equipo mudo.
    expect(touch.sql).toContain('last_seen_at = LEAST(GREATEST(last_seen_at, $2), now())');
    expect(touch.sql).toContain('WHEN $3 THEN LEAST(GREATEST(last_point_at, $2), now())');
    expect(touch.sql).toContain('last_voltage_v');
    expect(touch.sql).toContain('last_reported_firmware');
    expect(touch.values).toEqual([
      DEVICE_ID,
      new Date('2026-12-11T14:32:10.000Z'),
      true,
      null,
      null,
    ]);

    const cursor = callsFor(client, 'INSERT INTO ingest_cursors')[0]!;
    expect(cursor.sql).toContain('last_swept_at');
    // Un `origin_time` futuro no deja el cursor por delante del reloj.
    expect(cursor.sql).toContain('LEAST($2, now())');
    expect(cursor.values).toEqual([DEVICE_ID, new Date('2026-12-11T14:32:10.000Z')]);
  });

  it('caps the cursor at now() when the device clock runs ahead', async () => {
    const client = createFakeClient([activeDeviceRoute(), acceptedPointRoute()]);
    // El punto entra igual —es evidencia—, pero el cursor no queda en el futuro.
    const future = new Date(Date.now() + 6 * 60 * 60_000);

    const result = await normalizeAndStore(client, localizadorEvent({ originTime: future }));

    expect(result.outcome).toBe('accepted');
    const cursor = callsFor(client, 'INSERT INTO ingest_cursors')[0]!;
    expect(cursor.sql).toContain('LEAST($2, now())');
    expect(cursor.sql).toContain('GREATEST(ingest_cursors.last_origin_time, EXCLUDED.last_origin_time)');
    expect(cursor.values[1]).toEqual(future);
  });

  it('counts the same envelope twice as one row and one duplicate (E05-REQ-07)', async () => {
    const client = createFakeClient([
      activeDeviceRoute(),
      { contains: 'INSERT INTO telemetry_points', result: () => ({ rows: [], rowCount: 0 }) },
    ]);

    const result = await normalizeAndStore(
      client,
      localizadorEvent({ voltageV: 12.6, firmware: '03.27.00' }),
    );

    expect(result.outcome).toBe('duplicated');
    expect(result.pointId).toBeNull();
    // Un duplicado no vuelve a proyectar salud, pulso ni cursor con atributos
    // que quizá ni siquiera quedaron guardados en el punto original (AD-71).
    expect(callsFor(client, 'UPDATE devices')).toHaveLength(0);
    expect(callsFor(client, 'INSERT INTO ingest_cursors')).toHaveLength(0);
  });

  it('does not touch last_point_at when the point has no fix', async () => {
    const client = createFakeClient([activeDeviceRoute(), acceptedPointRoute()]);

    await normalizeAndStore(client, localizadorEvent({ valid: false }));

    const insert = callsFor(client, 'INSERT INTO telemetry_points')[0]!;
    // El punto se guarda: `valid = false` es evidencia, no basura.
    expect(insert.values[9]).toBe(false);
    const touch = callsFor(client, 'UPDATE devices')[0]!;
    expect(touch.values[2]).toBe(false);
  });

  it('persists voltage_v and projects reported voltage/firmware by origin_time (AD-71)', async () => {
    const client = createFakeClient([activeDeviceRoute(), acceptedPointRoute()]);

    const result = await normalizeAndStore(
      client,
      localizadorEvent({
        voltageV: 12.6,
        firmware: '03.27.07.Rev.00',
      }),
    );

    expect(result.outcome).toBe('accepted');
    const insert = callsFor(client, 'INSERT INTO telemetry_points')[0]!;
    expect(insert.sql).toContain('voltage_v');
    expect(insert.values.at(-1)).toBe(12.6);

    const touch = callsFor(client, 'UPDATE devices')[0]!;
    expect(touch.values).toEqual([
      DEVICE_ID,
      new Date('2026-12-11T14:32:10.000Z'),
      true,
      12.6,
      '03.27.07.Rev.00',
    ]);
    expect(touch.sql).toContain('$2 > last_voltage_at');
    expect(touch.sql).toContain('$2 > last_reported_firmware_at');
    expect(touch.sql).toContain('$4::numeric IS NOT NULL');
    expect(touch.sql).toContain('$5::text IS NOT NULL');
    expect(touch.sql).toContain("THEN 'reporte'");
  });

  it('keeps projected voltage/firmware when a newer point lacks those attributes', async () => {
    const client = createFakeClient([activeDeviceRoute(), acceptedPointRoute()]);
    const newer = new Date('2026-12-11T15:00:00.000Z');
    await normalizeAndStore(client, localizadorEvent({ originTime: newer }));
    const touch = callsFor(client, 'UPDATE devices')[0]!;
    expect(touch.values).toEqual([DEVICE_ID, newer, true, null, null]);
    expect(touch.sql).toContain('$4::numeric IS NOT NULL');
    expect(touch.sql).toContain('$5::text IS NOT NULL');
  });

  it('sanitizes out-of-range voltage to null without quarantining the point (AD-71)', async () => {
    const client = createFakeClient([activeDeviceRoute(), acceptedPointRoute()]);
    const result = await normalizeAndStore(client, localizadorEvent({ voltageV: 99 }));
    expect(result.outcome).toBe('accepted');
    const insert = callsFor(client, 'INSERT INTO telemetry_points')[0]!;
    expect(insert.values.at(-1)).toBeNull();
    const touch = callsFor(client, 'UPDATE devices')[0]!;
    expect(touch.values[3]).toBeNull();
  });

  it('does not write voltage/firmware for phone points', async () => {
    const client = createFakeClient([acceptedPointRoute()]);
    await normalizeAndStore(client, phoneEvent());
    const insert = callsFor(client, 'INSERT INTO telemetry_points')[0]!;
    expect(insert.values.at(-1)).toBeNull();
    expect(callsFor(client, 'UPDATE devices')).toHaveLength(0);
  });
});

describe('normalizeAndStore — mes sin partición (fuera_de_ventana)', () => {
  it('quarantines a point whose month has no partition instead of failing the insert', async () => {
    const client = createFakeClient([
      activeDeviceRoute(),
      // El mes del punto no tiene tabla: el INSERT fallaría y el push daría 5xx.
      { contains: 'to_regclass', result: () => ({ rows: [{ name: null }], rowCount: 1 }) },
    ]);

    const result = await normalizeAndStore(
      client,
      localizadorEvent({ originTime: new Date('2030-01-15T10:00:00.000Z') }),
    );

    expect(result.outcome).toBe('quarantined');
    expect(result.reason).toBe('fuera_de_ventana');
    expect(callsFor(client, 'INSERT INTO telemetry_points')).toHaveLength(0);

    const lookup = callsFor(client, 'to_regclass')[0]!;
    expect(lookup.values).toEqual(['telemetry_points_2030_01']);

    const quarantine = callsFor(client, 'INSERT INTO telemetry_quarantine')[0]!;
    expect(quarantine.values[3]).toBe('fuera_de_ventana');
  });

  it('stores the point when its month partition exists', async () => {
    const client = createFakeClient([activeDeviceRoute(), acceptedPointRoute()]);

    const result = await normalizeAndStore(client, localizadorEvent());

    expect(result.outcome).toBe('accepted');
    expect(callsFor(client, 'to_regclass')[0]!.values).toEqual(['telemetry_points_2026_12']);
  });
});

describe('normalizeAndStore — IMEI sin unidad (E05-REQ-04)', () => {
  it('quarantines an unknown IMEI instead of failing the push', async () => {
    const client = createFakeClient([
      { contains: 'FROM devices WHERE imei', result: () => ({ rows: [], rowCount: 0 }) },
    ]);

    const result = await normalizeAndStore(client, localizadorEvent());

    expect(result.outcome).toBe('quarantined');
    expect(result.reason).toBe('imei_sin_unidad');
    expect(callsFor(client, 'INSERT INTO telemetry_points')).toHaveLength(0);

    const quarantine = callsFor(client, 'INSERT INTO telemetry_quarantine')[0]!;
    expect(quarantine.values.slice(0, 4)).toEqual([
      '356938035643809',
      'localizador',
      new Date('2026-12-11T14:32:10.000Z'),
      'imei_sin_unidad',
    ]);
    expect(JSON.parse(String(quarantine.values[4]))).toMatchObject({
      source: 'localizador',
      identity: '356938035643809',
    });
  });

  it('quarantines a device whose unit is still null (alta pendiente de E07)', async () => {
    const client = createFakeClient([activeDeviceRoute(null)]);

    const result = await normalizeAndStore(client, localizadorEvent());

    expect(result.outcome).toBe('quarantined');
    expect(result.reason).toBe('imei_sin_unidad');
    expect(callsFor(client, 'INSERT INTO telemetry_quarantine')).toHaveLength(1);
  });
});

describe('normalizeAndStore — puntos del teléfono (E05-REQ-08, E05-REQ-10)', () => {
  it('stores a phone point with its own source and accuracy without touching devices', async () => {
    const client = createFakeClient([acceptedPointRoute()]);

    const result = await normalizeAndStore(client, phoneEvent());

    expect(result.outcome).toBe('accepted');
    expect(callsFor(client, 'FROM devices WHERE imei')).toHaveLength(0);
    expect(callsFor(client, 'INSERT INTO ingest_cursors')).toHaveLength(0);

    const insert = callsFor(client, 'INSERT INTO telemetry_points')[0]!;
    expect(insert.values.slice(0, 3)).toEqual([UNIT_ID, null, 'telefono']);
    expect(insert.values[9]).toBe(true);
    expect(insert.values[10]).toBe(12);
  });

  it('stores a phone point beyond 100 m of accuracy with valid = false', async () => {
    const client = createFakeClient([acceptedPointRoute()]);

    await normalizeAndStore(client, phoneEvent({ accuracyM: 800 }));

    const insert = callsFor(client, 'INSERT INTO telemetry_points')[0]!;
    expect(insert.values[9]).toBe(false);
    expect(insert.values[10]).toBe(800);
  });

  it('quarantines a phone point without a resolved unit', async () => {
    const client = createFakeClient([]);

    const result = await normalizeAndStore(client, phoneEvent({ unitId: null }));

    expect(result.outcome).toBe('quarantined');
    expect(result.reason).toBe('imei_sin_unidad');
  });
});

describe('normalizeAndStore — evaluación de geocercas tras avanzar (INV-6, E05-REQ-38)', () => {
  const CORRALON = '0193a5d0-0000-7000-8000-0000000000c1';
  const TRIP = '0193a5d0-0000-7000-8000-0000000000c2';

  function advancingRoutes(overrides: Route[] = []): Route[] {
    return [
      ...overrides,
      {
        contains: 'INSERT INTO unit_live_position',
        result: () => ({ rows: [{ unit_id: UNIT_ID }], rowCount: 1 }),
      },
      {
        contains: 'UPDATE telemetry_stream_seq',
        result: () => ({ rows: [{ last_seq: 7 }], rowCount: 1 }),
      },
      {
        contains: 'SELECT telemetry_corridor_width_m, telemetry_stop_radius_m, to_char(corralon_expected_arrival',
        result: () => ({
          rows: [
            {
              telemetry_corridor_width_m: 500,
              telemetry_stop_radius_m: 150,
              corralon_expected_arrival: '20:00',
              corralon_tolerance_minutes: 90,
              verdict_min_coverage: 0.8,
              verdict_reconciliation_hours: 72,
            },
          ],
          rowCount: 1,
        }),
      },
    ];
  }

  it('propagates the start signal when the point leaves the corralón of an assigned trip', async () => {
    const client = createFakeClient([
      activeDeviceRoute(),
      acceptedPointRoute(),
      ...advancingRoutes([
        {
          contains: 'SELECT id, lat, lng, radius_m FROM geofences',
          result: () => ({
            rows: [{ id: CORRALON, lat: '21.000000', lng: '-101.000000', radius_m: 200 }],
            rowCount: 1,
          }),
        },
        {
          contains:
            'SELECT id, status, planned_departure_at, planned_return_at, started_at',
          result: () => ({
            rows: [
              {
                id: TRIP,
                status: 'asignado',
                planned_departure_at: new Date('2026-12-11T14:40:00.000Z'),
                planned_return_at: null,
                started_at: null,
                operational_date: '2026-12-11',
              },
            ],
            rowCount: 1,
          }),
        },
        {
          contains: 'SELECT inside, since, evidence_count FROM unit_geofence_state',
          result: () => ({
            rows: [
              {
                inside: true,
                since: new Date('2026-12-11T14:00:00.000Z'),
                evidence_count: 3,
              },
            ],
            rowCount: 1,
          }),
        },
        {
          contains: 'INSERT INTO geofence_events',
          result: () => ({ rows: [], rowCount: 0 }),
        },
        {
          contains: 'INSERT INTO unit_geofence_state',
          result: () => ({ rows: [], rowCount: 0 }),
        },
      ]),
    ]);

    const result = await normalizeAndStore(client, localizadorEvent());

    expect(result.startTrip).toEqual({
      unitId: UNIT_ID,
      occurredAt: new Date('2026-12-11T14:32:10.000Z'),
    });
    expect(callsFor(client, 'INSERT INTO geofence_events')).toHaveLength(1);
  });

  it('does not run the full geofence evaluation for a late point (INV-6)', async () => {
    const client = createFakeClient([
      activeDeviceRoute(),
      acceptedPointRoute(),
      // El `WHERE` de la proyección rechazó el punto atrasado.
      {
        contains: 'INSERT INTO unit_live_position',
        result: () => ({ rows: [], rowCount: 0 }),
      },
      {
        contains: 'UPDATE telemetry_stream_seq',
        result: () => ({ rows: [{ last_seq: 7 }], rowCount: 1 }),
      },
    ]);

    const result = await normalizeAndStore(client, localizadorEvent());

    expect(result.outcome).toBe('accepted');
    expect(result.startTrip).toBeNull();
    expect(callsFor(client, 'FROM geofences')).toHaveLength(1);
    expect(callsFor(client, 'unit_geofence_state')).toHaveLength(0);
    expect(callsFor(client, 'INSERT INTO geofence_events')).toHaveLength(0);
    expect(callsFor(client, 'alerts')).toHaveLength(0);
  });

  it('does not derive corralon evidence for a future-dated point (INV-6)', async () => {
    const client = createFakeClient([activeDeviceRoute(), acceptedPointRoute()]);

    const result = await normalizeAndStore(
      client,
      localizadorEvent({ originTime: new Date(Date.now() + 5 * 60_000) }),
    );

    expect(result.outcome).toBe('accepted');
    expect(callsFor(client, 'FROM geofences')).toHaveLength(0);
    expect(callsFor(client, 'INSERT INTO geofence_events')).toHaveLength(0);
  });

  it('records corralon evidence from a late batch once the dwell completes (REQ-01)', async () => {
    const CORRALON = '0193a5d0-0000-7000-8000-0000000000c1';
    const TRIP = '0193a5d0-0000-7000-8000-0000000000c2';
    const firstAt = new Date('2026-12-11T14:00:00.000Z');
    const secondAt = new Date('2026-12-11T14:06:00.000Z');
    const history: Array<Record<string, unknown>> = [];
    const events: unknown[][] = [];
    let nextPoint = 0;
    const client = createFakeClient([
      activeDeviceRoute(),
      {
        contains: 'INSERT INTO telemetry_points',
        result: (values) => {
          const id = `point-${++nextPoint}`;
          history.push({
            id,
            source: values[2],
            origin_time: values[3],
            lat: values[4],
            lng: values[5],
            valid: values[9],
          });
          return { rows: [{ id }], rowCount: 1 };
        },
      },
      // La posición viva ya está adelante: el lote atrasado no toma `seq`.
      { contains: 'UPDATE telemetry_stream_seq', result: () => ({ rows: [], rowCount: 0 }) },
      {
        contains: 'SELECT id, lat, lng, radius_m FROM geofences',
        result: () => ({
          rows: [{ id: CORRALON, lat: '21.1219', lng: '-101.6824', radius_m: 200 }],
          rowCount: 1,
        }),
      },
      {
        contains: 'SELECT id, source, origin_time, lat, lng, valid FROM telemetry_points',
        result: () => ({ rows: history.slice(), rowCount: history.length }),
      },
      {
        contains: 'SELECT id, status, planned_departure_at, planned_return_at, started_at',
        result: () => ({
          rows: [
            {
              id: TRIP,
              status: 'en_curso',
              planned_departure_at: new Date('2026-12-11T13:00:00.000Z'),
              planned_return_at: new Date('2026-12-11T18:00:00.000Z'),
              started_at: new Date('2026-12-11T13:00:00.000Z'),
              operational_date: '2026-12-11',
            },
          ],
          rowCount: 1,
        }),
      },
      {
        contains: 'INSERT INTO geofence_events',
        result: (values) => {
          events.push(values);
          return { rows: [], rowCount: 0 };
        },
      },
    ]);

    const first = await normalizeAndStore(
      client,
      localizadorEvent({ originTime: firstAt, lat: 21.1219, lng: -101.6824 }),
    );
    const second = await normalizeAndStore(
      client,
      localizadorEvent({ originTime: secondAt, lat: 21.1219, lng: -101.6824 }),
    );

    expect(first.outcome).toBe('accepted');
    expect(second.outcome).toBe('accepted');
    expect(events).toEqual([
      [UNIT_ID, TRIP, 'corralon', `corralon:${CORRALON}`, 'entrada', secondAt, 'point-2'],
    ]);
    expect(callsFor(client, 'unit_geofence_state')).toHaveLength(0);
    expect(callsFor(client, 'alerts')).toHaveLength(0);
  });
});

describe('computeContentHash - una sola llave de idempotencia (AD-29)', () => {
  const base = {
    source: 'localizador' as const,
    identity: '356938035643809',
    originTime: new Date('2026-12-11T14:32:10.000Z'),
    lat: 21.1219,
    lng: -101.6824,
  };

  it('is stable for the same content', () => {
    expect(computeContentHash(base).equals(computeContentHash({ ...base }))).toBe(true);
    expect(computeContentHash(base)).toHaveLength(32);
  });

  it('includes the source so phone and localizador do not collide', () => {
    const phone = computeContentHash({ ...base, source: 'telefono' });
    expect(phone.equals(computeContentHash(base))).toBe(false);
  });

  it('includes the identity, the origin time and the six-decimal coordinates', () => {
    expect(computeContentHash({ ...base, identity: '356938035643810' }).equals(
      computeContentHash(base),
    )).toBe(false);
    expect(
      computeContentHash({ ...base, originTime: new Date('2026-12-11T14:32:11.000Z') }).equals(
        computeContentHash(base),
      ),
    ).toBe(false);
    expect(computeContentHash({ ...base, lat: 21.1221 }).equals(computeContentHash(base))).toBe(
      false,
    );
    // Seis decimales: la séptima cifra no inventa un punto nuevo.
    expect(computeContentHash({ ...base, lat: 21.1219001 }).equals(computeContentHash(base))).toBe(
      true,
    );
  });
});

describe('storeQuarantine', () => {
  it('keeps the raw payload as JSONB and reports the reason', async () => {
    const client = createFakeClient([]);

    const result = await storeQuarantine(client, {
      imei: null,
      source: 'localizador',
      originTime: null,
      reason: 'payload_invalido',
      payload: { device: {}, position: {} },
    });

    expect(result).toEqual({
      outcome: 'quarantined',
      pointId: null,
      reason: 'payload_invalido',
      unitId: null,
      startTrip: null,
      closeTrip: null,
    });
    const insert = callsFor(client, 'INSERT INTO telemetry_quarantine')[0]!;
    expect(insert.sql).toContain('$5::jsonb');
    expect(JSON.parse(String(insert.values[4]))).toEqual({ device: {}, position: {} });
  });

  it('does not insert the same (imei, origin_time, reason) twice', async () => {
    const client = createFakeClient([]);
    const originTime = new Date('2026-12-11T14:32:10.000Z');

    await storeQuarantine(client, {
      imei: '356938035643809',
      source: 'localizador',
      originTime,
      reason: 'fuera_de_ventana',
      payload: { device: {}, position: {} },
    });

    const insert = callsFor(client, 'INSERT INTO telemetry_quarantine')[0]!;
    expect(insert.sql).toContain('WHERE NOT EXISTS');
    expect(insert.sql).toContain('imei IS NOT DISTINCT FROM $1');
    expect(insert.sql).toContain('source = $2');
    expect(insert.sql).toContain('origin_time IS NOT DISTINCT FROM $3');
    expect(insert.sql).toContain('reason = $4');
    // La huella ignora lo volátil (`position.id`, `serverTime`): dos reintentos
    // del mismo sobre no pueden parecer distintos.
    expect(insert.sql).toContain("payload->'position'->>'fixTime'");
    expect(insert.sql).toContain("($5::jsonb)->'position'->>'fixTime'");
    expect(insert.sql).toContain('RETURNING id');
    // El esquema y la inmutabilidad no cambian: la deduplicación es de la
    // sentencia, no de un índice único.
    expect(insert.sql.toUpperCase()).not.toContain('ON CONFLICT');
    expect(insert.values.slice(0, 4)).toEqual([
      '356938035643809',
      'localizador',
      originTime,
      'fuera_de_ventana',
    ]);
  });

  it('clamps accuracy and drops values that cannot fit SMALLINT', async () => {
    const high = createFakeClient([acceptedPointRoute()]);
    await normalizeAndStore(high, phoneEvent({ accuracyM: 40000 }));
    expect(callsFor(high, 'INSERT INTO telemetry_points')[0]!.values[10]).toBe(32767);

    const nan = createFakeClient([acceptedPointRoute()]);
    await normalizeAndStore(nan, phoneEvent({ accuracyM: Number.NaN }));
    expect(callsFor(nan, 'INSERT INTO telemetry_points')[0]!.values[10]).toBeNull();

    const negative = createFakeClient([acceptedPointRoute()]);
    await normalizeAndStore(negative, phoneEvent({ accuracyM: -5 }));
    expect(callsFor(negative, 'INSERT INTO telemetry_points')[0]!.values[10]).toBeNull();
  });

  it('drops a speed that cannot fit NUMERIC(6,2) on any source', async () => {
    const tooFast = createFakeClient([activeDeviceRoute(), acceptedPointRoute()]);
    await normalizeAndStore(tooFast, localizadorEvent({ speedKmh: 11112 }));
    expect(callsFor(tooFast, 'INSERT INTO telemetry_points')[0]!.values[6]).toBeNull();

    const limit = createFakeClient([activeDeviceRoute(), acceptedPointRoute()]);
    await normalizeAndStore(limit, localizadorEvent({ speedKmh: 9999.99 }));
    expect(callsFor(limit, 'INSERT INTO telemetry_points')[0]!.values[6]).toBe(9999.99);
  });
});
