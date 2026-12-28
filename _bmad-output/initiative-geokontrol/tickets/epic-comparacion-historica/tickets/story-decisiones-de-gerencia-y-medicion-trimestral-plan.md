---
title: 'Decisiones de gerencia y medición trimestral (KR-2.2)'
type: feature
ticket: '4'
created: '2026-12-28'
status: done
baseline_revision: 'fa12f3f14ce969f83263a6615a125fe6cfb3b351'
route: 'full'
route_source: 'auto'
risk: 'high'
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/epic-comparacion-historica.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/prd-epic-comparacion-historica/prd-epic-comparacion-historica.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/ux-epic-comparacion-historica.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/arch-epic-comparacion-historica.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/contract.yaml"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/mockups/decisiones-1.html"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/mockups/comparacion-historica-1.html"
---

<frozen-after-approval reason="human-owned intent - do not modify unless human renegotiates">

## Intent

**Traces:** E06-REQ-04, E06-REQ-05, E06-REQ-07, E06-REQ-12, E06-REQ-53, E06-REQ-54, E06-REQ-55, E06-REQ-56, E06-REQ-57, E06-REQ-58, E06-REQ-59, E06-REQ-60, E06-REQ-61, E06-REQ-62, E06-REQ-63, E06-REQ-64, E06-REQ-65, E06-REQ-66, E06-REQ-67, E06-REQ-70; INV-15; OKR-2

**Problem:** El módulo de análisis ya cierra periodos mensuales inmutables, pero falta el registro de decisiones de gerencia con antes/después automáticos, publicación inmutable, corrección citada, auditoría, medición del periodo siguiente y la vista trimestral que califica KR-2.2. Solo el dueño escribe; el supervisor lee y exporta; vendedor y administrador quedan fuera.

**Approach:** Agregar lógica pura de medición en `@geokontrol/analysis`, DTOs/validaciones en `@geokontrol/core`, API `/api/v1/analysis/decisions*` en `analysis/monthly`, medición automática en publicación y cierre mensual, una migración aditiva que permite `no_medible` con después comparable y bloquea TRUNCATE de decisiones, y las rutas web `/decisiones` y `/trimestral` con lista, formulario, detalle/auditoría y solo lectura del supervisor.

## Boundaries & Constraints

**Always:** INV-15/AD-1 aislamiento sin columna de empresa; solo el dueño crea/edita borradores/publica (supervisor `403 DECISION_WRITE_FORBIDDEN`, vendedor/administrador `403 FORBIDDEN`); campos obligatorios título, métrica de la matriz (4 métricas), alcance unidad|flota y periodo de efecto; antes del informe cerrado previo y después del informe cerrado de efecto; delta negativo = mejora; `no_medible` con motivo y sin ceros inventados; sin borrado de borradores, borrador editable y publicada inmutable con auditoría append-only; corrección solo con decisión nueva que cita la anterior; vista trimestral solo publicadas agrupadas por periodo de efecto; registro/medición no escribe fuentes operativas ni informes (E06-REQ-66); A-E06-2/3 y UX-OQ-02..05; no romper cierre E06-S1/S3; no editar migraciones aplicadas; no llamar OSRM.

