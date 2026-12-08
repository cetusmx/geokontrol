---
title: 'Captura de pedido con pin verificado y primer ETA'
type: feature
ticket: '2'
created: '2026-12-07'
status: built
baseline_revision: 'f932c79e5c18df31eb976c0bba7419ffb1b1b7b0'
route: full
route_source: auto
risk: high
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

**Traces:** E01-REQ-01, E01-REQ-05, E01-REQ-06, E01-REQ-07, E01-REQ-22, OKR-1, INV-11, INV-12, INV-13

**Problem:** Con sesión y centro de distribución ya creados en `1`, el vendedor aún no puede capturar pedidos con los 7 campos, validar el pin contra OSRM desde el backend ni congelar el primer ETA en `capturado`.

**Approach:** Crear las migraciones `dbmate` de clientes/puntos, validaciones/incidentes OSRM y pedidos/auditoría; agregar `POST /api/v1/orders/validate-pin` y `POST /api/v1/orders` en `apps/api`; y construir la vista `/mostrador` (`40% / 60%`) con mapa Google Maps / Places (`mx`, ±100 km) y fallback SVG.

## Boundaries & Constraints

**Always:** `INV-11` (solo `apps/api` consulta OSRM interno, jamás `apps/web`); `INV-12` (pin congelado una sola vez al guardar; mover el pin invalida `validationId`); `INV-13` (primer ETA calculado solo en backend); `INV-15` (sin columna `empresa_id`); parámetros OSRM `overview=false&alternatives=false&steps=false&radiuses=500;2000` y timeout `3 000 ms` sin reintento; `OKR-1 / KR-1.1` (persistir `initial_eta_seconds`, autor, hora UTC y bitácora `osrm_validations`); sin polilínea de ruta en el mapa de E01.

**Never:** Dibujar polilínea OSRM; exponer puerto de OSRM al navegador; crear incidente en `fuera_de_cobertura`; implementar autocompletado de clientes previos, chips de pines previos o entrega conjunta (`1.3`), ni pestaña `Pedidos del día`, edición o cancelaciones (`1.4`); usar ORM; mutar `validationId` vigente en UI cuando falle validación `400` de campos del formulario.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|---|
| E01-REQ-01 | Campos inválidos tras trim | Folio/cliente/domicilio/horario vacío, fecha pasada en `APP_TIMEZONE`, teléfono sin dígitos o coords fuera de rango | HTTP `400 VALIDATION_ERROR` con detalle en `fields`; UI conserva formulario y `validationId` vigente | Alerta con `fields` sin perder validación |
| E01-REQ-01 | Centro sin configurar | `company_settings.dist_center_*` nulo al abrir `/mostrador` y al llamar `POST /orders/validate-pin` | Mapa inicia en `VITE_DEFAULT_MAP_CENTER_*`; `validate-pin` da `409 DISTRIBUTION_CENTER_NOT_CONFIGURED` | Banner danger en `/mostrador`, botones deshabilitados |
| E01-REQ-05 | Validación OSRM y Places | `vendedor` elige Places (`mx`, ±100 km) o mueve pin y valida; o rol ajeno llama `validate-pin` | Solo `api` llama a OSRM (`overview=false`); Places solo centra pin sin habilitar guardar; fallback SVG; rol ajeno `403` | `403 FORBIDDEN`; mover pin limpia `validationId` |
| E01-REQ-06 | Cobertura vs caída OSRM | `NoRoute`/`NoSegment` vs OSRM caído, timeout > `3000 ms`, `4xx` inesperado o `200` sin rutas | `NoRoute` devuelve `200 fuera_de_cobertura` con `0` incidentes; falla devuelve `200 ruteo_no_disponible` e inserta `1` fila `operational_incidents` | Nunca `500`; `Guardar` permanece bloqueado |
| E01-REQ-07, E01-REQ-22, OKR-1 | Guardado y carrera `validationId` | `POST /orders` válido, `validationId` inexistente/ajeno/no enrutable, centro cambiado, coords > `1e-6`, o 2 `POST` concurrentes | Válido crea `customers`+`delivery_points`+`orders` (`capturado`, `initial_eta_seconds`) + `order_audit_events`; concurrente da `409 VALIDATION_ALREADY_USED` | `422 VALIDATION_NOT_FOUND` / `VALIDATION_NOT_ROUTABLE` / `VALIDATION_COORDS_MISMATCH` |

