---
title: 'Refactor de módulos grandes de E06 por responsabilidad'
type: refactor
ticket: 'story-refactor-de-modulos-grandes-de-e06'
created: '2026-12-28'
status: done
baseline_revision: 'b0e1ab07295ec8bfc7c74c7a9d24c956f876ed5b'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/epic-comparacion-historica-retrospective.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/arch-epic-comparacion-historica.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/contract.yaml'
  - '_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/EXPERIENCE.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/ux-epic-comparacion-historica.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/mockups/comparacion-historica-1.html'
  - '_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/mockups/decisiones-1.html'
  - '_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/mockups/imprimible-1.html'
  - 'apps/api/src/analysis/monthly/shared.ts'
  - 'apps/api/src/analysis/monthly/builder.ts'
  - 'packages/analysis/src/monthly/aggregate.ts'
  - 'packages/analysis/src/decisions/measure.ts'
  - 'apps/web/src/pages/analisis/comparacion-historica/components.tsx'
  - 'apps/web/src/pages/analisis/comparacion-historica/DecisionesPage.tsx'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06, REQ-07, INV-7, INV-9, INV-15

**Problem:** E06 concentró UI, mapeo DTO, lectura SQL, agregación y persistencia en seis módulos de 700–1,800 líneas, de modo que cambiar un área obliga a leer y tocar archivos que mezclan responsabilidades sin defecto funcional abierto.

**Approach:** Mover literalmente cada responsabilidad a módulos hermanos bajo las carpetas de E06, conservando los archivos originales como compositores/reexportadores delgados para que rutas, imports, DTOs, errores, textos, `data-testid`, roles, auditoría, transacciones y fórmulas A-E06-2 permanezcan idénticos; validar con las suites existentes sin reescribir aserciones funcionales.

## Boundaries & Constraints

**Always:** `INV-7` (consumo como reparto del tramo y atribución intacta), `INV-9` (métricas incompletas y no comparables marcadas y fuera de totales), `INV-15` (aislamiento por despliegue sin cambios de rol/empresa); conservar rutas, DTOs, códigos/mensajes de error, textos visibles, `data-testid`, semántica ARIA, validaciones, permisos, auditoría, orden de consultas/inserciones, transacciones `REPEATABLE READ` y fórmula A-E06-2; no recalcular E08/E05/E04; no tocar fuentes operativas ni contratos.

**Never:** añadir o editar migraciones; modificar `contract.yaml`, arquitectura, UX, pruebas, dependencias ni fuentes operativas de E02/E03/E04/E05/E07/E08/E09; fijar techos artificiales de líneas; cambiar comportamiento observable o agregar funcionalidad.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01 | Web del informe separada | `apps/web/.../comparacion-historica/components.tsx` | Bloques de informe, cobertura, no comparables e imprimible en módulos distintos; `components.tsx` solo reexporta; textos/estados/`data-testid` idénticos | Sin error |
| REQ-02 | Web de decisiones separada | `DecisionesPage.tsx`, `TrimestralPage.tsx` | Lista, formulario, detalle, publicación/corrección y trimestral en módulos distintos; roles, estados y validaciones idénticos | Sin error |
| REQ-03 | API mensual separada | `apps/api/src/analysis/monthly/shared.ts`, `builder.ts` | Lectura/serialización y construcción/agregación/persistencia en módulos distintos; `shared.ts` y `builder.ts` conservan su superficie; DTOs, errores y transacciones idénticos | Sin error |
| REQ-04 | Lógica pura separada | `packages/analysis/src/monthly/aggregate.ts`, `decisions/measure.ts` | Consumo, desvío, tiempo, arribo, flota, cobertura y medición/efecto/trimestre en módulos distintos; mismas fórmulas A-E06-2 y resultados | Sin error |
| REQ-05 | Sin cambio funcional | Diff de rutas, DTOs, textos, validaciones y auditoría | Comportamiento observable idéntico, incluidos `INV-7`/`INV-9`/`INV-15` | Mismos códigos/mensajes |
| REQ-06 | Pruebas conservadas | Suites existentes de analysis, API, worker y web | Todas en verde sin reescribir aserciones funcionales; solo imports/rutas si hiciera falta | typecheck/build limpios |
| REQ-07 | Sin migraciones ni fuentes operativas | `git diff --stat` y listado de migraciones | Sin cambios en `infra/migrations/` ni en fuentes operativas/contratos; 42 migraciones intactas | Sin error |

</frozen-after-approval>

