-- Runbook AD-57: reencola solicitudes dead-letter de combustible no congeladas
-- tras corregir OSRM o cambiar OSRM_ROUTING_VERSION. Un tramo congelado no se reabre.
BEGIN;

UPDATE fuel_segment_recalc_requests r
   SET dead_lettered_at = NULL,
       terminal_reason = NULL,
       attempts = 0,
       reason = 'reintento_osrm',
       requested_at = now(),
       next_attempt_at = now(),
       last_error = NULL
 WHERE r.dead_lettered_at IS NOT NULL
   AND EXISTS (
         SELECT 1
           FROM fuel_segments s
          WHERE s.id = r.segment_id
            AND s.frozen_at IS NULL
       );

SELECT count(*) FILTER (WHERE dead_lettered_at IS NOT NULL) AS dead_letter_restantes,
       count(*) FILTER (WHERE dead_lettered_at IS NULL AND reason = 'reintento_osrm') AS reintentos_listos
  FROM fuel_segment_recalc_requests;

COMMIT;

-- Purga manual opcional de filas de caché de versiones anteriores cuando ya no
-- se necesita auditarlas (sustituir 'v1' por la versión vigente):
-- DELETE FROM fuel_gap_estimates WHERE routing_version <> 'v1';
