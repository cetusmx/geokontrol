---
title: 'Parámetros del despacho (E09-S3)'
type: feature
ticket: '3'
created: '2026-12-11'
status: built
baseline_revision: '6185a52dfb6ba76c988a4d38ce6172c4e83a7f61'
route: full
route_source: auto
risk: low
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/ux-epic-catalogos-operativos.md
  - _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/mockups/catalogos-1.html
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml
  - infra/migrations/202612090001_dispatch_catalogs.sql
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E09-REQ-19, E09-REQ-20, E09-REQ-21, E09-REQ-22; INV-15

**Problem:** La pestaña `Parámetros` de la pantalla de catálogos es de solo lectura: los dos valores de `company_settings` no se pueden editar, así que el tiempo de servicio por parada y el plazo de la reserva solo cambian por SQL.

**Approach:** Sumar una ruta de administración que guarde los dos parámetros acotados `1..240` con su autor y hora, sin moverlos cuando se guardan los mismos valores salvo la primera confirmación, y convertir la pestaña en un formulario con dos tarjetas que muestre el valor vigente, su rango y su efecto; el cálculo del viaje y el vencimiento de la reserva siguen leyendo el valor vigente en el backend.

## Boundaries & Constraints

**Always:** `INV-15` (aislamiento por empresa). Las cuatro columnas de `AD-25` (`stop_service_minutes` `1..240` con `15`, `dispatch_reservation_minutes` `1..240` con `20`, `dispatch_settings_updated_by`, `dispatch_settings_updated_at`) no cambian de nombre ni de tipo; no hay migración. Los parámetros se leen en cada operación (`loadDispatchSettings`), sin caché. El cálculo del plan y el vencimiento de la reserva siguen sólo en el backend (`INV-11`, `INV-13`). `PUT /api/v1/admin/company` sigue escribiendo sólo los datos de empresa. El `PUT` de parámetros crea la fila de empresa si no existe y escribe autor y hora cuando algún valor cambia **o** cuando todavía no hay autor; con autor previo y valores idénticos no escribe. El formulario marca en línea el valor fuera de rango y no lo envía; el `400` del servidor queda como respaldo.

**Never:** Historial de parámetros (diferido); editar los catálogos de `9.1`/`9.2`; estimar o sumar tiempos en la pantalla; tocar `trip_stops`, `trip_planned_routes` ni reservas existentes; calcular la reserva en el cliente.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E09-REQ-19 | SHOW | Abrir la pestaña `Parámetros` | Dos valores vigentes con su rango `1 a 240` y su efecto | — |
| E09-REQ-19 | SAVE_SERVICE | Guardar tiempo de servicio `20` | `200` y el valor queda vigente con autor y hora | `0`, `241` o `15.5`: marca en línea y sin petición; el `400` responde `fields.stopServiceMinutes` y el valor previo sigue |
| E09-REQ-20 | SAVE_RESERVATION | Guardar plazo `30` | `200`; una reserva nueva vence a los 30 minutos | `0` o `241`: marca en línea; el `400` responde `fields.dispatchReservationMinutes` sin escribir |
| E09-REQ-21 | AUDIT | Guardar con un valor distinto | `dispatch_settings_updated_by` y `..._at` con el autor y la hora | — |
| E09-REQ-21 | SAME_VALUES | Con autor previo, guardar los valores ya vigentes | `200`; autor y hora no cambian | — |
| E09-REQ-21 | FIRST_CONFIRM | Sin autor previo, guardar los valores por defecto | `200`; se estampa autor y hora | — |
| E09-REQ-19, 20 | MISSING_ROW | Guardar sin fila de empresa | La fila se crea con los dos valores, autor y hora | — |
| E09-REQ-22 | PLAN_SUM | Guardar un viaje con dos entregas tras dejar el tiempo en `20` | El plan suma `2 × 20` minutos sobre OSRM | — |
| E09-REQ-22 | RESERVATION_EXPIRY | Reservar un envío tras dejar el plazo en `30` | La reserva vence a los 30 minutos | — |
| E09-REQ-22 | SAVED_TRIP_INTACT | Cambiar el tiempo con un viaje ya guardado | Ruta, paradas y horas del viaje no cambian | — |
| INV-15 | SCHEMA | Inspeccionar `company_settings` | Sigue sin columna de empresa | — |

