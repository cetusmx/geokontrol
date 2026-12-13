import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UnitLive } from '@geokontrol/core';
import { reconcileUnits } from '../src/lib/telemetry-stream.js';
import { FALLBACK_MAP_CENTER, getDefaultMapCenter } from '../src/lib/map.js';
import { buildPlanFitKey } from '../src/pages/dispatch/PlanMap.js';

function unit(code: string, seq: number | null): UnitLive {
  return {
    unitId: `unit-${code}`,
    code,
    plate: null,
    position:
      seq === null
        ? null
        : {
            lat: 21.1,
            lng: -101.6,
            originTime: new Date().toISOString(),
            source: 'localizador',
            speedKmh: null,
            headingDeg: null,
            ignition: null,
            ageSeconds: 5,
            seq,
          },
    reporting: {
      lastSeenAt: null,
      lastValidPointAt: null,
      lastSource: null,
      status: 'sin_telemetria',
    },
  };
}

describe('Centro del mapa (E05-REQ-18)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('falls back when the variable is empty, non-numeric or out of range, never to 0,0', () => {
    vi.stubEnv('VITE_DEFAULT_MAP_CENTER_LAT', '');
    vi.stubEnv('VITE_DEFAULT_MAP_CENTER_LNG', '');
    expect(getDefaultMapCenter()).toEqual(FALLBACK_MAP_CENTER);

    vi.stubEnv('VITE_DEFAULT_MAP_CENTER_LAT', '200');
    vi.stubEnv('VITE_DEFAULT_MAP_CENTER_LNG', 'no-es-un-numero');
    expect(getDefaultMapCenter()).toEqual(FALLBACK_MAP_CENTER);

    // Una coordenada válida no arrastra a la otra al respaldo.
    vi.stubEnv('VITE_DEFAULT_MAP_CENTER_LAT', '21.5');
    vi.stubEnv('VITE_DEFAULT_MAP_CENTER_LNG', '');
    expect(getDefaultMapCenter()).toEqual({
      lat: 21.5,
      lng: FALLBACK_MAP_CENTER.lng,
    });

    vi.stubEnv('VITE_DEFAULT_MAP_CENTER_LAT', '21.10421');
    vi.stubEnv('VITE_DEFAULT_MAP_CENTER_LNG', '-101.62184');
    expect(getDefaultMapCenter()).toEqual({ lat: 21.10421, lng: -101.62184 });
  });
});

describe('Encuadre del mapa (E05-REQ-18)', () => {
  const base = {
    center: { lat: 21.1, lng: -101.6 },
    stops: [
      { clientId: 'a', sequence: 1 },
      { clientId: 'b', sequence: 2 },
    ],
    legCount: 2,
    candidateCount: 0,
  };

  it('is a pure function of the plan and the explicit fit request', () => {
    expect(buildPlanFitKey(base)).toBe(buildPlanFitKey({ ...base }));
    expect(buildPlanFitKey({ ...base, fitToken: 0 })).toBe(buildPlanFitKey(base));
    // Una petición explícita —«Centrar flota»— sí cambia el encuadre.
    expect(buildPlanFitKey({ ...base, fitToken: 1 })).not.toBe(buildPlanFitKey(base));
    // El plan también: agregar una parada reencuadra.
    expect(
      buildPlanFitKey({
        ...base,
        stops: [...base.stops, { clientId: 'c', sequence: 3 }],
      }),
    ).not.toBe(buildPlanFitKey(base));
    // Y el centro, que cambia cuando el dueño configura el pin.
    expect(
      buildPlanFitKey({ ...base, center: { lat: 21.2, lng: -101.7 } }),
    ).not.toBe(buildPlanFitKey(base));
  });

  it('frames by intent when the consumer asks for it (E05-REQ-40)', () => {
    const intent = { ...base, fitMode: 'intent' as const };
    // La geometría no mueve el encuadre: la jornada que llega con otra ruta no
    // devuelve el mapa a su posición inicial.
    expect(buildPlanFitKey({ ...intent, legCount: 5 })).toBe(buildPlanFitKey(intent));
    expect(
      buildPlanFitKey({ ...intent, stops: [...base.stops, { clientId: 'c', sequence: 3 }] }),
    ).toBe(buildPlanFitKey(intent));
    // La petición explícita sí, y el centro también.
    expect(buildPlanFitKey({ ...intent, fitToken: 1 })).not.toBe(buildPlanFitKey(intent));
    expect(
      buildPlanFitKey({ ...intent, center: { lat: 21.2, lng: -101.7 } }),
    ).not.toBe(buildPlanFitKey(intent));
  });
});

describe('Reconciliación de flota (E05-REQ-19)', () => {
  it('replaces the roster and keeps the newest position per unit', () => {
    const live = [unit('A', 9), unit('FUERA', 3)];
    const server = [unit('A', 4), unit('NUEVA', 5)];

    const merged = reconcileUnits(live, server);

    // La foto manda en el conjunto: la baja desaparece y el alta aparece.
    expect(merged.map((row) => row.code)).toEqual(['A', 'NUEVA']);
    // La posición más nueva gana: la reconciliación no hace retroceder el pin.
    expect(merged[0]!.position?.seq).toBe(9);
    expect(merged[1]!.position?.seq).toBe(5);
  });

  it('keeps the stream untouched when there was no reconciliation', () => {
    const live = [unit('A', 9)];
    expect(reconcileUnits(live, null)).toBe(live);
    // Una unidad que el flujo no conoce entra con la edad que midió el servidor.
    expect(reconcileUnits([], [unit('NUEVA', 5)])).toHaveLength(1);
  });

  it('lets the server row win when it is fresher than the stream', () => {
    const merged = reconcileUnits([unit('A', 2)], [unit('A', 7)]);
    expect(merged[0]!.position?.seq).toBe(7);
  });

  it('takes the reporting transition from the reconciliation on a tie', () => {
    const seen = new Date(Date.now() - 10 * 60_000).toISOString();
    const live = unit('A', 4);
    const server = unit('A', 4);
    live.reporting = { ...live.reporting, lastSeenAt: seen, status: 'reportando' };
    // La foto se leyó después: con el mismo pulso, la unidad ya está `mudo`.
    server.reporting = { ...server.reporting, lastSeenAt: seen, status: 'mudo' };

    const merged = reconcileUnits([live], [server]);
    expect(merged[0]!.reporting.status).toBe('mudo');
    // El pin no retrocede aunque el estado sí se actualice.
    expect(merged[0]!.position?.seq).toBe(4);
  });
});
