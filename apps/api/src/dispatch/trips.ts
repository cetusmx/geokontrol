import type { Pool } from 'pg';
import {
  AppError,
  ERROR_CODES,
  formatTripFolio,
  getTodayInTimezone,
  type CatalogAssistant,
  type CatalogFuelStation,
  type CatalogOperator,
  type CatalogUnit,
  type CatalogWarehouse,
  type CrewAvailability,
  type DispatchCatalogs,
  type DispatchEvent,
  type OrderMode,
  type OsrmOutcome,
  type OsrmService,
  type PlanStop,
  type PlanStopInput,
  type PlannedRoute,
  type ReserveShipmentsResponse,
  type RoutePoint,
  type StopType,
  type TripAssistant,
  type TripDetail,
  type TripListResponse,
  type TripPlan,
  type TripStop,
  type TripSummary,
  type StartByUnitResponse,
} from '@geokontrol/core';
import { withTransaction, type DbClient } from '../db.js';
import type { OsrmClient } from '../routing/osrm-client.js';
import { closeTrip, excludeTripVerdict, loadStoredVerdict } from '@geokontrol/telemetry';
import {
  composePlan,
  isRoutableStop,
  serviceMinutesForStop,
  type CompositionStop,
} from './plan.js';
import {
  DEFAULT_RESERVATION_MINUTES,
  lockLiveReservations,
  releaseDraftReservations,
  reserveShipments,
} from './reservations.js';

/** Estados que mantienen la unidad tomada por el índice parcial único. */
export const OPEN_TRIP_STATUSES = ['asignado', 'en_curso'] as const;

export const STOP_SERVICE_FALLBACK_MINUTES = 15;

export interface DispatchSettings {
  center: { lat: number; lng: number } | null;
  stopServiceMinutes: number;
  reservationMinutes: number;
}

interface CompanySettingsRow {
  dist_center_lat: string | null;
  dist_center_lng: string | null;
  stop_service_minutes: number | string | null;
  dispatch_reservation_minutes: number | string | null;
}

/**
 * Configuración de despacho de la fila única de empresa (AD-1): centro de
 * distribución, tiempo de servicio por parada y plazo de reserva.
 */
export async function loadDispatchSettings(client: DbClient): Promise<DispatchSettings> {
  const res = await client.query<CompanySettingsRow>(
    `SELECT dist_center_lat,
            dist_center_lng,
            stop_service_minutes,
            dispatch_reservation_minutes
     FROM company_settings
     WHERE id = 1`,
  );
  const row = res.rows[0];
  return {
    center:
      row && row.dist_center_lat !== null && row.dist_center_lng !== null
        ? { lat: Number(row.dist_center_lat), lng: Number(row.dist_center_lng) }
        : null,
    stopServiceMinutes:
      row?.stop_service_minutes === null || row?.stop_service_minutes === undefined
        ? STOP_SERVICE_FALLBACK_MINUTES
        : Number(row.stop_service_minutes),
    reservationMinutes:
      row?.dispatch_reservation_minutes === null ||
      row?.dispatch_reservation_minutes === undefined
        ? DEFAULT_RESERVATION_MINUTES
        : Number(row.dispatch_reservation_minutes),
  };
}

async function requireCenter(client: DbClient): Promise<{ lat: number; lng: number }> {
  const settings = await loadDispatchSettings(client);
  if (!settings.center) {
    throw new AppError(
      409,
      ERROR_CODES.DISTRIBUTION_CENTER_NOT_CONFIGURED,
      'El centro de distribución no está configurado.',
    );
  }
  return settings.center;
}

/**
 * Una sola llamada devuelve las cinco listas activas y los dos parámetros del
 * despacho (E02-REQ-18, E02-REQ-52).
 */
export async function loadCatalogs(client: DbClient): Promise<DispatchCatalogs> {
  const unitsRes = await client.query<{
    id: string;
    code: string;
    plate: string | null;
    is_active: boolean;
  }>(
    `SELECT id, code, plate, is_active
     FROM units
     WHERE is_active = true
     ORDER BY code ASC`,
  );
  const operatorsRes = await client.query<{
    id: string;
    full_name: string;
    phone: string | null;
    is_active: boolean;
  }>(
    `SELECT id, full_name, phone, is_active
     FROM operators
     WHERE is_active = true
     ORDER BY full_name ASC`,
  );
  const assistantsRes = await client.query<{
    id: string;
    full_name: string;
    is_active: boolean;
  }>(
    `SELECT id, full_name, is_active
     FROM assistants
     WHERE is_active = true
     ORDER BY full_name ASC`,
  );
  const fuelStationsRes = await client.query<{
    id: string;
    name: string;
    lat: string;
    lng: string;
    is_active: boolean;
  }>(
    `SELECT id, name, lat, lng, is_active
     FROM fuel_stations
     WHERE is_active = true
     ORDER BY name ASC`,
  );
  const warehousesRes = await client.query<{
    id: string;
    name: string;
    lat: string;
    lng: string;
    loading_minutes: number | string;
    is_active: boolean;
  }>(
    `SELECT id, name, lat, lng, loading_minutes, is_active
     FROM warehouses
     WHERE is_active = true
     ORDER BY name ASC`,
  );
  const settings = await loadDispatchSettings(client);

  const units: CatalogUnit[] = unitsRes.rows.map((row) => ({
    id: row.id,
    code: row.code,
    plate: row.plate,
    isActive: row.is_active,
  }));
  const operators: CatalogOperator[] = operatorsRes.rows.map((row) => ({
    id: row.id,
    fullName: row.full_name,
    phone: row.phone,
    isActive: row.is_active,
  }));
  const assistants: CatalogAssistant[] = assistantsRes.rows.map((row) => ({
    id: row.id,
    fullName: row.full_name,
    isActive: row.is_active,
  }));
  const fuelStations: CatalogFuelStation[] = fuelStationsRes.rows.map((row) => ({
    id: row.id,
    name: row.name,
    lat: Number(row.lat),
    lng: Number(row.lng),
    isActive: row.is_active,
  }));
  const warehouses: CatalogWarehouse[] = warehousesRes.rows.map((row) => ({
    id: row.id,
    name: row.name,
    lat: Number(row.lat),
    lng: Number(row.lng),
    loadingMinutes: Number(row.loading_minutes),
    isActive: row.is_active,
  }));

  return {
    units,
    operators,
    assistants,
    fuelStations,
    warehouses,
    settings: {
      stopServiceMinutes: settings.stopServiceMinutes,
      dispatchReservationMinutes: settings.reservationMinutes,
    },
  };
}

/**
 * Parada resuelta para planear y guardar: pin de `dispatch_shipments` para las
 * entregas y pin del catálogo para gasolinera y almacén (INV-12, E02-REQ-31,
 * E02-REQ-47). La comida no trae coordenadas ni referencia de catálogo.
 */
export interface ResolvedStop extends CompositionStop {
  shipmentIds: string[];
  deliveryPointId: string | null;
  fuelStationId: string | null;
  warehouseId: string | null;
}

/**
 * Valores congelados de una parada ya guardada (`AD-27`, `E09-REQ-18`): el
 * recálculo de un viaje existente reutiliza sus minutos. `lat`, `lng` y
 * `label` sólo los honran gasolinera y almacén; la entrega congela únicamente
 * sus minutos y resuelve pin, rótulo y envíos desde `dispatch_shipments`.
 */
export interface FrozenPlanStop {
  lat: number | null;
  lng: number | null;
  serviceMinutes: number;
  label: string | null;
}

interface ShipmentPinRow {
  id: string;
  delivery_point_id: string | null;
  lat: string;
  lng: string;
  customer_count: number | string;
}

interface FuelStationPinRow {
  id: string;
  name: string;
  lat: string;
  lng: string;
}

interface WarehousePinRow {
  id: string;
  name: string;
  lat: string;
  lng: string;
  loading_minutes: number | string;
}

/**
 * Resuelve cada parada del armado con los pines ya guardados: el envío desde
 * `dispatch_shipments`, la gasolinera y el almacén desde su catálogo o, cuando
 * el llamador aporta `frozenStops` (el recálculo automático de un viaje
 * guardado), desde los valores congelados de su parada (`AD-27`). De la
 * entrega se congela el tiempo de servicio; su pin y sus envíos siguen
 * saliendo de `dispatch_shipments` (`E09-REQ-18`, `E09-REQ-22`).
 * Nunca se geocodifica ni se aceptan coordenadas escritas a mano (E02-REQ-14,
 * E02-REQ-48, INV-12, E09-REQ-18).
 */
export async function resolvePlanStops(
  client: DbClient,
  options: {
    stops: PlanStopInput[];
    stopServiceMinutes: number;
    /** Minutos guardados por `clientId`, y pin de las paradas especiales. */
    frozenStops?: Map<string, FrozenPlanStop>;
  },
): Promise<ResolvedStop[]> {
  const seenShipments = new Set<string>();
  const fuelStationIds = new Set<string>();
  const warehouseIds = new Set<string>();
  const frozenStops = options.frozenStops ?? new Map<string, FrozenPlanStop>();

  for (const stop of options.stops) {
    if (stop.stopType === 'entrega') {
      if (!stop.shipmentIds || stop.shipmentIds.length === 0) {
        throw new AppError(
          400,
          ERROR_CODES.VALIDATION_ERROR,
          'La parada de entrega necesita al menos un envío.',
          { shipmentIds: ['Agrega el envío que se entrega en esta parada.'] },
        );
      }
      for (const shipmentId of stop.shipmentIds) {
        const normalized = shipmentId.toLowerCase();
        if (seenShipments.has(normalized)) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Un envío no puede aparecer en dos paradas del mismo viaje.',
            { shipmentIds: ['Quita el envío repetido de la secuencia.'] },
          );
        }
        seenShipments.add(normalized);
      }
      continue;
    }

    if (stop.stopType === 'gasolinera') {
      if (!stop.fuelStationId) {
        throw new AppError(
          400,
          ERROR_CODES.VALIDATION_ERROR,
          'La parada de gasolinera necesita una gasolinera del catálogo.',
          { fuelStationId: ['Elige la gasolinera; la parada no admite coordenadas escritas a mano.'] },
        );
      }
      if (!frozenStops.has(stop.clientId)) {
        fuelStationIds.add(stop.fuelStationId.toLowerCase());
      }
      continue;
    }

    if (stop.stopType === 'almacen') {
      if (!stop.warehouseId) {
        throw new AppError(
          409,
          ERROR_CODES.WAREHOUSE_NOT_CONFIGURED,
          'La parada de almacén necesita un almacén del catálogo.',
          { warehouseId: ['Elige el almacén; la parada no admite coordenadas escritas a mano.'] },
        );
      }
      if (!frozenStops.has(stop.clientId)) {
        warehouseIds.add(stop.warehouseId.toLowerCase());
      }
      continue;
    }

    // La comida no es punto de ruteo y no lleva coordenadas (E02-REQ-34).
  }

  const shipmentIds = [...seenShipments];
  const shipmentsRes = await client.query<ShipmentPinRow>(
    `SELECT s.id,
            s.delivery_point_id,
            s.lat,
            s.lng,
            (SELECT count(DISTINCT o.customer_id)
             FROM orders o
             WHERE o.shipment_id = s.id) AS customer_count
     FROM dispatch_shipments s
     WHERE s.id = ANY($1::uuid[])`,
    [shipmentIds],
  );
  const shipmentsById = new Map(shipmentsRes.rows.map((row) => [row.id, row]));

  const fuelStationsById = new Map<string, FuelStationPinRow>();
  if (fuelStationIds.size > 0) {
    const res = await client.query<FuelStationPinRow>(
      `SELECT id, name, lat, lng
       FROM fuel_stations
       WHERE id = ANY($1::uuid[])
         AND is_active = true`,
      [[...fuelStationIds]],
    );
    for (const row of res.rows) {
      fuelStationsById.set(row.id.toLowerCase(), row);
    }
  }

  const warehousesById = new Map<string, WarehousePinRow>();
  if (warehouseIds.size > 0) {
    const res = await client.query<WarehousePinRow>(
      `SELECT id, name, lat, lng, loading_minutes
       FROM warehouses
       WHERE id = ANY($1::uuid[])
         AND is_active = true`,
      [[...warehouseIds]],
    );
    for (const row of res.rows) {
      warehousesById.set(row.id.toLowerCase(), row);
    }
  }

  return options.stops.map((stop) => {
    const frozen = frozenStops.get(stop.clientId);

    if (stop.stopType === 'gasolinera') {
      if (frozen) {
        // El viaje guardado conserva su pin y sus minutos: editar o desactivar
        // la gasolinera del catálogo no mueve la parada (`E09-REQ-18`).
        return {
          clientId: stop.clientId,
          stopType: stop.stopType,
          lat: frozen.lat,
          lng: frozen.lng,
          label: stop.label ?? frozen.label ?? 'Gasolinera',
          serviceMinutes: frozen.serviceMinutes,
          customerCount: 0,
          shipmentIds: [],
          deliveryPointId: null,
          fuelStationId: stop.fuelStationId!,
          warehouseId: null,
        };
      }
      const station = fuelStationsById.get(stop.fuelStationId!.toLowerCase());
      if (!station) {
        throw new AppError(
          400,
          ERROR_CODES.VALIDATION_ERROR,
          'Selecciona una gasolinera activa del catálogo.',
          { fuelStationId: ['La gasolinera no existe o está inactiva.'] },
        );
      }
      return {
        clientId: stop.clientId,
        stopType: stop.stopType,
        lat: Number(station.lat),
        lng: Number(station.lng),
        // El rótulo lo compone el backend desde el catálogo.
        label: `Gasolinera · ${station.name}`,
        serviceMinutes: serviceMinutesForStop('gasolinera', {
          stopServiceMinutes: options.stopServiceMinutes,
        }),
        customerCount: 0,
        shipmentIds: [],
        deliveryPointId: null,
        fuelStationId: station.id,
        warehouseId: null,
      };
    }

    if (stop.stopType === 'almacen') {
      if (frozen) {
        return {
          clientId: stop.clientId,
          stopType: stop.stopType,
          lat: frozen.lat,
          lng: frozen.lng,
          label: stop.label ?? frozen.label ?? 'Almacén',
          serviceMinutes: frozen.serviceMinutes,
          customerCount: 0,
          shipmentIds: [],
          deliveryPointId: null,
          fuelStationId: null,
          warehouseId: stop.warehouseId!,
        };
      }
      const warehouse = warehousesById.get(stop.warehouseId!.toLowerCase());
      if (!warehouse) {
        throw new AppError(
          400,
          ERROR_CODES.VALIDATION_ERROR,
          'Selecciona un almacén activo del catálogo.',
          { warehouseId: ['El almacén no existe o está inactivo.'] },
        );
      }
      return {
        clientId: stop.clientId,
        stopType: stop.stopType,
        lat: Number(warehouse.lat),
        lng: Number(warehouse.lng),
        label: `Almacén · ${warehouse.name}`,
        serviceMinutes: serviceMinutesForStop('almacen', {
          stopServiceMinutes: options.stopServiceMinutes,
          warehouseLoadingMinutes: Number(warehouse.loading_minutes),
        }),
        customerCount: 0,
        shipmentIds: [],
        deliveryPointId: null,
        fuelStationId: null,
        warehouseId: warehouse.id,
      };
    }

    if (stop.stopType === 'comida') {
      return {
        clientId: stop.clientId,
        stopType: stop.stopType,
        lat: null,
        lng: null,
        label: 'Comida',
        serviceMinutes:
          frozen?.serviceMinutes ??
          serviceMinutesForStop('comida', {
            stopServiceMinutes: options.stopServiceMinutes,
          }),
        customerCount: 0,
        shipmentIds: [],
        deliveryPointId: null,
        fuelStationId: null,
        warehouseId: null,
      };
    }

    const ids = (stop.shipmentIds ?? []).map((id) => id.toLowerCase());
    const rows: ShipmentPinRow[] = [];
    for (const id of ids) {
      const row = shipmentsById.get(id);
      if (!row) {
        throw new AppError(404, ERROR_CODES.SHIPMENT_NOT_FOUND, 'Envío no encontrado.');
      }
      rows.push(row);
    }
    const first = rows[0]!;
    return {
      clientId: stop.clientId,
      stopType: stop.stopType,
      lat: Number(first.lat),
      lng: Number(first.lng),
      label: stop.label ?? null,
      // El recálculo automático conserva los minutos guardados de la entrega;
      // el alta y el replan explícito leen el parámetro vigente (E09-REQ-22).
      serviceMinutes:
        frozen?.serviceMinutes ??
        serviceMinutesForStop(stop.stopType, {
          stopServiceMinutes: options.stopServiceMinutes,
        }),
      customerCount: rows.reduce((sum, row) => sum + Number(row.customer_count), 0),
      shipmentIds: ids,
      deliveryPointId: first.delivery_point_id,
      fuelStationId: null,
      warehouseId: null,
    };
  });
}

