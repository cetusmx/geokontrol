import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { getTodayInTimezone, type AnalysisSummaryPayload, type AnalysisTripDetail, type AnalysisTripListItem, type Role } from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';

const USER_ID = '01950000-0000-7000-8000-000000000001';
const UNIT_ID = '01950000-0000-7000-8000-000000000101';
const TRIP_ID = '01950000-0000-7000-8000-000000000201';
const STOP_ID = '01950000-0000-7000-8000-000000000301';
const ORDER_ID = '01950000-0000-7000-8000-000000000401';
const SPECIAL_ID = '01950000-0000-7000-8000-000000000302';
const ROUTE_ID = '01950000-0000-7000-8000-000000000501';
const DAY = '2026-12-16';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function roleUser(role: Role) {
  return {
    id: USER_ID,
    username: `u.${role}`,
    fullName: role === 'supervisor' ? 'Supervisora López' : 'Dueño General',
    role,
    mustChangePassword: false,
  };
}

function baseListItem(overrides: Partial<AnalysisTripListItem> = {}): AnalysisTripListItem {
  return {
    id: TRIP_ID,
    tripNumber: 42,
    operationalDate: DAY,
    status: 'cerrado',
    unit: { id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A' },
    plannedDepartureAt: '2026-12-16T14:00:00.000Z',
    plannedReturnAt: '2026-12-16T23:00:00.000Z',
    startedAt: '2026-12-16T14:12:00.000Z',
    closedAt: '2026-12-16T23:23:00.000Z',
    closeSource: 'manual',
    closedByName: 'Supervisora López',
    closeReason: 'Cierre manual de prueba',
    cancelledAt: null,
    cancelReason: null,
    deliveryStopCount: 1,
    isLoadOnly: false,
    verdict: 'completo',
    evaluatedAt: '2026-12-16T23:25:00.000Z',
    verdictFrozenAt: null,
    excludedByName: null,
    excludedAt: null,
    exclusionReason: null,
    nonComparable: false,
    nonComparableCode: null,
    nonComparableReason: null,
    summaryStatus: 'listo',
    calculatedAt: '2026-12-17T09:00:00.000Z',
    ...overrides,
  };
}

function baseSummary(overrides: Partial<AnalysisSummaryPayload> = {}): AnalysisSummaryPayload {
  return {
    tripId: TRIP_ID,
    unitId: UNIT_ID,
    operationalDate: DAY,
    routeVersion: 1,
    routeVersionId: ROUTE_ID,
    computedAt: '2026-12-17T09:00:00.000Z',
    calculatorVersion: 1,
    verdict: {
      verdict: 'completo',
      comparable: true,
      coverageRatio: 1,
      threshold: 0.8,
      ruleVersion: 1,
      evaluatedAt: '2026-12-16T23:25:00.000Z',
      frozenAt: null,
      excludedBy: null,
      excludedByName: null,
      excludedAt: null,
      exclusionReason: null,
      reasons: [],
    },
    time: {
      plannedDepartureAt: '2026-12-16T14:00:00.000Z',
      plannedReturnAt: '2026-12-16T23:00:00.000Z',
      startedAt: '2026-12-16T14:12:00.000Z',
      closedAt: '2026-12-16T23:23:00.000Z',
      plannedDurationSeconds: 32400,
      actualDurationSeconds: 33060,
      departureDiffSeconds: 720,
      departureDiffMinutes: 12,
      returnDiffSeconds: 1380,
      returnDiffMinutes: 23,
      totalDiffSeconds: 660,
      totalDiffMinutes: 11,
      complete: true,
      comparable: true,
      reasons: [],
    },
    stops: [
      {
        tripStopId: STOP_ID,
        sequence: 1,
        stopType: 'entrega',
        label: 'Parada 1',
        lat: 21.13,
        lng: -101.67,
        etaAt: '2026-12-16T15:00:00.000Z',
        arrivedAt: '2026-12-16T15:14:00.000Z',
        arrivalDiffSeconds: 840,
        arrivalDiffMinutes: 14,
        hasEta: true,
        hasArrival: true,
        complete: true,
        comparable: true,
        reasons: [],
        orders: [
          {
            orderId: ORDER_ID,
            erpFolio: 'F-1035',
            status: 'asignado',
            deliveryEvent: null,
          },
        ],
      },
    ],
    specialStops: [
      {
        tripStopId: SPECIAL_ID,
        sequence: 2,
        stopType: 'comida',
        label: 'Comida',
        lat: null,
        lng: null,
        arrivalEvaluated: false,
        arrivedAt: null,
      },
    ],
    corridor: {
      routeVersion: 1,
      routeVersionId: ROUTE_ID,
      corridorWidthM: 500,
      hysteresis: { points: 2, minutes: 5, minPreferredValidPoints: 2 },
      pointCounts: { total: 3, preferredValid: 3, invalid: 0, phone: 0, localizador: 3 },
      deviation: {
        complete: true,
        comparable: true,
        sustainedExits: 0,
        distanceOutsideM: 0,
        timeOutsideSeconds: 0,
        timeOutsideMinutes: 0,
        maxDistanceOutsideM: 0,
        segments: [],
        reasons: [],
      },
    },
    fuel: {
      status: 'sin_atribucion',
      attributionKind: 'reparto_del_tramo',
      complete: false,
      comparable: false,
      items: [],
      totals: null,
      openSegment: null,
      frozenAt: null,
      isFrozen: false,
      reasons: [
        {
          code: 'sin_atribucion',
          scope: 'combustible',
          tripStopId: null,
          orderId: null,
          detail: 'Sin atribución de combustible guardada en E04',
        },
      ],
    },
    freeze: {
      time: { state: 'en_conciliacion', frozenAt: null },
      corridor: { state: 'en_conciliacion', frozenAt: null },
      verdict: { state: 'en_conciliacion', frozenAt: null },
      fuel: { state: 'sin_atribucion', frozenAt: null },
    },
    reasons: [
      {
        code: 'sin_atribucion',
        scope: 'combustible',
        tripStopId: null,
        orderId: null,
        detail: 'Sin atribución de combustible guardada en E04',
      },
    ],
    inputs: {
      routeVersionId: ROUTE_ID,
      tripStopIds: [STOP_ID, SPECIAL_ID],
      orderIds: [ORDER_ID],
      fuelSegmentIds: [],
    },
    ...overrides,
  };
}

function detailResponse(overrides: Partial<AnalysisTripDetail> = {}): AnalysisTripDetail {
  const summary = baseSummary();
  return {
    ...baseListItem(),
    summary,
    map: {
      tripId: TRIP_ID,
      plannedRoute: {
        version: 1,
        geometry: [
          { lat: 21.12, lng: -101.68 },
          { lat: 21.15, lng: -101.64 },
        ],
        totalDurationSeconds: 32400,
        totalDistanceMeters: 50000,
        computedAt: '2026-12-16T13:00:00.000Z',
      },
      corridorWidthM: 500,
      deviationSegments: [],
    },
    reasons: summary.reasons,
    ...overrides,
  };
}

interface MockOptions {
  role?: Role;
  listItems?: AnalysisTripListItem[];
  detail?: (id: string) => AnalysisTripDetail | Response;
  track?: () => Response;
}

function mockApi(options: MockOptions = {}) {
  const calls: Array<{ url: string; method: string }> = [];
  const today = getTodayInTimezone('America/Mexico_City');
  const role = options.role ?? 'supervisor';

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({ url, method });

    if (url.endsWith('/auth/me')) {
      return jsonResponse({
        user: roleUser(role),
        companyConfigured: true,
        distributionCenter: { lat: 21.1, lng: -101.6 },
      });
    }
    if (url.endsWith('/fuel/units')) {
      return jsonResponse({
        items: [{ id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true }],
      });
    }
    if (url.includes('/analysis/trips/')) {
      const id = url.split('/analysis/trips/')[1]!.split('?')[0]!;
      if (options.detail) {
        const result = options.detail(id);
        return result instanceof Response ? result : jsonResponse(result);
      }
      return jsonResponse(detailResponse({ id }));
    }
    if (url.includes('/analysis/trips')) {
      const query = new URL(url, 'http://localhost').searchParams;
      const isJornada = query.get('date') !== null;
      return jsonResponse({
        items: options.listItems ?? [baseListItem()],
        nextCursor: null,
        counts: { total: (options.listItems ?? [baseListItem()]).length },
        filters: {
          mode: isJornada ? 'jornada' : 'lista',
          unitId: query.get('unitId'),
          from: query.get('from') ?? today,
          to: query.get('to') ?? today,
          date: query.get('date'),
        },
        retention: { months: 36, startDate: '2023-12-01', timezone: 'America/Mexico_City' },
        today,
      });
    }
    if (url.includes('/telemetry/trips/') && url.endsWith('/track')) {
      if (options.track) return options.track();
      return jsonResponse({
        tripId: TRIP_ID,
        points: [
          { lat: 21.12, lng: -101.68, at: '2026-12-16T14:12:00.000Z', source: 'localizador', valid: true },
          { lat: 21.14, lng: -101.66, at: '2026-12-16T15:00:00.000Z', source: 'localizador', valid: true },
        ],
      });
    }
    if (url.includes('/orders')) {
      return jsonResponse({ items: [], counts: { total: 0 }, nextCursor: null });
    }
    if (url.includes('/admin/users')) {
      return jsonResponse({ items: [], nextCursor: null });
    }
    return jsonResponse({}, 404);
  });
  return calls;
}

