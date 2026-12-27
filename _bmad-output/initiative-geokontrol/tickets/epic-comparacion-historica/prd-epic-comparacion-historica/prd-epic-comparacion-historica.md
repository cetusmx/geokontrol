---
title: "E06: Comparación histórica — Epic PRD"
template: prd-epic
label: "Epic PRD"
version: 1.0.0
description: "One capability's requirements, with or without a parent PRD: journeys, EARS requirements, rules, measures."
not_for: "Work with several capabilities, which needs its outcomes and epic map first (`prd`); a hobby project, or an idea to try before committing (`prototype-plan`); a single story, which is a story ticket from Sofia (`bmad-agent-po`); a regulated or contracted baseline (`srs`)."
agents: [bmad-agent-pm]
facilitation_order: [context, invariants, journeys-and-flows, rules-edge-cases-and-failure-modes, requirements, instrumentation, seams, product-specifics, changes-to-the-parent, chunky-story-slice-map, open-questions]
guidance: C:/Users/rodro/Documents/workspace/Proyectos-Spec-Driven/BMAD/Geokontrol/.agents/skills/bmod-method/doc-templates/guidance-method.md
rubric: C:/Users/rodro/Documents/workspace/Proyectos-Spec-Driven/BMAD/Geokontrol/.agents/skills/bmod-method/doc-templates/rubric-planning.md
lint: uv run "{project-root}/_bmad/method/scripts/spec_lint.py" "{doc}"
status: final
created: "2026-12-27"
updated: "2026-12-27"
view: offer
mode: freeform
sources:
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/epic-comparacion-historica.md"
  - "_bmad-output/initiative-geokontrol/initiative-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md (CAP-8, UJ-2, OKR-2/KR-2.1/KR-2.2, OQ-11, epic map E06)"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md (AD-1, AD-6, AD-10, AD-14, AD-52, AD-55, AD-67, Contract Index)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/epic-planeado-contra-real.md y arch-epic-planeado-contra-real/contract.yaml v1.1.0 (analysis_trip_summaries, GET /api/v1/analysis/summaries, congelamiento por componentes)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml (tramos, reparto del tramo, comparación versionada, referencia por unidad, GET /api/v1/fuel/units, GET /api/v1/fuel/overview)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml (trip_verdicts, veredicto, exclusión, cancelación)"
  - "_bmad-output/initiative-geokontrol/deferred-work.md"
  - "docs/decisions/adr-resumen-materializado-planeado-contra-real-y-congelamiento-por-componentes.md"
  - "docs/decisions/adr-comparacion-combustible-versionada.md"
  - "docs/decisions/adr-reparto-combustible-en-centesimas.md"
  - "Respuestas del dueño al refinamiento de E06 (2026-12-27)"
---

# E06: Comparación histórica — Epic PRD

## Table of Contents

