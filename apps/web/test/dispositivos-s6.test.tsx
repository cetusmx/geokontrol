import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type {
  DeviceDetail,
  DeviceInventoryItem,
  DevicePhotoMeta,
  DeviceVerification,
  DeviceVerificationStep,
  FuelUnitListResponse,
  Role,
} from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';

const USER_ID = '01950000-0000-7000-8000-000000000001';
const DEVICE_130 = '01950000-0000-7000-8000-000000001001';
const DEVICE_003 = '01950000-0000-7000-8000-000000001002';
const DEVICE_UNKNOWN = '01950000-0000-7000-8000-000000001003';
const UNIT_ID = '01950000-0000-7000-8000-000000000101';
const ISO = '2026-12-25T16:24:35.000Z';
const SIGNED_AT = '2026-12-25T16:30:00.000Z';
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

function makePhotoMeta(kind: 'montaje' | 'fusible' | 'conexion_obd'): DevicePhotoMeta {
  return {
    deviceId: DEVICE_003,
    installationId: '01950000-0000-7000-8000-000000005001',
    kind,
    mediaType: 'image/png',
    byteSize: 12,
    sha256Hex: 'a'.repeat(64),
    uploadedById: USER_ID,
    uploadedByName: 'Supervisora López',
    uploadedAt: ISO,
    lockedAt: SIGNED_AT,
    url: `/api/v1/devices/${DEVICE_003}/photos/${kind}`,
  };
}

function makeItem(
  model: 'FMC130' | 'FMC003' | undefined,
  id = model === 'FMC003' ? DEVICE_003 : DEVICE_130,
  overrides: Partial<DeviceInventoryItem> = {},
): DeviceInventoryItem {
  const photos =
    model === 'FMC003'
      ? { montaje: makePhotoMeta('montaje'), conexion_obd: makePhotoMeta('conexion_obd') }
      : { montaje: makePhotoMeta('montaje'), fusible: makePhotoMeta('fusible') };
  const base = {
    id,
    imei: id === DEVICE_003 ? '359633101234567' : '356938035643809',
    iccid: '8952140000000012345',
    model: model as 'FMC130' | 'FMC003',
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
    unit: { id: UNIT_ID, code: 'U-02', plate: 'GTO-7742-B', isActive: true },
    link: {
      id: '01950000-0000-7000-8000-000000002001',
      deviceId: id,
      unit: { id: UNIT_ID, code: 'U-02', plate: 'GTO-7742-B', isActive: true },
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
      ignition: true,
      speedKmh: 42,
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
      attempts: 1,
      lastAttemptAt: ISO,
      lastSyncedAt: ISO,
      lastError: null,
    },
    verificationStatus: 'verificada',
    installation: null,
    photos,
    ...overrides,
  };
  return base as unknown as DeviceInventoryItem;
}

function makeDetail(item: DeviceInventoryItem): DeviceDetail {
  return {
    ...item,
    linksHistory: item.link ? [item.link] : [],
    firmwareChanges: [],
    simChanges: [],
    posteriorCorrections: [
      {
        id: '01950000-0000-7000-8000-000000007001',
        phase: 'posterior',
        description: 'Conector OBD-II sin sujetar',
        correction: 'Se aseguró el conector y se sujetó el cable cada 25 cm',
        status: 'corregido',
        recordedBy: { id: USER_ID, fullName: 'Supervisora López' },
        recordedAt: ISO,
        correctedBy: { id: USER_ID, fullName: 'Supervisora López' },
        correctedAt: ISO,
      },
    ],
  };
}

function makeSteps(overrides: Partial<DeviceVerificationStep>[] = []): DeviceVerificationStep[] {
  const base: DeviceVerificationStep[] = [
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
      message: 'Punto 2026-12-25T16:24:35.000Z UTC · U-02 · visible en la jornada de E05.',
    },
  ];
  return base.map((step, index) => ({ ...step, ...(overrides[index] ?? {}) }));
}

