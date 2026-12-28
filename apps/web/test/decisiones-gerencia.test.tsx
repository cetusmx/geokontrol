import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import type {
  DecisionDetail,
  DecisionListResponse,
  DecisionSummary,
  QuarterlyDecisionsResponse,
  Role,
} from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';

const USER_ID = '01950000-0000-7000-8000-000000000001';
const UNIT_ID = '01950000-0000-7000-8000-000000000101';
const REPORT_ID = '01950000-0000-7000-8000-000000009001';
const DECISION_ID = '01950000-0000-7000-8000-000000010001';
const DRAFT_ID = '01950000-0000-7000-8000-000000010002';
const CITED_ID = '01950000-0000-7000-8000-000000010003';
const CREATED_ID = '01950000-0000-7000-8000-000000010004';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function roleUser(role: Role) {
  return {
    id: USER_ID,
    username: `u.${role}`,
    fullName: role === 'supervisor' ? 'Supervisora López' : 'Dueño General',
    role,
    mustChangePassword: false,
  };
}

function measurement(period: string, displayValue: string, overrides: Record<string, unknown> = {}) {
  return {
    period,
    status: 'comparable' as const,
    metric: 'consumo' as const,
    canonicalValue: '7.8500',
    canonicalUnit: 'L/100km',
    displayValue,
    displayUnit: 'km/L',
    reason: null,
    reasonDetail: null,
    context: null,
    reportId: REPORT_ID,
    recordedAt: '2026-12-01T06:05:00.000Z',
    ...overrides,
  };
}

