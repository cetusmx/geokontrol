import { z } from 'zod';
import { IsoDateTimeSchema } from './iso-datetime.js';
import { isValidCalendarDate, TripVerdictSchema } from './schemas.js';

/* ------------------------------------------------------------------ *
 * Combustible (E04-S1)
 * ------------------------------------------------------------------ */

export const FUEL_LITERS_DECIMALS = 2;
export const FUEL_COST_DECIMALS = 2;
export const FUEL_CONSUMPTION_DECIMALS = 4;
export const FUEL_SHARE_DECIMALS = 8;
export const FUEL_DEVIATION_DECIMALS = 2;
export const FUEL_PHOTO_MAX_BYTES = 5_242_880;
export const FUEL_PHOTO_MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const FUEL_RECONCILE_INTERVAL_MINUTES = 5;
export const FUEL_RECONCILE_BATCH_SIZE = 50;
export const FUEL_RECONCILE_SEGMENT_IDS_MAX = 100;
export const FUEL_RECONCILE_RUN_BUDGET_MS = 6_000;
export const FUEL_SYNC_RECALC_BUDGET_MS = 2_000;
export const FUEL_RECONCILE_SERVER_LOCK_KEY = 20_261_220;
export const FUEL_GAP_RETRY_MINUTES = [15, 30, 60] as const;
export const FUEL_GAP_RETRY_MAX_MINUTES = 60;
export const FUEL_GAP_MAX_ATTEMPTS = 4;
export const FUEL_OVERVIEW_DEFAULT_DAYS = 30;
export const FUEL_OVERVIEW_MAX_DAYS = 366;

/**
 * Las cantidades de combustible cruzan la API como cadenas decimales exactas
 * (`AD-54`), nunca como coma flotante. En entrada se admiten hasta dos
 * decimales y la salida se normaliza a dos.
 */
export function parseFuelDecimalCents(raw: string): bigint | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(raw.trim());
  if (!match) return null;
  const whole = BigInt(match[1]!);
  const fraction = BigInt((match[2] ?? '').padEnd(2, '0'));
  return whole * 100n + fraction;
}

export function formatFuelDecimalCents(cents: bigint): string {
  const sign = cents < 0n ? '-' : '';
  const abs = cents < 0n ? -cents : cents;
  const whole = abs / 100n;
  const fraction = (abs % 100n).toString().padStart(2, '0');
  return `${sign}${whole}.${fraction}`;
}

const MAX_LITERS_CENTS = 999_999_999n;
const MAX_COST_CENTS = 999_999_999_999n;

function decimal2InputSchema(options: {
  label: string;
  missing: string;
  positive: string;
  decimals: string;
  maxCents: bigint;
}) {
  return z
    .string({ error: options.missing })
    .trim()
    .superRefine((value, ctx) => {
      if (value.length === 0) {
        ctx.addIssue({ code: 'custom', message: options.missing });
        return;
      }
      if (!/^[+-]?\d+(?:\.\d+)?$/.test(value)) {
        ctx.addIssue({ code: 'custom', message: options.missing });
        return;
      }
      const fraction = value.split('.')[1];
      if (fraction !== undefined && fraction.length > 2) {
        ctx.addIssue({ code: 'custom', message: options.decimals });
        return;
      }
      if (value.startsWith('-')) {
        ctx.addIssue({ code: 'custom', message: options.positive });
        return;
      }
      const cents = parseFuelDecimalCents(value.replace(/^\+/, ''));
      if (cents === null) {
        ctx.addIssue({ code: 'custom', message: options.missing });
        return;
      }
      if (cents <= 0n) {
        ctx.addIssue({ code: 'custom', message: options.positive });
        return;
      }
      if (cents > options.maxCents) {
        ctx.addIssue({ code: 'custom', message: `${options.label} excede el máximo permitido.` });
      }
    })
    .transform((value) => {
      const normalized = value.replace(/^\+/, '');
      const cents = parseFuelDecimalCents(normalized);
      return cents === null ? normalized : formatFuelDecimalCents(cents);
    });
}

