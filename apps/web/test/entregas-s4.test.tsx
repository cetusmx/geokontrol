import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type {
  CounterCaptureResponse,
  CounterEligibleTrip,
  CounterEligibleTripsResponse,
  DeliveryEventEvidence,
  DeliveryPhotoMeta,
  EvidenceTripDetail,
  EvidenceTripListResponse,
  EvidenceTripSummary,
  FuelUnitListResponse,
  Role,
} from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';
import { clearDeliveryPhotoCache } from '../src/lib/api.js';

const USER_ID = '01950000-0000-7000-8000-000000000001';
const TRIP_ID = '01950000-0000-7000-8000-000000002001';
const TRIP_FROZEN = '01950000-0000-7000-8000-000000002002';
const TRIP_CANCELLED = '01950000-0000-7000-8000-000000002003';
const TRIP_ASSIGNED = '01950000-0000-7000-8000-000000002004';
const STOP_ID = '01950000-0000-7000-8000-000000002101';
const ORDER_A = '01950000-0000-7000-8000-000000002201';
const ORDER_B = '01950000-0000-7000-8000-000000002202';
const ORDER_C = '01950000-0000-7000-8000-000000002203';
const ORDER_D = '01950000-0000-7000-8000-000000002204';
const ORDER_E = '01950000-0000-7000-8000-000000002205';
const EVENT_FIELD = '01950000-0000-7000-8000-000000002301';
const EVENT_PHOTO = '01950000-0000-7000-8000-000000002302';
const SIGNATURE_ID = '01950000-0000-7000-8000-000000002401';
const PHOTO_ID = '01950000-0000-7000-8000-000000002501';
const UNIT_A = '01950000-0000-7000-8000-000000003001';
const UNIT_INACTIVE = '01950000-0000-7000-8000-000000003002';
const ISO = '2026-12-25T17:36:00.000Z';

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

function makeSummary(overrides: Partial<EvidenceTripSummary> = {}): EvidenceTripSummary {
  return {
    tripId: TRIP_ID,
    tripNumber: 42,
    operationalDate: '2026-12-25',
    status: 'en_curso',
    unit: { id: UNIT_A, code: 'U-01', plate: 'JHM-2481-A' },
    plannedDepartureAt: ISO,
    plannedReturnAt: null,
    startedAt: ISO,
    closedAt: null,
    verdict: null,
    deliveryStopCount: 1,
    deliveryOrderCount: 3,
    ordersWithEvidenceCount: 2,
    channels: ['campo', 'mostrador'],
    ...overrides,
  };
}

function makePhotoEvent(overrides: Partial<DeliveryEventEvidence> = {}): DeliveryEventEvidence {
  return {
    id: EVENT_PHOTO,
    orderId: ORDER_B,
    tripId: TRIP_ID,
    tripStopId: STOP_ID,
    occurredAt: '2026-12-25T18:06:00.000Z',
    deviceOccurredAt: null,
    clockOffsetMs: null,
    receivedAt: '2026-12-25T18:06:00.000Z',
    channel: 'mostrador',
    evidenceType: 'foto_documento',
    recipientName: null,
    recipientRole: null,
    recipientNote: null,
    missingItemsNote: null,
    counterObservation: 'Teléfono sin batería',
    operator: { id: '01950000-0000-7000-8000-000000003002', fullName: 'Luis Ramírez' },
    recordedByUser: {
      id: USER_ID,
      username: 'm.lopez',
      fullName: 'María López',
      role: 'supervisor',
    },
    recordedByMobileDevice: null,
    evidence: {
      type: 'foto_documento',
      photoId: PHOTO_ID,
      imageUrl: `/api/v1/deliveries/photos/${PHOTO_ID}/content`,
      mediaType: 'image/jpeg',
      byteSize: 4,
      sha256Hex: 'a'.repeat(64),
    },
    ...overrides,
  };
}

