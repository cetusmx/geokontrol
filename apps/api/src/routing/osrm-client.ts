import type { OsrmOutcome, OsrmService, RoutePoint } from '@geokontrol/core';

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
  routeGeometry: RoutePoint[];
  httpStatus: number | null;
  incidentDetail: Record<string, unknown> | null;
}

interface OsrmRawGeometry {
  type?: unknown;
  coordinates?: unknown;
}

interface OsrmRawLeg {
  duration?: unknown;
  distance?: unknown;
}

interface OsrmRawRoute {
  duration?: unknown;
  distance?: unknown;
  geometry?: OsrmRawGeometry;
  legs?: OsrmRawLeg[];
}

interface OsrmRawResponse {
  code?: unknown;
  message?: unknown;
  routes?: OsrmRawRoute[];
  trips?: OsrmRawRoute[];
  waypoints?: Array<{
    distance?: unknown;
    waypoint_index?: unknown;
  }>;
}

export interface OsrmPlanPoint {
  lat: number;
  lng: number;
}

export interface OsrmPlanParams {
  /** `trip` optimiza el orden; `route` respeta la secuencia enviada (AD-22). */
  service: OsrmService;
  center: OsrmPlanPoint;
  stops: OsrmPlanPoint[];
}

export interface OsrmPlanLeg {
  durationSeconds: number;
  distanceMeters: number;
}

export interface OsrmPlanResult {
  outcome: OsrmOutcome;
  /** Índices de `stops` en el orden que se visitará; vacío si no hay ruta. */
  orderedStopIndexes: number[];
  /** Un tramo por arista de la secuencia, incluidos salida y regreso al centro. */
  legs: OsrmPlanLeg[];
  geometry: RoutePoint[];
  totalDurationSeconds: number | null;
  totalDistanceMeters: number | null;
  httpStatus: number | null;
  incidentDetail: Record<string, unknown> | null;
}

/** OSRM tiene un tope práctico de coordenadas por consulta. */
export const OSRM_MAX_PLAN_COORDINATES = 100;

function extractRouteGeometry(geometry: OsrmRawGeometry | undefined): RoutePoint[] {
  if (!geometry || geometry.type !== 'LineString' || !Array.isArray(geometry.coordinates)) {
    return [];
  }
  const points: RoutePoint[] = [];
  for (const coord of geometry.coordinates) {
    if (!Array.isArray(coord) || coord.length < 2) continue;
    const lng = coord[0];
    const lat = coord[1];
    if (
      typeof lat === 'number' &&
      Number.isFinite(lat) &&
      lat >= -90 &&
      lat <= 90 &&
      typeof lng === 'number' &&
      Number.isFinite(lng) &&
      lng >= -180 &&
      lng <= 180
    ) {
      points.push({ lat, lng });
    }
  }
  return points;
}

