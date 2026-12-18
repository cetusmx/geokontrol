import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addCalendarDays, getTodayInTimezone } from '@geokontrol/core';
import type {
  DeviceBoardSummary,
  DeviceDailyLine,
  DeviceDailyLineItem,
  DeviceEscalation,
  Role,
} from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';
import { FakeEventSource, installFakeEventSource } from './fake-event-source.js';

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
const UNIT_2 = '01950000-0000-7000-8000-000000000102';
const DEVICE_1 = '01950000-0000-7000-8000-000000001001';
const DEVICE_2 = '01950000-0000-7000-8000-000000001002';
const ESC_1 = '01950000-0000-7000-8000-000000007001';
const ISO = '2026-12-18T02:05:00.000Z';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function roleUser(role: Role) {
  return {
    id: USER_ID,
    username: role === 'supervisor' ? 'm.lopez' : 'd.ramirez',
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

function makeItem(overrides: Partial<DeviceDailyLineItem> = {}): DeviceDailyLineItem {
  return {
    id: '01950000-0000-7000-8000-000000008001',
    closeDate: '2026-12-17',
    deviceId: DEVICE_1,
    unitId: UNIT_1,
    unit: { id: UNIT_1, code: 'U-04', plate: 'JHM-3350-D', isActive: true },
    imei: '356938035643811',
    lastSeenAt: null,
    lastSeenAgeSeconds: null,
    neverReported: true,
    escalated: true,
    ...overrides,
  };
}

function makeLine(overrides: Partial<DeviceDailyLine> = {}): DeviceDailyLine {
  const items = overrides.items ?? [
    makeItem(),
    makeItem({
      id: '01950000-0000-7000-8000-000000008002',
      deviceId: DEVICE_2,
      unitId: UNIT_2,
      unit: { id: UNIT_2, code: 'U-07', plate: 'GTO-1120-E', isActive: true },
      imei: '359633101234588',
      lastSeenAt: '2026-12-17T14:40:00.000Z',
      lastSeenAgeSeconds: 40800,
      neverReported: false,
      escalated: false,
    }),
  ];
  const itemCount = overrides.itemCount ?? items.length;
  const escalatedCount =
    overrides.escalatedCount ?? items.filter((item) => item.escalated).length;
  return {
    state: 'generada',
    closeDate: '2026-12-17',
    hasAnyLine: true,
    latestCloseDate: '2026-12-17',
    closeTime: '20:00',
    timezone: 'America/Mexico_City',
    scheduledCloseAt: '2026-12-18T02:00:00.000Z',
    closedAt: '2026-12-18T02:00:00.000Z',
    windowStart: '2026-12-17T02:00:00.000Z',
    generatedAt: ISO,
    itemCount,
    escalatedCount,
    empty: itemCount === 0,
    items,
    ...overrides,
  };
}

function makeEscalation(overrides: Partial<DeviceEscalation> = {}): DeviceEscalation {
  return {
    id: ESC_1,
    deviceId: DEVICE_1,
    unitId: UNIT_1,
    unit: { id: UNIT_1, code: 'U-04', plate: 'JHM-3350-D', isActive: true },
    imei: '356938035643811',
    closeDate: '2026-12-17',
    previousCloseDate: '2026-12-16',
    status: 'pendiente',
    createdAt: ISO,
    acknowledgedBy: null,
    acknowledgedAt: null,
    ...overrides,
  };
}

function boardSummary(overrides: Partial<DeviceBoardSummary> = {}): DeviceBoardSummary {
  const dailyLine = overrides.dailyLine ?? makeLine();
  return {
    serverTime: ISO,
    closeTime: '20:00',
    timezone: 'America/Mexico_City',
    dailyLine,
    pendingEscalations: overrides.pendingEscalations ?? [makeEscalation()],
    ...overrides,
  };
}

describe('E07-S3 Dispositivos - línea diaria y escalamiento (web)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('renders line, history, empty explicit line, escalations and supervisor inline acknowledgement', async () => {
    let escalations: DeviceEscalation[] = [makeEscalation()];
    const calls: Array<{ url: string; method: string }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      calls.push({ url, method });
      if (url.endsWith('/auth/me')) return mockMe('supervisor');
      if (url.includes('/devices/daily-line')) {
        if (url.includes('date=2026-12-16')) {
          return jsonResponse(
            makeLine({
              closeDate: '2026-12-16',
              latestCloseDate: '2026-12-17',
              items: [],
              itemCount: 0,
              escalatedCount: 0,
              empty: true,
            }),
          );
        }
        return jsonResponse(makeLine());
      }
      if (url.includes('/devices/escalations?')) {
        return jsonResponse({ items: escalations, serverTime: ISO });
      }
      if (url.endsWith(`/devices/escalations/${ESC_1}/ack`) && method === 'POST') {
        escalations = [
          makeEscalation({
            status: 'atendido',
            acknowledgedBy: { id: USER_ID, fullName: 'Supervisora López' },
            acknowledgedAt: ISO,
          }),
        ];
        return jsonResponse(escalations[0]);
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderAt('/dispositivos/linea-diaria?date=2026-12-17');

    await screen.findByRole('heading', { name: 'Línea diaria de equipos sin reporte' });
    const dateInput = await screen.findByLabelText('Fecha de cierre');
    expect((dateInput as HTMLInputElement).value).toBe('2026-12-17');
    expect(screen.getAllByText('Cierre de jornada: 20:00 · America/Mexico_City').length).toBeGreaterThan(0);
    expect(
      screen.getByText(
        'Fotografía del cierre · no se recalcula al abrir. Un punto atrasado posterior no reescribe esta línea.',
      ),
    ).toBeInTheDocument();
    const table = await screen.findByTestId('daily-line-items');
    expect(within(table).getByRole('columnheader', { name: 'Unidad' })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'IMEI' })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Última conexión' })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Antigüedad al cierre' })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Escalamiento' })).toBeInTheDocument();
    expect(within(table).getByText('356938035643811')).toBeInTheDocument();
    expect(within(table).getByText('Nunca reportó')).toBeInTheDocument();
    expect(within(table).getByText('Sin conexión previa')).toBeInTheDocument();
    expect(within(table).getByText('escalado')).toBeInTheDocument();

    expect(await screen.findByText('Escalado en las líneas del 16 y 17 dic 2026.')).toBeInTheDocument();
    expect(screen.getByText('pendiente de acuse')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /SMS|correo|push/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Marcar como atendido' }));
    expect(
      screen.getByText(/¿Marcar el aviso como atendido\? Se guardarán tu usuario y la hora del acuse\./),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirmar acuse' }));
    await screen.findByText(/Atendido por Supervisora López/);
    expect(screen.queryByRole('button', { name: 'Marcar como atendido' })).not.toBeInTheDocument();
    expect(calls.some((call) => call.method === 'POST' && call.url.endsWith(`/${ESC_1}/ack`))).toBe(true);

    // Selector histórico: consulta la fecha elegida y muestra vacío explícito.
    fireEvent.change(dateInput, { target: { value: '2026-12-16' } });
    await screen.findByText('Sin equipos sin reporte al cierre del 16 dic 2026.');
    expect(
      screen.getByText(/Una línea vacía es información, no ausencia de dato\./),
    ).toBeInTheDocument();
    expect(calls.some((call) => call.url.includes('/devices/daily-line?date=2026-12-16'))).toBe(true);
  });

  it('renders owner read-only escalations, no_generada history and error with Reintentar', async () => {
    let attempts = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/auth/me')) return mockMe('dueno');
      if (url.includes('/devices/daily-line')) {
        attempts += 1;
        if (attempts === 1) {
          return jsonResponse({ code: 'INTERNAL_ERROR', message: 'error' }, 500);
        }
        return jsonResponse(
          makeLine({
            state: 'no_generada',
            closeDate: '2026-12-15',
            hasAnyLine: true,
            latestCloseDate: '2026-12-17',
            closedAt: null,
            windowStart: null,
            generatedAt: null,
            itemCount: 0,
            escalatedCount: 0,
            empty: false,
            items: [],
            scheduledCloseAt: '2026-12-16T02:00:00.000Z',
          }),
        );
      }
      if (url.includes('/devices/escalations?')) {
        return jsonResponse({ items: [makeEscalation()], serverTime: ISO });
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderAt('/dispositivos/linea-diaria?date=2026-12-15');
    await screen.findByText('No se pudo cargar la línea diaria.');
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    await screen.findByText('No hay línea diaria para el 15 dic 2026.');
    expect(
      screen.getByText(
        'Solo el supervisor marca el aviso como atendido; el aviso es de solo lectura.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Marcar como atendido' })).not.toBeInTheDocument();
  });

  it('renders no history message when no line has ever been generated', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) return mockMe('dueno');
      if (url.includes('/devices/daily-line')) {
        return jsonResponse(
          makeLine({
            state: 'no_generada',
            closeDate: '2026-12-17',
            hasAnyLine: false,
            latestCloseDate: null,
            closedAt: null,
            windowStart: null,
            generatedAt: null,
            itemCount: 0,
            escalatedCount: 0,
            empty: false,
            items: [],
            scheduledCloseAt: '2026-12-18T02:00:00.000Z',
          }),
        );
      }
      if (url.includes('/devices/escalations?')) {
        return jsonResponse({ items: [], serverTime: ISO });
      }
      return jsonResponse({}, 404);
    });
    renderAt('/dispositivos/linea-diaria');
    await screen.findByText(/Aún no hay líneas diarias generadas\./);
    expect(screen.getByText('Sin escalamientos abiertos.')).toBeInTheDocument();
  });

  it('validates future date selection locally and shows schedule message before close', async () => {
    const calls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith('/auth/me')) return mockMe('supervisor');
      if (url.includes('/devices/daily-line')) return jsonResponse(makeLine());
      if (url.includes('/devices/escalations?')) {
        return jsonResponse({ items: [], serverTime: ISO });
      }
      return jsonResponse({}, 404);
    });
    const first = renderAt('/dispositivos/linea-diaria?date=2026-12-17');
    const input = await screen.findByLabelText('Fecha de cierre');
    await screen.findByTestId('daily-line-items');
    fireEvent.change(input, { target: { value: '2099-01-01' } });
    await screen.findByText('La fecha de cierre no puede ser futura.');
    expect((input as HTMLInputElement).value).toBe('2026-12-17');
    expect(calls.some((url) => url.includes('2099-01-01'))).toBe(false);
    first.unmount();

    const today = getTodayInTimezone('America/Mexico_City');
    const previous = addCalendarDays(today, -1);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) return mockMe('supervisor');
      if (url.includes('/devices/daily-line')) {
        return jsonResponse(
          makeLine({
            state: 'no_generada',
            closeDate: today,
            hasAnyLine: true,
            latestCloseDate: previous,
            closedAt: null,
            windowStart: null,
            generatedAt: null,
            itemCount: 0,
            escalatedCount: 0,
            empty: false,
            items: [],
            scheduledCloseAt: new Date(Date.now() + 60 * 60_000).toISOString(),
          }),
        );
      }
      if (url.includes('/devices/escalations?')) {
        return jsonResponse({ items: [], serverTime: ISO });
      }
      return jsonResponse({}, 404);
    });
    renderAt(`/dispositivos/linea-diaria?date=${today}`);
    await screen.findByText(
      /La línea del .* se genera con el cierre de jornada a las 20:00 \(America\/Mexico_City\)\./,
    );
  });

  it('shows escalation load and acknowledgement errors without false empty state and retries', async () => {
    let escalationsAttempt = 0;
    let ackAttempt = 0;
    let current = makeEscalation();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/auth/me')) return mockMe('supervisor');
      if (url.includes('/devices/daily-line')) return jsonResponse(makeLine());
      if (url.includes('/devices/escalations?')) {
        escalationsAttempt += 1;
        if (escalationsAttempt === 1) {
          return jsonResponse({ code: 'INTERNAL_ERROR', message: 'fallo' }, 500);
        }
        return jsonResponse({ items: [current], serverTime: ISO });
      }
      if (url.endsWith(`/devices/escalations/${ESC_1}/ack`) && method === 'POST') {
        ackAttempt += 1;
        if (ackAttempt === 1) {
          return jsonResponse({ code: 'INTERNAL_ERROR', message: 'fallo' }, 500);
        }
        current = makeEscalation({
          status: 'atendido',
          acknowledgedBy: { id: USER_ID, fullName: 'Supervisora López' },
          acknowledgedAt: ISO,
        });
        return jsonResponse(current);
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderAt('/dispositivos/linea-diaria');
    await screen.findByText('No se pudieron cargar los avisos de escalamiento.');
    expect(screen.queryByText('Sin escalamientos abiertos.')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    await screen.findByRole('button', { name: 'Marcar como atendido' });

    await user.click(screen.getByRole('button', { name: 'Marcar como atendido' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar acuse' }));
    await screen.findByText('No se pudo marcar el aviso como atendido.');
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    await screen.findByText(/Atendido por Supervisora López/);
  });
});

function renderMonitoreo() {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={['/monitoreo']}>
        <AppRoutes />
      </MemoryRouter>
    </AuthProvider>,
  );
}

function mockBoardFetch(
  role: Role,
  state: {
    summary: DeviceBoardSummary | null;
    fail?: boolean;
    boardCalls?: number;
    ackCalls?: number;
  },
) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    if (url.endsWith('/auth/me')) return mockMe(role);
    if (url.endsWith('/telemetry/units')) {
      return jsonResponse({ units: [], serverTime: ISO, seq: 1 });
    }
    if (url.endsWith('/telemetry/alerts')) {
      return jsonResponse({ items: [], counts: { activa: 0 } });
    }
    if (url.includes('/devices/board-summary')) {
      state.boardCalls = (state.boardCalls ?? 0) + 1;
      if (state.fail || state.summary === null) {
        return jsonResponse({ code: 'INTERNAL_ERROR', message: 'sin resumen' }, 500);
      }
      return jsonResponse(state.summary);
    }
    if (url.includes('/devices/escalations/') && url.endsWith('/ack') && method === 'POST') {
      state.ackCalls = (state.ackCalls ?? 0) + 1;
      const id = url.split('/devices/escalations/')[1]!.split('/')[0]!;
      const current = state.summary?.pendingEscalations.find((entry) => entry.id === id);
      const updated = makeEscalation({
        ...(current ?? {}),
        id,
        status: 'atendido',
        acknowledgedBy: { id: USER_ID, fullName: 'Supervisora López' },
        acknowledgedAt: ISO,
      });
      if (state.summary) {
        state.summary = {
          ...state.summary,
          pendingEscalations: state.summary.pendingEscalations.filter((entry) => entry.id !== id),
        };
      }
      return jsonResponse(updated);
    }
    return jsonResponse({}, 404);
  });
}

