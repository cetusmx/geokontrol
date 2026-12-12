---
id: 5
type: bug
title: "La tripulación no se corrige con un miembro desactivado"
parent: epic-catalogos-operativos
covers: []
invariants: [INV-19]
context:
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/epic-catalogos-operativos-retrospective.md
  - _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/EXPERIENCE.md
after: [1]
refined: true
hitl: false
risk: medium
severity: P2
---

# La tripulación no se corrige con un miembro desactivado

## Description

Desactivar un ayudante u operador que ya está asignado en un viaje abierto deja la tripulación de ese viaje sin forma de corregirse. El panel siembra los ids desde el detalle del viaje, que incluye al miembro desactivado, pero solo dibuja el catálogo activo, así que el asignado inactivo no aparece y no hay manera de quitarlo; cada guardado lo envía y la API rechaza la corrección completa. El viaje sigue siendo cerrable, pero el supervisor ya no puede cambiar al operador ni a los demás ayudantes de ese viaje.

## Reproduction

Entorno: API contra PostgreSQL, sesión de supervisor, catálogo de la misma empresa, el de la retrospectiva de E09 del 2026-12-11.

1. Asignar un viaje en estado `asignado` con un operador y un ayudante.
2. Desactivar ese ayudante en `/admin/catalogos`.
3. Abrir el viaje y corregir la tripulación cambiando el operador, sin tocar a los ayudantes.

- **Actual:** el panel no dibuja al ayudante desactivado; `PATCH /api/v1/dispatch/trips/:id/crew` con el mismo conjunto responde `400 VALIDATION_ERROR` «Selecciona ayudantes activos del catálogo» con `fields.assistantIds`, y la corrección no se puede guardar.
- **Esperado:** el panel dibuja al asignado desactivado como removible, el supervisor lo quita y el cambio de operador se guarda con autor y hora.

## Cause Hypothesis

El panel siembra los ids de tripulación desde el detalle del viaje, que incluye a los desactivados, pero dibuja las casillas solo con el catálogo activo y no ofrece quitar al que no dibuja; la API exige que todo ayudante y operador enviado esté activo.

## Acceptance Criteria

- **BUG-01 — Inactivo a la vista:** WHEN el supervisor abre la corrección de tripulación de un viaje con un miembro desactivado, el sistema shall mostrar ese miembro señalado como inactivo.
- **BUG-02 — Inactivo removible:** WHEN el supervisor quita al miembro desactivado de la tripulación, el sistema shall dejar de enviarlo al guardar.
- **BUG-03 — Guardado aceptado:** WHEN la tripulación enviada no lleva miembros desactivados, el sistema shall aceptar la corrección.
- **BUG-04 — Autor y hora:** WHEN el sistema acepta la corrección de tripulación, el sistema shall registrar autor, hora y valores.
- **BUG-05 — Inactivo rechazado:** IF la tripulación enviada lleva un miembro desactivado, THEN el sistema shall rechazar el guardado con `400 VALIDATION_ERROR` y el campo del miembro.
- **BUG-06 — Unidad fija:** WHEN el supervisor cambia el operador de un viaje con un miembro desactivado, el sistema shall conservar la unidad del viaje.
- **BUG-07 — Regresión:** WHEN la suite corre la corrección de tripulación con un miembro desactivado, la prueba shall fallar sin el arreglo y pasar con él.
- **BUG-08 — Prueba de no cambio:** IF la reproducción pasa con el código actual, THEN el implementador shall registrar la prueba en `Notes` y cerrar el bug sin cambio.

## Verification

**Commands:**
- `pnpm --filter @geokontrol/api test` — esperado: API verde; los 15 casos de integración se omiten sin base.
- `pnpm --filter @geokontrol/web test` — esperado: el caso nuevo de la corrección con un miembro desactivado verde.
- `$env:TEST_DATABASE_URL='postgres://…'; pnpm --filter @geokontrol/api test` — esperado: el rechazo del inactivo y la aceptación sin él verdes contra PostgreSQL 18.
- `pnpm typecheck` — esperado: sin errores.

**Ambiente:** el rechazo del servidor y la aceptación sin el inactivo necesitan PostgreSQL real; la pantalla se prueba en jsdom como el resto de las vistas del despacho.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/epic-catalogos-operativos.md, Requirements (E09-REQ-25)
- epic — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/epic-agrupacion-y-asignacion.md, Requirements (E02-REQ-23, E02-REQ-26) e Invariants (INV-19)
- retrospective — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/epic-catalogos-operativos-retrospective.md, Findings F2 y Behavior verification
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#state-patterns
- design — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/EXPERIENCE.md#state-patterns (fila inactiva)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml, corrección de tripulación del viaje
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#invariants-and-decisions (AD-22)

## Notes

- Decision: 2026-12-11 — el miembro desactivado se muestra marcado y el guardado exige quitarlo; la API no admite ids desactivados aunque ya estuvieran asignados (dueño).
- Decision: 2026-12-11 — el operador y el ayudante desactivados se tratan igual en la corrección; el código ya exige `is_active` para los dos, aunque la reproducción se hizo con un ayudante (dueño).
- Decision: 2026-12-11 — E09 no cierra hasta resolver este defecto; vive como bug de esta épica y no en `backlog/` (dueño).
- Pattern: el miembro desactivado se dibuja como la fila inactiva del catálogo —atenuado, con la píldora `Inactiva` y su control de quitar en lugar de la casilla—, para no inventar un estado nuevo; la UX de la épica ya lo define así y el mockup lo muestra.
