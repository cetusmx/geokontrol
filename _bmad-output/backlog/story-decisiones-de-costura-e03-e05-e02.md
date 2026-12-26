---
type: story
title: "Decisiones de costura E03/E05/E02: cierre sugerido y corrección de tripulación"
refined: false
hitl: false
risk: medium
okrs: []
invariants: [INV-19]
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml"
  - "docs/decisions/adr-e03-sincronizacion-normalizador-e05-y-cierre-sugerido.md"
  - "docs/decisions/adr-correccion-de-tripulacion-de-viaje-cerrado.md"
  - "apps/api/src/mobile/close-signals.ts"
  - "apps/api/src/dispatch/trips.ts"
after: []
---

# Decisiones de costura E03/E05/E02: cierre sugerido y corrección de tripulación

## Description

Settles two seam decisions left open by E03-S5: whether the suggested-close signal must enforce the full E05 close gate -exit from the yard after `started_at` and trip time anchoring- and whether a crew correction without a real change is a no-op, rejection or an auditable event. The owner and architect decide; if a contract changes, implementation and tests align with it.

## Requirements

- **REQ-01 - Decisión de compuerta de cierre:** El dueño y el arquitecto shall decidir si la señal de cierre exige salida del corralón y anclaje a `started_at` como E05.
- **REQ-02 - Alineación contractual del cierre:** IF se adopta la compuerta completa, THEN el contrato de E03 shall actualizarse y alinearse con las reglas de E05.
- **REQ-03 - Implementación del cierre:** IF cambia el contrato de cierre sugerido, THEN `evaluateCloseSignal` y sus pruebas shall reflejar la compuerta completa.
- **REQ-04 - Decisión de no-op de tripulación:** El dueño y el arquitecto shall decidir si una corrección de tripulación sin cambio real es no-op, rechazo o evento auditable.
- **REQ-05 - Implementación de tripulación:** IF se elige no-op o rechazo, THEN el contrato de E02/E03 y `updateTripCrew` shall implementarlo con pruebas.
- **REQ-06 - Sin tercer camino de cierre:** La decisión de cierre sugerido shall reutilizar la regla de E05 sin crear un tercer disparador de cierre.
- **REQ-07 - Invariantes conservados:** Las decisiones shall conservar `INV-19` y la prohibición de que la app cierre el viaje.
- **REQ-08 - Registro de decisiones:** Las decisiones shall quedar registradas con fecha en el ticket de épica y en el contrato correspondiente.

## Invariants & Boundaries

- Binding invariants: `INV-19` (se corrige la persona, no la unidad) y las reglas de cierre de E05.
- Must not change: la prohibición de cerrar el viaje desde la app ni la escritura de `close_source`, `closed_by` o `closed_at` por la señal.
- Must not change: la captura real de FMC130/E08 ni las reglas de normalización de telemetría.
- Fuera de este ticket: la salida contractual para errores permanentes de cola y el endurecimiento de mostrador.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02, REQ-03 | Decisión registrada sobre la compuerta completa de cierre sugerido | El contrato y `evaluateCloseSignal` coinciden con la decisión; las pruebas de corralón y anclaje temporal pasan | Revisión de contrato + Test API |
| REQ-04, REQ-05 | Decisión registrada sobre corrección de tripulación sin cambio real | El contrato y `updateTripCrew` aplican no-op, rechazo o evento según la decisión, con pruebas | Revisión de contrato + Test API |
| REQ-06, REQ-07, REQ-08 | Revisión de reglas de cierre e invariantes | No existe tercer disparador de cierre, `INV-19` se conserva y las decisiones tienen fecha y fuente | Revisión documental + suite API |

Verify: ambas decisiones quedan registradas con fecha y, si cambian contrato, la implementación y las pruebas coinciden con la regla decidida.

## References

- source - `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md`, acción 5 (H-13, H-14)
- contract - `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml`, `close_signal_processing` y extensión de tripulación
- decision - `docs/decisions/adr-e03-sincronizacion-normalizador-e05-y-cierre-sugerido.md`, `AD-89`
- decision - `docs/decisions/adr-correccion-de-tripulacion-de-viaje-cerrado.md`, `AD-90`
- evidence - `_bmad-output/initiative-geokontrol/deferred-work.md`, entradas de E03-S5 sobre compuerta completa y no-op

## Notes

- Owner: Dueño/arquitecto, con soporte de desarrollo API.
- Aclaración 2026-12-25: la extensión aditiva de tripulación de viaje cerrado (`cerrado` con veredicto no congelado, `reason?`, `TRIP_VERDICT_FROZEN`, sin `TRIP_OPERATOR_BUSY` en `cerrado`) ya quedó reflejada en el contrato de E02 v1.1.0 y en su arquitectura v1.2.0; no está pendiente de este ticket.
- Open question: ¿la señal de cierre sugerido debe exigir salida del corralón posterior a `started_at` y anclaje temporal completo del viaje, o se mantiene la validación literal actual de ventana, radio, `classifyPreferred` y `closeGateAt`?
- Open question: ¿la corrección de tripulación sin cambio real debe ser no-op, rechazo o evento auditable?
- No tocar el contrato ni `close-signals.ts`/`trips.ts` hasta que el dueño y el arquitecto registren la decisión.
