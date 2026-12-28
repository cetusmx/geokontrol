---
title: 'Informe mensual de consumo contra referencia y entre periodos'
type: feature
ticket: '1'
created: '2026-12-27'
status: done
baseline_revision: 'e554cfb'
route: 'full'
route_source: 'auto'
risk: 'high'
review: ''
review_source: 'auto'
lenses_ran: []
review_loop_iteration: 0
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/epic-comparacion-historica.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/prd-epic-comparacion-historica/prd-epic-comparacion-historica.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/ux-epic-comparacion-historica.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/arch-epic-comparacion-historica.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/mockups/comparacion-historica-1.html"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/mockups/imprimible-1.html"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E06-REQ-01, E06-REQ-02, E06-REQ-03, E06-REQ-06, E06-REQ-07, E06-REQ-08, E06-REQ-09, E06-REQ-10, E06-REQ-11, E06-REQ-12, E06-REQ-13, E06-REQ-14, E06-REQ-15, E06-REQ-16, E06-REQ-17, E06-REQ-18, E06-REQ-19, E06-REQ-20, E06-REQ-21, E06-REQ-22, E06-REQ-23, E06-REQ-24, E06-REQ-25, E06-REQ-29, E06-REQ-30, E06-REQ-31, E06-REQ-32, E06-REQ-33, E06-REQ-34, E06-REQ-35, E06-REQ-36, E06-REQ-37, E06-REQ-38, E06-REQ-39, E06-REQ-40, E06-REQ-49, E06-REQ-68, E06-REQ-69, E06-REQ-71; OKR-2, OKR-1; INV-7, INV-9, INV-15

**Problem:** E06 aún no tiene periodo mensual cerrado, informe inmutable de consumo contra referencia y periodos previos, ni lectura/exportación/impresión auditada para dueño y supervisor. E04/E05/E08 ya guardan tramos, reparto, referencias, veredictos y resúmenes que deben leerse sin recalcular.

**Approach:** Agregar la migración reversible `202612270001_analysis_monthly_reports.sql`, lógica pura mensual en `@geokontrol/analysis`, el módulo `apps/api/src/analysis/monthly/` que cierra meses vía endpoint interno bajo advisory locks y sirve los endpoints `/api/v1/analysis/monthly*`, el trabajo de worker `analysis-monthly` y la vista web `/analisis/comparacion-historica/informe` con detalle de unidad, no comparables e impresión auditada.

## Boundaries & Constraints

**Always:** INV-7 consumo como reparto del tramo; INV-9 métrica incompleta marcada y no comparable sin ceros inventados; INV-15/AD-1 sin columna de empresa. Lectura sin recálculo de E04/E05/E07/E08 ni OSRM. Referencia conservada por informe; cierre inmutable; ventana de reconciliación de empresa; estados de unidad `comparable|sin_referencia|muestra_insuficiente|sin_datos_suficientes`; dueño/supervisor leen/exportan/imprimen; vendedor/administrador rechazados.

