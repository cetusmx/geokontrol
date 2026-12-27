import { z } from 'zod';
import { AnalysisOrderChannelSchema, type AnalysisDeliveryEvent } from './analysis.js';
import { IsoDateTimeSchema } from './iso-datetime.js';
import {
  OrderStatusSchema,
  TripStatusSchema,
  isValidCalendarDate,
} from './schemas.js';

/**
 * E03 — Entrega firmada: emparejamiento de teléfonos, credencial de dispositivo,
 * hoja de ruta y cola local (AD-83..AD-85, AD-93, contrato v1.1.0).
 */

export const MOBILE_DEVICE_STATUSES = ['pendiente_canje', 'vinculado', 'revocado'] as const;
export type MobileDeviceStatus = (typeof MOBILE_DEVICE_STATUSES)[number];
export const MobileDeviceStatusSchema = z.enum(MOBILE_DEVICE_STATUSES);

export const MOBILE_CREDENTIAL_REVOKE_REASONS = ['revocacion', 'revinculacion'] as const;
export type MobileCredentialRevokeReason = (typeof MOBILE_CREDENTIAL_REVOKE_REASONS)[number];

export const PAIRING_CODE_INVALIDATION_REASONS = ['reemitido', 'revocado'] as const;
export type PairingCodeInvalidationReason = (typeof PAIRING_CODE_INVALIDATION_REASONS)[number];

export const SHEET_STATES = [
  'activa',
  'cerrada_solo_lectura',
  'cancelada_solo_lectura',
] as const;
export type SheetState = (typeof SHEET_STATES)[number];
export const SheetStateSchema = z.enum(SHEET_STATES);

export const DISCARD_INSTRUCTION_STATUSES = ['pendiente', 'entregada', 'aplicada'] as const;
export type DiscardInstructionStatus = (typeof DISCARD_INSTRUCTION_STATUSES)[number];
export const DiscardInstructionStatusSchema = z.enum(DISCARD_INSTRUCTION_STATUSES);

export const DISCARD_INSTRUCTION_SCOPES = ['cantidad', 'elemento'] as const;
export type DiscardInstructionScope = (typeof DISCARD_INSTRUCTION_SCOPES)[number];
export const DiscardInstructionScopeSchema = z.enum(DISCARD_INSTRUCTION_SCOPES);

export const DISCARD_DELIVERY_VIAS = ['canje', 'route_sheet', 'sync'] as const;
export type DiscardDeliveryVia = (typeof DISCARD_DELIVERY_VIAS)[number];
export const DiscardDeliveryViaSchema = z.enum(DISCARD_DELIVERY_VIAS);

export const QUEUE_ITEM_KINDS = ['delivery_event', 'gps_point', 'close_signal'] as const;
export type QueueItemKind = (typeof QUEUE_ITEM_KINDS)[number];
export const QueueItemKindSchema = z.enum(QUEUE_ITEM_KINDS);

export const QUEUE_ITEM_STATUSES = ['pendiente', 'error'] as const;
export type QueueItemStatus = (typeof QUEUE_ITEM_STATUSES)[number];
export const QueueItemStatusSchema = z.enum(QUEUE_ITEM_STATUSES);

export const QUEUE_REPORT_MAX_ITEMS = 500;

/** Códigos de error permanente de cola (`sync.permanent_error_codes`, E03 v1.3.0). */
export const PERMANENT_QUEUE_ERROR_CODES = [
  'SYNC_ITEM_OUTSIDE_AUTHORIZED_UNIT',
  'SYNC_ITEM_ID_CONFLICT',
  'SYNC_ITEM_INVALID_PAYLOAD',
  'VALIDATION_ERROR',
  'DELIVERY_TRIP_NOT_STARTED',
  'DELIVERY_TRIP_CANCELLED',
  'DELIVERY_ORDER_NOT_IN_TRIP',
  'DELIVERY_ORDER_CANCELLED',
  'DELIVERY_EVENT_ALREADY_EXISTS',
  'DELIVERY_SIGNATURE_NOT_FOUND',
  'SIGNATURE_INVALID',
  'SIGNATURE_ID_CONFLICT',
  'TELEMETRY_QUARANTINED',
  'CLOSE_SIGNAL_TIME_IN_FUTURE',
  'PAYLOAD_TOO_LARGE',
  'DISCARD_INSTRUCTION_NOT_FOUND',
  'DISCARD_ALREADY_APPLIED',
  'DISCARD_ITEM_MISMATCH',
] as const;
export type PermanentQueueErrorCode = (typeof PERMANENT_QUEUE_ERROR_CODES)[number];
const PERMANENT_QUEUE_ERROR_CODE_SET = new Set<string>(PERMANENT_QUEUE_ERROR_CODES);

/** Errores de entorno/transitorios: reintentan con backoff y no ofrecen descarte. */
export const TRANSIENT_QUEUE_ERROR_CODES = ['RATE_LIMITED', 'APP_UPDATE_REQUIRED'] as const;

export function isPermanentQueueErrorCode(code: string | null | undefined): boolean {
  return code ? PERMANENT_QUEUE_ERROR_CODE_SET.has(code) : false;
}

export function isTransientQueueErrorCode(code: string | null | undefined): boolean {
  return code
    ? (TRANSIENT_QUEUE_ERROR_CODES as readonly string[]).includes(code)
    : false;
}

export const QUEUE_ITEM_STATES_UI = [
  'pendiente',
  'sincronizado',
  'error',
  'en_cola',
  'no_procede',
] as const;
export type QueueItemStateUi = (typeof QUEUE_ITEM_STATES_UI)[number];

export const PAIRING_CODE_PREFIX = 'GK';
export const PAIRING_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const PAIRING_CODE_TTL_SECONDS = 600;
export const PAIRING_CODE_PATTERN =
  /^GK-[23456789A-HJ-NP-Z]{4}-[23456789A-HJ-NP-Z]{4}$/;
export const PAIRING_CODE_SYMBOLS = 8;
export const PAIRING_URI_PREFIX = 'geokontrol://pair?code=';

export const MOBILE_TOKEN_PREFIX = 'gkm_';
export const MOBILE_TOKEN_BYTES = 32;
export const MOBILE_SECURE_STORE_KEYS = {
  credential: 'gk.mobileCredential',
  clientId: 'gk.mobileClientId',
} as const;
export const MOBILE_DEFAULT_ALIAS_PREFIX = 'Teléfono ';
export const MOBILE_ALIAS_MAX_LENGTH = 60;
export const MOBILE_MIN_APP_VERSION_DEFAULT = '1.0.0';
export const MOBILE_MIN_BUILD_DEFAULT = 1;
export const MOBILE_HEADER_APP_VERSION = 'x-gk-app-version';
export const MOBILE_HEADER_APP_BUILD = 'x-gk-app-build';
export const MOBILE_REDEEM_RATE_LIMIT = 10;
export const MOBILE_REDEEM_RATE_WINDOW_MS = 60_000;
export const QUEUE_STORAGE_BUDGET_BYTES = 20_971_520;
export const QUEUE_WARNING_THRESHOLD_PCT = 80;
export const QUEUE_BLOCK_THRESHOLD_PCT = 95;
export const PHONE_MAX_ACCURACY_M = 100;
export const PHONE_GPS_INTERVAL_MOVING_SECONDS = 60;
export const PHONE_GPS_INTERVAL_STOPPED_SECONDS = 300;
export const PHONE_MOVING_SPEED_THRESHOLD_KMH = 5;
export const PHONE_GPS_BACKGROUND_SERVICE =
  'Servicio de ubicación en primer plano de Android mientras el viaje publicado esté en_curso y la credencial sea válida; se detiene al cerrar/cancelar el viaje o revocar el teléfono.';

