---
title: 'Paradas especiales: carga, comida y almacén (E02-S4)'
type: feature
ticket: '4'
created: '2026-12-10'
status: done
baseline_revision: 'e0468887ed5b4ff95dfd3a202901a5b7b5c1c1ca'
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
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/mockups/despacho-lofi.html
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E02-REQ-31, E02-REQ-32, E02-REQ-33, E02-REQ-34, E02-REQ-35, E02-REQ-47, E02-REQ-48, E02-REQ-49, E02-REQ-50, E02-REQ-51; INV-15

**Problem:** El armado, el cálculo y el guardado solo aceptan paradas de entrega: `resolvePlanStops` rechaza gasolinera, comida y almacén con `STOP_TYPE_INVALID_FOR_TRIP`, el `INSERT` de `trip_stops` no escribe `fuel_station_id` ni `warehouse_id`, `TRIP_EMPTY` cuenta envíos en vez de paradas, y la UI no ofrece `＋ Gasolinera`, `＋ Comida`, `＋ Almacén` ni el armado solo de carga.

**Approach:** Resolver las tres paradas desde los catálogos (pin y `loading_minutes`), componer la comida sin punto de ruteo con 60 min en su posición, validar el viaje por sus paradas, persistir las referencias del catálogo y abrir los tres botones más el alta de un viaje solo de carga.

## Boundaries & Constraints

**Always:** `INV-15` (aislamiento por empresa; ninguna tabla lleva columna de empresa). Cálculo, orden y horas solo en el backend (`INV-11`, `INV-13`): la UI muestra el plan recibido y nunca suma servicios. `service_minutes` se congela por parada; gasolinera 0, comida 60, almacén `warehouses.loading_minutes` (AD-27). Agregar o mover una parada especial reinicia el plazo de la reserva del armado y no toca envíos ni pedidos (AD-24). En el armado no hay ruta guardada que reescribir: el guardado inserta la versión 1 y ninguna versión se sobrescribe (AD-23, `INV-10`). El orden propuesto lo resuelve OSRM y el manual nunca se re-optimiza (AD-22).

**Never:** Registrar litros, costo u odómetro (E04); administrar gasolineras o almacenes (E09); corregir paradas de un viaje guardado (`PATCH /trips/:id/stops`, historia 5); arranque, anulación y cancelaciones (historia 5); geocodificar, estimar tiempos a mano o aceptar coordenadas escritas para un almacén.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E02-REQ-31 | FUEL_LIST | Dos gasolineras activas | Lista con nombre y pin; al elegir una, la parada usa el pin del catálogo | No error expected |
| E02-REQ-31 | FUEL_INVALID | `gasolinera` sin `fuelStationId`, o inactiva/inexistente | Nada se planea ni se guarda | `400 VALIDATION_ERROR`, `fields.fuelStationId` |
| E02-REQ-32 | FUEL_ADDED | `＋ Gasolinera` sobre un armado con entregas; luego se mueve | Entra tras `Salida · CD`, suma 0 min y el plan se recalcula al moverla | No error expected |
| E02-REQ-32 | RESERVATION_RENEWED | Alta o movimiento de una parada especial con envíos reservados | `expires_at` se extiende; envíos, pedidos y reservas siguen igual | No error expected |
| E02-REQ-34 | MEAL_SIXTY | Tres entregas y una comida entre la segunda y la tercera | Total +60 min; horas de la tercera parada y del regreso corren una hora | No error expected |
| E02-REQ-34 | MEAL_NO_PIN | Comida en cualquier posición, incluso como única parada | Sin ids de catálogo ni lat/lng; no genera tramo ni marcador; total = 60 min | No error expected |
| E02-REQ-35 | MEAL_MOVED | La comida cambia de posición | Su `sequence` y las horas posteriores y del regreso se recalculan | No error expected |
| E02-REQ-47 | WAREHOUSE_SINGLE | Un almacén activo; luego varios | Con uno se agrega directo tras `Salida · CD`; con varios, se elige con nombre y pin | No error expected |
| E02-REQ-48 | WAREHOUSE_NO_ID | `almacen` sin `warehouseId` | Nada se planea ni se guarda | `409 WAREHOUSE_NOT_CONFIGURED` |
| E02-REQ-48 | WAREHOUSE_INVALID | `warehouseId` inactivo o inexistente | Nada se planea ni se guarda | `400 VALIDATION_ERROR`, `fields.warehouseId` |
| E02-REQ-50 | WAREHOUSES_ORDER | Dos almacenes con orden propuesto; luego manual | OSRM devuelve el orden; con manual se conserva la secuencia enviada | No error expected |
| E02-REQ-51 | LOADING_TIME | Un almacén de 30 min por defecto y otro de 45 | Cada parada guarda sus minutos y el total del plan los incluye | No error expected |
| E02-REQ-33 | FUEL_ONLY | Sin envíos, una gasolinera y tripulación; sin tripulación | Guarda `asignado` sin entregas; sin tripulación, rechazo | `400 TRIP_CREW_INCOMPLETE` |
| E02-REQ-33 | SPECIAL_ONLY_BAD | Sin paradas; solo un almacén; solo una comida; gasolinera más una comida | Nada se guarda en los cuatro casos | `400 TRIP_EMPTY` / `400 STOP_TYPE_INVALID_FOR_TRIP` |

