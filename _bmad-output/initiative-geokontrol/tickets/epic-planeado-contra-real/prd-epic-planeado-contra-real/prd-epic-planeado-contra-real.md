---
title: "E08: Planeado contra real — Epic PRD"
template: prd-epic
label: "Epic PRD"
version: 1.0.0
description: "One capability's requirements, with or without a parent PRD: journeys, EARS requirements, rules, measures."
not_for: "Work with several capabilities, which needs its outcomes and epic map first (`prd`); a hobby project, or an idea to try before committing (`prototype-plan`); a single story, which is a story ticket from Sofia (`bmad-agent-po`); a regulated or contracted baseline (`srs`)."
agents: [bmad-agent-pm]
facilitation_order: [context, invariants, journeys-and-flows, rules-edge-cases-and-failure-modes, requirements, instrumentation, seams, product-specifics, changes-to-the-parent, chunky-story-slice-map, open-questions]
guidance: C:/Users/rodro/Documents/workspace/Proyectos-Spec-Driven/BMAD/Geokontrol/.agents/skills/bmod-method/doc-templates/guidance-method.md
rubric: C:/Users/rodro/Documents/workspace/Proyectos-Spec-Driven/BMAD/Geokontrol/.agents/skills/bmod-method/doc-templates/rubric-planning.md
lint: uv run "{project-root}/_bmad/method/scripts/spec_lint.py" "{doc}"
status: final
created: "2026-12-17"
updated: "2026-12-17"
view: offer
mode: freeform
sources:
  - "_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/epic-planeado-contra-real.md"
  - "_bmad-output/initiative-geokontrol/initiative-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md (E08, CAP-10, UJ-2, OKR-1/KR-1.1, INV-7, INV-9, INV-10, INV-15)"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md (AD-1, AD-2, AD-6, AD-10, AD-14, Contract Index)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml (TripFuelAttribution y reparto_del_tramo)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/prd-epic-combustible/prd-epic-combustible.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md (AD-31, AD-35, AD-37, AD-38)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml (track, geofence_events, trip_verdicts)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml (trip_clock, trip_planned_routes, trip_stops)"
  - "_bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md"
  - "apps/api/src/telemetry/trip-track.ts, infra/migrations/202612090003_dispatch_trips.sql y 202612110010_trip_verdicts.sql"
  - "Respuestas del dueño al refinamiento de E08 (2026-12-17)"
---

# E08: Planeado contra real — Epic PRD

## Table of Contents

