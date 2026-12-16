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

/**
 * Desfase de la zona respecto de UTC en el instante dado, en milisegundos.
 * Se deriva del reloj de pared que `Intl` devuelve para esa zona: es la única
 * forma de que un cambio de horario quede del lado correcto del rango.
 */
function timeZoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const value = (type: Intl.DateTimeFormatPartTypes): number => {
    const part = parts.find((entry) => entry.type === type);
    return part ? Number(part.value) : Number.NaN;
  };
  const wallClockAsUtc = Date.UTC(
    value('year'),
    value('month') - 1,
    value('day'),
    value('hour'),
    value('minute'),
    value('second'),
  );
  // El instante se trunca a segundos: `formatToParts` no devuelve milisegundos
  // y compararlos haría que el desfase arrastrara la fracción.
  return wallClockAsUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** Pasadas máximas al resolver la medianoche: acota el lazo, no lo adivina. */
const MIDNIGHT_MAX_PASSES = 4;

/**
 * Medianoche local de `date` en `timeZone`, expresada como instante UTC.
 *
 * Se resuelve a punto fijo: cada pasada corrige el desfase con el del instante
 * candidato y el lazo se detiene cuando el candidato ya no se mueve. En un día
 * normal la primera corrección basta; el lazo acota el caso del cambio de
 * horario —una medianoche que se repite o que no existe— en vez de devolver un
 * instante que dependa de cuántas pasadas se escribieron a mano.
 */
function zonedMidnightUtc(timeZone: string, date: string): Date {
  const [year, month, day] = date.split('-').map(Number);
  const wallClock = Date.UTC(year!, month! - 1, day!);
  let candidate = wallClock - timeZoneOffsetMs(new Date(wallClock), timeZone);
  for (let pass = 0; pass < MIDNIGHT_MAX_PASSES; pass += 1) {
    const corrected = wallClock - timeZoneOffsetMs(new Date(candidate), timeZone);
    if (corrected === candidate) break;
    candidate = corrected;
  }
  return new Date(candidate);
}

/**
 * Rango **UTC semiabierto** `[from, to)` del día calendario `date` en la zona
 * de la aplicación (`INV-2`, `E05-REQ-40`).
 *
 * La jornada se consulta por rango y no por `date_trunc` en la base: es lo que
 * el índice `(unit_id, origin_time DESC)` de `telemetry_points` puede servir
 * (`E05-REQ-41`). El borde superior es exclusivo, así que un punto de las
 * 23:59:59.999 del día entra y uno de la medianoche siguiente no.
 *
 * El rango tiene que avanzar: si la zona no devolviera dos instantes
 * distintos —una zona inválida o un desfase que se come el día—, el lector
 * pediría una ventana vacía en vez de enterarse. Un `to <= from` es un error de
 * configuración, no una jornada sin actividad.
 */
export function dayRangeInTimezone(
  timeZone: string,
  date: string,
): { from: string; to: string } {
  if (!isValidCalendarDate(date)) {
    throw new RangeError(`La fecha no es válida para la zona ${timeZone}: ${date}`);
  }
  const [year, month, day] = date.split('-').map(Number);
  const nextDay = new Date(Date.UTC(year!, month! - 1, day! + 1));
  const nextDate = [
    String(nextDay.getUTCFullYear()).padStart(4, '0'),
    String(nextDay.getUTCMonth() + 1).padStart(2, '0'),
    String(nextDay.getUTCDate()).padStart(2, '0'),
  ].join('-');
  const from = zonedMidnightUtc(timeZone, date);
  const to = zonedMidnightUtc(timeZone, nextDate);
  if (!(to.getTime() > from.getTime())) {
    throw new RangeError(`El día no tiene rango en la zona ${timeZone}: ${date}`);
  }
  return {
    from: from.toISOString(),
    to: to.toISOString(),
  };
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
  'assigned',
  'assignment_cancelled',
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
  // Un viaje anulado o una cancelación concluida dejan el pedido en `cancelado`
  // y su parada lo sigue mostrando: la lista de envíos ya lo filtra.
  'cancelado',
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

/**
 * Armado de viaje con ruta y tiempos (E02-S2). El orden, la ruta y las horas
 * los calcula `apps/api`; la UI solo muestra el resultado (INV-11, INV-13).
 */
export const TRIP_STATUSES = ['asignado', 'en_curso', 'cerrado', 'cancelado'] as const;
export type TripStatus = (typeof TRIP_STATUSES)[number];
export const TripStatusSchema = z.enum(TRIP_STATUSES);

export const TRIP_START_SOURCES = ['manual', 'telemetria'] as const;
export type TripStartSource = (typeof TRIP_START_SOURCES)[number];
export const TripStartSourceSchema = z.enum(TRIP_START_SOURCES);

export const STOP_TYPES = ['entrega', 'gasolinera', 'comida', 'almacen'] as const;
export type StopType = (typeof STOP_TYPES)[number];
export const StopTypeSchema = z.enum(STOP_TYPES);

export const ORDER_MODES = ['propuesto', 'manual'] as const;
export type OrderMode = (typeof ORDER_MODES)[number];
export const OrderModeSchema = z.enum(ORDER_MODES);

export const OSRM_SERVICES = ['trip', 'route'] as const;
export type OsrmService = (typeof OSRM_SERVICES)[number];
export const OsrmServiceSchema = z.enum(OSRM_SERVICES);

export const DISPATCH_EVENT_ENTITIES = ['trip', 'shipment'] as const;
export type DispatchEventEntity = (typeof DISPATCH_EVENT_ENTITIES)[number];
export const DispatchEventEntitySchema = z.enum(DISPATCH_EVENT_ENTITIES);

export const DISPATCH_EVENT_TYPES = [
  'trip_created',
  'stops_updated',
  'reordered',
  'shipment_added',
  'shipment_removed',
  'special_stop_added',
  'crew_corrected',
  'trip_started',
  'trip_closed',
  'trip_cancelled',
  'cancellation_concluded',
  'shipment_merged',
] as const;
export type DispatchEventType = (typeof DISPATCH_EVENT_TYPES)[number];
export const DispatchEventTypeSchema = z.enum(DISPATCH_EVENT_TYPES);

/** Folio visible del viaje: `V-` y el consecutivo diario con dos dígitos. */
export function formatTripFolio(tripNumber: number): string {
  return `V-${String(tripNumber).padStart(2, '0')}`;
}

export const CatalogUnitSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  plate: z.string().nullable(),
  isActive: z.boolean(),
});
export type CatalogUnit = z.infer<typeof CatalogUnitSchema>;

export const CatalogOperatorSchema = z.object({
  id: z.string().uuid(),
  fullName: z.string(),
  phone: z.string().nullable(),
  isActive: z.boolean(),
});
export type CatalogOperator = z.infer<typeof CatalogOperatorSchema>;

export const CatalogAssistantSchema = z.object({
  id: z.string().uuid(),
  fullName: z.string(),
  isActive: z.boolean(),
});
export type CatalogAssistant = z.infer<typeof CatalogAssistantSchema>;

export const CatalogFuelStationSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  lat: z.number(),
  lng: z.number(),
  isActive: z.boolean(),
});
export type CatalogFuelStation = z.infer<typeof CatalogFuelStationSchema>;

export const CatalogWarehouseSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  lat: z.number(),
  lng: z.number(),
  loadingMinutes: z.number().int(),
  isActive: z.boolean(),
});
export type CatalogWarehouse = z.infer<typeof CatalogWarehouseSchema>;

