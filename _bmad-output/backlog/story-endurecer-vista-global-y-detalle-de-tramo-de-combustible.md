---
type: story
title: "Endurecer la vista global y el detalle de tramo de combustible"
refined: false
hitl: false
risk: medium
okrs: []
invariants: []
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md"
  - "apps/api/src/fuel/overview.ts"
  - "apps/api/src/fuel/segments.ts"
  - "apps/api/src/fuel/reconciliation.ts"
  - "apps/api/test/integration/e04-fuel-overview.test.ts"
  - "apps/api/test/integration/e04-fuel-segments.test.ts"
after: []
---

# Endurecer la vista global y el detalle de tramo de combustible

## Description

`GET /api/v1/fuel/overview` carga todos los tramos cerrados y comparaciones en memoria en tres consultas independientes, sin paginación ni rango máximo; el detalle de tramo también arma su lectura en consultas separadas y el recálculo consulta telemetría por pieza. Esta historia hace consistentes y acotadas esas lecturas.

## Requirements

- **REQ-01 — Instantánea consistente en vista global:** `GET /api/v1/fuel/overview` shall leer unidades, tramos y comparaciones de una misma instantánea o agregar en SQL.
- **REQ-02 — Consistencia del detalle de tramo:** `GET /api/v1/fuel/segments/:id` shall cargar cabecera, cargas, viajes y comparación desde una instantánea consistente.
- **REQ-03 — Telemetría agrupada:** El recálculo shall cargar la telemetría de la unidad en una consulta agrupada o ventana común.
- **REQ-04 — Histórico acotado:** La vista global shall operar con rango máximo, paginación o agregación acotada cuando crezca el histórico.
- **REQ-05 — Contrato y pruebas:** Los DTOs `FleetFuelSummary` y `FuelSegmentDetail` shall conservarse con totales coherentes y pruebas de rango grande.

## Invariants & Boundaries

- Binding invariants: `INV-9`, `INV-15`, `AD-53`.
- Must not change: la fórmula del promedio ponderado, el consumo acumulado solo de completos, la exclusión de incompletos ni la clasificación de tramos.
- Must not change: el contrato de `GET /api/v1/fuel/overview`, `GET /api/v1/fuel/segments/:id` ni los filtros por fecha local.
- Fuera de este ticket: los cambios de UI (etiquetas, deep link, selectores) van en el ticket de diferidos de UI; el endurecimiento de `fuel-reconcile` y caché va en los suyos.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-05 | Vista global con varias unidades, completos, incompletos y sin referencia; escritura concurrente durante la lectura | Totales, promedio y listas pertenecen a una misma instantánea consistente y cuadran | Integración (PostgreSQL) |
| REQ-02, REQ-05 | Detalle de tramo con concurrencia de escritura | Cabecera, cargas, viajes y comparación corresponden a una instantánea coherente | Integración (PostgreSQL) |
| REQ-03 | Recálculo de tramos de una unidad con varios viajes | Una consulta agrupada/ventana reemplaza las consultas por pieza sin cambiar distancias observadas ni cortes | Test unitario + Integración (PostgreSQL) |
| REQ-04, REQ-05 | Rango amplio o sin filtros sobre histórico maduro | El endpoint aplica el límite acordado y responde en tiempo acotado sin cargar todo en memoria; pruebas de rango grande y totales | Integración (PostgreSQL) + Test API |

Verify: la vista global y el detalle de tramo leen de una instantánea consistente, el histórico queda acotado según la decisión y el recálculo agrupa telemetría sin cambiar ningún total.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md`, acción 10 (H-15) y parte de H-18
- architecture — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md`, `AD-53` y promedio de flota
- contract — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml`, vista global y detalle de tramo

## Notes

- Open question: ¿cuánto histórico debe aceptar `GET /api/v1/fuel/overview` sin rango y cuál será el tope/rango máximo/paginación? Lo decide producto/arquitecto antes de construir; por eso `refined: false`.
- Coordinar con E06, que consumirá el histórico; el contrato no debe romperse.
