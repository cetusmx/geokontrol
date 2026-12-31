# Cierre automático seguro y resolución de pedidos abiertos de viajes cerrados

Fecha: 2026-12-30. Alcance: E05 (cierre) y E02 (despacho; acción de resolución), con la guarda del vendedor de E01 y los filtros de captura de E03. Plan fuente: `_bmad-output/initiative-geokontrol/plan-cierre-automatico-seguro-y-liberacion-pedidos.md`.

## Decisión

1. **A1 — cierre automático solo con entrega completa.** Un viaje `en_curso` en la compuerta del corralón no se cierra solo hasta que todas sus paradas de entrega tienen arribo (`geofence_events.entrada` de `parada:<stopId>`) y todos sus pedidos no cancelados tienen evento de entrega. Si falta algo, el viaje sigue `en_curso`, no se escribe veredicto ni bitácora, y se abre o mantiene `cierre_sugerido` una sola vez (reintentos idempotentes) con el detalle de paradas y pedidos pendientes. El cierre manual conserva su comportamiento con `asignado` sin evento: cierra con autor, motivo y aviso `envios_abiertos`, pero rechaza con `409 TRIP_HAS_PENDING_CANCELLATIONS` mientras exista un pedido `cancelacion_solicitada`, nombrando sus folios y pidiendo concluir primero la solicitud. Tampoco el cierre automático deja un viaje cerrado con una cancelación pendiente.
2. **B1 — Resolver pedidos abiertos en un viaje cerrado.** `POST /api/v1/dispatch/trips/:id/resolve-open-orders` (solo `supervisor`, transaccional, auditada, motivo opcional hasta 500 caracteres) aplica dos destinos por pedido sin evento de entrega: `asignado` → `capturado` y `cancelacion_solicitada` → `cancelado` (concluyendo la solicitud y resolviendo su aviso `order_board_notices`). La respuesta es `{ trip, resolvedOrders }`, con `{ orderId, erpFolio, effect: 'capturado' | 'cancelado' }` por pedido; `TripDetail.resolvableOrders` expone esa misma lista en el detalle del viaje cerrado para la confirmación en la UI. Sin pedidos elegibles, o si el viaje no está `cerrado`, responde `409 TRIP_NOT_RESOLVABLE` sin cambios.
3. **Historia intacta y liberación marcada.** No se borran filas de `trip_stop_orders`: se marcan `released_at`, `released_by` y `release_reason` (migración `202612300001_trip_stop_order_releases.sql`, con `CHECK` de coherencia autor/hora/motivo). El viaje cerrado, sus paradas, pedidos, veredicto y evidencia de entrega se conservan. La captura en el viaje viejo (campo o mostrador) queda bloqueada porque las consultas de membresía ignoran las filas liberadas y responden `409 DELIVERY_ORDER_NOT_IN_TRIP`; la reasignación del pedido a un viaje nuevo funciona y admite entrega. La hoja móvil y los elegibles de mostrador ignoran los pedidos liberados.
4. **Guarda del vendedor.** `POST /api/v1/orders/:id/request-cancellation` solo procede con pedido `asignado`, en un viaje `asignado` o `en_curso` y sin evento de entrega. En viaje `cerrado`/`cancelado`, sin viaje abierto o con entrega registrada responde `409 ORDER_CANCELLATION_TRIP_NOT_OPEN` sin crear aviso ni cambiar el pedido. El mostrador muestra el mensaje de la API.
5. **Carreras serializadas.** El orden de bloqueo es determinista en las escrituras que toman ambos: primero el viaje (`FOR UPDATE` en cierre, conclusión y resolución; `FOR SHARE` en captura de campo y mostrador) y luego los pedidos activos por `id` ascendente (`FOR UPDATE` en cierre/resolución/conclusión; `FOR SHARE` en captura). La solicitud del vendedor (`request-cancellation`) bloquea el pedido (`FOR UPDATE`) y lee el viaje sin tomar su lock: si el cierre ya tomó viaje y pedidos, la solicitud espera y luego ve el viaje cerrado y rechaza; si la solicitud tiene el pedido primero, el cierre espera el lock del pedido y relee la cancelación antes de decidir; no hay ciclo porque la solicitud no espera por el viaje. Así:
   - `CLOSE_VS_CONCLUDE`: un cierre manual y una conclusión de cancelación nunca dejan un viaje `cerrado` con `cancelacion_solicitada` pendiente.
   - `RESOLVE_VS_CAPTURE`: no se libera ni concluye un pedido que a la vez está recibiendo evento de entrega; si la captura gana, la resolución ve el evento y no toca el pedido (`409 TRIP_NOT_RESOLVABLE` si no queda nada elegible).
   - `AUTO_CLOSE_VS_REQUEST`: el cierre automático relee el estado bloqueado; no cierra con `cancelacion_solicitada` ni con un pedido sin evento creado en la carrera.
6. **Eventos y códigos.** Nuevos eventos: `dispatch_events:open_orders_resolved` (por viaje, con efectos y autor) y `order_audit_events:released_from_closed_trip` (por pedido resuelto). Códigos nuevos: `TRIP_HAS_PENDING_CANCELLATIONS`, `TRIP_NOT_RESOLVABLE`, `ORDER_CANCELLATION_TRIP_NOT_OPEN`. Se conservan INV-4, INV-5, INV-9, INV-14.

## Saneamiento histórico (solo lectura, con aprobación humana)

La consulta read-only queda en `infra/diagnostics/cancelacion_solicitada_viaje_cerrado.sql`:

```sql
SELECT t.id AS trip_id, t.trip_number, t.status AS trip_status, t.closed_at, t.close_source,
       o.id AS order_id, o.erp_folio, o.status AS order_status,
       EXISTS (SELECT 1 FROM delivery_events e WHERE e.order_id = o.id) AS has_delivery_event,
       n.id AS notice_id, n.status AS notice_status
  FROM orders o
  JOIN trip_stop_orders tso ON tso.order_id = o.id
  JOIN trip_stops ts ON ts.id = tso.trip_stop_id
  JOIN trips t ON t.id = ts.trip_id
  LEFT JOIN order_board_notices n ON n.order_id = o.id
    AND n.notice_type = 'cancellation_requested' AND n.status = 'pending'
 WHERE o.status = 'cancelacion_solicitada'
   AND t.status = 'cerrado'
 ORDER BY t.closed_at, o.erp_folio;
```

Checklist de despliegue:

- [ ] Ejecutar la consulta con un usuario de lectura antes de operar; no modifica datos.
- [ ] `has_delivery_event = false`: accionable; concluir a `cancelado` con actor y auditoría (acción de resolver pedidos abiertos del viaje cerrado o conclusión supervisada).
- [ ] `has_delivery_event = true`: **no accionable**; pedido entregado con cancelación pendiente. Se deja intacto y se reporta como inconsistencia histórica; no bloquea el despliegue ni se resuelve por migración o SQL silencioso.
- [ ] Confirmar que ningún pedido `cancelado` ni con evento fue tocado por la resolución.

## Migración

`infra/migrations/202612300001_trip_stop_order_releases.sql` agrega `released_at TIMESTAMPTZ`, `released_by UUID REFERENCES users(id)` y `release_reason TEXT` a `trip_stop_orders`, con `CHECK` de coherencia (`released_at`/`released_by` juntos, motivo solo al liberar, motivo ≤ 500). Reversible con `-- migrate:down`. Registrada en `apps/api/test/support/index.ts`.
