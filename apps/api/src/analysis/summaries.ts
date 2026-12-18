import type { Pool } from 'pg';
import {
  ANALYSIS_SUMMARIES_LIMIT_DEFAULT,
  computeAnalysisRetention,
  getTodayInTimezone,
  type AnalysisFreeze,
  type AnalysisSummariesQuery,
  type AnalysisSummariesResponse,
  type AnalysisSummaryPayload,
  type AnalysisSummaryRecord,
  type AnalysisVerdictFilter,
  type TripVerdict,
} from '@geokontrol/core';
import { withRepeatableReadReadOnly } from '../db.js';
import { normalizeSummary } from './detail.js';
import {
  ANALYSIS_SUMMARIES_SELECT,
  isoOrNull,
  mapAnalysisTripListItem,
  parseJsonObject,
  validationError,
  type AnalysisTripRow,
} from './shared.js';

export interface ListAnalysisSummariesOptions {
  appTimezone: string;
  env?: Record<string, string | undefined>;
  now?: Date;
}

interface SummaryTripRow extends AnalysisTripRow {
  content: unknown;
  fuel: unknown;
}

interface SummaryCursorRow {
  id: string;
  operational_date: string;
  planned_departure_at: Date | string;
  trip_number: number | string;
  status: string;
  unit_id: string;
  verdict: TripVerdict | null;
  summary_status: 'pendiente' | 'en_calculo' | 'listo';
}

function retentionMessage(months: number, startDate: string): string {
  const period = months === 36 ? '3 años' : `${months} meses`;
  return `La fecha está fuera de la retención de ${period}. Puedes consultar desde el ${startDate}.`;
}

function matchesVerdictFilter(
  verdict: TripVerdict | null,
  filter: AnalysisVerdictFilter | null,
): boolean {
  if (filter === null) return true;
  if (filter === 'sin_veredicto') return verdict === null;
  return verdict === filter;
}

/**
 * Lectura por rango de resúmenes materializados para `E06` (`AD-67`,
 * `E08-REQ-52/53/54/69`): una instantánea `REPEATABLE READ READ ONLY`, sin
 * recalcular ni crear resúmenes.
 */
export async function loadAnalysisSummariesByRange(
  pool: Pool,
  query: AnalysisSummariesQuery,
  options: ListAnalysisSummariesOptions,
): Promise<AnalysisSummariesResponse> {
  const now = options.now ?? new Date();
  const timezone = options.appTimezone;
  const today = getTodayInTimezone(timezone, now);
  const retention = computeAnalysisRetention(now, timezone, options.env ?? process.env);
  const limit = query.limit ?? ANALYSIS_SUMMARIES_LIMIT_DEFAULT;

  if (query.from === undefined || query.to === undefined) {
    const message = 'Indica Desde y Hasta.';
    throw validationError({ from: [message], to: [message] }, message);
  }
  const from = query.from;
  const to = query.to;
  if (from > to) {
    const message = 'La fecha Desde no puede ser posterior a Hasta.';
    throw validationError({ from: [message], to: [message] }, message);
  }
  if (from > today || to > today) {
    const message = 'La fecha no puede ser futura.';
    const fields: Record<string, string[]> = {};
    if (from > today) fields.from = [message];
    if (to > today) fields.to = [message];
    throw validationError(fields, message);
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

  const unitId = query.unitId ?? null;
  const verdictFilter = query.verdict ?? null;
  const summaryStatusFilter = query.summaryStatus ?? null;

  return withRepeatableReadReadOnly(pool, async (client) => {
    let cursorRow: SummaryCursorRow | null = null;
    if (query.cursor !== undefined) {
      const cursorRes = await client.query<SummaryCursorRow>(
        `SELECT t.id,
                t.operational_date::text AS operational_date,
                t.planned_departure_at,
                t.trip_number,
                t.status,
                t.unit_id,
                v.verdict,
                COALESCE(s.status, 'pendiente') AS summary_status
           FROM trips t
           LEFT JOIN trip_verdicts v ON v.trip_id = t.id
           LEFT JOIN analysis_trip_summaries s ON s.trip_id = t.id
          WHERE t.id = $1`,
        [query.cursor],
      );
      const row = cursorRes.rows[0];
      const belongs =
        row !== undefined &&
        (row.status === 'cerrado' || row.status === 'cancelado') &&
        row.operational_date >= from &&
        row.operational_date <= to &&
        (unitId === null || row.unit_id === unitId) &&
        matchesVerdictFilter(row.verdict, verdictFilter) &&
        (summaryStatusFilter === null || row.summary_status === summaryStatusFilter);
      if (!row || !belongs) {
        throw validationError({ cursor: ['El cursor no corresponde al filtro.'] });
      }
      cursorRow = row;
    }

    const params: unknown[] = [from, to];
    let clause = `WHERE t.status IN ('cerrado', 'cancelado')
      AND t.operational_date >= $1::date
      AND t.operational_date <= $2::date`;
    if (unitId !== null) {
      params.push(unitId);
      clause += ` AND t.unit_id = $${params.length}::uuid`;
    }
    if (verdictFilter !== null) {
      if (verdictFilter === 'sin_veredicto') {
        clause += ` AND v.verdict IS NULL`;
      } else {
        params.push(verdictFilter);
        clause += ` AND v.verdict = $${params.length}::text`;
      }
    }
    if (summaryStatusFilter !== null) {
      params.push(summaryStatusFilter);
      clause += ` AND COALESCE(s.status, 'pendiente') = $${params.length}::text`;
    }
    if (cursorRow !== null) {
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
    params.push(limit + 1);
    const res = await client.query<SummaryTripRow>(
      `${ANALYSIS_SUMMARIES_SELECT}
        ${clause}
       ORDER BY t.operational_date DESC,
                t.planned_departure_at DESC,
                t.trip_number DESC,
                t.id DESC
       LIMIT $${params.length}`,
      params,
    );

    const mapped = res.rows.map(mapSummaryRecord);
    const hasMore = mapped.length > limit;
    const items = hasMore ? mapped.slice(0, limit) : mapped;
    const nextCursor = hasMore && items.length > 0 ? items[items.length - 1]!.id : null;

    return {
      items,
      nextCursor,
      filters: {
        unitId,
        from,
        to,
        verdict: verdictFilter,
        summaryStatus: summaryStatusFilter,
      },
      retention,
    };
  });
}

function mapSummaryRecord(row: SummaryTripRow): AnalysisSummaryRecord {
  const base = mapAnalysisTripListItem(row);
  let summaryStatus = base.summaryStatus;
  let summary: AnalysisSummaryRecord['summary'] = null;
  let freeze: AnalysisFreeze | null = null;
  let calculatedAt = base.calculatedAt;

  if (row.summary_status === 'listo') {
    const content = parseJsonObject(row.content);
    const fuel = parseJsonObject(row.fuel);
    const normalized =
      content === null || fuel === null ? null : normalizeSummary(content, fuel);
    if (normalized === null) {
      summaryStatus = 'pendiente';
      calculatedAt = null;
    } else {
      summary = normalized;
      if (!('cancelled' in normalized)) {
        const payload = normalized as AnalysisSummaryPayload;
        freeze = payload.freeze;
      }
    }
  } else if (row.summary_status === null) {
    calculatedAt = isoOrNull(row.calculated_at);
  }

  return {
    ...base,
    summaryStatus,
    calculatedAt,
    freeze,
    summary,
  };
}

/** Alias de arquitectura para la lectura por rango de E06. */
export const listAnalysisSummaries = loadAnalysisSummariesByRange;
