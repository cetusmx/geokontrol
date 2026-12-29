---
title: 'Tripulación, disponibilidad y publicación (E02-S3)'
type: feature
ticket: '3'
created: '2026-12-10'
status: done
baseline_revision: '56f9a7eb635df0d849a42ea6cb495c5ba88476bf'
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

**Traces:** E02-REQ-37, E02-REQ-38, E02-REQ-39, E02-REQ-40, E02-REQ-42; OKR-1; INV-15

**Problem:** El armado guarda unidad y operador, pero no ayudantes: `trip_assistants` nunca se escribe y el detalle devuelve la tripulación incompleta. Tampoco avisa que el operador ya va en otro viaje abierto, y la unidad ocupada solo se descubre al guardar.

**Approach:** Aceptar `assistantIds` (0..5) y persistirlos con posición; leer la ocupación de unidad y operador y avisarla en el bloque antes de guardar; exigir confirmación explícita del operador ocupado y registrarla; completar el detalle consultable con ayudantes y datos de entrega por pedido.

## Boundaries & Constraints

**Always:** `INV-15` (aislamiento por empresa; ninguna tabla lleva columna de empresa). La unidad con viaje abierto se rechaza por el índice parcial único `trips_open_unit_uidx`, nunca por un `SELECT` previo. El operador ocupado se avisa y se confirma; nunca se impide con un índice. Asignar ayudantes no reescribe la ruta planeada ni sus versiones.

**Never:** Corregir la tripulación de un viaje guardado (`E02-REQ-26`, historia 5); arranque, anulación, cancelaciones, tablero y pestaña `Viajes` (historia 5); paradas de gasolinera, comida o almacén (historia 4); alta o edición de catálogos (E09); autenticación por dispositivo y cola sin conexión (E03); geocodificar o estimar tiempos a mano.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E02-REQ-37 | ASSISTANTS | Dos ayudantes activos al guardar | Dos filas `trip_assistants` con posición 1 y 2; el detalle las devuelve con nombre y posición | No error expected |
| E02-REQ-37 | TOO_MANY | Seis ayudantes | Nada se guarda | `400 TRIP_TOO_MANY_ASSISTANTS` |
| E02-REQ-37 | ASSISTANT_INVALID | Ayudante inactivo, inexistente o repetido | Nada se guarda | `400 VALIDATION_ERROR`, `fields.assistantIds` |
| E02-REQ-38 | UNIT_BUSY | Unidad con viaje `asignado` o `en_curso` | Rechazo con unidad y folio visibles en el bloque | `409 TRIP_UNIT_BUSY` (`unitCode`, `conflictTripNumber`) |
| E02-REQ-39 | UNIT_RELEASED | Viaje previo `cancelado` o `cerrado` (fixture SQL) | El segundo viaje del día se guarda con la misma unidad | No error expected |
| E02-REQ-40 | OPERATOR_BUSY | Operador en otro viaje abierto, sin confirmar | Aviso en el bloque; el guardado se rechaza | `409 TRIP_OPERATOR_BUSY` (`operatorName`, `conflictTripNumber`) |
| E02-REQ-40 | OPERATOR_CONFIRMED | El supervisor confirma | Viaje guardado; `trip_created` lleva `operatorBusyConfirmed` y el folio en conflicto, con autor y hora | No error expected |
| E02-REQ-42 | DETAIL | Consultar el viaje guardado | Paradas con orden y horas, ruta vigente, ayudantes y por pedido folio, cliente, domicilio, teléfono y ventana | `404 TRIP_NOT_FOUND` |

## Decisions

- **Ocupación antes de guardar:** la UI la obtiene de una lectura propia del despacho, `GET /api/v1/dispatch/crew-availability?unitId&operatorId` (solo `supervisor`), que devuelve el viaje abierto de la unidad y del operador sin filtrar por fecha; se consulta al abrir el armado y al cambiar la tripulación. Es un endpoint fuera del contrato adoptado: se registra como desvío consciente y se deja nota al dueño de la arquitectura para incorporarlo al contrato de la épica.
- **Pestaña `Viajes`:** el listado `GET /api/v1/dispatch/trips` y la pestaña `Viajes` quedan en la historia 5; aquí `E02-REQ-42` se verifica por API como guarda de regresión.

</frozen-after-approval>

## Code Map

