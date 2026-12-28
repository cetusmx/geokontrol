---
id: 2
type: story
title: "Desvío y tiempos de entrega en la comparación mensual"
parent: epic-comparacion-historica
covers: [E06-REQ-07, E06-REQ-08, E06-REQ-22, E06-REQ-24, E06-REQ-26, E06-REQ-27, E06-REQ-28, E06-REQ-29, E06-REQ-30, E06-REQ-31, E06-REQ-39, E06-REQ-40, E06-REQ-71]
okrs: [OKR-1]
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
after: [1]
refined: true
hitl: false
risk: medium
---

# Desvío y tiempos de entrega en la comparación mensual

## Description

La vista de unidad y flota del mes muestra desvío geométrico sostenido y diferencia esperada de tiempo por viaje y arribo por parada o pedido, leídos del resumen materializado de E08 sin recalcular, con enlace al viaje de origen.

## Requirements


- **E06-REQ-07 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de la empresa desplegada ([INV-15](../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E06-REQ-08 — Solo lectura sobre datos operativos:** El sistema shall no ofrecer acciones sobre Viaje, telemetría, ruta planeada, Veredicto, combustible ni referencia de unidad desde la vista.
- **E06-REQ-22 — Métricas del informe:** El sistema shall incluir consumo `L/100 km`, desvío geométrico sostenido y tiempo del Viaje y del arribo en el informe mensual.
- **E06-REQ-24 — Atribución por viaje como reparto del tramo:** El sistema shall mostrar la atribución de combustible por Viaje como «reparto del tramo», nunca como medición directa ([INV-7](../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E06-REQ-26 — Desvío mensual sin recalcular:** El sistema shall agregar el desvío geométrico sostenido del periodo desde el resumen materializado de `E08` sin recalcularlo.
- **E06-REQ-27 — Tiempo mensual sin recalcular:** El sistema shall agregar la diferencia esperada de tiempo del Viaje como «diferencia esperada», nunca «desvío», desde `E08`.
- **E06-REQ-28 — Arribo por parada o pedido del mes:** El sistema shall agregar la diferencia firmada de arribo de las paradas y Pedidos del periodo desde el resumen de `E08`.
- **E06-REQ-29 — Lectura sin recálculo de fuentes:** El sistema shall leer resúmenes materializados y comparaciones guardadas sin recalcular telemetría, ruta, Veredicto, Tramos ni atribución (`AD-6`).
- **E06-REQ-30 — Presentación en km/L con una sola conversión:** El sistema shall guardar la referencia en `L/100 km` y mostrar el consumo en km/L con una sola conversión.
- **E06-REQ-31 — Promedio de flota solo como contexto:** El sistema shall mostrar el promedio de flota ponderado por km como contexto del periodo, nunca como la vara de la Unidad.
- **E06-REQ-39 — Vista de flota del periodo:** El sistema shall mostrar la tabla de unidades del periodo con sus métricas, cobertura y estado de comparabilidad.
- **E06-REQ-40 — Vista por unidad del periodo:** El sistema shall mostrar el detalle de una Unidad en el periodo con su referencia, comparaciones y Viajes de origen.
- **E06-REQ-71 (OKR-1) — Respuesta sin trabajo manual:** WHEN el dueño abre la comparación, el sistema shall mostrar el periodo y abrir el Viaje de origen sin recalcular ni pedir informes (`KR-1.1`).

## Invariants & Boundaries

- Binding invariants: `INV-7`, `INV-9`, `INV-15`.
- Must not change: resúmenes materializados de E08, regla de corredor/arribo de E05, veredicto persistido ni ruta planeada; sin recálculo de telemetría ni llamadas a OSRM; `diferencia esperada` nunca se rotula como desvío.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E06-REQ-07, 08, 22, 24, 29..31 | Lecturas de unidad/flota y bloques de desvío, tiempo y arribo | Valores salen de E08 sin recalcular; consumo en km/L; atribución `(reparto del tramo)`; promedio de flota solo contexto; solo lectura | Unitario @geokontrol/analysis + Integración (PostgreSQL) + Test API |
| E06-REQ-26..28, 39, 40 | Viajes comparables con corredor y tiempos completos; viaje de solo carga; paradas sin arribo/ETA | Desvío sostenido, tiempo firmado y arribo por parada/pedido; bloques incompletos marcados `INV-9`; solo carga sin fila de pedido; vista por unidad y flota | Unitario + Integración (PostgreSQL) + Test web |
| E06-REQ-71 | Enlace “Abrir viaje” desde comparación al viaje de origen | `/analisis/planeado-contra-real` abre ficha E08 de mes anterior con rango y trip, sin recalcular ni pedir informes | Test API + Test web + Verificación de enlace profundo |

Verify: Un mes con viajes comparables muestra desvío sostenido por separado de la diferencia esperada de tiempo y arribo, cada bloque con completitud; el enlace abre la ficha de E08 sin recalcular y los bloques incompletos no se comparan.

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
- Decision: 2026-12-28 - cerrado en `done` sobre `b861336`. Verificación de esta corrida (01:08-01:22 locales): `pnpm -r typecheck` limpio, `pnpm build` OK, suites unitarias verdes (`core` 68/68, `telemetry` 205/205, `analysis` 44/44, `fuel` 18/18, `worker` 122/122, `mobile` 67/67, `web` 356/356) y suite completa de API 55/55 archivos y 572/572 pruebas contra PostgreSQL 18 desechable NUEVO en el puerto 55432 con ciclo completo de las 41 migraciones. Se revisaron fórmulas A-E06-2 de desvío/tiempo/arribo, comparaciones con INV-9 y sin_referencia, viajes solo de carga, ceros válidos, lectura sin recálculo de E08, enlace a ficha E08, estados UI/imprimible y los parches de revisión en `b861336`; sin tocar migraciones aplicadas ni fuentes operativas de otras épicas.
