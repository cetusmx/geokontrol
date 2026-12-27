import { z } from 'zod';
import {
  CloseSourceSchema,
  OrderStatusSchema,
  TripStatusSchema,
  TripVerdictSchema,
  getTodayInTimezone,
  isValidCalendarDate,
} from './schemas.js';
import {
  FuelAttributionKindSchema,
  FuelSegmentCompletenessSchema,
  FuelSegmentReasonSchema,
  FuelSegmentStatusSchema,
  FuelTripPortionSchema,
} from './fuel.js';

/* ------------------------------------------------------------------ *
 * Análisis: planeado contra real (E08-S1)
 * ------------------------------------------------------------------ */

export const ANALYSIS_DEFAULT_WINDOW_DAYS = 7;
export const ANALYSIS_RETENTION_MIN_MONTHS = 36;
export const ANALYSIS_LIST_LIMIT_DEFAULT = 50;
export const ANALYSIS_LIST_LIMIT_MAX = 200;
export const ANALYSIS_SUMMARIES_LIMIT_DEFAULT = 50;
export const ANALYSIS_SUMMARIES_LIMIT_MAX = 200;
export const ANALYSIS_CORRIDOR_HYSTERESIS_POINTS = 2;
export const ANALYSIS_CORRIDOR_HYSTERESIS_MINUTES = 5;
export const ANALYSIS_MIN_PREFERRED_VALID_POINTS = 2;
export const ANALYSIS_RECONCILE_INTERVAL_SECONDS = 60;
export const ANALYSIS_RECONCILE_BATCH_SIZE = 20;
export const ANALYSIS_RECONCILE_RUN_BUDGET_MS = 8000;
export const ANALYSIS_RECONCILE_SERVER_LOCK_KEY = 20261221;
export const ANALYSIS_SUMMARY_CALCULATOR_VERSION = 2;
export const ANALYSIS_CLAIM_STALE_MINUTES = 5;
export const ANALYSIS_RETRY_MINUTES = [15, 30, 60] as const;
export const ANALYSIS_RETRY_MAX_ATTEMPTS = 4;

export const ANALYSIS_SUMMARY_STATUSES = ['pendiente', 'en_calculo', 'listo'] as const;
export const AnalysisSummaryStatusSchema = z.enum(ANALYSIS_SUMMARY_STATUSES);
export type AnalysisSummaryStatus = z.infer<typeof AnalysisSummaryStatusSchema>;

export const ANALYSIS_FUEL_STATUSES = [
  'con_atribucion',
  'atribucion_en_calculo',
  'tramo_abierto',
  'sin_atribucion',
] as const;
export const AnalysisFuelStatusSchema = z.enum(ANALYSIS_FUEL_STATUSES);
export type AnalysisFuelStatus = z.infer<typeof AnalysisFuelStatusSchema>;

export const ANALYSIS_REASON_SCOPES = [
  'viaje',
  'veredicto',
  'tiempo',
  'parada',
  'pedido',
  'desvio',
  'combustible',
  'resumen',
] as const;
export const AnalysisReasonScopeSchema = z.enum(ANALYSIS_REASON_SCOPES);
export type AnalysisReasonScope = z.infer<typeof AnalysisReasonScopeSchema>;

export const ANALYSIS_REASON_CODES = [
  'viaje_cancelado',
  'veredicto_pendiente',
  'veredicto_incompleto',
  'veredicto_excluido',
  'cobertura_insuficiente',
  'sin_ruta_planeada',
  'sin_started_at',
  'sin_closed_at',
  'sin_regreso_planeado',
  'closed_at_antes_de_started_at',
  'sin_arribo',
  'sin_eta_planeado',
  'pedido_incompleto',
  'sin_puntos_validos',
  'puntos_insuficientes',
  'sin_atribucion',
  'tramo_abierto',
  'atribucion_en_calculo',
  'viaje_incompleto',
  'viaje_sin_veredicto',
  'viaje_excluido',
  'sin_viajes',
  'sin_km',
  'hueco_sin_estimar',
  'sin_referencia',
  'sin_consumo',
  'resumen_pendiente',
  'resumen_en_calculo',
] as const;
export const AnalysisReasonCodeSchema = z.enum(ANALYSIS_REASON_CODES);
export type AnalysisReasonCode = z.infer<typeof AnalysisReasonCodeSchema>;

