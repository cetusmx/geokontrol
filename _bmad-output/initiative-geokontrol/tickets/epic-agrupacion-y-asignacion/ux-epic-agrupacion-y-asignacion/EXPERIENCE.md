---
name: "E02: Agrupación y asignación"
status: final
updated: "2026-12-28"
sources:
  - "../../../ux-system-geokontrol/DESIGN.md"
  - "../../../ux-system-geokontrol/EXPERIENCE.md"
  - "../epic-agrupacion-y-asignacion.md"
  - "../prd-epic-agrupacion-y-asignacion/prd-epic-agrupacion-y-asignacion.md"
  - "../../../arch-spine-geokontrol/arch-spine-geokontrol.md"
---

# E02: Agrupación y asignación — Contrato de Experiencia (`EXPERIENCE.md`)

> Contrato UX de `E02`. Hereda en solo lectura [DESIGN.md](../../../ux-system-geokontrol/DESIGN.md) y [EXPERIENCE.md](../../../ux-system-geokontrol/EXPERIENCE.md). En caso de conflicto entre prototipos y contratos escritos, prevalecen `DESIGN.md` y este documento.

## Foundation

- **Herencia visual:** `E02` aplica la paleta Cartografía Táctica (Día y Noche), tipografía con `tabular-nums`, bordes `1px` y componentes de [DESIGN.md](../../../ux-system-geokontrol/DESIGN.md) sin crear tokens nuevos.
- **Plataforma:** `E02` corre únicamente en `apps/web`, vista `40%` panel operativo + `60%` mapa, para el rol `supervisor`. El `dueño` ve las mismas superficies en solo lectura, sin botones de armado, guardado ni anulación.
- **Varios supervisores a la vez:** dos supervisores pueden tener el despacho abierto. El sistema nunca muestra la misma acción de armado sobre un envío reservado por otra persona (`E02-REQ-20`, `E02-REQ-21`).
- **Un viaje a la vez:** el armado es un modo explícito con `Salir` y `Guardar viaje`. No existen borradores múltiples abiertos.
- **Reserva con plazo:** cada envío agregado queda reservado a nombre del supervisor. El plazo es de **20 minutos de inactividad** (se reinicia con cada acción real del armado) y se propone como configuración de empresa, junto al tiempo de servicio por parada. Al expirar, las reservas se liberan y lo armado se conserva en pantalla para retomar.
- **Avisos solo por tablero:** la franja superior apila avisos no bloqueantes; ninguno abre modal por sí solo (D-8).
- **Cálculo y pines, solo en el servidor:** el orden, la ruta planeada y el tiempo estimado los calcula `apps/api` y la UI solo los muestra (`E02-REQ-13`, `INV-11`, `INV-13`). Los pines llegan con las coordenadas que se guardaron al capturar el pedido; `E02` nunca vuelve a geocodificar (`E02-REQ-14`, `INV-12`).
- **Alcance no visual:** la publicación del viaje al operador (`E02-REQ-41`, `E02-REQ-42`), la reserva en backend, la bitácora de ruteo y el arranque por telemetría (`E02-REQ-24`) viven en `apps/api`; la UI solo refleja su estado.

## Information Architecture

| Superficie | Ruta de entrada | Rol | Proporción y navegación | Requisitos cubiertos |
|---|---|---|---|---|
| **Despacho: Envíos** | `/despacho` (pestaña 1) | `supervisor` | Barra lateral ocultable, franja de avisos; `40%` listado + `60%` mapa | `E02-REQ-01`..`08` |
| **Despacho: Viajes** | `/despacho` (pestaña 2) | `supervisor`, `dueño` (lectura) | Igual proporción; `detail-drawer` bajo la fila del viaje | `E02-REQ-23`..`30`, `E02-REQ-43`..`46` |
| **Armado de viaje** | Acción `Armar viaje` sobre un envío o `＋ Viaje solo de carga` en `Envíos` | `supervisor` | Modo sobre el panel `40%`; mapa `60%` con la ruta del viaje | `E02-REQ-09`..`22`, `E02-REQ-31`..`42` |
| **Agregar envíos** | `＋ Agregar envío` dentro del armado | `supervisor` | Regreso al listado atenuado con franja del viaje en armado | `E02-REQ-20`, `E02-REQ-21` |
| **Armado expirado** | Vencimiento del plazo de reserva | `supervisor` | Mismo panel con contador en cero y acción `Retomar viaje` | `E02-REQ-20` |
| **Aviso de viaje sin arrancar** | Franja de avisos al pasar la hora de salida | `supervisor` | Aviso no bloqueante que abre el viaje en la pestaña `Viajes` | `E02-REQ-24`, `E02-REQ-25` |

