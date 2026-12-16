import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type {
  AdminCatalogs,
  AdminUnit,
  AdminUnitFuelReference,
} from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';

const ADMIN_ID = '01950000-0000-7000-8000-000000000001';
const UNIT_1 = '01950000-0000-7000-8000-000000000101';
const UNIT_2 = '01950000-0000-7000-8000-000000000102';
const NEW_UNIT_ID = '01950000-0000-7000-8000-000000000109';
const ISO = '2026-12-09T20:32:00.000Z';
const NEW_ISO = '2026-12-15T18:30:00.000Z';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeUnit(overrides: Partial<AdminUnit> & { code: string }): AdminUnit {
  return {
    id: overrides.id ?? UNIT_1,
    code: overrides.code,
    plate: overrides.plate ?? 'JHM-1',
    isActive: overrides.isActive ?? true,
    updatedAt: overrides.updatedAt ?? ISO,
    updatedByName: overrides.updatedByName ?? 'r.ortega',
  };
}

function makeReference(
  unit: AdminUnit,
  overrides: Partial<AdminUnitFuelReference> = {},
): AdminUnitFuelReference {
  const value =
    overrides.fuelReferenceL100km !== undefined
      ? overrides.fuelReferenceL100km
      : '8.20';
  return {
    unitId: unit.id,
    code: unit.code,
    plate: unit.plate,
    isActive: unit.isActive,
    fuelReferenceL100km: value,
    referenceKmPerL: value ? (100 / Number(value)).toFixed(4) : null,
    updatedAt: overrides.updatedAt !== undefined ? overrides.updatedAt : ISO,
    updatedByName: overrides.updatedByName !== undefined ? overrides.updatedByName : 'r.ortega',
  };
}

