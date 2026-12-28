import { z } from 'zod';

/* ------------------------------------------------------------------ *
 * E06-S4: Decisiones de gerencia y medición trimestral (KR-2.2)
 * ------------------------------------------------------------------ */

export const ANALYSIS_DECISIONS_LIMIT_DEFAULT = 50;
export const ANALYSIS_DECISIONS_LIMIT_MAX = 200;
export const ANALYSIS_DECISION_TITLE_MAX_LENGTH = 500;

export const DECISION_METRICS = [
  'consumo',
  'desvio_sostenido',
  'diferencia_esperada_tiempo',
  'arribo_por_parada',
] as const;
export const DecisionMetricSchema = z.enum(DECISION_METRICS);
export type DecisionMetric = z.infer<typeof DecisionMetricSchema>;

export const DECISION_SCOPES = ['unidad', 'flota'] as const;
export const DecisionScopeSchema = z.enum(DECISION_SCOPES);
export type DecisionScope = z.infer<typeof DecisionScopeSchema>;

export const DECISION_STATES = ['borrador', 'en_seguimiento', 'medido', 'no_medible'] as const;
export const DecisionStateSchema = z.enum(DECISION_STATES);
export type DecisionState = z.infer<typeof DecisionStateSchema>;

export const DECISION_EVALUATION_STATES = [
  'comparable',
  'no_comparable',
  'pendiente_cierre',
] as const;
export const DecisionEvaluationStateSchema = z.enum(DECISION_EVALUATION_STATES);
export type DecisionEvaluationState = z.infer<typeof DecisionEvaluationStateSchema>;

export const DECISION_EFFECT_STATES = ['pendiente', 'medido', 'no_medible'] as const;
export const DecisionEffectStateSchema = z.enum(DECISION_EFFECT_STATES);
export type DecisionEffectState = z.infer<typeof DecisionEffectStateSchema>;

export const DECISION_NEXT_RESULTS = [
  'pendiente',
  'sostiene',
  'no_sostiene',
  'no_medible',
] as const;
export const DecisionNextResultSchema = z.enum(DECISION_NEXT_RESULTS);
export type DecisionNextResult = z.infer<typeof DecisionNextResultSchema>;

export const DECISION_EFFECT_DIRECTIONS = ['mejora', 'empeora', 'sin_cambio'] as const;
export const DecisionEffectDirectionSchema = z.enum(DECISION_EFFECT_DIRECTIONS);
export type DecisionEffectDirection = z.infer<typeof DecisionEffectDirectionSchema>;

export const DECISION_AUDIT_ACTIONS = [
  'creada',
  'actualizada',
  'publicada',
  'correccion_creada',
  'citada_por',
  'antes_capturado',
  'despues_calculado',
  'periodo_siguiente_evaluado',
  'estado_cambiado',
] as const;
export const DecisionAuditActionSchema = z.enum(DECISION_AUDIT_ACTIONS);
export type DecisionAuditAction = z.infer<typeof DecisionAuditActionSchema>;

export const DECISION_METRIC_LABELS: Record<DecisionMetric, string> = {
  consumo: 'Consumo de combustible',
  desvio_sostenido: 'Desvío geométrico sostenido',
  diferencia_esperada_tiempo: 'Diferencia esperada de tiempo',
  arribo_por_parada: 'Arribo por parada o pedido',
};

export const DECISION_METRIC_UNITS: Record<
  DecisionMetric,
  { canonicalUnit: string; displayUnit: string }
> = {
  consumo: { canonicalUnit: 'L/100km', displayUnit: 'km/L' },
  desvio_sostenido: { canonicalUnit: 'm', displayUnit: 'km' },
  diferencia_esperada_tiempo: { canonicalUnit: 'min', displayUnit: 'min' },
  arribo_por_parada: { canonicalUnit: 'min', displayUnit: 'min' },
};

export const DECISION_PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
export function isValidDecisionPeriod(value: string): boolean {
  if (!DECISION_PERIOD_PATTERN.test(value)) return false;
  const year = Number(value.slice(0, 4));
  return Number.isInteger(year) && year >= 2000 && year <= 2100;
}
export const DecisionPeriodSchema = z
  .string()
  .trim()
  .refine(isValidDecisionPeriod, 'El periodo de efecto no es válido.');

export const DecisionMetricRefSchema = z.object({
  key: DecisionMetricSchema,
  label: z.string(),
});
export type DecisionMetricRef = z.infer<typeof DecisionMetricRefSchema>;

export const DecisionUnitRefSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  plate: z.string().nullable(),
  isActive: z.boolean(),
});
export type DecisionUnitRef = z.infer<typeof DecisionUnitRefSchema>;

