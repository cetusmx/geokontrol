---
id: 3
type: story
title: "Autocompletado, historial de pines y entrega conjunta"
parent: epic-pedido-con-pin-verificado
covers: [E01-REQ-02, E01-REQ-03, E01-REQ-04, E01-REQ-08, E01-REQ-09, E01-REQ-10]
invariants: [INV-12]
context: [_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md, _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/EXPERIENCE.md, _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/mockups/vendedor-mostrador.html, _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md, _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/contract.yaml]
after: [2]
refined: true
hitl: false
risk: medium
---

# Autocompletado, historial de pines y entrega conjunta

## Description

Extendiendo la captura y validación de la historia 2 sobre pedidos capturados, el vendedor autocompleta clientes, reutiliza o ajusta domicilios verificados sin alterar históricos y vincula entrega conjunta solo en el mismo domicilio. Esta historia entrega `/mostrador` listo para consulta, corrección y cancelación en la historia 4.

## Requirements

- **E01-REQ-02 — Autocompletado de clientes previos:** WHEN el vendedor escribe al menos dos caracteres del nombre del cliente tras quitar espacios, el sistema shall sugerir coincidencias previas por nombre normalizado.
- **E01-REQ-02 — Despliegue de historial y envíos del día:** WHEN el vendedor selecciona un cliente sugerido, la vista shall mostrar sus puntos verificados y pedidos activos del día.
- **E01-REQ-02 — Limpieza de identidad al cambiar nombre:** WHEN el vendedor modifica manualmente el nombre del cliente tras elegir una sugerencia, la vista shall limpiar el cliente y el punto seleccionados.
- **E01-REQ-03 — Reutilización y validación de pin previo:** WHEN el vendedor selecciona un punto guardado, el mapa shall ubicar el pin en sus coordenadas, prellenar domicilio y referencias guardadas, permitir ajustarlos y exigir validación OSRM antes de guardar.
- **E01-REQ-04 — Actualización del punto sin alterar históricos:** WHEN el vendedor guarda un pedido tras elegir un punto existente, el backend shall actualizar ese punto (domicilio, referencias y coordenadas) sin modificar pedidos históricos.
- **E01-REQ-04 — Alta de domicilio adicional del cliente:** WHEN el vendedor guarda un pedido para un cliente existente con domicilio nuevo, el backend shall crear otro punto de entrega.
- **E01-REQ-04 — Validación de pertenencia cliente y punto:** IF el punto seleccionado no pertenece al cliente o falta el cliente, THEN el backend shall rechazar el guardado sin crear el pedido.
- **E01-REQ-08 — Aviso de pedido previo del mismo día:** WHEN el cliente elegido tiene pedidos activos creados hoy según `APP_TIMEZONE`, la vista shall mostrar el aviso de entrega conjunta sugerida.
- **E01-REQ-09 — Asociación por mismo domicilio:** WHEN el vendedor confirma entrega conjunta sobre un pedido activo del día en el mismo punto, el backend shall vincular ambos pedidos.
- **E01-REQ-10 — Separación por domicilio distinto o inactivo:** IF el pedido del día elegido pertenece a otro punto, fue cancelado o tiene cancelación solicitada, THEN el backend shall rechazar la asociación conjunta.

## Invariants & Boundaries

- Binding invariants: `INV-12 — Pin capturado una vez`.
- Must not change: No alterar las coordenadas ni el primer ETA de pedidos históricos en `orders` al reajustar un `delivery_point`; no permitir agrupar entregas de clientes distintos, de pedidos en `cancelado` o `cancelacion_solicitada`, ni de fechas previas al día operativo actual en `America/Mexico_City`.

## Verification

Verify: Al elegir un cliente con pedido activo de hoy, se muestra el aviso de entrega conjunta; vincular en el mismo domicilio persiste la relación mientras otro domicilio la rechaza, y mover un pin guardado no altera pedidos previos.

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E01-REQ-02 | Búsqueda en `GET /customers/search` con acentos, espacios (`"  a "`) o rol ajeno (`administrador`) | `trim()` previo al mínimo 2 chars (`400 VALIDATION_ERROR` si no cumple); devuelve `pg_trgm` con puntos y pedidos de hoy; rol ajeno da `403` | Test API + PG |
| E01-REQ-03 | Selección de chip de domicilio previo, con y sin arrastre, y edición manual de `customerName` | El pin se centra en las coordenadas guardadas; siempre exige pulsar `Validar pin` para validar en OSRM (se mueva o no) antes de guardar; editar nombre limpia IDs | Test UI / E2E |
| E01-REQ-04 | Guardar moviendo `deliveryPointId` vs omitiéndolo vs `deliveryPointId` sin `customerId` o de otro cliente | Con ID propio actualiza `delivery_points` y deja intacto pedido previo; sin ID crea nueva fila; desajuste/omisión da `422 DELIVERY_POINT_CUSTOMER_MISMATCH` | Test transaccional API |
| E01-REQ-08, E01-REQ-09 | Cliente con pedido activo hoy (incluyendo caso nocturno 20:00 MX = día siguiente UTC) y mismo `deliveryPointId` | UI muestra `alert-banner-warn` con selector entre pedidos elegibles; `POST /orders` vincula `joint_delivery_group_id` bajo `FOR UPDATE` | Test API + E2E |
| E01-REQ-10 | `jointDeliveryWithOrderId` con punto distinto, `deliveryPointId` omitido, o destino en `cancelacion_solicitada`/`cancelado` | HTTP `422 JOINT_DELIVERY_DIFFERENT_POINT` o `JOINT_DELIVERY_INELIGIBLE`; UI deshabilita vinculación al cambiar de domicilio | Test negativo API/UI |

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/epic-pedido-con-pin-verificado.md, section Requirements
- design — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md#components
- design — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/EXPERIENCE.md#e01-uj-2--segunda-compra-del-mismo-cliente-el-mismo-día
- design — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/mockups/vendedor-mostrador.html
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md#flujo-de-validación-vial-reutilización-de-pin-y-entrega-conjunta-e01-s2-e01-s3
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/contract.yaml
