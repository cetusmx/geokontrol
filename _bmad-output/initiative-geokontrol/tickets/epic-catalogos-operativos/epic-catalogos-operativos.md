---
type: epic
title: "E09: Administración de catálogos operativos"
parent: initiative-geokontrol
covers: [CAP-11]
okrs: []
invariants: [INV-15]
sources:
  - "_bmad-output/initiative-geokontrol/initiative-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
companions:
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml"
  - "infra/migrations/202612090001_dispatch_catalogs.sql"
  - "_bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/ux-epic-catalogos-operativos.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/mockups/catalogos-1.html"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md"
after: []
refined: true
risk: low
status: done
---

# E09: Administración de catálogos operativos

## Description

La usa el `administrador` sobre el módulo de administración entregado por E01: da de alta, edita y desactiva los catálogos que el despacho consume —unidades, operadores, ayudantes (solo nombre), gasolineras y almacenes (pin, nombre y tiempo de carga por almacén, 30 minutos por defecto)— y fija los parámetros de empresa del despacho: tiempo de servicio por parada y plazo de la reserva del armado. Nació al abrir `E02` porque ningún ticket construía esos catálogos y tanto `E02-S3`/`S4` como `E05` los esperan (decisión del dueño, 2026-12-09).

## Outcome

El administrador mantiene los catálogos operativos sin tocar el despacho, y el supervisor encuentra unidades, operadores, ayudantes, gasolineras y almacenes listos para armar viajes (CAP-11, habilita OKR-1).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
|---|---|---|---|---|---|---|---|
| OKR-1 (habilitador) | Catálogos del despacho disponibles y editables por el administrador | No existen | — | — | — | El supervisor agrega como parada un almacén recién dado de alta | E09-S2 |

## Invariants

- **INV-15 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de una sola empresa.

## Requirements

- **E09-REQ-01 — Listas con su estado:** WHEN el `administrador` abre la administración de catálogos, el sistema shall listar las cinco listas con sus filas activas e inactivas.
- **E09-REQ-02 — Solo el administrador:** IF quien pide la administración de catálogos no es `administrador`, THEN el sistema shall rechazar la petición con `403 FORBIDDEN`.
- **E09-REQ-03 — Autor y hora:** WHEN el `administrador` crea o edita una fila de catálogo, el sistema shall guardar autor y hora del cambio.
- **E09-REQ-04 — Desactivar no borra:** WHEN el `administrador` desactiva una fila, el sistema shall conservarla inactiva y retirarla de las listas que consume el despacho.
- **E09-REQ-05 — Alta de unidad:** WHEN el `administrador` da de alta una unidad, el sistema shall exigir un código y aceptar una placa opcional.
- **E09-REQ-06 — Código repetido:** IF el código de la unidad ya existe, THEN el sistema shall rechazar el alta con `409 UNIT_CODE_TAKEN`.
- **E09-REQ-07 — Edición de unidad:** WHEN el `administrador` edita una unidad, el sistema shall aceptar cambios de código y placa sin cambiar su identificador.
- **E09-REQ-08 — Reactivación:** WHEN el `administrador` reactiva una unidad, el sistema shall devolverla a la lista que consume el despacho.
- **E09-REQ-09 — Alta de operador:** WHEN el `administrador` da de alta un operador, el sistema shall exigir su nombre y aceptar un teléfono opcional.
- **E09-REQ-10 — Edición de operador:** WHEN el `administrador` edita un operador, el sistema shall aceptar cambios de nombre y teléfono.
- **E09-REQ-11 — Alta de ayudante:** WHEN el `administrador` da de alta un ayudante, el sistema shall exigir solo su nombre.
- **E09-REQ-12 — Edición de ayudante:** WHEN el `administrador` edita un ayudante, el sistema shall aceptar el cambio de nombre.
- **E09-REQ-13 — Alta de gasolinera con pin:** WHEN el `administrador` da de alta una gasolinera, el sistema shall exigir nombre y un pin capturado en el mapa.
- **E09-REQ-14 — Gasolinera sin pin:** IF la gasolinera no trae coordenadas, THEN el sistema shall rechazar el alta con `400 VALIDATION_ERROR`.
- **E09-REQ-15 (OKR-1) — Alta de almacén:** WHEN el `administrador` da de alta un almacén, el sistema shall exigir nombre, pin y minutos de carga entre 1 y 480.
- **E09-REQ-16 — Treinta minutos por defecto:** WHEN el `administrador` no indica minutos de carga, el sistema shall guardar 30 minutos.
- **E09-REQ-17 — Edición de almacén:** WHEN el `administrador` edita un almacén, el sistema shall aceptar nombre, pin y minutos de carga.
- **E09-REQ-18 — Viajes guardados intactos:** WHEN el `administrador` edita un almacén, el sistema shall no modificar las paradas de viajes ya guardados.
- **E09-REQ-19 — Tiempo de servicio acotado:** WHEN el `administrador` edita el tiempo de servicio por parada, el sistema shall aceptar valores entre 1 y 240 minutos.
- **E09-REQ-20 — Plazo de reserva acotado:** WHEN el `administrador` edita el plazo de la reserva, el sistema shall aceptar valores entre 1 y 240 minutos.
- **E09-REQ-21 — Autor y hora del parámetro:** WHEN el `administrador` guarda los parámetros del despacho, el sistema shall registrar autor y hora del cambio.
- **E09-REQ-22 — Valor vigente al guardar:** WHEN un viaje se guarda después de un cambio de parámetros, el sistema shall usar el tiempo de servicio vigente en ese momento.
- **E09-REQ-23 — Lectura solo de activos:** WHEN el despacho lee los catálogos, el sistema shall devolver solo las filas activas de las cinco listas.
- **E09-REQ-24 — Alta visible al instante:** WHEN el `administrador` da de alta una fila de catálogo, el sistema shall ofrecerla en el despacho sin reiniciar ni recompilar.
- **E09-REQ-25 — Viaje abierto sobre fila inactiva:** IF la fila desactivada está en un viaje abierto, THEN el sistema shall dejarlo intacto y permitir cerrarlo.
- **E09-REQ-26 — Último cambio legible:** WHEN el `administrador` lista una fila de catálogo, el sistema shall devolver el nombre de quien la cambió y la hora del cambio.

