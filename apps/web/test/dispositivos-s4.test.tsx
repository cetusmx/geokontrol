import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  DeviceEligibleTrip,
  DeviceFixtureExport,
  DeviceGateResponse,
  Role,
} from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';

vi.mock('@vis.gl/react-google-maps', async () => {
  const ReactModule = await import('react');
  const wrap = (props: { children?: unknown }) =>
    ReactModule.createElement('div', null, props.children as never);
  return {
    APIProvider: wrap,
    Map: wrap,
    AdvancedMarker: () => null,
    Polyline: () => null,
    useMap: () => ({ setCenter: vi.fn(), setZoom: vi.fn(), fitBounds: vi.fn() }),
    useMapsLibrary: () => ({ LatLngBounds: class {} }),
  };
});

const USER_ID = '01950000-0000-7000-8000-000000000001';
const UNIT_1 = '01950000-0000-7000-8000-000000000101';
const TRIP_ID = '01950000-0000-7000-8000-000000006001';
const ROUTE_ID = '01950000-0000-7000-8000-000000006101';
const EXPORT_ID = '01950000-0000-7000-8000-000000006201';
const ISO = '2026-12-18T16:40:00.000Z';
const HASH = '9f2c1a7e'.padEnd(64, 'a');

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function readBlobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

function roleUser(role: Role) {
  return {
    id: USER_ID,
    username:
      role === 'supervisor'
        ? 'm.lopez'
        : role === 'dueno'
          ? 'd.ramirez'
          : role === 'administrador'
            ? 'r.ortega'
            : 'v.ventas',
    fullName: role === 'supervisor' ? 'Supervisora López' : 'Dueña Ramírez',
    role,
    mustChangePassword: false,
  };
}

function mockMe(role: Role) {
  return jsonResponse({
    user: roleUser(role),
    companyConfigured: true,
    distributionCenter: { lat: 21.10421, lng: -101.62184 },
  });
}

function renderAt(initialRoute: string) {
  window.history.pushState({}, '', initialRoute);
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={[initialRoute]}>
        <AppRoutes />
      </MemoryRouter>
    </AuthProvider>,
  );
}

function makeLastExport(overrides: Partial<DeviceFixtureExport> = {}): DeviceFixtureExport {
  return {
    id: EXPORT_ID,
    tripId: TRIP_ID,
    unitId: UNIT_1,
    routeVersionId: ROUTE_ID,
    schemaName: 'geokontrol.trace-fixture',
    schemaVersion: 1,
    filename: 'traza-real-V42-v1.json',
    sha256Hex: HASH,
    byteSize: 1234,
    exportedBy: { id: USER_ID, fullName: 'Supervisora López' },
    exportedAt: ISO,
    gateOpenAtExport: true,
    ...overrides,
  };
}