</frozen-after-approval>

## Code Map

- `packages/core/src/errors.ts`, `schemas.ts` -- extender `ERROR_CODES` y exportar DTOs/esquemas Zod para `validate-pin` y `POST /api/v1/orders`.
- `infra/migrations/202612080001_customers_delivery_points.sql`, `202612080002_osrm_validations_incidents.sql`, `202612080003_orders_and_audit.sql` -- migraciones `dbmate` reversibles (`up`/`down`) sin `empresa_id`.
- `apps/api/src/config.ts`, `app.ts` -- cargar `OSRM_BASE_URL`, `OSRM_ORIGIN_SNAP_RADIUS_M`, `OSRM_DEST_SNAP_RADIUS_M`, `OSRM_TIMEOUT_MS` y registrar rutas de órdenes/ruteo.
- `apps/api/src/routing/osrm-client.ts` -- cliente HTTP OSRM con timeout `3 000 ms`, `radiuses=500;2000` y clasificación excluyente (`ruta_disponible` / `fuera_de_cobertura` / `ruteo_no_disponible`).
- `apps/api/src/commercial/orders-routes.ts` -- `POST /api/v1/orders/validate-pin` y `POST /api/v1/orders` transaccional (`FOR UPDATE` sobre `osrm_validations`, validación de dueño, origen, destino `<= 1e-6` y auditoría).
- `apps/web/src/lib/api.ts`, `App.tsx`, `pages/MostradorPage.tsx` -- métodos `validatePin`/`createOrder`, ruta `/mostrador` (`vendedor`) con split `40% / 60%`, 7 campos, `pin-result-card` de 4 estados, `PlaceAutocompleteElement` (`mx`, ±100 km) y fallback SVG.

## Tasks & Acceptance

**Execution:**
- [x] `infra/migrations/202612080001..0003_*.sql` -- crear migraciones `dbmate` reversibles para `customers` (con `pg_trgm`), `delivery_points`, `osrm_validations`, `operational_incidents`, `orders` y `order_audit_events` -- persiste validaciones, incidentes, primer ETA y auditoría (`E01-REQ-07`, `E01-REQ-22`).
- [x] `packages/core/src/` -- agregar códigos de error de ruteo/validación y esquemas Zod (`ValidatePinRequest/Response`, `CreateOrderRequest/Response`, validación de teléfono con dígitos y `trim`) -- contrato compartido API/web (`contract.yaml`).
- [x] `apps/api/src/config.ts`, `apps/api/src/routing/osrm-client.ts`, `apps/api/src/commercial/orders-routes.ts`, `apps/api/src/app.ts` -- implementar cliente OSRM interno (`3 000 ms`, `500;2000`), `POST /api/v1/orders/validate-pin` y `POST /api/v1/orders` con validación de fecha en `APP_TIMEZONE` y transacción `FOR UPDATE` -- cubre `E01-REQ-01`, `05`, `06`, `07`, `22`.
- [x] `apps/web/src/lib/api.ts`, `apps/web/src/pages/MostradorPage.tsx`, `apps/web/src/App.tsx` -- implementar `/mostrador` (`40% / 60%`, banner sin centro, 7 campos, `pin-result-card`, `PlaceAutocompleteElement` con fallback, preservación de `validationId` en `400`, bloqueo de doble envío) -- cubre UI S2.
- [x] `packages/core/test/`, `apps/api/test/`, `apps/web/test/` -- cubrir política de campos/teléfono/fecha, mock HTTP OSRM (`Ok`, `NoRoute`, `NoSegment`, timeout, `5xx`, `4xx`, `200` sin rutas), concurrencia `POST /orders` sobre mismo `validationId` en Postgres 18, `dbmate` up/down y flujos UI `/mostrador` -- verifica toda la matriz I/O.

