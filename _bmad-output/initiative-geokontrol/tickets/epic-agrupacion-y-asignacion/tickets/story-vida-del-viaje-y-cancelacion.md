---
id: 5
type: story
title: "Vida del viaje y cancelación"
parent: epic-agrupacion-y-asignacion
covers: [E02-REQ-23, E02-REQ-24, E02-REQ-25, E02-REQ-26, E02-REQ-27, E02-REQ-29, E02-REQ-30, E02-REQ-43, E02-REQ-44, E02-REQ-45, E02-REQ-46, E02-REQ-54]
okrs: []
invariants: [INV-3, INV-15, INV-19]
context: [_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/mockups/despacho-supervisor.html, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml]
after: [4]
refined: true
hitl: false
risk: medium
---

# Vida del viaje y cancelación

## Description

Sobre el viaje guardado de las historias 2 a 4, el supervisor abre la pestaña `Viajes`, edita paradas y orden hasta el arranque, registra la salida, corrige la tripulación sin cambiar la unidad, anula un viaje no iniciado, concluye las cancelaciones que llegan del mostrador y ve en la franja de avisos el viaje que pasó su hora de salida sin arrancar. La historia abre también la costura interna por la que `E05` marca el arranque desde la telemetría.

## Requirements

- **E02-REQ-23 — Listado del día:** WHEN el supervisor abre la pestaña `Viajes`, la UI shall listar los viajes del día con estado, tripulación, paradas y horas.
- **E02-REQ-23 — Acciones del viaje `asignado`:** WHEN el supervisor abre un viaje `asignado`, la UI shall ofrecer `Editar paradas`, `Corregir tripulación` y `Anular viaje`.
- **E02-REQ-23 — Paradas y orden editables:** WHEN el supervisor guarda paradas u orden nuevos, el backend shall guardar una versión nueva de la ruta ya recalculada.
- **E02-REQ-23 — Hora de salida editable:** WHEN el supervisor cambia la hora planeada de salida, el backend shall guardar el plan recalculado desde la hora nueva.
- **E02-REQ-23 — Edición fuera de `asignado`:** IF el viaje no está `asignado`, THEN el backend shall rechazar la edición de paradas con `409 TRIP_NOT_EDITABLE_IN_STATUS`.
- **E02-REQ-24 — Salida registrada a mano:** WHEN el supervisor registra la salida de un viaje `asignado`, el backend shall marcarlo `en_curso` con hora real, autor y origen `manual` (`INV-3`).
- **E02-REQ-24 — Salida por telemetría:** WHEN la costura interna recibe la salida de una unidad con viaje `asignado`, el backend shall marcarlo `en_curso` con origen `telemetria`.
- **E02-REQ-24 — Costura repetida:** IF la costura interna llega para un viaje ya `en_curso`, THEN el backend shall devolver el viaje sin escribir ni duplicar la salida.
- **E02-REQ-24 — Unidad sin viaje abierto:** IF la costura interna no encuentra viaje abierto para la unidad, THEN el backend shall responder sin arrancar ningún viaje.
- **E02-REQ-25 — Paradas y orden bloqueados:** WHEN el viaje queda `en_curso`, el backend shall rechazar la edición de paradas y de orden.
- **E02-REQ-25 — Lectura tras el arranque:** WHEN el viaje está `en_curso`, la UI shall mostrar paradas, orden y hora de salida en solo lectura.
- **E02-REQ-26 — Corrección de tripulación:** WHILE el viaje está `asignado` o `en_curso`, el backend shall aceptar operador y ayudantes nuevos (`INV-19`).
- **E02-REQ-26 — Corrección registrada:** WHEN el supervisor corrige la tripulación, el backend shall guardar autor, hora, valores anteriores y valores nuevos.
- **E02-REQ-26 — Unidad inmutable:** IF la corrección trae una unidad distinta de la del viaje, THEN el backend shall rechazarla con `409 TRIP_UNIT_IMMUTABLE`.
- **E02-REQ-26 — Corrección en viaje cancelado:** IF el viaje está `cancelado`, THEN el backend shall rechazar la corrección con `409 TRIP_NOT_EDITABLE_IN_STATUS`.
- **E02-REQ-27 — Sin corrección tras el cierre:** IF el viaje está `cerrado`, THEN el backend shall rechazar la corrección aunque la unidad no cambie.
- **E02-REQ-29 — Anulación del viaje:** WHEN el supervisor anula un viaje `asignado`, el backend shall marcarlo `cancelado` con autor, hora y motivo.
- **E02-REQ-29 — Pedidos devueltos al mostrador:** WHEN el viaje se anula, el backend shall devolver a `capturado` cada pedido sin solicitud de cancelación pendiente.
- **E02-REQ-29 — Solicitud pendiente cumplida:** WHEN el viaje se anula, el backend shall pasar a `cancelado` el pedido con solicitud de cancelación pendiente.
- **E02-REQ-29 — Aviso resuelto en la anulación:** WHEN el viaje con solicitud pendiente se anula, el backend shall marcar ese aviso como resuelto.
- **E02-REQ-29 — Unidad y operador libres:** WHEN el viaje se anula, el backend shall liberar su unidad y su operador para otro viaje del día.
- **E02-REQ-29 — Confirmación antes de anular:** WHEN el supervisor pulsa `Anular viaje`, la UI shall pedir confirmación antes de enviar la anulación.
- **E02-REQ-29 — Fila anulada:** WHEN el viaje queda `cancelado`, la UI shall atenuar su fila con `anulado HH:MM · pedidos devueltos a capturado`.
- **E02-REQ-30 — Anulación tras el arranque:** IF el viaje está `en_curso` o `cerrado`, THEN el backend shall rechazar la anulación con `409 TRIP_NOT_CANCELLABLE`.
- **E02-REQ-30 — Remisión al cierre:** IF la anulación se rechaza por arranque, THEN la UI shall remitir al cierre manual del viaje.
- **E02-REQ-43 — Aviso de cancelación solicitada:** WHEN un pedido asignado pasa a `cancelación solicitada`, el backend shall devolver el aviso en la lectura del tablero.
- **E02-REQ-43 — Refresco sin recargar:** WHILE el despacho está montado, la UI shall refrescar el tablero cada treinta segundos sin recargar la página.
- **E02-REQ-43 — Acción `Atender`:** WHEN la franja muestra una solicitud pendiente, la UI shall ofrecer `Atender` con el viaje y el pedido implicados.
- **E02-REQ-43 — Anuncio accesible:** WHEN el aviso aparece con la franja visible, la UI shall anunciarlo como región viva sin mover el foco.
- **E02-REQ-44 — Retiro del pedido:** WHEN el supervisor atiende la solicitud, el backend shall retirar el pedido de su parada.
- **E02-REQ-44 — Orden recalculado:** WHEN el retiro deja el viaje `asignado`, el backend shall recalcular el orden de las paradas restantes.
- **E02-REQ-44 — Versión nueva de la ruta:** WHEN el viaje está `asignado` y el retiro recalcula, el backend shall guardar una versión nueva de la ruta planeada.
- **E02-REQ-44 — Retiro registrado:** WHEN el supervisor confirma el retiro, el backend shall escribir autor, hora y parada retirada en la bitácora del despacho.
- **E02-REQ-44 — Solicitud que ya no está pendiente:** IF el pedido ya no sigue en `cancelación solicitada`, THEN el backend shall rechazar el retiro sin escribir.
- **E02-REQ-44 — Fallo de ruteo:** IF el ruteo no responde al recalcular, THEN el backend shall rechazar el retiro con `409 ROUTE_UNAVAILABLE`.
- **E02-REQ-44 — Confirmación antes de guardar:** WHEN la UI muestra el retiro, shall pedir confirmación antes de guardarlo.
- **E02-REQ-45 — Pedido cancelado:** WHEN el supervisor confirma el retiro, el backend shall pasar el pedido a `cancelado` con autor y hora.
- **E02-REQ-45 — Aviso resuelto:** WHEN el pedido queda `cancelado`, el backend shall marcar el aviso del tablero como resuelto.
- **E02-REQ-46 — Parada vacía eliminada:** WHEN el retiro deja una parada sin pedidos, el backend shall eliminarla de la secuencia.
- **E02-REQ-46 — Ruta recalculada antes del arranque:** WHEN el viaje está `asignado` y se elimina la parada, el backend shall guardar la ruta recalculada desde el centro como versión nueva.
- **E02-REQ-46 — Plan vigente conservado en curso:** WHEN el viaje está `en_curso` y se elimina la parada, el backend shall conservar la ruta vigente sin recalcular.
- **E02-REQ-46 — Horas corridas:** WHEN el viaje `asignado` recalcula, el backend shall correr las horas estimadas de las paradas restantes.
- **E02-REQ-46 — Viaje que queda sin paradas:** IF el viaje queda sin ninguna parada, THEN el backend shall anularlo con autor y hora.
- **E02-REQ-46 — Liberación al anular por vacío:** WHEN el viaje se anula por quedar sin paradas, el backend shall liberar su unidad y su operador.
- **E02-REQ-54 — Aviso de viaje sin arrancar:** IF un viaje `asignado` excede veinte minutos su salida planeada, THEN el backend shall incluirlo en la lectura del tablero sin escribir fila.
- **E02-REQ-54 — Aviso que abre el viaje:** WHEN la franja muestra ese aviso, la UI shall abrir el viaje en la pestaña `Viajes` al pulsarlo.
- **E02-REQ-54 — Aviso que se retira al arrancar:** WHEN el viaje arranca, la UI shall retirar el aviso en el sondeo siguiente.
- **E02-REQ-54 — Operación no bloqueada:** WHEN el aviso aparece, la UI shall mostrarlo sin bloquear el armado ni el mapa.

