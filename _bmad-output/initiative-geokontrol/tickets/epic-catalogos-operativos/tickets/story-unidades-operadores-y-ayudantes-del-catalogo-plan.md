---
title: 'Unidades, operadores y ayudantes del catálogo (E09-S1)'
type: feature
ticket: '1'
created: '2026-12-11'
status: built
baseline_revision: 'ac19379465da87b6a6b1c7b256d05a235b02fb71'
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

**Traces:** E09-REQ-01, E09-REQ-02, E09-REQ-03, E09-REQ-04, E09-REQ-05, E09-REQ-06, E09-REQ-07, E09-REQ-08, E09-REQ-09, E09-REQ-10, E09-REQ-11, E09-REQ-12, E09-REQ-23, E09-REQ-24, E09-REQ-25, E09-REQ-26; INV-15

**Problem:** El despacho ya lee unidades, operadores y ayudantes activos (`loadCatalogs`), pero no existe forma de mantenerlos: no hay rutas de administración de catálogos ni la pantalla `/admin/catalogos` de `E09`, así que el armado depende de filas sembradas a mano.

**Approach:** Sumar bajo `/api/v1/admin/catalogos` una lectura de las cinco listas con activas, inactivas y último cambio, más alta, edición y activación/desactivación de unidades, operadores y ayudantes; y construir en `/admin/catalogos` la pantalla con pestañas que son rutas y formulario en línea, sin tocar la lectura de solo activos del despacho ni el viaje abierto que usa una fila desactivada.

## Boundaries & Constraints

**Always:** `INV-15` (aislamiento por empresa; las cinco tablas del catálogo no llevan columna de empresa). El esquema de `202612090001` no cambia nombre, tipo ni nulabilidad de `id`, `code`, `name`, `full_name`, `lat`, `lng`, `loading_minutes`, `is_active` (`AD-25`); no hay migración. La lectura del despacho sigue filtrando `is_active = true` y el detalle del viaje sigue uniendo unidad y operador por id sin filtro de estado. Solo `administrador`: `403 FORBIDDEN` en la API y sin entrada de navegación para otros roles. La baja es desactivación; nunca se borra una fila. Autor y hora se guardan en cada escritura.

**Never:** Alta, edición o pin de gasolineras y almacenes (`9.2`); edición de los dos parámetros del despacho (`9.3`); los requisitos `E09-REQ-13` a `E09-REQ-22` (pin, minutos de carga y parámetros acotados) pertenecen a `9.2` y `9.3`, y aquí sus pestañas son de solo lectura; rendimiento de referencia de la unidad (aparcado, sin requisito ni columna); buscador, filtros, paginación, orden por columna, exportación o historial; cuentas, roles y datos de empresa de `E01`; borrado físico de filas.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E09-REQ-01 | ROOT_REDIRECT | Abrir `/admin/catalogos` | Redirige a `/admin/catalogos/unidades` | — |
| E09-REQ-01 | TAB_COUNTS | Carga de la pantalla | Cinco pestañas con total de filas (activas + inactivas); `Parámetros` sin conteo; la barra del panel dice `N activas · M inactivas` | Error de carga: franja `danger` y `Reintentar` |
| E09-REQ-01 | EMPTY_LIST | Pestaña sin filas | `Sin ayudantes en el catálogo.`, la consecuencia en el despacho y `+ Dar de alta el primer ayudante`; conteo `0` | — |
| E09-REQ-01 | TAB_IS_ROUTE | Recargar una pestaña, atrás/adelante | La lista de la ruta se mantiene y la pestaña sigue activa | Ruta desconocida → `unidades` |
| E09-REQ-01 | ORDER | Unidades `U-10` y `U-2`; operadores `Zoe` y `Ana` | Unidades por `code` ascendente; operadores y ayudantes por nombre | — |
| E09-REQ-01 | ACTIVE_AND_INACTIVE | Una fila desactivada | Ambas en la misma tabla; la inactiva atenuada y con `Reactivar` | — |
| E09-REQ-01 | ONE_FORM | Alta abierta y clic en `Editar` de otra fila | El alta se cierra; solo un formulario abierto | — |
| E09-REQ-01 | KEYBOARD | Flechas entre pestañas, `Enter` en una fila, `Escape` en el formulario | El foco se mueve, la fila abre su formulario y `Escape` lo cierra devolviendo el foco al disparador | — |
| E09-REQ-01 | SAVING | Doble clic en `Guardar unidad` | Un solo `POST`; el botón dice `Guardando…` y los campos quedan de solo lectura | — |
| E09-REQ-01 | NETWORK_ERROR | `POST` sin respuesta del servicio | Franja `danger` con `No se guardó: el servicio no respondió.` y los valores conservados | Reintento sin recapturar |
| E09-REQ-01 | UNSAVED_TAB | Formulario con cambios y clic en otra pestaña | No navega; pide otro clic bajo el formulario | Segundo clic navega y descarta |
| E09-REQ-02 | NOT_ADMIN | `GET`/`POST`/`PATCH` con sesión de `supervisor` | Ninguna escritura ni lectura | `403 FORBIDDEN` |
| E09-REQ-03, 26 | AUDIT | Alta y edición de una unidad | `created_by`/`updated_by` y hora guardados; la fila devuelve nombre y hora resueltos | — |
| E09-REQ-04, 08 | DEACTIVATE_REACTIVATE | Desactivar y reactivar una unidad | Sigue en la lista atenuada; el despacho deja de ofrecerla y vuelve a ofrecerla | — |
| E09-REQ-05 | UNIT_CREATE | Código y placa opcional | `201` con la fila creada | Sin código: `400 VALIDATION_ERROR`, `fields.code` |
| E09-REQ-06 | UNIT_CODE_TAKEN | Código ya existente en alta o edición | Nada se guarda; formulario abierto con el código culpable | `409 UNIT_CODE_TAKEN`, `fields.code` |
| E09-REQ-07 | UNIT_UPDATE | Cambiar código y placa | `200`; el `id` no cambia | Código repetido: `409 UNIT_CODE_TAKEN` |
| E09-REQ-09, 10 | OPERATOR_WRITE | Alta y edición con y sin teléfono | `201`/`200` con los valores enviados | Sin nombre: `400 VALIDATION_ERROR`, `fields.fullName` |
| E09-REQ-11, 12 | ASSISTANT_WRITE | Alta y edición con solo el nombre | `201`/`200` con el nombre nuevo | Sin nombre: `400 VALIDATION_ERROR` |
| E09-REQ-07 | UNKNOWN_ID | `PATCH` de una fila inexistente, o cuerpo vacío | Nada se escribe | `404 CATALOG_ENTRY_NOT_FOUND` / `400 EMPTY_PATCH_PAYLOAD` |
| E09-REQ-23, 24 | DISPATCH_READ | Alta de un ayudante y lectura del despacho | El ayudante aparece al instante en `/dispatch/catalogs`; el inactivo nunca aparece | — |
| E09-REQ-25 | OPEN_TRIP | Desactivar la unidad de un viaje abierto | `trips` y `trip_stops` intactos; el detalle sigue mostrando la unidad inactiva | — |
| E09-REQ-01 | DEFERRED_TABS | Abrir `Gasolineras`, `Almacenes` o `Parámetros` | Tablas de solo lectura con pin, minutos y último cambio; parámetros vigentes con autor y hora (`—` si nadie los ha guardado) | — |
| INV-15 | SCHEMA | Inspeccionar las cinco tablas | Ninguna columna de empresa | — |

