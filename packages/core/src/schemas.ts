import { z } from 'zod';
import { ROLES, USER_STATUSES } from './roles.js';

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

export interface PasswordPolicyResult {
  valid: boolean;
  violations: string[];
}

/**
 * Validates shared password policy: at least 10 characters, non-blank,
 * bounded length, and distinct from the current/temporary password when provided.
 */
export function validatePasswordPolicy(
  password: string,
  currentPassword?: string,
): PasswordPolicyResult {
  const violations: string[] = [];

  if (password.length < PASSWORD_MIN_LENGTH) {
    violations.push(`La contraseña debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres.`);
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    violations.push(`La contraseña no puede exceder ${PASSWORD_MAX_LENGTH} caracteres.`);
  }
  if (password.trim().length === 0) {
    violations.push('La contraseña no puede estar compuesta solo por espacios.');
  }
  if (currentPassword !== undefined && password === currentPassword) {
    violations.push('La nueva contraseña debe ser distinta a la contraseña actual o temporal.');
  }

  return {
    valid: violations.length === 0,
    violations,
  };
}

export const RoleSchema = z.enum(ROLES);
export const UserStatusSchema = z.enum(USER_STATUSES);

export const UsernameSchema = z
  .string()
  .trim()
  .min(3, 'El usuario debe tener al menos 3 caracteres.')
  .max(50, 'El usuario no puede exceder 50 caracteres.')
  .regex(/^[a-zA-Z0-9._-]+$/, 'Solo se permiten letras, números, puntos, guiones y guion bajo.')
  .transform((value) => value.toLowerCase());

export const LoginUsernameSchema = z
  .string()
  .trim()
  .min(1, 'Ingresa tu usuario.')
  .max(50, 'El usuario no puede exceder 50 caracteres.')
  .transform((value) => value.toLowerCase());

export const AuthUserSchema = z.object({
  id: z.string().uuid(),
  username: z.string(),
  fullName: z.string(),
  role: RoleSchema,
  mustChangePassword: z.boolean(),
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const DistributionCenterSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type DistributionCenter = z.infer<typeof DistributionCenterSchema>;

export const LoginRequestSchema = z.object({
  username: LoginUsernameSchema,
  password: z.string().min(1, 'Ingresa tu contraseña.').max(PASSWORD_MAX_LENGTH),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const LoginResponseSchema = z.object({
  user: AuthUserSchema,
  redirectTo: z.string(),
});
export type LoginResponse = z.infer<typeof LoginResponseSchema>;

export const AuthMeResponseSchema = z.object({
  user: AuthUserSchema,
  companyConfigured: z.boolean(),
  distributionCenter: DistributionCenterSchema.nullable(),
});
export type AuthMeResponse = z.infer<typeof AuthMeResponseSchema>;

export const ChangePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1, 'Ingresa tu contraseña actual.').max(PASSWORD_MAX_LENGTH),
  newPassword: z.string(),
});
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

export const ChangePasswordResponseSchema = z.object({
  redirectTo: z.string(),
});
export type ChangePasswordResponse = z.infer<typeof ChangePasswordResponseSchema>;

export const UserSummarySchema = z.object({
  id: z.string().uuid(),
  username: z.string(),
  fullName: z.string(),
  role: RoleSchema,
  status: UserStatusSchema,
  mustChangePassword: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type UserSummary = z.infer<typeof UserSummarySchema>;

export const ListUsersQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
  cursor: z.string().uuid().optional(),
});
export type ListUsersQuery = z.infer<typeof ListUsersQuerySchema>;

export const ListUsersResponseSchema = z.object({
  items: z.array(UserSummarySchema),
  nextCursor: z.string().uuid().nullable(),
});
export type ListUsersResponse = z.infer<typeof ListUsersResponseSchema>;

export const CreateUserRequestSchema = z.object({
  username: UsernameSchema,
  fullName: z.string().trim().min(2, 'Ingresa el nombre completo.').max(150),
  role: RoleSchema,
  temporaryPassword: z.string(),
});
export type CreateUserRequest = z.infer<typeof CreateUserRequestSchema>;

export const CreateUserResponseSchema = z.object({
  user: UserSummarySchema,
});
export type CreateUserResponse = z.infer<typeof CreateUserResponseSchema>;

export const UpdateUserRequestSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Ingresa el nombre completo.').max(150).optional(),
    role: RoleSchema.optional(),
    status: UserStatusSchema.optional(),
  })
  .refine(
    (data) => data.fullName !== undefined || data.role !== undefined || data.status !== undefined,
    { message: 'Debes enviar al menos un campo para actualizar.' },
  );
