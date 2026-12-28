---
id: 3
type: story
title: "Viajes no comparables, muestra mínima y cobertura del periodo"
parent: epic-comparacion-historica
covers: [E06-REQ-07, E06-REQ-17, E06-REQ-19, E06-REQ-25, E06-REQ-37, E06-REQ-41, E06-REQ-42, E06-REQ-43, E06-REQ-44, E06-REQ-45, E06-REQ-46, E06-REQ-47, E06-REQ-48, E06-REQ-49, E06-REQ-50, E06-REQ-51, E06-REQ-52]
okrs: []
invariants: [INV-9, INV-15]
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
after: [1, 2]
refined: true
hitl: false
risk: medium
---

# Viajes no comparables, muestra mínima y cobertura del periodo

## Description

El informe muestra la cobertura de muestra, la lista aparte de viajes no comparables con su motivo y la muestra mínima configurable, sin incluir no comparables en totales, promedios ni comparaciones.

## Requirements


- **E06-REQ-07 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de la empresa desplegada ([INV-15](../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E06-REQ-17 — Viajes fuera de periodo:** IF un Viaje tiene `operational_date` fuera del mes consultado, THEN el sistema shall excluirlo de totales y contarlo aparte como «fuera de periodo».
- **E06-REQ-19 — Pendientes no bloquean el cierre:** IF un Viaje sigue pendiente o sin congelar al vencer la ventana, THEN el sistema shall listarlo como no comparable y emitir el informe.
- **E06-REQ-25 — Tramos incompletos fuera del consumo comparable:** IF un Tramo está abierto o incompleto, THEN el sistema shall excluirlo del consumo comparable y listarlo aparte con su motivo.
- **E06-REQ-37 — Periodo anterior no comparable etiquetado:** IF el periodo anterior es no comparable, THEN el sistema shall etiquetar la comparación con su motivo y no mostrarla como comparable.
- **E06-REQ-41 — Separación de no comparables:** El sistema shall excluir todo Viaje no comparable de totales, promedios y comparaciones y listarlo aparte con etiqueta y motivo ([INV-9](../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E06-REQ-42 — Viaje cancelado sin métricas:** IF un Viaje está cancelado, THEN el sistema shall listarlo aparte con su motivo y hora de cancelación, sin métricas de comparación.
- **E06-REQ-43 — Viaje excluido con motivo, autor y hora:** IF un Viaje tiene Veredicto excluido, THEN el sistema shall listarlo aparte con motivo, autor y hora y marcar sus datos «no comparable».
- **E06-REQ-44 — Viaje incompleto con motivo:** IF un Viaje tiene Veredicto incompleto, THEN el sistema shall listarlo aparte como no comparable con su motivo.
- **E06-REQ-45 — Sin ruta o evidencia insuficiente:** IF un Viaje carece de ruta vigente o puntos suficientes, THEN el sistema shall marcar la métrica afectada incompleta y separarlo como no comparable.
- **E06-REQ-46 — Sin veredicto o resumen pendiente:** IF un Viaje no tiene Veredicto o resumen listo, THEN el sistema shall mostrarlo «pendiente» y no comparable.
- **E06-REQ-47 — Viaje solo de carga comparable:** WHERE un Viaje de solo carga es comparable, el sistema shall incluirlo en consumo, desvío y tiempo del Viaje sin fila de pedido.
- **E06-REQ-48 — Cobertura de la muestra en el informe:** El sistema shall mostrar en el informe la cobertura de viajes comparables sobre el total y el conteo por motivo.
- **E06-REQ-49 — Veredicto leído sin recalcular:** El sistema shall leer el Veredicto de continuidad guardado por `E05` sin recalcularlo ni modificarlo (`AD-6`).
- **E06-REQ-50 — Umbral configurable por empresa:** El sistema shall exigir por defecto al menos 3 Viajes comparables o 100 km del periodo como umbral configurable por empresa.
- **E06-REQ-51 — Muestra insuficiente no compara:** IF la Unidad no alcanza la muestra mínima, THEN el sistema shall mostrar «muestra insuficiente» con datos crudos y Viajes, sin desviación contra referencia.
- **E06-REQ-52 — Unidad sin viajes comparables:** IF la Unidad no tiene Viajes comparables en el periodo, THEN el sistema shall mostrarla «sin datos suficientes» fuera de totales y promedios comparables.

## Invariants & Boundaries

- Binding invariants: `INV-9`, `INV-15`.
- Must not change: veredicto de E05 ni sus datos de exclusión/cancelación; no se recalcula ni modifica un viaje; no comparables nunca entran a totales, promedios ni comparaciones; tramos incompletos se listan aparte.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E06-REQ-07, 17, 19, 25, 37, 41..49 | Viajes cancelados, excluidos, incompletos, sin ruta, sin veredicto, resumen pendiente, fuera de periodo y tramos incompletos | Lista aparte con etiqueta/motivo; cancelado sin métricas; excluido con motivo/autor/hora; pendientes no comparables; cobertura total y por motivo; veredicto leído sin recalcular | Unitario + Integración (PostgreSQL) + Test API |
| E06-REQ-50..52 | Umbral configurable por empresa (3 viajes o 100 km por defecto), unidad sin muestra o sin viajes comparables | `muestra_insuficiente` o `sin_datos_suficientes` con datos crudos y viajes, sin desviación contra referencia ni promedio comparable; fuera de totales | Unitario @geokontrol/analysis + Integración (PostgreSQL) + Test web |

Verify: El informe separa cancelados, excluidos, incompletos, sin ruta, sin veredicto, resumen pendiente y fuera de periodo con sus motivos; muestra insuficiente/sin datos no comparan; ningún no comparable suma en totales.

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
- Decision: 2026-12-28 - construido en `built` sobre `46dffc3`. Verificación local 02:34-02:47: `pnpm -r typecheck` y `pnpm build` OK; suites unitarias `core` 68/68, `telemetry` 205/205, `analysis` 49/49, `fuel` 18/18, `worker` 122/122, `mobile` 67/67 y `web` 361/361; suite completa de API 57/57 archivos y 579/579 pruebas contra PostgreSQL 18 desechable NUEVO en 55432 con ciclo completo de las 41 migraciones. Se cerraron clasificación/motivos, cancelado sin métricas, cobertura y fuera de periodo en flota/unidad/imprimible, anexo imprimible paginado completo, umbrales configurables, estados crudos, solo carga y pruebas de roles/solo lectura de fuentes; sin migración nueva ni cambios a fuentes operativas.
- Decision: 2026-12-28 - cerrado en `done` sobre `b4cf642`. Verificación de esta corrida (12:56-13:06 locales): `pnpm -r typecheck` limpio, `pnpm build` OK, suites unitarias verdes (`core` 68/68, `telemetry` 205/205, `analysis` 49/49, `fuel` 18/18, `worker` 122/122, `mobile` 67/67, `web` 366/366) y suite completa de API 57/57 archivos y 579/579 pruebas contra PostgreSQL 18 desechable NUEVO en el puerto 55432 con ciclo completo de las 41 migraciones. Se revisaron clasificación/motivos de no comparables, cobertura y fuera de periodo, muestra mínima configurable, umbral km NULL→100.0, estados de UI/imprimible, anexo paginado y parches de revisión en `b4cf642`; sin migración nueva ni toques a fuentes operativas de otras épicas.
