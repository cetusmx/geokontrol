import { describe, expect, it } from 'vitest';
import {
  createStartTripNotifier,
  createStartTripNotifierFromEnv,
} from '../src/start-trip-client.js';

/**
 * Costura E05 → E02 desde el `worker` (`AD-30`, `INV-3`): el barrido pide el
 * arranque por el contrato interno con `X-Internal-Token`, nunca por la URL, y
 * una respuesta no 2xx es un fallo de la llamada (no del punto ya guardado).
 */

const UNIT = '01960000-0000-7000-8000-000000000001';

describe('createStartTripNotifier', () => {
  it('posts the unit and the point time with the internal token header', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const notifier = createStartTripNotifier({
      baseUrl: 'http://api:3000/',
      token: 'secreto',
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), init: init ?? {} });
        return new Response(JSON.stringify({ started: true, trip: null }), { status: 200 });
      }) as typeof fetch,
    });

    const outcome = await notifier({
      unitId: UNIT,
      occurredAt: new Date('2026-12-11T17:00:00.000Z'),
    });

    expect(outcome).toEqual({ started: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(
      'http://api:3000/api/v1/internal/dispatch/trips/start-by-unit',
    );
    expect(calls[0]!.url).not.toContain('secreto');
    expect(calls[0]!.init.method).toBe('POST');
    expect((calls[0]!.init.headers as Record<string, string>)['X-Internal-Token']).toBe(
      'secreto',
    );
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      unitId: UNIT,
      occurredAt: '2026-12-11T17:00:00.000Z',
    });
  });

  it('reports started false when the seam answers 2xx without a start', async () => {
    const notifier = createStartTripNotifier({
      baseUrl: 'http://api:3000',
      token: 'secreto',
      fetch: (async () =>
        new Response(JSON.stringify({ started: false, trip: null }), {
          status: 200,
        })) as typeof fetch,
    });

    await expect(
      notifier({ unitId: UNIT, occurredAt: new Date('2026-12-11T17:00:00.000Z') }),
    ).resolves.toEqual({ started: false });
  });

  it('throws when the api answers non-2xx', async () => {
    const notifier = createStartTripNotifier({
      baseUrl: 'http://api:3000',
      token: 'secreto',
      fetch: (async () => new Response('{}', { status: 401 })) as typeof fetch,
    });

    await expect(
      notifier({ unitId: UNIT, occurredAt: new Date('2026-12-11T17:00:00.000Z') }),
    ).rejects.toThrow('start-by-unit respondió 401');
  });

  it('throws when the body is not the seam contract instead of counting a lost start', async () => {
    const unreadable = createStartTripNotifier({
      baseUrl: 'http://api:3000',
      token: 'secreto',
      fetch: (async () => new Response('<html>502</html>', { status: 200 })) as typeof fetch,
    });
    await expect(
      unreadable({ unitId: UNIT, occurredAt: new Date('2026-12-11T17:00:00.000Z') }),
    ).rejects.toThrow('cuerpo ilegible');

    // `started` tiene que ser booleano: su ausencia no es un «no arrancó», es una
    // respuesta que el reintento horario debe volver a pedir.
    const withoutStarted = createStartTripNotifier({
      baseUrl: 'http://api:3000',
      token: 'secreto',
      fetch: (async () => new Response(JSON.stringify({ trip: null }), { status: 200 })) as typeof fetch,
    });
    await expect(
      withoutStarted({ unitId: UNIT, occurredAt: new Date('2026-12-11T17:00:00.000Z') }),
    ).rejects.toThrow('cuerpo ilegible');
  });
});

describe('createStartTripNotifierFromEnv', () => {
  it('stays disabled without a base url or a token', () => {
    expect(createStartTripNotifierFromEnv({})).toBeNull();
    expect(createStartTripNotifierFromEnv({ API_BASE_URL: 'http://api:3000' })).toBeNull();
    expect(createStartTripNotifierFromEnv({ INTERNAL_API_TOKEN: 'x' })).toBeNull();
  });

  it('enables the seam with both variables', () => {
    const notifier = createStartTripNotifierFromEnv({
      API_BASE_URL: 'http://api:3000',
      INTERNAL_API_TOKEN: 'x',
    });
    expect(typeof notifier).toBe('function');
  });
});
