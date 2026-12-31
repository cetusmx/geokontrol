---
title: 'Cierre automático seguro y resolución de pedidos abiertos de viajes cerrados'
type: feature
ticket: ''
created: '2026-12-30'
status: built
baseline_revision: '6808e1e0ddbdf0e608403f095ef1ae3330559f33'
route: 'full'
route_source: 'auto'
risk: 'high'
review: 'quick'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml'
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml'
  - '_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md'
  - 'AGENTS.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** El cierre automático de E05 cierra un viaje al volver al corralón aunque falten arribos o entregas, dejando pedidos atrapados en `asignado`; además el vendedor puede pedir cancelación de pedidos en viajes cerrados y el cierre manual puede dejar avisos de cancelación colgados en un viaje histórico.

**Approach:** A1: cierre automático solo con todas las paradas de entrega con arribo y todos los pedidos no cancelados con evento de entrega; si falta algo, sigue `en_curso` y abre/mantiene `cierre_sugerido`. El cierre manual se bloquea si hay `cancelacion_solicitada` (debe concluirse primero; con otros abiertos sí procede). B1: acción **Resolver pedidos abiertos** en viaje `cerrado` con dos destinos por pedido sin evento: `asignado → capturado` y `cancelacion_solicitada → cancelado` (concluyendo la solicitud y resolviendo su aviso). El vendedor solo puede solicitar cancelación con pedido `asignado`, viaje `asignado`/`en_curso` y sin evento de entrega. Históricos: saneamiento solo con aprobación humana; pedidos con entrega y cancelación pendiente en viaje cerrado no se tocan y se reportan.

## Boundaries & Constraints

**Always:** INV-4, INV-5, INV-9, INV-14. Conservar viajes cerrados, veredictos, evidencia de entrega y auditoría; escrituras de despacho exigen `supervisor`, transaccionales y auditadas; motivo opcional (máx. 500). La confirmación de la acción muestra el efecto por pedido.

**Never (fuera de alcance):** Rechazo/arrepentimiento de solicitudes (estado/transición/evento nuevo), resolver aviso con nota para pedidos ya entregados, UI de reporte de inconsistencias (solo consulta read-only), tocar pedidos `cancelado` o con evento, tocar viajes cerrados, saneamiento silencioso por migración/SQL sin actor y aprobación humana, reglas de veredicto/E06, E04, E07 o FMC130/E08.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| A1 | AUTO_INCOMPLETE | Viaje `en_curso` en compuerta; parada sin arribo o pedido no cancelado sin evento | No cierra ni escribe veredicto; abre `cierre_sugerido` una sola vez | Reintentos idempotentes |
| A1 | AUTO_COMPLETE / MANUAL_OPEN | Completo, o manual con `asignado` sin evento | Auto cierra; manual cierra con autor/motivo y `envios_abiertos` | Sin error |
| A1 | MANUAL_PENDING_CANCEL | Cierre manual con `cancelacion_solicitada` | `409 TRIP_HAS_PENDING_CANCELLATIONS`; mensaje con folios y “concluir primero”; sin cambios | Supervisor concluye y reintenta |
| BOUNDARY | CONCLUDE_LAST_STOP | Concluir cancelación deja el viaje sin paradas | `asignado`: viaje `cancelado` y veredicto excluido; `en_curso`: queda `en_curso` sin paradas, sin reescribir plan; luego puede cerrarse manual/auto | Sin error; matriz explícita |
| GUARD | SELLER_CLOSED_OR_DELIVERED | `POST /orders/:id/request-cancellation` con viaje `cerrado`/`cancelado` o evento de entrega | `409 ORDER_CANCELLATION_TRIP_NOT_OPEN`; no crea aviso | Mostrador muestra motivo |
| B1 | RESOLVE_TWO_DESTINIES | Supervisor resuelve viaje `cerrado` | `asignado` sin evento → `capturado`; `cancelacion_solicitada` sin evento → `cancelado`; respuesta con efecto por pedido; marca liberados, resuelve avisos de concluidos, audita | Sin error; motivo opcional |
| B1 | RESOLVE_EMPTY_OR_STATE | Viaje no `cerrado` o sin pedidos sin evento elegibles | `409 TRIP_NOT_RESOLVABLE`; sin cambios | Mensaje claro |
| B1 | RESOLVE_HISTORY | Captura en viaje viejo o reasignación tras resolver | Viejo conserva historia; captura vieja rechazada; nuevo admite y entrega | 409 viejo; éxito nuevo |
| RACE | CLOSE_VS_CONCLUDE | Cierre manual concurrente con conclusión de cancelación | Serializados: nunca viaje cerrado con `cancelacion_solicitada` pendiente | Test PostgreSQL 2 conexiones |
| RACE | RESOLVE_VS_CAPTURE | Resolver abiertos concurrente con captura de entrega/mostrador | Serializados con locks deterministas: no se libera/concluye un pedido que a la vez recibe evento | Test PostgreSQL 2 conexiones |
| RACE | AUTO_CLOSE_VS_REQUEST | Cierre automático concurrente con solicitud de cancelación/evento | Guarda sobre estado bloqueado: no cierra con pendiente o sin entrega creada en la carrera | Test PostgreSQL 2 conexiones |
| SANEAMIENTO | LEGACY_DELIVERED | Pedido con evento y `cancelacion_solicitada` en viaje cerrado | No se toca ni concluye; se documenta como inconsistencia histórica en consulta/reporte read-only | No bloquea despliegue |

