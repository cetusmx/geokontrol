import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import type { StreamSnapshot, UnitLive } from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';
import { MonitoreoPage } from '../src/pages/MonitoreoPage.js';
import { FakeEventSource, installFakeEventSource } from './fake-event-source.js';

/**
 * El encuadre solo se observa con el mapa de Google montado: el doble devuelve
 * un mapa que anota `fitBounds`/`setCenter` (E05-REQ-18).
 */
const mapMocks = vi.hoisted(() => {
  class FakeBounds {
    extend(): void {
      // Sin geometría: el doble solo cuenta encuadres.
    }
  }
  return {
    map: { setCenter: vi.fn(), setZoom: vi.fn(), fitBounds: vi.fn() },
    FakeBounds,
  };
});

vi.mock('@vis.gl/react-google-maps', async () => {
  const ReactModule = await import('react');
  const wrap = (props: { children?: unknown }) =>
    ReactModule.createElement('div', null, props.children as never);
  return {
    APIProvider: wrap,
    Map: wrap,
    AdvancedMarker: () => null,
    Polyline: () => null,
    useMap: () => mapMocks.map,
    useMapsLibrary: () => ({ LatLngBounds: mapMocks.FakeBounds }),
  };
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function unitLive(overrides: Partial<UnitLive> & { unitId: string; code: string }): UnitLive {
  return {
    unitId: overrides.unitId,
    code: overrides.code,
    plate: overrides.plate ?? `${overrides.code}-PL`,
    position: overrides.position ?? null,
    reporting:
      overrides.reporting ?? {
        lastSeenAt: null,
        lastValidPointAt: null,
        lastSource: null,
        status: 'sin_telemetria',
      },
  };
}

function position(seq: number, source: 'localizador' | 'telefono', lat: number) {
  return {
    lat,
    lng: -101.68,
    originTime: new Date().toISOString(),
    source,
    speedKmh: 22.5,
    headingDeg: 90,
    ignition: true,
    ageSeconds: 5,
    seq,
  };
}

function snapshot(units: UnitLive[], seq = 10): StreamSnapshot {
  return {
    units,
    alerts: [],
    trips: [],
    serverTime: new Date().toISOString(),
    seq,
  };
}

function mockMe(
  role: 'supervisor' | 'dueno' | 'vendedor' = 'supervisor',
  fleet: UnitLive[] | null = null,
): { fleet: UnitLive[] | null; calls: number } {
  const state: { fleet: UnitLive[] | null; calls: number } = { fleet, calls: 0 };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    if (url.endsWith('/auth/me')) {
      return jsonResponse({
        user: {
          id: '01950000-0000-7000-8000-000000000001',
          username: 'a.torres',
          fullName: 'Ana Torres',
          role,
          mustChangePassword: false,
        },
        companyConfigured: true,
        distributionCenter: { lat: 21.10421, lng: -101.62184 },
      });
    }
    if (url.endsWith('/telemetry/units')) {
      state.calls += 1;
      // Sin flota declarada la reconciliación falla: el flujo sigue siendo la
      // única vía y la tabla no se vacía por un error de red.
      if (state.fleet === null) {
        return jsonResponse({ code: 'NOT_FOUND', message: 'sin reconciliación' }, 404);
      }
      return jsonResponse({
        units: state.fleet,
        serverTime: new Date().toISOString(),
        seq: 9,
      });
    }
    return jsonResponse({}, 404);
  });
  return state;
}

function reporting(
  status: 'reportando' | 'mudo' | 'sin_telemetria',
  source: 'localizador' | 'telefono' | null,
) {
  return {
    lastSeenAt:
      status === 'sin_telemetria' ? null : new Date(Date.now() - 10 * 60_000).toISOString(),
    lastValidPointAt:
      status === 'sin_telemetria' ? null : new Date(Date.now() - 10 * 60_000).toISOString(),
    lastSource: source,
    status,
  };
}

function renderMonitoreo() {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={['/monitoreo']}>
        <AppRoutes />
      </MemoryRouter>
    </AuthProvider>,
  );
}

