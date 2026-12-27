import { z } from 'zod';
import { AnalysisRetentionSchema } from './analysis.js';
import { FuelSegmentReasonSchema, FuelSegmentStatusSchema, FuelTripPortionSchema } from './fuel.js';

/* ------------------------------------------------------------------ *
 * E06: Comparación histórica — periodo mensual e informe
 * ------------------------------------------------------------------ */

export const ANALYSIS_MONTHLY_CALCULATOR_VERSION = 1;
export const ANALYSIS_MONTHLY_RETENTION_MIN_MONTHS = 36;
export const ANALYSIS_MONTHLY_DEFAULT_MIN_COMPARABLE_TRIPS = 3;
export const ANALYSIS_MONTHLY_DEFAULT_MIN_COMPARABLE_KM = 100.0;
export const ANALYSIS_MONTHLY_RECONCILE_INTERVAL_SECONDS = 600;
export const ANALYSIS_MONTHLY_RECONCILE_BATCH_SIZE = 3;
export const ANALYSIS_MONTHLY_RECONCILE_RUN_BUDGET_MS = 8000;
export const ANALYSIS_MONTHLY_RECONCILE_SERVER_LOCK_KEY = 20261228;
export const ANALYSIS_MONTHLY_RECONCILE_ADVISORY_LOCK_KEY = 20261229;
export const ANALYSIS_MONTHLY_CLAIM_STALE_MINUTES = 5;
export const ANALYSIS_MONTHLY_RETRY_MINUTES = [15, 30, 60] as const;
export const ANALYSIS_MONTHLY_RETRY_MAX_ATTEMPTS = 4;
export const ANALYSIS_MONTHLY_BACKFILL_WAIT_HOURS = 24;
export const ANALYSIS_MONTHLY_LIST_LIMIT_DEFAULT = 50;
export const ANALYSIS_MONTHLY_LIST_LIMIT_MAX = 200;
export const ANALYSIS_MONTHLY_METHOD_NOTE =
  'Informe mensual generado sin trabajo manual desde resúmenes materializados de E08 y tramos/comparaciones de E04 sin recalcular. ' +
  'Consumo guardado en L/100 km = Σ litros atribuidos (reparto del tramo) / Σ km × 100 de piezas de tramos cerrados completos de viajes comparables; ' +
  'la presentación en km/L usa una sola conversión. Referencia conservada del tramo completo evaluado más recientemente o referencia vigente de la unidad al cierre. ' +
  'Desviación % = (consumo − referencia) / referencia × 100, con signo positivo = consume más. ' +
  'Tiempo del Viaje como diferencia esperada (suma de segundos redondeada a minutos firmados); arribo promedio por parada medida. ' +
  'Muestra suficiente con al menos 3 viajes comparables o 100 km (umbrales configurables por empresa). Delta negativo = mejora; sin ceros inventados.';

export const ANALYSIS_MONTHLY_TRACKER_DEFINITION_CODE = 'vinculo_vigente_en_mes' as const;
export const ANALYSIS_MONTHLY_TRACKER_DEFINITION_STATUS = 'aprobada' as const;
export const ANALYSIS_MONTHLY_TRACKER_DEFINITION_TEXT =
  'Una unidad cuenta con rastreador en el mes si tiene al menos un vínculo vigente que se solapa con el mes y cuyo localizador está activo al cierre; incluye unidades inactivas con historia en el periodo.';

export const MONTHLY_PERIOD_STATUSES = ['en_conciliacion', 'cerrado'] as const;
export const MonthlyPeriodStatusSchema = z.enum(MONTHLY_PERIOD_STATUSES);
export type MonthlyPeriodStatus = z.infer<typeof MonthlyPeriodStatusSchema>;

export const MONTHLY_CLOSE_REASONS = ['viajes_congelados', 'ventana_vencida'] as const;
export const MonthlyCloseReasonSchema = z.enum(MONTHLY_CLOSE_REASONS);
export type MonthlyCloseReason = z.infer<typeof MonthlyCloseReasonSchema>;

export const MONTHLY_UNIT_COMPARABILITY_STATES = [
  'comparable',
  'sin_referencia',
  'muestra_insuficiente',
  'sin_datos_suficientes',
] as const;
export const MonthlyUnitComparabilityStateSchema = z.enum(MONTHLY_UNIT_COMPARABILITY_STATES);
export type MonthlyUnitComparabilityState = z.infer<typeof MonthlyUnitComparabilityStateSchema>;

