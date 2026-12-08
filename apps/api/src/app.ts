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
import { AppError, ERROR_CODES } from '@geokontrol/core';
import { authPlugin } from './auth/plugin.js';
import { authRoutes } from './auth/routes.js';
import { adminUsersRoutes } from './admin/users-routes.js';
import { adminCompanyRoutes } from './admin/company-routes.js';

export interface BuildAppOptions {
  pool: Pool;
  cookieSecure: boolean;
  corsOrigin?: string;
  logger?: boolean;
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

  return app;
}