export type UpdateUserRequest = z.infer<typeof UpdateUserRequestSchema>;

export const UpdateUserResponseSchema = z.object({
  user: UserSummarySchema,
});
export type UpdateUserResponse = z.infer<typeof UpdateUserResponseSchema>;

export const ResetPasswordRequestSchema = z.object({
  temporaryPassword: z.string(),
});
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;

export const ResetPasswordResponseSchema = z.object({
  user: UserSummarySchema,
});
export type ResetPasswordResponse = z.infer<typeof ResetPasswordResponseSchema>;

export const UserIdParamsSchema = z.object({
  id: z.string().uuid('ID de usuario inválido.'),
});

export const CompanySettingsSchema = z.object({
  legalName: z.string(),
  tradeName: z.string(),
  rfc: z.string().nullable(),
  phone: z.string().nullable(),
  addressText: z.string(),
  distCenterLat: z.number().nullable(),
  distCenterLng: z.number().nullable(),
  distCenterUpdatedAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type CompanySettings = z.infer<typeof CompanySettingsSchema>;

const nullableTrimmed = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v === undefined || v === null || v === '' ? null : v));

const patchNullableTrimmed = (max: number) =>
  z
    .union([z.string().trim().max(max), z.null()])
    .optional()
    .transform((v) => {
      if (v === undefined) return undefined;
      if (v === null || v === '') return null;
      return v;
    });

export const LatitudeSchema = z
  .number({ error: 'Latitud inválida.' })
  .finite('Latitud inválida.')
  .min(-90, 'La latitud debe estar entre -90 y 90.')
  .max(90, 'La latitud debe estar entre -90 y 90.');

export const LongitudeSchema = z
  .number({ error: 'Longitud inválida.' })
  .finite('Longitud inválida.')
  .min(-180, 'La longitud debe estar entre -180 y 180.')
  .max(180, 'La longitud debe estar entre -180 y 180.');

export const UpdateCompanyRequestSchema = z.object({
  legalName: z.string().trim().min(1, 'Ingresa la razón social.').max(200),
  tradeName: z.string().trim().min(1, 'Ingresa el nombre comercial.').max(200),
  rfc: nullableTrimmed(20),
  phone: nullableTrimmed(30),
  addressText: z.string().trim().min(1, 'Ingresa el domicilio de referencia.').max(400),
  distCenterLat: LatitudeSchema,
  distCenterLng: LongitudeSchema,
});
export type UpdateCompanyRequest = z.infer<typeof UpdateCompanyRequestSchema>;

