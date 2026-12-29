---
title: "E02: Agrupación y asignación — Epic UX Design"
template: ux-epic
label: "Epic UX Design"
version: 1.1.0
category: ux-product
status: final
created: "2026-12-09"
updated: "2026-12-28"
sources:
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/epic-agrupacion-y-asignacion.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/prd-epic-agrupacion-y-asignacion/prd-epic-agrupacion-y-asignacion.md"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
---

# E02: Agrupación y asignación — Epic UX Design

## Table of Contents

- [Context and inherited system](#context-and-inherited-system) — herencia de `DESIGN.md`, audiencias y reglas de armado
- [Screens and IA](#screens-and-ia) — pestañas `Envíos | Viajes`, modo de armado y cobertura de `E02-REQ-01`..`46`
- [Flows and journeys](#flows-and-journeys) — resumen de `E02-UJ-1`..`7` enlazado a `EXPERIENCE.md#key-flows`
- [States and edge cases](#states-and-edge-cases) — matriz de estados, reserva expirada y storyboards
- [Component and visual deltas](#component-and-visual-deltas) — deltas sobre `data-table`, `detail-drawer` y `status-pill`
- [Microcopy and accessibility](#microcopy-and-accessibility) — tono operativo, contador anunciado y teclado
- [Mockups and visual references](#mockups-and-visual-references) — prototipos promovidos y descartes
- [System impact and deferred](#system-impact-and-deferred) — paleta por envío, almacén de carga y aviso de viaje sin arrancar
- [Open questions](#open-questions) — preguntas abiertas para Sofia y el dueño

## Context and inherited system

- **Documentos rectores:** [Ticket E02](../epic-agrupacion-y-asignacion.md) · [PRD de E02](../prd-epic-agrupacion-y-asignacion/prd-epic-agrupacion-y-asignacion.md) · [Sistema UX padre](../../../ux-system-geokontrol/EXPERIENCE.md) · [Espina de arquitectura](../../../arch-spine-geokontrol/arch-spine-geokontrol.md).
- **Contrato de experiencia de la épica:** [EXPERIENCE.md](EXPERIENCE.md) — fuente canónica para las historias `E02-S1`..`S5` y para `bmad-build`.
- **Herencia visual (`DESIGN.md` omitido):** la épica hereda en solo lectura la paleta **Cartografía Táctica** (Modo Día y Noche), la proporción `40% / 60%`, `tabular-nums` y los componentes de [DESIGN.md](../../../ux-system-geokontrol/DESIGN.md). No introduce tokens nuevos; el único delta visual candidato es la paleta fija por envío en el mapa, registrado en [System impact and deferred](#system-impact-and-deferred).
- **Lo que ya está resuelto aguas arriba:**
  - `Supervisor` trabaja en `apps/web` con barra lateral ocultable (`205px`), franja de avisos y `40%` panel + `60%` mapa.
  - El patrón Maestro-Detalle, el `pin-result-card` y el tono operativo vienen del mostrador de `E01`.
  - Los pines llegan verificados: `E02` no geocodifica ni estima a mano cuando OSRM falla (`INV-12`, `INV-13`).
- **Punto de partida en el código:** no existe módulo de despacho; `apps/web` tiene mostrador, login y administración.
- **Audiencias (usuario, 2026-12-09):** el `supervisor` opera; un **segundo supervisor** en otro turno puede tener la misma pantalla abierta; el `dueño` la consulta en solo lectura, sin ninguna acción de armado, guardado ni anulación.
- **Decisión de flujo (usuario, 2026-12-09):** se arma **un viaje a la vez**; el armado es un modo explícito con `Salir` y `Guardar viaje`, no una colección de borradores.
- **Método de trabajo (usuario, 2026-12-09):** primero **bocetos lo-fi** de jerarquía y flujo; el estilo se aplica después sobre lo aprobado.

## Screens and IA

Superficies definidas en [EXPERIENCE.md#information-architecture](EXPERIENCE.md#information-architecture):

| Superficie | Llegada | Propósito | Requisitos cubiertos |
|---|---|---|---|
| **Despacho: Envíos** (`/despacho`, pestaña 1) | Inicio de `supervisor` | Listado por punto con atrasados plegados, sugerencia de 30 m, vínculo de entrega conjunta y ruta del envío seleccionado | `E02-REQ-01`..`08` |
| **Despacho: Viajes** (pestaña 2) | Pestaña del panel izquierdo | Viajes del día con `detail-drawer`: editar paradas, registrar salida, corregir tripulación, anular, atender cancelaciones | `E02-REQ-23`..`30`, `E02-REQ-43`..`46` |
| **Armado de viaje** | `Armar viaje` sobre un envío, o `＋ Viaje solo de carga` en `Envíos` | Modo sobre el panel `40%`: pivote, secuencia con horas, tripulación compacta, totales | `E02-REQ-09`..`22`, `E02-REQ-31`..`42` |
| **Agregar envíos** | `＋ Agregar envío` | Listado atenuado con franja del viaje en armado y reserva al instante | `E02-REQ-20`, `E02-REQ-21` |
| **Armado expirado** | Vencimiento del plazo de reserva | Lo armado se conserva; `Retomar viaje` reserva lo libre y marca lo tomado | `E02-REQ-20` |

- **Requisitos no visuales:** publicación del viaje al operador (`E02-REQ-41`, `E02-REQ-42`), reserva y bitácora de ruteo en backend, y arranque por telemetría (`E02-REQ-24`) viven en `apps/api`; la UI solo refleja el estado.

### Decisiones de interacción (usuario, 2026-12-09)

- **Armado A, dentro del panel del `40%`:** secuencia vertical `Salida · CD → paradas → Regreso · CD` con hora estimada por parada; el mapa del `60%` dibuja la ruta del viaje. Se descarta la tira horizontal a todo el ancho.
- **Tripulación como bloque fijo compacto:** una línea con operador, unidad y ayudantes más el aviso de operador ocupado; se expande para editar. La secuencia hace scroll y la tripulación con los totales queda siempre a la vista.
- **Agregar envíos:** vuelve al listado atenuado con franja oscura del viaje en armado y botón `Volver al armado`; los envíos reservados por otro supervisor se muestran bloqueados con nombre y hora.
- **Envíos y viajes comparten pantalla:** pestañas `Envíos (n) | Viajes (n)` con conteo, por uniformidad con el mostrador de `E01`.
- **Aviso de cancelación solicitada:** no bloqueante; entra en la franja y marca la parada afectada dentro de la secuencia, sin interrumpir el armado.
- **Límite del armado (usuario, 2026-12-09):** **20 minutos de inactividad** (el reloj se reinicia con cada acción real), propuesto como configuración de empresa. Al expirar se liberan los envíos, lo armado se conserva y se retoma con una acción.
- **Aviso de viaje sin arrancar (usuario, 2026-12-09):** un viaje `asignado` que pasa su hora de salida sin arrancar entra como aviso no bloqueante en la franja, para no dejar la unidad trabada todo el día.
- **Almacén de carga (usuario, 2026-12-09):** la épica suma un **punto fijo de carga adicional**: un almacén secundario que el administrador configura, pudiendo haber varios. El supervisor lo agrega como parada y por defecto entra **al inicio del viaje**; con un solo almacén configurado se agrega directo y no se pregunta. Se reubica igual que la gasolinera. La configuración del catálogo de almacenes no pertenece a `E02`: solo los consume.
- **Parada de almacén: tiempo y orden (usuario, 2026-12-09):** el tiempo de carga es de **30 minutos por defecto, configurable por almacén en administración**. Un viaje **admite más de una parada de almacén**: con varias, el orden se resuelve con el mismo criterio de siempre (minimizar tiempo de viaje, ajustable a mano); con **una sola**, se coloca al inicio porque lo más probable es que la mercancía salga de ese almacén.
- **Color de ruta (usuario, 2026-12-09):** los colores del mapa **no se ligan al cliente**. Se usa una paleta fija de colores visualmente distinguibles que se reparte por envío dentro del viaje, para que el supervisor siga cada tramo. **Source conflict:** `E02-REQ-07` y `E02-REQ-08` hablan del «color de su cliente»; el requisito debe reescribirse como color por envío. Se registra para Sofia.
- **Prototipo con estilo (usuario, 2026-12-09):** las cinco superficies van en un solo archivo interactivo.

## Flows and journeys

Los recorridos completos, con protagonista, pasos, clímax y ramas de fallo, viven en [EXPERIENCE.md#key-flows](EXPERIENCE.md#key-flows):

- `E02-UJ-1`: del listado al viaje guardado — pivote, altas con reserva, orden propuesto y manual, ruta planeada con corredor y horas por parada (`E02-REQ-01`..`22`, `E02-REQ-28`).
- `E02-UJ-2`, `E02-UJ-2a` y `E02-UJ-3`: gasolinera al inicio y reubicable, comida de una hora, viaje unitario, viaje especial solo de carga y parada de carga en almacén (`E02-REQ-31`..`35`).
- `E02-UJ-4`: tripulación con operador, vehículo y hasta cinco ayudantes; corrección posterior sin cambiar la unidad (`E02-REQ-36`..`40`, `E02-REQ-26`, `INV-19`).
- `E02-UJ-5`: segundo viaje de la misma unidad tras el cierre (`E02-REQ-38`, `E02-REQ-39`).
- `E02-UJ-6`: publicación completa del viaje al operador (`E02-REQ-41`, `E02-REQ-42`).
- `E02-UJ-7`: vida del viaje, anulación antes del arranque, bloqueo al arrancar y cancelación solicitada con recálculo (`E02-REQ-23`..`30`, `E02-REQ-43`..`46`).

## States and edge cases

Matriz completa, storyboards `K0 -> K1 -> K2` y estados de reserva documentados en [EXPERIENCE.md#state-patterns](EXPERIENCE.md#state-patterns):

- **Reserva:** activa, expirada, y tomada por otro supervisor con nombre y hora.
- **Ruteo:** recálculo en curso, `Ruteo no disponible` que bloquea el guardado sin estimar a mano, y falla de red que conserva el armado.
- **Disponibilidad:** unidad con viaje abierto y operador ya ocupado con confirmación explícita.
- **Vida del viaje:** `asignado` editable, `en curso` con paradas bloqueadas, `cerrado` en solo lectura, `cancelado` que devuelve pedidos a `capturado`.
- **Operación:** listado vacío, atrasados, cancelación solicitada a mitad del armado y viaje asignado que pasó su hora de salida.
- **Permisos:** el `dueño` ve todo sin acciones; un rol sin acceso se redirige a su inicio.

## Component and visual deltas

Sin tokens nuevos en `DESIGN.md`; los comportamientos de `E02` sobre componentes heredados están en [EXPERIENCE.md#component-patterns](EXPERIENCE.md#component-patterns):

- **Secuencia del armado:** paradas numeradas con hora en `tabular-nums`, `Salida · CD` y `Regreso · CD` fijas, paradas especiales con borde punteado.
- **Contador de reserva:** `status-pill` neutra con tiempo en mono que pasa a `warn` en los últimos 3 minutos.
- **Bloque de tripulación compacto:** una línea expandible con el aviso de operador ocupado siempre visible.
- **Totales con origen del orden:** `orden: propuesto | manual` junto a paradas, duración y distancia.
- **Píldoras de estado del viaje:** `asignado`, `en curso`, `cerrado`, `cancelado`, más `sin arrancar` y `sin arrancar · pasó la hora`.
- **Paleta por envío en el mapa:** seis colores fijos que se reparten por envío y nunca se guardan contra el cliente; pendiente de adopción en el sistema padre (ver siguiente sección).

## Microcopy and accessibility

Reglas en [EXPERIENCE.md#microcopy-and-accessibility](EXPERIENCE.md#microcopy-and-accessibility): reserva, ocupación y ruteo se explican con el hecho y el remedio, nunca con códigos; el contador de reserva se anuncia en texto y no solo por color; reordenar funciona con teclado y anuncia la nueva posición; horas y distancias en `tabular-nums`, folios y viajes en mono.

## Mockups and visual references

Dos prototipos aprobados por el usuario el 2026-12-09; el lo-fi fija la jerarquía y el con estilo fija la apariencia.

- **Boceto lo-fi aprobado:** [despacho-lofi.html](mockups/despacho-lofi.html) — siete vistas: despacho, armado A y B (B descartada), agregando envíos, viajes, reserva expirada y parada de almacén. Fija jerarquía y flujo, no estilo.
- **Prototipo con estilo aprobado:** [despacho-supervisor.html](mockups/despacho-supervisor.html) — cinco estados conmutables sobre la paleta Cartografía Táctica con Modo Día y Noche, barra lateral ocultable, pestañas `Envíos | Viajes`, paleta fija por envío en el mapa y el contador de reserva. Es la referencia visual para construir `E02-S1` y `E02-S2`.
- **Convención de los prototipos:** los datos son de ejemplo y las horas se calcularon a mano; el prototipo no llama a OSRM. Lo que un lector debe tomar como contrato es la jerarquía, los estados y el microcopy de [EXPERIENCE.md](EXPERIENCE.md), no los números.

## System impact and deferred

Lo que `E02` necesita del sistema padre o de otra épica, y lo que se dejó fuera a propósito.

- **Paleta fija por envío en el mapa — candidata a `ux-system-geokontrol`:** `DESIGN.md` solo define `{colors.primary}` (ruta planeada), `{colors.accent}` (trayectoria real) y `{colors.route-deviation}` (desvío), insuficientes para seguir varios envíos en un mismo viaje. El prototipo usa seis colores distinguibles entre sí y de esos tres, con variante propia de Modo Noche; mientras el sistema padre no los adopte, viven como delta local de `E02` en [EXPERIENCE.md](EXPERIENCE.md).
- **Contradicción con `E02-REQ-07` y `E02-REQ-08` — para Sofia antes de `E02-S1`:** ambos requisitos dicen «color de su cliente». La decisión del dueño (2026-12-09) es color **por envío** con paleta fija, nunca guardado contra el cliente. El requisito debe reescribirse; el diseño ya está construido sobre la decisión, no sobre el texto actual.
- **Almacén de carga — cambio de alcance, para Sofia y John antes de `E02-S4`:** el PRD no tiene el sustantivo `Almacén` ni requisito de parada de carga. Hace falta un requisito nuevo en `E02` (agregar la parada, insertarla al inicio por defecto, reubicarla, 30 min configurables por almacén), el sustantivo con su catálogo y una superficie de administración para darlos de alta con pin, nombre y tiempo de carga. La administración de catálogos no está en `E02`, así que la superficie pertenece al módulo de administración (`E01`) salvo que Sofia decida otra cosa.
- **Aviso de viaje sin arrancar — costura con `E05`:** nace en `E02` como estado de la franja, pero lo dispara el estado `asignado` sin primer punto de telemetría; `E05` es quien lo detecta. Debe quedar declarada la frontera antes de construir `E05` (ver `OQ-UX-02`).
- **Diferido a otras épicas:** mapa en vivo del viaje en curso y ajuste de ETA por movimiento real (`E05`), comparación de ruta planeada contra real (`E08`), cola sin conexión del teléfono (`E03`), edición de pedidos en el armado (solo se agregan y se quitan del viaje, no se editan pedidos).

## Open questions

Ninguna bloquea el contrato de experiencia: el diseño ya está construido sobre las decisiones del dueño. Lo que queda son confirmaciones de alcance que pertenecen a Sofia, John y el arquitecto.

- **OQ-UX-01 — Plazo del armado como configuración de empresa (dueño, antes de `E02-S2`):** se fijaron 20 minutos de inactividad; falta confirmar que sea configurable por empresa, como el tiempo de servicio por parada, y no una constante del código. Si se vuelve constante, no cambia nada en pantalla: el contador ya es genérico.
- **OQ-UX-02 — Aviso de viaje asignado sin arrancar (dueño + arquitecto, antes de `E05`):** aprobado como aviso no bloqueante; queda declarar de quién es la responsabilidad (`E02` lo muestra, `E05` lo detecta) y desde cuántos minutos de retraso se dispara.
- **OQ-UX-04 — Requisito y administración del almacén (Sofia y John, antes de refinar `E02-S4`):** no existe requisito en el PRD para la parada de almacén ni superficie de administración del catálogo. Deben agregar el requisito, el sustantivo `Almacén` y decidir en qué épica vive el alta de almacenes con pin, nombre y tiempo de carga. La superficie existe ya en el de-para visual de esta épica; construirla sin requisito deja la historia `E02-S4` sin criterio de aceptación.

**Cerradas en esta corrida:** `OQ-UX-03` (tiempo y orden de la parada de almacén, respondida por el dueño el 2026-12-09: 30 min por defecto configurables por almacén, varias paradas admitidas con el criterio de siempre, una sola va al inicio, un solo almacén configurado se agrega directo).
