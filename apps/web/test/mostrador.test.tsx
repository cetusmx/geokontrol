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
      if (String(input).endsWith('/auth/me')) {
        return jsonResponse({
          user: VENDOR_USER,
          companyConfigured: true,
          distributionCenter: { lat: 21.10421, lng: -101.62184 },
        });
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