export const MONTHLY_SAMPLE_STATUSES = ['suficiente', 'insuficiente', 'sin_datos'] as const;
export const MonthlySampleStatusSchema = z.enum(MONTHLY_SAMPLE_STATUSES);
export type MonthlySampleStatus = z.infer<typeof MonthlySampleStatusSchema>;

export const MONTHLY_COMPARISON_STATUSES = ['comparable', 'no_comparable', 'sin_comparacion'] as const;
export const MonthlyComparisonStatusSchema = z.enum(MONTHLY_COMPARISON_STATUSES);
export type MonthlyComparisonStatus = z.infer<typeof MonthlyComparisonStatusSchema>;

export const MONTHLY_COMPARISON_REASONS = [
  'fuera_de_retencion',
  'sin_informe',
  'sin_datos_suficientes',
  'muestra_insuficiente',
  'sin_referencia',
  'metrica_incompleta',
  'sin_paradas_de_entrega',
] as const;
export const MonthlyComparisonReasonSchema = z.enum(MONTHLY_COMPARISON_REASONS);
export type MonthlyComparisonReason = z.infer<typeof MonthlyComparisonReasonSchema>;

export const MONTHLY_TRIP_LABELS = [
  'comparable',
  'cancelado',
  'excluido',
  'incompleto',
  'sin_veredicto',
  'resumen_pendiente',
  'resumen_en_calculo',
  'sin_congelar',
  'viaje_abierto',
  'sin_ruta',
  'evidencia_insuficiente',
  'fuera_de_periodo',
] as const;
export const MonthlyTripLabelSchema = z.enum(MONTHLY_TRIP_LABELS);
export type MonthlyTripLabel = z.infer<typeof MonthlyTripLabelSchema>;

export const MONTHLY_TRIP_REASON_CODES = [
  'cancelado',
  'excluido',
  'incompleto',
  'sin_veredicto',
  'resumen_pendiente',
  'resumen_en_calculo',
  'sin_congelar',
  'viaje_abierto',
  'sin_ruta_planeada',
  'sin_puntos_validos',
  'puntos_insuficientes',
  'tiempo_incompleto',
  'fuera_de_periodo',
] as const;
export const MonthlyTripReasonCodeSchema = z.enum(MONTHLY_TRIP_REASON_CODES);
export type MonthlyTripReasonCode = z.infer<typeof MonthlyTripReasonCodeSchema>;

export const MONTHLY_REASON_CODES = [
  'sin_datos_suficientes',
  'muestra_insuficiente',
  'sin_referencia',
  'sin_consumo',
  'sin_km',
  'sin_atribucion',
  'tramo_abierto',
  'atribucion_en_calculo',
  'tramo_incompleto',
  'sin_paradas_de_entrega',
  'arribo_incompleto',
  'desvio_incompleto',
  'tiempo_incompleto',
  'sin_atribucion_por_viaje',
  'referencia_no_disponible',
] as const;
export const MonthlyReasonCodeSchema = z.enum(MONTHLY_REASON_CODES);
export type MonthlyReasonCode = z.infer<typeof MonthlyReasonCodeSchema>;

export const MONTHLY_REFERENCE_SOURCES = [
  'fuel_segment_comparisons',
  'units_snapshot',
  'ninguna',
] as const;
export const MonthlyReferenceSourceSchema = z.enum(MONTHLY_REFERENCE_SOURCES);
export type MonthlyReferenceSource = z.infer<typeof MonthlyReferenceSourceSchema>;

export const MONTHLY_TRACKER_DEFINITION_STATUSES = ['propuesta_pendiente', 'aprobada'] as const;
export const MonthlyTrackerDefinitionStatusSchema = z.enum(
  MONTHLY_TRACKER_DEFINITION_STATUSES,
);
export type MonthlyTrackerDefinitionStatus = z.infer<
  typeof MonthlyTrackerDefinitionStatusSchema
>;

export const MONTHLY_TRACKER_DEFINITION_CODES = ['vinculo_vigente_en_mes'] as const;
export const MonthlyTrackerDefinitionCodeSchema = z.enum(MONTHLY_TRACKER_DEFINITION_CODES);
export type MonthlyTrackerDefinitionCode = z.infer<typeof MonthlyTrackerDefinitionCodeSchema>;

