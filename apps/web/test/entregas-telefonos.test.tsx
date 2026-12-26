import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type {
  CreateMobileDeviceResponse,
  MobileDeviceDetail,
  MobileDeviceSummary,
  Role,
  TripSummary,
} from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';

const USER_ID = '01950000-0000-7000-8000-000000000001';
const DEVICE_1 = '01950000-0000-7000-8000-000000001001';
const DEVICE_2 = '01950000-0000-7000-8000-000000001002';
const TRIP_1 = '01950000-0000-7000-8000-000000002001';
const TRIP_2 = '01950000-0000-7000-8000-000000002002';
const ISO = '2026-12-25T16:24:35.000Z';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function roleUser(role: Role) {
  return {
    id: USER_ID,
    username: role === 'supervisor' ? 'm.lopez' : 'usuario.prueba',
    fullName: 'Usuario de Prueba',
    role,
    mustChangePassword: false,
  };
}

function renderAt(route: string) {
  window.history.pushState({}, '', route);
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={[route]}>
        <AppRoutes />
      </MemoryRouter>
    </AuthProvider>,
  );
}

function makeTrip(tripNumber: number, id = TRIP_1): TripSummary {
  return {
    id,
    tripNumber,
    operationalDate: '2026-12-25',
    status: 'en_curso',
    startSource: null,
    unit: { id: '01950000-0000-7000-8000-000000003001', code: 'U-01', plate: 'JHM-2481-A', isActive: true },
    operator: { id: '01950000-0000-7000-8000-000000003002', fullName: 'Luis Ramírez', phone: null, isActive: true },
    assistantCount: 0,
    stopCount: 2,
    deliveryCount: 4,
    plannedDepartureAt: ISO,
    plannedReturnAt: null,
    startedAt: ISO,
    closedAt: null,
    cancelledAt: null,
    totalDurationSeconds: 1800,
    totalDistanceMeters: 15000,
  };
}

function makeDevice(overrides: Partial<MobileDeviceSummary> = {}): MobileDeviceSummary {
  return {
    id: DEVICE_1,
    alias: 'Teléfono 01',
    status: 'vinculado',
    appVersion: '1.0.0',
    appBuild: 1,
    updateRequired: false,
    deviceModel: 'Android',
    osVersion: '14',
    publishedTrip: {
      tripId: TRIP_1,
      tripNumber: 42,
      operationalDate: '2026-12-25',
      status: 'en_curso',
      unit: { id: '01950000-0000-7000-8000-000000003001', code: 'U-01', plate: 'JHM-2481-A' },
    },
    activeCode: null,
    credentialIssuedAt: ISO,
    lastContactAt: ISO,
    lastSyncAt: ISO,
    lastQueue: {
      total: 3,
      pending: 2,
      error: 1,
      byType: { deliveries: 1, points: 1, closeSignals: 1 },
      oldestAt: ISO,
      reportedAt: ISO,
    },
    lastRevokedAt: null,
    lastRevokedBy: null,
    createdAt: ISO,
    updatedAt: ISO,
    ...overrides,
  };
}

function makeDetail(overrides: Partial<MobileDeviceDetail> = {}): MobileDeviceDetail {
  const summary = makeDevice(overrides);
  return {
    ...summary,
    queueItems: [],
    discardInstructions: [],
    ...overrides,
  };
}

function makeIssued(alias = 'Teléfono 02', code = 'GK-7F3K-92AB'): CreateMobileDeviceResponse {
  return {
    device: makeDetail({
      id: DEVICE_2,
      alias,
      status: 'pendiente_canje',
      publishedTrip: null,
      lastQueue: null,
      activeCode: {
        tripId: TRIP_1,
        tripNumber: 42,
        expiresAt: '2026-12-25T16:34:35.000Z',
        expired: false,
      },
    }),
    pairingCode: {
      code,
      pairingUri: `geokontrol://pair?code=${code}`,
      expiresAt: '2026-12-25T16:34:35.000Z',
      tripId: TRIP_1,
      tripNumber: 42,
    },
  };
}

