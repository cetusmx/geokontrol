---
title: 'Consola de despacho (E02-S1)'
type: feature
ticket: '1'
created: '2026-12-09'
status: done
baseline_revision: 'a132081d8367803c9ae2082cd39bf96f7d13621d'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/mockups/despacho-supervisor.html
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E02-REQ-01, E02-REQ-02, E02-REQ-03, E02-REQ-04, E02-REQ-05, E02-REQ-06, E02-REQ-07, E02-REQ-08; INV-15

**Problem:** `/despacho` es el placeholder `RoleShell` y ningún endpoint agrupa envíos: los pedidos `capturado` de E01 no tienen consola que los liste por coordenada, sugiera unir pines a 30 m ni dibuje la ruta al seleccionarlos.

**Approach:** Materializar el envío por coordenada (`dispatch_shipments`, `AD-20`) en las migraciones `001`/`002` y exponer `GET /dispatch/shipments`, `GET /dispatch/shipments/:id/route` y `POST /dispatch/shipments/:id/merge`; montar la consola 40 % listado / 60 % mapa en `/despacho`.

## Boundaries & Constraints

**Always:** `INV-15` (sin columna de empresa); `AD-20` (`UNIQUE (lat,lng)`, materialización idempotente); `INV-10`/`INV-11` (vista previa efímera, OSRM solo desde `apps/api` con `radiuses=500;2000`); `INV-12` (pines de `delivery_lat/lng`); lecturas `supervisor`+`dueno`, escrituras solo `supervisor`; sobre `{ code, message, fields? }`.

**Never:** persistir la geometría de la vista previa; armado, reserva, tripulación, paradas especiales o vida del viaje; `GET /dispatch/catalogs` ni tablas de viajes (historia 2 aplica `003`); color persistido o ligado al cliente; agrupar por `delivery_point_id` o `customer_id`; fusionar pines a más de 30 m; dependencias nuevas; barra lateral ni pestaña `Viajes` (historias 2–3).

## Decisions

- **Fecha de entrega:** «del día» son los envíos con `probable_delivery_date` de hoy y también los de fechas futuras, para poder adelantarlos; «atrasados» son los de entrega anterior aún pendientes.
- **Atrasado manda:** un envío se identifica por coordenada y puede reunir fechas distintas; se lista por su pedido pendiente más antiguo. Si esa fecha es anterior a hoy, va solo a `overdue`, con todas sus fechas.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E02-REQ-01 | HAPPY_PATH | Dos pedidos `capturado` de hoy, misma coordenada | Un envío con `orderCount=2`, `customerCount`, `orders[]`, `counts.today=1` | No error expected |
| E02-REQ-02 | OVERDUE | Envío con entrega de ayer | En `overdue`, plegado al final; `counts.overdue` lo cuenta | No error expected |
| E02-REQ-03 | ROUTE_OK | Envío seleccionado, OSRM responde | `200` `ruta_disponible` con geometría y `durationSeconds`; nada se persiste | No error expected |
| E02-REQ-03 | ROUTE_DOWN | OSRM caído o pin sin cobertura | `200` con resultado nombrado y geometría nula | Listado operativo |
| E02-REQ-04 | MERGE_OK | Par a 30 m | Pedidos al conservado, sobrante eliminado, evento `shipment_merged` con autor y hora | No error expected |
| E02-REQ-04 | MERGE_REJECTS | Pines > 30 m / reservado ajeno / pedidos en viaje / `targetShipmentId = :id` | Ningún pedido cambia de envío | `409 SHIPMENT_MERGE_TOO_FAR` / `SHIPMENT_RESERVED` / `SHIPMENT_MERGE_DIFFERENT_TRIP` / `400 VALIDATION_ERROR` |
| E02-REQ-05 | IDEMPOTENT | Dos aperturas simultáneas; pedido `cancelado` sin envío | Un envío por coordenada, sin huérfanos ni envíos de cancelados | Reintento sin error |
| E02-REQ-06..08 | JOINT_PALETTE | Fusión de dos clientes; pedido `conjunta` | Color del primer envío, segundo cliente en el detalle, etiqueta `conjunta` | No error expected |

