import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { getTodayInTimezone } from '@geokontrol/core';
import type {
  FleetFuelSummary,
  FleetUnitFuelSummary,
  FuelSegmentDetail,
  FuelSegmentSummary,
  Role,
} from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';
import { APP_TIMEZONE } from '../src/lib/datetime.js';

const USER_ID = '01950000-0000-7000-8000-000000000001';
const UNIT_1 = '01950000-0000-7000-8000-000000000101';
const UNIT_2 = '01950000-0000-7000-8000-000000000102';
const UNIT_3 = '01950000-0000-7000-8000-000000000103';
const UNIT_4 = '01950000-0000-7000-8000-000000000104';
const SEG_1 = '01950000-0000-7000-8000-000000000301';
const SEG_2 = '01950000-0000-7000-8000-000000000302';
const SEG_3 = '01950000-0000-7000-8000-000000000303';
const SEG_4 = '01950000-0000-7000-8000-000000000304';
const ISO = '2026-12-15T18:05:00.000Z';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function roleUser(role: Role) {
  const usernames: Record<Role, string> = {
    supervisor: 'm.lopez',
    dueno: 'd.ramirez',
    administrador: 'r.ortega',
    vendedor: 'v.ventas',
  };
  return {
    id: USER_ID,
    username: usernames[role],
    fullName: role === 'supervisor' ? 'Supervisora López' : 'Usuario de Prueba',
    role,
    mustChangePassword: false,
  };
}

function shiftDate(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const shifted = new Date(Date.UTC(year!, month! - 1, day! + days));
  return [
    String(shifted.getUTCFullYear()).padStart(4, '0'),
    String(shifted.getUTCMonth() + 1).padStart(2, '0'),
    String(shifted.getUTCDate()).padStart(2, '0'),
  ].join('-');
}

function defaultRange() {
  const today = getTodayInTimezone(APP_TIMEZONE);
  return { from: shiftDate(today, -29), to: today };
}

const completeComparison = {
  id: '01950000-0000-7000-8000-000000000601',
  version: 2,
  evaluatedAt: ISO,
  referenceL100km: '8.20',
  referenceKmPerL: '12.1951',
  consumptionL100km: '8.4600',
  consumptionKmPerL: '11.8203',
  deviationPct: '3.17',
  isComplete: true,
  incompleteReasons: [],
  isCurrent: true,
};

const noRefComparison = {
  id: '01950000-0000-7000-8000-000000000602',
  version: 1,
  evaluatedAt: ISO,
  referenceL100km: null,
  referenceKmPerL: null,
  consumptionL100km: '10.0000',
  consumptionKmPerL: '10.0000',
  deviationPct: null,
  isComplete: false,
  incompleteReasons: [{ code: 'sin_referencia' as const, tripId: null, detail: null }],
  isCurrent: true,
};

const incompleteComparison = {
  id: '01950000-0000-7000-8000-000000000603',
  version: 1,
  evaluatedAt: ISO,
  referenceL100km: '10.00',
  referenceKmPerL: '10.0000',
  consumptionL100km: '9.0000',
  consumptionKmPerL: '11.1111',
  deviationPct: null,
  isComplete: false,
  incompleteReasons: [{ code: 'viaje_incompleto' as const, tripId: null, detail: null }],
  isCurrent: true,
};

const incompleteSummary: FuelSegmentSummary = {
  id: SEG_4,
  unitId: UNIT_3,
  unitCode: 'U-05',
  status: 'cerrado',
  openedAt: '2026-12-14T12:00:00.000Z',
  closedAt: '2026-12-14T18:00:00.000Z',
  openedByLoadId: '01950000-0000-7000-8000-000000000201',
  closedByLoadId: '01950000-0000-7000-8000-000000000202',
  liters: '9.00',
  costMxn: '225.00',
  distanceM: 100_000,
  observedDistanceM: 100_000,
  estimatedDistanceM: 0,
  completeness: 'incompleto',
  incompleteReasons: [{ code: 'viaje_incompleto', tripId: null, detail: null }],
  frozenAt: null,
  isFrozen: false,
  calculatedAt: ISO,
  comparison: incompleteComparison,
};

