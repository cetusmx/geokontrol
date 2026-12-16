---
title: 'Partir la carga de combustible por responsabilidad'
type: refactor
ticket: 'story-partir-carga-de-combustible-por-responsabilidad'
created: '2026-12-16'
status: built
baseline_revision: 'e1c658c4f19edfcecec9a274f9c5c597aea347af'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml'
  - 'apps/api/src/fuel/loads.ts'
  - 'apps/api/src/fuel/routes.ts'
  - 'apps/api/test/integration/e04-combustible.test.ts'
  - 'apps/api/test/fuel-core.test.ts'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, INV-15, INV-18, AD-54

**Problem:** `apps/api/src/fuel/loads.ts` concentra 1,170 líneas y mezcla listado con filtros/cursor, captura y corrección con reconstrucción de tramos, detalle con revisiones y gestión de fotos binarias; cada cambio de un área obliga a leer y tocar un archivo que mezcla las cuatro.

**Approach:** Mover cada responsabilidad a módulos hermanos bajo `apps/api/src/fuel/` (`load-shared.ts`, `load-list.ts`, `load-detail.ts`, `load-write.ts`, `load-photo.ts`) conservando literalmente cuerpos, SQL, parámetros, transacciones, bloqueos, validaciones y textos, y dejar `loads.ts` como compositor delgado de reexportaciones para que `routes.ts` no cambie.

## Boundaries & Constraints

**Always:** `INV-15` (aislamiento por despliegue y roles sin cambios), `INV-18` y `AD-54` (decimales exactos en DTO vía `decimal2`/`formatFuelDecimalCents`); conservar rutas, DTOs, códigos de error, transacciones, bloqueos `FOR UPDATE`, validaciones, autor/hora, orden de consultas y textos; `recalculateSegments` sigue fuera de la transacción y los tramos congelados siguen respondiendo `409 FUEL_SEGMENT_FROZEN`.

**Never:** cambiar `contract.yaml`, `routes.ts`, `segments.ts`, `reconciliation.ts`, `photo.ts`, `shared.ts`, la web, esquemas, migraciones, dependencias ni pruebas; agregar funcionalidades o fijar techos de líneas; tocar el ticket hermano de `reconciliation.ts`.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01, REQ-02 | Inventario de módulos | `apps/api/src/fuel/` | Listado, detalle, captura/corrección y fotos binarias en módulos distintos; `loads.ts` solo reexporta y `routes.ts` no cambia | Sin error |
| REQ-03 | Cargas y fotos por API | Listado con filtros/cursor, captura, corrección, reconstrucción, detalle con revisiones y foto | Mismos DTOs, errores, transacciones, bloqueos, validaciones, autor/hora y textos que antes del cambio | `409 FUEL_SEGMENT_FROZEN` y demás códigos idénticos |
| REQ-04, REQ-05 | Suites y diff | E04, `fuel-core.test.ts` y API completa; `git diff` | Pruebas intactas en verde contra PostgreSQL desechable 55432; diff limitado a `apps/api/src/fuel/` y el plan | Solo fallos preexistentes por reloj, reportando hora |

</frozen-after-approval>

## Code Map

