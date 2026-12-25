import { describe, expect, it } from 'vitest';
import { SWEEP_ADVISORY_LOCK_KEY, runSweepOnce, type SweepClient } from '../src/sweep.js';
import type { TraccarClient, TraccarPositionDto } from '../src/traccar.js';

const NOW = new Date('2026-12-11T18:00:00.000Z');
const IMEI = '356938035643809';
const DEVICE_ID = '0193a5d0-0000-7000-8000-000000000001';
const UNIT_ID = '0193a5d0-0000-7000-8000-000000000002';

interface QueryRecord {
  sql: string;
  values: unknown[];
}

interface FakeState {
  locked: boolean;
  devices: Array<{ id: string; imei: string }>;
  cursors: Map<string, string>;
  points: unknown[][];
  quarantines: unknown[][];
  cursorUpserts: Array<{ deviceId: string; originTime: Date; kind: 'push' | 'sweep' }>;
  runInserts: unknown[][];
  runUpdates: unknown[][];
  unlockCalled: boolean;
  released: number;
  seq: number;
  geofenceEvents: unknown[][];
}

function createState(overrides: Partial<FakeState> = {}): FakeState {
  return {
    locked: true,
    devices: [{ id: DEVICE_ID, imei: IMEI }],
    cursors: new Map(),
    points: [],
    quarantines: [],
    cursorUpserts: [],
    runInserts: [],
    runUpdates: [],
    unlockCalled: false,
    released: 0,
    seq: 0,
    geofenceEvents: [],
    ...overrides,
  };
}

/**
 * Escenario de geocerca del barrido: un viaje `asignado` y una unidad que el
 * estado previo deja dentro del corralón. El punto la saca y prueba el
 * arranque, que el `worker` pide por la costura interna después del commit.
 */
interface SweepGeofenceScenario {
  corralon: { id: string; lat: string; lng: string; radius_m: number };
  trip: {
    id: string;
    status: string;
    planned_departure_at: Date;
    planned_return_at?: Date | null;
    started_at: Date | null;
    operational_date: string;
  };
}

