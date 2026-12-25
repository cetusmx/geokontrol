import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type {
  DeviceDetail,
  DeviceInventoryItem,
  DeviceIntakeBatchResult,
  DeviceLinkRecord,
  FuelUnitListResponse,
  Role,
} from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';

const USER_ID = '01950000-0000-7000-8000-000000000001';
const DEVICE_1 = '01950000-0000-7000-8000-000000001001';
const DEVICE_2 = '01950000-0000-7000-8000-000000001002';
const DEVICE_3 = '01950000-0000-7000-8000-000000001003';
const UNIT_1 = '01950000-0000-7000-8000-000000000101';
const UNIT_2 = '01950000-0000-7000-8000-000000000102';
const ISO = '2026-12-17T16:24:35.000Z';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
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

function makeLink(deviceId: string, unitId: string, unitCode: string): DeviceLinkRecord {
  return {
    id: '01950000-0000-7000-8000-000000002001',
    deviceId,
    unit: { id: unitId, code: unitCode, plate: 'JHM-2481-A', isActive: true },
    linkedAt: ISO,
    linkedBy: { id: USER_ID, fullName: 'Supervisora López' },
    unlinkedAt: null,
    unlinkedBy: null,
    closeReason: null,
    replacedDeviceId: null,
    replacedByDeviceId: null,
    eventType: 'vinculo',
  };
}