export const DecisionActorRefSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
});
export type DecisionActorRef = z.infer<typeof DecisionActorRefSchema>;

const DecisionValueSchema = z.union([z.string(), z.number()]);

export const DecisionMeasurementSchema = z.object({
  period: z.string(),
  status: DecisionEvaluationStateSchema,
  metric: DecisionMetricSchema,
  canonicalValue: DecisionValueSchema.nullable(),
  canonicalUnit: z.string().nullable(),
  displayValue: DecisionValueSchema.nullable(),
  displayUnit: z.string().nullable(),
  reason: z.string().nullable(),
  reasonDetail: z.string().nullable(),
  context: z.record(z.string(), z.unknown()).nullable(),
  reportId: z.string().uuid().nullable(),
  recordedAt: z.string().nullable(),
});
export type DecisionMeasurement = z.infer<typeof DecisionMeasurementSchema>;

export const DecisionBeforeSchema = DecisionMeasurementSchema.extend({
  conserved: z.literal(true),
});
export type DecisionBefore = z.infer<typeof DecisionBeforeSchema>;

export const DecisionAfterSchema = DecisionMeasurementSchema.extend({
  filledAt: z.string().nullable(),
});
export type DecisionAfter = z.infer<typeof DecisionAfterSchema>;

export const DecisionEffectSchema = z.object({
  state: DecisionEffectStateSchema,
  delta: DecisionValueSchema.nullable(),
  deltaUnit: z.string().nullable(),
  deltaPct: z.string().nullable(),
  direction: DecisionEffectDirectionSchema.nullable(),
  reason: z.string().nullable(),
  reasonDetail: z.string().nullable(),
  measuredAt: z.string().nullable(),
});
export type DecisionEffect = z.infer<typeof DecisionEffectSchema>;

export const DecisionNextPeriodSchema = z.object({
  period: z.string(),
  status: DecisionEvaluationStateSchema,
  value: DecisionMeasurementSchema,
  delta: DecisionValueSchema.nullable(),
  deltaUnit: z.string().nullable(),
  result: DecisionNextResultSchema,
  reason: z.string().nullable(),
  reasonDetail: z.string().nullable(),
  evaluatedAt: z.string().nullable(),
});
export type DecisionNextPeriod = z.infer<typeof DecisionNextPeriodSchema>;

export const DecisionCitationRefSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
});
export type DecisionCitationRef = z.infer<typeof DecisionCitationRefSchema>;

export const DecisionSummarySchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  metric: DecisionMetricRefSchema,
  scope: DecisionScopeSchema,
  unit: DecisionUnitRefSchema.nullable(),
  effectPeriod: z.string(),
  state: DecisionStateSchema,
  before: DecisionBeforeSchema,
  after: DecisionAfterSchema,
  effect: DecisionEffectSchema,
  nextPeriod: DecisionNextPeriodSchema,
  citesDecisionId: z.string().uuid().nullable(),
  citedBy: z.array(DecisionCitationRefSchema),
  createdBy: DecisionActorRefSchema,
  createdAt: z.string(),
  updatedBy: DecisionActorRefSchema.nullable(),
  updatedAt: z.string(),
  publishedBy: DecisionActorRefSchema.nullable(),
  publishedAt: z.string().nullable(),
});
export type DecisionSummary = z.infer<typeof DecisionSummarySchema>;

export const DecisionAuditEventSchema = z.object({
  id: z.string().uuid(),
  decisionId: z.string().uuid(),
  action: DecisionAuditActionSchema,
  actorId: z.string().uuid().nullable(),
  actorName: z.string(),
  occurredAt: z.string(),
  scopeSnapshot: z.record(z.string(), z.unknown()),
  detail: z.record(z.string(), z.unknown()),
  summary: z.string(),
});
export type DecisionAuditEvent = z.infer<typeof DecisionAuditEventSchema>;

export const DecisionCitedDecisionSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  metric: DecisionMetricSchema,
  effectPeriod: z.string(),
  publishedAt: z.string(),
});

export const DecisionDetailSchema = DecisionSummarySchema.extend({
  citedDecision: DecisionCitedDecisionSchema.nullable(),
  audit: z.array(DecisionAuditEventSchema),
});
export type DecisionDetail = z.infer<typeof DecisionDetailSchema>;

