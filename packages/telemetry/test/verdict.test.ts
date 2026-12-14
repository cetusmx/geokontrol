import { describe, expect, it } from 'vitest';
import {
  computeCoverage,
  evaluateTripVerdict,
  excludeTripVerdict,
  freezeDueVerdicts,
  recalculateVerdictsForPoint,
  type CoveragePoint,
} from '../src/verdict.js';

/**
 * Veredicto de continuidad (`AD-38`, historia 5.5).
 *
 * La cobertura es pura y se prueba con puntos; el juicio, la exclusión, el
 * congelamiento y el recálculo se prueban contra un doble de base que emula las
 * respuestas y el `ON CONFLICT` condicional de `trip_verdicts`. La sentencia
 * real —`NUMERIC(5,4)`, el `CHECK` de exclusión coherente y el `UPDATE ... FROM`
 * del congelamiento— se verifica en la suite de PostgreSQL.
 */

const TRIP = '01960000-0000-7000-8000-000000000001';
const UNIT = '01960000-0000-7000-8000-000000000002';
const USER = '01960000-0000-7000-8000-000000000003';
const ROUTE = '01960000-0000-7000-8000-000000000004';

const START = new Date('2026-12-11T20:00:00.000Z');
const at = (minutes: number, from: Date = START): Date =>
  new Date(from.getTime() + minutes * 60_000);

function point(
  minutes: number,
  overrides: Partial<CoveragePoint> = {},
): CoveragePoint {
  return {
    source: 'localizador',
    originTime: at(minutes),
    lat: 21.1219,
    lng: -101.6824,
    valid: true,
    ...overrides,
  };
}

describe('computeCoverage — celdas de diez minutos (E05-REQ-56)', () => {
  it('cuenta una celda una sola vez con dos puntos separados cinco minutos', () => {
    const coverage = computeCoverage([point(1), point(6)], START, at(20));

    // Una ventana de 20 min son dos celdas; los dos puntos caen en la primera.
    expect(coverage.cells).toBe(2);
    expect(coverage.coveredCells).toBe(1);
    expect(coverage.ratio).toBe(0.5);
    expect(coverage.pointCount).toBe(2);
    expect(coverage.preferredCount).toBe(2);
  });

  it('no vacía la celda vecina con un punto exactamente en el borde', () => {
    const coverage = computeCoverage([point(0), point(10)], START, at(20));

    expect(coverage.cells).toBe(2);
    expect(coverage.coveredCells).toBe(2);
    expect(coverage.ratio).toBe(1);
  });

  it('marca la métrica incompleta con cero celdas', () => {
    // Salida y cierre en el mismo instante: no hay intervalo que juzgar.
    expect(computeCoverage([point(0)], START, START).ratio).toBeNull();
    expect(computeCoverage([point(0)], null, at(20)).ratio).toBeNull();
    expect(computeCoverage([point(0)], START, null).ratio).toBeNull();
  });

  it('devuelve cero —no incompleta— cuando hay celdas y ningún punto válido', () => {
    const coverage = computeCoverage([point(1, { valid: false })], START, at(20));

    expect(coverage.cells).toBe(2);
    expect(coverage.coveredCells).toBe(0);
    expect(coverage.ratio).toBe(0);
    expect(coverage.pointCount).toBe(0);
  });

  it('no deja que el teléfono cubierto por un localizador aporte presencia', () => {
    // El teléfono cae en la segunda celda, pero el localizador de 30 s antes
    // describe el mismo instante y la regla de lectura lo declara cubierto.
    const coverage = computeCoverage(
      [
        point(1),
        point(1, { source: 'telefono', originTime: at(1, new Date(at(1).getTime() + 30_000)) }),
        point(12, { source: 'telefono' }),
      ],
      START,
      at(20),
    );

    expect(coverage.cells).toBe(2);
    expect(coverage.coveredCells).toBe(2);
    expect(coverage.pointCount).toBe(3);
    expect(coverage.preferredCount).toBe(2);
  });

  it('ignora los puntos fuera del intervalo del viaje', () => {
    const coverage = computeCoverage(
      [point(-30), point(1), point(40)],
      START,
      at(20),
    );

    expect(coverage.pointCount).toBe(1);
    expect(coverage.coveredCells).toBe(1);
  });

  it('clasifica la preferencia con los vecinos de fuera del intervalo', () => {
    // El localizador queda treinta segundos antes del arranque y cubre al
    // teléfono del primer segundo del viaje: el teléfono corrobora, no cubre.
    const coverage = computeCoverage(
      [
        point(0, {
          source: 'localizador',
          originTime: new Date(START.getTime() - 30_000),
        }),
        point(0, { source: 'telefono' }),
      ],
      START,
      at(20),
    );

    expect(coverage.pointCount).toBe(1);
    expect(coverage.preferredCount).toBe(0);
    expect(coverage.coveredCells).toBe(0);
    expect(coverage.ratio).toBe(0);
  });

  it('cuenta una celda corta al final de una duración que no es múltiplo', () => {
    const coverage = computeCoverage([point(21)], START, at(25));

    expect(coverage.cells).toBe(3);
    expect(coverage.coveredCells).toBe(1);
    expect(coverage.ratio).toBe(0.3333);
  });
});