export function formatPairingCode(rawSymbols: string): string {
  const symbols = rawSymbols.toUpperCase();
  if (symbols.length !== PAIRING_CODE_SYMBOLS) {
    throw new RangeError('El código de emparejamiento requiere 8 símbolos.');
  }
  return `${PAIRING_CODE_PREFIX}-${symbols.slice(0, 4)}-${symbols.slice(4)}`;
}

export function pairingUriForCode(code: string): string {
  return `${PAIRING_URI_PREFIX}${code}`;
}

/**
 * Acepta `GK-XXXX-XXXX`, el URI `geokontrol://pair?code=...` o el código sin
 * guiones; devuelve el formato canónico en mayúsculas o null si no es válido.
 */
export function normalizePairingCode(raw: string): string | null {
  let value = raw.trim();
  if (!value) return null;
  if (/^geokontrol:\/\/pair(?:\?|$)/i.test(value)) {
    try {
      const parsed = new URL(value);
      let extracted: string | null = parsed.searchParams.get('code');
      if (!extracted) {
        for (const [key, entry] of parsed.searchParams.entries()) {
          if (key.toLowerCase() === 'code') {
            extracted = entry;
            break;
          }
        }
      }
      value = extracted ?? '';
    } catch {
      const match = /[?&]code=([^&]+)/i.exec(value);
      value = match ? decodeURIComponent(match[1]!) : '';
    }
  }
  value = value.replace(/\s+/g, '').toUpperCase();
  if (/^GK[23456789A-HJ-NP-Z]{8}$/.test(value)) {
    value = `${value.slice(0, 2)}-${value.slice(2, 6)}-${value.slice(6)}`;
  }
  return PAIRING_CODE_PATTERN.test(value) ? value : null;
}

export function defaultMobileAlias(sequence: number): string {
  return `${MOBILE_DEFAULT_ALIAS_PREFIX}${String(Math.max(1, sequence)).padStart(2, '0')}`;
}

export function isMobileVersionBelowMinimum(
  appVersion: string | null | undefined,
  appBuild: number | null | undefined,
  minVersion: string,
  minBuild: number,
): boolean {
  if (appVersion == null && appBuild == null) return false;
  if (appVersion == null || !/^\d+\.\d+\.\d+(?:[-+].*)?$/.test(appVersion)) {
    return true;
  }
  const parsed = appVersion.split(/[+-]/)[0]!.split('.').map((part) => Number(part));
  const minParsed = minVersion.split(/[+-]/)[0]!.split('.').map((part) => Number(part));
  for (let index = 0; index < 3; index += 1) {
    const current = parsed[index] ?? 0;
    const minimum = minParsed[index] ?? 0;
    if (current > minimum) return false;
    if (current < minimum) return true;
  }
  return (appBuild ?? 0) < minBuild;
}

export function isValidSemver(value: string): boolean {
  return /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(value);
}

/* ------------------------------------------------------------------ *
 * DTOs
 * ------------------------------------------------------------------ */

export const UnitRefSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  plate: z.string().nullable(),
});
export type UnitRef = z.infer<typeof UnitRefSchema>;

export const TripVerdictSummarySchema = z.object({
  verdict: z.string().nullable(),
  frozenAt: IsoDateTimeSchema.nullable(),
  evaluatedAt: IsoDateTimeSchema.nullable(),
  frozen: z.boolean(),
});
export type TripVerdictSummary = z.infer<typeof TripVerdictSummarySchema>;

export const MobileTripRefSchema = z.object({
  tripId: z.string().uuid(),
  tripNumber: z.number().int(),
  operationalDate: z.string(),
  status: TripStatusSchema,
  unit: UnitRefSchema,
});
export type MobileTripRef = z.infer<typeof MobileTripRefSchema>;

export const PairingCodeIssuedSchema = z.object({
  code: z.string().regex(PAIRING_CODE_PATTERN),
  pairingUri: z.string(),
  expiresAt: IsoDateTimeSchema,
  tripId: z.string().uuid(),
  tripNumber: z.number().int(),
});
export type PairingCodeIssued = z.infer<typeof PairingCodeIssuedSchema>;

export const PairingCodeSummarySchema = z.object({
  tripId: z.string().uuid(),
  tripNumber: z.number().int(),
  expiresAt: IsoDateTimeSchema,
  expired: z.boolean(),
});
export type PairingCodeSummary = z.infer<typeof PairingCodeSummarySchema>;

export const QueueItemReportBaseSchema = z.object({
  id: z.string().uuid('id de elemento inválido.'),
  kind: QueueItemKindSchema,
  status: QueueItemStatusSchema,
  errorCode: z.string().min(1).max(100).nullable().optional().default(null),
  errorMessage: z.string().nullable().optional().default(null),
  tripId: z.string().uuid('tripId inválido.').nullable().optional().default(null),
  unitId: z.string().uuid('unitId inválido.').nullable().optional().default(null),
  capturedAt: IsoDateTimeSchema.nullable().optional().default(null),
  replacesItemId: z
    .string()
    .uuid('replacesItemId inválido.')
    .nullable()
    .optional(),
});

export const QueueItemReportSchema = QueueItemReportBaseSchema.superRefine((value, ctx) => {
  if (value.status === 'error') {
    if (!value.errorCode) {
      ctx.addIssue({
        code: 'custom',
        path: ['errorCode'],
        message: 'Un elemento en error requiere errorCode.',
      });
    }
  } else if (value.errorCode) {
    ctx.addIssue({
      code: 'custom',
      path: ['errorCode'],
      message: 'Un elemento pendiente no debe llevar errorCode.',
    });
  }
});
export type QueueItemReport = z.infer<typeof QueueItemReportSchema>;

export const QueueReportRejectionSchema = z.object({
  itemId: z.string(),
  code: z.string(),
  message: z.string(),
});
export type QueueReportRejection = z.infer<typeof QueueReportRejectionSchema>;

export const QueueReportResultSchema = z.object({
  accepted: z.number().int().nonnegative(),
  rejected: z.array(QueueReportRejectionSchema),
});
export type QueueReportResult = z.infer<typeof QueueReportResultSchema>;

