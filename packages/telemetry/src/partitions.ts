import type { TelemetryQueryable } from './normalize.js';

/**
 * Particiones mensuales de `telemetry_points`, sin `pg_partman` ni extensiones
 * (`AD-3`). La migración siembra el mes en curso y los tres siguientes; este
 * helper asegura la del mes en curso y la del siguiente al arrancar el worker y
 * una vez al día.
 *
 * Nada aquí borra: al cumplirse `TELEMETRY_RETENTION_MONTHS` una partición se
 * desprende y se archiva, nunca se hace `DELETE` sobre filas (INV-20).
 */

/** Piso de retención (INV-20, OQ-15). El archivado es administración aparte. */
export const TELEMETRY_RETENTION_MONTHS = 36;

/** Particiones que asegura el worker: la del mes en curso y la del siguiente. */
export const PARTITION_MONTHS_AHEAD = 1;

export interface PartitionEnsurer {
  /** Mes de referencia; por defecto el reloj del proceso. */
  now?: Date;
  /** Meses hacia adelante además del mes en curso. */
  ahead?: number;
}

export interface MonthPartition {
  /** `telemetry_points_YYYY_MM`. */
  name: string;
  /** Inicio del mes en UTC, inclusivo. */
  from: Date;
  /** Inicio del mes siguiente en UTC, exclusivo. */
  to: Date;
}

/**
 * Límites en UTC explícito: el mes de la partición no depende de la zona de la
 * sesión, así que dos procesos en zonas distintas crean la misma tabla.
 */
export function monthPartition(reference: Date, monthsAhead = 0): MonthPartition {
  const year = reference.getUTCFullYear();
  const month = reference.getUTCMonth() + monthsAhead;
  const from = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));
  const to = new Date(Date.UTC(year, month + 1, 1, 0, 0, 0, 0));
  const name = `telemetry_points_${from.getUTCFullYear()}_${String(
    from.getUTCMonth() + 1,
  ).padStart(2, '0')}`;
  return { name, from, to };
}

/** Nombre de la partición que contiene un instante (para pruebas y diagnóstico). */
export function partitionNameFor(time: Date): string {
  return monthPartition(time).name;
}

const quote = (value: string) => `'${value}'`;

/** Un `Pool` toma una conexión distinta por sentencia: la transacción exige un cliente. */
export interface TelemetryPool {
  connect(): Promise<TelemetryQueryable & { release(): void }>;
}

function isPool(target: TelemetryQueryable | TelemetryPool): target is TelemetryPool {
  return typeof (target as TelemetryPool).connect === 'function';
}

/**
 * `CREATE TABLE IF NOT EXISTS ... PARTITION OF ...` es idempotente, y el guardia
 * de `TRUNCATE` se reinstala en cada partición porque un truncado directo a la
 * partición no pasa por el disparador del padre (INV-17).
 *
 * La partición y su guardia van en **una sola transacción**: si el proceso
 * muere entre las dos sentencias en autocommit, quedaría una partición sin
 * guardia de truncado y el hueco no se cerraría hasta la siguiente corrida.
 * Por eso acepta un cliente —o un pool, del que toma uno y lo devuelve—, nunca
 * un `Pool` usado como si fuera un cliente.
 */
export async function ensureTelemetryPartitions(
  target: TelemetryQueryable | TelemetryPool,
  options: PartitionEnsurer = {},
): Promise<string[]> {
  if (isPool(target)) {
    const client = await target.connect();
    try {
      return await ensureOnClient(client, options);
    } finally {
      client.release();
    }
  }
  return ensureOnClient(target, options);
}

async function ensureOnClient(
  client: TelemetryQueryable,
  options: PartitionEnsurer,
): Promise<string[]> {
  const now = options.now ?? new Date();
  const ahead = options.ahead ?? PARTITION_MONTHS_AHEAD;
  const ensured: string[] = [];

  for (let offset = 0; offset <= ahead; offset += 1) {
    const partition = monthPartition(now, offset);
    const from = partition.from.toISOString();
    const to = partition.to.toISOString();

    await client.query('BEGIN');
    try {
      await client.query(
        `CREATE TABLE IF NOT EXISTS ${partition.name} PARTITION OF telemetry_points
           FOR VALUES FROM (${quote(from)}) TO (${quote(to)})`,
      );
      await client.query(
        `CREATE OR REPLACE TRIGGER ${partition.name}_no_truncate
           BEFORE TRUNCATE ON ${partition.name}
           FOR EACH STATEMENT EXECUTE FUNCTION telemetry_reject_mutation()`,
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    }
    ensured.push(partition.name);
  }

  return ensured;
}