function makeFieldEvent(): DeliveryEventEvidence {
  return {
    id: EVENT_FIELD,
    orderId: ORDER_A,
    tripId: TRIP_ID,
    tripStopId: STOP_ID,
    occurredAt: '2026-12-25T17:35:00.000Z',
    deviceOccurredAt: '2026-12-25T17:05:00.000Z',
    clockOffsetMs: 1_800_000,
    receivedAt: '2026-12-25T17:36:00.000Z',
    channel: 'campo',
    evidenceType: 'firma',
    recipientName: 'Ana Torres',
    recipientRole: 'Encargada de obra',
    recipientNote: null,
    missingItemsNote: 'Faltó 1 bulto',
    counterObservation: null,
    operator: { id: '01950000-0000-7000-8000-000000003002', fullName: 'Luis Ramírez' },
    recordedByUser: null,
    recordedByMobileDevice: {
      id: '01950000-0000-7000-8000-000000003003',
      alias: 'Teléfono Campo 01',
    },
    evidence: {
      type: 'firma',
      signatureId: SIGNATURE_ID,
      capturedAt: '2026-12-25T17:30:00.000Z',
      deviceCapturedAt: '2026-12-25T17:00:00.000Z',
      clockOffsetMs: 1_800_000,
      imageUrl: `/api/v1/deliveries/signatures/${SIGNATURE_ID}/image`,
      viewBoxWidth: 1000,
      viewBoxHeight: 400,
      pointCount: 3,
    },
  };
}

function makeDetail(): EvidenceTripDetail {
  return {
    trip: makeSummary(),
    verdict: null,
    crew: {
      unit: { id: UNIT_A, code: 'U-01', plate: 'JHM-2481-A' },
      operator: {
        id: '01950000-0000-7000-8000-000000003002',
        fullName: 'Luis Ramírez',
        isActive: true,
      },
      assistants: [],
    },
    crewHistory: [
      {
        id: '01950000-0000-7000-8000-000000003501',
        correctedAt: '2026-12-25T17:40:00.000Z',
        author: { id: USER_ID, fullName: 'María López' },
        previous: {
          operatorId: '01950000-0000-7000-8000-000000003002',
          operatorFullName: 'Luis Ramírez',
          assistantIds: [],
          assistantNames: [],
        },
        next: {
          operatorId: '01950000-0000-7000-8000-000000003004',
          operatorFullName: 'Carlos Díaz',
          assistantIds: [],
          assistantNames: [],
        },
        reason: 'Error de captura',
      },
    ],
    eligibility: {
      canCaptureCounter: true,
      counterBlockReason: null,
      canCorrectCrew: false,
      crewBlockReason: 'en_curso',
    },
    stops: [
      {
        tripStopId: STOP_ID,
        sequence: 1,
        label: 'Ferretería del Norte',
        orders: [
          {
            orderId: ORDER_A,
            erpFolio: 'ERP-10482',
            orderStatus: 'asignado',
            event: makeFieldEvent(),
          },
          {
            orderId: ORDER_B,
            erpFolio: 'ERP-10483',
            orderStatus: 'capturado',
            event: makePhotoEvent(),
          },
          {
            orderId: ORDER_C,
            erpFolio: 'ERP-10484',
            orderStatus: 'asignado',
            event: null,
          },
        ],
      },
    ],
  };
}

function installEvidenceFetch(
  role: Role,
  options: {
    photoFailFirst?: boolean;
    forbidden?: boolean;
    empty?: boolean;
    notFoundTrip?: boolean;
    detail?: EvidenceTripDetail;
  } = {},
) {
  let photoCalls = 0;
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
    if (url.endsWith('/fuel/units')) {
      const payload: FuelUnitListResponse = {
        items: [
          { id: UNIT_A, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
          { id: UNIT_INACTIVE, code: 'U-02', plate: null, isActive: false },
        ],
      };
      return jsonResponse(payload);
    }
    if (url.includes('/deliveries/evidence/trips/')) {
      if (options.forbidden) {
        return jsonResponse({ code: 'FORBIDDEN', message: 'Sin permiso.' }, 403);
      }
      if (options.notFoundTrip) {
        return jsonResponse({ code: 'TRIP_NOT_FOUND', message: 'Viaje no encontrado.' }, 404);
      }
      return jsonResponse(options.detail ?? makeDetail());
    }
    if (url.includes('/deliveries/evidence/trips')) {
      if (options.forbidden) {
        return jsonResponse({ code: 'FORBIDDEN', message: 'Sin permiso.' }, 403);
      }
      const list: EvidenceTripListResponse = {
        items: options.empty ? [] : [makeSummary()],
        counts: { total: options.empty ? 0 : 1 },
        nextCursor: null,
        serverTime: ISO,
      };
      return jsonResponse(list);
    }
    if (url.includes('/deliveries/signatures/') && url.endsWith('/image')) {
      return new Response(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 400"><path d="M 10 20 L 30 40"/></svg>',
        { status: 200, headers: { 'Content-Type': 'image/svg+xml' } },
      );
    }
    if (url.includes('/deliveries/photos/') && url.endsWith('/content')) {
      photoCalls += 1;
      if (options.photoFailFirst && photoCalls === 1) {
        return jsonResponse({ code: 'INTERNAL_ERROR', message: 'Fallo temporal' }, 500);
      }
      return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), {
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' },
      });
    }
    if (method === 'POST') return jsonResponse({}, 404);
    return jsonResponse({}, 404);
  });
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

