import { describe, expect, it } from 'vitest';
import {
  DAILY_ADVISORY_LOCK_KEY,
  MUTE_START_ADVISORY_LOCK_KEY,
  PENDING_START_ADVISORY_LOCK_KEY,
  runCorralonCheck,
  runMuteStartCheck,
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
  /** Unidades con el corralón vigente `inside` (con o sin permanencia confirmada). */
  insideCorralon?: string[];
  /** Unidades dentro de un corralón viejo: no cuentan para la noche de hoy. */
  insideOldCorralon?: string[];
  now?: Date;
}

const UNIT_A = '01960000-0000-7000-8000-0000000000a1';
const UNIT_B = '01960000-0000-7000-8000-0000000000b1';
const OLD_CORRALON = '01960000-0000-7000-8000-0000000000c9';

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
    // Estado de trabajo del corralón. La unidad `inside` del corralón vigente
    // no está perdida, tenga o no la `entrada` de la permanencia: esa evidencia
    // decide `KR-3.2`, no el aviso. La llave vieja no silencia la noche.
    stays: [
      ...[...(options.insideCorralon ?? [])].map((unitId) => ({
        unitId,
        key: `corralon:${CORRALON}`,
      })),
      ...[...(options.insideOldCorralon ?? [])].map((unitId) => ({
        unitId,
        key: `corralon:${OLD_CORRALON}`,
      })),
    ],
    deadline: DEADLINE,
    seq: 0,
    alerts: [] as Array<{
      unit_id: string;
      dedupe_key: string;
      origin_time: Date;
      type: string;
      detail: Record<string, unknown>;
    }>,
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
        },
      ]);
    }
    if (
      flat.startsWith(
        'SELECT telemetry_corridor_width_m, telemetry_stop_radius_m, to_char(corralon_expected_arrival',
      )
    ) {
      return done([
        {
          telemetry_corridor_width_m: 500,
          telemetry_stop_radius_m: 150,
          corralon_expected_arrival: state.expected,
          corralon_tolerance_minutes: state.tolerance,
          verdict_min_coverage: 0.8,
          verdict_reconciliation_hours: 72,
        },
      ]);
    }
    if (flat.startsWith('SELECT (($1::date + $2::time)')) {
      return done([{ deadline: state.deadline }]);
    }
    if (flat.startsWith('SELECT u.id, u.code FROM units u')) {
      // La consulta excluye a quien ya tiene su entrada o su alerta del día y a
      // quien sigue dentro del corralón vigente: dentro no está perdido.
      expect(flat).toContain("s.geofence_key = 'corralon:' || $3::text");
      expect(flat).toContain('s.inside');
      expect(flat).not.toContain('e.origin_time >= s.since');
      expect(params[2]).toBe(CORRALON);
      return done(
        state.units.filter(
          (unit) =>
            !state.withEntry.has(unit.id) &&
            !state.withAlert.has(unit.id) &&
            !state.stays.some(
              (stay) => stay.unitId === unit.id && stay.key === `corralon:${CORRALON}`,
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
        detail: JSON.parse(String(params[6])) as Record<string, unknown>,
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
    expect(fake.alerts[0]!.detail).toMatchObject({
      expectedArrival: '15:00:00',
      toleranceMinutes: 30,
    });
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

  it('excludes a unit that is inside the current corralón, with or without a confirmed dwell (E05-REQ-33)', async () => {
    // Una unidad dentro del corralón no está perdida. La permanencia confirmada
    // —dos puntos y cinco minutos— decide la evidencia de `KR-3.2`, no este
    // aviso, así que el estado `inside` del corralón vigente basta para excluir.
    const fake = createFake({ insideCorralon: [UNIT_A] });

    const result = await runCorralonCheck({ pool: fake.pool, appTimezone: TZ, now: NOW });

    expect(result.missing).toBe(1);
    expect(fake.alerts.map((row) => row.unit_id)).toEqual([UNIT_B]);
  });

  it('does not let an old corralón key silence the night (E05-REQ-33)', async () => {
    // La llave es la del corralón vigente: un id viejo o recreado no cuenta
    // como «dentro» de la noche que se está evaluando.
    const fake = createFake({ insideOldCorralon: [UNIT_A] });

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
    /** El advisory lock está tomado por otra corrida. */
    held: false,
    lockCalls: 0,
  };

  const client = {
    query: async <T = Record<string, unknown>>(
      sql: string,
      params: unknown[] = [],
    ): Promise<{ rows: T[]; rowCount: number | null }> => {
      const flat = sql.replace(/\s+/g, ' ').trim();
      if (flat.startsWith('SELECT pg_try_advisory_lock')) {
        expect(params[0]).toBe(PENDING_START_ADVISORY_LOCK_KEY);
        state.lockCalls += 1;
        if (state.held) return { rows: [{ locked: false }] as T[], rowCount: 1 };
        state.held = true;
        return { rows: [{ locked: true }] as T[], rowCount: 1 };
      }
      if (flat.startsWith('SELECT pg_advisory_unlock')) {
        expect(params[0]).toBe(PENDING_START_ADVISORY_LOCK_KEY);
        state.held = false;
        return { rows: [{ pg_advisory_unlock: true }] as T[], rowCount: 1 };
      }
      state.queries.push({ sql: flat, params });
      if (flat.startsWith('SELECT t.id AS trip_id')) {
        return { rows: state.rows as T[], rowCount: state.rows.length };
      }
      throw new Error(`Unhandled pending start query: ${flat}`);
    },
    release() {
      // sin recursos que liberar en el doble
    },
  };

  const pool = { connect: async () => client };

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
  it('requests the start of an assigned trip whose corralón exit was recorded for that trip', async () => {
    const exit = new Date('2026-12-11T20:40:00.000Z');
    const fake = createPendingFake([{ trip_id: TRIP_A, unit_id: UNIT_A, origin_time: exit }]);

    const result = await runPendingStartCheck({
      pool: fake.pool,
      appTimezone: TZ,
      notifier: fake.notifier,
      now: NOW,
    });

    expect(result).toEqual({
      skipped: false,
      candidates: 1,
      started: 1,
      skippedTrips: 0,
      failed: 0,
    });
    expect(fake.notified).toEqual([{ unitId: UNIT_A, occurredAt: exit }]);

    // La evidencia se correlaciona por viaje, no por unidad; la compuerta y la
    // fecha operativa —la del hecho— se filtran en la base: el trabajo no
    // reimplementa la regla de E02 (AD-26).
    const [query] = fake.queries;
    expect(query!.sql).toContain('g.trip_id = t.id');
    expect(query!.sql).toContain("t.status = 'asignado'");
    expect(query!.sql).toContain('t.started_at IS NULL');
    expect(query!.sql).toContain('t.operational_date = (e.origin_time AT TIME ZONE $1)::date');
    expect(query!.sql).toContain("g.event = 'salida'");
    expect(query!.sql).toContain("interval '1 minute'");
    expect(query!.sql).toContain("interval '1 hour'");
    // La zona de la instalación, no la fecha del servidor.
    expect(query!.params[0]).toBe(TZ);
    expect(query!.params[1]).toEqual(NOW);
  });

  it('recovers a midnight exit with the operational date of the fact, not of the clock (E05-REQ-38)', async () => {
    // Salida a las 23:58 del 11 y chequeo a las 00:05 del 12: la fecha que manda
    // es la de `origin_time`, y la hora con la que se pide el arranque también.
    const exit = new Date('2026-12-12T05:58:00.000Z'); // 23:58 local del 11
    const afterMidnight = new Date('2026-12-12T06:05:00.000Z'); // 00:05 local del 12
    const fake = createPendingFake([{ trip_id: TRIP_A, unit_id: UNIT_A, origin_time: exit }]);

    const result = await runPendingStartCheck({
      pool: fake.pool,
      appTimezone: TZ,
      notifier: fake.notifier,
      now: afterMidnight,
    });

    expect(result.started).toBe(1);
    expect(fake.notified).toEqual([{ unitId: UNIT_A, occurredAt: exit }]);
    // La ventana mira el hecho: hay un tope de un día sobre `origin_time` y la
    // fecha operativa sale de él, no de `now`.
    const [query] = fake.queries;
    expect(query!.sql).toContain('t.operational_date = (e.origin_time AT TIME ZONE $1)::date');
    expect(query!.sql).not.toContain('t.operational_date = $1::date');
    expect(query!.params[1]).toEqual(afterMidnight);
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

    expect(result).toEqual({
      skipped: false,
      candidates: 2,
      started: 1,
      skippedTrips: 1,
      failed: 0,
    });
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

    expect(result).toEqual({
      skipped: false,
      candidates: 2,
      started: 1,
      skippedTrips: 0,
      failed: 1,
    });
    expect(fake.notified.map((call) => call.unitId)).toEqual([UNIT_B]);
    expect(events.some((event) => event.event === 'telemetry_pending_start_failed')).toBe(true);
  });

  it('runs one recovery at a time: a second run under the lock notifies nothing (E05-REQ-38)', async () => {
    const exit = new Date('2026-12-11T20:40:00.000Z');
    const fake = createPendingFake([{ trip_id: TRIP_A, unit_id: UNIT_A, origin_time: exit }]);
    const events: Array<Record<string, unknown>> = [];

    const [first, second] = await Promise.all([
      runPendingStartCheck({
        pool: fake.pool,
        appTimezone: TZ,
        notifier: fake.notifier,
        now: NOW,
        log: (event) => events.push(event),
      }),
      runPendingStartCheck({
        pool: fake.pool,
        appTimezone: TZ,
        notifier: fake.notifier,
        now: NOW,
        log: (event) => events.push(event),
      }),
    ]);

    const runs = [first, second];
    expect(runs.filter((run) => run.skipped)).toHaveLength(1);
    expect(runs.find((run) => !run.skipped)?.started).toBe(1);
    // Una sola notificación: dos corridas simultáneas no duplican el arranque.
    expect(fake.notified).toEqual([{ unitId: UNIT_A, occurredAt: exit }]);
    expect(fake.lockCalls).toBe(2);
    expect(events.some((event) => event.event === 'telemetry_pending_start_check_skipped')).toBe(
      true,
    );
  });

  it('does nothing when no trip is waiting for its start', async () => {
    const fake = createPendingFake([]);

    const result = await runPendingStartCheck({
      pool: fake.pool,
      appTimezone: TZ,
      notifier: fake.notifier,
      now: NOW,
    });

    expect(result).toEqual({
      skipped: false,
      candidates: 0,
      started: 0,
      skippedTrips: 0,
      failed: 0,
    });
    expect(fake.notified).toHaveLength(0);
  });
});

interface MuteRow {
  trip_id: string;
  unit_id: string;
  started_at: Date;
}

function createMuteFake(rows: MuteRow[]) {
  const state = {
    rows: [...rows],
    queries: [] as Array<{ sql: string; params: unknown[] }>,
    alerts: [] as Array<{
      unit_id: string;
      dedupe_key: string;
      origin_time: Date;
      detail: Record<string, unknown>;
    }>,
    held: false,
    seq: 0,
    unlockCalled: false,
  };

  const query = async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<{ rows: T[]; rowCount: number | null }> => {
    const flat = sql.replace(/\s+/g, ' ').trim();
    const done = (result: unknown[]) => ({ rows: result as T[], rowCount: result.length });
    if (flat === 'BEGIN' || flat === 'COMMIT' || flat === 'ROLLBACK') return done([]);
    if (flat.startsWith('SELECT pg_try_advisory_lock')) {
      expect(params[0]).toBe(MUTE_START_ADVISORY_LOCK_KEY);
      if (state.held) return done([{ locked: false }]);
      state.held = true;
      return done([{ locked: true }]);
    }
    if (flat.startsWith('SELECT pg_advisory_unlock')) {
      state.held = false;
      state.unlockCalled = true;
      return done([{ pg_advisory_unlock: true }]);
    }
    if (flat.startsWith('SELECT t.id AS trip_id')) {
      state.queries.push({ sql: flat, params });
      return done(state.rows);
    }
    if (flat.startsWith('UPDATE telemetry_stream_seq')) {
      state.seq += 1;
      return done([{ last_seq: state.seq }]);
    }
    if (flat.startsWith("SELECT id FROM alerts WHERE status = 'activa'")) {
      return done(
        state.alerts
          .filter((row) => row.dedupe_key === String(params[0]))
          .map(() => ({ id: 'activa' })),
      );
    }
    if (flat.startsWith('INSERT INTO alerts')) {
      const dedupeKey = String(params[5]);
      if (state.alerts.some((row) => row.dedupe_key === dedupeKey)) return done([]);
      state.alerts.push({
        unit_id: String(params[1]),
        dedupe_key: dedupeKey,
        origin_time: new Date(String(params[4])),
        detail: JSON.parse(String(params[6])) as Record<string, unknown>,
      });
      return done([{ id: `alert-${state.alerts.length}` }]);
    }
    throw new Error(`Unhandled mute start query: ${flat}`);
  };

  const client = {
    query,
    release() {
      // sin recursos que liberar en el doble
    },
  };

  return Object.assign(state, { pool: { connect: async () => client } });
}

describe('runMuteStartCheck — recuperación del aviso mudo (E05-REQ-32)', () => {
  it('opens the missing warning for an in-progress trip of today with the start hour', async () => {
    const startedAt = new Date('2026-12-11T21:40:00.000Z');
    const fake = createMuteFake([{ trip_id: TRIP_A, unit_id: UNIT_A, started_at: startedAt }]);

    const result = await runMuteStartCheck({ pool: fake.pool, now: NOW });

    expect(result).toEqual({ skipped: false, candidates: 1, opened: 1 });
    expect(fake.alerts).toHaveLength(1);
    expect(fake.alerts[0]!.dedupe_key).toBe(`arranque:${TRIP_A}`);
    expect(fake.alerts[0]!.unit_id).toBe(UNIT_A);
    // La hora es la del hecho, no la del chequeo.
    expect(fake.alerts[0]!.origin_time.toISOString()).toBe(startedAt.toISOString());
    expect(fake.alerts[0]!.detail).toMatchObject({ startedAt: startedAt.toISOString() });

    // El candidato es un viaje `en_curso` con un arranque reciente, sin alerta
    // ni punto válido en la ventana previa: los hechos deterministas, no el
    // reloj. La ventana es de 24 h sobre `started_at` y no filtra por fecha
    // operativa: un arranque manual después de la medianoche también se recupera.
    const [query] = fake.queries;
    expect(query!.sql).toContain("t.status = 'en_curso'");
    expect(query!.sql).toContain('t.started_at IS NOT NULL');
    expect(query!.sql).toContain('t.started_at >= $1::timestamptz');
    expect(query!.sql).not.toContain('operational_date');
    expect(query!.sql).toContain("'arranque:' || t.id::text");
    expect(query!.sql).toContain('FROM telemetry_points p');
    expect(query!.sql).toContain('p.valid');
    expect(query!.sql).toContain("interval '1 hour'");
    expect(query!.params[0]).toEqual(NOW);
  });

  it('is idempotent: a second run does not duplicate the warning', async () => {
    const startedAt = new Date('2026-12-11T21:40:00.000Z');
    const fake = createMuteFake([{ trip_id: TRIP_A, unit_id: UNIT_A, started_at: startedAt }]);

    await runMuteStartCheck({ pool: fake.pool, now: NOW });
    // La consulta real ya excluye a quien tiene su `arranque:<tripId>`; el doble
    // la vacía después de abrir el aviso.
    fake.rows = [];
    const second = await runMuteStartCheck({ pool: fake.pool, now: NOW });

    expect(second.opened).toBe(0);
    expect(fake.alerts).toHaveLength(1);
    // La guarda de la llave activa no consume `seq` al no abrir.
    expect(fake.seq).toBe(1);
  });

  it('does not open anything when the warning already exists in any state', async () => {
    const fake = createMuteFake([]);

    const result = await runMuteStartCheck({ pool: fake.pool, now: NOW });

    expect(result).toEqual({ skipped: false, candidates: 0, opened: 0 });
    expect(fake.alerts).toHaveLength(0);
    expect(fake.seq).toBe(0);
  });

  it('does nothing when another run holds the advisory lock', async () => {
    const startedAt = new Date('2026-12-11T21:40:00.000Z');
    const fake = createMuteFake([{ trip_id: TRIP_A, unit_id: UNIT_A, started_at: startedAt }]);
    fake.held = true;

    const result = await runMuteStartCheck({ pool: fake.pool, now: NOW });

    expect(result).toEqual({ skipped: true, candidates: 0, opened: 0 });
    expect(fake.alerts).toHaveLength(0);
    expect(fake.unlockCalled).toBe(false);
  });
});
