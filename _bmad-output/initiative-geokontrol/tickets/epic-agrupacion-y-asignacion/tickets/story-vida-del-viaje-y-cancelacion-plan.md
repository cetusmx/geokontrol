---
title: 'Vida del viaje y cancelación (E02-S5)'
type: feature
ticket: '5'
created: '2026-12-10'
status: done
baseline_revision: 'b3ae737dcac3dcf37a674637e2db24e5e205fae4'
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
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E02-REQ-23, E02-REQ-24, E02-REQ-25, E02-REQ-26, E02-REQ-27, E02-REQ-29, E02-REQ-30, E02-REQ-43, E02-REQ-44, E02-REQ-45, E02-REQ-46, E02-REQ-54; INV-3, INV-15, INV-19

**Problem:** El viaje guardado no se puede operar: falta el listado del día, no se editan sus paradas, no hay forma de registrar la salida, corregir la tripulación ni anularlo, una cancelación solicitada nunca se concluye y nadie la avisa; `dispatch_events` nunca recibe `trip_started`, `crew_corrected`, `trip_cancelled` ni `cancellation_concluded`, `assignment_cancelled` no se escribe jamás y no existe tablero de despacho ni costura de arranque por telemetría.

**Approach:** Seis rutas nuevas sobre el viaje guardado (listar, editar paradas y orden, corregir tripulación, arrancar, anular, concluir cancelación) más el tablero derivado al leer y la costura interna `start-by-unit` con token; en la web, pestaña `Viajes` con detalle bajo la fila, franja de avisos por sondeo de 30 s y las acciones que cada estado permite.

## Boundaries & Constraints

**Always:** `INV-3` (la salida manual guarda autor y hora y deja `trip_started`), `INV-15` (ninguna tabla lleva columna de empresa), `INV-19` (la unidad del viaje es inmutable; la corrección es de personas y deja bitácora con valores anteriores y nuevos). Orden, ruta, horas y ETA se calculan solo en el backend (`INV-11`, `INV-13`, AD-27) y la UI muestra lo recibido. La ruta planeada sigue append-only y versionada: editar o concluir inserta versión `v+1` y apaga `is_current` de la anterior (AD-23, `INV-10`). Con el viaje `en_curso` el plan no se reescribe (decisión del dueño, 2026-12-09). El tablero se lee por sondeo de 30 s y el aviso de viaje sin arrancar se deriva en la consulta, sin fila propia ni cron (AD-26). Toda escritura sobre el viaje bloquea su fila (`FOR UPDATE`) y revalida el estado dentro de la transacción.

**Never:** Cerrar el viaje (`cerrado` es de `E05`); capturar telemetría, posición viva, corredor o alertas de demora (`E05`); ejecutar la entrega o la firma (`E03`); administrar catálogos (`E09`); combustible (`E04`); migraciones nuevas (solo se suma `INTERNAL_API_TOKEN` a `.env.example` y a `infra/docker-compose.yml`); canal de tiempo real; recalcular a mano o geocodificar; tocar la edición del mostrador.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E02-REQ-23 | SAVED_STOPS | Viaje `asignado`; paradas nuevas u orden nuevo, con los envíos que ya estaban | Plan recalculado, versión `v+1` vigente y la anterior conservada; `stops_updated` con autor y hora | No error expected |
| E02-REQ-23 | DEPARTURE_MOVED | `departureAt` nuevo sin tocar paradas | `planned_departure_at` y todas las horas corridas desde la salida nueva | No error expected |
| E02-REQ-23 | STOPS_LOCKED | `PATCH /stops` con viaje `en_curso`, `cerrado` o `cancelado` | Nada se escribe | `409 TRIP_NOT_EDITABLE_IN_STATUS` |
| E02-REQ-23 | ADD_PENDING_ONLY | Parada con un envío nuevo cuyos pedidos ya no están `capturado` | Nada se escribe; el viaje queda como estaba | `409 SHIPMENT_CHANGED` |
| E02-REQ-23 | REMOVE_PENDING_REQUEST | Quitar un envío cuyo pedido está en `cancelacion_solicitada` | Nada se escribe; la solicitud se concluye desde el tablero | `409 SHIPMENT_CHANGED` |
| E02-REQ-23 | STOPS_ROUTE_DOWN | OSRM caído al recalcular la edición | Nada se escribe | `409 ROUTE_UNAVAILABLE` |
| E02-REQ-23 | STOPS_SEQUENCE | Secuencia duplicada que viola el índice de paradas | Nada se escribe | `409 STOP_SEQUENCE_CONFLICT` |
| E02-REQ-24 | DEPART_MANUAL | `POST /depart` con viaje `asignado` | `en_curso`, `started_at`, `start_source=manual`, autor y hora; `trip_started` | No error expected |
| E02-REQ-24 | DEPART_AGAIN | `POST /depart` con viaje `en_curso` o `cerrado` | Nada se escribe | `409 TRIP_NOT_STARTABLE` |
| E02-REQ-24 | START_BY_UNIT | Token válido; unidad con viaje `asignado` | `en_curso` con `start_source=telemetria` y la hora recibida; `started:true` | No error expected |
| E02-REQ-24 | START_BY_UNIT_REPEAT | Segunda llamada para la unidad | Mismo viaje, `started:false`, sin escritura | No error expected |
| E02-REQ-24 | START_BY_UNIT_NONE | Unidad sin viaje abierto | `{trip:null, started:false}`, sin escritura | No error expected |
| INV-3 | INTERNAL_TOKEN | Sin cabecera, token errado, o `INTERNAL_API_TOKEN` sin configurar | Nada se escribe | `401 UNAUTHORIZED` |
| E02-REQ-26 | CREW_FIXED | Operador y ayudantes nuevos con `asignado` y con `en_curso` | Bitácora `crew_corrected` con anteriores, nuevos, autor y hora | No error expected |
| E02-REQ-26 | CREW_UNIT | `unitId` presente y distinto | Nada se escribe | `409 TRIP_UNIT_IMMUTABLE` |
| E02-REQ-27 | CREW_CLOSED | Corrección con viaje `cerrado` o `cancelado` | Nada se escribe | `409 TRIP_NOT_EDITABLE_IN_STATUS` |
| E02-REQ-29 | CANCEL_OK | `POST /cancel` con viaje `asignado` y motivo | `cancelado` con autor, hora y motivo; pedidos a `capturado`; unidad y operador libres | No error expected |
| E02-REQ-29 | CANCEL_PENDING | Un pedido del viaje en `cancelacion_solicitada` | Ese pedido queda `cancelado` y su aviso `resolved`; los demás vuelven a `capturado` | No error expected |
| E02-REQ-30 | CANCEL_STARTED | Anulación con `en_curso` o `cerrado` | Nada se escribe | `409 TRIP_NOT_CANCELLABLE` |
| E02-REQ-43 | BOARD_PENDING | Aviso `pending` de tipo `cancellation_requested` de un pedido en viaje abierto | Fila en `pendingCancellations[]` con viaje, folio, cliente y motivo | No error expected |
| E02-REQ-54 | BOARD_NOT_STARTED | Viaje `asignado` 21 min pasado su `planned_departure_at` | Fila en `notStarted[]` con unidad, operador y minutos de atraso | No error expected |
| E02-REQ-44 | CONCLUDE_ASSIGNED | Concluir cancelación con viaje `asignado` | Pedido fuera, parada eliminada si queda vacía y ruta `v+1` con horas corridas | No error expected |
| E02-REQ-44 | CONCLUDE_IN_PROGRESS | Concluir cancelación con viaje `en_curso` | Pedido fuera y parada eliminada; la ruta vigente y las secuencias restantes quedan como estaban | No error expected |
| E02-REQ-44 | CONCLUDE_STALE | Pedido ya no en `cancelacion_solicitada` | Nada se escribe | `409 SHIPMENT_CHANGED` |
| E02-REQ-44 | CONCLUDE_ROUTE_DOWN | OSRM caído con viaje `asignado` | Nada se escribe | `409 ROUTE_UNAVAILABLE` |
| E02-REQ-44 | CONCLUDE_FOREIGN | Pedido que no pertenece a este viaje | Nada se escribe | `404 ORDER_NOT_IN_TRIP` |
| E02-REQ-44 | CONCLUDE_CLOSED | Concluir con viaje `cerrado` o `cancelado` | Nada se escribe | `409 TRIP_NOT_EDITABLE_IN_STATUS` |
| E02-REQ-45 | CONCLUDE_ORDER | Retiro confirmado | Pedido `cancelado` con autor y hora; aviso `resolved` con autor y hora | No error expected |
| E02-REQ-46 | LAST_STOP | La cancelación deja sin paradas un viaje `asignado` | Viaje `cancelado` con autor y hora; unidad y operador libres | No error expected |
| E02-REQ-46 | LAST_STOP_IN_PROGRESS | La cancelación deja sin paradas un viaje `en_curso` | El viaje sigue `en_curso` sin paradas y lo cierra `E05`; no se anula | No error expected |