</frozen-after-approval>

## Code Map

- `apps/api/src/app.ts` (L121-143) -- plugins por ruta absoluta; añadir `dispatchRoutes`.
- `apps/api/src/commercial/orders-routes.ts` (L919-1016) -- patrón de listado, `counts` y `getTodayInTimezone`.
- `apps/api/src/routing/osrm-client.ts` (L76-226) -- `route()` entrega `outcome`, `etaSeconds`, `distanceMeters`, `routeGeometry`; nunca lanza.
- `apps/api/src/db.ts` (L11-27), `apps/api/src/auth/plugin.ts` -- `withTransaction`, `config.roles`, `request.authUser`.
- `packages/core/src/schemas.ts` (L585), `errors.ts` (L7-35) -- esquemas y códigos junto a los de E01.
- `infra/migrations/` -- patrón `dbmate`: `uuidv7()`, `TIMESTAMPTZ`, `NUMERIC(9,6)`, `CHECK ... IN`, cero `empresa_id`.
- `apps/api/test/{routes,orders,infra}.test.ts`, `api.integration.test.ts` (L43-51, L128-144) -- doble de `Pool`, `MIGRATION_FILES` y las seis versiones ya fijadas.
- `apps/web/src/styles/tokens.css` (L3-49, L64-67), `App.tsx` (L109-120), `lib/api.ts` (L70-280), `pages/MostradorPage.tsx` (L343-486, L538, L1377, L2083-2088) -- tokens, `RoleShell`, `requestJson`, mapa de respaldo y patrón `seqRef`/teclado.
- `apps/web/test/app.test.tsx` (L139) -- afirma hoy el placeholder `Despacho y monitoreo`.

## Tasks & Acceptance

**Execution:**
- [x] `infra/migrations/202612090001_dispatch_catalogs.sql` -- catálogos y los dos tiempos de `company_settings` con auditoría, reversibles -- fija `AD-25`.
- [x] `infra/migrations/202612090002_dispatch_shipments.sql` -- `dispatch_shipments` (`UNIQUE (lat,lng)`, `delivery_point_id` nullable, `created_by`), `dispatch_reservations` (parcial único), `dispatch_events` y `orders.shipment_id`.
- [x] `packages/core/src/schemas.ts`, `errors.ts` -- DTOs de envío con `orders[]`, `earliestDeliveryDate`, `etaSeconds`/`distanceMeters`, `counts` con `today`/`upcoming`/`overdue`; query `date`/`includeOverdue`; respuesta de ruta; fusión; errores `SHIPMENT_*`.
- [x] `apps/api/src/dispatch/{geo,shipments}.ts` -- haversine, `ensureShipmentsForOrders` (solo `capturado`, `ON CONFLICT` + re-`SELECT`, `created_by` de la sesión, punto y fecha del primer pedido por `created_at,id`), listado por fecha de entrega con futuros y atrasados, `suggestedPairs` elegibles para fusión y fusión transaccional -- `E02-REQ-01..08`.
- [x] `apps/api/src/dispatch/shipment-routes.ts` + `app.ts` -- los tres endpoints de `envios`, con `404 SHIPMENT_NOT_FOUND` y `409 DISTRIBUTION_CENTER_NOT_CONFIGURED` en la vista previa.
- [x] `apps/api/test/dispatch.test.ts` + `api.integration.test.ts` e `infra.test.ts` -- doble de `Pool`; fixtures SQL de reserva y pedido `asignado`; índice único, rollback, `down`/`up` y las dos versiones nuevas en `MIGRATION_FILES` y en los mocks de `verifyMigrationsApplied`.
- [x] `apps/web/src/styles/tokens.css`, `apps/web/src/lib/api.ts` -- `--c1..--c6` claro/oscuro del mockup (L17, L26) y los tres métodos (`/dispatch/…` sin `/api/v1`, `signal` opcional).
- [x] `apps/web/src/pages/DispatchPage.tsx` -- consola: pestaña `Envíos (n)` con `role="tab"`, secciones `Hoy`/`Próximos` y `Atrasados` plegada con `aria-expanded`, fila con color, folios mono, dirección, distancia, etiquetas (`n pedidos`, `conjunta`, `30 m`), detalle de clientes por envío, tarjeta `Unir en una parada`/`Mantener separados` descartable en sesión, estados de carga/vacío/error, banner de centro sin configurar y vista previa con `seqRef`+abort -- `E02-REQ-01..08`.
- [x] `apps/web/src/pages/DispatchPage.tsx` (mapa) -- `APIProvider`/`Polyline`/`AdvancedMarker` con polilínea del envío seleccionado y mapa de respaldo propio para N pines cuando falta la key o falla -- `E02-REQ-03`.
- [x] `apps/web/src/App.tsx`, `apps/web/test/app.test.tsx`, `apps/web/test/dispatch.test.tsx` -- `/despacho` para `supervisor` y `dueno` sin acciones de unión; actualizar la aserción del placeholder y mockear `/dispatch/shipments`, `vi.stubEnv` + `vi.doMock('@vis.gl/react-google-maps')`; cubrir agrupación, futuros, atrasados, sugerencia, fusión, 409 y `dueno`.

