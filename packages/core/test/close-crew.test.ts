import { describe, expect, it } from 'vitest';
import {
  CLOSE_SIGNAL_FUTURE_TOLERANCE_SECONDS,
  CLOSE_SIGNAL_PREFERENCE_NEIGHBOR_SECONDS,
  CLOSE_SIGNAL_REASONS,
  CLOSE_SIGNAL_WINDOW_AFTER_MINUTES,
  CLOSE_SIGNAL_WINDOW_BEFORE_MINUTES,
  CloseSignalInputSchema,
  CloseSignalReasonSchema,
  CloseSignalSyncResultSchema,
  CREW_CORRECTION_REASON_MAX,
  ERROR_CODES,
  SYNC_MAX_CLOSE_SIGNALS,
  SyncRequestSchema,
  SyncResponseSchema,
  TripDetailSchema,
  UpdateTripCrewRequestSchema,
} from '../src/index.js';

const UUID7 = '01950000-0000-7000-8000-000000000001';
const UUID7_B = '01950000-0000-7000-8000-000000000002';
const UUID4 = '550e8400-e29b-41d4-a716-446655440000';
const TRIP_ID = '01950000-0000-7000-8000-000000000010';
const ORDER_ID = '01950000-0000-7000-8000-000000000020';

function queue(overrides: Record<string, unknown> = {}) {
  return {
    total: 0,
    pending: 0,
    error: 0,
    byType: { deliveries: 0, points: 0, closeSignals: 0 },
    oldestAt: null,
    ...overrides,
  };
}

function closeSignal(overrides: Record<string, unknown> = {}) {
  return {
    id: UUID7,
    tripId: TRIP_ID,
    capturedAt: '2026-12-25T11:50:00.000Z',
    ...overrides,
  };
}

