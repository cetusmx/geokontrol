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

export const UpdateCompanyRequestSchema = z.object({
  legalName: z.string().trim().min(1, 'Ingresa la razón social.').max(200),
  tradeName: z.string().trim().min(1, 'Ingresa el nombre comercial.').max(200),
  rfc: nullableTrimmed(20),
  phone: nullableTrimmed(30),
  addressText: z.string().trim().min(1, 'Ingresa el domicilio de referencia.').max(400),
  distCenterLat: z
    .number({ error: 'Latitud inválida.' })
    .finite('Latitud inválida.')
    .min(-90, 'La latitud debe estar entre -90 y 90.')
    .max(90, 'La latitud debe estar entre -90 y 90.'),
  distCenterLng: z
    .number({ error: 'Longitud inválida.' })
    .finite('Longitud inválida.')
    .min(-180, 'La longitud debe estar entre -180 y 180.')
    .max(180, 'La longitud debe estar entre -180 y 180.'),
});
export type UpdateCompanyRequest = z.infer<typeof UpdateCompanyRequestSchema>;

export const ErrorEnvelopeSchema = z.object({
  code: z.string(),
  message: z.string(),
  fields: z.record(z.string(), z.array(z.string())).optional(),
});
