---
title: 'Partir la reconciliación de combustible por responsabilidad'
type: refactor
ticket: 'story-partir-reconciliacion-de-combustible-por-responsabilidad'
created: '2026-12-16'
status: built
baseline_revision: '1b1db4247e969231cc1d7b4ef6f32ea400f1a75f'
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
  - 'apps/api/src/fuel/reconciliation.ts'
  - 'apps/api/src/fuel/segments.ts'
  - 'apps/api/src/fuel/routes.ts'
  - 'apps/api/test/integration/e04-fuel-reconcile.test.ts'
  - 'apps/api/test/integration/e04-fuel-segments.test.ts'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05; INV-9, INV-15; AD-46, AD-48, AD-49, AD-50

**Problem:** `apps/api/src/fuel/reconciliation.ts` concentra en 851 líneas lectura de telemetría y estimación con OSRM, escritura corta con piezas/reparto/comparación, reintentos, elegibilidad y congelamiento, y el lote HTTP de reconciliación; cambiar o probar una fase obliga a tocar un archivo que mezcla las cuatro.

**Approach:** Mover cada fase a módulos hermanos bajo `apps/api/src/fuel/` (`reconciliation-read.ts`, `reconciliation-write.ts`, `reconciliation-freeze.ts`, `reconciliation-batch.ts`) conservando literalmente cuerpos, SQL, parámetros, transacciones, bloqueos y textos, y dejar `reconciliation.ts` como compositor delgado de reexportaciones para que `routes.ts`, `load-write.ts` y el resto de consumidores no cambien.

## Boundaries & Constraints

**Always:** `INV-9` (completo/incompleto, motivos y comparación versionada con referencia conservada), `INV-15` (sin columna de empresa); `AD-46` (huecos OSRM marcados), `AD-48` (veredicto leído como puerta y congelamiento derivado), `AD-49`/`AD-50` (OSRM solo en `apps/api` fuera de la transacción de escritura y fuera del worker, cola en base con reintentos 15/30/60 y backfill); conservar token, validación de `segmentIds` e `includeFreeze`, forma de respuesta, conteos `recalculated/retried/frozen/failed`, selección de viajes, caché, congelamiento, comparación y orden de consultas.

**Never:** cambiar `routes.ts`, `segments.ts`, `load-write.ts`, el worker, `contract.yaml`, la web, esquemas, migraciones, cola, caché ni dependencias; reescribir aserciones de `e04-fuel-reconcile.test.ts`, `e04-fuel-segments.test.ts` u otras suites; endurecer timeout/solapamiento, invalidar caché ni limitar reintentos (tickets aparte); fijar techos de líneas.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01 | Inventario de `apps/api/src/fuel/` | Módulos de reconciliación | Lectura/OSRM, escritura/comparación, congelamiento y lote HTTP en módulos distintos con imports acíclicos; `reconciliation.ts` solo reexporta | Sin error |
| REQ-02, REQ-03 | Reconciliación por API y worker | Lote `{}`, `segmentIds`, `includeFreeze=false`, huecos disponibles/fuera de cobertura/no disponibles, backfill y congelamiento | Mismos resultados, conteos, reintentos 15/30/60, borrado de cola con snapshot, piezas, reparto y versiones de comparación que antes | Mismos códigos y textos; fallo por tramo cuenta en `failed` |
| REQ-04 | Revisión de código y worker | Flujo de `recalculateSegment` y `reconcileFuel` | La lectura y estimación con OSRM ocurre sin transacción; `withTransaction` solo envuelve la escritura corta y el congelamiento; el worker solo usa HTTP con token | Sin error |
| REQ-05 | Suites API E04 y completa | `TEST_DATABASE_URL` de PostgreSQL desechable en 55432 | `e04-fuel-reconcile.test.ts`, `e04-fuel-segments.test.ts` y la suite completa de API pasan sin aserciones reescritas | Solo fallos preexistentes ajenos a E04, reportando hora |

</frozen-after-approval>

## Code Map

