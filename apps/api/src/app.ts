import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import {
  hasZodFastifySchemaValidationErrors,
  isResponseSerializationError,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import { AppError, ERROR_CODES, isValidSemver } from '@geokontrol/core';
import { resolveFuelRoutingVersion } from '@geokontrol/fuel';
import { authPlugin } from './auth/plugin.js';
import { authRoutes } from './auth/routes.js';
import { adminUsersRoutes } from './admin/users-routes.js';
import { adminCompanyRoutes } from './admin/company-routes.js';
import { adminCatalogRoutes } from './admin/catalog-routes.js';
import { adminTrackingRoutes } from './admin/tracking-settings-routes.js';
import { adminFuelReferenceRoutes } from './admin/fuel-reference-routes.js';
import { ordersRoutes } from './commercial/orders-routes.js';
import { dispatchRoutes } from './dispatch/shipment-routes.js';
import { tripRoutes } from './dispatch/trip-routes.js';
import { catalogRoutes } from './dispatch/catalog-routes.js';
import { telemetryRoutes } from './telemetry/routes.js';
import { boardNoticesRoutes } from './notices/board-notices-routes.js';
import { fuelRoutes } from './fuel/routes.js';
import { analysisRoutes } from './analysis/routes.js';
import { deviceRoutes } from './dispositivos/routes.js';
import { mobileRoutes } from './mobile/routes.js';
import { deliveriesRoutes } from './deliveries/routes.js';
import { parsePositiveInt } from './config.js';
import { createOsrmClient } from './routing/osrm-client.js';

function parseNonNegativeIntFromEnv(raw: string | undefined, fallback: number): number {
  const trimmed = raw?.trim();
  if (!trimmed) return fallback;
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

function resolveMinAppVersion(raw: string | undefined, fallback: string): string {
  const trimmed = raw?.trim();
  return trimmed && isValidSemver(trimmed) ? trimmed : fallback;
}

export interface BuildAppOptions {
  pool: Pool;
  cookieSecure: boolean;
  corsOrigin?: string;
  logger?: boolean;
  appTimezone?: string;
  internalApiToken?: string;
  mobile?: {
    minAppVersion?: string;
    minBuild?: number;
    now?: () => Date;
  };
  osrm?: {
    baseUrl?: string;
    originSnapRadiusM?: number;
    destSnapRadiusM?: number;
    timeoutMs?: number;
    routingVersion?: string;
    fetch?: typeof fetch;
  };
  /** Tope y tiempos del flujo en vivo; las pruebas los acortan. */
  telemetryStream?: {
    maxClients?: number;
    pollMs?: number;
    heartbeatMs?: number;
    sessionRecheckMs?: number;
  };
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? false,
    trustProxy: true,
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.setErrorHandler((err, request, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send(err.toEnvelope());
    }

    if (hasZodFastifySchemaValidationErrors(err)) {
      const fields: Record<string, string[]> = {};
      for (const issue of err.validation) {
        const rawPath = issue.instancePath.replace(/^\//, '').replace(/\//g, '.');
        const key = rawPath || 'body';
        const list = fields[key] ?? [];
        list.push(issue.message ?? 'Valor inválido.');
        fields[key] = list;
      }
      return reply.status(400).send({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Datos de entrada inválidos.',
        fields,
      });
    }

    if (isResponseSerializationError(err)) {
      request.log.error(err, 'Response serialization error');
      return reply.status(500).send({
        code: ERROR_CODES.INTERNAL_ERROR,
        message: 'Error interno al serializar respuesta.',
      });
    }

    const fastifyErr = err as { statusCode?: number; code?: string; message?: string };
    if (
      request.method === 'PUT' &&
      /^\/api\/v1\/fuel\/loads\/[^/]+(?:\/[^/]+)?\/photo(?:\?.*)?$/.test(request.url)
    ) {
      if (
        fastifyErr.statusCode === 413 ||
        fastifyErr.code === 'FST_ERR_CTP_BODY_TOO_LARGE'
      ) {
        const message = 'La foto supera el máximo de 5 MiB.';
        return reply.status(413).send({
          code: ERROR_CODES.FUEL_PHOTO_TOO_LARGE,
          message,
          fields: { photo: [message] },
        });
      }
      if (
        fastifyErr.statusCode === 415 ||
        fastifyErr.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE'
      ) {
        const message = 'Formato no admitido: usa JPEG, PNG o WebP.';
        return reply.status(415).send({
          code: ERROR_CODES.FUEL_PHOTO_UNSUPPORTED_TYPE,
          message,
          fields: { photo: [message] },
        });
      }
    }
    if (
      request.method === 'POST' &&
      /^\/api\/v1\/mobile\/sync(?:\?.*)?$/.test(request.url) &&
      (fastifyErr.statusCode === 413 ||
        fastifyErr.code === 'FST_ERR_CTP_BODY_TOO_LARGE')
    ) {
      const message = 'El lote de sincronización supera el máximo de 2 MiB.';
      return reply.status(413).send({
        code: ERROR_CODES.PAYLOAD_TOO_LARGE,
        message,
        fields: { body: [message] },
      });
    }
    if (
      request.method === 'PUT' &&
      /^\/api\/v1\/devices\/[^/]+\/photos\/(?:montaje|fusible|conexion_obd)(?:\?.*)?$/.test(
        request.url,
      )
    ) {
      if (
        fastifyErr.statusCode === 413 ||
        fastifyErr.code === 'FST_ERR_CTP_BODY_TOO_LARGE'
      ) {
        const message = 'La foto supera el máximo de 10 MiB.';
        return reply.status(413).send({
          code: ERROR_CODES.DEVICE_PHOTO_TOO_LARGE,
          message,
          fields: { photo: [message] },
        });
      }
      if (
        fastifyErr.statusCode === 415 ||
        fastifyErr.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE'
      ) {
        const message = 'Formato no admitido: usa JPEG, PNG o WebP.';
        return reply.status(415).send({
          code: ERROR_CODES.DEVICE_PHOTO_UNSUPPORTED_TYPE,
          message,
          fields: { photo: [message] },
        });
      }
    }
    if (
      request.method === 'POST' &&
      /^\/api\/v1\/deliveries\/counter\/photos(?:\?.*)?$/.test(request.url)
    ) {
      if (
        fastifyErr.statusCode === 413 ||
        fastifyErr.code === 'FST_ERR_CTP_BODY_TOO_LARGE'
      ) {
        const message = 'La foto supera el máximo de 10 MiB.';
        return reply.status(413).send({
          code: ERROR_CODES.DELIVERY_PHOTO_TOO_LARGE,
          message,
          fields: { photo: [message] },
        });
      }
      if (
        fastifyErr.statusCode === 415 ||
        fastifyErr.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE'
      ) {
        const message = 'Formato no admitido: usa JPEG, PNG o WebP.';
        return reply.status(415).send({
          code: ERROR_CODES.DELIVERY_PHOTO_UNSUPPORTED_TYPE,
          message,
          fields: { photo: [message] },
        });
      }
    }
    if (typeof fastifyErr.statusCode === 'number' && fastifyErr.statusCode < 500) {
      return reply.status(fastifyErr.statusCode).send({
        code: fastifyErr.code ?? ERROR_CODES.VALIDATION_ERROR,
        message: fastifyErr.message ?? 'Solicitud inválida.',
      });
    }

    request.log.error(err, 'Unhandled server error');
    return reply.status(500).send({
      code: ERROR_CODES.INTERNAL_ERROR,
      message: 'Error interno del servidor.',
    });
  });

  await app.register(cookie);

  if (options.corsOrigin) {
    await app.register(cors, {
      origin: options.corsOrigin,
      credentials: true,
    });
  }

  app.get('/health', { config: { auth: 'public' } }, async () => {
    await options.pool.query('SELECT 1');
    return { status: 'ok' };
  });

  await app.register(authPlugin, {
    pool: options.pool,
    cookieSecure: options.cookieSecure,
    internalApiToken: options.internalApiToken,
  });

  await app.register(authRoutes, {
    pool: options.pool,
    cookieSecure: options.cookieSecure,
  });

  await app.register(adminUsersRoutes, {
    pool: options.pool,
  });

  await app.register(adminCompanyRoutes, {
    pool: options.pool,
  });

  await app.register(adminCatalogRoutes, {
    pool: options.pool,
  });

  await app.register(adminTrackingRoutes, {
    pool: options.pool,
  });

  await app.register(adminFuelReferenceRoutes, {
    pool: options.pool,
  });

  const osrmTimeoutMs =
    options.osrm?.timeoutMs ??
    parsePositiveInt(process.env.OSRM_TIMEOUT_MS, 3000);
  const osrmClient = createOsrmClient({
    baseUrl: options.osrm?.baseUrl || process.env.OSRM_BASE_URL || 'http://osrm:5000',
    originSnapRadiusM:
      options.osrm?.originSnapRadiusM ??
      parsePositiveInt(process.env.OSRM_ORIGIN_SNAP_RADIUS_M, 500),
    destSnapRadiusM:
      options.osrm?.destSnapRadiusM ??
      parsePositiveInt(process.env.OSRM_DEST_SNAP_RADIUS_M, 2000),
    timeoutMs: osrmTimeoutMs,
    fetch: options.osrm?.fetch,
  });

  await app.register(ordersRoutes, {
    pool: options.pool,
    osrmClient,
    appTimezone: options.appTimezone || process.env.APP_TIMEZONE || 'America/Mexico_City',
  });

  await app.register(boardNoticesRoutes, {
    pool: options.pool,
  });

  await app.register(dispatchRoutes, {
    pool: options.pool,
    osrmClient,
    appTimezone: options.appTimezone || process.env.APP_TIMEZONE || 'America/Mexico_City',
  });

  await app.register(catalogRoutes, {
    pool: options.pool,
  });

  await app.register(tripRoutes, {
    pool: options.pool,
    osrmClient,
    appTimezone: options.appTimezone || process.env.APP_TIMEZONE || 'America/Mexico_City',
  });

  await app.register(fuelRoutes, {
    pool: options.pool,
    appTimezone: options.appTimezone || process.env.APP_TIMEZONE || 'America/Mexico_City',
    osrmClient,
    osrmTimeoutMs,
    osrmRoutingVersion: resolveFuelRoutingVersion(
      options.osrm?.routingVersion ?? process.env.OSRM_ROUTING_VERSION,
    ),
  });

  await app.register(telemetryRoutes, {
    pool: options.pool,
    // El ETA vivo necesita OSRM, y solo este proceso lo tiene (AD-11, AD-34).
    osrm: osrmClient,
    appTimezone: options.appTimezone || process.env.APP_TIMEZONE || 'America/Mexico_City',
    stream: options.telemetryStream ?? {
      maxClients: parsePositiveInt(process.env.TELEMETRY_STREAM_MAX_CLIENTS, 20),
      pollMs: parsePositiveInt(process.env.TELEMETRY_STREAM_POLL_MS, 2000),
    },
  });

  await app.register(analysisRoutes, {
    pool: options.pool,
    appTimezone: options.appTimezone || process.env.APP_TIMEZONE || 'America/Mexico_City',
  });

  await app.register(deviceRoutes, {
    pool: options.pool,
    appTimezone: options.appTimezone || process.env.APP_TIMEZONE || 'America/Mexico_City',
  });

  await app.register(mobileRoutes, {
    pool: options.pool,
    appTimezone: options.appTimezone || process.env.APP_TIMEZONE || 'America/Mexico_City',
    minAppVersion: resolveMinAppVersion(
      options.mobile?.minAppVersion ?? process.env.MOBILE_MIN_APP_VERSION,
      '1.0.0',
    ),
    minBuild:
      options.mobile?.minBuild ??
      parseNonNegativeIntFromEnv(process.env.MOBILE_MIN_BUILD, 1),
    now: options.mobile?.now,
  });

  await app.register(deliveriesRoutes, {
    pool: options.pool,
    appTimezone: options.appTimezone || process.env.APP_TIMEZONE || 'America/Mexico_City',
    now: options.mobile?.now,
  });

  return app;
}
