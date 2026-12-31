import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { getTodayInTimezone, type Role } from '@geokontrol/core';
import type {
  CatalogAssistant,
  CatalogFuelStation,
  CatalogOperator,
  CatalogUnit,
  CatalogWarehouse,
  DispatchBoard,
  DispatchCatalogs,
  DispatchShipment,
  DispatchShipmentRouteResponse,
  ListDispatchShipmentsResponse,
  OrderMode,
  PlanStopInput,
  ShipmentOrderRef,
  TripDetail,
  TripListResponse,
  TripPlan,
  TripSummary,
} from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { DispatchPage } from '../src/pages/DispatchPage.js';
import { FakeEventSource, installFakeEventSource } from './fake-event-source.js';

const TZ = 'America/Mexico_City';
const TODAY = getTodayInTimezone(TZ);
const TOMORROW = getTodayInTimezone(TZ, new Date(Date.now() + 86_400_000));
const YESTERDAY = getTodayInTimezone(TZ, new Date(Date.now() - 86_400_000));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

let sequence = 0;

function makeOrder(overrides: Partial<ShipmentOrderRef> & { erpFolio: string }): ShipmentOrderRef {
  sequence += 1;
  return {
    id: `01950000-0000-7000-8000-${String(sequence).padStart(12, '0')}`,
    erpFolio: overrides.erpFolio,
    customerId: overrides.customerId ?? `01950000-0000-7000-9000-${String(sequence).padStart(12, '0')}`,
    customerNameSnapshot: overrides.customerNameSnapshot ?? `Cliente ${overrides.erpFolio}`,
    deliveryAddressSnapshot:
      overrides.deliveryAddressSnapshot ?? `Blvd. Tula 1200, ${overrides.erpFolio}`,
    deliveryLat: overrides.deliveryLat ?? 21.11,
    deliveryLng: overrides.deliveryLng ?? -101.63,
    contactPhone: overrides.contactPhone ?? '477 123 4567',
    deliveryWindowText: overrides.deliveryWindowText ?? '09:00 a 14:00',
    jointDeliveryGroupId: overrides.jointDeliveryGroupId ?? null,
    probableDeliveryDate: overrides.probableDeliveryDate ?? TODAY,
    status: overrides.status ?? 'capturado',
  };
}

function makeShipment(overrides: {
  id?: string;
  orders: ShipmentOrderRef[];
  date?: string;
  lat?: number;
  lng?: number;
  distanceMeters?: number;
  etaSeconds?: number;
  jointDelivery?: boolean;
  reservation?: DispatchShipment['reservation'];
  activeTrip?: DispatchShipment['activeTrip'];
}): DispatchShipment {
  sequence += 1;
  const orders = overrides.orders;
  const earliest = orders.reduce(
    (acc, order) =>
      order.probableDeliveryDate < acc ? order.probableDeliveryDate : acc,
    orders[0]?.probableDeliveryDate ?? TODAY,
  );
  return {
    id: overrides.id ?? `01950000-0000-7000-a000-${String(sequence).padStart(12, '0')}`,
    deliveryPointId: null,
    lat: overrides.lat ?? 21.11,
    lng: overrides.lng ?? -101.63,
    orderCount: orders.length,
    customerCount: new Set(orders.map((order) => order.customerId)).size,
    orderIds: orders.map((order) => order.id),
    jointDelivery:
      overrides.jointDelivery ?? orders.some((order) => order.jointDeliveryGroupId !== null),
    earliestDeliveryDate: overrides.date ?? earliest,
    etaSeconds: overrides.etaSeconds ?? 1800,
    distanceMeters: overrides.distanceMeters ?? 24600,
    orders,
    reservation: overrides.reservation ?? null,
    activeTrip: overrides.activeTrip ?? null,
  };
}

function makeList(options: {
  items: DispatchShipment[];
  overdue?: DispatchShipment[];
  pairs?: Array<{ a: string; b: string; distanceMeters: number }>;
  today: number;
  upcoming?: number;
}): ListDispatchShipmentsResponse {
  return {
    items: options.items,
    overdue: options.overdue ?? [],
    suggestedPairs: (options.pairs ?? []).map((pair) => ({
      aShipmentId: pair.a,
      bShipmentId: pair.b,
      distanceMeters: pair.distanceMeters,
    })),
    counts: {
      today: options.today,
      upcoming: options.upcoming ?? 0,
      overdue: options.overdue?.length ?? 0,
    },
  };
}

function routeResponse(
  overrides: Partial<DispatchShipmentRouteResponse> = {},
): DispatchShipmentRouteResponse {
  return {
    outcome: 'ruta_disponible',
    distanceMeters: 24600,
    durationSeconds: 1800,
    geometry: [
      { lat: 21.10421, lng: -101.62184 },
      { lat: 21.108, lng: -101.626 },
      { lat: 21.11, lng: -101.63 },
    ],
    ...overrides,
  };
}

const UNIT: CatalogUnit = {
  id: '01950000-0000-7000-c000-000000000001',
  code: '07',
  plate: null,
  isActive: true,
};

const OPERATOR: CatalogOperator = {
  id: '01950000-0000-7000-c000-000000000002',
  fullName: 'Luis Ramírez',
  phone: null,
  isActive: true,
};

const FUEL_STATION: CatalogFuelStation = {
  id: '01950000-0000-7000-c100-000000000001',
  name: 'Pemex Tula Norte',
  lat: 21.05,
  lng: -101.55,
  isActive: true,
};

const FUEL_STATION_SECOND: CatalogFuelStation = {
  id: '01950000-0000-7000-c100-000000000002',
  name: 'Pemex Tula Sur',
  lat: 21.15,
  lng: -101.45,
  isActive: true,
};

const WAREHOUSE: CatalogWarehouse = {
  id: '01950000-0000-7000-c200-000000000001',
  name: 'Almacén Norte',
  lat: 21.02,
  lng: -101.5,
  loadingMinutes: 30,
  isActive: true,
};

const WAREHOUSE_FORTY_FIVE: CatalogWarehouse = {
  id: '01950000-0000-7000-c200-000000000002',
  name: 'Almacén Sur',
  lat: 21.18,
  lng: -101.42,
  loadingMinutes: 45,
  isActive: true,
};

/** Minutos de servicio por almacén, como los devolvería el catálogo. */
const WAREHOUSE_MINUTES = new Map<string, number>([
  [WAREHOUSE.id, WAREHOUSE.loadingMinutes],
  [WAREHOUSE_FORTY_FIVE.id, WAREHOUSE_FORTY_FIVE.loadingMinutes],
]);

/** Rótulo compuesto por el backend desde el catálogo (AD-27, decisión del plan). */
function labelFor(stop: PlanStopInput): string | null {
  if (stop.stopType === 'comida') return 'Comida';
  if (stop.stopType === 'gasolinera') {
    const station = [FUEL_STATION, FUEL_STATION_SECOND].find(
      (candidate) => candidate.id === stop.fuelStationId,
    );
    return `Gasolinera · ${station?.name ?? 'Gasolinera'}`;
  }
  if (stop.stopType === 'almacen') {
    const warehouse = [WAREHOUSE, WAREHOUSE_FORTY_FIVE].find(
      (candidate) => candidate.id === stop.warehouseId,
    );
    return `Almacén · ${warehouse?.name ?? 'Almacén'}`;
  }
  return null;
}

const CATALOGS: DispatchCatalogs = {
  units: [UNIT],
  operators: [OPERATOR],
  assistants: [],
  fuelStations: [FUEL_STATION],
  warehouses: [WAREHOUSE],
  settings: { stopServiceMinutes: 15, dispatchReservationMinutes: 20 },
};

interface PlanRequestBody {
  departureAt: string;
  orderMode: OrderMode;
  pivotShipmentId?: string;
  stops: PlanStopInput[];
}

interface SaveRequestBody extends PlanRequestBody {
  draftId: string;
  unitId?: string;
  operatorId?: string;
}

const PLAN_GEOMETRY = [
  { lat: 21.10421, lng: -101.62184 },
  { lat: 21.11, lng: -101.63 },
  { lat: 21.12, lng: -101.64 },
];

function isRoutableStop(stop: PlanStopInput): boolean {
  return stop.stopType !== 'comida';
}

/** Minutos congelados por parada, igual que AD-27. */
function serviceMinutesFor(stop: PlanStopInput): number {
  if (stop.stopType === 'comida') return 60;
  if (stop.stopType === 'gasolinera') return 0;
  if (stop.stopType === 'almacen') {
    return WAREHOUSE_MINUTES.get(stop.warehouseId ?? '') ?? 30;
  }
  return 15;
}

/** Plan del backend para las pruebas: nunca calcula nada en el cliente. */
function buildPlan(
  body: PlanRequestBody,
  options: { reverse?: boolean; legSeconds?: number } = {},
): TripPlan {
  const sequence = options.reverse ? [...body.stops].reverse() : body.stops;
  const legSeconds = options.legSeconds ?? 600;
  const routable = sequence.filter(isRoutableStop);
  const legCount = routable.length === 0 ? 0 : routable.length + 1;
  const nodes = ['center', ...routable.map((stop) => stop.clientId), 'center'];
  const legs = Array.from({ length: legCount }, (_, index) => ({
    fromStopClientId: nodes[index]!,
    toStopClientId: nodes[index + 1]!,
    durationSeconds: legSeconds,
    distanceMeters: 10_000,
  }));
  const serviceSeconds = sequence.reduce(
    (sum, stop) => sum + serviceMinutesFor(stop) * 60,
    0,
  );
  const totalDurationSeconds = legCount * legSeconds + serviceSeconds;
  const departureMs = new Date(body.departureAt).getTime();
  let cursor = departureMs;
  const stops = sequence.map((stop, index) => {
    if (isRoutableStop(stop)) {
      cursor += legSeconds * 1000;
    }
    const etaAt = new Date(cursor).toISOString();
    const serviceMinutes = serviceMinutesFor(stop);
    cursor += serviceMinutes * 60_000;
    return {
      clientId: stop.clientId,
      stopType: stop.stopType,
      sequence: index + 1,
      lat: isRoutableStop(stop) ? 21.11 + index * 0.01 : null,
      lng: isRoutableStop(stop) ? -101.63 - index * 0.01 : null,
      label: labelFor(stop),
      serviceMinutes,
      etaAt,
    };
  });
  // El último tramo es el regreso al centro.
  if (legCount > 0) {
    cursor += legSeconds * 1000;
  }

  return {
    departureAt: new Date(departureMs).toISOString(),
    returnAt: new Date(cursor).toISOString(),
    stops,
    route: {
      orderMode: body.orderMode,
      osrmService: body.orderMode === 'propuesto' ? 'trip' : 'route',
      geometry: PLAN_GEOMETRY,
      legs,
      totalDurationSeconds,
      totalDistanceMeters: legCount * 10_000,
      serviceSeconds,
      computedAt: new Date().toISOString(),
    },
    totals: {
      stops: sequence.length,
      deliveries: sequence.filter((stop) => stop.stopType === 'entrega').length,
      customers: sequence.filter((stop) => stop.stopType === 'entrega').length,
      durationSeconds: totalDurationSeconds,
      distanceMeters: legCount * 10_000,
    },
  };
}

function buildTripDetail(body: SaveRequestBody): TripDetail {
  const plan = buildPlan(body);
  const unit = CATALOGS.units.find((candidate) => candidate.id === body.unitId) ?? UNIT;
  const operator =
    CATALOGS.operators.find((candidate) => candidate.id === body.operatorId) ?? OPERATOR;
  const stops = body.stops.map((stop, index) => {
    const planStop = plan.stops[index];
    return {
      id: `01950000-0000-7000-d000-${String(index + 1).padStart(12, '0')}`,
      sequence: index + 1,
      stopType: stop.stopType,
      deliveryPointId: null,
      fuelStationId: stop.fuelStationId ?? null,
      warehouseId: stop.warehouseId ?? null,
      label: planStop?.label ?? null,
      lat: planStop?.lat ?? null,
      lng: planStop?.lng ?? null,
      serviceMinutes: planStop?.serviceMinutes ?? 0,
      etaAt: planStop?.etaAt ?? null,
      orders: [],
    };
  });

  return {
    trip: {
      id: '01950000-0000-7000-e000-000000000001',
      tripNumber: 1,
      operationalDate: TODAY,
      status: 'asignado',
      startSource: null,
      unit,
      operator,
      assistantCount: 0,
      stopCount: stops.length,
      deliveryCount: stops.filter((stop) => stop.stopType === 'entrega').length,
      plannedDepartureAt: plan.departureAt,
      plannedReturnAt: plan.returnAt,
      startedAt: null,
      closedAt: null,
      cancelledAt: null,
      totalDurationSeconds: plan.route.totalDurationSeconds,
      totalDistanceMeters: plan.route.totalDistanceMeters,
    },
    crew: { unit, operator, assistants: [] },
    stops,
    plannedRoute: plan.route,
    departureCenter: { lat: 21.10421, lng: -101.62184 },
    auditEvents: [],
    resolvableOrders: [],
  };
}

interface FetchOptions {
  role?: Role;
  companyConfigured?: boolean;
  list: () => ListDispatchShipmentsResponse;
  beforeList?: () => Promise<void>;
  listFailure?: () => { status: number; body: unknown } | null;
  route?: (shipmentId: string) => DispatchShipmentRouteResponse;
  merge?: (
    shipmentId: string,
    targetShipmentId: string,
  ) => { status: number; body: unknown } | null;
  catalogs?: () => { status: number; body: unknown } | DispatchCatalogs;
  crewAvailability?: (params: {
    unitId?: string;
    operatorId?: string;
  }) => { status: number; body: unknown };
  reserve?: (
    draftId: string,
    shipmentIds: string[],
  ) => { status: number; body: unknown };
  plan?: (draftId: string, body: PlanRequestBody) => { status: number; body: unknown };
  save?: (body: SaveRequestBody) => { status: number; body: unknown };
  trips?: () => { status: number; body: unknown } | TripListResponse;
  tripDetail?: (tripId: string) => { status: number; body: unknown } | TripDetail;
  board?: () => { status: number; body: unknown } | DispatchBoard;
  updateStops?: (tripId: string, body: unknown) => { status: number; body: unknown };
  crew?: (tripId: string, body: unknown) => { status: number; body: unknown };
  depart?: (tripId: string) => { status: number; body: unknown };
  close?: (tripId: string, body: unknown) => { status: number; body: unknown };
  resolve?: (tripId: string, body: unknown) => { status: number; body: unknown };
  exclude?: (tripId: string, body: unknown) => { status: number; body: unknown };
  cancel?: (tripId: string, body: unknown) => { status: number; body: unknown };
  conclude?: (tripId: string, body: unknown) => { status: number; body: unknown };
}

interface RecordedCall {
  url: string;
  method: string;
  body: unknown;
}

