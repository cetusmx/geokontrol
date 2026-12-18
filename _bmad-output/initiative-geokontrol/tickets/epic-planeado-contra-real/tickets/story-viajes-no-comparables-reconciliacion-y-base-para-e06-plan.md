---
title: 'Viajes no comparables, reconciliación y base para E06'
type: feature
ticket: '3'
created: '2026-12-17'
status: built
baseline_revision: '2f822a91a9e5ef5d1b80f1eed497c15b2d2ad5b9'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/epic-planeado-contra-real.md
  - _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/prd-epic-planeado-contra-real/prd-epic-planeado-contra-real.md
  - _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/arch-epic-planeado-contra-real.md
  - _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/ux-epic-planeado-contra-real/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/ux-epic-planeado-contra-real/mockups/analisis-1.html
  - _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md
  - _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml
  - docs/decisions/adr-resumen-materializado-planeado-contra-real-y-congelamiento-por-componentes.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E08-REQ-06, E08-REQ-11, E08-REQ-43, E08-REQ-44, E08-REQ-50, E08-REQ-51, E08-REQ-52, E08-REQ-53, E08-REQ-54, E08-REQ-61, E08-REQ-68, E08-REQ-69; INV-7, INV-9, INV-15

**Problem:** La base de 8.1/8.2 ya materializa, reconcilia y muestra tiempo/corredor/combustible, pero falta cerrar el gobierno de no comparables y congelamiento por componentes, la costura interna y la lectura por rango para E06; además la UI de lista/ficha aún no cubre por completo cancelado sin métricas, sin veredicto, pie de congelamiento y relectura de cálculo, y el reconciliador carece de pruebas de lote, presupuesto, reintentos, backfill y triggers.

**Approach:** Añadir `GET /api/v1/analysis/summaries` con validación de rango/retención, filtros, cursor y lectura `REPEATABLE READ READ ONLY` sobre resúmenes materializados; completar el mapeo/UI de estados no comparables y el pie de congelamiento; verificar y ajustar los triggers existentes de solo encolado y el reconciliador (lock de servidor, lote 20, presupuesto 8000 ms, reintentos, abandono, backfill) con pruebas de integración PostgreSQL, worker y componente web.

## Boundaries & Constraints

**Always:** `INV-7` reparto del tramo sin recalcular; `INV-9` incompleto marcado y no comparable sin ocultar datos disponibles; `INV-15` límite por despliegue sin columna de empresa. E08 solo escribe `analysis_trip_summaries`; E02/E04/E05 conservan sus tablas, endpoints y DTOs; los triggers solo encolan y nunca escriben fuentes; un componente congelado no se reabre; `sin_atribucion` no bloquea `content_frozen_at`; `tramo_abierto` no es `sin_atribucion`; la costura `POST /api/v1/internal/analysis/reconcile` exige `X-Internal-Token` (header, sin cookie ni URL), usa advisory lock de sesión 20261221, lote máximo 20 y presupuesto 8000 ms; no se llama a OSRM.