export const ReportedQueueItemSchema = QueueItemReportBaseSchema.extend({
  reportedAt: IsoDateTimeSchema,
});
export type ReportedQueueItem = z.infer<typeof ReportedQueueItemSchema>;

export const QueueSnapshotInputSchema = z
  .object({
    total: z.number().int().nonnegative(),
    pending: z.number().int().nonnegative(),
    error: z.number().int().nonnegative(),
    byType: z.object({
      deliveries: z.number().int().nonnegative(),
      points: z.number().int().nonnegative(),
      closeSignals: z.number().int().nonnegative(),
    }),
    oldestAt: IsoDateTimeSchema.nullable(),
    items: z
      .array(QueueItemReportSchema)
      .max(QUEUE_REPORT_MAX_ITEMS, `El inventario admite como máximo ${QUEUE_REPORT_MAX_ITEMS} elementos.`)
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (value.total !== value.pending + value.error) {
      ctx.addIssue({
        code: 'custom',
        path: ['total'],
        message: 'El total de la cola debe ser igual a pendientes + errores.',
      });
    }
    const byTypeTotal =
      value.byType.deliveries + value.byType.points + value.byType.closeSignals;
    if (byTypeTotal !== value.total) {
      ctx.addIssue({
        code: 'custom',
        path: ['byType'],
        message: 'La suma por tipo debe ser igual al total de la cola.',
      });
    }
  });
export type QueueSnapshotInput = z.infer<typeof QueueSnapshotInputSchema>;

export const QueueSnapshotReportSchema = z.object({
  total: z.number().int().nonnegative(),
  pending: z.number().int().nonnegative(),
  error: z.number().int().nonnegative(),
  byType: z.object({
    deliveries: z.number().int().nonnegative(),
    points: z.number().int().nonnegative(),
    closeSignals: z.number().int().nonnegative(),
  }),
  oldestAt: IsoDateTimeSchema.nullable(),
  reportedAt: IsoDateTimeSchema,
});
export type QueueSnapshotReport = z.infer<typeof QueueSnapshotReportSchema>;

export const DiscardReplacementSchema = z.object({
  id: z.string().uuid(),
  instructionId: z.string().uuid(),
  originalItemId: z.string().uuid(),
  originalItemKind: QueueItemKindSchema,
  replacementItemId: z.string().uuid(),
  replacementItemKind: QueueItemKindSchema,
  reportedAt: IsoDateTimeSchema,
});
export type DiscardReplacement = z.infer<typeof DiscardReplacementSchema>;

export const DiscardInstructionSchema = z.object({
  id: z.string().uuid(),
  scope: DiscardInstructionScopeSchema,
  quantity: z.number().int().min(1),
  knownQueueCount: z.number().int().min(1),
  itemId: z.string().uuid().nullable(),
  itemKind: QueueItemKindSchema.nullable(),
  itemErrorCode: z.string().nullable(),
  reason: z.string().nullable(),
  requestedBy: z.object({
    id: z.string().uuid(),
    fullName: z.string(),
  }),
  requestedAt: IsoDateTimeSchema,
  status: DiscardInstructionStatusSchema,
  deliveredAt: IsoDateTimeSchema.nullable(),
  deliveredVia: DiscardDeliveryViaSchema.nullable(),
  appliedAt: IsoDateTimeSchema.nullable(),
  appliedVia: z.literal('sync').nullable(),
  appliedCount: z.number().int().min(0).nullable(),
  appliedRemainingCount: z.number().int().min(0).nullable(),
  ackItemId: z.string().uuid().nullable(),
  ackItemKind: QueueItemKindSchema.nullable(),
  replacement: DiscardReplacementSchema.nullable(),
});
export type DiscardInstruction = z.infer<typeof DiscardInstructionSchema>;

export const DeliveredDiscardInstructionSchema = z.object({
  id: z.string().uuid(),
  scope: DiscardInstructionScopeSchema,
  quantity: z.number().int().min(1),
  itemId: z.string().uuid().nullable(),
  itemKind: QueueItemKindSchema.nullable(),
  itemErrorCode: z.string().nullable(),
  reason: z.string().nullable(),
  requestedBy: z.object({
    id: z.string().uuid(),
    fullName: z.string(),
  }),
  requestedAt: IsoDateTimeSchema,
});
export type DeliveredDiscardInstruction = z.infer<typeof DeliveredDiscardInstructionSchema>;

