---
title: 'Corrección de captura y cancelación en mostrador o solicitada'
type: feature
ticket: '4'
created: '2026-12-08'
status: built
baseline_revision: '399d13cf66dd8c322e9a28a69ac1e3a788ea63c8'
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

**Traces:** E01-REQ-11, E01-REQ-12, E01-REQ-13, E01-REQ-14, E01-REQ-15, INV-12, INV-15

**Problem:** `/mostrador` aún solo permite capturar pedidos sin consultar los pedidos del día, corregir errores en pedidos `capturado` con ubicación congelada, cancelar pedidos o publicar avisos al tablero (`order_board_notices`) para supervisión.

**Approach:** Crear la migración `order_board_notices`, añadir contratos/errores en `packages/core`, exponer `GET /api/v1/orders`, `GET /api/v1/orders/:id`, `PATCH /api/v1/orders/:id`, `POST /api/v1/orders/:id/cancel`, `POST /api/v1/orders/:id/request-cancellation` y `GET /api/v1/board-notices` en `apps/api`, e integrar la pestaña `Pedidos del día` (tabla, filtros, `detail-drawer`, modal único de cancelación y pin congelado en mapa) en `/mostrador`.

## Boundaries & Constraints

**Always:** `INV-12` (domicilio, coordenadas, `deliveryPointId` y primer ETA permanecen inmutables tras guardar); `INV-15` (sin columna `empresa_id`); `SELECT ... FOR UPDATE` en `PATCH`, `/cancel` y `/request-cancellation`; rechazar llaves prohibidas de ubicación con `400 LOCATION_FIELDS_IMMUTABLE` antes de Zod strip; rechazar `PATCH {}` vacío con `400 EMPTY_PATCH_PAYLOAD` sin auditoría; editar `customerName` modifica únicamente `orders.customer_name_snapshot` sin alterar `customers`; cancelar en `capturado` limpia `joint_delivery_group_id`; consultar `APP_TIMEZONE` (`America/Mexico_City`) para corte de fecha operativa por defecto.

**Never:** Implementar `POST /api/v1/board-notices/:id/ack`, transición `cancelacion_solicitada -> cancelado` o vistas de tablero de `E02` (reservados para `epic-agrupacion-y-asignacion`); permitir mutaciones (`PATCH`/cancelaciones) a roles distintos de `vendedor` ni lectura de `board-notices` al `vendedor` (`403 FORBIDDEN`); reabrir validación OSRM o alterar `delivery_points` desde edición; usar ORM.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|---|
| E01-REQ-11 | Listado, detalle, PATCH válido, `{}` y roles | `GET /orders?date=` (`APP_TIMEZONE`), `PATCH` de los 7 campos (`deliveryReferencesText` incluido) en `capturado`, `PATCH {}` y acceso `supervisor`/`dueno`/`administrador` | `GET /orders` filtra por `created_at` local con `counts.total` sin `limit`/`cursor` (`vendedor`/`supervisor`/`dueno` OK; `administrador` `403`); `PATCH` preserva campos omitidos, valida `probableDeliveryDate` si cambia, actualiza solo `orders` + evento `edited` sin tocar `customers` | `PATCH {}` -> `400 EMPTY_PATCH_PAYLOAD` (0 auditoría); `PATCH` rol ajeno -> `403 FORBIDDEN` |
| E01-REQ-12 | Llaves de ubicación prohibidas en PATCH | `PATCH /orders/:id` con `addressText`, `lat`, `lng`, `deliveryAddressText`, `deliveryLat`, `deliveryLng` o `deliveryPointId` | Rechazado antes del parser Zod sin descartar llaves en silencio; domicilio y pin congelados en `detail-drawer` | `400 LOCATION_FIELDS_IMMUTABLE` |
| E01-REQ-13 | Bloqueo en asignado y estados cerrados | `PATCH /orders/:id` y vista `detail-drawer` en `asignado` (fixture SQL), `cancelacion_solicitada` o `cancelado` | `PATCH` rechazado en backend; `detail-drawer` en solo lectura (`"Asignado a reparto · Solo lectura"` en `asignado`; solicitud habilitada solo en `asignado`) | `409 ORDER_NOT_EDITABLE_IN_STATUS`; inexistente -> `404 ORDER_NOT_FOUND` |
| E01-REQ-14 | Cancelación directa en `capturado` vs otros estados | `POST /orders/:id/cancel` con `reason?` en `capturado` (con `joint_delivery_group_id`) vs `asignado` vs `cancelado`/`cancelacion_solicitada` | En `capturado` pasa a `cancelado`, limpia `joint_delivery_group_id`, guarda `cancelled_by`/`cancelled_at`, evento `direct_cancelled` y aviso `info` en `order_board_notices` | `asignado` -> `409 ORDER_ALREADY_ASSIGNED`; cerrado/solicitado -> `409 ORDER_NOT_CANCELLABLE_IN_STATUS` |
| E01-REQ-15 | Solicitud en `asignado` y lectura de tablero | `POST /orders/:id/request-cancellation` en `asignado` vs otro estado; `GET /board-notices` por `supervisor`/`dueno` vs `vendedor` | En `asignado` pasa a `cancelacion_solicitada` (`cancelled_*` nulos), evento `cancellation_requested` y aviso `pending` visible en `GET /board-notices` | Estado != `asignado` -> `409 ORDER_NOT_ASSIGNED_FOR_REQUEST`; `vendedor` en `board-notices` -> `403 FORBIDDEN` |

