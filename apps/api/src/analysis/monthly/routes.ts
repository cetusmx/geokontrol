import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import {
  AppError,
  ERROR_CODES,
  ExportAuditEventSchema,
  MonthlyExportQuerySchema,
  MonthlyNonComparablesQuerySchema,
  MonthlyReportQuerySchema,
  MonthlyReportViewSchema,
  MonthlyUnitParamsSchema,
  MonthlyUnitQuerySchema,
  MonthlyUnitViewSchema,
  NonComparableListResponseSchema,
  PrintAuditRequestSchema,
  ReconcileMonthlyRequestSchema,
  ReconcileMonthlyResponseSchema,
} from '@geokontrol/core';
import { getMonthlyReport, getMonthlyUnitView, listMonthlyNonComparables } from './reads.js';
import { createMonthlyPrintAudit, exportMonthlyCsv } from './export.js';
import { reconcileMonthly } from './reconcile.js';

export interface AnalysisMonthlyRoutesOptions {
  pool: Pool;
  appTimezone: string;
}

export async function analysisMonthlyRoutes(
  fastify: FastifyInstance,
  options: AnalysisMonthlyRoutesOptions,
): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/api/v1/analysis/monthly',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        querystring: MonthlyReportQuerySchema,
        response: { 200: MonthlyReportViewSchema },
      },
    },
    async (request) =>
      getMonthlyReport(options.pool, request.query, {
        appTimezone: options.appTimezone,
        env: process.env,
      }),
  );

  app.get(
    '/api/v1/analysis/monthly/non-comparables',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        querystring: MonthlyNonComparablesQuerySchema,
        response: { 200: NonComparableListResponseSchema },
      },
    },
    async (request) =>
      listMonthlyNonComparables(
        options.pool,
        {
          month: request.query.month,
          unitId: request.query.unitId,
          reason: request.query.reason,
          limit: request.query.limit,
          cursor: request.query.cursor,
        },
        { appTimezone: options.appTimezone, env: process.env },
      ),
  );

  app.get(
    '/api/v1/analysis/monthly/units/:unitId',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        params: MonthlyUnitParamsSchema,
        querystring: MonthlyUnitQuerySchema,
        response: { 200: MonthlyUnitViewSchema },
      },
    },
    async (request) =>
      getMonthlyUnitView(
        options.pool,
        request.params.unitId.toLowerCase(),
        request.query,
        { appTimezone: options.appTimezone, env: process.env },
      ),
  );

  app.get(
    '/api/v1/analysis/monthly/export',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        querystring: MonthlyExportQuerySchema,
      },
    },
    async (request, reply) => {
      const user = request.authUser;
      if (!user) {
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Sesión no iniciada o expirada.');
      }
      const result = await exportMonthlyCsv(
        options.pool,
        request.query,
        { id: user.id, fullName: user.fullName },
        { appTimezone: options.appTimezone, env: process.env },
      );
      reply.header('Content-Type', 'text/csv; charset=utf-8');
      reply.header(
        'Content-Disposition',
        `attachment; filename="${result.filename}"`,
      );
      reply.header('X-Export-Audit-Id', result.auditId);
      reply.header('X-Export-Audit-At', result.auditAt);
      return reply.send(result.content);
    },
  );

  app.post(
    '/api/v1/analysis/monthly/print-audit',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        body: PrintAuditRequestSchema,
        response: { 201: ExportAuditEventSchema },
      },
    },
    async (request, reply) => {
      const user = request.authUser;
      if (!user) {
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Sesión no iniciada o expirada.');
      }
      const event = await createMonthlyPrintAudit(
        options.pool,
        request.body ?? {},
        { id: user.id, fullName: user.fullName },
        { appTimezone: options.appTimezone, env: process.env },
      );
      return reply.code(201).send(event);
    },
  );

  app.post(
    '/api/v1/internal/analysis/monthly/reconcile',
    {
      config: { auth: 'internal' },
      schema: {
        body: ReconcileMonthlyRequestSchema,
        response: { 200: ReconcileMonthlyResponseSchema },
      },
    },
    async (request) =>
      reconcileMonthly(options.pool, request.body ?? {}, {
        appTimezone: options.appTimezone,
        env: process.env,
        log: (event) => request.log.info(event),
      }),
  );
}
