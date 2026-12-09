---
id: 1
type: story
title: "Consola de despacho"
parent: epic-agrupacion-y-asignacion
covers: [E02-REQ-01, E02-REQ-02, E02-REQ-03, E02-REQ-04, E02-REQ-05, E02-REQ-06, E02-REQ-07, E02-REQ-08]
invariants: [INV-15]
context: [_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/mockups/despacho-supervisor.html, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml]
after: [epic-pedido-con-pin-verificado]
refined: true
hitl: false
risk: medium
---

# Consola de despacho

## Description

Sobre los pedidos `capturado` de E01 y con la sesión de `supervisor`, esta historia abre `/despacho` con el listado de envíos del día, los atrasados plegados, la sugerencia de agrupación a 30 m con fusión confirmada, el vínculo de entrega conjunta y el color fijo por envío. Entrega el envío persistido por coordenada (`AD-20`) que las historias 2 a 5 reutilizan para armar, tripular y atender viajes.

## Requirements

- **E02-REQ-01 — Envíos del día:** WHEN el supervisor abre `/despacho`, el backend shall listar los envíos pendientes del día operativo con sus pedidos y su pin.
- **E02-REQ-01 — Conteo de la pestaña:** WHEN la pestaña `Envíos` se muestra, la UI shall llevar su conteo del día junto al título.
- **E02-REQ-01 — Lectura por rol:** El backend shall servir las lecturas del despacho a `supervisor` y `dueno` únicamente.
- **E02-REQ-01 — Escritura por rol:** El backend shall ejecutar cada escritura del despacho solo con sesión de `supervisor`.
- **E02-REQ-01 — Dueño en solo lectura:** IF el `dueño` abre `/despacho`, THEN la UI shall mostrar la consola sin la acción de unir envíos.
- **E02-REQ-02 — Atrasados plegados:** IF existe un envío pendiente de una fecha anterior, THEN la UI shall mostrarlo en una sección plegada al final con su conteo.
- **E02-REQ-03 — Ruta del envío seleccionado:** WHEN el supervisor selecciona un envío, el mapa shall dibujar la ruta desde el centro de distribución hasta su pin.
- **E02-REQ-03 — Vista previa efímera:** WHEN la ruta del envío se dibuja, el backend shall devolverla como geometría efímera sin persistirla.
- **E02-REQ-03 — Resultados nombrados:** IF OSRM no responde o el pin queda fuera de cobertura, THEN el backend shall responder con el resultado nombrado y geometría nula.
- **E02-REQ-04 — Sugerencia a 30 m:** WHEN dos pines quedan a 30 m o menos, el backend shall proponer el par en `suggestedPairs` sin unirlo.
- **E02-REQ-04 — Fusión confirmada:** WHEN el supervisor confirma unir la sugerencia, el backend shall reasignar los pedidos al envío conservado.
- **E02-REQ-04 — Envío sobrante eliminado:** WHEN el supervisor confirma unir la sugerencia, el backend shall eliminar el envío sobrante.
- **E02-REQ-04 — Fusión auditable:** WHEN dos envíos se fusionan, el backend shall registrar el acto con autor y hora en la bitácora del despacho.
- **E02-REQ-04 — Fusión fuera de distancia:** IF la distancia entre los pines excede 30 m, THEN el backend shall rechazar la fusión con `SHIPMENT_MERGE_TOO_FAR`.
- **E02-REQ-04 — Fusión sobre envío reservado ajeno:** IF un envío está reservado por otro supervisor, THEN el backend shall rechazar la fusión con `SHIPMENT_RESERVED`.
- **E02-REQ-04 — Fusión sobre envío en viaje:** IF un envío está en viaje abierto, THEN el backend shall rechazar la fusión con `SHIPMENT_MERGE_DIFFERENT_TRIP`.
- **E02-REQ-04 — Mantener separados:** IF el supervisor mantiene separados el par sugerido, THEN la UI shall descartar la sugerencia en la sesión sin escribir nada.
- **E02-REQ-05 — Agrupación por coordenada:** El backend shall agrupar los pedidos por coordenada persistida, nunca por cliente ni por punto de entrega.
- **E02-REQ-05 — Materialización idempotente:** WHEN el despacho lee o escribe, el backend shall materializar los envíos faltantes de forma idempotente por coordenada.
- **E02-REQ-05 — Dos clientes, un envío:** IF dos clientes comparten coordenada de entrega, THEN el backend shall listarlos en un solo envío.
- **E02-REQ-06 — Vínculo visible:** WHEN un envío contiene pedidos con vínculo de entrega conjunta, la UI shall marcarlo en la fila con su etiqueta.
- **E02-REQ-07 — Color de paleta fija:** WHEN la consola asigna color a un envío, la UI shall tomarlo de una paleta fija de seis colores sin persistirlo.
- **E02-REQ-07 — Color sin cliente:** La UI shall asignar el color por envío, nunca derivado del cliente.
- **E02-REQ-07 — Color estable en pantalla:** WHILE el despacho está abierto, la UI shall conservar el mismo color por envío entre listado y mapa.
- **E02-REQ-08 — Parada con dos clientes:** IF un envío reúne pedidos de dos clientes, THEN la UI shall pintarlo con el color del primer envío.
- **E02-REQ-08 — Clientes listados aparte:** WHEN el envío reúne dos clientes, la UI shall listar los pedidos del segundo aparte de los del primero.

