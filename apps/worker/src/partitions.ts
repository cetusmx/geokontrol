import { ensureTelemetryPartitions } from '@geokontrol/telemetry';
import type { SweepPool } from './sweep.js';

/**
 * Minutos tras los que una corrida del barrido sin cerrar se da por abandonada.
 * Una corrida normal dura segundos; 30 minutos solo deja fuera un proceso que
 * murió o se desplegó a mitad.
 */
export const ABANDONED_RUN_AFTER_MINUTES = 30;

/**
 * Particiones mensuales de `telemetry_points`: al arrancar y una vez al día. No
 * borra ninguna partición; el archivado al cumplir `TELEMETRY_RETENTION_MONTHS`
 * es administración aparte (INV-20, `AD-3`).
 *
 * También cierra las corridas que quedaron abiertas por una caída o un
 * despliegue. Vive aquí, y no en el barrido, porque este trabajo corre aunque
 * Traccar no esté configurado: si el barrido está apagado, una corrida abierta
 * seguiría pareciendo «en curso» para siempre.
 */
export async function runPartitionMaintenance(
  pool: SweepPool,
  options: { now?: Date; ahead?: number } = {},
): Promise<string[]> {
  const client = await pool.connect();
  try {
    await client.query(
      `UPDATE ingest_runs
          SET finished_at = now(),
              error = coalesce(error, 'run_abandoned')
        WHERE finished_at IS NULL
          AND started_at < now() - make_interval(mins => $1)`,
      [ABANDONED_RUN_AFTER_MINUTES],
    );
    return await ensureTelemetryPartitions(client, options);
  } finally {
    client.release();
  }
}
