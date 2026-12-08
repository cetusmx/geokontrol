import type { OsrmOutcome } from '@geokontrol/core';

export interface OsrmClientOptions {
  baseUrl: string;
  originSnapRadiusM: number;
  destSnapRadiusM: number;
  timeoutMs: number;
  fetch?: typeof fetch;
}

export interface OsrmRouteParams {
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
}

export interface OsrmRouteResult {
  outcome: OsrmOutcome;
  etaSeconds: number | null;
  distanceMeters: number | null;
  snapDistanceMeters: number | null;
  httpStatus: number | null;
  incidentDetail: Record<string, unknown> | null;
}

interface OsrmRawResponse {
  code?: unknown;
  message?: unknown;
  routes?: Array<{
    duration?: unknown;
    distance?: unknown;
  }>;
  waypoints?: Array<{
    distance?: unknown;
  }>;
}

export function createOsrmClient(options: OsrmClientOptions) {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const fetchImpl = options.fetch ?? globalThis.fetch;

  return {
    async route(params: OsrmRouteParams): Promise<OsrmRouteResult> {
      const url =
        `${baseUrl}/route/v1/driving/` +
        `${params.originLng},${params.originLat};${params.destLng},${params.destLat}` +
        `?overview=false&alternatives=false&steps=false` +
        `&radiuses=${options.originSnapRadiusM};${options.destSnapRadiusM}`;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), options.timeoutMs);

      let response: Response;
      let body: OsrmRawResponse | null = null;
      try {
        try {
          response = await fetchImpl(url, {
            method: 'GET',
            signal: controller.signal,
          });
        } catch (err) {
          const isAbort =
            controller.signal.aborted ||
            (err instanceof Error &&
              (err.name === 'AbortError' || err.name === 'TimeoutError'));
          return {
            outcome: 'ruteo_no_disponible',
            etaSeconds: null,
            distanceMeters: null,
            snapDistanceMeters: null,
            httpStatus: null,
            incidentDetail: {
              reason: isAbort ? 'timeout' : 'network_error',
              timeoutMs: options.timeoutMs,
              error: err instanceof Error ? err.message : String(err),
            },
          };
        }

        try {
          body = (await response.json()) as OsrmRawResponse;
        } catch (err) {
          const isAbort =
            controller.signal.aborted ||
            (err instanceof Error &&
              (err.name === 'AbortError' || err.name === 'TimeoutError'));
          return {
            outcome: 'ruteo_no_disponible',
            etaSeconds: null,
            distanceMeters: null,
            snapDistanceMeters: null,
            httpStatus: response.status,
            incidentDetail: isAbort
              ? {
                  reason: 'timeout',
                  timeoutMs: options.timeoutMs,
                  httpStatus: response.status,
                  error: err instanceof Error ? err.message : String(err),
                }
              : {
                  reason: 'invalid_json',
                  httpStatus: response.status,
                },
          };
        }
      } finally {
        clearTimeout(timer);
      }

      const osrmCode = typeof body?.code === 'string' ? body.code : null;

      // OSRM returns NoRoute / NoSegment with HTTP 400 (real server) or HTTP 200 (some mocks).
      if (
        (response.status === 200 || response.status === 400) &&
        (osrmCode === 'NoRoute' || osrmCode === 'NoSegment')
      ) {
        return {
          outcome: 'fuera_de_cobertura',
          etaSeconds: null,
          distanceMeters: null,
          snapDistanceMeters: null,
          httpStatus: response.status,
          incidentDetail: null,
        };
      }

      if (response.status === 200 && osrmCode === 'Ok') {
        const firstRoute = Array.isArray(body?.routes) ? body.routes[0] : undefined;
        const duration = firstRoute?.duration;
        const distance = firstRoute?.distance;

        if (
          typeof duration === 'number' &&
          Number.isFinite(duration) &&
          duration >= 0 &&
          typeof distance === 'number' &&
          Number.isFinite(distance) &&
          distance >= 0
        ) {
          const destWaypointDistance = Array.isArray(body?.waypoints)
            ? body.waypoints[1]?.distance
            : undefined;
          const snapDistanceMeters =
            typeof destWaypointDistance === 'number' &&
            Number.isFinite(destWaypointDistance) &&
            destWaypointDistance >= 0
              ? Math.round(destWaypointDistance)
              : 0;

          return {
            outcome: 'ruta_disponible',
            etaSeconds: Math.round(duration),
            distanceMeters: Math.round(distance),
            snapDistanceMeters,
            httpStatus: response.status,
            incidentDetail: null,
          };
        }

        return {
          outcome: 'ruteo_no_disponible',
          etaSeconds: null,
          distanceMeters: null,
          snapDistanceMeters: null,
          httpStatus: response.status,
          incidentDetail: {
            reason: 'malformed_ok_response',
            httpStatus: response.status,
            osrmCode,
          },
        };
      }

      return {
        outcome: 'ruteo_no_disponible',
        etaSeconds: null,
        distanceMeters: null,
        snapDistanceMeters: null,
        httpStatus: response.status,
        incidentDetail: {
          reason: 'unexpected_osrm_response',
          httpStatus: response.status,
          osrmCode,
          osrmMessage: typeof body?.message === 'string' ? body.message : null,
        },
      };
    },
  };
}

export type OsrmClient = ReturnType<typeof createOsrmClient>;