export const MobileDeviceSummarySchema = z.object({
  id: z.string().uuid(),
  alias: z.string(),
  status: MobileDeviceStatusSchema,
  appVersion: z.string().nullable(),
  appBuild: z.number().int().nullable(),
  updateRequired: z.boolean(),
  deviceModel: z.string().nullable(),
  osVersion: z.string().nullable(),
  publishedTrip: MobileTripRefSchema.nullable(),
  activeCode: PairingCodeSummarySchema.nullable(),
  credentialIssuedAt: IsoDateTimeSchema.nullable(),
  lastContactAt: IsoDateTimeSchema.nullable(),
  lastSyncAt: IsoDateTimeSchema.nullable(),
  lastQueue: QueueSnapshotReportSchema.nullable(),
  lastRevokedAt: IsoDateTimeSchema.nullable(),
  lastRevokedBy: z
    .object({
      id: z.string().uuid(),
      fullName: z.string(),
    })
    .nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type MobileDeviceSummary = z.infer<typeof MobileDeviceSummarySchema>;

export const MobileDeviceDetailSchema = MobileDeviceSummarySchema.extend({
  queueItems: z.array(ReportedQueueItemSchema),
  discardInstructions: z.array(DiscardInstructionSchema),
});
export type MobileDeviceDetail = z.infer<typeof MobileDeviceDetailSchema>;

export const MobileDeviceListResponseSchema = z.object({
  items: z.array(MobileDeviceSummarySchema),
  counts: z.object({
    total: z.number().int().nonnegative(),
    vinculado: z.number().int().nonnegative(),
    pendiente_canje: z.number().int().nonnegative(),
    revocado: z.number().int().nonnegative(),
  }),
  serverTime: IsoDateTimeSchema,
});
export type MobileDeviceListResponse = z.infer<typeof MobileDeviceListResponseSchema>;

export const MobileSelfSchema = z.object({
  deviceId: z.string().uuid(),
  alias: z.string(),
  status: MobileDeviceStatusSchema,
  publishedTrip: MobileTripRefSchema.nullable(),
  appVersion: z.string().nullable(),
  appBuild: z.number().int().nullable(),
});
export type MobileSelf = z.infer<typeof MobileSelfSchema>;

export const RedeemPairingRequestSchema = z.object({
  code: z.string().trim().min(1, 'Ingresa el código de emparejamiento.').max(200),
  clientId: z.string().uuid('clientId inválido.'),
  deviceModel: z.string().trim().max(120).nullable().optional(),
  osVersion: z.string().trim().max(120).nullable().optional(),
});
export type RedeemPairingRequest = z.infer<typeof RedeemPairingRequestSchema>;

export const MobileStopOrderSchema = z.object({
  id: z.string().uuid(),
  erpFolio: z.string(),
  customerNameSnapshot: z.string(),
  deliveryAddressSnapshot: z.string(),
  deliveryReferencesSnapshot: z.string().nullable(),
  contactPhone: z.string(),
  deliveryWindowText: z.string(),
  status: OrderStatusSchema,
});
export type MobileStopOrder = z.infer<typeof MobileStopOrderSchema>;

export const MobileStopSchema = z.object({
  id: z.string().uuid(),
  sequence: z.number().int().min(1),
  stopType: z.enum(['entrega', 'gasolinera', 'comida', 'almacen']),
  label: z.string().nullable(),
  orders: z.array(MobileStopOrderSchema),
});
export type MobileStop = z.infer<typeof MobileStopSchema>;

export const MobileRouteSheetSchema = z.object({
  sheetState: SheetStateSchema,
  trip: z.object({
    id: z.string().uuid(),
    tripNumber: z.number().int(),
    operationalDate: z.string(),
    status: TripStatusSchema,
    unit: UnitRefSchema,
    operator: z.object({
      id: z.string().uuid(),
      fullName: z.string(),
    }),
    assistants: z.array(
      z.object({
        assistantId: z.string().uuid(),
        fullName: z.string(),
        position: z.number().int(),
      }),
    ),
    startedAt: IsoDateTimeSchema.nullable(),
    closedAt: IsoDateTimeSchema.nullable(),
  }),
  canCaptureDeliveries: z.boolean(),
  canCaptureGps: z.boolean(),
  canSignalClose: z.boolean(),
  stops: z.array(MobileStopSchema),
});
export type MobileRouteSheet = z.infer<typeof MobileRouteSheetSchema>;

export const RouteSheetResponseSchema = z.object({
  routeSheet: MobileRouteSheetSchema,
  sheetRevision: z.string(),
  serverTime: IsoDateTimeSchema,
  pendingDiscardInstructions: z.array(DeliveredDiscardInstructionSchema),
});
export type RouteSheetResponse = z.infer<typeof RouteSheetResponseSchema>;

export const RedeemPairingResponseSchema = z.object({
  credential: z.string(),
  device: MobileSelfSchema,
  routeSheet: MobileRouteSheetSchema,
  sheetRevision: z.string(),
  serverTime: IsoDateTimeSchema,
  discardInstructions: z.array(DeliveredDiscardInstructionSchema),
});
export type RedeemPairingResponse = z.infer<typeof RedeemPairingResponseSchema>;

export const TripStateSchema = z.object({
  tripId: z.string().uuid(),
  tripNumber: z.number().int(),
  status: TripStatusSchema,
  sheetState: SheetStateSchema,
  unitId: z.string().uuid(),
  unitCode: z.string(),
  operator: z.object({
    id: z.string().uuid(),
    fullName: z.string(),
  }),
  canCaptureDeliveries: z.boolean(),
  canCaptureGps: z.boolean(),
  canSignalClose: z.boolean(),
  sheetRevision: z.string(),
});
export type TripState = z.infer<typeof TripStateSchema>;

export const QueueStatusRequestSchema = z.object({
  queue: QueueSnapshotInputSchema,
});
export type QueueStatusRequest = z.infer<typeof QueueStatusRequestSchema>;

export const QueueStatusResponseSchema = z.object({
  serverTime: IsoDateTimeSchema,
  tripState: TripStateSchema.nullable(),
  sheetRevision: z.string().nullable(),
  queueReport: QueueReportResultSchema,
});
export type QueueStatusResponse = z.infer<typeof QueueStatusResponseSchema>;

/* ------------------------------------------------------------------ *
 * Requests de administración web
 * ------------------------------------------------------------------ */

export const MobileAliasSchema = z
  .string()
  .trim()
  .min(1, 'Ingresa el alias operativo del teléfono.')
  .max(MOBILE_ALIAS_MAX_LENGTH, `El alias no puede exceder ${MOBILE_ALIAS_MAX_LENGTH} caracteres.`);

export const CreateMobileDeviceRequestSchema = z.object({
  alias: MobileAliasSchema.optional(),
  tripId: z.string().uuid('tripId inválido.'),
});
export type CreateMobileDeviceRequest = z.infer<typeof CreateMobileDeviceRequestSchema>;

export const UpdateMobileDeviceRequestSchema = z.object({
  alias: MobileAliasSchema,
});
export type UpdateMobileDeviceRequest = z.infer<typeof UpdateMobileDeviceRequestSchema>;

export const CreatePairingCodeRequestSchema = z
  .object({
    tripId: z.string().uuid('tripId inválido.').optional(),
  })
  .strict();
export type CreatePairingCodeRequest = z.infer<typeof CreatePairingCodeRequestSchema>;

export const DiscardQuantityInstructionRequestSchema = z
  .object({
    quantity: z
      .number({ error: 'La cantidad debe ser un número entero mayor o igual a 1.' })
      .int('La cantidad debe ser un número entero.')
      .min(1, 'La cantidad debe ser al menos 1.'),
  })
  .strict();

export const DiscardElementInstructionRequestSchema = z
  .object({
    itemId: z.string().uuid('itemId inválido.'),
    itemKind: QueueItemKindSchema,
    itemErrorCode: z
      .string()
      .trim()
      .min(1, 'El código de error debe tener al menos 1 carácter.')
      .max(100, 'El código de error no puede exceder 100 caracteres.')
      .optional(),
    reason: z
      .string()
      .trim()
      .min(1, 'El motivo es obligatorio.')
      .max(500, 'El motivo no puede exceder 500 caracteres.'),
  })
  .strict();

export const DiscardInstructionRequestSchema = z.union([
  DiscardQuantityInstructionRequestSchema,
  DiscardElementInstructionRequestSchema,
]);
export type DiscardInstructionRequest = z.infer<typeof DiscardInstructionRequestSchema>;
export type DiscardElementInstructionRequest = z.infer<
  typeof DiscardElementInstructionRequestSchema
>;

export const MobileDeviceListQuerySchema = z.object({
  status: MobileDeviceStatusSchema.optional(),
  search: z.string().trim().max(120).optional(),
});
export type MobileDeviceListQuery = z.infer<typeof MobileDeviceListQuerySchema>;

export const MobileDeviceIdParamsSchema = z.object({
  id: z.string().uuid('ID de teléfono inválido.'),
});

export const CreateMobileDeviceResponseSchema = z.object({
  device: MobileDeviceDetailSchema,
  pairingCode: PairingCodeIssuedSchema,
});
export type CreateMobileDeviceResponse = z.infer<typeof CreateMobileDeviceResponseSchema>;

/* ------------------------------------------------------------------ *
 * E03-S2 — Firma en campo, nota de faltantes y evento por pedido
 * ------------------------------------------------------------------ */

export const DELIVERY_CHANNELS = ['campo', 'mostrador'] as const;
export type DeliveryChannel = (typeof DELIVERY_CHANNELS)[number];
export const DeliveryChannelSchema = z.enum(DELIVERY_CHANNELS);

export const DELIVERY_EVIDENCE_TYPES = ['firma', 'foto_documento'] as const;
export type DeliveryEvidenceType = (typeof DELIVERY_EVIDENCE_TYPES)[number];
export const DeliveryEvidenceTypeSchema = z.enum(DELIVERY_EVIDENCE_TYPES);

export const SIGNATURE_VIEWBOX_MIN = 100;
export const SIGNATURE_VIEWBOX_MAX = 10_000;
export const SIGNATURE_MAX_STROKES = 8;
export const SIGNATURE_MAX_POINTS = 2000;
export const SIGNATURE_MIN_POINTS = 2;
export const SIGNATURE_MAX_BYTES = 65_536;
export const RECIPIENT_NAME_MAX = 120;
export const RECIPIENT_ROLE_MAX = 80;
export const RECIPIENT_NOTE_MAX = 300;
export const MISSING_ITEMS_NOTE_MAX = 500;
export const DELIVERY_PHOTO_MAX_BYTES = 10_485_760;
export const DELIVERY_PHOTO_MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const COUNTER_PHOTO_PENDING_TTL_SECONDS = 86_400;
export const COUNTER_PHOTO_PURGE_BATCH_LIMIT = 100;
export const COUNTER_PHOTO_MAX_DIMENSION_PX = 12_000;
export const COUNTER_PHOTO_MAX_PIXELS = 100_000_000;
export const COUNTER_ELIGIBLE_DEFAULT_WINDOW_DAYS = 7;
export const COUNTER_ELIGIBLE_MAX_WINDOW_DAYS = 31;
export const COUNTER_ELIGIBLE_DEFAULT_LIMIT = 50;
export const COUNTER_ELIGIBLE_MAX_LIMIT = 200;
export const COUNTER_PHOTO_UPLOAD_TIMEOUT_MS = 60_000;
export const COUNTER_CAPTURE_TIMEOUT_MS = 30_000;
export const COUNTER_OBSERVATION_MAX = 500;
export const SYNC_MAX_EVENTS = 25;
export const SYNC_MAX_SIGNATURES = 10;
export const SYNC_MAX_POINTS = 300;
export const SYNC_MAX_CLOSE_SIGNALS = 5;
export const SYNC_MAX_DISCARD_ACKS = 25;
export const SYNC_BODY_MAX_BYTES = 2_097_152;
export const CLOSE_SIGNAL_WINDOW_BEFORE_MINUTES = 5;
export const CLOSE_SIGNAL_WINDOW_AFTER_MINUTES = 2;
export const CLOSE_SIGNAL_PREFERENCE_NEIGHBOR_SECONDS = 90;
export const CLOSE_SIGNAL_FUTURE_TOLERANCE_SECONDS = 300;
export const SYNC_BATCH_LIMITS = {
  events: SYNC_MAX_EVENTS,
  signatures: SYNC_MAX_SIGNATURES,
  points: SYNC_MAX_POINTS,
  closeSignals: SYNC_MAX_CLOSE_SIGNALS,
  discardAcks: SYNC_MAX_DISCARD_ACKS,
} as const;

export const UUID_V7_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuidV7(value: string): boolean {
  return UUID_V7_PATTERN.test(value);
}

export const UuidV7Schema = z
  .string()
  .regex(UUID_V7_PATTERN, 'El identificador debe ser un UUIDv7 válido.');

const OptionalTrimmedTextSchema = (max: number, label: string) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((value) => {
      if (value === null || value === undefined) return null;
      const trimmed = value.trim();
      return trimmed.length === 0 ? null : trimmed;
    })
    .refine((value) => value === null || value.length <= max, {
      message: `${label} no puede exceder ${max} caracteres.`,
    });

const SignaturePointSchema = z.tuple([
  z.number().finite(),
  z.number().finite(),
]);

export const SignatureInputSchema = z
  .object({
    id: UuidV7Schema,
    capturedAt: IsoDateTimeSchema,
    viewBoxWidth: z.number().int().min(SIGNATURE_VIEWBOX_MIN).max(SIGNATURE_VIEWBOX_MAX),
    viewBoxHeight: z.number().int().min(SIGNATURE_VIEWBOX_MIN).max(SIGNATURE_VIEWBOX_MAX),
    strokes: z
      .array(z.array(SignaturePointSchema))
      .min(1, 'La firma requiere al menos un trazo.')
      .max(SIGNATURE_MAX_STROKES, `La firma admite como máximo ${SIGNATURE_MAX_STROKES} trazos.`),
  })
  .superRefine((value, ctx) => {
    let points = 0;
    let hasMovement = false;
    for (let strokeIndex = 0; strokeIndex < value.strokes.length; strokeIndex += 1) {
      const stroke = value.strokes[strokeIndex]!;
      if (stroke.length === 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['strokes', strokeIndex],
          message: 'Cada trazo debe tener al menos un punto.',
        });
      }
      for (let pointIndex = 0; pointIndex < stroke.length; pointIndex += 1) {
        const point = stroke[pointIndex]!;
        points += 1;
        if (
          point[0] < 0 ||
          point[0] > value.viewBoxWidth ||
          point[1] < 0 ||
          point[1] > value.viewBoxHeight
        ) {
          ctx.addIssue({
            code: 'custom',
            path: ['strokes', strokeIndex, pointIndex],
            message: 'Las coordenadas de la firma deben estar dentro del viewBox.',
          });
        }
        if (pointIndex > 0) {
          const previous = stroke[pointIndex - 1]!;
          if (previous[0] !== point[0] || previous[1] !== point[1]) {
            hasMovement = true;
          }
        }
      }
    }
    if (points < SIGNATURE_MIN_POINTS) {
      ctx.addIssue({
        code: 'custom',
        path: ['strokes'],
        message: `La firma requiere al menos ${SIGNATURE_MIN_POINTS} puntos.`,
      });
    }
    if (points > SIGNATURE_MAX_POINTS) {
      ctx.addIssue({
        code: 'custom',
        path: ['strokes'],
        message: `La firma admite como máximo ${SIGNATURE_MAX_POINTS} puntos.`,
      });
    }
    if (points >= SIGNATURE_MIN_POINTS && !hasMovement) {
      ctx.addIssue({
        code: 'custom',
        path: ['strokes'],
        message: 'La firma requiere un trazo con movimiento visible.',
      });
    }
  });