export const MonthlyReasonSchema = z.object({
  code: MonthlyReasonCodeSchema,
  detail: z.string().nullable(),
});
export type MonthlyReason = z.infer<typeof MonthlyReasonSchema>;

export const MonthlyThresholdsSchema = z.object({
  minComparableTrips: z.number().int(),
  minComparableKm: z.string(),
});
export type MonthlyThresholds = z.infer<typeof MonthlyThresholdsSchema>;

export const MonthlyTrackerDefinitionSchema = z.object({
  code: MonthlyTrackerDefinitionCodeSchema,
  status: MonthlyTrackerDefinitionStatusSchema,
  text: z.string(),
});
export type MonthlyTrackerDefinition = z.infer<typeof MonthlyTrackerDefinitionSchema>;

export const MonthlyPeriodMetaSchema = z.object({
  month: z.string(),
  periodStartDate: z.string(),
  periodEndDate: z.string(),
  timezone: z.string(),
  status: MonthlyPeriodStatusSchema,
  generatedAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  closeReason: MonthlyCloseReasonSchema.nullable(),
  closeDeadlineAt: z.string(),
  deadlinePassed: z.boolean(),
  reconciliationHours: z.number().int(),
  thresholds: MonthlyThresholdsSchema,
  retention: AnalysisRetentionSchema,
  retentionStartMonth: z.string(),
  lastClosedMonth: z.string().nullable(),
  reportId: z.string().uuid().nullable(),
  calculatorVersion: z.number().int().nullable(),
  methodNote: z.string(),
  trackerDefinition: MonthlyTrackerDefinitionSchema,
});
export type MonthlyPeriodMeta = z.infer<typeof MonthlyPeriodMetaSchema>;

export const MonthlyCoverageSchema = z.object({
  totalTrips: z.number().int().nonnegative(),
  comparableTrips: z.number().int().nonnegative(),
  nonComparableTrips: z.number().int().nonnegative(),
  coverageRatio: z.number().nullable(),
  byReason: z.record(z.string(), z.number().int().nonnegative()),
  outOfPeriodCount: z.number().int().nonnegative(),
});
export type MonthlyCoverage = z.infer<typeof MonthlyCoverageSchema>;

export const MonthlyUnitTrackerCoverageSchema = z.object({
  definitionCode: MonthlyTrackerDefinitionCodeSchema,
  definitionStatus: MonthlyTrackerDefinitionStatusSchema,
  definitionText: z.string(),
  unitsIncluded: z.number().int().nonnegative(),
  unitsWithData: z.number().int().nonnegative(),
  unitsByState: z.object({
    comparable: z.number().int().nonnegative(),
    sin_referencia: z.number().int().nonnegative(),
    muestra_insuficiente: z.number().int().nonnegative(),
    sin_datos_suficientes: z.number().int().nonnegative(),
  }),
  unitsWithTracker: z.number().int().nonnegative(),
  unitsWithTrackerWithData: z.number().int().nonnegative(),
  unitsWithTrackerComparable: z.number().int().nonnegative(),
});
export type MonthlyUnitTrackerCoverage = z.infer<typeof MonthlyUnitTrackerCoverageSchema>;

export const MonthlyDeviationFiguresSchema = z.object({
  sustainedExitsTotal: z.number().int(),
  distanceOutsideMTotal: z.number().int(),
  timeOutsideSecondsTotal: z.number().int(),
  timeOutsideMinutesTotal: z.number().int(),
  measuredTrips: z.number().int(),
});
export type MonthlyDeviationFigures = z.infer<typeof MonthlyDeviationFiguresSchema>;

export const MonthlyExpectedTimeFiguresSchema = z.object({
  averageDiffMinutes: z.number().int().nullable(),
  totalDiffMinutes: z.number().int().nullable(),
  totalDiffSeconds: z.number().int().nullable(),
  measuredTrips: z.number().int(),
});
export type MonthlyExpectedTimeFigures = z.infer<typeof MonthlyExpectedTimeFiguresSchema>;

export const MonthlyArrivalFiguresSchema = z.object({
  averageArrivalDiffMinutes: z.number().int().nullable(),
  measuredStops: z.number().int(),
  totalStops: z.number().int(),
});
export type MonthlyArrivalFigures = z.infer<typeof MonthlyArrivalFiguresSchema>;