## Invariants & Boundaries

- Binding invariants: `INV-3` (aviso de arranque), `INV-15` (aislamiento por empresa), `INV-19` (se corrige la persona, no la unidad).
- Must not change: el plan, el orden, la ruta y el tiempo estimado siguen calculándose solo en el backend (`INV-11`, `INV-13`, AD-27); la UI no estima ni suma servicios.
- Must not change: la ruta planeada sigue append-only y versionada; ninguna edición sobrescribe la versión vigente ni el historial (AD-23, `INV-10`).
- Must not change: con el viaje `en_curso` el plan no se reescribe; solo se retira el pedido y se elimina la parada (decisión del dueño, 2026-12-09).
- Must not change: la unidad es inmutable; toda corrección de tripulación deja bitácora y no toca pedidos ni paradas (AD-28).
- Must not change: el tablero se lee por sondeo de treinta segundos y sin fila propia para el viaje sin arrancar; no nace un canal de tiempo real antes de `E05` (AD-26, AD-9).
- Must not change: `cerrado` no lo escribe `E02`; el cierre es de `E05` y aquí solo se lee para rechazar (`E02-REQ-25`, `E02-REQ-27`, `E02-REQ-30`).
- Must not change: ninguna tabla lleva columna de empresa y ninguna consulta cruza instalaciones (`INV-15`).
- Must not change: no se captura telemetría, ni posición viva, ni alertas de corredor (E05); no se administran catálogos (E09); no se ejecuta la entrega ni la firma (E03).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E02-REQ-23 | Viaje `asignado` de tres paradas: editar paradas, reordenar y mover la hora planeada de salida | El plan se recalcula, la versión de ruta sube y la anterior queda en el historial sin sobrescritura | Test transaccional API + DB |
| E02-REQ-23, E02-REQ-25 | Guardar paradas u orden con el viaje `en_curso` | `409 TRIP_NOT_EDITABLE_IN_STATUS` sin escribir y la secuencia se ve en solo lectura | Test negativo API + UI |
| E02-REQ-24 | Salida manual de un viaje `asignado`; costura interna con viaje `asignado`; repetir la costura; costura de una unidad sin viaje abierto | `en_curso` con hora, autor y origen correctos; la segunda costura responde sin escribir; la unidad sin viaje no arranca nada | Test transaccional API + test del contrato interno |
| E02-REQ-26, E02-REQ-27 | Corregir operador y ayudantes con viaje `asignado` y `en_curso`; enviar otra unidad; corregir un viaje `cerrado` | Bitácora con valores anteriores y nuevos; `409 TRIP_UNIT_IMMUTABLE`; `409 TRIP_NOT_EDITABLE_IN_STATUS` | Test transaccional API + DB |
| E02-REQ-29, E02-REQ-30 | Anular un viaje `asignado`; anular un viaje `en_curso`; guardar el siguiente viaje de la misma unidad | Pedidos a `capturado`, viaje `cancelado`, unidad y operador libres y viaje siguiente guardado; la anulación tras el arranque responde `409 TRIP_NOT_CANCELLABLE` | Test transaccional API + UI |
| E02-REQ-29 (solicitud pendiente) | Anular un viaje con un pedido en `cancelación solicitada` y otro sin solicitud | El primero queda `cancelado` con su aviso resuelto; el segundo vuelve a `capturado` | Test transaccional API + DB |
| E02-REQ-43, E02-REQ-54 | Pedido que pasa a `cancelación solicitada` con el despacho abierto; viaje `asignado` veintiún minutos pasado su hora de salida | La franja muestra ambos avisos sin recargar y el del viaje desaparece en el sondeo siguiente al arranque | Test UI con sondeo simulado + test API |
| E02-REQ-44, E02-REQ-45 | Concluir la cancelación del único pedido de una parada, con viaje `asignado` y con viaje `en_curso` | Pedido `cancelado`, aviso resuelto, parada eliminada y horas corridas; con `en_curso` la versión vigente no cambia | Test transaccional API + DB |
| E02-REQ-44 (fallo) | Pedido que ya no está en `cancelación_solicitada`; ruteo caído al recalcular | Rechazo sin escritura y `409 ROUTE_UNAVAILABLE` en el fallo de ruteo | Test negativo API |
| E02-REQ-46 | Concluir la cancelación de la última parada de un viaje `asignado` | El viaje queda `cancelado` con autor y hora, y su unidad y operador quedan libres para otro viaje | Test transaccional API + DB |

