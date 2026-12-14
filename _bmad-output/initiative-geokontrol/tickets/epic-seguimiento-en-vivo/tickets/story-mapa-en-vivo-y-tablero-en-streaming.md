---
id: 2
type: story
title: "Mapa en vivo y tablero en streaming"
parent: epic-seguimiento-en-vivo
covers: [E05-REQ-16, E05-REQ-17, E05-REQ-18, E05-REQ-19, E05-REQ-20, E05-REQ-21, E05-REQ-22, E05-REQ-23, E05-REQ-24, E05-REQ-25]
okrs: [OKR-3]
invariants: [INV-1, INV-6, INV-15]
context: [_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md, _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml, _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md, _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md]
after: [1]
refined: true
hitl: false
risk: medium
---

# Mapa en vivo y tablero en streaming

## Description

El supervisor abre el tablero y ve cada unidad activa con su posición viva, su fuente y su estado de reporte, actualizada por un flujo de eventos que reemplaza el sondeo de treinta segundos del despacho. La posición solo avanza por hora de origen, así que un lote atrasado entra a la historia sin mover el camión en pantalla.

## Requirements

- **E05-REQ-16 — Posición que solo avanza:** IF llega un punto con hora de origen anterior a la posición viva, THEN el sistema shall no reemplazarla.
- **E05-REQ-17 — Punto atrasado silencioso:** IF el lote trae puntos atrasados, THEN el sistema shall insertarlos sin emitir posición ni abrir alertas.
- **E05-REQ-18 — Flota con posición:** WHEN el supervisor abre el tablero, el sistema shall listar cada unidad activa con su posición, su fuente y su estado de reporte.
- **E05-REQ-19 (OKR-3) — Reporte por cualquier fuente:** WHEN la unidad reportó en los últimos quince minutos, el sistema shall mostrarla `reportando`, con localizador o con teléfono.
- **E05-REQ-20 — Teléfono cubierto:** WHEN un punto del teléfono coincide con uno del localizador en 90 s y 50 m, el sistema shall guardarlo sin mover la posición viva.
- **E05-REQ-21 — Foto inicial del flujo:** WHEN el tablero abre el flujo, el sistema shall emitir un `snapshot` completo antes de cualquier delta.
- **E05-REQ-22 — Orden de confirmación:** WHEN una proyección cambia, el sistema shall emitir su evento con el número de secuencia de esa confirmación.
- **E05-REQ-23 — Reanudación del flujo:** WHEN el cliente reconecta con `Last-Event-ID`, el sistema shall reanudar desde ese cursor sin perder estado.
- **E05-REQ-24 — Sesión revocada:** WHEN la sesión de un flujo abierto se revoca, el sistema shall emitir `session` y cerrar la conexión.
- **E05-REQ-25 — Despacho sin sondeo:** WHEN el despacho está abierto, el sistema shall actualizarlo por el flujo y no por sondeo cada treinta segundos.

## Invariants & Boundaries

- Binding invariants: `INV-1` (fuente declarada en la posición viva y en cada punto), `INV-6` (puntos atrasados sin ruido), `INV-15` (aislamiento por empresa).
- Must not change: el ETA planeado (`trip_stops.eta_at`), la ruta planeada versionada y el aviso de viaje sin arrancar de E02; esta historia no calcula ETA ni toca el plan.
- Must not change: el estado de reporte se lee de `unit_reporting`, que se escribe con todo punto aceptado, y nunca se infiere de la posición viva.
- Must not change: el flujo es de solo lectura y no extiende la sesión; su máximo de conexiones y su `503 STREAM_UNAVAILABLE` vienen del contrato.
- Must not change: la tabla histórica no se lee para pintar el mapa.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E05-REQ-16 | Punto con hora de origen anterior a la última aceptada | `unit_live_position` no cambia y no se emite evento | Integración (PostgreSQL) |
| E05-REQ-17 | Lote de dos días de puntos atrasados | Filas insertadas, posición viva intacta, cero alertas nuevas y cero eventos `position` | Integración (PostgreSQL) |
| E05-REQ-18 | Dos unidades activas con posición | Dos filas con posición, fuente y estado; la unidad sin puntos aparece como `sin_telemetria` | Test API |
| E05-REQ-19 | Unidad reportada por teléfono hace 10 minutos y otra por localizador hace 30 | La primera `reportando`, la segunda `mudo` | Test API + DB |
| E05-REQ-20 | Punto del teléfono a 40 s y 30 m de uno del localizador | Se guarda, no mueve la posición viva y no consume `seq` | Integración (PostgreSQL) |
| E05-REQ-21 | Abrir el flujo y luego reanudar | `snapshot` en las dos aperturas, con unidades, alertas, viajes y `serverTime` | Test del flujo |
| E05-REQ-22 | Resolver una alerta | Evento `alert` con el `seq` de la resolución, nunca uno anterior | Test del flujo |
| E05-REQ-23 | Reconexión con `Last-Event-ID` de un evento anterior | Recibe el `snapshot` completo y los deltas posteriores a su `seq` | Test del flujo |
| E05-REQ-24 | Revocación de la sesión durante un flujo abierto | Evento `session` y cierre; la sesión no se extendió por el flujo | Test del flujo |
| E05-REQ-25 | Abrir `/despacho` con el flujo activo | La pantalla se actualiza por eventos y no hay sondeo de treinta segundos | Test de la web |
| INV-6 | Punto atrasado que cae dentro del corredor | No abre alerta de corredor | Integración (PostgreSQL) |

Verify: Con dos equipos reportando, el tablero muestra su posición y su fuente, se actualiza por el flujo sin sondeo, un punto de dos días atrás entra a la historia sin mover la posición viva, y un punto del teléfono cubierto por el localizador se guarda sin moverla.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo.md, section Requirements (E05-REQ-16..25)
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md#story-seam-contracts (posición viva y mapa)
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md#invariants-and-decisions (AD-4, AD-31, AD-32, AD-33, AD-40)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml, grupos posicion_viva, stream_events y constants
- design — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md#colors y #components
- design — _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md#state-patterns
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#component-patterns
- schema — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml, group tables_created_by_this_epic: unit_live_position, unit_reporting, unit_geofence_state, trip_live, telemetry_stream_seq, geofences, geofence_events y alerts
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#invariants-and-decisions (AD-26)

## Notes

- Decision: 2026-12-11 — esta historia crea las tablas de geocercas y alertas aunque su comportamiento llegue en la 3, porque el `snapshot` del flujo declara `alerts` y `trips` como parte del mismo contrato y un lector no puede pintar una lista cuyo almacén no existe.
- Open question: la pantalla `/monitoreo` no tiene diseño de épica (ver el ticket de la épica); hasta que se decida, la maqueta se compone con la paleta de `DESIGN.md` y el patrón de `PlanMap` del despacho.
- Decision: 2026-12-12 — cerrada en `done` por el dueño. Verificación de esta corrida sobre `89ab262`: `@geokontrol/telemetry` 62/62, `@geokontrol/api` 163/163 contra PostgreSQL 18 desechable y `@geokontrol/web` 154/154, sin fallos ni pendientes de la revisión (11 hallazgos: 10 corregidos, 1 descartado con su razón). La pantalla `/monitoreo` queda con la composición provisional de la Open question de arriba hasta que haya diseño de épica.
