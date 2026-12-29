import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import { DispatchCatalogsSchema } from '@geokontrol/core';
import { withTransaction } from '../db.js';
import { loadCatalogs } from './trips/catalogos.js';

export interface CatalogRoutesOptions {
  pool: Pool;
}

/**
 * Una sola llamada para las cinco listas activas y los dos parámetros del
 * despacho: evita cinco viajes al abrir el armado (E02-S3).
 */
export async function catalogRoutes(
  fastify: FastifyInstance,
  options: CatalogRoutesOptions,
): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/api/v1/dispatch/catalogs',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: { response: { 200: DispatchCatalogsSchema } },
    },
    async () => {
      return withTransaction(options.pool, (client) => loadCatalogs(client));
    },
  );
}
