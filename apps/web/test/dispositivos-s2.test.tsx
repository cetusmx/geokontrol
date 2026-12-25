import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type {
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
const DEVICE_ID = '01950000-0000-7000-8000-000000001001';
const UNIT_ID = '01950000-0000-7000-8000-000000000101';
const PHOTO_ID = '01950000-0000-7000-8000-000000004001';
const ISO = '2026-12-17T16:24:35.000Z';
const SIGNED_AT = '2026-12-17T16:30:00.000Z';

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
    link: null,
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
      speedKmh: 18,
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
    verificationStatus: 'sin_verificar',
    installation: null,
    photos: { montaje: null, fusible: null },
    ...overrides,
  };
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
      status: 'pendiente',
      measured: { voltageOffV: null, voltageOnV: null },
      probableCause: null,
      message: 'Sin lectura de voltaje capturada.',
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
      message: 'Punto 2026-12-17T16:24:35.000Z UTC · U-01 · visible en la jornada de E05.',
    },
  ];
  return base.map((step, index) => ({ ...step, ...(overrides[index] ?? {}) }));
}

function makeVerification(overrides: Partial<DeviceVerification> = {}): DeviceVerification {
  return {
    device: makeItem(),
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
    steps: makeSteps(),
    draft: {
      id: '01950000-0000-7000-8000-000000003001',
      deviceId: DEVICE_ID,
      unitId: UNIT_ID,
      startedAt: ISO,
      startedBy: { id: USER_ID, fullName: 'Supervisora López' },
      voltageOffV: null,
      voltageOnV: null,
      voltageOffSource: null,
      voltageOnSource: null,
      firmware: null,
      firmwareSource: null,
      readingsRecordedBy: null,
      readingsRecordedAt: null,
    },
    installation: null,
    review: null,
    ...overrides,
  };
}

function makeSignedVerification(overrides: Partial<DeviceVerification> = {}): DeviceVerification {
  const photos = { montaje: makePhotoMeta('montaje'), fusible: makePhotoMeta('fusible') };
  const installation = {
    id: '01950000-0000-7000-8000-000000005001',
    deviceId: DEVICE_ID,
    unitId: UNIT_ID,
    installedById: USER_ID,
    installedByName: 'Supervisora López',
    installedAt: SIGNED_AT,
    localDate: '2026-12-17',
    firmware: '03.27.07.Rev.00',
    voltageOffV: 12.6,
    voltageOnV: 14.2,
    voltageOffSource: 'sitio' as const,
    voltageOnSource: 'sitio' as const,
    stepEvaluation: makeSteps([
      {},
      {},
      { status: 'aprobado', message: 'Voltaje en rango con motor apagado (12.6 V) y encendido (14.2 V).' },
      {},
      {},
    ]),
    photos,
  };
  const device = makeItem({
    verificationStatus: 'pendiente_revision',
    photos,
    installation: {
      id: installation.id,
      unitId: UNIT_ID,
      installedById: USER_ID,
      installedByName: 'Supervisora López',
      installedAt: SIGNED_AT,
      reviewedByName: null,
      recordedByName: null,
      reviewedAt: null,
      reviewResult: null,
      firmware: '03.27.07.Rev.00',
      voltageOffV: 12.6,
      voltageOnV: 14.2,
      voltageOffSource: 'sitio',
      voltageOnSource: 'sitio',
    },
  });
  return makeVerification({
    device,
    status: 'pendiente_revision',
    steps: installation.stepEvaluation,
    draft: null,
    installation,
    ...overrides,
  });
}

function makeInventoryResponse() {
  return {
    items: [makeItem()],
    total: 1,
    serverTime: ISO,
    filters: { search: null, unitId: null, link: null, verification: null, status: null },
  };
}