export const ANALYSIS_FREEZE_STATES = ['firme', 'en_conciliacion', 'sin_atribucion'] as const;
export const AnalysisFreezeStateSchema = z.enum(ANALYSIS_FREEZE_STATES);
export type AnalysisFreezeState = z.infer<typeof AnalysisFreezeStateSchema>;

export const ANALYSIS_COMPARABILITY_CODES = ['cancelado', 'excluido', 'incompleto', 'sin_veredicto'] as const;
export const AnalysisComparabilityCodeSchema = z.enum(ANALYSIS_COMPARABILITY_CODES);
export type AnalysisComparabilityCode = z.infer<typeof AnalysisComparabilityCodeSchema>;

export const ANALYSIS_ORDER_CHANNELS = ['campo', 'mostrador'] as const;
export const AnalysisOrderChannelSchema = z.enum(ANALYSIS_ORDER_CHANNELS);
export type AnalysisOrderChannel = z.infer<typeof AnalysisOrderChannelSchema>;

export const ANALYSIS_SUMMARY_REQUEST_REASONS = [
  'cierre',
  'cancelacion',
  'veredicto',
  'puntos',
  'combustible',
  'backfill',
  'version',
] as const;
export const AnalysisSummaryRequestReasonSchema = z.enum(ANALYSIS_SUMMARY_REQUEST_REASONS);
export type AnalysisSummaryRequestReason = z.infer<typeof AnalysisSummaryRequestReasonSchema>;

export const ANALYSIS_VERDICT_FILTERS = ['completo', 'incompleto', 'excluido', 'sin_veredicto'] as const;
export const AnalysisVerdictFilterSchema = z.enum(ANALYSIS_VERDICT_FILTERS);
export type AnalysisVerdictFilter = z.infer<typeof AnalysisVerdictFilterSchema>;

export const AnalysisReasonSchema = z.object({
  code: AnalysisReasonCodeSchema,
  scope: AnalysisReasonScopeSchema,
  tripStopId: z.string().uuid().nullable(),
  orderId: z.string().uuid().nullable(),
  detail: z.string().nullable(),
});
export type AnalysisReason = z.infer<typeof AnalysisReasonSchema>;

export const AnalysisComponentFreezeSchema = z.object({
  state: AnalysisFreezeStateSchema,
  frozenAt: z.string().nullable(),
});
export type AnalysisComponentFreeze = z.infer<typeof AnalysisComponentFreezeSchema>;

export const AnalysisFreezeSchema = z.object({
  time: AnalysisComponentFreezeSchema,
  corridor: AnalysisComponentFreezeSchema,
  verdict: AnalysisComponentFreezeSchema,
  fuel: AnalysisComponentFreezeSchema,
});
export type AnalysisFreeze = z.infer<typeof AnalysisFreezeSchema>;

export const AnalysisUnitRefSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  plate: z.string().nullable(),
});
export type AnalysisUnitRef = z.infer<typeof AnalysisUnitRefSchema>;

export const AnalysisRetentionSchema = z.object({
  months: z.number().int().min(36),
  startDate: z.string(),
  timezone: z.string(),
});
export type AnalysisRetention = z.infer<typeof AnalysisRetentionSchema>;

export const AnalysisFiltersSchema = z.object({
  mode: z.enum(['lista', 'jornada']),
  unitId: z.string().uuid().nullable(),
  from: z.string(),
  to: z.string(),
  date: z.string().nullable(),
});
export type AnalysisFilters = z.infer<typeof AnalysisFiltersSchema>;

