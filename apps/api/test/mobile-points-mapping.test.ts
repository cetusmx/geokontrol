import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PoolClient } from 'pg';
import { ERROR_CODES } from '@geokontrol/core';
import { parsePointSlots } from '../src/mobile/points.js';
import type { SyncClock, SyncDeviceContext } from '../src/deliveries/events.js';

const mocks = vi.hoisted(() => ({
  normalizeAndStore: vi.fn(),
  computeContentHash: vi.fn(() => Buffer.alloc(32, 7)),
}));

vi.mock('@geokontrol/telemetry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@geokontrol/telemetry')>();
  return {
    ...actual,
    normalizeAndStore: mocks.normalizeAndStore,
    computeContentHash: mocks.computeContentHash,
  };
});

const { processPhonePoint } = await import('../src/mobile/points.js');

const UUID7 = '01950000-0000-7000-8000-000000000001';
const TRIP_ID = '01950000-0000-7000-8000-000000000010';
const DEVICE_ID = '01950000-0000-7000-8000-000000000020';
const CREDENTIAL_ID = '01950000-0000-7000-8000-000000000021';
const CLIENT_ID = '01950000-0000-7000-8000-000000000022';
const UNIT_ID = '01950000-0000-7000-8000-000000000030';
const POINT_ID = '01950000-0000-7000-8000-000000000040';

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

const POINT = parsePointSlots([
  {
    id: UUID7,
    tripId: TRIP_ID,
    capturedAt: '2026-12-25T11:31:00.000Z',
    lat: 21.1219,
    lng: -101.6824,
    accuracyM: 18,
    speedKmh: 32.5,
    headingDeg: 90,
    hasFix: true,
  },
])[0]!;

function fakeClient(options: { existingPoint?: boolean; quarantineReason?: string } = {}) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const client = {
    query: async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      if (sql.includes('SELECT unit_id FROM trips')) {
        return { rows: [{ unit_id: UNIT_ID }], rowCount: 1 };
      }
      if (sql.includes('FROM mobile_publications')) {
        return { rows: [{ trip_id: TRIP_ID }], rowCount: 1 };
      }
      if (sql.includes('SELECT id, unit_id, status FROM trips')) {
        return { rows: [{ id: TRIP_ID, unit_id: UNIT_ID, status: 'en_curso' }], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO mobile_point_clock_audit')) {
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('FROM telemetry_points')) {
        return {
          rows: options.existingPoint ? [{ exists: 1 }] : [],
          rowCount: options.existingPoint ? 1 : 0,
        };
      }
      if (sql.includes('FROM telemetry_quarantine')) {
        return {
          rows: [{ reason: options.quarantineReason ?? 'fuera_de_ventana' }],
          rowCount: 1,
        };
      }
      throw new Error(`Consulta inesperada: ${sql}`);
    },
  } as unknown as PoolClient;
  return { client, calls };
}

