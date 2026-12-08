---
id: 4
type: story
title: "Corrección de captura y cancelación en mostrador o solicitada"
parent: epic-pedido-con-pin-verificado
covers: [E01-REQ-11, E01-REQ-12, E01-REQ-13, E01-REQ-14, E01-REQ-15]
invariants: [INV-12, INV-15]
context: [_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md, _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/EXPERIENCE.md, _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/mockups/vendedor-mostrador.html, _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md, _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/contract.yaml]
after: [3]
refined: true
hitl: false
risk: medium
---

# Corrección de captura y cancelación en mostrador o solicitada

## Description

Sobre los pedidos capturados y `/mostrador` entregados por las historias 2 y 3, el vendedor consulta los pedidos del día, corrige los datos permitidos manteniendo la ubicación bloqueada y cancela directamente o solicita la cancelación si el pedido ya está asignado. Esta historia publica los avisos de tablero en PostgreSQL y `GET /api/v1/board-notices` para su consumo en `E02`.

## Requirements

- **E01-REQ-11 — Listado operativo en Pedidos del día:** WHEN el vendedor abre `Pedidos del día` en `/mostrador`, la vista shall listar los pedidos creados en el día operativo con búsqueda y panel de detalle.
- **E01-REQ-11 — Edición permitida en estado capturado:** WHILE el pedido está en `capturado`, el vendedor shall poder editar folio, fecha probable, cliente, referencias, teléfono, horarios y observaciones con registro de auditoría.
- **E01-REQ-11 — Rechazo de actualización vacía:** IF la petición de edición omite todos los campos modificables, THEN el backend shall rechazarla sin registrar evento de auditoría.
- **E01-REQ-12 — Bloqueo de ubicación tras guardar:** IF una petición modifica domicilio, coordenadas o punto de un pedido guardado, THEN el backend shall rechazarla manteniendo la ubicación congelada.
- **E01-REQ-13 — Bloqueo total de pedido asignado:** WHILE el pedido está en `asignado` o posterior, el sistema shall bloquear toda edición del vendedor y mostrar el detalle en solo lectura.
- **E01-REQ-14 — Cancelación directa sin asignar:** WHILE el pedido está `capturado`, WHEN el vendedor confirma cancelar, el backend shall pasarlo a `cancelado` y emitir aviso en tablero.
- **E01-REQ-15 — Solicitud de cancelación en pedido asignado:** WHILE el pedido está `asignado`, WHEN el vendedor solicita cancelar, el backend shall pasarlo a `cancelacion_solicitada` y emitir aviso al supervisor.
- **E01-REQ-15 — Consulta de avisos para supervisión:** El backend shall restringir la consulta de avisos de tablero exclusivamente a cuentas con rol `supervisor` o `dueno`.

## Invariants & Boundaries

- Binding invariants: `INV-12 — Pin capturado una vez`, `INV-15 — Aislamiento por empresa`.
- Must not change: No implementar la transición `cancelacion_solicitada -> cancelado` ni la confirmación `ack` de avisos en interfaz (la asignación de unidades y consola del supervisor pertenecen a `E02`); editar `customerName` modifica únicamente `customer_name_snapshot` del pedido sin alterar `customers`; al pasar un pedido a `cancelado` se limpia su `joint_delivery_group_id` para evitar sugerirlo en `E02`. Dado que `E02` no existe aún, las pruebas de `asignado` siembran ese estado con fixture SQL directo en PostgreSQL.

## Verification

Verify: Un pedido capturado permite editar datos sin tocar ubicación y cancelar directo con aviso; un pedido situado en estado asignado mediante fixture SQL rechaza ediciones y pasa a cancelación solicitada con aviso pendiente verificable en `GET /api/v1/board-notices`.

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E01-REQ-11 | `Pedidos del día` (pedido capturado hoy para fecha futura), `PATCH /orders/:id` válido, `PATCH {}` vacío y acceso `supervisor`/`dueno`/`administrador` | `GET /orders?date=` filtra por `created_at` local (`supervisor`/`dueno` leen; `PATCH` de rol ajeno da `403`); `PATCH` válido registra `edited` (`author_id`, hora UTC) sin mutar `customers.name`; `{}` da `400 EMPTY_PATCH_PAYLOAD` | Test API + UI |
| E01-REQ-12 | `PATCH /orders/:id` con `addressText`, `lat`, `lng` o alias (`deliveryAddressText`, `deliveryLat`, `deliveryLng`, `deliveryPointId`) | HTTP `400 LOCATION_FIELDS_IMMUTABLE` (no descartado en silencio por Zod); ubicación congelada en `detail-drawer` | Test negativo API/UI |
| E01-REQ-13 | `PATCH /orders/:id` en `asignado` (fixture SQL) y apertura de `detail-drawer` en `asignado`/`cancelacion_solicitada`/`cancelado` | HTTP `409 ORDER_NOT_EDITABLE_IN_STATUS`; `detail-drawer` en solo lectura (`"Asignado a reparto · Solo lectura"` en `asignado`); solicitud habilitada solo en `asignado` | Test API + UI |
| E01-REQ-14 | `POST /orders/:id/cancel` en `capturado` (con motivo opcional y en pedido con `joint_delivery_group_id`) vs en `asignado`/`cancelado` | En `capturado` pasa a `cancelado`, limpia `joint_delivery_group_id`, guarda `cancelled_by`/`cancelled_at` + evento `direct_cancelled` + aviso `info`; en `asignado` da `409 ORDER_ALREADY_ASSIGNED`; en `cancelado`/`cancelacion_solicitada` da `409 ORDER_NOT_CANCELLABLE_IN_STATUS` | Test transaccional API/UI |
| E01-REQ-15 | `POST /orders/:id/request-cancellation` en `asignado` (fixture SQL) vs en `capturado`/`cancelacion_solicitada` y lectura de avisos | En `asignado` pasa a `cancelacion_solicitada` con `cancelled_by`/`cancelled_at` nulos, evento `cancellation_requested` y aviso `pending` en `GET /api/v1/board-notices` (`supervisor`/`dueno` OK; `vendedor` `403`); otro estado da `409 ORDER_NOT_ASSIGNED_FOR_REQUEST` | Test API + UI |

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/epic-pedido-con-pin-verificado.md, section Requirements
- design — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md#components
- design — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/EXPERIENCE.md#e01-uj-3--e01-uj-4--corrección-en-capturado-y-cancelación-directa-o-solicitada
- design — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/mockups/vendedor-mostrador.html
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md#ciclo-de-vida-del-pedido-y-eventos-al-tablero-e01-s4
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md#ad-16--tablero-de-avisos-y-solicitudes-de-cancelación-desacoplado-de-la-ui-de-e02
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/contract.yaml