export const MonthlyFleetContextSchema = z.object({
  contextOnly: z.literal(true),
  note: z.string(),
  consumptionL100km: z.string().nullable(),
  consumptionKmPerL: z.string().nullable(),
  totalDistanceM: z.number().int().nonnegative(),
  totalLiters: z.string(),
  segmentCount: z.number().int().nonnegative(),
  incompleteSegmentCount: z.number().int().nonnegative(),
  deviation: MonthlyDeviationFiguresSchema,
  expectedTime: MonthlyExpectedTimeFiguresSchema,
  arrival: MonthlyArrivalFiguresSchema,
});
export type MonthlyFleetContext = z.infer<typeof MonthlyFleetContextSchema>;

export const MonthlyComparisonBaseSchema = z.object({
  status: MonthlyComparisonStatusSchema,
  basisPeriod: z.string(),
  reason: MonthlyComparisonReasonSchema.nullable(),
  reasonDetail: z.string().nullable(),
});
export type MonthlyComparisonBase = z.infer<typeof MonthlyComparisonBaseSchema>;

export const MonthlyConsumptionComparisonSchema = MonthlyComparisonBaseSchema.extend({
  currentConsumptionL100km: z.string().nullable(),
  currentConsumptionKmPerL: z.string().nullable(),
  basisConsumptionL100km: z.string().nullable(),
  basisConsumptionKmPerL: z.string().nullable(),
  deltaL100km: z.string().nullable(),
  deltaPct: z.string().nullable(),
  direction: z.enum(['consume_mas', 'consume_menos', 'igual']).nullable(),
});
export type MonthlyConsumptionComparison = z.infer<typeof MonthlyConsumptionComparisonSchema>;

export const MonthlyConsumptionComparisonsSchema = z.object({
  previousMonth: MonthlyConsumptionComparisonSchema,
  sameMonthLastYear: MonthlyConsumptionComparisonSchema,
});
export type MonthlyConsumptionComparisons = z.infer<
  typeof MonthlyConsumptionComparisonsSchema
>;

export const MonthlyDeviationValuesSchema = z.object({
  sustainedExits: z.number().int(),
  distanceOutsideM: z.number().int(),
  timeOutsideMinutes: z.number().int(),
});
export type MonthlyDeviationValues = z.infer<typeof MonthlyDeviationValuesSchema>;

export const MonthlyDeviationComparisonSchema = MonthlyComparisonBaseSchema.extend({
  current: MonthlyDeviationValuesSchema,
  basis: MonthlyDeviationValuesSchema,
  delta: MonthlyDeviationValuesSchema,
});
export type MonthlyDeviationComparison = z.infer<typeof MonthlyDeviationComparisonSchema>;

export const MonthlyDeviationComparisonsSchema = z.object({
  previousMonth: MonthlyDeviationComparisonSchema,
  sameMonthLastYear: MonthlyDeviationComparisonSchema,
});
export type MonthlyDeviationComparisons = z.infer<typeof MonthlyDeviationComparisonsSchema>;

export const MonthlyTimeComparisonSchema = MonthlyComparisonBaseSchema.extend({
  currentAverageDiffMinutes: z.number().int().nullable(),
  basisAverageDiffMinutes: z.number().int().nullable(),
  deltaAverageDiffMinutes: z.number().int().nullable(),
  currentTotalDiffMinutes: z.number().int().nullable(),
  basisTotalDiffMinutes: z.number().int().nullable(),
  deltaTotalDiffMinutes: z.number().int().nullable(),
});
export type MonthlyTimeComparison = z.infer<typeof MonthlyTimeComparisonSchema>;

export const MonthlyTimeComparisonsSchema = z.object({
  previousMonth: MonthlyTimeComparisonSchema,
  sameMonthLastYear: MonthlyTimeComparisonSchema,
});
export type MonthlyTimeComparisons = z.infer<typeof MonthlyTimeComparisonsSchema>;

export const MonthlyArrivalComparisonSchema = MonthlyComparisonBaseSchema.extend({
  currentAverageArrivalDiffMinutes: z.number().int().nullable(),
  basisAverageArrivalDiffMinutes: z.number().int().nullable(),
  deltaAverageArrivalDiffMinutes: z.number().int().nullable(),
  currentMeasuredStops: z.number().int(),
  basisMeasuredStops: z.number().int(),
});
export type MonthlyArrivalComparison = z.infer<typeof MonthlyArrivalComparisonSchema>;