## Done when

- El `administrador` da de alta, edita, desactiva y reactiva unidades, operadores, ayudantes, gasolineras y almacenes; la gasolinera y el almacén exigen pin, y el almacén guarda minutos de carga entre 1 y 480 con 30 por defecto.
- El supervisor del despacho ve la fila nueva en el armado sin reiniciar el sistema, deja de verla al desactivarla y puede cerrar un viaje abierto que la usa.
- Los dos parámetros del despacho se editan con su rango validado y quedan con autor y hora; el siguiente viaje guardado usa el valor vigente.

## Boundaries

- Non-goal: No arma viajes ni asigna tripulación (`epic-agrupacion-y-asignacion`).
- Non-goal: No captura pedidos ni pines de entrega (`epic-pedido-con-pin-verificado`).
- Non-goal: No administra cuentas, roles ni datos de empresa (`AD-1`/`AD-14`, consola entregada por E01); solo agrega catálogos operativos y parámetros de despacho.
- Touch point: `epic-agrupacion-y-asignacion` (E02) — consume unidades, operadores, ayudantes, gasolineras y almacenes, tiempo de servicio por parada y plazo de la reserva.
- Touch point: `epic-seguimiento-en-vivo` (E05) — consumirá el catálogo de unidades y operadores para la resolución IMEI a unidad.

## References

- [parent — _bmad-output/initiative-geokontrol/initiative-geokontrol.md, section Capabilities]
- [prd — _bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md, section Epic map (E09)]
- [architecture — _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md, section Invariants and decisions (AD-14)]
- [contract — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml, grupos catalogs y parámetros del despacho]
- [architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md, section Catálogos operativos y parámetros del despacho (AD-25)]
- [schema — infra/migrations/202612090001_dispatch_catalogs.sql, secciones up y down]
- [ux-epic — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/ux-epic-catalogos-operativos.md, secciones Screens and IA y States and edge cases]
- [experience — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/EXPERIENCE.md, secciones screens-and-surfaces, key-flows, state-patterns y microcopy]
- [design — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/mockups/catalogos-1.html]
- [design — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md, secciones Colors y Components]

## Notes

