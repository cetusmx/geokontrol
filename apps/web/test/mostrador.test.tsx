import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderMostrador() {
  window.history.pushState({}, '', '/mostrador');
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={['/mostrador']}>
        <AppRoutes />
      </MemoryRouter>
    </AuthProvider>,
  );
}

const VENDOR_USER = {
  id: '01950000-0000-7000-8000-000000000001',
  username: 'c.mendoza',
  fullName: 'Carla Mendoza',
  role: 'vendedor',
  mustChangePassword: false,
};

describe('MostradorPage E01-S2 flows', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('shows danger banner and disables actions when distribution center is not configured', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).endsWith('/auth/me')) {
        return jsonResponse({
          user: VENDOR_USER,
          companyConfigured: false,
          distributionCenter: null,
        });
      }
      return jsonResponse({}, 404);
    });

    renderMostrador();
    await screen.findByText('Mostrador de ventas');

    const formPanel = screen.getByRole('region', { name: 'Capturar pedido' });
    const mapPanel = screen.getByRole('region', { name: 'Mapa de pin verificado' });
    expect(formPanel.className).toContain('lg:overflow-y-auto');
    expect(formPanel.className).toContain('gk-scrollbar-hidden');
    expect(mapPanel.className).toContain('lg:h-full');
    expect(formPanel.closest('main')?.className).toContain('lg:overflow-hidden');
    expect(formPanel.closest('main')?.parentElement?.className).toContain('lg:h-[100dvh]');
    expect(screen.getByText(/Centro de distribución sin configurar/i)).toBeInTheDocument();
    expect(screen.getByText('Centro: Sin configurar')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Validar pin' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Guardar pedido' })).toBeDisabled();

    const mapSvg = screen.getByTestId('mostrador-fallback-map');
    expect(mapSvg.querySelector('#svg-route')).toBeNull();
  });

  it('validates pin, enforces INV-12 pin move invalidation, handles OSRM error states, preserves validationId on 400, and saves order', async () => {
    let validateCalls = 0;
    let createCalls = 0;
    let resolveCreate!: (res: Response) => void;
    let outcomeMode: 'ok' | 'ooc' | 'down' = 'ok';

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) {
        return jsonResponse({
          user: VENDOR_USER,
          companyConfigured: true,
          distributionCenter: { lat: 21.10421, lng: -101.62184 },
        });
      }
      if (url.includes('/customers/search')) {
        return jsonResponse({ items: [] });
      }
      if (url.endsWith('/orders/validate-pin') && init?.method === 'POST') {
        validateCalls += 1;
        if (outcomeMode === 'ooc') {
          return jsonResponse({
            validationId: '01950000-0000-7000-8000-000000000101',
            outcome: 'fuera_de_cobertura',
            etaSeconds: null,
            distanceMeters: null,
            snapDistanceMeters: null,
            distCenterLat: 21.10421,
            distCenterLng: -101.62184,
            validatedAt: '2026-12-08T01:00:00.000Z',
          });
        }
        if (outcomeMode === 'down') {
          return jsonResponse({
            validationId: '01950000-0000-7000-8000-000000000102',
            outcome: 'ruteo_no_disponible',
            etaSeconds: null,
            distanceMeters: null,
            snapDistanceMeters: null,
            distCenterLat: 21.10421,
            distCenterLng: -101.62184,
            validatedAt: '2026-12-08T01:00:00.000Z',
          });
        }
        return jsonResponse({
          validationId: `01950000-0000-7000-8000-00000000020${validateCalls}`,
          outcome: 'ruta_disponible',
          etaSeconds: 2280,
          distanceMeters: 24600,
          snapDistanceMeters: 45,
          distCenterLat: 21.10421,
          distCenterLng: -101.62184,
          validatedAt: '2026-12-08T01:00:00.000Z',
        });
      }
      if (url.endsWith('/orders') && init?.method === 'POST') {
        createCalls += 1;
        const body = JSON.parse(String(init.body ?? '{}')) as {
          contactPhone: string;
          validationId: string;
        };
        if (createCalls === 1) {
          return jsonResponse(
            {
              code: 'VALIDATION_ERROR',
              message: 'Datos de entrada inválidos.',
              fields: {
                contactPhone: ['El teléfono debe contener dígitos.'],
                notes: ['Las observaciones exceden el máximo permitido.'],
              },
            },
            400,
          );
        }
        return new Promise<Response>((resolve) => {
          resolveCreate = resolve;
          expect(body.validationId).toBe('01950000-0000-7000-8000-000000000204');
        });
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderMostrador();

    await screen.findByText('Mostrador de ventas');

    const formPanel = screen.getByRole('region', { name: 'Capturar pedido' });
    const mapPanel = screen.getByRole('region', { name: 'Mapa de pin verificado' });
    expect(formPanel.className).toContain('lg:overflow-y-auto');
    expect(formPanel.className).toContain('gk-scrollbar-hidden');
    expect(mapPanel.className).toContain('lg:h-full');
    expect(formPanel.closest('main')?.className).toContain('lg:overflow-hidden');
    expect(formPanel.closest('main')?.parentElement?.className).toContain('lg:h-[100dvh]');
    const mapSvg = screen.getByTestId('mostrador-fallback-map');
    vi.spyOn(mapSvg, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 800,
      height: 620,
      right: 800,
      bottom: 620,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // No pin placed yet
    expect(screen.getByRole('button', { name: 'Validar pin' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Guardar pedido' })).toBeDisabled();

    // Place pin on SVG map
    fireEvent.click(mapSvg, { clientX: 500, clientY: 200 });
    expect(screen.getByRole('button', { name: 'Validar pin' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Guardar pedido' })).toBeDisabled();
    expect(screen.getByTestId('pin-result-card')).toHaveAttribute('data-state', 'pending');

    // Out of coverage keeps Guardar disabled
    outcomeMode = 'ooc';
    await user.click(screen.getByRole('button', { name: 'Validar pin' }));
    await waitFor(() => {
      expect(screen.getByTestId('pin-result-card')).toHaveAttribute('data-state', 'fuera_de_cobertura');
    });
    expect(screen.getByRole('button', { name: 'Guardar pedido' })).toBeDisabled();

    // Routing unavailable keeps Guardar disabled
    outcomeMode = 'down';
    await user.click(screen.getByRole('button', { name: 'Validar pin' }));
    await waitFor(() => {
      expect(screen.getByTestId('pin-result-card')).toHaveAttribute('data-state', 'ruteo_no_disponible');
    });
    expect(screen.getByRole('button', { name: 'Guardar pedido' })).toBeDisabled();

    // Valid route enables Guardar
    outcomeMode = 'ok';
    await user.click(screen.getByRole('button', { name: 'Validar pin' }));
    await waitFor(() => {
      expect(screen.getByTestId('pin-result-card')).toHaveAttribute('data-state', 'ruta_disponible');
    });
    expect(screen.getByTestId('pin-result-card')).toHaveTextContent('38 min (24.6 km)');
    expect(screen.getByRole('button', { name: 'Guardar pedido' })).toBeEnabled();

    // Moving pin invalidates validationId (INV-12)
    fireEvent.click(mapSvg, { clientX: 550, clientY: 250 });
    expect(screen.getByTestId('pin-result-card')).toHaveAttribute('data-state', 'pending');
    expect(screen.getByRole('button', { name: 'Guardar pedido' })).toBeDisabled();

    // Re-validate pin (4th call -> validationId ...204)
    await user.click(screen.getByRole('button', { name: 'Validar pin' }));
    await waitFor(() => {
      expect(screen.getByTestId('pin-result-card')).toHaveAttribute('data-state', 'ruta_disponible');
    });

    // Fill 7 fields with invalid phone first
    await user.type(screen.getByLabelText('Folio ERP *'), 'REM-4821');
    await user.type(screen.getByLabelText('Cliente *'), 'Constructora del Bajío');
    await user.type(screen.getByLabelText('Domicilio de entrega *'), 'Blvd. López Mateos 1420');
    await user.type(screen.getByLabelText('Teléfono *'), 'sin-numero');
    await user.type(screen.getByLabelText('Horarios de entrega *'), '08:00 a 14:00');
    await user.type(screen.getByLabelText(/Observaciones/i), 'Portón lateral');

    await user.click(screen.getByRole('button', { name: 'Guardar pedido' }));
    await screen.findByRole('alert');
    expect(screen.getByRole('alert')).toHaveTextContent(/El teléfono debe contener dígitos/i);
    expect(screen.getByText('Las observaciones exceden el máximo permitido.')).toBeInTheDocument();
    expect(document.querySelector('form')?.contains(screen.getByRole('alert'))).toBe(true);

    // CRITICAL: validationId and form values are preserved after 400!
    expect(screen.getByTestId('pin-result-card')).toHaveAttribute('data-state', 'ruta_disponible');
    expect((screen.getByLabelText('Folio ERP *') as HTMLInputElement).value).toBe('REM-4821');
    expect(validateCalls).toBe(4);

    // Fix phone and submit -> verifies button disabled during in-flight request (blocks double submit)
    const phoneInput = screen.getByLabelText('Teléfono *');
    await user.clear(phoneInput);
    await user.type(phoneInput, '477 812 3490');
    await user.click(screen.getByRole('button', { name: 'Guardar pedido' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Guardando...' })).toBeDisabled();
    });
    expect(validateCalls).toBe(4);
    expect(createCalls).toBe(2);

    resolveCreate(
      jsonResponse(
        {
          order: {
            id: '01950000-0000-7000-8000-000000000301',
            erpFolio: 'REM-4821',
            probableDeliveryDate: '2026-12-08',
            customerId: '01950000-0000-7000-8000-000000000302',
            customerNameSnapshot: 'Constructora del Bajío',
            deliveryPointId: '01950000-0000-7000-8000-000000000303',
            deliveryAddressSnapshot: 'Blvd. López Mateos 1420',
            deliveryLat: 21.11,
            deliveryLng: -101.6,
            contactPhone: '477 812 3490',
            deliveryWindowText: '08:00 a 14:00',
            notes: 'Portón lateral',
            distCenterLat: 21.10421,
            distCenterLng: -101.62184,
            initialEtaSeconds: 2280,
            initialDistanceMeters: 24600,
            osrmSnapDistanceMeters: 45,
            osrmValidationId: '01950000-0000-7000-8000-000000000204',
            jointDeliveryGroupId: null,
            status: 'capturado',
            createdBy: VENDOR_USER.id,
            createdAt: '2026-12-08T01:05:00.000Z',
            updatedBy: VENDOR_USER.id,
            updatedAt: '2026-12-08T01:05:00.000Z',
            cancelledBy: null,
            cancelledAt: null,
          },
        },
        201,
      ),
    );

    await screen.findByText(/guardado en estado/i);
    expect((screen.getByLabelText('Folio ERP *') as HTMLInputElement).value).toBe('');
    expect(screen.getByTestId('pin-result-card')).toHaveAttribute('data-state', 'pending');
  });

  it('locks pin moves during in-flight validation and clears prior validation if re-validation throws', async () => {
    let valCount = 0;
    let resolveSecond!: (res: Response) => void;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) {
        return jsonResponse({
          user: VENDOR_USER,
          companyConfigured: true,
          distributionCenter: { lat: 21.10421, lng: -101.62184 },
        });
      }
      if (url.includes('/customers/search')) {
        return jsonResponse({ items: [] });
      }
      if (url.endsWith('/orders/validate-pin') && init?.method === 'POST') {
        valCount += 1;
        if (valCount === 1) {
          return jsonResponse({
            validationId: '01950000-0000-7000-8000-000000000401',
            outcome: 'ruta_disponible',
            etaSeconds: 1800,
            distanceMeters: 15000,
            snapDistanceMeters: 20,
            distCenterLat: 21.10421,
            distCenterLng: -101.62184,
            validatedAt: '2026-12-08T01:00:00.000Z',
            routeGeometry: [
              { lat: 21.10421, lng: -101.62184 },
              { lat: 21.12, lng: -101.65 },
              { lat: 21.135, lng: -101.67 },
            ],
          });
        }
        return new Promise<Response>((resolve) => {
          resolveSecond = resolve;
        });
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderMostrador();

    await screen.findByText('Mostrador de ventas');

    const formPanel = screen.getByRole('region', { name: 'Capturar pedido' });
    const mapPanel = screen.getByRole('region', { name: 'Mapa de pin verificado' });
    expect(formPanel.className).toContain('lg:overflow-y-auto');
    expect(formPanel.className).toContain('gk-scrollbar-hidden');
    expect(mapPanel.className).toContain('lg:h-full');
    expect(formPanel.closest('main')?.className).toContain('lg:overflow-hidden');
    expect(formPanel.closest('main')?.parentElement?.className).toContain('lg:h-[100dvh]');
    const mapSvg = screen.getByTestId('mostrador-fallback-map');
    vi.spyOn(mapSvg, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 800,
      height: 620,
      right: 800,
      bottom: 620,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // Place pin and get initial ruta_disponible
    fireEvent.click(mapSvg, { clientX: 500, clientY: 200 });
    await user.click(screen.getByRole('button', { name: 'Validar pin' }));
    await waitFor(() => {
      expect(screen.getByTestId('pin-result-card')).toHaveAttribute('data-state', 'ruta_disponible');
    });
    expect(screen.getByTestId('route-preview-polyline')).toBeInTheDocument();
    expect(screen.getByTestId('route-preview-legend')).toBeInTheDocument();
    const coordsBefore = screen.getByTestId('pin-result-card').textContent;
    expect(screen.getByRole('button', { name: 'Guardar pedido' })).toBeEnabled();

    // Re-click Validar pin: prior validation clears immediately and map clicks are locked while in flight
    await user.click(screen.getByRole('button', { name: 'Validar pin' }));
    await waitFor(() => {
      expect(screen.getByTestId('pin-result-card')).toHaveAttribute('data-state', 'validating');
    });
    expect(screen.getByRole('button', { name: 'Guardar pedido' })).toBeDisabled();

    // Clicking map while validating must NOT change coordinates
    fireEvent.click(mapSvg, { clientX: 200, clientY: 500 });

    // Second validate-pin fails (500) -> old ruta_disponible stays cleared, Guardar remains disabled
    resolveSecond(jsonResponse({ code: 'INTERNAL_ERROR', message: 'Fallo temporal' }, 500));
    await waitFor(() => {
      expect(screen.getByTestId('pin-result-card')).toHaveAttribute('data-state', 'pending');
    });
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar pedido' })).toBeDisabled();
    expect(coordsBefore).toContain('21.');
    expect(screen.getByTestId('pin-result-card')).toHaveTextContent(
      coordsBefore!.match(/-?\d+\.\d+,\s*-?\d+\.\d+/)![0],
    );
  });
});

describe('MostradorPage Google Places configuration (mx, ±100 km)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it('configures PlaceAutocompleteElement with includedRegionCodes=[mx], ±100km LatLngBounds, and resets validationId on gmp-select', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-maps-key');

    const capturedAutocompleteOpts: Array<{
      includedRegionCodes?: string[];
      locationBias?: unknown;
    }> = [];
    let createdElement: HTMLDivElement | null = null;

    class MockLatLngBounds {
      readonly sw: { lat: number; lng: number };
      readonly ne: { lat: number; lng: number };
      constructor(sw: { lat: number; lng: number }, ne: { lat: number; lng: number }) {
        this.sw = sw;
        this.ne = ne;
      }
    }

    class MockPlaceAutocompleteElement extends HTMLElement {
      constructor(opts?: { includedRegionCodes?: string[]; locationBias?: unknown }) {
        super();
        if (opts) capturedAutocompleteOpts.push(opts);
        createdElement = this as unknown as HTMLDivElement;
      }
    }
    if (!customElements.get('mock-place-autocomplete')) {
      customElements.define('mock-place-autocomplete', MockPlaceAutocompleteElement);
    }

    let triggerApiError: ((err: unknown) => void) | undefined;
    vi.doMock('@vis.gl/react-google-maps', () => ({
      APIProvider: ({
        children,
        onError,
      }: {
        children: React.ReactNode;
        onError?: (err: unknown) => void;
      }) => {
        triggerApiError = onError;
        return <div data-testid="mock-api-provider">{children}</div>;
      },
      Map: ({ children }: { children: React.ReactNode }) => (
        <div data-testid="mock-google-map">{children}</div>
      ),
      AdvancedMarker: ({ position }: { position: { lat: number; lng: number } }) => (
        <div data-testid="mock-marker" data-lat={position.lat} data-lng={position.lng} />
      ),
      useMap: () => null,
      useMapsLibrary: (name: string) => {
        if (name === 'core') return { LatLngBounds: MockLatLngBounds };
        if (name === 'places') return { PlaceAutocompleteElement: MockPlaceAutocompleteElement };
        return null;
      },
    }));

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) {
        return jsonResponse({
          user: VENDOR_USER,
          companyConfigured: true,
          distributionCenter: { lat: 21.10421, lng: -101.62184 },
        });
      }
      if (url.includes('/customers/search')) {
        return jsonResponse({ items: [] });
      }
      return jsonResponse({}, 404);
    });

    const { AuthProvider: FreshAuthProvider } = await import('../src/auth/AuthContext.js');
    const { AppRoutes: FreshAppRoutes } = await import('../src/App.js');

    window.history.pushState({}, '', '/mostrador');
    render(
      <FreshAuthProvider>
        <MemoryRouter initialEntries={['/mostrador']}>
          <FreshAppRoutes />
        </MemoryRouter>
      </FreshAuthProvider>,
    );

    await screen.findByTestId('places-autocomplete-host');
    await waitFor(() => {
      expect(capturedAutocompleteOpts).toHaveLength(1);
    });
    const opts = capturedAutocompleteOpts[0]!;
    expect(opts.includedRegionCodes).toEqual(['mx']);
    expect(opts.locationBias).toBeInstanceOf(MockLatLngBounds);
    const bounds = opts.locationBias as MockLatLngBounds;
    expect(bounds.ne.lat - 21.10421).toBeCloseTo(100 / 111.32, 3);
    expect(21.10421 - bounds.sw.lat).toBeCloseTo(100 / 111.32, 3);

    // Fire gmp-select -> centers pin without enabling Guardar pedido
    const selectEvent = new Event('gmp-select') as Event & {
      placePrediction?: unknown;
    };
    selectEvent.placePrediction = {
      toPlace: () => ({
        fetchFields: async () => ({
          place: {
            location: { lat: () => 21.15, lng: () => -101.65 },
            formattedAddress: 'Av. Insurgentes 500, León, Gto.',
          },
        }),
      }),
    };

    await act(async () => {
      createdElement!.dispatchEvent(selectEvent);
    });

    await waitFor(() => {
      expect(screen.getByTestId('pin-result-card')).toHaveTextContent('21.150000, -101.650000');
    });
    expect((screen.getByLabelText('Domicilio de entrega *') as HTMLInputElement).value).toBe(
      'Av. Insurgentes 500, León, Gto.',
    );
    expect(screen.getByRole('button', { name: 'Validar pin' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Guardar pedido' })).toBeDisabled();

    // Async APIProvider onError falls back to MostradorFallbackMap
    await act(async () => {
      triggerApiError?.(new Error('Google Maps script failed'));
    });
    expect(await screen.findByTestId('mostrador-fallback-map')).toBeInTheDocument();

    vi.doUnmock('@vis.gl/react-google-maps');
  });
});

describe('MostradorPage E01-S3 autocomplete, saved pins, and joint delivery', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  const CUSTOMER_ITEM = {
    id: '01950000-0000-7000-8000-000000001001',
    name: 'Constructora del Bajío S.A.',
    phone: '477 812 3490',
    deliveryPoints: [
      {
        id: '01950000-0000-7000-8000-000000002001',
        customerId: '01950000-0000-7000-8000-000000001001',
        addressText: 'Obra Blvd. López Mateos 1420',
        referencesText: 'Portón azul frente a Pemex',
        lat: 21.1167,
        lng: -101.6833,
        lastVerifiedAt: '2026-12-08T01:00:00.000Z',
        updatedAt: '2026-12-08T01:00:00.000Z',
      },
      {
        id: '01950000-0000-7000-8000-000000002002',
        customerId: '01950000-0000-7000-8000-000000001001',
        addressText: 'Bodega Parque Industrial Sur #88',
        referencesText: 'Nave 4 junto al Oxxo',
        lat: 21.09,
        lng: -101.64,
        lastVerifiedAt: '2026-12-05T01:00:00.000Z',
        updatedAt: '2026-12-05T01:00:00.000Z',
      },
    ],
    activeTodayOrders: [
      {
        id: '01950000-0000-7000-8000-000000003001',
        erpFolio: 'REM-4809',
        deliveryPointId: '01950000-0000-7000-8000-000000002001',
        deliveryAddressSnapshot: 'Obra Blvd. López Mateos 1420',
        status: 'capturado' as const,
        jointDeliveryGroupId: null,
        createdAt: '2026-12-08T15:42:00.000Z',
      },
      {
        id: '01950000-0000-7000-8000-000000003002',
        erpFolio: 'REM-4812',
        deliveryPointId: '01950000-0000-7000-8000-000000002002',
        deliveryAddressSnapshot: 'Bodega Parque Industrial Sur #88',
        status: 'asignado' as const,
        jointDeliveryGroupId: null,
        createdAt: '2026-12-08T16:10:00.000Z',
      },
    ],
  };

  it('cancels stale search requests without setting formError, fills phone only when empty, and clears identity on manual name edit', async () => {
    const searchUrls: string[] = [];
    const abortedSignals: boolean[] = [];
    let resolveFirst!: (res: Response) => void;
    let callNum = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) {
        return jsonResponse({
          user: VENDOR_USER,
          companyConfigured: true,
          distributionCenter: { lat: 21.10421, lng: -101.62184 },
        });
      }
      if (url.includes('/customers/search')) {
        callNum += 1;
        searchUrls.push(url);
        const idx = abortedSignals.length;
        abortedSignals.push(false);
        init?.signal?.addEventListener('abort', () => {
          abortedSignals[idx] = true;
        });

        if (callNum === 1) {
          return new Promise<Response>((resolve) => {
            resolveFirst = resolve;
          });
        }
        if (callNum === 2) {
          // Transient 500 error must NOT render formError
          return jsonResponse({ code: 'INTERNAL_ERROR', message: 'Fallo búsqueda' }, 500);
        }
        return jsonResponse({ items: [CUSTOMER_ITEM] });
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderMostrador();
    await screen.findByText('Mostrador de ventas');

    const formPanel = screen.getByRole('region', { name: 'Capturar pedido' });
    const mapPanel = screen.getByRole('region', { name: 'Mapa de pin verificado' });
    expect(formPanel.className).toContain('lg:overflow-y-auto');
    expect(formPanel.className).toContain('gk-scrollbar-hidden');
    expect(mapPanel.className).toContain('lg:h-full');
    expect(formPanel.closest('main')?.className).toContain('lg:overflow-hidden');
    expect(formPanel.closest('main')?.parentElement?.className).toContain('lg:h-[100dvh]');

    const customerInput = screen.getByLabelText('Cliente *') as HTMLInputElement;

    // < 2 trimmed chars must NOT query backend
    await user.type(customerInput, ' B ');
    expect(searchUrls).toHaveLength(0);

    // Clear and type 'Ba' -> triggers call 1 (pending)
    await user.clear(customerInput);
    await user.type(customerInput, 'Ba');
    expect(searchUrls).toHaveLength(1);

    // Type 'j' -> 'Baj' -> aborts call 1, triggers call 2 (returns 500)
    await user.type(customerInput, 'j');
    expect(abortedSignals[0]).toBe(true);
    await waitFor(() => {
      expect(searchUrls).toHaveLength(2);
    });
    expect(screen.queryByRole('alert')).toBeNull();

    // Resolve stale call 1 after call 2 -> must be ignored
    await act(async () => {
      resolveFirst(jsonResponse({ items: [{ ...CUSTOMER_ITEM, name: 'Stale Result' }] }));
    });
    expect(screen.queryByText('Stale Result')).toBeNull();

    // Type 'i' -> 'Baji' -> call 3 returns CUSTOMER_ITEM
    await user.type(customerInput, 'i');
    const option = await screen.findByRole('option', { name: /Constructora del Bajío S\.A\./i });
    await user.click(option);

    // Phone was empty -> auto-filled
    const phoneInput = screen.getByLabelText('Teléfono *') as HTMLInputElement;
    expect(phoneInput.value).toBe('477 812 3490');
    expect(screen.getByTestId('saved-pins-list')).toBeInTheDocument();
    expect(screen.getByTestId('joint-delivery-banner')).toBeInTheDocument();

    // Manual edit of customerName clears customer identity & auto-filled phone
    await user.type(customerInput, ' X');
    expect(phoneInput.value).toBe('');
    expect(screen.queryByTestId('saved-pins-list')).toBeNull();
    expect(screen.queryByTestId('joint-delivery-banner')).toBeNull();

    // Pre-typed phone is preserved when selecting a customer
    await user.type(phoneInput, '477 000 1111');
    await user.clear(customerInput);
    await user.type(customerInput, 'Baji');
    const option2 = await screen.findByRole('option', { name: /Constructora del Bajío S\.A\./i });
    await user.click(option2);
    expect(phoneInput.value).toBe('477 000 1111');
  });

  it('supports pin-chip selection, pin adjustment preserving deliveryPointId, joint delivery linking/blocking, Nuevo domicilio, and reset on 201', async () => {
    const submittedBodies: Array<Record<string, unknown>> = [];
    let valCount = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) {
        return jsonResponse({
          user: VENDOR_USER,
          companyConfigured: true,
          distributionCenter: { lat: 21.10421, lng: -101.62184 },
        });
      }
      if (url.includes('/customers/search')) {
        return jsonResponse({ items: [CUSTOMER_ITEM] });
      }
      if (url.endsWith('/orders/validate-pin') && init?.method === 'POST') {
        valCount += 1;
        return jsonResponse({
          validationId: `01950000-0000-7000-8000-00000000500${valCount}`,
          outcome: 'ruta_disponible',
          etaSeconds: 2280,
          distanceMeters: 24600,
          snapDistanceMeters: 30,
          distCenterLat: 21.10421,
          distCenterLng: -101.62184,
          validatedAt: '2026-12-08T16:00:00.000Z',
        });
      }
      if (url.endsWith('/orders') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
        submittedBodies.push(body);
        return jsonResponse(
          {
            order: {
              id: `01950000-0000-7000-8000-00000000600${submittedBodies.length}`,
              erpFolio: body.erpFolio,
              probableDeliveryDate: body.probableDeliveryDate,
              customerId: CUSTOMER_ITEM.id,
              customerNameSnapshot: body.customerName,
              deliveryPointId: body.deliveryPointId ?? CUSTOMER_ITEM.deliveryPoints[0]!.id,
              deliveryAddressSnapshot: body.deliveryAddressText,
              deliveryLat: body.lat,
              deliveryLng: body.lng,
              contactPhone: body.contactPhone,
              deliveryWindowText: body.deliveryWindowText,
              notes: body.notes ?? null,
              distCenterLat: 21.10421,
              distCenterLng: -101.62184,
              initialEtaSeconds: 2280,
              initialDistanceMeters: 24600,
              osrmSnapDistanceMeters: 30,
              osrmValidationId: body.validationId,
              jointDeliveryGroupId: body.jointDeliveryWithOrderId
                ? '01950000-0000-7000-8000-000000007001'
                : null,
              status: 'capturado',
              createdBy: VENDOR_USER.id,
              createdAt: '2026-12-08T16:05:00.000Z',
              updatedBy: VENDOR_USER.id,
              updatedAt: '2026-12-08T16:05:00.000Z',
              cancelledBy: null,
              cancelledAt: null,
            },
          },
          201,
        );
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderMostrador();
    await screen.findByText('Mostrador de ventas');

    const formPanel = screen.getByRole('region', { name: 'Capturar pedido' });
    const mapPanel = screen.getByRole('region', { name: 'Mapa de pin verificado' });
    expect(formPanel.className).toContain('lg:overflow-y-auto');
    expect(formPanel.className).toContain('gk-scrollbar-hidden');
    expect(mapPanel.className).toContain('lg:h-full');
    expect(formPanel.closest('main')?.className).toContain('lg:overflow-hidden');
    expect(formPanel.closest('main')?.parentElement?.className).toContain('lg:h-[100dvh]');

    const mapSvg = screen.getByTestId('mostrador-fallback-map');
    vi.spyOn(mapSvg, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 800,
      height: 620,
      right: 800,
      bottom: 620,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    await user.type(screen.getByLabelText('Folio ERP *'), 'REM-4821');
    await user.type(screen.getByLabelText('Cliente *'), 'Bajio');
    await user.click(await screen.findByRole('option', { name: /Constructora del Bajío S\.A\./i }));

    // Before picking a pin-chip, joint link button is disabled
    const linkBtn = screen.getByRole('button', { name: 'Vincular entrega conjunta' });
    expect(linkBtn).toBeDisabled();

    // Pick chip 1 (matches REM-4809) -> centers pin, fills address & references, Guardar remains disabled until Validar pin
    await user.click(screen.getByRole('button', { name: /Obra Blvd\. López Mateos 1420/i }));
    expect((screen.getByLabelText('Domicilio de entrega *') as HTMLInputElement).value).toBe(
      'Obra Blvd. López Mateos 1420',
    );
    expect((screen.getByLabelText(/Referencias/i) as HTMLInputElement).value).toBe(
      'Portón azul frente a Pemex',
    );
    expect(screen.getByTestId('pin-result-card')).toHaveTextContent('21.116700, -101.683300');
    expect(screen.getByRole('button', { name: 'Guardar pedido' })).toBeDisabled();
    expect(linkBtn).toBeEnabled();

    // Link joint delivery with REM-4809
    await user.click(linkBtn);
    expect(screen.getByTestId('joint-linked-note')).toHaveTextContent('REM-4809');

    // Switch to chip 2 (different deliveryPointId from REM-4809) -> fills chip 2 references, clears link, disables button, shows separation note
    await user.click(screen.getByRole('button', { name: /Bodega Parque Industrial Sur #88/i }));
    expect((screen.getByLabelText(/Referencias/i) as HTMLInputElement).value).toBe(
      'Nave 4 junto al Oxxo',
    );
    expect(linkBtn).toBeDisabled();
    expect(screen.getByTestId('joint-separated-note')).toBeInTheDocument();

    // Switching selector to REM-4812 (which matches chip 2) re-enables linking
    await user.selectOptions(
      screen.getByLabelText('Pedido elegible de hoy'),
      '01950000-0000-7000-8000-000000003002',
    );
    expect(linkBtn).toBeEnabled();
    await user.click(linkBtn);
    expect(screen.getByTestId('joint-linked-note')).toHaveTextContent('REM-4812');

    // Move pin on map -> keeps deliveryPointId and joint link, requires Validar pin
    fireEvent.click(mapSvg, { clientX: 520, clientY: 240 });
    expect(screen.getByTestId('pin-result-card')).toHaveAttribute('data-state', 'pending');
    expect(screen.getByRole('button', { name: 'Guardar pedido' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Validar pin' }));
    await waitFor(() => {
      expect(screen.getByTestId('pin-result-card')).toHaveAttribute('data-state', 'ruta_disponible');
    });

    await user.type(screen.getByLabelText('Horarios de entrega *'), '08:00 a 14:00');
    await user.click(screen.getByRole('button', { name: 'Guardar pedido' }));

    await screen.findByText(/guardado en estado/i);
    expect(submittedBodies[0]).toMatchObject({
      customerId: CUSTOMER_ITEM.id,
      deliveryPointId: '01950000-0000-7000-8000-000000002002',
      deliveryReferencesText: 'Nave 4 junto al Oxxo',
      jointDeliveryWithOrderId: '01950000-0000-7000-8000-000000003002',
    });

    // Form & S3 state reset cleanly after 201
    expect((screen.getByLabelText(/Referencias/i) as HTMLInputElement).value).toBe('');
    expect(screen.queryByTestId('saved-pins-list')).toBeNull();
    expect(screen.queryByTestId('joint-delivery-banner')).toBeNull();

    // Second submission using "Nuevo domicilio" drops deliveryPointId and clears auto-filled references
    await user.type(screen.getByLabelText('Folio ERP *'), 'REM-4822');
    await user.type(screen.getByLabelText('Cliente *'), 'Bajio');
    await user.click(await screen.findByRole('option', { name: /Constructora del Bajío S\.A\./i }));
    await user.click(screen.getByRole('button', { name: /Obra Blvd\. López Mateos 1420/i }));
    await user.click(screen.getByRole('button', { name: 'Nuevo domicilio' }));

    expect((screen.getByLabelText(/Referencias/i) as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('button', { name: 'Vincular entrega conjunta' })).toBeDisabled();
    await user.type(screen.getByLabelText('Domicilio de entrega *'), 'Calle Nueva 45');
    await user.type(screen.getByLabelText(/Referencias/i), 'Casa esquina reja blanca');
    fireEvent.click(mapSvg, { clientX: 480, clientY: 220 });
    await user.click(screen.getByRole('button', { name: 'Validar pin' }));
    await waitFor(() => {
      expect(screen.getByTestId('pin-result-card')).toHaveAttribute('data-state', 'ruta_disponible');
    });
    await user.type(screen.getByLabelText('Horarios de entrega *'), '09:00 a 18:00');
    await user.click(screen.getByRole('button', { name: 'Guardar pedido' }));

    await screen.findByText(/REM-4822/);
    expect(submittedBodies[1]!.customerId).toBe(CUSTOMER_ITEM.id);
    expect(submittedBodies[1]!.deliveryPointId).toBeUndefined();
    expect(submittedBodies[1]!.deliveryReferencesText).toBe('Casa esquina reja blanca');
    expect(submittedBodies[1]!.jointDeliveryWithOrderId).toBeUndefined();
  });

  it('auto-dismisses the order confirmation banner after 4 seconds', async () => {
    const setTimeoutSpy = vi.spyOn(window, 'setTimeout');

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) {
        return jsonResponse({
          user: VENDOR_USER,
          companyConfigured: true,
          distributionCenter: { lat: 21.10421, lng: -101.62184 },
        });
      }
      if (url.includes('/customers/search')) {
        return jsonResponse({ items: [] });
      }
      if (url.endsWith('/orders/validate-pin') && init?.method === 'POST') {
        return jsonResponse({
          validationId: '01950000-0000-7000-8000-000000008101',
          outcome: 'ruta_disponible',
          etaSeconds: 1140,
          distanceMeters: 16200,
          snapDistanceMeters: 20,
          distCenterLat: 21.10421,
          distCenterLng: -101.62184,
          validatedAt: '2026-12-08T18:00:00.000Z',
        });
      }
      if (url.endsWith('/orders') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
        return jsonResponse(
          {
            order: {
              id: '01950000-0000-7000-8000-000000008102',
              erpFolio: body.erpFolio,
              probableDeliveryDate: body.probableDeliveryDate,
              customerId: '01950000-0000-7000-8000-000000008103',
              customerNameSnapshot: body.customerName,
              deliveryPointId: '01950000-0000-7000-8000-000000008104',
              deliveryAddressSnapshot: body.deliveryAddressText,
              deliveryReferencesSnapshot: body.deliveryReferencesText ?? null,
              deliveryLat: body.lat,
              deliveryLng: body.lng,
              contactPhone: body.contactPhone,
              deliveryWindowText: body.deliveryWindowText,
              notes: body.notes ?? null,
              distCenterLat: 21.10421,
              distCenterLng: -101.62184,
              initialEtaSeconds: 1140,
              initialDistanceMeters: 16200,
              osrmSnapDistanceMeters: 20,
              osrmValidationId: body.validationId,
              jointDeliveryGroupId: null,
              status: 'capturado',
              createdBy: VENDOR_USER.id,
              createdAt: '2026-12-08T18:01:00.000Z',
              updatedBy: VENDOR_USER.id,
              updatedAt: '2026-12-08T18:01:00.000Z',
              cancelledBy: null,
              cancelledAt: null,
            },
          },
          201,
        );
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderMostrador();
    await screen.findByText('Mostrador de ventas');

    const mapSvg = screen.getByTestId('mostrador-fallback-map');
    vi.spyOn(mapSvg, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 800,
      height: 620,
      right: 800,
      bottom: 620,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    await user.type(screen.getByLabelText('Folio ERP *'), 'B25254');
    await user.type(screen.getByLabelText('Cliente *'), 'Cliente Demo');
    await user.type(screen.getByLabelText('Domicilio de entrega *'), 'Calle Hidalgo 100');
    await user.type(screen.getByLabelText('Teléfono *'), '618 123 4567');
    await user.type(screen.getByLabelText('Horarios de entrega *'), '09:00 a 14:00');
    fireEvent.click(mapSvg, { clientX: 460, clientY: 230 });
    await user.click(screen.getByRole('button', { name: 'Validar pin' }));
    await waitFor(() => {
      expect(screen.getByTestId('pin-result-card')).toHaveAttribute('data-state', 'ruta_disponible');
    });
    await user.click(screen.getByRole('button', { name: 'Guardar pedido' }));

    await screen.findByText(/B25254/);
    const dismissCall = setTimeoutSpy.mock.calls.find(([, ms]) => ms === 4000);
    expect(dismissCall).toBeDefined();

    await act(async () => {
      (dismissCall![0] as () => void)();
    });
    expect(screen.queryByText(/B25254/)).toBeNull();
  });

  it('releases deliveryPointId and jointDeliveryWithOrderId when gmp-select fires from PlaceAutocompleteElement', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-maps-key');
    const submittedBodies: Array<Record<string, unknown>> = [];
    let createdElement: HTMLElement | null = null;
    let googleValidateSeq = 0;

    const fitBoundsMock = vi.fn();
    const extendedPoints: Array<{ lat: number; lng: number }> = [];
    const polylineInstances: Array<{
      options: { path: Array<{ lat: number; lng: number }>; strokeColor: string };
      setMap: ReturnType<typeof vi.fn>;
    }> = [];

    class MockLatLngBounds {
      constructor(
        public readonly sw?: { lat: number; lng: number },
        public readonly ne?: { lat: number; lng: number },
      ) {}
      extend(point: { lat: number; lng: number }) {
        extendedPoints.push(point);
        return this;
      }
    }

    class MockPolyline {
      public readonly setMap = vi.fn();
      constructor(
        public readonly options: { path: Array<{ lat: number; lng: number }>; strokeColor: string },
      ) {
        polylineInstances.push(this);
      }
    }

    class MockPlaceAutocompleteElement extends HTMLElement {
      constructor() {
        super();
        createdElement = this;
      }
    }
    if (!customElements.get('mock-place-autocomplete-s3')) {
      customElements.define('mock-place-autocomplete-s3', MockPlaceAutocompleteElement);
    }

    vi.resetModules();
    vi.doMock('@vis.gl/react-google-maps', () => ({
      APIProvider: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
      Map: ({
        children,
        zoom,
        onClick,
      }: {
        children: React.ReactNode;
        zoom?: number;
        onClick?: (ev: { detail: { latLng: { lat: number; lng: number } | null } }) => void;
      }) => (
        <div
          data-testid="mock-google-map"
          data-zoom={String(zoom ?? '')}
          onClick={() => onClick?.({ detail: { latLng: { lat: 21.181234, lng: -101.701234 } } })}
        >
          {children}
        </div>
      ),
      AdvancedMarker: () => <div />,
      useMap: () => ({ fitBounds: fitBoundsMock }),
      useMapsLibrary: (name: string) => {
        if (name === 'core') return { LatLngBounds: MockLatLngBounds };
        if (name === 'places') return { PlaceAutocompleteElement: MockPlaceAutocompleteElement };
        if (name === 'maps') return { Polyline: MockPolyline };
        return null;
      },
    }));

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) {
        return jsonResponse({
          user: VENDOR_USER,
          companyConfigured: true,
          distributionCenter: { lat: 21.10421, lng: -101.62184 },
        });
      }
      if (url.includes('/customers/search')) {
        return jsonResponse({ items: [CUSTOMER_ITEM] });
      }
      if (url.endsWith('/orders/validate-pin') && init?.method === 'POST') {
        googleValidateSeq += 1;
        return jsonResponse({
          validationId: `01950000-0000-7000-8000-00000000900${googleValidateSeq}`,
          outcome: 'ruta_disponible',
          etaSeconds: 1500,
          distanceMeters: 12000,
          snapDistanceMeters: 20,
          distCenterLat: 21.10421,
          distCenterLng: -101.62184,
          validatedAt: '2026-12-08T16:00:00.000Z',
          routeGeometry: [
            { lat: 21.10421, lng: -101.62184 },
            { lat: 21.15, lng: -101.66 },
            { lat: 21.181234, lng: -101.701234 },
          ],
        });
      }
      if (url.endsWith('/orders') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
        submittedBodies.push(body);
        return jsonResponse(
          {
            order: {
              id: '01950000-0000-7000-8000-000000009002',
              erpFolio: body.erpFolio,
              probableDeliveryDate: body.probableDeliveryDate,
              customerId: CUSTOMER_ITEM.id,
              customerNameSnapshot: body.customerName,
              deliveryPointId: '01950000-0000-7000-8000-000000009003',
              deliveryAddressSnapshot: body.deliveryAddressText,
              deliveryLat: body.lat,
              deliveryLng: body.lng,
              contactPhone: body.contactPhone,
              deliveryWindowText: body.deliveryWindowText,
              notes: null,
              distCenterLat: 21.10421,
              distCenterLng: -101.62184,
              initialEtaSeconds: 1500,
              initialDistanceMeters: 12000,
              osrmSnapDistanceMeters: 20,
              osrmValidationId: body.validationId,
              jointDeliveryGroupId: null,
              status: 'capturado',
              createdBy: VENDOR_USER.id,
              createdAt: '2026-12-08T16:05:00.000Z',
              updatedBy: VENDOR_USER.id,
              updatedAt: '2026-12-08T16:05:00.000Z',
              cancelledBy: null,
              cancelledAt: null,
            },
          },
          201,
        );
      }
      return jsonResponse({}, 404);
    });

    const { AuthProvider: FreshAuthProvider } = await import('../src/auth/AuthContext.js');
    const { AppRoutes: FreshAppRoutes } = await import('../src/App.js');
    const user = userEvent.setup();

    window.history.pushState({}, '', '/mostrador');
    render(
      <FreshAuthProvider>
        <MemoryRouter initialEntries={['/mostrador']}>
          <FreshAppRoutes />
        </MemoryRouter>
      </FreshAuthProvider>,
    );

    await screen.findByTestId('places-autocomplete-host');
    await user.type(screen.getByLabelText('Folio ERP *'), 'REM-4899');
    await user.type(screen.getByLabelText('Cliente *'), 'Bajio');
    await user.click(await screen.findByRole('option', { name: /Constructora del Bajío S\.A\./i }));
    await user.click(screen.getByRole('button', { name: /Obra Blvd\. López Mateos 1420/i }));
    await user.click(screen.getByRole('button', { name: 'Vincular entrega conjunta' }));
    expect(screen.getByTestId('joint-linked-note')).toBeInTheDocument();

    // Overwrite even if user had typed something in Domicilio de entrega beforehand
    await user.clear(screen.getByLabelText('Domicilio de entrega *'));
    await user.type(screen.getByLabelText('Domicilio de entrega *'), 'Texto previo del vendedor');

    // gmp-select drops deliveryPointId/jointDeliveryWithOrderId, zooms in, and overwrites Domicilio de entrega
    const selectEvent = new Event('gmp-select') as Event & { placePrediction?: unknown };
    selectEvent.placePrediction = {
      toPlace: () => ({
        fetchFields: async () => ({
          place: {
            location: { lat: () => 21.18, lng: () => -101.7 },
            formattedAddress: 'Blvd. Campestre 999, León, Gto.',
          },
        }),
      }),
    };

    await act(async () => {
      createdElement!.dispatchEvent(selectEvent);
    });

    await waitFor(() => {
      expect(screen.getByTestId('pin-result-card')).toHaveTextContent('21.180000, -101.700000');
    });
    expect(screen.getByTestId('mock-google-map')).toHaveAttribute('data-zoom', '16');
    expect((screen.getByLabelText('Domicilio de entrega *') as HTMLInputElement).value).toBe(
      'Blvd. Campestre 999, León, Gto.',
    );
    expect(screen.getByRole('button', { name: 'Vincular entrega conjunta' })).toBeDisabled();
    expect(screen.getByTestId('joint-separated-note')).toBeInTheDocument();

    // Seller adjusts address to match exact client dictation, then fine-tunes pin on map without losing edited text
    await user.clear(screen.getByLabelText('Domicilio de entrega *'));
    await user.type(
      screen.getByLabelText('Domicilio de entrega *'),
      'Blvd. Campestre 999 Int. B, León, Gto.',
    );
    await user.click(screen.getByTestId('mock-google-map'));
    await waitFor(() => {
      expect(screen.getByTestId('pin-result-card')).toHaveTextContent('21.181234, -101.701234');
    });
    expect((screen.getByLabelText('Domicilio de entrega *') as HTMLInputElement).value).toBe(
      'Blvd. Campestre 999 Int. B, León, Gto.',
    );

    await user.click(screen.getByRole('button', { name: 'Validar pin' }));
    await waitFor(() => {
      expect(screen.getByTestId('pin-result-card')).toHaveAttribute('data-state', 'ruta_disponible');
    });
    expect(screen.getByTestId('route-preview-legend')).toBeInTheDocument();
    expect(polylineInstances).toHaveLength(1);
    expect(polylineInstances[0]!.options.path).toEqual([
      { lat: 21.10421, lng: -101.62184 },
      { lat: 21.15, lng: -101.66 },
      { lat: 21.181234, lng: -101.701234 },
    ]);
    expect(fitBoundsMock).toHaveBeenCalledTimes(1);
    expect(extendedPoints).toContainEqual({ lat: 21.10421, lng: -101.62184 });
    expect(extendedPoints).toContainEqual({ lat: 21.181234, lng: -101.701234 });

    // Moving pin on map after validating clears the preview polyline & legend until revalidated
    await user.click(screen.getByTestId('mock-google-map'));
    expect(polylineInstances[0]!.setMap).toHaveBeenCalledWith(null);
    expect(screen.queryByTestId('route-preview-legend')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Validar pin' }));
    await waitFor(() => {
      expect(screen.getByTestId('pin-result-card')).toHaveAttribute('data-state', 'ruta_disponible');
    });
    expect(polylineInstances).toHaveLength(2);
    expect(fitBoundsMock).toHaveBeenCalledTimes(2);
    await user.type(screen.getByLabelText('Horarios de entrega *'), '08:00 a 14:00');
    await user.click(screen.getByRole('button', { name: 'Guardar pedido' }));

    await screen.findByText(/REM-4899/);
    expect(submittedBodies[0]!.customerId).toBe(CUSTOMER_ITEM.id);
    expect(submittedBodies[0]!.deliveryAddressText).toBe('Blvd. Campestre 999 Int. B, León, Gto.');
    expect(submittedBodies[0]!.lat).toBe(21.181234);
    expect(submittedBodies[0]!.lng).toBe(-101.701234);
    expect(submittedBodies[0]!.deliveryPointId).toBeUndefined();
    expect(submittedBodies[0]!.jointDeliveryWithOrderId).toBeUndefined();

    vi.doUnmock('@vis.gl/react-google-maps');
  });
});

describe('MostradorPage E01-S4 Pedidos del día, detail-drawer, and cancellation modal', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  const makeOrderDetail = (
    overrides: Partial<{
      id: string;
      erpFolio: string;
      probableDeliveryDate: string;
      customerId: string;
      customerNameSnapshot: string;
      deliveryPointId: string;
      deliveryAddressSnapshot: string;
      deliveryReferencesSnapshot: string | null;
      deliveryLat: number;
      deliveryLng: number;
      contactPhone: string;
      deliveryWindowText: string;
      notes: string | null;
      status: 'capturado' | 'asignado' | 'cancelacion_solicitada' | 'cancelado';
      createdBy: string;
      createdAt: string;
      updatedBy: string | null;
      updatedAt: string;
      cancelledBy: string | null;
      cancelledAt: string | null;
    }> = {},
  ) => ({
    id: overrides.id ?? '01950000-0000-7000-8000-000000010001',
    erpFolio: overrides.erpFolio ?? 'REM-4809',
    probableDeliveryDate: overrides.probableDeliveryDate ?? '2026-12-08',
    customerId: overrides.customerId ?? '01950000-0000-7000-8000-000000010101',
    customerNameSnapshot: overrides.customerNameSnapshot ?? 'Constructora del Bajío S.A.',
    deliveryPointId: overrides.deliveryPointId ?? '01950000-0000-7000-8000-000000010201',
    deliveryAddressSnapshot: overrides.deliveryAddressSnapshot ?? 'Blvd. López Mateos 1420',
    deliveryReferencesSnapshot:
      overrides.deliveryReferencesSnapshot !== undefined
        ? overrides.deliveryReferencesSnapshot
        : 'Portón azul frente a Pemex',
    deliveryLat: overrides.deliveryLat ?? 21.1167,
    deliveryLng: overrides.deliveryLng ?? -101.6833,
    contactPhone: overrides.contactPhone ?? '477 812 3490',
    deliveryWindowText: overrides.deliveryWindowText ?? '08:00 a 14:00',
    notes: overrides.notes !== undefined ? overrides.notes : 'Descarga en portón lateral',
    distCenterLat: 21.10421,
    distCenterLng: -101.62184,
    initialEtaSeconds: 2280,
    initialDistanceMeters: 24600,
    osrmSnapDistanceMeters: 35,
    osrmValidationId: '01950000-0000-7000-8000-000000010301',
    jointDeliveryGroupId: null,
    status: overrides.status ?? 'capturado',
    createdBy: overrides.createdBy ?? VENDOR_USER.id,
    createdAt: overrides.createdAt ?? '2026-12-08T15:42:00.000Z',
    updatedBy: overrides.updatedBy ?? VENDOR_USER.id,
    updatedAt: overrides.updatedAt ?? '2026-12-08T15:42:00.000Z',
    cancelledBy: overrides.cancelledBy ?? null,
    cancelledAt: overrides.cancelledAt ?? null,
  });

  const toSummary = (d: ReturnType<typeof makeOrderDetail>) => ({
    id: d.id,
    erpFolio: d.erpFolio,
    probableDeliveryDate: d.probableDeliveryDate,
    customerId: d.customerId,
    customerNameSnapshot: d.customerNameSnapshot,
    deliveryAddressSnapshot: d.deliveryAddressSnapshot,
    deliveryLat: d.deliveryLat,
    deliveryLng: d.deliveryLng,
    initialEtaSeconds: d.initialEtaSeconds,
    initialDistanceMeters: d.initialDistanceMeters,
    jointDeliveryGroupId: d.jointDeliveryGroupId,
    status: d.status,
    createdBy: d.createdBy,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  });

  it('distinguishes empty today vs empty search results and returns to capture via CTA', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) {
        return jsonResponse({
          user: VENDOR_USER,
          companyConfigured: true,
          distributionCenter: { lat: 21.10421, lng: -101.62184 },
        });
      }
      if (url.includes('/orders')) {
        return jsonResponse({ items: [], counts: { total: 0 }, nextCursor: null });
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderMostrador();
    await screen.findByText('Mostrador de ventas');

    expect(screen.getByTestId('orders-count')).toHaveTextContent('0');
    await user.click(screen.getByRole('tab', { name: /Pedidos del día/i }));

    expect(await screen.findByTestId('orders-empty-today')).toBeInTheDocument();
    expect(screen.getByText('Sin pedidos capturados hoy (0)')).toBeInTheDocument();

    // Filtering shows distinct empty-filtered state
    await user.type(screen.getByLabelText('Buscar pedidos del día'), 'NOEXISTE');
    expect(await screen.findByTestId('orders-empty-filtered')).toBeInTheDocument();
    expect(screen.queryByTestId('orders-empty-today')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Limpiar filtros' }));
    expect(await screen.findByTestId('orders-empty-today')).toBeInTheDocument();

    // Capturar primer pedido CTA switches back to capture tab
    await user.click(screen.getByRole('button', { name: 'Capturar primer pedido' }));
    expect(screen.getByRole('region', { name: 'Capturar pedido' })).toBeInTheDocument();
  });

  it('supports filtering, keyboard selection, read-only frozen map, capture preservation, PATCH editing, and 409 refresh', async () => {
    const order1 = makeOrderDetail({
      id: '01950000-0000-7000-8000-000000010001',
      erpFolio: 'REM-4809',
      status: 'capturado',
    });
    const order2 = makeOrderDetail({
      id: '01950000-0000-7000-8000-000000010002',
      erpFolio: 'FAC-1092',
      customerNameSnapshot: 'Materiales El Roble',
      deliveryAddressSnapshot: 'Camino a Comanjilla km 4.5',
      deliveryLat: 21.145,
      deliveryLng: -101.645,
      status: 'asignado',
      createdBy: '01950000-0000-7000-8000-000000999999',
    });

    let ordersDb = [order1, order2];
    let auditDb: Record<string, Array<{
      id: string;
      orderId: string;
      eventType: 'created' | 'edited' | 'direct_cancelled' | 'cancellation_requested';
      payload: Record<string, unknown>;
      authorId: string;
      createdAt: string;
    }>> = {
      [order1.id]: [
        {
          id: '01950000-0000-7000-8000-000000020001',
          orderId: order1.id,
          eventType: 'created',
          payload: { status: 'capturado' },
          authorId: VENDOR_USER.id,
          createdAt: order1.createdAt,
        },
      ],
      [order2.id]: [
        {
          id: '01950000-0000-7000-8000-000000020002',
          orderId: order2.id,
          eventType: 'created',
          payload: { status: 'capturado' },
          authorId: order2.createdBy,
          createdAt: order2.createdAt,
        },
      ],
    };

    let patchCalls = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname.endsWith('/auth/me')) {
        return jsonResponse({
          user: VENDOR_USER,
          companyConfigured: true,
          distributionCenter: { lat: 21.10421, lng: -101.62184 },
        });
      }
      if (url.pathname.endsWith('/orders') && (!init?.method || init.method === 'GET')) {
        const q = (url.searchParams.get('q') ?? '').toLowerCase();
        const st = url.searchParams.get('status') ?? '';
        const filtered = ordersDb.filter((o) => {
          if (st && o.status !== st) return false;
          if (
            q &&
            !o.erpFolio.toLowerCase().includes(q) &&
            !o.customerNameSnapshot.toLowerCase().includes(q) &&
            !o.deliveryAddressSnapshot.toLowerCase().includes(q)
          ) {
            return false;
          }
          return true;
        });
        return jsonResponse({
          items: filtered.map(toSummary),
          counts: { total: filtered.length },
          nextCursor: null,
        });
      }
      if (url.pathname.match(/\/orders\/[^/]+$/) && (!init?.method || init.method === 'GET')) {
        const id = url.pathname.split('/').pop()!;
        const found = ordersDb.find((o) => o.id === id);
        if (!found) return jsonResponse({ code: 'ORDER_NOT_FOUND', message: 'No existe' }, 404);
        return jsonResponse({ order: found, auditEvents: auditDb[id] ?? [] });
      }
      if (url.pathname.match(/\/orders\/[^/]+$/) && init?.method === 'PATCH') {
        patchCalls += 1;
        const id = url.pathname.split('/').pop()!;
        const target = ordersDb.find((o) => o.id === id)!;
        const body = JSON.parse(String(init.body ?? '{}')) as Record<string, string | null>;
        if (patchCalls === 2) {
          // Simulate supervisor assigning order concurrently before 2nd PATCH
          target.status = 'asignado';
          return jsonResponse(
            {
              code: 'ORDER_NOT_EDITABLE_IN_STATUS',
              message: 'El pedido solo puede editarse mientras está en estado capturado.',
            },
            409,
          );
        }
        if (body.erpFolio !== undefined) target.erpFolio = body.erpFolio!;
        if (body.deliveryReferencesText !== undefined) {
          target.deliveryReferencesSnapshot = body.deliveryReferencesText;
        }
        if (body.contactPhone !== undefined) target.contactPhone = body.contactPhone!;
        auditDb[id] = [
          ...(auditDb[id] ?? []),
          {
            id: '01950000-0000-7000-8000-000000020099',
            orderId: id,
            eventType: 'edited',
            payload: { changes: body },
            authorId: VENDOR_USER.id,
            createdAt: '2026-12-08T16:00:00.000Z',
          },
        ];
        return jsonResponse({ order: target });
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderMostrador();
    await screen.findByText('Mostrador de ventas');

    await waitFor(() => {
      expect(screen.getByTestId('orders-count')).toHaveTextContent('2');
    });

    // Start filling capture form + placing pin before switching tabs
    await user.type(screen.getByLabelText('Folio ERP *'), 'REM-BORRADOR');
    const mapSvg = screen.getByTestId('mostrador-fallback-map');
    vi.spyOn(mapSvg, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 800,
      height: 620,
      right: 800,
      bottom: 620,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    fireEvent.click(mapSvg, { clientX: 500, clientY: 200 });
    const draftCoords = screen.getByTestId('pin-result-card').textContent;

    // Switch to Pedidos del día
    await user.click(screen.getByRole('tab', { name: /Pedidos del día/i }));
    await screen.findByText('REM-4809');
    expect(screen.getByText('FAC-1092')).toBeInTheDocument();

    // Filter by status (all 4 options exist)
    const statusSelect = screen.getByLabelText('Filtrar por estado') as HTMLSelectElement;
    expect([...statusSelect.options].map((o) => o.value)).toEqual([
      '',
      'capturado',
      'asignado',
      'cancelacion_solicitada',
      'cancelado',
    ]);
    await user.selectOptions(statusSelect, 'asignado');
    await waitFor(() => {
      expect(screen.queryByText('REM-4809')).toBeNull();
    });
    expect(screen.getByText('FAC-1092')).toBeInTheDocument();

    await user.selectOptions(statusSelect, '');
    await screen.findByText('REM-4809');

    // Open REM-4809 via keyboard Enter on its row
    const row1 = screen.getByText('REM-4809').closest('tr')!;
    row1.focus();
    await user.keyboard('{Enter}');

    const drawer = await screen.findByTestId('order-detail-drawer');
    expect(drawer).toBeInTheDocument();
    expect(screen.getByLabelText('Domicilio')).toHaveAttribute('readonly');
    expect(screen.getByText(/21\.116700, -101\.683300 · Solo lectura/)).toBeInTheDocument();

    // Map click while in Pedidos del día must NOT alter draft capture pin when returning
    fireEvent.click(screen.getByTestId('mostrador-fallback-map'), { clientX: 200, clientY: 500 });

    // Edit Folio ERP & Referencias in capturado
    const folioInput = screen.getByLabelText('Folio ERP');
    await user.clear(folioInput);
    await user.type(folioInput, 'REM-4809-B');
    const refsInput = screen.getByLabelText('Referencias');
    await user.clear(refsInput);
    await user.type(refsInput, 'Portón verde nuevo');

    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await screen.findByText('Cambios guardados en el pedido.');
    expect(screen.getByTestId('order-audit-list')).toHaveTextContent('Datos actualizados');
    expect(screen.getAllByText('REM-4809-B')).toHaveLength(2);

    // Second PATCH hits 409 -> refreshes drawer to 'asignado' solo lectura
    const phoneInput = screen.getByLabelText('Teléfono');
    await user.clear(phoneInput);
    await user.type(phoneInput, '477 999 8888');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await screen.findByText(/Asignado a reparto · Solo lectura/i);
    expect(screen.getByLabelText('Folio ERP')).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Solicitar cancelación al supervisor' }),
    ).toBeInTheDocument();

    // Switch back to Capturar pedido -> draft form & pin untouched!
    await user.click(screen.getByRole('tab', { name: /Capturar pedido/i }));
    expect((screen.getByLabelText('Folio ERP *') as HTMLInputElement).value).toBe('REM-BORRADOR');
    expect(screen.getByTestId('pin-result-card').textContent).toBe(draftCoords);
  });

  it('handles cancellation modal close triggers (Escape/backdrop/X) and confirms direct + requested cancellations', async () => {
    const orderCap = makeOrderDetail({
      id: '01950000-0000-7000-8000-000000030001',
      erpFolio: 'REM-CAP',
      status: 'capturado',
    });
    const orderAsg = makeOrderDetail({
      id: '01950000-0000-7000-8000-000000030002',
      erpFolio: 'FAC-ASG',
      status: 'asignado',
    });

    const ordersDb = [orderCap, orderAsg];
    const cancelRequests: Array<{ url: string; body: unknown }> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname.endsWith('/auth/me')) {
        return jsonResponse({
          user: VENDOR_USER,
          companyConfigured: true,
          distributionCenter: { lat: 21.10421, lng: -101.62184 },
        });
      }
      if (url.pathname.endsWith('/orders') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({
          items: ordersDb.map(toSummary),
          counts: { total: ordersDb.length },
          nextCursor: null,
        });
      }
      if (url.pathname.match(/\/orders\/[^/]+$/) && (!init?.method || init.method === 'GET')) {
        const id = url.pathname.split('/').pop()!;
        const found = ordersDb.find((o) => o.id === id)!;
        return jsonResponse({ order: found, auditEvents: [] });
      }
      if (url.pathname.endsWith('/cancel') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}'));
        cancelRequests.push({ url: url.pathname, body });
        orderCap.status = 'cancelado';
        orderCap.cancelledBy = VENDOR_USER.id;
        orderCap.cancelledAt = '2026-12-08T17:00:00.000Z';
        return jsonResponse({ order: orderCap });
      }
      if (url.pathname.endsWith('/request-cancellation') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}'));
        cancelRequests.push({ url: url.pathname, body });
        orderAsg.status = 'cancelacion_solicitada';
        return jsonResponse({ order: orderAsg });
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderMostrador();
    await screen.findByText('Mostrador de ventas');

    await user.click(screen.getByRole('tab', { name: /Pedidos del día/i }));
    await screen.findByText('REM-CAP');

    // Select capturado order and test Escape / backdrop / X close without mutating
    await user.click(screen.getByText('REM-CAP'));
    await screen.findByTestId('order-detail-drawer');

    await user.click(screen.getByRole('button', { name: 'Cancelar pedido directo' }));
    expect(screen.getByTestId('cancel-order-modal')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('cancel-order-modal')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Cancelar pedido directo' }));
    await user.click(screen.getByTestId('cancel-order-modal'));
    expect(screen.queryByTestId('cancel-order-modal')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Cancelar pedido directo' }));
    await user.click(screen.getByRole('button', { name: 'Cerrar modal' }));
    expect(screen.queryByTestId('cancel-order-modal')).toBeNull();
    expect(cancelRequests).toHaveLength(0);

    // Confirm direct cancellation with reason
    await user.click(screen.getByRole('button', { name: 'Cancelar pedido directo' }));
    await user.type(screen.getByLabelText(/Motivo breve/i), 'Pin equivocado');
    await user.click(screen.getByRole('button', { name: 'Confirmar cancelación' }));

    await screen.findByText(/Pedido cancelado directamente/i);
    expect(cancelRequests[0]).toEqual({
      url: `/api/v1/orders/${orderCap.id}/cancel`,
      body: { reason: 'Pin equivocado' },
    });
    expect(screen.getByText(/Cancelado en mostrador por/i)).toBeInTheDocument();

    // Select asignado order and confirm request cancellation
    await user.click(screen.getByText('FAC-ASG'));
    await screen.findByRole('button', { name: 'Solicitar cancelación al supervisor' });
    await user.click(screen.getByRole('button', { name: 'Solicitar cancelación al supervisor' }));
    await user.type(screen.getByLabelText(/Motivo breve/i), 'Cliente canceló pedido');
    await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }));

    await screen.findByText(/Solicitud de cancelación enviada al supervisor/i);
    expect(cancelRequests[1]).toEqual({
      url: `/api/v1/orders/${orderAsg.id}/request-cancellation`,
      body: { reason: 'Cliente canceló pedido' },
    });
    expect(screen.getByText(/Cancelación solicitada · Solo lectura/i)).toBeInTheDocument();
  });

  it('muestra el motivo cuando la guarda rechaza la solicitud de cancelación (viaje cerrado o pedido entregado)', async () => {
    const orderAsg = makeOrderDetail({
      id: '01950000-0000-7000-8000-000000030003',
      erpFolio: 'GUARD-ASG',
      status: 'asignado',
    });
    const ordersDb = [orderAsg];
    let requests = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname.endsWith('/auth/me')) {
        return jsonResponse({
          user: VENDOR_USER,
          companyConfigured: true,
          distributionCenter: { lat: 21.10421, lng: -101.62184 },
        });
      }
      if (url.pathname.endsWith('/orders') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({
          items: ordersDb.map(toSummary),
          counts: { total: ordersDb.length },
          nextCursor: null,
        });
      }
      if (url.pathname.match(/\/orders\/[^/]+$/) && (!init?.method || init.method === 'GET')) {
        const id = url.pathname.split('/').pop()!;
        const found = ordersDb.find((o) => o.id === id)!;
        return jsonResponse({ order: found, auditEvents: [] });
      }
      if (url.pathname.endsWith('/request-cancellation') && init?.method === 'POST') {
        requests += 1;
        return jsonResponse(
          {
            code: 'ORDER_CANCELLATION_TRIP_NOT_OPEN',
            message:
              'El pedido ya tiene una entrega registrada: no admite solicitud de cancelación.',
          },
          409,
        );
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderMostrador();
    await screen.findByText('Mostrador de ventas');
    await user.click(screen.getByRole('tab', { name: /Pedidos del día/i }));
    await user.click(await screen.findByText('GUARD-ASG'));
    await screen.findByTestId('order-detail-drawer');

    await user.click(screen.getByRole('button', { name: 'Solicitar cancelación al supervisor' }));
    await user.type(screen.getByLabelText(/Motivo breve/i), 'Cliente insistió');
    await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }));

    expect(
      await screen.findByText(/no admite solicitud de cancelación/i),
    ).toBeInTheDocument();
    expect(requests).toBe(1);
    expect(screen.queryByTestId('cancel-order-modal')).toBeNull();
    expect(orderAsg.status).toBe('asignado');
  });

  it('clears previous drawer detail immediately when switching rows so detailError is shown on failure', async () => {
    const order1 = makeOrderDetail({
      id: '01950000-0000-7000-8000-000000040001',
      erpFolio: 'REM-OK-1',
    });
    const order2 = makeOrderDetail({
      id: '01950000-0000-7000-8000-000000040002',
      erpFolio: 'REM-ERR-2',
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname.endsWith('/auth/me')) {
        return jsonResponse({
          user: VENDOR_USER,
          companyConfigured: true,
          distributionCenter: { lat: 21.10421, lng: -101.62184 },
        });
      }
      if (url.pathname.endsWith('/orders')) {
        return jsonResponse({
          items: [toSummary(order1), toSummary(order2)],
          counts: { total: 2 },
          nextCursor: null,
        });
      }
      if (url.pathname.endsWith(`/orders/${order1.id}`)) {
        return jsonResponse({ order: order1, auditEvents: [] });
      }
      if (url.pathname.endsWith(`/orders/${order2.id}`)) {
        return jsonResponse({ code: 'INTERNAL_ERROR', message: 'Fallo al leer pedido 2' }, 500);
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderMostrador();
    await screen.findByText('Mostrador de ventas');

    await user.click(screen.getByRole('tab', { name: /Pedidos del día/i }));
    await screen.findByText('REM-OK-1');

    await user.click(screen.getByText('REM-OK-1'));
    const drawer = await screen.findByTestId('order-detail-drawer');
    expect(drawer).toHaveTextContent('REM-OK-1');

    // Selecting order 2 clears order 1 immediately and exposes detailError on 500
    await user.click(screen.getByText('REM-ERR-2'));
    await waitFor(() => {
      expect(screen.getByTestId('order-detail-drawer')).toHaveTextContent('Fallo al leer pedido 2');
    });
    expect(screen.getByTestId('order-detail-drawer')).not.toHaveTextContent('REM-OK-1');
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).toBeNull();
  });

  it('does not render an empty table when orders list fails with 0 rows', async () => {
    let ordersCalls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname.endsWith('/auth/me')) {
        return jsonResponse({
          user: VENDOR_USER,
          companyConfigured: true,
          distributionCenter: { lat: 21.10421, lng: -101.62184 },
        });
      }
      if (url.pathname.endsWith('/orders')) {
        ordersCalls += 1;
        return jsonResponse({ code: 'INTERNAL_ERROR', message: 'Error de red en listado' }, 500);
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderMostrador();
    await screen.findByText('Mostrador de ventas');

    await user.click(screen.getByRole('tab', { name: /Pedidos del día/i }));
    await screen.findByText('Error de red en listado');
    expect(ordersCalls).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole('table', { name: 'Tabla de pedidos del día' })).toBeNull();
  });

  it('aborts and ignores stale load-more pagination when filters change mid-request', async () => {
    const page1Order = makeOrderDetail({
      id: '01950000-0000-7000-8000-000000050001',
      erpFolio: 'REM-PAGE-1',
    });
    const stalePage2Order = makeOrderDetail({
      id: '01950000-0000-7000-8000-000000050002',
      erpFolio: 'REM-STALE-2',
    });
    const filteredOrder = makeOrderDetail({
      id: '01950000-0000-7000-8000-000000050003',
      erpFolio: 'REM-FILTERED-3',
      status: 'asignado',
    });

    let resolveLoadMore!: (res: Response) => void;
    let loadMoreAborted = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname.endsWith('/auth/me')) {
        return jsonResponse({
          user: VENDOR_USER,
          companyConfigured: true,
          distributionCenter: { lat: 21.10421, lng: -101.62184 },
        });
      }
      if (url.pathname.endsWith('/orders')) {
        const cursor = url.searchParams.get('cursor');
        const status = url.searchParams.get('status');
        if (cursor) {
          init?.signal?.addEventListener('abort', () => {
            loadMoreAborted = true;
          });
          return new Promise<Response>((resolve) => {
            resolveLoadMore = resolve;
          });
        }
        if (status === 'asignado') {
          return jsonResponse({
            items: [toSummary(filteredOrder)],
            counts: { total: 1 },
            nextCursor: null,
          });
        }
        return jsonResponse({
          items: [toSummary(page1Order)],
          counts: { total: 2 },
          nextCursor: page1Order.id,
        });
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderMostrador();
    await screen.findByText('Mostrador de ventas');

    await user.click(screen.getByRole('tab', { name: /Pedidos del día/i }));
    await screen.findByText('REM-PAGE-1');

    await user.click(screen.getByRole('button', { name: 'Cargar más pedidos' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Cargando...' })).toBeDisabled();
    });

    // Change filter while load-more is pending -> aborts load-more and renders filtered results
    await user.selectOptions(screen.getByLabelText('Filtrar por estado'), 'asignado');
    expect(loadMoreAborted).toBe(true);
    await screen.findByText('REM-FILTERED-3');
    expect(screen.queryByRole('button', { name: /Cargar más/i })).toBeNull();

    // Resolving the stale load-more request must NOT append REM-STALE-2 or restore nextCursor
    await act(async () => {
      resolveLoadMore(
        jsonResponse({
          items: [toSummary(stalePage2Order)],
          counts: { total: 2 },
          nextCursor: stalePage2Order.id,
        }),
      );
    });
    expect(screen.queryByText('REM-STALE-2')).toBeNull();
    expect(screen.queryByRole('button', { name: /Cargar más/i })).toBeNull();
  });

  it('prevents silent ordersLoading hang, ignores stale drawer PATCH after switching rows, and closes customer dropdown on Escape/outside click', async () => {
    const order1 = makeOrderDetail({
      id: '01950000-0000-7000-8000-000000060001',
      erpFolio: 'REM-RACE-1',
    });
    const order2 = makeOrderDetail({
      id: '01950000-0000-7000-8000-000000060002',
      erpFolio: 'REM-RACE-2',
      customerNameSnapshot: 'Segundo Cliente',
    });

    let resolvePatch!: (res: Response) => void;
    let resolveSlowList!: (res: Response) => void;
    let listCallCount = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://localhost');
      const method = init?.method ?? 'GET';

      if (url.pathname.endsWith('/auth/me')) {
        return jsonResponse({
          user: VENDOR_USER,
          companyConfigured: true,
          distributionCenter: { lat: 21.10421, lng: -101.62184 },
        });
      }
      if (url.pathname.includes('/customers/search')) {
        return jsonResponse({
          items: [
            {
              id: '01950000-0000-7000-8000-000000060101',
              name: 'Constructora del Bajío S.A.',
              phone: '477 812 3490',
              deliveryPoints: [],
              activeTodayOrders: [],
            },
          ],
        });
      }
      if (url.pathname.endsWith('/orders') && method === 'GET') {
        listCallCount += 1;
        // Call 1: initial badge count, Call 2: tab open list, Call 3: slow non-silent filter load, Call 4+: silent refresh after PATCH
        if (listCallCount === 3) {
          return new Promise<Response>((resolve) => {
            resolveSlowList = resolve;
          });
        }
        return jsonResponse({
          items: [toSummary(order1), toSummary(order2)],
          counts: { total: 2 },
          nextCursor: null,
        });
      }
      if (url.pathname === `/api/v1/orders/${order1.id}` && method === 'GET') {
        return jsonResponse({ order: order1, auditEvents: [] });
      }
      if (url.pathname === `/api/v1/orders/${order2.id}` && method === 'GET') {
        return jsonResponse({ order: order2, auditEvents: [] });
      }
      if (url.pathname === `/api/v1/orders/${order1.id}` && method === 'PATCH') {
        return new Promise<Response>((resolve) => {
          resolvePatch = resolve;
        });
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderMostrador();
    await screen.findByText('Mostrador de ventas');

    // Customer dropdown closes on Escape and outside click
    await user.type(screen.getByLabelText('Cliente *'), 'Bajio');
    await screen.findByRole('listbox', { name: 'Sugerencias de clientes' });
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox', { name: 'Sugerencias de clientes' })).toBeNull();

    await user.type(screen.getByLabelText('Cliente *'), ' ');
    await screen.findByRole('listbox', { name: 'Sugerencias de clientes' });
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('listbox', { name: 'Sugerencias de clientes' })).toBeNull();

    // Open Pedidos del día, select order1, start PATCH, trigger slow non-silent filter + switch to order2 while PATCH is in flight
    await user.click(screen.getByRole('tab', { name: /Pedidos del día/i }));
    await screen.findByText('REM-RACE-1');
    await user.click(screen.getByText('REM-RACE-1'));
    await screen.findByTestId('order-detail-drawer');

    await user.clear(screen.getByLabelText('Folio ERP'));
    await user.type(screen.getByLabelText('Folio ERP'), 'REM-RACE-1B');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    // Switch row to order2 while order1 PATCH is in flight, then trigger slow non-silent filter (Call 3 -> ordersLoading=true)
    await user.click(screen.getByText('REM-RACE-2'));
    await waitFor(() => {
      expect((screen.getByLabelText('Folio ERP') as HTMLInputElement).value).toBe('REM-RACE-2');
    });
    await user.selectOptions(screen.getByLabelText('Filtrar por estado'), 'capturado');
    await waitFor(() => {
      expect(screen.getByText('Cargando pedidos del día...')).toBeInTheDocument();
    });

    // Resolving old order1 PATCH triggers silent refresh (preempts Call 3) without clobbering order2 drawer or leaving ordersLoading stuck
    await act(async () => {
      resolvePatch(jsonResponse({ order: { ...order1, erpFolio: 'REM-RACE-1B' } }));
      resolveSlowList?.(
        jsonResponse({ items: [toSummary(order1)], counts: { total: 2 }, nextCursor: null }),
      );
    });

    await waitFor(() => {
      expect(screen.queryByText('Cargando pedidos del día...')).toBeNull();
    });
    expect((screen.getByLabelText('Folio ERP') as HTMLInputElement).value).toBe('REM-RACE-2');
    expect(screen.getByRole('table')).toBeInTheDocument();
  });
});