export const ORDER_STATUSES = [
  'capturado',
  'asignado',
  'cancelacion_solicitada',
  'cancelado',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const OrderStatusSchema = z.enum(ORDER_STATUSES);

export const OSRM_OUTCOMES = [
  'ruta_disponible',
  'fuera_de_cobertura',
  'ruteo_no_disponible',
] as const;
export type OsrmOutcome = (typeof OSRM_OUTCOMES)[number];
export const OsrmOutcomeSchema = z.enum(OSRM_OUTCOMES);

export function isValidCalendarDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Returns today's YYYY-MM-DD calendar date in the given IANA timezone.
 */
export function getTodayInTimezone(timeZone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  if (!year || !month || !day) {
    throw new Error(`Unable to format date in timezone: ${timeZone}`);
  }
  return `${year}-${month}-${day}`;
}

export function isPastDateInTimezone(
  dateStr: string,
  timeZone: string,
  now: Date = new Date(),
): boolean {
  return dateStr < getTodayInTimezone(timeZone, now);
}

export function normalizeCustomerName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export const ContactPhoneSchema = z
  .string()
  .trim()
  .min(1, 'Ingresa el teléfono de contacto.')
  .max(30, 'El teléfono no puede exceder 30 caracteres.')
  .refine((value) => /\d/.test(value), {
    message: 'El teléfono debe contener dígitos.',
  });

export const CustomerSearchQuerySchema = z.object({
  q: z.string().trim().min(2, 'Ingresa al menos 2 caracteres para buscar.').max(200),
  limit: z.coerce.number().int().min(1).max(25).optional().default(10),
});
export type CustomerSearchQuery = z.infer<typeof CustomerSearchQuerySchema>;

export const DeliveryPointSchema = z.object({
  id: z.string().uuid(),
  customerId: z.string().uuid(),
  addressText: z.string(),
  referencesText: z.string().nullable(),
  lat: z.number(),
  lng: z.number(),
  lastVerifiedAt: z.string(),
  updatedAt: z.string(),
});
export type DeliveryPoint = z.infer<typeof DeliveryPointSchema>;

export const ActiveTodayOrderSchema = z.object({
  id: z.string().uuid(),
  erpFolio: z.string(),
  deliveryPointId: z.string().uuid(),
  deliveryAddressSnapshot: z.string(),
  status: z.enum(['capturado', 'asignado']),
  jointDeliveryGroupId: z.string().uuid().nullable(),
  createdAt: z.string(),
});
export type ActiveTodayOrder = z.infer<typeof ActiveTodayOrderSchema>;

export const CustomerSearchItemSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  phone: z.string(),
  deliveryPoints: z.array(DeliveryPointSchema),
  activeTodayOrders: z.array(ActiveTodayOrderSchema),
});
export type CustomerSearchItem = z.infer<typeof CustomerSearchItemSchema>;

export const CustomerSearchResponseSchema = z.object({
  items: z.array(CustomerSearchItemSchema),
});
export type CustomerSearchResponse = z.infer<typeof CustomerSearchResponseSchema>;

export const ValidatePinRequestSchema = z.object({
  lat: LatitudeSchema,
  lng: LongitudeSchema,
});
export type ValidatePinRequest = z.infer<typeof ValidatePinRequestSchema>;

export const RoutePointSchema = z.object({
  lat: LatitudeSchema,
  lng: LongitudeSchema,
});
export type RoutePoint = z.infer<typeof RoutePointSchema>;

export const ValidatePinResponseSchema = z.object({
  validationId: z.string().uuid(),
  outcome: OsrmOutcomeSchema,
  etaSeconds: z.number().int().nullable(),
  distanceMeters: z.number().int().nullable(),
  snapDistanceMeters: z.number().int().nullable(),
  distCenterLat: z.number(),
  distCenterLng: z.number(),
  validatedAt: z.string(),
  routeGeometry: z.array(RoutePointSchema).optional().default([]),
});
export type ValidatePinResponse = z.infer<typeof ValidatePinResponseSchema>;

export const CreateOrderRequestSchema = z.object({
  erpFolio: z.string().trim().min(1, 'Ingresa el folio ERP.').max(64),
  probableDeliveryDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha probable debe tener formato YYYY-MM-DD.')
    .refine(isValidCalendarDate, 'La fecha probable de entrega no es válida.'),
  customerId: z.string().uuid('customerId inválido.').optional(),
  customerName: z.string().trim().min(1, 'Ingresa el nombre del cliente.').max(200),
  deliveryPointId: z.string().uuid('deliveryPointId inválido.').optional(),
  deliveryAddressText: z.string().trim().min(1, 'Ingresa el domicilio de entrega.').max(400),
  deliveryReferencesText: nullableTrimmed(500),
  contactPhone: ContactPhoneSchema,
  deliveryWindowText: z.string().trim().min(1, 'Ingresa los horarios de entrega.').max(200),
  notes: nullableTrimmed(500),
  lat: LatitudeSchema,
  lng: LongitudeSchema,
  validationId: z.string().uuid('validationId inválido.'),
  jointDeliveryWithOrderId: z.string().uuid('jointDeliveryWithOrderId inválido.').optional(),
});
export type CreateOrderRequest = z.infer<typeof CreateOrderRequestSchema>;