- Decision: 2026-12-09 — Épica creada por decisión del dueño al abrir `E02`: el alta de almacenes (pin, nombre, 30 min configurables por almacén) y de los demás catálogos del despacho vive aquí; `E02` y `E05` solo consumen.
- Decision: 2026-12-09 — `AD-25` (diseño técnico de E02) fija el esquema de los catálogos: E09 administra las tablas de la migración `202612090001_dispatch_catalogs.sql` sin cambiar nombre, tipo ni nulabilidad de las columnas que el despacho lee, y su diseño de épica lee el diseño de E02 antes de escribir su propio esquema.
- Decision: 2026-12-10 — Sin `prd-epic`: el alcance lo fijan el contrato de `E02` (grupo catálogos), la migración `202612090001_dispatch_catalogs.sql` (columnas, nulos, topes y valores por defecto) y la consola de administración de `E01` (roles de `AD-14`, patrón de pantalla y captura de pin). El único borde de producto —quién administra— ya lo cerró el dueño el 2026-12-09 al crear la épica: el `administrador`. Lo que queda abierto es de UX y de mecánica, no de descubrimiento.
- Decision: 2026-12-10 — Orden E01 → E02 → E09: esta épica consume el esquema que fijó la migración de E02 (`202612090001`) y la lectura de solo activos que ya implementa el armado, así que primero se entrega el consumidor y luego su administración. Antes iba antes de E02 porque las historias S3 y S4 sembraban las filas a mano; ese motivo desapareció al cerrar E02. Dentro de la épica el orden es 9.1 → 9.2 → 9.3 sobre la misma pantalla de `/admin`.
- Source conflict: [`prd-geokontrol.md`](../../prd-geokontrol/prd-geokontrol.md) todavía dice que `E09` abre en paralelo con `E02`; la decisión del 2026-12-10 la pone después. Se mantiene la decisión y la corrección del PRD queda para John.
- Decision: 2026-12-10 — Pasada de UX aceptada por el dueño: `ux-epic-catalogos-operativos` con Sally en un chat aparte antes de detallar las historias, porque las cinco listas, sus estados y el mockup de la pantalla no existen y el `EXPERIENCE.md` del sistema ubica al `administrador` solo en cuentas, roles y datos de empresa. El corte en tres historias queda en borrador hasta que ese run exista; no cambia el alcance ni las IDs.
- Decision: 2026-12-11 — Adoptado `ux-epic-catalogos-operativos` (`v1.1.0`, `status: final`) como compañero: una pantalla `/admin/catalogos` con seis pestañas que son rutas hijas, formulario en línea y nunca modal, fila inactiva visible y atenuada, y mockup estilizado con diez estados. Añade `E09-REQ-26` porque la columna `Último cambio` exige el nombre de quien cambió la fila, ya resuelto por el backend.
- Decision: 2026-12-11 - La épica no cierra hasta resolver los dos defectos de costura que dejó su retrospectiva (F1 y F2): viven como bugs `9.4` y `9.5` dentro de esta épica, no en `backlog/`, porque E09 abrió los catálogos y los parámetros que los provocan. `9.4` va primero por corromper en silencio el registro auditable de un viaje guardado; `9.5` después, porque al menos se ve al intentar guardar. Los seis defectos restantes y las acciones de proceso de la retrospectiva siguen diferidos.
- Decision: 2026-12-11 - Épica cerrada en `done`: las cinco entradas en `done` (tres historias y los dos bugs de costura), el chequeo de cierre corrido contra la evidencia de implementación (26 de 26 requisitos, `INV-15` con el conjunto exacto de columnas, `OKR-1` mapeado por `E09-REQ-15`, las tres cláusulas de `Done when` con prueba) y el veredicto de la retrospectiva sin motivo para seguir abierto: los dos defectos altos que lo justificaban están corregidos y probados contra PostgreSQL 18. Las acciones restantes de la retrospectiva siguen diferidas en `deferred-work.md` (dueño, 2026-12-11).
- Parked: rendimiento de referencia de la unidad en km/L, pedido por el dueño el 2026-12-11. Queda fuera de `E09`: no hay requisito que lo cubra, la migración `202612090001` no tiene columna y el brief declara la referencia en litros por 100 km, que es como compara `E04`. Necesita requisito (`John`), columna y unidad canónica (`Winston`) antes de que una historia lo incluya; el mockup lo dibuja y la historia 9.1 no lo captura.
- Decision: 2026-12-11 — Aprobado el juego de tres historias refinadas con sus archivos, requisitos y verificación: la 9.1 queda lista para arrancar y la 9.2 y la 9.3 esperan su turno. El corte pasó los chequeos de conjunto dos veces; los huecos que encontraron —atomicidad, cobertura de `E09-REQ-04`/`26` en las dos listas con pin, `INV-15` verificable y seis comportamientos de la UX sin dueño— quedaron corregidos antes de la aprobación.
