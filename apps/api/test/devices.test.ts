import { describe, expect, it } from 'vitest';
import {
  DeviceIntakeRequestSchema,
  DEVICE_ICCID_PATTERN,
  DEVICE_IMEI_PATTERN,
  DeviceListQuerySchema,
  ERROR_CODES,
  type DeviceIntakeRowRequest,
} from '@geokontrol/core';
import { normalizeIntakeRow } from '../src/dispositivos/intake.js';

function baseRow(overrides: Partial<DeviceIntakeRowRequest> = {}): DeviceIntakeRowRequest {
  return {
    imei: '356938035643809',
    iccid: '8952140000000012345',
    imeiCaptureSource: 'escaneo',
    iccidCaptureSource: 'escaneo',
    manualConfirmation: false,
    variantConfirmed: 'MCIB0',
    labelConfirmed: true,
    firmware: '03.27.07.Rev.00',
    simStatus: 'activa',
    unitId: null,
    ...overrides,
  };
}

describe('E07-S1 Dispositivos — validación de dominio y contrato', () => {
  it('exposes server-authoritative IMEI/ICCID patterns and E07 error codes', () => {
    expect(DEVICE_IMEI_PATTERN.test('356938035643809')).toBe(true);
    expect(DEVICE_IMEI_PATTERN.test('35693803564380')).toBe(false);
    expect(DEVICE_IMEI_PATTERN.test('35693803564380A')).toBe(false);
    expect(DEVICE_ICCID_PATTERN.test('895214000000001234')).toBe(true);
    expect(DEVICE_ICCID_PATTERN.test('8952140000000012345678')).toBe(true);
    expect(DEVICE_ICCID_PATTERN.test('89521400000000123')).toBe(false);
    expect(DEVICE_ICCID_PATTERN.test('895214000000001234567890123')).toBe(false);
    expect(ERROR_CODES.DEVICE_NOT_FOUND).toBe('DEVICE_NOT_FOUND');
    expect(ERROR_CODES.DEVICE_CONFIRMATION_REQUIRED).toBe('DEVICE_CONFIRMATION_REQUIRED');
    expect(ERROR_CODES.DEVICE_NO_CHANGE).toBe('DEVICE_NO_CHANGE');
    expect(ERROR_CODES.DEVICE_UNIT_NOT_ACTIVE).toBe('DEVICE_UNIT_NOT_ACTIVE');
    expect(ERROR_CODES.DEVICE_NOT_LINKED).toBe('DEVICE_NOT_LINKED');
    expect(ERROR_CODES.DEVICE_INACTIVE).toBe('DEVICE_INACTIVE');
  });

  it('normalizes valid scanned and manual rows', () => {
    const scanned = normalizeIntakeRow(baseRow());
    expect(scanned.staticReason).toBeNull();
    expect(scanned).toMatchObject({
      imei: '356938035643809',
      iccid: '8952140000000012345',
      manualException: false,
      manualConfirmed: false,
      variantConfirmed: 'MCIB0',
      firmware: '03.27.07.Rev.00',
      simStatus: 'activa',
    });

    const manual = normalizeIntakeRow(
      baseRow({
        imeiCaptureSource: 'manual',
        manualConfirmation: true,
        imei: ' 356938035643810 ',
        firmware: ' 03.28.00 ',
      }),
    );
    expect(manual.staticReason).toBeNull();
    expect(manual.manualException).toBe(true);
    expect(manual.manualConfirmed).toBe(true);
    expect(manual.imei).toBe('356938035643810');
    expect(manual.firmware).toBe('03.28.00');
  });

  it('classifies each rejected row reason in the contract catalog order', () => {
    expect(normalizeIntakeRow(baseRow({ imei: '123' })).staticReason).toBe('IMEI_INVALID');
    expect(normalizeIntakeRow(baseRow({ iccid: '123' })).staticReason).toBe('ICCID_INVALID');
    expect(
      normalizeIntakeRow(baseRow({ imeiCaptureSource: 'manual', manualConfirmation: false }))
        .staticReason,
    ).toBe('MANUAL_CAPTURE_UNCONFIRMED');
    expect(normalizeIntakeRow(baseRow({ variantConfirmed: 'otra' })).staticReason).toBe(
      'VARIANT_NOT_MCIB0',
    );
    expect(normalizeIntakeRow(baseRow({ variantConfirmed: null })).staticReason).toBe(
      'VARIANT_NOT_CONFIRMED',
    );
    expect(normalizeIntakeRow(baseRow({ labelConfirmed: false })).staticReason).toBe(
      'LABEL_NOT_CONFIRMED',
    );
    expect(normalizeIntakeRow(baseRow({ firmware: null })).staticReason).toBe('FIRMWARE_REQUIRED');
    expect(normalizeIntakeRow(baseRow({ simStatus: null })).staticReason).toBe(
      'SIM_STATUS_REQUIRED',
    );
  });

  it('accepts 1..100 batch rows and rejects empty/oversized/unknown payloads', () => {
    expect(DeviceIntakeRequestSchema.safeParse({ rows: [baseRow()] }).success).toBe(true);
    expect(DeviceIntakeRequestSchema.safeParse({ rows: [] }).success).toBe(false);
    expect(
      DeviceIntakeRequestSchema.safeParse({
        rows: Array.from({ length: 101 }, () => baseRow()),
      }).success,
    ).toBe(false);
    expect(
      DeviceIntakeRequestSchema.safeParse({ rows: [baseRow()], extra: true }).success,
    ).toBe(false);
  });

  it('validates inventory filters', () => {
    expect(DeviceListQuerySchema.safeParse({}).success).toBe(true);
    expect(
      DeviceListQuerySchema.safeParse({
        search: '3569',
        link: 'refaccion',
        verification: 'pendiente_revision',
        status: 'activo',
      }).success,
    ).toBe(true);
    expect(DeviceListQuerySchema.safeParse({ link: 'cualquiera' }).success).toBe(false);
    expect(DeviceListQuerySchema.safeParse({ unitId: 'no-uuid' }).success).toBe(false);
  });
});