**Acceptance Criteria:**
- E01-REQ-01: WHEN `POST /api/v1/orders` recibe campos vacíos tras `trim`, fecha pasada en `APP_TIMEZONE`, teléfono sin dígitos o coords fuera de rango, el backend shall responder `400` con `fields` y la UI shall conservar el formulario y el `validationId` vigente.
- E01-REQ-05: WHEN el vendedor pulsa `Validar pin`, solo `apps/api` shall consultar `{OSRM_BASE_URL}/route/v1/driving/...` (`overview=false`, `radiuses=500;2000`), y WHEN mueva el pin o elija sugerencia de Places, la web shall invalidar el `validationId` previo.
- E01-REQ-06: IF OSRM responde `NoRoute`/`NoSegment`, THEN el backend shall guardar `osrm_validations` (`fuera_de_cobertura`) sin incidente; IF OSRM agota `3 000 ms`, falla o responde formato inválido, THEN shall guardar `ruteo_no_disponible` y `1` fila en `operational_incidents`.
- E01-REQ-07, E01-REQ-22, OKR-1: WHEN `POST /api/v1/orders` recibe `validationId` propio en `ruta_disponible` sin uso previo, sin cambio de centro y con coordenadas dentro de `1e-6`, el backend shall crear `customers`, `delivery_points`, `orders` (`capturado`, `initial_eta_seconds`) y `order_audit_events` (`created`).

## Implementation Notes

- Implementadas migraciones `202612080001..0003` (`customers` con `pg_trgm`, `delivery_points`, `osrm_validations`, `operational_incidents`, `orders`, `order_audit_events`), contratos `packages/core`, cliente OSRM + endpoints `POST /api/v1/orders/validate-pin` y `POST /api/v1/orders`, y vista `/mostrador` (`40% / 60%`) con Google Maps/Places y fallback SVG.
- Aplicados los 7 parches de revisión rápida (`quick`): bloqueo de interacción del mapa/pin en vuelo + guarda de secuencia en `handleValidatePin`, `onError` en `<APIProvider>`, timeout `3 000 ms` cubriendo `response.json()` en `osrm-client.ts`, limpieza de `validation` al fallar revalidación, error inline de `notes` + ubicación de alerta debajo del formulario, reutilización de `parsePositiveInt` en `buildApp` y aislamiento del test S2.
- Verificación final tras parches: `pnpm -r typecheck`, `core` (8/8), `api` contra `postgres:18-alpine` tras `dbmate up` `0001..0003` (18/18), `web` (11/11 + build Vite) y `docker compose config --quiet` en verde.

## Plan Change Log

- **2026-12-08 (ajuste post-cierre E01, vía ligera):** `osrm-client.ts` consulta OSRM con `overview=full&geometries=geojson` y `POST /api/v1/orders/validate-pin` devuelve `routeGeometry` efímera (sin persistir en BD ni alterar `INV-10` de `E02`). `/mostrador` traza la polilínea de referencia con fidelidad de calles tras `Validar pin`, ejecuta `fitBounds` automático (origen, trayecto y destino) para verificar localidades/calles homónimas frente al cliente y limpia el trazo al mover el pin. Actualizados `contract.yaml`, `arch-epic-pedido-con-pin-verificado.md`, `EXPERIENCE.md`, `story-captura-de-pedido-con-pin-verificado-y-primer-eta.md` y `epic-pedido-con-pin-verificado.md`.

## Review Triage Log

