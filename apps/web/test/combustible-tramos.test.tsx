import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import type {
  FuelSegmentDetail,
  FuelSegmentSummary,
  Role,
} from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';

const USER_ID = '01950000-0000-7000-8000-000000000001';
const UNIT_ID = '01950000-0000-7000-8000-000000000101';
const CLOSED_ID = '01950000-0000-7000-8000-000000000301';
const OPEN_ID = '01950000-0000-7000-8000-000000000302';
const INCOMPLETE_ID = '01950000-0000-7000-8000-000000000303';
const LOAD_OPEN_ID = '01950000-0000-7000-8000-000000000201';
const LOAD_PARTIAL_ID = '01950000-0000-7000-8000-000000000202';
const LOAD_CLOSE_ID = '01950000-0000-7000-8000-000000000203';
const TRIP_ID = '01950000-0000-7000-8000-000000000401';
const TRIP_PIECE_ID = '01950000-0000-7000-8000-000000000501';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeSummary(overrides: Partial<FuelSegmentSummary> = {}): FuelSegmentSummary {
  return {
    id: CLOSED_ID,
    unitId: UNIT_ID,
    unitCode: 'U-01',
    status: 'cerrado',
    openedAt: '2026-12-15T18:00:00.000Z',
    closedAt: '2026-12-15T21:00:00.000Z',
    openedByLoadId: LOAD_OPEN_ID,
    closedByLoadId: LOAD_CLOSE_ID,
    liters: '45.50',
    costMxn: '1137.50',
    distanceM: 15000,
    observedDistanceM: 15000,
    estimatedDistanceM: 0,
    completeness: 'completo',
    incompleteReasons: [],
    frozenAt: null,
    isFrozen: false,
    calculatedAt: '2026-12-15T21:00:05.000Z',
    comparison: null,
    ...overrides,
  };
}

const closedSummary = makeSummary();

const openSummary = makeSummary({
  id: OPEN_ID,
  unitCode: 'U-02',
  status: 'abierto',
  openedAt: '2026-12-15T21:00:00.000Z',
  closedAt: null,
  closedByLoadId: null,
  liters: '10.00',
  costMxn: '250.00',
  distanceM: 0,
  observedDistanceM: 0,
  completeness: 'sin_calcular',
  calculatedAt: null,
  openedByLoadId: LOAD_CLOSE_ID,
});

const incompleteSummary = makeSummary({
  id: INCOMPLETE_ID,
  unitCode: 'U-03',
  completeness: 'incompleto',
  incompleteReasons: [{ code: 'sin_km', tripId: null, detail: null }],
  distanceM: 0,
  observedDistanceM: 0,
});

function makeDetail(segment: FuelSegmentSummary): FuelSegmentDetail {
  const isOpen = segment.status === 'abierto';
  return {
    segment,
    loads: isOpen
      ? [
          {
            id: LOAD_CLOSE_ID,
            role: 'apertura',
            occurredAt: segment.openedAt,
            capturedAt: '2026-12-15T21:00:02.000Z',
            liters: '10.00',
            costMxn: '250.00',
            isFull: true,
            capturedById: USER_ID,
            capturedByName: 'Supervisora López',
            hasPhoto: false,
            correctedAt: null,
          },
        ]
      : [
          {
            id: LOAD_OPEN_ID,
            role: 'apertura',
            occurredAt: segment.openedAt,
            capturedAt: '2026-12-15T18:00:02.000Z',
            liters: '40.00',
            costMxn: '1000.00',
            isFull: true,
            capturedById: USER_ID,
            capturedByName: 'Supervisora López',
            hasPhoto: false,
            correctedAt: null,
          },
          {
            id: LOAD_PARTIAL_ID,
            role: 'parcial',
            occurredAt: '2026-12-15T19:00:00.000Z',
            capturedAt: '2026-12-15T19:00:02.000Z',
            liters: '5.50',
            costMxn: '137.50',
            isFull: false,
            capturedById: USER_ID,
            capturedByName: 'Supervisora López',
            hasPhoto: false,
            correctedAt: null,
          },
          {
            id: LOAD_CLOSE_ID,
            role: 'cierre',
            occurredAt: segment.closedAt,
            capturedAt: '2026-12-15T21:00:02.000Z',
            liters: '40.00',
            costMxn: '1000.00',
            isFull: true,
            capturedById: USER_ID,
            capturedByName: 'Supervisora López',
            hasPhoto: false,
            correctedAt: null,
          },
        ],
    trips: isOpen
      ? []
      : [
          {
            id: TRIP_PIECE_ID,
            segmentId: CLOSED_ID,
            tripId: TRIP_ID,
            tripNumber: 12,
            portion: 'antes_del_cierre',
            attributionKind: 'reparto_del_tramo',
            distanceObservedM: 15000,
            distanceEstimatedM: 0,
            distanceM: 15000,
            estimatedGaps: [],
            unestimatedGaps: [],
            verdict: 'completo',
            shareRatio: '1.00000000',
            litersAttributed: '25.00',
            costMxnAttributed: '625.00',
            calculatedAt: '2026-12-15T21:00:05.000Z',
          },
        ],
  };
}