function makeUnit(overrides: Partial<FleetUnitFuelSummary> & { unitId: string }): FleetUnitFuelSummary {
  return {
    code: 'U-01',
    plate: 'JHM-2481-A',
    isActive: true,
    referenceL100km: '8.20',
    referenceKmPerL: '12.1951',
    hasReference: true,
    closedSegmentCount: 0,
    completeSegmentCount: 0,
    incompleteSegmentCount: 0,
    totalDistanceM: 0,
    totalLiters: '0.00',
    consumptionL100km: null,
    consumptionKmPerL: null,
    latestSegment: null,
    ...overrides,
  };
}

function makeOverview(overrides: Partial<FleetFuelSummary> = {}): FleetFuelSummary {
  const units: FleetUnitFuelSummary[] = [
    makeUnit({
      unitId: UNIT_1,
      code: 'U-01',
      closedSegmentCount: 3,
      completeSegmentCount: 2,
      incompleteSegmentCount: 1,
      totalDistanceM: 500_000,
      totalLiters: '37.70',
      consumptionL100km: '7.5400',
      consumptionKmPerL: '13.2626',
      latestSegment: {
        segmentId: SEG_1,
        closedAt: '2026-12-15T17:30:00.000Z',
        comparison: completeComparison,
      },
    }),
    makeUnit({
      unitId: UNIT_2,
      code: 'U-02',
      plate: null,
      referenceL100km: null,
      referenceKmPerL: null,
      hasReference: false,
      closedSegmentCount: 1,
      completeSegmentCount: 1,
      totalDistanceM: 100_000,
      totalLiters: '10.00',
      consumptionL100km: '10.0000',
      consumptionKmPerL: '10.0000',
      latestSegment: {
        segmentId: SEG_2,
        closedAt: '2026-12-13T17:30:00.000Z',
        comparison: noRefComparison,
      },
    }),
    makeUnit({
      unitId: UNIT_3,
      code: 'U-05',
      plate: 'JHM-3350-D',
      isActive: false,
      referenceL100km: '10.00',
      referenceKmPerL: '10.0000',
      hasReference: true,
      closedSegmentCount: 1,
      completeSegmentCount: 0,
      incompleteSegmentCount: 1,
      latestSegment: {
        segmentId: SEG_4,
        closedAt: '2026-12-14T18:00:00.000Z',
        comparison: incompleteComparison,
      },
    }),
    makeUnit({
      unitId: UNIT_4,
      code: 'U-06',
      plate: 'JHM-9988-Z',
      referenceL100km: null,
      referenceKmPerL: null,
      hasReference: false,
    }),
  ];
  return {
    generatedAt: ISO,
    filters: { unitId: null, from: null, to: null },
    fleet: {
      averageL100km: '7.5400',
      averageKmPerL: '13.2626',
      totalDistanceM: 500_000,
      totalLiters: '37.70',
      segmentCount: 2,
      incompleteSegmentCount: 1,
    },
    units,
    incompleteSegments: [incompleteSummary],
    ...overrides,
  };
}

function makeDetail(segment: FuelSegmentSummary): FuelSegmentDetail {
  return { segment, loads: [], trips: [] };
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
  overview?: (url: string) => FleetFuelSummary | Response | Promise<FleetFuelSummary | Response>;
  segments?: FuelSegmentSummary[];
  details?: Record<string, FuelSegmentDetail>;
  failOverviewOnce?: boolean;
  failUnitsOnce?: boolean;
  deferOverview?: boolean;
}