## Decisions

- **Comida al pulsar `＋ Comida`:** entra después de la parada seleccionada; sin selección, al final antes de `Regreso · CD` (dueño, 2026-12-10).
- **Comida con `orden: propuesto`:** conserva el índice que le dio el supervisor y OSRM solo ordena las paradas con pin (dueño, 2026-12-10).

</frozen-after-approval>

## Code Map

- `packages/core/src/schemas.ts:820-829` -- `PlanStopInputSchema` ya admite tipo y referencias; `:990-1006` `SaveTripRequestSchema.stops` con `.min(1)`, que impide responder `TRIP_EMPTY`; `:964-970` el plan conserva su mínimo.
- `packages/core/src/errors.ts:46-51` -- `TRIP_EMPTY`, `STOP_TYPE_INVALID_FOR_TRIP` y `WAREHOUSE_NOT_CONFIGURED` existen; no se agregan códigos.
- `apps/api/src/dispatch/plan.ts:31-47` -- `serviceMinutesForStop` resuelve los cuatro tipos; `:50-59` `CompositionStop` con lat/lng obligatorios; `:95-175` `composePlan` indexa tramos y paradas por la misma posición.
- `apps/api/src/dispatch/trips.ts:229-236` rechaza todo lo que no es entrega y su mensaje queda obsoleto; `:242-313` `resolvePlanStops` (asume envíos y hace `rows[0]!`); `:366-380` `orderStops` exige permutación completa; `:401-434` `preparePlan`; `:443-477` `planFromInputs`; `:996-1014` tripulación antes del cálculo y `TRIP_EMPTY` por envíos; `:1176-1214` `INSERT INTO trip_stops` de 9 columnas; `:109-213` `loadCatalogs` ya lee ambos catálogos con pin y `loading_minutes`.
- `apps/api/src/dispatch/reservations.ts:112-152` -- `reserveShipments` renueva `last_action_at`/`expires_at` de las reservas propias; así se cumple AD-24 si el armado vuelve a reservar al cambiar una parada.
- `apps/api/src/routing/osrm-client.ts:354-356` -- con cero paradas devuelve `no_stops`; el plan sin paradas ruteables no debe llamarlo.
- `apps/web/src/pages/DispatchPage.tsx:49-53` `LocalStop` solo con `shipmentId`; `:637-648` `toPayload` fija `'entrega'`; `:650-771` `applyPlan`; `:844-880` `handleStartArmado` nace de un envío; `:1036-1113` `handleSave`; `:1164-1210` `orderedLocalStops`/`sequenceViews`; `:1212-1227` `planStops`; `:1269-1283` `planLegs` rellena con `mapCenter`.
- `apps/web/src/pages/dispatch/ArmadoPanel.tsx:238-254` -- barra `＋ Agregar envío`; `SequenceList.tsx:4-29,66-173` filas numeradas; `PlanMap.tsx:17-26,78-111` supone un tramo por parada.
- `apps/api/test/dispatch-trips.test.ts:356-361,635-652,776-788,846,1706-1745` -- doble de `Pool` con catálogos vacíos, INSERT de 9 parámetros, referencias enmascaradas, SQL desconocido que revienta y la prueba del rechazo por tipo.
- `apps/web/test/dispatch.test.tsx:147-280,312-433` -- `CATALOGS` vacío y `buildPlan`/`buildTripDetail` con `'entrega'` y un tramo por parada.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/schemas.ts` -- quitar `.min(1)` de `SaveTripRequestSchema.stops` dejando `.max(50)` -- el backend responde `TRIP_EMPTY` con su código y el plan sigue exigiendo una parada.
- [x] `apps/api/src/dispatch/plan.ts` -- lat/lng opcionales, tramos y reloj solo sobre paradas ruteables (`legs.length` = ruteables + 1, o vacío sin ruteables) y respaldo de 30 min para almacén -- `E02-REQ-34`, `E02-REQ-51`.
- [x] `apps/api/src/dispatch/trips.ts` -- resolver por tipo (envío, gasolinera, almacén, comida) con `ResolvedStop` de lat/lng y referencias opcionales; `TRIP_EMPTY` sobre paradas en `preparePlan`; regla de forma solo al guardar; remapear el orden de OSRM conservando la comida; insertar `fuel_station_id`/`warehouse_id`; actualizar el mensaje de `STOP_TYPE_INVALID_FOR_TRIP` -- `E02-REQ-31..35`, `E02-REQ-47..51`.
- [x] `apps/api/test/dispatch-trips.test.ts` -- ramas nuevas del doble para catálogos por id, INSERT de 11 columnas con lat/lng nulos, referencias leídas de verdad, los cuatro códigos, comida de 60 min y orden propuesto/manual con dos almacenes -- `E02-REQ-31..35`, `E02-REQ-47..51`.
- [x] `apps/api/test/api.integration.test.ts` -- PostgreSQL real: gasolineras y almacenes sembrados, comida con horas corridas, `WAREHOUSE_NOT_CONFIGURED`, viaje solo de carga y parada de 45 min -- las seis filas de `Verification` de la historia.
- [x] `apps/web/src/pages/DispatchPage.tsx` -- `LocalStop` por tipo, `toPayload` sin tipo fijo, reservas solo de entregas y renovadas al cambiar una especial, alta de los tres tipos, entrada `＋ Viaje solo de carga` sin envío pivote, guardado sin entregas, y mapa sin la comida -- `E02-REQ-31..35`, `E02-REQ-47`, `E02-REQ-48`.
- [x] `apps/web/src/pages/dispatch/ArmadoPanel.tsx`, `SequenceList.tsx`, `PlanMap.tsx` -- botones `＋ Almacén｜＋ Gasolinera｜＋ Comida` con lista de nombre y pin, notas de catálogo vacío, filas especiales punteadas sin color de envío y sin marcador para la comida -- `E02-REQ-31`, `E02-REQ-35`, `E02-REQ-47`, `E02-REQ-48`.
- [x] `apps/web/test/dispatch.test.tsx` -- constructores conscientes del tipo, payloads por tipo, alta directa del almacén único, selección entre dos almacenes, botones deshabilitados, movimiento de una parada especial con orden manual conservado, guardado solo de carga y comida sin marcador -- `E02-REQ-31..35`, `E02-REQ-47..49`.

**Acceptance Criteria:**
- E02-REQ-31: WHEN el supervisor abre la lista de gasolineras, el sistema shall devolver solo las activas con nombre y pin y ubicar la parada en ese pin.
- E02-REQ-31: IF no hay gasolineras configuradas, THEN la UI shall deshabilitar `＋ Gasolinera` con `Sin gasolineras configuradas`.
- E02-REQ-32: WHEN se agrega una gasolinera, el sistema shall insertarla tras `Salida · CD`, sumar 0 min y recalcular el plan al moverla, también bajo orden propuesto.
- E02-REQ-32: WHEN se agrega o se mueve una parada especial, el sistema shall reiniciar el plazo de la reserva sin tocar envíos, pedidos ni reservas.
- E02-REQ-33: WHEN el supervisor elige `Solo carga de combustible`, el sistema shall permitir armar y guardar el viaje sin paradas de entrega con la gasolinera como única parada.
- E02-REQ-33: IF el viaje no trae ninguna parada, THEN el sistema shall rechazarlo con `TRIP_EMPTY`.
- E02-REQ-33: IF no trae entrega ni gasolinera, o sin entregas trae más de una parada, THEN el sistema shall rechazarlo con `STOP_TYPE_INVALID_FOR_TRIP`.
- E02-REQ-33: IF un viaje solo de carga no trae unidad u operador, THEN el sistema shall rechazarlo con `TRIP_CREW_INCOMPLETE`, y esa falta shall prevalecer sobre las de paradas.
- E02-REQ-34: WHEN se agrega una comida, el sistema shall sumar sesenta minutos al tiempo estimado, también cuando es la única parada del armado.
- E02-REQ-34: La comida shall no ser punto de ruteo y shall no llevar coordenadas.
- E02-REQ-35: WHEN la comida cambia de posición, el sistema shall numerarla como una parada más y correr las horas posteriores y del regreso.
- E02-REQ-47: WHEN se agrega un almacén, el sistema shall ofrecer los activos con nombre y pin, agregarlo directo si solo hay uno y exigir siempre su identificador.
- E02-REQ-48: IF no hay almacenes configurados, THEN la UI shall deshabilitar `＋ Almacén` con `Sin almacenes configurados` y el sistema shall no aceptar coordenadas escritas a mano.
- E02-REQ-48: IF una parada de almacén llega sin identificador, THEN el backend shall rechazar el plan y el guardado con `WAREHOUSE_NOT_CONFIGURED`; si el identificador no existe o está inactivo, shall responder `VALIDATION_ERROR`.
- E02-REQ-49: WHEN el viaje lleva una sola parada de almacén, la UI shall insertarla tras `Salida · CD` y el plan shall recalcularse al moverla.
- E02-REQ-50: WHEN hay dos o más almacenes con orden propuesto, el backend shall obtener el orden de OSRM y la UI shall mostrarlo; con orden manual shall conservar la secuencia enviada.
- E02-REQ-51: El backend shall sumar el tiempo de carga de cada almacén al total y guardar en cada parada los minutos usados.

## Implementation Notes

- Sin migración: `trip_stops` ya traía `fuel_station_id`, `warehouse_id`, los CHECK por tipo y la coordenada opcional de la comida; `infra/` no cambió.
- Secuencia aplicada: tripulación (sin cambios, primero) → `TRIP_EMPTY` sobre paradas en `preparePlan` → cálculo → forma del viaje en `saveTrip` después de resolver referencias de catálogo, para que `WAREHOUSE_NOT_CONFIGURED` gane sobre `STOP_TYPE_INVALID_FOR_TRIP`. Un viaje de forma inválida consume una llamada a OSRM y no persiste nada; con OSRM caído ese payload recibe `ROUTE_UNAVAILABLE`.
- Plan sin paradas ruteables (solo comida): `planFromInputs` compone con `legs` y `geometry` vacíos y no llama a OSRM, así el armado no muestra `Ruteo no disponible` mientras se agregan paradas.
- UI: `＋ Viaje solo de carga` vive en el panel de Envíos y abre el armado sin pivote; con el catálogo caído `＋ Almacén` y `＋ Gasolinera` se deshabilitan sin la nota, para no afirmar «sin configurar» cuando el catálogo es desconocido, y `＋ Comida` sigue disponible porque no depende del catálogo. Las paradas especiales llevan el color primario en el mapa; la comida no se dibuja.
- Limpieza: se retiró `formatPinLabel` de `DispatchPage.tsx`, que quedó sin uso.

## Plan Change Log

## Review Triage Log

Pre-approval plan review (2 reviewers: code and specification), 2026-12-10. Not a step-04 pass; step-04 appends its own entries.

| Finding | Verdict | Route | Evidence and action |
|---|---|---|---|
| `legs.length === stops.length + 1` en `composePlan` rompe con la comida | high | patch | `plan.ts:97` y la indexación `plan.ts:105-131` asumen una parada por tramo. Reescrito: composición sobre la secuencia completa, tramos solo de paradas ruteables y sin llamada a OSRM cuando no hay ninguna (`osrm-client.ts:354-356`). |
| `TRIP_EMPTY` inalcanzable: el cálculo se hace antes del rechazo y OSRM responde `no_stops` | high | patch | `trips.ts:1008-1014` valida después del plan. Movido a `preparePlan` sobre paradas; `SaveTripRequestSchema.stops` pierde `.min(1)` y el plan conserva su mínimo. |
| `resolvePlanStops` asume envíos (`rows[0]!`) y revienta con una parada especial | high | patch | `trips.ts:288-312`. Reescrito a resolución por tipo con `ResolvedStop` de lat/lng y referencias opcionales. |
| `orderStops` exige permutación completa y rechaza toda propuesta con comida | high | patch | `trips.ts:366-380`. Añadido el remapeo de índices de OSRM a la secuencia completa, con la comida fija. |
| El mapa rellena la comida con `mapCenter` y desplaza tramos y colores | high | patch | `DispatchPage.tsx:1269-1283` y `PlanMap.tsx:78-111`. Añadida la tarea de filtrar paradas sin pin en `planStops` y `planLegs`. |
| Falta el alta `Solo carga de combustible` en la UI | high | patch | Historia:50 y `Verification` fila 6 piden UI; `handleStartArmado` (`DispatchPage.tsx:844-880`) nace de un envío y `handleSave` (`:1044-1048`) exige paradas activas. Añadida la entrada `＋ Viaje solo de carga` sin pivote y el guardado sin entregas. |
| AD-24 (reinicio del plazo de la reserva) no estaba en el plan | high | patch | Historia:62. `reservations.ts:112-152` ya renueva `expires_at` al reservar; se fija que el alta y el movimiento de una parada especial vuelven a reservar, con fila propia en la matriz y AC. |
| El plan validaba la forma del viaje en `preparePlan`, lo que dejaba el armado sin plan al agregar solo un almacén | medium | patch | `applyPlan` pide plan en cada edición (`DispatchPage.tsx:727-733`). La forma del viaje se evalúa solo al guardar; `TRIP_EMPTY` se queda en `preparePlan` porque el esquema del plan ya exige una parada. |
| El orden de validación declarado invertía la precedencia real de la tripulación | medium | patch | `trips.ts:996-1008` valida tripulación antes del plan. Corregido a «tripulación → paradas → reservas» y añadido AC de precedencia. |
| `superRefine` en el esquema devuelve `fields` con ruta (`stops.0.fuelStationId`) | medium | patch | `apps/api/src/app.ts:53-66` compone `fields` desde la ruta. Las referencias se validan en `resolvePlanStops` con el nombre pelado; se retiró la tarea de `superRefine`. |
| Un almacén inactivo respondía `WAREHOUSE_NOT_CONFIGURED` y mostraría `Sin almacenes configurados` | medium | patch | Contrato:438 y `EXPERIENCE.md:71` atan ese código a «no hay almacenes». Separado: sin id → 409, inactivo/inexistente → `VALIDATION_ERROR` con `fields.warehouseId`. |
| Nadie definía quién compone el rótulo de la parada especial | medium | patch | `trips.ts:304` tomaba el rótulo del cliente. Fijado que el backend lo compone desde el catálogo. |
| El doble de `Pool` revienta con SQL nueva y enmascara lat/lng y referencias | medium | patch | `dispatch-trips.test.ts:846,635-652,776-788`. Añadido al alcance del task de pruebas. |
| Los constructores web fijan `'entrega'` y un tramo por parada | medium | patch | `dispatch.test.tsx:176-252`. Añadido al alcance del task de pruebas web, junto con movimiento de parada especial y orden manual. |
| El respaldo de 30 min del almacén no tiene tarea | low | patch | `plan.ts:41` usa `?? 0`; el default real vive en la columna. Añadido el respaldo de 30 y el caso de prueba. |
| El mensaje de `STOP_TYPE_INVALID_FOR_TRIP` queda falso tras esta historia | low | patch | `trips.ts:229-236`. Añadida la actualización del mensaje y su prueba negativa. |
| El `Always` pedía versión nueva de ruta al mover una parada del armado | low | patch | No hay ruta guardada antes del guardado y el `PATCH` es de la historia 5. Reformulado: el guardado inserta la versión 1 y ninguna versión se sobrescribe. |
| Estrechamiento de `special_stop_rules` frente al contrato | low | accept | Contrato:437 admite cero entregas con al menos una gasolinera; historia:51 exige además que sea la única parada. Se implementa la historia y se anota como desvío consciente. |

Quick lens (`quick`), pass 1, build review. No loopback: all surviving findings are defects inside the change with a small fix.

| Finding | Verdict | Route | Evidence and action |
|---|---|---|---|
| `＋ Gasolinera` agrega directo cuando solo hay una estación y nunca ofrece la lista | medium | patch | Confirmado en `DispatchPage.tsx:1023-1038`: la rama `stations.length === 1` agrega sin abrir el selector, y E02-REQ-31 pide «ofrecer las gasolineras activas del catálogo con su nombre y su pin» al pulsar el botón; la excepción directa solo existe para el almacén (E02-REQ-47). Parcheado: el botón abre siempre la lista; la prueba del viaje solo de carga elige de ella. |
| `0 min de carga` como subtítulo de la parada de gasolinera | low | patch | Confirmado en `DispatchPage.tsx:1381-1384`: el subtítulo se compone como `${serviceMinutes} min de ${carga}` y la gasolinera suma 0 por AD-27, así que la fila anuncia «0 min de carga»; los mockups piden `Carga de combustible · reubicable` (`despacho-supervisor.html:356`). Parcheado: la gasolinera dice `Carga de combustible` y su prueba lo fija. |
| El respaldo de 30 min del almacén es inalcanzable y nadie lo prueba | low | patch | Confirmado: `warehouses.loading_minutes` es `NOT NULL DEFAULT 30` (`202612090001_dispatch_catalogs.sql:59-60`), así que la rama de `plan.ts:43` solo se alcanza llamando al servicio directamente. Parcheado con una prueba unitaria de `serviceMinutesForStop`; la rama se conserva como punto del contrato. |
| La forma del viaje estrecha `special_stop_rules` y el desvío no queda registrado fuera del plan | low | patch | Confirmado en `trips.ts:578-593` frente a `contract.yaml:437`. El plan lo declara desvío consciente; se dejó la nota al dueño de la arquitectura en el `.memlog.md` de la épica, como en la historia 3. |
| Las notas de implementación dicen que el catálogo caído deshabilita los tres botones | false | — | Solo `＋ Almacén` y `＋ Gasolinera` dependen del catálogo (`ArmadoPanel.tsx:84-90`); `＋ Comida` no lo necesita y la matriz y los criterios nunca pidieron deshabilitarla. No hay defecto de código: se corrigió la frase de las notas, que describía mal el cambio. |
| La entrada `＋ Viaje solo de carga` no coincide con `＋ Nuevo viaje` de `EXPERIENCE.md` | false | — | El plan y su punto de entrada fueron aprobados por el dueño en esta corrida, y la pestaña `Viajes` con `＋ Nuevo viaje` es de la historia 5; el resultado observable de E02-REQ-33 —armar y guardar sin entregas con la gasolinera como única parada— se cumple y está probado (`dispatch.test.tsx:1791-1842`). |

Quick lens (`quick`), pass 2, resumed review of the built change (`status: built`, tree clean at `b174772`). No loopback: no `intent_gap` or `bad_plan` finding; two small defects patched, two rejected. Verification re-run after patching: `pnpm test` (17 core + 48 api + 52 web verdes, integración omitida sin `TEST_DATABASE_URL`), `pnpm typecheck` y `pnpm build` sin errores.

| Finding | Verdict | Route | Evidence and action |
|---|---|---|---|
| `planLegs` toma los nodos del estado local (`planStops`) mientras la geometría y los tramos vienen del plan, así que `buildPlanMapLegs` puede recibir más paradas que aristas | medium | patch | Confirmado: `PlanMap.tsx:88-110` exige `stops.length + 1 === legs.length`; `planStops` (`DispatchPage.tsx:1421-1445`) incluye entregas que el plan excluye — la tomada por otro supervisor conserva su pin desde `shipmentById` mientras `toPayload` la filtra (`:658`) — y, durante el vuelo de una petición, la entrega recién agregada ya tiene pin. En ambos casos el regreso se dibuja hacia la parada equivocada y se pierde un tramo. Parcheado: los nodos se derivan de `plan.stops` filtrando lat/lng nulos, que es justo la lista ruteable que el backend usó para las aristas (`plan.ts:117-134`). |
| El respaldo de 30 min del almacén se pierde con `Number(warehouse.loading_minutes)`, que convierte `null` en `0` | false | — | Descartado: `warehouses.loading_minutes` es `INTEGER NOT NULL DEFAULT 30` con `CHECK (loading_minutes BETWEEN 1 AND 480)` (`202612090001_dispatch_catalogs.sql:59-60`), así que la columna no puede llegar nula ni valer cero; el `?? 30` de `plan.ts:43` es defensa y el resultado observable —30 min cuando el almacén no fija su tiempo— lo da el default de la tabla. |
| El comentario de `formatPin` afirma la precisión de `NUMERIC(9,6)` pero la función usa `toFixed(5)` | low | patch | Confirmado en `ArmadoPanel.tsx:67-69`: el redondeo es a cinco decimales y el comentario prometía seis, lo que invita a un futuro cambio de formato a creer que la lista muestra el pin guardado. Parcheado: el comentario declara los cinco decimales y para qué alcanzan. |
| La prueba de integración de E02-S4 se autentica con usuarios creados en un `it` anterior, así que falla si se ejecuta sola | low | — | Confirmado: `api.integration.test.ts:2309-2310` entra con `s.trips`/`v.trips`, creados en `:1711-1713` dentro del caso de E02-S2. Se descarta: el archivo es una secuencia de escenarios sobre la misma base y la reutilización está declarada en el propio caso (`:2299`); la verificación del plan corre el archivo completo, y arreglarlo exige subir los ayudantes de alta de usuarios a un ámbito compartido, más que una corrección directa. |

## Design Notes

- **Comida sin ruteo:** `composePlan` recibe la secuencia completa y trabaja sobre ella; el reloj solo avanza un tramo cuando la parada tiene pin y la comida consume su servicio al llegar en la secuencia. Sin paradas ruteables no se llama a OSRM (`osrm-client.ts:354`): `legs` y `geometry` quedan vacíos y el regreso es salida + servicios.
- **Orden propuesto con comida:** OSRM recibe solo las paradas con pin; `orderedStopIndexes` se expande a índices de la secuencia completa rellenando los huecos no ruteables, y `orderStops` comparará contra la lista ruteable, no contra todas.
- **Orden de validación:** tripulación primero, como hoy (`trips.ts:997`); después `TRIP_EMPTY` sobre paradas en `preparePlan`; la forma del viaje (entrega o gasolinera, gasolinera única) se evalúa al guardar para que el armado siga calculando planes mientras se agregan paradas; al final reservas y `INSERT`.
- **Códigos:** almacén sin `warehouseId` → `409 WAREHOUSE_NOT_CONFIGURED`; almacén inactivo/inexistente → `400 VALIDATION_ERROR` con `fields.warehouseId`; gasolinera sin `fuelStationId`, inactiva o inexistente → `400 VALIDATION_ERROR` con `fields.fuelStationId`. Se validan en el servicio, no en el esquema, para que `fields` salga con el nombre pelado.
- **Rótulos:** el backend compone `label` desde el catálogo (`Gasolinera · <name>`, `Almacén · <name>`, `Comida`); la UI muestra ese rótulo con su tiempo de servicio en la fila.
- **Contrato:** la historia estrecha `special_stop_rules` —sin entregas solo admite la gasolinera como única parada—; se anota como desvío consciente para el dueño de la arquitectura.
- **Riesgo medio:** la comprobación extra es que agregar y quitar una comida devuelve el total y las horas a como estaban.

## Verification

**Commands:**
- `pnpm test` -- expected: `core`, `dispatch-trips.test.ts`, `dispatch.test.tsx` e `infra.test.ts` verdes; integración omitida sin `TEST_DATABASE_URL`.
- `pnpm typecheck` y `pnpm build` -- expected: sin errores.
- `$env:TEST_DATABASE_URL='postgres://…'; pnpm --filter @geokontrol/api test` -- expected: las seis filas de `Verification` de la historia verdes contra PostgreSQL.

**Registro de ejecución (anotado el 2026-12-28; corridas del 2026-12-10):**
- Ejecutor: sesión de construcción `bmad-build` en local, con revisión `quick` en las pasadas 1 y 2, y CI `Build, Typecheck & Test` de GitHub Actions; la integración de cierre la ejecutó la sesión de retrospectiva E02 el 2026-12-10.
- Resultado: local, tras parches, `pnpm test` con `core` 17, `api` 48 y `web` 52 verdes (integración omitida sin `TEST_DATABASE_URL`), `pnpm typecheck` y `pnpm build` sin errores; CI en `b174772` y `96d818e`: `success`; integración `12/12` en dos corridas contra PostgreSQL 18 desechable, con las filas `E02-S4` cubiertas.
