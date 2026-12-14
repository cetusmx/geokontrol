---
title: 'Partir la jornada de la unidad por fuente de datos'
type: refactor
ticket: story-refactor-jornada-por-fuente
created: '2026-12-14'
status: built
baseline_revision: '8085757a9899758e6d7a6f21dcf510c4c38e7edd'
route: full
route_source: auto
risk: low
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - 'apps/api/src/telemetry/journey.ts'
  - 'apps/api/src/telemetry/live-queries.ts'
  - 'apps/api/test/telemetry-journey.test.ts'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, INV-10

**Problem:** `apps/api/src/telemetry/journey.ts` son 514 líneas con una sola función `loadUnitJourney` de 266 líneas que compone seis fuentes; cada cambio del seguimiento obliga a leer un archivo que mezcla viajes, puntos, geocercas, alertas y bitácora.

**Approach:** Mover cada fuente a `apps/api/src/telemetry/journey/` en su módulo (`viajes.ts`, `puntos.ts`, `geocercas.ts`, `alertas.ts`, `bitacora.ts`, más la unidad y el soporte compartido), dejar `journey.ts` como compositor de `loadUnitJourney` y conservar exactamente la superficie pública, el SQL, el orden y la respuesta.

## Boundaries & Constraints

**Always:** `INV-10` (la ruta planeada y el ETA planeado no se tocan). Movimientos mecánicos: mismas consultas con su texto y sus parámetros, mismo orden de lecturas y de composición, mismo orden por `origin_time`, mismo recorte UTC del día, misma ventana de ±90 s (`PHONE_MATCH_SECONDS`), misma `classifyPreferred`, mismo resumen sobre preferidos y mismos comentarios que explican esas reglas. `GET /api/v1/telemetry/units/:id/journey` no cambia.

**Never:** cambiar el DTO `UnitJourney` (vive en `@geokontrol/core`), el esquema, el contrato, `apps/api/src/telemetry/routes.ts` (no hace falta tocar ni su import), la prueba de rendimiento de treinta días ni las dependencias; reescribir o reformatear SQL; reordenar las lecturas (la jornada mide bajo un segundo); tocar los imports de `telemetry-journey.test.ts` o de `api.integration.test.ts`.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01 | Lectura de la jornada | `apps/api/src/telemetry/journey.ts` y `journey/*.ts` | Un módulo por fuente; `loadUnitJourney` solo compone | Sin error |
| REQ-02 | Tamaño de función | Funciones de `journey.ts` y `journey/` | Ninguna supera 100 líneas | Sin error |
| REQ-03 | Respuesta de la ruta | Suite de jornada con su doble de base | Mismo DTO, mismo orden, mismo recorte, misma clasificación y mismo resumen, sin cambiar aserciones | 404 solo para unidad inexistente |
| REQ-04 | Diff de SQL | `git diff` de `journey.ts` y `journey/` | Las cadenas de consulta no cambian | Sin error |

</frozen-after-approval>

## Code Map

