import type { Pool } from 'pg';
import {
  AppError,
  ERROR_CODES,
  type CreateDecisionRequest,
  type DecisionDetail,
  type DecisionMetric,
  type DecisionScope,
  type UpdateDecisionRequest,
} from '@geokontrol/core';
import {
  computeDecisionEffect,
  evaluateDecisionNextPeriod,
  nextMonth,
  previousMonth,
} from '@geokontrol/analysis';
import { withTransaction, type DbClient } from '../../db.js';
import {
  assertDecisionCitationValid,
  assertUnitExists,
  decisionBeforePendingError,
  decisionImmutableError,
  decisionNotFoundError,
  decisionScopeSnapshot,
  insertDecisionAudit,
  loadDecisionDetail,
  loadDecisionRow,
  mapStoredMeasurement,
  periodDate,
  validateDecisionFields,
  type DecisionRow,
} from './decision-shared.js';
import { captureBeforeMeasurement, measurePeriodForDecision } from './decision-measure.js';

export interface DecisionActor {
  id: string;
  fullName: string;
}

async function resolveUnit(db: DbClient, unitId: string | null): Promise<string | null> {
  if (unitId === null) return null;
  await assertUnitExists(db, unitId);
  const res = await db.query<{ code: string }>(
    `SELECT code FROM units WHERE id = $1::uuid`,
    [unitId],
  );
  return res.rows[0]?.code ?? null;
}

function rowScopeSnapshot(row: DecisionRow, overrides: Partial<DecisionRow> = {}) {
  const merged = { ...row, ...overrides };
  return decisionScopeSnapshot({
    title: merged.title,
    metric: merged.metric,
    scope: merged.scope,
    unitId: merged.unit_id,
    unitCode: merged.unit_code,
    effectPeriod: merged.effect_period,
    beforePeriod: merged.before_period,
    afterPeriod: merged.after_period,
    nextPeriod: merged.next_period,
  });
}

