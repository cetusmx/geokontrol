---
title: 'Autocompletado, historial de pines y entrega conjunta'
type: feature
ticket: '3'
created: '2026-12-08'
status: built
baseline_revision: '08502d06f4f9514ac55f8faeb82d99d3e6e7c18c'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran:
  - quick
review_loop_iteration: 0
context:
  - AGENTS.md
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md
  - _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/mockups/vendedor-mostrador.html
  - _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md
  - _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/contract.yaml
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E01-REQ-02, E01-REQ-03, E01-REQ-04, E01-REQ-08, E01-REQ-09, E01-REQ-10, INV-12

**Problem:** Aunque `/mostrador` ya captura pedidos nuevos con pin validado por OSRM, el vendedor aún no puede autocompletar clientes previos, reutilizar o ajustar sus puntos verificados ni vincular entregas conjuntas del día en el mismo domicilio.

**Approach:** Extender `packages/core` y `apps/api` con `GET /api/v1/customers/search` (búsqueda `pg_trgm` normalizada, puntos guardados y pedidos activos de hoy en `APP_TIMEZONE`) y soporte transaccional de `customerId`, `deliveryPointId` y `jointDeliveryWithOrderId` en `POST /api/v1/orders`, e integrar autocompletado, chips `pin-chip` y `alert-banner-warn` en `/mostrador`.

## Boundaries & Constraints

**Always:** `INV-12` (un pin guardado se congela como snapshot en `orders`; reajustar un `delivery_point` actualiza futuras ventas sin alterar `delivery_address_snapshot`, `delivery_lat`, `delivery_lng` ni `initial_eta_seconds` de pedidos históricos); exigir validación OSRM (`Validar pin`) siempre que se elija un punto previo, se mueva o no el pin; evaluar "hoy" exclusivamente en `APP_TIMEZONE` (`America/Mexico_City`); mantener aislamiento sin columna `empresa_id`.

**Never:** Alterar coordenadas o primer ETA de pedidos previos en `orders`; permitir entrega conjunta entre clientes distintos, en otro domicilio o hacia pedidos en `cancelado` / `cancelacion_solicitada` / fechas previas; implementar la pestaña `Pedidos del día`, edición de pedidos guardados, cancelaciones o `board-notices` (reservados para Historia `1.4`); añadir migraciones si el esquema `202612080001..0003` ya contiene todas las columnas e índices necesarios.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|---|
| E01-REQ-02 | Búsqueda autocompletado y rol | `GET /api/v1/customers/search?q=` con acentos, `"  a "` (< 2 tras `trim`), solo diacríticos o rol ajeno | Consulta válida (`>= 2` tras `trim`) devuelve `items` con `deliveryPoints` y `activeTodayOrders` en `APP_TIMEZONE`; solo diacríticos devuelve `[]` | `"  a "` -> `400 VALIDATION_ERROR`; rol ajeno -> `403 FORBIDDEN` |
| E01-REQ-03 | Chip previo y edición de nombre | Elegir `pin-chip` guardado (con y sin mover pin), usar `"Nuevo domicilio"`/`gmp-select`, o editar `customerName` manualmente | Pin se centra en coords del punto; arrastrar/clic en mapa conserva `deliveryPointId`; `Guardar` sigue bloqueado hasta `Validar pin`; `"Nuevo domicilio"`/`gmp-select` sueltan `deliveryPointId`; editar nombre limpia identidad y teléfono auto-rellenado | Sin `validationId` activo, guardado permanece deshabilitado |
| E01-REQ-04 | Reutilizar vs nuevo punto vs desajuste | `POST /orders` con `deliveryPointId` propio, sin `deliveryPointId` (`customerId` válido o inexistente), o `deliveryPointId` ajeno/sin `customerId` | Con ID propio bloquea `FOR UPDATE`, actualiza `delivery_points` y deja intacto pedido previo; sin ID con cliente válido inserta nuevo `delivery_points` | `deliveryPointId` ajeno o sin `customerId` -> `422 DELIVERY_POINT_CUSTOMER_MISMATCH`; `customerId` inexistente -> `422 VALIDATION_ERROR` |
| E01-REQ-08, E01-REQ-09 | Entrega conjunta válida hoy | Cliente con pedido activo hoy en `APP_TIMEZONE` (incluyendo cruce nocturno `20:00 MX` = día siguiente UTC) y mismo `deliveryPointId` | UI muestra `alert-banner-warn` con selector de pedido elegible; `POST /orders` bloquea `FOR UPDATE` y comparte `joint_delivery_group_id` en ambos pedidos | Mantiene agrupación sin duplicar fila |
| E01-REQ-10 | Entrega conjunta inválida | `jointDeliveryWithOrderId` con otro `deliveryPointId`, sin `deliveryPointId`, otro cliente o estado `cancelado`/`cancelacion_solicitada`/ayer | Backend rechaza vínculo en transacción; UI deshabilita vinculación y muestra aclaración al cambiar domicilio | `422 JOINT_DELIVERY_DIFFERENT_POINT` o `422 JOINT_DELIVERY_INELIGIBLE` |

