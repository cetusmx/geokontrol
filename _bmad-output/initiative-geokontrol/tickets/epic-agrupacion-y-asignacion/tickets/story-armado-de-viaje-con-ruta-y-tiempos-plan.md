---
title: 'Armado de viaje con ruta y tiempos (E02-S2)'
type: feature
ticket: '2'
created: '2026-12-10'
status: done
baseline_revision: 'e233c64078209563b76ea1c9164f62fbc7695939'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/mockups/despacho-supervisor.html
  - _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E02-REQ-06, E02-REQ-09, E02-REQ-10, E02-REQ-11, E02-REQ-12, E02-REQ-13, E02-REQ-14, E02-REQ-15, E02-REQ-16, E02-REQ-17, E02-REQ-18, E02-REQ-19, E02-REQ-20, E02-REQ-21, E02-REQ-22, E02-REQ-28, E02-REQ-36, E02-REQ-41, E02-REQ-52, E02-REQ-53; OKR-1; INV-10, INV-11, INV-12, INV-13, INV-15

**Problem:** La consola lista envíos pero no permite convertirlos en viaje: no hay reserva del armado, ni cálculo de orden y ruta, ni tabla de viajes donde guardar la ruta planeada y sus horas.

**Approach:** Agregar la migración `003` de viajes, paradas y ruta planeada; extender el cliente OSRM con `/trip` y `/route` multiparada; componer el plan en un solo módulo; exponer reservas por `draftId`, cálculo del plan, guardado con unidad y operador, detalle del viaje y catálogos; y llevar el modo de armado a `/despacho`.

## Boundaries & Constraints

**Always:** `INV-10` (ruta planeada aparte y sin reescribir); `INV-11` (solo `apps/api` llama a OSRM); `INV-12` (pines desde `dispatch_shipments.lat/lng`, sin geocodificar); `INV-13` (orden, ETA y duración en el backend); `INV-15` (sin columna de empresa); reserva anclada al envío con índice parcial único; salida editable en el armado.

**Never:** gasolinera, comida, almacén ni viaje solo de carga (historia 4); arranque, anulación, corrección de tripulación, cancelaciones ni tablero (historia 5); ayudantes, disponibilidad de operador, siguiente viaje ni pestaña `Viajes` (historia 3); persistir la vista previa de la historia 1; estimar a mano si OSRM falla; geocodificar o leer `delivery_points` para rutear; añadir dependencias.

## Decisions

- **Salida planeada:** se propone con la hora actual y se corrige dentro del armado. Corregir la salida de un viaje ya `asignado` pertenece a la historia 5 (`E02-REQ-23`).
- **Pedido que deja de estar pendiente:** si el mostrador cancela un pedido durante el armado, el guardado se rechaza con `409 SHIPMENT_CHANGED` en vez de asignar un pedido `cancelado`.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E02-REQ-13, E02-REQ-14 | CLIENT | Carga del armado y cálculo | El cliente no calcula; la API usa los pines de `dispatch_shipments` | No error expected |
| E02-REQ-06 | JOINT | Envío con vínculo de entrega conjunta en el armado | La fila de la secuencia lleva `conjunta` | No error expected |
| E02-REQ-09, E02-REQ-10 | PIVOT | Tres envíos, armado desde el segundo, orden propuesto | El pivote entra y OSRM devuelve el orden; no se fuerza primero | No error expected |
| E02-REQ-11 | MANUAL | Reordenar a mano y agregar otro envío | La secuencia manual se conserva; el nuevo entra al final | No error expected |
| E02-REQ-20, E02-REQ-21 | RESERVE | Envío propio, envío de otro supervisor; guardar con uno ajeno | Propio reservado; ajeno nombrado y fuera | `200` con `conflicts[]`; `409 SHIPMENT_RESERVED` al guardar |
| E02-REQ-52, E02-REQ-53 | EXPIRE | Armado sin acciones por el plazo | Reservas liberadas y secuencia en pantalla | «Retomar» reserva solo lo libre |
| E02-REQ-22 | OSRM_DOWN | OSRM detenido o timeout al planear o guardar | Nada se guarda; secuencia conservada | `409 ROUTE_UNAVAILABLE` |
| E02-REQ-12, 17, 18, 19 | COMPOSE | Guardado con tres paradas y salida corregida | Duración = tramos + servicio; ETA por parada; regreso al centro | No error expected |
| E02-REQ-15, E02-REQ-16 | ROUTE_SAVED | Guardado exitoso | `trip_planned_routes` v1 con geometría y tramos; nada de trayectoria real | No error expected |
| E02-REQ-28, 36, 41 | SAVE | Guardar con unidad y operador; sin operador | Pedidos `asignado` con evento, viaje consultable; sin tripulación, rechazo | `400 TRIP_CREW_INCOMPLETE` |
| E02-REQ-28 | ORDER_CHANGED | Pedido cancelado desde mostrador durante el armado | Nada se guarda; ninguna parada queda vacía | `409 SHIPMENT_CHANGED` |
| OKR-1 | DOUBLE_SAVE | Guardar dos veces el mismo `draftId` | Un viaje, ruta v1 intacta, cero reservas activas | `409 DRAFT_EXPIRED` |