export type SignatureInput = z.infer<typeof SignatureInputSchema>;

export const FieldDeliveryEventInputSchema = z.object({
  id: UuidV7Schema,
  tripId: z.string().uuid('tripId inválido.'),
  orderId: z.string().uuid('orderId inválido.'),
  signatureId: UuidV7Schema,
  occurredAt: IsoDateTimeSchema,
  recipientName: z
    .string()
    .transform((value) => value.trim())
    .refine((value) => value.length >= 1, 'El nombre de quien recibe es obligatorio.')
    .refine(
      (value) => value.length <= RECIPIENT_NAME_MAX,
      `El nombre de quien recibe no puede exceder ${RECIPIENT_NAME_MAX} caracteres.`,
    ),
  recipientRole: OptionalTrimmedTextSchema(RECIPIENT_ROLE_MAX, 'El rol o parentesco'),
  recipientNote: OptionalTrimmedTextSchema(RECIPIENT_NOTE_MAX, 'La nota de recepción'),
  missingItemsNote: OptionalTrimmedTextSchema(
    MISSING_ITEMS_NOTE_MAX,
    'La nota de faltantes',
  ),
});
export type FieldDeliveryEventInput = z.infer<typeof FieldDeliveryEventInputSchema>;

export const EventSyncResultSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(['sincronizado', 'error']),
  duplicate: z.boolean(),
  code: z.string().optional(),
  message: z.string().optional(),
});
export type EventSyncResult = z.infer<typeof EventSyncResultSchema>;

