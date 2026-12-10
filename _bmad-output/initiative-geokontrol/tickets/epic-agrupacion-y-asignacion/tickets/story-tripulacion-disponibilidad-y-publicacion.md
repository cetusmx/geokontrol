---
id: 3
type: story
title: "Tripulación, disponibilidad y publicación"
parent: epic-agrupacion-y-asignacion
covers: [E02-REQ-37, E02-REQ-38, E02-REQ-39, E02-REQ-40, E02-REQ-42]
okrs: [OKR-1]
invariants: [INV-15]
context: [_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/mockups/despacho-supervisor.html, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml]
after: [2]
refined: true
hitl: false
risk: medium
---

# Tripulación, disponibilidad y publicación

## Description

Sobre el armado de la historia 2, el supervisor elige hasta cinco ayudantes del catálogo, ve la unidad con viaje abierto rechazada y el operador ocupado con confirmación explícita, y la unidad liberada puede tomar otro viaje el mismo día. El detalle guardado queda completo para que la app del operador lo consuma.

## Requirements

- **E02-REQ-37 — Ayudantes del catálogo:** El supervisor shall asignar de cero a cinco ayudantes activos del catálogo al armar el viaje.
- **E02-REQ-37 — Tope de cinco:** IF el armado lleva más de cinco ayudantes, THEN el backend shall rechazar el guardado con `TRIP_TOO_MANY_ASSISTANTS`.
- **E02-REQ-37 — Ayudante sin cuenta:** La UI shall mostrar el nombre de cada ayudante sin pedirle cuenta de sistema.
- **E02-REQ-37 — Ayudantes guardados:** WHEN el supervisor guarda el viaje, el backend shall guardar cada ayudante con su posición en la tripulación.
- **E02-REQ-37 — Ayudantes en el detalle:** WHEN se consulta el viaje guardado, el backend shall devolver sus ayudantes con nombre y posición.
- **E02-REQ-38 — Unidad con viaje abierto:** IF la unidad elegida ya tiene un viaje `asignado` o `en_curso`, THEN el backend shall rechazar el guardado con `TRIP_UNIT_BUSY`.
- **E02-REQ-38 — Unidad ocupada explicada:** IF el guardado se rechaza por unidad ocupada, THEN la UI shall nombrar la unidad y el folio del viaje abierto.
- **E02-REQ-39 — Siguiente viaje del mismo día:** WHEN la unidad no tiene viaje abierto, el sistema shall permitirle otro viaje el mismo día.
- **E02-REQ-39 — Unidad liberada:** WHEN un viaje queda `cerrado` o `cancelado`, el sistema shall liberar su unidad para otro viaje.
- **E02-REQ-40 — Operador ocupado avisado:** IF el operador elegido ya va en un viaje `asignado` o `en_curso`, THEN la UI shall avisarlo antes de guardar.
- **E02-REQ-40 — Confirmación exigida:** IF el operador está ocupado y el supervisor no confirma, THEN el backend shall rechazar el guardado con `TRIP_OPERATOR_BUSY`.
- **E02-REQ-40 — Confirmación registrada:** WHEN el supervisor confirma el operador ocupado, el backend shall guardar el viaje y registrar la confirmación con autor y hora.
- **E02-REQ-42 — Viaje completo consultable:** WHEN se consulta el viaje guardado, el backend shall devolver paradas, orden, ruta vigente, horas estimadas y datos de entrega.
- **E02-REQ-42 — Datos por pedido:** El detalle del viaje shall incluir por pedido folio, cliente, domicilio, teléfono y ventana de entrega.

## Invariants & Boundaries

- Binding invariants: `INV-15` (aislamiento por empresa).
- Must not change: La corrección de tripulación de un viaje guardado sigue en la historia 5 (`E02-REQ-26`), con la unidad inmutable.
- Must not change: No se implementan el alta ni la edición de unidades, operadores y ayudantes; el catálogo lo administra E09.
- Must not change: El endpoint con autenticación por dispositivo y la cola sin conexión son de E03; esta historia deja listo el payload.
- Must not change: La ruta planeada y sus versiones no se reescriben al asignar ayudantes.
- Must not change: Ninguna tabla lleva columna de empresa.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E02-REQ-37 | Guardar con dos ayudantes activos; guardar con seis | Dos filas `trip_assistants` con posición y nombres en el detalle; con seis, rechazo | Test transaccional API + UI |
| E02-REQ-38 | Unidad con un viaje `asignado` o `en_curso` | Rechazo con el código de unidad y el folio del viaje abierto visibles | Test API + UI |
| E02-REQ-39 | Unidad con viaje `cerrado` y con viaje `cancelado` (fixture SQL) | El segundo viaje del día se guarda con la misma unidad | Test transaccional API |
| E02-REQ-40 | Operador en otro viaje abierto: guardar sin confirmar y con confirmación | Sin confirmar, rechazo; al confirmar, viaje guardado y confirmación con autor y hora | Test transaccional API + UI |
| E02-REQ-42 | Consultar el viaje guardado | Paradas con orden y horas, ruta vigente y por pedido folio, cliente, domicilio, teléfono y ventana | Test API |

Verify: El supervisor arma un viaje con dos ayudantes y un operador ya ocupado; la UI avisa, el guardado sin confirmación se rechaza y con confirmación queda registrado; la unidad con viaje abierto no acepta otro y, una vez cerrado el anterior, sí; el detalle devuelve paradas, orden, ruta, horas y datos de entrega de cada pedido.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/epic-agrupacion-y-asignacion.md, section Requirements
- design — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#component-patterns
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#state-patterns
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#key-flows
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#microcopy-and-accessibility
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/mockups/despacho-supervisor.html
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#invariants-and-decisions (AD-21, AD-25, AD-27)
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#story-seam-contracts, sección Viajes y tripulación
- contract — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml, groups viajes y catalogos

## Notes

- Decision: 2026-12-10 — `E02-REQ-42` se cumple con el payload completo del viaje guardado; el endpoint con autenticación por dispositivo y la cola sin conexión son de E03.
- Decision: 2026-12-10 — Los ayudantes se asignan en el armado y se guardan con el viaje; corregir la tripulación de un viaje guardado es de la historia 5.
- Nota: la historia 2 ya creó `trip_assistants`, el índice de unidad abierta y el rechazo `TRIP_UNIT_BUSY`; esta historia completa la persistencia de ayudantes, el aviso de operador ocupado y el detalle completo.
- Riesgo medio: la escritura ya existe; el riesgo es asignar una unidad u operador ya comprometidos. Comprobación extra: guardar con confirmación de operador ocupado deja el autor y la hora en la bitácora.
