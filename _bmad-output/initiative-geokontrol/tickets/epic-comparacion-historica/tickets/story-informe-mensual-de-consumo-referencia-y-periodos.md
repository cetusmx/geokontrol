---
id: 1
type: story
title: "Informe mensual de consumo contra referencia y entre periodos"
parent: epic-comparacion-historica
covers: [E06-REQ-01, E06-REQ-02, E06-REQ-03, E06-REQ-06, E06-REQ-07, E06-REQ-08, E06-REQ-09, E06-REQ-10, E06-REQ-11, E06-REQ-12, E06-REQ-13, E06-REQ-14, E06-REQ-15, E06-REQ-16, E06-REQ-17, E06-REQ-18, E06-REQ-19, E06-REQ-20, E06-REQ-21, E06-REQ-22, E06-REQ-23, E06-REQ-24, E06-REQ-25, E06-REQ-29, E06-REQ-30, E06-REQ-31, E06-REQ-32, E06-REQ-33, E06-REQ-34, E06-REQ-35, E06-REQ-36, E06-REQ-37, E06-REQ-38, E06-REQ-39, E06-REQ-40, E06-REQ-49, E06-REQ-68, E06-REQ-69, E06-REQ-71]
okrs: [OKR-2, OKR-1]
invariants: [INV-7, INV-9, INV-15]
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
after: ["epic-combustible", "epic-seguimiento-en-vivo", "epic-planeado-contra-real"]
refined: true
hitl: false
risk: high
---

# Informe mensual de consumo contra referencia y entre periodos

## Description

Al cerrar cada mes calendario el sistema genera sin intervención manual el informe por unidad y flota con consumo, referencia conservada, comparación contra periodos anteriores y exportación/imprimisión auditadas. Dueño y supervisor lo consultan en solo lectura; vendedor y administrador quedan rechazados.

## Requirements


