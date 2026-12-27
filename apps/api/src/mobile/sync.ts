import {
  AppError,
  ERROR_CODES,
  type CloseSignalSyncResult,
  type DiscardAckResult,
  type EventSyncResult,
  type PointSyncResult,
  type QueueReportResult,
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
import { parsePointSlots, processPhonePoint } from './points.js';
import {
  loadDeliveredDiscardInstructions,
  markPendingDiscardInstructionsDelivered,
  parseDiscardAckSlots,
  processDiscardAck,
  recordQueueReport,
} from './discards.js';
import {
  parseCloseSignalSlots,
  processCloseSignal,
} from './close-signals.js';
import {
  runTelemetryPostCommitEffects,
  type TelemetryPostCommitLogger,
} from '../telemetry/post-commit.js';

export interface ProcessSyncParams {
  pool: Pool;
  device: SyncDeviceContext;
  body: SyncRequestEnvelope;
  clock: SyncClock;
  app: { appVersion: string | null; appBuild: number | null };
  appTimezone?: string;
  log?: TelemetryPostCommitLogger;
}

function itemErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Error al procesar el elemento.';
}

export async function processSyncRequest(params: ProcessSyncParams): Promise<SyncResponse> {
  const { pool, device, body, clock, app } = params;
  const appTimezone = params.appTimezone ?? 'America/Mexico_City';
  if (Math.abs(clock.clockOffsetMs) > MAX_CLOCK_OFFSET_MS) {
    const message = 'El reloj del dispositivo está fuera del rango permitido.';
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, {
      deviceNow: [message],
    });
  }
  const eventSlots = parseEventSlots(body.events);
  const signatureCandidates = parseSignatureCandidates(body.signatures);
  const pointSlots = parsePointSlots(body.points);
  const closeSignalSlots = parseCloseSignalSlots(body.closeSignals);
  const discardAckSlots = parseDiscardAckSlots(body.discardAcks);

  // El contacto y el último conteo conocido se registran al recibir el lote;
  // `last_sync_at` solo se mueve cuando el lote termina de procesarse. El
  // inventario reportado se reemplaza después de procesar los acuses para que
  // un reemplazo que llega junto con el acuse de su descarte vea la
  // instrucción ya aplicada en la misma sincronización.
  await withTransaction(pool, async (client) => {
    await client.query(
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
  });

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

  const pointResults: PointSyncResult[] = [];
  for (const input of pointSlots) {
    try {
      const processed = await withTransaction(pool, (client) =>
        processPhonePoint(client, {
          device,
          clock,
          input,
          appTimezone,
        }),
      );
      pointResults.push(processed.result);
      if (processed.postCommit) {
        try {
          await runTelemetryPostCommitEffects(pool, {
            stored: processed.postCommit.stored,
            originTime: processed.postCommit.originTime,
            appTimezone,
            log: params.log,
          });
        } catch (error) {
          // Defensa adicional: el helper ya aísla cada efecto; un fallo aquí
          // nunca revierte el punto que ya quedó confirmado.
          params.log?.error?.(
            { err: error, unitId: device.publishedTripId },
            'mobile telemetry post-commit effects failed',
          );
        }
      }
    } catch (error) {
      if (error instanceof SyncItemError) {
        pointResults.push({
          id: input.id,
          status: 'error',
          duplicate: false,
          pointId: null,
          code: error.code,
          message: error.message,
        });
        continue;
      }
      throw error;
    }
  }

  const closeSignalResults: CloseSignalSyncResult[] = [];
  for (const input of closeSignalSlots) {
    try {
      const result = await withTransaction(pool, (client) =>
        processCloseSignal(client, { device, clock, input }),
      );
      closeSignalResults.push(result);
    } catch (error) {
      if (error instanceof SyncItemError) {
        closeSignalResults.push({
          id: input.id,
          status: 'error',
          duplicate: false,
          reasonCode: null,
          message: error.message,
          alertId: null,
          alertOpened: null,
          capturedAt: null,
          deviceCapturedAt: null,
          clockOffsetMs: null,
          code: error.code,
        });
        continue;
      }
      throw error;
    }
  }

  const discardAckResults: DiscardAckResult[] = [];
  for (const input of discardAckSlots) {
    try {
      const result = await withTransaction(pool, (client) =>
        processDiscardAck(client, { device, clock, input }),
      );
      discardAckResults.push(result);
    } catch (error) {
      const pgError = error as { code?: string };
      if (pgError.code === '23514' || pgError.code === '22003' || pgError.code === '22007') {
        discardAckResults.push({
          instructionId: input.instructionId,
          itemId: input.itemId ?? null,
          itemKind: input.itemKind ?? null,
          applied: false,
          duplicate: false,
          appliedCount: null,
          remainingCount: null,
          code: ERROR_CODES.VALIDATION_ERROR,
          message: itemErrorMessage(error),
        });
        continue;
      }
      throw error;
    }
  }

  const queueReport: QueueReportResult = await withTransaction(pool, (client) =>
    recordQueueReport(client, {
      deviceId: device.id,
      items: body.queue.items,
      now: clock.serverNow,
    }),
  );

  await pool.query(
    `UPDATE mobile_devices
        SET last_sync_at = $2,
            updated_at = $2
      WHERE id = $1`,
    [device.id, clock.serverNow],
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

  await withTransaction(pool, (client) =>
    markPendingDiscardInstructionsDelivered(client, {
      deviceId: device.id,
      credentialId: device.credentialId,
      now: clock.serverNow,
      via: 'sync',
    }),
  );
  const pendingDiscardInstructions = await loadDeliveredDiscardInstructions(pool, device.id);

  return {
    serverTime: clock.serverNow.toISOString(),
    clockOffsetMs: clock.clockOffsetMs,
    tripState,
    sheetRevision,
    queueReport,
    pendingDiscardInstructions,
    results: {
      events: eventResults,
      points: pointResults,
      closeSignals: closeSignalResults,
      discardAcks: discardAckResults,
    },
  };
}