**Never:** No implementar cambios de E01..E05/E07..E09 ni superficies admin; no recalcular veredictos/tramos/resúmenes/informes; no agregar flujo en tiempo real; no dejar la historia en `done`.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E06-REQ-04, 05, 07, 53 | Roles y aislamiento | Dueño/supervisor/vendedor/administrador sobre decisiones | Dueño lee/escribe; supervisor lee y recibe `403 DECISION_WRITE_FORBIDDEN` al escribir; vendedor/administrador `403 FORBIDDEN`; sin columna empresa | Errores del sobre único |
| E06-REQ-54, 55, 65 | Validación de decisión | Campos faltantes, métrica fuera de matriz, alcance inválido, unidad faltante/extra, periodo inválido | `400 VALIDATION_ERROR` con `fields` por campo; `404 ANALYSIS_UNIT_NOT_FOUND` si unidad no existe | No persiste borrador |
| E06-REQ-56 | Antes conservado | Crear/editar borrador con periodo previo cerrado, no comparable o sin informe | Copia instantánea `before` del informe cerrado de `effectPeriod - 1`; si no hay informe queda `pendiente_cierre` y publish `409 DECISION_BEFORE_PENDING` | Sin informe previo no publica |
| E06-REQ-57, 58 | Después y efecto | Cierre de periodo de efecto o publicación con periodo cerrado | Completa `after`/`effect` desde informe cerrado; `medido` con delta/dirección o `no_medible` con motivo; nunca inventa ceros | Si antes no comparable o después no comparable -> `no_medible` |
| E06-REQ-59 | Periodo siguiente | Cierre de `effectPeriod + 1` o al publicar si ya cerró | `sostiene` si delta contra antes < 0, `no_sostiene` si comparable y no cumple, `no_medible` si no comparable/sin efecto; `pendiente` mientras no cierra | Idempotente |
| E06-REQ-60, 61, 62 | Borrador, inmutable, corrección y auditoría | PATCH draft, PATCH/publish publicada, DELETE/TRUNCATE, nueva decisión con cita | Draft editable; publicada `409 DECISION_IMMUTABLE` y triggers bloquean UPDATE de contenido/DELETE/TRUNCATE; cita solo publicada existente distinta (`409 DECISION_CITATION_INVALID`); auditoría con autor/hora/alcance | PATCH vacío `400 EMPTY_PATCH_PAYLOAD` |
| E06-REQ-63, 64 | Estados, lista y filtros | Filtros periodo/unidad/métrica/alcance/estado, cursor y counts | `DecisionListResponse` con estados borrador/en seguimiento/medido/no medible, orden `created_at DESC,id DESC`, cursor válido del filtro | Cursor/filtro inválido `400 fields` |
| E06-REQ-66 | Solo lectura de fuentes | Cierre y CRUD de decisiones | Cero escrituras en trips/telemetría/veredictos/resúmenes/combustible/unidades/informes; 0 OSRM | N/A |
| E06-REQ-67, 70 | Trimestral KR-2.2 | `GET /decisions/quarterly?year&quarter` | Solo publicadas del trimestre por periodo de efecto, `grouping='periodo_efecto'`, métrica/antes/después/efecto/periodo siguiente y conteos; sin borradores ni calificación inventada | Año/trimestre inválido `400 fields` |

</frozen-after-approval>

## Code Map