/** Doble de `Pool` en memoria por coincidencia de SQL, como las suites de E02. */
function createFakePool(
  state: FakeState,
  options: { unitId?: string | null; geofence?: SweepGeofenceScenario } = {},
) {
  const log: QueryRecord[] = [];
  const unitId = options.unitId === undefined ? UNIT_ID : options.unitId;

  const query = async <T = Record<string, unknown>>(
    sql: string,
    values: unknown[] = [],
  ): Promise<{ rows: T[]; rowCount: number | null }> => {
    const flat = sql.replace(/\s+/g, ' ').trim();
    log.push({ sql: flat, values });
    const done = (rows: unknown[], rowCount = rows.length) => ({
      rows: rows as T[],
      rowCount,
    });

    if (flat === 'BEGIN' || flat === 'COMMIT' || flat === 'ROLLBACK') return done([]);
    if (flat.startsWith('SELECT pg_advisory_unlock')) {
      state.unlockCalled = true;
      return done([{ pg_advisory_unlock: true }], 1);
    }
    if (flat.startsWith('SELECT pg_try_advisory_lock')) return done([{ locked: state.locked }], 1);
    if (flat.startsWith('INSERT INTO ingest_runs')) {
      state.runInserts.push(values);
      return done([{ id: 'run-1' }], 1);
    }
    if (flat.startsWith('UPDATE ingest_runs')) {
      state.runUpdates.push(values);
      return done([], 1);
    }
    if (flat.startsWith('SELECT id, imei FROM devices')) return done(state.devices);
    if (flat.includes('to_regclass')) return done([{ name: 'telemetry_points_2026_12' }], 1);
    if (flat.startsWith('SELECT last_origin_time FROM ingest_cursors')) {
      const cursor = state.cursors.get(String(values[0]));
      return done(cursor === undefined ? [] : [{ last_origin_time: new Date(cursor) }]);
    }
    if (flat.includes('FROM devices WHERE imei')) {
      const device = state.devices.find((row) => row.imei === String(values[0]));
      return done(device === undefined ? [] : [{ id: device.id, unit_id: unitId }]);
    }
    if (flat.includes('INSERT INTO telemetry_points')) {
      state.points.push(values);
      return done([{ id: `point-${state.points.length}` }], 1);
    }
    if (flat.includes('INSERT INTO telemetry_quarantine')) {
      state.quarantines.push(values);
      return done([{ id: `quarantine-${state.quarantines.length}` }], 1);
    }
    if (flat.startsWith('UPDATE devices')) return done([], 1);
    if (flat.startsWith('INSERT INTO ingest_cursors')) {
      state.cursorUpserts.push({
        deviceId: String(values[0]),
        originTime: values[1] as Date,
        // El barrido refresca `last_swept_at`; el push solo empuja la marca.
        kind: flat.includes('last_swept_at = now()') ? 'sweep' : 'push',
      });
      return done([], 1);
    }

    const geofence = options.geofence;
    if (geofence) {
      if (flat.startsWith('UPDATE telemetry_stream_seq')) {
        state.seq += 1;
        return done([{ last_seq: state.seq }], 1);
      }
      if (flat.startsWith('INSERT INTO unit_live_position')) {
        return done([{ unit_id: unitId }], 1);
      }
      if (
        flat.startsWith(
          'SELECT telemetry_corridor_width_m, telemetry_stop_radius_m, to_char(corralon_expected_arrival',
        )
      ) {
        return done(
          [
            {
              telemetry_corridor_width_m: 500,
              telemetry_stop_radius_m: 150,
              corralon_expected_arrival: '20:00',
              corralon_tolerance_minutes: 90,
              verdict_min_coverage: 0.8,
              verdict_reconciliation_hours: 72,
            },
          ],
          1,
        );
      }
      if (flat.startsWith('SELECT id, lat, lng, radius_m FROM geofences')) {
        return done([geofence.corralon], 1);
      }
      if (flat.startsWith('SELECT id, status, planned_departure_at, planned_return_at')) {
        return done([
          {
            ...geofence.trip,
            planned_return_at: geofence.trip.planned_return_at ?? null,
          },
        ], 1);
      }
      if (flat.startsWith('SELECT inside, since, evidence_count FROM unit_geofence_state')) {
        return done(
          [{ inside: true, since: new Date('2026-12-11T16:00:00.000Z'), evidence_count: 3 }],
          1,
        );
      }
      if (flat.startsWith('INSERT INTO unit_geofence_state')) return done([], 1);
      if (flat.startsWith('INSERT INTO geofence_events')) {
        state.geofenceEvents.push(values);
        return done([], 1);
      }
      if (flat.startsWith('SELECT version, geometry FROM trip_planned_routes')) {
        return done([], 1);
      }
      if (flat.startsWith('SELECT geofence_key FROM unit_geofence_state')) {
        return done([], 1);
      }
      // Recálculo del veredicto tras un punto aceptado: ningún viaje cerrado de
      // la unidad contiene la hora del punto en este escenario.
      if (flat.startsWith('SELECT t.id FROM trips t LEFT JOIN trip_verdicts')) {
        return done([], 0);
      }
    }

    return done([]);
  };

  const client: SweepClient = {
    query,
    release() {
      state.released += 1;
    },
  };

  return { connect: async () => client, log };
}

function createTraccar(
  options: {
    devices?: Array<{ id: number; uniqueId: string }>;
    positions?: TraccarPositionDto[];
    failWith?: Error;
    failPositionsFor?: number;
    onPositions?: () => void;
  } = {},
) {
  const calls: Array<{ deviceId: number; from: Date; to: Date }> = [];
  const client: TraccarClient = {
    async listDevices() {
      if (options.failWith) throw options.failWith;
      return options.devices ?? [{ id: 42, uniqueId: IMEI }];
    },
    async createDevice() {
      if (options.failWith) throw options.failWith;
    },
    async listPositions(params) {
      calls.push(params);
      if (options.failWith) throw options.failWith;
      if (options.failPositionsFor === params.deviceId) {
        throw new Error(`Traccar respondió 500 en /api/positions?deviceId=${params.deviceId}`);
      }
      options.onPositions?.();
      return options.positions ?? [];
    },
  };
  return { client, calls };
}

function position(fixTime: string, latitude = 21.1219): TraccarPositionDto {
  return {
    id: 918273,
    deviceId: 42,
    fixTime,
    latitude,
    longitude: -101.6824,
    speed: 24.7,
    course: 187.5,
    valid: true,
    attributes: { ignition: true },
  };
}

