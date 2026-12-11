---
type: epic
title: "E02: Agrupación y asignación"
parent: initiative-geokontrol
covers: [CAP-2]
okrs: [OKR-1]
invariants: [INV-3, INV-10, INV-11, INV-12, INV-13, INV-15, INV-19]
sources:
  - "_bmad-output/initiative-geokontrol/initiative-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/prd-epic-agrupacion-y-asignacion/prd-epic-agrupacion-y-asignacion.md"
companions:
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/prd-epic-agrupacion-y-asignacion/prd-epic-agrupacion-y-asignacion.md"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md"
after: []
refined: true
risk: medium
status: done
---

# E02: Agrupación y asignación

## Description

Lo usa el supervisor de despacho: visualiza los envíos pendientes agrupados por punto de entrega (sin crear paradas automáticamente), arma paradas multi-pedido —incluidas gasolinera, comida y almacén del catálogo— y asigna unidad, operador y secuencia del viaje. El backend calcula en OSRM la ruta planeada, su corredor y el tiempo estimado sin volver a geocodificar pines (`INV-12`), con la reserva de cada envío y su plazo configurable por empresa; permite corregir la tripulación manteniendo fija la unidad (`INV-19`) y avisa el viaje asignado que pasó su hora de salida sin arrancar.

Guardado del PRD para esta épica: los pendientes se muestran agrupados por punto; el sistema sugiere la misma parada cuando dos pines caen cerca y el supervisor confirma; también muestra las entregas conjuntas sugeridas desde mostrador para el mismo punto y día, manteniendo en el supervisor la decisión de embarcarlas juntas o separarlas según capacidad de carga; cuando un pedido ya asignado recibe solicitud de cancelación desde mostrador, el supervisor es notificado de inmediato y concluye la cancelación reorganizando el viaje; la parada no se crea sola; agrupa por punto, no por cliente, y el color de cada envío en el mapa sale de una paleta fija, nunca del cliente.

## Outcome

El supervisor convierte pedidos pendientes en viajes asignados con paradas agrupadas por punto, ruta planeada intacta, tiempo estimado y responsable claro (CAP-2, OKR-1).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
|---|---|---|---|---|---|---|---|
| OKR-1 / KR-1.1 | Tiempo para responder qué pasó en un viaje (habilitador: ruta planeada y ETA por viaje) | Imposible sin llamar | ≤ 10 min | ≤ 2 min | ≤ 30 s | Prueba cronometrada semanal sobre cinco viajes al azar | E02-S2 |
| OKR-1 / KR-1.2 | Viajes con telemetría y eventos completos (habilitador: paradas y pedidos asignados) | 0 % | 70 % | 90 % | 98 % | Veredicto de continuidad al cierre, mensual | E02-S3 |

## Invariants

- **INV-3 — Aviso de arranque:** IF un viaje sale sin primer punto de telemetría, THEN el sistema shall avisar al supervisor y registrar su decisión con autor y hora.
- **INV-10 — Ruta planeada intacta:** IF llega un punto de la trayectoria real, THEN el sistema shall guardarlo aparte sin modificar la ruta planeada del viaje.
- **INV-11 — Ruteo solo por el backend:** Solo el backend shall consultar el servicio de ruteo.
- **INV-12 — Pin capturado una vez:** El sistema shall persistir las coordenadas de un punto de entrega una sola vez, sin volver a geocodificarlas en cada despacho.
- **INV-13 — ETA y alertas en el backend:** El backend shall calcular el tiempo estimado y las alertas de demora, nunca el dispositivo.
- **INV-15 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de una sola empresa.
- **INV-19 — Se corrige la persona, no la unidad:** IF se corrige la tripulación de un viaje, THEN el sistema shall aceptarlo solo si la unidad no cambia, con autor, hora y valores.

## Requirements