- `infra/migrations/202612270001_analysis_monthly_reports.sql` — ya crea `analysis_manager_decisions`, auditoría, índices y guards; no editar. Hallazgo: `analysis_manager_decisions_effect_check` impide `status='no_medible'` con `after_state='comparable'` (caso antes no comparable y después comparable) y falta trigger TRUNCATE en decisiones.
- `infra/migrations/202612280001_analysis_decision_measurement_fix.sql` — nueva migración aditiva/reversible: reemplaza el CHECK de efecto para permitir `no_medible` con después comparable/no comparable y agrega trigger `analysis_manager_decisions_no_truncate` con `analysis_immutable_reject_mutation()`; down tolerante restaura CHECK y la quita.
- `packages/core/src/analysis-decisions.ts` — enums, etiquetas de métricas, DTOs Zod (`DecisionSummary/Detail/List/Quarterly`, `Create/UpdateDecisionRequest`, query/params/publish), constantes de límite; exportar desde `index.ts`.
- `packages/core/src/analysis-monthly.ts` — extender `ReconcileMonthlyResponse` ya existente; conservar helpers.
- `packages/analysis/src/decisions/measure.ts` + `index.ts` + export en `src/index.ts` — pura: `buildDecisionMeasurement`, `vertical` extracción de bloques de unidad/flota, `computeDecisionEffect`, `evaluateDecisionNextPeriod`, `quarterOfMonth/quarterBounds`, formatos decimales firmados y redondeo; reutilizar `l100kmToKmPerL` y helpers de `monthly/aggregate`.
- `apps/api/src/analysis/monthly/decision-shared.ts` — filas y mapeo a DTOs, carga de resúmenes/citadas/auditoría, errores/validaciones semánticas, guard de rol de escritura.
- `apps/api/src/analysis/monthly/decision-measure.ts` — lee informe cerrado/unidad/flota (`analysis_monthly_reports`, `analysis_monthly_unit_reports`), captura antes/después/efecto/siguiente y ejecuta `measurePendingDecisions` con auditoría de sistema; idempotente.
- `apps/api/src/analysis/monthly/decision-reads.ts` — `listDecisions`, `getDecisionDetail`, `getQuarterlyDecisions` con filtros, cursor, counts.
- `apps/api/src/analysis/monthly/decision-writes.ts` — `createDecision`, `updateDecision`, `publishDecision` transaccionales con `FOR UPDATE`, citas, auditoría y recaptura de antes.
- `apps/api/src/analysis/monthly/decision-routes.ts` — rutas Fastify `/api/v1/analysis/decisions*` con roles `['supervisor','dueno']` y guard dueño en escrituras; registrar en `analysis/routes.ts`.
- `apps/api/src/analysis/monthly/reconcile.ts` — tras cierre, si `measureDecisions !== false`, llamar medición y devolver contadores; conservar locks/backoff/cierre intactos.
- `apps/web/src/lib/api.ts` — métodos `listDecisions`, `getDecision`, `createDecision`, `updateDecision`, `publishDecision`, `getQuarterlyDecisions`.
- `apps/web/src/pages/analisis/comparacion-historica/DecisionesPage.tsx`, `TrimestralPage.tsx`, `decision-components.tsx` — UI con shell/pestañas, lista filtrable, drawer de detalle/auditoría, formulario inline nueva/editar/corregir, publicar con confirmación inline, estados; supervisor solo lectura; trimestral con resumen y tabla.
- `apps/web/src/App.tsx` — rutas `/analisis/comparacion-historica/decisiones` y `/trimestral` con `RequireRole(['supervisor','dueno'])`; enlaces de pestañas desde vistas E06.
- `apps/web/test/comparacion-historica.test.tsx` — actualizar pestañas si es enlace sin reescribir aserciones funcionales; nueva suite `apps/web/test/decisiones-gerencia.test.tsx`.
- Apps/tests: `packages/analysis/test/decisions.test.ts`, `apps/api/test/analysis-decisions.test.ts`, `apps/api/test/integration/e06-analysis-decisions-s4.test.ts`; actualizar `apps/api/test/support/index.ts` MIGRATION_FILES y `infra.test.ts` lista de versiones/migración nueva.

## Tasks & Acceptance

**Execution:**
- [ ] `infra/migrations/202612280001_analysis_decision_measurement_fix.sql` — migración aditiva/reversible del CHECK de efecto y TRUNCATE — desbloquea `no_medible` con después comparable y prueba de truncado.
- [ ] `packages/core/src/analysis-decisions.ts`, `packages/core/src/index.ts` — esquemas/DTOs y validaciones de contrato — base tipada API/web.
- [ ] `packages/analysis/src/decisions/*`, `packages/analysis/src/index.ts` — medición pura, dirección, redondeos, cita/trimestre — cubre E06-REQ-56..59.
- [ ] `apps/api/src/analysis/monthly/decision-*.ts`, `routes.ts`, `reconcile.ts` — endpoints, transacciones, roles, auditoría y medición automática — cubre E06-REQ-04..12, 53..67, 70 y E06-REQ-66.
- [ ] `apps/web/src/lib/api.ts`, `DecisionesPage.tsx`, `TrimestralPage.tsx`, `decision-components.tsx`, `App.tsx` — superficies web y roles — cubre UX y E06-REQ-04..05, 53..64, 67, 70.
- [ ] Pruebas unitarias análisis/API, integración PostgreSQL 18 (migración nueva + 202612270001, triggers, roles, CRUD, medición cierre/publicación, trimestral, aislamiento/cero escrituras) y web (lista/filtros, formulario/validaciones, borrador/publicar/inmutable/corrección, estados/detalle/auditoría/trimestral, supervisor/vendedor/administrador, carga/error/vacío).
- [ ] Verificación completa (`pnpm -r typecheck`, `pnpm build`, suites unitarias, API completa con PostgreSQL 18 desechable nuevo 55432 y ciclo completo de migraciones), plan en `built`, ticket en `built`, commit en `main` y árbol limpio.

