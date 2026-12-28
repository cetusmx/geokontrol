import type { Pool } from 'pg';
import {
  type DecisionEffect,
  type DecisionMeasurement,
  type DecisionMetric,
  type DecisionScope,
} from '@geokontrol/core';
import {
  buildDecisionMeasurement,
  computeDecisionEffect,
  evaluateDecisionNextPeriod,
  previousMonth,
  type DecisionFleetSnapshot,
  type DecisionPeriodSnapshot,
  type DecisionUnitSnapshot,
} from '@geokontrol/analysis';
import { withTransaction, type DbClient } from '../../db.js';
import {
  decisionScopeSnapshot,
  insertDecisionAudit,
  mapStoredEffect,
  mapStoredMeasurement,
  type DecisionRow,
} from './decision-shared.js';
import { iso, isoOrNull, parseJsonObject } from './shared.js';

interface ReportSnapshotRow {
  id: string;
  coverage: unknown;
  fleet_metrics: unknown;
}

interface UnitReportSnapshotRow {
  id: string;
  comparability_state: DecisionUnitSnapshot['comparabilityState'];
  sample_status: DecisionUnitSnapshot['sampleStatus'];
  comparable_trips: number | string;
  consumption: unknown;
  deviation: unknown;
  expected_time: unknown;
  arrival: unknown;
}

export async function loadDecisionPeriodSnapshot(
  db: DbClient,
  options: {
    period: string;
    scope: DecisionScope;
    unitId: string | null;
    recordedAt?: string | null;
  },
): Promise<DecisionPeriodSnapshot> {
  const periodDate = `${options.period}-01`;
  const reportRes = await db.query<ReportSnapshotRow>(
    `SELECT id, coverage, fleet_metrics
       FROM analysis_monthly_reports
      WHERE period_month = $1::date`,
    [periodDate],
  );
  const report = reportRes.rows[0];
  if (!report) {
    return { kind: 'missing', period: options.period };
  }
  if (options.scope === 'flota') {
    const fleet = parseJsonObject(report.fleet_metrics);
    const coverage = parseJsonObject(report.coverage);
    const comparableTrips = Number(coverage.comparableTrips ?? 0);
    const snapshot: DecisionFleetSnapshot = {
      periodMonth: options.period,
      reportId: report.id,
      comparableTrips: Number.isFinite(comparableTrips) ? comparableTrips : 0,
      consumption: fleet.consumption ?? null,
      deviation: fleet.deviation ?? null,
      expectedTime: fleet.expectedTime ?? null,
      arrival: fleet.arrival ?? null,
      recordedAt: options.recordedAt ?? null,
    };
    return { kind: 'fleet', data: snapshot };
  }

  if (options.unitId === null) {
    return { kind: 'missing', period: options.period };
  }
  const unitRes = await db.query<UnitReportSnapshotRow>(
    `SELECT id,
            comparability_state,
            sample_status,
            comparable_trips,
            consumption,
            deviation,
            expected_time,
            arrival
       FROM analysis_monthly_unit_reports
      WHERE report_id = $1::uuid AND unit_id = $2::uuid`,
    [report.id, options.unitId],
  );
  const unitRow = unitRes.rows[0];
  if (!unitRow) {
    const snapshot: DecisionUnitSnapshot = {
      periodMonth: options.period,
      reportId: report.id,
      comparabilityState: 'sin_datos_suficientes',
      sampleStatus: 'sin_datos',
      comparableTrips: 0,
      consumption: {},
      deviation: {},
      expectedTime: {},
      arrival: {},
      recordedAt: options.recordedAt ?? null,
    };
    return { kind: 'unit', data: snapshot };
  }
  const snapshot: DecisionUnitSnapshot = {
    periodMonth: options.period,
    reportId: report.id,
    comparabilityState: unitRow.comparability_state,
    sampleStatus: unitRow.sample_status,
    comparableTrips: Number(unitRow.comparable_trips ?? 0),
    consumption: unitRow.consumption,
    deviation: unitRow.deviation,
    expectedTime: unitRow.expected_time,
    arrival: unitRow.arrival,
    recordedAt: options.recordedAt ?? null,
  };
  return { kind: 'unit', data: snapshot };
}

export async function captureBeforeMeasurement(
  db: DbClient,
  options: {
    metric: DecisionMetric;
    scope: DecisionScope;
    unitId: string | null;
    effectPeriod: string;
    nowIso: string;
  },
): Promise<DecisionMeasurement> {
  const period = previousMonth(options.effectPeriod);
  const snapshot = await loadDecisionPeriodSnapshot(db, {
    period,
    scope: options.scope,
    unitId: options.unitId,
    recordedAt: options.nowIso,
  });
  return buildDecisionMeasurement({
    metric: options.metric,
    period,
    scope: options.scope,
    snapshot,
    pendingDetail: 'El periodo previo aún no tiene informe cerrado.',
  });
}

