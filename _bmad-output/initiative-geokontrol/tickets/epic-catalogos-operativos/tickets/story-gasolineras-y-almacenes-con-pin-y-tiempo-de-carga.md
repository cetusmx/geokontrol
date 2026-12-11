---
id: 2
type: story
title: "Gasolineras y almacenes con pin y tiempo de carga"
parent: epic-catalogos-operativos
covers: [E09-REQ-13, E09-REQ-14, E09-REQ-15, E09-REQ-16, E09-REQ-17, E09-REQ-18, E09-REQ-04, E09-REQ-26]
okrs: [OKR-1]
invariants: [INV-15]
context: [_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md, _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml, infra/migrations/202612090001_dispatch_catalogs.sql, _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/ux-epic-catalogos-operativos.md, _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/EXPERIENCE.md, _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/mockups/catalogos-1.html]
after: [1]
refined: true
hitl: false
risk: medium
---

# Gasolineras y almacenes con pin y tiempo de carga

## Description

Sobre la pantalla de catálogos que abre la historia 1, el administrador captura en el mapa el pin de cada gasolinera y de cada almacén, fija los minutos de carga por almacén (30 por defecto) y el despacho los ofrece como parada sin tocar las paradas de los viajes ya guardados.

## Requirements

- **E09-REQ-13 — Alta de gasolinera con pin:** WHEN el `administrador` da de alta una gasolinera, el sistema shall exigir nombre y un pin capturado en el mapa.
- **E09-REQ-13 — Edición de gasolinera:** WHEN el `administrador` edita una gasolinera, el sistema shall aceptar cambios de nombre y de pin.
- **E09-REQ-14 — Gasolinera sin pin:** IF la gasolinera llega sin coordenadas, THEN el sistema shall responder `400 VALIDATION_ERROR` con el campo `pin` y dejar el formulario abierto.
- **E09-REQ-14 — Pin fuera de rango:** IF las coordenadas caen fuera de latitud ±90 o longitud ±180, THEN el sistema shall responder `400 VALIDATION_ERROR` sin escribir.
- **E09-REQ-15 — Alta de almacén:** WHEN el `administrador` da de alta un almacén, el sistema shall exigir nombre, pin y minutos de carga entre 1 y 480.
- **E09-REQ-16 — Treinta minutos por defecto:** WHEN el `administrador` no indica minutos de carga, el sistema shall guardar 30 minutos.
- **E09-REQ-16 — Minutos fuera de rango:** IF los minutos de carga quedan fuera de 1 a 480, THEN el sistema shall responder `400 VALIDATION_ERROR` sin escribir.
- **E09-REQ-17 — Edición de almacén:** WHEN el `administrador` edita un almacén, el sistema shall aceptar cambios de nombre, pin y minutos de carga.
- **E09-REQ-18 — Viajes guardados intactos:** WHEN el `administrador` edita un almacén, el sistema shall no modificar el pin ni los minutos de las paradas de viajes ya guardados.
- **E09-REQ-13 — Captura sin Google Maps:** IF el mapa no carga, THEN el sistema shall mantener la captura de pin disponible en el respaldo SVG.
- **E09-REQ-14 — Fila antigua sin pin:** IF una fila guardada sin pin se edita, THEN el sistema shall exigir el pin antes de guardar.
- **E09-REQ-26 — Último cambio legible:** WHEN el `administrador` lista gasolineras o almacenes, el sistema shall devolver el nombre de quien cambió la fila y la hora.
- **E09-REQ-04 — Filas inactivas de los dos catálogos:** WHEN el `administrador` desactiva o reactiva una gasolinera o un almacén, el sistema shall conservarla inactiva y reflejarlo en la lista del despacho.

## Invariants & Boundaries

- Binding invariants: `INV-15` (aislamiento por empresa).
- Must not change: los dos catálogos conservan las columnas de la migración `202612090001` —`lat`/`lng` `NOT NULL`, `loading_minutes` `1..480` con `30` por defecto— sin renombrarlas ni relajarlas (`AD-25`).
- Must not change: la parada guardada conserva el pin y los minutos congelados en `trip_stops`; la lectura del armado sigue mostrando la fila activa del catálogo.
- Must not change: editar una gasolinera o un almacén que ya está en un viaje abierto no altera la parada guardada de ese viaje.
- Must not change: `E02` decide el orden de las paradas de almacén (`AD-22`); esta historia solo administra el catálogo.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E09-REQ-13 | Alta de gasolinera con nombre y pin | `201` y la fila aparece activa con sus coordenadas | Test API + DB |
| E09-REQ-13 | Editar nombre y pin de la gasolinera | `200` con los valores nuevos | Test API + DB |
| E09-REQ-14 | Alta de gasolinera sin `lat`/`lng` | `400 VALIDATION_ERROR` con `fields.pin` y sin fila nueva | Test negativo API |
| E09-REQ-14 | Alta con `lat` `95` | `400 VALIDATION_ERROR` sin escribir | Test negativo API |
| E09-REQ-15 | Alta de almacén con pin y `45` minutos | `201`; la fila guarda `45` | Test API + DB |
| E09-REQ-16 | Alta de almacén sin minutos | La fila guarda `30` | Test API + DB |
| E09-REQ-16 | Alta con `0` y `481` minutos | `400 VALIDATION_ERROR` sin escribir | Test negativo API |
| E09-REQ-17 | Editar almacén: nombre, pin y minutos | `200` y el armado ofrece los valores nuevos | Test API + UI |
| E09-REQ-18 | Editar los minutos de un almacén que ya está en un viaje guardado | La parada del viaje conserva sus minutos y su pin | Test transaccional API + DB |
| E09-REQ-13 | Guardar con el mapa caído | El respaldo SVG captura y guarda las mismas coordenadas | Test UI |

Verify: El administrador crea un almacén con pin y 45 minutos y una gasolinera con pin; el supervisor los agrega como parada en el armado, y editar después los minutos del almacén no cambia la parada de un viaje ya guardado.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/epic-catalogos-operativos.md, section Requirements
- design — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md#components
- design — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/ux-epic-catalogos-operativos.md#screens-and-ia
- design — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/EXPERIENCE.md#key-flows (UJ-2)
- design — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/EXPERIENCE.md#state-patterns
- design — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/mockups/catalogos-1.html
- design — _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md#component-patterns
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#invariants-and-decisions (AD-22, AD-25, AD-27)
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#paradas-especiales
- contract — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml, special_stop_rules
- schema — infra/migrations/202612090001_dispatch_catalogs.sql, tablas fuel_stations y warehouses

## Notes

- Assumption: el respaldo SVG se extrae a un componente único en esta historia, en lugar de sumar una cuarta copia a las tres que ya existen.
- Open question: si el pin de gasolinera y almacén debe pasar por validación vial de OSRM como el de entrega. No bloquea la interfaz.
