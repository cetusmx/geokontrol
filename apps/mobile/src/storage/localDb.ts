import {
  isPermanentQueueErrorCode,
  QUEUE_BLOCK_THRESHOLD_PCT,
  QUEUE_REPORT_MAX_ITEMS,
  QUEUE_STORAGE_BUDGET_BYTES,
  QUEUE_WARNING_THRESHOLD_PCT,
  QueueItemReportSchema,
  type DeliveredDiscardInstruction,
  type DiscardInstructionScope,
  type MobileRouteSheet,
  type QueueItemReport,
} from '@geokontrol/core';
import type { SqliteAdapter } from './sqliteAdapter';

export const LOCAL_SCHEMA_VERSION = 5;

const LOCAL_MIGRATION_V4_SQL = `
CREATE TABLE IF NOT EXISTS synced_delivery_events (
  event_id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  trip_id TEXT NOT NULL,
  signature_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  signature_payload_json TEXT,
  signature_captured_at TEXT,
  synced_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS synced_delivery_events_order_idx
  ON synced_delivery_events (order_id, synced_at);
`;

const LOCAL_MIGRATION_V5_SQL = `
CREATE TABLE IF NOT EXISTS gps_fix_buffer (
  id TEXT PRIMARY KEY,
  fix_key TEXT NOT NULL UNIQUE,
  trip_id TEXT,
  unit_id TEXT,
  captured_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  flushed_at TEXT
);
CREATE INDEX IF NOT EXISTS gps_fix_buffer_captured_idx
  ON gps_fix_buffer (flushed_at, captured_at ASC, id ASC);
`;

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
  scope TEXT NOT NULL DEFAULT 'cantidad' CHECK (scope IN ('cantidad','elemento')),
  quantity INTEGER NOT NULL CHECK (quantity >= 1),
  item_id TEXT,
  item_kind TEXT CHECK (item_kind IN ('delivery_event','gps_point','close_signal')),
  item_error_code TEXT,
  reason TEXT,
  requested_by_id TEXT,
  requested_by_name TEXT,
  requested_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS discard_audit (
  instruction_id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  item_id TEXT,
  item_kind TEXT,
  trip_id TEXT,
  order_id TEXT,
  reason TEXT,
  requested_by_id TEXT,
  requested_by_name TEXT,
  requested_at TEXT NOT NULL,
  applied_at TEXT NOT NULL,
  applied_count INTEGER NOT NULL,
  remaining_count INTEGER NOT NULL,
  replacement_item_id TEXT,
  replacement_kind TEXT,
  replacement_at TEXT
);

CREATE TABLE IF NOT EXISTS local_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export type QueueItemKind = 'delivery_event' | 'gps_point' | 'close_signal';
export type QueueItemStatus = 'pendiente' | 'error';

export interface DiscardInstructionInput {
  id: string;
  scope?: DiscardInstructionScope;
  quantity: number;
  itemId?: string | null;
  itemKind?: QueueItemKind | null;
  itemErrorCode?: string | null;
  reason?: string | null;
  requestedBy?: { id: string; fullName: string };
  requestedAt: string;
}

export interface DiscardAuditRow {
  instructionId: string;
  scope: DiscardInstructionScope;
  itemId: string | null;
  itemKind: QueueItemKind | null;
  tripId: string | null;
  orderId: string | null;
  reason: string | null;
  requestedById: string | null;
  requestedByName: string | null;
  requestedAt: string;
  appliedAt: string;
  appliedCount: number;
  remainingCount: number;
  replacementItemId: string | null;
  replacementKind: QueueItemKind | null;
  replacementAt: string | null;
}

export interface PendingDiscardAckEntry {
  instructionId?: unknown;
  itemId?: unknown;
  itemKind?: unknown;
  appliedCount?: unknown;
  remainingCount?: unknown;
  appliedAt?: unknown;
  [key: string]: unknown;
}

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

export interface SyncedDeliveryEventRow {
  eventId: string;
  orderId: string;
  tripId: string;
  signatureId: string;
  payloadJson: string;
  signaturePayloadJson: string | null;
  signatureCapturedAt: string | null;
  syncedAt: string;
}