</frozen-after-approval>

## Code Map

- `infra/migrations/202612080005_order_board_notices.sql` -- nueva migración reversible `dbmate` para `order_board_notices` (`INV-15`, índice parcial `pending`).
- `packages/core/src/errors.ts` (L7-28) -- agregar los 7 códigos de error (`ORDER_NOT_FOUND`, `EMPTY_PATCH_PAYLOAD`, `LOCATION_FIELDS_IMMUTABLE`, `ORDER_NOT_EDITABLE_IN_STATUS`, `ORDER_ALREADY_ASSIGNED`, `ORDER_NOT_CANCELLABLE_IN_STATUS`, `ORDER_NOT_ASSIGNED_FOR_REQUEST`).
- `packages/core/src/schemas.ts` (L185-412) -- exportar enums de eventos/avisos, `OrderIdParamsSchema`, `OrderSummarySchema`, `OrderAuditEventSchema`, `ListOrdersQuery/Response`, `GetOrderDetailResponse`, `PatchOrderRequest/Response` (7 campos con `deliveryReferencesText`), `CancelOrderRequest/Response` y `BoardNotice*` (`contract.yaml`).
- `apps/api/src/commercial/orders-routes.ts` -- añadir `GET /api/v1/orders`, `GET /api/v1/orders/:id`, `PATCH /api/v1/orders/:id` (con hook `preValidation` para ubicación), `POST /api/v1/orders/:id/cancel` y `POST /api/v1/orders/:id/request-cancellation`.
- `apps/api/src/notices/board-notices-routes.ts`, `apps/api/src/app.ts` -- nuevo plugin `GET /api/v1/board-notices` (`supervisor`, `dueno`) con paginación por cursor y filtros; registrar en `buildApp`.
- `apps/web/src/lib/api.ts`, `apps/web/src/pages/MostradorPage.tsx` -- métodos `listOrders`, `getOrderDetail`, `patchOrder`, `cancelOrder`, `requestOrderCancellation`; pestañas fijas `Capturar pedido | Pedidos del día` (con conteo), buscador/filtro, tabla teclado-navegable, `detail-drawer` editable/bloqueado, modal único de confirmación y pin congelado en mapa.
- `apps/api/test/infra.test.ts`, `apps/api/test/orders.test.ts`, `apps/api/test/api.integration.test.ts`, `packages/core/test/core.test.ts`, `apps/web/test/mostrador.test.tsx` -- pruebas de migraciones, contratos, transacciones/concurrencia PostgreSQL 18 (`asignado` fixture SQL) y UI `/mostrador`.

## Tasks & Acceptance

