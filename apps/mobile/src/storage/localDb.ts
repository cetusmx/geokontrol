import {
  QUEUE_BLOCK_THRESHOLD_PCT,
  QUEUE_STORAGE_BUDGET_BYTES,
  QUEUE_WARNING_THRESHOLD_PCT,
  type DeliveredDiscardInstruction,
  type MobileRouteSheet,
} from '@geokontrol/core';
import type { SqliteAdapter } from './sqliteAdapter';

export const LOCAL_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS queue_items (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('delivery_event','gps_point','close_signal')),
  trip_id TEXT NOT NULL,
  unit_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pendiente','error')),
  error_code TEXT,
  error_message TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  captured_at TEXT NOT NULL,
  last_attempt_at TEXT
);
CREATE INDEX IF NOT EXISTS queue_items_status_kind_idx
  ON queue_items (status, kind, captured_at);
CREATE INDEX IF NOT EXISTS queue_items_trip_idx
  ON queue_items (trip_id, unit_id);

CREATE TABLE IF NOT EXISTS local_signatures (
  id TEXT PRIMARY KEY,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS route_sheet_cache (
  key TEXT PRIMARY KEY CHECK (key = 'published'),
  trip_id TEXT NOT NULL,
  unit_id TEXT NOT NULL,
  revision TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  downloaded_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pending_discard_instructions (
  id TEXT PRIMARY KEY,
  quantity INTEGER NOT NULL CHECK (quantity >= 1),
  requested_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS local_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export type QueueItemKind = 'delivery_event' | 'gps_point' | 'close_signal';
export type QueueItemStatus = 'pendiente' | 'error';

export interface QueueItemRow {
  id: string;
  kind: QueueItemKind;
  tripId: string;
  unitId: string;
  payloadJson: string;
  status: QueueItemStatus;
  errorCode: string | null;
  errorMessage: string | null;
  attempts: number;
  capturedAt: string;
  lastAttemptAt: string | null;
}

export interface QueueCounts {
  total: number;
  pending: number;
  error: number;
  byType: {
    deliveries: number;
    points: number;
    closeSignals: number;
  };
  oldestAt: string | null;
}

export interface StorageUsage {
  usedBytes: number;
  budgetBytes: number;
  percentage: number;
  warning: boolean;
  blocked: boolean;
}

export interface RouteSheetCacheRow {
  tripId: string;
  unitId: string;
  revision: string;
  routeSheet: MobileRouteSheet;
  downloadedAt: string;
}

export interface DiscardApplyResult {
  instructionId: string;
  appliedCount: number;
  remainingCount: number;
}

export interface SaveQueueResult {
  saved: boolean;
  reason: 'ok' | 'storage_blocked' | 'sqlite_full';
  storage: StorageUsage;
}

function utf8Length(value: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(value).length;
  }
  return value.length;
}

function mapQueueRow(row: Record<string, unknown>): QueueItemRow {
  return {
    id: String(row.id),
    kind: row.kind as QueueItemKind,
    tripId: String(row.trip_id),
    unitId: String(row.unit_id),
    payloadJson: String(row.payload_json),
    status: row.status as QueueItemStatus,
    errorCode: row.error_code == null ? null : String(row.error_code),
    errorMessage: row.error_message == null ? null : String(row.error_message),
    attempts: Number(row.attempts ?? 0),
    capturedAt: String(row.captured_at),
    lastAttemptAt: row.last_attempt_at == null ? null : String(row.last_attempt_at),
  };
}

function isSqliteFullError(error: unknown): boolean {
  const err = error as { code?: string; message?: string; errcode?: number };
  if (err?.code === 'SQLITE_FULL') return true;
  if (err?.errcode === 13) return true;
  return typeof err?.message === 'string' && /SQLITE_FULL|database or disk is full/i.test(err.message);
}

export class LocalQueueDb {
  private readonly adapter: SqliteAdapter;
  private initialized = false;

  constructor(adapter: SqliteAdapter) {
    this.adapter = adapter;
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;
    await this.adapter.execAsync(LOCAL_SCHEMA_SQL);
    this.initialized = true;
  }

  private async ensureInitialized(): Promise<void> {
    if (!this.initialized) await this.initialize();
  }

  async getMeta(key: string): Promise<string | null> {
    await this.ensureInitialized();
    const row = await this.adapter.getFirstAsync<{ value: string }>(
      `SELECT value FROM local_meta WHERE key = ?`,
      [key],
    );
    return row?.value ?? null;
  }

  async setMeta(key: string, value: string): Promise<void> {
    await this.ensureInitialized();
    await this.adapter.runAsync(
      `INSERT INTO local_meta (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [key, value],
    );
  }

  async deleteMeta(key: string): Promise<void> {
    await this.ensureInitialized();
    await this.adapter.runAsync(`DELETE FROM local_meta WHERE key = ?`, [key]);
  }

  async saveQueueItem(
    input: {
      id: string;
      kind: QueueItemKind;
      tripId: string;
      unitId: string;
      payloadJson: string;
      capturedAt: string;
      status?: QueueItemStatus;
      errorCode?: string | null;
      errorMessage?: string | null;
      attempts?: number;
      lastAttemptAt?: string | null;
    },
  ): Promise<SaveQueueResult> {
    await this.ensureInitialized();
    const storageBefore = await this.getStorageUsage();
    const addedBytes = utf8Length(input.payloadJson);
    if (
      storageBefore.blocked ||
      storageBefore.usedBytes + addedBytes > storageBefore.budgetBytes
    ) {
      return {
        saved: false,
        reason: 'storage_blocked',
        storage: await this.getStorageUsage(),
      };
    }
    try {
      await this.adapter.runAsync(
        `INSERT INTO queue_items (
           id, kind, trip_id, unit_id, payload_json, status,
           error_code, error_message, attempts, captured_at, last_attempt_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          input.id,
          input.kind,
          input.tripId,
          input.unitId,
          input.payloadJson,
          input.status ?? 'pendiente',
          input.errorCode ?? null,
          input.errorMessage ?? null,
          input.attempts ?? 0,
          input.capturedAt,
          input.lastAttemptAt ?? null,
        ],
      );
      return { saved: true, reason: 'ok', storage: await this.getStorageUsage() };
    } catch (error) {
      if (isSqliteFullError(error)) {
        return {
          saved: false,
          reason: 'sqlite_full',
          storage: await this.getStorageUsage(),
        };
      }
      throw error;
    }
  }

  async saveLocalSignature(input: {
    id: string;
    payloadJson: string;
    createdAt: string;
  }): Promise<void> {
    await this.ensureInitialized();
    await this.adapter.runAsync(
      `INSERT INTO local_signatures (id, payload_json, created_at)
       VALUES (?, ?, ?)
       ON CONFLICT(id) DO NOTHING`,
      [input.id, input.payloadJson, input.createdAt],
    );
  }

  async listLocalSignatures(): Promise<
    Array<{ id: string; payloadJson: string; createdAt: string }>
  > {
    await this.ensureInitialized();
    const rows = await this.adapter.getAllAsync<{
      id: string;
      payload_json: string;
      created_at: string;
    }>(`SELECT id, payload_json, created_at FROM local_signatures ORDER BY created_at ASC, id ASC`);
    return rows.map((row) => ({
      id: row.id,
      payloadJson: row.payload_json,
      createdAt: row.created_at,
    }));
  }

  async getLocalSignature(
    id: string,
  ): Promise<{ id: string; payloadJson: string; createdAt: string } | null> {
    await this.ensureInitialized();
    const row = await this.adapter.getFirstAsync<{
      id: string;
      payload_json: string;
      created_at: string;
    }>(`SELECT id, payload_json, created_at FROM local_signatures WHERE id = ?`, [id]);
    if (!row) return null;
    return { id: row.id, payloadJson: row.payload_json, createdAt: row.created_at };
  }

  async getQueueItem(id: string): Promise<QueueItemRow | null> {
    await this.ensureInitialized();
    const row = await this.adapter.getFirstAsync(
      `SELECT id, kind, trip_id, unit_id, payload_json, status,
              error_code, error_message, attempts, captured_at, last_attempt_at
         FROM queue_items WHERE id = ?`,
      [id],
    );
    return row ? mapQueueRow(row) : null;
  }

  async recordQueueItemAttempt(id: string, attemptedAt: string): Promise<void> {
    await this.ensureInitialized();
    await this.adapter.runAsync(
      `UPDATE queue_items
          SET attempts = attempts + 1,
              last_attempt_at = ?
        WHERE id = ?`,
      [attemptedAt, id],
    );
  }

  async markQueueItemError(
    id: string,
    input: { code: string; message: string; attemptedAt: string },
  ): Promise<void> {
    await this.ensureInitialized();
    await this.adapter.runAsync(
      `UPDATE queue_items
          SET status = 'error',
              error_code = ?,
              error_message = ?,
              attempts = attempts + 1,
              last_attempt_at = ?
        WHERE id = ?`,
      [input.code, input.message, input.attemptedAt, id],
    );
  }

  async markQueueItemPending(id: string, attemptedAt: string | null = null): Promise<void> {
    await this.ensureInitialized();
    await this.adapter.runAsync(
      `UPDATE queue_items
          SET status = 'pendiente',
              error_code = NULL,
              error_message = NULL,
              last_attempt_at = COALESCE(?, last_attempt_at)
        WHERE id = ?`,
      [attemptedAt, id],
    );
  }

  async deleteQueueItem(id: string): Promise<void> {
    await this.ensureInitialized();
    await this.adapter.runAsync(`DELETE FROM queue_items WHERE id = ?`, [id]);
    await this.cleanupOrphanSignatures();
  }

  async removeUnusedLocalSignatures(): Promise<void> {
    await this.ensureInitialized();
    await this.cleanupOrphanSignatures();
  }

  async listQueueItems(): Promise<QueueItemRow[]> {
    await this.ensureInitialized();
    const rows = await this.adapter.getAllAsync(
      `SELECT id, kind, trip_id, unit_id, payload_json, status,
              error_code, error_message, attempts, captured_at, last_attempt_at
         FROM queue_items
        ORDER BY captured_at ASC, id ASC`,
    );
    return rows.map(mapQueueRow);
  }

  async getQueueCounts(): Promise<QueueCounts> {
    await this.ensureInitialized();
    const rows = await this.adapter.getAllAsync<{
      kind: QueueItemKind;
      status: QueueItemStatus;
      captured_at: string;
    }>(`SELECT kind, status, captured_at FROM queue_items`);
    const counts: QueueCounts = {
      total: rows.length,
      pending: 0,
      error: 0,
      byType: { deliveries: 0, points: 0, closeSignals: 0 },
      oldestAt: null,
    };
    for (const row of rows) {
      if (row.status === 'pendiente') counts.pending += 1;
      else counts.error += 1;
      if (row.kind === 'delivery_event') counts.byType.deliveries += 1;
      else if (row.kind === 'gps_point') counts.byType.points += 1;
      else counts.byType.closeSignals += 1;
      if (!counts.oldestAt || row.captured_at < counts.oldestAt) {
        counts.oldestAt = row.captured_at;
      }
    }
    return counts;
  }

  async getStorageUsage(): Promise<StorageUsage> {
    await this.ensureInitialized();
    const tables = [
      `queue_items`,
      `local_signatures`,
      `route_sheet_cache`,
      `pending_discard_instructions`,
    ] as const;
    let usedBytes = 0;
    for (const table of tables) {
      const rows = await this.adapter.getAllAsync<Record<string, unknown>>(
        table === 'pending_discard_instructions'
          ? `SELECT CAST(id AS TEXT) || CAST(quantity AS TEXT) || requested_at AS blob FROM pending_discard_instructions`
          : table === 'route_sheet_cache'
            ? `SELECT payload_json AS blob FROM route_sheet_cache`
            : table === 'local_signatures'
              ? `SELECT payload_json AS blob FROM local_signatures`
              : `SELECT payload_json AS blob FROM queue_items`,
      );
      for (const row of rows) {
        usedBytes += utf8Length(String(row.blob ?? ''));
      }
    }
    const overheadRow = await this.adapter.getFirstAsync<{ total: string | null }>(
      `SELECT CAST(COALESCE(sum(CAST(value AS INTEGER)), 0) AS TEXT) AS total
         FROM local_meta
        WHERE key LIKE 'storage_overhead_%'`,
    );
    usedBytes += Number(overheadRow?.total ?? 0);
    const percentage = Math.min(
      100,
      Math.floor((usedBytes / QUEUE_STORAGE_BUDGET_BYTES) * 100),
    );
    return {
      usedBytes,
      budgetBytes: QUEUE_STORAGE_BUDGET_BYTES,
      percentage,
      warning: percentage >= QUEUE_WARNING_THRESHOLD_PCT,
      blocked: percentage >= QUEUE_BLOCK_THRESHOLD_PCT,
    };
  }

  async saveRouteSheetCache(
    cache: RouteSheetCacheRow,
  ): Promise<void> {
    await this.ensureInitialized();
    await this.adapter.runAsync(
      `INSERT INTO route_sheet_cache (key, trip_id, unit_id, revision, payload_json, downloaded_at)
       VALUES ('published', ?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         trip_id = excluded.trip_id,
         unit_id = excluded.unit_id,
         revision = excluded.revision,
         payload_json = excluded.payload_json,
         downloaded_at = excluded.downloaded_at`,
      [
        cache.tripId,
        cache.unitId,
        cache.revision,
        JSON.stringify(cache.routeSheet),
        cache.downloadedAt,
      ],
    );
  }

  async getRouteSheetCache(): Promise<RouteSheetCacheRow | null> {
    await this.ensureInitialized();
    const row = await this.adapter.getFirstAsync<{
      trip_id: string;
      unit_id: string;
      revision: string;
      payload_json: string;
      downloaded_at: string;
    }>(
      `SELECT trip_id, unit_id, revision, payload_json, downloaded_at
         FROM route_sheet_cache WHERE key = 'published'`,
    );
    if (!row) return null;
    return {
      tripId: row.trip_id,
      unitId: row.unit_id,
      revision: row.revision,
      routeSheet: JSON.parse(row.payload_json) as MobileRouteSheet,
      downloadedAt: row.downloaded_at,
    };
  }

  async savePendingDiscardInstructions(
    instructions: DeliveredDiscardInstruction[],
  ): Promise<void> {
    await this.ensureInitialized();
    for (const instruction of instructions) {
      await this.adapter.runAsync(
        `INSERT INTO pending_discard_instructions (id, quantity, requested_at)
         VALUES (?, ?, ?)
         ON CONFLICT(id) DO NOTHING`,
        [instruction.id, instruction.quantity, instruction.requestedAt],
      );
    }
  }

  async listPendingDiscardInstructions(): Promise<DeliveredDiscardInstruction[]> {
    await this.ensureInitialized();
    const rows = await this.adapter.getAllAsync<{
      id: string;
      quantity: number;
      requested_at: string;
    }>(
      `SELECT id, quantity, requested_at
         FROM pending_discard_instructions
        ORDER BY requested_at ASC, id ASC`,
    );
    return rows.map((row) => ({
      id: row.id,
      quantity: Number(row.quantity),
      requestedAt: row.requested_at,
    }));
  }

  private async cleanupOrphanSignatures(): Promise<void> {
    const signatures = await this.adapter.getAllAsync<{ id: string }>(
      `SELECT id FROM local_signatures`,
    );
    if (signatures.length === 0) return;
    const items = await this.adapter.getAllAsync<{ payload_json: string }>(
      `SELECT payload_json FROM queue_items`,
    );
    for (const signature of signatures) {
      const referenced = items.some((item) => item.payload_json.includes(signature.id));
      if (!referenced) {
        await this.adapter.runAsync(`DELETE FROM local_signatures WHERE id = ?`, [
          signature.id,
        ]);
      }
    }
  }

  async getPendingDiscardAcks(): Promise<
    Array<{
      instructionId: string;
      appliedCount: number;
      remainingCount: number;
      appliedAt: string | null;
    }>
  > {
    await this.ensureInitialized();
    const raw = await this.getMeta('pending_discard_acks');
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as Array<Record<string, unknown>>;
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter(
          (entry) =>
            typeof entry.instructionId === 'string' &&
            Number.isInteger(Number(entry.appliedCount)) &&
            Number.isInteger(Number(entry.remainingCount)),
        )
        .map((entry) => ({
          instructionId: String(entry.instructionId),
          appliedCount: Number(entry.appliedCount),
          remainingCount: Number(entry.remainingCount),
          appliedAt: typeof entry.appliedAt === 'string' ? entry.appliedAt : null,
        }));
    } catch {
      return [];
    }
  }

  async removePendingDiscardAcks(instructionIds: string[]): Promise<void> {
    if (instructionIds.length === 0) return;
    await this.ensureInitialized();
    const remove = new Set(instructionIds);
    const pending = await this.getPendingDiscardAcks();
    const remaining = pending.filter((entry) => !remove.has(entry.instructionId));
    if (remaining.length === 0) {
      await this.deleteMeta('pending_discard_acks');
    } else {
      await this.setMeta('pending_discard_acks', JSON.stringify(remaining));
    }
  }

  /**
   * Aplica instrucciones entregadas en el canje en orden `requested_at ASC, id ASC`:
   * por cada una elimina hasta `quantity` elementos restantes ordenados por
   * `captured_at ASC, id ASC`. Nunca elimina más de lo instruido ni fuera de
   * la instrucción; reporta `appliedCount` y `remainingCount` reales.
   */
  async applyDiscardInstructions(
    instructions: DeliveredDiscardInstruction[],
    now: Date = new Date(),
  ): Promise<DiscardApplyResult[]> {
    await this.ensureInitialized();
    const appliedRaw = await this.getMeta('applied_discard_ids');
    const appliedIds = new Set<string>(
      appliedRaw ? (JSON.parse(appliedRaw) as string[]) : [],
    );
    const fresh = instructions.filter((instruction) => !appliedIds.has(instruction.id));
    if (fresh.length > 0) {
      await this.savePendingDiscardInstructions(fresh);
    }
    const pending = (await this.listPendingDiscardInstructions()).filter(
      (instruction) => !appliedIds.has(instruction.id),
    );
    if (pending.length === 0) return [];

    const results: DiscardApplyResult[] = [];
    await this.adapter.execAsync('BEGIN IMMEDIATE');
    try {
      for (const instruction of pending) {
        const rows = await this.adapter.getAllAsync<{ id: string }>(
          `SELECT id
             FROM queue_items
            ORDER BY captured_at ASC, id ASC
            LIMIT ?`,
          [Math.max(0, Math.floor(instruction.quantity))],
        );
        for (const row of rows) {
          await this.adapter.runAsync(`DELETE FROM queue_items WHERE id = ?`, [row.id]);
        }
        await this.adapter.runAsync(
          `DELETE FROM pending_discard_instructions WHERE id = ?`,
          [instruction.id],
        );
        await this.cleanupOrphanSignatures();
        const remaining = await this.adapter.getFirstAsync<{ total: string }>(
          `SELECT CAST(count(*) AS TEXT) AS total FROM queue_items`,
        );
        appliedIds.add(instruction.id);
        results.push({
          instructionId: instruction.id,
          appliedCount: rows.length,
          remainingCount: Number(remaining?.total ?? 0),
        });
      }
      const existingRaw = await this.getMeta('pending_discard_acks');
      const existing = existingRaw
        ? (JSON.parse(existingRaw) as Array<Record<string, unknown>>)
        : [];
      const knownAckIds = new Set(
        existing.map((entry) => String(entry.instructionId ?? '')),
      );
      const appliedAt = now.toISOString();
      const newAcks = results
        .filter((result) => !knownAckIds.has(result.instructionId))
        .map((result) => ({
          instructionId: result.instructionId,
          appliedCount: result.appliedCount,
          remainingCount: result.remainingCount,
          appliedAt,
        }));
      await this.setMeta(
        'pending_discard_acks',
        JSON.stringify([...existing, ...newAcks]),
      );
      await this.setMeta('applied_discard_ids', JSON.stringify([...appliedIds]));
      await this.adapter.execAsync('COMMIT');
      return results;
    } catch (error) {
      await this.adapter.execAsync('ROLLBACK').catch(() => undefined);
      throw error;
    }
  }
}