export interface BufferedGpsFixRow {
  id: string;
  fixKey: string;
  tripId: string | null;
  unitId: string | null;
  capturedAt: string;
  receivedAt: string;
  payloadJson: string;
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
  warning?: string;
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
    const columns = await this.adapter.getAllAsync<{ name: string }>(
      `PRAGMA table_info(pending_discard_instructions)`,
    );
    const present = new Set(columns.map((column) => column.name));
    const additions: Array<[string, string]> = [
      ['scope', "TEXT NOT NULL DEFAULT 'cantidad'"],
      ['item_id', 'TEXT'],
      ['item_kind', 'TEXT'],
      ['item_error_code', 'TEXT'],
      ['reason', 'TEXT'],
      ['requested_by_id', 'TEXT'],
      ['requested_by_name', 'TEXT'],
    ];
    for (const [name, definition] of additions) {
      if (!present.has(name)) {
        await this.adapter.execAsync(
          `ALTER TABLE pending_discard_instructions ADD COLUMN ${name} ${definition}`,
        );
      }
    }
    const auditColumns = await this.adapter.getAllAsync<{ name: string }>(
      `PRAGMA table_info(discard_audit)`,
    );
    const auditPresent = new Set(auditColumns.map((column) => column.name));
    for (const [name, definition] of [
      ['trip_id', 'TEXT'],
      ['order_id', 'TEXT'],
    ] as Array<[string, string]>) {
      if (!auditPresent.has(name)) {
        await this.adapter.execAsync(`ALTER TABLE discard_audit ADD COLUMN ${name} ${definition}`);
      }
    }
    const versionRow = await this.adapter.getFirstAsync<{ user_version: number }>(
      `PRAGMA user_version`,
    );
    const currentVersion = Number(versionRow?.user_version ?? 0);
    // DDL idempotente: garantiza las tablas aunque la versión ya sea la actual
    // pero falte alguna por una restauración/interrupción previa.
    await this.adapter.execAsync(LOCAL_MIGRATION_V4_SQL);
    await this.adapter.execAsync(LOCAL_MIGRATION_V5_SQL);
    if (currentVersion < LOCAL_SCHEMA_VERSION) {
      await this.adapter.execAsync(`PRAGMA user_version = ${LOCAL_SCHEMA_VERSION}`);
    }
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