function setupFetch(options: FetchOptions) {
  const calls: RecordedCall[] = [];
  const role = options.role ?? 'supervisor';

  const defaultReserve = (draftId: string, shipmentIds: string[]) => ({
    status: 200,
    body: {
      reservations: shipmentIds.map((shipmentId) => ({
        supervisorId: '01950000-0000-7000-8000-000000000001',
        supervisorName: 'Ana Torres',
        draftId,
        reservedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 20 * 60_000).toISOString(),
        mine: true,
      })),
      conflicts: [],
    },
  });

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const parsedBody = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, method, body: parsedBody });

    if (url.endsWith('/auth/me')) {
      return jsonResponse({
        user: {
          id: '01950000-0000-7000-8000-000000000001',
          username: role === 'dueno' ? 'd.torres' : 'a.torres',
          fullName: 'Ana Torres',
          role,
          mustChangePassword: false,
        },
        companyConfigured: options.companyConfigured ?? true,
        distributionCenter: { lat: 21.10421, lng: -101.62184 },
      });
    }

    if (url.includes('/dispatch/catalogs')) {
      const result = options.catalogs ? options.catalogs() : CATALOGS;
      if (result && typeof result === 'object' && 'status' in result && 'body' in result) {
        return jsonResponse(result.body, result.status);
      }
      return jsonResponse(result);
    }

    if (url.includes('/dispatch/crew-availability')) {
      const query = new URL(url, 'http://localhost').searchParams;
      const params = {
        unitId: query.get('unitId') ?? undefined,
        operatorId: query.get('operatorId') ?? undefined,
      };
      const result = options.crewAvailability
        ? options.crewAvailability(params)
        : { status: 200, body: { unit: null, operator: null } };
      return jsonResponse(result.body, result.status);
    }

    if (url.includes('/dispatch/drafts/') && url.endsWith('/reservations')) {
      const draftId = url.split('/dispatch/drafts/')[1]!.split('/')[0]!;
      if (method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      const shipmentIds = (parsedBody as { shipmentIds: string[] } | null)?.shipmentIds ?? [];
      const result = options.reserve
        ? options.reserve(draftId, shipmentIds)
        : defaultReserve(draftId, shipmentIds);
      return jsonResponse(result.body, result.status);
    }

    if (url.includes('/dispatch/drafts/') && url.endsWith('/plan')) {
      const draftId = url.split('/dispatch/drafts/')[1]!.split('/')[0]!;
      const draftBody = parsedBody as PlanRequestBody;
      const result = options.plan
        ? options.plan(draftId, draftBody)
        : {
            status: 200,
            body: buildPlan(draftBody, {
              reverse: draftBody.orderMode === 'propuesto' && draftBody.stops.length > 1,
            }),
          };
      return jsonResponse(result.body, result.status);
    }

    if (url.endsWith('/dispatch/trips') && method === 'POST') {
      const draftBody = parsedBody as SaveRequestBody;
      const result = options.save
        ? options.save(draftBody)
        : { status: 201, body: buildTripDetail(draftBody) };
      return jsonResponse(result.body, result.status);
    }

    if (url.includes('/dispatch/board')) {
      const result = options.board?.() ?? {
        status: 200,
        body: { pendingCancellations: [], notStarted: [], serverTime: new Date().toISOString() },
      };
      if (result && typeof result === 'object' && 'status' in result && 'body' in result) {
        return jsonResponse(result.body, result.status);
      }
      return jsonResponse(result);
    }

    if (url.includes('/dispatch/trips')) {
      const withoutQuery = url.split('?')[0]!;
      const tail = withoutQuery.split('/dispatch/trips')[1] ?? '';
      const segments = tail.split('/').filter(Boolean);
      const tripId = segments[0];

      if (!tripId) {
        const result = options.trips?.() ?? {
          status: 200,
          body: { items: [], counts: { total: 0 }, nextCursor: null },
        };
        if (result && typeof result === 'object' && 'status' in result && 'body' in result) {
          return jsonResponse(result.body, result.status);
        }
        return jsonResponse(result);
      }

      const action = segments[1];
      if (action === 'stops' && method === 'PATCH') {
        const result = options.updateStops?.(tripId, parsedBody);
        if (result) return jsonResponse(result.body, result.status);
        return jsonResponse({}, 404);
      }
      if (action === 'crew' && method === 'PATCH') {
        const result = options.crew?.(tripId, parsedBody);
        if (result) return jsonResponse(result.body, result.status);
        return jsonResponse({}, 404);
      }
      if (action === 'depart' && method === 'POST') {
        const result = options.depart?.(tripId);
        if (result) return jsonResponse(result.body, result.status);
        return jsonResponse({}, 404);
      }
      if (action === 'close' && method === 'POST') {
        const result = options.close?.(tripId, parsedBody);
        if (result) return jsonResponse(result.body, result.status);
        return jsonResponse({}, 404);
      }
      if (action === 'resolve-open-orders' && method === 'POST') {
        const result = options.resolve?.(tripId, parsedBody);
        if (result) return jsonResponse(result.body, result.status);
        return jsonResponse({}, 404);
      }
      if (action === 'exclude' && method === 'POST') {
        const result = options.exclude?.(tripId, parsedBody);
        if (result) return jsonResponse(result.body, result.status);
        return jsonResponse({}, 404);
      }
      if (action === 'cancel' && method === 'POST') {
        const result = options.cancel?.(tripId, parsedBody);
        if (result) return jsonResponse(result.body, result.status);
        return jsonResponse({}, 404);
      }
      if (action === 'conclude-cancellation' && method === 'POST') {
        const result = options.conclude?.(tripId, parsedBody);
        if (result) return jsonResponse(result.body, result.status);
        return jsonResponse({}, 404);
      }
      if (!action && method === 'GET') {
        const result = options.tripDetail?.(tripId);
        if (result) {
          if ('status' in result && 'body' in result) {
            return jsonResponse((result as { body: unknown }).body, (result as { status: number }).status);
          }
          return jsonResponse(result);
        }
        return jsonResponse({}, 404);
      }
      return jsonResponse({}, 404);
    }

    if (url.includes('/dispatch/shipments/') && url.endsWith('/route')) {
      const shipmentId = url.split('/dispatch/shipments/')[1]!.split('/')[0]!;
      return jsonResponse((options.route ?? routeResponse)(shipmentId));
    }

    if (url.includes('/dispatch/shipments/') && url.endsWith('/merge')) {
      const shipmentId = url.split('/dispatch/shipments/')[1]!.split('/')[0]!;
      const body = parsedBody as { targetShipmentId: string } | null;
      const result = options.merge?.(shipmentId, body?.targetShipmentId ?? '');
      if (result) return jsonResponse(result.body, result.status);
      return jsonResponse({}, 404);
    }

    if (url.includes('/dispatch/shipments')) {
      if (options.beforeList) {
        await options.beforeList();
      }
      const failure = options.listFailure?.() ?? null;
      if (failure) {
        return jsonResponse(failure.body, failure.status);
      }
      return jsonResponse(options.list());
    }

    return jsonResponse({}, 404);
  });

  return calls as RecordedCall[];
}

function renderDispatch() {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={['/despacho']}>
        <DispatchPage />
      </MemoryRouter>
    </AuthProvider>,
  );
}

describe('E02-S1 consola de despacho', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('lista hoy, próximos y atrasados plegados con su conteo, y muestra esqueletos al cargar', async () => {
    const todayA = makeShipment({
      orders: [
        makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' }),
        makeOrder({
          erpFolio: 'F-1036',
          customerNameSnapshot: 'Constructora Vega',
          jointDeliveryGroupId: '01950000-0000-7000-b000-000000000001',
        }),
      ],
      distanceMeters: 24600,
    });
    const todayB = makeShipment({
      orders: [makeOrder({ erpFolio: 'F-1040', customerNameSnapshot: 'Juan Méndez' })],
      lat: 21.2,
      lng: -101.7,
      distanceMeters: 38900,
    });
    const upcoming = makeShipment({
      orders: [
        makeOrder({
          erpFolio: 'F-1050',
          customerNameSnapshot: 'Bodega El Trébol',
          probableDeliveryDate: TOMORROW,
        }),
      ],
      date: TOMORROW,
    });
    const overdue = makeShipment({
      orders: [
        makeOrder({
          erpFolio: 'F-1022',
          customerNameSnapshot: 'Obra Cañada',
          probableDeliveryDate: YESTERDAY,
        }),
      ],
      date: YESTERDAY,
    });

    let releaseList: (() => void) | null = null;
    const gate = new Promise<void>((resolve) => {
      releaseList = resolve;
    });
    setupFetch({
      beforeList: () => gate,
      list: () => makeList({ items: [todayA, todayB, upcoming], overdue: [overdue], today: 2, upcoming: 1 }),
    });

    renderDispatch();
    expect(await screen.findByTestId('dispatch-loading')).toBeInTheDocument();
    releaseList!();

    await screen.findByTestId(`shipment-row-${todayA.id}`);

    // El conteo junto al título es el de los envíos con entrega de hoy.
    expect(screen.getByTestId('dispatch-today-count')).toHaveTextContent('2');
    expect(screen.getByRole('tab', { name: /Envíos/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'Hoy' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Próximos' })).toBeInTheDocument();
    expect(screen.getByText('Materiales Pérez +1')).toBeInTheDocument();
    expect(screen.getByText(/F-1035 · F-1036/)).toBeInTheDocument();
    expect(screen.getByText('conjunta')).toBeInTheDocument();
    expect(screen.getByText('2 pedidos')).toBeInTheDocument();
    expect(screen.getByText(/puedes adelantar los envíos de fechas futuras/i)).toBeInTheDocument();

    // Atrasados: plegados al final con su conteo.
    const overdueToggle = screen.getByRole('button', { name: /Atrasados/ });
    expect(overdueToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Obra Cañada')).not.toBeInTheDocument();

    await userEvent.setup().click(overdueToggle);
    expect(overdueToggle).toHaveAttribute('aria-expanded', 'true');
    const overdueList = screen.getByTestId('overdue-list');
    expect(within(overdueList).getByText('Obra Cañada')).toBeInTheDocument();
    expect(within(overdueList).getByText(/entrega del/i)).toBeInTheDocument();

    // El detalle lista el segundo cliente aparte dentro del envío.
    await userEvent.setup().click(screen.getByTestId(`shipment-row-${todayA.id}`));
    const detail = await screen.findByTestId('shipment-customers');
    expect(within(detail).getByText('Constructora Vega')).toBeInTheDocument();
    expect(within(detail).getByText('se lista aparte')).toBeInTheDocument();
  });

  it('explica el vacío y ofrece ver atrasados, y recupera el listado con Reintentar', async () => {
    const overdue = makeShipment({
      orders: [
        makeOrder({
          erpFolio: 'F-1022',
          customerNameSnapshot: 'Obra Cañada',
          probableDeliveryDate: YESTERDAY,
        }),
      ],
      date: YESTERDAY,
    });

    let failing = true;
    setupFetch({
      listFailure: () =>
        failing
          ? { status: 500, body: { code: 'INTERNAL_ERROR', message: 'Fallo al cargar envíos.' } }
          : null,
      list: () => makeList({ items: [], overdue: [overdue], today: 0 }),
    });

    renderDispatch();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Fallo al cargar envíos.');

    failing = false;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reintentar' }));

    await screen.findByTestId('dispatch-empty');
    expect(screen.getByText(/no hay pedidos capturados pendientes/i)).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Ver atrasados' }));
    expect(screen.getByTestId('overdue-list')).toBeInTheDocument();
    expect(screen.getByText('Obra Cañada')).toBeInTheDocument();
  });

  it('sugiere el par a 30 m, descarta sin escribir y fusiona al confirmar conservando el color', async () => {
    const survivorOrders = [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })];
    const first = makeShipment({ id: 'ship-a', orders: survivorOrders, distanceMeters: 24000 });
    const second = makeShipment({
      id: 'ship-b',
      lat: 21.1102,
      orders: [
        makeOrder({ erpFolio: 'F-1039', customerNameSnapshot: 'Constructora Vega' }),
      ],
      distanceMeters: 24400,
    });

    let merged = false;
    const calls = setupFetch({
      list: () =>
        makeList({
          items: merged
            ? [
                makeShipment({
                  id: 'ship-a',
                  orders: [
                    ...survivorOrders,
                    makeOrder({ erpFolio: 'F-1039', customerNameSnapshot: 'Constructora Vega' }),
                  ],
                }),
              ]
            : [first, second],
          pairs: merged ? [] : [{ a: 'ship-a', b: 'ship-b', distanceMeters: 22 }],
          today: merged ? 1 : 2,
        }),
      merge: () => {
        merged = true;
        return {
          status: 200,
          body: {
            shipment: makeShipment({ id: 'ship-a', orders: survivorOrders }),
            mergedShipmentIds: ['ship-b'],
          },
        };
      },
    });

    renderDispatch();
    await screen.findByText('Materiales Pérez');

    const suggestion = await screen.findByTestId('merge-suggestion');
    expect(within(suggestion).getByText('2 pines a 22 m')).toBeInTheDocument();

    // Mantener separados no escribe nada.
    await userEvent.setup().click(within(suggestion).getByRole('button', { name: 'Mantener separados' }));
    await waitFor(() => expect(screen.queryByTestId('merge-suggestion')).not.toBeInTheDocument());
    expect(
      calls.some((call) => call.method === 'POST' && call.url.includes('/merge')),
    ).toBe(false);

    // Sigue descartada tras recargar el listado.
    await userEvent.setup().click(screen.getByRole('button', { name: 'Actualizar' }));
    await waitFor(() => expect(screen.queryByTestId('merge-suggestion')).not.toBeInTheDocument());
    expect(screen.getByTestId('shipment-row-ship-a')).toBeInTheDocument();

    // Sin sugerencia visible, el listado sigue operable con sus dos envíos.
    expect(screen.getByTestId('shipment-row-ship-b')).toBeInTheDocument();
    expect(screen.getByTestId('dispatch-today-count')).toHaveTextContent('2');
  });

  it('fusiona el par sugerido y conserva el color del envío conservado', async () => {
    const survivorOrder = makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' });
    const absorbedOrder = makeOrder({
      erpFolio: 'F-1039',
      customerNameSnapshot: 'Constructora Vega',
    });
    const first = makeShipment({ id: 'ship-a', orders: [survivorOrder], distanceMeters: 24000 });
    const second = makeShipment({
      id: 'ship-b',
      lat: 21.1102,
      orders: [absorbedOrder],
      distanceMeters: 24400,
    });

    let merged = false;
    setupFetch({
      list: () =>
        makeList({
          items: merged
            ? [makeShipment({ id: 'ship-a', orders: [survivorOrder, absorbedOrder] })]
            : [first, second],
          pairs: merged ? [] : [{ a: 'ship-a', b: 'ship-b', distanceMeters: 22 }],
          today: 1,
        }),
      merge: () => {
        merged = true;
        return {
          status: 200,
          body: {
            shipment: makeShipment({ id: 'ship-a', orders: [survivorOrder, absorbedOrder] }),
            mergedShipmentIds: ['ship-b'],
          },
        };
      },
    });

    renderDispatch();
    await screen.findByTestId('merge-suggestion');

    const colorBefore = screen.getByTestId('shipment-color-ship-a').getAttribute('style');

    await userEvent.setup().click(screen.getByRole('button', { name: 'Unir en una parada' }));

    await waitFor(() => expect(screen.queryByTestId('merge-suggestion')).not.toBeInTheDocument());
    const mergedRow = await screen.findByTestId('shipment-row-ship-a');
    expect(within(mergedRow).getByText('2 pedidos')).toBeInTheDocument();
    expect(screen.queryByTestId('shipment-row-ship-b')).not.toBeInTheDocument();
    expect(screen.getByTestId('shipment-color-ship-a').getAttribute('style')).toBe(colorBefore);
  });

  it('muestra el 409 al fallar la unión y deja el listado intacto', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
    });
    const second = makeShipment({
      id: 'ship-b',
      orders: [makeOrder({ erpFolio: 'F-1039', customerNameSnapshot: 'Constructora Vega' })],
    });

    setupFetch({
      list: () =>
        makeList({ items: [first, second], pairs: [{ a: 'ship-a', b: 'ship-b', distanceMeters: 22 }], today: 2 }),
      merge: () => ({
        status: 409,
        body: {
          code: 'SHIPMENT_MERGE_TOO_FAR',
          message: 'Los pines están demasiado lejos para unirlos en una parada.',
        },
      }),
    });

    renderDispatch();
    await screen.findByTestId('merge-suggestion');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Unir en una parada' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/demasiado lejos/i);
    expect(screen.getByTestId('shipment-row-ship-a')).toBeInTheDocument();
    expect(screen.getByTestId('shipment-row-ship-b')).toBeInTheDocument();
    expect(screen.getByTestId('dispatch-today-count')).toHaveTextContent('2');
  });

  it('muestra la consola al dueño sin la acción de unir envíos', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
    });
    const second = makeShipment({
      id: 'ship-b',
      orders: [makeOrder({ erpFolio: 'F-1039', customerNameSnapshot: 'Constructora Vega' })],
    });

    setupFetch({
      role: 'dueno',
      list: () =>
        makeList({ items: [first, second], pairs: [{ a: 'ship-a', b: 'ship-b', distanceMeters: 22 }], today: 2 }),
    });

    renderDispatch();
    await screen.findByText('Materiales Pérez');

    expect(screen.getByRole('tab', { name: /Envíos/ })).toBeInTheDocument();
    expect(screen.getByTestId('shipment-row-ship-a')).toBeInTheDocument();
    expect(screen.getByTestId('merge-suggestion')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Unir en una parada' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mantener separados' })).toBeInTheDocument();
  });

  it('dibuja N pines y la ruta del envío seleccionado en el mapa de respaldo', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
      lat: 21.11,
      lng: -101.63,
    });
    const second = makeShipment({
      id: 'ship-b',
      orders: [makeOrder({ erpFolio: 'F-1040', customerNameSnapshot: 'Juan Méndez' })],
      lat: 21.2,
      lng: -101.7,
    });

    setupFetch({
      list: () => makeList({ items: [first, second], today: 2 }),
      route: () => routeResponse(),
    });

    renderDispatch();
    await screen.findByText('Materiales Pérez');

    expect(screen.getByTestId('dispatch-fallback-map')).toBeInTheDocument();
    expect(screen.getByTestId('shipment-pin-ship-a')).toBeInTheDocument();
    expect(screen.getByTestId('shipment-pin-ship-b')).toBeInTheDocument();
    expect(screen.queryByTestId('shipment-route-polyline')).not.toBeInTheDocument();

    await userEvent.setup().click(screen.getByTestId('shipment-row-ship-a'));

    expect(await screen.findByTestId('shipment-route-polyline')).toBeInTheDocument();
    expect(screen.getByTestId('selected-shipment-summary')).toHaveTextContent('1 pedido · 1 cliente');
    expect(screen.getByText(/desde el centro de distribución/)).toBeInTheDocument();
  });

  it('traza la ruta con Polyline y AdvancedMarker cuando hay Google Maps', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-key');
    vi.resetModules();

    vi.doMock('@vis.gl/react-google-maps', () => ({
      APIProvider: ({ children }: { children: React.ReactNode }) => (
        <div data-testid="gm-provider">{children}</div>
      ),
      Map: ({ children }: { children: React.ReactNode }) => (
        <div data-testid="gm-map">{children}</div>
      ),
      AdvancedMarker: ({ title }: { title?: string }) => (
        <div data-testid="gm-marker">{title}</div>
      ),
      Polyline: ({ path }: { path: Array<{ lat: number; lng: number }> }) => (
        <div data-testid="gm-polyline" data-points={path.length} />
      ),
      useMap: () => null,
      useMapsLibrary: () => null,
    }));

    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
    });
    setupFetch({
      list: () => makeList({ items: [first], today: 1 }),
      route: () => routeResponse(),
    });

    const { AuthProvider: FreshAuthProvider } = await import('../src/auth/AuthContext.js');
    const { DispatchPage: FreshDispatchPage } = await import('../src/pages/DispatchPage.js');

    render(
      <FreshAuthProvider>
        <MemoryRouter initialEntries={['/despacho']}>
          <FreshDispatchPage />
        </MemoryRouter>
      </FreshAuthProvider>,
    );

    await screen.findByTestId('shipment-row-ship-a');
    expect(await screen.findByTestId('gm-provider')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByTestId('shipment-row-ship-a'));

    const polyline = await screen.findByTestId('gm-polyline');
    expect(polyline).toHaveAttribute('data-points', '3');
    expect(screen.getAllByTestId('gm-marker').length).toBeGreaterThanOrEqual(2);

    vi.doUnmock('@vis.gl/react-google-maps');
    vi.unstubAllEnvs();
  });

  it('avisa cuando el centro de distribución no está configurado y deshabilita la vista previa', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
    });
    const calls = setupFetch({
      companyConfigured: false,
      list: () => makeList({ items: [first], today: 1 }),
    });

    renderDispatch();
    await screen.findByText('Materiales Pérez');

    expect(screen.getByRole('status')).toHaveTextContent(/centro de distribución sin configurar/i);

    await userEvent.setup().click(screen.getByTestId('shipment-row-ship-a'));
    expect(screen.getByText(/fija el centro de distribución/i)).toBeInTheDocument();
    await waitFor(() =>
      expect(
        calls.some((call) => call.url.endsWith('/route')),
      ).toBe(false),
    );
  });
});

