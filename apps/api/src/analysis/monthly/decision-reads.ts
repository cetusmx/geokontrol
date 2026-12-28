import type { Pool } from 'pg';
import type {
  DecisionDetail,
  DecisionListQuery,
  DecisionListResponse,
  DecisionState,
  DecisionSummary,
  QuarterlyDecisionsResponse,
} from '@geokontrol/core';
import { quarterBounds } from '@geokontrol/analysis';
import { withRepeatableReadReadOnly } from '../../db.js';
import {
  DECISION_SELECT,
  loadCitedByMap,
  loadDecisionDetail,
  mapDecisionSummary,
  periodDate,
  type DecisionRow,
} from './decision-shared.js';
import { validationError } from './shared.js';

function emptyStateCounts(): Record<DecisionState, number> {
  return { borrador: 0, en_seguimiento: 0, medido: 0, no_medible: 0 };
}

interface FilterInput {
  effectPeriod?: string;
  unitId?: string;
  metric?: string;
  scope?: string;
  state?: string;
}

function buildFilter(
  input: FilterInput,
  options: { includeState: boolean; startIndex?: number },
): { sql: string; params: unknown[] } {
  const clauses: string[] = [];
  const params: unknown[] = [];
  const add = (value: unknown, cast: string, template: (placeholder: string) => string) => {
    params.push(value);
    clauses.push(template(`$${params.length}${cast}`));
  };
  if (input.effectPeriod !== undefined) {
    add(periodDate(input.effectPeriod), '::date', (p) => `d.effect_period = ${p}`);
  }
  if (input.unitId !== undefined) {
    add(input.unitId.toLowerCase(), '::uuid', (p) => `d.unit_id = ${p}`);
  }
  if (input.metric !== undefined) {
    add(input.metric, '::text', (p) => `d.metric = ${p}`);
  }
  if (input.scope !== undefined) {
    add(input.scope, '::text', (p) => `d.scope = ${p}`);
  }
  if (options.includeState && input.state !== undefined) {
    add(input.state, '::text', (p) => `d.status = ${p}`);
  }
  return {
    sql: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
    params,
  };
}

