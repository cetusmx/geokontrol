import {
  AppError,
  ERROR_CODES,
  type EventSyncResult,
  type SyncRequestEnvelope,
  type SyncResponse,
  type TripState,
} from '@geokontrol/core';
import type { Pool } from 'pg';
import { withTransaction } from '../db.js';
import {
  MAX_CLOCK_OFFSET_MS,
  parseEventSlots,
  parseSignatureCandidates,
  processFieldDeliveryEvent,
  SyncItemError,
  validateEventContent,
  type SyncClock,
  type SyncDeviceContext,
} from '../deliveries/events.js';
import { buildRouteSheet, tripStateFromSheet } from './sheet.js';

export interface ProcessSyncParams {
  pool: Pool;
  device: SyncDeviceContext;
  body: SyncRequestEnvelope;
  clock: SyncClock;
  app: { appVersion: string | null; appBuild: number | null };
}

export async function processSyncRequest(params: ProcessSyncParams): Promise<SyncResponse> {
  const { pool, device, body, clock, app } = params;
  if (Math.abs(clock.clockOffsetMs) > MAX_CLOCK_OFFSET_MS) {
    const message = 'El reloj del dispositivo está fuera del rango permitido.';
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, {
      deviceNow: [message],
    });
  }
  if (
    body.points.length > 0 ||
    body.closeSignals.length > 0 ||
    body.discardAcks.length > 0
  ) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      'El lote de este endpoint solo procesa firmas y eventos de campo.',
      {
        points: body.points.length > 0 ? ['Los puntos GPS pertenecen a E03-S3.'] : [],
        closeSignals: body.closeSignals.length > 0 ? ['Las señales de cierre pertenecen a E03-S5.'] : [],
        discardAcks: body.discardAcks.length > 0 ? ['Los acuses de descarte pertenecen a E03-S3.'] : [],
      },
    );
  }
  const eventSlots = parseEventSlots(body.events);
  const signatureCandidates = parseSignatureCandidates(body.signatures);

  const eventResults: EventSyncResult[] = [];
  for (const slot of eventSlots) {
    const content = validateEventContent(slot.raw);
    if (!content.ok) {
      eventResults.push({
        id: slot.id,
        status: 'error',
        duplicate: false,
        code: ERROR_CODES.VALIDATION_ERROR,
        message: content.message,
      });
      continue;
    }
    try {
      const result = await withTransaction(pool, (client) =>
        processFieldDeliveryEvent(client, {
          device,
          clock,
          input: content.value,
          signatureCandidates,
        }),
      );
      eventResults.push(result);
    } catch (error) {
      if (error instanceof SyncItemError) {
        eventResults.push({
          id: slot.id,
          status: 'error',
          duplicate: false,
          code: error.code,
          message: error.message,
        });
        continue;
      }
      throw error;
    }
  }

  await pool.query(
    `UPDATE mobile_devices
        SET last_queue_count = $2,
            last_queue_pending = $3,
            last_queue_error = $4,
            last_queue_deliveries = $5,
            last_queue_points = $6,
            last_queue_close_signals = $7,
            last_queue_oldest_at = $8,
            last_queue_reported_at = $9,
            last_contact_at = $9,
            last_sync_at = $9,
            app_version = COALESCE($10, app_version),
            app_build = COALESCE($11, app_build),
            updated_at = $9
      WHERE id = $1`,
    [
      device.id,
      body.queue.total,
      body.queue.pending,
      body.queue.error,
      body.queue.byType.deliveries,
      body.queue.byType.points,
      body.queue.byType.closeSignals,
      body.queue.oldestAt ? new Date(body.queue.oldestAt) : null,
      clock.serverNow,
      app.appVersion,
      app.appBuild,
    ],
  );

  let tripState: TripState | null = null;
  let sheetRevision: string | null = null;
  if (device.publishedTripId) {
    try {
      const sheet = await withTransaction(pool, (client) =>
        buildRouteSheet(client, device.publishedTripId!),
      );
      sheetRevision = sheet.sheetRevision;
      tripState = tripStateFromSheet(sheet.routeSheet, sheet.sheetRevision);
    } catch (error) {
      if (error instanceof AppError && error.code === ERROR_CODES.MOBILE_TRIP_NOT_PUBLISHED) {
        tripState = null;
        sheetRevision = null;
      } else {
        throw error;
      }
    }
  }

  return {
    serverTime: clock.serverNow.toISOString(),
    clockOffsetMs: clock.clockOffsetMs,
    tripState,
    sheetRevision,
    results: {
      events: eventResults,
      points: [],
      closeSignals: [],
      discardAcks: [],
    },
  };
}