describe('runSweepOnce — ventana y cursor (E05-REQ-11, E05-REQ-12)', () => {
  it('asks from twenty-four hours back when the device has no cursor', async () => {
    const state = createState();
    const pool = createFakePool(state);
    const traccar = createTraccar({ positions: [position('2026-12-11T17:00:00.000Z')] });

    const result = await runSweepOnce({ pool, traccar: traccar.client, now: () => NOW });

    expect(result.error).toBeNull();
    expect(result.skipped).toBe(false);
    expect(traccar.calls).toHaveLength(1);
    expect(traccar.calls[0]!.from.toISOString()).toBe('2026-12-10T18:00:00.000Z');
    expect(traccar.calls[0]!.to.toISOString()).toBe(NOW.toISOString());
    expect(traccar.calls[0]!.deviceId).toBe(42);
  });

  it('asks from ten minutes before the stored cursor', async () => {
    const state = createState({ cursors: new Map([[DEVICE_ID, '2026-12-11T17:30:00.000Z']]) });
    const pool = createFakePool(state);
    const traccar = createTraccar({ positions: [] });

    await runSweepOnce({ pool, traccar: traccar.client, now: () => NOW });

    expect(traccar.calls[0]!.from.toISOString()).toBe('2026-12-11T17:20:00.000Z');
  });

  it('advances the cursor to the newest confirmed origin time', async () => {
    const state = createState();
    const pool = createFakePool(state);
    const traccar = createTraccar({
      positions: [
        position('2026-12-11T17:00:00.000Z'),
        position('2026-12-11T17:05:00.000Z'),
        position('2026-12-11T16:59:00.000Z'),
      ],
    });

    const result = await runSweepOnce({ pool, traccar: traccar.client, now: () => NOW });

    expect(result.accepted).toBe(3);
    expect(result.duplicated).toBe(0);
    expect(result.devices).toBe(1);
    // El normalizador empuja el cursor con cada punto confirmado y el barrido lo
    // remata una vez por equipo, con el máximo, después de confirmarlos todos.
    const sweepUpserts = state.cursorUpserts.filter((call) => call.kind === 'sweep');
    expect(sweepUpserts).toHaveLength(1);
    expect(sweepUpserts[0]!.originTime.toISOString()).toBe('2026-12-11T17:05:00.000Z');
    expect(state.cursorUpserts.at(-1)!.originTime.toISOString()).toBe(
      '2026-12-11T17:05:00.000Z',
    );

    const runUpdate = state.runUpdates[0]!;
    expect(runUpdate[0]).toBe('run-1');
    // La corrida que confirma termina con `error` nulo.
    expect(runUpdate[6]).toBeNull();
    expect(runUpdate[2]).toBe(1); // devices
    expect(runUpdate[3]).toBe(3); // accepted
    expect(state.unlockCalled).toBe(true);
    expect(state.released).toBe(1);
  });

  it('stops on a Traccar error, writes it to ingest_runs and leaves the cursor alone', async () => {
    const state = createState({ cursors: new Map([[DEVICE_ID, '2026-12-11T17:30:00.000Z']]) });
    const pool = createFakePool(state);
    const traccar = createTraccar({ failWith: new Error('Traccar respondió 500 en /api/positions') });

    const result = await runSweepOnce({ pool, traccar: traccar.client, now: () => NOW });

    expect(result.error).toContain('Traccar respondió 500');
    expect(state.cursorUpserts).toHaveLength(0);
    expect(state.runUpdates).toHaveLength(1);
    expect(state.runUpdates[0]![6]).toContain('Traccar respondió 500');
    expect(state.runInserts).toHaveLength(1);
    expect(state.unlockCalled).toBe(true);
    expect(state.released).toBe(1);
  });

  it('skips the whole run when another process holds the advisory lock', async () => {
    const state = createState({ locked: false });
    const pool = createFakePool(state);
    const traccar = createTraccar();

    const result = await runSweepOnce({ pool, traccar: traccar.client, now: () => NOW });

    expect(result).toMatchObject({ skipped: true, runId: null, error: null, devices: 0 });
    expect(state.runInserts).toHaveLength(0);
    expect(state.cursorUpserts).toHaveLength(0);
    expect(state.unlockCalled).toBe(false);
    expect(state.released).toBe(1);
    expect(pool.log.some((call) => call.values.includes(SWEEP_ADVISORY_LOCK_KEY))).toBe(true);
  });
});

