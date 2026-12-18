import { describe, expect, it } from 'vitest';
import { DEVICE_DAILY_LINE_ADVISORY_LOCK_KEY } from '@geokontrol/core';
import {
  DEVICES_DAILY_LINE_ADVISORY_LOCK_KEY,
  runDevicesDailyLine,
} from '../src/daily.js';

const TZ = 'America/Mexico_City';
const UNIT_A = '01960000-0000-7000-8000-0000000001a1';
const UNIT_B = '01960000-0000-7000-8000-0000000001b1';
const UNIT_C = '01960000-0000-7000-8000-0000000001c1';
const DEVICE_A = '01960000-0000-7000-8000-00000000d0a1';
const DEVICE_B = '01960000-0000-7000-8000-00000000d0b1';
const DEVICE_C = '01960000-0000-7000-8000-00000000d0c1';

interface FakeDevice {
  id: string;
  unitId: string | null;
  unitCode: string;
  unitPlate: string | null;
  imei: string;
  active: boolean;
  unitActive: boolean;
  points: Date[];
}

interface FakeLine {
  closeDate: string;
  closedAt: Date;
  windowStart: Date;
  timezone: string;
  closeTime: string;
  generatedAt: Date;
  itemCount: number;
  escalatedCount: number;
}

interface FakeItem {
  closeDate: string;
  deviceId: string;
  unitId: string;
  imei: string;
  unitCode: string;
  unitPlate: string | null;
  lastSeenAt: Date | null;
  lastSeenAgeSeconds: number | null;
  neverReported: boolean;
  escalated: boolean;
}

interface FakeEscalation {
  deviceId: string;
  unitId: string;
  closeDate: string;
  previousCloseDate: string;
  imei: string;
  unitCode: string;
  unitPlate: string | null;
  createdAt: Date;
}

