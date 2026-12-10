import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { getTodayInTimezone, type Role } from '@geokontrol/core';
import type {
  DispatchShipment,
  DispatchShipmentRouteResponse,
  ListDispatchShipmentsResponse,
  ShipmentOrderRef,
} from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { DispatchPage } from '../src/pages/DispatchPage.js';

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
}

function setupFetch(options: FetchOptions) {
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  const role = options.role ?? 'supervisor';

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({
      url,
      method,
      body: init?.body ? JSON.parse(String(init.body)) : null,
    });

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

    if (url.includes('/dispatch/shipments/') && url.endsWith('/route')) {
      const shipmentId = url.split('/dispatch/shipments/')[1]!.split('/')[0]!;
      return jsonResponse((options.route ?? routeResponse)(shipmentId));
    }

    if (url.includes('/dispatch/shipments/') && url.endsWith('/merge')) {
      const shipmentId = url.split('/dispatch/shipments/')[1]!.split('/')[0]!;
      const body = init?.body ? (JSON.parse(String(init.body)) as { targetShipmentId: string }) : null;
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

  return calls;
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
