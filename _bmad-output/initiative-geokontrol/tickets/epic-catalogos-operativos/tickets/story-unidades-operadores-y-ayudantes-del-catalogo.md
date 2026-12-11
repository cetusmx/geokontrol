---
id: 1
type: story
title: "Unidades, operadores y ayudantes del catálogo"
parent: epic-catalogos-operativos
covers: [E09-REQ-01, E09-REQ-02, E09-REQ-03, E09-REQ-04, E09-REQ-05, E09-REQ-06, E09-REQ-07, E09-REQ-08, E09-REQ-09, E09-REQ-10, E09-REQ-11, E09-REQ-12, E09-REQ-23, E09-REQ-24, E09-REQ-25, E09-REQ-26]
okrs: []
invariants: [INV-15]
context: [_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md, _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml, infra/migrations/202612090001_dispatch_catalogs.sql, _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/ux-epic-catalogos-operativos.md, _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/EXPERIENCE.md, _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/mockups/catalogos-1.html]
after: [epic-pedido-con-pin-verificado, epic-agrupacion-y-asignacion]
refined: true
hitl: false
risk: medium
---

# Unidades, operadores y ayudantes del catálogo

## Description

Sobre la consola de administración de E01, el administrador lista, da de alta, edita, desactiva y reactiva unidades, operadores y ayudantes; el despacho ve al instante solo las filas activas y un viaje abierto que usa una fila desactivada sigue cerrable.

## Requirements

- **E09-REQ-01 — Entrada a la pantalla:** WHEN el `administrador` abre `/admin/catalogos`, el sistema shall redirigir a `unidades`.
- **E09-REQ-01 — Tira de pestañas:** WHEN el `administrador` abre la pantalla, el sistema shall mostrar las cinco listas con su conteo.
- **E09-REQ-01 — Pestañas que son rutas:** WHEN el `administrador` recarga una pestaña o usa atrás, el sistema shall leer la lista de la ruta y conservar la pestaña.
- **E09-REQ-01 — Formulario en línea:** WHEN el `administrador` abre un alta o una edición, el sistema shall mostrarla dentro de la tabla con un solo formulario abierto.
- **E09-REQ-01 — Orden fijo:** WHEN el `administrador` lista una tabla, el sistema shall ordenar unidades por código y las demás listas por nombre.
- **E09-REQ-01 — Teclado:** WHEN el `administrador` recorre la pantalla con teclado, el sistema shall mover el foco entre pestañas, abrir con `Enter` y cerrar con `Escape`.
- **E09-REQ-01 — Activas e inactivas:** WHEN el `administrador` abre una lista, el sistema shall listar sus filas activas e inactivas en la misma tabla, atenuando las inactivas.
- **E09-REQ-02 — Solo el administrador:** IF quien pide la administración de catálogos no es `administrador`, THEN el sistema shall rechazar la petición con `403 FORBIDDEN`.
- **E09-REQ-02 — Sin entrada en la navegación:** IF la sesión no es `administrador`, THEN el sistema shall ocultar la entrada `Catálogos` y redirigir la URL directa a la pantalla del rol.
- **E09-REQ-03 — Autor y hora al escribir:** WHEN el `administrador` crea o edita una fila, el sistema shall guardar autor y hora del cambio.
- **E09-REQ-26 — Último cambio legible:** WHEN el `administrador` lista una fila, el sistema shall devolver el nombre de quien la cambió y la hora, ya resueltos.
- **E09-REQ-04 — Desactivar conserva la fila:** WHEN el `administrador` desactiva una fila, el sistema shall marcarla inactiva sin borrarla y retirarla de la lista que consume el despacho.
- **E09-REQ-08 — Reactivar devuelve al despacho:** WHEN el `administrador` reactiva una fila, el sistema shall devolverla a la lista que consume el despacho.
- **E09-REQ-05 — Alta de unidad:** WHEN el `administrador` da de alta una unidad, el sistema shall exigir el código y aceptar una placa opcional.
- **E09-REQ-06 — Código repetido:** IF el código de la unidad ya existe, THEN el sistema shall rechazar el alta con `409 UNIT_CODE_TAKEN` y mantener el formulario abierto.
- **E09-REQ-07 — Edición de unidad:** WHEN el `administrador` edita una unidad, el sistema shall aceptar cambios de código y placa sin cambiar su identificador.
- **E09-REQ-09 — Alta de operador:** WHEN el `administrador` da de alta un operador, el sistema shall exigir el nombre y aceptar un teléfono opcional.
- **E09-REQ-10 — Edición de operador:** WHEN el `administrador` edita un operador, el sistema shall aceptar cambios de nombre y teléfono.
- **E09-REQ-11 — Alta de ayudante:** WHEN el `administrador` da de alta un ayudante, el sistema shall exigir solo el nombre.
- **E09-REQ-12 — Edición de ayudante:** WHEN el `administrador` edita un ayudante, el sistema shall aceptar el cambio de nombre.
- **E09-REQ-05 — Campo obligatorio vacío:** IF el alta llega sin el campo obligatorio, THEN el sistema shall responder `400 VALIDATION_ERROR` con el campo en `fields`.
- **E09-REQ-23 — Lectura del despacho solo de activos:** WHEN el despacho lee los catálogos, el sistema shall devolver solo las filas activas de las cinco listas.
- **E09-REQ-24 — Alta visible al instante:** WHEN el `administrador` da de alta una fila de catálogo, el sistema shall ofrecerla en el despacho sin reiniciar ni recompilar.
- **E09-REQ-25 — Viaje abierto sobre fila inactiva:** IF la fila desactivada está en un viaje abierto, THEN el sistema shall dejarlo intacto y permitir cerrarlo.
- **E09-REQ-01 — Cambios sin guardar:** IF el formulario tiene cambios sin guardar, THEN el sistema shall pedir un segundo clic antes de cambiar de pestaña.

