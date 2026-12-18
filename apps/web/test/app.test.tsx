import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { getTodayInTimezone } from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderWithRoute(initialRoute: string) {
  window.history.pushState({}, '', initialRoute);
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={[initialRoute]}>
        <AppRoutes />
      </MemoryRouter>
    </AuthProvider>,
  );
}

describe('Geokontrol Web E01-S1 flows', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('redirects anonymous visitor from protected routes to /login', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) {
        return jsonResponse({ code: 'UNAUTHORIZED', message: 'No session' }, 401);
      }
      return jsonResponse({}, 404);
    });

    renderWithRoute('/admin/cuentas');
    await screen.findByText('Iniciar sesión');
    expect(screen.queryByText('Cuentas y roles')).not.toBeInTheDocument();
  });

  it('preserves username and shows danger alert on invalid login credentials', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) {
        return jsonResponse({ code: 'UNAUTHORIZED', message: 'No session' }, 401);
      }
      if (url.endsWith('/auth/login')) {
        return jsonResponse(
          {
            code: 'INVALID_CREDENTIALS',
            message: 'Usuario o contraseña incorrectos, o cuenta desactivada.',
          },
          401,
        );
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderWithRoute('/login');

    const usernameInput = await screen.findByLabelText('Usuario');
    const passwordInput = screen.getByLabelText('Contraseña');

    await user.type(usernameInput, 'c.mendoza');
    await user.type(passwordInput, 'clave-erronea');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));

    await screen.findByRole('alert');
    expect(screen.getByRole('alert')).toHaveTextContent(/incorrectos/i);
    expect((screen.getByLabelText('Usuario') as HTMLInputElement).value).toBe('c.mendoza');
    expect((screen.getByLabelText('Contraseña') as HTMLInputElement).value).toBe('');
    expect(fetchMock).toHaveBeenCalled();
  });

  it('redirects must_change_password user to /cambiar-clave, enforces currentPassword, and redirects to role home', async () => {
    let changed = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) {
        return jsonResponse({
          user: {
            id: '01950000-0000-7000-8000-000000000001',
            username: 'c.mendoza',
            fullName: 'Carla Mendoza',
            role: 'vendedor',
            mustChangePassword: !changed,
          },
          companyConfigured: false,
          distributionCenter: null,
        });
      }
      if (url.endsWith('/auth/change-password')) {
        changed = true;
        return jsonResponse({ redirectTo: '/mostrador' });
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderWithRoute('/mostrador');

    await screen.findByText('Define tu nueva contraseña');
    expect(screen.queryByText('Cuentas y roles')).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Contraseña temporal / actual'), 'TempPass123!');
    await user.type(screen.getByLabelText('Nueva contraseña'), 'Ferreteria2026!');
    await user.type(screen.getByLabelText('Confirmar nueva contraseña'), 'Ferreteria2026!');
    await user.click(screen.getByRole('button', { name: 'Guardar contraseña y continuar' }));

    await screen.findByText('Mostrador de ventas');
    expect(screen.getByText(/Centro de distribución sin configurar/i)).toBeInTheDocument();
  });

  it('isolates non-admin user away from /admin/cuentas back to their role shell', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) {
        return jsonResponse({
          user: {
            id: '01950000-0000-7000-8000-000000000002',
            username: 'l.ramirez',
            fullName: 'Luis Ramírez',
            role: 'supervisor',
            mustChangePassword: false,
          },
          companyConfigured: true,
          distributionCenter: { lat: 21.1, lng: -101.6 },
        });
      }
      if (url.includes('/dispatch/shipments')) {
        return jsonResponse({
          items: [],
          overdue: [],
          suggestedPairs: [],
          counts: { today: 0, upcoming: 0, overdue: 0 },
        });
      }
      return jsonResponse({}, 404);
    });

    renderWithRoute('/admin/cuentas');
    await screen.findByText('Despacho');
    expect(screen.getByRole('tab', { name: /Envíos/ })).toBeInTheDocument();
    expect(screen.queryByText('+ Nueva cuenta')).not.toBeInTheDocument();
  });

  it('renders the dispatch console for /despacho to the dueno without merge actions', async () => {
    const today = getTodayInTimezone('America/Mexico_City');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) {
        return jsonResponse({
          user: {
            id: '01950000-0000-7000-8000-000000000004',
            username: 'd.torres',
            fullName: 'Dueño General',
            role: 'dueno',
            mustChangePassword: false,
          },
          companyConfigured: true,
          distributionCenter: { lat: 21.1, lng: -101.6 },
        });
      }
      if (url.includes('/dispatch/shipments')) {
        return jsonResponse({
          items: [
            {
              id: '01950000-0000-7000-a000-000000000001',
              deliveryPointId: null,
              lat: 21.11,
              lng: -101.63,
              orderCount: 1,
              customerCount: 1,
              orderIds: ['01950000-0000-7000-8000-000000000011'],
              jointDelivery: false,
              earliestDeliveryDate: today,
              etaSeconds: 1800,
              distanceMeters: 24600,
              orders: [
                {
                  id: '01950000-0000-7000-8000-000000000011',
                  erpFolio: 'F-1035',
                  customerId: '01950000-0000-7000-9000-000000000011',
                  customerNameSnapshot: 'Materiales Pérez',
                  deliveryAddressSnapshot: 'Blvd. Tula 1200',
                  deliveryLat: 21.11,
                  deliveryLng: -101.63,
                  contactPhone: '477 123 4567',
                  deliveryWindowText: '09:00 a 14:00',
                  jointDeliveryGroupId: null,
                  probableDeliveryDate: today,
                  status: 'capturado',
                },
              ],
              reservation: null,
              activeTrip: null,
            },
          ],
          overdue: [],
          suggestedPairs: [],
          counts: { today: 1, upcoming: 0, overdue: 0 },
        });
      }
      return jsonResponse({}, 404);
    });

    renderWithRoute('/despacho');
    await screen.findByText('Materiales Pérez');

    expect(screen.getByRole('tab', { name: /Envíos/ })).toBeInTheDocument();
    expect(screen.getByTestId('dispatch-today-count')).toHaveTextContent('1');
    expect(screen.queryByRole('button', { name: 'Unir en una parada' })).not.toBeInTheDocument();
  });

  it('allows admin to toggle sidebar, handle LAST_ACTIVE_ADMIN_PROTECTED alert, and configure company coordinates', async () => {
    const users = [
      {
        id: '01950000-0000-7000-8000-000000000010',
        username: 'r.salazar',
        fullName: 'Roberto Salazar',
        role: 'administrador',
        status: 'active',
        mustChangePassword: false,
        createdAt: '2026-12-07T00:00:00.000Z',
        updatedAt: '2026-12-07T00:00:00.000Z',
      },
    ];
    let company = {
      legalName: '',
      tradeName: '',
      rfc: null as string | null,
      phone: null as string | null,
      addressText: '',
      distCenterLat: null as number | null,
      distCenterLng: null as number | null,
      distCenterUpdatedAt: null as string | null,
      updatedAt: '2026-12-07T00:00:00.000Z',
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.endsWith('/auth/me')) {
        return jsonResponse({
          user: {
            id: users[0]!.id,
            username: 'r.salazar',
            fullName: 'Roberto Salazar',
            role: 'administrador',
            mustChangePassword: false,
          },
          companyConfigured: company.distCenterLat !== null,
          distributionCenter:
            company.distCenterLat !== null
              ? { lat: company.distCenterLat, lng: company.distCenterLng }
              : null,
        });
      }
      if (url.includes('/admin/users') && method === 'GET') {
        return jsonResponse({ items: users, nextCursor: null });
      }
      if (url.includes('/admin/users/') && method === 'PATCH') {
        return jsonResponse(
          {
            code: 'LAST_ACTIVE_ADMIN_PROTECTED',
            message: 'No puedes desactivar al último administrador activo de la instalación.',
          },
          409,
        );
      }
      if (url.endsWith('/admin/company') && method === 'GET') {
        return jsonResponse(company);
      }
      if (url.endsWith('/admin/company') && method === 'PUT') {
        const body = JSON.parse(String(init?.body ?? '{}')) as typeof company;
        company = {
          ...company,
          ...body,
          distCenterUpdatedAt: '2026-12-07T01:00:00.000Z',
        };
        return jsonResponse(company);
      }
      if (url.endsWith('/admin/seguimiento') && method === 'GET') {
        // La pantalla de empresa monta el corralón y los parámetros: sin esta
        // lectura, la tarjeta declararía un error de carga ajeno a la prueba.
        return jsonResponse({
          corralon: null,
          settings: {
            corridorWidthM: 500,
            stopRadiusM: 150,
            corralonExpectedArrival: '20:00',
            corralonToleranceMinutes: 90,
            verdictMinCoverage: 0.8,
            verdictReconciliationHours: 72,
            deviceCityRadiusKm: 100,
            deviceGatePhase: 'fase_1',
            updatedAt: null,
            updatedByName: null,
          },
        });
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderWithRoute('/admin/cuentas');

    await screen.findByText('r.salazar');
    const sidebar = screen.getByLabelText('Menú de administración');
    expect(sidebar).toHaveStyle({ width: '205px' });
    await user.click(screen.getByLabelText('Alternar barra lateral'));
    expect(sidebar).toHaveStyle({ width: '0px' });
    await user.click(screen.getByLabelText('Alternar barra lateral'));

    await user.click(screen.getByRole('button', { name: 'Desactivar' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/último administrador activo/i);
    });

    await user.click(screen.getByRole('link', { name: 'Empresa y centro' }));
    await screen.findByText('Empresa y centro de distribución');
    expect(screen.getByText(/Centro de distribución sin configurar/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText('Razón social *'), 'Materiales del Bajío SA');
    await user.type(
      screen.getByLabelText('Nombre comercial / centro de distribución *'),
      'Matriz Norte',
    );
    await user.type(screen.getByLabelText('Domicilio de referencia *'), 'Blvd Aeropuerto Km 3');
    await user.type(screen.getByLabelText('Latitud del centro *'), '21.10421');
    await user.type(screen.getByLabelText('Longitud del centro *'), '-101.62184');
    await user.click(screen.getByRole('button', { name: 'Guardar empresa y pin' }));

    await screen.findByText('Empresa y centro de distribución guardados.');
    expect(screen.getByText('Configurado')).toBeInTheDocument();
  });

  it('redirects to /login with expired-session banner when change-password receives 401 UNAUTHORIZED, and keeps user on /cambiar-clave on INVALID_CURRENT_PASSWORD', async () => {
    let attempt = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) {
        return jsonResponse({
          user: {
            id: '01950000-0000-7000-8000-000000000003',
            username: 'c.mendoza',
            fullName: 'Carla Mendoza',
            role: 'vendedor',
            mustChangePassword: true,
          },
          companyConfigured: false,
          distributionCenter: null,
        });
      }
      if (url.endsWith('/auth/change-password')) {
        attempt += 1;
        if (attempt === 1) {
          return jsonResponse(
            {
              code: 'INVALID_CURRENT_PASSWORD',
              message: 'La contraseña actual es incorrecta.',
            },
            401,
          );
        }
        return jsonResponse(
          {
            code: 'UNAUTHORIZED',
            message: 'Tu sesión expiró o fue revocada.',
          },
          401,
        );
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderWithRoute('/cambiar-clave');

    await screen.findByText('Define tu nueva contraseña');
    await user.type(screen.getByLabelText('Contraseña temporal / actual'), 'WrongTemp123!');
    await user.type(screen.getByLabelText('Nueva contraseña'), 'Ferreteria2026!');
    await user.type(screen.getByLabelText('Confirmar nueva contraseña'), 'Ferreteria2026!');
    await user.click(screen.getByRole('button', { name: 'Guardar contraseña y continuar' }));

    await screen.findByRole('alert');
    expect(screen.getByRole('alert')).toHaveTextContent(/incorrecta/i);
    expect(screen.getByText('Define tu nueva contraseña')).toBeInTheDocument();

    // Second submit gets 401 UNAUTHORIZED -> redirects to /login with sessionExpired banner
    await user.click(screen.getByRole('button', { name: 'Guardar contraseña y continuar' }));
    await screen.findByText('Iniciar sesión');
    expect(screen.getByRole('status')).toHaveTextContent(/sesión cerró/i);
  });

  it('zero-pads generated temporary passwords and formats err.fields validation messages', async () => {
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((arr) => {
      if (arr instanceof Uint32Array) {
        arr[0] = 7;
        arr[1] = 42;
      }
      return arr;
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.endsWith('/auth/me')) {
        return jsonResponse({
          user: {
            id: '01950000-0000-7000-8000-000000000010',
            username: 'r.salazar',
            fullName: 'Roberto Salazar',
            role: 'administrador',
            mustChangePassword: false,
          },
          companyConfigured: true,
          distributionCenter: { lat: 21.1, lng: -101.6 },
        });
      }
      if (url.includes('/admin/users') && method === 'GET') {
        return jsonResponse({ items: [], nextCursor: null });
      }
      if (url.endsWith('/admin/users') && method === 'POST') {
        return jsonResponse(
          {
            code: 'VALIDATION_ERROR',
            message: 'Datos de entrada inválidos.',
            fields: { username: ['Solo se permiten letras, números, puntos, guiones y guion bajo.'] },
          },
          400,
        );
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderWithRoute('/admin/cuentas');

    await user.click(await screen.findByRole('button', { name: '+ Nueva cuenta' }));
    const tempInput = screen.getByLabelText(
      /Contraseña temporal inicial/i,
    ) as HTMLInputElement;
    expect(tempInput.value).toBe('GK-0007-0042!');
    expect(tempInput.value.length).toBe(13);

    await user.type(screen.getByLabelText('Username único *'), 'bad user!');
    await user.type(screen.getByLabelText('Nombre completo *'), 'Usuario Prueba');
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));

    await screen.findByRole('alert');
    expect(screen.getByRole('alert')).toHaveTextContent(
      /Datos de entrada inválidos\. \(Solo se permiten letras/,
    );
  });

  it('activates SVG fallback in AdminCompanyPage on Google Maps onError and avoids showing simultaneous success/error banners', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-key');
    vi.resetModules();

    vi.doMock('@vis.gl/react-google-maps', () => ({
      APIProvider: ({
        children,
        onError,
      }: {
        children: React.ReactNode;
        onError?: (err: unknown) => void;
      }) => (
        <div data-testid="admin-mock-api">
          <button
            type="button"
            data-testid="trigger-admin-maps-error"
            onClick={() => onError?.(new Error('Maps load failure'))}
          >
            Trigger Maps error
          </button>
          {children}
        </div>
      ),
      Map: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
      AdvancedMarker: () => <div />,
    }));

    let meCalls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.endsWith('/auth/me')) {
        meCalls += 1;
        if (meCalls > 1) {
          return jsonResponse({ code: 'INTERNAL_ERROR', message: 'Error refrescando sesión.' }, 500);
        }
        return jsonResponse({
          user: {
            id: '01950000-0000-7000-8000-000000000010',
            username: 'r.salazar',
            fullName: 'Roberto Salazar',
            role: 'administrador',
            mustChangePassword: false,
          },
          companyConfigured: true,
          distributionCenter: { lat: 21.1, lng: -101.6 },
        });
      }
      if (url.endsWith('/admin/company') && method === 'GET') {
        return jsonResponse({
          legalName: 'Materiales SA',
          tradeName: 'Matriz',
          rfc: null,
          phone: null,
          addressText: 'Blvd Centro 1',
          distCenterLat: 21.12,
          distCenterLng: -101.68,
        });
      }
      if (url.endsWith('/admin/company') && method === 'PUT') {
        return jsonResponse({
          legalName: 'Materiales SA',
          tradeName: 'Matriz',
          rfc: null,
          phone: null,
          addressText: 'Blvd Centro 1',
          distCenterLat: 21.14,
          distCenterLng: -101.65,
        });
      }
      if (url.endsWith('/admin/seguimiento') && method === 'GET') {
        // El corralón y los parámetros se leen aparte; su franja no debe
        // confundirse con la de la empresa.
        return jsonResponse({
          corralon: null,
          settings: {
            corridorWidthM: 500,
            stopRadiusM: 150,
            corralonExpectedArrival: '20:00',
            corralonToleranceMinutes: 90,
            verdictMinCoverage: 0.8,
            verdictReconciliationHours: 72,
            deviceCityRadiusKm: 100,
            deviceGatePhase: 'fase_1',
            updatedAt: null,
            updatedByName: null,
          },
        });
      }
      return jsonResponse({}, 404);
    });

    const { AuthProvider: FreshAuthProvider } = await import('../src/auth/AuthContext.js');
    const { AppRoutes: FreshAppRoutes } = await import('../src/App.js');
    const user = userEvent.setup();

    window.history.pushState({}, '', '/admin/empresa');
    render(
      <FreshAuthProvider>
        <MemoryRouter initialEntries={['/admin/empresa']}>
          <FreshAppRoutes />
        </MemoryRouter>
      </FreshAuthProvider>,
    );

    // La pantalla monta dos mapas —el del centro y el del corralón— y el doble
    // de `APIProvider` pinta un disparador por cada uno: se pulsa el del centro.
    const triggers = await screen.findAllByTestId('trigger-admin-maps-error');
    await user.click(triggers[0]!);
    await screen.findByTestId('company-fallback-map');

    // `gm_authFailure` es el aviso global de Google Maps: el manejador de la
    // página encadena el del bloque de pin, así que ambos caen al respaldo.
    const win = window as unknown as { gm_authFailure?: () => void };
    act(() => {
      win.gm_authFailure?.();
    });
    await screen.findByTestId('map-fallback');

    await user.click(screen.getByRole('button', { name: 'Guardar empresa y pin' }));
    await screen.findByRole('alert');
    // La franja de la empresa se acota a su mensaje: la pantalla monta además
    // el corralón y los parámetros, que tienen su propia franja.
    expect(
      screen.queryByText('Empresa y centro de distribución guardados.'),
    ).not.toBeInTheDocument();

    vi.doUnmock('@vis.gl/react-google-maps');
    vi.unstubAllEnvs();
  });
});
