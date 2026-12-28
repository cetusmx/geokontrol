---
title: 'Desvío y tiempos de entrega en la comparación mensual'
type: feature
ticket: '2'
created: '2026-12-27'
status: done
baseline_revision: '4759899'
route: 'full'
route_source: 'auto'
risk: 'medium'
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
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/mockups/comparacion-historica-1.html"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E06-REQ-07, E06-REQ-08, E06-REQ-22, E06-REQ-24, E06-REQ-26, E06-REQ-27, E06-REQ-28, E06-REQ-29, E06-REQ-30, E06-REQ-31, E06-REQ-39, E06-REQ-40, E06-REQ-71; OKR-1; INV-7, INV-9, INV-15

**Problem:** E06-S1 dejó el esqueleto mensual y parte de los bloques, pero desvío, diferencia esperada de tiempo y arribo no están cerrados con la fórmula A-E06-2 completa, estados `complete/comparable/reasons` excluyentes (`INV-9`), comparaciones consistentes ni UI que distinga ceros válidos de bloques incompletos, solo carga y comparaciones no comparables. Falta además verificarlo sin escrituras en fuentes, sin OSRM y con el enlace de origen a `E08`.

**Approach:** Completar la agregación pura mensual de `@geokontrol/analysis` y sus comparaciones (desvío, tiempo y arribo), profundizar la exposición API ya contratada sin recalcular ni cambiar `E08`, y ajustar la vista web de unidad y flota (estados, etiquetas y `Abrir viaje`). Añadir pruebas unitarias de análisis, unidad API/DTOs, integración PostgreSQL 18 y web.

## Boundaries & Constraints

**Always:** INV-7 atribución siempre «(reparto del tramo)»; INV-9 cada bloque con `complete`/`comparable`/motivos, incompletos fuera de totales/promedios/comparaciones y sin ceros inventados; INV-15/AD-1 sin columna de empresa. Fórmulas A-E06-2/E06-OQ-10: desvío sumas y promedios (`timeOutsideMinutesTotal` redondeado desde segundos totales, promedio desde minutos totales), tiempo `totalDiffSeconds`/minutos y promedio firmados con etiqueta «diferencia esperada» separada de «desvío», arribo promedio firmado por parada medida con `measuredOrders` de contexto y `sin_paradas_de_entrega` cuando aplique. Lectura de `analysis_trip_summaries` y de reportes cerrados sin recalcular telemetría, ruta, veredicto, tramo ni atribución; sin OSRM. Mantener firmas y pruebas de E06-S1.

**Never:** No tocar tablas/datos/API/UI de E02/E03/E04/E05/E07/E08/E09 ni editar migraciones aplicadas. No implementar decisiones de gerencia ni vista trimestral (E06-S4), ni profundizar no comparables/muestra de E06-S3 salvo ajustes mínimos. No cambiar la API ni el contrato de E08; el enlace usa la ficha existente. No marcar la historia `done`: dejarla en `built`.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|---------------|---------------------------|----------------|
| E06-REQ-26, INV-9 | Desvío completo/cero válido | Viajes comparables con corredor `complete=true`, incluso salidas/distancia/tiempo en 0 | Sumas totales, promedios A-E06-2, `complete=true`, `comparable=true`, cero válido «Sin desvío sostenido» | Sin viajes comparables o corredor incompleto: `complete=false`, `comparable=false`, motivo `desvio_incompleto` |
| E06-REQ-27, INV-9 | Diferencia esperada | Viajes comparables con `totalDiffSeconds` firmados; base anterior y año anterior | `totalDiffMinutes` y `averageDiffMinutes` redondeados medio lejos de cero; etiqueta «diferencia esperada», nunca desvío; comparaciones con delta firmado | Sin tiempo completo: bloque y comparación `no_comparable` con motivo `tiempo_incompleto`/`metrica_incompleta` |
| E06-REQ-28, E06-REQ-47 | Arribo y solo carga | Viajes con paradas medidas/excluidas; viaje comparable solo de carga | Promedio por parada medida, `measuredOrders` de paradas medidas, `excludedStops`; solo carga suma consumo/desvío/tiempo y no aporta arribo (`sin_paradas_de_entrega`) | Paradas sin ETA/arribo fuera del agregado y bloque `complete=false`; comparación `no_comparable` |
| E06-REQ-22..31, INV-7 | Sin recálculo ni OSRM | Cierre mensual y lecturas públicas con fuentes congeladas | Valores salen de `analysis_trip_summaries`/reportes E06; reparto del tramo en viajes; 0 escrituras a fuentes y 0 llamadas OSRM | N/A |
| E06-REQ-35..37 | Comparaciones entre periodos | Mes anterior y mismo mes del año anterior comparables/no comparables/ausentes | `comparable` con deltas, `no_comparable` con motivo, `sin_comparacion` `sin_informe`/`fuera_de_retencion`; nunca ceros inventados | Base incompleta o sin paradas: `no_comparable` con motivo |
| E06-REQ-39, E06-REQ-40, E06-REQ-71, OKR-1 | Web unidad/flota y origen | Bloques completos/incompletos, solo carga, cero válido y enlace «Abrir viaje» | Estados textuales (sin desvío/sostenido/incompleto/no comparable/sin paradas), etiquetas separadas y enlace `/analisis/planeado-contra-real?modo=lista&unitId&from&to&trip` | Sin acciones operativas; `E08` abre ficha sin recalcular |

