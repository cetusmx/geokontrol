import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { AdminCorralon, AdminTracking, AdminTrackingSettings } from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';

const ADMIN_ID = '01950000-0000-7000-8000-000000000001';
const ISO = '2026-12-14T18:32:00.000Z';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeSettings(overrides: Partial<AdminTrackingSettings> = {}): AdminTrackingSettings {
  return {
    corridorWidthM: 500,
    stopRadiusM: 150,
    corralonExpectedArrival: '20:00',
    corralonToleranceMinutes: 90,
    verdictMinCoverage: 0.8,
    verdictReconciliationHours: 72,
    updatedAt: null,
    updatedByName: null,
    ...overrides,
  };
}

function makeCorralon(overrides: Partial<AdminCorralon> = {}): AdminCorralon {
  return {
    id: '01950000-0000-7000-c000-000000000001',
    name: 'Corralón',
    lat: 21.10421,
    lng: -101.62184,
    radiusM: 200,
    isActive: true,
    updatedAt: ISO,
    updatedByName: null,
    ...overrides,
  };
}

function makeTracking(overrides: Partial<AdminTracking> = {}): AdminTracking {
  return {
    corralon: null,
    settings: makeSettings(),
    ...overrides,
  };
}

interface WriteResult {
  status: number;
  body: unknown;
}

interface MockOptions {
  tracking?: AdminTracking;
  /** Falla la primera lectura de `/admin/seguimiento`. */
  failTrackingLoad?: boolean;
  onSaveCorralon?: (body: Record<string, unknown>) => WriteResult;
  onSaveSettings?: (body: Record<string, unknown>) => WriteResult;
}

interface RecordedCall {
  url: string;
  method: string;
  body: unknown;
}

function setupFetch(options: MockOptions = {}) {
  const calls: RecordedCall[] = [];

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    calls.push({ url, method, body });

    if (url.endsWith('/auth/me')) {
      return jsonResponse({
        user: {
          id: ADMIN_ID,
          username: 'r.ortega',
          fullName: 'R. Ortega',
          role: 'administrador',
          mustChangePassword: false,
        },
        companyConfigured: true,
        distributionCenter: { lat: 21.10421, lng: -101.62184 },
      });
    }

    if (url.endsWith('/admin/company') && method === 'GET') {
      return jsonResponse({
        legalName: 'Materiales SA',
        tradeName: 'Matriz Norte',
        rfc: null,
        phone: null,
        addressText: 'Blvd Aeropuerto Km 3.2',
        distCenterLat: 21.10421,
        distCenterLng: -101.62184,
        distCenterUpdatedAt: ISO,
        updatedAt: ISO,
      });
    }
    if (url.endsWith('/admin/company') && method === 'PUT') {
      return jsonResponse({
        legalName: 'Materiales SA',
        tradeName: 'Matriz Norte',
        rfc: null,
        phone: null,
        addressText: 'Blvd Aeropuerto Km 3.2',
        distCenterLat: 21.10421,
        distCenterLng: -101.62184,
        distCenterUpdatedAt: ISO,
        updatedAt: ISO,
      });
    }

    if (url.endsWith('/admin/seguimiento') && method === 'GET') {
      if (options.failTrackingLoad) {
        return jsonResponse(
          { code: 'INTERNAL_ERROR', message: 'No se pudo leer el seguimiento.' },
          500,
        );
      }
      return jsonResponse(options.tracking ?? makeTracking());
    }

    if (url.endsWith('/admin/seguimiento/corralon') && method === 'PUT') {
      const result = options.onSaveCorralon
        ? options.onSaveCorralon(body ?? {})
        : {
            status: 200,
            body: makeCorralon({
              name: String(body?.name ?? 'Corralón'),
              lat: Number(body?.lat ?? 21.10421),
              lng: Number(body?.lng ?? -101.62184),
              radiusM: Number(body?.radiusM ?? 200),
              updatedByName: 'R. Ortega',
            }),
          };
      return jsonResponse(result.body, result.status);
    }

    if (url.endsWith('/admin/seguimiento/parametros') && method === 'PUT') {
      const result = options.onSaveSettings
        ? options.onSaveSettings(body ?? {})
        : {
            status: 200,
            body: makeSettings({
              ...(body as Partial<AdminTrackingSettings>),
              updatedAt: ISO,
              updatedByName: 'R. Ortega',
            }),
          };
      return jsonResponse(result.body, result.status);
    }

    return jsonResponse({}, 404);
  });

  return {
    calls,
    puts() {
      return calls.filter((call) => call.method === 'PUT');
    },
  };
}