describe('Entregas · Evidencia y mostrador (E03-S4 web)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    clearDeliveryPhotoCache();
  });

  it('filters evidence by unit and shows field+mostrador evidence, crew history and authenticated photo', async () => {
    const fetchSpy = installEvidenceFetch('supervisor');
    const user = userEvent.setup();
    renderAt('/entregas');
    await screen.findByText('V-42');
    fetchSpy.mockClear();

    await user.selectOptions(screen.getByLabelText('Unidad'), UNIT_INACTIVE);
    await user.click(screen.getByRole('button', { name: 'Aplicar filtros' }));
    await waitFor(() => {
      const filtered = fetchSpy.mock.calls.find(([url]) =>
        String(url).includes('/deliveries/evidence/trips?'),
      );
      expect(filtered).toBeTruthy();
      const params = new URL(String(filtered![0]), 'http://localhost').searchParams;
      expect(params.get('unitId')).toBe(UNIT_INACTIVE);
    });
    expect(screen.getByRole('option', { name: 'U-02 · inactiva' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'U-01 · JHM-2481-A' })).toBeInTheDocument();

    await user.click(screen.getByTestId(`evidence-trip-row-${TRIP_ID}`));
    await waitFor(() => {
      expect(screen.getAllByTestId('evidence-card')).toHaveLength(2);
    });
    expect(
      screen.getByText(/Ventana de reconciliación abierta/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Historial de correcciones/)).toBeInTheDocument();
    expect(screen.getByText(/Antes: Operador Luis Ramírez/)).toBeInTheDocument();
    expect(screen.getByText(/Después: Operador Carlos Díaz/)).toBeInTheDocument();

    await waitFor(() => {
      expect(
        screen.getByAltText('Fotografía del documento firmado de ERP-10483'),
      ).toBeInTheDocument();
    });
    expect(screen.getByAltText('Firma de quien recibe de ERP-10482')).toBeInTheDocument();
    expect(screen.getByText('Teléfono sin batería')).toBeInTheDocument();
    expect(screen.getAllByText('No capturado por separado · ver documento firmado').length).toBeGreaterThan(0);
    expect(screen.getByText('m.lopez · supervisor')).toBeInTheDocument();
    expect(screen.getByText(/Canal: mostrador · Tipo de evidencia: foto_documento/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /editar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /borrar/i })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Capturar en mostrador' })).toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: 'Ver más grande' })[0]!);
    expect(screen.getByRole('button', { name: 'Cerrar vista' })).toBeInTheDocument();
  });

  it('shows photo load error with Reintentar and recovers', async () => {
    installEvidenceFetch('supervisor', { photoFailFirst: true });
    const user = userEvent.setup();
    renderAt('/entregas');
    await screen.findByText('V-42');
    await user.click(screen.getByTestId(`evidence-trip-row-${TRIP_ID}`));
    await screen.findByText('No se pudo cargar la fotografía.');
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => {
      expect(
        screen.getByAltText('Fotografía del documento firmado de ERP-10483'),
      ).toBeInTheDocument();
    });
  });

  it('validates date, supports ?order highlight and Escape to close, and shows not-found trip notice', async () => {
    const fetchSpy = installEvidenceFetch('supervisor');
    const user = userEvent.setup();
    const view = renderAt(`/entregas?trip=${TRIP_ID}&order=${ORDER_B}`);
    await screen.findByRole('button', { name: 'V-42' });
    await waitFor(() => {
      expect(screen.getByTestId(`evidence-order-${ORDER_B}`)).toHaveAttribute(
        'data-highlighted',
        'true',
      );
    });

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByTestId('trip-evidence-detail')).not.toBeInTheDocument();
    });

    const dateInput = screen.getByLabelText('Fecha');
    await user.clear(dateInput);
    await user.type(dateInput, '2026-02-31');
    fetchSpy.mockClear();
    await user.click(screen.getByRole('button', { name: 'Aplicar filtros' }));
    expect(screen.getByText('Indica una fecha válida.')).toBeInTheDocument();
    expect(
      fetchSpy.mock.calls.some(([url]) => String(url).includes('/deliveries/evidence/trips?')),
    ).toBe(false);
    view.unmount();
    vi.restoreAllMocks();

    installEvidenceFetch('supervisor', { notFoundTrip: true });
    renderAt(`/entregas?trip=${TRIP_FROZEN}`);
    await screen.findByText('El viaje ya no está disponible.');
    expect(screen.getByRole('button', { name: 'V-42' })).toBeInTheDocument();
  });

  it('shows frozen detail banner and disables Capturar en mostrador for supervisor', async () => {
    const frozenDetail: EvidenceTripDetail = {
      ...makeDetail(),
      trip: makeSummary({
        status: 'cerrado',
        verdict: {
          verdict: 'completo',
          frozenAt: ISO,
          evaluatedAt: ISO,
          frozen: true,
        },
      }),
      verdict: {
        verdict: 'completo',
        frozenAt: ISO,
        evaluatedAt: ISO,
        frozen: true,
      },
      eligibility: {
        canCaptureCounter: false,
        counterBlockReason: 'veredicto_congelado',
        canCorrectCrew: false,
        crewBlockReason: 'veredicto_congelado',
      },
    };
    installEvidenceFetch('supervisor', { detail: frozenDetail });
    renderAt(`/entregas?trip=${TRIP_ID}`);
    await screen.findByText(/Veredicto congelado el/);
    expect(screen.queryByRole('link', { name: 'Capturar en mostrador' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Capturar en mostrador' })).toBeDisabled();
    expect(
      screen.getByText('El veredicto ya está congelado; la captura en mostrador no está disponible.'),
    ).toBeInTheDocument();
  });

  it('resets a past-only date filter with Limpiar filtros', async () => {
    const fetchSpy = installEvidenceFetch('supervisor');
    const user = userEvent.setup();
    renderAt('/entregas');
    await screen.findByText('V-42');
    const dateInput = screen.getByLabelText('Fecha') as HTMLInputElement;
    await user.clear(dateInput);
    await user.type(dateInput, '2026-12-24');
    fetchSpy.mockClear();
    await user.click(screen.getByRole('button', { name: 'Aplicar filtros' }));
    await waitFor(() => {
      const filtered = fetchSpy.mock.calls.find(([url]) =>
        String(url).includes('/deliveries/evidence/trips?'),
      );
      expect(filtered).toBeTruthy();
      expect(new URL(String(filtered![0]), 'http://localhost').searchParams.get('date')).toBe(
        '2026-12-24',
      );
    });
    const clear = screen.getByRole('button', { name: 'Limpiar filtros' });
    expect(clear).toBeEnabled();
    await user.click(clear);
    expect(dateInput.value).not.toBe('2026-12-24');
  });

  it('keeps dueño read-only and redirects dueño away from child routes; vendedor/admin are redirected', async () => {
    installEvidenceFetch('dueno');
    let view = renderAt('/entregas');
    await screen.findByText('V-42');
    expect(screen.getAllByText(/solo lectura/).length).toBeGreaterThan(0);
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByTestId(`evidence-trip-row-${TRIP_ID}`));
    await waitFor(() => {
      expect(screen.getAllByTestId('evidence-card')).toHaveLength(2);
    });
    expect(screen.queryByText('Capturar en mostrador')).not.toBeInTheDocument();
    expect(screen.queryByText('Corregir tripulación')).not.toBeInTheDocument();
    view.unmount();
    vi.restoreAllMocks();

    installEvidenceFetch('dueno');
    const ownerChild = renderAt('/entregas/mostrador');
    await waitFor(() => {
      expect(screen.getByText('Evidencia de entrega')).toBeInTheDocument();
    });
    expect(screen.queryByText('Pedidos cubiertos *')).not.toBeInTheDocument();
    ownerChild.unmount();
    vi.restoreAllMocks();

    for (const role of ['vendedor', 'administrador'] as const) {
      vi.restoreAllMocks();
      installEvidenceFetch(role);
      const rendered = renderAt('/entregas/mostrador');
      await waitFor(() => {
        expect(screen.queryByText('Evidencia de entrega')).not.toBeInTheDocument();
        expect(screen.queryByText('Mostrador sin teléfono')).not.toBeInTheDocument();
      });
      rendered.unmount();
    }
  });
});