</frozen-after-approval>

## Code Map

- `packages/analysis/src/monthly/aggregate.ts` — agregación pura de los bloques `deviation`, `expectedTime`, `arrival` y `aggregateFleetContext`; corregir promedio de tiempo fuera y excluir métricas incompletas de sumas/promedios.
- `packages/analysis/src/monthly/comparisons.ts` — comparaciones de los tres bloques contra mes anterior y año anterior con estados/motivos consistentes (`INV-9`).
- `apps/api/src/analysis/monthly/shared.ts`, `reads.ts`, `builder.ts` — ya exponen bloques/comparaciones y viajes; revisar mapeo DTO y mantener lectura sin recálculo. No cambiar contrato de `E08`.
- `apps/web/src/pages/analisis/comparacion-historica/components.tsx`, `helpers.ts` — bloques de unidad, tabla de flota, tabla de viajes y vista imprimible con estados de completitud, etiquetas y enlace profundo.
- Tests: `packages/analysis/test/monthly.test.ts` (ampliar S2), `apps/api/test/analysis-monthly-s2.test.ts` (DTOs), `apps/api/test/integration/e06-analysis-monthly-s2.test.ts` (PostgreSQL), `apps/web/test/comparacion-historica.test.tsx` (estados/enlace).
- No tocar `infra/migrations/*` (no se requiere migración nueva), ni `apps/api/src/analysis/{builder,detail,list,routes}.ts` de E08, ni tablas/fuentes de otras épicas.

## Tasks & Acceptance

**Execution:**
- [x] `packages/analysis/src/monthly/aggregate.ts` — cerrar fórmulas A-E06-2 de desvío/tiempo/arribo, completitud, solo carga y flota — asegura INV-9 y ceros válidos.
- [x] `packages/analysis/src/monthly/comparisons.ts` — alinear estados/motivos de comparación de los tres bloques — evita comparar bloques incompletos o no comparables.
- [x] `apps/web/src/pages/analisis/comparacion-historica/{components,helpers}.tsx` — estados completos/incompletos/no comparables/sin paradas, `measuredOrders`, etiqueta separada «Diferencia esperada» y enlace «Abrir viaje» — cubre UX E06-S2.
- [x] `packages/analysis/test/monthly.test.ts` — pruebas unitarias de desvío/tiempo/arribo, ceros válidos, incompletos, solo carga, etiqueta y comparaciones — fija la fórmula.
- [x] `apps/api/test/analysis-monthly-s2.test.ts` — pruebas DTO/mapeo de bloques, comparaciones, métricas de viaje y reparto — valida API unitaria.
- [x] `apps/api/test/integration/e06-analysis-monthly-s2.test.ts` — prueba PostgreSQL de bloques/comparaciones, INV-9, 0 escrituras en fuentes, 0 OSRM y viaje de origen E08 — valida cierre e integración.
- [x] `apps/web/test/comparacion-historica.test.tsx` — pruebas de estados de unidad/flota, solo carga y deep link `E08` — valida UX.
- [x] Verificación completa, notas en plan y `deferred-work.md` si aplica, commit en `main` y plan en `built`.