function sequenceRows(): HTMLElement[] {
  const list = screen.getByTestId('plan-sequence');
  return Array.from(
    list.querySelectorAll('[data-testid^="plan-stop-row-"]'),
  ) as HTMLElement[];
}

async function startArmado(): Promise<void> {
  await screen.findByTestId('shipment-row-ship-a');
  await userEvent.setup().click(screen.getByTestId('shipment-row-ship-a'));
  await userEvent.setup().click(screen.getByRole('button', { name: 'Armar viaje' }));
  await screen.findByTestId('armado-panel');
}

describe('E02-S2 armado de viaje con ruta y tiempos', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('arma desde el pivote, pinta la secuencia del plan y agrega envíos con reserva', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [
        makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' }),
        makeOrder({
          erpFolio: 'F-1036',
          customerNameSnapshot: 'Constructora Vega',
          jointDeliveryGroupId: '01950000-0000-7000-b000-000000000001',
        }),
      ],
    });
    const second = makeShipment({
      id: 'ship-b',
      lat: 21.2,
      lng: -101.7,
      orders: [makeOrder({ erpFolio: 'F-1040', customerNameSnapshot: 'Juan Méndez' })],
    });

    const calls = setupFetch({
      list: () => makeList({ items: [first, second], today: 2 }),
    });

    renderDispatch();
    await startArmado();

    // El pivote entra en la secuencia y la fila trae la etiqueta de conjunta.
    await waitFor(() => expect(sequenceRows()).toHaveLength(1));
    const pivotRow = sequenceRows()[0]!;
    expect(pivotRow).toHaveTextContent('Materiales Pérez +1');
    expect(within(pivotRow).getByText('conjunta')).toBeInTheDocument();
    expect(screen.getByTestId('plan-sequence')).toHaveTextContent(
      'Salida · Centro de distribución',
    );
    expect(screen.getByTestId('plan-return')).toHaveTextContent(
      'Regreso · Centro de distribución',
    );
    expect(screen.getByTestId('armado-order-mode')).toHaveTextContent('orden: propuesto');
    expect(screen.getByTestId('armado-totals')).toHaveTextContent('1 parada');
    expect(screen.getByTestId('armado-totals')).toHaveTextContent('35 min');
    expect(screen.getByTestId('reservation-countdown')).toHaveTextContent(/reserva \d{2}:\d{2}/);

    // La ruta viene del plan: un trazo por tramo y paradas numeradas.
    expect(await screen.findByTestId('plan-fallback-map')).toBeInTheDocument();
    expect(screen.getAllByTestId('trip-plan-polyline')).toHaveLength(2);
    expect(screen.getByTestId('plan-stop-1')).toBeInTheDocument();

    // Al entrar al armado ya no se pide la vista previa del envío.
    const routeCallsBefore = calls.filter((call) => call.url.endsWith('/route')).length;
    expect(routeCallsBefore).toBeGreaterThan(0);

    // Agregar envíos: cada alta reserva y vuelve al armado.
    await userEvent.setup().click(screen.getByRole('button', { name: '＋ Agregar envío' }));
    expect(await screen.findByTestId('add-shipments')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByTestId('add-shipment-ship-b'));

    await waitFor(() => expect(sequenceRows()).toHaveLength(2));
    const reserveCalls = calls.filter((call) => call.url.endsWith('/reservations'));
    expect(reserveCalls.length).toBeGreaterThanOrEqual(2);
    expect(
      (reserveCalls.at(-1)!.body as { shipmentIds: string[] }).shipmentIds.sort(),
    ).toEqual(['ship-a', 'ship-b']);

    const planCalls = calls.filter((call) => call.url.endsWith('/plan'));
    expect((planCalls.at(-1)!.body as PlanRequestBody).stops).toHaveLength(2);
    expect(calls.filter((call) => call.url.endsWith('/route')).length).toBe(routeCallsBefore);
  });

  it('informa la reserva de otro supervisor y deja ese envío fuera del armado', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
    });
    const second = makeShipment({
      id: 'ship-b',
      lat: 21.2,
      lng: -101.7,
      orders: [makeOrder({ erpFolio: 'F-1039', customerNameSnapshot: 'Obra Cañada' })],
    });

    const calls = setupFetch({
      list: () => makeList({ items: [first, second], today: 2 }),
      reserve: (draftId, shipmentIds) => ({
        status: 200,
        body: {
          reservations: shipmentIds
            .filter((shipmentId) => shipmentId !== 'ship-b')
            .map((shipmentId) => ({
              supervisorId: '01950000-0000-7000-8000-000000000001',
              supervisorName: 'Ana Torres',
              draftId,
              reservedAt: new Date().toISOString(),
              expiresAt: new Date(Date.now() + 20 * 60_000).toISOString(),
              mine: true,
            })),
          conflicts: shipmentIds.includes('ship-b')
            ? [
                {
                  shipmentId: 'ship-b',
                  supervisorName: 'Ana Torres',
                  reservedAt: new Date().toISOString(),
                },
              ]
            : [],
        },
      }),
    });

    renderDispatch();
    await startArmado();
    await waitFor(() => expect(sequenceRows()).toHaveLength(1));

    await userEvent.setup().click(screen.getByRole('button', { name: '＋ Agregar envío' }));
    await userEvent.setup().click(screen.getByTestId('add-shipment-ship-b'));

    const conflict = await screen.findByTestId('armado-conflict');
    expect(conflict).toHaveTextContent(/Reservado por Ana Torres/);
    // El envío ajeno sigue en la secuencia, marcado, y no entra al plan.
    await waitFor(() => expect(sequenceRows()).toHaveLength(2));
    expect(screen.getByTestId('plan-sequence')).toHaveTextContent('Obra Cañada');
    expect(screen.getByTestId('plan-sequence')).toHaveTextContent('Tomado por Ana Torres');

    const planCalls = calls.filter((call) => call.url.endsWith('/plan'));
    const lastBody = planCalls.at(-1)!.body as PlanRequestBody;
    expect(lastBody.stops).toHaveLength(1);
    expect(lastBody.stops[0]!.clientId).not.toBe('');
  });

  it('reordena con las flechas y conserva la secuencia manual en el cálculo', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
    });
    const second = makeShipment({
      id: 'ship-b',
      lat: 21.2,
      lng: -101.7,
      orders: [makeOrder({ erpFolio: 'F-1040', customerNameSnapshot: 'Juan Méndez' })],
    });

    const calls = setupFetch({
      list: () => makeList({ items: [first, second], today: 2 }),
    });

    renderDispatch();
    await startArmado();
    await waitFor(() => expect(sequenceRows()).toHaveLength(1));

    await userEvent.setup().click(screen.getByRole('button', { name: '＋ Agregar envío' }));
    await userEvent.setup().click(screen.getByTestId('add-shipment-ship-b'));
    await waitFor(() => expect(sequenceRows()).toHaveLength(2));

    // El orden propuesto (invertido por el backend) deja a Juan Méndez primero.
    expect(sequenceRows()[0]).toHaveTextContent('Juan Méndez');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Subir parada 2' }));

    expect(screen.getByTestId('armado-order-mode')).toHaveTextContent('orden: manual');
    expect(screen.getByTestId('armado-reorder-notice')).toHaveTextContent('Parada 1 de 2');
    await waitFor(() => expect(sequenceRows()[0]).toHaveTextContent('Materiales Pérez'));

    const planCalls = calls.filter((call) => call.url.endsWith('/plan'));
    const lastBody = planCalls.at(-1)!.body as PlanRequestBody;
    expect(lastBody.orderMode).toBe('manual');
    // El alta siguiente no revierte el orden manual: el cálculo lo respeta.
    expect(lastBody.stops).toHaveLength(2);
  });

  it('guarda el viaje con unidad y operador y confirma el folio', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
    });

    const calls = setupFetch({
      list: () => makeList({ items: [first], today: 1 }),
    });

    renderDispatch();
    await startArmado();
    await waitFor(() => expect(sequenceRows()).toHaveLength(1));

    await userEvent.setup().selectOptions(
      screen.getByRole('combobox', { name: 'Unidad' }),
      UNIT.id,
    );
    await userEvent.setup().selectOptions(
      screen.getByRole('combobox', { name: 'Operador' }),
      OPERATOR.id,
    );
    expect(screen.getByTestId('crew-summary')).toHaveTextContent('Luis Ramírez');
    expect(screen.getByTestId('crew-summary')).toHaveTextContent('Unidad 07');

    await userEvent.setup().click(screen.getByRole('button', { name: 'Guardar viaje' }));

    const notice = await screen.findByTestId('dispatch-saved-notice');
    expect(notice).toHaveTextContent(/Viaje V-01 guardado · 1 parada/);
    expect(screen.queryByTestId('armado-panel')).not.toBeInTheDocument();

    const saveCall = calls.find(
      (call) => call.method === 'POST' && call.url.endsWith('/dispatch/trips'),
    )!;
    const body = saveCall.body as SaveRequestBody & {
      unitId: string;
      operatorId: string;
      confirmOperatorBusy: boolean;
    };
    expect(body.unitId).toBe(UNIT.id);
    expect(body.operatorId).toBe(OPERATOR.id);
    expect(body.confirmOperatorBusy).toBe(false);
    expect(body.stops).toHaveLength(1);
    expect(body.draftId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('conserva la secuencia completa sin estimar a mano cuando el ruteo no está disponible', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
    });
    const second = makeShipment({
      id: 'ship-b',
      lat: 21.2,
      lng: -101.7,
      orders: [makeOrder({ erpFolio: 'F-1040', customerNameSnapshot: 'Juan Méndez' })],
    });

    const calls = setupFetch({
      list: () => makeList({ items: [first, second], today: 2 }),
      plan: () => ({
        status: 409,
        body: {
          code: 'ROUTE_UNAVAILABLE',
          message: 'Ruteo no disponible: el servicio interno no respondió.',
        },
      }),
    });

    renderDispatch();
    await startArmado();

    const planError = await screen.findByTestId('armado-plan-error');
    expect(planError).toHaveTextContent('Ruteo no disponible: el servicio interno no respondió.');

    // La secuencia armada se conserva y ninguna hora se estima en el cliente.
    await waitFor(() => expect(sequenceRows()).toHaveLength(1));
    const row = sequenceRows()[0]!;
    expect(row).toHaveTextContent('Materiales Pérez');
    expect(row.textContent).not.toMatch(/\d{2}:\d{2}/);

    // Un alta posterior no se pierde: sin plan vigente la fila no queda oculta.
    await userEvent.setup().click(screen.getByRole('button', { name: '＋ Agregar envío' }));
    await userEvent.setup().click(screen.getByTestId('add-shipment-ship-b'));
    await waitFor(() => expect(sequenceRows()).toHaveLength(2));
    expect(screen.getByTestId('plan-sequence')).toHaveTextContent('Juan Méndez');
    for (const sequenceRow of sequenceRows()) {
      expect(sequenceRow.textContent).not.toMatch(/\d{2}:\d{2}/);
    }

    // Sin ruta calculada el guardado queda bloqueado (E02-REQ-22).
    expect(screen.getByRole('button', { name: 'Guardar viaje' })).toBeDisabled();
    expect(calls.some((call) => call.method === 'POST' && call.url.endsWith('/dispatch/trips'))).toBe(false);
    expect(screen.getByTestId('armado-panel')).toBeInTheDocument();
  });

  it('conserva lo armado al vencer la reserva y retoma solo lo que sigue libre', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
    });

    let reserveCalls = 0;
    const calls = setupFetch({
      list: () => makeList({ items: [first], today: 1 }),
      reserve: (draftId, shipmentIds) => {
        reserveCalls += 1;
        if (reserveCalls === 1) {
          return {
            status: 200,
            body: {
              reservations: shipmentIds.map((shipmentId) => ({
                supervisorId: '01950000-0000-7000-8000-000000000001',
                supervisorName: 'Ana Torres',
                draftId,
                reservedAt: new Date().toISOString(),
                expiresAt: new Date(Date.now() - 60_000).toISOString(),
                mine: true,
              })),
              conflicts: [],
            },
          };
        }
        // Al retomar, otro supervisor ya tomó el envío.
        return {
          status: 200,
          body: {
            reservations: [],
            conflicts: [
              {
                shipmentId: 'ship-a',
                supervisorName: 'Ana Torres',
                reservedAt: new Date().toISOString(),
              },
            ],
          },
        };
      },
    });

    renderDispatch();
    await startArmado();

    const expired = await screen.findByTestId('armado-expired');
    expect(expired).toHaveTextContent('Reserva liberada');
    expect(screen.getByTestId('reservation-countdown')).toHaveTextContent('reserva 00:00');
    // Lo armado sigue en pantalla para retomar.
    expect(sequenceRows()).toHaveLength(1);
    expect(sequenceRows()[0]).toHaveTextContent('Materiales Pérez');

    await userEvent.setup().click(screen.getByRole('button', { name: 'Retomar viaje' }));

    await waitFor(() =>
      expect(screen.queryByTestId('armado-expired')).not.toBeInTheDocument(),
    );
    expect(calls.filter((call) => call.url.endsWith('/reservations')).length).toBeGreaterThan(1);

    // Lo tomado por otro queda fuera del viaje pero marcado en la secuencia.
    expect(await screen.findByTestId('armado-conflict')).toHaveTextContent(
      /Reservado por Ana Torres/,
    );
    expect(sequenceRows()).toHaveLength(1);
    const takenRow = sequenceRows()[0]!;
    expect(takenRow).toHaveTextContent('Materiales Pérez');
    expect(takenRow).toHaveTextContent('Tomado por Ana Torres');
    // Sin plan vigente no hay horas ni se puede guardar.
    expect(takenRow.textContent).not.toMatch(/\d{2}:\d{2}/);
    expect(screen.getByRole('button', { name: 'Guardar viaje' })).toBeDisabled();
    expect(screen.getByTestId('plan-sequence')).toBeInTheDocument();
  });

  it('suelta el pivote cuando deja el armado', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
    });
    const second = makeShipment({
      id: 'ship-b',
      lat: 21.2,
      lng: -101.7,
      orders: [makeOrder({ erpFolio: 'F-1040', customerNameSnapshot: 'Juan Méndez' })],
    });

    const calls = setupFetch({
      list: () => makeList({ items: [first, second], today: 2 }),
    });

    renderDispatch();
    await startArmado();
    await waitFor(() => expect(sequenceRows()).toHaveLength(1));
    expect(screen.getByTestId('armado-pivot')).toHaveTextContent('Materiales Pérez');

    await userEvent.setup().click(screen.getByRole('button', { name: '＋ Agregar envío' }));
    await userEvent.setup().click(screen.getByTestId('add-shipment-ship-b'));
    await waitFor(() => expect(sequenceRows()).toHaveLength(2));

    // El orden propuesto invierte: la parada 2 es el pivote.
    expect(sequenceRows()[1]).toHaveTextContent('Materiales Pérez');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Quitar parada 2' }));

    await waitFor(() => expect(sequenceRows()).toHaveLength(1));
    // La tarjeta del pivote desaparece y el cálculo deja de exigirlo.
    expect(screen.queryByTestId('armado-pivot')).not.toBeInTheDocument();
    const planCalls = calls.filter((call) => call.url.endsWith('/plan'));
    const lastBody = planCalls.at(-1)!.body as PlanRequestBody;
    expect(lastBody.pivotShipmentId).toBeUndefined();
    expect(lastBody.stops).toHaveLength(1);
  });

  it('muestra el despacho al dueño sin acciones de armado', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
    });

    setupFetch({ role: 'dueno', list: () => makeList({ items: [first], today: 1 }) });

    renderDispatch();
    await screen.findByTestId('shipment-row-ship-a');
    await userEvent.setup().click(screen.getByTestId('shipment-row-ship-a'));

    expect(screen.queryByRole('button', { name: 'Armar viaje' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('armado-panel')).not.toBeInTheDocument();
    expect(screen.getByTestId('selected-shipment-summary')).toBeInTheDocument();
  });

  it('asigna ayudantes con nombre, respeta el tope de cinco y los envía en el payload', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
    });
    const assistants: CatalogAssistant[] = Array.from({ length: 6 }, (_, index) => ({
      id: `01950000-0000-7000-c100-${String(index + 1).padStart(12, '0')}`,
      fullName: `Ayudante ${index + 1}`,
      isActive: true,
    }));
    const calls = setupFetch({
      list: () => makeList({ items: [first], today: 1 }),
      catalogs: () => ({ ...CATALOGS, assistants }),
    });

    renderDispatch();
    await startArmado();
    await waitFor(() => expect(sequenceRows()).toHaveLength(1));

    await userEvent.setup().selectOptions(
      screen.getByRole('combobox', { name: 'Unidad' }),
      UNIT.id,
    );
    await userEvent.setup().selectOptions(
      screen.getByRole('combobox', { name: 'Operador' }),
      OPERATOR.id,
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole('checkbox', { name: 'Ayudante Ayudante 1' }));
    await user.click(screen.getByRole('checkbox', { name: 'Ayudante Ayudante 3' }));
    await user.click(screen.getByRole('checkbox', { name: 'Ayudante Ayudante 5' }));
    await user.click(screen.getByRole('checkbox', { name: 'Ayudante Ayudante 6' }));
    await user.click(screen.getByRole('checkbox', { name: 'Ayudante Ayudante 2' }));

    expect(screen.getByTestId('crew-assistant-count')).toHaveTextContent('5 ayudantes');
    // Con cinco elegidos, el sexto queda fuera de alcance.
    expect(screen.getByRole('checkbox', { name: 'Ayudante Ayudante 4' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Guardar viaje' }));

    const notice = await screen.findByTestId('dispatch-saved-notice');
    expect(notice).toHaveTextContent(/Viaje V-01 guardado/);

    const saveCall = calls.find(
      (call) => call.method === 'POST' && call.url.endsWith('/dispatch/trips'),
    )!;
    const body = saveCall.body as SaveRequestBody & {
      assistantIds: string[];
      confirmOperatorBusy: boolean;
    };
    // La posición es el orden en que se eligieron.
    expect(body.assistantIds).toEqual([
      assistants[0]!.id,
      assistants[2]!.id,
      assistants[4]!.id,
      assistants[5]!.id,
      assistants[1]!.id,
    ]);
    expect(body.confirmOperatorBusy).toBe(false);
  });

  it('avisa el operador ocupado y exige confirmación explícita antes de guardar', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
    });
    const calls = setupFetch({
      list: () => makeList({ items: [first], today: 1 }),
      crewAvailability: () => ({
        status: 200,
        body: {
          unit: null,
          operator: {
            tripId: '01950000-0000-7000-e100-000000000008',
            tripNumber: 8,
            status: 'asignado',
          },
        },
      }),
    });

    renderDispatch();
    await startArmado();
    await waitFor(() => expect(sequenceRows()).toHaveLength(1));

    await userEvent.setup().selectOptions(
      screen.getByRole('combobox', { name: 'Unidad' }),
      UNIT.id,
    );
    await userEvent.setup().selectOptions(
      screen.getByRole('combobox', { name: 'Operador' }),
      OPERATOR.id,
    );

    // El aviso vive en la región viva del bloque de tripulación (E02-REQ-40).
    const operatorNotice = await screen.findByTestId('crew-operator-busy');
    expect(operatorNotice).toHaveTextContent('Luis Ramírez ya va en el viaje V-08');
    // Comparte línea con operador, unidad y número de ayudantes (EXPERIENCE.md).
    expect(screen.getByTestId('crew-summary')).toContainElement(operatorNotice);

    await userEvent.setup().click(screen.getByRole('button', { name: 'Guardar viaje' }));

    // Primero pide confirmación: nada se guardó todavía.
    const confirm = await screen.findByTestId('crew-busy-confirm');
    expect(confirm).toHaveTextContent('¿Guardar el viaje con este operador de todos modos?');
    expect(
      calls.filter((call) => call.method === 'POST' && call.url.endsWith('/dispatch/trips')),
    ).toHaveLength(0);

    // Cancelar deja el armado intacto y sin guardado.
    await userEvent.setup().click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByTestId('crew-busy-confirm')).not.toBeInTheDocument();
    expect(screen.getByTestId('armado-panel')).toBeInTheDocument();
    // El foco vuelve al botón que abrió la confirmación, no al `body`.
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Guardar viaje' }));

    await userEvent.setup().click(screen.getByRole('button', { name: 'Guardar viaje' }));
    await screen.findByTestId('crew-busy-confirm');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Guardar igual' }));

    const notice = await screen.findByTestId('dispatch-saved-notice');
    expect(notice).toHaveTextContent(/Viaje V-01 guardado/);
    const saveCall = calls.find(
      (call) => call.method === 'POST' && call.url.endsWith('/dispatch/trips'),
    )!;
    expect((saveCall.body as SaveRequestBody & { confirmOperatorBusy: boolean }).confirmOperatorBusy).toBe(
      true,
    );
  });

  it('rechaza la unidad ocupada y nombra la unidad con el folio del viaje abierto', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
    });
    setupFetch({
      list: () => makeList({ items: [first], today: 1 }),
      save: () => ({
        status: 409,
        body: {
          code: 'TRIP_UNIT_BUSY',
          message: 'La unidad 07 ya tiene un viaje sin cerrar.',
          fields: { unitCode: ['07'], conflictTripNumber: ['V-01'] },
        },
      }),
    });

    renderDispatch();
    await startArmado();
    await waitFor(() => expect(sequenceRows()).toHaveLength(1));

    await userEvent.setup().selectOptions(
      screen.getByRole('combobox', { name: 'Unidad' }),
      UNIT.id,
    );
    await userEvent.setup().selectOptions(
      screen.getByRole('combobox', { name: 'Operador' }),
      OPERATOR.id,
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Guardar viaje' }));

    const unitNotice = await screen.findByTestId('crew-unit-busy');
    expect(unitNotice).toHaveTextContent('La unidad 07 ya tiene un viaje sin cerrar (V-01)');
    // El aviso se compone desde `fields`: no repite el folio pegado al mensaje.
    expect(unitNotice.textContent?.match(/V-01/g)).toHaveLength(1);
    // El armado sigue abierto para elegir otra unidad.
    expect(screen.getByTestId('armado-panel')).toBeInTheDocument();
  });

  it('conserva el armado y guarda cuando la lectura de disponibilidad falla', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
    });
    const calls = setupFetch({
      list: () => makeList({ items: [first], today: 1 }),
      crewAvailability: () => ({
        status: 500,
        body: { code: 'INTERNAL_ERROR', message: 'Error interno del servidor.' },
      }),
    });

    renderDispatch();
    await startArmado();
    await waitFor(() => expect(sequenceRows()).toHaveLength(1));

    await userEvent.setup().selectOptions(
      screen.getByRole('combobox', { name: 'Unidad' }),
      UNIT.id,
    );
    await userEvent.setup().selectOptions(
      screen.getByRole('combobox', { name: 'Operador' }),
      OPERATOR.id,
    );

    // Sin lectura de ocupación no se inventan avisos ni se bloquea el guardado.
    expect(screen.queryByTestId('crew-unit-busy')).not.toBeInTheDocument();
    expect(screen.queryByTestId('crew-operator-busy')).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Guardar viaje' }));

    const notice = await screen.findByTestId('dispatch-saved-notice');
    expect(notice).toHaveTextContent(/Viaje V-01 guardado/);
    const saveCall = calls.find(
      (call) => call.method === 'POST' && call.url.endsWith('/dispatch/trips'),
    )!;
    expect((saveCall.body as SaveRequestBody & { confirmOperatorBusy: boolean }).confirmOperatorBusy).toBe(
      false,
    );
  });
});