- `apps/api/src/fuel/reconciliation.ts:1-851` — archivo base: tipos de fila y piezas, `createRouteAdapter`, lectura/estimación (252-396), escritura corta con piezas/reparto/comparación y reintentos (401-586), lote y backfill (595-666), elegibilidad y congelamiento (668-818) y `reconcileFuel` (820-851).
- `apps/api/src/fuel/routes.ts:47,303-318` — importa `reconcileFuel` y `type FuelOsrmClient` desde `./reconciliation.js`; no se toca.
- `apps/api/src/fuel/load-write.ts:16` — importa `recalculateSegments` y `type FuelOsrmClient` desde `./reconciliation.js`; no se toca.
- `apps/api/src/fuel/shared.ts` — `parseJsonArray`, reutilizado por el módulo de congelamiento.
- `apps/api/src/fuel/loads.ts` — precedente de fachada de reexportaciones del ticket hermano.
- `apps/worker/src/jobs/fuel-reconcile.ts` — trabajo HTTP bajo advisory lock; no se toca.
- `apps/api/test/integration/e04-fuel-reconcile.test.ts`, `e04-fuel-segments.test.ts` — cobertura de huecos, caché, reintentos, backfill, congelamiento, comparación y costura interna; no se editan.
- `packages/fuel` y `packages/core` — contratos y helpers (`computePieceDistance`, `detectTripGaps`, `distributeAttribution`, `computeSegmentComparison`, `loadCents`, `formatFuelDecimalCents`, DTO de reconciliación); se consumen sin cambios.

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/src/fuel/reconciliation-read.ts` — crear módulo con tipos de fila/pieza, `FuelOsrmClient`, `FuelRouteBreaker`, `loadSegmentRowForRecalc`, `createRouteAdapter`, `loadCachedGaps` y `readSegmentPieces` (lectura de viajes/puntos/caché y estimación OSRM sin transacción) — REQ-01, REQ-03, REQ-04.
- [x] `apps/api/src/fuel/reconciliation-write.ts` — crear módulo con `insertComparisonVersion`, `writeSegmentReconciliation` (transacción corta, piezas/reparto, actualización del tramo, comparación, caché y cola/reintentos) — REQ-01, REQ-02, REQ-03, REQ-04.
- [x] `apps/api/src/fuel/reconciliation-freeze.ts` — crear módulo con `segmentFreezeEligible` y `freezeEligibleSegments` — REQ-01, REQ-03.
- [x] `apps/api/src/fuel/reconciliation-batch.ts` — crear módulo con `selectReconcileBatch`, `recalculateSegment`, `recalculateSegments`, `RecalculateSegmentsResult` y `reconcileFuel` — REQ-01, REQ-02, REQ-03, REQ-04.
- [x] `apps/api/src/fuel/reconciliation.ts` — dejar solo reexportaciones de la misma superficie pública (4 funciones y 3 tipos) — REQ-01, REQ-02.
- [x] Verificar `pnpm -r typecheck`, `pnpm build`, suites E04 de reconciliación/segmentos, worker y suite completa de API con PostgreSQL desechable en 55432; reportar hora y diferidos — REQ-04, REQ-05.

**Acceptance Criteria:**
- REQ-01: WHEN se inspecciona `apps/api/src/fuel/`, the system shall presentar lectura/OSRM, escritura/comparación, congelamiento y lote HTTP en módulos hermanos distintos con imports acíclicos.
- REQ-02: WHEN se lee la costura interna, the system shall conservar token, validación de `segmentIds` e `includeFreeze`, forma de respuesta y conteos sin cambios.
- REQ-03: WHEN se ejercitan huecos, caché, reintentos, backfill, congelamiento y comparación, the system shall producir los mismos resultados que antes del refactor.
- REQ-04: WHEN se revisa el flujo de recálculo, the system shall mantener OSRM fuera de la transacción de escritura y fuera del worker.
- REQ-05: WHEN corren las suites de reconciliación y congelamiento y la suite completa de API con `TEST_DATABASE_URL`, the system shall pasar sin reescribir aserciones ni agregar dependencias.

## Implementation Notes

Implementado directamente tras la investigación (el subagente no estaba disponible por autenticación del entorno); el dueño del encargo pre-autorizó construir, verificar y confirmar en `main`.

- Módulos creados: `reconciliation-read.ts` (320 líneas), `reconciliation-write.ts` (286), `reconciliation-freeze.ts` (162) y `reconciliation-batch.ts` (179); `reconciliation.ts` quedó con 8 líneas de reexportaciones y `routes.ts`/`load-write.ts` sin cambios. Los cuerpos, SQL, transacciones, bloqueos y textos se movieron sin cambios funcionales; `withTransaction` solo queda en escritura y congelamiento, y OSRM solo en lectura.
- Verificación (2026-12-16, hora local): `pnpm -r typecheck` limpio 15:03:20–15:04:20; `pnpm build` limpio 15:04:23–15:05:46; suite E04 de reconciliación y segmentos 21/21 en 2 archivos 15:05:57–15:06:27 contra PostgreSQL 18 desechable `gktest-pg` en 55432; suite completa de API 352/352 en 25 archivos 15:06:31–15:11:52; worker 67/67 en 6 archivos 15:11:57–15:12:31. Sin fallos y sin diferidos nuevos; contenedor desechable retirado.
- Revisión quick por inspección: superficie pública idéntica (4 funciones y 3 tipos), mismo conjunto de SQL, grafo de imports acíclico y OSRM fuera de la transacción y del worker; sin hallazgos de código.

## Plan Change Log

## Review Triage Log

- Review quick, 2026-12-16: sin hallazgos (inspección del diff; la lente como subagente no pudo lanzarse por autenticación no disponible del entorno). Se comprobó que `reconciliation.ts` reexporta 4 funciones y 3 tipos como antes, el conjunto de consultas SQL es idéntico, los imports son acíclicos y `withTransaction`/OSRM quedaron en escritura/lectura respectivamente.
- Revisión `bmad-review`, 2026-12-16: la lente adversarial reportó mejoras estructurales y de navegación (nombres de tipos, comentarios duplicados, acoplamiento entre módulos) sin defectos funcionales; edge-case-hunter encontró una afirmación falsa en este plan (conteo de líneas de los módulos) que se corrigió en Implementation Notes; verification-gap no encontró huecos por ser un refactor sin cambio de comportamiento. Sin parches de código críticos.

## Design Notes

Dependencias internas (A → B significa que A importa de B; grafo acíclico):
- `reconciliation-read.ts` → `@geokontrol/core`, `@geokontrol/fuel`, `@geokontrol/telemetry`, `routing/osrm-client.ts`, `db.ts` (solo tipo `DbClient`).
- `reconciliation-write.ts` → `reconciliation-read.ts`, `@geokontrol/core`, `@geokontrol/fuel`, `db.ts`.
- `reconciliation-freeze.ts` → `reconciliation-read.ts`, `reconciliation-write.ts`, `shared.ts`, `@geokontrol/core`, `@geokontrol/telemetry`, `db.ts`.
- `reconciliation-batch.ts` → `reconciliation-read.ts`, `reconciliation-write.ts`, `reconciliation-freeze.ts`, `@geokontrol/core`.
- `reconciliation.ts` → reexporta `reconciliation-read.ts`, `reconciliation-write.ts`, `reconciliation-freeze.ts` y `reconciliation-batch.ts`.

La transacción de escritura (`withTransaction`) vive solo en `reconciliation-write.ts` para el recálculo y en `reconciliation-freeze.ts` para el congelamiento; `reconciliation-read.ts` recibe `pool` sin transacción y es el único módulo que construye el adaptador y llama a `computePieceDistance`/OSRM. Los cuerpos, SQL, parámetros, orden de consultas y textos se mueven sin cambios funcionales.

## Verification

**Commands:**
- `pnpm -r typecheck` — expected: limpio en todo el monorepo. Registrado 2026-12-16 15:03:20–15:04:20.
- `pnpm build` — expected: compilación completa sin errores. Registrado 2026-12-16 15:04:23–15:05:46.
- `docker run -d --rm --name gktest-pg -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine`
- `$env:TEST_DATABASE_URL='postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable'; pnpm --filter @geokontrol/api exec vitest run test/integration/e04-fuel-reconcile.test.ts test/integration/e04-fuel-segments.test.ts` — expected: suites de reconciliación y segmentos en verde sin cambios. Registrado 21/21 en 2 archivos, 2026-12-16 15:05:57–15:06:27.
- `$env:TEST_DATABASE_URL='postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable'; pnpm --filter @geokontrol/api test` — expected: suite completa de API en verde contra PostgreSQL desechable en 55432; reportar hora y fallos. Registrado 352/352 en 25 archivos, 2026-12-16 15:06:31–15:11:52, sin fallos.
- `pnpm --filter @geokontrol/worker test` — expected: pruebas del worker en verde (solo HTTP con token). Registrado 67/67 en 6 archivos, 2026-12-16 15:11:57–15:12:31.