function makeItem(overrides: Partial<DeviceInventoryItem> = {}): DeviceInventoryItem {
  return {
    id: DEVICE_1,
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
    unit: { id: UNIT_1, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
    link: makeLink(DEVICE_1, UNIT_1, 'U-01'),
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
    traccarSync: {
      status: 'registrado',
      attempts: 2,
      lastAttemptAt: ISO,
      lastSyncedAt: ISO,
      lastError: null,
    },
    verificationStatus: 'sin_verificar',
    installation: null,
    photos: { montaje: null, fusible: null },
    ...overrides,
  };
}

function makeDetail(item: DeviceInventoryItem = makeItem()): DeviceDetail {
  return {
    ...item,
    linksHistory: item.link ? [item.link] : [],
    firmwareChanges: [
      {
        id: '01950000-0000-7000-8000-000000003001',
        previousFirmware: null,
        newFirmware: item.health.firmware ?? '03.27.07.Rev.00',
        reason: 'Alta por lote',
        actor: { id: USER_ID, fullName: 'Supervisora López' },
        changedAt: ISO,
      },
    ],
    simChanges: [
      {
        id: '01950000-0000-7000-8000-000000003002',
        previousSimStatus: null,
        newSimStatus: item.health.simStatus ?? 'activa',
        actor: { id: USER_ID, fullName: 'Supervisora López' },
        changedAt: ISO,
      },
    ],
    posteriorCorrections: [],
  };
}

const fuelUnits: FuelUnitListResponse = {
  items: [
    { id: UNIT_1, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
    { id: UNIT_2, code: 'U-02', plate: 'GTO-7742-B', isActive: true },
  ],
};

const inventoryItems: DeviceInventoryItem[] = [
  makeItem(),
  makeItem({
    id: DEVICE_2,
    imei: '357770012345678',
    iccid: '8952140000000012388',
    unit: null,
    link: null,
    capture: {
      imeiSource: 'manual',
      iccidSource: 'escaneo',
      manualException: true,
      manualExceptionConfirmedAt: ISO,
      labelConfirmed: true,
      registeredBy: { id: USER_ID, fullName: 'Supervisora López' },
      registeredAt: ISO,
    },
    health: {
      lastSeenAt: null,
      lastSeenAgeSeconds: null,
      lastFixAt: null,
      lastFixAgeSeconds: null,
      voltageV: null,
      voltageAt: null,
      voltageSource: null,
      voltageInRange: null,
      ignition: null,
      speedKmh: null,
      firmware: '03.27.07.Rev.00',
      firmwareRecordedByName: 'Supervisora López',
      firmwareRecordedAt: ISO,
      lastReportedFirmware: null,
      lastReportedFirmwareAt: null,
      simStatus: 'sin_datos',
      simStatusUpdatedByName: 'Supervisora López',
      simStatusUpdatedAt: ISO,
    },
    unitReporting: null,
  }),
  makeItem({
    id: DEVICE_3,
    imei: '354480098765432',
    iccid: '8952140000000012404',
    isActive: false,
    unit: null,
    link: null,
    verificationStatus: 'sin_verificar',
  }),
];

function mockMe(role: Role) {
  return jsonResponse({
    user: roleUser(role),
    companyConfigured: true,
    distributionCenter: { lat: 21.1, lng: -101.6 },
  });
}

describe('E07-S1 Dispositivos — UI, guard, alta por lote y ficha', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('redirects vendedor and administrador away from /dispositivos and shows Dispositivos to supervisor/dueno', async () => {
    for (const [role, expected] of [
      ['vendedor', 'Mostrador de ventas'],
      ['administrador', 'Cuentas y roles'],
    ] as const) {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('/auth/me')) return mockMe(role);
        if (url.includes('/admin/users')) return jsonResponse({ items: [], nextCursor: null });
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
      const { unmount } = renderAt('/dispositivos');
      expect((await screen.findAllByText(expected)).length).toBeGreaterThan(0);
      expect(screen.queryByText('Alta por lote de localizadores')).not.toBeInTheDocument();
      unmount();
      vi.restoreAllMocks();
    }

    for (const role of ['supervisor', 'dueno'] as const) {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('/auth/me')) return mockMe(role);
        if (url.endsWith('/fuel/units')) return jsonResponse(fuelUnits);
        if (url.includes('/devices')) {
          return jsonResponse({
            items: inventoryItems,
            total: inventoryItems.length,
            serverTime: ISO,
            filters: {
              search: null,
              unitId: null,
              link: null,
              verification: null,
              status: null,
            },
          });
        }
        return jsonResponse({}, 404);
      });
      const { unmount } = renderAt('/dispositivos');
      await screen.findByRole('heading', { name: 'Dispositivos', level: 1 });
      expect(screen.getAllByRole('link', { name: 'Dispositivos' }).length).toBeGreaterThan(0);
      if (role === 'dueno') {
        expect(screen.getByText('solo lectura')).toBeInTheDocument();
      } else {
        expect(screen.getByRole('button', { name: /Alta por lote/ })).toBeInTheDocument();
      }
      unmount();
      vi.restoreAllMocks();
    }
  });

  it('renders active, inactive and refacción inventory with health and read-only owner view', async () => {
    const calls: Array<{ url: string; method: string }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ url, method });
      if (url.endsWith('/auth/me')) return mockMe('dueno');
      if (url.endsWith('/fuel/units')) return jsonResponse(fuelUnits);
      if (url.includes('/devices') && method === 'GET') {
        const detailMatch = /\/devices\/([0-9a-f-]+)$/i.exec(url);
        if (detailMatch) {
          const found = inventoryItems.find((item) => item.id === detailMatch[1]);
          return found
            ? jsonResponse(makeDetail(found))
            : jsonResponse({ code: 'DEVICE_NOT_FOUND', message: 'x' }, 404);
        }
        return jsonResponse({
          items: inventoryItems,
          total: inventoryItems.length,
          serverTime: ISO,
          filters: {
            search: null,
            unitId: null,
            link: null,
            verification: null,
            status: null,
          },
        });
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderAt('/dispositivos');
    const table = await screen.findByTestId('devices-inventory-table');
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(4);
    expect(within(table).getAllByText('U-01 · JHM-2481-A').length).toBeGreaterThan(0);
    expect(within(table).getAllByText('Refacción').length).toBe(2);
    expect(within(table).getByText('excepción manual')).toBeInTheDocument();
    expect(within(table).getAllByText('activo').length).toBeGreaterThan(0);
    expect(within(table).getAllByText('inactivo').length).toBeGreaterThan(0);
    expect(within(table).getAllByText('12.6 V').length).toBeGreaterThan(0);
    expect(within(table).getAllByText('03.27.07.Rev.00').length).toBe(3);
    expect(within(table).getByText('sin_datos')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Alta por lote/ })).not.toBeInTheDocument();

    await user.click(rows[1]!);
    const drawer = await screen.findByTestId('device-health-drawer');
    expect(within(drawer).getByRole('heading', { name: /Localizador/ })).toBeInTheDocument();
    expect(within(drawer).getByText('Salud del localizador')).toBeInTheDocument();
    expect(within(drawer).getByText('Estado de reporte de la unidad (E05)')).toBeInTheDocument();
    expect(within(drawer).getByText('reportando')).toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: /Vincular/ })).not.toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: /Cambiar firmware/ })).not.toBeInTheDocument();
    expect(within(drawer).getByText(/Solo lectura:/)).toBeInTheDocument();
    expect(calls.every((call) => call.method === 'GET')).toBe(true);
  });

  it('runs a partial batch intake with scan/manual exception and shows per-row results without verifying rejects', async () => {
    let postBody: unknown = null;
    const result: DeviceIntakeBatchResult = {
      batchId: '01950000-0000-7000-8000-000000009001',
      createdAt: ISO,
      actor: { id: USER_ID, fullName: 'Supervisora López' },
      counts: { accepted: 1, rejected: 1, existing: 0 },
      rows: [
        {
          rowIndex: 0,
          imei: '356938035643810',
          iccid: '8952140000000012501',
          status: 'aceptada',
          reasonCode: null,
          reasonText: null,
          deviceId: '01950000-0000-7000-8000-000000001010',
          manualException: false,
          capture: { imei: 'escaneo', iccid: 'escaneo' },
          unit: null,
        },
        {
          rowIndex: 1,
          imei: '357770012345679',
          iccid: '8952140000000012527',
          status: 'rechazada',
          reasonCode: 'MANUAL_CAPTURE_UNCONFIRMED',
          reasonText: 'Captura manual sin confirmación explícita.',
          deviceId: null,
          manualException: true,
          capture: { imei: 'manual', iccid: 'escaneo' },
          unit: null,
        },
      ],
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.endsWith('/auth/me')) return mockMe('supervisor');
      if (url.endsWith('/fuel/units')) return jsonResponse(fuelUnits);
      if (url.includes('/devices/intake-batches') && method === 'POST') {
        postBody = JSON.parse(String(init?.body ?? '{}'));
        return jsonResponse(result);
      }
      if (url.includes('/devices') && method === 'GET') {
        return jsonResponse({
          items: inventoryItems,
          total: inventoryItems.length,
          serverTime: ISO,
          filters: {
            search: null,
            unitId: null,
            link: null,
            verification: null,
            status: null,
          },
        });
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderAt('/dispositivos');
    await screen.findByTestId('devices-inventory-table');
    await user.click(screen.getByRole('button', { name: /Alta por lote/ }));
    const panel = await screen.findByTestId('batch-intake-panel');
    expect(within(panel).getByText('Alta por lote de localizadores')).toBeInTheDocument();

    await user.type(within(panel).getAllByLabelText('IMEI *')[0]!, '356938035643810');
    await user.type(within(panel).getAllByLabelText('ICCID *')[0]!, '8952140000000012501');
    await user.selectOptions(within(panel).getAllByLabelText('Variante *')[0]!, 'MCIB0');
    await user.click(within(panel).getAllByLabelText('IMEI coincide con la etiqueta *')[0]!);
    await user.type(within(panel).getAllByLabelText('Firmware *')[0]!, '03.27.07.Rev.00');
    await user.selectOptions(within(panel).getAllByLabelText('Estado de SIM *')[0]!, 'activa');

    await user.click(within(panel).getByRole('button', { name: 'Agregar fila' }));
    await user.type(within(panel).getAllByLabelText('IMEI *')[1]!, '357770012345679');
    await user.type(within(panel).getAllByLabelText('ICCID *')[1]!, '8952140000000012527');
    await user.click(within(panel).getAllByRole('button', { name: 'Captura manual' })[2]!);
    await user.selectOptions(within(panel).getAllByLabelText('Variante *')[1]!, 'MCIB0');
    await user.click(within(panel).getAllByLabelText('IMEI coincide con la etiqueta *')[1]!);
    await user.type(within(panel).getAllByLabelText('Firmware *')[1]!, '03.27.07.Rev.00');
    await user.selectOptions(within(panel).getAllByLabelText('Estado de SIM *')[1]!, 'activa');

    await user.click(within(panel).getByRole('button', { name: 'Registrar lote' }));

    await screen.findByText(/Lote procesado: 1 aceptadas · 1 rechazadas · 0 existentes\./);
    expect(within(panel).getByText('aceptada')).toBeInTheDocument();
    expect(within(panel).getByText('rechazada')).toBeInTheDocument();
    expect(within(panel).getByText('Captura manual sin confirmación explícita.')).toBeInTheDocument();
    expect(within(panel).getByText('Sin verificación habilitada')).toBeInTheDocument();
    expect(within(panel).getByText('Marca la confirmación para aceptar la captura manual.')).toBeInTheDocument();
    const payload = postBody as { rows: Array<Record<string, unknown>> };
    expect(payload.rows).toHaveLength(2);
    expect(payload.rows[1]).toMatchObject({
      imeiCaptureSource: 'manual',
      iccidCaptureSource: 'escaneo',
      manualConfirmation: false,
      variantConfirmed: 'MCIB0',
      labelConfirmed: true,
      simStatus: 'activa',
      unitId: null,
    });
  });

  it('handles manual exception confirmation and shows accepted manual origin', async () => {
    let postBody: unknown = null;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.endsWith('/auth/me')) return mockMe('supervisor');
      if (url.endsWith('/fuel/units')) return jsonResponse(fuelUnits);
      if (url.includes('/devices/intake-batches') && method === 'POST') {
        postBody = JSON.parse(String(init?.body ?? '{}'));
        return jsonResponse({
          batchId: '01950000-0000-7000-8000-000000009002',
          createdAt: ISO,
          actor: { id: USER_ID, fullName: 'Supervisora López' },
          counts: { accepted: 1, rejected: 0, existing: 0 },
          rows: [
            {
              rowIndex: 0,
              imei: '357770012345680',
              iccid: '8952140000000012528',
              status: 'aceptada',
              reasonCode: null,
              reasonText: null,
              deviceId: '01950000-0000-7000-8000-000000001011',
              manualException: true,
              capture: { imei: 'manual', iccid: 'manual' },
              unit: null,
            },
          ],
        });
      }
      if (url.includes('/devices') && method === 'GET') {
        return jsonResponse({
          items: inventoryItems,
          total: inventoryItems.length,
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
    await user.type(within(panel).getAllByLabelText('IMEI *')[0]!, '357770012345680');
    await user.type(within(panel).getAllByLabelText('ICCID *')[0]!, '8952140000000012528');
    await user.click(within(panel).getAllByRole('button', { name: 'Captura manual' })[0]!);
    await user.click(within(panel).getByLabelText(/Confirmo que capturo IMEI manualmente/));
    await user.selectOptions(within(panel).getAllByLabelText('Variante *')[0]!, 'MCIB0');
    await user.click(within(panel).getAllByLabelText('IMEI coincide con la etiqueta *')[0]!);
    await user.type(within(panel).getAllByLabelText('Firmware *')[0]!, '03.27.07.Rev.00');
    await user.selectOptions(within(panel).getAllByLabelText('Estado de SIM *')[0]!, 'activa');
    await user.click(within(panel).getByRole('button', { name: 'Registrar lote' }));
    await screen.findByText(/Lote procesado: 1 aceptadas/);
    expect(within(panel).getByText(/Origen: excepción manual confirmada\./)).toBeInTheDocument();
    const payload = postBody as { rows: Array<Record<string, unknown>> };
    expect(payload.rows[0]).toMatchObject({
      imeiCaptureSource: 'manual',
      manualConfirmation: true,
    });
  });

  it('shows supervisor actions in the detail drawer and confirms reassignment, replacement, firmware and SIM', async () => {
    let detail = makeDetail();
    let linkPayload: unknown = null;
    let replacePayload: unknown = null;
    let firmwarePayload: unknown = null;
    let simPayload: unknown = null;
    let replaceDetail = makeDetail(
      makeItem({
        id: DEVICE_2,
        imei: '357770012345678',
        iccid: '8952140000000012388',
        unit: { id: UNIT_1, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
        link: {
          ...makeLink(DEVICE_2, UNIT_1, 'U-01'),
          replacedDeviceId: DEVICE_1,
          eventType: 'repuesto',
        },
      }),
    );
    const detailById: Record<string, DeviceDetail> = {
      [DEVICE_1]: detail,
      [DEVICE_2]: replaceDetail,
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.endsWith('/auth/me')) return mockMe('supervisor');
      if (url.endsWith('/fuel/units')) return jsonResponse(fuelUnits);
      if (url.includes('/devices/intake-batches')) return jsonResponse({}, 404);
      if (url.match(/\/devices\/[^/?]+\/link$/) && method === 'POST') {
        linkPayload = JSON.parse(String(init?.body ?? '{}'));
        detail = {
          ...detail,
          unit: { id: UNIT_2, code: 'U-02', plate: 'GTO-7742-B', isActive: true },
          link: makeLink(DEVICE_1, UNIT_2, 'U-02'),
          linksHistory: [
            makeLink(DEVICE_1, UNIT_2, 'U-02'),
            {
              ...makeLink(DEVICE_1, UNIT_1, 'U-01'),
              id: '01950000-0000-7000-8000-000000002002',
              unlinkedAt: ISO,
              closeReason: 'reasignacion',
            },
          ],
        };
        detailById[DEVICE_1] = detail;
        return jsonResponse(detail);
      }
      if (url.match(/\/devices\/[^/?]+\/replace$/) && method === 'POST') {
        replacePayload = JSON.parse(String(init?.body ?? '{}'));
        return jsonResponse(detail);
      }
      if (url.match(/\/devices\/[^/?]+\/firmware$/) && method === 'PATCH') {
        firmwarePayload = JSON.parse(String(init?.body ?? '{}'));
        detail = {
          ...detail,
          health: {
            ...detail.health,
            firmware: '03.28.00.Rev.00',
            firmwareRecordedByName: 'Supervisora López',
            firmwareRecordedAt: ISO,
          },
          firmwareChanges: [
            {
              id: '01950000-0000-7000-8000-000000003003',
              previousFirmware: '03.27.07.Rev.00',
              newFirmware: '03.28.00.Rev.00',
              reason: 'Orden de servicio',
              actor: { id: USER_ID, fullName: 'Supervisora López' },
              changedAt: ISO,
            },
            ...detail.firmwareChanges,
          ],
        };
        detailById[DEVICE_1] = detail;
        return jsonResponse(detail);
      }
      if (url.match(/\/devices\/[^/?]+\/sim$/) && method === 'PATCH') {
        simPayload = JSON.parse(String(init?.body ?? '{}'));
        detail = {
          ...detail,
          health: { ...detail.health, simStatus: 'suspendida' },
        };
        detailById[DEVICE_1] = detail;
        return jsonResponse(detail);
      }
      if (url.includes('/devices') && method === 'GET') {
        const idMatch = /\/devices\/([0-9a-f-]+)$/i.exec(url);
        if (idMatch) {
          const found = detailById[idMatch[1]!];
          return found ? jsonResponse(found) : jsonResponse({ code: 'DEVICE_NOT_FOUND', message: 'x' }, 404);
        }
        return jsonResponse({
          items: inventoryItems,
          total: inventoryItems.length,
          serverTime: ISO,
          filters: { search: null, unitId: null, link: null, verification: null, status: null },
        });
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderAt('/dispositivos');
    await screen.findByTestId('devices-inventory-table');
    const rows = within(screen.getByTestId('devices-inventory-table')).getAllByRole('row');
    await user.click(rows[1]!);
    const drawer = await screen.findByTestId('device-health-drawer');

    // Reasignación confirmada con autor y hora.
    await user.click(within(drawer).getByRole('button', { name: 'Reasignar a otra unidad' }));
    await user.selectOptions(within(drawer).getByLabelText('Unidad destino *'), UNIT_2);
    await user.click(within(drawer).getByRole('button', { name: 'Confirmar reasignación' }));
    await screen.findByText(/Reasignación confirmada/);
    expect(linkPayload).toEqual({ unitId: UNIT_2, confirm: true });
    expect(within(drawer).getAllByText(/U-02 · GTO-7742-B/).length).toBeGreaterThan(0);

    // Repuesto: selector de activos sin unidad y confirmación.
    await user.click(within(drawer).getByRole('button', { name: 'Reemplazar por repuesto' }));
    const replacementSelect = within(drawer).getByLabelText('Localizador de repuesto *') as HTMLSelectElement;
    expect(replacementSelect.value).toBe(DEVICE_2);
    await user.click(within(drawer).getByRole('button', { name: 'Confirmar repuesto' }));
    await screen.findByText(/Repuesto en U-02/);
    expect(replacePayload).toEqual({ replacementDeviceId: DEVICE_2, confirm: true });
    await waitFor(() => {
      expect(screen.getByTestId('device-health-drawer')).toHaveTextContent('357770012345678');
    });

    // Firma de firmware y SIM (con motivo en firmware).
    const switchedDrawer = screen.getByTestId('device-health-drawer');
    // Volver al localizador original para los cambios de firmware/SIM.
    const originalRow = within(screen.getByTestId('devices-inventory-table')).getAllByRole('row')[1]!;
    await user.click(originalRow);
    const firmwareDrawer = await screen.findByTestId('device-health-drawer');
    await waitFor(() => {
      expect(firmwareDrawer).toHaveTextContent('356938035643809');
    });
    await user.click(within(firmwareDrawer).getByRole('button', { name: 'Cambiar firmware' }));
    await user.type(within(firmwareDrawer).getByLabelText('Nueva versión *'), '03.28.00.Rev.00');
    await user.type(within(firmwareDrawer).getByLabelText('Motivo del cambio *'), 'Orden de servicio');
    await user.click(within(firmwareDrawer).getByRole('button', { name: 'Guardar firmware' }));
    await screen.findByText(/Firmware actualizado a 03\.28\.00\.Rev\.00/);
    expect(firmwarePayload).toEqual({ firmware: '03.28.00.Rev.00', reason: 'Orden de servicio' });

    await user.click(within(firmwareDrawer).getByRole('button', { name: 'Cambiar estado de SIM' }));
    await user.selectOptions(within(firmwareDrawer).getByLabelText('Estado de SIM *'), 'suspendida');
    await user.click(within(firmwareDrawer).getByRole('button', { name: 'Guardar estado de SIM' }));
    await screen.findByText(/Estado de SIM actualizado a suspendida/);
    expect(simPayload).toEqual({ simStatus: 'suspendida' });
    expect(switchedDrawer).toBeTruthy();
  });
});