export const MonthlyArrivalComparisonsSchema = z.object({
  previousMonth: MonthlyArrivalComparisonSchema,
  sameMonthLastYear: MonthlyArrivalComparisonSchema,
});
export type MonthlyArrivalComparisons = z.infer<typeof MonthlyArrivalComparisonsSchema>;

export const MonthlyConsumptionBlockSchema = z.object({
  consumptionL100km: z.string().nullable(),
  consumptionKmPerL: z.string().nullable(),
  deviationPct: z.string().nullable(),
  deviationDirection: z.enum(['consume_mas', 'consume_menos', 'igual']).nullable(),
  complete: z.boolean(),
  comparable: z.boolean(),
  reasons: z.array(MonthlyReasonSchema),
  comparisons: MonthlyConsumptionComparisonsSchema,
});
export type MonthlyConsumptionBlock = z.infer<typeof MonthlyConsumptionBlockSchema>;

export const MonthlyDeviationBlockSchema = z.object({
  sustainedExitsTotal: z.number().int(),
  distanceOutsideMTotal: z.number().int(),
  timeOutsideSecondsTotal: z.number().int(),
  timeOutsideMinutesTotal: z.number().int(),
  averageSustainedExits: z.number(),
  averageDistanceOutsideM: z.number(),
  averageTimeOutsideMinutes: z.number().int(),
  measuredTrips: z.number().int(),
  complete: z.boolean(),
  comparable: z.boolean(),
  reasons: z.array(MonthlyReasonSchema),
  comparisons: MonthlyDeviationComparisonsSchema,
});
export type MonthlyDeviationBlock = z.infer<typeof MonthlyDeviationBlockSchema>;

export const MonthlyExpectedTimeBlockSchema = z.object({
  totalDiffSeconds: z.number().int(),
  totalDiffMinutes: z.number().int(),
  averageDiffMinutes: z.number().int(),
  measuredTrips: z.number().int(),
  complete: z.boolean(),
  comparable: z.boolean(),
  reasons: z.array(MonthlyReasonSchema),
  comparisons: MonthlyTimeComparisonsSchema,
});
export type MonthlyExpectedTimeBlock = z.infer<typeof MonthlyExpectedTimeBlockSchema>;

export const MonthlyArrivalBlockSchema = z.object({
  measuredStops: z.number().int(),
  measuredOrders: z.number().int(),
  totalStops: z.number().int(),
  excludedStops: z.number().int(),
  arrivalDiffSecondsTotal: z.number().int(),
  arrivalDiffMinutesTotal: z.number().int(),
  averageArrivalDiffMinutes: z.number().int().nullable(),
  loadOnlyTrips: z.number().int(),
  complete: z.boolean(),
  comparable: z.boolean(),
  reasons: z.array(MonthlyReasonSchema),
  comparisons: MonthlyArrivalComparisonsSchema,
});
export type MonthlyArrivalBlock = z.infer<typeof MonthlyArrivalBlockSchema>;

export const MonthlySampleSchema = z.object({
  minComparableTrips: z.number().int(),
  minComparableKm: z.string(),
  comparableTrips: z.number().int().nonnegative(),
  totalTrips: z.number().int().nonnegative(),
  periodDistanceKm: z.string(),
  meetsThreshold: z.boolean(),
  status: MonthlySampleStatusSchema,
});
export type MonthlySample = z.infer<typeof MonthlySampleSchema>;

export const MonthlyUnitSummarySchema = z.object({
  unitId: z.string().uuid(),
  code: z.string(),
  plate: z.string().nullable(),
  isActive: z.boolean(),
  hasTracker: z.boolean(),
  comparabilityState: MonthlyUnitComparabilityStateSchema,
  comparable: z.boolean(),
  sample: MonthlySampleSchema,
  coverage: MonthlyCoverageSchema,
  hasReference: z.boolean(),
  referenceL100km: z.string().nullable(),
  referenceKmPerL: z.string().nullable(),
  consumption: MonthlyConsumptionBlockSchema,
  deviation: MonthlyDeviationBlockSchema,
  expectedTime: MonthlyExpectedTimeBlockSchema,
  arrival: MonthlyArrivalBlockSchema,
});
export type MonthlyUnitSummary = z.infer<typeof MonthlyUnitSummarySchema>;

