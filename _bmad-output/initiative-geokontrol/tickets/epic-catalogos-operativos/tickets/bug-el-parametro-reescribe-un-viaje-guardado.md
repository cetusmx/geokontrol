---
id: 4
type: bug
title: "El parámetro del despacho reescribe un viaje ya guardado"
parent: epic-catalogos-operativos
covers: []
invariants: []
context:
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml
  - docs/decisions/adr-congelar-pin-y-minutos-de-paradas-especiales.md
  - _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/epic-catalogos-operativos-retrospective.md
after: [3]
refined: true
hitl: false
risk: high
severity: P1
---

# El parámetro del despacho reescribe un viaje ya guardado

## Description

Cuando el supervisor concluye la cancelación de un pedido, el viaje abierto se recompone y los minutos de servicio de las paradas de entrega se vuelven a leer del valor vigente. Si el administrador cambió ese parámetro después de guardar el viaje, la parada restante cambia de minutos, la ruta planeada gana una versión nueva y el tiempo estimado se mueve sin que nadie haya editado el viaje. Un cambio de parámetro de empresa no debe alterar ningún viaje ya guardado.

## Reproduction

Entorno: API contra PostgreSQL 18 con un doble HTTP de OSRM, el de la retrospectiva de E09 del 2026-12-11.

1. Guardar un viaje con dos entregas y el tiempo de servicio por parada en 20 minutos.
2. Cambiar el tiempo de servicio a 45 con `PUT /api/v1/admin/catalogos/parametros`.
3. Solicitar la cancelación de uno de los dos pedidos y concluirla con `POST /api/v1/dispatch/trips/:id/conclude-cancellation`.

- **Actual:** la entrega restante pasa de 20 a 45 minutos, `trip_planned_routes` gana `v2` con `service_seconds` 2700 y total 3900, y el tiempo estimado del viaje cambia.
- **Esperado:** la entrega restante conserva sus 20 minutos, el viaje conserva su ruta planeada y su tiempo estimado no se mueve.

## Cause Hypothesis

El recálculo de la conclusión de la cancelación congela el pin y los minutos solo de las paradas de gasolinera y almacén; las paradas de entrega se rearman releyendo el tiempo de servicio vigente del catálogo al volver a calcular el plan.

## Acceptance Criteria

- **BUG-01 — Minutos de entrega intactos:** WHEN el supervisor concluye una cancelación de un viaje guardado, el sistema shall conservar los minutos de servicio guardados de cada parada de entrega.
- **BUG-02 — Ruta guardada intacta:** WHEN el supervisor concluye una cancelación de un viaje guardado, el sistema shall no crear una versión nueva de la ruta planeada.
- **BUG-03 — Tiempo estimado intacto:** WHEN el supervisor concluye una cancelación de un viaje guardado, el sistema shall conservar el tiempo estimado que el viaje tenía.
- **BUG-04 — Parámetro vigente al guardar:** WHEN un viaje se guarda por primera vez, el sistema shall sumar el tiempo de servicio vigente a cada parada de entrega.
- **BUG-05 — Regresión de la costura:** WHEN la suite corre la conclusión de una cancelación después de cambiar el parámetro, la prueba shall fallar sin el arreglo y pasar con él.
- **BUG-06 — Prueba de no cambio:** IF la reproducción pasa con el código actual, THEN el implementador shall registrar la prueba en `Notes` y cerrar el bug sin cambio.

## Verification

**Commands:**
- `pnpm --filter @geokontrol/api test` — esperado: API verde; los 15 casos de integración se omiten sin base.
- `$env:TEST_DATABASE_URL='postgres://…'; pnpm --filter @geokontrol/api test` — esperado: el caso nuevo de la conclusión de cancelación verde contra PostgreSQL 18.
- `pnpm typecheck` — esperado: sin errores.

**Ambiente:** la reproducción necesita PostgreSQL real y un doble HTTP de OSRM, como en la retrospectiva. Sin `TEST_DATABASE_URL` el caso de integración se omite y el defecto queda sin prueba.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/epic-catalogos-operativos.md, Requirements (E09-REQ-22)
- retrospective — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/epic-catalogos-operativos-retrospective.md, Findings F1 y Behavior verification
- decision — docs/decisions/adr-congelar-pin-y-minutos-de-paradas-especiales.md
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#invariants-and-decisions (AD-27)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml, conclusión de cancelación del viaje
- story — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/tickets/story-parametros-del-despacho.md, Verification (E09-REQ-22, ruta guardada intacta)

## Notes

- Decision: 2026-12-11 — La regla de AD-27 se extiende a las paradas de entrega en el recálculo automático; el replan explícito del supervisor sigue leyendo el catálogo (dueño).
- Decision: 2026-12-11 — E09 no cierra hasta resolver este defecto; vive como bug de esta épica y no en `backlog/` (dueño).
