import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import type {
  FuelLoadDetail,
  FuelLoadSummary,
  FuelSegmentDetail,
  Role,
} from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';

const USER_ID = '01950000-0000-7000-8000-000000000001';
const UNIT_ID = '01950000-0000-7000-8000-000000000101';
const LOAD_ID = '01950000-0000-7000-8000-000000000201';
const SEGMENT_ID = '01950000-0000-7000-8000-000000000301';
const ISO = '2026-12-15T18:05:00.000Z';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeLoad(overrides: Partial<FuelLoadSummary> = {}): FuelLoadSummary {
  return {
    id: LOAD_ID,
    unitId: UNIT_ID,
    unitCode: 'U-01',
    unitPlate: 'JHM-2481-A',
    occurredAt: ISO,
    capturedAt: '2026-12-15T18:07:00.000Z',
    capturedById: USER_ID,
    capturedByName: 'Supervisora López',
    liters: '10.00',
    costMxn: '250.00',
    isFull: false,
    note: null,
    hasPhoto: false,
    correctedAt: null,
    correctedById: null,
    version: 1,
    segmentId: SEGMENT_ID,
    outsideSegment: false,
    ...overrides,
  };
}

function makeDetail(
  load: Partial<FuelLoadSummary> = {},
  extra: Partial<FuelLoadDetail> = {},
): FuelLoadDetail {
  const baseLoad = makeLoad(load);
  return {
    load: baseLoad,
    revisions: [
      {
        id: '01950000-0000-7000-8000-000000000401',
        revision: 1,
        action: 'captura',
        actorId: USER_ID,
        actorName: 'Supervisora López',
        recordedAt: baseLoad.capturedAt,
        changedFields: ['unitId', 'occurredAt', 'liters', 'costMxn', 'isFull', 'note'],
        snapshot: {
          ...baseLoad,
          previous: null,
        },
      },
    ],
    photo: null,
    segment: {
      id: SEGMENT_ID,
      status: 'abierto',
      openedAt: ISO,
      closedAt: null,
    },
    ...extra,
  };
}

function makeSegmentDetail(isFrozen: boolean, id = SEGMENT_ID): FuelSegmentDetail {
  return {
    segment: {
      id,
      unitId: UNIT_ID,
      unitCode: 'U-01',
      status: 'cerrado',
      openedAt: ISO,
      closedAt: '2026-12-15T21:00:00.000Z',
      openedByLoadId: '01950000-0000-7000-8000-000000000202',
      closedByLoadId: LOAD_ID,
      liters: '10.00',
      costMxn: '250.00',
      distanceM: 100_000,
      observedDistanceM: 100_000,
      estimatedDistanceM: 0,
      completeness: 'completo',
      incompleteReasons: [],
      frozenAt: isFrozen ? '2026-12-16T08:45:00.000Z' : null,
      isFrozen,
      calculatedAt: '2026-12-15T21:00:05.000Z',
      comparison: null,
    },
    loads: [],
    trips: [],
  };
}

function roleUser(role: Role) {
  const usernames: Record<Role, string> = {
    supervisor: 'm.lopez',
    dueno: 'd.ramirez',
    administrador: 'r.ortega',
    vendedor: 'v.ventas',
  };
  return {
    id: USER_ID,
    username: usernames[role],
    fullName: role === 'supervisor' ? 'Supervisora López' : 'Usuario de Prueba',
    role,
    mustChangePassword: false,
  };
}

function renderAt(path: string) {
  const router = createMemoryRouter([{ path: '*', element: <AppRoutes /> }], {
    initialEntries: [path],
  });
  return render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
}

interface MockOptions {
  role?: Role;
  loads?: FuelLoadSummary[];
  failList?: boolean;
  detail?: (id: string) => FuelLoadDetail;
  onCreate?: (body: Record<string, unknown>) => Response;
  onPatch?: (id: string, body: Record<string, unknown>) => Response;
  onPhotoPut?: (id: string) => Response;
  onPhotoDelete?: (id: string) => Response;
  onDetailGet?: (id: string) => FuelLoadDetail | Response;
  onSegmentGet?: (
    id: string,
  ) => FuelSegmentDetail | Response | Promise<FuelSegmentDetail | Response>;
  failUnitsOnce?: boolean;
  fuelUnits?: Array<{ id: string; code: string; plate: string | null; isActive: boolean }>;
}