</frozen-after-approval>

## Code Map

- `packages/core/src/errors.ts` (L7-26) -- agregar `JOINT_DELIVERY_DIFFERENT_POINT` y `JOINT_DELIVERY_INELIGIBLE` a `ERROR_CODES` (reusar `DELIVERY_POINT_CUSTOMER_MISMATCH` existente).
- `packages/core/src/schemas.ts` (L273-366) -- agregar `CustomerSearchQuerySchema`, `DeliveryPointSchema`, `ActiveTodayOrderSchema`, `CustomerSearchItemSchema`, `CustomerSearchResponseSchema` y campos opcionales `customerId`, `deliveryPointId`, `jointDeliveryWithOrderId` en `CreateOrderRequestSchema`; reusar `normalizeCustomerName`.
- `infra/migrations/202612080001..0003_*.sql` -- solo lectura (ya proveen `pg_trgm`, `customers_normalized_name_trgm_idx`, `delivery_points`, `orders.joint_delivery_group_id` y snapshots).
- `apps/api/src/commercial/orders-routes.ts` (L20-499) -- registrar `GET /api/v1/customers/search` (`roles: ['vendedor']`) y extender `POST /api/v1/orders` con resolución/actualización de cliente y punto y bloqueo `FOR UPDATE` para entrega conjunta en `options.appTimezone`.
- `apps/web/src/lib/api.ts` (L1-202) -- agregar `searchCustomers(q, limit?)`.
- `apps/web/src/pages/MostradorPage.tsx` (L101-950) -- agregar autocompletado `Cliente *`, chips `.pin-chip`, `alert-banner-warn` de entrega conjunta, limpieza de identidad al editar nombre y reset tras `201`.
- `packages/core/test/core.test.ts`, `apps/api/test/orders.test.ts`, `apps/api/test/api.integration.test.ts`, `apps/web/test/mostrador.test.tsx` -- ampliar pruebas de contratos, pool en memoria, PostgreSQL 18 real y UI.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/errors.ts`, `packages/core/src/schemas.ts` -- añadir códigos `JOINT_DELIVERY_*`, DTOs de `customers/search` y campos opcionales en `CreateOrderRequestSchema` -- alinea contrato compartido (`contract.yaml`).
- [x] `apps/api/src/commercial/orders-routes.ts` -- implementar `GET /api/v1/customers/search` (`pg_trgm` + `normalizeCustomerName`, escape `LIKE`, orden determinista y conversión `Number`/`toISOString` para Fastify Zod) y lógica transaccional en `POST /api/v1/orders` (existencia `customerId`, `FOR UPDATE` en `delivery_points` y pedido destino, actualización vs alta de punto, y `joint_delivery_group_id` con `uuidv7()`) -- cubre `E01-REQ-02`, `04`, `08`, `09`, `10`.
- [x] `apps/web/src/lib/api.ts`, `apps/web/src/pages/MostradorPage.tsx` -- implementar `searchCustomers`, dropdown de autocompletado con cancelación (`AbortController`/secuencia) sin ensuciar `formError`, `.saved-pins` / `.pin-chip`, botón `"Nuevo domicilio"`, preservación de `deliveryPointId` en `updatePin` vs limpieza en `gmp-select`, `alert-banner-warn` con selector de pedidos hoy y deshabilitación al cambiar punto -- cubre UX de `E01-REQ-02`, `03`, `08`, `09`, `10`.
- [x] `packages/core/test/core.test.ts`, `apps/api/test/orders.test.ts`, `apps/api/test/api.integration.test.ts`, `apps/web/test/mostrador.test.tsx` -- actualizar fake pool (`joint_delivery_group_id`) y mocks de búsqueda en S2, y cubrir toda la matriz I/O incluyendo cruce horario `APP_TIMEZONE` (`20:00 MX`), preservación de snapshots en `orders` tras mover pin previo y rechazos `422` en PostgreSQL 18 (al final del suite S2) -- verifica invariantes y regresiones.

**Acceptance Criteria:**
- E01-REQ-02: WHEN el vendedor escribe 2+ caracteres tras `trim` en `Cliente *`, la web shall consultar `GET /api/v1/customers/search` y al elegir un cliente shall cargar teléfono si está vacío, sus puntos guardados y pedidos activos de hoy.
- E01-REQ-03: WHEN el vendedor elige un `pin-chip` guardado, la web shall centrar el pin en esas coordenadas, rellenar `domicilio` y exigir pulsar `Validar pin` antes de habilitar `Guardar pedido`.
- E01-REQ-04: WHEN `POST /api/v1/orders` persiste un pedido con `deliveryPointId` propio, el backend shall actualizar `delivery_points` y mantener intactos todos los registros históricos de `orders`.

## Implementation Notes

- Implementados `JOINT_DELIVERY_DIFFERENT_POINT` / `JOINT_DELIVERY_INELIGIBLE` y DTOs `CustomerSearch*` en `packages/core`, `GET /api/v1/customers/search` (`pg_trgm` + `LIKE` escapado + orden determinista + corte en `APP_TIMEZONE`) y `POST /api/v1/orders` transaccional (`customerId`, `delivery_points FOR UPDATE` sin tocar snapshots históricos en `orders`, y `joint_delivery_group_id` con `uuidv7()` bajo `FOR UPDATE`) en `apps/api`, y autocompletado/chips/entrega conjunta en `/mostrador`.
- Verificación final: `pnpm -r typecheck`, `core` (`11/11`), `api` (`21/21` incluyendo integración contra `postgres:18-alpine`), `web` (`14/14` + build Vite) en verde.

## Plan Change Log

- **2026-12-08 (ajuste post-cierre E01, vía ligera):** (1) El campo `Referencias` pasa a input de una línea; (2) al seleccionar una sugerencia en `PlaceAutocompleteElement` (`gmp-select`), el mapa coloca el pin, acerca zoom (`16`) y sobrescribe siempre `Domicilio de entrega` con `formattedAddress` (cuando viene informado) para acelerar la captura, manteniendo intacto `Domicilio de entrega` al afinar después el pin en el mapa (`updatePin`). Actualizados `AD-19` en `arch-epic-pedido-con-pin-verificado.md` y `E01-UJ-1` en `EXPERIENCE.md`.

## Review Triage Log

### Pass 1 (`quick`) — counts: 0 high, 0 medium, 0 low, 0 false, 0 maybe-false

- Sin hallazgos en la inspección contra `story-autocompletado-historial-de-pines-y-entrega-conjunta.md`, `contract.yaml`, `DESIGN.md`, `EXPERIENCE.md` y `AGENTS.md`.

## Design Notes

- **Búsqueda `pg_trgm` con 2 caracteres y sanitización:** Como `%` por defecto exige similitud `>= 0.3`, la consulta combinará `normalized_name LIKE '%' || $like || '%' ESCAPE '\' OR normalized_name % $norm` escapando `\`, `%` y `_` en `$like` y cortocircuitando a `[]` si `normalizeCustomerName(q)` queda vacío (ej. solo diacríticos). Los puntos se ordenarán por `last_verified_at DESC, updated_at DESC` y los pedidos activos de hoy por `created_at DESC`, convirtiendo `NUMERIC` a `Number` y fechas a `.toISOString()`.
- **Orden transaccional en `POST /api/v1/orders`:** Dentro de `withTransaction`, tras bloquear `osrm_validations`: (1) validar existencia de `customerId` si se envía (`422` si no existe, evitando error `23503` FK); (2) si viene `deliveryPointId`, exigir `customerId` y bloquear `delivery_points WHERE id = $1 FOR UPDATE` validando pertenencia (`422 DELIVERY_POINT_CUSTOMER_MISMATCH`) antes de actualizarlo; (3) si viene `jointDeliveryWithOrderId`, bloquear pedido destino `FOR UPDATE`, verificar existencia/cliente/hoy/estado `capturado|asignado` (`422 JOINT_DELIVERY_INELIGIBLE`) y coincidencia exacta de `deliveryPointId` (`422 JOINT_DELIVERY_DIFFERENT_POINT`), ejecutando `UPDATE ... SET joint_delivery_group_id = uuidv7()` solo si era `NULL`.
- **Corte de día operativo en PostgreSQL:** Las consultas de "hoy" en `customers/search` y `POST /orders` evalúan `(created_at AT TIME ZONE $tz)::date = (now() AT TIME ZONE $tz)::date` usando `options.appTimezone` (`America/Mexico_City`).
- **Máquina de estados en `/mostrador`:** Mover/clicar el pin (`updatePin`) mantiene `deliveryPointId` (para reajustar un punto guardado sin perder su ID), mientras `"Nuevo domicilio"`, `"Es otro domicilio"` y `PlaceAutocompleteElement` (`gmp-select`) sueltan `deliveryPointId` y `jointDeliveryWithOrderId`. El autocompletado usa `AbortController` + secuencia sin dispararse al elegir sugerencia ni escribir en `formError`, rastrea si `contactPhone` fue auto-rellenado para limpiarlo al editar el nombre manualmente, y deshabilita `"Vincular entrega conjunta"` si `deliveryPointId` no coincide con el pedido seleccionado.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: 0 errores TypeScript en `core`, `api`, `web`.
- `pnpm --filter @geokontrol/core test` -- expected: todos los tests de esquemas/normalización S2+S3 en verde.
- `pnpm --filter @geokontrol/api test` -- expected: suite unitaria (`orders.test.ts` + pool fake actualizado) e integración contra `postgres:18-alpine` (`api.integration.test.ts`) en verde.
- `pnpm --filter @geokontrol/web test && pnpm --filter @geokontrol/web build` -- expected: tests de `/mostrador` (S2+S3) y build Vite limpios.