export const MonthlyTripFuelItemSchema = z.object({
  segmentId: z.string().uuid(),
  segmentStatus: FuelSegmentStatusSchema,
  openedAt: z.string(),
  closedAt: z.string().nullable(),
  segmentFrozenAt: z.string().nullable(),
  portion: FuelTripPortionSchema,
  attributionKind: z.literal('reparto_del_tramo'),
  distanceM: z.number(),
  shareRatio: z.string(),
  litersAttributed: z.string(),
  costMxnAttributed: z.string(),
  segmentCompleteness: z.enum(['sin_calcular', 'completo', 'incompleto']),
  segmentIncompleteReasons: z.array(FuelSegmentReasonSchema),
  referenceL100km: z.string().nullable(),
});
export type MonthlyTripFuelItem = z.infer<typeof MonthlyTripFuelItemSchema>;

export const MonthlyTripFuelTotalsSchema = z.object({
  liters: z.string(),
  costMxn: z.string(),
});
export type MonthlyTripFuelTotals = z.infer<typeof MonthlyTripFuelTotalsSchema>;

export const MonthlyTripFuelSnapshotSchema = z.object({
  status: z.enum(['con_atribucion', 'atribucion_en_calculo', 'tramo_abierto', 'sin_atribucion']),
  attributionKind: z.literal('reparto_del_tramo'),
  complete: z.boolean(),
  comparable: z.boolean(),
  items: z.array(MonthlyTripFuelItemSchema),
  totals: MonthlyTripFuelTotalsSchema.nullable(),
  openSegment: z.object({ id: z.string().uuid(), openedAt: z.string() }).nullable(),
  frozenAt: z.string().nullable(),
  isFrozen: z.boolean(),
  reasons: z.array(MonthlyReasonSchema),
});
export type MonthlyTripFuelSnapshot = z.infer<typeof MonthlyTripFuelSnapshotSchema>;

export const MonthlyTripMetricsSchema = z.object({
  corridor: z.object({
    sustainedExits: z.number().int().nullable(),
    distanceOutsideM: z.number().nullable(),
    timeOutsideSeconds: z.number().int().nullable(),
    timeOutsideMinutes: z.number().int().nullable(),
    complete: z.boolean().nullable(),
  }),
  expectedTime: z.object({
    totalDiffSeconds: z.number().int().nullable(),
    totalDiffMinutes: z.number().int().nullable(),
    complete: z.boolean().nullable(),
  }),
  arrival: z.object({
    measuredStops: z.number().int(),
    totalStops: z.number().int(),
    measuredOrders: z.number().int(),
    totalOrders: z.number().int(),
    arrivalDiffSecondsTotal: z.number().int().nullable(),
    arrivalDiffMinutesTotal: z.number().int().nullable(),
    complete: z.boolean().nullable(),
  }),
});
export type MonthlyTripMetrics = z.infer<typeof MonthlyTripMetricsSchema>;

export const MonthlyTripRowSchema = z.object({
  tripId: z.string().uuid(),
  tripNumber: z.number().int(),
  operationalDate: z.string(),
  status: z.enum(['asignado', 'en_curso', 'cerrado', 'cancelado']),
  isLoadOnly: z.boolean(),
  comparable: z.boolean(),
  label: MonthlyTripLabelSchema,
  reasonCode: MonthlyTripReasonCodeSchema.nullable(),
  reasonDetail: z.string().nullable(),
  verdict: z.enum(['completo', 'incompleto', 'excluido']).nullable(),
  verdictFrozenAt: z.string().nullable(),
  excludedByName: z.string().nullable(),
  excludedAt: z.string().nullable(),
  exclusionReason: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  cancelReason: z.string().nullable(),
  summaryStatus: z.enum(['pendiente', 'en_calculo', 'listo']).nullable(),
  summaryCalculatedAt: z.string().nullable(),
  contentFrozenAt: z.string().nullable(),
  fuelFrozenAt: z.string().nullable(),
  metrics: MonthlyTripMetricsSchema,
  fuel: MonthlyTripFuelSnapshotSchema,
});
export type MonthlyTripRow = z.infer<typeof MonthlyTripRowSchema>;

export const NonComparableTripRowSchema = MonthlyTripRowSchema.extend({
  unitId: z.string().uuid(),
  unitCode: z.string(),
  unitPlate: z.string().nullable(),
  periodMonth: z.string(),
  operationalDateOriginal: z.string(),
});
export type NonComparableTripRow = z.infer<typeof NonComparableTripRowSchema>;

