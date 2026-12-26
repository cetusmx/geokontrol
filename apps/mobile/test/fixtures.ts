import type { MobileRouteSheet, RouteSheetResponse } from '@geokontrol/core';
import { DatabaseSync } from 'node:sqlite';
import type { SqliteAdapter } from '../src/storage/sqliteAdapter.js';

export function createNodeSqliteAdapter(
  database: DatabaseSync = new DatabaseSync(':memory:'),
  options: { failOnQueueInsert?: () => boolean } = {},
): SqliteAdapter & {
  database: DatabaseSync;
  setFailOnQueueInsert: (value: boolean) => void;
  setFailOnQueueInsertAfter: (count: number | null) => void;
} {
  let failInsert = false;
  let failAfter: number | null = null;
  let queueInsertAttempts = 0;
  if (options.failOnQueueInsert) failInsert = options.failOnQueueInsert();
  return {
    database,
    setFailOnQueueInsert(value: boolean) {
      failInsert = value;
    },
    setFailOnQueueInsertAfter(count: number | null) {
      failAfter = count;
      queueInsertAttempts = 0;
    },
    async execAsync(sql: string) {
      database.exec(sql);
    },
    async runAsync(sql: string, params: unknown[] = []) {
      if (/INSERT\s+INTO\s+queue_items/i.test(sql)) {
        if (failAfter !== null) {
          if (queueInsertAttempts >= failAfter) {
            const error = new Error('SQLITE_FULL: database or disk is full');
            (error as Error & { code?: string }).code = 'SQLITE_FULL';
            throw error;
          }
          queueInsertAttempts += 1;
        } else if (failInsert) {
          const error = new Error('SQLITE_FULL: database or disk is full');
          (error as Error & { code?: string }).code = 'SQLITE_FULL';
          throw error;
        }
      }
      const statement = database.prepare(sql);
      const result = statement.run(...(params as never[]));
      return { changes: Number(result.changes ?? 0) };
    },
    async getAllAsync<T>(sql: string, params: unknown[] = []) {
      const statement = database.prepare(sql);
      return statement.all(...(params as never[])) as T[];
    },
    async getFirstAsync<T>(sql: string, params: unknown[] = []) {
      const statement = database.prepare(sql);
      const row = statement.get(...(params as never[]));
      return (row ?? null) as T | null;
    },
  };
}

export function makeRouteSheet(overrides: Partial<MobileRouteSheet> = {}): MobileRouteSheet {
  return {
    sheetState: 'activa',
    trip: {
      id: '01950000-0000-7000-8000-000000000042',
      tripNumber: 42,
      operationalDate: '2026-12-25',
      status: 'en_curso',
      unit: {
        id: '01950000-0000-7000-8000-000000000101',
        code: 'U-01',
        plate: 'JHM-2481-A',
      },
      operator: {
        id: '01950000-0000-7000-8000-000000000201',
        fullName: 'Luis Ramírez',
      },
      assistants: [
        {
          assistantId: '01950000-0000-7000-8000-000000000301',
          fullName: 'Juan Pérez',
          position: 1,
        },
      ],
      startedAt: '2026-12-25T10:00:00.000Z',
      closedAt: null,
    },
    canCaptureDeliveries: true,
    canCaptureGps: true,
    canSignalClose: true,
    stops: [
      {
        id: '01950000-0000-7000-8000-000000000401',
        sequence: 1,
        stopType: 'entrega',
        label: 'Ferretería del Norte',
        orders: [
          {
            id: '01950000-0000-7000-8000-000000000501',
            erpFolio: 'ERP-10482',
            customerNameSnapshot: 'Ferretería del Norte',
            deliveryAddressSnapshot: 'Av. Industria 120',
            deliveryReferencesSnapshot: 'Portón azul',
            contactPhone: '477 222 3344',
            deliveryWindowText: '09:00 a 14:00',
            status: 'asignado',
          },
        ],
      },
      {
        id: '01950000-0000-7000-8000-000000000402',
        sequence: 2,
        stopType: 'gasolinera',
        label: 'Gasolinera El Cruce',
        orders: [],
      },
    ],
    ...overrides,
  };
}

export function makeRouteSheetResponse(
  overrides: Partial<RouteSheetResponse> = {},
): RouteSheetResponse {
  return {
    routeSheet: makeRouteSheet(),
    sheetRevision: 'revision-activa-1',
    serverTime: '2026-12-25T10:24:35.000Z',
    pendingDiscardInstructions: [],
    ...overrides,
  };
}

export function textOf(node: unknown): string {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node === 'object') {
    const record = node as {
      children?: unknown[];
      props?: { children?: unknown };
    };
    if (record.props && record.props.children !== undefined) {
      return textOf(record.props.children);
    }
    if (Array.isArray(record.children)) return record.children.map(textOf).join('');
  }
  return '';
}