function summary(overrides: Partial<DecisionSummary> = {}): DecisionSummary {
  return {
    id: DECISION_ID,
    title: 'Ajustar presión de llantas en U-01',
    metric: { key: 'consumo', label: 'Consumo de combustible' },
    scope: 'unidad',
    unit: { id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
    effectPeriod: '2026-11',
    state: 'medido',
    before: {
      ...measurement('2026-10', '12.5000'),
      conserved: true,
    },
    after: {
      ...measurement('2026-11', '12.7389'),
      filledAt: '2026-12-01T06:05:00.000Z',
    },
    effect: {
      state: 'medido',
      delta: '-0.1500',
      deltaUnit: 'L/100km',
      deltaPct: '-1.88',
      direction: 'mejora',
      reason: null,
      reasonDetail: null,
      measuredAt: '2026-12-01T06:05:00.000Z',
    },
    nextPeriod: {
      period: '2026-12',
      status: 'comparable',
      value: measurement('2026-12', '12.5786'),
      delta: '-0.0500',
      deltaUnit: 'L/100km',
      result: 'sostiene',
      reason: null,
      reasonDetail: null,
      evaluatedAt: '2027-01-01T06:05:00.000Z',
    },
    citesDecisionId: null,
    citedBy: [],
    createdBy: { id: USER_ID, name: 'Dueño General' },
    createdAt: '2026-10-27T16:40:00.000Z',
    updatedBy: { id: USER_ID, name: 'Dueño General' },
    updatedAt: '2026-12-01T06:05:00.000Z',
    publishedBy: { id: USER_ID, name: 'Dueño General' },
    publishedAt: '2026-10-27T16:42:00.000Z',
    ...overrides,
  };
}

function detail(overrides: Partial<DecisionDetail> = {}): DecisionDetail {
  const base = summary();
  return {
    ...base,
    citedDecision: null,
    audit: [
      {
        id: '01950000-0000-7000-8000-000000020001',
        decisionId: base.id,
        action: 'creada',
        actorId: USER_ID,
        actorName: 'Dueño General',
        occurredAt: '2026-10-27T16:40:00.000Z',
        scopeSnapshot: {},
        detail: {},
        summary: 'Creada como borrador',
      },
      {
        id: '01950000-0000-7000-8000-000000020002',
        decisionId: base.id,
        action: 'publicada',
        actorId: USER_ID,
        actorName: 'Dueño General',
        occurredAt: '2026-10-27T16:42:00.000Z',
        scopeSnapshot: {},
        detail: {},
        summary: 'Publicada',
      },
    ],
    ...overrides,
  };
}

function draftDetail(overrides: Partial<DecisionDetail> = {}): DecisionDetail {
  const base = detail({
    id: DRAFT_ID,
    title: 'Borrador editable',
    state: 'borrador',
    after: {
      ...measurement('2026-11', '12.7389', {
        status: 'pendiente_cierre',
        canonicalValue: null,
        displayValue: null,
        reportId: null,
        recordedAt: null,
      }),
      filledAt: null,
    },
    effect: {
      state: 'pendiente',
      delta: null,
      deltaUnit: null,
      deltaPct: null,
      direction: null,
      reason: null,
      reasonDetail: null,
      measuredAt: null,
    },
    nextPeriod: {
      period: '2026-12',
      status: 'pendiente_cierre',
      value: measurement('2026-12', '12.5786', {
        status: 'pendiente_cierre',
        canonicalValue: null,
        displayValue: null,
        reportId: null,
        recordedAt: null,
      }),
      delta: null,
      deltaUnit: null,
      result: 'pendiente',
      reason: null,
      reasonDetail: null,
      evaluatedAt: null,
    },
    updatedBy: null,
    updatedAt: '2026-10-27T16:40:00.000Z',
    publishedBy: null,
    publishedAt: null,
    audit: [
      {
        id: '01950000-0000-7000-8000-000000020001',
        decisionId: DRAFT_ID,
        action: 'creada',
        actorId: USER_ID,
        actorName: 'Dueño General',
        occurredAt: '2026-10-27T16:40:00.000Z',
        scopeSnapshot: {},
        detail: {},
        summary: 'Creada como borrador',
      },
    ],
    ...overrides,
  });
  return base;
}

function listResponse(overrides: Partial<DecisionListResponse> = {}): DecisionListResponse {
  const items = overrides.items ?? [
    summary(),
    summary({
      id: DRAFT_ID,
      title: 'Borrador editable',
      state: 'borrador',
      publishedBy: null,
      publishedAt: null,
      after: {
        ...measurement('2026-11', '12.7389', {
          status: 'pendiente_cierre',
          canonicalValue: null,
          displayValue: null,
          reportId: null,
          recordedAt: null,
        }),
        filledAt: null,
      },
      effect: {
        state: 'pendiente',
        delta: null,
        deltaUnit: null,
        deltaPct: null,
        direction: null,
        reason: null,
        reasonDetail: null,
        measuredAt: null,
      },
      nextPeriod: {
        period: '2026-12',
        status: 'pendiente_cierre',
        value: measurement('2026-12', '12.5786', {
          status: 'pendiente_cierre',
          canonicalValue: null,
          displayValue: null,
          reportId: null,
          recordedAt: null,
        }),
        delta: null,
        deltaUnit: null,
        result: 'pendiente',
        reason: null,
        reasonDetail: null,
        evaluatedAt: null,
      },
    }),
  ];
  return {
    items,
    nextCursor: null,
    filters: {
      effectPeriod: '2026-11',
      unitId: null,
      metric: null,
      scope: null,
      state: null,
    },
    counts: {
      total: items.length,
      byState: {
        borrador: items.filter((i) => i.state === 'borrador').length,
        en_seguimiento: items.filter((i) => i.state === 'en_seguimiento').length,
        medido: items.filter((i) => i.state === 'medido').length,
        no_medible: items.filter((i) => i.state === 'no_medible').length,
      },
    },
    ...overrides,
  };
}

function quarterlyResponse(
  overrides: Partial<QuarterlyDecisionsResponse> = {},
): QuarterlyDecisionsResponse {
  const decisions = overrides.decisions ?? [
    summary(),
    summary({
      id: '01950000-0000-7000-8000-000000010005',
      title: 'Ruta alterna para flota',
      metric: { key: 'desvio_sostenido', label: 'Desvío geométrico sostenido' },
      scope: 'flota',
      unit: null,
      effectPeriod: '2026-10',
      state: 'en_seguimiento',
      before: {
        ...measurement('2026-09', '5.0', {
          metric: 'desvio_sostenido',
          canonicalValue: 5000,
          canonicalUnit: 'm',
          displayUnit: 'km',
        }),
        conserved: true,
      },
      after: {
        ...measurement('2026-10', '3.0', {
          metric: 'desvio_sostenido',
          status: 'pendiente_cierre',
          canonicalValue: null,
          canonicalUnit: 'm',
          displayValue: null,
          displayUnit: 'km',
        }),
        filledAt: null,
      },
      effect: {
        state: 'pendiente',
        delta: null,
        deltaUnit: null,
        deltaPct: null,
        direction: null,
        reason: null,
        reasonDetail: null,
        measuredAt: null,
      },
      nextPeriod: {
        period: '2026-11',
        status: 'pendiente_cierre',
        value: measurement('2026-11', '3.0', {
          metric: 'desvio_sostenido',
          canonicalValue: 3000,
          canonicalUnit: 'm',
          displayUnit: 'km',
        }),
        delta: null,
        deltaUnit: null,
        result: 'pendiente',
        reason: null,
        reasonDetail: null,
        evaluatedAt: null,
      },
    }),
  ];
  return {
    year: 2026,
    quarter: 4,
    period: '2026-Q4',
    grouping: 'periodo_efecto',
    summary: {
      publishedCount: decisions.length,
      measuredCount: decisions.filter((d) => d.state === 'medido').length,
      sustainedCount: decisions.filter((d) => d.nextPeriod.result === 'sostiene').length,
      inFollowUpCount: decisions.filter((d) => d.state === 'en_seguimiento').length,
      notMeasurableCount: decisions.filter((d) => d.state === 'no_medible').length,
    },
    decisions,
    filters: { year: 2026, quarter: 4 },
    ...overrides,
  };
}

interface MockOptions {
  role?: Role;
  list?: (url: URL) => Response;
  detail?: (id: string, url: URL) => Response;
  create?: (body: Record<string, unknown>) => Response;
  update?: (id: string, body: Record<string, unknown>) => Response;
  publish?: (id: string) => Response;
  quarterly?: (url: URL) => Response;
}

function mockApi(options: MockOptions = {}) {
  const calls: Array<{ url: string; method: string; body?: Record<string, unknown> }> = [];
  const role = options.role ?? 'dueno';
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const urlString = String(input);
    const url = new URL(urlString, 'http://localhost');
    const method = (init?.method ?? 'GET').toUpperCase();
    let body: Record<string, unknown> | undefined;
    if (init?.body && typeof init.body === 'string') {
      try {
        body = JSON.parse(init.body) as Record<string, unknown>;
      } catch {
        body = undefined;
      }
    }
    calls.push({ url: urlString, method, body });
    if (url.pathname.endsWith('/auth/me')) {
      return jsonResponse({
        user: roleUser(role),
        companyConfigured: true,
        distributionCenter: { lat: 21.1, lng: -101.6 },
      });
    }
    if (url.pathname.endsWith('/fuel/units')) {
      return jsonResponse({
        items: [
          { id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
          { id: '01950000-0000-7000-8000-000000000102', code: 'U-04', plate: 'JHM-1120-F', isActive: false },
        ],
      });
    }
    if (url.pathname.endsWith('/analysis/decisions/quarterly')) {
      if (options.quarterly) return options.quarterly(url);
      return jsonResponse(quarterlyResponse());
    }
    if (url.pathname.endsWith('/analysis/decisions') && method === 'GET') {
      if (options.list) return options.list(url);
      return jsonResponse(listResponse());
    }
    if (url.pathname.endsWith('/analysis/decisions') && method === 'POST') {
      if (options.create) return options.create(body ?? {});
      const created = draftDetail({
        id: CREATED_ID,
        title: String(body?.title ?? 'Nueva decisión'),
        effectPeriod: String(body?.effectPeriod ?? '2026-11'),
        scope: body?.scope === 'flota' ? 'flota' : 'unidad',
        unit: body?.scope === 'flota' ? null : summary().unit,
        citesDecisionId:
          typeof body?.citesDecisionId === 'string' ? (body.citesDecisionId as string) : null,
      });
      return jsonResponse(created, 201);
    }
    const publishMatch = /\/analysis\/decisions\/([^/]+)\/publish$/.exec(url.pathname);
    if (publishMatch && method === 'POST') {
      const id = publishMatch[1]!;
      if (options.publish) return options.publish(id);
      return jsonResponse(
        detail({
          id,
          title: 'Decisión publicada',
          publishedBy: { id: USER_ID, name: 'Dueño General' },
          publishedAt: '2026-12-27T10:42:00.000Z',
        }),
      );
    }
    const decisionMatch = /\/analysis\/decisions\/([^/]+)$/.exec(url.pathname);
    if (decisionMatch && method === 'GET') {
      const id = decisionMatch[1]!;
      if (options.detail) return options.detail(id, url);
      if (id === DRAFT_ID) return jsonResponse(draftDetail());
      if (id === CITED_ID) {
        return jsonResponse(
          detail({
            id: CITED_ID,
            title: 'Decisión a corregir',
            citedDecision: null,
          }),
        );
      }
      if (id === DECISION_ID) return jsonResponse(detail());
      return jsonResponse(detail({ id, title: 'Decisión recibida' }));
    }
    if (decisionMatch && method === 'PATCH') {
      const id = decisionMatch[1]!;
      if (options.update) return options.update(id, body ?? {});
      return jsonResponse(
        draftDetail({
          id,
          title: String(body?.title ?? 'Borrador editable'),
          effectPeriod: String(body?.effectPeriod ?? '2026-11'),
        }),
      );
    }
    if (url.pathname.endsWith('/auth/logout')) return jsonResponse({});
    return jsonResponse({}, 404);
  });
  return calls;
}