describe('E02-S4 paradas especiales: carga, comida y almacén', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  /** Plan explícito: conserva el orden para poder mirar la secuencia armada. */
  const orderedPlan = (_draftId: string, body: PlanRequestBody) => ({
    status: 200,
    body: buildPlan(body),
  });

  it('inserta el almacén único tras Salida · CD y manda su identificador', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
    });
    const calls = setupFetch({
      list: () => makeList({ items: [first], today: 1 }),
      plan: orderedPlan,
    });

    renderDispatch();
    await startArmado();
    await waitFor(() => expect(sequenceRows()).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId('armado-add-warehouse')).not.toBeDisabled());

    await userEvent.setup().click(screen.getByTestId('armado-add-warehouse'));
    await waitFor(() => expect(sequenceRows()).toHaveLength(2));

    const rows = sequenceRows();
    expect(rows[0]).toHaveAttribute('data-stop-type', 'almacen');
    expect(rows[0]).toHaveClass('border-dashed');
    expect(rows[0]).toHaveTextContent('Almacén · Almacén Norte');
    expect(rows[0]).toHaveTextContent('30 min de carga');
    expect(rows[0]).toHaveTextContent('1');
    expect(rows[1]).toHaveAttribute('data-stop-type', 'entrega');

    // La parada viaja con su identificador de catálogo y sin envíos.
    const planBody = calls.filter((call) => call.url.endsWith('/plan')).at(-1)!
      .body as PlanRequestBody;
    expect(planBody.stops[0]).toMatchObject({
      stopType: 'almacen',
      warehouseId: WAREHOUSE.id,
    });
    expect(planBody.stops[0]!.shipmentIds).toBeUndefined();

    // El alta reinicia la reserva sin tocar envíos ni pedidos (AD-24).
    const reserveCall = calls.filter((call) => call.url.endsWith('/reservations')).at(-1)!;
    expect((reserveCall.body as { shipmentIds: string[] }).shipmentIds).toEqual(['ship-a']);

    // El mapa dibuja el pin del almacén y conserva el de la entrega.
    expect(screen.getByTestId('plan-stop-1')).toBeInTheDocument();
    expect(screen.getByTestId('plan-stop-2')).toBeInTheDocument();
  });

  it('abre la lista de dos almacenes con nombre y pin y agrega el elegido', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
    });
    const calls = setupFetch({
      list: () => makeList({ items: [first], today: 1 }),
      catalogs: () => ({ ...CATALOGS, warehouses: [WAREHOUSE, WAREHOUSE_FORTY_FIVE] }),
      plan: orderedPlan,
    });

    renderDispatch();
    await startArmado();
    await waitFor(() => expect(sequenceRows()).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId('armado-add-warehouse')).not.toBeDisabled());

    await userEvent.setup().click(screen.getByTestId('armado-add-warehouse'));
    const picker = await screen.findByTestId('armado-special-picker');
    expect(within(picker).getByText('Almacén Norte')).toBeInTheDocument();
    expect(within(picker).getByText('Almacén Sur')).toBeInTheDocument();
    expect(
      within(picker).getByText(`21.18000, -101.42000 · 45 min de carga`),
    ).toBeInTheDocument();

    await userEvent.setup().click(screen.getByTestId(`special-option-${WAREHOUSE_FORTY_FIVE.id}`));
    await waitFor(() => expect(sequenceRows()).toHaveLength(2));
    expect(sequenceRows()[0]).toHaveTextContent('Almacén Sur');
    expect(sequenceRows()[0]).toHaveTextContent('45 min de carga');

    const planBody = calls.filter((call) => call.url.endsWith('/plan')).at(-1)!
      .body as PlanRequestBody;
    expect(planBody.stops[0]).toMatchObject({
      stopType: 'almacen',
      warehouseId: WAREHOUSE_FORTY_FIVE.id,
    });
  });

  it('deshabilita ＋ Almacén y ＋ Gasolinera sin catálogo con su nota', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
    });
    setupFetch({
      list: () => makeList({ items: [first], today: 1 }),
      catalogs: () => ({ ...CATALOGS, fuelStations: [], warehouses: [] }),
      plan: orderedPlan,
    });

    renderDispatch();
    await startArmado();
    await waitFor(() => expect(sequenceRows()).toHaveLength(1));
    await screen.findByTestId('armado-warehouse-note');

    expect(screen.getByTestId('armado-add-warehouse')).toBeDisabled();
    expect(screen.getByTestId('armado-add-fuel')).toBeDisabled();
    expect(screen.getByTestId('armado-warehouse-note')).toHaveTextContent(
      'Sin almacenes configurados',
    );
    expect(screen.getByTestId('armado-fuel-note')).toHaveTextContent('Sin gasolineras configuradas');
    // La comida no depende de catálogo (E02-REQ-34).
    expect(screen.getByTestId('armado-add-meal')).not.toBeDisabled();
  });

  it('elige la gasolinera de la lista, la inserta al inicio y suma cero minutos', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
    });
    const calls = setupFetch({
      list: () => makeList({ items: [first], today: 1 }),
      catalogs: () => ({ ...CATALOGS, fuelStations: [FUEL_STATION, FUEL_STATION_SECOND] }),
      plan: orderedPlan,
    });

    renderDispatch();
    await startArmado();
    await waitFor(() => expect(sequenceRows()).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId('armado-add-fuel')).not.toBeDisabled());

    await userEvent.setup().click(screen.getByTestId('armado-add-fuel'));
    const picker = await screen.findByTestId('armado-special-picker');
    expect(within(picker).getByText('Pemex Tula Norte')).toBeInTheDocument();
    expect(within(picker).getByText('Pemex Tula Sur')).toBeInTheDocument();

    await userEvent.setup().click(screen.getByTestId(`special-option-${FUEL_STATION_SECOND.id}`));
    await waitFor(() => expect(sequenceRows()).toHaveLength(2));

    const rows = sequenceRows();
    expect(rows[0]).toHaveAttribute('data-stop-type', 'gasolinera');
    expect(rows[0]).toHaveClass('border-dashed');
    expect(rows[0]).toHaveTextContent('Gasolinera · Pemex Tula Sur');
    // La gasolinera no anuncia tiempo de carga: suma 0 minutos (AD-27).
    expect(rows[0]).toHaveTextContent('Carga de combustible');
    expect(rows[0]).not.toHaveTextContent('min de carga');
    // La gasolinera no suma servicio: el total es el de los tres tramos más los
    // 15 minutos de la entrega (AD-27, optimismo declarado de la gasolinera).
    expect(screen.getByTestId('armado-totals')).toHaveTextContent('45 min');

    const planBody = calls.filter((call) => call.url.endsWith('/plan')).at(-1)!
      .body as PlanRequestBody;
    expect(planBody.stops[0]).toMatchObject({
      stopType: 'gasolinera',
      fuelStationId: FUEL_STATION_SECOND.id,
    });
  });

  it('numera la comida, corre las horas y la mueve conservando el orden manual', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
    });
    const second = makeShipment({
      id: 'ship-b',
      lat: 21.2,
      lng: -101.7,
      orders: [makeOrder({ erpFolio: 'F-1040', customerNameSnapshot: 'Juan Méndez' })],
    });
    const calls = setupFetch({
      list: () => makeList({ items: [first, second], today: 2 }),
      plan: orderedPlan,
    });

    renderDispatch();
    await startArmado();
    await waitFor(() => expect(sequenceRows()).toHaveLength(1));
    await userEvent.setup().click(screen.getByRole('button', { name: '＋ Agregar envío' }));
    await userEvent.setup().click(screen.getByTestId('add-shipment-ship-b'));
    await waitFor(() => expect(sequenceRows()).toHaveLength(2));

    // Sin selección explícita, la comida entra al final antes del regreso.
    await userEvent.setup().click(screen.getByTestId('armado-add-meal'));
    await waitFor(() => expect(sequenceRows()).toHaveLength(3));
    const mealRow = sequenceRows()[2]!;
    expect(mealRow).toHaveAttribute('data-stop-type', 'comida');
    expect(mealRow).toHaveClass('border-dashed');
    expect(mealRow).toHaveTextContent('Comida');
    expect(mealRow).toHaveTextContent('60 min de comida');
    expect(mealRow).toHaveTextContent('3');
    // Dos tramos más el regreso y los servicios de 15, 15 y 60 minutos.
    expect(screen.getByTestId('armado-totals')).toHaveTextContent('3 paradas');
    expect(screen.getByTestId('armado-totals')).toHaveTextContent('2 h');
    // La comida no es punto de ruteo: no tiene marcador en el mapa.
    expect(screen.getByTestId('plan-stop-1')).toBeInTheDocument();
    expect(screen.getByTestId('plan-stop-2')).toBeInTheDocument();
    expect(screen.queryByTestId('plan-stop-3')).not.toBeInTheDocument();

    // Moverla la numera como una parada más y marca el orden manual.
    await userEvent.setup().click(screen.getByRole('button', { name: 'Subir parada 3' }));
    await waitFor(() => expect(sequenceRows()[1]).toHaveAttribute('data-stop-type', 'comida'));
    expect(screen.getByTestId('armado-order-mode')).toHaveTextContent('orden: manual');
    expect(sequenceRows()[1]).toHaveTextContent('Comida');

    const planBody = calls.filter((call) => call.url.endsWith('/plan')).at(-1)!
      .body as PlanRequestBody;
    expect(planBody.orderMode).toBe('manual');
    expect(planBody.stops.map((stop) => stop.stopType)).toEqual([
      'entrega',
      'comida',
      'entrega',
    ]);
    await waitFor(() =>
      expect(screen.queryByTestId('plan-stop-2')).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId('plan-stop-3')).toBeInTheDocument();
    expect(screen.getByTestId('armado-totals')).toHaveTextContent('2 h');
  });

  it('guarda un viaje solo de carga sin envíos ni reservas', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
    });
    const calls = setupFetch({
      list: () => makeList({ items: [first], today: 1 }),
      plan: orderedPlan,
    });

    renderDispatch();
    await screen.findByTestId('shipment-row-ship-a');
    await userEvent.setup().click(screen.getByTestId('start-fuel-only'));
    await screen.findByTestId('armado-panel');
    expect(sequenceRows()).toHaveLength(0);
    // La entrada no nace de un envío: no hay pivote (E02-REQ-33).
    expect(screen.queryByTestId('armado-pivot')).not.toBeInTheDocument();

    await waitFor(() => expect(screen.getByTestId('armado-add-fuel')).not.toBeDisabled());
    await userEvent.setup().click(screen.getByTestId('armado-add-fuel'));
    // E02-REQ-31: incluso con una sola gasolinera se ofrece la lista.
    const picker = await screen.findByTestId('armado-special-picker');
    expect(within(picker).getByText('Pemex Tula Norte')).toBeInTheDocument();
    expect(within(picker).getByText('21.05000, -101.55000')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByTestId(`special-option-${FUEL_STATION.id}`));
    await waitFor(() => expect(sequenceRows()).toHaveLength(1));
    expect(sequenceRows()[0]).toHaveAttribute('data-stop-type', 'gasolinera');
    expect(sequenceRows()[0]).toHaveTextContent('Gasolinera · Pemex Tula Norte');
    expect(sequenceRows()[0]).toHaveTextContent('Carga de combustible');
    expect(screen.getByTestId('armado-totals')).toHaveTextContent('1 parada');

    // No hay envíos que reservar: el armado nunca llama al endpoint.
    expect(calls.filter((call) => call.url.endsWith('/reservations'))).toHaveLength(0);

    await userEvent.setup().selectOptions(
      screen.getByRole('combobox', { name: 'Unidad' }),
      UNIT.id,
    );
    await userEvent.setup().selectOptions(
      screen.getByRole('combobox', { name: 'Operador' }),
      OPERATOR.id,
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Guardar viaje' }));

    const notice = await screen.findByTestId('dispatch-saved-notice');
    expect(notice).toHaveTextContent(/Viaje V-01 guardado · 1 parada/);

    const saveCall = calls.find(
      (call) => call.method === 'POST' && call.url.endsWith('/dispatch/trips'),
    )!;
    const body = saveCall.body as SaveRequestBody;
    expect(body.stops).toHaveLength(1);
    expect(body.stops[0]).toMatchObject({
      stopType: 'gasolinera',
      fuelStationId: FUEL_STATION.id,
    });
    expect(body.pivotShipmentId).toBeUndefined();
  });

  it('no guarda un armado vacío: sin paradas el botón queda deshabilitado', async () => {
    const first = makeShipment({
      id: 'ship-a',
      orders: [makeOrder({ erpFolio: 'F-1035', customerNameSnapshot: 'Materiales Pérez' })],
    });
    const calls = setupFetch({
      list: () => makeList({ items: [first], today: 1 }),
      plan: orderedPlan,
    });

    renderDispatch();
    await screen.findByTestId('shipment-row-ship-a');
    await userEvent.setup().click(screen.getByTestId('start-fuel-only'));
    await screen.findByTestId('armado-panel');
    expect(sequenceRows()).toHaveLength(0);

    await userEvent.setup().selectOptions(
      screen.getByRole('combobox', { name: 'Unidad' }),
      UNIT.id,
    );
    await userEvent.setup().selectOptions(
      screen.getByRole('combobox', { name: 'Operador' }),
      OPERATOR.id,
    );
    // Sin parada no hay plan ni guardado: la UI no estima ni inventa (E02-REQ-22).
    expect(screen.getByRole('button', { name: 'Guardar viaje' })).toBeDisabled();
    expect(calls.some((call) => call.method === 'POST' && call.url.endsWith('/dispatch/trips'))).toBe(false);
  });
});

