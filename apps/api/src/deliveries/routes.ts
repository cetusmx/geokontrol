import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Pool } from 'pg';
import {
  AppError,
  CounterCaptureResponseSchema,
  CounterEligibleTripsQuerySchema,
  CounterEligibleTripsResponseSchema,
  CounterPhotoUploadResponseSchema,
  CreateCounterCaptureRequestSchema,
  DELIVERY_PHOTO_MAX_BYTES,
  DELIVERY_PHOTO_MEDIA_TYPES,
  DeliveryPhotoParamsSchema,
  DeliverySignatureParamsSchema,
  ERROR_CODES,
  EvidenceTripDetailSchema,
  EvidenceTripListQuerySchema,
  EvidenceTripListResponseSchema,
} from '@geokontrol/core';
import { getEvidenceTripDetail, listEvidenceTrips, loadSignatureForImage } from './evidence.js';
import { buildSignatureSvg } from './signature.js';
import {
  deliveryPhotoInvalidError,
  deliveryPhotoTooLargeError,
  deliveryPhotoUnsupportedTypeError,
  isDeliveryPhotoMediaType,
  loadDeliveryPhotoBinary,
  storeDeliveryPhoto,
} from './photo.js';
import { createCounterCapture, listCounterEligibleTrips } from './counter.js';

export interface DeliveriesRoutesOptions {
  pool: Pool;
  appTimezone: string;
  now?: () => Date;
}

const TripEvidenceParamsSchema = z.object({
  tripId: z.string().uuid('ID de viaje inválido.'),
});

function isCounterPhotoRoute(request: {
  method: string;
  routeOptions?: { url?: string };
  url: string;
}): boolean {
  if (request.method !== 'POST') return false;
  if (request.routeOptions?.url === '/api/v1/deliveries/counter/photos') return true;
  return /^\/api\/v1\/deliveries\/counter\/photos(?:\?.*)?$/.test(request.url);
}

export async function deliveriesRoutes(
  fastify: FastifyInstance,
  options: DeliveriesRoutesOptions,
): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const nowFn = options.now ?? (() => new Date());

  for (const mediaType of DELIVERY_PHOTO_MEDIA_TYPES) {
    fastify.addContentTypeParser(mediaType, { parseAs: 'buffer' }, (_request, body, done) => {
      done(null, body as Buffer);
    });
  }

  // El tipo declarado y el tamaño se validan antes de leer el cuerpo: un tipo
  // no admitido nunca llega al parser y uno demasiado grande corta en la
  // cabecera (además del bodyLimit y del CHECK de la base).
  fastify.addHook('preParsing', async (request, _reply, payload) => {
    if (!isCounterPhotoRoute(request)) return payload;
    const rawType = request.headers['content-type'];
    const declared =
      typeof rawType === 'string'
        ? rawType.split(';')[0]!.trim().toLowerCase()
        : '';
    if (!isDeliveryPhotoMediaType(declared)) throw deliveryPhotoUnsupportedTypeError();
    const rawLength = request.headers['content-length'];
    const length = typeof rawLength === 'string' ? Number(rawLength) : Number.NaN;
    if (Number.isFinite(length) && length > DELIVERY_PHOTO_MAX_BYTES) {
      throw deliveryPhotoTooLargeError();
    }
    return payload;
  });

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

  app.get(
    '/api/v1/deliveries/photos/:photoId/content',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        params: DeliveryPhotoParamsSchema,
      },
    },
    async (request, reply) => {
      const photo = await loadDeliveryPhotoBinary(
        options.pool,
        request.params.photoId.toLowerCase(),
      );
      return reply
        .status(200)
        .header('Content-Type', photo.mediaType)
        .header('Content-Length', String(photo.content.length))
        .header('Content-Disposition', 'inline')
        .header('X-Content-Type-Options', 'nosniff')
        .header('Cache-Control', 'private, no-store')
        .send(photo.content);
    },
  );

  app.get(
    '/api/v1/deliveries/counter/eligible-trips',
    {
      config: { roles: ['supervisor'] },
      schema: {
        querystring: CounterEligibleTripsQuerySchema,
        response: { 200: CounterEligibleTripsResponseSchema },
      },
    },
    async (request) =>
      listCounterEligibleTrips(options.pool, {
        now: nowFn(),
        appTimezone: options.appTimezone,
        query: request.query,
      }),
  );

  app.post(
    '/api/v1/deliveries/counter/photos',
    {
      config: { roles: ['supervisor'] },
      bodyLimit: DELIVERY_PHOTO_MAX_BYTES,
      schema: {
        response: {
          200: CounterPhotoUploadResponseSchema,
          201: CounterPhotoUploadResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = request.authUser!;
      const rawType = request.headers['content-type'];
      const declared =
        typeof rawType === 'string'
          ? rawType.split(';')[0]!.trim().toLowerCase()
          : '';
      if (!isDeliveryPhotoMediaType(declared)) throw deliveryPhotoUnsupportedTypeError();
      const body = request.body;
      if (!Buffer.isBuffer(body)) throw deliveryPhotoInvalidError();
      if (body.length > DELIVERY_PHOTO_MAX_BYTES) throw deliveryPhotoTooLargeError();
      const meta = await storeDeliveryPhoto(options.pool, {
        actor: { id: actor.id, fullName: actor.fullName },
        mediaType: declared,
        content: body,
        now: nowFn(),
      });
      return reply.status(meta.reused ? 200 : 201).send(meta);
    },
  );

  app.post(
    '/api/v1/deliveries/counter',
    {
      config: { roles: ['supervisor'] },
      schema: {
        body: CreateCounterCaptureRequestSchema,
        response: {
          200: CounterCaptureResponseSchema,
          201: CounterCaptureResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = request.authUser!;
      const result = await createCounterCapture(options.pool, {
        actor: {
          id: actor.id,
          username: actor.username,
          fullName: actor.fullName,
          role: actor.role,
        },
        request: request.body,
        now: nowFn,
      });
      return reply.status(result.duplicate ? 200 : 201).send(result);
    },
  );
}
