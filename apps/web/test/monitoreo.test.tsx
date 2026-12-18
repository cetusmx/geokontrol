import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import type {
  JourneyEntry,
  StreamSnapshot,
  TelemetryAlert,
  TripLiveStatus,
  UnitJourney,
  UnitLive,
} from '@geokontrol/core';
import { getTodayInTimezone } from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';
import { MonitoreoPage, LIVE_REFRESH_MS } from '../src/pages/MonitoreoPage.js';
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
    /** Jornada que devuelve `GET /telemetry/units/:id/journey`. */
    journey?: UnitJourney;
    /** Foto que devuelve `GET /telemetry/trips/:id/live`. */
    live?: TripLiveStatus;
    /** Detalle de E02 para resolver el nombre de la parada viva. */
    tripDetail?: unknown;
  } = {},
): {
  fleet: UnitLive[] | null;
  calls: number;
  alertCalls: number;
  alerts: TelemetryAlert[] | undefined;
  activeCount: number | null;
  /** Fuerza que la próxima lectura de alertas falle (relectura perdida). */
  alertsFail: boolean;
  journey: UnitJourney | undefined;
  live: TripLiveStatus | undefined;
  journeyCalls: number;
  liveCalls: number;
  /** Fechas pedidas a la jornada, en orden. */
  journeyDates: Array<string | null>;
  /** Fuerza que la próxima lectura de la jornada falle. */
  journeyFail: boolean;
} {
  const state: {
    fleet: UnitLive[] | null;
    calls: number;
    alertCalls: number;
    alerts: TelemetryAlert[] | undefined;
    activeCount: number | null;
    alertsFail: boolean;
    journey: UnitJourney | undefined;
    live: TripLiveStatus | undefined;
    journeyCalls: number;
    liveCalls: number;
    journeyDates: Array<string | null>;
    journeyFail: boolean;
  } = {
    fleet,
    calls: 0,
    alertCalls: 0,
    alerts: options.alerts,
    activeCount: options.activeCount ?? null,
    alertsFail: false,
    journey: options.journey,
    live: options.live,
    journeyCalls: 0,
    liveCalls: 0,
    journeyDates: [],
    journeyFail: false,
  };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const parsedUrl = new URL(url, 'http://localhost');
    const pathname = parsedUrl.pathname;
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
    if (pathname.includes('/telemetry/units/') && pathname.endsWith('/journey')) {
      state.journeyCalls += 1;
      state.journeyDates.push(parsedUrl.searchParams.get('date'));
      if (state.journeyFail || state.journey === undefined) {
        return jsonResponse({ code: 'TELEMETRY_UNIT_UNKNOWN', message: 'sin jornada' }, 404);
      }
      return jsonResponse(state.journey);
    }
    if (pathname.includes('/telemetry/trips/') && pathname.endsWith('/live')) {
      state.liveCalls += 1;
      if (state.live === undefined) {
        return jsonResponse({ code: 'TRIP_NOT_FOUND', message: 'sin viaje' }, 404);
      }
      return jsonResponse(state.live);
    }
    if (pathname.includes('/telemetry/trips/') && pathname.endsWith('/track')) {
      return jsonResponse({ tripId: pathname.split('/telemetry/trips/')[1]!.split('/')[0]!, points: [] });
    }
    if (pathname.includes('/dispatch/trips/') && options.tripDetail !== undefined) {
      return jsonResponse(options.tripDetail);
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
    // Reconciliación de flota (E05) y resumen de dispositivos (E07) a 60 s.
    expect(delays.filter((ms) => ms === 60_000)).toHaveLength(2);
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

/* ------------------------------------------------------------------ *
 * E05-S5 — jornada de la unidad y viaje en vivo
 * ------------------------------------------------------------------ */

const JOURNEY_UNIT_ID = '01950000-0000-7000-8000-0000000000a1';
const JOURNEY_TRIP_ID = '01950000-0000-7000-8000-0000000000b1';
const JOURNEY_STOP_1 = '01950000-0000-7000-8000-0000000000c1';
const JOURNEY_STOP_2 = '01950000-0000-7000-8000-0000000000c2';

function journeyEntry(
  kind: JourneyEntry['kind'],
  originTime: string,
  payload: Record<string, unknown>,
): JourneyEntry {
  return { kind, originTime, payload };
}

function journeyFixture(overrides: Partial<UnitJourney> = {}): UnitJourney {
  return {
    unit: { id: JOURNEY_UNIT_ID, code: 'TEL-01', plate: 'TEL-01-PL', isActive: true },
    date: '2026-12-11',
    trips: [
      {
        tripId: JOURNEY_TRIP_ID,
        tripNumber: 2,
        status: 'en_curso',
        startedAt: '2026-12-11T14:00:00.000Z',
        closedAt: null,
        closeSource: null,
        verdict: null,
        coverageRatio: null,
        plannedRoute: {
          orderMode: 'propuesto',
          osrmService: 'trip',
          geometry: [
            { lat: 21.10421, lng: -101.62184 },
            { lat: 21.1219, lng: -101.6824 },
            { lat: 21.1319, lng: -101.6924 },
          ],
          legs: [],
          totalDurationSeconds: 1800,
          totalDistanceMeters: 15200,
          serviceSeconds: 900,
          computedAt: '2026-12-11T13:00:00.000Z',
        },
      },
      {
        tripId: '01950000-0000-7000-8000-0000000000b2',
        tripNumber: 1,
        status: 'cerrado',
        startedAt: '2026-12-11T08:00:00.000Z',
        closedAt: '2026-12-11T12:00:00.000Z',
        closeSource: null,
        verdict: null,
        coverageRatio: null,
        plannedRoute: null,
      },
    ],
    points: [
      {
        lat: 21.10421,
        lng: -101.62184,
        at: '2026-12-11T14:10:00.000Z',
        source: 'localizador',
        speedKmh: 30,
        valid: true,
      },
      {
        lat: 21.1219,
        lng: -101.6824,
        at: '2026-12-11T14:20:00.000Z',
        source: 'localizador',
        speedKmh: 42,
        valid: true,
      },
    ],
    entries: [
      journeyEntry('viaje', '2026-12-11T14:00:00.000Z', {
        tripId: JOURNEY_TRIP_ID,
        tripNumber: 2,
        status: 'en_curso',
        event: 'arranque',
      }),
      journeyEntry('bitacora', '2026-12-11T14:05:00.000Z', {
        eventType: 'trip_started',
      }),
      journeyEntry('punto', '2026-12-11T14:10:00.000Z', {
        source: 'localizador',
        preferred: true,
        valid: true,
      }),
      journeyEntry('punto', '2026-12-11T14:15:00.000Z', {
        source: 'telefono',
        preferred: false,
        valid: true,
      }),
      journeyEntry('geocerca', '2026-12-11T14:20:00.000Z', {
        geofenceKind: 'parada',
        geofenceKey: `parada:${JOURNEY_STOP_1}`,
        event: 'entrada',
      }),
      journeyEntry('alerta', '2026-12-11T15:00:00.000Z', {
        type: 'demora',
        status: 'activa',
      }),
    ],
    summary: {
      pointCount: 2,
      distanceMeters: 1200,
      firstAt: '2026-12-11T14:10:00.000Z',
      lastAt: '2026-12-11T14:20:00.000Z',
    },
    ...overrides,
  };
}

function liveFixture(overrides: Partial<TripLiveStatus> = {}): TripLiveStatus {
  return {
    tripId: JOURNEY_TRIP_ID,
    tripNumber: 2,
    status: 'en_curso',
    nextStopId: JOURNEY_STOP_1,
    etaAt: '2026-12-11T20:30:00.000Z',
    delayMinutes: 25,
    distanceRemainingM: 12_000,
    coverageRatio: null,
    verdict: null,
    computedAt: '2026-12-11T20:05:00.000Z',
    seq: 31,
    ...overrides,
  };
}

/** Detalle de E02 suficiente para resolver el nombre de la parada viva. */
function tripDetailFixture() {
  return {
    stops: [
      {
        id: JOURNEY_STOP_1,
        sequence: 3,
        label: 'Materiales Pérez',
        etaAt: '2026-12-11T20:30:00.000Z',
        stopType: 'entrega',
      },
      {
        id: JOURNEY_STOP_2,
        sequence: 4,
        label: 'Ferretería Sur',
        etaAt: '2026-12-11T21:00:00.000Z',
        stopType: 'entrega',
      },
    ],
  };
}

function journeyFleet(): UnitLive[] {
  return [
    unitLive({
      unitId: JOURNEY_UNIT_ID,
      code: 'TEL-01',
      position: position(4, 'localizador', 21.1219),
      reporting: reporting('reportando', 'localizador'),
    }),
  ];
}

async function openJourney(state: { journeyDates: Array<string | null> }) {
  const source = await waitFor(() => FakeEventSource.last(), { timeout: 5000 });
  act(() => {
    source.emit('snapshot', snapshot(journeyFleet()));
  });
  await screen.findByTestId('unit-row-TEL-01', {}, { timeout: 5000 });
  act(() => {
    screen.getByTestId('unit-row-TEL-01').click();
  });
  await screen.findByTestId('monitoreo-journey', {}, { timeout: 5000 });
  return { source, dates: state.journeyDates };
}

describe('E05-S5 jornada de la unidad y viaje en vivo', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    installFakeEventSource();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('abre la jornada al seleccionar la unidad, con hoy por defecto y por hora de origen (E05-REQ-40)', async () => {
    const state = mockMe('supervisor', journeyFleet(), { journey: journeyFixture() });
    renderMonitoreo();
    await openJourney(state);

    // La fecha inicial es hoy en la zona de la empresa y viaja como consulta.
    expect(state.journeyDates).toEqual([getTodayInTimezone('America/Mexico_City')]);

    const timeline = await screen.findByTestId('journey-timeline', {}, { timeout: 5000 });
    const rows = within(timeline).getAllByTestId(/^journey-entry-/);
    // El orden es el que compuso el backend: la pantalla no reordena fuentes.
    expect(rows).toHaveLength(6);
    expect(rows[0]).toHaveTextContent('08:00');
    expect(rows[0]).toHaveTextContent('Viaje');
    expect(rows[0]).toHaveTextContent('V-02 · arranque');
    expect(rows[1]).toHaveTextContent('08:05');
    expect(rows[1]).toHaveTextContent('salida');
    expect(rows[5]).toHaveTextContent('09:00');
    expect(rows[5]).toHaveTextContent('Demora · activa');

    // La fuente se declara y el punto del teléfono cubierto dice que corrobora.
    expect(within(timeline).getByText('localizador · presencia')).toBeInTheDocument();
    expect(within(timeline).getByText('telefono · corroboración')).toBeInTheDocument();
    expect(within(timeline).getByText('parada · entrada')).toBeInTheDocument();

    // El resumen y el mapa: trayectoria preferida sobre la ruta planeada.
    expect(screen.getByTestId('monitoreo-journey')).toHaveTextContent(
      '2 viajes · 2 puntos · 1.2 km en línea recta',
    );
    expect(screen.getByTestId('journey-track')).toBeInTheDocument();
    expect(screen.getByTestId('trip-plan-polyline')).toBeInTheDocument();
  });

  it('pinta el viaje en vivo con parada, ETA, demora, distancia y cobertura incompleta (E05-REQ-46, INV-9)', async () => {
    const state = mockMe('supervisor', journeyFleet(), {
      journey: journeyFixture(),
      live: liveFixture(),
      tripDetail: tripDetailFixture(),
    });
    renderMonitoreo();
    await openJourney(state);

    const card = await screen.findByTestId('monitoreo-trip-live', {}, { timeout: 5000 });
    expect(state.liveCalls).toBeGreaterThan(0);

    // 20:30 UTC es 14:30 en la zona de la instalación.
    await waitFor(
      () => expect(screen.getByTestId('trip-live-stop')).toHaveTextContent('Parada 3 · Materiales Pérez'),
      { timeout: 5000 },
    );
    expect(screen.getByTestId('trip-live-eta')).toHaveTextContent('14:30');
    // El ETA planeado de la parada se declara aparte y no se mueve (INV-10).
    expect(screen.getByTestId('trip-live-eta')).toHaveTextContent('plan 14:30');
    expect(screen.getByTestId('trip-live-delay')).toHaveTextContent('25 min');
    // La demora se mide contra el umbral de E02 y solo se destaca el exceso.
    expect(screen.getByTestId('trip-live-delay')).toHaveTextContent('umbral 20 min');
    expect(screen.getByTestId('trip-live-delay-excess')).toHaveTextContent(
      '5 min sobre el umbral',
    );
    expect(screen.getByTestId('trip-live-distance')).toHaveTextContent('12.0 km');
    expect(screen.getByTestId('trip-live-coverage')).toHaveTextContent('incompleta');
    expect(screen.getByTestId('trip-live-computed')).toHaveTextContent('14:05');
    expect(screen.getByTestId('trip-live-status')).toHaveTextContent('en curso');
    expect(within(card).getByText('Viaje V-02 en vivo')).toBeInTheDocument();
  });

  it('pinta el veredicto de cada viaje y el de la tarjeta viva (E05-REQ-56, E05-REQ-60)', async () => {
    const journey = journeyFixture();
    journey.trips[1] = {
      ...journey.trips[1]!,
      closeSource: 'manual',
      verdict: 'completo',
      coverageRatio: 0.82,
    };
    const state = mockMe('supervisor', journeyFleet(), {
      journey,
      live: liveFixture({ verdict: 'incompleto', coverageRatio: 0.5 }),
      tripDetail: tripDetailFixture(),
    });
    renderMonitoreo();
    await openJourney(state);

    // El viaje cerrado declara su veredicto, su disparador y su cobertura.
    const closedRow = await screen.findByTestId('journey-trip-1', {}, { timeout: 5000 });
    expect(within(closedRow).getByTestId('journey-trip-verdict-1')).toHaveTextContent(
      'completo · 82 %',
    );
    expect(within(closedRow).getByTestId('journey-trip-close-source-1')).toHaveTextContent(
      'cierre manual',
    );

    // Un viaje sin fila en `trip_verdicts` se muestra sin juzgar, no incompleto.
    const liveRow = screen.getByTestId('journey-trip-2');
    expect(within(liveRow).getByTestId('journey-trip-verdict-2')).toHaveTextContent('sin juzgar');

    // La tarjeta viva publica el veredicto guardado y su cobertura (AD-38).
    await waitFor(
      () => expect(screen.getByTestId('trip-live-verdict')).toHaveTextContent('incompleto'),
      { timeout: 5000 },
    );
    expect(screen.getByTestId('trip-live-coverage')).toHaveTextContent('50 %');
  });

  it('pinta la demora contra el umbral de E02 y no destaca la que está dentro (E05-REQ-46)', async () => {
    const state = mockMe('supervisor', journeyFleet(), {
      journey: journeyFixture(),
      live: liveFixture({ delayMinutes: 3 }),
      tripDetail: tripDetailFixture(),
    });
    renderMonitoreo();
    await openJourney(state);

    await waitFor(() => expect(state.liveCalls).toBe(1), { timeout: 5000 });
    const delay = await screen.findByTestId('trip-live-delay', {}, { timeout: 5000 });
    expect(delay).toHaveTextContent('3 min');
    expect(delay).toHaveTextContent('umbral 20 min');
    expect(screen.queryByTestId('trip-live-delay-excess')).toBeNull();
  });

  it('declara el estado que devuelve /live y deja de pintar las métricas fuera de curso (E05-REQ-44)', async () => {
    const state = mockMe('supervisor', journeyFleet(), {
      // La jornada todavía lo trae en curso; la lectura viva ya lo cerró.
      journey: journeyFixture(),
      live: liveFixture({ status: 'cerrado', etaAt: '2026-12-11T21:00:00.000Z' }),
      tripDetail: tripDetailFixture(),
    });
    renderMonitoreo();
    await openJourney(state);

    await waitFor(() => expect(state.liveCalls).toBe(1), { timeout: 5000 });
    expect(await screen.findByTestId('trip-live-status', {}, { timeout: 5000 })).toHaveTextContent(
      'cerrado',
    );
    expect(screen.getByTestId('trip-live-closed')).toHaveTextContent(
      'El viaje no está en curso: el ETA vivo no se calcula.',
    );
    // El ETA guardado ya no es una proyección vigente: no se pinta.
    expect(screen.queryByTestId('trip-live-eta')).toBeNull();
    expect(screen.queryByTestId('trip-live-delay')).toBeNull();
    expect(screen.queryByTestId('trip-live-distance')).toBeNull();
  });

  it('publica la cobertura del juicio fuera de curso (E05-REQ-56, E05-REQ-60)', async () => {
    const state = mockMe('supervisor', journeyFleet(), {
      journey: journeyFixture(),
      // La cobertura solo existe después del cierre: es la del veredicto guardado.
      live: liveFixture({ status: 'cerrado', verdict: 'incompleto', coverageRatio: 0.5 }),
      tripDetail: tripDetailFixture(),
    });
    renderMonitoreo();
    await openJourney(state);

    const coverage = await screen.findByTestId('trip-live-closed-coverage', {}, {
      timeout: 5000,
    });
    expect(coverage).toHaveTextContent('Cobertura 50 %');
    expect(screen.getByTestId('trip-live-verdict')).toHaveTextContent('incompleto');
  });

  it('relee la jornada cuando /live deja de estar en curso (E05-REQ-40)', async () => {
    const state = mockMe('supervisor', journeyFleet(), {
      journey: journeyFixture(),
      live: liveFixture(),
      tripDetail: tripDetailFixture(),
    });
    renderMonitoreo();
    const { source } = await openJourney(state);
    await waitFor(() => expect(state.liveCalls).toBe(1), { timeout: 5000 });
    expect(state.journeyCalls).toBe(1);

    // Un delta del flujo con la misma parada y el mismo estado no relee nada.
    act(() => {
      source.emit('trip', liveFixture({ seq: 32 }));
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(state.journeyCalls).toBe(1);

    // El flujo no emite cierres: es `/live` el que deja de decir `en_curso`
    // cuando la parada viva avanza y la tarjeta se relee.
    const closedTrips = journeyFixture().trips.map((trip) =>
      trip.tripId === JOURNEY_TRIP_ID
        ? { ...trip, status: 'cerrado' as const, closedAt: new Date().toISOString() }
        : trip,
    );
    state.journey = journeyFixture({ trips: closedTrips });
    state.live = liveFixture({ status: 'cerrado', seq: 41 });
    act(() => {
      source.emit('trip', liveFixture({ nextStopId: JOURNEY_STOP_2, seq: 40 }));
    });

    await waitFor(() => expect(state.journeyCalls).toBe(2), { timeout: 5000 });
    expect(await screen.findByTestId('trip-live-none', {}, { timeout: 5000 })).toHaveTextContent(
      'Sin viaje en curso en la jornada.',
    );
    expect(screen.queryByTestId('monitoreo-trip-live')).toBeNull();
  });

  it('relee el viaje en vivo al cambiar la parada viva y no por su propio seq (E05-REQ-45)', async () => {
    const state = mockMe('supervisor', journeyFleet(), {
      journey: journeyFixture(),
      live: liveFixture(),
      tripDetail: tripDetailFixture(),
    });
    renderMonitoreo();
    const { source } = await openJourney(state);

    await waitFor(() => expect(state.liveCalls).toBe(1), { timeout: 5000 });

    // El flujo no traía la parada: el primer delta que la declara sí obliga a
    // releer, porque el ETA guardado puede ser de otra parada.
    act(() => {
      source.emit('trip', liveFixture({ seq: 32 }));
    });
    await waitFor(() => expect(state.liveCalls).toBe(2), { timeout: 5000 });

    // Otro delta con la misma parada y un `seq` nuevo no dispara otra lectura:
    // si lo hiciera, el propio cálculo del ETA la reabriría en bucle.
    act(() => {
      source.emit('trip', liveFixture({ seq: 33 }));
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(state.liveCalls).toBe(2);

    // La parada avanzó: el ETA guardado es de otra parada y se relee en el acto.
    state.live = liveFixture({
      nextStopId: JOURNEY_STOP_2,
      etaAt: '2026-12-11T21:05:00.000Z',
      delayMinutes: 5,
      seq: 40,
    });
    act(() => {
      source.emit('trip', liveFixture({ nextStopId: JOURNEY_STOP_2, seq: 40 }));
    });
    await waitFor(() => expect(state.liveCalls).toBe(3), { timeout: 5000 });
    await waitFor(
      () =>
        expect(screen.getByTestId('trip-live-stop')).toHaveTextContent(
          'Parada 4 · Ferretería Sur',
        ),
      { timeout: 5000 },
    );
    expect(screen.getByTestId('trip-live-delay')).toHaveTextContent('5 min');
  });

  it('vuelve a pedir la jornada al cambiar la fecha', async () => {
    const state = mockMe('supervisor', journeyFleet(), { journey: journeyFixture() });
    renderMonitoreo();
    await openJourney(state);
    await screen.findByTestId('journey-timeline', {}, { timeout: 5000 });

    fireEvent.change(screen.getByTestId('journey-date'), {
      target: { value: '2026-12-10' },
    });

    await waitFor(() => expect(state.journeyCalls).toBe(2), { timeout: 5000 });
    expect(state.journeyDates[1]).toBe('2026-12-10');
  });

  it('parte la trayectoria donde hay un hueco de más de quince minutos (INV-9)', async () => {
    const journey = journeyFixture({
      trips: [],
      points: [
        { lat: 21.1, lng: -101.6, at: '2026-12-11T14:00:00.000Z', source: 'localizador', speedKmh: 30, valid: true },
        { lat: 21.11, lng: -101.6, at: '2026-12-11T14:05:00.000Z', source: 'localizador', speedKmh: 30, valid: true },
        // Cuatro horas después: no es recorrido, es un hueco sin telemetría.
        { lat: 21.4, lng: -101.6, at: '2026-12-11T18:05:00.000Z', source: 'localizador', speedKmh: 30, valid: true },
        { lat: 21.41, lng: -101.6, at: '2026-12-11T18:10:00.000Z', source: 'localizador', speedKmh: 30, valid: true },
      ],
      entries: [],
      summary: {
        pointCount: 4,
        distanceMeters: 2200,
        firstAt: '2026-12-11T14:00:00.000Z',
        lastAt: '2026-12-11T18:10:00.000Z',
      },
    });
    const state = mockMe('supervisor', journeyFleet(), { journey });
    renderMonitoreo();
    await openJourney(state);

    // Dos tramos dibujados en vez de una línea que une los extremos del hueco.
    await waitFor(
      () => expect(screen.getAllByTestId('journey-track')).toHaveLength(2),
      { timeout: 5000 },
    );
  });

  it('declara una unidad dada de baja en el panel (E05-REQ-40)', async () => {
    const journey = journeyFixture({
      unit: { id: JOURNEY_UNIT_ID, code: 'TEL-01', plate: 'TEL-01-PL', isActive: false },
    });
    const state = mockMe('supervisor', journeyFleet(), { journey });
    renderMonitoreo();
    await openJourney(state);

    expect(await screen.findByTestId('journey-inactive-unit', {}, { timeout: 5000 })).toHaveTextContent(
      'Unidad dada de baja: la jornada se conserva como historia.',
    );
  });

  it('muestra el vacío y el error de la jornada sin romper el tablero', async () => {    const empty = mockMe('supervisor', journeyFleet(), {
      journey: journeyFixture({ trips: [], points: [], entries: [], summary: { pointCount: 0, distanceMeters: 0, firstAt: null, lastAt: null } }),
    });
    renderMonitoreo();
    await openJourney(empty);
    expect(await screen.findByTestId('journey-empty', {}, { timeout: 5000 })).toHaveTextContent(
      'Sin actividad registrada ese día.',
    );
    // Sin viaje en curso no hay tarjeta viva ni lectura de ETA.
    expect(screen.getByTestId('trip-live-none')).toBeInTheDocument();
    expect(empty.liveCalls).toBe(0);
    // El tablero sigue en pie.
    expect(screen.getByTestId('unit-row-TEL-01')).toBeInTheDocument();
  });

  it('declara el error de la jornada y conserva la flota', async () => {
    const failing = mockMe('supervisor', journeyFleet(), { journey: journeyFixture() });
    failing.journeyFail = true;
    renderMonitoreo();
    await openJourney(failing);

    expect(await screen.findByTestId('journey-error', {}, { timeout: 5000 })).toHaveTextContent(
      'sin jornada',
    );
    expect(screen.queryByTestId('journey-timeline')).toBeNull();
    expect(screen.getByTestId('unit-row-TEL-01')).toBeInTheDocument();
  });

  it('abre la jornada al dueño en solo lectura (INV-15)', async () => {
    const state = mockMe('dueno', journeyFleet(), { journey: journeyFixture(), live: liveFixture() });
    renderMonitoreo();
    await openJourney(state);

    expect(await screen.findByTestId('journey-timeline', {}, { timeout: 5000 })).toBeInTheDocument();
    // El dueño ve la tarjeta; no hay acciones de despacho en la jornada.
    expect(await screen.findByTestId('monitoreo-trip-live', {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('rotula la presencia solo con preferencia y fix (INV-1, INV-9)', async () => {
    const journey = journeyFixture({
      trips: [],
      points: [],
      summary: { pointCount: 0, distanceMeters: 0, firstAt: null, lastAt: null },
      entries: [
        // Un localizador sin fix no define presencia aunque sea preferido.
        journeyEntry('punto', '2026-12-11T14:10:00.000Z', {
          source: 'localizador',
          preferred: true,
          valid: false,
        }),
        journeyEntry('punto', '2026-12-11T14:11:00.000Z', {
          source: 'telefono',
          preferred: true,
          valid: true,
        }),
      ],
    });
    const state = mockMe('supervisor', journeyFleet(), { journey });
    renderMonitoreo();
    await openJourney(state);

    const timeline = await screen.findByTestId('journey-timeline', {}, { timeout: 5000 });
    expect(within(timeline).getByText('localizador · corroboración · sin fix')).toBeInTheDocument();
    expect(within(timeline).getByText('telefono · presencia')).toBeInTheDocument();
  });

  it('conserva la última fecha cuando el selector queda vacío o pide el futuro (E05-REQ-40)', async () => {
    const state = mockMe('supervisor', journeyFleet(), { journey: journeyFixture() });
    renderMonitoreo();
    await openJourney(state);
    await screen.findByTestId('journey-timeline', {}, { timeout: 5000 });

    const today = getTodayInTimezone('America/Mexico_City');
    const input = screen.getByTestId('journey-date') as HTMLInputElement;
    expect(input.value).toBe(today);
    // El selector no ofrece días que todavía no ocurrieron.
    expect(input.max).toBe(today);

    fireEvent.change(input, { target: { value: '' } });
    fireEvent.change(input, { target: { value: '2999-01-01' } });
    await act(async () => {
      await Promise.resolve();
    });

    // Ninguna de las dos es una jornada consultable: no se pidió otra fecha.
    expect(state.journeyDates).toEqual([today]);
    expect(input.value).toBe(today);

    fireEvent.change(input, { target: { value: '2026-12-10' } });
    await waitFor(() => expect(state.journeyDates).toHaveLength(2), { timeout: 5000 });
    expect(state.journeyDates[1]).toBe('2026-12-10');
  });

  it('dispara el sondeo del vivo a su cadencia, lo pausa oculto y lo detiene fuera de curso (E05-REQ-45)', async () => {
    const state = mockMe('supervisor', journeyFleet(), {
      journey: journeyFixture(),
      live: liveFixture(),
      tripDetail: tripDetailFixture(),
    });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderMonitoreo();
      await openJourney(state);
      await waitFor(() => expect(state.liveCalls).toBe(1), { timeout: 5000 });

      // La cadencia base dispara la relectura sin que nadie toque la pantalla.
      await act(async () => {
        vi.advanceTimersByTime(LIVE_REFRESH_MS);
      });
      await waitFor(() => expect(state.liveCalls).toBe(2), { timeout: 5000 });

      // Con la pestaña oculta no se sondea.
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      await act(async () => {
        vi.advanceTimersByTime(LIVE_REFRESH_MS * 2);
      });
      expect(state.liveCalls).toBe(2);

      // Al volver, la lectura es inmediata en vez de esperar otra cadencia.
      Object.defineProperty(document, 'hidden', { configurable: true, value: false });
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await waitFor(() => expect(state.liveCalls).toBe(3), { timeout: 5000 });

      // El backend ya lo cerró: la siguiente lectura detiene el sondeo y relee
      // la jornada, que deja de traer el viaje en curso.
      const closedTrips = journeyFixture().trips.map((trip) =>
        trip.tripId === JOURNEY_TRIP_ID
          ? { ...trip, status: 'cerrado' as const, closedAt: new Date().toISOString() }
          : trip,
      );
      state.journey = journeyFixture({ trips: closedTrips });
      state.live = liveFixture({ status: 'cerrado', seq: 41 });
      await act(async () => {
        vi.advanceTimersByTime(LIVE_REFRESH_MS);
      });
      await waitFor(() => expect(state.liveCalls).toBe(4), { timeout: 5000 });
      await waitFor(
        () => expect(screen.queryByTestId('monitoreo-trip-live')).toBeNull(),
        { timeout: 5000 },
      );
      await act(async () => {
        vi.advanceTimersByTime(LIVE_REFRESH_MS * 4);
      });
      expect(state.liveCalls).toBe(4);
    } finally {
      delete (document as unknown as { hidden?: boolean }).hidden;
      vi.useRealTimers();
    }
  });

  it('duplica el retardo tras un fallo y limpia el error cuando la lectura vuelve (E05-REQ-45)', async () => {
    const state = mockMe('supervisor', journeyFleet(), {
      journey: journeyFixture(),
      tripDetail: tripDetailFixture(),
    });
    // La primera lectura falla: el backend no tiene el viaje.
    state.live = undefined;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderMonitoreo();
      await openJourney(state);
      await waitFor(() => expect(state.liveCalls).toBe(1), { timeout: 5000 });
      expect(await screen.findByText('sin viaje', {}, { timeout: 5000 })).toBeInTheDocument();

      // El retardo se duplicó: la cadencia base todavía no reintenta.
      await act(async () => {
        vi.advanceTimersByTime(LIVE_REFRESH_MS);
      });
      expect(state.liveCalls).toBe(1);

      state.live = liveFixture();
      await act(async () => {
        vi.advanceTimersByTime(LIVE_REFRESH_MS);
      });
      await waitFor(() => expect(state.liveCalls).toBe(2), { timeout: 5000 });
      // La lectura buena limpia el error: el panel no sigue diciendo que falla.
      await waitFor(
        () => expect(screen.queryByText('sin viaje')).toBeNull(),
        { timeout: 5000 },
      );
      expect(await screen.findByTestId('trip-live-eta', {}, { timeout: 5000 })).toHaveTextContent(
        '14:30',
      );
    } finally {
      vi.useRealTimers();
    }
  });
});