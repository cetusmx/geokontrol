---
title: 'Viajes no comparables, muestra mínima y cobertura del periodo'
type: feature
ticket: '3'
created: '2026-12-28'
status: done
baseline_revision: '46dffc3bd23e22fa07c62ef98d5475396a9db73a'
route: 'full'
route_source: 'auto'
risk: 'medium'
review: 'quick'
review_source: 'pinned'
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
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/mockups/comparacion-historica-1.html"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/mockups/imprimible-1.html"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E06-REQ-07, E06-REQ-17, E06-REQ-19, E06-REQ-25, E06-REQ-37, E06-REQ-41, E06-REQ-42, E06-REQ-43, E06-REQ-44, E06-REQ-45, E06-REQ-46, E06-REQ-47, E06-REQ-48, E06-REQ-49, E06-REQ-50, E06-REQ-51, E06-REQ-52; INV-9, INV-15

**Problem:** E06-S1/S2 ya exponen gran parte de cobertura, no comparables y estados de muestra, pero faltan garantías de S3: cancelados sin métricas aun con resumen, visibilidad de fuera de periodo y cobertura en flota/unidad/imprimible, anexo imprimible sin truncar en silencio, resumen de cobertura en el panel de no comparables, y pruebas completas de motivos, umbrales configurables, roles y solo lectura de fuentes.

**Approach:** Completar la lógica pura y el builder donde haya brechas (cancelado sin métricas), ajustar panel de no comparables, cobertura/unidad/imprimible con estados crudos y fuera de periodo, y agregar pruebas unitarias de análisis, API unitaria/integración PostgreSQL y web para los 17 requisitos sin cambiar el contrato ni migraciones.

## Boundaries & Constraints

**Always:** INV-9 métrica incompleta marcada y no comparables fuera de totales/promedios/comparaciones sin ceros inventados; INV-15/AD-1 aislamiento por empresa sin columna nueva. Fórmulas A-E06-2, estado de unidad con prioridad `sin_datos_suficientes` → `muestra_insuficiente` → `sin_referencia` → `comparable`, umbral OR configurable en `company_settings.monthly_min_comparable_trips/km` (3/100), fuera de periodo por `operational_date` fuera del mes con `closed_at`/`cancelled_at` dentro, `sin_congelar` no bloquea cierre, todas las unidades del catálogo al cierre, solo carga comparable suma consumo/desvío/tiempo y no arriba, veredicto leído sin recalcular, `(reparto del tramo)` en combustibles.

**Never:** No implementar decisiones de gerencia ni vista trimestral (E06-S4); no tocar fuentes/tablas/datos/API de E02/E03/E04/E05/E07/E08/E09 ni editar migraciones aplicadas; no crear superficie admin de umbrales; no llamar OSRM ni recalcular veredictos/tramos/atribución; no reescribir aserciones funcionales de E06-S1/S2; dejar la historia en `built`, nunca `done`.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|---------------|---------------------------|----------------|
| E06-REQ-42, 41 | Cancelado | Viaje `cancelado` con motivo/hora y resumen presente | Lista aparte `cancelado`, motivo y hora; métricas vacías y sin combustible comparable | No suma en totales ni promedios |
| E06-REQ-43, 44, 45, 46, 19, 49 | Catálogo de motivos | Excluido, incompleto, sin ruta, puntos insuficientes, tiempo incompleto, sin veredicto, resumen pendiente/en cálculo, sin congelar, viaje abierto | `GET /non-comparables` devuelve etiqueta, motivo, detalle, autor/hora de exclusión; counts por motivo; veredicto intacto | Cursor inválido `400 VALIDATION_ERROR fields.cursor`; mes abierto `409` |
| E06-REQ-17 | Fuera de periodo | `operational_date` fuera del mes y cierre/cancelación dentro | Fila `fuera_de_periodo` con fecha original; visible en flota, unidad e imprimible; fuera de totales | N/A |
| E06-REQ-50..52 | Muestra y estados | Umbrales 3/100 por defecto y configurables; 0 viajes; muestra baja sin referencia | `sin_datos_suficientes` y `muestra_insuficiente` con `rawData`, viajes y sin desviación comparable; prioridad del contrato | Sin ceros inventados |
| E06-REQ-25, 48, INV-9 | Cobertura y tramos | Viajes comparables/totales/motivos y tramos abiertos/incompletos | Cobertura y `byReason` en informe/API/panel/imprimible; tramos listados con motivo y `(reparto del tramo)` | Anexo imprimible completo paginado; fallo de carga explícito, nunca truncado silencioso |
| E06-REQ-47 | Solo carga | Viaje comparable sin paradas de entrega | Suma consumo, desvío y tiempo; arribo sin paradas de entrega | No se marca incompleto el arribo por solo carga |
| E06-REQ-07, 49 | Aislamiento y lectura | Dueño/supervisor leen; vendedor/administrador solicitan; cierre y lecturas | Supervisor/dueño `200`; vendedor/administrador `403`; 0 escrituras en fuentes, 0 OSRM, veredictos sin cambio | `403 FORBIDDEN` |