function makeGate(
  options: {
    gateOpen?: boolean;
    reportingStatus?: 'verde' | 'rojo';
    reportingUnits?: number;
    continuityStatus?: 'verde' | 'rojo';
    completeTrips?: number;
    nonExcludedTrips?: number;
    defectsStatus?: 'verde' | 'rojo';
    correctedUnits?: number;
    reviewedUnits?: number;
    captureStatus?: 'pendiente' | 'exportada';
    lastExport?: DeviceFixtureExport | null;
  } = {},
): DeviceGateResponse {
  const reportingStatus = options.reportingStatus ?? 'verde';
  const continuityStatus = options.continuityStatus ?? 'verde';
  const defectsStatus = options.defectsStatus ?? 'verde';
  const reportingUnits = options.reportingUnits ?? 10;
  const nonExcludedTrips = options.nonExcludedTrips ?? 3;
  const completeTrips = options.completeTrips ?? nonExcludedTrips;
  const correctedUnits = options.correctedUnits ?? 1;
  const reviewedUnits = options.reviewedUnits ?? 10;
  const captureStatus = options.captureStatus ?? 'pendiente';
  const lastExport = options.lastExport ?? null;
  return {
    phase: 'fase_1',
    phaseLabel: 'Fase 1',
    gateOpen:
      options.gateOpen ??
      (reportingStatus === 'verde' &&
        continuityStatus === 'verde' &&
        defectsStatus === 'verde'),
    readAt: ISO,
    signals: {
      reportingUnits: {
        status: reportingStatus,
        reportingUnits,
        cohortUnits: 10,
        targetUnits: 10,
        denominator: 10,
        ratio: reportingUnits / 10,
        thresholdLabel: '10 de 10 en Fase 1',
        source: 'unit_reporting',
        detail: `${reportingUnits} de 10 unidades de la cohorte con reporte en las últimas 24 h.`,
      },
      continuity: {
        status: continuityStatus,
        totalTrips: nonExcludedTrips,
        excludedTrips: 0,
        nonExcludedTrips,
        completeTrips,
        incompleteTrips: nonExcludedTrips - completeTrips,
        missingVerdictTrips: 0,
        ratio: nonExcludedTrips > 0 ? completeTrips / nonExcludedTrips : null,
        thresholdLabel: 'Todos los viajes no excluidos con veredicto completo',
        source: 'trip_verdicts',
        detail: `${completeTrips} de ${nonExcludedTrips} viajes no excluidos con veredicto completo.`,
      },
      installationDefects: {
        status: defectsStatus,
        correctedUnits,
        reviewedUnits,
        ratio: reviewedUnits > 0 ? correctedUnits / reviewedUnits : null,
        thresholdRatio: 0.1,
        thresholdLabel: '<= 1 de 10',
        source: 'device_reviews',
        detail: `${correctedUnits} de ${reviewedUnits} unidades de la cohorte corregidas en la revisión del mismo día.`,
      },
    },
    capture: {
      status: captureStatus,
      exportCount: lastExport ? 1 : 0,
      lastExport,
    },
    settings: {
      dayCloseTime: '20:00',
      timezone: 'America/Mexico_City',
      cityRadiusKm: 100,
      gatePhase: 'fase_1',
      updatedAt: null,
      updatedByName: null,
    },
  };
}