export const FuelLitersSchema = decimal2InputSchema({
  label: 'Los litros',
  missing: 'Captura los litros.',
  positive: 'Los litros deben ser mayores que cero.',
  decimals: 'Usa hasta dos decimales en los litros.',
  maxCents: MAX_LITERS_CENTS,
});

export const FuelCostMxnSchema = decimal2InputSchema({
  label: 'El costo',
  missing: 'Captura el costo en MXN.',
  positive: 'El costo debe ser mayor que cero.',
  decimals: 'Usa hasta dos decimales en el costo.',
  maxCents: MAX_COST_CENTS,
});

const FuelNoteSchema = z
  .union([
    z.string().trim().max(1000, 'La nota no puede exceder 1000 caracteres.'),
    z.null(),
  ])
  .optional()
  .transform((value) => {
    if (value === undefined) return undefined;
    if (value === null) return null;
    const trimmed = value.trim();
    return trimmed.length === 0 ? null : trimmed;
  });

export const FuelPhotoMediaTypeSchema = z.enum(FUEL_PHOTO_MEDIA_TYPES);
export type FuelPhotoMediaType = z.infer<typeof FuelPhotoMediaTypeSchema>;

export const FuelLoadRevisionActionSchema = z.enum([
  'captura',
  'correccion',
  'foto_adjuntada',
  'foto_retirada',
]);
export type FuelLoadRevisionAction = z.infer<typeof FuelLoadRevisionActionSchema>;

export const FuelSegmentStatusSchema = z.enum(['abierto', 'cerrado']);
export type FuelSegmentStatus = z.infer<typeof FuelSegmentStatusSchema>;

export const FuelLoadPhotoMetaSchema = z.object({
  fuelLoadId: z.string().uuid(),
  mediaType: FuelPhotoMediaTypeSchema,
  byteSize: z.number().int().nonnegative(),
  sha256Hex: z.string(),
  uploadedById: z.string().uuid(),
  uploadedByName: z.string(),
  uploadedAt: z.string(),
});
export type FuelLoadPhotoMeta = z.infer<typeof FuelLoadPhotoMetaSchema>;

export const FuelLoadRevisionSchema = z.object({
  id: z.string().uuid(),
  revision: z.number().int().min(1),
  action: FuelLoadRevisionActionSchema,
  actorId: z.string().uuid(),
  actorName: z.string(),
  recordedAt: z.string(),
  changedFields: z.array(z.string()),
  snapshot: z.record(z.string(), z.unknown()),
});
export type FuelLoadRevision = z.infer<typeof FuelLoadRevisionSchema>;

export const FuelSegmentRefSchema = z.object({
  id: z.string().uuid(),
  status: FuelSegmentStatusSchema,
  openedAt: z.string(),
  closedAt: z.string().nullable(),
});
export type FuelSegmentRef = z.infer<typeof FuelSegmentRefSchema>;

export const FuelLoadSummarySchema = z.object({
  id: z.string().uuid(),
  unitId: z.string().uuid(),
  unitCode: z.string(),
  unitPlate: z.string().nullable(),
  occurredAt: z.string(),
  capturedAt: z.string(),
  capturedById: z.string().uuid(),
  capturedByName: z.string(),
  liters: z.string().regex(/^\d+\.\d{2}$/),
  costMxn: z.string().regex(/^\d+\.\d{2}$/),
  isFull: z.boolean(),
  note: z.string().nullable(),
  hasPhoto: z.boolean(),
  correctedAt: z.string().nullable(),
  correctedById: z.string().uuid().nullable(),
  version: z.number().int().min(1),
  segmentId: z.string().uuid().nullable(),
  outsideSegment: z.boolean(),
});
export type FuelLoadSummary = z.infer<typeof FuelLoadSummarySchema>;

export const FuelLoadDetailSchema = z.object({
  load: FuelLoadSummarySchema,
  revisions: z.array(FuelLoadRevisionSchema),
  photo: FuelLoadPhotoMetaSchema.nullable(),
  segment: FuelSegmentRefSchema.nullable(),
});
export type FuelLoadDetail = z.infer<typeof FuelLoadDetailSchema>;

