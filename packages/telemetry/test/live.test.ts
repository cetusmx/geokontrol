import { describe, expect, it } from 'vitest';
import {
  advanceLivePosition,
  loadCoveringLocalizer,
  nextSeq,
  shouldAdvanceLivePosition,
  touchReporting,
} from '../src/live.js';

interface QueryRecord {
  sql: string;
  values: unknown[];
}

interface Route {
  contains: string;
  rows: unknown[];
}

/**
 * Doble de base por coincidencia de SQL: aquí se prueba la forma de las
 * sentencias —el `WHERE` que hace que la posición solo avance y el contador que
 * no consume número—, no PostgreSQL (de eso se encarga la suite de `apps/api`).
 */
function createFakeClient(routes: Route[] = []) {
  const calls: QueryRecord[] = [];
  return {
    calls,
    async query<T = Record<string, unknown>>(
      sql: string,
      values: unknown[] = [],
    ): Promise<{ rows: T[]; rowCount: number | null }> {
      const flat = sql.replace(/\s+/g, ' ').trim();
      calls.push({ sql: flat, values });
      const route = routes.find((candidate) => flat.includes(candidate.contains));
      return { rows: (route?.rows ?? []) as T[], rowCount: route?.rows.length ?? 0 };
    },
  };
}

const UNIT_ID = '0193a5d0-0000-7000-8000-000000000002';
const POINT_ID = '0193a5d0-0000-7000-8000-000000000003';
const ORIGIN = new Date('2026-12-11T14:32:10.000Z');

const livePoint = {
  unitId: UNIT_ID,
  pointId: POINT_ID,
  seq: 7,
  originTime: ORIGIN,
  lat: 21.1219,
  lng: -101.6824,
  source: 'localizador' as const,
  speedKmh: 45.74,
  headingDeg: 188,
  ignition: true,
};

describe('advanceLivePosition — solo avanza por hora de origen (INV-6, AD-32)', () => {
  it('writes the live row and returns true when the point is newer', async () => {
    const client = createFakeClient([{ contains: 'INSERT INTO unit_live_position', rows: [{ unit_id: UNIT_ID }] }]);

    await expect(advanceLivePosition(client, livePoint)).resolves.toBe(true);

    const call = client.calls[0]!;
    expect(call.sql).toContain('ON CONFLICT (unit_id) DO UPDATE');
    // La monotonía es del `WHERE`: un punto atrasado no reemplaza la fila.
    expect(call.sql).toContain(
      'WHERE EXCLUDED.origin_time > unit_live_position.origin_time',
    );
    expect(call.sql).toContain('RETURNING unit_id');
    expect(call.values).toEqual([
      UNIT_ID,
      21.1219,
      -101.6824,
      ORIGIN,
      'localizador',
      45.74,
      188,
      true,
      POINT_ID,
      7,
    ]);
  });

  it('reports no advance when the projection did not update', async () => {
    const client = createFakeClient([{ contains: 'INSERT INTO unit_live_position', rows: [] }]);
    await expect(
      advanceLivePosition(client, { ...livePoint, originTime: new Date(ORIGIN.getTime() - 86_400_000) }),
    ).resolves.toBe(false);
  });
});

describe('nextSeq — un solo contador, solo cuando la posición avanza (AD-32)', () => {
  it('increments only when the live position is behind the point', async () => {
    const client = createFakeClient([
      { contains: 'UPDATE telemetry_stream_seq', rows: [{ last_seq: '12' }] },
    ]);

    await expect(nextSeq(client, { unitId: UNIT_ID, originTime: ORIGIN })).resolves.toBe(12);

    const call = client.calls[0]!;
    expect(call.sql).toContain('SET last_seq = last_seq + 1');
    expect(call.sql).toContain('WHERE id = 1');
    // La condición es la misma que la del avance: atrasado o cubierto no
    // consume número.
    expect(call.sql).toContain('NOT EXISTS');
    expect(call.sql).toContain('origin_time >= $2::timestamptz');
    expect(call.values).toEqual([UNIT_ID, ORIGIN]);
  });

  it('returns null when the counter did not increment', async () => {
    const client = createFakeClient([{ contains: 'UPDATE telemetry_stream_seq', rows: [] }]);
    await expect(nextSeq(client, { unitId: UNIT_ID, originTime: ORIGIN })).resolves.toBeNull();
  });

  it('always increments for a projection without a unit (alerta o viaje)', async () => {
    const client = createFakeClient([
      { contains: 'UPDATE telemetry_stream_seq', rows: [{ last_seq: '4' }] },
    ]);

    await expect(nextSeq(client)).resolves.toBe(4);
    expect(client.calls[0]!.values).toEqual([null, null]);
  });
});