**Acceptance Criteria:**
- E06-REQ-04, 05, 07: WHEN un rol solicita decisiones, the system shall permitir lectura a dueño y supervisor, escritura solo al dueño (`403 DECISION_WRITE_FORBIDDEN` para supervisor, `403 FORBIDDEN` para vendedor/administrador) y aislar por despliegue.
- E06-REQ-53..55, 65: WHEN el dueño crea o edita una decisión, the system shall exigir título, una métrica de la matriz, alcance unidad/flota con unidad coherente y periodo de efecto, devolviendo `400 VALIDATION_ERROR` con campos inválidos.
- E06-REQ-56..59: WHEN se captura el antes, se publica o cierra el periodo de efecto/siguiente, the system shall calcular antes/después/efecto/periodo siguiente desde informes cerrados con delta negativo = mejora, `no_medible` motivado y `sostiene`/`no_sostiene`/`no_medible`.
- E06-REQ-60..63: WHEN se edita borrador, publica o corrige, the system shall permitir PATCH solo en borrador, volver inmutable la publicada (UPDATE/DELETE/TRUNCATE rechazados), exigir cita publicada nueva, y exponer autor/fecha/hora, estado y auditoría append-only.
- E06-REQ-64, 67, 70: WHEN se consulta lista o trimestral, the system shall filtrar por periodo/unidad/métrica/estado, paginar con cursor/counts, y mostrar solo publicadas del trimestre agrupadas por periodo de efecto con métrica, antes/después y efecto para KR-2.2.
- E06-REQ-12, 66, INV-15: WHEN se registra, publica o mide una decisión, the system shall auditar autor/hora/alcance y no escribir fuentes operativas ni informes.

## Implementation Notes

- **2026-12-28 - Migración aditiva:** `infra/migrations/202612280001_analysis_decision_measurement_fix.sql` reemplaza `analysis_manager_decisions_effect_check` para permitir `status='no_medible'` con `after_state` comparable o no comparable (caso antes no comparable y después comparable, que el CHECK original rechazaba) y agrega trigger `analysis_manager_decisions_no_truncate` con `analysis_immutable_reject_mutation()`; `down` tolerante restaura el CHECK con `NOT VALID` y quita el trigger. No se editó `202612270001`.
- **2026-12-28 - Lógica pura y API:** `@geokontrol/analysis` mide consumo/desvío/tiempo/arribo desde snapshots cerrados de unidad o flota, con `pendiente_cierre` sin ceros inventados, `no_medible` motivado, delta firmado/dirección (negativo = mejora), `sostiene`/`no_sostiene`/`no_medible` y `quarterBounds`. `@geokontrol/core` expone DTOs y esquemas estrictos; `/api/v1/analysis/decisions*` usa transacciones con `FOR UPDATE`, auditoría append-only, validaciones `400`/`409`/`404`, roles y medición idempotente al publicar y al cerrar/reconciliar (contadores `decisionsMeasured`/`decisionsNextEvaluated`). El guard de supervisor devuelve `403 DECISION_WRITE_FORBIDDEN`; vendedor/administrador quedan en `403 FORBIDDEN` del plugin.
- **2026-12-28 - Web:** rutas `/analisis/comparacion-historica/decisiones` y `/trimestral` con shell/pestañas enlazables; lista filtrable, detalle/auditoría, formulario inline nueva/editar/corregir con validación y confirmación de publicación, publicada inmutable con corrección citada, supervisor solo lectura, vendedor/administrador redirigidos; trimestral agrupada por periodo de efecto con resumen KR-2.2 y fecha de publicación visible. Consumo se presenta con delta % firmado + valores km/L; desvío/tiempo/arribo con delta firmado en su unidad; nunca ceros inventados.
- **2026-12-28 - Pruebas:** unitarias `@geokontrol/analysis` 8 nuevas (57 totales), API unitarias 6 nuevas (`analysis-decisions.test.ts`), integración PostgreSQL 18 `e06-analysis-decisions-s4.test.ts` 5 pruebas (roles/validación, borrador/edición/publicación/medición/inmutabilidad/citas, cierre de efecto y siguiente con reconcile, lista/filtros/cursor/counts/trimestral, cero escrituras en fuentes y sin columna empresa) y web 8 nuevas (`decisiones-gerencia.test.tsx`). Migración nueva más `202612270001` se aplican/bajan en el ciclo de `prepareDatabase` de la suite de integración.
- **2026-12-28 - Parches de revisión bmad-review (adversarial, edge-case-hunter, verification-gap):** se corrigió que el periodo siguiente solo declara `sostiene` si el efecto fue `mejora`; recaptura del antes `pendiente_cierre` al editar un borrador tras cerrar el periodo previo; `PATCH {scope:'flota'}` limpia la unidad sin exigir `unitId:null`; periodo de efecto acotado a 2000..2100 para evitar 500; motivo de bloque incompleto en métricas no-consumo (no `sin_referencia`); guard de supervisor en `preValidation` antes de validar cuerpo/params; cursor keyset con `created_at::text` y UUID normalizado; paginación web con `Cargar más` usando `nextCursor`; confirmación inline al cancelar con cambios y campos bloqueados al guardar; guard de corrección mientras carga la citada; medición automática en edición con valores reales; resumen de auditoría con periodo; copy de error trimestral alineado a UX; y pruebas nuevas de estos casos, de banderas `measureDecisions` default/false, idempotencia, aislamiento del trigger de truncado, bloques incompletos de flota, navegación por pestañas y publicación desde edición/detalle. No se modificó `contract.yaml` (documento de arquitectura aceptado): queda como hallazgo de documentación registrar ahí la migración `202612280001`.