**Execution:**
- [x] `infra/migrations/202612080005_order_board_notices.sql` -- crear tabla `order_board_notices` (`created_at DEFAULT now()`, cero `empresa_id` ni en comentarios) con índices `(status, created_at DESC) WHERE status = 'pending'`, `(created_at DESC, id DESC)` y `(order_id)`, reversible (`DROP TABLE IF EXISTS`) -- habilita persistencia desacoplada (`AD-16`).
- [x] `packages/core/src/errors.ts`, `packages/core/src/schemas.ts` -- añadir los 7 códigos S4, `patchNullableTrimmed(max)` (preserva `undefined` sin convertir a `null`), `CancelOrderRequestSchema` (`.optional().default({ reason: null })`), `since` ISO estricto y todos los DTOs de listado, detalle, edición, cancelación y `board-notices` -- alinea contrato API/web (`contract.yaml`).
- [x] `apps/api/src/commercial/orders-routes.ts`, `apps/api/src/notices/board-notices-routes.ts`, `apps/api/src/app.ts` -- implementar los 6 endpoints con paginación por cursor `(created_at, id)` tolerante a cursor inexistente, `counts.total` independiente de paginación, `::text`/`::int` explícitos, `preValidation` con guardia de objeto plano antes de `Object.hasOwn`, `EMPTY_PATCH_PAYLOAD` en handler, `FOR UPDATE`, auditoría y emisión en `order_board_notices` -- cubre `E01-REQ-11`..`15`.
- [x] `apps/web/src/lib/api.ts`, `apps/web/src/pages/MostradorPage.tsx` -- implementar `listOrders`/`getOrderDetail`/`patchOrder`/`cancelOrder`/`requestOrderCancellation` (serializando siempre JSON), pestañas `Capturar pedido | Pedidos del día` en `<aside>` (`lg:min-h-0 lg:overflow-hidden`) conservando `lg:h-[100dvh]`, filtros de los 4 estados, distinción lista vacía hoy vs búsqueda sin resultados, `detail-drawer` (409 refresca vista, autor actual o ID corto), modal único (`Escape`/backdrop/`✕`) y mapa en solo lectura en pestaña `Pedidos del día` sin perder pin de captura -- cubre UX de `E01-REQ-11`..`15`.
- [x] `packages/core/test/core.test.ts`, `apps/api/test/infra.test.ts`, `apps/api/test/orders.test.ts`, `apps/api/test/api.integration.test.ts`, `apps/web/test/mostrador.test.tsx` -- actualizar listas de migraciones (`0005`) y `verifyMigrationsApplied`, verificar `patchNullableTrimmed`, body omitido en cancelaciones, `counts.total`, fixture SQL `asignado` en PostgreSQL 18 y flujos/teclado en `/mostrador`.

**Acceptance Criteria:**
- E01-REQ-11: WHEN el vendedor abre `Pedidos del día`, la web shall mostrar los pedidos creados hoy en `APP_TIMEZONE`, permitir filtrar por texto/estado y guardar ediciones válidas en `capturado` reflejando `order_audit_events`.
- E01-REQ-12, E01-REQ-13: WHEN el vendedor inspecciona un pedido guardado en `detail-drawer`, domicilio y coordenadas shall permanecer en solo lectura; IF su estado es `asignado` o posterior, THEN todo campo de edición shall estar bloqueado.
- E01-REQ-14, E01-REQ-15: WHEN el vendedor confirma en el modal cancelar un pedido `capturado` o solicitar cancelación en `asignado`, la web shall actualizar la fila/detalle y el backend shall publicar el aviso correspondiente en `order_board_notices`.

## Implementation Notes

- Implementación completada sobre `baseline_revision` `399d13cf66dd8c322e9a28a69ac1e3a788ea63c8` con migración `202612080005_order_board_notices.sql`, 6 endpoints REST (`GET /orders`, `GET /orders/:id`, `PATCH /orders/:id`, `POST /orders/:id/cancel`, `POST /orders/:id/request-cancellation`, `GET /board-notices`) y pestaña `Pedidos del día` + drawer/modal en `/mostrador`.
- Revisión `quick` (`Pass 1`) atendida al 100 % en `apps/web/src/pages/MostradorPage.tsx` (limpieza de detalle obsoleto/error al cambiar de fila, `AbortSignal` + guardia de secuencia en `handleLoadMoreOrders` y supresión de tabla vacía bajo `ordersError`).
- Verificación posterior a todos los parches: `pnpm -r typecheck` ok, `@geokontrol/core` (`15/15`), `@geokontrol/api` con PostgreSQL 18 (`25/25` en 5 archivos), `@geokontrol/web` (`21/21` en 2 archivos) y `@geokontrol/web build` ok.

## Plan Change Log

## Review Triage Log

### Pass 1 (`quick`) — counts: 1 high, 1 medium, 1 low, 0 false, 0 maybe-false

