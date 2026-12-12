---
title: 'La tripulación no se corrige con un miembro desactivado (9.5)'
type: bugfix
ticket: '5'
created: '2026-12-11'
status: built
baseline_revision: '974f4cb649932d3c49a1dc3d87f87f54758edffa'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/epic-catalogos-operativos-retrospective.md
  - _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/EXPERIENCE.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** BUG-01, BUG-02, BUG-03, BUG-04, BUG-05, BUG-06, BUG-07, BUG-08 (ticket); `INV-19`; `E09-REQ-25`, `E02-REQ-26` (referencias)

**Problem:** La corrección de tripulación siembra los ids desde el detalle del viaje, que incluye a los desactivados, pero dibuja las casillas solo con el catálogo activo. El miembro desactivado no aparece, no se puede quitar y cada guardado lo envía; la API rechaza la corrección completa con `400`. El supervisor ya no puede cambiar al operador ni a los demás ayudantes.

**Approach:** Exponer `isActive` en el ayudante del detalle del viaje y usarlo en el panel: el asignado desactivado se dibuja atenuado con la píldora `Inactiva` y un `Quitar` que lo saca del payload. El operador desactivado se muestra como opción `(inactivo)` y debe cambiarse por uno activo. La API sigue rechazando ids desactivados en la escritura.

## Boundaries & Constraints

**Always:** `INV-19` (la unidad no se cambia). El payload sigue siendo `operatorId` + `assistantIds`, sin `unitId`. La API conserva la regla de rechazar miembros desactivados aunque ya estuvieran asignados (decisión del dueño). `isActive` en `TripAssistant` es un campo de lectura aditivo; `updateTripCrew` no cambia. El patrón visual es la fila inactiva del catálogo: atenuada, píldora `Inactiva` y su acción en lugar de la casilla.

**Never:** Admitir ids desactivados en `updateTripCrew` ni en el contrato de escritura; tocar la pantalla de catálogos, el armado de viaje o la base de datos; agregar un estado nuevo de tripulación; borrar al miembro del viaje sin que el supervisor lo quite; inferir la inactividad comparando con el catálogo (el catálogo es una instantánea y puede faltar).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| BUG-01 | INACTIVE_ASSISTANT_VISIBLE | Viaje con un ayudante desactivado | La corrección lo muestra atenuado con la píldora `Inactiva` | — |
| BUG-01 | INACTIVE_OPERATOR_VISIBLE | El operador del viaje está desactivado | El selector lo muestra como opción `(inactivo)` y seleccionado | — |
| BUG-02 | REMOVE_ASSISTANT | El supervisor pulsa `Quitar` en el ayudante inactivo | El id sale de `crewAssistantIds` y del payload | — |
| BUG-03 | SAVE_WITHOUT_INACTIVE | Se guarda sin miembros inactivos | `PATCH /crew` responde `200` y el detalle muestra la tripulación nueva | — |
| BUG-04 | AUDIT | Guardado aceptado | El evento `crew_corrected` conserva autor, hora y valores anterior/nuevo | — |
| BUG-05 | INACTIVE_REJECTED | El payload todavía lleva un id desactivado | La API responde `400 VALIDATION_ERROR` con el campo del miembro | El panel muestra el mensaje en la banda de acción |
| BUG-06, INV-19 | UNIT_FIXED | Se cambia el operador con un ayudante inactivo presente | El payload no lleva `unitId` y la unidad no cambia | — |
| BUG-07 | REGRESSION | La suite corre la corrección con un desactivado | Falla sin el arreglo y pasa con él | — |
| BUG-08 | NO_FIX_NEEDED | La reproducción se corre antes de editar | Si ya pasa, se registra en `Notes` y el bug se cierra sin cambio | — |
| — | CATALOG_UNAVAILABLE | `props.catalogs === null` | El panel dibuja a los asignados del detalle con su `isActive`; no inventa inactivos | — |
| — | STALE_CATALOG | El catálogo no refleja la desactivación o un alta reciente | La marca sale del detalle del viaje, no del catálogo | — |

</frozen-after-approval>

## Code Map