export const OrderDetailSchema = z.object({
  id: z.string().uuid(),
  erpFolio: z.string(),
  probableDeliveryDate: z.string(),
  customerId: z.string().uuid(),
  customerNameSnapshot: z.string(),
  deliveryPointId: z.string().uuid(),
  deliveryAddressSnapshot: z.string(),
  deliveryReferencesSnapshot: z.string().nullable(),
  deliveryLat: z.number(),
  deliveryLng: z.number(),
  contactPhone: z.string(),
  deliveryWindowText: z.string(),
  notes: z.string().nullable(),
  distCenterLat: z.number(),
  distCenterLng: z.number(),
  initialEtaSeconds: z.number().int(),
  initialDistanceMeters: z.number().int(),
  osrmSnapDistanceMeters: z.number().int(),
  osrmValidationId: z.string().uuid(),
  jointDeliveryGroupId: z.string().uuid().nullable(),
  status: OrderStatusSchema,
  createdBy: z.string().uuid(),
  createdAt: z.string(),
  updatedBy: z.string().uuid().nullable(),
  updatedAt: z.string(),
  cancelledBy: z.string().uuid().nullable(),
  cancelledAt: z.string().nullable(),
});
export type OrderDetail = z.infer<typeof OrderDetailSchema>;

export const CreateOrderResponseSchema = z.object({
  order: OrderDetailSchema,
});
export type CreateOrderResponse = z.infer<typeof CreateOrderResponseSchema>;

export const ORDER_AUDIT_EVENT_TYPES = [
  'created',
  'edited',
  'direct_cancelled',
  'cancellation_requested',
] as const;
export type OrderAuditEventType = (typeof ORDER_AUDIT_EVENT_TYPES)[number];
export const OrderAuditEventTypeSchema = z.enum(ORDER_AUDIT_EVENT_TYPES);

export const BOARD_NOTICE_TYPES = [
  'direct_cancellation_notice',
  'cancellation_requested',
] as const;
export type BoardNoticeType = (typeof BOARD_NOTICE_TYPES)[number];
export const BoardNoticeTypeSchema = z.enum(BOARD_NOTICE_TYPES);

export const BOARD_NOTICE_STATUSES = ['info', 'pending', 'resolved'] as const;
export type BoardNoticeStatus = (typeof BOARD_NOTICE_STATUSES)[number];
export const BoardNoticeStatusSchema = z.enum(BOARD_NOTICE_STATUSES);

export const OrderIdParamsSchema = z.object({
  id: z.string().uuid('ID de pedido inválido.'),
});
export type OrderIdParams = z.infer<typeof OrderIdParamsSchema>;

