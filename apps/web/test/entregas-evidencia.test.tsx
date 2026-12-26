import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type {
  DeliveryEventEvidence,
  EvidenceTripDetail,
  EvidenceTripListResponse,
  EvidenceTripSummary,
  Role,
} from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';

const USER_ID = '01950000-0000-7000-8000-000000000001';
const TRIP_ID = '01950000-0000-7000-8000-000000002001';
const STOP_ID = '01950000-0000-7000-8000-000000002101';
const ORDER_A = '01950000-0000-7000-8000-000000002201';
const ORDER_B = '01950000-0000-7000-8000-000000002202';
const ORDER_C = '01950000-0000-7000-8000-000000002203';
const EVENT_A = '01950000-0000-7000-8000-000000002301';
const EVENT_B = '01950000-0000-7000-8000-000000002302';
const SIGNATURE_A = '01950000-0000-7000-8000-000000002401';
const SIGNATURE_B = '01950000-0000-7000-8000-000000002402';
const ISO = '2026-12-25T17:36:00.000Z';
let fetchedUrls: string[] = [];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function roleUser(role: Role) {
  return {
    id: USER_ID,
    username: role === 'supervisor' ? 'm.lopez' : 'u.prueba',
    fullName: 'Usuario de Prueba',
    role,
    mustChangePassword: false,
  };
}

function makeSummary(): EvidenceTripSummary {
  return {
    tripId: TRIP_ID,
    tripNumber: 42,
    operationalDate: '2026-12-25',
    status: 'en_curso',
    unit: { id: '01950000-0000-7000-8000-000000003001', code: 'U-01', plate: 'JHM-2481-A' },
    plannedDepartureAt: ISO,
    plannedReturnAt: null,
    startedAt: ISO,
    closedAt: null,
    verdict: null,
    deliveryStopCount: 1,
    deliveryOrderCount: 3,
    ordersWithEvidenceCount: 2,
    channels: ['campo'],
  };
}

function makeEvent(
  id: string,
  orderId: string,
  signatureId: string,
  overrides: Partial<DeliveryEventEvidence> = {},
): DeliveryEventEvidence {
  return {
    id,
    orderId,
    tripId: TRIP_ID,
    tripStopId: STOP_ID,
    occurredAt: '2026-12-25T16:38:00.000Z',
    deviceOccurredAt: '2026-12-25T16:08:00.000Z',
    clockOffsetMs: 1_800_000,
    receivedAt: '2026-12-25T17:36:00.000Z',
    channel: 'campo',
    evidenceType: 'firma',
    recipientName: 'Ana Torres',
    recipientRole: 'Encargada de obra',
    recipientNote: null,
    missingItemsNote: 'Faltó 1 bulto de cemento',
    counterObservation: null,
    operator: { id: '01950000-0000-7000-8000-000000003002', fullName: 'Luis Ramírez' },
    recordedByUser: null,
    recordedByMobileDevice: {
      id: '01950000-0000-7000-8000-000000003003',
      alias: 'Teléfono Campo 01',
    },
    evidence: {
      type: 'firma',
      signatureId,
      capturedAt: '2026-12-25T16:37:00.000Z',
      deviceCapturedAt: '2026-12-25T16:07:00.000Z',
      clockOffsetMs: 1_800_000,
      imageUrl: `/api/v1/deliveries/signatures/${signatureId}/image`,
      viewBoxWidth: 1000,
      viewBoxHeight: 400,
      pointCount: 3,
    },
    ...overrides,
  };
}

