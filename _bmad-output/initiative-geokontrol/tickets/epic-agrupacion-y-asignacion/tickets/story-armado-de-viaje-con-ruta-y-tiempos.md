---
id: 2
type: story
title: "Armado de viaje con ruta y tiempos"
parent: epic-agrupacion-y-asignacion
covers: [E02-REQ-06, E02-REQ-09, E02-REQ-10, E02-REQ-11, E02-REQ-12, E02-REQ-13, E02-REQ-14, E02-REQ-15, E02-REQ-16, E02-REQ-17, E02-REQ-18, E02-REQ-19, E02-REQ-20, E02-REQ-21, E02-REQ-22, E02-REQ-28, E02-REQ-36, E02-REQ-41, E02-REQ-52, E02-REQ-53]
okrs: [OKR-1]
invariants: [INV-10, INV-11, INV-12, INV-13, INV-15]
context: [_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/mockups/despacho-supervisor.html, _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml]
after: [1]
refined: true
hitl: false
risk: high
---

# Armado de viaje con ruta y tiempos

## Description

Sobre la consola de la historia 1, el supervisor arma un viaje desde un envío pivote, agrega envíos con reserva, corrige el orden y guarda la ruta planeada con su corredor y sus horas. La historia crea la tabla de viajes y la primera versión de la ruta, y deja los pedidos en `asignado`.

## Requirements

- **E02-REQ-09 — Pivote incluido:** WHEN el supervisor arma un viaje desde un envío pivote, el backend shall incluir ese envío en la secuencia.
- **E02-REQ-09 — Pivote no fijado al inicio:** WHEN el orden es propuesto, el backend shall ordenar el envío pivote como a cualquier otra parada.
- **E02-REQ-10 — Orden propuesto:** WHEN el supervisor arma con orden propuesto, el backend shall pedir a OSRM el orden que minimiza la duración del viaje.
- **E02-REQ-11 — Orden manual:** WHEN el supervisor reordena a mano, el backend shall conservar esa secuencia en el cálculo y en las altas siguientes.
- **E02-REQ-12 — Regreso al centro:** WHEN el backend calcula la ruta planeada, shall cerrar la secuencia con el regreso al centro de distribución.
- **E02-REQ-13 — Cálculo en el backend:** El backend shall calcular el orden, la ruta y el tiempo estimado.
- **E02-REQ-13 — UI sin cálculo:** La UI shall mostrar el orden, la ruta y el tiempo que devolvió el backend.
- **E02-REQ-14 — Pines ya guardados:** El backend shall rutear con las coordenadas guardadas de cada pedido, sin geocodificar.
- **E02-REQ-15 — Ruta planeada en tabla propia:** WHEN el supervisor guarda el viaje, el backend shall guardar la ruta planeada en su propia tabla.
- **E02-REQ-16 — Corredor de referencia:** WHEN el backend guarda la ruta planeada, shall conservar su geometría como corredor de referencia.
- **E02-REQ-17 — Duración del viaje:** WHEN el backend calcula la ruta planeada, shall sumar la duración de OSRM y el servicio de cada parada.
- **E02-REQ-18 — Servicio configurable:** El backend shall leer el tiempo de servicio por parada de la configuración de la empresa.
- **E02-REQ-18 — Servicio por defecto:** IF la empresa no fijó el tiempo de servicio, THEN el backend shall usar quince minutos por parada.
- **E02-REQ-19 — Salida planeada propuesta (OKR-1):** WHEN el supervisor arma el viaje, el sistema shall proponer la hora actual como salida planeada.
- **E02-REQ-19 — Salida planeada editable (OKR-1):** WHILE el viaje no ha arrancado, el sistema shall aceptar la salida planeada que corrija el supervisor.
- **E02-REQ-19 — Hora por parada (OKR-1):** WHEN el backend guarda la ruta planeada, shall guardar la hora estimada de cada parada.
- **E02-REQ-20 — Reserva al agregar:** WHEN el supervisor agrega un envío, el backend shall reservarlo a su nombre por el plazo de la empresa.
- **E02-REQ-20 — Liberación al cerrar el armado:** WHEN el supervisor guarda o descarta el armado, el backend shall liberar sus reservas.
- **E02-REQ-21 — Reserva ajena informada:** IF un envío está reservado por otro supervisor, THEN el backend shall devolver el conflicto con el nombre del dueño.
- **E02-REQ-21 — Reserva ajena excluida:** IF un envío está reservado por otro supervisor, THEN el backend shall mantenerlo fuera del viaje.
- **E02-REQ-22 — Ruteo caído:** IF OSRM no responde, THEN el backend shall rechazar el guardado con `ROUTE_UNAVAILABLE`.
- **E02-REQ-22 — Sin estimación manual:** IF OSRM no responde, THEN la UI shall conservar la secuencia sin estimar tiempos a mano.
- **E02-REQ-28 — Pedidos asignados:** WHEN el supervisor guarda el viaje, el backend shall pasar sus pedidos a `asignado`.
- **E02-REQ-28 — Asignación auditada:** WHEN los pedidos pasan a `asignado`, el backend shall registrar el evento con autor y hora.
- **E02-REQ-28 — Edición bloqueada en mostrador:** WHILE un pedido está en `asignado`, el mostrador shall rechazar su edición.
- **E02-REQ-36 — Tripulación incompleta:** IF falta la unidad o el operador, THEN el backend shall rechazar el guardado.
- **E02-REQ-41 — Viaje disponible al guardar:** WHEN el supervisor guarda el viaje, el backend shall dejarlo consultable con paradas, orden, ruta y horas.
- **E02-REQ-52 — Plazo de la reserva:** El backend shall liberar las reservas de un armado tras veinte minutos sin acciones.
- **E02-REQ-52 — Plazo configurable:** El backend shall leer el plazo de la reserva de la configuración de la empresa.
- **E02-REQ-53 — Armado conservado:** IF la reserva expira, THEN la UI shall conservar la secuencia armada en pantalla.
- **E02-REQ-53 — Retomar el armado:** WHEN el supervisor retoma un armado vencido, el backend shall reservar solo los envíos que sigan libres.
- **E02-REQ-06 — Conjunta en el armado:** WHEN un envío del armado tiene vínculo de entrega conjunta, la UI shall marcarlo en su fila de la secuencia.

