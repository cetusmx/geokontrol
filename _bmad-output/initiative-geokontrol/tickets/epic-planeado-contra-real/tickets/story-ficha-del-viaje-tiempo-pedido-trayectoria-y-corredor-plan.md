---
title: 'Ficha del viaje: tiempo, pedido, trayectoria y corredor'
type: feature
ticket: '1'
created: '2026-12-17'
status: done
baseline_revision: '6a160b8aa1b58b57d3fa66cb2080333dfe9bd0b5'
route: full
route_source: auto
risk: high
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/epic-planeado-contra-real.md
  - _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/prd-epic-planeado-contra-real/prd-epic-planeado-contra-real.md
  - _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/arch-epic-planeado-contra-real.md
  - _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/ux-epic-planeado-contra-real/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/ux-epic-planeado-contra-real/mockups/analisis-1.html
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md
  - _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E08-REQ-01, E08-REQ-02, E08-REQ-03, E08-REQ-04, E08-REQ-05, E08-REQ-06, E08-REQ-07, E08-REQ-08, E08-REQ-09, E08-REQ-10, E08-REQ-12, E08-REQ-13, E08-REQ-14, E08-REQ-15, E08-REQ-16, E08-REQ-17, E08-REQ-18, E08-REQ-19, E08-REQ-20, E08-REQ-21, E08-REQ-22, E08-REQ-23, E08-REQ-24, E08-REQ-25, E08-REQ-26, E08-REQ-27, E08-REQ-28, E08-REQ-29, E08-REQ-30, E08-REQ-31, E08-REQ-32, E08-REQ-33, E08-REQ-34, E08-REQ-35, E08-REQ-36, E08-REQ-42, E08-REQ-43, E08-REQ-45, E08-REQ-46, E08-REQ-47, E08-REQ-48, E08-REQ-49, E08-REQ-55, E08-REQ-56, E08-REQ-57, E08-REQ-58, E08-REQ-59, E08-REQ-60, E08-REQ-63, E08-REQ-64, E08-REQ-65, E08-REQ-66, E08-REQ-67; OKR-1; INV-9, INV-10, INV-15

**Problem:** No existe el módulo de análisis ni su resumen materializado; dueño y supervisor no pueden consultar un viaje pasado cerrado sin reprocesar historia y el contrato E08 exige la base de `análisis` para 8.2/8.3/E06.

**Approach:** Agregar `@geokontrol/analysis` puro y la migración reversible de `analysis_trip_summaries` con triggers de encolado; construir el resumen al cerrar/backfill desde `apps/api` con reconciliador single-flight y trabajo de worker; exponer `GET /analysis/trips` y `/analysis/trips/:id` en solo lectura con roles dueño/supervisor; agregar `/analisis/planeado-contra-real` en web con lista/jornada, ficha y mapa según contrato/UX.

## Boundaries & Constraints

**Always:** `INV-9` métrica incompleta marcada y no comparable; `INV-10` ruta planeada solo lectura; `INV-15` límite por despliegue sin columna de empresa. E08 solo escribe `analysis_trip_summaries`; no modifica fuentes ni llama a OSRM; la lectura nunca calcula ni crea resúmenes; `dueño`/`supervisor` solo lectura, `vendedor`/`administrador` 403 y redirección web; diferencia esperada nunca se rotula desvío; arribo es primera entrada de geocerca de E05; evidencia E03 opcional nula no marca incompleto.

**Never:** Bloque `fuel` completo (historia 8.2: completitud/motivos/estados finos y UI completa de combustible), reconciliación/congelamiento por componentes y API por rango `GET /analysis/summaries` para E06 (historia 8.3), ruta positiva de E03 (sin contrato), marcar la historia `done` sin fixture real de E07 Fase 1 y verificación punta a punta, tocar migraciones aplicadas o contratos E02/E04/E05.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E08-REQ-01..06 | Roles y solo lectura | Sesiones dueño/supervisor/vendedor/administrador | Dueño y supervisor leen lista/ficha; vendedor/admin 403; web redirige a su inicio; sin escrituras públicas | 401/403; sin acciones de edición |
| E08-REQ-07..13,63..66 | Lista, jornada y fechas | sin filtros, rango, jornada, fecha inválida/futura/fuera retención, viaje inexistente/abierto, vacío | Ventana hoy−6..hoy por `operational_date`; filtros/retention/today; vacío con filtros; 404 TRIP_NOT_FOUND; 409 TRIP_NOT_PAST | 400 VALIDATION_ERROR con `fields` |
| E08-REQ-14..22 | Tiempo | viaje cerrado, faltantes, `closed_at<started_at`, cierre manual/automático | Plan vigente vs `started_at`/`closed_at`, diferencias firmadas y segundos, «diferencia esperada», sin `created_at` ni desglose | Incompleto con motivos |
| E08-REQ-23..30,67 | Paradas y pedidos | paradas entrega/apoyo, sin arribo/ETA, E03 ausente | ETA vs primera entrada E05, pedidos con folio/estado, `deliveryEvent:null`, paradas especiales aparte | incompleto/no comparable |
| E08-REQ-31..36 | Corredor | ruta ausente, 0/1 punto preferido válido, punto aislado fuera, salida sostenida | Regla E05/histéresis 2 o 5 min, distancia/tiempo fuera, separado de tiempo esperado | incompleto con motivo |
| E08-REQ-42,43,45 | Veredicto | guardado completo/incompleto/sin veredicto | Copia sin recalcular; incompleto propaga no comparable | motivos legibles |
| E08-REQ-46..49,55..60 | Resumen materializado | cierre, backfill, consulta sin fila/pendiente/en_calculo/listo | Tabla + triggers + reconciliador; lectura solo fila; pendiente sin calcular | estados `pendiente/en_calculo/listo` |
| INV-9,INV-10,INV-15 | Invariantes | fuentes congeladas/lectura | Solo `SELECT` fuentes y `INSERT/UPDATE` resumen; sin empresa | compuerta E07 bloquea `done` |

