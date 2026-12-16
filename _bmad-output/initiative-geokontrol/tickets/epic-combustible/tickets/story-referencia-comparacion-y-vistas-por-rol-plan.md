---
title: 'Referencia, comparación y vistas por rol (E04-S4)'
type: feature
ticket: '4'
created: '2026-12-15'
status: built
baseline_revision: '5f92dc4a8f2355962a7dd042a4b64ee0eccf5a51'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible.md
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/prd-epic-combustible/prd-epic-combustible.md
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/mockups/combustible-1.html
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/mockups/unidades-referencia.html
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E04-REQ-56, E04-REQ-57, E04-REQ-58, E04-REQ-59, E04-REQ-60, E04-REQ-61, E04-REQ-62, E04-REQ-63, E04-REQ-64, E04-REQ-65, E04-REQ-66, E04-REQ-67, E04-REQ-68, E04-REQ-69, E04-REQ-70, E04-REQ-71, E04-REQ-72, E04-REQ-73, E04-REQ-74; INV-9, INV-15; OKR-2

**Problem:** Falta que el administrador administre la referencia por unidad en L/100 km, que Combustible presente consumo/referencia en km/L con la referencia conservada y `sin referencia`, y que supervisor y dueño tengan la vista global con promedio de flota como contexto, consumo acumulado, tramos incompletos aparte y entrada por rol.

**Approach:** Agregar DTOs y endpoints propios (`/admin/combustible/referencias`, `/admin/combustible/unidades/:id/referencia`, `/fuel/units`, `/fuel/overview`) sin tocar E02/E09; ampliar la UI de Unidades (L/100 km), Tramos/Cargas/Vista global (selectores con inactivas, comparación en km/L, Vista global y entrada por rol) y cubrir con unitarios de `@geokontrol/fuel`, integración PostgreSQL y componentes web.

## Boundaries & Constraints

**Always:** `INV-9` (incompleto/sin referencia marcados y no comparables), `INV-15` (sin columna de empresa); referencia guardada en `units.fuel_reference_l100km` (`0.01..100.00`, dos decimales, `NULL` = sin referencia) con autor/hora propia y `updated_by/at`; la UI no convierte ni recalcula: `consumptionKmPerL`/`referenceKmPerL` salen de `l100kmToKmPerL` en backend; la comparación guardada conserva su referencia y el `PUT` no toca comparaciones existentes; promedio de flota = Σ litros / Σ km de cerrados completos con distancia > 0 y comparación vigente (contexto, nunca vara); incompletos fuera y aparte; consumo acumulado por unidad solo de completos; reparto sigue `reparto_del_tramo`; abiertos sin comparación (`Se calcula al cerrar`); dueño solo lectura, administrador sin Combustible; `E06` dueño del informe mensual/KR-2.1; `GET /api/v1/fuel/units` ordena activas primero y luego por código.