type CounterMockOptions = {
  items?: CounterEligibleTrip[];
  frozenBlock?: 'veredicto_congelado' | 'cancelado' | 'asignado' | null;
  uploadResponses?: Response[];
  captureResponses?: Array<Response | 'ok'>;
  captureResponse?: Response;
  forbidden?: boolean;
  unauthorized?: boolean;
};

function makeEligibleTrip(): CounterEligibleTrip {
  return {
    trip: makeSummary({
      deliveryOrderCount: 4,
      ordersWithEvidenceCount: 0,
      channels: [],
      verdict: {
        verdict: 'incompleto',
        frozenAt: null,
        evaluatedAt: ISO,
        frozen: false,
      },
    }),
    orders: [
      {
        orderId: ORDER_A,
        erpFolio: 'ERP-10482',
        orderStatus: 'asignado',
        hasEvent: false,
        eligible: true,
        reason: null,
      },
      {
        orderId: ORDER_B,
        erpFolio: 'ERP-10483',
        orderStatus: 'capturado',
        hasEvent: false,
        eligible: true,
        reason: null,
      },
      {
        orderId: ORDER_C,
        erpFolio: 'ERP-10484',
        orderStatus: 'cancelado',
        hasEvent: false,
        eligible: false,
        reason: 'cancelado',
      },
      {
        orderId: ORDER_D,
        erpFolio: 'ERP-10485',
        orderStatus: 'asignado',
        hasEvent: true,
        eligible: false,
        reason: 'ya_tiene_evento',
      },
    ],
  };
}

