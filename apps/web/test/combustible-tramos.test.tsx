import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import type {
  FuelSegmentComparison,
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
const GAP_ID = '01950000-0000-7000-8000-000000000304';
const FIRM_ID = '01950000-0000-7000-8000-000000000305';
const COMPARISON_ID = '01950000-0000-7000-8000-000000000601';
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

const incompleteComparison: FuelSegmentComparison = {
  id: COMPARISON_ID,
  version: 2,
  evaluatedAt: '2026-12-15T21:01:00.000Z',
  referenceL100km: '8.20',
  referenceKmPerL: '12.1951',
  consumptionL100km: '7.5000',
  consumptionKmPerL: '13.3333',
  deviationPct: null,
  isComplete: false,
  incompleteReasons: [
    { code: 'viaje_incompleto', tripId: TRIP_ID, detail: null },
    { code: 'hueco_sin_estimar', tripId: TRIP_ID, detail: null },
  ],
  isCurrent: true,
};

const gapSummary = makeSummary({
  id: GAP_ID,
  unitCode: 'U-04',
  completeness: 'incompleto',
  incompleteReasons: [
    { code: 'viaje_incompleto', tripId: TRIP_ID, detail: null },
    { code: 'hueco_sin_estimar', tripId: TRIP_ID, detail: null },
  ],
  distanceM: 17150,
  observedDistanceM: 15000,
  estimatedDistanceM: 2150,
  comparison: incompleteComparison,
});

const firmSummary = makeSummary({
  id: FIRM_ID,
  unitCode: 'U-05',
  frozenAt: '2026-12-16T08:45:00.000Z',
  isFrozen: true,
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
  failUnitsOnce?: boolean;
  deferList?: boolean;
  emptyAfterRetry?: boolean;
  units?: Array<{ id: string; code: string; plate: string | null; isActive: boolean }>;
}

function mockApi(options: MockOptions = {}) {
  const role = options.role ?? 'supervisor';
  const calls: Array<{ url: string; method: string }> = [];
  let listFailure = options.failList ?? false;
  let unitsFailures = options.failUnitsOnce ? 1 : 0;
  let releaseList: (() => void) | null = null;
  const listReady = new Promise<void>((resolve) => {
    releaseList = resolve;
  });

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
      if (unitsFailures > 0) {
        unitsFailures -= 1;
        return jsonResponse({ code: 'INTERNAL_ERROR', message: 'Fallo de prueba.' }, 500);
      }
      return jsonResponse({
        items: options.units ?? [
          { id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
        ],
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
        options.segments?.find((item) => item.id === id) ??
        (id === OPEN_ID ? openSummary : closedSummary);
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
    calls,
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
    expect(screen.queryByText(/Hueco partido entre tramos/)).not.toBeInTheDocument();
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

  it('bloquea la consulta y muestra el error específico cuando Desde supera Hasta', async () => {
    const api = mockApi({ role: 'supervisor', segments: [] });
    const user = userEvent.setup();
    renderAt('/combustible/tramos');
    await screen.findByText('Sin tramos de consumo todavía.');

    const beforeCalls = api.calls.filter((call) => call.url.includes('/fuel/segments')).length;
    await user.type(screen.getByLabelText('Desde'), '2026-12-20');
    await user.type(screen.getByLabelText('Hasta'), '2026-12-10');
    await user.click(screen.getByRole('button', { name: 'Aplicar filtros' }));

    expect(
      await screen.findByText('La fecha Desde no puede ser posterior a Hasta.'),
    ).toBeInTheDocument();
    expect(api.calls.filter((call) => call.url.includes('/fuel/segments')).length).toBe(
      beforeCalls,
    );
    expect(screen.queryByText('No se pudieron cargar los tramos.')).not.toBeInTheDocument();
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

  it('muestra huecos estimados y sin estimar, nota de incompleto y sin desviación', async () => {
    const gapDetail: FuelSegmentDetail = {
      segment: gapSummary,
      loads: makeDetail(closedSummary).loads,
      trips: [
        {
          id: TRIP_PIECE_ID,
          segmentId: GAP_ID,
          tripId: TRIP_ID,
          tripNumber: 12,
          portion: 'antes_del_cierre',
          attributionKind: 'reparto_del_tramo',
          distanceObservedM: 15000,
          distanceEstimatedM: 2150,
          distanceM: 17150,
          estimatedGaps: [
            {
              fromAt: '2026-12-15T18:10:00.000Z',
              toAt: '2026-12-15T18:40:00.000Z',
              fromPointId: '01950000-0000-7000-8000-000000000701',
              fromOriginTime: '2026-12-15T18:10:00.000Z',
              toPointId: '01950000-0000-7000-8000-000000000702',
              toOriginTime: '2026-12-15T18:40:00.000Z',
              distanceM: 2150,
              estimated: true,
            },
          ],
          unestimatedGaps: [
            {
              fromAt: '2026-12-15T19:00:00.000Z',
              toAt: '2026-12-15T19:20:00.000Z',
              reason: 'ruteo_no_disponible',
              fromPointId: null,
              toPointId: null,
            },
          ],
          verdict: 'incompleto',
          shareRatio: '1.00000000',
          litersAttributed: '25.00',
          costMxnAttributed: '625.00',
          calculatedAt: '2026-12-15T21:01:00.000Z',
        },
      ],
    };
    mockApi({
      role: 'supervisor',
      segments: [gapSummary],
      details: { [GAP_ID]: gapDetail },
    });
    const user = userEvent.setup();
    renderAt('/combustible/tramos');

    const row = await screen.findByTestId(`fuel-segment-row-${GAP_ID}`);
    expect(within(row).getAllByText('incompleto').length).toBeGreaterThanOrEqual(1);
    expect(
      within(row).getByText(/Hueco de telemetría sin estimar/),
    ).toBeInTheDocument();
    await user.click(row);

    expect(
      await screen.findByText(
        'No comparable a un tramo completo · fuera del promedio de flota',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/15\.0 km observados \+ 2\.2 km estimados/)).toBeInTheDocument();
    expect(screen.getByText('+ 2.2 km estimados')).toBeInTheDocument();
    const detailSection = screen.getByLabelText('Detalle del tramo');
    expect(
      within(detailSection).getByText(/Hueco partido entre tramos: .*porción del intervalo\s+completo/),
    ).toBeInTheDocument();
    expect(
      within(detailSection).getByText(/distancia asignada es .* km/),
    ).toBeInTheDocument();
    expect(within(detailSection).queryByText(/Desviación/)).not.toBeInTheDocument();
    expect(within(detailSection).getByText('No comparable')).toBeInTheDocument();
    expect(within(detailSection).getByText('12.1951 km/L')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Ver huecos' }));
    expect(screen.getByText('Huecos de telemetría')).toBeInTheDocument();
    expect(screen.getAllByText(/\+ 2\.2 km/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('estimado')).toBeInTheDocument();
    expect(screen.getByText(/Ruteo no disponible: se reintenta/)).toBeInTheDocument();
    expect(screen.getByText('sin estimar')).toBeInTheDocument();
  });

  it('distingue tramo cerrado en conciliación de tramo firme con Firme desde', async () => {
    mockApi({
      role: 'supervisor',
      segments: [closedSummary, firmSummary],
    });
    const user = userEvent.setup();
    renderAt('/combustible/tramos');

    const closedRow = await screen.findByTestId(`fuel-segment-row-${CLOSED_ID}`);
    const firmRow = await screen.findByTestId(`fuel-segment-row-${FIRM_ID}`);
    expect(within(closedRow).getByText('en conciliación')).toBeInTheDocument();
    expect(within(firmRow).getByText('firme')).toBeInTheDocument();
    expect(within(firmRow).getByText(/Firme desde/)).toBeInTheDocument();

    await user.click(firmRow);
    const detailSection = await screen.findByLabelText('Detalle del tramo');
    expect(within(detailSection).getByText(/Firme desde .*\d{2}:\d{2}/)).toBeInTheDocument();
  });

  it('muestra la desviación de un tramo completo con referencia', async () => {
    const completeComparison: FuelSegmentComparison = {
      id: COMPARISON_ID,
      version: 1,
      evaluatedAt: '2026-12-15T21:00:05.000Z',
      referenceL100km: '10.00',
      referenceKmPerL: '10.0000',
      consumptionL100km: '8.0000',
      consumptionKmPerL: '12.5000',
      deviationPct: '-20.00',
      isComplete: true,
      incompleteReasons: [],
      isCurrent: true,
    };
    const completeSummary = makeSummary({ comparison: completeComparison });
    mockApi({
      role: 'supervisor',
      segments: [completeSummary],
    });
    const user = userEvent.setup();
    renderAt('/combustible/tramos');
    const row = await screen.findByTestId(`fuel-segment-row-${CLOSED_ID}`);
    expect(within(row).getByText('12.5000 km/L')).toBeInTheDocument();
    expect(within(row).getByText('10.0000 km/L')).toBeInTheDocument();
    await user.click(row);
    const detailSection = await screen.findByLabelText('Detalle del tramo');
    expect(
      within(detailSection).getByText(/Desviación -20\.00 % · consume menos que la referencia/),
    ).toBeInTheDocument();
  });

  it('muestra dirección de desviación, abierto sin comparación y sin referencia con ambos motivos', async () => {
    const moreComparison: FuelSegmentComparison = {
      id: COMPARISON_ID,
      version: 1,
      evaluatedAt: '2026-12-15T21:00:05.000Z',
      referenceL100km: '8.20',
      referenceKmPerL: '12.1951',
      consumptionL100km: '8.4600',
      consumptionKmPerL: '11.8203',
      deviationPct: '3.17',
      isComplete: true,
      incompleteReasons: [],
      isCurrent: true,
    };
    const noRefComparison: FuelSegmentComparison = {
      id: '04950000-0000-7000-8000-000000000602',
      version: 1,
      evaluatedAt: '2026-12-15T21:00:05.000Z',
      referenceL100km: null,
      referenceKmPerL: null,
      consumptionL100km: '8.4600',
      consumptionKmPerL: '11.8203',
      deviationPct: null,
      isComplete: false,
      incompleteReasons: [{ code: 'sin_referencia', tripId: null, detail: null }],
      isCurrent: true,
    };
    const noRefAndIncomplete: FuelSegmentComparison = {
      ...noRefComparison,
      id: '04950000-0000-7000-8000-000000000603',
      incompleteReasons: [
        { code: 'viaje_incompleto', tripId: TRIP_ID, detail: null },
        { code: 'sin_referencia', tripId: null, detail: null },
      ],
    };
    const moreSummary = makeSummary({
      id: '04950000-0000-7000-8000-000000000306',
      comparison: moreComparison,
    });
    const noRefSummary = makeSummary({
      id: '04950000-0000-7000-8000-000000000307',
      unitCode: 'U-06',
      comparison: noRefComparison,
    });
    const bothSummary = makeSummary({
      id: '04950000-0000-7000-8000-000000000308',
      unitCode: 'U-07',
      completeness: 'incompleto',
      incompleteReasons: [{ code: 'viaje_incompleto', tripId: TRIP_ID, detail: null }],
      comparison: noRefAndIncomplete,
    });

    mockApi({
      role: 'supervisor',
      segments: [openSummary, moreSummary, noRefSummary, bothSummary],
    });
    const user = userEvent.setup();
    renderAt('/combustible/tramos');

    const openRow = await screen.findByTestId(`fuel-segment-row-${OPEN_ID}`);
    expect(within(openRow).getAllByText('—').length).toBeGreaterThanOrEqual(2);
    expect(within(openRow).getByText('Se calcula al cerrar')).toBeInTheDocument();

    const moreRow = await screen.findByTestId(`fuel-segment-row-${moreSummary.id}`);
    expect(within(moreRow).getByText('3.17 %')).toBeInTheDocument();
    expect(within(moreRow).getByText('consume más que la referencia')).toBeInTheDocument();
    await user.click(moreRow);
    const moreDetail = await screen.findByLabelText('Detalle del tramo');
    expect(within(moreDetail).getByText(/conservada al evaluar este tramo/)).toBeInTheDocument();
    expect(
      within(moreDetail).getByText(/Desviación 3\.17 % · consume más que la referencia/),
    ).toBeInTheDocument();

    const noRefRow = await screen.findByTestId(`fuel-segment-row-${noRefSummary.id}`);
    expect(within(noRefRow).getAllByText('sin referencia').length).toBeGreaterThanOrEqual(1);
    expect(within(noRefRow).getByText('No comparable')).toBeInTheDocument();
    await user.click(noRefRow);
    const noRefDetail = await screen.findByLabelText('Detalle del tramo');
    expect(within(noRefDetail).getAllByText('sin referencia').length).toBeGreaterThanOrEqual(1);
    expect(
      within(noRefDetail).getByText(
        'Comparación incompleta: la unidad no tiene rendimiento de referencia.',
      ),
    ).toBeInTheDocument();
    expect(within(noRefDetail).queryByText(/Desviación/)).not.toBeInTheDocument();
    expect(within(noRefDetail).getByText('11.8203 km/L')).toBeInTheDocument();

    const bothRow = await screen.findByTestId(`fuel-segment-row-${bothSummary.id}`);
    expect(within(bothRow).getByText('incompleto')).toBeInTheDocument();
    expect(within(bothRow).getAllByText('sin referencia').length).toBeGreaterThanOrEqual(1);
    await user.click(bothRow);
    const bothDetail = await screen.findByLabelText('Detalle del tramo');
    expect(within(bothDetail).getAllByText('sin referencia').length).toBeGreaterThanOrEqual(1);
    expect(within(bothDetail).getAllByText('incompleto').length).toBeGreaterThanOrEqual(1);
    expect(within(bothDetail).getByText(/Viaje con veredicto incompleto/)).toBeInTheDocument();
    expect(
      within(bothDetail).getByText('La unidad no tiene rendimiento de referencia'),
    ).toBeInTheDocument();
    expect(bothDetail).toHaveTextContent('No comparable · sin referencia');
  });

  it('muestra error de unidades y reintenta el selector con inactivas', async () => {
    const inactiveId = '04950000-0000-7000-8000-000000000904';
    const api = mockApi({
      role: 'supervisor',
      segments: [],
      failUnitsOnce: true,
      units: [
        { id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
        { id: inactiveId, code: 'U-05', plate: 'JHM-3350-D', isActive: false },
      ],
    });
    const user = userEvent.setup();
    renderAt('/combustible/tramos');
    await screen.findByText('Sin tramos de consumo todavía.');
    expect(
      await screen.findByText('No se pudieron cargar las unidades.'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByLabelText('Unidad')).queryByRole('option', {
        name: 'U-05 · JHM-3350-D · inactiva',
      }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() =>
      expect(
        within(screen.getByLabelText('Unidad')).getByRole('option', {
          name: 'U-05 · JHM-3350-D · inactiva',
        }),
      ).toBeInTheDocument(),
    );
    expect(
      screen.queryByText('No se pudieron cargar las unidades.'),
    ).not.toBeInTheDocument();
    expect(api.calls.filter((call) => call.url.endsWith('/fuel/units'))).toHaveLength(2);
  });

  it('usa /fuel/units en el selector con inactivas y filtra por inactiva', async () => {
    const inactiveId = '04950000-0000-7000-8000-000000000901';
    const api = mockApi({
      role: 'supervisor',
      segments: [],
      units: [
        { id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
        { id: inactiveId, code: 'U-05', plate: 'JHM-3350-D', isActive: false },
      ],
    });
    const user = userEvent.setup();
    renderAt('/combustible/tramos');
    await screen.findByText('Sin tramos de consumo todavía.');

    const select = screen.getByLabelText('Unidad');
    const options = within(select).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([
      'Todas',
      'U-01 · JHM-2481-A',
      'U-05 · JHM-3350-D · inactiva',
    ]);
    expect(options[2]).toHaveAttribute('data-unit-active', 'false');
    expect(options[2]).toHaveClass('text-[var(--ink-muted)]');

    await user.selectOptions(select, inactiveId);
    await user.click(screen.getByRole('button', { name: 'Aplicar filtros' }));
    await waitFor(() =>
      expect(
        api.calls.some(
          (call) =>
            call.method === 'GET' &&
            call.url.includes('/fuel/segments') &&
            call.url.includes(`unitId=${inactiveId}`),
        ),
      ).toBe(true),
    );
  });
});