export const OrderSummarySchema = z.object({
  id: z.string().uuid(),
  erpFolio: z.string(),
  probableDeliveryDate: z.string(),
  customerId: z.string().uuid(),
  customerNameSnapshot: z.string(),
  deliveryAddressSnapshot: z.string(),
  deliveryLat: z.number(),
  deliveryLng: z.number(),
  initialEtaSeconds: z.number().int(),
  initialDistanceMeters: z.number().int(),
  jointDeliveryGroupId: z.string().uuid().nullable(),
  status: OrderStatusSchema,
  createdBy: z.string().uuid(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type OrderSummary = z.infer<typeof OrderSummarySchema>;

export const OrderAuditEventSchema = z.object({
  id: z.string().uuid(),
  orderId: z.string().uuid(),
  eventType: OrderAuditEventTypeSchema,
  payload: z.record(z.string(), z.unknown()),
  authorId: z.string().uuid(),
  createdAt: z.string(),
});
export type OrderAuditEvent = z.infer<typeof OrderAuditEventSchema>;

export const ListOrdersQuerySchema = z.object({
  date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener formato YYYY-MM-DD.')
    .refine(isValidCalendarDate, 'La fecha no es válida.')
    .optional(),
  q: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v === undefined || v === '' ? undefined : v)),
  status: OrderStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
  cursor: z.string().uuid().optional(),
});
export type ListOrdersQuery = z.infer<typeof ListOrdersQuerySchema>;

export const ListOrdersResponseSchema = z.object({
  items: z.array(OrderSummarySchema),
  counts: z.object({
    total: z.number().int().nonnegative(),
  }),
  nextCursor: z.string().uuid().nullable(),
});
export type ListOrdersResponse = z.infer<typeof ListOrdersResponseSchema>;

export const GetOrderDetailResponseSchema = z.object({
  order: OrderDetailSchema,
  auditEvents: z.array(OrderAuditEventSchema),
});
export type GetOrderDetailResponse = z.infer<typeof GetOrderDetailResponseSchema>;

export const PatchOrderRequestSchema = z.object({
  erpFolio: z.string().trim().min(1, 'Ingresa el folio ERP.').max(64).optional(),
  probableDeliveryDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha probable debe tener formato YYYY-MM-DD.')
    .refine(isValidCalendarDate, 'La fecha probable de entrega no es válida.')
    .optional(),
  customerName: z.string().trim().min(1, 'Ingresa el nombre del cliente.').max(200).optional(),
  deliveryReferencesText: patchNullableTrimmed(500),
  contactPhone: ContactPhoneSchema.optional(),
  deliveryWindowText: z
    .string()
    .trim()
    .min(1, 'Ingresa los horarios de entrega.')
    .max(200)
    .optional(),
  notes: patchNullableTrimmed(500),
});
export type PatchOrderRequest = z.input<typeof PatchOrderRequestSchema>;

export const PatchOrderResponseSchema = z.object({
  order: OrderDetailSchema,
});
export type PatchOrderResponse = z.infer<typeof PatchOrderResponseSchema>;

export const CancelOrderRequestSchema = z
  .union([
    z.object({
      reason: nullableTrimmed(500),
    }),
    z.null(),
  ])
  .optional()
  .transform((v) => v ?? { reason: null });
export type CancelOrderRequest = z.infer<typeof CancelOrderRequestSchema>;

export const CancelOrderResponseSchema = z.object({
  order: OrderDetailSchema,
});
export type CancelOrderResponse = z.infer<typeof CancelOrderResponseSchema>;

export const BoardNoticeSchema = z.object({
  id: z.string().uuid(),
  orderId: z.string().uuid(),
  noticeType: BoardNoticeTypeSchema,
  status: BoardNoticeStatusSchema,
  erpFolioSnapshot: z.string(),
  customerNameSnapshot: z.string(),
  reason: z.string().nullable(),
  createdBy: z.string().uuid(),
  createdAt: z.string(),
  resolvedBy: z.string().uuid().nullable(),
  resolvedAt: z.string().nullable(),
});
export type BoardNotice = z.infer<typeof BoardNoticeSchema>;

export const ListBoardNoticesQuerySchema = z.object({
  status: BoardNoticeStatusSchema.optional(),
  noticeType: BoardNoticeTypeSchema.optional(),
  since: z.iso.datetime({ offset: true, error: 'El parámetro since debe ser ISO-8601 con zona horaria.' }).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
  cursor: z.string().uuid().optional(),
});
export type ListBoardNoticesQuery = z.infer<typeof ListBoardNoticesQuerySchema>;

export const ListBoardNoticesResponseSchema = z.object({
  items: z.array(BoardNoticeSchema),
  nextCursor: z.string().uuid().nullable(),
});
export type ListBoardNoticesResponse = z.infer<typeof ListBoardNoticesResponseSchema>;

export const ErrorEnvelopeSchema = z.object({
  code: z.string(),
  message: z.string(),
  fields: z.record(z.string(), z.array(z.string())).optional(),
});

/**
 * Envíos del despacho (E02-S1). El envío agrupa pedidos por coordenada
 * persistida, nunca por cliente ni punto de entrega (AD-20, E02-REQ-05).
 */
export const SHIPMENT_ORDER_STATUSES = [
  'capturado',
  'asignado',
  'cancelacion_solicitada',
] as const;
export type ShipmentOrderStatus = (typeof SHIPMENT_ORDER_STATUSES)[number];

export const ShipmentOrderRefSchema = z.object({
  id: z.string().uuid(),
  erpFolio: z.string(),
  customerId: z.string().uuid(),
  customerNameSnapshot: z.string(),
  deliveryAddressSnapshot: z.string(),
  deliveryLat: z.number(),
  deliveryLng: z.number(),
  contactPhone: z.string(),
  deliveryWindowText: z.string(),
  jointDeliveryGroupId: z.string().uuid().nullable(),
  probableDeliveryDate: z.string(),
  status: z.enum(SHIPMENT_ORDER_STATUSES),
});
export type ShipmentOrderRef = z.infer<typeof ShipmentOrderRefSchema>;

export const DispatchReservationSummarySchema = z.object({
  supervisorId: z.string().uuid(),
  supervisorName: z.string(),
  draftId: z.string().uuid().nullable(),
  reservedAt: z.string(),
  expiresAt: z.string(),
  mine: z.boolean(),
});
export type DispatchReservationSummary = z.infer<typeof DispatchReservationSummarySchema>;

export const DispatchTripSummaryRefSchema = z.object({
  tripId: z.string().uuid(),
  tripNumber: z.number().int(),
  status: z.enum(['asignado', 'en_curso', 'cerrado', 'cancelado']),
});
export type DispatchTripSummaryRef = z.infer<typeof DispatchTripSummaryRefSchema>;

export const DispatchShipmentSchema = z.object({
  id: z.string().uuid(),
  deliveryPointId: z.string().uuid().nullable(),
  lat: z.number(),
  lng: z.number(),
  orderCount: z.number().int().nonnegative(),
  customerCount: z.number().int().nonnegative(),
  orderIds: z.array(z.string().uuid()),
  jointDelivery: z.boolean(),
  earliestDeliveryDate: z.string(),
  etaSeconds: z.number().int().nullable(),
  distanceMeters: z.number().int().nullable(),
  orders: z.array(ShipmentOrderRefSchema),
  reservation: DispatchReservationSummarySchema.nullable(),
  activeTrip: DispatchTripSummaryRefSchema.nullable(),
});
export type DispatchShipment = z.infer<typeof DispatchShipmentSchema>;

export const DispatchShipmentDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener formato YYYY-MM-DD.')
  .refine(isValidCalendarDate, 'La fecha no es válida.')
  .optional();

export const ListDispatchShipmentsQuerySchema = z.object({
  date: DispatchShipmentDateSchema,
  includeOverdue: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value !== 'false'),
});
export type ListDispatchShipmentsQuery = z.input<typeof ListDispatchShipmentsQuerySchema>;