function installCounterFetch(options: CounterMockOptions = {}) {
  const calls: Array<{ url: string; method: string; body: unknown; contentType: string | null }> =
    [];
  let uploadCalls = 0;
  let eligibleCalls = 0;
  const items = options.items ?? [makeEligibleTrip()];
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const headers = new Headers(init?.headers);
    let body: unknown = init?.body;
    if (typeof init?.body === 'string') {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    }
    calls.push({ url, method, body, contentType: headers.get('content-type') });
    if (url.endsWith('/auth/me')) {
      return jsonResponse({
        user: roleUser('supervisor'),
        companyConfigured: true,
        distributionCenter: { lat: 21.1, lng: -101.6 },
      });
    }
    if (url.includes('/deliveries/counter/eligible-trips')) {
      eligibleCalls += 1;
      if (options.unauthorized) {
        return jsonResponse({ code: 'UNAUTHORIZED', message: 'Sesión expirada.' }, 401);
      }
      if (options.forbidden) {
        return jsonResponse({ code: 'FORBIDDEN', message: 'Sin permiso.' }, 403);
      }
      const payload: CounterEligibleTripsResponse = {
        items,
        serverTime: ISO,
      };
      return jsonResponse(payload);
    }
    if (url.includes('/deliveries/evidence/trips/') && method === 'GET') {
      return jsonResponse({
        ...makeDetail(),
        trip: makeSummary({ tripId: TRIP_FROZEN, tripNumber: 41, status: 'cerrado' }),
        eligibility: {
          canCaptureCounter: false,
          counterBlockReason: options.frozenBlock ?? 'veredicto_congelado',
          canCorrectCrew: false,
          crewBlockReason: options.frozenBlock ?? 'veredicto_congelado',
        },
        stops: [],
      } satisfies EvidenceTripDetail);
    }
    if (url.endsWith('/deliveries/counter/photos') && method === 'POST') {
      uploadCalls += 1;
      if (options.uploadResponses && options.uploadResponses.length > 0) {
        return options.uploadResponses.shift()!;
      }
      const meta: DeliveryPhotoMeta = {
        id: PHOTO_ID,
        mediaType: 'image/jpeg',
        byteSize: 4,
        sha256Hex: 'a'.repeat(64),
        uploadedBy: { id: USER_ID, fullName: 'María López' },
        uploadedAt: '2026-12-25T18:06:00.000Z',
        imageUrl: `/api/v1/deliveries/photos/${PHOTO_ID}/content`,
      };
      return jsonResponse(meta, 201);
    }
    if (url.endsWith('/deliveries/counter') && method === 'POST') {
      if (options.captureResponses && options.captureResponses.length > 0) {
        const next = options.captureResponses.shift()!;
        if (next !== 'ok') return next;
      } else if (options.captureResponse) {
        return options.captureResponse;
      }
      const payload = body as { tripId: string; orderIds: string[]; photoId: string; observation: string | null };
      const events = payload.orderIds.map((orderId, index) =>
        makePhotoEvent({
          id: `01950000-0000-7000-8000-00000000231${index}`,
          orderId,
          evidence: {
            type: 'foto_documento',
            photoId: payload.photoId,
            imageUrl: `/api/v1/deliveries/photos/${payload.photoId}/content`,
            mediaType: 'image/jpeg',
            byteSize: 4,
            sha256Hex: 'a'.repeat(64),
          },
          counterObservation: payload.observation,
        }),
      );
      const response: CounterCaptureResponse = {
        events,
        photo: {
          id: payload.photoId,
          mediaType: 'image/jpeg',
          byteSize: 4,
          sha256Hex: 'a'.repeat(64),
          uploadedBy: { id: USER_ID, fullName: 'María López' },
          uploadedAt: '2026-12-25T18:06:00.000Z',
          imageUrl: `/api/v1/deliveries/photos/${payload.photoId}/content`,
        },
      };
      return jsonResponse(response, 201);
    }
    return jsonResponse({}, 404);
  });
  return { spy, calls, uploadCalls: () => uploadCalls, eligibleCalls: () => eligibleCalls };
}