- [Context](#context) — objetivo, `CAP-10`, `OKR-1 / KR-1.1`, decisiones del 2026-12-17, supuestos y fuera de alcance
- [Invariants](#invariants) — invariantes del padre que obligan esta épica
- [Journeys and flows](#journeys-and-flows) — tres recorridos del dueño y del supervisor
- [Rules, edge cases and failure modes](#rules-edge-cases-and-failure-modes) — bordes, signos, incompletos y reconciliación
- [Requirements](#requirements) — 57 requisitos atómicos en sintaxis EARS
- [Instrumentation](#instrumentation) — medición de `KR-1.1`, contramétrica y datos para `E06`
- [Seams](#seams) — costuras con `E02`, `E03`, `E04`, `E05`, `E07`, `E01`, `E06` y OSRM
- [Product specifics](#product-specifics) — no aplica
- [Changes to the parent](#changes-to-the-parent) — deltas propuestos al PRD de la iniciativa y a la espina
- [Chunky story slice map](#chunky-story-slice-map) — tres historias y matriz de cobertura
- [Open questions](#open-questions) — siete decisiones cerradas, compuertas pendientes y dependencias

## Context

- **Documento padre:** [PRD de la iniciativa](../../../prd-geokontrol/prd-geokontrol.md) · [Ticket de la épica](../epic-planeado-contra-real.md) · [Espina de arquitectura](../../../arch-spine-geokontrol/arch-spine-geokontrol.md).
- **Objetivo de la épica:** el dueño o el supervisor abre cualquier viaje pasado cerrado y consulta en una sola vista precalculada el tiempo planeado contra el real por viaje y por pedido, la trayectoria real frente al corredor planeado y el combustible atribuido como reparto del tramo, con el veredicto de continuidad como puerta, sin reprocesar historia ni llamar al operador.
- **Capacidad cubierta:** Comparación planeado contra real de un viaje en tiempo, desvío y combustible ([CAP-10](../../../prd-geokontrol/prd-geokontrol.md#capabilities-matrix)).
- **OKR que mueve:** [OKR-1 / KR-1.1](../../../prd-geokontrol/prd-geokontrol.md#okrs) — «Tiempo para responder qué pasó en un viaje»: `Passable` ≤ 10 min; `Good` ≤ 2 min; `Excellent` ≤ 30 s; prueba cronometrada semanal sobre cinco viajes pasados al azar. `E08` apunta a `Good` y deja el sustrato de `Excellent` con la vista precalculada y materializada. `E08` no mide ni aprueba `KR-1.2`, que es del veredicto guardado de `E05`.
- **Invariantes vinculantes:** consumo como reparto ([INV-7](../../../prd-geokontrol/prd-geokontrol.md#invariants)), métrica incompleta marcada ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)), ruta planeada intacta ([INV-10](../../../prd-geokontrol/prd-geokontrol.md#invariants)), aislamiento por empresa ([INV-15](../../../prd-geokontrol/prd-geokontrol.md#invariants)). Como lectura de datos ya escritos, también respeta fuente declarada (`INV-1`), hora por fuente (`INV-2`), el arribo como evidencia sin mover el pedido (`INV-4`), cierre trazable (`INV-5`), puntos atrasados sin ruido (`INV-6`), ruteo solo por el backend (`INV-11`), ETA y alertas en el backend (`INV-13`) y punto de telemetría inmutable (`INV-17`).
- **Límite de la épica:** `E08` lee datos de `E02`, `E04` y `E05`; no recalcula ni modifica telemetría, ruta planeada, veredicto ni atribución de combustible. Lo incompleto se marca y no se presenta como comparable (`INV-9`). La atribución de combustible se muestra como «reparto del tramo» (`INV-7`). La ruta planeada no se toca (`INV-10`). Una instalación es una empresa (`AD-1`, `INV-15`). La comparación es por viaje, nunca entre periodos ni entre unidades; eso es `E06`.

**Decisiones cerradas con el dueño el 2026-12-17 (para que John cierre `E08-OQ-01`..`E08-OQ-07`):**

1. **Detalle por pedido:** se arma con el arribo por geocerca de parada de `E05` y, cuando exista un evento de entrega de `E03`, se muestra también su hora y su canal de captura (campo o mostrador) como evidencia adicional. `E03` no es requisito: sin él, el arribo de `E05` basta.
2. **Traza real como compuerta dura:** la primera historia (`E08-S1`) puede construirse, pero no pasa a `done` hasta capturar en la puerta Fase 1 de `E07` una traza real de al menos un viaje completo —puntos del localizador, eventos de geocerca y versión de ruta vigente—, guardarla como fixture y verificar de punta a punta sobre ella, además de los dobles. `E08` no se cierra sin eso. La captura sigue diferida en `E07`; hoy no existe el fixture real.
3. **Alcance temporal y selección:** cualquier viaje pasado cerrado; se elige por unidad y fecha (jornada) o desde la lista de viajes. La ventana inicial es de los últimos siete días calendario en `America/Mexico_City` y se puede ampliar a fechas anteriores dentro de la retención de telemetría de al menos tres años (`INV-20`). Incluye viajes de solo carga; los cancelados o con veredicto `excluido` se muestran marcados como no comparables con su motivo.
4. **Roles:** consultan el dueño y el supervisor, ambos en solo lectura. El vendedor y el administrador no acceden. Ningún rol edita ni recalcula desde la vista.
5. **Tráfico esperado frente a desvío:** el sistema no mide tráfico. Toda diferencia de tiempo real contra el tiempo planeado de OSRM se muestra como «diferencia esperada de tiempo», nunca como «desvío» ni con causa atribuida. «Desvío» es solo la salida geométrica sostenida del corredor de la ruta planeada —con su distancia y tiempo fuera—, evaluada con el ancho y la regla de histéresis de `E05` mediante el módulo compartido de geometría (`AD-10`).
6. **Desglose de tiempos:** por viaje, salida y regreso planeados contra `started_at` y `closed_at` reales, con la diferencia total; por pedido o parada, ETA planeado de la parada contra la hora real de arribo y su diferencia. No hay desglose separado de traslado frente a servicio ni de permanencia en la parada en esta épica.
7. **Base para `E06`:** `E08` deja en el módulo `análisis` un resumen materializado por viaje —tiempo por viaje y por pedido, desvío del corredor, referencia a la atribución de combustible y veredicto— y una API de consulta por viaje. `E06` lee ese resumen y agrega periodos sin recalcular nada.

**Supuestos de trabajo:**

- `E08` no llama a OSRM: el tiempo, la distancia y la geometría planeados ya vienen calculados y versionados por `E02` en `trip_planned_routes`. Si falta la ruta planeada vigente, la comparación se marca incompleta.
- El corredor y la distancia fuera del corredor se evalúan con puntos preferidos válidos según `E05` (`AD-31`); el mapa de trayectoria muestra los puntos guardados con su fuente declarada y distingue los puntos de corroboración o no válidos. El cálculo del desvío usa el módulo compartido de geometría y no toma los eventos de corredor de `E05` como métrica; los eventos de corredor de `E05` siguen siendo suyos para alertas en vivo. La entrada de geocerca de parada registrada por `E05` es la única evidencia de arribo; los puntos atrasados que `E05` inserta actualizan su veredicto, pero no crean eventos de parada.
- La ventana inicial y la selección por unidad y fecha usan `trips.operational_date`; la ventana inicial abarca los últimos siete días calendario, de hoy−6 a hoy inclusive, en `America/Mexico_City`.
- La versión de ruta planeada que se compara es la vigente que conserva `E02` para el viaje; `E02` no recalcula la ruta de un viaje `en_curso` (`AD-23`).
- El combustible atribuido solo existe cuando `E04` guardó la atribución en tramos cerrados; mientras el tramo esté abierto o no exista, la vista muestra «sin atribución» y no cero.
- Diferencia de tiempo firmada: positiva cuando lo real es posterior o más largo que el plan; negativa cuando es anterior o más corto. Instantes en UTC; fechas de filtro y presentación en `America/Mexico_City`.
- Si una parada de entrega agrupa varios pedidos, todos comparten la hora de arribo de la parada y cada pedido conserva su folio y estado. Los pedidos de un viaje con entrega parcial o cancelación aparecen con su estado actual de `E02`/`E03`; no se inventa un estado.

**Fuera de alcance de esta épica:**

- Comparación entre periodos, serie histórica multi-viaje o multi-unidad, informe mensual y banda de `KR-2.1`/`KR-2.2`: `epic-comparacion-historica` (`E06`).
- Recalcular o modificar telemetría, ruta planeada, veredicto de continuidad o atribución de combustible; cualquier corrección de datos se hace en su épica dueña (`E02`, `E04`, `E05`).
- Medir tráfico, consultar un proveedor de tráfico o descontar un margen de tráfico esperado: no existe esa fuente ni ese dato en esta épica.
- Capturar eventos de entrega, firmas o evidencia de campo: `E03`. Capturar cargas o corregir tramos: `E04`.
- Capturar, administrar o sustituir la traza real: la captura ocurre en la puerta Fase 1 de `E07` (`hoja-de-instalacion.md`) y `E08` solo la consume como fixture de aceptación.

**Punto de partida en el código:** hoy existen viajes, paradas con ETA planeado, pedidos por parada y versiones de ruta planeada (`trips`, `trip_stops`, `trip_stop_orders`, `trip_planned_routes`). También existen telemetría y eventos de geocerca con trayectoria real (`telemetry_points`, `geofence_events`, `GET /api/v1/telemetry/trips/:id/track`), el veredicto de continuidad guardado (`trip_verdicts`) y la atribución de combustible por viaje (`GET /api/v1/fuel/trips/:id/attribution`, `fuel_segment_trips`). No existe el módulo `análisis`, ni el resumen materializado por viaje, ni la vista `/analisis` más allá de un marcador de reemplazo; tampoco existen `E03` ni la traza real de `E07`.

## Invariants

Esta épica no agrega invariantes locales. Rigen, sin reescritura, el [consumo como reparto (INV-7)](../../../prd-geokontrol/prd-geokontrol.md#invariants), la [métrica incompleta marcada (INV-9)](../../../prd-geokontrol/prd-geokontrol.md#invariants), la [ruta planeada intacta (INV-10)](../../../prd-geokontrol/prd-geokontrol.md#invariants) y el [aislamiento por empresa (INV-15)](../../../prd-geokontrol/prd-geokontrol.md#invariants), cumplido por instalación con `AD-1`. El texto de estos invariantes vive en el PRD de la iniciativa, y cada requisito de esta épica que los toca los cita.

## Journeys and flows

### E08-UJ-1 — El dueño abre un viaje de la semana pasada y responde tiempo, desvío y combustible

- **Protagonista:** `dueño` en `apps/web`, sección Análisis; el `supervisor` recorre la misma vista en solo lectura.
- **Inicio:** el dueño quiere saber qué pasó en un viaje que ya ocurrió, sin llamar al operador ni pedir un informe.
- **Recorrido:**
  1. Abre Planeado contra real; la ventana inicial muestra los viajes cerrados de los últimos siete días calendario por `operational_date`. Elige la unidad y la fecha en la jornada, o abre la lista de viajes y selecciona uno; puede ir más atrás hasta la retención de tres años (`E08-REQ-01`..`E08-REQ-10`, `E08-REQ-13`, `E08-REQ-63`..`E08-REQ-66`).
  2. **Momento de valor, por viaje:** ve la salida y el regreso planeados contra `started_at` y `closed_at` reales, con la duración planeada, la real y la diferencia firmada etiquetada como «diferencia esperada»; ve el origen del cierre y el veredicto de continuidad guardado (`E08-REQ-14`..`E08-REQ-22`, `E08-REQ-42`..`E08-REQ-43`).
  3. **Momento de valor, por pedido:** ve cada parada de entrega con su ETA planeado contra la hora real de arribo de la geocerca de parada de `E05` y su diferencia, y cada pedido con folio y estado; si existe un evento de entrega de `E03`, aparece además su hora y canal de captura. Si no hay arribo, la fila dice «sin arribo» y no inventa una hora (`E08-REQ-23`..`E08-REQ-30`, `E08-REQ-67`).
  4. **Momento de valor, trayectoria y desvío:** sobre el mapa ve la trayectoria real con la ruta planeada y el resumen de desvío: distancia y tiempo fuera del corredor y salidas sostenidas; la diferencia de tiempo esperada queda separada del desvío (`E08-REQ-31`..`E08-REQ-36`).
  5. **Momento de valor, combustible:** ve los litros y el costo atribuidos al viaje por `E04`, marcados como «reparto del tramo» y separados por tramo cuando aplica, o «sin atribución» si no hay atribución guardada (`E08-REQ-37`..`E08-REQ-41`).
  6. **Momento de valor, sin llamar:** todo sale del resumen materializado por viaje sin reprocesar la historia de telemetría al abrir la pantalla (`E08-REQ-46`..`E08-REQ-49`, `E08-REQ-55`..`E08-REQ-57`, `OKR-1`).
- **Resolución y diferencias de rol:** dueño y supervisor responden sobre el viaje en solo lectura; no hay botones de edición, cierre, recálculo ni corrección. Vendedor y administrador no entran (`E08-REQ-02`..`E08-REQ-05`).

### E08-UJ-2 — El dueño revisa un viaje de solo carga o un viaje cancelado o excluido

- **Protagonista:** `dueño` o `supervisor` en la lista de viajes de una unidad.
- **Inicio:** el viaje pasado no tiene pedidos de reparto, o su veredicto es `excluido`.
- **Recorrido:**
  1. Encuentra el viaje en la lista o en la jornada; los cancelados y excluidos aparecen marcados como no comparables con su motivo (`E08-REQ-07`, `E08-REQ-11`).
  2. **Si es un viaje de solo carga:** ve su tiempo planeado contra real, su trayectoria contra el corredor y su combustible atribuido, sin filas de pedido porque no tiene paradas de entrega (`E08-REQ-30`, `E08-REQ-34`..`E08-REQ-36`).
  3. **Si está cancelado:** ve el estado, el motivo y la hora de cancelación, sin métricas de comparación porque nunca salió (`E08-REQ-11`, `E08-REQ-44`).
  4. **Si está excluido después de haber salido:** ve los datos disponibles —tiempo, trayectoria y combustible— marcados «no comparable», con el motivo, el autor y la hora de la exclusión (`E08-REQ-11`, `E08-REQ-44`).
- **Resolución:** el viaje sin pedidos sigue siendo útil para tiempo, desvío y combustible; el viaje cancelado no muestra métricas y el viaje excluido que sí rodó queda transparente pero fuera de comparación (`INV-9`).

### E08-UJ-3 — El supervisor consulta un viaje incompleto y ve su reconciliación

- **Protagonista:** `supervisor` o `dueño` en la ficha de un viaje cerrado con telemetría insuficiente o sin ruta planeada.
- **Inicio:** el viaje tiene veredicto `incompleto`, no tiene veredicto, o le falta ruta planeada, puntos válidos o algún arribo.
- **Recorrido:**
  1. La ficha muestra la marca «incompleto» con su motivo y advierte que la métrica no es comparable con la de un viaje completo (`E08-REQ-20`, `E08-REQ-28`..`E08-REQ-29`, `E08-REQ-35`..`E08-REQ-36`, `E08-REQ-43`, `E08-REQ-45`).
  2. Mientras el veredicto o la atribución de combustible no estén congelados, el resumen se actualiza cuando llegan puntos atrasados, cambia el veredicto o se recalcula la atribución; el cambio no toca las fuentes (`E08-REQ-50`, `E08-REQ-49`). Si un punto atrasado cambia el veredicto pero `E05` no registra la entrada de geocerca de parada, la fila del pedido sigue «sin arribo» y marcada incompleta.
  3. Cuando el veredicto se congela, tiempo, pedidos y desvío quedan firmes; el combustible queda firme cuando sus Tramos se congelan o queda «sin atribución» si no hay atribución (`E08-REQ-51`, `E08-REQ-61`).
- **Resolución:** el dueño distingue un viaje completo de uno incompleto sin confundirlos; `E06` podrá leer más adelante los resúmenes con su marca, su estado de congelamiento por componente y su motivo (`E08-REQ-52`..`E08-REQ-54`, `E08-REQ-68`).

```mermaid
flowchart TD
  A["Dueño o supervisor abre Planeado contra real"] --> B["Elige unidad y fecha, o lista de viajes (últimos 7 días; ampliable)"]
  B --> C{"¿Viaje cerrado y con veredicto comparable?"}
  C -->|"Cancelado o excluido"| D["Muestra motivo; sin métricas comparables"]
  C -->|"Completo o incompleto"| E["Lee resumen materializado por viaje (sin recalcular)"]
  E --> F["Tiempo del viaje: plan vs real; diferencia esperada"]
  F --> G["Por pedido: ETA vs arribo E05 + evento E03 si existe"]
  E --> H["Trayectoria vs corredor: desvío geométrico sostenido"]
  E --> I["Combustible E04: reparto del tramo o sin atribución"]
  G --> J{"¿Falta evidencia o veredicto incompleto?"}
  H --> J
  I --> J
  J -->|"Sí"| K["Marca incompleto y motivo; no comparable (INV-9)"]
  J -->|"No"| L["Comparación completa y comparable"]
```

## Rules, edge cases and failure modes

| Caso | Comportamiento del producto |
|---|---|
| Ventana inicial y fechas | Sin filtros, últimos siete días calendario por `operational_date` en `America/Mexico_City`, de hoy−6 a hoy inclusive; se puede ampliar a fechas pasadas dentro de la retención de tres años. Fecha futura, inválida o fuera de retención responde `400 VALIDATION_ERROR` (`E08-REQ-09`, `E08-REQ-10`, `E08-REQ-63`, `E08-REQ-64`). |
| Lista vacía | La lista vacía muestra un estado explícito con la unidad y la fecha consultadas (`E08-REQ-66`). |
| Viaje de solo carga | Se lista y se consulta; muestra tiempo, corredor y combustible; no tiene desglose por pedido porque no tiene paradas de entrega (`E08-REQ-07`, `E08-REQ-30`). |
| Viaje cancelado | Muestra estado, motivo y hora de cancelación, sin métricas de comparación porque nunca salió (`E08-REQ-11`, `E08-REQ-44`). |
| Viaje excluido después de salir | Muestra los datos disponibles marcados «no comparable», con motivo, autor y hora de la exclusión (`E08-REQ-11`, `E08-REQ-44`). |
| Viaje abierto consultado por ID | Existe pero no está cerrado ni cancelado; se rechaza la consulta indicando que no es un viaje pasado (`E08-REQ-65`). |
| Diferencia de tiempo | Firmada en minutos enteros: positiva si lo real es posterior o más largo; se conservan segundos para auditoría y se etiqueta «diferencia esperada de tiempo», nunca «desvío» (`E08-REQ-17`, `E08-REQ-18`). |
| Reloj del viaje | La comparación usa `started_at` de `E02` y `closed_at` de `E05` contra salida y regreso planeados; nunca contra `created_at`. Si `closed_at < started_at` o falta el regreso planeado, se marca incompleta (`E08-REQ-19`, `E08-REQ-20`). |
| Sin ruta planeada vigente | Muestra la trayectoria real sin evaluación de corredor y marca la comparación incompleta con su motivo (`E08-REQ-20`, `E08-REQ-35`). |
| Sin puntos válidos o puntos insuficientes | Marca el desvío del corredor como incompleto con su motivo; un solo punto fuera del corredor no basta para declarar desvío sostenido (`E08-REQ-36`). |
| Corredor e histéresis | `E08` evalúa el corredor del viaje sobre sus puntos preferidos válidos con el ancho configurado, la regla de salida sostenida de `E05` (dos puntos consecutivos o cinco minutos fuera) y el módulo compartido de geometría; no usa los eventos de corredor de `E05` como métrica ni crea una segunda regla (`E08-REQ-32`, `AD-10`). |
| Desvío geométrico | Se informa por salida sostenida con distancia y tiempo fuera del corredor; la diferencia esperada de tiempo va aparte (`E08-REQ-33`, `E08-REQ-34`). |
| Parada sin arribo | La parada y sus pedidos dicen «sin arribo»; la métrica del pedido queda incompleta y no comparable; no se inventa hora. Un punto atrasado que cambia el veredicto no crea el arribo si `E05` no registró la entrada de geocerca (`E08-REQ-28`, `E08-REQ-29`). |
| Parada sin ETA planeado | Muestra «sin ETA planeado» y marca la comparación de la parada y sus pedidos como incompleta (`E08-REQ-67`). |
| Reentrada a la parada | La hora de arribo es la primera entrada a la geocerca de parada; las entradas posteriores no cambian el arribo (`E08-REQ-24`). |
| `E03` ausente | El detalle por pedido funciona con el arribo de `E05`; si `E03` existe, se agrega su hora y canal de captura (`E08-REQ-26`, `E08-REQ-27`). |
| Varios pedidos en una parada | Todos comparten la hora de arribo de la parada; cada pedido conserva folio y estado (`E08-REQ-23`, `E08-REQ-24`). |
| Paradas especiales | Gasolinera, comida y almacén suman al tiempo y al corredor del viaje, pero no crean filas de pedido. Gasolinera y almacén pueden mostrar arribo si `E05` lo registra; comida no se evalúa por geocerca y su ausencia no vuelve incompleto al viaje (`E08-REQ-30`). |
| Sin atribución de combustible | Muestra «sin atribución»; nunca litros o costo en cero (`E08-REQ-40`). |
| Atribución en cálculo | Si el tramo está `sin_calcular` o en recálculo, muestra «atribución en cálculo» y no «sin atribución» ni cero (`E08-REQ-62`). |
| Atribución incompleta | Copia la marca de incompleto de `E04` y su motivo por tramo; si cualquier tramo atribuido es incompleto, el total del viaje queda incompleto y no comparable (`E08-REQ-41`, [INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)). |
| Reparto del tramo | Todo litro y costo atribuido se muestra como «reparto del tramo», nunca como medición directa (`E08-REQ-38`, [INV-7](../../../prd-geokontrol/prd-geokontrol.md#invariants)). |
| Viaje en varios tramos | Muestra la atribución de cada tramo y el total del viaje cuando `E04` guardó varias porciones (`E08-REQ-39`). |
| Veredicto ausente | Muestra «sin veredicto (pendiente de evaluación)»; no inventa motivo ni lo presenta como comparable (`E08-REQ-43`). |
| Veredicto incompleto | Muestra «incompleto» con el motivo derivado de la evidencia guardada por `E05` y no lo presenta como comparable (`E08-REQ-43`). |
| Veredicto excluido | Muestra motivo, autor y hora de la exclusión; los datos disponibles van marcados «no comparable» (`E08-REQ-44`). |
| Propagación de incompleto | Toda métrica que depende de telemetría incompleta lleva la marca de incompleto (`E08-REQ-45`). |
| Lectura sin reproceso | Al abrir la ficha se sirve el resumen materializado; no se recalcula la historia de telemetría en la pantalla. Si el resumen no existe, muestra «resumen pendiente» sin calcularlo en la lectura (`E08-REQ-47`, `E08-REQ-60`, `AD-6`). |
| Generación y backfill | El resumen se genera al cerrar el viaje y el despliegue lo genera para los viajes cerrados dentro de la retención; la primera consulta no dispara el cálculo (`E08-REQ-58`, `E08-REQ-59`). |
| Puntos atrasados y recálculo | Mientras las fuentes aplicables no estén congeladas, el resumen se recalcula cuando cambian; nunca modifica telemetría, ruta, veredicto ni atribución (`E08-REQ-49`, `E08-REQ-50`). |
| Congelamiento por componentes | Tiempo, pedidos y desvío se congelan con el veredicto; el combustible se congela cuando sus tramos se congelan. Si no hay atribución, «sin atribución» no bloquea el congelamiento del resto (`E08-REQ-51`, `E08-REQ-61`). |
| Consulta de otro rol | Vendedor y administrador reciben rechazo; la vista no tiene acciones de edición (`E08-REQ-04`, `E08-REQ-05`). |
| Viaje inexistente | Respuesta `404 TRIP_NOT_FOUND` (`E08-REQ-12`). |
| Empresa | Cada consulta queda limitada a la empresa desplegada por `AD-1` ([INV-15](../../../prd-geokontrol/prd-geokontrol.md#invariants)) (`E08-REQ-06`). |

```mermaid
stateDiagram-v2
  [*] --> sin_veredicto : Viaje cerrado aún sin veredicto (pendiente)
  sin_veredicto --> incompleto : E05 evalúa y no alcanza cobertura o falta plan
  sin_veredicto --> completo : E05 evalúa cobertura y hay ruta vigente
  sin_veredicto --> excluido : Exclusión del supervisor o cancelación
  incompleto --> completo : Puntos atrasados dentro de la ventana
  completo --> incompleto : Puntos atrasados cambian cobertura
  completo --> excluido : Exclusión del supervisor antes de congelar
  incompleto --> excluido : Exclusión del supervisor antes de congelar
  completo --> congelado_completo : Vence la ventana y E05 congela
  incompleto --> congelado_incompleto : Vence la ventana y E05 congela
  excluido --> [*]
  congelado_completo --> [*]
  congelado_incompleto --> [*]
```

## Requirements

### Acceso, selección y alcance

- **E08-REQ-01 — Vista en Análisis:** El sistema shall ofrecer la vista Planeado contra real dentro de la sección Análisis.
- **E08-REQ-02 — Lectura del dueño:** El sistema shall permitir al dueño consultar la vista Planeado contra real en solo lectura.
- **E08-REQ-03 — Lectura del supervisor:** El sistema shall permitir al supervisor consultar la misma vista en solo lectura.
- **E08-REQ-04 — Rechazo a otros roles:** IF un Usuario con rol `vendedor` o `administrador` solicita la vista o su API, THEN el sistema shall rechazar la consulta.
- **E08-REQ-05 — Solo lectura:** El sistema shall no ofrecer acciones de edición sobre Viaje, telemetría, ruta planeada, Veredicto ni combustible desde la vista.
- **E08-REQ-06 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de la empresa desplegada ([INV-15](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E08-REQ-07 — Viajes consultables:** El sistema shall listar los Viajes cerrados de la Unidad y fecha elegidas por `operational_date`, incluidos los Viajes solo de carga.
- **E08-REQ-08 — Selección por jornada o lista:** El sistema shall permitir elegir un Viaje desde la jornada de la Unidad o desde la lista de Viajes.
- **E08-REQ-09 — Ventana inicial:** WHEN el Usuario abre la vista sin filtros, el sistema shall mostrar los Viajes cerrados de hoy−6 a hoy inclusive por `operational_date` en `America/Mexico_City`.
- **E08-REQ-10 — Fechas anteriores:** El sistema shall permitir consultar Viajes cerrados de fechas anteriores dentro de la retención de telemetría de al menos tres años.
- **E08-REQ-11 — Cancelados y excluidos en lista:** IF un Viaje está cancelado o tiene Veredicto excluido, THEN el sistema shall mostrarlo marcado como no comparable con su motivo.
- **E08-REQ-12 — Viaje inexistente:** IF el Viaje solicitado no existe, THEN el sistema shall responder `404 TRIP_NOT_FOUND`.
- **E08-REQ-13 — Sin comparación multi-viaje:** El sistema shall limitar cada consulta a un Viaje y no generar comparación entre periodos ni entre Unidades.

### Tiempo planeado contra real del viaje

- **E08-REQ-14 — Tiempo planeado:** El sistema shall mostrar la salida y el regreso planeados del Viaje desde la versión vigente de la ruta planeada de E02.
- **E08-REQ-15 — Ruta planeada intacta:** El sistema shall leer la versión vigente de `trip_planned_routes` sin modificarla ([INV-10](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E08-REQ-16 — Tiempo real:** El sistema shall mostrar la salida y el regreso reales del Viaje con `started_at` de E02 y `closed_at` de E05.
- **E08-REQ-17 — Duración y diferencia:** El sistema shall mostrar duración planeada, duración real y diferencia firmada en minutos enteros, conservando segundos para auditoría.
- **E08-REQ-18 — Diferencia esperada:** El sistema shall etiquetar la diferencia de tiempo real contra planeado como «diferencia esperada», nunca como «desvío».
- **E08-REQ-19 — Nunca `created_at`:** El sistema shall comparar el plan contra el real entre `started_at` y `closed_at`, nunca contra `created_at`.
- **E08-REQ-20 — Tiempo incompleto:** IF falta `started_at`, `closed_at`, regreso planeado o ruta vigente, o `closed_at < started_at`, THEN el sistema shall marcar el tiempo incompleto.
- **E08-REQ-21 — Origen del cierre:** El sistema shall mostrar si el Viaje cerró de forma automática o manual, con autor, hora y motivo cuando sea manual.
- **E08-REQ-22 — Duración sin desglose:** El sistema shall no mostrar un desglose separado de tiempo de traslado ni de servicio o permanencia.

### Detalle por pedido y parada

- **E08-REQ-23 — Paradas de entrega:** El sistema shall mostrar por cada parada de entrega el ETA planeado de E02 y sus Pedidos con folio del ERP y estado actual.
- **E08-REQ-24 — Arribo por geocerca E05:** El sistema shall tomar la hora real de arribo de la primera entrada a la geocerca de parada registrada por E05.
- **E08-REQ-25 — Diferencia por parada:** El sistema shall mostrar la diferencia firmada entre el arribo real y el ETA planeado de cada parada de entrega.
- **E08-REQ-26 — Evidencia E03 opcional:** WHERE exista un Evento de entrega de E03 para un Pedido, el sistema shall mostrar hora y canal de captura junto al arribo de E05.
- **E08-REQ-27 — E03 no requerida:** El sistema shall mostrar el detalle por Pedido con el arribo de E05 aunque no exista Evento de entrega de E03.
- **E08-REQ-28 — Sin arribo:** IF una parada de entrega no tiene entrada de geocerca de E05, THEN el sistema shall mostrarla como «sin arribo» sin inventar hora.
- **E08-REQ-29 — Pedido incompleto:** IF falta arribo o el Veredicto es incompleto, THEN el sistema shall marcar la métrica del Pedido como incompleta y no comparable ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E08-REQ-30 — Paradas especiales:** El sistema shall mantener las paradas de gasolinera, comida y almacén dentro del tiempo y corredor del Viaje sin crear filas de Pedido.

### Trayectoria real y corredor planeado

- **E08-REQ-31 — Trayectoria real:** El sistema shall mostrar la trayectoria real del Viaje con los puntos guardados por E05, ordenados por hora de origen y con su fuente declarada.
- **E08-REQ-32 — Regla de corredor E05:** El sistema shall evaluar el corredor sobre puntos preferidos válidos con el ancho y la regla de E05 y el módulo compartido de geometría (`AD-10`).
- **E08-REQ-33 — Desvío geométrico:** WHEN la trayectoria real sale del corredor de forma sostenida, el sistema shall mostrar el desvío con distancia y tiempo fuera del corredor.
- **E08-REQ-34 — Diferencia separada del desvío:** El sistema shall mostrar la diferencia esperada de tiempo separada del desvío geométrico del corredor.
- **E08-REQ-35 — Sin ruta planeada:** IF el Viaje no tiene ruta planeada vigente, THEN el sistema shall mostrar la trayectoria real sin corredor y marcar la comparación incompleta.
- **E08-REQ-36 — Sin puntos válidos o suficientes:** IF el Viaje no tiene puntos suficientes para evaluar histéresis, THEN el sistema shall marcar el desvío del corredor como incompleto con su motivo.

### Combustible atribuido

- **E08-REQ-37 — Atribución leída de E04:** El sistema shall mostrar la atribución de combustible del Viaje leída de E04 sin recalcularla.
- **E08-REQ-38 — Reparto del tramo:** El sistema shall mostrar cada litro y costo atribuido como «reparto del tramo», nunca como medición directa ([INV-7](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E08-REQ-39 — Litros, costo y tramos:** El sistema shall mostrar litros y costo atribuidos por Tramo de consumo y el total del Viaje cuando exista atribución guardada.
- **E08-REQ-40 — Sin atribución:** IF el Viaje no tiene atribución de combustible guardada, THEN el sistema shall mostrar «sin atribución» y no cero litros ni costo cero.
- **E08-REQ-41 — Atribución incompleta:** IF cualquier Tramo atribuido es incompleto, THEN el sistema shall mostrar la marca de incompleto de E04 y presentarla como no comparable ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)).

### Veredicto, resumen materializado y base para E06

- **E08-REQ-42 — Veredicto guardado:** El sistema shall mostrar el Veredicto de continuidad guardado por E05 sin recalcularlo (`AD-6`).
- **E08-REQ-43 — Veredicto incompleto:** IF el Veredicto es incompleto, THEN el sistema shall mostrar «incompleto» con su motivo y no presentarlo como comparable ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E08-REQ-44 — Veredicto excluido:** IF el Veredicto es excluido, THEN el sistema shall mostrar motivo, autor y hora; si el Viaje salió, mostrará sus datos marcados «no comparable».
- **E08-REQ-45 — Propagación de incompleto:** El sistema shall propagar la marca de incompleto a toda métrica del Viaje que dependa de telemetría incompleta.
- **E08-REQ-46 — Resumen materializado:** El sistema shall guardar un resumen materializado por Viaje con tiempos, desglose por Pedido, desvío, combustible, Veredicto y completitud por componente.
- **E08-REQ-47 — Lectura sin recálculo:** WHEN el Usuario abre un Viaje, el sistema shall servir el resumen materializado sin recalcular la historia de telemetría.
- **E08-REQ-48 — Cálculo en backend:** El sistema shall calcular el resumen materializado en el backend.
- **E08-REQ-49 — Lectura de fuentes:** El sistema shall no modificar telemetría, ruta planeada, Veredicto ni atribución de combustible al calcular el resumen.
- **E08-REQ-50 — Actualización previa al congelamiento:** WHILE el Veredicto o la atribución de combustible no estén congelados, WHEN cambian sus fuentes, el sistema shall recalcular la parte afectada.
- **E08-REQ-51 — Congelamiento por componentes:** WHEN el Veredicto se congela, el sistema shall fijar tiempo, Pedidos y desvío; el combustible se fija al congelarse sus Tramos.
- **E08-REQ-52 — Base para E06:** El sistema shall exponer en el módulo `análisis` una API de consulta por Viaje sobre el resumen materializado.
- **E08-REQ-53 — Lectura de E06:** El sistema shall permitir que E06 lea el resumen materializado y agregue periodos sin recalcular la comparación.
- **E08-REQ-54 — Insumos conservados:** El sistema shall conservar en el resumen Viaje, Unidad, fecha operativa, versión de ruta, Veredicto, motivos, Tramos usados y estado de congelamiento.
- **E08-REQ-55 (OKR-1) — Vista única precalculada:** El sistema shall reunir tiempo planeado contra real, desvío del corredor y combustible atribuido en una sola vista precalculada por Viaje.
- **E08-REQ-56 (OKR-1) — Respuesta sin llamar:** El sistema shall dejar disponible la respuesta de qué pasó en un Viaje pasado sin llamadas al operador ni trabajo manual.
- **E08-REQ-57 (OKR-1) — Sin reprocesar historia:** WHILE el dueño o el supervisor consultan un Viaje, el sistema shall servir la comparación desde el resumen materializado sin reprocesar la historia de telemetría.
- **E08-REQ-58 — Generación al cerrar:** WHEN un Viaje se cierra, el sistema shall generar o regenerar su resumen materializado sin esperar la primera consulta.
- **E08-REQ-59 — Backfill de retención:** WHEN el módulo `análisis` se despliega, el sistema shall generar los resúmenes de los Viajes cerrados dentro de la retención.
- **E08-REQ-60 — Resumen pendiente:** IF un Viaje consultado no tiene resumen materializado, THEN el sistema shall mostrar «resumen pendiente» sin calcularlo en la lectura.
- **E08-REQ-61 — Congelamiento de combustible:** El sistema shall congelar el combustible cuando sus Tramos se congelen y dejar «sin atribución» sin bloquear el congelamiento del resto.
- **E08-REQ-62 — Atribución en cálculo:** IF el Tramo aplicable está `sin_calcular` o en recálculo, THEN el sistema shall mostrar «atribución en cálculo» y no «sin atribución» ni cero.
- **E08-REQ-63 — Fecha operativa:** El sistema shall usar `trips.operational_date` para la selección por Unidad y fecha y para la ventana inicial de hoy−6 a hoy inclusive.
- **E08-REQ-64 — Fecha inválida:** IF la fecha es futura, inválida o anterior a la retención, THEN el sistema shall rechazar la consulta con `400 VALIDATION_ERROR`.
- **E08-REQ-65 — Viaje no cerrado:** IF el Viaje existe pero no está cerrado ni cancelado, THEN el sistema shall rechazar la consulta indicando que no es un Viaje pasado.
- **E08-REQ-66 — Lista vacía:** WHEN la Unidad y fecha no tienen Viajes cerrados, el sistema shall mostrar un estado vacío explícito con la Unidad y la fecha.
- **E08-REQ-67 — Sin ETA planeado:** IF una parada de entrega no tiene `eta_at`, THEN el sistema shall mostrar «sin ETA planeado» y marcar su comparación incompleta.
- **E08-REQ-68 — Sin veredicto:** IF el Viaje no tiene Veredicto guardado, THEN el sistema shall mostrar «sin veredicto (pendiente)» y no presentarlo como comparable.
- **E08-REQ-69 — Consulta por rango para E06:** El sistema shall permitir a E06 leer los resúmenes materializados de un rango de fechas sin recalcular la comparación.

## Instrumentation

- **`OKR-1 / KR-1.1` — medición de la banda:** la medida es una prueba cronometrada semanal sobre cinco viajes pasados al azar, como dice el PRD de la iniciativa; no es una instrumentación automática de servidor. Las bandas son `Passable` ≤ 10 min, `Good` ≤ 2 min y `Excellent` ≤ 30 s; `E08` apunta a `Good`. El dueño (con el supervisor como lector equivalente) abre cada viaje en la vista y responde qué pasó en cuanto a tiempo, desvío y combustible atribuido; se cronometra desde que abre la vista hasta que responde, sin llamar al operador ni pedir informe. El resultado de la corrida semanal se registra por el evaluador con fecha, viajes elegidos y tiempo por viaje.
- **Requisitos de medición:** `E08-REQ-55 (OKR-1)`, `E08-REQ-56 (OKR-1)` y `E08-REQ-57 (OKR-1)` son las cláusulas medibles del sistema que habilitan la prueba: una sola vista, respuesta sin llamadas y lectura desde el resumen materializado. La prueba cronometrada no se sustituye por el tiempo de respuesta del servidor; el resumen materializado y la API de consulta son la condición de arquitectura que permite `Good` y deja sitio a `Excellent` (`AD-6`, `KR-1.1`).
- **Contramétrica «Viajes cerrados a mano por el supervisor»:** la ficha del viaje muestra el origen del cierre (`automático` o `manual`, con autor, hora y motivo cuando sea manual) (`E08-REQ-21`), para que el dueño vea cuándo la respuesta de dos minutos se apoya en viajes cerrados a mano y por qué. `E08` no crea una métrica nueva de cierre; muestra la evidencia de `E05`.
- **`INV-9` y lectura de incompletos:** cada resumen conserva la marca de completitud y el motivo de cada métrica (`E08-REQ-45`, `E08-REQ-46`). `E08` no mide `KR-1.2`; muestra el veredicto guardado por `E05` para que el dueño no confunda un viaje incompleto con uno comparable.
- **Trazabilidad de roles:** la vista y su API solo aceptan `dueño` y `supervisor` (`E08-REQ-02`..`E08-REQ-04`); el vendedor y el administrador no consultan; ninguna acción escribe desde la vista (`E08-REQ-05`).
- **Datos que heredan otras épicas:** `E06` lee el resumen materializado por viaje y su API en `análisis` (`E08-REQ-52`..`E08-REQ-54`), y agrega periodos sin recalcular la comparación. `E08` no produce el informe mensual ni la comparación multi-periodo.

## Seams

| Lado externo / épica | Qué cruza | Quién manda | Qué pasa si no está disponible |
|---|---|---|---|
| `E02` — despacho | `trips` (`operational_date`, `planned_departure_at`, `planned_return_at`, `started_at`, `close_source`, `closed_by`), `trip_stops` con `eta_at` y tipo, `trip_stop_orders`, `orders` con folio y estado, `trip_planned_routes` versionada y `company_settings` de corredor | `E02` entrega el plan, las paradas, los pedidos, la versión vigente de la ruta y `started_at`; `E08` los lee sin recalcular ni modificar (`INV-10`) | Sin ruta planeada vigente la comparación se marca incompleta; sin parada de entrega no hay fila de pedido; sin `eta_at` la parada y sus pedidos se marcan incompletos |
| `E05` — seguimiento en vivo | `telemetry_points`, `geofence_events` de parada, `trip_verdicts`, `closed_at`/`close_source`/`closed_by`, `GET /api/v1/telemetry/trips/:id/track`, ancho de corredor y regla de salida sostenida | `E05` produce la trayectoria, la evidencia de arribo, el cierre y el veredicto guardado; `E08` los lee sin recalcular ni modificar telemetría ni veredicto (`AD-6`, `AD-38`). El desvío se evalúa sobre puntos preferidos válidos con la regla de `E05`; sus eventos de corredor no son la métrica | Sin veredicto o con veredicto incompleto la vista marca «sin veredicto» o «incompleto» y no comparable; sin puntos suficientes no se evalúa corredor; sin entrada de geocerca la parada queda «sin arribo», aunque un punto atrasado haya cambiado el veredicto |
| `E04` — combustible | `GET /api/v1/fuel/trips/:id/attribution` o `fuel_segment_trips` con `attributionKind = reparto_del_tramo` y estado del tramo; `GET /api/v1/fuel/segments/:id` para `completeness` e `incompleteReasons`, o una versión extendida del DTO de atribución | `E04` guarda la atribución, el estado y la completitud de cada tramo; `E08` la muestra sin recalcular (`INV-7`, [INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)) | Sin atribución guardada la ficha muestra «sin atribución», no cero; con tramo `sin_calcular` o en recálculo muestra «atribución en cálculo»; con cualquier tramo incompleto copia la marca y el motivo y el total queda no comparable |
| `E03` — entrega firmada | Evento de entrega del Pedido cuando exista: hora, canal de captura (campo o mostrador) y evidencia | `E03` es dueño del evento; `E08` lo muestra como evidencia adicional junto al arribo de `E05` | `E03` no es requisito: el detalle por pedido se arma con el arribo de `E05`; cuando `E03` exista, se agrega sin cambiar el contrato de `E08`. La ruta positiva de `E08-REQ-26` se verifica al existir el contrato de `E03` y no bloquea `E08-S1` |
| `E07` — dispositivos / hoja de instalación | Captura de una traza real de al menos un viaje completo en la puerta Fase 1: puntos del localizador, eventos de geocerca y versión de ruta vigente, guardada como fixture | `E07` / operación ejecuta la captura en sitio; `E08` la usa como fixture de aceptación de `E08-S1` | Sin esa captura, `E08-S1` puede construirse pero no cerrarse, y `E08` tampoco se cierra. La captura no es dependencia de ejecución de la vista |
| `E01` — sesión y roles (`AD-14`) | Cookie de sesión y roles web `dueño`, `supervisor`, `vendedor`, `administrador` | `E01` autentica y autoriza; `E08` acepta solo `dueño` y `supervisor` en solo lectura | Sin sesión válida no hay acceso; otro rol recibe rechazo (`E08-REQ-04`) |
| `E06` — comparación histórica | Resumen materializado por Viaje en `análisis`, API de consulta por Viaje y por rango de fechas, y referencias de insumo (`E08-REQ-52`..`E08-REQ-54`, `E08-REQ-69`) | `E08` produce el resumen por Viaje con su estado de congelamiento; `E06` lo lee y agrega periodos y unidades sin recalcular | Sin el resumen materializado `E06` no tiene base de comparación por viaje; `E08` no produce el informe mensual |
| OSRM (red interna) | Tiempo, distancia y geometría planeados de `trip_planned_routes` | `E02` llama a OSRM en el armado; `E08` no llama a OSRM y lee el plan guardado (`INV-11`) | Sin ruta planeada vigente la comparación de tiempo y corredor se marca incompleta; `E08` no reintenta ruteo |

## Product specifics

No aplica: la épica es una vista web interna de consulta y auditoría operativa; no usa modelos generativos, no es producto de consumo ni hardware embebido.

## Changes to the parent

Deltas acordados el 2026-12-17 que el PRD de la iniciativa y la espina deben reflejar; no se editaron aquí para no mezclar el PRD padre con el refinamiento de una épica (Sofía y el arquitecto los sincronizan):

- **Entrada `E08` del mapa de épicas:** «Lo usa el dueño» pasa a «lo usan el dueño y el supervisor en solo lectura»; «Guardado para esta épica» suma la ventana inicial de siete días ampliable a la retención, la evidencia de `E05` con `E03` opcional, la diferencia esperada separada del desvío geométrico, el desglose por viaje y por pedido, y la base de resumen materializado + API para `E06`.
- **UJ-2 de la iniciativa:** el paso 1 dice «dueño abre una unidad y elige un viaje de la semana pasada»; se mantiene como recorrido principal y se añade que el supervisor puede recorrer la misma vista en solo lectura. El paso 4 (comparación con el periodo anterior) sigue siendo de `E06`.
- **Invariantes, OKRs y sustantivos:** sin cambios en `INV-7`, `INV-9`, `INV-10`, `INV-15`, `KR-1.1`, `CAP-10`; no se agregan sustantivos compartidos nuevos. El resumen materializado por viaje es una proyección de `análisis`, no un hecho operativo nuevo.
- **Espina / Contract Index:** anotar que `E08` produce el resumen materializado por viaje y la API de consulta en el módulo `análisis` para `E06`; que `E08` consume `trip_planned_routes`, `trip_stops.eta_at`, `geofence_events` de parada, `trip_verdicts` y la atribución de `E04` (con la completitud de tramos) sin recalcular; y que la captura de la traza real de `E07` Fase 1 es compuerta de cierre de `E08-S1`. `AD-6` y `AD-10` no cambian; `AD-14` sí debe actualizarse: el `supervisor` suma la lectura de `E08` en solo lectura, mientras el `dueño` conserva la suya.
- **Dependencias y orden de arranque:** en el PRD padre, `E06` pasa a depender también de `E08` (por el resumen materializado y su API); `E08` depende de `E04` y `E05` y tiene dependencia blanda de `E03`; la frase «`E07` no bloquea a nadie» debe matizarse porque la captura real de `E07` Fase 1 bloquea el cierre de `E08-S1` y de `E08`.
- **Dependencia de `E03`:** anotar en el contrato de `E03` que `E08` leerá su evento de entrega (hora y canal de captura) cuando exista; `E08` no bloquea su construcción y `E03` no bloquea `E08`.
- **UX y ruta web:** la entrada de `E08` no tiene todavía `EXPERIENCE.md` de épica; Sally debe producir el flujo de la vista `/analisis` antes de construir la web. El guard de la ruta `/analisis` en `apps/web` debe aceptar a `dueño` y `supervisor` en solo lectura cuando se construya la vista.

## Chunky story slice map

| Historia | Resultado verificable de punta a punta | Recorridos |
|---|---|---|
| **E08-S1 — Ficha del Viaje: tiempo, pedido, trayectoria y corredor** | Dueño y supervisor abren un viaje pasado cerrado desde la jornada o la lista por `operational_date` (ventana inicial de siete días, ampliable a la retención), con estados de error y lista vacía definidos; leen el resumen materializado por viaje generado al cerrar y con backfill, sin recalcular y mostrando «resumen pendiente» si falta; ven el tiempo planeado contra el real con la diferencia esperada, el desglose por parada de entrega y pedido con arribo de `E05` y `E03` cuando exista, la trayectoria real contra el corredor con el desvío geométrico separado de la diferencia esperada, y el veredicto guardado con la marca de incompleto o pendiente y su motivo. La historia sirve `GET /api/v1/telemetry/trips/:id/track` y compone la comparación; **compuerta dura:** no pasa a `done` hasta que exista el fixture de la traza real de `E07` Fase 1 (puntos del localizador, eventos de geocerca y versión de ruta vigente) y la verificación de punta a punta sobre esa traza, además de los dobles. `E08` no se cierra sin esa captura. La ruta positiva de `E08-REQ-26` se verifica cuando exista el contrato de `E03`; la ausencia de `E03` se prueba en `S1`. | `E08-UJ-1` (1–4, 6), `E08-UJ-2` (2), `E08-UJ-3` (1) |
| **E08-S2 — Combustible atribuido como reparto del tramo** | La ficha muestra la atribución guardada por `E04` sin recalcular: litros y costo por tramo y total del viaje, siempre como «reparto del tramo» (`INV-7`); sin atribución muestra «sin atribución» y no cero; con tramo `sin_calcular` o en recálculo muestra «atribución en cálculo»; con cualquier tramo incompleto copia la marca y el motivo y presenta el total como no comparable (`INV-9`). Aplica también a viajes de solo carga y a viajes con veredicto incompleto. | `E08-UJ-1` (5), `E08-UJ-2` (2), `E08-UJ-3` (1) |
| **E08-S3 — Viajes no comparables, reconciliación y base para E06** | Los viajes cancelados no muestran métricas; los excluidos tras salir muestran sus datos marcados «no comparable» con motivo, autor y hora; los incompletos muestran su motivo y los sin veredicto quedan pendientes; el resumen se recalcula mientras las fuentes aplicables no están congeladas y se congela por componentes: tiempo, pedidos y desvío con el veredicto, combustible cuando sus tramos se congelan o «sin atribución» si no hay atribución. El módulo `análisis` expone el resumen materializado por viaje y su API por viaje y por rango de fechas para que `E06` lea y agregue periodos sin recalcular, conservando viaje, unidad, fecha operativa, versión de ruta, veredicto, motivos, tramos usados y estado de congelamiento. | `E08-UJ-2` (1, 3–4), `E08-UJ-3` (2–3) |

Las preguntas `E08-OQ-01`..`E08-OQ-07` quedaron cerradas el 2026-12-17; sus respuestas ya están incorporadas en los requisitos y en las historias. `E08-S1` es la primera historia y arrastra la compuerta dura de la traza real de `E07` Fase 1.

### 100% REQ Coverage Matrix

| Requisito / Invariante | Historia dueña |
|---|---|
| `E08-REQ-01` — Vista en Análisis | `E08-S1` |
| `E08-REQ-02` — Lectura del dueño | `E08-S1` |
| `E08-REQ-03` — Lectura del supervisor | `E08-S1` |
| `E08-REQ-04` — Rechazo a otros roles | `E08-S1` |
| `E08-REQ-05` — Solo lectura | `E08-S1` |
| `E08-REQ-06` — Aislamiento por empresa | `E08-S1`, `E08-S2`, `E08-S3` |
| `E08-REQ-07` — Viajes consultables | `E08-S1` |
| `E08-REQ-08` — Selección por jornada o lista | `E08-S1` |
| `E08-REQ-09` — Ventana inicial | `E08-S1` |
| `E08-REQ-10` — Fechas anteriores | `E08-S1` |
| `E08-REQ-11` — Cancelados y excluidos en lista | `E08-S3` |
| `E08-REQ-12` — Viaje inexistente | `E08-S1` |
| `E08-REQ-13` — Sin comparación multi-viaje | `E08-S1` |
| `E08-REQ-14` — Tiempo planeado | `E08-S1` |
| `E08-REQ-15` — Ruta planeada intacta | `E08-S1` |
| `E08-REQ-16` — Tiempo real | `E08-S1` |
| `E08-REQ-17` — Duración y diferencia | `E08-S1` |
| `E08-REQ-18` — Diferencia esperada | `E08-S1` |
| `E08-REQ-19` — Nunca `created_at` | `E08-S1` |
| `E08-REQ-20` — Tiempo incompleto | `E08-S1` |
| `E08-REQ-21` — Origen del cierre | `E08-S1` |
| `E08-REQ-22` — Duración sin desglose | `E08-S1` |
| `E08-REQ-23` — Paradas de entrega | `E08-S1` |
| `E08-REQ-24` — Arribo por geocerca E05 | `E08-S1` |
| `E08-REQ-25` — Diferencia por parada | `E08-S1` |
| `E08-REQ-26` — Evidencia E03 opcional | `E08-S1` |
| `E08-REQ-27` — E03 no requerida | `E08-S1` |
| `E08-REQ-28` — Sin arribo | `E08-S1` |
| `E08-REQ-29` — Pedido incompleto | `E08-S1` |
| `E08-REQ-30` — Paradas especiales | `E08-S1` |
| `E08-REQ-31` — Trayectoria real | `E08-S1` |
| `E08-REQ-32` — Regla de corredor E05 | `E08-S1` |
| `E08-REQ-33` — Desvío geométrico | `E08-S1` |
| `E08-REQ-34` — Diferencia separada del desvío | `E08-S1` |
| `E08-REQ-35` — Sin ruta planeada | `E08-S1` |
| `E08-REQ-36` — Sin puntos válidos o suficientes | `E08-S1` |
| `E08-REQ-37` — Atribución leída de E04 | `E08-S2` |
| `E08-REQ-38` — Reparto del tramo | `E08-S2` |
| `E08-REQ-39` — Litros, costo y tramos | `E08-S2` |
| `E08-REQ-40` — Sin atribución | `E08-S2` |
| `E08-REQ-41` — Atribución incompleta | `E08-S2` |
| `E08-REQ-42` — Veredicto guardado | `E08-S1` |
| `E08-REQ-43` — Veredicto incompleto | `E08-S1`, `E08-S3` |
| `E08-REQ-44` — Veredicto excluido | `E08-S3` |
| `E08-REQ-45` — Propagación de incompleto | `E08-S1` |
| `E08-REQ-46` — Resumen materializado | `E08-S1` |
| `E08-REQ-47` — Lectura sin recálculo | `E08-S1` |
| `E08-REQ-48` — Cálculo en backend | `E08-S1` |
| `E08-REQ-49` — Lectura de fuentes | `E08-S1`, `E08-S3` |
| `E08-REQ-50` — Actualización previa al congelamiento | `E08-S3` |
| `E08-REQ-51` — Congelamiento por componentes | `E08-S3` |
| `E08-REQ-52` — Base para E06 | `E08-S3` |
| `E08-REQ-53` — Lectura de E06 | `E08-S3` |
| `E08-REQ-54` — Insumos conservados | `E08-S3` |
| `E08-REQ-55 (OKR-1)` — Vista única precalculada | `E08-S1` |
| `E08-REQ-56 (OKR-1)` — Respuesta sin llamar | `E08-S1`, `E08-S2` |
| `E08-REQ-57 (OKR-1)` — Sin reprocesar historia | `E08-S1` |
| `E08-REQ-58` — Generación al cerrar | `E08-S1` |
| `E08-REQ-59` — Backfill de retención | `E08-S1` |
| `E08-REQ-60` — Resumen pendiente | `E08-S1` |
| `E08-REQ-61` — Congelamiento de combustible | `E08-S3` |
| `E08-REQ-62` — Atribución en cálculo | `E08-S2` |
| `E08-REQ-63` — Fecha operativa | `E08-S1` |
| `E08-REQ-64` — Fecha inválida | `E08-S1` |
| `E08-REQ-65` — Viaje no cerrado | `E08-S1` |
| `E08-REQ-66` — Lista vacía | `E08-S1` |
| `E08-REQ-67` — Sin ETA planeado | `E08-S1` |
| `E08-REQ-68` — Sin veredicto | `E08-S3` |
| `E08-REQ-69` — Consulta por rango para E06 | `E08-S3` |
| `INV-7` — Consumo como reparto | `E08-S2` |
| `INV-9` — Métrica incompleta marcada | `E08-S1`, `E08-S2`, `E08-S3` |
| `INV-10` — Ruta planeada intacta | `E08-S1` |
| `INV-15` — Aislamiento por empresa | `E08-S1`, `E08-S2`, `E08-S3` |

Cobertura: 69/69 requisitos, 3/3 mediciones `OKR-1` y 4/4 invariantes vinculantes con historia dueña.

## Open questions

Las siete preguntas de producto quedaron cerradas con el dueño el 2026-12-17. No quedan preguntas de producto abiertas que bloqueen esta épica.

| ID | Decisión cerrada (dueño, 2026-12-17) |
|---|---|
| `E08-OQ-01` | **Detalle por pedido:** arribo por geocerca de parada de `E05` más marca de entrega de `E03` cuando exista, mostrando hora y canal de captura; `E03` no es requisito. |
| `E08-OQ-02` | **Compuerta de traza real:** `E08-S1` se verifica contra una traza real capturada en `E07` Fase 1 (puntos del localizador, eventos de geocerca y versión de ruta vigente) guardada como fixture, además de los dobles; puede construirse pero no cerrarse hasta esa captura. `E08` no se cierra sin ella. |
| `E08-OQ-03` | **Alcance temporal:** cualquier viaje pasado cerrado; selección por unidad y fecha o lista de viajes; ventana inicial de los últimos siete días calendario en `America/Mexico_City` por `operational_date`, ampliable a fechas anteriores dentro de la retención de tres años; incluye viajes de solo carga y marca cancelados/excluidos como no comparables. |
| `E08-OQ-04` | **Roles:** dueño y supervisor consultan la misma vista en solo lectura; vendedor y administrador no acceden; nadie edita desde la vista. |
| `E08-OQ-05` | **Tráfico esperado frente a desvío:** no se mide tráfico; la diferencia de tiempo real contra planeado se muestra como «diferencia esperada» y nunca como desvío; el desvío es solo la salida geométrica sostenida del corredor —con su distancia y tiempo fuera—, evaluada con la regla y el ancho de `E05`. |
| `E08-OQ-06` | **Desglose de tiempos:** por viaje, salida y regreso planeados contra `started_at` de `E02` y `closed_at` de `E05`, con diferencia total; por pedido o parada, ETA planeado contra arribo real de `E05` y su diferencia; sin desglose separado de traslado, servicio ni permanencia. |
| `E08-OQ-07` | **Base para `E06`:** resumen materializado por viaje en el módulo `análisis` con tiempo por viaje y pedido, desvío, referencia de combustible, veredicto y estado de congelamiento, más API de consulta por viaje y por rango de fechas; `E06` lee y agrega periodos sin recalcular. |

**Compuertas y dependencias pendientes (no son preguntas de producto abiertas):**

- **Captura de la traza real en `E07` Fase 1** — dueño de la acción: operación/`E07`; se necesita antes de pasar `E08-S1` a `done` y antes de cerrar `E08`. Hoy `E07` está sin refinar y no existe el equipo instalado; el fixture sigue diferido en `deferred-work.md`.
- **Contrato de `E03` para la evidencia de entrega** — dueño: Sofía/`E03`; se necesita cuando `E03` se abra. No bloquea `E08` porque sin `E03` el arribo de `E05` basta; cuando exista, `E08` muestra hora y canal de captura. La ruta positiva de `E08-REQ-26` se verifica al existir ese contrato; la ruta de ausencia se verifica en `E08-S1`.
- **Diseño UX de la vista `/analisis`** — dueño: Sally/UX; se necesita antes de construir la web de `E08`. El sistema UX fija paleta y patrones, pero no existe `EXPERIENCE.md` de épica para esta vista.
- **Sincronización del PRD padre y de la espina** — dueño: Sofía/arquitecto; se necesita al abrir el refinamiento de historias, con los deltas de [Changes to the parent](#changes-to-the-parent).