export const DispatchCatalogsSchema = z.object({
  units: z.array(CatalogUnitSchema),
  operators: z.array(CatalogOperatorSchema),
  assistants: z.array(CatalogAssistantSchema),
  fuelStations: z.array(CatalogFuelStationSchema),
  warehouses: z.array(CatalogWarehouseSchema),
  settings: z.object({
    stopServiceMinutes: z.number().int(),
    dispatchReservationMinutes: z.number().int(),
  }),
});
export type DispatchCatalogs = z.infer<typeof DispatchCatalogsSchema>;

/* ------------------------------------------------------------------ *
 * Administración de catálogos operativos (E09-S1)
 * ------------------------------------------------------------------ */

/**
 * Lectura de administración: las cinco listas con activas e inactivas y el
 * nombre de quien hizo el último cambio, ya resuelto. El despacho conserva su
 * lectura de solo activos (`DispatchCatalogsSchema`) sin tocarse.
 */
export const AdminUnitSchema = CatalogUnitSchema.extend({
  updatedAt: z.string(),
  updatedByName: z.string().nullable(),
});
export type AdminUnit = z.infer<typeof AdminUnitSchema>;

export const AdminOperatorSchema = CatalogOperatorSchema.extend({
  updatedAt: z.string(),
  updatedByName: z.string().nullable(),
});
export type AdminOperator = z.infer<typeof AdminOperatorSchema>;

export const AdminAssistantSchema = CatalogAssistantSchema.extend({
  updatedAt: z.string(),
  updatedByName: z.string().nullable(),
});
export type AdminAssistant = z.infer<typeof AdminAssistantSchema>;

export const AdminFuelStationSchema = CatalogFuelStationSchema.extend({
  updatedAt: z.string(),
  updatedByName: z.string().nullable(),
});
export type AdminFuelStation = z.infer<typeof AdminFuelStationSchema>;

export const AdminWarehouseSchema = CatalogWarehouseSchema.extend({
  updatedAt: z.string(),
  updatedByName: z.string().nullable(),
});
export type AdminWarehouse = z.infer<typeof AdminWarehouseSchema>;

/** Dos parámetros del despacho con su autor y hora; `null` sin guardado aún. */
export const AdminDispatchSettingsSchema = z.object({
  stopServiceMinutes: z.number().int(),
  dispatchReservationMinutes: z.number().int(),
  updatedAt: z.string().nullable(),
  updatedByName: z.string().nullable(),
});
export type AdminDispatchSettings = z.infer<typeof AdminDispatchSettingsSchema>;

export const AdminCatalogsSchema = z.object({
  units: z.array(AdminUnitSchema),
  operators: z.array(AdminOperatorSchema),
  assistants: z.array(AdminAssistantSchema),
  fuelStations: z.array(AdminFuelStationSchema),
  warehouses: z.array(AdminWarehouseSchema),
  settings: AdminDispatchSettingsSchema,
});
export type AdminCatalogs = z.infer<typeof AdminCatalogsSchema>;

/**
 * Los dos parámetros del despacho se guardan juntos en un solo `PUT`: el
 * formulario manda las dos tarjetas y el rango `1..240` de `AD-25` lo valida
 * Zod, así el `400` nombra `stopServiceMinutes` o `dispatchReservationMinutes`
 * (`E09-REQ-19`, `E09-REQ-20`).
 */
function dispatchMinutesSchema(subject: string) {
  const bounds = `${subject} debe estar entre 1 y 240 minutos.`;
  return z
    .number({ error: `${subject} debe ser un número entre 1 y 240 minutos.` })
    .int(`${subject} debe ser un número entero.`)
    .min(1, bounds)
    .max(240, bounds);
}

export const UpdateDispatchSettingsRequestSchema = z
  .object({
    stopServiceMinutes: dispatchMinutesSchema('El tiempo de servicio'),
    dispatchReservationMinutes: dispatchMinutesSchema('El plazo de la reserva'),
  })
  .strict();
export type UpdateDispatchSettingsRequest = z.infer<typeof UpdateDispatchSettingsRequestSchema>;

const CatalogCodeSchema = z
  .string()
  .trim()
  .min(1, 'Ingresa el código de la unidad.')
  .max(50, 'El código no puede exceder 50 caracteres.');

const CatalogFullNameSchema = z
  .string()
  .trim()
  .min(2, 'Ingresa el nombre.')
  .max(150, 'El nombre no puede exceder 150 caracteres.');

export const CreateCatalogUnitRequestSchema = z.object({
  code: CatalogCodeSchema,
  plate: nullableTrimmed(30),
});
export type CreateCatalogUnitRequest = z.infer<typeof CreateCatalogUnitRequestSchema>;

export const CreateCatalogOperatorRequestSchema = z.object({
  fullName: CatalogFullNameSchema,
  phone: nullableTrimmed(30),
});
export type CreateCatalogOperatorRequest = z.infer<typeof CreateCatalogOperatorRequestSchema>;

export const CreateCatalogAssistantRequestSchema = z.object({
  fullName: CatalogFullNameSchema,
});
export type CreateCatalogAssistantRequest = z.infer<typeof CreateCatalogAssistantRequestSchema>;

/**
 * Edición parcial. Un cuerpo vacío no lo rechaza Zod: la ruta responde
 * `400 EMPTY_PATCH_PAYLOAD` como los pedidos, y `isActive` es la baja lógica.
 */
export const UpdateCatalogUnitRequestSchema = z
  .object({
    code: CatalogCodeSchema.optional(),
    plate: patchNullableTrimmed(30),
    isActive: z.boolean().optional(),
  })
  .strict();
export type UpdateCatalogUnitRequest = z.infer<typeof UpdateCatalogUnitRequestSchema>;

export const UpdateCatalogOperatorRequestSchema = z
  .object({
    fullName: CatalogFullNameSchema.optional(),
    phone: patchNullableTrimmed(30),
    isActive: z.boolean().optional(),
  })
  .strict();
export type UpdateCatalogOperatorRequest = z.infer<typeof UpdateCatalogOperatorRequestSchema>;

