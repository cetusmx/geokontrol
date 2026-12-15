---
title: "E04: Combustible — Epic PRD"
template: prd-epic
label: "Epic PRD"
version: 1.3.0
description: "One capability's requirements, with or without a parent PRD: journeys, EARS requirements, rules, measures."
not_for: "Work with several capabilities, which needs its outcomes and epic map first (`prd`); a hobby project, or an idea to try before committing (`prototype-plan`); a single story, which is a story ticket from Sofia (`bmad-agent-po`); a regulated or contracted baseline (`srs`)."
agents: [bmad-agent-pm]
facilitation_order: [context, invariants, journeys-and-flows, rules-edge-cases-and-failure-modes, requirements, instrumentation, seams, product-specifics, changes-to-the-parent, chunky-story-slice-map, open-questions]
guidance: C:/Users/rodro/Documents/workspace/Proyectos-Spec-Driven/BMAD/Geokontrol/.agents/skills/bmod-method/doc-templates/guidance-method.md
rubric: C:/Users/rodro/Documents/workspace/Proyectos-Spec-Driven/BMAD/Geokontrol/.agents/skills/bmod-method/doc-templates/rubric-planning.md
lint: uv run "{project-root}/_bmad/method/scripts/spec_lint.py" "{doc}"
status: final
created: "2026-12-14"
updated: "2026-12-14"
view: offer
mode: freeform
sources:
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md (E04, CAP-6, UJ-1 pasos 4 y 7, UJ-2, INV-7, INV-9, INV-15, INV-18, KR-2.1, glosario)"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md (entidades, AD-2, AD-6)"
  - "_bmad-output/initiative-geokontrol/initiative-geokontrol.md (decisiones del 2026-12-14 sobre OQ-11)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md (telemetría y veredicto de continuidad)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/prd-epic-agrupacion-y-asignacion/prd-epic-agrupacion-y-asignacion.md (parada de gasolinera y viaje solo de carga)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/epic-catalogos-operativos.md (catálogo de unidades y referencia aparcada)"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md"
  - "infra/migrations/202612090001_dispatch_catalogs.sql, 202612090003_dispatch_trips.sql y 202612110010_trip_verdicts.sql"
  - "Respuestas del dueño a E04-OQ-01..07 (2026-12-14, conversación de refinamiento)"
---

# E04: Combustible — Epic PRD

## Table of Contents