function roleUser(role: Role) {
  return {
    id: USER_ID,
    username: role === 'supervisor' ? 'm.lopez' : 'd.ramirez',
    fullName: role === 'supervisor' ? 'Supervisora López' : 'Dueño Ramírez',
    role,
    mustChangePassword: false,
  };
}

function renderAt(path: string) {
  const router = createMemoryRouter([{ path: '*', element: <AppRoutes /> }], {
    initialEntries: [path],
  });
  return render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
}

interface MockOptions {
  role?: Role;
  segments?: FuelSegmentSummary[];
  details?: Record<string, FuelSegmentDetail>;
  failList?: boolean;
  failOnce?: boolean;
  deferList?: boolean;
  emptyAfterRetry?: boolean;
}

function mockApi(options: MockOptions = {}) {
  const role = options.role ?? 'supervisor';
  let listFailure = options.failList ?? false;
  let releaseList: (() => void) | null = null;
  const listReady = new Promise<void>((resolve) => {
    releaseList = resolve;
  });

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    if (url.endsWith('/auth/me')) {
      return jsonResponse({
        user: roleUser(role),
        companyConfigured: true,
        distributionCenter: { lat: 21.1, lng: -101.6 },
      });
    }
    if (url.endsWith('/dispatch/catalogs')) {
      return jsonResponse({
        units: [{ id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true }],
        operators: [],
        assistants: [],
        fuelStations: [],
        warehouses: [],
        settings: { stopServiceMinutes: 15, dispatchReservationMinutes: 20 },
      });
    }
    if (url.includes('/fuel/segments/') && method === 'GET') {
      const id = url.split('/fuel/segments/')[1]!.split('?')[0]!;
      const segment =
        id === OPEN_ID ? openSummary : closedSummary;
      const detail = options.details?.[id] ?? makeDetail(segment);
      return jsonResponse(detail);
    }
    if (url.includes('/fuel/segments') && method === 'GET') {
      if (options.deferList) await listReady;
      if (listFailure) {
        if (options.failOnce) listFailure = false;
        return jsonResponse({ code: 'INTERNAL_ERROR', message: 'Fallo de prueba.' }, 500);
      }
      const segments = options.emptyAfterRetry ? [] : (options.segments ?? []);
      return jsonResponse({ items: segments, nextCursor: null });
    }
    if (url.includes('/admin/users')) {
      return jsonResponse({ items: [], nextCursor: null });
    }
    return jsonResponse({ code: 'NOT_FOUND', message: 'No encontrado.' }, 404);
  });

  return {
    releaseList() {
      releaseList?.();
    },
  };
}