</frozen-after-approval>

## Code Map

- `packages/core/src/{analysis.ts,errors.ts,index.ts}` — DTOs Zod/tipos `Analysis*`, constantes `ANALYSIS_*`, retención/redondeo y error `TRIP_NOT_PAST`.
- `packages/analysis/` — paquete puro nuevo: `compareTripTime`, `compareStopArrivals`, `evaluateCorridorDeviation`, `shapeFuelAttribution`, `buildVerdictBlock`, `assembleSummary`.
- `infra/migrations/202612170001_analysis_trip_summaries.sql` — tabla, índices parciales, `analysis_request_summary` y cinco triggers de encolado reversibles; registrar en `apps/api/test/support/index.ts`.
- `apps/api/src/analysis/` — `shared.ts` (fechas/mapeo), `list.ts`, `detail.ts`, `builder.ts`, `reconcile.ts`, `routes.ts`; registrar en `apps/api/src/app.ts` y `apps/api/package.json`.
- `apps/worker/src/{analysis-reconcile-client.ts,jobs/analysis-reconcile.ts,daily.ts,index.ts}` — cliente interno, trabajo cada 60 s bajo lock local `20261222`, export e integración.
- `apps/web/src/App.tsx`, `apps/web/src/lib/api.ts`, `apps/web/src/pages/analisis/` — guard `/analisis` dueño/supervisor, redirección a `planeado-contra-real`, métodos `getAnalysisTrips/getAnalysisTrip/getTripTrack`, pantalla solo lectura con filtros, lista, ficha, mapa e estados.
- `apps/api/test/analysis*.test.ts`, `apps/api/test/integration/e08-analysis-s1.test.ts`, `packages/analysis/test/*`, `apps/worker/test/analysis-reconcile.test.ts`, `apps/web/test/analisis.test.tsx` — pruebas unitarias/integración/UI.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/analysis.ts` — DTOs, constantes y helpers de fecha/retención — contrato compartido.
- [x] `packages/analysis/src/*.ts` — lógica pura de tiempo/paradas/corredor/veredicto/combustible base/ensamblado con geometría y preferencia de E05 — cálculo backend sin reproceso.
- [x] `infra/migrations/202612170001_analysis_trip_summaries.sql` — tabla, índices, función y triggers reversibles — generación al cerrar y actualización por señales.
- [x] `apps/api/src/analysis/*.ts` + `app.ts` — list/ficha/reconcile/build/backfill, roles y errores — API de lectura y generación.
- [x] `apps/worker/src/*` — trabajo `analysis-reconcile` cada 60 s con token interno — backfill y reconciliación continua.
- [x] `apps/web/src/*` — guard, ruta, vista Planeado contra real y pruebas de estados/roles — UX solo lectura.
- [x] `apps/api/test/**`, `packages/*/test/**`, `apps/worker/test/**`, `apps/web/test/**` — dobles e integración PostgreSQL; compuerta E07 documentada en `built`.

**Acceptance Criteria:**
- REQ-01..06: WHEN dueño o supervisor abren `/analisis/planeado-contra-real` o la API, el sistema shall mostrar/responder solo lectura; vendedor/administrador reciben 403 y redirección; no hay endpoints públicos de escritura.
- REQ-07..13,63..66: WHEN se consulta lista/jornada, el sistema shall filtrar por `operational_date` en `America/Mexico_City`, validar fechas/retención/cursor, devolver vacío con filtros y responder 404/409/400 según contrato.
- REQ-14..22: WHEN se abre un viaje cerrado, el sistema shall mostrar tiempo planeado vs real desde la ruta vigente y `started_at`/`closed_at`, diferencia esperada firmada y origen del cierre, marcando incompleto por faltantes.
- REQ-23..30,67: WHEN hay paradas, el sistema shall mostrar ETA vs primera entrada E05, pedidos con folio/estado, evidencia E03 opcional nula y paradas especiales aparte, marcando incompletos.
- REQ-31..36: WHEN se evalúa el corredor, el sistema shall reutilizar geometría/preferencia/histéresis E05 y separar el desvío geométrico de la diferencia esperada.
- REQ-42,43,45: WHEN hay veredicto guardado, el sistema shall copiarlo sin recalcularlo y propagar incompleto/no comparable.
- REQ-46..49,55..60: WHEN un viaje cierra o corre el backfill, el sistema shall materializar el resumen y servir la ficha sin recalcular; sin fila mostrará «resumen pendiente».
- Compuerta: la historia permanece `built` sin fixture real de E07 Fase 1; `done` queda bloqueado hasta la verificación punta a punta sobre esa traza.

## Design Notes

- La lógica pura no importa `pg` ni Fastify; el builder en `apps/api` hace `SELECT` de fuentes en `REPEATABLE READ READ ONLY` y escribe solo `analysis_trip_summaries`.
- `content` JSONB guarda el resumen sin `fuel`; `fuel` JSONB guarda el bloque de combustible separado. La lectura compone `AnalysisSummaryPayload` y `map` desde la versión de ruta registrada en `inputs.routeVersionId`.
- Los triggers solo encolan `pendiente` con `request_version+1`; una fila con ambos componentes congelados no se toca. El reconciliador reclama con lock de sesión 20261221, lote 20 y presupuesto 8000 ms.
- Sin E03 los pedidos llevan `deliveryEvent: null`; sin ruta el mapa devuelve `plannedRoute: null`; sin puntos válidos el desvío queda incompleto con motivo.

## Verification

**Commands:**
- `pnpm -r typecheck` — expected: all packages pass.
- `pnpm build` — expected: all packages build.
- `pnpm test` — expected: all suites pass.
- `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` - expected: API unit + PostgreSQL integration pass against throwaway DB on port 55432.

## Implementation Notes

- Construida la base de E08-S1: `@geokontrol/analysis` puro, migración reversible `202612170001_analysis_trip_summaries.sql`, módulo `apps/api/src/analysis` (lista/ficha/reconcile/backfill), trabajo `analysis-reconcile` en worker y vista `/analisis/planeado-contra-real` solo lectura.
- El resumen se materializa en `analysis_trip_summaries` al cerrar/cancelar vía triggers y en el ciclo interno; `GET /api/v1/analysis/trips/:id` solo lee la fila y devuelve pendiente/en_cálculo sin calcular.
- `fuel` queda con copia base de E04 (con/sin atribución, en cálculo, tramo abierto); el detalle completo de combustible es de 8.2. La reconciliación/congelamiento por componentes y la API por rango para E06 son de 8.3.
- Compuerta dura: la historia queda en `built`; no pasa a `done` hasta el fixture de la traza real de E07 Fase 1 y la verificación de punta a punta sobre esa traza.
- Verificación 2026-12-17: `pnpm -r typecheck` OK; `pnpm build` OK; `TEST_DATABASE_URL=...55432 pnpm test` OK de 15:34:08 a 15:44:52 (core 27, telemetry 200, analysis 9, fuel 18, api 388 con PostgreSQL, worker 74, web 252).
- Parches críticos de `bmad-review` aplicados: triggers de análisis solo para viajes terminales, preservación de `content`/`fuel` congelados y upsert de persistencia, fallo con guarda de versión y tope de intentos, `APP_TIMEZONE` en reconcile interno, detección de recálculo de combustible sin pieza, ancho de corredor nulo incompleto, histéresis única desde E05, detalle tolerante a JSON corrupto y ruta ligada al viaje, carrera de trayectoria y encuadre de paradas corregidos en web, y pruebas de regresión ampliadas. Re-verificación 16:14:09–16:24:50: core 27, telemetry 200, analysis 11, fuel 18, api 390 con PostgreSQL, worker 74, web 252; `pnpm -r typecheck` y `pnpm build` OK.
- Compuerta de traza real cumplida 2026-12-26: se agregó `packages/analysis/test/fixtures/e07/traza-real-V1-v1.json` (viaje real `01a2b599-db98-785a-9cc8-5c4a5a80c6cc` de U-01 cerrado 2026-12-27T04:43:06.374Z, veredicto completo cobertura 1.0000, export id `01a2b5d4-2583-7eeb-ac36-e2e3d6dbad1f`, SHA-256 `37be1e145e7c0641e407a97ceea69d1088f5902a6d807e2b348f73d4d8c27181`); `e08-analysis-trace-fixture.test.ts` ya no se omite y pasó en la suite completa de API contra PostgreSQL 18 desechable NUEVO en 55432 con ciclo de 40 migraciones: 52/52 archivos y 552/552 pruebas; typecheck/build OK; core 68/68, telemetry 205/205, analysis 19/19, fuel 18/18, worker 117/117, mobile 67/67, web 343/343 (2026-12-26 22:51-23:03 locales).
