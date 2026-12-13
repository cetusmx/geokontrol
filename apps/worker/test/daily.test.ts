import { describe, expect, it } from 'vitest';
import {
  DAILY_ADVISORY_LOCK_KEY,
  runCorralonCheck,
  runPendingStartCheck,
} from '../src/daily.js';

/**
 * Aviso nocturno de corralón (`E05-REQ-33`, `KR-3.2`) y recuperación de
 * arranques perdidos (`E05-REQ-38`).
 *
 * El doble imita las dos reglas que hacen idempotente el chequeo: el índice
 * único de alertas activas y el advisory lock. La sentencia real se verifica en
 * la suite de PostgreSQL.
 */

const TZ = 'America/Mexico_City';
const NOW = new Date('2026-12-11T22:00:00.000Z'); // 16:00 local
const DEADLINE = new Date('2026-12-11T21:30:00.000Z'); // 15:30 local
const CORRALON = '01960000-0000-7000-8000-0000000000c1';

interface UnitRow {
  id: string;
  code: string;
}

interface FakeOptions {
  locked?: boolean;
  configured?: boolean;
  expected?: string;
  tolerance?: number;
  units?: UnitRow[];
  /** Unidades con salida o entrada registrada ese día en la base. */
  withEntry?: string[];
  /** Unidades que ya tienen su alerta del día en cualquier estado. */
  withAlert?: string[];
  /** Unidades con la estancia del corralón confirmada: entrada escrita y dentro. */
  withConfirmedStay?: string[];
  /** Unidades dentro del corralón con dos puntos y sin la entrada escrita. */
  withUnconfirmedStay?: string[];
  now?: Date;
}

const UNIT_A = '01960000-0000-7000-8000-0000000000a1';
const UNIT_B = '01960000-0000-7000-8000-0000000000b1';

function createFake(options: FakeOptions = {}) {
  const state = {
    locked: options.locked ?? true,
    configured: options.configured ?? true,
    expected: options.expected ?? '15:00',
    tolerance: options.tolerance ?? 30,
    units: options.units ?? [
      { id: UNIT_A, code: 'M-01' },
      { id: UNIT_B, code: 'M-02' },
    ],
    withEntry: new Set(options.withEntry ?? []),
    withAlert: new Set(options.withAlert ?? []),
    // Estancias dentro del corralón. La confirmada ya tiene su `entrada` con la
    // hora de la estancia; la otra tiene los dos puntos pero no la evidencia,
    // porque el ingestor también exige cinco minutos de permanencia.
    stays: [
      ...[...(options.withConfirmedStay ?? [])].map((unitId) => ({
        unitId,
        key: `corralon:${CORRALON}`,
        since: new Date('2026-12-11T18:00:00.000Z'),
        entrada: new Date('2026-12-11T18:05:00.000Z'),
      })),
      ...[...(options.withUnconfirmedStay ?? [])].map((unitId) => ({
        unitId,
        key: `corralon:${CORRALON}`,
        since: new Date('2026-12-11T18:00:00.000Z'),
        entrada: null,
      })),
    ],
    deadline: DEADLINE,
    seq: 0,
    alerts: [] as Array<{ unit_id: string; dedupe_key: string; origin_time: Date; type: string }>,
    unlockCalled: false,
    released: 0,
    queries: [] as string[],
  };

  const query = async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<{ rows: T[]; rowCount: number | null }> => {
    const flat = sql.replace(/\s+/g, ' ').trim();
    state.queries.push(flat);
    const done = (rows: unknown[]) => ({ rows: rows as T[], rowCount: rows.length });

    if (flat === 'BEGIN' || flat === 'COMMIT' || flat === 'ROLLBACK') return done([]);
    if (flat.startsWith('SELECT pg_try_advisory_lock')) {
      expect(params[0]).toBe(DAILY_ADVISORY_LOCK_KEY);
      return done([{ locked: state.locked }]);
    }
    if (flat.startsWith('SELECT pg_advisory_unlock')) {
      state.unlockCalled = true;
      return done([{ pg_advisory_unlock: true }]);
    }
    if (flat.startsWith('SELECT EXISTS (')) {
      return done([
        {
          configured: state.configured,
          corralon_id: state.configured ? CORRALON : null,
          expected: state.expected,
          tolerance: state.tolerance,
        },
      ]);
    }
    if (flat.startsWith('SELECT (($1::date + $2::time)')) {
      return done([{ deadline: state.deadline }]);
    }
    if (flat.startsWith('SELECT u.id, u.code FROM units u')) {
      // La consulta excluye a quien ya tiene su entrada o su alerta del día y a
      // quien sigue dentro del corralón con su `entrada` de la estancia.
      expect(flat).toContain("s.geofence_key = 'corralon:' || $3::text");
      expect(flat).toContain("e.event = 'entrada'");
      expect(flat).toContain('e.origin_time >= s.since');
      expect(params[2]).toBe(CORRALON);
      return done(
        state.units.filter(
          (unit) =>
            !state.withEntry.has(unit.id) &&
            !state.withAlert.has(unit.id) &&
            !state.stays.some(
              (stay) => stay.unitId === unit.id && stay.entrada !== null,
            ),
        ),
      );
    }
    if (flat.startsWith('UPDATE telemetry_stream_seq')) {
      state.seq += 1;
      return done([{ last_seq: state.seq }]);
    }
    if (flat.startsWith("SELECT id FROM alerts WHERE status = 'activa'")) {
      const dedupeKey = String(params[0]);
      return done(
        state.alerts.filter((row) => row.dedupe_key === dedupeKey).map((row) => ({ id: 'activa' })),
      );
    }
    if (flat.startsWith('INSERT INTO alerts')) {
      const dedupeKey = String(params[5]);
      if (state.alerts.some((row) => row.dedupe_key === dedupeKey)) return done([]);
      const row = {
        unit_id: String(params[1]),
        dedupe_key: dedupeKey,
        origin_time: new Date(String(params[4])),
        type: String(params[0]),
      };
      state.alerts.push(row);
      return done([{ id: `alert-${state.alerts.length}` }]);
    }

    throw new Error(`Unhandled daily query: ${flat}`);
  };

  const client = {
    query,
    release() {
      state.released += 1;
    },
  };

  return Object.assign(state, { pool: { connect: async () => client } });
}