- **Pestañas del panel izquierdo:** `Envíos (n)` y `Viajes (n)`, con conteo, por uniformidad con el mostrador de `E01`.
- **Atrasados:** los envíos pendientes de fechas anteriores se pliegan en una sección propia al final del listado (`E02-REQ-02`).
- **Referencias visuales por superficie:** `Envíos`, `Viajes` y el armado están en [despacho-supervisor.html](mockups/despacho-supervisor.html); las variantes descartadas del armado y la parada de almacén, en [despacho-lofi.html](mockups/despacho-lofi.html).

## Component Patterns

- **Fila de envío (`data-table`):** nombre y folios en `{typography.mono}`, dirección corta, distancia, y etiquetas `n pedidos`, `conjunta`, `30 m`, `reservado`, `en el viaje`. La fila seleccionada se resalta en `{colors.muted}` con contorno `{colors.primary}`.
- **Punto de color por envío:** cada fila lleva el color que ese envío tendrá en el mapa; es el mismo color en el listado, en la secuencia y en el corredor, y no identifica al cliente.
- **Tarjeta de sugerencia de 30 m:** aparece sobre el listado cuando dos pines quedan a 30 m o menos; ofrece `Unir en una parada` y `Mantener separados`, y no agrupa sin confirmación (`E02-REQ-04`, `E02-REQ-05`).
- **Vínculo de entrega conjunta:** se marca en la fila y en el armado; el sistema no agrupa por cliente y la decisión de embarcar juntos queda en el supervisor (`E02-REQ-06`).
- **Color de ruta por envío en el mapa:** cada envío del viaje recibe un color de una **paleta fija de hasta seis colores distinguibles**, asignado al agregarlo y estable mientras dure el armado; el color no se guarda contra el cliente. Una parada con dos clientes toma el color de su primer envío y lista los demás aparte (`E02-REQ-07`, `E02-REQ-08`; decisión del dueño 2026-12-09: el requisito pasa de «color de su cliente» a «color por envío»).
- **Secuencia del armado:** filas `Salida · CD` y `Regreso · CD` fijas en los extremos, paradas numeradas con hora estimada en `tabular-nums`, y paradas especiales (gasolinera, comida) con borde punteado (`E02-REQ-12`, `E02-REQ-32`, `E02-REQ-35`).
- **Contador de reserva:** `status-pill` neutra en la cabecera del armado con el tiempo restante en `{typography.mono}`; en los últimos 3 minutos pasa a `warn` (`E02-REQ-20`).
- **Bloque de tripulación compacto:** una línea con operador, unidad y número de ayudantes, expandible para editar; el aviso de operador ocupado se muestra siempre en la misma línea en `warn` (`E02-REQ-36`, `E02-REQ-37`, `E02-REQ-40`).
- **Totales del armado:** paradas, duración y distancia con `tabular-nums`, más el indicador `orden: propuesto | manual` (`E02-REQ-10`, `E02-REQ-11`, `E02-REQ-17`). La duración incluye el tiempo de servicio por parada, que el sistema lee de la configuración de la empresa con quince minutos por defecto (`E02-REQ-18`), y el tiempo de carga de cada almacén. La hora estimada por parada y la geometría del corredor las guarda el servidor al guardar el viaje (`E02-REQ-16`, `E02-REQ-19`).
- **Franja de avisos:** cancelación solicitada y viaje asignado que pasó su hora de salida entran aquí como avisos no bloqueantes con acción directa (`E02-REQ-43`, `E02-REQ-24`).
- **Detalle de viaje (`detail-drawer`):** debajo de la fila, con tripulación, paradas y horas; muestra las acciones de E02 —`Editar paradas`, `Corregir tripulación` y `Anular viaje`, más `Registrar salida` como cuarta acción— solo cuando el estado lo permite: `Editar paradas`, `Registrar salida` y `Anular viaje` en `asignado`; `Corregir tripulación` en `asignado` y `en_curso` (E05 añade `Cerrar viaje` en `en_curso` y `Excluir del veredicto` en `cerrado`) (`E02-REQ-23`, `E02-REQ-24`, `E02-REQ-26`, `E02-REQ-29`).
- **Píldora de estado del viaje (`status-pill`):** `asignado`, `en curso`, `cerrado`, `cancelado`; añade `sin arrancar` y `sin arrancar · pasó la hora` cuando corresponde.
- **Parada de almacén:** parada de carga en un almacén del catálogo, con pin y nombre, y un tiempo de carga de **30 minutos por defecto, configurable por almacén**. Entra **al inicio del viaje** cuando es la única; con varias, el sistema las ordena con el criterio de minimizar tiempo de viaje y el supervisor puede reordenarlas. El administrador mantiene el catálogo, pudiendo haber varios almacenes; `E02` solo los consume.