- [Context](#context) — objetivo, `CAP-6`, `OKR-2 / KR-2.1`, decisiones asentadas y alcance
- [Invariants](#invariants) — invariantes del padre que obligan esta épica
- [Journeys and flows](#journeys-and-flows) — cuatro recorridos entre supervisor, dueño y administrador
- [Rules, edge cases and failure modes](#rules-edge-cases-and-failure-modes) — bordes y estados del tramo
- [Requirements](#requirements) — 75 requisitos atómicos en sintaxis EARS
- [Instrumentation](#instrumentation) — qué deja la épica para `KR-2.1`, `E06` y `E08`
- [Seams](#seams) — costuras con `E02`, `E05`, OSRM, `E09`, `E06`, `E08` y los roles web
- [Product specifics](#product-specifics) — no aplica
- [Changes to the parent](#changes-to-the-parent) — cambios aplicados al PRD padre y deltas pendientes
- [Chunky story slice map](#chunky-story-slice-map) — cuatro historias y matriz de cobertura
- [Open questions](#open-questions) — siete decisiones cerradas y lo diferido fuera de la épica

## Context

- **Documento padre:** [PRD de la iniciativa](../../../prd-geokontrol/prd-geokontrol.md) · [Ticket de la épica](../epic-combustible.md) · [Espina de arquitectura](../../../arch-spine-geokontrol/arch-spine-geokontrol.md) · [Sistema UX](../../../ux-system-geokontrol/EXPERIENCE.md).
- **Objetivo de la épica:** registrar la salida a cargar combustible como viaje sin entregas de `E02`, capturar las cargas de la unidad de forma independiente del viaje, cerrar tramos de llena a llena con parciales acumuladas y atribuir litros y costo a cada viaje como reparto en proporción a los kilómetros de telemetría, comparados contra el rendimiento de referencia de la unidad.
- **Capacidad cubierta:** Atribución de combustible por tramo y por viaje ([CAP-6](../../../prd-geokontrol/prd-geokontrol.md#capabilities-matrix)).
- **OKR que mueve:** [OKR-2 / KR-2.1](../../../prd-geokontrol/prd-geokontrol.md#okrs) — «Comparación mensual de consumo por unidad contra su referencia sin trabajo manual»: `Passable` una unidad, un mes; `Good` todas las unidades con rastreador; `Excellent` todas las unidades, todos los meses, con atribución por viaje. `E04` apunta al sustrato de `Excellent`: todas las unidades con referencia comparables sin trabajo manual y todos los viajes con atribución. La medición mensual y la banda son de `E06`; `E04` no se autoaprueba la métrica (`E04-OQ-07`).
- **Invariantes vinculantes:** consumo como reparto ([INV-7](../../../prd-geokontrol/prd-geokontrol.md#invariants)), métrica incompleta marcada ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)), aislamiento por empresa ([INV-15](../../../prd-geokontrol/prd-geokontrol.md#invariants)) y sin fechas retroactivas ([INV-18](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **Decisiones asentadas con el dueño (2026-12-14; E04-OQ-01..07 y OQ-11):**
  - **Salida a cargar:** es el viaje sin entregas de `E02`, con una única parada en una gasolinera del catálogo de `E09`, creada desde la consola de despacho y con el ciclo normal del viaje (arranque manual o por salida del corralón según `E05`; cierre por regreso con compuerta o manual). Un viaje de reparto puede llevar parada de gasolinera opcional en cualquier posición de la secuencia; no es obligatoria ni requisito para entregar.
  - **Captura:** capturar una carga no exige un viaje previo; la carga es un hecho de la unidad y el supervisor la captura cuando lo considera. Todas las cargas se registran como gasto y movimiento. El operador y el administrador no capturan.
  - **Datos de la carga:** litros mayores que cero con dos decimales, costo mayor que cero en MXN con dos decimales, marca de tanque lleno y hora de captura como obligatorios; fotografía del comprobante y nota como opcionales. Sin fechas retroactivas; una carga guardada se corrige por el supervisor con autor y hora y el tramo afectado recalcula. No hay campo de kilometraje capturado a mano: los kilómetros son los de la telemetría de `E05`.
  - **Tramo y tanqueo:** cada captura marca si el tanque quedó lleno. Un tramo abre en una carga llena y cierra en la siguiente llena; las parciales intermedias se acumulan en cualquier número y cantidad. Litros y costo del tramo = parciales intermedias + la llena que lo cierra; la llena de apertura no cuenta. Las parciales anteriores a la primera llena quedan registradas fuera de tramo. Los kilómetros del tramo son la suma de los kilómetros de telemetría de sus viajes.
  - **Viajes y kilómetros:** entran los viajes de la unidad cuyo arranque real cae dentro del intervalo del tramo, de todos los tipos, incluido el viaje solo de carga. Los kilómetros por viaje son la distancia de su trayectoria de telemetría con puntos preferidos válidos; el reparto de litros y costo es proporcional a esos kilómetros. OSRM es la ruta planeada para desvíos, no sustituye la distancia observada. Si una llena ocurre a mitad de un viaje, el viaje se parte por tiempo interpolando entre los puntos que rodean la hora de la carga: lo anterior al corte va al tramo que cierra y lo posterior al que abre.
  - **Incompleto y reconciliación:** un viaje con veredicto incompleto o sin veredicto no se descarta; sus kilómetros observados suman y los huecos se estiman con OSRM entre el último punto real antes y el primero después de cada hueco, marcados como estimados. El tramo con algún viaje incompleto se calcula y se muestra con la píldora `incompleto` y su motivo; no se presenta como comparable a uno completo y queda fuera del promedio de flota. El tramo hereda la ventana de reconciliación de los veredictos (72 horas por defecto), recalcula mientras no estén congelados y queda firme al congelarse.
  - **Comparación y referencia:** el consumo del tramo se calcula en L/100 km contra la referencia de la unidad y se muestra en km/L con una sola conversión, con la desviación frente a la referencia. El promedio de flota es el contexto ponderado por kilómetros de los tramos completos, nunca la vara; los incompletos quedan fuera y se listan aparte. El supervisor tiene la sección Combustible con captura, cargas, tramos, reparto y comparación; el dueño ve la misma vista en solo lectura y su vista global. El administrador administra la referencia en el catálogo de unidades: se guarda en L/100 km, cada comparación conserva la referencia con la que se hizo y una unidad sin referencia se marca «sin referencia» con comparación incompleta. `E04` compara por tramo; el informe mensual es de `E06`.
- **Fuera de alcance de esta épica:**
  - Sensor de tanque y captura del operador en campo (non-goals del ticket).
  - Reportes históricos multi-periodo y comparación entre periodos: `epic-comparacion-historica` (`E06`).
  - Vista completa de viaje planeado contra real: `epic-planeado-contra-real` (`E08`).
  - La parada de gasolinera dentro de la secuencia de un viaje de reparto pertenece a `E02`; `E04` no la exige ni la administra.
- **Punto de partida en el código:** existen los viajes y sus paradas (`trips`, `trip_stops`, `trip_planned_routes`), el catálogo de unidades sin columna de rendimiento (`units`) y el veredicto de continuidad por viaje (`trip_verdicts`); no existe módulo `combustible`. `E09` dejó aparcado el rendimiento de referencia de la unidad; la decisión del 2026-12-14 fija L/100 km como unidad canónica de guardado.
- **Convenciones heredadas de la espina:** litros con dos decimales, dinero en decimal exacto (MXN con dos decimales en la captura de combustible) y todo instante en UTC con zona; la aplicación opera en `America/Mexico_City`.

## Invariants

Esta épica no agrega invariantes locales. Rigen, sin reescritura, el [consumo como reparto (INV-7)](../../../prd-geokontrol/prd-geokontrol.md#invariants), la [métrica incompleta marcada (INV-9)](../../../prd-geokontrol/prd-geokontrol.md#invariants), el [aislamiento por empresa (INV-15)](../../../prd-geokontrol/prd-geokontrol.md#invariants) —cumplido por instalación con `AD-1`— y la [regla sin fechas retroactivas (INV-18)](../../../prd-geokontrol/prd-geokontrol.md#invariants). Su texto vive en el PRD de la iniciativa y cada requisito de esta épica que los toca los cita.

## Journeys and flows

### E04-UJ-1 — El supervisor registra la salida a cargar y captura la carga

- **Protagonista:** `supervisor` en `apps/web`, en la consola de despacho y en la sección Combustible.
- **Inicio:** la unidad necesita cargar combustible o el supervisor ya tiene una carga de la unidad para registrar.
- **Recorrido:**
  1. Para una salida a cargar, crea desde la consola de despacho el viaje sin entregas de `E02`, con una única parada en una gasolinera del catálogo de `E09`; sale y vuelve al centro de distribución, no se encadena con un viaje de reparto y cumple el ciclo normal del viaje (arranque manual o por salida del corralón según `E05`; cierre por regreso con compuerta o manual) (`E04-REQ-01`..`E04-REQ-03`, `E04-REQ-05`..`E04-REQ-08`). Un viaje de reparto puede llevar parada de gasolinera opcional en cualquier posición; no es requisito para entregar.
  2. Capturar una carga no exige haber registrado un viaje: la carga es un hecho de la unidad y el supervisor la captura cuando lo considera; todas las cargas se registran como gasto y movimiento (`E04-REQ-04`, `E04-REQ-09`, `E04-REQ-21`).
  3. Captura litros mayores que cero con dos decimales, costo mayor que cero en MXN con dos decimales, marca de tanque lleno y hora de captura; la fotografía del comprobante y la nota son opcionales; el sistema rechaza una fecha anterior a la captura y guarda autor y hora en UTC (`E04-REQ-12`..`E04-REQ-20`).
  4. **Momento de valor:** la carga queda guardada, por ejemplo 42.50 L y 1,062.50 MXN con la marca de tanque lleno y su nota; si después el supervisor corrige una carga guardada, el sistema registra autor y hora y recalcula el tramo afectado (`E04-REQ-22`..`E04-REQ-25`).
- **Resolución y diferencias de rol:** el operador y el administrador no capturan cargas; el dueño consulta la carga en solo lectura; el supervisor la captura y la corrige.

### E04-UJ-2 — El tramo de llena a llena reparte el consumo entre los viajes

- **Protagonista:** `supervisor` (y después el dueño) cuando una unidad registra cargas llenas y parciales.
- **Inicio:** una carga marcada como llena abre un tramo de consumo de la unidad.
- **Recorrido:**
  1. La siguiente carga marcada como llena cierra el tramo abierto y abre el siguiente; las parciales intermedias se acumulan en cualquier número y cantidad. El sistema calcula litros y costo del tramo como la suma de las parciales intermedias más la carga llena de cierre, sin contar la llena de apertura; las parciales anteriores a la primera llena quedan registradas fuera de tramo y los kilómetros del tramo son la suma de los kilómetros de telemetría de sus viajes (`E04-REQ-26`..`E04-REQ-35`).
  2. Incluye los viajes de la unidad cuya salida real cae dentro del intervalo del tramo, de todos los tipos, incluido el viaje solo de carga. Los kilómetros por viaje son la distancia de su trayectoria de telemetría con puntos preferidos válidos y OSRM no sustituye esa distancia observada. Si una llena ocurre con un viaje abierto, parte el viaje en la hora de la carga interpolando entre los puntos de telemetría que la rodean; lo anterior al corte va al tramo que cierra y lo posterior al que abre (`E04-REQ-36`..`E04-REQ-42`).
  3. **Momento de valor:** reparte litros y costo entre los viajes en proporción a sus kilómetros, guarda la atribución por viaje y la muestra como «18.4 L (reparto del tramo)», siempre como reparto y nunca como medición directa (`E04-REQ-43`..`E04-REQ-45`, [INV-7](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
  4. Lee el veredicto de continuidad guardado de cada viaje; si un viaje tiene veredicto incompleto o no tiene veredicto, no lo descarta: suma sus kilómetros observados y estima cada hueco con OSRM entre el último punto real antes y el primero después, marcados como estimados; el tramo se calcula y se muestra con la píldora «incompleto» y su motivo, no comparable a uno completo y fuera del promedio de flota (`E04-REQ-46`..`E04-REQ-52`, [INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
  5. Mientras los veredictos de sus viajes no estén congelados, el tramo hereda la ventana de reconciliación de 72 horas por defecto y recalcula reparto, kilómetros y comparación ante puntos atrasados; queda firme al congelarse los veredictos (`E04-REQ-53`..`E04-REQ-55`).
- **Resolución y diferencias de rol:** el supervisor consulta cargas, tramos, reparto y comparación en la sección Combustible; el dueño consulta la misma vista en solo lectura.

### E04-UJ-3 — El dueño compara el consumo del tramo contra la referencia de la unidad

- **Protagonista:** `dueño` en su vista de solo lectura, con el `supervisor` viendo la misma vista en su sección Combustible.
- **Inicio:** existe un tramo cerrado de una unidad y la unidad tiene rendimiento de referencia.
- **Recorrido:**
  1. El dueño abre la unidad y su tramo; ve el consumo del tramo calculado en L/100 km contra la referencia de la unidad, mostrado en km/L con una sola conversión y con la desviación frente a la referencia (`E04-REQ-62`..`E04-REQ-65`, `E04-REQ-73`).
  2. Cada comparación conserva guardada la referencia con la que se calculó; si el administrador cambia la referencia después, la comparación anterior conserva la suya (`E04-REQ-66`).
  3. El promedio de flota aparece ponderado por los kilómetros de los tramos completos como contexto, nunca como la vara de la unidad; los tramos incompletos quedan fuera y se listan aparte (`E04-REQ-69`..`E04-REQ-72`).
  4. Si la unidad no tiene rendimiento de referencia, el sistema la marca «sin referencia» y la comparación del tramo queda incompleta, no comparable a una completa (`E04-REQ-67`, `E04-REQ-68`, `E04-REQ-52`, [INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
  5. **Momento de valor:** el dueño responde por la unidad sin pedirle el informe a nadie y sin trabajo manual, y cada viaje del tramo tiene su atribución de consumo; el supervisor ve la misma vista desde su sección Combustible y el dueño no puede editar la referencia (`E04-REQ-56`, `E04-REQ-57`, `E04-REQ-61`, `E04-REQ-74`, `E04-REQ-75`, `OKR-2`). `E04` compara por tramo; el informe mensual y la banda son de `E06`.
- **Resolución:** la comparación queda disponible para supervisor y dueño, con la referencia usada, la desviación y la marca de completitud que le toque.

### E04-UJ-4 — El administrador fija el rendimiento de referencia de una unidad

- **Protagonista:** `administrador` en el catálogo de unidades de la consola de administración.
- **Inicio:** abre el catálogo de unidades para fijar o ajustar el rendimiento de referencia de una unidad.
- **Recorrido:**
  1. Selecciona la unidad y captura o edita su rendimiento de referencia en litros por 100 km (`E04-REQ-58`, `E04-REQ-59`, `E04-REQ-62`).
  2. Guarda el cambio; el sistema registra autor y hora (`E04-REQ-60`).
  3. **Momento de valor:** el supervisor y el dueño ven el consumo del tramo y la referencia en km/L con una sola conversión; las comparaciones nuevas usan la nueva referencia y las anteriores conservan la suya (`E04-REQ-64`, `E04-REQ-66`).
  4. Si la unidad queda sin referencia, el sistema la marca «sin referencia» y su comparación queda incompleta (`E04-REQ-67`, `E04-REQ-68`).
- **Resolución y diferencias de rol:** la referencia queda administrada por el administrador en el catálogo de unidades; ningún otro rol la edita ni captura cargas desde aquí (`E04-REQ-61`). El administrador no captura cargas ni viajes.

```mermaid
flowchart TD
  A["Supervisor crea en despacho el Viaje sin entregas con gasolinera de E09"] --> B["Unidad sale y vuelve al centro; arranque y cierre normales"]
  C["Supervisor captura carga cuando lo considera, sin viaje previo"] --> D["Litros >0, costo >0 MXN, marca de tanque lleno, hora de captura"]
  D --> E{"¿Carga marcada como llena?"}
  E -->|"Parcial: sin tramo abierto"| F["Queda registrada fuera de tramo"]
  E -->|"Parcial con tramo abierto"| G["Se acumula en el tramo abierto"]
  E -->|"Llena"| H["Cierra el tramo abierto y abre el siguiente"]
  G --> H
  H --> I["Viajes con salida real en el intervalo, de todos los tipos"]
  I --> J["Km por viaje desde telemetría; huecos con OSRM marcados estimados"]
  J --> K["Reparto proporcional de litros y costo: «reparto del tramo» (INV-7)"]
  K --> L{"¿Algún viaje incompleto o sin veredicto?"}
  L -->|"Sí"| M["Tramo calculado con píldora «incompleto» y motivo (INV-9)"]
  L -->|"No"| N["Tramo completo"]
  N --> O["Consumo L/100 km vs referencia; km/L y desviación"]
  M --> O
  O --> P{"¿Unidad con referencia?"}
  P -->|"No"| Q["«sin referencia»: comparación incompleta"]
  P -->|"Sí"| R["Comparación; promedio de flota como contexto"]
```

## Rules, edge cases and failure modes

| Caso | Comportamiento del producto |
|---|---|
| Salida a cargar | Es el viaje sin entregas de `E02`, con una única parada en una gasolinera del catálogo de `E09`, creado desde la consola de despacho; sale y vuelve al centro, no se encadena con un viaje de reparto y cumple el ciclo normal del viaje (`E04-REQ-01`..`E04-REQ-03`, `E04-REQ-05`..`E04-REQ-08`). |
| Parada de gasolinera en un viaje de reparto | Pertenece a `E02`: puede ir opcional en cualquier posición de la secuencia y no es requisito para entregar, incluso en un viaje de un solo envío; `E04` no la exige ni la administra. |
| Captura de carga sin viaje | No exige un viaje registrado; la carga es un hecho de la unidad, el supervisor la captura cuando lo considera y todas las cargas se registran como gasto y movimiento (`E04-REQ-04`, `E04-REQ-09`). |
| Carga parcial | Se registra con su marca de tanque lleno en falso; si hay tramo abierto acumula litros y costo; si no hay tramo abierto queda registrada fuera de tramo (`E04-REQ-26`..`E04-REQ-34`). |
| Primera carga llena | Abre un tramo; la llena de apertura no cuenta en litros ni costo del tramo. Las parciales anteriores a la primera llena quedan registradas fuera de tramo (`E04-REQ-26`, `E04-REQ-30`..`E04-REQ-34`). |
| Litros y costo del tramo | Litros = parciales intermedias + llena de cierre, sin la llena de apertura; costo con la misma composición y sin la llena de apertura (`E04-REQ-30`..`E04-REQ-33`). |
| Tamaño del tramo | Varía según cuántas parciales haya entre una llena y la siguiente; puede haber cualquier número y cantidad de parciales (`E04-REQ-29`). |
| Kilometraje capturado a mano | No existe en el PRD, la captura ni los cálculos: no se captura ni se valida. Los kilómetros son los de la telemetría de `E05` (`E04-REQ-38`, `E04-REQ-35`). |
| Kilómetros por viaje | Distancia de la trayectoria de telemetría con puntos preferidos válidos; la distancia planeada de OSRM no sustituye la observada (`E04-REQ-38`, `E04-REQ-39`). |
| Viajes incluidos | Los viajes de la unidad cuya salida real cae dentro del intervalo del tramo, de todos los tipos, incluido el viaje solo de carga (`E04-REQ-36`, `E04-REQ-37`). |
| Llena a mitad de un viaje | El viaje se parte por tiempo interpolando con los puntos de telemetría que rodean la hora de la carga; lo anterior al corte va al tramo que cierra y lo posterior al que abre (`E04-REQ-40`..`E04-REQ-42`). |
| Viaje incompleto o sin veredicto | No se descarta: sus kilómetros observados suman; los huecos se estiman con OSRM entre el último punto real antes y el primero después de cada hueco, marcados como estimados (`E04-REQ-47`..`E04-REQ-49`). |
| Tramo con viaje incompleto | Se calcula y se muestra con la píldora «incompleto» y su motivo; no se presenta como comparable a uno completo ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)) y queda fuera del promedio de flota (`E04-REQ-50`..`E04-REQ-52`, `E04-REQ-71`). |
| Reconciliación del tramo | Hereda la ventana de los veredictos (72 horas por defecto); recalcula reparto, kilómetros y comparación con puntos atrasados que cambien el veredicto o los kilómetros mientras los veredictos no estén congelados; queda firme al congelarse (`E04-REQ-53`..`E04-REQ-55`). |
| Captura: obligatorios | Litros > 0 con dos decimales, costo > 0 en MXN con dos decimales, marca de tanque lleno y hora de captura; sin fechas retroactivas ([INV-18](../../../prd-geokontrol/prd-geokontrol.md#invariants)) (`E04-REQ-12`..`E04-REQ-15`, `E04-REQ-18`, `E04-REQ-19`). |
| Captura: opcionales | Fotografía del comprobante y nota, ambos opcionales (`E04-REQ-16`, `E04-REQ-17`). |
| Corrección de carga guardada | La corrige el supervisor con autor y hora; el tramo afectado recalcula; una corrección que deje fecha anterior a la captura se rechaza (`E04-REQ-22`..`E04-REQ-25`). |
| Roles de captura | Solo el supervisor captura; el operador y el administrador no capturan (`E04-REQ-10`, `E04-REQ-11`). |
| Sin referencia | La unidad se marca «sin referencia» y la comparación del tramo queda incompleta ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)) (`E04-REQ-67`, `E04-REQ-68`). |
| Cambio de referencia | Las comparaciones nuevas usan la nueva; las anteriores conservan la referencia con la que se hicieron (`E04-REQ-66`). |
| Comparación del tramo | Consumo en L/100 km contra la referencia; mostrado en km/L con una sola conversión y con desviación frente a la referencia (`E04-REQ-62`..`E04-REQ-65`, `E04-REQ-73`). |
| Promedio de flota | Contexto ponderado por kilómetros de los tramos completos, nunca la vara; los tramos incompletos quedan fuera y se listan aparte (`E04-REQ-69`..`E04-REQ-72`). |
| Fallo de OSRM al estimar un hueco | El hueco no se estima y el tramo conserva la marca de incompleto; el tramo no se presenta comparable a uno completo ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)). |
| Consulta entre empresas | Cada consulta queda limitada a los datos de una empresa ([INV-15](../../../prd-geokontrol/prd-geokontrol.md#invariants)); `AD-1` lo cumple por instalación. |
| Moneda y decimales | Costo en pesos mexicanos (MXN) con dos decimales; litros con dos decimales; instantes en UTC con zona y aplicación en `America/Mexico_City`. |

```mermaid
stateDiagram-v2
  [*] --> abierto : Carga marcada como llena abre el Tramo
  abierto --> abierto : Carga parcial acumula litros y costo
  abierto --> cerrado : Siguiente Carga marcada como llena cierra el Tramo
  cerrado --> abierto : La misma Carga llena abre el siguiente Tramo
  cerrado --> [*]
```

## Requirements

### Salida a cargar

- **E04-REQ-01 — Salida como viaje sin entregas:** El sistema shall registrar la salida a cargar combustible como un Viaje sin paradas de entrega.
- **E04-REQ-02 — Única parada de gasolinera:** El sistema shall exigir una única Parada de gasolinera del catálogo de E09 en el Viaje de carga de combustible.
- **E04-REQ-03 — Creación desde despacho:** El sistema shall crear el Viaje de carga de combustible desde la consola de despacho.
- **E04-REQ-04 — Captura independiente de viaje:** El sistema shall permitir al supervisor capturar una Carga de combustible sin exigir un Viaje registrado.
- **E04-REQ-05 — Sin encadenar con reparto:** El sistema shall no encadenar el Viaje de carga de combustible con un Viaje de reparto.
- **E04-REQ-06 — Arranque normal del viaje:** El sistema shall permitir el arranque del Viaje de carga de combustible de forma manual o por salida del corralón según E05.
- **E04-REQ-07 — Cierre normal del viaje:** El sistema shall cerrar el Viaje de carga de combustible por regreso al corralón con compuerta o de forma manual.
- **E04-REQ-08 — Salida y regreso al centro:** El sistema shall iniciar y terminar el Viaje de carga de combustible en el centro de distribución.
- **E04-REQ-09 — Todas las cargas se registran:** El sistema shall registrar toda Carga de combustible capturada por el supervisor como gasto y movimiento de la Unidad.
- **E04-REQ-10 — Captura solo del supervisor:** IF un Usuario distinto del rol `supervisor` intenta capturar una Carga de combustible, THEN el sistema shall rechazar la acción.
- **E04-REQ-11 — Operador sin captura de combustible:** El sistema shall no ofrecer la captura de la Carga de combustible en la aplicación del operador.

### Carga de combustible

- **E04-REQ-12 — Litros, costo y marca de lleno:** El sistema shall registrar en cada Carga de combustible los litros, el costo y la marca de tanque lleno.
- **E04-REQ-13 — Litros válidos:** El sistema shall exigir litros mayores que cero con dos decimales en cada Carga de combustible.
- **E04-REQ-14 — Costo válido en MXN:** El sistema shall exigir un costo mayor que cero en pesos mexicanos, con dos decimales, en cada Carga de combustible.
- **E04-REQ-15 — Marca de lleno obligatoria:** El sistema shall exigir la marca de tanque lleno para guardar una Carga de combustible.
- **E04-REQ-16 — Comprobante fotográfico opcional:** El sistema shall aceptar una fotografía del comprobante como dato opcional de la Carga de combustible.
- **E04-REQ-17 — Nota opcional:** El sistema shall aceptar una nota como dato opcional de la Carga de combustible.
- **E04-REQ-18 — Hora de captura:** El sistema shall registrar la hora de captura de cada Carga de combustible.
- **E04-REQ-19 — Fecha no retroactiva:** IF la fecha de la Carga de combustible es anterior a su captura, THEN el sistema shall rechazar la Carga de combustible ([INV-18](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E04-REQ-20 — Autor y hora de captura:** WHEN los datos de la Carga de combustible son válidos, el sistema shall guardar autor y hora de captura en UTC.
- **E04-REQ-21 — Carga anclada a la unidad:** El sistema shall asociar cada Carga de combustible a la Unidad que la recibe.
- **E04-REQ-22 — Corrección por el supervisor:** El sistema shall permitir al supervisor corregir una Carga de combustible guardada.
- **E04-REQ-23 — Autor y hora de la corrección:** WHEN el supervisor corrige una Carga de combustible, el sistema shall registrar autor y hora de la corrección.
- **E04-REQ-24 — Recalcular tramo al corregir carga:** WHEN el supervisor corrige una Carga de combustible, el sistema shall recalcular el Tramo de consumo afectado.
- **E04-REQ-25 — Corrección sin fecha retroactiva:** IF una corrección deja la fecha de la Carga de combustible anterior a su captura, THEN el sistema shall rechazar la corrección.

### Tramo de consumo y tanqueo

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

### Viajes, kilómetros y reparto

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
- **E04-REQ-47 — Viaje incompleto no se descarta:** El sistema shall incluir en el reparto los kilómetros observados y estimados de un Viaje con Veredicto de continuidad incompleto o sin Veredicto.
- **E04-REQ-48 — Hueco estimado con OSRM:** WHEN un Viaje tiene un hueco de telemetría, el sistema shall estimar su distancia con OSRM entre los Puntos válidos que rodean el hueco.
- **E04-REQ-49 — Kilómetros estimados marcados:** El sistema shall marcar como estimados los kilómetros de cada hueco de telemetría.
- **E04-REQ-50 — Tramo incompleto se calcula:** IF un Viaje del Tramo de consumo tiene Veredicto de continuidad incompleto o no tiene Veredicto, THEN el sistema shall calcular el Tramo de consumo.
- **E04-REQ-51 — Tramo incompleto marcado:** El sistema shall mostrar el Tramo de consumo con la píldora «incompleto» y su motivo cuando algún Viaje tenga Veredicto incompleto o sin Veredicto.
- **E04-REQ-52 — Tramo incompleto no comparable:** El sistema shall no mostrar un Tramo de consumo incompleto como comparable a uno completo ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E04-REQ-53 — Reconciliación mientras no hay congelamiento:** WHILE los Veredictos de sus Viajes no estén congelados, WHEN llegan Puntos atrasados que cambian su Veredicto o kilómetros, el sistema shall recalcular el Tramo.
- **E04-REQ-54 — Ventana heredada del veredicto:** El sistema shall heredar la ventana de conciliación de los Veredictos de continuidad, de 72 horas por defecto, para el Tramo de consumo.
- **E04-REQ-55 — Tramo firme al congelarse:** WHEN los Veredictos de continuidad de los Viajes del Tramo se congelan, el sistema shall fijar su reparto, sus kilómetros y su comparación.

### Consulta, referencia y comparación

- **E04-REQ-56 — Sección Combustible del supervisor:** El sistema shall ofrecer al supervisor la sección Combustible con captura, Cargas de combustible, Tramos de consumo, reparto y comparación.
- **E04-REQ-57 — Vista del dueño en solo lectura:** El sistema shall mostrar al dueño la misma vista de Combustible en solo lectura y su vista global.
- **E04-REQ-58 — Referencia configurable por unidad:** El sistema shall permitir configurar un rendimiento de referencia por Unidad.
- **E04-REQ-59 — Administración del administrador:** El sistema shall permitir solo al `administrador` fijar y editar el rendimiento de referencia en el catálogo de unidades.
- **E04-REQ-60 — Autor y hora de la referencia:** WHEN el administrador guarda un rendimiento de referencia, el sistema shall registrar autor y hora del cambio.
- **E04-REQ-61 — Solo el administrador edita la referencia:** IF un Usuario distinto del `administrador` intenta editar el rendimiento de referencia, THEN el sistema shall rechazar la acción.
- **E04-REQ-62 — Guardado en L/100 km:** El sistema shall guardar el rendimiento de referencia en litros por 100 km.
- **E04-REQ-63 — Consumo del tramo en L/100 km:** El sistema shall calcular el consumo del Tramo de consumo en litros por 100 km.
- **E04-REQ-64 — Presentación en km/L:** El sistema shall mostrar el consumo del Tramo y la referencia en km/L con una sola conversión.
- **E04-REQ-65 — Desviación frente a la referencia:** El sistema shall mostrar la desviación del consumo del Tramo frente al rendimiento de referencia de la Unidad.
- **E04-REQ-66 — Referencia conservada por comparación:** El sistema shall guardar en cada comparación el rendimiento de referencia con el que se calculó.
- **E04-REQ-67 — Unidad sin referencia marcada:** IF la Unidad no tiene rendimiento de referencia, THEN el sistema shall marcarla como «sin referencia».
- **E04-REQ-68 — Comparación sin referencia incompleta:** El sistema shall marcar como incompleta la comparación de un Tramo cuya Unidad no tiene rendimiento de referencia ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E04-REQ-69 — Promedio de flota ponderado:** El sistema shall calcular el promedio de flota ponderado por los kilómetros de los Tramos de consumo completos.
- **E04-REQ-70 — Promedio de flota como contexto:** El sistema shall mostrar el promedio de flota como contexto y nunca como la vara de comparación de la Unidad.
- **E04-REQ-71 — Tramos incompletos fuera del promedio:** El sistema shall excluir del promedio de flota los Tramos de consumo incompletos.
- **E04-REQ-72 — Tramos incompletos listados aparte:** El sistema shall listar aparte los Tramos de consumo incompletos.
- **E04-REQ-73 — Comparación por tramo:** WHEN el Tramo de consumo está cerrado, el sistema shall comparar su consumo contra el rendimiento de referencia de la Unidad.
- **E04-REQ-74 (OKR-2) — Comparación por unidad sin trabajo manual:** El sistema shall dejar disponible la comparación de consumo de cada Unidad con referencia contra su rendimiento de referencia sin trabajo manual.
- **E04-REQ-75 (OKR-2) — Atribución a todos los viajes:** El sistema shall dejar atribución de consumo a todos los Viajes incluidos en un Tramo de consumo cerrado.

## Instrumentation

- **`OKR-2 / KR-2.1` — sustrato de `Excellent`:** `E04` no mide ni aprueba la banda; produce los datos que `E06` mide mensualmente. Satisface `E04-REQ-74 (OKR-2)` (comparación por unidad con referencia sin trabajo manual) y `E04-REQ-75 (OKR-2)` (atribución a todos los viajes de un tramo cerrado). La banda objetivo y la lectura mensual son de `E06`; `E04` no se autoaprueba la métrica.
- **Trazabilidad de capturas, correcciones y referencia:** la captura guarda autor y hora UTC (`E04-REQ-20`), la corrección guarda autor y hora (`E04-REQ-23`) y el cambio de referencia guarda autor y hora (`E04-REQ-60`), para explicar después cualquier diferencia de consumo.
- **Referencia por comparación y cobertura:** cada comparación conserva la referencia usada (`E04-REQ-66`); las unidades sin referencia se marcan «sin referencia» con comparación incompleta (`E04-REQ-67`, `E04-REQ-68`) para poder contarlas y vigilar `KR-2.1`.
- **Contramétrica «Viajes marcados sin telemetría»:** `E04` lee el Veredicto de continuidad guardado (`E04-REQ-46`), incluye sus kilómetros observados y estima los huecos marcados como estimados (`E04-REQ-47`..`E04-REQ-49`), marca los tramos con algún viaje incompleto o sin veredicto con la píldora «incompleto» y su motivo (`E04-REQ-50`..`E04-REQ-52`), y los excluye del promedio de flota y los lista aparte (`E04-REQ-71`, `E04-REQ-72`). La proporción de viajes y tramos incompletos se reporta para vigilar `KR-2.1`.
- **Reconciliación:** el tramo hereda la ventana de reconciliación de los veredictos (72 horas por defecto) y recalcula reparto, kilómetros y comparación ante puntos atrasados mientras los veredictos no estén congelados; queda firme al congelarse (`E04-REQ-53`..`E04-REQ-55`).
- **Datos que heredan otras épicas:** `E06` lee tramos cerrados, atribución guardada, referencia por comparación, promedios y veredicto para el informe mensual y multi-periodo; `E08` lee la atribución por viaje marcada como «reparto del tramo» y el veredicto para la ficha de viaje. `E04` compara por tramo y no produce el informe mensual ni la vista planeado contra real.
- **Lectura de roles:** el supervisor tiene la sección Combustible con captura, cargas, tramos, reparto y comparación; el dueño tiene la misma vista en solo lectura y su vista global; el administrador administra la referencia en el catálogo de unidades; el operador no captura combustible; ningún otro rol edita la referencia ni captura cargas.

## Seams

| Lado externo / épica | Qué cruza | Quién manda | Qué pasa si no está disponible |
|---|---|---|---|
| `E02` — despacho | Viaje sin entregas con única parada de gasolinera del catálogo de `E09`, creado desde la consola de despacho y con su ciclo normal; viaje de reparto con parada de gasolinera opcional en cualquier posición | `E02` entrega el Viaje, sus paradas y su ciclo normal; `E04` registra la salida a cargar y la captura independiente de la carga. La parada de gasolinera del viaje de reparto no es requisito de entrega ni la administra `E04` | Sin viaje de carga no hay salida registrada; la captura de la carga funciona aunque no exista viaje (`E04-REQ-04`) |
| `E05` — seguimiento en vivo | Kilómetros por viaje desde la telemetría con puntos preferidos válidos, Veredicto de continuidad guardado y ventana de reconciliación de 72 horas por defecto | `E05` produce puntos, veredicto y ventana; `E04` los lee sin recalcular el veredicto | Si falta telemetría o el veredicto es incompleto o inexistente, el viaje no se descarta: se estiman huecos con OSRM marcados como estimados y el tramo se marca incompleto y no comparable (`E04-REQ-47`..`E04-REQ-52`, [INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)) |
| OSRM (red interna) | Distancia de la ruta planeada para desvíos y, solo para huecos de telemetría de un viaje incompleto, estimación entre el último punto real antes y el primero después de cada hueco | El backend de Geokontrol ([INV-11](../../../prd-geokontrol/prd-geokontrol.md#invariants), `AD-13`); OSRM no sustituye la distancia observada del reparto | Si OSRM no responde al estimar un hueco, el hueco no se estima y el tramo conserva la marca de incompleto; no se compara como completo ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)) |
| `E09` / administración — catálogo de unidades | Rendimiento de referencia por unidad, en litros por 100 km, administrado por el administrador en el catálogo de unidades | El `administrador` lo mantiene desde el catálogo; `E04` lo consume y exige su captura (`E04-REQ-58`..`E04-REQ-64`) | Sin referencia la unidad se marca «sin referencia» y su comparación queda incompleta (`E04-REQ-67`, `E04-REQ-68`); `E09` dejó la columna aparcada y `E04` la reclama |
| `E06` — comparación histórica | Tramos cerrados, reparto guardado, referencia por comparación, promedios y veredicto para el informe mensual y multi-periodo | `E04` produce los datos y compara por tramo; `E06` produce la comparación mensual y la banda de `KR-2.1` | Sin `E04` no hay consumo atribuido por viaje que comparar; `E04` no genera el informe mensual |
| `E08` — planeado contra real | Atribución de combustible por viaje marcada como «reparto del tramo» y veredicto | `E04` la deja guardada; `E08` la muestra en la ficha del viaje | La ficha del viaje pierde el combustible atribuido; `E08` no recalcula el reparto |
| `E01` / sesión y roles (`AD-14`) | Sesión web y roles `supervisor`, `dueño` y `administrador` | `E01` autentica y autoriza; `E04` aplica permisos de captura, consulta y administración | Sin sesión válida no hay acceso; un rol sin permiso recibe rechazo (`E04-REQ-10`, `E04-REQ-61`) |
| `E03` — app del operador | Comprobante físico que el operador puede entregar al supervisor; la fotografía del comprobante es opcional | `E03` no captura combustible; el supervisor captura en `E04` | La carga se captura igual sin fotografía, porque el comprobante fotográfico es opcional (`E04-REQ-11`, `E04-REQ-16`) |

## Product specifics

No aplica: la épica no usa modelos generativos, no es producto de consumo ni hardware embebido; es operación web interna de registro y consulta de combustible.

## Changes to the parent

Aplicados al [PRD de la iniciativa](../../../prd-geokontrol/prd-geokontrol.md) el 2026-12-14 con confirmación del dueño en sus respuestas a `E04-OQ-01`..`E04-OQ-07`:

- **OQ-11 cerrada (dueño, 2026-12-14):** agregada a las decisiones cerradas del PRD padre con el texto de las notas de la iniciativa: referencia por unidad fijada por gerencia y administrada por el administrador en el catálogo de unidades; guardado en litros por 100 km y mostrado en km/L con una sola conversión; promedio de flota como contexto, no como vara; cada comparación conserva su referencia; sin referencia la unidad se marca «sin referencia» y su comparación queda incompleta ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **Entrada `E04` del mapa de épicas actualizada:** «Se comprueba» pasa a carga llena que abre tramo y siguiente llena que lo cierra con parciales, con reparto por viajes cuyo arranque cae en el tramo; «Guardado para esta épica» recoge la salida como viaje sin entregas de `E02` con gasolinera de `E09`, la captura independiente de viaje, los campos y la corrección sin fechas retroactivas, la salida del kilometraje capturado a mano, el tramo de llena a llena con parciales, los kilómetros de telemetría, el reparto con viajes partidos y huecos estimados, la marca de incompleto y reconciliación, y la comparación L/100 km frente a referencia mostrada en km/L con desvío y promedio de flota como contexto.
- **Kilometraje capturado a mano retirado del padre:** eliminado de la descripción de combustible, de `UJ-1` paso 7, del alcance de v1 y del glosario de entidades.
- **Glosario y sustantivos actualizados:** `Carga de combustible` pasa a litros, costo, marca de tanque lleno y comprobante opcional; `Tramo de consumo` pasa a intervalo entre cargas llenas con parciales acumuladas; `Unidad` menciona su rendimiento de referencia en litros por 100 km.
- **UJ-1 paso 7 actualizado:** el supervisor captura la carga cuando lo considera, con comprobante fotográfico opcional y sin exigir un viaje previo.
- **`E09` en el mapa de épicas:** se anotó que el rendimiento de referencia de la unidad en litros por 100 km se administra en el catálogo de unidades (OQ-11, 2026-12-14).
- **Fecha del padre:** `updated` pasa a `2026-12-14`; el índice de contenidos y los enlaces del padre no cambian de encabezados.

Deltas pendientes fuera de este documento (no se editaron tickets ni la épica por instrucción del dueño):

- **Sofía debe sincronizar `epic-combustible.md`:** el ticket aún describe «dos cargas consecutivas» como definición del tramo, la salida «antes de cargar», la captura «al regreso», el kilometraje capturado a mano en la captura y el comprobante obligatorio; debe alinearse con las respuestas `E04-OQ-01`..`E04-OQ-07` y con este PRD.
- **Sofía debe revisar `E02`:** su PRD describe la parada de gasolinera insertada al inicio y reubicable (`E02-REQ-32`); la respuesta `E04-OQ-01` dice que un viaje de reparto puede llevarla en cualquier posición de la secuencia y que OSRM ordena. Confirmar si es un ajuste de redacción o de contrato de `E02`.
- **Espina de arquitectura:** `AD-6` debe sumar `E04` a sus `Binds` porque el reparto lee el veredicto guardado (`E04-REQ-46`); la fila «Veredicto de continuidad por viaje» del Contract Index debe listar también a `E04`. El contrato de catálogos (`AD-25`/`E02`, administrado por `E09`) suma la columna del rendimiento de referencia en litros por 100 km; el diseño técnico de `E04` define nombre, precisión y validación. No cambia la regla de `trip_verdicts` ni su ventana de 72 horas, que `E04` hereda.
- **Sistema UX (`EXPERIENCE.md`):** siguen vigentes las correcciones pendientes: la línea 95 dice «registra salidas de combustible encadenadas si aplica (E02, E04)» y la línea 97 dice «al regresar la unidad al almacén»; contradicen `INV-21` retirada, el viaje propio sin encadenar y el centro de distribución. Además, la navegación del dueño no lista una superficie Combustible y debe reflejar la misma vista en solo lectura; hay que describir captura independiente de viaje, comprobante opcional, marca de tanque lleno, corrección de carga y la sección Combustible del supervisor con captura, cargas, tramos, reparto y comparación.
- **Sin cambios en OKRs, invariantes ni otros sustantivos:** `KR-2.1`, `INV-7`, `INV-9`, `INV-15`, `INV-18`, `CAP-6` se mantienen como están en el padre.

## Chunky story slice map

| Historia | Resultado verificable de punta a punta | Recorridos |
|---|---|---|
| **E04-S1 — Salida a cargar, captura y corrección de la carga** | El supervisor crea desde despacho el viaje sin entregas de `E02` con una única parada en gasolinera del catálogo de `E09`, que sale y vuelve al centro con el ciclo normal del viaje; captura una carga cuando lo considera sin exigir viaje previo, con litros válidos en MXN, marca de tanque lleno, hora de captura sin fecha retroactiva y fotografía y nota opcionales; el sistema registra autor y hora, asocia la carga a la unidad, todas las cargas quedan registradas y la corrección del supervisor guarda autor y hora y recalcula el tramo; el operador y el administrador no capturan. | `E04-UJ-1` |
| **E04-S2 — Tramo de llena a llena y reparto por viaje** | Una carga llena abre un tramo y la siguiente llena lo cierra y abre el siguiente, acumulando cualquier número de parciales intermedias; litros y costo suman parciales más la llena de cierre sin la de apertura; las parciales previas a la primera llena quedan registradas fuera de tramo; los viajes con salida real en el intervalo, de todos los tipos incluido el viaje solo de carga, reciben reparto proporcional a sus kilómetros de telemetría con puntos preferidos válidos, con viaje partido por interpolación si una llena ocurre a mitad; la atribución queda guardada y marcada «reparto del tramo». | `E04-UJ-2` (1–3) |
| **E04-S3 — Viaje incompleto, huecos estimados y reconciliación** | Un viaje con veredicto incompleto o sin veredicto no se descarta: sus kilómetros observados suman y cada hueco se estima con OSRM entre los puntos reales que lo rodean, marcado como estimado; el tramo se calcula y se muestra con la píldora «incompleto» y su motivo, no se presenta comparable a uno completo y queda fuera del promedio de flota; mientras los veredictos no estén congelados recalcula reparto, kilómetros y comparación ante puntos atrasados, con la ventana heredada de 72 horas por defecto, y queda firme al congelarse los veredictos. | `E04-UJ-2` (4–5) |
| **E04-S4 — Referencia, comparación y vistas por rol** | El administrador fija y edita el rendimiento de referencia por unidad en litros por 100 km en el catálogo de unidades con autor y hora, y ningún otro rol la edita; el sistema calcula el consumo del tramo en L/100 km, lo compara contra la referencia y lo muestra en km/L con una sola conversión y con la desviación; cada comparación conserva su referencia; sin referencia la unidad se marca «sin referencia» con comparación incompleta; el promedio de flota es contexto ponderado por kilómetros de tramos completos, excluye los incompletos y los lista aparte; el supervisor tiene la sección Combustible completa y el dueño la misma vista en solo lectura más su vista global; la comparación por unidad queda disponible sin trabajo manual. | `E04-UJ-3`, `E04-UJ-4` |

Las preguntas `E04-OQ-01`..`E04-OQ-07` quedaron cerradas el 2026-12-14; sus respuestas ya están plegadas en los requisitos y en las historias.

### 100% REQ Coverage Matrix

| Requisito / Invariante | Historia dueña |
|---|---|
| `E04-REQ-01` — Salida como viaje sin entregas | `E04-S1` |
| `E04-REQ-02` — Única parada de gasolinera | `E04-S1` |
| `E04-REQ-03` — Creación desde despacho | `E04-S1` |
| `E04-REQ-04` — Captura independiente de viaje | `E04-S1` |
| `E04-REQ-05` — Sin encadenar con reparto | `E04-S1` |
| `E04-REQ-06` — Arranque normal del viaje | `E04-S1` |
| `E04-REQ-07` — Cierre normal del viaje | `E04-S1` |
| `E04-REQ-08` — Salida y regreso al centro | `E04-S1` |
| `E04-REQ-09` — Todas las cargas se registran | `E04-S1` |
| `E04-REQ-10` — Captura solo del supervisor | `E04-S1` |
| `E04-REQ-11` — Operador sin captura de combustible | `E04-S1` |
| `E04-REQ-12` — Litros, costo y marca de lleno | `E04-S1` |
| `E04-REQ-13` — Litros válidos | `E04-S1` |
| `E04-REQ-14` — Costo válido en MXN | `E04-S1` |
| `E04-REQ-15` — Marca de lleno obligatoria | `E04-S1` |
| `E04-REQ-16` — Comprobante fotográfico opcional | `E04-S1` |
| `E04-REQ-17` — Nota opcional | `E04-S1` |
| `E04-REQ-18` — Hora de captura | `E04-S1` |
| `E04-REQ-19` — Fecha no retroactiva | `E04-S1` |
| `E04-REQ-20` — Autor y hora de captura | `E04-S1` |
| `E04-REQ-21` — Carga anclada a la unidad | `E04-S1` |
| `E04-REQ-22` — Corrección por el supervisor | `E04-S1` |
| `E04-REQ-23` — Autor y hora de la corrección | `E04-S1` |
| `E04-REQ-24` — Recalcular tramo al corregir carga | `E04-S1` |
| `E04-REQ-25` — Corrección sin fecha retroactiva | `E04-S1` |
| `E04-REQ-26` — Apertura por carga llena | `E04-S2` |
| `E04-REQ-27` — Cierre por carga llena | `E04-S2` |
| `E04-REQ-28` — Apertura del siguiente tramo | `E04-S2` |
| `E04-REQ-29` — Parciales acumuladas | `E04-S2` |
| `E04-REQ-30` — Litros del tramo | `E04-S2` |
| `E04-REQ-31` — Exclusión de apertura en litros | `E04-S2` |
| `E04-REQ-32` — Costo del tramo | `E04-S2` |
| `E04-REQ-33` — Exclusión de apertura en costo | `E04-S2` |
| `E04-REQ-34` — Parciales antes de la primera llena | `E04-S2` |
| `E04-REQ-35` — Kilómetros del tramo | `E04-S2` |
| `E04-REQ-36` — Viajes por salida real en el intervalo | `E04-S2` |
| `E04-REQ-37` — Todos los tipos de viaje | `E04-S2` |
| `E04-REQ-38` — Kilómetros observados por viaje | `E04-S2` |
| `E04-REQ-39` — OSRM no sustituye lo observado | `E04-S2` |
| `E04-REQ-40` — Viaje partido por carga llena | `E04-S2` |
| `E04-REQ-41` — Interpolación del corte | `E04-S2` |
| `E04-REQ-42` — Asignación antes y después del corte | `E04-S2` |
| `E04-REQ-43` — Reparto proporcional | `E04-S2` |
| `E04-REQ-44` — Reparto marcado | `E04-S2` |
| `E04-REQ-45` — Atribución guardada | `E04-S2` |
| `E04-REQ-46` — Veredicto guardado como puerta | `E04-S2` |
| `E04-REQ-47` — Viaje incompleto no se descarta | `E04-S3` |
| `E04-REQ-48` — Hueco estimado con OSRM | `E04-S3` |
| `E04-REQ-49` — Kilómetros estimados marcados | `E04-S3` |
| `E04-REQ-50` — Tramo incompleto se calcula | `E04-S3` |
| `E04-REQ-51` — Tramo incompleto marcado | `E04-S3` |
| `E04-REQ-52` — Tramo incompleto no comparable | `E04-S3` |
| `E04-REQ-53` — Reconciliación mientras no hay congelamiento | `E04-S3` |
| `E04-REQ-54` — Ventana heredada del veredicto | `E04-S3` |
| `E04-REQ-55` — Tramo firme al congelarse | `E04-S3` |
| `E04-REQ-56` — Sección Combustible del supervisor | `E04-S4` |
| `E04-REQ-57` — Vista del dueño en solo lectura | `E04-S4` |
| `E04-REQ-58` — Referencia configurable por unidad | `E04-S4` |
| `E04-REQ-59` — Administración del administrador | `E04-S4` |
| `E04-REQ-60` — Autor y hora de la referencia | `E04-S4` |
| `E04-REQ-61` — Solo el administrador edita la referencia | `E04-S4` |
| `E04-REQ-62` — Guardado en L/100 km | `E04-S4` |
| `E04-REQ-63` — Consumo del tramo en L/100 km | `E04-S4` |
| `E04-REQ-64` — Presentación en km/L | `E04-S4` |
| `E04-REQ-65` — Desviación frente a la referencia | `E04-S4` |
| `E04-REQ-66` — Referencia conservada por comparación | `E04-S4` |
| `E04-REQ-67` — Unidad sin referencia marcada | `E04-S4` |
| `E04-REQ-68` — Comparación sin referencia incompleta | `E04-S4` |
| `E04-REQ-69` — Promedio de flota ponderado | `E04-S4` |
| `E04-REQ-70` — Promedio de flota como contexto | `E04-S4` |
| `E04-REQ-71` — Tramos incompletos fuera del promedio | `E04-S4` |
| `E04-REQ-72` — Tramos incompletos listados aparte | `E04-S4` |
| `E04-REQ-73` — Comparación por tramo | `E04-S4` |
| `E04-REQ-74 (OKR-2)` — Comparación por unidad sin trabajo manual | `E04-S4` |
| `E04-REQ-75 (OKR-2)` — Atribución a todos los viajes | `E04-S2`, `E04-S3` |
| `INV-7` — Consumo como reparto | `E04-S2` |
| `INV-9` — Métrica incompleta marcada | `E04-S3`, `E04-S4` |
| `INV-15` — Aislamiento por empresa | `E04-S1`, `E04-S2`, `E04-S3`, `E04-S4` |
| `INV-18` — Sin fechas retroactivas | `E04-S1` |

Cobertura: 75/75 requisitos, 2/2 mediciones `OKR-2` y 4/4 invariantes vinculantes con historia dueña.

## Open questions

Las siete preguntas de producto se cerraron con el dueño el 2026-12-14. No quedan preguntas abiertas que bloqueen esta épica.

| ID | Decisión cerrada (dueño, 2026-12-14) |
|---|---|
| `E04-OQ-01` | **Salida a cargar:** es el viaje sin entregas de `E02` con una única parada en una gasolinera del catálogo de `E09`, creado desde la consola de despacho y con el ciclo normal del viaje (arranque manual o por salida del corralón según `E05`; cierre por regreso con compuerta o manual). Un viaje de reparto puede llevar parada de gasolinera opcional en cualquier posición de la secuencia (OSRM ordena); no es obligatoria ni requisito para entregar, incluso en un viaje de un solo envío. Capturar una carga no exige un viaje previo; la carga es un hecho de la unidad, el supervisor la captura cuando lo considera y todas las cargas se registran como gasto y movimiento. |
| `E04-OQ-02` | **Tramo y tanqueo:** se retira el kilometraje capturado a mano del PRD, de la captura y de todo cálculo; los kilómetros son los de la telemetría de `E05` y OSRM es la ruta planeada para desvíos, no para consumo. Las cargas pueden ser parciales y cada captura registra litros y marca de tanque lleno. Un tramo abre en una carga llena y cierra en la siguiente llena; las parciales intermedias se acumulan en cualquier número y cantidad. Litros del tramo = suma de parciales intermedias + la llena que lo cierra; la llena de apertura no cuenta; el tamaño del tramo varía. Las parciales anteriores a la primera llena quedan registradas como cargas y fuera de tramo hasta que una llena lo abra. Kilómetros del tramo = suma de los kilómetros de telemetría de sus viajes. |
| `E04-OQ-03` | **Reparto y kilómetros:** entran los viajes de la unidad cuyo arranque real cae dentro del intervalo del tramo, de todos los tipos, incluido el viaje solo de carga. Los kilómetros por viaje son la distancia de su trayectoria de telemetría con puntos preferidos válidos; el reparto de litros y costo es proporcional a esos kilómetros y la distancia planeada de OSRM no sustituye la observada. Si una llena ocurre con un viaje abierto, el viaje se parte por tiempo interpolando entre los puntos que rodean la hora de la carga: lo anterior al corte va al tramo que cierra y lo posterior al que abre. |
| `E04-OQ-04` | **Captura:** captura el supervisor, no el operador ni el administrador. Obligatorios: litros > 0 con dos decimales, costo > 0 en MXN con dos decimales, marca de lleno y hora de captura, sin fechas retroactivas (`INV-18`). Opcionales: fotografía del comprobante (no obligatoria) y nota. Una carga guardada se corrige por el supervisor con autor y hora; el tramo afectado recalcula. |
| `E04-OQ-05` | **Comparación y vistas:** consumo del tramo en L/100 km contra la referencia de la unidad, mostrado en km/L con una sola conversión y con la desviación frente a la referencia. Promedio de flota como contexto ponderado por kilómetros de los tramos completos, nunca la vara; los tramos incompletos quedan fuera y se listan aparte. El supervisor tiene la sección Combustible con captura, cargas, tramos, reparto y comparación; el dueño tiene la misma vista en solo lectura y su vista global. La referencia la administra el administrador en el catálogo de unidades (OQ-11). `E04` compara por tramo; el informe mensual es de `E06`. |
| `E04-OQ-06` | **Incompleto y reconciliación:** el tramo hereda la ventana de reconciliación de los veredictos (72 horas por defecto) y recalcula reparto, kilómetros y comparación cuando llegan puntos atrasados que cambian el veredicto o los kilómetros de sus viajes mientras los veredictos no estén congelados; queda firme al congelarse. Un viaje incompleto o sin veredicto no se descarta: sus kilómetros observados suman y los huecos se estiman con la ruta de OSRM entre el último punto antes y el primero después de cada hueco (puntos reales), marcados como estimados. El tramo con algún viaje incompleto se calcula y se muestra con la píldora `incompleto` y su motivo; no se presenta como comparable a uno completo (`INV-9`) y queda fuera del promedio de flota. |
| `E04-OQ-07` | **Banda de `KR-2.1`:** `E04` apunta al sustrato de `Excellent` —todas las unidades con referencia comparables sin trabajo manual y todos los viajes con atribución—. La medición mensual y la banda son de `E06`; `E04` no se autoaprueba la métrica. |

**Diferido fuera de la épica:** sensor de tanque y captura del operador (non-goals del ticket); comparación multi-periodo e informe mensual (`epic-comparacion-historica`, `E06`); vista completa de viaje planeado contra real (`epic-planeado-contra-real`, `E08`); parada de gasolinera dentro de un viaje de reparto (`E02`), que sigue siendo opcional y no requisito de entrega.