## Invariants & Boundaries

- Binding invariants: `INV-15 — Aislamiento por empresa`.
- Must not change: No persistir la geometría de la vista previa como ruta planeada (`INV-10`; la versión guardada pertenece a las historias 2 y 5).
- Must not change: Solo `apps/api` consulta OSRM, con los `radiuses` de `AD-17` (`INV-11`).
- Must not change: Los pines se leen de las coordenadas ya persistidas en el pedido, sin geocodificar (`INV-12`).
- Must not change: No implementar armado, reserva, tripulación, paradas especiales ni vida del viaje (historias 2 a 5); el endpoint `GET /dispatch/catalogs` llega con la historia 3 sobre el esquema ya creado (`AD-25`).
- Must not change: La paleta de seis colores no se persiste ni se liga al cliente; su adopción formal en `DESIGN.md` sigue pendiente del cierre de UX.

## Verification

Verify: En `/despacho`, el supervisor ve los envíos del día con los atrasados plegados al final, la tarjeta une dos pines a 30 m solo con su confirmación, el mapa dibuja la ruta del envío seleccionado y cada envío lleva el color fijo que tendrá en el viaje.

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E02-REQ-01 | `supervisor` abre `/despacho` con pedidos `capturado` del día, dos compartiendo coordenada | `GET /api/v1/dispatch/shipments` devuelve `items` agrupados por coordenada con `orderIds`, `orderCount` y `counts.today`; los dos pedidos aparecen como un solo envío con `orderCount = 2` | Test API + UI |
| E02-REQ-01, E02-REQ-02 | Pedido pendiente de fecha anterior y roles `dueno` y `vendedor` | El atrasado aparece en `overdue` con `counts.overdue` y la sección plegada al final; `dueno` ve la consola sin la acción de unir; `vendedor` recibe `403` | Test API + UI |
| E02-REQ-03 | Selección de envío con OSRM activo | `GET /api/v1/dispatch/shipments/:id/route` devuelve `ruta_disponible` con geometría; el mapa dibuja centro a pin y ninguna tabla de ruta planeada recibe fila | Test API + UI |
| E02-REQ-03 | OSRM detenido, o pin fuera de cobertura, al pedir la ruta | `200` con el resultado nombrado (`fuera_de_cobertura` / `ruteo_no_disponible`) y geometría nula; el listado sigue operativo | Test integración OSRM |
| E02-REQ-04 | Par de pines a 30 m o menos: confirmar y mantener separados | `suggestedPairs` propone sin unir; `POST /api/v1/dispatch/shipments/:id/merge` reasigna los pedidos, elimina el sobrante y escribe `dispatch_events:shipment_merged` con autor y hora; «Mantener separados» no escribe nada | Test transaccional API + UI |
| E02-REQ-04 | Fusión directa con pines a más de 30 m, envío reservado por otro supervisor o envío en viaje abierto | `409 SHIPMENT_MERGE_TOO_FAR` / `409 SHIPMENT_RESERVED` / `409 SHIPMENT_MERGE_DIFFERENT_TRIP`; ningún pedido cambia de envío | Test API |
| E02-REQ-05 | Dos clientes con la misma coordenada y distinto punto de entrega; dos aperturas simultáneas de `/despacho` | Un solo envío con `customerCount = 2`; la materialización idempotente no crea envíos duplicados por el índice único de coordenadas | Test transaccional API |
| E02-REQ-06 | Pedido con vínculo de entrega conjunta dentro del envío | `jointDelivery = true` en el envío y etiqueta `conjunta` visible en la fila | Test API + UI |
| E02-REQ-07, E02-REQ-08 | Envíos del día y fusión de dos clientes | Cada envío recibe color de la paleta de seis, estable entre listado y mapa, sin color persistido ni ligado al cliente; el envío fusionado usa el color del primer envío y lista al segundo cliente aparte | E2E |

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/epic-agrupacion-y-asignacion.md
- design — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#information-architecture
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#component-patterns
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#key-flows
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#state-patterns
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/mockups/despacho-supervisor.html
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#invariants-and-decisions (AD-20)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml, group envios

## Notes

- Migraciones: esta historia agrega `001` (catálogos y parámetros del despacho: `units`, `operators`, `assistants`, `fuel_stations`, `warehouses` y las columnas de `company_settings`) y `002` (envíos, reservas y bitácora: `dispatch_shipments`, `dispatch_reservations`, `dispatch_events`, `orders.shipment_id`); la de viajes (`003`) llega con la historia 2. Fijar el esquema de catálogos desde la primera historia materializa `AD-25` y evita que la historia 2 aplique `003` sin sus referencias; las historias 3 y 4 consumen el esquema ya creado.
- El aislamiento por empresa (`INV-15`) se cumple por despliegue — una instalación por empresa (`AD-1`/D-9), sin columna ni filtro que probar; ninguna cláusula de esta historia lo ejercita y ninguna debe crearlo.
- Riesgo `medium`: lectura y una escritura sobre módulo nuevo; el riesgo alto de la épica vive en la historia 2 (plan, guardado y reservas).
- Verificación extra por concurrencia: dos aperturas simultáneas de `/despacho`, o una lectura y una fusión concurrentes, no crean envíos duplicados ni pedidos huérfanos; la materialización es idempotente por el índice único de coordenadas (`AD-20`).