## Decisions

- **Primer guardado con los valores por defecto:** si los valores coinciden y `dispatch_settings_updated_by` es nulo, la ruta estampa autor y hora; con autor previo, guardar los mismos valores no los mueve (dueño, 2026-12-11). Así queda trazado quién confirmó los valores vigentes sin reescribir el pie en cada guardado idéntico.
- **Guardar sin cambios desde la pantalla:** el botón no se deshabilita por falta de cambios; guardar valores idénticos responde `200` y el pie sólo se mueve en la primera confirmación (dueño, 2026-12-11). El formulario puede así producir el caso `FIRST_CONFIRM`.

</frozen-after-approval>

## Code Map

- `infra/migrations/202612090001_dispatch_catalogs.sql:70-76` -- las cuatro columnas de parámetros y su `CHECK (1..240)`; no se tocan.
- `apps/api/src/dispatch/trips.ts:69-94` -- `loadDispatchSettings` lee los dos valores con respaldo `15`/`20`; `:170` alimenta el catálogo del despacho, `:673-686` el plan y `:3048` las reservas.
- `apps/api/src/dispatch/plan.ts:33-49,135-138` -- `serviceMinutesForStop` suma el tiempo de servicio por parada de entrega y lo congela en el plan.
- `apps/api/src/dispatch/reservations.ts:107,112-133,143-152` -- el vencimiento usa `reservationMinutes` del momento de reservar.
- `apps/api/src/admin/catalog-routes.ts:155-178` -- `mapSettings` y su `DispatchSettingsRow` (sin `dispatch_settings_updated_by`); `:308-316` la lectura del GET con el `LEFT JOIN` del autor; `:374-424` el patrón de `PATCH` transaccional con `FOR UPDATE`.
- `apps/api/src/admin/company-routes.ts:103-151` -- el `INSERT … ON CONFLICT` que crea la fila única de empresa; molde del `UPSERT` de parámetros.
- `packages/core/src/schemas.ts` -- `AdminDispatchSettingsSchema` ya existe con autor y hora; faltan el cuerpo del `PUT` y su tipo.
- `apps/web/src/pages/admin/DeferredCatalogPanel.tsx:4-18` -- la tarjeta de solo lectura actual; esta historia la reemplaza por el formulario y borra el archivo.
- `apps/web/src/pages/AdminCatalogosPage.tsx:693-707` -- franja única de la página; `:715-728` guardia de cambios; `:779-786` montaje de la pestaña `parametros`; `applyEntry` no toca `settings`.
- `apps/web/src/lib/api.ts` -- métodos de administración; falta el del `PUT`.
- `apps/web/src/pages/admin/CatalogListPanel.tsx` -- patrón de franja, guardado en vuelo, error de campo con `aria-invalid`/`aria-describedby` y guardia de cambios que el formulario debe repetir.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/schemas.ts` -- agregar `UpdateDispatchSettingsRequestSchema` (dos enteros `1..240`, estricto) y su tipo -- contrato API/web.
- [x] `apps/api/src/admin/catalog-routes.ts` -- `PUT /api/v1/admin/catalogos/parametros` con `roles: ['administrador']`: `SELECT stop_service_minutes, dispatch_reservation_minutes, dispatch_settings_updated_by … FOR UPDATE`; si no hay fila, `INSERT … ON CONFLICT (id) DO UPDATE`; escribir los dos valores más `dispatch_settings_updated_by = actor` y `updated_at = now()` sólo si algún valor cambió o el autor es nulo; responder `mapSettings` con el autor de `actor.fullName` -- `E09-REQ-19..21`.
- [x] `apps/web/src/lib/api.ts` -- `updateDispatchSettings` -- cliente de la pantalla.
- [x] `apps/web/src/pages/admin/DispatchSettingsPanel.tsx` (nuevo; borra `DeferredCatalogPanel.tsx`) -- dos tarjetas con nombre, rango `1 a 240`, valor vigente y hint de efecto; validación en línea que impide enviar fuera de rango o no entero; pie con `Último cambio`, `Descartar` y `Guardar parámetros` (siempre habilitado salvo petición en vuelo); franja por `onStrip` de la página; `onDirtyChange` y aviso de cambios sin guardar; `Guardando…`, envío único, `aria-invalid`/`aria-describedby`, roles `status`/`alert`, y estados de carga y carga fallida -- `E09-REQ-19..21`.
- [x] `apps/web/src/pages/AdminCatalogosPage.tsx` -- montar el formulario en `parametros` con los mismos callbacks que el panel de catálogos (`loading`, `failed`, `onStrip`, `onDirtyChange`, `unsavedWarning`), actualizar `catalogs.settings` con la respuesta y quitar el import del panel viejo -- `E09-REQ-21`.
- [x] `apps/api/test/admin-catalogs.test.ts` -- `PUT` válido, inválidos (`0`, `241`, `15.5`), mismos valores con autor (no mueve), primera confirmación con autor nulo (estampa), fila ausente (crea), segundo administrador, `403` y esquema sin columna de empresa -- filas de la matriz.
- [x] `apps/web/test/admin-catalogos.test.tsx` -- reescribir los dos casos de solo lectura, y cubrir valores vigentes y rango, marca en línea sin petición para `0`/`241`/`15.5`, guardado con franja y autor, guardado idéntico que no mueve el pie, primera confirmación, `400` de respaldo bajo el campo, guardia de cambios, carga fallida con `—` y fallo de red -- `E09-REQ-19..21`.
- [x] `apps/api/test/api.integration.test.ts` -- tiempo `20` y plazo `30`: viaje con dos entregas suma `40` minutos, reserva nueva vence a los 30, un viaje guardado no cambia al mover los parámetros, columnas de auditoría y la fila creada si faltaba -- `E09-REQ-21`, `22`.

**Acceptance Criteria:**
- E09-REQ-19: WHEN el administrador abre `Parámetros`, el sistema shall mostrar los dos valores vigentes con su rango `1..240`.
- E09-REQ-19: WHEN guarda el tiempo de servicio, el sistema shall aceptar un entero entre `1` y `240`; IF queda fuera o no es entero, THEN shall impedir el envío y marcar el campo, y el `400` del servidor shall responder con el campo y conservar el valor vigente.
- E09-REQ-20: WHEN guarda el plazo de la reserva, el sistema shall aceptar un entero entre `1` y `240`; IF queda fuera, THEN shall impedir el envío y marcar el campo, y el `400` shall no escribir.
- E09-REQ-21: WHEN guarda un valor distinto, o guarda por primera vez sin autor previo, el sistema shall registrar autor y hora y mostrarlos al pie.
- E09-REQ-21: WHEN con autor previo guarda los valores que ya estaban vigentes, el sistema shall no mover autor ni hora.
- E09-REQ-19, E09-REQ-20: WHEN guarda y la fila de empresa no existe, el sistema shall crearla con los valores, el autor y la hora.
- E09-REQ-22: WHEN un viaje se guarda después del cambio, el sistema shall sumar el tiempo de servicio vigente a cada parada de entrega.
- E09-REQ-22: WHEN se reserva un envío después del cambio, el sistema shall vencer la reserva con el plazo vigente.
- E09-REQ-22: WHEN cambian los parámetros, el sistema shall no modificar la ruta ni las horas de viajes ya guardados.
- INV-15: El sistema shall no agregar columna de empresa a `company_settings`.

## Implementation Notes

- **API.** `apps/api/src/admin/catalog-routes.ts` suma `PUT /api/v1/admin/catalogos/parametros` (`roles: ['administrador']`). Dentro de `withTransaction` bloquea la fila única con `SELECT … FROM company_settings c LEFT JOIN users a ON a.id = c.dispatch_settings_updated_by WHERE c.id = 1 FOR UPDATE OF c`, y escribe sólo si algún minuto cambió o si `dispatch_settings_updated_by` es nulo; con autor previo y valores idénticos devuelve la fila sin escribir. Sin fila, `INSERT … ON CONFLICT (id) DO UPDATE` la crea con los dos valores, el autor y `now()`. La respuesta es `mapSettings` con el autor del actor cuando escribe y el autor vigente cuando no. No se tocó `PUT /api/v1/admin/company` ni la lectura `GET /api/v1/admin/catalogos`.
- **Contrato.** `packages/core/src/schemas.ts` agrega `UpdateDispatchSettingsRequestSchema` (dos enteros `1..240`, `.strict()`, mensajes por campo) y su tipo; el `400` nombra `stopServiceMinutes` o `dispatchReservationMinutes` porque el esquema Zod viaja en `schema.body`.
- **Sin caché ni migración.** `loadDispatchSettings` sigue leyendo `company_settings` en el catálogo, el plan y la reserva, así que el viaje guardado y la reserva nueva toman el valor vigente sin tocar `trip_stops` ni `trip_planned_routes`. No se agregó ni modificó ningún archivo de `infra/migrations`; `INV-15` sigue sin columna de empresa.
- **Web.** `apps/web/src/pages/admin/DispatchSettingsPanel.tsx` (nuevo) reemplaza a `DeferredCatalogPanel.tsx` (borrado): dos tarjetas con nombre, rango `De 1 a 240 minutos`, valor vigente y hint de efecto; validación en línea (entero `1..240`) que impide el envío; pie con `Último cambio`, `Descartar` y `Guardar parámetros`; franja por `onStrip`, guardia por `onDirtyChange`, `Guardando…` con referencia síncrona de envío y errores con `aria-invalid`/`aria-describedby`. `AdminCatalogosPage.tsx` la monta en `parametros` y reemplaza `catalogs.settings` con la respuesta; `applyEntry` sigue sin tocar los parámetros. `apps/web/src/lib/api.ts` suma `updateDispatchSettings`.
- **Pruebas.** `apps/api/test/admin-catalogs.test.ts` suma diez casos (guardado y lectura, `0`/`241`/`15.5` sin escribir, cambio sólo del plazo, mismos valores con autor, mismos valores guardados por un segundo administrador, primera confirmación con autor nulo, fila creada, segundo administrador que cambia un valor, `PUT` de empresa que no toca los parámetros más clave desconocida rechazada, y `INV-15` con el conjunto exacto de dieciséis columnas) y el `403` del rol ajeno en la prueba de siempre; el doble de `Pool` emula la lectura bloqueada, el `UPSERT` de parámetros, el `UPDATE` con la hora avanzando y el `UPSERT` de empresa que conserva las cuatro columnas del despacho. `apps/web/test/admin-catalogos.test.tsx` reescribe los dos casos de solo lectura (valores vigentes con rango, efecto, `*` y autor; carga fallida con `—`) y suma doce: marca en línea sin petición (`0`, `241`, `15.5` y vacío), guardado con franja y autor, guardado idéntico que no mueve el pie, primera confirmación, `400` de respaldo bajo el campo, guardia de cambios, fallo de red, franja que se limpia cuando la validación detiene el envío, `Descartar` que devuelve los valores vigentes, `Guardando…` con envío único, navegación al primer clic después de guardar y `015` que no cuenta como cambio. `apps/api/test/api.integration.test.ts` suma un caso autosuficiente contra PostgreSQL 18: fila creada desde cero, inválidos que no escriben, mismos valores que no mueven la auditoría, viaje de dos entregas con `2 × 20` minutos sobre OSRM (`serviceSeconds` 2400), reserva nueva a 30 minutos, viaje guardado intacto al mover los parámetros a `45`/`60` y `company_settings` con sus dieciséis columnas exactas; la fila de empresa se fotografía antes de borrarla y se restituye entera en `finally`.
- **Revisión de código (quick).** Se limpió la franja antes de la validación en línea (un envío bloqueado ya no deja el `ok` anterior), los campos obligatorios muestran `*`, el hint del tiempo de servicio nombra sólo las paradas de entrega, `INV-15` afirma el conjunto exacto de columnas de `company_settings` (dieciséis) y el caso de integración guarda y restaura la fila completa de empresa.
- **Revisión de código independiente (cuatro lentes).** Se añadieron las pruebas de cambiar sólo el plazo, del guardado idéntico por un segundo administrador, de `Descartar`, del envío único con `Guardando…`, de la navegación tras guardar y del valor normalizado; el error de campo se anuncia con `role="alert"`, `aria-describedby` conserva rango y efecto, la franja se limpia al teclear o descartar y la respuesta tardía se ignora al desmontar; y se probó que `PUT /admin/company` no toca los cuatro parámetros y que un campo extra responde `400`. La suite web cerró en 126 casos y la API en 99 con 15 de integración (114 en total).

## Plan Change Log

## Review Triage Log

Quick lens (`quick`), pass 1, build review. No loopback: no `intent_gap` or `bad_plan` finding.

| Finding | Verdict | Route | Evidence and action |
|---|---|---|---|
| Un envío bloqueado por la validación en línea deja la franja anterior, así que se ve el `ok` de un guardado previo junto al error | medium | patch | Confirmado en `DispatchSettingsPanel.tsx`: el `return` de la validación ocurre antes de `onStrip(null)`. Fix: limpiar la franja antes de validar. |
| Los dos campos obligatorios llevan `aria-required` pero no la marca visible `*` que pide la UX | low | patch | `EXPERIENCE.md:131` y el panel de catálogos la pintan; el formulario de parámetros no. |
| Las comprobaciones de `INV-15` no pueden fallar por una columna llamada `company_id` | low | patch | El test busca la palabra `empresa`; una columna `company_id` pasaría. Fix: afirmar el conjunto exacto de columnas de `company_settings`. |
| El caso de integración borra y muta `company_settings` sin restaurar los datos de empresa | low | patch | La fila queda con nombres vacíos; se restaura sólo los parámetros. Fix: snapshot y restauración al final. |
| El hint del tiempo de servicio dice «por cada parada del viaje» y el backend lo suma sólo a las entregas | low | patch | `plan.ts:33-49`: entrega usa el parámetro, comida 60, almacén sus minutos y gasolinera 0. |

## Design Notes

- **Una sola ruta.** `PUT /api/v1/admin/catalogos/parametros` con los dos valores obligatorios: el formulario guarda los dos juntos y el rango se valida con Zod, así el `400` nombra el campo. La pantalla valida antes de enviar y bloquea el envío; el `400` queda para clientes que no lo hagan.
- **Regla de escritura.** La ruta lee `stop_service_minutes`, `dispatch_reservation_minutes` y `dispatch_settings_updated_by` `FOR UPDATE`; escribe cuando algún minuto difiere **o** cuando `dispatch_settings_updated_by` es nulo (primera confirmación); en cualquier otro caso devuelve la fila sin tocar nada. Sin fila, el `UPSERT` crea `company_settings` con los valores y el autor.
- **Autor resuelto.** La respuesta se compone con `mapSettings` y el nombre del actor; el `GET` sigue usando su `LEFT JOIN` sobre `dispatch_settings_updated_by`.
- **Pantalla.** El formulario no reutiliza el panel genérico: sus dos campos son tarjetas con rango y efecto. Usa la franja única de la página (`onStrip`) y la guardia de cambios (`onDirtyChange`), y tras guardar la página reemplaza `catalogs.settings` con la respuesta.
- **Sin caché.** Ni la API ni la pantalla guardan los valores: el plan (`trips.ts:673-686` → `plan.ts:33-49`) y la reserva (`reservations.ts:107`) los leen en cada operación, y moverlos no reescribe viajes guardados.

## Verification

**Commands:**
- `pnpm --filter @geokontrol/core test` -- expected: verde con el esquema nuevo.
- `pnpm --filter @geokontrol/api test` -- expected: API y `admin-catalogs.test.ts` verdes; integración omitida sin URL.
- `pnpm --filter @geokontrol/web test` -- expected: `admin-catalogos.test.tsx` verde con los casos reescritos.
- `pnpm typecheck` y `pnpm build` -- expected: sin errores.
- `$env:TEST_DATABASE_URL='postgres://…'; pnpm --filter @geokontrol/api test` -- expected: el caso de `E09-REQ-22`, la auditoría y la fila creada verdes contra PostgreSQL.

## Code Review

### 2026-12-11 — Grupo único (historia completa): 0 decision-needed, 5 patch, 0 defer, 0 rechazados.

- [x] [Review][Patch] Un envío bloqueado deja la franja anterior [apps/web/src/pages/admin/DispatchSettingsPanel.tsx:157-175] — limpiar la franja antes de validar.
- [x] [Review][Patch] Los campos obligatorios no muestran `*` [apps/web/src/pages/admin/DispatchSettingsPanel.tsx:222] — añadir la marca visible.
- [x] [Review][Patch] `INV-15` no detectaría una columna `company_id` [apps/api/test/api.integration.test.ts, apps/api/test/admin-catalogs.test.ts] — afirmar el conjunto exacto de columnas de `company_settings`.
- [x] [Review][Patch] El caso de integración no restaura los datos de empresa [apps/api/test/api.integration.test.ts] — snapshot y restauración al final.
- [x] [Review][Patch] El hint del tiempo de servicio promete más de lo que el backend hace [apps/web/src/pages/admin/DispatchSettingsPanel.tsx:26] — «por cada parada de entrega».

## Code Review

### 2026-12-11 — Revisión independiente (una pasada): 0 decision-needed, 10 patch, 0 defer, 14 rechazados.

- [x] [Review][Patch] Cambiar sólo el plazo de la reserva no tiene prueba [apps/api/test/admin-catalogs.test.ts] — tiempo igual y plazo distinto escribe y mueve la auditoría.
- [x] [Review][Patch] El guardado idéntico de un segundo administrador no se prueba [apps/api/test/admin-catalogs.test.ts] — la respuesta debe traer el autor guardado, no al actor.
- [x] [Review][Patch] `Descartar`, `Guardando…`, envío único y navegación tras guardar sin prueba [apps/web/test/admin-catalogos.test.tsx] — cubrir los cuatro.
- [x] [Review][Patch] Un envío bloqueado por la validación no se anuncia [apps/web/src/pages/admin/DispatchSettingsPanel.tsx] — `role="alert"` en el error del campo.
- [x] [Review][Patch] `aria-describedby` pierde rango y efecto al haber error [apps/web/src/pages/admin/DispatchSettingsPanel.tsx] — enlazar los tres textos.
- [x] [Review][Patch] La franja `ok` sobrevive a teclear o descartar y a una respuesta tras desmontar [apps/web/src/pages/admin/DispatchSettingsPanel.tsx] — limpiarla al cambiar y proteger la respuesta tardía.
- [x] [Review][Patch] «Sucio» compara texto crudo [apps/web/src/pages/admin/DispatchSettingsPanel.tsx] — comparar el valor normalizado.
- [x] [Review][Patch] Sin prueba de que la ruta de empresa no toca los parámetros ni de los cuerpos estrictos [apps/api/test/admin-catalogs.test.ts] — `PUT /admin/company` deja las cuatro columnas y un campo extra responde `400`.
- [x] [Review][Patch] Un campo vacío dice «entre 1 y 240» en vez de faltante [apps/web/src/pages/admin/DispatchSettingsPanel.tsx] — mensaje propio.
- [x] [Review][Patch] Deriva documental del plan [plan] — criterio fusionado y conteo de casos.

**Rechazados (14):** descartar no limpia la guardia (la página la limpia con `dirty` falso), desmontaje y `dirty` (el efecto de `activeTab` lo resetea), mensajes duplicados del core (drift menor), autorización (el `403` ya está en la prueba de todas las rutas), carrera del `UPSERT` en la primera fila (rara y sin corrupción), `INV-15` por regex (la integración afirma el conjunto exacto), caso no reejecutable y limpieza que enmascara (el `beforeAll` resetea el esquema), plan de `45`/`60` sin viaje nuevo (fuera de la matriz), `risk`/`review` (proceso), documentación del endpoint en `contract.yaml` (contrato de E02), limpiar `loadError` al guardar (prueba de que el servicio responde), `*` en el nombre accesible (patrón del panel), autor borrado (los usuarios se desactivan, no se borran), y las lecturas de superficie del intent.
