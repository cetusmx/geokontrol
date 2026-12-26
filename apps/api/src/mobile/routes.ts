import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import {
  AppError,
  CreateMobileDeviceRequestSchema,
  CreateMobileDeviceResponseSchema,
  CreatePairingCodeRequestSchema,
  DiscardInstructionRequestSchema,
  DiscardInstructionSchema,
  ERROR_CODES,
  MobileDeviceDetailSchema,
  MobileDeviceIdParamsSchema,
  MobileDeviceListQuerySchema,
  MobileDeviceListResponseSchema,
  MOBILE_REDEEM_RATE_LIMIT,
  MOBILE_REDEEM_RATE_WINDOW_MS,
  QueueStatusRequestSchema,
  QueueStatusResponseSchema,
  RedeemPairingRequestSchema,
  RedeemPairingResponseSchema,
  RouteSheetResponseSchema,
  SYNC_BODY_MAX_BYTES,
  SyncRequestEnvelopeSchema,
  SyncResponseSchema,
  UpdateMobileDeviceRequestSchema,
  type DeliveredDiscardInstruction,
  type TripState,
} from '@geokontrol/core';
import { computeClockOffsetMs, normalizeDeviceTime } from '../deliveries/events.js';
import { processSyncRequest } from './sync.js';
import { withTransaction, type DbClient } from '../db.js';
import {
  createDiscardInstruction,
  createMobileDevice,
  listMobileDevices,
  loadDeviceDetail,
  reissuePairingCode,
  revokeMobileDevice,
  updateMobileDeviceAlias,
} from './devices.js';
import { redeemPairingCode } from './pairing.js';
import { FixedWindowRateLimiter } from './rate-limit.js';
import { buildRouteSheet, tripStateFromSheet } from './sheet.js';
import { assertMobileVersion, type MobileVersionGate } from './version.js';

export interface MobileRoutesOptions {
  pool: Pool;
  minAppVersion: string;
  minBuild: number;
  appTimezone?: string;
  now?: () => Date;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

async function loadPendingDeliveredDiscards(
  db: DbClient,
  deviceId: string,
): Promise<DeliveredDiscardInstruction[]> {
  const result = await db.query<{
    id: string;
    quantity: number;
    requested_at: Date | string;
  }>(
    `SELECT id, quantity, requested_at
       FROM mobile_discard_instructions
      WHERE mobile_device_id = $1
        AND delivered_at IS NOT NULL
        AND applied_at IS NULL
      ORDER BY requested_at ASC, id ASC`,
    [deviceId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    quantity: Number(row.quantity),
    requestedAt: toIso(row.requested_at),
  }));
}

