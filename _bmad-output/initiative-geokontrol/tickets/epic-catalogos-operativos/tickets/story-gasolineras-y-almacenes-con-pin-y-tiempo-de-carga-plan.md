---
title: 'Gasolineras y almacenes con pin y tiempo de carga (E09-S2)'
type: feature
ticket: '2'
created: '2026-12-11'
status: built
baseline_revision: '124e5b5af1bd1aabb468f658f1410e9d236f8910'
route: full
route_source: auto
risk: medium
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

**Traces:** E09-REQ-13, E09-REQ-14, E09-REQ-15, E09-REQ-16, E09-REQ-17, E09-REQ-18, E09-REQ-04, E09-REQ-26; OKR-1; INV-15

**Problem:** La pantalla de catálogos de 9.1 muestra gasolineras y almacenes de solo lectura: no hay rutas de escritura para esas dos listas ni forma de capturar el pin en el mapa, y los minutos de carga por almacén no se pueden fijar.

**Approach:** Sumar alta, edición y activación/desactivación de gasolineras y almacenes a la API de administración, con pin obligatorio validado en `fields.pin` y minutos `1..480` con `30` por defecto; convertir esas dos pestañas en listas editables con un bloque de captura de pin (mapa de Google o respaldo SVG) y una columna de minutos; y hacer que el recálculo de un viaje guardado use los valores congelados de sus paradas en vez de releer el catálogo, para que editar el catálogo nunca altere un viaje ya guardado.

## Boundaries & Constraints

**Always:** `INV-15` (aislamiento por empresa). El esquema de `202612090001` no cambia: `lat`/`lng` `NOT NULL`, `loading_minutes` `1..480` con `30` por defecto (`AD-25`); no hay migración. El alta exige el par de coordenadas; el `PATCH` valida el pin sólo cuando llega una coordenada o se limpia con `null`, para que un cambio de minutos o de estado no pida pin. Sin coordenadas válidas no se escribe fila y el error va en `fields.pin`. Los minutos se validan en la API. La parada guardada conserva pin y minutos congelados (`AD-27`) también cuando un viaje se recalcula tras concluir una cancelación: el recálculo usa los valores guardados, no el catálogo. La lectura del despacho sigue devolviendo sólo filas activas y el orden de paradas de almacén sigue siendo de `E02` (`AD-22`). Autor y hora se guardan en cada escritura y se devuelven resueltos, también en la respuesta de la escritura.

**Never:** Editar los parámetros del despacho (`9.3`); validar el pin de catálogo con OSRM; rendimiento de la unidad; buscador, filtros, paginación o historial; migrar a `MapFallback` las pantallas de `E01`/`E02`/`E05`; cambiar cuentas, roles ni datos de empresa.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E09-REQ-13 | FUEL_CREATE | Nombre y pin capturado en el mapa | `201`; fila activa con sus coordenadas y su autor | Falta el nombre: `400 VALIDATION_ERROR`, `fields.name` |
| E09-REQ-13 | FUEL_UPDATE | Editar nombre y pin | `200` con los valores nuevos y el autor; el `id` no cambia | — |
| E09-REQ-13 | FALLBACK_CAPTURE | Sin `VITE_GOOGLE_MAPS_API_KEY` o con el mapa caído | El respaldo captura el pin, encuadra el guardado y guarda las mismas coordenadas | — |
| E09-REQ-14 | FUEL_NO_PIN | Alta sin `lat`/`lng` | Nada se escribe; el formulario sigue abierto con el nombre | `400 VALIDATION_ERROR`, `fields.pin` |
| E09-REQ-14 | PIN_OUT_OF_RANGE | `lat` 95 o `lng` 200 | Nada se escribe | `400 VALIDATION_ERROR`, `fields.pin` |
| E09-REQ-14 | CLEAR_PIN | Editar y borrar la latitud (llega `null`) | Nada se guarda; el formulario conserva el nombre | `400 VALIDATION_ERROR`, `fields.pin` |
| E09-REQ-15 | WAREHOUSE_CREATE | Nombre, pin y `45` minutos | `201`; la fila guarda `45` | Minutos `0` o `481`: `400`, `fields.loadingMinutes` |
| E09-REQ-16 | WAREHOUSE_DEFAULT | Alta sin minutos | La fila guarda `30`; la pantalla lo anuncia antes de guardar | — |
| E09-REQ-17 | WAREHOUSE_UPDATE | Editar nombre, pin y minutos | `200`; el armado ofrece los valores nuevos y el viaje nuevo suma los minutos | — |
| E09-REQ-18 | SAVED_TRIP_INTACT | Editar el almacén que ya está en un viaje guardado | `trip_stops` conserva su pin y sus minutos | — |
| E09-REQ-18 | REPLAN_FROZEN | Concluir una cancelación en un viaje con almacén tras editar el almacén | El recálculo conserva el pin y los minutos guardados de la parada | — |
| E09-REQ-04 | DEACTIVATE | Desactivar y reactivar una gasolinera y un almacén | Siguen en la lista con su estado y salen/vuelven a la lectura del despacho | — |
| E09-REQ-26 | LAST_CHANGE | Crear y editar | La respuesta y la lista devuelven nombre del autor y hora | — |
| E09-REQ-13, E09-REQ-17 | UNKNOWN_ID | `PATCH` de una fila inexistente, o cuerpo vacío | Nada se escribe | `404 CATALOG_ENTRY_NOT_FOUND` / `400 EMPTY_PATCH_PAYLOAD` |
| INV-15 | SCHEMA | Inspeccionar las dos tablas | Ninguna columna de empresa | — |

