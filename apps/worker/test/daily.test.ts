import { describe, expect, it } from 'vitest';
import { DAILY_ADVISORY_LOCK_KEY, runCorralonCheck } from '../src/daily.js';

/**
 * Aviso nocturno de corralón (`E05-REQ-33`, `KR-3.2`).
 *
 * El doble imita las dos reglas que hacen idempotente el chequeo: el índice
 * único de alertas activas y el advisory lock. La sentencia real se verifica en
 * la suite de PostgreSQL.
 */

const TZ = 'America/Mexico_City';
const NOW = new Date('2026-12-11T22:00:00.000Z'); // 16:00 local
const DEADLINE = new Date('2026-12-11T21:30:00.000Z'); // 15:30 local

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
  /** Unidades cuyo estado de geocerca las deja todavía dentro del corralón. */
  withInside?: string[];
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
    withInside: new Set(options.withInside ?? []),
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
          expected: state.expected,
          tolerance: state.tolerance,
        },
      ]);
    }
    if (flat.startsWith('SELECT (($1::date + $2::time)')) {
      return done([{ deadline: state.deadline }]);
    }
    if (flat.startsWith('SELECT u.id, u.code FROM units u')) {
      // La consulta excluye a quien ya tiene su alerta del día y a quien sigue
      // dentro del corralón (una estancia de varios días no vuelve a entrar).
      return done(
        state.units.filter(
          (unit) =>
            !state.withEntry.has(unit.id) &&
            !state.withAlert.has(unit.id) &&
            !state.withInside.has(unit.id),
        ),
      );
    }
    if (flat.startsWith('UPDATE telemetry_stream_seq')) {
      state.seq += 1;
      return done([{ last_seq: state.seq }]);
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

  it('excludes a unit that is still inside the corralón because the entry is written once per stay', async () => {
    const fake = createFake({ withInside: [UNIT_A] });

    const result = await runCorralonCheck({ pool: fake.pool, appTimezone: TZ, now: NOW });

    expect(result.missing).toBe(1);
    expect(fake.alerts.map((row) => row.unit_id)).toEqual([UNIT_B]);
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