- **E06-REQ-01 — Vista en Análisis:** El sistema shall ofrecer la vista Comparación histórica dentro de la sección Análisis.
- **E06-REQ-02 — Lectura del dueño:** El sistema shall permitir al dueño consultar la comparación histórica y el informe mensual en solo lectura.
- **E06-REQ-03 — Lectura del supervisor:** El sistema shall permitir al supervisor consultar la misma vista de comparación histórica en solo lectura.
- **E06-REQ-06 — Rechazo a vendedor y administrador:** IF un Usuario con rol `vendedor` o `administrador` solicita la vista o su API, THEN el sistema shall rechazar la consulta.
- **E06-REQ-07 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de la empresa desplegada ([INV-15](../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E06-REQ-08 — Solo lectura sobre datos operativos:** El sistema shall no ofrecer acciones sobre Viaje, telemetría, ruta planeada, Veredicto, combustible ni referencia de unidad desde la vista.
- **E06-REQ-09 — Selector de unidad con activas e inactivas:** El sistema shall incluir unidades activas e inactivas en el selector y el historial de la comparación.
- **E06-REQ-10 — Exportación CSV del informe mensual:** El sistema shall permitir exportar a CSV el informe mensual cerrado con sus filtros efectivos.
- **E06-REQ-11 — Vista imprimible del informe mensual:** El sistema shall ofrecer una vista imprimible del informe mensual cerrado con las mismas cifras que la vista.
- **E06-REQ-12 — Auditoría de decisiones y exportaciones:** El sistema shall registrar autor, fecha, hora y alcance de cada decisión y de cada exportación del informe.
- **E06-REQ-13 — Mes calendario en America/Mexico_City:** El sistema shall definir cada periodo mensual como mes calendario en la zona `America/Mexico_City`.
- **E06-REQ-14 — Pertenencia por `operational_date`:** El sistema shall asignar cada Viaje al periodo por su `operational_date`, nunca por `closed_at`, `started_at` ni `created_at`.
- **E06-REQ-15 — Periodo abierto «en conciliación»:** WHILE el mes calendario no termina y sus Viajes no están listos y congelados, el sistema shall mostrar el periodo «en conciliación».
- **E06-REQ-16 — Cierre automático del periodo:** WHEN termina el mes y vence la ventana de reconciliación o los Viajes quedan congelados, el sistema shall cerrar el periodo sin intervención manual.
- **E06-REQ-17 — Viajes fuera de periodo:** IF un Viaje tiene `operational_date` fuera del mes consultado, THEN el sistema shall excluirlo de totales y contarlo aparte como «fuera de periodo».
- **E06-REQ-18 — Cierre firme del informe:** WHEN un periodo se cierra, el sistema shall conservar su informe y las referencias usadas sin recalcularlo después.
- **E06-REQ-19 — Pendientes no bloquean el cierre:** IF un Viaje sigue pendiente o sin congelar al vencer la ventana, THEN el sistema shall listarlo como no comparable y emitir el informe.
- **E06-REQ-20 — Mes inválido rechazado:** IF el mes es futuro, inválido o anterior a la retención, THEN el sistema shall rechazar la consulta con `400 VALIDATION_ERROR`.
- **E06-REQ-21 — Mes sin viajes:** WHEN el mes consultado no tiene Viajes, el sistema shall mostrar un estado vacío explícito con el mes solicitado.
- **E06-REQ-22 — Métricas del informe:** El sistema shall incluir consumo `L/100 km`, desvío geométrico sostenido y tiempo del Viaje y del arribo en el informe mensual.
- **E06-REQ-23 — Consumo mensual por unidad:** El sistema shall agregar el consumo del periodo como Σ litros atribuidos / Σ km × 100 de los Tramos cerrados, ponderado por km.
- **E06-REQ-24 — Atribución por viaje como reparto del tramo:** El sistema shall mostrar la atribución de combustible por Viaje como «reparto del tramo», nunca como medición directa ([INV-7](../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E06-REQ-25 — Tramos incompletos fuera del consumo comparable:** IF un Tramo está abierto o incompleto, THEN el sistema shall excluirlo del consumo comparable y listarlo aparte con su motivo.
- **E06-REQ-29 — Lectura sin recálculo de fuentes:** El sistema shall leer resúmenes materializados y comparaciones guardadas sin recalcular telemetría, ruta, Veredicto, Tramos ni atribución (`AD-6`).
- **E06-REQ-30 — Presentación en km/L con una sola conversión:** El sistema shall guardar la referencia en `L/100 km` y mostrar el consumo en km/L con una sola conversión.
- **E06-REQ-31 — Promedio de flota solo como contexto:** El sistema shall mostrar el promedio de flota ponderado por km como contexto del periodo, nunca como la vara de la Unidad.
- **E06-REQ-32 — Comparación contra referencia:** El sistema shall mostrar el consumo del periodo contra la referencia de la Unidad con desviación porcentual firmada.
- **E06-REQ-33 — Referencia conservada por comparación:** El sistema shall conservar la referencia usada por cada comparación y no reescribirla al cambiar la referencia vigente.
- **E06-REQ-34 — Sin referencia:** IF la Unidad no tiene referencia, THEN el sistema shall marcarla «sin referencia» con su comparación incompleta ([INV-9](../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E06-REQ-35 — Comparación contra mes anterior:** El sistema shall comparar cada métrica del periodo contra el mes calendario anterior cerrado y mostrar su diferencia.
- **E06-REQ-36 — Comparación contra mismo mes del año anterior:** WHERE exista el mismo mes del año anterior en la retención, el sistema shall compararlo; si falta, mostrará «sin comparación interanual».
- **E06-REQ-37 — Periodo anterior no comparable etiquetado:** IF el periodo anterior es no comparable, THEN el sistema shall etiquetar la comparación con su motivo y no mostrarla como comparable.
- **E06-REQ-38 — Historial de la unidad en retención:** El sistema shall mostrar el historial de la Unidad por meses cerrados dentro de la retención de al menos tres años.
- **E06-REQ-39 — Vista de flota del periodo:** El sistema shall mostrar la tabla de unidades del periodo con sus métricas, cobertura y estado de comparabilidad.
- **E06-REQ-40 — Vista por unidad del periodo:** El sistema shall mostrar el detalle de una Unidad en el periodo con su referencia, comparaciones y Viajes de origen.
- **E06-REQ-49 — Veredicto leído sin recalcular:** El sistema shall leer el Veredicto de continuidad guardado por `E05` sin recalcularlo ni modificarlo (`AD-6`).
- **E06-REQ-68 (OKR-2) — Generación mensual automática:** WHEN cierra el periodo mensual, el sistema shall generar sin trabajo manual el informe de todas las unidades con localizador vigente y fecha registrada (`KR-2.1`).
- **E06-REQ-69 (OKR-2) — Unidades con rastreador y atribución por viaje:** El sistema shall incluir en el informe mensual todas las unidades con rastreador y la atribución de combustible por Viaje (`KR-2.1`).
- **E06-REQ-71 (OKR-1) — Respuesta sin trabajo manual:** WHEN el dueño abre la comparación, el sistema shall mostrar el periodo y abrir el Viaje de origen sin recalcular ni pedir informes (`KR-1.1`).

## Invariants & Boundaries

- Binding invariants: `INV-7` (consumo como reparto), `INV-9` (métrica incompleta marcada), `INV-15` (aislamiento por empresa).
- Must not change: tablas/datos de E04/E05/E08; no se recalcula telemetría, ruta, veredicto, tramos ni atribución; no se llama a OSRM (INV-11); los umbrales de muestra y ventana de reconciliación se leen de configuración.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E06-REQ-01, 02, 03, 06, 09 | Usuarios dueño/supervisor, vendedor y administrador sobre `/analisis/comparacion-historica` | Dueño y supervisor leen informe y selector con unidades activas/inactivas; vendedor/administrador reciben 403 y redirección; aislamiento por empresa | Test API + Integración (PostgreSQL) + Test web |
| E06-REQ-13..21 | Mes calendario local con viajes por `operational_date`, en conciliación, cierre por congelamiento/ventana 72 h, pendientes, mes inválido y vacío | Estado y fechas correctos; cierre automático sin intervención; pendientes listados no comparables; mes inválido `400 VALIDATION_ERROR`; mes vacío explícito | Unitario + Integración (PostgreSQL) + Test web |
| E06-REQ-22..25, 29..38, 49, 68, 69 | Tramo/reparto de combustible, referencia, mes anterior/año anterior y cobertura de unidades con rastreador | Consumo ponderado en km/L, referencia conservada, desviación firmada, comparaciones con `sin comparación`/`no comparable`, promedio de flota solo contexto, atribución marcada `(reparto del tramo)`, fecha/hora de generación | Unitario @geokontrol/analysis + Integración (PostgreSQL) + Test API |
| E06-REQ-10, 11, 12 | Exportación CSV e impresión del informe cerrado | CSV con mismas cifras y filtros efectivos; impresión auditada como `format=impresion`; auditoría con autor/hora/alcance; fallo de auditoría no entrega archivo | Test API + Integración (PostgreSQL) + Test web |

Verify: Un mes cerrado en America/Mexico_City muestra informe generado con fecha/hora, consumo en km/L con una sola conversión, referencia conservada, mes anterior/mismo mes del año anterior, historial y CSV/impresión auditados; un mes en conciliación no emite informe definitivo.

## References

- parent - _bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/epic-comparacion-historica.md, sección Requirements
- prd-epic - _bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/prd-epic-comparacion-historica/prd-epic-comparacion-historica.md, Requirements y Chunky story slice map
- design - _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md y EXPERIENCE.md
- design - _bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/EXPERIENCE.md, secciones Screens and surfaces, Component patterns, State patterns y Story anchors
- design - _bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/mockups/comparacion-historica-1.html
- architecture - _bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/arch-epic-comparacion-historica.md (AD-96..AD-105)
- contract - _bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/contract.yaml

## Notes

- Decision: 2026-12-27 - Historia adoptada del Chunky story slice map del PRD v1.0.0; decisiones de producto y UX cerradas por el dueño (`E06-OQ-01`..`E06-OQ-10`, `UX-OQ-01`..`UX-OQ-08`) según épica/PRD/UX/contrato.
- Decision: 2026-12-27 - El dueño confirmó A-E06-3..A-E06-6 de arquitectura (métrica canónica por decisión, viajes fuera de periodo por `closed_at`/`cancelled_at`, `sin_congelar` no bloquea cierre y todas las unidades del catálogo al cierre con `sin_datos_suficientes` si no tienen datos).
- Decision: 2026-12-27 - cerrado en `done` sobre `742b243`. Verificación de esta corrida (15:12-15:21 locales): `pnpm -r typecheck` limpio, `pnpm build` OK, suites unitarias verdes (`core` 68/68, `telemetry` 205/205, `analysis` 34/34, `fuel` 18/18, `worker` 122/122, `mobile` 67/67, `web` 350/350) y suite completa de API 53/53 archivos y 566/566 pruebas contra PostgreSQL 18 desechable NUEVO en el puerto 55432 con ciclo completo de las 41 migraciones (incluidas las 8 pruebas E06-S1 y la migración reversible 202612270001). Se revisaron el cierre mensual automático/cola/backoff, lectura sin recálculo de E04/E05/E07/E08, redondeo decimal, INV-7/INV-9, CSV/impresión auditados, roles y estados de UI, y los parches de revisión en `742b243`; sin tocar migraciones aplicadas ni fuentes operativas de otras épicas.