- `packages/core/src/schemas.ts:1098-1103` -- `TripAssistantSchema`: agregar `isActive: z.boolean()`.
- `apps/api/src/dispatch/trips.ts:1147-1163` -- la lectura de tripulantes une `assistants`; sumar `a.is_active` al `SELECT` y al mapa `TripAssistant`.
- `_bmad-output/.../contract.yaml:211-214` -- bloque `TripAssistant`: declarar `isActive: boolean`.
- `apps/web/src/pages/dispatch/TripsPanel.tsx:123-127` -- siembra desde el detalle; añadir `openCrewEditor` que resiembre al abrir (el efecto no corre al reabrir).
- `apps/web/src/pages/dispatch/TripsPanel.tsx:182-189` -- fuentes de operadores y ayudantes; la lista de ayudantes pasa a ser unión por id del detalle y del catálogo activo.
- `apps/web/src/pages/dispatch/TripsPanel.tsx:378-431` -- bloque `crewEditing`: opción `(inactivo)`, fila inactiva con `Quitar`, guardar y cancelar.
- `apps/web/src/pages/AdminCatalogosPage.tsx:438` y `apps/web/src/pages/admin/CatalogListPanel.tsx:595-610` -- patrón visual de referencia (fila atenuada y píldora).
- `apps/web/test/dispatch.test.tsx:1984-2010` -- `buildDetail` admite `overrides`; `crew` debe venir completo. `:211-218` `CATALOGS` no se toca. `:2303-2345` prueba base de la corrección.
- `apps/api/test/api.integration.test.ts:3038-3074` -- corrección de tripulación de E02-S5 en un viaje `asignado`; punto para el rechazo y la aceptación contra PostgreSQL.

## Tasks & Acceptance

**Execution:**
- [x] Reproducir antes de editar: con el código actual, `PATCH /crew` con un ayudante desactivado responde `400`; registrarlo en `Notes` (BUG-08).
- [x] `packages/core/src/schemas.ts` -- agregar `isActive` a `TripAssistantSchema`; `apps/api/src/dispatch/trips.ts` -- leer `a.is_active` y mapearlo; `contract.yaml` -- declararlo en `TripAssistant` -- el detalle pasa a decir quién está inactivo (BUG-01).
- [x] `apps/web/src/pages/dispatch/TripsPanel.tsx` -- unión por id de ayudantes asignados (detalle, con `isActive`) y activos del catálogo; fila atenuada con píldora `Inactiva` y botón `Quitar <nombre>` con `data-testid="crew-inactive-assistant"`; opción `(inactivo)` para el operador; `openCrewEditor` resiembre al abrir; conteo y tope con `crewAssistantIds.length` -- BUG-01, BUG-02.
- [x] `apps/web/src/pages/dispatch/TripsPanel.tsx` -- payload `operatorId` + `assistantIds` sin `unitId` y sin los ids quitados; la banda muestra el `400` y el detalle se relee -- BUG-03..06.
- [x] `apps/web/test/dispatch.test.tsx` -- dos casos: ayudante inactivo (fila, `Quitar`, payload sin el id, unidad ausente, `Quitar`+`Cancelar`+reabrir vuelve a mostrarlo) y operador inactivo (opción marcada y cambio a uno activo); `CATALOGS` intacto, cada caso pasa su `catalogs` y su `crew` -- BUG-01..03, BUG-06, BUG-07.
- [x] `apps/api/test/api.integration.test.ts` -- tras las aserciones de tripulación de E02-S5 (`:3038-3074`): desactivar un ayudante con `UPDATE assistants SET is_active = false`, `PATCH /crew` con él responde `400` con `fields.assistantIds`; sin él responde `200`, el evento `crew_corrected` queda con autor y hora; restaurar `is_active` -- BUG-03..05.

**Acceptance Criteria:**
- BUG-01: WHEN el supervisor abre la corrección de tripulación de un viaje con un miembro desactivado, el sistema shall mostrar ese miembro señalado como inactivo.
- BUG-02: WHEN el supervisor quita al miembro desactivado, el sistema shall dejar de enviarlo al guardar.
- BUG-03: WHEN la tripulación enviada no lleva miembros desactivados, el sistema shall aceptar la corrección.
- BUG-04: WHEN el sistema acepta la corrección, el sistema shall registrar autor, hora y valores anterior y nuevo.
- BUG-05: IF la tripulación enviada lleva un miembro desactivado, THEN el sistema shall rechazar el guardado con `400 VALIDATION_ERROR` y el campo del miembro.
- BUG-06: WHEN el supervisor cambia el operador de un viaje con un miembro desactivado, el sistema shall conservar la unidad del viaje.
- BUG-07: WHEN la suite corre la corrección con un miembro desactivado, la prueba shall fallar sin el arreglo y pasar con él.

