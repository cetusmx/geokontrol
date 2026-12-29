import * as SQLite from 'expo-sqlite';
import { QUEUE_DB_NAME } from '../config';
import type { SqliteAdapter } from './sqliteAdapter';

export async function createExpoSqliteAdapter(
  databaseName: string = QUEUE_DB_NAME,
): Promise<SqliteAdapter> {
  const db = await SQLite.openDatabaseAsync(databaseName);
  await db.execAsync('PRAGMA journal_mode = WAL;');
  // La tarea headless y la UI pueden abrir conexiones sobre la misma base.
  await db.execAsync('PRAGMA busy_timeout = 5000;');
  return {
    async execAsync(sql: string) {
      await db.execAsync(sql);
    },
    async runAsync(sql: string, params: unknown[] = []) {
      const result = await db.runAsync(sql, ...(params as SQLite.SQLiteBindValue[]));
      return { changes: result.changes };
    },
    async getAllAsync<T>(sql: string, params: unknown[] = []) {
      return (await db.getAllAsync(sql, ...(params as SQLite.SQLiteBindValue[]))) as T[];
    },
    async getFirstAsync<T>(sql: string, params: unknown[] = []) {
      return (await db.getFirstAsync(sql, ...(params as SQLite.SQLiteBindValue[]))) as T | null;
    },
  };
}