## Code Map

- `apps/web/src/pages/analisis/comparacion-historica/components.tsx:1-1762` — 20 exports públicos; dividir en `ui-primitives.tsx` (Pill, etiquetas de estado, comparadores), `coverage-components.tsx` (CoverageCard, UnitCoverageCard, FleetContextCard, MethodNote, IncompleteSegmentsList), `unit-blocks.tsx` (bloques de unidad), `fleet-table.tsx` (tabla de flota), `trips-attribution-table.tsx` (viajes/reparto), `report-components.tsx` (barrel de los tres anteriores), `non-comparables-components.tsx` (tabla no comparables), `print-components.tsx` (PrintDocument y textos de impresión); `components.tsx` reexporta la misma superficie.
- `apps/web/src/pages/analisis/comparacion-historica/DecisionesPage.tsx:1-1593` — dividir UI/validación en `decisiones/lista.tsx`, `decisiones/formulario.tsx`, `decisiones/detalle.tsx`, `decisiones/publicacion.tsx`, `decisiones/modelo.ts`; `DecisionesPage.tsx` conserva estado/efectos y compone. `TrimestralPage.tsx:1-394` usa `decisiones/trimestral.tsx` (resumen, grupos/tablas y vacío) conservando `parseYear`/`parseQuarter`, URL y fetch en la página.
- `apps/api/src/analysis/monthly/shared.ts:1-868` — dividir en `serialization.ts` (ISO/JSON/errores/formato/normalización), `monthly-period.ts` (settings, mes efectivo, `buildPeriodMeta`, fila/carga de informe), `monthly-mappers.ts` (filas y mapeo a DTO); `shared.ts` reexporta todo para `reads.ts`, `reconcile.ts`, `export.ts`, `decision-*.ts` y pruebas.
- `apps/api/src/analysis/monthly/builder.ts:1-795` — dividir en `builder-source.ts` (tipos de fila, SQL de lectura y carga de fuentes), `builder-aggregate.ts` (preparación de viajes, agregación de periodo, cobertura, flota, `mapPreparedTrip`), `builder-persist.ts` (INSERT de informe/unidades/viajes/tramos); `builder.ts` conserva `buildMonthlyReport` como orquestador dentro del mismo `client`/transacción y reexporta `BuildMonthlyReportResult`.
- `packages/analysis/src/monthly/aggregate.ts:1-795` — dividir en `types.ts`, `decimal.ts`, `consumption.ts` (piezas, referencia, tramos incompletos), `deviation.ts`, `expected-time.ts`, `arrival.ts`, `fleet.ts`, `coverage.ts`; `aggregate.ts` reexporta la misma superficie que consumen `comparisons.ts`, `monthly/index.ts`, `decisions/measure.ts` y pruebas.
- `packages/analysis/src/decisions/measure.ts:1-707` — dividir en `types.ts`, `measurement.ts` (antes/después de unidad y flota), `effect.ts` (efecto y periodo siguiente), `quarter.ts`; `measure.ts` reexporta la misma superficie para `decisions/index.ts` y pruebas.
- No cambiar: `apps/web/src/App.tsx`, `helpers.ts`, `decision-helpers.ts`, `decision-components.tsx`, `reads.ts`, `reconcile.ts`, `export.ts`, `decision-*.ts` (salvo imports si se requiere, evitando reexportaciones rotas), contratos, migraciones y pruebas.

## Tasks & Acceptance

