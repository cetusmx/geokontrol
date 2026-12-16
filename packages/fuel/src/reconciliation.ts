export interface FuelReconciliationQueryable {
  query<T = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[]; rowCount?: number | null }>;
}

/**
 * Gancho posterior al recálculo del veredicto de un punto atrasado
 * (`E04-REQ-53`, `AD-50`): coalesce una solicitud `punto_atrasado` por tramo
 * cerrado no congelado de la unidad cuyo intervalo y un viaje contienen la hora
 * del punto. Se llama en la misma transacción que el veredicto.
 */
export async function enqueueFuelRecalcForPoint(
  client: FuelReconciliationQueryable,
  options: { unitId: string; originTime: Date },
): Promise<number> {
  const result = await client.query(
    `INSERT INTO fuel_segment_recalc_requests (
       segment_id, reason, requested_at, next_attempt_at, attempts, last_error
     )
     SELECT DISTINCT s.id, 'punto_atrasado', now(), now(), 0, NULL
       FROM fuel_segments s
       JOIN trips t ON t.unit_id = s.unit_id
      WHERE s.unit_id = $1
        AND s.status = 'cerrado'
        AND s.frozen_at IS NULL
        AND s.opened_at <= $2
        AND s.closed_at > $2
        AND t.status <> 'cancelado'
        AND t.started_at IS NOT NULL
        AND t.started_at <= $2
        AND (t.closed_at IS NULL OR t.closed_at >= $2)
        AND (
          (t.started_at >= s.opened_at AND t.started_at < s.closed_at)
          OR (t.started_at < s.opened_at AND (t.closed_at IS NULL OR t.closed_at > s.opened_at))
        )
     ON CONFLICT (segment_id) DO UPDATE SET
       reason = EXCLUDED.reason,
       requested_at = now(),
       next_attempt_at = now(),
       attempts = 0,
       last_error = NULL`,
    [options.unitId, options.originTime],
  );
  return result.rowCount ?? 0;
}
