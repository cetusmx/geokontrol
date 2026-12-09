---
title: "E02: Agrupación y asignación — Epic PRD"
template: prd-epic
label: "Epic PRD"
version: 1.4.0
description: "One capability's requirements, with or without a parent PRD: journeys, EARS requirements, rules, measures."
not_for: "Work with several capabilities, which needs its outcomes and epic map first (`prd`); a hobby project, or an idea to try before committing (`prototype-plan`); a single story, which is a story ticket from Sofia (`bmad-agent-po`); a regulated or contracted baseline (`srs`)."
agents: [bmad-agent-pm]
facilitation_order: [context, invariants, journeys-and-flows, rules-edge-cases-and-failure-modes, requirements, instrumentation, seams, product-specifics, changes-to-the-parent, chunky-story-slice-map, open-questions]
guidance: C:/Users/rodro/Documents/workspace/Proyectos-Spec-Driven/BMAD/Geokontrol/.agents/skills/bmod-method/doc-templates/guidance-method.md
rubric: C:/Users/rodro/Documents/workspace/Proyectos-Spec-Driven/BMAD/Geokontrol/.agents/skills/bmod-method/doc-templates/rubric-planning.md
lint: uv run "{project-root}/_bmad/method/scripts/spec_lint.py" "{doc}"
status: final
created: "2026-12-08"
updated: "2026-12-09"
view: offer
mode: freeform
sources:
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/epic-agrupacion-y-asignacion.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/prd-epic-pedido-con-pin-verificado/prd-epic-pedido-con-pin-verificado.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/epic-pedido-con-pin-verificado-retrospective.md"
  - "apps/api/src (commercial, notices, routing, auth, admin) — código entregado por E01"
---

# E02: Agrupación y asignación — Epic PRD

## Table of Contents

