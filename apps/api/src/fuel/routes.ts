import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import {
  CreateFuelLoadRequestSchema,
  FUEL_PHOTO_MAX_BYTES,
  FUEL_PHOTO_MEDIA_TYPES,
  FleetFuelSummarySchema,
  FuelLoadDetailSchema,
  FuelLoadIdParamsSchema,
  FuelLoadListQuerySchema,
  FuelLoadListResponseSchema,
  FuelLoadPhotoMetaSchema,
  FuelOverviewQuerySchema,
  FuelSegmentDetailSchema,
  FuelSegmentIdParamsSchema,
  FuelSegmentListQuerySchema,
  FuelSegmentListResponseSchema,
  FuelUnitListResponseSchema,
  ReconcileFuelRequestSchema,
  ReconcileFuelResponseSchema,
  TripFuelAttributionParamsSchema,
  TripFuelAttributionSchema,
  UpdateFuelLoadRequestSchema,
  type FuelPhotoMediaType,
} from '@geokontrol/core';
import {
  createFuelLoad,
  listFuelLoads,
  loadFuelLoadDetail,
  loadFuelPhotoBinary,
  removeFuelPhoto,
  storeFuelPhoto,
  updateFuelLoad,
} from './loads.js';
import {
  listFuelSegments,
  loadFuelSegmentDetail,
  loadTripFuelAttribution,
} from './segments.js';
import { listFuelUnits, loadFuelOverview } from './overview.js';
import {
  photoInvalidError,
  photoTooLargeError,
  photoUnsupportedTypeError,
} from './photo.js';
import { reconcileFuel, type FuelOsrmClient } from './reconciliation.js';

export interface FuelRoutesOptions {
  pool: Pool;
  appTimezone: string;
  osrmClient: FuelOsrmClient;
  osrmTimeoutMs?: number;
  osrmRoutingVersion?: string;
}

function isPhotoMediaType(value: string): value is FuelPhotoMediaType {
  return (FUEL_PHOTO_MEDIA_TYPES as readonly string[]).includes(value);
}

function photoRouteContentType(request: {
  method: string;
  routeOptions?: { url?: string };
  url: string;
}): boolean {
  if (request.method !== 'PUT') return false;
  if (request.routeOptions?.url === '/api/v1/fuel/loads/:id/photo') return true;
  return /^\/api\/v1\/fuel\/loads\/[^/]+\/photo(?:\?.*)?$/.test(request.url);
}