## Decisions

- **Pestañas diferidas en `9.1`:** `Gasolineras` y `Almacenes` muestran su tabla de solo lectura (nombre, pin, minutos de carga en almacenes, estado y último cambio) y `Parámetros` muestra los dos valores vigentes con su autor y hora; sin botones de alta, edición ni guardado, que llegan con `9.2` y `9.3` (dueño, 2026-12-11).
- **`E09-REQ-25` se verifica por lectura:** el cierre del viaje es de `E05` y hoy no hay ruta que lo cierre, así que esta historia prueba que desactivar no toca `trips` ni `trip_stops` y que el detalle sigue resolviendo la unidad; la llamada de cierre se probará cuando `E05` la entregue.
- **Rendimiento de la unidad fuera de `9.1`:** sin `E09-REQ` ni columna, el epic lo dejó aparcado (`Notes`, 2026-12-11) y la UX lo declara fuera de `9.1`; la tabla no dibuja la columna `Rendimiento`.
- **Etiqueta de navegación `Catálogos operativos`:** el `EXPERIENCE.md` de la épica nombra la entrada así y prevalece sobre el `Catálogos` abreviado de la historia.

</frozen-after-approval>

## Code Map

- `packages/core/src/schemas.ts:768-821` -- DTO de solo activos y `DispatchCatalogsSchema`; los esquemas de administración van junto a ellos. `:130,143` fijan `fullName` 2..150 y los opcionales con `nullableTrimmed`.
- `packages/core/src/errors.ts:7-56` -- `ERROR_CODES`; la historia suma `UNIT_CODE_TAKEN` y `CATALOG_ENTRY_NOT_FOUND` y reutiliza `EMPTY_PATCH_PAYLOAD` de los pedidos.
- `apps/api/src/admin/users-routes.ts:53-160,173-245` -- patrón de ruta `administrador`: `request.authUser`, `23505` → `409` con `fields`, y `withTransaction` en el `PATCH`.
- `apps/api/src/admin/company-routes.ts:26-54,71-84` -- mapeo de fila con fechas a ISO y lectura de `company_settings`.
- `apps/api/src/app.ts:14-15,118-124` -- donde se registran las rutas de `admin`.
- `apps/api/src/dispatch/catalog-routes.ts:16-31` -- lectura del despacho; no se toca. `dispatch/trips.ts:78-93` resuelve los parámetros con respaldo 15/20 si falta la fila; `:112-213` filtra `is_active = true`; `:977-983,1845-1857` unen unidad y operador sin filtro de estado (`E09-REQ-25`).
- `apps/api/src/auth/plugin.ts:87-93` -- `roles` fuera de la lista → `403 FORBIDDEN`.
- `apps/web/src/App.tsx:77-100` -- rutas de `/admin` bajo `RequireRole`. `components/AdminLayout.tsx:67-93` -- `NavLink` de la barra lateral.
- `apps/web/src/pages/AdminUsersPage.tsx:182-198,200-309` -- franjas `ok`/`danger`, tabla densa y `Desactivar`/`Reactivar`.
- `apps/web/src/lib/api.ts:55-71,138-208` -- `formatApiError` y métodos de `admin`. `lib/datetime.ts:1,7-20` -- `formatClock` con la zona por defecto `America/Mexico_City`; el cliente no recibe la zona de la empresa.
- `apps/web/src/styles/tokens.css:3-62` -- `--ok-*`, `--danger-*`, `--muted`, `--ink-muted`.
- `apps/api/test/routes.test.ts:80-306` -- doble de `Pool` con sesión, rol y transacciones; `test/infra.test.ts:86-131` ya cubre `INV-15`; `test/dispatch-trips.test.ts:1470,2894-2918` siembra solo filas activas, así que la ausencia de inactivas se prueba en la suite nueva.
- `apps/web/test/app.test.tsx:1-37` -- `renderWithRoute` y `fetch` simulado.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/schemas.ts` -- agregar `AdminUnit`, `AdminOperator`, `AdminAssistant`, `AdminFuelStation`, `AdminWarehouse`, `AdminDispatchSettings` (los dos parámetros con `updatedAt`/`updatedByName`) y `AdminCatalogs`, más los cuerpos de alta/edición y los params `:id`, con los topes de longitud -- contrato compartido API/web.
- [x] `packages/core/src/errors.ts` -- agregar `UNIT_CODE_TAKEN` y `CATALOG_ENTRY_NOT_FOUND` -- códigos que la franja traduce.
- [x] `apps/api/src/admin/catalog-routes.ts` (nuevo) -- `GET /api/v1/admin/catalogos` con las cinco listas y `company_settings` (respaldo 15/20 si falta la fila, autor resuelto por `COALESCE(updated_by, created_by)` y por `dispatch_settings_updated_by`); `POST` y `PATCH` de `unidades`, `operadores` y `ayudantes`; activar/desactivar por `isActive`; `23505` → `409`; `404` si el id no existe -- `E09-REQ-01..12`, `26`.
- [x] `apps/api/src/app.ts` -- registrar `adminCatalogRoutes` junto a las rutas de `admin` -- expone la API.
- [x] `apps/web/src/lib/api.ts` -- métodos `getAdminCatalogs`, `createCatalogEntry`, `updateCatalogEntry` sobre `/admin/catalogos` -- cliente de la pantalla.
- [x] `apps/web/src/lib/datetime.ts` -- `formatLastChange(name, iso)` → `usuario · dd mmm hh:mm` con la zona por defecto del cliente -- `E09-REQ-26`.
- [x] `apps/web/src/pages/AdminCatalogosPage.tsx` (nuevo) -- pestañas que son rutas (`tablist` con flechas), carga única, franjas `status`/`alert`, vacío con `Reintentar`, guardia de cambios sin guardar, foco inicial y `Escape` -- `E09-REQ-01`, `02`.
- [x] `apps/web/src/pages/admin/CatalogListPanel.tsx` (nuevo) -- tabla genérica con barra `N activas · M inactivas`, `+ Nuevo…`, alta y edición en línea dentro de la tabla, `Guardando…` con envío único, vacío con su consecuencia y microcopy (`El código U-01 ya existe en otra unidad.`, `Guardar unidad`) -- `E09-REQ-01..12`.
- [x] `apps/web/src/pages/admin/DeferredCatalogPanel.tsx` (nuevo) -- tablas de solo lectura de gasolineras y almacenes y tarjeta de los dos parámetros con `Último cambio` (`—` sin autor), sin acciones de escritura -- decisión de pestañas diferidas.
- [x] `apps/web/src/components/AdminLayout.tsx` -- `NavLink` `Catálogos operativos` -- `E09-REQ-01`.
- [x] `apps/web/src/App.tsx` -- `/admin/catalogos` como `<Navigate to="unidades" replace>` y `/admin/catalogos/:tab` bajo `RequireRole`, validando las seis pestañas conocidas y cayendo a `unidades` -- pestañas como rutas y URL directa.
- [x] `apps/api/test/admin-catalogs.test.ts` (nuevo) -- doble de `Pool` con sesión y catálogos: 403 por rol, orden, activas e inactivas, `updatedByName`, alta, edición, `409`, `400` sin campo obligatorio, `404`, ayudante nuevo visible en `/dispatch/catalogs` y ausencia de la fila inactiva -- filas de la matriz.
- [x] `apps/web/test/admin-catalogos.test.tsx` (nuevo) -- redirección, conteos de pestañas y barra, vacío, fila inactiva, formulario en línea, `409` con formulario abierto, reactivación, recarga en `/operadores`, pestaña desconocida, teclado y roles ARIA, envío único, error de red, doble clic en pestaña sucia, pestañas diferidas y ocultamiento de la entrada a otro rol -- `E09-REQ-01..08`.
- [x] `apps/api/test/api.integration.test.ts` -- caso PostgreSQL: alta de unidad, operador y ayudante con sus cuatro columnas de auditoría y el autor resuelto, desactivación y viaje abierto que conserva su unidad al leerse -- `E09-REQ-03`, `26`, `25`, `INV-15`.

**Acceptance Criteria:**
- E09-REQ-01: WHEN el administrador abre `/admin/catalogos`, el sistema shall redirigir a `unidades` y mostrar las cinco pestañas con su conteo y la lista de la ruta.
- E09-REQ-01: WHEN el administrador lista una tabla, el sistema shall ordenar unidades por código y las demás por nombre, con activas e inactivas en la misma tabla y las inactivas atenuadas.
- E09-REQ-01: WHEN una lista no tiene filas, el sistema shall mostrar el vacío con la consecuencia en el despacho y el alta del primer registro.
- E09-REQ-01: WHEN una escritura está en vuelo, el sistema shall mostrar `Guardando…` y shall no enviar una segunda petición.
- E09-REQ-01: IF el servicio no responde, THEN el sistema shall conservar los valores capturados y shall ofrecer reintentar.
- E09-REQ-01: WHEN el administrador abre `Gasolineras`, `Almacenes` o `Parámetros`, el sistema shall mostrarlos de solo lectura.
- E09-REQ-01: IF el formulario tiene cambios sin guardar, THEN el sistema shall pedir un segundo clic antes de cambiar de pestaña.
- E09-REQ-02: IF quien pide la administración de catálogos no es `administrador`, THEN el sistema shall responder `403 FORBIDDEN` y shall ocultar la entrada `Catálogos operativos`.
- E09-REQ-03, E09-REQ-26: WHEN el administrador crea o edita una fila, el sistema shall guardar autor y hora y devolver el nombre de quien la cambió con su hora.
- E09-REQ-04, E09-REQ-08: WHEN el administrador desactiva o reactiva una fila, el sistema shall conservarla y retirarla o devolverla a la lectura del despacho.
- E09-REQ-05, E09-REQ-09, E09-REQ-11: IF el alta llega sin el campo obligatorio, THEN el sistema shall responder `400 VALIDATION_ERROR` con el campo en `fields`.
- E09-REQ-06: IF el código de la unidad ya existe, THEN el sistema shall responder `409 UNIT_CODE_TAKEN`, shall no escribir fila y shall mantener el formulario abierto.
- E09-REQ-07: WHEN el administrador edita una unidad, el sistema shall aceptar cambios de código y placa y shall conservar su identificador.
- E09-REQ-10: WHEN el administrador edita un operador, el sistema shall aceptar cambios de nombre y teléfono.
- E09-REQ-12: WHEN el administrador edita un ayudante, el sistema shall aceptar el cambio de nombre.
- E09-REQ-23, E09-REQ-24: WHEN el despacho lee los catálogos, el sistema shall devolver solo las filas activas y ofrecer al instante la fila recién dada de alta.
- E09-REQ-25: IF la fila desactivada está en un viaje abierto, THEN el sistema shall dejarlo intacto y su detalle shall seguir mostrando esa unidad.
- INV-15: El sistema shall no agregar columna de empresa a ninguna de las cinco tablas del catálogo.

## Implementation Notes

- **API.** `apps/api/src/admin/catalog-routes.ts` registra `GET /api/v1/admin/catalogos` (seis lecturas, una por lista más `company_settings`) y `POST`/`PATCH` de `unidades`, `operadores` y `ayudantes` bajo `roles: ['administrador']`. La lectura del despacho (`dispatch/catalog-routes.ts`, `loadCatalogs`) y el detalle del viaje no se tocaron.
- **Autor resuelto.** Cada lista usa `LEFT JOIN users a ON a.id = COALESCE(t.updated_by, t.created_by)`; los parámetros usan `dispatch_settings_updated_by`. Las altas guardan `created_by = updated_by = request.authUser.id`; los `PATCH` guardan `updated_by` y `updated_at = now()` dentro de `withTransaction`, con `SELECT ... FOR UPDATE` previo para responder `404` sin escribir.
- **Errores.** `23505` se traduce a `409 UNIT_CODE_TAKEN` con `fields.code` (alta y edición); el id inexistente responde `404 CATALOG_ENTRY_NOT_FOUND`; un `PATCH` sin campos responde `400 EMPTY_PATCH_PAYLOAD`. Los códigos nuevos viven en `packages/core/src/errors.ts`.
- **Sin migración.** No se agregó ni modificó ningún archivo de `infra/migrations`; las cinco tablas conservan sus columnas y `INV-15` sigue sin columna de empresa.
- **Web.** La pantalla vive en `AdminCatalogosPage.tsx` con `CatalogListPanel.tsx` (lista genérica parametrizada por etiquetas, columnas y campos) y `DeferredCatalogPanel.tsx` (gasolineras, almacenes y parámetros de solo lectura). Las pestañas son rutas (`/admin/catalogos/:tab`), con `tablist`, flechas de foco, `Enter` para navegar y `Escape` para cerrar el formulario devolviendo el foco.
- **Guardas de envío.** El formulario usa una referencia síncrona de «en vuelo» además del botón deshabilitado, porque el doble clic en un ayudante podría crear dos filas sin índice único.
- **Pruebas.** `apps/api/test/admin-catalogs.test.ts` (doble de `Pool` propio, 6 casos) y `apps/web/test/admin-catalogos.test.tsx` (26 casos) son nuevos; `apps/api/test/api.integration.test.ts` suma un caso autosuficiente que siembra su admin/usuarios/empresa y cubre auditoría, autor resuelto, desactivación y viaje abierto intacto. `packages/core/test/core.test.ts` cubre los esquemas nuevos.
- **Verificación.** `pnpm test` verde (core 21, api 80 + 13 de integración omitidos, web 79), `pnpm typecheck` y `pnpm build` sin errores. El caso de integración se ejecutó contra un PostgreSQL 18 desechable con `TEST_DATABASE_URL`: 12 de 13 casos verdes; el caso `E02-S5` falla por una condición de hora del día ya existente (el tablero compara la salida planeada de mediodía contra `now()` y la corrida fue de madrugada), ajena a esta historia y reproducible sin estos cambios.
- **Auditoría de la matriz (implementación).** El `colSpan` de los formularios contaba una columna de más (ahora `4 + columna secundaria`). Se sumaron tres casos web que faltaban para cerrar la matriz: franja de error de carga con `Reintentar`, alta cerrada al editar otra fila y desactivación desde la tabla; la suite web pasa de 76 a 79 casos.
- **Revisión de código, grupo 1 (API y core).** Los respaldos 15/20 ahora se importan de `dispatch/plan.ts` y `dispatch/reservations.ts`; el `GET` corre dentro de `withTransaction` para leer las seis listas del mismo snapshot; los tres esquemas de actualización usan `.strict()`; y las pruebas ganaron el orden y el autor de las tres listas y una edición hecha por un segundo administrador contra PostgreSQL. El caso E09 de la integración se ejecutó en un contenedor `postgres:18-alpine` desechable y pasa; el único fallo de esa corrida es el caso `E02-S5` (compara una salida planeada de mediodía contra el reloj y no encuentra el aviso por la mañana), ajeno a esta historia.
- **Revisión de código, grupo 2 (web).** La pantalla distingue una carga fallida de una carga en curso, limpia franja y guardia al cambiar de pestaña o al volver limpio el formulario, ignora `Escape` a mitad del guardado y descarta respuestas de un formulario anterior, usa `APP_TIMEZONE` como el resto de la app y manda los fallos del toggle sólo a la franja. La suite web pasó de 17 a 26 casos: edición guardada, altas de operador y ayudante, `400` con campos, último cambio con autor y hora, volver atrás, franja y guardia limpias.
- **Revisión de código, grupo 3 (pruebas y documentos).** La suite web llegó a 32 casos: `Enter` sobre el botón de una fila, orden con acentos, hora exacta `09-dic, 14:32`, `409` de edición, toggle fallido, fallo de carga en pestañas diferidas, reintento de red, alta desde el vacío, respuesta tardía y carga única. Contra PostgreSQL se añadieron el `409` real en alta y edición, la auditoría de la edición de operadores y ayudantes y la presencia de cada fila antes de comparar orden. El plan recuperó los cuatro criterios EARS que faltaban, nombró 13–22 como alcance de 9.2/9.3 y corrigió el conteo y la descripción de la edición.

## Plan Change Log

## Review Triage Log

Quick lens (`quick`), pass 1, build review. No loopback: no `intent_gap` or `bad_plan` finding.

| Finding | Verdict | Route | Evidence and action |
|---|---|---|---|
| El `Enter` de una fila se traga la activación por teclado de sus botones (`Desactivar`, `Reactivar`, `Editar`) | medium | patch | Confirmado en `CatalogListPanel.tsx`: el `onKeyDown` del `<tr>` llama `preventDefault()` y `openEdit` sin mirar `event.target`, y las acciones viven dentro de la fila. Fix: abrir la edición solo cuando el foco está en la fila (`event.target === event.currentTarget`), para que `Enter` sobre un botón ejecute el botón. |
| Una carga inicial fallida pinta un catálogo vacío y parámetros 15/20 fabricados al lado de la franja `danger` | medium | patch | Confirmado en `AdminCatalogosPage.tsx` y `DeferredCatalogPanel.tsx`: `catalogs` queda `null`, `loading` en `false`, y el panel muestra el vacío y los respaldos como si fueran datos guardados; además `applyEntry` descarta la escritura y `loadError` no se limpia. Fix: con `catalogs === null` no pintar vacío ni respaldos (`—`), limpiar `loadError` y reflejar la fila guardada cuando la carga inicial falló. |
| La pantalla reordena con comparación de unidades UTF-16 y deshace el `ORDER BY` del servidor | low | patch | Confirmado: `compareText` usa `<`/`>`, así que `Ángel` cae después de `Zoe` aunque SQL (y `localeCompare` del doble) lo agrupen con `Ana`, y `applyEntry` reordena con el mismo comparador. Fix: comparar con `localeCompare('es')`. |
| Botones de fila de 30px y `Cancelar`/`Reintentar` de 30–34px frente al mínimo de 36px documentado | low | defer | Real: `DESIGN.md` y `EXPERIENCE.md` fijan 36px, pero el patrón de 30px en acciones de fila ya existe en `AdminUsersPage.tsx`; corregirlo solo aquí separaría la consola de administración. Se difiere a `deferred-work.md`. |
| Sin resaltado de la fila recién guardada y sin esqueletos en la carga inicial | low | — | Real pero cosmético: la franja `ok` ya confirma el guardado y `Cargando…` más el botón deshabilitado cubren la carga; el arreglo añade estado y marcado nuevos, más que una corrección directa. Rechazado por la regla de `low`. |
| El doble de `Pool` lee `updated_by` de un parámetro que el `INSERT` nunca envía | low | patch | Confirmado: `INSERT INTO units … VALUES ($1, $2, $3, $3)` enlaza el actor una sola vez, y el doble guarda `String(params[3])` → `"undefined"`, así que el autor resuelto nunca se prueba en el camino de alta del suite por defecto. Fix: leer `params[2]` en unidades y operadores y `params[1]` en ayudantes. |
| La nota de implementación dice 14 casos web cuando el archivo tiene 17 | low | patch | Confirmado: `apps/web/test/admin-catalogos.test.tsx` tiene 17 `it(`; la nota quedó escrita antes de sumar los tres casos de la auditoría de la matriz. Fix: actualizar la nota. |

## Design Notes

- **Endpoints.** `GET /api/v1/admin/catalogos` (una llamada, igual que el despacho) devuelve `{ units, operators, assistants, fuelStations, warehouses, settings }` con todas las filas, ordenadas en SQL. Escrituras: `POST /api/v1/admin/catalogos/unidades|operadores|ayudantes` y `PATCH .../{lista}/:id` con cuerpo parcial (`isActive` incluido); la desactivación y la reactivación son el mismo `PATCH`, como en `admin/users`.
  ```json
  { "id": "…", "code": "U-05", "plate": "JHM-3350-D", "isActive": true,
    "updatedAt": "2026-12-11T18:04:00.000Z", "updatedByName": "R. Salazar" }
  ```
- **Último cambio.** `LEFT JOIN users u ON u.id = COALESCE(t.updated_by, t.created_by)` y, en los parámetros, `dispatch_settings_updated_by`; el alta escribe `created_by` y `updated_by` con `request.authUser.id`, y cada `PATCH` escribe `updated_by` y `updated_at = now()`. Sin usuario no hay nombre y la celda muestra `—`, no un id; los parámetros quedan así hasta que `9.3` los guarde.
- **Validación.** `code` 1..50, `plate` ≤30 opcional, `fullName` 2..150, `phone` ≤30 opcional. El `400` sale del esquema Zod; el `409` sale de `23505` en el mismo `try` que `admin/users`, también en edición, y la franja traduce el código, nunca el mensaje de Postgres. Un `PATCH` sin campos responde `400 EMPTY_PATCH_PAYLOAD`, como los pedidos.
- **Sin bloqueo optimista.** Dos administradores editando la misma fila dejan ganar a la última escritura, igual que la consola de cuentas; el requisito no pide concurrencia y agregarla inventaría un `409` sin dueño.
- **Pantalla.** Una sola carga alimenta pestañas y panel; tras cada escritura se actualiza el estado local (conteo y fila en su lugar) y se limpia la franja anterior. Mientras la petición vuela el botón dice `Guardando…` y queda deshabilitado: sin esa guarda, un doble clic crea dos ayudantes, que no tienen índice único. La lista genérica parametriza etiquetas, columnas y campos para no repetir tres veces el mismo formulario; el bloque de pin de `9.2` no se anticipa.
- **Accesibilidad.** Pestañas con semántica `tablist`, franja `ok` con `role="status"`, franja `danger` con `role="alert"`, y error de campo con `aria-invalid` y `aria-describedby`; es lo que el `EXPERIENCE.md` exige y lo que la prueba web afirma.
- **Pruebas.** Archivos nuevos con su propio doble de `Pool`: extraer el de `routes.test.ts` obligaría a tocar suites de `E01`/`E02` sin ganancia para esta historia. La prueba de esquema de `INV-15` ya existe y no cambia.

## Verification

**Commands:**
- `pnpm --filter @geokontrol/core test` -- expected: verde con los esquemas nuevos.
- `pnpm --filter @geokontrol/api test` -- expected: `admin-catalogs.test.ts` verde; integración omitida salvo que existan `TEST_DATABASE_URL` o `DATABASE_URL`.
- `pnpm --filter @geokontrol/web test` -- expected: `admin-catalogos.test.tsx` verde.
- `pnpm typecheck` y `pnpm build` -- expected: sin errores.
- `$env:TEST_DATABASE_URL='postgres://…'; pnpm --filter @geokontrol/api test` -- expected: el caso de `E09-REQ-03/25/26` e `INV-15` verde contra PostgreSQL.

## Code Review

### 2026-12-11 — Grupo 1 de 3 (API y core): 0 decision-needed, 8 patch, 0 defer, 20 rechazados.

- [x] [Review][Patch] El orden y el autor resuelto sólo se prueban contra un doble que los implementa [apps/api/test/admin-catalogs.test.ts:108-111,173-219,636-650] — añadir a la integración PostgreSQL el orden exacto de `code`/`fullName` y `updatedByName` de las tres listas.
- [x] [Review][Patch] La edición nunca se prueba con otro autor ni con la hora avanzando [apps/api/src/admin/catalog-routes.ts:375-376] — crear como un administrador y editar como otro, afirmando `updatedByName` y las columnas de auditoría.
- [x] [Review][Patch] `403`, cuerpo vacío e id inexistente se afirman en un subconjunto de rutas [apps/api/test/admin-catalogs.test.ts:583-616,813-829] — recorrer las tres listas en ambas pruebas.
- [x] [Review][Patch] Los respaldos 15/20 se repiten una cuarta vez [apps/api/src/admin/catalog-routes.ts:11-13] — importar las constantes de `dispatch`.
- [x] [Review][Patch] La lectura del catálogo no corre en una transacción [apps/api/src/admin/catalog-routes.ts:303-312] — servir el GET con `withTransaction`.
- [x] [Review][Patch] Un campo mal escrito en PATCH se reporta como cuerpo vacío [packages/core/src/schemas.ts] — `.strict()` en los tres esquemas de actualización.
- [x] [Review][Patch] Seis consultas independientes en serie [apps/api/src/admin/catalog-routes.ts:216-289] — aplicado sólo el snapshot: `Promise.all` sobre un cliente de `pg` emite la deprecación de consultas concurrentes y se retiró, así que la lectura queda secuencial dentro de la transacción.
- [x] [Review][Patch] Línea en blanco de más en los esquemas [packages/core/src/schemas.ts:920-921] — dejar una sola.

**Rechazados (20):** R1 listas escribibles limitadas a tres (alcance de la historia); R2 desactivar en viaje abierto (lo exige `E09-REQ-25`); R4 duplicación de la lectura (diferencia intencional, unificar añade abstracción); R5 `23505` sin nombre de restricción (sólo existe `units_code_uidx`); R6 sobre de respuesta (decisión del plan; envolver cambia superficie pública); R7 rutas mezcladas (las fija la nota del ticket); R8 nombres repetidos (sin requisito de unicidad); R10 `iso()` (columna `NOT NULL`); R11 `loading_minutes` (columna `NOT NULL DEFAULT 30`); R12 concurrencia e historial (decisiones registradas); R14 parámetros en el catálogo (diseño de la lectura única); R15 pruebas de core (las conductuales viven en el mismo commit); R24 viñetas de UI (grupo 2); R26 clases de verificación (archivos del mismo commit); R27 pruebas sobre doble (patrón de la casa, integración existente); R28 lectura amplia (pestañas y parámetros de la UX adoptada); R29 dos `403` (el estado es `403`; guarda compartida); R30 códigos no nombrados (decisiones del plan); R31 `INV-15` como ausencia (codificación del proyecto); R32 `REQ-24/25` por ausencia (límites «Must not change»).

### 2026-12-11 — Grupo 2 de 3 (web): 0 decision-needed, 12 patch, 0 defer, 45 rechazados.

- [x] [Review][Patch] La edición nunca se guarda en las pruebas web [apps/web/test/admin-catalogos.test.tsx:322-340] — cambiar código y placa, guardar y afirmar el PATCH, la franja y la fila.
- [x] [Review][Patch] Las altas de operador y ayudante no se ejercen en web [apps/web/test/admin-catalogos.test.tsx] — añadir un alta por lista con URL, cuerpo, fila y conteo.
- [x] [Review][Patch] La rama `400 VALIDATION_ERROR` con `fields` no se prueba [apps/web/src/pages/admin/CatalogListPanel.tsx:193-202] — prueba negativa con campo marcado y franja.
- [x] [Review][Patch] La celda «Último cambio» y `formatLastChange` no se afirman [apps/web/src/lib/datetime.ts:26-45] — patrón `usuario · hh:mm` en una fila y los casos sin autor y sin fecha.
- [x] [Review][Patch] Volver atrás tras cambiar de pestaña no se verifica [apps/web/test/admin-catalogos.test.tsx:489-511] — navegar a Operadores, volver atrás y afirmar Unidades.
- [x] [Review][Patch] Una carga fallida deja el panel en «Cargando…» para siempre [apps/web/src/pages/AdminCatalogosPage.tsx:206] — separar carga fallida de carga en curso y mostrarla en el panel.
- [x] [Review][Patch] La franja de resultado sobrevive al cambio de pestaña [apps/web/src/pages/AdminCatalogosPage.tsx] — limpiar `strip` al cambiar `activeTab`.
- [x] [Review][Patch] `pendingTab` queda viejo si el formulario vuelve a estar limpio [apps/web/src/pages/AdminCatalogosPage.tsx] — limpiarlo cuando `dirty` pasa a falso.
- [x] [Review][Patch] `Escape` cierra el formulario a mitad del guardado y la respuesta tardía puede cerrar otro [apps/web/src/pages/admin/CatalogListPanel.tsx] — ignorar `Escape` con `saving` y descartar respuestas de un formulario anterior.
- [x] [Review][Patch] «Último cambio» usa una zona distinta a la del resto de la app [apps/web/src/pages/admin/CatalogListPanel.tsx] — usar `VITE_APP_TIMEZONE` como Despacho y Mostrador.
- [x] [Review][Patch] Un fallo del toggle marca campos que no existen [apps/web/src/pages/admin/CatalogListPanel.tsx:241-262] — mandar el error sólo a la franja.
- [x] [Review][Patch] Líneas en blanco ajenas al cambio [apps/web/src/lib/datetime.ts, apps/web/src/lib/api.ts] — quitarlas.

**Rechazados (45):** R1, R2, R3, R4, R8, R9, R10, R11, R13, R14, R15, R17, R18, R20, R21, R22, R23, R24, R25, R26, R27, R28, R30, R31, R34, R35, R37, R38, R40, R41, R42, R43, R45, R51, R52, R53, R54, R55, R56, R57, R58, R59, R60, R61, R64 — razones en el triage: decisiones ya registradas, estados inalcanzables (`NOT NULL`), pulido de accesibilidad o tipado con arreglo no directo, y bordes detrás del descarte explícito.

### 2026-12-11 — Grupo 3 de 3 (pruebas y documentos): 0 decision-needed, 15 patch, 0 defer, 15 rechazados.

- [x] [Review][Patch] `Enter` sobre un botón de fila no tiene prueba de regresión [apps/web/test/admin-catalogos.test.tsx:707-740] — enfocar `Desactivar`, pulsar `Enter` y afirmar el PATCH sin abrir la edición.
- [x] [Review][Patch] El orden con acentos y la hora exacta del último cambio no se afirman [apps/web/test/admin-catalogos.test.tsx] — `Ángel`/`Zoe`, `r.ortega · 09-dic, 14:32` y la celda en gasolineras.
- [x] [Review][Patch] La auditoría de la edición sólo se afirma en unidades [apps/api/test/api.integration.test.ts] — editar operador y ayudante con el segundo administrador y afirmar sus columnas.
- [x] [Review][Patch] El `409` real nunca se ejerce contra PostgreSQL [apps/api/test/api.integration.test.ts] — duplicar `CAT-01` en alta y en edición.
- [x] [Review][Patch] Las aserciones de orden pasan con una fila ausente [apps/api/test/api.integration.test.ts:3695-3703] — `toContain` antes de comparar posiciones.
- [x] [Review][Patch] Un toggle fallido puede volver a marcar campos inexistentes [apps/web/test/admin-catalogos.test.tsx:626-681] — `500` en el toggle, franja y sin `aria-invalid`.
- [x] [Review][Patch] El estado de fallo de las pestañas diferidas no se prueba [apps/web/test/admin-catalogos.test.tsx:917-936] — `Sin datos…` y `—`, sin `15 min`.
- [x] [Review][Patch] El reintento tras un fallo de red no está probado [apps/web/test/admin-catalogos.test.tsx] — segundo envío `201` con la franja `ok`.
- [x] [Review][Patch] El alta desde el vacío no se pulsa en la prueba [apps/web/test/admin-catalogos.test.tsx] — pulsar el CTA y afirmar el formulario.
- [x] [Review][Patch] El toggle de operador con sólo `isActive` no se prueba [apps/api/test/admin-catalogs.test.ts:862-936] — nombre y teléfono sobreviven; reactivar.
- [x] [Review][Patch] La respuesta tardía de un formulario anterior no tiene prueba [apps/web/test/admin-catalogos.test.tsx:742-773] — abrir otra fila y liberar; el formulario nuevo sigue abierto.
- [x] [Review][Patch] La carga única no se afirma [apps/web/test/admin-catalogos.test.tsx] — contar los GET en la prueba de ida y vuelta.
- [x] [Review][Patch] Falta la prueba del tope de la placa [packages/core/test/core.test.ts] — 31 caracteres fallan.
- [x] [Review][Patch] El `409` de edición no se prueba en web [apps/web/test/admin-catalogos.test.tsx] — editar a un código usado y afirmar campo y formulario abierto.
- [x] [Review][Patch] El plan se contradice en conteos, criterios y descripciones [plan] — 26 casos, cuatro criterios EARS para `E09-REQ-06/07/10/12`, 13–22 nombrados como alcance de 9.2/9.3 (bloque congelado actualizado con autorización del dueño, 2026-12-11), «formulario en línea» en la tarea y Code Map al día.

**Rechazados (15):** R4 (el bloque del grupo 3 se escribe al cerrar la revisión), R5 (frontmatter de `bmad-build`), R12 (`INV-15` en la codificación de la casa), R13 (el `beforeAll` resetea el esquema), R14 (el caso no depende del reloj), R18 (formato de diferidos del flujo), R21 (`Verification` es criterio esperado), R28 (cubrir la fuga de navegación exige montar el shell con otro rol), R37 (`Guardando…`, red y sólo lectura son contrato de UX), R39 (REQ-24/25 por lectura y decisión), R40 (guardia acotada a pestañas), R41 (`INV-15` estrecho), R42 (doble frente a Postgres: patrón de la casa), R43 (orden cliente/SQL sin daño demostrado), R44 (el doble empareja por prefijo).
