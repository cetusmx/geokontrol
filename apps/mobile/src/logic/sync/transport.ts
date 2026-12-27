import type { MobileApiClient } from '../../api/client';
import type { LocalQueueDb } from '../../storage/localDb';
import { buildQueueSnapshot } from '../session';

export const SYNC_BACKOFF_SEQUENCE_MS = [15_000, 30_000, 60_000, 300_000] as const;

/**
 * Espera del reintento automático tras fallos transitorios consecutivos:
 * 15 s, 30 s, 60 s y después cada 5 min como máximo. Un reintento manual
 * reinicia el conteo.
 */
export function nextSyncBackoffDelayMs(consecutiveTransientFailures: number): number {
  const normalized = Number.isFinite(consecutiveTransientFailures)
    ? Math.max(0, Math.floor(consecutiveTransientFailures))
    : 0;
  if (normalized <= 1) return SYNC_BACKOFF_SEQUENCE_MS[0];
  if (normalized === 2) return SYNC_BACKOFF_SEQUENCE_MS[1];
  if (normalized === 3) return SYNC_BACKOFF_SEQUENCE_MS[2];
  return SYNC_BACKOFF_SEQUENCE_MS[3];
}

export async function reportQueueStatusSafely(
  api: MobileApiClient,
  token: string,
  db: LocalQueueDb,
): Promise<void> {
  if (typeof api.reportQueueStatus !== 'function') return;
  try {
    const counts = await db.getQueueCounts();
    const report = await db.buildQueueItemReports();
    const response = await api.reportQueueStatus(
      token,
      buildQueueSnapshot(counts, report.items),
    );
    const rejected = new Set(
      (response.queueReport?.rejected ?? []).map((entry) => entry.itemId.toLowerCase()),
    );
    await db.markQueueItemReplacementsReported(
      report.replacementsToMark.filter((id) => !rejected.has(id.toLowerCase())),
    );
  } catch {
    // El reporte es de cortesía; un fallo de red no revierte lo sincronizado.
  }
}