**Execution:**
- [x] `apps/web/src/pages/analisis/comparacion-historica/{ui-primitives,coverage-components,report-components,non-comparables-components,print-components}.tsx` — extraer bloques con JSX/textos/estilos/`data-testid` literales — REQ-01, REQ-05.
- [x] `apps/web/src/pages/analisis/comparacion-historica/components.tsx` — dejar barrel con exactamente los 20 exports actuales — REQ-01, REQ-06.
- [x] `apps/web/src/pages/analisis/comparacion-historica/decisiones/{lista,formulario,detalle,publicacion,trimestral}.tsx` y `decisiones/modelo.ts` — separar lista, formulario/detalle, publicación/corrección y trimestral con roles/estados/validaciones literales; `DecisionesPage.tsx` y `TrimestralPage.tsx` como compositores — REQ-02, REQ-05.
- [x] `apps/api/src/analysis/monthly/{serialization,monthly-period,monthly-mappers}.ts` — mover helpers, lectura de periodo/settings e informe y mapeo DTO literalmente; `shared.ts` como barrel de la misma superficie — REQ-03, REQ-05.
- [x] `apps/api/src/analysis/monthly/{builder-source,builder-aggregate,builder-persist}.ts` y `builder.ts` — separar lectura de fuentes, agregación del periodo y persistencia SQL literal, conservando orden, parámetros y transacción — REQ-03, REQ-05.
- [x] `packages/analysis/src/monthly/{types,decimal,consumption,deviation,expected-time,arrival,fleet,coverage}.ts` y `aggregate.ts` — separar cálculo sin alterar fórmulas A-E06-2; `aggregate.ts` conserva exports — REQ-04, REQ-05.
- [x] `packages/analysis/src/decisions/{types,measurement,effect,quarter}.ts` y `measure.ts` — separar medición de decisiones sin alterar resultados; `measure.ts` conserva exports — REQ-04, REQ-05.
- [x] Verificar typecheck/build, suites unitarias de todos los paquetes, API completa contra PostgreSQL 18 desechable nuevo en 55432 con ciclo de 42 migraciones, diff sin migraciones/fuentes operativas; commit en `main` y plan en `built` — REQ-06, REQ-07.

**Acceptance Criteria:**
- REQ-01: WHEN se inspecciona `comparacion-historica/`, the system shall presentar informe, cobertura, no comparables e imprimible en módulos separados con JSX y textos idénticos.
- REQ-02: WHEN se inspecciona la vista de decisiones, the system shall presentar lista, formulario, detalle, publicación/corrección y trimestral en módulos separados con roles, estados y validaciones idénticos.
- REQ-03: WHEN se inspecciona `analysis/monthly/`, the system shall presentar lectura/serialización y construcción/agregación/persistencia en módulos separados con DTOs, errores y transacciones idénticos.
- REQ-04: WHEN corren las pruebas puras de `@geokontrol/analysis`, the system shall conservar exactamente consumo, desvío, tiempo, arribo, flota y medición/efecto/trimestre de A-E06-2.
- REQ-05: WHEN se compara el diff contra `baseline_revision`, the system shall no mostrar cambios de contrato, textos, rutas, DTOs, permisos, auditoría ni reglas `INV-7`/`INV-9`/`INV-15`.
- REQ-06: WHEN corren `pnpm -r typecheck`, `pnpm build` y las suites de todos los paquetes y API con `TEST_DATABASE_URL`, the system shall quedar en verde sin reescribir aserciones funcionales.
- REQ-07: WHEN se revisa `git diff --stat`, the system shall no mostrar cambios en migraciones ni fuentes operativas de E02/E03/E04/E05/E07/E08/E09.

## Implementation Notes

Implementado por responsabilidad con movimiento literal de JSX, SQL, textos, validaciones y fórmulas; el dueño del encargo pre-autorizó construir, verificar y confirmar en `main`. No se tocaron migraciones, contratos, pruebas ni fuentes operativas.

Inventario antes → después (líneas medidas en `HEAD` `b0e1ab0` y árbol final; los conteos de la retrospectiva diferían ligeramente de `HEAD`):
- `components.tsx` 1762 → barrel 21 + `ui-primitives.tsx` 215, `coverage-components.tsx` 226, `report-components.tsx` (barrel 11), `unit-blocks.tsx` 407, `fleet-table.tsx` 359, `trips-attribution-table.tsx` 168, `non-comparables-components.tsx` 82, `print-components.tsx` 366; 20 exports y 7 `data-testid` en `components.tsx` (más 4 en decisiones/trimestral: 11 en total) idénticos.
- `DecisionesPage.tsx` 1593 → compositor 655 + `decisiones/modelo.ts` 52, `lista.tsx` 388, `formulario.tsx` 373, `detalle.tsx` 319, `publicacion.tsx` 123; `TrimestralPage.tsx` 394 → 203 + `decisiones/trimestral.tsx` 230.
- `apps/api/src/analysis/monthly/shared.ts` 868 → barrel explícito 39 + `serialization.ts` 76, `monthly-period.ts` 269, `monthly-mappers.ts` 526.
- `builder.ts` 795 → orquestador 137 + `builder-source.ts` 336, `builder-aggregate.ts` 338, `builder-persist.ts` 286 (un solo orquestador de persistencia); misma transacción y orden de lecturas/inserts.
- `packages/analysis/src/monthly/aggregate.ts` 795 → 208 + `types.ts` 114, `state-reasons.ts` 27, `decimal.ts` 33, `consumption.ts` 128, `deviation.ts` 74, `expected-time.ts` 60, `arrival.ts` 78, `fleet.ts` 99, `coverage.ts` 32.
- `packages/analysis/src/decisions/measure.ts` 707 → barrel 9 + `types.ts` 43, `measurement.ts` 454, `effect.ts` 197, `quarter.ts` 25.