**Never:** no cambiar `GET /api/v1/admin/catalogos`, `AdminUnitSchema`, las rutas/columnas de unidades de E02/E09 ni el catálogo de captura (`GET /dispatch/catalogs` sigue solo activas); no ampliar `correctedByName`, `tripNumber` en `FuelSegmentReason` ni `frozenAt`/`isFrozen` en `FuelSegmentRef`; no modificar la regla/ventana de E05, cálculo de tramos/huecos/reconciliación/congelamiento de 4.3 ni comparaciones ya guardadas; no editar migraciones aplicadas; no implementar informe mensual, comparación multi-periodo ni banda `KR-2.1`; no agregar dependencias externas.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E04-REQ-58..62 | REFERENCE_ADMIN | `GET /admin/combustible/referencias` y `PUT /admin/combustible/unidades/:id/referencia` con `"8.20"`, edición y `null`; roles supervisor/dueno/operador; `0`, `100.01`, `"8.205"`, no numérico, campos extra; unidad inexistente | Lista todas las unidades activas/inactivas por código con valor 2 dec o null, km/L derivado y autor/hora; PUT guarda en `units.fuel_reference_l100km`, audita y actualiza `updated_by/at`, responde recurso; `null` deja `sin referencia` conservando auditoría; catálogo E09 intacto | 403 otros roles; 400 `VALIDATION_ERROR` con `fields.fuelReferenceL100km`; 404 `CATALOG_ENTRY_NOT_FOUND` |
| E04-REQ-63..65,73 | COMPARISON | Tramo cerrado completo con distancia > 0 y referencia frente a abierto y sin distancia | Consumo 4 dec `litros * 100000 / distancia_m`; km/L y referencia derivados por `l100kmToKmPerL`; desviación 2 dec `(consumo - ref) / ref * 100` (positiva consume más); UI km/L con dirección; abierto sin comparación y `Se calcula al cerrar` | No comparable sin referencia/incompleto |
| E04-REQ-64,66 | REFERENCE_CONSERVED | Referencia A; tramo cerrado evaluado; cambio a B; nuevo/recalculado no congelado y congelado | Comparación previa conserva A y su desviación; PUT no toca comparaciones; nuevo/recalculado no congelado usa B con versión nueva; congelado conserva; UI «Referencia usada» con «conservada al evaluar este tramo» | Sin escritura de comparaciones desde PUT |
| E04-REQ-67,68 | NO_REFERENCE | Unidad sin referencia o retirada; tramo cerrado | Unidad `sin referencia` en listados/detalle/catálogo; comparación vigente con referencia/kmL/desviación null, `isComplete=false`, motivo `sin_referencia`; con incompleto ambas píldoras/motivos y `No comparable · sin referencia`; comparaciones previas conservan la suya | Sin desviación válida |
| E04-REQ-69..72 | OVERVIEW | `GET /fuel/overview` con completos de varias unidades, incompletos, sin referencia y sin tramos; filtros `unitId/from/to` locales sobre `closedAt`; supervisor/dueno/admin | Promedio ponderado por km de cerrados completos (`incluye sin referencia`, excluye incompletos) y km/L derivado; incompletos aparte con motivos; totales coherentes; `units[]` todas (o filtradas) con `hasReference`, conteos, acumulado solo completos o null y `latestSegment` con comparación conservada o null; filtros coherentes | 400 validación; 403 administrador |
| E04-REQ-56,57 | ROLE_VIEWS | Supervisor/dueño/admin en `/combustible` | Supervisor entra a `/combustible/tramos` y conserva escritura/Vista global; dueño entra a `/combustible/global`, recorre Tramos/Cargas/global sin botones de escritura; admin sin entrada y URL directa redirige a inicio; Combustible en navegación de supervisor y dueño | Permiso denegado redirige |
| E04-REQ-56,57 | FUEL_UNITS_SELECTOR | `GET /fuel/units` con supervisor/dueno/admin; unidades activas/inactivas; selector de filtros y de captura | Endpoint devuelve todas con `id,code,plate,isActive`, activas primero y luego código; admin 403; selector filtros muestra activas primero e inactivas atenuadas `U-05 · placa · inactiva`, filtra histórico en solo lectura, no captura; captura sigue con activas de dispatch/catalogs; filtro recorta listas/overview | 403 admin |
| E04-REQ-69..72 | GLOBAL_TAB | Pestaña Vista global con rango inicial último 30 días en `America/Mexico_City`, filtros editables, `Limpiar filtros`, completos/incompletos/sin tramos/sin referencia | Tarjeta Promedio de flota con km/L, leyenda de contexto y totales o sin completos; tabla Por unidad con inactiva, referencia/sin referencia, último tramo, consumo acumulado `N completos · M incompletos` o `Sin tramos completos`, desviación y estado; seleccionar unidad ofrece `Abrir tramo` a `/combustible/tramos?segment=<id>`; incompletos aparte con nota; rango viaja como from/to y Limpiar consulta histórico; estados carga/vacío/sin resultados/error con Reintentar | Error con Reintentar |
| E04-REQ-58..62,64,67,68 | ADMIN_UNITS_UI | Pestaña Unidades con administrador: columna y campo referencia, inválidos 0/120/8.205, guardado, retiro, fallo PUT; otros roles | Columna `Referencia (L/100 km)` con 2 dec o píldora `sin referencia` y autor/hora o `Sin captura`; alta/drawer con campo, rango, ayuda y errores de campo/franja; vacío guarda null; primero E09 y luego PUT si cambió (alta crea unidad primero); fallo ref deja unidad guardada y drawer abierto para reintentar; franjas ok confirman valor y conservación de comparaciones; solo L/100 km; ningún otro rol ve/edita campo ni rutas E04 | Error de red conserva valor |

