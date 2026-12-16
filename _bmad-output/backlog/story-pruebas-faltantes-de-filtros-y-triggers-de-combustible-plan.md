---
title: 'Agregar las pruebas faltantes de filtros y triggers de combustible'
type: chore
ticket: story-pruebas-faltantes-de-filtros-y-triggers-de-combustible
created: '2026-12-16'
status: built
baseline_revision: a01baea768a5d6c040418e514df9ebd94007dc7f
route: full
route_source: auto
risk: low
review: quick
review_source: pinned
lenses_ran:
  - quick
review_loop_iteration: 0
context:
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md
  - apps/api/test/integration/e04-combustible.test.ts
  - apps/api/test/integration/e04-fuel-segments.test.ts
  - apps/api/test/integration/e04-fuel-reconcile.test.ts
  - infra/migrations/202612150005_fuel_reconciliation.sql
  - infra/migrations/202612160001_fuel_reconciliation_verdict_attempts.sql
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05

**Problem:** La revisión de 4.1 y la retrospectiva de E04 dejaron sin cobertura completa los filtros combinados de los listados de cargas y tramos, el trigger `trip_verdicts_fuel_enqueue` y el encolado `enqueueFuelRecalcForPoint`; las suites actuales solo cubren algunos casos aislados.

**Approach:** Agregar pruebas de integración PostgreSQL en las suites E04 existentes que ejerciten los filtros combinados, fechas locales, paginación y cursores, el trigger de veredicto y el helper de punto atrasado, sin modificar código de producción ni el esquema.

## Boundaries & Constraints

**Always:** `INV-15`, `AD-48`, `AD-50`: la cola `fuel_segment_recalc_requests` es la única fuente de encolado; solo tramos cerrados no congelados se encolan; la prueba debe fallar si esos comportamientos se rompen.

**Never:** Cambiar código de producción, migraciones, contratos, comportamiento o datos; tocar la regla de veredicto o la ventana de reconciliación de E05; arreglar aquí un defecto real descubierto (solo reportarlo).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01 | LOADS_FILTERS | Listado de cargas con `unitId`, `isFull`, `from`/`to` locales, `limit`, cursor válido/inválido y rango invertido | Devuelve solo combinaciones coincidentes, `counts.total` correcto, paginación con `nextCursor`; rechaza cursor inválido/mismatch y rango invertido con `400 VALIDATION_ERROR` y `fields.cursor` o `fields.from/to`, sin mutar filas | 400 `VALIDATION_ERROR` |
| REQ-02 | SEGMENTS_FILTERS | Listado de tramos con `unitId`, `status`, `completeness`, `from`/`to` locales, `limit`, cursor válido/inválido y rango invertido | Devuelve solo combinaciones coincidentes y paginación correcta; rechaza cursor inválido/mismatch y rango invertido con `400 VALIDATION_ERROR`, sin mutar filas | 400 `VALIDATION_ERROR` |
| REQ-03 | VERDICT_TRIGGER | Insert/update de veredicto en viaje con pieza en tramos abiertos, cerrados, congelados, sin pieza y en varios tramos; solicitud previa en cola | Una fila `veredicto` por tramo cerrado no congelado con pieza; coalesce `attempts = 0`, `last_error = null`, `next_attempt_at = requested_at`; la fila de `trip_verdicts` queda intacta | Trigger no lanza error |
| REQ-04 | LATE_POINT_ENQUEUE | `enqueueFuelRecalcForPoint` con punto dentro/fuera de intervalo de tramo y viaje, tramo abierto, congelado, otra unidad, viaje cancelado/ausente y solicitud previa | Encola solo el tramo cerrado no congelado afectado con `punto_atrasado`, `attempts = 0`, `last_error = null`; coalesce la solicitud existente; devuelve el número de filas afectadas | No encola abiertos/congelados/no afectados |
| REQ-05 | DIFF_SCOPE | Diff frente a `a01baea768a5d6c040418e514df9ebd94007dc7f` | Solo cambian pruebas, helpers de prueba y el plan; sin archivos de producción ni migraciones | Revisión de diff |

</frozen-after-approval>

## Code Map