- [Context](#context) — objetivo, `CAP-8`, `OKR-2`, decisiones del 2026-12-27, matriz de métricas, supuestos y fuera de alcance
- [Invariants](#invariants) — invariantes del padre que obligan esta épica
- [Journeys and flows](#journeys-and-flows) — cuatro recorridos del dueño y del supervisor
- [Rules, edge cases and failure modes](#rules-edge-cases-and-failure-modes) — bordes de periodo, comparabilidad, muestra y decisiones
- [Requirements](#requirements) — 71 requisitos atómicos en sintaxis EARS
- [Instrumentation](#instrumentation) — medición de `KR-2.1`, `KR-2.2`, soporte a `KR-1.1`, contramétricas y auditoría
- [Seams](#seams) — costuras con `E01`, `E02`, `E03`, `E04`, `E05`, `E07`, `E08`, `E09` y OSRM
- [Product specifics](#product-specifics) — no aplica
- [Changes to the parent](#changes-to-the-parent) — deltas propuestos al PRD de la iniciativa y a la espina
- [Chunky story slice map](#chunky-story-slice-map) — cuatro historias y matriz de cobertura
- [Open questions](#open-questions) — ocho decisiones cerradas, dos definiciones abiertas y compuertas pendientes

## Context

- **Documento padre:** [PRD de la iniciativa](../../../prd-geokontrol/prd-geokontrol.md) · [Ticket de la épica](../epic-comparacion-historica.md) · [Espina de arquitectura](../../../arch-spine-geokontrol/arch-spine-geokontrol.md).
- **Objetivo de la épica:** al cierre de cada mes calendario, el dueño compara sin trabajo manual el consumo de combustible por unidad contra su referencia y contra su historial, junto con desvíos y tiempos de entrega, separando todo viaje no comparable con su motivo, y registra decisiones de gerencia con una métrica nombrada para medir su efecto antes/después en el periodo siguiente.
- **Capacidad cubierta:** Comparación histórica entre periodos y unidades contra referencia ([CAP-8](../../../prd-geokontrol/prd-geokontrol.md#capabilities-matrix)).
- **OKR que mueve:** [OKR-2 / KR-2.1](../../../prd-geokontrol/prd-geokontrol.md#okrs) — «Comparación mensual de consumo por unidad contra su referencia sin trabajo manual»: `Passable` una unidad, un mes; `Good` todas las unidades con rastreador; `Excellent` todas las unidades, todos los meses, con atribución por viaje. [OKR-2 / KR-2.2](../../../prd-geokontrol/prd-geokontrol.md#okrs) — «Decisiones tomadas a partir de la comparación, con efecto medido en el periodo siguiente»: `Passable` una decisión documentada; `Good` tres decisiones con efecto medido; `Excellent` el efecto se sostiene dos periodos; registro trimestral con métrica antes/después. Y [OKR-1 / KR-1.1](../../../prd-geokontrol/prd-geokontrol.md#okrs) como consumidor de la comparación (abrir el periodo y el viaje de origen sin recalcular).
- **Invariantes vinculantes:** consumo como reparto ([INV-7](../../../prd-geokontrol/prd-geokontrol.md#invariants)), métrica incompleta marcada ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)) y aislamiento por empresa ([INV-15](../../../prd-geokontrol/prd-geokontrol.md#invariants)). Como lectura de datos ya escritos, también respeta fuente declarada (`INV-1`), hora por fuente (`INV-2`), cierre trazable (`INV-5`), puntos atrasados sin ruido (`INV-6`), ruta planeada intacta (`INV-10`), ruteo solo por el backend (`INV-11`), ETA y alertas en el backend (`INV-13`), punto de telemetría inmutable (`INV-17`) y retención de telemetría (`INV-20`).
- **Límite de la épica:** `E06` lee el resumen materializado por viaje de `E08`, las comparaciones y la atribución de `E04` y el veredicto guardado de `E05`; no recalcula plan-vs-real, veredictos, tramos ni atribución. Lo incompleto se marca y no se presenta como comparable (`INV-9`). Todo litro atribuido se muestra como «reparto del tramo» (`INV-7`). Una instalación es una empresa (`AD-1`, `INV-15`).

**Decisiones cerradas con el dueño el 2026-12-27 (para que John cierre `E06-OQ-01`..`E06-OQ-08`):**

1. **Métricas del informe:** consumo `L/100 km` por unidad (reparto del tramo, `E04`), desvío geométrico sostenido y diferencia esperada de tiempo por viaje (`E08`), y arribo por parada o pedido. Cada métrica conserva su marca de completitud y no se mezclan incompletas con completas.
2. **Periodo mensual cerrado:** mes calendario en `America/Mexico_City`; cada viaje pertenece al mes por `trips.operational_date` (igual que `E08`). El periodo se cierra automáticamente al terminar el mes y cuando los viajes del mes tienen resumen listo y congelado o agotada la ventana de reconciliación (`verdict_reconciliation_hours`, 72 h por defecto). Los viajes de otro `operational_date` quedan fuera y se cuentan aparte con motivo.
3. **Referencia y periodos anteriores:** cada unidad se compara contra la referencia `L/100 km` fijada por gerencia y conservada en cada comparación (`OQ-11`, `E04`), contra el mes anterior y contra el mismo mes del año anterior cuando exista en la retención de al menos tres años; el promedio de flota es solo contexto. Sin referencia, la unidad se marca «sin referencia» y su comparación queda incompleta (`INV-9`).
4. **Viajes no comparables:** ninguno entra en totales, promedios ni comparaciones (`INV-9`, `AD-6`); se listan aparte con etiqueta y motivo —cancelado sin métricas; excluido con motivo, autor y hora; incompleto, sin veredicto, sin ruta o con resumen pendiente separados y contados—. El informe muestra la cobertura de la muestra (comparables sobre total y conteo por motivo).
5. **Muestra mínima:** umbral configurable por empresa, por defecto al menos 3 viajes comparables o 100 km recorridos en el periodo; por debajo, la unidad muestra «muestra insuficiente», sus datos crudos y viajes, sin desviación contra referencia ni promedio comparable.
6. **Decisiones de gerencia:** solo el dueño registra título/descripción, métrica nombrada de la matriz, alcance (unidad o flota), periodo de efecto (mes), valor «antes» tomado del periodo previo cerrado, valor «después» tomado automáticamente del informe del periodo de efecto, autor y fecha/hora. Publicada queda inmutable con historial de auditoría.
7. **Roles, superficies, exportación y auditoría:** en `/analisis`, sección Comparación histórica, el dueño consulta y registra decisiones; el supervisor consulta en solo lectura; `vendedor` y `administrador` no acceden (`AD-14`). El informe mensual es visible, exportable a CSV e imprimible; las decisiones y las exportaciones quedan auditadas.
8. **Aceptación de KR-2.1 y KR-2.2:** bandas del PRD; `KR-2.1` se mide por generación automática del informe mensual sin intervención manual con fecha de generación registrada (`Passable` 1 unidad/1 mes; `Good` todas las unidades con rastreador; `Excellent` todas las unidades, todos los meses, con atribución por viaje). `KR-2.2` se mide por registro trimestral de decisiones con métrica nombrada y antes/después del periodo siguiente (`Passable` ≥1 documentada; `Good` ≥3 con efecto medido; `Excellent` el efecto se sostiene dos periodos).

### Matriz de métricas de la comparación mensual

| Métrica | Unidad canónica y presentación | Fuente dueña | Agregación mensual | Regla de comparabilidad | Historia |
|---|---|---|---|---|---|
| Consumo de combustible del periodo (reparto del tramo) | Guardado en `L/100 km`; referencia con 2 decimales; mostrado en km/L con una sola conversión; desviación porcentual firmada (positiva = consume más que la referencia) | `E04`: `fuel_segments`, `fuel_segment_trips`, `fuel_segment_comparisons`, `units.fuel_reference_l100km` | Σ litros atribuidos / Σ km × 100 de tramos cerrados del periodo, ponderado por km; el reparto por viaje se muestra como evidencia de `Excellent` | Solo tramos cerrados completos con veredicto completo; sin referencia o muestra insuficiente queda incompleta y no comparable (`INV-9`) | `E06-S1` (`E06-REQ-22`..`E06-REQ-25`, `E06-REQ-32`..`E06-REQ-34`) |
| Desvío geométrico sostenido | Salidas sostenidas (conteo), distancia fuera del corredor (m) y tiempo fuera (min) | `E08`: `AnalysisCorridorBlock.deviation` del resumen materializado, con regla y ancho de `E05` (`AD-61`) | Suma de distancia y tiempo fuera y conteo de salidas sobre viajes comparables; promedio por viaje con la cobertura visible | Viaje comparable con veredicto completo, ruta vigente y ≥2 puntos preferidos válidos; si falta, desvío incompleto y fuera | `E06-S2` (`E06-REQ-26`, `E06-REQ-44`..`E06-REQ-47`) |
| Diferencia esperada de tiempo del viaje | Minutos enteros firmados (positivo = real posterior o más largo que el plan); segundos para auditoría; etiqueta «diferencia esperada», nunca «desvío» | `E08`: `AnalysisTimeBlock.totalDiffMinutes` del resumen materializado | Suma y promedio sobre viajes comparables del periodo | Viaje con salida y regreso planeados y `started_at`/`closed_at` completos; si falta, tiempo incompleto y fuera | `E06-S2` (`E06-REQ-27`, `E06-REQ-44`..`E06-REQ-47`) |
| Arribo por parada o pedido | Minutos enteros firmados por parada o pedido; agregado del mes sobre paradas con ETA y arribo | `E08`: `AnalysisStop.arrivalDiffMinutes`; arribo por geocerca de `E05`; evidencia `E03` opcional informativa | Promedio y conteo de paradas o pedidos medidos sobre viajes comparables | Parada o pedido sin arribo o sin ETA queda incompleto y fuera del agregado | `E06-S2` (`E06-REQ-28`, `E06-REQ-44`..`E06-REQ-45`) |
| Atribución de combustible por viaje | Litros (2 decimales) y costo MXN (2 decimales) por tramo; siempre «reparto del tramo» | `E04`: `AnalysisFuelItem` / `fuel_segment_trips` | Se muestra por viaje; alimenta el consumo del periodo | Reparto nunca medición directa (`INV-7`); tramo incompleto se marca y no compara | `E06-S1`, `E06-S2` (`E06-REQ-23`, `E06-REQ-24`, `E06-REQ-69`) |
| Promedio de flota (contexto) | `L/100 km` y km/L ponderado por km de tramos cerrados completos | `E04`: `FleetContext` o cálculo de `E06` con las mismas reglas | Contexto del periodo, nunca la vara de la unidad | Excluye incompletos; solo informativo | `E06-S1`, `E06-S2` (`E06-REQ-31`) |

**Supuestos de trabajo:**

- `E06` no llama a OSRM y no reprocesa telemetría: lee `analysis_trip_summaries` y `GET /api/v1/analysis/summaries` por rango (`E08-REQ-52`, `E08-REQ-53`, `E08-REQ-69`) y las comparaciones guardadas de `E04`. La única escritura nueva de `E06` es su propio registro de periodos cerrados y decisiones de gerencia.
- La ventana de reconciliación es la de `E05` (`company_settings.verdict_reconciliation_hours`, 72 h por defecto); un viaje del mes deja de cambiar cuando su veredicto y sus tramos usados están congelados o la ventana venció.
- Diferencia de tiempo firmada en minutos enteros; instantes en UTC; meses, fechas de filtro y presentación en `America/Mexico_City`.
- Los viajes de solo carga cuentan para consumo, desvío y tiempo del viaje; no aportan métrica de arribo por pedido porque no tienen paradas de entrega.
- El selector de unidad usa `GET /api/v1/fuel/units` de `E04` (`AD-55`), que incluye unidades activas e inactivas.
- La definición operativa de «unidad con rastreador» para `KR-2.1` y las fórmulas exactas de agregación mensual quedan como [Open questions](#open-questions) (`E06-OQ-09`, `E06-OQ-10`) para no inventar decisiones ni fórmulas.

**Fuera de alcance de esta épica:**

- Recalcular o modificar telemetría, ruta planeada, veredictos, tramos, atribución de combustible o la referencia de la unidad: cualquier corrección se hace en su épica dueña (`E02`, `E04`, `E05`).
- La ficha detallada de un viaje individual y la evaluación del corredor: `epic-planeado-contra-real` (`E08`); `E06` enlaza al viaje de origen sin duplicar la ficha.
- Administrar la referencia `L/100 km` de las unidades: `E04` (API de administrador, `OQ-11`).
- Capturar cargas o corregir tramos: `E04`. Cerrar o excluir viajes: `E05`/`E02`.
- Analítica predictiva, presupuestos, costo por kilómetro como KPI o comparación entre empresas: fuera de v1 (`AD-1`).

**Punto de partida en el código:** `E04`, `E05` y `E08` están en `done`. Existen `analysis_trip_summaries` con `GET /api/v1/analysis/summaries` (rango obligatorio `from`/`to` en `America/Mexico_City`, filtros de unidad, veredicto y estado, `REPEATABLE READ READ ONLY`), `fuel_segments`, `fuel_segment_trips` con `attribution_kind='reparto_del_tramo'`, `fuel_segment_comparisons` versionadas que conservan la referencia usada, `GET /api/v1/fuel/overview`, `GET /api/v1/fuel/units` y `trip_verdicts` con `frozen_at` y exclusión. No existe todavía el periodo mensual cerrado, el informe mensual, la comparación multi-periodo ni el registro de decisiones de gerencia.

## Invariants

Esta épica no agrega invariantes locales. Rigen, sin reescritura, el [consumo como reparto (INV-7)](../../../prd-geokontrol/prd-geokontrol.md#invariants), la [métrica incompleta marcada (INV-9)](../../../prd-geokontrol/prd-geokontrol.md#invariants) y el [aislamiento por empresa (INV-15)](../../../prd-geokontrol/prd-geokontrol.md#invariants), cumplido por instalación con `AD-1`. El texto de estos invariantes vive en el PRD de la iniciativa y cada requisito de esta épica que los toca los cita.

## Journeys and flows

### E06-UJ-1 — El dueño revisa el consumo del mes de una unidad contra su referencia y su mes anterior

- **Protagonista:** `dueño` en `apps/web`, sección Análisis, vista Comparación histórica; el `supervisor` recorre la misma vista en solo lectura.
- **Inicio:** terminó un mes calendario y el dueño quiere saber cómo consumió cada unidad sin pedirle el informe a nadie.
- **Recorrido:**
  1. Abre Comparación histórica; por defecto ve el último mes cerrado, con la opción de elegir otro mes dentro de la retención de al menos tres años (`E06-REQ-01`..`E06-REQ-03`, `E06-REQ-09`, `E06-REQ-13`, `E06-REQ-14`, `E06-REQ-38`..`E06-REQ-40`).
  2. **Momento de valor:** el informe del mes ya fue generado sin intervención manual; ve el consumo del periodo por unidad en km/L con una sola conversión, la referencia usada, la desviación porcentual firmada y la comparación contra el mes anterior y contra el mismo mes del año anterior (`E06-REQ-22`..`E06-REQ-25`, `E06-REQ-30`, `E06-REQ-32`..`E06-REQ-36`, `E06-REQ-68`, `E06-REQ-69`).
  3. Ve el promedio de flota solo como contexto, nunca como la vara de la unidad, y la atribución de combustible por viaje como «reparto del tramo» (`E06-REQ-24`, `E06-REQ-31`).
  4. Si la unidad no tiene referencia, aparece «sin referencia» y la comparación queda marcada como incompleta (`E06-REQ-34`). Si no alcanza la muestra mínima (3 viajes comparables o 100 km por defecto), aparece «muestra insuficiente» con sus datos crudos y viajes, sin desviación ni promedio comparable (`E06-REQ-50`, `E06-REQ-51`).
  5. Exporta el informe mensual a CSV o lo imprime; la exportación queda auditada (`E06-REQ-10`..`E06-REQ-12`).
- **Resolución y diferencias de rol:** el dueño y el supervisor consultan en solo lectura; `vendedor` y `administrador` no acceden (`E06-REQ-03`..`E06-REQ-08`).

### E06-UJ-2 — El dueño revisa desvío y tiempos de entrega del mes y abre el viaje de origen

- **Protagonista:** `dueño` o `supervisor` en la vista de una unidad dentro de un mes cerrado.
- **Inicio:** el dueño quiere ver si las unidades se desviaron o tardaron más en el periodo, además de cuánto combustible consumieron.
- **Recorrido:**
  1. En la vista de la unidad del mes ve el desvío geométrico sostenido —salidas, distancia y tiempo fuera— y la diferencia esperada de tiempo del viaje y del arribo por parada o pedido (`E06-REQ-26`..`E06-REQ-28`, `E06-REQ-30`).
  2. La diferencia de tiempo se etiqueta «diferencia esperada», nunca «desvío»; el desvío es solo la salida sostenida del corredor evaluada por `E08` con la regla de `E05` (`E06-REQ-26`, `E06-REQ-27`, `E06-REQ-29`).
  3. Todos los valores salen de resúmenes materializados y comparaciones guardadas, sin recalcular telemetría, OSRM, veredicto ni atribución (`E06-REQ-29`, `E06-REQ-49`).
  4. El dueño abre el viaje de origen desde la comparación para ver la ficha completa de `E08` sin volver a calcular (`E06-REQ-71`).
- **Resolución:** responde cómo se movió la unidad en el mes y por qué viajes concretos, sin llamar al operador ni pedir informes.

### E06-UJ-3 — El dueño entiende qué viajes quedaron fuera de la comparación y por qué

- **Protagonista:** `dueño` o `supervisor` en el informe mensual de una unidad o de la flota.
- **Inicio:** el informe muestra una cobertura menor que el total de viajes del mes.
- **Recorrido:**
  1. Ve la cobertura de la muestra: viajes comparables contra total, con conteo por motivo (`E06-REQ-48`).
  2. En la lista aparte de no comparables ve cancelados sin métricas; excluidos con motivo, autor y hora; incompletos, sin veredicto, sin ruta o con resumen pendiente, cada uno con su etiqueta y motivo (`E06-REQ-41`..`E06-REQ-47`).
  3. Ningún no comparable suma en totales, promedios ni comparaciones (`E06-REQ-41`).
  4. Si un periodo anterior no fue comparable o una unidad no tiene viajes comparables, la comparación lo dice y no inventa ceros (`E06-REQ-37`, `E06-REQ-52`).
- **Resolución:** el dueño distingue un mes comparable de una muestra sesgada y ve la contramétrica «Viajes marcados sin telemetría».

### E06-UJ-4 — El dueño registra una decisión de gerencia y mide su efecto en el periodo siguiente

- **Protagonista:** `dueño` que registra; `supervisor` que consulta en solo lectura.
- **Inicio:** a partir de la comparación, el dueño decide una acción operativa y quiere medir si funcionó.
- **Recorrido:**
  1. Registra una decisión con título/descripción, una métrica nombrada de la matriz (consumo, desvío o tiempo), alcance (unidad o flota) y periodo de efecto (mes) (`E06-REQ-53`..`E06-REQ-55`).
  2. El sistema toma el valor «antes» del periodo previo cerrado y lo conserva como instantánea; puede guardar en borrador y publicar (`E06-REQ-56`, `E06-REQ-60`).
  3. **Momento de valor:** al cerrarse el periodo de efecto, el valor «después» se llena automáticamente desde el informe cerrado y muestra el efecto medido antes/después para la métrica nombrada (`E06-REQ-57`, `E06-REQ-58`). Si no hay dato comparable, dice «no medible» con su motivo (`E06-REQ-58`, `E06-REQ-63`).
  4. En el periodo siguiente comprueba si el efecto se sostiene dos periodos; la vista trimestral reúne las decisiones publicadas para calificar `KR-2.2` (`E06-REQ-59`, `E06-REQ-67`, `E06-REQ-70`).
  5. Una decisión publicada no se edita ni se borra; una corrección exige una decisión nueva que cite la anterior; autor y fecha/hora quedan visibles y auditados (`E06-REQ-60`..`E06-REQ-62`, `E06-REQ-12`).
- **Resolución y diferencias de rol:** solo el dueño registra y publica; el supervisor consulta en solo lectura; `vendedor` y `administrador` no acceden (`E06-REQ-04`..`E06-REQ-06`).

```mermaid
flowchart TD
  A["Dueño abre Comparación histórica"] --> B["Elige mes calendario cerrado y unidad o flota"]
  B --> C{"¿Periodo cerrado?"}
  C -->|"No (en conciliación)"| D["Muestra avance «en conciliación»; sin informe definitivo"]
  C -->|"Sí"| E["Lee informe generado sin trabajo manual"]
  E --> F["Consumo L/100 km vs referencia, mes anterior y año anterior"]
  E --> G["Desvío sostenido y diferencia esperada de tiempo"]
  E --> H["Lista aparte de no comparables y cobertura de muestra"]
  F --> I{"¿Referencia y muestra suficientes?"}
  I -->|"No"| J["«Sin referencia» o «muestra insuficiente»; no comparable (INV-9)"]
  I -->|"Sí"| K["Comparación completa y comparable"]
  E --> L["Dueño registra decisión de gerencia con métrica nombrada"]
  L --> M["Al cerrar periodo de efecto: valor después automático y efecto medido"]
```

## Rules, edge cases and failure modes

| Caso | Comportamiento del producto |
|---|---|
| Mes calendario | Cada periodo es un mes calendario en `America/Mexico_City`; la presentación y los filtros usan la fecha local (`E06-REQ-13`). |
| Pertenencia del viaje | Un viaje pertenece al mes de su `operational_date`, aunque haya cerrado en el mes siguiente; nunca se asigna por `closed_at`, `started_at` ni `created_at` (`E06-REQ-14`). |
| Viaje fuera de periodo | Un viaje con `operational_date` fuera del mes consultado queda fuera de totales y promedios y se cuenta aparte con motivo «fuera de periodo» (`E06-REQ-17`). |
| Periodo abierto | Mientras el mes calendario no termina, o sus viajes no alcanzan resumen listo y congelado y la ventana de reconciliación no vence, el periodo está «en conciliación» y no emite informe definitivo (`E06-REQ-15`). |
| Cierre automático | Al terminar el mes y cumplirse el congelamiento o vencer la ventana de reconciliación (72 h por defecto), el periodo se cierra y el informe se emite sin intervención manual (`E06-REQ-16`, `E06-REQ-68`). |
| Pendientes al cierre | Si un viaje sigue sin resumen listo o sin congelar al agotarse la ventana, el informe se emite igual y lo lista como no comparable con motivo «resumen pendiente» o «en cálculo» (`E06-REQ-19`, `E06-REQ-46`). |
| Cierre firme | Un periodo cerrado conserva el informe, sus cifras y las referencias usadas; no se recalcula después aunque cambie la referencia vigente de la unidad (`E06-REQ-18`, `E06-REQ-33`). |
| Mes inválido | Un mes futuro, inválido o anterior a la retención de al menos tres años responde `400 VALIDATION_ERROR` (`E06-REQ-20`). |
| Mes sin viajes | El informe muestra un estado vacío explícito con el mes consultado (`E06-REQ-21`). |
| Referencia cambiada a mitad del mes | El informe conserva las referencias usadas por los tramos del periodo; un cambio posterior de la referencia no reescribe comparaciones guardadas (`E06-REQ-18`, `E06-REQ-33`). |
| Sin referencia | La unidad se marca «sin referencia» y su comparación contra referencia queda incompleta y no comparable (`E06-REQ-34`, `INV-9`). |
| Consumo del mes | Suma de litros atribuidos entre suma de km por 100 de los tramos cerrados completos del periodo, ponderado por km; el reparto por viaje se muestra como evidencia (`E06-REQ-22`, `E06-REQ-23`, `INV-7`). |
| Tramo incompleto o abierto | Queda fuera del consumo mensual comparable y se lista aparte con su motivo (`E06-REQ-25`, `INV-9`). |
| Muestra insuficiente | Por debajo de 3 viajes comparables o 100 km del periodo (umbral configurable por empresa) la unidad dice «muestra insuficiente», muestra datos crudos y viajes, y no calcula desviación contra referencia ni promedio comparable (`E06-REQ-50`, `E06-REQ-51`). |
| Unidad sin viajes comparables | Se lista como «sin datos suficientes» y queda fuera de totales y promedios comparables (`E06-REQ-52`). |
| Promedio de flota | Es contexto ponderado por km de tramos completos; nunca es la vara de la unidad (`E06-REQ-31`). |
| Viaje cancelado | No muestra métricas de comparación; se lista aparte como no comparable con motivo y hora de cancelación (`E06-REQ-42`). |
| Viaje excluido | Se lista aparte como no comparable con motivo, autor y hora; si salió, sus datos disponibles van marcados «no comparable» (`E06-REQ-43`). |
| Viaje incompleto | Se lista aparte como no comparable con su motivo; la marca se propaga a la métrica que dependa de telemetría incompleta (`E06-REQ-44`, `INV-9`). |
| Sin ruta planeada o evidencia insuficiente | La métrica afectada se marca incompleta y el viaje se separa como no comparable; no se inventa desvío ni tiempo (`E06-REQ-45`). |
| Sin veredicto o resumen pendiente | Se muestra «pendiente» y no comparable; no suma en el periodo (`E06-REQ-46`). |
| Viaje solo de carga | Si es comparable, suma consumo, desvío y tiempo del viaje; no aporta arribo por pedido (`E06-REQ-47`). |
| Veredicto | Se lee el veredicto guardado por `E05` sin recalcularlo ni modificarlo (`E06-REQ-49`, `AD-6`). |
| Periodo anterior no comparable | La comparación se etiqueta «no comparable» con su motivo y no presenta la diferencia como comparable (`E06-REQ-37`). |
| Sin mismo mes del año anterior | Muestra «sin comparación interanual» y no inventa cero (`E06-REQ-36`). |
| Unidad inactiva | Aparece en el selector y en el historial dentro de la retención; sus meses cerrados siguen consultables (`E06-REQ-09`, `E06-REQ-38`). |
| Decisión incompleta | Si falta título, métrica nombrada, alcance o periodo de efecto válido, el sistema rechaza con error de validación (`E06-REQ-65`). |
| Decisión en borrador y publicación | El borrador es editable solo por el dueño; al publicar queda inmutable; una corrección exige una decisión nueva que cite la anterior (`E06-REQ-60`, `E06-REQ-61`). |
| Valor antes sin periodo previo comparable | La decisión se registra con «antes» no comparable y su efecto queda «no medible» con motivo (`E06-REQ-56`, `E06-REQ-58`). |
| Periodo de efecto abierto | La decisión queda «en seguimiento»; al cerrar el periodo se calcula el valor «después» automáticamente (`E06-REQ-57`, `E06-REQ-63`). |
| Decisión no cambia datos | Registrar una decisión no modifica viajes, telemetría, veredicto, combustible ni métricas del informe (`E06-REQ-66`). |
| Rol no autorizado | `vendedor` y `administrador` reciben rechazo en vista y API; el supervisor no puede escribir decisiones (`E06-REQ-05`, `E06-REQ-06`). |
| Exportación | La exportación CSV e impresión usan el mismo informe cerrado; la exportación registra autor, hora y filtros (`E06-REQ-10`..`E06-REQ-12`). |
| Empresa | Cada consulta queda limitada a la empresa desplegada por `AD-1` (`INV-15`) (`E06-REQ-07`). |

```mermaid
stateDiagram-v2
  [*] --> en_conciliacion : Mes en curso o viajes sin congelar dentro de la ventana
  en_conciliacion --> cerrado : Termina el mes y viajes listos/congelados o vence la ventana
  cerrado --> [*] : Informe firme e inmutable
```

```mermaid
stateDiagram-v2
  [*] --> borrador : Dueño crea la decisión
  borrador --> en_seguimiento : Dueño publica; periodo de efecto no ha cerrado
  en_seguimiento --> medido : Cierra el periodo de efecto y hay valor después comparable
  en_seguimiento --> no_medible : Cierra el periodo sin dato comparable
  medido --> seguimiento_dos_periodos : Se evalúa el periodo siguiente
  no_medible --> no_medible : Corrección solo por decisión nueva
  seguimiento_dos_periodos --> [*]
```

## Requirements

### Acceso, roles, superficies y auditoría

- **E06-REQ-01 — Vista en Análisis:** El sistema shall ofrecer la vista Comparación histórica dentro de la sección Análisis.
- **E06-REQ-02 — Lectura del dueño:** El sistema shall permitir al dueño consultar la comparación histórica y el informe mensual en solo lectura.
- **E06-REQ-03 — Lectura del supervisor:** El sistema shall permitir al supervisor consultar la misma vista de comparación histórica en solo lectura.
- **E06-REQ-04 — Registro solo por el dueño:** El sistema shall permitir solo al dueño registrar y publicar decisiones de gerencia.
- **E06-REQ-05 — Rechazo de escritura al supervisor:** IF el supervisor intenta crear, editar o publicar una decisión de gerencia, THEN el sistema shall rechazar la solicitud.
- **E06-REQ-06 — Rechazo a vendedor y administrador:** IF un Usuario con rol `vendedor` o `administrador` solicita la vista o su API, THEN el sistema shall rechazar la consulta.
- **E06-REQ-07 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de la empresa desplegada ([INV-15](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E06-REQ-08 — Solo lectura sobre datos operativos:** El sistema shall no ofrecer acciones sobre Viaje, telemetría, ruta planeada, Veredicto, combustible ni referencia de unidad desde la vista.
- **E06-REQ-09 — Selector de unidad con activas e inactivas:** El sistema shall incluir unidades activas e inactivas en el selector y el historial de la comparación.
- **E06-REQ-10 — Exportación CSV del informe mensual:** El sistema shall permitir exportar a CSV el informe mensual cerrado con sus filtros efectivos.
- **E06-REQ-11 — Vista imprimible del informe mensual:** El sistema shall ofrecer una vista imprimible del informe mensual cerrado con las mismas cifras que la vista.
- **E06-REQ-12 — Auditoría de decisiones y exportaciones:** El sistema shall registrar autor, fecha, hora y alcance de cada decisión y de cada exportación del informe.

### Periodo mensual cerrado

- **E06-REQ-13 — Mes calendario en America/Mexico_City:** El sistema shall definir cada periodo mensual como mes calendario en la zona `America/Mexico_City`.
- **E06-REQ-14 — Pertenencia por `operational_date`:** El sistema shall asignar cada Viaje al periodo por su `operational_date`, nunca por `closed_at`, `started_at` ni `created_at`.
- **E06-REQ-15 — Periodo abierto «en conciliación»:** WHILE el mes calendario no termina y sus Viajes no están listos y congelados, el sistema shall mostrar el periodo «en conciliación».
- **E06-REQ-16 — Cierre automático del periodo:** WHEN termina el mes y vence la ventana de reconciliación o los Viajes quedan congelados, el sistema shall cerrar el periodo sin intervención manual.
- **E06-REQ-17 — Viajes fuera de periodo:** IF un Viaje tiene `operational_date` fuera del mes consultado, THEN el sistema shall excluirlo de totales y contarlo aparte como «fuera de periodo».
- **E06-REQ-18 — Cierre firme del informe:** WHEN un periodo se cierra, el sistema shall conservar su informe y las referencias usadas sin recalcularlo después.
- **E06-REQ-19 — Pendientes no bloquean el cierre:** IF un Viaje sigue pendiente o sin congelar al vencer la ventana, THEN el sistema shall listarlo como no comparable y emitir el informe.
- **E06-REQ-20 — Mes inválido rechazado:** IF el mes es futuro, inválido o anterior a la retención, THEN el sistema shall rechazar la consulta con `400 VALIDATION_ERROR`.
- **E06-REQ-21 — Mes sin viajes:** WHEN el mes consultado no tiene Viajes, el sistema shall mostrar un estado vacío explícito con el mes solicitado.

### Métricas mensuales

- **E06-REQ-22 — Métricas del informe:** El sistema shall incluir consumo `L/100 km`, desvío geométrico sostenido y tiempo del Viaje y del arribo en el informe mensual.
- **E06-REQ-23 — Consumo mensual por unidad:** El sistema shall agregar el consumo del periodo como Σ litros atribuidos / Σ km × 100 de los Tramos cerrados, ponderado por km.
- **E06-REQ-24 — Atribución por viaje como reparto del tramo:** El sistema shall mostrar la atribución de combustible por Viaje como «reparto del tramo», nunca como medición directa ([INV-7](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E06-REQ-25 — Tramos incompletos fuera del consumo comparable:** IF un Tramo está abierto o incompleto, THEN el sistema shall excluirlo del consumo comparable y listarlo aparte con su motivo.
- **E06-REQ-26 — Desvío mensual sin recalcular:** El sistema shall agregar el desvío geométrico sostenido del periodo desde el resumen materializado de `E08` sin recalcularlo.
- **E06-REQ-27 — Tiempo mensual sin recalcular:** El sistema shall agregar la diferencia esperada de tiempo del Viaje como «diferencia esperada», nunca «desvío», desde `E08`.
- **E06-REQ-28 — Arribo por parada o pedido del mes:** El sistema shall agregar la diferencia firmada de arribo de las paradas y Pedidos del periodo desde el resumen de `E08`.
- **E06-REQ-29 — Lectura sin recálculo de fuentes:** El sistema shall leer resúmenes materializados y comparaciones guardadas sin recalcular telemetría, ruta, Veredicto, Tramos ni atribución (`AD-6`).
- **E06-REQ-30 — Presentación en km/L con una sola conversión:** El sistema shall guardar la referencia en `L/100 km` y mostrar el consumo en km/L con una sola conversión.
- **E06-REQ-31 — Promedio de flota solo como contexto:** El sistema shall mostrar el promedio de flota ponderado por km como contexto del periodo, nunca como la vara de la Unidad.

### Referencia por unidad y comparación entre periodos

- **E06-REQ-32 — Comparación contra referencia:** El sistema shall mostrar el consumo del periodo contra la referencia de la Unidad con desviación porcentual firmada.
- **E06-REQ-33 — Referencia conservada por comparación:** El sistema shall conservar la referencia usada por cada comparación y no reescribirla al cambiar la referencia vigente.
- **E06-REQ-34 — Sin referencia:** IF la Unidad no tiene referencia, THEN el sistema shall marcarla «sin referencia» con su comparación incompleta ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E06-REQ-35 — Comparación contra mes anterior:** El sistema shall comparar cada métrica del periodo contra el mes calendario anterior cerrado y mostrar su diferencia.
- **E06-REQ-36 — Comparación contra mismo mes del año anterior:** WHERE exista el mismo mes del año anterior en la retención, el sistema shall compararlo; si falta, mostrará «sin comparación interanual».
- **E06-REQ-37 — Periodo anterior no comparable etiquetado:** IF el periodo anterior es no comparable, THEN el sistema shall etiquetar la comparación con su motivo y no mostrarla como comparable.
- **E06-REQ-38 — Historial de la unidad en retención:** El sistema shall mostrar el historial de la Unidad por meses cerrados dentro de la retención de al menos tres años.
- **E06-REQ-39 — Vista de flota del periodo:** El sistema shall mostrar la tabla de unidades del periodo con sus métricas, cobertura y estado de comparabilidad.
- **E06-REQ-40 — Vista por unidad del periodo:** El sistema shall mostrar el detalle de una Unidad en el periodo con su referencia, comparaciones y Viajes de origen.

### Viajes no comparables y cobertura

- **E06-REQ-41 — Separación de no comparables:** El sistema shall excluir todo Viaje no comparable de totales, promedios y comparaciones y listarlo aparte con etiqueta y motivo ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E06-REQ-42 — Viaje cancelado sin métricas:** IF un Viaje está cancelado, THEN el sistema shall listarlo aparte con su motivo y hora de cancelación, sin métricas de comparación.
- **E06-REQ-43 — Viaje excluido con motivo, autor y hora:** IF un Viaje tiene Veredicto excluido, THEN el sistema shall listarlo aparte con motivo, autor y hora y marcar sus datos «no comparable».
- **E06-REQ-44 — Viaje incompleto con motivo:** IF un Viaje tiene Veredicto incompleto, THEN el sistema shall listarlo aparte como no comparable con su motivo.
- **E06-REQ-45 — Sin ruta o evidencia insuficiente:** IF un Viaje carece de ruta vigente o puntos suficientes, THEN el sistema shall marcar la métrica afectada incompleta y separarlo como no comparable.
- **E06-REQ-46 — Sin veredicto o resumen pendiente:** IF un Viaje no tiene Veredicto o resumen listo, THEN el sistema shall mostrarlo «pendiente» y no comparable.
- **E06-REQ-47 — Viaje solo de carga comparable:** WHERE un Viaje de solo carga es comparable, el sistema shall incluirlo en consumo, desvío y tiempo del Viaje sin fila de pedido.
- **E06-REQ-48 — Cobertura de la muestra en el informe:** El sistema shall mostrar en el informe la cobertura de viajes comparables sobre el total y el conteo por motivo.
- **E06-REQ-49 — Veredicto leído sin recalcular:** El sistema shall leer el Veredicto de continuidad guardado por `E05` sin recalcularlo ni modificarlo (`AD-6`).

### Muestra mínima

- **E06-REQ-50 — Umbral configurable por empresa:** El sistema shall exigir por defecto al menos 3 Viajes comparables o 100 km del periodo como umbral configurable por empresa.
- **E06-REQ-51 — Muestra insuficiente no compara:** IF la Unidad no alcanza la muestra mínima, THEN el sistema shall mostrar «muestra insuficiente» con datos crudos y Viajes, sin desviación contra referencia.
- **E06-REQ-52 — Unidad sin viajes comparables:** IF la Unidad no tiene Viajes comparables en el periodo, THEN el sistema shall mostrarla «sin datos suficientes» fuera de totales y promedios comparables.

### Decisiones de gerencia

- **E06-REQ-53 — Registro de decisiones de gerencia:** El sistema shall permitir al dueño registrar decisiones de gerencia ligadas a una métrica nombrada.
- **E06-REQ-54 — Campos obligatorios de la decisión:** El sistema shall exigir título o descripción, métrica nombrada, alcance y periodo de efecto para registrar una decisión.
- **E06-REQ-55 — Métrica nombrada de la matriz y alcance:** El sistema shall aceptar una sola métrica nombrada de la matriz y un alcance de Unidad o de flota.
- **E06-REQ-56 — Valor antes del periodo previo cerrado:** WHEN el dueño elige el periodo de efecto, el sistema shall tomar el valor «antes» del periodo previo cerrado y conservarlo.
- **E06-REQ-57 — Valor después automático del periodo de efecto:** WHEN cierra el periodo de efecto, el sistema shall completar el valor «después» desde el informe cerrado del periodo.
- **E06-REQ-58 — Efecto medido antes/después:** El sistema shall mostrar el efecto medido antes/después de la métrica nombrada o el motivo de «no medible».
- **E06-REQ-59 — Seguimiento del periodo siguiente:** El sistema shall mostrar el resultado del periodo siguiente al de efecto para evaluar si el efecto se sostiene dos periodos.
- **E06-REQ-60 — Borrador y publicación inmutable:** El sistema shall permitir editar el borrador solo al dueño y dejar la decisión publicada inmutable con historial de auditoría.
- **E06-REQ-61 — Corrección por decisión nueva:** IF el dueño necesita corregir una decisión publicada, THEN el sistema shall exigir una decisión nueva que cite la anterior.
- **E06-REQ-62 — Autor, fecha y hora visibles:** El sistema shall mostrar autor, fecha y hora de creación y publicación de cada decisión con su historial de auditoría.
- **E06-REQ-63 — Estados de la decisión:** El sistema shall mostrar cada decisión como borrador, en seguimiento, medido o no medible.
- **E06-REQ-64 — Lista y filtros de decisiones:** El sistema shall listar las decisiones por periodo, Unidad, métrica y estado para dueño y supervisor en solo lectura.
- **E06-REQ-65 — Validación de decisión incompleta:** IF falta un campo obligatorio o la métrica no pertenece a la matriz, THEN el sistema shall rechazar la decisión con error de validación.
- **E06-REQ-66 — Decisión no modifica datos operativos:** El sistema shall no modificar Viajes, telemetría, Veredictos, combustible ni métricas por registrar una decisión.
- **E06-REQ-67 — Vista trimestral de decisiones:** El sistema shall mostrar el registro trimestral de decisiones publicadas con métrica, valores antes/después y estado del efecto.

### Medición OKR

- **E06-REQ-68 (OKR-2) — Generación mensual automática:** WHEN cierra el periodo mensual, el sistema shall generar sin trabajo manual el informe de todas las unidades con localizador vigente y fecha registrada (`KR-2.1`).
- **E06-REQ-69 (OKR-2) — Unidades con rastreador y atribución por viaje:** El sistema shall incluir en el informe mensual todas las unidades con rastreador y la atribución de combustible por Viaje (`KR-2.1`).
- **E06-REQ-70 (OKR-2) — Medición trimestral de decisiones:** El sistema shall mostrar por trimestre las decisiones publicadas con métrica nombrada, valor antes, valor después y estado del efecto (`KR-2.2`).
- **E06-REQ-71 (OKR-1) — Respuesta sin trabajo manual:** WHEN el dueño abre la comparación, el sistema shall mostrar el periodo y abrir el Viaje de origen sin recalcular ni pedir informes (`KR-1.1`).

## Instrumentation

- **`OKR-2 / KR-2.1` — medición de la banda:** el informe mensual se lee una vez por mes cerrado con fecha y hora de generación registradas, sin intervención manual (`E06-REQ-68`). Se califica con la cobertura del informe sobre las unidades con rastreador: `Passable` una unidad y un mes comparados sin trabajo manual; `Good` todas las unidades con rastreador en el mes; `Excellent` todas las unidades, todos los meses, con atribución de combustible por Viaje (`E06-REQ-68`, `E06-REQ-69`, `E06-REQ-23`, `E06-REQ-24`). La definición operativa de «unidad con rastreador» queda en `E06-OQ-09`; el evaluador registra mes, número de unidades incluidas contra el total con rastreador, cobertura de viajes comparables y si el informe se generó sin trabajo manual.
- **`OKR-2 / KR-2.2` — medición de la banda:** el registro trimestral reúne las decisiones publicadas con su métrica nombrada, valor antes, valor después y estado del efecto (`E06-REQ-70`, `E06-REQ-67`, `E06-REQ-56`..`E06-REQ-59`). Se califica por trimestre: `Passable` al menos una decisión documentada; `Good` al menos tres decisiones con efecto medido (antes/después del periodo siguiente); `Excellent` el efecto se sostiene dos periodos (`E06-REQ-59`). El dueño y el evaluador leen la vista trimestral y registran la calificación.
- **`OKR-1 / KR-1.1` — soporte a la banda:** la comparación de un periodo y el acceso al Viaje de origen salen de datos materializados y guardados sin recalcular telemetría ni pedir informes (`E06-REQ-29`, `E06-REQ-71`); la prueba cronometrada semanal de cinco viajes sigue siendo de la iniciativa y la ficha del Viaje es de `E08`. `E06` no se autoaprueba `KR-1.1`.
- **Contramétrica «Viajes marcados sin telemetría»:** el informe muestra la cobertura de viajes comparables sobre el total y el conteo por motivo —incompleto, sin veredicto, sin ruta, cancelado, excluido, resumen pendiente y fuera de periodo— (`E06-REQ-48`, `E06-REQ-41`..`E06-REQ-46`). Si la cobertura baja, el dueño ve que la comparación se apoya en una muestra sesgada.
- **`INV-9` y lectura de incompletos:** cada métrica conserva su marca de completitud y su motivo; las unidades sin referencia o con muestra insuficiente no se comparan como completas (`E06-REQ-25`, `E06-REQ-34`, `E06-REQ-41`, `E06-REQ-44`..`E06-REQ-46`, `E06-REQ-51`, `E06-REQ-52`).
- **Trazabilidad de roles y auditoría:** la vista y la API aceptan `dueño` y `supervisor` en solo lectura; solo el dueño escribe decisiones; `vendedor` y `administrador` quedan fuera (`E06-REQ-02`..`E06-REQ-06`). El sistema audita decisiones y exportaciones con autor, fecha, hora y alcance (`E06-REQ-12`, `E06-REQ-62`).
- **Datos que heredan otras épicas:** `E04` conserva la propiedad de tramos, atribución, comparaciones versionadas y referencia por unidad; `E05` del veredicto y la ventana de reconciliación; `E08` del resumen materializado por viaje y su API por rango. `E06` solo agrega periodos mensuales cerrados, el informe y el registro de decisiones.

## Seams

| Lado externo / épica | Qué cruza | Quién manda | Qué pasa si no está disponible |
|---|---|---|---|
| `E08` — planeado contra real | `analysis_trip_summaries` y `GET /api/v1/analysis/summaries` por rango (`from`/`to` obligatorios, `unitId`, `verdict`, `summaryStatus`, cursor): tiempos, arribos por parada/pedido, desvío, atribución de combustible, veredicto, motivos, estado de resumen y congelamiento por componentes | `E08` produce y congela el resumen por Viaje; `E06` lo lee y agrega periodos sin recalcular plan-vs-real (`E08-REQ-52`, `E08-REQ-53`, `E08-REQ-69`) | Sin resumen listo o congelado el Viaje se lista como no comparable («resumen pendiente» o «en cálculo») y no bloquea el cierre del periodo; sin ruta o puntos suficientes la métrica afectada se marca incompleta |
| `E04` — combustible | `fuel_segments`, `fuel_segment_trips` (`attribution_kind='reparto_del_tramo'`), `fuel_segment_comparisons` versionadas con `reference_l100km`, `units.fuel_reference_l100km`, `GET /api/v1/fuel/units` y `GET /api/v1/fuel/overview` | `E04` guarda tramos, reparto, comparaciones y referencia; `E06` lee sin recalcular (`INV-7`, `AD-52`, `AD-55`) | Sin referencia la Unidad se marca «sin referencia» y su comparación queda incompleta; tramo abierto o incompleto queda fuera del consumo comparable y se lista aparte; sin atribución guardada no hay consumo mensual comparable |
| `E05` — seguimiento en vivo | `trip_verdicts` (veredicto, motivo, autor y hora de exclusión, `frozen_at`), cierre del Viaje y `company_settings.verdict_reconciliation_hours` (72 h por defecto) | `E05` produce el veredicto guardado y la ventana de reconciliación; `E06` lo lee sin recalcular ni modificar (`AD-6`) | Sin veredicto el Viaje queda pendiente y no comparable; con veredicto incompleto o excluido se separa con su motivo; la ventana vencida permite cerrar el periodo |
| `E02` — despacho | `trips` (`operational_date`, `unit_id`, `status`, `started_at`, `closed_at`), cancelación y `trip_planned_routes` | `E02` entrega fecha operativa, estado y cancelación; `E06` los lee sin modificarlos | Cancelado no muestra métricas; Viaje abierto fuera del periodo no se incluye; sin `operational_date` válido el Viaje no se asigna a un mes |
| `E07` — dispositivos | Vínculo vigente de localizador a Unidad (`device_links` / `devices.unit_id`) para identificar unidades con rastreador | `E07` es dueño del vínculo; `E06` lo usa como denominador informativo de `KR-2.1` (`E06-OQ-09`) | Sin la definición acordada de «unidad con rastreador», el informe lista todas las unidades con datos y `KR-2.1` no se califica |
| `E01` — sesión y roles (`AD-14`) | Cookie de sesión y roles web `dueño`, `supervisor`, `vendedor`, `administrador` | `E01` autentica y autoriza; `E06` acepta `dueño` y `supervisor` en solo lectura y solo `dueño` escribe decisiones | Sin sesión válida no hay acceso; otro rol recibe rechazo (`E06-REQ-06`); el supervisor que escribe recibe rechazo (`E06-REQ-05`) |
| `E03` — entrega firmada | Evidencia opcional de entrega por Pedido ya incorporada por `E08` en su resumen (`deliveryEvent`) | `E03` es dueña del evento; `E06` no la exige ni la recalcula | Sin evento `E03`, el arribo de `E05` en el resumen de `E08` basta y la métrica no se marca incompleta por esa ausencia |
| `E09` — catálogos operativos | Unidades (`id`, `code`, `plate`, `is_active`) expuestas por `GET /api/v1/fuel/units` | `E09` administra el catálogo; `E06` lo consume vía `E04` (`AD-55`) | Sin catálogo no hay selector de Unidad; las unidades activas e inactivas con historia se muestran cuando `E04` las expone |
| OSRM (red interna) | Ninguna llamada directa | `E02`/`E04` ya calcularon ruta y huecos; `E06` no llama a OSRM (`INV-11`) | No aplica: `E06` lee datos guardados por `E02`, `E04`, `E05` y `E08` |

## Product specifics

No aplica: la épica es una vista web interna de consulta, auditoría y registro de decisiones de gerencia; no usa modelos generativos, no es producto de consumo ni hardware embebido.

## Changes to the parent

Deltas acordados el 2026-12-27 que el PRD de la iniciativa y la espina deben reflejar; no se editaron aquí para no mezclar el PRD padre con el refinamiento de una épica (Sofía y el arquitecto los sincronizan):

- **Entrada `E06` del mapa de épicas:** «Lo usa el dueño» se amplía a «el dueño consulta y registra decisiones; el supervisor consulta en solo lectura». «Guardado para esta épica» suma: periodo mensual calendario en `America/Mexico_City` por `operational_date` con cierre automático al congelar o vencer la reconciliación de 72 h; métricas de consumo `L/100 km`, desvío geométrico sostenido y diferencia esperada de tiempo por viaje y arribo; comparación contra referencia conservada, mes anterior y mismo mes del año anterior; separación de no comparables con cobertura de muestra; muestra mínima configurable (3 viajes comparables o 100 km por defecto); registro de decisiones de gerencia con métrica nombrada, valor antes/después automático, inmutabilidad y auditoría; exportación CSV e impresión; y aceptación de `KR-2.1`/`KR-2.2` por informe mensual y registro trimestral.
- **UJ-2 de la iniciativa:** el paso 4 (comparación con el periodo anterior) se detalla con el informe mensual generado sin trabajo manual, la vista por unidad y flota, la cobertura de muestra y el registro de decisiones de gerencia.
- **OKRs y contramétricas:** sin cambio de bandas en `KR-2.1` y `KR-2.2`; se aclara cómo se califican (informe mensual automático con fecha/hora y registro trimestral de decisiones; contramétrica «Viajes marcados sin telemetría» visible como cobertura de muestra en el informe). `KR-1.1` conserva su medición semanal y `E06` solo la soporta.
- **Invariantes y sustantivos:** sin cambios en `INV-7`, `INV-9`, `INV-15`; no se agregan sustantivos operativos nuevos. El periodo mensual cerrado, el informe mensual y la decisión de gerencia son registros de `análisis` (E06), no hechos operativos de despacho, combustible o telemetría.
- **Espina / Contract Index y `AD-14`:** anotar que `E06` es dueña de los periodos mensuales cerrados, el informe mensual y las decisiones de gerencia en el módulo `análisis`, y que lee sin recalcular `analysis_trip_summaries` de `E08`, `fuel_segment_comparisons`/atribución de `E04` y `trip_verdicts` de `E05`. `AD-14` se amplía: el `dueño` escribe decisiones de gerencia en `/analisis`; el `supervisor` permanece en solo lectura; `vendedor` y `administrador` no acceden. `AD-6`, `AD-10`, `AD-52`, `AD-55` y `AD-67` no cambian.
- **Dependencias y orden:** `E06` depende de `E04`, `E05` y `E08` (las tres en `done`) y no bloquea a otras épicas. `E07` aporta el vínculo vigente del localizador para la definición de «unidad con rastreador» (`E06-OQ-09`).
- **UX y ruta web:** la vista `/analisis` ya existe para `E08`; Sally debe producir el `EXPERIENCE.md` de la sección Comparación histórica —informe mensual, vista de flota/unidad, lista de no comparables, registro de decisiones y estados de muestra insuficiente— antes de construir la web de `E06`.

## Chunky story slice map

| Historia | Resultado verificable de punta a punta | Recorridos |
|---|---|---|
| **E06-S1 — Informe mensual de consumo contra referencia y entre periodos** | El periodo mensual calendario en `America/Mexico_City` se asigna por `operational_date`, permanece «en conciliación» mientras no cierra y se cierra automáticamente con informe generado sin trabajo manual al congelar o vencer la reconciliación; los viajes fuera de periodo y los pendientes se separan con motivo; el dueño y el supervisor consultan en solo lectura (vendedor y administrador rechazados) el consumo `L/100 km` del periodo agregado desde `E04` sin recalcular, mostrado en km/L con una sola conversión, la desviación contra la referencia conservada, la comparación contra el mes anterior y el mismo mes del año anterior, el historial en retención, el promedio de flota como contexto y la atribución por viaje como «reparto del tramo» (`INV-7`); exportan CSV e imprimen con auditoría; el informe lleva fecha y hora de generación y cubre las unidades con rastreador (`KR-2.1`). | `E06-UJ-1` (1–5) |
| **E06-S2 — Desvío y tiempos de entrega en la comparación mensual** | La vista de la Unidad del mes y la vista de flota muestran el desvío geométrico sostenido —salidas, distancia y tiempo fuera— y la diferencia esperada de tiempo del Viaje y del arribo por parada o pedido, leídos del resumen materializado de `E08` sin recalcular telemetría, ruta, Veredicto ni atribución (`AD-6`), con la etiqueta «diferencia esperada» separada del desvío y el viaje de origen enlazado a la ficha de `E08`; las métricas incompletas se marcan y no se comparan (`INV-9`). | `E06-UJ-2` (1–4), `E06-UJ-1` (2–3) |
| **E06-S3 — Viajes no comparables, muestra mínima y cobertura del periodo** | El informe muestra la cobertura de muestra (comparables sobre total y conteo por motivo) y separa con etiqueta y motivo a cancelados sin métricas, excluidos con motivo/autor/hora, incompletos, sin ruta o puntos insuficientes, sin veredicto o con resumen pendiente y viajes fuera de periodo; ningún no comparable suma en totales, promedios ni comparaciones (`INV-9`, `AD-6`); los viajes de solo carga comparables suman consumo, desvío y tiempo; la muestra mínima configurable (3 viajes comparables o 100 km por defecto) marca «muestra insuficiente» o «sin datos suficientes» con datos crudos y viajes, sin desviación ni promedio comparable. | `E06-UJ-3` (1–4), `E06-UJ-1` (4) |
| **E06-S4 — Decisiones de gerencia y medición trimestral (KR-2.2)** | Solo el dueño registra decisiones con título/descripción, una métrica nombrada de la matriz, alcance (Unidad o flota) y periodo de efecto; el valor «antes» se toma del periodo previo cerrado y el «después» se completa al cerrar el periodo de efecto desde el informe cerrado; el efecto se muestra antes/después o como «no medible» con motivo y se evalúa el periodo siguiente para saber si se sostiene dos periodos; borrador editable, publicación inmutable, corrección solo por decisión nueva que cita la anterior, autor/fecha/hora y auditoría; supervisión en solo lectura, lista con filtros, estados y vista trimestral que permite calificar `KR-2.2`; registrar una decisión no modifica datos operativos. | `E06-UJ-4` (1–5) |

Las preguntas `E06-OQ-01`..`E06-OQ-08` quedaron cerradas el 2026-12-27; sus respuestas ya están incorporadas en los requisitos y en las historias. `E06-OQ-09` y `E06-OQ-10` siguen abiertas y no bloquean la construcción de las historias, pero sí la calificación de `KR-2.1` y la fórmula exacta de agregación.

### 100% REQ Coverage Matrix

| Requisito / Invariante | Historia dueña |
|---|---|
| `E06-REQ-01` — Vista en Análisis | `E06-S1` |
| `E06-REQ-02` — Lectura del dueño | `E06-S1` |
| `E06-REQ-03` — Lectura del supervisor | `E06-S1` |
| `E06-REQ-04` — Registro solo por el dueño | `E06-S4` |
| `E06-REQ-05` — Rechazo de escritura al supervisor | `E06-S4` |
| `E06-REQ-06` — Rechazo a vendedor y administrador | `E06-S1` |
| `E06-REQ-07` — Aislamiento por empresa | `E06-S1`, `E06-S2`, `E06-S3`, `E06-S4` |
| `E06-REQ-08` — Solo lectura sobre datos operativos | `E06-S1`, `E06-S2` |
| `E06-REQ-09` — Selector de unidad con activas e inactivas | `E06-S1` |
| `E06-REQ-10` — Exportación CSV del informe mensual | `E06-S1` |
| `E06-REQ-11` — Vista imprimible del informe mensual | `E06-S1` |
| `E06-REQ-12` — Auditoría de decisiones y exportaciones | `E06-S1`, `E06-S4` |
| `E06-REQ-13` — Mes calendario en America/Mexico_City | `E06-S1` |
| `E06-REQ-14` — Pertenencia por `operational_date` | `E06-S1` |
| `E06-REQ-15` — Periodo abierto «en conciliación» | `E06-S1` |
| `E06-REQ-16` — Cierre automático del periodo | `E06-S1` |
| `E06-REQ-17` — Viajes fuera de periodo | `E06-S1`, `E06-S3` |
| `E06-REQ-18` — Cierre firme del informe | `E06-S1` |
| `E06-REQ-19` — Pendientes no bloquean el cierre | `E06-S1`, `E06-S3` |
| `E06-REQ-20` — Mes inválido rechazado | `E06-S1` |
| `E06-REQ-21` — Mes sin viajes | `E06-S1` |
| `E06-REQ-22` — Métricas del informe | `E06-S1`, `E06-S2` |
| `E06-REQ-23` — Consumo mensual por unidad | `E06-S1` |
| `E06-REQ-24` — Atribución por viaje como reparto del tramo | `E06-S1`, `E06-S2` |
| `E06-REQ-25` — Tramos incompletos fuera del consumo comparable | `E06-S1`, `E06-S3` |
| `E06-REQ-26` — Desvío mensual sin recalcular | `E06-S2` |
| `E06-REQ-27` — Tiempo mensual sin recalcular | `E06-S2` |
| `E06-REQ-28` — Arribo por parada o pedido del mes | `E06-S2` |
| `E06-REQ-29` — Lectura sin recálculo de fuentes | `E06-S1`, `E06-S2` |
| `E06-REQ-30` — Presentación en km/L con una sola conversión | `E06-S1`, `E06-S2` |
| `E06-REQ-31` — Promedio de flota solo como contexto | `E06-S1`, `E06-S2` |
| `E06-REQ-32` — Comparación contra referencia | `E06-S1` |
| `E06-REQ-33` — Referencia conservada por comparación | `E06-S1` |
| `E06-REQ-34` — Sin referencia | `E06-S1` |
| `E06-REQ-35` — Comparación contra mes anterior | `E06-S1` |
| `E06-REQ-36` — Comparación contra mismo mes del año anterior | `E06-S1` |
| `E06-REQ-37` — Periodo anterior no comparable etiquetado | `E06-S1`, `E06-S3` |
| `E06-REQ-38` — Historial de la unidad en retención | `E06-S1` |
| `E06-REQ-39` — Vista de flota del periodo | `E06-S1`, `E06-S2` |
| `E06-REQ-40` — Vista por unidad del periodo | `E06-S1`, `E06-S2` |
| `E06-REQ-41` — Separación de no comparables | `E06-S3` |
| `E06-REQ-42` — Viaje cancelado sin métricas | `E06-S3` |
| `E06-REQ-43` — Viaje excluido con motivo, autor y hora | `E06-S3` |
| `E06-REQ-44` — Viaje incompleto con motivo | `E06-S3` |
| `E06-REQ-45` — Sin ruta o evidencia insuficiente | `E06-S3` |
| `E06-REQ-46` — Sin veredicto o resumen pendiente | `E06-S3` |
| `E06-REQ-47` — Viaje solo de carga comparable | `E06-S3` |
| `E06-REQ-48` — Cobertura de la muestra en el informe | `E06-S3` |
| `E06-REQ-49` — Veredicto leído sin recalcular | `E06-S1`, `E06-S3` |
| `E06-REQ-50` — Umbral configurable por empresa | `E06-S3` |
| `E06-REQ-51` — Muestra insuficiente no compara | `E06-S3` |
| `E06-REQ-52` — Unidad sin viajes comparables | `E06-S3` |
| `E06-REQ-53` — Registro de decisiones de gerencia | `E06-S4` |
| `E06-REQ-54` — Campos obligatorios de la decisión | `E06-S4` |
| `E06-REQ-55` — Métrica nombrada de la matriz y alcance | `E06-S4` |
| `E06-REQ-56` — Valor antes del periodo previo cerrado | `E06-S4` |
| `E06-REQ-57` — Valor después automático del periodo de efecto | `E06-S4` |
| `E06-REQ-58` — Efecto medido antes/después | `E06-S4` |
| `E06-REQ-59` — Seguimiento del periodo siguiente | `E06-S4` |
| `E06-REQ-60` — Borrador y publicación inmutable | `E06-S4` |
| `E06-REQ-61` — Corrección por decisión nueva | `E06-S4` |
| `E06-REQ-62` — Autor, fecha y hora visibles | `E06-S4` |
| `E06-REQ-63` — Estados de la decisión | `E06-S4` |
| `E06-REQ-64` — Lista y filtros de decisiones | `E06-S4` |
| `E06-REQ-65` — Validación de decisión incompleta | `E06-S4` |
| `E06-REQ-66` — Decisión no modifica datos operativos | `E06-S4` |
| `E06-REQ-67` — Vista trimestral de decisiones | `E06-S4` |
| `E06-REQ-68 (OKR-2)` — Generación mensual automática | `E06-S1` |
| `E06-REQ-69 (OKR-2)` — Unidades con rastreador y atribución por viaje | `E06-S1` |
| `E06-REQ-70 (OKR-2)` — Medición trimestral de decisiones | `E06-S4` |
| `E06-REQ-71 (OKR-1)` — Respuesta sin trabajo manual | `E06-S1`, `E06-S2` |
| `INV-7` — Consumo como reparto | `E06-S1`, `E06-S2` |
| `INV-9` — Métrica incompleta marcada | `E06-S1`, `E06-S2`, `E06-S3` |
| `INV-15` — Aislamiento por empresa | `E06-S1`, `E06-S2`, `E06-S3`, `E06-S4` |

Cobertura: 71/71 requisitos, 4/4 mediciones OKR (`E06-REQ-68`..`E06-REQ-71`) y 3/3 invariantes vinculantes con historia dueña.

## Open questions

Las ocho preguntas de producto y las dos definiciones abiertas quedaron cerradas con el dueño el 2026-12-27: E06-OQ-09 se resuelve con la definición de vínculo vigente en el mes con localizador activo al cierre (`A-E06-1`) y E06-OQ-10 con las fórmulas aprobadas de `A-E06-2`; las preguntas UX-OQ-01..08 también quedaron confirmadas. Quedan solo compuertas de implementación.

| ID | Decisión cerrada (dueño, 2026-12-27) |
|---|---|
| `E06-OQ-01` | **Métricas:** consumo `L/100 km` por unidad (reparto del tramo), desvío geométrico sostenido y diferencia esperada de tiempo por viaje y arribo por parada o pedido; cada métrica con su marca de completitud. |
| `E06-OQ-02` | **Periodo mensual:** mes calendario en `America/Mexico_City` por `operational_date`; cierre automático al terminar el mes y congelarse los viajes o vencer la ventana de reconciliación (72 h por defecto); viajes de otro mes fuera y contados aparte. |
| `E06-OQ-03` | **Referencia y periodos:** contra la referencia conservada de la unidad (`OQ-11`), mes anterior y mismo mes del año anterior en retención; promedio de flota solo contexto; sin referencia = «sin referencia» e incomparable. |
| `E06-OQ-04` | **No comparables:** fuera de totales, promedios y comparaciones; listados aparte con etiqueta y motivo (cancelado sin métricas; excluido con motivo/autor/hora; incompleto, sin veredicto, sin ruta o resumen pendiente separados); cobertura de muestra visible. |
| `E06-OQ-05` | **Muestra mínima:** umbral configurable por empresa, por defecto 3 viajes comparables o 100 km del periodo; debajo «muestra insuficiente» con datos crudos y viajes, sin desviación ni promedio comparable. |
| `E06-OQ-06` | **Decisiones de gerencia:** solo el dueño registra; título/descripción, métrica nombrada, alcance, periodo de efecto, valor antes del periodo previo cerrado, valor después automático del informe del periodo de efecto, autor y fecha/hora; publicada inmutable con auditoría. |
| `E06-OQ-07` | **Roles, superficies, exportación y auditoría:** `/analisis` sección Comparación histórica; dueño consulta y registra decisiones; supervisor solo lectura; vendedor y administrador sin acceso; informe exportable a CSV e imprimible; auditoría de decisiones y exportaciones. |
| `E06-OQ-08` | **Aceptación `KR-2.1` y `KR-2.2`:** bandas del PRD; `KR-2.1` por informe mensual automático sin intervención manual con fecha/hora (Passable 1 unidad/1 mes; Good todas con rastreador; Excellent todas todos los meses con atribución por viaje); `KR-2.2` por registro trimestral (Passable ≥1 documentada; Good ≥3 con efecto medido; Excellent sostenido dos periodos). |

| ID | Decisión cerrada por el dueño (2026-12-27) |
|---|---|
| `E06-OQ-09` | `A-E06-1`: una unidad cuenta con rastreador en el mes si tiene al menos un `device_links` vigente que se solapa con el mes y cuyo `device_id` pertenece a un `devices` activo al cierre; incluye unidades hoy inactivas con historia en el periodo. El informe expone `has_tracker` y `unitCoverage`, y KR-2.1 queda habilitado para calificación. |
| `E06-OQ-10` | `A-E06-2` aprobado: fórmulas de agregación mensual (consumo Σ litros atribuidos / Σ km × 100 de piezas de tramos cerrados completos de viajes comparables; desvío sumas/promedios de salidas, distancia y tiempo fuera; tiempo suma de segundos redondeada a minutos firmados como diferencia esperada; arribo promedio firmado por parada medida con `measuredOrders` de contexto; muestra OR 3 viajes o 100 km; referencia conservada; delta negativo = mejora; sin ceros inventados); el informe conserva `calculator_version`. |
| `UX-OQ-01`..`UX-OQ-08` | Confirmadas por el dueño el 2026-12-27 con las opciones recomendadas de Sally: tres rutas hijas, trimestre por periodo de efecto, cuatro métricas incluyendo arribo, sin borrado de borradores, presentación mixta con base, impresión auditada como `impresion`, cobertura con datos y aviso mientras E06-OQ-09, y nota de método desde backend mientras E06-OQ-10. |

**Compuertas y dependencias al 2026-12-27:**

- **Diseño UX de la sección Comparación histórica** - entregado por Sally el 2026-12-27 en `ux-epic-comparacion-historica/` (UX y mockups); `UX-OQ-01`..`UX-OQ-08` confirmadas por el dueño.
- **Contrato y esquema de `E06` en el módulo `análisis`** - entregado por Winston el 2026-12-27 en `arch-epic-comparacion-historica/` con contrato `v1.0.0`, AD-96..AD-105 y migración propuesta `202612270001_analysis_monthly_reports.sql` (no aplicada; la aplica el build de E06). `E06-OQ-09` y `E06-OQ-10` firmadas.
- **Sincronización del PRD padre y de la espina** - aplicada el 2026-12-27 (entrada E06, UJ-2 paso 4, AD-14, Contract Index y mapa de capacidades).
- **Trabajo del worker para el cierre mensual** - definido en contrato/arquitectura (`analysis-monthly`, locks 20261228/20261229, cola y backoff); se implementa en las historias `E06-S1`/`E06-S4` con sus pruebas.
- **Supuestos de diseño `A-E06-3`..`A-E06-6`** - confirmados por el dueño el 2026-12-27 y registrados como decisiones: métrica canónica por decisión, detección de viajes fuera de periodo con `closed_at`/`cancelled_at`, `sin_congelar` no bloquea cierre y todas las unidades del catálogo al cierre incluidas como `sin_datos_suficientes` si no tienen datos.
