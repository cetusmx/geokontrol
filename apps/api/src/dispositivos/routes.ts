import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import {
  AppError,
  CreateCorrectionRequestSchema,
  DEVICE_PHOTO_MAX_BYTES,
  DEVICE_PHOTO_MEDIA_TYPES,
  DeviceBoardSummarySchema,
  DeviceConfirmRequestSchema,
  DeviceDailyLineQuerySchema,
  DeviceDailyLineSchema,
  DeviceDetailSchema,
  DeviceEligibleTripsQuerySchema,
  DeviceEligibleTripsResponseSchema,
  DeviceEscalationListSchema,
  DeviceEscalationParamsSchema,
  DeviceEscalationQuerySchema,
  DeviceEscalationSchema,
  DeviceFixtureExportRequestSchema,
  DeviceGateResponseSchema,
  DeviceIdParamsSchema,
  DeviceIntakeBatchResultSchema,
  DeviceIntakeRequestSchema,
  DeviceInventoryResponseSchema,
  DeviceLinkRequestSchema,
  DeviceListQuerySchema,
  DevicePhotoMetaSchema,
  DevicePhotoParamsSchema,
  DeviceReplaceRequestSchema,
  DeviceSettingsSchema,
  DeviceVerificationSchema,
  ERROR_CODES,
  SaveReadingsRequestSchema,
  SignReviewRequestSchema,
  UpdateFirmwareRequestSchema,
  UpdateSimRequestSchema,
  type AuthUser,
  type DevicePhotoMediaType,
} from '@geokontrol/core';
import {
  acknowledgeDeviceEscalation,
  loadDeviceBoardSummary,
  loadDeviceDailyLine,
  loadDeviceEscalations,
} from './daily-line.js';
import { listDevices, loadDeviceDetail } from './inventory.js';
import { createIntakeBatch } from './intake.js';
import {
  deactivateDevice,
  linkDevice,
  replaceDevice,
  unlinkDevice,
  updateDeviceFirmware,
  updateDeviceSim,
} from './links.js';
import {
  devicePhotoInvalidError,
  devicePhotoTooLargeError,
  devicePhotoUnsupportedTypeError,
  isDevicePhotoMediaType,
  validateDevicePhoto,
} from './photo.js';
import { loadDevicePhotoBinary, storeDevicePhoto } from './photos.js';
import { exportDeviceFixture, listEligibleDeviceTrips } from './fixture.js';
import { loadDeviceGate } from './gate.js';
import { loadDeviceSettingsWithDb } from './settings.js';
import {
  createDeviceReviewCorrection,
  loadDeviceVerification,
  saveDeviceVerificationReadings,
  signDeviceInstallation,
  signDeviceReview,
  startDeviceVerification,
} from './verification.js';

export interface DeviceRoutesOptions {
  pool: Pool;
  appTimezone: string;
}

function actorOf(request: FastifyRequest): AuthUser {
  if (!request.authUser) {
    throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Sesión no iniciada o expirada.');
  }
  return request.authUser;
}

function isDevicePhotoPutRoute(request: {
  method: string;
  routeOptions?: { url?: string };
  url: string;
}): boolean {
  if (request.method !== 'PUT') return false;
  if (request.routeOptions?.url === '/api/v1/devices/:id/photos/:kind') return true;
  return /^\/api\/v1\/devices\/[^/]+\/photos\/(?:montaje|fusible|conexion_obd)(?:\?.*)?$/.test(
    request.url,
  );
}