**Acceptance Criteria:**
- REQ-26/27/28: WHEN el mes cierra con viajes comparables, the system shall exponer desvío sostenido, diferencia esperada y arribo desde el resumen materializado, cada uno con `complete`/`comparable`/`reasons` y comparaciones.
- REQ-29/INV-7: WHEN se cierra o consulta el informe, the system shall no escribir fuentes de otras épicas ni llamar OSRM, y shall mostrar el combustible por viaje como «(reparto del tramo)».
- INV-9/REQ-47: IF un bloque está incompleto o un viaje solo de carga no tiene paradas, THEN el bloque shall marcarse no comparable/incompleto con motivo, excluirse de comparaciones y no inventar ceros.
- REQ-39/40/71: WHEN dueño o supervisor abren unidad/flota, the system shall mostrar los estados y «Abrir viaje» enlazando a la ficha E08 existente con `modo=lista&unitId&from&to&trip`.

## Implementation Notes

- **2026-12-27 — Agregación pura (A-E06-2, INV-9):** `aggregateDeviationBlock` excluye viajes comparables con corredor incompleto de sumas/promedios y marca `desvio_incompleto`; `aggregateExpectedTimeBlock` hace lo propio con tiempo incompleto (`tiempo_incompleto`). El promedio de tiempo fuera usa `roundSignedValue(timeOutsideMinutesTotal / measuredTrips, 0)` (minutos totales redondeados, no segundos) como pide A-E06-2. `aggregateArrivalBlock` cuenta paradas medidas y `measuredOrders` como contexto, excluye paradas sin ETA/arribo, marca `arribo_incompleto` si `excludedStops > 0` o el viaje trae arribo incompleto, y devuelve `sin_paradas_de_entrega` cuando los comparables son solo carga. `aggregateFleetContext` separa `measuredTrips` de desvío y tiempo completos. Las comparaciones de los tres bloques exigen bloque actual completo/comparable además de la base; un bloque incompleto queda `no_comparable` con `metrica_incompleta` (o `sin_paradas_de_entrega`) y delta nulo.
- **2026-12-27 — Web unidad/flota:** los bloques de unidad muestran píldoras `incompleto`, `no comparable`, `sin datos suficientes`, `sin paradas de entrega`, motivos legibles, promedios y `measuredOrders`; la tabla de flota y el imprimible muestran los tres bloques con los mismos estados, promedios y comparaciones; la tabla de viajes marca `incompleto · no comparable`, `Sin paradas de entrega` en solo carga y conserva `Abrir viaje` con `/analisis/planeado-contra-real?modo=lista&unitId&from&to&trip`. Etiqueta «Diferencia esperada» separada de «Desvío sostenido»; no se agregaron acciones operativas ni migraciones (no hizo falta migración nueva).
- **2026-12-27 — API y pruebas:** sin cambios de contrato ni de endpoints; `MonthlyUnitSummary`/`MonthlyUnitReport` y viajes ya exponían los bloques y el reparto del tramo. Nuevas pruebas: `packages/analysis/test/monthly.test.ts` (8 casos S2), `apps/api/test/analysis-monthly-s2.test.ts` (4 DTO/mapeo), `apps/api/test/integration/e06-analysis-monthly-s2.test.ts` (bloques/comparaciones, INV-9, viaje solo carga, ceros válidos, 0 escrituras en 13 tablas fuente por hash, 0 llamadas OSRM y lectura de origen E08 fuera de la ventana de 7 días) y 4 casos web. Se mantuvieron las pruebas y firmas de E06-S1.
- **2026-12-27 — Hallazgos:** (1) el promedio de tiempo fuera del corredor se redondea desde `timeOutsideMinutesTotal` (minutos ya redondeados) y no desde segundos; (2) la comparación de tiempo/arribo de S1 no verificaba `current.comparable`, permitiendo comparar un bloque de unidad no comparable; quedó alineada; (3) un fallo de timeout aislado de `e04-fuel-reference-overview.test.ts` ocurrió una vez bajo carga y pasó al repetirse; la corrida completa final en base nueva quedó verde. Sin diferidos nuevos en `deferred-work.md`.
- **2026-12-27 — Parches de revisión (lentes adversarial, edge-case-hunter y verification-gap):** se corrigió que una unidad `sin_referencia` perdiera desvío/tiempo/arribo completos y sus comparaciones (esos bloques no dependen de la referencia de consumo; `comparable` queda verdadero con muestra suficiente y bloque completo, sin motivo `sin_referencia`); se corrigió la comparación de arribo para no reportar `sin_paradas_de_entrega` cuando existen paradas pero todas quedaron excluidas (`metrica_incompleta`); se manejó arribo con métricas ausentes como incompleto y se actualizó la UI de arribo para mostrar `sin datos suficientes` en vez de `incompleto`, mensajes correctos en bloques parciales, singular `1 viaje de solo carga`, `sin datos suficientes` en imprimible, bloques de viaje con `complete` nulo como incompletos, todos los motivos en el texto de bloque, fallback legible de motivos de comparación y fallback a la columna `comparisons` del informe. Se añadieron pruebas de regresión para `sin_referencia`, arribo con todas las paradas excluidas, promedio/total de tiempo de flota y estados web. Re-verificación: typecheck/build OK (17:10), `analysis` 44/44, API unit S2 5/5, web E06 13/13 y E06-S1+S2 integración PostgreSQL 15/15 contra PostgreSQL 18 nuevo en 55432 con ciclo de 41 migraciones (cierre 17:11). No se cambió el contrato DTO ni la versión de calculadora: las fórmulas implementadas son las ya aprobadas en A-E06-2.