function routeUnavailable(
  outcome: OsrmOutcome,
  incidentDetail: Record<string, unknown> | null = null,
): AppError {
  const error = new AppError(
    409,
    ERROR_CODES.ROUTE_UNAVAILABLE,
    outcome === 'fuera_de_cobertura'
      ? 'Ruteo no disponible: la ruta queda fuera de la cobertura del extracto.'
      : 'Ruteo no disponible: el servicio interno no respondió.',
  ) as AppError & {
    osrmOutcome?: OsrmOutcome;
    osrmIncidentDetail?: Record<string, unknown> | null;
  };
  error.osrmOutcome = outcome;
  error.osrmIncidentDetail = incidentDetail;
  return error;
}

/**
 * Deja rastro operativo cuando OSRM no respondió: es falla, no regla de negocio
 * (AD-12). `fuera_de_cobertura` es la frontera del servicio y no escribe.
 */
async function recordRouteIncident(
  pool: Pool,
  error: unknown,
  context: Record<string, unknown>,
): Promise<void> {
  const routeError = error as AppError & {
    osrmOutcome?: OsrmOutcome;
    osrmIncidentDetail?: Record<string, unknown> | null;
  };
  if (!(error instanceof AppError) || routeError.osrmOutcome !== 'ruteo_no_disponible') {
    return;
  }
  try {
    await pool.query(
      `INSERT INTO operational_incidents (incident_type, severity, detail)
       VALUES ('osrm_unavailable', 'high', $1::jsonb)`,
      [
        JSON.stringify({
          ...(routeError.osrmIncidentDetail ?? { reason: 'osrm_unavailable' }),
          ...context,
        }),
      ],
    );
  } catch {
    // El incidente es bitácora: nunca debe tapar el rechazo del guardado.
  }
}

/**
 * Remapea el orden de OSRM a la secuencia completa. OSRM solo recibió las
 * paradas con pin; la comida conserva el índice que le dio el supervisor y el
 * orden manual nunca se re-optimiza (AD-22, decisión del dueño 2026-12-10).
 */
function orderStops(
  stops: ResolvedStop[],
  orderedIndexes: number[],
  osrmService: OsrmService,
): ResolvedStop[] {
  if (osrmService === 'route') {
    return stops;
  }
  const routableIndexes = stops
    .map((stop, index) => (isRoutableStop(stop) ? index : -1))
    .filter((index) => index >= 0);
  const sorted = [...orderedIndexes].sort((a, b) => a - b);
  const isPermutation =
    sorted.length === routableIndexes.length &&
    sorted.every((value, index) => value === index);
  if (!isPermutation) {
    throw routeUnavailable('ruteo_no_disponible');
  }
  const orderedRoutable = orderedIndexes.map((index) => stops[routableIndexes[index]!]!);
  const routableSet = new Set(routableIndexes);
  let cursor = 0;
  return stops.map((stop, index) =>
    routableSet.has(index) ? orderedRoutable[cursor++]! : stop,
  );
}

export interface PreparedPlan {
  center: { lat: number; lng: number };
  stops: ResolvedStop[];
  settings: DispatchSettings;
}

export interface PlanOptions {
  actorId: string;
  stops: PlanStopInput[];
  orderMode: OrderMode;
  pivotShipmentId?: string;
  departureAt: Date;
  now?: Date;
  /**
   * Paradas de un viaje guardado con sus minutos congelados; el recálculo los
   * reutiliza en vez de releer el catálogo o el parámetro vigente
   * (`E09-REQ-18`, `E09-REQ-22`).
   */
  frozenStops?: Map<string, FrozenPlanStop>;
}

/** `TRIP_EMPTY` es una parada ausente, no un envío ausente (E02-REQ-33). */
export function tripEmptyRejection(): AppError {
  return new AppError(
    400,
    ERROR_CODES.TRIP_EMPTY,
    'El viaje no tiene paradas.',
    { stops: ['Agrega al menos una parada antes de guardar.'] },
  );
}

/**
 * Forma del viaje al guardar: sin entregas solo se admite la gasolinera como
 * única parada; con entregas, cualquier parada especial acompaña (E02-REQ-33).
 * Se evalúa al guardar para que el armado siga calculando planes mientras se
 * agregan paradas.
 */
export function assertTripShape(stops: PlanStopInput[]): void {
  const deliveries = stops.filter((stop) => stop.stopType === 'entrega').length;
  if (deliveries > 0) return;
  const fuelOnly = stops.length === 1 && stops[0]!.stopType === 'gasolinera';
  if (fuelOnly) return;
  throw new AppError(
    400,
    ERROR_CODES.STOP_TYPE_INVALID_FOR_TRIP,
    'Un viaje sin entregas solo admite la parada de gasolinera como única parada.',
    {
      stops: [
        'Agrega una entrega, o deja solo la gasolinera en el viaje de carga de combustible.',
      ],
    },
  );
}

/**
 * Primera mitad del cálculo: lee configuración y pines. Se ejecuta en su propia
 * transacción y **nunca** convive con la llamada a OSRM (INV-11).
 */
export async function preparePlan(
  client: DbClient,
  options: Pick<PlanOptions, 'stops' | 'pivotShipmentId' | 'frozenStops'>,
): Promise<PreparedPlan> {
  if (options.stops.length === 0) {
    throw tripEmptyRejection();
  }

  const settings = await loadDispatchSettings(client);
  if (!settings.center) {
    throw new AppError(
      409,
      ERROR_CODES.DISTRIBUTION_CENTER_NOT_CONFIGURED,
      'El centro de distribución no está configurado.',
    );
  }

  const stops = await resolvePlanStops(client, {
    stops: options.stops,
    stopServiceMinutes: settings.stopServiceMinutes,
    frozenStops: options.frozenStops,
  });

  if (options.pivotShipmentId) {
    const pivot = options.pivotShipmentId.toLowerCase();
    const included = stops.some((stop) => stop.shipmentIds.includes(pivot));
    if (!included) {
      // El pivote entra siempre; nunca se agrega ni se reserva desde el backend.
      throw new AppError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        'El envío pivote debe formar parte de la secuencia del armado.',
        { pivotShipmentId: ['Agrega el envío pivote antes de calcular el orden.'] },
      );
    }
  }

  return { center: settings.center, stops, settings };
}

export interface ComputedPlan {
  plan: TripPlan;
  stops: ResolvedStop[];
  osrmService: OsrmService;
}

/** Segunda mitad: OSRM fuera de la transacción y composición en un solo módulo. */
export async function planFromInputs(
  osrmClient: OsrmClient,
  prepared: PreparedPlan,
  options: { orderMode: OrderMode; departureAt: Date; now?: Date },
): Promise<ComputedPlan> {
  const osrmService: OsrmService = options.orderMode === 'propuesto' ? 'trip' : 'route';
  const routableStops = prepared.stops.filter(isRoutableStop);

  // Sin paradas ruteables (una comida como única parada) no se llama a OSRM:
  // el regreso es la salida más los servicios consumidos (E02-REQ-34).
  if (routableStops.length === 0) {
    const plan = composePlan({
      departureAt: options.departureAt,
      computedAt: options.now ?? new Date(),
      orderMode: options.orderMode,
      osrmService,
      stops: prepared.stops,
      legs: [],
      geometry: [],
    });
    return { plan, stops: prepared.stops, osrmService };
  }

  const result = await osrmClient.plan({
    service: osrmService,
    center: prepared.center,
    stops: routableStops.map((stop) => ({ lat: stop.lat, lng: stop.lng })),
  });

  if (result.outcome !== 'ruta_disponible') {
    throw routeUnavailable(
      result.outcome,
      result.incidentDetail
        ? { ...result.incidentDetail, httpStatus: result.httpStatus }
        : { httpStatus: result.httpStatus },
    );
  }

  const orderedStops = orderStops(prepared.stops, result.orderedStopIndexes, osrmService);

  const plan = composePlan({
    departureAt: options.departureAt,
    computedAt: options.now ?? new Date(),
    orderMode: options.orderMode,
    osrmService,
    stops: orderedStops,
    legs: result.legs,
    geometry: result.geometry,
  });

  return { plan, stops: orderedStops, osrmService };
}

/**
 * Calcula el plan completo: lectura en transacción, OSRM fuera de ella y
 * composición determinista (AD-22, AD-27).
 */
export async function computeTripPlan(
  pool: Pool,
  osrmClient: OsrmClient,
  options: PlanOptions,
): Promise<ComputedPlan> {
  const prepared = await withTransaction(pool, (client) => preparePlan(client, options));
  try {
    return await planFromInputs(osrmClient, prepared, options);
  } catch (error) {
    await recordRouteIncident(pool, error, {
      entity: 'trip_plan',
      actorId: options.actorId,
      orderMode: options.orderMode,
      stopCount: prepared.stops.length,
      plannedDepartureAt: options.departureAt.toISOString(),
    });
    throw error;
  }
}

/* ------------------------------------------------------------------ *
 * Guardado del viaje (E02-REQ-15, E02-REQ-28, E02-REQ-36, E02-REQ-41)
 * ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ *
 * Tripulación y ocupación (E02-REQ-37, E02-REQ-38, E02-REQ-40)
 * ------------------------------------------------------------------ */

export const MAX_TRIP_ASSISTANTS = 5;

export interface SaveTripAssistant {
  id: string;
  fullName: string;
}

interface OpenTripRow {
  id: string;
  trip_number: number | string;
  status: string;
}

/**
 * Viaje abierto que ocupa una unidad o un operador. Sin filtro de fecha: un
 * viaje sin cerrar de ayer sigue tomando la unidad (E02-REQ-38, E02-REQ-39).
 */
async function findOpenTrip(
  client: DbClient,
  column: 'unit_id' | 'operator_id',
  id: string,
  excludeTripId?: string,
): Promise<OpenTripRow | null> {
  const res = excludeTripId
    ? await client.query<OpenTripRow>(
        `SELECT id, trip_number, status
         FROM trips
         WHERE ${column} = $1
           AND id <> $2
           AND status IN ('asignado', 'en_curso')
         ORDER BY trip_number ASC
         LIMIT 1`,
        [id, excludeTripId],
      )
    : await client.query<OpenTripRow>(
        `SELECT id, trip_number, status
         FROM trips
         WHERE ${column} = $1
           AND status IN ('asignado', 'en_curso')
         ORDER BY trip_number ASC
         LIMIT 1`,
        [id],
      );
  return res.rows[0] ?? null;
}