function mockApi(options: MockOptions = {}) {
  const role = options.role ?? 'supervisor';
  const calls: Array<{ url: string; method: string; body: unknown; contentType: string | null }> = [];
  let loads = options.loads ?? [];
  let unitsFailures = options.failUnitsOnce ? 1 : 0;
  let detailFactory =
    options.detail ??
    ((id: string) => makeDetail(loads.find((item) => item.id === id) ?? {}));
  let detailGetHandler = options.onDetailGet;

  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    let parsedBody: unknown = init?.body;
    if (typeof init?.body === 'string') {
      try {
        parsedBody = JSON.parse(init.body);
      } catch {
        parsedBody = init.body;
      }
    }
    calls.push({
      url,
      method,
      body: parsedBody,
      contentType: headers.get('Content-Type'),
    });

    if (url.endsWith('/auth/me')) {
      return jsonResponse({
        user: roleUser(role),
        companyConfigured: true,
        distributionCenter: { lat: 21.1, lng: -101.6 },
      });
    }
    if (url.endsWith('/fuel/units')) {
      if (unitsFailures > 0) {
        unitsFailures -= 1;
        return jsonResponse({ code: 'INTERNAL_ERROR', message: 'Fallo de prueba.' }, 500);
      }
      return jsonResponse({
        items: options.fuelUnits ?? [
          { id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
        ],
      });
    }
    if (url.includes('/fuel/segments/') && method === 'GET') {
      const id = url.split('/fuel/segments/')[1]!.split('?')[0]!;
      if (options.onSegmentGet) {
        const result = await options.onSegmentGet(id);
        return result instanceof Response ? result : jsonResponse(result);
      }
      return jsonResponse({ code: 'FUEL_SEGMENT_NOT_FOUND', message: 'No existe.' }, 404);
    }
    if (url.endsWith('/dispatch/catalogs')) {
      return jsonResponse({
        units: [{ id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true }],
        operators: [],
        assistants: [],
        fuelStations: [],
        warehouses: [],
        settings: { stopServiceMinutes: 15, dispatchReservationMinutes: 20 },
      });
    }
    if (url.includes('/admin/users')) {
      return jsonResponse({ items: [], nextCursor: null });
    }
    if (url.includes('/fuel/loads') && url.includes('/photo')) {
      const id = url.split('/fuel/loads/')[1]!.split('/photo')[0]!;
      if (method === 'PUT') {
        if (options.onPhotoPut) return options.onPhotoPut(id);
        return jsonResponse({
          fuelLoadId: id,
          mediaType: 'image/jpeg',
          byteSize: 8,
          sha256Hex: 'a'.repeat(64),
          uploadedById: USER_ID,
          uploadedByName: 'Supervisora López',
          uploadedAt: '2026-12-15T18:10:00.000Z',
        });
      }
      if (method === 'DELETE') {
        if (options.onPhotoDelete) return options.onPhotoDelete(id);
        return new Response(null, { status: 204 });
      }
    }
    if (url.includes('/fuel/loads/') && method === 'GET') {
      const id = url.split('/fuel/loads/')[1]!.split('?')[0]!;
      const result = detailGetHandler ? detailGetHandler(id) : detailFactory(id);
      return result instanceof Response ? result : jsonResponse(result);
    }
    if (url.includes('/fuel/loads/') && method === 'PATCH') {
      const id = url.split('/fuel/loads/')[1]!.split('?')[0]!;
      if (options.onPatch) {
        return options.onPatch(id, parsedBody as Record<string, unknown>);
      }
      const current = loads.find((item) => item.id === id) ?? makeLoad();
      return jsonResponse(
        makeDetail(
          {
            ...current,
            ...(parsedBody as Partial<FuelLoadSummary>),
            version: current.version + 1,
            correctedAt: '2026-12-15T18:32:00.000Z',
            correctedById: USER_ID,
          },
          {
            revisions: [
              ...makeDetail(current).revisions,
              {
                id: '01950000-0000-7000-8000-000000000402',
                revision: 2,
                action: 'correccion',
                actorId: USER_ID,
                actorName: 'Supervisora López',
                recordedAt: '2026-12-15T18:32:00.000Z',
                changedFields: Object.keys(parsedBody ?? {}),
                snapshot: {
                  ...current,
                  ...(parsedBody as Record<string, unknown>),
                  previous: { ...current },
                },
              },
            ],
          },
        ),
      );
    }
    if (url.includes('/fuel/loads') && method === 'GET') {
      if (options.failList) {
        return jsonResponse({ code: 'INTERNAL_ERROR', message: 'Fallo de prueba.' }, 500);
      }
      return jsonResponse({
        items: loads,
        counts: { total: loads.length },
        nextCursor: null,
      });
    }
    if (url.includes('/fuel/loads') && method === 'POST') {
      if (options.onCreate) return options.onCreate(parsedBody as Record<string, unknown>);
      const body = parsedBody as Record<string, unknown>;
      const created = makeLoad({
        id: LOAD_ID,
        unitId: String(body.unitId),
        unitCode: 'U-01',
        unitPlate: 'JHM-2481-A',
        occurredAt: typeof body.occurredAt === 'string' ? body.occurredAt : ISO,
        capturedAt: ISO,
        capturedByName: 'Supervisora López',
        liters: String(body.liters),
        costMxn: String(body.costMxn),
        isFull: Boolean(body.isFull),
        note: (body.note as string | null) ?? null,
        segmentId: SEGMENT_ID,
        outsideSegment: false,
      });
      loads = [created, ...loads];
      return jsonResponse(makeDetail(created), 201);
    }
    return jsonResponse({}, 404);
  });

  return {
    calls,
    fetchMock,
    setLoads(next: FuelLoadSummary[]) {
      loads = next;
    },
    setDetailGet(handler: (id: string) => FuelLoadDetail | Response) {
      detailGetHandler = handler;
    },
  };
}

