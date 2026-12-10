import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import {
  CrewAvailabilityQuerySchema,
  CrewAvailabilitySchema,
  DraftIdParamsSchema,
  PlanDraftRequestSchema,
  ReserveShipmentsRequestSchema,
  ReserveShipmentsResponseSchema,
  SaveTripRequestSchema,
  TripDetailSchema,
  TripIdParamsSchema,
  TripPlanSchema,
} from '@geokontrol/core';
import { withTransaction } from '../db.js';
import type { OsrmClient } from '../routing/osrm-client.js';
import { releaseDraftReservations } from './reservations.js';
import {
  computeTripPlan,
  loadCrewAvailability,
  loadTripDetail,
  reserveDraftShipments,
  saveTrip,
} from './trips.js';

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
}