</frozen-after-approval>

## Code Map

- `infra/migrations/202612090001..0002` -- molde `dbmate`, `uuidv7()`, `NUMERIC(9,6)`, índices parciales; la `003` sigue ese patrón.
- `apps/api/src/dispatch/shipments.ts` (L86-161, L199-334) -- materialización y `loadShipments`; reutilizar `ShipmentRecord`.
- `apps/api/src/dispatch/shipment-routes.ts` (L36-163) -- rutas absolutas, `config.roles`, `withTransaction`; el módulo nuevo las acompaña.
- `apps/api/src/routing/osrm-client.ts` (L71-228) -- `createOsrmClient` y doble inyectable; añadir `plan()`.
- `apps/api/src/db.ts` (L11-27), `apps/api/src/auth/plugin.ts` -- transacción y sesión.
- `packages/core/src/schemas.ts` (L592-632), `errors.ts` (L34-39) -- sección de despacho y códigos existentes.
- `apps/api/test/dispatch.test.ts`, `api.integration.test.ts` (L43-51), `infra.test.ts` (L83-130) -- dobles, `MIGRATION_FILES` y aserciones.
- `apps/web/src/pages/DispatchPage.tsx` (L92-228, L401-413, L435-1019) -- `resolveCssColor`, mapa de respaldo, `colorFor`, `listSeqRef`/`routeSeqRef` y vista previa.
- `apps/web/src/lib/api.ts` (L283-320), `styles/tokens.css` (L25-70) -- métodos y tokens.
- `apps/web/test/dispatch.test.tsx` (L520-590) -- doble de `fetch`, `vi.doMock` de Google, `shipment-route-polyline`/`gm-polyline`.

## Tasks & Acceptance