export async function createDecision(
  pool: Pool,
  actor: DecisionActor,
  input: CreateDecisionRequest,
): Promise<DecisionDetail> {
  const title = input.title.trim();
  const metric = input.metric;
  const scope = input.scope;
  const unitId = input.unitId ?? null;
  const effectPeriod = input.effectPeriod;
  const citesDecisionId = input.citesDecisionId ?? null;
  validateDecisionFields({ title, metric, scope, unitId, effectPeriod });

  return withTransaction(pool, async (client) => {
    const unitCode = await resolveUnit(client, unitId);
    if (citesDecisionId !== null) {
      await assertDecisionCitationValid(client, citesDecisionId);
    }
    const now = new Date();
    const nowIso = now.toISOString();
    const beforePeriod = previousMonth(effectPeriod);
    const afterPeriod = effectPeriod;
    const nextPeriod = nextMonth(effectPeriod);
    const before = await captureBeforeMeasurement(client, {
      metric,
      scope,
      unitId,
      effectPeriod,
      nowIso,
    });
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO analysis_manager_decisions (
         title, metric, scope, unit_id, effect_period,
         before_period, before_state, before_value,
         after_period, next_period, cites_decision_id,
         created_by, created_at, updated_by, updated_at
       )
       VALUES (
         $1, $2, $3, $4::uuid, $5::date,
         $6::date, $7, $8::jsonb,
         $9::date, $10::date, $11::uuid,
         $12::uuid, $13, $14, $15
       )
       RETURNING id`,
      [
        title,
        metric,
        scope,
        unitId,
        periodDate(effectPeriod),
        periodDate(beforePeriod),
        before.status,
        JSON.stringify(before),
        periodDate(afterPeriod),
        periodDate(nextPeriod),
        citesDecisionId,
        actor.id,
        now,
        null,
        now,
      ],
    );
    const decisionId = inserted.rows[0]!.id;
    const scopeSnapshot = decisionScopeSnapshot({
      title,
      metric,
      scope,
      unitId,
      unitCode,
      effectPeriod,
      beforePeriod,
      afterPeriod,
      nextPeriod,
    });
    await insertDecisionAudit(client, {
      decisionId,
      action: 'creada',
      actorId: actor.id,
      actorName: actor.fullName,
      scopeSnapshot,
      detail: {
        title,
        metric,
        scope,
        unitId,
        effectPeriod,
        citesDecisionId,
      },
      occurredAt: now,
    });
    if (citesDecisionId !== null) {
      await insertDecisionAudit(client, {
        decisionId,
        action: 'correccion_creada',
        actorId: actor.id,
        actorName: actor.fullName,
        scopeSnapshot,
        detail: { citesDecisionId },
        occurredAt: now,
      });
    }
    await insertDecisionAudit(client, {
      decisionId,
      action: 'antes_capturado',
      actorId: actor.id,
      actorName: actor.fullName,
      scopeSnapshot,
      detail: {
        period: before.period,
        status: before.status,
        canonicalValue: before.canonicalValue,
        displayValue: before.displayValue,
        reason: before.reason,
        reasonDetail: before.reasonDetail,
        recaptured: false,
      },
      occurredAt: now,
    });
    return loadDecisionDetail(client, decisionId);
  });
}

export async function updateDecision(
  pool: Pool,
  actor: DecisionActor,
  id: string,
  input: UpdateDecisionRequest,
): Promise<DecisionDetail> {
  const providedKeys = (['title', 'metric', 'scope', 'unitId', 'effectPeriod'] as const).filter(
    (key) => input[key] !== undefined,
  );
  if (providedKeys.length === 0) {
    throw new AppError(
      400,
      ERROR_CODES.EMPTY_PATCH_PAYLOAD,
      'Debes enviar al menos un campo para actualizar la decisión.',
    );
  }

  return withTransaction(pool, async (client) => {
    const row = await loadDecisionRow(client, id, { forUpdate: true });
    if (!row) throw decisionNotFoundError();
    if (row.status !== 'borrador') throw decisionImmutableError();

    const nextTitle = input.title !== undefined ? input.title.trim() : row.title;
    const nextMetric = (input.metric ?? row.metric) as DecisionMetric;
    const nextScope = (input.scope ?? row.scope) as DecisionScope;
    const nextEffectPeriod = input.effectPeriod ?? row.effect_period;
    const rawNextUnitId =
      nextScope === 'flota'
        ? input.unitId !== undefined
          ? input.unitId
          : null
        : input.unitId !== undefined
          ? input.unitId
          : row.unit_id;
    const nextUnitId = rawNextUnitId;

    validateDecisionFields({
      title: nextTitle,
      metric: nextMetric,
      scope: nextScope,
      unitId: nextScope === 'unidad' ? nextUnitId : input.unitId !== undefined ? input.unitId : null,
      effectPeriod: nextEffectPeriod,
    });
    const unitCode = await resolveUnit(client, nextScope === 'unidad' ? nextUnitId : null);

    const changedFields: string[] = [];
    if (nextTitle !== row.title) changedFields.push('title');
    if (nextMetric !== row.metric) changedFields.push('metric');
    if (nextScope !== row.scope) changedFields.push('scope');
    if ((nextUnitId ?? null) !== (row.unit_id ?? null)) changedFields.push('unitId');
    if (nextEffectPeriod !== row.effect_period) changedFields.push('effectPeriod');
    const recapture =
      row.before_state === 'pendiente_cierre' ||
      nextMetric !== row.metric ||
      nextScope !== row.scope ||
      (nextUnitId ?? null) !== (row.unit_id ?? null) ||
      nextEffectPeriod !== row.effect_period;
    if (changedFields.length === 0 && !recapture) {
      return loadDecisionDetail(client, id);
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const beforePeriod = previousMonth(nextEffectPeriod);
    const afterPeriod = nextEffectPeriod;
    const nextPeriod = nextMonth(nextEffectPeriod);
    const before = recapture
      ? await captureBeforeMeasurement(client, {
          metric: nextMetric,
          scope: nextScope,
          unitId: nextScope === 'unidad' ? nextUnitId : null,
          effectPeriod: nextEffectPeriod,
          nowIso,
        })
      : null;

    const setClauses: string[] = [];
    const params: unknown[] = [];
    const push = (column: string, value: unknown, cast = '') => {
      params.push(value);
      setClauses.push(`${column} = $${params.length}${cast}`);
    };
    push('title', nextTitle);
    push('metric', nextMetric);
    push('scope', nextScope);
    push('unit_id', nextScope === 'unidad' ? nextUnitId : null, '::uuid');
    push('effect_period', periodDate(nextEffectPeriod), '::date');
    if (recapture) {
      push('before_period', periodDate(beforePeriod), '::date');
      push('before_state', before!.status);
      push('before_value', JSON.stringify(before!), '::jsonb');
      push('after_period', periodDate(afterPeriod), '::date');
      push('next_period', periodDate(nextPeriod), '::date');
    }
    push('updated_by', actor.id, '::uuid');
    push('updated_at', now, '::timestamptz');
    params.push(id);
    await client.query(
      `UPDATE analysis_manager_decisions
          SET ${setClauses.join(', ')}
        WHERE id = $${params.length}::uuid`,
      params,
    );

    const mergedRow: DecisionRow = {
      ...row,
      title: nextTitle,
      metric: nextMetric,
      scope: nextScope,
      unit_id: nextScope === 'unidad' ? nextUnitId : null,
      unit_code: unitCode,
      effect_period: nextEffectPeriod,
      before_period: beforePeriod,
      after_period: afterPeriod,
      next_period: nextPeriod,
      before_state: before?.status ?? row.before_state,
      before_value: before ?? row.before_value,
    };
    const scopeSnapshot = rowScopeSnapshot(mergedRow);
    await insertDecisionAudit(client, {
      decisionId: id,
      action: 'actualizada',
      actorId: actor.id,
      actorName: actor.fullName,
      scopeSnapshot,
      detail: {
        changedFields,
        title: nextTitle,
        metric: nextMetric,
        scope: nextScope,
        unitId: mergedRow.unit_id,
        effectPeriod: nextEffectPeriod,
        beforeRecaptured: recapture,
        beforeStatus: mergedRow.before_state,
      },
      occurredAt: now,
    });
    if (recapture && before) {
      await insertDecisionAudit(client, {
        decisionId: id,
        action: 'antes_capturado',
        actorId: actor.id,
        actorName: actor.fullName,
        scopeSnapshot,
        detail: {
          period: before.period,
          status: before.status,
          canonicalValue: before.canonicalValue,
          displayValue: before.displayValue,
          reason: before.reason,
          reasonDetail: before.reasonDetail,
          recaptured: true,
        },
        occurredAt: now,
      });
    }
    return loadDecisionDetail(client, id);
  });
}

export async function publishDecision(
  pool: Pool,
  actor: DecisionActor,
  id: string,
): Promise<DecisionDetail> {
  return withTransaction(pool, async (client) => {
    const row = await loadDecisionRow(client, id, { forUpdate: true });
    if (!row) throw decisionNotFoundError();
    if (row.status !== 'borrador') throw decisionImmutableError();
    if (row.before_state === 'pendiente_cierre') throw decisionBeforePendingError();

    const now = new Date();
    const nowIso = now.toISOString();
    const before = mapStoredMeasurement(
      row.before_value,
      row.metric,
      row.before_period,
      row.before_state,
    );

    const effectResult = await measurePeriodForDecision(client, {
      metric: row.metric,
      scope: row.scope,
      unitId: row.unit_id,
      period: row.after_period,
      nowIso,
    });

    let afterMeasurement = null as Awaited<ReturnType<typeof measurePeriodForDecision>>['measurement'] | null;
    let effect = null as ReturnType<typeof computeDecisionEffect> | null;
    let finalStatus: DecisionRow['status'] = 'en_seguimiento';
    if (effectResult.snapshotFound) {
      afterMeasurement = effectResult.measurement;
      effect = computeDecisionEffect({
        metric: row.metric,
        before,
        after: afterMeasurement,
        measuredAt: nowIso,
      });
      finalStatus = effect.state === 'medido' ? 'medido' : 'no_medible';
    }

    let nextStored: Record<string, unknown> | null = null;
    let nextResult: DecisionRow['next_result'] = 'pendiente';
    let nextEvaluatedAt: string | null = null;
    let nextMeasurementForAudit: Awaited<
      ReturnType<typeof measurePeriodForDecision>
    >['measurement'] | null = null;
    let nextEvaluationForAudit: ReturnType<typeof evaluateDecisionNextPeriod> | null = null;
    if (afterMeasurement !== null && effect !== null) {
      const nextPeriodResult = await measurePeriodForDecision(client, {
        metric: row.metric,
        scope: row.scope,
        unitId: row.unit_id,
        period: row.next_period,
        nowIso,
      });
      if (nextPeriodResult.snapshotFound) {
        const nextEvaluation = evaluateDecisionNextPeriod({
          metric: row.metric,
          before,
          effect,
          next: nextPeriodResult.measurement,
          evaluatedAt: nowIso,
        });
        if (nextEvaluation.result !== 'pendiente') {
          nextStored = {
            ...nextPeriodResult.measurement,
            evaluation: {
              result: nextEvaluation.result,
              delta: nextEvaluation.delta,
              deltaUnit: nextEvaluation.deltaUnit,
              reason: nextEvaluation.reason,
              reasonDetail: nextEvaluation.reasonDetail,
            },
          };
          nextResult = nextEvaluation.result;
          nextEvaluatedAt = nextEvaluation.evaluatedAt;
          nextMeasurementForAudit = nextPeriodResult.measurement;
          nextEvaluationForAudit = nextEvaluation;
        }
      }
    }

    const afterState = afterMeasurement?.status ?? 'pendiente_cierre';
    const effectState = effect?.state ?? 'pendiente';
    const nextState = nextStored
      ? (nextMeasurementForAudit?.status ?? 'no_comparable')
      : 'pendiente_cierre';
    await client.query(
      `UPDATE analysis_manager_decisions
          SET published_by = $2::uuid,
              published_at = $3::timestamptz,
              updated_by = $2::uuid,
              updated_at = $3::timestamptz,
              status = $4,
              after_state = $5,
              after_value = $6::jsonb,
              after_filled_at = $7::timestamptz,
              effect_state = $8,
              effect_value = $9::jsonb,
              effect_measured_at = $10::timestamptz,
              next_state = $11,
              next_value = $12::jsonb,
              next_result = $13,
              next_evaluated_at = $14::timestamptz
        WHERE id = $1::uuid`,
      [
        id,
        actor.id,
        now,
        finalStatus,
        afterState,
        afterMeasurement ? JSON.stringify(afterMeasurement) : null,
        afterMeasurement ? now : null,
        effectState,
        effect ? JSON.stringify(effect) : null,
        effect ? now : null,
        nextState,
        nextStored ? JSON.stringify(nextStored) : null,
        nextResult,
        nextEvaluatedAt,
      ],
    );

    const scopeSnapshot = rowScopeSnapshot(row);
    await insertDecisionAudit(client, {
      decisionId: id,
      action: 'publicada',
      actorId: actor.id,
      actorName: actor.fullName,
      scopeSnapshot,
      detail: {
        publishedBy: actor.id,
        status: finalStatus,
        effectState,
      },
      occurredAt: now,
    });
    await insertDecisionAudit(client, {
      decisionId: id,
      action: 'estado_cambiado',
      actorId: actor.id,
      actorName: actor.fullName,
      scopeSnapshot,
      detail: { from: 'borrador', to: finalStatus },
      occurredAt: now,
    });
    if (afterMeasurement !== null && effect !== null) {
      await insertDecisionAudit(client, {
        decisionId: id,
        action: 'despues_calculado',
        actorId: null,
        actorName: 'sistema',
        scopeSnapshot,
        detail: {
          period: row.after_period,
          status: afterMeasurement.status,
          value: afterMeasurement,
          effect,
        },
        occurredAt: now,
      });
    }
    if (nextStored !== null && nextMeasurementForAudit && nextEvaluationForAudit) {
      await insertDecisionAudit(client, {
        decisionId: id,
        action: 'periodo_siguiente_evaluado',
        actorId: null,
        actorName: 'sistema',
        scopeSnapshot,
        detail: {
          period: row.next_period,
          status: nextMeasurementForAudit.status,
          value: nextMeasurementForAudit,
          result: nextEvaluationForAudit.result,
          delta: nextEvaluationForAudit.delta,
          deltaUnit: nextEvaluationForAudit.deltaUnit,
          reason: nextEvaluationForAudit.reason,
          reasonDetail: nextEvaluationForAudit.reasonDetail,
        },
        occurredAt: now,
      });
    }
    if (row.cites_decision_id !== null) {
      await insertDecisionAudit(client, {
        decisionId: row.cites_decision_id,
        action: 'citada_por',
        actorId: actor.id,
        actorName: actor.fullName,
        scopeSnapshot: {},
        detail: { decisionId: id, title: row.title },
        occurredAt: now,
      });
    }
    return loadDecisionDetail(client, id);
  });
}