export const IncompleteSegmentSummarySchema = z.object({
  reportId: z.string().uuid(),
  periodMonth: z.string(),
  unitId: z.string().uuid(),
  unitCode: z.string(),
  segmentId: z.string().uuid(),
  segmentStatus: FuelSegmentStatusSchema,
  openedAt: z.string(),
  closedAt: z.string().nullable(),
  liters: z.string().nullable(),
  costMxn: z.string().nullable(),
  attributionKind: z.literal('reparto_del_tramo'),
  completeness: z.enum(['sin_calcular', 'completo', 'incompleto']),
  incompleteReasons: z.array(FuelSegmentReasonSchema),
  reasonCodes: z.array(MonthlyReasonCodeSchema),
  frozenAt: z.string().nullable(),
  calculatedAt: z.string().nullable(),
});
export type IncompleteSegmentSummary = z.infer<typeof IncompleteSegmentSummarySchema>;

export const MonthlyFleetReportSchema = z.object({
  reportId: z.string().uuid(),
  month: z.string(),
  generatedAt: z.string(),
  closedAt: z.string(),
  closeReason: MonthlyCloseReasonSchema,
  timezone: z.string(),
  reconciliationHours: z.number().int(),
  thresholds: MonthlyThresholdsSchema,
  methodNote: z.string(),
  empty: z.boolean(),
  coverage: MonthlyCoverageSchema,
  fleetContext: MonthlyFleetContextSchema,
  unitCoverage: MonthlyUnitTrackerCoverageSchema,
  units: z.array(MonthlyUnitSummarySchema),
  incompleteSegments: z.array(IncompleteSegmentSummarySchema),
  outOfPeriod: z.object({
    count: z.number().int().nonnegative(),
    trips: z.array(NonComparableTripRowSchema),
  }),
  sourceSnapshot: z.record(z.string(), z.unknown()),
});
export type MonthlyFleetReport = z.infer<typeof MonthlyFleetReportSchema>;

export const MonthlyReportViewSchema = z.object({
  filters: z.object({
    month: z.string(),
    unitId: z.string().uuid().nullable(),
  }),
  period: MonthlyPeriodMetaSchema,
  report: MonthlyFleetReportSchema.nullable(),
});
export type MonthlyReportView = z.infer<typeof MonthlyReportViewSchema>;

export const MonthlyUnitReferenceSchema = z.object({
  referenceL100km: z.string().nullable(),
  referenceKmPerL: z.string().nullable(),
  hasReference: z.boolean(),
  source: MonthlyReferenceSourceSchema,
  segmentId: z.string().uuid().nullable(),
  evaluatedAt: z.string().nullable(),
  preserved: z.literal(true),
});
export type MonthlyUnitReference = z.infer<typeof MonthlyUnitReferenceSchema>;

export const MonthlyUnitReportSchema = MonthlyUnitSummarySchema.extend({
  reportId: z.string().uuid(),
  month: z.string(),
  generatedAt: z.string(),
  reference: MonthlyUnitReferenceSchema,
  rawData: z.record(z.string(), z.unknown()),
  trips: z.array(MonthlyTripRowSchema),
  nonComparableTrips: z.array(NonComparableTripRowSchema),
  incompleteSegments: z.array(IncompleteSegmentSummarySchema),
});
export type MonthlyUnitReport = z.infer<typeof MonthlyUnitReportSchema>;

export const MonthlyUnitHistoryItemSchema = z.object({
  month: z.string(),
  status: MonthlyPeriodStatusSchema,
  comparabilityState: MonthlyUnitComparabilityStateSchema.nullable(),
  comparable: z.boolean(),
  consumptionKmPerL: z.string().nullable(),
  referenceKmPerL: z.string().nullable(),
  deviationPct: z.string().nullable(),
  hasTracker: z.boolean().nullable(),
  reportId: z.string().uuid().nullable(),
});
export type MonthlyUnitHistoryItem = z.infer<typeof MonthlyUnitHistoryItemSchema>;

export const MonthlyUnitViewSchema = z.object({
  filters: z.object({
    month: z.string(),
    unitId: z.string().uuid(),
  }),
  period: MonthlyPeriodMetaSchema,
  unit: z.object({
    id: z.string().uuid(),
    code: z.string(),
    plate: z.string().nullable(),
    isActive: z.boolean(),
  }),
  unitReport: MonthlyUnitReportSchema.nullable(),
  history: z.array(MonthlyUnitHistoryItemSchema),
});
export type MonthlyUnitView = z.infer<typeof MonthlyUnitViewSchema>;

