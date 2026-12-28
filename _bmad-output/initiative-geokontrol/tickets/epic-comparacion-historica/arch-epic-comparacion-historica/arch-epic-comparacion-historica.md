---
title: "E06: Comparación histórica — Diseño Técnico de Épica"
template: arch-epic
label: "Epic Technical Design"
version: 1.0.0
category: delivery
status: final
created: "2026-12-27"
updated: "2026-12-27"
sources:
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/epic-comparacion-historica.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/prd-epic-comparacion-historica/prd-epic-comparacion-historica.md (v1.0.0, 71 requisitos)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/ux-epic-comparacion-historica.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md (AD-1, AD-6, AD-10, AD-14, AD-52, AD-55, AD-67, Contract Index)"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/contract.yaml v1.1.0"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml v1.2.0"
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml v1.0.0"
  - "_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/contract.yaml v1.3.0"
  - "apps/api/src/analysis/*, apps/api/src/fuel/*, apps/api/src/app.ts, apps/api/src/db.ts"
  - "apps/worker/src/index.ts, apps/worker/src/jobs/analysis-reconcile.ts, apps/worker/src/jobs/fuel-reconcile.ts"
  - "packages/analysis/src/*, packages/fuel/src/*, packages/telemetry/src/verdict.ts, packages/core/src/analysis.ts, errors.ts, roles.ts"
  - "infra/migrations/ (última aplicada 202612280001; 42 migraciones)"
  - "docs/decisions/adr-resumen-materializado-planeado-contra-real-y-congelamiento-por-componentes.md"
  - "docs/decisions/adr-comparacion-combustible-versionada.md"
  - "docs/decisions/adr-reparto-combustible-en-centesimas.md"
---

# E06: Comparación histórica — Diseño Técnico de Épica

## Table of Contents