</frozen-after-approval>

## Code Map

- `infra/migrations/202612300001_trip_stop_order_releases.sql` — `released_at/released_by/release_reason` + check en `trip_stop_orders`.
- `packages/core/src/{schemas,errors}.ts` — request/response de resolver, `TripDetail.resolvableOrders` (efecto por pedido), eventos `open_orders_resolved`/`released_from_closed_trip`, códigos nuevos.
- `packages/telemetry/src/closing.ts` — `incomplete_delivery`, helper de pedidos abiertos, guarda A1, bloqueo manual con `cancelacion_solicitada` y folios, locks para carreras.
- `apps/api/src/commercial/orders-routes.ts` — guarda del vendedor (estado, viaje abierto, sin `delivery_events`).
- `apps/api/src/dispatch/trips/resolver-abiertos.ts` (antes liberación), `trip-routes.ts`, `guardado.ts` — acción con dos destinos, `resolvableOrders`, `FOR UPDATE`.
- `apps/api/src/{mobile/sheet,deliveries/events,deliveries/counter}.ts` — ignorar liberados; bloquear captura en viaje viejo.
- `apps/web/src/lib/api.ts`, `pages/dispatch/TripsPanel.tsx`, `pages/MostradorPage.tsx` — acción, confirmación con efecto por pedido, aviso y error de guarda.
- `infra/diagnostics/cancelacion_solicitada_viaje_cerrado.sql` — consulta read-only de saneamiento/inconsistencias.
- Pruebas: `packages/telemetry/test/closing.test.ts`, `apps/api/test/{orders,dispatch-trips}.test.ts`, integración PostgreSQL nueva de carreras, `apps/worker/test/closing-jobs.test.ts`, `apps/web/test/dispatch.test.tsx`; ADR + contratos E02/E05.

## Tasks & Acceptance

**Execution:**
- [x] Migración y registro en `integration/support` — columnas/check de liberación.
- [x] `packages/core` — schemas, `resolvableOrders`, eventos y códigos.
- [x] `closing.ts` — A1, bloqueo manual con folios, fila de último cierre y locks.
- [x] API comercial/dispatch/deliveries/mobile — guarda vendedor, `resolver-abiertos` con dos destinos, `resolvableOrders`, filtros y auditoría.
- [x] Web y consulta diagnóstica/ADR/contratos — confirmación con efectos por pedido, saneamiento read-only y documentación.
- [x] Pruebas de todas las capas + integración PostgreSQL de las tres carreras y fila `CONCLUDE_LAST_STOP`.