export async function listDecisions(
  pool: Pool,
  query: DecisionListQuery,
): Promise<DecisionListResponse> {
  const limit = query.limit ?? 50;
  const unitIdFilter = query.unitId?.toLowerCase();
  const cursorFilter = query.cursor?.toLowerCase();
  const filterInput: FilterInput = {
    effectPeriod: query.effectPeriod,
    unitId: unitIdFilter,
    metric: query.metric,
    scope: query.scope,
    state: query.state,
  };
  return withRepeatableReadReadOnly(pool, async (client) => {
    let cursorRow: {
      id: string;
      created_at: string;
      effect_period: string;
      unit_id: string | null;
      metric: string;
      scope: string;
      status: string;
    } | null = null;
    if (cursorFilter !== undefined) {
      const cursorRes = await client.query<{
        id: string;
        created_at: string;
        effect_period: string;
        unit_id: string | null;
        metric: string;
        scope: string;
        status: string;
      }>(
        `SELECT id, created_at::text AS created_at,
                to_char(effect_period, 'YYYY-MM') AS effect_period,
                unit_id, metric, scope, status
           FROM analysis_manager_decisions
          WHERE id = $1::uuid`,
        [cursorFilter],
      );
      const row = cursorRes.rows[0];
      const belongs =
        row !== undefined &&
        (query.effectPeriod === undefined || row.effect_period === query.effectPeriod) &&
        (unitIdFilter === undefined || row.unit_id === unitIdFilter) &&
        (query.metric === undefined || row.metric === query.metric) &&
        (query.scope === undefined || row.scope === query.scope) &&
        (query.state === undefined || row.status === query.state);
      if (!row || !belongs) {
        throw validationError(
          { cursor: ['El cursor no corresponde al filtro.'] },
          'El cursor no corresponde al filtro.',
        );
      }
      cursorRow = row;
    }

    const totalFilter = buildFilter(filterInput, { includeState: true });
    const totalRes = await client.query<{ total: string }>(
      `SELECT count(*)::text AS total
         FROM analysis_manager_decisions d
         ${totalFilter.sql}`,
      totalFilter.params,
    );
    const total = Number(totalRes.rows[0]?.total ?? '0');

    const stateFilter = buildFilter(filterInput, { includeState: false });
    const byStateRes = await client.query<{ status: DecisionState; total: string }>(
      `SELECT d.status, count(*)::text AS total
         FROM analysis_manager_decisions d
         ${stateFilter.sql}
        GROUP BY d.status`,
      stateFilter.params,
    );
    const byState = emptyStateCounts();
    for (const row of byStateRes.rows) {
      if (row.status in byState) {
        byState[row.status] = Number(row.total);
      }
    }

    const listFilter = buildFilter(filterInput, { includeState: true });
    const params = [...listFilter.params];
    let whereSql = listFilter.sql;
    if (cursorRow) {
      params.push(cursorRow.created_at, cursorRow.id);
      const base = params.length - 1;
      const cursorClause = `(d.created_at, d.id) < ($${base}::timestamptz, $${base + 1}::uuid)`;
      whereSql =
        whereSql.length > 0 ? `${whereSql} AND ${cursorClause}` : `WHERE ${cursorClause}`;
    }
    params.push(limit + 1);
    const rowsRes = await client.query<DecisionRow>(
      `${DECISION_SELECT}
        ${whereSql}
        ORDER BY d.created_at DESC, d.id DESC
        LIMIT $${params.length}`,
      params,
    );
    const hasMore = rowsRes.rows.length > limit;
    const selected = hasMore ? rowsRes.rows.slice(0, limit) : rowsRes.rows;
    const citedByMap = await loadCitedByMap(
      client,
      selected.map((row) => row.id),
    );
    const items: DecisionSummary[] = selected.map((row) =>
      mapDecisionSummary(row, citedByMap.get(row.id) ?? []),
    );
    const nextCursor = hasMore && items.length > 0 ? items[items.length - 1]!.id : null;
    return {
      items,
      nextCursor,
      filters: {
        effectPeriod: query.effectPeriod ?? null,
        unitId: unitIdFilter ?? null,
        metric: query.metric ?? null,
        scope: query.scope ?? null,
        state: query.state ?? null,
      },
      counts: { total, byState },
    };
  });
}

export async function getDecisionDetail(pool: Pool, id: string): Promise<DecisionDetail> {
  return withRepeatableReadReadOnly(pool, (client) => loadDecisionDetail(client, id));
}

export async function getQuarterlyDecisions(
  pool: Pool,
  query: { year: number; quarter: number },
): Promise<QuarterlyDecisionsResponse> {
  const bounds = quarterBounds(query.year, query.quarter);
  return withRepeatableReadReadOnly(pool, async (client) => {
    const rowsRes = await client.query<DecisionRow>(
      `${DECISION_SELECT}
        WHERE d.published_at IS NOT NULL
          AND d.status <> 'borrador'
          AND d.effect_period >= $1::date
          AND d.effect_period < $2::date
        ORDER BY d.effect_period DESC, d.created_at DESC, d.id DESC`,
      [periodDate(bounds.startMonth), periodDate(bounds.endMonthExclusive)],
    );
    const citedByMap = await loadCitedByMap(
      client,
      rowsRes.rows.map((row) => row.id),
    );
    const decisions = rowsRes.rows.map((row) =>
      mapDecisionSummary(row, citedByMap.get(row.id) ?? []),
    );
    return {
      year: query.year,
      quarter: query.quarter,
      period: bounds.period,
      grouping: 'periodo_efecto',
      summary: {
        publishedCount: decisions.length,
        measuredCount: decisions.filter((d) => d.state === 'medido').length,
        sustainedCount: decisions.filter((d) => d.nextPeriod.result === 'sostiene').length,
        inFollowUpCount: decisions.filter((d) => d.state === 'en_seguimiento').length,
        notMeasurableCount: decisions.filter((d) => d.state === 'no_medible').length,
      },
      decisions,
      filters: { year: query.year, quarter: query.quarter },
    };
  });
}