describe('E07-S3 tablero /monitoreo - tarjeta compacta y franja de escalamiento', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    installFakeEventSource();
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => false,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete (document as unknown as { hidden?: boolean }).hidden;
  });

  it('shows supervisor banner, compact card limited to 5 rows, link and inline ack without new SSE', async () => {
    const manyItems = Array.from({ length: 6 }, (_, index) =>
      makeItem({
        id: `01950000-0000-7000-8000-000000009${String(index).padStart(3, '0')}`,
        deviceId: `01950000-0000-7000-8000-000000002${String(index).padStart(3, '0')}`,
        imei: `3569380356438${String(index).padStart(2, '0')}`,
        unit: {
          id: `01950000-0000-7000-8000-000000001${String(index).padStart(3, '0')}`,
          code: `U-0${index + 1}`,
          plate: 'PL',
          isActive: true,
        },
        escalated: index === 0,
      }),
    );
    const state: {
      summary: DeviceBoardSummary | null;
      boardCalls?: number;
      ackCalls?: number;
    } = {
      summary: boardSummary({ dailyLine: makeLine({ items: manyItems, itemCount: 6 }) }),
    };
    mockBoardFetch('supervisor', state);

    const user = userEvent.setup();
    renderMonitoreo();

    await screen.findByText(/17 dic 2026 · Cierre 20:00 · America\/Mexico_City · 6 equipos/);
    const card = screen.getByTestId('devices-daily-line-card');
    expect(within(card).getByRole('heading', { name: 'Línea diaria de equipos sin reporte' })).toBeInTheDocument();
    expect(within(card).getAllByTestId(/^monitor-daily-line-row-/)).toHaveLength(5);
    expect(within(card).getByRole('link', { name: 'Ver todos (6)' })).toHaveAttribute(
      'href',
      '/dispositivos/linea-diaria?date=2026-12-17',
    );
    expect(within(card).getByRole('link', { name: 'Ver línea completa' })).toHaveAttribute(
      'href',
      '/dispositivos/linea-diaria?date=2026-12-17',
    );

    const banner = await screen.findByTestId('devices-escalation-banner');
    expect(banner).toHaveAttribute('aria-label', 'Aviso de escalamiento');
    expect(banner).toHaveTextContent('Equipos sin reporte dos días consecutivos');
    expect(banner).toHaveTextContent('líneas del 16 y 17 dic 2026');
    expect(banner).toHaveTextContent('pendiente de acuse');
    expect(banner).toHaveTextContent('Sin SMS, correo ni push.');

    await user.click(within(banner).getByRole('button', { name: 'Marcar como atendido' }));
    expect(
      within(banner).getByText(/¿Marcar el aviso como atendido\?/),
    ).toBeInTheDocument();
    await user.click(within(banner).getByRole('button', { name: 'Confirmar acuse' }));
    await waitFor(() => expect(screen.queryByTestId('devices-escalation-banner')).toBeNull());
    expect(state.ackCalls).toBe(1);
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(FakeEventSource.instances[0]!.url).toContain('/telemetry/stream');
  });

  it('shows owner read-only banner and card without acknowledgement controls', async () => {
    const state: { summary: DeviceBoardSummary | null } = { summary: boardSummary() };
    mockBoardFetch('dueno', state);
    renderMonitoreo();
    const banner = await screen.findByTestId('devices-escalation-banner');
    expect(banner).toHaveTextContent('Solo el supervisor marca el aviso como atendido.');
    expect(within(banner).queryByRole('button', { name: 'Marcar como atendido' })).toBeNull();
    const card = await screen.findByTestId('devices-daily-line-card');
    expect(card).toHaveTextContent('356938035643811');
  });

  it('shows explicit empty and no_generada board states', async () => {
    const state: { summary: DeviceBoardSummary | null } = {
      summary: boardSummary({
        dailyLine: makeLine({ items: [], itemCount: 0, escalatedCount: 0, empty: true }),
        pendingEscalations: [],
      }),
    };
    mockBoardFetch('dueno', state);
    const first = renderMonitoreo();
    await screen.findByText('Sin equipos sin reporte al cierre del 17 dic 2026.');
    expect(screen.queryByTestId('devices-escalation-banner')).toBeNull();
    first.unmount();

    state.summary = boardSummary({
      dailyLine: makeLine({
        state: 'no_generada',
        closeDate: '2026-12-17',
        closedAt: null,
        windowStart: null,
        generatedAt: null,
        itemCount: 0,
        escalatedCount: 0,
        empty: false,
        items: [],
        scheduledCloseAt: '2026-12-18T02:00:00.000Z',
      }),
      pendingEscalations: [],
    });
    renderMonitoreo();
    await screen.findByText(
      'La línea de hoy se genera con el cierre de jornada a las 20:00 (America/Mexico_City).',
    );
  });

  it('shows initial board summary error with Reintentar and recovers on retry', async () => {
    const state: { summary: DeviceBoardSummary | null; fail?: boolean } = {
      summary: boardSummary({ pendingEscalations: [] }),
      fail: true,
    };
    mockBoardFetch('supervisor', state);
    const user = userEvent.setup();
    renderMonitoreo();
    await screen.findByText('No se pudo cargar la línea diaria.');
    expect(screen.queryByText('Cargando línea diaria…')).not.toBeInTheDocument();
    state.fail = false;
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    await screen.findByText('356938035643811');
  });

  it('shows loading and error with Reintentar, keeps last reading, poll 60 s visible, pauses hidden and rereads on focus', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let visibility: DocumentVisibilityState = 'visible';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => visibility === 'hidden',
    });
    let resolveFirst: ((response: Response) => void) | null = null;
    let boardCalls = 0;
    let failNext = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) return mockMe('supervisor');
      if (url.endsWith('/telemetry/units')) {
        return jsonResponse({ units: [], serverTime: ISO, seq: 1 });
      }
      if (url.endsWith('/telemetry/alerts')) {
        return jsonResponse({ items: [], counts: { activa: 0 } });
      }
      if (url.includes('/devices/board-summary')) {
        boardCalls += 1;
        if (boardCalls === 1) {
          return new Promise<Response>((resolve) => {
            resolveFirst = resolve;
          });
        }
        if (failNext) {
          failNext = false;
          return jsonResponse({ code: 'INTERNAL_ERROR', message: 'fallo' }, 500);
        }
        return jsonResponse(boardSummary({ pendingEscalations: [] }));
      }
      return jsonResponse({}, 404);
    });

    renderMonitoreo();
    expect(await screen.findByText('Cargando línea diaria…')).toBeInTheDocument();
    await waitFor(() => expect(boardCalls).toBe(1));
    resolveFirst!(jsonResponse(boardSummary({ pendingEscalations: [] })));
    await screen.findByText('356938035643811');
    const card = screen.getByTestId('devices-daily-line-card');
    expect(card).toHaveTextContent('356938035643811');
    expect(boardCalls).toBe(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    await waitFor(() => expect(boardCalls).toBe(2));

    failNext = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    await screen.findByText('No se pudo cargar la línea diaria.');
    expect(screen.getByTestId('devices-daily-line-card')).toHaveTextContent('356938035643811');
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() =>
      expect(screen.queryByText('No se pudo cargar la línea diaria.')).not.toBeInTheDocument(),
    );
    expect(boardCalls).toBe(4);

    visibility = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000);
    });
    expect(boardCalls).toBe(4);

    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(boardCalls).toBe(5));

    window.dispatchEvent(new Event('focus'));
    await waitFor(() => expect(boardCalls).toBe(6));
  });
});