export async function measurePeriodForDecision(
  db: DbClient,
  options: {
    metric: DecisionMetric;
    scope: DecisionScope;
    unitId: string | null;
    period: string;
    nowIso: string;
  },
): Promise<{ snapshotFound: boolean; measurement: DecisionMeasurement }> {
  const snapshot = await loadDecisionPeriodSnapshot(db, {
    period: options.period,
    scope: options.scope,
    unitId: options.unitId,
    recordedAt: options.nowIso,
  });
  return {
    snapshotFound: snapshot.kind !== 'missing',
    measurement: buildDecisionMeasurement({
      metric: options.metric,
      period: options.period,
      scope: options.scope,
      snapshot,
      pendingDetail: 'El periodo aún no tiene informe cerrado.',
    }),
  };
}

export interface MeasurePendingOptions {
  now?: Date;
  log?: (event: Record<string, unknown>) => void;
}

export interface MeasurePendingResult {
  decisionsMeasured: number;
  decisionsNextEvaluated: number;
}

/**
 * Completa `after`/`effect`/`next` de decisiones publicadas pendientes desde
 * informes cerrados. Idempotente: el guard y los estados impiden reescribir.
 */
export async function measurePendingDecisions(
  pool: Pool,
  options: MeasurePendingOptions = {},
): Promise<MeasurePendingResult> {
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();
  const log = options.log ?? (() => undefined);
  let decisionsMeasured = 0;
  let decisionsNextEvaluated = 0;

  await withTransaction(pool, async (client) => {
    const pendingRes = await client.query<DecisionRow>(
      `SELECT d.id,
              d.title, d.metric, d.scope, d.unit_id,
              to_char(d.effect_period, 'YYYY-MM') AS effect_period,
              to_char(d.before_period, 'YYYY-MM') AS before_period,
              d.before_state, d.before_value,
              to_char(d.after_period, 'YYYY-MM') AS after_period,
              d.after_state, d.after_value, d.after_filled_at,
              to_char(d.next_period, 'YYYY-MM') AS next_period,
              d.next_state, d.next_value, d.next_result, d.next_evaluated_at,
              d.status, d.effect_state, d.effect_value, d.effect_measured_at,
              d.cites_decision_id, d.created_by, d.created_at,
              d.updated_by, d.updated_at, d.published_by, d.published_at,
              cu.full_name AS created_by_name,
              uu.full_name AS updated_by_name,
              pu.full_name AS published_by_name,
              u.code AS unit_code, u.plate AS unit_plate, u.is_active AS unit_is_active
         FROM analysis_manager_decisions d
         JOIN users cu ON cu.id = d.created_by
         LEFT JOIN users uu ON uu.id = d.updated_by
         LEFT JOIN users pu ON pu.id = d.published_by
         LEFT JOIN units u ON u.id = d.unit_id
        WHERE d.published_at IS NOT NULL
          AND d.status <> 'borrador'
          AND (d.after_state = 'pendiente_cierre' OR d.next_result = 'pendiente')
        ORDER BY d.effect_period ASC, d.created_at ASC, d.id ASC
        FOR UPDATE OF d SKIP LOCKED`,
    );

    for (const row of pendingRes.rows) {
      const before = mapStoredMeasurement(
        row.before_value,
        row.metric,
        row.before_period,
        row.before_state,
      );
      let afterState = row.after_state;
      let effect: DecisionEffect = mapStoredEffect(
        row.effect_value,
        row.effect_state,
        row.effect_measured_at,
      );
      const setClauses: string[] = [];
      const params: unknown[] = [];
      const push = (column: string, value: unknown, cast = '') => {
        params.push(value);
        setClauses.push(`${column} = $${params.length}${cast}`);
      };
      const audits: Array<{
        action: Parameters<typeof insertDecisionAudit>[1]['action'];
        detail: Record<string, unknown>;
      }> = [];
      let changedAfter = false;
      let changedNext = false;

      if (row.after_state === 'pendiente_cierre') {
        const { snapshotFound, measurement: afterMeasurement } = await measurePeriodForDecision(
          client,
          {
            metric: row.metric,
            scope: row.scope,
            unitId: row.unit_id,
            period: row.after_period,
            nowIso,
          },
        );
        if (snapshotFound) {
          const effectComputed = computeDecisionEffect({
            metric: row.metric,
            before,
            after: afterMeasurement,
            measuredAt: nowIso,
          });
          const nextStatus =
            effectComputed.state === 'medido' ? 'medido' : 'no_medible';
          afterState = afterMeasurement.status;
          effect = effectComputed;
          push('after_state', afterMeasurement.status);
          push('after_value', JSON.stringify(afterMeasurement), '::jsonb');
          push('after_filled_at', now, '::timestamptz');
          push('effect_state', effectComputed.state);
          push('effect_value', JSON.stringify(effectComputed), '::jsonb');
          push('effect_measured_at', now, '::timestamptz');
          push('status', nextStatus);
          push('updated_at', now, '::timestamptz');
          audits.push({
            action: 'despues_calculado',
            detail: {
              period: row.after_period,
              status: afterMeasurement.status,
              value: afterMeasurement,
              effect: effectComputed,
            },
          });
          if (nextStatus !== row.status) {
            audits.push({
              action: 'estado_cambiado',
              detail: {
                from: row.status,
                to: nextStatus,
                reason: effectComputed.reason,
                reasonDetail: effectComputed.reasonDetail,
              },
            });
          }
          decisionsMeasured += 1;
          changedAfter = true;
          log({
            level: 'info',
            event: 'analysis_decision_measured',
            decisionId: row.id,
            status: afterMeasurement.status,
            effectState: effectComputed.state,
          });
        }
      }

      if (row.next_result === 'pendiente' && afterState !== 'pendiente_cierre') {
        const { snapshotFound, measurement: nextMeasurement } = await measurePeriodForDecision(
          client,
          {
            metric: row.metric,
            scope: row.scope,
            unitId: row.unit_id,
            period: row.next_period,
            nowIso,
          },
        );
        if (snapshotFound) {
          const nextEvaluation = evaluateDecisionNextPeriod({
            metric: row.metric,
            before,
            effect,
            next: nextMeasurement,
            evaluatedAt: nowIso,
          });
          if (nextEvaluation.result !== 'pendiente') {
            const storedNext = {
              ...nextMeasurement,
              evaluation: {
                result: nextEvaluation.result,
                delta: nextEvaluation.delta,
                deltaUnit: nextEvaluation.deltaUnit,
                reason: nextEvaluation.reason,
                reasonDetail: nextEvaluation.reasonDetail,
              },
            };
            push('next_state', nextMeasurement.status);
            push('next_value', JSON.stringify(storedNext), '::jsonb');
            push('next_result', nextEvaluation.result);
            push('next_evaluated_at', nextEvaluation.evaluatedAt, '::timestamptz');
            if (!changedAfter) {
              push('updated_at', now, '::timestamptz');
            }
            audits.push({
              action: 'periodo_siguiente_evaluado',
              detail: {
                period: row.next_period,
                status: nextMeasurement.status,
                value: nextMeasurement,
                result: nextEvaluation.result,
                delta: nextEvaluation.delta,
                deltaUnit: nextEvaluation.deltaUnit,
                reason: nextEvaluation.reason,
                reasonDetail: nextEvaluation.reasonDetail,
              },
            });
            decisionsNextEvaluated += 1;
            changedNext = true;
            log({
              level: 'info',
              event: 'analysis_decision_next_evaluated',
              decisionId: row.id,
              result: nextEvaluation.result,
            });
          }
        }
      }

      if (changedAfter || changedNext) {
        params.push(row.id);
        await client.query(
          `UPDATE analysis_manager_decisions
              SET ${setClauses.join(', ')}
            WHERE id = $${params.length}::uuid`,
          params,
        );
        const scopeSnapshot = decisionScopeSnapshot({
          title: row.title,
          metric: row.metric,
          scope: row.scope,
          unitId: row.unit_id,
          unitCode: row.unit_code,
          effectPeriod: row.effect_period,
          beforePeriod: row.before_period,
          afterPeriod: row.after_period,
          nextPeriod: row.next_period,
        });
        for (const audit of audits) {
          await insertDecisionAudit(client, {
            decisionId: row.id,
            action: audit.action,
            actorId: null,
            actorName: 'sistema',
            scopeSnapshot,
            detail: audit.detail,
            occurredAt: now,
          });
        }
      }
    }
  });

  return { decisionsMeasured, decisionsNextEvaluated };
}

export function storedMeasurementsEqual(
  a: DecisionMeasurement,
  b: DecisionMeasurement,
): boolean {
  return (
    a.period === b.period &&
    a.status === b.status &&
    a.canonicalValue === b.canonicalValue &&
    a.reason === b.reason
  );
}

export { iso, isoOrNull };
