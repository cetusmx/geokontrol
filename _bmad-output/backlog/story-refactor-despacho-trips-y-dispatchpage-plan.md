---
title: 'Refactor de despacho: trips.ts, DispatchPage.tsx y mapa compartido'
type: refactor
ticket: 'story-refactor-despacho-trips-y-dispatchpage'
created: '2026-12-29'
status: done
baseline_revision: 'f2b83b6597323caa9764cc2e0f48774735cb4294'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/epic-agrupacion-y-asignacion-retrospective.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml'
  - '_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/mockups/despacho-supervisor.html'
  - '_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/mockups/despacho-lofi.html'
  - 'docs/decisions/adr-correccion-de-tripulacion-de-viaje-cerrado.md'
  - 'apps/api/src/dispatch/trips.ts'
  - 'apps/api/src/dispatch/trip-routes.ts'
  - 'apps/web/src/pages/DispatchPage.tsx'
  - 'apps/web/src/pages/AdminCompanyPage.tsx'
  - 'apps/web/src/pages/dispatch/PlanMap.tsx'
  - 'apps/web/src/pages/dispatch/MapErrorBoundary.tsx'
  - 'apps/web/src/pages/dispatch/ArmadoPanel.tsx'
  - 'apps/web/src/pages/dispatch/TripsPanel.tsx'
  - 'apps/web/src/components/MapFallback.tsx'
  - 'apps/web/src/lib/map.ts'
  - 'apps/api/test/dispatch-trips.test.ts'
  - 'apps/api/test/integration/e02-despacho.test.ts'
  - 'apps/web/test/dispatch.test.tsx'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06, REQ-07, INV-10, INV-15, INV-19

**Problem:** `apps/api/src/dispatch/trips.ts` (~3,327 líneas) concentra catálogos/parámetros, planificación, guardado/detalle, tripulación/vida y cancelación/cierre; `apps/web/src/pages/DispatchPage.tsx` (~2,465 líneas) mezcla estado, envíos, pestañas, avisos y mapa; y el mapa/error boundary/fallback se repite entre `DispatchPage.tsx` y `AdminCompanyPage.tsx`. Cada cambio obliga a leer y tocar archivos que mezclan responsabilidades sin defecto funcional abierto.

**Approach:** Dividir `trips.ts` en módulos hermanos bajo `apps/api/src/dispatch/trips/` por interés, dejando `trips.ts` como barrel explícito de la misma superficie pública. Extraer de `DispatchPage.tsx` los paneles de envíos, estado/avisos y mapa, reutilizando `pages/dispatch/*` ya extraídos. Mover a un módulo compartido el error boundary, la configuración de Google Maps y las piezas del fallback usados por despacho y `AdminCompanyPage`, conservando centros, `data-testid`, textos y estados.

## Boundaries & Constraints

**Always:** `INV-10` (ruta planeada intacta y versionada), `INV-15` (aislamiento por empresa sin cambios), `INV-19` (unidad inmutable); extensión de tripulación `AD-90`/`TRIP_CREW_NO_CHANGE` (estado `cerrado` no congelado, no-op normalizado sin evento, precedencias y `TRIP_UNIT_IMMUTABLE`); misma superficie exportada de `trips.ts` para rutas, worker y pruebas; rutas, DTOs, códigos/mensajes de error, permisos, auditoría, transacciones, SQL, textos visibles, `data-testid`, semántica ARIA y estados de UI idénticos; `MapErrorBoundary`/`GoogleMapProvider`/fallback compartidos por despacho y `AdminCompanyPage` sin duplicar configuración ni fallback.