export const NonComparableListResponseSchema = z.object({
  items: z.array(NonComparableTripRowSchema),
  nextCursor: z.string().uuid().nullable(),
  counts: z.object({
    total: z.number().int().nonnegative(),
    byReason: z.record(z.string(), z.number().int().nonnegative()),
  }),
  filters: z.object({
    month: z.string(),
    unitId: z.string().uuid().nullable(),
    reason: MonthlyTripReasonCodeSchema.nullable(),
  }),
  period: MonthlyPeriodMetaSchema,
});
export type NonComparableListResponse = z.infer<typeof NonComparableListResponseSchema>;

export const PrintAuditRequestSchema = z
  .object({
    month: z.string().optional(),
    unitId: z.string().uuid('unitId inválido.').nullable().optional(),
  })
  .strict();
export type PrintAuditRequest = z.input<typeof PrintAuditRequestSchema>;

export const ExportAuditEventSchema = z.object({
  id: z.string().uuid(),
  reportId: z.string().uuid(),
  periodMonth: z.string(),
  format: z.enum(['csv', 'impresion']),
  scope: z.enum(['flota', 'unidad']),
  unitId: z.string().uuid().nullable(),
  unitCode: z.string().nullable(),
  filters: z.record(z.string(), z.unknown()),
  rowCount: z.number().int().nullable(),
  actorId: z.string().uuid(),
  actorName: z.string(),
  exportedAt: z.string(),
});
export type ExportAuditEvent = z.infer<typeof ExportAuditEventSchema>;

export const ReconcileMonthlyRequestSchema = z.preprocess(
  (value) => (value === null || value === undefined ? {} : value),
  z
    .object({
      periodMonths: z
        .array(
          z
            .string()
            .trim()
            .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'El mes debe tener formato YYYY-MM.'),
        )
        .min(1, 'Envía al menos un mes.')
        .max(36, 'Envía como máximo 36 meses.')
        .optional(),
      measureDecisions: z.boolean().optional(),
    })
    .strict(),
);
export type ReconcileMonthlyRequest = z.infer<typeof ReconcileMonthlyRequestSchema>;

export const ReconcileMonthlyResponseSchema = z.object({
  closed: z.number().int().nonnegative(),
  remaining: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  decisionsMeasured: z.number().int().nonnegative(),
  decisionsNextEvaluated: z.number().int().nonnegative(),
});
export type ReconcileMonthlyResponse = z.infer<typeof ReconcileMonthlyResponseSchema>;

/* ------------------------------------------------------------------ *
 * Query schemas
 * ------------------------------------------------------------------ */

export const MonthlyReportQuerySchema = z.object({
  month: z.string().trim().optional(),
  unitId: z.string().uuid('unitId inválido.').optional(),
});
export type MonthlyReportQuery = z.infer<typeof MonthlyReportQuerySchema>;

export const MonthlyUnitParamsSchema = z.object({
  unitId: z.string().uuid('ID de unidad inválido.'),
});
export type MonthlyUnitParams = z.infer<typeof MonthlyUnitParamsSchema>;

export const MonthlyUnitQuerySchema = z.object({
  month: z.string().trim().optional(),
});
export type MonthlyUnitQuery = z.infer<typeof MonthlyUnitQuerySchema>;

export const MonthlyNonComparablesQuerySchema = z.object({
  month: z.string().trim().optional(),
  unitId: z.string().uuid('unitId inválido.').optional(),
  reason: MonthlyTripReasonCodeSchema.optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(ANALYSIS_MONTHLY_LIST_LIMIT_MAX)
    .optional()
    .default(ANALYSIS_MONTHLY_LIST_LIMIT_DEFAULT),
  cursor: z.string().uuid('cursor inválido.').optional(),
});
export type MonthlyNonComparablesQuery = z.input<typeof MonthlyNonComparablesQuerySchema>;

export const MonthlyExportQuerySchema = z.object({
  month: z.string().trim().optional(),
  unitId: z.string().uuid('unitId inválido.').optional(),
});
export type MonthlyExportQuery = z.infer<typeof MonthlyExportQuerySchema>;

export const MONTHLY_TIMEZONE = 'America/Mexico_City';
