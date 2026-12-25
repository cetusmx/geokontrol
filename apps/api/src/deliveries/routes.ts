import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Pool } from 'pg';
import {
  AppError,
  DeliverySignatureParamsSchema,
  ERROR_CODES,
  EvidenceTripDetailSchema,
  EvidenceTripListQuerySchema,
  EvidenceTripListResponseSchema,
} from '@geokontrol/core';
import { getEvidenceTripDetail, listEvidenceTrips, loadSignatureForImage } from './evidence.js';
import { buildSignatureSvg } from './signature.js';

export interface DeliveriesRoutesOptions {
  pool: Pool;
  appTimezone: string;
  now?: () => Date;
}

const TripEvidenceParamsSchema = z.object({
  tripId: z.string().uuid('ID de viaje inválido.'),
});

export async function deliveriesRoutes(
  fastify: FastifyInstance,
  options: DeliveriesRoutesOptions,
): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const nowFn = options.now ?? (() => new Date());

  app.get(
    '/api/v1/deliveries/evidence/trips',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        querystring: EvidenceTripListQuerySchema,
        response: { 200: EvidenceTripListResponseSchema },
      },
    },
    async (request) =>
      listEvidenceTrips(options.pool, request.query, {
        now: nowFn(),
        appTimezone: options.appTimezone,
      }),
  );

  app.get(
    '/api/v1/deliveries/evidence/trips/:tripId',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        params: TripEvidenceParamsSchema,
        response: { 200: EvidenceTripDetailSchema },
      },
    },
    async (request) =>
      getEvidenceTripDetail(options.pool, request.params.tripId.toLowerCase()),
  );

  app.get(
    '/api/v1/deliveries/signatures/:signatureId/image',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        params: DeliverySignatureParamsSchema,
      },
    },
    async (request, reply) => {
      const signature = await loadSignatureForImage(
        options.pool,
        request.params.signatureId.toLowerCase(),
      );
      if (!signature) {
        throw new AppError(
          404,
          ERROR_CODES.DELIVERY_SIGNATURE_NOT_FOUND,
          'Firma de entrega no encontrada.',
        );
      }
      const svg = buildSignatureSvg(
        signature.viewBoxWidth,
        signature.viewBoxHeight,
        signature.strokes,
      );
      return reply
        .status(200)
        .header('Content-Type', 'image/svg+xml; charset=utf-8')
        .header('Cache-Control', 'private, no-store')
        .header('X-Content-Type-Options', 'nosniff')
        .header('Content-Disposition', 'inline')
        .send(svg);
    },
  );
}