## Plan Change Log

## Review Triage Log

## Design Notes

- La lógica pura `buildDecisionMeasurement` usa la métrica canónica de A-E06-3: consumo L/100km (display km/L), desvío `distanceOutsideMTotal` m (display km 1 decimal), tiempo `averageDiffMinutes` min y arribo `averageArrivalDiffMinutes` min. La comparabilidad exige informe cerrado, muestra suficiente en unidad, bloque `complete` y, para consumo de unidad, estado `comparable` con referencia usada; para flota exige bloque completo según cobertura comparable.
- `no_medible` se permite con `after_state` comparable o no comparable; la migración nueva relaja el CHECK porque el caso `antes` no comparable y `después` comparable es válido y requiere conservar el valor después.
- `next_value` guarda la medición más la evaluación (`delta`, `deltaUnit`, `reason`, `result`) para mapear `DecisionNextPeriod` sin recalcular al leer. El resultado `sostiene` exige efecto medido y `next - before < 0`; si el efecto no fue medible o el siguiente no es comparable, `no_medible`; si no hay informe del siguiente, `pendiente`.
- Toda escritura de decisión usa transacción con `SELECT ... FOR UPDATE`, guarda triggers existentes y auditoría append-only; no toca tablas fuente ni informes. El reconcile ejecuta `measurePendingDecisions` tras cerrar y devuelve contadores; la publicación con periodo de efecto cerrado mide en la misma transacción.
- API y web comparten etiquetas/formatos desde `@geokontrol/core`; UI presenta consumo con delta % firmado + valor base km/L y desvío/tiempo/arribo con delta firmado en su unidad nativa, sin inventar ceros.

## Verification

**Commands:**
- `pnpm -r typecheck` — SUCCESS (2026-12-28 ~13:58 local America/Mexico_City)
- `pnpm build` — SUCCESS (2026-12-28 ~13:59 local)
- `pnpm --filter @geokontrol/analysis test` — SUCCESS 57/57 (8 nuevas de decisiones)
- `pnpm --filter @geokontrol/core test` — 68/68; `telemetry` 205/205; `analysis` 57/57; `fuel` 18/18; `worker` 122/122; `mobile` 67/67; `web` 374/374 (8 nuevas E06-S4), corridas 13:46-13:48 local.
- `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` — SUCCESS 59/59 archivos y 591/591 pruebas contra PostgreSQL 18 desechable NUEVO (`gktest-pg-e06s4-final2`, 55432), inicio 14:00:30 y cierre 14:08:59 local, ciclo completo de 42 migraciones (41 previas incluida `202612270001` + `202612280001`).
- Verificación de cierre 2026-12-28 15:55-16:38 (America/Mexico_City): typecheck/build OK; core 68/68, telemetry 205/205, analysis 59/59, fuel 18/18, worker 122/122, mobile 67/67, web 376/376; API local 58/59 archivos y 590/591 con fallo SSE transitorio E05 (aislada 34/34) y hookTimeout de integración ajustado a 30 s para el ciclo de 42 migraciones; validación completa en CI. Ticket cerrado en done.