## State Patterns

### Matriz de estados de E02

| Estado | Superficie | Comportamiento del sistema |
|---|---|---|
| **Carga inicial** | `/despacho` | Esqueletos en listado y mapa; la barra lateral y la franja de avisos no se bloquean. |
| **Sin envíos del día** | `Envíos` | El panel muestra conteo `0`, explica que no hay pedidos capturados y ofrece `Ver atrasados` si existen. |
| **Sin viajes del día** | `Viajes` | Conteo `0`; el estado vacío remite a `Envíos` e indica que se elija un envío pivote o se use `＋ Viaje solo de carga`; el mapa queda en la vista del centro de distribución. |
| **Envío reservado por mí** | `Envíos` y armado | Etiqueta `en el viaje` y acción `quitar`; el envío sigue contando en los totales del armado. |
| **Envío reservado por otro supervisor** | `Envíos` | Fila atenuada con `Reservado por <nombre> desde HH:MM`, sin acción de agregar (`E02-REQ-21`). |
| **Reserva expirada** | Armado | Franja de aviso `Reserva liberada`, contador en cero, secuencia en gris y `Retomar viaje` / `Descartar`; lo que otro supervisor tomó queda fuera y marcado. |
| **Sin almacén configurado** | Armado | `＋ Almacén` aparece deshabilitado con la nota `Sin almacenes configurados`; el sistema nunca inventa un punto de carga ni permite escribir coordenadas a mano. |
| **Almacén en el viaje** | Armado | Con un solo almacén configurado, la parada se agrega directo al pulsar `＋ Almacén`. Ocupa la primera posición al agregarse, con borde punteado, el pin del almacén y su tiempo de carga de 30 min (configurable); puede moverse y su tiempo se suma a los totales. Con dos o más almacenes en el viaje, el orden sigue el criterio de minimizar tiempo de viaje y se recalcula como cualquier parada. |
| **Reordenando** | Armado | Se deshabilita `Guardar viaje` mientras el backend recalcula; el orden manual se conserva en las altas siguientes (`E02-REQ-11`). |
| **Ruteo no disponible** | Armado | Bloquea el guardado con `Ruteo no disponible: el servicio interno no respondió`, conserva la secuencia y no estima a mano (`E02-REQ-22`, `INV-13`). |
| **Unidad con viaje abierto** | Armado | Rechaza la unidad elegida, explica que ya tiene un viaje sin cerrar y pide otra (`E02-REQ-38`). |
| **Operador ya en otro viaje** | Armado | Aviso en el bloque de tripulación que exige confirmación explícita antes de guardar (`E02-REQ-40`). |
| **Guardado en curso** | Armado | Se deshabilita `Guardar viaje`, la secuencia queda bloqueada y los totales se atenúan (`E02-REQ-28`, `E02-REQ-41`). |
| **Viaje `asignado`** | `Viajes` | Editable en paradas, orden y tripulación; `Registrar salida` y `Anular viaje` disponibles hasta el arranque (`E02-REQ-23`, `E02-REQ-24`, `E02-REQ-29`). |
| **Viaje `en curso`** | `Viajes` | Paradas y orden bloqueados; solo `Corregir tripulación`, que conserva la unidad (`E02-REQ-25`, `E02-REQ-26`, `INV-19`). |
| **Viaje `cerrado`** | `Viajes` | Solo lectura; el sistema rechaza anular y corregir tripulación (`E02-REQ-27`, `E02-REQ-30`). |
| **Viaje `cancelado`** | `Viajes` | Fila atenuada con `anulado HH:MM · pedidos devueltos a capturado` (`E02-REQ-29`). |
| **Viaje asignado que pasó su hora de salida** | Franja de avisos | Aviso no bloqueante `El viaje V-0n no arrancó · salida 09:45` con acción que abre el viaje en la pestaña `Viajes`. |
| **Cancelación solicitada** | Franja + `detail-drawer` | Aviso sin recargar la página; al atender, el pedido se retira, la secuencia se recalcula y se pide confirmación antes de guardar (`E02-REQ-43`..`E02-REQ-46`). |
| **Cancelación solicitada durante el armado** | Armado | Entra en la franja sin interrumpir y marca la parada afectada en la secuencia; el guardado exige retirar o confirmar. |
| **Pérdida de conexión** | `/despacho` | Conserva el armado y el orden; muestra alerta inferior y reintenta sin recargar. |
| **Rol sin permiso** | `/despacho` | El `dueño` ve la pantalla sin acciones de armado ni anulación; un rol sin acceso se redirige a su inicio. |

