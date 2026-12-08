export const ROLES = ['vendedor', 'supervisor', 'dueno', 'administrador'] as const;

export type Role = (typeof ROLES)[number];

export const USER_STATUSES = ['active', 'inactive'] as const;

export type UserStatus = (typeof USER_STATUSES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  vendedor: 'Vendedor',
  supervisor: 'Supervisor',
  dueno: 'Dueño',
  administrador: 'Administrador',
};

export const REDIRECT_MAP: Record<Role, string> = {
  vendedor: '/mostrador',
  supervisor: '/despacho',
  dueno: '/analisis',
  administrador: '/admin/cuentas',
};

export const MUST_CHANGE_PASSWORD_ROUTE = '/cambiar-clave';

/**
 * Resolves the post-authentication route for a user, forcing password
 * replacement when `mustChangePassword` is active.
 */
export function getPostLoginRedirect(user: { role: Role; mustChangePassword: boolean }): string {
  if (user.mustChangePassword) {
    return MUST_CHANGE_PASSWORD_ROUTE;
  }
  return REDIRECT_MAP[user.role];
}