export const SuggestedShipmentPairSchema = z.object({
  aShipmentId: z.string().uuid(),
  bShipmentId: z.string().uuid(),
  distanceMeters: z.number().int().nonnegative(),
});
export type SuggestedShipmentPair = z.infer<typeof SuggestedShipmentPairSchema>;

export const ListDispatchShipmentsResponseSchema = z.object({
  items: z.array(DispatchShipmentSchema),
  overdue: z.array(DispatchShipmentSchema),
  suggestedPairs: z.array(SuggestedShipmentPairSchema),
  counts: z.object({
    today: z.number().int().nonnegative(),
    upcoming: z.number().int().nonnegative(),
    overdue: z.number().int().nonnegative(),
  }),
});
export type ListDispatchShipmentsResponse = z.infer<typeof ListDispatchShipmentsResponseSchema>;

export const DispatchShipmentIdParamsSchema = z.object({
  id: z.string().uuid('ID de envío inválido.'),
});

export const DispatchShipmentRouteResponseSchema = z.object({
  outcome: OsrmOutcomeSchema,
  distanceMeters: z.number().int().nullable(),
  durationSeconds: z.number().int().nullable(),
  geometry: z.array(RoutePointSchema).nullable(),
});
export type DispatchShipmentRouteResponse = z.infer<typeof DispatchShipmentRouteResponseSchema>;

export const MergeDispatchShipmentRequestSchema = z.object({
  targetShipmentId: z.string().uuid('targetShipmentId inválido.'),
});
export type MergeDispatchShipmentRequest = z.infer<typeof MergeDispatchShipmentRequestSchema>;

export const MergeDispatchShipmentResponseSchema = z.object({
  shipment: DispatchShipmentSchema,
  mergedShipmentIds: z.array(z.string().uuid()),
});
export type MergeDispatchShipmentResponse = z.infer<typeof MergeDispatchShipmentResponseSchema>;

