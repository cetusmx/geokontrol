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
    ...overrides,
  };
}

/** Doble de `Pool` en memoria por coincidencia de SQL, como las suites de E02. */
function createFakePool(state: FakeState, options: { unitId?: string | null } = {}) {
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
      // La corrida abandonada se cierra antes de abrir la nueva; no es parte
      // del conteo de la corrida que se está probando.
      if (!flat.includes('run_abandoned')) state.runUpdates.push(values);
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
      return done([], 1);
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

  it('closes runs left open by a crash before opening the new one', async () => {
    const state = createState({ devices: [{ id: DEVICE_ID, imei: IMEI }] });
    const pool = createFakePool(state);
    const traccar = createTraccar({ devices: [{ id: 42, uniqueId: IMEI }] });

    await runSweepOnce({ pool, traccar: traccar.client, now: () => NOW });

    const abandoned = pool.log.find((call) => call.sql.includes('run_abandoned'));
    expect(abandoned).toBeDefined();
    expect(abandoned!.sql).toContain("interval '30 minutes'");
    expect(state.runUpdates).toHaveLength(1);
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
