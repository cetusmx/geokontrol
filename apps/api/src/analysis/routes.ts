import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import {
  AnalysisSummariesQuerySchema,
  AnalysisSummariesResponseSchema,
  AnalysisTripDetailSchema,
  AnalysisTripIdParamsSchema,
  AnalysisTripListQuerySchema,
  AnalysisTripListResponseSchema,
  ReconcileAnalysisRequestSchema,
  ReconcileAnalysisResponseSchema,
} from '@geokontrol/core';
import { listAnalysisTrips } from './list.js';
import { loadAnalysisTripDetail } from './detail.js';
import { loadAnalysisSummariesByRange } from './summaries.js';
import { reconcileAnalysis } from './reconcile.js';
import { analysisMonthlyRoutes } from './monthly/routes.js';
import { analysisDecisionRoutes } from './monthly/decision-routes.js';

export interface AnalysisRoutesOptions {
  pool: Pool;
  appTimezone: string;
}

export async function analysisRoutes(
  fastify: FastifyInstance,
  options: AnalysisRoutesOptions,
): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/api/v1/analysis/trips',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        querystring: AnalysisTripListQuerySchema,
        response: { 200: AnalysisTripListResponseSchema },
      },
    },
    async (request) =>
      listAnalysisTrips(options.pool, request.query, {
        appTimezone: options.appTimezone,
        env: process.env,
      }),
  );

  app.get(
    '/api/v1/analysis/trips/:id',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        params: AnalysisTripIdParamsSchema,
        response: { 200: AnalysisTripDetailSchema },
      },
    },
    async (request) =>
      loadAnalysisTripDetail(options.pool, request.params.id.toLowerCase()),
  );

  app.get(
    '/api/v1/analysis/summaries',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        querystring: AnalysisSummariesQuerySchema,
        response: { 200: AnalysisSummariesResponseSchema },
      },
    },
    async (request) =>
      loadAnalysisSummariesByRange(options.pool, request.query, {
        appTimezone: options.appTimezone,
        env: process.env,
      }),
  );

  // Costura interna de E08: la llama `apps/worker` cada 60 s con
  // `X-Internal-Token`; Caddy bloquea `/api/v1/internal/*`.
  app.post(
    '/api/v1/internal/analysis/reconcile',
    {
      config: { auth: 'internal' },
      schema: {
        body: ReconcileAnalysisRequestSchema,
        response: { 200: ReconcileAnalysisResponseSchema },
      },
    },
    async (request) =>
      reconcileAnalysis(options.pool, request.body ?? {}, {
        appTimezone: options.appTimezone,
        env: process.env,
      }),
  );

  await analysisMonthlyRoutes(fastify, {
    pool: options.pool,
    appTimezone: options.appTimezone,
  });

  await analysisDecisionRoutes(fastify, {
    pool: options.pool,
  });
}
