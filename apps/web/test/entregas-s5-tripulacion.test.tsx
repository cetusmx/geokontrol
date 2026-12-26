import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type {
  DeliveryEventEvidence,
  DispatchCatalogs,
  EvidenceTripDetail,
  EvidenceTripListResponse,
  EvidenceTripSummary,
  Role,
} from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';

const USER_ID = '01950000-0000-7000-8000-000000000001';
const TRIP_ID = '01950000-0000-7000-8000-000000006001';
const STOP_ID = '01950000-0000-7000-8000-000000006101';
const ORDER_ID = '01950000-0000-7000-8000-000000006201';
const EVENT_ID = '01950000-0000-7000-8000-000000006301';
const SIGNATURE_ID = '01950000-0000-7000-8000-000000006401';
const UNIT_ID = '01950000-0000-7000-8000-000000007001';
const OPERATOR_LUIS = '01950000-0000-7000-8000-000000007101';
const OPERATOR_CARLOS = '01950000-0000-7000-8000-000000007102';
const ASSISTANT_JUAN = '01950000-0000-7000-8000-000000007201';
const ASSISTANT_ANA = '01950000-0000-7000-8000-000000007202';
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
    fullName: role === 'supervisor' ? 'María López' : 'Usuario de Prueba',
    role,
    mustChangePassword: false,
  };
}