describe('E04-S2 Combustible — pestaña Tramos y detalle', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('muestra carga, lista de tramos cerrados y abiertos, y reparte solo en el cerrado', async () => {
    const api = mockApi({
      role: 'supervisor',
      segments: [openSummary, closedSummary],
      deferList: true,
    });
    const user = userEvent.setup();
    renderAt('/combustible/tramos');

    expect(await screen.findByText('Cargando tramos…')).toBeInTheDocument();
    api.releaseList();

    const closedRow = await screen.findByTestId(`fuel-segment-row-${CLOSED_ID}`);
    expect(within(closedRow).getByText('cerrado')).toBeInTheDocument();
    expect(within(closedRow).getByText('completo')).toBeInTheDocument();
    expect(within(closedRow).getByText('45.50 L')).toBeInTheDocument();
    expect(within(closedRow).getByText('$1,137.50')).toBeInTheDocument();
    expect(screen.getByTestId(`fuel-segment-row-${OPEN_ID}`)).toBeInTheDocument();

    await user.click(closedRow);
    await screen.findByRole('heading', { name: 'Reparto del tramo' });
    expect(screen.getByText(/parciales \+ llena de cierre/)).toBeInTheDocument();
    expect(screen.getAllByText('apertura').length).toBeGreaterThan(0);
    expect(screen.getAllByText('parcial').length).toBeGreaterThan(0);
    expect(screen.getAllByText('cierre').length).toBeGreaterThan(0);
    expect(screen.getByText('Viaje V-12')).toBeInTheDocument();
    expect(screen.getByText('Pieza anterior al corte')).toBeInTheDocument();
    expect(screen.getByText(/25\.00 L/)).toBeInTheDocument();
    expect(screen.getAllByText(/\(reparto del tramo\)/).length).toBeGreaterThanOrEqual(2);

    await user.click(screen.getByTestId(`fuel-segment-row-${OPEN_ID}`));
    await screen.findByText(
      'El reparto y la comparación se calculan al cerrar el tramo con la siguiente carga llena.',
    );
    expect(screen.queryByRole('heading', { name: 'Reparto del tramo' })).not.toBeInTheDocument();
    expect(screen.getByText(/No suma litros ni costo del tramo/)).toBeInTheDocument();
  });

  it('muestra el estado vacío de tramos', async () => {
    mockApi({ role: 'dueno', segments: [] });
    renderAt('/combustible/tramos');
    expect(await screen.findByText('Sin tramos de consumo todavía.')).toBeInTheDocument();
    expect(screen.getByText(/Un tramo abre con la primera carga marcada como llena/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ver cargas' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Capturar carga/ })).not.toBeInTheDocument();
  });

  it('ofrece capturar carga al supervisor en el estado vacío', async () => {
    mockApi({ role: 'supervisor', segments: [] });
    renderAt('/combustible/tramos');
    expect(await screen.findByText('Sin tramos de consumo todavía.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '＋ Capturar carga' })).toBeInTheDocument();
  });

  it('abre por enlace profundo un tramo que no está en la página listada', async () => {
    mockApi({
      role: 'supervisor',
      segments: [],
      details: { [CLOSED_ID]: makeDetail(closedSummary) },
    });
    renderAt(`/combustible/tramos?segment=${CLOSED_ID}`);
    await screen.findByRole('heading', { name: 'Reparto del tramo' });
    expect(screen.getByText('Viaje V-12')).toBeInTheDocument();
    expect(screen.queryByText('Sin tramos de consumo todavía.')).not.toBeInTheDocument();
  });

  it('separa los tramos incompletos de la tabla principal', async () => {
    mockApi({
      role: 'supervisor',
      segments: [closedSummary, incompleteSummary],
    });
    renderAt('/combustible/tramos');
    const closedRow = await screen.findByTestId(`fuel-segment-row-${CLOSED_ID}`);
    const incompleteRow = await screen.findByTestId(`fuel-segment-row-${INCOMPLETE_ID}`);
    expect(closedRow).toBeInTheDocument();
    expect(incompleteRow).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Tramos incompletos (1)' })).toBeInTheDocument();
  });

  it('muestra el error de carga y permite reintentar', async () => {
    mockApi({
      role: 'supervisor',
      segments: [closedSummary],
      failList: true,
      failOnce: true,
    });
    const user = userEvent.setup();
    renderAt('/combustible/tramos');
    expect(await screen.findByText('No se pudieron cargar los tramos.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByTestId(`fuel-segment-row-${CLOSED_ID}`)).toBeInTheDocument();
  });
});
