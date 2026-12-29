import type { Pool } from 'pg';
import {
  AppError,
  ERROR_CODES,
  type OrderMode,
  type OsrmOutcome,
  type OsrmService,
  type PlanStopInput,
  type ReserveShipmentsResponse,
  type TripPlan,
} from '@geokontrol/core';
import { withTransaction, type DbClient } from '../../db.js';
import type { OsrmClient } from '../../routing/osrm-client.js';
import {
  composePlan,
  isRoutableStop,
  serviceMinutesForStop,
  type CompositionStop,
} from '../plan.js';
import { reserveShipments } from '../reservations.js';
import { loadDispatchSettings, type DispatchSettings } from './catalogos.js';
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