describe('E05-S2 mapa en vivo', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    installFakeEventSource();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('pinta cada unidad con posición, fuente y estado desde el snapshot (E05-REQ-18, E05-REQ-19, INV-1)', async () => {
    mockMe();
    renderMonitoreo();

    const source = await waitFor(() => {
      const instance = FakeEventSource.last();
      expect(instance.url).toContain('/telemetry/stream');
      expect(instance.withCredentials).toBe(true);
      return instance;
    }, { timeout: 5000 });

    act(() => {
      source.emit(
        'snapshot',
        snapshot([
          unitLive({
            unitId: '01950000-0000-7000-8000-0000000000a1',
            code: 'TEL-01',
            position: position(4, 'telefono', 21.12),
            reporting: {
              lastSeenAt: new Date().toISOString(),
              lastValidPointAt: new Date().toISOString(),
              lastSource: 'telefono',
              status: 'reportando',
            },
          }),
          unitLive({
            unitId: '01950000-0000-7000-8000-0000000000a2',
            code: 'TEL-02',
            position: position(5, 'localizador', 21.2),
            reporting: {
              lastSeenAt: new Date(Date.now() - 30 * 60_000).toISOString(),
              lastValidPointAt: new Date(Date.now() - 30 * 60_000).toISOString(),
              lastSource: 'localizador',
              status: 'mudo',
            },
          }),
          unitLive({ unitId: '01950000-0000-7000-8000-0000000000a3', code: 'TEL-03' }),
        ]),
      );
    });

    const table = await screen.findByTestId('monitoreo-units-table', {}, { timeout: 5000 });
    const row = within(table).getByTestId('unit-row-TEL-01');
    expect(row).toHaveTextContent('telefono');
    expect(within(row).getByText('reportando')).toBeInTheDocument();
    expect(within(await screen.findByTestId('unit-row-TEL-02', {}, { timeout: 5000 })).getByText('mudo')).toBeInTheDocument();
    const empty = within(table).getByTestId('unit-row-TEL-03');
    expect(empty).toHaveTextContent('Sin posición');
    expect(within(empty).getByText('sin telemetría')).toBeInTheDocument();

    expect(screen.getByTestId('monitoreo-unit-count')).toHaveTextContent('3');
    expect(screen.getByTestId('monitoreo-reporting-count')).toHaveTextContent('1');

    // El mapa dibuja un marcador por unidad con posición viva.
    expect(await screen.findByTestId('live-unit-TEL-01', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByTestId('live-unit-TEL-02')).toBeInTheDocument();
    expect(screen.queryByTestId('live-unit-TEL-03')).toBeNull();
  });

  it('actualiza la posición con el delta, conserva lo visible al reconectar y cierra con la sesión (E05-REQ-21..24)', async () => {
    mockMe();
    renderMonitoreo();
    const source = await waitFor(() => FakeEventSource.last(), { timeout: 5000 });

    act(() => {
      source.emit(
        'snapshot',
        snapshot([
          unitLive({
            unitId: '01950000-0000-7000-8000-0000000000a1',
            code: 'TEL-01',
            position: position(4, 'localizador', 21.12),
            reporting: {
              lastSeenAt: new Date().toISOString(),
              lastValidPointAt: new Date().toISOString(),
              lastSource: 'localizador',
              status: 'reportando',
            },
          }),
        ]),
      );
    });
    await screen.findByTestId('unit-row-TEL-01', {}, { timeout: 5000 });

    act(() => {
      source.emit(
        'position',
        unitLive({
          unitId: '01950000-0000-7000-8000-0000000000a1',
          code: 'TEL-01',
          position: position(9, 'telefono', 21.135),
          reporting: {
            lastSeenAt: new Date().toISOString(),
            lastValidPointAt: new Date().toISOString(),
            lastSource: 'telefono',
            status: 'reportando',
          },
        }),
      );
    });
    await waitFor(
      () => {
        expect(screen.getByTestId('unit-row-TEL-01')).toHaveTextContent('21.13500');
      },
      { timeout: 5000 },
    );
    expect(screen.getByTestId('unit-row-TEL-01')).toHaveTextContent('telefono');

    // Una desconexión conserva la última proyección visible.
    act(() => {
      source.emit('error', {});
    });
    await screen.findByText('Reconectando flujo en vivo');
    expect(screen.getByTestId('unit-row-TEL-01')).toHaveTextContent('TEL-01');

    act(() => {
      source.emit('session', { reason: 'revoked' });
    });
    await waitFor(() => expect(source.closed).toBe(true), { timeout: 5000 });
    expect(await screen.findByText(/La sesión terminó/, {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('muestra el flujo no disponible cuando no hay EventSource', async () => {
    // Node 22 expone un `EventSource` nativo: se anula para simular un
    // navegador que no lo tiene.
    vi.unstubAllGlobals();
    vi.stubGlobal('EventSource', {});
    mockMe();
    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/monitoreo']}>
          <MonitoreoPage />
        </MemoryRouter>
      </AuthProvider>,
    );
    expect(await screen.findByTestId('monitoreo-units-table', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('Flujo no disponible')).toBeInTheDocument();
  });

  it('niega /monitoreo al vendedor (E05-REQ-18 roles del contrato)', async () => {
    mockMe('vendedor');
    renderMonitoreo();
    // El guard de rol lo devuelve a su inicio y no pide el flujo.
    expect(await screen.findByText('Mostrador de ventas', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByTestId('monitoreo-units-table')).toBeNull();
    expect(FakeEventSource.instances).toHaveLength(0);
  });

  it('reconcilia altas, bajas y el paso a mudo al montar y al recuperar el foco (E05-REQ-19)', async () => {
    const intervalSpy = vi.spyOn(globalThis, 'setInterval');
    const fleet = mockMe('supervisor', [
      unitLive({
        unitId: '01950000-0000-7000-8000-0000000000a1',
        code: 'TEL-01',
        position: position(4, 'localizador', 21.12),
        reporting: reporting('reportando', 'localizador'),
      }),
    ]);
    renderMonitoreo();

    const source = await waitFor(() => FakeEventSource.last(), { timeout: 5000 });
    act(() => {
      source.emit(
        'snapshot',
        snapshot([
          unitLive({
            unitId: '01950000-0000-7000-8000-0000000000a1',
            code: 'TEL-01',
            position: position(4, 'localizador', 21.12),
            reporting: reporting('reportando', 'localizador'),
          }),
          // La unidad se dio de baja: el flujo no lo expresa, la reconciliación
          // sí. La foto del servidor no la trae.
          unitLive({
            unitId: '01950000-0000-7000-8000-0000000000b9',
            code: 'TEL-99',
            position: position(5, 'localizador', 21.3),
            reporting: reporting('reportando', 'localizador'),
          }),
        ]),
      );
    });

    await screen.findByTestId('unit-row-TEL-01', {}, { timeout: 5000 });
    await waitFor(
      () => expect(screen.queryByTestId('unit-row-TEL-99')).toBeNull(),
      { timeout: 5000 },
    );

    // Al volver el foco: la unidad pasa a `mudo` y aparece una nueva.
    fleet.fleet = [
      unitLive({
        unitId: '01950000-0000-7000-8000-0000000000a1',
        code: 'TEL-01',
        position: position(4, 'localizador', 21.12),
        reporting: reporting('mudo', 'localizador'),
      }),
      unitLive({
        unitId: '01950000-0000-7000-8000-0000000000a2',
        code: 'TEL-02',
        position: position(6, 'telefono', 21.25),
        reporting: reporting('reportando', 'telefono'),
      }),
    ];
    const callsBefore = fleet.calls;
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });

    expect(
      await screen.findByTestId('unit-row-TEL-02', {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    await waitFor(
      () => expect(within(screen.getByTestId('unit-row-TEL-01')).getByText('mudo')).toBeInTheDocument(),
      { timeout: 5000 },
    );
    expect(screen.getByTestId('monitoreo-unit-count')).toHaveTextContent('2');
    expect(screen.getByTestId('monitoreo-reporting-count')).toHaveTextContent('1');
    expect(fleet.calls).toBeGreaterThan(callsBefore);

    // La reconciliación es lenta a propósito: un minuto, no el sondeo de 30 s
    // que `E05-REQ-25` prohíbe.
    const delays = intervalSpy.mock.calls.map((call) => Number(call[1]));
    expect(delays).toContain(60_000);
    expect(delays).not.toContain(30_000);
  });

  it('cuenta el evento alert y descuenta la alerta resuelta sin duplicarla (E05-REQ-22)', async () => {
    mockMe();
    renderMonitoreo();
    const source = await waitFor(() => FakeEventSource.last(), { timeout: 5000 });

    const alert = {
      id: '01950000-0000-7000-8000-0000000000c1',
      type: 'salida_de_corredor' as const,
      status: 'activa' as const,
      unitId: '01950000-0000-7000-8000-0000000000a1',
      unitCode: 'TEL-01',
      tripId: null,
      tripStopId: null,
      openedAt: new Date().toISOString(),
      originTime: new Date().toISOString(),
      detail: {},
      seq: 11,
      resolvedAt: null,
      resolvedBy: null,
      resolutionNote: null,
    };

    act(() => {
      source.emit('snapshot', snapshot([]));
      source.emit('alert', alert);
    });
    await waitFor(
      () => expect(screen.getByTestId('monitoreo-alert-count')).toHaveTextContent('1'),
      { timeout: 5000 },
    );

    act(() => {
      source.emit('alert', {
        ...alert,
        status: 'resuelta',
        seq: 12,
        resolvedAt: new Date().toISOString(),
      });
    });
    await waitFor(
      () => expect(screen.getByTestId('monitoreo-alert-count')).toHaveTextContent('0'),
      { timeout: 5000 },
    );
  });

  it('encuadra la flota una sola vez al abrir y no con cada delta (E05-REQ-18)', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-key');
    mapMocks.map.fitBounds.mockClear();
    mapMocks.map.setCenter.mockClear();
    mockMe();
    renderMonitoreo();
    const source = await waitFor(() => FakeEventSource.last(), { timeout: 5000 });

    // Al montar todavía no hay flota: el mapa se queda en el centro, sin
    // encuadrar un conjunto vacío.
    expect(mapMocks.map.fitBounds).not.toHaveBeenCalled();

    act(() => {
      source.emit(
        'snapshot',
        snapshot([
          unitLive({
            unitId: '01950000-0000-7000-8000-0000000000a1',
            code: 'TEL-01',
            position: position(4, 'localizador', 21.12),
            reporting: reporting('reportando', 'localizador'),
          }),
          unitLive({
            unitId: '01950000-0000-7000-8000-0000000000a2',
            code: 'TEL-02',
            position: position(5, 'telefono', 21.25),
            reporting: reporting('reportando', 'telefono'),
          }),
        ]),
      );
    });

    // El primer encuadre llega con la flota, una sola vez.
    await waitFor(() => expect(mapMocks.map.fitBounds).toHaveBeenCalledTimes(1), {
      timeout: 5000,
    });

    act(() => {
      source.emit(
        'position',
        unitLive({
          unitId: '01950000-0000-7000-8000-0000000000a1',
          code: 'TEL-01',
          position: position(9, 'localizador', 21.135),
          reporting: reporting('reportando', 'localizador'),
        }),
      );
    });
    await waitFor(
      () => expect(screen.getByTestId('unit-row-TEL-01')).toHaveTextContent('21.13500'),
      { timeout: 5000 },
    );
    // Un delta de posición no reencuadra: el supervisor conserva su vista.
    expect(mapMocks.map.fitBounds).toHaveBeenCalledTimes(1);

    // A petición del usuario, sí.
    act(() => {
      screen.getByRole('button', { name: 'Centrar flota' }).click();
    });
    await waitFor(() => expect(mapMocks.map.fitBounds).toHaveBeenCalledTimes(2), {
      timeout: 5000,
    });
  });

  it('declara el flujo no disponible sin reintentar para siempre y deja reintentar (E05-REQ-24)', async () => {
    mockMe();
    renderMonitoreo();
    const source = await waitFor(() => FakeEventSource.last(), { timeout: 5000 });

    // Un cierre definitivo del navegador: no hay reintento automático.
    act(() => {
      source.readyState = FakeEventSource.CLOSED;
      source.emit('error', {});
    });
    expect(await screen.findByText('Flujo no disponible', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(source.closed).toBe(true);

    const instances = FakeEventSource.instances.length;
    act(() => {
      screen.getByRole('button', { name: 'Reintentar flujo' }).click();
    });
    await waitFor(
      () => expect(FakeEventSource.instances.length).toBe(instances + 1),
      { timeout: 5000 },
    );
  });
});