  /**
   * Guarda un fix GPS crudo en el buffer durable de la tarea headless.
   * Deduplica por `fixKey` (mismo fix entregado dos veces por TaskManager) y no
   * aplica el umbral de bloqueo de la cola interactiva: el fix ya fue recibido
   * y no se descarta en silencio. Ante `SQLITE_FULL` devuelve `saved=false`.
   */
  async saveBufferedGpsFix(input: {
    id: string;
    fixKey: string;
    tripId?: string | null;
    unitId?: string | null;
    capturedAt: string;
    receivedAt: string;
    payloadJson: string;
  }): Promise<{ saved: boolean; duplicate: boolean }> {
    await this.ensureInitialized();
    try {
      const receivedMs = new Date(input.receivedAt).getTime();
      if (Number.isFinite(receivedMs)) {
        // Conserva una ventana de claves ya vaciadas para deduplicar
        // reentregas tardías de TaskManager sin crecer sin límite.
        const cutoff = new Date(receivedMs - 7 * 24 * 60 * 60 * 1000).toISOString();
        await this.adapter.runAsync(
          `DELETE FROM gps_fix_buffer
            WHERE flushed_at IS NOT NULL AND flushed_at < ?`,
          [cutoff],
        );
      }
      const result = await this.adapter.runAsync(
        `INSERT OR IGNORE INTO gps_fix_buffer (
           id, fix_key, trip_id, unit_id, captured_at, received_at, payload_json, flushed_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
        [
          input.id,
          input.fixKey,
          input.tripId ?? null,
          input.unitId ?? null,
          input.capturedAt,
          input.receivedAt,
          input.payloadJson,
        ],
      );
      const changes = Number(result.changes ?? 0);
      return { saved: changes > 0, duplicate: changes === 0 };
    } catch (error) {
      if (isSqliteFullError(error)) {
        return { saved: false, duplicate: false };
      }
      throw error;
    }
  }

  async listBufferedGpsFixes(): Promise<BufferedGpsFixRow[]> {
    await this.ensureInitialized();
    const rows = await this.adapter.getAllAsync<{
      id: string;
      fix_key: string;
      trip_id: string | null;
      unit_id: string | null;
      captured_at: string;
      received_at: string;
      payload_json: string;
    }>(
      `SELECT id, fix_key, trip_id, unit_id, captured_at, received_at, payload_json
         FROM gps_fix_buffer
        WHERE flushed_at IS NULL
        ORDER BY captured_at ASC, id ASC`,
    );
    return rows.map((row) => ({
      id: row.id,
      fixKey: row.fix_key,
      tripId: row.trip_id,
      unitId: row.unit_id,
      capturedAt: row.captured_at,
      receivedAt: row.received_at,
      payloadJson: row.payload_json,
    }));
  }

  /**
   * Mueve una fila del buffer headless a `queue_items` en una transacción.
   * Si el id ya existe en cola (por un vaciado previo interrumpido) solo retira
   * la fila del buffer; ante `SQLITE_FULL` conserva ambas para el siguiente
   * arranque. No rebasa el umbral de bloqueo interactivo porque el fix ya está
   * persistido y no se debe perder.
   */
  async restoreBufferedGpsFixToQueue(input: {
    bufferId: string;
    itemId: string;
    tripId: string;
    unitId: string;
    payloadJson: string;
    capturedAt: string;
    flushedAt: string;
  }): Promise<'restored' | 'duplicate' | 'full'> {
    await this.ensureInitialized();
    await this.adapter.execAsync('BEGIN IMMEDIATE');
    try {
      const existing = await this.adapter.getFirstAsync<{ id: string }>(
        `SELECT id FROM queue_items WHERE id = ?`,
        [input.itemId],
      );
      if (!existing) {
        try {
          await this.adapter.runAsync(
            `INSERT INTO queue_items (
               id, kind, trip_id, unit_id, payload_json, status,
               error_code, error_message, attempts, captured_at, last_attempt_at
             ) VALUES (?, 'gps_point', ?, ?, ?, 'pendiente', NULL, NULL, 0, ?, NULL)`,
            [
              input.itemId,
              input.tripId,
              input.unitId,
              input.payloadJson,
              input.capturedAt,
            ],
          );
        } catch (error) {
          if (isSqliteFullError(error)) {
            await this.adapter.execAsync('ROLLBACK').catch(() => undefined);
            return 'full';
          }
          throw error;
        }
      }
      await this.adapter.runAsync(
        `UPDATE gps_fix_buffer SET flushed_at = ? WHERE id = ? AND flushed_at IS NULL`,
        [input.flushedAt, input.bufferId],
      );
      await this.adapter.execAsync('COMMIT');
      return existing ? 'duplicate' : 'restored';
    } catch (error) {
      await this.adapter.execAsync('ROLLBACK').catch(() => undefined);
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

  async saveSyncedDeliveryEvent(input: {
    eventId: string;
    orderId: string;
    tripId: string;
    signatureId: string;
    payloadJson: string;
    signaturePayloadJson?: string | null;
    signatureCapturedAt?: string | null;
    syncedAt: string;
  }): Promise<void> {
    await this.ensureInitialized();
    await this.adapter.runAsync(
      `INSERT INTO synced_delivery_events (
         event_id, order_id, trip_id, signature_id, payload_json,
         signature_payload_json, signature_captured_at, synced_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(event_id) DO UPDATE SET
         order_id = excluded.order_id,
         trip_id = excluded.trip_id,
         signature_id = excluded.signature_id,
         payload_json = excluded.payload_json,
         signature_payload_json = excluded.signature_payload_json,
         signature_captured_at = excluded.signature_captured_at,
         synced_at = excluded.synced_at`,
      [
        input.eventId,
        input.orderId,
        input.tripId,
        input.signatureId,
        input.payloadJson,
        input.signaturePayloadJson ?? null,
        input.signatureCapturedAt ?? null,
        input.syncedAt,
      ],
    );
  }

  async listSyncedDeliveryEvents(tripId?: string | null): Promise<SyncedDeliveryEventRow[]> {
    await this.ensureInitialized();
    const rows = await this.adapter.getAllAsync<{
      event_id: string;
      order_id: string;
      trip_id: string;
      signature_id: string;
      payload_json: string;
      signature_payload_json: string | null;
      signature_captured_at: string | null;
      synced_at: string;
    }>(
      `SELECT event_id, order_id, trip_id, signature_id, payload_json,
              signature_payload_json, signature_captured_at, synced_at
         FROM synced_delivery_events
        ${tripId ? 'WHERE trip_id = ?' : ''}
        ORDER BY synced_at DESC, event_id DESC`,
      tripId ? [tripId] : [],
    );
    return rows.map((row) => ({
      eventId: row.event_id,
      orderId: row.order_id,
      tripId: row.trip_id,
      signatureId: row.signature_id,
      payloadJson: row.payload_json,
      signaturePayloadJson: row.signature_payload_json,
      signatureCapturedAt: row.signature_captured_at,
      syncedAt: row.synced_at,
    }));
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
      `discard_audit`,
    ] as const;
    let usedBytes = 0;
    for (const table of tables) {
      const rows = await this.adapter.getAllAsync<Record<string, unknown>>(
        table === 'pending_discard_instructions'
          ? `SELECT id || scope || CAST(quantity AS TEXT) || COALESCE(item_id,'') ||
                    COALESCE(item_kind,'') || COALESCE(item_error_code,'') ||
                    COALESCE(reason,'') || COALESCE(requested_by_id,'') ||
                    COALESCE(requested_by_name,'') || requested_at AS blob
               FROM pending_discard_instructions`
          : table === 'discard_audit'
            ? `SELECT instruction_id || scope || COALESCE(item_id,'') ||
                      COALESCE(item_kind,'') || COALESCE(trip_id,'') || COALESCE(order_id,'') ||
                      COALESCE(reason,'') || COALESCE(requested_by_id,'') ||
                      COALESCE(requested_by_name,'') || requested_at || applied_at ||
                      COALESCE(replacement_item_id,'') || COALESCE(replacement_kind,'') ||
                      COALESCE(replacement_at,'') AS blob
                 FROM discard_audit`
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
    const bufferedRows = await this.adapter.getAllAsync<{ blob: string | null }>(
      `SELECT payload_json AS blob FROM gps_fix_buffer WHERE flushed_at IS NULL`,
    );
    for (const row of bufferedRows) {
      usedBytes += utf8Length(String(row.blob ?? ''));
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
    // La proyección local solo conserva el historial del viaje publicado vigente.
    await this.adapter.runAsync(
      `DELETE FROM synced_delivery_events WHERE trip_id <> ?`,
      [cache.tripId],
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
    instructions: DiscardInstructionInput[],
  ): Promise<void> {
    await this.ensureInitialized();
    for (const instruction of instructions) {
      const scope = instruction.scope ?? 'cantidad';
      const itemId = scope === 'elemento' ? (instruction.itemId ?? null) : null;
      const itemKind = scope === 'elemento' ? (instruction.itemKind ?? null) : null;
      const itemErrorCode =
        scope === 'elemento' ? (instruction.itemErrorCode ?? null) : null;
      const reason = scope === 'elemento' ? (instruction.reason ?? null) : null;
      await this.adapter.runAsync(
        `INSERT INTO pending_discard_instructions (
           id, scope, quantity, item_id, item_kind, item_error_code, reason,
           requested_by_id, requested_by_name, requested_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO NOTHING`,
        [
          instruction.id,
          scope,
          instruction.quantity,
          itemId,
          itemKind,
          itemErrorCode,
          reason,
          instruction.requestedBy?.id ?? null,
          instruction.requestedBy?.fullName ?? null,
          instruction.requestedAt,
        ],
      );
    }
  }

  private async loadPendingDiscardRows(): Promise<
    Array<{
      id: string;
      scope: DiscardInstructionScope;
      quantity: number;
      item_id: string | null;
      item_kind: QueueItemKind | null;
      item_error_code: string | null;
      reason: string | null;
      requested_by_id: string | null;
      requested_by_name: string | null;
      requested_at: string;
    }>
  > {
    await this.ensureInitialized();
    const rows = await this.adapter.getAllAsync<{
      id: string;
      scope: string;
      quantity: number;
      item_id: string | null;
      item_kind: string | null;
      item_error_code: string | null;
      reason: string | null;
      requested_by_id: string | null;
      requested_by_name: string | null;
      requested_at: string;
    }>(
      `SELECT id, scope, quantity, item_id, item_kind, item_error_code, reason,
              requested_by_id, requested_by_name, requested_at
         FROM pending_discard_instructions
        ORDER BY requested_at ASC, id ASC`,
    );
    return rows.map((row) => ({
      id: row.id,
      scope: row.scope === 'elemento' ? 'elemento' : 'cantidad',
      quantity: Number(row.quantity),
      item_id: row.item_id,
      item_kind: row.item_kind as QueueItemKind | null,
      item_error_code: row.item_error_code,
      reason: row.reason,
      requested_by_id: row.requested_by_id,
      requested_by_name: row.requested_by_name,
      requested_at: row.requested_at,
    }));
  }

  async listPendingDiscardInstructions(): Promise<DeliveredDiscardInstruction[]> {
    const rows = await this.loadPendingDiscardRows();
    return rows.map((row) => ({
      id: row.id,
      scope: row.scope,
      quantity: row.quantity,
      itemId: row.item_id,
      itemKind: row.item_kind,
      itemErrorCode: row.item_error_code,
      reason: row.reason,
      requestedBy: {
        id: row.requested_by_id ?? '',
        fullName: row.requested_by_name ?? 'Supervisor',
      },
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

  async getPendingDiscardAckEntries(): Promise<unknown[]> {
    await this.ensureInitialized();
    const raw = await this.getMeta('pending_discard_acks');
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) return parsed;
      return [{ malformedRaw: raw }];
    } catch {
      // Un valor no parseable no se descarta en silencio: se conserva como
      // entrada malformada para mostrar aviso y no sobrescribir la evidencia.
      return [{ malformedRaw: raw }];
    }
  }

  async getPendingDiscardAcks(): Promise<
    Array<{
      instructionId: string;
      itemId?: string;
      itemKind?: QueueItemKind;
      appliedCount: number;
      remainingCount: number;
      appliedAt: string | null;
    }>
  > {
    const parsed = (await this.getPendingDiscardAckEntries()) as PendingDiscardAckEntry[];
    return parsed
      .filter(
        (entry) =>
          entry &&
          typeof entry === 'object' &&
          !Array.isArray(entry) &&
          typeof entry.instructionId === 'string' &&
          Number.isInteger(Number(entry.appliedCount)) &&
          Number.isInteger(Number(entry.remainingCount)),
      )
      .map((entry) => {
        const mapped: {
          instructionId: string;
          itemId?: string;
          itemKind?: QueueItemKind;
          appliedCount: number;
          remainingCount: number;
          appliedAt: string | null;
        } = {
          instructionId: String(entry.instructionId),
          appliedCount: Number(entry.appliedCount),
          remainingCount: Number(entry.remainingCount),
          appliedAt: typeof entry.appliedAt === 'string' ? entry.appliedAt : null,
        };
        if (typeof entry.itemId === 'string') mapped.itemId = entry.itemId;
        if (typeof entry.itemKind === 'string') {
          mapped.itemKind = entry.itemKind as QueueItemKind;
        }
        return mapped;
      });
  }

  async removePendingDiscardAcks(instructionIds: string[]): Promise<void> {
    if (instructionIds.length === 0) return;
    await this.ensureInitialized();
    const remove = new Set(instructionIds);
    const entries = (await this.getPendingDiscardAckEntries()) as PendingDiscardAckEntry[];
    const remaining = entries.filter((entry) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return true;
      return !(typeof entry.instructionId === 'string' && remove.has(entry.instructionId));
    });
    if (remaining.length === 0) {
      await this.deleteMeta('pending_discard_acks');
    } else {
      await this.setMeta('pending_discard_acks', JSON.stringify(remaining));
    }
  }

  /**
   * Aplica instrucciones entregadas en orden `requested_at ASC, id ASC`:
   * `cantidad` elimina hasta `quantity` de los más antiguos; `elemento` solo
   * elimina el `queue_items` con `id` y `kind` exactos y deja `appliedCount=0`
   * con aviso si ya no existe o no coincide. Nunca descarta otro elemento.
   */
  async applyDiscardInstructions(
    instructions: DiscardInstructionInput[],
    now: Date = new Date(),
  ): Promise<DiscardApplyResult[]> {
    await this.ensureInitialized();
    const initialAppliedRaw = await this.getMeta('applied_discard_ids');
    const initialAppliedIds = new Set<string>(
      initialAppliedRaw ? (JSON.parse(initialAppliedRaw) as string[]) : [],
    );
    const initialAudited = await this.adapter.getAllAsync<{ instruction_id: string }>(
      `SELECT instruction_id FROM discard_audit`,
    );
    for (const row of initialAudited) initialAppliedIds.add(row.instruction_id);
    const fresh = instructions.filter((instruction) => !initialAppliedIds.has(instruction.id));
    if (fresh.length > 0) {
      await this.savePendingDiscardInstructions(fresh);
    }

    const results: DiscardApplyResult[] = [];
    const newAcks: Array<Record<string, unknown>> = [];
    await this.adapter.execAsync('BEGIN IMMEDIATE');
    try {
      const appliedRaw = await this.getMeta('applied_discard_ids');
      const appliedIds = new Set<string>(
        appliedRaw ? (JSON.parse(appliedRaw) as string[]) : [],
      );
      const audited = await this.adapter.getAllAsync<{ instruction_id: string }>(
        `SELECT instruction_id FROM discard_audit`,
      );
      for (const row of audited) appliedIds.add(row.instruction_id);
      const pending = (await this.loadPendingDiscardRows()).filter(
        (instruction) => !appliedIds.has(instruction.id),
      );
      if (pending.length === 0) {
        await this.adapter.execAsync('COMMIT');
        return [];
      }
      const appliedAt = now.toISOString();
      for (const instruction of pending) {
        let appliedCount = 0;
        let warning: string | undefined;
        let targetTripId: string | null = null;
        let targetOrderId: string | null = null;
        if (instruction.scope === 'elemento') {
          const target =
            instruction.item_id && instruction.item_kind
              ? await this.adapter.getFirstAsync<{
                  id: string;
                  trip_id: string | null;
                  payload_json: string | null;
                }>(
                  `SELECT id, trip_id, payload_json
                     FROM queue_items WHERE id = ? AND kind = ?`,
                  [instruction.item_id, instruction.item_kind],
                )
              : null;
          if (target) {
            targetTripId = target.trip_id;
            if (instruction.item_kind === 'delivery_event' && target.payload_json) {
              try {
                const payload = JSON.parse(target.payload_json) as Record<string, unknown>;
                if (typeof payload.orderId === 'string') targetOrderId = payload.orderId;
              } catch {
                targetOrderId = null;
              }
            }
            await this.adapter.runAsync(
              `DELETE FROM queue_items WHERE id = ? AND kind = ?`,
              [instruction.item_id, instruction.item_kind],
            );
            appliedCount = 1;
          } else {
            appliedCount = 0;
            warning =
              'La instrucción por elemento no encontró el elemento con el id y tipo indicados; no se descartó otro elemento.';
          }
        } else {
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
          appliedCount = rows.length;
        }
        await this.adapter.runAsync(
          `DELETE FROM pending_discard_instructions WHERE id = ?`,
          [instruction.id],
        );
        await this.cleanupOrphanSignatures();
        const remaining = await this.adapter.getFirstAsync<{ total: string }>(
          `SELECT CAST(count(*) AS TEXT) AS total FROM queue_items`,
        );
        const remainingCount = Number(remaining?.total ?? 0);
        await this.adapter.runAsync(
          `INSERT INTO discard_audit (
             instruction_id, scope, item_id, item_kind, trip_id, order_id, reason,
             requested_by_id, requested_by_name, requested_at,
             applied_at, applied_count, remaining_count
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(instruction_id) DO NOTHING`,
          [
            instruction.id,
            instruction.scope,
            instruction.item_id,
            instruction.item_kind,
            targetTripId,
            targetOrderId,
            instruction.reason,
            instruction.requested_by_id,
            instruction.requested_by_name,
            instruction.requested_at,
            appliedAt,
            appliedCount,
            remainingCount,
          ],
        );
        appliedIds.add(instruction.id);
        const result: DiscardApplyResult = {
          instructionId: instruction.id,
          appliedCount,
          remainingCount,
        };
        if (warning) result.warning = warning;
        results.push(result);
        const ack: Record<string, unknown> = {
          instructionId: instruction.id,
          appliedCount,
          remainingCount,
          appliedAt,
        };
        if (instruction.scope === 'elemento') {
          ack.itemId = instruction.item_id;
          ack.itemKind = instruction.item_kind;
        }
        newAcks.push(ack);
      }
      const existing = (await this.getPendingDiscardAckEntries()) as Array<
        Record<string, unknown>
      >;
      const knownAckIds = new Set(
        existing.map((entry) =>
          entry && typeof entry === 'object' ? String(entry.instructionId ?? '') : '',
        ),
      );
      const merged = [
        ...existing,
        ...newAcks.filter((ack) => !knownAckIds.has(String(ack.instructionId))),
      ];
      await this.setMeta('pending_discard_acks', JSON.stringify(merged));
      await this.setMeta('applied_discard_ids', JSON.stringify([...appliedIds]));
      await this.adapter.execAsync('COMMIT');
      return results;
    } catch (error) {
      await this.adapter.execAsync('ROLLBACK').catch(() => undefined);
      throw error;
    }
  }

  async listDiscardAudit(): Promise<DiscardAuditRow[]> {
    await this.ensureInitialized();
    const rows = await this.adapter.getAllAsync<{
      instruction_id: string;
      scope: string;
      item_id: string | null;
      item_kind: string | null;
      trip_id: string | null;
      order_id: string | null;
      reason: string | null;
      requested_by_id: string | null;
      requested_by_name: string | null;
      requested_at: string;
      applied_at: string;
      applied_count: number;
      remaining_count: number;
      replacement_item_id: string | null;
      replacement_kind: string | null;
      replacement_at: string | null;
    }>(
      `SELECT instruction_id, scope, item_id, item_kind, trip_id, order_id, reason,
              requested_by_id, requested_by_name, requested_at,
              applied_at, applied_count, remaining_count,
              replacement_item_id, replacement_kind, replacement_at
         FROM discard_audit
        ORDER BY applied_at DESC, instruction_id ASC`,
    );
    return rows.map((row) => ({
      instructionId: row.instruction_id,
      scope: row.scope === 'elemento' ? 'elemento' : 'cantidad',
      itemId: row.item_id,
      itemKind: row.item_kind as QueueItemKind | null,
      tripId: row.trip_id,
      orderId: row.order_id,
      reason: row.reason,
      requestedById: row.requested_by_id,
      requestedByName: row.requested_by_name,
      requestedAt: row.requested_at,
      appliedAt: row.applied_at,
      appliedCount: Number(row.applied_count),
      remainingCount: Number(row.remaining_count),
      replacementItemId: row.replacement_item_id,
      replacementKind: row.replacement_kind as QueueItemKind | null,
      replacementAt: row.replacement_at,
    }));
  }

  async linkReplacementForDiscard(input: {
    replacementItemId: string;
    kind: QueueItemKind;
    now: Date;
    instructionId?: string;
    tripId?: string | null;
    orderId?: string | null;
  }): Promise<string | null> {
    await this.ensureInitialized();
    const conditions = [
      `scope = 'elemento'`,
      `replacement_item_id IS NULL`,
      `item_kind = ?`,
    ];
    const params: unknown[] = [input.kind];
    if (input.tripId) {
      conditions.push(`(trip_id IS NULL OR trip_id = ?)`);
      params.push(input.tripId);
    }
    if (input.orderId) {
      conditions.push(`(order_id IS NULL OR order_id = ?)`);
      params.push(input.orderId);
    }
    if (input.instructionId) {
      conditions.push(`instruction_id = ?`);
      params.push(input.instructionId);
    }
    const candidate = await this.adapter.getFirstAsync<{
      instruction_id: string;
      item_id: string | null;
    }>(
      `SELECT instruction_id, item_id
         FROM discard_audit
        WHERE ${conditions.join(' AND ')}
        ORDER BY applied_at DESC, instruction_id DESC
        LIMIT 1`,
      params,
    );
    if (!candidate || !candidate.item_id) return null;
    if (candidate.item_id === input.replacementItemId) return null;
    await this.adapter.runAsync(
      `UPDATE discard_audit
          SET replacement_item_id = ?,
              replacement_kind = ?,
              replacement_at = ?
        WHERE instruction_id = ?
          AND replacement_item_id IS NULL`,
      [
        input.replacementItemId,
        input.kind,
        input.now.toISOString(),
        candidate.instruction_id,
      ],
    );
    return candidate.instruction_id;
  }

  async buildQueueItemReports(): Promise<{
    items: QueueItemReport[];
    replacementsToMark: string[];
  }> {
    await this.ensureInitialized();
    const items = await this.listQueueItems();
    const reportedRaw = await this.getMeta('reported_replacement_ids');
    const reportedIds = new Set<string>(
      reportedRaw ? (JSON.parse(reportedRaw) as string[]) : [],
    );
    const linkRows = await this.adapter.getAllAsync<{
      item_id: string | null;
      replacement_item_id: string;
    }>(
      `SELECT item_id, replacement_item_id
         FROM discard_audit
        WHERE replacement_item_id IS NOT NULL
        ORDER BY applied_at DESC, instruction_id ASC`,
    );
    const links = new Map<string, string>();
    for (const row of linkRows) {
      if (
        row.item_id &&
        !reportedIds.has(row.replacement_item_id) &&
        !links.has(row.replacement_item_id)
      ) {
        links.set(row.replacement_item_id, row.item_id);
      }
    }
    const entries: Array<{
      report: QueueItemReport;
      itemId: string;
      replacesItemId: string | null;
      priority: number;
      index: number;
    }> = [];
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index]!;
      const replacesItemId = links.get(item.id) ?? null;
      const rawMessage = item.status === 'error' ? item.errorMessage : null;
      const candidate: Record<string, unknown> = {
        id: item.id,
        kind: item.kind,
        status: item.status,
        errorCode: item.status === 'error' ? item.errorCode : null,
        errorMessage: rawMessage ? rawMessage.slice(0, 500) : null,
        tripId: item.tripId,
        unitId: item.unitId,
        capturedAt: item.capturedAt,
      };
      if (replacesItemId) candidate.replacesItemId = replacesItemId;
      const parsed = QueueItemReportSchema.safeParse(candidate);
      if (!parsed.success) continue;
      const report = parsed.data;
      if (replacesItemId) report.replacesItemId = replacesItemId;
      const permanentError =
        item.status === 'error' && isPermanentQueueErrorCode(item.errorCode);
      entries.push({
        report,
        itemId: item.id,
        replacesItemId,
        priority: permanentError ? 0 : replacesItemId ? 1 : 2,
        index,
      });
    }
    // El reporte de inventario tiene tope de 500; se priorizan los errores
    // permanentes (para que puedan descartarse) y los reemplazos auditables.
    const selected = entries
      .sort((a, b) => a.priority - b.priority || a.index - b.index)
      .slice(0, QUEUE_REPORT_MAX_ITEMS);
    return {
      items: selected.map((entry) => entry.report),
      replacementsToMark: selected
        .filter((entry) => entry.replacesItemId !== null)
        .map((entry) => entry.itemId),
    };
  }

  async markQueueItemReplacementsReported(itemIds: string[]): Promise<void> {
    if (itemIds.length === 0) return;
    await this.ensureInitialized();
    const raw = await this.getMeta('reported_replacement_ids');
    const existing = new Set<string>(raw ? (JSON.parse(raw) as string[]) : []);
    let changed = false;
    for (const id of itemIds) {
      if (!existing.has(id)) {
        existing.add(id);
        changed = true;
      }
    }
    if (changed) {
      await this.setMeta('reported_replacement_ids', JSON.stringify([...existing]));
    }
  }
}