## Decisions

- **Registrar la salida desde la web:** el `detail-drawer` de un viaje `asignado` suma una cuarta acción `Registrar salida`, que guarda autor y hora y deja `trip_started`; es una enmienda a `EXPERIENCE.md:55` y al mockup (dueño, 2026-12-10).
- **Pedidos que salen del viaje al editar:** vuelven a `capturado` con auditoría `assignment_cancelled` y el mostrador recupera su edición, salvo el pedido con solicitud de cancelación pendiente, que no se puede quitar desde la edición (dueño, 2026-12-10).
- **Estado vacío de `Viajes`:** sin botón `＋ Nuevo viaje`, contra `EXPERIENCE.md:67`; dice `Sin viajes del día` y remite a `Envíos`, donde vive el único arranque sin pivote (dueño, 2026-12-10).
- **Viaje que se queda sin paradas:** se anula solo cuando está `asignado`; con `en_curso` no se anula —la anulación tras el arranque está prohibida por `E02-REQ-30`— y el viaje queda abierto sin paradas para que `E05` lo cierre (dueño, 2026-12-10).

</frozen-after-approval>

## Code Map

- `packages/core/src/schemas.ts` -- `TripStopSchema:892` suma `shipmentIds: uuid[]` (con `DISTINCT`, sin nulos). Nuevos: `TripListQuerySchema`, `TripListResponseSchema` (`{items, counts:{total}, nextCursor}`), `UpdateTripStopsRequestSchema` (reusa `PlanStopInputSchema:820`), `UpdateTripCrewRequestSchema`, `DepartTripRequestSchema`, `CancelTripRequestSchema` (`reason` opcional), `ConcludeCancellationRequestSchema`, `DispatchBoardPendingNoticeSchema = BoardNoticeSchema:559 + {tripId, tripNumber}`, `DispatchBoardDerivedNoticeSchema` (`kind:'trip_not_started'`, `tripId`, `tripNumber`, `unitCode`, `operatorFullName`, `plannedDepartureAt`, `minutesLate`), `DispatchBoardSchema` (`pendingCancellations`, `notStarted`, `serverTime`), `StartByUnitRequestSchema/ResponseSchema`. `DISPATCH_EVENT_TYPES:743` ya trae `crew_corrected`, `trip_started`, `trip_cancelled`, `cancellation_concluded`; `stops_updated` y `reordered` también.
- `packages/core/src/errors.ts` -- Todos los códigos ya existen: `TRIP_NOT_FOUND:39` (404), `TRIP_UNIT_IMMUTABLE:40`, `TRIP_NOT_EDITABLE_IN_STATUS:43`, `TRIP_NOT_STARTABLE:44`, `TRIP_NOT_CANCELLABLE:45`, `ORDER_NOT_IN_TRIP:52`, `ROUTE_UNAVAILABLE:53`, `SHIPMENT_CHANGED:51`, `STOP_SEQUENCE_CONFLICT:50`, `UNAUTHORIZED:9`. No se agrega ninguno.
- `apps/api/src/dispatch/trips.ts` -- `preparePlan:599`, `planFromInputs:645`, `computeTripPlan:702`, `loadTripDetail:1041`, `loadTripRow:955`, `loadCurrentRoute:988`, `saveTrip:1215`, `withTransaction`, `formatTripFolio`. El `INSERT` de ruta (`:1511-1517`) fija `version=1` y los tramos se mapean en `:1497-1509`: ambos se extraen a `insertRouteVersion` y `saveTrip` también lo usa. `loadTripDetail:1063-1145` suma `shipmentIds` por parada. Guardián de pedidos de `saveTrip:1305-1333` como referencia: en la edición acepta `asignado` solo para pedidos ligados a este viaje.
- `apps/api/src/dispatch/order-ids.ts` (nuevo, opcional) -- helper `ordersOfTrip(client, tripId)` y `ordersByShipment` compartidos por la edición, la anulación y la conclusión; si cabe en `trips.ts`, no se crea.
- `apps/api/src/dispatch/board.ts` (nuevo) -- `loadDispatchBoard(client, now)`: avisos `pending` de `cancellation_requested` unidos a `trip_stop_orders`/`trip_stops`/`trips` abiertos, y viajes `asignado` con `planned_departure_at + 20 min < now`. Único lugar de AD-26.
- `apps/api/src/dispatch/trip-routes.ts` -- `GET /dispatch/trips:361` del contrato, `PATCH /trips/:id/stops:371`, `PATCH /trips/:id/crew:380`, `POST /trips/:id/depart:388`, `POST /trips/:id/cancel:396`, `POST /trips/:id/conclude-cancellation:405`, `GET /dispatch/board:418`, `POST /internal/dispatch/trips/start-by-unit:425`. Patrón en `:105-160`.
- `apps/api/src/auth/plugin.ts` -- `FastifyContextConfig.auth:13` pasa a `'public' | 'session' | 'internal'`; `AuthPluginOptions:24` suma `internalApiToken?: string`; el hook `:33` responde `401` si el token configurado está vacío y compara longitudes antes de `timingSafeEqual`. `apps/api/src/app.ts:106` lo recibe; `apps/api/src/config.ts:23` y `apps/api/src/server.ts:18` lo leen de `INTERNAL_API_TOKEN`. Documentar en `.env.example:11` e `infra/docker-compose.yml:61`.
- `apps/api/src/notices/board-notices-routes.ts:52` -- solo lectura hoy; nada escribe `resolved`: lo hará la conclusión y la anulación (`resolved_by`/`resolved_at`).
- `apps/api/src/commercial/orders-routes.ts:1374-1433` -- E01 deja el pedido en `cancelacion_solicitada` y el aviso `pending`, y solo lo permite desde `asignado`; no se modifica.
- `apps/web/src/pages/DispatchPage.tsx` -- `mode:62`, `selectedId` y `data` (`:463-506`), `applyPlan:696` (con `reserve`), `handleSave:1209`, `resetArmado:864`, `firstField:122` (`formatApiError` vive en `lib/api.ts:52`), tablist de una sola pestaña (`:1655-1684`), bandas de configuración y aviso guardado (`:1574-1601`, donde entra la franja del despacho), mapa `PlanMap` (`:1968-2043`).
- `apps/web/src/pages/dispatch/` -- `ArmadoPanel.tsx` (reuso con etiqueta de edición), `PlanMap.tsx` (`:12-44` props, `buildPlanMapLegs:78`, `:88-110` exige `stops+1 === legs`; se le suma una geometría opcional), `CrewBlock.tsx` (confirmación en línea), `ReservationCountdown.tsx:33` (patrón de `setInterval` con limpieza). No hay drawer compartido: el de `MostradorPage.tsx:563-581` es el patrón a copiar.
- `apps/web/src/lib/api.ts:83-403` -- `requestJson` y un método por endpoint; `ApiError:38`, `formatApiError:52`.
- `apps/web/test/dispatch.test.tsx:371-522` -- router de `fetch` por sufijo de URL y `calls[]`; constructores `buildTripDetail:320`, `CATALOGS:136-216`, `sequenceRows:945`.
- `apps/api/test/dispatch-trips.test.ts` -- doble de `Pool` por prefijo de SQL (`:298-369`), transacción simulada (`:226-241`), seeds `:1019-1140`, helpers `login/post/setupApp` (`:1144-1323`).
- `apps/api/test/api.integration.test.ts` -- PostgreSQL real (`:56`), alta de usuarios y sesión (`:1682-1715`), `pool.query` directo para fixtures.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/schemas.ts` -- `shipmentIds` en `TripStopSchema` y los diez esquemas nuevos con sus tipos -- el contrato de datos de las siete rutas y del tablero en un solo lugar.
- [x] `apps/api/src/dispatch/trips.ts` -- `insertRouteVersion` (versión `v+1`, `is_current` anterior apagado, tramos mapeados, `23505` de `trip_stops_trip_sequence_key` a `409 STOP_SEQUENCE_CONFLICT`), `loadCurrentRoute` con respaldo a la versión más alta, `shipmentIds` en el detalle y `listTrips`, `updateTripStops`, `updateTripCrew`, `departTrip`, `cancelTrip`, `concludeCancellation`, `startTripByUnit`; cada escritura bloquea el viaje con `FOR UPDATE` -- `E02-REQ-23`..`27`, `29`, `30`, `44`..`46`.
- [x] `apps/api/src/dispatch/board.ts` -- `loadDispatchBoard` con las dos listas derivadas de AD-26 -- `E02-REQ-43`, `E02-REQ-54`.
- [x] `apps/api/src/dispatch/trip-routes.ts` -- registrar las ocho rutas con roles, respuestas y `config.auth='internal'` en la costura -- `E02-REQ-23`..`30`, `43`, `44`, `54`, `INV-3`.
- [x] `apps/api/src/auth/plugin.ts`, `apps/api/src/app.ts`, `apps/api/src/config.ts`, `apps/api/src/server.ts`, `.env.example`, `infra/docker-compose.yml` -- `internalApiToken` opcional y el guardia `internal` con comparación en tiempo constante -- `INV-3`.
- [x] `apps/api/test/dispatch-trips.test.ts` -- ramas del doble para cada SQL nuevo y las filas de la matriz: versión `v+1`, bloqueo por estado, pedidos `asignado` del propio viaje, bitácora de tripulación, anulación con solicitud pendiente, conclusión en `asignado` y `en_curso`, última parada, token y tablero -- toda la matriz.
- [x] `apps/api/test/api.integration.test.ts` -- PostgreSQL real con las diez filas de `Verification` de la historia: edición con versión nueva y envío conservado, salida manual y por costura, `TRIP_UNIT_IMMUTABLE`, anulación con motivo, conclusión con y sin recálculo, aviso resuelto y viaje sin paradas -- las diez filas de `Verification`.
- [x] `apps/web/src/lib/api.ts` -- `listTrips`, `updateTripStops`, `updateTripCrew`, `departTrip`, `cancelTrip`, `concludeCancellation`, `getDispatchBoard` -- superficie del cliente.
- [x] `apps/web/src/pages/dispatch/TripsPanel.tsx` (nuevo) -- listado con píldora de estado (incluye `sin arrancar` y `sin arrancar · pasó la hora`), fila atenuada del `cancelado` con `anulado HH:MM · pedidos devueltos a capturado`, `detail-drawer` bajo la fila con tripulación, paradas y horas, y las acciones por estado con confirmación en línea y campo de motivo al anular -- `E02-REQ-23`..`27`, `29`, `30`, `44`..`46`.
- [x] `apps/web/src/pages/dispatch/BoardStrip.tsx` (nuevo) y el sondeo de 30 s en `DispatchPage.tsx` -- franja no bloqueante con `Atender` y `Abrir viaje`, `role="status"`/región viva, limpieza del intervalo -- `E02-REQ-43`, `E02-REQ-54`.
- [x] `apps/web/src/pages/DispatchPage.tsx` -- pestañas `Envíos`/`Viajes` con conteo, estado de viajes y tablero, mapa del viaje seleccionado y reuso del armado para `Editar paradas` guardando con `PATCH` y sin reservas -- `E02-REQ-23`, `E02-REQ-25`.
- [x] `apps/web/src/pages/dispatch/ArmadoPanel.tsx` y `PlanMap.tsx` -- etiqueta y aviso del armado en modo edición (`Guardar cambios`, sin contador de reserva) y geometría opcional en el mapa para dibujar la ruta planeada aunque falten paradas -- `E02-REQ-23`.
- [x] `apps/web/test/dispatch.test.tsx` -- nuevas ramas del router de `fetch`, pestañas con `Enter`, avisos, drawer por estado, anulación con motivo y confirmación, conclusión de cancelación, edición que guarda por `PATCH` y accesibilidad (foco visible, mono y `tabular-nums`) -- criterios de UI de la historia.

**Acceptance Criteria:**
- E02-REQ-23: WHEN el supervisor abre la pestaña `Viajes`, la UI shall listar los viajes del día con estado, tripulación, paradas y horas.
- E02-REQ-23: WHEN el supervisor abre un viaje `asignado`, la UI shall ofrecer `Editar paradas`, `Corregir tripulación`, `Registrar salida` y `Anular viaje`.
- E02-REQ-23: WHEN el supervisor abre un viaje `en_curso`, la UI shall ofrecer solo `Corregir tripulación`.
- E02-REQ-23: WHEN el supervisor abre un viaje `cerrado` o `cancelado`, la UI shall ofrecer solo lectura y ninguna acción.
- E02-REQ-23: WHEN el supervisor guarda paradas u orden nuevos, el backend shall guardar una versión nueva de la ruta recalculada.
- E02-REQ-23: WHEN el supervisor guarda paradas u orden nuevos, el backend shall conservar la versión anterior de la ruta sin sobrescribirla.
- E02-REQ-23: WHEN el supervisor guarda paradas u orden nuevos, el backend shall escribir `stops_updated` con autor y hora.
- E02-REQ-23: WHEN el supervisor cambia la hora planeada de salida, el backend shall guardar el plan recalculado desde la hora nueva.
- E02-REQ-23: IF el viaje no está `asignado`, THEN el backend shall rechazar la edición de paradas con `TRIP_NOT_EDITABLE_IN_STATUS`.
- E02-REQ-23: IF el ruteo no responde al recalcular, THEN el backend shall rechazar la edición con `ROUTE_UNAVAILABLE`.
- E02-REQ-24: WHEN el supervisor pulsa `Registrar salida`, el backend shall marcar el viaje `en_curso` con `startSource=manual`, autor y hora.
- E02-REQ-24: WHEN el supervisor registra la salida, el backend shall escribir `trip_started` con autor y hora.
- E02-REQ-24: WHEN la costura interna recibe la salida de una unidad con viaje `asignado`, el backend shall marcarlo `en_curso` con `startSource=telemetria`.
- E02-REQ-24: IF la costura interna llega para un viaje ya `en_curso`, THEN el backend shall devolverlo con `started:false` sin escribir.
- E02-REQ-24: IF la costura interna no encuentra viaje abierto para la unidad, THEN el backend shall responder `{trip:null, started:false}` sin escribir.
- E02-REQ-25: WHEN el viaje está `en_curso`, el backend shall rechazar la edición de paradas y de orden.
- E02-REQ-25: WHEN el viaje está `en_curso`, la UI shall mostrar paradas, orden y hora de salida en solo lectura.
- E02-REQ-26: WHILE el viaje está `asignado` o `en_curso`, el backend shall aceptar operador y ayudantes nuevos.
- E02-REQ-26: WHEN el supervisor corrige la tripulación, el backend shall guardar autor, hora, valores anteriores y valores nuevos.
- E02-REQ-26: IF la corrección trae una unidad distinta, THEN el backend shall rechazarla con `TRIP_UNIT_IMMUTABLE`.
- E02-REQ-26: IF el viaje está `cancelado`, THEN el backend shall rechazar la corrección con `TRIP_NOT_EDITABLE_IN_STATUS`.
- E02-REQ-27: IF el viaje está `cerrado`, THEN el backend shall rechazar la corrección aunque la unidad no cambie.
- E02-REQ-29: WHEN el supervisor confirma la anulación con su motivo, el backend shall marcar el viaje `cancelado` con autor, hora y motivo.
- E02-REQ-29: WHEN el viaje se anula, el backend shall devolver a `capturado` cada pedido sin solicitud pendiente.
- E02-REQ-29: WHEN el viaje se anula, el backend shall pasar a `cancelado` el pedido con solicitud pendiente.
- E02-REQ-29: WHEN el viaje se anula, el backend shall marcar resuelto el aviso de ese pedido.
- E02-REQ-29: WHEN el viaje se anula, el backend shall liberar su unidad y su operador para otro viaje del día.
- E02-REQ-29: WHEN el supervisor pulsa `Anular viaje`, la UI shall pedir confirmación y motivo antes de enviar.
- E02-REQ-29: WHEN el viaje queda `cancelado`, la UI shall atenuar su fila con `anulado HH:MM · pedidos devueltos a capturado`.
- E02-REQ-30: IF el viaje está `en_curso` o `cerrado`, THEN el backend shall rechazar la anulación con `TRIP_NOT_CANCELLABLE`.
- E02-REQ-30: IF la anulación se rechaza por arranque, THEN la UI shall mostrar `El viaje ya arrancó: se cierra al regreso` y deshabilitar `Anular viaje`.
- E02-REQ-43: WHEN un pedido asignado pasa a `cancelación solicitada`, el backend shall devolver el aviso en la lectura del tablero con su viaje y su pedido.
- E02-REQ-43: WHILE el despacho está montado, la UI shall refrescar el tablero cada treinta segundos sin recargar la página.
- E02-REQ-43: WHEN la franja muestra una solicitud pendiente, la UI shall ofrecer `Atender` sobre el viaje y el pedido implicados.
- E02-REQ-43: WHEN el aviso aparece con la franja visible, la UI shall anunciarlo en una región viva sin mover el foco.
- E02-REQ-44: WHEN el supervisor confirma el retiro, el backend shall retirar el pedido de su parada.
- E02-REQ-44: WHEN el retiro deja el viaje `asignado`, el backend shall recalcular el orden de las paradas restantes.
- E02-REQ-44: WHEN el retiro recalcula, el backend shall guardar una versión nueva de la ruta con las horas corridas.
- E02-REQ-44: WHEN el supervisor confirma el retiro, el backend shall escribir `cancellation_concluded` con autor, hora y la parada retirada.
- E02-REQ-44: IF el pedido ya no sigue en `cancelación solicitada`, THEN el backend shall rechazar el retiro sin escribir.
- E02-REQ-44: IF el ruteo no responde al recalcular, THEN el backend shall rechazar el retiro con `ROUTE_UNAVAILABLE`.
- E02-REQ-44: WHEN la UI muestra el retiro, shall pedir confirmación antes de guardarlo.
- E02-REQ-45: WHEN el supervisor confirma el retiro, el backend shall pasar el pedido a `cancelado` con autor y hora.
- E02-REQ-45: WHEN el pedido queda `cancelado`, el backend shall marcar el aviso resuelto con autor y hora.
- E02-REQ-46: WHEN el retiro deja una parada sin pedidos, el backend shall eliminarla de la secuencia.
- E02-REQ-46: WHEN el viaje `asignado` recalcula, el backend shall guardar la ruta desde el centro como versión nueva.
- E02-REQ-46: WHEN el viaje `asignado` recalcula, el backend shall correr las horas estimadas de las paradas restantes.
- E02-REQ-46: WHEN el viaje está `en_curso` y se elimina la parada, el backend shall conservar la ruta vigente y las secuencias restantes.
- E02-REQ-46: IF el viaje `asignado` queda sin ninguna parada, THEN el backend shall anularlo con autor y hora.
- E02-REQ-46: IF el viaje `asignado` se anula por quedar sin paradas, THEN el backend shall liberar su unidad y su operador.
- E02-REQ-54: IF un viaje `asignado` excede veinte minutos su salida planeada, THEN el backend shall incluirlo en la lectura del tablero sin escribir fila.
- E02-REQ-54: WHEN la franja muestra ese aviso, la UI shall abrir el viaje en la pestaña `Viajes` al pulsarlo.
- E02-REQ-54: WHEN el aviso aparece, la UI shall mostrarlo sin bloquear el armado ni el mapa.
- E02-REQ-54: WHEN el viaje arranca, la UI shall retirar el aviso en el sondeo siguiente.

## Implementation Notes

- Sin migración: `trips`, `dispatch_events`, `order_board_notices` y `trip_planned_routes` ya tenían todo. `infra/` solo cambió en `.env.example` y `docker-compose.yml` por `INTERNAL_API_TOKEN`.
- `SHIPMENT_ORDER_STATUSES` (core) suma `cancelado`: el detalle del viaje seguía mostrando el pedido cancelado de una parada y el esquema lo rechazaba (500 al serializar). La lista de envíos ya lo filtra.
- `insertRouteVersion` se comparte con `saveTrip` (`version = 1` explícita) y apaga `is_current` de la anterior; `loadCurrentRoute` cae a la versión más alta si la marca no existe.
- Conclusión de cancelación: con el viaje `asignado` se reconstruyen todas las paradas desde el plan nuevo (secuencias contiguas y horarios corridos); con el viaje `en_curso` se borra solo la parada que queda vacía y las secuencias restantes conservan su hueco, así los tramos guardados siguen apuntando a la misma parada. El mapa del viaje dibuja `plannedRoute.geometry` completa con marcadores, no los tramos.
- La edición de paradas no reserva: los envíos nuevos exigen pedidos `capturado` y los retirados vuelven a `capturado`; un pedido con solicitud de cancelación pendiente no se puede retirar desde la edición (`409 SHIPMENT_CHANGED`).
- La anulación por quedar sin paradas solo aplica al viaje `asignado`; con `en_curso` el viaje queda abierto sin paradas y lo cierra `E05` (`E02-REQ-30`).
- `start-by-unit` no escribe `dispatch_events`: `author_id` es `NOT NULL` y no hay persona detrás; deja `started_at` y `start_source='telemetria'` con `started_by NULL`. La salida manual sí deja `trip_started` con autor y hora.
- Enmiendas de UX registradas: `Registrar salida` como cuarta acción del drawer y sin botón `＋ Nuevo viaje` en `Viajes`. Ambas van al `.memlog.md` de la épica.
- Integración contra PostgreSQL **ejecutada** el 2026-12-10 contra un `postgres:18-alpine` desechable: las diez filas de `Verification` quedan verdes en `api.integration.test.ts`.
- Correcciones de la revisión (`quick`, 15 hallazgos): token interno documentado en `.env.example` y compose; catálogos leídos al montar la página; tripulación en solo lectura dentro de «Editando viaje»; estados separados para motivo de anulación y pedido a concluir; edición que reenvía todos los envíos de la parada; tablero acotado al día operativo; huella de paradas/pedidos revalidada en la conclusión; payload de `cancellation_concluded` completo; región viva montada siempre; el drawer relee tras un rechazo y el motivo es obligatorio en la UI.
- Correcciones de la auditoría de tres lentes (bloqueantes): secuencia e identidad de viaje en el drawer; la edición ya no reserva en ninguna interacción (`editingTripIdRef`); forma del viaje validada al editar y al concluir; ocupación del operador comprobada al corregir tripulación; tablero y listado ven los viajes abiertos de días anteriores; la costura no arranca viajes de otro día; la anulación rechaza estados inesperados y bloquea pedidos por id; el mapa del armado manda en modo edición. Seis pruebas nuevas de API y una web cubren token sin configurar, autoría de la salida, costura de otro día, operador ocupado, forma inválida y drawer `en_curso`.
- Cierre de los cuatro pendientes diferidos (2026-12-10): (1) escribí la suite de integración de PostgreSQL con las diez filas de `Verification` y la corrí contra un PostgreSQL 18 desechable, 12 pruebas verdes en dos corridas seguidas; (2) el mapeo `23505` → `409 STOP_SEQUENCE_CONFLICT` se conserva como defensa declarada en el contrato y ahora tiene prueba que lo dispara desde el `COMMIT`; (3) el respaldo de la versión más alta que ya usaba `loadCurrentRoute` pasa al listado con un `LEFT JOIN LATERAL`, el cursor de otro listado responde `400 VALIDATION_ERROR` en vez de una página vacía y el conflicto de huella conserva `TRIP_NOT_EDITABLE_IN_STATUS` con el mensaje «los datos del viaje cambiaron»; (4) la píldora «sin arrancar · pasó la hora» usa el `serverTime` del tablero y ya no el reloj del navegador.

## Plan Change Log

Cierre de los cuatro pendientes diferidos, 2026-12-10, tras la corrida de verificación completa.

| Change | Why |
|---|---|
| `apps/api/test/api.integration.test.ts` — suite `E02-S5` con las diez filas de `Verification` | La tarea estaba destildada por falta de `TEST_DATABASE_URL`. Corrida contra un PostgreSQL 18 desechable: 12 pruebas verdes en dos pasadas seguidas. |
| `apps/api/src/dispatch/trips.ts` — `resolveCursorTripNumber` + `400 VALIDATION_ERROR` en `listTrips` | Un cursor ajeno devolvía página vacía, que el cliente lee como «no hay más» (detalle del DTO diferido). |
| `apps/api/src/dispatch/trips.ts` — `LEFT JOIN LATERAL` con orden `is_current DESC, version DESC` | El listado quedaba en totales cero si faltaba la marca `is_current` mientras el detalle caía a la versión más alta (AD-23). |
| `apps/api/src/dispatch/trips.ts` — mensaje del conflicto de huella en `concludeCancellation` | El código `TRIP_NOT_EDITABLE_IN_STATUS` sigue siendo el declarado en el contrato; el texto ahora dice «los datos del viaje cambiaron» como espera la UI. |
| `apps/web/src/pages/dispatch/TripsPanel.tsx` — `serverTime` del tablero en `statusLabel` | La píldora «sin arrancar · pasó la hora» comparaba con `Date.now()` del navegador. |
| `apps/api/test/dispatch-trips.test.ts` — `failCommitWith` en el doble y tres pruebas nuevas | El mapeo de `23505` quedaba como defensa sin disparador; ahora tiene test, y el doble cubre cursor y respaldo de versión. |
| `apps/web/test/dispatch.test.tsx` — una prueba con el reloj del backend adelantado | Prueba de que la píldora no depende del reloj del navegador. |

Decisión: el conflicto de huella conserva `TRIP_NOT_EDITABLE_IN_STATUS` porque es el código que declara el contrato de la épica y la UI no ramifica por código, solo muestra el mensaje. Si UX necesita distinguir «lo movió otro» de «el viaje ya no está en ese estado», hace falta un código propio en el contrato: es decisión del arquitecto y va con E05.

Decisión: el cursor inválido responde `400 VALIDATION_ERROR` y no un código propio, porque el contrato del listado no declara errores y el cursor es entrada del cliente.

## Review Triage Log

Cierre de los cuatro puntos de visibilidad y paginación, 2026-12-10, tras la auditoría de tres lentes.

| Finding | Verdict | Route | Evidence and action |
|---|---|---|---|
| El sondeo de 30 s no refrescaba lista ni drawer | medium | patch | `DispatchPage.tsx:1270-1287` relee tablero y lista; `TripsPanel` recibe `refreshKey` y relee el detalle abierto (sin interrumpir una corrección en curso). |
| Un fallo de lectura del tablero se veía como «sin avisos» | medium | patch | `BoardStrip.tsx` acepta `error` y `onRetry`; `DispatchPage` guarda `boardError` y lo limpia al leer bien. |
| `Atender` sin drawer cuando el viaje no está en la página cargada | medium | patch | `TripsPanel` sintetiza la fila desde el detalle leído por id y `listTrips` pide 200; la selección ya no se limpia al recargar la lista. |
| La salida editada podía cambiar de día operativo | medium | patch | `trips.ts:2104` valida contra `operational_date` con `409 VALIDATION_ERROR`; la ruta pasa `appTimezone`. |
| La copia de la anulación prometía devolver todos los pedidos | medium | patch | `TripsPanel.tsx:432` distingue el pedido con solicitud pendiente del resto. |

Auditoría de tres lentes (adversarial, casos límite, huecos de verificación), 2026-12-10, sobre el diff completo. 45 hallazgos con solapes: los bloqueantes y los de integridad se corrigieron en esta pasada; el resto queda diferido con entrada propia.

| Finding | Verdict | Route | Evidence and action |
|---|---|---|---|
| El drawer pintaba un viaje y actuaba sobre otro (sin secuencia al leer el detalle) | high | patch | `TripsPanel.tsx:78-106,257`. Secuencia en `loadDetail`, `detail` se limpia al cambiar de viaje y el cuerpo exige `detail.trip.id === trip.id`. |
| Editar paradas creaba reservas fantasma con `draft_id` = viaje | high | patch | `DispatchPage.tsx:526,950-1191`. `editingTripIdRef` apaga `reserve` en todas las llamadas de la edición; el `PATCH` no reserva ni libera nada. |
| Editar o concluir podía dejar el viaje sin entregas (solo comida o almacén) | high | patch | `trips.ts:2100,2655-2700`. `assertTripShape` en la edición y, en la conclusión, un viaje que se queda sin entregas y no es gasolinera única se anula. |
| Corregir tripulación no miraba la ocupación del operador | high | patch | `trips.ts:2333`. `findOpenTrip` con exclusión del propio viaje → `409 TRIP_OPERATOR_BUSY` con folio en `fields`. |
| El tablero y el listado acotados a hoy ocultaban un viaje abierto de ayer con cancelación pendiente | high | patch | `board.ts:44-62`, `trips.ts:1790`. El tablero ya no filtra por día y `listTrips` incluye los viajes abiertos de días anteriores. |
| `start-by-unit` arrancaba un viaje abierto de otro día | high | patch | `trips.ts:2457`. Filtra por el día operativo de `occurredAt`. |
| `cancelTrip` forzaba `capturado` a cualquier pedido que no estuviera en `cancelacion_solicitada` | high | patch | `trips.ts:2530`. Estados inesperados → `409 SHIPMENT_CHANGED`; los pedidos se bloquean por id ascendente como en el guardado. |
| El sondeo de 30 s no refrescaba lista ni drawer | medium | defer | `DispatchPage.tsx:1270-1274`. Entrada en `deferred-work.md`. |
| Un fallo de lectura del tablero se veía como «sin avisos» | medium | defer | `DispatchPage.tsx:1250-1258`. Entrada en `deferred-work.md`. |
| Más de 50 viajes deja `Atender` sin drawer | medium | defer | `TripsPanel.tsx:213`, `trips.ts:1780`. Entrada en `deferred-work.md` (paginación). |
| La salida editada puede cambiar de día operativo | medium | defer | `trips.ts:2254-2267`. Entrada en `deferred-work.md`. |
| La copia de la anulación promete devolver todos los pedidos aunque uno quede `cancelado` | medium | defer | `TripsPanel.tsx:428-430`. Entrada en `deferred-work.md`. |
| El motivo sigue siendo opcional en el contrato | medium | accept | La UI lo exige; el contrato de la épica lo declara opcional. Se deja así para no romper clientes futuros y la decisión queda en el memlog. |
| Inconsistencias de DTO: código del conflicto de huella, respaldo de ruta en el listado y validación del cursor | low | defer | `trips.ts:1800-1805,1830,2686`. Entrada en `deferred-work.md`. |
| El mapa en modo edición seguía mostrando la ruta guardada | medium | patch | `DispatchPage.tsx:2196`. El mapa del armado se evalúa antes que el del viaje. |
| Sin prueba del token sin configurar, de la autoría de la salida, del operador ocupado, de la forma inválida ni del drawer `en_curso` | medium | patch | `dispatch-trips.test.ts` (6 pruebas nuevas) y `dispatch.test.tsx` (1 prueba nueva). |

Quick lens (`quick`), pass 1, build review (1 reviewer, inspection only). 15 findings: 6 high, 7 medium, 1 low, 0 false. Todos verificados y corregidos; sin loopback (ningún intent_gap ni bad_plan).

| Finding | Verdict | Route | Evidence and action |
|---|---|---|---|
| `INTERNAL_API_TOKEN` sin documentar: `.env.example` y `docker-compose.yml` no lo traían y la tarea decía lo contrario | high | patch | `config.ts:43`, `plugin.ts:53-61`. Añadido a `.env.example` y `infra/docker-compose.yml` con la nota de que sin valor la ruta responde 401. |
| La tarea de integración estaba tildada sin pruebas de E02-S5 | medium | defer | No hay `TEST_DATABASE_URL` en esta corrida. Tarea destildada y entrada en `deferred-work.md`. |
| `Corregir tripulación` sin catálogos hasta abrir un armado | high | patch | `TripsPanel.tsx:158`, `DispatchPage.tsx:935`. Los catálogos se leen al montar la página. |
| Cambiar tripulación dentro de «Editando viaje» se descartaba en silencio | high | patch | `ArmadoPanel.tsx:402-416`, `DispatchPage.tsx:1344`. El bloque de tripulación queda deshabilitado en edición, con nota que remite a `Corregir tripulación`. |
| `reason` compartía estado con el pedido a concluir y podía guardar un UUID como motivo | high | patch | `TripsPanel.tsx:68,407,428`. Separados `cancelReason` y `concludeOrderId`. |
| La edición dejaba solo el primer envío de cada parada | high | patch | `DispatchPage.tsx:1281`; `TripStop.shipmentIds`. `LocalStop.shipmentIds` se conserva y `toPayload` los reenvía todos. |
| Tablero sin acotar al día operativo; `Atender` podía seleccionar un viaje no listado | medium | patch | `board.ts:55-124`. Ambas consultas filtran `t.operational_date`; la ruta pasa `appTimezone`. |
| `concludeCancellation` podía pisar una edición concurrente de paradas | high | patch | `trips.ts:2605-2675`. Huella de paradas y pedidos comparada dentro del bloqueo; si cambió, `409 TRIP_NOT_EDITABLE_IN_STATUS`. |
| `cancellation_concluded` no llevaba `erpFolio`, `noticeResolved` ni el vocabulario del plan | medium | patch | `trips.ts:2772`. Payload completado; `recalculation` pasa a `v+1`/`ninguna`. |
| La región viva se montaba junto con su contenido | medium | patch | `BoardStrip.tsx:32`. El contenedor se monta siempre, vacío cuando no hay avisos, con `aria-live`. |
| Tras un rechazo por arranque el drawer seguía mostrando `Anular viaje` | medium | patch | `TripsPanel.tsx:130-136`. Un rechazo relee el detalle; el motivo ahora es obligatorio en la UI. |
| `STOP_SEQUENCE_CONFLICT` no tiene disparador ni prueba | low | defer | `replaceTripStops` asigna `index + 1` y es el único escritor: el índice no puede violarse. El mapeo queda como defensa. Entrada en `deferred-work.md`. |
| El motivo opcional no cumplía el criterio «con autor, hora y motivo» | medium | patch | `TripsPanel.tsx:428-442`. La UI exige motivo antes de enviar; el contrato sigue admitiendo `null`. |
| Faltaban pruebas web de conclusión, corrección y estados | medium | patch | `dispatch.test.tsx`. Añadidas tres pruebas y la aserción de motivo obligatorio. |
| Los desvíos y enmiendas no estaban en el `.memlog.md` de la épica | medium | patch | Añadidas tres decisiones al memlog (DTO, UX y secuencias). |
Pre-approval plan review (2 reviewers: code and specification), 2026-12-10. Not a step-04 pass; step-04 appends its own entries.

| Finding | Verdict | Route | Evidence and action |
|---|---|---|---|
| La edición reusaba el guardián de pedidos de `saveTrip` y rechazaría todo envío ya `asignado` del propio viaje | high | patch | `trips.ts:1305-1333`. Fijado: acepta `asignado` solo para pedidos ligados a este `trip_stop_orders`; `capturado` solo para envíos nuevos. |
| Eliminar una parada con el viaje `en_curso` desalinea los tramos guardados y el mapa | high | patch | `trips.ts:1017-1029,1497-1509`; `PlanMap.tsx:88-110`. Fijado: sin renumerar secuencias y el mapa del viaje dibuja `plannedRoute.geometry` con marcadores, no los tramos. |
| Ninguna escritura bloqueaba la fila del viaje; `max(version)+1` podía colisionar y salir como 500 | high | patch | `202612090003:116`; `db.ts:11-27`. Fijado: `FOR UPDATE` al abrir cada transacción de escritura y revalidación de estado dentro de ella. |
| La edición no tenía ciclo de vida de reservas | medium | patch | `trips.ts:1556`; `contract.yaml:371-378`. Fijado: la edición no reserva (el armado reserva, el `PATCH` no) y los envíos nuevos exigen pedidos `capturado`. |
| Un envío retirado con un pedido en `cancelacion_solicitada` dejaría el aviso huérfano | medium | patch | `orders-routes.ts:1392-1433`. Fijado: retirarlo responde `409 SHIPMENT_CHANGED`; la solicitud se concluye desde el tablero. Matriz `REMOVE_PENDING_REQUEST`. |
| Anular por quedarse sin paradas con el viaje `en_curso` contradice `E02-REQ-30` | medium | patch | `arch:287-291`; `contract.yaml:404`. Corregido: la anulación por vacío solo aplica a `asignado`; con `en_curso` el viaje queda abierto y lo cierra `E05`. Decisión enmendada. |
| `loadCurrentRoute` responde 500 si no hay versión vigente | medium | patch | `trips.ts:1007-1013`. Fijado: respaldo a la versión más alta y prueba de un viaje `cancelado`. |
| El retiro y `ORDER_NOT_IN_TRIP` debían acotarse al viaje, no al pedido global | medium | patch | `202612090003:94-100`. Fijado: borrar por `trip_stop_id` del viaje y exigir el pedido ligado a él. |
| El guardia `internal` necesitaba comparar longitudes y tolerar token sin configurar | medium | patch | `auth/plugin.ts:13,24,33-42`. Fijado: 401 si el token configurado está vacío y comparación con longitudes iguales. |
| La bitácora `stops_updated`/`reordered` del contrato no tenía tarea ni criterio | medium | patch | `contract.yaml:378`. Añadido `stops_updated` con autor y hora a la tarea y a los criterios. |
| El DTO del tablero fusionaba `BoardNotice` y `BoardDerivedNotice` | medium | patch | `contract.yaml:265-276`. Corregido: dos esquemas, y la extensión solo agrega viaje y folio al aviso pendiente. |
| El motivo de la anulación no se capturaba | medium | patch | `contract.yaml:399`. Añadido campo de motivo en la confirmación y criterio que lo exige. |
| El caso «cancelación solicitada durante el armado» de `EXPERIENCE.md:84` quedaba sin definir | medium | accept | `orders-routes.ts:1392`: la solicitud solo se puede pedir desde `asignado`, así que un pedido en armado nunca la tiene; `Atender` siempre abre un viaje guardado. Se documenta en Design Notes. |
| Anclas web obsoletas: `formatApiError` no vive en `DispatchPage.tsx:122` y `:1574-1601` no son franjas de tablero | low | patch | `DispatchPage.tsx:33,122`; `lib/api.ts:52`. Code Map corregido. |
| Desvíos de contrato sin declarar (`SHIPMENT_CHANGED` en la conclusión, `ROUTE_UNAVAILABLE` y `STOP_SEQUENCE_CONFLICT` en la edición) | low | patch | `contract.yaml:376,410`. Declarados en Design Notes con dueño. |
| «Retiro registrado… parada retirada en la bitácora» no tenía criterio | high | patch | `story:56`. Añadido a `cancellation_concluded` y a los criterios. |
| «Remitir al cierre manual» era inverificable | high | patch | `story:48`. Reemplazado por texto observable y control deshabilitado. |
| `＋ Nuevo viaje` y `Registrar salida` contradicen `EXPERIENCE.md` y no se declaraban como enmienda | medium | patch | `EXPERIENCE.md:55,67`. Ambas quedan como enmienda explícita en `Decisions` y Design Notes. |
| `shipmentIds` por parada necesita `DISTINCT` y tolerar `NULL` | low | patch | `202612090002:15`. Anotado en el Code Map. |
| «No hace falta migración» se sostiene y las anclas de `trips.ts` son exactas | false | — | `202612090002:39-47`; `errors.ts:39-54`; `schemas.ts:743-758`. Sin acción. |
| Devolver los pedidos a `capturado` restaura la edición del mostrador | false | — | `orders-routes.ts:1116`. Sin acción. |

## Design Notes

- **Edición de paradas:** `PATCH /trips/:id/stops` reusa `preparePlan`/`planFromInputs`; el plan se calcula antes de abrir la transacción y dentro de ella solo se reescribe la secuencia. Se borran las paradas del viaje (cascada de `trip_stop_orders`) y se insertan las nuevas con sus pedidos: los envíos nuevos exigen pedidos `capturado` (pasan a `asignado` con auditoría `assigned`), los conservados se reconocen porque sus pedidos ya están ligados al viaje, y los retirados vuelven a `capturado` con `assignment_cancelled`. La edición **no reserva**: el armado reserva y el `PATCH` no, así que dos supervisores que editen el mismo viaje chocan en el bloqueo de fila y en el estado de los pedidos, no en una reserva invisible.
- **Secuencias en `en_curso`:** al eliminar una parada de un viaje `en_curso` no se renumeran las restantes; el hueco queda como rastro y los tramos guardados (`stop-<sequence>`) siguen apuntando a la misma parada. El mapa del viaje dibuja `plannedRoute.geometry` con marcadores de parada, no los `legs`, para no depender de esa correspondencia.
- **Versiones de ruta:** helper único `insertRouteVersion`: `SELECT ... FOR UPDATE` del viaje, `UPDATE trip_planned_routes SET is_current=false WHERE trip_id=$1 AND is_current`, `INSERT version=max+1` y mapeo de tramos por secuencia como hoy; `saveTrip` lo usa con `version=1` para no tener dos caminos. Un `23505` en `trip_stops_trip_sequence_key` se traduce a `409 STOP_SEQUENCE_CONFLICT`.
- **Arranque por telemetría sin autor:** `dispatch_events.author_id` es `NOT NULL`, así que la costura solo escribe `trips` (`started_at`, `start_source='telemetria'`, `started_by NULL`) y no fabrica bitácora sin persona; la salida manual sí escribe `trip_started` con autor y hora (INV-3). `trip_started` guarda `{tripNumber, source, unitCode, plannedDepartureAt}`; `cancellation_concluded` guarda `{orderId, erpFolio, tripStopId, sequence, stopRemoved, recalculation: 'ninguna'|'v+1', noticeResolved}`.
- **Anulación:** un `UPDATE` con `status='cancelado'`, `cancelled_at`, `cancelled_by` y `cancel_reason`; por pedido, `assignment_cancelled` con `{tripId, tripNumber, previousStatus, nextStatus}`; `trip_cancelled` con los conteos. La anulación por quedarse sin paradas reusa este mismo camino con motivo propio.
- **Códigos:** el pedido que ya no está en `cancelacion_solicitada` y el envío con solicitud pendiente responden `409 SHIPMENT_CHANGED`; la edición suma `409 ROUTE_UNAVAILABLE` y `409 STOP_SEQUENCE_CONFLICT` que el contrato ya declaraba para otras rutas.
- **Extensiones y enmiendas declaradas:** `TripStop.shipmentIds` y el viaje dentro del aviso del tablero son extensiones del DTO; `Registrar salida` en el drawer y la ausencia de `＋ Nuevo viaje` en `Viajes` son enmiendas a `EXPERIENCE.md:55` y `:67`. Van al `.memlog.md` de la épica para el dueño de la arquitectura y de UX.
- **Tablero:** `pendingCancellations` une `order_board_notices` (`status='pending'`, `notice_type='cancellation_requested'`) con los viajes abiertos; `notStarted` es el `SELECT` derivado de AD-26. `GET /dispatch/board` acepta `since` y responde `serverTime` para no depender del reloj del navegador.
- **Listado:** `GET /dispatch/trips` responde `{items, counts:{total}, nextCursor}` con `date` (hoy por omisión), `status`, `limit` 50 y un cursor de llave `(operational_date, trip_number)` cuyo valor es el id del último viaje. Lecturas para `supervisor` y `dueno`; toda escritura exige `supervisor` y la UI oculta las acciones al `dueno`.
- **Sondeo y franja:** un `useEffect` con `setInterval(30_000)` y limpieza al desmontar; la franja no abre modales, se anuncia como región viva y `Atender` selecciona el viaje y abre su drawer con la banda de conclusión.
- **UI de edición:** `Editar paradas` carga `TripDetail` en el armado existente (`editingTripId`), con `departureAt` y `orderMode` del viaje; `handleSave` llama `PATCH`, no reserva y pide el plan sin `reserve`.
- **Pestaña `Viajes`:** las filas muestran folio en mono, unidad y operador, número de paradas y horas; sin punto de color por envío (la paleta es del envío y se asigna en `Envíos`). El estado vacío dice `Sin viajes del día` y remite a `Envíos`.
- **Riesgo alto:** es la primera historia que mueve pedidos a `cancelado` y anula viajes de forma irreversible; comprobación extra — anular un viaje con una cancelación pendiente deja el aviso resuelto, los pedidos en su estado correcto y el siguiente viaje de la unidad guardable el mismo día.
- **Cursor del listado:** el cursor es el id del último viaje y se resuelve a su consecutivo dentro del mismo filtro de fecha y estado. Uno ajeno o caducado responde `400 VALIDATION_ERROR` con `fields.cursor`: una página vacía se leería como fin del listado y perdería viajes.
- **Totales del listado:** el `LEFT JOIN LATERAL` ordena por `is_current DESC, version DESC`, igual que el respaldo de `loadCurrentRoute`, para que la fila y el detalle nunca discrepen sobre qué versión es la vigente (AD-23).
- **Reloj de la píldora:** `TripsPanel` recibe `serverTime` del tablero; sin él (lectura fallida) cae al reloj del navegador, que es el único dato disponible.

## Verification

**Commands (corridos el 2026-12-10):**
- `pnpm test` -- `core` 17/17, `api` 74 verdes y 12 omitidas (la suite de integración sin `TEST_DATABASE_URL`), `web` 62/62.
- `pnpm typecheck` -- sin errores en `core`, `api`, `web` y `worker`.
- `pnpm build` -- sin errores.
- `TEST_DATABASE_URL=postgres://…@localhost:55432/geokontrol pnpm --filter @geokontrol/api exec vitest run test/api.integration.test.ts` -- 12/12 verdes en dos corridas seguidas contra un `postgres:18-alpine` desechable; las diez filas de `Verification` de la historia quedan cubiertas en la prueba `E02-S5 trip life cycle`.

**Registro de ejecución (anotado el 2026-12-28; corridas del 2026-12-10):**
- Ejecutor: sesión de construcción `bmad-build` en local, sesión de retrospectiva E02 para la integración PostgreSQL (2026-12-10) y CI `Build, Typecheck & Test` de GitHub Actions.
- Resultado: local `core` 17/17, `api` 74 verdes y 12 omitidas sin `TEST_DATABASE_URL`, `web` 62/62, `pnpm typecheck` y `pnpm build` sin errores; integración `12/12` en dos corridas seguidas contra PostgreSQL 18 desechable, con las diez filas `E02-S5` cubiertas; CI en `ed8e3a6` y `5c14c8f`: `success`.