**Execution:**
- [x] `infra/migrations/202612090003_dispatch_trips.sql` -- `trips` (folio único por fecha, parcial de unidad abierta, `CHECK` de arranque), `trip_assistants` (PK, `UNIQUE (trip_id,position)`, `CHECK 1..5`), `trip_stops` (secuencia diferida, `stop_type`, coherencia por tipo, `CHECK` de coordenadas salvo comida), `trip_stop_orders` y `trip_planned_routes` (versión, `is_current`), reversibles -- `AD-21`/`AD-23`.
- [x] `packages/core/src/schemas.ts`, `errors.ts` -- DTOs de plan, parada, tripulación, viaje y catálogos; evento `assigned`; errores `TRIP_*`, `STOP_TYPE_INVALID_FOR_TRIP`, `DRAFT_EXPIRED`, `ROUTE_UNAVAILABLE`, `SHIPMENT_CHANGED`.
- [x] `apps/api/src/routing/osrm-client.ts` -- `plan()` con `/trip` (`roundtrip=true&source=first`, sin `destination`) y `/route` manual; lee `trips[0]` o `routes[0]`, mapea `NoTrips`/`NoRoute` y `TooBig`/`Invalid*`, y arma `radiuses` uno por coordenada.
- [x] `apps/api/src/dispatch/plan.ts` -- composición única: tramos con extremo `center`, servicio por entrega, ETA acumulada desde `departureAt` y regreso; Σ tramos + servicio = duración -- `AD-27`.
- [x] `apps/api/src/dispatch/reservations.ts` -- reservar con `ON CONFLICT DO NOTHING` y clasificación, adoptar la reserva propia de otro `draftId`, extender y barrer vencidas -- `AD-24`.
- [x] `apps/api/src/dispatch/trips.ts` -- guardado transaccional con orden de bloqueo (advisory lock del folio → reservas por `shipment_id` → pedidos por `id`), revalidación de `capturado`, paradas, pedidos a `asignado` con auditoría, ruta v1, liberación de reservas y detalle.
- [x] `apps/api/src/dispatch/trip-routes.ts`, `catalog-routes.ts` + `app.ts` -- reservas (`POST`/`DELETE`), `POST /drafts/:draftId/plan`, `POST /trips`, `GET /trips/:id` y `GET /catalogs`.
- [x] `apps/api/test/dispatch-trips.test.ts` + `api.integration.test.ts`, `infra.test.ts` -- doble de `Pool`; PostgreSQL real para folio, índice de unidad, orden de bloqueo, doble guardado, pedido cancelado y migración `003`.
- [x] `apps/web/src/lib/{api,datetime,draft-id}.ts` -- métodos nuevos; `formatClock`/`formatDuration`/`wallClockToIso` con `APP_TIMEZONE`; generador uuidv7 con `crypto.getRandomValues`.
- [x] `apps/web/src/pages/dispatch/{ArmadoPanel,SequenceList,ReservationCountdown,CrewBlock}.tsx` -- modo armado renderizado desde `plan.stops`, agregar con reserva, reordenar con arrastre y flechas, totales, tripulación, contador y guardado/retomar -- `E02-REQ-06..22, 28, 36, 41, 52, 53`.
- [x] `apps/web/src/pages/dispatch/PlanMap.tsx` + integración en `DispatchPage.tsx` -- estado de ruta del plan separado del de la vista previa, polilínea por tramo con color hex resuelto, paradas numeradas, encuadre y mapa de respaldo -- `E02-REQ-03`, `E02-REQ-07`.
- [x] `apps/web/test/dispatch.test.tsx` -- armado, conflicto de reserva, reorden, guardado y sus estados, OSRM caído, expiración/retomar, `conjunta` y `dueño` sin acciones.