- **E02-REQ-01 — Listado de envíos del día:** WHEN el supervisor abre el despacho, el sistema shall listar los envíos pendientes de la fecha con sus pedidos y su pin.
- **E02-REQ-02 — Atrasados en sección aparte:** IF existe un envío pendiente de una fecha anterior, THEN el sistema shall mostrarlo en una sección propia del listado.
- **E02-REQ-03 — Ruta del envío al seleccionarlo:** WHEN el supervisor selecciona un envío, el sistema shall dibujar su ruta desde el centro de distribución hasta el pin.
- **E02-REQ-04 — Sugerencia de parada a 30 m:** WHEN dos pines quedan a 30 m o menos, el sistema shall proponerlos como el mismo envío y exigir la confirmación del supervisor.
- **E02-REQ-05 — Agrupación por punto, no por cliente:** El sistema shall agrupar los pedidos por punto de entrega, nunca por cliente.
- **E02-REQ-06 — Vínculo de entrega conjunta visible:** WHEN un envío tiene vínculo de entrega conjunta, el sistema shall marcarlo en el listado y en el armado.
- **E02-REQ-07 — Color por envío:** El sistema shall pintar cada envío en el mapa con un color de una paleta fija de seis colores, sin ligarlo al cliente.
- **E02-REQ-08 — Parada con dos clientes:** IF una parada reúne envíos de dos clientes, THEN el sistema shall pintarla con el color del primer envío y listar los demás aparte.
- **E02-REQ-09 — Pivote como referencia de orden:** WHEN el supervisor fija un envío como pivote, el sistema shall incluirlo en el viaje y ordenar sin fijarlo como primera parada.
- **E02-REQ-10 — Orden propuesto por tiempo:** WHEN el supervisor arma un viaje, el sistema shall proponer el orden que minimiza el tiempo de viaje desde el centro y de regreso.
- **E02-REQ-11 — Orden manual prevalece:** WHEN el supervisor cambia el orden, el sistema shall conservarlo, incluidos los envíos que agregue después.
- **E02-REQ-12 — Regreso al centro:** WHEN el sistema calcula la ruta planeada, shall incluir el regreso al centro de distribución como última etapa.
- **E02-REQ-13 — Cálculo solo en el backend:** El backend shall calcular el orden, la ruta planeada y el tiempo estimado; el navegador solo los muestra (`INV-11`, `INV-13`).
- **E02-REQ-14 — Pines persistidos sin geocodificar:** El sistema shall usar las coordenadas ya guardadas de cada punto de entrega, sin volver a geocodificarlas (`INV-12`).
- **E02-REQ-15 — Ruta planeada guardada aparte:** El sistema shall guardar la ruta planeada del viaje separada de la trayectoria real (`INV-10`).
- **E02-REQ-16 — Corredor de la ruta planeada:** WHEN el sistema guarda la ruta planeada, shall conservar su geometría como corredor de referencia para `E05` y `E08`.
- **E02-REQ-17 — Tiempo estimado del viaje:** WHEN el sistema calcula la ruta planeada, shall sumar la duración de OSRM y el tiempo de servicio de cada parada.
- **E02-REQ-18 — Servicio por parada configurable:** El sistema shall leer el tiempo de servicio por parada de la configuración de la empresa, con quince minutos por defecto.
- **E02-REQ-19 (OKR-1) — Hora estimada por parada:** WHEN el sistema guarda la ruta planeada, shall guardar la hora estimada de llegada a cada parada.
- **E02-REQ-20 — Reserva del envío al agregarlo:** WHEN un supervisor agrega un envío al armado, el sistema shall reservarlo para ese viaje.
- **E02-REQ-21 — Envío tomado por otro supervisor:** IF el envío está reservado por otro supervisor, THEN el sistema shall mostrar quién lo tiene y rechazar el guardado.
- **E02-REQ-22 — Fallo de ruteo:** IF OSRM no responde, THEN el sistema shall rechazar el guardado con el error de ruteo, sin estimar a mano.
- **E02-REQ-23 — Editable antes del arranque:** WHILE el viaje no ha arrancado, el sistema shall permitir al supervisor cambiar paradas, orden y tripulación.
- **E02-REQ-24 — Arranque del viaje:** WHEN la unidad reporta su primer punto de telemetría o el supervisor registra la salida, el sistema shall marcar el viaje como en curso (`INV-3`).
- **E02-REQ-25 — Bloqueo al arrancar:** WHEN el viaje queda en curso, el sistema shall bloquear la edición de paradas y de orden.
- **E02-REQ-26 — Corrección de tripulación:** WHILE el viaje no está cerrado, el sistema shall permitir corregir operador y ayudantes sin cambiar el vehículo, con autor, hora y valores (`INV-19`).
- **E02-REQ-27 — Sin corrección tras el cierre:** IF el viaje está cerrado, THEN el sistema shall rechazar la corrección de tripulación.
- **E02-REQ-28 (OKR-1) — Pedidos a asignado al guardar:** WHEN el supervisor guarda el viaje, el sistema shall pasar sus pedidos a `asignado` y bloquear su edición en mostrador.
- **E02-REQ-29 — Anulación antes del arranque:** WHEN el supervisor anula un viaje no iniciado, el sistema shall devolver sus pedidos a `capturado`, marcarlo `cancelado` y liberar unidad y operador.
- **E02-REQ-30 — Anulación rechazada tras el arranque:** IF el viaje ya arrancó, THEN el sistema shall rechazar la anulación y remitir al cierre manual.
- **E02-REQ-31 — Gasolineras del catálogo:** WHEN el supervisor usa el botón de carga de combustible, el sistema shall ofrecer las gasolineras del catálogo con su pin.
- **E02-REQ-32 — Alta al inicio y reubicación:** WHEN el supervisor agrega una parada de carga, el sistema shall insertarla al inicio de la secuencia y permitir reubicarla.
- **E02-REQ-33 — Viaje especial solo de carga:** WHEN el supervisor arma un viaje sin envíos, el sistema shall permitir guardarlo con la parada de carga como única parada.
- **E02-REQ-34 — Comida agrega una hora:** WHEN el supervisor agrega una parada de comida, el sistema shall sumar una hora al tiempo estimado del viaje.
- **E02-REQ-35 — Comida en la posición elegida:** WHEN el supervisor coloca la parada de comida en la secuencia, el sistema shall correr las horas estimadas de las paradas siguientes.
- **E02-REQ-36 — Operador y vehículo obligatorios:** IF el supervisor intenta guardar el viaje sin operador o sin vehículo, THEN el sistema shall rechazar el guardado.
- **E02-REQ-37 — Ayudantes hasta cinco:** El sistema shall permitir asignar de cero a cinco ayudantes del catálogo, que solo exige el nombre.
- **E02-REQ-38 — Un viaje abierto por unidad:** IF la unidad ya tiene un viaje asignado sin arrancar o en curso, THEN el sistema shall rechazar otro viaje para ella.
- **E02-REQ-39 — Siguiente viaje del día:** WHEN el viaje de la unidad se cierra o se anula, el sistema shall permitirle otro viaje el mismo día.
- **E02-REQ-40 — Operador ocupado con confirmación:** IF el operador ya va en otro viaje sin arrancar o en curso, THEN el sistema shall avisar y exigir la confirmación del supervisor.
- **E02-REQ-41 — Viaje publicado al guardar:** WHEN el supervisor guarda el viaje, el sistema shall publicarlo completo para la app del operador.
- **E02-REQ-42 — Viaje completo para el operador:** WHEN el operador descarga el viaje, el backend shall entregar paradas, orden, ruta, horas estimadas y datos de entrega.
- **E02-REQ-43 — Aviso al supervisor:** WHEN un pedido asignado pasa a `cancelación solicitada`, el sistema shall avisarlo en el tablero sin recargar la página.
- **E02-REQ-44 — Retiro del pedido con confirmación:** WHEN el supervisor atiende la solicitud, el sistema shall retirar el pedido, recalcular el orden y pedir confirmación antes de guardar.
- **E02-REQ-45 — Pedido retirado a cancelado:** WHEN el supervisor confirma el retiro, el sistema shall pasar el pedido a `cancelado`.
- **E02-REQ-46 — Parada vacía eliminada:** WHEN la cancelación deja una parada sin pedidos, el sistema shall eliminarla y recalcular la ruta.
- **E02-REQ-47 — Almacenes del catálogo:** WHEN el supervisor agrega una parada de almacén, el sistema shall ofrecer los almacenes configurados con su pin y agregar directo cuando solo existe uno.
- **E02-REQ-48 — Sin almacenes configurados:** IF no hay almacenes configurados, THEN el sistema shall deshabilitar la acción de almacén y rechazar coordenadas escritas a mano.
- **E02-REQ-49 — Almacén único al inicio:** WHEN la parada de almacén es la única del viaje, el sistema shall insertarla al inicio de la secuencia y permitir reubicarla.
- **E02-REQ-50 — Varios almacenes por criterio de tiempo:** IF el viaje lleva dos o más paradas de almacén, THEN el sistema shall ordenarlas minimizando el tiempo de viaje, con reorden manual.
- **E02-REQ-51 — Tiempo de carga por almacén:** El sistema shall sumar al tiempo estimado el tiempo de carga del almacén, de treinta minutos por defecto y configurable por almacén.
- **E02-REQ-52 — Plazo de la reserva:** El sistema shall liberar las reservas de un armado tras veinte minutos sin acciones, plazo configurable por empresa.
- **E02-REQ-53 — Armado conservado al expirar:** IF el plazo de la reserva expira, THEN el sistema shall conservar lo armado en pantalla y permitir retomarlo reservando lo libre.
- **E02-REQ-54 — Aviso de viaje sin arrancar:** IF un viaje asignado excede veinte minutos su hora de salida sin arrancar, THEN el sistema shall avisarlo en el tablero sin bloquear la operación.

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
|---|---|---|---|---|
| **E02-S1 (1)** | Consola de despacho | E02-REQ-01..08 | INV-15 | — |
| **E02-S2 (2)** | Armado de viaje con ruta y tiempos | E02-REQ-06, E02-REQ-09..22, E02-REQ-28, E02-REQ-36, E02-REQ-41, E02-REQ-52, E02-REQ-53 | INV-10, INV-11, INV-12, INV-13, INV-15 | OKR-1 |
| **E02-S3 (3)** | Tripulación, disponibilidad y publicación | E02-REQ-37..40, E02-REQ-42 | INV-15 | OKR-1 |
| **E02-S4 (4)** | Paradas especiales: carga, comida y almacén | E02-REQ-31..35, E02-REQ-47..51 | INV-15 | — |
| **E02-S5 (5)** | Vida del viaje y cancelación | E02-REQ-23..27, E02-REQ-29, E02-REQ-30, E02-REQ-43..46, E02-REQ-54 | INV-3, INV-15, INV-19 | — |

