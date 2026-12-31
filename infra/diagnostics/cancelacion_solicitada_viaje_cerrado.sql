-- Diagnóstico read-only de saneamiento: pedidos con cancelación solicitada que
-- quedaron dentro de un viaje cerrado (inconsistencia histórica previa al
-- cierre automático seguro). No modifica datos ni lo llama la aplicación.
--
-- Lectura del resultado (aprobación humana antes de cualquier saneamiento):
--   * has_delivery_event = false -> accionable: el pedido no tiene evento de
--     entrega; puede concluirse a `cancelado` con actor y auditoría (por ejemplo,
--     desde la acción «Resolver pedidos abiertos» del viaje cerrado).
--   * has_delivery_event = true  -> NO accionable: pedido ya entregado con
--     cancelación pendiente; se deja intacto y se reporta. No bloquea el
--     despliegue ni se resuelve por migración o SQL silencioso.
--   * notice_status = pending muestra el aviso colgado que debe quedar
--     reportado; la conclusión accionable lo resuelve con autor y hora.
--
-- Ejecutar solo con un usuario de lectura para revisión; la consulta no escribe.
SELECT t.id AS trip_id,
       t.trip_number,
       t.status AS trip_status,
       t.closed_at,
       t.close_source,
       o.id AS order_id,
       o.erp_folio,
       o.status AS order_status,
       EXISTS (
         SELECT 1 FROM delivery_events e WHERE e.order_id = o.id
       ) AS has_delivery_event,
       n.id AS notice_id,
       n.status AS notice_status
  FROM orders o
  JOIN trip_stop_orders tso ON tso.order_id = o.id
  JOIN trip_stops ts ON ts.id = tso.trip_stop_id
  JOIN trips t ON t.id = ts.trip_id
  LEFT JOIN order_board_notices n ON n.order_id = o.id
    AND n.notice_type = 'cancellation_requested'
    AND n.status = 'pending'
 WHERE o.status = 'cancelacion_solicitada'
   AND t.status = 'cerrado'
 ORDER BY t.closed_at, o.erp_folio;