- `apps/api/src/telemetry/journey.ts:1-514` — fuente única: tipos en 33-129, `iso`/`toNumber` en 131-137, `loadCurrentRoutes` en 139-191, `classifyPoints` en 193-243, `loadUnitJourney` en 245-509, `isInside` en 511-514.
- `apps/api/src/telemetry/journey.ts:356-372` — `trips` se arma con `routes` ya resuelto; `:374-472` compone `entries` en el orden puntos → geocercas → alertas → viajes → bitácora; `:474-476` ordena estable por `originTime`; `:487-494` suma distancia con `DEVICE_REPORTING_WINDOW_MINUTES`.
- `apps/api/src/telemetry/journey.ts:260-314` — unidad primero, luego las cuatro consultas del día en un solo `Promise.all`; `:316-332` rutas y bitácora en un segundo `Promise.all` solo si hay viajes.
- `apps/api/src/telemetry/routes.ts:47` — único import de producción: `loadUnitJourney`; `:616-632` la ruta.
- `apps/api/src/telemetry/trip-live.ts:13` y `trip-track.ts:8` — importan `type { JourneyDb } from './journey.js'`; hay que seguir exportándolo.
- `apps/api/test/telemetry-journey.test.ts:350-628` — doble de `Pool` que reconoce cada consulta por coincidencia de SQL aplanado (`flat`); mover el texto literal mantiene el reconocimiento. `:693` el `describe` de la jornada.
- `apps/api/test/api.integration.test.ts:8667` — prueba de rendimiento de treinta días (`E05-REQ-41`): jornada bajo 1 000 ms.
- `packages/telemetry/src/geofences/` — precedente de la parte 1 del refactor: módulos hijos + `compartido.ts`, hijos importan de `compartido.js` y nunca del orquestador.
- **Destino:** `journey.ts` (compositor, exporta `loadUnitJourney` y reexporta `JourneyDb`/`LoadJourneyOptions`), `journey/compartido.ts` (`JourneyDb`, `LoadJourneyOptions`, `iso`, `toNumber`, `isInside`, cálculo del día y de la ventana ±90 s), `journey/unidad.ts` (`loadUnit` con su 404), `journey/viajes.ts` (`loadTripRows`, `loadCurrentRoutes`, `toJourneyTrips`, `tripEntries`), `journey/puntos.ts` (`loadPointRows`, `classifyPoints`, `toJourneyPoints`, `pointEntries`, `summarizePoints`), `journey/geocercas.ts`, `journey/alertas.ts`, `journey/bitacora.ts`.

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/src/telemetry/journey/compartido.ts` — mover `JourneyDb`, `LoadJourneyOptions`, `iso`, `toNumber`, `isInside` y el cálculo de `date`/`from`/`to`/`windowFrom`/`windowTo` sin cambios — soporte único, sin ciclo con el compositor.
- [x] `apps/api/src/telemetry/journey/unidad.ts` — mover la consulta de `units`, su mapeo a `CatalogUnit` y el `AppError` 404 — la unidad es una fuente con su propio lector.
- [x] `apps/api/src/telemetry/journey/viajes.ts` — mover `loadCurrentRoutes` con su SQL, la consulta de `trips`, el mapeo a `JourneyTrip` y las entradas `arranque`/`cierre` — viajes y su ruta planeada.
- [x] `apps/api/src/telemetry/journey/puntos.ts` — mover la consulta de `telemetry_points` con la ventana de vecinos, `classifyPoints`, el mapeo a `JourneyPoint`, las entradas `punto` y el resumen con su tope de quince minutos — preferencia y métricas.
- [x] `apps/api/src/telemetry/journey/geocercas.ts` — mover la consulta de `geofence_events` y sus entradas — una fuente.
- [x] `apps/api/src/telemetry/journey/alertas.ts` — mover la consulta de `alerts` y sus entradas, recibiendo `unitCode` — una fuente.
- [x] `apps/api/src/telemetry/journey/bitacora.ts` — mover la consulta de `dispatch_events` y sus entradas — una fuente.
- [x] `apps/api/src/telemetry/journey.ts` — dejar `loadUnitJourney` como compositor: misma unidad primero, mismo `Promise.all` de las cuatro fuentes, segundo `Promise.all` de rutas y bitácora solo cuando `tripIds.length > 0` (si no, mapa vacío y `rows: []`), mismo orden de `entries`, `sort` estable y mismo retorno; reexportar `JourneyDb`/`LoadJourneyOptions` — conserva la superficie que consumen `routes.ts`, `trip-live.ts` y `trip-track.ts`.
- [x] Verificar tamaños, diff de SQL y suites según `## Verification`.
- [x] Cerrar el plan en `status: built` (no `done`), anotar en `## Implementation Notes` los tamaños, los conteos de pruebas, la hora y el tiempo de la prueba de treinta días, y añadir a `_bmad-output/initiative-geokontrol/deferred-work.md` una entrada por lo que quede diferido (p. ej. partir `telemetry-journey.test.ts` o unificar los `iso`/`toNumber` de H-21) — pedido explícito del usuario.

**Acceptance Criteria:**
- REQ-01: WHEN se lee `apps/api/src/telemetry/journey.ts` y `apps/api/src/telemetry/journey/`, the system shall tener viajes, puntos con su preferencia, geocercas, alertas y bitácora en módulos separados por fuente, con `loadUnitJourney` como compositor.
- REQ-02: WHEN se cuenta cada función de `journey.ts` y de `journey/`, the system shall mostrar 100 líneas o menos en todas.
- REQ-03: WHEN se corre la suite de jornada y la integración, the system shall devolver el mismo DTO, orden y resumen sin cambiar ninguna aserción.
- REQ-04: WHEN se revisa el diff de las consultas movidas, the system shall mostrar las mismas cadenas y los mismos parámetros.