function createFake(
  options: {
    locked?: boolean;
    closeTime?: string;
    devices?: FakeDevice[];
    lines?: FakeLine[];
    items?: FakeItem[];
    failDate?: string;
  } = {},
) {
  const state = {
    locked: options.locked ?? true,
    closeTime: options.closeTime ?? '20:00',
    failDate: options.failDate ?? null,
    devices: options.devices ?? [],
    lines: new Map((options.lines ?? []).map((line) => [line.closeDate, line])),
    items: [...(options.items ?? [])],
    escalations: [] as FakeEscalation[],
    headerInserts: 0,
    released: 0,
    unlocked: false,
    queries: [] as string[],
  };

  const query = async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<{ rows: T[]; rowCount: number | null }> => {
    const flat = sql.replace(/\s+/g, ' ').trim();
    state.queries.push(flat);
    const done = (rows: unknown[]) => ({ rows: rows as T[], rowCount: rows.length });

    if (flat === 'BEGIN' || flat === 'COMMIT' || flat === 'ROLLBACK') return done([]);
    if (flat.startsWith('SELECT pg_try_advisory_lock')) {
      expect(params[0]).toBe(DEVICES_DAILY_LINE_ADVISORY_LOCK_KEY);
      return done([{ locked: state.locked }]);
    }
    if (flat.startsWith('SELECT pg_advisory_unlock')) {
      state.unlocked = true;
      return done([{ pg_advisory_unlock: true }]);
    }
    if (flat.startsWith('SELECT telemetry_corridor_width_m')) {
      return done([
        {
          telemetry_corridor_width_m: 500,
          telemetry_stop_radius_m: 150,
          corralon_expected_arrival: `${state.closeTime}:00`,
          corralon_tolerance_minutes: 90,
          verdict_min_coverage: 0.8,
          verdict_reconciliation_hours: 72,
        },
      ]);
    }
    if (flat.startsWith('SELECT 1 AS exists FROM device_daily_lines')) {
      const closeDate = String(params[0]);
      if (state.failDate === closeDate) throw new Error(`fallo simulado ${closeDate}`);
      return done(state.lines.has(closeDate) ? [{ exists: 1 }] : []);
    }
    if (flat.startsWith('SELECT d.id AS device_id, d.unit_id, d.imei')) {
      expect(flat).toContain('d.is_active = true');
      expect(flat).toContain('d.unit_id IS NOT NULL');
      expect(flat).toContain('u.is_active = true');
      expect(flat).toContain("tp.source = 'localizador'");
      expect(flat).toContain('origin_time <= $1::timestamptz');
      const closedAt = new Date(String(params[0]));
      const rows = state.devices
        .filter((device) => device.active && device.unitId !== null && device.unitActive)
        .map((device) => {
          const eligible = device.points
            .filter((point) => point.getTime() <= closedAt.getTime())
            .sort((a, b) => b.getTime() - a.getTime());
          return {
            device_id: device.id,
            unit_id: device.unitId,
            imei: device.imei,
            unit_code: device.unitCode,
            unit_plate: device.unitPlate,
            last_seen_at: eligible[0] ?? null,
          };
        });
      return done(rows);
    }
    if (flat.startsWith('SELECT device_id FROM device_daily_line_items')) {
      const closeDate = String(params[0]);
      return done(
        state.items
          .filter((item) => item.closeDate === closeDate)
          .map((item) => ({ device_id: item.deviceId })),
      );
    }
    if (flat.startsWith('INSERT INTO device_daily_lines')) {
      state.headerInserts += 1;
      const closeDate = String(params[0]);
      if (state.lines.has(closeDate)) return done([]);
      const line: FakeLine = {
        closeDate,
        closedAt: new Date(String(params[1])),
        windowStart: new Date(String(params[2])),
        timezone: String(params[3]),
        closeTime: String(params[4]),
        generatedAt: new Date(String(params[5])),
        itemCount: Number(params[6]),
        escalatedCount: Number(params[7]),
      };
      state.lines.set(closeDate, line);
      return done([{ close_date: closeDate }]);
    }
    if (flat.startsWith('INSERT INTO device_daily_line_items')) {
      state.items.push({
        closeDate: String(params[0]),
        deviceId: String(params[1]),
        unitId: String(params[2]),
        imei: String(params[3]),
        unitCode: String(params[4]),
        unitPlate: (params[5] as string | null) ?? null,
        lastSeenAt: params[6] === null ? null : new Date(String(params[6])),
        lastSeenAgeSeconds: params[7] === null ? null : Number(params[7]),
        neverReported: Boolean(params[8]),
        escalated: Boolean(params[9]),
      });
      return done([]);
    }
    if (flat.startsWith('INSERT INTO device_daily_line_escalations')) {
      state.escalations.push({
        deviceId: String(params[0]),
        unitId: String(params[1]),
        closeDate: String(params[2]),
        previousCloseDate: String(params[3]),
        imei: String(params[4]),
        unitCode: String(params[5]),
        unitPlate: (params[6] as string | null) ?? null,
        createdAt: new Date(String(params[7])),
      });
      return done([]);
    }
    throw new Error(`Unhandled device daily line query: ${flat}`);
  };

  const client = {
    query,
    release() {
      state.released += 1;
    },
  };

  return Object.assign(state, { pool: { connect: async () => client } });
}

