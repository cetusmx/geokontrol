import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import {
  AppError,
  CreateDecisionRequestSchema,
  DecisionDetailSchema,
  DecisionIdParamsSchema,
  DecisionListQuerySchema,
  DecisionListResponseSchema,
  ERROR_CODES,
  PublishDecisionRequestSchema,
  QuarterlyDecisionsResponseSchema,
  QuarterlyQuerySchema,
  UpdateDecisionRequestSchema,
} from '@geokontrol/core';
import { assertDecisionWriteRole } from './decision-shared.js';
import { getDecisionDetail, getQuarterlyDecisions, listDecisions } from './decision-reads.js';
import { createDecision, publishDecision, updateDecision } from './decision-writes.js';

export interface AnalysisDecisionRoutesOptions {
  pool: Pool;
}

async function assertOwnerWrite(request: FastifyRequest): Promise<void> {
  const user = request.authUser;
  if (!user) {
    throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Sesión no iniciada o expirada.');
  }
  assertDecisionWriteRole(user.role);
}

export async function analysisDecisionRoutes(
  fastify: FastifyInstance,
  options: AnalysisDecisionRoutesOptions,
): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/api/v1/analysis/decisions',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        querystring: DecisionListQuerySchema,
        response: { 200: DecisionListResponseSchema },
      },
    },
    async (request) => listDecisions(options.pool, request.query),
  );

  app.get(
    '/api/v1/analysis/decisions/quarterly',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        querystring: QuarterlyQuerySchema,
        response: { 200: QuarterlyDecisionsResponseSchema },
      },
    },
    async (request) =>
      getQuarterlyDecisions(options.pool, {
        year: request.query.year,
        quarter: request.query.quarter,
      }),
  );

  app.get(
    '/api/v1/analysis/decisions/:id',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        params: DecisionIdParamsSchema,
        response: { 200: DecisionDetailSchema },
      },
    },
    async (request) => getDecisionDetail(options.pool, request.params.id.toLowerCase()),
  );

  app.post(
    '/api/v1/analysis/decisions',
    {
      config: { roles: ['supervisor', 'dueno'] },
      preValidation: assertOwnerWrite,
      schema: {
        body: CreateDecisionRequestSchema,
        response: { 201: DecisionDetailSchema },
      },
    },
    async (request, reply) => {
      const user = request.authUser;
      if (!user) {
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Sesión no iniciada o expirada.');
      }
      assertDecisionWriteRole(user.role);
      const detail = await createDecision(
        options.pool,
        { id: user.id, fullName: user.fullName },
        request.body,
      );
      return reply.code(201).send(detail);
    },
  );

  app.patch(
    '/api/v1/analysis/decisions/:id',
    {
      config: { roles: ['supervisor', 'dueno'] },
      preValidation: assertOwnerWrite,
      schema: {
        params: DecisionIdParamsSchema,
        body: UpdateDecisionRequestSchema,
        response: { 200: DecisionDetailSchema },
      },
    },
    async (request) => {
      const user = request.authUser;
      if (!user) {
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Sesión no iniciada o expirada.');
      }
      assertDecisionWriteRole(user.role);
      return updateDecision(
        options.pool,
        { id: user.id, fullName: user.fullName },
        request.params.id.toLowerCase(),
        request.body,
      );
    },
  );

  app.post(
    '/api/v1/analysis/decisions/:id/publish',
    {
      config: { roles: ['supervisor', 'dueno'] },
      preValidation: assertOwnerWrite,
      schema: {
        params: DecisionIdParamsSchema,
        body: PublishDecisionRequestSchema,
        response: { 200: DecisionDetailSchema },
      },
    },
    async (request) => {
      const user = request.authUser;
      if (!user) {
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Sesión no iniciada o expirada.');
      }
      assertDecisionWriteRole(user.role);
      return publishDecision(
        options.pool,
        { id: user.id, fullName: user.fullName },
        request.params.id.toLowerCase(),
      );
    },
  );
}