export const AnalysisTripListItemSchema = z.object({
  id: z.string().uuid(),
  tripNumber: z.number().int(),
  operationalDate: z.string(),
  status: TripStatusSchema,
  unit: AnalysisUnitRefSchema,
  plannedDepartureAt: z.string(),
  plannedReturnAt: z.string().nullable(),
  startedAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  closeSource: CloseSourceSchema.nullable(),
  closedByName: z.string().nullable(),
  closeReason: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  cancelReason: z.string().nullable(),
  deliveryStopCount: z.number().int().nonnegative(),
  isLoadOnly: z.boolean(),
  verdict: TripVerdictSchema.nullable(),
  evaluatedAt: z.string().nullable(),
  verdictFrozenAt: z.string().nullable(),
  excludedByName: z.string().nullable(),
  excludedAt: z.string().nullable(),
  exclusionReason: z.string().nullable(),
  nonComparable: z.boolean(),
  nonComparableCode: AnalysisComparabilityCodeSchema.nullable(),
  nonComparableReason: z.string().nullable(),
  summaryStatus: AnalysisSummaryStatusSchema,
  calculatedAt: z.string().nullable(),
});
export type AnalysisTripListItem = z.infer<typeof AnalysisTripListItemSchema>;

export const AnalysisTimeBlockSchema = z.object({
  plannedDepartureAt: z.string().nullable(),
  plannedReturnAt: z.string().nullable(),
  startedAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  plannedDurationSeconds: z.number().int().nullable(),
  actualDurationSeconds: z.number().int().nullable(),
  departureDiffSeconds: z.number().int().nullable(),
  departureDiffMinutes: z.number().int().nullable(),
  returnDiffSeconds: z.number().int().nullable(),
  returnDiffMinutes: z.number().int().nullable(),
  totalDiffSeconds: z.number().int().nullable(),
  totalDiffMinutes: z.number().int().nullable(),
  complete: z.boolean(),
  comparable: z.boolean(),
  reasons: z.array(AnalysisReasonSchema),
});
export type AnalysisTimeBlock = z.infer<typeof AnalysisTimeBlockSchema>;

export const AnalysisDeliveryEventSchema = z
  .object({
    occurredAt: z.string(),
    channel: AnalysisOrderChannelSchema,
    evidence: z.string().nullable(),
  })
  .strict();
export type AnalysisDeliveryEvent = z.infer<typeof AnalysisDeliveryEventSchema>;

const AnalysisEvidenceReferenceSchema = z
  .string()
  .regex(/^(firma|foto):\S+$/, 'La referencia de evidencia debe ser firma:<id> o foto:<id>.');

export const AnalysisOrderRefSchema = z
  .object({
    orderId: z.string().uuid(),
    erpFolio: z.string(),
    status: OrderStatusSchema,
    deliveryEvent: AnalysisDeliveryEventSchema.nullable(),
    evidenceReference: AnalysisEvidenceReferenceSchema.nullable().default(null),
  })
  .superRefine((value, ctx) => {
    if (value.deliveryEvent === null) {
      if (value.evidenceReference !== null) {
        ctx.addIssue({
          code: 'custom',
          path: ['evidenceReference'],
          message: 'Sin evento de entrega, evidenceReference debe ser null.',
        });
      }
      return;
    }
    if (value.evidenceReference === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['evidenceReference'],
        message: 'Un evento de entrega requiere evidenceReference.',
      });
      return;
    }
    if (value.deliveryEvent.evidence === 'firma' && !value.evidenceReference.startsWith('firma:')) {
      ctx.addIssue({
        code: 'custom',
        path: ['evidenceReference'],
        message: 'La evidencia de firma requiere una referencia firma:<id>.',
      });
    }
    if (
      value.deliveryEvent.evidence === 'foto_documento' &&
      !value.evidenceReference.startsWith('foto:')
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['evidenceReference'],
        message: 'La evidencia de foto_documento requiere una referencia foto:<id>.',
      });
    }
  });
export type AnalysisOrderRef = z.infer<typeof AnalysisOrderRefSchema>;