## Plan Change Log

## Review Triage Log

## Design Notes

- El bloque `arrival` conserva las paradas medidas como agregado parcial aunque `excludedStops > 0` (las paradas sin ETA/arribo quedan fuera), pero marca `complete=false` y `comparable=false` y las comparaciones pasan a `no_comparable`.
- Las comparaciones de los tres bloques exigen bloque actual completo y comparable en la unidad, además de la base comparable; los deltas solo se emiten en estado `comparable`.
- No se añade migración: los DTOs JSONB de E06-S1 ya tienen los campos del contrato.

## Verification

**Commands:**
- `pnpm -r typecheck` — SUCCESS (2026-12-27 16:00 local America/Mexico_City)
- `pnpm build` — SUCCESS (2026-12-27 16:01 local)
- `pnpm --filter @geokontrol/analysis test` — SUCCESS, 42/42 pruebas (8 nuevas S2)
- `pnpm --filter @geokontrol/core test` — 68/68; `telemetry` 205/205; `fuel` 18/18; `worker` 122/122; `mobile` 67/67; `web` 354/354 (4 nuevas S2)
- PostgreSQL 18 desechable NUEVO en 55432 (contenedor `gktest-pg-e06s2-final2`) + `TEST_DATABASE_URL` — `pnpm --filter @geokontrol/api test` — SUCCESS, 55/55 archivos y 571/571 pruebas con ciclo completo de las 41 migraciones (incluida la migración E06 `202612270001` y la integración S2 nueva), cierre 2026-12-27 16:21 local America/Mexico_City. La prueba S2 de integración también se ejecutó verde en aislado.
- Parches de revisión 2026-12-27 17:08-17:11 local: `pnpm -r typecheck` OK; `pnpm build` OK; `analysis` 44/44; `api` unit S2 5/5; `web` E06 13/13; integración PostgreSQL 18 nueva en 55432 `e06-analysis-monthly-s1.test.ts` + `e06-analysis-monthly-s2.test.ts` 15/15 con ciclo de 41 migraciones.
- Verificación de cierre 2026-12-28 01:08-01:22 (America/Mexico_City): typecheck/build OK; core 68/68, telemetry 205/205, analysis 44/44, fuel 18/18, worker 122/122, mobile 67/67, web 356/356; API completa 55/55 archivos y 572/572 pruebas con PostgreSQL 18 desechable NUEVO en 55432 y ciclo de 41 migraciones. Ticket cerrado en done.
