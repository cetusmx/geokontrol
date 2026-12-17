---
title: 'Endurecer la vista global y el detalle de tramo de combustible'
type: feature
ticket: 'story-endurecer-vista-global-y-detalle-de-tramo-de-combustible'
created: '2026-12-16'
status: built
baseline_revision: 'be6b52c1d12d87955d9ace8b64dc8a3a1e075091'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml'
  - '_bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md'
  - 'docs/decisions/adr-overview-combustible-ventana-acotada-y-lectura-consistente.md'
  - 'apps/api/src/fuel/overview.ts'
  - 'apps/api/src/fuel/segments.ts'
  - 'apps/api/src/fuel/reconciliation-read.ts'
  - 'apps/web/src/pages/combustible/VistaGlobalPanel.tsx'
  - 'apps/api/test/integration/e04-fuel-overview.test.ts'
  - 'apps/api/test/integration/e04-fuel-segments.test.ts'
  - 'apps/web/test/combustible-global.test.tsx'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06, REQ-07, REQ-08, REQ-09, REQ-10; INV-9, INV-15; AD-53, AD-58

**Problem:** `GET /api/v1/fuel/overview` sin filtros carga todo el histórico en lecturas independientes y puede dar totales incoherentes; `GET /api/v1/fuel/segments/:id` arma su detalle en consultas separadas; el recálculo consulta telemetría una vez por viaje.

**Approach:** Aplicar `AD-58`: ventana por defecto de 30 días locales y máximo de 366 días inclusivos en `overview`, ambas lecturas en transacciones `REPEATABLE READ READ ONLY` propias, telemetría de viajes candidatos agrupada en una consulta común y `Limpiar filtros` de Vista global volviendo a los últimos 30 días.

## Boundaries & Constraints

**Always:** `INV-9` (incompletos fuera del promedio de flota y listados aparte), `INV-15`, `AD-53` (promedio de flota ponderado por km como contexto, nunca vara) y `AD-58` (ventana acotada, instantánea consistente, telemetría agrupada). La ventana por defecto y el tope se calculan en `America/Mexico_City`; los DTOs `FleetFuelSummary`, `FleetContext` y `FuelSegmentDetail` no cambian.

**Never:** Cambiar la fórmula del promedio ponderado, el consumo acumulado solo de completos, la exclusión de incompletos ni la clasificación de tramos; cambiar el contrato de los endpoints más allá del rango inválido y el rango efectivo; tocar E06, `fuel-reconcile`/caché (AD-56/AD-57) o la paginación de `overview`.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01 | HAPPY_PATH | `overview` sin `from`/`to` | Usa `from = hoy - 29` y `to = hoy` en `America/Mexico_City`; `filters` devuelve ese rango efectivo | 200 |
| REQ-02 | BOUNDARY | `from`/`to` con ventana inclusiva de 366 días | Se acepta y devuelve el rango efectivo en `filters` | 200 |
| REQ-03 | ERROR_CASE | Falta un extremo, `from > to` o ventana de 367 días | Responde `400 VALIDATION_ERROR` con `fields.from` y `fields.to` | 400 |
| REQ-04 | CONTRACT | Respuesta de `overview` | `FleetFuelSummary`, `FleetContext` y `filters` sin campos nuevos; `filters.from`/`to` con rango efectivo | 200 |
| REQ-05 | CONCURRENCY | Vista global con escritura concurrente tras la primera lectura | Unidades, tramos y comparaciones salen de una instantánea `REPEATABLE READ READ ONLY` coherente | 200 |
| REQ-06 | CONCURRENCY | Detalle de tramo con escritura concurrente | Cabecera, cargas, viajes y comparación salen de su propia instantánea `REPEATABLE READ READ ONLY` | 200 / 404 |
| REQ-07 | HAPPY_PATH | Recálculo de tramo con varios viajes candidatos | Una sola consulta agrupada lee la telemetría de todos los viajes | 200 |
| REQ-08 | BOUNDARY | Viajes cerrados y abiertos, cortes y cola posterior | Conserva ventanas de 90 s, primeros 20 puntos posteriores, distancias y cortes | 200 |
| REQ-09 | HAPPY_PATH | Vista global con filtros y clic en `Limpiar filtros` | Vuelve a `Desde = hoy - 29`/`Hasta = hoy` locales y consulta ese rango, no todo el histórico | 200 |
| REQ-10 | VERIFICATION | Pruebas de integración, API, componente web y unitarias | Cubren default, rechazo, consistencia concurrente, telemetría agrupada y Limpiar filtros | SUCCESS |

</frozen-after-approval>

## Code Map

