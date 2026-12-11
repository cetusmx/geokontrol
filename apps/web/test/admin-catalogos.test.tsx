import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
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
    setupFetch({ catalogs: makeCatalogs({ assistants: [] }) });

    renderRoute('/admin/catalogos/ayudantes');

    expect(await screen.findByText('Sin ayudantes en el catálogo.')).toBeInTheDocument();
    expect(
      screen.getByText(
        'El supervisor no puede sumar ayudantes a un viaje hasta que exista al menos uno.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Ayudantes 0' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '+ Dar de alta el primer ayudante' }),
    ).toBeInTheDocument();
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

    release({ status: 201, body: makeUnit({ code: 'U-05', updatedByName: 'R. Ortega' }) });
    expect(await screen.findByRole('status')).toHaveTextContent('Unidad U-05 creada.');
  });

  it('conserva los valores y avisa cuando el servicio no responde', async () => {
    const user = userEvent.setup();
    setupFetch({
      catalogs: makeCatalogs(),
      onCreate: () => {
        throw new TypeError('Failed to fetch');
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

  it('oculta la entrada y redirige a otro rol fuera de /admin/catalogos', async () => {
    setupFetch({ role: 'supervisor' });

    renderRoute('/admin/catalogos/unidades');

    expect(await screen.findByText('Despacho')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Catálogos operativos' })).not.toBeInTheDocument();
    expect(screen.queryByText('Catálogos operativos')).not.toBeInTheDocument();
  });
});
