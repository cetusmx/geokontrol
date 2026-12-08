import { describe, expect, it } from 'vitest';
import {
  CreateUserRequestSchema,
  ERROR_CODES,
  LoginRequestSchema,
  MUST_CHANGE_PASSWORD_ROUTE,
  REDIRECT_MAP,
  ROLES,
  UpdateCompanyRequestSchema,
  UpdateUserRequestSchema,
  getPostLoginRedirect,
  validatePasswordPolicy,
} from '../src/index.js';

describe('roles and redirects', () => {
  it('defines the 4 fixed roles and their landing routes', () => {
    expect(ROLES).toEqual(['vendedor', 'supervisor', 'dueno', 'administrador']);
    expect(REDIRECT_MAP).toEqual({
      vendedor: '/mostrador',
      supervisor: '/despacho',
      dueno: '/analisis',
      administrador: '/admin/cuentas',
    });
  });

  it('redirects to /cambiar-clave when mustChangePassword is true', () => {
    expect(getPostLoginRedirect({ role: 'vendedor', mustChangePassword: true })).toBe(
      MUST_CHANGE_PASSWORD_ROUTE,
    );
    expect(getPostLoginRedirect({ role: 'administrador', mustChangePassword: false })).toBe(
      '/admin/cuentas',
    );
  });
});

describe('password policy and DTO schemas', () => {
  it('enforces >= 10 chars, non-blank, and distinct from current password', () => {
    expect(validatePasswordPolicy('short123')).toEqual({
      valid: false,
      violations: ['La contraseña debe tener al menos 10 caracteres.'],
    });
    expect(validatePasswordPolicy('          ')).toEqual({
      valid: false,
      violations: ['La contraseña no puede estar compuesta solo por espacios.'],
    });
    expect(validatePasswordPolicy('Temporal123!', 'Temporal123!')).toEqual({
      valid: false,
      violations: ['La nueva contraseña debe ser distinta a la contraseña actual o temporal.'],
    });
    expect(validatePasswordPolicy('NuevaClaveSegura1!', 'Temporal123!')).toEqual({
      valid: true,
      violations: [],
    });
  });

  it('normalizes mixed-case username on login and create-user', () => {
    const login = LoginRequestSchema.parse({ username: '  R.Salazar ', password: 'secret' });
    expect(login.username).toBe('r.salazar');

    const created = CreateUserRequestSchema.parse({
      username: ' C.Mendoza ',
      fullName: 'Carla Mendoza',
      role: 'vendedor',
      temporaryPassword: 'TempPassword123',
    });
    expect(created.username).toBe('c.mendoza');
  });

  it('rejects empty PATCH user payloads and out-of-range company coordinates', () => {
    expect(UpdateUserRequestSchema.safeParse({}).success).toBe(false);
    expect(
      UpdateCompanyRequestSchema.safeParse({
        legalName: 'Ferretería SA',
        tradeName: 'Matriz',
        addressText: 'Blvd 1',
        distCenterLat: 91,
        distCenterLng: -101.6,
      }).success,
    ).toBe(false);
    expect(
      UpdateCompanyRequestSchema.safeParse({
        legalName: 'Ferretería SA',
        tradeName: 'Matriz',
        addressText: 'Blvd 1',
        distCenterLat: 21.1,
        distCenterLng: -181,
      }).success,
    ).toBe(false);
    expect(ERROR_CODES.LAST_ACTIVE_ADMIN_PROTECTED).toBe('LAST_ACTIVE_ADMIN_PROTECTED');
  });
});