- `packages/core/src/fuel.ts` — constantes de contrato `FUEL_OVERVIEW_DEFAULT_DAYS` (30) y `FUEL_OVERVIEW_MAX_DAYS` (366), junto a las demás constantes de combustible.
- `apps/api/src/fuel/shared.ts` — `resolveFuelOverviewDateRange` para default local, obligatoriedad de ambos extremos, `from <= to` y tope inclusivo; `assertValidFuelDateRange` sigue para listados.
- `apps/api/src/db.ts` — `withTransaction` existente; añadir `withRepeatableReadReadOnly` con `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY` sobre una sola conexión.
- `apps/api/src/fuel/overview.ts` — `loadFuelOverview` resuelve rango antes de abrir la transacción, filtra `closed_at` con el rango efectivo, devuelve `filters.from/to` efectivos y ejecuta las tres consultas en la transacción read-only; conservar cálculo con `computeFleetContext`/`computeAccumulatedConsumption`.
- `apps/api/src/fuel/segments.ts` — `loadFuelSegmentDetail` recibe `Pool`, abre su propia transacción read-only y lee cabecera, cargas, viajes y comparación con el mismo cliente; no cambiar mapeos.
- `apps/api/src/fuel/reconciliation-read.ts` — `readSegmentPieces` sustituye consultas de telemetría por viaje por una consulta con `unnest` de ventanas y `UNION ALL`/`LATERAL` (cola de 20 puntos con `LIMIT 20` para abiertos), agrupa filas por `trip_id` y conserva lógica pura y cortes.
- `apps/web/src/pages/combustible/VistaGlobalPanel.tsx` — `clearFilters` recalcula `defaultRange()` local, restaura `Desde`/`Hasta` y llama `loadOverview` con ese rango y sin `unitId`; `defaultRange` ya usa `getTodayInTimezone(APP_TIMEZONE)` y `-29`.
- Pruebas: `apps/api/test/fuel-reconciliation-read.test.ts` nuevo (consulta única y parámetros de ventana/cola), `apps/api/test/integration/e04-fuel-overview.test.ts` (default, 366/367, extremos faltantes, concurrencia overview y detalle), `apps/api/test/integration/e04-fuel-reconcile.test.ts` (varios viajes y Spy de consulta), `apps/web/test/combustible-global.test.tsx` (Limpiar filtros a 30 días). No reescribir pruebas ajenas a este cambio.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/fuel.ts` — exportar constantes de ventana 30/366 desde `@geokontrol/core`.
- [x] `apps/api/src/db.ts` y `apps/api/src/fuel/shared.ts` — añadir transacción read-only repetible y resolución/validación de rango de overview.
- [x] `apps/api/src/fuel/overview.ts` y `apps/api/src/fuel/segments.ts` — aplicar rango efectivo y transacciones propias sin tocar DTOs ni fórmulas.
- [x] `apps/api/src/fuel/reconciliation-read.ts` — agrupar telemetría de viajes candidatos en una consulta conservando ventanas de 90 s, primeros 20 posteriores y cortes.
- [x] `apps/web/src/pages/combustible/VistaGlobalPanel.tsx` — `Limpiar filtros` vuelve al rango local de últimos 30 días.
- [x] Pruebas API/web — cubrir REQ-01..REQ-10 y actualizar la prueba web de Limpiar filtros.
- [x] Verificación — ejecutar typecheck, build, suites E04, web y API completa contra PostgreSQL 18 desechable en 55432; commit en `main` y árbol limpio.

**Acceptance Criteria:**
- REQ-01: WHEN `overview` se invoca sin `from`/`to`, the system shall usar los últimos 30 días calendario locales y devolverlos en `filters`.
- REQ-02: WHEN se envían `from`/`to` con `from <= to` y hasta 366 días inclusivos, the system shall aceptar la ventana y devolverla en `filters`.
- REQ-03: IF falta un extremo, `from > to` o se superan 366 días, THEN the system shall responder `400 VALIDATION_ERROR` con `fields.from`/`fields.to`.
- REQ-04: WHEN `overview` responde, the system shall mantener sin cambios los DTOs y exponer solo el rango efectivo en `filters`.
- REQ-05: WHEN `overview` lee unidades, tramos y comparaciones, the system shall hacerlo en una transacción `REPEATABLE READ READ ONLY` de una sola conexión.
- REQ-06: WHEN `segments/:id` carga cabecera, cargas, viajes y comparación, the system shall usar una transacción `REPEATABLE READ READ ONLY` propia.
- REQ-07: WHEN el recálculo lee telemetría de los viajes candidatos, the system shall hacerlo en una consulta agrupada común.
- REQ-08: WHEN la telemetría se agrupa, the system shall conservar ventanas de 90 s, primeros 20 puntos posteriores y las distancias/cortes calculados.
- REQ-09: WHEN en Vista global se pulsa `Limpiar filtros`, the system shall restaurar el rango local de últimos 30 días y consultarlo.
- REQ-10: WHEN se ejecutan las pruebas, they shall cubrir default, rechazo de rango, consistencia concurrente, telemetría agrupada y `Limpiar filtros`.

## Implementation Notes

- Se añadieron `FUEL_OVERVIEW_DEFAULT_DAYS`/`FUEL_OVERVIEW_MAX_DAYS` en `@geokontrol/core`, `withRepeatableReadReadOnly` en `apps/api/src/db.ts` y `resolveFuelOverviewDateRange` en `apps/api/src/fuel/shared.ts`.
- `overview` y `segments/:id` usan transacciones propias `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY`; los DTOs y la aritmética de `@geokontrol/fuel` no cambiaron.
- El recálculo lee la telemetría de todos los viajes candidatos en una sentencia con `unnest` de ventanas y `LATERAL ... LIMIT 20` para la cola de viajes abiertos.
- Las pruebas de integración de `overview` usan fechas relativas a la fecha local actual para no depender del calendario.

## Plan Change Log

## Review Triage Log

- Revisión rápida: fechas fijas en pruebas de integración de `overview` — verificado, se cambiaron a fechas relativas a `hoy` (patch).
- Revisión rápida: `EXPERIENCE.md` y mockup siguen mencionando histórico completo en `Limpiar filtros` — ya registrado como diferido de UX/Sofía en `deferred-work.md` (defer).
- Revisión rápida: cobertura de REQ-08 en la prueba unitaria es de forma de consulta y la integración de varios viajes verifica totales/cortes; la ventana de 90 s y cola de 20 se conservan por SQL y la suite E04 de reconciliación queda verde (low, aceptado).
- Revisión `bmad-review` (adversarial, edge-case, verification-gap): `applyFilters` permitía fechas vacías o incompletas y no sincronizaba el rango efectivo — corregido en `VistaGlobalPanel.tsx` (patch).
- Revisión `bmad-review`: `resolveFuelOverviewDateRange` no defendía fechas inválidas ante llamadas directas — añadida validación con `isValidCalendarDate` y pruebas unitarias (patch).
- Revisión `bmad-review`: conexión devuelta al pool pese a fallo de rollback — `releaseError` en `withRepeatableReadReadOnly` (patch).
- Revisión `bmad-review`: pruebas de snapshot no mutaban comparaciones, referencia ni `fuel_segment_trips`; acotación 366 derivada de la constante; prueba de reconciliación con geometrías idénticas y comentario de zona desactualizado — pruebas reforzadas con literales, mutaciones concurrentes y viajes con corte/distancias distintas (patch).
- Revisión `bmad-review`: utilidades de fecha duplicadas, memoria en telemetría agrupada y cálculo CPU dentro de la transacción — sin defecto funcional demostrado; la constante web usa `FUEL_OVERVIEW_DEFAULT_DAYS` y el resto queda como riesgo residual no crítico.
- Revisión `bmad-review`: documentos UX/mockup aún describen histórico completo — diferido ya registrado en `deferred-work.md` para UX/Sofía.

## Design Notes

La ventana efectiva se resuelve antes de abrir la transacción para no mantener una conexión en un rango inválido. `filters.from`/`to` ya son `string | null` en el DTO, así que devolver siempre el rango efectivo no cambia el contrato. La telemetría agrupada usa una sola sentencia con `unnest` de ventanas por viaje: la rama principal filtra `[start - 90 s, windowEnd]` y la cola de viajes abiertos usa `LATERAL ... LIMIT 20`, agrupando por `trip_id` antes de ejecutar la misma lógica pura de distancias. Los viajes completos no consultan huecos ni caché, como antes.

## Verification

**Commands:**
- `pnpm -r typecheck` — expected: SUCCESS
- `pnpm build` — expected: SUCCESS
- `pnpm --filter @geokontrol/api test -- test/integration/e04-fuel-overview.test.ts test/integration/e04-fuel-segments.test.ts test/integration/e04-fuel-reference-overview.test.ts test/integration/e04-fuel-reconcile.test.ts test/integration/e04-combustible.test.ts` (con `TEST_DATABASE_URL` al PostgreSQL desechable 55432) — expected: SUCCESS
- `pnpm --filter @geokontrol/web test` — expected: SUCCESS
- `pnpm --filter @geokontrol/api test` (con `TEST_DATABASE_URL` al PostgreSQL desechable 55432) — expected: SUCCESS