interface VerdictRecord {
  verdict: string;
  coverage_ratio: number | null;
  threshold: number;
  rule_version: number;
  frozen_at: Date | null;
  excluded_by?: string | null;
  exclusion_reason?: string | null;
  evidence?: Record<string, unknown>;
}

interface TripRecord {
  id: string;
  unit_id: string;
  status: string;
  started_at: Date | null;
  closed_at: Date | null;
}

interface PointRecord {
  source: string;
  origin_time: Date;
  lat: number;
  lng: number;
  valid: boolean;
}

interface FakeOptions {
  trip?: TripRecord | null;
  verdict?: VerdictRecord | null;
  points?: PointRecord[];
  hasRoute?: boolean;
  minCoverage?: number;
  reconciliationHours?: number;
}

function createFake(options: FakeOptions = {}) {
  const state = {
    trip:
      options.trip === undefined
        ? {
            id: TRIP,
            unit_id: UNIT,
            status: 'cerrado',
            started_at: START,
            // Viaje de dos horas: doce celdas de diez minutos.
            closed_at: at(120),
          }
        : options.trip,
    verdict: options.verdict ?? null,
    points: [...(options.points ?? [])],
    hasRoute: options.hasRoute ?? true,
    minCoverage: options.minCoverage ?? 0.8,
    reconciliationHours: options.reconciliationHours ?? 72,
    writes: [] as unknown[][],
    freezeParams: null as unknown[] | null,
  };

  const query = async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<{ rows: T[]; rowCount: number | null }> => {
    const flat = sql.replace(/\s+/g, ' ').trim();
    const done = (rows: unknown[]) => ({ rows: rows as T[], rowCount: rows.length });

    if (flat.startsWith('SELECT id, unit_id, status, started_at, closed_at FROM trips')) {
      const trip = state.trip;
      return done(trip && trip.id === String(params[0]) ? [trip] : []);
    }
    if (flat.startsWith('SELECT verdict, coverage_ratio, threshold, rule_version, frozen_at')) {
      return done(state.verdict === null ? [] : [state.verdict]);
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
          corralon_expected_arrival: '20:00',
          corralon_tolerance_minutes: 90,
          verdict_min_coverage: state.minCoverage,
          verdict_reconciliation_hours: state.reconciliationHours,
        },
      ]);
    }
    if (flat.startsWith('SELECT EXISTS (SELECT 1 FROM trip_planned_routes')) {
      return done([{ has_route: state.hasRoute }]);
    }    if (flat.startsWith('SELECT source, origin_time, lat, lng, valid FROM telemetry_points')) {
      const [unitId, from, to] = params as [string, Date, Date];
      const trip = state.trip;
      if (!trip || trip.unit_id !== unitId) return done([]);
      return done(
        state.points.filter((row) => {
          const time = row.origin_time.getTime();
          return time >= new Date(from).getTime() && time <= new Date(to).getTime();
        }),
      );
    }
    if (flat.startsWith('INSERT INTO trip_verdicts')) {
      state.writes.push(params);
      const isExclusion = flat.includes('excluded_by, exclusion_reason');
      const frozen = state.verdict?.frozen_at ?? null;
      const terminal = frozen !== null || state.verdict?.verdict === 'excluido';
      if (terminal) return done([]);
      state.verdict = isExclusion
        ? {
            verdict: 'excluido',
            coverage_ratio: null,
            threshold: Number(params[1]),
            rule_version: Number(params[2]),
            frozen_at: new Date(String(params[4])),
            excluded_by: params[5] === null ? null : String(params[5]),
            exclusion_reason: String(params[6]),
            evidence: JSON.parse(String(params[3])) as Record<string, unknown>,
          }
        : {
            verdict: String(params[1]),
            coverage_ratio: params[2] === null ? null : Number(params[2]),
            threshold: Number(params[3]),
            rule_version: Number(params[4]),
            frozen_at: null,
            evidence: JSON.parse(String(params[5])) as Record<string, unknown>,
          };
      return done([{ ...state.verdict }]);
    }
    if (flat.startsWith('UPDATE trip_verdicts v SET frozen_at = $2 FROM trips t')) {
      state.freezeParams = params;
      const [hours, now] = params as [number, Date];
      const due =
        state.verdict !== null &&
        state.verdict.frozen_at === null &&
        state.verdict.verdict !== 'excluido' &&
        state.trip?.closed_at !== null &&
        state.trip?.closed_at !== undefined &&
        new Date(state.trip.closed_at).getTime() + Number(hours) * 3_600_000 <=
          new Date(now).getTime();
      if (!due) return done([]);
      state.verdict.frozen_at = new Date(now);
      return done([{ trip_id: TRIP }]);
    }
    if (flat.startsWith('SELECT t.id FROM trips t LEFT JOIN trip_verdicts v')) {
      const trip = state.trip;
      if (!trip || trip.unit_id !== String(params[0])) return done([]);
      const originTime = new Date(String(params[1])).getTime();
      const inside =
        trip.status === 'cerrado' &&
        trip.started_at !== null &&
        trip.closed_at !== null &&
        new Date(trip.started_at).getTime() <= originTime &&
        new Date(trip.closed_at).getTime() >= originTime;
      const judgeable =
        state.verdict === null ||
        (state.verdict.frozen_at === null && state.verdict.verdict !== 'excluido');
      return done(inside && judgeable ? [{ id: trip.id }] : []);
    }

    throw new Error(`Unhandled verdict query: ${flat}`);
  };

  return Object.assign(state, { query });
}