- `packages/core/src/schemas.ts:878-948,990-1000` -- el detalle ya describe ayudantes con posición; `SaveTripRequestSchema` no tiene `assistantIds`. Aquí entran el arreglo y el DTO de ocupación.
- `packages/core/src/errors.ts:41-48` -- `TRIP_OPERATOR_BUSY` y `TRIP_TOO_MANY_ASSISTANTS` existen sin uso; no se agregan códigos.
- `apps/api/src/dispatch/trips.ts:865-1191` (`saveTrip`), `:691-859` (`loadTripDetail`) -- unidad y operador activos en `:915-934`; pedidos validados en `:946-983` y `INSERT INTO trips` en `:985-1001`; `trip_created` en `:1134-1153`. El detalle ya trae ayudantes (`:695-711`), paradas con `etaAt` y por pedido folio, cliente, domicilio, teléfono y ventana.
- `apps/api/src/dispatch/trip-routes.ts:101-142` -- descarta `assistantIds` y `confirmOperatorBusy`; ahí mismo la lectura de ocupación, con el patrón de `catalog-routes.ts:22-31`.
- `infra/migrations/202612090003_dispatch_trips.sql:38-44` -- `trip_assistants` ya tiene PK `(trip_id,assistant_id)`, `position` 1..5 y `UNIQUE (trip_id,position)`; sin migración.
- `apps/api/test/dispatch-trips.test.ts:156-776` (doble de `Pool`), `:1581-1634` (unidad ocupada) -- faltan un almacén de ayudantes y de estado de viajes, y manejadores de la ocupación del operador.
- `apps/api/test/api.integration.test.ts:1960-2057` -- segundo viaje con el mismo operador (`:1980-2005`), doble guardado (`:2007`) y pedido cancelado que debe seguir respondiendo `SHIPMENT_CHANGED` (`:2036-2049`).
- `apps/web/src/pages/dispatch/ArmadoPanel.tsx:8-56,246-253` -- renderiza `CrewBlock`; los props nuevos atraviesan este componente.
- `apps/web/src/pages/dispatch/CrewBlock.tsx:1-87` -- solo unidad y operador; aquí entran ayudantes y aviso de ocupación.
- `apps/web/src/pages/DispatchPage.tsx:447-465`, `:758-775` (`resetArmado`), `:936-976` (`handleSave`), `:1205-1240` (props del panel) -- estado de ayudantes, confirmación y mensaje de unidad ocupada.
- `apps/web/src/lib/api.ts:37-67` (`formatApiError`), `:355-382` -- hoy pega los `fields` al mensaje; la UI compone desde `fields` para los dos códigos de ocupación y agrega la lectura de disponibilidad.
- `apps/web/test/dispatch.test.tsx:146-153`, `:233-279`, `:307-426`, `:1040-1069` -- catálogos, detalle guardado, doble de `fetch` y aserciones de tripulación.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/schemas.ts` -- `assistantIds` opcional (arreglo de uuid, sin tope en el esquema) en `SaveTripRequestSchema` y DTO `CrewAvailability` con `unit`/`operator` nulos o `{tripId, tripNumber, status}` -- el tope lo decide el backend para responder con su código y ningún guardado existente deja de validar.
- [x] `apps/api/src/dispatch/trips.ts` -- cargar ayudantes activos en el orden pedido y rechazar repetidos, desconocidos y más de cinco; insertarlos con `position = índice + 1`; después de `INSERT INTO trips` consultar el viaje abierto del operador excluyendo el recién creado y exigir `confirmOperatorBusy`; sumar `operatorBusyConfirmed` y `conflictTripNumber` al `trip_created`; implementar `loadCrewAvailability(unitId, operatorId)` sin filtro de fecha -- `E02-REQ-37`, `E02-REQ-40`.
- [x] `apps/api/src/dispatch/trip-routes.ts` -- reenviar `assistantIds` y `confirmOperatorBusy` y registrar `GET /api/v1/dispatch/crew-availability` con `roles: ['supervisor']` y respuesta `CrewAvailability` -- `E02-REQ-38`, `E02-REQ-40`.
- [x] `apps/api/test/dispatch-trips.test.ts` -- almacén de ayudantes y de estado de viajes en el doble de `Pool`, más el manejador de ocupación; pruebas de posiciones, tope de cinco, ayudante inválido, operador ocupado con y sin confirmación (leyendo `auditEvents` con autor y hora), unidad liberada por `cancelado` y por `cerrado` y detalle completo como guarda de regresión -- `E02-REQ-37..40`, `E02-REQ-42`.
- [x] `apps/api/test/api.integration.test.ts` -- PostgreSQL real: ayudantes persistidos, confirmación registrada, unidad libre tras `cancelado` y tras `cerrado` (fixture SQL), y las expectativas existentes de `TRIP_UNIT_BUSY`, `DRAFT_EXPIRED` y `SHIPMENT_CHANGED` intactas -- `E02-REQ-39`.
- [x] `apps/web/src/pages/dispatch/CrewBlock.tsx` y `ArmadoPanel.tsx` -- resumen con número de ayudantes, selector de hasta cinco con nombres, avisos de unidad y operador ocupados en `warn` dentro de una región viva y confirmación en línea, atravesando los props de `ArmadoPanel` -- `E02-REQ-37`, `E02-REQ-38`, `E02-REQ-40`.
- [x] `apps/web/src/pages/DispatchPage.tsx` y `apps/web/src/lib/api.ts` -- estado de ayudantes, disponibilidad pedida al abrir el armado y al cambiar la tripulación (si falla, el armado sigue y el guardado decide), limpieza en `resetArmado`, guardado con ayudantes y confirmación, y mensaje de unidad ocupada con folio compuesto desde `fields` -- `E02-REQ-38`, `E02-REQ-40`.
- [x] `apps/web/test/dispatch.test.tsx` -- ayudantes en el payload, tope de cinco, aviso y confirmación del operador, rechazo por unidad ocupada con folio y lectura de disponibilidad caída -- `E02-REQ-37..40`.

**Acceptance Criteria:**
- E02-REQ-37: El supervisor shall poder asignar de cero a cinco ayudantes activos del catálogo al armar el viaje.
- E02-REQ-37: La UI shall mostrar el nombre de cada ayudante sin pedirle cuenta de sistema.
- E02-REQ-37: WHEN el supervisor guarda el viaje con ayudantes, el backend shall guardar cada uno con su posición.
- E02-REQ-37: IF el armado lleva más de cinco ayudantes, THEN el backend shall rechazar el guardado con `TRIP_TOO_MANY_ASSISTANTS`.
- E02-REQ-37: WHEN se consulta el viaje guardado, el backend shall devolver sus ayudantes con nombre y posición.
- E02-REQ-38: IF la unidad elegida ya tiene un viaje `asignado` o `en_curso`, THEN el backend shall rechazar el guardado con `TRIP_UNIT_BUSY`.
- E02-REQ-38: IF el guardado se rechaza por unidad ocupada, THEN la UI shall nombrar la unidad y el folio del viaje abierto.
- E02-REQ-39: WHEN la unidad no tiene viaje abierto, el sistema shall permitirle otro viaje el mismo día.
- E02-REQ-39: WHEN un viaje queda `cerrado` o `cancelado`, el sistema shall liberar su unidad para otro viaje.
- E02-REQ-40: IF el operador elegido ya va en un viaje `asignado` o `en_curso`, THEN la UI shall avisarlo antes de guardar.
- E02-REQ-40: IF el operador está ocupado y el supervisor no confirma, THEN el backend shall rechazar el guardado con `TRIP_OPERATOR_BUSY`.
- E02-REQ-40: WHEN el supervisor confirma el operador ocupado, el backend shall guardar el viaje y registrar la confirmación con autor y hora.
- E02-REQ-42: WHEN se consulta el viaje guardado, el backend shall devolver paradas, orden, ruta vigente, horas estimadas y datos de entrega.
- E02-REQ-42: El detalle del viaje shall incluir por pedido folio, cliente, domicilio, teléfono y ventana de entrega.

## Design Notes

- **Orden de validación del guardado:** reservas → unidad y operador activos → ayudantes → folio → pedidos → `INSERT INTO trips` → ocupación del operador (excluyendo el viaje recién creado) → paradas y ruta. Así el índice parcial sigue ganando con `TRIP_UNIT_BUSY` (`E02-REQ-38`), el pedido cancelado sigue ganando con `SHIPMENT_CHANGED` y las pruebas existentes de `dispatch-trips.test.ts:1581-1634` y `api.integration.test.ts:1980-2049` no cambian; un rechazo del operador revierte la transacción sin dejar viaje.
- **Ayudantes:** sin `.max` en el esquema (respondería `VALIDATION_ERROR` en vez de `TRIP_TOO_MANY_ASSISTANTS`); el duplicado se rechaza antes de la PK y la posición es el índice de la lista enviada. Si la pre-validación no cubriera un caso, el `CHECK`/`UNIQUE` de `trip_assistants` sería un 500: por eso se validan activos, repetidos y tope en el backend.
- **Ocupación:** una lectura devuelve el viaje abierto de la unidad y del operador, pedida al abrir el armado y al cambiar la tripulación. Si esa lectura falla, el armado sigue: el guardado vuelve a decidir. La UI compone el aviso de `TRIP_UNIT_BUSY` y `TRIP_OPERATOR_BUSY` desde `fields` con `formatTripFolio` en lugar de dejar que `formatApiError` pegue los valores al mensaje, para no duplicar el nombre ni el folio.
- **Confirmación:** banda en línea en el bloque de tripulación (`Guardar igual` / `Cancelar`), no modal, según D-8, dentro de una región viva; confirmar reenvía el guardado sin perder el armado y la bitácora recibe `operatorBusyConfirmed` con el folio del viaje en conflicto.
- **Riesgo medio:** la comprobación extra es que confirmar el operador ocupado deja autor, hora y folio en conflicto en la bitácora.

## Verification

**Commands:**
- `pnpm test` -- expected: `core`, `dispatch-trips.test.ts`, `dispatch.test.ts`, `infra.test.ts` y `dispatch.test.tsx` verdes; integración omitida sin `TEST_DATABASE_URL`.
- `pnpm typecheck` y `pnpm build` -- expected: sin errores.
- `$env:TEST_DATABASE_URL='postgres://…'; pnpm --filter @geokontrol/api test` -- expected: ayudantes, confirmación y unidad liberada verdes contra PostgreSQL.

**Registro de ejecución (anotado el 2026-12-28; corridas del 2026-12-10):**
- Evidencia existente, no salida local de esta historia: el plan no conservó una corrida local propia; se registra la de CI y la de la retrospectiva E02.
- Ejecutor: sesión de construcción `bmad-build` con revisión `quick` y CI `Build, Typecheck & Test` de GitHub Actions; la corrida de integración de cierre la ejecutó la sesión de retrospectiva E02 el 2026-12-10.
- Resultado: CI en `b174772` (el push agrupó `e046888` con `b174772`): `success`; corrida de la retrospectiva (2026-12-10): `core` 17/17, `api` 74 verdes y 12 omitidas sin `TEST_DATABASE_URL`, `web` 62/62, `pnpm typecheck` y `pnpm build` limpios, e integración `12/12` en dos corridas contra `postgres:18-alpine` desechable.

## Review Triage Log

Quick lens (`quick`), pass 1. No loopback: every surviving finding was a defect inside the change with a small fix.

| Finding | Verdict | Route | Evidence and action |
|---|---|---|---|
| El rechazo por unidad ocupada deja armada la banda de confirmación del operador | medium | patch | Confirmado en `DispatchPage.tsx:1078-1086`: la rama fija `saveUnitBusy` y retorna sin limpiar `confirmingOperatorBusy` ni `saveOperatorBusy`, así que tras "Guardar igual" fallido por `TRIP_UNIT_BUSY` la banda sigue ofreciendo un guardado que no puede funcionar. Parcheado: la rama limpia ambos. |
| El estado del rechazo (`saveUnitBusy`/`saveOperatorBusy`) sobrevive a una lectura de disponibilidad nueva | low | patch | Confirmado: `refreshCrewAvailability` solo escribe `availability`, así que un aviso de rechazo y su folio seguían visibles aunque la lectura devolviera `null` (viaje ya cerrado o anulado). Parcheado: una lectura exitosa reemplaza ambos estados de rechazo. |
| La comprobación de operador ocupado no está serializada entre fechas operativas | false | — | `AD-21`: "la ocupación del operador **no** se restringe así, porque `E02-REQ-40` exige avisar y pedir confirmación, no impedir". Dos guardados concurrentes que no se ven dejan sin cumplir la premisa del AC ("IF el operador está ocupado"); el diseño acepta que la confirmación, no el índice, sostiene la regla. |
| El aviso de operador ocupado no está en la línea compacta de tripulación | low | patch | `EXPERIENCE.md:52` pide el aviso "siempre en la misma línea en `warn`"; la implementación lo pintaba bajo los selectores. Parcheado dentro de `crew-summary`, conservando la región viva. |
| La banda de confirmación vive dentro de la región viva y el foco se pierde al desmontarla | low | patch | Confirmado en `CrewBlock.tsx`: `Guardar igual` y `Cancelar` quedan dentro de `role="status" aria-live="polite"` y al cerrar la banda el foco cae al `body`. Parcheado: controles fuera de la región viva y foco devuelto a `Guardar viaje`. |
| `GET /dispatch/crew-availability` y `CrewAvailability` no están en `contract.yaml` | false | — | Las decisiones congeladas autorizan el desvío y encargan la nota al dueño de la arquitectura, registrada en el `.memlog.md` de la épica; el rol `supervisor` es el que fija la intención. |
| `tickets.toml:74-75` describe asignar ayudantes a un viaje ya guardado | defer | — | Anterior a la historia refinada, que dice que se eligen al armar; no lo causó este cambio. Registrado en `deferred-work.md`. |

Cerrado el 2026-12-10 por acuerdo con el dueño del backlog: la descripción y la verificación de la fila 3 en `tickets.toml` ahora dicen que los ayudantes se eligen al armar el viaje, y la verificación sigue la línea `Verify` de la historia (armado con dos ayudantes y operador ocupado, unidad liberada y detalle completo) en vez de prometer una asignación sobre un viaje ya guardado. La corrección de tripulación de un viaje guardado sigue en la historia 5 (`E02-REQ-26`).