function installBaseFetch(
  role: Role,
  options: {
    items?: MobileDeviceSummary[];
    details?: Record<string, MobileDeviceDetail>;
    trips?: TripSummary[];
    onCreate?: (body: { alias?: string; tripId: string }) => Response;
    onReissue?: (id: string, body: { tripId?: string }) => Response;
    onRevoke?: (id: string) => Response;
    onDiscard?: (id: string, body: Record<string, unknown>) => Response;
    listError?: Response;
  } = {},
) {
  const items = options.items ?? [makeDevice()];
  const details: Record<string, MobileDeviceDetail> = options.details ?? {
    [DEVICE_1]: makeDetail(),
  };
  const trips = options.trips ?? [makeTrip(42)];

  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (url.endsWith('/auth/me')) {
      return jsonResponse({
        user: roleUser(role),
        companyConfigured: true,
        distributionCenter: { lat: 21.1, lng: -101.6 },
      });
    }
    if (url.includes('/dispatch/trips?') || url.endsWith('/dispatch/trips')) {
      return jsonResponse({ items: trips, counts: { total: trips.length }, nextCursor: null });
    }
    if (url.includes('/mobile-devices') && url.includes('/pairing-codes') && method === 'POST') {
      const id = url.split('/mobile-devices/')[1]!.split('/')[0]!;
      const body = JSON.parse(String(init?.body ?? '{}')) as { tripId?: string };
      if (options.onReissue) return options.onReissue(id, body);
      const issued = makeIssued('Teléfono 01', 'GK-ABCD-2345');
      details[id] = issued.device;
      return jsonResponse(issued, 201);
    }
    if (url.includes('/mobile-devices/') && url.endsWith('/revoke') && method === 'POST') {
      const id = url.split('/mobile-devices/')[1]!.split('/')[0]!;
      if (options.onRevoke) return options.onRevoke(id);
      const revoked = makeDetail({ status: 'revocado', lastRevokedAt: ISO, lastRevokedBy: { id: USER_ID, fullName: 'Usuario de Prueba' } });
      details[id] = revoked;
      return jsonResponse(revoked);
    }
    if (url.includes('/mobile-devices/') && url.endsWith('/discard-instructions') && method === 'POST') {
      const id = url.split('/mobile-devices/')[1]!.split('/')[0]!;
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      if (options.onDiscard) return options.onDiscard(id, body);
      const isElement = typeof body.itemId === 'string';
      return jsonResponse(
        {
          id: '01950000-0000-7000-8000-000000009001',
          scope: isElement ? 'elemento' : 'cantidad',
          quantity: isElement ? 1 : Number(body.quantity ?? 1),
          knownQueueCount: 3,
          itemId: isElement ? body.itemId : null,
          itemKind: isElement ? body.itemKind : null,
          itemErrorCode: isElement ? (body.itemErrorCode ?? 'CLOSE_SIGNAL_TIME_IN_FUTURE') : null,
          reason: isElement ? body.reason : null,
          requestedBy: { id: USER_ID, fullName: 'Usuario de Prueba' },
          requestedAt: ISO,
          status: 'pendiente',
          deliveredAt: null,
          deliveredVia: null,
          appliedAt: null,
          appliedVia: null,
          appliedCount: null,
          appliedRemainingCount: null,
          ackItemId: null,
          ackItemKind: null,
          replacement: null,
        },
        201,
      );
    }
    if (url.match(/\/mobile-devices\/[0-9a-f-]+($|\?)/) && method === 'GET') {
      const id = url.split('/mobile-devices/')[1]!.split('?')[0]!;
      const detail = details[id];
      if (!detail) return jsonResponse({ code: 'MOBILE_DEVICE_NOT_FOUND', message: 'No existe.' }, 404);
      return jsonResponse(detail);
    }
    if (url.match(/\/mobile-devices\/[0-9a-f-]+($|\?)/) && method === 'PATCH') {
      const id = url.split('/mobile-devices/')[1]!.split('?')[0]!;
      const body = JSON.parse(String(init?.body ?? '{}')) as { alias: string };
      const updated = makeDetail({ ...(details[id] ?? makeDetail()), alias: body.alias });
      details[id] = updated;
      return jsonResponse(updated);
    }
    if (url.includes('/mobile-devices') && method === 'POST') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { alias?: string; tripId: string };
      if (options.onCreate) return options.onCreate(body);
      return jsonResponse(makeIssued(body.alias ?? 'Teléfono 01'), 201);
    }
    if (url.includes('/mobile-devices') && method === 'GET') {
      if (options.listError) return options.listError;
      const filtered = items.filter((item) => {
        const statusOk = url.includes('status=') ? url.includes(`status=${item.status}`) : true;
        return statusOk;
      });
      const counts = { total: items.length, vinculado: 0, pendiente_canje: 0, revocado: 0 };
      for (const item of items) counts[item.status] += 1;
      return jsonResponse({ items: filtered, counts, serverTime: ISO });
    }
    return jsonResponse({}, 404);
  });
}

