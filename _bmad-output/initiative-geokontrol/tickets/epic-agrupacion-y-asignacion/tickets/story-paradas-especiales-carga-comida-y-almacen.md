---
id: 4
type: story
title: "Paradas especiales: carga, comida y almacén"
parent: epic-agrupacion-y-asignacion
covers: [E02-REQ-31, E02-REQ-32, E02-REQ-33, E02-REQ-34, E02-REQ-35, E02-REQ-47, E02-REQ-48, E02-REQ-49, E02-REQ-50, E02-REQ-51]
okrs: []
invariants: [INV-15]
context: [_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/mockups/despacho-supervisor.html, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/mockups/despacho-lofi.html, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml]
after: [3]
refined: true
hitl: false
risk: medium
---

# Paradas especiales: carga, comida y almacén

## Description

Sobre el armado y el guardado de la historia 2, el supervisor agrega paradas que no son entregas: una gasolinera del catálogo, una hora de comida en la posición que elija y almacenes del catálogo como punto de carga. La historia abre los tres tipos de parada en el plan y en el guardado, y permite guardar un viaje que solo va a cargar combustible.

## Requirements

- **E02-REQ-31 — Gasolineras del catálogo:** WHEN el supervisor pulsa `＋ Gasolinera`, la UI shall ofrecer las gasolineras activas del catálogo con su nombre y su pin.
- **E02-REQ-31 — Pin del catálogo:** WHEN el supervisor elige una gasolinera, el sistema shall ubicar la parada en el pin guardado en el catálogo.
- **E02-REQ-31 — Sin gasolineras configuradas:** IF no hay gasolineras configuradas, THEN la UI shall deshabilitar `＋ Gasolinera` con la nota `Sin gasolineras configuradas`.
- **E02-REQ-32 — Alta después de la salida:** WHEN el supervisor agrega una parada de gasolinera, la UI shall insertarla justo después de `Salida · CD`.
- **E02-REQ-32 — Reubicable:** WHEN el supervisor mueve la parada de gasolinera, el backend shall recalcular el plan con la nueva posición.
- **E02-REQ-32 — Orden propuesto como una más:** WHEN el orden es propuesto, el backend shall ordenar la parada especial como una parada más de la secuencia.
- **E02-REQ-34 — Comida suma una hora:** WHEN el supervisor agrega una parada de comida, el backend shall sumar sesenta minutos al tiempo estimado del viaje.
- **E02-REQ-34 — Comida sin pin:** La parada de comida shall no ser punto de ruteo.
- **E02-REQ-34 — Comida sin coordenadas:** La parada de comida shall no llevar coordenadas.
- **E02-REQ-35 — Comida en la posición elegida:** WHEN el supervisor coloca la comida en una posición, la UI shall numerarla como una parada más de la secuencia.
- **E02-REQ-35 — Horas siguientes corridas:** WHEN la comida cambia de posición, el backend shall correr las horas estimadas de las paradas posteriores y del regreso.
- **E02-REQ-47 — Almacenes del catálogo:** WHEN el supervisor pulsa `＋ Almacén`, la UI shall ofrecer los almacenes activos con su nombre y su pin.
- **E02-REQ-47 — Almacén único directo:** WHEN hay un solo almacén configurado, la UI shall agregarlo directo al pulsar `＋ Almacén`.
- **E02-REQ-47 — Almacén explícito:** El backend shall exigir el identificador del almacén en toda parada de almacén, sin adivinarlo.
- **E02-REQ-48 — Acción deshabilitada:** IF no hay almacenes configurados, THEN la UI shall deshabilitar `＋ Almacén` con la nota `Sin almacenes configurados`.
- **E02-REQ-48 — Sin identificador rechazado:** IF una parada de almacén llega sin identificador, THEN el backend shall rechazar el guardado con `WAREHOUSE_NOT_CONFIGURED`.
- **E02-REQ-48 — Sin coordenadas a mano:** El sistema shall no aceptar coordenadas escritas a mano para una parada de almacén.
- **E02-REQ-49 — Almacén único al inicio:** WHEN el viaje lleva una sola parada de almacén, la UI shall insertarla justo después de `Salida · CD`.
- **E02-REQ-49 — Reubicable:** WHEN el supervisor mueve la parada de almacén, el backend shall recalcular el plan con la nueva posición.
- **E02-REQ-50 — Varios almacenes por tiempo:** WHEN el viaje lleva dos o más paradas de almacén con orden propuesto, el backend shall ordenarlas minimizando la duración.
- **E02-REQ-50 — Cálculo en el backend:** El backend shall obtener ese orden del servicio de ruteo.
- **E02-REQ-50 — UI sin cálculo:** La UI shall mostrar el orden que devolvió el backend.
- **E02-REQ-50 — Reorden manual respetado:** IF el orden es manual, THEN el backend shall conservar la secuencia enviada sin optimizarla.
- **E02-REQ-51 — Carga del almacén sumada:** El backend shall sumar el tiempo de carga de cada almacén al total del viaje.
- **E02-REQ-51 — Treinta minutos por defecto:** IF el almacén no fijó su tiempo de carga, THEN el backend shall usar treinta minutos.
- **E02-REQ-51 — Tiempo congelado en la parada:** WHEN el viaje se guarda, el backend shall guardar en cada parada los minutos de servicio usados en el plan.
- **E02-REQ-33 — Solo carga de combustible:** WHEN el supervisor elige `Solo carga de combustible`, el backend shall guardar el viaje sin paradas de entrega.
- **E02-REQ-33 — Gasolinera única:** WHEN el viaje es solo de carga, el backend shall exigir la parada de gasolinera como única parada.
- **E02-REQ-33 — Tripulación completa:** IF el viaje solo de carga no trae unidad u operador, THEN el backend shall rechazar el guardado con `TRIP_CREW_INCOMPLETE`.
- **E02-REQ-33 — Sin ninguna parada:** IF el viaje no trae ninguna parada, THEN el backend shall rechazar el guardado con `TRIP_EMPTY`.
- **E02-REQ-33 — Sin entrega ni gasolinera:** IF el viaje no trae paradas de entrega ni de gasolinera, THEN el backend shall rechazar el guardado con `STOP_TYPE_INVALID_FOR_TRIP`.