export const CreateFuelLoadRequestSchema = z
  .object({
    unitId: z.string().uuid('Selecciona la unidad.'),
    occurredAt: IsoDateTimeSchema.optional(),
    liters: FuelLitersSchema,
    costMxn: FuelCostMxnSchema,
    isFull: z.boolean({ error: 'Marca si el tanque quedó lleno o parcial.' }),
    note: FuelNoteSchema,
  })
  .strict();
export type CreateFuelLoadRequest = z.input<typeof CreateFuelLoadRequestSchema>;

export const UpdateFuelLoadRequestSchema = z
  .object({
    occurredAt: IsoDateTimeSchema.optional(),
    liters: FuelLitersSchema.optional(),
    costMxn: FuelCostMxnSchema.optional(),
    isFull: z.boolean({ error: 'Marca si el tanque quedó lleno o parcial.' }).optional(),
    note: FuelNoteSchema,
  })
  .strict();
export type UpdateFuelLoadRequest = z.input<typeof UpdateFuelLoadRequestSchema>;

const BooleanQuerySchema = z.preprocess(
  (value) => {
    if (value === true || value === 'true') return true;
    if (value === false || value === 'false') return false;
    return value;
  },
  z.boolean({ error: 'El valor debe ser true o false.' }),
);

const FuelCalendarDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener formato YYYY-MM-DD.')
  .refine(isValidCalendarDate, 'La fecha no es válida.');

export const FuelLoadListQuerySchema = z.object({
  unitId: z.string().uuid('unitId inválido.').optional(),
  isFull: BooleanQuerySchema.optional(),
  from: FuelCalendarDateSchema.optional(),
  to: FuelCalendarDateSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
  cursor: z.string().uuid('cursor inválido.').optional(),
});
export type FuelLoadListQuery = z.input<typeof FuelLoadListQuerySchema>;

export const FuelLoadListResponseSchema = z.object({
  items: z.array(FuelLoadSummarySchema),
  counts: z.object({ total: z.number().int().nonnegative() }),
  nextCursor: z.string().uuid().nullable(),
});
export type FuelLoadListResponse = z.infer<typeof FuelLoadListResponseSchema>;

export const FuelLoadIdParamsSchema = z.object({
  id: z.string().uuid('ID de carga inválido.'),
});
export type FuelLoadIdParams = z.infer<typeof FuelLoadIdParamsSchema>;
/* ------------------------------------------------------------------ *
 * Combustible: tramos, reparto y atribución (E04-S2)
 * ------------------------------------------------------------------ */

export const FUEL_SEGMENT_COMPLETENESS_VALUES = [
  'sin_calcular',
  'completo',
  'incompleto',
] as const;
export const FuelSegmentCompletenessSchema = z.enum(FUEL_SEGMENT_COMPLETENESS_VALUES);
export type FuelSegmentCompleteness = z.infer<typeof FuelSegmentCompletenessSchema>;

export const FUEL_SEGMENT_REASON_CODES = [
  'sin_viajes',
  'sin_km',
  'viaje_incompleto',
  'viaje_sin_veredicto',
  'viaje_excluido',
  'hueco_sin_estimar',
  'sin_referencia',
  'sin_consumo',
] as const;
export const FuelSegmentReasonCodeSchema = z.enum(FUEL_SEGMENT_REASON_CODES);
export type FuelSegmentReasonCode = z.infer<typeof FuelSegmentReasonCodeSchema>;

export const FUEL_TRIP_PORTIONS = [
  'completa',
  'antes_del_cierre',
  'despues_de_apertura',
  'entre_cortes',
] as const;
export const FuelTripPortionSchema = z.enum(FUEL_TRIP_PORTIONS);
export type FuelTripPortionValue = z.infer<typeof FuelTripPortionSchema>;

