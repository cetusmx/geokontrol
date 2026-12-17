import type { Pool } from 'pg';
import {
  ANALYSIS_DEFAULT_WINDOW_DAYS,
  AppError,
  ERROR_CODES,
  addCalendarDays,
  computeAnalysisRetention,
  getTodayInTimezone,
  type AnalysisFilters,
  type AnalysisTripListQuery,
  type AnalysisTripListResponse,
  type AnalysisTripListItem,
} from '@geokontrol/core';
import {
  ANALYSIS_TRIP_SELECT,
  mapAnalysisTripListItem,
  validationError,
  type AnalysisTripRow,
} from './shared.js';

export interface ListAnalysisTripsOptions {
  appTimezone: string;
  env?: Record<string, string | undefined>;
  now?: Date;
}

interface CursorRow {
  id: string;
  operational_date: string;
  planned_departure_at: Date | string;
  trip_number: number | string;
  status: string;
  unit_id: string;
}

function retentionMessage(months: number, startDate: string): string {
  const period = months === 36 ? '3 años' : `${months} meses`;
  return `La fecha está fuera de la retención de ${period}. Puedes consultar desde el ${startDate}.`;
}

export async function listAnalysisTrips(
  pool: Pool,
  query: AnalysisTripListQuery,
  options: ListAnalysisTripsOptions,
): Promise<AnalysisTripListResponse> {
  const now = options.now ?? new Date();
  const timezone = options.appTimezone;
  const today = getTodayInTimezone(timezone, now);
  const retention = computeAnalysisRetention(now, timezone, options.env ?? process.env);
  const limit = query.limit ?? 50;

  if (query.date !== undefined && (query.from !== undefined || query.to !== undefined)) {
    const message = 'No puedes combinar date con from/to.';
    throw validationError({ date: [message], from: [message], to: [message] });
  }

  let mode: AnalysisFilters['mode'];
  let from: string;
  let to: string;
  let date: string | null = null;
  const unitId = query.unitId ?? null;

  if (query.date !== undefined) {
    if (!unitId) {
      throw validationError({ unitId: ['Selecciona la unidad de la jornada.'] });
    }
    if (query.date > today) {
      throw validationError({ date: ['La fecha no puede ser futura.'] });
    }
    if (query.date < retention.startDate) {
      const message = retentionMessage(retention.months, retention.startDate);
      throw validationError({ date: [message] }, message);
    }
    mode = 'jornada';
    from = query.date;
    to = query.date;
    date = query.date;
  } else {
    mode = 'lista';
    const hasFrom = query.from !== undefined;
    const hasTo = query.to !== undefined;
    if (hasFrom !== hasTo) {
      const message = 'Indica Desde y Hasta.';
      throw validationError({ from: [message], to: [message] });
    }
    if (hasFrom && hasTo) {
      from = query.from!;
      to = query.to!;
      if (from > to) {
        const message = 'La fecha Desde no puede ser posterior a Hasta.';
        throw validationError({ from: [message], to: [message] });
      }
      if (from > today || to > today) {
        const message = 'La fecha no puede ser futura.';
        const fields: Record<string, string[]> = {};
        if (from > today) fields.from = [message];
        if (to > today) fields.to = [message];
        throw validationError(fields);
      }
      const fromBeforeRetention = from < retention.startDate;
      const toBeforeRetention = to < retention.startDate;
      if (fromBeforeRetention || toBeforeRetention) {
        const message = retentionMessage(retention.months, retention.startDate);
        const fields: Record<string, string[]> = {};
        if (fromBeforeRetention) fields.from = [message];
        if (toBeforeRetention) fields.to = [message];
        throw validationError(fields, message);
      }
    } else {
      from = addCalendarDays(today, -(ANALYSIS_DEFAULT_WINDOW_DAYS - 1));
      to = today;
    }
  }

  const filters: AnalysisFilters = { mode, unitId, from, to, date };

  let cursorRow: CursorRow | null = null;
  if (query.cursor !== undefined) {
    const cursorRes = await pool.query<CursorRow>(
      `SELECT id, operational_date::text AS operational_date,
              planned_departure_at, trip_number, status, unit_id
         FROM trips
        WHERE id = $1`,
      [query.cursor],
    );
    const row = cursorRes.rows[0];
    const belongs =
      row !== undefined &&
      (row.status === 'cerrado' || row.status === 'cancelado') &&
      row.operational_date >= from &&
      row.operational_date <= to &&
      (unitId === null || row.unit_id === unitId);
    if (!row || !belongs) {
      throw validationError({ cursor: ['El cursor no corresponde al filtro.'] });
    }
    cursorRow = row;
  }

  const buildWhere = (includeCursor: boolean): { clause: string; params: unknown[] } => {
    const params: unknown[] = [from, to];
    let clause = `WHERE t.status IN ('cerrado', 'cancelado')
      AND t.operational_date >= $1::date
      AND t.operational_date <= $2::date`;
    if (unitId !== null) {
      params.push(unitId);
      clause += ` AND t.unit_id = $${params.length}::uuid`;
    }
    if (includeCursor && cursorRow !== null) {
      params.push(
        cursorRow.operational_date,
        cursorRow.planned_departure_at,
        cursorRow.trip_number,
        cursorRow.id,
      );
      const base = params.length - 3;
      clause += ` AND (t.operational_date, t.planned_departure_at, t.trip_number, t.id)
        < ($${base}::date, $${base + 1}::timestamptz, $${base + 2}::integer, $${base + 3}::uuid)`;
    }
    return { clause, params };
  };

  const where = buildWhere(true);
  const listParams = [...where.params, limit + 1];
  const listRes = await pool.query<AnalysisTripRow>(
    `${ANALYSIS_TRIP_SELECT}
      ${where.clause}
      ORDER BY t.operational_date DESC,
               t.planned_departure_at DESC,
               t.trip_number DESC,
               t.id DESC
      LIMIT $${listParams.length}`,
    listParams,
  );

  const mapped = listRes.rows.map(mapAnalysisTripListItem);
  const hasMore = mapped.length > limit;
  const items: AnalysisTripListItem[] = hasMore ? mapped.slice(0, limit) : mapped;
  const nextCursor = hasMore && items.length > 0 ? items[items.length - 1]!.id : null;

  const response: AnalysisTripListResponse = {
    items,
    nextCursor,
    filters,
    retention,
    today,
  };

  if (query.includeCount === true) {
    const countWhere = buildWhere(false);
    const countRes = await pool.query<{ total: string }>(
      `SELECT count(*)::text AS total
         FROM trips t
        ${countWhere.clause}`,
      countWhere.params,
    );
    response.counts = { total: Number(countRes.rows[0]?.total ?? '0') };
  }

  return response;
}

/** Alias de arquitectura para el lector de lista. */
export const loadAnalysisTripList = listAnalysisTrips;