function makeCatalogs(units: AdminUnit[]): AdminCatalogs {
  return {
    units,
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
  catalogs?: AdminCatalogs;
  references?: AdminUnitFuelReference[];
  failReferences?: number;
  onCreate?: (list: string, body: Record<string, unknown>) => WriteResult | Promise<WriteResult>;
  onUpdate?: (
    list: string,
    id: string,
    body: Record<string, unknown>,
  ) => WriteResult | Promise<WriteResult>;
  onReference?: (
    id: string,
    body: Record<string, unknown>,
  ) => WriteResult | Promise<WriteResult>;
}

function setupFetch(options: MockOptions = {}) {
  const calls: RecordedCall[] = [];
  let units = [...(options.catalogs?.units ?? [])];
  let references = [...(options.references ?? [])];
  let remainingReferenceFailures = options.failReferences ?? 0;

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
          role: 'administrador',
          mustChangePassword: false,
        },
        companyConfigured: true,
        distributionCenter: { lat: 21.10421, lng: -101.62184 },
      });
    }
    if (url.includes('/admin/combustible/referencias') && method === 'GET') {
      if (remainingReferenceFailures > 0) {
        remainingReferenceFailures -= 1;
        return jsonResponse(
          { code: 'INTERNAL_ERROR', message: 'No se pudieron cargar las referencias.' },
          500,
        );
      }
      return jsonResponse({ items: references });
    }
    if (url.includes('/admin/combustible/unidades/') && url.endsWith('/referencia') && method === 'PUT') {
      const id = url.split('/unidades/')[1]!.split('/')[0]!;
      if (options.onReference) {
        const result = await options.onReference(id, body ?? {});
        if (result.status === 200) {
          const updated = result.body as AdminUnitFuelReference;
          references = [
            ...references.filter((item) => item.unitId !== updated.unitId),
            updated,
          ];
        }
        return jsonResponse(result.body, result.status);
      }
      const unit = units.find((item) => item.id === id);
      const value = (body?.fuelReferenceL100km as string | null | undefined) ?? null;
      const updated = makeReference(
        unit ?? makeUnit({ id, code: 'U-XX' }),
        {
          fuelReferenceL100km: value,
          updatedAt: NEW_ISO,
          updatedByName: 'R. Ortega',
        },
      );
      references = [...references.filter((item) => item.unitId !== id), updated];
      return jsonResponse(updated);
    }
    if (url.includes('/admin/catalogos')) {
      const tail = (url.split('/admin/catalogos')[1] ?? '').split('?')[0]!;
      const segments = tail.split('/').filter(Boolean);
      if (method === 'GET' && segments.length === 0) {
        return jsonResponse({ ...(options.catalogs ?? makeCatalogs(units)), units });
      }
      const list = segments[0] ?? '';
      const id = segments[1];
      if (method === 'POST') {
        const result = options.onCreate
          ? await options.onCreate(list, body ?? {})
          : { status: 201, body: makeUnit({ id: NEW_UNIT_ID, code: String(body?.code ?? 'U-NEW') }) };
        if (result.status === 201 && list === 'unidades') {
          units = [...units, result.body as AdminUnit];
        }
        return jsonResponse(result.body, result.status);
      }
      if (method === 'PATCH' && id) {
        const result = options.onUpdate
          ? await options.onUpdate(list, id, body ?? {})
          : (() => {
              const current = units.find((item) => item.id === id)!;
              const updated = {
                ...current,
                code: String(body?.code ?? current.code),
                plate: (body?.plate as string | null | undefined) ?? current.plate,
              };
              units = units.map((item) => (item.id === id ? updated : item));
              return { status: 200, body: updated };
            })();
        return jsonResponse(result.body, result.status);
      }
    }
    return jsonResponse({ code: 'NOT_FOUND', message: 'No encontrado.' }, 404);
  });

  return {
    calls,
    posts() {
      return calls.filter(
        (call) => call.method === 'POST' && call.url.includes('/admin/catalogos/unidades'),
      );
    },
    patches() {
      return calls.filter(
        (call) => call.method === 'PATCH' && call.url.includes('/admin/catalogos/unidades/'),
      );
    },
    referencePuts() {
      return calls.filter(
        (call) => call.method === 'PUT' && call.url.includes('/admin/combustible/unidades/'),
      );
    },
  };
}