function mockApi(options: MockOptions = {}) {
  const role = options.role ?? 'supervisor';
  const calls: Array<{ url: string; method: string }> = [];
  let overviewFailures = options.failOverviewOnce ? 1 : 0;
  let unitsFailures = options.failUnitsOnce ? 1 : 0;
  let releaseOverview: (() => void) | null = null;
  const overviewReady = new Promise<void>((resolve) => {
    releaseOverview = resolve;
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
        items: [
          { id: UNIT_1, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
          { id: UNIT_2, code: 'U-02', plate: null, isActive: true },
          { id: UNIT_4, code: 'U-06', plate: 'JHM-9988-Z', isActive: true },
          { id: UNIT_3, code: 'U-05', plate: 'JHM-3350-D', isActive: false },
        ],
      });
    }
    if (url.includes('/fuel/overview')) {
      if (options.failOverviewOnce && overviewFailures > 0) {
        overviewFailures -= 1;
        return jsonResponse({ code: 'INTERNAL_ERROR', message: 'Fallo de prueba.' }, 500);
      }
      if (options.deferOverview) await overviewReady;
      const result = options.overview ? await options.overview(url) : makeOverview();
      if (result instanceof Response) return result;
      return jsonResponse(result);
    }
    if (url.includes('/fuel/segments/') && method === 'GET') {
      const id = url.split('/fuel/segments/')[1]!.split('?')[0]!;
      const segment = options.segments?.find((item) => item.id === id);
      const fallback = makeOverview().units.find(
        (unit) => unit.latestSegment?.segmentId === id,
      )?.latestSegment;
      if (options.details?.[id]) return jsonResponse(options.details[id]);
      if (segment) return jsonResponse(makeDetail(segment));
      if (fallback) {
        return jsonResponse(
          makeDetail({
            id,
            unitId: UNIT_1,
            unitCode: 'U-01',
            status: 'cerrado',
            openedAt: '2026-12-15T14:00:00.000Z',
            closedAt: fallback.closedAt,
            openedByLoadId: '01950000-0000-7000-8000-000000000201',
            closedByLoadId: '01950000-0000-7000-8000-000000000202',
            liters: '40.00',
            costMxn: '1000.00',
            distanceM: 500_000,
            observedDistanceM: 500_000,
            estimatedDistanceM: 0,
            completeness: 'completo',
            incompleteReasons: [],
            frozenAt: null,
            isFrozen: false,
            calculatedAt: ISO,
            comparison: fallback.comparison,
          }),
        );
      }
      return jsonResponse({ code: 'FUEL_SEGMENT_NOT_FOUND', message: 'No existe.' }, 404);
    }
    if (url.includes('/fuel/segments') && method === 'GET') {
      return jsonResponse({ items: options.segments ?? [], nextCursor: null });
    }
    if (url.includes('/fuel/loads') && method === 'GET') {
      return jsonResponse({ items: [], counts: { total: 0 }, nextCursor: null });
    }
    if (url.includes('/admin/users')) {
      return jsonResponse({ items: [], nextCursor: null });
    }
    return jsonResponse({ code: 'NOT_FOUND', message: 'No encontrado.' }, 404);
  });

  return {
    calls,
    releaseOverview() {
      releaseOverview?.();
    },
  };
}

