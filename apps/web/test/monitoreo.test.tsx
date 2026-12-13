import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import type { StreamSnapshot, TelemetryAlert, UnitLive } from '@geokontrol/core';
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

function alertRecord(overrides: Partial<TelemetryAlert> & { id: string }): TelemetryAlert {
  return {
    id: overrides.id,
    type: overrides.type ?? 'demora',
    status: overrides.status ?? 'activa',
    unitId: overrides.unitId ?? '01950000-0000-7000-8000-0000000000a1',
    unitCode: overrides.unitCode ?? 'M-01',
    tripId: overrides.tripId ?? null,
    tripStopId: overrides.tripStopId ?? null,
    openedAt: overrides.openedAt ?? new Date().toISOString(),
    originTime: overrides.originTime ?? new Date().toISOString(),
    detail: overrides.detail ?? {},
    seq: overrides.seq ?? 11,
    resolvedAt: overrides.resolvedAt ?? null,
    resolvedBy: overrides.resolvedBy ?? null,
    resolutionNote: overrides.resolutionNote ?? null,
  };
}

function mockMe(
  role: 'supervisor' | 'dueno' | 'vendedor' = 'supervisor',
  fleet: UnitLive[] | null = null,
  options: {
    onResolve?: (id: string, body: unknown) => Response;
    /** Foto de `GET /telemetry/alerts`; sin ella la lectura falla (404). */
    alerts?: TelemetryAlert[];
    /** Conteo del backend cuando difiere de la página (`counts.activa`). */
    activeCount?: number;
  } = {},
): {
  fleet: UnitLive[] | null;
  calls: number;
  alertCalls: number;
  alerts: TelemetryAlert[] | undefined;
  activeCount: number | null;
  /** Fuerza que la próxima lectura de alertas falle (relectura perdida). */
  alertsFail: boolean;
} {
  const state: {
    fleet: UnitLive[] | null;
    calls: number;
    alertCalls: number;
    alerts: TelemetryAlert[] | undefined;
    activeCount: number | null;
    alertsFail: boolean;
  } = {
    fleet,
    calls: 0,
    alertCalls: 0,
    alerts: options.alerts,
    activeCount: options.activeCount ?? null,
    alertsFail: false,
  };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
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
    if (url.includes('/telemetry/alerts/') && url.endsWith('/resolve') && options.onResolve) {
      const id = url.split('/telemetry/alerts/')[1]!.split('/')[0]!;
      return options.onResolve(id, init?.body ? JSON.parse(String(init.body)) : null);
    }
    if (url.includes('/telemetry/alerts') && !url.includes('/resolve')) {
      state.alertCalls += 1;
      if (state.alertsFail || state.alerts === undefined) {
        return jsonResponse({ code: 'NOT_FOUND', message: 'sin alertas' }, 404);
      }
      return jsonResponse({
        items: state.alerts,
        counts: { activa: state.activeCount ?? state.alerts.length },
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

  it('lista las alertas activas, resuelve con decisión y nota, y descuenta el conteo una sola vez (E05-REQ-35..37)', async () => {
    const resolvedCalls: Array<{ id: string; body: unknown }> = [];
    mockMe('supervisor', [], {
      onResolve: (id, body) => {
        resolvedCalls.push({ id, body });
        const payload = body as { resolution: 'atendido' | 'falso_positivo'; note: string | null };
        return jsonResponse({
          ...alertRecord({ id }),
          status: payload.resolution === 'atendido' ? 'resuelta' : 'descartada',
          resolvedAt: new Date().toISOString(),
          resolvedBy: '01950000-0000-7000-8000-000000000001',
          resolutionNote: payload.note,
          seq: 30,
        });
      },
    });
    renderMonitoreo();
    const source = await waitFor(() => FakeEventSource.last(), { timeout: 5000 });

    const corridor = alertRecord({
      id: 'alert-1',
      type: 'salida_de_corredor',
      unitCode: 'M-01',
      originTime: '2026-12-11T20:00:00.000Z',
      seq: 11,
    });
    const delayed = alertRecord({
      id: 'alert-2',
      type: 'demora',
      unitCode: 'M-02',
      originTime: '2026-12-11T20:30:00.000Z',
      seq: 12,
    });

    act(() => {
      source.emit('snapshot', { ...snapshot([], 12), alerts: [delayed, corridor] });
    });

    // La lista se ordena por hora de origen, como la sirve el backend.
    await waitFor(() => expect(screen.getByTestId('monitoreo-alert-count')).toHaveTextContent('2'));
    const rows = within(screen.getByTestId('monitoreo-alerts-list')).getAllByTestId(/^alert-row-/);
    expect(rows.map((row) => row.getAttribute('data-testid'))).toEqual([
      'alert-row-alert-1',
      'alert-row-alert-2',
    ]);

    const firstRow = screen.getByTestId('alert-row-alert-1');
    fireEvent.change(within(firstRow).getByTestId('alert-note-alert-1'), {
      target: { value: 'Pasó por la lateral' },
    });
    act(() => {
      within(firstRow).getByTestId('alert-atendido-alert-1').click();
    });

    await waitFor(() => expect(screen.queryByTestId('alert-row-alert-1')).toBeNull());
    expect(screen.getByTestId('monitoreo-alert-count')).toHaveTextContent('1');
    expect(screen.getByTestId('monitoreo-alerts-count')).toHaveTextContent('1');
    expect(resolvedCalls).toEqual([
      { id: 'alert-1', body: { resolution: 'atendido', note: 'Pasó por la lateral' } },
    ]);

    // El flujo repite la resolución: la alerta ya no está y el conteo no baja
    // dos veces.
    act(() => {
      source.emit('alert', {
        ...corridor,
        status: 'resuelta',
        seq: 31,
        resolvedAt: new Date().toISOString(),
      });
    });
    await waitFor(() => expect(screen.getByTestId('monitoreo-alert-count')).toHaveTextContent('1'));

    const secondRow = screen.getByTestId('alert-row-alert-2');
    act(() => {
      within(secondRow).getByTestId('alert-falso-alert-2').click();
    });
    await waitFor(() => expect(screen.getByTestId('monitoreo-alert-count')).toHaveTextContent('0'));
    expect(resolvedCalls[1]).toEqual({
      id: 'alert-2',
      body: { resolution: 'falso_positivo', note: null },
    });
    expect(screen.getByText('Sin alertas activas.')).toBeInTheDocument();
  });

  it('muestra la lista de alertas al dueño sin acciones de resolución (E05-REQ-35)', async () => {
    mockMe('dueno', []);
    renderMonitoreo();
    const source = await waitFor(() => FakeEventSource.last(), { timeout: 5000 });

    const only = alertRecord({
      id: 'alert-owner-1',
      type: 'demora',
      unitCode: 'M-01',
      originTime: '2026-12-11T20:00:00.000Z',
      seq: 11,
    });

    act(() => {
      source.emit('snapshot', { ...snapshot([], 11), alerts: [only] });
    });

    await waitFor(() => expect(screen.getByTestId('alert-row-alert-owner-1')).toBeInTheDocument());
    expect(screen.getByTestId('monitoreo-alert-count')).toHaveTextContent('1');
    expect(screen.queryByTestId('alert-atendido-alert-owner-1')).toBeNull();
    expect(screen.queryByTestId('alert-falso-alert-owner-1')).toBeNull();
    expect(screen.queryByTestId('alert-note-alert-owner-1')).toBeNull();
    expect(screen.getByText('Solo el supervisor resuelve las alertas.')).toBeInTheDocument();
  });

  it('reconcilia la lista con el backend al montar y al reconectar, y muestra el detalle de cada alerta (E05-REQ-35, E05-REQ-36)', async () => {
    const corridor = alertRecord({
      id: 'alert-1',
      type: 'salida_de_corredor',
      unitCode: 'M-01',
      originTime: '2026-12-11T20:00:00.000Z',
      seq: 11,
      detail: { distanceM: 230, corridorWidthM: 500, routeVersion: 2 },
    });
    const delayed = alertRecord({
      id: 'alert-2',
      type: 'demora',
      unitCode: 'M-02',
      originTime: '2026-12-11T20:30:00.000Z',
      seq: 12,
      detail: { etaAt: '2026-12-11T20:10:00.000Z', delayMinutes: 35 },
    });
    // La hora llega de una columna `TIME`, con segundos.
    const fromBackend = alertRecord({
      id: 'alert-server-1',
      type: 'corralon_fuera_de_hora',
      unitCode: 'M-03',
      originTime: '2026-12-11T20:15:00.000Z',
      seq: 13,
      detail: {
        expectedArrival: '20:00:00',
        toleranceMinutes: 90,
        deadlineAt: '2026-12-11T21:30:00.000Z',
        date: '2026-12-11',
      },
    });
    const backendAlerts = [corridor, delayed, fromBackend];
    const state = mockMe('supervisor', [], { alerts: backendAlerts });
    renderMonitoreo();
    const source = await waitFor(() => FakeEventSource.last(), { timeout: 5000 });

    act(() => {
      source.emit('snapshot', { ...snapshot([], 12), alerts: [delayed, corridor] });
    });

    // La lista es la del backend más lo que el flujo conoce, en orden de origen.
    await waitFor(
      () => expect(screen.getByTestId('monitoreo-alert-count')).toHaveTextContent('3'),
      { timeout: 5000 },
    );
    const rows = within(screen.getByTestId('monitoreo-alerts-list')).getAllByTestId(/^alert-row-/);
    expect(rows.map((row) => row.getAttribute('data-testid'))).toEqual([
      'alert-row-alert-1',
      'alert-row-alert-server-1',
      'alert-row-alert-2',
    ]);
    // El badge es el conteo que publica el backend (`counts.activa`).
    expect(screen.getByTestId('monitoreo-alerts-count')).toHaveTextContent('3');
    expect(state.alertCalls).toBeGreaterThan(0);

    // El detalle que sustenta la decisión sale de `alerts.detail`.
    expect(screen.getByTestId('alert-detail-alert-1')).toHaveTextContent(
      'a 230 m del corredor de 500 m',
    );
    // La versión de la ruta es vocabulario interno: no se pinta.
    expect(screen.getByTestId('alert-detail-alert-1')).not.toHaveTextContent('ruta v');
    expect(screen.getByTestId('alert-detail-alert-1')).not.toHaveTextContent('routeVersion');
    expect(screen.getByTestId('alert-detail-alert-2')).toHaveTextContent('35 min de retraso');
    // La hora esperada se pinta sin segundos y el plazo lo escribe el backend.
    expect(screen.getByTestId('alert-detail-alert-server-1')).toHaveTextContent(
      'sin entrada al corralón desde las 20:00',
    );
    expect(screen.getByTestId('alert-detail-alert-server-1')).toHaveTextContent(
      '90 min de tolerancia',
    );
    expect(screen.getByTestId('alert-detail-alert-server-1')).toHaveTextContent('plazo 15:30');
    expect(screen.getByTestId('alert-detail-alert-server-1')).not.toHaveTextContent('20:00:00');

    // Al reconectar, la lectura del backend recupera lo que el flujo perdió.
    backendAlerts.length = 0;
    act(() => {
      source.emit('error', {});
    });
    await waitFor(
      () => expect(screen.queryByTestId('alert-row-alert-server-1')).toBeNull(),
      { timeout: 5000 },
    );
    // Las dos que el flujo conoce siguen ahí y el conteo del backend las refleja.
    expect(screen.getByTestId('monitoreo-alert-count')).toHaveTextContent('2');
    expect(screen.getByTestId('monitoreo-alerts-count')).toHaveTextContent('2');
    expect(state.alertCalls).toBeGreaterThan(1);
  });

  it('resuelve una alerta que solo trajo la foto y no la deja reaparecer (E05-REQ-36)', async () => {
    const photoOnly = alertRecord({
      id: 'alert-photo-1',
      type: 'demora',
      unitCode: 'M-01',
      originTime: '2026-12-11T20:30:00.000Z',
      seq: 12,
      detail: { etaAt: '2026-12-11T20:10:00.000Z', delayMinutes: 35 },
    });
    const backendAlerts = [photoOnly];
    const state = mockMe('supervisor', [], {
      alerts: backendAlerts,
      onResolve: (id) => {
        // El backend resuelve: la próxima lectura ya no la devuelve.
        backendAlerts.length = 0;
        return jsonResponse({
          ...alertRecord({ id }),
          status: 'resuelta',
          resolvedAt: new Date().toISOString(),
          resolvedBy: '01950000-0000-7000-8000-000000000001',
          seq: 40,
        });
      },
    });
    renderMonitoreo();
    const source = await waitFor(() => FakeEventSource.last(), { timeout: 5000 });

    // La alerta llegó solo por `GET /telemetry/alerts`: el flujo no la conoce.
    act(() => {
      source.emit('snapshot', snapshot([], 11));
    });
    await waitFor(() => expect(screen.getByTestId('alert-row-alert-photo-1')).toBeInTheDocument(), {
      timeout: 5000,
    });
    expect(screen.getByTestId('monitoreo-alerts-count')).toHaveTextContent('1');

    act(() => {
      screen.getByTestId('alert-atendido-alert-photo-1').click();
    });

    // Desaparece y no vuelve: el override se conserva mientras la foto la
    // devolvía y se purga cuando deja de hacerlo.
    await waitFor(() => expect(screen.queryByTestId('alert-row-alert-photo-1')).toBeNull(), {
      timeout: 5000,
    });
    expect(screen.getByTestId('monitoreo-alerts-count')).toHaveTextContent('0');
    expect(screen.getByText('Sin alertas activas.')).toBeInTheDocument();
    expect(state.alertCalls).toBeGreaterThan(0);
  });

  it('badge sigue al conteo del backend aunque la página traiga menos filas (E05-REQ-35)', async () => {
    // `counts.activa` cuenta todas las activas; la lista trae lo que cabe en la
    // página. El badge no puede publicar el tamaño de la lista.
    mockMe('supervisor', [], {
      alerts: [
        alertRecord({
          id: 'alert-page-1',
          type: 'demora',
          originTime: '2026-12-11T20:00:00.000Z',
        }),
      ],
      activeCount: 5,
    });
    renderMonitoreo();
    const source = await waitFor(() => FakeEventSource.last(), { timeout: 5000 });

    act(() => {
      source.emit('snapshot', { ...snapshot([], 5), alerts: [] });
    });

    await waitFor(
      () => expect(screen.getByTestId('monitoreo-alerts-count')).toHaveTextContent('5'),
      { timeout: 5000 },
    );
    expect(within(screen.getByTestId('monitoreo-alerts-list')).getAllByTestId(/^alert-row-/)).toHaveLength(
      1,
    );
  });

  it('baja el badge al ver la resolución de otro supervisor, sin reconectar (E05-REQ-35)', async () => {
    const first = alertRecord({
      id: 'alert-remote-1',
      type: 'demora',
      originTime: '2026-12-11T20:00:00.000Z',
      seq: 11,
    });
    const second = alertRecord({
      id: 'alert-remote-2',
      type: 'demora',
      originTime: '2026-12-11T20:30:00.000Z',
      seq: 12,
    });
    const state = mockMe('supervisor', [], { alerts: [first, second] });
    renderMonitoreo();
    const source = await waitFor(() => FakeEventSource.last(), { timeout: 5000 });

    act(() => {
      source.emit('snapshot', { ...snapshot([], 12), alerts: [first, second] });
    });
    await waitFor(
      () => expect(screen.getByTestId('monitoreo-alerts-count')).toHaveTextContent('2'),
      { timeout: 5000 },
    );

    // Otro supervisor resuelve la segunda: el delta llega y la foto del backend
    // ya no la trae. El badge tiene que bajar sin esperar a una reconexión.
    state.alerts = [first];
    act(() => {
      source.emit('alert', {
        ...second,
        status: 'resuelta',
        seq: 40,
        resolvedAt: new Date().toISOString(),
      });
    });

    await waitFor(
      () => expect(screen.getByTestId('monitoreo-alerts-count')).toHaveTextContent('1'),
      { timeout: 5000 },
    );
    expect(screen.queryByTestId('alert-row-alert-remote-2')).toBeNull();
    expect(screen.getByTestId('alert-row-alert-remote-1')).toBeInTheDocument();
    // La relectura fue la que trajo el conteo nuevo.
    expect(state.alertCalls).toBeGreaterThan(1);
  });

  it('una relectura fallida conserva la foto y no publica 0 (E05-REQ-35)', async () => {
    const first = alertRecord({
      id: 'alert-kept-1',
      type: 'demora',
      originTime: '2026-12-11T20:00:00.000Z',
      seq: 11,
    });
    const second = alertRecord({
      id: 'alert-kept-2',
      type: 'demora',
      originTime: '2026-12-11T20:30:00.000Z',
      seq: 12,
    });
    const state = mockMe('supervisor', [], { alerts: [first, second] });
    renderMonitoreo();
    const source = await waitFor(() => FakeEventSource.last(), { timeout: 5000 });

    act(() => {
      source.emit('snapshot', { ...snapshot([], 12), alerts: [first, second] });
    });
    await waitFor(
      () => expect(screen.getByTestId('monitoreo-alerts-count')).toHaveTextContent('2'),
      { timeout: 5000 },
    );

    // El delta de resolución pide una relectura, y la relectura falla: la foto
    // previa sigue en la lista y el badge no cae a `0` por el error de red.
    state.alertsFail = true;
    state.alerts = [first];
    const callsBefore = state.alertCalls;
    act(() => {
      source.emit('alert', {
        ...second,
        status: 'descartada',
        seq: 41,
        resolvedAt: new Date().toISOString(),
      });
    });

    await waitFor(() => expect(state.alertCalls).toBeGreaterThan(callsBefore), { timeout: 5000 });
    expect(screen.getByTestId('alert-row-alert-kept-1')).toBeInTheDocument();
    expect(screen.getByTestId('monitoreo-alerts-count')).not.toHaveTextContent('0');
    expect(screen.getByTestId('monitoreo-alerts-count')).toHaveTextContent('2');
  });

  it('muestra la hora y la ventana del aviso de arranque mudo (E05-REQ-36)', async () => {
    const warning = alertRecord({
      id: 'alert-mute-1',
      type: 'arranque_sin_telemetria',
      unitCode: 'M-07',
      originTime: '2026-12-11T21:00:00.000Z',
      seq: 15,
      detail: { startedAt: '2026-12-11T21:00:00.000Z', windowMinutes: 30 },
    });
    mockMe('supervisor', [], { alerts: [warning] });
    renderMonitoreo();
    const source = await waitFor(() => FakeEventSource.last(), { timeout: 5000 });

    act(() => {
      source.emit('snapshot', { ...snapshot([], 15), alerts: [warning] });
    });

    const detail = await screen.findByTestId('alert-detail-alert-mute-1', {}, { timeout: 5000 });
    // 21:00 UTC es 15:00 en la zona de la instalación.
    expect(detail).toHaveTextContent('arrancó 15:00 sin punto válido en los 30 min previos');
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