describe('E02-S5 vida del viaje y cancelación', () => {
  function buildSummary(overrides: Partial<TripSummary> = {}): TripSummary {
    return {
      id: '01950000-0000-7000-e000-000000000001',
      tripNumber: 1,
      operationalDate: TODAY,
      status: 'asignado',
      startSource: null,
      unit: UNIT,
      operator: OPERATOR,
      assistantCount: 0,
      stopCount: 1,
      deliveryCount: 1,
      plannedDepartureAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      plannedReturnAt: new Date(Date.now() + 70 * 60_000).toISOString(),
      startedAt: null,
      closedAt: null,
      cancelledAt: null,
      totalDurationSeconds: 3600,
      totalDistanceMeters: 20_000,
      ...overrides,
    };
  }

  function buildDetail(
    summary: TripSummary,
    stops: TripDetail['stops'],
    overrides: Partial<TripDetail> = {},
  ): TripDetail {
    return {
      trip: summary,
      crew: { unit: UNIT, operator: OPERATOR, assistants: [] },
      stops,
      plannedRoute: {
        orderMode: 'manual',
        osrmService: 'route',
        geometry: PLAN_GEOMETRY,
        legs: [
          { fromStopClientId: 'center', toStopClientId: 'stop-1', durationSeconds: 600, distanceMeters: 10_000 },
          { fromStopClientId: 'stop-1', toStopClientId: 'center', durationSeconds: 600, distanceMeters: 10_000 },
        ],
        totalDurationSeconds: 3600,
        totalDistanceMeters: 20_000,
        serviceSeconds: 900,
        computedAt: new Date().toISOString(),
      },
      departureCenter: { lat: 21.10421, lng: -101.62184 },
      auditEvents: [],
      resolvableOrders: [],
      ...overrides,
    };
  }

  function buildEntregaStop(index: number, shipmentId: string, erpFolio: string): TripDetail['stops'][number] {
    return {
      id: `01950000-0000-7000-d000-${String(index + 1).padStart(12, '0')}`,
      sequence: index + 1,
      stopType: 'entrega',
      deliveryPointId: null,
      fuelStationId: null,
      warehouseId: null,
      label: `Cliente ${erpFolio}`,
      lat: 21.15 + index * 0.01,
      lng: -101.65 - index * 0.01,
      serviceMinutes: 15,
      etaAt: new Date(Date.now() + (index + 1) * 900_000).toISOString(),
      shipmentIds: [shipmentId],
      orders: [
        {
          id: `01950000-0000-7000-c000-${String(index + 1).padStart(12, '0')}`,
          erpFolio,
          customerId: `01950000-0000-7000-b000-${String(index + 1).padStart(12, '0')}`,
          customerNameSnapshot: `Cliente ${erpFolio}`,
          deliveryAddressSnapshot: `Calle ${erpFolio} 100`,
          deliveryLat: 21.15,
          deliveryLng: -101.65,
          contactPhone: '477 123 4567',
          deliveryWindowText: '09:00 a 14:00',
          jointDeliveryGroupId: null,
          probableDeliveryDate: TODAY,
          status: 'asignado',
        },
      ],
    };
  }

  it('lista los viajes del día, atenúa el anulado y anula con motivo', async () => {
    const user = userEvent.setup();
    const shipment = makeShipment({ id: 'ship-trip-1', orders: [makeOrder({ erpFolio: 'F-2001' })] });
    const summary = buildSummary();
    const cancelled = buildSummary({
      id: '01950000-0000-7000-e000-000000000002',
      tripNumber: 2,
      status: 'cancelado',
      cancelledAt: new Date().toISOString(),
      plannedDepartureAt: new Date(Date.now() - 3600_000).toISOString(),
    });
    const detail = buildDetail(summary, [buildEntregaStop(0, shipment.id, 'F-2001')]);
    const cancelledDetail = buildDetail(cancelled, []);

    const calls = setupFetch({
      list: () => makeList([shipment]),
      trips: () => ({
        status: 200,
        body: {
          items: [summary, cancelled],
          counts: { total: 2 },
          nextCursor: null,
        } satisfies TripListResponse,
      }),
      tripDetail: (tripId) =>
        tripId === summary.id
          ? { status: 200, body: detail }
          : { status: 200, body: cancelledDetail },
      cancel: () => ({
        status: 200,
        body: { ...detail, trip: { ...summary, status: 'cancelado', cancelledAt: new Date().toISOString() } },
      }),
    });

    renderDispatch();
    await screen.findByTestId('dispatch-today-count');
    await user.click(screen.getByRole('tab', { name: /Viajes/ }));

    // Las filas llegan con folio, tripulación y estado; el anulado queda atenuado.
    expect(await screen.findByTestId('trip-row-1')).toBeInTheDocument();
    expect(screen.getByText(/anulado .* pedidos devueltos a capturado/)).toBeInTheDocument();
    expect(screen.getByTestId('dispatch-trips-count')).toHaveTextContent('2');

    await user.click(screen.getByTestId('trip-row-1'));
    const drawer = await screen.findByTestId('trip-detail-drawer');
    expect(within(drawer).getByRole('button', { name: 'Editar paradas' })).toBeInTheDocument();

    // Anular pide confirmación y motivo antes de enviar (E02-REQ-29).
    await user.click(within(drawer).getByRole('button', { name: 'Anular viaje' }));
    const confirm = await screen.findByTestId('trip-cancel-confirm');
    // Sin motivo la anulación no se envía (E02-REQ-29).
    expect(within(confirm).getByRole('button', { name: 'Anular viaje' })).toBeDisabled();
    await user.type(within(confirm).getByLabelText('Motivo'), 'La obra cerró');
    await user.click(within(confirm).getByRole('button', { name: 'Anular viaje' }));

    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === 'POST' &&
            call.url.endsWith('/cancel') &&
            (call.body as { reason?: string }).reason === 'La obra cerró',
        ),
      ).toBe(true),
    );
  });

  it('muestra la franja con la cancelación solicitada y el viaje sin arrancar', async () => {
    const user = userEvent.setup();
    const shipment = makeShipment({ id: 'ship-trip-2', orders: [makeOrder({ erpFolio: 'F-2002' })] });
    const summary = buildSummary({
      plannedDepartureAt: new Date(Date.now() - 25 * 60_000).toISOString(),
      status: 'asignado',
    });
    const detail = buildDetail(summary, [buildEntregaStop(0, shipment.id, 'F-2002')]);

    setupFetch({
      list: () => makeList([shipment]),
      trips: () => ({
        status: 200,
        body: { items: [summary], counts: { total: 1 }, nextCursor: null } satisfies TripListResponse,
      }),
      tripDetail: () => ({ status: 200, body: detail }),
      board: () => ({
        status: 200,
        body: {
          pendingCancellations: [
            {
              id: '01950000-0000-7000-a000-000000000001',
              orderId: '01950000-0000-7000-c000-000000000001',
              noticeType: 'cancellation_requested',
              status: 'pending',
              erpFolioSnapshot: 'F-2002',
              customerNameSnapshot: 'Cliente F-2002',
              reason: 'El cliente canceló',
              createdBy: '01950000-0000-7000-8000-000000000001',
              createdAt: new Date().toISOString(),
              resolvedBy: null,
              resolvedAt: null,
              tripId: summary.id,
              tripNumber: summary.tripNumber,
            },
          ],
          notStarted: [
            {
              kind: 'trip_not_started',
              tripId: summary.id,
              tripNumber: summary.tripNumber,
              unitCode: 'U-01',
              operatorFullName: 'Luis Ramírez',
              plannedDepartureAt: summary.plannedDepartureAt,
              minutesLate: 25,
            },
          ],
          serverTime: new Date().toISOString(),
        } satisfies DispatchBoard,
      }),
    });

    renderDispatch();
    const strip = await screen.findByTestId('dispatch-board-strip');
    expect(within(strip).getByText(/Cancelación solicitada/)).toBeInTheDocument();
    expect(within(strip).getByText(/El viaje V-01 no arrancó/)).toBeInTheDocument();

    // `Atender` abre el viaje y su banda de conclusión, sin modal (D-8).
    await user.click(within(strip).getByRole('button', { name: 'Atender' }));
    const drawer = await screen.findByTestId('trip-detail-drawer');
    expect(within(drawer).getByTestId('trip-cancellation-band')).toBeInTheDocument();
  });

  it('decide «pasó la hora» con el reloj del backend y no con el del navegador', async () => {
    const user = userEvent.setup();
    const shipment = makeShipment({ id: 'ship-trip-clock', orders: [makeOrder({ erpFolio: 'F-2010' })] });
    const summary = buildSummary();
    const detail = buildDetail(summary, [buildEntregaStop(0, shipment.id, 'F-2010')]);

    setupFetch({
      list: () => makeList([shipment]),
      trips: () => ({
        status: 200,
        body: { items: [summary], counts: { total: 1 }, nextCursor: null } satisfies TripListResponse,
      }),
      tripDetail: () => ({ status: 200, body: detail }),
      // El backend va cuarenta minutos adelantado: su hora ya pasó la salida
      // planeada aunque el reloj del navegador todavía no (E02-REQ-54).
      board: () => ({
        status: 200,
        body: {
          pendingCancellations: [],
          notStarted: [],
          serverTime: new Date(Date.now() + 40 * 60_000).toISOString(),
        } satisfies DispatchBoard,
      }),
    });

    renderDispatch();
    await screen.findByTestId('dispatch-today-count');
    await user.click(screen.getByRole('tab', { name: /Viajes/ }));
    const row = await screen.findByTestId('trip-row-1');
    expect(within(row).getByText('sin arrancar · pasó la hora')).toBeInTheDocument();
  });

  it('edita las paradas de un viaje asignado y guarda con PATCH', async () => {
    const user = userEvent.setup();
    const shipment = makeShipment({ id: 'ship-trip-3', orders: [makeOrder({ erpFolio: 'F-2003' })] });
    const summary = buildSummary();
    const detail = buildDetail(summary, [buildEntregaStop(0, shipment.id, 'F-2003')]);

    const calls = setupFetch({
      list: () => makeList([shipment]),
      trips: () => ({
        status: 200,
        body: { items: [summary], counts: { total: 1 }, nextCursor: null } satisfies TripListResponse,
      }),
      tripDetail: () => ({ status: 200, body: detail }),
      updateStops: () => ({ status: 200, body: detail }),
    });

    renderDispatch();
    await screen.findByTestId('dispatch-today-count');
    await user.click(screen.getByRole('tab', { name: /Viajes/ }));
    await user.click(await screen.findByTestId('trip-row-1'));
    const drawer = await screen.findByTestId('trip-detail-drawer');
    await user.click(within(drawer).getByRole('button', { name: 'Editar paradas' }));

    // El armado reusa la pantalla con etiqueta de edición (E02-REQ-23).
    const panel = await screen.findByTestId('armado-panel');
    expect(within(panel).getByText('Editando viaje')).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() =>
      expect(
        calls.some((call) => call.method === 'PATCH' && call.url.endsWith('/stops')),
      ).toBe(true),
    );
  });

  it('concluye la cancelación solicitada desde el drawer con confirmación', async () => {
    const user = userEvent.setup();
    const shipment = makeShipment({ id: 'ship-trip-4', orders: [makeOrder({ erpFolio: 'F-2004' })] });
    const summary = buildSummary();
    const detail = buildDetail(summary, [buildEntregaStop(0, shipment.id, 'F-2004')]);
    const notice = {
      id: '01950000-0000-7000-a000-000000000004',
      orderId: '01950000-0000-7000-c000-000000000001',
      noticeType: 'cancellation_requested' as const,
      status: 'pending' as const,
      erpFolioSnapshot: 'F-2004',
      customerNameSnapshot: 'Cliente F-2004',
      reason: 'El cliente canceló',
      createdBy: '01950000-0000-7000-8000-000000000001',
      createdAt: new Date().toISOString(),
      resolvedBy: null,
      resolvedAt: null,
      tripId: summary.id,
      tripNumber: summary.tripNumber,
    };

    const calls = setupFetch({
      list: () => makeList([shipment]),
      trips: () => ({
        status: 200,
        body: { items: [summary], counts: { total: 1 }, nextCursor: null } satisfies TripListResponse,
      }),
      tripDetail: () => ({ status: 200, body: detail }),
      board: () => ({
        status: 200,
        body: {
          pendingCancellations: [notice],
          notStarted: [],
          serverTime: new Date().toISOString(),
        } satisfies DispatchBoard,
      }),
      conclude: () => ({ status: 200, body: detail }),
    });

    renderDispatch();
    await screen.findByTestId('dispatch-board-strip');
    await user.click(screen.getByRole('tab', { name: /Viajes/ }));
    await user.click(await screen.findByTestId('trip-row-1'));

    const band = await screen.findByTestId('trip-cancellation-band');
    await user.click(within(band).getByRole('button', { name: 'Concluir cancelación' }));
    const confirm = await screen.findByTestId('trip-conclude-confirm');
    await user.click(within(confirm).getByRole('button', { name: 'Concluir cancelación' }));

    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === 'POST' &&
            call.url.endsWith('/conclude-cancellation') &&
            (call.body as { orderId?: string }).orderId === notice.orderId,
        ),
      ).toBe(true),
    );
  });

  it('corrige la tripulación desde el drawer sin cambiar la unidad', async () => {
    const user = userEvent.setup();
    const shipment = makeShipment({ id: 'ship-trip-5', orders: [makeOrder({ erpFolio: 'F-2005' })] });
    const summary = buildSummary();
    const detail = buildDetail(summary, [buildEntregaStop(0, shipment.id, 'F-2005')]);
    const otherOperator = CATALOGS.operators[0]!;

    const calls = setupFetch({
      list: () => makeList([shipment]),
      trips: () => ({
        status: 200,
        body: { items: [summary], counts: { total: 1 }, nextCursor: null } satisfies TripListResponse,
      }),
      tripDetail: () => ({ status: 200, body: detail }),
      crew: () => ({ status: 200, body: detail }),
    });

    renderDispatch();
    await screen.findByTestId('dispatch-today-count');
    await user.click(screen.getByRole('tab', { name: /Viajes/ }));
    await user.click(await screen.findByTestId('trip-row-1'));
    const drawer = await screen.findByTestId('trip-detail-drawer');
    await user.click(within(drawer).getByRole('button', { name: 'Corregir tripulación' }));

    const select = within(drawer).getByLabelText('Operador');
    await user.selectOptions(select, otherOperator.id);
    await user.click(within(drawer).getByRole('button', { name: 'Guardar corrección' }));

    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === 'PATCH' &&
            call.url.endsWith('/crew') &&
            (call.body as { operatorId?: string }).operatorId === otherOperator.id,
        ),
      ).toBe(true),
    );
    // La corrección nunca manda la unidad (INV-19).
    expect(
      (calls.find((call) => call.url.endsWith('/crew'))!.body as { unitId?: string }).unitId,
    ).toBeUndefined();
  });

  it('muestra, quita y deja de enviar al ayudante desactivado de un viaje abierto', async () => {
    const user = userEvent.setup();
    const shipment = makeShipment({ id: 'ship-trip-8', orders: [makeOrder({ erpFolio: 'F-2008' })] });
    const summary = buildSummary({ assistantCount: 1 });
    // El catálogo solo devuelve activos, como la API: la baja sale del detalle.
    const activeAssistant: CatalogAssistant = {
      id: '01950000-0000-7000-c300-000000000001',
      fullName: 'Jorge Salas',
      isActive: true,
    };
    const inactiveAssistant: CatalogAssistant = {
      id: '01950000-0000-7000-c300-000000000002',
      fullName: 'Miriam Cruz',
      isActive: false,
    };
    // Segundo operador activo del catálogo: con un miembro inactivo presente,
    // el supervisor todavía puede cambiar al operador (BUG-06).
    const secondOperator: CatalogOperator = {
      id: '01950000-0000-7000-c300-000000000003',
      fullName: 'Rosa Ibarra',
      phone: null,
      isActive: true,
    };
    const detail = buildDetail(summary, [buildEntregaStop(0, shipment.id, 'F-2008')], {
      crew: {
        unit: UNIT,
        operator: OPERATOR,
        assistants: [
          {
            assistantId: inactiveAssistant.id,
            fullName: inactiveAssistant.fullName,
            position: 1,
            isActive: false,
          },
        ],
      },
    });

    const calls = setupFetch({
      list: () => makeList([shipment]),
      trips: () => ({
        status: 200,
        body: { items: [summary], counts: { total: 1 }, nextCursor: null } satisfies TripListResponse,
      }),
      tripDetail: () => ({ status: 200, body: detail }),
      catalogs: () => ({
        ...CATALOGS,
        operators: [OPERATOR, secondOperator],
        assistants: [activeAssistant],
      }),
      crew: () => ({
        status: 200,
        body: {
          ...detail,
          crew: { ...detail.crew, operator: secondOperator, assistants: [] },
        },
      }),
    });

    renderDispatch();
    await screen.findByTestId('dispatch-today-count');
    await user.click(screen.getByRole('tab', { name: /Viajes/ }));
    await user.click(await screen.findByTestId('trip-row-1'));
    const drawer = await screen.findByTestId('trip-detail-drawer');
    const inactiveTestId = `crew-inactive-assistant-${inactiveAssistant.id}`;
    await user.click(within(drawer).getByRole('button', { name: 'Corregir tripulación' }));

    // BUG-01: el asignado desactivado se dibuja atenuado con su píldora y su
    // acción; los activos del catálogo siguen con casilla.
    const inactiveRow = within(drawer).getByTestId(inactiveTestId);
    expect(within(inactiveRow).getByText('Miriam Cruz')).toBeInTheDocument();
    expect(within(inactiveRow).getByText('Inactivo')).toBeInTheDocument();
    expect(within(drawer).getByRole('checkbox', { name: 'Jorge Salas' })).toBeInTheDocument();
    expect(within(drawer).getByText('Ayudantes (1/5)')).toBeInTheDocument();

    // Quitar y cancelar no deja el borrado hecho: al reabrir vuelve a estar.
    await user.click(within(inactiveRow).getByRole('button', { name: 'Quitar Miriam Cruz' }));
    expect(within(drawer).queryByTestId(inactiveTestId)).toBeNull();
    expect(within(drawer).getByText('Ayudantes (0/5)')).toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Cancelar' }));
    expect(within(drawer).queryByTestId(inactiveTestId)).toBeNull();

    await user.click(within(drawer).getByRole('button', { name: 'Corregir tripulación' }));
    expect(
      within(await screen.findByTestId(inactiveTestId)).getByText('Miriam Cruz'),
    ).toBeInTheDocument();

    // BUG-02 y BUG-06: se cambia el operador con el inactivo todavía presente,
    // se quita al inactivo y el payload no lleva ni su id ni la unidad.
    await user.selectOptions(
      within(drawer).getByRole('combobox', { name: 'Operador' }),
      secondOperator.id,
    );
    await user.click(within(drawer).getByRole('button', { name: 'Quitar Miriam Cruz' }));
    await user.click(within(drawer).getByRole('button', { name: 'Guardar corrección' }));

    await waitFor(() =>
      expect(calls.some((call) => call.method === 'PATCH' && call.url.endsWith('/crew'))).toBe(true),
    );
    const crewCall = calls.find((call) => call.method === 'PATCH' && call.url.endsWith('/crew'))!;
    expect(crewCall.body).toMatchObject({ operatorId: secondOperator.id, assistantIds: [] });
    expect((crewCall.body as { unitId?: string }).unitId).toBeUndefined();
  });

  it('marca al operador desactivado como inactivo y exige cambiarlo por uno activo', async () => {
    const user = userEvent.setup();
    const shipment = makeShipment({ id: 'ship-trip-9', orders: [makeOrder({ erpFolio: 'F-2009' })] });
    const summary = buildSummary();
    const inactiveOperator: CatalogOperator = {
      id: '01950000-0000-7000-c400-000000000001',
      fullName: 'Luis Ramírez',
      phone: null,
      isActive: false,
    };
    const activeOperator: CatalogOperator = {
      id: '01950000-0000-7000-c400-000000000002',
      fullName: 'Rosa Ibarra',
      phone: null,
      isActive: true,
    };
    const detail = buildDetail(summary, [buildEntregaStop(0, shipment.id, 'F-2009')], {
      crew: { unit: UNIT, operator: inactiveOperator, assistants: [] },
    });

    const calls = setupFetch({
      list: () => makeList([shipment]),
      trips: () => ({
        status: 200,
        body: { items: [summary], counts: { total: 1 }, nextCursor: null } satisfies TripListResponse,
      }),
      tripDetail: () => ({ status: 200, body: detail }),
      // Instantánea vieja del catálogo: todavía trae al asignado como activo.
      // El detalle manda y el selector debe seguir marcándolo «(inactivo)».
      catalogs: () => ({
        ...CATALOGS,
        operators: [{ ...inactiveOperator, isActive: true }, activeOperator],
      }),
      crew: () => ({
        status: 200,
        body: { ...detail, crew: { ...detail.crew, operator: activeOperator } },
      }),
    });

    renderDispatch();
    await screen.findByTestId('dispatch-today-count');
    await user.click(screen.getByRole('tab', { name: /Viajes/ }));
    await user.click(await screen.findByTestId('trip-row-1'));
    const drawer = await screen.findByTestId('trip-detail-drawer');
    await user.click(within(drawer).getByRole('button', { name: 'Corregir tripulación' }));

    // BUG-01: el operador asignado está seleccionado y marcado como inactivo.
    const select = within(drawer).getByRole('combobox', { name: 'Operador' });
    expect(select).toHaveValue(inactiveOperator.id);
    expect(within(select).getByRole('option', { name: 'Luis Ramírez (inactivo)' })).toBeInTheDocument();
    expect(
      within(drawer).getByText('El operador asignado está inactivo; elige uno activo para guardar.'),
    ).toBeInTheDocument();

    // Al cambiarlo por uno activo el aviso desaparece y el payload lo lleva.
    await user.selectOptions(select, activeOperator.id);
    expect(within(drawer).queryByTestId('crew-inactive-operator-note')).toBeNull();
    await user.click(within(drawer).getByRole('button', { name: 'Guardar corrección' }));

    await waitFor(() =>
      expect(calls.some((call) => call.method === 'PATCH' && call.url.endsWith('/crew'))).toBe(true),
    );
    const crewCall = calls.find((call) => call.method === 'PATCH' && call.url.endsWith('/crew'))!;
    expect(crewCall.body).toMatchObject({ operatorId: activeOperator.id, assistantIds: [] });
    expect((crewCall.body as { unitId?: string }).unitId).toBeUndefined();
  });

  it('dibuja la tripulación del detalle aunque el catálogo no cargue y quita al inactivo', async () => {
    const user = userEvent.setup();
    const shipment = makeShipment({ id: 'ship-trip-10', orders: [makeOrder({ erpFolio: 'F-2010-A' })] });
    const summary = buildSummary({ assistantCount: 3 });
    const activeAssistantId = '01950000-0000-7000-c500-000000000001';
    const inactiveAssistantId = '01950000-0000-7000-c500-000000000002';
    const secondInactiveId = '01950000-0000-7000-c500-000000000003';
    const detail = buildDetail(summary, [buildEntregaStop(0, shipment.id, 'F-2010-A')], {
      crew: {
        unit: UNIT,
        operator: OPERATOR,
        assistants: [
          {
            assistantId: activeAssistantId,
            fullName: 'Jorge Salas',
            position: 1,
            isActive: true,
          },
          {
            assistantId: inactiveAssistantId,
            fullName: 'Miriam Cruz',
            position: 2,
            isActive: false,
          },
          {
            assistantId: secondInactiveId,
            fullName: 'Rubén Lara',
            position: 3,
            isActive: false,
          },
        ],
      },
    });

    const calls = setupFetch({
      list: () => makeList([shipment]),
      trips: () => ({
        status: 200,
        body: { items: [summary], counts: { total: 1 }, nextCursor: null } satisfies TripListResponse,
      }),
      tripDetail: () => ({ status: 200, body: detail }),
      // El catálogo no carga (500): la corrección no puede depender de él.
      catalogs: () => ({
        status: 500,
        body: { code: 'INTERNAL_ERROR', message: 'No se pudo leer el catálogo.' },
      }),
      crew: () => ({
        status: 200,
        body: {
          ...detail,
          crew: {
            ...detail.crew,
            assistants: [detail.crew.assistants[0]!],
          },
        },
      }),
    });

    renderDispatch();
    await screen.findByTestId('dispatch-today-count');
    await user.click(screen.getByRole('tab', { name: /Viajes/ }));
    await user.click(await screen.findByTestId('trip-row-1'));
    const drawer = await screen.findByTestId('trip-detail-drawer');
    await user.click(within(drawer).getByRole('button', { name: 'Corregir tripulación' }));

    // Sin catálogo, cada asignado se clasifica por el `isActive` del detalle y
    // cada fila inactiva lleva su propio testid.
    expect(within(drawer).getByRole('checkbox', { name: 'Jorge Salas' })).toBeChecked();
    const miriamRow = within(drawer).getByTestId(`crew-inactive-assistant-${inactiveAssistantId}`);
    expect(within(miriamRow).getByText('Miriam Cruz')).toBeInTheDocument();
    expect(within(miriamRow).getByText('Inactivo')).toBeInTheDocument();
    const rubenRow = within(drawer).getByTestId(`crew-inactive-assistant-${secondInactiveId}`);
    expect(within(rubenRow).getByText('Rubén Lara')).toBeInTheDocument();
    expect(within(drawer).getByText('Ayudantes (3/5)')).toBeInTheDocument();

    // Quitar una de las dos filas no toca a la otra.
    await user.click(within(miriamRow).getByRole('button', { name: 'Quitar Miriam Cruz' }));
    expect(
      within(drawer).queryByTestId(`crew-inactive-assistant-${inactiveAssistantId}`),
    ).toBeNull();
    expect(
      within(drawer).getByTestId(`crew-inactive-assistant-${secondInactiveId}`),
    ).toBeInTheDocument();
    expect(within(drawer).getByText('Ayudantes (2/5)')).toBeInTheDocument();

    await user.click(within(rubenRow).getByRole('button', { name: 'Quitar Rubén Lara' }));
    await user.click(within(drawer).getByRole('button', { name: 'Guardar corrección' }));

    await waitFor(() =>
      expect(calls.some((call) => call.method === 'PATCH' && call.url.endsWith('/crew'))).toBe(true),
    );
    const crewCall = calls.find((call) => call.method === 'PATCH' && call.url.endsWith('/crew'))!;
    expect(crewCall.body).toMatchObject({
      operatorId: OPERATOR.id,
      assistantIds: [activeAssistantId],
    });
    expect((crewCall.body as { unitId?: string }).unitId).toBeUndefined();
  });

  it('ofrece reintentar el catálogo cuando falta y el operador está inactivo', async () => {
    const user = userEvent.setup();
    const shipment = makeShipment({ id: 'ship-trip-13', orders: [makeOrder({ erpFolio: 'F-2013' })] });
    const summary = buildSummary();
    const inactiveOperator: CatalogOperator = {
      id: '01950000-0000-7000-c800-000000000001',
      fullName: 'Luis Ramírez',
      phone: null,
      isActive: false,
    };
    const detail = buildDetail(summary, [buildEntregaStop(0, shipment.id, 'F-2013')], {
      crew: { unit: UNIT, operator: inactiveOperator, assistants: [] },
    });

    const calls = setupFetch({
      list: () => makeList([shipment]),
      trips: () => ({
        status: 200,
        body: { items: [summary], counts: { total: 1 }, nextCursor: null } satisfies TripListResponse,
      }),
      tripDetail: () => ({ status: 200, body: detail }),
      // El catálogo no carga: sin él no hay operador activo que ofrecer.
      catalogs: () => ({
        status: 500,
        body: { code: 'INTERNAL_ERROR', message: 'No se pudo leer el catálogo.' },
      }),
    });

    renderDispatch();
    await screen.findByTestId('dispatch-today-count');
    await user.click(screen.getByRole('tab', { name: /Viajes/ }));
    await user.click(await screen.findByTestId('trip-row-1'));
    const drawer = await screen.findByTestId('trip-detail-drawer');
    await user.click(within(drawer).getByRole('button', { name: 'Corregir tripulación' }));

    // El aviso no deja al supervisor sin salida: el botón vuelve a pedir la lista.
    const note = within(drawer).getByTestId('crew-inactive-operator-note');
    expect(within(note).getByText(/El operador asignado está inactivo/)).toBeInTheDocument();
    const catalogCallsBefore = calls.filter((call) => call.url.includes('/dispatch/catalogs')).length;
    await user.click(within(note).getByRole('button', { name: 'Reintentar catálogo' }));
    await waitFor(() =>
      expect(
        calls.filter((call) => call.url.includes('/dispatch/catalogs')).length,
      ).toBeGreaterThan(catalogCallsBefore),
    );
  });

  it('el detalle manda sobre el catálogo cuando la instantánea aún dice activo', async () => {
    const user = userEvent.setup();
    const shipment = makeShipment({ id: 'ship-trip-11', orders: [makeOrder({ erpFolio: 'F-2011-A' })] });
    const summary = buildSummary({ assistantCount: 1 });
    const staleAssistantId = '01950000-0000-7000-c600-000000000001';
    const detail = buildDetail(summary, [buildEntregaStop(0, shipment.id, 'F-2011-A')], {
      crew: {
        unit: UNIT,
        operator: OPERATOR,
        assistants: [
          {
            assistantId: staleAssistantId,
            fullName: 'Miriam Cruz',
            position: 1,
            isActive: false,
          },
        ],
      },
    });

    setupFetch({
      list: () => makeList([shipment]),
      trips: () => ({
        status: 200,
        body: { items: [summary], counts: { total: 1 }, nextCursor: null } satisfies TripListResponse,
      }),
      tripDetail: () => ({ status: 200, body: detail }),
      // Instantánea vieja del catálogo: el mismo ayudante todavía como activo.
      catalogs: () => ({
        ...CATALOGS,
        assistants: [{ id: staleAssistantId, fullName: 'Miriam Cruz', isActive: true }],
      }),
    });

    renderDispatch();
    await screen.findByTestId('dispatch-today-count');
    await user.click(screen.getByRole('tab', { name: /Viajes/ }));
    await user.click(await screen.findByTestId('trip-row-1'));
    const drawer = await screen.findByTestId('trip-detail-drawer');
    await user.click(within(drawer).getByRole('button', { name: 'Corregir tripulación' }));

    // La baja se lee del detalle: fila inactiva y sin casilla, y una sola fila
    // (el id del catálogo no se duplica).
    const inactiveRow = within(drawer).getByTestId(`crew-inactive-assistant-${staleAssistantId}`);
    expect(within(inactiveRow).getByText('Inactivo')).toBeInTheDocument();
    expect(within(drawer).queryByRole('checkbox', { name: 'Miriam Cruz' })).toBeNull();
    expect(within(drawer).getAllByText('Miriam Cruz')).toHaveLength(1);
    expect(within(drawer).getByText('Ayudantes (1/5)')).toBeInTheDocument();
  });

  it('muestra en la banda el 400 al guardar sin quitar al ayudante desactivado', async () => {
    const user = userEvent.setup();
    const shipment = makeShipment({ id: 'ship-trip-12', orders: [makeOrder({ erpFolio: 'F-2012' })] });
    const summary = buildSummary({ assistantCount: 1 });
    const inactiveAssistantId = '01950000-0000-7000-c700-000000000001';
    const detail = buildDetail(summary, [buildEntregaStop(0, shipment.id, 'F-2012')], {
      crew: {
        unit: UNIT,
        operator: OPERATOR,
        assistants: [
          {
            assistantId: inactiveAssistantId,
            fullName: 'Miriam Cruz',
            position: 1,
            isActive: false,
          },
        ],
      },
    });

    const calls = setupFetch({
      list: () => makeList([shipment]),
      trips: () => ({
        status: 200,
        body: { items: [summary], counts: { total: 1 }, nextCursor: null } satisfies TripListResponse,
      }),
      tripDetail: () => ({ status: 200, body: detail }),
      catalogs: () => ({ ...CATALOGS, assistants: [] }),
      // La API conserva la regla: el inactivo sigue en el payload y se rechaza.
      crew: () => ({
        status: 400,
        body: {
          code: 'VALIDATION_ERROR',
          message: 'Selecciona ayudantes activos del catálogo.',
          fields: { assistantIds: ['Uno o más ayudantes no existen o están inactivos.'] },
        },
      }),
    });

    renderDispatch();
    await screen.findByTestId('dispatch-today-count');
    await user.click(screen.getByRole('tab', { name: /Viajes/ }));
    await user.click(await screen.findByTestId('trip-row-1'));
    const drawer = await screen.findByTestId('trip-detail-drawer');
    await user.click(within(drawer).getByRole('button', { name: 'Corregir tripulación' }));

    // Sin quitar al inactivo se envía tal cual: es el camino que la API rechaza.
    await user.click(within(drawer).getByRole('button', { name: 'Guardar corrección' }));

    expect(
      await within(drawer).findByText(/Selecciona ayudantes activos del catálogo/),
    ).toBeInTheDocument();
    const crewCall = calls.find((call) => call.method === 'PATCH' && call.url.endsWith('/crew'))!;
    expect((crewCall.body as { assistantIds: string[] }).assistantIds).toEqual([
      inactiveAssistantId,
    ]);
    // El rechazo no borra la fila: el supervisor sigue teniendo cómo quitarla.
    expect(
      within(drawer).getByTestId(`crew-inactive-assistant-${inactiveAssistantId}`),
    ).toBeInTheDocument();
    expect(
      within(drawer).getByRole('button', { name: 'Guardar corrección' }),
    ).toBeInTheDocument();
  });

  it('muestra el viaje cerrado en solo lectura, sin acciones', async () => {
    const user = userEvent.setup();
    const shipment = makeShipment({ id: 'ship-trip-6', orders: [makeOrder({ erpFolio: 'F-2006' })] });
    const summary = buildSummary({ status: 'cerrado', closedAt: new Date().toISOString() });
    const detail = buildDetail(summary, [buildEntregaStop(0, shipment.id, 'F-2006')]);

    setupFetch({
      list: () => makeList([shipment]),
      trips: () => ({
        status: 200,
        body: { items: [summary], counts: { total: 1 }, nextCursor: null } satisfies TripListResponse,
      }),
      tripDetail: () => ({ status: 200, body: detail }),
    });

    renderDispatch();
    await screen.findByTestId('dispatch-today-count');
    await user.click(screen.getByRole('tab', { name: /Viajes/ }));
    await user.click(await screen.findByTestId('trip-row-1'));
    const drawer = await screen.findByTestId('trip-detail-drawer');
    expect(within(drawer).queryByRole('button', { name: 'Anular viaje' })).toBeNull();
    expect(within(drawer).queryByRole('button', { name: 'Editar paradas' })).toBeNull();
    expect(within(drawer).queryByRole('button', { name: 'Corregir tripulación' })).toBeNull();
  });

  it('muestra el viaje en curso en solo lectura, con la corrección de tripulación', async () => {
    const user = userEvent.setup();
    const shipment = makeShipment({ id: 'ship-trip-7', orders: [makeOrder({ erpFolio: 'F-2007' })] });
    const summary = buildSummary({
      status: 'en_curso',
      startedAt: new Date().toISOString(),
      startSource: 'manual',
    });
    const detail = buildDetail(summary, [buildEntregaStop(0, shipment.id, 'F-2007')]);

    setupFetch({
      list: () => makeList([shipment]),
      trips: () => ({
        status: 200,
        body: { items: [summary], counts: { total: 1 }, nextCursor: null } satisfies TripListResponse,
      }),
      tripDetail: () => ({ status: 200, body: detail }),
    });

    renderDispatch();
    await screen.findByTestId('dispatch-today-count');
    await user.click(screen.getByRole('tab', { name: /Viajes/ }));
    await user.click(await screen.findByTestId('trip-row-1'));
    const drawer = await screen.findByTestId('trip-detail-drawer');

    expect(within(drawer).getByRole('button', { name: 'Corregir tripulación' })).toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: 'Anular viaje' })).toBeNull();
    expect(within(drawer).queryByRole('button', { name: 'Editar paradas' })).toBeNull();
    expect(within(drawer).queryByRole('button', { name: 'Registrar salida' })).toBeNull();
    expect(
      within(drawer).getByText(/El viaje ya arrancó: se cierra solo al volver al corralón/),
    ).toBeInTheDocument();
  });

  it('cierra el viaje en curso con motivo desde el cajón (E05-REQ-48)', async () => {
    const user = userEvent.setup();
    const shipment = makeShipment({ id: 'ship-trip-20', orders: [makeOrder({ erpFolio: 'F-2020' })] });
    const summary = buildSummary({
      status: 'en_curso',
      startedAt: new Date().toISOString(),
      startSource: 'manual',
    });
    const detail = buildDetail(summary, [buildEntregaStop(0, shipment.id, 'F-2020')]);
    const closedDetail: TripDetail = {
      ...detail,
      trip: { ...summary, status: 'cerrado', closedAt: new Date().toISOString() },
    };

    const calls = setupFetch({
      list: () => makeList([shipment]),
      trips: () => ({
        status: 200,
        body: { items: [summary], counts: { total: 1 }, nextCursor: null } satisfies TripListResponse,
      }),
      tripDetail: () => ({ status: 200, body: detail }),
      close: () => ({ status: 200, body: closedDetail }),
    });

    renderDispatch();
    await screen.findByTestId('dispatch-today-count');
    await user.click(screen.getByRole('tab', { name: /Viajes/ }));
    await user.click(await screen.findByTestId('trip-row-1'));
    const drawer = await screen.findByTestId('trip-detail-drawer');

    await user.click(within(drawer).getByTestId('trip-close-open'));
    await user.type(within(drawer).getByTestId('trip-close-reason'), 'Volvió antes');
    await user.click(
      within(within(drawer).getByTestId('trip-close-confirm')).getByRole('button', {
        name: 'Cerrar viaje',
      }),
    );

    expect(
      calls.some(
        (call) =>
          call.method === 'POST' &&
          call.url.endsWith('/close') &&
          (call.body as { reason?: string }).reason === 'Volvió antes',
      ),
    ).toBe(true);
    // El cajón ya lee el viaje cerrado: la acción de excluir aparece y la de
    // cerrar desaparece (AD-37).
    expect(within(drawer).getByTestId('trip-exclude-open')).toBeInTheDocument();
    expect(within(drawer).queryByTestId('trip-close-open')).toBeNull();
  });

  it('B1: resuelve pedidos abiertos con confirmación de efecto por pedido y muestra el resultado', async () => {
    const user = userEvent.setup();
    const shipment = makeShipment({ id: 'ship-trip-22', orders: [makeOrder({ erpFolio: 'F-2022' })] });
    const summary = buildSummary({ status: 'cerrado', closedAt: new Date().toISOString() });
    const resolvableOrders = [
      {
        orderId: '01950000-0000-7000-c000-000000000022',
        erpFolio: 'F-RES-1',
        effect: 'capturado' as const,
      },
      {
        orderId: '01950000-0000-7000-c000-000000000023',
        erpFolio: 'F-RES-2',
        effect: 'cancelado' as const,
      },
    ];
    const detail = buildDetail(summary, [buildEntregaStop(0, shipment.id, 'F-2022')], {
      resolvableOrders,
    });
    const afterResolve = { ...detail, resolvableOrders: [] };

    const calls = setupFetch({
      list: () => makeList([shipment]),
      trips: () => ({
        status: 200,
        body: { items: [summary], counts: { total: 1 }, nextCursor: null } satisfies TripListResponse,
      }),
      tripDetail: () => ({ status: 200, body: detail }),
      resolve: () => ({
        status: 200,
        body: { trip: afterResolve, resolvedOrders: resolvableOrders },
      }),
    });

    renderDispatch();
    await screen.findByTestId('dispatch-today-count');
    await user.click(screen.getByRole('tab', { name: /Viajes/ }));
    await user.click(await screen.findByTestId('trip-row-1'));
    const drawer = await screen.findByTestId('trip-detail-drawer');

    await user.click(within(drawer).getByTestId('trip-resolve-open'));
    const confirm = within(drawer).getByTestId('trip-resolve-confirm');
    expect(within(confirm).getByTestId('trip-resolve-effect-F-RES-1')).toHaveTextContent(
      'vuelve a capturado',
    );
    expect(within(confirm).getByTestId('trip-resolve-effect-F-RES-2')).toHaveTextContent(
      'pasa a cancelado y se concluye su solicitud',
    );

    await user.type(within(confirm).getByTestId('trip-resolve-reason'), 'Cierre administrativo');
    await user.click(within(confirm).getByTestId('trip-resolve-confirm-button'));

    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === 'POST' &&
            call.url.endsWith('/resolve-open-orders') &&
            (call.body as { reason?: string }).reason === 'Cierre administrativo',
        ),
      ).toBe(true),
    );
    const result = await within(drawer).findByTestId('trip-resolve-result');
    expect(result).toHaveTextContent('F-RES-1 → capturado');
    expect(result).toHaveTextContent('F-RES-2 → cancelado');
    expect(within(drawer).queryByTestId('trip-resolve-open')).toBeNull();
  });

  it('MANUAL_PENDING_CANCEL: muestra el motivo con folios al rechazar el cierre manual', async () => {
    const user = userEvent.setup();
    const shipment = makeShipment({ id: 'ship-trip-23', orders: [makeOrder({ erpFolio: 'F-2023' })] });
    const summary = buildSummary({
      status: 'en_curso',
      startedAt: new Date().toISOString(),
      startSource: 'manual',
    });
    const detail = buildDetail(summary, [buildEntregaStop(0, shipment.id, 'F-2023')]);

    setupFetch({
      list: () => makeList([shipment]),
      trips: () => ({
        status: 200,
        body: { items: [summary], counts: { total: 1 }, nextCursor: null } satisfies TripListResponse,
      }),
      tripDetail: () => ({ status: 200, body: detail }),
      close: () => ({
        status: 409,
        body: {
          code: 'TRIP_HAS_PENDING_CANCELLATIONS',
          message:
            'El viaje tiene cancelaciones solicitadas pendientes (F-2023). Debes concluir primero cada solicitud desde el tablero antes de cerrar.',
        },
      }),
    });

    renderDispatch();
    await screen.findByTestId('dispatch-today-count');
    await user.click(screen.getByRole('tab', { name: /Viajes/ }));
    await user.click(await screen.findByTestId('trip-row-1'));
    const drawer = await screen.findByTestId('trip-detail-drawer');

    await user.click(within(drawer).getByTestId('trip-close-open'));
    const confirm = within(drawer).getByTestId('trip-close-confirm');
    await user.click(within(confirm).getByRole('button', { name: 'Cerrar viaje' }));

    const error = await within(drawer).findByRole('status');
    expect(error).toHaveTextContent('F-2023');
    expect(error).toHaveTextContent(/concluir primero/i);
  });

  it('excluye del veredicto con motivo obligatorio (E05-REQ-57)', async () => {
    const user = userEvent.setup();
    const shipment = makeShipment({ id: 'ship-trip-21', orders: [makeOrder({ erpFolio: 'F-2021' })] });
    const summary = buildSummary({ status: 'cerrado', closedAt: new Date().toISOString() });
    const detail = buildDetail(summary, [buildEntregaStop(0, shipment.id, 'F-2021')]);

    const calls = setupFetch({
      list: () => makeList([shipment]),
      trips: () => ({
        status: 200,
        body: { items: [summary], counts: { total: 1 }, nextCursor: null } satisfies TripListResponse,
      }),
      tripDetail: () => ({ status: 200, body: detail }),
      exclude: () => ({ status: 200, body: detail }),
    });

    renderDispatch();
    await screen.findByTestId('dispatch-today-count');
    await user.click(screen.getByRole('tab', { name: /Viajes/ }));
    await user.click(await screen.findByTestId('trip-row-1'));
    const drawer = await screen.findByTestId('trip-detail-drawer');

    await user.click(within(drawer).getByTestId('trip-exclude-open'));
    const band = within(drawer).getByTestId('trip-exclude-confirm');
    // Sin motivo el botón no deja enviar la decisión.
    expect(within(band).getByRole('button', { name: 'Excluir del veredicto' })).toBeDisabled();

    await user.type(within(drawer).getByTestId('trip-exclude-reason'), 'Equipo de prueba');
    await user.click(within(band).getByRole('button', { name: 'Excluir del veredicto' }));

    expect(
      calls.some(
        (call) =>
          call.method === 'POST' &&
          call.url.endsWith('/exclude') &&
          (call.body as { reason?: string }).reason === 'Equipo de prueba',
      ),
    ).toBe(true);
  });
  it('abre con Atender un viaje que no está en la página cargada', async () => {
    const user = userEvent.setup();
    const shipment = makeShipment({ id: 'ship-trip-8', orders: [makeOrder({ erpFolio: 'F-2008' })] });
    const summary = buildSummary({
      id: '01950000-0000-7000-e000-000000000099',
      tripNumber: 99,
    });
    const detail = buildDetail(summary, [buildEntregaStop(0, shipment.id, 'F-2008')]);

    setupFetch({
      list: () => makeList([shipment]),
      trips: () => ({
        status: 200,
        body: { items: [], counts: { total: 0 }, nextCursor: null } satisfies TripListResponse,
      }),
      tripDetail: () => ({ status: 200, body: detail }),
      board: () => ({
        status: 200,
        body: {
          pendingCancellations: [
            {
              id: '01950000-0000-7000-a000-000000000099',
              orderId: '01950000-0000-7000-c000-000000000001',
              noticeType: 'cancellation_requested',
              status: 'pending',
              erpFolioSnapshot: 'F-2008',
              customerNameSnapshot: 'Cliente F-2008',
              reason: 'El cliente canceló',
              createdBy: '01950000-0000-7000-8000-000000000001',
              createdAt: new Date().toISOString(),
              resolvedBy: null,
              resolvedAt: null,
              tripId: summary.id,
              tripNumber: summary.tripNumber,
            },
          ],
          notStarted: [],
          serverTime: new Date().toISOString(),
        } satisfies DispatchBoard,
      }),
    });

    renderDispatch();
    const strip = await screen.findByTestId('dispatch-board-strip');
    await user.click(within(strip).getByRole('button', { name: 'Atender' }));
    await screen.findByTestId('trip-row-99');
    const drawer = await screen.findByTestId('trip-detail-drawer');
    expect(within(drawer).getByTestId('trip-cancellation-band')).toBeInTheDocument();
  });

  it('distingue un fallo del tablero de «no hay avisos»', async () => {
    setupFetch({
      list: () => makeList([makeShipment({ id: 'ship-trip-9', orders: [makeOrder({ erpFolio: 'F-2009' })] })]),
      board: () => ({ status: 500, body: { code: 'INTERNAL_ERROR', message: 'boom' } }),
    });

    renderDispatch();
    const strip = await screen.findByTestId('dispatch-board-strip');
    expect(within(strip).getByText('No se pudieron leer los avisos del despacho.')).toBeInTheDocument();
    expect(within(strip).getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
  });});