### Pass 1 (`quick`) — counts: 1 high, 3 medium, 3 low, 0 false, 0 maybe-false

| Finding | Verdict | Route | Evidence |
|---|---|---|---|
| `MostradorPage.tsx` carrera al mover pin durante `validating`/`submitting` | `high` | `patch` | `updatePin`/`handleSelectPlace` y mapa/marcador quedan activos en vuelo y `handleValidatePin` aplica `setValidation(result)` sin verificar si `pin` cambió (`INV-12`, `E01-REQ-05`). |
| `MostradorPage.tsx` `<APIProvider>` sin `onError` para fallback SVG | `medium` | `patch` | ErrorBoundary solo captura errores síncronos de render; `<APIProvider>` no pasa `onError={() => setMapsFailed(true)}`, dejando mapa en blanco ante fallo asíncrono de red/script. |
| `osrm-client.ts` `clearTimeout(timer)` antes de `response.json()` | `medium` | `patch` | El `finally` limpia el temporizador al recibir cabeceras HTTP antes de leer el cuerpo JSON, dejando sin timeout `3 000 ms` la lectura del body (`E01-REQ-06`). |
| `MostradorPage.tsx` re-validación fallida conserva `validation` previo | `medium` | `patch` | `handleValidatePin` no limpia `validation` antes/al fallar, manteniendo la tarjeta `ruta_disponible` y `Guardar pedido` habilitado tras un error de red o `409` (`E01-REQ-05`, `E01-REQ-06`). |
| `MostradorPage.tsx` ubicación de alerta `formError` y error de `notes` | `low` | `patch` | `EXPERIENCE.md` ubica la alerta de error debajo del formulario y `#order-notes` omite mostrar `{fieldErrors.notes}` en línea (`E01-REQ-01`). |
| `apps/api/src/app.ts` fallback de env OSRM diverge de `config.ts` | `low` | `patch` | `buildApp` usa `??` y `Number(...)` sin `parsePositiveInt`, convirtiendo env vars vacías `""` en `timeoutMs = 0` y `radiuses=0;0`. |
| `apps/api/test/api.integration.test.ts` test S2 depende de estado previo | `low` | `patch` | El caso S2 asume que el test anterior configuró `company_settings`, fallando con `409` si se ejecuta aislado. |

## Design Notes

- **Cliente OSRM (`apps/api/src/routing/osrm-client.ts`):** Inyectar `fetch` opcional en `buildApp` (default `globalThis.fetch`) para probar timeouts `AbortError`, `NoRoute`, `4xx` y `200` malformado sin acoplar red real en tests, y permitir probar contra contenedor OSRM real cuando haya extracto.
- **Guardado sin duplicar validaciones en `400`:** La UI limpia `validation` únicamente al cambiar coordenadas (`lat`/`lng`) o elegir sugerencia de Places; errores `400` al enviar `POST /orders` mantienen `validation` válido para corregir campos y reintentar.
- **Fallback Google Maps / Places:** Si `VITE_GOOGLE_MAPS_API_KEY` está vacío o la carga de Maps/Places falla, renderizar el mapa SVG interactivo (patrón de `AdminCompanyPage.tsx`) y permitir capturar `domicilio` + mover el pin manualmente sin romper `/mostrador`.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: 0 errores TS en todo el monorepo.
- `pnpm --filter @geokontrol/core test` -- expected: esquemas y validaciones S2 en verde.
- `pnpm --filter @geokontrol/api test` -- expected: tests unitarios OSRM + integración/concurrencia contra `postgres:18-alpine` (`dbmate up/down/up` con migraciones `0001..0003`) en verde.
- `pnpm --filter @geokontrol/web test && pnpm --filter @geokontrol/web build` -- expected: tests UI `/mostrador` y build Vite limpios.
- `docker compose -f infra/docker-compose.yml config --quiet` -- expected: salida 0 sin puertos expuestos en `osrm`.