**Acceptance Criteria:**
- E02-REQ-01: WHEN el supervisor abre `/despacho`, el backend shall listar los envíos `capturado` agrupados por coordenada, con sus pedidos, su pin y su fecha de entrega más antigua.
- E02-REQ-01: WHEN la pestaña `Envíos` se muestra, la UI shall llevar el conteo de los envíos con entrega de hoy junto al título.
- E02-REQ-01: El backend shall servir las lecturas a `supervisor` y `dueno` únicamente y escribir solo con `supervisor`; el vendedor recibe `403`.
- E02-REQ-01: IF el `dueno` abre `/despacho`, THEN la UI shall mostrar la consola sin la acción de unir envíos.
- E02-REQ-02: IF existe un envío cuya entrega pendiente más antigua es anterior a hoy, THEN la UI shall mostrarlo plegado al final con su conteo.
- E02-REQ-03: WHEN el supervisor selecciona un envío, el mapa shall dibujar la ruta del centro de distribución a su pin.
- E02-REQ-03: WHEN la ruta se dibuja, el backend shall devolverla como geometría efímera sin persistirla.
- E02-REQ-03: IF OSRM no responde o el pin queda fuera de cobertura, THEN el backend shall responder con el resultado nombrado y geometría nula.
- E02-REQ-04: WHEN dos pines quedan a 30 m o menos, el backend shall proponer el par en `suggestedPairs` sin unirlo.
- E02-REQ-04: WHEN el supervisor confirma la sugerencia, el backend shall reasignar los pedidos al envío conservado y eliminar el sobrante.
- E02-REQ-04: WHEN dos envíos se fusionan, el backend shall registrar el acto con autor y hora en la bitácora.
- E02-REQ-04: IF el supervisor mantiene separados el par, THEN la UI shall descartar la sugerencia sin escribir nada, también tras recargar el listado.
- E02-REQ-05: El backend shall agrupar por coordenada persistida, nunca por cliente ni punto de entrega.
- E02-REQ-05: WHEN el despacho lee o escribe, el backend shall materializar los envíos faltantes de forma idempotente, sin materializar pedidos `cancelado`.
- E02-REQ-05: IF dos clientes comparten coordenada, THEN el backend shall listarlos en un solo envío.
- E02-REQ-06: WHEN un envío tiene vínculo de entrega conjunta, la UI shall marcarlo en la fila con su etiqueta.
- E02-REQ-07: WHEN la consola asigna color, la UI shall tomarlo de una paleta fija de seis, sin persistirlo ni derivarlo del cliente.
- E02-REQ-07: WHILE el despacho está abierto, la UI shall conservar el color por envío entre listado y mapa, también tras fusionar.
- E02-REQ-08: IF un envío reúne dos clientes, THEN la UI shall pintarlo con el color del primer envío y listar el segundo aparte en su detalle.
- E02-REQ-01: WHILE el listado carga, la UI shall mostrar esqueletos; IF no hay envíos, THEN shall explicarlo y ofrecer `Ver atrasados`; IF falla, THEN shall mostrar el error y `Reintentar`.
- E02-REQ-01: IF el centro de distribución no está configurado, THEN la UI shall avisarlo y deshabilitar la vista previa de ruta.