**Never:** recalcular reparto de combustible; modificar migraciones aplicadas (si faltara algo del contrato, migración nueva reversible); tocar E04/E05/E02; implementar informe mensual, banda KR-2.1 ni comparación multi-periodo (E06); marcar la historia `done` (dejar plan en `built`); añadir acciones de edición o cálculo desde la UI.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E08-REQ-11,43,44,68 | No comparables en lista y ficha | Cancelado sin salir (pendiente o listo), excluido tras salir, incompleto, sin fila en `trip_verdicts` | Cancelado: estado/hora/motivo, sin métricas ni mapa; excluido: datos disponibles con `no comparable`, motivo/autor/hora; incompleto: motivo + no comparable; sin veredicto: «Sin veredicto (pendiente de evaluación)» + no comparable | Sin métricas inventadas; sin cálculo en GET |
| E08-REQ-50,51,61 | Reconciliación y congelamiento | Cambian veredicto/puntos/combustible antes de congelar; se congela veredicto; se congelan tramos usados; viaje `sin_atribucion` | Triggers reencolan solo la fila resumen; contenido congelado se conserva; `fuel_frozen_at=max(segmentFrozenAt)` cuando todos los usados están congelados; `sin_atribucion` deja `freeze.fuel=sin_atribucion` sin bloquear contenido; con ambos congelados el trigger no reabre | Fuentes intactas; congelado no se recalcula |
| E08-REQ-52,53,54,69 | Summaries para E06 | `GET /api/v1/analysis/summaries?from&to` con filtros `unitId/verdict/summaryStatus`, `limit/cursor`; filas listas, pendientes, en cálculo y congeladas | 200 con `items` (`AnalysisSummaryRecord`: campos aplanados, `freeze`, `summary` materializado o null, insumos), `nextCursor`, `filters`, `retention`; sin recalcular ni agregar periodos | 400 `VALIDATION_ERROR` con fields para faltantes/inválidas/futuras/invertidas/fuera de retención/cursor ajeno; 401/403 |
| Reconciliación interna | Costura interna, lote, presupuesto, reintentos, backfill y worker | Token ausente/incorrecto; lock ocupado; dos ciclos; >20 pendientes; `budgetMs` agotado; fallo repetido; `en_calculo` abandonado; `includeBackfill` | 401 sin token; 200 con contadores en cero si lock ocupado; máximo 20; lo no procesado queda `pendiente`; reintentos 15/30/60 min hasta 4 intentos; abandono >5 min se reclama; backfill solo terminales en retención; worker cada 60 s bajo lock local o advierte sin config | Sin escrituras a fuentes; sin token por URL/cookie |
| Migración y triggers | Ciclo migraciones arriba/abajo; catálogo PostgreSQL | `202612170001_analysis_trip_summaries.sql` y sus cinco triggers | Aplica y revierte; tabla sin columna de empresa; columnas/índices/triggers del contrato; triggers solo insertan/actualizan resumen | No editar migración aplicada |
| UI estados | Lista y ficha con no comparables; pie de congelamiento; resumen pendiente/en cálculo/error | Viajes cancelado/excluido/incompleto/sin veredicto; pie firme/en conciliación/sin atribución; en cálculo | Píldoras y avisos correctos; cancelado sin métricas; datos excluidos marcados no comparable; pie por componente; relectura cada 10 s visible sin recalcular y conserva última vista si falla | Solo GET; sin disparar recálculo |

</frozen-after-approval>

## Code Map

