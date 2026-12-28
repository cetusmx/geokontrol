---
type: story
title: "Validar E06 con el primer mes real en producción y cerrar la medición de KR-2.1/KR-2.2/KR-1.1"
refined: true
hitl: true
risk: medium
okrs: [OKR-1, OKR-2]
invariants: [INV-7, INV-9, INV-15]
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/epic-comparacion-historica-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/epic-comparacion-historica.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/prd-epic-comparacion-historica/prd-epic-comparacion-historica.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/arch-epic-comparacion-historica.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/deferred-work.md"
after: []
---

# Validar E06 con el primer mes real en producción y cerrar la medición de KR-2.1/KR-2.2/KR-1.1

## Description

Cierra la brecha entre las suites sembradas/CI y la operación real de E06: cuando exista un mes calendario cerrado con viajes reales en producción, revisar el informe mensual generado, su cobertura y referencias, registrar la calificación de KR-2.1/KR-2.2 y la prueba cronometrada de cinco viajes de KR-1.1 (heredada de E08). Un responsable dueño/PO ejecuta la validación con datos reales; no cambia código salvo que se abra un ticket de defecto separado.

## Requirements

- **REQ-01 - Mes real cerrado:** WHEN exista un mes calendario cerrado con viajes reales, el sistema shall haber generado el informe mensual automático con fecha y hora.
- **REQ-02 - Revisión del informe real:** El responsable shall revisar consumo en km/L, referencia, comparaciones, cobertura, no comparables y promedio de flota como contexto.
- **REQ-03 - Trazabilidad INV-7/INV-9:** El responsable shall verificar `(reparto del tramo)` y que los bloques incompletos no presenten ceros inventados.
- **REQ-04 - Calificación KR-2.1/KR-2.2:** El responsable shall registrar la calificación de `KR-2.1` y `KR-2.2` según las bandas del PRD.
- **REQ-05 - Prueba cronometrada KR-1.1:** El responsable shall cronometrar la respuesta del dueño sobre cinco viajes reales y registrar el tiempo frente a las bandas.
- **REQ-06 - Evidencia:** La validación shall registrar fecha, responsable, periodo, cifras y hallazgos; un defecto se abre como ticket propio.

## Invariants & Boundaries

- Binding invariants: `INV-7` (consumo como reparto), `INV-9` (métrica incompleta marcada), `INV-15` (aislamiento por empresa).
- Must not change: datos operativos de viajes, telemetría, veredictos, combustible o referencias; no se recalcula E04/E05/E08; no se editan migraciones aplicadas.
- Fuera de este ticket: implementar features nuevas de E06 o corregir defectos sin ticket separado.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02 | Mes calendario real cerrado en producción con viajes reales | Informe generado con fecha/hora, consumo, referencia, comparaciones y cobertura revisados | Revisión en `/analisis/comparacion-historica/informe` |
| REQ-03, REQ-04 | Informe real con tramos/referencias y decisiones publicadas | `(reparto del tramo)` visible, sin ceros inventados; calificación KR-2.1/KR-2.2 registrada con bandas del PRD | Revisión de informe + registro de medición |
| REQ-05, REQ-06 | Cinco viajes reales cerrados al azar | Tiempo de respuesta del dueño registrado con fecha/responsable/resultado; hallazgos con ticket propio | Prueba cronometrada + acta de validación |

Verify: el primer mes real cerrado en producción muestra el informe automático revisado y las bandas de KR-2.1/KR-2.2/KR-1.1 quedan registradas con evidencia.

## References

- source - `_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/epic-comparacion-historica-retrospective.md`, acción 3 (H-03)
- contract - `_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/contract.yaml`, `Instrumentation` y `gates`
- prd - `_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/prd-epic-comparacion-historica/prd-epic-comparacion-historica.md`, `E06-REQ-68`..`E06-REQ-71`
- evidence - `_bmad-output/initiative-geokontrol/deferred-work.md`, seguimiento de medición real de E06/E08

## Notes

- Owner: dueño/PO con operación.
- `hitl: true`: requiere un mes calendario real cerrado y la participación del dueño; no bloquea el código ya entregado.
- Diferido/seguimiento abierto de la retrospectiva E06 (`accepted-with-open-items`).
