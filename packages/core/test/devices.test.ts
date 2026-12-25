import { describe, expect, it } from 'vitest';
import {
  DEVICE_MODELS,
  DeviceModelSchema,
  DEVICE_PHOTO_KINDS,
  DEVICE_PHOTO_REQUIRED_BY_MODEL,
  devicePhotoKindsForModel,
  DevicePhotosSchema,
  devicePhotosFromMap,
  emptyDevicePhotos,
  DEVICE_DAILY_LINE_ADVISORY_LOCK_KEY,
  DEVICE_DAILY_LINE_JOB_INTERVAL_SECONDS,
  DEVICE_FIXTURE_REPO_DIR,
  DEVICE_FIXTURE_SCHEMA,
  DEVICE_FIXTURE_SCHEMA_VERSION,
  DEVICE_GATE_DEFECTS_THRESHOLD_LABEL,
  DEVICE_GATE_DEFECTS_THRESHOLD_RATIO,
  DEVICE_GATE_PHASE1_COHORT_SIZE,
  DEVICE_GATE_PHASE1_TARGET_UNITS,
  DEVICE_GATE_PHASE2_PENDING_DETAIL,
  DEVICE_GATE_PHASE2_THRESHOLD_RATIO,
  DEVICE_INTAKE_REASON_CODES,
  DEVICE_LINK_CLOSE_REASONS,
  DEVICE_LINK_EVENTS,
  DEVICE_PHOTO_MAX_BYTES,
  DEVICE_SIM_STATUSES,
  DEVICE_TRACCAR_SYNC_ADVISORY_LOCK_KEY,
  DEVICE_TRACCAR_SYNC_JOB_INTERVAL_SECONDS,
  DEVICE_TRACCAR_SYNC_LAST_ERROR_MAX_LENGTH,
  DEVICE_TRACCAR_SYNC_NAME_PATTERN,
  DEVICE_TRACCAR_SYNC_STATUSES,
  DEVICE_TRACCAR_SYNC_TIMEOUT_MS_DEFAULT,
  DeviceTraccarSyncSchema,
  TRACCAR_CONFLICT_UNRESOLVED,
  TRACCAR_DUPLICATE_UNIQUE_ID,
  TRACCAR_NOT_CONFIGURED,
  DEVICE_VERIFY_CITY_RADIUS_DEFAULT_KM,
  deviceTraccarName,
  pendingDeviceTraccarSync,
  DeviceBoardSummarySchema,
  DeviceConfirmRequestSchema,
  DeviceDailyLineQuerySchema,
  DeviceDailyLineSchema,
  DeviceDetailSchema,
  DeviceEligibleTripsQuerySchema,
  DeviceEscalationQuerySchema,
  DeviceEscalationSchema,
  DeviceFixtureExportRequestSchema,
  DeviceFixtureExportSchema,
  DeviceFixtureV1Schema,
  DeviceGateResponseSchema,
  DeviceInventoryItemSchema,
  DeviceIntakeBatchResultSchema,
  DeviceIntakeRequestSchema,
  DeviceLinkRequestSchema,
  DevicePhotoParamsSchema,
  DeviceReplaceRequestSchema,
  DeviceSettingsSchema,
  DeviceVerificationStepSchema,
  ERROR_CODES,
  deviceFixtureFilename,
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
    model: 'FMC130',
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
    traccarSync: {
      status: 'pendiente',
      attempts: 0,
      lastAttemptAt: null,
      lastSyncedAt: null,
      lastError: null,
    },
    verificationStatus: 'sin_verificar',
    installation: null,
    photos: { montaje: null, fusible: null },
  };
}