### Storyboards de transición en pantalla (`Keyframes`)

- **Guardar viaje con recálculo (`K0 -> K1 -> K2`):**
  1. `K0` (Armado listo): secuencia con horas, tripulación completa y `Guardar viaje` habilitado.
  2. `K1` (Calculando y guardando): botón deshabilitado, totales atenuados, mapa con la última ruta y etiqueta `Calculando ruta`.
  3. `K2a` (Guardado): el modo se cierra, el viaje aparece en `Viajes` como `asignado`, los pedidos pasan a `asignado` y la franja confirma `Viaje V-0n guardado · 4 paradas · salida 09:20`.
  4. `K2b` (Falla): permanece en el armado con `Ruteo no disponible`, la secuencia intacta y sin estimación manual (`E02-REQ-22`).
- **Reserva que expira (`K0 -> K1 -> K2`):**
  1. `K0` (Reserva activa): contador en la cabecera, en `warn` durante los últimos 3 minutos.
  2. `K1` (Vencida): contador en `00:00`, secuencia en gris y franja `Reserva liberada`.
  3. `K2` (Retomar): las reservas libres vuelven a nombre del supervisor, las tomadas por otro se marcan y la ruta se recalcula.
- **Operador ocupado (`K0 -> K1 -> K2`):**
  1. `K0` (Se elige un operador en otro viaje): el bloque de tripulación muestra el aviso en `warn`.
  2. `K1` (Se pulsa `Guardar viaje`): el sistema pide confirmación explícita con el viaje en que ya va el operador.
  3. `K2` (Confirma): guarda con autor y hora; (cancela): vuelve al armado sin perder nada (`E02-REQ-40`).

## Interaction Primitives

- **Armar desde un envío:** seleccionar la fila y pulsar `Armar viaje`; el envío entra como pivote y ordena la secuencia sin fijarse como primera parada (`E02-REQ-09`).
- **Reordenar:** arrastrar una fila de la secuencia, o seleccionarla y usar las flechas del teclado; cada cambio recalcula la ruta y marca `orden: manual` (`E02-REQ-11`).
- **Vincular fila y mapa:** pasar el cursor o enfocar una parada resalta su número en el mapa, y tocar un número en el mapa resalta la fila.
- **Agregar envíos:** `＋ Agregar envío` vuelve al listado atenuado con la franja del viaje; cada alta reserva al instante y vuelve al armado.
- **Paradas especiales:** `＋ Gasolinera` inserta la parada de carga al inicio y permite reubicarla; `＋ Comida` inserta una hora en la posición elegida y corre las horas siguientes (`E02-REQ-32`, `E02-REQ-34`, `E02-REQ-35`).
- **Parada de almacén:** `＋ Almacén` agrega la parada de carga del almacén **al inicio del viaje**, después de `Salida · CD`. Con un solo almacén configurado se agrega directo; con varios, se elige de una lista con nombre y pin. La parada no tiene entregas asociadas y no modifica pedidos; su tiempo de carga (30 min por defecto, configurable por almacén) entra en el total del viaje. Con dos o más almacenes en el mismo viaje, el orden lo decide el criterio de minimizar tiempo de viaje y el supervisor puede moverlos.
- **Tabs del panel:** `Envíos` y `Viajes` se cambian con clic o con `Enter` sobre la pestaña enfocada.
- **Atender un aviso:** la franja ofrece la acción `Atender` que abre el viaje o el pedido implicado, sin modal intermedio (D-8).

## Key Flows

`E02-UJ-1`..`E02-UJ-6` conservan la numeración y el nombre del PRD. `E02-UJ-2a` (parada de almacén) y `E02-UJ-7` (vida del viaje y cancelación solicitada) son extensiones de esta épica UX: la primera porque el PRD no contempla el almacén, la segunda porque el PRD reparte esos pasos entre sus requisitos de `E02-S5` sin darles jornada propia. Al refinar, Sofia puede absorberlas o renumerarlas.

