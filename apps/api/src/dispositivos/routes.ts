import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import {
  AppError,
  DeviceConfirmRequestSchema,
  DeviceDetailSchema,
  DeviceIdParamsSchema,
  DeviceIntakeBatchResultSchema,
  DeviceIntakeRequestSchema,
  DeviceInventoryResponseSchema,
  DeviceLinkRequestSchema,
  DeviceListQuerySchema,
  DeviceReplaceRequestSchema,
  ERROR_CODES,
  UpdateFirmwareRequestSchema,
  UpdateSimRequestSchema,
  type AuthUser,
} from '@geokontrol/core';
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

export async function deviceRoutes(
  fastify: FastifyInstance,
  options: DeviceRoutesOptions,
): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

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