## Invariants & Boundaries

- Binding invariants: `INV-15` (aislamiento por empresa).
- Must not change: el cálculo y el ruteo siguen solo en el backend (`INV-11`, `INV-13`, `AD-27`); la UI no suma servicios ni estima tiempos.
- Must not change: la parada de gasolinera sigue sumando cero minutos en la composición del plan (AD-27, dueño 2026-12-09); `service_minutes` es por parada y `E04` puede fijarle valor sin migración.
- Must not change: la ruta planeada sigue versionada y sin sobrescritura; agregar o mover una parada especial inserta una versión nueva y conserva las anteriores (AD-23, `INV-10`).
- Must not change: el alta o el movimiento de una parada especial reinicia el plazo de la reserva del armado y no toca envíos ni pedidos (AD-24).
- Must not change: no se capturan litros, costo ni odómetro (E04); no se administran gasolineras ni almacenes (E09).
- Must not change: ninguna tabla lleva columna de empresa.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E02-REQ-31, E02-REQ-32 | Pulsar `＋ Gasolinera` con dos gasolineras en el catálogo, agregar una y moverla | La lista trae nombre y pin; la parada entra tras `Salida · CD`, suma 0 min y el plan se recalcula al moverla | Test UI + test transaccional API |
| E02-REQ-34, E02-REQ-35 | Viaje de tres entregas con una comida entre la segunda y la tercera | El total sube 60 min, las horas de la tercera parada y del regreso corren una hora y la comida no aparece como punto de ruta | Test API del plan + DB |
| E02-REQ-47, E02-REQ-49 | Un almacén configurado; dos almacenes con orden propuesto; dos con orden manual | Con uno, se agrega directo tras `Salida · CD`; con dos, OSRM devuelve el orden y la secuencia manual se conserva | Test API + UI |
| E02-REQ-48 | Catálogo sin almacenes; guardar con parada de almacén sin `warehouseId` | `＋ Almacén` deshabilitado con `Sin almacenes configurados`; el backend responde `409 WAREHOUSE_NOT_CONFIGURED` sin guardar | Test negativo API + UI |
| E02-REQ-51 | Un almacén con 30 min por defecto y otro con 45 configurados en el mismo viaje | Cada parada guarda sus minutos y el total del plan los incluye | Test transaccional API + DB |
| E02-REQ-33 | Viaje sin envíos con una gasolinera y tripulación; sin tripulación; sin paradas; solo con un almacén | Guarda `asignado` sin entregas; rechazos `TRIP_CREW_INCOMPLETE`, `TRIP_EMPTY` y `STOP_TYPE_INVALID_FOR_TRIP` | Test transaccional API + UI |

Verify: El supervisor arma un viaje, agrega una gasolinera que entra al inicio y mueve, reserva una hora de comida en medio y agrega un almacén con su tiempo de carga; lo guarda con los totales y las horas corridas; sin almacenes configurados la acción queda deshabilitada y no admite coordenadas a mano; y un viaje sin envíos con la gasolinera como única parada se guarda con su tripulación.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/epic-agrupacion-y-asignacion.md, section Requirements
- design — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#component-patterns
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#interaction-primitives
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#key-flows
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#state-patterns
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#microcopy-and-accessibility
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/mockups/despacho-supervisor.html
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/mockups/despacho-lofi.html
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#story-seam-contracts, sección Paradas especiales
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#invariants-and-decisions (AD-22, AD-23, AD-24, AD-25, AD-27)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml, special_stop_rules y groups plan, viajes y catalogos

## Notes

- Decision: 2026-12-10 — La historia entra después de la 3 (`after: [3]`): consume el armado, el plan y el guardado de la 2 y el detalle del viaje guardado de la 3.
- Nota: hoy toda parada distinta de entrega se rechaza con `STOP_TYPE_INVALID_FOR_TRIP` («entra con una historia posterior»); esta historia abre la gasolinera, la comida y el almacén en el plan y en el guardado.
- Decision: 2026-12-10 — Bajo orden propuesto, el cálculo puede reubicar la gasolinera o el almacén que entró tras `Salida · CD`; solo el orden manual conserva la posición agregada (dueño, 2026-12-10).
- Decision: 2026-12-10 — Sin gasolineras en el catálogo, `＋ Gasolinera` se deshabilita con `Sin gasolineras configuradas`, por simetría con el estado ya diseñado de `＋ Almacén` (dueño, 2026-12-10).
- Riesgo medio: comprobación extra — agregar una comida y quitarla después deja el total, las horas y la versión vigente de la ruta como estaban.
