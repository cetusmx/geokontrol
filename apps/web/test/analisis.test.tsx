import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import {
  getTodayInTimezone,
  type AnalysisFuelBlock,
  type AnalysisFuelItem,
  type AnalysisReason,
  type AnalysisSummaryPayload,
  type AnalysisTripDetail,
  type AnalysisTripListItem,
  type Role,
} from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';
import { formatDateTime } from '../src/lib/datetime.js';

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
            evidenceReference: null,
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

function detailResponse(
  overrides: Partial<AnalysisTripDetail> = {},
  summaryOverrides: Partial<AnalysisSummaryPayload> = {},
): AnalysisTripDetail {
  const summary = baseSummary(summaryOverrides);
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

describe('Análisis / Combustible atribuido (E08-S2)', () => {
  const SEGMENT_ID = '01950000-0000-7000-8000-000000000601';

  function baseFuelItem(overrides: Partial<AnalysisFuelItem> = {}): AnalysisFuelItem {
    return {
      segmentId: SEGMENT_ID,
      segmentStatus: 'cerrado',
      openedAt: '2026-12-15T14:15:00.000Z',
      closedAt: '2026-12-16T23:05:00.000Z',
      segmentFrozenAt: '2026-12-17T09:00:00.000Z',
      portion: 'completa',
      attributionKind: 'reparto_del_tramo',
      distanceObservedM: 16200,
      distanceEstimatedM: 100,
      distanceM: 16300,
      verdict: 'completo',
      shareRatio: '0.32400000',
      litersAttributed: '28.40',
      costMxnAttributed: '710.00',
      calculatedAt: '2026-12-16T23:30:00.000Z',
      segmentCompleteness: 'completo',
      segmentIncompleteReasons: [],
      isComplete: true,
      isFrozen: true,
      ...overrides,
    };
  }

  function fuelBlock(overrides: Partial<AnalysisFuelBlock> = {}): AnalysisFuelBlock {
    return {
      status: 'con_atribucion',
      attributionKind: 'reparto_del_tramo',
      complete: true,
      comparable: true,
      items: [baseFuelItem()],
      totals: { liters: '28.40', costMxn: '710.00' },
      openSegment: null,
      frozenAt: '2026-12-17T09:00:00.000Z',
      isFrozen: true,
      reasons: [],
      ...overrides,
    };
  }

  function assertOnlyReads(calls: Array<{ url: string; method: string }>) {
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((call) => call.method === 'GET')).toBe(true);
    expect(
      calls.some((call) => /\/internal\/|recalcula|reconcile/i.test(call.url)),
    ).toBe(false);
  }

  async function openFuel(
    options: MockOptions,
    role: Role = 'supervisor',
  ) {
    const container = renderAt('/analisis/planeado-contra-real?modo=lista', role, options);
    await screen.findByText('V-42');
    const user = userEvent.setup();
    await user.click(screen.getByTestId(`trip-row-${TRIP_ID}`));
    const block = await screen.findByTestId('fuel-attribution-block');
    return { ...container, block };
  }

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('muestra la atribución guardada con tramos, total y rótulo literal (reparto del tramo)', async () => {
    const { block, calls } = await openFuel({
      detail: (id) =>
        detailResponse(
          { id },
          {
            fuel: fuelBlock(),
            freeze: {
              time: { state: 'firme', frozenAt: '2026-12-17T09:00:00.000Z' },
              corridor: { state: 'firme', frozenAt: '2026-12-17T09:00:00.000Z' },
              verdict: { state: 'firme', frozenAt: '2026-12-17T09:00:00.000Z' },
              fuel: { state: 'firme', frozenAt: '2026-12-17T09:00:00.000Z' },
            },
          },
        ),
    });

    const heading = within(block).getByRole('heading', { level: 5 });
    expect(heading).toHaveTextContent('Combustible atribuido');
    expect(heading).not.toHaveTextContent('incompleto');
    expect(heading).not.toHaveTextContent('no comparable');
    expect(within(block).getByText('Reparto del tramo')).toBeInTheDocument();
    expect(within(block).getByText('Viaje completo')).toBeInTheDocument();
    expect(within(block).getByText('32.40%')).toBeInTheDocument();
    expect(within(block).getByText('28.40 L (reparto del tramo)')).toBeInTheDocument();
    expect(within(block).getByText('$710.00 (reparto del tramo)')).toBeInTheDocument();
    expect(within(block).getByText('firme')).toBeInTheDocument();
    const totals = within(block).getByTestId('fuel-totals');
    expect(totals).toHaveTextContent(
      'Total atribuido del viaje: 28.40 L (reparto del tramo) · $710.00 (reparto del tramo)',
    );
    expect(within(block).getAllByText(/\(reparto del tramo\)/).length).toBeGreaterThanOrEqual(3);
    assertOnlyReads(calls);
  });

  it('muestra incompleto y no comparable con motivos, conserva valores y marca el total', async () => {
    const reasons: AnalysisReason[] = [
      {
        code: 'sin_km',
        scope: 'combustible',
        tripStopId: null,
        orderId: null,
        detail: 'Sin kilómetros de telemetría en el tramo',
      },
      {
        code: 'viaje_incompleto',
        scope: 'combustible',
        tripStopId: null,
        orderId: null,
        detail: 'Veredicto incompleto del tramo',
      },
    ];
    const incompleteItem = baseFuelItem({
      segmentCompleteness: 'incompleto',
      segmentIncompleteReasons: [
        { code: 'sin_km', tripId: null, detail: null },
        { code: 'viaje_incompleto', tripId: TRIP_ID, detail: 'Veredicto incompleto del tramo' },
      ],
      isComplete: false,
      isFrozen: false,
      segmentFrozenAt: null,
    });
    const { block, calls } = await openFuel({
      detail: (id) =>
        detailResponse(
          { id },
          {
            fuel: fuelBlock({
              complete: false,
              comparable: false,
              items: [incompleteItem],
              frozenAt: null,
              isFrozen: false,
              reasons,
            }),
          },
        ),
    });

    const heading = within(block).getByRole('heading', { level: 5 });
    expect(heading).toHaveTextContent('Combustible atribuido');
    expect(heading).toHaveTextContent('incompleto');
    expect(heading).toHaveTextContent('no comparable');
    expect(within(block).getByText('28.40 L (reparto del tramo)')).toBeInTheDocument();
    expect(within(block).getByText('$710.00 (reparto del tramo)')).toBeInTheDocument();
    expect(within(block).getByText('en conciliación')).toBeInTheDocument();
    const totals = within(block).getByTestId('fuel-totals');
    expect(totals).toHaveTextContent('28.40 L (reparto del tramo)');
    expect(totals).toHaveTextContent('$710.00 (reparto del tramo)');
    expect(totals).toHaveTextContent('incompleto · no comparable');
    expect(
      within(block).getByText('Sin kilómetros de telemetría en el tramo'),
    ).toBeInTheDocument();
    expect(within(block).getByText('Veredicto incompleto del tramo')).toBeInTheDocument();
    expect(within(block).getByText(/Motivos E04 del tramo/)).toHaveTextContent(
      'Motivos E04 del tramo (incompleto): sin_km; viaje_incompleto: Veredicto incompleto del tramo',
    );
    assertOnlyReads(calls);
  });

  it('marca el total no comparable cuando el veredicto excluye una atribución completa', async () => {
    const { block } = await openFuel({
      detail: (id) =>
        detailResponse(
          {
            id,
            verdict: 'excluido',
            nonComparable: true,
            nonComparableCode: 'excluido',
            exclusionReason: 'Unidad con carga ajena',
          },
          {
            fuel: fuelBlock({ complete: true, comparable: false }),
          },
        ),
    });

    const heading = within(block).getByRole('heading', { level: 5 });
    expect(heading).toHaveTextContent('no comparable');
    expect(heading).not.toHaveTextContent('incompleto');
    expect(within(block).getByTestId('fuel-totals')).toHaveTextContent(
      '28.40 L (reparto del tramo) · $710.00 (reparto del tramo) · no comparable',
    );
  });

  it('muestra «sin atribución» sin marcar incompleto ni mostrar ceros', async () => {
    const { block, calls } = await openFuel({
      detail: (id) =>
        detailResponse(
          { id },
          {
            fuel: fuelBlock({
              status: 'sin_atribucion',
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
            }),
            freeze: {
              time: { state: 'en_conciliacion', frozenAt: null },
              corridor: { state: 'en_conciliacion', frozenAt: null },
              verdict: { state: 'en_conciliacion', frozenAt: null },
              fuel: { state: 'sin_atribucion', frozenAt: null },
            },
          },
        ),
    });

    const heading = within(block).getByRole('heading', { level: 5 });
    expect(heading).toHaveTextContent('Combustible atribuido');
    expect(heading).not.toHaveTextContent('incompleto');
    expect(heading).not.toHaveTextContent('no comparable');
    expect(within(block).getByText('Sin atribución')).toBeInTheDocument();
    expect(
      within(block).getByText(
        'Este viaje no tiene reparto de combustible guardado en E04. No se muestra como 0 L ni $0.00.',
      ),
    ).toBeInTheDocument();
    expect(within(block).queryByRole('table')).not.toBeInTheDocument();
    expect(within(block).queryByTestId('fuel-totals')).not.toBeInTheDocument();
    expect(
      within(block).queryByText(/0(?:\.00)?\s*L\s*\(reparto del tramo\)/),
    ).not.toBeInTheDocument();
    expect(
      within(block).queryByText(/\$0\.00\s*\(reparto del tramo\)/),
    ).not.toBeInTheDocument();
    assertOnlyReads(calls);
  });

  it('muestra «atribución en cálculo» sin confundirla con sin atribución ni con ceros', async () => {
    const { block, calls } = await openFuel({
      detail: (id) =>
        detailResponse(
          { id },
          {
            fuel: fuelBlock({
              status: 'atribucion_en_calculo',
              complete: false,
              comparable: false,
              items: [],
              totals: null,
              openSegment: null,
              frozenAt: null,
              isFrozen: false,
              reasons: [
                {
                  code: 'atribucion_en_calculo',
                  scope: 'combustible',
                  tripStopId: null,
                  orderId: null,
                  detail: 'Atribución en cálculo en E04',
                },
              ],
            }),
            freeze: {
              time: { state: 'en_conciliacion', frozenAt: null },
              corridor: { state: 'en_conciliacion', frozenAt: null },
              verdict: { state: 'en_conciliacion', frozenAt: null },
              fuel: { state: 'en_conciliacion', frozenAt: null },
            },
          },
        ),
    });

    const heading = within(block).getByRole('heading', { level: 5 });
    expect(heading).toHaveTextContent('Combustible atribuido');
    expect(heading).not.toHaveTextContent('incompleto');
    expect(heading).not.toHaveTextContent('no comparable');
    expect(within(block).getByText('atribución en cálculo')).toBeInTheDocument();
    expect(
      within(block).getByText(
        /E04 está calculando el reparto del tramo de este viaje; cuando termine aparecerá aquí\./,
      ),
    ).toBeInTheDocument();
    expect(within(block).queryByText('Sin atribución')).not.toBeInTheDocument();
    expect(within(block).queryByRole('table')).not.toBeInTheDocument();
    expect(within(block).queryByTestId('fuel-totals')).not.toBeInTheDocument();
    expect(
      within(block).queryByText(/0(?:\.00)?\s*L\s*\(reparto del tramo\)/),
    ).not.toBeInTheDocument();
    const user = userEvent.setup();
    const beforeClicks = calls.length;
    await user.click(within(block).getByRole('button', { name: 'Actualizar' }));
    await waitFor(() => {
      expect(calls.length).toBeGreaterThan(beforeClicks);
    });
    assertOnlyReads(calls);
  });

  it('reutiliza la tabla para los datos disponibles durante «atribución en cálculo»', async () => {
    const { block, calls } = await openFuel({
      detail: (id) =>
        detailResponse(
          { id },
          {
            fuel: fuelBlock({
              status: 'atribucion_en_calculo',
              complete: false,
              comparable: false,
              items: [baseFuelItem()],
              totals: { liters: '28.40', costMxn: '710.00' },
              frozenAt: null,
              isFrozen: false,
              reasons: [
                {
                  code: 'atribucion_en_calculo',
                  scope: 'combustible',
                  tripStopId: null,
                  orderId: null,
                  detail: 'Atribución en cálculo en E04',
                },
              ],
            }),
          },
        ),
    });

    expect(within(block).getByRole('table')).toBeInTheDocument();
    expect(within(block).getByText('28.40 L (reparto del tramo)')).toBeInTheDocument();
    expect(within(block).getByText('$710.00 (reparto del tramo)')).toBeInTheDocument();
    const totals = within(block).getByTestId('fuel-totals');
    expect(totals).toHaveTextContent(
      'Datos disponibles: 28.40 L (reparto del tramo) · $710.00 (reparto del tramo) · parcial',
    );
    assertOnlyReads(calls);
  });

  it('muestra tramo abierto con la apertura y distinto de sin atribución', async () => {
    const openedAt = '2026-12-16T16:15:00.000Z';
    const { block, calls } = await openFuel({
      detail: (id) =>
        detailResponse(
          { id },
          {
            fuel: fuelBlock({
              status: 'tramo_abierto',
              complete: false,
              comparable: false,
              items: [],
              totals: null,
              openSegment: { id: '01950000-0000-7000-8000-000000000701', openedAt },
              frozenAt: null,
              isFrozen: false,
              reasons: [
                {
                  code: 'tramo_abierto',
                  scope: 'combustible',
                  tripStopId: null,
                  orderId: null,
                  detail: 'Viaje dentro de un tramo de combustible abierto',
                },
              ],
            }),
            freeze: {
              time: { state: 'en_conciliacion', frozenAt: null },
              corridor: { state: 'en_conciliacion', frozenAt: null },
              verdict: { state: 'en_conciliacion', frozenAt: null },
              fuel: { state: 'en_conciliacion', frozenAt: null },
            },
          },
        ),
    });

    const heading = within(block).getByRole('heading', { level: 5 });
    expect(heading).toHaveTextContent('Combustible atribuido');
    expect(heading).not.toHaveTextContent('incompleto');
    expect(heading).not.toHaveTextContent('no comparable');
    expect(within(block).getByText('Tramo abierto')).toBeInTheDocument();
    expect(within(block).getByText(/Abierto desde/)).toBeInTheDocument();
    expect(within(block).getByText(formatDateTime(openedAt))).toBeInTheDocument();
    expect(
      within(block).getByText('Viaje dentro de un tramo de combustible abierto'),
    ).toBeInTheDocument();
    expect(within(block).queryByText('Sin atribución')).not.toBeInTheDocument();
    expect(within(block).queryByRole('table')).not.toBeInTheDocument();
    expect(within(block).queryByTestId('fuel-totals')).not.toBeInTheDocument();
    expect(screen.getByTestId('summary-state-footer')).toHaveTextContent(
      'Combustible: tramo abierto',
    );
    assertOnlyReads(calls);
  });
});

