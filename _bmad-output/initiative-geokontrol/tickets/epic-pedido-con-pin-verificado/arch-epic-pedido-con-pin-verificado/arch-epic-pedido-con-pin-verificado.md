---
title: "E01: Pedido con pin verificado — Diseño Técnico de Épica"
template: arch-epic
label: "Epic Technical Design"
version: 1.1.0
category: delivery
status: final
created: "2026-12-07"
updated: "2026-12-07"
sources:
  - "_bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/epic-pedido-con-pin-verificado.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/prd-epic-pedido-con-pin-verificado/prd-epic-pedido-con-pin-verificado.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/architecture-geokontrol/decisiones-tecnicas.md"
---

# E01: Pedido con pin verificado — Diseño Técnico de Épica

## Table of Contents

- [Context and inherited spine](#context-and-inherited-spine) — Ticket, PRD, UX, OKR-1 y AD-1..AD-14 heredados
- [Codebase grounding](#codebase-grounding) — Estado greenfield y semilla inicial del monorepo
- [Story seam contracts](#story-seam-contracts) — Endpoints HTTP, DTOs, parámetros OSRM/Google Maps y `contract.yaml`
- [Data schema and migrations](#data-schema-and-migrations) — Modelo PostgreSQL 18, secuencia `dbmate` y diagrama ER
- [Component and state flows](#component-and-state-flows) — Flujos de validación OSRM, captura, entrega conjunta y cancelaciones
- [Invariants and decisions](#invariants-and-decisions) — Decisiones locales `AD-15` a `AD-19`
- [Stack](#stack) — Versiones fijadas para la semilla de E01
- [Spine impact and deferred](#spine-impact-and-deferred) — Registro en índice de contratos y diferidos a E02/build
- [Open questions](#open-questions) — Supuestos operativos acotados sin bloqueos

## Context and inherited spine

- **Documentos rectores:** [Ticket E01](../epic-pedido-con-pin-verificado.md) · [PRD de E01](../prd-epic-pedido-con-pin-verificado/prd-epic-pedido-con-pin-verificado.md) · [UX de E01](../ux-epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado.md) · [Contrato de experiencia](../ux-epic-pedido-con-pin-verificado/EXPERIENCE.md) · [Espina de arquitectura](../../../arch-spine-geokontrol/arch-spine-geokontrol.md).
- **Capacidad y resultado:** Cubre captura del pedido con punto verificado (`CAP-1`) y habilita el primer tiempo estimado para responder qué pasó en un viaje (`OKR-1 / KR-1.1`, banda `Passable` ≤ 10 min, `Good` ≤ 2 min, `Excellent` ≤ 30 s).
- **Requisitos que gobiernan el diseño:** `E01-REQ-01`..`22` distribuidos en las historias `E01-S1`..`E01-S4`.
- **Invariantes vinculantes:** Ruteo solo por el backend (`INV-11`), pin capturado una vez (`INV-12`), ETA y alertas en el backend (`INV-13`) y aislamiento por empresa (`INV-15`).
- **Decisiones heredadas de la espina (solo lectura):**
  - Una instalación por empresa (`AD-1`): sin `empresa_id` en tablas ni consultas; fila única de configuración empresarial.
  - Un solo motor de datos (`AD-3`): PostgreSQL 18.x como única base de negocio.
  - Un despliegue por compose, sin orquestador (`AD-7`): `docker-compose` v2 con migraciones versionadas y variables de entorno.
  - API e ingesta en procesos separados (`AD-11`): `api` y `worker` desde la misma imagen, estado de trabajos en base.
  - La captura del pin no admite excepciones de cobertura (`AD-12`): `ruta disponible`, `fuera de cobertura`, `ruteo no disponible` (solo el tercero registra incidente).
  - El extracto de OSRM se corta por instalación y se reconstruye por calendario (`AD-13`): 200 km alrededor del centro de distribución, script fuera de línea en `infra/`.
  - Sesión opaca en PostgreSQL y cuatro roles web separados (`AD-14`): cookie `HttpOnly` (`SameSite=Lax`, `Secure`), 12 h *sliding* / 7 días tope, roles `vendedor`, `supervisor`, `dueño`, `administrador`, primer admin por CLI en `infra/`.

## Codebase grounding

El repositorio se encuentra en estado *greenfield* (sin `package.json`, código fuente ni configuración de Compose o base de datos en la raíz). `E01` crea la semilla del monorepo con `pnpm` workspaces y TypeScript ESM sobre la estructura de la [Espina de arquitectura](../../../arch-spine-geokontrol/arch-spine-geokontrol.md#structural-seed-and-operations):

```text
package.json                scripts raíz (dev, build, typecheck, test, lint)
pnpm-workspace.yaml         apps/* y packages/*
apps/api                    Fastify v5 + pg + módulos auth, admin, commercial, routing, notices
apps/worker                 proceso separado reservado para E05 (esqueleto compartiendo imagen con api)
apps/web                    React 19 + Vite + Tailwind CSS + @vis.gl/react-google-maps
apps/mobile                 directorio reservado para E03 (sin paquetes hasta abrir E03)
packages/core               esquemas Zod, política de contraseña, tipos de dominio y sobre de errores
infra/
  docker-compose.yml        api, worker, postgres (18.x), osrm (v6.0.0 sin puerto público), proxy
  migrations/               archivos .sql puros numerados para dbmate
  scripts/
    seed-admin.ts           CLI para sembrar el primer administrador (E01-REQ-19)
    osrm-build-extract.sh   corte de 200 km y validación con ~20 rutas fijas (AD-13)
```

## Story seam contracts

El contrato legible por máquina con DTOs exactos, códigos de error y parámetros de paginación vive en [contract.yaml](contract.yaml). Todas las respuestas de error HTTP devuelven `{ code, message, fields? }` sin trazas internas.

### Autenticación, cuentas y empresa (`E01-S1`)

| Operación | Método y ruta | Acceso | Comportamiento clave |
|---|---|---|---|
| Login | `POST /api/v1/auth/login` | Público | Valida `username` (`lower(username)`) y hash `scrypt`; emite cookie `gk_session` (`E01-REQ-16`). |
| Sesión actual | `GET /api/v1/auth/me` | Permitido con clave temporal | Devuelve `AuthUser`, `companyConfigured` y `distributionCenter` (`{ lat, lng } \| null`) para centrar el mapa de `/mostrador` (`E01-REQ-16`, `E01-REQ-18`). |
| Cambio de clave | `POST /api/v1/auth/change-password` | Permitido con clave temporal | Valida política compartida en `packages/core`, actualiza hash, limpia `must_change_password` y revoca otras sesiones (`E01-REQ-21`). |
| Logout | `POST /api/v1/auth/logout` | Permitido con clave temporal | Marca `revoked_at` en la sesión actual y expira la cookie. |
| Puerta de sesión | Hook global en `apps/api` | Todas las demás rutas `auth: session` | Si `must_change_password=true`, rechaza cualquier `GET` o mutación fuera de `/auth/{me,change-password,logout}` con `403 PASSWORD_CHANGE_REQUIRED` (`E01-REQ-21`). |
| Gestión de cuentas | `GET/POST /api/v1/admin/users`, `PATCH .../users/:id`, `POST .../reset-password` | `administrador` | Valida política de contraseña (`400 PASSWORD_POLICY_VIOLATION`), revoca sesiones al desactivar/cambiar rol/resetear y bloquea con `SELECT ... FOR UPDATE` (`409 LAST_ACTIVE_ADMIN_PROTECTED`) si queda 0 `administrador` activo (`E01-REQ-17`, `E01-REQ-19`..`21`). |
| Empresa y centro | `GET/PUT /api/v1/admin/company` | `administrador` | Actualiza datos fiscales (`AD-1`) y fija `distCenterLat`/`distCenterLng` solo para cálculos futuros (`E01-REQ-18`). |

### Validación OSRM y parámetros de Google Maps (`E01-S2`, `E01-S3`)

- **Contrato `POST /api/v1/orders/validate-pin` (`vendedor`):**
  - El backend lee `dist_center_lat/lng` de `company_settings`; si falta, responde `409 DISTRIBUTION_CENTER_NOT_CONFIGURED`.
  - Consulta al contenedor interno `osrm` (`INV-11`, sin puerto público):
    `GET http://osrm:5000/route/v1/driving/{cdLng},{cdLat};{destLng},{destLat}?overview=full&geometries=geojson&alternatives=false&steps=false&radiuses={OSRM_ORIGIN_SNAP_RADIUS_M};{OSRM_DEST_SNAP_RADIUS_M}`
  - Parámetros operativos fijados: `OSRM_ORIGIN_SNAP_RADIUS_M=500`, `OSRM_DEST_SNAP_RADIUS_M=2000`, timeout `3 000 ms` sin reintento automático en captura.
  - Mapeo excluyente (`AD-12`, `E01-REQ-05`, `E01-REQ-06`, `E01-REQ-22`):
    - HTTP 200 y `code === "Ok"` con ruta válida: persiste `osrm_validations` (`outcome = 'ruta_disponible'`, `eta_seconds`, `distance_meters`, `snap_distance_meters = Math.round(waypoints[1].distance)`) sin almacenar geometría en PostgreSQL (`INV-10`), y devuelve `200` con `validationId` más `routeGeometry` efímera (`[{ lat, lng }]`) para trazo de referencia y `fitBounds` en `/mostrador`.
    - OSRM responde `NoRoute` o `NoSegment`: persiste `osrm_validations` (`outcome = 'fuera_de_cobertura'`), **no** inserta incidente operativo (`AD-12`) y devuelve `200` con `outcome = 'fuera_de_cobertura'`.
    - Timeout, error de red o HTTP 5xx: persiste `osrm_validations` (`outcome = 'ruteo_no_disponible'`) **e** inserta fila en `operational_incidents` (`incident_type = 'osrm_unavailable'`), devolviendo `200` con `outcome = 'ruteo_no_disponible'`.
- **Parámetros de Google Maps Platform (`apps/web`, Opción B aprobada):**
  - Componente `@vis.gl/react-google-maps` (`^1.10.0`) con `<APIProvider libraries={['places', 'marker']}>`, `<Map>` (controles `roadmap` y `hybrid` habilitados) y `<AdvancedMarker draggable>`.
  - El buscador de direcciones monta `PlaceAutocompleteElement` de Google mediante `useMapsLibrary('places')` y ref DOM en `apps/web`, configurado con `includedRegionCodes: ['mx']` y `locationBias` en `LatLngBounds` de ±100 km alrededor de `distributionCenter` (evitando el límite de 50 km del objeto círculo de Places API).
  - Al dispararse `gmp-select`, el listener llama `event.placePrediction.toPlace().fetchFields({ fields: ['location', 'formattedAddress'] })` (tier Essentials con *session token* automático; configurar cuota mensual máxima en Google Cloud Console como resguardo ante sesiones abandonadas).
  - **Regla `INV-12`:** Al elegir una sugerencia en Places (`gmp-select`), el sistema centra y acerca el mapa, coloca el pin inicial y rellena `Domicilio de entrega` (sobrescribiendo un valor previo para acelerar la captura); cualquier ajuste manual posterior sobre `Domicilio de entrega` o cualquier arrastre/clic de afinación en el mapa son independientes entre sí (mover el pin no altera el texto de `Domicilio de entrega`), invalidan el `validationId` previo y exigen nueva llamada a `POST /api/v1/orders/validate-pin`.

### Pedidos, entrega conjunta y avisos de tablero (`E01-S2`..`E01-S4`)

| Operación | Método y ruta | Rol | Comportamiento clave |
|---|---|---|---|
| Buscar clientes | `GET /api/v1/customers/search?q=` | `vendedor` | Devuelve clientes previos, `delivery_points` verificados y `activeTodayOrders` (`status IN ('capturado', 'asignado')` creados hoy en `APP_TIMEZONE='America/Mexico_City'`) (`E01-REQ-02`, `E01-REQ-08`). |
| Crear pedido | `POST /api/v1/orders` | `vendedor` | Bloquea en transacción `validationId` (`422 VALIDATION_NOT_FOUND`, `422 VALIDATION_NOT_ROUTABLE`, `409 VALIDATION_ALREADY_USED`, `422 VALIDATION_COORDS_MISMATCH`); copia `dist_center_lat/lng` desde `osrm_validations.origin_*`; valida propiedad de `deliveryPointId` (`422 DELIVERY_POINT_CUSTOMER_MISMATCH`), guarda/actualiza `references_text` y congela `delivery_references_snapshot` sin tocar históricos (`E01-REQ-04`). |
| Entrega conjunta | `jointDeliveryWithOrderId` en `POST /api/v1/orders` | `vendedor` | Bloquea el pedido destino con `SELECT ... FOR UPDATE`; verifica mismo `customer_id`, fecha hoy en `APP_TIMEZONE` y `status IN ('capturado', 'asignado')` (`422 JOINT_DELIVERY_INELIGIBLE`), más mismo `delivery_point_id` (`422 JOINT_DELIVERY_DIFFERENT_POINT`); reutiliza su `joint_delivery_group_id` o genera uno nuevo en ambos registros (`E01-REQ-09`, `E01-REQ-10`). Mover el pin sobre ese mismo `delivery_point_id` actualiza `delivery_points` para futuras ventas sin alterar históricos (`E01-REQ-04`). |
| Listar y ver detalle | `GET /api/v1/orders`, `GET /api/v1/orders/:id` | `vendedor`, `supervisor`, `dueno` | Filtra por fecha operativa (default hoy en `APP_TIMEZONE`), texto de folio/cliente o estado con paginación por cursor; devuelve historial de `order_audit_events` (`E01-REQ-22`). |
| Editar en `capturado` | `PATCH /api/v1/orders/:id` | `vendedor` | Rechaza explícitamente llaves prohibidas de ubicación antes de validar (`400 LOCATION_FIELDS_IMMUTABLE`); bloquea fila con `FOR UPDATE` y exige `status = 'capturado'` (`409 ORDER_NOT_EDITABLE_IN_STATUS`); guarda cambios de los 7 campos permitidos (incluyendo `deliveryReferencesText`) con `updated_by`, `updated_at` y registro en `order_audit_events` (`E01-REQ-11`..`13`). |
| Cancelar directo | `POST /api/v1/orders/:id/cancel` | `vendedor` | Bloquea fila con `FOR UPDATE`; exige `status = 'capturado'` (`409 ORDER_ALREADY_ASSIGNED` si pasó a `asignado`); cambia a `cancelado` y publica `direct_cancellation_notice` en `order_board_notices` (`E01-REQ-14`). |
| Solicitar cancelación | `POST /api/v1/orders/:id/request-cancellation` | `vendedor` | Bloquea fila con `FOR UPDATE`; exige `status = 'asignado'`; cambia a `cancelacion_solicitada` y publica `cancellation_requested` (`pending`) en `order_board_notices` (`E01-REQ-15`). |
| Consultar tablero | `GET /api/v1/board-notices` | `supervisor`, `dueno` | Expone avisos paginados por cursor; el acuse y cierre final (`cancelado`) quedan reservados para `E02` (`AD-16`). |

## Data schema and migrations

PostgreSQL 18.x usa `uuidv7()` nativo para llaves primarias y `TIMESTAMPTZ` en UTC (`AD-3`, convenciones de consistencia). Ninguna tabla lleva columna `empresa_id` (`AD-1`).

```mermaid
erDiagram
  USERS ||--o| COMPANY_SETTINGS : "updates"
  USERS ||--o{ SESSIONS : "abre"
  USERS ||--o{ ORDERS : "captura y edita"
  CUSTOMERS ||--o{ DELIVERY_POINTS : "tiene verificados"
  CUSTOMERS ||--o{ ORDERS : "compra"
  DELIVERY_POINTS ||--o{ ORDERS : "snapshot inicial"
  OSRM_VALIDATIONS ||--o| ORDERS : "respalda ETA"
  ORDERS ||--o{ ORDER_AUDIT_EVENTS : "registra cambios"
  ORDERS ||--o{ ORDER_BOARD_NOTICES : "publica avisos"
```

### Tablas de E01

| Tabla | Columnas clave y restricciones | Índices / Reglas |
|---|---|---|
| `company_settings` | `id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1)`, `legal_name`, `trade_name`, `rfc`, `phone`, `address_text`, `dist_center_lat NUMERIC(9,6)`, `dist_center_lng NUMERIC(9,6)`, `dist_center_updated_by UUID REFERENCES users(id)`, `dist_center_updated_at TIMESTAMPTZ`, `updated_by UUID REFERENCES users(id)`, `updated_at TIMESTAMPTZ` | Fila única (`AD-1`); `dist_center_*` nulo bloquea validación OSRM (`E01-REQ-18`). |
| `users` | `id UUID PRIMARY KEY DEFAULT uuidv7()`, `username TEXT NOT NULL`, `full_name TEXT NOT NULL`, `password_hash TEXT NOT NULL`, `role TEXT NOT NULL CHECK (role IN ('vendedor','supervisor','dueno','administrador'))`, `status TEXT NOT NULL CHECK (status IN ('active','inactive'))`, `must_change_password BOOLEAN NOT NULL DEFAULT true`, `created_by UUID REFERENCES users(id)`, `created_at TIMESTAMPTZ NOT NULL`, `updated_by UUID REFERENCES users(id)`, `updated_at TIMESTAMPTZ NOT NULL` | Índice único `UNIQUE (lower(username))`; `created_by`/`updated_by` nulos solo en siembra CLI inicial (`E01-REQ-19`..`21`). |
| `sessions` | `id UUID PRIMARY KEY DEFAULT uuidv7()`, `user_id UUID NOT NULL REFERENCES users(id)`, `token_hash BYTEA NOT NULL UNIQUE`, `created_at TIMESTAMPTZ NOT NULL`, `last_activity_at TIMESTAMPTZ NOT NULL`, `expires_at TIMESTAMPTZ NOT NULL`, `max_expires_at TIMESTAMPTZ NOT NULL`, `revoked_at TIMESTAMPTZ`, `revoke_reason TEXT` | Índice parcial `(user_id) WHERE revoked_at IS NULL` para revocación instantánea (`E01-REQ-16`, `E01-REQ-21`). |
| `customers` | `id UUID PRIMARY KEY DEFAULT uuidv7()`, `name TEXT NOT NULL`, `normalized_name TEXT NOT NULL`, `phone TEXT NOT NULL`, `created_by UUID NOT NULL REFERENCES users(id)`, `created_at TIMESTAMPTZ NOT NULL` | Índice B-tree `text_pattern_ops` (o trigrama `pg_trgm`) sobre `normalized_name` para autocompletado (`E01-REQ-02`). |
| `delivery_points` | `id UUID PRIMARY KEY DEFAULT uuidv7()`, `customer_id UUID NOT NULL REFERENCES customers(id)`, `address_text TEXT NOT NULL`, `references_text TEXT`, `lat NUMERIC(9,6) NOT NULL`, `lng NUMERIC(9,6) NOT NULL`, `last_verified_at TIMESTAMPTZ NOT NULL`, `created_by UUID NOT NULL REFERENCES users(id)`, `created_at TIMESTAMPTZ NOT NULL`, `updated_by UUID NOT NULL REFERENCES users(id)`, `updated_at TIMESTAMPTZ NOT NULL` | Se actualiza al mover o ajustar un pin previo sin tocar `orders` históricos (`E01-REQ-04`, `INV-12`). |
| `osrm_validations` | `id UUID PRIMARY KEY DEFAULT uuidv7()`, `requested_by UUID NOT NULL REFERENCES users(id)`, `origin_lat NUMERIC(9,6) NOT NULL`, `origin_lng NUMERIC(9,6) NOT NULL`, `dest_lat NUMERIC(9,6) NOT NULL`, `dest_lng NUMERIC(9,6) NOT NULL`, `outcome TEXT NOT NULL CHECK (outcome IN ('ruta_disponible','fuera_de_cobertura','ruteo_no_disponible'))`, `eta_seconds INTEGER`, `distance_meters INTEGER`, `snap_distance_meters INTEGER`, `http_status INTEGER`, `created_at TIMESTAMPTZ NOT NULL` | Bitácora inmutable de cada consulta vial (`E01-REQ-05`, `E01-REQ-22`). |
| `operational_incidents` | `id UUID PRIMARY KEY DEFAULT uuidv7()`, `incident_type TEXT NOT NULL`, `severity TEXT NOT NULL`, `osrm_validation_id UUID REFERENCES osrm_validations(id)`, `detail JSONB NOT NULL`, `resolved_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ NOT NULL` | Se inserta únicamente ante `ruteo_no_disponible` (`AD-12`, `E01-REQ-06`). |
| `orders` | `id UUID PRIMARY KEY DEFAULT uuidv7()`, `erp_folio TEXT NOT NULL`, `probable_delivery_date DATE NOT NULL`, `customer_id UUID NOT NULL REFERENCES customers(id)`, `customer_name_snapshot TEXT NOT NULL`, `delivery_point_id UUID NOT NULL REFERENCES delivery_points(id)`, `delivery_address_snapshot TEXT NOT NULL`, `delivery_references_snapshot TEXT`, `delivery_lat NUMERIC(9,6) NOT NULL`, `delivery_lng NUMERIC(9,6) NOT NULL`, `contact_phone TEXT NOT NULL`, `delivery_window_text TEXT NOT NULL`, `notes TEXT`, `dist_center_lat NUMERIC(9,6) NOT NULL`, `dist_center_lng NUMERIC(9,6) NOT NULL`, `initial_eta_seconds INTEGER NOT NULL`, `initial_distance_meters INTEGER NOT NULL`, `osrm_snap_distance_meters INTEGER NOT NULL`, `osrm_validation_id UUID NOT NULL UNIQUE REFERENCES osrm_validations(id)`, `joint_delivery_group_id UUID`, `status TEXT NOT NULL CHECK (status IN ('capturado','asignado','cancelacion_solicitada','cancelado'))`, `created_by UUID NOT NULL REFERENCES users(id)`, `created_at TIMESTAMPTZ NOT NULL`, `updated_by UUID REFERENCES users(id)`, `updated_at TIMESTAMPTZ NOT NULL`, `cancelled_by UUID REFERENCES users(id)`, `cancelled_at TIMESTAMPTZ` | `erp_folio` **no** es único (`OQ-3`). Índices en `(created_at DESC)`, `(customer_id, created_at DESC)` y `(joint_delivery_group_id) WHERE joint_delivery_group_id IS NOT NULL`. |
| `order_audit_events` | `id UUID PRIMARY KEY DEFAULT uuidv7()`, `order_id UUID NOT NULL REFERENCES orders(id)`, `event_type TEXT NOT NULL`, `payload JSONB NOT NULL`, `author_id UUID NOT NULL REFERENCES users(id)`, `created_at TIMESTAMPTZ NOT NULL` | Append-only; registra creación, edición, cancelación directa y solicitud (`E01-REQ-11`, `E01-REQ-22`). |
| `order_board_notices` | `id UUID PRIMARY KEY DEFAULT uuidv7()`, `order_id UUID NOT NULL REFERENCES orders(id)`, `notice_type TEXT NOT NULL CHECK (notice_type IN ('direct_cancellation_notice','cancellation_requested'))`, `status TEXT NOT NULL CHECK (status IN ('info','pending','resolved'))`, `erp_folio_snapshot TEXT NOT NULL`, `customer_name_snapshot TEXT NOT NULL`, `reason TEXT`, `created_by UUID NOT NULL REFERENCES users(id)`, `created_at TIMESTAMPTZ NOT NULL`, `resolved_by UUID REFERENCES users(id)`, `resolved_at TIMESTAMPTZ` | Índice parcial `(status, created_at DESC) WHERE status = 'pending'` para consola de E02 (`E01-REQ-14`, `E01-REQ-15`, `AD-16`). |

### Secuencia de migraciones `dbmate` (`infra/migrations/`)

1. `202612070001_auth_company_settings.sql`: crea `users`, `sessions`, `company_settings` y el índice `UNIQUE (lower(username))`.
2. `202612080001_customers_delivery_points.sql`: crea `customers` y `delivery_points` con índices `pg_trgm` de búsqueda por nombre.
3. `202612080002_osrm_validations_incidents.sql`: crea `osrm_validations` y `operational_incidents`.
4. `202612080003_orders_and_audit.sql`: crea `orders` y `order_audit_events`.
5. `202612080004_delivery_references.sql`: agrega `references_text TEXT` a `delivery_points` y `delivery_references_snapshot TEXT` a `orders`.
6. `202612080005_order_board_notices.sql`: crea `order_board_notices` con índice parcial para avisos pendientes.

Cada migración incluye `-- migrate:up` y `-- migrate:down` transaccional por defecto en `dbmate`. En producción, el script de despliegue ejecuta `dbmate up` antes de iniciar `api` y bloquea el arranque si quedan migraciones pendientes.

## Component and state flows

### Flujo de validación vial, reutilización de pin y entrega conjunta (`E01-S2`, `E01-S3`)

```mermaid
sequenceDiagram
  actor V as Vendedor (apps/web)
  participant GM as Google Maps + Places
  participant API as apps/api
  participant OSRM as OSRM (red interna)
  participant DB as PostgreSQL 18

  V->>API: GET /customers/search?q=nombre
  API->>DB: Consulta clientes, delivery_points y pedidos activos de hoy
  DB-->>V: Lista clientes, pines previos y alerta entrega conjunta si aplica
  V->>GM: Busca dirección (PlaceAutocompleteElement) o arrastra pin
  GM-->>V: Coordenadas (lat, lng) del pin
  V->>API: POST /orders/validate-pin { lat, lng }
  API->>DB: Lee dist_center de company_settings
  API->>OSRM: GET /route/v1/driving/cd;dest?radiuses=500;2000
  alt Ruta disponible
    OSRM-->>API: Ok + duration + distance + waypoint.distance
    API->>DB: Inserta osrm_validations (ruta_disponible)
    API-->>V: 200 ruta_disponible + etaSeconds + validationId
    V->>API: POST /orders { ..., validationId, jointDeliveryWithOrderId? }
    API->>DB: Bloquea validationId y pedido previo, actualiza punto y congela snapshot en orders
    API-->>V: 201 Pedido en capturado
  else Fuera de cobertura (NoRoute/NoSegment)
    OSRM-->>API: NoRoute / NoSegment
    API->>DB: Inserta osrm_validations (fuera_de_cobertura) sin incidente
    API-->>V: 200 fuera_de_cobertura (guardado bloqueado)
  else Ruteo no disponible (timeout/5xx)
    API->>DB: Inserta osrm_validations + operational_incidents
    API-->>V: 200 ruteo_no_disponible (incidente registrado, guardado bloqueado)
  end
```

### Ciclo de vida del pedido y eventos al tablero (`E01-S4`)

```mermaid
stateDiagram-v2
  [*] --> capturado : POST /orders con validationId ruta_disponible
  capturado --> capturado : PATCH /orders/:id (sin domicilio ni pin)
  capturado --> cancelado : POST /orders/:id/cancel -> aviso info en order_board_notices
  capturado --> asignado : Supervisor asigna en E02
  asignado --> cancelacion_solicitada : POST /orders/:id/request-cancellation -> pendiente en order_board_notices
  cancelacion_solicitada --> cancelado : Supervisor concluye en E02
```

- **Regla de concurrencia en `E01-S4`:** `PATCH /orders/:id`, `POST /orders/:id/cancel` y `POST /orders/:id/request-cancellation` ejecutan `SELECT status FROM orders WHERE id = $1 FOR UPDATE` para impedir carreras cuando `E02` asigna el pedido mientras el vendedor opera en el `detail-drawer`.

## Invariants and decisions

### AD-15 — Semilla TypeScript con Fastify, `pg` y migraciones SQL puras con `dbmate`

- **Binds:** E01-S1, E01-S2, E01-S3, E01-S4 (y herencia a E02–E08)
- **Prevents:** que cada módulo introduzca un ORM incompatible con el particionamiento nativo de PostgreSQL 18 (`AD-3`) o duplique validaciones entre web y API.
- **Rule:** El monorepo usa `pnpm` workspaces y TypeScript ESM en Node 26 LTS. `packages/core` centraliza los esquemas Zod y `apps/api` corre Fastify v5 + `pg` sobre migraciones SQL puras con `dbmate`.
- **Why:** Evita capas ORM sobre futuras tablas particionadas e inserciones masivas idempotentes (`D-5`) manteniendo contratos compartidos vía `fastify-type-provider-zod`.

### AD-16 — Tablero de avisos y solicitudes de cancelación desacoplado de la UI de E02

- **Binds:** E01-S4, E02
- **Prevents:** que las cancelaciones directas (`E01-REQ-14`) o solicitudes de cancelación (`E01-REQ-15`) queden solo en memoria o bloqueen E01 esperando las pantallas del supervisor.
- **Rule:** `apps/api` persiste cada cancelación directa y solicitud de cancelación en `order_board_notices` dentro de la transacción del pedido. `E01` entrega `GET /api/v1/board-notices` y difiere la pantalla y el cierre a `E02`.
- **Why:** Garantiza entrega inmediata y auditada al tablero sin construir vistas fuera del alcance de `E01`.

### AD-17 — Parámetros de enganche vial OSRM para zonas con poblados y caminos sin mapear

- **Binds:** E01-S2, E01-S3
- **Prevents:** que el valor por defecto `unlimited` de OSRM enganche pines fuera de cobertura a vías lejanas devolviendo un falso `ruta disponible` (`AD-12`), o que un radio urbano corto rechace obras en terracería.
- **Rule:** `apps/api` consulta OSRM con `overview=full&geometries=geojson&alternatives=false&steps=false&radiuses={origin};{dest}` usando `OSRM_ORIGIN_SNAP_RADIUS_M=500` y `OSRM_DEST_SNAP_RADIUS_M=2000`. El backend persiste `snap_distance_meters` junto al primer ETA y devuelve `routeGeometry` efímero solo en la respuesta de `validate-pin` (`docs/decisions/adr-ephemeral-osrm-validation-preview.md`).
- **Why:** 500 m exige que el centro de distribución esté junto a red vial conocida y 2 000 m tolera el último tramo sin mapear en poblados o brechas sin falsear cobertura regional.

### AD-18 — Validación OSRM vinculada por identificador antes de persistir el pedido

- **Binds:** E01-S2, E01-S3
- **Prevents:** que un cliente HTTP guarde pedidos saltándose la validación OSRM (`AD-12`), alterando el primer ETA (`INV-13`), o enviando coordenadas distintas al pin validado.
- **Rule:** `POST /api/v1/orders` bloquea `validationId` en `osrm_validations`, exige `outcome = 'ruta_disponible'` sin uso previo y verifica las coordenadas dentro de `1e-6` grados. Copia `dist_center_lat/lng` desde esa fila validada.
- **Why:** Mantiene íntegro el primer ETA para `KR-1.1` (`Good` ≤ 2 min sobre datos ya persistidos) sin re-consultar OSRM ni mezclar cambios posteriores del centro durante el guardado.

### AD-19 — Google Maps Platform con `PlaceAutocompleteElement` solo como ayuda visual de posicionamiento

- **Binds:** E01-S2, E01-S3
- **Prevents:** que afinar manualmente el pin mediante clic o arrastre ejecute *reverse geocoding* o sobrescriba el domicilio capturado frente al cliente, o reintroduzca geocodificación durante el despacho (`INV-12`).
- **Rule:** `apps/web` monta `PlaceAutocompleteElement` con `includedRegionCodes: ['mx']`, `LatLngBounds` de ±100 km y `fetchFields(['location', 'formattedAddress'])`. Al seleccionar una sugerencia (`gmp-select`), coloca el pin, acerca el zoom y rellena `Domicilio de entrega` con `formattedAddress` para permitir su edición libre; mover o clicar después el pin en el mapa nunca modifica el input de `Domicilio de entrega`. El backend persiste únicamente el texto final confirmado y el pin validado por OSRM.
- **Why:** Acelera la ubicación de poblados en mostrador manteniendo el ciclo de *session tokens* en la cuota gratuita de 10 000 peticiones mensuales por SKU sin violar `INV-12`.

## Stack

| Name | Version | Nota |
|---|---|---|
| Node.js | `26.x` (LTS) | Heredado de la espina |
| PostgreSQL | `18.x` | Heredado de la espina (`AD-3`); usa `uuidv7()` nativo |
| Docker Compose | `v2` | Heredado de la espina (`AD-7`) |
| `osrm-backend` | `v6.0.0` | Imagen `ghcr.io/project-osrm/osrm-backend:v6.0.0` (`AD-13`) |
| `pnpm` | `10.x` | Gestor único de workspaces en el monorepo |
| `typescript` | `^5.5` | ESM estricto en `apps/*` y `packages/*` |
| `fastify` | `^5.12.8` | API HTTP y futuros endpoints SSE (`AD-9`) |
| `pg` | `^8.23.1` | Cliente SQL directo sin ORM |
| `zod` | `^4.6.7` | Esquemas compartidos en `packages/core` |
| `fastify-type-provider-zod` | `^7.0.0` | Validación y serialización tipada en `apps/api` |
| `dbmate` | `^2.38.0` | Runner de migraciones SQL puras en `infra/migrations/` |
| `react` | `19.x` | Heredado de la espina |
| `vite` | `^6.x` | Bundler de `apps/web` (`react-ts`) |
| `@tailwindcss/vite` | `^4.3.5` | Estilizado Tailwind v4 requerido por `EXPERIENCE.md` |
| `@vis.gl/react-google-maps` | `^1.10.0` | Wrapper React oficial para Maps JS API y `useMapsLibrary('places')` |

## Spine impact and deferred

### Impacto en `arch-spine-geokontrol.md`

- **Índice de contratos (`Contract index`):** Actualizar las filas `Captura y persistencia del pin (Google)`, `Ruteo interno (OSRM, solo backend)`, `Autenticación, sesiones y gestión de cuentas` y `Folio del ERP como clave externa` para apuntar a [arch-epic-pedido-con-pin-verificado.md](arch-epic-pedido-con-pin-verificado.md) y [contract.yaml](contract.yaml).
- **Sin conflictos con `AD-1..AD-14`:** Ninguna decisión local (`AD-15`..`AD-19`) modifica ni debilita invariantes o decisiones de la espina.

### Diferido a `bmad-build` y `E02`

- **A `bmad-build` (`E01-S1`..`E01-S4`):** Estructura interna de carpetas de `apps/api` y `apps/web`, configuración de `tsconfig`, `eslint`/tests, valores exactos de política de contraseñas en `packages/core` y formato de logs JSON.
- **A `E02` (`epic-agrupacion-y-asignacion`):** UI del tablero del supervisor que consume `GET /api/v1/board-notices`, acuse de avisos (`POST /api/v1/board-notices/:id/ack`) y transición `cancelacion_solicitada -> cancelado` con reorganización de paradas.

## Open questions

Ninguna pregunta abierta bloquea el inicio de `E01-S1`..`E01-S4`. Parámetros operativos cerrados para el arranque de `E01-S1`:

- `APP_TIMEZONE='America/Mexico_City'` define el corte de «pedidos del día» en mostrador y la ventana local `03:00` del extracto OSRM.
- Timeout HTTP interno hacia OSRM fijado en `3 000 ms` sin reintento automático en mostrador.
- Hash de contraseñas con `crypto.scrypt` nativo de Node 26 LTS y sal aleatoria de 16 bytes.