export const AnalysisStopSchema = z.object({
  tripStopId: z.string().uuid(),
  sequence: z.number().int(),
  stopType: z.literal('entrega'),
  label: z.string().nullable(),
  lat: z.number(),
  lng: z.number(),
  etaAt: z.string().nullable(),
  arrivedAt: z.string().nullable(),
  arrivalDiffSeconds: z.number().int().nullable(),
  arrivalDiffMinutes: z.number().int().nullable(),
  hasEta: z.boolean(),
  hasArrival: z.boolean(),
  complete: z.boolean(),
  comparable: z.boolean(),
  reasons: z.array(AnalysisReasonSchema),
  orders: z.array(AnalysisOrderRefSchema),
});
export type AnalysisStop = z.infer<typeof AnalysisStopSchema>;

export const AnalysisSpecialStopSchema = z.object({
  tripStopId: z.string().uuid(),
  sequence: z.number().int(),
  stopType: z.enum(['gasolinera', 'comida', 'almacen']),
  label: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  arrivalEvaluated: z.boolean(),
  arrivedAt: z.string().nullable(),
});
export type AnalysisSpecialStop = z.infer<typeof AnalysisSpecialStopSchema>;

export const AnalysisCorridorSegmentSchema = z.object({
  startedAt: z.string(),
  endedAt: z.string(),
  distanceOutsideM: z.number().int(),
  timeOutsideSeconds: z.number().int(),
  maxDistanceM: z.number(),
  geometry: z.array(z.object({ lat: z.number(), lng: z.number() })),
});
export type AnalysisCorridorSegment = z.infer<typeof AnalysisCorridorSegmentSchema>;

export const AnalysisCorridorDeviationSchema = z.object({
  complete: z.boolean(),
  comparable: z.boolean(),
  sustainedExits: z.number().int().nullable(),
  distanceOutsideM: z.number().nullable(),
  timeOutsideSeconds: z.number().int().nullable(),
  timeOutsideMinutes: z.number().int().nullable(),
  maxDistanceOutsideM: z.number().nullable(),
  segments: z.array(AnalysisCorridorSegmentSchema),
  reasons: z.array(AnalysisReasonSchema),
});
export type AnalysisCorridorDeviation = z.infer<typeof AnalysisCorridorDeviationSchema>;

export const AnalysisCorridorBlockSchema = z.object({
  routeVersion: z.number().int().nullable(),
  routeVersionId: z.string().uuid().nullable(),
  corridorWidthM: z.number().int().nullable(),
  hysteresis: z.object({
    points: z.number().int(),
    minutes: z.number().int(),
    minPreferredValidPoints: z.number().int(),
  }),
  pointCounts: z.object({
    total: z.number().int(),
    preferredValid: z.number().int(),
    invalid: z.number().int(),
    phone: z.number().int(),
    localizador: z.number().int(),
  }),
  deviation: AnalysisCorridorDeviationSchema,
});
export type AnalysisCorridorBlock = z.infer<typeof AnalysisCorridorBlockSchema>;

export const AnalysisVerdictBlockSchema = z.object({
  verdict: TripVerdictSchema.nullable(),
  comparable: z.boolean(),
  coverageRatio: z.number().nullable(),
  threshold: z.number().nullable(),
  ruleVersion: z.number().int().nullable(),
  evaluatedAt: z.string().nullable(),
  frozenAt: z.string().nullable(),
  excludedBy: z.string().uuid().nullable(),
  excludedByName: z.string().nullable(),
  excludedAt: z.string().nullable(),
  exclusionReason: z.string().nullable(),
  reasons: z.array(AnalysisReasonSchema),
});
export type AnalysisVerdictBlock = z.infer<typeof AnalysisVerdictBlockSchema>;

const AnalysisDecimal2Schema = z.string().regex(/^\d+\.\d{2}$/);
const AnalysisShareRatioSchema = z.string().regex(/^\d+\.\d{8}$/);