describe('Análisis / No comparables, congelamiento y relectura (E08-S3)', () => {
  function attributedFuel(comparable = true): AnalysisFuelBlock {
    return {
      status: 'con_atribucion',
      attributionKind: 'reparto_del_tramo',
      complete: comparable,
      comparable,
      items: [
        {
          segmentId: '01950000-0000-7000-8000-000000000601',
          segmentStatus: 'cerrado',
          openedAt: '2026-12-15T14:15:00.000Z',
          closedAt: '2026-12-16T23:05:00.000Z',
          segmentFrozenAt: '2026-12-17T09:00:00.000Z',
          portion: 'completa',
          attributionKind: 'reparto_del_tramo',
          distanceObservedM: 12000,
          distanceEstimatedM: 0,
          distanceM: 12000,
          verdict: comparable ? 'completo' : 'excluido',
          shareRatio: '1.00000000',
          litersAttributed: '10.00',
          costMxnAttributed: '250.00',
          calculatedAt: '2026-12-16T23:30:00.000Z',
          segmentCompleteness: comparable ? 'completo' : 'incompleto',
          segmentIncompleteReasons: [],
          isComplete: comparable,
          isFrozen: true,
        },
      ],
      totals: { liters: '10.00', costMxn: '250.00' },
      openSegment: null,
      frozenAt: '2026-12-17T09:00:00.000Z',
      isFrozen: true,
      reasons: [],
    };
  }

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('marca en la lista cancelados, excluidos, incompletos y sin veredicto como no comparables con motivo', async () => {
    const cancelled = baseListItem({
      id: '01950000-0000-7000-8000-000000001001',
      tripNumber: 47,
      status: 'cancelado',
      verdict: null,
      nonComparable: true,
      nonComparableCode: 'cancelado',
      nonComparableReason: 'El pedido se canceló antes de salir',
      cancelledAt: '2026-12-16T13:45:00.000Z',
      cancelReason: 'El pedido se canceló antes de salir',
    });
    const excluded = baseListItem({
      id: '01950000-0000-7000-8000-000000001002',
      tripNumber: 46,
      verdict: 'excluido',
      nonComparable: true,
      nonComparableCode: 'excluido',
      nonComparableReason: 'Carga ajena al viaje',
      exclusionReason: 'Carga ajena al viaje',
    });
    const incomplete = baseListItem({
      id: '01950000-0000-7000-8000-000000001003',
      tripNumber: 45,
      verdict: 'incompleto',
      nonComparable: true,
      nonComparableCode: 'incompleto',
      nonComparableReason: 'Veredicto incompleto de continuidad',
    });
    const noVerdict = baseListItem({
      id: '01950000-0000-7000-8000-000000001004',
      tripNumber: 44,
      verdict: null,
      nonComparable: true,
      nonComparableCode: 'sin_veredicto',
      nonComparableReason: 'Sin veredicto (pendiente de evaluación)',
    });

    const { calls } = renderAt('/analisis/planeado-contra-real?modo=lista', 'supervisor', {
      listItems: [cancelled, excluded, incomplete, noVerdict],
    });
    await screen.findByText('V-47');

    const cancelledRow = within(screen.getByTestId(`trip-row-${cancelled.id}`));
    expect(cancelledRow.getByText('cancelado')).toBeInTheDocument();
    expect(cancelledRow.getAllByText('no comparable').length).toBeGreaterThanOrEqual(1);
    expect(
      cancelledRow.getByText('Cancelado: El pedido se canceló antes de salir'),
    ).toBeInTheDocument();

    const excludedRow = within(screen.getByTestId(`trip-row-${excluded.id}`));
    expect(excludedRow.getByText('excluido')).toBeInTheDocument();
    expect(excludedRow.getAllByText('no comparable').length).toBeGreaterThanOrEqual(1);
    expect(excludedRow.getByText('Excluido: Carga ajena al viaje')).toBeInTheDocument();

    const incompleteRow = within(screen.getByTestId(`trip-row-${incomplete.id}`));
    expect(incompleteRow.getByText('incompleto')).toBeInTheDocument();
    expect(incompleteRow.getAllByText('no comparable').length).toBeGreaterThanOrEqual(1);
    expect(
      incompleteRow.getByText('Veredicto incompleto de continuidad'),
    ).toBeInTheDocument();

    const noVerdictRow = within(screen.getByTestId(`trip-row-${noVerdict.id}`));
    expect(noVerdictRow.getByText('Sin veredicto (pendiente)')).toBeInTheDocument();
    expect(noVerdictRow.getAllByText('no comparable').length).toBeGreaterThanOrEqual(1);
    expect(
      noVerdictRow.getByText('Sin veredicto (pendiente de evaluación)'),
    ).toBeInTheDocument();
    expect(calls.every((call) => call.method === 'GET')).toBe(true);
  });

  it('muestra excluido con motivo, autor y hora y conserva sus datos marcados no comparable', async () => {
    const summary = baseSummary();
    const excludedDetail = detailResponse({
      verdict: 'excluido',
      nonComparable: true,
      nonComparableCode: 'excluido',
      nonComparableReason: 'Carga ajena al viaje',
      excludedByName: 'Supervisora López',
      excludedAt: '2026-12-16T23:30:00.000Z',
      exclusionReason: 'Carga ajena al viaje',
      reasons: [
        {
          code: 'veredicto_excluido',
          scope: 'veredicto',
          tripStopId: null,
          orderId: null,
          detail: 'Carga ajena al viaje',
        },
      ],
    });
    const excludedSummary = {
      ...summary,
      verdict: {
        ...summary.verdict,
        verdict: 'excluido' as const,
        comparable: false,
        excludedByName: 'Supervisora López',
        excludedAt: '2026-12-16T23:30:00.000Z',
        exclusionReason: 'Carga ajena al viaje',
        reasons: excludedDetail.reasons,
      },
      time: { ...summary.time, comparable: false },
      stops: summary.stops.map((stop) => ({
        ...stop,
        comparable: false,
        orders: stop.orders,
      })),
      corridor: {
        ...summary.corridor,
        deviation: { ...summary.corridor.deviation, comparable: false },
      },
      fuel: attributedFuel(false),
    };
    renderAt(`/analisis/planeado-contra-real?modo=lista&trip=${TRIP_ID}`, 'supervisor', {
      listItems: [
        baseListItem({
          verdict: 'excluido',
          nonComparable: true,
          nonComparableCode: 'excluido',
          exclusionReason: 'Carga ajena al viaje',
        }),
      ],
      detail: (id) => ({ ...excludedDetail, id, summary: excludedSummary }),
    });

    await screen.findByText('No comparable: viaje excluido de la comparación.');
    expect(
      screen.getByText(
        /Excluido por Supervisora López el .* Motivo: «Carga ajena al viaje»/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Tiempo del viaje')).toBeInTheDocument();
    expect(screen.getByText('Pedidos y paradas')).toBeInTheDocument();
    expect(screen.getByText('Trayectoria y corredor')).toBeInTheDocument();
    expect(screen.getByText('Combustible atribuido')).toBeInTheDocument();
    expect(screen.getAllByText('no comparable').length).toBeGreaterThanOrEqual(4);
    expect(screen.getByText('10.00 L (reparto del tramo)')).toBeInTheDocument();
  });

  it('muestra incompleto con su motivo y sin veredicto como pendiente de evaluación', async () => {
    const summary = baseSummary();
    const incompleteDetail = detailResponse({
      verdict: 'incompleto',
      nonComparable: true,
      nonComparableCode: 'incompleto',
      nonComparableReason: 'Veredicto incompleto de continuidad',
      reasons: [
        {
          code: 'veredicto_incompleto',
          scope: 'veredicto',
          tripStopId: null,
          orderId: null,
          detail: 'Veredicto incompleto de continuidad',
        },
      ],
    });
    renderAt(`/analisis/planeado-contra-real?modo=lista&trip=${TRIP_ID}`, 'dueno', {
      detail: (id) => ({
        ...incompleteDetail,
        id,
        summary: {
          ...summary,
          verdict: { ...summary.verdict, verdict: 'incompleto', comparable: false },
          time: { ...summary.time, comparable: false },
        },
      }),
    });
    await screen.findByText('Incompleto: no comparable a un viaje completo (INV-9).');
    expect(screen.getAllByText('Veredicto incompleto de continuidad').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Tiempo del viaje').parentElement).toHaveTextContent('no comparable');
    cleanup();
    vi.restoreAllMocks();

    const noVerdictDetail = detailResponse({
      verdict: null,
      nonComparable: true,
      nonComparableCode: 'sin_veredicto',
      nonComparableReason: 'Sin veredicto (pendiente de evaluación)',
      reasons: [
        {
          code: 'veredicto_pendiente',
          scope: 'veredicto',
          tripStopId: null,
          orderId: null,
          detail: 'Sin veredicto (pendiente de evaluación)',
        },
      ],
    });
    renderAt(`/analisis/planeado-contra-real?modo=lista&trip=${TRIP_ID}`, 'dueno', {
      detail: (id) => ({
        ...noVerdictDetail,
        id,
        summary: {
          ...summary,
          verdict: { ...summary.verdict, verdict: null, comparable: false },
          time: { ...summary.time, comparable: false },
        },
      }),
    });
    await screen.findByText('Sin veredicto (pendiente de evaluación).');
    expect(
      screen.getByText('No comparable hasta que E05 guarde el veredicto del viaje.'),
    ).toBeInTheDocument();
    expect(screen.getAllByText('no comparable').length).toBeGreaterThanOrEqual(2);
  });

  it('muestra cancelado con hora y motivo sin métricas aunque el resumen esté pendiente', async () => {
    const cancelledItem = baseListItem({
      status: 'cancelado',
      verdict: null,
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
      summaryStatus: 'pendiente',
      calculatedAt: null,
    });
    const { calls } = renderAt(
      `/analisis/planeado-contra-real?modo=lista&trip=${TRIP_ID}`,
      'supervisor',
      {
        listItems: [cancelledItem],
        detail: (id) => ({
          ...cancelledItem,
          id,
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
      },
    );
    await screen.findByText('Viaje cancelado');
    expect(screen.getByText('Estado: cancelado')).toBeInTheDocument();
    expect(screen.getByText(/Hora de cancelación:/)).toBeInTheDocument();
    expect(screen.getByText(/Motivo: «El pedido se canceló antes de salir»/)).toBeInTheDocument();
    expect(screen.queryByTestId('summary-pending')).not.toBeInTheDocument();
    expect(screen.queryByText('Tiempo del viaje')).not.toBeInTheDocument();
    expect(screen.getByText('El viaje se canceló antes de salir; no hay trayectoria que comparar.')).toBeInTheDocument();
    expect(calls.some((call) => call.url.includes('/track'))).toBe(false);
  });

  it('muestra el aviso de no comparable aunque el resumen todavía esté pendiente', async () => {
    const incompleteItem = baseListItem({
      verdict: 'incompleto',
      nonComparable: true,
      nonComparableCode: 'incompleto',
      nonComparableReason: 'Veredicto incompleto de continuidad',
      summaryStatus: 'pendiente',
      calculatedAt: null,
    });
    renderAt(`/analisis/planeado-contra-real?modo=lista&trip=${TRIP_ID}`, 'supervisor', {
      listItems: [incompleteItem],
      detail: (id) => ({
        ...incompleteItem,
        id,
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
    await screen.findByText('Incompleto: no comparable a un viaje completo (INV-9).');
    expect(
      screen.getAllByText('Veredicto incompleto de continuidad').length,
    ).toBeGreaterThanOrEqual(2);
    expect(screen.getByTestId('summary-pending')).toBeInTheDocument();
    expect(screen.queryByText('Tiempo del viaje')).not.toBeInTheDocument();
  });

  it('muestra el pie de congelamiento por componente y la relectura de cálculo sin recalcular', async () => {
    const frozenTime = '2026-12-19T09:00:00.000Z';
    const { calls } = renderAt(
      `/analisis/planeado-contra-real?modo=lista&trip=${TRIP_ID}`,
      'dueno',
      {
        detail: (id) =>
          detailResponse(
            { id },
            {
              fuel: attributedFuel(true),
              freeze: {
                time: { state: 'firme', frozenAt: frozenTime },
                corridor: { state: 'firme', frozenAt: frozenTime },
                verdict: { state: 'firme', frozenAt: frozenTime },
                fuel: { state: 'firme', frozenAt: frozenTime },
              },
            },
          ),
      },
    );
    await screen.findByTestId('summary-state-footer');
    const footer = screen.getByTestId('summary-state-footer');
    expect(footer).toHaveTextContent('Tiempo, pedidos y desvío:');
    expect(footer).toHaveTextContent('firme desde');
    expect(footer).toHaveTextContent('Combustible:');
    expect(footer).toHaveTextContent('firme');
    expect(footer).toHaveTextContent('Resumen generado');
    cleanup();
    vi.restoreAllMocks();

    const intervals: Array<{ fn: () => void; ms: number }> = [];
    vi.spyOn(globalThis, 'setInterval').mockImplementation(((
      fn: () => void,
      ms?: number,
    ) => {
      intervals.push({ fn, ms: ms ?? 0 });
      return intervals.length as unknown as ReturnType<typeof setInterval>;
    }) as typeof setInterval);
    vi.spyOn(globalThis, 'clearInterval').mockImplementation(() => undefined);
    Object.defineProperty(document, 'visibilityState', {
      value: 'visible',
      configurable: true,
    });

    let detailCalls = 0;
    const calculatingDetail = detailResponse(
      {
        summaryStatus: 'en_calculo',
        summary: null,
        map: null,
        reasons: [
          {
            code: 'resumen_en_calculo',
            scope: 'resumen',
            tripStopId: null,
            orderId: null,
            detail: 'Resumen en cálculo: se está actualizando',
          },
        ],
      },
    );
    const ready = detailResponse();
    const reRead = renderAt(
      `/analisis/planeado-contra-real?modo=lista&trip=${TRIP_ID}`,
      'supervisor',
      {
        detail: (id) => {
          detailCalls += 1;
          if (detailCalls === 1) return { ...calculatingDetail, id };
          if (detailCalls === 2) return new Response('{}', { status: 500 });
          return { ...ready, id };
        },
      },
    );
    await screen.findByTestId('summary-calculating');
    const autoInterval = intervals.find((entry) => entry.ms === 10_000);
    expect(autoInterval).toBeDefined();
    expect(detailCalls).toBe(1);
    autoInterval!.fn();
    await screen.findByRole('alert');
    expect(screen.getByText('No se pudo cargar el resumen del viaje.')).toBeInTheDocument();
    expect(screen.getByTestId('summary-calculating')).toBeInTheDocument();
    autoInterval!.fn();
    await screen.findByText('Tiempo del viaje');
    expect(detailCalls).toBe(3);
    expect(reRead.calls.every((call) => call.method === 'GET')).toBe(true);
    expect(
      reRead.calls.some((call) => /\/internal\/|reconcile/i.test(call.url)),
    ).toBe(false);
  });
});