const fuelUnits: FuelUnitListResponse = {
  items: [{ id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true }],
};

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe('E07-S2 salud con refresco y verificación en sitio (web)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('refreshes health every 45 s only while visible, pauses hidden and rereads on visible', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let visibility: DocumentVisibilityState = 'visible';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });
    vi.stubGlobal('EventSource', vi.fn());

    const calls: Array<{ url: string; method: string }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ url, method });
      if (url.endsWith('/auth/me')) return mockMe('dueno');
      if (url.endsWith('/fuel/units')) return jsonResponse(fuelUnits);
      if (url.includes('/devices') && method === 'GET') {
        return jsonResponse(makeInventoryResponse());
      }
      return jsonResponse({}, 404);
    });

    renderAt('/dispositivos');
    await screen.findByTestId('devices-inventory-table');
    const deviceGets = () =>
      calls.filter((call) => call.method === 'GET' && /\/devices(?:\?|$)/.test(call.url)).length;
    expect(deviceGets()).toBe(1);
    expect(globalThis.EventSource).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(45_000);
    });
    await waitFor(() => expect(deviceGets()).toBe(2));

    visibility = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(90_000);
    });
    expect(deviceGets()).toBe(2);

    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(deviceGets()).toBe(3));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(45_000);
    });
    await waitFor(() => expect(deviceGets()).toBe(4));
  });

  it('keeps the last health reading and offers Reintentar when a refresh fails', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    let failNext = false;
    let deviceCalls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.endsWith('/auth/me')) return mockMe('dueno');
      if (url.endsWith('/fuel/units')) return jsonResponse(fuelUnits);
      if (url.includes('/devices') && method === 'GET') {
        deviceCalls += 1;
        if (failNext) {
          failNext = false;
          return jsonResponse({ code: 'INTERNAL_ERROR', message: 'fallo' }, 500);
        }
        return jsonResponse(makeInventoryResponse());
      }
      return jsonResponse({}, 404);
    });

    renderAt('/dispositivos');
    await screen.findByTestId('devices-inventory-table');
    expect(screen.getAllByText('12.6 V').length).toBeGreaterThan(0);
    failNext = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(45_000);
    });
    await screen.findByText(/No se pudo actualizar la salud/);
    // La última lectura permanece en pantalla; no se vacía ni muestra ceros.
    expect(screen.getByTestId('devices-inventory-table')).toHaveTextContent('356938035643809');
    expect(deviceCalls).toBe(2);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() =>
      expect(screen.queryByText(/No se pudo actualizar la salud/)).not.toBeInTheDocument(),
    );
  });

  it('runs the verification screen: ordered steps, last-report readings, photos, sign and review', async () => {
    const calls: Array<{ url: string; method: string; body?: string; contentType?: string }> = [];
    let current = makeVerification();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:foto'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      const headers = new Headers(init?.headers);
      calls.push({
        url,
        method,
        body: typeof init?.body === 'string' ? init.body : undefined,
        contentType: headers.get('content-type') ?? undefined,
      });
      if (url.endsWith('/auth/me')) return mockMe('supervisor');
      if (url.includes('/verification/readings') && method === 'PUT') {
        const payload = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        current = makeVerification({
          steps: makeSteps([
            {},
            {},
            {
              status: 'aprobado',
              message: 'Voltaje en rango con motor apagado (12.6 V) y encendido (14.2 V).',
            },
            {},
            {},
          ]),
          draft: {
            ...current.draft!,
            voltageOffV: Number(payload.voltageOffV),
            voltageOnV: Number(payload.voltageOnV),
            voltageOffSource: payload.voltageOffSource as 'sitio' | 'reporte',
            voltageOnSource: payload.voltageOnSource as 'sitio' | 'reporte',
            firmware: String(payload.firmware),
            firmwareSource: payload.firmwareSource as 'sitio' | 'reporte',
            readingsRecordedBy: { id: USER_ID, fullName: 'Supervisora López' },
            readingsRecordedAt: ISO,
          },
        });
        return jsonResponse(current);
      }
      if (url.match(/\/devices\/[^/]+\/photos\/montaje$/) && method === 'PUT') {
        const meta = makePhotoMeta('montaje');
        meta.lockedAt = null;
        current = makeVerification({
          ...current,
          device: { ...current.device, photos: { ...current.device.photos, montaje: meta } },
        });
        return jsonResponse(meta);
      }
      if (url.match(/\/devices\/[^/]+\/photos\/fusible$/) && method === 'PUT') {
        const meta = makePhotoMeta('fusible');
        meta.lockedAt = null;
        current = makeVerification({
          ...current,
          device: { ...current.device, photos: { ...current.device.photos, fusible: meta } },
        });
        return jsonResponse(meta);
      }
      if (url.match(/\/devices\/[^/]+\/photos\/(montaje|fusible)$/) && method === 'GET') {
        return new Response(PNG_BYTES, {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        });
      }
      if (url.match(/\/verification\/sign$/) && method === 'POST') {
        current = makeSignedVerification();
        return jsonResponse(current);
      }
      if (url.match(/\/verification\/review$/) && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          reviewedByName: string;
          result: 'sin_defectos' | 'con_defectos';
          defects: Array<{ description: string; correction: string; status: 'corregido' }>;
        };
        current = {
          ...current,
          status: 'verificada',
          device: { ...current.device, verificationStatus: 'verificada' },
          review: {
            id: '01950000-0000-7000-8000-000000006001',
            reviewedByName: body.reviewedByName,
            recordedBy: { id: USER_ID, fullName: 'Supervisora López' },
            result: body.result,
            signedAt: SIGNED_AT,
            localDate: '2026-12-17',
            reviewSnapshot: {
              lastSeenAt: ISO,
              lastSeenAgeSeconds: 25,
              voltageV: 12.6,
              voltageAt: ISO,
              ignitionCurrent: true,
              ignitionOnAt: ISO,
              ignitionOffAt: ISO,
              speedKmh: 18,
            },
            defects: body.defects.map((defect, index) => ({
              id: `01950000-0000-7000-8000-00000000700${index}`,
              phase: 'revision_dia' as const,
              description: defect.description,
              correction: defect.correction,
              status: defect.status,
              recordedBy: { id: USER_ID, fullName: 'Supervisora López' },
              recordedAt: SIGNED_AT,
              correctedBy: { id: USER_ID, fullName: 'Supervisora López' },
              correctedAt: SIGNED_AT,
            })),
          },
        };
        return jsonResponse(current);
      }
      if (url.match(/\/devices\/[^/]+\/verification$/) && method === 'GET') {
        return jsonResponse(current);
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderAt(`/dispositivos/verificacion/${DEVICE_ID}`);
    await screen.findByRole('heading', { name: /Verificación en sitio · 356938035643809/ });

    const stepList = screen.getByTestId('verification-step-list');
    const items = within(stepList).getAllByRole('listitem');
    expect(items).toHaveLength(5);
    expect(items[0]).toHaveTextContent('Última conexión menor a 2 minutos');
    expect(items[2]).toHaveTextContent('Voltaje con motor apagado y encendido');
    expect(items[4]).toHaveTextContent('Punto en la jornada de E05 de la unidad correcta con hora UTC');
    expect(items[2]).toHaveTextContent('pendiente');

    // Leer del último reporte llena origen reporte y Guardar lecturas envía
    // las fuentes con autor/hora del servidor.
    await user.click(screen.getByRole('button', { name: 'Leer del último reporte' }));
    expect(screen.getByLabelText('Motor apagado (V) *')).toHaveValue('12.6');
    expect(screen.getByLabelText('Motor encendido (V) *')).toHaveValue('12.6');
    expect(screen.getByLabelText('Firmware leído del equipo *')).toHaveValue('03.27.07.Rev.00');
    expect(screen.getAllByText('Leído del último reporte').length).toBeGreaterThan(0);

    await user.clear(screen.getByLabelText('Motor encendido (V) *'));
    await user.type(screen.getByLabelText('Motor encendido (V) *'), '14.2');
    await user.click(screen.getByRole('button', { name: 'Guardar lecturas' }));
    await screen.findByText('Lecturas guardadas con autor y hora del servidor.');
    const readingsCall = calls.find((call) => call.url.includes('/verification/readings'));
    expect(readingsCall?.method).toBe('PUT');
    expect(JSON.parse(readingsCall!.body!)).toEqual({
      voltageOffV: 12.6,
      voltageOnV: 14.2,
      voltageOffSource: 'reporte',
      voltageOnSource: 'sitio',
      firmware: '03.27.07.Rev.00',
      firmwareSource: 'reporte',
    });

    // Fotos obligatorias: subida autenticada y vista previa por API.
    const montajeCard = screen.getByTestId('photo-card-montaje');
    const file = new File([PNG_BYTES], 'montaje.png', { type: 'image/png' });
    await user.upload(within(montajeCard).getByLabelText('Elegir archivo'), file);
    await screen.findByText('Foto de montaje guardada con autor y hora.');
    const photoPut = calls.find(
      (call) => call.method === 'PUT' && call.url.endsWith('/photos/montaje'),
    );
    expect(photoPut?.contentType).toBe('image/png');
    await screen.findByAltText('Foto de montaje del localizador 356938035643809');
    const photoGet = calls.find(
      (call) => call.method === 'GET' && call.url.endsWith('/photos/montaje'),
    );
    expect(photoGet).toBeTruthy();

    const fusibleCard = screen.getByTestId('photo-card-fusible');
    await user.upload(
      within(fusibleCard).getByLabelText('Elegir archivo'),
      new File([PNG_BYTES], 'fusible.png', { type: 'image/png' }),
    );
    await screen.findByText('Foto de fusible guardada con autor y hora.');

    // Firma de instalación habilitada con 5 pasos + 2 fotos + firmware.
    const signButton = screen.getByRole('button', { name: 'Firmar verificación en sitio' });
    await waitFor(() => expect(signButton).toBeEnabled());
    await user.click(signButton);
    await screen.findByText(/Verificación en sitio firmada por Supervisora López/);
    expect(calls.some((call) => call.method === 'POST' && call.url.endsWith('/verification/sign'))).toBe(true);

    // Revisión del mismo día: revisor igual, defecto sin corregir y firma válida.
    const reviewInput = await screen.findByLabelText('Revisó *');
    await user.type(reviewInput, '  SUPERVISORA   LÓPEZ ');
    expect(
      screen.getAllByText('El revisor debe ser una persona distinta de quien instaló.').length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Firmar revisión' })).toBeDisabled();

    await user.clear(reviewInput);
    await user.type(reviewInput, 'a.ramirez');
    await user.selectOptions(screen.getByLabelText('Resultado de la revisión *'), 'con_defectos');
    const description = screen.getByLabelText('Defecto detectado *');
    await user.type(description, 'Cable flojo');
    await user.type(screen.getByLabelText('Corrección aplicada *'), 'Se sujetó');
    await user.selectOptions(screen.getByLabelText('Estado *'), 'sin_corregir');
    expect(
      screen.getByText(
        'No se puede firmar la revisión: hay un defecto sin corregir. Corrígelo o registra su corrección.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Firmar revisión' })).toBeDisabled();

    await user.selectOptions(screen.getByLabelText('Estado *'), 'corregido');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Firmar revisión' })).toBeEnabled(),
    );
    await user.click(screen.getByRole('button', { name: 'Firmar revisión' }));
    await screen.findByText(/Revisión del mismo día firmada por a\.ramirez/);
    const reviewCall = calls.find(
      (call) => call.method === 'POST' && call.url.endsWith('/verification/review'),
    );
    expect(JSON.parse(reviewCall!.body!)).toEqual({
      reviewedByName: 'a.ramirez',
      result: 'con_defectos',
      defects: [
        {
          description: 'Cable flojo',
          correction: 'Se sujetó',
          status: 'corregido',
        },
      ],
    });
    expect(screen.getByText(/Los defectos corregidos cuentan para la señal de defectos/)).toBeInTheDocument();
  });

  it('renders owner read-only verification with authenticated photos and no write controls', async () => {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:foto'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    });
    const signed = makeSignedVerification({
      device: makeItem({
        verificationStatus: 'pendiente_revision',
        photos: { montaje: makePhotoMeta('montaje'), fusible: makePhotoMeta('fusible') },
      }),
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/auth/me')) return mockMe('dueno');
      if (url.endsWith('/verification') && method === 'GET') return jsonResponse(signed);
      if (url.match(/\/photos\/(montaje|fusible)$/) && method === 'GET') {
        return new Response(PNG_BYTES, {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        });
      }
      return jsonResponse({}, 404);
    });

    renderAt(`/dispositivos/verificacion/${DEVICE_ID}`);
    await screen.findByText('solo lectura');
    expect(screen.getByRole('heading', { name: /Verificación en sitio · 356938035643809/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Firmar verificación en sitio' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Leer del último reporte' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Guardar lecturas' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Elegir archivo')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Revisó *')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Firmar revisión' })).not.toBeInTheDocument();
    expect(screen.getByText(/Revisión pendiente por una segunda persona/)).toBeInTheDocument();
    await screen.findByAltText('Foto de montaje del localizador 356938035643809');
  });

  it('starts on-site verification from the eligible not-started state', async () => {
    const calls: Array<{ url: string; method: string }> = [];
    let current = makeVerification({ draft: null });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      calls.push({ url, method });
      if (url.endsWith('/auth/me')) return mockMe('supervisor');
      if (url.endsWith('/verification/start') && method === 'POST') {
        current = makeVerification();
        return jsonResponse(current);
      }
      if (url.endsWith('/verification') && method === 'GET') {
        return jsonResponse(current);
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderAt(`/dispositivos/verificacion/${DEVICE_ID}`);
    const startButton = await screen.findByRole('button', {
      name: 'Iniciar verificación en sitio',
    });
    await user.click(startButton);
    await screen.findByText('Verificación en sitio iniciada con la hora del servidor.');
    expect(calls.some((call) => call.method === 'POST' && call.url.endsWith('/verification/start'))).toBe(true);
    expect(screen.queryByRole('button', { name: 'Iniciar verificación en sitio' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Motor apagado (V) *')).toBeInTheDocument();
  });

  it('registers a posterior correction as a new row after the same-day review', async () => {
    const calls: Array<{ url: string; method: string; body?: string }> = [];
    const signed = makeSignedVerification();
    let current: DeviceVerification = {
      ...signed,
      status: 'verificada',
      device: { ...signed.device, verificationStatus: 'verificada' },
      review: {
        id: '01950000-0000-7000-8000-000000006001',
        reviewedByName: 'a.ramirez',
        recordedBy: { id: USER_ID, fullName: 'Supervisora López' },
        result: 'sin_defectos',
        signedAt: SIGNED_AT,
        localDate: '2026-12-17',
        reviewSnapshot: {
          lastSeenAt: ISO,
          lastSeenAgeSeconds: 25,
          voltageV: 12.6,
          voltageAt: ISO,
          ignitionCurrent: false,
          ignitionOnAt: ISO,
          ignitionOffAt: ISO,
          speedKmh: 18,
        },
        defects: [],
      },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      calls.push({
        url,
        method,
        body: typeof init?.body === 'string' ? init.body : undefined,
      });
      if (url.endsWith('/auth/me')) return mockMe('supervisor');
      if (url.endsWith('/verification') && method === 'GET') return jsonResponse(current);
      if (url.endsWith('/verification/corrections') && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          description: string;
          correction: string;
        };
        current = {
          ...current,
          review: {
            ...current.review!,
            defects: [
              {
                id: '01950000-0000-7000-8000-000000007009',
                phase: 'posterior',
                description: body.description,
                correction: body.correction,
                status: 'corregido',
                recordedBy: { id: USER_ID, fullName: 'Supervisora López' },
                recordedAt: ISO,
                correctedBy: { id: USER_ID, fullName: 'Supervisora López' },
                correctedAt: ISO,
              },
            ],
          },
        };
        return jsonResponse(current);
      }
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

    const user = userEvent.setup();
    renderAt(`/dispositivos/verificacion/${DEVICE_ID}`);
    await user.click(
      await screen.findByRole('button', { name: 'Registrar corrección posterior' }),
    );
    await user.type(
      screen.getByLabelText('Defecto posterior detectado *'),
      'Antena mal orientada',
    );
    await user.type(
      screen.getByLabelText('Corrección posterior aplicada *'),
      'Se reorientó y fijó',
    );
    await user.click(screen.getByRole('button', { name: 'Registrar corrección' }));
    await screen.findByText('Corrección posterior registrada como fila nueva con autor y hora.');
    const call = calls.find((entry) => entry.url.endsWith('/verification/corrections'));
    expect(call?.method).toBe('POST');
    expect(JSON.parse(call!.body!)).toEqual({
      description: 'Antena mal orientada',
      correction: 'Se reorientó y fijó',
    });
    expect(screen.getByText('Antena mal orientada')).toBeInTheDocument();
  });

  it('shows error with Reintentar and ineligible refacción state', async () => {
    let attempts = 0;
    const ineligible = makeVerification({
      eligible: false,
      ineligibleReason: 'Vincula el localizador a una unidad activa para verificar en sitio.',
      device: makeItem({ unit: null, link: null }),
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/auth/me')) return mockMe('supervisor');
      if (url.endsWith('/verification') && method === 'GET') {
        attempts += 1;
        if (attempts === 1) {
          return jsonResponse({ code: 'INTERNAL_ERROR', message: 'error' }, 500);
        }
        return jsonResponse(ineligible);
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    renderAt(`/dispositivos/verificacion/${DEVICE_ID}`);
    await screen.findByText('No se pudo cargar la verificación.');
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    await screen.findByText('Vincula el localizador a una unidad activa para verificar en sitio.');
    expect(screen.queryByRole('button', { name: 'Firmar verificación en sitio' })).not.toBeInTheDocument();
  });
});
