import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import {
  CancelTripRequestSchema,
  CloseTripRequestSchema,
  ConcludeCancellationRequestSchema,
  CrewAvailabilityQuerySchema,
  CrewAvailabilitySchema,
  DepartTripRequestSchema,
  DispatchBoardQuerySchema,
  DispatchBoardSchema,
  DraftIdParamsSchema,
  ExcludeTripRequestSchema,
  PlanDraftRequestSchema,
  ReserveShipmentsRequestSchema,
  ReserveShipmentsResponseSchema,
  ResolveOpenOrdersRequestSchema,
  ResolveOpenOrdersResponseSchema,
  SaveTripRequestSchema,
  StartByUnitRequestSchema,
  StartByUnitResponseSchema,
  TripDetailSchema,
  TripIdParamsSchema,
  TripListQuerySchema,
  TripListResponseSchema,
  TripPlanSchema,
  UpdateTripCrewRequestSchema,
  UpdateTripStopsRequestSchema,
} from '@geokontrol/core';
import { withTransaction } from '../db.js';
import type { OsrmClient } from '../routing/osrm-client.js';
import { loadDispatchBoard } from './board.js';
import { releaseDraftReservations } from './reservations.js';
import { startTripAndWarn, warnIfStartWasMute } from './start-trip.js';
import { computeTripPlan, reserveDraftShipments } from './trips/planificacion.js';
import {
  listTrips,
  loadCrewAvailability,
  loadTripDetail,
  saveTrip,
  updateTripStops,
} from './trips/guardado.js';
import { departTrip, updateTripCrew } from './trips/vida-viaje.js';
import {
  cancelTrip,
  closeTripManually,
  concludeCancellation,
  excludeTripFromVerdict,
} from './trips/cancelacion-cierre.js';
import { resolveOpenOrders } from './trips/resolver-abiertos.js';

export interface TripRoutesOptions {
  pool: Pool;
  osrmClient: OsrmClient;
  appTimezone: string;
}

/**
 * Armado de viaje (E02-S2): reservas con plazo, cálculo del plan y guardado con
 * tripulación. Toda escritura exige `supervisor`; el detalle lo lee el `dueño`.
 */
