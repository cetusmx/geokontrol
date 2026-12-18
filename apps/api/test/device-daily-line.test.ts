import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AppError } from '@geokontrol/core';
import { loadDeviceDailyLine } from '../src/dispositivos/daily-line.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');

interface FakeState {
  latest: string | null;
  line: Record<string, unknown> | null;
  items: Array<Record<string, unknown>>;
}

function createReadPool(state: FakeState) {
  const query = async <T = Record<string, unknown>>(
    sql: string,
  ): Promise<{ rows: T[]; rowCount: number | null }> => {
    const flat = sql.replace(/\s+/g, ' ').trim();
    const done = (rows: unknown[]) => ({ rows: rows as T[], rowCount: rows.length });
    if (
      flat === 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' ||
      flat === 'COMMIT' ||
      flat === 'ROLLBACK'
    ) {
      return done([]);
    }
    if (flat.startsWith("SELECT to_char(c.corralon_expected_arrival, 'HH24:MI') AS day_close_time")) {
      return done([
        {
          day_close_time: '20:00',
          device_city_radius_km: 100,
          device_gate_phase: 'fase_1',
          telemetry_settings_updated_at: null,
          updated_by_name: null,
        },
      ]);
    }
    if (flat.startsWith("SELECT to_char(MAX(close_date), 'YYYY-MM-DD') AS latest_close_date")) {
      return done([{ latest_close_date: state.latest }]);
    }
    if (flat.startsWith("SELECT to_char(l.close_date, 'YYYY-MM-DD') AS close_date")) {
      return done(state.line ? [state.line] : []);
    }
    if (flat.startsWith("SELECT i.id, to_char(i.close_date, 'YYYY-MM-DD') AS close_date")) {
      return done(state.items);
    }
    throw new Error(`Unhandled read query: ${flat}`);
  };
  const client = {
    query,
    release() {
      // sin recursos
    },
  };
  return { connect: async () => client } as never;
}

describe('E07-S3 API daily line unit rules', () => {
  it('returns no_generada before close with scheduled close in application timezone', async () => {
    const pool = createReadPool({ latest: null, line: null, items: [] });
    const line = await loadDeviceDailyLine(
      pool,
      {},
      new Date('2026-12-18T19:00:00.000Z'), // 18 dic 13:00 local
      'America/Mexico_City',
    );
    expect(line).toMatchObject({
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
    });
  });

  it('maps a generated snapshot without recalculating and distinguishes empty explicit lines', async () => {
    const generated = createReadPool({
      latest: '2026-12-17',
      line: {
        close_date: '2026-12-17',
        closed_at: new Date('2026-12-18T02:00:00.000Z'),
        window_start: new Date('2026-12-17T02:00:00.000Z'),
        timezone: 'America/Mexico_City',
        close_time: '20:00',
        generated_at: new Date('2026-12-18T02:00:05.000Z'),
        item_count: 1,
        escalated_count: 1,
      },
      items: [
        {
          id: '01950000-0000-7000-8000-000000009001',
          close_date: '2026-12-17',
          device_id: '01950000-0000-7000-8000-000000001001',
          unit_id: '01950000-0000-7000-8000-000000000101',
          imei: '356938035643811',
          unit_code: 'U-04',
          unit_plate: 'JHM-3350-D',
          unit_is_active: true,
          last_seen_at: null,
          last_seen_age_seconds: null,
          never_reported: true,
          escalated: true,
        },
      ],
    });
    const line = await loadDeviceDailyLine(
      generated,
      { date: '2026-12-17' },
      new Date('2026-12-18T03:00:00.000Z'),
      'America/Mexico_City',
    );
    expect(line).toMatchObject({
      state: 'generada',
      closeDate: '2026-12-17',
      hasAnyLine: true,
      latestCloseDate: '2026-12-17',
      empty: false,
      itemCount: 1,
      escalatedCount: 1,
      scheduledCloseAt: '2026-12-18T02:00:00.000Z',
    });
    expect(line.items[0]).toMatchObject({
      closeDate: '2026-12-17',
      imei: '356938035643811',
      neverReported: true,
      lastSeenAgeSeconds: null,
      escalated: true,
      unit: { code: 'U-04', plate: 'JHM-3350-D', isActive: true },
    });

    const empty = createReadPool({
      latest: '2026-12-17',
      line: {
        close_date: '2026-12-17',
        closed_at: new Date('2026-12-18T02:00:00.000Z'),
        window_start: new Date('2026-12-17T02:00:00.000Z'),
        timezone: 'America/Mexico_City',
        close_time: '20:00',
        generated_at: new Date('2026-12-18T02:00:05.000Z'),
        item_count: 0,
        escalated_count: 0,
      },
      items: [],
    });
    const emptyLine = await loadDeviceDailyLine(
      empty,
      {},
      new Date('2026-12-18T03:00:00.000Z'),
      'America/Mexico_City',
    );
    expect(emptyLine).toMatchObject({
      state: 'generada',
      closeDate: '2026-12-17',
      itemCount: 0,
      escalatedCount: 0,
      empty: true,
      items: [],
    });
  });

  it('rejects invalid or future dates with VALIDATION_ERROR on fields.date', async () => {
    const pool = createReadPool({ latest: null, line: null, items: [] });
    for (const date of ['2026-02-30', '2026-12-19']) {
      let caught: unknown;
      try {
        await loadDeviceDailyLine(
          pool,
          { date },
          new Date('2026-12-18T19:00:00.000Z'),
          'America/Mexico_City',
        );
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(AppError);
      const appError = caught as AppError;
      expect(appError.statusCode).toBe(400);
      expect(appError.code).toBe('VALIDATION_ERROR');
      expect(appError.fields?.date).toBeDefined();
    }
  });

  it('has no SMS, email, push or worker HTTP seam in E07-S3 code', async () => {
    const files = [
      'apps/worker/src/jobs/device-daily-line.ts',
      'apps/api/src/dispositivos/daily-line.ts',
      'apps/web/src/pages/dispositivos/DailyLinePanel.tsx',
      'apps/web/src/pages/monitoreo/DeviceBoardPanels.tsx',
    ];
    const channelPattern =
      /\b(twilio|nodemailer|web-push|webpush|smtp|sendmail|sendSms|sendPush|sendEmail)\b/i;
    for (const relative of files) {
      const content = await fs.readFile(path.join(REPO_ROOT, relative), 'utf8');
      expect(content, relative).not.toMatch(channelPattern);
    }
    const workerJob = await fs.readFile(
      path.join(REPO_ROOT, 'apps/worker/src/jobs/device-daily-line.ts'),
      'utf8',
    );
    expect(workerJob).not.toMatch(/\bfetch\s*\(/);
    expect(workerJob).not.toMatch(/https?:\/\//);

    const boardPanels = await fs.readFile(
      path.join(REPO_ROOT, 'apps/web/src/pages/monitoreo/DeviceBoardPanels.tsx'),
      'utf8',
    );
    expect(boardPanels).not.toMatch(/EventSource/);
  });
});