export async function deviceRoutes(
  fastify: FastifyInstance,
  options: DeviceRoutesOptions,
): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  for (const mediaType of DEVICE_PHOTO_MEDIA_TYPES) {
    fastify.addContentTypeParser(mediaType, { parseAs: 'buffer' }, (_request, body, done) => {
      done(null, body as Buffer);
    });
  }

  fastify.addHook('preParsing', async (request, _reply, payload) => {
    if (!isDevicePhotoPutRoute(request)) return payload;
    const rawType = request.headers['content-type'];
    const declared =
      typeof rawType === 'string' ? rawType.split(';')[0]!.trim().toLowerCase() : '';
    if (!isDevicePhotoMediaType(declared)) throw devicePhotoUnsupportedTypeError();
    const rawLength = request.headers['content-length'];
    const length = typeof rawLength === 'string' ? Number(rawLength) : Number.NaN;
    if (Number.isFinite(length) && length > DEVICE_PHOTO_MAX_BYTES) {
      throw devicePhotoTooLargeError();
    }
    return payload;
  });

  app.get(
    '/api/v1/devices',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        querystring: DeviceListQuerySchema,
        response: { 200: DeviceInventoryResponseSchema },
      },
    },
    async (request) => listDevices(options.pool, request.query),
  );

  app.get(
    '/api/v1/devices/settings',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: { response: { 200: DeviceSettingsSchema } },
    },
    async () => loadDeviceSettingsWithDb(options.pool, options.appTimezone),
  );

  app.get(
    '/api/v1/devices/daily-line',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        querystring: DeviceDailyLineQuerySchema,
        response: { 200: DeviceDailyLineSchema },
      },
    },
    async (request) =>
      loadDeviceDailyLine(
        options.pool,
        request.query,
        new Date(),
        options.appTimezone,
      ),
  );

  app.get(
    '/api/v1/devices/escalations',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        querystring: DeviceEscalationQuerySchema,
        response: { 200: DeviceEscalationListSchema },
      },
    },
    async (request) =>
      loadDeviceEscalations(options.pool, request.query, new Date()),
  );

  app.post(
    '/api/v1/devices/escalations/:id/ack',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: DeviceEscalationParamsSchema,
        response: { 200: DeviceEscalationSchema },
      },
    },
    async (request) =>
      acknowledgeDeviceEscalation(
        options.pool,
        actorOf(request),
        request.params.id,
        new Date(),
      ),
  );

  app.get(
    '/api/v1/devices/board-summary',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: { response: { 200: DeviceBoardSummarySchema } },
    },
    async () => loadDeviceBoardSummary(options.pool, new Date(), options.appTimezone),
  );

  app.get(
    '/api/v1/devices/gate',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: { response: { 200: DeviceGateResponseSchema } },
    },
    async () => loadDeviceGate(options.pool, new Date(), options.appTimezone),
  );

  app.get(
    '/api/v1/devices/gate/eligible-trips',
    {
      config: { roles: ['supervisor'] },
      schema: {
        querystring: DeviceEligibleTripsQuerySchema,
        response: { 200: DeviceEligibleTripsResponseSchema },
      },
    },
    async (request) => listEligibleDeviceTrips(options.pool, request.query),
  );

  app.post(
    '/api/v1/devices/gate/fixtures',
    {
      config: { roles: ['supervisor'] },
      schema: {
        body: DeviceFixtureExportRequestSchema,
      },
    },
    async (request, reply) => {
      const exported = await exportDeviceFixture(
        options.pool,
        actorOf(request),
        request.body.tripId,
        new Date(),
        options.appTimezone,
      );
      return reply
        .status(200)
        .header('Content-Type', 'application/json; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="${exported.filename}"`)
        .header('X-Geokontrol-Export-Id', exported.exportId)
        .header('X-Geokontrol-Sha256', exported.sha256Hex)
        .header('Content-Length', String(exported.byteSize))
        .header('Cache-Control', 'private, no-store')
        .header('X-Content-Type-Options', 'nosniff')
        .send(exported.bytes);
    },
  );

  app.get(
    '/api/v1/devices/:id',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        params: DeviceIdParamsSchema,
        response: { 200: DeviceDetailSchema },
      },
    },
    async (request) => loadDeviceDetail(options.pool, request.params.id.toLowerCase()),
  );

  app.get(
    '/api/v1/devices/:id/verification',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        params: DeviceIdParamsSchema,
        response: { 200: DeviceVerificationSchema },
      },
    },
    async (request) =>
      loadDeviceVerification(
        options.pool,
        request.params.id.toLowerCase(),
        new Date(),
        options.appTimezone,
      ),
  );

  app.post(
    '/api/v1/devices/:id/verification/start',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: DeviceIdParamsSchema,
        response: { 200: DeviceVerificationSchema },
      },
    },
    async (request) =>
      startDeviceVerification(
        options.pool,
        actorOf(request),
        request.params.id.toLowerCase(),
        options.appTimezone,
      ),
  );

  app.put(
    '/api/v1/devices/:id/verification/readings',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: DeviceIdParamsSchema,
        body: SaveReadingsRequestSchema,
        response: { 200: DeviceVerificationSchema },
      },
    },
    async (request) =>
      saveDeviceVerificationReadings(
        options.pool,
        actorOf(request),
        request.params.id.toLowerCase(),
        request.body,
        options.appTimezone,
      ),
  );

  app.post(
    '/api/v1/devices/:id/verification/sign',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: DeviceIdParamsSchema,
        response: { 200: DeviceVerificationSchema },
      },
    },
    async (request) =>
      signDeviceInstallation(
        options.pool,
        actorOf(request),
        request.params.id.toLowerCase(),
        options.appTimezone,
      ),
  );

  app.post(
    '/api/v1/devices/:id/verification/review',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: DeviceIdParamsSchema,
        body: SignReviewRequestSchema,
        response: { 200: DeviceVerificationSchema },
      },
    },
    async (request) =>
      signDeviceReview(
        options.pool,
        actorOf(request),
        request.params.id.toLowerCase(),
        request.body,
        options.appTimezone,
      ),
  );

  app.post(
    '/api/v1/devices/:id/verification/corrections',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: DeviceIdParamsSchema,
        body: CreateCorrectionRequestSchema,
        response: { 200: DeviceVerificationSchema },
      },
    },
    async (request) =>
      createDeviceReviewCorrection(
        options.pool,
        actorOf(request),
        request.params.id.toLowerCase(),
        request.body,
        options.appTimezone,
      ),
  );

  app.put(
    '/api/v1/devices/:id/photos/:kind',
    {
      config: { roles: ['supervisor'] },
      bodyLimit: DEVICE_PHOTO_MAX_BYTES,
      schema: {
        params: DevicePhotoParamsSchema,
        response: { 200: DevicePhotoMetaSchema },
      },
    },
    async (request) => {
      const actor = actorOf(request);
      const rawType = request.headers['content-type'];
      const declared =
        typeof rawType === 'string' ? rawType.split(';')[0]!.trim().toLowerCase() : '';
      if (!isDevicePhotoMediaType(declared)) throw devicePhotoUnsupportedTypeError();
      const body = request.body;
      if (!Buffer.isBuffer(body)) throw devicePhotoInvalidError();
      if (body.length > DEVICE_PHOTO_MAX_BYTES) throw devicePhotoTooLargeError();
      validateDevicePhoto(declared, body);
      return storeDevicePhoto(options.pool, {
        actor,
        deviceId: request.params.id.toLowerCase(),
        kind: request.params.kind,
        mediaType: declared as DevicePhotoMediaType,
        content: body,
      });
    },
  );

  app.get(
    '/api/v1/devices/:id/photos/:kind',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        params: DevicePhotoParamsSchema,
      },
    },
    async (request, reply) => {
      const photo = await loadDevicePhotoBinary(
        options.pool,
        request.params.id.toLowerCase(),
        request.params.kind,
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

  app.post(
    '/api/v1/devices/intake-batches',
    {
      config: { roles: ['supervisor'] },
      schema: {
        body: DeviceIntakeRequestSchema,
        response: { 200: DeviceIntakeBatchResultSchema },
      },
    },
    async (request) =>
      createIntakeBatch(options.pool, actorOf(request), request.body),
  );

  app.post(
    '/api/v1/devices/:id/link',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: DeviceIdParamsSchema,
        body: DeviceLinkRequestSchema,
        response: { 200: DeviceDetailSchema },
      },
    },
    async (request) =>
      linkDevice(options.pool, actorOf(request), request.params.id, request.body),
  );

  app.post(
    '/api/v1/devices/:id/replace',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: DeviceIdParamsSchema,
        body: DeviceReplaceRequestSchema,
        response: { 200: DeviceDetailSchema },
      },
    },
    async (request) =>
      replaceDevice(options.pool, actorOf(request), request.params.id, request.body),
  );

  app.post(
    '/api/v1/devices/:id/unlink',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: DeviceIdParamsSchema,
        body: DeviceConfirmRequestSchema,
        response: { 200: DeviceDetailSchema },
      },
    },
    async (request) =>
      unlinkDevice(options.pool, actorOf(request), request.params.id, request.body),
  );

  app.post(
    '/api/v1/devices/:id/deactivate',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: DeviceIdParamsSchema,
        body: DeviceConfirmRequestSchema,
        response: { 200: DeviceDetailSchema },
      },
    },
    async (request) =>
      deactivateDevice(options.pool, actorOf(request), request.params.id, request.body),
  );

  app.patch(
    '/api/v1/devices/:id/firmware',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: DeviceIdParamsSchema,
        body: UpdateFirmwareRequestSchema,
        response: { 200: DeviceDetailSchema },
      },
    },
    async (request) =>
      updateDeviceFirmware(options.pool, actorOf(request), request.params.id, request.body),
  );

  app.patch(
    '/api/v1/devices/:id/sim',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: DeviceIdParamsSchema,
        body: UpdateSimRequestSchema,
        response: { 200: DeviceDetailSchema },
      },
    },
    async (request) =>
      updateDeviceSim(options.pool, actorOf(request), request.params.id, request.body),
  );
}
