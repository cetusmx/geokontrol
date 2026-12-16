---
id: 2
type: story
title: "Tramo de llena a llena y reparto por viaje"
parent: epic-combustible
covers: [E04-REQ-26, E04-REQ-27, E04-REQ-28, E04-REQ-29, E04-REQ-30, E04-REQ-31, E04-REQ-32, E04-REQ-33, E04-REQ-34, E04-REQ-35, E04-REQ-36, E04-REQ-37, E04-REQ-38, E04-REQ-39, E04-REQ-40, E04-REQ-41, E04-REQ-42, E04-REQ-43, E04-REQ-44, E04-REQ-45, E04-REQ-46, E04-REQ-75]
okrs: [OKR-2]
invariants: [INV-7, INV-9, INV-15]
context: [
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible.md,
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/prd-epic-combustible/prd-epic-combustible.md,
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md,
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml,
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md,
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/mockups/combustible-1.html,
  _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md,
  _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md,
  _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml,
]
after: [1, epic-seguimiento-en-vivo]
refined: true
hitl: false
risk: high
---

# Tramo de llena a llena y reparto por viaje

## Description

Una carga llena abre un tramo y la siguiente lo cierra acumulando las parciales intermedias; sus litros y su costo se reparten entre los viajes con arranque real en el intervalo, de todos los tipos, en proporción a sus kilómetros de telemetría, con viaje partido si una llena ocurre a mitad y la atribución marcada como reparto del tramo.

## Requirements