- [Context and inherited spine](#context-and-inherited-spine) — alcance, bandas, invariantes, decisiones cerradas y huecos UX
- [Codebase grounding](#codebase-grounding) — módulos reales, fuentes existentes y hallazgos
- [Story seam contracts](#story-seam-contracts) — `/api/v1/analysis/monthly/*`, `/decisions*`, DTOs, errores y roles
- [Data schema and migrations](#data-schema-and-migrations) — migración propuesta `202612270001`, tablas, triggers e índices
- [Component and state flows](#component-and-state-flows) — cierre mensual, decisiones, medición y lectura
- [Monthly aggregation formulas and comparability](#monthly-aggregation-formulas-and-comparability) — propuesta `E06-OQ-10` y `E06-OQ-09`
- [AI and probabilistic boundaries](#ai-and-probabilistic-boundaries) — no aplica
- [Requirement coverage 71/71](#requirement-coverage-7171) — matriz de requisitos e invariantes
- [Invariants and decisions](#invariants-and-decisions) — decisiones locales `AD-96` a `AD-105`
- [Stack](#stack) — sin dependencias externas nuevas
- [Spine impact and deferred](#spine-impact-and-deferred) — enmiendas a espina y PRD padre, diferidos
- [Risks, gates and test plan](#risks-gates-and-test-plan) — riesgos, compuertas y plan de pruebas
- [Open questions](#open-questions) — `E06-OQ-09` y `E06-OQ-10` con propuesta y decisión del dueño

## Context and inherited spine

- **Documentos rectores:** [Ticket de E06](../epic-comparacion-historica.md) · [PRD de épica v1.0.0](../prd-epic-comparacion-historica/prd-epic-comparacion-historica.md) (final, 71 requisitos `E06-REQ-01`..`E06-REQ-71`) · [UX de épica](../ux-epic-comparacion-historica/ux-epic-comparacion-historica.md) · [EXPERIENCE de E06](../ux-epic-comparacion-historica/EXPERIENCE.md) · [PRD de la iniciativa](../../../prd-geokontrol/prd-geokontrol.md) · [Espina de arquitectura](../../../arch-spine-geokontrol/arch-spine-geokontrol.md).
- **Contrato legible por máquina:** [contract.yaml](contract.yaml) (v1.0.0). Todos los errores usan el sobre único `{ code, message, fields? }` de `apps/api/src/app.ts`.
- **Capacidad cubierta:** comparación histórica entre periodos y unidades contra referencia (`CAP-8`). **OKR que mueve:** `OKR-2 / KR-2.1` (informe mensual automático de consumo por unidad con fecha/hora de generación; `Passable` una unidad y un mes, `Good` todas las unidades con rastreador, `Excellent` todas las unidades/meses con atribución por viaje), `OKR-2 / KR-2.2` (registro trimestral de decisiones de gerencia con métrica nombrada y efecto antes/después sostenido dos periodos) y `OKR-1 / KR-1.1` como consumidor (abrir periodo y viaje de origen sin recalcular).
- **Historias que el diseño debe sostener:** `E06-S1` informe mensual de consumo, referencia y comparaciones; `E06-S2` desvío y tiempos de entrega; `E06-S3` viajes no comparables, muestra mínima y cobertura; `E06-S4` decisiones de gerencia y medición trimestral. Ninguna historia se crea en esta pasada.
- **Invariantes vinculantes:** consumo como reparto (`INV-7`), métrica incompleta marcada (`INV-9`), aislamiento por empresa (`INV-15`, por `AD-1`). Como lectura de datos escritos también rigen fuente declarada (`INV-1`), hora por fuente (`INV-2`), arribo como evidencia (`INV-4`), cierre trazable (`INV-5`), puntos atrasados sin ruido (`INV-6`), ruta planeada intacta (`INV-10`), ruteo solo backend (`INV-11`), ETA en backend (`INV-13`), punto inmutable (`INV-17`) y retención de tres años (`INV-20`).
- **Límite de la épica:** `E06` extiende el módulo `análisis` de `E08` con su propio registro (periodo mensual cerrado, informe mensual inmutable, decisiones de gerencia y auditoría). Lee sin recalcular `analysis_trip_summaries` (`E08`), `fuel_segments`/`fuel_segment_trips`/`fuel_segment_comparisons` y `units.fuel_reference_l100km` (`E04`), `trip_verdicts` y `company_settings.verdict_reconciliation_hours` (`E05`) y `device_links`/`devices` (`E07`, solo para el snapshot `has_tracker` de la propuesta `E06-OQ-09`). No modifica tablas ni datos de esas épicas, no llama a OSRM y no crea un segundo cálculo de plan-vs-real, veredicto, tramo ni atribución. Toda consulta queda aislada por empresa por despliegue (`AD-1`, `INV-15`).

**Decisiones de producto cerradas el 2026-12-27 (`E06-OQ-01`..`E06-OQ-08`, no se reabren):**

1. **Métricas:** consumo `L/100 km` presentado en km/L (reparto del tramo, `E04`), desvío geométrico sostenido y diferencia esperada de tiempo por viaje (`E08`) y arribo por parada o pedido (`E08`). Cada bloque conserva su completitud y no mezcla incompletos con completos (`INV-9`).
2. **Periodo mensual cerrado:** mes calendario en `America/Mexico_City`; cada viaje pertenece por `trips.operational_date` (nunca `closed_at`, `started_at`, `created_at`). Cierra automáticamente al terminar el mes cuando los viajes tienen resumen listo y congelado o al vencer la ventana de reconciliación (`company_settings.verdict_reconciliation_hours`, 72 h por defecto). Viajes de otro `operational_date` se cuentan aparte como fuera de periodo.
3. **Referencia y periodos anteriores:** referencia `L/100 km` de `E04` conservada en cada comparación (`OQ-11`), mes anterior y mismo mes del año anterior en retención de al menos tres años; promedio de flota solo contexto. Sin referencia, la unidad queda «sin referencia» con comparación incompleta (`INV-9`).
4. **Viajes no comparables:** ninguno entra en totales, promedios ni comparaciones (`INV-9`, `AD-6`); se listan aparte con etiqueta y motivo —cancelado sin métricas; excluido con motivo, autor y hora; incompleto; sin veredicto; sin ruta o puntos; resumen pendiente o en cálculo; sin congelar; fuera de periodo—. El informe muestra cobertura (comparables/total y conteo por motivo).
5. **Muestra mínima:** umbral configurable por empresa, por defecto al menos 3 viajes comparables **o** 100 km del periodo; por debajo, «muestra insuficiente» con datos crudos y viajes, sin desviación contra referencia ni promedios comparables.
6. **Decisiones de gerencia:** solo el dueño registra título/descripción, métrica nombrada de la matriz, alcance (unidad o flota), periodo de efecto; valor «antes» del periodo previo cerrado; valor «después» automático del informe del periodo de efecto; autor y fecha/hora. Publicada queda inmutable con historial de auditoría; una corrección exige decisión nueva que cita la anterior.
7. **Roles, superficies, exportación y auditoría:** sección Comparación histórica dentro de `/analisis`; dueño consulta y registra decisiones; supervisor solo lectura; `vendedor` y `administrador` rechazados (`AD-14` ampliado). Informe mensual visible, exportable a CSV e imprimible; decisiones y exportaciones auditadas.
8. **Aceptación de KR-2.1/KR-2.2:** bandas del PRD; `KR-2.1` por generación automática del informe mensual sin intervención manual con fecha/hora; `KR-2.2` por registro trimestral de decisiones publicadas con antes/después del periodo siguiente.

**Decisiones heredadas de la espina (solo lectura):**

- Una instalación por empresa (`AD-1`): sin columna de empresa; el límite es el despliegue.
- El veredicto se guarda por viaje (`AD-6`): `E06` lee `trip_verdicts` y el veredicto copiado por `E08`; no lo recalcula.
- Geometría en backend (`AD-10`): `E06` no calcula corredores ni llama a OSRM; lee el resumen materializado de `E08`.
- API e ingesta en procesos separados (`AD-11`): el estado del cierre mensual y la cola viven en base; sin memoria compartida.
- Sesión opaca y cuatro roles (`AD-14`): `E06` amplía la capacidad del dueño para escribir decisiones en `/analisis` y mantiene al supervisor en solo lectura y a `vendedor`/`administrador` fuera.
- Resumen materializado de `E08` y API por rango (`AD-67`, `AD-59`, `AD-60`): `E06` agrega periodos sin recalcular plan-vs-real.
- Reparto del tramo en centésimas (`AD-47`, `AD-54`) y comparación de combustible versionada con referencia conservada (`AD-52`, `AD-53`, `AD-58`): `E06` usa esas referencias y decimales sin recalcular.

**Huecos UX resueltos por este contrato (`GAP-E06-UX-01`..`12`):**

| Hueco | Resolución | Decisión |
|---|---|---|
| `GAP-E06-UX-01` endpoints y DTOs | Secciones `/api/v1/analysis/monthly*` y `/api/v1/analysis/decisions*` con DTOs `Monthly*` y `Decision*` del contrato; el backend entrega valores derivados y listos para mostrar; la UI solo formatea | `AD-96`..`AD-104` |
| `GAP-E06-UX-02` metadatos de periodo y retención | `MonthlyPeriodMeta` con `month`, `status`, `generatedAt`, `lastClosedMonth`, `retentionStartMonth`, `reconciliationHours`, `thresholds`, `methodNote`, `trackerDefinition` | `AD-96`, `AD-100` |
| `GAP-E06-UX-03` cobertura de unidad con rastreador | `MonthlyUnitTrackerCoverage` con `definitionCode`, `definitionStatus` (`propuesta_pendiente`/`aprobada`), `unitsWithTracker`, `unitsWithTrackerComparable`; la UI no etiqueta ni califica mientras esté pendiente | `AD-103` |
| `GAP-E06-UX-04` presentación y nota de método | `consumptionKmPerL`, `referenceKmPerL`, `deviationPct`, `deviationDirection`, comparaciones con valor base y delta firmado, `methodNote` desde el informe | `AD-99` |
| `GAP-E06-UX-05` errores y permisos | `400 VALIDATION_ERROR` con `fields.month` y fields de decisión; `403 FORBIDDEN` para roles sin acceso; `403 DECISION_WRITE_FORBIDDEN` para supervisor que escribe; `409 DECISION_IMMUTABLE`, `DECISION_BEFORE_PENDING`, `DECISION_CITATION_INVALID`, `MONTHLY_PERIOD_NOT_CLOSED`; `404 DECISION_NOT_FOUND`, `ANALYSIS_UNIT_NOT_FOUND` | `AD-96`, `AD-101`, `AD-104` |
| `GAP-E06-UX-06` datos de decisión, auditoría y corrección | `DecisionSummary`/`DecisionDetail`: `metric`, `scope`, `unit`, `effectPeriod`, `state`, `before`/`after`/`effect`/`nextPeriod`, `citesDecisionId`/`citedBy`, `createdBy*`/`publishedBy*`, `audit[]` | `AD-101`, `AD-102` |
| `GAP-E06-UX-07` vista trimestral | `GET /api/v1/analysis/decisions/quarterly?year&quarter` agrupado por periodo de efecto (propuesta `UX-OQ-02` adoptada), solo publicadas, con conteos y sin campo de calificación inventado | `AD-102` |
| `GAP-E06-UX-08` CSV, impresión y auditoría | `GET /monthly/export` (CSV UTF-8) inserta auditoría antes de responder y expone `X-Export-Audit-Id`/`X-Export-Audit-At`; `POST /monthly/print-audit` registra `format='impresion'` (opción recomendada `UX-OQ-06` adoptada) | `AD-104` |
| `GAP-E06-UX-09` enlace profundo a viaje E08 | Se confirma el patrón `/analisis/planeado-contra-real?modo=lista&unitId=<uuid>&from=<operationalDate>&to=<operationalDate>&trip=<uuid>`; `E08` ya acepta rango dentro de retención y ficha sin recalcular; no se cambia contrato de `E08` | `AD-98` |
| `GAP-E06-UX-10` detalle de no comparables y tramos | `NonComparableTripRow` con etiqueta, motivo, detalle, autor/hora de exclusión, cancelación y fecha operativa original; `IncompleteSegmentSummary` con litros/costo, estado, motivos y `attributionKind='reparto_del_tramo'` | `AD-97`, `AD-99` |
| `GAP-E06-UX-11` paginación y conteos | No comparables y decisiones con `limit` (1..200, defecto 50), `cursor` UUID, `nextCursor`, `counts`; el CSV exporta el informe completo con filtros efectivos | `AD-100`, `AD-104` |
| `GAP-E06-UX-12` aislamiento y configuración | Sin columna de empresa (`AD-1`, `INV-15`); umbrales en `company_settings.monthly_min_comparable_trips/km` (defaults 3/100) y ventana en `verdict_reconciliation_hours`; el administrador sigue fuera de `/analisis` y su API | `AD-96`, `AD-100` |

## Codebase grounding

Módulos reales inspeccionados que este diseño extiende sin reemplazar:

| Seam vivo | Estado real | Qué hace `E06` |
|---|---|---|
| `apps/api/src/analysis/` (`routes.ts`, `shared.ts`, `summaries.ts`, `builder.ts`, `reconcile.ts`, `detail.ts`, `list.ts`) | Módulo `análisis` de `E08` con `GET /trips`, `GET /trips/:id`, `GET /summaries` por rango (`from`/`to` obligatorios dentro de retención, `REPEATABLE READ READ ONLY`), reconciliación interna `POST /api/v1/internal/analysis/reconcile` con advisory lock de servidor `20261221`, reintentos 15/30/60 hasta 4 y backfill de retención. | `E06` agrega subcarpeta `apps/api/src/analysis/monthly/` con lecturas de informe/decisiones, builder de cierre mensual y endpoint interno `POST /api/v1/internal/analysis/monthly/reconcile`. Reutiliza helpers de validación/ISO; no cambia las rutas de `E08`. |
| `apps/api/src/app.ts` | Registra `analysisRoutes` sin `osrmClient` y pasa `appTimezone`. | Registra las rutas de E06 dentro del mismo módulo `análisis` (o `analysisMonthlyRoutes`/`analysisDecisionRoutes` con el mismo prefijo `/api/v1/analysis/*`), sin `osrmClient` (`INV-11`). |
| `apps/api/src/auth/plugin.ts`, `packages/core/src/errors.ts`, `roles.ts` | `config.roles` aplica `403 FORBIDDEN`; `config.auth='internal'` valida `X-Internal-Token`; cuatro roles web fijos. | No se modifica el plugin. Las rutas de lectura y escritura declaran `roles: ['supervisor','dueno']`; los handlers de escritura de decisiones exigen `role='dueno'` y lanzan `403 DECISION_WRITE_FORBIDDEN` si es supervisor. Se agregan los códigos nuevos en `ERROR_CODES`. |
| `apps/api/src/db.ts` | `withTransaction`, `withRepeatableReadReadOnly`, verificación de migraciones. | El builder mensual usa una transacción `REPEATABLE READ` por periodo; las lecturas públicas usan transacción de solo lectura. |
| `apps/api/src/analysis/reconcile.ts` | Patrón de advisory lock de servidor en conexión dedicada (`pg_try_advisory_lock`/`unlock`), claim con versión, presupuesto y reintentos. | E06 replica el patrón con claves nuevas `20261228` (servidor) y `20261229` (worker local); el `20261222` local ya lo comparten `devices-daily-line` y `analysis-reconcile` (hallazgo: no reutilizar). |
| `apps/api/src/fuel/overview.ts`, `packages/fuel/src/overview.ts`, `comparison.ts`, `conversion.ts` | `computeAccumulatedConsumption`, `computeFleetContext`, `l100kmToKmPerL` (AD-53), `computeSegmentComparison` con `reference_l100km` y `deviation_pct`; `GET /api/v1/fuel/units` devuelve activas e inactivas. | `@geokontrol/analysis` reutiliza `l100kmToKmPerL` y los helpers decimales; el builder lee `fuel_segments`, `fuel_segment_trips` y `fuel_segment_comparisons` sin recalcular reparto ni comparación de tramo. Selector reutiliza `GET /api/v1/fuel/units` (AD-55, AD-66). |
| `packages/analysis/src/*` | `compareTripTime`, `compareStopArrivals`, `evaluateCorridorDeviation`, `shapeFuelAttribution`, `buildVerdictBlock`, `assembleSummary`; salida `AnalysisSummaryPayload` con `time`, `stops`, `corridor.deviation`, `fuel`, `freeze`, `reasons`. | Se agregan funciones puras `monthly.ts` y `decisions.ts` en `@geokontrol/analysis` que consumen esos bloques materializados; no reutilizan geometría ni telemetría cruda. |
| `packages/telemetry/src/verdict.ts`, migración `202612110010_trip_verdicts.sql` | `trip_verdicts` con `frozen_at`; `freezeDueVerdicts` congela viajes cerrados con `closed_at <= now() - verdict_reconciliation_hours`; `company_settings.verdict_reconciliation_hours` default 72 (1..720). | E06 solo lee `trip_verdicts` y la ventana; el deadline mensual se ancla al fin de mes local + `verdict_reconciliation_hours`. No escribe veredictos ni cambia su regla. |
| `apps/worker/src/index.ts`, `jobs/analysis-reconcile.ts`, `jobs/fuel-reconcile.ts`, `jobs/advisory-lock.ts` | Trabajos por intervalo con `pg_try_advisory_lock` local y cliente HTTP interno con `X-Internal-Token`; sin OSRM en worker. | Se agrega trabajo `analysis-monthly` cada 600 s bajo lock local `20261229` que llama a `POST /api/v1/internal/analysis/monthly/reconcile`; sin `API_BASE_URL`/`INTERNAL_API_TOKEN` registra advertencia y no llama. |
| `apps/api/src/dispositivos` y migración `202612170003_dispositivos_operations.sql` | `device_links` con índices únicos parciales de vínculo vigente (`unlinked_at IS NULL`) e historial inmutable; `devices.unit_id` es proyección. | E06 lee en solo lectura `device_links`/`devices` para la instantánea `has_tracker` de la propuesta `E06-OQ-09`; no modifica vínculos. |
| `apps/web/src/App.tsx` | `/analisis` redirige a `/analisis/planeado-contra-real` con guard `['supervisor','dueno']`; `REDIRECT_MAP` manda `vendedor` a `/mostrador` y `administrador` a `/admin/cuentas`. | La ruta `/analisis/comparacion-historica/*` usa el mismo guard para lectura; las acciones de escritura de decisión se ocultan al supervisor; la API sigue siendo la autoridad. `/analisis` conserva su redirección a `E08`. |
| `packages/core/src/analysis.ts`, `schemas.ts`, `errors.ts` | Constantes `ANALYSIS_*`, `computeAnalysisRetention` (piso 36 meses), `getTodayInTimezone`, `dayRangeInTimezone`, `roundSignedMinutes`, esquemas Zod de `E08`, `ERROR_CODES`. | Se agregan constantes `ANALYSIS_MONTHLY_*`, esquemas Zod y códigos de error de E06; se reutiliza la retención y el redondeo firmado. |
| `infra/migrations/` | 42 migraciones aplicadas hasta `202612280001_analysis_decision_measurement_fix.sql`; patrón `-- migrate:up/down`, `SET lock_timeout='5s'`, `uuidv7()`, `TIMESTAMPTZ`, checks, triggers PL/pgSQL, down tolerante con `DO $$ IF to_regclass(...) ... $$`. | Se propone una migración nueva `202612270001_analysis_monthly_reports.sql`; no se edita ninguna aplicada ni se aplica en esta corrida de diseño. |
| `apps/api/test/`, `packages/*/test/` | Vitest con dobles de `Pool` por SQL y suites de integración `describe.skipIf(!TEST_DATABASE_URL)` que aplican migraciones arriba y abajo. | Se repite el patrón; pruebas puras en `packages/analysis/test`, API con doble de `Pool`, integración con base de prueba y worker con fetch simulado. |

**Hallazgos concretos:**

1. `apps/worker/src/jobs/device-daily-line.ts` y `analysis-reconcile.ts` comparten la clave local `20261222` documentada en el código; E06 usa claves nuevas `20261228`/`20261229` para no sumar contención.
2. `E08` solo lista viajes `cerrado`/`cancelado`; un viaje `asignado` o `en_curso` con `operational_date` en el mes no aparece en `GET /analysis/summaries`. El builder mensual lee `trips` directo para contarlo como no comparable (`viaje_abierto`) y evitar que desaparezca del total.
3. `analysis_trip_summaries.content_frozen_at` puede estar vacío aunque el resumen esté `listo` (E05 congela en trabajo diario); al vencer la ventana un viaje sin congelar se lista `sin_congelar` no comparable (E06-REQ-19), sin bloquear el cierre.
4. Un tramo de combustible puede cruzar dos meses; el consumo mensual de E06 suma **piezas** `fuel_segment_trips` de viajes comparables del mes (litros atribuidos / distancia de la pieza), no totales completos del tramo, para respetar pertenencia por `operational_date` y no incluir viajes no comparables (`INV-7`, `INV-9`).
5. `trip_verdicts` no tiene `excluded_at`: la hora de exclusión se toma de `evaluated_at` (o `frozen_at`) como en `E08`; se conserva en el snapshot del viaje.
6. El PRD padre ya trae la entrada `E06` ampliada del refinamiento; el delta pendiente en el PRD padre es el detalle de `UJ-2` paso 4 (se sincroniza en esta corrida). La espina requiere nota de `AD-14`, fila nueva en Contract Index, mapa de capacidades con `AD-96`..`AD-105` y nota de estado de arquitectura.
7. `company_settings` no tiene umbrales de muestra; E07 ya agregó columnas propias a esa tabla (precedente). E06 agrega dos columnas aditivas con default y no expone superficie de administración dentro de `/analisis` para respetar `AD-14`.
8. La UX propone `UX-OQ-02` (trimestre por periodo de efecto), `UX-OQ-03` (cuatro métricas elegibles), `UX-OQ-04` (sin borrado de borradores), `UX-OQ-06` (impresión auditada) y `UX-OQ-08` (nota de método del backend). El contrato adopta las recomendaciones y las marca como decisiones de producto a confirmar por el dueño; ningún cambio altera el esquema.

## Story seam contracts

El contrato legible por máquina con DTOs, enums, errores, tablas, índices, automatización, plan de pruebas, riesgos, compuertas y cobertura 71/71 vive en [contract.yaml](contract.yaml). Todas las rutas de E06 viven bajo `/api/v1/analysis/*` (más el endpoint interno), reutilizan el prefijo del módulo `análisis` y no agregan prefijo nuevo.

### Endpoints públicos de `análisis` (E06)

| Operación | Método y ruta | Roles | Comportamiento clave |
|---|---|---|---|
| Informe mensual | `GET /api/v1/analysis/monthly?month&unitId` | `supervisor`, `dueno` | Mes por defecto = `lastClosedMonth` (si no hay reporte cerrado, el mes en curso local). Mes inválido/futuro/anterior a retención → `400 VALIDATION_ERROR` con `fields.month`. Si no hay reporte cerrado devuelve `period.status='en_conciliacion'` y `report=null` sin cifras. Cerrado devuelve `MonthlyFleetReport` desde tablas de E06: cobertura, contexto de flota, cobertura de unidades, tabla de unidades, tramos incompletos y fuera de periodo; `report.empty=true` si el mes no tiene viajes. `unitId` filtra `units[]` a esa unidad; `fleetContext`/`coverage` siguen siendo de flota. |
| Detalle de unidad | `GET /api/v1/analysis/monthly/units/:unitId?month` | `supervisor`, `dueno` | `MonthlyUnitView` con `period`, `unit`, `history` de meses cerrados en retención (hasta `retention.months`, 36 por defecto) y `unitReport` (null en conciliación). En cerrado incluye referencia conservada, bloques de consumo/desvío/diferencia esperada/arribo con comparaciones mes anterior/año anterior, viajes de origen con reparto del tramo, no comparables de la unidad y tramos fuera. Unidad inexistente → `404 ANALYSIS_UNIT_NOT_FOUND`. |
| Viajes no comparables | `GET /api/v1/analysis/monthly/non-comparables?month&unitId&reason&limit&cursor` | `supervisor`, `dueno` | Lista del informe cerrado con etiqueta, motivo, detalle, autor/hora de exclusión o cancelación y fuera de periodo con fecha operativa original. Mes sin reporte cerrado → `409 MONTHLY_PERIOD_NOT_CLOSED`. Paginación `limit` (1..200, default 50), `cursor` UUID de `trip_id`, `nextCursor`, `counts.total` y `counts.byReason`. Cursor inválido → `400 VALIDATION_ERROR` `fields.cursor`. |
| Exportación CSV | `GET /api/v1/analysis/monthly/export?month&unitId` | `supervisor`, `dueno` | Exporta el snapshot cerrado con filtros efectivos (UTF-8, `text/csv; charset=utf-8`, `Content-Disposition` con nombre `informe-mensual-<YYYY-MM>-flota.csv` o `...-unidad-<code>.csv`). Inserta `analysis_export_audit_events` (`format='csv'`) en la misma transacción antes de responder y devuelve headers `X-Export-Audit-Id`/`X-Export-Audit-At`; si la auditoría falla no entrega CSV. Periodo abierto → `409 MONTHLY_PERIOD_NOT_CLOSED`. |
| Auditoría de impresión | `POST /api/v1/analysis/monthly/print-audit` | `supervisor`, `dueno` | Body `{ month, unitId? }`; registra `format='impresion'`, alcance, filtros efectivos, autor y hora; responde 201 `ExportAuditEvent`. La vista `/imprimir` consume el mismo `GET /monthly` y llama este endpoint al confirmar impresión (`UX-OQ-06` adoptado). Periodo abierto → `409 MONTHLY_PERIOD_NOT_CLOSED`. |
| Lista de decisiones | `GET /api/v1/analysis/decisions?effectPeriod&unitId&metric&scope&state&limit&cursor` | `supervisor`, `dueno` | Dueño y supervisor leen la misma lista, incluidos borradores. Filtros por periodo de efecto, unidad, métrica, alcance y estado. Orden `created_at DESC, id DESC`; cursor UUID de la última decisión. Devuelve `DecisionSummary[]`, `nextCursor`, `filters`, `counts.byState`. |
| Vista trimestral | `GET /api/v1/analysis/decisions/quarterly?year&quarter` | `supervisor`, `dueno` | Registro `KR-2.2`: solo decisiones publicadas, agrupadas por trimestre de `effectPeriod` (`grouping='periodo_efecto'`, propuesta `UX-OQ-02`), con métrica, alcance, periodo de efecto, antes, después, efecto, periodo siguiente y auditoría resumida; `summary` con conteos (publicadas, medidas, sostenidas, en seguimiento, no medibles). Sin calificación automática ni campo de nota. |
| Detalle de decisión | `GET /api/v1/analysis/decisions/:id` | `supervisor`, `dueno` | `DecisionDetail` con `DecisionSummary`, `citedDecision` y `audit[]` append-only; `404 DECISION_NOT_FOUND`. |
| Crear decisión | `POST /api/v1/analysis/decisions` | `dueno` (config `supervisor,dueno` + guard) | Crea borrador; valida campos obligatorios, métrica de la matriz, alcance, unidad y cita publicada existente; captura `before` del informe cerrado del mes previo (o `pendiente_cierre`/`no_comparable` con motivo); audita `creada` (y `correccion_creada` si cita). Supervisor → `403 DECISION_WRITE_FORBIDDEN`; vendedor/administrador → `403 FORBIDDEN` del plugin. |
| Editar borrador | `PATCH /api/v1/analysis/decisions/:id` | `dueno` (config `supervisor,dueno` + guard) | Solo sobre borrador; publicada → `409 DECISION_IMMUTABLE`; cuerpo vacío → `400 EMPTY_PATCH_PAYLOAD`. Recalcula `before` si cambia periodo/métrica/alcance/unidad; audita `actualizada`. No existe borrado (trigger bloquea `DELETE`). |
| Publicar decisión | `POST /api/v1/analysis/decisions/:id/publish` | `dueno` (config `supervisor,dueno` + guard) | Solo sobre borrador; `before_state='pendiente_cierre'` → `409 DECISION_BEFORE_PENDING`; sella `published_by/at`; si el periodo de efecto ya está cerrado calcula `after`/`effect` en la misma transacción; pasa a `en_seguimiento`, `medido` o `no_medible`; audita `publicada` y `estado_cambiado`, y `citada_por` en la citada. Publicada inmutable desde entonces. |
| Reconciliación interna | `POST /api/v1/internal/analysis/monthly/reconcile` | `internal` (`X-Internal-Token`) | Llamado por `apps/worker` cada 600 s bajo lock local `20261229`; el servidor toma lock de sesión `20261228`. Cierra como máximo 3 periodos por invocación dentro de presupuesto de 8000 ms (más reciente primero), reclama/actualiza `analysis_monthly_close_queue` con backoff 15/30/60 y hasta 4 intentos, construye el informe y snapshots en transacción `REPEATABLE READ`, borra la fila de cola al cerrar y luego completa `after`/`next` de decisiones publicadas pendientes. Idempotente; si el lock está ocupado responde 200 con contadores en cero. |

**Costuras consumidas sin cambiar:**

| Contrato / ruta | Dueño | Uso en `E06` |
|---|---|---|
| `GET /api/v1/fuel/units` (`FuelUnitOption[]`, AD-55) | `E04` | Selector de Unidad con activas e inactivas; sin ruta equivalente en E06 (AD-66). |
| `GET /api/v1/analysis/trips/:id` y `/analysis/trips?unitId&from&to` | `E08` | Destino del enlace «Abrir viaje» con rango dentro de retención y viaje de origen; sin recálculo y sin cambio de contrato (`GAP-E06-UX-09` resuelto). |
| `analysis_trip_summaries` (`content`, `fuel`, `status`, `content_frozen_at`, `fuel_frozen_at`) | `E08` | Fuente de tiempo, arribo, desvío, veredicto, motivos y atribución por viaje; solo `SELECT`. |
| `fuel_segments`, `fuel_segment_trips`, `fuel_segment_comparisons` y `units.fuel_reference_l100km` | `E04` | Piezas de reparto del tramo, completitud y motivos de tramo, referencia usada en comparaciones vigentes y snapshot de referencia; solo `SELECT`. |
| `trip_verdicts`, `company_settings.verdict_reconciliation_hours` | `E05` | Veredicto guardado, congelamiento, autor/hora de exclusión y ventana de reconciliación; solo `SELECT`. |
| `device_links`, `devices` | `E07` | Instantánea `has_tracker` para la propuesta `E06-OQ-09`; solo `SELECT`, sin modificarlos. |
| `trips`, `units`, `users` | `E02`/`E09`/`E01` | Identidad, fecha operativa, estado y nombres legibles; solo `SELECT`. |

### DTOs principales

Nombres y campos exactos en [contract.yaml](contract.yaml). Resumen de forma:

- **`MonthlyReportView`**: `{ filters: { month, unitId }, period: MonthlyPeriodMeta, report: MonthlyFleetReport | null }`. `MonthlyPeriodMeta` lleva `month`, `periodStartDate`, `periodEndDate`, `timezone`, `status` (`en_conciliacion|cerrado`), `generatedAt`, `closedAt`, `closeReason` (`viajes_congelados|ventana_vencida`), `closeDeadlineAt`, `deadlinePassed`, `reconciliationHours`, `thresholds {minComparableTrips, minComparableKm}`, `retention`, `retentionStartMonth`, `lastClosedMonth`, `reportId`, `calculatorVersion`, `methodNote`, `trackerDefinition { code, status, text }`.
- **`MonthlyFleetReport`**: `reportId`, `month`, `generatedAt`, `closedAt`, `closeReason`, `timezone`, `reconciliationHours`, `thresholds`, `methodNote`, `empty`, `coverage` (`totalTrips`, `comparableTrips`, `nonComparableTrips`, `coverageRatio`, `byReason`, `outOfPeriodCount`), `fleetContext` (`contextOnly: true`, consumo ponderado `L/100 km` y `km/L`, totales, `segmentCount`, `incompleteSegmentCount`, y bloques de desvío/tiempo/arribo de flota), `unitCoverage` (`definitionCode`, `definitionStatus`, `definitionText`, `unitsIncluded`, `unitsWithData`, `unitsByState`, `unitsWithTracker`, `unitsWithTrackerWithData`, `unitsWithTrackerComparable`), `units[]` (`MonthlyUnitSummary`), `incompleteSegments[]`, `outOfPeriod { count, trips[] }`, `sourceSnapshot`.
- **`MonthlyUnitSummary`**: `unitId`, `code`, `plate`, `isActive`, `hasTracker`, `comparabilityState` (`comparable|sin_referencia|muestra_insuficiente|sin_datos_suficientes`), `comparable`, `sample { minComparableTrips, minComparableKm, comparableTrips, totalTrips, periodDistanceKm, meetsThreshold, status }`, `coverage`, `hasReference`, `referenceL100km`, `referenceKmPerL`, bloque `consumption` (`consumptionL100km`, `consumptionKmPerL`, `deviationPct`, `deviationDirection`, `complete`, `comparable`, `reasons`, `comparisons` con `previousMonth`/`sameMonthLastYear`), bloque `deviation`, bloque `expectedTime`, bloque `arrival` (cada uno con sus totales/promedios, `complete`, `comparable`, `reasons` y comparaciones).
- **`MonthlyUnitReport`**: extiende `MonthlyUnitSummary` con `reportId`, `month`, `generatedAt`, `reference { referenceL100km, referenceKmPerL, hasReference, source, segmentId, evaluatedAt, preserved: true }`, `rawData`, `trips[]` (`MonthlyTripRow` con métricas y `fuel` de reparto del tramo), `nonComparableTrips[]`, `incompleteSegments[]`. **`MonthlyUnitView`** agrega `period`, `unit` e `history[]` (meses cerrados en retención).
- **`MonthlyTripRow` / `NonComparableTripRow`**: identidad (`tripId`, `tripNumber`, `operationalDate`), `status`, `isLoadOnly`, `comparable`, `label`, `reasonCode`, `reasonDetail`, veredicto y congelamiento (`verdict`, `verdictFrozenAt`), autor/hora/motivo de exclusión, cancelación, estado/tiempos de resumen, `metrics` (corredor, tiempo, arribo) y `fuel` (ítems `attributionKind='reparto_del_tramo'`, `shareRatio`, litros/costo, completitud del tramo, referencia conservada). El no comparable añade `unitId`, `unitCode`, `unitPlate`, `periodMonth`, `operationalDateOriginal`.
- **`IncompleteSegmentSummary`**: `segmentId`, unidad, `segmentStatus`, `openedAt`, `closedAt`, `liters`, `costMxn`, `attributionKind='reparto_del_tramo'`, `completeness`, `incompleteReasons` (E04), `reasonCodes`, `frozenAt`, `calculatedAt`.
- **`DecisionSummary` / `DecisionDetail`**: `id`, `title`, `metric {key,label}`, `scope`, `unit`, `effectPeriod`, `state` (`borrador|en_seguimiento|medido|no_medible`), `before` (snapshot conservado con `period`, `status`, `canonicalValue`, `displayValue`, unidades, motivo, contexto, `reportId`, `recordedAt`), `after` (mismo snapshot + `filledAt`), `effect { state, delta, deltaUnit, deltaPct, direction, reason, measuredAt }`, `nextPeriod { period, status, value, delta, result, reason, evaluatedAt }`, `citesDecisionId`, `citedBy[]`, `createdBy/At`, `updatedBy/At`, `publishedBy/At`; `DecisionDetail` añade `citedDecision` y `audit[]` (`DecisionAuditEvent`: `action`, `actorName`, `occurredAt`, `scopeSnapshot`, `detail`, `summary`).
- **`CreateDecisionRequest`**: `{ title, metric, scope, unitId, effectPeriod, citesDecisionId? }` estricto; `UpdateDecisionRequest` parcial estricto sin `citesDecisionId`. `QuarterlyDecisionsResponse`: `{ year, quarter, period, grouping, summary, decisions[], filters }`. `ExportAuditEvent`: `{ id, reportId, periodMonth, format, scope, unitId, unitCode, filters, rowCount, actorId, actorName, exportedAt }`.
- **`ReconcileMonthlyRequest`** `{ periodMonths?, measureDecisions? }` → **`ReconcileMonthlyResponse`** `{ closed, remaining, failed, decisionsMeasured, decisionsNextEvaluated }`.

### Códigos de error

- **Nuevos:** `MONTHLY_PERIOD_NOT_CLOSED` (`409`, exportar/imprimir/leer no comparables de periodo abierto), `DECISION_NOT_FOUND` (`404`), `DECISION_IMMUTABLE` (`409`, tentativa de editar/publicar una decisión ya publicada), `DECISION_WRITE_FORBIDDEN` (`403`, supervisor escribe decisión), `DECISION_BEFORE_PENDING` (`409`, publicar con periodo previo aún no cerrado), `DECISION_CITATION_INVALID` (`409`, cita inexistente, borrador o a sí misma), `ANALYSIS_UNIT_NOT_FOUND` (`404`, unidad inexistente en detalle mensual).
- **Reutilizados:** `VALIDATION_ERROR` (`400`, con `fields.month`/`fields.cursor`/`fields.title`/`fields.metric`/`fields.scope`/`fields.unitId`/`fields.effectPeriod`/`fields.citesDecisionId`/`fields.year`/`fields.quarter`), `EMPTY_PATCH_PAYLOAD` (`400`), `UNAUTHORIZED` (`401`), `FORBIDDEN` (`403`, vendedor/administrador en todas las rutas de E06), `INTERNAL_ERROR` (`500`).
- **Mensajes clave:** mes inválido `«El mes debe tener formato YYYY-MM.»`; mes futuro `«El mes no puede ser futuro.»`; retención `«El mes está fuera de la retención de 3 años. Puedes consultar desde <mes>.»`; periodo abierto `«El periodo aún está en conciliación; el informe definitivo no está disponible.»`; decisión publicada `«La decisión publicada es inmutable; para corregirla crea una decisión nueva que la cite.»`; supervisor `«Solo el dueño registra, edita borradores y publica decisiones de gerencia.»`.

### Mapa de corte `E06-S1`..`E06-S4`

| Historia | Contrato que consume y produce |
|---|---|
| `E06-S1` — Informe mensual de consumo, referencia y periodos | Migración, tablas de informe/snapshots, cierre automático `analysis-monthly`, `GET /monthly`, `GET /monthly/units/:unitId`, `GET /monthly/export`, `POST /monthly/print-audit`, `GET /monthly/non-comparables` (fuera de periodo y resumen pendiente), cobertura, promedio de flota, referencia conservada, historial, guard web y vista de informe/unidad/imprimible. |
| `E06-S2` — Desvío y tiempos de entrega | Bloques `deviation`, `expectedTime`, `arrival` y comparaciones de `MonthlyUnitReport`/`MonthlyUnitSummary`, viajes de origen con reparto del tramo, `MonthlyTripMetrics`, deep link a `E08`; `INV-9` por bloque; etiqueta «diferencia esperada» separada del desvío. |
| `E06-S3` — Viajes no comparables, muestra mínima y cobertura | Clasificación de viajes y catálogo de motivos, `analysis_monthly_report_trips`/`segments`, `GET /monthly/non-comparables`, `incompleteSegments`, `MonthlyCoverage`, umbrales `company_settings.monthly_min_comparable_*`, estados `muestra_insuficiente`/`sin_datos_suficientes`, `rawData`. |
| `E06-S4` — Decisiones de gerencia y medición trimestral | Tablas `analysis_manager_decisions`, auditoría y cola, endpoints CRUD+publicar+listar+detalle+trimestral, medición automática en cierre/publicación, vista trimestral, corrección por cita, autor/hora y auditoría; `KR-2.2`. |

## Data schema and migrations

Una sola migración `dbmate` reversible propuesta, `infra/migrations/202612270001_analysis_monthly_reports.sql` (no aplicada en esta corrida de diseño), con `SET lock_timeout = '5s'`. No edita migraciones aplicadas (última aplicada `202612260007`), no modifica columnas existentes salvo agregar dos columnas propias a `company_settings`, no toca datos de otras épicas, no agrega columna de empresa (`AD-1`), no usa PostGIS (`AD-10`) y no escribe `telemetry_points` (`INV-17`).

### Tablas E06

1. **`analysis_monthly_reports`** — cabecera del informe inmutable por periodo calendario. `id` UUID PK, `period_month` DATE UNIQUE primer día de mes, `generated_at`, `closed_at`, `close_reason` (`viajes_congelados|ventana_vencida`), `timezone`, `reconciliation_hours`, `min_comparable_trips`, `min_comparable_km`, `calculator_version`, `tracker_definition_code`, `tracker_definition_status`, `method_note`, `empty`, `source_snapshot`, `coverage`, `fleet_context`, `fleet_metrics`, `unit_coverage`, `out_of_period` (todos JSONB con `jsonb_typeof` comprobado). Trigger inmutable `BEFORE UPDATE OR DELETE` y `BEFORE TRUNCATE` (rechaza con `restrict_violation`).
2. **`analysis_monthly_unit_reports`** — una fila por periodo/unidad con snapshot de referencia conservada y bloques JSONB (`consumption`, `deviation`, `expected_time`, `arrival`, `comparisons`, `coverage`, `raw_data`), más columnas de estado (`comparability_state`, `comparable`, `sample_status`, `comparable_trips`, `total_trips`, `period_distance_km`, `has_tracker`, `has_reference`, `reference_l100km`, `reference_source`). `UNIQUE (report_id, unit_id)` y `UNIQUE (period_month, unit_id)`, FKs `report_id` y `period_month` a `analysis_monthly_reports` con `ON DELETE CASCADE` (solo para reversión).
3. **`analysis_monthly_report_trips`** — snapshot por viaje del mes o fuera de periodo: identidad, `operational_date`, `trip_status`, `comparable`, `label`, `reason_code`, `reason_detail`, `is_load_only`, `verdict`, `verdict_frozen_at`, autor/hora/motivo de exclusión, cancelación, estado de resumen y congelamiento, `metrics` y `fuel` JSONB (reparto del tramo, referencia conservada). `UNIQUE (report_id, trip_id)`, checks de coherencia `comparable = (label='comparable')`, `reason_code` nulo sii comparable y `fuera_de_periodo` solo con `operational_date` fuera de la ventana del mes. Índices de orden, no comparables (parcial `WHERE comparable = false`) y por periodo/unidad.
4. **`analysis_monthly_report_segments`** — snapshot de tramos abiertos o incompletos excluidos del consumo comparable (`segment_id` UUID sin FK para conservar la referencia aunque cambie la fuente, `segment_status`, `opened_at`, `closed_at`, `liters`, `cost_mxn`, `completeness`, `incomplete_reasons`, `reason_codes`, `frozen_at`, `calculated_at`, `attribution_kind='reparto_del_tramo'`). `UNIQUE (report_id, segment_id)`.
5. **`analysis_manager_decisions`** — registro de decisiones: `id`, `title` (título o descripción, 1..500), `metric` (CHECK cuatro métricas de la matriz), `scope` (`unidad|flota`), `unit_id` (obligatorio sii `unidad`), `effect_period` primer día de mes, `before_period = effect_period - 1 month`, `before_state` (`comparable|no_comparable|pendiente_cierre`), `before_value` JSONB, `after_period = effect_period`, `after_state` (`pendiente_cierre|comparable|no_comparable`), `after_value`, `after_filled_at`, `next_period = effect_period + 1 month`, `next_state`, `next_value`, `next_result` (`pendiente|sostiene|no_sostiene|no_medible`), `next_evaluated_at`, `status` (`borrador|en_seguimiento|medido|no_medible`), `effect_state` (`pendiente|medido|no_medible`), `effect_value`, `effect_measured_at`, `cites_decision_id`, `created_by/at`, `updated_by/at`, `published_by/at`. Checks de coherencia de alcance, cita distinta de sí misma, publicación ligada a estado no borrador y estados de efecto; `analysis_manager_decisions_guard` bloquea `DELETE` siempre, en borrador permite editar campos de negocio, en publicada solo permite completar `after`/`effect`/`next`/`status` de medición una sola vez y prohíbe tocar contenido/periodo/antes/publicación; `analysis_manager_decisions_citation_guard` exige que la cita exista, esté publicada y sea distinta.
6. **`analysis_decision_audit_events`** — append-only: `id`, `decision_id`, `action` (catálogo del contrato), `actor_id` nullable (null = sistema), `actor_name` snapshot, `occurred_at`, `scope_snapshot`, `detail`. Inmutable.
7. **`analysis_export_audit_events`** — append-only de exportaciones e impresiones: `id`, `report_id`, `period_month`, `format` (`csv|impresion`), `scope` (`flota|unidad`), `unit_id`/`unit_code`, `filters`, `row_count` (solo csv), `actor_id`, `actor_name` snapshot, `exported_at`. Checks de alcance y `row_count` nulo en impresión. Inmutable.
8. **`analysis_monthly_close_queue`** — cola de cierre por `period_month` PK: `status` (`pendiente|en_proceso`), `requested_at`, `started_at`, `attempts`, `next_attempt_at`, `last_error`, `first_deferred_at`; check de reclamo coherente; índices parciales de vencidas y reclamadas.

**Columnas nuevas en `company_settings`:** `monthly_min_comparable_trips INTEGER NOT NULL DEFAULT 3 CHECK BETWEEN 1 AND 100` y `monthly_min_comparable_km NUMERIC(10,1) NOT NULL DEFAULT 100.0 CHECK >= 0 AND <= 100000`. Sin backfill; aditivas y reversibles. No se expone superficie de administración en `/analisis`; el administrador permanece fuera de la API de E06.

### SQL propuesto (resumen ejecutable; el contrato detalla columnas y checks)

```sql
-- migrate:up
SET lock_timeout = '5s';

ALTER TABLE company_settings
  ADD COLUMN monthly_min_comparable_trips INTEGER NOT NULL DEFAULT 3
    CHECK (monthly_min_comparable_trips BETWEEN 1 AND 100),
  ADD COLUMN monthly_min_comparable_km NUMERIC(10, 1) NOT NULL DEFAULT 100.0
    CHECK (monthly_min_comparable_km >= 0 AND monthly_min_comparable_km <= 100000);

CREATE FUNCTION analysis_immutable_reject_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Tabla inmutable de análisis E06: % no está permitido.', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TABLE analysis_monthly_reports (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  period_month DATE NOT NULL UNIQUE
    CHECK (period_month = date_trunc('month', period_month)::date),
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at TIMESTAMPTZ NOT NULL CHECK (closed_at <= generated_at),
  close_reason TEXT NOT NULL CHECK (close_reason IN ('viajes_congelados', 'ventana_vencida')),
  timezone TEXT NOT NULL DEFAULT 'America/Mexico_City',
  reconciliation_hours INTEGER NOT NULL CHECK (reconciliation_hours BETWEEN 1 AND 720),
  min_comparable_trips INTEGER NOT NULL CHECK (min_comparable_trips BETWEEN 1 AND 100),
  min_comparable_km NUMERIC(10, 1) NOT NULL CHECK (min_comparable_km >= 0),
  calculator_version INTEGER NOT NULL CHECK (calculator_version >= 1),
  tracker_definition_code TEXT NOT NULL CHECK (tracker_definition_code IN ('vinculo_vigente_en_mes')),
  tracker_definition_status TEXT NOT NULL CHECK (tracker_definition_status IN ('propuesta_pendiente', 'aprobada')),
  method_note TEXT NOT NULL CHECK (length(btrim(method_note)) > 0),
  empty BOOLEAN NOT NULL,
  source_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(source_snapshot) = 'object'),
  coverage JSONB NOT NULL CHECK (jsonb_typeof(coverage) = 'object'),
  fleet_context JSONB NOT NULL CHECK (jsonb_typeof(fleet_context) = 'object'),
  fleet_metrics JSONB NOT NULL CHECK (jsonb_typeof(fleet_metrics) = 'object'),
  unit_coverage JSONB NOT NULL CHECK (jsonb_typeof(unit_coverage) = 'object'),
  out_of_period JSONB NOT NULL DEFAULT '{"count":0,"trips":[]}'::jsonb
    CHECK (jsonb_typeof(out_of_period) = 'object')
);

CREATE TABLE analysis_monthly_unit_reports (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  report_id UUID NOT NULL REFERENCES analysis_monthly_reports(id) ON DELETE CASCADE,
  period_month DATE NOT NULL REFERENCES analysis_monthly_reports(period_month) ON DELETE CASCADE,
  unit_id UUID NOT NULL REFERENCES units(id),
  unit_code TEXT NOT NULL,
  unit_plate TEXT,
  unit_is_active BOOLEAN NOT NULL,
  has_tracker BOOLEAN NOT NULL DEFAULT false,
  comparability_state TEXT NOT NULL CHECK (comparability_state IN
    ('comparable', 'sin_referencia', 'muestra_insuficiente', 'sin_datos_suficientes')),
  comparable BOOLEAN NOT NULL CHECK (comparable = (comparability_state = 'comparable')),
  sample_status TEXT NOT NULL CHECK (sample_status IN ('suficiente', 'insuficiente', 'sin_datos')),
  comparable_trips INTEGER NOT NULL CHECK (comparable_trips >= 0),
  total_trips INTEGER NOT NULL CHECK (total_trips >= 0),
  period_distance_km NUMERIC(12, 2) NOT NULL CHECK (period_distance_km >= 0),
  has_reference BOOLEAN NOT NULL CHECK (has_reference = (reference_l100km IS NOT NULL)),
  reference_l100km NUMERIC(5, 2) CHECK (reference_l100km IS NULL OR reference_l100km BETWEEN 0.01 AND 100.00),
  reference_source TEXT NOT NULL CHECK (reference_source IN ('fuel_segment_comparisons', 'units_snapshot', 'ninguna')),
  consumption JSONB NOT NULL CHECK (jsonb_typeof(consumption) = 'object'),
  deviation JSONB NOT NULL CHECK (jsonb_typeof(deviation) = 'object'),
  expected_time JSONB NOT NULL CHECK (jsonb_typeof(expected_time) = 'object'),
  arrival JSONB NOT NULL CHECK (jsonb_typeof(arrival) = 'object'),
  comparisons JSONB NOT NULL CHECK (jsonb_typeof(comparisons) = 'object'),
  coverage JSONB NOT NULL CHECK (jsonb_typeof(coverage) = 'object'),
  raw_data JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(raw_data) = 'object'),
  CONSTRAINT analysis_monthly_unit_reports_report_unit_key UNIQUE (report_id, unit_id),
  CONSTRAINT analysis_monthly_unit_reports_period_unit_key UNIQUE (period_month, unit_id),
  CONSTRAINT analysis_monthly_unit_reports_trips_check CHECK (comparable_trips <= total_trips),
  CONSTRAINT analysis_monthly_unit_reports_reference_check CHECK ((reference_l100km IS NULL) = (reference_source = 'ninguna'))
);

CREATE TABLE analysis_monthly_report_trips (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  report_id UUID NOT NULL REFERENCES analysis_monthly_reports(id) ON DELETE CASCADE,
  period_month DATE NOT NULL,
  unit_id UUID NOT NULL REFERENCES units(id),
  trip_id UUID NOT NULL REFERENCES trips(id),
  trip_number INTEGER NOT NULL,
  operational_date DATE NOT NULL,
  trip_status TEXT NOT NULL CHECK (trip_status IN ('asignado', 'en_curso', 'cerrado', 'cancelado')),
  comparable BOOLEAN NOT NULL,
  label TEXT NOT NULL CHECK (label IN ('comparable','cancelado','excluido','incompleto','sin_veredicto','resumen_pendiente','resumen_en_calculo','sin_congelar','viaje_abierto','sin_ruta','evidencia_insuficiente','fuera_de_periodo')),
  reason_code TEXT CHECK (reason_code IS NULL OR reason_code IN ('cancelado','excluido','incompleto','sin_veredicto','resumen_pendiente','resumen_en_calculo','sin_congelar','viaje_abierto','sin_ruta_planeada','sin_puntos_validos','puntos_insuficientes','tiempo_incompleto','fuera_de_periodo')),
  reason_detail TEXT,
  is_load_only BOOLEAN NOT NULL DEFAULT false,
  delivery_stop_count INTEGER NOT NULL DEFAULT 0 CHECK (delivery_stop_count >= 0),
  verdict TEXT CHECK (verdict IS NULL OR verdict IN ('completo','incompleto','excluido')),
  verdict_frozen_at TIMESTAMPTZ,
  excluded_by UUID REFERENCES users(id),
  excluded_by_name TEXT,
  excluded_at TIMESTAMPTZ,
  exclusion_reason TEXT,
  cancelled_at TIMESTAMPTZ,
  cancel_reason TEXT,
  summary_status TEXT CHECK (summary_status IS NULL OR summary_status IN ('pendiente','en_calculo','listo')),
  summary_calculated_at TIMESTAMPTZ,
  content_frozen_at TIMESTAMPTZ,
  fuel_frozen_at TIMESTAMPTZ,
  metrics JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metrics) = 'object'),
  fuel JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(fuel) = 'object'),
  CONSTRAINT analysis_monthly_report_trips_report_trip_key UNIQUE (report_id, trip_id),
  CONSTRAINT analysis_monthly_report_trips_comparable_check CHECK (
    comparable = (label = 'comparable')
    AND ((comparable AND reason_code IS NULL) OR (NOT comparable AND reason_code IS NOT NULL))
  ),
  CONSTRAINT analysis_monthly_report_trips_period_check CHECK (
    (reason_code = 'fuera_de_periodo' AND label = 'fuera_de_periodo' AND NOT comparable)
    OR (reason_code IS DISTINCT FROM 'fuera_de_periodo'
        AND operational_date >= date_trunc('month', period_month)::date
        AND operational_date < (period_month + interval '1 month')::date)
  )
);

CREATE TABLE analysis_monthly_report_segments (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  report_id UUID NOT NULL REFERENCES analysis_monthly_reports(id) ON DELETE CASCADE,
  period_month DATE NOT NULL,
  unit_id UUID NOT NULL REFERENCES units(id),
  segment_id UUID NOT NULL,
  segment_status TEXT NOT NULL CHECK (segment_status IN ('abierto', 'cerrado')),
  opened_at TIMESTAMPTZ NOT NULL,
  closed_at TIMESTAMPTZ,
  liters NUMERIC(12, 2) CHECK (liters IS NULL OR liters >= 0),
  cost_mxn NUMERIC(14, 2) CHECK (cost_mxn IS NULL OR cost_mxn >= 0),
  completeness TEXT NOT NULL CHECK (completeness IN ('sin_calcular', 'completo', 'incompleto')),
  incomplete_reasons JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(incomplete_reasons) = 'array'),
  reason_codes JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(reason_codes) = 'array'),
  frozen_at TIMESTAMPTZ,
  calculated_at TIMESTAMPTZ,
  attribution_kind TEXT NOT NULL DEFAULT 'reparto_del_tramo' CHECK (attribution_kind = 'reparto_del_tramo'),
  CONSTRAINT analysis_monthly_report_segments_report_segment_key UNIQUE (report_id, segment_id),
  CONSTRAINT analysis_monthly_report_segments_open_check CHECK ((segment_status = 'abierto') = (closed_at IS NULL))
);

CREATE TABLE analysis_manager_decisions (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 500),
  metric TEXT NOT NULL CHECK (metric IN ('consumo','desvio_sostenido','diferencia_esperada_tiempo','arribo_por_parada')),
  scope TEXT NOT NULL CHECK (scope IN ('unidad', 'flota')),
  unit_id UUID REFERENCES units(id),
  effect_period DATE NOT NULL CHECK (effect_period = date_trunc('month', effect_period)::date),
  before_period DATE NOT NULL CHECK (before_period = (effect_period - interval '1 month')::date),
  before_state TEXT NOT NULL CHECK (before_state IN ('comparable', 'no_comparable', 'pendiente_cierre')),
  before_value JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(before_value) = 'object'),
  after_period DATE NOT NULL CHECK (after_period = effect_period),
  after_state TEXT NOT NULL DEFAULT 'pendiente_cierre' CHECK (after_state IN ('pendiente_cierre', 'comparable', 'no_comparable')),
  after_value JSONB CHECK (after_value IS NULL OR jsonb_typeof(after_value) = 'object'),
  after_filled_at TIMESTAMPTZ,
  next_period DATE NOT NULL CHECK (next_period = (effect_period + interval '1 month')::date),
  next_state TEXT NOT NULL DEFAULT 'pendiente_cierre' CHECK (next_state IN ('pendiente_cierre', 'comparable', 'no_comparable')),
  next_value JSONB CHECK (next_value IS NULL OR jsonb_typeof(next_value) = 'object'),
  next_result TEXT NOT NULL DEFAULT 'pendiente' CHECK (next_result IN ('pendiente', 'sostiene', 'no_sostiene', 'no_medible')),
  next_evaluated_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'borrador' CHECK (status IN ('borrador', 'en_seguimiento', 'medido', 'no_medible')),
  effect_state TEXT NOT NULL DEFAULT 'pendiente' CHECK (effect_state IN ('pendiente', 'medido', 'no_medible')),
  effect_value JSONB CHECK (effect_value IS NULL OR jsonb_typeof(effect_value) = 'object'),
  effect_measured_at TIMESTAMPTZ,
  cites_decision_id UUID REFERENCES analysis_manager_decisions(id),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_by UUID REFERENCES users(id),
  published_at TIMESTAMPTZ,
  CONSTRAINT analysis_manager_decisions_scope_check CHECK (
    (scope = 'unidad' AND unit_id IS NOT NULL) OR (scope = 'flota' AND unit_id IS NULL)
  ),
  CONSTRAINT analysis_manager_decisions_citation_self_check CHECK (cites_decision_id IS NULL OR cites_decision_id <> id),
  CONSTRAINT analysis_manager_decisions_publication_check CHECK (
    (status = 'borrador' AND published_at IS NULL AND published_by IS NULL)
    OR (status <> 'borrador' AND published_at IS NOT NULL AND published_by IS NOT NULL)
  ),
  CONSTRAINT analysis_manager_decisions_effect_check CHECK (
    (status = 'borrador' AND effect_state = 'pendiente' AND after_state = 'pendiente_cierre' AND after_value IS NULL)
    OR (status = 'en_seguimiento' AND effect_state = 'pendiente' AND after_state = 'pendiente_cierre')
    OR (status = 'medido' AND effect_state = 'medido' AND after_state = 'comparable'
        AND effect_value IS NOT NULL AND after_value IS NOT NULL)
    OR (status = 'no_medible' AND effect_state = 'no_medible' AND after_state = 'no_comparable'
        AND effect_value IS NOT NULL AND after_value IS NOT NULL)
  ),
  CONSTRAINT analysis_manager_decisions_after_check CHECK (
    (after_state = 'pendiente_cierre') = (after_value IS NULL)
    AND ((after_value IS NULL) = (after_filled_at IS NULL))
  ),
  CONSTRAINT analysis_manager_decisions_next_check CHECK (
    (next_state = 'pendiente_cierre') = (next_value IS NULL)
    AND (next_result = 'pendiente' OR next_value IS NOT NULL)
  ),
  CONSTRAINT analysis_manager_decisions_effect_coherent CHECK (
    (effect_state = 'pendiente') = (effect_value IS NULL)
    AND (effect_state = 'pendiente') = (effect_measured_at IS NULL)
  )
);

CREATE TABLE analysis_decision_audit_events (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  decision_id UUID NOT NULL REFERENCES analysis_manager_decisions(id),
  action TEXT NOT NULL CHECK (action IN ('creada','actualizada','publicada','correccion_creada','citada_por','antes_capturado','despues_calculado','periodo_siguiente_evaluado','estado_cambiado')),
  actor_id UUID REFERENCES users(id),
  actor_name TEXT NOT NULL CHECK (length(btrim(actor_name)) > 0),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  scope_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(scope_snapshot) = 'object'),
  detail JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(detail) = 'object')
);

CREATE TABLE analysis_export_audit_events (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  report_id UUID NOT NULL REFERENCES analysis_monthly_reports(id),
  period_month DATE NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('csv', 'impresion')),
  scope TEXT NOT NULL CHECK (scope IN ('flota', 'unidad')),
  unit_id UUID REFERENCES units(id),
  unit_code TEXT,
  filters JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(filters) = 'object'),
  row_count INTEGER CHECK (row_count IS NULL OR row_count >= 0),
  actor_id UUID NOT NULL REFERENCES users(id),
  actor_name TEXT NOT NULL CHECK (length(btrim(actor_name)) > 0),
  exported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT analysis_export_audit_scope_check CHECK (
    (scope = 'unidad' AND unit_id IS NOT NULL) OR (scope = 'flota' AND unit_id IS NULL)
  ),
  CONSTRAINT analysis_export_audit_row_count_check CHECK (format = 'csv' OR row_count IS NULL)
);

CREATE TABLE analysis_monthly_close_queue (
  period_month DATE PRIMARY KEY CHECK (period_month = date_trunc('month', period_month)::date),
  status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'en_proceso')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error TEXT,
  first_deferred_at TIMESTAMPTZ,
  CONSTRAINT analysis_monthly_close_queue_claim_check CHECK (status <> 'en_proceso' OR started_at IS NOT NULL)
);

-- Índices, triggers de inmutabilidad/guard de decisiones, y demás checks según contract.yaml.
-- migrate:down (tolerante): DO $$ ... to_regclass ... DROP TRIGGER IF EXISTS ... $$; DROP TABLE IF EXISTS
-- en orden inverso; DROP FUNCTION IF EXISTS ... CASCADE; DROP COLUMN IF EXISTS de company_settings.
RESET lock_timeout;
```

El detalle completo de columnas, constraints, índices, triggers y `down` tolerante vive en `tables_created_by_this_epic` de [contract.yaml](contract.yaml). El `down` usa `DO $$ BEGIN IF to_regclass('tabla') IS NOT NULL THEN DROP TRIGGER IF EXISTS ... ON tabla; END IF; END $$;`, `DROP TABLE IF EXISTS` en orden hijo→padre, `DROP FUNCTION IF EXISTS ... CASCADE` y `DO` con `to_regclass('company_settings')` para `DROP COLUMN IF EXISTS` de las dos columnas nuevas; no requiere tocar datos de otras tablas.

### Propiedad de esquema

| Lado | Tablas y columnas |
|---|---|
| `E06` crea y escribe | `analysis_monthly_reports`, `analysis_monthly_unit_reports`, `analysis_monthly_report_trips`, `analysis_monthly_report_segments`, `analysis_manager_decisions`, `analysis_decision_audit_events`, `analysis_export_audit_events`, `analysis_monthly_close_queue` y `company_settings.monthly_min_comparable_trips/km`. |
| `E06` lee | `trips`, `units`, `users`, `analysis_trip_summaries`, `trip_verdicts`, `fuel_segments`, `fuel_segment_trips`, `fuel_segment_comparisons`, `company_settings`, `device_links`, `devices`. |
| `E06` no escribe | `trips`, `trip_verdicts`, `analysis_trip_summaries`, `telemetry_points`, `geofence_events`, `trip_planned_routes`, `trip_stops`, `orders`, `fuel_segments`, `fuel_segment_trips`, `fuel_segment_comparisons`, `fuel_segment_recalc_requests`, `units`, `device_links`, `devices`. |

### Límites e invariantes en el esquema

- Unicidad de periodo (`analysis_monthly_reports.period_month`) y de periodo/unidad y periodo/viaje/segmento en snapshots → un informe inmutable por periodo/unidad/flota.
- Triggers inmutables en todas las tablas de informe/snapshot y auditoría → `E06-REQ-18`, `E06-REQ-12`, `E06-REQ-60`.
- `analysis_manager_decisions_guard` y `analysis_manager_decisions_citation_guard` → borrador editable solo dueño (API), publicada inmutable con medición idempotente, cita solo a decisión publicada (`E06-REQ-60`, `E06-REQ-61`).
- Checks de coherentes de alcance, métrica de la matriz, periodos `before/after/next`, estados de efecto y de snapshots → `E06-REQ-54`..`57`, `E06-REQ-63`, `E06-REQ-65`.
- `CHECK comparable = (label='comparable')`, `reason_code` obligatorio sii no comparable, y `fuera_de_periodo` solo con `operational_date` fuera del mes → `INV-9`, `E06-REQ-17`, `E06-REQ-41`.
- `attribution_kind='reparto_del_tramo'` en snapshots de segmentos y en JSONB de combustible → `INV-7`.
- Sin columna de empresa → `AD-1`, `INV-15`.

## Component and state flows

### Arquitectura de módulo y paquete

- **`@geokontrol/analysis`** suma módulos puros sin dependencias externas (`@geokontrol/core` y helpers de `@geokontrol/fuel`/`@geokontrol/telemetry` ya existentes):
  - `monthly/calendar.ts`: validación `YYYY-MM`, límites de mes local, `retentionStartMonth`, `deadlineAt`, `previousMonth`/`sameMonthLastYear`, `monthEndUtc`.
  - `monthly/classify.ts`: clasificación de viaje comparable y catálogo de motivos/etiquetas; agrupación por `operational_date`; detección de fuera de periodo.
  - `monthly/aggregate.ts`: fórmulas de consumo, desvío, tiempo, arribo, flota y estados de muestra/referencia (propuesta `A-E06-2`).
  - `monthly/comparisons.ts`: comparación contra mes anterior y mismo mes del año anterior con estados `comparable|no_comparable|sin_comparacion`.
  - `monthly/trackers.ts`: predicado `has_tracker` y cobertura de unidades (propuesta `A-E06-1`).
  - `decisions/measure.ts`: captura de `before`/`after`/`next`, medición de efecto, dirección, redondeos y motivos `no_medible`.
- **`apps/api/src/analysis/monthly/`** (módulo `análisis`): `routes.ts` (o registro en `routes.ts` de E08), `reads.ts`, `builder.ts`, `reconcile.ts`, `decisions.ts`, `export.ts`, `lock.ts`. Solo lee fuentes y solo escribe tablas E06.
- **`apps/worker/src/jobs/analysis-monthly.ts`** + `analysis-monthly-client.ts`: trabajo programado que llama a la costura interna; no contiene aritmética ni cliente OSRM.
- **`apps/web/src/pages/analisis/comparacion-historica/`** (cuando se construya): rutas hijas `informe`, `unidad`, `no-comparables`, `decisiones`, `trimestral`, `imprimir`; consume endpoints E06 y `GET /api/v1/fuel/units`; enlace a ficha `E08`.

### Estados del periodo mensual

```mermaid
stateDiagram-v2
  [*] --> en_conciliacion : mes en curso o mes terminado sin reporte
  en_conciliacion --> cerrado : termina el mes y viajes congelados/listos o vence deadlineAt (fin de mes + verdict_reconciliation_hours)
  cerrado --> cerrado : informe inmutable, sin recálculo
```

- Un periodo sin fila en `analysis_monthly_reports` se lee `en_conciliacion` con `closeDeadlineAt` calculado; las lecturas nunca lo cierran ni calculan.
- El cierre se persiste una sola vez con `generated_at = closed_at = now` y `close_reason` (`viajes_congelados` si se anticipó por congelamiento; `ventana_vencida` si venció el deadline). Un mes sin viajes cierra vacío al terminar el mes (`empty=true`).

### Cierre mensual automático

```mermaid
sequenceDiagram
  participant W as worker analysis-monthly (600 s)
  participant API as apps/api (analysis/monthly)
  participant DB as PostgreSQL
  participant S as analysis_trip_summaries (E08)
  participant F as fuel_* (E04)
  participant V as trip_verdicts (E05)
  participant D as device_links/devices (E07)
  W->>API: POST /api/v1/internal/analysis/monthly/reconcile { measureDecisions:true }
  API->>DB: pg_try_advisory_lock(20261228)
  API->>DB: descubrir/elegir meses (más reciente primero, máx 3, presupuesto 8000 ms)
  API->>DB: reclamar analysis_monthly_close_queue (o crear al fallar)
  API->>S: SELECT content/fuel/freeze de viajes del mes
  API->>F: SELECT piezas, tramos, comparaciones vigentes y referencia
  API->>V: SELECT veredicto/frozen_at/exclusión
  API->>D: SELECT vínculo vigente en el mes (has_tracker)
  API->>API: @geokontrol/analysis agrega y arma snapshots
  API->>DB: INSERT informe + unit_reports + report_trips + report_segments (tx REPEATABLE READ)
  API->>DB: DELETE fila de cola (misma tx)
  API->>DB: medir decisiones publicadas (after/next) desde informes cerrados
  API-->>W: { closed, remaining, failed, decisionsMeasured, decisionsNextEvaluated }
```

1. El worker llama cada 600 s bajo `pg_try_advisory_lock(20261229)`; el servidor toma el lock de sesión `20261228` en conexión dedicada; si está ocupado responde 200 con contadores en cero (mismo patrón que `reconcile.ts` de E08/E04).
2. Descubre meses calendario ya terminados dentro de la retención (`retentionStartMonth..mes anterior local`) sin reporte y los ordena del más reciente al más antiguo; prioriza los que tienen fila en `analysis_monthly_close_queue` vencida (`next_attempt_at <= now`) o `en_proceso` abandonada (`started_at < now - 5 min`). Tope `ANALYSIS_MONTHLY_RECONCILE_BATCH_SIZE = 3` y presupuesto `8000 ms` comprobado antes de cada periodo.
3. Elegibilidad: `now >= monthEndLocal` y (`allFrozenAndListo` o `now >= deadlineAt`). `allFrozenAndListo` exige que no haya viajes del mes en `asignado`/`en_curso`, y que todo viaje `cerrado`/`cancelado` tenga `trip_verdicts.frozen_at` no nulo y `analysis_trip_summaries.status='listo'` con `content_frozen_at` no nulo y (`fuel_frozen_at` no nulo o `fuel.status='sin_atribucion'`). Un mes sin viajes cumple vacuamente. `deadlineAt = monthEndLocal(UTC) + verdict_reconciliation_hours`.
4. Backfill histórico: si el mes no es el recién vencido y hay viajes terminales con resumen `pendiente`/`en_calculo` o ausente con cola E08 activa (`next_attempt_at <= now()`), el periodo se posterga anotando `first_deferred_at` y reprogramando la cola; pasadas `ANALYSIS_MONTHLY_BACKFILL_WAIT_HOURS = 24` desde `first_deferred_at` se cierra igual listando pendientes como no comparables. El cierre por deadline de un mes vivo nunca espera pendientes (`E06-REQ-19`).
5. Reclamo/claim: si existe fila de cola vencida o abandonada se marca `en_proceso` con `started_at`; si falla el builder se actualiza a `pendiente` con `attempts+1`, `last_error` y `next_attempt_at` con espera 15/30/60 min (tope 60 tras el cuarto intento, sigue reintentando en ciclo operativo). Al cerrar con éxito se borra la fila de cola en la misma transacción; la unicidad de `period_month` hace idempotente una doble invocación.
6. El builder lee una instantánea coherente en transacción `REPEATABLE READ`, arma los snapshots con `@geokontrol/analysis` (sin OSRM ni telemetría cruda), inserta cabecera + filas hijas y borra la cola. Un mes ya reportado no se vuelve a tocar: la rama de lectura devuelve el snapshot existente; el constructor no recalcula informes cerrados aunque cambie la referencia vigente de la unidad (`E06-REQ-18`, `E06-REQ-33`).

### Estados de la decisión de gerencia

```mermaid
stateDiagram-v2
  [*] --> borrador : dueño crea (before capturado o pendiente_cierre)
  borrador --> borrador : dueño edita; recalcula before si cambia periodo/métrica/alcance/unidad
  borrador --> en_seguimiento : dueño publica y periodo de efecto aún no cierra
  borrador --> medido : dueño publica con periodo de efecto cerrado y comparable
  borrador --> no_medible : dueño publica con periodo de efecto cerrado sin dato comparable
  en_seguimiento --> medido : cierra periodo de efecto (worker) comparable
  en_seguimiento --> no_medible : cierra periodo de efecto sin dato comparable
  medido --> medido : cierra periodo siguiente y se registra sostiene/no_sostiene (nextPeriod)
  no_medible --> no_medible : solo corrección por decisión nueva que cita
```

- **Borrador:** solo el dueño lo crea/edita (PATCH); `citesDecisionId` se fija al crear. Editar campos de negocio recaptura `before` desde el informe cerrado de `effect_period - 1 mes`; si el informe previo no existe aún (`before_state='pendiente_cierre'`) el borrador se guarda pero no puede publicarse (`409 DECISION_BEFORE_PENDING`) hasta que el mes previo cierre y el dueño actualice el borrador. Si el informe previo existe pero la unidad/métrica no es comparable, `before_state='no_comparable'` con motivo y la publicación se permite (la decisión quedará `no_medible` si el después tampoco es comparable).
- **Publicación:** transacción con `SELECT ... FOR UPDATE` de la fila; revalida estado borrador y `before_state != 'pendiente_cierre'`; sella `published_by/at`; si `analysis_monthly_reports(effect_period)` existe computa `after`/`effect` en la misma transacción y fija estado `medido` o `no_medible`; si no existe queda `en_seguimiento`. Audita `publicada` y `estado_cambiado`; si cita una decisión publicada, agrega `citada_por` en la citada. La publicada no admite PATCH ni DELETE (`409 DECISION_IMMUTABLE` / trigger); una corrección es una decisión nueva creada con `citesDecisionId` (audita `correccion_creada` en la nueva y `citada_por` en la anterior al publicarse).
- **Medición automática:** dentro del endpoint interno (y al publicar si el periodo ya cerró), por cada decisión publicada con `after_state='pendiente_cierre'` cuyo `effect_period` ya tiene informe cerrado, lee el snapshot del informe (unidad o flota) y su métrica, escribe `after_state`, `after_value`, `after_filled_at`, `effect_state`, `effect_value`, `effect_measured_at` y `status` si corresponde, con evento de auditoría `despues_calculado`/`estado_cambiado` (actor sistema: `actor_id NULL`, `actor_name 'sistema'`). Cuando cierra `next_period`, evalúa `sostiene`/`no_sostiene`/`no_medible` y escribe `next_state/next_value/next_result/next_evaluated_at` con `periodo_siguiente_evaluado`. El guard permite solo completar estos campos de medición una vez; nunca reescribe antes, contenido, periodos ni publicación. Idempotente por estado.
- **No modifica datos operativos:** crear/editar/publicar/medir decisiones solo escribe las tablas de decisiones/auditoría; no toca viajes, telemetría, veredictos, combustible, referencias ni informes (`E06-REQ-66`).

### Lectura del informe y exportación

```mermaid
flowchart LR
  A["GET /api/v1/analysis/monthly"] --> B{"¿Existe reporte para month?"}
  B -->|No| C["MonthlyPeriodMeta en_conciliacion; report=null; sin cifras"]
  B -->|Sí| D["Lee analysis_monthly_reports + unit_reports (+ trips/segments filtrados)"]
  D --> E["MonthlyFleetReport con snapshot congelado"]
  E --> F["GET /monthly/units/:unitId → MonthlyUnitView"]
  E --> G["GET /monthly/non-comparables → NonComparableListResponse"]
  E --> H["GET /monthly/export → CSV + INSERT export audit (misma tx)"]
  E --> I["Vista /imprimir → POST /monthly/print-audit (format=impresion)"]
```

- Las lecturas públicas solo consultan tablas de E06 (y `users` para nombres vivos de decisiones/actores) en transacción de solo lectura; no ejecutan el constructor, no leen telemetría cruda, no llaman a `E04`/`E05`/`E08` por HTTP ni a OSRM.
- El CSV se genera en memoria desde el snapshot cerrado (flota ≤ decenas de unidades; viajes del mes acotados); inserta `analysis_export_audit_events` en la misma transacción antes de responder y expone `X-Export-Audit-Id`/`X-Export-Audit-At`; si la inserción falla responde 500 y no entrega archivo. La impresión registra `format='impresion'` solo al confirmar la acción en la vista imprimible (`UX-OQ-06` adoptado).
- El enlace «Abrir viaje» lleva a `/analisis/planeado-contra-real?modo=lista&unitId=<uuid>&from=<operationalDate>&to=<operationalDate>&trip=<uuid>`; `E08` ya acepta `from`/`to` dentro de la retención y su ficha sin recalcular (`GAP-E06-UX-09` resuelto sin cambio de contrato).

## Monthly aggregation formulas and comparability

Las fórmulas exactas son la propuesta `A-E06-2` para `E06-OQ-10` y la definición de unidad con rastreador es la propuesta `A-E06-1` para `E06-OQ-09`; ambas quedan documentadas con decisión pendiente de firma del dueño en [Open questions](#open-questions) y en `open_questions` de [contract.yaml](contract.yaml). No se presentan como reglas de producto cerradas; si el dueño elige otra variante cambia el predicado/módulo puro y la versión de calculadora, sin migración de esquema.

### Clasificación del viaje en el mes `M`

Un viaje pertenece al mes por `trips.operational_date` dentro de `[primer día de M, primer día de M+1)` (fechas locales `DATE`). Viajes con `closed_at`/`cancelled_at` en `M` pero `operational_date` fuera de `M` se guardan aparte con `reason_code='fuera_de_periodo'` y no suman en totales ni promedios (`E06-REQ-17`).

**Comparable** si y solo si: `trips.status='cerrado'`, existe `trip_verdicts` con `verdict='completo'`, existe `analysis_trip_summaries` con `status='listo'`, `content_frozen_at IS NOT NULL` y `content` legible, y en `content` `time.complete=true` y `corridor.deviation.complete=true`. En cualquier otro caso es **no comparable**, con prioridad de etiqueta/motivo:

1. `cancelado` (`trips.status='cancelado'`, con `cancelledAt`/`cancelReason`, sin métricas).
2. `excluido` (`trip_verdicts.verdict='excluido'`, con `exclusionReason`, `excludedByName`, `excludedAt` de `evaluated_at`/`frozen_at`; datos disponibles marcados no comparable).
3. `incompleto` (`verdict='incompleto'`, detalle con motivos del veredicto).
4. `sin_veredicto` (sin fila `trip_verdicts`).
5. `resumen_pendiente` / `resumen_en_calculo` (sin fila o `status` pendiente/en_calculo; no se calcula al leer).
6. `sin_congelar` (resumen listo pero `content_frozen_at IS NULL` al vencer la ventana; `E06-REQ-19`, `E06-REQ-46`).
7. `viaje_abierto` (`trips.status` en `asignado`/`en_curso`).
8. `sin_ruta_planeada` (etiqueta `sin_ruta`, motivo E08 `sin_ruta_planeada`).
9. `evidencia_insuficiente` (`sin_puntos_validos`, `puntos_insuficientes`, `tiempo_incompleto`; detalle conserva el código E08).
10. `fuera_de_periodo` (no comparable por definición).

Ninguno entra en totales, promedios ni comparaciones (`E06-REQ-41`, `INV-9`); todos se conservan en `analysis_monthly_report_trips` con su snapshot y se listan en `/monthly/non-comparables` con filtros y conteo por motivo. Los viajes de solo carga comparables (`isLoadOnly=true`, sin paradas de entrega) suman consumo, desvío y tiempo del viaje y no aportan arribo (`E06-REQ-47`).

### Fórmulas por unidad (`A-E06-2`)

- **Consumo del periodo (reparto del tramo, `INV-7`):** sobre piezas `fuel_segment_trips` de viajes comparables del mes cuya `fuel_segments` esté `cerrado` y `completeness='completo'`: `consumo_L100km = round(Σ liters_attributed / Σ distance_m × 100, 4)`; si `Σ distance_m = 0` o no hay piezas → `null` con motivo (`sin_km`, `sin_consumo`, `sin_atribucion`, `tramo_abierto`, `atribucion_en_calculo`). Tramos abiertos o cerrados no completos se excluyen y se listan en `incompleteSegments` con los motivos de `E04` (`E06-REQ-25`). Presentación `consumptionKmPerL = l100kmToKmPerL(consumo)` (4 decimales, una sola conversión, `E06-REQ-30`). Ceros: `sin atribución` es `null`, nunca `0 L` ni `$0.00`; `0` litros de un tramo cerrado no se rotula sin atribución.
- **Referencia usada (conservada):** `reference_l100km` de `fuel_segment_comparisons` vigente (`is_current`) del tramo completo usado evaluado más recientemente; si no hay, snapshot de `units.fuel_reference_l100km` (`source='units_snapshot'`); si ambas nulas → `sin_referencia` (`E06-REQ-34`). `referenceKmPerL` derivado con la misma conversión. `deviationPct = round(((consumo − referencia) / referencia) × 100, 2)` con signo (positivo = consume más L/100 km que la referencia; `E06-REQ-32`). La referencia queda copiada en `analysis_monthly_unit_reports.reference_l100km`, en `consumption` y en cada `MonthlyTripFuelItem.referenceL100km`; cambiar después `units.fuel_reference_l100km` no altera el informe (`E06-REQ-33`).
- **Desvío geométrico sostenido:** sobre viajes comparables: `sustainedExitsTotal = Σ corridor.deviation.sustainedExits`, `distanceOutsideMTotal = Σ distanceOutsideM`, `timeOutsideSecondsTotal = Σ timeOutsideSeconds`, `timeOutsideMinutesTotal = roundSignedMinutes(timeOutsideSecondsTotal)`; promedios `distanceOutsideMTotal / measuredTrips` (1 decimal), `timeOutsideMinutesTotal / measuredTrips` (minutos enteros), `sustainedExitsTotal / measuredTrips` (2 decimales). Cero es válido con viajes comparables y `deviation.complete=true` («sin desvío sostenido»); no se recalcula geometría ni histéresis (`E06-REQ-26`).
- **Diferencia esperada de tiempo (nunca «desvío»):** sobre viajes comparables: `totalDiffSeconds = Σ time.totalDiffSeconds`, `totalDiffMinutes = roundSignedMinutes(totalDiffSeconds)`, `averageDiffMinutes = roundSignedMinutes(totalDiffSeconds / measuredTrips)`; valores firmados (positivo = real posterior o más largo que el plan), etiqueta `diferencia_esperada` (`E06-REQ-27`).
- **Arribo por parada o pedido:** sobre viajes comparables, paradas de entrega con `hasEta=true` y `hasArrival=true` (`arrivalDiffSeconds`/`arrivalDiffMinutes` de `E08`): `measuredStops` conteo, `arrivalDiffSecondsTotal = Σ`, `arrivalDiffMinutesTotal = roundSignedMinutes(total)`, `averageArrivalDiffMinutes = roundSignedMinutes(segundos / measuredStops)`. `measuredOrders` cuenta pedidos de paradas medidas; `totalStops`/`totalOrders` incluyen paradas no medidas (excluidas con motivo `sin_arribo`/`sin_eta_planeado`); si `excludedStops > 0` el bloque queda `complete=false` y no comparable (`INV-9`). Viajes de solo carga no aportan paradas; si todos los comparables son solo carga, `value=null` con motivo `sin_paradas_de_entrega`. El promedio es por parada (las órdenes de una parada comparten timestamp); `measuredOrders` se publica como contexto (`E06-REQ-28`, `E06-REQ-47`).
- **Promedio de flota (solo contexto):** `Σ litros de las mismas piezas completas de viajes comparables de todas las unidades / Σ km × 100`, convertido a km/L; excluye tramos incompletos y viajes no comparables; no aplica umbral de muestra ni referencia; viaja en `fleetContext` con `contextOnly: true` y nota obligatoria de que nunca es la vara de la unidad (`E06-REQ-31`). `fleet_metrics` replica las cuatro fórmulas sobre el conjunto de viajes comparables para decisiones de alcance `flota`.
- **Muestra mínima y estado de unidad:** `periodDistanceKm = round(Σ distance_m de piezas completas de viajes comparables / 1000, 2)`; muestra suficiente si `comparableTrips >= monthly_min_comparable_trips` (default 3) **o** `periodDistanceKm >= monthly_min_comparable_km` (default 100.0). Estado primario: `comparableTrips = 0` → `sin_datos_suficientes`; si no alcanza muestra → `muestra_insuficiente` (muestra datos crudos y viajes, sin desviación contra referencia ni promedios comparables); si no hay referencia usada → `sin_referencia` (comparación contra referencia incompleta); si no → `comparable`. Cada bloque conserva `complete`/`comparable`/`reasons` propios (`E06-REQ-50`..`52`, `INV-9`).
- **Comparaciones vs periodo base:** mes anterior = `M − 1 mes`; mismo mes del año anterior = `M − 12 meses`; se leen del informe cerrado correspondiente. Consumo: `deltaPct = ((consumo_actual − consumo_base) / consumo_base) × 100` (2 decimales con signo, positivo = consume más) más valores base/actuales en km/L. Desvío: deltas de salidas (entero), distancia fuera (m) y tiempo fuera (min). Tiempo: delta de promedio (min firmados) y delta de total (min firmados). Arribo: delta de promedio (min firmados) y conteo de paradas medidas. Base no comparable o métrica incompleta → `no_comparable` con motivo; sin informe o mes del año anterior fuera de retención → `sin_comparacion` (`fuera_de_retencion`/`sin_informe`; la UI muestra «Sin comparación interanual»); nunca se inventa cero (`E06-REQ-35`..`37`).

### Unidad con rastreador y cobertura (`A-E06-1`)

Para el mes `M`, una unidad cuenta con rastreador si existe al menos un `device_links` con `unit_id = unidad` cuyos intervalos `[linked_at, COALESCE(unlinked_at, ∞))` se solapan con `[monthStartLocal, nextMonthStartLocal)` y cuyo `device_id` pertenece a un `devices.is_active = true` al cierre del informe; se incluyen unidades hoy inactivas (`units.is_active = false`) si tuvieron vínculo vigente con localizador activo en `M`. El informe guarda por unidad `has_tracker` y en `unit_coverage`: `definitionCode='vinculo_vigente_en_mes'`, `definitionStatus` (`propuesta_pendiente` mientras no haya firma del dueño), `unitsWithTracker` (denominador), `unitsWithTrackerWithData` y `unitsWithTrackerComparable`; la UI no etiqueta unidades como «con rastreador» ni califica `KR-2.1` mientras esté pendiente. Si el dueño elige la variante de instantánea estricta al cierre (`unlinked_at IS NULL` y `devices.is_active=true` en `generated_at`), solo cambia el predicado del builder y el código de definición; el esquema y los DTOs no cambian y los informes cerrados conservan su definición.

## AI and probabilistic boundaries

No aplica. `E06` es una vista web interna de consulta, auditoría y registro de decisiones de gerencia; no usa modelos generativos, inferencia probabilística ni hardware embebido. Todas las agregaciones, comparaciones y mediciones son deterministas y se prueban con dobles y con la base de integración.

## Requirement coverage 71/71

| Requisito | Dónde se cumple | Decisión |
|---|---|---|
| `E06-REQ-01` Vista en Análisis | Ruta web `/analisis/comparacion-historica/informe`; `GET /api/v1/analysis/monthly`. | `AD-96` |
| `E06-REQ-02` Lectura del dueño | `roles: ['supervisor','dueno']` en lecturas; solo consulta en informe. | `AD-96`, `AD-98` |
| `E06-REQ-03` Lectura del supervisor | Mismo guard y vistas sin controles de escritura. | `AD-96`, `AD-101` |
| `E06-REQ-04` Registro solo por el dueño | `POST/PATCH/publish` con guard `dueno`. | `AD-101` |
| `E06-REQ-05` Rechazo de escritura al supervisor | `403 DECISION_WRITE_FORBIDDEN`. | `AD-101` |
| `E06-REQ-06` Rechazo a vendedor y administrador | Plugin `403 FORBIDDEN`; `REDIRECT_MAP` web. | `AD-96` |
| `E06-REQ-07` Aislamiento por empresa | Sin columna empresa; `AD-1`/`INV-15`. | `AD-96` |
| `E06-REQ-08` Solo lectura sobre datos operativos | Sin acciones operativas en UI/API; `no_source_writes`. | `AD-96`, `AD-98` |
| `E06-REQ-09` Selector con activas e inactivas | `GET /api/v1/fuel/units` (E04) reutilizado; informe incluye todas las unidades. | `AD-100` |
| `E06-REQ-10` Exportación CSV | `GET /monthly/export` con auditoría. | `AD-104` |
| `E06-REQ-11` Vista imprimible | `GET /monthly` + `POST /monthly/print-audit`; ruta `/imprimir`. | `AD-104` |
| `E06-REQ-12` Auditoría de decisiones y exportaciones | `analysis_decision_audit_events` y `analysis_export_audit_events` append-only. | `AD-101`, `AD-104` |
| `E06-REQ-13` Mes calendario en America/Mexico_City | `period_month` DATE + helpers de zona. | `AD-96` |
| `E06-REQ-14` Pertenencia por `operational_date` | Filtro y snapshots por fecha operativa. | `AD-96`, `AD-99` |
| `E06-REQ-15` Periodo abierto «en conciliación» | `status='en_conciliacion'` sin reporte cerrado. | `AD-96` |
| `E06-REQ-16` Cierre automático | Trabajo `analysis-monthly` sin botón manual. | `AD-105` |
| `E06-REQ-17` Viajes fuera de periodo | `reason='fuera_de_periodo'` y `outOfPeriod`. | `AD-97`, `AD-99` |
| `E06-REQ-18` Cierre firme inmutable | Triggers inmutables y snapshot de referencias. | `AD-97` |
| `E06-REQ-19` Pendientes no bloquean cierre | Al vencer ventana se emite informe y lista pendientes/sin congelar. | `AD-97`, `AD-105` |
| `E06-REQ-20` Mes inválido rechazado | `400 VALIDATION_ERROR` `fields.month`. | `AD-96` |
| `E06-REQ-21` Mes sin viajes | `empty=true`, mes solicitado; estado vacío UI. | `AD-97` |
| `E06-REQ-22` Métricas del informe | Bloques consumo, desvío, tiempo, arribo en `MonthlyUnitReport`. | `AD-99` |
| `E06-REQ-23` Consumo mensual ponderado | Σ litros atribuidos / Σ km × 100 de piezas de tramos cerrados completos. | `AD-99` |
| `E06-REQ-24` Reparto del tramo | `attributionKind='reparto_del_tramo'` en snapshots y UI/CSV. | `AD-98`, `AD-99`, `AD-104` |
| `E06-REQ-25` Tramos incompletos fuera | `incompleteSegments` con motivo y exclusión del consumo. | `AD-97`, `AD-99` |
| `E06-REQ-26` Desvío sin recalcular | Suma de `corridor.deviation` materializado de E08. | `AD-98`, `AD-99` |
| `E06-REQ-27` Tiempo como diferencia esperada | `expectedTime` desde `content.time`, etiqueta fija. | `AD-98`, `AD-99` |
| `E06-REQ-28` Arribo por parada o pedido | Agrega `content.stops` medidas; excluye incompletas con motivo. | `AD-98`, `AD-99` |
| `E06-REQ-29` Lectura sin recálculo de fuentes | Solo SELECT a fuentes al cerrar; lecturas públicas solo tablas E06. | `AD-98` |
| `E06-REQ-30` Presentación km/L con una conversión | Guarda/referencia L/100 km; `l100kmToKmPerL` una vez. | `AD-99` |
| `E06-REQ-31` Promedio de flota solo contexto | `fleetContext.contextOnly=true` separado de la vara. | `AD-99` |
| `E06-REQ-32` Comparación contra referencia | `deviationPct` firmado con dirección. | `AD-99` |
| `E06-REQ-33` Referencia conservada | Copia en informe y snapshots; no se reescribe. | `AD-97`, `AD-99` |
| `E06-REQ-34` Sin referencia | `sin_referencia` + motivo, comparación incompleta. | `AD-99`, `AD-100` |
| `E06-REQ-35` Comparación contra mes anterior | `comparisons.previousMonth` por bloque. | `AD-99` |
| `E06-REQ-36` Comparación mismo mes año anterior | `comparisons.sameMonthLastYear` con `sin_comparacion`. | `AD-99` |
| `E06-REQ-37` Periodo anterior no comparable etiquetado | `status='no_comparable'` con motivo. | `AD-99` |
| `E06-REQ-38` Historial en retención | `MonthlyUnitView.history` de meses cerrados en retención. | `AD-97` |
| `E06-REQ-39` Vista de flota del periodo | `MonthlyFleetReport.units[]` con métricas, cobertura y estado. | `AD-97`, `AD-100` |
| `E06-REQ-40` Vista por unidad del periodo | `GET /monthly/units/:unitId` con referencia, comparaciones y viajes. | `AD-97`, `AD-98` |
| `E06-REQ-41` Separación de no comparables | Excluidos de totales/promedios/comparaciones; lista aparte. | `AD-99`, `AD-100` |
| `E06-REQ-42` Viaje cancelado sin métricas | `cancelado` con `cancelledAt`/`cancelReason`, sin métricas. | `AD-99` |
| `E06-REQ-43` Viaje excluido con motivo, autor y hora | `excluido` con `exclusionReason`/`excludedByName`/`excludedAt`. | `AD-99` |
| `E06-REQ-44` Viaje incompleto con motivo | `incompleto` con motivos del veredicto. | `AD-99` |
| `E06-REQ-45` Sin ruta o evidencia insuficiente | `sin_ruta_planeada`/`evidencia_insuficiente`; métrica incompleta. | `AD-99` |
| `E06-REQ-46` Sin veredicto o resumen pendiente | `sin_veredicto`/`resumen_pendiente`/`resumen_en_calculo`. | `AD-99` |
| `E06-REQ-47` Solo carga comparable | Suma consumo/desvío/tiempo; arribo `sin_paradas_de_entrega`. | `AD-99` |
| `E06-REQ-48` Cobertura de muestra | `MonthlyCoverage` comparables/total y `byReason`. | `AD-97` |
| `E06-REQ-49` Veredicto leído sin recalcular | Verdict de `trip_verdicts`/`content` sin recalcular. | `AD-98` |
| `E06-REQ-50` Umbral configurable por empresa | `company_settings.monthly_min_comparable_trips/km` (3/100). | `AD-100` |
| `E06-REQ-51` Muestra insuficiente no compara | `muestra_insuficiente` con `rawData` y viajes; sin desviación. | `AD-100` |
| `E06-REQ-52` Unidad sin viajes comparables | `sin_datos_suficientes` fuera de totales/promedios. | `AD-100` |
| `E06-REQ-53` Registro de decisiones | `POST /api/v1/analysis/decisions`. | `AD-101` |
| `E06-REQ-54` Campos obligatorios | Validación de `title`, `metric`, `scope`, `unitId`, `effectPeriod`. | `AD-101` |
| `E06-REQ-55` Métrica de la matriz y alcance | CHECK de métrica y scope unidad/flota. | `AD-101` |
| `E06-REQ-56` Valor antes del periodo previo cerrado | `before` capturado y conservado del informe cerrado previo. | `AD-102` |
| `E06-REQ-57` Valor después automático | Worker/publicación completa `after` desde informe del periodo de efecto. | `AD-102`, `AD-105` |
| `E06-REQ-58` Efecto medido o no medible | `DecisionEffect` con delta/dirección o motivo `no_medible`. | `AD-102` |
| `E06-REQ-59` Seguimiento del periodo siguiente | `DecisionNextPeriod` sostiene/no_sostiene/pendiente/no_medible. | `AD-102` |
| `E06-REQ-60` Borrador y publicación inmutable | Edición solo dueño en borrador; trigger inmutable + auditoría. | `AD-101` |
| `E06-REQ-61` Corrección por decisión nueva | `citesDecisionId` cita publicada; `correccion_creada`/`citada_por`. | `AD-101` |
| `E06-REQ-62` Autor, fecha y hora visibles | `createdBy/At`, `publishedBy/At` y `audit[]`. | `AD-101` |
| `E06-REQ-63` Estados de la decisión | `borrador|en_seguimiento|medido|no_medible`. | `AD-101`, `AD-102` |
| `E06-REQ-64` Lista y filtros para dueño/supervisor | `GET /decisions` con filtros efecto/unidad/métrica/alcance/estado. | `AD-101` |
| `E06-REQ-65` Validación de decisión incompleta | `400 VALIDATION_ERROR` con fields. | `AD-101` |
| `E06-REQ-66` Decisión no modifica datos operativos | Solo escribe tablas E06; verificado en pruebas. | `AD-101`, `AD-102` |
| `E06-REQ-67` Vista trimestral de decisiones | `GET /decisions/quarterly`. | `AD-101`, `AD-102` |
| `E06-REQ-68` Generación mensual automática | `analysis-monthly` cierra y genera con `generatedAt`. | `AD-105` |
| `E06-REQ-69` Unidades con rastreador y atribución por viaje | `has_tracker`/`unitCoverage` (OQ-09) y reparto del tramo por viaje. | `AD-99`, `AD-103` |
| `E06-REQ-70` Medición trimestral de decisiones | Trimestral con métrica, antes, después y estado del efecto. | `AD-102` |
| `E06-REQ-71` Respuesta sin trabajo manual y viaje de origen | Lectura del informe y deep link a ficha E08 sin recalcular. | `AD-98` |
| `INV-7` Consumo como reparto | `attribution_kind='reparto_del_tramo'` en snapshots, UI y CSV. | `AD-98`, `AD-99`, `AD-104` |
| `INV-9` Métrica incompleta marcada | `complete/comparable/reasons`, estados de no comparable y no medible. | `AD-97`, `AD-99`, `AD-100`, `AD-102` |
| `INV-15` Aislamiento por empresa | Sin columna empresa; límite por despliegue. | `AD-96`, `AD-101`, `AD-104` |

Cobertura: 71/71 requisitos `E06-REQ-01`..`E06-REQ-71`, 3/3 invariantes vinculantes (`INV-7`, `INV-9`, `INV-15`) y 4/4 mediciones OKR (`E06-REQ-68`..`E06-REQ-71`).

## Invariants and decisions

### AD-96 — El mes calendario y el informe mensual viven en `análisis` y la lectura nunca calcula

- **Binds:** `análisis`, API, web, E04, E05, E08, `AD-1`, `AD-11`, `INV-15`
- **Prevents:** que una consulta dispare el cierre o recalcule plan-vs-real, que dos pantallas muestren periodos distintos, que `vendedor`/`administrador` entren a `/analisis` y que un mes inválido se consulte sin control.
- **Rule:** `E06` define el periodo como mes calendario en `America/Mexico_City`; pertenencia por `trips.operational_date`. `period_month` es DATE del primer día de mes. Un periodo sin fila en `analysis_monthly_reports` es `en_conciliacion` y las lecturas devuelven `report=null`; las lecturas públicas solo consultan tablas E06 (y nombres de `users`/`units`) en solo lectura, nunca ejecutan constructor ni OSRM. Mes futuro, inválido o anterior a `retentionStartMonth` → `400 VALIDATION_ERROR` con `fields.month`. Todas las rutas `/api/v1/analysis/*` aceptan `supervisor` y `dueno`; `vendedor` y `administrador` reciben `403 FORBIDDEN`; el guard web `/analisis/comparacion-historica` redirige a otros roles por `REDIRECT_MAP`.
- **Why:** `KR-1.1` exige abrir el periodo sin trabajo manual y `E06-REQ-15`/`18`/`20`/`71` separan lectura de cálculo; mantener el registro en `análisis` comparte la fuente sin tocar `E08`.
- **Aplica a:** `E06-REQ-01`..`03`, `06`..`08`, `13`..`15`, `20`, `29`, `71`, `INV-15`.

### AD-97 — El informe mensual se congela al cerrar el periodo y conserva referencias y snapshots

- **Binds:** cierre mensual, snapshot, `E06-S1`, `E06-S3`, `INV-7`, `INV-9`
- **Prevents:** recalcular un periodo cerrado cuando cambia la referencia vigente de la unidad, perder los insumos usados o mostrar cifras distintas entre informe, unidad, no comparables, CSV e impresión.
- **Rule:** El cierre inserta una cabecera por `period_month` y filas hijas por unidad, viaje y segmento excluido con `generated_at`, `closed_at`, `close_reason`, umbrales, versión de calculadora, `methodNote`, definición de rastreador, cobertura, contexto de flota, referencia usada y snapshots de métricas en JSONB. Todas las tablas de informe y snapshots son inmutables por trigger (`UPDATE`/`DELETE`/`TRUNCATE` rechazados) y se leen iguales desde informe, unidad, CSV e impresión. Los viajes pendientes o sin congelar al vencer la ventana se listan no comparables y no bloquean el cierre.
- **Why:** `E06-REQ-18`, `E06-REQ-33`, `E06-REQ-41`..`48` piden cierre firme y trazabilidad; snapshots inmutables eliminan la posibilidad de deriva entre vistas.
- **Aplica a:** `E06-REQ-16`..`19`, `21`, `24`, `25`, `33`, `38`..`40`, `48`, `INV-7`, `INV-9`.

### AD-98 — La lectura mensual agrega sin recalcular fuentes de E04/E05/E08 y prohíbe OSRM

- **Binds:** `análisis`, `E04`, `E05`, `E08`, `AD-6`, `AD-10`, `AD-59`, `AD-63`, `INV-11`
- **Prevents:** una segunda implementación de tiempo, corredor, veredicto, reparto o ruta; que el módulo de E06 reciba OSRM; que abrir el viaje de origen recalcule.
- **Rule:** El builder mensual solo hace `SELECT` sobre `trips`, `units`, `users`, `analysis_trip_summaries`, `trip_verdicts`, `fuel_segments`, `fuel_segment_trips`, `fuel_segment_comparisons`, `company_settings`, `device_links` y `devices`; usa `content.time`, `content.stops`, `content.corridor.deviation`, `content.verdict`, `content.fuel`, `fuel_segment_trips` (piezas con `attribution_kind='reparto_del_tramo'`), `fuel_segment_comparisons` y `trip_verdicts` ya guardados sin recalcular. No lee `telemetry_points` ni `geofence_events` crudos, no llama a OSRM y no recibe `osrmClient`. El enlace «Abrir viaje» usa la ficha y rango de `E08` sin cambio de contrato.
- **Why:** `AD-6` y `AD-67` fijan una sola verdad por viaje; `E06-REQ-29`/`49` prohíben recalcular y `INV-11` reserva OSRM al backend de ruta.
- **Aplica a:** `E06-REQ-22`..`28`, `29`, `49`, `71`, `INV-7`, `INV-9`.

### AD-99 — Fórmulas de agregación mensual, comparabilidad y referencia (propuesta `E06-OQ-10`)

- **Binds:** `@geokontrol/analysis`, builder mensual, snapshot, `INV-7`, `INV-9`
- **Prevents:** que cada pantalla o constructor invente denominadores, ceros, redondeos o referencias distintas; contar viajes no comparables; confundir tiempo con desvío.
- **Rule:** Se aplican las fórmulas de [Monthly aggregation formulas and comparability](#monthly-aggregation-formulas-and-comparability) y `open_questions.E06-OQ-10` del contrato (`A-E06-2`): consumo `Σ litros_attributed / Σ distance_m × 100` de piezas de tramos cerrados completos de viajes comparables, una sola conversión km/L; desvío como sumas/promedios de salidas/distancia/tiempo fuera; tiempo como `totalDiffSeconds` sumado y redondeado, etiqueta «diferencia esperada»; arribo por parada medida con exclusión de incompletas y `measuredOrders` como contexto; flota como contexto ponderado sin umbral ni referencia; referencia usada tomada de `fuel_segment_comparisons` vigente del tramo completo evaluado más recientemente o del snapshot de `units`; desviación porcentual firmada; comparaciones con estados `comparable|no_comparable|sin_comparacion` y sin ceros inventados. Cambiar una fórmula sube `ANALYSIS_MONTHLY_CALCULATOR_VERSION` y no migra esquema.
- **Why:** `E06-REQ-23`..`28`, `30`..`37` y `E06-OQ-10` exigen una sola definición determinista y auditable; aislarla en el paquete puro permite corregirla sin reescribir informes cerrados.
- **Aplica a:** `E06-REQ-22`..`28`, `30`..`37`, `41`..`47`, `INV-7`, `INV-9`.

### AD-100 — Muestra mínima configurable, estados de unidad y listado acotado

- **Binds:** `company_settings`, builder, API de lectura, `INV-9`
- **Prevents:** que el dueño compare unidades con muestra insuficiente o sin viajes, que un umbral quede fijo en el código, que un listado crezca sin paginación y que la UI invente estados combinando campos.
- **Rule:** `company_settings.monthly_min_comparable_trips` (INTEGER default 3, CHECK 1..100) y `monthly_min_comparable_km` (NUMERIC(10,1) default 100.0, CHECK 0..100000) configurables por empresa (una instalación = una empresa, `AD-1`). Muestra suficiente si `comparableTrips >= minTrips` **o** `periodDistanceKm >= minKm`. Estado primario de unidad: `sin_datos_suficientes` (`comparableTrips=0`), `muestra_insuficiente` (bajo umbral; datos crudos y viajes sin desviación contra referencia ni promedios comparables), `sin_referencia` (comparación contra referencia incompleta) y `comparable`; cada bloque conserva su completitud y motivos. El informe incluye todas las unidades de `units` al cierre (activas e inactivas); no comparables y decisiones paginan con `limit` 1..200 (default 50), `cursor` UUID, `nextCursor` y `counts`. El administrador no obtiene acceso a `/api/v1/analysis/*`.
- **Why:** `E06-REQ-09`, `39`, `48`..`52`, `64` piden umbral configurable, estados claros, cobertura y paginación sin inflar contratos.
- **Aplica a:** `E06-REQ-09`, `39`, `48`, `50`..`52`, `64`.

### AD-101 — Decisiones de gerencia: borrador, publicación inmutable, corrección citada y auditoría

- **Binds:** API de decisiones, web, `AD-14`, `E01`, `INV-15`
- **Prevents:** que el supervisor o un rol sin permiso escriba decisiones, que una publicada se edite o borre, que una corrección sobrescriba la anterior y que se pierda autor/hora/alcance.
- **Rule:** Solo el dueño crea, edita borradores y publica (`roles: ['supervisor','dueno']` + guard `role='dueno'`; supervisor → `403 DECISION_WRITE_FORBIDDEN`; `vendedor`/`administrador` → `403 FORBIDDEN`). Campos obligatorios: `title` (título o descripción), `metric` de la matriz, `scope` unidad|flota, `unitId` sii `unidad`, `effectPeriod` válido. `citesDecisionId` se fija al crear y solo puede citar una decisión publicada existente y distinta; una corrección es una decisión nueva. Al publicar se sella `published_by/at`; trigger inmutable bloquea `DELETE` y cambios de contenido/periodos/antes/publicación; solo el worker/API puede completar campos de medición una vez. Cada acción escribe `analysis_decision_audit_events` append-only con actor, hora, alcance y detalle. No existe borrado de borradores (`UX-OQ-04` adoptado).
- **Why:** `E06-REQ-04`, `05`, `53`..`55`, `60`..`65` y `KR-2.2` exigen trazabilidad y efecto medible sin corrupción de la historia.
- **Aplica a:** `E06-REQ-04`, `05`, `08`, `12`, `53`..`55`, `60`..`66`, `INV-15`.

### AD-102 — Medición automática antes/después y periodo siguiente de decisiones

- **Binds:** builder de decisiones, worker, publicación, informes cerrados, `KR-2.2`
- **Prevents:** que el dueño capture a mano el después, que una decisión mida contra un periodo abierto o no comparable y que se invente un resultado o cero.
- **Rule:** `before` se captura del informe cerrado de `effect_period − 1 mes` al crear/editar borrador y se conserva como `DecisionBefore`; publicar con `before_state='pendiente_cierre'` → `409 DECISION_BEFORE_PENDING`. `after` se completa desde el informe cerrado de `effect_period` (al publicar si ya está cerrado o en el ciclo del worker al cerrarse) y produce `DecisionEffect` con delta/dirección o `no_medible` con motivo. `nextPeriod = effect_period + 1 mes` se evalúa al cerrar ese periodo y produce `pendiente|sostiene|no_sostiene|no_medible`. Valores canónicos por métrica y regla de mejora (delta negativo en las cuatro) según `A-E06-2`/`A-E06-3`. La evaluación es idempotente y solo toca campos de medición; registrar/medir una decisión no modifica datos operativos ni informes.
- **Why:** `E06-REQ-56`..`59`, `63`, `66`, `67`, `70` y `KR-2.2` exigen medición automática verificable; leer informes cerrados garantiza cifras reproducibles.
- **Aplica a:** `E06-REQ-56`..`59`, `63`, `66`, `67`, `70`.

### AD-103 — «Unidad con rastreador» para `KR-2.1` (propuesta `E06-OQ-09`)

- **Binds:** builder de cobertura, UI, E07, `KR-2.1`, `AD-2`
- **Prevents:** que la UI infiera «con rastreador» del último punto o de `devices.unit_id`, que se califique `KR-2.1` sin definición firmada y que se modifiquen vínculos de E07.
- **Rule:** Mientras `E06-OQ-09` no tenga firma del dueño, el informe calcula y guarda una instantánea `has_tracker` con la definición propuesta (vínculo vigente en el mes con localizador activo, incluidas unidades hoy inactivas con historia) y expone `trackerDefinition.status='propuesta_pendiente'`; la UI muestra «Cobertura de unidades con rastreador pendiente de definición» y no etiqueta ni califica. E06 solo lee `device_links`/`devices`; E07 conserva la propiedad del vínculo. Aprobada la definición solo cambia `definitionStatus`/texto y, si aplica, el predicado del builder y el código de definición; no hay migración ni cambio de DTOs.
- **Why:** `E06-REQ-68`/`69` y `KR-2.1` exigen denominador explícito; `E06-OQ-09` sigue abierta y no se puede inventar.
- **Aplica a:** `E06-REQ-68`, `69`, `INV-9`, `KR-2.1`.

### AD-104 — Exportación CSV e impresión auditadas sobre el informe cerrado

- **Binds:** API de exportación, web imprimible, auditoría, `INV-7`, `INV-9`
- **Prevents:** exportar un informe abierto o datos recalculados fuera del snapshot, entregar un archivo sin registro de autor/hora/filtros y que la impresión no deje rastro.
- **Rule:** `GET /api/v1/analysis/monthly/export` exige reporte cerrado (`409 MONTHLY_PERIOD_NOT_CLOSED` si no), genera CSV UTF-8 desde el snapshot con filtros efectivos (`scope flota|unidad`), inserta `analysis_export_audit_events(format='csv', actor, hora, filtros, rowCount)` en la misma transacción antes de responder y expone `X-Export-Audit-Id`/`X-Export-Audit-At`; si falla la auditoría no entrega archivo. `POST /api/v1/analysis/monthly/print-audit` registra `format='impresion'` con alcance, filtros, autor y hora al confirmar la impresión en la vista imprimible (`UX-OQ-06` adoptado); ambas rutas aceptan `supervisor` y `dueno` y son las únicas escrituras auditadas aparte de decisiones. El CSV rotula `(reparto del tramo)` en litros/costo y conserva etiquetas de no comparables (`INV-7`, `INV-9`).
- **Why:** `E06-REQ-10`..`12` y `GAP-E06-UX-08` piden exportación/impresión confiables y auditadas con las mismas cifras que la vista.
- **Aplica a:** `E06-REQ-10`..`12`, `INV-7`, `INV-9`.

### AD-105 — Cierre mensual y medición de decisiones en backend/worker con locks y backoff

- **Binds:** `apps/worker`, `apps/api`, PostgreSQL, `AD-11`, `AD-13`, `E08`, `E04`
- **Prevents:** que dos procesos cierren el mismo mes, que un fallo deje un mes sin cerrar o bloqueado en `en_proceso`, que el worker duplique aritmética o llame a OSRM y que el backfill compita sin control con E08.
- **Rule:** El worker ejecuta `analysis-monthly` cada 600 s bajo `pg_try_advisory_lock(20261229)` y llama a `POST /api/v1/internal/analysis/monthly/reconcile` con `X-Internal-Token`; el servidor toma `pg_try_advisory_lock(20261228)` en conexión dedicada como autoridad single-flight y si está ocupado responde 200 con contadores en cero. El lote procesa hasta 3 periodos y 8000 ms comprobado antes de cada cierre; reclama `analysis_monthly_close_queue` con `en_proceso`, recupera `started_at` anterior a 5 min y reintenta fallos 15/30/60 min hasta 4 intentos (luego tope 60 min con `last_error`); la unicidad de `period_month` da idempotencia. Meses históricos con resumen E08 en cola activa se postergan hasta 24 h (`first_deferred_at`); el deadline de un mes vivo nunca se bloquea. El worker no recibe `OSRM_BASE_URL`, no contiene aritmética y no escribe fuentes.
- **Why:** `E06-REQ-16`, `19`, `57`, `68`, `70` exigen cierre y medición automáticos sin intervención manual; `AD-11` exige estado en base y `AD-69`/`AD-56` ya fijaron el patrón de locks y presupuesto.
- **Aplica a:** `E06-REQ-16`, `19`, `57`, `68`, `70`, `AD-11`.

## Stack

`E06` no agrega dependencias externas ni servicios. Extiende el workspace `@geokontrol/analysis`, el módulo `apps/api/src/analysis`, el worker y la web existentes; agrega una migración propuesta.

| Name | Version | Nota |
|---|---|---|
| PostgreSQL | 18.x (ya fijado) | Ocho tablas nuevas E06 con JSONB, CHECK, triggers PL/pgSQL e índices parciales; dos columnas nuevas en `company_settings`; sin PostGIS (`AD-3`, `AD-10`). |
| `@geokontrol/analysis` | workspace existente | Se agregan módulos puros `monthly/*` y `decisions/*`; depende de `@geokontrol/core` y helpers ya usados; no depende de Fastify, `pg` ni OSRM. |
| Fastify | 5.x (ya fijado) | Rutas bajo `/api/v1/analysis/*` y costura interna con el plugin de auth existente. |
| Zod | 4.x (ya fijado) | Esquemas `Monthly*` y `Decision*` en `@geokontrol/core`; validación de query/params/body. |
| `apps/api` | ya existente | Módulo `analysis/monthly` (lecturas, builder, decisiones, exportación, reconcile interno); sin `osrmClient`. |
| `apps/worker` | ya existente | Trabajo `analysis-monthly` cada 600 s bajo advisory lock local; usa `API_BASE_URL` e `INTERNAL_API_TOKEN` existentes; sin OSRM. |
| `apps/web` | ya existente | Rutas hijas `/analisis/comparacion-historica/*` con guard `['supervisor','dueno']`, acciones de decisión solo `dueno`; reutiliza tokens heredados y mockups de E06. |
| Vitest | 4.x (ya fijado) | Pruebas puras en `packages/analysis/test`, doble de `Pool` por SQL e integración con `TEST_DATABASE_URL` (migración arriba/abajo). |

Variables de entorno: se reutilizan `APP_TIMEZONE`, `TELEMETRY_RETENTION_MONTHS` (piso 36), `API_BASE_URL` e `INTERNAL_API_TOKEN`. No se agrega variable de entorno obligatoria; umbrales y ventana viven en `company_settings`. Las constantes `ANALYSIS_MONTHLY_*` viven en `@geokontrol/core` y en `contract.yaml`.

## Spine impact and deferred

### Enmiendas a `arch-spine-geokontrol.md` (aplicadas el 2026-12-27)

1. **`AD-14` — roles:** nota nueva de E06: el `dueño` consulta y registra, edita borradores y publica decisiones de gerencia en `/analisis/comparacion-historica` (con exportación CSV e impresión auditadas); el `supervisor` permanece en solo lectura (también exporta/imprime con auditoría) y `vendedor`/`administrador` quedan fuera de `/analisis` y de `/api/v1/analysis/*`. No se agrega rol ni sesión.
2. **Contract Index, fila nueva:** «Comparación histórica mensual, informe cerrado y decisiones de gerencia» — dueño `E06`; ruta al diseño y a [contract.yaml](contract.yaml) (`AD-96`..`AD-105`): periodo mensual calendario en `America/Mexico_City` por `operational_date`, cierre automático por `analysis-monthly` (locks `20261228`/`20261229`, backoff 15/30/60, presupuesto 8000 ms), informe inmutable `analysis_monthly_*`, decisiones `analysis_manager_decisions` con auditoría y exportaciones auditadas; lee sin recalcular `analysis_trip_summaries` (E08), `fuel_segment_comparisons`/atribución (E04), `trip_verdicts` (E05) y `device_links`/`devices` (E07); no llama a OSRM.
3. **Contract Index, filas existentes:** «Resumen materializado planeado contra real y API de análisis» suma que `E06` agrega periodos, informe mensual y decisiones leyendo la tabla/API sin recálculo; «Cargas, tramos y atribución de combustible» y «Veredicto de continuidad por viaje» ya citan a `E06` como consumidor y conservan la nota de lectura sin recálculo.
4. **Mapa de capacidades:** `E06 | Comparación histórica | análisis | AD-6, AD-67, AD-96..AD-105; INV-7, INV-9, INV-15`.
5. **Estado de arquitectura (2026-12-27):** se registra el diseño/contrato E06 v1.0.0, migraciones `202612270001` y aditiva `202612280001` (42 en el repo; la segunda corrige el CHECK de medición y el trigger de TRUNCATE), `E06-OQ-09`/`E06-OQ-10` con propuesta pendiente de firma del dueño y `UX-OQ` recomendadas adoptadas.
6. **`AD-1`, `AD-6`, `AD-10`, `AD-52`, `AD-55`, `AD-67`:** sin cambio de regla; E06 los respeta y los cita.

### Cambios aplicados en el PRD padre (`prd-geokontrol.md`) el 2026-12-27

- **`UJ-2` paso 4:** se detalla que la comparación con el periodo anterior se muestra con el informe mensual generado sin trabajo manual, la vista por unidad y flota, la cobertura de muestra, los viajes no comparables separados y el registro de decisiones de gerencia; el dueño consulta y registra decisiones y el supervisor recorre la misma vista en solo lectura.
- La entrada `E06` del mapa de épicas y el `guardado para esta épica` ya contienen los deltas del refinamiento `Changes to the parent` (periodo mensual, cierre automático, métricas, referencia conservada, no comparables, muestra mínima, decisiones, roles, CSV/impresión y aceptación KR-2.1/KR-2.2); no se reescriben en esta sincronización.
- Las bandas de `KR-2.1`, `KR-2.2`, contramétrica «Viajes marcados sin telemetría» y `KR-1.1` sin cambio; `E06` solo soporta `KR-1.1`.

### Deltas en contratos vecinos y documentos

- **`E04`:** sin cambio de contrato, API ni esquema; `E06` lee `fuel_segments`, `fuel_segment_trips`, `fuel_segment_comparisons` y `units.fuel_reference_l100km` en solo lectura y reutiliza `GET /api/v1/fuel/units` y helpers de `@geokontrol/fuel`.
- **`E05`:** sin cambio de contrato ni regla; `E06` lee `trip_verdicts` y `company_settings.verdict_reconciliation_hours`.
- **`E07`:** sin cambio de contrato ni esquema; `E06` lee `device_links`/`devices` en solo lectura para la instantánea de cobertura (propuesta OQ-09).
- **`E08`:** sin cambio de contrato, API, tabla ni comportamiento; `E06` lee `analysis_trip_summaries` y usa el deep link a la ficha de viaje. El rango `from`/`to` de `GET /api/v1/analysis/trips`/`summaries` dentro de retención ya soporta meses anteriores (`GAP-E06-UX-09` cerrado).
- **`E02`/`E09`/`E01`/`E03`:** sin cambio; solo `SELECT` de `trips`, `units`, `users` y evidencia E03 ya incorporada por E08.
- **`apps/web`:** guard `/analisis/comparacion-historica/*` para `supervisor` y `dueno`; `/analisis` conserva redirección a `/analisis/planeado-contra-real`; `vendedor`/`administrador` siguen redirigidos por `REDIRECT_MAP`.
- **ADR propuesto (no creado en esta corrida):** `docs/decisions/adr-informe-mensual-inmutable-decisiones-gerencia.md` para registrar la decisión de inmutabilidad por snapshot y medición de decisiones; se sugiere crearlo al firmar OQ-09/OQ-10.

### Diferido a `bmad-build`

- Nombres exactos de archivos/funciones dentro de `apps/api/src/analysis/monthly/`, `packages/analysis/src/monthly/` y `packages/analysis/src/decisions/`.
- Aplicar la migración `202612270001_analysis_monthly_reports.sql` con dbmate y verificar `down` tolerante en base de prueba.
- Estructura de componentes web y pruebas de UI sobre los tokens heredados y mockups de E06.
- Textos literales exactos de `methodNote`, mensajes de error y `summary` de auditoría.
- Superficie de administración para editar `monthly_min_comparable_trips/km` en `company_settings` (fuera de `/analisis`; puede sumarse a la administración de empresa en un ticket de administración sin tocar E06 API).
- Estrategia de reintento/observabilidad fina del job `analysis-monthly` y alertas operativas (sin nuevas notificaciones de producto).

### Diferido a otras épicas

- **`E04`:** captura/corrección de cargas, administración de referencia de unidad y reconciliación OSRM; sin cambios.
- **`E05`:** veredicto, ventana de reconciliación y congelamiento; sin cambios.
- **`E07`:** vínculo de localizadores; sin cambios.
- **`E08`:** ficha de viaje, plan-vs-real y API de rango; sin cambios.
- **`E03`:** evidencia de entrega; ya opcional en E08, sin cambios.
- **Administración:** edición de los dos umbrales de muestra y de los parámetros de empresa; no hay endpoint nuevo en `/api/v1/analysis/*`.

## Risks, gates and test plan

### Riesgos

| Riesgo | Mitigación |
|---|---|
| `E06-OQ-10` sin firma al construir S1/S2 | Fórmulas puras con `A-E06-2`, `calculator_version`; informes cerrados inmutables con su versión; cambio de fórmula sin migración. |
| `E06-OQ-09` cambia el denominador de KR-2.1 | Predicado en builder + snapshot `tracker_definition_code/status`; UI no califica mientras esté pendiente; cambio sin migración. |
| Backfill histórico compite con E08 | Reciente primero, lotes de 3 con presupuesto, espera activa de cola E08 hasta 24 h con `first_deferred_at`, cierre por deadline nunca bloqueado en mes vivo. |
| Viajes sin congelar o puntos atrasados tras el cierre | Se listan `sin_congelar` no comparables; informe inmutable por trigger; no se recalcula después. |
| Cambio de referencia a mitad de mes o tras cierre | Referencia de `fuel_segment_comparisons` vigente del tramo usado o snapshot de `units`; copiada en informe y snapshots; trigger bloquea reescritura. |
| Tramos que cruzan meses / doble conteo | Consumo por piezas `fuel_segment_trips` de viajes comparables del mes; pruebas de tramo compartido. |
| Mutación concurrente de decisiones | Transacción `FOR UPDATE`, triggers guard/CHECK, solo medición única; auditoría append-only. |
| Fuga de roles (supervisor/vendedor/administrador) | `config.roles` en todas las rutas, guard `dueno` con `DECISION_WRITE_FORBIDDEN`, sin endpoint admin en `/analysis`, guard web y pruebas 403. |
| Colisión de advisory locks | Claves nuevas `20261228`/`20261229`; single-flight por lock de sesión; idempotencia por `UNIQUE(period_month)` y cola. |
| Fallo de auditoría en exportación | Auditoría en la misma transacción antes de responder; si falla no entrega CSV (500). |
| Fechas evaluadas en UTC | Helpers de `America/Mexico_City` y `period_month` DATE validado; pruebas de límites de mes. |

### Compuertas

- **G-E06-1 (`dueño`):** firmar `E06-OQ-09` (`A-E06-1`) antes de calificar `KR-2.1` y cerrar `E06-S1`.
- **G-E06-2 (`dueño` y PM):** firmar `E06-OQ-10` (`A-E06-2`) antes de construir `E06-S1` y `E06-S2`.
- **G-E06-3 (`dueño`):** confirmar `UX-OQ-02` (trimestre por periodo de efecto), `UX-OQ-03` (cuatro métricas), `UX-OQ-04` (sin borrado de borrador) y `UX-OQ-06` (impresión auditada).
- **G-E06-4 (arquitecto / `bmad-build`):** aplicar migración `202612270001` con dbmate y verificar down/up en base de prueba; en esta corrida solo se documenta, no se aplica.
- **G-E06-5 (`bmad-build`):** verificar el deep link a `E08` con un viaje de mes anterior fuera de la ventana inicial de 7 días sin recálculo.
- **G-E06-6 (arquitecto):** sincronización de espina (`AD-14`, Contract Index, mapa de capacidades) y PRD padre (`UJ-2` paso 4) aplicada en esta corrida; sin tocar otras épicas.

### Plan de pruebas

1. **Unitarias puras (`@geokontrol/analysis`):** calendario local y límites de mes/año bisiesto; retención; default `lastClosedMonth`; clasificación de viaje comparable y catálogo de motivos; consumo ponderado, una conversión km/L, referencia conservada, desviación firmada, ceros/nulls; desvío (sumas, promedios, ceros válidos, exclusión de incompletos, flota solo contexto); tiempo (suma de segundos, promedio firmado, redondeo); arribo (paradas medidas/excluidas, solo carga, `measuredOrders`); comparaciones mes anterior/año anterior y `sin_comparacion`; muestra mínima OR y prioridad de estado; decisiones (antes, después, efecto medido/no medible, siguiente sostiene/no_sostiene/no_medible, redondeos y dirección).
2. **API con doble de `Pool`:** validación `400 VALIDATION_ERROR` `fields.month` (formato, futuro, anterior a retención) y fields de decisión/cita/trimestral/cursor; roles `supervisor`/`dueno` leen, supervisor escribe `403 DECISION_WRITE_FORBIDDEN`, vendedor/administrador `403 FORBIDDEN`; `en_conciliacion` sin cifras vs cerrado con snapshot; `empty=true`; decisión borrador/publicada (`409 DECISION_IMMUTABLE`), cita inválida (`409 DECISION_CITATION_INVALID`), `before` pendiente (`409 DECISION_BEFORE_PENDING`), PATCH vacío (`400 EMPTY_PATCH_PAYLOAD`); no comparables filtros/paginación/`counts`/`fuera_de_periodo`; export CSV inserta auditoría antes de responder y headers; print-audit; fallo de auditoría no entrega CSV; job `analysis-monthly` (lock local ocupado, sin env no llama, token/cuerpo correctos, parseo de contadores).
3. **Integración (`TEST_DATABASE_URL`):** migración `202612270001` up/down/up con down tolerante (tablas y columnas ausentes) y 40 migraciones previas intactas; triggers inmutables rechazan UPDATE/DELETE/TRUNCATE en informes y auditoría; decisiones publicadas rechazan cambios de contenido y aceptan solo medición; DELETE bloqueado; constraints CHECK/UNIQUE/FK; flujo completo sembrando trips/verdicts/summaries/fuel segments/comparisons, cierre vía endpoint interno bajo lock con reporte generado una vez (idempotente) y referencia conservada tras cambiar `units.fuel_reference_l100km`; concurrencia de dos llamadas internas (una en cero), reclamo de `en_proceso` vencido, backoff 15/30/60 y `attempts`; cierre por ventana con pendientes listados no comparables y cierre anticipado con todos congelados; decisiones extremo a extremo con cierre de periodo de efecto y siguiente (`sostiene`/`no_sostiene`), auditoría y cita; auditoría de exportación/impresión; retención 36 meses; verificación de 0 escrituras en fuentes operativas durante cierre y CRUD de decisiones.
4. **Worker:** prueba unitaria del trabajo `analysis-monthly` con fetch simulado, lock local busy, sin configuración y error de API; integración con cliente interno y `X-Internal-Token`; verificación de que el worker no recibe `OSRM_BASE_URL`.
5. **Aceptación web:** recorridos `E06-UJ-1`..`E06-UJ-4` con mockups/EXPERIENCE; guard web y redirecciones de rol; enlace «Abrir viaje» a E08; CSV idéntico a la vista; impresión registra auditoría y pie; estados `en conciliación`, vacío, `sin referencia`, `muestra insuficiente`, `sin datos suficientes`, no comparables, decisión publicada inmutable, trimestral.

## Open questions

### `E06-OQ-09` — «Unidad con rastreador» para `KR-2.1` (propuesta pendiente de firma del dueño)

- **Estado:** abierta; dueño/arquitecto. No bloquea construir; sí calificar `KR-2.1` y cerrar `E06-S1` (compuerta `G-E06-1`).
- **Propuesta (`A-E06-1`):** una unidad cuenta con rastreador en el mes `M` si existe al menos un `device_links` con `unit_id = unidad` cuyo intervalo `[linked_at, COALESCE(unlinked_at, ∞))` se solapa con `[monthStartLocal, nextMonthStartLocal)` y cuyo `device_id` pertenece a un `devices.is_active = true` al cierre del informe; se incluyen unidades hoy inactivas (`units.is_active = false`) si tuvieron vínculo vigente con localizador activo en `M`. El informe guarda `has_tracker` por unidad y `unitCoverage` con `unitsWithTracker` (denominador), `unitsWithTrackerWithData` y `unitsWithTrackerComparable`, más `trackerDefinition { code: 'vinculo_vigente_en_mes', status: 'propuesta_pendiente'|'aprobada', text }`. Mientras esté pendiente, la UI muestra `N unidades con datos` y la línea pendiente; no etiqueta unidades como «con rastreador» ni califica `KR-2.1`.
- **Decisión del dueño:** `[ ]` aprueba la definición propuesta (vínculo vigente en el mes) · `[ ]` elige instantánea estricta al cierre (`unlinked_at IS NULL` y `devices.is_active = true` en `generated_at`) · `[ ]` otra: ______________. Fecha/firma: __________.
- **Impacto si cambia:** solo el predicado del builder, `tracker_definition_code` y el texto de `methodNote`; sin migración ni cambio de DTOs. Los informes ya cerrados conservan su definición y snapshot.

### `E06-OQ-10` — Fórmulas exactas de agregación mensual (propuesta pendiente de firma dueño/PM)

- **Estado:** abierta; arquitecto/PM; dueño firma. No bloquea construir, sí fijar fórmulas antes de `E06-S1` y `E06-S2` (compuerta `G-E06-2`).
- **Propuesta (`A-E06-2`):**
  - **Viaje comparable:** `operational_date` en `M`; `status='cerrado'`; `trip_verdicts.verdict='completo'`; `analysis_trip_summaries.status='listo'` con `content_frozen_at` no nulo; `content.time.complete=true`; `content.corridor.deviation.complete=true`. Resto no comparable con el catálogo de motivos; fuera de periodo aparte.
  - **Consumo:** `Σ liters_attributed / Σ distance_m × 100` (4 decimales) de piezas `fuel_segment_trips` de viajes comparables del mes en tramos `cerrado` + `completo`; `km/L = 100 / L100km` con `l100kmToKmPerL` una sola vez; referencia usada de `fuel_segment_comparisons` vigente del tramo completo evaluado más recientemente o snapshot de `units.fuel_reference_l100km`; `deviationPct = ((consumo − referencia)/referencia) × 100` redondeado 2 con signo (positivo = consume más). Tramos abiertos/incompletos excluidos y listados con motivo. Ceros: sin atribución es `null`, nunca `0 L`/`$0.00`.
  - **Desvío:** `sustainedExitsTotal = Σ`, `distanceOutsideMTotal = Σ`, `timeOutsideSecondsTotal = Σ`, `timeOutsideMinutesTotal = roundSignedMinutes(segundos totales)`; promedios por `measuredTrips` (distancia 1 decimal, tiempo minutos enteros, salidas 2 decimales); cero válido con viajes comparables.
  - **Tiempo:** `totalDiffSeconds = Σ`, `totalDiffMinutes = roundSignedMinutes(total)`, `averageDiffMinutes = roundSignedMinutes(total / measuredTrips)`; firmado, etiqueta «diferencia esperada».
  - **Arribo:** paradas de entrega con ETA y arribo (`arrivalDiffSeconds`/`arrivalDiffMinutes` de E08); `measuredStops`, totales de segundos/minutos, `averageArrivalDiffMinutes = roundSignedMinutes(segundos / measuredStops)`, `measuredOrders` como contexto; paradas sin arribo/ETA excluidas con motivo y bloque `complete=false` si existen; solo carga sin paradas → `null` motivo `sin_paradas_de_entrega`.
  - **Flota:** mismo cálculo sobre todos los viajes comparables de todas las unidades, convertido a km/L, sin umbral ni referencia; contexto (`fleetContext.contextOnly=true`) y base de métricas para decisiones de alcance `flota`.
  - **Muestra y estado:** suficiente si `comparableTrips >= monthly_min_comparable_trips` (3) **o** `periodDistanceKm >= monthly_min_comparable_km` (100.0), con `periodDistanceKm = Σ distance_m de piezas completas de viajes comparables / 1000`; estados `sin_datos_suficientes` > `muestra_insuficiente` > `sin_referencia` > `comparable`.
  - **Comparaciones:** consumo por `deltaPct` firmado + valores en km/L; desvío/tiempo/arribo por delta firmado en unidad nativa provista por el backend; `comparable|no_comparable|sin_comparacion` con motivos; sin ceros inventados.
  - **Decisiones:** consumo = `L/100 km` (4 decimales), delta `después − antes`, `deltaPct` 2; desvío = `distanceOutsideMTotal` (m); tiempo = `averageDiffMinutes` (min); arribo = `averageArrivalDiffMinutes` (min); en las cuatro, delta negativo = mejora; comparable si informe cerrado + muestra suficiente (unidad) + bloque `complete` (consumo además con referencia); efecto medido si antes y después comparables; período siguiente `sostiene` si después fue mejora y el siguiente comparable mantiene delta negativo contra antes.
- **Decisión del dueño/PM:** `[ ]` aprueba las fórmulas propuestas (`A-E06-2`) · `[ ]` ajustes: ______________. Fecha/firma: __________.
- **Impacto si cambia:** se actualiza `@geokontrol/analysis`, `methodNote` y `ANALYSIS_MONTHLY_CALCULATOR_VERSION`; los informes ya cerrados permanecen inmutables con su versión. No requiere migración.

### Decisiones UX recomendadas adoptadas (a confirmar por el dueño; no bloquean arquitectura)

- `UX-OQ-01`: tres rutas hijas bajo `/analisis/comparacion-historica` (`informe`, `decisiones`, `trimestral`), unidad con `&unidad=`, impresión en `/imprimir`.
- `UX-OQ-02`: la vista trimestral agrupa por **periodo de efecto** (`grouping='periodo_efecto'`), mostrando la fecha de publicación como dato.
- `UX-OQ-03`: cuatro métricas elegibles en decisiones (`consumo`, `desvio_sostenido`, `diferencia_esperada_tiempo`, `arribo_por_parada`); si el dueño elige tres, se retira `arribo_por_parada` del CHECK/selector con migración aditiva y nuevo contrato.
- `UX-OQ-04`: no hay borrado de borradores; quedan editables y no entran al trimestral hasta publicarse; `DELETE` bloqueado por trigger.
- `UX-OQ-05`: consumo con delta porcentual firmado más valor base en km/L; desvío/tiempo/arribo con delta firmado en unidad nativa provista por el backend.
- `UX-OQ-06`: la impresión se registra como exportación `format='impresion'` al confirmarla mediante `POST /monthly/print-audit`.
- `UX-OQ-07`: mientras `E06-OQ-09` esté `propuesta_pendiente` la UI muestra `N unidades con datos` y la línea pendiente; no califica `KR-2.1`.
- `UX-OQ-08`: `methodNote` viene del informe/backend; mientras `E06-OQ-10` siga pendiente muestra el aviso de pendiente y no redacta fórmulas propias.

### Supuestos de diseño adoptados

| Supuesto | Valor adoptado | Qué cambia si se firma otro |
|---|---|---|
| `A-E06-1` unidad con rastreador | Vínculo vigente en el mes con localizador activo (`E07`), incluye unidades hoy inactivas con historia. | Solo predicado del builder y código/estado de definición; sin migración. |
| `A-E06-2` fórmulas de agregación | Las de [Monthly aggregation formulas and comparability](#monthly-aggregation-formulas-and-comparability). | Solo `@geokontrol/analysis` + versión de calculadora + `methodNote`; informes cerrados conservan versión. |
| `A-E06-3` métrica canónica de decisión | Desvío = distancia fuera total (m); tiempo = promedio de diferencia esperada (min); arribo = promedio por parada (min); consumo = L/100 km. | Cambia solo el mapeo en `@geokontrol/analysis` y el contrato de métrica; sin migración. |
| `A-E06-4` fuera de periodo | Viajes con `closed_at`/`cancelled_at` en el mes y `operational_date` fuera del mes se cuentan aparte. | Cambia solo la consulta de detección; snapshot igual. |
| `A-E06-5` sin congelar al vencer ventana | Se lista `sin_congelar` no comparable y no bloquea cierre. | Si el dueño pide esperar más, cambia `deadlineAt`/ventana; no el esquema. |
| `A-E06-6` unidades del informe | Todas las filas de `units` al cierre (activas e inactivas); sin viajes/rastreador = `sin_datos_suficientes`. | Si solo se listan con datos/rastreador, cambia el builder y la UI; sin migración. |
| `Compuerta E06-OQ-09/10` | Propuestas documentadas; no bloquean construir, sí calificar `KR-2.1` y fijar fórmulas. | Requieren firma del dueño antes de cerrar `E06-S1`/`E06-S2` según `G-E06-1`/`G-E06-2`. |
| `Deep link E08` | Se confirma ruta existente `/analisis/planeado-contra-real?modo=lista&unitId&from&to&trip`; E08 ya acepta rango dentro de retención. | Si E08 no abriera el viaje con esos parámetros en build, se ajusta la UI/contrato de enlace sin tocar la API de E08. |

## Confirmación del dueño 2026-12-27

- Decision: 2026-12-27 - El dueño aprobó `E06-OQ-09` (`A-E06-1`), `E06-OQ-10` (`A-E06-2`), `UX-OQ-01`..`UX-OQ-08` y los supuestos `A-E06-3`..`A-E06-6` (métrica canónica por decisión; viajes fuera de periodo detectados por `closed_at`/`cancelled_at`; `sin_congelar` no bloquea cierre; todas las unidades del catálogo al cierre). `G-E06-1`, `G-E06-2` y `G-E06-3` quedan satisfechas y no quedan supuestos de diseño abiertos.

## Actualización 2026-12-28 (implementación E06)

- `infra/migrations/202612270001_analysis_monthly_reports.sql` y la migración aditiva `infra/migrations/202612280001_analysis_decision_measurement_fix.sql` están implementadas y verificadas por el ciclo reversible de 42 migraciones; la segunda corrige el CHECK `analysis_manager_decisions_effect_check` para `no_medible` con `after_state='comparable'` y añade el trigger de rechazo de `TRUNCATE`, sin editar la migración aplicada anterior.
- Verificación final: `pnpm -r typecheck` y `pnpm build` OK; suites unitarias `core 68`, `telemetry 205`, `analysis 59`, `fuel 18`, `worker 122`, `mobile 67`, `web 376`; CI completo `52400869246` con suite de API verde y deploy correcto; `hookTimeout` de integración ajustado a 30 s para el ciclo de 42 migraciones.