export const UpdateCatalogAssistantRequestSchema = z
  .object({
    fullName: CatalogFullNameSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .strict();
export type UpdateCatalogAssistantRequest = z.infer<typeof UpdateCatalogAssistantRequestSchema>;

/**
 * Gasolineras y almacenes (`E09-S2`). El nombre sigue el patrón de las otras
 * listas y el pin viaja **sin acotar**: la ruta lo fusiona con la fila y responde
 * `fields.pin`, así la falta, el rango y el limpiado hablan del mismo campo
 * (`E09-REQ-13`, `E09-REQ-14`).
 */
/** Misma regla que operadores y ayudantes: una sola declaración del nombre. */
const CatalogNameSchema = CatalogFullNameSchema;

const CatalogPinCoordinateSchema = z
  .number({ error: 'Coordenada inválida.' })
  .finite('Coordenada inválida.');

/** `1..480` con `30` por defecto lo aplica la base (`AD-25`, `E09-REQ-15`). */
const CatalogLoadingMinutesSchema = z
  .number({ error: 'Los minutos de carga deben ser un número entre 1 y 480.' })
  .int('Los minutos de carga deben ser un número entero.')
  .min(1, 'Los minutos de carga deben estar entre 1 y 480.')
  .max(480, 'Los minutos de carga deben estar entre 1 y 480.');

export const CreateCatalogFuelStationRequestSchema = z
  .object({
    name: CatalogNameSchema,
    lat: CatalogPinCoordinateSchema.nullable().optional(),
    lng: CatalogPinCoordinateSchema.nullable().optional(),
  })
  .strict();
export type CreateCatalogFuelStationRequest = z.infer<
  typeof CreateCatalogFuelStationRequestSchema
>;

export const CreateCatalogWarehouseRequestSchema = z
  .object({
    name: CatalogNameSchema,
    lat: CatalogPinCoordinateSchema.nullable().optional(),
    lng: CatalogPinCoordinateSchema.nullable().optional(),
    loadingMinutes: CatalogLoadingMinutesSchema.optional(),
  })
  .strict();
export type CreateCatalogWarehouseRequest = z.infer<
  typeof CreateCatalogWarehouseRequestSchema
>;

/**
 * Edición parcial. `lat`/`lng` llegan `null` sólo cuando el administrador limpia
 * el pin: la ruta lo rechaza con `fields.pin` y no escribe. Un cambio de minutos
 * o de estado no pide pin.
 */
export const UpdateCatalogFuelStationRequestSchema = z
  .object({
    name: CatalogNameSchema.optional(),
    lat: CatalogPinCoordinateSchema.nullable().optional(),
    lng: CatalogPinCoordinateSchema.nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .strict();
export type UpdateCatalogFuelStationRequest = z.infer<
  typeof UpdateCatalogFuelStationRequestSchema
>;

export const UpdateCatalogWarehouseRequestSchema = z
  .object({
    name: CatalogNameSchema.optional(),
    lat: CatalogPinCoordinateSchema.nullable().optional(),
    lng: CatalogPinCoordinateSchema.nullable().optional(),
    loadingMinutes: CatalogLoadingMinutesSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .strict();
export type UpdateCatalogWarehouseRequest = z.infer<
  typeof UpdateCatalogWarehouseRequestSchema
>;

export const CatalogEntryIdParamsSchema = z.object({
  id: z.string().uuid('ID del catálogo inválido.'),
});

export const PlanStopInputSchema = z.object({
  clientId: z.string().trim().min(1, 'clientId es obligatorio.').max(100),
  stopType: StopTypeSchema,
  deliveryPointId: z.string().uuid('deliveryPointId inválido.').optional(),
  fuelStationId: z.string().uuid('fuelStationId inválido.').optional(),
  warehouseId: z.string().uuid('warehouseId inválido.').optional(),
  shipmentIds: z.array(z.string().uuid('shipmentId inválido.')).min(1).max(50).optional(),
  label: z.string().trim().max(200).optional(),
});
export type PlanStopInput = z.infer<typeof PlanStopInputSchema>;

export const PlanStopSchema = z.object({
  clientId: z.string(),
  stopType: StopTypeSchema,
  sequence: z.number().int().min(1),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  label: z.string().nullable(),
  serviceMinutes: z.number().int().nonnegative(),
  etaAt: z.string(),
});
export type PlanStop = z.infer<typeof PlanStopSchema>;

export const PlannedRouteLegSchema = z.object({
  fromStopClientId: z.string(),
  toStopClientId: z.string(),
  durationSeconds: z.number().int().nonnegative(),
  distanceMeters: z.number().int().nonnegative(),
});
export type PlannedRouteLeg = z.infer<typeof PlannedRouteLegSchema>;

export const PlannedRouteSchema = z.object({
  orderMode: OrderModeSchema,
  osrmService: OsrmServiceSchema,
  geometry: z.array(RoutePointSchema),
  legs: z.array(PlannedRouteLegSchema),
  totalDurationSeconds: z.number().int().nonnegative(),
  totalDistanceMeters: z.number().int().nonnegative(),
  serviceSeconds: z.number().int().nonnegative(),
  computedAt: z.string(),
});
export type PlannedRoute = z.infer<typeof PlannedRouteSchema>;

export const TripPlanSchema = z.object({
  departureAt: z.string(),
  returnAt: z.string().nullable(),
  stops: z.array(PlanStopSchema),
  route: PlannedRouteSchema,
  totals: z.object({
    stops: z.number().int().nonnegative(),
    deliveries: z.number().int().nonnegative(),
    customers: z.number().int().nonnegative(),
    durationSeconds: z.number().int().nonnegative(),
    distanceMeters: z.number().int().nonnegative(),
  }),
});
export type TripPlan = z.infer<typeof TripPlanSchema>;

export const TripAssistantSchema = z.object({
  assistantId: z.string().uuid(),
  fullName: z.string(),
  position: z.number().int().min(1).max(5),
  /**
   * El detalle del viaje es la fuente de la inactividad: el catálogo es una
   * instantánea y puede no traer una baja o un alta reciente. El miembro
   * inactivo sigue asignado y se dibuja para poder quitarlo.
   */
  isActive: z.boolean(),
});
export type TripAssistant = z.infer<typeof TripAssistantSchema>;

export const TripCrewSchema = z.object({
  unit: CatalogUnitSchema,
  operator: CatalogOperatorSchema,
  assistants: z.array(TripAssistantSchema),
});
export type TripCrew = z.infer<typeof TripCrewSchema>;

export const TripStopSchema = z.object({
  id: z.string().uuid(),
  sequence: z.number().int().min(1),
  stopType: StopTypeSchema,
  deliveryPointId: z.string().uuid().nullable(),
  fuelStationId: z.string().uuid().nullable(),
  warehouseId: z.string().uuid().nullable(),
  label: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  serviceMinutes: z.number().int(),
  etaAt: z.string().nullable(),
  orders: z.array(ShipmentOrderRefSchema),
  /**
   * Envíos que siguen en la parada: la edición reenvía la parada con ellos y no
   * vuelve a geocodificar ni a resolver pines (E02-REQ-23, INV-12).
   */
  shipmentIds: z.array(z.string().uuid()),
});
export type TripStop = z.infer<typeof TripStopSchema>;

export const TripSummarySchema = z.object({
  id: z.string().uuid(),
  tripNumber: z.number().int(),
  operationalDate: z.string(),
  status: TripStatusSchema,
  startSource: TripStartSourceSchema.nullable(),
  unit: CatalogUnitSchema,
  operator: CatalogOperatorSchema,
  assistantCount: z.number().int().nonnegative(),
  stopCount: z.number().int().nonnegative(),
  deliveryCount: z.number().int().nonnegative(),
  plannedDepartureAt: z.string(),
  plannedReturnAt: z.string().nullable(),
  startedAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  totalDurationSeconds: z.number().int().nonnegative(),
  totalDistanceMeters: z.number().int().nonnegative(),
});
export type TripSummary = z.infer<typeof TripSummarySchema>;

export const DispatchEventSchema = z.object({
  id: z.string().uuid(),
  entityType: DispatchEventEntitySchema,
  entityId: z.string().uuid(),
  eventType: DispatchEventTypeSchema,
  payload: z.record(z.string(), z.unknown()),
  authorId: z.string().uuid(),
  createdAt: z.string(),
});
export type DispatchEvent = z.infer<typeof DispatchEventSchema>;

export const TripDetailSchema = z.object({
  trip: TripSummarySchema,
  crew: TripCrewSchema,
  stops: z.array(TripStopSchema),
  plannedRoute: PlannedRouteSchema,
  departureCenter: DistributionCenterSchema,
  auditEvents: z.array(DispatchEventSchema),
});
export type TripDetail = z.infer<typeof TripDetailSchema>;

export const DraftIdParamsSchema = z.object({
  draftId: z.string().uuid('ID de armado inválido.'),
});

export const TripIdParamsSchema = z.object({
  id: z.string().uuid('ID de viaje inválido.'),
});

/** Timestamp ISO-8601 con zona, el mismo formato que usa el resto de la API. */
const IsoDateTimeSchema = z.iso.datetime({
  offset: true,
  error: 'El instante debe ser ISO-8601 con zona horaria.',
});

export const PlanDraftRequestSchema = z.object({
  departureAt: IsoDateTimeSchema,
  orderMode: OrderModeSchema,
  pivotShipmentId: z.string().uuid('pivotShipmentId inválido.').optional(),
  stops: z.array(PlanStopInputSchema).min(1, 'Agrega al menos una parada.').max(50),
});
export type PlanDraftRequest = z.infer<typeof PlanDraftRequestSchema>;

export const ReserveShipmentsRequestSchema = z.object({
  shipmentIds: z.array(z.string().uuid()).min(1).max(100),
});
export type ReserveShipmentsRequest = z.infer<typeof ReserveShipmentsRequestSchema>;

export const ReservationConflictSchema = z.object({
  shipmentId: z.string().uuid(),
  supervisorName: z.string(),
  reservedAt: z.string(),
});
export type ReservationConflict = z.infer<typeof ReservationConflictSchema>;

export const ReserveShipmentsResponseSchema = z.object({
  reservations: z.array(DispatchReservationSummarySchema),
  conflicts: z.array(ReservationConflictSchema),
});
export type ReserveShipmentsResponse = z.infer<typeof ReserveShipmentsResponseSchema>;

export const SaveTripRequestSchema = z.object({
  draftId: z.string().uuid('ID de armado inválido.'),
  departureAt: IsoDateTimeSchema,
  orderMode: OrderModeSchema,
  pivotShipmentId: z.string().uuid('pivotShipmentId inválido.').optional(),
  unitId: z.string().uuid('Selecciona la unidad.').optional().nullable(),
  operatorId: z.string().uuid('Selecciona el operador.').optional().nullable(),
  /**
   * Ayudantes en el orden elegido. El tope de cinco lo decide el backend para
   * responder `TRIP_TOO_MANY_ASSISTANTS` en vez de un `VALIDATION_ERROR`
   * genérico (E02-REQ-37).
   */
  assistantIds: z.array(z.string().uuid('assistantId inválido.')).optional(),
  confirmOperatorBusy: z.boolean().optional(),
  /**
   * Sin mínimo: el cálculo exige una parada, pero el guardado responde
   * `TRIP_EMPTY` con su propio código en vez de un `VALIDATION_ERROR` genérico
   * (E02-REQ-33).
   */
  stops: z.array(PlanStopInputSchema).max(50),
});
export type SaveTripRequest = z.infer<typeof SaveTripRequestSchema>;

/** Viaje abierto que ocupa una unidad o un operador (E02-REQ-38, E02-REQ-40). */
export const CrewAvailabilityTripSchema = z.object({
  tripId: z.string().uuid(),
  tripNumber: z.number().int(),
  status: TripStatusSchema,
});
export type CrewAvailabilityTrip = z.infer<typeof CrewAvailabilityTripSchema>;

/**
 * Ocupación leída antes de guardar: el viaje abierto de la unidad y del
 * operador, sin filtrar por fecha. `null` cuando está libre.
 */
export const CrewAvailabilitySchema = z.object({
  unit: CrewAvailabilityTripSchema.nullable(),
  operator: CrewAvailabilityTripSchema.nullable(),
});
export type CrewAvailability = z.infer<typeof CrewAvailabilitySchema>;

export const CrewAvailabilityQuerySchema = z.object({
  unitId: z.string().uuid('unitId inválido.').optional(),
  operatorId: z.string().uuid('operatorId inválido.').optional(),
});
export type CrewAvailabilityQuery = z.infer<typeof CrewAvailabilityQuerySchema>;

/* ------------------------------------------------------------------ *
 * Vida del viaje y cancelación (E02-S5)
 * ------------------------------------------------------------------ */

/**
 * Listado del día operativo. El cursor es el id del último viaje y la llave es
 * `(operational_date, trip_number)`, así que la página siguiente empieza después
 * de ese consecutivo.
 */
export const TripListQuerySchema = z.object({
  date: DispatchShipmentDateSchema,
  status: TripStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
  cursor: z.string().uuid('cursor inválido.').optional(),
});
export type TripListQuery = z.input<typeof TripListQuerySchema>;

export const TripListResponseSchema = z.object({
  items: z.array(TripSummarySchema),
  counts: z.object({ total: z.number().int().nonnegative() }),
  nextCursor: z.string().uuid().nullable(),
});
export type TripListResponse = z.infer<typeof TripListResponseSchema>;

/**
 * Edición de paradas y orden con el viaje `asignado` (E02-REQ-23). La salida es
 * opcional: sin ella se conserva la vigente. La edición no reserva envíos.
 */
export const UpdateTripStopsRequestSchema = z.object({
  departureAt: IsoDateTimeSchema.optional(),
  orderMode: OrderModeSchema,
  stops: z.array(PlanStopInputSchema).min(1, 'Agrega al menos una parada.').max(50),
});
export type UpdateTripStopsRequest = z.infer<typeof UpdateTripStopsRequestSchema>;

/** Corrección de personas: la unidad viaja solo para detectar el intento (INV-19). */
export const UpdateTripCrewRequestSchema = z.object({
  operatorId: z.string().uuid('Selecciona el operador.'),
  assistantIds: z.array(z.string().uuid('assistantId inválido.')).optional(),
  unitId: z.string().uuid('unitId inválido.').optional(),
});
export type UpdateTripCrewRequest = z.infer<typeof UpdateTripCrewRequestSchema>;

/** Salida manual con hora real opcional; sin ella se usa el reloj del backend. */
export const DepartTripRequestSchema = z
  .object({ occurredAt: IsoDateTimeSchema.optional() })
  .optional();
export type DepartTripRequest = z.infer<typeof DepartTripRequestSchema>;

/** La anulación admite motivo; el viaje se anula antes del arranque (E02-REQ-29). */
export const CancelTripRequestSchema = z
  .object({ reason: z.string().trim().max(500).nullable().optional() })
  .optional();
export type CancelTripRequest = z.infer<typeof CancelTripRequestSchema>;

/** Conclusión de una solicitud de cancelación desde el tablero (E02-REQ-44). */
export const ConcludeCancellationRequestSchema = z.object({
  orderId: z.string().uuid('orderId inválido.'),
  reason: z.string().trim().max(500).nullable().optional(),
});
export type ConcludeCancellationRequest = z.infer<typeof ConcludeCancellationRequestSchema>;

/**
 * Cierre manual del viaje (`E05-REQ-48`, `E05-REQ-50`).
 *
 * Sin `closedAt` la hora sale de la última entrada al corralón posterior al
 * arranque o, si no la hay, del reloj del backend. El esquema solo valida el
 * formato: que la hora no sea anterior a la salida ni futura lo decide el
 * servicio con la fila bloqueada, porque depende de `started_at`.
 */
export const CloseTripRequestSchema = z
  .object({
    closedAt: IsoDateTimeSchema.optional(),
    reason: z.string().trim().max(500).nullable().optional(),
  })
  .optional();
export type CloseTripRequest = z.infer<typeof CloseTripRequestSchema>;

/**
 * Exclusión manual del veredicto (`E05-REQ-57`). El motivo es obligatorio: la
 * exclusión es una decisión con autor y razón, no un borrado.
 */
export const ExcludeTripRequestSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, 'Escribe el motivo de la exclusión.')
    .max(500, 'El motivo no puede pasar de 500 caracteres.'),
});
export type ExcludeTripRequest = z.infer<typeof ExcludeTripRequestSchema>;

/**
 * Aviso `pending` del tablero enriquecido con su viaje: la franja ofrece
 * `Atender` sobre el pedido y el viaje implicados (E02-REQ-43).
 */
export const DispatchBoardPendingNoticeSchema = BoardNoticeSchema.extend({
  tripId: z.string().uuid(),
  tripNumber: z.number().int(),
});
export type DispatchBoardPendingNotice = z.infer<typeof DispatchBoardPendingNoticeSchema>;

/**
 * Aviso derivado al leer, sin fila propia ni cron: el viaje `asignado` que pasó
 * veinte minutos su salida planeada (AD-26, E02-REQ-54).
 */
export const DispatchBoardDerivedNoticeSchema = z.object({
  kind: z.literal('trip_not_started'),
  tripId: z.string().uuid(),
  tripNumber: z.number().int(),
  unitCode: z.string(),
  operatorFullName: z.string(),
  plannedDepartureAt: z.string(),
  minutesLate: z.number().int().nonnegative(),
});
export type DispatchBoardDerivedNotice = z.infer<typeof DispatchBoardDerivedNoticeSchema>;

export const DispatchBoardQuerySchema = z.object({
  since: IsoDateTimeSchema.optional(),
});
export type DispatchBoardQuery = z.infer<typeof DispatchBoardQuerySchema>;

export const DispatchBoardSchema = z.object({
  pendingCancellations: z.array(DispatchBoardPendingNoticeSchema),
  notStarted: z.array(DispatchBoardDerivedNoticeSchema),
  serverTime: z.string(),
});
export type DispatchBoard = z.infer<typeof DispatchBoardSchema>;

/** Costura interna E05 → E02 para el arranque por telemetría (E02-REQ-24, INV-3). */
export const StartByUnitRequestSchema = z.object({
  unitId: z.string().uuid('unitId inválido.'),
  occurredAt: IsoDateTimeSchema,
});
export type StartByUnitRequest = z.infer<typeof StartByUnitRequestSchema>;

/* ------------------------------------------------------------------ *
 * Ingesta de telemetría (E05-S1)
 * ------------------------------------------------------------------ */

/** Fuente declarada de cada punto (INV-1). Plan y real no se mezclan. */
export const TELEMETRY_SOURCES = ['localizador', 'telefono'] as const;
export type TelemetrySource = (typeof TELEMETRY_SOURCES)[number];
export const TelemetrySourceSchema = z.enum(TELEMETRY_SOURCES);

/**
 * Lo que no resuelve se guarda crudo y visible: un sobre inválido se distingue
 * de un equipo sin alta, para que una flota entera en cuarentena se lea como
 * un error de contrato y no como equipos sin unidad (D-6).
 */
export const QUARANTINE_REASONS = [
  'imei_sin_unidad',
  'payload_invalido',
  'fuera_de_ventana',
] as const;
export type QuarantineReason = (typeof QUARANTINE_REASONS)[number];
export const QuarantineReasonSchema = z.enum(QUARANTINE_REASONS);

/** Estado de reporte de un equipo, derivado de su última posición aceptada. */
export const DEVICE_STATUSES = ['reportando', 'mudo', 'sin_telemetria'] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];
export const DeviceStatusSchema = z.enum(DEVICE_STATUSES);

/** Dentro de estos minutos el equipo está `reportando`; después, `mudo`. */
export const DEVICE_REPORTING_WINDOW_MINUTES = 15;

/**
 * Sobre de reenvío JSON de Traccar (contrato de entrada, no una invención
 * nuestra). `device.id`, `position.id` y `position.deviceId` son identificadores
 * internos de Traccar: se aceptan y se descartan, nunca se guardan.
 */
export const TraccarForwardedPositionSchema = z
  .object({
    device: z
      .object({
        id: z.number().optional(),
        uniqueId: z.string(),
      })
      .loose(),
    position: z
      .object({
        id: z.number().optional(),
        deviceId: z.number().optional(),
        fixTime: z.string(),
        latitude: z.number(),
        longitude: z.number(),
        /** Nudos; el backend convierte a km/h antes de guardar. */
        speed: z.number().nullable().optional(),
        course: z.number().nullable().optional(),
        valid: z.boolean().optional(),
        attributes: z
          .object({ ignition: z.boolean().nullable().optional() })
          .loose()
          .nullable()
          .optional(),
      })
      .loose(),
  })
  .loose();
export type TraccarForwardedPosition = z.infer<typeof TraccarForwardedPositionSchema>;

/**
 * Una posición por petición —lo que envía Traccar— o un lote de 1 a 500 para
 * reenvíos manuales y pruebas. El cuerpo se valida a la ligera a propósito: un
 * sobre ilegible no es un `400`, se cuarentena y responde `200` (E05-REQ-05).
 */
export const IngestBatchRequestSchema = z.object({
  positions: z
    .array(z.unknown())
    .min(1, 'Envía al menos una posición.')
    .max(500, 'Un lote admite como máximo 500 posiciones.'),
});
export type IngestBatchRequest = z.infer<typeof IngestBatchRequestSchema>;

export const IngestRequestSchema = z.union([
  IngestBatchRequestSchema,
  // Un sobre suelto de Traccar. Se excluye cualquier cuerpo con `positions`
  // para que un lote fuera de 1..500 no se cuele por esta rama y responda 400.
  z
    .record(z.string(), z.unknown())
    .refine((value) => !('positions' in value), 'Lote de posiciones inválido.'),
]);
export type IngestRequest = z.infer<typeof IngestRequestSchema>;

export const IngestSummarySchema = z.object({
  accepted: z.number().int().nonnegative(),
  duplicated: z.number().int().nonnegative(),
  quarantined: z.number().int().nonnegative(),
});
export type IngestSummary = z.infer<typeof IngestSummarySchema>;

/**
 * Pulso de reporte de una unidad, de cualquier fuente (`AD-32`). El estado de
 * ingesta de esta historia lo deriva de `devices.last_seen_at`; el mapa vivo lo
 * leerá de `unit_reporting`.
 */
export const ReportingStatusSchema = z.object({
  lastSeenAt: z.string().nullable(),
  lastValidPointAt: z.string().nullable(),
  lastSource: TelemetrySourceSchema.nullable(),
  status: DeviceStatusSchema,
});
export type ReportingStatus = z.infer<typeof ReportingStatusSchema>;

/** Una corrida del barrido; `error` no nulo es una corrida que no confirmó. */
export const IngestRunSchema = z.object({
  id: z.string().uuid(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  devices: z.number().int().nonnegative(),
  accepted: z.number().int().nonnegative(),
  duplicated: z.number().int().nonnegative(),
  quarantined: z.number().int().nonnegative(),
  error: z.string().nullable(),
});
export type IngestRun = z.infer<typeof IngestRunSchema>;

/** Un equipo activo con su última marca y su estado de reporte. */
export const IngestDeviceStatusSchema = z.object({
  imei: z.string(),
  /** Nulo mientras E07 no le asigne unidad: sus puntos van a cuarentena. */
  unitCode: z.string().nullable(),
  lastSeenAt: z.string().nullable(),
  lastPointAt: z.string().nullable(),
  status: DeviceStatusSchema,
});
export type IngestDeviceStatus = z.infer<typeof IngestDeviceStatusSchema>;

export const IngestStatusSchema = z.object({
  lastSweepRun: IngestRunSchema.nullable(),
  devices: z.array(IngestDeviceStatusSchema),
  quarantinedLast24h: z.number().int().nonnegative(),
  corralonConfigured: z.boolean(),
});
export type IngestStatus = z.infer<typeof IngestStatusSchema>;

export const StartByUnitResponseSchema = z.object({
  trip: DispatchTripSummaryRefSchema.nullable(),
  started: z.boolean(),
});
export type StartByUnitResponse = z.infer<typeof StartByUnitResponseSchema>;

/* ------------------------------------------------------------------ *
 * Posición viva y flujo en streaming (E05-S2)
 * ------------------------------------------------------------------ */

/** Geocerca: solo el corralón es fila; corredor y parada se derivan (AD-35). */
export const GEOFENCE_KINDS = ['corredor', 'parada', 'corralon', 'sitio'] as const;
export type GeofenceKind = (typeof GEOFENCE_KINDS)[number];
export const GeofenceKindSchema = z.enum(GEOFENCE_KINDS);

export const GEOFENCE_EVENTS = ['entrada', 'salida'] as const;
export type GeofenceEventKind = (typeof GEOFENCE_EVENTS)[number];
export const GeofenceEventKindSchema = z.enum(GEOFENCE_EVENTS);

export const ALERT_TYPES = [
  'arranque_sin_telemetria',
  'demora',
  'salida_de_corredor',
  'corralon_fuera_de_hora',
  'envios_abiertos',
  'cierre_sugerido',
  'viaje_sin_cerrar',
] as const;
export type AlertType = (typeof ALERT_TYPES)[number];
export const AlertTypeSchema = z.enum(ALERT_TYPES);

/** Una alerta activa por condición; resolver la cierra con autor y hora (INV-3). */
export const ALERT_STATUSES = ['activa', 'resuelta', 'descartada'] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number];
export const AlertStatusSchema = z.enum(ALERT_STATUSES);

export const ALERT_RESOLUTIONS = ['atendido', 'falso_positivo'] as const;
export type AlertResolution = (typeof ALERT_RESOLUTIONS)[number];
export const AlertResolutionSchema = z.enum(ALERT_RESOLUTIONS);

export const TRIP_VERDICTS = ['completo', 'incompleto', 'excluido'] as const;
export type TripVerdict = (typeof TRIP_VERDICTS)[number];
export const TripVerdictSchema = z.enum(TRIP_VERDICTS);

/**
 * Regla versionada del veredicto (`AD-38`). Cambiar la regla sube la versión;
 * los veredictos guardados conservan la suya y no se recalculan (`INV-9`).
 */
export const VERDICT_RULE_VERSION = 1;

/**
 * Tamaño de la celda de cobertura. Diez minutos y no cinco por la cadencia: con
 * 300 s detenido una celda de 5 minutos queda en el límite y un punto en el
 * borde deja la vecina vacía sin que falte telemetría. Con 10 minutos entran dos
 * puntos por celda y el hueco que se ve es un hueco real.
 */
export const COVERAGE_CELL_MINUTES = 10;

/** Ventana de reconciliación del veredicto antes de congelarlo (`E05-REQ-59`). */
export const VERDICT_RECONCILIATION_HOURS_DEFAULT = 72;

/** Cobertura mínima provisional del dueño hasta que firme otro valor. */
export const VERDICT_MIN_COVERAGE_DEFAULT = 0.8;

/**
 * Quién cerró el viaje (`AD-37`): `manual` es el acto del supervisor con autor y
 * bitácora; `automatico`, la entrada sostenida al corralón, sin autor. La
 * jornada y el viaje en vivo la leen y la declaran; un viaje sin cierre la
 * lleva nula.
 */
export const CLOSE_SOURCES = ['automatico', 'manual'] as const;
export type CloseSource = (typeof CLOSE_SOURCES)[number];
export const CloseSourceSchema = z.enum(CLOSE_SOURCES);

/** Motivos con los que el flujo cierra una conexión abierta (AD-14, AD-33). */
export const STREAM_SESSION_REASONS = ['revoked', 'expired', 'password_required'] as const;
export type StreamSessionReason = (typeof STREAM_SESSION_REASONS)[number];
export const StreamSessionReasonSchema = z.enum(STREAM_SESSION_REASONS);

/**
 * Constantes del flujo (contrato `stream_*`). El proxy no comprime la ruta y el
 * lector consulta las proyecciones por `seq`; el pulso evita que el proxy cierre
 * la conexión y la revalidación de sesión no hace *sliding* (AD-33).
 */
export const STREAM_POLL_MS = 2000;
export const STREAM_HEARTBEAT_MS = 15_000;
export const STREAM_SESSION_RECHECK_MS = 300_000;
export const STREAM_MAX_CLIENTS = 20;

/** Posición viva de una unidad; cada punto declara su fuente (INV-1). */
export const LivePositionSchema = z.object({
  lat: z.number(),
  lng: z.number(),
  originTime: z.string(),
  source: TelemetrySourceSchema,
  speedKmh: z.number().nullable(),
  headingDeg: z.number().int().nullable(),
  ignition: z.boolean().nullable(),
  /** Antigüedad del dato en segundos, derivada en el backend. */
  ageSeconds: z.number().int().nonnegative(),
  seq: z.number().int().nonnegative(),
});
export type LivePosition = z.infer<typeof LivePositionSchema>;

/**
 * Una unidad activa con su posición viva —o `null`— y el pulso de reporte de
 * `unit_reporting`, que se escribe con todo punto aceptado (AD-32).
 */
export const UnitLiveSchema = z.object({
  unitId: z.string().uuid(),
  code: z.string(),
  plate: z.string().nullable(),
  position: LivePositionSchema.nullable(),
  reporting: ReportingStatusSchema,
});
export type UnitLive = z.infer<typeof UnitLiveSchema>;

export const UnitListSchema = z.object({
  units: z.array(UnitLiveSchema),
  serverTime: z.string(),
  seq: z.number().int().nonnegative(),
});
export type UnitList = z.infer<typeof UnitListSchema>;

/** Lectura viva de un viaje; el ETA vivo no reescribe el plan (AD-34). */
export const TripLiveStatusSchema = z.object({
  tripId: z.string().uuid(),
  tripNumber: z.number().int(),
  status: TripStatusSchema,
  nextStopId: z.string().uuid().nullable(),
  etaAt: z.string().nullable(),
  delayMinutes: z.number().int().nullable(),
  distanceRemainingM: z.number().int().nullable(),
  coverageRatio: z.number().nullable(),
  /** `null` mientras el viaje no tenga veredicto guardado. */
  verdict: TripVerdictSchema.nullable(),
  computedAt: z.string().nullable(),
  seq: z.number().int().nonnegative(),
});
export type TripLiveStatus = z.infer<typeof TripLiveStatusSchema>;

export const TelemetryAlertSchema = z.object({
  id: z.string().uuid(),
  type: AlertTypeSchema,
  status: AlertStatusSchema,
  unitId: z.string().uuid(),
  unitCode: z.string(),
  tripId: z.string().uuid().nullable(),
  tripStopId: z.string().uuid().nullable(),
  openedAt: z.string(),
  originTime: z.string(),
  detail: z.record(z.string(), z.unknown()),
  seq: z.number().int().nonnegative(),
  resolvedAt: z.string().nullable(),
  resolvedBy: z.string().uuid().nullable(),
  resolutionNote: z.string().nullable(),
});
export type TelemetryAlert = z.infer<typeof TelemetryAlertSchema>;

/** Primer evento del flujo: la verdad completa, también al reanudar (AD-33). */
export const StreamSnapshotSchema = z.object({
  units: z.array(UnitLiveSchema),
  alerts: z.array(TelemetryAlertSchema),
  trips: z.array(TripLiveStatusSchema),
  serverTime: z.string(),
  seq: z.number().int().nonnegative(),
});
export type StreamSnapshot = z.infer<typeof StreamSnapshotSchema>;

/** `event: session` con el motivo del cierre, nunca un evento de datos. */
export const StreamSessionEventSchema = z.object({
  reason: StreamSessionReasonSchema,
});
export type StreamSessionEvent = z.infer<typeof StreamSessionEventSchema>;

/**
 * Cursor del flujo (`seq`): entero no negativo que el lector compara en
 * JavaScript. Más allá de `Number.MAX_SAFE_INTEGER` deja de ser exacto y una
 * página podría perder filas, así que un cursor imposible es un `400` en los
 * dos caminos que lo aceptan: la lista de alertas y el flujo (`E05-REQ-35`).
 */
export const StreamCursorSchema = z
  .string()
  .regex(/^\d+$/, 'El cursor debe ser un entero no negativo.')
  .refine((value) => Number.isSafeInteger(Number(value)), {
    message: 'El cursor debe ser un entero seguro.',
  });

/** `?since=` del flujo: el mismo cursor seguro que la lista. */
export const TelemetryStreamQuerySchema = z.object({
  since: StreamCursorSchema.optional(),
});
export type TelemetryStreamQuery = z.infer<typeof TelemetryStreamQuerySchema>;

/* ------------------------------------------------------------------ *
 * Alertas del tablero (E05-S3)
 * ------------------------------------------------------------------ */

/**
 * Listado de alertas (`E05-REQ-35`). Por defecto solo las activas, ordenadas
 * por hora de origen; `since` es el cursor del flujo —la misma fila que lee el
 * tablero— y `limit` acota la página sin cambiar el conteo.
 */
export const AlertListQuerySchema = z.object({
  status: AlertStatusSchema.optional(),
  since: StreamCursorSchema.optional(),
  limit: z.coerce.number().int().min(1).max(500).optional().default(100),
});
export type AlertListQuery = z.input<typeof AlertListQuerySchema>;

export const AlertListSchema = z.object({
  items: z.array(TelemetryAlertSchema),
  counts: z.object({ activa: z.number().int().nonnegative() }),
});
export type AlertList = z.infer<typeof AlertListSchema>;

/** `atendido` resuelve; `falso_positivo` descarta. La nota es opcional. */
export const ResolveAlertRequestSchema = z.object({
  resolution: AlertResolutionSchema,
  note: z.string().trim().max(500).nullable().optional(),
});
export type ResolveAlertRequest = z.infer<typeof ResolveAlertRequestSchema>;

export const AlertIdParamsSchema = z.object({
  id: z.string().uuid('id inválido.'),
});
export type AlertIdParams = z.infer<typeof AlertIdParamsSchema>;

/* ------------------------------------------------------------------ *
 * Jornada de la unidad y viaje en vivo (E05-S5)
 * ------------------------------------------------------------------ */

/**
 * Acotación del recálculo del ETA vivo (`AD-34`, `E05-REQ-45`): como máximo
 * una vez cada 60 s por viaje, o antes si la unidad se movió más de 200 m desde
 * el punto con el que se calculó. Los dos valores vienen del contrato de E05.
 */
export const ETA_RECOMPUTE_SECONDS = 60;
export const ETA_RECOMPUTE_DISTANCE_M = 200;

/**
 * Umbral de demora de E02 (`delivery_alert_minutes`), el único del sistema: la
 * alerta de `demora` abre al superarlo y la pantalla lo usa para señalar solo el
 * exceso, no el atraso que aún está dentro del plazo (`E05-REQ-46`).
 */
export const DELIVERY_ALERT_MINUTES = 20;

/**
 * `?date=` de la jornada de la unidad (`E05-REQ-40`).
 *
 * Tiene su propio validador y no hereda el de despacho: la fecha de la jornada
 * es un día calendario de `APP_TIMEZONE` que el backend resuelve a su rango UTC,
 * no un día operativo de E02 con su semántica de salida y cierre.
 */
export const JourneyDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener formato YYYY-MM-DD.')
  .refine(isValidCalendarDate, 'La fecha no es válida.')
  .optional();

/**
 * `?date=` de la jornada. Sin fecha, el día de hoy en `APP_TIMEZONE`.
 */
export const JourneyQuerySchema = z.object({
  date: JourneyDateSchema,
});
export type JourneyQuery = z.input<typeof JourneyQuerySchema>;

export const TelemetryUnitIdParamsSchema = z.object({
  id: z.string().uuid('ID de unidad inválido.'),
});
export type TelemetryUnitIdParams = z.infer<typeof TelemetryUnitIdParamsSchema>;

/**
 * Qué fue cada entrada de la línea de tiempo (`JourneyEntry` del contrato).
 *
 * `entrega` queda **reservada**: la jornada de E05 no produce entregas (son de
 * la app del operador) y la pantalla la pinta cruda en vez de inventar un
 * detalle. Existe para que el contrato de la línea de tiempo no cambie cuando
 * otra épica la emita.
 */
export const JOURNEY_ENTRY_KINDS = [
  'punto',
  'geocerca',
  'alerta',
  'viaje',
  'entrega',
  'bitacora',
] as const;
export type JourneyEntryKind = (typeof JOURNEY_ENTRY_KINDS)[number];
export const JourneyEntryKindSchema = z.enum(JOURNEY_ENTRY_KINDS);

/**
 * Punto efectivo de la jornada: presencia y trazo. Solo preferidos (la misma
 * `isPreferred` que aplicó el ingestor) y con fix, que es lo que `D-3` llama
 * punto efectivo; el cubierto y el que no tiene fix siguen en `entries`.
 */
export const JourneyPointSchema = z.object({
  lat: z.number(),
  lng: z.number(),
  at: z.string(),
  source: TelemetrySourceSchema,
  speedKmh: z.number().nullable(),
  valid: z.boolean(),
});
export type JourneyPoint = z.infer<typeof JourneyPointSchema>;

/**
 * Una entrada de la línea de tiempo, ya ordenada por hora de origen. El
 * `payload` de un punto lleva `preferred` para que la pantalla declare qué
 * punto aportó la presencia y cuál solo corroboró (`AD-31`, `INV-1`).
 */
export const JourneyEntrySchema = z.object({
  kind: JourneyEntryKindSchema,
  originTime: z.string(),
  payload: z.record(z.string(), z.unknown()),
});
export type JourneyEntry = z.infer<typeof JourneyEntrySchema>;

/**
 * Viaje del día operativo dentro de la jornada. `closeSource`, `verdict` y
 * `coverageRatio` viajan nulos mientras no haya cierre ni veredicto guardado: un
 * viaje sin fila en `trip_verdicts` todavía no está juzgado (`AD-38`), y la
 * cobertura es la que ese juicio guardó, no una métrica recalculada al leer.
 */
export const JourneyTripSchema = z.object({
  tripId: z.string().uuid(),
  tripNumber: z.number().int(),
  status: TripStatusSchema,
  startedAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  closeSource: CloseSourceSchema.nullable(),
  verdict: TripVerdictSchema.nullable(),
  coverageRatio: z.number().nullable(),
  plannedRoute: PlannedRouteSchema.nullable(),
});
export type JourneyTrip = z.infer<typeof JourneyTripSchema>;

/**
 * La jornada compuesta por el backend (`E05-REQ-40`, `KR-1.1`): el cliente
 * pinta y no une fuentes.
 */
export const UnitJourneySchema = z.object({
  unit: CatalogUnitSchema,
  date: z.string(),
  trips: z.array(JourneyTripSchema),
  points: z.array(JourneyPointSchema),
  entries: z.array(JourneyEntrySchema),
  summary: z.object({
    pointCount: z.number().int().nonnegative(),
    distanceMeters: z.number().int().nonnegative(),
    firstAt: z.string().nullable(),
    lastAt: z.string().nullable(),
  }),
});
export type UnitJourney = z.infer<typeof UnitJourneySchema>;

/**
 * Trayectoria real de un viaje (`E05-REQ-42`): solo los cuatro datos que el
 * contrato declara más la fuente. Es la lectura que `E08` comparará contra el
 * plan; E05 solo la sirve (`INV-10`).
 */
export const TripTrackPointSchema = JourneyPointSchema.omit({ speedKmh: true });
export type TripTrackPoint = z.infer<typeof TripTrackPointSchema>;

export const TripTrackSchema = z.object({
  tripId: z.string().uuid(),
  points: z.array(TripTrackPointSchema),
});
export type TripTrack = z.infer<typeof TripTrackSchema>;

/* ------------------------------------------------------------------ *
 * Corralón y parámetros del seguimiento (E09-S4)
 * ------------------------------------------------------------------ */

/**
 * La geocerca del corralón tal como la edita el administrador (`REQ-01`).
 *
 * `updatedByName` sale de `COALESCE(updated_by, created_by)`: pinta el último
 * cambio y, sin él, el autor del alta —nulo cuando la sembró la migración—. El
 * radio es el único del sistema (`AD-35`): no se duplica en `company_settings`.
 */
export const AdminCorralonSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  lat: z.number(),
  lng: z.number(),
  radiusM: z.number().int(),
  isActive: z.boolean(),
  updatedAt: z.string(),
  updatedByName: z.string().nullable(),
});
export type AdminCorralon = z.infer<typeof AdminCorralonSchema>;