describe('E07 Dispositivos core contract (S1)', () => {
  it('declares the 15 intake reason codes and closed enums', () => {
    expect(DEVICE_INTAKE_REASON_CODES).toHaveLength(15);
    expect(DEVICE_INTAKE_REASON_CODES).toContain('MANUAL_CAPTURE_UNCONFIRMED');
    expect(DEVICE_INTAKE_REASON_CODES).toContain('MODEL_NOT_CONFIRMED');
    expect(DEVICE_INTAKE_REASON_CODES).toContain('MODEL_UNKNOWN');
    expect(DEVICE_INTAKE_REASON_CODES).toContain('DEVICE_ALREADY_ACTIVE_IN_UNIT');
    expect(DEVICE_MODELS).toEqual(['FMC130', 'FMC003']);
    expect(DeviceModelSchema.safeParse('FMC003').success).toBe(true);
    expect(DeviceModelSchema.safeParse('FMC999').success).toBe(false);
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
        posteriorCorrections: [],
      }).success,
    ).toBe(true);
    expect(
      DeviceInventoryItemSchema.safeParse({
        ...baseInventoryItem(),
        model: 'FMC003',
        photos: { montaje: null, conexion_obd: null },
      }).success,
    ).toBe(true);
    expect(
      DeviceInventoryItemSchema.safeParse({
        ...baseInventoryItem(),
        model: 'FMC003',
        photos: { montaje: null, fusible: null },
      }).success,
    ).toBe(false);
    expect(
      DeviceInventoryItemSchema.safeParse({
        ...baseInventoryItem(),
        model: 'FMC130',
        photos: { montaje: null, fusible: null, conexion_obd: null },
      }).success,
    ).toBe(false);
    expect(
      DeviceInventoryItemSchema.safeParse({ ...baseInventoryItem(), verificationStatus: 'otra' })
        .success,
    ).toBe(false);
  });

  it('declares Traccar sync constants, enum and DTO with lastError bounded to 500', () => {
    expect(DEVICE_TRACCAR_SYNC_STATUSES).toEqual(['registrado', 'pendiente', 'error']);
    expect(DEVICE_TRACCAR_SYNC_JOB_INTERVAL_SECONDS).toBe(60);
    expect(DEVICE_TRACCAR_SYNC_ADVISORY_LOCK_KEY).toBe(20261224);
    expect(DEVICE_TRACCAR_SYNC_ADVISORY_LOCK_KEY).not.toBe(DEVICE_DAILY_LINE_ADVISORY_LOCK_KEY);
    expect(DEVICE_TRACCAR_SYNC_NAME_PATTERN).toBe('FMC130 <IMEI> | FMC003 <IMEI>');
    expect(deviceTraccarName('FMC130', '356938035643809')).toBe('FMC130 356938035643809');
    expect(deviceTraccarName('FMC003', '356938035643809')).toBe('FMC003 356938035643809');
    expect(DEVICE_TRACCAR_SYNC_TIMEOUT_MS_DEFAULT).toBe(10000);
    expect(DEVICE_TRACCAR_SYNC_LAST_ERROR_MAX_LENGTH).toBe(500);
    expect([TRACCAR_NOT_CONFIGURED, TRACCAR_DUPLICATE_UNIQUE_ID, TRACCAR_CONFLICT_UNRESOLVED]).toEqual([
      'TRACCAR_NOT_CONFIGURED',
      'TRACCAR_DUPLICATE_UNIQUE_ID',
      'TRACCAR_CONFLICT_UNRESOLVED',
    ]);
    expect(pendingDeviceTraccarSync()).toEqual({
      status: 'pendiente',
      attempts: 0,
      lastAttemptAt: null,
      lastSyncedAt: null,
      lastError: null,
    });
    expect(DeviceTraccarSyncSchema.safeParse(pendingDeviceTraccarSync()).success).toBe(true);
    expect(
      DeviceTraccarSyncSchema.safeParse({ ...pendingDeviceTraccarSync(), status: 'otro' }).success,
    ).toBe(false);
    expect(
      DeviceTraccarSyncSchema.safeParse({ ...pendingDeviceTraccarSync(), attempts: -1 }).success,
    ).toBe(false);
    expect(
      DeviceTraccarSyncSchema.safeParse({
        ...pendingDeviceTraccarSync(),
        lastError: 'x'.repeat(501),
      }).success,
    ).toBe(false);
    expect(
      DeviceInventoryItemSchema.safeParse({ ...baseInventoryItem(), traccarSync: undefined }).success,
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
    const withoutModel = DeviceIntakeRequestSchema.safeParse({
      rows: [
        {
          imei: '356938035643809',
          iccid: '8952140000000012345',
          imeiCaptureSource: 'escaneo',
          iccidCaptureSource: 'escaneo',
        },
        {
          imei: '356938035643810',
          iccid: '8952140000000012346',
          imeiCaptureSource: 'escaneo',
          iccidCaptureSource: 'escaneo',
          model: null,
        },
        {
          imei: '356938035643811',
          iccid: '8952140000000012347',
          imeiCaptureSource: 'escaneo',
          iccidCaptureSource: 'escaneo',
          model: 'FMC999',
        },
        {
          imei: '356938035643812',
          iccid: '8952140000000012348',
          imeiCaptureSource: 'escaneo',
          iccidCaptureSource: 'escaneo',
          model: 'FMC003',
        },
      ],
    });
    expect(withoutModel.success).toBe(true);
    if (withoutModel.success) {
      expect(withoutModel.data.rows.map((row) => row.model)).toEqual([
        null,
        null,
        'FMC999',
        'FMC003',
      ]);
    }
  });

  it('declares model photo mapping, dynamic photos and additively contract E07-S6', () => {
    expect(DEVICE_PHOTO_KINDS).toEqual(['montaje', 'fusible', 'conexion_obd']);
    expect(DEVICE_PHOTO_REQUIRED_BY_MODEL).toEqual({
      FMC130: ['montaje', 'fusible'],
      FMC003: ['montaje', 'conexion_obd'],
    });
    expect(devicePhotoKindsForModel('FMC130')).toEqual(['montaje', 'fusible']);
    expect(devicePhotoKindsForModel('FMC003')).toEqual(['montaje', 'conexion_obd']);
    expect(emptyDevicePhotos('FMC130')).toEqual({ montaje: null, fusible: null });
    expect(emptyDevicePhotos('FMC003')).toEqual({ montaje: null, conexion_obd: null });
    expect(devicePhotosFromMap('FMC003', { montaje: null, fusible: null })).toEqual({
      montaje: null,
      conexion_obd: null,
    });
    expect(DevicePhotosSchema.safeParse({ montaje: null, conexion_obd: null }).success).toBe(true);
    expect(DevicePhotosSchema.safeParse({ montaje: null, fusible: null }).success).toBe(true);
    expect(DevicePhotosSchema.safeParse({ montaje: null }).success).toBe(false);
    expect(
      DevicePhotosSchema.safeParse({ montaje: null, fusible: null, conexion_obd: null }).success,
    ).toBe(false);
    expect(ERROR_CODES.DEVICE_PHOTO_KIND_NOT_FOR_MODEL).toBe('DEVICE_PHOTO_KIND_NOT_FOR_MODEL');
    expect(DevicePhotoParamsSchema.safeParse({ id: ID, kind: 'conexion_obd' }).success).toBe(true);
    const parsedItem = DeviceInventoryItemSchema.parse(baseInventoryItem());
    for (const forbidden of ['ignitionSource', 'obdEnabled', 'voltageThreshold', 'obdEligible']) {
      expect(Object.keys(parsedItem)).not.toContain(forbidden);
    }
    // Los campos de ignición/OBD no existen en el esquema estricto del request.
    expect(
      DeviceIntakeRequestSchema.safeParse({
        rows: [
          {
            imei: '356938035643809',
            iccid: '8952140000000012345',
            imeiCaptureSource: 'escaneo',
            iccidCaptureSource: 'escaneo',
            model: 'FMC003',
            ignitionSource: 'voltaje',
          },
        ],
      }).success,
    ).toBe(false);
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
            model: 'FMC130',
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

  it('exposes E07-S4 gate and fixture constants, queries and schemas', () => {
    expect(DEVICE_GATE_PHASE1_TARGET_UNITS).toBe(10);
    expect(DEVICE_GATE_PHASE1_COHORT_SIZE).toBe(10);
    expect(DEVICE_GATE_PHASE2_THRESHOLD_RATIO).toBe(0.95);
    expect(DEVICE_GATE_DEFECTS_THRESHOLD_RATIO).toBe(0.1);
    expect(DEVICE_GATE_DEFECTS_THRESHOLD_LABEL).toBe('<= 1 de 10');
    expect(DEVICE_GATE_PHASE2_PENDING_DETAIL).toBe('Definición de tanda Fase 2+ pendiente');
    expect(DEVICE_FIXTURE_SCHEMA).toBe('geokontrol.trace-fixture');
    expect(DEVICE_FIXTURE_SCHEMA_VERSION).toBe(1);
    expect(DEVICE_FIXTURE_REPO_DIR).toBe('packages/analysis/test/fixtures/e07');
    expect(deviceFixtureFilename(42)).toBe('traza-real-V42-v1.json');

    expect(DeviceEligibleTripsQuerySchema.parse({})).toEqual({ limit: 50 });
    expect(DeviceEligibleTripsQuerySchema.parse({ limit: '100' })).toEqual({ limit: 100 });
    expect(DeviceEligibleTripsQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(DeviceEligibleTripsQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(DeviceEligibleTripsQuerySchema.safeParse({ extra: true }).success).toBe(false);
    expect(DeviceFixtureExportRequestSchema.safeParse({ tripId: ID }).success).toBe(true);
    expect(DeviceFixtureExportRequestSchema.safeParse({ tripId: 'no-uuid' }).success).toBe(false);
  });

  it('validates DeviceGateResponse and DeviceFixtureV1 contract shapes', () => {
    const gate = {
      phase: 'fase_1',
      phaseLabel: 'Fase 1',
      gateOpen: true,
      readAt: '2026-12-18T16:00:00.000Z',
      signals: {
        reportingUnits: {
          status: 'verde',
          reportingUnits: 10,
          cohortUnits: 10,
          targetUnits: 10,
          denominator: 10,
          ratio: 1,
          thresholdLabel: '10 de 10 en Fase 1',
          source: 'unit_reporting',
          detail: '10 de 10 unidades de la cohorte con reporte en las últimas 24 h.',
        },
        continuity: {
          status: 'verde',
          totalTrips: 2,
          excludedTrips: 0,
          nonExcludedTrips: 2,
          completeTrips: 2,
          incompleteTrips: 0,
          missingVerdictTrips: 0,
          ratio: 1,
          thresholdLabel: 'Todos los viajes no excluidos con veredicto completo',
          source: 'trip_verdicts',
          detail: '2 de 2 viajes no excluidos con veredicto completo.',
        },
        installationDefects: {
          status: 'verde',
          correctedUnits: 1,
          reviewedUnits: 10,
          ratio: 0.1,
          thresholdRatio: 0.1,
          thresholdLabel: '<= 1 de 10',
          source: 'device_reviews',
          detail: '1 de 10 unidades de la cohorte corregidas en la revisión del mismo día.',
        },
      },
      capture: {
        status: 'pendiente',
        exportCount: 0,
        lastExport: null,
      },
      settings: {
        dayCloseTime: '20:00',
        timezone: 'America/Mexico_City',
        cityRadiusKm: 100,
        gatePhase: 'fase_1',
        updatedAt: null,
        updatedByName: null,
      },
    };
    expect(DeviceGateResponseSchema.safeParse(gate).success).toBe(true);

    const fixture = {
      schema: 'geokontrol.trace-fixture',
      schemaVersion: 1,
      exportedAt: '2026-12-18T16:00:00.000Z',
      trip: {
        id: ID,
        tripNumber: 42,
        operationalDate: '2026-12-17',
        status: 'cerrado',
        unit: { id: UNIT, code: 'U-01', plate: 'JHM-2481-A' },
        plannedDepartureAt: '2026-12-17T14:00:00.000Z',
        plannedReturnAt: '2026-12-17T23:00:00.000Z',
        startedAt: '2026-12-17T14:05:00.000Z',
        closedAt: '2026-12-17T23:10:00.000Z',
        closeSource: 'manual',
        verdict: {
          verdict: 'completo',
          coverageRatio: 1,
          threshold: 0.8,
          ruleVersion: 1,
          evaluatedAt: '2026-12-17T23:15:00.000Z',
          frozenAt: null,
        },
        stops: [
          {
            id: ID,
            sequence: 1,
            stopType: 'entrega',
            label: 'Parada 1',
            lat: 21.1219,
            lng: -101.6824,
            etaAt: '2026-12-17T15:00:00.000Z',
            orders: [
              {
                orderId: UNIT,
                erpFolio: 'ERP-1',
                status: 'asignado',
              },
            ],
          },
        ],
      },
      plannedRoute: {
        id: ID,
        version: 1,
        isCurrent: true,
        orderMode: 'propuesto',
        osrmService: 'trip',
        geometry: [{ lat: 21.1219, lng: -101.6824 }],
        legs: [{ fromSequence: null, toSequence: 1, durationSeconds: 60, distanceMeters: 1000 }],
        totalDurationSeconds: 3600,
        totalDistanceMeters: 40000,
        serviceSeconds: 600,
        computedAt: '2026-12-17T13:30:00.000Z',
      },
      points: [
        {
          originTime: '2026-12-17T14:10:00.000Z',
          lat: 21.1219,
          lng: -101.6824,
          speedKmh: 12.5,
          headingDeg: 90,
          ignition: true,
          valid: true,
          source: 'localizador',
        },
      ],
      geofenceEvents: [
        {
          geofenceKind: 'parada',
          geofenceKey: `parada:${ID}`,
          event: 'entrada',
          originTime: '2026-12-17T15:00:00.000Z',
        },
      ],
    };
    expect(DeviceFixtureV1Schema.safeParse(fixture).success).toBe(true);
    expect(
      DeviceFixtureV1Schema.safeParse({ ...fixture, schemaVersion: 2 }).success,
    ).toBe(false);
    expect(
      DeviceFixtureV1Schema.safeParse({
        ...fixture,
        trip: { ...fixture.trip, status: 'en_curso' },
      }).success,
    ).toBe(false);
    expect(
      DeviceFixtureV1Schema.safeParse({ ...fixture, exportedAt: '17/12/2026' }).success,
    ).toBe(false);
    expect(
      DeviceFixtureV1Schema.safeParse({
        ...fixture,
        trip: { ...fixture.trip, operationalDate: '2026-02-30' },
      }).success,
    ).toBe(false);
    expect(
      DeviceFixtureV1Schema.safeParse({
        ...fixture,
        points: [{ ...fixture.points[0], originTime: 'sin-zona' }],
      }).success,
    ).toBe(false);
    const exportDto = {
      id: '01950000-0000-7000-8000-000000006201',
      tripId: ID,
      unitId: UNIT,
      routeVersionId: ID,
      schemaName: 'geokontrol.trace-fixture',
      schemaVersion: 1,
      filename: 'traza-real-V42-v1.json',
      sha256Hex: 'a'.repeat(64),
      byteSize: 123,
      exportedBy: { id: ID, fullName: 'Supervisora' },
      exportedAt: '2026-12-18T16:00:00.000Z',
      gateOpenAtExport: true,
    };
    expect(DeviceFixtureExportSchema.safeParse(exportDto).success).toBe(true);
    expect(
      DeviceFixtureExportSchema.safeParse({ ...exportDto, sha256Hex: 'abc' }).success,
    ).toBe(false);
    expect(
      DeviceFixtureExportSchema.safeParse({ ...exportDto, exportedAt: 'ayer' }).success,
    ).toBe(false);
  });
});