export async function tripRoutes(
  fastify: FastifyInstance,
  options: TripRoutesOptions,
): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.post(
    '/api/v1/dispatch/drafts/:draftId/reservations',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: DraftIdParamsSchema,
        body: ReserveShipmentsRequestSchema,
        response: { 200: ReserveShipmentsResponseSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      return reserveDraftShipments(options.pool, {
        draftId: request.params.draftId.toLowerCase(),
        supervisorId: actor.id,
        shipmentIds: request.body.shipmentIds.map((id) => id.toLowerCase()),
      });
    },
  );

  app.delete(
    '/api/v1/dispatch/drafts/:draftId/reservations',
    {
      config: { roles: ['supervisor'] },
      schema: { params: DraftIdParamsSchema },
    },
    async (request, reply) => {
      const actor = request.authUser!;
      await withTransaction(options.pool, (client) =>
        releaseDraftReservations(client, {
          draftId: request.params.draftId.toLowerCase(),
          supervisorId: actor.id,
        }),
      );
      return reply.status(204).send();
    },
  );

  app.post(
    '/api/v1/dispatch/drafts/:draftId/plan',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: DraftIdParamsSchema,
        body: PlanDraftRequestSchema,
        response: { 200: TripPlanSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      const computed = await computeTripPlan(options.pool, options.osrmClient, {
        actorId: actor.id,
        stops: request.body.stops,
        orderMode: request.body.orderMode,
        pivotShipmentId: request.body.pivotShipmentId,
        departureAt: new Date(request.body.departureAt),
      });
      return computed.plan;
    },
  );

  app.post(
    '/api/v1/dispatch/trips',
    {
      config: { roles: ['supervisor'] },
      schema: {
        body: SaveTripRequestSchema,
        response: { 201: TripDetailSchema },
      },
    },
    async (request, reply) => {
      const actor = request.authUser!;
      const detail = await saveTrip(options.pool, {
        actorId: actor.id,
        draftId: request.body.draftId.toLowerCase(),
        departureAt: new Date(request.body.departureAt),
        orderMode: request.body.orderMode,
        pivotShipmentId: request.body.pivotShipmentId,
        unitId: request.body.unitId ?? null,
        operatorId: request.body.operatorId ?? null,
        assistantIds: request.body.assistantIds ?? [],
        confirmOperatorBusy: request.body.confirmOperatorBusy ?? false,
        stops: request.body.stops,
        appTimezone: options.appTimezone,
        osrmClient: options.osrmClient,
      });
      return reply.status(201).send(detail);
    },
  );

  // Lectura propia del despacho para avisar la ocupación antes de guardar.
  // Está fuera del contrato adoptado de la épica: desvío consciente registrado
  // en la historia para que el dueño de la arquitectura lo incorpore.
  app.get(
    '/api/v1/dispatch/crew-availability',
    {
      config: { roles: ['supervisor'] },
      schema: {
        querystring: CrewAvailabilityQuerySchema,
        response: { 200: CrewAvailabilitySchema },
      },
    },
    async (request) => {
      return withTransaction(options.pool, (client) =>
        loadCrewAvailability(client, {
          unitId: request.query.unitId,
          operatorId: request.query.operatorId,
        }),
      );
    },
  );

  app.get(
    '/api/v1/dispatch/trips/:id',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        params: TripIdParamsSchema,
        response: { 200: TripDetailSchema },
      },
    },
    async (request) => {
      return withTransaction(options.pool, (client) =>
        loadTripDetail(client, request.params.id.toLowerCase()),
      );
    },
  );

  /* ---------------------------------------------------------------- *
   * Vida del viaje y cancelación (E02-REQ-23..30, E02-REQ-43..46)
   * ---------------------------------------------------------------- */

  app.get(
    '/api/v1/dispatch/trips',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        querystring: TripListQuerySchema,
        response: { 200: TripListResponseSchema },
      },
    },
    async (request) => {
      return withTransaction(options.pool, (client) =>
        listTrips(client, {
          appTimezone: options.appTimezone,
          date: request.query.date,
          status: request.query.status,
          limit: request.query.limit,
          cursor: request.query.cursor,
        }),
      );
    },
  );

  app.patch(
    '/api/v1/dispatch/trips/:id/stops',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: TripIdParamsSchema,
        body: UpdateTripStopsRequestSchema,
        response: { 200: TripDetailSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      return updateTripStops(options.pool, {
        tripId: request.params.id.toLowerCase(),
        actorId: actor.id,
        orderMode: request.body.orderMode,
        stops: request.body.stops,
        departureAt: request.body.departureAt ? new Date(request.body.departureAt) : undefined,
        osrmClient: options.osrmClient,
        appTimezone: options.appTimezone,
      });
    },
  );

  app.patch(
    '/api/v1/dispatch/trips/:id/crew',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: TripIdParamsSchema,
        body: UpdateTripCrewRequestSchema,
        response: { 200: TripDetailSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      return updateTripCrew(options.pool, {
        tripId: request.params.id.toLowerCase(),
        actorId: actor.id,
        operatorId: request.body.operatorId.toLowerCase(),
        assistantIds: (request.body.assistantIds ?? []).map((id) => id.toLowerCase()),
        unitId: request.body.unitId?.toLowerCase(),
        reason: request.body.reason ?? null,
      });
    },
  );

  app.post(
    '/api/v1/dispatch/trips/:id/depart',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: TripIdParamsSchema,
        body: DepartTripRequestSchema,
        response: { 200: TripDetailSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      const occurredAt = request.body?.occurredAt ? new Date(request.body.occurredAt) : undefined;
      const detail = await departTrip(options.pool, {
        tripId: request.params.id.toLowerCase(),
        actorId: actor.id,
        occurredAt,
      });

      // El arranque manual también puede ocurrir con la unidad muda: el aviso
      // es de E05 y se evalúa después del commit de E02 (INV-3). Se usa el
      // viaje que E02 acaba de arrancar, no una búsqueda por fecha operativa,
      // para no perderlo cuando la salida cruza la medianoche. Un fallo al
      // abrir el aviso no puede convertir en error una salida que ya ocurrió.
      const startedAt = detail.trip.startedAt;
      if (startedAt !== null) {
        try {
          await warnIfStartWasMute(options.pool, {
            tripId: detail.trip.id,
            unitId: detail.crew.unit.id,
            occurredAt: new Date(startedAt),
          });
        } catch (error) {
          request.log.error({ err: error, tripId: detail.trip.id }, 'start trip warning failed');
        }
      }
      return detail;
    },
  );

  app.post(
    '/api/v1/dispatch/trips/:id/close',
    {
      // Solo el supervisor cierra: es una decisión con autor y hora (AD-14).
      config: { roles: ['supervisor'] },
      schema: {
        params: TripIdParamsSchema,
        body: CloseTripRequestSchema,
        response: { 200: TripDetailSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      const closedAt = request.body?.closedAt ? new Date(request.body.closedAt) : undefined;
      return closeTripManually(options.pool, {
        tripId: request.params.id.toLowerCase(),
        actorId: actor.id,
        closedAt,
        reason: request.body?.reason ?? null,
      });
    },
  );

  app.post(
    '/api/v1/dispatch/trips/:id/exclude',
    {
      // La exclusión del veredicto es una decisión, no un borrado: supervisor,
      // solo sobre un viaje cerrado y con motivo obligatorio (E05-REQ-57).
      config: { roles: ['supervisor'] },
      schema: {
        params: TripIdParamsSchema,
        body: ExcludeTripRequestSchema,
        response: { 200: TripDetailSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      return excludeTripFromVerdict(options.pool, {
        tripId: request.params.id.toLowerCase(),
        actorId: actor.id,
        reason: request.body.reason,
      });
    },
  );

  app.post(
    '/api/v1/dispatch/trips/:id/cancel',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: TripIdParamsSchema,
        body: CancelTripRequestSchema,
        response: { 200: TripDetailSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      return cancelTrip(options.pool, {
        tripId: request.params.id.toLowerCase(),
        actorId: actor.id,
        reason: request.body?.reason ?? null,
      });
    },
  );

  app.post(
    '/api/v1/dispatch/trips/:id/resolve-open-orders',
    {
      // Solo el supervisor resuelve los pedidos abiertos de un viaje cerrado:
      // escritura de despacho con autor, auditoría y motivo opcional (B1).
      config: { roles: ['supervisor'] },
      schema: {
        params: TripIdParamsSchema,
        body: ResolveOpenOrdersRequestSchema,
        response: { 200: ResolveOpenOrdersResponseSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      return resolveOpenOrders(options.pool, {
        tripId: request.params.id.toLowerCase(),
        actorId: actor.id,
        reason: request.body?.reason ?? null,
      });
    },
  );

  app.post(
    '/api/v1/dispatch/trips/:id/conclude-cancellation',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: TripIdParamsSchema,
        body: ConcludeCancellationRequestSchema,
        response: { 200: TripDetailSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      return concludeCancellation(options.pool, {
        tripId: request.params.id.toLowerCase(),
        actorId: actor.id,
        orderId: request.body.orderId.toLowerCase(),
        reason: request.body.reason ?? null,
        osrmClient: options.osrmClient,
      });
    },
  );

  app.get(
    '/api/v1/dispatch/board',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        querystring: DispatchBoardQuerySchema,
        response: { 200: DispatchBoardSchema },
      },
    },
    async (request) => {
      return withTransaction(options.pool, (client) =>
        loadDispatchBoard(client, {
          since: request.query.since ? new Date(request.query.since) : undefined,
        }),
      );
    },
  );

  // Costura interna E05 → E02: la llama `apps/worker` con `X-Internal-Token`,
  // fuera de la cookie de sesión (E02-REQ-24, INV-3).
  app.post(
    '/api/v1/internal/dispatch/trips/start-by-unit',
    {
      config: { auth: 'internal' },
      schema: {
        body: StartByUnitRequestSchema,
        response: { 200: StartByUnitResponseSchema },
      },
    },
    async (request) => {
      return startTripAndWarn(options.pool, {
        unitId: request.body.unitId.toLowerCase(),
        occurredAt: new Date(request.body.occurredAt),
        appTimezone: options.appTimezone,
        // El aviso es de E05: si falla, la respuesta sigue siendo la del
        // arranque de E02 y el fallo queda en el log (E05-REQ-32).
        onWarnError: (error) =>
          request.log.error(
            { err: error, unitId: request.body.unitId },
            'start trip warning failed',
          ),
      });
    },
  );
}