**Never:** No tocar tablas/datos/API/UI de E02/E03/E04/E05/E07/E08/E09 ni editar migraciones aplicadas. No implementar decisiones de gerencia ni vistas de decisiones/trimestral (E06-S4); no recalcular plan-vs-real, veredictos, tramos, atribución ni comparaciones de E04; no llamar OSRM; no exponer superficie admin de umbrales en `/analisis`.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|---------------|---------------------------|----------------|
| E06-REQ-13,14 | Mes local y pertenencia | Viajes con `operational_date` en `YYYY-MM` local | Mes calendario en `America/Mexico_City`; solo entran viajes con `operational_date` en el mes | N/A |
| E06-REQ-15,16 | Periodo abierto/cierre | Sin reporte cerrado / mes terminado y congelado o ventana vencida | `en_conciliacion` con `report=null`; cierre automático por `analysis-monthly` con `generatedAt` | N/A |
| E06-REQ-17 | Fuera de periodo | `operational_date` fuera del mes con `closed_at`/`cancelled_at` dentro | Listado aparte `fuera_de_periodo`, fuera de totales/promedios | N/A |
| E06-REQ-18,19 | Inmutabilidad y pendientes | Cambio posterior de referencia / viajes sin congelar al vencer ventana | Informe y referencias conservadas; pendientes/sin_congelar no comparables sin bloquear cierre | Triggers rechazan UPDATE/DELETE/TRUNCATE |
| E06-REQ-20,21 | Validación y vacío | Mes inválido/futuro/anterior a retención / mes sin viajes | `400 VALIDATION_ERROR fields.month`; `report.empty=true` con mes solicitado | `400 VALIDATION_ERROR` |
| E06-REQ-22..25,30..34 | Consumo/referencia | Piezas cerradas completas de viajes comparables; sin referencia; tramo incompleto | Consumo Σlitros/Σkm×100 guardado L/100 km y presentado km/L; referencia conservada; desviación firmada; tramo incompleto aparte; atribución «reparto del tramo» | `sin_referencia` incompleto (INV-9) |
| E06-REQ-35..38 | Comparaciones e historial | Informe previo / año anterior / sin referencia o muestra insuficiente | `comparable|no_comparable|sin_comparacion` con motivo; historial de meses cerrados en retención | Sin ceros inventados |
| E06-REQ-01..09 | Roles y solo lectura | dueño/supervisor vs vendedor/administrador | Lectura y selector con activas/inactivas; API `403 FORBIDDEN` a vendedor/administrador; web redirige | `403 FORBIDDEN` |
| E06-REQ-10..12 | Exportación e impresión | CSV y `print-audit` de informe cerrado | CSV mismo snapshot + auditoría previa + headers; impresión `format=impresion`; fallo de auditoría no entrega archivo | `409 MONTHLY_PERIOD_NOT_CLOSED`; 500 sin archivo |
| E06-REQ-68,69,71 | Cobertura y apertura | Unidades con rastreador (OQ-09) y viaje de origen | `unitCoverage`/`has_tracker`; todas las unidades del catálogo; enlace a ficha E08 sin recalcular | N/A |
| E06-OQ-10 / A-E06-3..6 | Fórmulas y supuestos | Agregación mensual, decisión canónica, fuera de periodo, sin congelar, catálogo completo | Fórmulas A-E06-2 y `calculator_version`; `closed_at`/`cancelled_at` para fuera de periodo; `sin_congelar` no bloquea; todas las unidades con `sin_datos_suficientes` si no hay datos | N/A |

</frozen-after-approval>

## Code Map

- `packages/core/src/analysis.ts` — extender con constantes `ANALYSIS_MONTHLY_*`, enums, DTOs Zod y query schemas de E06; reutilizar `computeAnalysisRetention`, `roundSignedMinutes`.
- `packages/core/src/errors.ts` — agregar códigos `MONTHLY_PERIOD_NOT_CLOSED`, `DECISION_*`, `ANALYSIS_UNIT_NOT_FOUND`.
- `packages/analysis/src/monthly/{calendar,classify,aggregate,comparisons,trackers}.ts` — lógica pura mensual; reutilizar `l100kmToKmPerL`, `computeAccumulatedConsumption`, `parseFuelDecimalCents`, `formatFuelDecimalCents`.
- `apps/api/src/analysis/monthly/{shared,reads,builder,export,reconcile,routes}.ts` — validación, lecturas, constructor de snapshot, CSV/print-audit, reconciliación interna con locks `20261228`/`20261229`.
- `apps/api/src/analysis/routes.ts` — registrar rutas E06 sin tocar las de E08.
- `apps/api/src/app.ts` — ya registra `analysisRoutes` sin OSRM; no cambiar.
- `apps/worker/src/jobs/analysis-monthly.ts` + `analysis-monthly-client.ts` + `index.ts`/`daily.ts` — trabajo cada 600 s bajo lock local `20261229`.
- `apps/web/src/App.tsx`, `apps/web/src/lib/api.ts`, `apps/web/src/pages/analisis/comparacion-historica/*` — rutas hijas guard `supervisor/dueno`, flota/unidad (`&unidad=`), no comparables, impresión `/imprimir`, estados y auditoría.
- `infra/migrations/202612270001_analysis_monthly_reports.sql` — tablas, checks, triggers, índices y `down` tolerante.
- `apps/api/test/support/index.ts` — añadir la migración nueva a `MIGRATION_FILES` para el ciclo down/up/down/up.
- Tests: `packages/analysis/test/monthly.test.ts`, `apps/api/test/integration/e06-analysis-monthly-s1.test.ts`, `apps/worker/test/analysis-monthly.test.ts`, `apps/web/test/comparacion-historica.test.tsx`.