Verify: El supervisor abre `Viajes`, edita las paradas de un viaje asignado y registra la salida; el viaje pasa a solo lectura y solo admite corrección de tripulación, que deja bitácora sin cambiar la unidad ni el pedido. Anula otro viaje antes de arrancar y sus pedidos vuelven a `capturado` con unidad y operador libres. Con el despacho abierto llega una cancelación solicitada y, sin recargar, la franja la muestra: al atenderla, la parada vacía desaparece, la ruta se recalcula con versión nueva, el pedido queda `cancelado` y el aviso resuelto. Un tercer viaje que pasa veinte minutos su hora de salida aparece en la franja y desaparece al arrancar.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/epic-agrupacion-y-asignacion.md, section Requirements
- design — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#component-patterns
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#state-patterns
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#key-flows, sección E02-UJ-7
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md#microcopy-and-accessibility
- design — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/mockups/despacho-supervisor.html
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#ciclo-de-vida-del-viaje
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#cancelación-solicitada-desde-mostrador-e02-req-43req-46
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#el-reloj-del-viaje-se-ancla-en-la-salida-del-centro
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#invariants-and-decisions (AD-23, AD-26, AD-28)
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#trazabilidad-de-los-actos-manuales
- contract — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml, groups viajes, tablero e interno