**Acceptance Criteria:**
- A1: WHEN el cierre automático ve parada sin arribo o pedido no cancelado sin evento, the system shall dejar `en_curso` y abrir/mantener `cierre_sugerido`.
- A1: WHEN el cierre manual encuentra `cancelacion_solicitada`, the system shall rechazar con `409` y folios hasta concluirla; sin esa solicitud, cerrar con `asignado` abiertos sigue permitido.
- BOUNDARY: WHEN concluir la última cancelación deja viaje sin paradas, `asignado` se cancela/excluye y `en_curso` queda `en_curso` sin reescribir plan.
- GUARD: WHEN el vendedor solicita cancelación en viaje cerrado/cancelado o pedido entregado, the system shall rechazar sin aviso.
- B1: WHEN el supervisor resuelve abiertos, the system shall aplicar los dos destinos por pedido, mostrar el efecto por pedido y conservar historia/auditoría.
- RACE/SANEAMIENTO: las tres carreras se serializan en pruebas; los entregados con cancelación pendiente quedan intactos y reportados.

## Implementation Notes

- 2026-12-30: implementado sobre `6808e1e0ddbdf0e608403f095ef1ae3330559f33`. Migración aditiva `202612300001_trip_stop_order_releases.sql`; `core` añade `ResolvableOrder`, `ResolveOpenOrdersRequest/Response`, `TripDetail.resolvableOrders`, eventos `open_orders_resolved`/`released_from_closed_trip` y códigos `ORDER_CANCELLATION_TRIP_NOT_OPEN`, `TRIP_HAS_PENDING_CANCELLATIONS`, `TRIP_NOT_RESOLVABLE`. `closing.ts`: A1 bloquea cierre automático incompleto con `cierre_sugerido`, `closeTrip` bloquea pedidos en orden determinista y el cierre manual rechaza con folios; resolución de abiertos con dos destinos y locks de viaje/pedidos. Web: confirmación con efecto por pedido y resultado; Mostrador etiqueta evento de liberación. Consulta read-only en `infra/diagnostics/` y ADR/contratos E02/E05 actualizados.
- Verificación 2026-12-30: `@geokontrol/core build` OK; `@geokontrol/telemetry test` 11 archivos/210 pruebas; `@geokontrol/worker test` 10/124; `@geokontrol/api test` unitarias 30/327 y con `TEST_DATABASE_URL` (PostgreSQL 18 desechable `gktest-pg`) 63 archivos/621 pruebas, incluidas las tres carreras y `CONCLUDE_LAST_STOP`; `@geokontrol/web test` 26/381; `pnpm -r typecheck` OK en 8 proyectos; `pnpm build` OK (incluye Expo Android). Se añadió prueba exacta `SANEAMIENTO` (pedido con evento y `cancelacion_solicitada` en viaje cerrado queda intacto y la consulta read-only lo reporta), 10/10 en el archivo de integración.
- Revisión quick 2026-12-30: 5 hallazgos (0 high / 3 medium / 2 low), todos enrutados a `patch` y corregidos (conteo de elegibles de mostrador sin liberados; `trip_closed.payload.openOrders` real y con `openStops`; validación 400 de `closedAt`/`closedBy` antes del 409 de cancelación pendiente; detalle combinado de huecos en la rama automática de cancelación pendiente; ADR corregido sobre locks de la solicitud del vendedor). Post-parches: `@geokontrol/telemetry test` 11/212; `@geokontrol/api exec vitest run test/integration/e02-e05-cierre-resolucion.test.ts` 10/10 con PostgreSQL; `@geokontrol/api test` unitarias 30/327; `@geokontrol/web exec vitest run --maxWorkers=2` 26/381; `pnpm -r typecheck` y `pnpm build` OK. El reintento completo de la suite de integración post-parches quedó bloqueado por Docker Desktop trabado al reiniciar `gktest-pg` (no fue fallo de pruebas); la integración dirigida post-parches cubrió los archivos y carreras modificados. Sin diferidos nuevos.