## Implementation Notes

- Refactor mecánico completado en `apps/api/src/telemetry/journey/`: `compartido.ts` (60 líneas), `unidad.ts` (39), `viajes.ts` (165), `puntos.ts` (159), `geocercas.ts` (49), `alertas.ts` (71), `bitacora.ts` (50) y `journey.ts` (96), compositor de `loadUnitJourney` (52 líneas). Función más grande: `loadCurrentRoutes` con 48 líneas; ninguna supera 100.
- Las siete consultas (`units`, `trips`, `trip_planned_routes`, `telemetry_points`, `geofence_events`, `alerts`, `dispatch_events`) conservan texto, sangría y parámetros idénticos al original (comparación exacta contra `git show HEAD:apps/api/src/telemetry/journey.ts`: 7/7 coincidencias).
- Verificación 2026-12-14 13:24–13:26 local: `pnpm -r typecheck` y `pnpm build` limpios; suite de API con base desechable PostgreSQL 18: 13 archivos, 297/297 pruebas en verde (inicio 13:24:21, duración 80.69 s; sin el fallo conocido de reloj). La prueba `E05-REQ-41` de treinta días pasó en la suite y en ejecución aislada (caso completo con siembra y calentamiento: 3 238 ms a las 13:25, con la aserción de la lectura en servidor < 1 000 ms en verde).
- Diferido en `_bmad-output/initiative-geokontrol/deferred-work.md`: partir `telemetry-journey.test.ts` y unificar los `iso`/`toNumber` repetidos de H-21.

## Plan Change Log

## Review Triage Log

- Ronda 1 (lente quick, 2026-12-14): sin hallazgos.

## Design Notes

- **Sin ciclo de imports.** Los módulos hijos importan tipos y helpers de `journey/compartido.js`; solo el compositor importa los hijos. `JourneyDb` y `LoadJourneyOptions` se reexportan desde `journey.ts` con `export type` porque `isolatedModules` está activo y `trip-live.ts`/`trip-track.ts` los piden con `import type`.
- **Orden de composición intacto.** `entries` se concatena en el orden original —puntos, geocercas, alertas, viajes, bitácora— y después se ordena con el mismo comparador; `Array.prototype.sort` es estable, así que los empates de hora conservan ese orden. El resumen se calcula sobre `points` (preferidos con fix) con el mismo tope de `DEVICE_REPORTING_WINDOW_MINUTES`.
- **Consultas literales.** Cada archivo copia su sentencia con la plantilla y la sangría que tiene hoy, y sus parámetros en el mismo orden, para que el doble por coincidencia de SQL siga reconociéndola y el diff pruebe REQ-04. Son siete: `units`, `trips`, `trip_planned_routes`, `telemetry_points`, `geofence_events`, `alerts` y `dispatch_events`.
- **Tipos exportados para `declaration`.** `tsconfig.base.json` fija `declaration: true`, así que los `*Row` y `ClassifiedPoint` que aparecen en firmas de funciones exportadas se exportan desde su módulo para evitar TS4058/TS4023; no forman parte de la superficie pública de `journey.ts`.
- **Composición condicional.** Cuando la unidad no tiene viajes en el día, el compositor no consulta rutas ni bitácora y usa un mapa vacío y `{ rows: [] }` como hoy; así se conserva el número de consultas que mide la prueba de rendimiento.
- **Pruebas.** No se tocan: el doble importa la ruta y no el módulo interno.

## Verification

**Commands:**
- `git diff -U0 -- apps/api/src/telemetry/journey.ts apps/api/src/telemetry/journey/` — expected: las siete consultas movidas con texto y parámetros idénticos.
- Conteo de líneas por función en `apps/api/src/telemetry/journey.ts` y `journey/*.ts` — expected: ninguna función > 100 líneas.
- `pnpm -r typecheck` — expected: sin errores.
- `pnpm build` — expected: completo.
- `docker run -d --rm --name gktest-pg -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine` y `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` — expected: ≥ 297 pruebas en verde; reportar la hora y excluir el rojo conocido por reloj de `dispatch-trips`.
- La prueba `E05-REQ-41` de treinta días dentro de esa suite — expected: verde y el mensaje `jornada de 30 días en … ms` por debajo de 1 000 ms.