/**
 * Los seis parámetros del seguimiento con su autor y hora (`AD-39`, `REQ-03`).
 * Con `updatedAt` y `updatedByName` nulos la fila la sembró la instalación y la
 * tarjeta dice «sin cambios desde la instalación».
 */
export const AdminTrackingSettingsSchema = z.object({
  corridorWidthM: z.number().int(),
  stopRadiusM: z.number().int(),
  /** `HH:MM` de `APP_TIMEZONE`, tal como lo devuelve `to_char(..., 'HH24:MI')`. */
  corralonExpectedArrival: z.string(),
  corralonToleranceMinutes: z.number().int(),
  verdictMinCoverage: z.number(),
  verdictReconciliationHours: z.number().int(),
  updatedAt: z.string().nullable(),
  updatedByName: z.string().nullable(),
});
export type AdminTrackingSettings = z.infer<typeof AdminTrackingSettingsSchema>;

/**
 * Lectura única de la pantalla: sin geocerca, `corralon` viaja nulo y la
 * píldora dice «Corralón pendiente»; los parámetros siempre existen porque la
 * base los declara con valor por defecto.
 */
export const AdminTrackingSchema = z.object({
  corralon: AdminCorralonSchema.nullable(),
  settings: AdminTrackingSettingsSchema,
});
export type AdminTracking = z.infer<typeof AdminTrackingSchema>;