## Invariants & Boundaries

- Binding invariants: `INV-15` (aislamiento por empresa).
- Must not change: las cinco listas conservan las columnas de la migración `202612090001` sin renombrarlas, retiparlas ni anularlas (`AD-25`); `code`, `full_name` y su unicidad siguen como están.
- Must not change: la lectura del despacho sigue filtrando `is_active = true` en [`loadCatalogs`](../../../../../apps/api/src/dispatch/trips.ts#L112) y la del detalle del viaje sigue uniendo la unidad y el operador por id, sin filtro de estado.
- Must not change: la consola de cuentas, roles y datos de empresa de `E01` no se toca; esta historia solo suma la entrada `Catálogos` a la barra lateral.
- Must not change: no hay borrado de filas; el retiro es la desactivación.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E09-REQ-01 | Abrir `/admin/catalogos` | Redirige a `unidades` con las cinco pestañas y sus conteos | Test UI |
| E09-REQ-01 | Lista con filas activas e inactivas | Ambas se ven en la misma tabla; las inactivas atenuadas | Test UI + API |
| E09-REQ-02 | Pedir la lista con sesión de `supervisor` | `403 FORBIDDEN` | Test negativo API |
| E09-REQ-03, E09-REQ-26 | Crear una unidad y volver a listar | `created_by`/`updated_by` con autor y la lista muestra nombre y hora | Test API + DB |
| E09-REQ-04 | Desactivar una unidad | La fila sigue en la lista como inactiva y desaparece del despacho | Test API + UI |
| E09-REQ-08 | Reactivar la misma unidad | Vuelve a la lista del despacho | Test API + UI |
| E09-REQ-05 | Alta de unidad con código y placa | `201` con la fila creada | Test API + DB |
| E09-REQ-06 | Alta con un código ya usado | `409 UNIT_CODE_TAKEN` y ninguna fila nueva | Test negativo API |
| E09-REQ-07 | Editar código y placa | `200` y el `id` no cambia | Test API + DB |
| E09-REQ-09, E09-REQ-10 | Alta y edición de operador con y sin teléfono | `201`/`200` con los valores enviados | Test API + DB |
| E09-REQ-11, E09-REQ-12 | Alta y edición de ayudante con solo el nombre | `201`/`200` con el nombre nuevo | Test API + DB |
| E09-REQ-05 | Alta sin el código | `400 VALIDATION_ERROR` con `fields.code` | Test negativo API |
| E09-REQ-23 | Leer los catálogos del despacho con una fila inactiva | La fila inactiva no aparece | Test API |
| E09-REQ-24 | Crear un ayudante y abrir el armado | El ayudante nuevo aparece sin reiniciar | Test UI + API |
| E09-REQ-25 | Desactivar una unidad que está en un viaje abierto | El viaje conserva su unidad y se puede cerrar | Test transaccional API + DB |
| E09-REQ-01 | Recargar una pestaña y volver atrás | La lista de la ruta se mantiene y la pestaña sigue activa | Test UI |
| E09-REQ-02 | Abrir `/admin/catalogos` con sesión de `supervisor` | La entrada no aparece en la navegación y la URL redirige a su pantalla | Test UI |
| INV-15 | Inspeccionar el esquema tras esta historia | Las cinco tablas del catálogo no tienen columna de empresa | Test de esquema |

Verify: El administrador crea una unidad, un operador y un ayudante, los ve en la lista con su estado y desactiva la unidad; el supervisor abre el armado y la unidad ya no aparece, mientras un viaje abierto con esa unidad sigue mostrándose y se puede cerrar.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/epic-catalogos-operativos.md, section Requirements
- design — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md#components
- design — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/ux-epic-catalogos-operativos.md#screens-and-ia
- design — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/EXPERIENCE.md#key-flows (UJ-1)
- design — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/EXPERIENCE.md#state-patterns
- design — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/EXPERIENCE.md#microcopy
- design — _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/ux-epic-catalogos-operativos/mockups/catalogos-1.html
- design — _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md#component-patterns
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#invariants-and-decisions (AD-25)
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#catálogos-operativos-y-parámetros-del-despacho
- contract — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml, group catalogos
- schema — infra/migrations/202612090001_dispatch_catalogs.sql, tablas units, operators y assistants

## Notes

- Assumption: la administración de catálogos expone una ruta propia por lista bajo `/api/v1/admin/catalogos`, porque el contrato de `E02` solo trae lectura de activos para `supervisor` y `dueño`.
- Assumption: la pantalla no captura el rendimiento de referencia de la unidad; queda fuera por decisión de la épica del 2026-12-11 hasta que existan requisito y columna.
- Open question: cuántas filas tolera una lista sin buscador; el buscador está diferido y se decide si el catálogo crece.