export const FUEL_ATTRIBUTION_KINDS = ['reparto_del_tramo'] as const;
export const FuelAttributionKindSchema = z.enum(FUEL_ATTRIBUTION_KINDS);
export type FuelAttributionKind = z.infer<typeof FuelAttributionKindSchema>;

export const FUEL_GAP_UNESTIMATED_REASONS = [
  'sin_punto_antes',
  'sin_punto_despues',
  'fuera_de_cobertura',
  'ruteo_no_disponible',
] as const;
export const FuelGapUnestimatedReasonSchema = z.enum(FUEL_GAP_UNESTIMATED_REASONS);
export type FuelGapUnestimatedReason = z.infer<typeof FuelGapUnestimatedReasonSchema>;

export const FuelSegmentLoadRoleSchema = z.enum(['apertura', 'parcial', 'cierre']);
export type FuelSegmentLoadRole = z.infer<typeof FuelSegmentLoadRoleSchema>;

const FuelDecimal2Schema = z.string().regex(/^\d+\.\d{2}$/);
const FuelDecimal4Schema = z.string().regex(/^\d+\.\d{4}$/);
const FuelShareRatioSchema = z.string().regex(/^\d+\.\d{8}$/);
const FuelSignedDecimal2Schema = z.string().regex(/^-?\d+\.\d{2}$/);

export const FuelSegmentReasonSchema = z.object({
  code: FuelSegmentReasonCodeSchema,
  tripId: z.string().uuid().nullable(),
  detail: z.string().nullable(),
});
export type FuelSegmentReason = z.infer<typeof FuelSegmentReasonSchema>;

export const FuelEstimatedGapSchema = z.object({
  fromAt: z.string(),
  toAt: z.string(),
  fromPointId: z.string().uuid(),
  fromOriginTime: z.string(),
  toPointId: z.string().uuid(),
  toOriginTime: z.string(),
  distanceM: z.number().int().nonnegative(),
  estimated: z.literal(true),
});
export type FuelEstimatedGap = z.infer<typeof FuelEstimatedGapSchema>;

export const FuelUnestimatedGapSchema = z.object({
  fromAt: z.string(),
  toAt: z.string(),
  reason: FuelGapUnestimatedReasonSchema,
  fromPointId: z.string().uuid().nullable(),
  toPointId: z.string().uuid().nullable(),
});
export type FuelUnestimatedGap = z.infer<typeof FuelUnestimatedGapSchema>;

export const FuelSegmentComparisonSchema = z.object({
  id: z.string().uuid(),
  version: z.number().int().min(1),
  evaluatedAt: z.string(),
  referenceL100km: FuelDecimal2Schema.nullable(),
  referenceKmPerL: FuelDecimal4Schema.nullable(),
  consumptionL100km: FuelDecimal4Schema.nullable(),
  consumptionKmPerL: FuelDecimal4Schema.nullable(),
  deviationPct: FuelSignedDecimal2Schema.nullable(),
  isComplete: z.boolean(),
  incompleteReasons: z.array(FuelSegmentReasonSchema),
  isCurrent: z.boolean(),
});
export type FuelSegmentComparison = z.infer<typeof FuelSegmentComparisonSchema>;

export const FuelSegmentSummarySchema = z.object({
  id: z.string().uuid(),
  unitId: z.string().uuid(),
  unitCode: z.string(),
  status: FuelSegmentStatusSchema,
  openedAt: z.string(),
  closedAt: z.string().nullable(),
  openedByLoadId: z.string().uuid(),
  closedByLoadId: z.string().uuid().nullable(),
  liters: FuelDecimal2Schema,
  costMxn: FuelDecimal2Schema,
  distanceM: z.number().int().nonnegative(),
  observedDistanceM: z.number().int().nonnegative(),
  estimatedDistanceM: z.number().int().nonnegative(),
  completeness: FuelSegmentCompletenessSchema,
  incompleteReasons: z.array(FuelSegmentReasonSchema),
  frozenAt: z.string().nullable(),
  isFrozen: z.boolean(),
  calculatedAt: z.string().nullable(),
  comparison: FuelSegmentComparisonSchema.nullable(),
});
export type FuelSegmentSummary = z.infer<typeof FuelSegmentSummarySchema>;