**Never:** añadir o editar migraciones; cambiar `contract.yaml`, arquitectura, UX, pruebas, dependencias o fuentes operativas de E03/E04/E05/E08; fijar techos artificiales de líneas; implementar funcionalidades o cambios de UX; reescribir aserciones funcionales existentes salvo imports/rutas por el refactor.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01, REQ-02 | Inventario API de despacho | `apps/api/src/dispatch/trips.ts` y nuevo `trips/` | Catálogos/parámetros, planificación, guardado/detalle, vida/tripulación y cancelación/cierre en módulos separados; `trips.ts` reexporta exactamente los exports previos; imports de rutas/worker/pruebas compatibles | Sin error |
| REQ-03 | Inventario UI de despacho | `apps/web/src/pages/DispatchPage.tsx` y `pages/dispatch/*` | Envíos, viajes, armado y estado/avisos separados; `TripsPanel`/`ArmadoPanel`/`BoardStrip` reutilizados sin duplicarlos; textos, `data-testid` y estados idénticos | Sin error |
| REQ-04 | Mapa compartido | `DispatchPage.tsx`, `AdminCompanyPage.tsx`, `MapErrorBoundary` y fallbacks | Ambos consumen el mismo módulo compartido para error boundary/configuración Google Maps/fallback; centro por defecto, `gm_authFailure`, estados de fallo y SVG preservados | Mismo comportamiento de error |
| REQ-05, REQ-06 | Contrato y suites | Diff y suites existentes API/web/worker/mobile/paquetes | Comportamiento, contrato E02 `v1.2.0`, `AD-90`, `INV-10`/`15`/`19` y textos intactos; aserciones funcionales conservadas verdes | Typecheck/build limpios |
| REQ-07 | Límites del cambio | `git diff --stat` y `infra/migrations/` | Sin migraciones ni cambios en contratos, ADR, fuentes operativas de E03/E04/E05/E08 o pruebas funcionales | Sin error |

</frozen-after-approval>

## Code Map

