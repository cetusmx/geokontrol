import {
  AppError,
  ERROR_CODES,
  type OrderMode,
  type OsrmService,
  type PlannedRoute,
  type PlanStop,
  type RoutePoint,
  type StopType,
  type TripPlan,
} from '@geokontrol/core';

/** La comida suma una hora donde el supervisor la coloque (E02-REQ-34). */
export const MEAL_SERVICE_MINUTES = 60;
/** El PRD no declara tiempo de gasolinera: cero es un optimismo declarado. */
export const FUEL_SERVICE_MINUTES = 0;
/** Quince minutos por entrega cuando la empresa no fijó otro valor (E02-REQ-18). */
export const DEFAULT_STOP_SERVICE_MINUTES = 15;
/** Treinta minutos de carga cuando el almacén no trae otro valor (E02-REQ-51). */
export const DEFAULT_WAREHOUSE_LOADING_MINUTES = 30;

export interface StopServiceContext {
  /** `company_settings.stop_service_minutes` (E02-REQ-18). */
  stopServiceMinutes: number;
  /** `warehouses.loading_minutes` de la parada, si es de almacén (E02-REQ-51). */
  warehouseLoadingMinutes?: number | null;
}

/**
 * Tiempo de servicio congelado al armar: entrega desde la configuración de la
 * empresa, comida 60, almacén desde su catálogo y gasolinera 0 (AD-27).
 */
export function serviceMinutesForStop(
  stopType: StopType,
  context: StopServiceContext,
): number {
  switch (stopType) {
    case 'entrega':
      return context.stopServiceMinutes;
    case 'comida':
      return MEAL_SERVICE_MINUTES;
    case 'almacen':
      return context.warehouseLoadingMinutes ?? DEFAULT_WAREHOUSE_LOADING_MINUTES;
    case 'gasolinera':
      return FUEL_SERVICE_MINUTES;
    default:
      return 0;
  }
}

/**
 * Parada ya resuelta por el despacho, lista para componer el plan. `lat`/`lng`
 * son nulos en la comida: no es punto de ruteo y no lleva coordenadas
 * (E02-REQ-34).
 */
export interface CompositionStop {
  clientId: string;
  stopType: StopType;
  lat: number | null;
  lng: number | null;
  label: string | null;
  serviceMinutes: number;
  /** Clientes distintos en la parada; solo alimenta los totales. */
  customerCount: number;
}

export interface CompositionLeg {
  durationSeconds: number;
  distanceMeters: number;
}

export interface ComposePlanParams {
  departureAt: Date;
  computedAt: Date;
  orderMode: OrderMode;
  osrmService: OsrmService;
  /** Paradas en el orden definitivo (el que devolvió OSRM o el manual). */
  stops: CompositionStop[];
  /**
   * Un tramo por arista ruteable: salida, enlaces entre paradas con pin y
   * regreso al centro. Sin paradas ruteables llega vacío (`osrm-client.ts:354`).
   */
  legs: CompositionLeg[];
  geometry: RoutePoint[];
}

const CENTER_NODE = 'center';

/** Identificador estable de una parada en la ruta guardada y en el plan. */
export function stopNodeId(sequence: number): string {
  return `stop-${sequence}`;
}

/** Una parada sin pin no entra a OSRM ni consume un tramo (E02-REQ-34). */
export function isRoutableStop<T extends { lat: number | null; lng: number | null }>(
  stop: T,
): stop is T & { lat: number; lng: number } {
  return stop.lat !== null && stop.lng !== null;
}

function toIso(date: Date): string {
  return date.toISOString();
}

/**
 * Única composición del plan (AD-27):
 * `total_duration_seconds = Σ tramos OSRM + Σ service_minutes`, la hora de cada
 * parada acumula desde la salida y el regreso cierra la secuencia
 * (E02-REQ-12, E02-REQ-17, E02-REQ-19).
 *
 * La secuencia completa es la que manda: la comida se numera como una parada
 * más y consume su servicio en el punto donde el supervisor la coloque, pero no
 * abre tramo ni mueve el reloj de llegada (E02-REQ-34, E02-REQ-35).
 */
export function composePlan(params: ComposePlanParams): TripPlan {
  const { stops, legs } = params;
  const routableIndexes = stops
    .map((stop, index) => (isRoutableStop(stop) ? index : -1))
    .filter((index) => index >= 0);
  const routableSet = new Set(routableIndexes);
  const expectedLegs = routableIndexes.length === 0 ? 0 : routableIndexes.length + 1;
  if (legs.length !== expectedLegs) {
    throw new AppError(
      500,
      ERROR_CODES.INTERNAL_ERROR,
      'El plan recibido no tiene un tramo por arista ruteable de la secuencia.',
    );
  }

  const nodes = [
    CENTER_NODE,
    ...routableIndexes.map((index) => stopNodeId(index + 1)),
    CENTER_NODE,
  ];
  const serviceSeconds = stops.reduce(
    (sum, stop) => sum + Math.max(0, stop.serviceMinutes) * 60,
    0,
  );

  let cursorMs = params.departureAt.getTime();
  let legCursor = 0;
  const planStops: PlanStop[] = stops.map((stop, index) => {
    // Solo se recorre un tramo al llegar a una parada con pin; la comida se
    // alcanza en su posición y su servicio corre ahí mismo.
    if (routableSet.has(index)) {
      cursorMs += (legs[legCursor]?.durationSeconds ?? 0) * 1000;
      legCursor += 1;
    }
    const etaAt = new Date(cursorMs);
    cursorMs += Math.max(0, stop.serviceMinutes) * 60 * 1000;
    return {
      clientId: stop.clientId,
      stopType: stop.stopType,
      sequence: index + 1,
      lat: stop.lat,
      lng: stop.lng,
      label: stop.label,
      serviceMinutes: Math.max(0, stop.serviceMinutes),
      etaAt: toIso(etaAt),
    };
  });

  // El tramo que queda es el regreso al centro de distribución; sin paradas
  // ruteables el regreso es la salida más los servicios consumidos.
  cursorMs += (legs[legCursor]?.durationSeconds ?? 0) * 1000;
  const returnAt = new Date(cursorMs);

  const legsDurationSeconds = legs.reduce(
    (sum, leg) => sum + Math.max(0, leg.durationSeconds),
    0,
  );
  const legsDistanceMeters = legs.reduce(
    (sum, leg) => sum + Math.max(0, leg.distanceMeters),
    0,
  );
  const totalDurationSeconds = legsDurationSeconds + serviceSeconds;

  const routeLegs: PlannedRoute['legs'] = legs.map((leg, index) => ({
    fromStopClientId: nodes[index]!,
    toStopClientId: nodes[index + 1]!,
    durationSeconds: Math.max(0, leg.durationSeconds),
    distanceMeters: Math.max(0, leg.distanceMeters),
  }));

  const route: PlannedRoute = {
    orderMode: params.orderMode,
    osrmService: params.osrmService,
    geometry: params.geometry,
    legs: routeLegs,
    totalDurationSeconds,
    totalDistanceMeters: legsDistanceMeters,
    serviceSeconds,
    computedAt: toIso(params.computedAt),
  };

  return {
    departureAt: toIso(params.departureAt),
    returnAt: toIso(returnAt),
    stops: planStops,
    route,
    totals: {
      stops: stops.length,
      deliveries: stops.filter((stop) => stop.stopType === 'entrega').length,
      customers: stops.reduce((sum, stop) => sum + Math.max(0, stop.customerCount), 0),
      durationSeconds: totalDurationSeconds,
      distanceMeters: legsDistanceMeters,
    },
  };
}