type Fake = ReturnType<typeof createFake>;

/** Doce celdas de diez minutos con diez cubiertas: 83,33 %. */
function tenOfTwelve(): PointRecord[] {
  return Array.from({ length: 10 }, (_, index) => ({
    source: 'localizador',
    origin_time: at(index * 10 + 1),
    lat: 21.1219,
    lng: -101.6824,
    valid: true,
  }));
}

describe('evaluateTripVerdict — el juicio guardado (E05-REQ-56, AD-38)', () => {
  it('guarda completo con cobertura suficiente, umbral y versión', async () => {
    const fake = createFake({ points: tenOfTwelve() });

    const state = await evaluateTripVerdict(fake, { tripId: TRIP });

    expect(state).toMatchObject({
      verdict: 'completo',
      threshold: 0.8,
      ruleVersion: 1,
      frozenAt: null,
      written: true,
    });
    expect(state!.coverageRatio).toBeCloseTo(0.8333, 4);
    expect(fake.verdict!.evidence).toMatchObject({
      rule: 'coverage-cells',
      cellMinutes: 10,
      cells: 12,
      coveredCells: 10,
      hasRoute: true,
    });
  });

  it('nunca declara completo un viaje sin ruta vigente', async () => {
    const fake = createFake({ points: tenOfTwelve(), hasRoute: false });

    const state = await evaluateTripVerdict(fake, { tripId: TRIP });

    expect(state!.verdict).toBe('incompleto');
    expect(fake.verdict!.evidence).toMatchObject({ hasRoute: false });
  });

  it('marca incompleto cuando la cobertura no alcanza el umbral', async () => {
    const fake = createFake({ points: tenOfTwelve().slice(0, 5) });

    const state = await evaluateTripVerdict(fake, { tripId: TRIP });

    expect(state!.verdict).toBe('incompleto');
    expect(state!.coverageRatio).toBeCloseTo(0.4167, 4);
  });

  it('usa el umbral configurado y lo guarda con el juicio', async () => {
    const fake = createFake({ points: tenOfTwelve(), minCoverage: 0.9 });

    const state = await evaluateTripVerdict(fake, { tripId: TRIP });

    expect(state!.verdict).toBe('incompleto');
    expect(state!.threshold).toBe(0.9);
  });

  it('cae al umbral del contrato cuando el configurado no es mayor que cero', async () => {
    // Un umbral 0 declararía completo un viaje sin un solo punto.
    const fake = createFake({ minCoverage: 0 });

    const state = await evaluateTripVerdict(fake, { tripId: TRIP });

    expect(state!.threshold).toBe(0.8);
    expect(state!.verdict).toBe('incompleto');
  });

  it('no juzga un viaje que no está cerrado', async () => {
    const fake = createFake({
      trip: {
        id: TRIP,
        unit_id: UNIT,
        status: 'en_curso',
        started_at: START,
        closed_at: null,
      },
    });

    expect(await evaluateTripVerdict(fake, { tripId: TRIP })).toBeNull();
    expect(fake.writes).toHaveLength(0);
  });

  it('no reescribe un veredicto congelado', async () => {
    const frozenAt = new Date('2026-12-15T00:00:00.000Z');
    const fake = createFake({
      verdict: {
        verdict: 'incompleto',
        coverage_ratio: 0.2,
        threshold: 0.8,
        rule_version: 1,
        frozen_at: frozenAt,
      },
      points: tenOfTwelve(),
    });

    const state = await evaluateTripVerdict(fake, { tripId: TRIP });

    expect(state).toMatchObject({ verdict: 'incompleto', written: false });
    expect(state!.frozenAt).toEqual(frozenAt);
    expect(fake.writes).toHaveLength(0);
  });
});