## Tasks & Acceptance

**Execution:**
- [ ] Migración E06 reversible con todas las tablas/columnas/triggers/índices del contrato y down tolerante.
- [ ] Constantes, errores, enums y DTOs Zod de E06 en `@geokontrol/core`.
- [ ] Módulo puro mensual en `@geokontrol/analysis` (calendario, clasificación, agregación, comparaciones, rastreadores) con pruebas unitarias.
- [ ] Builder/lectura/export/print/reconcile en `apps/api/src/analysis/monthly/` y rutas E06 bajo `/api/v1/analysis/*`.
- [ ] Worker `analysis-monthly` y cliente interno con pruebas.
- [ ] Web `/analisis/comparacion-historica/informe`, `/no-comparables`, `/imprimir`, `/mes` states y `/api.ts` con pruebas.
- [ ] Integración PostgreSQL 18: ciclo migraciones, roles, cierre, inmutabilidad, export/print, unit/history, no comparables, sin escrituras en fuentes, concurrencia/backoff.

**Acceptance Criteria:**
- REQ-15/16: WHEN falta reporte o termina el mes con viajes congelados/ventana vencida, el sistema shall mostrar `en_conciliacion` sin cifras o cerrar automáticamente con `generatedAt`.
- REQ-18/33: WHEN cambia la referencia vigente después del cierre, el sistema shall conservar las cifras y referencias del informe sin recalcular.
- REQ-20/34/37: IF mes inválido/futuro/fuera de retención, THEN `400 VALIDATION_ERROR fields.month`; IF sin referencia o periodo base no comparable, THEN estado/motivo explícito sin desviación inventada.
- REQ-10/11/12: WHEN dueño o supervisor exporta o imprime un informe cerrado, THEN CSV/impresión usan el snapshot, registran autor/hora/alcance y fallo de auditoría impide entregar CSV.
- REQ-06: IF vendedor o administrador solicita vista/API, THEN rechazo `403 FORBIDDEN` y redirección web.
- REQ-68/69: WHEN cierra el mes, el sistema shall incluir todas las unidades del catálogo con `has_tracker` y cobertura.

## Implementation Notes