**Acceptance Criteria:**
- E02-REQ-09: WHEN el supervisor arma desde un envío pivote, el backend shall incluir ese envío en la secuencia.
- E02-REQ-09: WHEN el orden es propuesto, el backend shall ordenar el pivote como cualquier otra parada.
- E02-REQ-10: WHEN el supervisor arma con orden propuesto, el backend shall pedir a OSRM el orden que minimiza la duración del viaje.
- E02-REQ-11: WHEN el supervisor reordena a mano, el backend shall conservar esa secuencia en el cálculo y en las altas siguientes.
- E02-REQ-12: WHEN el backend calcula la ruta planeada, shall cerrar la secuencia con el regreso al centro de distribución.
- E02-REQ-13: El backend shall calcular el orden, la ruta y el tiempo estimado.
- E02-REQ-13: La UI shall mostrar el orden, la ruta y el tiempo que devolvió el backend.
- E02-REQ-14: El backend shall rutear con las coordenadas guardadas de cada envío, sin geocodificar.
- E02-REQ-15: WHEN el supervisor guarda el viaje, el backend shall guardar la ruta planeada en su propia tabla.
- E02-REQ-16: WHEN el backend guarda la ruta planeada, shall conservar su geometría como corredor de referencia.
- E02-REQ-17: WHEN el backend calcula la ruta planeada, shall sumar la duración de OSRM y el servicio de cada parada.
- E02-REQ-18: El backend shall leer el tiempo de servicio por parada de la configuración de la empresa.
- E02-REQ-18: IF la empresa no fijó el tiempo de servicio, THEN el backend shall usar quince minutos por parada.
- E02-REQ-19: WHEN el supervisor arma el viaje, el sistema shall proponer la hora actual como salida planeada.
- E02-REQ-19: WHILE el armado está abierto, el sistema shall aceptar la salida planeada que corrija el supervisor.
- E02-REQ-19: WHEN el backend guarda la ruta planeada, shall guardar la hora estimada de cada parada.
- E02-REQ-20: WHEN el supervisor agrega un envío, el backend shall reservarlo a su nombre por el plazo de la empresa.
- E02-REQ-20: WHEN el supervisor guarda o descarta el armado, el backend shall liberar sus reservas.
- E02-REQ-21: IF un envío está reservado por otro supervisor, THEN el backend shall devolver el conflicto con el nombre del dueño.
- E02-REQ-21: IF un envío está reservado por otro supervisor, THEN el backend shall mantenerlo fuera del viaje.
- E02-REQ-22: IF OSRM no responde, THEN el backend shall rechazar el guardado con `ROUTE_UNAVAILABLE`.
- E02-REQ-22: IF OSRM no responde, THEN la UI shall conservar la secuencia sin estimar tiempos a mano.
- E02-REQ-28: WHEN el supervisor guarda el viaje, el backend shall pasar sus pedidos a `asignado`.
- E02-REQ-28: WHEN los pedidos pasan a `asignado`, el backend shall registrar el evento con autor y hora.
- E02-REQ-28: WHILE un pedido está en `asignado`, el mostrador shall rechazar su edición.
- E02-REQ-28: IF un pedido del armado dejó de estar `capturado`, THEN el backend shall rechazar el guardado con `SHIPMENT_CHANGED`.
- E02-REQ-36: IF falta la unidad o el operador, THEN el backend shall rechazar el guardado.
- E02-REQ-41: WHEN el supervisor guarda el viaje, el backend shall dejarlo consultable con paradas, orden, ruta y horas.
- E02-REQ-52: El backend shall liberar las reservas de un armado tras veinte minutos sin acciones.
- E02-REQ-52: El backend shall leer el plazo de la reserva de la configuración de la empresa.
- E02-REQ-53: IF la reserva expira, THEN la UI shall conservar la secuencia armada en pantalla.
- E02-REQ-53: WHEN el supervisor retoma un armado vencido, el backend shall reservar solo los envíos que sigan libres.
- E02-REQ-06: WHEN un envío del armado tiene vínculo de entrega conjunta, la UI shall marcarlo en su fila.

## Design Notes

