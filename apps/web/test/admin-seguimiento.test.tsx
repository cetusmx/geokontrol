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
    deviceCityRadiusKm: 100,
    deviceGatePhase: 'fase_1',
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
  /** Si existe, manda sobre `tracking`: la lectura puede cambiar entre llamadas. */
  getTracking?: () => AdminTracking;
  /** Falla las primeras N lecturas de `/admin/seguimiento`. */
  failTrackingLoads?: number;
  /** Se invoca cuando el `PUT` de empresa responde 200. */
  onSaveCompany?: () => void;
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
  let remainingTrackingFailures = options.failTrackingLoads ?? 0;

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
      options.onSaveCompany?.();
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
      if (remainingTrackingFailures > 0) {
        remainingTrackingFailures -= 1;
        return jsonResponse(
          { code: 'INTERNAL_ERROR', message: 'No se pudo leer el seguimiento.' },
          500,
        );
      }
      return jsonResponse(
        options.getTracking ? options.getTracking() : (options.tracking ?? makeTracking()),
      );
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
    /** Lecturas de `/admin/seguimiento`. */
    trackingGets() {
      return calls.filter(
        (call) => call.method === 'GET' && call.url.endsWith('/admin/seguimiento'),
      );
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
    // Un intento rechazado no mueve la píldora: el corralón activo sigue igual.
    expect(screen.getByText('Corralón configurado')).toBeInTheDocument();
  });

  it('avisa del corralón de baja con sus campos y lo pasa a configurado al guardar (REQ-02)', async () => {
    const inactive = makeCorralon({
      name: 'Patio de baja',
      radiusM: 300,
      lat: 21.11,
      lng: -101.63,
      isActive: false,
    });
    setupFetch({
      tracking: makeTracking({ corralon: inactive }),
      onSaveCorralon: () => ({
        status: 200,
        body: makeCorralon({ ...inactive, isActive: true, updatedByName: 'R. Ortega' }),
      }),
    });

    const user = userEvent.setup();
    renderPage();

    await screen.findByText(/El corralón está dado de baja/);
    // Una fila de baja no es un corralón vigente: la píldora no dice configurado.
    expect(screen.getByText('Corralón pendiente')).toBeInTheDocument();
    expect(screen.queryByText('Corralón configurado')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Nombre del corralón *')).toHaveValue('Patio de baja');
    expect(screen.getByLabelText('Radio del corralón (m) *')).toHaveValue('300');
    expect(screen.getByLabelText('Latitud *')).toHaveValue(21.11);
    expect(screen.getByLabelText('Longitud *')).toHaveValue(-101.63);

    await user.click(screen.getByRole('button', { name: 'Guardar corralón' }));

    await screen.findByText('Corralón guardado: Patio de baja, radio de 300 m.');
    expect(screen.getByText('Corralón configurado')).toBeInTheDocument();
    expect(screen.queryByText(/El corralón está dado de baja/)).not.toBeInTheDocument();
  });

  it('nota del pin del corralón: describe el patio y no la reutilización del catálogo', async () => {
    setupFetch({ tracking: makeTracking({ corralon: makeCorralon() }) });

    renderPage();

    await screen.findByText('Corralón configurado');
    expect(screen.getByText(/Este pin es el patio/)).toBeInTheDocument();
    expect(screen.queryByText(/Se guarda una sola vez/)).not.toBeInTheDocument();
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
      deviceCityRadiusKm: 100,
      deviceGatePhase: 'fase_1',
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
    // Sin cambios no hay nada que guardar: el botón se habilita al editar.
    expect(screen.getByRole('button', { name: 'Guardar parámetros' })).toBeDisabled();
    await user.clear(corridor);
    await user.type(corridor, '600');
    await user.click(screen.getByRole('button', { name: 'Guardar parámetros' }));

    await screen.findAllByText('El ancho del corredor debe estar entre 100 y 5000.');
    // El campo y la franja dicen lo mismo: dos avisos, un solo mensaje.
    const alerts = screen.getAllByRole('alert');
    expect(alerts.some((alert) => /ancho del corredor/.test(alert.textContent ?? ''))).toBe(true);
  });

  it('declara la lectura fallida, no inventa píldora y se recupera con Reintentar', async () => {
    setupFetch({
      tracking: makeTracking({ corralon: makeCorralon({ name: 'Patio Nuevo' }) }),
      failTrackingLoads: 1,
    });

    const user = userEvent.setup();
    renderPage();

    await screen.findByText(
      'No se pudo cargar el corralón ni los parámetros del seguimiento.',
    );
    // La empresa sigue disponible: la lectura del seguimiento es independiente.
    expect(screen.getByLabelText('Razón social *')).toHaveValue('Materiales SA');
    expect(screen.getByText('Sin datos: no se pudieron cargar.')).toBeInTheDocument();

    // Sin lectura no hay hecho que declarar: ni píldora ni fecha, y no se guarda.
    expect(screen.queryByText('Corralón pendiente')).not.toBeInTheDocument();
    expect(screen.queryByText('Corralón configurado')).not.toBeInTheDocument();
    expect(screen.getByText('Último cambio: —')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar corralón' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Reintentar' }));

    await screen.findByText('Corralón configurado');
    expect(screen.queryByText(/No se pudo cargar el corralón/)).not.toBeInTheDocument();
    // La lectura ya resuelta hidrata los campos y habilita el guardado.
    expect(screen.getByLabelText('Nombre del corralón *')).toHaveValue('Patio Nuevo');
    expect(screen.getByRole('button', { name: 'Guardar corralón' })).toBeEnabled();
  });

  it('valida en línea la hora y la cobertura mínima sin mandar el PUT (REQ-03)', async () => {
    const mock = setupFetch({ tracking: makeTracking() });

    const user = userEvent.setup();
    renderPage();

    const hour = await screen.findByLabelText(
      'Hora de cierre de jornada y hora esperada del corralón *',
    );
    await waitFor(() => expect(hour).toHaveValue('20:00'));
    const coverage = screen.getByLabelText('Cobertura mínima del viaje *');

    await user.clear(hour);
    await user.type(hour, '25:00');
    await user.clear(coverage);
    await user.type(coverage, '0,00001');
    await user.click(screen.getByRole('button', { name: 'Guardar parámetros' }));

    await screen.findByText(
      'La hora de cierre de jornada (hora esperada del corralón) debe tener formato HH:MM, de 00:00 a 23:59.',
    );
    expect(
      screen.getByText('La cobertura mínima debe estar entre 0.0001 y 1.'),
    ).toBeInTheDocument();
    expect(hour).toHaveAttribute('aria-invalid', 'true');
    expect(coverage).toHaveAttribute('aria-invalid', 'true');
    expect(
      mock.puts().filter((call) => call.url.endsWith('/admin/seguimiento/parametros')),
    ).toHaveLength(0);
  });

  it('guardar la empresa sin corralón relee el seguimiento, hidrata y pasa a configurado (REQ-02)', async () => {
    let trackingState = makeTracking({ corralon: null });
    const mock = setupFetch({
      getTracking: () => trackingState,
      onSaveCompany: () => {
        // El `PUT` de empresa sembró el corralón en el servidor.
        trackingState = makeTracking({
          corralon: makeCorralon({
            name: 'Patio Sembrado',
            radiusM: 200,
            lat: 21.10421,
            lng: -101.62184,
          }),
        });
      },
    });

    const user = userEvent.setup();
    renderPage();

    await screen.findByText('Corralón pendiente');
    expect(mock.trackingGets()).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Guardar empresa y pin' }));

    await screen.findByText('Corralón configurado');
    expect(mock.trackingGets()).toHaveLength(2);
    // Los campos del formulario estaban intactos: se hidratan con lo sembrado.
    expect(screen.getByLabelText('Nombre del corralón *')).toHaveValue('Patio Sembrado');
    expect(screen.getByLabelText('Latitud *')).toHaveValue(21.10421);
    expect(screen.getByLabelText('Longitud *')).toHaveValue(-101.62184);
  });

  it('guardar la empresa con corralón existente no relee ni pisa el nombre tecleado', async () => {
    const mock = setupFetch({
      tracking: makeTracking({ corralon: makeCorralon({ name: 'Patio Existente' }) }),
    });

    const user = userEvent.setup();
    renderPage();

    await screen.findByText('Corralón configurado');
    const name = screen.getByLabelText('Nombre del corralón *');
    await user.clear(name);
    await user.type(name, 'Patio Editado');

    await user.click(screen.getByRole('button', { name: 'Guardar empresa y pin' }));
    await screen.findByText('Empresa y centro de distribución guardados.');

    // La siembra no escribe con un corralón existente: no hay nada que releer.
    expect(mock.trackingGets()).toHaveLength(1);
    expect(screen.getByLabelText('Nombre del corralón *')).toHaveValue('Patio Editado');
    expect(screen.getByText('Corralón configurado')).toBeInTheDocument();
  });

  it('expone radio de ciudad y fase con Fase 2+ deshabilitada por OQ-E07-2 y rótulo de hora de cierre', async () => {
    const mock = setupFetch({
      tracking: makeTracking({
        settings: makeSettings({ deviceCityRadiusKm: 180, deviceGatePhase: 'fase_1' }),
      }),
    });

    const user = userEvent.setup();
    renderPage();

    await screen.findByText('Parámetros del seguimiento');
    const radius = await screen.findByLabelText('Radio de ciudad para verificación *');
    await waitFor(() => expect(radius).toHaveValue('180'));
    expect(
      screen.getByLabelText('Hora de cierre de jornada y hora esperada del corralón *'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Fase de la puerta *')).toHaveValue('fase_1');
    const phaseTwo = screen.getByRole('option', { name: /Fase 2\+/ });
    expect(phaseTwo).toBeDisabled();
    expect(screen.getAllByText(/OQ-E07-2/).length).toBeGreaterThan(0);

    await user.clear(radius);
    await user.type(radius, '250');
    await user.click(screen.getByRole('button', { name: 'Guardar parámetros' }));
    await screen.findByText(/Parámetros del seguimiento guardados/);
    const put = mock.puts().find((call) => call.url.endsWith('/admin/seguimiento/parametros'));
    expect(put?.body).toMatchObject({
      deviceCityRadiusKm: 250,
      deviceGatePhase: 'fase_1',
    });
  });
});