describe('E03-S5 core close signal and crew correction contracts', () => {
  it('defines close signal constants, reasons and error codes from contract v1.1.0', () => {
    expect(CLOSE_SIGNAL_WINDOW_BEFORE_MINUTES).toBe(5);
    expect(CLOSE_SIGNAL_WINDOW_AFTER_MINUTES).toBe(2);
    expect(CLOSE_SIGNAL_PREFERENCE_NEIGHBOR_SECONDS).toBe(90);
    expect(CLOSE_SIGNAL_FUTURE_TOLERANCE_SECONDS).toBe(300);
    expect(CREW_CORRECTION_REASON_MAX).toBe(500);
    expect(SYNC_MAX_CLOSE_SIGNALS).toBe(5);
    expect(CLOSE_SIGNAL_REASONS).toEqual([
      'corralon_probado_antes_de_compuerta',
      'trip_no_en_curso',
      'trip_no_publicado',
      'sin_prueba_corralon',
      'en_o_despues_de_compuerta',
    ]);
    for (const code of [
      'TRIP_VERDICT_FROZEN',
      'CLOSE_SIGNAL_TIME_IN_FUTURE',
      'SYNC_ITEM_ID_CONFLICT',
      'SYNC_ITEM_OUTSIDE_AUTHORIZED_UNIT',
    ]) {
      expect(ERROR_CODES[code as keyof typeof ERROR_CODES]).toBe(code);
    }
  });

  it('validates CloseSignalInput UUIDv7, tripId and capturedAt and the batch limit of 5', () => {
    expect(CloseSignalInputSchema.safeParse(closeSignal()).success).toBe(true);
    expect(CloseSignalInputSchema.safeParse(closeSignal({ id: UUID4 })).success).toBe(false);
    expect(CloseSignalInputSchema.safeParse(closeSignal({ tripId: 'no-uuid' })).success).toBe(false);
    expect(CloseSignalInputSchema.safeParse(closeSignal({ capturedAt: 'sin-fecha' })).success).toBe(
      false,
    );
    expect(
      SyncRequestSchema.safeParse({
        deviceNow: '2026-12-25T12:00:00.000Z',
        queue: queue({ total: 1, pending: 1, byType: { deliveries: 0, points: 0, closeSignals: 1 } }),
        closeSignals: [closeSignal()],
      }).success,
    ).toBe(true);
    expect(
      SyncRequestSchema.safeParse({
        deviceNow: '2026-12-25T12:00:00.000Z',
        queue: queue(),
        closeSignals: Array.from({ length: 6 }, (_, index) =>
          closeSignal({ id: `01950000-0000-7000-8000-${String(index + 1).padStart(12, '0')}` }),
        ),
      }).success,
    ).toBe(false);
  });

  it('validates CloseSignalSyncResult for aceptada, no_procede and error', () => {
    expect(
      CloseSignalSyncResultSchema.safeParse({
        id: UUID7,
        status: 'aceptada',
        duplicate: false,
        reasonCode: 'corralon_probado_antes_de_compuerta',
        message: 'Señal recibida.',
        alertId: UUID7_B,
        alertOpened: true,
        capturedAt: '2026-12-25T11:55:00.000Z',
        deviceCapturedAt: '2026-12-25T11:50:00.000Z',
        clockOffsetMs: 300_000,
      }).success,
    ).toBe(true);
    expect(
      CloseSignalSyncResultSchema.safeParse({
        id: UUID7,
        status: 'no_procede',
        duplicate: false,
        reasonCode: 'sin_prueba_corralon',
        message: 'Sin prueba.',
        alertId: null,
        alertOpened: false,
        capturedAt: '2026-12-25T11:55:00.000Z',
        deviceCapturedAt: '2026-12-25T11:50:00.000Z',
        clockOffsetMs: 0,
      }).success,
    ).toBe(true);
    expect(
      CloseSignalSyncResultSchema.safeParse({
        id: UUID7,
        status: 'error',
        duplicate: false,
        reasonCode: null,
        message: 'Hora futura.',
        alertId: null,
        alertOpened: null,
        capturedAt: null,
        deviceCapturedAt: null,
        clockOffsetMs: null,
        code: 'CLOSE_SIGNAL_TIME_IN_FUTURE',
      }).success,
    ).toBe(true);
    expect(CloseSignalReasonSchema.safeParse('otro').success).toBe(false);
    expect(
      SyncResponseSchema.safeParse({
        serverTime: '2026-12-25T12:00:00.000Z',
        clockOffsetMs: 0,
        tripState: null,
        sheetRevision: null,
        queueReport: { accepted: 0, rejected: [] },
        pendingDiscardInstructions: [],
        results: { events: [], points: [], closeSignals: [], discardAcks: [] },
      }).success,
    ).toBe(true);
  });

  it('validates UpdateTripCrewRequest reason trimming/null/length and assistantIds 0..5 without duplicates', () => {
    expect(
      UpdateTripCrewRequestSchema.parse({
        operatorId: UUID7,
        assistantIds: [],
        unitId: TRIP_ID,
        reason: '  El operador real fue otro  ',
      }),
    ).toMatchObject({
      operatorId: UUID7,
      reason: 'El operador real fue otro',
    });
    expect(
      UpdateTripCrewRequestSchema.parse({
        operatorId: UUID7,
        reason: '   ',
      }).reason,
    ).toBeNull();
    const omitted = UpdateTripCrewRequestSchema.parse({ operatorId: UUID7 });
    expect(omitted.reason).toBeNull();
    expect(
      UpdateTripCrewRequestSchema.parse({
        operatorId: UUID7,
        unitId: null,
        reason: null,
      }).unitId,
    ).toBeNull();
    expect(
      UpdateTripCrewRequestSchema.safeParse({
        operatorId: UUID7,
        reason: 'x'.repeat(501),
      }).success,
    ).toBe(false);
    expect(
      UpdateTripCrewRequestSchema.safeParse({
        operatorId: UUID7,
        assistantIds: Array.from(
          { length: 6 },
          (_, index) => `01950000-0000-7000-8000-${String(index + 10).padStart(12, '0')}`,
        ),
      }).success,
    ).toBe(false);
    expect(
      UpdateTripCrewRequestSchema.safeParse({
        operatorId: UUID7,
        assistantIds: [UUID7_B, UUID7_B.toUpperCase()],
      }).success,
    ).toBe(false);
    expect(
      UpdateTripCrewRequestSchema.safeParse({
        operatorId: UUID7,
        assistantIds: [UUID7_B],
      }).success,
    ).toBe(true);
    // v1.3.0 agrega `resolvableOrders` para la resolución de pedidos abiertos.
    expect(Object.keys(TripDetailSchema.shape)).toEqual([
      'trip',
      'crew',
      'stops',
      'plannedRoute',
      'departureCenter',
      'auditEvents',
      'resolvableOrders',
    ]);
    expect(ORDER_ID).toBeTruthy();
  });
});
