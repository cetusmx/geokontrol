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
    await screen.findByRole('alert');
    expect(screen.getByTestId('pin-result-card')).toHaveAttribute('data-state', 'pending');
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
    expect(capturedAutocompleteOpts).toHaveLength(1);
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
    expect((screen.getByLabelText(/Referencias/i) as HTMLTextAreaElement).value).toBe(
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
    expect((screen.getByLabelText(/Referencias/i) as HTMLTextAreaElement).value).toBe(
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
    expect((screen.getByLabelText(/Referencias/i) as HTMLTextAreaElement).value).toBe('');
    expect(screen.queryByTestId('saved-pins-list')).toBeNull();
    expect(screen.queryByTestId('joint-delivery-banner')).toBeNull();

    // Second submission using "Nuevo domicilio" drops deliveryPointId and clears auto-filled references
    await user.type(screen.getByLabelText('Folio ERP *'), 'REM-4822');
    await user.type(screen.getByLabelText('Cliente *'), 'Bajio');
    await user.click(await screen.findByRole('option', { name: /Constructora del Bajío S\.A\./i }));
    await user.click(screen.getByRole('button', { name: /Obra Blvd\. López Mateos 1420/i }));
    await user.click(screen.getByRole('button', { name: 'Nuevo domicilio' }));

    expect((screen.getByLabelText(/Referencias/i) as HTMLTextAreaElement).value).toBe('');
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

    class MockLatLngBounds {
      constructor(
        public readonly sw: { lat: number; lng: number },
        public readonly ne: { lat: number; lng: number },
      ) {}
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
      Map: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
      AdvancedMarker: () => <div />,
      useMapsLibrary: (name: string) => {
        if (name === 'core') return { LatLngBounds: MockLatLngBounds };
        if (name === 'places') return { PlaceAutocompleteElement: MockPlaceAutocompleteElement };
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
        return jsonResponse({
          validationId: '01950000-0000-7000-8000-000000009001',
          outcome: 'ruta_disponible',
          etaSeconds: 1500,
          distanceMeters: 12000,
          snapDistanceMeters: 20,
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

    // gmp-select drops deliveryPointId and jointDeliveryWithOrderId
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
    expect(screen.getByRole('button', { name: 'Vincular entrega conjunta' })).toBeDisabled();
    expect(screen.getByTestId('joint-separated-note')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Validar pin' }));
    await waitFor(() => {
      expect(screen.getByTestId('pin-result-card')).toHaveAttribute('data-state', 'ruta_disponible');
    });
    await user.type(screen.getByLabelText('Horarios de entrega *'), '08:00 a 14:00');
    await user.click(screen.getByRole('button', { name: 'Guardar pedido' }));

    await screen.findByText(/REM-4899/);
    expect(submittedBodies[0]!.customerId).toBe(CUSTOMER_ITEM.id);
    expect(submittedBodies[0]!.deliveryPointId).toBeUndefined();
    expect(submittedBodies[0]!.jointDeliveryWithOrderId).toBeUndefined();

    vi.doUnmock('@vis.gl/react-google-maps');
  });
});
