import { describe, expect, it } from 'vitest';
import {
  DEVICE_DAILY_LINE_ADVISORY_LOCK_KEY,
  DEVICE_DAILY_LINE_JOB_INTERVAL_SECONDS,
  DEVICE_INTAKE_REASON_CODES,
  DEVICE_LINK_CLOSE_REASONS,
  DEVICE_LINK_EVENTS,
  DEVICE_PHOTO_MAX_BYTES,
  DEVICE_SIM_STATUSES,
  DEVICE_VERIFY_CITY_RADIUS_DEFAULT_KM,
  DeviceBoardSummarySchema,
  DeviceConfirmRequestSchema,
  DeviceDailyLineQuerySchema,
  DeviceDailyLineSchema,
  DeviceDetailSchema,
  DeviceEscalationQuerySchema,
  DeviceEscalationSchema,
  DeviceInventoryItemSchema,
  DeviceIntakeBatchResultSchema,
  DeviceIntakeRequestSchema,
  DeviceLinkRequestSchema,
  DevicePhotoParamsSchema,
  DeviceReplaceRequestSchema,
  DeviceSettingsSchema,
  DeviceVerificationStepSchema,
  ERROR_CODES,
  SaveReadingsRequestSchema,
  SignReviewRequestSchema,
  UpdateFirmwareRequestSchema,
  UpdateSimRequestSchema,
  UpdateTrackingSettingsRequestSchema,
  addCalendarDays,
  isVoltageInRange,
  localWallClockToUtc,
} from '../src/index.js';

const ID = '01950000-0000-7000-8000-000000000001';
const UNIT = '01950000-0000-7000-8000-000000000101';

