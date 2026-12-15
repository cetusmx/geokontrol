---
title: "E04: Combustible — Epic PRD"
template: prd-epic
label: "Epic PRD"
version: 1.2.0
description: "One capability's requirements, with or without a parent PRD: journeys, EARS requirements, rules, measures."
not_for: "Work with several capabilities, which needs its outcomes and epic map first (`prd`); a hobby project, or an idea to try before committing (`prototype-plan`); a single story, which is a story ticket from Sofia (`bmad-agent-po`); a regulated or contracted baseline (`srs`)."
agents: [bmad-agent-pm]
facilitation_order: [context, invariants, journeys-and-flows, rules-edge-cases-and-failure-modes, requirements, instrumentation, seams, product-specifics, changes-to-the-parent, chunky-story-slice-map, open-questions]
guidance: C:/Users/rodro/Documents/workspace/Proyectos-Spec-Driven/BMAD/Geokontrol/.agents/skills/bmod-method/doc-templates/guidance-method.md
rubric: C:/Users/rodro/Documents/workspace/Proyectos-Spec-Driven/BMAD/Geokontrol/.agents/skills/bmod-method/doc-templates/rubric-planning.md
lint: uv run "{project-root}/_bmad/method/scripts/spec_lint.py" "{doc}"
status: draft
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
---

# E04: Combustible — Epic PRD

## Table of Contents