- **E04-REQ-26 — Apertura por carga llena:** WHEN una Unidad registra una Carga de combustible marcada como llena sin Tramo abierto, el sistema shall abrir un Tramo de consumo.
- **E04-REQ-27 — Cierre por carga llena:** WHEN una Unidad registra una Carga llena con un Tramo de consumo abierto, el sistema shall cerrar el Tramo abierto.
- **E04-REQ-28 — Apertura del siguiente tramo:** WHEN una Carga llena cierra un Tramo de consumo, el sistema shall abrir un Tramo nuevo en la misma Carga.
- **E04-REQ-29 — Parciales acumuladas:** El sistema shall acumular en el Tramo de consumo abierto los litros y el costo de las Cargas parciales intermedias.
- **E04-REQ-30 — Litros del tramo:** El sistema shall calcular los litros del Tramo de consumo sumando las parciales intermedias y la Carga llena de cierre.
- **E04-REQ-31 — Exclusión de apertura en litros:** El sistema shall excluir la Carga llena de apertura de los litros del Tramo de consumo.
- **E04-REQ-32 — Costo del tramo:** El sistema shall calcular el costo del Tramo de consumo sumando los costos de las parciales intermedias y la Carga llena de cierre.
- **E04-REQ-33 — Exclusión de apertura en costo:** El sistema shall excluir la Carga llena de apertura del costo del Tramo de consumo.
- **E04-REQ-34 — Parciales antes de la primera llena:** El sistema shall conservar las Cargas parciales anteriores a la primera Carga llena registradas como Cargas y fuera del Tramo de consumo.
- **E04-REQ-35 — Kilómetros del tramo:** El sistema shall calcular los kilómetros del Tramo de consumo como la suma de los kilómetros de telemetría de sus Viajes.
- **E04-REQ-36 — Viajes por salida real en el intervalo:** El sistema shall incluir en el Tramo de consumo los Viajes de la Unidad cuya salida real caiga dentro de su intervalo.
- **E04-REQ-37 — Todos los tipos de viaje:** El sistema shall incluir en el reparto los Viajes de todos los tipos, incluido el Viaje solo de carga.
- **E04-REQ-38 — Kilómetros observados por viaje:** El sistema shall calcular los kilómetros de cada Viaje con la distancia de su trayectoria de Puntos de telemetría preferidos válidos.
- **E04-REQ-39 — OSRM no sustituye lo observado:** El sistema shall no usar la distancia planeada de OSRM para calcular los kilómetros del Viaje en el reparto.
- **E04-REQ-40 — Viaje partido por carga llena:** IF una Carga marcada como llena ocurre con un Viaje abierto, THEN el sistema shall partir el Viaje en la hora de la Carga.
- **E04-REQ-41 — Interpolación del corte:** WHEN una Carga llena parte un Viaje abierto, el sistema shall interpolar el corte con los Puntos de telemetría alrededor de la hora.
- **E04-REQ-42 — Asignación antes y después del corte:** El sistema shall asignar los kilómetros anteriores al corte al Tramo que cierra y los posteriores al Tramo que abre.
- **E04-REQ-43 — Reparto proporcional:** WHEN el Tramo de consumo se cierra, el sistema shall repartir sus litros y su costo entre los Viajes asociados en proporción a sus kilómetros.
- **E04-REQ-44 — Reparto marcado:** El sistema shall mostrar cada atribución por Viaje como «reparto del tramo», nunca como medición directa ([INV-7](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E04-REQ-45 — Atribución guardada:** El sistema shall guardar la atribución de consumo por Viaje al cerrar el Tramo de consumo.
- **E04-REQ-46 — Veredicto guardado como puerta:** El sistema shall leer el Veredicto de continuidad guardado de cada Viaje para calcular el reparto del Tramo de consumo.
- **E04-REQ-75 (OKR-2) — Atribución a todos los viajes:** El sistema shall dejar atribución de consumo a todos los Viajes incluidos en un Tramo de consumo cerrado.

## Invariants & Boundaries

- Binding invariants: `INV-7` (consumo como reparto), `INV-9` (métrica incompleta marcada), `INV-15` (aislamiento por empresa).
- Must not change: la regla del veredicto de continuidad de E05 ni su ventana de 72 h; E05 sigue siendo el único que calcula `trip_verdicts` y este solo se lee.
- Must not change: los puntos de telemetría, la deduplicación de fuente ni la regla de preferencia (`classifyPreferred`, ±90 s y 50 m); nada de odómetro ni de ruta planeada como sustituto de lo observado.
- Must not change: el tramo abierto no calcula reparto ni comparación; el reparto se marca siempre `attribution_kind = 'reparto_del_tramo'` y la suma de atribuciones coincide con los totales del tramo.
- Fuera de esta historia: el viaje incompleto o sin veredicto, los huecos estimados, la reconciliación y el congelamiento son de la historia 3; la 2 lee el veredicto guardado (`E04-REQ-46`) y deja listo ese tratamiento.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E04-REQ-26, E04-REQ-27, E04-REQ-28, E04-REQ-29, E04-REQ-30, E04-REQ-31, E04-REQ-32, E04-REQ-33, E04-REQ-34 | Secuencia de una unidad: parcial antes de la primera llena, llena 1, dos parciales intermedias, llena 2 | La primera llena abre tramo; las parciales previas quedan registradas fuera de tramo; las intermedias se acumulan; la segunda llena cierra el tramo y abre el siguiente; litros y costo = parciales + llena de cierre, sin la llena de apertura | Test unitario de `@geokontrol/fuel` + Integración (PostgreSQL) |
| E04-REQ-35, E04-REQ-36, E04-REQ-37, E04-REQ-38 | Tramo con viajes de entrega, especiales y el viaje sin entregas de carga con arranque real dentro del intervalo, más un viaje que arranca fuera | Entran los viajes de todos los tipos con arranque real en el intervalo; los kilómetros de cada viaje salen de sus puntos preferidos válidos y los del tramo son su suma | Integración (PostgreSQL) |
| E04-REQ-39 | Viaje completo cuyo recorrido observado difiere de su ruta planeada de OSRM | Sus kilómetros en el reparto son los observados de telemetría, no los de la ruta planeada | Test unitario de `@geokontrol/fuel` + Integración (PostgreSQL) |
| E04-REQ-40, E04-REQ-41, E04-REQ-42 | Una carga llena ocurre con un viaje abierto y hay puntos de telemetría antes y después de la hora de la carga | El viaje se parte por interpolación en la hora de la carga; los km anteriores al corte van al tramo que cierra y los posteriores al que abre; las piezas se ven en el detalle | Test unitario de `@geokontrol/fuel` + Integración (PostgreSQL) |
| E04-REQ-43, E04-REQ-44, E04-REQ-45, E04-REQ-75 | Tramo cerrado con tres viajes de kilómetros distintos | Cada viaje recibe litros y costo proporcionales a sus km, guardados y marcados `attribution_kind = 'reparto_del_tramo'`; la suma de las atribuciones coincide al centavo con los totales del tramo; todos los viajes del tramo tienen atribución | Integración (PostgreSQL) + Test API |
| E04-REQ-46 | Viaje con fila en `trip_verdicts`; cálculo del reparto del tramo | El reparto lee el veredicto guardado sin recalcularlo ni escribir en `trip_verdicts` | Integración (PostgreSQL) |
| E04-REQ-44 | Pestaña Tramos y detalle del tramo en `/combustible` con tramo cerrado, tramo abierto y lista vacía | La lista y el detalle muestran totales y estado; el reparto por viaje se rotula «reparto del tramo» con sus litros y costo; el tramo abierto no muestra reparto; hay estados de carga, vacío y error | Test de componente web |

Verify: dos cargas llenas cierran un tramo con la suma de parciales más la llena de cierre sin la de apertura, reparten sus litros y costo entre los viajes del intervalo en proporción a sus kilómetros y la atribución se muestra como «reparto del tramo».

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible.md, section Requirements (E04-REQ-26..46, 75)
- prd-epic — _bmad-output/initiative-geokontrol/tickets/epic-combustible/prd-epic-combustible/prd-epic-combustible.md, sections E04-UJ-2 y Requirements
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md, sections Story seam contracts, Data schema and migrations, Component and state flows, Invariants and decisions (AD-44, AD-45, AD-47, AD-48)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml, grupos de tramos, atribución y constants
- design — _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md, sections Screens and surfaces, State patterns
- mockup — _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/mockups/combustible-1.html, estados Tramos, detalle completo y reparto del tramo
- contract — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml, lectura de trayectoria y veredicto guardado
- design system — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md, sections Colors y Components

## Notes

- Decision: 2026-12-15 — `E04-REQ-75 (OKR-2)` se comparte con la historia 3 según la matriz del PRD; la 2 verifica la atribución a todos los viajes de un tramo cerrado con viajes completos y la 3 cubre el viaje incompleto o sin veredicto.
- Decision: 2026-12-15 - los viajes con veredicto incompleto o sin veredicto, los huecos estimados con OSRM, la reconciliación con la ventana heredada de 72 h y el congelamiento son de la historia 3; esta historia lee el veredicto guardado (`E04-REQ-46`) sin recalcularlo.
- Decision: 2026-12-15 - cerrada en `done` por el dueño. Verificación de esta corrida sobre `da2069a` a las 19:31–19:50 locales: `@geokontrol/core` 23/23, `@geokontrol/telemetry` 200/200, `@geokontrol/fuel` 5/5, `@geokontrol/worker` 60/60, `@geokontrol/web` 210/210 (10 archivos) y `@geokontrol/api` 328/328 (21 archivos) contra PostgreSQL 18 desechable en el puerto 55432, con `pnpm -r typecheck` limpio (19:48:58–19:50:06). No aparecieron fallos de reloj. Se revisaron las rutas de tramos y atribución (`supervisor`/`dueno`), el reparto exacto en centésimas etiquetado `reparto_del_tramo`, la lectura sin escritura de `trip_verdicts`, la ausencia de reparto en tramos abiertos, la interpolación de cortes y el recálculo en la misma transacción de captura/corrección; los parches críticos de la revisión quedaron en `da2069a` y los diferidos de reconciliación en `deferred-work.md` para la historia 4.3.