describe('Entregas · Teléfonos (E03-S1 web)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('redirects vendedor and administrador away from /entregas without rendering content', async () => {
    installBaseFetch('vendedor');
    const vendor = renderAt('/entregas/telefonos');
    await waitFor(() => {
      expect(screen.queryByText('Entrega firmada')).not.toBeInTheDocument();
    });
    vendor.unmount();

    installBaseFetch('administrador');
    renderAt('/entregas/telefonos');
    await waitFor(() => {
      expect(screen.queryByText('Entrega firmada')).not.toBeInTheDocument();
    });
  });

  it('shows Evidencia only in read-only mode for dueño and redirects /entregas/telefonos to /entregas', async () => {
    installBaseFetch('dueno');
    renderAt('/entregas/telefonos');
    await screen.findByText('Entrega firmada');
    expect(screen.getAllByText('solo lectura').length).toBeGreaterThan(0);
    expect(screen.getByText('Evidencia de entrega')).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryByText('Teléfonos de campo')).not.toBeInTheDocument();
  });

  it('renders loading, empty and error states', async () => {
    let resolveList!: (response: Response) => void;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) {
        return jsonResponse({
          user: roleUser('supervisor'),
          companyConfigured: true,
          distributionCenter: null,
        });
      }
      if (url.includes('/dispatch/trips')) {
        return jsonResponse({ items: [], counts: { total: 0 }, nextCursor: null });
      }
      if (url.includes('/mobile-devices')) {
        return new Promise<Response>((resolve) => {
          resolveList = resolve;
        });
      }
      return jsonResponse({}, 404);
    });
    const first = renderAt('/entregas/telefonos');
    await screen.findByText('Cargando teléfonos…');
    resolveList(
      jsonResponse({
        items: [],
        counts: { total: 0, vinculado: 0, pendiente_canje: 0, revocado: 0 },
        serverTime: ISO,
      }),
    );
    await screen.findByText('Sin teléfonos emparejados.');
    first.unmount();

    installBaseFetch('supervisor', {
      listError: jsonResponse({ code: 'INTERNAL_ERROR', message: 'Fallo de prueba.' }, 500),
    });
    renderAt('/entregas/telefonos');
    await screen.findByRole('alert');
    expect(screen.getByText('Fallo de prueba.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
  });

  it('shows sin permiso when the API rejects a supervisor with 403', async () => {
    installBaseFetch('supervisor', {
      listError: jsonResponse({ code: 'FORBIDDEN', message: 'Sin permiso.' }, 403),
    });
    renderAt('/entregas/telefonos');
    await screen.findByText('Sin permiso');
    expect(screen.getByText(/Solo el supervisor puede administrar/)).toBeInTheDocument();
  });

  it('pairs a phone with alias, QR, code, expiry and reissues invalidating the previous code', async () => {
    const user = userEvent.setup();
    let createCalls = 0;
    installBaseFetch('supervisor', {
      items: [],
      details: {},
      onCreate: (body) => {
        createCalls += 1;
        expect(body).toEqual({ alias: 'Teléfono 01', tripId: TRIP_1 });
        return jsonResponse(makeIssued(body.alias ?? 'Teléfono 01', 'GK-7F3K-92AB'), 201);
      },
      onReissue: (_id, body) => {
        expect(body).toEqual({ tripId: TRIP_1 });
        return jsonResponse(makeIssued('Teléfono 01', 'GK-ABCD-2345'), 201);
      },
    });
    renderAt('/entregas/telefonos');
    expect(await screen.findByText('Emparejar teléfono y publicar viaje')).toBeInTheDocument();
    const aliasInput = screen.getByLabelText(/Alias del teléfono/);
    expect(aliasInput).toHaveValue('Teléfono 01');
    await screen.findByRole('option', { name: /V-42/ });
    await user.selectOptions(screen.getByLabelText(/Viaje publicado/), TRIP_1);
    await user.click(screen.getByRole('button', { name: 'Generar código de emparejamiento' }));
    expect(await screen.findByText('GK-7F3K-92AB')).toBeInTheDocument();
    const qr = screen.getByRole('img', { name: /Código QR de emparejamiento para V-42/ });
    expect(qr.tagName.toLowerCase()).toBe('svg');
    expect(qr.querySelectorAll('rect').length).toBeGreaterThan(0);
    expect(screen.queryByText('QR no disponible')).not.toBeInTheDocument();
    expect(screen.getByText(/Vigente hasta/)).toBeInTheDocument();
    expect(screen.getAllByText('pendiente de canje').length).toBeGreaterThan(0);
    expect(createCalls).toBe(1);

    await user.click(screen.getByRole('button', { name: 'Generar código nuevo' }));
    expect(await screen.findByText('GK-ABCD-2345')).toBeInTheDocument();
    expect(screen.getByText(/Código reemitido/)).toBeInTheDocument();
  });

  it('reports 409 MOBILE_TRIP_ALREADY_PAIRED when the trip is occupied', async () => {
    const user = userEvent.setup();
    installBaseFetch('supervisor', {
      items: [],
      details: {},
      onCreate: () =>
        jsonResponse(
          {
            code: 'MOBILE_TRIP_ALREADY_PAIRED',
            message:
              'El viaje ya tiene otro teléfono activo o un código pendiente de canje. Revoca ese teléfono o publica otro viaje.',
            fields: { tripId: ['El viaje ya tiene otro teléfono activo.'] },
          },
          409,
        ),
    });
    renderAt('/entregas/telefonos');
    await screen.findByText('Emparejar teléfono y publicar viaje');
    await screen.findByRole('option', { name: /V-42/ });
    await user.selectOptions(screen.getByLabelText(/Viaje publicado/), TRIP_1);
    await user.click(screen.getByRole('button', { name: 'Generar código de emparejamiento' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/ya tiene otro teléfono activo/);
  });

  it('suggests the next default alias when phones already exist and keeps row actions working with the detail open', async () => {
    const user = userEvent.setup();
    let createAlias: string | undefined;
    let revokeCalls = 0;
    installBaseFetch('supervisor', {
      items: [makeDevice()],
      details: { [DEVICE_1]: makeDetail() },
      onCreate: (body) => {
        createAlias = body.alias;
        return jsonResponse(makeIssued(body.alias ?? 'Teléfono 02'), 201);
      },
      onRevoke: () => {
        revokeCalls += 1;
        return jsonResponse(makeDetail({ status: 'revocado' }));
      },
    });
    renderAt('/entregas/telefonos');
    await screen.findByText('Emparejar teléfono y publicar viaje');
    await waitFor(() =>
      expect(screen.getByLabelText(/Alias del teléfono/)).toHaveValue('Teléfono 02'),
    );

    // Abre el detalle y luego usa la acción de la misma fila.
    const table = await screen.findByRole('table', { name: 'Teléfonos de campo emparejados' });
    const row = within(table).getByText('Teléfono 01').closest('tr')!;
    await user.click(within(row).getByRole('button', { name: 'Ver detalle' }));
    await screen.findByText('Teléfono · Teléfono 01');
    await user.click(within(row).getByRole('button', { name: 'Revocar teléfono' }));
    const drawer = screen.getByRole('region', { name: 'Ficha del teléfono' });
    expect(await within(drawer).findByText('¿Revocar este teléfono?')).toBeInTheDocument();
    await user.click(within(drawer).getAllByRole('button', { name: 'Revocar teléfono' }).at(-1)!);
    await waitFor(() => expect(revokeCalls).toBe(1));

    await user.selectOptions(screen.getByLabelText(/Viaje publicado/), TRIP_1);
    await user.click(screen.getByRole('button', { name: 'Generar código de emparejamiento' }));
    await waitFor(() => expect(createAlias).toBe('Teléfono 02'));
  });

  it('shows table, detail, last known queue, alias edit, revoke confirmation, discard instruction and re-link', async () => {
    const user = userEvent.setup();
    const revoked = makeDevice({
      id: DEVICE_2,
      alias: 'Teléfono 02',
      status: 'revocado',
      publishedTrip: {
        tripId: TRIP_1,
        tripNumber: 42,
        operationalDate: '2026-12-25',
        status: 'cerrado',
        unit: { id: '01950000-0000-7000-8000-000000003001', code: 'U-01', plate: null },
      },
      lastRevokedAt: ISO,
      lastRevokedBy: { id: USER_ID, fullName: 'Supervisor' },
    });
    let revokeBodyCalled = false;
    let discardBody: Record<string, unknown> | null = null;
    installBaseFetch('supervisor', {
      items: [makeDevice(), revoked],
      details: {
        [DEVICE_1]: makeDetail(),
        [DEVICE_2]: makeDetail({ ...revoked, discardInstructions: [] }),
      },
      trips: [makeTrip(42, TRIP_1), makeTrip(43, TRIP_2)],
      onRevoke: () => {
        revokeBodyCalled = true;
        return jsonResponse(makeDetail({ status: 'revocado', lastRevokedAt: ISO }));
      },
      onDiscard: (_id, body) => {
        discardBody = body;
        return jsonResponse(
          {
            id: '01950000-0000-7000-8000-000000009001',
            quantity: body.quantity,
            knownQueueCount: 3,
            requestedBy: { id: USER_ID, fullName: 'Usuario de Prueba' },
            requestedAt: ISO,
            status: 'pendiente',
            deliveredAt: null,
            appliedAt: null,
            appliedCount: null,
            appliedRemainingCount: null,
          },
          201,
        );
      },
      onReissue: (_id, body) => {
        expect(body).toEqual({ tripId: TRIP_1 });
        return jsonResponse(makeIssued('Teléfono 02'), 201);
      },
    });
    renderAt('/entregas/telefonos');
    const table = await screen.findByRole('table', { name: 'Teléfonos de campo emparejados' });
    expect(within(table).getByText('Teléfono 01')).toBeInTheDocument();
    expect(within(table).getAllByText(/Sin conexión no se conoce el estado actual/).length).toBe(2);
    expect(within(table).getAllByText(/Último conteo conocido:/).length).toBeGreaterThan(0);
    expect(within(table).getByText('revocado')).toBeInTheDocument();

    // Abre ficha del teléfono vinculado y muestra la confirmación en línea de revocación.
    const row1 = within(table).getByText('Teléfono 01').closest('tr')!;
    await user.click(within(row1).getByRole('button', { name: 'Revocar teléfono' }));
    const drawer = await screen.findByRole('region', { name: 'Ficha del teléfono' });
    expect(await within(drawer).findByText('¿Revocar este teléfono?')).toBeInTheDocument();
    expect(within(drawer).getByText(/último conteo conocido:/i)).toBeInTheDocument();
    await user.click(
      within(drawer).getAllByRole('button', { name: 'Revocar teléfono' }).at(-1)!,
    );
    await waitFor(() => expect(revokeBodyCalled).toBe(true));
    expect(await screen.findByText(/Teléfono revocado\./)).toBeInTheDocument();

    // Edita alias operativo en ficha.
    const refreshedTable = screen.getByRole('table', {
      name: 'Teléfonos de campo emparejados',
    });
    const refreshedRow1 = within(refreshedTable).getByText('Teléfono 01').closest('tr')!;
    await user.click(within(refreshedRow1).getByRole('button', { name: 'Ver detalle' }));
    await screen.findByText('Teléfono · Teléfono 01');
    const aliasInput = within(drawer).getByLabelText('Alias');
    await user.clear(aliasInput);
    await user.type(aliasInput, 'Operador ruta norte');
    await user.click(within(drawer).getByRole('button', { name: 'Guardar alias' }));
    expect(await screen.findByText(/Alias operativo actualizado/)).toBeInTheDocument();

    // Registra descarte explícito como instrucción.
    await user.click(within(drawer).getByRole('button', { name: 'Descartar pendientes…' }));
    expect(within(drawer).getByText('Confirmar descarte explícito')).toBeInTheDocument();
    const qty = within(drawer).getByLabelText(/Cantidad a descartar/);
    await user.clear(qty);
    await user.type(qty, '2');
    await user.click(within(drawer).getByRole('button', { name: 'Confirmar descarte' }));
    await waitFor(() => expect(discardBody).toEqual({ quantity: 2 }));
    expect(await screen.findByText(/Instrucción registrada: descartar hasta 2/)).toBeInTheDocument();

    // Re-vincular desde la fila revocada.
    const row2 = within(table).getByText('Teléfono 02').closest('tr')!;
    await user.click(within(row2).getByRole('button', { name: 'Re-vincular' }));
    expect(await screen.findByText(/Publicar o re-vincular/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Generar código de emparejamiento' }));
    expect(await screen.findByText('GK-7F3K-92AB')).toBeInTheDocument();
  });

  it('shows reported queue items, issues an element discard with mandatory reason and renders delivery/ack/replacement history', async () => {
    const user = userEvent.setup();
    const permanentId = '01950000-0000-7000-8000-000000008001';
    const pendingId = '01950000-0000-7000-8000-000000008002';
    const transientId = '01950000-0000-7000-8000-000000008003';
    const elementInstructionId = '01950000-0000-7000-8000-000000008101';
    const quantityInstructionId = '01950000-0000-7000-8000-000000008102';
    const originalDiscarded = '01950000-0000-7000-8000-000000008201';
    let elementBody: Record<string, unknown> | null = null;
    const detailWithData = makeDetail({
      queueItems: [
        {
          id: permanentId,
          kind: 'close_signal',
          status: 'error',
          errorCode: 'CLOSE_SIGNAL_TIME_IN_FUTURE',
          errorMessage: 'La señal está en el futuro.',
          tripId: TRIP_1,
          unitId: '01950000-0000-7000-8000-000000003001',
          capturedAt: ISO,
          replacesItemId: null,
          reportedAt: ISO,
        },
        {
          id: pendingId,
          kind: 'gps_point',
          status: 'pendiente',
          errorCode: null,
          errorMessage: null,
          tripId: TRIP_1,
          unitId: '01950000-0000-7000-8000-000000003001',
          capturedAt: ISO,
          replacesItemId: null,
          reportedAt: ISO,
        },
        {
          id: transientId,
          kind: 'gps_point',
          status: 'error',
          errorCode: 'RATE_LIMITED',
          errorMessage: 'Intenta más tarde.',
          tripId: TRIP_1,
          unitId: '01950000-0000-7000-8000-000000003001',
          capturedAt: ISO,
          replacesItemId: null,
          reportedAt: ISO,
        },
      ],
      discardInstructions: [
        {
          id: elementInstructionId,
          scope: 'elemento',
          quantity: 1,
          knownQueueCount: 3,
          itemId: originalDiscarded,
          itemKind: 'close_signal',
          itemErrorCode: 'CLOSE_SIGNAL_TIME_IN_FUTURE',
          reason: 'Reloj adelantado',
          requestedBy: { id: USER_ID, fullName: 'Usuario de Prueba' },
          requestedAt: ISO,
          status: 'aplicada',
          deliveredAt: ISO,
          deliveredVia: 'route_sheet',
          appliedAt: ISO,
          appliedVia: 'sync',
          appliedCount: 1,
          appliedRemainingCount: 2,
          ackItemId: originalDiscarded,
          ackItemKind: 'close_signal',
          replacement: {
            id: '01950000-0000-7000-8000-000000008301',
            instructionId: elementInstructionId,
            originalItemId: originalDiscarded,
            originalItemKind: 'close_signal',
            replacementItemId: '01950000-0000-7000-8000-000000008202',
            replacementItemKind: 'close_signal',
            reportedAt: ISO,
          },
        },
        {
          id: quantityInstructionId,
          scope: 'cantidad',
          quantity: 1,
          knownQueueCount: 2,
          itemId: null,
          itemKind: null,
          itemErrorCode: null,
          reason: null,
          requestedBy: { id: USER_ID, fullName: 'Usuario de Prueba' },
          requestedAt: ISO,
          status: 'entregada',
          deliveredAt: ISO,
          deliveredVia: 'sync',
          appliedAt: null,
          appliedVia: null,
          appliedCount: null,
          appliedRemainingCount: null,
          ackItemId: null,
          ackItemKind: null,
          replacement: null,
        },
      ],
    });
    installBaseFetch('supervisor', {
      items: [makeDevice()],
      details: { [DEVICE_1]: detailWithData },
      onDiscard: (_id, body) => {
        elementBody = body;
        return jsonResponse(
          {
            id: '01950000-0000-7000-8000-000000008103',
            scope: 'elemento',
            quantity: 1,
            knownQueueCount: 3,
            itemId: permanentId,
            itemKind: 'close_signal',
            itemErrorCode: 'CLOSE_SIGNAL_TIME_IN_FUTURE',
            reason: body.reason,
            requestedBy: { id: USER_ID, fullName: 'Usuario de Prueba' },
            requestedAt: ISO,
            status: 'pendiente',
            deliveredAt: null,
            deliveredVia: null,
            appliedAt: null,
            appliedVia: null,
            appliedCount: null,
            appliedRemainingCount: null,
            ackItemId: null,
            ackItemKind: null,
            replacement: null,
          },
          201,
        );
      },
    });
    renderAt('/entregas/telefonos');
    const table = await screen.findByRole('table', { name: 'Teléfonos de campo emparejados' });
    const row = within(table).getByText('Teléfono 01').closest('tr')!;
    await user.click(within(row).getByRole('button', { name: 'Ver detalle' }));
    const drawer = await screen.findByRole('region', { name: 'Ficha del teléfono' });
    expect(await within(drawer).findByText('Inventario reportado por el teléfono')).toBeInTheDocument();
    expect(within(drawer).getByText(new RegExp(permanentId))).toBeInTheDocument();
    expect(within(drawer).getAllByText('error permanente').length).toBeGreaterThan(0);
    expect(within(drawer).getAllByText('error transitorio').length).toBeGreaterThan(0);
    expect(within(drawer).getAllByText(/No elegible para descarte por elemento/).length).toBeGreaterThan(0);
    expect(within(drawer).getByText(/Entregada .* vía hoja de ruta/)).toBeInTheDocument();
    expect(within(drawer).getByText(/Aplicada .* vía sync/)).toBeInTheDocument();
    expect(within(drawer).getByText(new RegExp(`Acuse: close_signal ${originalDiscarded}`))).toBeInTheDocument();
    expect(
      within(drawer).getByText(/Reemplazo auditado UUIDv7: close_signal 01950000-0000-7000-8000-000000008202/),
    ).toBeInTheDocument();

    await user.click(
      within(drawer).getByRole('button', { name: 'Instruir descarte por elemento…' }),
    );
    const confirm = within(drawer).getByRole('button', {
      name: 'Confirmar descarte por elemento',
    });
    expect(confirm).toBeDisabled();
    const reason = within(drawer).getByLabelText('Motivo del descarte por elemento');
    await user.type(reason, '  Reloj adelantado del teléfono  ');
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    await waitFor(() =>
      expect(elementBody).toEqual({
        itemId: permanentId,
        itemKind: 'close_signal',
        itemErrorCode: 'CLOSE_SIGNAL_TIME_IN_FUTURE',
        reason: 'Reloj adelantado del teléfono',
      }),
    );
    expect(await screen.findByText(/Instrucción por elemento registrada/)).toBeInTheDocument();
  });

  it('shows the empty reported inventory state and surfaces element instruction errors', async () => {
    const user = userEvent.setup();
    const permanentId = '01950000-0000-7000-8000-000000008011';
    const detailWithItem = makeDetail({
      queueItems: [
        {
          id: permanentId,
          kind: 'delivery_event',
          status: 'error',
          errorCode: 'SYNC_ITEM_ID_CONFLICT',
          errorMessage: 'UUIDv7 repetido.',
          tripId: TRIP_1,
          unitId: '01950000-0000-7000-8000-000000003001',
          capturedAt: ISO,
          replacesItemId: null,
          reportedAt: ISO,
        },
      ],
    });
    installBaseFetch('supervisor', {
      details: { [DEVICE_1]: detailWithItem },
      onDiscard: () =>
        jsonResponse(
          {
            code: 'DISCARD_ITEM_ALREADY_INSTRUCTED',
            message: 'Ya existe una instrucción activa para este elemento.',
          },
          409,
        ),
    });
    const first = renderAt('/entregas/telefonos?phone=' + DEVICE_1);
    const drawer = await screen.findByRole('region', { name: 'Ficha del teléfono' });
    await within(drawer).findByText('Inventario reportado por el teléfono');
    await user.click(
      within(drawer).getByRole('button', { name: 'Instruir descarte por elemento…' }),
    );
    await user.type(
      within(drawer).getByLabelText('Motivo del descarte por elemento'),
      'Conflicto de UUID',
    );
    await user.click(
      within(drawer).getByRole('button', { name: 'Confirmar descarte por elemento' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ya existe una instrucción activa para este elemento.',
    );
    first.unmount();
    vi.restoreAllMocks();
    installBaseFetch('supervisor', {
      details: { [DEVICE_1]: makeDetail() },
    });
    renderAt('/entregas/telefonos?phone=' + DEVICE_1);
    const drawerEmpty = await screen.findByRole('region', { name: 'Ficha del teléfono' });
    expect(
      await within(drawerEmpty).findByText('Sin elementos reportados por el teléfono.'),
    ).toBeInTheDocument();
  });
});