- [Context](#context) — objetivo, `CAP-2`, semántica de envío, viaje y jornada, invariantes
- [Journeys and flows](#journeys-and-flows) — ocho recorridos: siete del supervisor y uno del operador
- [Requirements](#requirements) — 54 requisitos atómicos en sintaxis EARS
- [Rules, edge cases and failure modes](#rules-edge-cases-and-failure-modes) — casos sin requisito propio y estados
- [Instrumentation](#instrumentation) — qué deja la épica para que `E05` y `E08` midan
- [Seams](#seams) — costuras con `E01`, `E03`, `E04`, `E05`, `E08`, OSRM y administración
- [Changes to the parent](#changes-to-the-parent) — OQ-1, OQ-8, `INV-21`, sustantivos y la reconciliación UX del 2026-12-09
- [Chunky story slice map](#chunky-story-slice-map) — cinco historias y matriz de cobertura
- [Open questions](#open-questions) — decisiones cerradas y lo diferido a otras épicas

## Context

- **Documento padre:** [PRD de la iniciativa](../../../prd-geokontrol/prd-geokontrol.md) · [Ticket de la épica](../epic-agrupacion-y-asignacion.md) · [Espina de arquitectura](../../../arch-spine-geokontrol/arch-spine-geokontrol.md) · [Contrato de experiencia](../../../ux-system-geokontrol/EXPERIENCE.md).
- **Objetivo de la épica:** convertir los pedidos `capturado` en viajes asignados con paradas agrupadas por punto, ruta planeada y tiempo estimado calculados por el backend, listos para servirse a la app del operador.
- **Capacidad cubierta:** Agrupación por punto y asignación de paradas ([CAP-2](../../../prd-geokontrol/prd-geokontrol.md#capabilities-matrix)).
- **Semántica del dominio (usuario, 2026-12-08):**
  - Un **envío** es un pedido, o varios pedidos con el mismo pin de destino. Es la unidad del listado y se convierte en **parada** al asignarse a un viaje.
  - Un **viaje** contiene varios envíos, empieza y termina en el centro de distribución.
  - Una **unidad** hace varios viajes el mismo día, uno a la vez; un viaje con muchos envíos puede ocupar todo el día.
  - Un **almacén** es un punto de carga secundario del catálogo del administrador, con pin, nombre y tiempo de carga propio; un viaje admite varias de sus paradas (usuario, 2026-12-09).
- **OKR:** esta épica es **habilitador** de [OKR-1](../../../prd-geokontrol/prd-geokontrol.md#okrs) y no mide banda propia; `KR-1.1` y `KR-1.2` se leen en `E05` y `E08` (decisión del usuario, 2026-12-08).
- **Invariantes vinculantes:** aviso de arranque ([INV-3](../../../prd-geokontrol/prd-geokontrol.md#invariants)), ruta planeada intacta ([INV-10](../../../prd-geokontrol/prd-geokontrol.md#invariants)), ruteo solo por el backend ([INV-11](../../../prd-geokontrol/prd-geokontrol.md#invariants)), pin capturado una vez ([INV-12](../../../prd-geokontrol/prd-geokontrol.md#invariants)), ETA y alertas en el backend ([INV-13](../../../prd-geokontrol/prd-geokontrol.md#invariants)), aislamiento por empresa ([INV-15](../../../prd-geokontrol/prd-geokontrol.md#invariants)), se corrige la persona y no la unidad ([INV-19](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **Fuera de alcance de esta épica:**
  - Alta, baja y edición de unidades, operadores, ayudantes, gasolineras y almacenes: vive en `epic-catalogos-operativos` (E09), junto con los parámetros de empresa del despacho; `E02` solo los consume (decisión del usuario, 2026-12-08; ubicación del alta, 2026-12-09).
  - Mapa en vivo de los vehículos con viaje en curso: se entrega con `E05` sobre la misma pantalla de despacho. `E02` solo deja el viaje en estado `asignado` (decisión del usuario, 2026-12-08: Opción A).
  - Ajuste del tiempo real por el movimiento de la unidad y alertas de demora: `E05`.
  - Comparación de lo planeado contra lo real, incluido el tráfico del día: `E08`.
  - Firma digital, nota de faltantes, ejecución de la hoja de ruta y cola sin conexión: `E03`.
  - Captura de litros, costo y odómetro, y atribución del consumo por tramo: `E04`.
  - Asignación automática sin confirmación del supervisor (no-goal del PRD).
- **Punto de partida en el código:** no existe módulo de despacho. `apps/api/src` tiene `commercial` (pedidos y pines), `notices` (tablero), `routing` (cliente OSRM), `auth` y `admin`; `apps/web` tiene el mostrador, el login y las vistas de administración.

## Journeys and flows

### E02-UJ-1 — El supervisor arma un viaje de varios envíos

- **Protagonista:** `supervisor` en su página de despacho (`apps/web`, vista `40/60` con mapa).
- **Inicio:** abre el listado de envíos programados para el día; cada envío reúne uno o varios pedidos con el mismo pin.
- **Recorrido:**
  1. Selecciona un envío del listado; el mapa dibuja su ruta para mostrar la zona y el punto cardinal hacia donde corre.
  2. Abre la herramienta de armado y elige un envío como pivote; el pivote ordena, no fija la primera parada.
  3. Agrega más envíos; con cada alta el sistema reordena las paradas desde el centro de distribución y de regreso a él.
  4. Reordena a mano cuando el orden del sistema no refleja la situación real; el sistema respeta ese orden en las altas siguientes y recalcula la ruta.
  5. Reconoce de un vistazo el vínculo entre los envíos del mismo cliente comprados el mismo día.
  6. Lee en el mapa cada tramo en el color de su envío para saber dónde empieza y termina.
- **Momento de valor y cierre:** guarda el viaje con sus paradas, su orden, su ruta y su tiempo estimado; los pedidos pasan a `asignado` y el viaje queda listo para el operador.

### E02-UJ-2 — Viaje con parada de carga de combustible

- **Protagonista:** el mismo `supervisor`, armando un viaje de reparto que necesita cargar combustible.
- **Recorrido:**
  1. Usa el botón rápido de carga de combustible y elige una de las gasolineras del catálogo, con su pin.
  2. El sistema coloca esa parada al inicio de la secuencia.
  3. El supervisor la mueve a la posición que corresponde; el orden de las paradas de entrega se recalcula.

### E02-UJ-2a — Viaje que carga en un almacén secundario

- **Protagonista:** el `supervisor`, armando un viaje que recoge mercancía en un almacén del catálogo antes de repartir.
- **Recorrido:**
  1. Pulsa `＋ Almacén` dentro del armado; con un solo almacén configurado se agrega directo y con varios elige de la lista con nombre y pin.
  2. La parada entra al inicio del viaje y las horas estimadas de las entregas se corren; una segunda parada de almacén se ordena con el criterio que minimiza el tiempo de viaje.
  3. Si el orden real exige otra cosa, mueve las paradas y el sistema recalcula la ruta.
  4. **Momento de valor y cierre:** el viaje se guarda con las paradas de almacén en su posición, su tiempo de carga en los totales y el corredor recalculado.

### E02-UJ-3 — Viaje unitario y viaje especial solo de combustible

- **Protagonista:** el `supervisor` con un envío que no comparte viaje, o con una salida que solo va a cargar combustible.
- **Recorrido:**
  1. Arma un viaje de una sola parada de entrega.
  2. O arma un viaje especial sin envíos, solo con la parada de carga de combustible.

### E02-UJ-4 — Asignar la tripulación y el vehículo

- **Protagonista:** el `supervisor`, antes de guardar el viaje.
- **Recorrido:**
  1. Elige el operador registrado y el vehículo.
  2. Agrega los ayudantes que lleve el viaje, de cero a cinco, desde los ayudantes registrados.
  3. Guarda el viaje con la tripulación completa y el sistema avisa si el operador ya va en otro viaje.
  4. Si la tripulación se corrige después, el sistema conserva el vehículo y registra autor, hora y valores.

### E02-UJ-5 — Un segundo viaje para la misma unidad

- **Protagonista:** el `supervisor` que ya mandó una unidad y tiene envíos pendientes.
- **Recorrido:**
  1. La unidad vuelve al centro de distribución y el viaje se cierra.
  2. El supervisor arma el siguiente viaje para esa unidad con los envíos que quedan.
  3. El sistema impide tener dos viajes abiertos con la misma unidad.

### E02-UJ-6 — El viaje llega al operador

- **Protagonista:** el `operador` que recibe el viaje en `apps/mobile` (`E03`).
- **Recorrido:**
  1. El supervisor guarda el viaje.
  2. El viaje queda disponible completo: paradas, orden, ruta, hora estimada por parada y datos de entrega.
  3. El operador lo consulta en la app; la consulta sin conexión la resuelve `E03`.

### E02-UJ-7 — Vida del viaje y cancelación solicitada

- **Protagonista:** el `supervisor`, atendiendo sus viajes guardados desde la pestaña de viajes.
- **Recorrido:**
  1. Abre un viaje `asignado` y edita paradas, orden o tripulación hasta que arranca.
  2. Al arrancar, las paradas y el orden se bloquean; solo queda corregir tripulación sin cambiar la unidad.
  3. Antes del arranque puede anular: los pedidos vuelven a `capturado` y la unidad y el operador se liberan.
  4. Si un pedido asignado solicita cancelación, la franja avisa sin recargar; al atenderla retira el pedido, recalcula y pide confirmación antes de guardar.
  5. **Momento de valor y cierre:** la parada que queda sin pedidos se elimina con la ruta recalculada, y el viaje asignado que pasa veinte minutos su hora de salida sin arrancar produce su aviso en el tablero.

```mermaid
flowchart TD
  A["Listado de envíos del día"] --> B["Selecciona envío: ruta y zona"]
  B --> C["Pivote como referencia"]
  C --> D["Agrega envíos: reserva del envío"]
  D --> E["Orden por tiempo desde el centro y regreso"]
  E --> F{"¿Ajusta el orden?"}
  F -->|"Sí"| G["Orden manual y recálculo"]
  F -->|"No"| H{"¿Carga, comida o almacén?"}
  G --> H
  H -->|"Carga"| I["Gasolinera al inicio, reubicable"]
  H -->|"Comida"| J["Una hora en la posición elegida"]
  H -->|"Almacén"| I2["Almacén del catálogo; único al inicio, reubicable"]
  H -->|"Ninguna"| K["Asignar operador, vehículo y ayudantes"]
  I --> K
  I2 --> K
  J --> K
  K --> L{"¿Unidad con viaje abierto u operador ocupado?"}
  L -->|"Unidad"| M["Rechaza y pide otra unidad"]
  L -->|"Operador"| N["Avisa y pide confirmación"]
  L -->|"Libres"| O["Guardar viaje"]
  M --> K
  N --> O
  O --> P["Pedidos a asignado y viaje publicado al operador"]
```

## Requirements

### Listado y agrupación de envíos

- **E02-REQ-01 — Listado de envíos del día:** WHEN el supervisor abre el despacho, el sistema shall listar los envíos pendientes de la fecha con sus pedidos y su pin.
- **E02-REQ-02 — Atrasados en sección aparte:** IF existe un envío pendiente de una fecha anterior, THEN el sistema shall mostrarlo en una sección propia del listado.
- **E02-REQ-03 — Ruta del envío al seleccionarlo:** WHEN el supervisor selecciona un envío, el sistema shall dibujar su ruta desde el centro de distribución hasta el pin.
- **E02-REQ-04 — Sugerencia de parada a 30 m:** WHEN dos pines quedan a 30 m o menos, el sistema shall proponerlos como el mismo envío y exigir la confirmación del supervisor.
- **E02-REQ-05 — Agrupación por punto, no por cliente:** El sistema shall agrupar los pedidos por punto de entrega, nunca por cliente.
- **E02-REQ-06 — Vínculo de entrega conjunta visible:** WHEN un envío tiene vínculo de entrega conjunta, el sistema shall marcarlo en el listado y en el armado.
- **E02-REQ-07 — Color por envío:** El sistema shall pintar cada envío en el mapa con un color de una paleta fija de seis colores, sin ligarlo al cliente.
- **E02-REQ-08 — Parada con dos clientes:** IF una parada reúne envíos de dos clientes, THEN el sistema shall pintarla con el color del primer envío y listar los demás aparte.

### Armado y cálculo de la ruta

- **E02-REQ-09 — Pivote como referencia de orden:** WHEN el supervisor fija un envío como pivote, el sistema shall incluirlo en el viaje y ordenar sin fijarlo como primera parada.
- **E02-REQ-10 — Orden propuesto por tiempo:** WHEN el supervisor arma un viaje, el sistema shall proponer el orden que minimiza el tiempo de viaje desde el centro y de regreso.
- **E02-REQ-11 — Orden manual prevalece:** WHEN el supervisor cambia el orden, el sistema shall conservarlo, incluidos los envíos que agregue después.
- **E02-REQ-12 — Regreso al centro:** WHEN el sistema calcula la ruta planeada, shall incluir el regreso al centro de distribución como última etapa.
- **E02-REQ-13 — Cálculo solo en el backend:** El backend shall calcular el orden, la ruta planeada y el tiempo estimado; el navegador solo los muestra ([INV-11](../../../prd-geokontrol/prd-geokontrol.md#invariants), [INV-13](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E02-REQ-14 — Pines persistidos sin geocodificar:** El sistema shall usar las coordenadas ya guardadas de cada punto de entrega, sin volver a geocodificarlas ([INV-12](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E02-REQ-15 — Ruta planeada guardada aparte:** El sistema shall guardar la ruta planeada del viaje separada de la trayectoria real ([INV-10](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E02-REQ-16 — Corredor de la ruta planeada:** WHEN el sistema guarda la ruta planeada, shall conservar su geometría como corredor de referencia para `E05` y `E08`.
- **E02-REQ-17 — Tiempo estimado del viaje:** WHEN el sistema calcula la ruta planeada, shall sumar la duración de OSRM y el tiempo de servicio de cada parada.
- **E02-REQ-18 — Servicio por parada configurable:** El sistema shall leer el tiempo de servicio por parada de la configuración de la empresa, con quince minutos por defecto.
- **E02-REQ-19 — Hora estimada por parada:** WHEN el sistema guarda la ruta planeada, shall guardar la hora estimada de llegada a cada parada.
- **E02-REQ-20 — Reserva del envío al agregarlo:** WHEN un supervisor agrega un envío al armado, el sistema shall reservarlo para ese viaje.
- **E02-REQ-21 — Envío tomado por otro supervisor:** IF el envío está reservado por otro supervisor, THEN el sistema shall mostrar quién lo tiene y rechazar el guardado.
- **E02-REQ-52 — Plazo de la reserva:** El sistema shall liberar las reservas de un armado tras veinte minutos sin acciones, plazo configurable por empresa.
- **E02-REQ-53 — Armado conservado al expirar:** IF el plazo de la reserva expira, THEN el sistema shall conservar lo armado en pantalla y permitir retomarlo reservando lo libre.
- **E02-REQ-22 — Fallo de ruteo:** IF OSRM no responde, THEN el sistema shall rechazar el guardado con el error de ruteo, sin estimar a mano.

### Vida del viaje

- **E02-REQ-23 — Editable antes del arranque:** WHILE el viaje no ha arrancado, el sistema shall permitir al supervisor cambiar paradas, orden y tripulación.
- **E02-REQ-24 — Arranque del viaje:** WHEN la unidad reporta su primer punto de telemetría o el supervisor registra la salida, el sistema shall marcar el viaje como en curso ([INV-3](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E02-REQ-25 — Bloqueo al arrancar:** WHEN el viaje queda en curso, el sistema shall bloquear la edición de paradas y de orden.
- **E02-REQ-54 — Aviso de viaje sin arrancar:** IF un viaje asignado excede veinte minutos su hora de salida sin arrancar, THEN el sistema shall avisarlo en el tablero sin bloquear la operación.
- **E02-REQ-26 — Corrección de tripulación:** WHILE el viaje no está cerrado, el sistema shall permitir corregir operador y ayudantes sin cambiar el vehículo, con autor, hora y valores ([INV-19](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E02-REQ-27 — Sin corrección tras el cierre:** IF el viaje está cerrado, THEN el sistema shall rechazar la corrección de tripulación.
- **E02-REQ-28 — Pedidos a asignado al guardar:** WHEN el supervisor guarda el viaje, el sistema shall pasar sus pedidos a `asignado` y bloquear su edición en mostrador.
- **E02-REQ-29 — Anulación antes del arranque:** WHEN el supervisor anula un viaje no iniciado, el sistema shall devolver sus pedidos a `capturado`, marcarlo `cancelado` y liberar unidad y operador.
- **E02-REQ-30 — Anulación rechazada tras el arranque:** IF el viaje ya arrancó, THEN el sistema shall rechazar la anulación y remitir al cierre manual.

### Parada de carga de combustible

- **E02-REQ-31 — Gasolineras del catálogo:** WHEN el supervisor usa el botón de carga de combustible, el sistema shall ofrecer las gasolineras del catálogo con su pin.
- **E02-REQ-32 — Alta al inicio y reubicación:** WHEN el supervisor agrega una parada de carga, el sistema shall insertarla al inicio de la secuencia y permitir reubicarla.
- **E02-REQ-33 — Viaje especial solo de carga:** WHEN el supervisor arma un viaje sin envíos, el sistema shall permitir guardarlo con la parada de carga como única parada.

### Parada de comida

- **E02-REQ-34 — Comida agrega una hora:** WHEN el supervisor agrega una parada de comida, el sistema shall sumar una hora al tiempo estimado del viaje.
- **E02-REQ-35 — Comida en la posición elegida:** WHEN el supervisor coloca la parada de comida en la secuencia, el sistema shall correr las horas estimadas de las paradas siguientes.

### Parada de almacén

- **E02-REQ-47 — Almacenes del catálogo:** WHEN el supervisor agrega una parada de almacén, el sistema shall ofrecer los almacenes configurados con su pin y agregar directo cuando solo existe uno.
- **E02-REQ-48 — Sin almacenes configurados:** IF no hay almacenes configurados, THEN el sistema shall deshabilitar la acción de almacén y rechazar coordenadas escritas a mano.
- **E02-REQ-49 — Almacén único al inicio:** WHEN la parada de almacén es la única del viaje, el sistema shall insertarla al inicio de la secuencia y permitir reubicarla.
- **E02-REQ-50 — Varios almacenes por criterio de tiempo:** IF el viaje lleva dos o más paradas de almacén, THEN el sistema shall ordenarlas minimizando el tiempo de viaje, con reorden manual.
- **E02-REQ-51 — Tiempo de carga por almacén:** El sistema shall sumar al tiempo estimado el tiempo de carga del almacén, de treinta minutos por defecto y configurable por almacén.

### Tripulación y disponibilidad

- **E02-REQ-36 — Operador y vehículo obligatorios:** IF el supervisor intenta guardar el viaje sin operador o sin vehículo, THEN el sistema shall rechazar el guardado.
- **E02-REQ-37 — Ayudantes hasta cinco:** El sistema shall permitir asignar de cero a cinco ayudantes del catálogo, que solo exige el nombre.
- **E02-REQ-38 — Un viaje abierto por unidad:** IF la unidad ya tiene un viaje asignado sin arrancar o en curso, THEN el sistema shall rechazar otro viaje para ella.
- **E02-REQ-39 — Siguiente viaje del día:** WHEN el viaje de la unidad se cierra o se anula, el sistema shall permitirle otro viaje el mismo día.
- **E02-REQ-40 — Operador ocupado con confirmación:** IF el operador ya va en otro viaje sin arrancar o en curso, THEN el sistema shall avisar y exigir la confirmación del supervisor.

### Publicación al operador

- **E02-REQ-41 — Viaje publicado al guardar:** WHEN el supervisor guarda el viaje, el sistema shall publicarlo completo para la app del operador.
- **E02-REQ-42 — Viaje completo para el operador:** WHEN el operador descarga el viaje, el backend shall entregar paradas, orden, ruta, horas estimadas y datos de entrega.

### Cancelación solicitada desde mostrador

- **E02-REQ-43 — Aviso al supervisor:** WHEN un pedido asignado pasa a `cancelación solicitada`, el sistema shall avisarlo en el tablero sin recargar la página.
- **E02-REQ-44 — Retiro del pedido con confirmación:** WHEN el supervisor atiende la solicitud, el sistema shall retirar el pedido, recalcular el orden y pedir confirmación antes de guardar.
- **E02-REQ-45 — Pedido retirado a cancelado:** WHEN el supervisor confirma el retiro, el sistema shall pasar el pedido a `cancelado`.
- **E02-REQ-46 — Parada vacía eliminada:** WHEN la cancelación deja una parada sin pedidos, el sistema shall eliminarla y recalcular la ruta.

## Rules, edge cases and failure modes

| Caso | Comportamiento del producto |
|---|---|
| Envío y parada | Un envío agrupa uno o varios pedidos con el mismo pin; al asignarse a un viaje se convierte en una parada con esos pedidos. |
| Entregas conjuntas | El supervisor decide si los envíos vinculados van juntos o separados, según la capacidad de carga; el sistema no agrupa por cliente. |
| Capacidad de carga | No hay peso ni volumen por pedido: el sistema no valida la capacidad y la decisión queda en el supervisor. |
| Diferencia real contra el plan | El viaje casi nunca termina en el tiempo calculado. El plan no se reescribe: `E05` ajusta con el movimiento real y `E08` compara, con el tráfico del día como diferencia esperada. |
| Parada de comida | No es un punto de ruteo: solo reserva una hora en la posición que el supervisor elija. |
| Parada de almacén | Punto de carga con pin del catálogo: única entra al inicio, varias se ordenan minimizando el tiempo; su carga (30 min por defecto, configurable por almacén) entra al total del viaje. |
| Reloj del viaje | La hora de salida planeada la fija el supervisor en el armado (hora actual por defecto, editable antes del arranque); la duración planeada va de esa salida al regreso, la real de la salida real al cierre, y la carga en el centro no entra en ningún cálculo (dueño, 2026-12-09). |
| Tiempo de gasolinera | La parada de gasolinera suma cero minutos de servicio: el PRD solo declara tiempo para comida y almacén. Optimismo declarado; `service_minutes` es por parada y `E04` puede fijarle valor sin migración (dueño, 2026-12-09). |
| Cancelación solicitada en curso | `E02-REQ-46` se cumple completo con el viaje `asignado` (retira, elimina la parada vacía y recalcula); con el viaje `en_curso` se retira y se elimina la parada sin reescribir el plan (dueño, 2026-12-09). |
| Jornada de la unidad | Un viaje abierto a la vez; cada viaje sale y vuelve al centro; un viaje largo puede ocupar el día entero. |
| Estado `cancelado` del viaje | Solo antes del arranque; libera unidad y operador, devuelve los pedidos a `capturado` y queda en el historial. |
| Arranque sin telemetría | Si la unidad sale sin localizador, el supervisor registra la salida y el sistema guarda autor y hora ([INV-3](../../../prd-geokontrol/prd-geokontrol.md#invariants)). |

```mermaid
stateDiagram-v2
  [*] --> asignado : Supervisor guarda el viaje
  asignado --> asignado : Edita paradas, orden o tripulación
  asignado --> cancelado : Anula antes del arranque
  cancelado --> [*] : Pedidos vuelven a capturado
  asignado --> en_curso : Arranque (telemetría o salida registrada)
  en_curso --> en_curso : Corrige tripulación
  en_curso --> cerrado : Cierre en E05
  cerrado --> [*]
```

## Instrumentation

- **Habilitador de `OKR-1`:** esta épica no cronometra al supervisor ni mide banda propia. Deja guardados la ruta planeada, el corredor de referencia, la duración con servicio por parada y la hora estimada de cada parada; `KR-1.1` se lee en `E05` y `E08`, y `KR-1.2` en `E08`.
- **Bitácora de ruteo:** cada cálculo guarda su resultado (`orden propuesto`, `orden manual`, `ruteo no disponible`) con el viaje y la hora; la falla de OSRM abre incidente operativo y bloquea el guardado ([AD-12](../../../arch-spine-geokontrol/arch-spine-geokontrol.md#ad-12--la-captura-del-pin-no-admite-excepciones-de-cobertura), [AD-13](../../../arch-spine-geokontrol/arch-spine-geokontrol.md#ad-13--el-extracto-de-osrm-se-corta-por-instalación-y-se-reconstruye-por-calendario)).
- **Trazabilidad de actos manuales:** la reserva de un envío, el reordenamiento, el alta o retiro de una parada, la anulación del viaje y la corrección de tripulación guardan autor y hora UTC ([AD-14](../../../arch-spine-geokontrol/arch-spine-geokontrol.md#ad-14--sesión-opaca-en-postgresql-y-cuatro-roles-web-separados)).
- **Trazabilidad de la configuración:** el cambio del tiempo de servicio por parada o del plazo de la reserva del armado guarda autor y hora, para que una diferencia contra el plan se pueda explicar después.

## Seams

| Lado externo / épica | Qué cruza | Quién manda | Qué pasa si no está disponible |
|---|---|---|---|
| `E01` — pedidos y pines | Pedidos en `capturado`, puntos verificados, vínculo de entrega conjunta, aviso de `cancelación solicitada`, tiempo estimado capturado con el pin | `E01` entrega pedidos y pines; `E02` asigna, bloquea edición, recalcula el tiempo del viaje y concluye cancelaciones | Sin pedidos pendientes el despacho no tiene nada que armar |
| Administración (`epic-catalogos-operativos`, E09) | Unidades, operadores, ayudantes, catálogo de gasolineras y de almacenes, tiempo de servicio por parada y plazo de la reserva | E09 los mantiene; `E02` solo los consume | Sin catálogo no se puede guardar un viaje completo; sin configuración rigen los quince minutos y los veinte |
| OSRM (red interna) | Orden de paradas, geometría de la ruta y duración de conducción | Backend de Geokontrol ([INV-11](../../../prd-geokontrol/prd-geokontrol.md#invariants), [AD-13](../../../arch-spine-geokontrol/arch-spine-geokontrol.md#ad-13--el-extracto-de-osrm-se-corta-por-instalación-y-se-reconstruye-por-calendario)) | Error de ruteo, sin guardado y sin estimación manual |
| Google Maps Platform | Mapa del despacho, pins de envíos y gasolineras, y ruta dibujada | Google para el mapa; Geokontrol para los puntos ya validados | Sin mapa no se lee la zona; el armado de paradas no puede ubicarse |
| `E03` — app del operador | Paradas, orden, ruta, horas estimadas, datos de entrega, ejecución y cola sin conexión | `E02` publica el viaje; `E03` ejecuta y resuelve el modo sin conexión | El viaje queda `asignado` sin ejecución en campo |
| `E04` — combustible | Parada de carga dentro de la secuencia y el viaje al que pertenece | `E02` la coloca; `E04` captura litros, costo y odómetro | El viaje se arma sin parada de carga |
| `E05` — seguimiento en vivo | Arranque del viaje, posición viva, alertas de corredor y cierre | `E05` reporta el arranque y cierra; `E02` bloquea la edición al arrancar | Sin telemetría el viaje sigue editable y la salida se registra a mano |
| `E08` — planeado contra real | Ruta planeada, corredor de referencia, tiempo estimado y horas por parada | `E02` deja el plan guardado; `E08` compara | Sin plan no hay comparación posible |

## Changes to the parent

- **OQ-1 cerrada (dueño, 2026-12-08):** dos pines a 30 m o menos pertenecen a la misma parada, con confirmación del supervisor. Pasa a la lista de decisiones cerradas y el `Epic map` de `E02` recibe la distancia.
- **OQ-8 parcialmente cerrada (dueño, 2026-12-08):** el tiempo de servicio por parada es de quince minutos por defecto y configurable por empresa. El ancho del corredor sigue abierto para `E05` y `E08`.
- **`INV-21` obsoleta (dueño, 2026-12-08):** cada viaje, incluido el de combustible, sale y vuelve al centro; no hay cadena sin regreso. Se retira del PRD y del ticket de `E02`. Con ella cae la frase "puede encadenarse con otros" del glosario de viaje.
- **Estado nuevo — `cancelado` en Viaje:** el PRD lista `asignado, en curso, cerrado`; `E02` agrega `cancelado` antes del arranque, que libera unidad y operador.
- **Sustantivo nuevo — Envío:** pedido o pedidos con el mismo pin; unidad del listado y parada antes de asignarse.
- **Sustantivo nuevo — Gasolinera:** punto de carga con pin y nombre, en un catálogo propio administrado fuera de `E02`.
- **Sustantivo nuevo — Parada de comida:** pausa de una hora en la secuencia; no es un punto de ruteo y corre las horas estimadas siguientes.
- **Sustantivo ampliado — Tripulación:** operador + vehículo + hasta cinco ayudantes. El PRD debe nombrar al ayudante como atribución del viaje y no como usuario del sistema.
- **Jornada de la unidad:** el PRD debe decir que una unidad hace varios viajes el mismo día, con un viaje abierto a la vez, y que cada viaje empieza y termina en el centro.
- **Corredor de la ruta planeada:** el contrato "Ruta planeada del viaje y corredor de geocercas" de la espina se materializa en `E02` como geometría guardada; las alertas viven en `E05` y la comparación en `E08`.
- **Sustantivo nuevo — Almacén y parada de carga en almacén (dueño, 2026-12-09):** `E02-REQ-47`..`51`; el PRD de la iniciativa agrega el sustantivo y el alta del catálogo (pin, nombre, 30 min configurables por almacén) vive en la épica nueva `epic-catalogos-operativos` (E09), junto con unidades, operadores, ayudantes y gasolineras.
- **Color por envío (dueño, 2026-12-09):** `E02-REQ-07` y `E02-REQ-08` reescritos: paleta fija de hasta seis colores repartida por envío, nunca guardada contra el cliente. Cierra la contradicción marcada por el cierre de UX.
- **OQ-UX-01 cerrada (dueño, 2026-12-09):** el plazo del armado es de veinte minutos de inactividad por defecto, configurable por empresa, como el tiempo de servicio (`E02-REQ-52`, `E02-REQ-53`).
- **OQ-UX-02 cerrada (dueño, 2026-12-09):** `E02` detecta y muestra el aviso del viaje asignado sin arrancar, veinte minutos tras su hora de salida (`E02-REQ-54`); `E05` no crea un chequeo paralelo y conserva las alertas de telemetría.
- **Nota para Sofía (atendida el 2026-12-09):** el ticket de `E02` ya sincroniza estas decisiones: sin catálogo propio, sin secuencia encadenable, con el estado `cancelado`, el corredor de referencia, la parada de comida, la parada de almacén y el aviso de viaje sin arrancar. `E01` le difirió la reorganización posterior a la asignación.

## Chunky story slice map

| Historia | Resultado verificable de punta a punta | Recorridos |
|---|---|---|
| **E02-S1 — Consola de despacho** | El supervisor ve los envíos del día con sus pedidos y su pin, recibe la sugerencia de agrupar pines a 30 m, selecciona un envío y el mapa dibuja su ruta, reconoce el vínculo de entrega conjunta y cada envío lleva su color fijo. | `E02-UJ-1` (1, 5, 6) |
| **E02-S2 — Armado de viaje con ruta y tiempos** | El supervisor arma un viaje desde un pivote, agrega envíos con reserva por supervisor y plazo configurable por empresa, acepta o corrige el orden, marca el vínculo de entrega conjunta en el armado y guarda la ruta planeada con su corredor, su duración, el servicio por parada y la hora estimada de cada parada. | `E02-UJ-1` (2–4, cierre), `E02-UJ-3` (1) |
| **E02-S3 — Tripulación, disponibilidad y publicación** | El supervisor asigna operador, vehículo y hasta cinco ayudantes, el sistema rechaza la unidad con viaje abierto y avisa del operador ocupado; al guardar los pedidos pasan a `asignado` y el viaje queda disponible para el operador. | `E02-UJ-4` (1–3), `E02-UJ-5`, `E02-UJ-6` (1–2) |
| **E02-S4 — Paradas especiales: carga, comida y almacén** | El supervisor agrega una gasolinera del catálogo al inicio de la secuencia, la reubica, reserva una hora de comida donde corresponde, agrega la parada de un almacén (única al inicio; varias, por el criterio de siempre) y guarda un viaje especial solo de carga. | `E02-UJ-2`, `E02-UJ-2a`, `E02-UJ-3` (2) |
| **E02-S5 — Vida del viaje y cancelación** | El supervisor edita el viaje hasta el arranque, lo anula devolviendo pedidos a `capturado`, corrige la tripulación después, concluye una cancelación solicitada con la ruta recalculada y recibe el aviso del viaje que no arrancó. | `E02-UJ-4` (4), `E02-UJ-7` |

### 100% REQ Coverage Matrix

| Requisito / Invariante | Historia dueña |
|---|---|
| `E02-REQ-01` — Listado de envíos del día | `E02-S1` |
| `E02-REQ-02` — Atrasados en sección aparte | `E02-S1` |
| `E02-REQ-03` — Ruta del envío al seleccionarlo | `E02-S1` |
| `E02-REQ-04` — Sugerencia de parada a 30 m | `E02-S1` |
| `E02-REQ-05` — Agrupación por punto, no por cliente | `E02-S1` |
| `E02-REQ-06` — Vínculo de entrega conjunta visible | `E02-S1` (listado) y `E02-S2` (armado) |
| `E02-REQ-07` — Color por envío | `E02-S1` |
| `E02-REQ-08` — Parada con dos clientes | `E02-S1` |
| `E02-REQ-09` — Pivote como referencia de orden | `E02-S2` |
| `E02-REQ-10` — Orden propuesto por tiempo | `E02-S2` |
| `E02-REQ-11` — Orden manual prevalece | `E02-S2` |
| `E02-REQ-12` — Regreso al centro | `E02-S2` |
| `E02-REQ-13` — Cálculo solo en el backend | `E02-S2` |
| `E02-REQ-14` — Pines persistidos sin geocodificar | `E02-S2` |
| `E02-REQ-15` — Ruta planeada guardada aparte | `E02-S2` |
| `E02-REQ-16` — Corredor de la ruta planeada | `E02-S2` |
| `E02-REQ-17` — Tiempo estimado del viaje | `E02-S2` |
| `E02-REQ-18` — Servicio por parada configurable | `E02-S2` |
| `E02-REQ-19` — Hora estimada por parada | `E02-S2` |
| `E02-REQ-20` — Reserva del envío al agregarlo | `E02-S2` |
| `E02-REQ-21` — Envío tomado por otro supervisor | `E02-S2` |
| `E02-REQ-22` — Fallo de ruteo | `E02-S2` |
| `E02-REQ-23` — Editable antes del arranque | `E02-S5` |
| `E02-REQ-24` — Arranque del viaje | `E02-S5` |
| `E02-REQ-25` — Bloqueo al arrancar | `E02-S5` |
| `E02-REQ-26` — Corrección de tripulación | `E02-S5` |
| `E02-REQ-27` — Sin corrección tras el cierre | `E02-S5` |
| `E02-REQ-28` — Pedidos a asignado al guardar | `E02-S3` |
| `E02-REQ-29` — Anulación antes del arranque | `E02-S5` |
| `E02-REQ-30` — Anulación rechazada tras el arranque | `E02-S5` |
| `E02-REQ-31` — Gasolineras del catálogo | `E02-S4` |
| `E02-REQ-32` — Alta al inicio y reubicación | `E02-S4` |
| `E02-REQ-33` — Viaje especial solo de carga | `E02-S4` |
| `E02-REQ-34` — Comida agrega una hora | `E02-S4` |
| `E02-REQ-35` — Comida en la posición elegida | `E02-S4` |
| `E02-REQ-36` — Operador y vehículo obligatorios | `E02-S3` |
| `E02-REQ-37` — Ayudantes hasta cinco | `E02-S3` |
| `E02-REQ-38` — Un viaje abierto por unidad | `E02-S3` |
| `E02-REQ-39` — Siguiente viaje del día | `E02-S3` |
| `E02-REQ-40` — Operador ocupado con confirmación | `E02-S3` |
| `E02-REQ-41` — Viaje publicado al guardar | `E02-S3` |
| `E02-REQ-42` — Viaje completo para el operador | `E02-S3` |
| `E02-REQ-43` — Aviso al supervisor | `E02-S5` |
| `E02-REQ-44` — Retiro del pedido con confirmación | `E02-S5` |
| `E02-REQ-45` — Pedido retirado a cancelado | `E02-S5` |
| `E02-REQ-46` — Parada vacía eliminada | `E02-S5` |
| `E02-REQ-47` — Almacenes del catálogo | `E02-S4` |
| `E02-REQ-48` — Sin almacenes configurados | `E02-S4` |
| `E02-REQ-49` — Almacén único al inicio | `E02-S4` |
| `E02-REQ-50` — Varios almacenes por criterio de tiempo | `E02-S4` |
| `E02-REQ-51` — Tiempo de carga por almacén | `E02-S4` |
| `E02-REQ-52` — Plazo de la reserva | `E02-S2` |
| `E02-REQ-53` — Armado conservado al expirar | `E02-S2` |
| `E02-REQ-54` — Aviso de viaje sin arrancar | `E02-S5` |
| `INV-3` — Aviso de arranque | `E02-S5` |
| `INV-10` — Ruta planeada intacta | `E02-S2` |
| `INV-11` — Ruteo solo por el backend | `E02-S2` |
| `INV-12` — Pin capturado una vez | `E02-S2` |
| `INV-13` — ETA y alertas en el backend | `E02-S2` |
| `INV-15` — Aislamiento por empresa | `E02-S1`..`E02-S5` |
| `INV-19` — Se corrige la persona, no la unidad | `E02-S5` |

Cobertura: 54/54 requisitos y 7/7 invariantes vinculantes con historia dueña.

## Open questions

No quedan preguntas abiertas que bloquean esta épica. Las ocho del borrador se cerraron con el dueño el 2026-12-08, la reconciliación con el cierre de UX cerró cuatro más el 2026-12-09 y la revisión del diseño técnico cerró tres ese mismo día.

| ID | Decisión cerrada |
|---|---|
| E02-OQ-01 | `INV-21` queda obsoleta: cada viaje sale y vuelve al centro. |
| E02-OQ-02 | La comida la coloca el supervisor según el contexto y solo agrega una hora. |
| E02-OQ-03 | Solo el siguiente viaje: la unidad recibe otro cuando el anterior cierra. |
| E02-OQ-04 | Quince minutos por parada, configurables por empresa. |
| E02-OQ-05 | El orden minimiza tiempo de viaje, no distancia. |
| E02-OQ-06 | Ayudante registrado con solo nombre; no se admiten ayudantes fuera del catálogo. |
| E02-OQ-07 | Varios supervisores a la vez, con reserva del envío al agregarlo. |
| E02-OQ-08 | La capacidad de carga la juzga el supervisor; el sistema no la valida. |
| E02-OQ-09 | Color por envío con paleta fija de hasta seis colores; nunca ligado al cliente (dueño, 2026-12-09). |
| E02-OQ-10 | Almacén: parada de carga del catálogo — única al inicio, varias por el criterio de siempre, 30 min por defecto configurables por almacén; el alta vive en `epic-catalogos-operativos` (E09) (dueño, 2026-12-09). |
| E02-OQ-11 | Plazo del armado: veinte minutos de inactividad, configurables por empresa (OQ-UX-01; dueño, 2026-12-09). |
| E02-OQ-12 | Aviso de viaje sin arrancar: `E02` lo detecta y lo muestra veinte minutos tras la hora de salida, sin chequeo paralelo en `E05` (OQ-UX-02; dueño, 2026-12-09). |
| E02-OQ-13 | Reloj del viaje: la hora de salida planeada la fija el supervisor en el armado, con la hora actual por defecto y editable antes del arranque; la duración real se cuenta de la salida real al cierre, nunca desde el guardado (dueño, 2026-12-09). |
| E02-OQ-14 | La parada de gasolinera suma cero minutos de servicio: optimismo declarado, ajustable por parada desde `E04` sin migración (dueño, 2026-12-09). |
| E02-OQ-15 | La cancelación solicitada se concluye con el viaje `asignado` recalculando, y con el viaje `en_curso` sin reescribir el plan (dueño, 2026-12-09). |

Diferido fuera de la épica: el alta y la edición de los catálogos operativos y de los parámetros de empresa del despacho (`epic-catalogos-operativos`, E09), el ancho del corredor y sus alertas (`E05`, `E08`, `OQ-8` del padre) y la cola sin conexión (`E03`, `INV-14`).
