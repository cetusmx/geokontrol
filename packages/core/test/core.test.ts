import { describe, expect, it } from 'vitest';
import {
  CreateOrderRequestSchema,
  CreateUserRequestSchema,
  ERROR_CODES,
  LoginRequestSchema,
  MUST_CHANGE_PASSWORD_ROUTE,
  REDIRECT_MAP,
  ROLES,
  UpdateCompanyRequestSchema,
  UpdateUserRequestSchema,
  ValidatePinRequestSchema,
  getPostLoginRedirect,
  getTodayInTimezone,
  isPastDateInTimezone,
  isValidCalendarDate,
  normalizeCustomerName,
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

describe('E01-S2 order capture schemas, phone digits, and timezone date checks', () => {
  const validPayload = {
    erpFolio: '  REM-4821  ',
    probableDeliveryDate: '2026-12-08',
    customerName: '  Constructora del Bajío S.A.  ',
    deliveryAddressText: '  Blvd. Adolfo López Mateos 1420  ',
    contactPhone: '  477 812 3490  ',
    deliveryWindowText: '  08:00 a 14:00  ',
    notes: '   ',
    lat: 21.1167,
    lng: -101.6833,
    validationId: '01950000-0000-7000-8000-000000000001',
  };

  it('trims order fields, converts blank notes to null, and requires digits in phone', () => {
    const parsed = CreateOrderRequestSchema.parse(validPayload);
    expect(parsed.erpFolio).toBe('REM-4821');
    expect(parsed.customerName).toBe('Constructora del Bajío S.A.');
    expect(parsed.deliveryAddressText).toBe('Blvd. Adolfo López Mateos 1420');
    expect(parsed.contactPhone).toBe('477 812 3490');
    expect(parsed.deliveryWindowText).toBe('08:00 a 14:00');
    expect(parsed.notes).toBeNull();

    expect(
      CreateOrderRequestSchema.safeParse({ ...validPayload, erpFolio: '   ' }).success,
    ).toBe(false);
    expect(
      CreateOrderRequestSchema.safeParse({ ...validPayload, customerName: '  ' }).success,
    ).toBe(false);
    expect(
      CreateOrderRequestSchema.safeParse({ ...validPayload, deliveryAddressText: '' }).success,
    ).toBe(false);
    expect(
      CreateOrderRequestSchema.safeParse({ ...validPayload, deliveryWindowText: '  ' }).success,
    ).toBe(false);
    expect(
      CreateOrderRequestSchema.safeParse({ ...validPayload, contactPhone: 'sin-numero' }).success,
    ).toBe(false);
    expect(
      CreateOrderRequestSchema.safeParse({ ...validPayload, contactPhone: '---' }).success,
    ).toBe(false);
    expect(
      ValidatePinRequestSchema.safeParse({ lat: -91, lng: -101 }).success,
    ).toBe(false);
    expect(
      ValidatePinRequestSchema.safeParse({ lat: 21, lng: 181 }).success,
    ).toBe(false);
  });

  it('validates calendar dates and past dates in APP_TIMEZONE', () => {
    expect(isValidCalendarDate('2026-02-29')).toBe(false);
    expect(isValidCalendarDate('2026-12-08')).toBe(true);

    // 2026-12-08T04:00:00Z is 2026-12-07 22:00 in America/Mexico_City (UTC-6)
    const utcMorning = new Date('2026-12-08T04:00:00.000Z');
    expect(getTodayInTimezone('America/Mexico_City', utcMorning)).toBe('2026-12-07');
    expect(isPastDateInTimezone('2026-12-07', 'America/Mexico_City', utcMorning)).toBe(false);
    expect(isPastDateInTimezone('2026-12-06', 'America/Mexico_City', utcMorning)).toBe(true);
  });

  it('normalizes customer names by stripping accents and collapsing whitespace', () => {
    expect(normalizeCustomerName('  Constructora   del   Bajío  S.A. ')).toBe(
      'constructora del bajio s.a.',
    );
  });
});
