/**
 * Cliente de administración de Traccar para el barrido.
 *
 * Resuelve `uniqueId → id` con `GET /api/devices` en cada corrida —el
 * identificador numérico es interno y cambia si se reconstruye su base— y pide
 * `GET /api/positions` por equipo. El token va en cabecera, nunca en la URL.
 */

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

export interface TraccarClient {
  listDevices(): Promise<TraccarDeviceDto[]>;
  listPositions(params: {
    deviceId: number;
    from: Date;
    to: Date;
  }): Promise<TraccarPositionDto[]>;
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
    timeoutMs: Number.isInteger(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : 10_000,
  });
}

export function createTraccarClient(options: TraccarClientOptions): TraccarClient {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;

  const request = async (path: string): Promise<unknown> => {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (options.apiToken) headers.authorization = `Bearer ${options.apiToken}`;

    const response = await doFetch(`${baseUrl}${path}`, {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      throw new Error(`Traccar respondió ${response.status} en ${path}`);
    }
    return await response.json();
  };

  return {
    async listDevices(): Promise<TraccarDeviceDto[]> {
      const body = await request('/api/devices');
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

    async listPositions({ deviceId, from, to }): Promise<TraccarPositionDto[]> {
      const query = new URLSearchParams({
        deviceId: String(deviceId),
        from: from.toISOString(),
        to: to.toISOString(),
      });
      const body = await request(`/api/positions?${query.toString()}`);
      if (!Array.isArray(body)) {
        throw new Error('Traccar no devolvió una lista de posiciones.');
      }
      return body as TraccarPositionDto[];
    },
  };
}
