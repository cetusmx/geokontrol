import {
  DEVICE_DAILY_LINE_ADVISORY_LOCK_KEY,
  DEVICE_DAILY_LINE_CLOSE_TIME_DEFAULT,
  DEVICE_DAILY_LINE_WINDOW_HOURS,
  addCalendarDays,
  getTodayInTimezone,
  localWallClockToUtc,
} from '@geokontrol/core';
import {
  loadTrackingSettings,
  withTransactionOnClient,
  type TelemetryQueryable,
} from '@geokontrol/telemetry';
import { withAdvisoryLock, type DailyPool } from './advisory-lock.js';

/**
 * Clave del trabajo de línea diaria (`AD-77`): una sola corrida local a la vez.
 * Es el valor del contrato (`20261222`).
 */
export const DEVICES_DAILY_LINE_ADVISORY_LOCK_KEY = DEVICE_DAILY_LINE_ADVISORY_LOCK_KEY;

const WINDOW_MS = DEVICE_DAILY_LINE_WINDOW_HOURS * 60 * 60 * 1000;

export interface DevicesDailyLineOptions {
  pool: DailyPool;
  appTimezone: string;
  now?: Date;
  log?: (event: Record<string, unknown>) => void;
}

export interface DevicesDailyLineDateResult {
  closeDate: string;
  generated: boolean;
  itemCount: number;
  escalatedCount: number;
}

export interface DevicesDailyLineResult {
  skipped: boolean;
  timezone: string;
  closeTime: string;
  generatedDates: string[];
  dates: DevicesDailyLineDateResult[];
}

interface ExistingLineRow {
  exists: number;
}

interface CandidateRow {
  device_id: string;
  unit_id: string;
  imei: string;
  unit_code: string;
  unit_plate: string | null;
  last_seen_at: Date | null;
}

interface PreviousItemRow {
  device_id: string;
}