## Notes

- Decision: 2026-12-10 — La pestaña `Viajes` y su listado entran aquí: la historia 3 los reservó para esta historia y son la superficie donde se verifican `E02-REQ-23`..`27`, `29`, `30` y `54`.
- Decision: 2026-12-10 — La costura interna `start-by-unit` entra en esta historia: `E02-REQ-24` admite dos disparadores y sin ese endpoint la salida por telemetría no existe; `E05` lo llama y `E02` no lo vuelve a tocar.
- Decision: 2026-12-10 — Si la cancelación concluida deja el viaje sin ninguna parada, el sistema anula el viaje con autor, hora y liberación de unidad y operador, en lugar de dejarlo `asignado` y vacío (dueño, 2026-12-10).
- Decision: 2026-12-10 — Al anular un viaje, el pedido con solicitud de cancelación pendiente queda `cancelado` y su aviso se resuelve; los demás pedidos vuelven a `capturado` (dueño, 2026-12-10).
- Decision: 2026-12-10 — La hora planeada de salida se edita por la misma vía que las paradas y produce versión nueva de la ruta, como cualquier otra edición del viaje `asignado` (AD-23, `E02-REQ-23`).
- Riesgo medio: comprobación extra — anular un viaje con una cancelación pendiente deja el aviso resuelto, los pedidos en su estado correcto y el siguiente viaje de la unidad guardable el mismo día.
