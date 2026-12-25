import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type {
  DeviceInventoryItem,
  DevicePhotoMeta,
  DeviceTraccarSync,
  DeviceVerification,
  DeviceVerificationStep,
  FuelUnitListResponse,
  Role,
} from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';

const USER_ID = '01950000-0000-7000-8000-000000000001';
const DEVICE_ID = '01950000-0000-7000-8000-000000001001';
const UNIT_ID = '01950000-0000-7000-8000-000000000101';
const ISO = '2026-12-24T16:24:35.000Z';
const SIGNED_AT = '2026-12-24T16:30:00.000Z';
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function roleUser(role: Role) {
  return {
    id: USER_ID,
    username: role === 'supervisor' ? 'm.lopez' : 'd.ramirez',
    fullName: role === 'supervisor' ? 'Supervisora López' : 'Dueña Ramírez',
    role,
    mustChangePassword: false,
  };
}

function mockMe(role: Role) {
  return jsonResponse({
    user: roleUser(role),
    companyConfigured: true,
    distributionCenter: { lat: 21.10421, lng: -101.62184 },
  });
}

function renderAt(initialRoute: string) {
  window.history.pushState({}, '', initialRoute);
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={[initialRoute]}>
        <AppRoutes />
      </MemoryRouter>
    </AuthProvider>,
  );
}

function makeSync(overrides: Partial<DeviceTraccarSync> = {}): DeviceTraccarSync {
  return {
    status: 'registrado',
    attempts: 2,
    lastAttemptAt: ISO,
    lastSyncedAt: ISO,
    lastError: null,
    ...overrides,
  };
}