export async function mobileRoutes(
  fastify: FastifyInstance,
  options: MobileRoutesOptions,
): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const gate: MobileVersionGate = {
    minAppVersion: options.minAppVersion,
    minBuild: options.minBuild,
  };
  const nowFn = options.now ?? (() => new Date());
  const redeemLimiter = new FixedWindowRateLimiter({
    limit: MOBILE_REDEEM_RATE_LIMIT,
    windowMs: MOBILE_REDEEM_RATE_WINDOW_MS,
    now: options.now,
  });

  /* ------------------------------------------------------------------ *
   * Administración web (supervisor)
   * ------------------------------------------------------------------ */

  app.get(
    '/api/v1/mobile-devices',
    {
      config: { roles: ['supervisor'] },
      schema: {
        querystring: MobileDeviceListQuerySchema,
        response: { 200: MobileDeviceListResponseSchema },
      },
    },
    async (request) =>
      listMobileDevices(options.pool, request.query, gate, nowFn()),
  );

  app.post(
    '/api/v1/mobile-devices',
    {
      config: { roles: ['supervisor'] },
      schema: {
        body: CreateMobileDeviceRequestSchema,
        response: { 201: CreateMobileDeviceResponseSchema },
      },
    },
    async (request, reply) => {
      const result = await createMobileDevice(options.pool, {
        body: request.body,
        actorId: request.authUser!.id,
        gate,
        now: nowFn(),
      });
      return reply.status(201).send(result);
    },
  );

  app.get(
    '/api/v1/mobile-devices/:id',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: MobileDeviceIdParamsSchema,
        response: { 200: MobileDeviceDetailSchema },
      },
    },
    async (request) =>
      loadDeviceDetail(
        options.pool,
        request.params.id.toLowerCase(),
        gate,
        nowFn(),
      ),
  );

  app.patch(
    '/api/v1/mobile-devices/:id',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: MobileDeviceIdParamsSchema,
        body: UpdateMobileDeviceRequestSchema,
        response: { 200: MobileDeviceDetailSchema },
      },
    },
    async (request) =>
      updateMobileDeviceAlias(options.pool, {
        deviceId: request.params.id.toLowerCase(),
        alias: request.body.alias,
        actorId: request.authUser!.id,
        gate,
        now: nowFn(),
      }),
  );

  app.post(
    '/api/v1/mobile-devices/:id/pairing-codes',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: MobileDeviceIdParamsSchema,
        body: CreatePairingCodeRequestSchema,
        response: { 201: CreateMobileDeviceResponseSchema },
      },
    },
    async (request, reply) => {
      const result = await reissuePairingCode(options.pool, {
        deviceId: request.params.id.toLowerCase(),
        body: request.body,
        actorId: request.authUser!.id,
        gate,
        now: nowFn(),
      });
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/mobile-devices/:id/revoke',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: MobileDeviceIdParamsSchema,
        response: { 200: MobileDeviceDetailSchema },
      },
    },
    async (request) =>
      revokeMobileDevice(options.pool, {
        deviceId: request.params.id.toLowerCase(),
        actorId: request.authUser!.id,
        gate,
        now: nowFn(),
      }),
  );

  app.post(
    '/api/v1/mobile-devices/:id/discard-instructions',
    {
      config: { roles: ['supervisor'] },
      schema: {
        params: MobileDeviceIdParamsSchema,
        body: DiscardInstructionRequestSchema,
        response: { 201: DiscardInstructionSchema },
      },
    },
    async (request, reply) => {
      const actor = request.authUser!;
      const instruction = await createDiscardInstruction(options.pool, {
        deviceId: request.params.id.toLowerCase(),
        quantity: request.body.quantity,
        actorId: actor.id,
        actorFullName: actor.fullName,
        now: nowFn(),
      });
      return reply.status(201).send(instruction);
    },
  );

  /* ------------------------------------------------------------------ *
   * Canje público (rate limit + version gate)
   * ------------------------------------------------------------------ */

  app.post(
    '/api/v1/mobile/pairing/redeem',
    {
      config: { auth: 'public' },
      schema: {
        body: RedeemPairingRequestSchema,
        response: { 200: RedeemPairingResponseSchema },
      },
    },
    async (request) => {
      const clientKey = request.ip || request.socket.remoteAddress || 'unknown';
      if (!redeemLimiter.consume(clientKey)) {
        throw new AppError(
          429,
          ERROR_CODES.RATE_LIMITED,
          'Demasiados intentos de canje. Espera un minuto e inténtalo de nuevo.',
        );
      }
      const appHeaders = assertMobileVersion(request.headers, gate);
      return redeemPairingCode(options.pool, {
        body: request.body,
        app: appHeaders,
        now: nowFn(),
      });
    },
  );

  /* ------------------------------------------------------------------ *
   * API autenticada del dispositivo (Bearer gkm_)
   * ------------------------------------------------------------------ */

  app.get(
    '/api/v1/mobile/route-sheet',
    {
      config: { auth: 'device' },
      schema: {
        response: { 200: RouteSheetResponseSchema },
      },
    },
    async (request) => {
      const appHeaders = assertMobileVersion(request.headers, gate);
      const now = nowFn();
      const deviceId = request.mobileDevice!.id;
      return withTransaction(options.pool, async (client) => {
        const statusRes = await client.query<{
          published_trip_id: string | null;
          status: string;
        }>(
          `SELECT published_trip_id, status FROM mobile_devices WHERE id = $1 FOR UPDATE`,
          [deviceId],
        );
        const current = statusRes.rows[0];
        if (!current || current.status !== 'vinculado') {
          throw new AppError(
            401,
            ERROR_CODES.MOBILE_DEVICE_REVOKED,
            'El teléfono fue revocado por el supervisor.',
          );
        }
        await client.query(
          `UPDATE mobile_devices
              SET last_contact_at = $2,
                  app_version = COALESCE($3, app_version),
                  app_build = COALESCE($4, app_build),
                  updated_at = $2
            WHERE id = $1`,
          [deviceId, now, appHeaders.appVersion, appHeaders.appBuild],
        );
        if (!current.published_trip_id) {
          throw new AppError(
            404,
            ERROR_CODES.MOBILE_TRIP_NOT_PUBLISHED,
            'Este teléfono no tiene un viaje publicado.',
          );
        }
        const { routeSheet, sheetRevision } = await buildRouteSheet(
          client,
          current.published_trip_id,
        );
        const pendingDiscardInstructions = await loadPendingDeliveredDiscards(
          client,
          deviceId,
        );
        return {
          routeSheet,
          sheetRevision,
          serverTime: now.toISOString(),
          pendingDiscardInstructions,
        };
      });
    },
  );

  app.post(
    '/api/v1/mobile/sync',
    {
      config: { auth: 'device' },
      bodyLimit: SYNC_BODY_MAX_BYTES,
      schema: {
        body: SyncRequestEnvelopeSchema,
        response: { 200: SyncResponseSchema },
      },
    },
    async (request) => {
      const appHeaders = assertMobileVersion(request.headers, gate);
      const serverNow = nowFn();
      const deviceNow = normalizeDeviceTime(request.body.deviceNow);
      const clockOffsetMs = computeClockOffsetMs(serverNow, deviceNow);
      return processSyncRequest({
        pool: options.pool,
        device: request.mobileDevice!,
        body: request.body,
        clock: { serverNow, clockOffsetMs },
        app: appHeaders,
        appTimezone: options.appTimezone,
        log: request.log,
      });
    },
  );

  app.post(
    '/api/v1/mobile/queue-status',
    {
      config: { auth: 'device' },
      schema: {
        body: QueueStatusRequestSchema,
        response: { 200: QueueStatusResponseSchema },
      },
    },
    async (request) => {
      const appHeaders = assertMobileVersion(request.headers, gate);
      const now = nowFn();
      const deviceId = request.mobileDevice!.id;
      const queue = request.body.queue;
      return withTransaction(options.pool, async (client) => {
        const updated = await client.query<{
          published_trip_id: string | null;
          status: string;
        }>(
          `UPDATE mobile_devices
              SET last_queue_count = $2,
                  last_queue_pending = $3,
                  last_queue_error = $4,
                  last_queue_deliveries = $5,
                  last_queue_points = $6,
                  last_queue_close_signals = $7,
                  last_queue_oldest_at = $8,
                  last_queue_reported_at = $9,
                  last_contact_at = $9,
                  app_version = COALESCE($10, app_version),
                  app_build = COALESCE($11, app_build),
                  updated_at = $9
            WHERE id = $1
            RETURNING published_trip_id, status`,
          [
            deviceId,
            queue.total,
            queue.pending,
            queue.error,
            queue.byType.deliveries,
            queue.byType.points,
            queue.byType.closeSignals,
            queue.oldestAt ? new Date(queue.oldestAt) : null,
            now,
            appHeaders.appVersion,
            appHeaders.appBuild,
          ],
        );
        const current = updated.rows[0];
        if (!current || current.status !== 'vinculado') {
          throw new AppError(
            401,
            ERROR_CODES.MOBILE_DEVICE_REVOKED,
            'El teléfono fue revocado por el supervisor.',
          );
        }
        let tripState: TripState | null = null;
        let sheetRevision: string | null = null;
        if (current.published_trip_id) {
          const sheet = await buildRouteSheet(client, current.published_trip_id);
          sheetRevision = sheet.sheetRevision;
          tripState = tripStateFromSheet(sheet.routeSheet, sheet.sheetRevision);
        }
        return {
          serverTime: now.toISOString(),
          tripState,
          sheetRevision,
        };
      });
    },
  );
}
