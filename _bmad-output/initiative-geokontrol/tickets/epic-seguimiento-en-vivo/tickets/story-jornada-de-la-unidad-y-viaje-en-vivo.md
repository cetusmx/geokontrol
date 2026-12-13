---
id: 4
type: story
title: "Jornada de la unidad y viaje en vivo"
parent: epic-seguimiento-en-vivo
covers: [E05-REQ-40, E05-REQ-41, E05-REQ-42, E05-REQ-43, E05-REQ-44, E05-REQ-45, E05-REQ-46]
okrs: [OKR-1]
invariants: [INV-1, INV-9, INV-10, INV-11, INV-13, INV-15]
context: [_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md, _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml, _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md, _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md]
after: [2, 3]
refined: true
hitl: false
risk: medium
---

# Jornada de la unidad y viaje en vivo

## Description

El supervisor abre la jornada de una unidad y una fecha y recibe, ya compuesta y ordenada por hora de origen, sus viajes, sus puntos con la fuente declarada, sus cruces de geocerca, sus alertas y su bitácora. Abre un viaje y ve la próxima parada, el ETA vivo y la demora, sin que el plan guardado se mueva.

## Requirements

- **E05-REQ-40 (OKR-1) — Jornada compuesta:** WHEN el supervisor abre la jornada de una unidad y una fecha, el sistema shall devolverla compuesta y ordenada por hora de origen.
- **E05-REQ-41 — Respuesta acotada:** WHEN la jornada se consulta sobre treinta días de puntos, el sistema shall responder en menos de un segundo.
- **E05-REQ-42 — Trayectoria del viaje:** WHEN se consultan los puntos de un viaje, el sistema shall devolverlos ordenados por hora de origen con su fuente.
- **E05-REQ-43 — Fuente preferida al leer:** WHEN la jornada incluye un punto del teléfono cubierto, el sistema shall mostrarlo como corroboración y no como presencia.
- **E05-REQ-44 — ETA vivo aparte:** WHEN el sistema calcula el ETA vivo, el sistema shall guardarlo en su proyección sin tocar el plan.
- **E05-REQ-45 — Recálculo acotado:** WHEN se sirve el viaje en vivo, el sistema shall recalcular el ETA como máximo cada sesenta segundos o tras doscientos metros.
- **E05-REQ-46 — Demora del viaje:** WHEN el viaje acumula atraso, el sistema shall informar los minutos contra el umbral de veinte minutos de E02.

## Invariants & Boundaries

- Binding invariants: `INV-1` (fuente declarada en cada punto), `INV-9` (métrica incompleta marcada), `INV-10` (ruta planeada intacta), `INV-11` (ruteo solo por el backend), `INV-13` (ETA y alertas en el backend), `INV-15` (aislamiento por empresa).
- Must not change: `trip_stops.eta_at` y `trip_planned_routes`; el ETA planeado se compone una vez y no se recalcula (AD-27 de E02).
- Must not change: el ETA vivo lo escribe solo `apps/api`, que es el único proceso con cliente de OSRM; el `worker` no lo calcula.
- Must not change: la deduplicación de fuentes se aplica al leer con el mismo módulo que la aplicó al escribir; el punto del teléfono no se borra ni se oculta.
- Must not change: un viaje sin veredicto todavía no está juzgado; la jornada lo muestra nulo y no lo llama incompleto.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E05-REQ-40 | Unidad con dos viajes, puntos, geocercas, alertas y bitácora en el día | Jornada compuesta con viajes, puntos, entradas y alertas ordenadas por hora de origen | Test API + DB |
| E05-REQ-41 | Unidad con treinta días de puntos sembrados | Respuesta por debajo de un segundo | Test de rendimiento |
| E05-REQ-42 | Viaje con puntos fuera de orden de recepción | Puntos ordenados por hora de origen con su fuente | Test API |
| E05-REQ-43 | Punto del teléfono a 40 s y 30 m de uno del localizador | Aparece como corroboración y no como presencia en la jornada | Test API + DB |
| E05-REQ-44 | Consultar el viaje en vivo | `trip_live` escrito; `trip_stops.eta_at` y la ruta con la misma hora y versión | Integración (PostgreSQL) |
| E05-REQ-45 | Dos consultas seguidas sin movimiento y una tras 250 m | La segunda no recalcula; la tercera sí | Test API + DB |
| E05-REQ-46 | Viaje con arribo 25 minutos tarde | `delayMinutes: 25` contra el umbral de veinte de E02 | Test API |

Verify: La jornada de una unidad con treinta días sembrados responde en menos de un segundo, ordenada por hora de origen y con la fuente en cada punto; el ETA vivo de un viaje aparece en su proyección y el ETA planeado de las paradas no cambia.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo.md, section Requirements (E05-REQ-40..46)
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md#story-seam-contracts (jornada de la unidad)
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md#invariants-and-decisions (AD-31, AD-34)
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md#context-and-inherited-spine (cómo se verifica KR-1.1)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml, grupos jornada y dtos UnitJourney y TripLiveStatus
- design — _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md#key-flows
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#information-architecture

## Notes

- Decision: 2026-12-11 — la jornada se sirve compuesta por el backend y el cliente no une fuentes; es la única forma de alcanzar el tramo Good de KR-1.1 sin consultas ad hoc en la pantalla.
- Decision: 2026-12-11 - la tolerancia de milisegundos del «menos de un segundo» se mide en el servidor sobre treinta días sembrados, no en el navegador.
- Decision: 2026-12-13 — cerrada en `done` por el dueño. Verificación de esta corrida sobre `925e78d` a las 11:25 locales: `@geokontrol/core` 23/23, `@geokontrol/telemetry` 96/96, `@geokontrol/worker` 42/42, `@geokontrol/web` 181/181 y `@geokontrol/api` 235/236 contra PostgreSQL 18 desechable, con `pnpm -r typecheck` limpio. El único rojo es la prueba de E02 que depende de la hora (falla antes de ~12:20 locales), ya documentada en las historias 5.1, 5.3 y 5.4. De la revisión quedan 9 hallazgos corregidos y 1 diferido a propósito: calcular el ETA al empujar un `trip` por el flujo, anotado en `deferred-work.md`.