function toCrewAvailabilityTrip(row: OpenTripRow | null): CrewAvailability['unit'] {
  if (!row) return null;
  return {
    tripId: row.id,
    tripNumber: Number(row.trip_number),
    status: row.status as NonNullable<CrewAvailability['unit']>['status'],
  };
}

/**
 * Ocupación pedida por la UI antes de guardar: el viaje abierto de la unidad y
 * del operador. Es una lectura propia del despacho (no está en el contrato de
 * la épica) y el guardado vuelve a decidir.
 */
export async function loadCrewAvailability(
  client: DbClient,
  options: { unitId?: string | null; operatorId?: string | null },
): Promise<CrewAvailability> {
  const unit = options.unitId
    ? await findOpenTrip(client, 'unit_id', options.unitId.toLowerCase())
    : null;
  const operator = options.operatorId
    ? await findOpenTrip(client, 'operator_id', options.operatorId.toLowerCase())
    : null;
  return {
    unit: toCrewAvailabilityTrip(unit),
    operator: toCrewAvailabilityTrip(operator),
  };
}

/**
 * Ayudantes activos en el orden pedido. El tope, el repetido y el inactivo se
 * rechazan aquí: un `CHECK`/`UNIQUE` de `trip_assistants` sería un 500.
 */
async function loadAssistantsForSave(
  client: DbClient,
  requestedIds: string[],
): Promise<SaveTripAssistant[]> {
  const ids = requestedIds.map((id) => id.toLowerCase());
  if (ids.length > MAX_TRIP_ASSISTANTS) {
    throw new AppError(
      400,
      ERROR_CODES.TRIP_TOO_MANY_ASSISTANTS,
      `Un viaje lleva como máximo ${MAX_TRIP_ASSISTANTS} ayudantes.`,
    );
  }
  if (new Set(ids).size !== ids.length) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      'Un ayudante no puede ir dos veces en el mismo viaje.',
      { assistantIds: ['Quita los ayudantes repetidos.'] },
    );
  }
  if (ids.length === 0) return [];

  const res = await client.query<{ id: string; full_name: string }>(
    `SELECT id, full_name
     FROM assistants
     WHERE id = ANY($1::uuid[])
       AND is_active = true`,
    [ids],
  );
  const byId = new Map(res.rows.map((row) => [row.id.toLowerCase(), row.full_name]));
  const unknown = ids.filter((id) => !byId.has(id));
  if (unknown.length > 0) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      'Selecciona ayudantes activos del catálogo.',
      { assistantIds: ['Uno o más ayudantes no existen o están inactivos.'] },
    );
  }
  // La posición es el índice de la lista enviada (E02-REQ-37).
  return ids.map((id) => ({ id, fullName: byId.get(id)! }));
}

export interface SaveTripOptions extends PlanOptions {
  draftId: string;
  unitId: string | null;
  operatorId: string | null;
  assistantIds: string[];
  confirmOperatorBusy: boolean;
  appTimezone: string;
  osrmClient: OsrmClient;
}

interface TripRow {
  id: string;
  trip_number: number | string;
  operational_date: string;
  status: string;
  start_source: string | null;
  planned_departure_at: Date | string;
  planned_return_at: Date | string | null;
  started_at: Date | string | null;
  closed_at: Date | string | null;
  cancelled_at: Date | string | null;
  unit_id: string;
  unit_code: string;
  unit_plate: string | null;
  unit_is_active: boolean;
  operator_id: string;
  operator_full_name: string;
  operator_phone: string | null;
  operator_is_active: boolean;
}

interface TripStopRow {
  id: string;
  sequence: number | string;
  stop_type: string;
  delivery_point_id: string | null;
  fuel_station_id: string | null;
  warehouse_id: string | null;
  label: string | null;
  lat: string | null;
  lng: string | null;
  service_minutes: number | string;
  eta_at: Date | string | null;
}

interface TripStopOrderRow {
  trip_stop_id: string;
  id: string;
  erp_folio: string;
  customer_id: string;
  customer_name_snapshot: string;
  delivery_address_snapshot: string;
  delivery_lat: string;
  delivery_lng: string;
  contact_phone: string;
  delivery_window_text: string;
  joint_delivery_group_id: string | null;
  probable_delivery_date: string;
  status: string;
  shipment_id: string | null;
}

interface PlannedRouteRow {
  order_mode: string;
  osrm_service: string;
  geometry: unknown;
  legs: unknown;
  total_duration_seconds: number | string;
  total_distance_meters: number | string;
  service_seconds: number | string;
  computed_at: Date | string;
}

interface DispatchEventRow {
  id: string;
  entity_type: string;
  entity_id: string;
  event_type: string;
  payload: unknown;
  author_id: string;
  created_at: Date | string;
}

interface StoredLeg {
  fromSequence: number | null;
  toSequence: number | null;
  durationSeconds: number;
  distanceMeters: number;
}

function iso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

function isUniqueViolation(error: unknown, constraint: string): boolean {
  const pgError = error as { code?: string; constraint?: string; detail?: string };
  if (pgError?.code !== '23505') return false;
  return (
    pgError.constraint === constraint ||
    (typeof pgError.detail === 'string' && pgError.detail.includes(constraint))
  );
}

async function loadTripRow(
  client: DbClient,
  tripId: string,
  forUpdate = false,
): Promise<TripRow> {
  const res = await client.query<TripRow>(
    `SELECT t.id,
            t.trip_number,
            t.operational_date::text AS operational_date,
            t.status,
            t.start_source,
            t.planned_departure_at,
            t.planned_return_at,
            t.started_at,
            t.closed_at,
            t.cancelled_at,
            u.id AS unit_id,
            u.code AS unit_code,
            u.plate AS unit_plate,
            u.is_active AS unit_is_active,
            o.id AS operator_id,
            o.full_name AS operator_full_name,
            o.phone AS operator_phone,
            o.is_active AS operator_is_active
     FROM trips t
     JOIN units u ON u.id = t.unit_id
     JOIN operators o ON o.id = t.operator_id
     WHERE t.id = $1
     ${forUpdate ? 'FOR UPDATE OF t' : ''}`,
    [tripId],
  );
  const row = res.rows[0];
  if (!row) {
    throw new AppError(404, ERROR_CODES.TRIP_NOT_FOUND, 'Viaje no encontrado.');
  }
  return row;
}

async function loadCurrentRoute(
  client: DbClient,
  tripId: string,
): Promise<PlannedRoute> {
  const currentRes = await client.query<PlannedRouteRow>(
    `SELECT order_mode,
            osrm_service,
            geometry,
            legs,
            total_duration_seconds,
            total_distance_meters,
            service_seconds,
            computed_at
     FROM trip_planned_routes
     WHERE trip_id = $1
       AND is_current = true`,
    [tripId],
  );
  // Respaldo: si la marca `is_current` quedara sin fila (una anulación o un
  // viaje antiguo), la versión más alta sigue siendo el plan vigente (AD-23).
  const res =
    currentRes.rows.length > 0
      ? currentRes
      : await client.query<PlannedRouteRow>(
          `SELECT order_mode,
                  osrm_service,
                  geometry,
                  legs,
                  total_duration_seconds,
                  total_distance_meters,
                  service_seconds,
                  computed_at
           FROM trip_planned_routes
           WHERE trip_id = $1
           ORDER BY version DESC
           LIMIT 1`,
          [tripId],
        );
  const row = res.rows[0];
  if (!row) {
    throw new AppError(
      500,
      ERROR_CODES.INTERNAL_ERROR,
      'El viaje no tiene una ruta planeada vigente.',
    );
  }

  const geometry = Array.isArray(row.geometry) ? (row.geometry as RoutePoint[]) : [];
  const storedLegs = Array.isArray(row.legs) ? (row.legs as StoredLeg[]) : [];
  const sequenceClientId = (sequence: number | null): string =>
    sequence === null ? 'center' : `stop-${sequence}`;

  return {
    orderMode: row.order_mode as PlannedRoute['orderMode'],
    osrmService: row.osrm_service as PlannedRoute['osrmService'],
    geometry,
    legs: storedLegs.map((leg) => ({
      fromStopClientId: sequenceClientId(leg.fromSequence ?? null),
      toStopClientId: sequenceClientId(leg.toSequence ?? null),
      durationSeconds: Number(leg.durationSeconds ?? 0),
      distanceMeters: Number(leg.distanceMeters ?? 0),
    })),
    totalDurationSeconds: Number(row.total_duration_seconds),
    totalDistanceMeters: Number(row.total_distance_meters),
    serviceSeconds: Number(row.service_seconds),
    computedAt: new Date(row.computed_at).toISOString(),
  };
}

/**
 * Detalle completo del viaje: tripulación, paradas con su orden, pedidos, ruta
 * vigente y bitácora; el `dueño` lo lee igual que el supervisor (E02-REQ-41).
 */
export async function loadTripDetail(client: DbClient, tripId: string): Promise<TripDetail> {
  const trip = await loadTripRow(client, tripId);
  const route = await loadCurrentRoute(client, tripId);

  const assistantsRes = await client.query<{
    assistant_id: string;
    full_name: string;
    position: number | string;
    is_active: boolean;
  }>(
    `SELECT ta.assistant_id, a.full_name, ta.position, a.is_active
     FROM trip_assistants ta
     JOIN assistants a ON a.id = ta.assistant_id
     WHERE ta.trip_id = $1
     ORDER BY ta.position ASC`,
    [tripId],
  );
  const assistants: TripAssistant[] = assistantsRes.rows.map((row) => ({
    assistantId: row.assistant_id,
    fullName: row.full_name,
    position: Number(row.position),
    // La baja del catálogo no borra la asignación: el detalle la declara para
    // que la corrección pueda quitarla (BUG-01).
    isActive: row.is_active,
  }));

  const stopsRes = await client.query<TripStopRow>(
    `SELECT id,
            sequence,
            stop_type,
            delivery_point_id,
            fuel_station_id,
            warehouse_id,
            label,
            lat,
            lng,
            service_minutes,
            eta_at
     FROM trip_stops
     WHERE trip_id = $1
     ORDER BY sequence ASC`,
    [tripId],
  );
  const stopIds = stopsRes.rows.map((row) => row.id);

  const ordersRes =
    stopIds.length === 0
      ? { rows: [] as TripStopOrderRow[] }
      : await client.query<TripStopOrderRow>(
          `SELECT tso.trip_stop_id,
                  o.id,
                  o.erp_folio,
                  o.customer_id,
                  o.customer_name_snapshot,
                  o.delivery_address_snapshot,
                  o.delivery_lat,
                  o.delivery_lng,
                  o.contact_phone,
                  o.delivery_window_text,
                  o.joint_delivery_group_id,
                  o.probable_delivery_date::text AS probable_delivery_date,
                  o.status,
                  o.shipment_id
           FROM trip_stop_orders tso
           JOIN orders o ON o.id = tso.order_id
           WHERE tso.trip_stop_id = ANY($1::uuid[])
           ORDER BY o.created_at ASC, o.id ASC`,
          [stopIds],
        );

  const ordersByStop = new Map<string, TripStopOrderRow[]>();
  for (const row of ordersRes.rows) {
    const list = ordersByStop.get(row.trip_stop_id);
    if (list) {
      list.push(row);
    } else {
      ordersByStop.set(row.trip_stop_id, [row]);
    }
  }

  const stops: TripStop[] = stopsRes.rows.map((row) => ({
    id: row.id,
    sequence: Number(row.sequence),
    stopType: row.stop_type as StopType,
    deliveryPointId: row.delivery_point_id,
    fuelStationId: row.fuel_station_id,
    warehouseId: row.warehouse_id,
    label: row.label,
    lat: row.lat === null ? null : Number(row.lat),
    lng: row.lng === null ? null : Number(row.lng),
    serviceMinutes: Number(row.service_minutes),
    etaAt: iso(row.eta_at),
    orders: (ordersByStop.get(row.id) ?? []).map((order) => ({
      id: order.id,
      erpFolio: order.erp_folio,
      customerId: order.customer_id,
      customerNameSnapshot: order.customer_name_snapshot,
      deliveryAddressSnapshot: order.delivery_address_snapshot,
      deliveryLat: Number(order.delivery_lat),
      deliveryLng: Number(order.delivery_lng),
      contactPhone: order.contact_phone,
      deliveryWindowText: order.delivery_window_text,
      jointDeliveryGroupId: order.joint_delivery_group_id,
      probableDeliveryDate: order.probable_delivery_date,
      status: order.status as TripStop['orders'][number]['status'],
    })),
    // Identidad del envío por parada: la edición reenvía la parada con ellos y
    // nunca vuelve a geocodificar (E02-REQ-23, INV-12).
    shipmentIds: [
      ...new Set(
        (ordersByStop.get(row.id) ?? [])
          .map((order) => order.shipment_id)
          .filter((value): value is string => value !== null),
      ),
    ],
  }));

  const eventsRes = await client.query<DispatchEventRow>(
    `SELECT id, entity_type, entity_id, event_type, payload, author_id, created_at
     FROM dispatch_events
     WHERE entity_type = 'trip'
       AND entity_id = $1
     ORDER BY created_at ASC, id ASC`,
    [tripId],
  );
  const auditEvents: DispatchEvent[] = eventsRes.rows.map((row) => ({
    id: row.id,
    entityType: row.entity_type as DispatchEvent['entityType'],
    entityId: row.entity_id,
    eventType: row.event_type as DispatchEvent['eventType'],
    payload:
      row.payload && typeof row.payload === 'object'
        ? (row.payload as Record<string, unknown>)
        : {},
    authorId: row.author_id,
    createdAt: new Date(row.created_at).toISOString(),
  }));

  const center = await requireCenter(client);

  const summary: TripSummary = {
    id: trip.id,
    tripNumber: Number(trip.trip_number),
    operationalDate: trip.operational_date,
    status: trip.status as TripSummary['status'],
    startSource: trip.start_source as TripSummary['startSource'],
    unit: {
      id: trip.unit_id,
      code: trip.unit_code,
      plate: trip.unit_plate,
      isActive: trip.unit_is_active,
    },
    operator: {
      id: trip.operator_id,
      fullName: trip.operator_full_name,
      phone: trip.operator_phone,
      isActive: trip.operator_is_active,
    },
    assistantCount: assistants.length,
    stopCount: stops.length,
    deliveryCount: stops.filter((stop) => stop.stopType === 'entrega').length,
    plannedDepartureAt: new Date(trip.planned_departure_at).toISOString(),
    plannedReturnAt: iso(trip.planned_return_at),
    startedAt: iso(trip.started_at),
    closedAt: iso(trip.closed_at),
    cancelledAt: iso(trip.cancelled_at),
    totalDurationSeconds: route.totalDurationSeconds,
    totalDistanceMeters: route.totalDistanceMeters,
  };

  return {
    trip: summary,
    crew: {
      unit: summary.unit,
      operator: summary.operator,
      assistants,
    },
    stops,
    plannedRoute: route,
    departureCenter: center,
    auditEvents,
  };
}

