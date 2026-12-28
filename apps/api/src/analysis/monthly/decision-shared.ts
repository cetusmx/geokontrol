import {
  AppError,
  DECISION_METRICS,
  DECISION_METRIC_LABELS,
  DECISION_METRIC_UNITS,
  DECISION_SCOPES,
  ERROR_CODES,
  isValidDecisionPeriod,
  type DecisionAuditAction,
  type DecisionAuditEvent,
  type DecisionCitationRef,
  type DecisionDetail,
  type DecisionEffect,
  type DecisionMeasurement,
  type DecisionMetric,
  type DecisionScope,
  type DecisionState,
  type DecisionSummary,
  type Role,
} from '@geokontrol/core';
import { periodMonthDate } from '@geokontrol/analysis';
import type { DbClient } from '../../db.js';
import { iso, isoOrNull, parseJsonObject, validationError } from './shared.js';

export interface DecisionRow {
  id: string;
  title: string;
  metric: DecisionMetric;
  scope: DecisionScope;
  unit_id: string | null;
  effect_period: string;
  before_period: string;
  before_state: 'comparable' | 'no_comparable' | 'pendiente_cierre';
  before_value: unknown;
  after_period: string;
  after_state: 'pendiente_cierre' | 'comparable' | 'no_comparable';
  after_value: unknown;
  after_filled_at: Date | string | null;
  next_period: string;
  next_state: 'pendiente_cierre' | 'comparable' | 'no_comparable';
  next_value: unknown;
  next_result: 'pendiente' | 'sostiene' | 'no_sostiene' | 'no_medible';
  next_evaluated_at: Date | string | null;
  status: DecisionState;
  effect_state: 'pendiente' | 'medido' | 'no_medible';
  effect_value: unknown;
  effect_measured_at: Date | string | null;
  cites_decision_id: string | null;
  created_by: string;
  created_at: Date | string;
  updated_by: string | null;
  updated_at: Date | string;
  published_by: string | null;
  published_at: Date | string | null;
  created_by_name: string | null;
  updated_by_name: string | null;
  published_by_name: string | null;
  unit_code: string | null;
  unit_plate: string | null;
  unit_is_active: boolean | null;
}

export interface DecisionAuditRow {
  id: string;
  decision_id: string;
  action: DecisionAuditAction;
  actor_id: string | null;
  actor_name: string;
  occurred_at: Date | string;
  scope_snapshot: unknown;
  detail: unknown;
}

export const DECISION_SELECT = `SELECT d.id,
       d.title,
       d.metric,
       d.scope,
       d.unit_id,
       to_char(d.effect_period, 'YYYY-MM') AS effect_period,
       to_char(d.before_period, 'YYYY-MM') AS before_period,
       d.before_state,
       d.before_value,
       to_char(d.after_period, 'YYYY-MM') AS after_period,
       d.after_state,
       d.after_value,
       d.after_filled_at,
       to_char(d.next_period, 'YYYY-MM') AS next_period,
       d.next_state,
       d.next_value,
       d.next_result,
       d.next_evaluated_at,
       d.status,
       d.effect_state,
       d.effect_value,
       d.effect_measured_at,
       d.cites_decision_id,
       d.created_by,
       d.created_at,
       d.updated_by,
       d.updated_at,
       d.published_by,
       d.published_at,
       cu.full_name AS created_by_name,
       uu.full_name AS updated_by_name,
       pu.full_name AS published_by_name,
       u.code AS unit_code,
       u.plate AS unit_plate,
       u.is_active AS unit_is_active
  FROM analysis_manager_decisions d
  JOIN users cu ON cu.id = d.created_by
  LEFT JOIN users uu ON uu.id = d.updated_by
  LEFT JOIN users pu ON pu.id = d.published_by
  LEFT JOIN units u ON u.id = d.unit_id`;

export function decisionNotFoundError(): AppError {
  return new AppError(404, ERROR_CODES.DECISION_NOT_FOUND, 'Decisión no encontrada.');
}

export function decisionImmutableError(): AppError {
  return new AppError(
    409,
    ERROR_CODES.DECISION_IMMUTABLE,
    'La decisión publicada es inmutable; para corregirla crea una decisión nueva que la cite.',
  );
}