export const PhonePointInputSchema = z.object({
  id: UuidV7Schema,
  tripId: z.string().uuid('tripId inválido.'),
  capturedAt: IsoDateTimeSchema,
  lat: z.number().finite().min(-90, 'lat fuera de rango.').max(90, 'lat fuera de rango.'),
  lng: z
    .number()
    .finite()
    .min(-180, 'lng fuera de rango.')
    .max(180, 'lng fuera de rango.'),
  accuracyM: z.number().int().min(0, 'accuracyM inválido.').nullable(),
  speedKmh: z.number().finite().min(0, 'speedKmh inválido.').nullable(),
  headingDeg: z
    .number()
    .int('headingDeg inválido.')
    .min(0, 'headingDeg inválido.')
    .max(359, 'headingDeg inválido.')
    .nullable(),
  hasFix: z.boolean(),
});
export type PhonePointInput = z.infer<typeof PhonePointInputSchema>;

export const PointSyncResultSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(['sincronizado', 'error']),
  duplicate: z.boolean(),
  pointId: z.string().uuid().nullable(),
  code: z.string().optional(),
  message: z.string().optional(),
});
export type PointSyncResult = z.infer<typeof PointSyncResultSchema>;

export const DiscardAckInputSchema = z.object({
  instructionId: z.string().uuid('instructionId inválido.'),
  itemId: z
    .string()
    .uuid('itemId inválido.')
    .nullable()
    .optional()
    .transform((value) => (value ? value.toLowerCase() : null)),
  itemKind: QueueItemKindSchema.nullable()
    .optional()
    .transform((value) => value ?? null),
  appliedCount: z.number().int().nonnegative(),
  remainingCount: z.number().int().nonnegative(),
  appliedAt: IsoDateTimeSchema,
});
export type DiscardAckInput = z.infer<typeof DiscardAckInputSchema>;

export const CLOSE_SIGNAL_OUTCOMES = ['aceptada', 'no_procede'] as const;
export type CloseSignalOutcome = (typeof CLOSE_SIGNAL_OUTCOMES)[number];
export const CloseSignalOutcomeSchema = z.enum(CLOSE_SIGNAL_OUTCOMES);

export const CLOSE_SIGNAL_REASONS = [
  'corralon_probado_antes_de_compuerta',
  'trip_no_en_curso',
  'trip_no_publicado',
  'sin_prueba_corralon',
  'en_o_despues_de_compuerta',
] as const;
export type CloseSignalReason = (typeof CLOSE_SIGNAL_REASONS)[number];
export const CloseSignalReasonSchema = z.enum(CLOSE_SIGNAL_REASONS);

export const CloseSignalInputSchema = z.object({
  id: UuidV7Schema,
  tripId: z.string().uuid('tripId inválido.'),
  capturedAt: IsoDateTimeSchema,
});
export type CloseSignalInput = z.infer<typeof CloseSignalInputSchema>;

export const CloseSignalSyncResultSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(['aceptada', 'no_procede', 'error']),
  duplicate: z.boolean(),
  reasonCode: CloseSignalReasonSchema.nullable(),
  message: z.string(),
  alertId: z.string().uuid().nullable(),
  alertOpened: z.boolean().nullable(),
  capturedAt: IsoDateTimeSchema.nullable(),
  deviceCapturedAt: IsoDateTimeSchema.nullable(),
  clockOffsetMs: z.number().int().nullable(),
  code: z.string().optional(),
});
export type CloseSignalSyncResult = z.infer<typeof CloseSignalSyncResultSchema>;

export const DiscardAckResultSchema = z.object({
  instructionId: z.string().uuid(),
  itemId: z.string().uuid().nullable(),
  itemKind: QueueItemKindSchema.nullable(),
  applied: z.boolean(),
  duplicate: z.boolean(),
  appliedCount: z.number().int().nullable(),
  remainingCount: z.number().int().nullable(),
  code: z.string().optional(),
  message: z.string().optional(),
});
export type DiscardAckResult = z.infer<typeof DiscardAckResultSchema>;

export const SignatureEvidenceRefSchema = z.object({
  type: z.literal('firma'),
  signatureId: z.string().uuid(),
  capturedAt: IsoDateTimeSchema,
  deviceCapturedAt: IsoDateTimeSchema,
  clockOffsetMs: z.number().int(),
  imageUrl: z.string(),
  viewBoxWidth: z.number().int(),
  viewBoxHeight: z.number().int(),
  pointCount: z.number().int(),
});
export type SignatureEvidenceRef = z.infer<typeof SignatureEvidenceRefSchema>;

export const PhotoEvidenceRefSchema = z.object({
  type: z.literal('foto_documento'),
  photoId: z.string().uuid(),
  imageUrl: z.string(),
  mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  byteSize: z.number().int(),
  sha256Hex: z.string(),
});
export type PhotoEvidenceRef = z.infer<typeof PhotoEvidenceRefSchema>;

export const DeliveryEventEvidenceSchema = z.object({
  id: z.string().uuid(),
  orderId: z.string().uuid(),
  tripId: z.string().uuid(),
  tripStopId: z.string().uuid(),
  occurredAt: IsoDateTimeSchema,
  deviceOccurredAt: IsoDateTimeSchema.nullable(),
  clockOffsetMs: z.number().int().nullable(),
  receivedAt: IsoDateTimeSchema,
  channel: DeliveryChannelSchema,
  evidenceType: DeliveryEvidenceTypeSchema,
  recipientName: z.string().nullable(),
  recipientRole: z.string().nullable(),
  recipientNote: z.string().nullable(),
  missingItemsNote: z.string().nullable(),
  counterObservation: z.string().nullable(),
  operator: z.object({
    id: z.string().uuid(),
    fullName: z.string(),
  }),
  recordedByUser: z
    .object({
      id: z.string().uuid(),
      username: z.string(),
      fullName: z.string(),
      role: z.string(),
    })
    .nullable(),
  recordedByMobileDevice: z
    .object({
      id: z.string().uuid(),
      alias: z.string(),
    })
    .nullable(),
  evidence: z.union([SignatureEvidenceRefSchema, PhotoEvidenceRefSchema]),
});
export type DeliveryEventEvidence = z.infer<typeof DeliveryEventEvidenceSchema>;

