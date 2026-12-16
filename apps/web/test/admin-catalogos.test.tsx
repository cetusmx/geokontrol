import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom';
import type {
  AdminAssistant,
  AdminCatalogs,
  AdminDispatchSettings,
  AdminFuelStation,
  AdminOperator,
  AdminUnit,
  AdminWarehouse,
  Role,
} from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';
import { formatLastChange } from '../src/lib/datetime.js';

const ADMIN_ID = '01950000-0000-7000-8000-000000000001';
const ISO = '2026-12-09T20:32:00.000Z';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

let sequence = 0;
function nextId(prefix: string): string {
  sequence += 1;
  return `01950000-0000-7000-${prefix}000-${String(sequence).padStart(12, '0')}`;
}

function makeUnit(overrides: Partial<AdminUnit> & { code: string }): AdminUnit {
  return {
    id: overrides.id ?? nextId('a'),
    code: overrides.code,
    plate: overrides.plate ?? null,
    isActive: overrides.isActive ?? true,
    updatedAt: overrides.updatedAt ?? ISO,
    updatedByName: overrides.updatedByName ?? 'r.ortega',
  };
}

function makeOperator(
  overrides: Partial<AdminOperator> & { fullName: string },
): AdminOperator {
  return {
    id: overrides.id ?? nextId('b'),
    fullName: overrides.fullName,
    phone: overrides.phone ?? null,
    isActive: overrides.isActive ?? true,
    updatedAt: overrides.updatedAt ?? ISO,
    updatedByName: overrides.updatedByName ?? 'r.ortega',
  };
}

function makeAssistant(
  overrides: Partial<AdminAssistant> & { fullName: string },
): AdminAssistant {
  return {
    id: overrides.id ?? nextId('c'),
    fullName: overrides.fullName,
    isActive: overrides.isActive ?? true,
    updatedAt: overrides.updatedAt ?? ISO,
    updatedByName: overrides.updatedByName ?? 'r.ortega',
  };
}

function makeFuelStation(overrides: Partial<AdminFuelStation> & { name: string }): AdminFuelStation {
  return {
    id: overrides.id ?? nextId('d'),
    name: overrides.name,
    lat: overrides.lat ?? 21.123456,
    lng: overrides.lng ?? -101.680112,
    isActive: overrides.isActive ?? true,
    updatedAt: overrides.updatedAt ?? ISO,
    updatedByName: overrides.updatedByName ?? 'r.ortega',
  };
}

function makeWarehouse(overrides: Partial<AdminWarehouse> & { name: string }): AdminWarehouse {
  return {
    id: overrides.id ?? nextId('e'),
    name: overrides.name,
    lat: overrides.lat ?? 21.1308,
    lng: overrides.lng ?? -101.6905,
    loadingMinutes: overrides.loadingMinutes ?? 30,
    isActive: overrides.isActive ?? true,
    updatedAt: overrides.updatedAt ?? ISO,
    updatedByName: overrides.updatedByName ?? 'r.ortega',
  };
}

function makeCatalogs(overrides: Partial<AdminCatalogs> = {}): AdminCatalogs {
  return {
    units: [],
    operators: [],
    assistants: [],
    fuelStations: [],
    warehouses: [],
    settings: {
      stopServiceMinutes: 15,
      dispatchReservationMinutes: 20,
      updatedAt: null,
      updatedByName: null,
    },
    ...overrides,
  };
}

function makeSettings(overrides: Partial<AdminDispatchSettings> = {}): AdminDispatchSettings {
  return {
    stopServiceMinutes: overrides.stopServiceMinutes ?? 15,
    dispatchReservationMinutes: overrides.dispatchReservationMinutes ?? 20,
    updatedAt: overrides.updatedAt ?? null,
    updatedByName: overrides.updatedByName ?? null,
  };
}

interface WriteResult {
  status: number;
  body: unknown;
}

interface RecordedCall {
  url: string;
  method: string;
  body: unknown;
}

interface MockOptions {
  role?: Role;
  catalogs?: AdminCatalogs;
  /** Falla las primeras N lecturas de `/admin/catalogos` para probar `Reintentar`. */
  failCatalogLoads?: number;
  onCreate?: (
    list: string,
    body: Record<string, unknown>,
  ) => WriteResult | Promise<WriteResult>;
  onUpdate?: (
    list: string,
    id: string,
    body: Record<string, unknown>,
  ) => WriteResult | Promise<WriteResult>;
  /** `PUT /admin/catalogos/parametros`. */
  onSaveSettings?: (body: Record<string, unknown>) => WriteResult | Promise<WriteResult>;
}

function setupFetch(options: MockOptions = {}) {
  const calls: RecordedCall[] = [];
  let remainingLoadFailures = options.failCatalogLoads ?? 0;

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    calls.push({ url, method, body });

    if (url.endsWith('/auth/me')) {
      return jsonResponse({
        user: {
          id: ADMIN_ID,
          username: 'r.ortega',
          fullName: 'R. Ortega',
          role: options.role ?? 'administrador',
          mustChangePassword: false,
        },
        companyConfigured: true,
        distributionCenter: { lat: 21.10421, lng: -101.62184 },
      });
    }

    if (url.includes('/admin/combustible/referencias') && method === 'GET') {
      return jsonResponse({ items: [] });
    }

    if (url.includes('/admin/catalogos')) {
      const tail = (url.split('/admin/catalogos')[1] ?? '').split('?')[0]!;
      const segments = tail.split('/').filter(Boolean);

      if (method === 'GET' && segments.length === 0) {
        if (remainingLoadFailures > 0) {
          remainingLoadFailures -= 1;
          return jsonResponse(
            { code: 'INTERNAL_ERROR', message: 'No se pudieron cargar los catálogos.' },
            500,
          );
        }
        return jsonResponse(options.catalogs ?? makeCatalogs());
      }

      const list = segments[0] ?? '';
      const id = segments[1];
      if (method === 'PUT' && list === 'parametros' && !id) {
        const result = options.onSaveSettings
          ? await options.onSaveSettings(body ?? {})
          : { status: 200, body: makeSettings() };
        return jsonResponse(result.body, result.status);
      }
      if (method === 'POST') {
        const result = options.onCreate
          ? await options.onCreate(list, body ?? {})
          : { status: 201, body: {} };
        return jsonResponse(result.body, result.status);
      }
      if (method === 'PATCH' && id) {
        const result = options.onUpdate
          ? await options.onUpdate(list, id, body ?? {})
          : { status: 200, body: {} };
        return jsonResponse(result.body, result.status);
      }
    }

    if (url.includes('/dispatch/shipments')) {
      return jsonResponse({
        items: [],
        overdue: [],
        suggestedPairs: [],
        counts: { today: 0, upcoming: 0, overdue: 0 },
      });
    }
    if (url.includes('/dispatch/catalogs')) {
      return jsonResponse(makeCatalogs());
    }
    if (url.includes('/dispatch/trips')) {
      return jsonResponse({ items: [], counts: { total: 0 }, nextCursor: null });
    }
    if (url.includes('/dispatch/board')) {
      return jsonResponse({
        pendingCancellations: [],
        notStarted: [],
        serverTime: new Date().toISOString(),
      });
    }

    return jsonResponse({}, 404);
  });

  return {
    calls,
    posts(list: string) {
      return calls.filter(
        (call) => call.method === 'POST' && call.url.includes(`/admin/catalogos/${list}`),
      );
    },
    patches(list: string) {
      return calls.filter(
        (call) => call.method === 'PATCH' && call.url.includes(`/admin/catalogos/${list}/`),
      );
    },
    /** `PUT` de los parámetros del despacho. */
    puts() {
      return calls.filter(
        (call) =>
          call.method === 'PUT' && call.url.includes('/admin/catalogos/parametros'),
      );
    },
  };
}

function renderRoute(route: string) {
  window.history.pushState({}, '', route);
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={[route]}>
        <AppRoutes />
      </MemoryRouter>
    </AuthProvider>,
  );
}

function rowElements(): HTMLElement[] {
  return screen.getAllByTestId(/^catalog-row-/);
}

/** Rect del mapa de respaldo: jsdom siempre devuelve ceros sin este doble. */
function mockSvgRect(width: number, height: number): void {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    toJSON: () => ({}),
  } as DOMRect);
}

/**
 * Campos de `Parámetros del despacho` una vez terminó la carga: con la lectura
 * en curso los campos están deshabilitados y vacíos.
 */
async function loadedParams() {
  const service = await screen.findByLabelText<HTMLInputElement>(
    /^Tiempo de servicio por parada/,
  );
  await waitFor(() => expect(service).toBeEnabled());
  await waitFor(() => expect(service.value).not.toBe(''));
  return {
    service,
    reservation: screen.getByLabelText<HTMLInputElement>(/^Plazo de la reserva del armado/),
    save: screen.getByRole('button', { name: 'Guardar parámetros' }),
  };
}

