import { describe, expect, it } from 'vitest';
import {
  DiscardAckInputSchema,
  DiscardAckResultSchema,
  DiscardInstructionRequestSchema,
  DiscardInstructionSchema,
  DeliveredDiscardInstructionSchema,
  ERROR_CODES,
  isPermanentQueueErrorCode,
  isTransientQueueErrorCode,
  MobileDeviceDetailSchema,
  PERMANENT_QUEUE_ERROR_CODES,
  PHONE_GPS_BACKGROUND_SERVICE,
  PHONE_GPS_INTERVAL_MOVING_SECONDS,
  PHONE_GPS_INTERVAL_STOPPED_SECONDS,
  PHONE_MAX_ACCURACY_M,
  PHONE_MOVING_SPEED_THRESHOLD_KMH,
  PhonePointInputSchema,
  PointSyncResultSchema,
  QUEUE_BLOCK_THRESHOLD_PCT,
  QUEUE_STORAGE_BUDGET_BYTES,
  QUEUE_WARNING_THRESHOLD_PCT,
  SYNC_BATCH_LIMITS,
  SYNC_BODY_MAX_BYTES,
  QueueItemReportSchema,
  QueueStatusResponseSchema,
  SyncRequestSchema,
  SyncResponseSchema,
} from '../src/index.js';

const UUID7 = '01950000-0000-7000-8000-000000000001';
const UUID7_B = '01950000-0000-7000-8000-000000000002';
const UUID4 = '550e8400-e29b-41d4-a716-446655440000';
const TRIP_ID = '01950000-0000-7000-8000-000000000010';

function point(overrides: Record<string, unknown> = {}) {
  return {
    id: UUID7,
    tripId: TRIP_ID,
    capturedAt: '2026-12-25T11:31:00.000Z',
    lat: 21.1219,
    lng: -101.6824,
    accuracyM: 18,
    speedKmh: 32.5,
    headingDeg: 90,
    hasFix: true,
    ...overrides,
  };
}

function queue(overrides: Record<string, unknown> = {}) {
  return {
    total: 1,
    pending: 1,
    error: 0,
    byType: { deliveries: 0, points: 1, closeSignals: 0 },
    oldestAt: '2026-12-25T11:31:00.000Z',
    ...overrides,
  };
}

