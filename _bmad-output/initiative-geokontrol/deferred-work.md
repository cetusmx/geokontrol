- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/story-tripulacion-disponibilidad-y-publicacion-plan.md`
  summary: Alinear la descripción y la verificación del ticket 2.3 en `tickets.toml` con la historia refinada: los ayudantes se eligen al armar el viaje, no sobre un viaje ya guardado.
  evidence: `tickets.toml:74-75` decía «Con los catálogos de E09 y el viaje ya guardado, el supervisor asigna hasta cinco ayudantes» y «El supervisor asigna ayudantes a un viaje guardado», mientras `story-tripulacion-disponibilidad-y-publicacion.md:20,27` dice que se eligen en el armado y que corregir la tripulación de un viaje guardado es de la historia 5 (`E02-REQ-26`).
  resolved: 2026-12-10 — descripción y verificación de la fila 3 reescritas en `tickets.toml` con el armado como superficie y la línea `Verify` de la historia; nota de cierre en el plan de la 2.3.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/tickets/story-unidades-operadores-y-ayudantes-del-catalogo-plan.md`
  summary: Subir a 36px la altura mínima de los botones de fila y de las acciones secundarias de la consola de administración, como piden `DESIGN.md` y el `EXPERIENCE.md` del sistema.
  evidence: La pantalla nueva usa `min-h-[30px]` en `Editar`/`Desactivar`/`Reactivar`, `min-h-[34px]` en `Cancelar` y `min-h-[30px]` en `Reintentar`, mientras `DESIGN.md` («Botón primario y acento», 36px en web) y `EXPERIENCE.md` («Objetivos», 36px en botones y campos) fijan 36px. El patrón de 30px ya existía en `apps/web/src/pages/AdminUsersPage.tsx:280-298`, así que corregirlo solo en `E09` separaría dos pantallas del mismo módulo; corresponde a una pasada de consola completa.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/tickets/bug-el-parametro-reescribe-un-viaje-guardado-plan.md`
  summary: Al cancelar una de dos órdenes de la misma parada, el recálculo reenvía también el envío del pedido cancelado y puede mover el pin de la parada.
  evidence: `concludeCancellation` llama `shipmentsByStop(pre.rows)` sin excluir el pedido cancelado (`apps/api/src/dispatch/trips.ts:2844`) mientras `ordersGroupedByShipment` sí lo excluye; `replaceTripStops` escribe `lat`, `lng`, `delivery_point_id` y el conteo de clientes del primer envío resuelto (`trips.ts:2093-2113`). Es anterior a 9.4 y no lo cubren las pruebas nuevas, que usan un envío por parada.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/tickets/bug-el-parametro-reescribe-un-viaje-guardado-plan.md`
  summary: Alinear el `verify` de `tickets.toml` para 9.4 y la verificación de la historia 9.3 con el criterio corregido: la conclusión sí crea una versión nueva de ruta.
  evidence: `tickets.toml:116` y `story-parametros-del-despacho.md:33` todavía dicen «sin versión nueva de ruta» y «no modificar la ruta ni las horas», mientras BUG-02/03 corregidos, el contrato de `conclude-cancellation` (AD-23) y las pruebas de 9.2 y 9.4 exigen insertar `v2` con los minutos guardados.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/tickets/bug-el-parametro-reescribe-un-viaje-guardado-plan.md`
  summary: El evento `cancellation_concluded` registra `recalculation: 'v+1'` aunque el viaje se cancele sin insertar versión nueva.
  evidence: `recalculation` solo mira `trip.status === 'asignado' && remainingStops.length > 0` (`apps/api/src/dispatch/trips.ts:3011-3012`), pero la rama `willCancelTrip` (`trips.ts:2872`, `:2934-2954`) borra las paradas y cancela el viaje sin `insertRouteVersion`. Es anterior a 9.4.