</frozen-after-approval>

## Code Map

- `packages/core/src/schemas.ts` — agregar constantes/esquemas `FUEL_REFERENCE_MIN/MAX`, `AdminUnitFuelReferenceSchema`, `UpdateUnitFuelReferenceRequestSchema`, `FuelUnitOptionSchema`, `FleetContextSchema`, `FleetUnitFuelSummarySchema`, `FleetFuelSummarySchema`, respuestas y query `FuelOverviewQuerySchema`; no tocar `AdminUnitSchema`.
- `packages/fuel/src/overview.ts` — helpers puros `computeFleetContext`, `computeAccumulatedConsumption` y exportarlos en `index.ts`; reutilizar conversión actual.
- `apps/api/src/admin/fuel-reference-routes.ts` — `GET /api/v1/admin/combustible/referencias` y `PUT /api/v1/admin/combustible/unidades/:id/referencia` (`administrador`, Zod, transacción, `FOR UPDATE`, auditoría propia + genérica, `CATALOG_ENTRY_NOT_FOUND`, no tocar comparaciones).
- `apps/api/src/fuel/overview.ts` — `listFuelUnits` (`/fuel/units`) y `loadFuelOverview` (`/fuel/overview`) con filtros locales sobre `closed_at`, agregados de completos, incompletos aparte, summary por unidad y latestSegment con comparación vigente.
- `apps/api/src/fuel/routes.ts`, `apps/api/src/app.ts` — registrar endpoints nuevos y `adminFuelReferenceRoutes`; mantener roles y esquemas.
- `apps/web/src/lib/api.ts` — métodos `listFuelUnits`, `getFuelOverview`, `getAdminFuelReferences`, `updateUnitFuelReference`.
- `apps/web/src/pages/combustible/` — `VistaGlobalPanel.tsx` nuevo; `TramosPanel.tsx`, `CargasPanel.tsx`, `SegmentDetailDrawer.tsx`, `format.ts` con selector `/fuel/units`, comparación en km/L con dirección/`sin referencia`/referencia conservada y abierto `—`/`Se calcula al cerrar`; `CargasPanel` conserva unidades activas de dispatch/catalogs para captura.
- `apps/web/src/pages/CombustiblePage.tsx`, `apps/web/src/App.tsx`, `apps/web/src/pages/DispatchPage.tsx`, `apps/web/src/pages/MonitoreoPage.tsx` — entrada por rol (`/combustible` supervisor→tramos, dueño→global; enlace de navegación a `/combustible`), pestaña global real.
- `apps/web/src/pages/AdminCatalogosPage.tsx`, `apps/web/src/pages/admin/CatalogListPanel.tsx` — columna y campo de referencia en L/100 km, carga separada de `/admin/combustible/referencias`, validación local, guardado secuencial E09→PUT referencia, reintento con drawer abierto, mensajes y `Sin captura`; no modificar `AdminUnit`/schema de catálogos.
- Pruebas: `packages/fuel/test/fuel.test.ts`, `apps/api/test/integration/e04-fuel-reference-overview.test.ts` nuevo, `apps/web/test/combustible-tramos.test.tsx`, `apps/web/test/combustible-global.test.tsx` nuevo, `apps/web/test/admin-catalogos.test.tsx`, `apps/web/test/combustible.test.tsx`.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/schemas.ts` y `packages/fuel/src/overview.ts` — DTOs/constantes y agregados exactos con pruebas unitarias.
- [x] `apps/api/src/admin/fuel-reference-routes.ts` y `apps/api/src/fuel/overview.ts` — endpoints de referencia, unidades y vista global; registrar en `routes.ts`/`app.ts`.
- [x] `apps/web/src/lib/api.ts` y páginas de Combustible — selector histórico, comparación/referencia conservada, Vista global, entrada por rol y navegación.
- [x] `apps/web/src/pages/AdminCatalogosPage.tsx` y `CatalogListPanel.tsx` — campo/columna/guardado secuencial de referencia en Unidades.
- [x] Pruebas de paquete, integración PostgreSQL y componentes web; registrar diferidos si surgen.

**Acceptance Criteria:**
- E04-REQ-58..62: WHEN el administrador fija/edita/retira la referencia, the system shall guardarla en L/100 km con autor/hora y rechazar a otros roles y valores inválidos.
- E04-REQ-63..68,73: WHEN se consulta un tramo cerrado, the system shall mostrar consumo/referencia en km/L con dirección y referencia conservada, marcando `sin referencia`/incompleto como no comparable.
- E04-REQ-69..72: WHEN se consulta la vista global, the system shall mostrar promedio ponderado de cerrados completos como contexto, incompletos aparte y consumo acumulado sólo de completos.
- E04-REQ-56,57,74: WHEN supervisor o dueño entran a Combustible, the system shall ofrecer la vista por rol con entrada correcta, selectores con inactivas desde `/fuel/units` y sin trabajo manual.

## Implementation Notes

- Se agregaron DTOs/esquemas E04-S4 en `packages/core` (`AdminUnitFuelReference`, `FuelUnitOption`, `FleetFuelSummary`, etc.) y helpers puros `computeFleetContext`/`computeAccumulatedConsumption` en `@geokontrol/fuel`.
- `apps/api/src/admin/fuel-reference-routes.ts` administra la referencia en L/100 km con `FOR UPDATE`, auditoría propia y genérica, sin tocar `GET /admin/catalogos` ni `AdminUnitSchema`; `apps/api/src/fuel/overview.ts` expone `/fuel/units` y `/fuel/overview` con filtros locales sobre `closed_at`, promedio ponderado y acumulados por unidad.
- La web agregó `VistaGlobalPanel`, selector histórico con inactivas desde `/fuel/units`, presentación de comparación/referencia conservada/`sin referencia`/abierto en Tramos y detalle, entrada por rol en `/combustible`, enlace en la navegación del dueño y campo/columna/guardado secuencial de referencia en Unidades.
- Pruebas nuevas: `packages/fuel/test/fuel.test.ts` (15), `apps/api/test/integration/e04-fuel-reference-overview.test.ts` (3), `apps/api/test/integration/e04-fuel-overview.test.ts` (1), `apps/web/test/combustible-global.test.tsx` (8), `apps/web/test/admin-unidades-referencia.test.tsx` (6), ampliaciones en `apps/web/test/combustible-tramos.test.tsx` y `apps/web/test/combustible.test.tsx`.

## Plan Change Log

## Review Triage Log

- 2026-12-15 — Revisión `quick` sobre el diff (un solo lente). Hallazgos reales y parchados: (1) tras fallar la referencia en un alta o al guardar una edición solo de referencia, el reintento reenviaba el `PATCH` de E09; ahora `CatalogListPanel` solo envía E09 si cambiaron sus campos (`primaryFields`) y el reintento de alta solo hace el `PUT` de referencia. (2) `latestSegment` de `overview` devolvía `null` si el último cerrado no tenía comparación vigente, y los cerrados `sin_calcular` desaparecían de la vista global; ahora busca el último cerrado con comparación y lista aparte todo cerrado no completo. (3) la carga de catálogos E09 quedó acoplada con `Promise.all` a las referencias de E04; ahora usa `Promise.allSettled` con error propio solo en Unidades para no inutilizar el catálogo si falla el recurso E04. (4) guardar la referencia no refrescaba la columna/cabecera «Último cambio» de la unidad; ahora actualiza la fila de `catalogs.units` con la auditoría devuelta. (5) la Vista global usaba `hasReference` actual para estado/subtítulo en vez de la comparación conservada; ahora deriva estado y motivo desde `comparison.referenceKmPerL`/`incompleteReasons`. (6) el dueño no tenía enlace navegable a Combustible desde `/analisis`; se agregó en `RoleShell`. (7) se restauró el guion largo `—` de columnas extra sin `render` en `CatalogListPanel`. Pruebas nuevas/actualizadas: selector de `PATCH` cero al reintentar/solo referencia, entrada del dueño desde `/analisis` y ajustes de aserciones. Diferidos: ninguno de la revisión; se registró en `deferred-work.md` la prueba E05 dependiente de la hora del día observada en la corrida final (ajena a E04-S4).

- 2026-12-15 — Revisión `bmad-review` del diff `5f92dc4..b7d7d2f` con lentes adversarial, edge-case-hunter y verification-gap. Parches críticos aplicados: (1) `AdminCatalogosPage` ya no muestra `sin referencia`/`Sin captura` falsos cuando falla `GET /admin/combustible/referencias`, oculta el campo de referencia hasta recargar y no envía `PUT` en ese estado; (2) `CatalogListPanel` evita repetir el `PATCH` de E09 tras un fallo posterior de referencia (refresca `initialValues` de campos primarios) y mantiene el formulario sucio con `pendingAfterSave` mientras hay reintento pendiente; (3) `VistaGlobalPanel` valida `Desde <= Hasta` en cliente, muestra el error de validación, no presenta datos viejos como si fueran del filtro nuevo, reintenta con el último filtro solicitado y distingue `sin_calcular`/comparación nula en la tabla de incompletos y en el estado/filas sin comparación; (4) `overview` clasifica de forma coherente todos los cerrados (completos contables vs. listados aparte) para que `completeSegmentCount`, `incompleteSegmentCount`, acumulados y `fleet` no diverjan; (5) se eliminó el párrafo duplicado `No comparable · sin referencia` del detalle. Pruebas nuevas/actualizadas: carga fallida de referencias sin falso `sin referencia`, reintento de edición sin `PATCH` extra, límites `0`/`100.01`, divergencia referencia actual vs. conservada, estados `sin tramos`/`incompleto`, validación local de rango, filtro local por zona horaria con tramo de las 03:00Z, cerrado `sin_calcular` aparte y `GET /admin/combustible/referencias` tras fijar/retirar. Diferidos nuevos en `deferred-work.md`: acotar/transaccionar `overview`, error de `listFuelUnits` en selectores, helper compartido de validación/formato y etiqueta para último cerrado pendiente de cálculo.

## Design Notes

- Overview: `fleet` agrega cerrados (`closed_at` dentro del rango local si viene `from`/`to`), `completeness='completo'`, `distance_m > 0` y comparación vigente; `averageL100km = Σlitros/Σkm*100` con redondeo 4 dec y `averageKmPerL` derivado. `incompleteSegments` lista aparte los cerrados no completos (`incompleto` y `sin_calcular`) con su comparación vigente. `units[]` incluye todas las unidades o sólo la filtrada; `latestSegment` es el último cerrado del filtro con comparación vigente; el promedio nunca se usa como referencia de fila. El estado y subtítulo de la fila salen de la comparación conservada (`referenceKmPerL`/`incompleteReasons`), no de `hasReference` actual.
- Referencia admin: `PUT` escribe `fuel_reference_l100km`, `fuel_reference_updated_by/at`, `updated_by/at`; `GET` ordena por `code` y devuelve autor/hora de la auditoría de referencia (incluso tras `null`). `UpdateUnitFuelReferenceRequestSchema` admite `null` o decimal string 0.01..100.00 con hasta 2 dec normalizado a 2.
- UI: pantallas de Combustible sólo en km/L; pantalla de administración sólo en L/100 km e ignora `referenceKmPerL`; la captura de carga mantiene `dispatch/catalogs` activas y los filtros usan `/fuel/units` (inactivas con `· inactiva` y texto atenuado). `Limpiar filtros` de Vista global vacía `from`/`to` y consulta todo el histórico.
- Unidades en alta: si el `PUT` de referencia falla tras crear la unidad, la fila guardada permanece en la tabla y el formulario queda abierto sobre la unidad creada para reintentar sólo la referencia.

## Verification

**Commands:**
- `pnpm -r typecheck` — 2026-12-15 23:04:06–23:04:49: limpio (6 proyectos).
- `pnpm build` — 2026-12-15 23:04:06–23:05:02: limpio (solo warnings conocidos de Zod/chunk de Vite).
- `pnpm --filter @geokontrol/core test` — 2026-12-15 23:04:09: 23/23.
- `pnpm --filter @geokontrol/telemetry test` — 2026-12-15 23:04:13: 200/200 (11 archivos).
- `pnpm --filter @geokontrol/fuel test` — 2026-12-15 23:04:20: 15/15.
- `pnpm --filter @geokontrol/worker test` — 2026-12-15 23:04:44: 67/67 (6 archivos).
- `pnpm --filter @geokontrol/web test` — 2026-12-15 23:05:06–23:05:53: 230/230 (12 archivos, incluidos `combustible-global.test.tsx` y `admin-unidades-referencia.test.tsx`).
- `pnpm --filter @geokontrol/api test` con `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable` — corrida previa a los parches de revisión 2026-12-15 22:44:20–22:47:47: 342/342 (24 archivos). Corrida 23:05:06–23:09:09: 341/342; la única falla es la prueba E05 preexistente dependiente de la hora `lee el cierre y el veredicto en la jornada y en el viaje en vivo` (a las 23:09 locales `Date.now()+1h` cae en el día siguiente; aislada 44/45), ajena a E04-S4 y registrada en `deferred-work.md`. La suite de API excluyendo ese archivo E05: 2026-12-15 23:10:09–23:13:28, 23 archivos, 297/297.
- **Parches de revisión `bmad-review` (2026-12-15):**
  - `pnpm -r typecheck` — 23:43:07–23:44:15: limpio (6 proyectos).
  - `pnpm build` — 23:43:07–23:44:15: limpio (solo warnings conocidos).
  - `core` 23/23, `telemetry` 200/200, `fuel` 15/15, `worker` 67/67 — 23:43:07–23:43:45.
  - `pnpm --filter @geokontrol/web test` — 23:44:20–23:45:17: 233/233 (12 archivos).
  - Suite de API excluyendo `e05-jornada-cierre.test.ts` — 23:44:20–23:47:26: 22 archivos, 297/298; la única falla es la prueba E02-S5 dependiente de la hora `edita paradas y salida con una versión nueva…` por `departureAt = Date.now() + 30 min` cruzando la medianoche local (registrada en `deferred-work.md`).
  - Suites E04 de integración PostgreSQL (`e04-combustible`, `e04-fuel-segments`, `e04-fuel-reconcile`, `e04-fuel-reference-overview`, `e04-fuel-overview`) — 23:47:39–23:48:20: 5 archivos, 32/32.