function renderAt(path: string, options: MockOptions = {}) {
  const calls = mockApi(options);
  const router = createMemoryRouter([{ path: '*', element: <AppRoutes /> }], {
    initialEntries: [path],
  });
  render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
  return { calls, router };
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('E06-S4 decisiones de gerencia web', () => {
  it('rechaza vendedor y administrador redirigiendo en /decisiones y /trimestral', async () => {
    const vendor = renderAt('/analisis/comparacion-historica/decisiones', { role: 'vendedor' });
    await waitFor(() => {
      expect(vendor.router.state.location.pathname).toBe('/mostrador');
    });
    cleanup();
    const admin = renderAt('/analisis/comparacion-historica/trimestral', { role: 'administrador' });
    await waitFor(() => {
      expect(admin.router.state.location.pathname).toBe('/admin/cuentas');
    });
    expect(screen.queryByText(/Decisiones de gerencia/)).not.toBeInTheDocument();
  });

  it('lista decisiones, aplica filtros y muestra solo lectura al supervisor', async () => {
    const supervisor = renderAt('/analisis/comparacion-historica/decisiones', {
      role: 'supervisor',
    });
    expect(await screen.findByTestId('decisions-table')).toBeInTheDocument();
    expect(screen.getAllByText('Ajustar presión de llantas en U-01').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Consumo de combustible').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/publicada/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText('medido').length).toBeGreaterThan(0);
    expect(screen.getAllByText('borrador').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: '＋ Nueva decisión' })).not.toBeInTheDocument();
    expect(screen.getAllByText('solo lectura').length).toBeGreaterThan(0);
    cleanup();

    renderAt('/analisis/comparacion-historica/decisiones?accion=nueva', {
      role: 'supervisor',
    });
    expect(await screen.findByTestId('decisions-table')).toBeInTheDocument();
    expect(screen.queryByTestId('decision-form')).not.toBeInTheDocument();
    cleanup();

    const filteredOwner = renderAt('/analisis/comparacion-historica/decisiones', {
      role: 'dueno',
    });
    expect(await screen.findByTestId('decisions-table')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '＋ Nueva decisión' })).toBeInTheDocument();
    const user = userEvent.setup();
    const periodInput = screen.getByLabelText('Periodo de efecto');
    fireEvent.change(periodInput, { target: { value: '2026-11' } });
    await user.selectOptions(screen.getByLabelText('Unidad'), UNIT_ID);
    await user.selectOptions(screen.getByLabelText('Métrica'), 'consumo');
    await user.selectOptions(screen.getByLabelText('Estado'), 'medido');
    await user.click(screen.getByRole('button', { name: 'Aplicar filtros' }));
    await waitFor(() => {
      expect(
        filteredOwner.calls.some(
          (call) =>
            call.method === 'GET' &&
            call.url.includes('/analysis/decisions?') &&
            call.url.includes('effectPeriod=2026-11') &&
            call.url.includes(`unitId=${UNIT_ID}`) &&
            call.url.includes('metric=consumo') &&
            call.url.includes('state=medido'),
        ),
      ).toBe(true);
    });
    expect(filteredOwner.router.state.location.search).toContain('periodo=2026-11');
    expect(filteredOwner.router.state.location.search).toContain('estado=medido');
  });

  it('muestra estados vacío, error con reintento y carga de decisiones', async () => {
    renderAt('/analisis/comparacion-historica/decisiones', {
      role: 'dueno',
      list: () => jsonResponse(listResponse({ items: [], counts: { total: 0, byState: { borrador: 0, en_seguimiento: 0, medido: 0, no_medible: 0 } } })),
    });
    expect(await screen.findByText('Sin decisiones de gerencia registradas.')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: '＋ Nueva decisión' }).length).toBeGreaterThan(0);
    cleanup();

    let fail = true;
    renderAt('/analisis/comparacion-historica/decisiones', {
      role: 'supervisor',
      list: () => {
        if (fail) {
          fail = false;
          return jsonResponse({ code: 'INTERNAL_ERROR', message: 'fallo' }, 500);
        }
        return jsonResponse(listResponse());
      },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudieron cargar las decisiones.',
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByTestId('decisions-table')).toBeInTheDocument();
  });

  it('valida el formulario, guarda borrador, publica con confirmación y corrige citando', async () => {
    const { calls, router } = renderAt('/analisis/comparacion-historica/decisiones?accion=nueva', {
      role: 'dueno',
    });
    expect(await screen.findByTestId('decision-form')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se guardó la decisión: revisa los campos marcados.',
    );
    expect(screen.getByText('Captura el título o descripción de la decisión.')).toBeInTheDocument();
    expect(screen.getByText('Selecciona una métrica de la matriz.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.type(
      screen.getByLabelText('Título o descripción *'),
      'Ajustar presión de llantas en U-01',
    );
    await user.selectOptions(screen.getByLabelText('Métrica nombrada *'), 'consumo');
    await user.click(screen.getByRole('radio', { name: 'Unidad' }));
    await user.selectOptions(screen.getByLabelText(/Unidad \*/), UNIT_ID);
    fireEvent.change(screen.getByLabelText('Periodo de efecto *'), {
      target: { value: '2026-11' },
    });
    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }));
    await waitFor(() => {
      expect(
        calls.some(
          (call) =>
            call.method === 'POST' &&
            call.url.endsWith('/analysis/decisions') &&
            call.body?.title === 'Ajustar presión de llantas en U-01' &&
            call.body?.metric === 'consumo' &&
            call.body?.scope === 'unidad' &&
            call.body?.unitId === UNIT_ID &&
            call.body?.effectPeriod === '2026-11',
        ),
      ).toBe(true);
    });
    expect(await screen.findByRole('status')).toHaveTextContent(/Borrador guardado/);
    await waitFor(() => {
      expect(router.state.location.search).toContain('accion=editar');
    });

    // Publicar con confirmación en línea desde el formulario de edición.
    cleanup();
    const publishFlow = renderAt(
      '/analisis/comparacion-historica/decisiones?accion=nueva',
      {
        role: 'dueno',
        create: (body) =>
          jsonResponse(
            draftDetail({
              id: CREATED_ID,
              title: String(body.title),
            }),
            201,
          ),
        publish: (id) =>
          jsonResponse(
            detail({
              id,
              title: 'Ajustar presión de llantas en U-01',
              publishedBy: { id: USER_ID, name: 'Dueño General' },
              publishedAt: '2026-12-27T10:42:00.000Z',
            }),
          ),
      },
    );
    expect(await screen.findByTestId('decision-form')).toBeInTheDocument();
    const user2 = userEvent.setup();
    await user2.type(
      screen.getByLabelText('Título o descripción *'),
      'Ajustar presión de llantas en U-01',
    );
    await user2.selectOptions(screen.getByLabelText('Métrica nombrada *'), 'consumo');
    await user2.click(screen.getByRole('radio', { name: 'Flota' }));
    fireEvent.change(screen.getByLabelText('Periodo de efecto *'), {
      target: { value: '2026-11' },
    });
    await user2.click(screen.getByRole('button', { name: 'Publicar decisión' }));
    expect(await screen.findByText(/Al publicar, la decisión queda inmutable/)).toBeInTheDocument();
    await user2.click(screen.getByRole('button', { name: 'Confirmar publicación' }));
    await waitFor(() => {
      expect(publishFlow.calls.some((c) => c.method === 'POST' && c.url.endsWith('/analysis/decisions'))).toBe(true);
      expect(publishFlow.calls.some((c) => c.method === 'POST' && c.url.endsWith(`/decisions/${CREATED_ID}/publish`))).toBe(true);
    });
    expect(await screen.findByRole('status')).toHaveTextContent(/Decisión publicada/);

    // Editar borrador existente precarga y envía PATCH.
    cleanup();
    const editFlow = renderAt(`/analisis/comparacion-historica/decisiones?accion=editar&decision=${DRAFT_ID}`, {
      role: 'dueno',
      detail: (id) => jsonResponse(id === DRAFT_ID ? draftDetail() : detail()),
      update: (id, body) =>
        jsonResponse(
          draftDetail({
            id,
            title: String(body.title ?? 'Borrador editable'),
          }),
        ),
    });
    expect(await screen.findByTestId('decision-form')).toBeInTheDocument();
    const titleField = screen.getByLabelText('Título o descripción *');
    await waitFor(() => {
      expect((titleField as HTMLTextAreaElement).value).toBe('Borrador editable');
    });
    await userEvent.setup().clear(titleField);
    await userEvent.setup().type(titleField, 'Borrador editado');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Guardar borrador' }));
    await waitFor(() => {
      expect(
        editFlow.calls.some(
          (call) =>
            call.method === 'PATCH' &&
            call.url.endsWith(`/analysis/decisions/${DRAFT_ID}`) &&
            call.body?.title === 'Borrador editado',
        ),
      ).toBe(true);
    });

    // Corrección: precarga cita y mantiene citesDecisionId al crear.
    cleanup();
    const correctionFlow = renderAt(
      `/analisis/comparacion-historica/decisiones?corrige=${CITED_ID}`,
      {
        role: 'dueno',
        detail: (id) =>
          jsonResponse(
            id === CITED_ID
              ? detail({ id: CITED_ID, title: 'Decisión a corregir' })
              : detail(),
          ),
      },
    );
    expect(await screen.findByText(/Esta decisión corrige a:/)).toBeInTheDocument();
    const metricSelect = screen.getByLabelText('Métrica nombrada *') as HTMLSelectElement;
    await waitFor(() => {
      expect(metricSelect.value).toBe('consumo');
    });
    expect((screen.getByLabelText('Título o descripción *') as HTMLTextAreaElement).value).toContain(
      'Corrección de: Decisión a corregir',
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Guardar borrador' }));
    await waitFor(() => {
      expect(
        correctionFlow.calls.some(
          (call) =>
            call.method === 'POST' &&
            call.url.endsWith('/analysis/decisions') &&
            call.body?.citesDecisionId === CITED_ID,
        ),
      ).toBe(true);
    });
  });

  it('muestra detalle con antes/después/periodo siguiente/auditoría y publicada inmutable', async () => {
    renderAt(`/analisis/comparacion-historica/decisiones?decision=${DECISION_ID}`, {
      role: 'dueno',
    });
    const drawer = await screen.findByTestId('decision-detail-drawer');
    expect(await screen.findByText(/Medición antes\/después/)).toBeInTheDocument();
    expect(drawer).toHaveTextContent('12.5000 km/L');
    expect(drawer).toHaveTextContent('12.7389 km/L');
    expect(drawer).toHaveTextContent('−1.88 % · mejora');
    expect(drawer).toHaveTextContent('Sostiene efecto');
    expect(drawer).toHaveTextContent('Creada como borrador');
    expect(drawer).toHaveTextContent('Publicada');
    expect(screen.getByRole('button', { name: 'Corregir con una decisión nueva' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar borrador' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Eliminar' })).not.toBeInTheDocument();
    expect(
      screen.getByText(/Una decisión publicada es inmutable: no se edita ni se borra/),
    ).toBeInTheDocument();
    cleanup();

    const supervisor = renderAt(
      `/analisis/comparacion-historica/decisiones?decision=${DECISION_ID}`,
      { role: 'supervisor' },
    );
    await waitFor(() => {
      expect(screen.getByTestId('decision-detail-drawer')).toHaveTextContent(
        'Solo el dueño registra, edita borradores y publica decisiones.',
      );
    });
    expect(screen.queryByRole('button', { name: 'Corregir con una decisión nueva' })).not.toBeInTheDocument();
    expect(supervisor.calls.some((c) => c.method !== 'GET')).toBe(false);
  });

  it('vista trimestral muestra resumen KR-2.2, agrupación por periodo de efecto, enlace y vacío', async () => {
    const { calls } = renderAt(
      '/analisis/comparacion-historica/trimestral?anio=2026&trimestre=4',
      { role: 'supervisor' },
    );
    expect(await screen.findByText(/Resumen del trimestre · 2026-Q4/)).toBeInTheDocument();
    expect(screen.getByText(/Decisiones publicadas: 2/)).toBeInTheDocument();
    expect(screen.getByText(/Bandas KR-2.2:/)).toBeInTheDocument();
    expect(await screen.findByTestId('quarterly-group-2026-11')).toBeInTheDocument();
    expect(screen.getByTestId('quarterly-group-2026-10')).toBeInTheDocument();
    expect(screen.getByText('Ajustar presión de llantas en U-01')).toBeInTheDocument();
    expect(screen.getByText('Ruta alterna para flota')).toBeInTheDocument();
    expect(screen.getAllByText(/Publicada por Dueño General/).length).toBeGreaterThan(0);
    const link = screen.getAllByRole('link', { name: 'Ver decisión →' })[0]!;
    expect(link.getAttribute('href')).toContain('/analisis/comparacion-historica/decisiones?decision=');
    expect(
      calls.some(
        (call) =>
          call.method === 'GET' &&
          call.url.includes('/analysis/decisions/quarterly?year=2026&quarter=4'),
      ),
    ).toBe(true);
    cleanup();

    renderAt('/analisis/comparacion-historica/trimestral?anio=2026&trimestre=4', {
      role: 'dueno',
      quarterly: () =>
        jsonResponse(
          quarterlyResponse({
            decisions: [],
            summary: {
              publishedCount: 0,
              measuredCount: 0,
              sustainedCount: 0,
              inFollowUpCount: 0,
              notMeasurableCount: 0,
            },
          }),
        ),
    });
    expect(
      await screen.findByText('Sin decisiones publicadas en Q4 2026.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir a Decisiones de gerencia' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '＋ Nueva decisión' })).toBeInTheDocument();
  });

  it('muestra estados de carga inicial en decisiones y trimestral', async () => {
    let releaseList: (response: Response) => void = () => undefined;
    const listPromise = new Promise<Response>((resolve) => {
      releaseList = resolve;
    });
    let releaseQuarterly: (response: Response) => void = () => undefined;
    const quarterlyPromise = new Promise<Response>((resolve) => {
      releaseQuarterly = resolve;
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname.endsWith('/auth/me')) {
        return jsonResponse({
          user: roleUser('dueno'),
          companyConfigured: true,
          distributionCenter: { lat: 21.1, lng: -101.6 },
        });
      }
      if (url.pathname.endsWith('/fuel/units')) return jsonResponse({ items: [] });
      if (url.pathname.endsWith('/analysis/decisions/quarterly')) return quarterlyPromise;
      if (url.pathname.endsWith('/analysis/decisions')) return listPromise;
      return jsonResponse({}, 404);
    });
    const router = createMemoryRouter([{ path: '*', element: <AppRoutes /> }], {
      initialEntries: ['/analisis/comparacion-historica/decisiones'],
    });
    render(
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>,
    );
    expect(await screen.findByText('Cargando decisiones…')).toBeInTheDocument();
    releaseList(jsonResponse(listResponse()));
    expect(await screen.findByTestId('decisions-table')).toBeInTheDocument();
    cleanup();

    const router2 = createMemoryRouter([{ path: '*', element: <AppRoutes /> }], {
      initialEntries: ['/analisis/comparacion-historica/trimestral?anio=2026&trimestre=4'],
    });
    render(
      <AuthProvider>
        <RouterProvider router={router2} />
      </AuthProvider>,
    );
    expect(await screen.findByText('Cargando registro trimestral…')).toBeInTheDocument();
    releaseQuarterly(jsonResponse(quarterlyResponse()));
    expect(await screen.findByText(/Resumen del trimestre · 2026-Q4/)).toBeInTheDocument();
  });

  it('pagina la lista con Cargar más usando nextCursor', async () => {
    const first = summary({ id: DECISION_ID, title: 'Primera página' });
    const second = summary({ id: '01950000-0000-7000-8000-000000010009', title: 'Segunda página' });
    const { calls } = renderAt('/analisis/comparacion-historica/decisiones', {
      role: 'dueno',
      list: (url) => {
        const cursor = url.searchParams.get('cursor');
        if (cursor === null) {
          return jsonResponse(listResponse({ items: [first], nextCursor: DECISION_ID }));
        }
        expect(cursor).toBe(DECISION_ID);
        return jsonResponse(listResponse({ items: [second], nextCursor: null }));
      },
    });
    expect(await screen.findByText('Primera página')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Cargar más' }));
    expect(await screen.findByText('Segunda página')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument();
    expect(calls.filter((call) => call.url.includes('cursor=')).length).toBe(1);
  });

  it('pide confirmación en Cancelar con cambios y publica borradores desde edición y detalle', async () => {
    const { router } = renderAt('/analisis/comparacion-historica/decisiones?accion=nueva', {
      role: 'dueno',
    });
    expect(await screen.findByTestId('decision-form')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Título o descripción *'), 'Cambio sin guardar');
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(
      await screen.findByText('Cambios sin guardar. Pulsa otra vez Cancelar para descartarlos.'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('decision-form')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => {
      expect(router.state.location.search).not.toContain('accion=nueva');
    });
    expect(screen.queryByTestId('decision-form')).not.toBeInTheDocument();
    cleanup();

    const editFlow = renderAt(
      `/analisis/comparacion-historica/decisiones?accion=editar&decision=${DRAFT_ID}`,
      {
        role: 'dueno',
        detail: (id) => jsonResponse(id === DRAFT_ID ? draftDetail() : detail()),
        update: (id, body) =>
          jsonResponse(
            draftDetail({
              id,
              title: String(body.title ?? 'Borrador editable'),
            }),
          ),
        publish: (id) => jsonResponse(detail({ id, title: 'Borrador editado' })),
      },
    );
    expect(await screen.findByTestId('decision-form')).toBeInTheDocument();
    await waitFor(() => {
      expect((screen.getByLabelText('Título o descripción *') as HTMLTextAreaElement).value).toBe(
        'Borrador editable',
      );
    });
    await user.click(
      within(screen.getByTestId('decision-form')).getByRole('button', {
        name: 'Publicar decisión',
      }),
    );
    await user.click(await screen.findByRole('button', { name: 'Confirmar publicación' }));
    await waitFor(() => {
      expect(
        editFlow.calls.some(
          (call) =>
            call.method === 'PATCH' && call.url.endsWith(`/analysis/decisions/${DRAFT_ID}`),
        ),
      ).toBe(true);
      expect(
        editFlow.calls.some(
          (call) =>
            call.method === 'POST' &&
            call.url.endsWith(`/analysis/decisions/${DRAFT_ID}/publish`),
        ),
      ).toBe(true);
    });
    cleanup();

    const drawerFlow = renderAt(
      `/analisis/comparacion-historica/decisiones?decision=${DRAFT_ID}`,
      {
        role: 'dueno',
        detail: () => jsonResponse(draftDetail()),
        publish: (id) => jsonResponse(detail({ id, title: 'Borrador publicado' })),
      },
    );
    await waitFor(() => {
      expect(screen.getByTestId('decision-detail-drawer')).toHaveTextContent('Borrador editable');
    });
    await user.click(
      within(screen.getByTestId('decision-detail-drawer')).getByRole('button', {
        name: 'Publicar decisión',
      }),
    );
    await user.click(await screen.findByRole('button', { name: 'Confirmar publicación' }));
    await waitFor(() => {
      expect(
        drawerFlow.calls.some(
          (call) =>
            call.method === 'POST' &&
            call.url.endsWith(`/analysis/decisions/${DRAFT_ID}/publish`),
        ),
      ).toBe(true);
    });
  });

  it('vista trimestral aplica filtros, muestra error con reintento y carga inicial', async () => {
    let fail = true;
    const { calls, router } = renderAt(
      '/analisis/comparacion-historica/trimestral?anio=2026&trimestre=4',
      {
        role: 'supervisor',
        quarterly: (url) => {
          if (fail) {
            fail = false;
            return jsonResponse({ code: 'INTERNAL_ERROR', message: 'fallo' }, 500);
          }
          return jsonResponse(
            quarterlyResponse({
              year: Number(url.searchParams.get('year')),
              quarter: Number(url.searchParams.get('quarter')),
            }),
          );
        },
      },
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudo cargar la vista trimestral.',
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText(/Resumen del trimestre/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Año'), { target: { value: '2025' } });
    await user.selectOptions(screen.getByLabelText('Trimestre'), '2');
    await user.click(screen.getByRole('button', { name: 'Consultar trimestre' }));
    await waitFor(() => {
      expect(router.state.location.search).toContain('anio=2025');
      expect(router.state.location.search).toContain('trimestre=2');
      expect(
        calls.some(
          (call) =>
            call.method === 'GET' &&
            call.url.includes('/analysis/decisions/quarterly?year=2025&quarter=2'),
        ),
      ).toBe(true);
    });
  });
});
