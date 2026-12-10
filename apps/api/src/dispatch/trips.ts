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
  type TripPlan,
  type TripStop,
  type TripSummary,
} from '@geokontrol/core';
import { withTransaction, type DbClient } from '../db.js';
import type { OsrmClient } from '../routing/osrm-client.js';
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
 * `dispatch_shipments`, la gasolinera y el almacén desde su catálogo. Nunca se
 * geocodifica ni se aceptan coordenadas escritas a mano (E02-REQ-14,
 * E02-REQ-48, INV-12).
 */
export async function resolvePlanStops(
  client: DbClient,
  options: { stops: PlanStopInput[]; stopServiceMinutes: number },
): Promise<ResolvedStop[]> {
  const seenShipments = new Set<string>();
  const fuelStationIds = new Set<string>();
  const warehouseIds = new Set<string>();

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
      fuelStationIds.add(stop.fuelStationId.toLowerCase());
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
      warehouseIds.add(stop.warehouseId.toLowerCase());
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
    if (stop.stopType === 'gasolinera') {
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
        serviceMinutes: serviceMinutesForStop('comida', {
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
      serviceMinutes: serviceMinutesForStop(stop.stopType, {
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
  options: Pick<PlanOptions, 'stops' | 'pivotShipmentId'>,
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

async function loadTripRow(client: DbClient, tripId: string): Promise<TripRow> {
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
     WHERE t.id = $1`,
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
  const res = await client.query<PlannedRouteRow>(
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
  }>(
    `SELECT ta.assistant_id, a.full_name, ta.position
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
                  o.status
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

      // El plan ya usa los identificadores estables `center` / `stop-<n>`, los
      // mismos que expone el detalle guardado.
      const sequenceFromNodeId = (nodeId: string): number | null => {
        if (nodeId === 'center') return null;
        const match = /^stop-(\d+)$/.exec(nodeId);
        return match ? Number(match[1]) : null;
      };
      const storedLegs: StoredLeg[] = computed.plan.route.legs.map((leg) => ({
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
         VALUES ($1, 1, true, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8, $9, $10)`,
        [
          tripIdValue,
          computed.plan.route.orderMode,
          computed.plan.route.osrmService,
          JSON.stringify(computed.plan.route.geometry),
          JSON.stringify(storedLegs),
          computed.plan.route.totalDurationSeconds,
          computed.plan.route.totalDistanceMeters,
          computed.plan.route.serviceSeconds,
          options.actorId,
          computed.plan.route.computedAt,
        ],
      );

      await client.query(
        `INSERT INTO dispatch_events (entity_type, entity_id, event_type, payload, author_id)
         VALUES ('trip', $1, 'trip_created', $2::jsonb, $3)`,
        [
          tripIdValue,
          JSON.stringify({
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
          }),
          options.actorId,
        ],
      );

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