/** Entero acotado con un solo mensaje de rango, como los minutos del despacho. */
function trackingIntSchema(subject: string, min: number, max: number) {
  const bounds = `${subject} debe estar entre ${min} y ${max}.`;
  return z
    .number({ error: `${subject} debe ser un número entero entre ${min} y ${max}.` })
    .int(`${subject} debe ser un número entero.`)
    .min(min, bounds)
    .max(max, bounds);
}

/**
 * El pin viaja **sin acotar** y viaja anulable: la ruta lo fusiona con la fila
 * y responde `fields.pin` tanto para el pin vacío como para `(0, 0)`, que es lo
 * que `REQ-01` pide. El radio sí lo acota Zod, con el mismo rango del `CHECK`.
 */
const CorralonCoordinateSchema = z
  .number({ error: 'Coordenada inválida.' })
  .finite('Coordenada inválida.');

export const UpdateCorralonRequestSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Ingresa el nombre del corralón.')
      .max(150, 'El nombre no puede exceder 150 caracteres.'),
    lat: CorralonCoordinateSchema.nullable().optional(),
    lng: CorralonCoordinateSchema.nullable().optional(),
    radiusM: trackingIntSchema('El radio del corralón', 10, 5000),
  })
  .strict();
export type UpdateCorralonRequest = z.infer<typeof UpdateCorralonRequestSchema>;

