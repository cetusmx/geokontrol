---
type: story
title: "Hacer independientes de la hora local las pruebas de API sensibles al reloj"
refined: true
hitl: false
risk: low
okrs: []
invariants: []
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md"
  - "apps/api/test/integration/e05-jornada-cierre.test.ts"
  - "apps/api/test/integration/e02-despacho.test.ts"
  - "apps/api/test/dispatch-trips.test.ts"
after: []
---

# Hacer independientes de la hora local las pruebas de API sensibles al reloj

## Description

Dos pruebas preexistentes fallan según la hora local: E05 falla después de las 23:00 al cruzar la medianoche y E02-S5 falla justo después de medianoche o pasadas las ~23:30. Esta historia las hace independientes del reloj para que la suite nocturna no quede roja por causas ajenas a los cambios.

## Requirements

- **REQ-01 — E05 independiente de medianoche:** La prueba E05 de medianoche shall usar un día operativo o reloj fijo y pasar antes y después de medianoche.
- **REQ-02 — E02-S5 independiente del reloj:** Las pruebas E02-S5 shall usar fechas relativas a un día operativo congelado o reloj inyectado.
- **REQ-03 — Ambos lados de la medianoche:** Las pruebas E02-S5 y E05 shall pasar a cualquier hora local sin debilitar aserciones.
- **REQ-04 — Sin cambios de comportamiento:** El cambio shall limitarse a pruebas, fixtures y helpers de reloj sin modificar producción.

## Invariants & Boundaries

- Binding invariants: `INV-3` (no alterar la evidencia de producción) y las reglas de veredicto de E05.
- Must not change: código de producción, ventanas de tiempo, plazos ni datos de negocio; si un caso exige tocar producción, detenerse y reportarlo.
- Fuera de este ticket: las pruebas de E04 y cualquier otro archivo de la suite.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-04 | `e05-jornada-cierre.test.ts` con hora simulada antes y después de medianoche | 45/45 en ambos casos, sin depender de la fecha real | Vitest con reloj congelado/inyectado + corrida real en ambos lados de medianoche |
| REQ-02, REQ-04 | Pruebas E02-S5 con hora simulada antes de ~12:20, al mediodía y justo después de medianoche | Todas pasan en ambos extremos; sin cambios de comportamiento | Vitest + corrida real |
| REQ-03 | Revisión del diff | Solo pruebas, fixtures y helpers de reloj; ningún archivo de `src/` cambia | `git diff --stat` |

Verify: las pruebas E05 de medianoche y E02-S5 pasan completas sin importar la hora local, sin cambiar código de producción.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md`, acción 12 (H-19)
- notes — `AGENTS.md`, fallo conocido de E02-S5 antes de ~12:20
- tests — `apps/api/test/integration/e05-jornada-cierre.test.ts`, `e02-despacho.test.ts`, `apps/api/test/dispatch-trips.test.ts`

## Notes

- No debilitar aserciones: el objetivo es que la misma verificación pase a cualquier hora, idealmente congelando `Date.now` o inyectando reloj en las pruebas.
- Al corregir E02-S5 puede actualizarse la nota de `AGENTS.md` solo si ya no queda fallo conocido; si no, dejar la nota como está y reportarlo.
- Decision: 2026-12-16 - cerrado en `done`. La prueba E05 de medianoche ancla el viaje a un día operativo pasado y fijo con `closedAt` explícito; E02-S5 fija la salida tarde a `now() - 25 min` sin mover la fecha operativa; `dispatch-trips` elige la salida dentro del día operativo del viaje. Verificación: las tres suites afectadas pasaron 104/104 y la suite completa de API 347/347 (25 archivos) contra PostgreSQL 18 desechable en 55432 (01:06–01:11 locales); `AGENTS.md` actualizado.