function makeVerificationFmc003(overrides: Partial<DeviceVerification> = {}): DeviceVerification {
  const item = makeItem('FMC003', DEVICE_003, {
    photos: { montaje: makePhotoMeta('montaje'), conexion_obd: null },
  });
  return {
    device: item,
    serverTime: ISO,
    status: 'sin_verificar',
    eligible: true,
    ineligibleReason: null,
    settings: {
      dayCloseTime: '20:00',
      timezone: 'America/Mexico_City',
      cityRadiusKm: 100,
    },
    lastReport: {
      voltageV: 12.6,
      voltageAt: ISO,
      voltageSource: 'reporte',
      firmware: '03.27.07.Rev.00',
      firmwareAt: ISO,
    },
    steps: makeSteps([
      {},
      {},
      {
        status: 'fallido',
        probableCause:
          'Voltaje en 0 o fuera de rango: conector OBD-II flojo o desconectado; puerto sin alimentación.',
        message: 'Lectura fuera de rango: 0.0 V.',
      },
      {},
      {},
    ]),
    draft: {
      id: '01950000-0000-7000-8000-000000003001',
      deviceId: DEVICE_003,
      unitId: UNIT_ID,
      startedAt: ISO,
      startedBy: { id: USER_ID, fullName: 'Supervisora López' },
      voltageOffV: null,
      voltageOnV: null,
      voltageOffSource: null,
      voltageOnSource: null,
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
  items: [{ id: UNIT_ID, code: 'U-02', plate: 'GTO-7742-B', isActive: true }],
};

function inventoryResponse(items: DeviceInventoryItem[]) {
  return {
    items,
    total: items.length,
    serverTime: ISO,
    filters: { search: null, unitId: null, link: null, verification: null, status: null },
  };
}

describe('E07-S6 soporte FMC003 (web)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:foto'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('shows model in inventory, model pill, OBD note, model photos and posterior corrections in owner ficha', async () => {
    const item130 = makeItem('FMC130', DEVICE_130);
    const item003 = makeItem('FMC003', DEVICE_003);
    const itemUnknown = makeItem(undefined, DEVICE_UNKNOWN);
    const detail003 = makeDetail(item003);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) return mockMe('dueno');
      if (url.endsWith('/fuel/units')) return jsonResponse(fuelUnits);
      if (url.endsWith(`/devices/${DEVICE_003}`)) return jsonResponse(detail003);
      if (url.endsWith(`/devices/${DEVICE_003}/photos/montaje`)) {
        return new Response(PNG_BYTES, { status: 200, headers: { 'Content-Type': 'image/png' } });
      }
      if (url.endsWith(`/devices/${DEVICE_003}/photos/conexion_obd`)) {
        return new Response(PNG_BYTES, { status: 200, headers: { 'Content-Type': 'image/png' } });
      }
      if (url.includes('/devices') && !url.includes('/photos/')) {
        return jsonResponse(inventoryResponse([item130, item003, itemUnknown]));
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderAt('/dispositivos');
    const table = await screen.findByTestId('devices-inventory-table');
    expect(within(table).getByText('FMC130 · MCIB0')).toBeInTheDocument();
    expect(within(table).getByText('FMC003 · MCIB0')).toBeInTheDocument();
    expect(within(table).getByText('sin dato · MCIB0')).toBeInTheDocument();
    // Sin filtro nuevo por modelo.
    expect(screen.queryByRole('combobox', { name: /modelo/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Alta por lote/ })).not.toBeInTheDocument();

    const row003 = table.querySelector(`[data-device-id="${DEVICE_003}"]`) as HTMLElement;
    await user.click(row003);
    const drawer = await screen.findByTestId('device-health-drawer');
    expect(within(drawer).getAllByText('FMC003').length).toBeGreaterThan(0);
    expect(within(drawer).getByText('Modelo: FMC003')).toBeInTheDocument();
    expect(within(drawer).getByText('Variante: MCIB0')).toBeInTheDocument();
    expect(
      within(drawer).getByText(/En FMC003 el voltaje se lee del puerto OBD-II/),
    ).toBeInTheDocument();
    expect(within(drawer).getByText('Foto de conexión OBD')).toBeInTheDocument();
    expect(within(drawer).queryByText('Foto de fusible')).not.toBeInTheDocument();
    expect(within(drawer).getByRole('heading', { name: 'Correcciones posteriores' })).toBeInTheDocument();
    expect(within(drawer).getByText(/Conector OBD-II sin sujetar/)).toBeInTheDocument();
    expect(within(drawer).getByText(/Se aseguró el conector/)).toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: /Vincular|Reasignar|Dar de baja/ })).not.toBeInTheDocument();
  });

  it('renders FMC003 verification with OBD warning, static ignition guide, dynamic photos, cause and blocking reason', async () => {
    const verification = makeVerificationFmc003();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) return mockMe('supervisor');
      if (url.endsWith(`/devices/${DEVICE_003}/verification`)) {
        return jsonResponse(verification);
      }
      if (url.includes('/photos/montaje')) {
        return new Response(PNG_BYTES, { status: 200, headers: { 'Content-Type': 'image/png' } });
      }
      return jsonResponse({}, 404);
    });

    renderAt(`/dispositivos/verificacion/${DEVICE_003}`);
    await screen.findByRole('heading', { name: /Verificación en sitio · 359633101234567/ });
    expect(screen.getAllByText(/conexión OBD/).length).toBeGreaterThan(0);
    const warning = screen.getByTestId('fmc003-obd-warning');
    expect(warning).toHaveAttribute('role', 'status');
    expect(warning).toHaveTextContent('puerto OBD-II no conmutado');
    expect(warning).toHaveTextContent(
      /el puerto no es conmutado.*el conector puede desconectarse.*cada 20-30 cm/,
    );

    const stepList = screen.getByTestId('verification-step-list');
    expect(within(stepList).getAllByRole('listitem')).toHaveLength(5);
    expect(within(stepList).queryByText(/Paso 6|paso 6/)).not.toBeInTheDocument();
    const step4 = stepList.querySelector('[data-step="4"]') as HTMLElement;
    expect(step4).toHaveTextContent(
      'En FMC003 la ignición se configura por umbral de voltaje (12 V o 24 V) o por RPM mediante OBD.',
    );
    const step3 = stepList.querySelector('[data-step="3"]') as HTMLElement;
    expect(step3).toHaveTextContent(
      'Voltaje en 0 o fuera de rango: conector OBD-II flojo o desconectado; puerto sin alimentación.',
    );
    expect(step3).toHaveTextContent(
      'En FMC003 la lectura de voltaje llega del puerto OBD-II',
    );

    expect(screen.getByTestId('photo-card-montaje')).toHaveTextContent('Foto de montaje *');
    const conexionCard = screen.getByTestId('photo-card-conexion_obd');
    expect(conexionCard).toHaveTextContent('Foto de conexión OBD *');
    expect(conexionCard).toHaveTextContent('Conector OBD-II asegurado y cable sujeto cada 20-30 cm');
    expect(conexionCard).toHaveTextContent('Falta foto de conexión OBD.');
    expect(screen.queryByTestId('photo-card-fusible')).not.toBeInTheDocument();
    expect(screen.getByText('Faltan: paso 3, foto de conexión OBD.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Firmar verificación en sitio' })).toBeDisabled();
    expect(screen.queryByLabelText(/ignitionSource|obdEnabled/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Registrar corrección posterior/ })).not.toBeInTheDocument();
  });

  it('shows posterior corrections read-only to owner and allows supervisor to open the correction form', async () => {
    const base = makeVerificationFmc003();
    const photos = { montaje: makePhotoMeta('montaje'), conexion_obd: makePhotoMeta('conexion_obd') };
    const installation = {
      id: '01950000-0000-7000-8000-000000005001',
      deviceId: DEVICE_003,
      unitId: UNIT_ID,
      installedById: USER_ID,
      installedByName: 'Supervisora López',
      installedAt: SIGNED_AT,
      localDate: '2026-12-25',
      firmware: '03.27.07.Rev.00',
      voltageOffV: 12.6,
      voltageOnV: 14.2,
      voltageOffSource: 'sitio' as const,
      voltageOnSource: 'sitio' as const,
      stepEvaluation: makeSteps(),
      photos,
    };
    const signed: DeviceVerification = {
      ...base,
      status: 'verificada',
      draft: null,
      device: {
        ...base.device,
        verificationStatus: 'verificada',
        photos,
      },
      installation,
      review: {
        id: '01950000-0000-7000-8000-000000006001',
        reviewedByName: 'Revisora Dos',
        recordedBy: { id: USER_ID, fullName: 'Supervisora López' },
        result: 'sin_defectos',
        signedAt: SIGNED_AT,
        localDate: '2026-12-25',
        reviewSnapshot: {
          lastSeenAt: ISO,
          lastSeenAgeSeconds: 25,
          voltageV: 12.6,
          voltageAt: ISO,
          ignitionCurrent: true,
          ignitionOnAt: ISO,
          ignitionOffAt: ISO,
          speedKmh: 42,
        },
        defects: [
          {
            id: '01950000-0000-7000-8000-000000007000',
            phase: 'revision_dia',
            description: 'Cable flojo en revisión',
            correction: 'Se sujetó en revisión',
            status: 'corregido',
            recordedBy: { id: USER_ID, fullName: 'Supervisora López' },
            recordedAt: ISO,
            correctedBy: { id: USER_ID, fullName: 'Supervisora López' },
            correctedAt: ISO,
          },
          {
            id: '01950000-0000-7000-8000-000000007001',
            phase: 'posterior',
            description: 'Conector OBD-II sin sujetar',
            correction: 'Se aseguró el conector',
            status: 'corregido',
            recordedBy: { id: USER_ID, fullName: 'Supervisora López' },
            recordedAt: ISO,
            correctedBy: { id: USER_ID, fullName: 'Supervisora López' },
            correctedAt: ISO,
          },
        ],
      },
    };

    let role: Role = 'dueno';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) return mockMe(role);
      if (url.endsWith(`/devices/${DEVICE_003}/verification`)) return jsonResponse(signed);
      if (url.includes('/photos/')) {
        return new Response(PNG_BYTES, { status: 200, headers: { 'Content-Type': 'image/png' } });
      }
      return jsonResponse({}, 404);
    });

    const ownerRender = renderAt(`/dispositivos/verificacion/${DEVICE_003}`);
    await screen.findByTestId('posterior-corrections');
    const reviewDefects = screen.getByTestId('review-defects');
    expect(reviewDefects).toHaveTextContent('Cable flojo en revisión');
    expect(reviewDefects).not.toHaveTextContent('Conector OBD-II sin sujetar');
    const section = screen.getByTestId('posterior-corrections');
    expect(section).toHaveTextContent('Conector OBD-II sin sujetar');
    expect(section).toHaveTextContent('Se aseguró el conector');
    expect(section).not.toHaveTextContent('Cable flojo en revisión');
    expect(section).toHaveTextContent(
      'La corrección posterior se registra como defecto nuevo con autor y hora',
    );
    expect(
      screen.queryByRole('button', { name: 'Registrar corrección posterior' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Firmar verificación en sitio' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tomar foto' })).not.toBeInTheDocument();
    ownerRender.unmount();

    role = 'supervisor';
    const user = userEvent.setup();
    renderAt(`/dispositivos/verificacion/${DEVICE_003}`);
    await user.click(
      await screen.findByRole('button', { name: 'Registrar corrección posterior' }),
    );
    expect(screen.getByLabelText('Defecto posterior detectado *')).toBeInTheDocument();
    expect(screen.getByLabelText('Corrección posterior aplicada *')).toBeInTheDocument();
  });

  it('requires an explicit Model * selection in batch intake, shows the phase note and renders rejection without verification', async () => {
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
          counts: { accepted: 0, rejected: 1, existing: 0 },
          rows: [
            {
              rowIndex: 0,
              imei: '356938035643820',
              iccid: '8952140000000012601',
              model: 'FMC003',
              status: 'rechazada',
              reasonCode: 'MODEL_UNKNOWN',
              reasonText: 'Modelo desconocido: solo se admiten FMC130 o FMC003; no se instala.',
              deviceId: null,
              manualException: false,
              capture: { imei: 'escaneo', iccid: 'escaneo' },
              unit: null,
            },
          ],
        });
      }
      if (url.includes('/devices') && method === 'GET') {
        return jsonResponse(inventoryResponse([makeItem('FMC130', DEVICE_130)]));
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderAt('/dispositivos');
    await screen.findByTestId('devices-inventory-table');
    await user.click(screen.getByRole('button', { name: /Alta por lote/ }));
    const panel = await screen.findByTestId('batch-intake-panel');
    expect(panel).toHaveTextContent(
      'Fase 1 es solo FMC130: su cohorte operativa y la captura de traza real se mantienen con FMC130; FMC003 se habilita para vehículos candidatos después de la puerta Fase 1, sin bloqueo duro por fase.',
    );
    const modelSelect = within(panel).getByLabelText('Modelo *') as HTMLSelectElement;
    expect(modelSelect.value).toBe('');
    const options = Array.from(modelSelect.options).map((option) => option.value);
    expect(options).toEqual(['', 'FMC130', 'FMC003']);
    expect(within(panel).queryByText(/otro modelo/i)).not.toBeInTheDocument();

    await user.type(within(panel).getByLabelText('IMEI *'), '356938035643820');
    await user.type(within(panel).getByLabelText('ICCID *'), '8952140000000012601');
    await user.selectOptions(modelSelect, 'FMC003');
    await user.selectOptions(within(panel).getByLabelText('Variante *'), 'MCIB0');
    await user.click(within(panel).getByLabelText('IMEI coincide con la etiqueta *'));
    await user.type(within(panel).getByLabelText('Firmware *'), '03.27.07.Rev.00');
    await user.selectOptions(within(panel).getByLabelText('Estado de SIM *'), 'activa');
    await user.click(within(panel).getByRole('button', { name: 'Registrar lote' }));

    await screen.findByText('Modelo desconocido: solo se admiten FMC130 o FMC003; no se instala.');
    expect(postBody).toMatchObject({ rows: [{ model: 'FMC003' }] });
    expect(within(panel).getByText('Sin verificación habilitada')).toBeInTheDocument();
    expect(within(panel).getByText('rechazada')).toBeInTheDocument();
  });

  it('shows the fixed FMC130 phase scope note on the gate without a fourth indicator', async () => {
    const gate = {
      phase: 'fase_1',
      phaseLabel: 'Fase 1',
      gateOpen: false,
      readAt: ISO,
      signals: {
        reportingUnits: {
          status: 'verde',
          reportingUnits: 10,
          cohortUnits: 10,
          targetUnits: 10,
          denominator: 10,
          ratio: 1,
          thresholdLabel: 'Fase 1: 10 de 10',
          source: 'unit_reporting',
          detail: '10 de 10 unidades de la cohorte con reporte en las últimas 24 h.',
        },
        continuity: {
          status: 'verde',
          totalTrips: 1,
          excludedTrips: 0,
          nonExcludedTrips: 1,
          completeTrips: 1,
          incompleteTrips: 0,
          missingVerdictTrips: 0,
          ratio: 1,
          thresholdLabel: 'El vigente de E05 (OQ-14); aquí solo se cuenta.',
          source: 'trip_verdicts',
          detail: '1 de 1 viajes no excluidos con veredicto completo.',
        },
        installationDefects: {
          status: 'verde',
          correctedUnits: 0,
          reviewedUnits: 10,
          ratio: 0,
          thresholdRatio: 0.1,
          thresholdLabel: '<= 1 de 10',
          source: 'device_reviews',
          detail: '0 de 10 unidades de la cohorte corregidas en la revisión del mismo día.',
        },
      },
      capture: { status: 'pendiente', exportCount: 0, lastExport: null },
      settings: {
        dayCloseTime: '20:00',
        timezone: 'America/Mexico_City',
        cityRadiusKm: 100,
        gatePhase: 'fase_1',
        updatedAt: null,
        updatedByName: null,
      },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) return mockMe('dueno');
      if (url.endsWith('/devices/gate')) return jsonResponse(gate);
      return jsonResponse({}, 404);
    });

    renderAt('/dispositivos/puerta-fase-1');
    await screen.findByTestId('gate-signals');
    expect(
      screen.getByText(
        'La Fase 1 y su cohorte operativa siguen siendo solo FMC130; la captura de la traza real se mantiene con una unidad FMC130 instalada y verificada. FMC003 se habilita para vehículos candidatos después de la puerta Fase 1; el sistema acepta ambos modelos en el alta sin bloqueo duro por fase.',
      ),
    ).toBeInTheDocument();
    const signalCards = within(screen.getByTestId('gate-signals')).getAllByRole('article');
    expect(signalCards).toHaveLength(3);
    expect(screen.getByText(/Umbral de unidades: 10 de 10 unidades/)).toBeInTheDocument();
  });
});