- [Context](#context) — objetivo, `CAP-6`, `OKR-2 / KR-2.1`, lo asentado y lo que queda fuera
- [Invariants](#invariants) — invariantes del padre que obligan esta épica
- [Journeys and flows](#journeys-and-flows) — cuatro recorridos entre supervisor, dueño y administrador
- [Rules, edge cases and failure modes](#rules-edge-cases-and-failure-modes) — bordes decididos y bordes abiertos
- [Requirements](#requirements) — requisitos atómicos en sintaxis EARS
- [Instrumentation](#instrumentation) — qué deja la épica para medir `KR-2.1` y alimentar `E06` y `E08`
- [Seams](#seams) — costuras con `E02`, `E05`, `E09`, `E06`, `E08` y los roles web
- [Product specifics](#product-specifics) — no aplica
- [Changes to the parent](#changes-to-the-parent) — OQ-11 y deltas pendientes de confirmación
- [Chunky story slice map](#chunky-story-slice-map) — tres historias y matriz de cobertura
- [Open questions](#open-questions) — siete preguntas de producto para el dueño

## Context

- **Documento padre:** [PRD de la iniciativa](../../../prd-geokontrol/prd-geokontrol.md) · [Ticket de la épica](../epic-combustible.md) · [Espina de arquitectura](../../../arch-spine-geokontrol/arch-spine-geokontrol.md) · [Sistema UX](../../../ux-system-geokontrol/EXPERIENCE.md).
- **Objetivo de la épica:** registrar la salida a cargar combustible y la carga al regreso, cerrar tramos de consumo entre cargas consecutivas y atribuir litros y costo a cada viaje como reparto contra el rendimiento de referencia de la unidad.
- **Capacidad cubierta:** Atribución de combustible por tramo y por viaje ([CAP-6](../../../prd-geokontrol/prd-geokontrol.md#capabilities-matrix)).
- **OKR que mueve:** [OKR-2 / KR-2.1](../../../prd-geokontrol/prd-geokontrol.md#okrs) — «Comparación mensual de consumo por unidad contra su referencia sin trabajo manual»: `Passable` una unidad, un mes; `Good` todas las unidades con rastreador; `Excellent` todas las unidades, todos los meses, con atribución por viaje. El informe mensual es de `E06`; esta épica produce el registro, el reparto guardado y la referencia con la que se compara. La banda objetivo de `E04` y su reparto con `E06` se confirman en `E04-OQ-07`.
- **Invariantes vinculantes:** consumo como reparto ([INV-7](../../../prd-geokontrol/prd-geokontrol.md#invariants)), métrica incompleta marcada ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)), aislamiento por empresa ([INV-15](../../../prd-geokontrol/prd-geokontrol.md#invariants)) y sin fechas retroactivas ([INV-18](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **Decisiones asentadas que no se reabren (ticket, PRD de la iniciativa y OQ-11 del 2026-12-14):**
  - La salida a cargar es un viaje propio que sale y vuelve al centro de distribución, sin encadenarse con un viaje de reparto.
  - La salida se registra antes de cargar y la captura es del supervisor, no del operador.
  - La carga se captura al regreso con litros, costo, odómetro y comprobante; no hay fechas retroactivas ([INV-18](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
  - Dos cargas consecutivas de una unidad definen un tramo de consumo y el consumo se reparte entre los viajes contenidos, marcado como reparto ([INV-7](../../../prd-geokontrol/prd-geokontrol.md#invariants)); los kilómetros salen de la telemetría de `E05`.
  - Cada unidad tiene un rendimiento de referencia fijado por gerencia y administrado por el administrador en el catálogo de unidades; se guarda en litros por 100 km y se muestra en km/L con una sola conversión; el promedio de flota es contexto calculado por el sistema, no la vara; cada comparación conserva la referencia con la que se hizo; una unidad sin referencia se marca «sin referencia» y su comparación queda incompleta ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **Fuera de alcance de esta épica:**
  - Sensor de tanque y captura del operador en campo (non-goals del ticket).
  - Reportes históricos multi-periodo y comparación entre periodos: `epic-comparacion-historica` (`E06`).
  - Vista completa de viaje planeado contra real: `epic-planeado-contra-real` (`E08`).
  - La parada de gasolinera dentro de la secuencia de un viaje de reparto ya la entrega `E02`; cómo convive con la salida a cargar de `E04` se decide en `E04-OQ-01`.
- **Punto de partida en el código:** existen los viajes y sus paradas (`trips`, `trip_stops`, `trip_planned_routes`), el catálogo de unidades sin columna de rendimiento (`units`) y el veredicto de continuidad por viaje (`trip_verdicts`); no existe módulo `combustible`. `E09` dejó aparcado el rendimiento de referencia de la unidad en km/L; la decisión del 2026-12-14 fija L/100 km como unidad canónica de guardado.
- **Convenciones heredadas de la espina:** litros con dos decimales, dinero en decimal exacto y todo instante en UTC con zona; la aplicación opera en `America/Mexico_City`.

## Invariants

Esta épica no agrega invariantes locales. Rigen, sin reescritura, el [consumo como reparto (INV-7)](../../../prd-geokontrol/prd-geokontrol.md#invariants), la [métrica incompleta marcada (INV-9)](../../../prd-geokontrol/prd-geokontrol.md#invariants), el [aislamiento por empresa (INV-15)](../../../prd-geokontrol/prd-geokontrol.md#invariants) —cumplido por instalación con `AD-1`— y la [regla sin fechas retroactivas (INV-18)](../../../prd-geokontrol/prd-geokontrol.md#invariants). Su texto vive en el PRD de la iniciativa y cada requisito de esta épica que los toca los cita.

## Journeys and flows

### E04-UJ-1 — El supervisor registra la salida a cargar y captura la carga al regreso

- **Protagonista:** `supervisor` en `apps/web`, en la superficie Combustible (`E04`).
- **Inicio:** antes de que la unidad salga a cargar combustible desde el centro de distribución.
- **Recorrido:**
  1. Registra la salida a cargar como viaje propio de la unidad, sin encadenarlo con un viaje de reparto; el viaje sale y vuelve al centro de distribución (`E04-REQ-01`, `E04-REQ-02`, `E04-REQ-03`, `E04-REQ-04`). Cómo nace, si exige gasolinera del catálogo y cómo cumple el ciclo normal de arranque y cierre queda en `E04-OQ-01`.
  2. La unidad regresa al centro de distribución; el supervisor recibe el comprobante del operador y abre la captura de la carga (`E04-REQ-06`, `E04-REQ-09`).
  3. Captura litros, costo, odómetro y comprobante; el sistema asocia la carga a la unidad y guarda autor y hora de captura en UTC; una fecha anterior a la captura se rechaza (`E04-REQ-07`, `E04-REQ-08`, `E04-REQ-10`, `E04-REQ-11`, `E04-REQ-12`).
  4. **Momento de valor:** la carga queda guardada con sus valores y su comprobante, por ejemplo 42.50 L, costo 1,062.50 y odómetro 128,450 km; si es la segunda carga consecutiva de la unidad, cierra un tramo de consumo (`E04-REQ-13`). Campos obligatorios, formato de comprobante, moneda y corrección quedan en `E04-OQ-04`.
- **Resolución y diferencias de rol:** el supervisor consulta la carga guardada; el dueño la consulta en solo lectura; el administrador no captura cargas ni opera el viaje; el operador no tiene superficie de captura.

### E04-UJ-2 — El tramo reparte el consumo entre los viajes

- **Protagonista:** `supervisor` (y después el dueño) al cerrarse el tramo de una unidad.
- **Inicio:** la unidad registra su segunda carga consecutiva.
- **Recorrido:**
  1. El sistema cierra el tramo de consumo entre las dos cargas consecutivas y lo ancla a la unidad, nunca al dispositivo ni al operador (`E04-REQ-13`, `E04-REQ-14`). Lo que pasa con la primera carga y las reglas de odómetro quedan en `E04-OQ-02`.
  2. Asocia los viajes de la unidad contenidos en el tramo y obtiene los kilómetros de cada viaje desde la telemetría de `E05`; lee el veredicto de continuidad guardado de cada viaje (`E04-REQ-15`, `E04-REQ-17`, `E04-REQ-20`). La regla de inclusión, el consumo de los viajes de carga y la diferencia entre odómetro y telemetría quedan en `E04-OQ-03`.
  3. Reparte litros y costo entre los viajes en proporción a sus kilómetros de telemetría y guarda la atribución por viaje (`E04-REQ-16`, `E04-REQ-19`).
  4. **Momento de valor:** el supervisor o el dueño abre un viaje y ve el combustible atribuido marcado como «18.4 L (reparto del tramo)», con su costo, siempre como reparto y nunca como medición directa (`E04-REQ-18`, [INV-7](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
  5. Si un viaje del tramo tiene telemetría incompleta, el tramo queda marcado como incompleto y no se muestra comparable a uno completo (`E04-REQ-21`, `E04-REQ-22`, [INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)); la marca y su alcance exactos quedan en `E04-OQ-06`.
- **Resolución y diferencias de rol:** el tramo cerrado queda guardado con su reparto; el supervisor y el dueño lo consultan en solo lectura.

### E04-UJ-3 — El dueño compara el consumo del tramo contra la referencia de la unidad

- **Protagonista:** `dueño` en su vista de solo lectura, con el `supervisor` viendo la misma comparación en su superficie de combustible.
- **Inicio:** existe un tramo cerrado de una unidad y la unidad tiene rendimiento de referencia.
- **Recorrido:**
  1. El dueño abre la unidad y su tramo; ve el consumo del tramo comparado contra el rendimiento de referencia de la unidad, mostrado en km/L con una sola conversión desde litros por 100 km (`E04-REQ-29`, `E04-REQ-30`, `E04-REQ-33`). La fórmula, la agrupación y el detalle de cada vista quedan en `E04-OQ-05`.
  2. Cada comparación conserva guardada la referencia con la que se calculó; si el administrador cambia la referencia después, la comparación anterior conserva la suya (`E04-REQ-31`).
  3. El promedio de flota aparece como contexto, nunca como la vara de juicio de la unidad (`E04-REQ-34`).
  4. Si la unidad no tiene rendimiento de referencia, el sistema la marca «sin referencia» y la comparación del tramo queda incompleta, no comparable a una completa (`E04-REQ-32`, `E04-REQ-22`, [INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)). Si además falta telemetría en un viaje, aplica la marca de `E04-OQ-06`.
  5. **Momento de valor:** el dueño responde por la unidad sin pedirle el informe a nadie y sin trabajo manual (`E04-REQ-35`, `OKR-2`); el supervisor ve la misma comparación desde su superficie; el dueño no puede editar la referencia (`E04-REQ-24`, `E04-REQ-28`).
- **Resolución:** la comparación queda disponible para ambos roles en solo lectura, con la referencia que usó y la marca de completitud que le toque.

### E04-UJ-4 — El administrador fija el rendimiento de referencia de una unidad

- **Protagonista:** `administrador` en el catálogo de unidades de la consola de administración.
- **Inicio:** abre el catálogo de unidades para fijar o ajustar el rendimiento de referencia de una unidad.
- **Recorrido:**
  1. Selecciona la unidad y captura o edita su rendimiento de referencia en litros por 100 km (`E04-REQ-25`, `E04-REQ-26`, `E04-REQ-29`).
  2. Guarda el cambio; el sistema registra autor y hora (`E04-REQ-27`).
  3. **Momento de valor:** el supervisor y el dueño ven la referencia en km/L con una sola conversión, y las comparaciones nuevas la usan; las anteriores conservan la referencia con la que se calcularon (`E04-REQ-30`, `E04-REQ-31`).
  4. Si la unidad queda sin referencia, el sistema la marca «sin referencia» y su comparación queda incompleta (`E04-REQ-32`).
- **Resolución y diferencias de rol:** la referencia queda administrada por el administrador; el dueño y el supervisor solo la consultan; el administrador no captura cargas ni viajes.

```mermaid
flowchart TD
  A["Supervisor registra salida a cargar como viaje propio"] --> B["Unidad sale y vuelve al centro"]
  B --> C["Supervisor captura carga: litros, costo, odómetro y comprobante"]
  C --> D{"¿Es la segunda carga consecutiva?"}
  D -->|"No: primera carga (E04-OQ-02)"| E["Regla de primer tramo abierta"]
  D -->|"Sí"| F["Cierra Tramo de consumo de la Unidad"]
  F --> G["Asocia viajes contenidos y lee km de telemetría E05"]
  G --> H["Reparte litros y costo por km: «reparto del tramo» (INV-7)"]
  F --> I["Compara consumo del tramo contra rendimiento de referencia"]
  I --> J{"¿Hay referencia y telemetría completa?"}
  J -->|"Sí"| K["Comparación completa"]
  J -->|"No"| L["«sin referencia» o incompleta, no comparable (INV-9)"]
```

## Rules, edge cases and failure modes

| Caso | Comportamiento del producto |
|---|---|
| Carga con fecha anterior a la captura | Se rechaza; la fecha de la carga nunca precede a su captura ([INV-18](../../../prd-geokontrol/prd-geokontrol.md#invariants), `E04-REQ-10`). |
| Salida a cargar | Es un viaje propio que sale y vuelve al centro de distribución, sin encadenarse con un viaje de reparto (`E04-REQ-01`..`E04-REQ-03`); su alta, gasolinera y ciclo normal quedan en `E04-OQ-01`. |
| Parada de gasolinera dentro de un viaje de reparto | La entrega `E02`; su convivencia con la salida a cargar de `E04` se decide en `E04-OQ-01`. |
| Primera carga de la unidad | Regla pendiente en `E04-OQ-02`; la épica solo fija que dos cargas consecutivas cierran un tramo (`E04-REQ-13`). |
| Odómetro faltante o decreciente | Validación pendiente en `E04-OQ-02`; el odómetro forma parte de la captura (`E04-REQ-07`). |
| Carga guardada: corrección | Pendiente en `E04-OQ-04`; toda carga guarda autor y hora de captura (`E04-REQ-11`). |
| Comprobante y moneda | El comprobante forma parte de la carga (`E04-REQ-08`); si es fotografía o referencia física, y la moneda y formato del costo, quedan en `E04-OQ-04`. |
| Tramo sin viajes contenidos o con viajes de carga | Regla de inclusión pendiente en `E04-OQ-03`; la atribución se hace sobre los viajes asociados (`E04-REQ-15`, `E04-REQ-16`). |
| Diferencia entre odómetro y telemetría | Pendiente en `E04-OQ-03`; los kilómetros del reparto salen de la telemetría de `E05` (`E04-REQ-17`). |
| Viaje con telemetría incompleta | El tramo se marca incompleto y no se muestra comparable a uno completo (`E04-REQ-21`, `E04-REQ-22`); la marca exacta queda en `E04-OQ-06`. |
| Unidad sin rendimiento de referencia | Se marca «sin referencia» y la comparación del tramo queda incompleta (`E04-REQ-32`). |
| Cambio de referencia de la unidad | Las comparaciones nuevas usan la nueva; las anteriores conservan la referencia con la que se calcularon (`E04-REQ-31`). |
| Cómo se compara y qué ve cada rol | El tramo se compara contra la referencia de la unidad (`E04-REQ-33`); la fórmula, el promedio de flota y las vistas de supervisor y dueño quedan en `E04-OQ-05`. |
| Promedio de flota | Es contexto calculado por el sistema, nunca la vara de comparación de la unidad (`E04-REQ-34`); su cálculo y agrupación quedan en `E04-OQ-05`. |
| Consulta entre empresas | Cada consulta queda limitada a los datos de una empresa ([INV-15](../../../prd-geokontrol/prd-geokontrol.md#invariants)); `AD-1` lo cumple por instalación. |
| Unidades y decimales | Litros con dos decimales y dinero en decimal exacto (convenciones de la espina); moneda y formato de captura en `E04-OQ-04`. |

```mermaid
stateDiagram-v2
  [*] --> abierto : primera carga (regla en E04-OQ-02)
  abierto --> cerrado : siguiente carga consecutiva de la Unidad
  cerrado --> [*]
```

## Requirements

### Salida a cargar

- **E04-REQ-01 — Salida como viaje propio:** El sistema shall registrar la salida a cargar combustible como un Viaje propio de la Unidad.
- **E04-REQ-02 — Salida y regreso al centro:** El sistema shall iniciar y terminar el Viaje de carga de combustible en el centro de distribución.
- **E04-REQ-03 — Sin encadenar con reparto:** El sistema shall no encadenar el Viaje de carga de combustible con un Viaje de reparto.
- **E04-REQ-04 — Salida registrada antes de cargar:** WHEN el supervisor registra la salida a cargar combustible, el sistema shall guardarla antes de capturar la Carga de combustible.
- **E04-REQ-05 — Captura solo del supervisor:** IF un Usuario distinto de `supervisor` intenta registrar la salida o capturar la Carga de combustible, THEN el sistema shall rechazar la acción.
- **E04-REQ-06 — Operador sin captura de combustible:** El sistema shall no ofrecer la captura de la Carga de combustible en la aplicación del operador.

### Carga de combustible

- **E04-REQ-07 — Litros, costo y odómetro:** El sistema shall registrar en cada Carga de combustible los litros, el costo y el odómetro.
- **E04-REQ-08 — Comprobante de la carga:** El sistema shall registrar el comprobante de cada Carga de combustible.
- **E04-REQ-09 — Captura al regreso:** WHEN la Unidad regresa al centro de distribución, el sistema shall permitir al supervisor capturar la Carga de combustible.
- **E04-REQ-10 — Fecha no retroactiva:** IF la fecha de la Carga de combustible es anterior a su captura, THEN el sistema shall rechazar la Carga de combustible ([INV-18](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E04-REQ-11 — Autor y hora de captura:** WHEN los datos de la Carga de combustible son válidos, el sistema shall guardar autor y hora de captura en UTC.
- **E04-REQ-12 — Carga anclada a la unidad:** El sistema shall asociar cada Carga de combustible a la Unidad que la recibe.

### Tramo de consumo y reparto

- **E04-REQ-13 — Dos cargas consecutivas:** WHEN una Unidad registra dos Cargas de combustible consecutivas, el sistema shall cerrar un Tramo de consumo entre ambas.
- **E04-REQ-14 — Tramo anclado a la unidad:** El sistema shall anclar cada Tramo de consumo a la Unidad, nunca al dispositivo ni al operador.
- **E04-REQ-15 — Viajes contenidos en el tramo:** El sistema shall asociar al Tramo de consumo los Viajes de la Unidad que correspondan a su intervalo.
- **E04-REQ-16 — Reparto de litros y costo:** WHEN el Tramo de consumo se cierra, el sistema shall repartir sus litros y su costo entre los Viajes asociados en proporción a sus kilómetros.
- **E04-REQ-17 — Kilómetros desde telemetría:** El sistema shall obtener de la telemetría de E05 los kilómetros de cada Viaje para el reparto.
- **E04-REQ-18 — Reparto marcado:** El sistema shall mostrar cada atribución por Viaje como «reparto del tramo», nunca como medición directa ([INV-7](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E04-REQ-19 — Atribución guardada:** El sistema shall guardar la atribución de consumo por Viaje al cerrar el Tramo de consumo.
- **E04-REQ-20 — Veredicto guardado como puerta:** El sistema shall leer el Veredicto de continuidad guardado de cada Viaje para calcular el reparto del Tramo de consumo.
- **E04-REQ-21 — Tramo con telemetría incompleta:** IF un Viaje del Tramo de consumo tiene telemetría incompleta, THEN el sistema shall marcar el Tramo de consumo como incompleto ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E04-REQ-22 — Métrica incompleta no comparable:** El sistema shall no mostrar una métrica incompleta como comparable a una completa ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E04-REQ-23 — Consulta del supervisor:** El sistema shall permitir al supervisor consultar las Cargas de combustible y los Tramos de consumo.

### Rendimiento de referencia y comparación

- **E04-REQ-24 — Consulta del dueño:** El sistema shall permitir al dueño consultar en solo lectura las Cargas de combustible, los Tramos de consumo y la vista global.
- **E04-REQ-25 — Referencia configurable por unidad:** El sistema shall permitir configurar un rendimiento de referencia por Unidad.
- **E04-REQ-26 — Administración del administrador:** El sistema shall permitir solo al `administrador` fijar y editar el rendimiento de referencia en el catálogo de unidades.
- **E04-REQ-27 — Autor y hora de la referencia:** WHEN el administrador guarda un rendimiento de referencia, el sistema shall registrar autor y hora del cambio.
- **E04-REQ-28 — Dueño no edita la referencia:** IF el `dueño` intenta editar un rendimiento de referencia, THEN el sistema shall rechazar la acción.
- **E04-REQ-29 — Guardado en litros por 100 km:** El sistema shall guardar el rendimiento de referencia en litros por 100 km.
- **E04-REQ-30 — Presentación en km/L:** El sistema shall mostrar el rendimiento de referencia en km/L con una sola conversión.
- **E04-REQ-31 — Referencia conservada por comparación:** El sistema shall guardar en cada comparación el rendimiento de referencia con el que se calculó.
- **E04-REQ-32 — Sin referencia marcada:** IF la Unidad no tiene rendimiento de referencia, THEN el sistema shall marcarla como «sin referencia» y la comparación del Tramo quedará incompleta.
- **E04-REQ-33 — Comparación del tramo contra su referencia:** WHEN el Tramo de consumo está cerrado, el sistema shall comparar su consumo contra el rendimiento de referencia de la Unidad.
- **E04-REQ-34 — Promedio de flota como contexto:** El sistema shall calcular el promedio de flota como contexto y nunca como la vara de comparación de la Unidad.
- **E04-REQ-35 (OKR-2) — Comparación por unidad sin trabajo manual:** El sistema shall dejar disponible la comparación de consumo por Unidad contra su rendimiento de referencia sin cálculo manual.

## Instrumentation

- **`OKR-2 / KR-2.1` (`E04-REQ-35 (OKR-2)`):** cada tramo cerrado guarda su reparto por viaje, la referencia usada y la marca de completitud; la lectura mensual del informe generado por el sistema es de `E06`, leída por el dueño. La comparación por unidad debe poder verse sin calcular nada a mano.
- **Trazabilidad de capturas y cambios:** la captura de la carga guarda autor y hora UTC (`E04-REQ-11`), y el cambio del rendimiento de referencia guarda autor y hora (`E04-REQ-27`), para explicar después una diferencia contra la referencia.
- **Cobertura de referencia:** la comparación conserva la referencia con la que se hizo (`E04-REQ-31`), de modo que un cambio posterior no reescribe comparaciones anteriores; las unidades sin referencia se cuentan y se marcan «sin referencia» (`E04-REQ-32`).
- **Contramétrica «Viajes marcados sin telemetría»:** `E04` lee el Veredicto de continuidad guardado (`E04-REQ-20`) y marca los tramos con viajes de telemetría incompleta (`E04-REQ-21`, `E04-REQ-22`); la proporción de viajes y tramos incompletos se reporta para vigilar `KR-2.1`.
- **Datos que heredan otras épicas:** `E06` lee tramos cerrados, atribución guardada, referencia por comparación y veredicto para el informe mensual y multi-periodo; `E08` lee la atribución por viaje marcada como «reparto del tramo» y el veredicto para la ficha de viaje. `E04` no produce el informe mensual ni la vista planeado contra real.
- **Lectura de roles:** el supervisor consulta cargas y tramos; el dueño consulta en solo lectura y su vista global; el administrador administra la referencia en el catálogo de unidades; el operador no captura combustible.

## Seams

| Lado externo / épica | Qué cruza | Quién manda | Qué pasa si no está disponible |
|---|---|---|---|
| `E02` — despacho | Viajes, paradas de gasolinera del catálogo, viaje especial solo de carga y su ciclo de vida | `E02` entrega el Viaje y sus paradas; `E04` registra la salida a cargar y la captura de la carga. La convivencia exacta se cierra en `E04-OQ-01` | Sin viaje de carga no hay salida registrada; `E04` no modifica la parada de gasolinera de un viaje de reparto |
| `E05` — seguimiento en vivo | Kilómetros por viaje desde la telemetría y Veredicto de continuidad guardado (`AD-6`) | `E05` produce puntos y veredicto; `E04` los lee sin recalcularlos | Si falta telemetría o el veredicto es incompleto, el tramo se marca incompleto y no se muestra comparable (`E04-REQ-21`, `E04-REQ-22`, [INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)) |
| `E09` / administración — catálogo de unidades | Rendimiento de referencia por unidad, en litros por 100 km, administrado por el administrador | El `administrador` lo mantiene desde el catálogo; `E04` lo consume y exige la captura (`E04-REQ-25`..`E04-REQ-30`) | Sin referencia la unidad se marca «sin referencia» y su comparación queda incompleta (`E04-REQ-32`); `E09` dejó la columna aparcada y `E04` la reclama |
| `E06` — comparación histórica | Tramos cerrados, reparto guardado, referencia por comparación y veredicto para el informe mensual y multi-periodo | `E04` produce los datos; `E06` produce la comparación histórica | Sin `E04` no hay consumo atribuido por viaje que comparar; `E04` no genera el informe multi-periodo |
| `E08` — planeado contra real | Atribución de combustible por viaje marcada como «reparto del tramo» y veredicto | `E04` la deja guardada; `E08` la muestra en la ficha del viaje | La ficha del viaje pierde el combustible atribuido; `E08` no recalcula el reparto |
| `E01` / sesión y roles (`AD-14`) | Sesión web y roles `supervisor`, `dueño` y `administrador` | `E01` autentica y autoriza; `E04` aplica permisos de captura, consulta y administración | Sin sesión válida no hay acceso; un rol sin permiso recibe rechazo (`E04-REQ-05`, `E04-REQ-28`) |
| `E03` — app del operador | Comprobante físico que el operador entrega al supervisor al regreso | `E03` no captura combustible; el supervisor captura en `E04` | El comprobante se registra en la captura del supervisor; no hay captura del operador (`E04-REQ-06`) |

## Product specifics

No aplica: la épica no usa modelos generativos, no es producto de consumo ni hardware embebido; es operación web interna de registro y consulta de combustible.

## Changes to the parent

Deltas propuestos a documentos existentes; no se editaron tickets, la épica ni el PRD de la iniciativa en esta corrida y requieren confirmación del dueño antes de aplicarse:

- **OQ-11 cerrada (dueño, 2026-12-14) — rendimiento de referencia:** el PRD de la iniciativa debe sumarla a sus decisiones cerradas con el mismo texto de las notas de la iniciativa: referencia por unidad fijada por gerencia y administrada por el administrador en el catálogo de unidades; guardado en litros por 100 km y mostrado en km/L con una sola conversión; promedio de flota como contexto, no como vara; cada comparación conserva su referencia; sin referencia la unidad se marca «sin referencia» y su comparación queda incompleta ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **Sustantivo `Unidad` ampliado:** el PRD de la iniciativa debe mencionar en `Unidad` su rendimiento de referencia configurable (litros por 100 km) como atributo administrado por el administrador en el catálogo de unidades; no cambia el sustantivo ni su pivote. Los sustantivos `Carga de combustible` y `Tramo de consumo` ya existen con sus estados.
- **Entrada `E04` del mapa de épicas:** ya registra la referencia configurable en litros por 100 km y el origen OQ-11; conviene añadir la presentación en km/L con una sola conversión, el promedio de flota como contexto y la marca «sin referencia» con comparación incompleta.
- **`E09` — rendimiento de referencia aparcado:** `epic-catalogos-operativos` dejó aparcado el rendimiento de referencia porque no había requisito, columna ni unidad canónica; OQ-11 fija la unidad canónica en litros por 100 km y esta épica aporta los requisitos `E04-REQ-25`..`E04-REQ-30`. La captura y edición viven en el catálogo de unidades del administrador; Sofía debe coordinar si esa parte se implementa como requisito de `E04` o como extensión del catálogo de `E09` ya cerrado.
- **Espina de arquitectura — `AD-6` y Contract Index:** `AD-6` (veredicto se guarda por viaje) hoy ata `E05, E06, E08`; debe sumar `E04` porque el reparto lee el veredicto guardado (`E04-REQ-20`). La fila «Veredicto de continuidad por viaje» del Contract Index debe listar también a `E04`. No cambia la regla ni el esquema de `trip_verdicts`.
- **Espina de arquitectura — catálogo de unidades:** el contrato de catálogos (`AD-25`/`E02`, administrado por `E09`) suma la columna del rendimiento de referencia en litros por 100 km; el administrador la edita y el despacho la ignora. El diseño técnico de `E04` define nombre, precisión y validación de la columna; no se reabre `E02`.
- **Sistema UX (`EXPERIENCE.md`):** la línea 95 todavía dice «registra salidas de combustible encadenadas si aplica (E02, E04)» y la línea 97 dice «al regresar la unidad al almacén»; contradicen la `[INV-21 retirada]`, el viaje propio sin encadenar y el centro de distribución como origen y destino. Además, la navegación del dueño no lista una superficie Combustible: qué ve cada rol en `E04` se cierra en `E04-OQ-05` antes de ajustar `EXPERIENCE.md`.
- **Sin cambios en OKRs, invariantes ni otros sustantivos:** `KR-2.1`, `INV-7`, `INV-9`, `INV-15`, `INV-18`, `CAP-6` y los sustantivos `Carga de combustible` y `Tramo de consumo` se mantienen como están en el padre.

## Chunky story slice map

| Historia | Resultado verificable de punta a punta | Recorridos |
|---|---|---|
| **E04-S1 — Salida a cargar y captura de la carga al regreso** | El supervisor registra la salida a cargar como viaje propio de la unidad, que sale y vuelve al centro de distribución sin encadenarse con reparto; al regreso captura litros, costo, odómetro y comprobante con autor y hora, el sistema rechaza fechas retroactivas y guarda la carga asociada a la unidad; el operador no captura y otros roles no registran la salida. | `E04-UJ-1` |
| **E04-S2 — Tramo entre cargas y reparto del consumo por viaje** | Dos cargas consecutivas de la unidad cierran un tramo; el sistema asocia los viajes contenidos, obtiene sus kilómetros de la telemetría de `E05`, lee su veredicto de continuidad, reparte litros y costo en proporción a los kilómetros y guarda la atribución por viaje mostrada como «reparto del tramo»; un tramo con viaje de telemetría incompleta queda marcado como incompleto y no comparable; el supervisor consulta cargas y tramos. | `E04-UJ-2` |
| **E04-S3 — Rendimiento de referencia y comparación del tramo** | El administrador fija y edita el rendimiento de referencia por unidad en litros por 100 km con autor y hora; el sistema lo muestra en km/L con una sola conversión; el tramo cerrado se compara contra la referencia de la unidad y cada comparación conserva su referencia; sin referencia la unidad se marca «sin referencia» y su comparación queda incompleta; el promedio de flota es contexto; el supervisor y el dueño consultan la comparación en solo lectura y el dueño no edita la referencia; la comparación queda disponible por unidad sin trabajo manual. | `E04-UJ-3`, `E04-UJ-4` |

Las preguntas `E04-OQ-01`..`E04-OQ-07` pueden precisar o añadir requisitos dentro de estas historias antes de refinarlas; ninguna deja requisitos escritos sin dueño.

### 100% REQ Coverage Matrix

| Requisito / Invariante | Historia dueña |
|---|---|
| `E04-REQ-01` — Salida como viaje propio | `E04-S1` |
| `E04-REQ-02` — Salida y regreso al centro | `E04-S1` |
| `E04-REQ-03` — Sin encadenar con reparto | `E04-S1` |
| `E04-REQ-04` — Salida registrada antes de cargar | `E04-S1` |
| `E04-REQ-05` — Captura solo del supervisor | `E04-S1` |
| `E04-REQ-06` — Operador sin captura de combustible | `E04-S1` |
| `E04-REQ-07` — Litros, costo y odómetro | `E04-S1` |
| `E04-REQ-08` — Comprobante de la carga | `E04-S1` |
| `E04-REQ-09` — Captura al regreso | `E04-S1` |
| `E04-REQ-10` — Fecha no retroactiva | `E04-S1` |
| `E04-REQ-11` — Autor y hora de captura | `E04-S1` |
| `E04-REQ-12` — Carga anclada a la unidad | `E04-S1` |
| `E04-REQ-13` — Dos cargas consecutivas | `E04-S2` |
| `E04-REQ-14` — Tramo anclado a la unidad | `E04-S2` |
| `E04-REQ-15` — Viajes contenidos en el tramo | `E04-S2` |
| `E04-REQ-16` — Reparto de litros y costo | `E04-S2` |
| `E04-REQ-17` — Kilómetros desde telemetría | `E04-S2` |
| `E04-REQ-18` — Reparto marcado | `E04-S2` |
| `E04-REQ-19` — Atribución guardada | `E04-S2` |
| `E04-REQ-20` — Veredicto guardado como puerta | `E04-S2` |
| `E04-REQ-21` — Tramo con telemetría incompleta | `E04-S2` |
| `E04-REQ-22` — Métrica incompleta no comparable | `E04-S2`, `E04-S3` |
| `E04-REQ-23` — Consulta del supervisor | `E04-S2` |
| `E04-REQ-24` — Consulta del dueño | `E04-S3` |
| `E04-REQ-25` — Referencia configurable por unidad | `E04-S3` |
| `E04-REQ-26` — Administración del administrador | `E04-S3` |
| `E04-REQ-27` — Autor y hora de la referencia | `E04-S3` |
| `E04-REQ-28` — Dueño no edita la referencia | `E04-S3` |
| `E04-REQ-29` — Guardado en litros por 100 km | `E04-S3` |
| `E04-REQ-30` — Presentación en km/L | `E04-S3` |
| `E04-REQ-31` — Referencia conservada por comparación | `E04-S3` |
| `E04-REQ-32` — Sin referencia marcada | `E04-S3` |
| `E04-REQ-33` — Comparación del tramo contra su referencia | `E04-S3` |
| `E04-REQ-34` — Promedio de flota como contexto | `E04-S3` |
| `E04-REQ-35 (OKR-2)` — Comparación por unidad sin trabajo manual | `E04-S3` |
| `INV-7` — Consumo como reparto | `E04-S2` |
| `INV-9` — Métrica incompleta marcada | `E04-S2`, `E04-S3` |
| `INV-15` — Aislamiento por empresa | `E04-S1`, `E04-S2`, `E04-S3` |
| `INV-18` — Sin fechas retroactivas | `E04-S1` |

Cobertura: 35/35 requisitos, 1/1 medición `OKR-2` y 4/4 invariantes vinculantes con historia dueña.

## Open questions

Ninguna de estas preguntas se decide en este PRD: se plantan al dueño y quedan abiertas hasta su respuesta. Las preguntas de detalle que bloquean comportamiento nuevo también bloquean los requisitos que se añadan al cerrarlas.

| ID | Pregunta de producto | Dueño de la respuesta | Cuándo se necesita | Bloquea |
|---|---|---|---|---|
| `E04-OQ-01` | **Salida a cargar:** ¿cómo nace (registro en despacho como viaje de tipo carga), exige gasolinera del catálogo como destino, exige arranque y cierre por el ciclo normal de viaje, y cómo convive con la parada de gasolinera dentro de un viaje de reparto que ya trae `E02`? | Dueño (gerencia) con el supervisor | Antes de refinar `E04-S1` | `E04-REQ-01`..`E04-REQ-06`, `E04-UJ-1`, `E04-S1` |
| `E04-OQ-02` | **Tramo y odómetro:** ¿qué define el tramo (llenado a llenado u otra regla), qué pasa con la primera carga, el odómetro es obligatorio y no decreciente, y qué ocurre con cargas con odómetro faltante? | Dueño (gerencia) | Antes de refinar `E04-S2` | `E04-REQ-13`..`E04-REQ-15`, `E04-UJ-2`, `E04-S2` |
| `E04-OQ-03` | **Reparto y kilómetros:** ¿qué viajes entran (por hora de inicio, fin o solape), los viajes de carga consumen del tramo, qué kilómetros se usan por viaje y cuáles para el total del tramo, y cómo se maneja la diferencia entre odómetro y telemetría? | Dueño (gerencia); conciliación odómetro–telemetría con el arquitecto | Antes de refinar `E04-S2` | `E04-REQ-15`..`E04-REQ-17`, `E04-UJ-2`, `E04-S2` |
| `E04-OQ-04` | **Captura de la carga:** ¿qué campos son obligatorios y cuáles opcionales, el comprobante es fotografía o solo referencia física, cómo se capturan fecha y hora de la carga, qué moneda y formato tiene el costo, y una carga guardada se corrige? | Dueño (gerencia) con el supervisor | Antes de refinar `E04-S1` | `E04-REQ-07`..`E04-REQ-11`, `E04-UJ-1`, `E04-S1` |
| `E04-OQ-05` | **Comparación y vistas:** ¿cómo se compara un tramo contra la referencia en `E04`, cómo se calcula y agrupa el promedio de flota, y qué ve el supervisor y qué ve el dueño? | Dueño (gerencia) | Antes de refinar `E04-S3` | `E04-REQ-23`, `E04-REQ-24`, `E04-REQ-31`, `E04-REQ-33`..`E04-REQ-35`, `E04-UJ-3`, `E04-S3` |
| `E04-OQ-06` | **Marca de incompleto:** cuando falta telemetría, ¿qué se marca como incompleto y cómo se muestra para que no se compare con una métrica completa? | Dueño (gerencia) con el arquitecto | Antes de refinar `E04-S2` y `E04-S3` | `E04-REQ-20`..`E04-REQ-22`, `E04-UJ-2`, `E04-UJ-3` |
| `E04-OQ-07` | **Banda objetivo de `KR-2.1`:** ¿a qué banda apunta `E04` (`Passable`, `Good` o `Excellent`) y qué parte de la medición mensual queda en `E04` frente a `E06`? | Dueño (gerencia) | Antes de aceptar el corte de historias | `E04-REQ-35 (OKR-2)`, `E04-S3` |

**Diferido fuera de la épica:** sensor de tanque y captura del operador (non-goals del ticket); comparación multi-periodo e informe histórico (`epic-comparacion-historica`, `E06`); vista completa de viaje planeado contra real (`epic-planeado-contra-real`, `E08`); administración de la parada de gasolinera dentro de un viaje de reparto (`E02`), cuya convivencia con la salida a cargar queda en `E04-OQ-01`.