function makeItem(overrides: Partial<DeviceInventoryItem> = {}): DeviceInventoryItem {
  return {
    id: DEVICE_ID,
    imei: '356938035643809',
    iccid: '8952140000000012345',
    model: 'FMC130',
    variant: 'MCIB0',
    isActive: true,
    capture: {
      imeiSource: 'escaneo',
      iccidSource: 'escaneo',
      manualException: false,
      manualExceptionConfirmedAt: null,
      labelConfirmed: true,
      registeredBy: { id: USER_ID, fullName: 'Supervisora López' },
      registeredAt: ISO,
    },
    unit: { id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
    link: {
      id: '01950000-0000-7000-8000-000000002001',
      deviceId: DEVICE_ID,
      unit: { id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
      linkedAt: ISO,
      linkedBy: { id: USER_ID, fullName: 'Supervisora López' },
      unlinkedAt: null,
      unlinkedBy: null,
      closeReason: null,
      replacedDeviceId: null,
      replacedByDeviceId: null,
      eventType: 'vinculo',
    },
    health: {
      lastSeenAt: ISO,
      lastSeenAgeSeconds: 25,
      lastFixAt: ISO,
      lastFixAgeSeconds: 60,
      voltageV: 12.6,
      voltageAt: ISO,
      voltageSource: 'reporte',
      voltageInRange: true,
      ignition: false,
      speedKmh: 0,
      firmware: '03.27.07.Rev.00',
      firmwareRecordedByName: 'Supervisora López',
      firmwareRecordedAt: ISO,
      lastReportedFirmware: '03.27.07.Rev.00',
      lastReportedFirmwareAt: ISO,
      simStatus: 'activa',
      simStatusUpdatedByName: 'Supervisora López',
      simStatusUpdatedAt: ISO,
    },
    unitReporting: {
      lastSeenAt: ISO,
      lastValidPointAt: ISO,
      lastSource: 'localizador',
      status: 'reportando',
    },
    traccarSync: makeSync(),
    verificationStatus: 'sin_verificar',
    installation: null,
    photos: { montaje: null, fusible: null },
    ...overrides,
  };
}

function makeDetail(item: DeviceInventoryItem) {
  return {
    ...item,
    linksHistory: item.link ? [item.link] : [],
    firmwareChanges: [],
    simChanges: [],
    posteriorCorrections: [],
  };
}

function makeSteps(): DeviceVerificationStep[] {
  return [
    {
      step: 1,
      key: 'ultima_conexion',
      title: 'Última conexión menor a 2 minutos',
      status: 'aprobado',
      measured: { ageSeconds: 25 },
      probableCause: null,
      message: 'Última conexión hace 25 s; regla: menos de 2 minutos.',
    },
    {
      step: 2,
      key: 'fix_y_radio',
      title: 'Fix válido dentro del radio configurable',
      status: 'aprobado',
      measured: { distanceKm: 6.6, radiusKm: 100 },
      probableCause: null,
      message: 'Fix válido a 6.6 km del centro de distribución · radio configurable 100 km.',
    },
    {
      step: 3,
      key: 'voltaje',
      title: 'Voltaje con motor apagado y encendido',
      status: 'aprobado',
      measured: { voltageOffV: 12.6, voltageOnV: 14.2 },
      probableCause: null,
      message: 'Voltaje en rango con motor apagado (12.6 V) y encendido (14.2 V).',
    },
    {
      step: 4,
      key: 'ignicion',
      title: 'Cambio de ignición llega a Traccar y a Geokontrol',
      status: 'aprobado',
      measured: { current: true, previous: false },
      probableCause: null,
      message: 'Ignición actual: apagada → encendida.',
    },
    {
      step: 5,
      key: 'punto_vinculado',
      title: 'Punto en la jornada de E05 de la unidad correcta con hora UTC',
      status: 'aprobado',
      measured: { unitId: UNIT_ID },
      probableCause: null,
      message: 'Punto 2026-12-24T16:24:35.000Z UTC · U-01 · visible en la jornada de E05.',
    },
  ];
}

function makePhotoMeta(kind: 'montaje' | 'fusible' | 'conexion_obd'): DevicePhotoMeta {
  return {
    deviceId: DEVICE_ID,
    installationId: '01950000-0000-7000-8000-000000005001',
    kind,
    mediaType: 'image/png',
    byteSize: 12,
    sha256Hex: 'a'.repeat(64),
    uploadedById: USER_ID,
    uploadedByName: 'Supervisora López',
    uploadedAt: ISO,
    lockedAt: SIGNED_AT,
    url: `/api/v1/devices/${DEVICE_ID}/photos/${kind}`,
  };
}

function makeVerification(
  sync: DeviceTraccarSync | undefined,
  overrides: Partial<DeviceVerification> = {},
): DeviceVerification {
  const base = makeItem({
    photos: { montaje: makePhotoMeta('montaje'), fusible: makePhotoMeta('fusible') },
  });
  const device =
    sync === undefined
      ? base
      : makeItem({
          photos: { montaje: makePhotoMeta('montaje'), fusible: makePhotoMeta('fusible') },
          traccarSync: sync,
        });
  return {
    device,
    serverTime: ISO,
    status: 'sin_verificar',
    eligible: true,
    ineligibleReason: null,
    settings: { dayCloseTime: '20:00', timezone: 'America/Mexico_City', cityRadiusKm: 100 },
    lastReport: {
      voltageV: 12.6,
      voltageAt: ISO,
      voltageSource: 'reporte',
      firmware: '03.27.07.Rev.00',
      firmwareAt: ISO,
    },
    steps: makeSteps(),
    draft: {
      id: '01950000-0000-7000-8000-000000003001',
      deviceId: DEVICE_ID,
      unitId: UNIT_ID,
      startedAt: ISO,
      startedBy: { id: USER_ID, fullName: 'Supervisora López' },
      voltageOffV: 12.6,
      voltageOnV: 14.2,
      voltageOffSource: 'sitio',
      voltageOnSource: 'sitio',
      firmware: '03.27.07.Rev.00',
      firmwareSource: 'sitio',
      readingsRecordedBy: { id: USER_ID, fullName: 'Supervisora López' },
      readingsRecordedAt: ISO,
    },
    installation: null,
    review: null,
    ...overrides,
  };
}

const fuelUnits: FuelUnitListResponse = {
  items: [{ id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true }],
};

describe('E07-S5 Sincronización con Traccar (web)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows Traccar column after Localizador with pills, sin dato, no filter or retry, and keeps it on refresh error', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    const items: DeviceInventoryItem[] = [
      makeItem(),
      makeItem({
        id: '01950000-0000-7000-8000-000000001002',
        imei: '356938035643810',
        traccarSync: makeSync({
          status: 'pendiente',
          attempts: 0,
          lastAttemptAt: null,
          lastSyncedAt: null,
        }),
      }),
      makeItem({
        id: '01950000-0000-7000-8000-000000001003',
        imei: '356938035643811',
        traccarSync: makeSync({
          status: 'error',
          attempts: 3,
          lastSyncedAt: null,
          lastError: 'TRACCAR_DUPLICATE_UNIQUE_ID: duplicado',
        }),
      }),
    ];
    const withoutSync = { ...makeItem({ id: '01950000-0000-7000-8000-000000001004', imei: '356938035643812' }) };
    delete (withoutSync as { traccarSync?: unknown }).traccarSync;
    items.push(withoutSync as DeviceInventoryItem);

    let failRefresh = false;
    const calls: Array<{ url: string; method: string }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      calls.push({ url, method });
      if (url.endsWith('/auth/me')) return mockMe('dueno');
      if (url.endsWith('/fuel/units')) return jsonResponse(fuelUnits);
      if (url.includes('/devices') && method === 'GET') {
        if (failRefresh) {
          failRefresh = false;
          return jsonResponse({ code: 'INTERNAL_ERROR', message: 'fallo' }, 500);
        }
        return jsonResponse({
          items,
          total: items.length,
          serverTime: ISO,
          filters: { search: null, unitId: null, link: null, verification: null, status: null },
        });
      }
      return jsonResponse({}, 404);
    });

    renderAt('/dispositivos');
    const table = await screen.findByTestId('devices-inventory-table');
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((header) => header.textContent?.trim());
    expect(headers.slice(0, 3)).toEqual(['Localizador', 'Traccar', 'Unidad']);

    const inventoryRegistered = within(table).getByLabelText(
      'Sincronización con Traccar: registrado',
    );
    expect(inventoryRegistered).toHaveTextContent('registrado');
    expect(inventoryRegistered).toHaveAttribute('role', 'group');
    expect(within(table).getByLabelText('Sincronización con Traccar: pendiente')).toHaveTextContent(
      'pendiente',
    );
    expect(within(table).getByLabelText('Sincronización con Traccar: error')).toHaveTextContent(
      'error',
    );
    expect(within(table).getByText('sin dato')).toBeInTheDocument();
    const filters = screen.getByRole('group', { name: 'Filtros de Inventario' });
    expect(within(filters).queryByLabelText('Traccar')).not.toBeInTheDocument();
    expect(within(filters).getAllByRole('combobox')).toHaveLength(4);
    expect(
      screen.queryByRole('button', { name: /reintentar.*traccar|reintento manual/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Alta por lote/ })).not.toBeInTheDocument();
    expect(calls.every((call) => call.method === 'GET')).toBe(true);

    failRefresh = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(45_000);
    });
    await screen.findByText(/No se pudo actualizar la salud/);
    expect(within(table).getByLabelText('Sincronización con Traccar: pendiente')).toBeInTheDocument();
    expect(within(table).getByLabelText('Sincronización con Traccar: error')).toBeInTheDocument();
  });

  it('shows the Sincronización con Traccar section in the ficha with metrics, mapped errors and notes', async () => {
    let current = makeItem();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/auth/me')) return mockMe('supervisor');
      if (url.endsWith('/fuel/units')) return jsonResponse(fuelUnits);
      if (url.match(/\/devices\/[^/?]+$/) && method === 'GET') {
        return jsonResponse(makeDetail(current));
      }
      if (url.includes('/devices') && method === 'GET') {
        return jsonResponse({
          items: [current],
          total: 1,
          serverTime: ISO,
          filters: { search: null, unitId: null, link: null, verification: null, status: null },
        });
      }
      return jsonResponse({}, 404);
    });

    const { unmount } = renderAt(`/dispositivos?device=${DEVICE_ID}`);
    let drawer = await screen.findByTestId('device-health-drawer');
    expect(within(drawer).getByRole('heading', { name: 'Sincronización con Traccar' })).toBeInTheDocument();
    const registeredPill = within(drawer).getByLabelText('Sincronización con Traccar: registrado');
    expect(registeredPill).toBeInTheDocument();
    expect(registeredPill).toHaveAttribute('role', 'group');
    expect(within(drawer).getByText('2')).toBeInTheDocument();
    expect(within(drawer).getByText(/El reintento es automático cada 60 s/)).toBeInTheDocument();
    expect(
      within(drawer).queryByRole('button', { name: /reintentar/i }),
    ).not.toBeInTheDocument();
    unmount();

    const cases: Array<{
      sync: DeviceTraccarSync | undefined;
      inactive?: boolean;
      expectText: string;
      raw?: string;
      attempts?: string;
    }> = [
      {
        sync: makeSync({ status: 'pendiente', attempts: 0, lastAttemptAt: null, lastSyncedAt: null }),
        expectText: '0 · sin intentos todavía',
      },
      {
        sync: makeSync({
          status: 'pendiente',
          lastError: 'TRACCAR_NOT_CONFIGURED: falta token',
        }),
        expectText: 'Traccar no está configurado en el servidor. El alta no se revierte; la sincronización se reintenta automáticamente.',
        raw: 'TRACCAR_NOT_CONFIGURED',
      },
      {
        sync: makeSync({
          status: 'error',
          lastError: 'TRACCAR_DUPLICATE_UNIQUE_ID: dos equipos',
        }),
        expectText: 'Traccar tiene más de un dispositivo con este IMEI. No se creó ni borró ninguno; requiere revisión de operación.',
        raw: 'TRACCAR_DUPLICATE_UNIQUE_ID',
      },
      {
        sync: makeSync({
          status: 'error',
          lastError: 'TRACCAR_CONFLICT_UNRESOLVED: conflicto',
        }),
        expectText: 'Traccar rechazó el registro por conflicto de IMEI y no se pudo confirmar el dispositivo; requiere revisión de operación.',
        raw: 'TRACCAR_CONFLICT_UNRESOLVED',
      },
      {
        sync: makeSync({ status: 'error', lastError: 'Detalle de red del servidor' }),
        expectText: 'Detalle de red del servidor',
      },
      {
        sync: makeSync({
          status: 'pendiente',
          attempts: 0,
          lastAttemptAt: null,
          lastSyncedAt: null,
        }),
        inactive: true,
        expectText: 'Localizador inactivo: el worker ya no reintenta su sincronización y su dispositivo no se borra de Traccar.',
      },
      {
        sync: undefined,
        expectText: 'sin dato',
      },
    ];

    for (const entry of cases) {
      current = entry.sync === undefined
        ? makeItem({ isActive: entry.inactive ? false : true })
        : makeItem({ traccarSync: entry.sync, isActive: entry.inactive ? false : true });
      if (entry.sync === undefined) {
        delete (current as { traccarSync?: unknown }).traccarSync;
      }
      const rendered = renderAt(`/dispositivos?device=${DEVICE_ID}`);
      drawer = await screen.findByTestId('device-health-drawer');
      if (entry.sync === undefined) {
        expect(within(drawer).getAllByText('sin dato').length).toBeGreaterThan(0);
      } else {
        expect(within(drawer).getByText(entry.expectText)).toBeInTheDocument();
      }
      if (entry.inactive) {
        expect(
          within(drawer).queryByText('Reintento automático cada 60 s'),
        ).not.toBeInTheDocument();
        expect(within(drawer).getByText('Sin reintento mientras esté inactivo')).toBeInTheDocument();
      }
      if (entry.raw) {
        expect(within(drawer).getByText(new RegExp(entry.raw))).toBeInTheDocument();
      }
      if (entry.sync?.status === 'pendiente' && entry.sync.attempts === 0 && !entry.sync.lastError) {
        expect(within(drawer).getAllByText('sin dato').length).toBeGreaterThan(0);
      }
      rendered.unmount();
    }
  });

  it('shows a discrete role=status notice in verification only for pendiente/error without blocking signature or adding a step', async () => {
    let current = makeVerification(
      makeSync({ status: 'pendiente', attempts: 0, lastAttemptAt: null, lastSyncedAt: null }),
    );
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/auth/me')) return mockMe('supervisor');
      if (url.endsWith('/verification') && method === 'GET') return jsonResponse(current);
      if (url.match(/\/photos\/(montaje|fusible)$/) && method === 'GET') {
        return new Response(PNG_BYTES, {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        });
      }
      return jsonResponse({}, 404);
    });
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:foto'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    });

    const pendingRender = renderAt(`/dispositivos/verificacion/${DEVICE_ID}`);
    await screen.findByRole('heading', { name: /Verificación en sitio · 356938035643809/ });
    const notice = await screen.findByText(/Sincronización con Traccar: pendiente\./);
    expect(notice).toBeInTheDocument();
    const statusNotice = notice.closest('[role="status"]');
    expect(statusNotice).not.toBeNull();
    expect(statusNotice).toHaveTextContent('pendiente');
    expect(screen.getByTestId('verification-step-list').children).toHaveLength(5);
    expect(screen.queryByText(/Paso 6/)).not.toBeInTheDocument();
    const signButton = screen.getByRole('button', { name: 'Firmar verificación en sitio' });
    expect(signButton).toBeEnabled();
    pendingRender.unmount();

    current = makeVerification(
      makeSync({ status: 'error', lastError: 'TRACCAR_DUPLICATE_UNIQUE_ID: duplicado' }),
    );
    const errorRender = renderAt(`/dispositivos/verificacion/${DEVICE_ID}`);
    await screen.findByText(/Sincronización con Traccar: error\./);
    expect(
      screen.getByText(
        /Traccar tiene más de un dispositivo con este IMEI\. No se creó ni borró ninguno; requiere revisión de operación\./,
      ),
    ).toBeInTheDocument();
    expect(screen.getByTestId('verification-step-list').children).toHaveLength(5);
    expect(screen.getByRole('button', { name: 'Firmar verificación en sitio' })).toBeEnabled();
    errorRender.unmount();

    current = makeVerification(makeSync({ status: 'error', lastError: '' }));
    const emptyErrorRender = renderAt(`/dispositivos/verificacion/${DEVICE_ID}`);
    await screen.findByText(
      /Sincronización con Traccar: error\. Error al sincronizar con Traccar\. No es un paso de la verificación ni bloquea la firma; si los pasos 1, 4 o 5 fallan, revisa la causa probable\./,
    );
    expect(screen.getByTestId('verification-step-list').children).toHaveLength(5);
    emptyErrorRender.unmount();

    current = makeVerification(makeSync({ status: 'registrado' }));
    const registeredRender = renderAt(`/dispositivos/verificacion/${DEVICE_ID}`);
    await screen.findByText('Comprobaciones en sitio');
    expect(screen.queryByText(/Sincronización con Traccar:/)).not.toBeInTheDocument();
    registeredRender.unmount();

    const itemWithoutSync = makeItem();
    delete (itemWithoutSync as { traccarSync?: unknown }).traccarSync;
    current = makeVerification(makeSync({ status: 'registrado' }));
    current = { ...current, device: itemWithoutSync };
    const missingRender = renderAt(`/dispositivos/verificacion/${DEVICE_ID}`);
    await screen.findByText('Comprobaciones en sitio');
    expect(screen.queryByText(/Sincronización con Traccar:/)).not.toBeInTheDocument();
    missingRender.unmount();
  });

  it('shows the Traccar note in the batch intake panel and result banner without inventing a per-row sync pill', async () => {
    const item = makeItem();
    let postBody: unknown = null;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/auth/me')) return mockMe('supervisor');
      if (url.endsWith('/fuel/units')) return jsonResponse(fuelUnits);
      if (url.includes('/devices/intake-batches') && method === 'POST') {
        postBody = JSON.parse(String(init?.body ?? '{}'));
        return jsonResponse({
          batchId: '01950000-0000-7000-8000-000000009001',
          createdAt: ISO,
          actor: { id: USER_ID, fullName: 'Supervisora López' },
          counts: { accepted: 1, rejected: 0, existing: 0 },
          rows: [
            {
              rowIndex: 0,
              imei: '356938035643820',
              iccid: '8952140000000012601',
              status: 'aceptada',
              reasonCode: null,
              reasonText: null,
              deviceId: '01950000-0000-7000-8000-000000001020',
              manualException: false,
              capture: { imei: 'escaneo', iccid: 'escaneo' },
              unit: null,
            },
          ],
        });
      }
      if (url.includes('/devices') && method === 'GET') {
        return jsonResponse({
          items: [item],
          total: 1,
          serverTime: ISO,
          filters: { search: null, unitId: null, link: null, verification: null, status: null },
        });
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderAt('/dispositivos');
    await screen.findByTestId('devices-inventory-table');
    await user.click(screen.getByRole('button', { name: /Alta por lote/ }));
    const panel = await screen.findByTestId('batch-intake-panel');
    expect(within(panel).getAllByText(/El alta no depende de Traccar/).length).toBeGreaterThan(0);
    expect(within(panel).queryByText(/Sincronización con Traccar:/)).not.toBeInTheDocument();

    await user.type(within(panel).getAllByLabelText('IMEI *')[0]!, '356938035643820');
    await user.type(within(panel).getAllByLabelText('ICCID *')[0]!, '8952140000000012601');
    await user.selectOptions(within(panel).getAllByLabelText('Variante *')[0]!, 'MCIB0');
    await user.click(within(panel).getAllByLabelText('IMEI coincide con la etiqueta *')[0]!);
    await user.type(within(panel).getAllByLabelText('Firmware *')[0]!, '03.27.07.Rev.00');
    await user.selectOptions(within(panel).getAllByLabelText('Estado de SIM *')[0]!, 'activa');
    await user.click(within(panel).getByRole('button', { name: 'Registrar lote' }));

    await screen.findByText(/Lote procesado: 1 aceptadas/);
    expect(postBody).toBeTruthy();
    const banner = within(panel).getByText(/Lote procesado: 1 aceptadas/);
    expect(banner).toHaveTextContent(
      'El alta no depende de Traccar: cada localizador aceptado queda activo y su sincronización se registra como pendiente y se reintenta automáticamente cada 60 s.',
    );
    expect(within(panel).getByText('aceptada')).toBeInTheDocument();
    expect(within(panel).queryByText(/Sincronización con Traccar:/)).not.toBeInTheDocument();
  });
});