Verificación final tras parches de revisión (2026-12-28, hora local):
- `pnpm -r typecheck`: limpio 22:07:21–22:08:33. `pnpm build`: limpio 22:08:33–22:10:13.
- Suites unitarias: core 68/68 (22:10:22–22:10:31), telemetry 205/205 (22:10:31–22:10:40), analysis 59/59 (22:10:40–22:11:09), fuel 18/18 (22:11:09–22:11:17), worker 122/122 (22:11:17–22:11:53), web 376/376 (22:11:53–22:13:47; mismo ruido jsdom existente de `navigation`/`window.print`), mobile 67/67 (22:13:47–22:13:58).
- API completa: 61/61 archivos y 604/604 pruebas, 22:14:05–22:33:28, contra PostgreSQL 18.7 desechable NUEVO en `55432` con ciclo de 42 migraciones; contenedor retirado. Sin fallos.
- Revisión quick: 0 hallazgos. Revisión `bmad-review` (adversarial, edge-case-hunter, verification-gap): parches aplicados a plan, imports internos, tipos de handlers, prop muerta, deduplicación de publicación/clasificación/persistencia, exports explícitos y separación de `report-components`/`state-reasons`; sin diferidos nuevos. Los diferidos abiertos de la retrospectiva de E06 (`H-03`/`H-05`) no se tocaron.

## Plan Change Log

## Review Triage Log

- Quick, 2026-12-28: 0 hallazgos (high/medium/low/false/maybe-false: 0/0/0/0/0); sin filas.

## Design Notes

- **Reexportadores delgados:** `components.tsx`, `shared.ts`, `aggregate.ts` y `measure.ts` conservan su ruta y exportaciones para no tocar consumidores ni pruebas salvo imports internos nuevos; cada archivo nuevo contiene una sola responsabilidad.
- **Movimiento literal:** los bloques JSX, SQL, parámetros, plantillas de texto, validaciones y expresiones numéricas se copian sin reformular; los imports se ajustan solo a las nuevas rutas. El grafo de imports permanece acíclico: primitivas/tipos → cálculo/mappers → compositores.
- **Transacción intacta:** `buildMonthlyReport(client, …)` sigue recibiendo el mismo `PoolClient`; solo delega lecturas, armado y `INSERT`s dentro de la misma transacción `REPEATABLE READ` iniciada por `reconcileMonthly`.
- **Sin techos artificiales:** la separación responde a responsabilidad, no a un límite de líneas; los módulos grandes pueden superar 300 líneas si su responsabilidad es una sola.

## Verification

**Commands:**
- `pnpm -r typecheck` — expected: limpio en todo el monorepo.
- `pnpm build` — expected: compilación completa sin errores.
- `pnpm --filter @geokontrol/analysis test`, `pnpm --filter @geokontrol/core test`, `pnpm --filter @geokontrol/telemetry test`, `pnpm --filter @geokontrol/fuel test`, `pnpm --filter @geokontrol/worker test`, `pnpm --filter @geokontrol/web test`, `pnpm --filter @geokontrol/mobile test` — expected: todas las suites unitarias en verde sin aserciones reescritas.
- PostgreSQL desechable nuevo en 55432: `docker run -d --rm --name gktest-e06-refactor-pg -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine` y `$env:TEST_DATABASE_URL='postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable'; pnpm --filter @geokontrol/api test` — expected: suite completa verde con ciclo de 42 migraciones; reportar hora local y fallos; retirar contenedor.
- `git diff --stat b0e1ab07295ec8bfc7c74c7a9d24c956f876ed5b` y `git diff --name-only ... -- infra/migrations` — expected: sin cambios en migraciones, contratos ni fuentes operativas de otras épicas.
- Verificación de cierre 2026-12-28 22:39-23:08 (America/Mexico_City): typecheck/build OK; core 68/68, telemetry 205/205, analysis 59/59, fuel 18/18, worker 122/122, mobile 67/67, web 376/376; API completa 61/61 archivos y 604/604 pruebas con PostgreSQL 18 desechable NUEVO en 55432 y ciclo de 42 migraciones. Ticket cerrado en done.