describe('runCorralonCheck — aviso de corralón fuera de hora (E05-REQ-33, KR-3.2)', () => {
  it('opens one alert per active unit without an entry once the deadline passed', async () => {
    const fake = createFake();

    const result = await runCorralonCheck({ pool: fake.pool, appTimezone: TZ, now: NOW });

    expect(result.skipped).toBe(false);
    expect(result.corralonConfigured).toBe(true);
    expect(result.missing).toBe(2);
    expect(result.opened).toBe(2);
    expect(fake.alerts).toHaveLength(2);
    expect(fake.alerts[0]!.type).toBe('corralon_fuera_de_hora');
    expect(fake.alerts[0]!.dedupe_key).toBe(`corralon:${UNIT_A}:2026-12-11`);
    expect(fake.alerts[0]!.origin_time.toISOString()).toBe(DEADLINE.toISOString());
    expect(fake.unlockCalled).toBe(true);
    expect(fake.released).toBe(1);
  });

  it('is idempotent: a second hourly run opens nothing new', async () => {
    const fake = createFake();

    await runCorralonCheck({ pool: fake.pool, appTimezone: TZ, now: NOW });
    const second = await runCorralonCheck({ pool: fake.pool, appTimezone: TZ, now: NOW });

    expect(second.opened).toBe(0);
    expect(fake.alerts).toHaveLength(2);
  });

  it('does not reopen the day alert of a unit whose alert was already decided or resolved', async () => {
    // La alerta existe en cualquier estado: es «una por unidad y día», no una
    // por ejecución del chequeo (E05-REQ-33).
    const fake = createFake({ withAlert: [UNIT_A] });

    const result = await runCorralonCheck({ pool: fake.pool, appTimezone: TZ, now: NOW });

    expect(result.missing).toBe(1);
    expect(fake.alerts.map((row) => row.unit_id)).toEqual([UNIT_B]);
  });

  it('excludes a unit whose stay in the corralón is confirmed because the entry is written once per stay', async () => {
    const fake = createFake({ withConfirmedStay: [UNIT_A] });

    const result = await runCorralonCheck({ pool: fake.pool, appTimezone: TZ, now: NOW });

    expect(result.missing).toBe(1);
    expect(fake.alerts.map((row) => row.unit_id)).toEqual([UNIT_B]);
  });

  it('does not silence the night warning without the entry event of the stay (E05-REQ-33)', async () => {
    // Estar dentro no basta: la entrada se escribe al cumplir los dos puntos y
    // cinco minutos, así que sin esa evidencia la noche no está registrada.
    const fake = createFake({ withUnconfirmedStay: [UNIT_A] });

    const result = await runCorralonCheck({ pool: fake.pool, appTimezone: TZ, now: NOW });

    expect(result.missing).toBe(2);
    expect(fake.alerts.map((row) => row.unit_id)).toEqual([UNIT_A, UNIT_B]);
  });

  it('resolves the day alert of a unit that did enter the corralón (not listed as missing)', async () => {
    const fake = createFake({ withEntry: [UNIT_A] });

    const result = await runCorralonCheck({ pool: fake.pool, appTimezone: TZ, now: NOW });

    expect(result.missing).toBe(1);
    expect(fake.alerts.map((row) => row.unit_id)).toEqual([UNIT_B]);
  });

  it('does nothing before the expected arrival plus tolerance', async () => {
    const fake = createFake();

    const result = await runCorralonCheck({
      pool: fake.pool,
      appTimezone: TZ,
      now: new Date('2026-12-11T20:00:00.000Z'), // 14:00 local, antes de 15:30
    });

    expect(result.tooEarly).toBe(true);
    expect(result.opened).toBe(0);
    expect(fake.alerts).toHaveLength(0);
  });

  it('does not evaluate or invent the corralón when it is not configured (E05-REQ-39)', async () => {
    const fake = createFake({ configured: false });

    const result = await runCorralonCheck({ pool: fake.pool, appTimezone: TZ, now: NOW });

    expect(result.corralonConfigured).toBe(false);
    expect(result.opened).toBe(0);
    expect(fake.alerts).toHaveLength(0);
    expect(fake.queries.some((sql) => sql.startsWith('SELECT u.id, u.code'))).toBe(false);
  });

  it('skips when another process holds the advisory lock', async () => {
    const fake = createFake({ locked: false });

    const result = await runCorralonCheck({ pool: fake.pool, appTimezone: TZ, now: NOW });

    expect(result.skipped).toBe(true);
    expect(fake.alerts).toHaveLength(0);
    expect(fake.unlockCalled).toBe(false);
    expect(fake.released).toBe(1);
  });
});