export const FuelSegmentLoadSchema = z.object({
  id: z.string().uuid(),
  role: FuelSegmentLoadRoleSchema,
  occurredAt: z.string(),
  capturedAt: z.string(),
  liters: FuelDecimal2Schema,
  costMxn: FuelDecimal2Schema,
  isFull: z.boolean(),
  capturedById: z.string().uuid(),
  capturedByName: z.string(),
  hasPhoto: z.boolean(),
  correctedAt: z.string().nullable(),
});
export type FuelSegmentLoad = z.infer<typeof FuelSegmentLoadSchema>;

export const FuelTripAttributionSchema = z.object({
  id: z.string().uuid(),
  segmentId: z.string().uuid(),
  tripId: z.string().uuid(),
  tripNumber: z.number().int(),
  portion: FuelTripPortionSchema,
  attributionKind: FuelAttributionKindSchema,
  distanceObservedM: z.number().int().nonnegative(),
  distanceEstimatedM: z.number().int().nonnegative(),
  distanceM: z.number().int().nonnegative(),
  estimatedGaps: z.array(FuelEstimatedGapSchema),
  unestimatedGaps: z.array(FuelUnestimatedGapSchema),
  verdict: TripVerdictSchema.nullable(),
  shareRatio: FuelShareRatioSchema,
  litersAttributed: FuelDecimal2Schema,
  costMxnAttributed: FuelDecimal2Schema,
  calculatedAt: z.string(),
});
export type FuelTripAttribution = z.infer<typeof FuelTripAttributionSchema>;

export const FuelSegmentDetailSchema = z.object({
  segment: FuelSegmentSummarySchema,
  loads: z.array(FuelSegmentLoadSchema),
  trips: z.array(FuelTripAttributionSchema),
});
export type FuelSegmentDetail = z.infer<typeof FuelSegmentDetailSchema>;

export const TripFuelAttributionItemSchema = z.object({
  segmentId: z.string().uuid(),
  segmentStatus: FuelSegmentStatusSchema,
  openedAt: z.string(),
  closedAt: z.string().nullable(),
  segmentFrozenAt: z.string().nullable(),
  portion: FuelTripPortionSchema,
  attributionKind: FuelAttributionKindSchema,
  distanceObservedM: z.number().int().nonnegative(),
  distanceEstimatedM: z.number().int().nonnegative(),
  distanceM: z.number().int().nonnegative(),
  estimatedGaps: z.array(FuelEstimatedGapSchema),
  unestimatedGaps: z.array(FuelUnestimatedGapSchema),
  verdict: TripVerdictSchema.nullable(),
  shareRatio: FuelShareRatioSchema,
  litersAttributed: FuelDecimal2Schema,
  costMxnAttributed: FuelDecimal2Schema,
});
export type TripFuelAttributionItem = z.infer<typeof TripFuelAttributionItemSchema>;

export const TripFuelAttributionSchema = z.object({
  tripId: z.string().uuid(),
  tripNumber: z.number().int(),
  items: z.array(TripFuelAttributionItemSchema),
  totals: z.object({
    liters: FuelDecimal2Schema,
    costMxn: FuelDecimal2Schema,
  }),
});
export type TripFuelAttribution = z.infer<typeof TripFuelAttributionSchema>;

export const FuelSegmentListQuerySchema = z.object({
  unitId: z.string().uuid('unitId inválido.').optional(),
  status: FuelSegmentStatusSchema.optional(),
  completeness: FuelSegmentCompletenessSchema.optional(),
  from: FuelCalendarDateSchema.optional(),
  to: FuelCalendarDateSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
  cursor: z.string().uuid('cursor inválido.').optional(),
});
export type FuelSegmentListQuery = z.input<typeof FuelSegmentListQuerySchema>;

export const FuelSegmentListResponseSchema = z.object({
  items: z.array(FuelSegmentSummarySchema),
  nextCursor: z.string().uuid().nullable(),
});
export type FuelSegmentListResponse = z.infer<typeof FuelSegmentListResponseSchema>;