- `apps/api/test/integration/e04-combustible.test.ts` — suite de cargas con `app.inject`, pool, usuarios y helpers `createLoad`; agregar ahí REQ-01.
- `apps/api/test/integration/e04-fuel-segments.test.ts` — suite de tramos con helpers `makeUnit`, `insertTrip`, `insertVerdict`, `createLoad`; agregar ahí REQ-02.
- `apps/api/test/integration/e04-fuel-reconcile.test.ts` — suite de reconciliación con helpers de tramos pasados y prueba existente del trigger; agregar ahí REQ-03 y REQ-04.
- `apps/api/src/fuel/loads.ts:444-563` — `listFuelLoads`: filtros `unit_id`, `is_full`, `occurred_at` por rango local, cursor y `counts.total`.
- `apps/api/src/fuel/segments.ts:219-329` — `listFuelSegments`: filtros por `unit_id`, `status`, `completeness`, `opened_at` local, cursor.
- `apps/api/src/fuel/shared.ts:34-42` — `assertValidFuelDateRange` devuelve `400 VALIDATION_ERROR` con `fields.from/to`.
- `packages/core/src/schemas.ts:2361-2383,2591-2600` — validación de query (`isFull` booleano, `limit` 1..200, fechas `YYYY-MM-DD`, UUID de cursor).
- `packages/fuel/src/reconciliation.ts:14-47` — `enqueueFuelRecalcForPoint`, exportado por `@geokontrol/fuel`; importarlo en la suite de API.
- `infra/migrations/202612150005_fuel_reconciliation.sql` y `202612160001_fuel_reconciliation_verdict_attempts.sql` — tabla de cola y definición vigente del trigger (incluye `attempts = 0` al coalescer).
- `infra/migrations/202612150004_fuel_segments.sql` — restricciones de cierres, congelamiento y piezas para construir fixtures SQL válidos.

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/test/integration/e04-combustible.test.ts` — agregar prueba de listado de cargas con filtros combinados, `isFull`, fechas locales (borde UTC/local de `America/Mexico_City`), límite, cursor válido/mismatch/inexistente/malformado y rango invertido; usar unidad única y fixtures SQL deterministas — REQ-01.
- [x] `apps/api/test/integration/e04-fuel-segments.test.ts` — agregar prueba de listado de tramos con filtros combinados, `status`, `completeness`, fechas locales, límite, cursor válido/mismatch/inexistente/malformado y rango invertido — REQ-02.
- [x] `apps/api/test/integration/e04-fuel-reconcile.test.ts` — agregar prueba matricial del trigger `trip_verdicts_fuel_enqueue` (abiertos/cerrados/congelados/sin pieza/varios tramos/coalescencia y `trip_verdicts` intacto) y de `enqueueFuelRecalcForPoint` (afectados, abiertos, congelados, fuera de intervalo, cancelados, sin viaje, coalescencia) — REQ-03, REQ-04.
- [x] Verificar que el diff solo toque pruebas y el plan — REQ-05.

**Acceptance Criteria:**
- REQ-01: WHEN se consulta `GET /api/v1/fuel/loads` con filtros combinados o parámetros inválidos, the system shall devolver solo las cargas coincidentes con paginación/cursor coherente o `400 VALIDATION_ERROR` sin modificar datos.
- REQ-02: WHEN se consulta `GET /api/v1/fuel/segments` con filtros combinados o parámetros inválidos, the system shall devolver solo los tramos coincidentes con paginación/cursor coherente o `400 VALIDATION_ERROR` sin modificar datos.
- REQ-03: WHEN se inserta o cambia el veredicto de un viaje, the system shall encolar una solicitud `veredicto` solo en tramos cerrados no congelados con pieza de ese viaje, coalescida por tramo y sin alterar `trip_verdicts`.
- REQ-04: WHEN se llama `enqueueFuelRecalcForPoint` para un punto atrasado, the system shall encolar con `punto_atrasado` solo los tramos cerrados no congelados afectados de la unidad, excluyendo abiertos, congelados y no afectados.
- REQ-05: WHEN se revisa el diff, the system shall mostrar cambios limitados a pruebas, helpers de prueba y el plan.

## Implementation Notes

- Solo se modificaron los tres archivos de integración E04 y este plan; ningún archivo de producción, migración o contrato cambió.
- Los listados usan fixtures SQL con fechas fijas de diciembre de 2026 (incluidos empates de orden y bordes locales); el trigger y `enqueueFuelRecalcForPoint` usan instantes relativos al reloj con una tolerancia de 1 s frente a `now()` de PostgreSQL, sin depender de OSRM; ambos se verifican contra `fuel_segment_recalc_requests` y `trip_verdicts` reales.
- No se descubrió ningún defecto de producción: todas las pruebas pasan contra el comportamiento vigente.
- Verificación inicial: typecheck limpio; build 13:26:07–13:27:29; suite de API con PostgreSQL 18 desechable en 55432 en verde 352/352 (13:28:02–13:32:58). Corrida previa completa 352/352 (13:08:48–13:16:08) y subconjunto E04 32/32 (13:07:01–13:08:01).
- Parches de `bmad-review`: typecheck limpio; subconjunto E04 32/32 (13:50:42–13:51:17); build 13:51:26–13:52:47; suite de API completa 352/352 (13:53:22–13:58:07).

## Plan Change Log

## Review Triage Log

- **Revisión quick (lente quick), 2026-12-16 — verdictos:** high 0, medium 0, low 4, false 0, maybe-false 0.
- **F1 · `e04-fuel-reconcile.test.ts` — faltaba el escenario «sin viaje» de REQ-04:** verdicto `low`, ruta `patch`; se agregó `noTripUnit`/`noTripSeg` con tramo cerrado no congelado afectado y sin viaje, y se asserta 0 encolados.
- **F2 · `e04-fuel-reconcile.test.ts` — la integridad de `trip_verdicts` tras INSERT no se verificaba:** verdicto `low`, ruta `patch`; se assertan los campos de la fila insertada (`verdict`, `coverage_ratio`, `threshold`, `rule_version`, `evidence`, `frozen_at`, `excluded_by`, `exclusion_reason`) y `evaluated_at` dentro de la ventana de la señal.
- **F3 · Plan — nota de zona horaria incorrecta en Design Notes:** verdicto `low`, ruta `patch`; se corrigió la nota (`2026-12-19T05:59:59Z` es 2026-12-18 local); las pruebas y aserciones ya eran correctas.
- **F4 · `e04-combustible.test.ts` y `e04-fuel-segments.test.ts` — «sin mutar filas» solo comparaba el conteo global:** verdicto `low`, ruta `patch`; se reemplazó por una instantánea de columnas relevantes de las filas de las unidades de la prueba antes y después de las peticiones inválidas, con igualdad estricta.
- **Revisión `bmad-review` (lentes adversarial, edge-case-hunter y verification-gap), 2026-12-16 — parches críticos aplicados:** se cubrieron totales con `isFull`, empates de orden por `id` en ambos listados, cursores válidos en bordes locales, fechas/UUID inválidos, `sin_calcular`, pieza de otro viaje en el trigger, upsert del trigger con cola vacía y con ambas filas obsoletas, viaje activo, viaje que cruza la apertura, bordes de intervalo, viaje futuro, viaje ausente, múltiples tramos/viajes (`DISTINCT`) y instantáneas completas (`to_jsonb`) con tablas hijas; la lente verification-gap no reportó hallazgos.

## Design Notes

Los fixtures de filtros se insertan por SQL con fechas fijas (p. ej. 2026-12-20) y unidades propias por prueba para aislar la base compartida y evitar depender del reloj o de OSRM. En `America/Mexico_City` (UTC-6) la medianoche local es `06:00:00Z`: `2026-12-19T05:59:59Z` pertenece al 2026-12-18 local y `2026-12-20T05:59:59Z` al 2026-12-19 local; `2026-12-20T06:00:00Z` abre el 2026-12-20 local. Para el trigger y el helper se usan viajes/tramos insertados con SQL y se consultan las filas de `fuel_segment_recalc_requests` y `trip_verdicts` directamente.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: SUCCESS en todos los proyectos.
- `pnpm build` -- expected: SUCCESS.
- `$env:TEST_DATABASE_URL='postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable'; pnpm --filter @geokontrol/api test` -- expected: suite completa de API en verde contra PostgreSQL 18 desechable en el puerto 55432.
- `git diff --name-only a01baea768a5d6c040418e514df9ebd94007dc7f` -- expected: solo pruebas, helpers de prueba y archivos de plan.