describe('E09-S1 catálogos operativos (web)', () => {
  beforeEach(() => {
    sequence = 0;
    vi.restoreAllMocks();
  });

  it('redirige /admin/catalogos a unidades con conteos por pestaña y la barra activas/inactivas', async () => {
    const catalogs = makeCatalogs({
      units: [
        makeUnit({ code: 'U-01' }),
        makeUnit({ code: 'U-02' }),
        makeUnit({ code: 'U-03', isActive: false, updatedByName: 'a.gutierrez' }),
      ],
      operators: [makeOperator({ fullName: 'Ana Torres' })],
      assistants: [makeAssistant({ fullName: 'Miriam Cruz' })],
      fuelStations: [makeFuelStation({ name: 'Pemex Aeropuerto' })],
      warehouses: [makeWarehouse({ name: 'Bodega Norte' })],
    });
    setupFetch({ catalogs });

    renderRoute('/admin/catalogos');

    const tablist = await screen.findByRole('tablist', { name: 'Catálogos operativos' });
    expect(tablist).toBeInTheDocument();

    const unidadesTab = await screen.findByRole('tab', { name: 'Unidades 3' });
    expect(unidadesTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Operadores 1' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Ayudantes 1' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Gasolineras 1' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Almacenes 1' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Parámetros del despacho' })).toBeInTheDocument();

    expect(screen.getByText('2 activas · 1 inactiva')).toBeInTheDocument();
    expect(screen.getByText('Inactiva')).toBeInTheDocument();
    expect(
      within(rowElements()[2]!).getByRole('button', { name: 'Reactivar' }),
    ).toBeInTheDocument();

    // La entrada de navegación existe para el administrador.
    expect(screen.getByRole('link', { name: 'Catálogos operativos' })).toBeInTheDocument();
  });

  it('ordena unidades por código ascendente y deja la inactiva en la misma tabla', async () => {
    setupFetch({ catalogs: makeCatalogs({ units: [makeUnit({ code: 'U-2' }), makeUnit({ code: 'U-10' })] }) });

    renderRoute('/admin/catalogos/unidades');
    await screen.findByRole('tab', { name: 'Unidades 2' });

    const rows = rowElements();
    expect(within(rows[0]!).getByText('U-10')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('U-2')).toBeInTheDocument();
  });

  it('muestra la franja de error de carga y reintenta la lectura', async () => {
    const user = userEvent.setup();
    setupFetch({
      catalogs: makeCatalogs({ units: [makeUnit({ code: 'U-01' })] }),
      failCatalogLoads: 1,
    });

    renderRoute('/admin/catalogos/unidades');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No se pudieron cargar los catálogos.');
    // El panel distingue la carga fallida de la carga en curso.
    expect(screen.getByText('Sin datos: no se pudieron cargar.')).toBeInTheDocument();
    expect(screen.queryByText('Cargando…')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('tab', { name: 'Unidades 1' })).toBeInTheDocument();
    expect(await screen.findByText('U-01')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('cierra el alta al editar otra fila y deja un solo formulario abierto', async () => {
    const user = userEvent.setup();
    setupFetch({
      catalogs: makeCatalogs({ units: [makeUnit({ code: 'U-01', plate: 'JHM-1' })] }),
    });

    renderRoute('/admin/catalogos/unidades');
    await screen.findByRole('tab', { name: 'Unidades 1' });

    await user.click(screen.getByRole('button', { name: '+ Nueva unidad' }));
    expect(screen.getByRole('heading', { name: 'Nueva unidad' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Editar' }));

    expect(screen.queryByRole('heading', { name: 'Nueva unidad' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Editar unidad/ })).toBeInTheDocument();
    expect(screen.getAllByLabelText(/^Código/)).toHaveLength(1);
    expect((screen.getByLabelText(/^Código/) as HTMLInputElement).value).toBe('U-01');
  });

  it('muestra el vacío de ayudantes con su consecuencia y el alta del primero', async () => {
    const user = userEvent.setup();
    setupFetch({ catalogs: makeCatalogs({ assistants: [] }) });

    renderRoute('/admin/catalogos/ayudantes');

    expect(await screen.findByText('Sin ayudantes en el catálogo.')).toBeInTheDocument();
    expect(
      screen.getByText(
        'El supervisor no puede sumar ayudantes a un viaje hasta que exista al menos uno.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Ayudantes 0' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '+ Dar de alta el primer ayudante' }));
    expect(screen.getByRole('heading', { name: 'Nuevo ayudante' })).toBeInTheDocument();
  });

  it('da de alta una unidad en línea, enfoca el primer campo y sube el conteo', async () => {
    const user = userEvent.setup();
    const calls = setupFetch({
      catalogs: makeCatalogs({ units: [makeUnit({ code: 'U-01' })] }),
      onCreate: (list, body) => {
        expect(list).toBe('unidades');
        return {
          status: 201,
          body: makeUnit({
            code: String(body.code),
            plate: (body.plate as string | null) ?? null,
            updatedByName: 'R. Ortega',
          }),
        };
      },
    });

    renderRoute('/admin/catalogos/unidades');
    await screen.findByRole('tab', { name: 'Unidades 1' });

    await user.click(screen.getByRole('button', { name: '+ Nueva unidad' }));

    const codeInput = screen.getByLabelText(/^Código/);
    expect(codeInput).toHaveFocus();

    await user.type(codeInput, 'U-05');
    await user.type(screen.getByLabelText(/^Placa/), 'JHM-3350-D');
    await user.click(screen.getByRole('button', { name: 'Guardar unidad' }));

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('Unidad U-05 creada.');
    expect(screen.getByRole('tab', { name: 'Unidades 2' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Código/)).not.toBeInTheDocument();
    expect(within(rowElements()[1]!).getByText('JHM-3350-D')).toBeInTheDocument();
    expect(calls.posts('unidades')).toHaveLength(1);
  });

  it('guarda una edición de unidad y actualiza la fila en su lugar', async () => {
    const user = userEvent.setup();
    const unit = makeUnit({ code: 'U-01', plate: 'JHM-1' });
    const calls = setupFetch({
      catalogs: makeCatalogs({ units: [unit] }),
      onUpdate: (list, id, body) => {
        expect(list).toBe('unidades');
        expect(id).toBe(unit.id);
        expect(body).toEqual({ code: 'U-05', plate: 'JHM-9' });
        return {
          status: 200,
          body: { ...unit, code: 'U-05', plate: 'JHM-9', updatedByName: 'R. Ortega' },
        };
      },
    });

    renderRoute('/admin/catalogos/unidades');
    await screen.findByRole('tab', { name: 'Unidades 1' });

    await user.click(screen.getByRole('button', { name: 'Editar' }));
    const codeInput = await screen.findByLabelText(/^Código/);
    await user.clear(codeInput);
    await user.type(codeInput, 'U-05');
    const plateInput = screen.getByLabelText(/^Placa/);
    await user.clear(plateInput);
    await user.type(plateInput, 'JHM-9');
    await user.click(screen.getByRole('button', { name: 'Guardar unidad' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Unidad U-05 actualizada.');
    expect(calls.patches('unidades')).toHaveLength(1);
    expect(within(rowElements()[0]!).getByText('U-05')).toBeInTheDocument();
  });

  it('da de alta un operador con y sin teléfono', async () => {
    const user = userEvent.setup();
    const calls = setupFetch({
      catalogs: makeCatalogs(),
      onCreate: (list, body) => {
        expect(list).toBe('operadores');
        return {
          status: 201,
          body: makeOperator({
            fullName: String(body.fullName),
            phone: (body.phone as string | null) ?? null,
          }),
        };
      },
    });

    renderRoute('/admin/catalogos/operadores');
    await screen.findByRole('tab', { name: 'Operadores 0' });

    await user.click(screen.getByRole('button', { name: '+ Nuevo operador' }));
    await user.type(screen.getByLabelText(/^Nombre completo/), 'Luis Ramírez');
    await user.type(screen.getByLabelText(/^Teléfono/), '477 555 1122');
    await user.click(screen.getByRole('button', { name: 'Guardar operador' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Operador Luis Ramírez creado.');

    await user.click(screen.getByRole('button', { name: '+ Nuevo operador' }));
    await user.type(screen.getByLabelText(/^Nombre completo/), 'Sin Teléfono');
    await user.click(screen.getByRole('button', { name: 'Guardar operador' }));
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('Operador Sin Teléfono creado.'),
    );

    expect(calls.posts('operadores')).toHaveLength(2);
    expect(calls.posts('operadores')[0]!.body).toEqual({
      fullName: 'Luis Ramírez',
      phone: '477 555 1122',
    });
    expect(calls.posts('operadores')[1]!.body).toEqual({
      fullName: 'Sin Teléfono',
      phone: null,
    });
    expect(screen.getByRole('tab', { name: 'Operadores 2' })).toBeInTheDocument();
  });

  it('da de alta un ayudante con solo el nombre', async () => {
    const user = userEvent.setup();
    const calls = setupFetch({
      catalogs: makeCatalogs(),
      onCreate: (list, body) => {
        expect(list).toBe('ayudantes');
        return { status: 201, body: makeAssistant({ fullName: String(body.fullName) }) };
      },
    });

    renderRoute('/admin/catalogos/ayudantes');
    await screen.findByRole('tab', { name: 'Ayudantes 0' });

    await user.click(screen.getByRole('button', { name: '+ Nuevo ayudante' }));
    await user.type(screen.getByLabelText(/^Nombre completo/), 'Jorge Salas');
    await user.click(screen.getByRole('button', { name: 'Guardar ayudante' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Ayudante Jorge Salas creado.');
    expect(calls.posts('ayudantes')[0]!.body).toEqual({ fullName: 'Jorge Salas' });
    expect(screen.getByRole('tab', { name: 'Ayudantes 1' })).toBeInTheDocument();
  });

  it('marca el campo cuando la API responde 400 con fields', async () => {
    const user = userEvent.setup();
    setupFetch({
      catalogs: makeCatalogs(),
      onCreate: () => ({
        status: 400,
        body: {
          code: 'VALIDATION_ERROR',
          message: 'Datos de entrada inválidos.',
          fields: { code: ['Ingresa el código de la unidad.'] },
        },
      }),
    });

    renderRoute('/admin/catalogos/unidades');
    await screen.findByRole('tab', { name: 'Unidades 0' });

    await user.click(screen.getByRole('button', { name: '+ Nueva unidad' }));
    await user.click(screen.getByRole('button', { name: 'Guardar unidad' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No se guardó la unidad: revisa los campos marcados.');
    const codeInput = screen.getByLabelText(/^Código/);
    expect(codeInput).toHaveAttribute('aria-invalid', 'true');
    const describedBy = codeInput.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)).toHaveTextContent(
      'Ingresa el código de la unidad.',
    );
  });

  it('muestra el último cambio con autor y hora', async () => {
    setupFetch({
      catalogs: makeCatalogs({
        units: [
          makeUnit({
            code: 'U-01',
            updatedByName: 'r.ortega',
            updatedAt: '2026-12-09T20:32:00.000Z',
          }),
        ],
      }),
    });

    renderRoute('/admin/catalogos/unidades');
    await screen.findByRole('tab', { name: 'Unidades 1' });

    expect(screen.getByText('r.ortega · 09-dic, 14:32')).toBeInTheDocument();
  });

  it('ordena por nombre con acentos y pinta el último cambio exacto', async () => {
    setupFetch({
      catalogs: makeCatalogs({
        operators: [
          makeOperator({
            fullName: 'Zoe Ramírez',
            updatedByName: 'r.ortega',
            updatedAt: '2026-12-09T20:32:00.000Z',
          }),
          makeOperator({ fullName: 'Ángel Ruiz', updatedByName: 'a.gutierrez' }),
        ],
      }),
    });

    renderRoute('/admin/catalogos/operadores');
    await screen.findByRole('tab', { name: 'Operadores 2' });

    const rows = rowElements();
    expect(within(rows[0]!).getByText('Ángel Ruiz')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Zoe Ramírez')).toBeInTheDocument();
    expect(screen.getByText('r.ortega · 09-dic, 14:32')).toBeInTheDocument();
  });

  it('formatLastChange resuelve el autor y las ausencias', () => {
    expect(formatLastChange('r.ortega', '2026-12-09T20:32:00.000Z')).toBe(
      'r.ortega · 09-dic, 14:32',
    );
    expect(formatLastChange(null, null)).toBe('—');
    expect(formatLastChange('r.ortega', null)).toBe('r.ortega');
    expect(formatLastChange('r.ortega', 'no-es-fecha')).toBe('r.ortega');
  });

  it('vuelve atrás y conserva la pestaña de la ruta', async () => {
    const user = userEvent.setup();
    const { calls } = setupFetch({
      catalogs: makeCatalogs({
        units: [makeUnit({ code: 'U-01' })],
        operators: [makeOperator({ fullName: 'Ana Torres' })],
      }),
    });

    const router = createMemoryRouter([{ path: '*', element: <AppRoutes /> }], {
      initialEntries: ['/admin/catalogos/unidades'],
    });
    render(
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>,
    );

    await screen.findByRole('tab', { name: 'Unidades 1' });
    await user.click(screen.getByRole('tab', { name: 'Operadores 1' }));
    expect(await screen.findByRole('heading', { name: 'Operadores' })).toBeInTheDocument();

    await act(async () => {
      await router.navigate(-1);
    });

    expect(await screen.findByRole('tab', { name: 'Unidades 1' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(
      calls.filter((call) => call.method === 'GET' && call.url.includes('/admin/catalogos')),
    ).toHaveLength(1);
  });

  it('mantiene el formulario abierto con el código culpable cuando el 409 lo rechaza', async () => {
    const user = userEvent.setup();
    setupFetch({
      catalogs: makeCatalogs({ units: [makeUnit({ code: 'U-01' })] }),
      onCreate: () => ({
        status: 409,
        body: {
          code: 'UNIT_CODE_TAKEN',
          message: 'El código U-01 ya existe en otra unidad.',
          fields: { code: ['El código U-01 ya existe en otra unidad.'] },
        },
      }),
    });

    renderRoute('/admin/catalogos/unidades');
    await screen.findByRole('tab', { name: 'Unidades 1' });

    await user.click(screen.getByRole('button', { name: '+ Nueva unidad' }));
    const codeInput = screen.getByLabelText(/^Código/);
    await user.type(codeInput, 'U-01');
    await user.type(screen.getByLabelText(/^Placa/), 'GTO-7742-B');
    await user.click(screen.getByRole('button', { name: 'Guardar unidad' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('El código U-01 ya existe en otra unidad.');
    expect(codeInput).toHaveAttribute('aria-invalid', 'true');
    const describedBy = codeInput.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)).toHaveTextContent(
      'El código U-01 ya existe en otra unidad.',
    );
    // El formulario sigue abierto y conserva la placa capturada.
    expect((codeInput as HTMLInputElement).value).toBe('U-01');
    expect((screen.getByLabelText(/^Placa/) as HTMLInputElement).value).toBe('GTO-7742-B');
  });

  it('mantiene la edición abierta cuando el 409 la rechaza', async () => {
    const user = userEvent.setup();
    const unit = makeUnit({ code: 'U-01', plate: 'JHM-1' });
    setupFetch({
      catalogs: makeCatalogs({ units: [unit, makeUnit({ code: 'U-02' })] }),
      onUpdate: () => ({
        status: 409,
        body: {
          code: 'UNIT_CODE_TAKEN',
          message: 'El código U-02 ya existe en otra unidad.',
          fields: { code: ['El código U-02 ya existe en otra unidad.'] },
        },
      }),
    });

    renderRoute('/admin/catalogos/unidades');
    await screen.findByRole('tab', { name: 'Unidades 2' });

    await user.click(screen.getAllByRole('button', { name: 'Editar' })[0]!);
    const codeInput = await screen.findByLabelText(/^Código/);
    await user.clear(codeInput);
    await user.type(codeInput, 'U-02');
    await user.click(screen.getByRole('button', { name: 'Guardar unidad' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'El código U-02 ya existe en otra unidad.',
    );
    expect((screen.getByLabelText(/^Código/) as HTMLInputElement).value).toBe('U-02');
  });

  it('reactiva una fila inactiva sin borrarla y actualiza el conteo', async () => {
    const user = userEvent.setup();
    const inactive = makeUnit({ code: 'U-01', isActive: false });
    const calls = setupFetch({
      catalogs: makeCatalogs({ units: [makeUnit({ code: 'U-02' }), inactive] }),
      onUpdate: (list, id, body) => {
        expect(list).toBe('unidades');
        expect(id).toBe(inactive.id);
        expect(body).toEqual({ isActive: true });
        return { status: 200, body: { ...inactive, isActive: true, updatedByName: 'R. Ortega' } };
      },
    });

    renderRoute('/admin/catalogos/unidades');
    await screen.findByRole('tab', { name: 'Unidades 2' });
    expect(screen.getByText('1 activa · 1 inactiva')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reactivar' }));

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('Unidad U-01 reactivada: vuelve al armado.');
    expect(screen.getByText('2 activas · 0 inactivas')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Desactivar' })).toHaveLength(2);
    expect(calls.patches('unidades')).toHaveLength(1);
  });

  it('desactiva una fila activa sin borrarla y la deja atenuada con Reactivar', async () => {
    const user = userEvent.setup();
    const active = makeUnit({ code: 'U-01' });
    const calls = setupFetch({
      catalogs: makeCatalogs({ units: [active] }),
      onUpdate: (list, id, body) => {
        expect(list).toBe('unidades');
        expect(id).toBe(active.id);
        expect(body).toEqual({ isActive: false });
        return { status: 200, body: { ...active, isActive: false, updatedByName: 'R. Ortega' } };
      },
    });

    renderRoute('/admin/catalogos/unidades');
    await screen.findByRole('tab', { name: 'Unidades 1' });
    expect(screen.getByText('1 activa · 0 inactivas')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Desactivar' }));

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent(
      'Unidad U-01 desactivada: el armado deja de ofrecerla. Un viaje abierto que la usa sigue cerrable.',
    );
    expect(screen.getByText('0 activas · 1 inactiva')).toBeInTheDocument();
    expect(screen.getByText('Inactiva')).toBeInTheDocument();
    expect(
      within(rowElements()[0]!).getByRole('button', { name: 'Reactivar' }),
    ).toBeInTheDocument();
    expect(calls.patches('unidades')).toHaveLength(1);
  });

  it('activa el botón de la fila con Enter sin abrir la edición', async () => {
    const user = userEvent.setup();
    const unit = makeUnit({ code: 'U-01' });
    const calls = setupFetch({
      catalogs: makeCatalogs({ units: [unit] }),
      onUpdate: (_list, id, body) => {
        expect(id).toBe(unit.id);
        expect(body).toEqual({ isActive: false });
        return { status: 200, body: { ...unit, isActive: false, updatedByName: 'R. Ortega' } };
      },
    });

    renderRoute('/admin/catalogos/unidades');
    await screen.findByRole('tab', { name: 'Unidades 1' });

    const deactivate = within(rowElements()[0]!).getByRole('button', { name: 'Desactivar' });
    deactivate.focus();
    await user.keyboard('{Enter}');

    expect(calls.patches('unidades')).toHaveLength(1);
    expect(screen.queryByRole('heading', { name: /Editar unidad/ })).not.toBeInTheDocument();
  });

  it('manda el fallo del toggle sólo a la franja', async () => {
    const user = userEvent.setup();
    setupFetch({
      catalogs: makeCatalogs({ units: [makeUnit({ code: 'U-01' })] }),
      onUpdate: () => ({
        status: 500,
        body: { code: 'INTERNAL_ERROR', message: 'No se pudo actualizar la unidad.' },
      }),
    });

    renderRoute('/admin/catalogos/unidades');
    await screen.findByRole('tab', { name: 'Unidades 1' });
    await user.click(screen.getByRole('button', { name: 'Desactivar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudo actualizar la unidad.',
    );
    expect(document.querySelector('[aria-invalid="true"]')).toBeNull();
  });

  it('recarga una pestaña por su ruta y cae a unidades con una ruta desconocida', async () => {
    setupFetch({
      catalogs: makeCatalogs({
        units: [makeUnit({ code: 'U-01' })],
        operators: [makeOperator({ fullName: 'Ana Torres', phone: '477 111 2222' })],
      }),
    });

    renderRoute('/admin/catalogos/operadores');
    expect(await screen.findByRole('tab', { name: 'Operadores 1' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(await screen.findByRole('heading', { name: 'Operadores' })).toBeInTheDocument();
    expect(screen.getByText('Ana Torres')).toBeInTheDocument();

    cleanup();
    renderRoute('/admin/catalogos/desconocida');
    expect(await screen.findByRole('tab', { name: 'Unidades 1' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('mueve el foco con las flechas, abre con Enter y cierra con Escape devolviendo el foco', async () => {
    const user = userEvent.setup();
    setupFetch({
      catalogs: makeCatalogs({
        units: [makeUnit({ code: 'U-01', plate: 'JHM-2481-A' })],
        operators: [makeOperator({ fullName: 'Ana Torres' })],
      }),
    });

    renderRoute('/admin/catalogos/unidades');
    const unidadesTab = await screen.findByRole('tab', { name: 'Unidades 1' });
    unidadesTab.focus();

    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Operadores 1' })).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(await screen.findByRole('tab', { name: 'Operadores 1' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(await screen.findByRole('heading', { name: 'Operadores' })).toBeInTheDocument();

    const row = rowElements()[0]!;
    row.focus();
    await user.keyboard('{Enter}');

    const nameInput = await screen.findByLabelText(/^Nombre completo/);
    expect(nameInput).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByLabelText(/^Nombre completo/)).not.toBeInTheDocument();
    expect(row).toHaveFocus();
  });

  it('envía una sola petición y deja los campos de solo lectura mientras guarda', async () => {
    const user = userEvent.setup();
    let release!: (result: WriteResult) => void;
    const calls = setupFetch({
      catalogs: makeCatalogs(),
      onCreate: () =>
        new Promise<WriteResult>((resolve) => {
          release = resolve;
        }),
    });

    renderRoute('/admin/catalogos/unidades');
    await screen.findByRole('tab', { name: 'Unidades 0' });

    await user.click(screen.getByRole('button', { name: '+ Nueva unidad' }));
    const codeInput = screen.getByLabelText(/^Código/);
    await user.type(codeInput, 'U-05');

    const save = screen.getByRole('button', { name: 'Guardar unidad' });
    await user.dblClick(save);

    expect(calls.posts('unidades')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Guardando…' })).toBeDisabled();
    expect(codeInput).toHaveAttribute('readonly');

    // Escape no cierra el formulario a mitad del guardado.
    await user.keyboard('{Escape}');
    expect(screen.getByLabelText(/^Código/)).toBeInTheDocument();

    release({ status: 201, body: makeUnit({ code: 'U-05', updatedByName: 'R. Ortega' }) });
    expect(await screen.findByRole('status')).toHaveTextContent('Unidad U-05 creada.');
  });

  it('no cierra el formulario nuevo con la respuesta tardía de otra fila', async () => {
    const user = userEvent.setup();
    let release!: (result: WriteResult) => void;
    setupFetch({
      catalogs: makeCatalogs({ units: [makeUnit({ code: 'U-01', plate: 'JHM-1' })] }),
      onCreate: () =>
        new Promise<WriteResult>((resolve) => {
          release = resolve;
        }),
    });

    renderRoute('/admin/catalogos/unidades');
    await screen.findByRole('tab', { name: 'Unidades 1' });

    await user.click(screen.getByRole('button', { name: '+ Nueva unidad' }));
    await user.type(screen.getByLabelText(/^Código/), 'U-05');
    await user.click(screen.getByRole('button', { name: 'Guardar unidad' }));

    await user.click(screen.getByRole('button', { name: 'Editar' }));
    expect(await screen.findByRole('heading', { name: /Editar unidad/ })).toBeInTheDocument();

    release({ status: 201, body: makeUnit({ code: 'U-05', updatedByName: 'R. Ortega' }) });

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /Editar unidad/ })).toBeInTheDocument(),
    );
    expect(screen.queryByRole('heading', { name: 'Nueva unidad' })).not.toBeInTheDocument();
  });

  it('conserva los valores y avisa cuando el servicio no responde', async () => {
    const user = userEvent.setup();
    let attempts = 0;
    setupFetch({
      catalogs: makeCatalogs(),
      onCreate: (_list, body) => {
        attempts += 1;
        if (attempts === 1) throw new TypeError('Failed to fetch');
        return {
          status: 201,
          body: makeUnit({ code: String(body.code), updatedByName: 'R. Ortega' }),
        };
      },
    });

    renderRoute('/admin/catalogos/unidades');
    await screen.findByRole('tab', { name: 'Unidades 0' });

    await user.click(screen.getByRole('button', { name: '+ Nueva unidad' }));
    const codeInput = screen.getByLabelText(/^Código/);
    await user.type(codeInput, 'U-05');
    await user.click(screen.getByRole('button', { name: 'Guardar unidad' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No se guardó: el servicio no respondió.');
    expect((codeInput as HTMLInputElement).value).toBe('U-05');
    expect(screen.getByRole('button', { name: 'Guardar unidad' })).toBeEnabled();

    // Reintentar con los mismos valores guarda sin recapturar.
    await user.click(screen.getByRole('button', { name: 'Guardar unidad' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Unidad U-05 creada.');
  });

  it('pide un segundo clic antes de cambiar de pestaña con cambios sin guardar', async () => {
    const user = userEvent.setup();
    setupFetch({
      catalogs: makeCatalogs({
        units: [makeUnit({ code: 'U-01' })],
        operators: [makeOperator({ fullName: 'Ana Torres' })],
      }),
    });

    renderRoute('/admin/catalogos/unidades');
    await screen.findByRole('tab', { name: 'Unidades 1' });

    await user.click(screen.getByRole('button', { name: '+ Nueva unidad' }));
    await user.type(screen.getByLabelText(/^Código/), 'U-09');

    await user.click(screen.getByRole('tab', { name: 'Operadores 1' }));

    expect(
      await screen.findByText(
        'Cambios sin guardar. Pulsa otra vez la pestaña para descartarlos.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Unidades 1' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect((screen.getByLabelText(/^Código/) as HTMLInputElement).value).toBe('U-09');

    await user.click(screen.getByRole('tab', { name: 'Operadores 1' }));

    expect(await screen.findByRole('heading', { name: 'Operadores' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Operadores 1' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(
      screen.queryByText('Cambios sin guardar. Pulsa otra vez la pestaña para descartarlos.'),
    ).not.toBeInTheDocument();
  });

  it('deja de pedir el segundo clic cuando el formulario vuelve a estar limpio', async () => {
    const user = userEvent.setup();
    setupFetch({
      catalogs: makeCatalogs({
        units: [makeUnit({ code: 'U-01' })],
        operators: [makeOperator({ fullName: 'Ana Torres' })],
      }),
    });

    renderRoute('/admin/catalogos/unidades');
    await screen.findByRole('tab', { name: 'Unidades 1' });

    await user.click(screen.getByRole('button', { name: '+ Nueva unidad' }));
    await user.type(screen.getByLabelText(/^Código/), 'U-09');
    await user.click(screen.getByRole('tab', { name: 'Operadores 1' }));
    expect(
      await screen.findByText(
        'Cambios sin guardar. Pulsa otra vez la pestaña para descartarlos.',
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(
      screen.queryByText('Cambios sin guardar. Pulsa otra vez la pestaña para descartarlos.'),
    ).not.toBeInTheDocument();
  });

  it('limpia la franja de resultado al cambiar de pestaña', async () => {
    const user = userEvent.setup();
    setupFetch({
      catalogs: makeCatalogs({
        units: [makeUnit({ code: 'U-01' })],
        operators: [makeOperator({ fullName: 'Ana Torres' })],
      }),
      onCreate: (_list, body) => ({
        status: 201,
        body: makeUnit({ code: String(body.code), updatedByName: 'R. Ortega' }),
      }),
    });

    renderRoute('/admin/catalogos/unidades');
    await screen.findByRole('tab', { name: 'Unidades 1' });

    await user.click(screen.getByRole('button', { name: '+ Nueva unidad' }));
    await user.type(screen.getByLabelText(/^Código/), 'U-05');
    await user.click(screen.getByRole('button', { name: 'Guardar unidad' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Unidad U-05 creada.');

    await user.click(screen.getByRole('tab', { name: 'Operadores 1' }));
    expect(await screen.findByRole('heading', { name: 'Operadores' })).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('muestra gasolineras editables con su pin, su estado y su último cambio', async () => {
    setupFetch({
      catalogs: makeCatalogs({
        fuelStations: [
          makeFuelStation({ name: 'Pemex Blvd. Aeropuerto' }),
          makeFuelStation({
            name: 'Gasolinera León Sur',
            lat: 21.098812,
            lng: -101.6743,
            isActive: false,
          }),
        ],
      }),
    });

    renderRoute('/admin/catalogos/gasolineras');

    expect(await screen.findByRole('heading', { name: 'Gasolineras' })).toBeInTheDocument();
    expect(await screen.findByText('21.123456, -101.680112')).toBeInTheDocument();
    expect(screen.getByText('21.098812, -101.674300')).toBeInTheDocument();
    expect(screen.getByText('1 activa · 1 inactiva')).toBeInTheDocument();
    expect(screen.getAllByText(/^r\.ortega · /)).toHaveLength(2);
    expect(screen.getByRole('button', { name: '+ Nueva gasolinera' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Editar' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Reactivar' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Desactivar' })).toHaveLength(1);
  });

  it('da de alta una gasolinera con el pin capturado en el respaldo del mapa', async () => {
    const user = userEvent.setup();
    mockSvgRect(700, 420);
    const calls = setupFetch({
      catalogs: makeCatalogs(),
      onCreate: (list, body) => {
        expect(list).toBe('gasolineras');
        return {
          status: 201,
          body: makeFuelStation({
            name: String(body.name),
            lat: Number(body.lat),
            lng: Number(body.lng),
            updatedByName: 'R. Ortega',
          }),
        };
      },
    });

    renderRoute('/admin/catalogos/gasolineras');
    await screen.findByRole('tab', { name: 'Gasolineras 0' });

    await user.click(screen.getByRole('button', { name: '+ Nueva gasolinera' }));
    await user.type(screen.getByLabelText(/^Nombre/), 'Pemex Salida a Silao');

    // Sin llave de Google se pinta el respaldo SVG y la franja arranca pendiente.
    const fallback = screen.getByTestId('map-fallback');
    expect(fallback).toHaveAttribute('aria-label', 'Mapa de respaldo del catálogo');
    expect(screen.getByText('Pendiente')).toBeInTheDocument();

    fireEvent.click(fallback, { clientX: 350, clientY: 210 });

    // El centro del mapa es el centro de distribución mientras no hay pin.
    expect((screen.getByLabelText(/^Latitud/) as HTMLInputElement).value).toBe('21.104210');
    expect((screen.getByLabelText(/^Longitud/) as HTMLInputElement).value).toBe('-101.621840');
    expect(screen.getByText('Capturado')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Guardar gasolinera' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Gasolinera Pemex Salida a Silao creada.',
    );
    expect(calls.posts('gasolineras')[0]!.body).toEqual({
      name: 'Pemex Salida a Silao',
      lat: 21.10421,
      lng: -101.62184,
    });
    expect(screen.getByRole('tab', { name: 'Gasolineras 1' })).toBeInTheDocument();
    expect(screen.getByText('21.104210, -101.621840')).toBeInTheDocument();
  });

  it('da de alta una gasolinera escribiendo latitud y longitud a mano', async () => {
    const user = userEvent.setup();
    const calls = setupFetch({
      catalogs: makeCatalogs(),
      onCreate: (_list, body) => ({
        status: 201,
        body: makeFuelStation({
          name: String(body.name),
          lat: Number(body.lat),
          lng: Number(body.lng),
          updatedByName: 'R. Ortega',
        }),
      }),
    });

    renderRoute('/admin/catalogos/gasolineras');
    await screen.findByRole('tab', { name: 'Gasolineras 0' });

    await user.click(screen.getByRole('button', { name: '+ Nueva gasolinera' }));
    await user.type(screen.getByLabelText(/^Nombre/), 'Diésel Carretera 45');
    fireEvent.change(screen.getByLabelText(/^Latitud/), { target: { value: '21.1502' } });
    fireEvent.change(screen.getByLabelText(/^Longitud/), { target: { value: '-101.7012' } });

    expect(screen.getByText('21.150200, -101.701200')).toBeInTheDocument();
    expect(screen.getByTestId('map-fallback-pin')).toHaveAttribute('data-captured', 'true');

    await user.click(screen.getByRole('button', { name: 'Guardar gasolinera' }));

    expect(await screen.findByRole('status')).toBeInTheDocument();
    expect(calls.posts('gasolineras')[0]!.body).toEqual({
      name: 'Diésel Carretera 45',
      lat: 21.1502,
      lng: -101.7012,
    });
  });

  it('no recentra el mapa: dos clics en el mismo punto devuelven la misma coordenada', async () => {
    const user = userEvent.setup();
    mockSvgRect(700, 420);
    setupFetch({ catalogs: makeCatalogs() });

    renderRoute('/admin/catalogos/gasolineras');
    await screen.findByRole('tab', { name: 'Gasolineras 0' });
    await user.click(screen.getByRole('button', { name: '+ Nueva gasolinera' }));

    const fallback = screen.getByTestId('map-fallback');
    fireEvent.click(fallback, { clientX: 525, clientY: 140 });
    const latInput = screen.getByLabelText(/^Latitud/) as HTMLInputElement;
    const lngInput = screen.getByLabelText(/^Longitud/) as HTMLInputElement;
    const first = { lat: latInput.value, lng: lngInput.value };
    // El encuadre sigue en el centro de distribución (21.10421, -101.62184).
    expect(first).toEqual({ lat: '21.117543', lng: '-101.596840' });

    // Segundo clic en el mismo píxel: sin reencuadre, mismas coordenadas.
    fireEvent.click(fallback, { clientX: 525, clientY: 140 });
    expect({ lat: latInput.value, lng: lngInput.value }).toEqual(first);
  });

  it('convierte el clic con el recorte del viewBox en un rectángulo que no es 5:3', async () => {
    const user = userEvent.setup();
    // 700×700: `slice` escala por 700/420 y recorta 233.3 px por lado.
    mockSvgRect(700, 700);
    setupFetch({ catalogs: makeCatalogs() });

    renderRoute('/admin/catalogos/gasolineras');
    await screen.findByRole('tab', { name: 'Gasolineras 0' });
    await user.click(screen.getByRole('button', { name: '+ Nueva gasolinera' }));

    // El borde izquierdo visible es el viewBox x=140, no x=0.
    fireEvent.click(screen.getByTestId('map-fallback'), { clientX: 0, clientY: 350 });

    expect((screen.getByLabelText(/^Latitud/) as HTMLInputElement).value).toBe('21.104210');
    expect((screen.getByLabelText(/^Longitud/) as HTMLInputElement).value).toBe('-101.651840');
    // El pin se dibuja con la misma coordenada capturada: 0.3 de span a la
    // izquierda del centro sobre 0.1 de longitud = 140 de 700 px.
    const marker = screen.getByTestId('map-fallback-pin');
    expect(marker).toHaveAttribute('data-pin', '21.104210,-101.651840');
    expect(marker).toHaveAttribute('transform', 'translate(140.0,210.0)');
  });

  it('mantiene el pin pendiente cuando la latitud está fuera de rango', async () => {
    const user = userEvent.setup();
    setupFetch({ catalogs: makeCatalogs() });

    renderRoute('/admin/catalogos/gasolineras');
    await screen.findByRole('tab', { name: 'Gasolineras 0' });
    await user.click(screen.getByRole('button', { name: '+ Nueva gasolinera' }));

    fireEvent.change(screen.getByLabelText(/^Latitud/), { target: { value: '95' } });
    fireEvent.change(screen.getByLabelText(/^Longitud/), { target: { value: '-101.65' } });

    // 95 no es una latitud válida: el pin no se considera capturado.
    expect(screen.getByText('Pendiente')).toBeInTheDocument();
    expect(screen.getByText('sin capturar')).toBeInTheDocument();
    expect(screen.getByTestId('map-fallback-pin')).toHaveAttribute('data-captured', 'false');
    expect(screen.queryByText('Capturado')).not.toBeInTheDocument();
  });

  it('pide el segundo clic cuando sólo se editó la longitud del pin', async () => {
    const user = userEvent.setup();
    setupFetch({
      catalogs: makeCatalogs({ warehouses: [makeWarehouse({ name: 'Bodega Norte' })] }),
    });

    renderRoute('/admin/catalogos/gasolineras');
    await screen.findByRole('tab', { name: 'Gasolineras 0' });
    await user.click(screen.getByRole('button', { name: '+ Nueva gasolinera' }));
    fireEvent.change(screen.getByLabelText(/^Longitud/), { target: { value: '-101.7' } });

    await user.click(screen.getByRole('tab', { name: 'Almacenes 1' }));

    expect(
      await screen.findByText(
        'Cambios sin guardar. Pulsa otra vez la pestaña para descartarlos.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Gasolineras 0' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('heading', { name: 'Nueva gasolinera' })).toBeInTheDocument();
    expect((screen.getByLabelText(/^Longitud/) as HTMLInputElement).value).toBe('-101.7');
  });

  it('mantiene el formulario abierto con el nombre cuando la API responde sin pin', async () => {
    const user = userEvent.setup();
    const calls = setupFetch({
      catalogs: makeCatalogs(),
      onCreate: () => ({
        status: 400,
        body: {
          code: 'VALIDATION_ERROR',
          message: 'Falta el pin: marca el punto en el mapa.',
          fields: { pin: ['Falta el pin: marca el punto en el mapa.'] },
        },
      }),
    });

    renderRoute('/admin/catalogos/gasolineras');
    await screen.findByRole('tab', { name: 'Gasolineras 0' });

    await user.click(screen.getByRole('button', { name: '+ Nueva gasolinera' }));
    const nameInput = screen.getByLabelText(/^Nombre/);
    await user.type(nameInput, 'Pemex Salida a Silao');
    await user.click(screen.getByRole('button', { name: 'Guardar gasolinera' }));

    // Sin coordenadas el cuerpo lleva `null`, nunca un 0 que pasaría el rango.
    expect(calls.posts('gasolineras')[0]!.body).toEqual({
      name: 'Pemex Salida a Silao',
      lat: null,
      lng: null,
    });

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Falta el pin: marca el punto en el mapa.');
    const latInput = screen.getByLabelText(/^Latitud/);
    expect(latInput).toHaveAttribute('aria-invalid', 'true');
    const describedBy = latInput.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)).toHaveTextContent(
      'Falta el pin: marca el punto en el mapa.',
    );
    // El formulario sigue abierto con el nombre y la franja dice Pendiente.
    expect((nameInput as HTMLInputElement).value).toBe('Pemex Salida a Silao');
    expect(screen.getByText('Pendiente')).toBeInTheDocument();
    expect(screen.getByText('sin capturar')).toBeInTheDocument();

    // Capturar el pin limpia la marca de inválido del bloque (E09-REQ-14).
    fireEvent.change(latInput, { target: { value: '21.15' } });
    expect(screen.getByLabelText(/^Latitud/)).not.toHaveAttribute('aria-invalid');
    // El párrafo del error desaparece del documento.
    expect(document.getElementById(describedBy!)).toBeNull();
    const lngInput = screen.getByLabelText(/^Longitud/);
    fireEvent.change(lngInput, { target: { value: '-101.65' } });
    expect(lngInput).not.toHaveAttribute('aria-invalid');
    expect(screen.getByText('Capturado')).toBeInTheDocument();
  });

  it('rechaza el alta de un almacén sin pin y el bloque muestra el error', async () => {
    const user = userEvent.setup();
    const calls = setupFetch({
      catalogs: makeCatalogs(),
      onCreate: () => ({
        status: 400,
        body: {
          code: 'VALIDATION_ERROR',
          message: 'Falta el pin: marca el punto en el mapa.',
          fields: { pin: ['Falta el pin: marca el punto en el mapa.'] },
        },
      }),
    });

    renderRoute('/admin/catalogos/almacenes');
    await screen.findByRole('tab', { name: 'Almacenes 0' });
    await user.click(screen.getByRole('button', { name: '+ Nuevo almacén' }));
    await user.type(screen.getByLabelText(/^Nombre/), 'Bodega Sin Pin');
    await user.click(screen.getByRole('button', { name: 'Guardar almacén' }));

    expect(calls.posts('almacenes')[0]!.body).toEqual({
      name: 'Bodega Sin Pin',
      lat: null,
      lng: null,
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Falta el pin: marca el punto en el mapa.',
    );
    const latInput = screen.getByLabelText(/^Latitud/);
    expect(latInput).toHaveAttribute('aria-invalid', 'true');
    const describedBy = latInput.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)).toHaveTextContent(
      'Falta el pin: marca el punto en el mapa.',
    );
    expect(screen.getByRole('heading', { name: 'Nuevo almacén' })).toBeInTheDocument();
  });

  it('edita una gasolinera con el pin precargado y envía sólo nombre y coordenadas', async () => {
    const user = userEvent.setup();
    const station = makeFuelStation({
      name: 'Pemex Centro',
      lat: 21.123456,
      lng: -101.680112,
    });
    const calls = setupFetch({
      catalogs: makeCatalogs({ fuelStations: [station] }),
      onUpdate: (list, id, body) => {
        expect(list).toBe('gasolineras');
        expect(id).toBe(station.id);
        expect(body).toEqual({ name: 'Pemex Centro', lat: 21.123456, lng: -101.680112 });
        return { status: 200, body: { ...station, updatedByName: 'R. Ortega' } };
      },
    });

    renderRoute('/admin/catalogos/gasolineras');
    await screen.findByRole('tab', { name: 'Gasolineras 1' });
    await user.click(screen.getByRole('button', { name: 'Editar' }));

    expect((await screen.findByLabelText(/^Nombre/)).value).toBe('Pemex Centro');
    expect((screen.getByLabelText(/^Latitud/) as HTMLInputElement).value).toBe('21.123456');
    expect((screen.getByLabelText(/^Longitud/) as HTMLInputElement).value).toBe('-101.680112');
    // La tabla y la franja del pin muestran la misma coordenada.
    expect(screen.getAllByText('21.123456, -101.680112')).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Guardar gasolinera' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Gasolinera Pemex Centro actualizada.',
    );
    expect(calls.patches('gasolineras')).toHaveLength(1);
  });

  it('muestra bajo el bloque el error de tipo que la API reporta en fields.lat', async () => {
    const user = userEvent.setup();
    setupFetch({
      catalogs: makeCatalogs(),
      onCreate: () => ({
        status: 400,
        body: {
          code: 'VALIDATION_ERROR',
          message: 'Datos de entrada inválidos.',
          fields: { lat: ['La latitud debe ser un número.'] },
        },
      }),
    });

    renderRoute('/admin/catalogos/gasolineras');
    await screen.findByRole('tab', { name: 'Gasolineras 0' });
    await user.click(screen.getByRole('button', { name: '+ Nueva gasolinera' }));
    await user.type(screen.getByLabelText(/^Nombre/), 'Pemex Loca');
    await user.click(screen.getByRole('button', { name: 'Guardar gasolinera' }));

    const latInput = screen.getByLabelText(/^Latitud/);
    expect(latInput).toHaveAttribute('aria-invalid', 'true');
    const describedBy = latInput.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)).toHaveTextContent(
      'La latitud debe ser un número.',
    );
  });

  it('no mueve el pin al hacer clic sobre el marcador ni sobre la nota del respaldo', async () => {
    const user = userEvent.setup();
    mockSvgRect(700, 420);
    setupFetch({ catalogs: makeCatalogs() });

    renderRoute('/admin/catalogos/gasolineras');
    await screen.findByRole('tab', { name: 'Gasolineras 0' });
    await user.click(screen.getByRole('button', { name: '+ Nueva gasolinera' }));

    const fallback = screen.getByTestId('map-fallback');
    fireEvent.click(fallback, { clientX: 525, clientY: 140 });
    const latInput = screen.getByLabelText(/^Latitud/) as HTMLInputElement;
    const lngInput = screen.getByLabelText(/^Longitud/) as HTMLInputElement;
    const captured = { lat: latInput.value, lng: lngInput.value };
    expect(captured).toEqual({ lat: '21.117543', lng: '-101.596840' });

    // El marcador detiene el clic: no vuelve a capturar.
    fireEvent.click(screen.getByTestId('map-fallback-pin'), { clientX: 100, clientY: 100 });
    expect({ lat: latInput.value, lng: lngInput.value }).toEqual(captured);

    // La nota tampoco mueve el pin.
    fireEvent.click(screen.getByText(/^Mapa aproximado:/), { clientX: 600, clientY: 380 });
    expect({ lat: latInput.value, lng: lngInput.value }).toEqual(captured);
  });

  it('no captura el pin con un clic mientras el guardado está en vuelo', async () => {
    const user = userEvent.setup();
    mockSvgRect(700, 420);
    let release!: (result: WriteResult) => void;
    setupFetch({
      catalogs: makeCatalogs(),
      onCreate: () =>
        new Promise<WriteResult>((resolve) => {
          release = resolve;
        }),
    });

    renderRoute('/admin/catalogos/gasolineras');
    await screen.findByRole('tab', { name: 'Gasolineras 0' });
    await user.click(screen.getByRole('button', { name: '+ Nueva gasolinera' }));
    await user.type(screen.getByLabelText(/^Nombre/), 'Pemex En Vuelo');
    fireEvent.change(screen.getByLabelText(/^Latitud/), { target: { value: '21.15' } });
    fireEvent.change(screen.getByLabelText(/^Longitud/), { target: { value: '-101.7' } });

    await user.click(screen.getByRole('button', { name: 'Guardar gasolinera' }));
    expect(screen.getByRole('button', { name: 'Guardando…' })).toBeDisabled();

    fireEvent.click(screen.getByTestId('map-fallback'), { clientX: 600, clientY: 380 });
    expect((screen.getByLabelText(/^Latitud/) as HTMLInputElement).value).toBe('21.15');
    expect((screen.getByLabelText(/^Longitud/) as HTMLInputElement).value).toBe('-101.7');

    release({
      status: 201,
      body: makeFuelStation({ name: 'Pemex En Vuelo', lat: 21.15, lng: -101.7 }),
    });
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Gasolinera Pemex En Vuelo creada.',
    );
  });

  it('convierte el clic con recorte vertical del viewBox (700×300)', async () => {
    const user = userEvent.setup();
    // 700×300: `slice` escala por 1 (700/700) y recorta 60 px arriba y abajo.
    mockSvgRect(700, 300);
    setupFetch({ catalogs: makeCatalogs() });

    renderRoute('/admin/catalogos/gasolineras');
    await screen.findByRole('tab', { name: 'Gasolineras 0' });
    await user.click(screen.getByRole('button', { name: '+ Nueva gasolinera' }));

    // y=0 del elemento es viewBox y=60; sin el recorte daría la latitud del borde.
    fireEvent.click(screen.getByTestId('map-fallback'), { clientX: 350, clientY: 0 });

    expect((screen.getByLabelText(/^Latitud/) as HTMLInputElement).value).toBe('21.132781');
    expect((screen.getByLabelText(/^Longitud/) as HTMLInputElement).value).toBe('-101.621840');
  });

  it('guarda un almacén sin minutos y la pantalla anuncia los 30 por defecto', async () => {
    const user = userEvent.setup();
    const calls = setupFetch({
      catalogs: makeCatalogs(),
      onCreate: (list, body) => {
        expect(list).toBe('almacenes');
        return {
          status: 201,
          body: makeWarehouse({
            name: String(body.name),
            lat: Number(body.lat),
            lng: Number(body.lng),
            loadingMinutes: 30,
            updatedByName: 'R. Ortega',
          }),
        };
      },
    });

    renderRoute('/admin/catalogos/almacenes');
    await screen.findByRole('tab', { name: 'Almacenes 0' });

    expect(
      await screen.findByText('Sin almacenes en el catálogo.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'El supervisor no puede sumar una parada de almacén a un viaje hasta que exista al menos uno.',
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '+ Nuevo almacén' }));
    expect(
      screen.getByText(
        'De 1 a 480. Sin captura, el alta guarda 30 minutos y la edición conserva los actuales.',
      ),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText(/^Nombre/), 'Bodega Norte');
    fireEvent.change(screen.getByLabelText(/^Latitud/), { target: { value: '21.1308' } });
    fireEvent.change(screen.getByLabelText(/^Longitud/), { target: { value: '-101.6905' } });
    await user.click(screen.getByRole('button', { name: 'Guardar almacén' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Almacén Bodega Norte creado: 30 minutos de carga.',
    );
    // Los minutos vacíos se omiten: la base aplica 30, nunca viaja un 0.
    expect(calls.posts('almacenes')[0]!.body).toEqual({
      name: 'Bodega Norte',
      lat: 21.1308,
      lng: -101.6905,
    });
    expect(within(rowElements()[0]!).getByText('30')).toBeInTheDocument();
  });

  it('da de alta un almacén con los minutos capturados a mano', async () => {
    const user = userEvent.setup();
    const calls = setupFetch({
      catalogs: makeCatalogs(),
      onCreate: (list, body) => {
        expect(list).toBe('almacenes');
        return {
          status: 201,
          body: makeWarehouse({
            name: String(body.name),
            lat: Number(body.lat),
            lng: Number(body.lng),
            loadingMinutes: Number(body.loadingMinutes),
            updatedByName: 'R. Ortega',
          }),
        };
      },
    });

    renderRoute('/admin/catalogos/almacenes');
    await screen.findByRole('tab', { name: 'Almacenes 0' });
    await user.click(screen.getByRole('button', { name: '+ Nuevo almacén' }));

    await user.type(screen.getByLabelText(/^Nombre/), 'Bodega Norte');
    fireEvent.change(screen.getByLabelText(/^Minutos de carga/), { target: { value: '45' } });
    fireEvent.change(screen.getByLabelText(/^Latitud/), { target: { value: '21.1308' } });
    fireEvent.change(screen.getByLabelText(/^Longitud/), { target: { value: '-101.6905' } });
    await user.click(screen.getByRole('button', { name: 'Guardar almacén' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Almacén Bodega Norte creado: 45 minutos de carga.',
    );
    expect(calls.posts('almacenes')[0]!.body).toEqual({
      name: 'Bodega Norte',
      lat: 21.1308,
      lng: -101.6905,
      loadingMinutes: 45,
    });
    expect(within(rowElements()[0]!).getByText('45')).toBeInTheDocument();
  });

  it('marca los minutos fuera de rango bajo el campo y conserva lo capturado', async () => {
    const user = userEvent.setup();
    setupFetch({
      catalogs: makeCatalogs(),
      onCreate: () => ({
        status: 400,
        body: {
          code: 'VALIDATION_ERROR',
          message: 'Datos de entrada inválidos.',
          fields: { loadingMinutes: ['Los minutos de carga deben estar entre 1 y 480.'] },
        },
      }),
    });

    renderRoute('/admin/catalogos/almacenes');
    await screen.findByRole('tab', { name: 'Almacenes 0' });

    await user.click(screen.getByRole('button', { name: '+ Nuevo almacén' }));
    await user.type(screen.getByLabelText(/^Nombre/), 'Bodega Loca');
    fireEvent.change(screen.getByLabelText(/^Minutos de carga/), { target: { value: '481' } });
    fireEvent.change(screen.getByLabelText(/^Latitud/), { target: { value: '21.1308' } });
    fireEvent.change(screen.getByLabelText(/^Longitud/), { target: { value: '-101.6905' } });
    await user.click(screen.getByRole('button', { name: 'Guardar almacén' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se guardó el almacén: revisa los campos marcados.',
    );
    const minutesInput = screen.getByLabelText(/^Minutos de carga/);
    expect(minutesInput).toHaveAttribute('aria-invalid', 'true');
    const describedBy = minutesInput.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)).toHaveTextContent(
      'Los minutos de carga deben estar entre 1 y 480.',
    );
    expect((minutesInput as HTMLInputElement).value).toBe('481');
    expect((screen.getByLabelText(/^Nombre/) as HTMLInputElement).value).toBe('Bodega Loca');
  });

  it('edita un almacén precargado, encuadra el mapa en su pin y suma minutos', async () => {
    const user = userEvent.setup();
    const warehouse = makeWarehouse({
      name: 'Bodega Norte',
      lat: 21.1308,
      lng: -101.6905,
      loadingMinutes: 45,
    });
    const calls = setupFetch({
      catalogs: makeCatalogs({ warehouses: [warehouse] }),
      onUpdate: (list, id, body) => {
        expect(list).toBe('almacenes');
        expect(id).toBe(warehouse.id);
        return {
          status: 200,
          body: {
            ...warehouse,
            name: String(body.name),
            loadingMinutes: Number(body.loadingMinutes),
            lat: Number(body.lat),
            lng: Number(body.lng),
            updatedByName: 'R. Ortega',
          },
        };
      },
    });

    renderRoute('/admin/catalogos/almacenes');
    await screen.findByRole('tab', { name: 'Almacenes 1' });

    await user.click(screen.getByRole('button', { name: 'Editar' }));

    expect((await screen.findByLabelText(/^Nombre/)).value).toBe('Bodega Norte');
    expect((screen.getByLabelText(/^Minutos de carga/) as HTMLInputElement).value).toBe('45');
    expect((screen.getByLabelText(/^Latitud/) as HTMLInputElement).value).toBe('21.130800');
    expect((screen.getByLabelText(/^Longitud/) as HTMLInputElement).value).toBe('-101.690500');
    // El mapa se encuadra en el pin de la fila, no en el centro de distribución:
    // la tabla y la franja de pin muestran las mismas coordenadas.
    expect(screen.getAllByText('21.130800, -101.690500')).toHaveLength(2);
    expect(screen.getByTestId('map-fallback-pin')).toHaveAttribute(
      'data-pin',
      '21.130800,-101.690500',
    );

    fireEvent.change(screen.getByLabelText(/^Minutos de carga/), { target: { value: '60' } });
    await user.click(screen.getByRole('button', { name: 'Guardar almacén' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Almacén Bodega Norte actualizado: 60 minutos de carga.',
    );
    expect(calls.patches('almacenes')).toHaveLength(1);
    expect(within(rowElements()[0]!).getByText('60')).toBeInTheDocument();
  });

  it('anuncia los minutos que la API guardó cuando el campo de minutos va vacío', async () => {
    const user = userEvent.setup();
    const warehouse = makeWarehouse({
      name: 'Bodega Norte',
      lat: 21.1308,
      lng: -101.6905,
      loadingMinutes: 45,
    });
    const calls = setupFetch({
      catalogs: makeCatalogs({ warehouses: [warehouse] }),
      onUpdate: (list, id, body) => {
        expect(list).toBe('almacenes');
        expect(id).toBe(warehouse.id);
        // Vaciar el campo omite los minutos: el servidor conserva 45.
        expect(body).toEqual({ name: 'Bodega Norte', lat: 21.1308, lng: -101.6905 });
        return { status: 200, body: { ...warehouse, updatedByName: 'R. Ortega' } };
      },
    });

    renderRoute('/admin/catalogos/almacenes');
    await screen.findByRole('tab', { name: 'Almacenes 1' });

    await user.click(screen.getByRole('button', { name: 'Editar' }));
    await user.clear(await screen.findByLabelText(/^Minutos de carga/));
    await user.click(screen.getByRole('button', { name: 'Guardar almacén' }));

    // La franja lee la fila devuelta: 45, no el 30 del campo vacío.
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Almacén Bodega Norte actualizado: 45 minutos de carga.',
    );
    expect(calls.patches('almacenes')).toHaveLength(1);
    expect(within(rowElements()[0]!).getByText('45')).toBeInTheDocument();
  });

  it('desactiva y reactiva una gasolinera sin pedir el pin', async () => {
    const user = userEvent.setup();
    const station = makeFuelStation({ name: 'Pemex Centro' });
    const calls = setupFetch({
      catalogs: makeCatalogs({ fuelStations: [station] }),
      onUpdate: (list, id, body) => {
        expect(list).toBe('gasolineras');
        expect(id).toBe(station.id);
        // Un cambio de estado no pide pin: el cuerpo sólo lleva `isActive`.
        expect(body).toEqual({ isActive: false });
        return {
          status: 200,
          body: { ...station, isActive: false, updatedByName: 'R. Ortega' },
        };
      },
    });

    renderRoute('/admin/catalogos/gasolineras');
    await screen.findByRole('tab', { name: 'Gasolineras 1' });

    await user.click(screen.getByRole('button', { name: 'Desactivar' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Gasolinera Pemex Centro desactivada: el armado deja de ofrecerla como parada de combustible. Un viaje abierto que la usa sigue cerrable.',
    );
    expect(screen.getByText('0 activas · 1 inactiva')).toBeInTheDocument();
    expect(within(rowElements()[0]!).getByRole('button', { name: 'Reactivar' })).toBeInTheDocument();
    expect(calls.patches('gasolineras')).toHaveLength(1);
  });

  it('muestra los valores vigentes de los parámetros con su rango, su efecto y su autor', async () => {
    setupFetch({
      catalogs: makeCatalogs({
        settings: makeSettings({
          stopServiceMinutes: 20,
          dispatchReservationMinutes: 30,
          updatedAt: ISO,
          updatedByName: 'r.ortega',
        }),
      }),
    });

    renderRoute('/admin/catalogos/parametros');
    const service = await screen.findByLabelText(/^Tiempo de servicio por parada/);
    await waitFor(() => expect(service).toHaveValue('20'));

    expect(screen.getByLabelText(/^Plazo de la reserva del armado/)).toHaveValue('30');
    expect(screen.getByText('De 1 a 240 minutos · vigente 20 min')).toBeInTheDocument();
    expect(screen.getByText('De 1 a 240 minutos · vigente 30 min')).toBeInTheDocument();
    expect(
      screen.getByText('Se suma a la ruta planeada por cada parada de entrega.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Un envío reservado por otro supervisor vuelve a estar libre al vencer.'),
    ).toBeInTheDocument();
    // Los dos campos son obligatorios: la etiqueta visible lo marca con `*`.
    expect(screen.getByLabelText(/^Tiempo de servicio por parada \*$/)).toBe(service);
    expect(screen.getByLabelText(/^Plazo de la reserva del armado \*$/)).toBeInTheDocument();
    expect(screen.getByText(/Último cambio:/)).toHaveTextContent('Último cambio: r.ortega ·');
    expect(screen.getByRole('button', { name: 'Guardar parámetros' })).toBeEnabled();
  });

  it('marca en línea 0, 241 y 15.5 y no envía la petición (E09-REQ-19, 20)', async () => {
    const user = userEvent.setup();
    const calls = setupFetch({ catalogs: makeCatalogs() });

    renderRoute('/admin/catalogos/parametros');
    const { service, reservation, save } = await loadedParams();

    await user.clear(service);
    await user.type(service, '0');
    await user.click(save);
    expect(
      screen.getByText('El tiempo de servicio debe estar entre 1 y 240 minutos.'),
    ).toBeInTheDocument();
    expect(service).toHaveAttribute('aria-invalid', 'true');
    expect((service.getAttribute('aria-describedby') ?? '').split(' ')).toEqual(
      expect.arrayContaining([
        'params-stopServiceMinutes-range',
        'params-stopServiceMinutes-hint',
        'params-stopServiceMinutes-error',
      ]),
    );

    await user.clear(service);
    await user.type(service, '241');
    await user.click(save);
    expect(
      screen.getByText('El tiempo de servicio debe estar entre 1 y 240 minutos.'),
    ).toBeInTheDocument();

    await user.clear(service);
    await user.type(service, '15.5');
    await user.click(save);
    expect(screen.getByText('El tiempo de servicio debe ser un número entero.')).toBeInTheDocument();

    await user.clear(reservation);
    await user.type(reservation, '241');
    await user.click(save);
    expect(
      screen.getByText('El plazo de la reserva debe estar entre 1 y 240 minutos.'),
    ).toBeInTheDocument();

    // Vacío no es «fuera de rango»: pide el valor.
    await user.clear(service);
    await user.click(save);
    expect(screen.getByText('Ingresa el tiempo de servicio.')).toBeInTheDocument();

    // Nada salió a la red: el valor anterior sigue vigente en la tarjeta.
    expect(calls.puts()).toHaveLength(0);
    expect(screen.getByText('De 1 a 240 minutos · vigente 15 min')).toBeInTheDocument();
  });

  it('limpia la franja anterior cuando la validación en línea detiene el envío', async () => {
    const user = userEvent.setup();
    setupFetch({
      catalogs: makeCatalogs(),
      onSaveSettings: () => ({
        status: 200,
        body: makeSettings({ updatedAt: '2026-12-11T18:04:00.000Z', updatedByName: 'R. Ortega' }),
      }),
    });

    renderRoute('/admin/catalogos/parametros');
    const { service, save } = await loadedParams();

    await user.click(save);
    expect(await screen.findByRole('status')).toBeInTheDocument();

    await user.clear(service);
    await user.type(service, '0');
    await user.click(save);

    // El envío que la validación detiene no deja colgado el `ok` anterior.
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(
      screen.getByText('El tiempo de servicio debe estar entre 1 y 240 minutos.'),
    ).toBeInTheDocument();
  });

  it('Descartar devuelve los valores vigentes y apaga la guardia de cambios', async () => {
    const user = userEvent.setup();
    const calls = setupFetch({
      catalogs: makeCatalogs({
        settings: makeSettings({
          stopServiceMinutes: 20,
          dispatchReservationMinutes: 30,
          updatedAt: ISO,
          updatedByName: 'r.ortega',
        }),
      }),
    });

    renderRoute('/admin/catalogos/parametros');
    const { service, reservation } = await loadedParams();
    await user.clear(service);
    await user.type(service, '45');
    await user.clear(reservation);
    await user.type(reservation, '60');

    await user.click(screen.getByRole('button', { name: 'Descartar' }));

    expect(service).toHaveValue('20');
    expect(reservation).toHaveValue('30');
    // Sin cambios pendientes el primer clic en otra pestaña navega.
    await user.click(screen.getByRole('tab', { name: /Unidades/ }));
    expect(await screen.findByText('Sin unidades en el catálogo.')).toBeInTheDocument();
    expect(calls.puts()).toHaveLength(0);
  });

  it('envía una sola petición, muestra Guardando… y bloquea los campos', async () => {
    const user = userEvent.setup();
    let release!: (result: WriteResult) => void;
    const calls = setupFetch({
      catalogs: makeCatalogs(),
      onSaveSettings: () =>
        new Promise<WriteResult>((resolve) => {
          release = resolve;
        }),
    });

    renderRoute('/admin/catalogos/parametros');
    const { service } = await loadedParams();
    await user.clear(service);
    await user.type(service, '20');

    await user.dblClick(screen.getByRole('button', { name: 'Guardar parámetros' }));

    expect(calls.puts()).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Guardando…' })).toBeDisabled();
    expect(service).toHaveAttribute('readonly');

    // La referencia síncrona corta un envío más aunque no pase por el botón.
    fireEvent.submit(service.closest('form')!);
    expect(calls.puts()).toHaveLength(1);

    release({
      status: 200,
      body: makeSettings({ stopServiceMinutes: 20, updatedAt: ISO, updatedByName: 'R. Ortega' }),
    });
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Parámetros del despacho guardados: 20 minutos de servicio por parada y 20 de reserva.',
    );
  });

  it('tras guardar, un solo clic en otra pestaña navega sin avisar', async () => {
    const user = userEvent.setup();
    setupFetch({
      catalogs: makeCatalogs({ units: [makeUnit({ code: 'U-01' })] }),
      onSaveSettings: () => ({
        status: 200,
        body: makeSettings({ updatedAt: ISO, updatedByName: 'R. Ortega' }),
      }),
    });

    renderRoute('/admin/catalogos/parametros');
    const { service, save } = await loadedParams();
    await user.clear(service);
    await user.type(service, '20');
    await user.click(save);
    expect(await screen.findByRole('status')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /Unidades/ }));

    expect(await screen.findByText('U-01')).toBeInTheDocument();
    expect(
      screen.queryByText('Cambios sin guardar. Pulsa otra vez la pestaña para descartarlos.'),
    ).not.toBeInTheDocument();
  });

  it('no cuenta como cambio un texto que escribe el mismo número', async () => {
    const user = userEvent.setup();
    setupFetch({ catalogs: makeCatalogs({ units: [makeUnit({ code: 'U-01' })] }) });

    renderRoute('/admin/catalogos/parametros');
    const { service } = await loadedParams();
    // `015` escribe el mismo minuto que el vigente `15`.
    await user.clear(service);
    await user.type(service, '015');

    await user.click(screen.getByRole('tab', { name: /Unidades/ }));

    expect(await screen.findByText('U-01')).toBeInTheDocument();
    expect(
      screen.queryByText('Cambios sin guardar. Pulsa otra vez la pestaña para descartarlos.'),
    ).not.toBeInTheDocument();
  });

  it('guarda los parámetros, confirma en la franja y actualiza el pie con autor y hora', async () => {
    const user = userEvent.setup();
    const calls = setupFetch({
      catalogs: makeCatalogs({
        settings: makeSettings({ updatedAt: ISO, updatedByName: 'r.ortega' }),
      }),
      onSaveSettings: (body) => ({
        status: 200,
        body: makeSettings({
          stopServiceMinutes: Number(body.stopServiceMinutes),
          dispatchReservationMinutes: Number(body.dispatchReservationMinutes),
          updatedAt: '2026-12-11T18:04:00.000Z',
          updatedByName: 'R. Ortega',
        }),
      }),
    });

    renderRoute('/admin/catalogos/parametros');
    const { service, reservation, save } = await loadedParams();

    await user.clear(service);
    await user.type(service, '20');
    await user.clear(reservation);
    await user.type(reservation, '30');
    await user.click(save);

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Parámetros del despacho guardados: 20 minutos de servicio por parada y 30 de reserva.',
    );
    expect(calls.puts()).toHaveLength(1);
    expect(calls.puts()[0]!.body).toEqual({
      stopServiceMinutes: 20,
      dispatchReservationMinutes: 30,
    });
    expect(screen.getByText(/Último cambio:/)).toHaveTextContent('Último cambio: R. Ortega ·');
    expect(screen.getByText('De 1 a 240 minutos · vigente 20 min')).toBeInTheDocument();
    expect(screen.getByText('De 1 a 240 minutos · vigente 30 min')).toBeInTheDocument();
  });

  it('guardar los valores vigentes responde 200 y no mueve el pie con autor previo', async () => {
    const user = userEvent.setup();
    const calls = setupFetch({
      catalogs: makeCatalogs({
        settings: makeSettings({ updatedAt: ISO, updatedByName: 'r.ortega' }),
      }),
      onSaveSettings: () => ({
        status: 200,
        body: makeSettings({ updatedAt: ISO, updatedByName: 'r.ortega' }),
      }),
    });

    renderRoute('/admin/catalogos/parametros');
    const { save } = await loadedParams();
    const before = screen.getByText(/Último cambio:/).textContent;

    await user.click(save);

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Parámetros del despacho guardados: 15 minutos de servicio por parada y 20 de reserva.',
    );
    expect(calls.puts()).toHaveLength(1);
    expect(screen.getByText(/Último cambio:/).textContent).toBe(before);
  });

  it('la primera confirmación sin autor previo estampa autor y hora al pie', async () => {
    const user = userEvent.setup();
    setupFetch({
      catalogs: makeCatalogs(),
      onSaveSettings: () => ({
        status: 200,
        body: makeSettings({
          updatedAt: '2026-12-11T18:04:00.000Z',
          updatedByName: 'R. Ortega',
        }),
      }),
    });

    renderRoute('/admin/catalogos/parametros');
    const { save } = await loadedParams();
    expect(screen.getByText(/Último cambio:/)).toHaveTextContent('Último cambio: —');

    // El botón no se deshabilita por falta de cambios: reenviar los valores
    // por defecto es lo que estampa el primer autor (`FIRST_CONFIRM`).
    await user.click(save);

    expect(await screen.findByRole('status')).toBeInTheDocument();
    expect(screen.getByText(/Último cambio:/)).toHaveTextContent('Último cambio: R. Ortega ·');
  });

  it('muestra bajo el campo el 400 de respaldo del servidor y conserva lo capturado', async () => {
    const user = userEvent.setup();
    const message = 'El tiempo de servicio debe estar entre 1 y 240 minutos.';
    setupFetch({
      catalogs: makeCatalogs(),
      onSaveSettings: () => ({
        status: 400,
        body: {
          code: 'VALIDATION_ERROR',
          message: 'Datos de entrada inválidos.',
          fields: { stopServiceMinutes: [message] },
        },
      }),
    });

    renderRoute('/admin/catalogos/parametros');
    const { service, save } = await loadedParams();
    await user.clear(service);
    await user.type(service, '20');
    await user.click(save);

    // La franja y el campo anuncian el mismo `400`; el mensaje queda bajo el
    // campo, enlazado por aria-describedby junto al rango y al efecto.
    const alerts = await screen.findAllByRole('alert');
    expect(alerts.some((alert) => alert.textContent?.includes(message))).toBe(true);
    const describedBy = (service.getAttribute('aria-describedby') ?? '').split(' ');
    expect(describedBy).toContain('params-stopServiceMinutes-range');
    expect(describedBy).toContain('params-stopServiceMinutes-hint');
    expect(describedBy).toContain('params-stopServiceMinutes-error');
    expect(document.getElementById('params-stopServiceMinutes-error')).toHaveTextContent(message);
    expect(service).toHaveAttribute('aria-invalid', 'true');
    expect(service).toHaveValue('20');
  });

  it('pide un segundo clic antes de cambiar de pestaña con parámetros sin guardar', async () => {
    const user = userEvent.setup();
    const calls = setupFetch({ catalogs: makeCatalogs({ units: [makeUnit({ code: 'U-01' })] }) });

    renderRoute('/admin/catalogos/parametros');
    const { service } = await loadedParams();
    await user.clear(service);
    await user.type(service, '20');

    await user.click(screen.getByRole('tab', { name: /Unidades/ }));
    expect(
      screen.getByText('Cambios sin guardar. Pulsa otra vez la pestaña para descartarlos.'),
    ).toBeInTheDocument();
    // El primer clic no navega: el formulario sigue a la vista.
    expect(service).toHaveValue('20');

    await user.click(screen.getByRole('tab', { name: /Unidades/ }));
    expect(await screen.findByText('U-01')).toBeInTheDocument();
    expect(calls.puts()).toHaveLength(0);
  });

  it('conserva los parámetros capturados cuando el servicio no responde', async () => {
    const user = userEvent.setup();
    setupFetch({
      catalogs: makeCatalogs(),
      onSaveSettings: () => {
        throw new Error('network down');
      },
    });

    renderRoute('/admin/catalogos/parametros');
    const { service, save } = await loadedParams();
    await user.clear(service);
    await user.type(service, '25');
    await user.click(save);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se guardó: el servicio no respondió.',
    );
    expect(service).toHaveValue('25');
  });

  it('muestra el fallo de carga en gasolineras, almacenes y parámetros', async () => {
    setupFetch({ failCatalogLoads: 3 });

    renderRoute('/admin/catalogos/gasolineras');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudieron cargar los catálogos.',
    );
    expect(screen.getByText('Sin datos: no se pudieron cargar.')).toBeInTheDocument();

    cleanup();
    renderRoute('/admin/catalogos/almacenes');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudieron cargar los catálogos.',
    );
    expect(screen.getByText('Sin datos: no se pudieron cargar.')).toBeInTheDocument();

    cleanup();
    renderRoute('/admin/catalogos/parametros');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudieron cargar los catálogos.',
    );
    expect(screen.getByText('Sin datos: no se pudieron cargar.')).toBeInTheDocument();
    // Las dos tarjetas caen al respaldo sin valores vigentes.
    expect(screen.getAllByText('De 1 a 240 minutos · vigente —')).toHaveLength(2);
    expect(screen.getByLabelText(/^Tiempo de servicio por parada/)).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Guardar parámetros' })).toBeDisabled();
    expect(screen.getByText(/Último cambio:/)).toHaveTextContent('Último cambio: —');
  });

  it('captura el pin en el mapa de Google y cae al respaldo cuando el proveedor falla', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-key');
    vi.resetModules();
    mockSvgRect(700, 420);

    try {
      vi.doMock('@vis.gl/react-google-maps', () => ({
        APIProvider: ({
          children,
          onError,
        }: {
          children: React.ReactNode;
          onError?: (err: unknown) => void;
        }) => (
          <div data-testid="mock-pin-api">
            <button
              type="button"
              data-testid="trigger-pin-maps-error"
              onClick={() => onError?.(new Error('Maps load failure'))}
            >
              Falla el mapa
            </button>
            {children}
          </div>
        ),
        Map: ({
          children,
          onClick,
        }: {
          children: React.ReactNode;
          onClick?: (event: { detail: { latLng: { lat: number; lng: number } } }) => void;
        }) => {
          const [boom, setBoom] = React.useState(false);
          if (boom) throw new Error('Map render failure');
          return (
            <div data-testid="mock-google-map">
              <button
                type="button"
                data-testid="trigger-google-map-click"
                onClick={() => onClick?.({ detail: { latLng: { lat: 21.2, lng: -101.7 } } })}
              >
                Clic en el mapa
              </button>
              <button
                type="button"
                data-testid="trigger-map-boundary"
                onClick={() => setBoom(true)}
              >
                Rompe el mapa
              </button>
              {children}
            </div>
          );
        },
        AdvancedMarker: ({
          onDragEnd,
        }: {
          onDragEnd?: (event: { latLng: { lat: () => number; lng: () => number } }) => void;
        }) => (
          <button
            type="button"
            data-testid="trigger-marker-drag"
            onClick={() => onDragEnd?.({ latLng: { lat: () => 21.3, lng: () => -101.8 } })}
          >
            Arrastra el pin
          </button>
        ),
        Polyline: () => null,
        useMap: () => null,
        useMapsLibrary: () => null,
      }));

      const calls = setupFetch({
        catalogs: makeCatalogs(),
        onCreate: (_list, body) => ({
          status: 201,
          body: makeFuelStation({
            name: String(body.name),
            lat: Number(body.lat),
            lng: Number(body.lng),
            updatedByName: 'R. Ortega',
          }),
        }),
      });

      const { AuthProvider: FreshAuthProvider } = await import('../src/auth/AuthContext.js');
      const { AppRoutes: FreshAppRoutes } = await import('../src/App.js');
      const user = userEvent.setup();

      window.history.pushState({}, '', '/admin/catalogos/gasolineras');
      render(
        <FreshAuthProvider>
          <MemoryRouter initialEntries={['/admin/catalogos/gasolineras']}>
            <FreshAppRoutes />
          </MemoryRouter>
        </FreshAuthProvider>,
      );

      await screen.findByRole('tab', { name: 'Gasolineras 0' });
      await user.click(screen.getByRole('button', { name: '+ Nueva gasolinera' }));
      await user.type(screen.getByLabelText(/^Nombre/), 'Pemex Silao');

      // (a) Clic en el mapa y arrastre del marcador llenan latitud y longitud.
      await user.click(screen.getByTestId('trigger-google-map-click'));
      expect((screen.getByLabelText(/^Latitud/) as HTMLInputElement).value).toBe('21.200000');
      expect((screen.getByLabelText(/^Longitud/) as HTMLInputElement).value).toBe('-101.700000');

      await user.click(screen.getByTestId('trigger-marker-drag'));
      expect((screen.getByLabelText(/^Latitud/) as HTMLInputElement).value).toBe('21.300000');
      expect((screen.getByLabelText(/^Longitud/) as HTMLInputElement).value).toBe('-101.800000');

      await user.click(screen.getByRole('button', { name: 'Guardar gasolinera' }));
      expect(await screen.findByRole('status')).toHaveTextContent(
        'Gasolinera Pemex Silao creada.',
      );
      expect(calls.posts('gasolineras')[0]!.body).toEqual({
        name: 'Pemex Silao',
        lat: 21.3,
        lng: -101.8,
      });

      // (b) El proveedor falla: el respaldo reemplaza el mapa y su clic captura.
      await user.click(screen.getByRole('button', { name: '+ Nueva gasolinera' }));
      await user.click(screen.getByTestId('trigger-pin-maps-error'));
      const fallback = await screen.findByTestId('map-fallback');
      expect(screen.queryByTestId('mock-google-map')).not.toBeInTheDocument();

      fireEvent.click(fallback, { clientX: 350, clientY: 210 });
      expect((screen.getByLabelText(/^Latitud/) as HTMLInputElement).value).toBe('21.104210');
      expect((screen.getByLabelText(/^Longitud/) as HTMLInputElement).value).toBe('-101.621840');
      expect(screen.getByText('Capturado')).toBeInTheDocument();

      // (c) `gm_authFailure` respeta al manejador anterior y cambia al respaldo.
      await user.click(screen.getByRole('button', { name: 'Cancelar' }));
      const previousHandler = vi.fn();
      (window as unknown as { gm_authFailure?: () => void }).gm_authFailure = previousHandler;

      await user.click(screen.getByRole('button', { name: '+ Nueva gasolinera' }));
      expect(screen.getByTestId('mock-google-map')).toBeInTheDocument();
      const installedHandler = (window as unknown as { gm_authFailure?: () => void })
        .gm_authFailure!;
      expect(installedHandler).not.toBe(previousHandler);

      act(() => installedHandler());
      await screen.findByTestId('map-fallback');
      expect(previousHandler).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByTestId('map-fallback'), { clientX: 350, clientY: 210 });
      expect((screen.getByLabelText(/^Latitud/) as HTMLInputElement).value).toBe('21.104210');
      expect((screen.getByLabelText(/^Longitud/) as HTMLInputElement).value).toBe(
        '-101.621840',
      );

      // (d) Un fallo de render del mapa lo atrapa el límite de error.
      await user.click(screen.getByRole('button', { name: 'Cancelar' }));
      await user.click(screen.getByRole('button', { name: '+ Nueva gasolinera' }));
      expect(screen.getByTestId('mock-google-map')).toBeInTheDocument();

      await user.click(screen.getByTestId('trigger-map-boundary'));
      await screen.findByTestId('map-fallback');

      fireEvent.click(screen.getByTestId('map-fallback'), { clientX: 350, clientY: 210 });
      expect((screen.getByLabelText(/^Latitud/) as HTMLInputElement).value).toBe('21.104210');
      expect(screen.getByText('Capturado')).toBeInTheDocument();
    } finally {
      vi.doUnmock('@vis.gl/react-google-maps');
      vi.unstubAllEnvs();
    }
  });

  it('oculta la entrada y redirige a otro rol fuera de /admin/catalogos', async () => {
    setupFetch({ role: 'supervisor' });

    renderRoute('/admin/catalogos/unidades');

    expect(await screen.findByText('Despacho')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Catálogos operativos' })).not.toBeInTheDocument();
    expect(screen.queryByText('Catálogos operativos')).not.toBeInTheDocument();
  });
});