function makeSummary(overrides: Partial<EvidenceTripSummary> = {}): EvidenceTripSummary {
  return {
    tripId: TRIP_ID,
    tripNumber: 42,
    operationalDate: '2026-12-25',
    status: 'cerrado',
    unit: { id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A' },
    plannedDepartureAt: ISO,
    plannedReturnAt: null,
    startedAt: ISO,
    closedAt: ISO,
    verdict: null,
    deliveryStopCount: 1,
    deliveryOrderCount: 1,
    ordersWithEvidenceCount: 1,
    channels: ['campo'],
    ...overrides,
  };
}

function makeEvent(operator = { id: OPERATOR_LUIS, fullName: 'Luis Ramírez' }): DeliveryEventEvidence {
  return {
    id: EVENT_ID,
    orderId: ORDER_ID,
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
    operator,
    recordedByUser: null,
    recordedByMobileDevice: {
      id: '01950000-0000-7000-8000-000000008001',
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

function makeDetail(overrides: Partial<EvidenceTripDetail> = {}): EvidenceTripDetail {
  return {
    trip: makeSummary(),
    verdict: null,
    crew: {
      unit: { id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A' },
      operator: { id: OPERATOR_LUIS, fullName: 'Luis Ramírez', isActive: true },
      assistants: [
        {
          assistantId: ASSISTANT_JUAN,
          fullName: 'Juan Pérez',
          position: 1,
          isActive: true,
        },
      ],
    },
    crewHistory: [],
    eligibility: {
      canCaptureCounter: true,
      counterBlockReason: null,
      canCorrectCrew: true,
      crewBlockReason: null,
    },
    stops: [
      {
        tripStopId: STOP_ID,
        sequence: 1,
        label: 'Ferretería del Norte',
        orders: [
          {
            orderId: ORDER_ID,
            erpFolio: 'ERP-10482',
            orderStatus: 'asignado',
            event: makeEvent(),
          },
        ],
      },
    ],
    ...overrides,
  };
}

function correctedDetail(): EvidenceTripDetail {
  const base = makeDetail();
  return {
    ...base,
    crew: {
      ...base.crew,
      operator: { id: OPERATOR_CARLOS, fullName: 'Carlos Díaz', isActive: true },
      assistants: [
        {
          assistantId: ASSISTANT_ANA,
          fullName: 'Ana Ruiz',
          position: 1,
          isActive: true,
        },
      ],
    },
    crewHistory: [
      {
        id: '01950000-0000-7000-8000-000000009001',
        correctedAt: '2026-12-25T18:10:00.000Z',
        author: { id: USER_ID, fullName: 'María López' },
        previous: {
          operatorId: OPERATOR_LUIS,
          operatorFullName: 'Luis Ramírez',
          assistantIds: [ASSISTANT_JUAN],
          assistantNames: ['Juan Pérez'],
        },
        next: {
          operatorId: OPERATOR_CARLOS,
          operatorFullName: 'Carlos Díaz',
          assistantIds: [ASSISTANT_ANA],
          assistantNames: ['Ana Ruiz'],
        },
        reason: 'El operador real fue Carlos',
      },
    ],
    stops: [
      {
        ...base.stops[0]!,
        orders: [
          {
            ...base.stops[0]!.orders[0]!,
            event: makeEvent({ id: OPERATOR_CARLOS, fullName: 'Carlos Díaz' }),
          },
        ],
      },
    ],
  };
}

const CATALOGS: DispatchCatalogs = {
  units: [{ id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true }],
  operators: [
    { id: OPERATOR_LUIS, fullName: 'Luis Ramírez', phone: null, isActive: true },
    { id: OPERATOR_CARLOS, fullName: 'Carlos Díaz', phone: null, isActive: true },
  ],
  assistants: [
    { id: ASSISTANT_JUAN, fullName: 'Juan Pérez', isActive: true },
    { id: ASSISTANT_ANA, fullName: 'Ana Ruiz', isActive: true },
  ],
  fuelStations: [],
  warehouses: [],
  settings: { stopServiceMinutes: 15, dispatchReservationMinutes: 30 },
};

interface FetchOptions {
  role?: Role;
  detailState?: () => EvidenceTripDetail;
  patchResponses?: Array<Response | 'ok'>;
  listForbidden?: boolean;
  catalogsErrorFirst?: boolean;
  catalogsDeferred?: Promise<void>;
  detailForbidden?: boolean;
  detailReloadFailure?: boolean;
}

function installFetch(options: FetchOptions = {}) {
  const role = options.role ?? 'supervisor';
  let intended = options.detailState ?? (() => makeDetail());
  let patchIndex = 0;
  let catalogsCalls = 0;
  let detailReloadFails = false;
  const patchBodies: unknown[] = [];
  const fetchSpy = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (input, init) => {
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
        return jsonResponse({ items: [] });
      }
      if (url.includes('/dispatch/catalogs')) {
        catalogsCalls += 1;
        if (options.catalogsDeferred) await options.catalogsDeferred;
        if (options.catalogsErrorFirst && catalogsCalls === 1) {
          return jsonResponse({ code: 'INTERNAL_ERROR', message: 'Fallo de catálogo' }, 500);
        }
        return jsonResponse(CATALOGS);
      }
      if (url.includes('/deliveries/evidence/trips/')) {
        if (options.detailForbidden) {
          return jsonResponse({ code: 'FORBIDDEN', message: 'Sin permiso.' }, 403);
        }
        if (detailReloadFails) {
          return jsonResponse(
            { code: 'INTERNAL_ERROR', message: 'No se pudo recargar la evidencia' },
            500,
          );
        }
        return jsonResponse(intended());
      }
      if (url.includes('/deliveries/evidence/trips')) {
        if (options.listForbidden) {
          return jsonResponse({ code: 'FORBIDDEN', message: 'Sin permiso.' }, 403);
        }
        const list: EvidenceTripListResponse = {
          items: [makeSummary()],
          counts: { total: 1 },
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
      if (method === 'PATCH' && url.endsWith(`/dispatch/trips/${TRIP_ID}/crew`)) {
        patchBodies.push(init?.body ? JSON.parse(String(init.body)) : null);
        const next = options.patchResponses?.[patchIndex];
        patchIndex += 1;
        if (next instanceof Response) return next;
        if (options.detailReloadFailure) {
          detailReloadFails = true;
          intended = () => correctedDetail();
        } else {
          intended = () => correctedDetail();
        }
        return jsonResponse({ ok: true }, 200);
      }
      return jsonResponse({}, 404);
    });
  return {
    fetchSpy,
    patchBodies,
    setDetail: (next: EvidenceTripDetail) => {
      intended = () => next;
    },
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

async function openTrip() {
  await screen.findByText('V-42');
  const user = userEvent.setup();
  await user.click(screen.getByTestId(`evidence-trip-row-${TRIP_ID}`));
  await waitFor(() => {
    expect(screen.getByTestId('trip-evidence-detail')).toBeInTheDocument();
  });
  return user;
}

describe('Entregas S5 - corrección de tripulación', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('lets the supervisor correct a closed unfrozen trip with locked unit, reason and updated history/evidence', async () => {
    const patchBody = {
      message: 'ok',
    };
    void patchBody;
    const mock = installFetch();
    renderAt('/entregas');
    const user = await openTrip();

    expect(screen.getByRole('button', { name: 'Corregir tripulación' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Corregir tripulación' }));
    const form = await screen.findByTestId('crew-correction-form');
    expect(within(form).getByText(/La unidad no cambia: solo se corrige la persona \(INV-19\)/)).toBeInTheDocument();
    expect(within(form).getByText('U-01 · JHM-2481-A')).toBeInTheDocument();
    expect(within(form).getByText(/La evidencia de entrega no se reescribe/)).toBeInTheDocument();
    expect(within(form).getByLabelText('Operador *')).toHaveValue(OPERATOR_LUIS);
    expect(within(form).getByRole('checkbox', { name: /Juan Pérez/ })).toBeChecked();
    expect(within(form).getByRole('checkbox', { name: 'Ana Ruiz' })).not.toBeChecked();

    await user.selectOptions(within(form).getByLabelText('Operador *'), OPERATOR_CARLOS);
    await user.click(within(form).getByRole('checkbox', { name: /Juan Pérez/ }));
    await user.click(within(form).getByRole('checkbox', { name: 'Ana Ruiz' }));
    await user.type(
      within(form).getByLabelText('Motivo (opcional)'),
      'El operador real fue Carlos',
    );
    await user.click(within(form).getByRole('button', { name: 'Guardar corrección' }));

    await waitFor(() => {
      expect(mock.patchBodies).toHaveLength(1);
    });
    expect(mock.patchBodies[0]).toEqual({
      operatorId: OPERATOR_CARLOS,
      assistantIds: [ASSISTANT_ANA],
      unitId: UNIT_ID,
      reason: 'El operador real fue Carlos',
    });

    await waitFor(() => {
      expect(
        screen.getByText(/Corrección registrada por m.lopez.*Operador: Luis Ramírez → Carlos Díaz/),
      ).toBeInTheDocument();
    });
    expect(screen.queryByTestId('crew-correction-form')).not.toBeInTheDocument();
    expect(screen.getByText(/Operador: Carlos Díaz/)).toBeInTheDocument();
    const history = screen.getByTestId('crew-history-list');
    expect(within(history).getByText(/Corrección · María López/)).toBeInTheDocument();
    expect(
      within(history).getByText(
        /Antes: Operador Luis Ramírez · Ayudantes: Juan Pérez/,
      ),
    ).toBeInTheDocument();
    expect(
      within(history).getByText(
        /Después: Operador Carlos Díaz · Ayudantes: Ana Ruiz/,
      ),
    ).toBeInTheDocument();
    expect(within(history).getByText(/Motivo: El operador real fue Carlos/)).toBeInTheDocument();
    // La evidencia queda intacta y el operador mostrado es el vigente.
    expect(screen.getByText('Faltó 1 bulto')).toBeInTheDocument();
    expect(screen.getByText('Carlos Díaz')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /editar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /borrar/i })).not.toBeInTheDocument();
  });

  it('maps conflict/validation errors in danger strips keeping form values', async () => {
    const mock = installFetch({
      patchResponses: [
        jsonResponse(
          { code: 'TRIP_VERDICT_FROZEN', message: 'Congelado' },
          409,
        ),
        jsonResponse(
          { code: 'TRIP_NOT_EDITABLE_IN_STATUS', message: 'Cancelado' },
          409,
        ),
        jsonResponse(
          { code: 'TRIP_UNIT_IMMUTABLE', message: 'Unidad inmutable' },
          409,
        ),
        jsonResponse(
          { code: 'TRIP_CREW_NO_CHANGE', message: 'Sin cambio' },
          409,
        ),
        jsonResponse(
          { code: 'VALIDATION_ERROR', message: 'Motivo inválido' },
          400,
        ),
      ],
    });
    renderAt('/entregas');
    const user = await openTrip();
    await user.click(screen.getByRole('button', { name: 'Corregir tripulación' }));
    const form = await screen.findByTestId('crew-correction-form');
    await user.selectOptions(within(form).getByLabelText('Operador *'), OPERATOR_CARLOS);
    await user.type(within(form).getByLabelText('Motivo (opcional)'), 'Motivo conservado');

    const expected = [
      'El veredicto ya está congelado; la corrección de tripulación no está disponible.',
      'Un viaje cancelado no admite corrección de tripulación.',
      'La unidad no cambia: solo se corrige la persona (INV-19).',
      'La tripulación no cambió; no hay nada que corregir.',
      'No se guardó la corrección: Motivo inválido.',
    ];
    for (const message of expected) {
      await user.click(within(form).getByRole('button', { name: 'Guardar corrección' }));
      await waitFor(() => {
        expect(within(form).getByRole('alert')).toHaveTextContent(message);
      });
      expect(within(form).getByLabelText('Operador *')).toHaveValue(OPERATOR_CARLOS);
      expect(within(form).getByLabelText('Motivo (opcional)')).toHaveValue('Motivo conservado');
    }
    expect(mock.patchBodies).toHaveLength(5);
  });

  it('requires an operator before saving and handles catalogs loading/error with Retry', async () => {
    let releaseCatalogs!: () => void;
    const catalogsDeferred = new Promise<void>((resolve) => {
      releaseCatalogs = resolve;
    });
    const mock = installFetch({ catalogsDeferred });
    renderAt('/entregas');
    const user = await openTrip();
    await user.click(screen.getByRole('button', { name: 'Corregir tripulación' }));
    const form = await screen.findByTestId('crew-correction-form');
    expect(within(form).getByText('Cargando catálogo de tripulación…')).toBeInTheDocument();
    releaseCatalogs();
    await waitFor(() => {
      expect(within(form).getByRole('checkbox', { name: 'Ana Ruiz' })).toBeInTheDocument();
    });
    await user.selectOptions(within(form).getByLabelText('Operador *'), '');
    await user.click(within(form).getByRole('button', { name: 'Guardar corrección' }));
    expect(within(form).getByText('Selecciona el operador.')).toBeInTheDocument();
    expect(mock.patchBodies).toHaveLength(0);
  });

  it('shows catalogs error with Reintentar and recovers', async () => {
    installFetch({ catalogsErrorFirst: true });
    renderAt('/entregas');
    const user = await openTrip();
    await user.click(screen.getByRole('button', { name: 'Corregir tripulación' }));
    const form = await screen.findByTestId('crew-correction-form');
    expect(
      await within(form).findByText(/Fallo de catálogo|No se pudo cargar el catálogo de tripulación/),
    ).toBeInTheDocument();
    await user.click(within(form).getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => {
      expect(within(form).getByRole('checkbox', { name: 'Ana Ruiz' })).toBeInTheDocument();
    });
  });

  it('offers no form for frozen/cancelled trips or owner and shows owner history in read-only mode', async () => {
    const frozen = makeDetail({
      trip: makeSummary({
        status: 'cerrado',
        verdict: { verdict: 'completo', frozenAt: ISO, evaluatedAt: ISO, frozen: true },
      }),
      verdict: { verdict: 'completo', frozenAt: ISO, evaluatedAt: ISO, frozen: true },
      eligibility: {
        canCaptureCounter: false,
        counterBlockReason: 'veredicto_congelado',
        canCorrectCrew: false,
        crewBlockReason: 'veredicto_congelado',
      },
    });
    installFetch({ detailState: () => frozen });
    let view = renderAt('/entregas');
    let user = await openTrip();
    expect(screen.queryByRole('button', { name: 'Corregir tripulación' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('crew-correction-form')).not.toBeInTheDocument();
    view.unmount();
    vi.restoreAllMocks();

    const cancelled = makeDetail({
      trip: makeSummary({ status: 'cancelado' }),
      eligibility: {
        canCaptureCounter: false,
        counterBlockReason: 'cancelado',
        canCorrectCrew: false,
        crewBlockReason: 'cancelado',
      },
    });
    installFetch({ detailState: () => cancelled });
    view = renderAt('/entregas');
    user = await openTrip();
    expect(screen.queryByRole('button', { name: 'Corregir tripulación' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('crew-correction-form')).not.toBeInTheDocument();
    view.unmount();
    vi.restoreAllMocks();

    // Dueño: ve tripulación e historial en solo lectura, sin formulario.
    installFetch({ role: 'dueno', detailState: () => correctedDetail() });
    renderAt('/entregas');
    await openTrip();
    expect(screen.queryByRole('button', { name: 'Corregir tripulación' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('crew-correction-form')).not.toBeInTheDocument();
    expect(screen.getByTestId('crew-history-list')).toBeInTheDocument();
    expect(screen.getByText(/Corrección · María López/)).toBeInTheDocument();
    expect(screen.getByText(/Motivo: El operador real fue Carlos/)).toBeInTheDocument();
  });

  it('shows a danger strip instead of false success when evidence reload fails after PATCH', async () => {
    installFetch({ detailReloadFailure: true });
    renderAt('/entregas');
    const user = await openTrip();
    await user.click(screen.getByRole('button', { name: 'Corregir tripulación' }));
    const form = await screen.findByTestId('crew-correction-form');
    await user.selectOptions(within(form).getByLabelText('Operador *'), OPERATOR_CARLOS);
    await user.click(within(form).getByRole('button', { name: 'Guardar corrección' }));
    await waitFor(() => {
      expect(
        screen.getByText(/Corrección guardada, pero no se pudo recargar la evidencia/),
      ).toBeInTheDocument();
    });
    expect(screen.queryByText(/Corrección registrada por/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('crew-correction-form')).not.toBeInTheDocument();
  });

  it('shows Sin permiso when evidence API rejects with 403', async () => {
    installFetch({ role: 'supervisor', listForbidden: true });
    renderAt('/entregas');
    expect(await screen.findByText('Sin permiso')).toBeInTheDocument();
    expect(
      screen.getByText('Tu rol no tiene acceso a la evidencia de entrega.'),
    ).toBeInTheDocument();
  });
});