export const DeliveryEventForAnalysisSchema = z.object({
  orderId: z.string().uuid(),
  eventId: z.string().uuid(),
  occurredAt: IsoDateTimeSchema,
  channel: AnalysisOrderChannelSchema,
  evidenceType: DeliveryEvidenceTypeSchema,
  evidenceReference: z.string(),
  receivedAt: IsoDateTimeSchema,
});
export type DeliveryEventForAnalysis = z.infer<typeof DeliveryEventForAnalysisSchema>;

/**
 * Mapeo opcional de E03 hacia `AnalysisDeliveryEvent` de E08. No cambia la
 * forma de E08: `evidence` es el tipo de evidencia y la ausencia es `null`.
 */
export function toAnalysisDeliveryEvent(
  event: DeliveryEventForAnalysis | null | undefined,
): AnalysisDeliveryEvent | null {
  if (!event) return null;
  return {
    occurredAt: event.occurredAt,
    channel: event.channel,
    evidence: event.evidenceType,
  };
}

export function evidenceReferenceForEvent(
  event: Pick<DeliveryEventForAnalysis, 'evidenceType'> & {
    signatureId?: string | null;
    photoId?: string | null;
  },
): string {
  if (event.evidenceType === 'firma') {
    return `firma:${event.signatureId ?? ''}`;
  }
  return `foto:${event.photoId ?? ''}`;
}

/**
 * Sincronización de E03: eventos, firmas, puntos, señales de cierre sugerido
 * (E03-S5) y acuses de descarte.
 */
export const SyncRequestSchema = z.object({
  deviceNow: IsoDateTimeSchema,
  queue: QueueSnapshotInputSchema,
  signatures: z.array(SignatureInputSchema).max(SYNC_MAX_SIGNATURES).default([]),
  events: z.array(FieldDeliveryEventInputSchema).max(SYNC_MAX_EVENTS).default([]),
  points: z.array(PhonePointInputSchema).max(SYNC_MAX_POINTS).default([]),
  closeSignals: z.array(CloseSignalInputSchema).max(SYNC_MAX_CLOSE_SIGNALS).default([]),
  discardAcks: z.array(DiscardAckInputSchema).max(SYNC_MAX_DISCARD_ACKS).default([]),
});
export type SyncRequest = z.infer<typeof SyncRequestSchema>;

/** Envelope para validar ítem por ítem en el endpoint de S2. */
export const SyncRequestEnvelopeSchema = z.object({
  deviceNow: IsoDateTimeSchema,
  queue: QueueSnapshotInputSchema,
  signatures: z.array(z.unknown()).max(SYNC_MAX_SIGNATURES).default([]),
  events: z.array(z.unknown()).max(SYNC_MAX_EVENTS).default([]),
  points: z.array(z.unknown()).max(SYNC_MAX_POINTS).default([]),
  closeSignals: z.array(z.unknown()).max(SYNC_MAX_CLOSE_SIGNALS).default([]),
  discardAcks: z.array(z.unknown()).max(SYNC_MAX_DISCARD_ACKS).default([]),
});
export type SyncRequestEnvelope = z.infer<typeof SyncRequestEnvelopeSchema>;

export const SyncResponseSchema = z.object({
  serverTime: IsoDateTimeSchema,
  clockOffsetMs: z.number().int(),
  tripState: TripStateSchema.nullable(),
  sheetRevision: z.string().nullable(),
  queueReport: QueueReportResultSchema,
  pendingDiscardInstructions: z.array(DeliveredDiscardInstructionSchema),
  results: z.object({
    events: z.array(EventSyncResultSchema),
    points: z.array(PointSyncResultSchema),
    closeSignals: z.array(CloseSignalSyncResultSchema),
    discardAcks: z.array(DiscardAckResultSchema),
  }),
});
export type SyncResponse = z.infer<typeof SyncResponseSchema>;

/* ------------------------------------------------------------------ *
 * Evidencia de entrega (lectura web de campo en S2 / contrato S4)
 * ------------------------------------------------------------------ */

export const CrewCorrectionEntrySchema = z.object({
  id: z.string().uuid(),
  correctedAt: IsoDateTimeSchema,
  author: z.object({ id: z.string().uuid(), fullName: z.string() }),
  previous: z.object({
    operatorId: z.string().uuid(),
    operatorFullName: z.string(),
    assistantIds: z.array(z.string().uuid()),
    assistantNames: z.array(z.string()),
  }),
  next: z.object({
    operatorId: z.string().uuid(),
    operatorFullName: z.string(),
    assistantIds: z.array(z.string().uuid()),
    assistantNames: z.array(z.string()),
  }),
  reason: z.string().nullable(),
});
export type CrewCorrectionEntry = z.infer<typeof CrewCorrectionEntrySchema>;

export const EvidenceOrderSchema = z.object({
  orderId: z.string().uuid(),
  erpFolio: z.string(),
  orderStatus: OrderStatusSchema,
  event: DeliveryEventEvidenceSchema.nullable(),
});
export type EvidenceOrder = z.infer<typeof EvidenceOrderSchema>;

export const EvidenceStopSchema = z.object({
  tripStopId: z.string().uuid(),
  sequence: z.number().int(),
  label: z.string().nullable(),
  orders: z.array(EvidenceOrderSchema),
});
export type EvidenceStop = z.infer<typeof EvidenceStopSchema>;

export const EvidenceTripSummarySchema = z.object({
  tripId: z.string().uuid(),
  tripNumber: z.number().int(),
  operationalDate: z.string(),
  status: TripStatusSchema,
  unit: UnitRefSchema,
  plannedDepartureAt: IsoDateTimeSchema,
  plannedReturnAt: IsoDateTimeSchema.nullable(),
  startedAt: IsoDateTimeSchema.nullable(),
  closedAt: IsoDateTimeSchema.nullable(),
  verdict: TripVerdictSummarySchema.nullable(),
  deliveryStopCount: z.number().int().nonnegative(),
  deliveryOrderCount: z.number().int().nonnegative(),
  ordersWithEvidenceCount: z.number().int().nonnegative(),
  channels: z.array(DeliveryChannelSchema),
});
export type EvidenceTripSummary = z.infer<typeof EvidenceTripSummarySchema>;

export const EvidenceTripListResponseSchema = z.object({
  items: z.array(EvidenceTripSummarySchema),
  counts: z.object({ total: z.number().int().nonnegative() }),
  nextCursor: z.string().uuid().nullable(),
  serverTime: IsoDateTimeSchema,
});
export type EvidenceTripListResponse = z.infer<typeof EvidenceTripListResponseSchema>;