- `apps/api/src/fuel/load-shared.ts:16-285` — tipos de fila y helpers compartidos de snapshot/decimal/errores/mapeo (`FuelAuthActor`, `LoadDbRow`, `SegmentRow`, `PhotoMetaRow`, `PhotoRecordRow`, `RevisionRow`, `sha256Of`, `decimal2`, `loadNotFound`, `unitNotFound`, `photoNotFound`, `retroactiveError`, `segmentFrozenError`, `snapshotOf`, `snapshotPhoto`, `parseSnapshot`, `mapSummaryRow`, `loadAssignmentsForUnits`).
- `apps/api/src/fuel/load-photo.ts:24-240` — `loadPhotoMetaByLoad`, `loadPhotoRecord`, `storeFuelPhoto`, `removeFuelPhoto` y `loadFuelPhotoBinary`: fotos binarias, metadatos y revisiones de foto.
- `apps/api/src/fuel/load-detail.ts:14-107` — `loadFuelLoadDetail`: detalle con revisiones, foto meta y tramo.
- `apps/api/src/fuel/load-list.ts:15-144` — `ListFuelLoadsOptions` y `listFuelLoads`: filtros, cursor, total y página.
- `apps/api/src/fuel/load-write.ts:32-462` — `createFuelLoad`, `loadAllUnitLoads`, `loadUnitSegments`, `rebuildUnitSegments`, `correctionAffectsFrozen` y `updateFuelLoad`: captura/corrección con reconstrucción, guarda de congelados y recálculo OSRM fuera de transacción.
- `apps/api/src/fuel/loads.ts:1-13` — compositor de reexportaciones de la misma superficie pública (7 funciones y 2 tipos); sin lógica. Líneas equivalentes en el estado base `e1c658c`: `apps/api/src/fuel/loads.ts:30-1170`.
- `apps/api/src/fuel/routes.ts:27-35` — importa las siete funciones públicas desde `./loads.js`; no se toca.
- `apps/api/src/fuel/photo.ts` — validación de firma/tamaño y errores de foto; se reutiliza sin cambios.
- `apps/api/src/fuel/reconciliation.ts` — `recalculateSegments` y `FuelOsrmClient`; solo los consume el módulo de captura/corrección.
- `apps/api/test/integration/e04-combustible.test.ts`, `apps/api/test/fuel-core.test.ts` — cobertura de cargas, fotos, cursor, roles, errores y congelamiento; no se editan.

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/src/fuel/load-shared.ts` — crear módulo con tipos y helpers compartidos movidos literalmente de `loads.ts` — REQ-01, REQ-02.
- [x] `apps/api/src/fuel/load-photo.ts` — crear módulo con `loadPhotoMetaByLoad`, `loadPhotoRecord`, `storeFuelPhoto`, `removeFuelPhoto` y `loadFuelPhotoBinary` — REQ-01, REQ-03.
- [x] `apps/api/src/fuel/load-detail.ts` — crear módulo con `loadFuelLoadDetail` — REQ-01, REQ-03.
- [x] `apps/api/src/fuel/load-list.ts` — crear módulo con `ListFuelLoadsOptions` y `listFuelLoads` — REQ-01, REQ-03.
- [x] `apps/api/src/fuel/load-write.ts` — crear módulo con `createFuelLoad`, `updateFuelLoad`, `rebuildUnitSegments` y sus helpers privados — REQ-01, REQ-03.
- [x] `apps/api/src/fuel/loads.ts` — dejar solo reexportaciones de los módulos hermanos — REQ-02.
- [x] Verificar `pnpm -r typecheck`, `pnpm build` y suite de API (E04 y completa) con PostgreSQL desechable en 55432; reportar hora y diferidos — REQ-04, REQ-05.

**Acceptance Criteria:**
- REQ-01: WHEN se inspecciona `apps/api/src/fuel/`, the system shall presentar listado, detalle, captura/corrección y fotos binarias en módulos hermanos distintos con imports acíclicos.
- REQ-02: WHEN se lee `loads.ts`, the system shall contener solo reexportaciones delgadas, sin SQL ni lógica de negocio.
- REQ-03: WHEN se ejercitan cargas y fotos por la API, the system shall conservar rutas, DTOs, códigos de error, transacciones, bloqueos, validaciones, autor/hora y textos sin cambios.
- REQ-04: WHEN corren `e04-combustible.test.ts`, `fuel-core.test.ts` y la suite completa de API con `TEST_DATABASE_URL`, the system shall pasar sin reescribir aserciones funcionales.
- REQ-05: WHEN se revisa `git diff --stat`, the system shall mostrar cambios solo en `apps/api/src/fuel/` y el plan, sin dependencias, esquema ni funcionalidades nuevas.

## Implementation Notes

Implementado directamente tras la investigación; el dueño del encargo pre-autorizó construir, verificar y confirmar en `main`.

- Módulos creados: `load-shared.ts`, `load-photo.ts`, `load-detail.ts`, `load-list.ts` y `load-write.ts`; `loads.ts` quedó con 13 líneas de reexportaciones y `routes.ts` sin cambios. Los cuerpos, SQL, transacciones, bloqueos, validaciones y textos se movieron sin cambios funcionales.
- Verificación (2026-12-16, hora local): `pnpm -r typecheck` limpio 14:15:28–14:16:27; `pnpm build` limpio 14:16:32–14:17:56; subconjunto E04 + `fuel-core.test.ts` 41/41 en 6 archivos 14:18:11–14:19:37 contra PostgreSQL 18 desechable `gktest-pg` en 55432; suite completa de API 352/352 en 25 archivos 14:19:46–14:25:09 (incluye `e04-combustible.test.ts` y `fuel-core.test.ts`). Sin fallos y sin diferidos nuevos; contenedor desechable retirado.
- Revisión quick: dos hallazgos solo documentales del plan (evidencia y conteo de imports), corregidos y sin defecto de código; sin diferidos.
- Revisión `bmad-review`: adversarial 12 hallazgos estructurales/documentales y ninguno conductual; edge-case-hunter y verification-gap sin hallazgos. Se parchearon los documentales del plan (Code Map, Design Notes, Verification); el resto se rechazó por estar fuera del alcance del ticket o ser preferencias de estructura sin defecto. Superficie exportada verificada contra `e1c658c` (7 funciones y 2 tipos) y grafo de imports acíclico.

## Plan Change Log

- 2026-12-16 — revisión `bmad-review` (adversarial, edge-case-hunter, verification-gap): se actualizaron Code Map, Design Notes y Verification a los módulos y resultados reales; sin cambios de código.

## Review Triage Log

- Review quick, 2026-12-16:
  - `_bmad-output/backlog/story-partir-carga-de-combustible-por-responsabilidad-plan.md` — faltaban tareas marcadas y evidencia de verificación — verdict: `false`; route: rejected (plan-only, sin defecto ni desviación en el código); evidence: la implementación y las suites pasaron; se marcaron tareas y se registró hora/resultado en Implementation Notes.
  - `_bmad-output/backlog/story-partir-carga-de-combustible-por-responsabilidad-plan.md` (Code Map) — decía seis funciones importadas en `routes.ts:27-35` y son siete — verdict: `false`; route: rejected (plan-only, sin defecto en el código); evidence: `routes.ts` importa siete funciones y `loads.ts` las reexporta todas; se corrigió el conteo en el plan.

## Design Notes

Dependencias internas (A → B significa que A importa de B; grafo acíclico verificado):
- `load-shared.ts` → `shared.ts`, `db.ts`, `@geokontrol/core`, `@geokontrol/fuel`.
- `load-photo.ts` → `load-shared.ts`, `photo.ts`, `shared.ts`, `db.ts`.
- `load-detail.ts` → `load-shared.ts`, `load-photo.ts`, `shared.ts`.
- `load-list.ts` → `load-shared.ts`, `shared.ts`.
- `load-write.ts` → `load-shared.ts`, `load-photo.ts`, `load-detail.ts`, `reconciliation.ts`, `db.ts`.
- `loads.ts` → reexporta `load-shared.ts`, `load-photo.ts`, `load-detail.ts`, `load-list.ts` y `load-write.ts`.

`loads.ts` reexporta la misma superficie pública (7 funciones y 2 tipos) para que `routes.ts` y cualquier consumidor sigan igual. No se consolidan helpers ni se reescribe SQL para no alterar comportamiento.

## Verification

**Commands:**
- `pnpm -r typecheck` — expected: limpio en todo el monorepo. Registrado 2026-12-16 14:15:28–14:16:27.
- `pnpm build` — expected: compilación completa sin errores. Registrado 2026-12-16 14:16:32–14:17:56.
- `docker run -d --rm --name gktest-pg -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine` y `$env:TEST_DATABASE_URL='postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable'; pnpm --filter @geokontrol/api exec vitest run test/fuel-core.test.ts test/integration/e04-combustible.test.ts test/integration/e04-fuel-segments.test.ts test/integration/e04-fuel-reconcile.test.ts test/integration/e04-fuel-reference-overview.test.ts test/integration/e04-fuel-overview.test.ts` — expected: E04 + `fuel-core.test.ts` en verde. Registrado 41/41 en 6 archivos, 2026-12-16 14:18:11–14:19:37.
- Mismo `TEST_DATABASE_URL` y `pnpm --filter @geokontrol/api test` — expected: suite completa de API en verde contra el PostgreSQL desechable en 55432; reportar hora y fallos. Registrado 352/352 en 25 archivos, 2026-12-16 14:19:46–14:25:09, sin fallos.