function renderRoute(route = '/admin/catalogos/unidades') {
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

describe('E04-S4 Unidades - administración de la referencia en L/100 km', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('muestra la columna Referencia (L/100 km), sin referencia y solo habla en L/100 km', async () => {
    const unit1 = makeUnit({ id: UNIT_1, code: 'U-01' });
    const unit2 = makeUnit({ id: UNIT_2, code: 'U-02', plate: 'JHM-2' });
    const ref1 = makeReference(unit1, {
      fuelReferenceL100km: '8.20',
      updatedAt: ISO,
      updatedByName: 'r.ortega',
    });
    setupFetch({
      catalogs: makeCatalogs([unit1, unit2]),
      references: [ref1],
    });

    renderRoute();
    await screen.findByRole('tab', { name: 'Unidades 2' });

    expect(screen.getByRole('columnheader', { name: 'Referencia (L/100 km)' })).toBeInTheDocument();
    const rows = rowElements();
    expect(within(rows[0]!).getByText('8.20 L/100 km')).toBeInTheDocument();
    expect(within(rows[0]!).getAllByText(/r\.ortega/).length).toBeGreaterThanOrEqual(1);
    expect(within(rows[1]!).getByText('sin referencia')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Sin captura')).toBeInTheDocument();
    expect(screen.queryByText(/km\/L/)).not.toBeInTheDocument();

    await userEvent.setup().click(within(rows[0]!).getByRole('button', { name: 'Editar' }));
    const field = await screen.findByLabelText(/Rendimiento de referencia \(L\/100 km\)/);
    expect(field).toHaveValue('8.20');
    expect(screen.getByText(/De 0\.01 a 100\.00 L\/100 km · hasta dos decimales/)).toBeInTheDocument();
    expect(screen.getByText(/Vacío = sin referencia/)).toBeInTheDocument();
    expect(screen.getByText(/Último cambio de referencia: r\.ortega/)).toBeInTheDocument();
    expect(screen.queryByText(/km\/L/)).not.toBeInTheDocument();
  });

  it('guarda primero los campos de E09 y luego la referencia con la franja de conservación', async () => {
    const unit1 = makeUnit({ id: UNIT_1, code: 'U-01', plate: 'JHM-1' });
    const ref1 = makeReference(unit1, { fuelReferenceL100km: '8.20' });
    const calls = setupFetch({
      catalogs: makeCatalogs([unit1]),
      references: [ref1],
      onUpdate: (_list, id, body) => {
        expect(id).toBe(UNIT_1);
        expect(body).toEqual({ code: 'U-01', plate: 'JHM-2' });
        return {
          status: 200,
          body: { ...unit1, plate: 'JHM-2', updatedAt: NEW_ISO, updatedByName: 'R. Ortega' },
        };
      },
      onReference: (id, body) => {
        expect(id).toBe(UNIT_1);
        expect(body).toEqual({ fuelReferenceL100km: '8.50' });
        return {
          status: 200,
          body: makeReference(unit1, {
            fuelReferenceL100km: '8.50',
            updatedAt: NEW_ISO,
            updatedByName: 'R. Ortega',
          }),
        };
      },
    });
    const user = userEvent.setup();
    renderRoute();
    await screen.findByRole('tab', { name: 'Unidades 1' });

    await user.click(screen.getByRole('button', { name: 'Editar' }));
    const plate = await screen.findByLabelText(/^Placa/);
    await user.clear(plate);
    await user.type(plate, 'JHM-2');
    const reference = screen.getByLabelText(/Rendimiento de referencia/);
    await user.clear(reference);
    await user.type(reference, '8.5');
    await user.click(screen.getByRole('button', { name: 'Guardar unidad' }));

    expect(
      await screen.findByText(
        'Referencia de U-01 actualizada: 8.50 L/100 km. Las comparaciones nuevas usarán esta referencia; los tramos ya cerrados conservan la suya.',
      ),
    ).toBeInTheDocument();
    expect(calls.patches()).toHaveLength(1);
    expect(calls.referencePuts()).toHaveLength(1);
    const patchIndex = calls.calls.findIndex((call) => call.method === 'PATCH');
    const putIndex = calls.calls.findIndex((call) => call.method === 'PUT');
    expect(patchIndex).toBeGreaterThanOrEqual(0);
    expect(putIndex).toBeGreaterThan(patchIndex);
    const row = rowElements()[0]!;
    expect(within(row).getByText('8.50 L/100 km')).toBeInTheDocument();
    expect(within(row).getAllByText(/R\. Ortega/).length).toBeGreaterThanOrEqual(1);
  });

  it('en alta crea la unidad primero y luego fija la referencia', async () => {
    const unit1 = makeUnit({ id: UNIT_1, code: 'U-01' });
    const calls = setupFetch({
      catalogs: makeCatalogs([unit1]),
      onCreate: (_list, body) => {
        expect(body).toEqual({ code: 'U-05', plate: 'JHM-3350-D' });
        return {
          status: 201,
          body: makeUnit({
            id: NEW_UNIT_ID,
            code: 'U-05',
            plate: 'JHM-3350-D',
            updatedByName: 'R. Ortega',
          }),
        };
      },
      onReference: (id, body) => {
        expect(id).toBe(NEW_UNIT_ID);
        expect(body).toEqual({ fuelReferenceL100km: '7.50' });
        return {
          status: 200,
          body: {
            unitId: NEW_UNIT_ID,
            code: 'U-05',
            plate: 'JHM-3350-D',
            isActive: true,
            fuelReferenceL100km: '7.50',
            referenceKmPerL: '13.3333',
            updatedAt: NEW_ISO,
            updatedByName: 'R. Ortega',
          },
        };
      },
    });
    const user = userEvent.setup();
    renderRoute();
    await screen.findByRole('tab', { name: 'Unidades 1' });

    await user.click(screen.getByRole('button', { name: '+ Nueva unidad' }));
    await user.type(screen.getByLabelText(/^Código/), 'U-05');
    await user.type(screen.getByLabelText(/^Placa/), 'JHM-3350-D');
    await user.type(screen.getByLabelText(/Rendimiento de referencia/), '7.5');
    await user.click(screen.getByRole('button', { name: 'Guardar unidad' }));

    expect(
      await screen.findByText(
        'Referencia de U-05 actualizada: 7.50 L/100 km. Las comparaciones nuevas usarán esta referencia; los tramos ya cerrados conservan la suya.',
      ),
    ).toBeInTheDocument();
    expect(calls.posts()).toHaveLength(1);
    expect(calls.referencePuts()).toHaveLength(1);
    expect(
      calls.calls.findIndex((call) => call.method === 'POST'),
    ).toBeLessThan(calls.calls.findIndex((call) => call.method === 'PUT'));
    expect(screen.getByRole('tab', { name: 'Unidades 2' })).toBeInTheDocument();
    const row = rowElements()[1]!;
    expect(within(row).getByText('U-05')).toBeInTheDocument();
    expect(within(row).getByText('7.50 L/100 km')).toBeInTheDocument();
  });

  it('marca en línea valor fuera de rango o con tres decimales y no envía la escritura', async () => {
    const unit1 = makeUnit({ id: UNIT_1, code: 'U-01' });
    const calls = setupFetch({
      catalogs: makeCatalogs([unit1]),
      references: [makeReference(unit1, { fuelReferenceL100km: '8.20' })],
    });
    const user = userEvent.setup();
    renderRoute();
    await screen.findByRole('tab', { name: 'Unidades 1' });
    await user.click(screen.getByRole('button', { name: 'Editar' }));
    const reference = await screen.findByLabelText(/Rendimiento de referencia/);
    await user.clear(reference);
    await user.type(reference, '8.205');
    await user.click(screen.getByRole('button', { name: 'Guardar unidad' }));

    expect(await screen.findByText('Usa hasta dos decimales.')).toBeInTheDocument();
    expect(
      screen.getByText('No se guardó la referencia de U-01: revisa el campo.'),
    ).toBeInTheDocument();
    expect(calls.patches()).toHaveLength(0);
    expect(calls.referencePuts()).toHaveLength(0);

    await user.clear(reference);
    await user.type(reference, '120');
    await user.click(screen.getByRole('button', { name: 'Guardar unidad' }));
    expect(
      await screen.findByText('Captura un valor entre 0.01 y 100.00 L/100 km.'),
    ).toBeInTheDocument();

    await user.clear(reference);
    await user.type(reference, '0');
    await user.click(screen.getByRole('button', { name: 'Guardar unidad' }));
    expect(
      await screen.findByText('Captura un valor entre 0.01 y 100.00 L/100 km.'),
    ).toBeInTheDocument();

    await user.clear(reference);
    await user.type(reference, '100.01');
    await user.click(screen.getByRole('button', { name: 'Guardar unidad' }));
    expect(
      await screen.findByText('Captura un valor entre 0.01 y 100.00 L/100 km.'),
    ).toBeInTheDocument();
    expect(calls.patches()).toHaveLength(0);
    expect(calls.referencePuts()).toHaveLength(0);
  });

  it('retira la referencia con null conservando autor y hora del cambio', async () => {
    const unit1 = makeUnit({ id: UNIT_1, code: 'U-01' });
    const calls = setupFetch({
      catalogs: makeCatalogs([unit1]),
      references: [makeReference(unit1, { fuelReferenceL100km: '8.20' })],
      onReference: (id, body) => {
        expect(id).toBe(UNIT_1);
        expect(body).toEqual({ fuelReferenceL100km: null });
        return {
          status: 200,
          body: makeReference(unit1, {
            fuelReferenceL100km: null,
            updatedAt: NEW_ISO,
            updatedByName: 'R. Ortega',
          }),
        };
      },
    });
    const user = userEvent.setup();
    renderRoute();
    await screen.findByRole('tab', { name: 'Unidades 1' });
    await user.click(screen.getByRole('button', { name: 'Editar' }));
    await user.clear(await screen.findByLabelText(/Rendimiento de referencia/));
    await user.click(screen.getByRole('button', { name: 'Guardar unidad' }));

    expect(
      await screen.findByText(
        'Referencia de U-01 retirada: la unidad queda sin referencia y sus comparaciones de tramo serán incompletas hasta fijar una nueva.',
      ),
    ).toBeInTheDocument();
    expect(calls.patches()).toHaveLength(0);
    expect(calls.referencePuts()).toHaveLength(1);
    const row = rowElements()[0]!;
    expect(within(row).getByText('sin referencia')).toBeInTheDocument();
    expect(within(row).getAllByText(/R\. Ortega/).length).toBeGreaterThanOrEqual(2);
    expect(within(row).queryByText('Sin captura')).not.toBeInTheDocument();
  });

  it('si falla la referencia tras editar E09, el reintento no repite el PATCH', async () => {
    const unit1 = makeUnit({ id: UNIT_1, code: 'U-01', plate: 'JHM-1' });
    let attempts = 0;
    const calls = setupFetch({
      catalogs: makeCatalogs([unit1]),
      references: [makeReference(unit1, { fuelReferenceL100km: '8.20' })],
      onUpdate: (_list, id, body) => ({
        status: 200,
        body: {
          ...unit1,
          code: String(body.code),
          plate: body.plate as string | null,
          updatedAt: NEW_ISO,
          updatedByName: 'R. Ortega',
        },
      }),
      onReference: (id, body) => {
        attempts += 1;
        if (attempts === 1) throw new TypeError('Failed to fetch');
        return {
          status: 200,
          body: makeReference(unit1, {
            fuelReferenceL100km: body.fuelReferenceL100km as string | null,
            updatedAt: NEW_ISO,
            updatedByName: 'R. Ortega',
          }),
        };
      },
    });
    const user = userEvent.setup();
    renderRoute();
    await screen.findByRole('tab', { name: 'Unidades 1' });
    await user.click(screen.getByRole('button', { name: 'Editar' }));
    const plate = await screen.findByLabelText(/^Placa/);
    await user.clear(plate);
    await user.type(plate, 'JHM-2');
    await user.clear(screen.getByLabelText(/Rendimiento de referencia/));
    await user.type(screen.getByLabelText(/Rendimiento de referencia/), '8.50');
    await user.click(screen.getByRole('button', { name: 'Guardar unidad' }));

    expect(
      (await screen.findAllByText('No se guardó la referencia: el servicio no respondió.'))
        .length,
    ).toBeGreaterThanOrEqual(1);
    expect(calls.patches()).toHaveLength(1);
    expect(calls.referencePuts()).toHaveLength(1);
    expect(screen.getByLabelText(/Rendimiento de referencia/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Guardar unidad' }));
    expect(
      await screen.findByText(
        'Referencia de U-01 actualizada: 8.50 L/100 km. Las comparaciones nuevas usarán esta referencia; los tramos ya cerrados conservan la suya.',
      ),
    ).toBeInTheDocument();
    expect(calls.patches()).toHaveLength(1);
    expect(calls.referencePuts()).toHaveLength(2);
  });

  it('si fallan las referencias, el catálogo E09 sigue disponible y no muestra un falso sin referencia', async () => {
    const unit1 = makeUnit({ id: UNIT_1, code: 'U-01', plate: 'JHM-1' });
    const calls = setupFetch({
      catalogs: makeCatalogs([unit1]),
      references: [makeReference(unit1, { fuelReferenceL100km: '8.20' })],
      failReferences: 1,
    });
    const user = userEvent.setup();
    renderRoute();

    expect(
      await screen.findByText('No se pudieron cargar las referencias de combustible.'),
    ).toBeInTheDocument();
    const row = rowElements()[0]!;
    expect(within(row).getByText('U-01')).toBeInTheDocument();
    expect(within(row).getByText('No disponible')).toBeInTheDocument();
    expect(within(row).queryByText('sin referencia')).not.toBeInTheDocument();

    await user.click(within(row).getByRole('button', { name: 'Editar' }));
    expect(screen.queryByLabelText(/Rendimiento de referencia/)).not.toBeInTheDocument();
    expect(screen.getByText(/Último cambio de referencia: No disponible/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    await user.click(screen.getAllByRole('button', { name: 'Reintentar' })[0]!);
    await waitFor(() =>
      expect(within(rowElements()[0]!).getByText('8.20 L/100 km')).toBeInTheDocument(),
    );
    expect(calls.calls.filter((call) => call.url.includes('/admin/combustible/referencias')))
      .toHaveLength(2);
  });

  it('si falla la referencia tras el alta, la unidad queda guardada y el formulario sigue abierto para reintentar', async () => {
    const unit1 = makeUnit({ id: UNIT_1, code: 'U-01' });
    let attempts = 0;
    const calls = setupFetch({
      catalogs: makeCatalogs([unit1]),
      onCreate: () => ({
        status: 201,
        body: makeUnit({ id: NEW_UNIT_ID, code: 'U-05', plate: 'JHM-3350-D' }),
      }),
      onReference: (id) => {
        attempts += 1;
        if (attempts === 1) throw new TypeError('Failed to fetch');
        return {
          status: 200,
          body: {
            unitId: id,
            code: 'U-05',
            plate: 'JHM-3350-D',
            isActive: true,
            fuelReferenceL100km: '7.50',
            referenceKmPerL: '13.3333',
            updatedAt: NEW_ISO,
            updatedByName: 'R. Ortega',
          },
        };
      },
    });
    const user = userEvent.setup();
    renderRoute();
    await screen.findByRole('tab', { name: 'Unidades 1' });
    await user.click(screen.getByRole('button', { name: '+ Nueva unidad' }));
    await user.type(screen.getByLabelText(/^Código/), 'U-05');
    await user.type(screen.getByLabelText(/^Placa/), 'JHM-3350-D');
    await user.type(screen.getByLabelText(/Rendimiento de referencia/), '7.5');
    await user.click(screen.getByRole('button', { name: 'Guardar unidad' }));

    expect(
      (await screen.findAllByText('No se guardó la referencia: el servicio no respondió.'))
        .length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('tab', { name: 'Unidades 2' })).toBeInTheDocument();
    const row = rowElements()[1]!;
    expect(within(row).getByText('U-05')).toBeInTheDocument();
    expect(screen.getByLabelText(/Rendimiento de referencia/)).toBeInTheDocument();
    expect(calls.posts()).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Guardar unidad' }));
    expect(
      await screen.findByText(
        'Referencia de U-05 actualizada: 7.50 L/100 km. Las comparaciones nuevas usarán esta referencia; los tramos ya cerrados conservan la suya.',
      ),
    ).toBeInTheDocument();
    expect(calls.posts()).toHaveLength(1);
    expect(calls.patches()).toHaveLength(0);
    expect(calls.referencePuts()).toHaveLength(2);
    await waitFor(() =>
      expect(within(rowElements()[1]!).getByText('7.50 L/100 km')).toBeInTheDocument(),
    );
  });
});
