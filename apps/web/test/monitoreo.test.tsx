import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import type { StreamSnapshot, UnitLive } from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';
import { MonitoreoPage } from '../src/pages/MonitoreoPage.js';
import { FakeEventSource, installFakeEventSource } from './fake-event-source.js';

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

function mockMe(role: 'supervisor' | 'dueno' | 'vendedor' = 'supervisor') {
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
    return jsonResponse({}, 404);
  });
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
});
