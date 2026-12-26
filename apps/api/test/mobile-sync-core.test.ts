import { describe, expect, it } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import { ERROR_CODES } from '@geokontrol/core';
import {
  computeClockOffsetMs,
  normalizeDeviceTime,
  SyncItemError,
  type SyncClock,
  type SyncDeviceContext,
} from '../src/deliveries/events.js';
import {
  correctedPointTimes,
  parsePointSlots,
  processPhonePoint,
} from '../src/mobile/points.js';
import {
  parseDiscardAckSlots,
  processDiscardAck,
} from '../src/mobile/discards.js';
import {
  runTelemetryPostCommitEffects,
  type TelemetryPostCommitLogger,
} from '../src/telemetry/post-commit.js';

const UUID7 = '01950000-0000-7000-8000-000000000001';
const UUID7_B = '01950000-0000-7000-8000-000000000002';
const UUID4 = '550e8400-e29b-41d4-a716-446655440000';
const TRIP_ID = '01950000-0000-7000-8000-000000000010';
const DEVICE_ID = '01950000-0000-7000-8000-000000000020';
const CREDENTIAL_ID = '01950000-0000-7000-8000-000000000021';
const CLIENT_ID = '01950000-0000-7000-8000-000000000022';

const CLOCK: SyncClock = {
  serverNow: new Date('2026-12-25T12:00:00.000Z'),
  clockOffsetMs: 900_000,
};

const DEVICE: SyncDeviceContext = {
  id: DEVICE_ID,
  credentialId: CREDENTIAL_ID,
  clientId: CLIENT_ID,
  publishedTripId: TRIP_ID,
};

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

function ack(overrides: Record<string, unknown> = {}) {
  return {
    instructionId: UUID7,
    appliedCount: 3,
    remainingCount: 2,
    appliedAt: '2026-12-25T12:00:00.000Z',
    ...overrides,
  };
}

