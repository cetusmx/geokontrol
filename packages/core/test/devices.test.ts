import { describe, expect, it } from 'vitest';
import {
  DEVICE_INTAKE_REASON_CODES,
  DEVICE_LINK_CLOSE_REASONS,
  DEVICE_LINK_EVENTS,
  DEVICE_SIM_STATUSES,
  DeviceConfirmRequestSchema,
  DeviceDetailSchema,
  DeviceInventoryItemSchema,
  DeviceIntakeBatchResultSchema,
  DeviceIntakeRequestSchema,
  DeviceLinkRequestSchema,
  DeviceReplaceRequestSchema,
  ERROR_CODES,
  UpdateFirmwareRequestSchema,
  UpdateSimRequestSchema,
  isVoltageInRange,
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
});