## Implementation Notes

**BUG-08 — reproducción antes de editar.** Con el código anterior a este cambio se añadió temporalmente un caso al doble de `Pool` de `apps/api/test/dispatch-trips.test.ts`: viaje `asignado` con un ayudante guardado, `UPDATE` de `is_active` a `false` (en el doble, `assistants.get(id).is_active = false`) y `PATCH /trips/:id/crew` con el mismo id → **`400 VALIDATION_ERROR` con `fields.assistantIds`**; el mismo `PATCH` sin el id → **`200`**. La reproducción se retiró después: el defecto existe y la regresión permanente queda en `api.integration.test.ts` (contra PostgreSQL) y en `dispatch.test.tsx` (pantalla).

**Cambios entregados.**
- `TripAssistantSchema` gana `isActive` (lectura aditiva); `loadTripDetail` suma `a.is_active` al `SELECT` de `trip_assistants` y lo mapea. `contract.yaml` lo declara en `TripAssistant`.
- `TripsPanel`: la corrección de tripulación se siembra con `openCrewEditor` al abrir; los ayudantes son la unión por id del detalle (con su `isActive`) y los activos del catálogo; el inactivo asignado se dibuja atenuado, con la píldora `Inactivo` (misma palabra que el catálogo de ayudantes) y `Quitar <nombre>` (`data-testid="crew-inactive-assistant-<id>"`, uno por fila), y desaparece de la lista y del payload al quitarlo. El operador **del detalle siempre manda**: se quita del catálogo activo y se antepone con su `isActive` real, así que una instantánea que aún lo diga activo no gana; se rotula `(inactivo)` y añade el aviso para cambiarlo, con un botón `Reintentar catálogo` (prop `onReloadCatalogs` desde `DispatchPage`) cuando `props.catalogs` es `null`. El payload sigue siendo `operatorId` + `assistantIds`, sin `unitId`, y la banda de acción ya mostraba el `400` con el detalle releído.
- `updateTripCrew` **no** cambia: la API sigue rechazando ids desactivados (decisión del dueño), y se probó que acepta la corrección en cuanto el inactivo sale del payload.

**Fixtures ajustados por el campo nuevo (no estaban en el Code Map).** El `SELECT` de `trip_assistants` del doble de `Pool` (`dispatch-trips.test.ts:1229`) devuelve ahora `is_active`, y las dos igualdades exactas sobre `crew.assistants` (`dispatch-trips.test.ts:2963` y `api.integration.test.ts:2139`) incluyen `isActive: true`. Sin eso el esquema de respuesta rechaza el detalle y las pruebas fallan por una razón ajena al defecto.

**Regresión verificada (BUG-07).** Con `TripsPanel.tsx` revertido a la unión solo-catálogo (y sin resiembra al abrir), los dos casos nuevos fallan — `Unable to find an element by: [data-testid="crew-inactive-assistant"]` y el selector mostrando el operador activo en vez del inactivo — y pasan con el arreglo.

**Filas de matriz cubiertas además de lo planeado.** `CATALOG_UNAVAILABLE` (`catalogs` en 500 → `props.catalogs === null`: los asignados del detalle se dibujan con su `isActive`, con dos inactivos y quitando uno de ellos), `STALE_CATALOG` (el catálogo dice `isActive: true` y el detalle `false`: gana el detalle, sin casilla ni fila duplicada) y `INACTIVE_REJECTED` en el panel (guardar sin quitar al inactivo → la banda muestra el `400 VALIDATION_ERROR` y la fila sigue visible) están en `apps/web/test/dispatch.test.tsx`, junto con el cambio de operador con un inactivo presente (BUG-06) y el `Reintentar catálogo` del aviso cuando falta la lista. Las tres filas de la matriz pasaron con el código entregado; los hallazgos de la revisión (operador del catálogo ganándole al detalle, píldora `Inactiva` frente a `Inactivo`, testid repetido y aviso sin salida) sí exigieron cambio.

## Plan Change Log

- Ninguno sobre la intención congelada. Se añadieron dos ajustes de fixtures que el Code Map no listaba (doble de `Pool` y las dos igualdades exactas de `crew.assistants`), ambos consecuencias obligatorias de exponer `isActive` en `TripAssistant`.