export async function fuelRoutes(
  fastify: FastifyInstance,
  options: FuelRoutesOptions,
): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  for (const mediaType of FUEL_PHOTO_MEDIA_TYPES) {
    fastify.addContentTypeParser(mediaType, { parseAs: 'buffer' }, (_request, body, done) => {
      done(null, body as Buffer);
    });
  }

  // El tipo declarado y el tamaño se validan antes de que el cuerpo se lea:
  // un tipo no admitido nunca llega al parser y uno demasiado grande corta en
  // la cabecera (además del `bodyLimit` y del `CHECK` de la base).
  fastify.addHook('preParsing', async (request, _reply, payload) => {
    if (!photoRouteContentType(request)) return payload;
    const rawType = request.headers['content-type'];
    const declared = typeof rawType === 'string' ? rawType.split(';')[0]!.trim().toLowerCase() : '';
    if (!isPhotoMediaType(declared)) throw photoUnsupportedTypeError();
    const rawLength = request.headers['content-length'];
    const length = typeof rawLength === 'string' ? Number(rawLength) : Number.NaN;
    if (Number.isFinite(length) && length > FUEL_PHOTO_MAX_BYTES) {
      throw photoTooLargeError();
    }
    return payload;
  });

  app.get(
    '/api/v1/fuel/units',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        response: { 200: FuelUnitListResponseSchema },
      },
    },
    async () => listFuelUnits(options.pool),
  );

  app.get(
    '/api/v1/fuel/overview',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        querystring: FuelOverviewQuerySchema,
        response: { 200: FleetFuelSummarySchema },
      },
    },
    async (request) => {
      return loadFuelOverview(options.pool, {
        unitId: request.query.unitId,
        from: request.query.from,
        to: request.query.to,
        appTimezone: options.appTimezone,
      });
    },
  );

  app.get(
    '/api/v1/fuel/loads',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        querystring: FuelLoadListQuerySchema,
        response: { 200: FuelLoadListResponseSchema },
      },
    },
    async (request) => {
      return listFuelLoads(options.pool, {
        unitId: request.query.unitId,
        isFull: request.query.isFull,
        from: request.query.from,
        to: request.query.to,
        limit: request.query.limit,
        cursor: request.query.cursor,
        appTimezone: options.appTimezone,
      });
    },
  );

  app.post(
    '/api/v1/fuel/loads',
    {
      config: { roles: ['supervisor'] },
      schema: {
        body: CreateFuelLoadRequestSchema,
        response: { 201: FuelLoadDetailSchema },
      },
    },
    async (request, reply) => {
      const actor = request.authUser!;
      const detail = await createFuelLoad(options.pool, {
        actor: { id: actor.id, fullName: actor.fullName },
        request: request.body,
        osrm: options.osrmClient,
        osrmTimeoutMs: options.osrmTimeoutMs,
        routingVersion: options.osrmRoutingVersion,
      });
      return reply.status(201).send(detail);
    },
  );

  app.get(
    '/api/v1/fuel/loads/:id',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        params: FuelLoadIdParamsSchema,
        response: { 200: FuelLoadDetailSchema },
      },
    },
    async (request) => {
      return loadFuelLoadDetail(options.pool, request.params.id.toLowerCase());
    },
  );

  app.patch(
    '/api/v1/fuel/loads/:id',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: FuelLoadIdParamsSchema,
        body: UpdateFuelLoadRequestSchema,
        response: { 200: FuelLoadDetailSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      return updateFuelLoad(options.pool, {
        loadId: request.params.id.toLowerCase(),
        actor: { id: actor.id, fullName: actor.fullName },
        request: request.body,
        osrm: options.osrmClient,
        osrmTimeoutMs: options.osrmTimeoutMs,
        routingVersion: options.osrmRoutingVersion,
      });
    },
  );

  app.put(
    '/api/v1/fuel/loads/:id/photo',
    {
      config: { roles: ['supervisor'] },
      bodyLimit: FUEL_PHOTO_MAX_BYTES,
      schema: {
        params: FuelLoadIdParamsSchema,
        response: { 200: FuelLoadPhotoMetaSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      const rawType = request.headers['content-type'];
      const declared = typeof rawType === 'string' ? rawType.split(';')[0]!.trim().toLowerCase() : '';
      if (!isPhotoMediaType(declared)) throw photoUnsupportedTypeError();
      const body = request.body;
      if (!Buffer.isBuffer(body)) throw photoInvalidError();
      if (body.length > FUEL_PHOTO_MAX_BYTES) throw photoTooLargeError();
      return storeFuelPhoto(options.pool, {
        loadId: request.params.id.toLowerCase(),
        actor: { id: actor.id, fullName: actor.fullName },
        mediaType: declared,
        content: body,
      });
    },
  );

  app.get(
    '/api/v1/fuel/loads/:id/photo',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        params: FuelLoadIdParamsSchema,
      },
    },
    async (request, reply) => {
      const photo = await loadFuelPhotoBinary(options.pool, request.params.id.toLowerCase());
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
    '/api/v1/fuel/segments',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        querystring: FuelSegmentListQuerySchema,
        response: { 200: FuelSegmentListResponseSchema },
      },
    },
    async (request) => {
      return listFuelSegments(options.pool, {
        unitId: request.query.unitId,
        status: request.query.status,
        completeness: request.query.completeness,
        from: request.query.from,
        to: request.query.to,
        limit: request.query.limit,
        cursor: request.query.cursor,
        appTimezone: options.appTimezone,
      });
    },
  );

  app.get(
    '/api/v1/fuel/segments/:id',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        params: FuelSegmentIdParamsSchema,
        response: { 200: FuelSegmentDetailSchema },
      },
    },
    async (request) => {
      return loadFuelSegmentDetail(options.pool, request.params.id.toLowerCase());
    },
  );

  app.get(
    '/api/v1/fuel/trips/:id/attribution',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        params: TripFuelAttributionParamsSchema,
        response: { 200: TripFuelAttributionSchema },
      },
    },
    async (request) => {
      return loadTripFuelAttribution(options.pool, request.params.id.toLowerCase());
    },
  );

  // Costura interna de E04: la llama `apps/worker` cada 5 min con
  // `X-Internal-Token`; nunca por cookie ni por URL y sin tocar el contrato
  // interno `start-by-unit` de E02 (AD-49, AD-50).
  app.post(
    '/api/v1/internal/fuel/reconcile',
    {
      config: { auth: 'internal' },
      schema: {
        body: ReconcileFuelRequestSchema,
        response: { 200: ReconcileFuelResponseSchema },
      },
    },
    async (request) => {
      return reconcileFuel(options.pool, options.osrmClient, request.body ?? {}, new Date(), {
        osrmTimeoutMs: options.osrmTimeoutMs,
        routingVersion: options.osrmRoutingVersion,
      });
    },
  );

  app.delete(
    '/api/v1/fuel/loads/:id/photo',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: FuelLoadIdParamsSchema,
      },
    },
    async (request, reply) => {
      const actor = request.authUser!;
      await removeFuelPhoto(options.pool, {
        loadId: request.params.id.toLowerCase(),
        actor: { id: actor.id, fullName: actor.fullName },
      });
      return reply.status(204).send();
    },
  );
}