</frozen-after-approval>

## Code Map

- `packages/analysis/src/monthly/classify.ts` — clasificación y catálogo de motivos; conservar prioridad S1 y `emptyTripMetrics`.
- `packages/analysis/src/monthly/aggregate.ts` — `aggregateUnitMonth`, `buildCoverage`, `buildIncompleteSegments`; ya implementa A-E06-2/estados/umbral OR; probar sin reescribir fórmulas.
- `apps/api/src/analysis/monthly/builder.ts` — forzar métricas/combustible vacíos para `cancelado`; resto de cobertura/outOfPeriod/tramos ya presente.
- `apps/api/src/analysis/monthly/reads.ts` — `listMonthlyNonComparables` ya filtra/cursor/counts; no cambiar contrato, cubrir con integración.
- `apps/api/src/analysis/monthly/shared.ts` — mapeos DTO de viaje no comparable, cobertura, tramos y `loadMonthlySettings`.
- `apps/web/src/pages/analisis/comparacion-historica/{NoComparablesPage,components,helpers,InformeMensualPage,ImprimirPage}.tsx` — resumen de cobertura y estados en panel no comparables, cobertura/out-of-period en unidad/flota, estados crudos, anexo imprimible paginado completo, motivo legible de tramos y contador por motivo en imprimible.
- `packages/analysis/test/monthly.test.ts`, `apps/api/test/analysis-monthly-s3.test.ts`, `apps/api/test/integration/e06-analysis-monthly-s3.test.ts`, `apps/web/test/comparacion-historica.test.tsx` — pruebas S3 nuevas sin reescribir aserciones existentes.
- No tocar `infra/migrations/*` (la migración `202612270001` ya cubre columnas/tablas/índices; no hace falta migración nueva), ni rutas/tablas de E08/E04/E05/E07/E02/E09.

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/src/analysis/monthly/builder.ts` — vaciar `metrics`/`fuel` de viajes `cancelado` aunque exista resumen — asegura E06-REQ-42.
- [x] `apps/web/src/pages/analisis/comparacion-historica/{NoComparablesPage,components,helpers,InformeMensualPage,ImprimirPage}.tsx` — completar cobertura/motivos/fuera de periodo/estados crudos/errores con `Reintentar`/anexo imprimible paginado sin truncar — cubre UX E06-S3 e INV-9.
- [x] `packages/analysis/test/monthly.test.ts` — agregar pruebas S3 de clasificación/motivos, cobertura vacía, prioridad/umbral OR/muestra, solo carga, fuera de periodo y tramos incompletos.
- [x] `apps/api/test/analysis-monthly-s3.test.ts` — pruebas unitarias de mapeo de motivos/cancelado/excluido/cobertura/tramos y umbrales configurables.
- [x] `apps/api/test/integration/e06-analysis-monthly-s3.test.ts` — PostgreSQL 18: todos los motivos, filtros, cursor, counts, roles, cobertura, umbrales configurables, `empty`, 0 escrituras en fuentes, 0 OSRM y veredictos intactos.
- [x] `apps/web/test/comparacion-historica.test.tsx` — pruebas S3 de no comparables (carga/error/vacío/cobertura/fuera de periodo/paginación), estados de muestra/raw, cobertura en flota/unidad, imprimible completo y roles.
- [x] Verificación completa, notas de implementación y verificación en este plan, commit en `main`, plan en `built` y ticket/estado en `built`.

**Acceptance Criteria:**
- E06-REQ-41..49: WHEN cierra el mes, the system shall listar cada viaje no comparable con etiqueta/motivo/detalle y datos de exclusión/cancelación, sin sumarlo en totales, promedios ni comparaciones, y leer el veredicto sin recalcular.
- E06-REQ-17, 25, 48: WHEN se consulta el informe o sus vistas, the system shall mostrar cobertura y conteo por motivo, fuera de periodo y tramos incompletos separados con `(reparto del tramo)`.
- E06-REQ-50..52: IF la empresa configura umbrales o la unidad no alcanza muestra / no tiene comparables, THEN el sistema shall mostrar `muestra_insuficiente`/`sin_datos_suficientes` con datos crudos y viajes, sin desviación comparable.
- E06-REQ-07, INV-15: IF un rol no autorizado o petición de lectura/cierre, THEN shall responder `403` y no escribir fuentes ni llamar OSRM.
- E06-REQ-47: WHEN un viaje comparable es solo carga, the system shall sumar consumo/desvío/tiempo y mantener arribo `sin_paradas_de_entrega`.

## Implementation Notes

- **2026-12-28 — Cancelado sin métricas:** `builder.ts` fuerza `emptyTripMetrics()` y `buildTripFuelSnapshot(null, ...)` cuando la clasificación es `cancelado`, aun si existe resumen materializado; se conserva `cancelledAt`/`cancelReason`. También se corrigió `loadMonthlySettings` para no convertir `NULL` de `monthly_min_comparable_km` en `0` y caer al default `100.0` solo con valores ausentes/inválidos.
- **2026-12-28 — Panel no comparables y cobertura:** `NoComparablesPage` muestra cobertura del informe (flota o unidad) con comparables/total/porcentaje, no comparables del periodo y fuera de periodo aparte; estados de carga, vacío y error con `Reintentar`; chips ordenados por catálogo; fallo de la segunda carga (cobertura/tramos) ya no es silencioso y ofrece `Reintentar`. `CoverageCard` incluye línea y enlace de fuera de periodo; la vista de unidad la reutiliza.
- **2026-12-28 — Imprimible y motivos:** `ImprimirPage` agota `nextCursor` sin tope silencioso (tope de seguridad con alerta explícita); `PrintDocument` usa cobertura de la unidad cuando el alcance es unidad, muestra conteo por motivo y fuera de periodo, tabla de anexo completa y no muestra conteo falso `(0)` si el anexo falla. `incompleteSegmentReasonLabel` traduce códigos E04 (`hueco_sin_estimar`, `viaje_incompleto`, etc.) a texto legible y los bloques `muestra_insuficiente` muestran `dato crudo · no comparable`.
- **2026-12-28 — Pruebas:** unitarias `@geokontrol/analysis` (49/49), API S3 unitaria (5/5), integración PostgreSQL S3 nueva (2/2 con los 13 motivos, filtros/cursor/counts, roles, cobertura, umbrales configurables, mes vacío, checksums de 13 tablas fuente, 0 OSRM y veredictos intactos) y web E06 (18/18 dentro de 361/361 totales). La integración S3 usa un mes objetivo con dos meses de ventaja y resúmenes pendientes con `attempts=4`, por lo que es independiente de la hora local. Sin migración nueva: `202612270001` ya cubre todo.

- **2026-12-28 — Parches de revisión bmad-review (adversarial, edge-case-hunter, verification-gap):** se corrigió que el imprimible de unidad con `unitReport=null` cayera al informe de flota (ahora alerta `La unidad no está incluida en este informe.` y botón Imprimir deshabilitado), se omitió la cobertura de unidades de flota en impresión de unidad, el encabezado del anexo usa la cobertura del alcance seleccionado, el resumen de respaldo de no comparables ya no vuelve a sumar fuera de periodo, la paginación imprimible detecta cursor repetido, los conteos impresos agrupan etiquetas repetidas de motivos, la prueba de integración siembra el viaje fuera de periodo como materializado-comparable y verifica checksums también en la lectura de no comparables, y se agregaron pruebas web de cobertura de unidad en panel/imprimible, fallo de cobertura secundario, unidad ausente en imprimible, estados crudos en flota/unidad, orden de chips, vacío filtrado, encabezado `(no disponible)`, textos de motivos y tramos E04. Verificación final: `pnpm -r typecheck` y `pnpm build` OK; web 366/366; API completa 57/57 archivos y 579/579 pruebas contra PostgreSQL 18 desechable NUEVO en 55432 con ciclo de 41 migraciones (cierre 2026-12-28 12:53 local America/Mexico_City).

## Plan Change Log

## Review Triage Log

- Revisión quick 2026-12-28 (6 hallazgos + 1 de redondeo de contrato), todos verificados como reales y corregidos como `patch`:
  - `NoComparablesPage` — resumen mezclaba no comparables totales con `totalTrips` sin fuera de periodo — `medium`, `patch`: resumen usa comparables/total/cobertura del informe + no comparables del periodo + fuera de periodo aparte.
  - `helpers.ts` — `incompleteSegmentReasonLabel` mostraba códigos snake_case de E04 con `detail: null` — `medium`, `patch`: mapeo legible de códigos E04.
  - `PrintDocument` — impresión de unidad usaba conteo por motivo y fuera de periodo de flota — `medium`, `patch`: usa `selectedUnit.coverage` cuando hay unidad.
  - `PrintDocument` — anexo fallido mostraba encabezado `(0, incluye 1 fuera de periodo)` — `medium`, `patch`: encabezado `(no disponible)` en error.
  - Integración S3 — dependía de que el deadline de 72 h del mes previo ya hubiera vencido — `medium`, `patch`: mes objetivo con dos meses de ventaja y cola histórica no diferible.
  - `NoComparablesPage` — fallo de la carga de cobertura/tramos se ocultaba — `medium`, `patch`: alerta de error con `Reintentar`.
  - `helpers.ts` — textos de métricas afectadas diferían del contrato UX — `low`, `patch`: `Métrica afectada incompleta: tiempo, desvío` para sin ruta/evidencia insuficiente.

## Design Notes

- La migración `202612270001` ya contiene `company_settings.monthly_min_comparable_trips/km`, `analysis_monthly_report_trips`, `analysis_monthly_report_segments` y `raw_data`; no se agrega migración.
- El panel de no comparables muestra cobertura del informe (flota o unidad) y fuera de periodo como conteo explícito, manteniendo `GET /api/v1/analysis/monthly/non-comparables` con filtro por un único `reason` del contrato.
- El anexo imprimible pagina hasta agotar `nextCursor`; si se alcanza un tope de seguridad o falla la carga se muestra alerta explícita, nunca una lista silenciosamente recortada.

## Verification

**Commands:**
- `pnpm -r typecheck` — SUCCESS (2026-12-28 ~02:34 local America/Mexico_City, tras parches de revisión)
- `pnpm build` — SUCCESS (2026-12-28 ~02:37-02:38 local)
- `pnpm --filter @geokontrol/analysis test` — SUCCESS, 49/49 pruebas (5 nuevas S3 de clasificación/cobertura/umbral/solo carga/tramos)
- `pnpm --filter @geokontrol/core test` — 68/68; `telemetry` 205/205; `fuel` 18/18; `worker` 122/122; `mobile` 67/67; `web` 361/361 (24 archivos; 5 nuevas S3, final 2026-12-28 02:38-02:39 local)
- API unitarias S3 `analysis-monthly-s3.test.ts` 5/5 e integración aislada `e06-analysis-monthly-s3.test.ts` 2/2 (PostgreSQL 18 desechable en 55432 con ciclo de 41 migraciones)
- PostgreSQL 18 desechable NUEVO en 55432 (contenedor `gktest-pg-e06s3-final2`) + `TEST_DATABASE_URL` — `pnpm --filter @geokontrol/api test` — SUCCESS, 57/57 archivos y 579/579 pruebas con ciclo completo de las 41 migraciones (incluidas migración E06 `202612270001` y las suites S1/S2/S3), inicio 02:39:57 y cierre ~02:47:05 local America/Mexico_City.
- Sin diferidos nuevos en `deferred-work.md`; no se tocaron migraciones aplicadas ni fuentes operativas.
- Verificación de cierre 2026-12-28 12:56-13:06 (America/Mexico_City): typecheck/build OK; core 68/68, telemetry 205/205, analysis 49/49, fuel 18/18, worker 122/122, mobile 67/67, web 366/366; API completa 57/57 archivos y 579/579 pruebas con PostgreSQL 18 desechable NUEVO en 55432 y ciclo de 41 migraciones. Ticket cerrado en done.