## Plan Change Log

## Review Triage Log

- Revisión quick 2026-12-30 (lente `quick`; conteos high/medium/low/false: 0/3/2/0):
  - `apps/api/src/deliveries/counter.ts` — `deliveryOrderCount` seguía contando pedidos liberados en elegibles de mostrador — `medium` — `patch`: el resumen deriva `deliveryOrderCount` de `orders.length` (no liberados); prueba de integración B1 verifica `orders` y conteo tras resolver.
  - `packages/telemetry/src/closing.ts` — payload `dispatch_events:trip_closed.openOrders` omitía pedidos sin evento de paradas con arribo — `medium` — `patch`: `openOrders` ahora lista `{orderId, erpFolio, status}` reales y `openStops` conserva paradas; prueba `MANUAL_OPEN` verifica payload.
  - `packages/telemetry/src/closing.ts` — `409 TRIP_HAS_PENDING_CANCELLATIONS` se evaluaba antes de validar `closedAt`/`closedBy` — `low` — `patch`: la validación 400 con campos va primero; prueba nueva cubre ambos campos con cancelación pendiente.
  - `packages/telemetry/src/closing.ts` — rama automática de cancelación pendiente omitía `openStops`/`openOrders` en resultado y detalle de `cierre_sugerido` — `medium` — `patch`: un solo cálculo de `loadIncompleteDelivery` alimenta `reason`, `pendingCancellations`, `openStops` y `openOrders`; prueba nueva cubre huecos simultáneos.
  - `docs/decisions/adr-cierre-automatico-seguro-y-resolucion-de-pedidos-abiertos.md` — el ADR decía que la solicitud del vendedor toma lock del viaje y el endpoint solo bloquea el pedido — `low` — `patch`: ADR corregido con el orden real (cierre/conclusión/resolución bloquean viaje→pedidos; solicitud bloquea pedido y lee viaje sin lock; no hay ciclo) y las tres carreras siguen cubiertas en integración.

## Design Notes

- `TripDetail.resolvableOrders` lista `{orderId, erpFolio, effect: 'capturado'|'cancelado'}` para viaje `cerrado`; la confirmación y la respuesta de la acción muestran el efecto por pedido. No borra `trip_stop_orders`: marca liberados. La respuesta de la acción es `{ trip, resolvedOrders }`.
- Guarda del vendedor y cierre manual comparten los mismos predicados; las carreras se cierran bloqueando viaje y luego pedidos en orden determinista (`FOR UPDATE`/`FOR SHARE` coherente con conclusión y captura).
- Saneamiento previo (solo lectura, aprobación humana):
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
  WHERE o.status = 'cancelacion_solicitada' AND t.status = 'cerrado'
  ORDER BY t.closed_at, o.erp_folio;
  ```
  `has_delivery_event = false` → accionable (concluir a `cancelado` con actor y auditoría); `true` → no accionable (intacto, reportado; no bloquea despliegue). La consulta se entrega como archivo y queda en el ADR/checklist.

## Verification

**Commands:**
- `pnpm --filter @geokontrol/telemetry test` — A1, bloqueo manual y alertas.
- `pnpm --filter @geokontrol/api test` — guarda, resolver con dos destinos, filtros y auditoría; integración PostgreSQL con `TEST_DATABASE_URL` para las tres carreras y `CONCLUDE_LAST_STOP`.
- `pnpm --filter @geokontrol/worker test` — cierre pendiente compatible.
- `pnpm --filter @geokontrol/web test` — acción y confirmación con efectos por pedido.
- `pnpm -r typecheck && pnpm build` — sin errores.