export const FuelSegmentIdParamsSchema = z.object({
  id: z.string().uuid('ID de tramo inválido.'),
});
export type FuelSegmentIdParams = z.infer<typeof FuelSegmentIdParamsSchema>;

export const TripFuelAttributionParamsSchema = z.object({
  id: z.string().uuid('ID de viaje inválido.'),
});
export type TripFuelAttributionParams = z.infer<typeof TripFuelAttributionParamsSchema>;

/* ------------------------------------------------------------------ *
 * Combustible: reconciliación y huecos (E04-S3)
 * ------------------------------------------------------------------ */

export const ReconcileFuelRequestSchema = z.preprocess(
  (value) => (value === null || value === undefined ? {} : value),
  z
    .object({
      segmentIds: z
        .array(z.string().uuid('ID de tramo inválido.'))
        .min(1, 'Envía al menos un tramo.')
        .max(
          FUEL_RECONCILE_SEGMENT_IDS_MAX,
          `Envía como máximo ${FUEL_RECONCILE_SEGMENT_IDS_MAX} tramos.`,
        )
        .optional(),
      includeFreeze: z.boolean().optional(),
    })
    .strict(),
);
export type ReconcileFuelRequest = z.infer<typeof ReconcileFuelRequestSchema>;

export const ReconcileFuelResponseSchema = z.object({
  recalculated: z.number().int().nonnegative(),
  retried: z.number().int().nonnegative(),
  frozen: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
});
export type ReconcileFuelResponse = z.infer<typeof ReconcileFuelResponseSchema>;

/* ------------------------------------------------------------------ *
 * Combustible: referencia, comparación y vista global (E04-S4)
 * ------------------------------------------------------------------ */

export const FUEL_REFERENCE_MIN_L100KM = '0.01';
export const FUEL_REFERENCE_MAX_L100KM = '100.00';
export const FUEL_REFERENCE_DECIMALS = 2;

const FuelReferenceRangeMessage = 'Captura un valor entre 0.01 y 100.00 L/100 km.';
const FuelReferenceDecimalsMessage = 'Usa hasta dos decimales.';

export interface NormalizedFuelReference {
  value: string | null;
  error: string | null;
}

/**
 * Regla única de validación y normalización de la referencia en L/100 km:
 * vacío es `null` solo cuando quien captura lo permite (catálogo web); el
 * contrato HTTP exige un valor decimal en ese campo.
 */
export function normalizeFuelReferenceL100km(
  raw: string,
  options: { allowEmpty?: boolean } = {},
): NormalizedFuelReference {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return options.allowEmpty
      ? { value: null, error: null }
      : { value: null, error: FuelReferenceRangeMessage };
  }
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) {
    return { value: null, error: FuelReferenceRangeMessage };
  }
  const fraction = trimmed.split('.')[1];
  if (fraction !== undefined && fraction.length > 2) {
    return { value: null, error: FuelReferenceDecimalsMessage };
  }
  if (trimmed.startsWith('-')) {
    return { value: null, error: FuelReferenceRangeMessage };
  }
  const cents = parseFuelDecimalCents(trimmed.replace(/^\+/, ''));
  if (cents === null || cents < 1n || cents > 10_000n) {
    return { value: null, error: FuelReferenceRangeMessage };
  }
  return { value: formatFuelDecimalCents(cents), error: null };
}

/**
 * La referencia se captura y se muestra en L/100 km (`AD-52`, `E04-REQ-62`):
 * `null` = sin referencia; en entrada se admiten hasta dos decimales y la
 * salida normaliza a dos.
 */
export const FuelReferenceL100kmSchema = z
  .string({ error: FuelReferenceRangeMessage })
  .trim()
  .superRefine((value, ctx) => {
    const result = normalizeFuelReferenceL100km(value);
    if (result.error) ctx.addIssue({ code: 'custom', message: result.error });
  })
  .transform((value) => normalizeFuelReferenceL100km(value).value ?? value.replace(/^\+/, ''));