describe('excludeTripVerdict — exclusión terminal (E05-REQ-57)', () => {
  it('guarda excluido con motivo, autor y congelado', async () => {
    const fake = createFake({
      verdict: {
        verdict: 'completo',
        coverage_ratio: 0.9,
        threshold: 0.8,
        rule_version: 1,
        frozen_at: null,
      },
    });

    const state = await excludeTripVerdict(fake, {
      tripId: TRIP,
      reason: 'Ruta de prueba',
      excludedBy: USER,
    });

    expect(state.verdict).toBe('excluido');
    expect(state.frozenAt).not.toBeNull();
    expect(fake.verdict).toMatchObject({
      excluded_by: USER,
      exclusion_reason: 'Ruta de prueba',
      coverage_ratio: null,
    });
  });

  it('guarda el umbral configurado en la exclusión', async () => {
    const fake = createFake({ minCoverage: 0.95 });

    await excludeTripVerdict(fake, {
      tripId: TRIP,
      reason: 'Ruta de prueba',
      excludedBy: USER,
    });

    expect(fake.verdict!.threshold).toBe(0.95);
  });

  it('excluye con autor nulo el viaje cancelado por el sistema', async () => {
    const fake = createFake();

    await excludeTripVerdict(fake, { tripId: TRIP, reason: 'cancelado', excludedBy: null });

    expect(fake.verdict).toMatchObject({
      verdict: 'excluido',
      excluded_by: null,
      exclusion_reason: 'cancelado',
    });
    expect(fake.verdict!.evidence).toMatchObject({ source: 'sistema' });
  });

  it('rechaza una exclusión sin motivo', async () => {
    const fake = createFake();

    await expect(
      excludeTripVerdict(fake, { tripId: TRIP, reason: '   ', excludedBy: USER }),
    ).rejects.toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
    expect(fake.writes).toHaveLength(0);
  });

  it('no reescribe un veredicto congelado (E05-REQ-59)', async () => {
    const frozenAt = new Date('2026-12-15T00:00:00.000Z');
    const fake = createFake({
      verdict: {
        verdict: 'completo',
        coverage_ratio: 0.9,
        threshold: 0.8,
        rule_version: 1,
        frozen_at: frozenAt,
      },
    });

    const state = await excludeTripVerdict(fake, {
      tripId: TRIP,
      reason: 'Fuera de plazo',
      excludedBy: USER,
    });

    expect(state).toMatchObject({ verdict: 'completo', written: false });
    expect(fake.verdict!.exclusion_reason).toBeUndefined();
    expect(fake.verdict!.frozen_at).toEqual(frozenAt);
  });

  it('trata la exclusión como terminal: el segundo intento no la reescribe', async () => {
    const fake = createFake();
    await excludeTripVerdict(fake, { tripId: TRIP, reason: 'cancelado', excludedBy: null });

    const second = await excludeTripVerdict(fake, {
      tripId: TRIP,
      reason: 'otro motivo',
      excludedBy: USER,
    });

    expect(second.verdict).toBe('excluido');
    expect(second.written).toBe(false);
    expect(fake.verdict!.exclusion_reason).toBe('cancelado');
  });
});