export const CreateDecisionRequestSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Captura el título o descripción de la decisión.')
      .max(
        ANALYSIS_DECISION_TITLE_MAX_LENGTH,
        `El título no puede exceder ${ANALYSIS_DECISION_TITLE_MAX_LENGTH} caracteres.`,
      ),
    metric: DecisionMetricSchema,
    scope: DecisionScopeSchema,
    unitId: z.string().uuid('unitId inválido.').nullable().optional(),
    effectPeriod: DecisionPeriodSchema,
    citesDecisionId: z.string().uuid('citesDecisionId inválido.').nullable().optional(),
  })
  .strict();
export type CreateDecisionRequest = z.infer<typeof CreateDecisionRequestSchema>;

export const UpdateDecisionRequestSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Captura el título o descripción de la decisión.')
      .max(
        ANALYSIS_DECISION_TITLE_MAX_LENGTH,
        `El título no puede exceder ${ANALYSIS_DECISION_TITLE_MAX_LENGTH} caracteres.`,
      )
      .optional(),
    metric: DecisionMetricSchema.optional(),
    scope: DecisionScopeSchema.optional(),
    unitId: z.string().uuid('unitId inválido.').nullable().optional(),
    effectPeriod: DecisionPeriodSchema.optional(),
  })
  .strict();
export type UpdateDecisionRequest = z.infer<typeof UpdateDecisionRequestSchema>;

export const PublishDecisionRequestSchema = z.preprocess(
  (value) => (value === null || value === undefined ? {} : value),
  z.object({}).strict(),
);
export type PublishDecisionRequest = z.infer<typeof PublishDecisionRequestSchema>;

export const DecisionIdParamsSchema = z.object({
  id: z.string().uuid('ID de decisión inválido.'),
});

export const DecisionListQuerySchema = z.object({
  effectPeriod: DecisionPeriodSchema.optional(),
  unitId: z.string().uuid('unitId inválido.').optional(),
  metric: DecisionMetricSchema.optional(),
  scope: DecisionScopeSchema.optional(),
  state: DecisionStateSchema.optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(ANALYSIS_DECISIONS_LIMIT_MAX)
    .optional()
    .default(ANALYSIS_DECISIONS_LIMIT_DEFAULT),
  cursor: z.string().uuid('cursor inválido.').optional(),
});
export type DecisionListQuery = z.infer<typeof DecisionListQuerySchema>;

export const DecisionStateCountsSchema = z.object({
  borrador: z.number().int().nonnegative(),
  en_seguimiento: z.number().int().nonnegative(),
  medido: z.number().int().nonnegative(),
  no_medible: z.number().int().nonnegative(),
});

export const DecisionListResponseSchema = z.object({
  items: z.array(DecisionSummarySchema),
  nextCursor: z.string().uuid().nullable(),
  filters: z.object({
    effectPeriod: z.string().nullable(),
    unitId: z.string().uuid().nullable(),
    metric: DecisionMetricSchema.nullable(),
    scope: DecisionScopeSchema.nullable(),
    state: DecisionStateSchema.nullable(),
  }),
  counts: z.object({
    total: z.number().int().nonnegative(),
    byState: DecisionStateCountsSchema,
  }),
});
export type DecisionListResponse = z.infer<typeof DecisionListResponseSchema>;

export const QuarterlyQuerySchema = z.object({
  year: z.coerce
    .number()
    .int('El año debe ser un entero.')
    .min(2000, 'El año debe estar entre 2000 y 2100.')
    .max(2100, 'El año debe estar entre 2000 y 2100.'),
  quarter: z.coerce
    .number()
    .int('El trimestre debe ser un entero.')
    .min(1, 'El trimestre debe estar entre 1 y 4.')
    .max(4, 'El trimestre debe estar entre 1 y 4.'),
});
export type QuarterlyQuery = z.infer<typeof QuarterlyQuerySchema>;

export const QuarterlySummarySchema = z.object({
  publishedCount: z.number().int().nonnegative(),
  measuredCount: z.number().int().nonnegative(),
  sustainedCount: z.number().int().nonnegative(),
  inFollowUpCount: z.number().int().nonnegative(),
  notMeasurableCount: z.number().int().nonnegative(),
});
export type QuarterlySummary = z.infer<typeof QuarterlySummarySchema>;

export const QuarterlyDecisionsResponseSchema = z.object({
  year: z.number().int(),
  quarter: z.number().int(),
  period: z.string(),
  grouping: z.literal('periodo_efecto'),
  summary: QuarterlySummarySchema,
  decisions: z.array(DecisionSummarySchema),
  filters: z.object({
    year: z.number().int(),
    quarter: z.number().int(),
  }),
});
export type QuarterlyDecisionsResponse = z.infer<typeof QuarterlyDecisionsResponseSchema>;