interface PendingRow {
  trip_id: string;
  unit_id: string;
  origin_time: Date;
}

const TRIP_A = '01960000-0000-7000-8000-0000000000d1';
const TRIP_B = '01960000-0000-7000-8000-0000000000d2';

function createPendingFake(rows: PendingRow[]) {
  const state = {
    rows: [...rows],
    queries: [] as Array<{ sql: string; params: unknown[] }>,
    notified: [] as Array<{ unitId: string; occurredAt: Date }>,
    failing: new Set<string>(),
    notStarting: new Set<string>(),
  };

  const pool = {
    query: async <T = Record<string, unknown>>(
      sql: string,
      params: unknown[] = [],
    ): Promise<{ rows: T[]; rowCount: number | null }> => {
      const flat = sql.replace(/\s+/g, ' ').trim();
      state.queries.push({ sql: flat, params });
      if (flat.startsWith('SELECT t.id AS trip_id')) {
        return { rows: state.rows as T[], rowCount: state.rows.length };
      }
      throw new Error(`Unhandled pending start query: ${flat}`);
    },
  };

  const notifier = async (signal: {
    unitId: string;
    occurredAt: Date;
  }): Promise<{ started: boolean }> => {
    if (state.failing.has(signal.unitId)) throw new Error('api caída');
    state.notified.push(signal);
    // Un 2xx con `started: false` es una llamada correcta que no arrancó nada.
    return { started: !state.notStarting.has(signal.unitId) };
  };

  return Object.assign(state, { pool, notifier });
}

