import { describe, expect, it } from 'vitest';
import {
  DeviceIntakeRequestSchema,
  DEVICE_ICCID_PATTERN,
  DEVICE_IMEI_PATTERN,
  DeviceListQuerySchema,
  ERROR_CODES,
  type DeviceIntakeRowRequest,
} from '@geokontrol/core';
import {
  VERIFICATION_CAUSES,
  VERIFICATION_CAUSES_FMC003,
  evaluateVerification,
  type VerificationEvaluationInput,
} from '../src/dispositivos/evaluation.js';
import { normalizeIntakeRow } from '../src/dispositivos/intake.js';
import { missingSignatureFields } from '../src/dispositivos/verification.js';

function baseRow(overrides: Partial<DeviceIntakeRowRequest> = {}): DeviceIntakeRowRequest {
  return {
    imei: '356938035643809',
    iccid: '8952140000000012345',
    imeiCaptureSource: 'escaneo',
    iccidCaptureSource: 'escaneo',
    manualConfirmation: false,
    model: 'FMC130',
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
    expect(ERROR_CODES.DEVICE_PHOTO_KIND_NOT_FOR_MODEL).toBe('DEVICE_PHOTO_KIND_NOT_FOR_MODEL');
  });

  it('requires and validates FMC130/FMC003 per row before variant MCIB0 in both models', () => {
    const fmc130 = normalizeIntakeRow(baseRow());
    expect(fmc130.staticReason).toBeNull();
    expect(fmc130.model).toBe('FMC130');
    const fmc003 = normalizeIntakeRow(baseRow({ model: 'FMC003' }));
    expect(fmc003.staticReason).toBeNull();
    expect(fmc003.model).toBe('FMC003');
    expect(normalizeIntakeRow(baseRow({ model: null })).staticReason).toBe('MODEL_NOT_CONFIRMED');
    expect(normalizeIntakeRow(baseRow({ model: '   ' })).staticReason).toBe('MODEL_NOT_CONFIRMED');
    const missing = normalizeIntakeRow({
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
    });
    expect(missing.staticReason).toBe('MODEL_NOT_CONFIRMED');
    expect(missing.model).toBeNull();
    const unknown = normalizeIntakeRow(baseRow({ model: 'FMC999' }));
    expect(unknown.staticReason).toBe('MODEL_UNKNOWN');
    expect(unknown.model).toBeNull();
    expect(normalizeIntakeRow(baseRow({ model: 'FMC003', variantConfirmed: 'otra' })).staticReason).toBe(
      'VARIANT_NOT_MCIB0',
    );
    expect(normalizeIntakeRow(baseRow({ model: 'FMC003', variantConfirmed: null })).staticReason).toBe(
      'VARIANT_NOT_CONFIRMED',
    );
    expect(
      normalizeIntakeRow(baseRow({ model: null, variantConfirmed: 'otra' })).staticReason,
    ).toBe('MODEL_NOT_CONFIRMED');
    expect(
      normalizeIntakeRow(
        baseRow({
          imeiCaptureSource: 'manual',
          manualConfirmation: false,
          model: 'FMC999',
        }),
      ).staticReason,
    ).toBe('MANUAL_CAPTURE_UNCONFIRMED');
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

const NOW = new Date('2026-12-17T16:24:35.000Z');
const UNIT_ID = '01950000-0000-7000-8000-000000000101';
const OTHER_UNIT_ID = '01950000-0000-7000-8000-000000000102';
const DRAFT = {
  startedAt: new Date('2026-12-17T16:20:00.000Z'),
  voltageOffV: 12.6,
  voltageOnV: 14.2,
  voltageOffSource: 'sitio' as const,
  voltageOnSource: 'sitio' as const,
  firmware: '03.27.07.Rev.00',
  firmwareSource: 'sitio' as const,
};

function evaluationInput(
  overrides: Partial<VerificationEvaluationInput> = {},
): VerificationEvaluationInput {
  return {
    now: NOW,
    cityRadiusKm: 100,
    center: { lat: 21.10421, lng: -101.62184 },
    lastSeenAt: new Date(NOW.getTime() - 25_000),
    lastValidFix: {
      originTime: new Date(NOW.getTime() - 60_000),
      unitId: UNIT_ID,
      lat: 21.1219,
      lng: -101.6824,
      valid: true,
    },
    draft: DRAFT,
    ignitionPoints: [
      { originTime: new Date('2026-12-17T16:22:00.000Z'), ignition: true },
      { originTime: new Date('2026-12-17T16:21:00.000Z'), ignition: false },
    ],
    latestPoint: {
      originTime: new Date(NOW.getTime() - 10_000),
      unitId: UNIT_ID,
      lat: 21.1219,
      lng: -101.6824,
      valid: true,
    },
    linkedUnitId: UNIT_ID,
    linkedUnitCode: 'U-01',
    dayWindow: {
      from: new Date('2026-12-17T06:00:00.000Z'),
      to: new Date('2026-12-18T06:00:00.000Z'),
    },
    ...overrides,
  };
}

describe('E07-S2 evaluación determinista de verificación en sitio', () => {
  it('siempre devuelve cinco pasos en orden 1..5 con sus claves', () => {
    const steps = evaluateVerification(evaluationInput());
    expect(steps.map((step) => step.step)).toEqual([1, 2, 3, 4, 5]);
    expect(steps.map((step) => step.key)).toEqual([
      'ultima_conexion',
      'fix_y_radio',
      'voltaje',
      'ignicion',
      'punto_vinculado',
    ]);
  });

  it('aprueba el paso 1 a 119 s y falla a 121 s, con causa de la hoja', () => {
    const ok = evaluateVerification(
      evaluationInput({ lastSeenAt: new Date(NOW.getTime() - 119_000) }),
    )[0]!;
    expect(ok.status).toBe('aprobado');
    expect(ok.measured.ageSeconds).toBe(119);
    expect(ok.probableCause).toBeNull();

    const late = evaluateVerification(
      evaluationInput({ lastSeenAt: new Date(NOW.getTime() - 121_000) }),
    )[0]!;
    expect(late.status).toBe('fallido');
    expect(late.probableCause).toBe(VERIFICATION_CAUSES.noConnection);

    const missing = evaluateVerification(evaluationInput({ lastSeenAt: null }))[0]!;
    expect(missing.status).toBe('fallido');
    expect(missing.probableCause).toContain('No aparece en Traccar');
  });

  it('evalúa el paso 2 con Haversine y radio configurable, y distingue sin fix', () => {
    const ok = evaluateVerification(evaluationInput())[1]!;
    expect(ok.status).toBe('aprobado');
    expect(Number(ok.measured.distanceKm)).toBeGreaterThan(5);
    expect(Number(ok.measured.distanceKm)).toBeLessThan(10);

    const far = evaluateVerification(
      evaluationInput({
        cityRadiusKm: 100,
        lastValidFix: {
          originTime: new Date(NOW.getTime() - 60_000),
          unitId: UNIT_ID,
          lat: 22.3,
          lng: -101.62184,
          valid: true,
        },
      }),
    )[1]!;
    expect(far.status).toBe('fallido');
    expect(far.message).toMatch(/Fix fuera del radio configurable/);

    const noFix = evaluateVerification(evaluationInput({ lastValidFix: null }))[1]!;
    expect(noFix.status).toBe('fallido');
    expect(noFix.probableCause).toBe(VERIFICATION_CAUSES.noFix);

    const noCenter = evaluateVerification(evaluationInput({ center: null }))[1]!;
    expect(noCenter.status).toBe('fallido');
    expect(noCenter.probableCause).toBeNull();
    expect(noCenter.message).toBe('Sin centro de distribución configurado para evaluar el radio.');
  });

  it('evalúa el paso 3 con lecturas 12 V/24 V, fuera de rango, en 0 o ausentes', () => {
    const ok12 = evaluateVerification(evaluationInput())[2]!;
    expect(ok12.status).toBe('aprobado');

    const ok24 = evaluateVerification(
      evaluationInput({
        draft: { ...DRAFT, voltageOffV: 24.5, voltageOnV: 27.1 },
      }),
    )[2]!;
    expect(ok24.status).toBe('aprobado');

    const outOfRange = evaluateVerification(
      evaluationInput({ draft: { ...DRAFT, voltageOffV: 10.8 } }),
    )[2]!;
    expect(outOfRange.status).toBe('fallido');
    expect(outOfRange.probableCause).toBe(VERIFICATION_CAUSES.voltageZero);
    expect(outOfRange.message).toContain('10.8');

    const zero = evaluateVerification(
      evaluationInput({ draft: { ...DRAFT, voltageOffV: 0 } }),
    )[2]!;
    expect(zero.status).toBe('fallido');
    expect(zero.probableCause).toContain('Voltaje en 0');

    const pending = evaluateVerification(
      evaluationInput({ draft: null }),
    )[2]!;
    expect(pending.status).toBe('pendiente');

    const missing = evaluateVerification(
      evaluationInput({
        draft: { ...DRAFT, voltageOffV: null, voltageOnV: null, firmware: null, firmwareSource: null },
      }),
    )[2]!;
    expect(missing.status).toBe('pendiente');

    const missingFirmware = evaluateVerification(
      evaluationInput({ draft: { ...DRAFT, firmware: null } }),
    )[2]!;
    expect(missingFirmware.status).toBe('fallido');
  });

  it('evalúa el paso 4 con cambio de ignición posterior a started_at', () => {
    const ok = evaluateVerification(evaluationInput())[3]!;
    expect(ok.status).toBe('aprobado');

    const oldChange = evaluateVerification(
      evaluationInput({ ignitionPoints: [] }),
    )[3]!;
    expect(oldChange.status).toBe('fallido');
    expect(oldChange.probableCause).toBe(VERIFICATION_CAUSES.ignitionInverted);

    const beforeStart = evaluateVerification(
      evaluationInput({
        ignitionPoints: [
          { originTime: new Date('2026-12-17T16:10:00.000Z'), ignition: true },
          { originTime: new Date('2026-12-17T16:09:00.000Z'), ignition: false },
        ],
      }),
    )[3]!;
    expect(beforeStart.status).toBe('fallido');

    // Dos puntos consecutivos con la misma ignición no son un cambio.
    const noChange = evaluateVerification(
      evaluationInput({
        ignitionPoints: [
          { originTime: new Date('2026-12-17T16:22:00.000Z'), ignition: true },
          { originTime: new Date('2026-12-17T16:21:00.000Z'), ignition: true },
        ],
      }),
    )[3]!;
    expect(noChange.status).toBe('fallido');
    expect(noChange.probableCause).toBe(VERIFICATION_CAUSES.ignitionInverted);

    // Un segundo reporte con el mismo estado no borra el cambio ya visto.
    const repeatedState = evaluateVerification(
      evaluationInput({
        ignitionPoints: [
          { originTime: new Date('2026-12-17T16:23:00.000Z'), ignition: true },
          { originTime: new Date('2026-12-17T16:22:00.000Z'), ignition: true },
          { originTime: new Date('2026-12-17T16:21:00.000Z'), ignition: false },
        ],
      }),
    )[3]!;
    expect(repeatedState.status).toBe('aprobado');

    const pending = evaluateVerification(evaluationInput({ draft: null }))[3]!;
    expect(pending.status).toBe('pendiente');
  });

  it('evalúa FMC003 con los mismos cinco pasos y causas del anexo 10.5', () => {
    const ok = evaluateVerification(evaluationInput({ deviceModel: 'FMC003' }));
    expect(ok.map((step) => step.step)).toEqual([1, 2, 3, 4, 5]);
    expect(ok.every((step) => step.status === 'aprobado')).toBe(true);

    const noReport = evaluateVerification(
      evaluationInput({
        deviceModel: 'FMC003',
        lastSeenAt: null,
        hasPriorReport: false,
      }),
    )[0]!;
    expect(noReport.status).toBe('fallido');
    expect(noReport.probableCause).toBe(VERIFICATION_CAUSES_FMC003.noConnection);

    const stale = evaluateVerification(
      evaluationInput({
        deviceModel: 'FMC003',
        lastSeenAt: new Date(NOW.getTime() - 121_000),
        hasPriorReport: true,
      }),
    )[0]!;
    expect(stale.status).toBe('fallido');
    expect(stale.probableCause).toBe(VERIFICATION_CAUSES_FMC003.intermittentDisconnection);
    const staleNoFlag = evaluateVerification(
      evaluationInput({
        deviceModel: 'FMC003',
        lastSeenAt: new Date(NOW.getTime() - 121_000),
      }),
    )[0]!;
    expect(staleNoFlag.probableCause).toBe(VERIFICATION_CAUSES_FMC003.intermittentDisconnection);
    const priorReportMissing = evaluateVerification(
      evaluationInput({
        deviceModel: 'FMC003',
        lastSeenAt: null,
        hasPriorReport: true,
      }),
    )[0]!;
    expect(priorReportMissing.probableCause).toBe(
      VERIFICATION_CAUSES_FMC003.intermittentDisconnection,
    );

    const voltage = evaluateVerification(
      evaluationInput({
        deviceModel: 'FMC003',
        draft: { ...DRAFT, voltageOffV: 10.8 },
      }),
    )[2]!;
    expect(voltage.status).toBe('fallido');
    expect(voltage.probableCause).toBe(VERIFICATION_CAUSES_FMC003.voltageIssue);

    const noChange = evaluateVerification(
      evaluationInput({ deviceModel: 'FMC003', ignitionPoints: [] }),
    )[3]!;
    expect(noChange.status).toBe('fallido');
    expect(noChange.probableCause).toBe(VERIFICATION_CAUSES_FMC003.ignitionNoChange);

    const beforeStart = evaluateVerification(
      evaluationInput({
        deviceModel: 'FMC003',
        ignitionPoints: [
          { originTime: new Date('2026-12-17T16:10:00.000Z'), ignition: true },
          { originTime: new Date('2026-12-17T16:09:00.000Z'), ignition: false },
        ],
      }),
    )[3]!;
    expect(beforeStart.status).toBe('fallido');
    expect(beforeStart.probableCause).toBe(
      VERIFICATION_CAUSES_FMC003.ignitionInvertedOrAlwaysOn,
    );
    expect(evaluateVerification(evaluationInput({ deviceModel: 'FMC003' }))).toHaveLength(5);
  });

  it('computes fields.missing tokens per model and keeps voltage/ignition blocking', () => {
    const baseSteps = evaluateVerification(evaluationInput({ deviceModel: 'FMC003' }));
    const missingFmc003 = missingSignatureFields(
      baseSteps,
      { montaje: null, conexion_obd: null },
      null,
      'FMC003',
    );
    expect(missingFmc003).toContain('foto_montaje');
    expect(missingFmc003).toContain('foto_conexion_obd');
    expect(missingFmc003).not.toContain('foto_fusible');

    const missingFmc130 = missingSignatureFields(
      baseSteps,
      { montaje: null, fusible: null },
      null,
      'FMC130',
    );
    expect(missingFmc130).toContain('foto_montaje');
    expect(missingFmc130).toContain('foto_fusible');
    expect(missingFmc130).not.toContain('foto_conexion_obd');

    const failedVoltage = evaluateVerification(
      evaluationInput({
        deviceModel: 'FMC003',
        draft: { ...DRAFT, voltageOffV: 10.8 },
      }),
    );
    expect(missingSignatureFields(failedVoltage, { montaje: null, conexion_obd: null }, null, 'FMC003')).toContain(
      'paso_3',
    );
    const failedIgnition = evaluateVerification(
      evaluationInput({ deviceModel: 'FMC003', ignitionPoints: [] }),
    );
    expect(missingSignatureFields(failedIgnition, { montaje: null, conexion_obd: null }, null, 'FMC003')).toContain(
      'paso_4',
    );
    const serialized = JSON.stringify(evaluateVerification(evaluationInput({ deviceModel: 'FMC003' })));
    for (const forbidden of ['ignitionSource', 'obdEnabled', 'voltageThreshold', 'odometer', 'fuelObd']) {
      expect(serialized).not.toContain(forbidden);
    }
    expect(VERIFICATION_CAUSES_FMC003.noFix).toBe(VERIFICATION_CAUSES.noFix);
    expect(VERIFICATION_CAUSES_FMC003.clockSkew).toBe(VERIFICATION_CAUSES.clockSkew);
  });

  it('evalúa el paso 5 por unidad, jornada local y reloj UTC ±300 s', () => {
    const ok = evaluateVerification(evaluationInput())[4]!;
    expect(ok.status).toBe('aprobado');

    const otherUnit = evaluateVerification(
      evaluationInput({
        latestPoint: { ...evaluationInput().latestPoint!, unitId: OTHER_UNIT_ID },
      }),
    )[4]!;
    expect(otherUnit.status).toBe('fallido');
    expect(otherUnit.probableCause).toContain('Puntos duplicados');

    const skewed = evaluateVerification(
      evaluationInput({
        latestPoint: {
          ...evaluationInput().latestPoint!,
          originTime: new Date(NOW.getTime() - 301_000),
        },
      }),
    )[4]!;
    expect(skewed.status).toBe('fallido');
    expect(skewed.probableCause).toBe(VERIFICATION_CAUSES.clockSkew);

    const outsideDay = evaluateVerification(
      evaluationInput({
        latestPoint: {
          ...evaluationInput().latestPoint!,
          originTime: new Date('2026-12-17T05:59:00.000Z'),
        },
      }),
    )[4]!;
    expect(outsideDay.status).toBe('fallido');

    // Un punto reciente en reloj pero del día local anterior debe fallar por
    // jornada, no sólo por el desfase de reloj.
    const boundaryNow = new Date('2026-12-18T06:01:00.000Z');
    const boundary = evaluateVerification(
      evaluationInput({
        now: boundaryNow,
        dayWindow: {
          from: new Date('2026-12-18T06:00:00.000Z'),
          to: new Date('2026-12-19T06:00:00.000Z'),
        },
        latestPoint: {
          originTime: new Date('2026-12-18T05:59:00.000Z'),
          unitId: UNIT_ID,
          lat: 21.1219,
          lng: -101.6824,
          valid: true,
        },
      }),
    )[4]!;
    expect(boundary.status).toBe('fallido');
    expect(boundary.measured.insideDay).toBe(false);

    const missing = evaluateVerification(evaluationInput({ latestPoint: null }))[4]!;
    expect(missing.status).toBe('fallido');
  });
});