function renderPage() {
  window.history.pushState({}, '', '/admin/empresa');
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={['/admin/empresa']}>
        <AppRoutes />
      </MemoryRouter>
    </AuthProvider>,
  );
}

describe('E09-S4 corralón y parámetros del seguimiento (web)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('muestra el corralón pendiente y lo guarda con pin, radio y nombre (REQ-01)', async () => {
    const mock = setupFetch({
      tracking: makeTracking({ corralon: null }),
      onSaveCorralon: (body) => ({
        status: 200,
        body: makeCorralon({
          name: String(body.name),
          lat: Number(body.lat),
          lng: Number(body.lng),
          radiusM: Number(body.radiusM),
          updatedByName: 'R. Ortega',
        }),
      }),
    });

    const user = userEvent.setup();
    renderPage();

    await screen.findByText('Corralón pendiente');
    // La fila sembrada por la instalación no finge un autor (REQ-03).
    expect(screen.getByText(/sin cambios desde la instalación/)).toBeInTheDocument();

    const name = screen.getByLabelText('Nombre del corralón *');
    await user.clear(name);
    await user.type(name, 'Patio Norte');
    const radius = screen.getByLabelText('Radio del corralón (m) *');
    await user.clear(radius);
    await user.type(radius, '500');
    await user.type(screen.getByLabelText('Latitud *'), '21.112');
    await user.type(screen.getByLabelText('Longitud *'), '-101.631');

    await user.click(screen.getByRole('button', { name: 'Guardar corralón' }));

    await screen.findByText('Corralón guardado: Patio Norte, radio de 500 m.');
    expect(screen.getByText('Corralón configurado')).toBeInTheDocument();
    expect(screen.queryByText('Corralón pendiente')).not.toBeInTheDocument();

    const put = mock.puts().find((call) => call.url.endsWith('/admin/seguimiento/corralon'));
    expect(put?.body).toEqual({
      name: 'Patio Norte',
      lat: 21.112,
      lng: -101.631,
      radiusM: 500,
    });
  });

  it('pinta bajo el pin el error de campo que devuelve la API (REQ-01)', async () => {
    setupFetch({
      tracking: makeTracking({ corralon: null }),
      onSaveCorralon: () => ({
        status: 400,
        body: {
          code: 'VALIDATION_ERROR',
          message: 'Datos de entrada inválidos.',
          fields: { pin: ['Falta el pin: marca el punto en el mapa.'] },
        },
      }),
    });

    const user = userEvent.setup();
    renderPage();

    await screen.findByText('Corralón pendiente');
    await user.click(screen.getByRole('button', { name: 'Guardar corralón' }));

    // El bloque de pin habla por su campo y la franja repite el mismo mensaje.
    await screen.findAllByText('Falta el pin: marca el punto en el mapa.');
    expect(screen.getByRole('alert')).toHaveTextContent('Falta el pin');
    // Nada se escribió: la píldora sigue pendiente.
    expect(screen.getByText('Corralón pendiente')).toBeInTheDocument();
  });

  it('pinta el error de radio y el del corralón duplicado con su campo (REQ-01)', async () => {
    let attempt = 0;
    setupFetch({
      tracking: makeTracking({ corralon: makeCorralon() }),
      onSaveCorralon: () => {
        attempt += 1;
        if (attempt === 1) {
          return {
            status: 400,
            body: {
              code: 'VALIDATION_ERROR',
              message: 'Datos de entrada inválidos.',
              fields: { radiusM: ['El radio del corralón debe estar entre 10 y 5000.'] },
            },
          };
        }
        return {
          status: 400,
          body: {
            code: 'VALIDATION_ERROR',
            message: 'Ya hay otro corralón activo: no se puede guardar un segundo patio.',
            fields: {
              corralon: ['Ya hay otro corralón activo: no se puede guardar un segundo patio.'],
            },
          },
        };
      },
    });

    const user = userEvent.setup();
    renderPage();

    await screen.findByText('Corralón configurado');
    const radius = screen.getByLabelText('Radio del corralón (m) *');
    await user.clear(radius);
    await user.type(radius, '9');
    await user.click(screen.getByRole('button', { name: 'Guardar corralón' }));

    await screen.findAllByText('El radio del corralón debe estar entre 10 y 5000.');

    const name = screen.getByLabelText('Nombre del corralón *');
    await user.clear(name);
    await user.type(name, 'Patio duplicado');
    await user.click(screen.getByRole('button', { name: 'Guardar corralón' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Ya hay otro corralón activo/);
    });
    // Un corralón de baja se reactiva al guardar: la píldora no cambia a mano.
    expect(screen.getByText('Corralón configurado')).toBeInTheDocument();
  });

  it('guarda los seis parámetros con autor y hora, y acepta la coma decimal (REQ-03)', async () => {
    const mock = setupFetch({
      tracking: makeTracking({
        settings: makeSettings({ updatedByName: 'R. Ortega', updatedAt: ISO }),
      }),
      onSaveSettings: (body) => ({
        status: 200,
        body: makeSettings({
          ...(body as unknown as AdminTrackingSettings),
          updatedAt: '2026-12-14T19:00:00.000Z',
          updatedByName: 'R. Ortega',
        }),
      }),
    });

    const user = userEvent.setup();
    renderPage();

    await screen.findByText('Parámetros del seguimiento');
    const coverageInput = await screen.findByLabelText('Cobertura mínima del viaje *');
    // La tarjeta se habilita cuando la lectura del seguimiento llega.
    await waitFor(() => expect(coverageInput).toHaveValue('0.8'));
    await screen.findByText(/R\. Ortega/);

    const coverage = coverageInput;
    await user.clear(coverage);
    await user.type(coverage, '0,95');
    const tolerance = screen.getByLabelText('Tolerancia del corralón *');
    await user.clear(tolerance);
    await user.type(tolerance, '45');

    await user.click(screen.getByRole('button', { name: 'Guardar parámetros' }));

    await screen.findByText(
      'Parámetros del seguimiento guardados: corredor de 500 m, corralón 20:00 ± 45 min y cobertura mínima 0.95.',
    );

    const put = mock.puts().find((call) => call.url.endsWith('/admin/seguimiento/parametros'));
    expect(put?.body).toEqual({
      corridorWidthM: 500,
      stopRadiusM: 150,
      corralonExpectedArrival: '20:00',
      corralonToleranceMinutes: 45,
      verdictMinCoverage: 0.95,
      verdictReconciliationHours: 72,
    });
  });

  it('marca el campo que la API rechaza en los parámetros (REQ-03)', async () => {
    setupFetch({
      tracking: makeTracking(),
      onSaveSettings: () => ({
        status: 400,
        body: {
          code: 'VALIDATION_ERROR',
          message: 'Datos de entrada inválidos.',
          fields: { corridorWidthM: ['El ancho del corredor debe estar entre 100 y 5000.'] },
        },
      }),
    });

    const user = userEvent.setup();
    renderPage();

    await screen.findByText('Parámetros del seguimiento');
    const corridor = await screen.findByLabelText('Ancho del corredor *');
    await waitFor(() => expect(corridor).toHaveValue('500'));
    await user.click(screen.getByRole('button', { name: 'Guardar parámetros' }));

    await screen.findAllByText('El ancho del corredor debe estar entre 100 y 5000.');
    // El campo y la franja dicen lo mismo: dos avisos, un solo mensaje.
    const alerts = screen.getAllByRole('alert');
    expect(alerts.some((alert) => /ancho del corredor/.test(alert.textContent ?? ''))).toBe(true);
  });

  it('declara la lectura fallida del seguimiento sin romper el formulario de empresa', async () => {
    setupFetch({ failTrackingLoad: true });

    renderPage();

    await screen.findByText(
      'No se pudo cargar el corralón ni los parámetros del seguimiento.',
    );
    // La empresa sigue disponible: la lectura del seguimiento es independiente.
    expect(screen.getByLabelText('Razón social *')).toHaveValue('Materiales SA');
    expect(screen.getByText('Sin datos: no se pudieron cargar.')).toBeInTheDocument();
  });
});
