import type { Pool } from 'pg';
import {
  AppError,
  ERROR_CODES,
  getTodayInTimezone,
  isValidCalendarDate,
  localWallClockToUtc,
  type AuthUser,
  type DeviceBoardSummary,
  type DeviceDailyLine,
  type DeviceDailyLineItem,
  type DeviceEscalation,
  type DeviceEscalationList,
  type DeviceEscalationStatus,
  type DeviceSettings,
} from '@geokontrol/core';
import { withRepeatableReadReadOnly, withTransaction } from '../db.js';
import { loadDeviceSettingsWithDb } from './settings.js';
import {
  actorRef,
  iso,
  isoRequired,
  type Queryable,
} from './shared.js';

interface DailyLineRow {
  close_date: string;
  closed_at: Date;
  window_start: Date;
  timezone: string;
  close_time: string;
  generated_at: Date;
  item_count: number;
  escalated_count: number;
}

interface DailyLineItemRow {
  id: string;
  close_date: string;
  device_id: string;
  unit_id: string;
  imei: string;
  unit_code: string;
  unit_plate: string | null;
  unit_is_active: boolean;
  last_seen_at: Date | null;
  last_seen_age_seconds: number | null;
  never_reported: boolean;
  escalated: boolean;
}

interface EscalationRow {
  id: string;
  device_id: string;
  unit_id: string;
  unit_code: string;
  unit_plate: string | null;
  unit_is_active: boolean;
  imei: string;
  close_date: string;
  previous_close_date: string;
  status: string;
  created_at: Date;
  acknowledged_by: string | null;
  acknowledged_by_name: string | null;
  acknowledged_at: Date | null;
}

const DAILY_LINE_SELECT = `
  SELECT to_char(l.close_date, 'YYYY-MM-DD') AS close_date,
         l.closed_at,
         l.window_start,
         l.timezone,
         to_char(l.close_time, 'HH24:MI') AS close_time,
         l.generated_at,
         l.item_count,
         l.escalated_count
    FROM device_daily_lines l
   WHERE l.close_date = $1::date
`;

const ESCALATION_SELECT = `
  SELECT e.id,
         e.device_id,
         e.unit_id,
         e.unit_code,
         e.unit_plate,
         u.is_active AS unit_is_active,
         e.imei,
         to_char(e.close_date, 'YYYY-MM-DD') AS close_date,
         to_char(e.previous_close_date, 'YYYY-MM-DD') AS previous_close_date,
         e.status,
         e.created_at,
         e.acknowledged_by,
         ack.full_name AS acknowledged_by_name,
         e.acknowledged_at
    FROM device_daily_line_escalations e
    JOIN units u ON u.id = e.unit_id
    LEFT JOIN users ack ON ack.id = e.acknowledged_by
`;

function mapEscalation(row: EscalationRow): DeviceEscalation {
  return {
    id: row.id,
    deviceId: row.device_id,
    unitId: row.unit_id,
    unit: {
      id: row.unit_id,
      code: row.unit_code,
      plate: row.unit_plate,
      isActive: row.unit_is_active,
    },
    imei: row.imei,
    closeDate: row.close_date,
    previousCloseDate: row.previous_close_date,
    status: row.status as DeviceEscalationStatus,
    createdAt: isoRequired(row.created_at),
    acknowledgedBy: actorRef(row.acknowledged_by, row.acknowledged_by_name),
    acknowledgedAt: iso(row.acknowledged_at),
  };
}

function mapDailyLineItem(row: DailyLineItemRow): DeviceDailyLineItem {
  return {
    id: row.id,
    closeDate: row.close_date,
    deviceId: row.device_id,
    unitId: row.unit_id,
    unit: {
      id: row.unit_id,
      code: row.unit_code,
      plate: row.unit_plate,
      isActive: row.unit_is_active,
    },
    imei: row.imei,
    lastSeenAt: iso(row.last_seen_at),
    lastSeenAgeSeconds:
      row.last_seen_age_seconds === null ? null : Number(row.last_seen_age_seconds),
    neverReported: row.never_reported,
    escalated: row.escalated,
  };
}

function validationError(field: string, message: string): AppError {
  return new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, { [field]: [message] });
}