- `apps/api/src/dispatch/trips.ts:1-3327` — barril y fuente única actual; exports: `OPEN_TRIP_STATUSES`, `STOP_SERVICE_FALLBACK_MINUTES`, `DispatchSettings`, `loadDispatchSettings`, `loadCatalogs`, `ResolvedStop`, `FrozenPlanStop`, `resolvePlanStops`, `PreparedPlan`, `PlanOptions`, `tripEmptyRejection`, `assertTripShape`, `preparePlan`, `ComputedPlan`, `planFromInputs`, `computeTripPlan`, `MAX_TRIP_ASSISTANTS`, `SaveTripAssistant`, `loadCrewAvailability`, `SaveTripOptions`, `loadTripDetail`, `insertRouteVersion`, `insertDispatchEvent`, `saveTrip`, `ListTripsOptions`, `listTrips`, `resolvePendingNotices`, `UpdateTripStopsOptions`, `updateTripStops`, `UpdateTripCrewOptions`, `CrewCorrectionStateError`, `crewCorrectionStateError`, `crewCorrectionUnitError`, `crewCorrectionHasChange`, `buildCrewCorrectionPayload`, `updateTripCrew`, `DepartTripOptions`, `departTrip`, `startTripByUnit`, `CloseTripManuallyOptions`, `closeTripManually`, `ExcludeTripOptions`, `excludeTripFromVerdict`, `CancelTripOptions`, `cancelTrip`, `ConcludeCancellationOptions`, `concludeCancellation`, `reserveDraftShipments`.
- Consumidores de `trips.ts`: `trip-routes.ts:34-48`, `start-trip.ts:5`, `catalog-routes.ts:6`, `test/mobile-close-signals.test.ts:10-15`; conservar el barril evita cambiar firmas y permite actualizar imports a módulos concretos sin romper pruebas.
- Plan de módulos API (`apps/api/src/dispatch/trips/`): `catalogos.ts` (líneas 48-217: constantes, settings, `requireCenter`, `loadCatalogs`), `planificacion.ts` (219-797 y 3309-3327: pines, plan OSRM, forma, `computeTripPlan`, `reserveDraftShipments`), `compartido.ts` (tipos de fila, `loadTripRow`, `loadCurrentRoute`, `insertRouteVersion`, `insertDispatchEvent`, `runTripWrite`, lectura/reemplazo de paradas, avisos y auditoría de pedidos, `findOpenTrip`, `loadAssistantsForSave`, `MAX_TRIP_ASSISTANTS`), `guardado.ts` (799-1961 y 2186-2439: `saveTrip`, `listTrips`, `loadTripDetail`, `updateTripStops`, `loadCrewAvailability`), `vida-viaje.ts` (2441-2803: tripulación/AD-90, `departTrip`, `startTripByUnit`), `cancelacion-cierre.ts` (2805-3307: cierre manual, exclusión, anulación y conclusión de cancelación); grafo acíclico `compartido`/`catalogos`/`planificacion` -> `guardado`/`vida-viaje`/`cancelacion-cierre`; `trips.ts` solo reexporta.
- `apps/web/src/pages/DispatchPage.tsx:1-2465` — estado y handlers; ya extraídos `ArmadoPanel.tsx`, `TripsPanel.tsx`, `BoardStrip.tsx`, `PlanMap.tsx`, `CrewBlock.tsx`, `SequenceList.tsx`, `ReservationCountdown.tsx`. Extraer `pages/dispatch/ShipmentsPanel.tsx` (filas, detalle de clientes, sugerencia 30 m, vacío, hoy/próximos/atrasados y modo agregar), `pages/dispatch/DispatchStatus.tsx` (cabecera, aviso de centro sin configurar, aviso guardado y `BoardStrip`) y `pages/dispatch/DispatchMapPanel.tsx` (contenedor del mapa, `PlanMap`, mapa Google/fallback de envío, composición y resumen seleccionado); conservar en página estado, efectos, pestañas/pie y handlers.
- `apps/web/src/pages/AdminCompanyPage.tsx:1-864` — `CompanyMapErrorBoundary` duplicado, `getDefaultCenter`, lectura de `VITE_GOOGLE_MAPS_API_KEY`, efecto `gm_authFailure`, `APIProvider`+`Map` y SVG fallback `company-fallback-map`. `DispatchPage.tsx:187-334, 2278-2461` repite `DispatchFallbackMap`, `APIProvider` y boundary; `MapErrorBoundary.tsx` ya existe; `PlanMap.tsx` y `PinCaptureBlock.tsx` también usan boundary/`APIProvider`.
- Nuevo `apps/web/src/components/SharedMap.tsx`: `MapErrorBoundary`, `GoogleMapProvider` (boundary + `APIProvider` con `libraries={['marker']}` y `onError`), `useGoogleMapsFallback` (estado `mapsFailed` y cadena de `gm_authFailure` con opción de preservar el comportamiento actual de despacho), `getGoogleMapsApiKey`, `FallbackMapSurface` y `FallbackCenterMarker`; `pages/dispatch/MapErrorBoundary.tsx` queda como reexportación para no romper imports. Mantener `lib/map.ts` como fuente de `getDefaultMapCenter` y `components/MapFallback.tsx` para el pin de catálogo.
- Pruebas: `apps/api/test/dispatch-trips.test.ts` (4,8xx líneas), `apps/api/test/integration/e02-despacho.test.ts`, `apps/web/test/dispatch.test.tsx` (3,2xx líneas), `apps/web/test/app.test.tsx:463-592`, `apps/web/test/admin-catalogos.test.tsx:2193-2361`; no cambiar aserciones funcionales.

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/src/dispatch/trips/{catalogos,planificacion,compartido,guardado,vida-viaje,cancelacion-cierre}.ts` y `trips.ts` — mover literalmente cada bloque por interés con imports ajustados y barril de superficie explícita — REQ-01, REQ-02, REQ-05.
- [x] `apps/api/src/dispatch/{trip-routes,catalog-routes,start-trip}.ts` — apuntar imports al módulo concreto sin cambiar firmas ni comportamiento — REQ-02.
- [x] `apps/web/src/components/SharedMap.tsx` y `pages/dispatch/MapErrorBoundary.tsx` — centralizar error boundary, proveedor Google Maps, hook de fallo y piezas SVG de fallback; reexportar compatibilidad — REQ-04, REQ-05.
- [x] `apps/web/src/pages/AdminCompanyPage.tsx` y `DispatchPage.tsx`/`DispatchMapPanel.tsx` — consumir `SharedMap` conservando `mapId`, centros, `gm_authFailure`, fallback y `data-testid` — REQ-04, REQ-05.
- [x] `apps/web/src/pages/dispatch/{ShipmentsPanel,DispatchStatus}.tsx` y `DispatchPage.tsx` — separar envíos, estado/avisos y composición reutilizando `TripsPanel`/`ArmadoPanel`/`BoardStrip`/`PlanMap` — REQ-03, REQ-05.
- [x] Verificar typecheck/build, suites unitarias de todos los paquetes, `dispatch-trips.test.ts`, `dispatch.test.tsx`, `e02-despacho.test.ts` y suite completa API contra PostgreSQL 18 desechable NUEVO en 55432 con ciclo de 42 migraciones; commit en `main`, plan y ticket en `built` — REQ-05, REQ-06, REQ-07.

**Acceptance Criteria:**
- REQ-01: WHEN se inspecciona `apps/api/src/dispatch/trips/`, the system shall presentar catálogos/parámetros, planificación, guardado/detalle, vida/tripulación y cancelación/cierre en módulos separados.
- REQ-02: WHEN se comparan los exports de `trips.ts` antes/después y los imports de rutas/worker/pruebas, the system shall conservar los mismos nombres, firmas y semántica.
- REQ-03: WHEN se inspecciona `apps/web/src/pages/dispatch/`, the system shall presentar envíos, viajes, armado y estado/avisos en componentes separados sin duplicar los ya extraídos.
- REQ-04: WHEN se revisan `DispatchPage.tsx` y `AdminCompanyPage.tsx`, the system shall compartir el mismo módulo de mapa/error boundary/fallback sin duplicar configuración ni SVG base.
- REQ-05: WHEN se compara el diff, the system shall conservar rutas, DTOs, errores, textos, permisos, auditoría, `AD-90`, `INV-10`/`15`/`19` y el contrato E02 `v1.2.0`.
- REQ-06: WHEN corren las suites existentes de todos los paquetes y API completa con PostgreSQL, the system shall quedar verde sin reescribir aserciones funcionales.
- REQ-07: WHEN se revisa `git diff --stat`, the system shall no mostrar migraciones ni cambios en contratos, ADR o fuentes operativas de otras épicas.

## Implementation Notes

Implementado por responsabilidad con movimiento literal de SQL, transacciones, validaciones, textos, JSX y helper de tripulación; barril explícito en `trips.ts` con los 48 exports originales (incluidos `AD-90`/`TRIP_CREW_NO_CHANGE` y `INV-10`/`INV-15`/`INV-19`). Sin cambios en rutas, DTOs, errores, permisos, auditoría, migraciones, contratos, ADR ni fuentes operativas de E03/E04/E05/E08. Commit de código en `main`: `2d898fe538b5a32c11b8cc1a7f01327b31c35962`.

Inventario antes -> después (líneas medidas en `HEAD` `f2b83b6`, commit de código y parches de revisión):
- `apps/api/src/dispatch/trips.ts` 3327 -> barril explícito 68 + `trips/catalogos.ts` 182, `planificacion.ts` 620, `compartido.ts` 644, `guardado.ts` 1040, `vida-viaje.ts` 377, `cancelacion-cierre.ts` 528; 48 exports originales conservados y consumidores `trip-routes.ts`, `catalog-routes.ts`, `start-trip.ts` importando del módulo concreto (pruebas pueden seguir usando el barril).
- `apps/web/src/pages/DispatchPage.tsx` 2465 -> 1660 compositor de estado/efectos; nuevos `pages/dispatch/ShipmentsPanel.tsx` 400, `DispatchStatus.tsx` 119, `DispatchMapPanel.tsx` 418 y `format.ts` 24; reutilizados `ArmadoPanel.tsx` 445, `TripsPanel.tsx` 821, `BoardStrip.tsx` 131, `PlanMap.tsx` 546, `CrewBlock.tsx` 205, `SequenceList.tsx` 212 y `ReservationCountdown.tsx` 72.
- `AdminCompanyPage.tsx` 864 -> 780; nuevo `components/SharedMap.tsx` 267 (error boundary, `GoogleMapProvider`, `useGoogleMapsFallback` con registro ordenado de `gm_authFailure`, `FallbackMapSurface`, `FallbackCenterMarker`, rejillas de fallback y `getGoogleMapsApiKey`); `MapErrorBoundary.tsx` queda como reexportación de 1 línea; `MapFallback.tsx` 153, `PlanMap.tsx`, `PinCaptureBlock.tsx`, `DispatchMapPanel.tsx`, `DispatchPage.tsx` y `AdminCompanyPage.tsx` consumen el módulo compartido conservando `mapId`, centro por defecto (`lib/map.ts`), `gm_authFailure` donde existía, fallback y `data-testid` (`company-fallback-map`, `dispatch-fallback-map`, `plan-fallback-map`, `map-fallback`). Nuevo `test/shared-map.test.tsx` (63 líneas) cubre el orden de desmontaje/restauración y el modo sin observador.

Verificación final (2026-12-29, hora local `America/Mexico_City`):
- `pnpm -r typecheck`: limpio 12:32:04-12:32:52. `pnpm build`: limpio 12:32:52-12:34:05 (solo advertencias preexistentes de Rollup/zod y tamaño de chunk).
- `pnpm --filter @geokontrol/api test -- test/dispatch-trips.test.ts`: 1 archivo, 55/55, 12:34:18-12:35:13. `pnpm --filter @geokontrol/web test -- test/dispatch.test.tsx`: 1 archivo, 50/50, 12:35:13-12:35:37.
- Suites unitarias por paquete: `core` 68/68 (12:35:37-12:35:41), `telemetry` 205/205 (12:35:41-12:35:46), `analysis` 59/59 (12:35:46-12:36:04), `fuel` 18/18 (12:36:04-12:36:08), `worker` 122/122 (12:36:08-12:36:28), `mobile` 67/67 (12:36:28-12:36:35), `web` 376/376 (12:36:35-12:38:03; ruido jsdom preexistente de `navigation`/`window.print`).
- Suite completa de API con `TEST_DATABASE_URL` contra PostgreSQL 18 desechable NUEVO (`postgres:18-alpine`, contenedor `gktest-pg`) en `55432`, 42 migraciones y ciclo abajo/arriba: 62/62 archivos y 608/608 pruebas, incluida `e02-despacho.test.ts`, 12:38:26-12:47:17; contenedor retirado. Sin omitidas ni fallos.
- Revisión quick: 2 hallazgos (low 1, false 1); patch aplicado a `PlanMap.tsx`/`MapFallback.tsx` para usar `FallbackMapSurface`/`FallbackCenterMarker`/constantes compartidas (cerrando la duplicación del SVG base); el cierre de plan/ticket/commit es este paso.
- Revisión `bmad-review` (adversarial, edge-case-hunter, verification-gap), 2026-12-29: parches críticos aplicados en `SharedMap.tsx`/`MapFallback.tsx`/`shared-map.test.tsx`: registro único y limpieza ordenada de `gm_authFailure`, dimensiones del fallback derivadas de la rejilla compartida, y pruebas del hook. Verificación tras parches: `pnpm -r typecheck` limpio 13:13:21-13:14:16; `pnpm build` limpio 13:14:16-13:16:06; `web` completo 26 archivos/378 pruebas 13:16:06-13:18:21 (incluye 2 pruebas nuevas del hook y las 4 suites de map/despacho en 125 pruebas 13:10:58-13:11:35). Hallazgos no parcheados por estar fuera del alcance de `REQ-04`: `MostradorPage.tsx` y `UnidadesMapa.tsx` conservan mapas propios preexistentes (deuda posterior); proyecciones duplicadas entre `PlanMap`/`DispatchMapPanel`, `role`/`ariaLabel` opcional del fallback de admin, shim de reexportación y prop bags amplios quedan como oportunidad de mantenimiento, no como defecto funcional.

## Plan Change Log

## Review Triage Log

- Quick, 2026-12-29: 2 hallazgos (high/medium/low/false/maybe-false: 0/0/1/1/0).
  - `PlanMap.tsx` y `MapFallback.tsx` conservaban SVG base y marcador CD duplicados frente a `SharedMap` — verdict `low`, route `patch`: aplicado; ambos usan `FallbackMapSurface`/`FallbackCenterMarker`/constantes compartidas y conservan sus `data-testid` y geometrías.
  - Plan/ticket aún sin cierre `built` ni commit al momento de la revisión — verdict `false`: no es defecto de código; la tarea de cierre del plan se ejecuta en el paso 5 con commit y estado `built`.
- `bmad-review`, 2026-12-29: parches críticos aplicados a la limpieza ordenada de `gm_authFailure` (`SharedMap.tsx`), a la derivación de dimensiones del fallback (`MapFallback.tsx`) y a la cobertura del hook (`shared-map.test.tsx`); hallazgos de duplicación preexistente en `MostradorPage`/`UnidadesMapa` y de mantenimiento quedan fuera de `REQ-04` y registrados en Implementation Notes.

## Design Notes

- **Barril explícito en API:** `trips.ts` mantiene exactamente los 48 exports actuales reexportando de `trips/*`; los módulos internos importan de `compartido.ts`/`catalogos.ts`/`planificacion.ts` y nunca de `trips.ts`, evitando ciclos. Aristas reales del grafo: `compartido -> planificacion` (solo tipo `ResolvedStop`), `planificacion -> catalogos`, `guardado -> compartido/catalogos/planificacion`, `vida-viaje -> compartido/guardado` y `cancelacion-cierre -> compartido/planificacion/guardado`; sin ciclos. Las rutas importan del módulo de interés y el barril queda como contrato de compatibilidad para pruebas y futuros consumidores.
- **Movimiento literal:** SQL, textos de error, orden de validaciones, locks, transacciones, cálculos de ETA y helpers de tripulación (`crewCorrectionHasChange`, `crewCorrectionStateError`, `crewCorrectionUnitError`, `buildCrewCorrectionPayload`) se copian sin reformular; solo cambian ubicación e imports.
- **UI por composición:** `DispatchPage.tsx` conserva el estado y los efectos; `ShipmentsPanel`, `DispatchStatus` y `DispatchMapPanel` reciben props y JSX literal; `TripsPanel` y `ArmadoPanel` no se modifican salvo imports si hiciera falta.
- **Mapa compartido:** `SharedMap` expone un `GoogleMapProvider` equivalente a `MapErrorBoundary > APIProvider(libraries=['marker'])` y un `useGoogleMapsFallback` que replica el encadenado de `gm_authFailure` donde ya existía (`AdminCompanyPage`, `PinCaptureBlock`) y conserva el despacho sin manejador nuevo. El fallback SVG comparte rejilla, vialidades y marcador CD con parámetros de tamaño/rutas para no alterar la salida visual ni los `data-testid` (`company-fallback-map`, `dispatch-fallback-map`, `plan-fallback-map`, `map-fallback`).

## Verification

**Commands:**
- `pnpm -r typecheck` — expected: sin errores.
- `pnpm build` — expected: compilación de todos los paquetes y apps sin errores.
- Suites unitarias por paquete (`core`, `telemetry`, `analysis`, `fuel`, `worker`, `mobile`, `web`) — expected: todas verdes; conservar los conteos esperados de la línea base.
- `pnpm --filter @geokontrol/api test -- test/dispatch-trips.test.ts` — expected: verde.
- `pnpm --filter @geokontrol/web test -- test/dispatch.test.tsx` — expected: verde.
- `pnpm --filter @geokontrol/api test` con `TEST_DATABASE_URL` contra PostgreSQL 18 desechable nuevo en `55432` (`gktest-pg`) — expected: 42 migraciones abajo/arriba y suite completa de API verde, incluido `e02-despacho.test.ts`.
- `git diff --stat baseline_revision` — expected: sin cambios en `infra/migrations/`, contratos, ADR ni fuentes operativas de E03/E04/E05/E08; solo código de despacho, mapa compartido y documentación del plan/ticket.
- Verificación de cierre 2026-12-29 13:25-13:58 (America/Mexico_City): typecheck/build OK; core 68/68, telemetry 205/205, analysis 59/59, fuel 18/18, worker 122/122, mobile 67/67, web 378/378; API dispatch-trips 55/55; API completa 62/62 archivos y 608/608 pruebas con PostgreSQL 18 desechable NUEVO en 55432 y ciclo de 42 migraciones. Ticket cerrado en done.