function makeDetail(): EvidenceTripDetail {
  return {
    trip: makeSummary(),
    verdict: null,
    crew: {
      unit: { id: '01950000-0000-7000-8000-000000003001', code: 'U-01', plate: 'JHM-2481-A' },
      operator: {
        id: '01950000-0000-7000-8000-000000003002',
        fullName: 'Luis Ramírez',
        isActive: true,
      },
      assistants: [],
    },
    crewHistory: [],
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
            event: makeEvent(EVENT_A, ORDER_A, SIGNATURE_A),
          },
          {
            orderId: ORDER_B,
            erpFolio: 'ERP-10483',
            orderStatus: 'capturado',
            event: makeEvent(EVENT_B, ORDER_B, SIGNATURE_B, {
              recipientName: 'Beatriz Núñez',
              recipientRole: null,
              missingItemsNote: null,
            }),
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

function installFetch(role: Role, options: { forbidden?: boolean; noEvents?: boolean } = {}) {
  const summary = makeSummary();
  const list: EvidenceTripListResponse = {
    items: options.noEvents
      ? [{ ...summary, ordersWithEvidenceCount: 0, channels: [] }]
      : [summary],
    counts: { total: 1 },
    nextCursor: null,
    serverTime: ISO,
  };
  const detail = makeDetail();
  if (options.noEvents) {
    detail.stops[0]!.orders = detail.stops[0]!.orders.map((order) => ({
      ...order,
      event: null,
    }));
  }
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    fetchedUrls.push(url);
    if (url.endsWith('/auth/me')) {
      return jsonResponse({
        user: roleUser(role),
        companyConfigured: true,
        distributionCenter: { lat: 21.1, lng: -101.6 },
      });
    }
    if (url.includes('/deliveries/evidence/trips/') && url.includes(TRIP_ID)) {
      if (options.forbidden) {
        return jsonResponse({ code: 'FORBIDDEN', message: 'Sin permiso.' }, 403);
      }
      return jsonResponse(detail);
    }
    if (url.includes('/deliveries/evidence/trips')) {
      if (options.forbidden) {
        return jsonResponse({ code: 'FORBIDDEN', message: 'Sin permiso.' }, 403);
      }
      return jsonResponse(list);
    }
    if (url.includes('/deliveries/signatures/') && url.endsWith('/image')) {
      return new Response(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 400"><path d="M 10 20 L 30 40"/></svg>`,
        { status: 200, headers: { 'Content-Type': 'image/svg+xml' } },
      );
    }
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

describe('Entregas · Evidencia de campo (E03-S2 web)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    fetchedUrls = [];
  });

  it('shows the read-only evidence table and field event detail for supervisor', async () => {
    installFetch('supervisor');
    const user = userEvent.setup();
    renderAt('/entregas');
    await screen.findByText('Evidencia de entrega');
    await screen.findByText('V-42');
    expect(screen.getByRole('button', { name: 'V-42' })).toBeInTheDocument();
    expect(screen.getByText('2 de 3')).toBeInTheDocument();
    expect(screen.getAllByText('campo').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /editar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /borrar/i })).not.toBeInTheDocument();

    await user.click(screen.getByTestId(`evidence-trip-row-${TRIP_ID}`));
    await waitFor(() => {
      expect(screen.getAllByTestId('evidence-card')).toHaveLength(2);
    });
    expect(screen.getAllByText('campo').length).toBeGreaterThan(0);
    expect(screen.getAllByText('firma').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Luis Ramírez').length).toBeGreaterThan(0);
    expect(screen.getByText('Ana Torres')).toBeInTheDocument();
    expect(screen.getByText('Encargada de obra')).toBeInTheDocument();
    expect(screen.getByText('Faltó 1 bulto de cemento')).toBeInTheDocument();
    expect(screen.getByText('Sin nota de faltantes')).toBeInTheDocument();
    expect(screen.getByText('Sin evento de entrega.')).toBeInTheDocument();
    expect(
      screen.getByText(/No todos los pedidos tienen evento/),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.getByAltText('Firma de quien recibe de ERP-10482'),
      ).toBeInTheDocument();
    });
    expect(screen.getAllByText('Ver más grande').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Evidencia de solo lectura/).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Capturar en mostrador' })).toBeInTheDocument();
    expect(screen.queryByText('Corregir tripulación')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /editar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /borrar/i })).not.toBeInTheDocument();
  });

  it('shows the same evidence read-only for dueño with no write actions', async () => {
    installFetch('dueno');
    renderAt('/entregas');
    await screen.findByText('Evidencia de entrega');
    expect(screen.getAllByText('solo lectura').length).toBeGreaterThan(0);
    await screen.findByText('V-42');
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryByText('Capturar en mostrador')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /editar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /borrar/i })).not.toBeInTheDocument();
  });

  it('sends selected filters to the evidence API and clears them', async () => {
    installFetch('supervisor');
    const user = userEvent.setup();
    renderAt('/entregas');
    await screen.findByText('V-42');
    fetchedUrls = [];
    await user.selectOptions(screen.getByLabelText('Canal'), 'campo');
    await user.selectOptions(screen.getByLabelText('Estado'), 'cerrado');
    await user.type(screen.getByLabelText('Buscar'), 'ERP-10482');
    await user.click(screen.getByRole('button', { name: 'Aplicar filtros' }));
    await waitFor(() => {
      const filtered = fetchedUrls.find((url) => url.includes('/deliveries/evidence/trips?'));
      expect(filtered).toBeTruthy();
      const params = new URL(filtered!, 'http://localhost').searchParams;
      expect(params.get('channel')).toBe('campo');
      expect(params.get('status')).toBe('cerrado');
      expect(params.get('search')).toBe('ERP-10482');
    });
    fetchedUrls = [];
    await user.click(screen.getByRole('button', { name: 'Limpiar filtros' }));
    await waitFor(() => {
      const filtered = fetchedUrls.find((url) => url.includes('/deliveries/evidence/trips?'));
      expect(filtered).toBeTruthy();
      const params = new URL(filtered!, 'http://localhost').searchParams;
      expect(params.get('channel')).toBeNull();
      expect(params.get('status')).toBeNull();
      expect(params.get('search')).toBeNull();
    });
  });

  it('shows Sin evento de entrega when trips have no synced events and Sin permiso on 403', async () => {
    installFetch('supervisor', { noEvents: true });
    const view = renderAt('/entregas');
    await screen.findByText('V-42');
    expect(screen.getByText('Sin eventos sincronizados')).toBeInTheDocument();
    view.unmount();

    installFetch('supervisor', { forbidden: true });
    renderAt('/entregas');
    await screen.findByText('Sin permiso');
    expect(screen.getByText(/Tu rol no tiene acceso/)).toBeInTheDocument();
  });

  it('redirects vendedor and administrador away from /entregas', async () => {
    installFetch('vendedor');
    const vendor = renderAt('/entregas');
    await waitFor(() => {
      expect(screen.queryByText('Evidencia de entrega')).not.toBeInTheDocument();
    });
    vendor.unmount();

    installFetch('administrador');
    renderAt('/entregas');
    await waitFor(() => {
      expect(screen.queryByText('Evidencia de entrega')).not.toBeInTheDocument();
    });
  });
});