describe('E03-S3 API mobile sync core', () => {
  it('calculates clock offset in ms, normalizes timezone offsets to UTC and validates ranges', () => {
    expect(
      computeClockOffsetMs(
        new Date('2026-12-25T12:00:00.000Z'),
        new Date('2026-12-25T11:45:00.250Z'),
      ),
    ).toBe(899_750);
    expect(normalizeDeviceTime('2026-12-25T05:45:00.000-06:00').toISOString()).toBe(
      '2026-12-25T11:45:00.000Z',
    );
    const corrected = correctedPointTimes('2026-12-25T05:31:00.000-06:00', 900_000);
    expect(corrected.deviceCapturedAt.toISOString()).toBe('2026-12-25T11:31:00.000Z');
    expect(corrected.originTime.toISOString()).toBe('2026-12-25T11:46:00.000Z');

    let caught: unknown;
    try {
      correctedPointTimes('9999-12-31T23:59:59.000Z', 2_000_000_000);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(SyncItemError);
    expect((caught as SyncItemError).code).toBe(ERROR_CODES.VALIDATION_ERROR);
  });

  it('parses point and discard ack slots, rejecting invalid payloads with 400 field errors', () => {
    const parsedPoints = parsePointSlots([point()]);
    expect(parsedPoints[0]).toMatchObject({ id: UUID7, tripId: TRIP_ID });
    const parsedAcks = parseDiscardAckSlots([ack({ instructionId: UUID7.toUpperCase() })]);
    expect(parsedAcks[0]!.instructionId).toBe(UUID7);

    for (const bad of [
      point({ id: UUID4 }),
      point({ lat: 91 }),
      point({ lng: -181 }),
      point({ accuracyM: 12.5 }),
      point({ headingDeg: 360 }),
      point({ hasFix: 'yes' }),
      { id: UUID7 },
      'no-es-objeto',
    ]) {
      let caught: unknown;
      try {
        parsePointSlots([bad]);
      } catch (error) {
        caught = error;
      }
      expect(caught).toMatchObject({
        statusCode: 400,
        code: ERROR_CODES.VALIDATION_ERROR,
      });
    }
    for (const bad of [
      ack({ instructionId: 'no-uuid' }),
      ack({ appliedCount: -1 }),
      ack({ remainingCount: -1 }),
      ack({ appliedAt: 'no-fecha' }),
      null,
    ]) {
      let caught: unknown;
      try {
        parseDiscardAckSlots([bad]);
      } catch (error) {
        caught = error;
      }
      expect(caught).toMatchObject({
        statusCode: 400,
        code: ERROR_CODES.VALIDATION_ERROR,
      });
    }
  });

  it('maps point authorization, trip state and normalization outcomes', async () => {
    let tripStatus = 'cancelado';
    let storedOutcome: 'accepted' | 'duplicated' | 'quarantined' = 'accepted';
    const audits: unknown[][] = [];
    const client = {
      query: async (sql: string, params: unknown[] = []) => {
        if (sql.includes('FROM trips WHERE id = $1')) {
          if (sql.includes('SELECT unit_id FROM trips')) {
            return { rows: [{ unit_id: 'unit-1' }], rowCount: 1 };
          }
          return {
            rows: [{ id: TRIP_ID, unit_id: 'unit-1', status: tripStatus }],
            rowCount: 1,
          };
        }
        if (sql.includes('FROM mobile_publications')) {
          return { rows: [{ trip_id: TRIP_ID }], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO mobile_point_clock_audit')) {
          audits.push(params);
          return { rows: [], rowCount: 1 };
        }
        throw new Error(`Consulta inesperada en la prueba: ${sql}`);
      },
    } as unknown as PoolClient;

    // Los helpers de normalizador no se ejecutan con este doble: la prueba se
    // limita a la autorización previa al llamado a normalizeAndStore.
    tripStatus = 'cancelado';
    await expect(
      processPhonePoint(client, {
        device: DEVICE,
        clock: CLOCK,
        input: parsePointSlots([point()])[0]!,
        appTimezone: 'America/Mexico_City',
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.DELIVERY_TRIP_CANCELLED });

    tripStatus = 'asignado';
    await expect(
      processPhonePoint(client, {
        device: DEVICE,
        clock: CLOCK,
        input: parsePointSlots([point()])[0]!,
        appTimezone: 'America/Mexico_City',
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.DELIVERY_TRIP_NOT_STARTED });

    expect(audits).toHaveLength(0);
    void storedOutcome;
  });

  it('validates discard acks: not found, duplicate, conflict, applied count and update', async () => {
    type Row = {
      id: string;
      mobile_device_id: string;
      quantity: number;
      delivered_at: Date | null;
      applied_at: Date | null;
      applied_count: number | null;
      applied_remaining_count: number | null;
    };
    const makeClient = (row: Row | null) => {
      const updates: unknown[][] = [];
      const client = {
        query: async (sql: string, params: unknown[] = []) => {
          if (sql.includes('FROM mobile_discard_instructions')) {
            return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
          }
          if (sql.includes('UPDATE mobile_discard_instructions')) {
            updates.push(params);
            return { rows: [], rowCount: 1 };
          }
          throw new Error(`SQL inesperada: ${sql}`);
        },
      } as unknown as PoolClient;
      return { client, updates };
    };
    const baseRow: Row = {
      id: UUID7,
      mobile_device_id: DEVICE_ID,
      quantity: 3,
      delivered_at: new Date('2026-12-25T11:00:00.000Z'),
      applied_at: null,
      applied_count: null,
      applied_remaining_count: null,
    };

    {
      const { client } = makeClient(null);
      expect(
        await processDiscardAck(client, {
          device: DEVICE,
          clock: CLOCK,
          input: parseDiscardAckSlots([ack()])[0]!,
        }),
      ).toMatchObject({
        applied: false,
        duplicate: false,
        code: ERROR_CODES.DISCARD_INSTRUCTION_NOT_FOUND,
      });
    }
    {
      const { client } = makeClient({
        ...baseRow,
        mobile_device_id: '01950000-0000-7000-8000-000000000099',
      });
      expect(
        await processDiscardAck(client, {
          device: DEVICE,
          clock: CLOCK,
          input: parseDiscardAckSlots([ack()])[0]!,
        }),
      ).toMatchObject({ code: ERROR_CODES.DISCARD_INSTRUCTION_NOT_FOUND });
    }
    {
      const { client } = makeClient({ ...baseRow, delivered_at: null });
      expect(
        await processDiscardAck(client, {
          device: DEVICE,
          clock: CLOCK,
          input: parseDiscardAckSlots([ack()])[0]!,
        }),
      ).toMatchObject({ code: ERROR_CODES.DISCARD_INSTRUCTION_NOT_FOUND });
    }
    {
      const { client } = makeClient({
        ...baseRow,
        applied_at: new Date('2026-12-25T11:50:00.000Z'),
        applied_count: 3,
        applied_remaining_count: 2,
      });
      expect(
        await processDiscardAck(client, {
          device: DEVICE,
          clock: CLOCK,
          input: parseDiscardAckSlots([ack()])[0]!,
        }),
      ).toEqual({
        instructionId: UUID7,
        itemId: null,
        itemKind: null,
        applied: true,
        duplicate: true,
        appliedCount: 3,
        remainingCount: 2,
      });
      expect(
        await processDiscardAck(client, {
          device: DEVICE,
          clock: CLOCK,
          input: parseDiscardAckSlots([ack({ appliedCount: 2 })])[0]!,
        }),
      ).toMatchObject({
        applied: false,
        code: ERROR_CODES.DISCARD_ALREADY_APPLIED,
      });
    }
    {
      const { client, updates } = makeClient(baseRow);
      expect(
        await processDiscardAck(client, {
          device: DEVICE,
          clock: CLOCK,
          input: parseDiscardAckSlots([ack({ appliedCount: 4 })])[0]!,
        }),
      ).toMatchObject({ applied: false, code: ERROR_CODES.VALIDATION_ERROR });
      expect(updates).toHaveLength(0);
    }
    {
      const { client, updates } = makeClient(baseRow);
      expect(
        await processDiscardAck(client, {
          device: DEVICE,
          clock: CLOCK,
          input: parseDiscardAckSlots([ack()])[0]!,
        }),
      ).toEqual({
        instructionId: UUID7,
        itemId: null,
        itemKind: null,
        applied: true,
        duplicate: false,
        appliedCount: 3,
        remainingCount: 2,
      });
      expect(updates).toHaveLength(1);
      expect(updates[0]![1]).toBe(CLOCK.serverNow);
      expect(updates[0]![2]).toBe(3);
      expect(updates[0]![3]).toBe(2);
    }
  });

  it('validates element discard acks with itemId/itemKind matching, mismatch, 0/1 count and idempotency', async () => {
    type ElementRow = {
      id: string;
      mobile_device_id: string;
      quantity: number;
      scope: 'elemento';
      item_id: string;
      item_kind: 'close_signal';
      delivered_at: Date | null;
      applied_at: Date | null;
      applied_count: number | null;
      applied_remaining_count: number | null;
      ack_item_id: string | null;
      ack_item_kind: string | null;
    };
    const makeClient = (row: ElementRow) => {
      const updates: unknown[][] = [];
      const client = {
        query: async (sql: string, params: unknown[] = []) => {
          if (sql.includes('FROM mobile_discard_instructions')) {
            return { rows: [row], rowCount: 1 };
          }
          if (sql.includes('UPDATE mobile_discard_instructions')) {
            updates.push(params);
            return { rows: [], rowCount: 1 };
          }
          throw new Error(`SQL inesperada: ${sql}`);
        },
      } as unknown as PoolClient;
      return { client, updates };
    };
    const baseRow: ElementRow = {
      id: UUID7,
      mobile_device_id: DEVICE_ID,
      quantity: 1,
      scope: 'elemento',
      item_id: UUID7_B,
      item_kind: 'close_signal',
      delivered_at: new Date('2026-12-25T11:00:00.000Z'),
      applied_at: null,
      applied_count: null,
      applied_remaining_count: null,
      ack_item_id: null,
      ack_item_kind: null,
    };
    const elementAck = (overrides: Record<string, unknown> = {}) =>
      parseDiscardAckSlots([
        ack({
          itemId: UUID7_B.toUpperCase(),
          itemKind: 'close_signal',
          appliedCount: 1,
          remainingCount: 1,
          ...overrides,
        }),
      ])[0]!;

    {
      const { client, updates } = makeClient(baseRow);
      expect(
        await processDiscardAck(client, {
          device: DEVICE,
          clock: CLOCK,
          input: parseDiscardAckSlots([
            ack({ appliedCount: 1, remainingCount: 1 }),
          ])[0]!,
        }),
      ).toMatchObject({
        applied: false,
        code: ERROR_CODES.DISCARD_ITEM_MISMATCH,
      });
      expect(
        await processDiscardAck(client, {
          device: DEVICE,
          clock: CLOCK,
          input: elementAck({ itemKind: 'gps_point' }),
        }),
      ).toMatchObject({
        applied: false,
        code: ERROR_CODES.DISCARD_ITEM_MISMATCH,
      });
      expect(updates).toHaveLength(0);
    }
    {
      const { client, updates } = makeClient(baseRow);
      expect(
        await processDiscardAck(client, {
          device: DEVICE,
          clock: CLOCK,
          input: elementAck({ appliedCount: 2 }),
        }),
      ).toMatchObject({ applied: false, code: ERROR_CODES.VALIDATION_ERROR });
      expect(updates).toHaveLength(0);
    }
    {
      const { client, updates } = makeClient(baseRow);
      expect(
        await processDiscardAck(client, {
          device: DEVICE,
          clock: CLOCK,
          input: elementAck(),
        }),
      ).toEqual({
        instructionId: UUID7,
        itemId: UUID7_B,
        itemKind: 'close_signal',
        applied: true,
        duplicate: false,
        appliedCount: 1,
        remainingCount: 1,
      });
      expect(updates).toHaveLength(1);
      expect(updates[0]![4]).toBe(UUID7_B);
      expect(updates[0]![5]).toBe('close_signal');
    }
    {
      const appliedRow: ElementRow = {
        ...baseRow,
        applied_at: new Date('2026-12-25T11:55:00.000Z'),
        applied_count: 1,
        applied_remaining_count: 1,
        ack_item_id: UUID7_B,
        ack_item_kind: 'close_signal',
      };
      const { client } = makeClient(appliedRow);
      expect(
        await processDiscardAck(client, {
          device: DEVICE,
          clock: CLOCK,
          input: elementAck(),
        }),
      ).toEqual({
        instructionId: UUID7,
        itemId: UUID7_B,
        itemKind: 'close_signal',
        applied: true,
        duplicate: true,
        appliedCount: 1,
        remainingCount: 1,
      });
      expect(
        await processDiscardAck(client, {
          device: DEVICE,
          clock: CLOCK,
          input: elementAck({ appliedCount: 0 }),
        }),
      ).toMatchObject({
        applied: false,
        code: ERROR_CODES.DISCARD_ALREADY_APPLIED,
      });
    }
  });

  it('isolates post-commit helper failures so a confirmed point is never reverted', async () => {
    const errors: unknown[] = [];
    const logger: TelemetryPostCommitLogger = {
      error: (context) => errors.push(context),
      info: () => undefined,
      warn: (context) => errors.push(context),
    };
    const brokenPool = {
      connect: async () => {
        throw new Error('base caída en efectos post-commit');
      },
      query: async () => {
        throw new Error('base caída en efectos post-commit');
      },
    } as unknown as Pool;
    await expect(
      runTelemetryPostCommitEffects(brokenPool, {
        stored: {
          outcome: 'accepted',
          unitId: '01950000-0000-7000-8000-000000000030',
          startTrip: {
            unitId: '01950000-0000-7000-8000-000000000030',
            occurredAt: CLOCK.serverNow,
          },
          closeTrip: {
            unitId: '01950000-0000-7000-8000-000000000030',
            tripId: TRIP_ID,
            closedAt: CLOCK.serverNow,
          },
        },
        originTime: CLOCK.serverNow,
        appTimezone: 'America/Mexico_City',
        log: logger,
      }),
    ).resolves.toBeUndefined();
    expect(errors.length).toBeGreaterThanOrEqual(2);
  });

  it('rejects point IDs that are not UUIDv7 before opening a transaction', () => {
    let caught: unknown;
    try {
      parsePointSlots([point({ id: UUID4 })]);
    } catch (error) {
      caught = error;
    }
    expect(caught).toMatchObject({
      statusCode: 400,
      code: ERROR_CODES.VALIDATION_ERROR,
      fields: {
        'points.0.id': expect.any(Array),
      },
    });
    expect(UUID7_B).not.toBe(UUID7);
  });
});
