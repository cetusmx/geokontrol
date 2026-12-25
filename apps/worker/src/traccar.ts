/**
 * Cliente de administración de Traccar para el barrido.
 *
 * Resuelve `uniqueId → id` con `GET /api/devices` en cada corrida —el
 * identificador numérico es interno y cambia si se reconstruye su base— y pide
 * `GET /api/positions` por equipo. El token va en cabecera, nunca en la URL.
 */
import { DEVICE_TRACCAR_SYNC_TIMEOUT_MS_DEFAULT } from '@geokontrol/core';

export interface TraccarDeviceDto {
  id: number;
  uniqueId: string;
  name?: string | null;
  status?: string | null;
}

export interface TraccarPositionDto {
  id?: number;
  deviceId?: number;
  fixTime?: string;
  latitude?: number;
  longitude?: number;
  speed?: number | null;
  course?: number | null;
  valid?: boolean;
  attributes?: Record<string, unknown> | null;
  [key: string]: unknown;
}

export interface TraccarCreateDeviceInput {
  name: string;
  uniqueId: string;
}

export interface TraccarClient {
  listDevices(): Promise<TraccarDeviceDto[]>;
  createDevice(input: TraccarCreateDeviceInput): Promise<void>;
  listPositions(params: {
    deviceId: number;
    from: Date;
    to: Date;
  }): Promise<TraccarPositionDto[]>;
}

/** Error HTTP de Traccar con el estado para clasificar reintentos y conflictos. */
export class TraccarHttpError extends Error {
  readonly status: number;
  readonly path: string;

  constructor(status: number, path: string) {
    super(`Traccar respondió ${status} en ${path}`);
    this.name = 'TraccarHttpError';
    this.status = status;
    this.path = path;
  }
}

export interface TraccarClientOptions {
  /** `TRACCAR_BASE_URL`, p. ej. `http://traccar:8082`. */
  baseUrl: string;
  /** `TRACCAR_API_TOKEN`: token de administración del barrido. */
  apiToken?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/**
 * El barrido solo existe con Traccar configurado y con su token. Una URL sin
 * token solo produce 401 cada cinco minutos: se apaga el barrido y se dice en
 * el registro, en vez de dejar un bucle que falla para siempre (D-6).
 */
export function createTraccarFromEnv(env: NodeJS.ProcessEnv = process.env): TraccarClient | null {
  const baseUrl = env.TRACCAR_BASE_URL?.trim();
  const apiToken = env.TRACCAR_API_TOKEN?.trim();
  if (!baseUrl || !apiToken) return null;
  const parsedTimeout = Number(env.TRACCAR_TIMEOUT_MS);
  return createTraccarClient({
    baseUrl,
    apiToken,
    timeoutMs:
      Number.isInteger(parsedTimeout) && parsedTimeout > 0
        ? parsedTimeout
        : DEVICE_TRACCAR_SYNC_TIMEOUT_MS_DEFAULT,
  });
}

export function createTraccarClient(options: TraccarClientOptions): TraccarClient {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEVICE_TRACCAR_SYNC_TIMEOUT_MS_DEFAULT;

  const request = async (
    path: string,
    init: { method?: string; headers?: Record<string, string>; body?: string } = {},
  ): Promise<Response> => {
    const headers: Record<string, string> = {
      ...(init.headers ?? {}),
      accept: 'application/json',
    };
    if (options.apiToken) headers.authorization = `Bearer ${options.apiToken}`;

    const response = await doFetch(`${baseUrl}${path}`, {
      method: init.method,
      headers,
      body: init.body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      await response.arrayBuffer().catch(() => undefined);
      throw new TraccarHttpError(response.status, path);
    }
    return response;
  };

  return {
    async listDevices(): Promise<TraccarDeviceDto[]> {
      const response = await request('/api/devices');
      const body = await response.json();
      if (!Array.isArray(body)) {
        throw new Error('Traccar no devolvió una lista de equipos.');
      }
      return body
        .filter(
          (item): item is TraccarDeviceDto =>
            item !== null &&
            typeof item === 'object' &&
            typeof (item as TraccarDeviceDto).id === 'number' &&
            typeof (item as TraccarDeviceDto).uniqueId === 'string',
        )
        .map((item) => ({
          id: item.id,
          uniqueId: item.uniqueId,
          name: item.name ?? null,
          status: item.status ?? null,
        }));
    },

    async createDevice({ name, uniqueId }): Promise<void> {
      const response = await request('/api/devices', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, uniqueId }),
      });
      await response.arrayBuffer();
    },

    async listPositions({ deviceId, from, to }): Promise<TraccarPositionDto[]> {
      const query = new URLSearchParams({
        deviceId: String(deviceId),
        from: from.toISOString(),
        to: to.toISOString(),
      });
      const response = await request(`/api/positions?${query.toString()}`);
      const body = await response.json();
      if (!Array.isArray(body)) {
        throw new Error('Traccar no devolvió una lista de posiciones.');
      }
      return body as TraccarPositionDto[];
    },
  };
}