export const AnalysisFuelItemSchema = z.object({
  segmentId: z.string().uuid(),
  segmentStatus: FuelSegmentStatusSchema,
  openedAt: z.string(),
  closedAt: z.string().nullable(),
  segmentFrozenAt: z.string().nullable(),
  portion: FuelTripPortionSchema,
  attributionKind: FuelAttributionKindSchema,
  distanceObservedM: z.number(),
  distanceEstimatedM: z.number(),
  distanceM: z.number(),
  verdict: TripVerdictSchema.nullable(),
  shareRatio: AnalysisShareRatioSchema,
  litersAttributed: AnalysisDecimal2Schema,
  costMxnAttributed: AnalysisDecimal2Schema,
  calculatedAt: z.string(),
  segmentCompleteness: FuelSegmentCompletenessSchema,
  segmentIncompleteReasons: z.array(FuelSegmentReasonSchema),
  isComplete: z.boolean(),
  isFrozen: z.boolean(),
});
export type AnalysisFuelItem = z.infer<typeof AnalysisFuelItemSchema>;

export const AnalysisFuelTotalsSchema = z.object({
  liters: AnalysisDecimal2Schema,
  costMxn: AnalysisDecimal2Schema,
});
export type AnalysisFuelTotals = z.infer<typeof AnalysisFuelTotalsSchema>;

export const AnalysisFuelOpenSegmentSchema = z.object({
  id: z.string().uuid(),
  openedAt: z.string(),
});
export type AnalysisFuelOpenSegment = z.infer<typeof AnalysisFuelOpenSegmentSchema>;

export const AnalysisFuelBlockSchema = z.object({
  status: AnalysisFuelStatusSchema,
  attributionKind: FuelAttributionKindSchema,
  complete: z.boolean(),
  comparable: z.boolean(),
  items: z.array(AnalysisFuelItemSchema),
  totals: AnalysisFuelTotalsSchema.nullable(),
  openSegment: AnalysisFuelOpenSegmentSchema.nullable(),
  frozenAt: z.string().nullable(),
  isFrozen: z.boolean(),
  reasons: z.array(AnalysisReasonSchema),
});
export type AnalysisFuelBlock = z.infer<typeof AnalysisFuelBlockSchema>;

export const AnalysisSummaryPayloadSchema = z.object({
  tripId: z.string().uuid(),
  unitId: z.string().uuid(),
  operationalDate: z.string(),
  routeVersion: z.number().int().nullable(),
  routeVersionId: z.string().uuid().nullable(),
  computedAt: z.string(),
  calculatorVersion: z.number().int(),
  verdict: AnalysisVerdictBlockSchema,
  time: AnalysisTimeBlockSchema,
  stops: z.array(AnalysisStopSchema),
  specialStops: z.array(AnalysisSpecialStopSchema),
  corridor: AnalysisCorridorBlockSchema,
  fuel: AnalysisFuelBlockSchema,
  freeze: AnalysisFreezeSchema,
  reasons: z.array(AnalysisReasonSchema),
  inputs: z.object({
    routeVersionId: z.string().uuid().nullable(),
    tripStopIds: z.array(z.string().uuid()),
    orderIds: z.array(z.string().uuid()),
    fuelSegmentIds: z.array(z.string().uuid()),
  }),
});
export type AnalysisSummaryPayload = z.infer<typeof AnalysisSummaryPayloadSchema>;

export const AnalysisMapPlannedRouteSchema = z.object({
  version: z.number().int(),
  geometry: z.array(z.object({ lat: z.number(), lng: z.number() })),
  totalDurationSeconds: z.number().int(),
  totalDistanceMeters: z.number().int(),
  computedAt: z.string(),
});
export type AnalysisMapPlannedRoute = z.infer<typeof AnalysisMapPlannedRouteSchema>;

export const AnalysisMapBlockSchema = z.object({
  tripId: z.string().uuid(),
  plannedRoute: AnalysisMapPlannedRouteSchema.nullable(),
  corridorWidthM: z.number().int().nullable(),
  deviationSegments: z.array(AnalysisCorridorSegmentSchema),
});
export type AnalysisMapBlock = z.infer<typeof AnalysisMapBlockSchema>;