export const EvidenceTripDetailSchema = z.object({
  trip: EvidenceTripSummarySchema,
  verdict: TripVerdictSummarySchema.nullable(),
  crew: z.object({
    unit: UnitRefSchema,
    operator: z.object({
      id: z.string().uuid(),
      fullName: z.string(),
      isActive: z.boolean(),
    }),
    assistants: z.array(
      z.object({
        assistantId: z.string().uuid(),
        fullName: z.string(),
        position: z.number().int(),
        isActive: z.boolean(),
      }),
    ),
  }),
  crewHistory: z.array(CrewCorrectionEntrySchema),
  eligibility: z.object({
    canCaptureCounter: z.boolean(),
    counterBlockReason: z.enum(['asignado', 'cancelado', 'veredicto_congelado']).nullable(),
    canCorrectCrew: z.boolean(),
    crewBlockReason: z.enum(['asignado', 'en_curso', 'cancelado', 'veredicto_congelado']).nullable(),
  }),
  stops: z.array(EvidenceStopSchema),
});
export type EvidenceTripDetail = z.infer<typeof EvidenceTripDetailSchema>;

export const EvidenceTripListQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Indica una fecha válida.')
    .refine(isValidCalendarDate, 'Indica una fecha válida.')
    .optional(),
  unitId: z.string().uuid('unitId inválido.').optional(),
  channel: DeliveryChannelSchema.optional(),
  status: TripStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
  cursor: z.string().uuid('cursor inválido.').optional(),
});
export type EvidenceTripListQuery = z.infer<typeof EvidenceTripListQuerySchema>;

export const DeliverySignatureParamsSchema = z.object({
  signatureId: z.string().uuid('ID de firma inválido.'),
});

export const DeliveryPhotoParamsSchema = z.object({
  photoId: z.string().uuid('ID de foto inválido.'),
});

/* ------------------------------------------------------------------ *
 * E03-S4 — Mostrador UJ-1a y consulta de evidencia
 * ------------------------------------------------------------------ */

export const DeliveryPhotoMediaTypeSchema = z.enum(DELIVERY_PHOTO_MEDIA_TYPES);
export type DeliveryPhotoMediaType = z.infer<typeof DeliveryPhotoMediaTypeSchema>;

export const DELIVERY_PHOTO_STATUSES = ['pendiente', 'referenciada', 'expirada'] as const;
export type DeliveryPhotoStatus = (typeof DELIVERY_PHOTO_STATUSES)[number];
export const DeliveryPhotoStatusSchema = z.enum(DELIVERY_PHOTO_STATUSES);

export const DeliveryPhotoMetaSchema = z.object({
  id: z.string().uuid(),
  mediaType: DeliveryPhotoMediaTypeSchema,
  byteSize: z.number().int().positive(),
  sha256Hex: z.string().regex(/^[0-9a-f]{64}$/),
  status: DeliveryPhotoStatusSchema,
  expiresAt: IsoDateTimeSchema,
  referencedAt: IsoDateTimeSchema.nullable(),
  uploadedBy: z.object({
    id: z.string().uuid(),
    fullName: z.string(),
  }),
  uploadedAt: IsoDateTimeSchema,
  imageUrl: z.string(),
});
export type DeliveryPhotoMeta = z.infer<typeof DeliveryPhotoMetaSchema>;

export const CounterPhotoUploadResponseSchema = DeliveryPhotoMetaSchema.extend({
  reused: z.boolean(),
});
export type CounterPhotoUploadResponse = z.infer<typeof CounterPhotoUploadResponseSchema>;

export const CounterEligibleOrderSchema = z.object({
  orderId: z.string().uuid(),
  erpFolio: z.string(),
  customerName: z.string(),
  orderStatus: OrderStatusSchema,
  tripStopId: z.string().uuid(),
  stopSequence: z.number().int().min(1),
  stopLabel: z.string().nullable(),
  hasEvent: z.boolean(),
  eligible: z.boolean(),
  reason: z.enum(['cancelado', 'ya_tiene_evento']).nullable(),
});
export type CounterEligibleOrder = z.infer<typeof CounterEligibleOrderSchema>;

export const CounterEligibleTripSchema = z.object({
  trip: EvidenceTripSummarySchema,
  orders: z.array(CounterEligibleOrderSchema),
});
export type CounterEligibleTrip = z.infer<typeof CounterEligibleTripSchema>;

export const CounterEligibleTripsQuerySchema = z.object({
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Indica una fecha inicial válida.')
    .refine(isValidCalendarDate, 'Indica una fecha inicial válida.')
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Indica una fecha final válida.')
    .refine(isValidCalendarDate, 'Indica una fecha final válida.')
    .optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(COUNTER_ELIGIBLE_MAX_LIMIT)
    .optional()
    .default(COUNTER_ELIGIBLE_DEFAULT_LIMIT),
  cursor: z.string().uuid('cursor inválido.').optional(),
});
export type CounterEligibleTripsQuery = z.infer<typeof CounterEligibleTripsQuerySchema>;

export const CounterEligibleTripsResponseSchema = z.object({
  items: z.array(CounterEligibleTripSchema),
  counts: z.object({ total: z.number().int().nonnegative() }),
  nextCursor: z.string().uuid().nullable(),
  serverTime: IsoDateTimeSchema,
});
export type CounterEligibleTripsResponse = z.infer<typeof CounterEligibleTripsResponseSchema>;

export const CounterObservationSchema = z
  .union([z.string(), z.null()])
  .optional()
  .transform((value) => {
    if (value === null || value === undefined) return null;
    const trimmed = value.trim();
    return trimmed.length === 0 ? null : trimmed;
  })
  .refine((value) => value === null || value.length <= COUNTER_OBSERVATION_MAX, {
    message: `La observación no puede exceder ${COUNTER_OBSERVATION_MAX} caracteres.`,
  });

export const CreateCounterCaptureRequestSchema = z
  .object({
    requestId: z.string().uuid('requestId inválido.'),
    tripId: z.string().uuid('tripId inválido.'),
    orderIds: z
      .array(z.string().uuid('orderId inválido.'))
      .min(1, 'Selecciona al menos un pedido cubierto.')
      .superRefine((value, ctx) => {
        const seen = new Set<string>();
        for (let index = 0; index < value.length; index += 1) {
          const id = value[index]!.toLowerCase();
          if (seen.has(id)) {
            ctx.addIssue({
              code: 'custom',
              path: [index],
              message: 'Los pedidos cubiertos no deben repetirse.',
            });
          }
          seen.add(id);
        }
      }),
    photoId: z.string().uuid('photoId inválido.'),
    observation: CounterObservationSchema,
  })
  .strict();
export type CreateCounterCaptureRequest = z.infer<typeof CreateCounterCaptureRequestSchema>;

export const CounterCaptureResponseSchema = z.object({
  events: z.array(DeliveryEventEvidenceSchema),
  photo: DeliveryPhotoMetaSchema,
  duplicate: z.boolean(),
});
export type CounterCaptureResponse = z.infer<typeof CounterCaptureResponseSchema>;
