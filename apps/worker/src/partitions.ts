import { ensureTelemetryPartitions } from '@geokontrol/telemetry';
import type { SweepPool } from './sweep.js';

/**
 * Particiones mensuales de `telemetry_points`: al arrancar y una vez al día. No
 * borra ninguna partición; el archivado al cumplir `TELEMETRY_RETENTION_MONTHS`
 * es administración aparte (INV-20, `AD-3`).
 */
export async function runPartitionMaintenance(
  pool: SweepPool,
  options: { now?: Date; ahead?: number } = {},
): Promise<string[]> {
  const client = await pool.connect();
  try {
    return await ensureTelemetryPartitions(client, options);
  } finally {
    client.release();
  }
}