describe('runSweepOnce — equipos (E05-REQ-04)', () => {
  it('isolates a failing device and keeps sweeping the next ones (E05-REQ-12)', async () => {
    const secondImei = '356938035643810';
    const secondDeviceId = '0193a5d0-0000-7000-8000-000000000009';
    const state = createState({
      devices: [
        { id: DEVICE_ID, imei: IMEI },
        { id: secondDeviceId, imei: secondImei },
      ],
    });
    const pool = createFakePool(state);
    const traccar = createTraccar({
      devices: [
        { id: 42, uniqueId: IMEI },
        { id: 43, uniqueId: secondImei },
      ],
      positions: [position('2026-12-11T17:00:00.000Z')],
      failPositionsFor: 42,
    });

    const result = await runSweepOnce({ pool, traccar: traccar.client, now: () => NOW });

    // La corrida no se aborta: cierra con el error escrito y el conteo completo.
    expect(result.skipped).toBe(false);
    expect(result.error).toContain('Traccar respondió 500');
    expect(result.devices).toBe(2);
    expect(result.accepted).toBe(1);

    // El equipo que falló no avanza su cursor; el siguiente sí barrió.
    expect(state.cursorUpserts.filter((call) => call.deviceId === DEVICE_ID)).toHaveLength(0);
    expect(
      state.cursorUpserts.filter((call) => call.deviceId === secondDeviceId).length,
    ).toBeGreaterThan(0);
    expect(traccar.calls.map((call) => call.deviceId)).toEqual([42, 43]);

    // `ingest_runs` guarda la corrida terminada con su error.
    expect(state.runUpdates).toHaveLength(1);
    expect(state.runUpdates[0]![6]).toContain('Traccar respondió 500');
    expect(state.runUpdates[0]![6]).toContain(IMEI);
    expect(state.runUpdates[0]![2]).toBe(2); // devices
  });

  it('does not ask Traccar for a device Geokontrol knows but Traccar does not', async () => {
    const state = createState();
    const pool = createFakePool(state);
    const traccar = createTraccar({ devices: [{ id: 7, uniqueId: '999999999999999' }] });

    const result = await runSweepOnce({ pool, traccar: traccar.client, now: () => NOW });

    expect(traccar.calls).toHaveLength(0);
    expect(state.cursorUpserts).toHaveLength(0);
    expect(result.devices).toBe(1);
    expect(result.accepted).toBe(0);
  });

  it('quarantines the points of a device whose unit is still null', async () => {
    const state = createState();
    // El equipo existe pero sin unidad asignada: el normalizador lo cuarentena.
    const pool = createFakePool(state, { unitId: null });
    const traccar = createTraccar({ positions: [position('2026-12-11T17:00:00.000Z')] });

    const result = await runSweepOnce({ pool, traccar: traccar.client, now: () => NOW });

    expect(result.quarantined).toBe(1);
    expect(result.accepted).toBe(0);
    expect(state.quarantines).toHaveLength(1);
    // El cursor avanza igual: el sobre ya está guardado en cuarentena y no hay
    // que volver a guardarlo cada cinco minutos.
    expect(state.cursorUpserts).toHaveLength(1);
  });
});

describe('runSweepOnce — arranque desde el barrido (E05-REQ-38, INV-3)', () => {
  const TRIP_ID = '0193a5d0-0000-7000-8000-0000000000d1';

  function scenario(): SweepGeofenceScenario {
    return {
      corralon: {
        id: '0193a5d0-0000-7000-8000-0000000000d2',
        lat: '20.000000',
        lng: '-100.000000',
        radius_m: 200,
      },
      trip: {
        id: TRIP_ID,
        status: 'asignado',
        planned_departure_at: new Date('2026-12-11T17:30:00.000Z'),
        started_at: null,
        operational_date: '2026-12-11',
      },
    };
  }

  it('notifies the start of the trip after the point commits', async () => {
    const state = createState();
    const pool = createFakePool(state, { geofence: scenario() });
    const traccar = createTraccar({ positions: [position('2026-12-11T17:00:00.000Z')] });
    const signals: Array<{ unitId: string; occurredAt: Date }> = [];

    const result = await runSweepOnce({
      pool,
      traccar: traccar.client,
      now: () => NOW,
      appTimezone: 'America/Mexico_City',
      onStartTrip: async (signal) => {
        signals.push(signal);
      },
    });

    expect(result.error).toBeNull();
    expect(result.accepted).toBe(1);
    expect(signals).toHaveLength(1);
    expect(signals[0]!.unitId).toBe(UNIT_ID);
    expect(signals[0]!.occurredAt.toISOString()).toBe('2026-12-11T17:00:00.000Z');
    // La evidencia de la salida se escribió en la transacción del punto.
    expect(state.geofenceEvents).toHaveLength(1);
  });

  it('keeps the point when the internal call fails', async () => {
    const state = createState();
    const pool = createFakePool(state, { geofence: scenario() });
    const traccar = createTraccar({ positions: [position('2026-12-11T17:00:00.000Z')] });
    const logged: Array<Record<string, unknown>> = [];

    const result = await runSweepOnce({
      pool,
      traccar: traccar.client,
      now: () => NOW,
      appTimezone: 'America/Mexico_City',
      log: (event) => logged.push(event),
      onStartTrip: async () => {
        throw new Error('start-by-unit respondió 401');
      },
    });

    expect(result.error).toBeNull();
    expect(result.accepted).toBe(1);
    expect(result.quarantined).toBe(0);
    expect(state.points).toHaveLength(1);
    expect(state.runUpdates[0]![6]).toBeNull();
    expect(logged.some((event) => event.event === 'telemetry_sweep_start_trip_failed')).toBe(true);
  });
});