describe('E05-S2 despacho por flujo, sin sondeo', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('refresca el tablero por eventos y no registra un temporizador de 30 s (E05-REQ-25)', async () => {
    installFakeEventSource();
    let boardCalls = 0;
    const shipment = makeShipment({
      id: 'ship-stream-1',
      orders: [makeOrder({ erpFolio: 'F-4001' })],
    });

    setupFetch({
      list: () => makeList([shipment]),
      board: () => {
        boardCalls += 1;
        return {
          status: 200,
          body: {
            pendingCancellations: [],
            notStarted: [],
            serverTime: new Date().toISOString(),
          },
        };
      },
    });

    const intervalSpy = vi.spyOn(globalThis, 'setInterval');
    renderDispatch();
    await screen.findByTestId('dispatch-board-strip');
    await waitFor(() => expect(boardCalls).toBeGreaterThanOrEqual(1));
    const initialCalls = boardCalls;

    const source = FakeEventSource.last();
    expect(source.url).toContain('/telemetry/stream');
    act(() => {
      source.emit('snapshot', {
        units: [],
        alerts: [],
        trips: [],
        serverTime: new Date().toISOString(),
        seq: 10,
      });
      source.emit('position', {
        unitId: '01950000-0000-7000-8000-0000000000a1',
        code: 'TEL-01',
        plate: null,
        position: {
          lat: 21.12,
          lng: -101.68,
          originTime: new Date().toISOString(),
          source: 'localizador',
          speedKmh: 20,
          headingDeg: 90,
          ignition: true,
          ageSeconds: 4,
          seq: 11,
        },
        reporting: {
          lastSeenAt: new Date().toISOString(),
          lastValidPointAt: new Date().toISOString(),
          lastSource: 'localizador',
          status: 'reportando',
        },
      });
    });

    // Un evento del flujo refresca el tablero sin esperar treinta segundos: el
    // refresco se coalesce en una ventana de 750 ms.
    await waitFor(() => expect(boardCalls).toBeGreaterThan(initialCalls));

    // Si el flujo se cae, la franja de avisos lo dice: el tablero visible puede
    // estar viejo y no puede quedarse en silencio.
    act(() => {
      source.emit('error', {});
    });
    const strip = screen.getByTestId('dispatch-board-strip');
    const notice = await within(strip).findByTestId('dispatch-stream-notice');
    expect(notice).toHaveTextContent('Reconectando flujo en vivo');

    const delays = intervalSpy.mock.calls.map((call) => Number(call[1]));
    expect(delays).not.toContain(30_000);
  });

  it('ofrece reintentar el flujo cuando quedó no disponible (E05-REQ-24)', async () => {
    installFakeEventSource();
    setupFetch({
      list: () => makeList([makeShipment({ id: 'ship-retry-1', orders: [makeOrder({ erpFolio: 'F-4030' })] })]),
    });

    renderDispatch();
    await screen.findByTestId('dispatch-board-strip');
    const source = await waitFor(() => FakeEventSource.last(), { timeout: 5000 });

    // El navegador cerró la conexión: sin acción, la pantalla no vuelve sola.
    act(() => {
      source.readyState = FakeEventSource.CLOSED;
      source.emit('error', {});
    });

    const strip = screen.getByTestId('dispatch-board-strip');
    const notice = await within(strip).findByTestId('dispatch-stream-notice', {}, { timeout: 5000 });
    expect(notice).toHaveTextContent('Flujo no disponible');

    const instances = FakeEventSource.instances.length;
    act(() => {
      within(notice).getByRole('button', { name: 'Reintentar flujo' }).click();
    });
    await waitFor(
      () => expect(FakeEventSource.instances.length).toBe(instances + 1),
      { timeout: 5000 },
    );
  });

  it('coalesce diez deltas en una sola recarga del tablero y de los viajes (E05-REQ-25)', async () => {
    installFakeEventSource();
    let boardCalls = 0;
    const shipment = makeShipment({
      id: 'ship-storm-1',
      orders: [makeOrder({ erpFolio: 'F-4010' })],
    });

    const calls = setupFetch({
      list: () => makeList([shipment]),
      board: () => {
        boardCalls += 1;
        return {
          status: 200,
          body: {
            pendingCancellations: [],
            notStarted: [],
            serverTime: new Date().toISOString(),
          },
        };
      },
    });

    const { unmount } = renderDispatch();
    await screen.findByTestId('dispatch-board-strip');
    await waitFor(() => expect(boardCalls).toBeGreaterThanOrEqual(1), { timeout: 5000 });
    const source = FakeEventSource.last();

    // El `snapshot` abre el flujo; su refresco se deja asentar antes de contar
    // para que la tormenta de deltas sea la única variable.
    act(() => {
      source.emit('snapshot', {
        units: [],
        alerts: [],
        trips: [],
        serverTime: new Date().toISOString(),
        seq: 10,
      });
    });
    await waitFor(() => expect(boardCalls).toBeGreaterThanOrEqual(2), { timeout: 5000 });
    await new Promise((resolve) => setTimeout(resolve, 800));

    const boards = boardCalls;
    const tripsLoaded = calls.filter((call) => call.url.includes('/dispatch/trips?')).length;

    // Diez deltas en tareas separadas dentro de la misma ventana de 750 ms: dos
    // pueden fusionarse por `act`, pero nunca llegar todos en el mismo render.
    for (let seq = 11; seq <= 20; seq += 1) {
      await act(async () => {
        source.emit('position', {
          unitId: '01950000-0000-7000-8000-0000000000a1',
          code: 'TEL-01',
          plate: null,
          position: {
            lat: 21.12,
            lng: -101.68,
            originTime: new Date().toISOString(),
            source: 'localizador',
            speedKmh: 20,
            headingDeg: 90,
            ignition: true,
            ageSeconds: 4,
            seq,
          },
          reporting: {
            lastSeenAt: new Date().toISOString(),
            lastValidPointAt: new Date().toISOString(),
            lastSource: 'localizador',
            status: 'reportando',
          },
        });
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    }

    await waitFor(() => expect(boardCalls).toBeGreaterThan(boards), { timeout: 5000 });
    // La ventana ya cerró: ninguno de los diez deltas dejó otro refresco
    // pendiente.
    await new Promise((resolve) => setTimeout(resolve, 400));

    expect(boardCalls - boards).toBe(1);
    expect(
      calls.filter((call) => call.url.includes('/dispatch/trips?')).length - tripsLoaded,
    ).toBe(1);

    // Un temporizador pendiente al desmontar no puede disparar una recarga:
    // se emite un delta y el desmontaje limpia la ventana en curso.
    act(() => {
      source.emit('position', {
        unitId: '01950000-0000-7000-8000-0000000000a1',
        code: 'TEL-01',
        plate: null,
        position: {
          lat: 21.13,
          lng: -101.69,
          originTime: new Date().toISOString(),
          source: 'localizador',
          speedKmh: 20,
          headingDeg: 90,
          ignition: true,
          ageSeconds: 1,
          seq: 21,
        },
        reporting: {
          lastSeenAt: new Date().toISOString(),
          lastValidPointAt: new Date().toISOString(),
          lastSource: 'localizador',
          status: 'reportando',
        },
      });
    });
    const beforeUnmount = boardCalls;
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 900));
    expect(boardCalls).toBe(beforeUnmount);
  });

  it('refresca el tablero al recuperar el foco, aunque el flujo no emita (E05-REQ-25)', async () => {
    installFakeEventSource();
    let boardCalls = 0;
    const shipment = makeShipment({
      id: 'ship-focus-1',
      orders: [makeOrder({ erpFolio: 'F-4020' })],
    });

    setupFetch({
      list: () => makeList([shipment]),
      board: () => {
        boardCalls += 1;
        return {
          status: 200,
          body: {
            pendingCancellations: [],
            notStarted: [],
            serverTime: new Date().toISOString(),
          },
        };
      },
    });

    renderDispatch();
    await screen.findByTestId('dispatch-board-strip');
    await waitFor(() => expect(boardCalls).toBeGreaterThanOrEqual(1), { timeout: 5000 });
    const before = boardCalls;

    // El contrato del flujo no tiene los avisos de E02: una cancelación
    // solicitada solo se ve al volver el foco.
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });

    await waitFor(() => expect(boardCalls).toBeGreaterThan(before), { timeout: 5000 });
  });
});
