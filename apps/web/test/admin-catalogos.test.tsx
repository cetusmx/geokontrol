import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom';
import type {
  AdminAssistant,
  AdminCatalogs,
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

  it('muestra gasolineras de solo lectura con su pin y su último cambio', async () => {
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
    expect(screen.queryByRole('button', { name: '+ Nueva gasolinera' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar' })).not.toBeInTheDocument();
  });

  it('muestra almacenes con minutos de carga y los parámetros con Último cambio —', async () => {
    setupFetch({
      catalogs: makeCatalogs({
        warehouses: [makeWarehouse({ name: 'Bodega Norte', loadingMinutes: 45 })],
      }),
    });

    renderRoute('/admin/catalogos/almacenes');
    expect(await screen.findByText('Bodega Norte')).toBeInTheDocument();
    expect(await screen.findByText('45')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ Nuevo almacén' })).not.toBeInTheDocument();

    cleanup();
    renderRoute('/admin/catalogos/parametros');
    expect(await screen.findByText('15 min')).toBeInTheDocument();
    expect(screen.getByText('20 min')).toBeInTheDocument();
    expect(screen.getByText(/Último cambio:/)).toHaveTextContent('Último cambio: —');
    expect(screen.queryByRole('button', { name: 'Guardar parámetros' })).not.toBeInTheDocument();
  });

  it('muestra el fallo de carga en las pestañas diferidas', async () => {
    setupFetch({ failCatalogLoads: 1 });

    renderRoute('/admin/catalogos/parametros');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudieron cargar los catálogos.',
    );
    expect(screen.getByText('Sin datos: no se pudieron cargar.')).toBeInTheDocument();
    expect(screen.queryByText('15 min')).not.toBeInTheDocument();
    expect(screen.getByText(/Último cambio:/)).toHaveTextContent('Último cambio: —');
  });

  it('oculta la entrada y redirige a otro rol fuera de /admin/catalogos', async () => {
    setupFetch({ role: 'supervisor' });

    renderRoute('/admin/catalogos/unidades');

    expect(await screen.findByText('Despacho')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Catálogos operativos' })).not.toBeInTheDocument();
    expect(screen.queryByText('Catálogos operativos')).not.toBeInTheDocument();
  });
});