## Review Triage Log

Quick lens (`quick`), pass 1. No loopback: every finding was a real defect inside the change and was patched in place.

| Finding | Verdict | Route | Evidence and action |
|---|---|---|---|
| Google Maps branch drew only the CD and the selected pin, without palette colors (`E02-REQ-07`) | high | patch | Confirmed at `DispatchPage.tsx`: `AdvancedMarker` only for `mapCenter` and `selected`, so the per-shipment color never reached the real map. Patched: one color-filled marker per shipment with the selected one ringed. |
| Google map never reframed on selection or route (`E02-REQ-03`) | medium | patch | Confirmed: uncontrolled `defaultCenter`/`defaultZoom={11}`; at ~100 km a pin and its polyline fall outside the viewport. Patched with a `useMap` fitter over center, selected pin and geometry. |
| Route polyline used the hardcoded day `#0B4F8A` over the night map | low | patch | Confirmed: literal color ignores `--primary` (`tokens.css:40`). Patched with `resolveCssColor('--primary')` and a literal fallback. |
| `Próximos` rows never showed their delivery date | medium | patch | Confirmed: `showDeliveryDate` was passed only from the overdue list, so future dates were indistinguishable. Patched. |
| `today` memoized once at mount, so a console open across midnight splits `Hoy`/`Próximos` wrong | medium | patch | Confirmed: `useMemo(..., [])` against a server partition computed per request. Patched: `referenceDate` recomputed on every successful load. |
| Merge compared `distanceMeters`, already rounded, so 30.4 m passed the 30 m rule | low | patch | Confirmed: `geo.ts` rounds before the `> 30` check. Patched: unrounded `haversineMeters` decides; rounding stays for the DTO and payload. |
| Uppercase UUIDs answered `404` and slipped past the self-merge guard | medium | patch | Confirmed: raw `===` against lowercase ids returned by `pg` while the schemas accept uppercase. Patched: ids normalized before comparing. |
| `suggestedPairs` could point to shipments absent with `includeOverdue=false` | low | patch | Confirmed: pairs computed from all records before `overdue` was emptied. Patched: pairs filtered to the returned lists. |

Re-verified after the patches: `core` 15, `api` 26 (+9 with PostgreSQL), `web` 33 twice, `pnpm typecheck` and `pnpm build` clean.

## Design Notes

- **Partición del listado:** `items` = envíos con entrega pendiente más antigua `>= today` (hoy y futuros, ordenados por fecha); `overdue` = `< today`; `counts` con `today`, `upcoming` y `overdue`. `date` mueve el «hoy» de referencia y `includeOverdue=false` omite el grupo.
- **DTO ampliado sobre el contrato:** `DispatchShipment` gana `orders: ShipmentOrderRef[]`, `earliestDeliveryDate`, `etaSeconds`, `distanceMeters` y `counts.upcoming`; `contract.yaml` debe reflejarlo. Sin folio, cliente y dirección no se puede pintar la fila del mockup (L237-249).
- **Fusión:** `:id` conserva y `targetShipmentId` se absorbe; rechaza la auto-fusión; el pin y el `delivery_point_id` del conservado mandan en la vista previa (los absorbidos quedan a ≤30 m). Elegibilidad = misma regla que la sugerencia: sin reserva ajena y sin pedidos `asignado`/`cancelacion_solicitada`.
- **Concurrencia:** tras `ON CONFLICT (lat,lng) DO NOTHING` hay que releer con `SELECT`, o dos aperturas simultáneas dejan pedidos huérfanos. La materialización disparada por el `dueno` es el efecto documentado de `AD-20`, no una escritura del despacho.
- **Color:** índices `0..5` sobre `--c1..--c6`, asignados en el orden estable de la primera carga y guardados en un `Map`; la fusión fija el color del conservado y libera el del absorbido.
- **Vista previa:** no escribe incidentes ni rutas. `activeTrip` va `null` y `reservation` vacía hasta la historia 2, pero los tags se renderizan condicionalmente desde ahora.
- **Diferido:** sidebar colapsable y pestaña `Viajes` (historias 2–3); el armado no se maqueta.