- **OSRM:** `/trip?roundtrip=true&source=first` (OSRM no acepta `destination=first`; con `roundtrip` vuelve solo) y coordenadas `[CD, ...paradas]`; `/route` con `[CD, ...paradas, CD]`. `radiuses` lleva un valor por coordenada (500 en el centro, 2000 en cada parada). `NoTrips`/`NoRoute`/`NoSegment` → `fuera_de_cobertura`; `TooBig`/`Invalid*`/timeout → `ruteo_no_disponible`; tope de 100 coordenadas por request.
- **Tramos y total:** `legs` usa `'center'` como extremo de salida y regreso (N+1 tramos) y debe cumplirse `Σ legs + serviceSeconds = totalDurationSeconds`; la geometría es el corredor `[{lat,lng}]`.
- **Reservas:** la reserva es del supervisor, no del `draftId`; si la fila viva es suya, se adopta al `draftId` actual. `INSERT ... ON CONFLICT ... DO NOTHING` y luego clasificar propia/ajena/vencida para no devolver `500` bajo carrera. `/plan` no escribe: la UI extiende el plazo con `POST /reservations` en cada alta, quita, reorden o cambio de salida (se desvía de `arch` L324, que hacía del cálculo una acción del plazo).
- **Guardado:** el orden de bloqueo evita deadlocks: advisory lock del folio → reservas `FOR UPDATE` ordenadas por `shipment_id` → pedidos `FOR UPDATE` por `id`. Sin reserva activa del draft, `DRAFT_EXPIRED` (cubre el doble guardado aun concurrente). Cualquier pedido no `capturado` → `SHIPMENT_CHANGED`.
- **Unidad ocupada:** el `23505` del índice parcial se captura fuera de la transacción (o con `SAVEPOINT`) para poder devolver `fields.unitCode` y `conflictTripNumber`; no hay `SELECT` previo. Los ids de catálogo se validan como activos antes de insertar.
- **Pivote:** si `pivotShipmentId` no viene en `stops`, se rechaza con `400 VALIDATION_ERROR`; nunca se agrega ni reserva desde el backend.
- **Tipos de parada:** solo `entrega`; `gasolinera`, `comida` y `almacen` → `STOP_TYPE_INVALID_FOR_TRIP` hasta la historia 4.
- **Pines:** `lat/lng` del plan y de `trip_stops` salen de `dispatch_shipments`; `delivery_points` no se lee para rutear (`INV-12`).
- **`activeTrip`:** queda `null`; un envío en viaje deja de estar pendiente y no se lista (su seguimiento es la pestaña `Viajes`, historia 3). `GET /dispatch/trips` (lista) también se difiere a la historia 3.
- **Salida:** se corrige en el armado; editar la de un viaje guardado es de la historia 5. `confirmOperatorBusy` se envía en `false` y la disponibilidad del operador llega con la historia 3.
- **Catálogos:** `GET /dispatch/catalogs` devuelve las cinco listas y los dos parámetros del contrato.
- **Web:** la secuencia se pinta desde `plan.stops` (no desde un array local); al cambiar de modo no se llama a la vista previa del envío y el encuadre usa el plan; horas con `formatClock` en `APP_TIMEZONE`; contador `mm:ss` desde `expiresAt` con `aria-live` y `warn` a 3 min; `Armar viaje` solo para `supervisor` y con centro configurado; `＋ Nuevo viaje` espera a la historia 4.
- **Web, quitar un envío:** se excluye del payload y sigue reservado por el supervisor hasta guardar o descartar, porque el contrato solo libera el armado completo.
- **Web, mapa:** un `Polyline` por tramo con hex resuelto desde `--c1..--c6` (Google no acepta `var()`), re-resuelto al cambiar de tema; ids nuevos `trip-plan-polyline` y `plan-stop-N`, sin tocar `shipment-route-polyline`.
- **Riesgo alto:** la comprobación extra es el doble guardado del mismo `draftId` (un viaje, ruta v1 intacta, cero reservas activas).

## Implementation Notes

- Implementado sobre `e233c64078209563b76ea1c9164f62fbc7695939`: migración `003`, módulo `dispatch/{plan,reservations,trips,trip-routes,catalog-routes}.ts`, `plan()` en el cliente OSRM, DTOs y errores en `core`, y el armado repartido en `apps/web/src/pages/dispatch/` más `lib/{datetime,draft-id,colors}.ts`.
- `GET /dispatch/trips` (lista) se difiere a la historia 3; `activeTrip` queda `null` y un envío en viaje deja de listarse. `confirmOperatorBusy` viaja en `false` hasta la historia 3.
- Los `legs` guardados usan `fromSequence`/`toSequence` internamente y se exponen como `center`/`stop-<n>`, igual que el plan efímero.
- Quitar un envío del armado lo excluye del payload pero conserva su reserva hasta guardar o descartar, porque el contrato solo libera el armado completo.
- `MostradorPage.tsx` recibió las etiquetas de los dos eventos de auditoría nuevos (`assigned`, `assignment_cancelled`).
- Verificación: `core` 15, `api` 38 (+10 con PostgreSQL 18), `web` 41, `pnpm typecheck` y `pnpm build` limpios.
- Riesgos conocidos: OSRM real no estaba disponible, así que `/trip` se verificó con el doble inyectable (parseo de `waypoint_index`/`legs` y `TooBig` sin probar contra un servidor MLD); el arrastre de filas no se ejercita en jsdom, solo las flechas.