describe('E03-S3 API point result mapping with E05 normalizer double', () => {
  beforeEach(() => {
    mocks.normalizeAndStore.mockReset();
    mocks.computeContentHash.mockReset();
    mocks.computeContentHash.mockReturnValue(Buffer.alloc(32, 7));
  });

  it('maps an accepted point to sincronizado, writes clock audit and returns post-commit effects', async () => {
    mocks.normalizeAndStore.mockResolvedValue({
      outcome: 'accepted',
      pointId: POINT_ID,
      reason: null,
      unitId: UNIT_ID,
      startTrip: null,
      closeTrip: null,
    });
    const { client, calls } = fakeClient();
    const processed = await processPhonePoint(client, {
      device: DEVICE,
      clock: CLOCK,
      input: POINT,
      appTimezone: 'UTC',
    });
    expect(mocks.normalizeAndStore.mock.calls[0]![2]).toEqual({ appTimezone: 'UTC' });
    expect(processed.result).toEqual({
      id: UUID7,
      status: 'sincronizado',
      duplicate: false,
      pointId: POINT_ID,
    });
    expect(processed.postCommit?.originTime.toISOString()).toBe(
      '2026-12-25T11:46:00.000Z',
    );
    const event = mocks.normalizeAndStore.mock.calls[0]![1] as Record<string, unknown>;
    expect(event).toMatchObject({
      source: 'telefono',
      identity: CLIENT_ID,
      imei: null,
      unitId: UNIT_ID,
      deviceId: null,
      valid: true,
      accuracyM: 18,
      speedKmh: 32.5,
      headingDeg: 90,
    });
    expect((event.originTime as Date).toISOString()).toBe('2026-12-25T11:46:00.000Z');
    const audit = calls.find((call) => call.sql.includes('INSERT INTO mobile_point_clock_audit'));
    expect(audit).toBeTruthy();
    expect(audit!.params[0]).toBe(POINT_ID);
    expect(audit!.params[1]).toBe(DEVICE_ID);
    expect(audit!.params[2]).toBe(CREDENTIAL_ID);
    expect(audit!.params[3]).toBe(UNIT_ID);
    expect((audit!.params[4] as Date).toISOString()).toBe('2026-12-25T11:31:00.000Z');
    expect(audit!.params[5]).toBe(900_000);
    expect((audit!.params[6] as Date).toISOString()).toBe('2026-12-25T11:46:00.000Z');
  });

  it('passes valid=false to E05 when the phone reports hasFix=false', async () => {
    mocks.normalizeAndStore.mockResolvedValue({
      outcome: 'accepted',
      pointId: POINT_ID,
      reason: null,
      unitId: UNIT_ID,
      startTrip: null,
      closeTrip: null,
    });
    const { client } = fakeClient();
    const processed = await processPhonePoint(client, {
      device: DEVICE,
      clock: CLOCK,
      input: { ...POINT, hasFix: false },
      appTimezone: 'America/Mexico_City',
    });
    expect(processed.result.status).toBe('sincronizado');
    const event = mocks.normalizeAndStore.mock.calls[0]![1] as Record<string, unknown>;
    expect(event.valid).toBe(false);
  });

  it('maps a duplicated accepted point to sincronizado duplicate without writing audit', async () => {
    mocks.normalizeAndStore.mockResolvedValue({
      outcome: 'duplicated',
      pointId: null,
      reason: null,
      unitId: null,
      startTrip: null,
      closeTrip: null,
    });
    const { client, calls } = fakeClient({ existingPoint: true });
    const processed = await processPhonePoint(client, {
      device: DEVICE,
      clock: CLOCK,
      input: POINT,
      appTimezone: 'America/Mexico_City',
    });
    expect(processed.result).toEqual({
      id: UUID7,
      status: 'sincronizado',
      duplicate: true,
      pointId: null,
    });
    expect(processed.postCommit).toBeNull();
    expect(calls.some((call) => call.sql.includes('INSERT INTO mobile_point_clock_audit'))).toBe(
      false,
    );
  });

  it('maps a quarantined point and a repeated quarantine to TELEMETRY_QUARANTINED', async () => {
    mocks.normalizeAndStore.mockResolvedValueOnce({
      outcome: 'quarantined',
      pointId: null,
      reason: 'fuera_de_ventana',
      unitId: null,
      startTrip: null,
      closeTrip: null,
    });
    const first = fakeClient();
    const quarantined = await processPhonePoint(first.client, {
      device: DEVICE,
      clock: CLOCK,
      input: POINT,
      appTimezone: 'America/Mexico_City',
    });
    expect(quarantined.result).toMatchObject({
      id: UUID7,
      status: 'error',
      duplicate: false,
      pointId: null,
      code: ERROR_CODES.TELEMETRY_QUARANTINED,
    });
    expect(quarantined.result.message).toContain('fuera_de_ventana');
    expect(quarantined.postCommit).toBeNull();

    mocks.normalizeAndStore.mockResolvedValueOnce({
      outcome: 'duplicated',
      pointId: null,
      reason: null,
      unitId: null,
      startTrip: null,
      closeTrip: null,
    });
    const second = fakeClient({ existingPoint: false, quarantineReason: 'fuera_de_ventana' });
    const repeated = await processPhonePoint(second.client, {
      device: DEVICE,
      clock: CLOCK,
      input: POINT,
      appTimezone: 'America/Mexico_City',
    });
    expect(repeated.result).toMatchObject({
      id: UUID7,
      status: 'error',
      duplicate: false,
      pointId: null,
      code: ERROR_CODES.TELEMETRY_QUARANTINED,
    });
    expect(repeated.result.message).toContain('fuera_de_ventana');
  });
});
