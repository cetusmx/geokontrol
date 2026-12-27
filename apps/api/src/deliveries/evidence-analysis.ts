import type {
  DeliveryChannel,
  DeliveryEventForAnalysis,
} from '@geokontrol/core';
import type { DbClient } from '../db.js';
import { toIso } from '../shared/time.js';

interface AnalysisEventRow {
  delivery_event_id: string;
  order_id: string;
  trip_id: string;
  occurred_at: Date | string;
  received_at: Date | string;
  channel: DeliveryChannel;
  evidence: string;
  signature_id: string | null;
  photo_id: string | null;
}

export function mapAnalysisRow(row: AnalysisEventRow): DeliveryEventForAnalysis {
  const evidenceType = row.evidence === 'foto_documento' ? 'foto_documento' : 'firma';
  const evidenceReference =
    evidenceType === 'firma'
      ? `firma:${row.signature_id ?? ''}`
      : `foto:${row.photo_id ?? ''}`;
  return {
    orderId: row.order_id,
    eventId: row.delivery_event_id,
    occurredAt: toIso(row.occurred_at),
    channel: row.channel,
    evidenceType,
    evidenceReference,
    receivedAt: toIso(row.received_at),
  };
}

export async function loadDeliveryEventForAnalysis(
  db: DbClient,
  orderId: string,
): Promise<DeliveryEventForAnalysis | null> {
  const result = await db.query<AnalysisEventRow>(
    `SELECT delivery_event_id, order_id, trip_id, occurred_at, received_at,
            channel, evidence, signature_id, photo_id
       FROM delivery_event_analysis_v
      WHERE order_id = $1`,
    [orderId],
  );
  const row = result.rows[0];
  return row ? mapAnalysisRow(row) : null;
}

export async function loadDeliveryEventsForAnalysis(
  db: DbClient,
  orderIds: string[],
): Promise<Map<string, DeliveryEventForAnalysis>> {
  const map = new Map<string, DeliveryEventForAnalysis>();
  if (orderIds.length === 0) return map;
  const result = await db.query<AnalysisEventRow>(
    `SELECT delivery_event_id, order_id, trip_id, occurred_at, received_at,
            channel, evidence, signature_id, photo_id
       FROM delivery_event_analysis_v
      WHERE order_id = ANY($1::uuid[])`,
    [orderIds],
  );
  for (const row of result.rows) {
    map.set(row.order_id, mapAnalysisRow(row));
  }
  return map;
}
