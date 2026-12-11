---
id: 3
type: story
title: "Parámetros del despacho"
parent: epic-catalogos-operativos
covers: [E09-REQ-19, E09-REQ-20, E09-REQ-21, E09-REQ-22]
okrs: []
invariants: [INV-15]
context: [_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md, _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml, infra/migrations/202612090001_dispatch_catalogs.sql, _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/ux-epic-catalogos-operativos.md, _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/EXPERIENCE.md, _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/mockups/catalogos-1.html]
after: [1]
refined: true
hitl: false
risk: low
---

# Parámetros del despacho

## Description

Sobre la pantalla de catálogos que abre la historia 1, el administrador edita el tiempo de servicio por parada y el plazo de la reserva del armado con su rango validado y su autor y hora; el siguiente viaje guardado usa el valor vigente.

## Requirements

- **E09-REQ-19 — Valores vigentes a la vista:** WHEN el `administrador` abre la pestaña `Parámetros`, el sistema shall mostrar los dos valores vigentes con su rango `1..240`.
- **E09-REQ-19 — Tiempo de servicio acotado:** WHEN el `administrador` guarda el tiempo de servicio por parada, el sistema shall aceptar un entero entre 1 y 240 minutos.
- **E09-REQ-19 — Tiempo de servicio fuera de rango:** IF el tiempo de servicio queda fuera de 1 a 240, THEN el sistema shall rechazar el guardado con `400 VALIDATION_ERROR` y conservar el valor vigente.
- **E09-REQ-20 — Plazo de reserva acotado:** WHEN el `administrador` guarda el plazo de la reserva, el sistema shall aceptar un entero entre 1 y 240 minutos.
- **E09-REQ-20 — Plazo fuera de rango:** IF el plazo queda fuera de 1 a 240, THEN el sistema shall responder `400 VALIDATION_ERROR` y conservar el valor vigente.
- **E09-REQ-21 — Autor y hora del cambio:** WHEN el `administrador` guarda los parámetros, el sistema shall registrar autor y hora y mostrarlos al pie del formulario.
- **E09-REQ-21 — Guardado sin cambios:** WHEN el `administrador` guarda los valores que ya estaban vigentes, el sistema shall no mover el autor ni la hora del último cambio.
- **E09-REQ-22 — Tiempo estimado con el valor vigente:** WHEN un viaje se guarda después del cambio, el sistema shall sumar el tiempo de servicio vigente a cada parada de entrega.
- **E09-REQ-22 — Reserva con el plazo vigente:** WHEN se reserva un envío después del cambio, el sistema shall vencer la reserva con el plazo vigente.
- **E09-REQ-22 — Ruta guardada intacta:** WHEN cambian los parámetros, el sistema shall no modificar la ruta ni las horas estimadas de los viajes ya guardados.

## Invariants & Boundaries

- Binding invariants: `INV-15` (aislamiento por empresa).
- Must not change: los parámetros se leen en cada guardado ([`loadDispatchSettings`](../../../../../apps/api/src/dispatch/trips.ts#L69)); la historia no cachea valores ni toca `company_settings` fuera de las cuatro columnas de `AD-25`.
- Must not change: el cálculo del plan y el vencimiento de la reserva siguen en el backend (`INV-11`, `INV-13`); la pantalla no estima ni suma.
- Must not change: `PUT /api/v1/admin/company` sigue actualizando solo los datos de empresa; los parámetros del despacho llevan ruta propia.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E09-REQ-19 | Guardar tiempo de servicio `20` | `200` y el valor queda vigente con autor y hora | Test API + DB |
| E09-REQ-19 | Guardar tiempo de servicio `0`, `241` y `15.5` | `400 VALIDATION_ERROR` y el valor previo sigue vigente | Test negativo API |
| E09-REQ-20 | Guardar plazo de reserva `30` | `200`; una reserva nueva vence a los 30 minutos | Test API + DB |
| E09-REQ-20 | Guardar plazo `0` y `241` | `400 VALIDATION_ERROR` sin escribir | Test negativo API |
| E09-REQ-21 | Guardar los dos parámetros | `dispatch_settings_updated_by` y `..._at` con autor y hora | Test API + DB |
| E09-REQ-21 | Guardar los mismos valores otra vez | Autor y hora no cambian | Test API + DB |
| E09-REQ-22 | Guardar un viaje con dos entregas tras dejar el tiempo en `20` | El tiempo del plan suma 2 × 20 minutos sobre OSRM | Test transaccional API |
| E09-REQ-22 | Cambiar el tiempo con un viaje ya guardado | La ruta y las horas del viaje no cambian | Test API + DB |

Verify: El administrador cambia el tiempo de servicio a 20 minutos y el plazo de la reserva a 30; la siguiente ruta suma 20 minutos por parada, una reserva nueva vence a los 30 minutos y el cambio queda con autor y hora.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/epic-catalogos-operativos.md, section Requirements
- design — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md#components
- design — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/ux-epic-catalogos-operativos.md#screens-and-ia
- design — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/EXPERIENCE.md#key-flows (UJ-3)
- design — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/EXPERIENCE.md#state-patterns
- design — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/mockups/catalogos-1.html
- design — _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md#component-patterns
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#invariants-and-decisions (AD-24, AD-25, AD-27)
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#reserva-con-vencimiento-y-liberación-e02-req-20-req-21-req-52-req-53
- contract — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml, group catalogos y parámetros
- schema — infra/migrations/202612090001_dispatch_catalogs.sql, columnas stop_service_minutes y dispatch_reservation_minutes

## Notes

- Assumption: los dos parámetros viajan en una sola ruta de administración con su propio `PUT`, porque la ruta de empresa actual no los escribe.
- Open question: si los parámetros necesitan historial visible además del último autor y hora. No bloquea.