export const AnalysisCancelledSummaryPayloadSchema = z.object({
  tripId: z.string().uuid(),
  unitId: z.string().uuid(),
  operationalDate: z.string(),
  cancelled: z.literal(true),
  cancelledAt: z.string().nullable(),
  cancelReason: z.string().nullable(),
  isLoadOnly: z.boolean(),
  reasons: z.array(AnalysisReasonSchema),
  inputs: z.object({
    tripStopIds: z.array(z.string().uuid()),
    orderIds: z.array(z.string().uuid()),
  }),
});
export type AnalysisCancelledSummaryPayload = z.infer<
  typeof AnalysisCancelledSummaryPayloadSchema
>;

export const AnalysisTripDetailSchema = AnalysisTripListItemSchema.extend({
  summary: z
    .union([AnalysisSummaryPayloadSchema, AnalysisCancelledSummaryPayloadSchema])
    .nullable(),
  map: AnalysisMapBlockSchema.nullable(),
  reasons: z.array(AnalysisReasonSchema),
});
export type AnalysisTripDetail = z.infer<typeof AnalysisTripDetailSchema>;

export const AnalysisTripListResponseSchema = z.object({
  items: z.array(AnalysisTripListItemSchema),
  nextCursor: z.string().uuid().nullable(),
  counts: z.object({ total: z.number().int().nonnegative() }).optional(),
  filters: AnalysisFiltersSchema,
  retention: AnalysisRetentionSchema,
  today: z.string(),
});
export type AnalysisTripListResponse = z.infer<typeof AnalysisTripListResponseSchema>;

export const AnalysisSummaryCountsSchema = z.object({
  total: z.number().int().nonnegative(),
});
export type AnalysisSummaryCounts = z.infer<typeof AnalysisSummaryCountsSchema>;

export const AnalysisSummaryRecordSchema = AnalysisTripListItemSchema.extend({
  freeze: AnalysisFreezeSchema.nullable(),
  summary: z
    .union([AnalysisSummaryPayloadSchema, AnalysisCancelledSummaryPayloadSchema])
    .nullable(),
});
export type AnalysisSummaryRecord = z.infer<typeof AnalysisSummaryRecordSchema>;

export const AnalysisSummariesResponseSchema = z.object({
  items: z.array(AnalysisSummaryRecordSchema),
  nextCursor: z.string().uuid().nullable(),
  filters: z.object({
    unitId: z.string().uuid().nullable(),
    from: z.string(),
    to: z.string(),
    verdict: AnalysisVerdictFilterSchema.nullable(),
    summaryStatus: AnalysisSummaryStatusSchema.nullable(),
  }),
  retention: AnalysisRetentionSchema,
});
export type AnalysisSummariesResponse = z.infer<typeof AnalysisSummariesResponseSchema>;

export const ReconcileAnalysisRequestSchema = z.preprocess(
  (value) => (value === null || value === undefined ? {} : value),
  z
    .object({
      tripIds: z
        .array(z.string().uuid('ID de viaje inválido.'))
        .min(1, 'Envía al menos un viaje.')
        .max(100, 'Envía como máximo 100 viajes.')
        .optional(),
      includeBackfill: z.boolean().optional(),
    })
    .strict(),
);
export type ReconcileAnalysisRequest = z.infer<typeof ReconcileAnalysisRequestSchema>;

export const ReconcileAnalysisResponseSchema = z.object({
  processed: z.number().int().nonnegative(),
  remaining: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  backfillEnqueued: z.number().int().nonnegative(),
});
export type ReconcileAnalysisResponse = z.infer<typeof ReconcileAnalysisResponseSchema>;

/* ------------------------------------------------------------------ *
 * Query schemas y helpers de fecha/retención
 * ------------------------------------------------------------------ */