export function decisionWriteForbiddenError(): AppError {
  return new AppError(
    403,
    ERROR_CODES.DECISION_WRITE_FORBIDDEN,
    'Solo el dueño registra, edita borradores y publica decisiones de gerencia.',
  );
}

export function decisionBeforePendingError(): AppError {
  return new AppError(
    409,
    ERROR_CODES.DECISION_BEFORE_PENDING,
    'El periodo previo aún no tiene informe cerrado; actualiza el borrador cuando cierre.',
  );
}

export function decisionCitationInvalidError(): AppError {
  return new AppError(
    409,
    ERROR_CODES.DECISION_CITATION_INVALID,
    'La decisión citada no existe o no está publicada.',
  );
}

export function assertDecisionWriteRole(role: Role | null | undefined): void {
  if (role !== 'dueno') {
    throw decisionWriteForbiddenError();
  }
}

export function validateDecisionFields(input: {
  title: string;
  metric: string;
  scope: string;
  unitId: string | null | undefined;
  effectPeriod: string;
}): void {
  const fields: Record<string, string[]> = {};
  if (!input.title || input.title.trim().length === 0) {
    fields.title = ['Captura el título o descripción de la decisión.'];
  } else if (input.title.trim().length > 500) {
    fields.title = ['El título no puede exceder 500 caracteres.'];
  }
  if (!DECISION_METRICS.includes(input.metric as DecisionMetric)) {
    fields.metric = ['Selecciona una métrica de la matriz.'];
  }
  if (!DECISION_SCOPES.includes(input.scope as DecisionScope)) {
    fields.scope = ['Selecciona el alcance de la decisión.'];
  }
  if (!isValidDecisionPeriod(input.effectPeriod)) {
    fields.effectPeriod = ['El periodo de efecto no es válido.'];
  }
  if (input.scope === 'unidad' && !input.unitId) {
    fields.unitId = ['Selecciona la unidad del alcance.'];
  }
  if (input.scope === 'flota' && input.unitId) {
    fields.unitId = ['El alcance de flota no debe incluir una unidad.'];
  }
  if (Object.keys(fields).length > 0) {
    throw validationError(fields, 'No se guardó la decisión: revisa los campos marcados.');
  }
}

export async function assertUnitExists(db: DbClient, unitId: string): Promise<void> {
  const res = await db.query<{ id: string }>(
    `SELECT id FROM units WHERE id = $1::uuid`,
    [unitId],
  );
  if (!res.rows[0]) {
    throw new AppError(404, ERROR_CODES.ANALYSIS_UNIT_NOT_FOUND, 'Unidad no encontrada.');
  }
}

export async function assertDecisionCitationValid(
  db: DbClient,
  citesDecisionId: string,
  selfId: string | null = null,
): Promise<void> {
  if (selfId !== null && citesDecisionId === selfId) {
    throw decisionCitationInvalidError();
  }
  const res = await db.query<{ id: string; status: string }>(
    `SELECT id, status FROM analysis_manager_decisions WHERE id = $1::uuid`,
    [citesDecisionId],
  );
  const row = res.rows[0];
  if (!row || row.status === 'borrador') {
    throw decisionCitationInvalidError();
  }
}

export async function loadDecisionRow(
  db: DbClient,
  id: string,
  options: { forUpdate?: boolean } = {},
): Promise<DecisionRow | null> {
  const res = await db.query<DecisionRow>(
    `${DECISION_SELECT}
      WHERE d.id = $1::uuid
      ${options.forUpdate ? 'FOR UPDATE OF d' : ''}`,
    [id],
  );
  return res.rows[0] ?? null;
}

export async function loadCitedByMap(
  db: DbClient,
  decisionIds: readonly string[],
): Promise<Map<string, DecisionCitationRef[]>> {
  const map = new Map<string, DecisionCitationRef[]>();
  if (decisionIds.length === 0) return map;
  const res = await db.query<{ id: string; title: string; cites_decision_id: string }>(
    `SELECT id, title, cites_decision_id
       FROM analysis_manager_decisions
      WHERE cites_decision_id = ANY($1::uuid[])
        AND published_at IS NOT NULL
      ORDER BY created_at ASC, id ASC`,
    [decisionIds],
  );
  for (const row of res.rows) {
    const list = map.get(row.cites_decision_id) ?? [];
    list.push({ id: row.id, title: row.title });
    map.set(row.cites_decision_id, list);
  }
  return map;
}