describe('E03-S3 core queue, GPS and sync contracts', () => {
  it('defines GPS, queue and sync constants from contract v1.1.0', () => {
    expect(PHONE_MAX_ACCURACY_M).toBe(100);
    expect(PHONE_GPS_INTERVAL_MOVING_SECONDS).toBe(60);
    expect(PHONE_GPS_INTERVAL_STOPPED_SECONDS).toBe(300);
    expect(PHONE_MOVING_SPEED_THRESHOLD_KMH).toBe(5);
    expect(PHONE_GPS_BACKGROUND_SERVICE).toContain('primer plano');
    expect(QUEUE_STORAGE_BUDGET_BYTES).toBe(20_971_520);
    expect(QUEUE_WARNING_THRESHOLD_PCT).toBe(80);
    expect(QUEUE_BLOCK_THRESHOLD_PCT).toBe(95);
    expect(SYNC_BODY_MAX_BYTES).toBe(2_097_152);
    expect(SYNC_BATCH_LIMITS).toEqual({
      events: 25,
      signatures: 10,
      points: 300,
      closeSignals: 5,
      discardAcks: 25,
    });
    for (const code of [
      'TELEMETRY_QUARANTINED',
      'DISCARD_INSTRUCTION_NOT_FOUND',
      'DISCARD_ALREADY_APPLIED',
      'DELIVERY_TRIP_NOT_STARTED',
      'DELIVERY_TRIP_CANCELLED',
      'PAYLOAD_TOO_LARGE',
      'APP_UPDATE_REQUIRED',
      'MOBILE_DEVICE_REVOKED',
    ]) {
      expect(ERROR_CODES[code as keyof typeof ERROR_CODES]).toBe(code);
    }
  });

  it('validates PhonePointInput UUIDv7, ranges and optional fields', () => {
    expect(PhonePointInputSchema.safeParse(point()).success).toBe(true);
    expect(
      PhonePointInputSchema.safeParse(
        point({ accuracyM: null, speedKmh: null, headingDeg: null, hasFix: false }),
      ).success,
    ).toBe(true);
    expect(PhonePointInputSchema.safeParse(point({ lat: 90.0001 })).success).toBe(false);
    expect(PhonePointInputSchema.safeParse(point({ lng: -180.0001 })).success).toBe(false);
    expect(PhonePointInputSchema.safeParse(point({ accuracyM: -1 })).success).toBe(false);
    expect(PhonePointInputSchema.safeParse(point({ accuracyM: 12.5 })).success).toBe(false);
    expect(PhonePointInputSchema.safeParse(point({ speedKmh: -1 })).success).toBe(false);
    expect(PhonePointInputSchema.safeParse(point({ headingDeg: 360 })).success).toBe(false);
    expect(PhonePointInputSchema.safeParse(point({ id: UUID4 })).success).toBe(false);
    expect(PhonePointInputSchema.safeParse(point({ capturedAt: 'sin-fecha' })).success).toBe(false);
    expect(PhonePointInputSchema.safeParse(point({ asdf: true })).success).toBe(true);
  });

  it('validates PointSyncResult, DiscardAckInput and DiscardAckResult', () => {
    expect(
      PointSyncResultSchema.safeParse({
        id: UUID7,
        status: 'sincronizado',
        duplicate: false,
        pointId: UUID7_B,
      }).success,
    ).toBe(true);
    expect(
      PointSyncResultSchema.safeParse({
        id: UUID7,
        status: 'error',
        duplicate: false,
        pointId: null,
        code: 'TELEMETRY_QUARANTINED',
        message: 'Punto en cuarentena.',
      }).success,
    ).toBe(true);
    expect(
      PointSyncResultSchema.safeParse({
        id: UUID7,
        status: 'sincronizado',
        duplicate: true,
        pointId: null,
      }).success,
    ).toBe(true);
    expect(
      DiscardAckInputSchema.safeParse({
        instructionId: UUID7,
        appliedCount: 3,
        remainingCount: 2,
        appliedAt: '2026-12-25T12:00:00.000Z',
      }).success,
    ).toBe(true);
    expect(
      DiscardAckInputSchema.safeParse({
        instructionId: UUID7,
        appliedCount: -1,
        remainingCount: 0,
        appliedAt: '2026-12-25T12:00:00.000Z',
      }).success,
    ).toBe(false);
    expect(
      DiscardAckResultSchema.safeParse({
        instructionId: UUID7,
        itemId: null,
        itemKind: null,
        applied: true,
        duplicate: false,
        appliedCount: 3,
        remainingCount: 2,
      }).success,
    ).toBe(true);
    expect(
      DiscardAckResultSchema.safeParse({
        instructionId: UUID7,
        itemId: null,
        itemKind: null,
        applied: false,
        duplicate: false,
        appliedCount: null,
        remainingCount: null,
        code: 'DISCARD_ALREADY_APPLIED',
        message: 'Ya aplicada.',
      }).success,
    ).toBe(true);
  });

  it('validates SyncRequest with points/acks, queue cross-field sums and array limits', () => {
    const parsed = SyncRequestSchema.parse({
      deviceNow: '2026-12-25T11:45:00.000Z',
      queue: queue(),
      signatures: [],
      events: [],
      points: [point()],
      closeSignals: [],
      discardAcks: [
        {
          instructionId: UUID7_B,
          appliedCount: 2,
          remainingCount: 1,
          appliedAt: '2026-12-25T12:00:00.000Z',
        },
      ],
    });
    expect(parsed.points).toHaveLength(1);
    expect(parsed.points[0]!.accuracyM).toBe(18);
    expect(parsed.discardAcks).toHaveLength(1);

    expect(
      SyncRequestSchema.safeParse({
        deviceNow: '2026-12-25T11:45:00.000Z',
        queue: queue({ total: 2, pending: 1, error: 0 }),
        points: [],
      }).success,
    ).toBe(false);
    expect(
      SyncRequestSchema.safeParse({
        deviceNow: '2026-12-25T11:45:00.000Z',
        queue: queue({ byType: { deliveries: 1, points: 1, closeSignals: 0 } }),
        points: [],
      }).success,
    ).toBe(false);
    const tooManyPoints = Array.from({ length: 301 }, (_, index) =>
      point({ id: `01950000-0000-7000-8000-${String(index + 1).padStart(12, '0')}` }),
    );
    expect(
      SyncRequestSchema.safeParse({
        deviceNow: '2026-12-25T11:45:00.000Z',
        queue: queue({ total: 0, pending: 0, byType: { deliveries: 0, points: 0, closeSignals: 0 } }),
        points: tooManyPoints,
      }).success,
    ).toBe(false);
  });

  it('validates SyncResponse point and discard results', () => {
    const response = SyncResponseSchema.parse({
      serverTime: '2026-12-25T12:00:00.000Z',
      clockOffsetMs: 900_000,
      tripState: null,
      sheetRevision: null,
      queueReport: { accepted: 1, rejected: [] },
      pendingDiscardInstructions: [],
      results: {
        events: [],
        points: [
          {
            id: UUID7,
            status: 'sincronizado',
            duplicate: false,
            pointId: UUID7_B,
          },
        ],
        closeSignals: [],
        discardAcks: [
          {
            instructionId: UUID7,
            itemId: null,
            itemKind: null,
            applied: true,
            duplicate: false,
            appliedCount: 2,
            remainingCount: 0,
          },
        ],
      },
    });
    expect(response.results.points[0]!.pointId).toBe(UUID7_B);
    expect(response.results.discardAcks[0]!.applied).toBe(true);
  });

  it('validates permanent-error inventory, element discard DTOs, requests and web detail', () => {
    expect(PERMANENT_QUEUE_ERROR_CODES).toEqual(
      expect.arrayContaining([
        'CLOSE_SIGNAL_TIME_IN_FUTURE',
        'SYNC_ITEM_ID_CONFLICT',
        'SYNC_ITEM_INVALID_PAYLOAD',
        'DELIVERY_EVENT_ALREADY_EXISTS',
      ]),
    );
    expect(isPermanentQueueErrorCode('CLOSE_SIGNAL_TIME_IN_FUTURE')).toBe(true);
    expect(isPermanentQueueErrorCode('VALIDATION_ERROR')).toBe(true);
    expect(isPermanentQueueErrorCode('RATE_LIMITED')).toBe(false);
    expect(isTransientQueueErrorCode('RATE_LIMITED')).toBe(true);
    expect(isTransientQueueErrorCode('APP_UPDATE_REQUIRED')).toBe(true);
    expect(isTransientQueueErrorCode('CLOSE_SIGNAL_TIME_IN_FUTURE')).toBe(false);

    const queueItem = {
      id: UUID7,
      kind: 'close_signal',
      status: 'error',
      errorCode: 'CLOSE_SIGNAL_TIME_IN_FUTURE',
      errorMessage: 'Hora futura.',
      tripId: TRIP_ID,
      unitId: UUID7_B,
      capturedAt: '2026-12-25T11:30:00.000Z',
    };
    expect(QueueItemReportSchema.safeParse(queueItem).success).toBe(true);
    expect(
      QueueItemReportSchema.safeParse({ ...queueItem, status: 'pendiente' }).success,
    ).toBe(false);
    expect(
      QueueItemReportSchema.safeParse({ ...queueItem, status: 'error', errorCode: null }).success,
    ).toBe(false);
    expect(
      QueueItemReportSchema.safeParse({
        ...queueItem,
        replacesItemId: UUID7_B,
      }).success,
    ).toBe(true);

    expect(
      DiscardInstructionRequestSchema.safeParse({ quantity: 2 }).success,
    ).toBe(true);
    expect(
      DiscardInstructionRequestSchema.safeParse({
        itemId: UUID7,
        itemKind: 'close_signal',
        reason: '  Reloj adelantado del teléfono  ',
      }),
    ).toMatchObject({ success: true, data: { reason: 'Reloj adelantado del teléfono' } });
    expect(
      DiscardInstructionRequestSchema.safeParse({
        itemId: UUID7,
        itemKind: 'close_signal',
        reason: '   ',
      }).success,
    ).toBe(false);
    expect(
      DiscardInstructionRequestSchema.safeParse({
        itemId: UUID7,
        itemKind: 'close_signal',
        reason: 'Motivo',
        quantity: 1,
      }).success,
    ).toBe(false);

    const instruction = {
      id: UUID7,
      scope: 'elemento',
      quantity: 1,
      knownQueueCount: 3,
      itemId: UUID7_B,
      itemKind: 'close_signal',
      itemErrorCode: 'CLOSE_SIGNAL_TIME_IN_FUTURE',
      reason: 'Reloj adelantado',
      requestedBy: { id: UUID7, fullName: 'Supervisora' },
      requestedAt: '2026-12-25T12:00:00.000Z',
      status: 'aplicada',
      deliveredAt: '2026-12-25T12:01:00.000Z',
      deliveredVia: 'sync',
      appliedAt: '2026-12-25T12:02:00.000Z',
      appliedVia: 'sync',
      appliedCount: 1,
      appliedRemainingCount: 2,
      ackItemId: UUID7_B,
      ackItemKind: 'close_signal',
      replacement: {
        id: UUID7,
        instructionId: UUID7,
        originalItemId: UUID7_B,
        originalItemKind: 'close_signal',
        replacementItemId: '01950000-0000-7000-8000-000000000099',
        replacementItemKind: 'close_signal',
        reportedAt: '2026-12-25T12:03:00.000Z',
      },
    };
    expect(DiscardInstructionSchema.safeParse(instruction).success).toBe(true);
    expect(
      DeliveredDiscardInstructionSchema.safeParse({
        id: UUID7,
        scope: 'elemento',
        quantity: 1,
        itemId: UUID7_B,
        itemKind: 'close_signal',
        itemErrorCode: 'CLOSE_SIGNAL_TIME_IN_FUTURE',
        reason: 'Reloj adelantado',
        requestedBy: { id: UUID7, fullName: 'Supervisora' },
        requestedAt: '2026-12-25T12:00:00.000Z',
      }).success,
    ).toBe(true);

    expect(
      QueueStatusResponseSchema.safeParse({
        serverTime: '2026-12-25T12:00:00.000Z',
        tripState: null,
        sheetRevision: null,
        queueReport: { accepted: 1, rejected: [{ itemId: UUID7, code: 'DISCARD_REPLACEMENT_INVALID', message: 'Inválido.' }] },
      }).success,
    ).toBe(true);

    const detail = MobileDeviceDetailSchema.safeParse({
      id: UUID7,
      alias: 'Teléfono 01',
      status: 'vinculado',
      appVersion: '1.0.0',
      appBuild: 1,
      updateRequired: false,
      deviceModel: 'Android',
      osVersion: '14',
      publishedTrip: null,
      activeCode: null,
      credentialIssuedAt: null,
      lastContactAt: null,
      lastSyncAt: null,
      lastQueue: null,
      lastRevokedAt: null,
      lastRevokedBy: null,
      createdAt: '2026-12-25T12:00:00.000Z',
      updatedAt: '2026-12-25T12:00:00.000Z',
      queueItems: [{ ...queueItem, reportedAt: '2026-12-25T12:00:00.000Z' }],
      discardInstructions: [instruction],
    });
    expect(detail.success).toBe(true);
    if (detail.success) {
      expect(detail.data.queueItems[0]!.reportedAt).toBe('2026-12-25T12:00:00.000Z');
      expect(detail.data.discardInstructions[0]!.replacement?.replacementItemId).toBe(
        '01950000-0000-7000-8000-000000000099',
      );
    }
  });
});