### E02-UJ-1 — El supervisor arma un viaje de varios envíos

1. El supervisor abre `/despacho` en la pestaña `Envíos` y ve los envíos del día con sus pedidos y su pin (`E02-REQ-01`).
2. Selecciona el envío de `Materiales Pérez`; el mapa dibuja su ruta desde el centro de distribución (`E02-REQ-03`).
3. Pulsa `Armar viaje`: el envío entra como pivote y el sistema propone el orden que minimiza tiempo de viaje (`E02-REQ-09`, `E02-REQ-10`).
4. Agrega envíos desde el listado atenuado; cada alta reserva el envío a su nombre y recalcula (`E02-REQ-20`).
5. Reordena a mano una parada; el sistema conserva ese orden en las altas siguientes y vuelve a pedir la ruta (`E02-REQ-11`).
6. **Clímax:** pulsa `Guardar viaje`; el sistema guarda la ruta planeada con su corredor, duración y hora estimada por parada, y los pedidos pasan a `asignado` (`E02-REQ-15`..`19`, `E02-REQ-28`).
7. **Actualización:** el viaje aparece en `Viajes` como `asignado` y queda publicado al operador (`E02-REQ-41`, `E02-REQ-42`).
- **Rutas de fallo:** si el envío lo tomó otro supervisor, la fila aparece reservada y el guardado se rechaza con el nombre del dueño de la reserva (`E02-REQ-21`). Si OSRM no responde, el armado se conserva y el guardado se bloquea (`E02-REQ-22`).

### E02-UJ-2 — Viaje con parada de carga de combustible

1. Dentro del armado, pulsa `＋ Gasolinera` y elige del catálogo con su pin (`E02-REQ-31`).
2. El sistema coloca la parada al inicio de la secuencia (`E02-REQ-32`).
3. El supervisor la arrastra a su posición; las horas de las paradas siguientes se recalculan (`E02-REQ-35`).

### E02-UJ-2a — Viaje que carga en un almacén secundario

1. Dentro del armado, el supervisor pulsa `＋ Almacén`.
2. Si hay un solo almacén configurado, el sistema lo agrega directo; si hay varios, el supervisor elige de la lista con nombre y pin (usuario, 2026-12-09).
3. La parada entra **al inicio del viaje**, después de `Salida · CD`, y las horas estimadas de las entregas se corren. Si agrega una segunda parada de almacén, el sistema ordena ambas con el criterio de minimizar tiempo de viaje.
4. Si el orden real exige otra cosa, el supervisor mueve las paradas; el sistema recalcula la ruta.
5. **Clímax:** el viaje se guarda con las paradas de almacén en su posición, su tiempo de carga en los totales y el corredor recalculado.
- **Ruta de fallo:** sin almacenes configurados, `＋ Almacén` está deshabilitado con `Sin almacenes configurados`; el sistema no admite coordenadas escritas a mano.

### E02-UJ-3 — Viaje unitario y viaje especial solo de combustible
1. Arma un viaje con una sola parada de entrega y guarda normalmente.
2. O pulsa `＋ Viaje solo de carga` en `Envíos`, agrega la gasolinera con `＋ Gasolinera` y guarda con ella como única parada (`E02-REQ-33`).

### E02-UJ-4 — Asignar la tripulación y el vehículo

1. En el bloque de tripulación elige operador y vehículo, y agrega de cero a cinco ayudantes del catálogo (`E02-REQ-36`, `E02-REQ-37`).
2. Si el operador ya va en otro viaje, el bloque lo avisa y el guardado pide confirmación (`E02-REQ-40`).
3. **Clímax:** guarda; el viaje queda con tripulación completa y unidad asignada.
4. Si corrige después, la unidad no cambia y el sistema registra autor, hora y valores (`E02-REQ-26`, `INV-19`).

### E02-UJ-5 — Un segundo viaje para la misma unidad

1. La unidad regresa, el viaje se cierra y la unidad queda libre (`E02-REQ-39`).
2. El supervisor arma el siguiente viaje con los envíos que quedan; la misma unidad ya se puede elegir (`E02-REQ-38`).
3. Si la unidad aún tiene viaje abierto, el sistema la rechaza y pide otra (`E02-REQ-38`).

### E02-UJ-6 — El viaje llega al operador

1. Al guardar, el viaje queda publicado completo para `apps/mobile` (`E02-REQ-41`, `E02-REQ-42`).
2. La consulta sin conexión y la ejecución en campo pertenecen a `E03`.