## Implementation Notes

- Implementado sobre `a132081d8367803c9ae2082cd39bf96f7d13621d` por el subagente de step-03; dos migraciones (`001`, `002`), módulo `apps/api/src/dispatch/`, DTOs y errores en `core`, consola en `apps/web/src/pages/DispatchPage.tsx` y pruebas en API, web e infraestructura.
- `activeTrip` se sirve `null` y `reservation` se lee de `dispatch_reservations` (nadie la escribe hasta la historia 2). No se creó la migración `003` ni `GET /dispatch/catalogs`, conforme al alcance.
- `contract.yaml` se actualizó con `orders[]`, `earliestDeliveryDate`, `etaSeconds`, `distanceMeters`, `probableDeliveryDate` en `ShipmentOrderRef` y `counts.upcoming`, porque el contrato definía los DTOs pero no los enlazaba.
- Se añadió un botón `Actualizar` en el pie del listado para poder comprobar que `Mantener separados` sobrevive a una recarga del listado sin escribir nada.
- Corrección tras revisar el diff: el mapa de respaldo encuadra ahora centro, pines y polilínea con una escala calculada; antes usaba una escala fija de ±0.08/±0.1 y los pines de un radio de ~100 km caían en el borde.
- Corrección tras la auditoría de matriz: la suite real de PostgreSQL añade dos aperturas simultáneas de `GET /dispatch/shipments` y comprueba que la coordenada produce un solo envío y ningún pedido huérfano (`E02-REQ-05`).
- Estabilización de pruebas ajenas al cambio: `apps/web/vitest.config.ts` sube `testTimeout` a 15 s y `mostrador.test.tsx` espera el estado `pending` antes de leer la tarjeta de resultado. La suite web fallaba 1 de cada 3 corridas en dos pruebas de E01 por tiempos; tras el ajuste quedó 4/4 verde.

## Verification

**Commands:**
- `pnpm --filter @geokontrol/core test` y `pnpm --filter @geokontrol/api test` -- expected: `dispatch.test.ts` e `infra.test.ts` verdes; integración omitida sin `TEST_DATABASE_URL`.
- `pnpm --filter @geokontrol/web test`, `pnpm typecheck`, `pnpm build` -- expected: `dispatch.test.tsx`, `app.test.tsx` y `mostrador.test.tsx` verdes; sin errores.
- `$env:TEST_DATABASE_URL='postgres://…'; pnpm --filter @geokontrol/api test` -- expected: `down`/`up` de las dos migraciones, índice único, rollback y fusión con fixtures verdes.

**Registro de ejecución (anotado el 2026-12-28; corridas del 2026-12-09/10):**
- Ejecutor: subagente `step-03` de la sesión de construcción `bmad-build` en local y CI `Build, Typecheck & Test` de GitHub Actions.
- Resultado: local, re-verificado tras parches, con `core` 15, `api` 26 (+9 con PostgreSQL 18) y `web` 33 (dos corridas) verdes, `pnpm typecheck` y `pnpm build` limpios; CI en `2fcb271`: `success`.