export function createOsrmClient(options: OsrmClientOptions) {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const fetchImpl = options.fetch ?? globalThis.fetch;

  interface OsrmFetchResult {
    response: Response | null;
    body: OsrmRawResponse | null;
    incidentDetail: Record<string, unknown> | null;
  }

  /**
   * Una sola lectura de OSRM con timeout: devuelve el cuerpo o el detalle del
   * incidente, sin lanzar nunca (AD-12: tres resultados nombrados).
   */
  async function fetchOsrm(url: string, extra: Record<string, unknown> = {}): Promise<OsrmFetchResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs);

    try {
      let response: Response;
      try {
        response = await fetchImpl(url, { method: 'GET', signal: controller.signal });
      } catch (err) {
        const isAbort =
          controller.signal.aborted ||
          (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError'));
        return {
          response: null,
          body: null,
          incidentDetail: {
            reason: isAbort ? 'timeout' : 'network_error',
            timeoutMs: options.timeoutMs,
            error: err instanceof Error ? err.message : String(err),
            ...extra,
          },
        };
      }

      try {
        const body = (await response.json()) as OsrmRawResponse;
        return { response, body, incidentDetail: null };
      } catch (err) {
        const isAbort =
          controller.signal.aborted ||
          (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError'));
        return {
          response,
          body: null,
          incidentDetail: isAbort
            ? {
                reason: 'timeout',
                timeoutMs: options.timeoutMs,
                httpStatus: response.status,
                error: err instanceof Error ? err.message : String(err),
                ...extra,
              }
            : { reason: 'invalid_json', httpStatus: response.status, ...extra },
        };
      }
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async route(
      params: OsrmRouteParams,
      routeOptions: { timeoutMs?: number } = {},
    ): Promise<OsrmRouteResult> {
      const timeoutMs =
        routeOptions.timeoutMs !== undefined && routeOptions.timeoutMs > 0
          ? Math.min(options.timeoutMs, routeOptions.timeoutMs)
          : options.timeoutMs;
      const url =
        `${baseUrl}/route/v1/driving/` +
        `${params.originLng},${params.originLat};${params.destLng},${params.destLat}` +
        `?overview=full&geometries=geojson&alternatives=false&steps=false` +
        `&radiuses=${options.originSnapRadiusM};${options.destSnapRadiusM}`;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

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
            routeGeometry: [],
            httpStatus: null,
            incidentDetail: {
              reason: isAbort ? 'timeout' : 'network_error',
              timeoutMs,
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
            routeGeometry: [],
            httpStatus: response.status,
            incidentDetail: isAbort
              ? {
                  reason: 'timeout',
                  timeoutMs,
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
          routeGeometry: [],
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
            routeGeometry: extractRouteGeometry(firstRoute?.geometry),
            httpStatus: response.status,
            incidentDetail: null,
          };
        }

        return {
          outcome: 'ruteo_no_disponible',
          etaSeconds: null,
          distanceMeters: null,
          snapDistanceMeters: null,
          routeGeometry: [],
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
        routeGeometry: [],
        httpStatus: response.status,
        incidentDetail: {
          reason: 'unexpected_osrm_response',
          httpStatus: response.status,
          osrmCode,
          osrmMessage: typeof body?.message === 'string' ? body.message : null,
        },
      };
    },

    /**
     * Planificación multiparada (AD-22). `trip` pide a OSRM el orden que
     * minimiza la duración con regreso al centro; `route` respeta exactamente
     * la secuencia recibida. Nunca lanza: mapea a los tres resultados (AD-12).
     */
    async plan(params: OsrmPlanParams): Promise<OsrmPlanResult> {
      const { service, center, stops } = params;

      const unavailable = (
        reason: string,
        extra: Record<string, unknown> = {},
        httpStatus: number | null = null,
      ): OsrmPlanResult => ({
        outcome: 'ruteo_no_disponible',
        orderedStopIndexes: [],
        legs: [],
        geometry: [],
        totalDurationSeconds: null,
        totalDistanceMeters: null,
        httpStatus,
        incidentDetail: { reason, ...extra },
      });

      if (stops.length === 0) {
        return unavailable('no_stops');
      }

      // `trip` sale del centro y regresa solo con roundtrip; `route` cierra la
      // secuencia con el centro como última coordenada (E02-REQ-12).
      const coordinates: OsrmPlanPoint[] =
        service === 'trip' ? [center, ...stops] : [center, ...stops, center];

      if (coordinates.length > OSRM_MAX_PLAN_COORDINATES) {
        return unavailable('too_many_coordinates', {
          coordinates: coordinates.length,
          max: OSRM_MAX_PLAN_COORDINATES,
        });
      }

      const path = coordinates.map((point) => `${point.lng},${point.lat}`).join(';');
      // Un radio por coordenada: 500 m en el centro y 2000 m en cada parada.
      const radiuses = coordinates
        .map((_, index) =>
          index === 0 || (service === 'route' && index === coordinates.length - 1)
            ? options.originSnapRadiusM
            : options.destSnapRadiusM,
        )
        .join(';');

      const url =
        service === 'trip'
          ? `${baseUrl}/trip/v1/driving/${path}?roundtrip=true&source=first` +
            `&overview=full&geometries=geojson&steps=false&radiuses=${radiuses}`
          : `${baseUrl}/route/v1/driving/${path}?overview=full&geometries=geojson` +
            `&alternatives=false&steps=false&radiuses=${radiuses}`;

      const fetched = await fetchOsrm(url, { service, coordinates: coordinates.length });
      if (!fetched.response || !fetched.body) {
        return {
          ...unavailable('osrm_unreachable', {}, fetched.response?.status ?? null),
          incidentDetail: fetched.incidentDetail ?? { reason: 'osrm_unreachable' },
        };
      }

      const { response, body } = fetched;
      const osrmCode = typeof body.code === 'string' ? body.code : null;

      if (
        (response.status === 200 || response.status === 400) &&
        (osrmCode === 'NoTrips' || osrmCode === 'NoRoute' || osrmCode === 'NoSegment')
      ) {
        return {
          outcome: 'fuera_de_cobertura',
          orderedStopIndexes: [],
          legs: [],
          geometry: [],
          totalDurationSeconds: null,
          totalDistanceMeters: null,
          httpStatus: response.status,
          incidentDetail: null,
        };
      }

      if (response.status !== 200 || osrmCode !== 'Ok') {
        return unavailable(
          'unexpected_osrm_response',
          {
            osrmCode,
            osrmMessage: typeof body.message === 'string' ? body.message : null,
            rejected: osrmCode !== null && /^(TooBig|Invalid)/.test(osrmCode),
          },
          response.status,
        );
      }

      const payload =
        (Array.isArray(body.trips) ? body.trips[0] : undefined) ??
        (Array.isArray(body.routes) ? body.routes[0] : undefined);
      const rawLegs = payload?.legs;
      if (!Array.isArray(rawLegs) || rawLegs.length !== stops.length + 1) {
        return unavailable(
          'malformed_ok_response',
          { detail: 'legs', legs: rawLegs?.length ?? null },
          response.status,
        );
      }

      const legs: OsrmPlanLeg[] = [];
      for (const rawLeg of rawLegs) {
        const duration = rawLeg?.duration;
        const distance = rawLeg?.distance;
        if (
          typeof duration !== 'number' ||
          !Number.isFinite(duration) ||
          duration < 0 ||
          typeof distance !== 'number' ||
          !Number.isFinite(distance) ||
          distance < 0
        ) {
          return unavailable(
            'malformed_ok_response',
            { detail: 'leg' },
            response.status,
          );
        }
        legs.push({
          durationSeconds: Math.round(duration),
          distanceMeters: Math.round(distance),
        });
      }

      let orderedStopIndexes: number[];
      if (service === 'trip') {
        const waypoints = Array.isArray(body.waypoints) ? body.waypoints : [];
        const positions = stops.map((_, index) => {
          const position = waypoints[index + 1]?.waypoint_index;
          return typeof position === 'number' && Number.isFinite(position) ? position : null;
        });
        if (positions.some((position) => position === null)) {
          return unavailable(
            'malformed_ok_response',
            { detail: 'waypoints' },
            response.status,
          );
        }
        orderedStopIndexes = stops
          .map((_, index) => ({ index, position: positions[index]! }))
          .sort((a, b) => a.position - b.position)
          .map((entry) => entry.index);
      } else {
        orderedStopIndexes = stops.map((_, index) => index);
      }

      // Un corredor vacío no sirve a E05/E08: se trata como ruteo no disponible.
      const geometry = extractRouteGeometry(payload?.geometry);
      if (geometry.length === 0) {
        return unavailable('empty_geometry', { detail: 'geometry' }, response.status);
      }

      return {
        outcome: 'ruta_disponible',
        orderedStopIndexes,
        legs,
        geometry,
        totalDurationSeconds: legs.reduce((sum, leg) => sum + leg.durationSeconds, 0),
        totalDistanceMeters: legs.reduce((sum, leg) => sum + leg.distanceMeters, 0),
        httpStatus: response.status,
        incidentDetail: null,
      };
    },
  };
}

export type OsrmClient = ReturnType<typeof createOsrmClient>;