/**
 * Los seis parámetros se guardan juntos en un solo `PUT`, como los del
 * despacho: el formulario manda la tarjeta completa y el `400` nombra el campo.
 *
 * La cobertura se rechaza en `0` (`> 0` y `≤ 1`) aunque el `CHECK` admita `0`:
 * el veredicto interpreta cualquier valor `≤ 0` como `0,80`, así que guardar un
 * cero sería una mentira silenciosa. La hora es `HH:MM` de reloj local; el
 * backend la guarda en `TIME` y la devuelve con `to_char`.
 */
const TrackingArrivalSchema = z
  .string({ error: 'La hora esperada del corralón debe tener formato HH:MM.' })
  .trim()
  .regex(
    /^([01]\d|2[0-3]):[0-5]\d$/,
    'La hora esperada del corralón debe tener formato HH:MM, de 00:00 a 23:59.',
  );

/**
 * `NUMERIC(5, 4)` redondea cualquier valor por debajo de `0,0001` a `0`, y el
 * veredicto interpreta `≤ 0` como `0,80`: aceptar `0,00001` sería guardar una
 * mentira silenciosa, así que el mínimo se exige aquí y no solo en el `CHECK`.
 */
const MIN_VERDICT_COVERAGE = 0.0001;

const TrackingCoverageSchema = z
  .number({ error: 'La cobertura mínima debe ser un número entre 0.0001 y 1.' })
  .min(
    MIN_VERDICT_COVERAGE,
    'La cobertura mínima debe ser mayor o igual a 0.0001: por debajo, la base la guardaría como 0 y el veredicto la leería como 0,80.',
  )
  .max(1, 'La cobertura mínima no puede exceder 1.');

export const UpdateTrackingSettingsRequestSchema = z
  .object({
    corridorWidthM: trackingIntSchema('El ancho del corredor', 100, 5000),
    stopRadiusM: trackingIntSchema('El radio de parada', 20, 1000),
    corralonExpectedArrival: TrackingArrivalSchema,
    corralonToleranceMinutes: trackingIntSchema('La tolerancia del corralón', 0, 720),
    verdictMinCoverage: TrackingCoverageSchema,
    verdictReconciliationHours: trackingIntSchema(
      'La ventana de reconciliación',
      1,
      720,
    ),
  })
  .strict();
export type UpdateTrackingSettingsRequest = z.infer<typeof UpdateTrackingSettingsRequestSchema>;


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
export const FUEL_GAP_RETRY_MINUTES = [15, 30, 60] as const;
export const FUEL_GAP_RETRY_MAX_MINUTES = 60;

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