/**
 * Guarda una versión nueva de la ruta planeada: apaga la vigente anterior e
 * inserta la siguiente sin tocar los tramos ni la geometría ya guardados
 * (AD-23, INV-10). Un solo camino para el guardado y para cada recálculo.
 */
export async function insertRouteVersion(
  client: DbClient,
  options: {
    tripId: string;
    route: PlannedRoute;
    actorId: string;
    version?: number;
  },
): Promise<number> {
  await client.query(
    `UPDATE trip_planned_routes
     SET is_current = false
     WHERE trip_id = $1
       AND is_current`,
    [options.tripId],
  );

  let version = options.version;
  if (version === undefined) {
    const versionRes = await client.query<{ next_version: number | string }>(
      `SELECT coalesce(max(version), 0) + 1 AS next_version
       FROM trip_planned_routes
       WHERE trip_id = $1`,
      [options.tripId],
    );
    version = Number(versionRes.rows[0]?.next_version ?? 1);
  }

  // El plan ya usa los identificadores estables `center` / `stop-<n>`, los
  // mismos que expone el detalle guardado.
  const sequenceFromNodeId = (nodeId: string): number | null => {
    if (nodeId === 'center') return null;
    const match = /^stop-(\d+)$/.exec(nodeId);
    return match ? Number(match[1]) : null;
  };
  const storedLegs: StoredLeg[] = options.route.legs.map((leg) => ({
    fromSequence: sequenceFromNodeId(leg.fromStopClientId),
    toSequence: sequenceFromNodeId(leg.toStopClientId),
    durationSeconds: leg.durationSeconds,
    distanceMeters: leg.distanceMeters,
  }));

  await client.query(
    `INSERT INTO trip_planned_routes (
       trip_id, version, is_current, order_mode, osrm_service,
       geometry, legs, total_duration_seconds, total_distance_meters,
       service_seconds, computed_by, computed_at
     )
     VALUES ($1, $2, true, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9, $10, $11)`,
    [
      options.tripId,
      version,
      options.route.orderMode,
      options.route.osrmService,
      JSON.stringify(options.route.geometry),
      JSON.stringify(storedLegs),
      options.route.totalDurationSeconds,
      options.route.totalDistanceMeters,
      options.route.serviceSeconds,
      options.actorId,
      options.route.computedAt,
    ],
  );

  return version;
}

/** Acto manual del despacho con autor y hora en `dispatch_events`. */
export async function insertDispatchEvent(
  client: DbClient,
  options: {
    tripId: string;
    eventType: string;
    payload: Record<string, unknown>;
    authorId: string;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO dispatch_events (entity_type, entity_id, event_type, payload, author_id)
     VALUES ('trip', $1, $2, $3::jsonb, $4)`,
    [options.tripId, options.eventType, JSON.stringify(options.payload), options.authorId],
  );
}

/**
 * Traduce el choque del índice único de secuencias a su código: la restricción
 * es diferible y revienta al confirmar, así que se mapea al cerrar la
 * transacción (E02-REQ-23).
 */
async function runTripWrite<T>(
  pool: Pool,
  fn: Parameters<typeof withTransaction<T>>[1],
): Promise<T> {
  try {
    return await withTransaction(pool, fn);
  } catch (error) {
    if (isUniqueViolation(error, 'trip_stops_trip_sequence_key')) {
      throw new AppError(
        409,
        ERROR_CODES.STOP_SEQUENCE_CONFLICT,
        'La secuencia de paradas choca con otra ya guardada en el viaje.',
      );
    }
    throw error;
  }
}

/**
 * Guarda el viaje: OSRM primero, fuera de la transacción; después una sola
 * transacción con el orden de bloqueo folio → reservas → pedidos (AD-21, AD-24).
 */
export async function saveTrip(pool: Pool, options: SaveTripOptions): Promise<TripDetail> {
  if (!options.unitId || !options.operatorId) {
    throw new AppError(
      400,
      ERROR_CODES.TRIP_CREW_INCOMPLETE,
      'Falta la unidad o el operador para guardar el viaje.',
      { crew: ['Elige la unidad y el operador antes de guardar.'] },
    );
  }
  const unitId = options.unitId;
  const operatorId = options.operatorId;

  // La tripulación manda (E02-REQ-33): sin unidad u operador nada más se evalúa.
  const computed = await computeTripPlan(pool, options.osrmClient, options);
  // La forma se evalúa al guardar y después de resolver las referencias de
  // catálogo, así el almacén sin `warehouseId` gana con su propio código
  // (E02-REQ-48) y el armado sigue calculando planes mientras se agregan paradas.
  assertTripShape(options.stops);
  const requiredShipmentIds = [
    ...new Set(computed.stops.flatMap((stop) => stop.shipmentIds)),
  ];

  let tripId: string;
  try {
    tripId = await withTransaction(pool, async (client) => {
      const operationalDate = getTodayInTimezone(options.appTimezone, options.departureAt);

      // El folio es un consecutivo por fecha: el advisory lock serializa a dos
      // supervisores que guardan a la vez sin tabla de contadores.
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [operationalDate]);

      const reservationRows = await lockLiveReservations(client, requiredShipmentIds);
      const reservationByShipment = new Map(
        reservationRows.map((row) => [row.shipment_id, row]),
      );
      for (const shipmentId of requiredShipmentIds) {
        const reservation = reservationByShipment.get(shipmentId);
        if (!reservation) {
          throw new AppError(
            409,
            ERROR_CODES.DRAFT_EXPIRED,
            'La reserva del armado venció. Retoma el viaje para reservar los envíos otra vez.',
          );
        }
        if (reservation.supervisor_id !== options.actorId) {
          throw new AppError(
            409,
            ERROR_CODES.SHIPMENT_RESERVED,
            `El envío está reservado por ${reservation.supervisor_name}.`,
            { shipmentId: [`Reservado por ${reservation.supervisor_name}.`] },
          );
        }
      }

      const unitRes = await client.query<{ id: string; code: string }>(
        `SELECT id, code FROM units WHERE id = $1 AND is_active = true`,
        [unitId],
      );
      const unit = unitRes.rows[0];
      if (!unit) {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Selecciona una unidad activa.', {
          unitId: ['La unidad no existe o está inactiva.'],
        });
      }
      const operatorRes = await client.query<{ id: string; full_name: string }>(
        `SELECT id, full_name FROM operators WHERE id = $1 AND is_active = true`,
        [operatorId],
      );
      const operator = operatorRes.rows[0];
      if (!operator) {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Selecciona un operador activo.', {
          operatorId: ['El operador no existe o está inactivo.'],
        });
      }

      // La tripulación se valida antes del folio y de los pedidos: así el
      // rechazo por ayudante no deja rastro y no cambia el orden de las reglas
      // que ya ganan con su propio código (E02-REQ-37).
      const assistants = await loadAssistantsForSave(client, options.assistantIds);

      const numberRes = await client.query<{ next_number: number | string }>(
        `SELECT coalesce(max(trip_number), 0) + 1 AS next_number
         FROM trips
         WHERE operational_date = $1`,
        [operationalDate],
      );
      const tripNumber = Number(numberRes.rows[0]?.next_number ?? 1);

      // Los pedidos se bloquean por id ascendente; cualquiera que dejó de estar
      // `capturado` impide el guardado (E02-REQ-28).
      const orderRes = await client.query<{
        id: string;
        status: string;
        shipment_id: string;
      }>(
        `SELECT id, status, shipment_id
         FROM orders
         WHERE shipment_id = ANY($1::uuid[])
           AND status <> 'cancelado'
         ORDER BY id ASC
         FOR UPDATE`,
        [requiredShipmentIds],
      );
      const ordersByShipment = new Map<string, string[]>();
      for (const row of orderRes.rows) {
        if (row.status !== 'capturado') {
          throw new AppError(
            409,
            ERROR_CODES.SHIPMENT_CHANGED,
            'Un pedido del armado dejó de estar pendiente de despacho.',
          );
        }
        const list = ordersByShipment.get(row.shipment_id);
        if (list) {
          list.push(row.id);
        } else {
          ordersByShipment.set(row.shipment_id, [row.id]);
        }
      }
      for (const shipmentId of requiredShipmentIds) {
        if ((ordersByShipment.get(shipmentId) ?? []).length === 0) {
          throw new AppError(
            409,
            ERROR_CODES.SHIPMENT_CHANGED,
            'Un envío del armado ya no tiene pedidos pendientes de despacho.',
          );
        }
      }

      const tripRes = await client.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, created_by
         )
         VALUES ($1, $2, $3, $4, 'asignado', $5, $6, $7)
         RETURNING id`,
        [
          operationalDate,
          tripNumber,
          unitId,
          operatorId,
          computed.plan.departureAt,
          computed.plan.returnAt,
          options.actorId,
        ],
      );
      const tripIdValue = tripRes.rows[0]!.id;

      // El operador ocupado se avisa y se confirma; nunca se impide con un
      // índice (E02-REQ-40). Se excluye el viaje recién creado para no
      // encontrarse a sí mismo.
      const operatorOpenTrip = await findOpenTrip(
        client,
        'operator_id',
        operatorId,
        tripIdValue,
      );
      if (operatorOpenTrip && !options.confirmOperatorBusy) {
        throw new AppError(
          409,
          ERROR_CODES.TRIP_OPERATOR_BUSY,
          `${operator.full_name} ya va en un viaje abierto.`,
          {
            operatorName: [operator.full_name],
            conflictTripNumber: [formatTripFolio(Number(operatorOpenTrip.trip_number))],
          },
        );
      }
      const operatorBusyConfirmed = operatorOpenTrip !== null;
      const conflictTripNumber = operatorOpenTrip
        ? formatTripFolio(Number(operatorOpenTrip.trip_number))
        : null;

      for (const [index, assistant] of assistants.entries()) {
        await client.query(
          `INSERT INTO trip_assistants (trip_id, assistant_id, position)
           VALUES ($1, $2, $3)`,
          [tripIdValue, assistant.id, index + 1],
        );
      }

      const assignedOrderIds: string[] = [];
      const stopRows: Array<{
        sequence: number;
        stopType: StopType;
        deliveryPointId: string | null;
        fuelStationId: string | null;
        warehouseId: string | null;
        label: string | null;
        lat: number | null;
        lng: number | null;
        serviceMinutes: number;
        etaAt: string;
      }> = [];

      for (const [index, stop] of computed.stops.entries()) {
        const planStop: PlanStop | undefined = computed.plan.stops[index];
        if (!planStop) {
          throw new AppError(
            500,
            ERROR_CODES.INTERNAL_ERROR,
            'El plan calculado no coincide con la secuencia de paradas.',
          );
        }
        const stopRes = await client.query<{ id: string }>(
          `INSERT INTO trip_stops (
             trip_id, sequence, stop_type, delivery_point_id, fuel_station_id,
             warehouse_id, label, lat, lng, service_minutes, eta_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           RETURNING id`,
          [
            tripIdValue,
            index + 1,
            stop.stopType,
            stop.deliveryPointId,
            stop.fuelStationId,
            stop.warehouseId,
            stop.label,
            stop.lat,
            stop.lng,
            stop.serviceMinutes,
            planStop.etaAt,
          ],
        );
        const tripStopId = stopRes.rows[0]!.id;

        for (const shipmentId of stop.shipmentIds) {
          const orderIds = ordersByShipment.get(shipmentId) ?? [];
          for (const orderId of orderIds) {
            await client.query(
              `INSERT INTO trip_stop_orders (trip_stop_id, order_id)
               VALUES ($1, $2)`,
              [tripStopId, orderId],
            );
            assignedOrderIds.push(orderId);
          }
        }

        stopRows.push({
          sequence: index + 1,
          stopType: stop.stopType,
          deliveryPointId: stop.deliveryPointId,
          fuelStationId: stop.fuelStationId,
          warehouseId: stop.warehouseId,
          label: stop.label,
          lat: stop.lat,
          lng: stop.lng,
          serviceMinutes: stop.serviceMinutes,
          etaAt: planStop.etaAt,
        });
      }

      await client.query(
        `UPDATE orders
         SET status = 'asignado',
             updated_by = $2,
             updated_at = now()
         WHERE id = ANY($1::uuid[])`,
        [assignedOrderIds, options.actorId],
      );

      for (const orderId of assignedOrderIds) {
        await client.query(
          `INSERT INTO order_audit_events (order_id, event_type, payload, author_id)
           VALUES ($1, $2, $3::jsonb, $4)`,
          [
            orderId,
            'assigned',
            JSON.stringify({
              tripId: tripIdValue,
              tripNumber,
              operationalDate,
              plannedDepartureAt: computed.plan.departureAt,
              unitCode: unit.code,
              previousStatus: 'capturado',
            }),
            options.actorId,
          ],
        );
      }

      // Una versión inicial `v1` por el mismo camino que cada recálculo.
      await insertRouteVersion(client, {
        tripId: tripIdValue,
        route: computed.plan.route,
        actorId: options.actorId,
        version: 1,
      });

      await insertDispatchEvent(client, {
        tripId: tripIdValue,
        eventType: 'trip_created',
        payload: {
          tripNumber,
          operationalDate,
          stopCount: stopRows.length,
          shipmentIds: requiredShipmentIds,
          pivotShipmentId: options.pivotShipmentId ?? null,
          orderMode: computed.plan.route.orderMode,
          unitCode: unit.code,
          operatorName: operator.full_name,
          assistantIds: assistants.map((assistant) => assistant.id),
          operatorBusyConfirmed,
          conflictTripNumber,
          plannedDepartureAt: computed.plan.departureAt,
          totalDurationSeconds: computed.plan.route.totalDurationSeconds,
        },
        authorId: options.actorId,
      });

      await releaseDraftReservations(client, {
        draftId: options.draftId,
        supervisorId: options.actorId,
      });

      return tripIdValue;
    });
  } catch (error) {
    if (isUniqueViolation(error, 'trips_open_unit_uidx')) {
      const openRes = await pool.query<{ trip_number: number | string; code: string }>(
        `SELECT t.trip_number, u.code
         FROM trips t
         JOIN units u ON u.id = t.unit_id
         WHERE t.unit_id = $1
           AND t.status IN ('asignado', 'en_curso')
         LIMIT 1`,
        [unitId],
      );
      const open = openRes.rows[0];
      const unitCode = open?.code ?? '';
      const conflictTripNumber =
        open === undefined ? '' : formatTripFolio(Number(open.trip_number));
      throw new AppError(
        409,
        ERROR_CODES.TRIP_UNIT_BUSY,
        `La unidad ${unitCode} ya tiene un viaje sin cerrar.`,
        {
          unitCode: [unitCode],
          conflictTripNumber: [conflictTripNumber],
        },
      );
    }
    throw error;
  }

  return withTransaction(pool, (client) => loadTripDetail(client, tripId));
}