- `packages/core/src/analysis.ts` — ya tiene DTOs `AnalysisSummaryRecord/SummariesResponse`, enums, constantes de reconcile; falta `ANALYSIS_SUMMARIES_LIMIT_DEFAULT/MAX` y query schema `AnalysisSummariesQuerySchema` (from/to opcionales en Zod para validar en lector con `fields` propios).
- `packages/core/test/analysis.test.ts` — extender con la validación/constantes del query de summaries.
- `apps/api/src/analysis/list.ts` — reutilizar validación de fechas/retención/cursor (`retentionMessage`, `buildWhere`, orden y paginación) como patrón; no duplicar reglas divergentes.
- `apps/api/src/analysis/detail.ts` — `normalizeSummary` y `loadPlannedRoute`; el lector de summaries debe reutilizar `normalizeSummary`/`computeFreeze` para `freeze` y `summary`; `ANALYSIS_TRIP_SELECT` en `shared.ts`.
- `apps/api/src/analysis/shared.ts` — `mapAnalysisTripListItem` ya mapea `nonComparable*`, cancelación/exclusión; revisar `excludedAt` y motivo.
- `apps/api/src/analysis/summaries.ts` — nuevo `loadAnalysisSummariesByRange`: valida from/to/filtros/cursor, `withRepeatableReadReadOnly`, select con `s.content/s.fuel` y filtros `v.verdict`/`COALESCE(s.status,'pendiente')`, devuelve `AnalysisSummaryRecord[]`.
- `apps/api/src/analysis/routes.ts` — registrar `GET /api/v1/analysis/summaries` roles `supervisor/dueno`, schemas de query/respuesta; conservar ruta interna existente.
- `apps/api/src/analysis/reconcile.ts` — ya implementa lock servidor, claim, reintentos, backfill, stale y upsert; revisar tope de lote, presupuesto por viaje y liberación de no procesados; no tocar fuentes.
- `apps/api/src/analysis/builder.ts` — `computeAnalysisSummary` ya conserva `content`/`fuel` congelados y calcula `contentFrozenAt`/`fuelFrozenAt`; validar congelamiento de combustible (`con_atribucion` + todos `isFrozen` → max `segmentFrozenAt`) y `sin_atribucion`.
- `infra/migrations/202612170001_analysis_trip_summaries.sql` — ya contiene tabla, 3 índices, `analysis_request_summary` y 5 triggers de solo encolado coincidentes con contrato; NO editar; auditar triggers contra contrato (si falta algo, nueva migración reversible).
- `apps/worker/src/jobs/analysis-reconcile.ts` + `analysis-reconcile-client.ts` + `src/index.ts` — ya llama cada 60 s con `includeBackfill:true` bajo lock local y advierte sin env; añadir/ampliar pruebas de intervalo/aviso si falta.
- `apps/web/src/pages/analisis/TripDetailDrawer.tsx` — falta mostrar bloque de cancelación aunque el resumen no esté listo (y no mostrar pendiente/cálculo genérico en cancelado), asegurar avisos de excluido/incompleto/sin veredicto y pie por componente.
- `apps/web/src/pages/analisis/AnalisisPage.tsx` — fila de lista sin veredicto debe llevar píldora `no comparable`; ya tiene relectura cada 10 s en `en_calculo` y conserva `detail` al fallar; verificar pruebas.
- `apps/web/src/pages/analisis/TripTrackMap.tsx` — ordenar estado cancelado antes de pendiente/en cálculo para mostrar siempre el mensaje de cancelación.
- `apps/api/test/integration/e08-analysis-s3.test.ts` — nueva suite PostgreSQL de estados no comparables, triggers/congelamiento, summaries y costura interna/backfill; `apps/api/test/infra.test.ts` — chequeo estático de migración reversible/triggers; `apps/api/test/integration/e08-analysis-s1/s2.test.ts` — no romper.
- `packages/analysis/test/analysis.test.ts` — pruebas puras de `computeFreeze` por componente.
- `apps/worker/test/analysis-reconcile.test.ts` — ampliar cobertura de intervalo 60 s/configuración si aplica.
- `apps/web/test/analisis.test.tsx` — nuevas pruebas de componente de no comparables, congelamiento, relectura 10 s y error conservando vista.
- `apps/web/src/lib/api.ts` — revisar métodos existentes; no se requiere cliente de summaries en E08 (E06 lo consumirá).

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/analysis.ts` y test — añadir constantes/query schema de summaries y tipos.
- [x] `apps/api/src/analysis/summaries.ts`, `detail.ts` (exportar normalize si hace falta), `routes.ts` — implementar `GET /api/v1/analysis/summaries` por rango, filtros, cursor, freeze y summary sin recalcular.
- [x] `apps/api/src/analysis/reconcile.ts` y `builder.ts` — ajustar tope de lote/presupuesto o congelamiento si las pruebas revelan brechas; conservar no-fuentes.
- [x] `apps/web/src/pages/analisis/*` — completar cancelado sin métricas aun pendiente, píldora no comparable en lista, orden de mapa, pie por componente y auto-relectura.
- [x] `apps/api/test/integration/e08-analysis-s3.test.ts` — integración PostgreSQL de no comparables, triggers/congelamiento, summaries, reconcile/lote/presupuesto/reintentos/stale/backfill y fuentes intactas.
- [x] `apps/api/test/infra.test.ts`, `packages/analysis/test/analysis.test.ts`, `apps/web/test/analisis.test.tsx` — cubrir migración, freeze puro y UI (worker ya cubría costura/lock/advertencia).
- [x] `_bmad-output/initiative-geokontrol/deferred-work.md` y plan — registrar diferidos y resultado/verificación con hora; plan en `built`.

**Acceptance Criteria:**
- E08-REQ-06,11,43,44,68: WHEN se consultan viajes no comparables, el sistema shall mostrarlos marcados con motivo, autor/hora y cancelado sin métricas, sin calcular en lectura.
- E08-REQ-50,51,61: WHEN cambian fuentes antes de congelar o se congelan componentes, el sistema shall reencolar solo resumen, conservar lo firme y fijar combustible con tramos usados congelados o `sin_atribucion` sin bloquear contenido.
- E08-REQ-52,53,54,69: WHEN E06 consulta `GET /api/v1/analysis/summaries` por rango, el sistema shall devolver registros materializados con insumos y congelamiento, validando rango/retención/cursor y sin recalcular.
- Reconciliación: WHEN corre la costura interna/worker, el sistema shall autenticar token, single-flight con lock ocupado en ceros, lote≤20, presupuesto 8000 ms por viaje, reintentos 15/30/60 hasta 4, reclamar abandono >5 min, backfill en retención y avisar sin configuración.
- Migración/efectos: WHEN se aplica/revierte y se disparan triggers, el sistema shall mantener columnas/triggers del contrato sin columna de empresa y sin escribir fuentes.

## Implementation Notes

- Construida E08-S3 sobre 8.1/8.2: `GET /api/v1/analysis/summaries` con `AnalysisSummariesQuerySchema`, validación de rango/retención, filtros `unitId/verdict/summaryStatus`, cursor completo y lectura `REPEATABLE READ READ ONLY`; `AnalysisSummaryRecord` devuelve campos aplanados, `freeze` por componente, `summary` materializado (normal o cancelación) o `null`, e insumos conservados sin recalcular.
- Reconciliación/congelamiento: auditoría de la migración `202612170001_analysis_trip_summaries.sql` confirmó columnas, índices, función y cinco triggers de solo encolado del contrato; no se añadió migración nueva ni se editó la aplicada. Se acotó el lote de `reconcileAnalysis` al máximo de 20 por contrato. El constructor conserva el núcleo congelado de `content` (tiempo, paradas, corredor, veredicto) pero recalcula `reasons`, `inputs.fuelSegmentIds` y `freeze` agregados desde el bloque `fuel` vigente; la lectura (`normalizeSummary`) hace la misma recomposición para filas ya materializadas.
- UI: lista con `no comparable` también en sin veredicto; ficha con bloque de cancelación siempre (aunque el resumen esté pendiente/en cálculo) y sin métricas; banner de no comparable disponible aun sin resumen listo; mapa con cancelado prioritario sobre pendiente/cálculo; pie de congelamiento por componente y relectura de 10 s ya existentes verificados con prueba.
- Pruebas añadidas: `e08-analysis-s3.test.ts` (9 casos PostgreSQL: no comparables, triggers/congelamiento, summaries/E06, token/lock/concurrencia, lote/presupuesto, reintentos/abandono, backfill), prueba estática de migración en `infra.test.ts`, freeze puro en `analysis`, query schema en `core`, y 5 pruebas de componente web (264 en total).
- Verificación final 2026-12-17: `pnpm -r typecheck` 19:08:06–19:09:16 OK; `pnpm build` 18:57:01–18:58:26 OK; `@geokontrol/core` 28/28 (19:07:18–19:07:23); `@geokontrol/analysis` 18/18 (19:07:40–19:07:44); `@geokontrol/fuel` 18/18 (19:07:18–19:07:24); `@geokontrol/worker` 74/74 (19:07:52–19:07:57); `@geokontrol/web` 264/264 (19:05:19–19:07:02); `@geokontrol/api` 402/402 con PostgreSQL 18 desechable en 55432 (18:58:32–19:05:14).
- Revisión `quick` (2026-12-17): 4 hallazgos triados; 3 corregidos con prueba de regresión (reasons/insumos agregados con fuel bajo content congelado, aislamiento de la prueba de cola abandonada, separación vertical en ficha) y 1 diferido a `deferred-work.md` (unificar validación/paginación de `list.ts`/`summaries.ts`; ya se alineó `Indica Desde y Hasta.` con `fields.from`/`fields.to`). Plan en `built` (no `done`); el cierre de E08 sigue sujeto a la compuerta de traza real de E07 Fase 1.
- Revisión `bmad-review` (2026-12-17): parches críticos aplicados — el backfill ya no resetea backoff/reintentos ni filas `en_calculo` frescas (solo reencola filas `listo` con versión anterior y componente no congelado); se preserva el JSONB congelado si no se puede interpretar; `batchSize` no finito cae al default y se acotan 50→20 y 0→1; se añadieron pruebas de presupuesto agotado a mitad de lote, recomposición de lectura sin reconciliar, contenido congelado corrupto, cursor por estado/fecha, 401 y aviso no comparable con resumen pendiente. El presupuesto de 8000 ms es de corrida y se comprueba antes de cada viaje; `content_frozen_at` congela el núcleo (tiempo, paradas, corredor, veredicto) y los agregados derivados del combustible se recomponen desde el bloque `fuel` vigente.

## Plan Change Log

## Review Triage Log

- Quick 2026-12-17 — `builder.ts`/`detail.ts`/`summaries.ts`: al congelar `content` quedaban obsoletos `reasons` e `inputs.fuelSegmentIds` (y `freeze`) si después cambiaba `fuel`; verificado real. **patch** — se recomponen los campos agregados desde el bloque `fuel` vigente en constructor y lectura, preservando el núcleo congelado; prueba de regresión en `e08-analysis-s3.test.ts` (sin_atribucion → con_atribucion con contenido firme).
- Quick 2026-12-17 — `e08-analysis-s3.test.ts`: la prueba de `en_calculo` abandonado reclamaba la cola global y dependía de filas de pruebas previas. **patch** — se limpia la cola ajena antes de la corrida y se exige `processed === 1`; prueba determinista.
- Quick 2026-12-17 — `summaries.ts` vs `list.ts`: validación/paginación duplicadas y divergencia en `fields` cuando falta un extremo. **low/defer** — se alineó el error faltante a `fields.from` y `fields.to` en ambos; la consolidación de helpers queda en `deferred-work.md` por no requerir cambio de comportamiento público ahora.
- Quick 2026-12-17 — `TripDetailDrawer.tsx`: contenedor de secciones con `mt-0` en viajes comparables quitaba separación vertical. **patch** — restaurado `mt-3`.

## Design Notes

- El lector de summaries usa una sola transacción `REPEATABLE READ READ ONLY`, reutiliza `ANALYSIS_TRIP_SELECT`/`mapAnalysisTripListItem` y normaliza `content`+`fuel` con la misma lógica de la ficha; `freeze` se devuelve en el primer nivel solo si hay resumen normal listo (cancelado/pendiente → `null`).
- Cursor de summaries valida pertenencia al mismo filtro completo (`from/to`, `unitId`, `verdict`, `summaryStatus`) además del orden `operational_date DESC, planned_departure_at DESC, trip_number DESC, id DESC`.
- Cancelado en UI: el bloque de cancelación se pinta con campos aplanados aunque el resumen esté pendiente/en cálculo; nunca métricas. Mapa cancelado tiene prioridad sobre pendiente/cálculo.
- No se añade migración si la auditoría confirma los cinco triggers y columnas del contrato; cualquier ajuste futuro de trigger va en migración nueva.

## Verification

**Commands:**
- `pnpm -r typecheck` — expected: all packages pass.
- `pnpm build` — expected: all packages build.
- `pnpm --filter @geokontrol/core test` — expected: core unit tests pass.
- `pnpm --filter @geokontrol/analysis test` — expected: analysis unit tests pass.
- `pnpm --filter @geokontrol/fuel test` — expected: fuel suite pass.
- `pnpm --filter @geokontrol/worker test` — expected: worker suite pass.
- `pnpm --filter @geokontrol/web test` — expected: web component suite pass.
- `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` — expected: API unit + PostgreSQL integration (migrations down/up) pass against throwaway DB on 55432.