async function chooseFile(
  user: ReturnType<typeof userEvent.setup>,
  name = 'documento.jpg',
  type = 'image/jpeg',
) {
  const file = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], name, {
    type,
  });
  const input = screen.getByLabelText('Elegir archivo') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });
  return file;
}

describe('Entregas · Mostrador sin teléfono (E03-S4 web)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    clearDeliveryPhotoCache();
  });

  it('selects eligible trip, disables excluded orders, requires photo, saves with observation and clears form', async () => {
    const mock = installCounterFetch();
    const user = userEvent.setup();
    renderAt('/entregas/mostrador');
    await screen.findByText('Captura en mostrador');

    expect(screen.getByText('Canal: mostrador')).toBeInTheDocument();
    expect(screen.getByText('Tipo de evidencia: foto_documento')).toBeInTheDocument();
    expect(screen.getByText('Autor: m.lopez (sesión web)')).toBeInTheDocument();
    expect(
      screen.getByText('Hora de captura: Hora del servidor al guardar (no se acepta fecha retroactiva)'),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/Nombre de quien recibe/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Rol o parentesco/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Nota de faltantes/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/fecha/i)).not.toBeInTheDocument();
    const saveButton = screen.getByRole('button', { name: 'Guardar entrega en mostrador' });
    expect(saveButton).toBeDisabled();
    expect(screen.getByText(/Faltan: viaje, pedidos cubiertos, fotografía del documento firmado/)).toBeInTheDocument();

    await user.selectOptions(
      screen.getByLabelText('Viaje *'),
      TRIP_ID,
    );
    expect(
      screen.getAllByText(/V-42 · U-01 · en_curso · veredicto en conciliación/).length,
    ).toBeGreaterThan(0);
    const cancelledOrder = screen.getByTestId(`counter-order-${ORDER_C}`);
    expect(within(cancelledOrder).getByRole('checkbox')).toBeDisabled();
    expect(within(cancelledOrder).getByText('Pedido cancelado: no admite evento de entrega.')).toBeInTheDocument();
    const existingOrder = screen.getByTestId(`counter-order-${ORDER_D}`);
    expect(within(existingOrder).getByRole('checkbox')).toBeDisabled();
    expect(within(existingOrder).getByText('Ya tiene evento de entrega.')).toBeInTheDocument();

    await user.click(within(screen.getByTestId(`counter-order-${ORDER_A}`)).getByRole('checkbox'));
    await user.click(within(screen.getByTestId(`counter-order-${ORDER_B}`)).getByRole('checkbox'));
    expect(saveButton).toBeDisabled();
    expect(screen.getByText(/Faltan: fotografía del documento firmado/)).toBeInTheDocument();

    await chooseFile(user);
    await waitFor(() => {
      expect(
        screen.getByAltText('Vista previa de la fotografía del documento firmado'),
      ).toBeInTheDocument();
    });
    await user.type(
      screen.getByLabelText('Observación o motivo de contingencia (opcional)'),
      'Teléfono sin batería',
    );
    expect(saveButton).toBeEnabled();
    await user.click(saveButton);

    await screen.findByText(/Entrega en mostrador registrada para 2 pedidos: ERP-10482, ERP-10483/);
    const uploadCall = mock.calls.find((call) => call.url.endsWith('/deliveries/counter/photos'));
    expect(uploadCall?.method).toBe('POST');
    expect(uploadCall?.contentType).toBe('image/jpeg');
    const captureCall = mock.calls.find((call) => call.url.endsWith('/deliveries/counter'));
    expect(captureCall?.body).toEqual({
      tripId: TRIP_ID,
      orderIds: [ORDER_A, ORDER_B],
      photoId: PHOTO_ID,
      observation: 'Teléfono sin batería',
    });
    expect(captureCall?.body).not.toHaveProperty('occurredAt');
    expect(captureCall?.body).not.toHaveProperty('date');
    expect(mock.uploadCalls()).toBe(1);
    expect(
      (screen.getByLabelText('Observación o motivo de contingencia (opcional)') as HTMLTextAreaElement)
        .value,
    ).toBe('');
    expect(
      within(screen.getByTestId(`counter-order-${ORDER_A}`)).getByRole('checkbox'),
    ).not.toBeChecked();
    expect(
      screen.queryByAltText('Vista previa de la fotografía del documento firmado'),
    ).not.toBeInTheDocument();
    expect(
      screen.getAllByText(/Los eventos de mostrador no se editan ni se borran/).length,
    ).toBeGreaterThan(0);
  });

  it('allows empty observation, retries an uploaded photo error, and surfaces 409 photo-already-used', async () => {
    const mock = installCounterFetch({
      uploadResponses: [
        jsonResponse(
          { code: 'DELIVERY_PHOTO_INVALID', message: 'El archivo no es una imagen válida.' },
          400,
        ),
      ],
    });
    const user = userEvent.setup();
    const firstView = renderAt('/entregas/mostrador');
    await screen.findByText('Captura en mostrador');
    await user.selectOptions(screen.getByLabelText('Viaje *'), TRIP_ID);
    await user.click(within(screen.getByTestId(`counter-order-${ORDER_A}`)).getByRole('checkbox'));
    await chooseFile(user);
    await waitFor(() => {
      expect(
        screen.getByAltText('Vista previa de la fotografía del documento firmado'),
      ).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: 'Guardar entrega en mostrador' }));
    await screen.findByText(/No se subió la foto: El archivo no es una imagen válida/);
    expect(
      within(screen.getByTestId(`counter-order-${ORDER_A}`)).getByRole('checkbox'),
    ).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    await screen.findByText(/Entrega en mostrador registrada para 1 pedidos: ERP-10482/);
    const captureCall = mock.calls.find((call) => call.url.endsWith('/deliveries/counter'));
    expect((captureCall?.body as Record<string, unknown>).observation).toBeNull();
    expect(mock.uploadCalls()).toBe(2);
    firstView.unmount();
    vi.restoreAllMocks();

    // Segundo intento: foto ya usada en otra captura.
    const rejected = installCounterFetch({
      captureResponse: jsonResponse(
        {
          code: 'DELIVERY_PHOTO_ALREADY_USED',
          message: 'La fotografía ya fue usada en otra captura.',
        },
        409,
      ),
    });
    const view = renderAt('/entregas/mostrador');
    await screen.findByText('Captura en mostrador');
    await user.selectOptions(screen.getByLabelText('Viaje *'), TRIP_ID);
    await user.click(within(screen.getByTestId(`counter-order-${ORDER_A}`)).getByRole('checkbox'));
    await chooseFile(user, 'otra.jpg', '');
    await waitFor(() => {
      expect(
        screen.getByAltText('Vista previa de la fotografía del documento firmado'),
      ).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: 'Guardar entrega en mostrador' }));
    await screen.findByText(/No se guardó la entrega en mostrador: La fotografía ya fue usada/);
    expect(
      within(screen.getByTestId(`counter-order-${ORDER_A}`)).getByRole('checkbox'),
    ).toBeChecked();
    expect(rejected.calls.some((call) => call.url.endsWith('/deliveries/counter'))).toBe(true);
    expect(
      rejected.calls.find((call) => call.url.endsWith('/deliveries/counter/photos'))
        ?.contentType,
    ).toBe('image/jpeg');
    view.unmount();
    void mock;
  });

  it('preselects an eligible trip from ?trip and accepts its orders', async () => {
    installCounterFetch();
    renderAt(`/entregas/mostrador?trip=${TRIP_ID}`);
    await screen.findByText('Captura en mostrador');
    await waitFor(() => {
      expect(screen.getByLabelText('Viaje *')).toHaveValue(TRIP_ID);
    });
    expect(
      within(screen.getByTestId(`counter-order-${ORDER_A}`)).getByRole('checkbox'),
    ).toBeEnabled();
  });

  it('reuses the uploaded photoId when only the capture fails', async () => {
    const mock = installCounterFetch({
      captureResponses: [
        jsonResponse(
          {
            code: 'TRIP_VERDICT_FROZEN',
            message: 'El veredicto ya está congelado; la captura en mostrador no está disponible.',
          },
          409,
        ),
        'ok',
      ],
    });
    const user = userEvent.setup();
    renderAt('/entregas/mostrador');
    await screen.findByText('Captura en mostrador');
    await user.selectOptions(screen.getByLabelText('Viaje *'), TRIP_ID);
    await user.click(within(screen.getByTestId(`counter-order-${ORDER_A}`)).getByRole('checkbox'));
    await chooseFile(user);
    await waitFor(() => {
      expect(
        screen.getByAltText('Vista previa de la fotografía del documento firmado'),
      ).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: 'Guardar entrega en mostrador' }));
    await screen.findByText(/No se guardó la entrega en mostrador: El veredicto ya está congelado/);
    expect(mock.uploadCalls()).toBe(1);
    await user.click(screen.getByRole('button', { name: 'Guardar entrega en mostrador' }));
    await screen.findByText(/Entrega en mostrador registrada para 1 pedidos/);
    expect(mock.uploadCalls()).toBe(1);
    const captures = mock.calls.filter((call) => call.url.endsWith('/deliveries/counter'));
    expect(captures).toHaveLength(2);
    expect((captures[1]?.body as Record<string, unknown>).photoId).toBe(PHOTO_ID);
  });

  it('shows explicit rejection for frozen/cancelled/assigned ?trip and empty eligible state', async () => {
    for (const [block, message] of [
      ['veredicto_congelado', 'El veredicto ya está congelado; la captura en mostrador no está disponible.'],
      ['cancelado', 'Un viaje cancelado no admite captura en mostrador.'],
      ['asignado', 'La captura en mostrador solo está disponible para viajes en curso o cerrados con el veredicto de E05 sin congelar.'],
    ] as const) {
      vi.restoreAllMocks();
      installCounterFetch({ items: [], frozenBlock: block });
      const view = renderAt(`/entregas/mostrador?trip=${TRIP_FROZEN}`);
      await screen.findByText(message);
      expect(screen.queryByLabelText('Viaje *')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Guardar entrega en mostrador' }),
      ).not.toBeInTheDocument();
      view.unmount();
    }

    vi.restoreAllMocks();
    installCounterFetch({ items: [] });
    renderAt('/entregas/mostrador');
    await screen.findByText(
      'No hay viajes en curso o cerrados con veredicto sin congelar para capturar en mostrador.',
    );
    expect(screen.getByRole('button', { name: 'Sin viajes elegibles.' })).toBeDisabled();
  });

  it('shows forbidden and expired-session states', async () => {
    installCounterFetch({ forbidden: true });
    const view = renderAt('/entregas/mostrador');
    await screen.findByText('Sin permiso');
    view.unmount();
    vi.restoreAllMocks();

    installCounterFetch({ unauthorized: true });
    renderAt('/entregas/mostrador');
    await screen.findByText('Iniciar sesión');
  });
});