## Decisions

- **Alcance de `MapFallback`:** se crea un respaldo reutilizable y se usa sólo en el bloque de pin nuevo; Empresa y centro, Despacho, Mostrador y la ruta planeada conservan sus respaldos actuales (dueño, 2026-12-11). No se «extrae» de esas pantallas: se evita sumar otra copia en la pantalla de catálogos.
- **Recálculo del viaje:** el recálculo automático tras concluir una cancelación usa los valores congelados de las paradas guardadas para gasolineras y almacenes; no vuelve a leer el catálogo (cierra `E09-REQ-18` también en ese camino).

</frozen-after-approval>

## Code Map

- `packages/core/src/schemas.ts:850-878` -- `AdminFuelStation`/`AdminWarehouse` con autor y hora ya existen y el GET los devuelve; `:893-941` es el patrón de alta/edición estricta y de params. `:204-214` son `LatitudeSchema`/`LongitudeSchema`, que acotan fuera de rango; por eso `lat`/`lng` van sin acotar en el esquema y la ruta los valida.
- `apps/api/src/errors.ts` -- `VALIDATION_ERROR`, `CATALOG_ENTRY_NOT_FOUND` y `EMPTY_PATCH_PAYLOAD` ya existen.
- `apps/api/src/admin/catalog-routes.ts:93-148` -- mapeadores; `:175-205` `notFound`, `requirePayload` y `rethrowUnitCodeTaken`; `:211-287` la lectura con autor resuelto; `:289-303` el GET transaccional; `:308-390` POST/PATCH de unidades (auditoría, `FOR UPDATE`, merge, `fields`).
- `apps/api/src/dispatch/trips.ts:1962-1978` -- `planInputFromStop` reenvía sólo ids; `:2001-2041` `replaceTripStops` borra y reinserta; `:2768-2886` el recálculo de `concludeCancellation`; `:259-262` `resolvePlanStops` recibe paradas y minutos de servicio y relee el catálogo.
- `infra/migrations/202612090001_dispatch_catalogs.sql:40-68` -- `fuel_stations` y `warehouses` con `lat/lng NUMERIC(9,6) NOT NULL` y `loading_minutes 1..480 DEFAULT 30`; no se toca.
- `apps/web/src/lib/api.ts:51-64` -- `AdminCatalogList` y las uniones de cuerpos sólo tienen las tres listas de 9.1; hay que ampliarlas.
- `apps/web/src/pages/admin/CatalogListPanel.tsx:14-23` -- `CatalogRowView` sólo tiene `primary`/`secondary`; `:25-35` el campo con nombre cerrado; `:36-76` la spec; `:92-94` `entryName`; `:186-215` `handleWriteError` (la rama de `UNIT_CODE_TAKEN` fija `values.code`); `:285-405` tabla y formulario.
- `apps/web/src/pages/AdminCatalogosPage.tsx:42-48` -- guardias de tipo; `:148-172` `applyEntry` sin ramas para las dos listas nuevas; `:213` `loadFailed`; `:215-400` las tres specs; `:472-520` los paneles.
- `apps/web/src/pages/admin/DeferredCatalogPanel.tsx` -- hoy pinta gasolineras, almacenes y parámetros; tras esta historia conserva sólo `parametros`.
- `apps/web/src/pages/AdminCompanyPage.tsx:30-37` -- centro por defecto desde `VITE_DEFAULT_MAP_CENTER_*`; `:96-106` `gm_authFailure`; `:108-134` pin válido y mapeo del clic en el respaldo; `:386-455` el SVG.
- `apps/web/src/pages/dispatch/MapErrorBoundary.tsx` -- atrapa el fallo del mapa de Google.
- `apps/web/src/auth/AuthContext.tsx:5-16` -- `distributionCenter` para centrar una fila nueva.
- `apps/web/test/admin-catalogos.test.tsx` -- 52 casos; `:1031-1090` son los de solo lectura de gasolineras/almacenes y parámetros que esta historia reescribió.
- `apps/api/test/admin-catalogs.test.ts` -- doble de `Pool` con las cinco tablas (15 casos); `apps/api/test/api.integration.test.ts` -- caso E09 con OSRM simulado y viaje guardado (14 casos en la suite con base).

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/schemas.ts` -- agregar los cuerpos de alta/edición de gasolineras y almacenes: `lat`/`lng` numéricos sin acotar y `nullable` en la edición, `loadingMinutes` entero `1..480` opcional, nombre requerido; exportar los cuatro tipos -- contrato API/web.
- [x] `apps/api/src/admin/catalog-routes.ts` -- `requirePin(lat, lng)` sobre los valores ya fusionados con la fila (alta exige el par; edición sólo si llega `lat`/`lng` o `null`), respuesta con `fields.pin`; POST/PATCH de `gasolineras` y `almacenes` con auditoría, `FOR UPDATE`, `404`, `400 EMPTY_PATCH_PAYLOAD` y `30` por defecto; mapeadores con respaldo de autor para la respuesta -- `E09-REQ-13..17`, `26`.
- [x] `apps/api/src/dispatch/trips.ts` -- `resolvePlanStops` acepta un mapa opcional de paradas congeladas por `clientId` y `concludeCancellation` lo llena con el pin y los minutos guardados de cada parada especial -- `E09-REQ-18`.
- [x] `apps/web/src/lib/api.ts` -- ampliar `AdminCatalogList`, `AdminCatalogEntry` y las uniones de creación/edición con las dos listas nuevas -- tipado de la pantalla.
- [x] `apps/web/src/components/MapFallback.tsx` (nuevo) -- SVG de respaldo con cuadrícula, vialidades, pin escalado sobre el pin de la fila, nota al pie, `aria-label="Mapa de respaldo del catálogo"` y clic que devuelve el punto -- `E09-REQ-13`.
- [x] `apps/web/src/pages/admin/PinCaptureBlock.tsx` (nuevo) -- rejilla `42fr 58fr`, latitud y longitud editables, franja con `lat, lng` a seis decimales y píldora `Capturado`/`Pendiente`, mapa de Google o `MapFallback` con sincronía en dos direcciones, encuadre en el pin guardado y error `fields.pin` bajo el bloque -- `E09-REQ-13`, `14`.
- [x] `apps/web/src/pages/admin/CatalogListPanel.tsx` -- campos tipados (texto, número, pin), columnas extra y `extra` en la fila, `toValues` que precarga `lat`, `lng` y `loadingMinutes`, número vacío → `null`, rama `name` en `entryName` y copy de pin faltante en la franja -- `E09-REQ-15`, `17`.
- [x] `apps/web/src/pages/AdminCatalogosPage.tsx` -- specs de `gasolineras` y `almacenes` (vacío con su consecuencia de despacho, hint `Sin captura se guardan 30 minutos`, rango `1 a 480`) y ramas de `applyEntry` con guardias `isFuelStation`/`isWarehouse` ordenadas por nombre -- `E09-REQ-13..17`, `26`.
- [x] `apps/web/src/pages/admin/DeferredCatalogPanel.tsx` -- conservar sólo los parámetros del despacho, que siguen de solo lectura -- limpieza de 9.2.
- [x] `apps/api/test/admin-catalogs.test.ts` -- alta/edición de ambas listas con autor, pin faltante, fuera de rango y limpiado, minutos por defecto y fuera de rango, `404`, `PATCH` vacío, toggle y efecto en `/dispatch/catalogs` -- filas de la matriz.
- [x] `apps/web/test/admin-catalogos.test.tsx` -- reescribir los tres casos de solo lectura y sumar alta con clic en el respaldo y con lat/lng escritas, `400` de pin con franja y formulario abierto, minutos `30` por defecto y fuera de rango, edición precargada y encuadrada, toggle, último cambio y fallo de carga en las dos pestañas -- `E09-REQ-13..17`, `26`.
- [x] `apps/api/test/api.integration.test.ts` -- almacén de `45` minutos usado como parada en un viaje guardado, edición a `60` y parada intacta; conclusión de una cancelación y parada todavía con `45` y su pin; gasolinera y almacén en la lectura del despacho -- `E09-REQ-18`, `04`, `OKR-1`.

**Acceptance Criteria:**
- E09-REQ-13: WHEN el administrador da de alta o edita una gasolinera, el sistema shall exigir nombre y pin y shall guardar las coordenadas capturadas.
- E09-REQ-13: IF el mapa de Google no carga, THEN el sistema shall capturar el pin en el respaldo SVG, encuadrarlo y guardar las mismas coordenadas.
- E09-REQ-14: IF falta el pin, llega fuera de rango o se limpia, THEN el sistema shall responder `400 VALIDATION_ERROR` con el campo `pin`, shall no escribir fila y shall mantener el formulario abierto con lo capturado.
- E09-REQ-15, E09-REQ-17: WHEN el administrador da de alta o edita un almacén, el sistema shall aceptar nombre, pin y minutos entre `1` y `480`, y shall ofrecer los minutos nuevos en el viaje siguiente.
- E09-REQ-16: WHEN el alta de almacén no indica minutos, el sistema shall guardar `30` y la pantalla shall anunciarlo; IF los minutos quedan fuera de `1..480`, THEN shall responder `400 VALIDATION_ERROR` sin escribir.
- E09-REQ-18: WHEN el administrador edita un almacén o una gasolinera, el sistema shall no modificar el pin ni los minutos de las paradas de viajes ya guardados, tampoco al recalcular un viaje tras concluir una cancelación.
- E09-REQ-04: WHEN el administrador desactiva o reactiva una gasolinera o un almacén, el sistema shall conservarla y reflejarlo en la lectura del despacho.
- E09-REQ-26: WHEN el administrador crea, edita o lista gasolineras o almacenes, el sistema shall devolver el nombre de quien cambió la fila y la hora.
- OKR-1: WHEN el supervisor arma un viaje, el sistema shall ofrecer el almacén recién dado de alta como parada con sus minutos de carga.
- INV-15: El sistema shall no agregar columna de empresa a ninguna de las dos tablas.

## Implementation Notes

- **Core.** Cuatro cuerpos nuevos (`Create`/`Update` de `CatalogFuelStation`/`CatalogWarehouse`). `lat`/`lng` viajan como número sin acotar y `nullable().optional()` para que la ruta —no Zod— hable en `fields.pin`; `loadingMinutes` es entero `1..480` opcional; el nombre reutiliza el patrón `trim` + `2..150` de las otras listas.
- **API.** `requirePin` valida el par ya fusionado con la fila y responde `fields.pin` tanto para la falta como para el rango y el limpiado con `null`; un `PATCH { isActive }` o de minutos sobre una fila válida no lo dispara. El alta de almacén omite `loading_minutes` cuando no llega y la base aplica `30`. `mapFuelStation`/`mapWarehouse` reciben el nombre del actor para que la fila aplicada en el lugar no muestre `—`.
- **Viaje guardado.** `resolvePlanStops` acepta `frozenStops` por `clientId` y, cuando hay valores congelados, no consulta el catálogo ni exige que la fila siga activa. `concludeCancellation` llena el mapa desde `trip_stops` (pin, minutos y rótulo) reutilizando el `clientId` que produce `planInputFromStop`, así que el recálculo automático no puede mover una parada especial. La edición explícita de paradas del supervisor (`updateTripStops`) sí vuelve a leer el catálogo: es un replan intencional con una versión nueva de `trip_planned_routes`, no un recálculo silencioso.
- **Web.** `CatalogListPanel` conserva la guardia de cambios, el guardado único y el mapeo de errores; gana `kind: 'number' | 'pin'`, `extraColumns` y los valores numéricos de la fila. El pin se delega a `PinCaptureBlock`, que usa el centro de distribución al crear y el pin de la fila al editar, con `MapFallback` como respaldo (sin llave, `gm_authFailure` o límite de error). El número vacío de minutos se omite del cuerpo; lat/lng vacías viajan como `null` y el servidor responde `fields.pin`.
- **Verificación.** La suite de integración se corrió contra PostgreSQL 18 en un contenedor efímero (`postgres:18-alpine` publicado en `localhost:55432`): 99 casos verdes, incluido el nuevo `E09-S2` con almacén de `45` → `60` y el recálculo congelado tras concluir una cancelación.

- **Revisión de código, grupo 1 (API y core).** La integración guarda también una gasolinera como parada, la edita y la desactiva, y comprueba que la cancelación concluida conserva su pin y su rótulo; el `PATCH` de minutos se prueba con `0` y `481`. Los cuerpos de alta son estrictos, el `INSERT` de almacén usa `COALESCE($4, 30)`, la regla del nombre se declara una vez, media coordenada tiene su propio mensaje y el comentario del congelado nombra al llamador.

- **Revisión de código, grupo 2 (web).** La suite web llegó a 108 casos: se prueba la rama de Google Maps (clic, arrastre y caída al respaldo), la posición dibujada del pin, el alta de almacén con 45 minutos, la guardia de rango y la de cambios con sólo la longitud. El bloque respeta `readOnly`, el pin y la nota del respaldo no se tragan clics, `gm_authFailure` encadena el manejador previo, la nota habla de estado del usuario, el hint de minutos cubre alta y edición, los errores `lat`/`lng` se pintan bajo el bloque y la ayuda del pin viene por prop explícita.

- **Revisión de código, grupo 3 (pruebas y documentos).** La suite web cerró en 114 casos y la API en 89 con 14 de integración: autoría con un segundo administrador, `30` leído de la base, desactivación de almacén en PostgreSQL, pin limpiado y rango en edición, cuerpo sin pin, `gm_authFailure` y límite de error, clics en el pin y la nota, captura durante el guardado, `fields.lat`, pin del almacén y edición de gasolinera, y el recorte vertical del respaldo. El plan corrigió los conteos, declaró el span del respaldo y registró el comando exacto de la base desechable.

## Plan Change Log

## Review Triage Log

Quick lens (`quick`), pass 1, build review. No loopback: no `intent_gap` or `bad_plan` finding.

| Finding | Verdict | Route | Evidence and action |
|---|---|---|---|
| La franja anuncia minutos que no se guardaron (vaciar los minutos de 45 deja 45 y la franja dice 30) y el alta repite el texto tecleado (`045`) | medium | patch | Confirmado en `AdminCatalogosPage.tsx` (`updatedMessage`/`createdMessage` leen `values`) y `catalog-routes.ts` (el PATCH vacío conserva la fila). Fix: construir la franja desde la entrada devuelta, no desde lo tecleado. |
| El encuadre se deriva del pin vivo, así que cada clic re-encuadra el mapa y repetir un clic en el mismo píxel desplaza el pin | medium | patch | Confirmado en `PinCaptureBlock.tsx` (`center = pin ?? baseCenter`) y `MapFallback` (clic relativo a `center`). Fix: anclar el encuadre al pin de la fila o al centro de distribución y no recentrar al capturar; probar un clic fuera del centro. |
| El mapeo píxel→coordenada ignora el recorte de `preserveAspectRatio="slice"` y sólo es exacto con la relación 700×420 | medium | patch | Confirmado en `MapFallback.tsx`: usa el rect completo contra el `viewBox` 700×420. Fix: corregir el clic por la escala real del contenedor y probarlo con una caja no 5:3. |
| Tras un `400` de pin, el bloque sigue marcado como inválido aunque el pin ya esté capturado | low | patch | Confirmado: `fieldErrors.pin` sólo se limpia al reenviar o abrir otro formulario. Fix: limpiarlo al cambiar latitud o longitud. |
| La nota de implementación dice que el recálculo automático era «el único camino» que movía un viaje guardado | low | patch | La edición explícita de paradas del supervisor también relee el catálogo, pero ahí el viaje estrena versión de ruta (`trip_planned_routes` v2): es un recálculo intencional. Fix: corregir la nota. |
| El nombre y los minutos viven fuera de la columna izquierda del bloque `42/58`, que el `EXPERIENCE.md` pide con nombre, latitud y longitud | low | — | Real pero visual: los campos están en el mismo formulario y el bloque conserva su rejilla. Reestructurarlo mueve `renderForm` entero; se rechaza por la regla de `low`. |
| Falta el estado «Celda de pin ilegible» (`Sin pin`) | false | — | `lat`/`lng` son `NOT NULL` y el DTO los tipa como número; esa fila no puede existir. |
| Un recálculo explícito del supervisor aplica el pin y los minutos nuevos del almacén | false | — | Es un re-plan del viaje con versión nueva de ruta, no la edición del catálogo; `E09-REQ-18` habla del acto de editar el almacén. |
| Con el almacén inactivo, editar las paradas de un viaje abierto responde `400` y no deja re-planear | low | — | Real y nuevo (9.2 es la primera historia que desactiva almacenes), pero el cierre del viaje no se toca y el arreglo exige conservar valores por referencia en `updateTripStops`; se rechaza por alcance y complejidad. |

## Design Notes

- **Reuso del panel.** `CatalogListPanel` gana campo `pin`, campos numéricos y columnas extra en lugar de una segunda tabla: la guardia de cambios, el guardado único y el mapeo de errores ya viven ahí y duplicarlos abriría dos comportamientos ya probados. Los valores siguen siendo texto; `lat`/`lng`/`loadingMinutes` se convierten al enviar y el campo vacío viaja como `null`, nunca como `0`.
- **Pin.** La API recibe `lat`/`lng` sin acotar y `nullable`, fusiona con la fila y llama `requirePin`, que responde `fields.pin` (no `fields.lat`). Así el rango, la falta y el limpiado hablan del mismo campo, y un `PATCH { isActive }` o de minutos no exige pin.
- **Autor en la respuesta.** `mapFuelStation`/`mapWarehouse` reciben el nombre del actor, como las otras listas, para que la fila aplicada en el lugar no muestre `—` hasta recargar.
- **Minutos.** Alta sin minutos omite la columna y la base aplica `30`; la edición envía sólo los campos tocados.
- **Mapa.** El centro de una fila nueva es el centro de distribución de `useAuth`; al editar, el mapa se encuadra en el pin de la fila. Sin clave de Google o con `gm_authFailure` se usa `MapFallback`, que no reemplaza los respaldos existentes. El respaldo cubre **0.08° de latitud y 0.1° de longitud** alrededor del encuadre, dibuja el pin con **seis decimales** y convierte el clic con el recorte real de `xMidYMid slice` (escala = el mayor de los dos cocientes), no con el rect del elemento.
- **Viaje guardado.** Editar el catálogo no escribe `trip_stops` y el recálculo automático tras una cancelación reutiliza el pin y los minutos guardados por parada en vez de releer el catálogo. Queda una segunda vía que sí vuelve a leerlo: la edición explícita de paradas del supervisor (`PATCH /trips/:id/stops`), que es un replan intencional y deja una versión nueva de `trip_planned_routes`, nunca un cambio silencioso del viaje guardado.

## Verification

**Commands:**
- `pnpm --filter @geokontrol/core test` -- expected: verde con los esquemas nuevos.
- `pnpm --filter @geokontrol/api test` -- expected: API y `admin-catalogs.test.ts` verdes; integración omitida sin URL.
- `pnpm --filter @geokontrol/web test` -- expected: `admin-catalogos.test.tsx` verde con los casos reescritos.
- `pnpm typecheck` y `pnpm build` -- expected: sin errores.
- Contra PostgreSQL 18 desechable:
  `docker run --rm -d --name gk-it-postgres -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=geokontrol_test -p 55432:5432 postgres:18-alpine`
  y `$env:TEST_DATABASE_URL='postgres://geokontrol:change_me_local_dev_password@localhost:55432/geokontrol_test?sslmode=disable'; pnpm --filter @geokontrol/api exec vitest run test/api.integration.test.ts`
  -- resultado del 2026-12-11: **14 casos verdes (1 archivo)**, incluidos `E09-REQ-18`, el recálculo congelado, `E09-REQ-04` y `OKR-1`; el contenedor se detuvo al terminar y `--rm` lo eliminó.
- Resultado de los archivos tocados: `test/admin-catalogs.test.ts` **15 casos verdes**; `test/admin-catalogos.test.tsx` **52 casos verdes**.

## Code Review

### 2026-12-11 — Grupo 1 de 3 (API y core): 0 decision-needed, 8 patch, 0 defer, 17 rechazados.

- [x] [Review][Patch] El camino congelado de la gasolinera no tiene prueba [apps/api/test/api.integration.test.ts] — gasolinera como parada, edición de nombre y pin, cancelación concluida y parada intacta; también desactivada.
- [x] [Review][Patch] El rango de minutos no se prueba en la edición [apps/api/test/admin-catalogs.test.ts:1289] — `PATCH` con `0` y `481`, `400` con `fields.loadingMinutes` y fila sin cambiar.
- [x] [Review][Patch] Mensajes de validación engañosos [packages/core/src/schemas.ts, apps/api/src/admin/catalog-routes.ts] — minutos `null` con mensaje de rango; media coordenada con su propio mensaje.
- [x] [Review][Patch] Las altas no rechazan campos desconocidos [packages/core/src/schemas.ts] — `.strict()` en los dos cuerpos de alta.
- [x] [Review][Patch] El alta de almacén duplica el `INSERT` [apps/api/src/admin/catalog-routes.ts:645-676] — un solo `INSERT` con `COALESCE($4, 30)`.
- [x] [Review][Patch] La regla del nombre se declara tres veces [packages/core/src/schemas.ts] — una sola declaración reutilizada.
- [x] [Review][Patch] El comentario del congelado no describe al llamador [apps/api/src/dispatch/trips.ts:264-270,2215] — congelado aportado por el llamador y excepción de `updateTripStops` anotada.
- [x] [Review][Patch] El nombre de la prueba de `403` quedó obsoleto [apps/api/test/admin-catalogs.test.ts:715] — «todas las rutas de catálogo».

**Rechazados (17):** R1/R16 pin guardado fuera de rango (sólo escribible a mano), R5 pin nulo congelado (columna `NOT NULL`), R6 `clientId` sin `stopType` (un solo llamador con ids únicos), R7/R14 desactivar almacén bloquea re-planear (cierre intacto; arreglo complejo), R8 límites del pin duplicados, R11 arreglos paralelos, R12 comida congelada (sin catálogo), R15 entrada congelada ausente, R18 título de la historia, R22 web fuera del recorte, R23 error de tipo en `fields.lat`, R24 sin filtro de activo (decisión), R25 fila sin pin (inalcanzable).

### 2026-12-11 — Grupo 2 de 3 (web): 0 decision-needed, 13 patch, 0 defer, 26 rechazados.

- [x] [Review][Patch] La rama de Google Maps del bloque de pin no tiene prueba [apps/web/test/admin-catalogos.test.tsx] — clic, arrastre y caída al respaldo por `onError`.
- [x] [Review][Patch] La posición dibujada del pin no se afirma [apps/web/test/admin-catalogos.test.tsx:1207] — `transform` del marcador con un pin descentrado.
- [x] [Review][Patch] El alta de almacén con minutos válidos no se prueba [apps/web/test/admin-catalogos.test.tsx:1260] — `45` tecleado, cuerpo con `loadingMinutes: 45` y fila con `45`.
- [x] [Review][Patch] La guardia de rango del bloque no se prueba [apps/web/test/admin-catalogos.test.tsx] — `95` deja `Pendiente` y sin marcador capturado.
- [x] [Review][Patch] La guardia de cambios no se prueba con sólo la longitud [apps/web/test/admin-catalogos.test.tsx] — aviso de dos clics tras escribir sólo `Longitud`.
- [x] [Review][Patch] Capturar durante el guardado no está bloqueado [apps/web/src/pages/admin/PinCaptureBlock.tsx:95] — `pick` respeta `readOnly`.
- [x] [Review][Patch] El pin y la nota del respaldo deben tragarse el clic [apps/web/src/components/MapFallback.tsx] — sin propagación en el pin y nota sin eventos.
- [x] [Review][Patch] `gm_authFailure` no encadena el manejador previo [apps/web/src/pages/admin/PinCaptureBlock.tsx:55-63] — invocarlo antes de marcar el fallo.
- [x] [Review][Patch] La nota del respaldo es copy técnica [apps/web/src/components/MapFallback.tsx:34] — texto de estado del usuario.
- [x] [Review][Patch] El hint de minutos sólo describe el alta [apps/web/src/pages/AdminCatalogosPage.tsx] — vacío guarda 30 en alta y conserva en edición.
- [x] [Review][Patch] Los errores `lat`/`lng` no se pintan [apps/web/src/pages/admin/CatalogListPanel.tsx:216-248] — llevarlos al bloque de pin.
- [x] [Review][Patch] La ayuda del bloque depende de comparar una etiqueta visible [apps/web/src/pages/admin/PinCaptureBlock.tsx:155] — prop explícita.
- [x] [Review][Patch] Dos declaraciones en la misma línea [CatalogListPanel.tsx:336, admin-catalogos.test.tsx:1135,1349] — partir las líneas.

**Rechazados (26):** R2/R3 accesibilidad del SVG (la UX fija la coordenada escrita como camino accesible y el `aria-label` del respaldo), R5/R6/R37 rango y marcas de más (se cubren con F4 y el mensaje del servidor), R9 constantes del SVG, R10 resolución aproximada (declarada), R12 marca del centro, R13/R14/R15 duplicaciones de parseo, decimales y el 30, R18 modelo del pin, R19 `numberOrNull`, R20 guardias de tipo, R21 minutos duplicados en la fila, R22 prop muerta de diferidos, R23 capas del boundary, R24 remontaje de `APIProvider`, R26 clamp del pin, R36 fila sin pin (esquema), R38 registro de campos, R39 pruebas fuera del recorte.

### 2026-12-11 — Grupo 3 de 3 (pruebas y documentos): 0 decision-needed, 15 patch, 0 defer, 11 rechazados.

- [x] [Review][Patch] Ningún test prueba el autor de una edición de otro administrador [apps/api/test/admin-catalogs.test.ts] — segundo administrador edita gasolinera y almacén; `updatedByName` cambia y la hora avanza.
- [x] [Review][Patch] El `30` por defecto no se lee de la base desde la ruta [apps/api/test/api.integration.test.ts] — alta de almacén sin minutos y `30` leído de `warehouses`.
- [x] [Review][Patch] La desactivación de almacén no llega a la base y la gasolinera no afirma minutos [apps/api/test/api.integration.test.ts] — desactivar y releer el despacho; `serviceMinutes: 0` en la parada de gasolinera.
- [x] [Review][Patch] Limpiar el pin del almacén no tiene prueba [apps/api/test/admin-catalogs.test.ts] — `PATCH { lat: null }` → `400` con `fields.pin` y fila intacta.
- [x] [Review][Patch] El rango del pin en edición y las dos coordenadas nulas no se prueban [apps/api/test/admin-catalogs.test.ts] — `PATCH` con `95` y con `null/null` en las dos listas.
- [x] [Review][Patch] La web no afirma el cuerpo sin pin [apps/web/test/admin-catalogos.test.tsx] — `lat: null, lng: null` en gasolineras y almacenes.
- [x] [Review][Patch] `gm_authFailure` y el límite de error del mapa no se prueban [apps/web/test/admin-catalogos.test.tsx] — espía previo, respaldo visible y clic que captura.
- [x] [Review][Patch] El pin y la nota del respaldo no tienen prueba de clic [apps/web/test/admin-catalogos.test.tsx] — el clic en ambos no mueve las coordenadas.
- [x] [Review][Patch] Capturar durante el guardado no se prueba [apps/web/test/admin-catalogos.test.tsx] — con el envío en vuelo, el clic no cambia lat/lng.
- [x] [Review][Patch] Los errores `fields.lat`/`fields.lng` no se prueban en la web [apps/web/test/admin-catalogos.test.tsx] — `400` con `fields.lat` se pinta bajo el bloque.
- [x] [Review][Patch] El pin del almacén y la edición de gasolinera no se prueban en la web [apps/web/test/admin-catalogos.test.tsx] — `400` de pin en almacenes y edición de gasolinera con cuerpo exacto.
- [x] [Review][Patch] El recorte vertical del respaldo no se prueba [apps/web/test/admin-catalogos.test.tsx] — caja 700×300 con clic descentrado.
- [x] [Review][Patch] Ni las altas estrictas ni los mensajes de minutos se prueban [apps/api/test/admin-catalogs.test.ts] — campo extra, `null` y `4.5` con su mensaje.
- [x] [Review][Patch] El plan y las pruebas tienen deriva documental [plan + pruebas] — conteos, span del respaldo, comando de contenedor, `is_current` y comentario del doble.
- [x] [Review][Patch] Limpiezas de las pruebas [apps/web/test/admin-catalogos.test.tsx] — helper de rect, limpieza en `finally` y aserción del texto de error.

**Rechazados (11):** «el diff no trae código» y «el recorte no trae pruebas» (recorte por grupos), «el Code Review termina en el grupo 2» (se escribe al cerrar), «rechazos por ID» (el plan acompaña cada ID con su resumen), «inconsistencia de `low`» (regla del flujo), «`Plan Change Log` vacío» (es de los loopbacks de plan), «mutaciones sin restaurar» y «autosuficiencia a medias» (el `beforeAll` resetea el esquema), «respaldo aproximado» (decisión declarada), «renderizado real del SVG» (jsdom es el entorno), y las lecturas ya decididas (armado por API, «transaccional» sin rollback, fila antigua sin pin, re-plan explícito).
