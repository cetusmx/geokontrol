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
after: []
refined: false
risk: low
---

# E09: Administración de catálogos operativos

## Description

La usa el `administrador` sobre el módulo de administración entregado por E01: da de alta, edita y desactiva los catálogos que el despacho consume —unidades, operadores, ayudantes (solo nombre), gasolineras y almacenes (pin, nombre y tiempo de carga por almacén, 30 minutos por defecto)— y fija los parámetros de empresa del despacho: tiempo de servicio por parada y plazo de la reserva del armado. Nació al abrir `E02` porque ningún ticket construía esos catálogos y tanto `E02-S3`/`S4` como `E05` los esperan (decisión del dueño, 2026-12-09).

## Outcome

El administrador mantiene los catálogos operativos sin tocar el despacho, y el supervisor encuentra unidades, operadores, ayudantes, gasolineras y almacenes listos para armar viajes (CAP-11, habilita OKR-1).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
|---|---|---|---|---|---|---|---|
| OKR-1 (habilitador) | Catálogos del despacho disponibles y editables por el administrador | No existen | — | — | — | El supervisor agrega como parada un almacén recién dado de alta | Por definir al refinar |

## Invariants

- **INV-15 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de una sola empresa.

## Done when

- El administrador da de alta, edita y desactiva unidades, operadores, ayudantes, gasolineras y almacenes con pin, nombre y tiempo de carga por almacén (30 min por defecto).
- Los parámetros de empresa del despacho (tiempo de servicio por parada y plazo de la reserva del armado) son editables con autor y hora del cambio.
- El supervisor de `E02` consume cada catálogo dado de alta: el almacén aparece como parada disponible en el armado, y la unidad y el operador en la tripulación.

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

## Notes

- Decision: 2026-12-09 — Épica creada por decisión del dueño al abrir `E02`: el alta de almacenes (pin, nombre, 30 min configurables por almacén) y de los demás catálogos del despacho vive aquí; `E02` y `E05` solo consumen.
- Decision: 2026-12-09 — `AD-25` (diseño técnico de E02) fija el esquema de los catálogos: E09 administra las tablas de la migración `202612090001_dispatch_catalogs.sql` sin cambiar nombre, tipo ni nulabilidad de las columnas que el despacho lee, y su diseño de épica lee el diseño de E02 antes de escribir su propio esquema.
- Open question: Al abrir la épica, decidir si pasa por `prd-epic` (John) y pasada de UX (Sally) o si sus historias se rebanan directo contra el módulo de administración entregado por E01.
