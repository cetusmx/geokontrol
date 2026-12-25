export interface SqliteRunResult {
  changes: number;
}

/**
 * Contrato mínimo del almacenamiento local. En producción lo implementa
 * `expo-sqlite`; en pruebas, `node:sqlite` sobre el mismo DDL.
 */
export interface SqliteAdapter {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: unknown[]): Promise<SqliteRunResult>;
  getAllAsync<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  getFirstAsync<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): Promise<T | null>;
}