- **2026-12-27 — Migración y esquema:** `infra/migrations/202612270001_analysis_monthly_reports.sql` crea las 8 tablas del contrato (incluidas las de decisiones/auditoría para que S4 no migre), columnas propias de `company_settings`, checks, índices y triggers; `down` tolerante con `to_regclass` validado por el ciclo down/up/down/up de `prepareDatabase` sobre base vacía. La columna `scope` perdió su CHECK inline para conservar el constraint nombrado `analysis_manager_decisions_scope_check`; el índice de decisiones usa `status` (el contrato decía `state`, columna inexistente).
- **2026-12-27 — Lógica pura y lectura:** `packages/analysis/src/monthly/*` implementa calendario local, clasificación con catálogo de motivos, agregación A-E06-2 (consumo/reparto del tramo, referencia conservada, desvío, diferencia esperada, arribo), comparaciones con estados y sin ceros inventados, y cobertura de rastreador A-E06-1. El builder lee solo `trips`, `trip_verdicts`, `analysis_trip_summaries`, `fuel_*`, `units`, `device_links`/`devices` y `company_settings`; no lee telemetría cruda ni llama OSRM.
- **2026-12-27 — API/worker/web:** rutas `/api/v1/analysis/monthly*` y reconciliación interna bajo locks `20261228`/`20261229`; builder `REPEATABLE READ`, lote 3, presupuesto 8000 ms, cola con backoff 15/30/60 y deferral histórico 24 h. CSV/impresión auditan antes de responder. Web con `/analisis/comparacion-historica/{informe,no-comparables,imprimir}` y estados de periodo/unidad. Se actualizaron la lista de migraciones de pruebas (`support/index.ts`) y las expectativas de esquema vigente de `infra.test.ts` y `e09-catalogos.test.ts` por la migración aditiva de E06.
- **2026-12-27 — Verificación (hora local America/Mexico_City):** `pnpm -r typecheck` OK; `pnpm build` OK; unitarias `core` 68, `telemetry` 205, `fuel` 18, `analysis` 33, `worker` 122, `mobile` 67, `web` 350; suite completa de API 560/560 contra PostgreSQL 18 desechable nuevo en puerto 55432 con ciclo de migraciones (incluidas las suites de integración de E06 y E09). Fecha/hora local de cierre de pruebas: 2026-12-27 14:32.
- **2026-12-27 — Parches de revisión (lentes adversarial, edge-case-hunter y verification-gap):** se redondeó sin error binario en fronteras (`1.005`), se marcó incompleto el arribo sin paradas medidas, se corrigió la tarjeta «Referencia conservada» para mostrar la referencia y no el consumo, se evitaron ceros inventados en UI/CSV para bloques incompletos, se paginó completo el anexo imprimible con aviso si falla su carga, se usó `flushSync` antes de imprimir, se limpió el estado obsoleto en no comparables, se calculó el deadline histórico con horas/zona del informe cerrado, se corrigió el default de mes cuando `lastClosedMonth` cae fuera de retención, se aseguró el escape CSV, se filtró `attribution_kind='reparto_del_tramo'` y se añadieron pruebas de roles por endpoint, cierre congelado, mes por defecto, mes vacío, auto-descubrimiento, deferral 24 h, backoff 15/30, fallo de auditoría sin CSV y fallback `units_snapshot`. Re-verificación: typecheck/build OK, `analysis` 34, web E06 7, suite completa API **566/566** en PostgreSQL 18 nuevo puerto 55432 (cierre 2026-12-27 15:07).

## Plan Change Log

## Review Triage Log

## Design Notes

- El builder escribe solo tablas `analysis_*` de E06 y lee E02/E04/E05/E07/E08 en una transacción REPEATABLE READ; las lecturas públicas solo consultan tablas E06 y `units`.
- Las tablas de decisiones se crean completas en la migración (contrato) pero sus endpoints/UI pertenecen a E06-S4.
- El CSV de flota emite una fila por unidad; el de unidad agrega columnas de viaje y una fila por viaje del periodo.

## Verification

**Commands:**
- `pnpm -r typecheck` — expected: SUCCESS
- `pnpm build` — expected: SUCCESS
- `pnpm --filter @geokontrol/analysis test` — expected: SUCCESS
- `pnpm --filter @geokontrol/api test` — expected: SUCCESS (con PostgreSQL 18 desechable en 55432 + ciclo migraciones)
- `pnpm --filter @geokontrol/worker test` — expected: SUCCESS
- `pnpm --filter @geokontrol/web test` — expected: SUCCESS
- Verificación de cierre 2026-12-27 15:12-15:21 (America/Mexico_City): typecheck/build OK; core 68/68, telemetry 205/205, analysis 34/34, fuel 18/18, worker 122/122, mobile 67/67, web 350/350; API completa 53/53 archivos y 566/566 pruebas con PostgreSQL 18 desechable NUEVO en 55432 y ciclo de 41 migraciones. Ticket cerrado en done.