/* ------------------------------------------------------------------ *
 * Vida del viaje y cancelación (E02-REQ-23..30, E02-REQ-43..46)
 * ------------------------------------------------------------------ */

export interface ListTripsOptions {
  appTimezone: string;
  date?: string;
  status?: string;
  limit?: number;
  cursor?: string;
  now?: Date;
}

interface TripListRow extends TripRow {
  assistant_count: number | string;
  stop_count: number | string;
  delivery_count: number | string;
  total_duration_seconds: number | string | null;
  total_distance_meters: number | string | null;
}

/** Resumen del listado con los mismos campos que el detalle (E02-REQ-23). */
function toTripSummaryFromRow(row: TripListRow): TripSummary {
  return {
    id: row.id,
    tripNumber: Number(row.trip_number),
    operationalDate: row.operational_date,
    status: row.status as TripSummary['status'],
    startSource: row.start_source as TripSummary['startSource'],
    unit: {
      id: row.unit_id,
      code: row.unit_code,
      plate: row.unit_plate,
      isActive: row.unit_is_active,
    },
    operator: {
      id: row.operator_id,
      fullName: row.operator_full_name,
      phone: row.operator_phone,
      isActive: row.operator_is_active,
    },
    assistantCount: Number(row.assistant_count),
    stopCount: Number(row.stop_count),
    deliveryCount: Number(row.delivery_count),
    plannedDepartureAt: new Date(row.planned_departure_at).toISOString(),
    plannedReturnAt: iso(row.planned_return_at),
    startedAt: iso(row.started_at),
    closedAt: iso(row.closed_at),
    cancelledAt: iso(row.cancelled_at),
    totalDurationSeconds: Number(row.total_duration_seconds ?? 0),
    totalDistanceMeters: Number(row.total_distance_meters ?? 0),
  };
}

/**
 * Consecutivo del viaje que abre la página. Un cursor de otro viaje, de otra
 * fecha o de otro estado se rechaza: una página vacía se leería como «no hay
 * más» y el cliente perdería el resto del listado (E02-REQ-23).
 */
async function resolveCursorTripNumber(
  client: DbClient,
  cursor: string,
  filters: string[],
  params: unknown[],
): Promise<number> {
  const res = await client.query<{ trip_number: number | string }>(
    `SELECT t.trip_number
     FROM trips t
     WHERE ${filters.join(' AND ')} AND t.id = $${params.length + 1}`,
    [...params, cursor],
  );
  const row = res.rows[0];
  if (!row) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      'El cursor no corresponde a este listado: vuelve a empezar la paginación.',
      { cursor: ['cursor fuera de la fecha o el estado pedidos.'] },
    );
  }
  return Number(row.trip_number);
}

/**
 * Listado de viajes del día operativo con su folio, tripulación, paradas y
 * totales de la ruta vigente (E02-REQ-23). La llave del cursor es
 * `(operational_date, trip_number)`, así que la página siguiente empieza en el
 * consecutivo anterior al último de la página.
 */
export async function listTrips(
  client: DbClient,
  options: ListTripsOptions,
): Promise<TripListResponse> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const date =
    options.date ?? getTodayInTimezone(options.appTimezone, options.now ?? new Date());
  const params: unknown[] = [date];
  // El día operativo manda, pero un viaje abierto de un día anterior sigue
  // ocupando su unidad y debe poder verse y atenderse (E02-REQ-39, tablero).
  const filters = [`(t.operational_date = $1 OR t.status IN ('asignado', 'en_curso'))`];
  if (options.status) {
    params.push(options.status);
    filters.push(`t.status = $${params.length}`);
  }

  const countRes = await client.query<{ total: number | string }>(
    `SELECT count(*)::int AS total FROM trips t WHERE ${filters.join(' AND ')}`,
    [...params],
  );

  const pageFilters = [...filters];
  if (options.cursor) {
    params.push(await resolveCursorTripNumber(client, options.cursor, filters, params));
    pageFilters.push(`t.trip_number < $${params.length}`);
  }
  params.push(limit + 1);

  const res = await client.query<TripListRow>(
    `SELECT t.id,
            t.trip_number,
            t.operational_date::text AS operational_date,
            t.status,
            t.start_source,
            t.planned_departure_at,
            t.planned_return_at,
            t.started_at,
            t.closed_at,
            t.cancelled_at,
            u.id AS unit_id,
            u.code AS unit_code,
            u.plate AS unit_plate,
            u.is_active AS unit_is_active,
            o.id AS operator_id,
            o.full_name AS operator_full_name,
            o.phone AS operator_phone,
            o.is_active AS operator_is_active,
            (SELECT count(*)::int FROM trip_assistants ta WHERE ta.trip_id = t.id) AS assistant_count,
            (SELECT count(*)::int FROM trip_stops ts WHERE ts.trip_id = t.id) AS stop_count,
            (SELECT count(*)::int FROM trip_stops ts
              WHERE ts.trip_id = t.id AND ts.stop_type = 'entrega') AS delivery_count,
            r.total_duration_seconds,
            r.total_distance_meters
     FROM trips t
     JOIN units u ON u.id = t.unit_id
     JOIN operators o ON o.id = t.operator_id
     -- Mismo respaldo que loadCurrentRoute: si la marca is_current quedó sin
     -- fila, la versión más alta sigue siendo el plan vigente (AD-23), así que el
     -- listado no muestra totales en cero mientras el detalle sí los trae.
     LEFT JOIN LATERAL (
       SELECT pr.total_duration_seconds,
              pr.total_distance_meters
       FROM trip_planned_routes pr
       WHERE pr.trip_id = t.id
       ORDER BY pr.is_current DESC, pr.version DESC
       LIMIT 1
     ) r ON true
     WHERE ${pageFilters.join(' AND ')}
     ORDER BY t.trip_number DESC
     LIMIT $${params.length}`,
    params,
  );

  const rows = res.rows.slice(0, limit);
  return {
    items: rows.map(toTripSummaryFromRow),
    counts: { total: Number(countRes.rows[0]?.total ?? 0) },
    nextCursor: res.rows.length > limit ? (rows[rows.length - 1]?.id ?? null) : null,
  };
}

/* ------------------------------------------------------------------ *
 * Paradas guardadas: lectura y reemplazo
 * ------------------------------------------------------------------ */

interface TripOrderRow {
  order_id: string;
  trip_stop_id: string;
  sequence: number | string;
  status: string;
  shipment_id: string | null;
}

/** Pedidos del viaje con su parada y su envío; se bloquean cuando se escribe. */
async function loadTripOrderRows(
  client: DbClient,
  tripId: string,
  forUpdate = false,
): Promise<TripOrderRow[]> {
  const res = await client.query<TripOrderRow>(
    `SELECT tso.order_id,
            tso.trip_stop_id,
            ts.sequence,
            o.status,
            o.shipment_id
     FROM trip_stop_orders tso
     JOIN trip_stops ts ON ts.id = tso.trip_stop_id
     JOIN orders o ON o.id = tso.order_id
     WHERE ts.trip_id = $1
     ORDER BY ts.sequence ASC, o.id ASC
     ${forUpdate ? 'FOR UPDATE OF o' : ''}`,
    [tripId],
  );
  return res.rows;
}

interface TripStopWithCountRow extends TripStopRow {
  order_count: number | string;
}

async function loadTripStopRows(
  client: DbClient,
  tripId: string,
): Promise<TripStopWithCountRow[]> {
  const res = await client.query<TripStopWithCountRow>(
    `SELECT ts.id,
            ts.sequence,
            ts.stop_type,
            ts.delivery_point_id,
            ts.fuel_station_id,
            ts.warehouse_id,
            ts.label,
            ts.lat,
            ts.lng,
            ts.service_minutes,
            ts.eta_at,
            (SELECT count(*)::int FROM trip_stop_orders tso
              WHERE tso.trip_stop_id = ts.id) AS order_count
     FROM trip_stops ts
     WHERE ts.trip_id = $1
     ORDER BY ts.sequence ASC`,
    [tripId],
  );
  return res.rows;
}

/** Envíos por parada, sin repetir y sin nulos, para reenviar la parada. */
function shipmentsByStop(rows: TripOrderRow[], excludeOrderId?: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const row of rows) {
    if (excludeOrderId && row.order_id.toLowerCase() === excludeOrderId.toLowerCase()) continue;
    if (!row.shipment_id) continue;
    const list = map.get(row.trip_stop_id) ?? [];
    if (!list.includes(row.shipment_id)) list.push(row.shipment_id);
    map.set(row.trip_stop_id, list);
  }
  return map;
}

/** Parada guardada → entrada del cálculo, sin volver a geocodificar (INV-12). */
function planInputFromStop(
  stop: TripStopWithCountRow,
  shipmentIds: string[],
): PlanStopInput {
  const base = { clientId: `stop-${stop.sequence}`, label: stop.label ?? undefined };
  if (stop.stop_type === 'entrega') {
    return { ...base, stopType: 'entrega', shipmentIds };
  }
  if (stop.stop_type === 'gasolinera') {
    return { ...base, stopType: 'gasolinera', fuelStationId: stop.fuel_station_id ?? undefined };
  }
  if (stop.stop_type === 'almacen') {
    return { ...base, stopType: 'almacen', warehouseId: stop.warehouse_id ?? undefined };
  }
  return { ...base, stopType: 'comida' };
}

/** Pedidos por envío, para ligar cada parada nueva con los suyos. */
function ordersGroupedByShipment(
  rows: TripOrderRow[],
  excludeOrderId?: string,
): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const row of rows) {
    if (excludeOrderId && row.order_id.toLowerCase() === excludeOrderId.toLowerCase()) continue;
    if (!row.shipment_id) continue;
    const list = map.get(row.shipment_id) ?? [];
    list.push(row.order_id);
    map.set(row.shipment_id, list);
  }
  return map;
}

/**
 * Reescribe la secuencia del viaje con el plan calculado: las paradas viejas se
 * van con sus ligas (cascada) y las nuevas entran numeradas de 1 a n, en el
 * orden del plan, con sus minutos y su hora.
 */
async function replaceTripStops(
  client: DbClient,
  options: {
    tripId: string;
    stops: ResolvedStop[];
    plan: TripPlan;
    ordersByShipment: Map<string, string[]>;
  },
): Promise<void> {
  await client.query('DELETE FROM trip_stops WHERE trip_id = $1', [options.tripId]);

  for (const [index, stop] of options.stops.entries()) {
    const planStop = options.plan.stops[index];
    if (!planStop) {
      throw new AppError(
        500,
        ERROR_CODES.INTERNAL_ERROR,
        'El plan calculado no coincide con la secuencia de paradas.',
      );
    }
    const stopRes = await client.query<{ id: string }>(
      `INSERT INTO trip_stops (
         trip_id, sequence, stop_type, delivery_point_id, fuel_station_id,
         warehouse_id, label, lat, lng, service_minutes, eta_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id`,
      [
        options.tripId,
        index + 1,
        stop.stopType,
        stop.deliveryPointId,
        stop.fuelStationId,
        stop.warehouseId,
        stop.label,
        stop.lat,
        stop.lng,
        stop.serviceMinutes,
        planStop.etaAt,
      ],
    );
    const tripStopId = stopRes.rows[0]!.id;
    for (const shipmentId of stop.shipmentIds) {
      for (const orderId of options.ordersByShipment.get(shipmentId) ?? []) {
        await client.query(
          `INSERT INTO trip_stop_orders (trip_stop_id, order_id)
           VALUES ($1, $2)`,
          [tripStopId, orderId],
        );
      }
    }
  }
}