describe('touchReporting — el pulso es de la unidad y de cualquier fuente (E05-REQ-19, KR-3.1)', () => {
  it('upserts the pulse with the source and the validity of the point', async () => {
    const client = createFakeClient([{ contains: 'INSERT INTO unit_reporting', rows: [] }]);

    await touchReporting(client, {
      unitId: UNIT_ID,
      originTime: ORIGIN,
      source: 'telefono',
      valid: true,
    });

    const call = client.calls[0]!;
    expect(call.sql).toContain('ON CONFLICT (unit_id) DO UPDATE');
    expect(call.sql).toContain('GREATEST(unit_reporting.last_seen_at, EXCLUDED.last_seen_at)');
    // Un reloj adelantado no deja el pulso en el futuro.
    expect(call.sql).toContain('LEAST($2::timestamptz, now())');
    expect(call.values).toEqual([UNIT_ID, ORIGIN, 'telefono', true]);
  });
});

describe('shouldAdvanceLivePosition — deduplicación de lectura (AD-31, E05-REQ-20)', () => {
  const phone = {
    unitId: UNIT_ID,
    originTime: new Date(ORIGIN.getTime() + 40_000),
    lat: 21.1219,
    lng: -101.6824,
    source: 'telefono' as const,
    valid: true,
  };

  it('never moves the live position with an invalid point', async () => {
    const client = createFakeClient();
    await expect(
      shouldAdvanceLivePosition(client, { ...phone, valid: false }),
    ).resolves.toBe(false);
    expect(client.calls).toHaveLength(0);
  });

  it('never moves it with a point whose clock is in the future', async () => {
    const client = createFakeClient();
    const future = new Date(Date.now() + 6 * 60 * 60_000);
    await expect(
      shouldAdvanceLivePosition(client, { ...phone, originTime: future, source: 'localizador' }),
    ).resolves.toBe(false);
    // No consulta la historia: el punto se guarda y el pulso se escribe, pero
    // la proyección no puede quedar por delante del reloj.
    expect(client.calls).toHaveLength(0);
  });

  it('always moves it with a valid localizador point', async () => {
    const client = createFakeClient();
    await expect(
      shouldAdvanceLivePosition(client, { ...phone, source: 'localizador' }),
    ).resolves.toBe(true);
    expect(client.calls).toHaveLength(0);
  });

  it('records a phone point covered by a localizer without moving the position', async () => {
    const client = createFakeClient([
      {
        contains: 'FROM telemetry_points',
        rows: [
          {
            source: 'localizador',
            origin_time: ORIGIN,
            lat: '21.1219',
            lng: '-101.6824',
          },
        ],
      },
    ]);

    await expect(shouldAdvanceLivePosition(client, phone)).resolves.toBe(false);
    // La ventana de la consulta usa los mismos 90 s que la regla.
    expect(client.calls[0]!.values[2]).toBe(90);
  });

  it('moves it when the phone point is outside the 50 m window', async () => {
    const client = createFakeClient([
      {
        contains: 'FROM telemetry_points',
        rows: [
          {
            source: 'localizador',
            origin_time: ORIGIN,
            lat: '21.1319',
            lng: '-101.6824',
          },
        ],
      },
    ]);

    await expect(
      shouldAdvanceLivePosition(client, { ...phone, originTime: ORIGIN }),
    ).resolves.toBe(true);
  });
});

describe('loadCoveringLocalizer', () => {
  it('reads valid localizer points of the unit inside the ±90 s window', async () => {
    const client = createFakeClient([{ contains: 'FROM telemetry_points', rows: [] }]);

    await loadCoveringLocalizer(client, {
      unitId: UNIT_ID,
      originTime: ORIGIN,
      lat: 21.1219,
      lng: -101.6824,
    });

    const call = client.calls[0]!;
    expect(call.sql).toContain("source = 'localizador'");
    expect(call.sql).toContain('AND valid');
    expect(call.sql).toContain('interval \'1 second\'');
    expect(call.values).toEqual([UNIT_ID, ORIGIN, 90]);
  });
});