const BooleanQuerySchema = z.preprocess(
  (value) => {
    if (value === true || value === 'true') return true;
    if (value === false || value === 'false') return false;
    return value;
  },
  z.boolean({ error: 'El valor debe ser true o false.' }),
);

export const AnalysisCalendarDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha no es válida.')
  .refine(isValidCalendarDate, 'La fecha no es válida.');

export const AnalysisTripListQuerySchema = z.object({
  unitId: z.string().uuid('unitId inválido.').optional(),
  from: AnalysisCalendarDateSchema.optional(),
  to: AnalysisCalendarDateSchema.optional(),
  date: AnalysisCalendarDateSchema.optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(ANALYSIS_LIST_LIMIT_MAX)
    .optional()
    .default(ANALYSIS_LIST_LIMIT_DEFAULT),
  cursor: z.string().uuid('cursor inválido.').optional(),
  includeCount: BooleanQuerySchema.optional(),
});
export type AnalysisTripListQuery = z.infer<typeof AnalysisTripListQuerySchema>;

export const AnalysisTripIdParamsSchema = z.object({
  id: z.string().uuid('ID de viaje inválido.'),
});
export type AnalysisTripIdParams = z.infer<typeof AnalysisTripIdParamsSchema>;

export const AnalysisSummariesQuerySchema = z.object({
  from: AnalysisCalendarDateSchema.optional(),
  to: AnalysisCalendarDateSchema.optional(),
  unitId: z.string().uuid('unitId inválido.').optional(),
  verdict: AnalysisVerdictFilterSchema.optional(),
  summaryStatus: AnalysisSummaryStatusSchema.optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(ANALYSIS_SUMMARIES_LIMIT_MAX)
    .optional()
    .default(ANALYSIS_SUMMARIES_LIMIT_DEFAULT),
  cursor: z.string().uuid('cursor inválido.').optional(),
});
export type AnalysisSummariesQuery = z.infer<typeof AnalysisSummariesQuerySchema>;

/** Minutos enteros con signo, redondeo medio lejos de cero. */
export function roundSignedMinutes(seconds: number | null): number | null {
  if (seconds === null || !Number.isFinite(seconds)) return null;
  if (seconds === 0) return 0;
  const sign = seconds < 0 ? -1 : 1;
  const rounded = sign * Math.floor(Math.abs(seconds) / 60 + 0.5);
  return rounded === 0 ? 0 : rounded;
}

export function addCalendarDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const shifted = new Date(Date.UTC(year!, month! - 1, day! + days));
  return [
    String(shifted.getUTCFullYear()).padStart(4, '0'),
    String(shifted.getUTCMonth() + 1).padStart(2, '0'),
    String(shifted.getUTCDate()).padStart(2, '0'),
  ].join('-');
}

function subtractCalendarMonths(date: string, months: number): string {
  const [year, month] = date.split('-').map(Number);
  const zeroBased = year! * 12 + (month! - 1) - months;
  const nextYear = Math.floor(zeroBased / 12);
  const nextMonth = (zeroBased % 12) + 1;
  return `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}-01`;
}

export function resolveAnalysisRetentionMonths(
  env: Record<string, string | undefined> = {},
): number {
  const parsed = Number(env.TELEMETRY_RETENTION_MONTHS);
  const configured = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : ANALYSIS_RETENTION_MIN_MONTHS;
  return Math.max(configured, ANALYSIS_RETENTION_MIN_MONTHS);
}

/**
 * Retención efectiva (`AD-62`): `months = max(TELEMETRY_RETENTION_MONTHS, 36)`
 * y `startDate` es el primer día del mes de hoy en la zona, menos esos meses.
 */
export function computeAnalysisRetention(
  now: Date = new Date(),
  timezone: string = 'America/Mexico_City',
  env: Record<string, string | undefined> = {},
): AnalysisRetention {
  const months = resolveAnalysisRetentionMonths(env);
  const today = getTodayInTimezone(timezone, now);
  return {
    months,
    startDate: subtractCalendarMonths(today, months),
    timezone,
  };
}