## Done when

- Tres pedidos con el mismo punto de entrega quedan agrupados en una parada confirmada por el supervisor y generan un viaje con ruta planeada, corredor de referencia y ETA calculado en el backend.
- Los catálogos operativos (unidades, operadores, ayudantes, gasolineras y almacenes) llegan de `epic-catalogos-operativos` y la corrección de tripulación registra autor, hora y valores sin alterar la unidad ni el pedido (`INV-19`).
- La ruta planeada permanece separada para auditoría frente a futuras trayectorias reales (`INV-10`).
- Paradas de gasolinera, comida y almacén entran a la secuencia con sus tiempos (comida una hora; carga 30 min por defecto configurables por almacén) sin alterar la ruta planeada guardada.
- El armado reserva cada envío con plazo configurable por empresa y el viaje asignado que pasa veinte minutos su hora de salida sin arrancar produce su aviso en el tablero.

## Boundaries

- Non-goal: No asigna viajes automáticamente sin confirmación del supervisor.
- Non-goal: No captura firma ni ejecuta hoja de ruta en campo (pertenece a `epic-entrega-firmada`) ni registra combustible (pertenece a `epic-combustible`).
- Non-goal: No administra el catálogo de unidades, operadores, ayudantes, gasolineras ni almacenes ni los parámetros de empresa del despacho (vive en `epic-catalogos-operativos`, E09); `E02` solo los consume.
- Touch point: Servicio de ruteo autoalojado (OSRM) — cálculo interno de secuencia de paradas y ruta planeada; consume base de `epic-pedido-con-pin-verificado`.
- Touch point: `epic-pedido-con-pin-verificado` (E01) — pedidos `capturado`, pines verificados, vínculo de entrega conjunta y avisos de `cancelación solicitada` al tablero.
- Touch point: `epic-catalogos-operativos` (E09) — unidades, operadores, ayudantes, gasolineras y almacenes del catálogo, más tiempo de servicio por parada y plazo de la reserva.
- Touch point: Google Maps Platform — mapa del despacho y dibujo de rutas sobre coordenadas ya validadas.