## Review Triage Log

| Finding | Verdict | Route | Evidence and action |
|---|---|---|---|
| El operador inactivo con un catálogo viejo se muestra como activo: `operatorOptions` devuelve la versión del catálogo si el id está, y el detalle dice `isActive: false` | medium | patch | `TripsPanel.tsx:247-252`: `active.some(id)` hace ganar la instantánea; el detalle debe mandar siempre. Se reordena a `[assigned, ...resto]` y se prueba con el operador repetido. |
| Con `catalogs === null` y operador inactivo, el aviso pide elegir uno activo que el selector no ofrece | medium | patch | El selector solo tiene al asignado; se añade `onReloadCatalogs` desde `DispatchPage` y un `Reintentar catálogo` en el aviso para salir del callejón. |
| BUG-06 / `UNIT_FIXED` no se ejerce: ningún caso cambia el operador con un inactivo presente | medium | patch | En la prueba del ayudante inactivo el operador no cambia, y en la del operador no hay inactivo. Se cambia el operador en el primer caso y se afirma el payload. |
| La píldora `Inactiva` no coincide con la fila inactiva del catálogo, que para ayudantes pinta `Inactivo` | low | patch | `CatalogListPanel.tsx:596-609` con `activeWord: 'activo'`; se alinea el texto y las pruebas. |
| `data-testid="crew-inactive-assistant"` se repite con dos inactivos y `getByTestId` lanza | low | patch | Se hace único por id y se ajustan las consultas; el caso de dos inactivos queda representable. |
| El bloque de tripulación del armado (`CrewBlock.tsx`) muestra `Sin operador` y descarta cambios con un miembro desactivado | medium | defer | Anterior a este cambio y fuera del intent (la corrección del viaje es el ticket); el armado no envía tripulación en `updateTripStops`. Entrada en `deferred-work.md`. |

## Design Notes

- **Dato autoritativo.** `isActive` viaja en el detalle del viaje, no se infiere del catálogo: el catálogo es una instantánea que puede no incluir una desactivación reciente ni un alta nueva. Si `props.catalogs` es `null`, los asignados del detalle se siguen dibujando.
- **Lista de ayudantes.** Unión por `assistantId`: los asignados del detalle (con su `isActive`) más los activos del catálogo que no estén asignados. Los activos van con casilla; los inactivos, con la fila atenuada y `Quitar <nombre>`. El id quitado desaparece de la lista y del payload; no se puede volver a agregar en la misma edición.
- **Reabrir.** `openCrewEditor` resiembra `crewOperatorId` y `crewAssistantIds` desde `detail` cada vez que se abre; si no, quitar y cancelar dejaría el borrado hecho en memoria y un guardado posterior borraría al miembro sin querer. Tras un error, `run` relee el detalle y la siembra repone lo que no se guardó.
- **Tope de cinco.** El rótulo `(n/5)` y la regla de deshabilitar usan `crewAssistantIds.length`: el inactivo ocupa lugar hasta que se quita, y quitarlo libera uno.
- **Operador.** El selector es la unión del catálogo activo y el operador del viaje si falta; se marca `(inactivo)` cuando su `isActive` es falso y se añade el aviso `El operador asignado está inactivo; elige uno activo para guardar.` El guardado sigue habilitado; si se intenta con él, la API responde `400` y la banda lo muestra (BUG-05).
- **Píldora.** `Inactiva`, como fija el ticket y el patrón de la fila inactiva. El resumen del drawer no cambia: BUG-01 aplica al bloque de corrección.

## Verification

**Commands:**
- `pnpm --filter @geokontrol/web test` -- esperado: `dispatch.test.tsx` verde con los dos casos nuevos.
- `pnpm --filter @geokontrol/api test` -- esperado: verde; los 15 casos de integración se omiten sin base.
- `$env:TEST_DATABASE_URL='postgres://…'; pnpm --filter @geokontrol/api exec vitest run test/api.integration.test.ts` -- esperado: 15/15 contra PostgreSQL 18, con el rechazo y la aceptación del inactivo.
- `pnpm typecheck` -- esperado: sin errores.

**Ambiente:** PostgreSQL 18 desechable en `localhost:55432`; la pantalla se prueba en jsdom como el resto de las vistas del despacho.