describe('E04-S1 Combustible — Cargas, captura y corrección web', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('muestra la pestaña Cargas vacía, el formulario sin odómetro y valida campos antes de guardar', async () => {
    const mock = mockApi({ role: 'supervisor' });
    const user = userEvent.setup();
    renderAt('/combustible/cargas');

    await screen.findByText('Sin cargas de combustible.');
    expect(screen.getByRole('heading', { name: 'Combustible' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Cargas' })).toHaveAttribute('aria-selected', 'true');

    await user.click(screen.getByRole('button', { name: /Capturar carga/ }));
    expect(screen.getByText('Nueva carga de combustible')).toBeInTheDocument();
    expect(screen.getByText(/No hay campo de kilometraje/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/kilometraje|odómetro/i)).not.toBeInTheDocument();
    expect(
      screen.getByLabelText(/Hora de la carga/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Litros *')).toBeInTheDocument();
    expect(screen.getByLabelText('Costo *')).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: /Tanque lleno/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Lleno' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Parcial' })).not.toBeChecked();

    await user.click(screen.getByRole('button', { name: 'Guardar carga' }));
    await screen.findByText('Captura los litros.');
    expect(screen.getByText('Captura el costo en MXN.')).toBeInTheDocument();
    expect(screen.getByText('Marca si el tanque quedó lleno o parcial.')).toBeInTheDocument();
    expect(screen.getByText('No se guardó la carga: revisa los campos marcados.')).toBeInTheDocument();
    expect(mock.calls.some((call) => call.url.includes('/fuel/loads') && call.method === 'POST')).toBe(false);

    await user.selectOptions(screen.getByLabelText('Unidad *'), UNIT_ID);
    await user.type(screen.getByLabelText('Litros *'), '0');
    await user.type(screen.getByLabelText('Costo *'), '10.505');
    await user.click(screen.getByRole('radio', { name: 'Lleno' }));
    await user.click(screen.getByRole('button', { name: 'Guardar carga' }));
    await screen.findByText('Los litros deben ser mayores que cero.');
    expect(screen.getByText('Usa hasta dos decimales en el costo.')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Litros *'));
    await user.type(screen.getByLabelText('Litros *'), '42.50');
    await user.clear(screen.getByLabelText('Costo *'));
    await user.type(screen.getByLabelText('Costo *'), '1062.50');
    await user.click(screen.getByRole('button', { name: 'Guardar carga' }));

    await screen.findByText('Carga registrada: U-01 · 42.50 L · $1,062.50 · tanque lleno.');
    const postCall = mock.calls.find((call) => call.method === 'POST' && call.url.endsWith('/fuel/loads'));
    expect(postCall?.body).toEqual({
      unitId: UNIT_ID,
      liters: '42.50',
      costMxn: '1062.50',
      isFull: true,
      note: null,
    });
    expect(screen.getByText('42.50 L')).toBeInTheDocument();
    expect(screen.getByTestId(`fuel-load-row-${LOAD_ID}`)).toHaveTextContent('U-01');
  });

  it('muestra el rechazo retroactivo del servidor y conserva los valores capturados', async () => {
    mockApi({
      role: 'supervisor',
      onCreate: () =>
        jsonResponse(
          {
            code: 'FUEL_LOAD_RETROACTIVE',
            message: 'La fecha de la carga no puede ser anterior a su captura.',
            fields: { occurredAt: ['La fecha de la carga no puede ser anterior a su captura.'] },
          },
          400,
        ),
    });
    const user = userEvent.setup();
    renderAt('/combustible/cargas');
    await screen.findByText('Sin cargas de combustible.');
    await user.click(screen.getByRole('button', { name: /Capturar carga/ }));
    await user.selectOptions(screen.getByLabelText('Unidad *'), UNIT_ID);
    await user.type(screen.getByLabelText('Litros *'), '42.50');
    await user.type(screen.getByLabelText('Costo *'), '1062.50');
    await user.click(screen.getByRole('radio', { name: 'Parcial' }));
    fireEvent.change(screen.getByLabelText(/Hora de la carga/), {
      target: { value: '2026-12-15T10:00' },
    });
    await user.click(screen.getByRole('button', { name: 'Guardar carga' }));

    await screen.findByText('No se guardó la carga: la fecha es anterior a su captura.');
    expect(screen.getByText('La fecha de la carga no puede ser anterior a su captura.')).toBeInTheDocument();
    expect((screen.getByLabelText('Litros *') as HTMLInputElement).value).toBe('42.50');
    expect((screen.getByLabelText('Costo *') as HTMLInputElement).value).toBe('1062.50');
  });

  it('en sesión de dueño permite abrir el detalle en solo lectura sin acciones de captura, corrección ni foto', async () => {
    const load = makeLoad({ hasPhoto: true });
    mockApi({
      role: 'dueno',
      loads: [load],
      detail: () => makeDetail(load, { photo: null }),
    });
    const user = userEvent.setup();
    renderAt('/combustible/cargas');

    const row = await screen.findByTestId(`fuel-load-row-${LOAD_ID}`);
    expect(screen.queryByRole('button', { name: /Capturar carga/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Corregir/ })).not.toBeInTheDocument();
    await user.click(row);
    const detail = await screen.findByTestId('fuel-load-detail');
    expect(within(detail).getByText('Revisiones')).toBeInTheDocument();
    expect(within(detail).getAllByText(/Supervisora López/).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Corregir carga/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Adjuntar foto|Reemplazar foto/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Retirar foto/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Guardar/ })).not.toBeInTheDocument();
  });

  it('corrige una carga enviando solo los campos cambiados y actualiza la revisión', async () => {
    const load = makeLoad();
    const detail = makeDetail(load);
    const mock = mockApi({ role: 'supervisor', loads: [load], detail: () => detail });
    const user = userEvent.setup();
    renderAt('/combustible/cargas');

    await user.click(await screen.findByTestId(`fuel-load-row-${LOAD_ID}`));
    await screen.findByTestId('fuel-load-detail');
    await user.click(screen.getByRole('button', { name: 'Corregir carga' }));
    expect(screen.getByText('La unidad de una carga no se corrige.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar corrección' })).toBeDisabled();
    expect(screen.getByText('Sin cambios.')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Litros *'));
    await user.type(screen.getByLabelText('Litros *'), '12.50');
    await user.clear(screen.getByLabelText('Costo *'));
    await user.type(screen.getByLabelText('Costo *'), '312.50');
    await user.click(screen.getByRole('button', { name: 'Guardar corrección' }));

    await screen.findByText('Carga corregida: se registraron autor y hora; el tramo afectado se recalculó.');
    const patchCall = mock.calls.find((call) => call.method === 'PATCH');
    expect(patchCall?.body).toEqual({ liters: '12.50', costMxn: '312.50' });
    expect(screen.getByTestId('fuel-revision-2')).toHaveTextContent('corrección');
    expect(screen.getByTestId('fuel-revision-2')).toHaveTextContent('litros 10.00 → 12.50');

    await user.click(screen.getByRole('button', { name: 'Corregir carga' }));
    expect(screen.getByLabelText('Litros *')).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Guardar corrección' })).toBeDisabled();
  });

  it('bloquea la consulta y muestra el error específico cuando Desde supera Hasta', async () => {
    const mock = mockApi({ role: 'supervisor' });
    const user = userEvent.setup();
    renderAt('/combustible/cargas');
    await screen.findByText('Sin cargas de combustible.');

    const beforeCalls = mock.calls.filter((call) => call.url.includes('/fuel/loads')).length;
    await user.type(screen.getByLabelText('Desde'), '2026-12-20');
    await user.type(screen.getByLabelText('Hasta'), '2026-12-10');
    await user.click(screen.getByRole('button', { name: 'Aplicar filtros' }));

    expect(
      await screen.findByText('La fecha Desde no puede ser posterior a Hasta.'),
    ).toBeInTheDocument();
    expect(mock.calls.filter((call) => call.url.includes('/fuel/loads')).length).toBe(
      beforeCalls,
    );
    expect(screen.queryByText('No se pudieron cargar las cargas.')).not.toBeInTheDocument();
  });

  it('muestra el error de carga inicial y permite reintentar sin dejar Cargando…', async () => {
    mockApi({ role: 'supervisor', failList: true });
    renderAt('/combustible/cargas');
    const errors = await screen.findAllByText('No se pudieron cargar las cargas.');
    expect(errors.length).toBeGreaterThan(0);
    expect(screen.queryByText('Cargando cargas…')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
  });

  it('muestra el rechazo de tramo firme, bloquea métricas y permite corregir solo la nota', async () => {
    const load = makeLoad();
    const detail = makeDetail(load);
    let attempt = 0;
    const mock = mockApi({
      role: 'supervisor',
      loads: [load],
      detail: () => detail,
      onPatch: (_id, body) => {
        attempt += 1;
        if (attempt === 1) {
          return jsonResponse(
            {
              code: 'FUEL_SEGMENT_FROZEN',
              message: 'Tramo firme.',
            },
            409,
          );
        }
        return jsonResponse(
          makeDetail(
            { ...load, note: body.note as string, version: 2 },
            {
              revisions: [
                ...detail.revisions,
                {
                  id: '01950000-0000-7000-8000-000000000403',
                  revision: 2,
                  action: 'correccion',
                  actorId: USER_ID,
                  actorName: 'Supervisora López',
                  recordedAt: '2026-12-15T18:35:00.000Z',
                  changedFields: ['note'],
                  snapshot: { ...load, note: body.note, previous: { ...load } },
                },
              ],
            },
          ),
        );
      },
    });
    const user = userEvent.setup();
    renderAt('/combustible/cargas');

    await user.click(await screen.findByTestId(`fuel-load-row-${LOAD_ID}`));
    await screen.findByTestId('fuel-load-detail');
    await user.click(screen.getByRole('button', { name: 'Corregir carga' }));
    await user.clear(screen.getByLabelText('Litros *'));
    await user.type(screen.getByLabelText('Litros *'), '99.00');
    await user.click(screen.getByRole('button', { name: 'Guardar corrección' }));

    await screen.findByText(/No se guardó la corrección: el tramo al que afecta esta carga ya quedó firme/);
    expect(mock.calls.some((call) => call.url.includes(`/fuel/segments/${SEGMENT_ID}`))).toBe(true);
    expect(screen.getByLabelText('Litros *')).toBeDisabled();
    expect(screen.getByText(/El tramo de esta carga ya quedó firme/)).toBeInTheDocument();

    const noteInput = screen.getByLabelText(/Nota/);
    await user.type(noteInput, 'Nota permitida');
    await user.click(screen.getByRole('button', { name: 'Guardar corrección' }));
    await screen.findByText('Carga corregida: se registraron autor y hora; el tramo afectado se recalculó.');
    const patches = mock.calls.filter((call) => call.method === 'PATCH');
    expect(patches).toHaveLength(2);
    expect(patches[1]?.body).toEqual({ note: 'Nota permitida' });
  });

  it('adjunta, lee y retira la foto del comprobante con revisión y errores de archivo', async () => {
    const load = makeLoad({ hasPhoto: false });
    let photoAttached = false;
    const mock = mockApi({
      role: 'supervisor',
      loads: [load],
      detail: () =>
        makeDetail(
          { ...load, hasPhoto: photoAttached, version: photoAttached ? 2 : 1 },
          {
            photo: photoAttached
              ? {
                  fuelLoadId: LOAD_ID,
                  mediaType: 'image/jpeg',
                  byteSize: 8,
                  sha256Hex: 'a'.repeat(64),
                  uploadedById: USER_ID,
                  uploadedByName: 'Supervisora López',
                  uploadedAt: '2026-12-15T18:10:00.000Z',
                }
              : null,
            revisions: photoAttached
              ? [
                  ...makeDetail(load).revisions,
                  {
                    id: '01950000-0000-7000-8000-000000000404',
                    revision: 2,
                    action: 'foto_adjuntada',
                    actorId: USER_ID,
                    actorName: 'Supervisora López',
                    recordedAt: '2026-12-15T18:10:00.000Z',
                    changedFields: ['photo'],
                    snapshot: { ...load, hasPhoto: true, photo: { sha256Hex: 'a'.repeat(64) } },
                  },
                ]
              : makeDetail(load).revisions,
          },
        ),
      onPhotoPut: () => {
        photoAttached = true;
        return jsonResponse({
          fuelLoadId: LOAD_ID,
          mediaType: 'image/jpeg',
          byteSize: 8,
          sha256Hex: 'a'.repeat(64),
          uploadedById: USER_ID,
          uploadedByName: 'Supervisora López',
          uploadedAt: '2026-12-15T18:10:00.000Z',
        });
      },
      onPhotoDelete: () => {
        photoAttached = false;
        return new Response(null, { status: 204 });
      },
    });
    const user = userEvent.setup();
    renderAt('/combustible/cargas');

    await user.click(await screen.findByTestId(`fuel-load-row-${LOAD_ID}`));
    await screen.findByTestId('fuel-load-detail');
    expect(screen.getByText('Sin foto del comprobante (opcional).')).toBeInTheDocument();

    const input = screen.getByLabelText('Adjuntar foto');
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'comprobante.gif', { type: 'image/gif' })] },
    });
    const formatErrors = await screen.findAllByText('Formato no admitido: usa JPEG, PNG o WebP.');
    expect(formatErrors.length).toBeGreaterThan(0);
    expect(mock.calls.some((call) => call.method === 'PUT')).toBe(false);

    const valid = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])], 'comprobante.jpg', {
      type: 'image/jpeg',
    });
    fireEvent.change(screen.getByLabelText('Adjuntar foto'), {
      target: { files: [valid] },
    });

    await screen.findByText('Foto del comprobante adjunta a la carga.');
    expect(screen.getByText('Ver comprobante')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retirar foto' })).toBeInTheDocument();
    const putCall = mock.calls.find((call) => call.method === 'PUT');
    expect(putCall?.contentType).toBe('image/jpeg');

    await user.click(screen.getByRole('button', { name: 'Retirar foto' }));
    expect(screen.getByText('¿Retirar la foto? La carga se conserva.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retirar' }));
    await screen.findByText('Foto del comprobante retirada; la carga se conserva.');
    expect(screen.getByText('Sin foto del comprobante (opcional).')).toBeInTheDocument();
  });

  it('usa /fuel/units en el filtro con inactivas y mantiene la captura solo con activas', async () => {
    const inactiveId = '04950000-0000-7000-8000-000000000902';
    const mock = mockApi({
      role: 'supervisor',
      fuelUnits: [
        { id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
        { id: inactiveId, code: 'U-05', plate: 'JHM-3350-D', isActive: false },
      ],
    });
    const user = userEvent.setup();
    renderAt('/combustible/cargas');
    await screen.findByText('Sin cargas de combustible.');

    const filter = screen.getByLabelText('Unidad');
    expect(
      within(filter).getByRole('option', { name: 'U-05 · JHM-3350-D · inactiva' }),
    ).toBeInTheDocument();
    await user.selectOptions(filter, inactiveId);
    await user.click(screen.getByRole('button', { name: 'Aplicar filtros' }));
    await waitFor(() =>
      expect(
        mock.calls.some(
          (call) =>
            call.url.includes('/fuel/loads') && call.url.includes(`unitId=${inactiveId}`),
        ),
      ).toBe(true),
    );
    await user.click(screen.getByRole('button', { name: 'Limpiar filtros' }));
    await user.click(await screen.findByRole('button', { name: /Capturar carga/ }));
    const captureUnit = screen.getByLabelText('Unidad *');
    expect(
      within(captureUnit).queryByRole('option', { name: /U-05/ }),
    ).not.toBeInTheDocument();
    expect(
      within(captureUnit).getByRole('option', { name: 'U-01 · JHM-2481-A' }),
    ).toBeInTheDocument();
  });

  it('muestra el error de unidades del filtro y reintenta incluyendo inactivas', async () => {
    const inactiveId = '04950000-0000-7000-8000-000000000903';
    const mock = mockApi({
      role: 'supervisor',
      failUnitsOnce: true,
      fuelUnits: [
        { id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
        { id: inactiveId, code: 'U-05', plate: 'JHM-3350-D', isActive: false },
      ],
    });
    const user = userEvent.setup();
    renderAt('/combustible/cargas');
    await screen.findByText('Sin cargas de combustible.');
    expect(
      await screen.findByText('No se pudieron cargar las unidades.'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByLabelText('Unidad')).queryByRole('option', {
        name: 'U-05 · JHM-3350-D · inactiva',
      }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() =>
      expect(
        within(screen.getByLabelText('Unidad')).getByRole('option', {
          name: 'U-05 · JHM-3350-D · inactiva',
        }),
      ).toBeInTheDocument(),
    );
    expect(
      screen.queryByText('No se pudieron cargar las unidades.'),
    ).not.toBeInTheDocument();
    expect(mock.calls.filter((call) => call.url.endsWith('/fuel/units'))).toHaveLength(2);
  });

  it('abre el detalle de la carga desde el enlace profundo ?load=', async () => {
    const load = makeLoad();
    mockApi({
      role: 'supervisor',
      loads: [load],
      detail: () => makeDetail(load),
    });
    renderAt(`/combustible/cargas?load=${LOAD_ID}`);
    const detail = await screen.findByTestId('fuel-load-detail');
    expect(
      within(detail).getByRole('heading', { name: /Carga de combustible/ }),
    ).toBeInTheDocument();
    expect(detail).toHaveTextContent('Supervisora López');
  });

  it('abre una carga enlazada aunque no esté en la página listada ni haya filas', async () => {
    const load = makeLoad();
    mockApi({
      role: 'supervisor',
      loads: [],
      detail: () => makeDetail(load),
    });
    renderAt(`/combustible/cargas?load=${LOAD_ID}`);
    const detail = await screen.findByTestId('fuel-load-detail');
    expect(detail).toHaveTextContent('Carga de combustible');
    expect(screen.queryByText('Sin cargas de combustible.')).not.toBeInTheDocument();
    expect(screen.queryByText('Cargando cargas…')).not.toBeInTheDocument();
  });

  it('muestra el mensaje exacto cuando el enlace profundo apunta a una carga inexistente', async () => {
    mockApi({
      role: 'supervisor',
      loads: [makeLoad()],
      onDetailGet: () =>
        jsonResponse({ code: 'FUEL_LOAD_NOT_FOUND', message: 'La carga no existe.' }, 404),
    });
    renderAt(`/combustible/cargas?load=${LOAD_ID}`);
    expect(await screen.findByText('La carga ya no está disponible.')).toBeInTheDocument();
    expect(screen.getByTestId(`fuel-load-row-${LOAD_ID}`)).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Cargas' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('mantiene visible el estado vacío cuando el enlace profundo falla con la lista vacía', async () => {
    mockApi({
      role: 'supervisor',
      loads: [],
      onDetailGet: () =>
        jsonResponse({ code: 'FUEL_LOAD_NOT_FOUND', message: 'La carga no existe.' }, 404),
    });
    renderAt(`/combustible/cargas?load=${LOAD_ID}`);
    expect(await screen.findByText('La carga ya no está disponible.')).toBeInTheDocument();
    expect(await screen.findByText('Sin cargas de combustible.')).toBeInTheDocument();
    expect(screen.queryByTestId('fuel-load-detail')).not.toBeInTheDocument();
  });

  it('bloquea las métricas mientras verifica el tramo y las habilita si no está firme', async () => {
    const load = makeLoad();
    const detail = makeDetail(load);
    let resolveSegment!: (value: FuelSegmentDetail) => void;
    const segmentPromise = new Promise<FuelSegmentDetail>((resolve) => {
      resolveSegment = resolve;
    });
    const mock = mockApi({
      role: 'supervisor',
      loads: [load],
      detail: () => detail,
      onSegmentGet: () => segmentPromise,
    });
    const user = userEvent.setup();
    renderAt('/combustible/cargas');
    await user.click(await screen.findByTestId(`fuel-load-row-${LOAD_ID}`));
    await screen.findByTestId('fuel-load-detail');
    await user.click(screen.getByRole('button', { name: 'Corregir carga' }));

    expect(await screen.findByText('Verificando si el tramo está firme…')).toBeInTheDocument();
    expect(screen.getByLabelText('Litros *')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Guardar corrección' })).toBeDisabled();
    expect(screen.getByLabelText(/Nota/)).not.toBeDisabled();

    resolveSegment(makeSegmentDetail(false, SEGMENT_ID));
    await waitFor(() =>
      expect(screen.getByLabelText('Litros *')).not.toBeDisabled(),
    );
    expect(
      screen.queryByText('Verificando si el tramo está firme…'),
    ).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText('Litros *'));
    await user.type(screen.getByLabelText('Litros *'), '12.50');
    await user.click(screen.getByRole('button', { name: 'Guardar corrección' }));
    await screen.findByText(
      'Carga corregida: se registraron autor y hora; el tramo afectado se recalculó.',
    );
    expect(mock.calls.find((call) => call.method === 'PATCH')?.body).toEqual({
      liters: '12.50',
    });
  });

  it('bloquea las métricas antes de enviar cuando la consulta preventiva devuelve tramo firme', async () => {
    const load = makeLoad();
    const detail = makeDetail(load);
    const mock = mockApi({
      role: 'supervisor',
      loads: [load],
      detail: () => detail,
      onSegmentGet: (id) => makeSegmentDetail(true, id),
    });
    const user = userEvent.setup();
    renderAt('/combustible/cargas');
    await user.click(await screen.findByTestId(`fuel-load-row-${LOAD_ID}`));
    await screen.findByTestId('fuel-load-detail');
    await user.click(screen.getByRole('button', { name: 'Corregir carga' }));

    await waitFor(() =>
      expect(screen.getByLabelText('Litros *')).toBeDisabled(),
    );
    expect(screen.getByLabelText(/Hora de la carga/)).toBeDisabled();
    expect(screen.getByLabelText('Costo *')).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Lleno' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Parcial' })).toBeDisabled();
    expect(
      screen.getByText(/El tramo de esta carga ya quedó firme/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Nota/)).not.toBeDisabled();
    expect(
      mock.calls.some((call) => call.url.endsWith(`/fuel/segments/${SEGMENT_ID}`)),
    ).toBe(true);
    expect(mock.calls.some((call) => call.method === 'PATCH')).toBe(false);

    await user.type(screen.getByLabelText(/Nota/), 'Nota permitida');
    await user.click(screen.getByRole('button', { name: 'Guardar corrección' }));
    await screen.findByText(
      'Carga corregida: se registraron autor y hora; el tramo afectado se recalculó.',
    );
    const patches = mock.calls.filter((call) => call.method === 'PATCH');
    expect(patches).toHaveLength(1);
    expect(patches[0]?.body).toEqual({ note: 'Nota permitida' });
  });

  it('redirige al administrador fuera de /combustible', async () => {
    mockApi({ role: 'administrador' });
    renderAt('/combustible/cargas');
    await screen.findByRole('heading', { name: 'Cuentas y roles' });
    expect(screen.queryByRole('heading', { name: 'Combustible' })).not.toBeInTheDocument();
  });
});