describe('E04-S4 Combustible - vistas por rol, selector y Vista global', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('redirige /combustible por rol: supervisor a Tramos, dueño a Vista global y administrador fuera', async () => {
    const supervisorMock = mockApi({ role: 'supervisor' });
    renderAt('/combustible');
    expect(await screen.findByText('Sin tramos de consumo todavía.')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Tramos' })).toHaveAttribute('aria-selected', 'true');
    expect(
      supervisorMock.calls.some((call) => call.url.includes('/fuel/segments')),
    ).toBe(true);
    expect(
      supervisorMock.calls.some((call) => call.url.includes('/fuel/overview')),
    ).toBe(false);
  });

  it('el dueño entra por defecto a Vista global y no ve acciones de escritura', async () => {
    const range = defaultRange();
    const mock = mockApi({ role: 'dueno' });
    renderAt('/combustible');
    expect(await screen.findByRole('heading', { name: 'Vista global' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Vista global' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await waitFor(() =>
      expect(
        mock.calls.some(
          (call) =>
            call.url.includes('/fuel/overview') &&
            call.url.includes(`from=${range.from}`) &&
            call.url.includes(`to=${range.to}`),
        ),
      ).toBe(true),
    );
    expect(screen.queryByRole('button', { name: /Capturar carga/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Corregir carga/ })).not.toBeInTheDocument();
  });

  it('muestra la Vista global con promedio como contexto, tabla por unidad, incompletos aparte y Abrir tramo', async () => {
    const range = defaultRange();
    const mock = mockApi({ role: 'supervisor' });
    const user = userEvent.setup();
    renderAt('/combustible/global');

    const card = await screen.findByLabelText('Promedio de flota');
    expect(within(card).getByText('13.2626 km/L')).toBeInTheDocument();
    expect(
      within(card).getByText(
        'Contexto ponderado por kilómetros de los tramos cerrados completos. No es la vara de comparación: cada unidad se compara contra su referencia.',
      ),
    ).toBeInTheDocument();
    expect(within(card).getByText('37.70 L')).toBeInTheDocument();
    expect(within(card).getByText('Tramos completos')).toBeInTheDocument();
    expect(within(card).getByText('Tramos incompletos')).toBeInTheDocument();
    expect(within(card).getByText('2')).toBeInTheDocument();
    expect(within(card).getByText('1')).toBeInTheDocument();

    await waitFor(() =>
      expect(
        mock.calls.some(
          (call) =>
            call.url.includes('/fuel/overview') &&
            call.url.includes(`from=${range.from}`) &&
            call.url.includes(`to=${range.to}`),
        ),
      ).toBe(true),
    );
    expect(screen.getByLabelText('Desde')).toHaveValue(range.from);
    expect(screen.getByLabelText('Hasta')).toHaveValue(range.to);

    const row1 = await screen.findByTestId(`fuel-overview-unit-${UNIT_1}`);
    expect(within(row1).getByText('12.1951 km/L')).toBeInTheDocument();
    expect(within(row1).getByText('11.8203 km/L')).toBeInTheDocument();
    expect(within(row1).getByText('13.2626 km/L')).toBeInTheDocument();
    expect(within(row1).getByText('2 completos · 1 incompletos')).toBeInTheDocument();
    expect(within(row1).getByText('3.17 %')).toBeInTheDocument();
    expect(within(row1).getByText('consume más que la referencia')).toBeInTheDocument();
    expect(within(row1).getByText('completo')).toBeInTheDocument();

    const row2 = screen.getByTestId(`fuel-overview-unit-${UNIT_2}`);
    expect(within(row2).getAllByText('sin referencia').length).toBeGreaterThanOrEqual(1);
    expect(within(row2).getByText('No comparable')).toBeInTheDocument();
    expect(within(row2).getAllByText('10.0000 km/L').length).toBeGreaterThanOrEqual(1);

    const row3 = screen.getByTestId(`fuel-overview-unit-${UNIT_3}`);
    expect(within(row3).getByText('inactiva')).toBeInTheDocument();
    expect(within(row3).getByText('Sin tramos completos')).toBeInTheDocument();
    expect(within(row3).getByText('0 completos · 1 incompletos')).toBeInTheDocument();
    expect(within(row3).getByText('No comparable')).toBeInTheDocument();
    expect(within(row3).getAllByText('incompleto').length).toBeGreaterThanOrEqual(1);

    const row4 = screen.getByTestId(`fuel-overview-unit-${UNIT_4}`);
    expect(within(row4).getAllByText('Sin tramo cerrado').length).toBeGreaterThanOrEqual(2);
    expect(within(row4).getByText('Sin tramos completos')).toBeInTheDocument();
    expect(within(row4).getByText('0 completos · 0 incompletos')).toBeInTheDocument();

    const incompleteSection = screen.getByLabelText('Tramos incompletos');
    expect(within(incompleteSection).getByText('Tramos incompletos (1)')).toBeInTheDocument();
    expect(
      within(incompleteSection).getByText(
        'Se calculan, pero no son comparables ni entran al promedio de flota.',
      ),
    ).toBeInTheDocument();
    expect(within(incompleteSection).getByText('U-05')).toBeInTheDocument();
    expect(
      within(incompleteSection).getByText('Viaje con veredicto incompleto'),
    ).toBeInTheDocument();

    expect(screen.queryByRole('button', { name: 'Abrir tramo' })).not.toBeInTheDocument();
    await user.click(row1);
    const openSegment = await screen.findByRole('button', { name: 'Abrir tramo' });
    await user.click(openSegment);
    expect(await screen.findByLabelText('Detalle del tramo')).toBeInTheDocument();
    await waitFor(() =>
      expect(
        mock.calls.some(
          (call) => call.method === 'GET' && call.url.includes(`/fuel/segments/${SEG_1}`),
        ),
      ).toBe(true),
    );
  });

  it('filtra por unidad inactiva, Limpiar filtros vuelve a últimos 30 días y distingue estado vacío por filtro', async () => {
    const range = defaultRange();
    const mock = mockApi({
      role: 'supervisor',
      overview: (url) =>
        url.includes(`unitId=${UNIT_3}`)
          ? makeOverview({
              filters: { unitId: UNIT_3, from: range.from, to: range.to },
              units: [],
              fleet: {
                averageL100km: null,
                averageKmPerL: null,
                totalDistanceM: 0,
                totalLiters: '0.00',
                segmentCount: 0,
                incompleteSegmentCount: 0,
              },
              incompleteSegments: [],
            })
          : makeOverview(),
    });
    const user = userEvent.setup();
    renderAt('/combustible/global');
    await screen.findByTestId(`fuel-overview-unit-${UNIT_1}`);

    const unitSelect = screen.getByLabelText('Unidad');
    expect(
      within(unitSelect).getByRole('option', { name: 'U-05 · JHM-3350-D · inactiva' }),
    ).toBeInTheDocument();

    await user.selectOptions(unitSelect, UNIT_3);
    await user.clear(screen.getByLabelText('Desde'));
    await user.type(screen.getByLabelText('Desde'), shiftDate(range.from, -7));
    await user.clear(screen.getByLabelText('Hasta'));
    await user.type(screen.getByLabelText('Hasta'), shiftDate(range.from, -1));
    await user.click(screen.getByRole('button', { name: 'Aplicar filtros' }));

    expect(await screen.findByText('Sin resultados con estos filtros.')).toBeInTheDocument();
    await waitFor(() =>
      expect(
        mock.calls.some(
          (call) =>
            call.url.includes('/fuel/overview') &&
            call.url.includes(`unitId=${UNIT_3}`) &&
            call.url.includes(`from=${shiftDate(range.from, -7)}`) &&
            call.url.includes(`to=${shiftDate(range.from, -1)}`),
        ),
      ).toBe(true),
    );

    const overviewCallsBeforeClear = mock.calls.filter((call) =>
      call.url.includes('/fuel/overview'),
    ).length;
    await user.click(screen.getAllByRole('button', { name: 'Limpiar filtros' })[0]!);
    expect(await screen.findByTestId(`fuel-overview-unit-${UNIT_1}`)).toBeInTheDocument();
    await waitFor(() => {
      const overviewCalls = mock.calls.filter((call) => call.url.includes('/fuel/overview'));
      expect(overviewCalls.length).toBeGreaterThan(overviewCallsBeforeClear);
      const last = overviewCalls.at(-1)!;
      expect(last.url).toContain(`from=${range.from}`);
      expect(last.url).toContain(`to=${range.to}`);
      expect(last.url).not.toContain('unitId=');
    });
    expect(screen.getByLabelText('Desde')).toHaveValue(range.from);
    expect(screen.getByLabelText('Hasta')).toHaveValue(range.to);
  });

  it('muestra carga, error con Reintentar y vista global sin tramos completos', async () => {
    const mock = mockApi({ role: 'supervisor', failOverviewOnce: true });
    const user = userEvent.setup();
    renderAt('/combustible/global');
    expect(await screen.findByText('No se pudo cargar la vista global.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByTestId(`fuel-overview-unit-${UNIT_1}`)).toBeInTheDocument();
    expect(
      mock.calls.filter((call) => call.url.includes('/fuel/overview')).length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('muestra Cargando y el estado sin tramos completos todavía', async () => {
    const mock = mockApi({
      role: 'dueno',
      deferOverview: true,
      overview: () =>
        makeOverview({
          fleet: {
            averageL100km: null,
            averageKmPerL: null,
            totalDistanceM: 0,
            totalLiters: '0.00',
            segmentCount: 0,
            incompleteSegmentCount: 1,
          },
          units: [
            makeUnit({
              unitId: UNIT_4,
              code: 'U-06',
              plate: 'JHM-9988-Z',
            }),
          ],
          incompleteSegments: [incompleteSummary],
        }),
    });
    renderAt('/combustible/global');
    expect((await screen.findAllByText('Cargando vista global…')).length).toBeGreaterThan(0);
    mock.releaseOverview();
    expect(
      await screen.findByText('Promedio de flota: sin tramos completos todavía'),
    ).toBeInTheDocument();
    expect(screen.getByText('Tramos incompletos (1)')).toBeInTheDocument();
    const row4 = screen.getByTestId(`fuel-overview-unit-${UNIT_4}`);
    expect(within(row4).getByText('sin tramos')).toBeInTheDocument();
  });

  it('deriva estado y desviación de la comparación conservada y valida el rango de fechas', async () => {
    const mock = mockApi({
      role: 'supervisor',
      overview: () =>
        makeOverview({
          units: [
            makeUnit({
              unitId: UNIT_1,
              code: 'U-01',
              referenceL100km: null,
              referenceKmPerL: null,
              hasReference: false,
              closedSegmentCount: 1,
              completeSegmentCount: 1,
              latestSegment: {
                segmentId: SEG_1,
                closedAt: '2026-12-15T17:30:00.000Z',
                comparison: completeComparison,
              },
            }),
            makeUnit({
              unitId: UNIT_2,
              code: 'U-02',
              plate: null,
              referenceL100km: '9.00',
              referenceKmPerL: '11.1111',
              hasReference: true,
              closedSegmentCount: 1,
              completeSegmentCount: 1,
              latestSegment: {
                segmentId: SEG_2,
                closedAt: '2026-12-13T17:30:00.000Z',
                comparison: noRefComparison,
              },
            }),
            makeUnit({
              unitId: UNIT_4,
              code: 'U-06',
              plate: 'JHM-9988-Z',
            }),
          ],
          incompleteSegments: [],
        }),
    });
    const user = userEvent.setup();
    renderAt('/combustible/global');

    const row1 = await screen.findByTestId(`fuel-overview-unit-${UNIT_1}`);
    expect(within(row1).getAllByText('sin referencia').length).toBeGreaterThanOrEqual(1);
    expect(within(row1).getByText('3.17 %')).toBeInTheDocument();
    expect(within(row1).getByText('completo')).toBeInTheDocument();

    const row2 = screen.getByTestId(`fuel-overview-unit-${UNIT_2}`);
    expect(within(row2).getAllByText('sin referencia').length).toBeGreaterThanOrEqual(1);
    expect(within(row2).getByText('No comparable')).toBeInTheDocument();

    const row4 = screen.getByTestId(`fuel-overview-unit-${UNIT_4}`);
    expect(within(row4).getByText('sin tramos')).toBeInTheDocument();

    const beforeCalls = mock.calls.filter((call) => call.url.includes('/fuel/overview')).length;
    await user.clear(screen.getByLabelText('Desde'));
    await user.type(screen.getByLabelText('Desde'), '2026-12-20');
    await user.clear(screen.getByLabelText('Hasta'));
    await user.type(screen.getByLabelText('Hasta'), '2026-12-10');
    await user.click(screen.getByRole('button', { name: 'Aplicar filtros' }));
    expect(
      await screen.findByText('La fecha Desde no puede ser posterior a Hasta.'),
    ).toBeInTheDocument();
    expect(
      mock.calls.filter((call) => call.url.includes('/fuel/overview')).length,
    ).toBe(beforeCalls);
  });

  it('exige ambos extremos y al dejar ambas fechas vacías aplica el rango por defecto de 30 días', async () => {
    const range = defaultRange();
    const mock = mockApi({ role: 'supervisor' });
    const user = userEvent.setup();
    renderAt('/combustible/global');
    await screen.findByTestId(`fuel-overview-unit-${UNIT_1}`);

    const overviewCallsBefore = mock.calls.filter((call) =>
      call.url.includes('/fuel/overview'),
    ).length;
    await user.clear(screen.getByLabelText('Desde'));
    await user.click(screen.getByRole('button', { name: 'Aplicar filtros' }));
    expect(await screen.findByText('Indica Desde y Hasta.')).toBeInTheDocument();
    expect(
      mock.calls.filter((call) => call.url.includes('/fuel/overview')).length,
    ).toBe(overviewCallsBefore);

    await user.clear(screen.getByLabelText('Hasta'));
    await user.click(screen.getByRole('button', { name: 'Aplicar filtros' }));
    await waitFor(() => {
      const overviewCalls = mock.calls.filter((call) => call.url.includes('/fuel/overview'));
      expect(overviewCalls.length).toBeGreaterThan(overviewCallsBefore);
      const last = overviewCalls.at(-1)!;
      expect(last.url).toContain(`from=${range.from}`);
      expect(last.url).toContain(`to=${range.to}`);
    });
    expect(screen.getByLabelText('Desde')).toHaveValue(range.from);
    expect(screen.getByLabelText('Hasta')).toHaveValue(range.to);
  });

  it('muestra error de unidades y reintenta el selector incluyendo inactivas', async () => {
    const mock = mockApi({ role: 'supervisor', failUnitsOnce: true });
    const user = userEvent.setup();
    renderAt('/combustible/global');
    await screen.findByTestId(`fuel-overview-unit-${UNIT_1}`);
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
    expect(mock.calls.filter((call) => call.url.endsWith('/fuel/units'))).toHaveLength(2);
  });

  it('rotula Último tramo evaluado y avisa del cerrado posterior sin calcular', async () => {
    const laterUnevaluated: FuelSegmentSummary = {
      id: '04950000-0000-7000-8000-000000000399',
      unitId: UNIT_1,
      unitCode: 'U-01',
      status: 'cerrado',
      openedAt: '2026-12-16T08:00:00.000Z',
      closedAt: '2026-12-16T09:00:00.000Z',
      openedByLoadId: '01950000-0000-7000-8000-000000000201',
      closedByLoadId: '01950000-0000-7000-8000-000000000202',
      liters: '30.00',
      costMxn: '750.00',
      distanceM: 0,
      observedDistanceM: 0,
      estimatedDistanceM: 0,
      completeness: 'sin_calcular',
      incompleteReasons: [],
      frozenAt: null,
      isFrozen: false,
      calculatedAt: null,
      comparison: null,
    };
    const earlierUnevaluated: FuelSegmentSummary = {
      ...laterUnevaluated,
      id: '04950000-0000-7000-8000-000000000398',
      unitId: UNIT_2,
      unitCode: 'U-02',
      openedAt: '2026-12-12T08:00:00.000Z',
      closedAt: '2026-12-12T09:00:00.000Z',
    };
    mockApi({
      role: 'supervisor',
      overview: () =>
        makeOverview({ incompleteSegments: [laterUnevaluated, earlierUnevaluated] }),
    });
    const user = userEvent.setup();
    renderAt('/combustible/global');

    const row1 = await screen.findByTestId(`fuel-overview-unit-${UNIT_1}`);
    expect(within(row1).getByText('Último tramo evaluado')).toBeInTheDocument();
    expect(
      within(row1).getByText(/cerrado posterior sin calcular/),
    ).toBeInTheDocument();

    const row2 = screen.getByTestId(`fuel-overview-unit-${UNIT_2}`);
    expect(within(row2).queryByText('Último tramo evaluado')).not.toBeInTheDocument();
    expect(within(row2).queryByText(/cerrado posterior sin calcular/)).not.toBeInTheDocument();

    await user.click(row1);
    const summaryRow = row1.nextElementSibling as HTMLElement;
    expect(summaryRow).toHaveTextContent('Último tramo evaluado');
    expect(
      within(summaryRow).getByText(/cerrado posterior sin calcular/),
    ).toBeInTheDocument();
  });

  it('redirige al administrador fuera de /combustible', async () => {
    mockApi({ role: 'administrador' });
    renderAt('/combustible');
    expect(await screen.findByRole('heading', { name: 'Cuentas y roles' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Combustible' })).not.toBeInTheDocument();
  });

  it('ofrece la entrada Combustible en la navegación del dueño desde su inicio', async () => {
    mockApi({ role: 'dueno' });
    renderAt('/analisis');
    expect(await screen.findByRole('heading', { name: 'Planeado contra real' })).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Combustible' });
    expect(link).toHaveAttribute('href', '/combustible');
  });
});
