import type { Pool } from 'pg';
import {
  AppError,
  ERROR_CODES,
  dayRangeInTimezone,
  type FuelLoadListResponse,
} from '@geokontrol/core';
import { assertValidFuelDateRange } from './shared.js';
import {
  loadAssignmentsForUnits,
  mapSummaryRow,
  type LoadDbRow,
} from './load-shared.js';

export interface ListFuelLoadsOptions {
  unitId?: string;
  isFull?: boolean;
  from?: string;
  to?: string;
  limit: number;
  cursor?: string;
  appTimezone: string;
}

export async function listFuelLoads(
  pool: Pool,
  options: ListFuelLoadsOptions,
): Promise<FuelLoadListResponse> {
  assertValidFuelDateRange(options.from, options.to);
  const filters: string[] = [];
  const params: unknown[] = [];
  const push = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };

  if (options.unitId) {
    filters.push(`fl.unit_id = ${push(options.unitId)}`);
  }
  if (options.isFull !== undefined) {
    filters.push(`fl.is_full = ${push(options.isFull)}`);
  }
  if (options.from) {
    const range = dayRangeInTimezone(options.appTimezone, options.from);
    filters.push(`fl.occurred_at >= ${push(range.from)}::timestamptz`);
  }
  if (options.to) {
    const range = dayRangeInTimezone(options.appTimezone, options.to);
    filters.push(`fl.occurred_at < ${push(range.to)}::timestamptz`);
  }
  const filterSql = filters.length > 0 ? `WHERE ${filters.join(' AND ')}` : '';
  const filterParams = [...params];

  let cursorSql = '';
  if (options.cursor) {
    const cursorRes = await pool.query<{
      id: string;
      unit_id: string;
      occurred_at: Date | string;
      captured_at: Date | string;
      is_full: boolean;
    }>(
      `SELECT id, unit_id, occurred_at, captured_at, is_full
         FROM fuel_loads
        WHERE id = $1`,
      [options.cursor],
    );
    const cursorRow = cursorRes.rows[0];
    if (!cursorRow) {
      const message = 'El cursor no corresponde a una carga válida.';
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, { cursor: [message] });
    }
    let cursorValid = true;
    if (options.unitId && cursorRow.unit_id !== options.unitId.toLowerCase()) cursorValid = false;
    if (options.isFull !== undefined && cursorRow.is_full !== options.isFull) cursorValid = false;
    if (options.from) {
      const range = dayRangeInTimezone(options.appTimezone, options.from);
      if (new Date(cursorRow.occurred_at).getTime() < new Date(range.from).getTime()) {
        cursorValid = false;
      }
    }
    if (options.to) {
      const range = dayRangeInTimezone(options.appTimezone, options.to);
      if (new Date(cursorRow.occurred_at).getTime() >= new Date(range.to).getTime()) {
        cursorValid = false;
      }
    }
    if (!cursorValid) {
      const message = 'El cursor no corresponde al filtro de la consulta.';
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, { cursor: [message] });
    }
    const occurredParam = push(cursorRow.occurred_at);
    const capturedParam = push(cursorRow.captured_at);
    const idParam = push(cursorRow.id);
    cursorSql = `AND (
      fl.occurred_at, fl.captured_at, fl.id
    ) < (${occurredParam}::timestamptz, ${capturedParam}::timestamptz, ${idParam}::uuid)`;
  }

  const totalRes = await pool.query<{ total: number | string }>(
    `SELECT count(*)::int AS total FROM fuel_loads fl ${filterSql}`,
    filterParams,
  );
  const total = Number(totalRes.rows[0]?.total ?? 0);

  const limitParam = push(options.limit + 1);
  const pageRes = await pool.query<LoadDbRow>(
    `SELECT fl.id,
            fl.unit_id,
            u.code AS unit_code,
            u.plate AS unit_plate,
            fl.occurred_at,
            fl.captured_at,
            fl.captured_by,
            cb.full_name AS captured_by_name,
            fl.liters,
            fl.cost_mxn,
            fl.is_full,
            fl.note,
            fl.corrected_by,
            fl.corrected_at,
            fl.version,
            EXISTS (SELECT 1 FROM fuel_load_photos p WHERE p.fuel_load_id = fl.id) AS has_photo
       FROM fuel_loads fl
       JOIN units u ON u.id = fl.unit_id
       JOIN users cb ON cb.id = fl.captured_by
       ${filterSql}
       ${cursorSql}
      ORDER BY fl.occurred_at DESC, fl.captured_at DESC, fl.id DESC
      LIMIT ${limitParam}`,
    params,
  );

  const hasMore = pageRes.rows.length > options.limit;
  const pageRows = hasMore ? pageRes.rows.slice(0, options.limit) : pageRes.rows;
  const assignments = await loadAssignmentsForUnits(
    pool,
    pageRows.map((row) => row.unit_id),
  );
  const items = pageRows.map((row) => mapSummaryRow(row, assignments.get(row.id)));
  const nextCursor =
    hasMore && pageRows.length > 0 ? pageRows[pageRows.length - 1]!.id : null;
  return { items, counts: { total }, nextCursor };
}