describe('runPendingStartCheck — recuperación del arranque perdido (E05-REQ-38)', () => {
  it('requests the start of an assigned trip whose corralón exit was recorded for that trip today', async () => {
    const exit = new Date('2026-12-11T20:40:00.000Z');
    const fake = createPendingFake([{ trip_id: TRIP_A, unit_id: UNIT_A, origin_time: exit }]);

    const result = await runPendingStartCheck({
      pool: fake.pool,
      appTimezone: TZ,
      notifier: fake.notifier,
      now: NOW,
    });

    expect(result).toEqual({ candidates: 1, started: 1, skipped: 0, failed: 0 });
    expect(fake.notified).toEqual([{ unitId: UNIT_A, occurredAt: exit }]);

    // La evidencia se correlaciona por viaje, no por unidad, y la ventana de la
    // compuerta y la fecha operativa se filtran en la base: el trabajo no
    // reimplementa la regla de E02 (AD-26).
    const [query] = fake.queries;
    expect(query!.sql).toContain('g.trip_id = t.id');
    expect(query!.sql).toContain("t.status = 'asignado'");
    expect(query!.sql).toContain('t.started_at IS NULL');
    expect(query!.sql).toContain('t.operational_date = $1::date');
    expect(query!.sql).toContain("g.event = 'salida'");
    expect(query!.sql).toContain("interval '1 minute'");
    // Hoy en la zona de la instalación, no la fecha del servidor.
    expect(query!.params[0]).toBe('2026-12-11');
    expect(query!.params[1]).toEqual(NOW);
  });

  it('counts only the starts E02 confirmed and logs a 2xx that started nothing', async () => {
    const exit = new Date('2026-12-11T20:40:00.000Z');
    const fake = createPendingFake([
      { trip_id: TRIP_A, unit_id: UNIT_A, origin_time: exit },
      { trip_id: TRIP_B, unit_id: UNIT_B, origin_time: exit },
    ]);
    fake.notStarting.add(UNIT_B);
    const events: Array<Record<string, unknown>> = [];

    const result = await runPendingStartCheck({
      pool: fake.pool,
      appTimezone: TZ,
      notifier: fake.notifier,
      now: NOW,
      log: (event) => events.push(event),
    });

    expect(result).toEqual({ candidates: 2, started: 1, skipped: 1, failed: 0 });
    const skipped = events.find((event) => event.event === 'telemetry_pending_start_skipped');
    expect(skipped).toMatchObject({ tripId: TRIP_B, unitId: UNIT_B });
  });

  it('keeps going when one call fails and reports it for the next hour', async () => {
    const exit = new Date('2026-12-11T20:40:00.000Z');
    const fake = createPendingFake([
      { trip_id: TRIP_A, unit_id: UNIT_A, origin_time: exit },
      { trip_id: TRIP_B, unit_id: UNIT_B, origin_time: exit },
    ]);
    fake.failing.add(UNIT_A);
    const events: Array<Record<string, unknown>> = [];

    const result = await runPendingStartCheck({
      pool: fake.pool,
      appTimezone: TZ,
      notifier: fake.notifier,
      now: NOW,
      log: (event) => events.push(event),
    });

    expect(result).toEqual({ candidates: 2, started: 1, skipped: 0, failed: 1 });
    expect(fake.notified.map((call) => call.unitId)).toEqual([UNIT_B]);
    expect(events.some((event) => event.event === 'telemetry_pending_start_failed')).toBe(true);
  });

  it('does nothing when no trip is waiting for its start', async () => {
    const fake = createPendingFake([]);

    const result = await runPendingStartCheck({
      pool: fake.pool,
      appTimezone: TZ,
      notifier: fake.notifier,
      now: NOW,
    });

    expect(result).toEqual({ candidates: 0, started: 0, skipped: 0, failed: 0 });
    expect(fake.notified).toHaveLength(0);
  });
});