/**
 * Marca resueltos los avisos de cancelación pendientes de esos pedidos
 * (E02-REQ-43..45). El aviso se resuelve con autor y hora.
 */
export async function resolvePendingNotices(
  client: DbClient,
  orderIds: string[],
  actorId: string,
): Promise<number> {
  if (orderIds.length === 0) return 0;
  const res = await client.query(
    `UPDATE order_board_notices
     SET status = 'resolved',
         resolved_by = $2,
         resolved_at = now()
     WHERE order_id = ANY($1::uuid[])
       AND status = 'pending'
       AND notice_type = 'cancellation_requested'`,
    [orderIds, actorId],
  );
  return res.rowCount ?? 0;
}

/** Auditoría del pedido que deja el viaje y vuelve al mostrador o se cancela. */
async function auditOrderAssignmentCancelled(
  client: DbClient,
  options: {
    orderId: string;
    tripId: string;
    tripNumber: number;
    previousStatus: string;
    nextStatus: string;
    actorId: string;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO order_audit_events (order_id, event_type, payload, author_id)
     VALUES ($1, $2, $3::jsonb, $4)`,
    [
      options.orderId,
      'assignment_cancelled',
      JSON.stringify({
        tripId: options.tripId,
        tripNumber: options.tripNumber,
        previousStatus: options.previousStatus,
        nextStatus: options.nextStatus,
      }),
      options.actorId,
    ],
  );
}

/* ------------------------------------------------------------------ *
 * Edición de paradas y orden antes del arranque (E02-REQ-23)
 * ------------------------------------------------------------------ */

export interface UpdateTripStopsOptions {
  tripId: string;
  actorId: string;
  orderMode: OrderMode;
  stops: PlanStopInput[];
  departureAt?: Date;
  osrmClient: OsrmClient;
  appTimezone: string;
}

/**
 * Reemplaza paradas y orden de un viaje `asignado` con una versión nueva de la
 * ruta (AD-23). La edición no reserva envíos: los nuevos deben seguir
 * `capturado` y los retirados vuelven a `capturado` con auditoría.
 *
 * Es un replan intencional: resuelve otra vez el catálogo y el parámetro
 * vigente y no recibe `frozenStops`, a diferencia del recálculo automático de
 * `concludeCancellation` (`E09-REQ-18`, `E09-REQ-22`).
 */
export async function updateTripStops(
  pool: Pool,
  options: UpdateTripStopsOptions,
): Promise<TripDetail> {
  const current = await withTransaction(pool, (client) => loadTripRow(client, options.tripId));
  if (current.status !== 'asignado') {
    throw new AppError(
      409,
      ERROR_CODES.TRIP_NOT_EDITABLE_IN_STATUS,
      'Solo un viaje sin arrancar admite cambios de paradas u orden.',
    );
  }
  // La forma del viaje se mantiene al editar: sin entregas solo vale la
  // gasolinera como parada única (E02-REQ-33).
  assertTripShape(options.stops);
  const departureAt = options.departureAt ?? new Date(current.planned_departure_at);
  // La salida no puede mudar el viaje a otro día operativo: el folio, la lista y
  // el tablero quedarían desalineados (E02-REQ-23).
  if (getTodayInTimezone(options.appTimezone, departureAt) !== current.operational_date) {
    throw new AppError(
      409,
      ERROR_CODES.VALIDATION_ERROR,
      'La hora de salida debe seguir en el día operativo del viaje.',
    );
  }
  const computed = await computeTripPlan(pool, options.osrmClient, {
    actorId: options.actorId,
    stops: options.stops,
    orderMode: options.orderMode,
    departureAt,
  });

  await runTripWrite(pool, async (client) => {
    const trip = await loadTripRow(client, options.tripId, true);
    if (trip.status !== 'asignado') {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_NOT_EDITABLE_IN_STATUS,
        'El viaje dejó de estar asignado: ya no admite cambios.',
      );
    }
    const tripNumber = Number(trip.trip_number);
    // Mismo orden de bloqueo que el guardado: pedidos por id ascendente.
    await client.query(
      `SELECT o.id
       FROM orders o
       JOIN trip_stop_orders tso ON tso.order_id = o.id
       JOIN trip_stops ts ON ts.id = tso.trip_stop_id
       WHERE ts.trip_id = $1
       ORDER BY o.id ASC
       FOR UPDATE OF o`,
      [options.tripId],
    );
    const existing = await loadTripOrderRows(client, options.tripId, true);
    const requiredShipments = [
      ...new Set(computed.stops.flatMap((stop) => stop.shipmentIds)),
    ];
    const requiredSet = new Set(requiredShipments);
    const existingShipments = new Set(
      existing
        .map((row) => row.shipment_id)
        .filter((value): value is string => value !== null),
    );
    const newShipments = requiredShipments.filter((id) => !existingShipments.has(id));

    const ordersByShipment = new Map<string, string[]>();

    // Los envíos nuevos se toman de sus pedidos pendientes; la edición no reserva.
    if (newShipments.length > 0) {
      const res = await client.query<{ id: string; status: string; shipment_id: string }>(
        `SELECT id, status, shipment_id
         FROM orders
         WHERE shipment_id = ANY($1::uuid[])
           AND status <> 'cancelado'
         ORDER BY id ASC
         FOR UPDATE`,
        [newShipments],
      );
      for (const row of res.rows) {
        if (row.status !== 'capturado') {
          throw new AppError(
            409,
            ERROR_CODES.SHIPMENT_CHANGED,
            'Un envío agregado ya no está pendiente de despacho.',
          );
        }
        const list = ordersByShipment.get(row.shipment_id) ?? [];
        list.push(row.id);
        ordersByShipment.set(row.shipment_id, list);
      }
      for (const shipmentId of newShipments) {
        if ((ordersByShipment.get(shipmentId) ?? []).length === 0) {
          throw new AppError(
            409,
            ERROR_CODES.SHIPMENT_CHANGED,
            'Un envío agregado ya no tiene pedidos pendientes de despacho.',
          );
        }
      }
    }

    // Los envíos que se quedan conservan sus pedidos tal como estaban.
    const keptByShipment = ordersGroupedByShipment(existing).entries();
    for (const [shipmentId, orderIds] of keptByShipment) {
      if (!requiredSet.has(shipmentId)) continue;
      const list = ordersByShipment.get(shipmentId) ?? [];
      list.push(...orderIds);
      ordersByShipment.set(shipmentId, list);
    }

    const keptOrderIds = new Set([...ordersByShipment.values()].flat());
    const removed = existing.filter(
      (row) => !keptOrderIds.has(row.order_id) && row.status !== 'cancelado',
    );
    for (const row of removed) {
      if (row.status === 'cancelacion_solicitada') {
        throw new AppError(
          409,
          ERROR_CODES.SHIPMENT_CHANGED,
          'El pedido tiene una cancelación solicitada: conclúyela desde el tablero.',
        );
      }
      if (row.status !== 'asignado') {
        throw new AppError(
          409,
          ERROR_CODES.SHIPMENT_CHANGED,
          'Un pedido retirado dejó de estar asignado a este viaje.',
        );
      }
    }
    if (removed.length > 0) {
      const removedIds = removed.map((row) => row.order_id);
      await client.query(
        `UPDATE orders
         SET status = 'capturado',
             updated_by = $2,
             updated_at = now()
         WHERE id = ANY($1::uuid[])`,
        [removedIds, options.actorId],
      );
      for (const row of removed) {
        await auditOrderAssignmentCancelled(client, {
          orderId: row.order_id,
          tripId: options.tripId,
          tripNumber,
          previousStatus: row.status,
          nextStatus: 'capturado',
          actorId: options.actorId,
        });
      }
    }

    const assignedOrderIds = newShipments.flatMap(
      (shipmentId) => ordersByShipment.get(shipmentId) ?? [],
    );
    if (assignedOrderIds.length > 0) {
      await client.query(
        `UPDATE orders
         SET status = 'asignado',
             updated_by = $2,
             updated_at = now()
         WHERE id = ANY($1::uuid[])`,
        [assignedOrderIds, options.actorId],
      );
      for (const orderId of assignedOrderIds) {
        await client.query(
          `INSERT INTO order_audit_events (order_id, event_type, payload, author_id)
           VALUES ($1, 'assigned', $2::jsonb, $3)`,
          [
            orderId,
            JSON.stringify({
              tripId: options.tripId,
              tripNumber,
              operationalDate: trip.operational_date,
              plannedDepartureAt: computed.plan.departureAt,
              unitCode: trip.unit_code,
              previousStatus: 'capturado',
            }),
            options.actorId,
          ],
        );
      }
    }

    await replaceTripStops(client, {
      tripId: options.tripId,
      stops: computed.stops,
      plan: computed.plan,
      ordersByShipment,
    });

    await client.query(
      `UPDATE trips
       SET planned_departure_at = $2,
           planned_return_at = $3,
           updated_by = $4,
           updated_at = now()
       WHERE id = $1`,
      [
        options.tripId,
        computed.plan.departureAt,
        computed.plan.returnAt,
        options.actorId,
      ],
    );

    await insertRouteVersion(client, {
      tripId: options.tripId,
      route: computed.plan.route,
      actorId: options.actorId,
    });

    await insertDispatchEvent(client, {
      tripId: options.tripId,
      eventType: 'stops_updated',
      payload: {
        tripNumber,
        stopCount: computed.stops.length,
        orderMode: computed.plan.route.orderMode,
        plannedDepartureAt: computed.plan.departureAt,
        shipmentIds: requiredShipments,
        returnedOrderIds: removed.map((row) => row.order_id),
        assignedOrderIds,
        totalDurationSeconds: computed.plan.route.totalDurationSeconds,
      },
      authorId: options.actorId,
    });
  });

  return withTransaction(pool, (client) => loadTripDetail(client, options.tripId));
}

/* ------------------------------------------------------------------ *
 * Corrección de tripulación (E02-REQ-26, E02-REQ-27, INV-19)
 * ------------------------------------------------------------------ */

export interface UpdateTripCrewOptions {
  tripId: string;
  actorId: string;
  operatorId: string;
  assistantIds: string[];
  unitId?: string | null;
  reason?: string | null;
}

export interface CrewCorrectionStateError {
  statusCode: number;
  code: string;
  message: string;
}

/**
 * Regla de estado de la corrección de tripulación (E02 + extensión aditiva
 * E03-S5): abierto conserva E02; `cerrado` solo antes de congelar el veredicto
 * de E05; `cancelado` no admite corrección (E03-REQ-94, 97, 98).
 */
export function crewCorrectionStateError(
  status: string,
  verdictFrozen: boolean,
): CrewCorrectionStateError | null {
  if (status === 'asignado' || status === 'en_curso') return null;
  if (status === 'cerrado') {
    if (verdictFrozen) {
      return {
        statusCode: 409,
        code: ERROR_CODES.TRIP_VERDICT_FROZEN,
        message: 'El veredicto ya está congelado; la corrección de tripulación no está disponible.',
      };
    }
    return null;
  }
  return {
    statusCode: 409,
    code: ERROR_CODES.TRIP_NOT_EDITABLE_IN_STATUS,
    message: 'El viaje ya no admite corrección de tripulación.',
  };
}

/** La unidad se corrige nunca; no depende del estado del viaje (INV-19). */
export function crewCorrectionUnitError(
  tripUnitId: string,
  requestedUnitId: string | null | undefined,
): AppError | null {
  if (!requestedUnitId) return null;
  if (requestedUnitId.toLowerCase() === tripUnitId.toLowerCase()) return null;
  return new AppError(
    409,
    ERROR_CODES.TRIP_UNIT_IMMUTABLE,
    'La unidad del viaje no se puede cambiar.',
    { unitId: ['Corrige el operador o los ayudantes; la unidad queda como está.'] },
  );
}

/**
 * ¿La corrección cambia operador o conjunto de ayudantes? Normaliza UUID a
 * minúsculas y compara ayudantes como conjunto: el orden posicional no es un
 * cambio real y `reason` no decide (AD-90).
 */
export function crewCorrectionHasChange(
  current: { operatorId: string; assistantIds: readonly string[] },
  requested: { operatorId: string; assistantIds: readonly string[] },
): boolean {
  if (requested.operatorId.toLowerCase() !== current.operatorId.toLowerCase()) {
    return true;
  }
  const currentAssistants = new Set(
    current.assistantIds.map((id) => id.toLowerCase()),
  );
  const requestedAssistants = new Set(
    requested.assistantIds.map((id) => id.toLowerCase()),
  );
  if (currentAssistants.size !== requestedAssistants.size) return true;
  for (const id of requestedAssistants) {
    if (!currentAssistants.has(id)) return true;
  }
  return false;
}

export function buildCrewCorrectionPayload(options: {
  tripNumber: number;
  unitCode: string;
  previousOperator: { id: string; fullName: string };
  previousAssistants: Array<{ id: string; fullName: string }>;
  nextOperator: { id: string; fullName: string };
  nextAssistants: Array<{ id: string; fullName: string }>;
  reason: string | null;
}): Record<string, unknown> {
  return {
    tripNumber: options.tripNumber,
    unitCode: options.unitCode,
    previous: {
      operatorId: options.previousOperator.id,
      operatorFullName: options.previousOperator.fullName,
      assistantIds: options.previousAssistants.map((assistant) => assistant.id),
      assistantNames: options.previousAssistants.map((assistant) => assistant.fullName),
    },
    next: {
      operatorId: options.nextOperator.id,
      operatorFullName: options.nextOperator.fullName,
      assistantIds: options.nextAssistants.map((assistant) => assistant.id),
      assistantNames: options.nextAssistants.map((assistant) => assistant.fullName),
    },
    reason: options.reason,
  };
}

/** La persona se corrige; la unidad del viaje nunca cambia (AD-28). */
export async function updateTripCrew(
  pool: Pool,
  options: UpdateTripCrewOptions,
): Promise<TripDetail> {
  const operatorId = options.operatorId.toLowerCase();
  const assistantIds = options.assistantIds.map((id) => id.toLowerCase());
  const reason = options.reason?.trim() || null;

  if (assistantIds.length > MAX_TRIP_ASSISTANTS) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      `Un viaje lleva como máximo ${MAX_TRIP_ASSISTANTS} ayudantes.`,
      { assistantIds: [`Máximo ${MAX_TRIP_ASSISTANTS} ayudantes.`] },
    );
  }
  if (new Set(assistantIds).size !== assistantIds.length) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      'Un ayudante no puede ir dos veces en el mismo viaje.',
      { assistantIds: ['Quita los ayudantes repetidos.'] },
    );
  }

  await withTransaction(pool, async (client) => {
    const trip = await loadTripRow(client, options.tripId, true);
    const unitError = crewCorrectionUnitError(trip.unit_id, options.unitId);
    if (unitError) throw unitError;

    let verdictFrozen = false;
    if (trip.status === 'cerrado') {
      const verdict = await client.query<{ frozen_at: Date | string | null }>(
        `SELECT frozen_at
           FROM trip_verdicts
          WHERE trip_id = $1
          FOR SHARE`,
        [trip.id],
      );
      verdictFrozen = verdict.rows[0]?.frozen_at !== null && verdict.rows[0]?.frozen_at !== undefined;
    }
    const stateError = crewCorrectionStateError(trip.status, verdictFrozen);
    if (stateError) {
      throw new AppError(stateError.statusCode, stateError.code, stateError.message);
    }

    const previousRes = await client.query<{ assistant_id: string; full_name: string }>(
      `SELECT ta.assistant_id, a.full_name, ta.position
       FROM trip_assistants ta
       JOIN assistants a ON a.id = ta.assistant_id
       WHERE ta.trip_id = $1
       ORDER BY ta.position ASC`,
      [trip.id],
    );
    const hasChange = crewCorrectionHasChange(
      {
        operatorId: trip.operator_id,
        assistantIds: previousRes.rows.map((row) => row.assistant_id),
      },
      { operatorId, assistantIds },
    );
    if (!hasChange) {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_CREW_NO_CHANGE,
        'La tripulación solicitada es la misma que la vigente; no hay cambio que corregir.',
      );
    }

    const operatorRes = await client.query<{ id: string; full_name: string }>(
      `SELECT id, full_name FROM operators WHERE id = $1 AND is_active = true`,
      [operatorId],
    );
    const operator = operatorRes.rows[0];
    if (!operator) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Selecciona un operador activo.', {
        operatorId: ['El operador no existe o está inactivo.'],
      });
    }

    // El operador de otro viaje abierto se rechaza en viajes abiertos: la
    // corrección no tiene confirmación en línea y duplicarlo dejaría a un chofer
    // en dos viajes (E02-REQ-26, E02-REQ-40). Un viaje ya ocurrido (`cerrado`)
    // no lo bloquea: la persona pudo salir después en otro viaje (ADR OQ-6).
    if (trip.status !== 'cerrado') {
      const operatorBusy = await findOpenTrip(
        client,
        'operator_id',
        operatorId,
        trip.id,
      );
      if (operatorBusy) {
        throw new AppError(
          409,
          ERROR_CODES.TRIP_OPERATOR_BUSY,
          `${operator.full_name} ya va en otro viaje abierto.`,
          {
            operatorName: [operator.full_name],
            conflictTripNumber: [formatTripFolio(Number(operatorBusy.trip_number))],
          },
        );
      }
    }

    const assistants = await loadAssistantsForSave(client, assistantIds);

    await client.query('DELETE FROM trip_assistants WHERE trip_id = $1', [trip.id]);
    for (const [index, assistant] of assistants.entries()) {
      await client.query(
        `INSERT INTO trip_assistants (trip_id, assistant_id, position)
         VALUES ($1, $2, $3)`,
        [trip.id, assistant.id, index + 1],
      );
    }

    await client.query(
      `UPDATE trips
       SET operator_id = $2,
           updated_by = $3,
           updated_at = now()
       WHERE id = $1`,
      [trip.id, operatorId, options.actorId],
    );

    await insertDispatchEvent(client, {
      tripId: trip.id,
      eventType: 'crew_corrected',
      payload: buildCrewCorrectionPayload({
        tripNumber: Number(trip.trip_number),
        unitCode: trip.unit_code,
        previousOperator: {
          id: trip.operator_id,
          fullName: trip.operator_full_name,
        },
        previousAssistants: previousRes.rows.map((row) => ({
          id: row.assistant_id,
          fullName: row.full_name,
        })),
        nextOperator: { id: operator.id, fullName: operator.full_name },
        nextAssistants: assistants.map((assistant) => ({
          id: assistant.id,
          fullName: assistant.fullName,
        })),
        reason,
      }),
      authorId: options.actorId,
    });
  });

  return withTransaction(pool, (client) => loadTripDetail(client, options.tripId));
}

/* ------------------------------------------------------------------ *
 * Salida del viaje (E02-REQ-24, INV-3)
 * ------------------------------------------------------------------ */

export interface DepartTripOptions {
  tripId: string;
  actorId: string;
  occurredAt?: Date;
}

/** Salida registrada a mano: deja autor y hora en la bitácora (INV-3). */
export async function departTrip(pool: Pool, options: DepartTripOptions): Promise<TripDetail> {
  await withTransaction(pool, async (client) => {
    const trip = await loadTripRow(client, options.tripId, true);
    if (trip.status !== 'asignado') {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_NOT_STARTABLE,
        'El viaje ya arrancó o no está asignado.',
      );
    }
    const startedAt = options.occurredAt ?? new Date();
    await client.query(
      `UPDATE trips
       SET status = 'en_curso',
           started_at = $2,
           started_by = $3,
           start_source = 'manual',
           updated_by = $3,
           updated_at = now()
       WHERE id = $1`,
      [options.tripId, startedAt, options.actorId],
    );
    await insertDispatchEvent(client, {
      tripId: options.tripId,
      eventType: 'trip_started',
      payload: {
        tripNumber: Number(trip.trip_number),
        unitCode: trip.unit_code,
        source: 'manual',
        plannedDepartureAt: new Date(trip.planned_departure_at).toISOString(),
        startedAt: startedAt.toISOString(),
      },
      authorId: options.actorId,
    });
  });

  return withTransaction(pool, (client) => loadTripDetail(client, options.tripId));
}

/**
 * Costura interna `E05 → E02`: la unidad reportó su primer punto. Idempotente y
 * sin autor porque no hay persona detrás; la bitácora se reserva a los actos
 * manuales (AD-28, AD-26).
 */
export async function startTripByUnit(
  pool: Pool,
  options: { unitId: string; occurredAt: Date; appTimezone: string },
): Promise<StartByUnitResponse> {
  const today = getTodayInTimezone(options.appTimezone, options.occurredAt);
  return withTransaction(pool, async (client) => {
    const res = await client.query<{ id: string; trip_number: number | string; status: string }>(
      `SELECT id, trip_number, status
       FROM trips
       WHERE unit_id = $1
         AND status IN ('asignado', 'en_curso')
         AND operational_date = $2
       ORDER BY trip_number ASC
       LIMIT 1
       FOR UPDATE`,
      [options.unitId, today],
    );
    const trip = res.rows[0];
    if (!trip) return { trip: null, started: false };
    const ref = {
      tripId: trip.id,
      tripNumber: Number(trip.trip_number),
      status: trip.status as NonNullable<StartByUnitResponse['trip']>['status'],
    };
    if (trip.status === 'en_curso') {
      return { trip: ref, started: false };
    }

    await client.query(
      `UPDATE trips
       SET status = 'en_curso',
           started_at = $2,
           started_by = NULL,
           start_source = 'telemetria',
           updated_at = now()
       WHERE id = $1`,
      [trip.id, options.occurredAt],
    );
    return { trip: { ...ref, status: 'en_curso' }, started: true };
  });
}

/* ------------------------------------------------------------------ *
 * Cierre del viaje y exclusión del veredicto (E05-REQ-47..50, E05-REQ-57)
 * ------------------------------------------------------------------ */

export interface CloseTripManuallyOptions {
  tripId: string;
  actorId: string;
  /** Sin hora, el cierre usa la última entrada al corralón posterior al arranque o el reloj del backend. */
  closedAt?: Date;
  reason?: string | null;
}

/**
 * Cierre manual del viaje (`E05-REQ-48`).
 *
 * Delegado en `closeTrip` del paquete compartido: el cierre tiene **un solo
 * escritor** (`AD-37`) y aquí solo se aporta el autor y la validación de la
 * hora con la fila bloqueada. El viaje tiene que estar `en_curso`; el cierre
 * escribe la bitácora porque es un acto con persona detrás (`INV-5`).
 */
export async function closeTripManually(
  pool: Pool,
  options: CloseTripManuallyOptions,
): Promise<TripDetail> {
  await withTransaction(pool, async (client) => {
    await closeTrip(client, {
      tripId: options.tripId,
      closeSource: 'manual',
      closedAt: options.closedAt,
      closedBy: options.actorId,
      reason: options.reason ?? null,
    });
  });
  return withTransaction(pool, (client) => loadTripDetail(client, options.tripId));
}

export interface ExcludeTripOptions {
  tripId: string;
  actorId: string;
  reason: string;
}

/**
 * Exclusión manual del veredicto (`E05-REQ-57`).
 *
 * Solo un viaje `cerrado` se excluye: el que nunca terminó no tiene juicio que
 * excluir y el que se anuló ya se excluyó con razón `cancelado`. Un veredicto
 * **congelado** tampoco: su ventana de reconciliación venció y el juicio
 * guardado es historia (`INV-9`), así que la decisión responde `409` sin tocar
 * la fila. No cambia el estado del viaje —excluir no es cancelar— y la decisión
 * queda con autor, motivo y hora.
 */
export async function excludeTripFromVerdict(
  pool: Pool,
  options: ExcludeTripOptions,
): Promise<TripDetail> {
  await withTransaction(pool, async (client) => {
    const trip = await loadTripRow(client, options.tripId, true);
    if (trip.status !== 'cerrado') {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_NOT_EXCLUDABLE,
        'Solo un viaje cerrado se excluye del veredicto.',
      );
    }
    const stored = await loadStoredVerdict(client, options.tripId);
    if (stored !== null && stored.verdict !== 'excluido' && stored.frozenAt !== null) {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_NOT_EXCLUDABLE,
        'El veredicto del viaje ya está congelado: no se puede excluir.',
      );
    }
    const state = await excludeTripVerdict(client, {
      tripId: options.tripId,
      reason: options.reason,
      excludedBy: options.actorId,
    });
    // El `ON CONFLICT` vuelve a exigir que la fila no esté congelada: si otra
    // transacción la congeló en medio, la escritura no ocurrió y la respuesta no
    // puede decir que sí.
    if (state.verdict !== 'excluido') {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_NOT_EXCLUDABLE,
        'El veredicto del viaje ya está congelado: no se puede excluir.',
      );
    }
  });
  return withTransaction(pool, (client) => loadTripDetail(client, options.tripId));
}

/* ------------------------------------------------------------------ *
 * Anulación antes del arranque (E02-REQ-29, E02-REQ-30)
 * ------------------------------------------------------------------ */

export interface CancelTripOptions {
  tripId: string;
  actorId: string;
  reason?: string | null;
}

/**
 * Anula un viaje sin arrancar: los pedidos vuelven al mostrador, salvo el que
 * tiene una solicitud pendiente, que se cumple y queda `cancelado` con su aviso
 * resuelto (E02-REQ-29, decisión del dueño 2026-12-10).
 */
export async function cancelTrip(pool: Pool, options: CancelTripOptions): Promise<TripDetail> {
  await withTransaction(pool, async (client) => {
    const trip = await loadTripRow(client, options.tripId, true);
    if (trip.status !== 'asignado') {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_NOT_CANCELLABLE,
        'El viaje ya arrancó: se cierra al regreso.',
      );
    }
    // Los pedidos se bloquean por id ascendente, el mismo orden que usa el
    // guardado, para no cruzarse con otra escritura (AD-21).
    await client.query(
      `SELECT o.id
       FROM orders o
       JOIN trip_stop_orders tso ON tso.order_id = o.id
       JOIN trip_stops ts ON ts.id = tso.trip_stop_id
       WHERE ts.trip_id = $1
       ORDER BY o.id ASC
       FOR UPDATE OF o`,
      [options.tripId],
    );
    const rows = await loadTripOrderRows(client, options.tripId, true);
    // Un pedido en otro estado no se toca: devolverlo a `capturado` resucitaría
    // uno ya cancelado y la auditoría mentiría (E02-REQ-29).
    const unexpected = rows.filter(
      (row) => row.status !== 'asignado' && row.status !== 'cancelacion_solicitada',
    );
    if (unexpected.length > 0) {
      throw new AppError(
        409,
        ERROR_CODES.SHIPMENT_CHANGED,
        'Un pedido del viaje cambió de estado: vuelve a leerlo.',
      );
    }
    const returned = rows.filter((row) => row.status !== 'cancelacion_solicitada');
    const cancelled = rows.filter((row) => row.status === 'cancelacion_solicitada');

    if (returned.length > 0) {
      await client.query(
        `UPDATE orders
         SET status = 'capturado',
             updated_by = $2,
             updated_at = now()
         WHERE id = ANY($1::uuid[])`,
        [returned.map((row) => row.order_id), options.actorId],
      );
    }
    if (cancelled.length > 0) {
      await client.query(
        `UPDATE orders
         SET status = 'cancelado',
             cancelled_by = $2,
             cancelled_at = now(),
             updated_by = $2,
             updated_at = now()
         WHERE id = ANY($1::uuid[])`,
        [cancelled.map((row) => row.order_id), options.actorId],
      );
      await resolvePendingNotices(
        client,
        cancelled.map((row) => row.order_id),
        options.actorId,
      );
    }
    for (const row of rows) {
      await auditOrderAssignmentCancelled(client, {
        orderId: row.order_id,
        tripId: options.tripId,
        tripNumber: Number(trip.trip_number),
        previousStatus: row.status,
        nextStatus: row.status === 'cancelacion_solicitada' ? 'cancelado' : 'capturado',
        actorId: options.actorId,
      });
    }

    await client.query(
      `UPDATE trips
       SET status = 'cancelado',
           cancelled_at = now(),
           cancelled_by = $2,
           cancel_reason = $3,
           updated_by = $2,
           updated_at = now()
       WHERE id = $1`,
      [options.tripId, options.actorId, options.reason ?? null],
    );

    // Un viaje anulado no se juzga: su veredicto es `excluido` con razón
    // `cancelado` y autor nulo, porque la decisión no es de una persona sobre la
    // cobertura sino del hecho de que el viaje no ocurrió (`E05-REQ-57`).
    await excludeTripVerdict(client, {
      tripId: options.tripId,
      reason: 'cancelado',
      excludedBy: null,
    });

    await insertDispatchEvent(client, {
      tripId: options.tripId,
      eventType: 'trip_cancelled',
      payload: {
        tripNumber: Number(trip.trip_number),
        reason: options.reason ?? null,
        returnedOrderIds: returned.map((row) => row.order_id),
        cancelledOrderIds: cancelled.map((row) => row.order_id),
      },
      authorId: options.actorId,
    });
  });

  return withTransaction(pool, (client) => loadTripDetail(client, options.tripId));
}

/* ------------------------------------------------------------------ *
 * Cancelación solicitada desde mostrador (E02-REQ-43..46)
 * ------------------------------------------------------------------ */

export interface ConcludeCancellationOptions {
  tripId: string;
  actorId: string;
  orderId: string;
  reason?: string | null;
  osrmClient: OsrmClient;
}

/**
 * Retira el pedido de su parada y concluye la solicitud. Con el viaje
 * `asignado` recalcula desde el centro y versiona la ruta; con el viaje
 * `en_curso` conserva el plan vigente y las secuencias restantes (E02-REQ-46).
 */
export async function concludeCancellation(
  pool: Pool,
  options: ConcludeCancellationOptions,
): Promise<TripDetail> {
  const pre = await withTransaction(pool, async (client) => {
    const trip = await loadTripRow(client, options.tripId);
    if (trip.status !== 'asignado' && trip.status !== 'en_curso') {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_NOT_EDITABLE_IN_STATUS,
        'El viaje ya no admite la conclusión de una cancelación.',
      );
    }
    const rows = await loadTripOrderRows(client, options.tripId);
    const target = rows.find(
      (row) => row.order_id.toLowerCase() === options.orderId.toLowerCase(),
    );
    if (!target) {
      throw new AppError(
        404,
        ERROR_CODES.ORDER_NOT_IN_TRIP,
        'El pedido no pertenece a este viaje.',
      );
    }
    const stops = await loadTripStopRows(client, options.tripId);
    const route = await loadCurrentRoute(client, options.tripId);
    return { trip, rows, target, stops, route };
  });

  // Huella de paradas y pedidos: si otra escritura las movió entre la lectura y
  // el bloqueo, se rechaza y se vuelve a leer en lugar de pisar su cambio.
  const fingerprint = (rows: TripOrderRow[], stops: TripStopWithCountRow[]): string =>
    JSON.stringify({
      rows: rows
        .map((row) => `${row.order_id}:${row.trip_stop_id}:${row.status}`)
        .sort(),
      // Los minutos congelados son entrada del recálculo: si otra escritura los
      // mueve entre la lectura y el bloqueo, se rechaza en vez de pisarlos.
      stops: stops.map((stop) => `${stop.id}:${stop.sequence}:${Number(stop.service_minutes)}`),
    });
  const snapshot = fingerprint(pre.rows, pre.stops);

  if (pre.target.status !== 'cancelacion_solicitada') {
    throw new AppError(
      409,
      ERROR_CODES.SHIPMENT_CHANGED,
      'El pedido ya no tiene una cancelación solicitada pendiente.',
    );
  }

  const targetStop = pre.stops.find((stop) => stop.id === pre.target.trip_stop_id);
  if (!targetStop) {
    throw new AppError(404, ERROR_CODES.ORDER_NOT_IN_TRIP, 'El pedido no pertenece a este viaje.');
  }
  const stopIsOnlyThisOrder = Number(targetStop.order_count) <= 1;
  const remainingStops = stopIsOnlyThisOrder
    ? pre.stops.filter((stop) => stop.id !== targetStop.id)
    : pre.stops;
  const assignments = shipmentsByStop(pre.rows);
  const remainingOrdersByShipment = ordersGroupedByShipment(pre.rows, options.orderId);
  const remainingInputs = remainingStops.map((stop) =>
    planInputFromStop(stop, assignments.get(stop.id) ?? []),
  );
  // El recálculo reutiliza los minutos guardados de cada parada que permanece
  // (entrega incluida) y el pin de las especiales: ni el catálogo ni el
  // parámetro pueden cambiar sus minutos ni sus pines (AD-27, E09-REQ-18,
  // E09-REQ-22). La ruta sí se recompone y versiona porque la parada cancelada
  // desaparece (AD-23).
  const frozenStops = new Map<string, FrozenPlanStop>();
  for (const [index, stop] of remainingStops.entries()) {
    const input = remainingInputs[index]!;
    frozenStops.set(input.clientId, {
      lat: stop.lat === null ? null : Number(stop.lat),
      lng: stop.lng === null ? null : Number(stop.lng),
      serviceMinutes: Number(stop.service_minutes),
      label: stop.label,
    });
  }
  // Un viaje que se queda solo con paradas especiales no es válido: se anula
  // en lugar de persistir una forma que `saveTrip` nunca aceptaría (E02-REQ-33).
  let shapeValid = true;
  if (remainingInputs.length > 0) {
    try {
      assertTripShape(remainingInputs);
    } catch {
      shapeValid = false;
    }
  }
  const willCancelTrip = remainingStops.length === 0 || !shapeValid;

  let computed: ComputedPlan | null = null;
  if (pre.trip.status === 'asignado' && !willCancelTrip) {
    computed = await computeTripPlan(pool, options.osrmClient, {
      actorId: options.actorId,
      stops: remainingInputs,
      orderMode: pre.route.orderMode,
      departureAt: new Date(pre.trip.planned_departure_at),
      frozenStops,
    });
  }

  const tripNumber = Number(pre.trip.trip_number);
  let stopRemoved = stopIsOnlyThisOrder;
  let tripCancelled = false;

  await runTripWrite(pool, async (client) => {
    const trip = await loadTripRow(client, options.tripId, true);
    if (trip.status !== pre.trip.status) {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_NOT_EDITABLE_IN_STATUS,
        'El viaje cambió de estado: vuelve a leerlo.',
      );
    }
    const liveRows = await loadTripOrderRows(client, options.tripId);
    const liveStops = await loadTripStopRows(client, options.tripId);
    if (fingerprint(liveRows, liveStops) !== snapshot) {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_NOT_EDITABLE_IN_STATUS,
        'Los datos del viaje cambiaron mientras se atendía la cancelación: vuelve a leerlo.',
      );
    }
    const orderRes = await client.query<{ status: string }>(
      `SELECT status FROM orders WHERE id = $1 FOR UPDATE`,
      [options.orderId],
    );
    if (orderRes.rows[0]?.status !== 'cancelacion_solicitada') {
      throw new AppError(
        409,
        ERROR_CODES.SHIPMENT_CHANGED,
        'El pedido ya no tiene una cancelación solicitada pendiente.',
      );
    }

    if (trip.status === 'en_curso') {
      await client.query(
        `DELETE FROM trip_stop_orders
         WHERE trip_stop_id = $1
           AND order_id = $2`,
        [targetStop!.id, options.orderId],
      );
      const leftRes = await client.query<{ total: number | string }>(
        `SELECT count(*)::int AS total FROM trip_stop_orders WHERE trip_stop_id = $1`,
        [targetStop!.id],
      );
      if (Number(leftRes.rows[0]?.total ?? 0) === 0) {
        await client.query('DELETE FROM trip_stops WHERE id = $1', [targetStop!.id]);
        stopRemoved = true;
      }
    } else if (willCancelTrip) {
      await client.query('DELETE FROM trip_stops WHERE trip_id = $1', [options.tripId]);
      await client.query(
        `UPDATE trips
         SET status = 'cancelado',
             cancelled_at = now(),
             cancelled_by = $2,
             cancel_reason = $3,
             updated_by = $2,
             updated_at = now()
         WHERE id = $1`,
        [
          options.tripId,
          options.actorId,
          options.reason ??
            (remainingStops.length === 0
              ? 'Cancelación de la última parada del viaje.'
              : 'El viaje se quedó sin paradas de entrega.'),
        ],
      );
      tripCancelled = true;
      stopRemoved = true;
      // Mismo criterio que la anulación explícita: un viaje que se queda sin
      // paradas no ocurrió y su veredicto es `excluido` con razón `cancelado`.
      await excludeTripVerdict(client, {
        tripId: options.tripId,
        reason: 'cancelado',
        excludedBy: null,
      });
      await insertDispatchEvent(client, {
        tripId: options.tripId,
        eventType: 'trip_cancelled',
        payload: {
          tripNumber,
          reason:
            options.reason ??
            (remainingStops.length === 0
              ? 'Cancelación de la última parada del viaje.'
              : 'El viaje se quedó sin paradas de entrega.'),
          cause: remainingStops.length === 0 ? 'last_stop_cancelled' : 'no_delivery_stops',
        },
        authorId: options.actorId,
      });
    } else if (computed) {
      await replaceTripStops(client, {
        tripId: options.tripId,
        stops: computed.stops,
        plan: computed.plan,
        ordersByShipment: remainingOrdersByShipment,
      });
      await client.query(
        `UPDATE trips
         SET planned_return_at = $2,
             updated_by = $3,
             updated_at = now()
         WHERE id = $1`,
        [options.tripId, computed.plan.returnAt, options.actorId],
      );
      await insertRouteVersion(client, {
        tripId: options.tripId,
        route: computed.plan.route,
        actorId: options.actorId,
      });
    }

    await client.query(
      `UPDATE orders
       SET status = 'cancelado',
           cancelled_by = $2,
           cancelled_at = now(),
           updated_by = $2,
           updated_at = now()
       WHERE id = $1`,
      [options.orderId, options.actorId],
    );
    const noticeResolved = (await resolvePendingNotices(
      client,
      [options.orderId],
      options.actorId,
    )) > 0;
    const folioRes = await client.query<{ erp_folio: string }>(
      `SELECT erp_folio FROM orders WHERE id = $1`,
      [options.orderId],
    );
    const recalculation =
      trip.status === 'asignado' && remainingStops.length > 0 ? 'v+1' : 'ninguna';
    await auditOrderAssignmentCancelled(client, {
      orderId: options.orderId,
      tripId: options.tripId,
      tripNumber,
      previousStatus: 'cancelacion_solicitada',
      nextStatus: 'cancelado',
      actorId: options.actorId,
    });

    await insertDispatchEvent(client, {
      tripId: options.tripId,
      eventType: 'cancellation_concluded',
      payload: {
        tripNumber,
        orderId: options.orderId,
        erpFolio: folioRes.rows[0]?.erp_folio ?? null,
        tripStopId: targetStop!.id,
        sequence: Number(targetStop!.sequence),
        stopRemoved,
        tripCancelled,
        recalculation,
        noticeResolved,
        reason: options.reason ?? null,
      },
      authorId: options.actorId,
    });
  });

  return withTransaction(pool, (client) => loadTripDetail(client, options.tripId));
}

/** Reserva del armado desde la ruta: barre vencidas y usa el plazo de la empresa. */
export async function reserveDraftShipments(
  pool: Pool,
  options: {
    draftId: string;
    supervisorId: string;
    shipmentIds: string[];
  },
): Promise<ReserveShipmentsResponse> {
  return withTransaction(pool, async (client) => {
    const settings = await loadDispatchSettings(client);
    return reserveShipments(client, {
      draftId: options.draftId,
      supervisorId: options.supervisorId,
      shipmentIds: options.shipmentIds,
      reservationMinutes: settings.reservationMinutes,
    });
  });
}
