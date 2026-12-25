import { z } from 'zod';
import { IsoDateTimeSchema } from './iso-datetime.js';
import { OrderStatusSchema, TripStatusSchema } from './schemas.js';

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

export const QUEUE_ITEM_KINDS = ['delivery_event', 'gps_point', 'close_signal'] as const;
export type QueueItemKind = (typeof QUEUE_ITEM_KINDS)[number];
export const QueueItemKindSchema = z.enum(QUEUE_ITEM_KINDS);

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

export const DiscardInstructionSchema = z.object({
  id: z.string().uuid(),
  quantity: z.number().int().min(1),
  knownQueueCount: z.number().int().min(1),
  requestedBy: z.object({
    id: z.string().uuid(),
    fullName: z.string(),
  }),
  requestedAt: IsoDateTimeSchema,
  status: DiscardInstructionStatusSchema,
  deliveredAt: IsoDateTimeSchema.nullable(),
  appliedAt: IsoDateTimeSchema.nullable(),
  appliedCount: z.number().int().min(0).nullable(),
  appliedRemainingCount: z.number().int().min(0).nullable(),
});
export type DiscardInstruction = z.infer<typeof DiscardInstructionSchema>;

export const DeliveredDiscardInstructionSchema = z.object({
  id: z.string().uuid(),
  quantity: z.number().int().min(1),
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

export const DiscardInstructionRequestSchema = z.object({
  quantity: z
    .number({ error: 'La cantidad debe ser un número entero mayor o igual a 1.' })
    .int('La cantidad debe ser un número entero.')
    .min(1, 'La cantidad debe ser al menos 1.'),
});
export type DiscardInstructionRequest = z.infer<typeof DiscardInstructionRequestSchema>;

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