### E02-UJ-7 — Vida del viaje y cancelación solicitada

1. En `Viajes`, el supervisor abre el `detail-drawer` de un viaje `asignado` y edita paradas u orden hasta que arranque (`E02-REQ-23`).
2. Si pulsa `Registrar salida` en el drawer o la unidad reporta su primer punto de telemetría, el viaje pasa a `en_curso`: las paradas y el orden se bloquean y solo queda `Corregir tripulación` de E02 (más las acciones de cierre de E05, como `Cerrar viaje`) (`E02-REQ-24`, `E02-REQ-25`, `E02-REQ-26`).
3. Antes del arranque puede anular: los pedidos vuelven a `capturado` y la unidad y el operador se liberan (`E02-REQ-29`).
4. Si llega una cancelación solicitada, la franja avisa sin recargar; al atenderla retira el pedido, recalcula y pide confirmación antes de guardar (`E02-REQ-43`, `E02-REQ-44`). Al confirmar, el pedido pasa a `cancelado` (`E02-REQ-45`).
5. **Clímax:** si la parada queda sin pedidos, el sistema la elimina y recalcula la ruta (`E02-REQ-46`).

## Microcopy and Accessibility

### Ejemplos de tono operativo en E02

| Sí (usar) | No (evitar) |
|---|---|
| `"Reserva liberada: el armado estuvo 20 min sin actividad"` | `"Sesión de armado expirada por timeout"` |
| `"Reservado por Ana desde 09:12"` | `"Envío bloqueado por otro usuario"` |
| `"La unidad 07 ya tiene un viaje sin cerrar"` | `"Error 409: unidad ocupada"` |
| `"Luis Ramírez ya va en el viaje V-08"` | `"Operador duplicado"` |
| `"Ruteo no disponible: el servicio interno no respondió"` | `"No se pudo calcular la ruta, intenta más tarde"` |
| `"El viaje V-08 no arrancó · salida 09:45"` | `"Viaje retrasado"` |
| `"Sin almacenes configurados: pide al administrador dar de alta el almacén"` | `"No hay puntos de carga disponibles"` |
| `"Almacén Norte · carga · 30 min"` | `"Parada de carga (almacén)"` |

### Accesibilidad y teclado

- Filas, pestañas, paradas de la secuencia y botones de la franja mantienen `focus-ring` visible de `2px` en `{colors.focus-ring}`.
- Reordenar es posible sin ratón: seleccionar la parada y usar las flechas del teclado, con aviso de la nueva posición al lector de pantalla.
- Horas, distancias y conteos usan `tabular-nums`; folios, unidades y viajes usan `{typography.mono}`.
- El contador de reserva no depende solo del color: muestra el tiempo en texto y anuncia el cambio a aviso en los últimos 3 minutos.
- Los avisos de la franja se anuncian como región viva sin mover el foco del armado.

## Visual References

Prototipos aprobados por el usuario el 2026-12-09. Son la referencia de apariencia; este documento es la referencia de comportamiento.

- [Despacho del supervisor — prototipo con estilo](mockups/despacho-supervisor.html): cinco estados conmutables (Envíos, Armado, Agregar envíos, Viajes, Reserva expirada), Modo Día y Noche, barra lateral ocultable y la paleta fija por envío en el mapa. Construido sobre la paleta **Cartografía Táctica** de `DESIGN.md` sin tokens nuevos.
- [Despacho del supervisor — boceto lo-fi](mockups/despacho-lofi.html): siete vistas de jerarquía y flujo, incluidas las dos variantes de armado (`A` dentro del panel del `40%`, elegida; `B` tira horizontal, descartada) y la parada de almacén.
- **Qué se toma de cada uno:** del lo-fi, la estructura y las decisiones descartadas; del prototipo con estilo, densidad, tipografía, color y microcopy. Los datos y horas de ambos son de ejemplo y no salen de OSRM.
- **Delta visual pendiente de adopción:** la paleta de seis colores por envío no vive todavía en `DESIGN.md`; ver [mockups/despacho-supervisor.html](mockups/despacho-supervisor.html) y la sección de impacto del [documento de corrida](ux-epic-agrupacion-y-asignacion.md#system-impact-and-deferred).
- **Enmienda de la historia 2.5 sobre los prototipos:** el botón `＋ Nuevo viaje` que aún muestran los mockups queda superado por `Registrar salida` en el drawer y por `＋ Viaje solo de carga` en `Envíos`; prevalece este documento y los mockups son referencia de apariencia.