## Invariants & Boundaries

- Binding invariants: `INV-10` (ruta planeada intacta), `INV-11` (ruteo solo por el backend), `INV-12` (pin capturado una vez), `INV-13` (ETA y alertas en el backend), `INV-15` (aislamiento por empresa).
- Must not change: La vista previa de la historia 1 sigue efímera y nunca se guarda como ruta planeada.
- Must not change: El color por envío sigue siendo presentación y no se persiste.
- Must not change: Ningún pin se geocodifica ni se revalida al armar.
- Must not change: No se implementan ayudantes, disponibilidad de unidad u operador, siguiente viaje ni detalle para el operador (historia 3).
- Must not change: No se implementan gasolinera, comida ni almacén (historia 4) ni el arranque, la corrección de tripulación o la anulación (historia 5).
- Must not change: Ninguna tabla lleva columna de empresa.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E02-REQ-09, E02-REQ-10 | Tres envíos, armado desde el segundo con orden propuesto | El pivote entra en la secuencia y OSRM devuelve el orden; el pivote no queda forzado en la primera posición | Test API + UI |
| E02-REQ-11 | Reordenar a mano y agregar otro envío | La secuencia manual se conserva y el cálculo la respeta | Test API + UI |
| E02-REQ-12, E02-REQ-17, E02-REQ-18, E02-REQ-19 | Guardado con tres paradas y salida corregida | `trip_planned_routes` v1 con geometría, duración = OSRM + servicio por parada (15 min por defecto), `eta_at` por parada desde la salida y regreso al centro; ninguna fila de trayectoria real | Test transaccional API + DB |
| E02-REQ-13, E02-REQ-14 | Carga del armado y cálculo | El cliente no calcula orden, ruta ni tiempos; la API rutear con `delivery_lat/lng` guardados y sin geocodificar | Test API + inspección |
| E02-REQ-20, E02-REQ-21 | Agregar un envío propio y otro reservado por un segundo supervisor | El propio queda reservado; el ajeno se informa con el nombre del dueño y queda fuera del viaje; al guardar se liberan las reservas | Test transaccional API |
| E02-REQ-22 | OSRM detenido o sin respuesta al guardar | `409 ROUTE_UNAVAILABLE`, nada se guarda y el armado conserva su secuencia | Test integración OSRM |
| E02-REQ-28, E02-REQ-36, E02-REQ-41 | Guardar con unidad y operador; guardar sin operador | Con tripulación: pedidos `asignado` con evento auditado, mostrador rechaza su edición y el viaje queda consultable; sin operador: `400 TRIP_CREW_INCOMPLETE` | Test transaccional API + UI |
| E02-REQ-52, E02-REQ-53 | Armado sin acciones por el plazo configurado | Las reservas se liberan, la pantalla conserva la secuencia y «Retomar» reserva solo lo libre | Test API + UI |
| E02-REQ-06 | Envío con vínculo de entrega conjunta dentro del armado | La fila de la secuencia lleva la etiqueta `conjunta` | Test UI |

Verify: El supervisor arma un viaje con tres envíos, reordena a mano y guarda; la ruta planeada queda con corredor, duración, servicio por parada y horas por parada, calculadas desde la salida que puede corregir antes del arranque; con OSRM caído el guardado se bloquea sin estimar a mano; tras veinte minutos sin acciones las reservas se liberan y lo armado se conserva para retomar.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/epic-agrupacion-y-asignacion.md, section Requirements
- design — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#component-patterns
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#interaction-primitives
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#key-flows
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#state-patterns
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#microcopy-and-accessibility
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/mockups/despacho-supervisor.html
- architecture — _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md (AD-12, AD-13)
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#invariants-and-decisions (AD-20, AD-22, AD-23, AD-24, AD-25, AD-27)
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#el-reloj-del-viaje-se-ancla-en-la-salida-del-centro
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#story-seam-contracts, sección Cálculo del plan
- contract — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml, groups plan, reservas y viajes

## Notes

- Decision: 2026-12-10 — El guardado del viaje con unidad y operador obligatorios vive en esta historia, con `E02-REQ-28`, `E02-REQ-36` y `E02-REQ-41`; la historia 3 conserva ayudantes, disponibilidad, siguiente viaje y detalle para el operador (`E02-REQ-37`..`40`, `42`). Se ajustan el mapa de cobertura de la épica y la entrada 3.
- Decision: 2026-12-10 — La migración `003` (viajes, paradas y ruta planeada) entra aquí, como fija la épica.
- Decision: 2026-12-10 — `GET /dispatch/catalogs` se adelanta a esta historia porque el guardado exige elegir unidad y operador sobre un catálogo; la historia 3 lo consume y añade ayudantes, disponibilidad y el detalle del viaje.
- Riesgo alto: comprobación extra — guardar dos veces el mismo armado no crea un segundo viaje ni deja reservas activas, y la primera versión de la ruta planeada no se reescribe.