| Finding | Verdict | Route | Evidence |
|---|---|---|---|
| `MostradorPage.tsx` `selectedOrderDetail` obsoleto / `detailError` oculto al cambiar de fila | `high` | `patch` | `handleSelectOrderRow` no limpia `selectedOrderDetail`/`selectedOrderAudit` y el drawer no verifica `selectedOrderDetail.id === selectedOrderId`, mostrando datos del pedido anterior durante la carga o ante fallo (`detailError` omitido). |
| `MostradorPage.tsx` `handleLoadMoreOrders` sin `AbortSignal` ni guarda `ordersListSeqRef` | `medium` | `patch` | `handleLoadMoreOrders` no usa `ordersListAbortRef` ni valida `ordersListSeqRef.current`; si cambia búsqueda/filtro en vuelo, concatena filas viejas a `ordersList` y pisa `ordersNextCursor`. |
| `MostradorPage.tsx` renderiza tabla vacía debajo de `ordersError` si `ordersList.length === 0` | `low` | `patch` | Cuando `ordersError` está activo con 0 filas, `!ordersError && ordersList.length === 0` es falso y cae en `else`, dibujando `<table>` vacío sin filas. |

## Design Notes

- **PATCH seguro sin Zod strip ni borrado accidental:** `fastify-type-provider-zod` recorta llaves desconocidas y convierte Zod validation errors en `VALIDATION_ERROR`, mientras `nullableTrimmed` vuelve `null` los campos omitidos. Por ello: (1) `PatchOrderRequestSchema` usa `patchNullableTrimmed(500)` (`undefined` se conserva intacto; `""`/`null` pasan a `null`) sin `.refine()`; (2) `preValidation` valida que `body` sea objeto plano (`!== null && typeof body === 'object' && !Array.isArray(body)`) antes de `Object.hasOwn(body, k)` para lanzar `400 LOCATION_FIELDS_IMMUTABLE`; (3) el handler verifica si los 7 campos permitidos son `undefined` y lanza `400 EMPTY_PATCH_PAYLOAD` antes de abrir transacción; (4) `isPastDateInTimezone` solo se exige cuando `probableDeliveryDate` viene definido y difiere del valor actual en BD (`FOR UPDATE`), registrando en `order_audit_events` (`edited`) los cambios aplicados.
- **Cancelación opcional, cursor compuesto y tipos `pg`:** `CancelOrderRequestSchema` usa `.optional().default({ reason: null })` y el cliente web envía siempre JSON; `/request-cancellation` conserva `cancelled_by`/`cancelled_at` en `NULL` y mantiene `joint_delivery_group_id`. En `GET /orders` y `GET /board-notices`, el cursor `uuid` se resuelve primero (devolviendo `items: []` si no existe, sin `500`), filtrando `(created_at, id) < ($ts, $id)` `ORDER BY created_at DESC, id DESC`, con `counts.total` (`count(*)::int`) calculado sin `limit`/`cursor`, `probable_delivery_date::text`, `q` escapado en `ILIKE` y `order_audit_events` en `ORDER BY created_at ASC, id ASC`.
- **Conservación del layout fijo y aislamiento del mapa en `/mostrador`:** La columna izquierda `40%` se envuelve en `<aside className="flex min-w-0 flex-col border-b border-[var(--border)] bg-[var(--surface)] lg:min-h-0 lg:overflow-hidden lg:border-b-0 lg:border-r">` con barra de pestañas fija y `<section>` scrollable con `gk-scrollbar-hidden lg:min-h-0 lg:overflow-y-auto`, conservando `lg:h-[100dvh]` y los tests de layout. Al abrir `Pedidos del día`, el mapa muestra el pin/ETA congelado del pedido seleccionado en modo solo lectura (sin `PlacesSearchControl` ni arrastre) y al volver a `Capturar pedido` conserva intacto el estado en curso; el conteo inicial ignora errores silenciosamente, distingue `0 pedidos hoy` vs búsqueda sin coincidencias, muestra autor actual (`user.username` si coincide con `createdBy`/`authorId`, o etiqueta con ID corto sin alterar `contract.yaml`), y refresca fila/detalle tras `200` o `409`.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: 0 errores TypeScript en todo el monorepo.
- `pnpm --filter @geokontrol/core test` -- expected: esquemas y códigos S2+S3+S4 en verde.
- `TEST_DATABASE_URL=... pnpm --filter @geokontrol/api test` -- expected: `infra.test.ts` (incluyendo `0005`), `orders.test.ts`, `routes.test.ts` y `api.integration.test.ts` (`down/up/down/up` + pruebas PG18 de `E01-S4`) en verde.
- `pnpm --filter @geokontrol/web test && pnpm --filter @geokontrol/web build` -- expected: tests de `/mostrador` (captura, autocompletado, `Pedidos del día`, modal y mapa congelado) y build Vite limpios.