describe('runDevicesDailyLine - línea diaria por cierre de jornada (E07-REQ-79..82)', () => {
  it('uses the contracted advisory lock value', () => {
    expect(DEVICE_DAILY_LINE_ADVISORY_LOCK_KEY).toBe(20261222);
    expect(DEVICES_DAILY_LINE_ADVISORY_LOCK_KEY).toBe(DEVICE_DAILY_LINE_ADVISORY_LOCK_KEY);
  });

  it('before close generates yesterday only; after close generates yesterday and today', async () => {
    const fake = createFake({
      devices: [
        {
          id: DEVICE_A,
          unitId: UNIT_A,
          unitCode: 'U-01',
          unitPlate: 'PL-01',
          imei: '356938035643801',
          active: true,
          unitActive: true,
          points: [],
        },
      ],
    });

    const before = await runDevicesDailyLine({
      pool: fake.pool,
      appTimezone: TZ,
      now: new Date('2026-12-18T01:59:00.000Z'), // 17 dic 19:59 local
    });
    expect(before.generatedDates).toEqual(['2026-12-16']);
    expect(fake.lines.has('2026-12-17')).toBe(false);

    const after = await runDevicesDailyLine({
      pool: fake.pool,
      appTimezone: TZ,
      now: new Date('2026-12-18T02:00:00.000Z'), // 17 dic 20:00 local
    });
    expect(after.generatedDates).toEqual(['2026-12-17']);
    expect(fake.lines.has('2026-12-17')).toBe(true);
    expect(fake.unlocked).toBe(true);
    expect(fake.released).toBe(2);
  });

  it('respects a configured close time different from 20:00', async () => {
    const fake = createFake({
      closeTime: '18:00',
      devices: [
        {
          id: DEVICE_A,
          unitId: UNIT_A,
          unitCode: 'U-01',
          unitPlate: 'PL-01',
          imei: '356938035643801',
          active: true,
          unitActive: true,
          points: [],
        },
      ],
    });
    const result = await runDevicesDailyLine({
      pool: fake.pool,
      appTimezone: TZ,
      now: new Date('2026-12-18T00:05:00.000Z'), // 17 dic 18:05 local
    });
    expect(result.closeTime).toBe('18:00');
    expect(result.generatedDates).toEqual(['2026-12-16', '2026-12-17']);
    expect(fake.lines.get('2026-12-17')?.closedAt.toISOString()).toBe(
      '2026-12-18T00:00:00.000Z',
    );
  });

  it('includes never reported and pre-window devices, excludes recent points and refacciones', async () => {
    const closedAt = new Date('2026-12-18T02:00:00.000Z');
    const fake = createFake({
      devices: [
        {
          // Punto dentro de la ventana: no entra en la línea.
          id: DEVICE_A,
          unitId: UNIT_A,
          unitCode: 'U-01',
          unitPlate: 'PL-01',
          imei: '356938035643801',
          active: true,
          unitActive: true,
          points: [new Date('2026-12-17T03:00:00.000Z')],
        },
        {
          // Último punto justo en window_start: entra con neverReported=false.
          id: DEVICE_B,
          unitId: UNIT_B,
          unitCode: 'U-02',
          unitPlate: 'PL-02',
          imei: '356938035643802',
          active: true,
          unitActive: true,
          points: [new Date('2026-12-17T02:00:00.000Z')],
        },
        {
          // Nunca reportado: entra con neverReported=true y edad nula.
          id: DEVICE_C,
          unitId: UNIT_C,
          unitCode: 'U-03',
          unitPlate: 'PL-03',
          imei: '356938035643803',
          active: true,
          unitActive: true,
          points: [],
        },
        {
          // Refacción sin unidad y unidad inactiva quedan fuera.
          id: '01960000-0000-7000-8000-00000000d0d1',
          unitId: null,
          unitCode: 'REF',
          unitPlate: null,
          imei: '356938035643804',
          active: true,
          unitActive: true,
          points: [],
        },
        {
          id: '01960000-0000-7000-8000-00000000d0e1',
          unitId: '01960000-0000-7000-8000-0000000001e1',
          unitCode: 'U-04',
          unitPlate: 'PL-04',
          imei: '356938035643805',
          active: true,
          unitActive: false,
          points: [],
        },
      ],
      items: [
        {
          closeDate: '2026-12-16',
          deviceId: DEVICE_C,
          unitId: UNIT_C,
          imei: '356938035643803',
          unitCode: 'U-03',
          unitPlate: 'PL-03',
          lastSeenAt: null,
          lastSeenAgeSeconds: null,
          neverReported: true,
          escalated: false,
        },
      ],
    });

    const result = await runDevicesDailyLine({
      pool: fake.pool,
      appTimezone: TZ,
      now: closedAt,
    });
    expect(result.dates.find((date) => date.closeDate === '2026-12-17')).toMatchObject({
      generated: true,
      itemCount: 2,
      escalatedCount: 1,
    });

    const line = fake.lines.get('2026-12-17')!;
    expect(line.closedAt.toISOString()).toBe('2026-12-18T02:00:00.000Z');
    expect(line.windowStart.toISOString()).toBe('2026-12-17T02:00:00.000Z');
    expect(line.timezone).toBe(TZ);
    expect(line.closeTime).toBe('20:00');

    const currentItems = fake.items.filter((item) => item.closeDate === '2026-12-17');
    expect(currentItems.map((item) => item.deviceId).sort()).toEqual(
      [DEVICE_B, DEVICE_C].sort(),
    );
    const old = currentItems.find((item) => item.deviceId === DEVICE_B)!;
    expect(old.neverReported).toBe(false);
    expect(old.lastSeenAgeSeconds).toBe(86400);
    expect(old.escalated).toBe(false);

    const never = currentItems.find((item) => item.deviceId === DEVICE_C)!;
    expect(never.neverReported).toBe(true);
    expect(never.lastSeenAt).toBeNull();
    expect(never.lastSeenAgeSeconds).toBeNull();
    expect(never.escalated).toBe(true);

    expect(fake.escalations).toHaveLength(1);
    expect(fake.escalations[0]).toMatchObject({
      deviceId: DEVICE_C,
      unitId: UNIT_C,
      closeDate: '2026-12-17',
      previousCloseDate: '2026-12-16',
      imei: '356938035643803',
      unitCode: 'U-03',
      unitPlate: 'PL-03',
    });
  });

  it('is idempotent per close_date and skips when another process holds the lock', async () => {
    const fake = createFake({
      devices: [
        {
          id: DEVICE_C,
          unitId: UNIT_C,
          unitCode: 'U-03',
          unitPlate: 'PL-03',
          imei: '356938035643803',
          active: true,
          unitActive: true,
          points: [],
        },
      ],
    });
    const first = await runDevicesDailyLine({
      pool: fake.pool,
      appTimezone: TZ,
      now: new Date('2026-12-18T02:01:00.000Z'),
    });
    expect(first.generatedDates).toEqual(['2026-12-16', '2026-12-17']);
    const headerInsertsAfterFirst = fake.headerInserts;
    const itemCountAfterFirst = fake.items.length;

    const second = await runDevicesDailyLine({
      pool: fake.pool,
      appTimezone: TZ,
      now: new Date('2026-12-18T02:02:00.000Z'),
    });
    expect(second.generatedDates).toEqual([]);
    expect(fake.headerInserts).toBe(headerInsertsAfterFirst);
    expect(fake.items).toHaveLength(itemCountAfterFirst);

    const busy = createFake({ locked: false });
    const skipped = await runDevicesDailyLine({
      pool: busy.pool,
      appTimezone: TZ,
      now: new Date('2026-12-18T02:01:00.000Z'),
    });
    expect(skipped.skipped).toBe(true);
    expect(busy.headerInserts).toBe(0);
  });

  it('continues with today when generating yesterday fails and rethrows for retry', async () => {
    const fake = createFake({
      failDate: '2026-12-17',
      devices: [
        {
          id: DEVICE_C,
          unitId: UNIT_C,
          unitCode: 'U-03',
          unitPlate: 'PL-03',
          imei: '356938035643803',
          active: true,
          unitActive: true,
          points: [],
        },
      ],
    });
    await expect(
      runDevicesDailyLine({
        pool: fake.pool,
        appTimezone: TZ,
        now: new Date('2026-12-19T02:01:00.000Z'),
      }),
    ).rejects.toThrow(/fallo simulado 2026-12-17/);
    expect(fake.lines.has('2026-12-17')).toBe(false);
    expect(fake.lines.has('2026-12-18')).toBe(true);
    expect(fake.unlocked).toBe(true);
  });
});