function renderAt(path: string, role: Role = 'supervisor', options: MockOptions = {}) {
  const calls = mockApi({ role, ...options });
  const router = createMemoryRouter([{ path: '*', element: <AppRoutes /> }], {
    initialEntries: [path],
  });
  render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
  return { calls, router };
}

describe('Análisis / Planeado contra real (E08-S1)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('redirige a vendedor y administrador a su inicio de rol', async () => {
    const vendor = renderAt('/analisis', 'vendedor');
    await screen.findByText('Mostrador de ventas');
    expect(vendor.router.state.location.pathname).toBe('/mostrador');
    cleanup();
    vi.restoreAllMocks();

    const admin = renderAt('/analisis/planeado-contra-real', 'administrador');
    await screen.findAllByText('Cuentas y roles');
    expect(admin.router.state.location.pathname).toBe('/admin/cuentas');
  });

  it('dueño y supervisor leen la ficha y el mapa sin acciones de edición', async () => {
    const { calls } = renderAt('/analisis/planeado-contra-real?modo=lista&from=2026-12-10&to=2026-12-17', 'supervisor');
    await screen.findByRole('heading', { name: 'Planeado contra real' });
    expect(screen.getByText('solo lectura')).toBeInTheDocument();
    await screen.findByText('V-42');

    const user = userEvent.setup();
    await user.click(screen.getByTestId(`trip-row-${TRIP_ID}`));

    await screen.findByText('Tiempo del viaje');
    expect(screen.getAllByText('Diferencia esperada').length).toBeGreaterThan(0);
    expect(screen.getByText(/Diferencia esperada de tiempo: compara lo real contra el plan/)).toBeInTheDocument();
    expect(screen.getByText('Pedidos y paradas')).toBeInTheDocument();
    expect(screen.getByText('F-1035')).toBeInTheDocument();
    expect(screen.getByText(/ETA planeado:/)).toBeInTheDocument();
    expect(screen.getByText(/Arribo real:/)).toBeInTheDocument();
    expect(screen.queryByText('Evidencia E03 (opcional)')).not.toBeInTheDocument();
    expect(screen.getByText('Trayectoria y corredor')).toBeInTheDocument();
    expect(screen.getByText('Sin desvío sostenido')).toBeInTheDocument();
    expect(screen.getByText(/La diferencia esperada de tiempo se muestra aparte/)).toBeInTheDocument();
    expect(screen.getByText('Combustible atribuido')).toBeInTheDocument();
    expect(screen.getByText('Sin atribución')).toBeInTheDocument();
    expect(screen.getByText(/Resumen generado/)).toBeInTheDocument();
    expect(screen.getByText('Ruta planeada')).toBeInTheDocument();
    expect(screen.getByText('Trayectoria real')).toBeInTheDocument();
    expect(screen.getByTestId('map-planned-route')).toBeInTheDocument();
    expect(screen.getByTestId('map-real-track')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /editar|cerrar viaje|excluir|recalcular/i })).not.toBeInTheDocument();

    await waitFor(() => {
      expect(calls.some((call) => call.url.endsWith(`/telemetry/trips/${TRIP_ID}/track`))).toBe(true);
    });
    expect(calls.every((call) => call.method === 'GET')).toBe(true);
  });

  it('muestra resumen pendiente sin calcular ni pedir trayectoria', async () => {
    const { calls } = renderAt('/analisis/planeado-contra-real?modo=lista', 'dueno', {
      detail: (id) =>
        detailResponse({
          id,
          summaryStatus: 'pendiente',
          summary: null,
          map: null,
          reasons: [
            {
              code: 'resumen_pendiente',
              scope: 'resumen',
              tripStopId: null,
              orderId: null,
              detail: 'Resumen pendiente: no se calcula al abrir la vista',
            },
          ],
        }),
    });
    await screen.findByText('V-42');
    const user = userEvent.setup();
    await user.click(screen.getByTestId(`trip-row-${TRIP_ID}`));
    await screen.findByText('Resumen pendiente');
    expect(screen.getByText(/No se calcula al abrir la vista/)).toBeInTheDocument();
    expect(screen.queryByText('Tiempo del viaje')).not.toBeInTheDocument();
    expect(screen.getByText('Sin trayectoria mientras falta el resumen.')).toBeInTheDocument();
    expect(calls.some((call) => call.url.includes('/track'))).toBe(false);
  });

  it('muestra cancelado sin métricas y con el mensaje de mapa', async () => {
    const cancelledItem = baseListItem({
      status: 'cancelado',
      verdict: 'excluido',
      startedAt: null,
      closedAt: null,
      closeSource: null,
      closedByName: null,
      closeReason: null,
      cancelledAt: '2026-12-16T13:45:00.000Z',
      cancelReason: 'El pedido se canceló antes de salir',
      nonComparable: true,
      nonComparableCode: 'cancelado',
      nonComparableReason: 'El pedido se canceló antes de salir',
      deliveryStopCount: 0,
      isLoadOnly: true,
    });
    const cancelledSummary = {
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      operationalDate: DAY,
      cancelled: true as const,
      cancelledAt: '2026-12-16T13:45:00.000Z',
      cancelReason: 'El pedido se canceló antes de salir',
      isLoadOnly: true,
      reasons: [
        {
          code: 'viaje_cancelado' as const,
          scope: 'viaje' as const,
          tripStopId: null,
          orderId: null,
          detail: 'Viaje cancelado antes de salir; sin métricas de comparación',
        },
      ],
      inputs: { tripStopIds: [], orderIds: [] },
    };
    renderAt('/analisis/planeado-contra-real?modo=lista', 'supervisor', {
      listItems: [cancelledItem],
      detail: (id) =>
        detailResponse({
          ...cancelledItem,
          id,
          summary: cancelledSummary,
          map: null,
          reasons: cancelledSummary.reasons,
        }),
    });
    await screen.findByText('V-42');
    const user = userEvent.setup();
    await user.click(screen.getByTestId(`trip-row-${TRIP_ID}`));
    await screen.findByText('Viaje cancelado');
    expect(screen.getByText(/El viaje nunca salió/)).toBeInTheDocument();
    expect(screen.queryByText('Tiempo del viaje')).not.toBeInTheDocument();
    expect(screen.getByText('El viaje se canceló antes de salir; no hay trayectoria que comparar.')).toBeInTheDocument();
  });

  it('muestra viaje inexistente y viaje abierto desde enlace profundo', async () => {
    const missingId = '01950000-0000-7000-8000-000000009999';
    renderAt(`/analisis/planeado-contra-real?modo=lista&trip=${missingId}`, 'dueno', {
      detail: () => jsonResponse({ code: 'TRIP_NOT_FOUND', message: 'Viaje no encontrado.' }, 404),
    });
    await screen.findByText('Viaje no encontrado');
    expect(screen.getByText('El viaje ya no existe o el enlace no es válido.')).toBeInTheDocument();
    expect(screen.queryByText('Tiempo del viaje')).not.toBeInTheDocument();
    cleanup();
    vi.restoreAllMocks();

    renderAt(`/analisis/planeado-contra-real?modo=lista&trip=${missingId}`, 'dueno', {
      detail: () =>
        jsonResponse(
          {
            code: 'TRIP_NOT_PAST',
            message:
              'Este viaje no es un viaje pasado: solo se pueden consultar viajes cerrados o cancelados.',
          },
          409,
        ),
    });
    await screen.findByText('Este viaje no es un viaje pasado');
    expect(
      screen.getByText(
        'Solo se pueden consultar viajes cerrados o cancelados. Este viaje sigue abierto.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Tiempo del viaje')).not.toBeInTheDocument();
  });

  it('muestra vacío explícito de jornada con unidad y fecha', async () => {
    const { calls } = renderAt(
      `/analisis/planeado-contra-real?modo=jornada&unitId=${UNIT_ID}&date=${DAY}`,
      'dueno',
      { listItems: [] },
    );
    await screen.findByText(/Sin viajes cerrados para/);
    expect(screen.getByText(/La unidad no tiene viajes cerrados en esa fecha operativa/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ver Lista de viajes' })).toBeInTheDocument();
    expect(calls.some((call) => call.url.includes('date=2026-12-16'))).toBe(true);
  });
});