async function loadDailyLineWithDb(
  db: Queryable,
  input: {
    date?: string;
    now: Date;
    appTimezone: string;
    settings?: DeviceSettings;
  },
): Promise<DeviceDailyLine> {
  const settings =
    input.settings ?? (await loadDeviceSettingsWithDb(db, input.appTimezone));
  const today = getTodayInTimezone(settings.timezone, input.now);

  if (input.date !== undefined) {
    if (!isValidCalendarDate(input.date)) {
      throw validationError(
        'date',
        'La fecha debe ser una fecha calendario válida con formato YYYY-MM-DD.',
      );
    }
    if (input.date > today) {
      throw validationError('date', 'La fecha de cierre no puede ser futura.');
    }
  }

  const latestRes = await db.query<{ latest_close_date: string | null }>(
    `SELECT to_char(MAX(close_date), 'YYYY-MM-DD') AS latest_close_date
       FROM device_daily_lines`,
  );
  const latestCloseDate = latestRes.rows[0]?.latest_close_date ?? null;
  const hasAnyLine = latestCloseDate !== null;
  const closeDate = input.date ?? latestCloseDate ?? today;

  const lineRes = await db.query<DailyLineRow>(DAILY_LINE_SELECT, [closeDate]);
  const line = lineRes.rows[0];
  if (!line) {
    const closeTime = settings.dayCloseTime;
    const timezone = settings.timezone;
    return {
      state: 'no_generada',
      closeDate,
      hasAnyLine,
      latestCloseDate,
      closeTime,
      timezone,
      scheduledCloseAt: localWallClockToUtc(closeDate, closeTime, timezone).toISOString(),
      closedAt: null,
      windowStart: null,
      generatedAt: null,
      itemCount: 0,
      escalatedCount: 0,
      empty: false,
      items: [],
    };
  }

  const itemsRes = await db.query<DailyLineItemRow>(
    `SELECT i.id,
            to_char(i.close_date, 'YYYY-MM-DD') AS close_date,
            i.device_id,
            i.unit_id,
            i.imei,
            i.unit_code,
            i.unit_plate,
            u.is_active AS unit_is_active,
            i.last_seen_at,
            i.last_seen_age_seconds,
            i.never_reported,
            i.escalated
       FROM device_daily_line_items i
       JOIN units u ON u.id = i.unit_id
      WHERE i.close_date = $1::date
      ORDER BY i.escalated DESC, i.unit_code ASC, i.imei ASC`,
    [closeDate],
  );
  const items = itemsRes.rows.map(mapDailyLineItem);
  const itemCount = Number(line.item_count);
  const escalatedCount = Number(line.escalated_count);
  return {
    state: 'generada',
    closeDate: line.close_date,
    hasAnyLine,
    latestCloseDate,
    closeTime: line.close_time,
    timezone: line.timezone,
    scheduledCloseAt: localWallClockToUtc(
      line.close_date,
      line.close_time,
      line.timezone,
    ).toISOString(),
    closedAt: isoRequired(line.closed_at),
    windowStart: isoRequired(line.window_start),
    generatedAt: isoRequired(line.generated_at),
    itemCount,
    escalatedCount,
    empty: itemCount === 0,
    items,
  };
}

export async function loadDeviceDailyLine(
  pool: Pool,
  query: { date?: string },
  now: Date = new Date(),
  appTimezone: string,
): Promise<DeviceDailyLine> {
  return withRepeatableReadReadOnly(pool, (client) =>
    loadDailyLineWithDb(client, {
      date: query.date,
      now,
      appTimezone,
    }),
  );
}

async function loadEscalationsWithDb(
  db: Queryable,
  status: DeviceEscalationStatus | 'todos',
  now: Date,
): Promise<DeviceEscalationList> {
  const res = await db.query<EscalationRow>(
    `${ESCALATION_SELECT}
      WHERE ($1::text = 'todos' OR e.status = $1::text)
      ORDER BY e.close_date DESC, e.created_at DESC, e.id DESC`,
    [status],
  );
  return {
    items: res.rows.map(mapEscalation),
    serverTime: now.toISOString(),
  };
}

export async function loadDeviceEscalations(
  pool: Pool,
  query: { status: DeviceEscalationStatus | 'todos' },
  now: Date = new Date(),
): Promise<DeviceEscalationList> {
  return withRepeatableReadReadOnly(pool, (client) =>
    loadEscalationsWithDb(client, query.status, now),
  );
}

export async function acknowledgeDeviceEscalation(
  pool: Pool,
  actor: AuthUser,
  escalationId: string,
  now: Date = new Date(),
): Promise<DeviceEscalation> {
  return withTransaction(pool, async (client) => {
    const current = await client.query<{ id: string; status: string }>(
      `SELECT id, status
         FROM device_daily_line_escalations
        WHERE id = $1
        FOR UPDATE`,
      [escalationId.toLowerCase()],
    );
    const row = current.rows[0];
    if (!row) {
      throw new AppError(
        404,
        ERROR_CODES.DEVICE_ESCALATION_NOT_FOUND,
        'Aviso de escalamiento no encontrado.',
      );
    }
    if (row.status !== 'pendiente') {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_ESCALATION_ALREADY_ACKNOWLEDGED,
        'El aviso de escalamiento ya fue atendido.',
      );
    }

    const updated = await client.query<{ id: string }>(
      `UPDATE device_daily_line_escalations
          SET status = 'atendido',
              acknowledged_by = $2,
              acknowledged_at = $3
        WHERE id = $1
          AND status = 'pendiente'
        RETURNING id`,
      [escalationId.toLowerCase(), actor.id, now],
    );
    if (updated.rows.length === 0) {
      throw new AppError(
        409,
        ERROR_CODES.DEVICE_ESCALATION_ALREADY_ACKNOWLEDGED,
        'El aviso de escalamiento ya fue atendido.',
      );
    }

    const mapped = await client.query<EscalationRow>(
      `${ESCALATION_SELECT}
        WHERE e.id = $1`,
      [escalationId.toLowerCase()],
    );
    const escalation = mapped.rows[0];
    if (!escalation) {
      throw new AppError(
        404,
        ERROR_CODES.DEVICE_ESCALATION_NOT_FOUND,
        'Aviso de escalamiento no encontrado.',
      );
    }
    return mapEscalation(escalation);
  });
}

export async function loadDeviceBoardSummary(
  pool: Pool,
  now: Date = new Date(),
  appTimezone: string,
): Promise<DeviceBoardSummary> {
  return withRepeatableReadReadOnly(pool, async (client) => {
    const settings = await loadDeviceSettingsWithDb(client, appTimezone);
    const dailyLine = await loadDailyLineWithDb(client, {
      now,
      appTimezone,
      settings,
    });
    const escalations = await loadEscalationsWithDb(client, 'pendiente', now);
    return {
      serverTime: now.toISOString(),
      closeTime: settings.dayCloseTime,
      timezone: settings.timezone,
      dailyLine,
      pendingEscalations: escalations.items,
    };
  });
}