## References

- [parent — _bmad-output/initiative-geokontrol/initiative-geokontrol.md, section Capabilities]
- [prd — _bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md, section Epic map (E02)]
- [prd-epic — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/prd-epic-agrupacion-y-asignacion/prd-epic-agrupacion-y-asignacion.md, section Requirements y Chunky story slice map]
- [architecture — _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md, section Invariants and decisions (AD-2, AD-12, AD-13, AD-14)]
- [arch-epic — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md, section Story seam contracts y Invariants and decisions (AD-20 a AD-28)]
- [contract — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml]
- [ux-epic — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion.md, section Screens and IA]
- [experience — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md, section Key Flows y State Patterns]
- [design — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md, section Colors and Components]

## Notes

- Decision: 2026-12-08 — OQ-1 cerrada por el dueño: dos pines a 30 m o menos pertenecen a la misma parada, con confirmación del supervisor; la parada nunca se crea sola.
- Decision: 2026-12-08 — `INV-21` retirada por el dueño: cada viaje, incluido el de combustible, sale y vuelve al centro de distribución; sin cadena ni regresos intercalados. Retirada también del PRD de la iniciativa y de la espina.
- Decision: 2026-12-08 — Alta, baja y edición de unidades, operadores, ayudantes y gasolineras fuera de `E02`: la épica solo consume los catálogos y los parámetros de empresa del despacho.
- Decision: 2026-12-09 — Adoptado `prd-epic-agrupacion-y-asignacion.md` (`v1.3.0`, 54 requisitos `E02-REQ-01`..`54`, sin preguntas abiertas bloqueantes) y `ux-epic-agrupacion-y-asignacion.md` + `EXPERIENCE.md` + 2 mockups promovidos (`status: final`). Color por envío con paleta fija de hasta seis colores, nunca guardado contra el cliente (`E02-REQ-07`/`08` reescritos, decisión del dueño); parada de almacén con 30 min por defecto configurables por almacén (`E02-REQ-47`..`51`); plazo del armado de veinte minutos de inactividad configurable por empresa (OQ-UX-01; `E02-REQ-52`/`53`); aviso de viaje sin arrancar detectado y mostrado por `E02` a los veinte minutos de la hora de salida (OQ-UX-02; `E02-REQ-54`), sin chequeo paralelo en `E05`.
- Decision: 2026-12-09 — El alta del catálogo de almacenes (pin, nombre, tiempo de carga configurable) y de los demás catálogos del despacho vive en `epic-catalogos-operativos` (E09), nueva épica de la iniciativa. Con `AD-25`, las historias `E02-S3` y `E02-S4` dependen de los **datos** de E09, no de su diseño: el esquema lo fija la migración de esta épica, las pruebas siembran filas y E09 administra encima sin cambiar las columnas que E02 lee. La espera vive en las descripciones y aquí, sin enlace de tablero para no trabar `S1`/`S2`: se construyen y se prueban con las filas sembradas y operan cuando `E09` carga el catálogo.
- Decision: 2026-12-09 — El reloj del viaje arranca en la salida del centro de distribución. `planned_departure_at` es la hora planeada de salida, la fija el supervisor en el armado con la hora actual por defecto y es editable mientras el viaje no arranque; la duración planeada va de esa salida al regreso y la real de `started_at` a `closed_at`. El intervalo entre guardar y salir es carga en el centro: no entra en ninguna duración y no dispara el aviso de los veinte minutos.
- Decision: 2026-12-09 — «Eliminar la parada vacía y recalcular la ruta» (`E02-REQ-46`) se cumple completo solo con el viaje `asignado`. Con el viaje `en_curso` se retira el pedido y se elimina la parada, pero el plan no se reescribe: una ruta recalculada desde el centro a mitad de viaje sería falsa y reordenaría paradas ya visitadas, y `E05` ajusta con el movimiento real.
- Decision: 2026-12-09 — Adoptados el diseño técnico y su contrato, `arch-epic-agrupacion-y-asignacion.md` y `contract.yaml`, con las decisiones `AD-20` a `AD-28`. Ninguna modifica `AD-1` a `AD-19`; la espina registra las tres filas nuevas o actualizadas de su índice de contratos y enmienda `AD-13` para fijar el extracto de OSRM en MLD, del que depende el orden propuesto de las paradas.
- Decision: 2026-12-09 — Orden de construcción secuencial `1→2→3→4→5` sobre la misma línea de código compartida (`/despacho` en `apps/web` y el módulo de despacho en `apps/api`); la historia 1 fija además la puerta de la épica sobre `epic-pedido-con-pin-verificado`.
- Decision: 2026-12-09 — La parada de gasolinera suma cero minutos de servicio (revisión del diseño, dueño): el PRD solo declara tiempo para comida y almacén. Es un optimismo declarado y aceptado; `service_minutes` es por parada y `E04` puede fijarle valor sin migración.
- Decision: 2026-12-09 — `E02-REQ-06` se reparte por superficie: la historia 1 marca el vínculo en el listado y la historia 2 en el armado; la matriz de cobertura lo refleja en ambas.
- Decision: 2026-12-09 — Secuencia de migraciones por historia: la 1 agrega `001` (catálogos y parámetros del despacho) y `002` (envíos, reservas y bitácora); la 2 agrega `003` (viajes). Así `003` nunca se aplica sin las referencias de `001` y las historias 3 y 4 consumen el esquema ya fijado (`AD-25`).
- Decision: 2026-12-10 — El guardado del viaje se completa en la historia 2: unidad y operador obligatorios, pedidos a `asignado` y viaje consultable al guardar. `E02-REQ-28`, `E02-REQ-36` y `E02-REQ-41` pasan de la historia 3 a la 2, y la historia 3 conserva `E02-REQ-37`..`40` y `E02-REQ-42`. El armado exige tripulación para guardar, así que el corte anterior habría dejado la historia 2 sin resultado persistido. `GET /dispatch/catalogs` también se adelanta a la historia 2 por la misma razón.
- Decision: 2026-12-10 — Épica cerrada (`status: done`) tras la retrospectiva `accepted-with-open-items`. El chequeo de cierre de contexto fresco confirmó los 54 requisitos y cuatro de las cinco cláusulas de `Done when` con fuente en código y pruebas. La quinta se lee como ya quedó fijado el 2026-12-09: esta épica opera sobre las filas del catálogo y el alta la administra `epic-catalogos-operativos` (E09), así que la llegada del catálogo no es criterio de cierre de E02. Quedan abiertos, fuera del código entregado: los cinco desvíos que `contract.yaml` no declara (arquitecto) y las dos enmiendas de `EXPERIENCE.md` (UX).