function makeEligible(
  overrides: Partial<DeviceEligibleTrip> = {},
): DeviceEligibleTrip {
  return {
    tripId: TRIP_ID,
    tripNumber: 42,
    operationalDate: '2026-12-17',
    unit: { id: UNIT_1, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
    closedAt: '2026-12-17T23:10:00.000Z',
    closeSource: 'manual',
    verdict: 'completo',
    evaluatedAt: '2026-12-17T23:15:00.000Z',
    frozenAt: null,
    exported: false,
    exportCount: 0,
    lastExportedAt: null,
    ...overrides,
  };
}

describe('E07-S4 Puerta Fase 1, semáforo y fixture (web)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('supervisor ve semáforo abierto, exporta fixture, descarga y refresca el registro', async () => {
    let gate = makeGate();
    const calls: Array<{ url: string; method: string; body?: string }> = [];
    let eligible = [makeEligible()];
    const exportedBody = JSON.stringify({ schema: 'geokontrol.trace-fixture', schemaVersion: 1 });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      calls.push({ url, method, body: typeof init?.body === 'string' ? init.body : undefined });
      if (url.endsWith('/auth/me')) return mockMe('supervisor');
      if (url.includes('/devices/gate/eligible-trips')) {
        return jsonResponse({ items: eligible });
      }
      if (url.endsWith('/devices/gate') && method === 'GET') {
        return jsonResponse(gate);
      }
      if (url.endsWith('/devices/gate/fixtures') && method === 'POST') {
        const lastExport = makeLastExport();
        gate = makeGate({
          captureStatus: 'exportada',
          lastExport,
        });
        eligible = [makeEligible({ exported: true, exportCount: 1, lastExportedAt: ISO })];
        return new Response(exportedBody, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Disposition': 'attachment; filename="traza-real-V42-v1.json"',
            'X-Geokontrol-Export-Id': EXPORT_ID,
            'X-Geokontrol-Sha256': HASH,
          },
        });
      }
      return jsonResponse({}, 404);
    });
    let capturedBlob: Blob | null = null;
    const createObjectURL = vi.fn((blob: Blob) => {
      capturedBlob = blob;
      return 'blob:traza-real';
    });
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: revokeObjectURL,
    });
    let clickedAnchor: HTMLAnchorElement | null = null;
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        clickedAnchor = this;
      });

    const user = userEvent.setup();
    renderAt('/dispositivos/puerta-fase-1');

    await screen.findByText('Puerta entre fases · Fase 1');
    expect(screen.getByRole('heading', { name: 'Puerta Fase 1' })).toBeInTheDocument();
    expect(screen.getByText('Abierta: las tres señales están en verde.')).toBeInTheDocument();
    expect(screen.getByText('abierta')).toBeInTheDocument();
    expect(screen.getAllByText('solo lectura').length).toBeGreaterThan(0);
    expect(screen.getAllByText('en verde')).toHaveLength(3);

    const signals = screen.getByTestId('gate-signals');
    expect(within(signals).getByText('Unidades reportando (KR-3.1)')).toBeInTheDocument();
    expect(within(signals).getByText('10 de 10')).toBeInTheDocument();
    expect(within(signals).getByText('Veredicto de continuidad')).toBeInTheDocument();
    expect(within(signals).getByText('3 de 3 viajes')).toBeInTheDocument();
    expect(within(signals).getByText('Defectos de instalación corregidos')).toBeInTheDocument();
    expect(within(signals).getByText('1 de 10 unidades corregidas')).toBeInTheDocument();
    expect(within(signals).getByText(/Leído de unit_reporting de E05/)).toBeInTheDocument();
    expect(within(signals).getByText(/Leído de trip_verdicts de E05/)).toBeInTheDocument();
    expect(within(signals).getByText(/Revisión del mismo día de E07\./)).toBeInTheDocument();

    expect(screen.getByText('Estado de compuerta E08: pendiente')).toBeInTheDocument();
    expect(screen.getByText('captura pendiente')).toBeInTheDocument();
    const select = screen.getByLabelText(/Viaje elegible/) as HTMLSelectElement;
    expect(select.value).toBe(TRIP_ID);
    expect(
      screen.getByRole('option', {
        name: 'V-42 · U-01 · 17 dic 2026 · veredicto completo',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Solo se puede exportar un viaje cerrado con veredicto completo.'),
    ).toBeInTheDocument();
    const exportButton = screen.getByRole('button', { name: 'Exportar fixture' });
    expect(exportButton).toBeEnabled();

    await user.click(exportButton);

    await screen.findByText('Fixture exportado:');
    expect(
      screen.getByText(/descargado\. Se registraron viaje, autor, hora y huella/),
    ).toBeInTheDocument();
    expect(screen.getAllByText('traza-real-V42-v1.json').length).toBeGreaterThan(0);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(capturedBlob).not.toBeNull();
    expect(await readBlobText(capturedBlob!)).toBe(exportedBody);
    expect(clickedAnchor?.download).toBe('traza-real-V42-v1.json');
    expect(clickedAnchor?.getAttribute('href')).toBe('blob:traza-real');
    expect(
      calls.some(
        (call) =>
          call.method === 'POST' &&
          call.url.endsWith('/devices/gate/fixtures') &&
          call.body === JSON.stringify({ tripId: TRIP_ID }),
      ),
    ).toBe(true);

    await screen.findByText('Estado de compuerta E08: exportada');
    expect(screen.getByText('exportada')).toBeInTheDocument();
    expect(screen.getByText('Registro de exportación')).toBeInTheDocument();
    expect(screen.getByText('Supervisora López')).toBeInTheDocument();
    expect(screen.getByText(HASH)).toBeInTheDocument();
    expect(screen.getByText(/no modifica telemetría, ruta planeada ni veredicto/)).toBeInTheDocument();
    expect(screen.getByText(/entregable de E07 que desbloquea E08-S1 y E08/)).toBeInTheDocument();
  });

  it('dueño lee semáforo y registro en solo lectura sin selector ni exportación', async () => {
    const calls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith('/auth/me')) return mockMe('dueno');
      if (url.endsWith('/devices/gate')) return jsonResponse(makeGate({ captureStatus: 'exportada', lastExport: makeLastExport() }));
      if (url.includes('/devices/gate/eligible-trips')) {
        return jsonResponse({ code: 'FORBIDDEN', message: 'forbidden' }, 403);
      }
      return jsonResponse({}, 404);
    });

    renderAt('/dispositivos/puerta-fase-1');
    await screen.findByText('Puerta entre fases · Fase 1');
    expect(screen.getAllByText('solo lectura').length).toBeGreaterThan(0);
    expect(screen.getAllByText('en verde')).toHaveLength(3);
    expect(screen.getByText('Registro de exportación')).toBeInTheDocument();
    expect(screen.getByText('traza-real-V42-v1.json')).toBeInTheDocument();
    expect(screen.getByText(HASH)).toBeInTheDocument();
    expect(
      screen.getByText(
        'Solo el supervisor exporta el fixture. El estado y el registro son de solo lectura para el dueño.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Exportar fixture' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Viaje elegible/)).not.toBeInTheDocument();
    expect(screen.queryByText('Viaje elegible *')).not.toBeInTheDocument();
    expect(calls.some((url) => url.includes('/devices/gate/eligible-trips'))).toBe(false);
  });

  it('muestra puerta cerrada, señal en rojo y estado sin viajes elegibles', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) return mockMe('supervisor');
      if (url.endsWith('/devices/gate')) {
        return jsonResponse(
          makeGate({
            reportingStatus: 'rojo',
            reportingUnits: 9,
            gateOpen: false,
          }),
        );
      }
      if (url.includes('/devices/gate/eligible-trips')) return jsonResponse({ items: [] });
      return jsonResponse({}, 404);
    });

    renderAt('/dispositivos/puerta-fase-1');
    await screen.findByText('Puerta entre fases · Fase 1');
    expect(screen.getByText('cerrada')).toBeInTheDocument();
    expect(
      screen.getByText('Cerrada: falta que las tres señales estén en verde.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Pendiente: unidades reportando (9 de 10).')).toBeInTheDocument();
    expect(screen.getByText('en rojo')).toBeInTheDocument();
    expect(screen.getAllByText('en verde')).toHaveLength(2);
    expect(
      screen.getByText(/Sin viajes cerrados con veredicto completo disponibles\./),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exportar fixture' })).toBeDisabled();
    expect(screen.queryByText('Registro de exportación')).not.toBeInTheDocument();
  });

  it('muestra carga, error con Reintentar y error de exportación sin perder selección', async () => {
    let gateAttempt = 0;
    let exportAttempt = 0;
    let releaseGate: (() => void) | null = null;
    const firstGate = new Promise<Response>((resolve) => {
      releaseGate = () =>
        resolve(jsonResponse(makeGate()));
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/auth/me')) return mockMe('supervisor');
      if (url.endsWith('/devices/gate') && method === 'GET') {
        gateAttempt += 1;
        if (gateAttempt === 1) return firstGate;
        return jsonResponse(makeGate());
      }
      if (url.includes('/devices/gate/eligible-trips')) {
        return jsonResponse({ items: [makeEligible()] });
      }
      if (url.endsWith('/devices/gate/fixtures') && method === 'POST') {
        exportAttempt += 1;
        return jsonResponse(
          {
            code: 'DEVICE_TRIP_NOT_ELIGIBLE',
            message: 'Solo se puede exportar un viaje cerrado con veredicto completo.',
          },
          exportAttempt === 1 ? 409 : 500,
        );
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderAt('/dispositivos/puerta-fase-1');
    expect(await screen.findByText('Cargando puerta Fase 1…')).toBeInTheDocument();
    await waitFor(() => expect(releaseGate).not.toBeNull());
    releaseGate!();
    await screen.findByText('Abierta: las tres señales están en verde.');

    await user.click(screen.getByRole('button', { name: 'Exportar fixture' }));
    await screen.findByText(
      'No se exportó el fixture: Solo se puede exportar un viaje cerrado con veredicto completo.',
    );
    expect((screen.getByLabelText(/Viaje elegible/) as HTMLSelectElement).value).toBe(TRIP_ID);
    expect(screen.getByText('captura pendiente')).toBeInTheDocument();
    expect(exportAttempt).toBe(1);
  });

  it('muestra error de viajes elegibles y permite reintentar sin perder la puerta', async () => {
    let eligibleAttempts = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) return mockMe('supervisor');
      if (url.endsWith('/devices/gate')) return jsonResponse(makeGate());
      if (url.includes('/devices/gate/eligible-trips')) {
        eligibleAttempts += 1;
        if (eligibleAttempts === 1) {
          return jsonResponse({ code: 'INTERNAL_ERROR', message: 'fallo' }, 500);
        }
        return jsonResponse({ items: [makeEligible()] });
      }
      return jsonResponse({}, 404);
    });
    const user = userEvent.setup();
    renderAt('/dispositivos/puerta-fase-1');
    await screen.findByText('Abierta: las tres señales están en verde.');
    await screen.findByText(/No se pudieron cargar los viajes elegibles\./);
    expect(screen.getByRole('button', { name: 'Exportar fixture' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    await screen.findByRole('option', {
      name: 'V-42 · U-01 · 17 dic 2026 · veredicto completo',
    });
    expect(screen.getByRole('button', { name: 'Exportar fixture' })).toBeEnabled();
    expect(eligibleAttempts).toBe(2);
  });

  it('redirige a login si la exportación responde 401 y a cambio de contraseña si responde 403', async () => {
    const cases: Array<{
      status: number;
      body: { code: string; message: string };
      expected: string;
    }> = [
      {
        status: 401,
        body: { code: 'UNAUTHORIZED', message: 'La sesión expiró.' },
        expected: 'Iniciar sesión',
      },
      {
        status: 403,
        body: { code: 'PASSWORD_CHANGE_REQUIRED', message: 'Debes cambiar tu contraseña.' },
        expected: 'Define tu nueva contraseña',
      },
    ];
    for (const entry of cases) {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        if (url.endsWith('/auth/me')) return mockMe('supervisor');
        if (url.endsWith('/devices/gate')) return jsonResponse(makeGate());
        if (url.includes('/devices/gate/eligible-trips')) {
          return jsonResponse({ items: [makeEligible()] });
        }
        if (url.endsWith('/devices/gate/fixtures') && method === 'POST') {
          return jsonResponse(entry.body, entry.status);
        }
        return jsonResponse({}, 404);
      });
      const user = userEvent.setup();
      const view = renderAt('/dispositivos/puerta-fase-1');
      await screen.findByText('Abierta: las tres señales están en verde.');
      await user.click(screen.getByRole('button', { name: 'Exportar fixture' }));
      expect((await screen.findAllByText(entry.expected)).length).toBeGreaterThan(0);
      view.unmount();
      vi.restoreAllMocks();
    }
  });

  it('muestra error de carga y reintenta la lectura de la puerta', async () => {
    let attempts = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) return mockMe('supervisor');
      if (url.endsWith('/devices/gate')) {
        attempts += 1;
        if (attempts === 1) return jsonResponse({ code: 'INTERNAL_ERROR', message: 'fallo' }, 500);
        return jsonResponse(makeGate());
      }
      if (url.includes('/devices/gate/eligible-trips')) return jsonResponse({ items: [makeEligible()] });
      return jsonResponse({}, 404);
    });
    const user = userEvent.setup();
    renderAt('/dispositivos/puerta-fase-1');
    await screen.findByText('No se pudo cargar la puerta Fase 1.');
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    await screen.findByText('Abierta: las tres señales están en verde.');
    expect(attempts).toBe(2);
  });

  it('muestra sin permiso si la API responde 403 y redirige a vendedor/administrador', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) return mockMe('supervisor');
      if (url.endsWith('/devices/gate')) {
        return jsonResponse({ code: 'FORBIDDEN', message: 'forbidden' }, 403);
      }
      if (url.includes('/devices/gate/eligible-trips')) {
        return jsonResponse({ code: 'FORBIDDEN', message: 'forbidden' }, 403);
      }
      return jsonResponse({}, 404);
    });
    const { unmount } = renderAt('/dispositivos/puerta-fase-1');
    await screen.findByText(/Sin permiso para Dispositivos\./);
    expect(screen.queryByRole('heading', { name: 'Puerta Fase 1' })).not.toBeInTheDocument();
    unmount();
    vi.restoreAllMocks();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) return mockMe('administrador');
      if (url.includes('/admin/users')) return jsonResponse({ items: [], nextCursor: null });
      return jsonResponse({}, 404);
    });
    renderAt('/dispositivos/puerta-fase-1');
    expect((await screen.findAllByText('Cuentas y roles')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Puerta entre fases · Fase 1')).not.toBeInTheDocument();
  });
});