export const UpdateUnitFuelReferenceRequestSchema = z
  .object({
    fuelReferenceL100km: FuelReferenceL100kmSchema.nullable(),
  })
  .strict();
export type UpdateUnitFuelReferenceRequest = z.infer<
  typeof UpdateUnitFuelReferenceRequestSchema
>;

export const AdminUnitFuelReferenceSchema = z.object({
  unitId: z.string().uuid(),
  code: z.string(),
  plate: z.string().nullable(),
  isActive: z.boolean(),
  fuelReferenceL100km: FuelDecimal2Schema.nullable(),
  referenceKmPerL: FuelDecimal4Schema.nullable(),
  updatedAt: z.string().nullable(),
  updatedByName: z.string().nullable(),
});
export type AdminUnitFuelReference = z.infer<typeof AdminUnitFuelReferenceSchema>;

export const AdminUnitFuelReferenceListResponseSchema = z.object({
  items: z.array(AdminUnitFuelReferenceSchema),
});
export type AdminUnitFuelReferenceListResponse = z.infer<
  typeof AdminUnitFuelReferenceListResponseSchema
>;

export const FuelUnitOptionSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  plate: z.string().nullable(),
  isActive: z.boolean(),
});
export type FuelUnitOption = z.infer<typeof FuelUnitOptionSchema>;

export const FuelUnitListResponseSchema = z.object({
  items: z.array(FuelUnitOptionSchema),
});
export type FuelUnitListResponse = z.infer<typeof FuelUnitListResponseSchema>;

export const FuelOverviewQuerySchema = z.object({
  unitId: z.string().uuid('unitId inválido.').optional(),
  from: FuelCalendarDateSchema.optional(),
  to: FuelCalendarDateSchema.optional(),
});
export type FuelOverviewQuery = z.infer<typeof FuelOverviewQuerySchema>;

export const FleetContextSchema = z.object({
  averageL100km: FuelDecimal4Schema.nullable(),
  averageKmPerL: FuelDecimal4Schema.nullable(),
  totalDistanceM: z.number().int().nonnegative(),
  totalLiters: FuelDecimal2Schema,
  segmentCount: z.number().int().nonnegative(),
  incompleteSegmentCount: z.number().int().nonnegative(),
});
export type FleetContext = z.infer<typeof FleetContextSchema>;

const FleetLatestSegmentSchema = z.object({
  segmentId: z.string().uuid(),
  closedAt: z.string(),
  comparison: FuelSegmentComparisonSchema,
});

export const FleetUnitFuelSummarySchema = z.object({
  unitId: z.string().uuid(),
  code: z.string(),
  plate: z.string().nullable(),
  isActive: z.boolean(),
  referenceL100km: FuelDecimal2Schema.nullable(),
  referenceKmPerL: FuelDecimal4Schema.nullable(),
  hasReference: z.boolean(),
  closedSegmentCount: z.number().int().nonnegative(),
  completeSegmentCount: z.number().int().nonnegative(),
  incompleteSegmentCount: z.number().int().nonnegative(),
  totalDistanceM: z.number().int().nonnegative(),
  totalLiters: FuelDecimal2Schema,
  consumptionL100km: FuelDecimal4Schema.nullable(),
  consumptionKmPerL: FuelDecimal4Schema.nullable(),
  latestSegment: FleetLatestSegmentSchema.nullable(),
});
export type FleetUnitFuelSummary = z.infer<typeof FleetUnitFuelSummarySchema>;

export const FleetFuelSummarySchema = z.object({
  generatedAt: z.string(),
  filters: z.object({
    unitId: z.string().uuid().nullable(),
    from: z.string().nullable(),
    to: z.string().nullable(),
  }),
  fleet: FleetContextSchema,
  units: z.array(FleetUnitFuelSummarySchema),
  incompleteSegments: z.array(FuelSegmentSummarySchema),
});
export type FleetFuelSummary = z.infer<typeof FleetFuelSummarySchema>;