interface LineItemDraft {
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

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function generateDateLine(
  client: TelemetryQueryable,
  input: {
    closeDate: string;
    closeTime: string;
    timezone: string;
    now: Date;
  },
): Promise<DevicesDailyLineDateResult> {
  const { closeDate, closeTime, timezone, now } = input;

  const existing = await client.query<ExistingLineRow>(
    `SELECT 1 AS exists
       FROM device_daily_lines
      WHERE close_date = $1::date`,
    [closeDate],
  );
  if (existing.rows.length > 0) {
    return { closeDate, generated: false, itemCount: 0, escalatedCount: 0 };
  }

  const closedAt = localWallClockToUtc(closeDate, closeTime, timezone);
  const windowStart = new Date(closedAt.getTime() - WINDOW_MS);
  const previousCloseDate = addCalendarDays(closeDate, -1);

  const candidates = await client.query<CandidateRow>(
    `SELECT d.id AS device_id,
            d.unit_id,
            d.imei,
            u.code AS unit_code,
            u.plate AS unit_plate,
            last_point.origin_time AS last_seen_at
       FROM devices d
       JOIN units u ON u.id = d.unit_id
       LEFT JOIN LATERAL (
         SELECT tp.origin_time
           FROM telemetry_points tp
          WHERE tp.device_id = d.id
            AND tp.source = 'localizador'
            AND tp.origin_time <= $1::timestamptz
          ORDER BY tp.origin_time DESC
          LIMIT 1
       ) last_point ON true
      WHERE d.is_active = true
        AND d.unit_id IS NOT NULL
        AND u.is_active = true
      ORDER BY u.code ASC, d.imei ASC`,
    [closedAt],
  );

  const previousItems = await client.query<PreviousItemRow>(
    `SELECT device_id
       FROM device_daily_line_items
      WHERE close_date = $1::date`,
    [previousCloseDate],
  );
  const previousDeviceIds = new Set(previousItems.rows.map((row) => row.device_id));

  const items: LineItemDraft[] = [];
  for (const row of candidates.rows) {
    const lastSeenAt = row.last_seen_at === null ? null : new Date(row.last_seen_at);
    if (lastSeenAt !== null && lastSeenAt.getTime() > windowStart.getTime()) {
      continue;
    }
    const neverReported = lastSeenAt === null;
    const lastSeenAgeSeconds =
      lastSeenAt === null
        ? null
        : Math.max(0, Math.floor((closedAt.getTime() - lastSeenAt.getTime()) / 1000));
    items.push({
      deviceId: row.device_id,
      unitId: row.unit_id,
      imei: row.imei,
      unitCode: row.unit_code,
      unitPlate: row.unit_plate,
      lastSeenAt,
      lastSeenAgeSeconds,
      neverReported,
      escalated: previousDeviceIds.has(row.device_id),
    });
  }

  const escalatedCount = items.filter((item) => item.escalated).length;

  const inserted = await client.query<{ close_date: string }>(
    `INSERT INTO device_daily_lines (
       close_date, closed_at, window_start, timezone, close_time,
       generated_at, item_count, escalated_count
     )
     VALUES (
       $1::date, $2::timestamptz, $3::timestamptz, $4::text,
       $5::time, $6::timestamptz, $7::int, $8::int
     )
     ON CONFLICT (close_date) DO NOTHING
     RETURNING close_date::text AS close_date`,
    [
      closeDate,
      closedAt,
      windowStart,
      timezone,
      closeTime,
      now,
      items.length,
      escalatedCount,
    ],
  );
  if (inserted.rows.length === 0) {
    return { closeDate, generated: false, itemCount: 0, escalatedCount: 0 };
  }

  for (const item of items) {
    await client.query(
      `INSERT INTO device_daily_line_items (
         close_date, device_id, unit_id, imei, unit_code, unit_plate,
         last_seen_at, last_seen_age_seconds, never_reported, escalated
       )
       VALUES ($1::date, $2, $3, $4, $5, $6, $7::timestamptz, $8::int, $9::boolean, $10::boolean)`,
      [
        closeDate,
        item.deviceId,
        item.unitId,
        item.imei,
        item.unitCode,
        item.unitPlate,
        item.lastSeenAt,
        item.lastSeenAgeSeconds,
        item.neverReported,
        item.escalated,
      ],
    );
  }

  for (const item of items) {
    if (!item.escalated) continue;
    await client.query(
      `INSERT INTO device_daily_line_escalations (
         device_id, unit_id, close_date, previous_close_date, imei,
         unit_code, unit_plate, status, created_at
       )
       VALUES ($1, $2, $3::date, $4::date, $5, $6, $7, 'pendiente', $8::timestamptz)`,
      [
        item.deviceId,
        item.unitId,
        closeDate,
        previousCloseDate,
        item.imei,
        item.unitCode,
        item.unitPlate,
        now,
      ],
    );
  }

  return {
    closeDate,
    generated: true,
    itemCount: items.length,
    escalatedCount,
  };
}

/**
 * Job `devices-daily-line` (`E07-REQ-79..82`, `AD-77`): cada 60 s, bajo el
 * advisory lock local, genera la línea de ayer si falta y la de hoy cuando la
 * hora local ya pasó el cierre configurado en `corralon_expected_arrival`.
 * Cada fecha se escribe en su propia transacción idempotente por `close_date`.
 */
export async function runDevicesDailyLine(
  options: DevicesDailyLineOptions,
): Promise<DevicesDailyLineResult> {
  const now = options.now ?? new Date();
  const log = options.log ?? (() => undefined);
  const baseResult: DevicesDailyLineResult = {
    skipped: false,
    timezone: options.appTimezone,
    closeTime: DEVICE_DAILY_LINE_CLOSE_TIME_DEFAULT,
    generatedDates: [],
    dates: [],
  };

  const outcome = await withAdvisoryLock({
    pool: options.pool,
    key: DEVICES_DAILY_LINE_ADVISORY_LOCK_KEY,
    busyEvent: 'devices_daily_line_skipped',
    log,
    onError: (error) => {
      log({ level: 'error', event: 'devices_daily_line_failed', message: errorMessage(error) });
    },
    run: async (client) => {
      const tracking = await loadTrackingSettings(client);
      const closeTime = tracking.corralonExpectedArrival;
      const timezone = options.appTimezone;
      const result: DevicesDailyLineResult = { ...baseResult, closeTime };

      const today = getTodayInTimezone(timezone, now);
      const todayClose = localWallClockToUtc(today, closeTime, timezone);
      const candidates = [addCalendarDays(today, -1)];
      if (now.getTime() >= todayClose.getTime()) {
        candidates.push(today);
      }

      let firstError: unknown = null;
      for (const closeDate of candidates) {
        try {
          const dateResult = await withTransactionOnClient(client, (tx) =>
            generateDateLine(tx, { closeDate, closeTime, timezone, now }),
          );
          result.dates.push(dateResult);
          if (dateResult.generated) {
            result.generatedDates.push(closeDate);
            log({
              event: 'devices_daily_line_generated',
              closeDate,
              itemCount: dateResult.itemCount,
              escalatedCount: dateResult.escalatedCount,
            });
          }
        } catch (error) {
          if (firstError === null) firstError = error;
          log({
            level: 'error',
            event: 'devices_daily_line_date_failed',
            closeDate,
            message: errorMessage(error),
          });
        }
      }

      log({
        event: 'devices_daily_line_finished',
        closeDate: today,
        closeTime,
        timezone,
        generatedDates: result.generatedDates,
      });
      if (firstError !== null) throw firstError;
      return result;
    },
  });
  if (!outcome.acquired) return { ...baseResult, skipped: true };
  return outcome.value;
}