function normalizeMeasurementValue(
  metric: DecisionMetric,
  value: unknown,
): string | number | null {
  if (value === null || value === undefined) return null;
  if (metric === 'consumo') return String(value);
  if (metric === 'desvio_sostenido') {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? Math.trunc(numeric) : null;
  }
  if (typeof value === 'number') return value;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function normalizeDisplayValue(
  metric: DecisionMetric,
  value: unknown,
): string | number | null {
  if (value === null || value === undefined) return null;
  if (metric === 'consumo' || metric === 'desvio_sostenido') return String(value);
  if (typeof value === 'number') return value;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function baseMeasurement(
  metric: DecisionMetric,
  period: string,
  status: DecisionMeasurement['status'],
): DecisionMeasurement {
  const units = DECISION_METRIC_UNITS[metric];
  return {
    period,
    status,
    metric,
    canonicalValue: null,
    canonicalUnit: units.canonicalUnit,
    displayValue: null,
    displayUnit: units.displayUnit,
    reason: null,
    reasonDetail: null,
    context: null,
    reportId: null,
    recordedAt: null,
  };
}

export function mapStoredMeasurement(
  raw: unknown,
  metric: DecisionMetric,
  period: string,
  fallbackStatus: DecisionMeasurement['status'],
): DecisionMeasurement {
  const obj = parseJsonObject(raw);
  if (Object.keys(obj).length === 0) {
    return baseMeasurement(metric, period, fallbackStatus);
  }
  const status =
    obj.status === 'comparable' ||
    obj.status === 'no_comparable' ||
    obj.status === 'pendiente_cierre'
      ? obj.status
      : fallbackStatus;
  const contextObj = parseJsonObject(obj.context);
  return {
    period: typeof obj.period === 'string' ? obj.period : period,
    status,
    metric:
      typeof obj.metric === 'string' && DECISION_METRICS.includes(obj.metric as DecisionMetric)
        ? (obj.metric as DecisionMetric)
        : metric,
    canonicalValue: normalizeMeasurementValue(metric, obj.canonicalValue),
    canonicalUnit: typeof obj.canonicalUnit === 'string' ? obj.canonicalUnit : DECISION_METRIC_UNITS[metric].canonicalUnit,
    displayValue: normalizeDisplayValue(metric, obj.displayValue),
    displayUnit: typeof obj.displayUnit === 'string' ? obj.displayUnit : DECISION_METRIC_UNITS[metric].displayUnit,
    reason: typeof obj.reason === 'string' ? obj.reason : null,
    reasonDetail: typeof obj.reasonDetail === 'string' ? obj.reasonDetail : null,
    context: Object.keys(contextObj).length > 0 ? contextObj : null,
    reportId: typeof obj.reportId === 'string' ? obj.reportId : null,
    recordedAt: typeof obj.recordedAt === 'string' ? obj.recordedAt : null,
  };
}

export function mapStoredEffect(
  raw: unknown,
  fallbackState: 'pendiente' | 'medido' | 'no_medible',
  fallbackMeasuredAt: Date | string | null,
): DecisionEffect {
  const obj = parseJsonObject(raw);
  if (Object.keys(obj).length === 0) {
    return {
      state: fallbackState,
      delta: null,
      deltaUnit: null,
      deltaPct: null,
      direction: null,
      reason: null,
      reasonDetail: null,
      measuredAt: isoOrNull(fallbackMeasuredAt),
    };
  }
  const state =
    obj.state === 'pendiente' || obj.state === 'medido' || obj.state === 'no_medible'
      ? obj.state
      : fallbackState;
  const delta =
    typeof obj.delta === 'number' || typeof obj.delta === 'string' ? obj.delta : null;
  const direction =
    obj.direction === 'mejora' || obj.direction === 'empeora' || obj.direction === 'sin_cambio'
      ? obj.direction
      : null;
  return {
    state,
    delta,
    deltaUnit: typeof obj.deltaUnit === 'string' ? obj.deltaUnit : null,
    deltaPct: typeof obj.deltaPct === 'string' ? obj.deltaPct : null,
    direction,
    reason: typeof obj.reason === 'string' ? obj.reason : null,
    reasonDetail: typeof obj.reasonDetail === 'string' ? obj.reasonDetail : null,
    measuredAt:
      typeof obj.measuredAt === 'string' ? obj.measuredAt : isoOrNull(fallbackMeasuredAt),
  };
}

export function mapDecisionSummary(
  row: DecisionRow,
  citedBy: DecisionCitationRef[] = [],
): DecisionSummary {
  const metric = row.metric;
  const before = mapStoredMeasurement(row.before_value, metric, row.before_period, row.before_state);
  const afterBase = mapStoredMeasurement(row.after_value, metric, row.after_period, row.after_state);
  const after = {
    ...afterBase,
    filledAt: isoOrNull(row.after_filled_at),
  };
  const effect = mapStoredEffect(row.effect_value, row.effect_state, row.effect_measured_at);
  const nextValueRaw = parseJsonObject(row.next_value);
  const nextMeasurement = mapStoredMeasurement(
    nextValueRaw,
    metric,
    row.next_period,
    row.next_state,
  );
  const evaluation = parseJsonObject(nextValueRaw.evaluation);
  const nextResult = row.next_result;
  const nextDelta =
    typeof evaluation.delta === 'number' || typeof evaluation.delta === 'string'
      ? evaluation.delta
      : null;
  return {
    id: row.id,
    title: row.title,
    metric: { key: metric, label: DECISION_METRIC_LABELS[metric] },
    scope: row.scope,
    unit:
      row.scope === 'unidad' && row.unit_id !== null && row.unit_code !== null
        ? {
            id: row.unit_id,
            code: row.unit_code,
            plate: row.unit_plate,
            isActive: row.unit_is_active === true,
          }
        : null,
    effectPeriod: row.effect_period,
    state: row.status,
    before: { ...before, conserved: true },
    after,
    effect,
    nextPeriod: {
      period: row.next_period,
      status: row.next_state,
      value: nextMeasurement,
      delta: nextDelta,
      deltaUnit: typeof evaluation.deltaUnit === 'string' ? evaluation.deltaUnit : null,
      result: nextResult,
      reason: typeof evaluation.reason === 'string' ? evaluation.reason : null,
      reasonDetail: typeof evaluation.reasonDetail === 'string' ? evaluation.reasonDetail : null,
      evaluatedAt: isoOrNull(row.next_evaluated_at),
    },
    citesDecisionId: row.cites_decision_id,
    citedBy,
    createdBy: { id: row.created_by, name: row.created_by_name ?? '' },
    createdAt: iso(row.created_at),
    updatedBy:
      row.updated_by === null
        ? null
        : { id: row.updated_by, name: row.updated_by_name ?? '' },
    updatedAt: iso(row.updated_at),
    publishedBy:
      row.published_by === null
        ? null
        : { id: row.published_by, name: row.published_by_name ?? '' },
    publishedAt: isoOrNull(row.published_at),
  };
}

function auditPeriodLabel(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value);
  if (!match) return value;
  const months = [
    'ene',
    'feb',
    'mar',
    'abr',
    'may',
    'jun',
    'jul',
    'ago',
    'sep',
    'oct',
    'nov',
    'dic',
  ];
  return `${months[Number(match[2]) - 1] ?? match[2]} ${match[1]}`;
}

export function auditSummary(
  action: DecisionAuditAction,
  detail: Record<string, unknown>,
): string {
  const period = auditPeriodLabel(detail.period);
  switch (action) {
    case 'creada':
      return 'Creada como borrador';
    case 'actualizada':
      return 'Borrador editado';
    case 'publicada':
      return 'Publicada';
    case 'correccion_creada':
      return 'Corrección creada';
    case 'citada_por':
      return 'Citada por una decisión nueva';
    case 'antes_capturado':
      return period ? `Valor antes conservado del periodo ${period}` : 'Valor antes conservado';
    case 'despues_calculado':
      return period ? `Valor después completado al cerrar ${period}` : 'Valor después completado';
    case 'periodo_siguiente_evaluado':
      return period
        ? `Resultado del periodo siguiente (${period}) registrado`
        : 'Resultado del periodo siguiente registrado';
    case 'estado_cambiado':
      return typeof detail.to === 'string' && detail.to.length > 0
        ? `Estado cambiado a ${detail.to}`
        : 'Estado cambiado';
  }
}

export function mapAuditEvent(row: DecisionAuditRow): DecisionAuditEvent {
  const detail = parseJsonObject(row.detail);
  return {
    id: row.id,
    decisionId: row.decision_id,
    action: row.action,
    actorId: row.actor_id,
    actorName: row.actor_name,
    occurredAt: iso(row.occurred_at),
    scopeSnapshot: parseJsonObject(row.scope_snapshot),
    detail,
    summary: auditSummary(row.action, detail),
  };
}

export async function loadDecisionAudit(
  db: DbClient,
  decisionId: string,
): Promise<DecisionAuditEvent[]> {
  const res = await db.query<DecisionAuditRow>(
    `SELECT id, decision_id, action, actor_id, actor_name, occurred_at,
            scope_snapshot, detail
       FROM analysis_decision_audit_events
      WHERE decision_id = $1::uuid
      ORDER BY occurred_at ASC, id ASC`,
    [decisionId],
  );
  return res.rows.map(mapAuditEvent);
}

export async function loadDecisionDetail(
  db: DbClient,
  id: string,
): Promise<DecisionDetail> {
  const row = await loadDecisionRow(db, id);
  if (!row) throw decisionNotFoundError();
  const citedByMap = await loadCitedByMap(db, [id]);
  const summary = mapDecisionSummary(row, citedByMap.get(id) ?? []);
  let citedDecision: DecisionDetail['citedDecision'] = null;
  if (row.cites_decision_id !== null) {
    const citedRes = await db.query<{
      id: string;
      title: string;
      metric: DecisionMetric;
      effect_period: string;
      published_at: Date | string | null;
    }>(
      `SELECT id, title, metric, to_char(effect_period, 'YYYY-MM') AS effect_period,
              published_at
         FROM analysis_manager_decisions
        WHERE id = $1::uuid`,
      [row.cites_decision_id],
    );
    const cited = citedRes.rows[0];
    if (cited && cited.published_at !== null) {
      citedDecision = {
        id: cited.id,
        title: cited.title,
        metric: cited.metric,
        effectPeriod: cited.effect_period,
        publishedAt: iso(cited.published_at),
      };
    }
  }
  const audit = await loadDecisionAudit(db, id);
  return { ...summary, citedDecision, audit };
}

export async function insertDecisionAudit(
  db: DbClient,
  options: {
    decisionId: string;
    action: DecisionAuditAction;
    actorId: string | null;
    actorName: string;
    scopeSnapshot: Record<string, unknown>;
    detail: Record<string, unknown>;
    occurredAt?: Date;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO analysis_decision_audit_events (
       decision_id, action, actor_id, actor_name, occurred_at,
       scope_snapshot, detail
     )
     VALUES ($1::uuid, $2, $3::uuid, $4, COALESCE($5, now()), $6::jsonb, $7::jsonb)`,
    [
      options.decisionId,
      options.action,
      options.actorId,
      options.actorName,
      options.occurredAt ?? null,
      JSON.stringify(options.scopeSnapshot),
      JSON.stringify(options.detail),
    ],
  );
}

export function decisionScopeSnapshot(input: {
  title: string;
  metric: DecisionMetric;
  scope: DecisionScope;
  unitId: string | null;
  unitCode?: string | null;
  effectPeriod: string;
  beforePeriod: string;
  afterPeriod: string;
  nextPeriod: string;
}): Record<string, unknown> {
  return {
    title: input.title,
    metric: input.metric,
    scope: input.scope,
    unitId: input.unitId,
    unitCode: input.unitCode ?? null,
    effectPeriod: input.effectPeriod,
    beforePeriod: input.beforePeriod,
    afterPeriod: input.afterPeriod,
    nextPeriod: input.nextPeriod,
  };
}

export function periodDate(month: string): string {
  return periodMonthDate(month);
}