describe('freezeDueVerdicts — la ventana de reconciliación (E05-REQ-59)', () => {
  it('congela con las horas configuradas cuando el cierre ya venció', async () => {
    const fake = createFake({
      reconciliationHours: 48,
      verdict: {
        verdict: 'completo',
        coverage_ratio: 0.9,
        threshold: 0.8,
        rule_version: 1,
        frozen_at: null,
      },
    });

    // El viaje de prueba cierra a las 2 h: 49 h después del inicio son 47 h de
    // ventana; 50 h después son 48 h exactas.
    expect(await freezeDueVerdicts(fake, { now: at(60 * 49) })).toEqual([]);
    const frozen = await freezeDueVerdicts(fake, { now: at(60 * 50) });

    expect(frozen).toEqual([TRIP]);
    expect(fake.freezeParams?.[0]).toBe(48);
    expect(fake.verdict!.frozen_at).not.toBeNull();
  });

  it('no congela antes de vencer la ventana', async () => {
    const fake = createFake({
      verdict: {
        verdict: 'completo',
        coverage_ratio: 0.9,
        threshold: 0.8,
        rule_version: 1,
        frozen_at: null,
      },
    });

    expect(await freezeDueVerdicts(fake, { now: at(60 * 71) })).toEqual([]);
    expect(fake.verdict!.frozen_at).toBeNull();
  });

  it('nunca toca un excluido', async () => {
    const fake = createFake({
      verdict: {
        verdict: 'excluido',
        coverage_ratio: null,
        threshold: 0.8,
        rule_version: 1,
        frozen_at: new Date('2026-12-12T00:00:00.000Z'),
      },
    });

    expect(await freezeDueVerdicts(fake, { now: at(60 * 200) })).toEqual([]);
  });
});

describe('recalculateVerdictsForPoint — historia atrasada (E05-REQ-58)', () => {
  it('recalcula el veredicto de un viaje cerrado que contiene el punto', async () => {
    const fake = createFake({ points: tenOfTwelve() });

    const evaluated = await recalculateVerdictsForPoint(fake, {
      unitId: UNIT,
      originTime: at(30),
    });

    expect(evaluated).toEqual([TRIP]);
    expect(fake.verdict!.verdict).toBe('completo');
  });

  it('no recalcula un punto fuera del intervalo del viaje', async () => {
    const fake = createFake();

    const evaluated = await recalculateVerdictsForPoint(fake, {
      unitId: UNIT,
      originTime: at(180),
    });

    expect(evaluated).toEqual([]);
    expect(fake.writes).toHaveLength(0);
  });

  it('no recalcula un veredicto congelado', async () => {
    const fake = createFake({
      verdict: {
        verdict: 'incompleto',
        coverage_ratio: 0.2,
        threshold: 0.8,
        rule_version: 1,
        frozen_at: new Date('2026-12-14T00:00:00.000Z'),
      },
    });

    expect(
      await recalculateVerdictsForPoint(fake, { unitId: UNIT, originTime: at(30) }),
    ).toEqual([]);
    expect(fake.writes).toHaveLength(0);
  });
});
