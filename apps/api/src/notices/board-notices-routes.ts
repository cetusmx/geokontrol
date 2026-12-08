import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import {
  ListBoardNoticesQuerySchema,
  ListBoardNoticesResponseSchema,
  type BoardNotice,
  type BoardNoticeStatus,
  type BoardNoticeType,
} from '@geokontrol/core';

export interface BoardNoticesRoutesOptions {
  pool: Pool;
}

interface BoardNoticeRow {
  id: string;
  order_id: string;
  notice_type: BoardNoticeType;
  status: BoardNoticeStatus;
  erp_folio_snapshot: string;
  customer_name_snapshot: string;
  reason: string | null;
  created_by: string;
  created_at: Date | string;
  resolved_by: string | null;
  resolved_at: Date | string | null;
}

function mapBoardNotice(row: BoardNoticeRow): BoardNotice {
  return {
    id: row.id,
    orderId: row.order_id,
    noticeType: row.notice_type,
    status: row.status,
    erpFolioSnapshot: row.erp_folio_snapshot,
    customerNameSnapshot: row.customer_name_snapshot,
    reason: row.reason,
    createdBy: row.created_by,
    createdAt: new Date(row.created_at).toISOString(),
    resolvedBy: row.resolved_by,
    resolvedAt: row.resolved_at ? new Date(row.resolved_at).toISOString() : null,
  };
}

export async function boardNoticesRoutes(
  fastify: FastifyInstance,
  options: BoardNoticesRoutesOptions,
): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/api/v1/board-notices',
    {
      config: { roles: ['supervisor', 'dueno'] },
      schema: {
        querystring: ListBoardNoticesQuerySchema,
        response: { 200: ListBoardNoticesResponseSchema },
      },
    },
    async (request) => {
      const { status, noticeType, since, limit, cursor } = request.query;

      const conditions: string[] = [];
      const params: unknown[] = [];

      if (status) {
        params.push(status);
        conditions.push(`status = $${params.length}`);
      }
      if (noticeType) {
        params.push(noticeType);
        conditions.push(`notice_type = $${params.length}`);
      }
      if (since) {
        params.push(since);
        conditions.push(`created_at >= $${params.length}::timestamptz`);
      }

      if (cursor) {
        const cursorRes = await options.pool.query<{
          id: string;
          created_at: Date | string;
        }>(`SELECT id, created_at FROM order_board_notices WHERE id = $1`, [cursor]);
        const cursorRow = cursorRes.rows[0];
        if (!cursorRow) {
          return { items: [], nextCursor: null };
        }
        params.push(cursorRow.created_at, cursorRow.id);
        conditions.push(`(created_at, id) < ($${params.length - 1}, $${params.length})`);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const fetchLimit = limit + 1;
      params.push(fetchLimit);

      const res = await options.pool.query<BoardNoticeRow>(
        `SELECT
           id,
           order_id,
           notice_type,
           status,
           erp_folio_snapshot,
           customer_name_snapshot,
           reason,
           created_by,
           created_at,
           resolved_by,
           resolved_at
         FROM order_board_notices
         ${whereClause}
         ORDER BY created_at DESC, id DESC
         LIMIT $${params.length}`,
        params,
      );

      const hasMore = res.rows.length > limit;
      const slice = hasMore ? res.rows.slice(0, limit) : res.rows;
      const lastItem = slice[slice.length - 1];

      return {
        items: slice.map(mapBoardNotice),
        nextCursor: hasMore && lastItem ? lastItem.id : null,
      };
    },
  );
}
