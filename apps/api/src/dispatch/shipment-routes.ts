import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import {
  AppError,
  DispatchShipmentIdParamsSchema,
  DispatchShipmentRouteResponseSchema,
  ERROR_CODES,
  ListDispatchShipmentsQuerySchema,
  ListDispatchShipmentsResponseSchema,
  MergeDispatchShipmentRequestSchema,
  MergeDispatchShipmentResponseSchema,
  getTodayInTimezone,
} from '@geokontrol/core';
import { withTransaction } from '../db.js';
import type { OsrmClient } from '../routing/osrm-client.js';
import { ensureShipmentsForOrders, listShipments, mergeShipments } from './shipments.js';

export interface DispatchRoutesOptions {
  pool: Pool;
  osrmClient: OsrmClient;
  appTimezone: string;
}

interface CompanyCenterRow {
  dist_center_lat: string | null;
  dist_center_lng: string | null;
}

interface ShipmentPinRow {
  id: string;
  lat: string;
  lng: string;
}

export async function dispatchRoutes(
  fastify: FastifyInstance,
  options: DispatchRoutesOptions,
): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/api/v1/dispatch/shipments',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        querystring: ListDispatchShipmentsQuerySchema,
        response: { 200: ListDispatchShipmentsResponseSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      const effectiveDate = request.query.date ?? getTodayInTimezone(options.appTimezone);

      return withTransaction(options.pool, async (client) => {
        await ensureShipmentsForOrders(client, actor.id);
        return listShipments(client, {
          date: effectiveDate,
          includeOverdue: request.query.includeOverdue,
          actorId: actor.id,
        });
      });
    },
  );

  app.get(
    '/api/v1/dispatch/shipments/:id/route',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        params: DispatchShipmentIdParamsSchema,
        response: { 200: DispatchShipmentRouteResponseSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      const shipmentId = request.params.id.toLowerCase();

      // La materialización va en su propia transacción: OSRM nunca se consulta
      // con una transacción de escritura abierta (INV-11, INV-10).
      const shipment = await withTransaction(options.pool, async (client) => {
        await ensureShipmentsForOrders(client, actor.id);
        const res = await client.query<ShipmentPinRow>(
          `SELECT id, lat, lng FROM dispatch_shipments WHERE id = $1`,
          [shipmentId],
        );
        return res.rows[0] ?? null;
      });

      if (!shipment) {
        throw new AppError(404, ERROR_CODES.SHIPMENT_NOT_FOUND, 'Envío no encontrado.');
      }

      const companyRes = await options.pool.query<CompanyCenterRow>(
        `SELECT dist_center_lat, dist_center_lng
         FROM company_settings
         WHERE id = 1`,
      );
      const companyRow = companyRes.rows[0];
      if (
        !companyRow ||
        companyRow.dist_center_lat === null ||
        companyRow.dist_center_lng === null
      ) {
        throw new AppError(
          409,
          ERROR_CODES.DISTRIBUTION_CENTER_NOT_CONFIGURED,
          'El centro de distribución no está configurado.',
        );
      }

      const route = await options.osrmClient.route({
        originLat: Number(companyRow.dist_center_lat),
        originLng: Number(companyRow.dist_center_lng),
        destLat: Number(shipment.lat),
        destLng: Number(shipment.lng),
      });

      // Vista previa efímera: no se persiste ni se registra incidente.
      return {
        outcome: route.outcome,
        distanceMeters: route.distanceMeters,
        durationSeconds: route.etaSeconds,
        geometry: route.routeGeometry.length > 0 ? route.routeGeometry : null,
      };
    },
  );

  app.post(
    '/api/v1/dispatch/shipments/:id/merge',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: DispatchShipmentIdParamsSchema,
        body: MergeDispatchShipmentRequestSchema,
        response: { 200: MergeDispatchShipmentResponseSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      const survivorId = request.params.id.toLowerCase();
      const targetShipmentId = request.body.targetShipmentId.toLowerCase();

      if (targetShipmentId === survivorId) {
        throw new AppError(
          400,
          ERROR_CODES.VALIDATION_ERROR,
          'No puedes unir un envío consigo mismo.',
          { targetShipmentId: ['Elige un envío distinto.'] },
        );
      }

      return withTransaction(options.pool, async (client) => {
        await ensureShipmentsForOrders(client, actor.id);
        return mergeShipments(client, {
          survivorId,
          absorbedId: targetShipmentId,
          authorId: actor.id,
        });
      });
    },
  );
}