## Review Triage Log

Quick lens (`quick`), pass 1. No loopback: every finding was a real defect inside the change and was patched in place.

| Finding | Verdict | Route | Evidence and action |
|---|---|---|---|
| A failed recalculation kept the old plan, so a newly added stop vanished from the sequence while still being saved | high | patch | Confirmed: `plan` survived the error path and the sequence was derived from `plan.stops`. Patched: plan cleared on error and the sequence renders free local stops without ETAs. |
| `Guardar viaje` stayed enabled with `planError` | medium | patch | Confirmed: `disabled` ignored `planError`. Patched; save is disabled while the route is unavailable. |
| Pivot taken by another supervisor left `pivotShipmentId` pointing outside the sequence | medium | patch | Confirmed: only the local variable was nulled, and `preparePlan` rejects a pivot not in `stops`. Patched: pivot state cleared with the row and the card. |
| Plan legs used the client `clientId` while the saved detail used `stop-<n>` | medium | patch | Confirmed at compose/load. Patched: both endpoints describe legs as `center`/`stop-<sequence>`. |
| Reservation inserts followed request order, so opposite orders could deadlock (40P01 → 500) | medium | patch | Confirmed: loop over request ids with no ordering. Patched: ids sorted before insert; the redundant table-wide sweep on every action removed. |
| A `200 Ok` with an unextractable geometry was saved as an empty corridor | medium | patch | Confirmed: geometry was not validated. Patched: `empty_geometry` maps to `ruteo_no_disponible`. |
| OSRM planning failures left no operational trace | medium | patch | Confirmed: `incidentDetail` was discarded and nothing was written. Patched: `osrm_unavailable` incident recorded only for `ruteo_no_disponible`. |
| Saved-trip test compared `operationalDate` against a run-time `TODAY` with a fixed departure | high | patch | Confirmed: it only passed on the day it was written. Patched: expected date derived from the departure in `APP_TIMEZONE`. |
| Stops taken on retake were dropped, never marked, though `ownerNote` was threaded but never assigned | medium | patch | Confirmed: conflict removed the row. Patched: the row stays dimmed with its owner note and is excluded from plan and save. |

Re-verified after the patches: `core` 15, `api` 38 (+10 with PostgreSQL), `web` 41, `pnpm typecheck` and `pnpm build` clean.

## Verification

**Commands:**
- `pnpm --filter @geokontrol/core test` y `pnpm --filter @geokontrol/api test` -- expected: `dispatch-trips.test.ts`, `dispatch.test.ts` e `infra.test.ts` verdes; integración omitida sin `TEST_DATABASE_URL`.
- `pnpm --filter @geokontrol/web test`, `pnpm typecheck`, `pnpm build` -- expected: `dispatch.test.tsx` y `mostrador.test.tsx` verdes, sin errores de tipos ni build.
- `$env:TEST_DATABASE_URL='postgres://…'; pnpm --filter @geokontrol/api test` -- expected: migración `003` reversible, folio, índice de unidad, doble guardado, pedido cancelado y auditoría verdes.

**Registro de ejecución (anotado el 2026-12-28; corridas del 2026-12-10):**
- Ejecutor: sesión de construcción `bmad-build` en local y CI `Build, Typecheck & Test` de GitHub Actions.
- Resultado: local, re-verificado tras parches, con `core` 15, `api` 38 (+10 con PostgreSQL 18) y `web` 41 verdes, `pnpm typecheck` y `pnpm build` limpios; CI en `e162da6`: `success`.