function baseInventoryItem() {
  return {
    id: ID,
    imei: '356938035643809',
    iccid: '8952140000000012345',
    variant: 'MCIB0',
    isActive: true,
    capture: {
      imeiSource: 'escaneo',
      iccidSource: 'escaneo',
      manualException: false,
      manualExceptionConfirmedAt: null,
      labelConfirmed: true,
      registeredBy: { id: ID, fullName: 'Supervisora' },
      registeredAt: '2026-12-17T16:00:00.000Z',
    },
    unit: { id: UNIT, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
    link: null,
    health: {
      lastSeenAt: null,
      lastSeenAgeSeconds: null,
      lastFixAt: null,
      lastFixAgeSeconds: null,
      voltageV: null,
      voltageAt: null,
      voltageSource: null,
      voltageInRange: null,
      ignition: null,
      speedKmh: null,
      firmware: '03.27.07.Rev.00',
      firmwareRecordedByName: 'Supervisora',
      firmwareRecordedAt: '2026-12-17T16:00:00.000Z',
      lastReportedFirmware: null,
      lastReportedFirmwareAt: null,
      simStatus: 'activa',
      simStatusUpdatedByName: 'Supervisora',
      simStatusUpdatedAt: '2026-12-17T16:00:00.000Z',
    },
    unitReporting: null,
    verificationStatus: 'sin_verificar',
    installation: null,
    photos: { montaje: null, fusible: null },
  };
}

describe('E07 Dispositivos core contract (S1)', () => {
  it('declares the 13 intake reason codes and closed enums', () => {
    expect(DEVICE_INTAKE_REASON_CODES).toHaveLength(13);
    expect(DEVICE_INTAKE_REASON_CODES).toContain('MANUAL_CAPTURE_UNCONFIRMED');
    expect(DEVICE_INTAKE_REASON_CODES).toContain('DEVICE_ALREADY_ACTIVE_IN_UNIT');
    expect(DEVICE_SIM_STATUSES).toEqual(['activa', 'sin_datos', 'suspendida']);
    expect(DEVICE_LINK_CLOSE_REASONS).toEqual([
      'reasignacion',
      'repuesto',
      'baja_vinculo',
      'baja_localizador',
    ]);
    expect(DEVICE_LINK_EVENTS).toEqual([
      'alta',
      'vinculo',
      'reasignacion',
      'repuesto',
      'baja_vinculo',
      'baja_localizador',
    ]);
  });

  it('validates inventory and detail DTOs', () => {
    expect(DeviceInventoryItemSchema.safeParse(baseInventoryItem()).success).toBe(true);
    expect(
      DeviceDetailSchema.safeParse({
        ...baseInventoryItem(),
        linksHistory: [],
        firmwareChanges: [],
        simChanges: [],
      }).success,
    ).toBe(true);
    expect(
      DeviceInventoryItemSchema.safeParse({ ...baseInventoryItem(), verificationStatus: 'otra' })
        .success,
    ).toBe(false);
  });

  it('accepts row-level invalid formats in the request so they can be rejected with reasonCode', () => {
    const parsed = DeviceIntakeRequestSchema.safeParse({
      rows: [
        {
          imei: '123',
          iccid: '456',
          imeiCaptureSource: 'manual',
          iccidCaptureSource: 'escaneo',
          manualConfirmation: false,
          variantConfirmed: 'otra',
          labelConfirmed: false,
          firmware: null,
          simStatus: null,
          unitId: null,
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it('validates link/replace/confirm/firmware/SIM requests and voltage ranges', () => {
    expect(DeviceLinkRequestSchema.safeParse({ unitId: UNIT }).success).toBe(true);
    expect(DeviceReplaceRequestSchema.safeParse({ replacementDeviceId: UNIT }).success).toBe(true);
    expect(DeviceConfirmRequestSchema.safeParse({}).success).toBe(true);
    expect(
      UpdateFirmwareRequestSchema.safeParse({ firmware: '03.28.00', reason: 'Orden de servicio' })
        .success,
    ).toBe(true);
    expect(UpdateFirmwareRequestSchema.safeParse({ firmware: '03.28.00', reason: ' ' }).success).toBe(
      false,
    );
    expect(UpdateSimRequestSchema.safeParse({ simStatus: 'suspendida' }).success).toBe(true);
    expect(UpdateSimRequestSchema.safeParse({ simStatus: 'rota' }).success).toBe(false);
    expect(isVoltageInRange(12.6)).toBe(true);
    expect(isVoltageInRange(25)).toBe(true);
    expect(isVoltageInRange(16)).toBe(false);
    expect(isVoltageInRange(null)).toBeNull();
  });

  it('validates intake batch result shape', () => {
    expect(
      DeviceIntakeBatchResultSchema.safeParse({
        batchId: ID,
        createdAt: '2026-12-17T16:00:00.000Z',
        actor: { id: ID, fullName: 'Supervisora' },
        counts: { accepted: 1, rejected: 0, existing: 0 },
        rows: [
          {
            rowIndex: 0,
            imei: '356938035643809',
            iccid: '8952140000000012345',
            status: 'aceptada',
            reasonCode: null,
            reasonText: null,
            deviceId: ID,
            manualException: false,
            capture: { imei: 'escaneo', iccid: 'escaneo' },
            unit: { id: UNIT, code: 'U-01', plate: null, isActive: true },
          },
        ],
      }).success,
    ).toBe(true);
    expect(ERROR_CODES.DEVICE_TRIP_NOT_ELIGIBLE).toBe('DEVICE_TRIP_NOT_ELIGIBLE');
  });

  it('defines E07-S2 verification, photo and settings contract schemas', () => {
    expect(DEVICE_PHOTO_MAX_BYTES).toBe(10485760);
    expect(DEVICE_VERIFY_CITY_RADIUS_DEFAULT_KM).toBe(100);
    expect(
      DeviceVerificationStepSchema.safeParse({
        step: 1,
        key: 'ultima_conexion',
        title: 'Última conexión',
        status: 'aprobado',
        measured: { ageSeconds: 25 },
        probableCause: null,
        message: 'ok',
      }).success,
    ).toBe(true);
    expect(DeviceVerificationStepSchema.safeParse({ step: 6, key: 'otra' }).success).toBe(false);
    expect(
      DevicePhotoParamsSchema.safeParse({ id: ID, kind: 'montaje' }).success,
    ).toBe(true);
    expect(DevicePhotoParamsSchema.safeParse({ id: ID, kind: 'otra' }).success).toBe(false);
    expect(
      DeviceSettingsSchema.safeParse({
        dayCloseTime: '20:00',
        timezone: 'America/Mexico_City',
        cityRadiusKm: 100,
        gatePhase: 'fase_1',
        updatedAt: null,
        updatedByName: null,
      }).success,
    ).toBe(true);
    expect(
      DeviceSettingsSchema.safeParse({
        dayCloseTime: '20:00',
        timezone: 'America/Mexico_City',
        cityRadiusKm: 0,
        gatePhase: 'fase_2_plus',
        updatedAt: null,
        updatedByName: null,
      }).success,
    ).toBe(false);
  });

  it('validates readings, review requests and additive admin fields', () => {
    expect(
      SaveReadingsRequestSchema.parse({
        voltageOffV: 12.6,
        voltageOnV: 14.2,
        voltageOffSource: 'sitio',
        voltageOnSource: 'reporte',
        firmware: ' 03.27.07 ',
        firmwareSource: 'reporte',
      }),
    ).toEqual({
      voltageOffV: 12.6,
      voltageOnV: 14.2,
      voltageOffSource: 'sitio',
      voltageOnSource: 'reporte',
      firmware: '03.27.07',
      firmwareSource: 'reporte',
    });
    expect(SaveReadingsRequestSchema.safeParse({ voltageOffV: 61 }).success).toBe(false);
    expect(
      SignReviewRequestSchema.safeParse({
        reviewedByName: '  a.ramirez ',
        result: 'sin_defectos',
        defects: [],
      }).success,
    ).toBe(true);
    expect(
      SignReviewRequestSchema.safeParse({ reviewedByName: '', result: 'con_defectos' }).success,
    ).toBe(false);

    const base = {
      corridorWidthM: 500,
      stopRadiusM: 150,
      corralonExpectedArrival: '20:00',
      corralonToleranceMinutes: 90,
      verdictMinCoverage: 0.8,
      verdictReconciliationHours: 72,
    };
    expect(UpdateTrackingSettingsRequestSchema.safeParse(base).success).toBe(true);
    expect(
      UpdateTrackingSettingsRequestSchema.safeParse({
        ...base,
        deviceCityRadiusKm: 250,
        deviceGatePhase: 'fase_2_plus',
      }).success,
    ).toBe(true);
    expect(
      UpdateTrackingSettingsRequestSchema.safeParse({ ...base, deviceCityRadiusKm: 0 }).success,
    ).toBe(false);
    expect(
      UpdateTrackingSettingsRequestSchema.safeParse({ ...base, deviceGatePhase: 'fase_3' })
        .success,
    ).toBe(false);
  });

  it('defines E07-S3 daily line, escalation and board summary contract schemas', () => {
    expect(DEVICE_DAILY_LINE_ADVISORY_LOCK_KEY).toBe(20261222);
    expect(DEVICE_DAILY_LINE_JOB_INTERVAL_SECONDS).toBe(60);
    expect(ERROR_CODES.DEVICE_ESCALATION_NOT_FOUND).toBe('DEVICE_ESCALATION_NOT_FOUND');
    expect(ERROR_CODES.DEVICE_ESCALATION_ALREADY_ACKNOWLEDGED).toBe(
      'DEVICE_ESCALATION_ALREADY_ACKNOWLEDGED',
    );

    expect(
      DeviceDailyLineQuerySchema.safeParse({ date: '2026-12-17' }).success,
    ).toBe(true);
    expect(DeviceDailyLineQuerySchema.safeParse({ date: '2026-02-30' }).success).toBe(false);
    expect(DeviceDailyLineQuerySchema.safeParse({ date: 'x', extra: true }).success).toBe(false);
    expect(DeviceEscalationQuerySchema.parse({}).status).toBe('pendiente');
    expect(DeviceEscalationQuerySchema.safeParse({ status: 'todos' }).success).toBe(true);
    expect(DeviceEscalationQuerySchema.safeParse({ status: 'otro' }).success).toBe(false);

    const item = {
      id: ID,
      closeDate: '2026-12-17',
      deviceId: ID,
      unitId: UNIT,
      unit: { id: UNIT, code: 'U-04', plate: 'JHM-3350-D', isActive: true },
      imei: '356938035643811',
      lastSeenAt: null,
      lastSeenAgeSeconds: null,
      neverReported: true,
      escalated: true,
    };
    expect(DeviceDailyLineSchema.safeParse({
      state: 'generada',
      closeDate: '2026-12-17',
      hasAnyLine: true,
      latestCloseDate: '2026-12-17',
      closeTime: '20:00',
      timezone: 'America/Mexico_City',
      scheduledCloseAt: '2026-12-18T02:00:00.000Z',
      closedAt: '2026-12-18T02:00:00.000Z',
      windowStart: '2026-12-17T02:00:00.000Z',
      generatedAt: '2026-12-18T02:00:05.000Z',
      itemCount: 1,
      escalatedCount: 1,
      empty: false,
      items: [item],
    }).success).toBe(true);

    const escalation = {
      id: ID,
      deviceId: ID,
      unitId: UNIT,
      unit: { id: UNIT, code: 'U-04', plate: 'JHM-3350-D', isActive: true },
      imei: '356938035643811',
      closeDate: '2026-12-17',
      previousCloseDate: '2026-12-16',
      status: 'pendiente',
      createdAt: '2026-12-18T02:00:05.000Z',
      acknowledgedBy: null,
      acknowledgedAt: null,
    };
    expect(DeviceEscalationSchema.safeParse(escalation).success).toBe(true);
    expect(DeviceBoardSummarySchema.safeParse({
      serverTime: '2026-12-18T02:01:00.000Z',
      closeTime: '20:00',
      timezone: 'America/Mexico_City',
      dailyLine: {
        state: 'no_generada',
        closeDate: '2026-12-18',
        hasAnyLine: false,
        latestCloseDate: null,
        closeTime: '20:00',
        timezone: 'America/Mexico_City',
        scheduledCloseAt: '2026-12-19T02:00:00.000Z',
        closedAt: null,
        windowStart: null,
        generatedAt: null,
        itemCount: 0,
        escalatedCount: 0,
        empty: false,
        items: [],
      },
      pendingEscalations: [escalation],
    }).success).toBe(true);
  });

  it('converts local close date/time in APP_TIMEZONE to UTC and adds calendar days', () => {
    expect(
      localWallClockToUtc('2026-12-17', '20:00', 'America/Mexico_City').toISOString(),
    ).toBe('2026-12-18T02:00:00.000Z');
    expect(
      localWallClockToUtc('2026-07-15', '20:00', 'America/New_York').toISOString(),
    ).toBe('2026-07-16T00:00:00.000Z');
    expect(
      localWallClockToUtc('2026-01-15', '20:00', 'America/New_York').toISOString(),
    ).toBe('2026-01-16T01:00:00.000Z');
    // 06:00 del día del salto de horario: el candidato inicial todavía usa EST.
    expect(
      localWallClockToUtc('2026-03-08', '06:00', 'America/New_York').toISOString(),
    ).toBe('2026-03-08T10:00:00.000Z');
    expect(addCalendarDays('2026-12-17', -1)).toBe('2026-12-16');
    expect(addCalendarDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(() => localWallClockToUtc('2026-02-30', '20:00', 'America/Mexico_City')).toThrow();
    expect(() => localWallClockToUtc('2026-12-17', '25:00', 'America/Mexico_City')).toThrow();
  });
});
