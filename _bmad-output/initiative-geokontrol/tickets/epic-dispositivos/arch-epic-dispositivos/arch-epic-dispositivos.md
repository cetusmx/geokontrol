---
title: "E07: Dispositivos — Diseño Técnico de Épica"
template: arch-epic
label: "Epic Technical Design"
version: 1.1.0
category: delivery
status: final
created: "2026-12-17"
updated: "2026-12-24"
sources:
  - "_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/epic-dispositivos.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/prd-epic-dispositivos/prd-epic-dispositivos.md (v1.2.0, 125 requisitos; delta Traccar 2026-12-24)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/story-registro-automatico-de-localizadores-en-traccar.md (E07-S5)"
  - "docs/decisions/adr-registro-automatico-de-localizadores-en-traccar.md"
  - "infra/migrations/202612240001_dispositivos_traccar_sync.sql"
  - "_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/ux-epic-dispositivos.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/architecture-geokontrol/decisiones-tecnicas.md (D-1..D-11)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md y contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md y contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/arch-epic-planeado-contra-real.md y contract.yaml"
  - "infra/migrations/202612070001_auth_company_settings.sql, 202612110001_telemetry_devices.sql, 202612110002_telemetry_points.sql, 202612110003_telemetry_live.sql, 202612110004_telemetry_geofences_alerts.sql, 202612110006_telemetry_settings.sql, 202612110010_trip_verdicts.sql, 202612150003_fuel_load_photos.sql"
  - "apps/api/src (app.ts, auth/plugin.ts, admin/company-routes.ts, admin/tracking-settings-routes.ts, telemetry/routes.ts, fuel/photo.ts, fuel/load-photo.ts)"
  - "apps/worker/src (index.ts, daily.ts, jobs/advisory-lock.ts)"
  - "packages/core/src (schemas.ts, errors.ts, roles.ts); packages/telemetry/src (normalize.ts, traccar.ts, settings.ts)"
  - "apps/web/src/App.tsx, components/RoleShell.tsx, pages/MonitoreoPage.tsx, pages/admin/TrackingSettingsPanel.tsx"
  - "docs/decisions/adr-foto-comprobante-en-postgresql.md, adr-resumen-materializado-planeado-contra-real-y-congelamiento-por-componentes.md"
  - "Decisiones de producto confirmadas el 2026-12-17"
---

# E07: Dispositivos — Diseño Técnico de Épica

## Table of Contents

- [Context and inherited spine](#context-and-inherited-spine) — alcance, OKR, invariantes, decisiones y huecos UX resueltos
- [Codebase grounding](#codebase-grounding) — módulos reales, esquema aplicado y huecos concretos
- [Story seam contracts](#story-seam-contracts) — API, DTOs, errores, permisos, configuración, costura E05 y fixture E08
- [Data schema and migrations](#data-schema-and-migrations) — migraciones `202612170002`, `202612170003` y `202612240001` (Traccar), triggers y reversibilidad
- [Component and state flows](#component-and-state-flows) — alta, vínculo, salud, verificación, línea diaria, puerta y fixture; job `devices-traccar-sync` del delta v1.2.0
- [AI and probabilistic boundaries](#ai-and-probabilistic-boundaries) — no aplica
- [Requirement coverage 125/125](#requirement-coverage-125125) — matriz por historia y requisitos
- [Invariants and decisions](#invariants-and-decisions) — `AD-70` a `AD-81`
- [Stack](#stack) — sin dependencias nuevas
- [Spine impact and deferred](#spine-impact-and-deferred) — cambios a E05/E08/E01/E09/web y diferidos
- [Open questions](#open-questions) — preguntas no bloqueantes y supuestos

## Context and inherited spine

- **Documentos rectores:** [Ticket E07](../epic-dispositivos.md) · [PRD de épica v1.2.0](../prd-epic-dispositivos/prd-epic-dispositivos.md) · [UX de épica](../ux-epic-dispositivos/ux-epic-dispositivos.md) · [EXPERIENCE E07](../ux-epic-dispositivos/EXPERIENCE.md) · [Hoja de instalación](../../../E07-dispositivos/hoja-de-instalacion.md) · [Espina de arquitectura](../../../arch-spine-geokontrol/arch-spine-geokontrol.md) · [Registro de decisiones](../../../../architecture-geokontrol/decisiones-tecnicas.md) · [ADR de registro automático en Traccar](../../../../docs/decisions/adr-registro-automatico-de-localizadores-en-traccar.md).
- **Contrato legible por máquina:** [contract.yaml](contract.yaml) (v1.1.0). Todos los errores usan el sobre único `{ code, message, fields? }` de `apps/api/src/app.ts`.
- **Capacidad y OKR:** `CAP-7` — administración de dispositivos localizadores y su salud. Mueve `OKR-3 / KR-3.1` («Unidades con mecanismo de localización reportando»: `Passable` 80 %, `Good` 95 %, `Excellent` 100 %; puerta Fase 1: 10 de 10; Fase 2+: ≥ 95 % de la tanda) y sostiene `KR-3.2` con salud, verificación y línea diaria sin recalcular noches ni geocercas de E05.
- **Historias que el contrato sostiene:** `E07-S1` alta por lote, vínculo y repuesto; `E07-S2` salud, verificación en sitio y evidencia; `E07-S3` línea diaria y escalamiento; `E07-S4` puerta Fase 1, semáforo y fixture de traza real para E08; `E07-S5` registro automático de localizadores en Traccar (delta v1.2.0, `E07-REQ-113`..`E07-REQ-125`). `E07-S6` (soporte FMC003) sigue planificada e independiente, sin requisitos asignados en esta versión.
- **Delta v1.2.0 (2026-12-24):** al aceptar una fila del alta por lote y crear el dispositivo activo, `E07` asegura su registro idempotente en Traccar por IMEI (`uniqueId`) mediante el job `devices-traccar-sync` del worker, vía API interna con `TRACCAR_BASE_URL`/`TRACCAR_API_TOKEN`, sin panel manual ni puertos nuevos, con estado `registrado|pendiente|error` trazado y reintento automático. No cambia la compuerta de captura FMC130/E08, el alcance de la Fase 1, ni E05/E08.
- **Invariantes vinculantes:** fuente declarada (`INV-1`), hora por fuente (`INV-2`), aislamiento por empresa (`INV-15`, cumplido por `AD-1`) y punto de telemetría inmutable (`INV-17`). Al exportar el fixture también rige ruta planeada intacta (`INV-10`); al rendir cuentas del cierre y del acuse rige cierre trazable (`INV-5`).

**Decisiones de producto cerradas el 2026-12-17 (incorporadas, no se reabren):**

1. El cierre de jornada (default 20:00 `America/Mexico_City`) y el radio de ciudad (default 100 km) se configuran por el `administrador` en `company_settings`; `supervisor` y `dueño` solo leen. Se reutiliza `corralon_expected_arrival` como única hora de cierre y se agregan las columnas propias de E07 sin crear dos horas contradictorias.
2. `Instaló` se toma de la sesión web (`users.full_name`); `Revisó` es un nombre capturado de una segunda persona distinta, y se guarda además el usuario de sesión que registra la revisión y la hora del servidor.
3. La señal de continuidad está en verde solo cuando todos los viajes no excluidos de la tanda tienen veredicto `completo`; los `excluido` no cuentan; se lee de `trip_verdicts` sin recalcular (OQ-14 ya aplicado por E05).
4. La exportación del fixture se permite con la puerta abierta o cerrada si existe un viaje cerrado con veredicto completo.
5. La reexportación del mismo viaje se permite y cada exportación registra viaje, autor, hora, tamaño, contenido y huella.
6. La verificación en sitio y las fotos firmadas son inmutables; una corrección posterior se registra como defecto/revisión con autor y hora y no edita la firma.
7. `supervisor` administra, verifica, acusa y exporta; `dueño` lee todo sin acciones de escritura; `vendedor` y `administrador` reciben rechazo en API y guard de UI.
8. Sin canales externos de aviso (D-8): ni SMS, ni correo, ni push. El escalamiento vive en la sesión abierta del tablero y en la sección Dispositivos.
9. **Registro automático en Traccar (delta v1.2.0, 2026-12-24):** al aceptar una fila del alta por lote y crear el dispositivo activo, `E07` asegura su registro en Traccar por IMEI (`uniqueId`) de forma idempotente mediante el job `devices-traccar-sync` del worker, vía API interna con `TRACCAR_BASE_URL`/`TRACCAR_API_TOKEN`, sin panel manual ni puertos nuevos; si Traccar no está disponible o falta configuración, el alta no se revierte y la sincronización queda `pendiente` con reintento; una fila rechazada nunca crea dispositivo ni se registra; estado `registrado|pendiente|error` con intentos, hora y error trazados; la baja en Geokontrol no borra en Traccar; aplica a los FMC130 restantes de Fase 1 y a equipos futuros incluido FMC003; no cambia la compuerta FMC130/E08 ni E05/E08 (`E07-REQ-113`..`E07-REQ-125`).

**Decisiones heredadas que atan el diseño:** `D-1` (FMC130 MCIB0), `D-2`/`D-4` (Traccar como puente con búfer corto, no fuente de verdad ni panel expuesto), `D-3`/`D-5`/`D-6` (normalizador único, ingesta idempotente, nada se descarta en silencio), `D-7` (SIM IoT de datos; sin saldo ni recarga), `D-8` (aviso solo por tablero), `D-9`/`AD-1` (sin columna de empresa), `D-11`/`AD-14` (sesión opaca y cuatro roles). De la espina: `AD-2` (la unidad es el sujeto del dato operativo), `AD-3` (PostgreSQL único), `AD-7` (compose), `AD-8` (una sola ingesta), `AD-10` (geometría en backend), `AD-11` (`api` y `worker` separados), `AD-41` (E07 administra `devices` de forma aditiva sin tocar las cinco columnas fijadas por E05). Se reutiliza el patrón de foto en PostgreSQL por API autenticada de E04 (`AD-51`). El delta v1.2.0 se apoya en `AD-40` (Traccar interno por red interna, sin panel expuesto ni puertos nuevos) y en `AD-11` (`apps/worker` hace el trabajo asíncrono de sincronización, sin acoplar la transacción del alta a la red de Traccar).

**Huecos UX resueltos por este contrato (`GAP-E07-UX-01`..`GAP-E07-UX-12`):**

| Hueco | Resolución de arquitectura | Decisión |
|---|---|---|
| `GAP-E07-UX-01` contrato de API y DTOs | 25 endpoints bajo `/api/v1/devices` y `/api/v1/devices/gate`; DTOs `DeviceInventoryItem`, `DeviceDetail`, `DeviceHealth`, `DeviceVerification`, `DeviceDailyLine`, `DeviceGateResponse`, `DeviceFixtureV1`; `serverTime` en salud, línea, tablero y puerta | `AD-70`, `AD-74`, `AD-76`, `AD-77`, `AD-78` |
| `GAP-E07-UX-02` alta por lote y excepción manual | `POST /api/v1/devices/intake-batches` con resultado por fila `aceptada`/`rechazada`/`existente`, `reasonCode`/`reasonText`, `manualException`, captura por campo; IMEI `^\d{15}$`, ICCID `^\d{18,22}$`; firmware y estado de SIM obligatorios; vínculo inicial opcional en la misma transacción | `AD-73` |
| `GAP-E07-UX-03` verificación en sitio | Evaluación determinista de pasos 1, 2, 4, 5 contra `devices`, `telemetry_points` y configuración; paso 3 desde borrador con `voltageOffV`/`voltageOnV` y firmware guardados con origen, autor y hora; endpoints `start`, `readings`, `sign`, `review`, `corrections` | `AD-74` |
| `GAP-E07-UX-04` fotos de instalación | `device_installation_photos` en PostgreSQL (`BYTEA`), JPEG/PNG/WebP, máximo 10 MiB (`10485760` bytes), subida `PUT` y descarga `GET` autenticadas, `sha256`, autor/hora, `locked_at` al firmar | `AD-75` |
| `GAP-E07-UX-05` línea diaria y escalamientos | `GET /daily-line?date=`, `GET /escalations`, `POST /escalations/:id/ack`, `GET /board-summary`; estados `generada`/`no_generada` y `empty` explícito; job worker `devices-daily-line` cada 60 s; snapshot inmutable por `close_date` | `AD-77` |
| `GAP-E07-UX-06` puerta Fase 1 | `GET /gate` con `phase`, `gateOpen`, tres señales con valor/umbral/estado/fuente, captura y configuración; cálculo de solo lectura; cohorte Fase 1 estable de 10 unidades; Fase 2+ pendiente de tanda | `AD-78` |
| `GAP-E07-UX-07` exportación del fixture | `GET /gate/eligible-trips`, `POST /gate/fixtures` con `DeviceFixtureV1` v1, nombre `traza-real-V<tripNumber>-v1.json`, registro en `device_fixture_exports`, ruta de repositorio `packages/analysis/test/fixtures/e07/`; reexportación permitida | `AD-79` |
| `GAP-E07-UX-08` configuración de cierre y radio | `GET /devices/settings` de solo lectura; cierre = `corralon_expected_arrival`, radio = `device_city_radius_km` (100 por defecto); edición aditiva por `administrador` en `GET/PUT /api/v1/admin/seguimiento/parametros` | `AD-76` |
| `GAP-E07-UX-09` permisos y errores | `config.roles` con `['supervisor','dueno']` en lectura y `['supervisor']` en escritura; guard web `/dispositivos/*`; 21 códigos nuevos y reutilización de `VALIDATION_ERROR`, `UNAUTHORIZED`, `FORBIDDEN`, `TRIP_NOT_FOUND` | `AD-80` |
| `GAP-E07-UX-10` unidades y filtros | Se reutiliza `GET /api/v1/fuel/units` de E04 (`AD-55`), roles `supervisor` y `dueno`, con activas e inactivas; E07 no expone listado equivalente; inventario sin paginación por tamaño de flota (decenas) y filtros en backend | `AD-80` |
| `GAP-E07-UX-11` auditoría y trazabilidad | `DeviceDetail.linksHistory`, `firmwareChanges`, `simChanges`; `device_links`, `device_firmware_changes`, `device_sim_changes`, `device_review_defects`, `device_fixture_exports` con autor y hora; el frontend no reconstruye historia | `AD-72`, `AD-74`, `AD-79` |
| `GAP-E07-UX-12` integración con `/monitoreo` | `GET /api/v1/devices/board-summary` entrega línea más reciente y escalamientos pendientes al tablero; la web relee al abrir, al enfocar y cada 60 s mientras la pestaña está visible, sin SSE nuevo; el acuse reutiliza `POST /escalations/:id/ack` | `AD-77`, `AD-80` |
| `GAP-E07-UX-13` estado de sincronización con Traccar (delta v1.2.0) | `DeviceInventoryItem.traccarSync` aditivo en `GET /api/v1/devices` y `GET /api/v1/devices/:id` (`registrado|pendiente|error`, `attempts`, `lastAttemptAt`, `lastSyncedAt`, `lastError`); sin endpoint nuevo; la UI puede mostrarlo en inventario/ficha cuando se construya `E07-S5` sin cambiar rutas ni DTOs existentes | `AD-81` |

## Codebase grounding

Se inspeccionaron los módulos vivos que E07 extiende sin reemplazarlos:

| Seam vivo | Estado real en el repositorio | Qué hace E07 |
|---|---|---|
| `infra/migrations/202612110001_telemetry_devices.sql` | `devices(id, imei, unit_id, is_active, last_seen_at, last_point_at, created_at, updated_at)`; `imei` único; índice `devices_unit_idx` no único que admite varios equipos apuntando a la misma unidad; comentario de AD-41. | Agrega columnas aditivas de identidad, captura, firmware, SIM, voltaje proyectado, metadatos de registro y baja. No renombra ni cambia tipo/nulabilidad de las cinco columnas fijadas (`E07-REQ-01`..`E07-REQ-11`, `AD-41`). No agrega índice único de unidad sobre `devices` porque E05 admite legado con más de un equipo por unidad; la unicidad del vínculo vigente vive en `device_links`. |
| `infra/migrations/202612110002_telemetry_points.sql` | `telemetry_points` particionada por mes con `UNIQUE (origin_time, content_hash)`, triggers de inmutabilidad; columnas `source`, `valid`, `ignition`, `speed_kmh`, `device_id`, sin voltaje. | Suma `voltage_v NUMERIC(5,2) NULL` a la tabla particionada y documenta la extensión aditiva del normalizador para persistirla (AD-71). No cambia la llave de idempotencia ni la inmutabilidad (`INV-17`). |
| `packages/telemetry/src/traccar.ts` y `normalize.ts` | `mapTraccarEnvelope` mapea `uniqueId`, `fixTime`, `speed` (nudos→km/h), `course`, `valid`, `attributes.ignition`; `normalizeAndStore` guarda el punto, actualiza `devices.last_seen_at`/`last_point_at` y `unit_reporting`, evalúa geocercas y encola arranque/cierre/veredicto. `touchDevice` solo recibe `originTime` y `valid`. | Extensión aditiva E05: `TelemetryEvent.voltageV`/`firmware` opcionales; el mapeo lee `attributes.power` y `attributes.softwareVersion` si existen; `normalizeAndStore` inserta `voltage_v`; `touchDevice` proyecta `last_voltage_*` y `last_reported_firmware*` con la misma regla de avance por hora de origen que `last_seen_at`. E07 solo lee esa proyección y no crea segunda ingesta (AD-68, AD-71). |
| `infra/migrations/202612110003_telemetry_live.sql` | `unit_reporting(unit_id PK, last_seen_at, last_valid_point_at, last_source, updated_at)`; `telemetry_stream_seq`; `unit_live_position`. | E07 lee `unit_reporting` para el estado de reporte de la unidad (`E07-REQ-53`) y para la señal de unidades reportando de la puerta (`E07-REQ-97`). No escribe `unit_reporting` ni `unit_live_position`. |
| `infra/migrations/202612110004_telemetry_geofences_alerts.sql` | `geofences`, `geofence_events` append-only con `(unit_id, trip_id, geofence_kind, geofence_key, event, origin_time, point_id)`; `alerts`. | E07 solo lee `geofence_events` en la exportación del fixture (E07-REQ-105) y jamás los edita (INV-17). |
| `infra/migrations/202612110010_trip_verdicts.sql` | `trip_verdicts(trip_id PK, verdict, coverage_ratio, threshold, rule_version, evidence, evaluated_at, frozen_at, excluded_by, exclusion_reason)`; `trips.closed_by/close_source`; parámetros `verdict_min_coverage` y `verdict_reconciliation_hours`. | E07 lee el veredicto sin recalcular (`E07-REQ-99`, `E07-REQ-104`) y copia el viaje elegible al fixture. No escribe `trip_verdicts`. |
| `infra/migrations/202612110006_telemetry_settings.sql` y `202612140001_telemetry_settings_audit.sql` | `company_settings` con `corralon_expected_arrival TIME DEFAULT '20:00'`, `telemetry_settings_updated_by/at`, `dist_center_lat/lng`. | E07 reutiliza `corralon_expected_arrival` como `dayCloseTime` y agrega `device_city_radius_km` y `device_gate_phase`; las lee por `GET /devices/settings`. El administrador las edita de forma aditiva por `/api/v1/admin/seguimiento/parametros` (AD-76). |
| `apps/api/src/admin/tracking-settings-routes.ts` y `packages/core/src/schemas.ts` | `GET/PUT /api/v1/admin/seguimiento*` con `AdminTrackingSettings` y `UpdateTrackingSettingsRequestSchema` `.strict()`; seis parámetros; auditoría `telemetry_settings_updated_*`; `loadTrackingSettings` en `packages/telemetry/src/settings.ts`. | Se extienden de forma aditiva `AdminTrackingSettings` (`deviceCityRadiusKm`, `deviceGatePhase`) y `UpdateTrackingSettingsRequest` (campos opcionales que conservan el valor vigente si faltan). E07 no escribe `company_settings`. |
| `apps/api/src/admin/company-routes.ts` | `GET/PUT /api/v1/admin/company` con datos de empresa y centro de distribución; resuelve la identidad `company_settings.id = 1`. | No se toca; E07 lee `company_settings` directamente para centro, radio, cierre y fase. El administrador puede seguir editando el centro por empresa. |
| `apps/api/src/fuel/photo.ts` y `load-photo.ts` | Validación por firma mágica JPEG/PNG/WebP, `sha256`, `BYTEA`, límite 5 MiB, `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, descarga autenticada en `GET /api/v1/fuel/loads/:id/photo`. | E07 reutiliza el patrón con tabla y límite propios: `device_installation_photos`, máximo 10 MiB, dos tipos obligatorios (`montaje`, `fusible`), `locked_at` al firmar y descarga bajo `/api/v1/devices/:id/photos/:kind` (AD-75). |
| `apps/api/src/auth/plugin.ts` y `packages/core/src/roles.ts` | Cookie `gk_session`, `config.roles`, `REDIRECT_MAP` (`vendedor` → `/mostrador`, `administrador` → `/admin/cuentas`, `supervisor` → `/despacho`, `dueno` → `/analisis`). | No se toca el plugin. Toda ruta de E07 declara `roles: ['supervisor','dueno']` para lectura y `['supervisor']` para escritura; el guard web de `/dispositivos/*` usa la misma lista y deja que `REDIRECT_MAP` redirija al resto (AD-80). |
| `apps/api/src/app.ts` | `buildApp()` registra plugins sin prefijo y recibe `pool`, `appTimezone`, `internalApiToken`; patrón `fastify.withTypeProvider<ZodTypeProvider>()`. | Registra `deviceRoutes` con `pool` y `appTimezone`; no recibe OSRM (`INV-11`). No se agrega token interno nuevo. |
| `apps/api/src/telemetry/routes.ts`, `packages/telemetry/src/settings.ts` | `loadUnitJourney`, `loadTripTrack`, `deriveDeviceStatus` (ventana de 15 min), `DEVICE_REPORTING_WINDOW_MINUTES`; `loadTrackingSettings` lee los seis parámetros. | E07 lee `device_status` de `unit_reporting` con la misma ventana y reutiliza la condición de jornada para el paso 5. No modifica la ingesta ni el barrido de E05. |
| `apps/api/src/dispatch/trips.ts` e `infra/migrations/202612090003_dispatch_trips.sql` | `trips` con `operational_date`, `status`, `started_at`, `closed_at`, `close_source`; `trip_stops`, `trip_stop_orders`, `trip_planned_routes` con `is_current`, `geometry`, `legs`, totales y `computed_at`. | E07 lee viajes cerrados, ruta vigente, paradas y pedidos para el fixture; nunca escribe ni recalcula ruta (`E07-REQ-105`, `E07-REQ-108`, `INV-10`). |
| `infra/migrations/202612090001_dispatch_catalogs.sql` | `units(id, code, plate, is_active)`; `GET /api/v1/fuel/units` de E04 devuelve `FuelUnitOption[]` con activas e inactivas. | E07 reutiliza `GET /api/v1/fuel/units` para selectores y filtros; no duplica catálogo de unidades (AD-55). |
| `apps/worker/src/index.ts`, `daily.ts`, `jobs/advisory-lock.ts` | Trabajos por intervalo con `withAdvisoryLock` (`pg_try_advisory_lock`) local; patrón de jobs idempotentes que escriben directo en base (`fuel-reconcile`, `analysis-reconcile`, cierres). | Agrega `devices-daily-line` con intervalo 60 s, advisory lock `20261222` y transacción idempotente; escribe directo en base, sin costura HTTP y sin estado en memoria (`AD-11`, AD-77). El delta v1.2.0 agrega `devices-traccar-sync` (60 s, advisory lock `20261224` distinto de `20261222`) en `jobs/device-traccar-sync.ts`, que sí llama a Traccar por la red interna existente y escribe `device_traccar_sync` (`AD-11`, `AD-40`, `AD-81`). |
| `apps/worker/src/traccar.ts` y `apps/worker/src/sweep.ts` | Cliente interno de Traccar de E05 (`createTraccarFromEnv`, `listDevices`, `listPositions`) con `TRACCAR_BASE_URL`, `TRACCAR_API_TOKEN` en `Authorization: Bearer` y `TRACCAR_TIMEOUT_MS`; el `docker-compose` ya pasa esas variables al worker y Traccar vive en la red interna (`http://traccar:8082`). | El delta v1.2.0 reutiliza este mismo cliente y le agrega de forma aditiva `createDevice({ name, uniqueId })` (`POST /api/devices`); no crea un segundo cliente ni una segunda ingesta, no cambia el barrido de E05 y no agrega puertos ni variables. `device_traccar_sync` se lee por API desde `apps/api` y se escribe desde el job (`AD-40`, `AD-81`). |
| `packages/core/src/errors.ts` y `schemas.ts` | `ERROR_CODES` centralizado; schemas Zod con `type X = z.infer<typeof X>`; sobre `{ code, message, fields? }`; patrón de validación en `app.ts`. | Agrega los 21 códigos de E07 y los schemas DTO; no cambia códigos existentes. |
| `apps/web/src/App.tsx`, `components/RoleShell.tsx`, `pages/MonitoreoPage.tsx` | `RequireRole` redirige según `REDIRECT_MAP`; `/monitoreo` y `/combustible` ya atienden a `supervisor` y `dueno`; `/analisis` usa el guard de dos roles. | Agrega rutas `/dispositivos`, `/dispositivos/linea-diaria`, `/dispositivos/puerta-fase-1`, `/dispositivos/verificacion/:deviceId` con `RequireRole(['supervisor','dueno'])`; suma entrada de navegación y en `/monitoreo` la tarjeta de línea y la franja de escalamiento con polling 60 s, sin SSE nuevo (AD-80). |
| `apps/api/test/`, `apps/worker/test/`, `packages/*/test/` | Vitest con dobles de `Pool` y suites que aplican todas las migraciones arriba/abajo con `TEST_DATABASE_URL`; `createUnitWithDevice` y pruebas E05 insertan `devices` sin columnas nuevas y con más de un equipo activo por unidad en un caso de `ingest/status`. | Las migraciones nuevas son aditivas y no rompen los inserts existentes; las pruebas de E07 usan el mismo patrón y el fixture de E08 vive en `packages/analysis/test/fixtures/e07/`. |

**Huecos concretos del estado actual.** No existe el módulo `dispositivos`, ni columnas de ICCID/firmware/SIM/voltaje, ni tablas de alta, vínculos, verificación, fotos, línea diaria, escalamiento o exportación; `telemetry_points` no guarda voltaje; `devices` no tiene índice único de vínculo vigente por unidad ni historia; `company_settings` no tiene radio de ciudad ni fase; el normalizador descarta cualquier atributo distinto de `ignition`; no existe el fixture de traza real v1 ni carpeta de fixtures de E07. Para el delta v1.2.0 todavía no existen `device_traccar_sync`, el job `devices-traccar-sync`, `createDevice` en el cliente del worker ni `traccarSync` en los DTOs; el `docker-compose` y `.env.example` ya tienen `TRACCAR_BASE_URL`/`TRACCAR_API_TOKEN` para el worker y el cliente actual ya hace `GET /api/devices` con Bearer, así que la base de red y autenticación ya está en el repositorio.

## Story seam contracts

El contrato completo (DTOs, enums, constantes, endpoints, errores, tablas y anclas) vive en [contract.yaml](contract.yaml). Esta sección fija lo que las historias y épicas vecinas consumen.

### Roles, aislamiento y permisos

- **Lectura:** `supervisor` y `dueno` en `/api/v1/devices*`, `/api/v1/devices/:id/verification`, `/api/v1/devices/:id/photos/:kind`, `/api/v1/devices/settings`, `/api/v1/devices/daily-line`, `/api/v1/devices/escalations`, `/api/v1/devices/board-summary` y `/api/v1/devices/gate`.
- **Escritura:** solo `supervisor` en alta por lote, vínculo, reasignación, repuesto, bajas, firmware, SIM, verificación (inicio, lecturas, firma, revisión, correcciones), fotos, acuse y exportación de fixture.
- **Rechazo:** `vendedor` y `administrador` no están en `config.roles` de ninguna ruta de E07 y reciben `403 FORBIDDEN`; `dueño` recibe `403 FORBIDDEN` en toda ruta de escritura, acuse y exportación (`E07-REQ-03`..`E07-REQ-07`, `E07-REQ-71`, `E07-REQ-93`).
- **Web:** el guard de `/dispositivos/*` acepta `supervisor` y `dueño`; `vendedor` y `administrador` redirigen a `/mostrador` y `/admin/cuentas` con `REDIRECT_MAP`. El dueño solo renderiza lecturas y filtros; ninguna ruta de su interfaz hace `POST`, `PUT`, `PATCH` o `DELETE`.
- **Aislamiento:** `AD-1` / `D-9` no agrega columna de empresa a ninguna tabla; el límite es el despliegue (`INV-15`).

### Resumen de endpoints

| Operación | Método y ruta | Roles | Respuesta y notas |
|---|---|---|---|
| Inventario y salud | `GET /api/v1/devices` | `supervisor`, `dueno` | `DeviceInventoryResponse` con `items`, `total`, `serverTime` y filtros efectivos (`search`, `unitId`, `link`, `verification`, `status`). Cada item incluye `traccarSync` aditivo (estado, intentos, última hora de intento, última sincronización y error) leído de `device_traccar_sync`; si falta fila se sintetiza `pendiente`/`attempts=0`/nulls. Orden activos primero, `unit.code`, `imei`. Sin paginación por flota de decenas. Lee `devices`, `device_traccar_sync` y `unit_reporting` de E05 sin escribir. |
| Ficha | `GET /api/v1/devices/:id` | `supervisor`, `dueno` | `DeviceDetail` con salud, vínculo vigente, historial de vínculos, cambios de firmware y SIM con autor/hora, verificación resumida, fotos y `traccarSync` aditivo. `404 DEVICE_NOT_FOUND`. |
| Configuración de solo lectura | `GET /api/v1/devices/settings` | `supervisor`, `dueno` | `DeviceSettings`: `dayCloseTime` (alias de `corralon_expected_arrival`), `timezone`, `cityRadiusKm`, `gatePhase`, autor y hora. E07 nunca escribe `company_settings`. |
| Alta por lote | `POST /api/v1/devices/intake-batches` | `supervisor` | `DeviceIntakeBatchResult` con conteos y filas `aceptada`/`rechazada`/`existente`, `reasonCode`/`reasonText`, `manualException`, `deviceId` y `unit`. Lote parcial: errores de fila no cancelan el lote; solo un cuerpo inválido devuelve `400`. Cada fila aceptada crea `devices` y su fila `device_traccar_sync` en estado `pendiente` en la misma transacción, sin llamar a Traccar; una fila rechazada no crea ninguna de las dos ni se registra en Traccar. Si Traccar está caído o mal configurado el alta igual queda aceptada. |
| Vincular o reasignar | `POST /api/v1/devices/:id/link` | `supervisor` | `DeviceLinkRequest { unitId, confirm }`; si hay reasignación o unidad destino ocupada, `confirm=true` obligatorio (`409 DEVICE_CONFIRMATION_REQUIRED`). Cierra vínculo anterior con autor/hora y crea el nuevo; no toca telemetría ni viajes. |
| Reemplazar por repuesto | `POST /api/v1/devices/:id/replace` | `supervisor` | `DeviceReplaceRequest { replacementDeviceId, confirm }`; cierra el vínculo vigente con `close_reason=repuesto`, enlaza el repuesto activo sin unidad y registra unidad, anterior, nuevo, autor y hora. |
| Baja de vínculo | `POST /api/v1/devices/:id/unlink` | `supervisor` | `{ confirm: true }`; cierre `baja_vinculo`, `devices.unit_id = NULL`, localizador sigue activo como refacción. No toca `device_traccar_sync` ni Traccar: el dispositivo permanece registrado en Traccar. |
| Baja de localizador | `POST /api/v1/devices/:id/deactivate` | `supervisor` | `{ confirm: true }`; cierra vínculo si existe, `is_active=false`, `unit_id=NULL`, `deactivated_by/at`; conserva evidencia, historial y `device_traccar_sync`. Nunca borra el dispositivo en Traccar; el job `devices-traccar-sync` omite inactivos. |
| Cambiar firmware | `PATCH /api/v1/devices/:id/firmware` | `supervisor` | `UpdateFirmwareRequest { firmware, reason }`; guarda autor, hora, motivo y versión anterior/nueva en `device_firmware_changes`. `409 DEVICE_NO_CHANGE` si repite la versión. |
| Cambiar estado de SIM | `PATCH /api/v1/devices/:id/sim` | `supervisor` | `UpdateSimRequest { simStatus }`; guarda autor y hora en `device_sim_changes`. No consulta al operador. |
| Verificación en sitio (lectura) | `GET /api/v1/devices/:id/verification` | `supervisor`, `dueno` | `DeviceVerification` con `steps` 1..5 en orden, `lastReport`, `draft`, `installation`, `review` y `settings`. No escribe; `Leer del último reporte` usa `lastReport` y luego `PUT readings` con origen `reporte`. |
| Iniciar verificación | `POST /api/v1/devices/:id/verification/start` | `supervisor` | Crea o devuelve el borrador `DeviceInstallationDraft` vinculado a la unidad activa; `started_at` fija la ventana de ignición y punto. Si ya está firmada devuelve el estado firmado sin cambios. |
| Guardar lecturas | `PUT /api/v1/devices/:id/verification/readings` | `supervisor` | `SaveReadingsRequest` con `voltageOffV`, `voltageOnV`, fuentes `reporte`/`sitio`, `firmware` y `firmwareSource`; guarda autor y hora; actualiza `devices.last_voltage_*` con origen `sitio`; no toca `telemetry_points`. |
| Firmar instalación | `POST /api/v1/devices/:id/verification/sign` | `supervisor` | Reevalúa los cinco pasos; exige cinco aprobados, fotos `montaje` y `fusible`, firmware y ambas lecturas. `409 DEVICE_VERIFICATION_INCOMPLETE` con `fields.missing` cuando falta algo. Bloquea fotos, congela `step_evaluation`, guarda `installed_by` (sesión), `signer_name` (nombre de sesión), `signed_at` y `local_date` en `America/Mexico_City`. |
| Firmar revisión del día | `POST /api/v1/devices/:id/verification/review` | `supervisor` | `SignReviewRequest { reviewedByName, result, defects[] }`; exige instalación firmada, mismo día local, `reviewedByName` distinto de `signer_name` y cero defectos `sin_corregir`; guarda revisor capturado, usuario de sesión que registra, `review_snapshot`, autor y hora; defectos `revision_dia`. |
| Corrección posterior | `POST /api/v1/devices/:id/verification/corrections` | `supervisor` | `CreateCorrectionRequest { description, correction }`; inserta defecto `posterior` `corregido` con autor y hora; no edita firma/fotos y no cuenta para la señal de defectos de la puerta. |
| Subir foto | `PUT /api/v1/devices/:id/photos/:kind` | `supervisor` | Binario crudo `image/jpeg`, `image/png` o `image/webp`, máximo 10 MiB; valida tipo declarado, firma mágica y tamaño; guarda `sha256`, autor y hora; reemplazo permitido solo antes de firmar; `409 DEVICE_PHOTO_LOCKED` tras firma. |
| Descargar foto | `GET /api/v1/devices/:id/photos/:kind` | `supervisor`, `dueno` | Bytes con `Content-Type`, `Content-Length`, `Content-Disposition: inline`, `Cache-Control: private, no-store` y `X-Content-Type-Options: nosniff`; nunca URL pública. |
| Línea diaria | `GET /api/v1/devices/daily-line` | `supervisor`, `dueno` | `DeviceDailyLine` por `date=YYYY-MM-DD` o última generada; `state=generada|no_generada`, `empty`, `items` con unidad, IMEI, última conexión, antigüedad y `escalated`; nunca recalcula. |
| Escalamientos | `GET /api/v1/devices/escalations` | `supervisor`, `dueno` | `DeviceEscalationList` filtrado por `status=pendiente|atendido|todos` (default `pendiente`). |
| Acuse de escalamiento | `POST /api/v1/devices/escalations/:id/ack` | `supervisor` | Pasa `pendiente` → `atendido` con `acknowledged_by` de sesión y `acknowledged_at` de servidor; `404 DEVICE_ESCALATION_NOT_FOUND`, `409 DEVICE_ESCALATION_ALREADY_ACKNOWLEDGED`. |
| Resumen del tablero | `GET /api/v1/devices/board-summary` | `supervisor`, `dueno` | `DeviceBoardSummary` con línea más reciente y escalamientos pendientes; `/monitoreo` relee cada 60 s al estar visible y al enfocar, sin SSE nuevo. |
| Puerta entre fases | `GET /api/v1/devices/gate` | `supervisor`, `dueno` | `DeviceGateResponse` con `phase`, `gateOpen`, tres señales, `capture` y `settings`; solo lectura. |
| Viajes elegibles | `GET /api/v1/devices/gate/eligible-trips` | `supervisor` | `{ items: DeviceEligibleTrip[] }` de viajes `cerrado` con `trip_verdicts.verdict='completo'`, con `exported`, `exportCount` y última exportación. |
| Exportar fixture | `POST /api/v1/devices/gate/fixtures` | `supervisor` | `{ tripId }`; responde el archivo `DeviceFixtureV1` con `Content-Disposition: attachment; filename="traza-real-V<tripNumber>-v1.json"`, `X-Geokontrol-Export-Id` y `X-Geokontrol-Sha256`; registra autor, hora, huella, tamaño y contenido. Permite puerta abierta o cerrada y reexportación. |

### DTOs y datos clave

- **Salud (`DeviceHealth`):** `lastSeenAt`/`lastSeenAgeSeconds` y `lastFixAt`/`lastFixAgeSeconds` salen de `devices.last_seen_at`/`last_point_at` de E05 contra `serverTime`; `voltageV`/`voltageAt`/`voltageSource` y `voltageInRange` de `devices.last_voltage_*`; `ignition` y `speedKmh` del último punto del localizador en `telemetry_points` (velocidad ya convertida de nudos por E05); `firmware` registrado con autor/hora y sugerencia `lastReportedFirmware`; `simStatus` registrado con autor/hora. Los valores ausentes viajan `null` y la UI muestra «sin dato» (`E07-REQ-41`..`E07-REQ-51`).
- **Estado de reporte de la unidad:** `DeviceInventoryItem.unitReporting` es `ReportingStatus` de E05 (`lastSeenAt`, `lastValidPointAt`, `lastSource`, `status` `reportando|mudo|sin_telemetria`) leído de `unit_reporting` con la ventana de 15 min de `deriveDeviceStatus`; es `null` sin unidad o sin fila. No se deriva de `devices` (`E07-REQ-53`).
- **Alta (`DeviceIntakeBatchResult`):** por fila `status` ∈ `aceptada`, `rechazada`, `existente`; `reasonCode` ∈ catálogo de 13 códigos; `reasonText` legible; `manualException` y `capture` por campo; `deviceId` solo en `aceptada`/`existente`; `unit` resuelta. Las filas aceptadas se crean en la misma transacción del lote; las rechazadas quedan en `device_intake_rows` y no habilitan verificación.
- **Vínculos (`DeviceLinkRecord`):** cada fila de `device_links` guarda `device_id`, `unit_id`, `linked_at/by`, `unlinked_at/by`, `close_reason`, `replaced_device_id`, `replaced_by_device_id`; la API compone `eventType` (`alta`, `vinculo`, `reasignacion`, `repuesto`, `baja_vinculo`, `baja_localizador`) para la ficha.
- **Verificación (`DeviceVerification`):** `steps` contiene exactamente 5 pasos en orden fijo con `status` ∈ `aprobado|fallido|pendiente`, `measured` (edad de conexión, último fix y distancia/radio, lecturas y origen, estado/cambio de ignición, punto/unidad/hora UTC) y `probableCause` de la hoja; `draft` es `DeviceInstallationDraft|null`; `installation` y `review` son inmutables una vez firmados.
- **Línea diaria (`DeviceDailyLine`):** `state` `generada|no_generada`, `closeDate`, `closeTime`, `timezone`, `scheduledCloseAt`, `closedAt`, `windowStart`, `generatedAt`, `itemCount`, `escalatedCount`, `empty` (true solo si `generada` con `itemCount=0`), `items[]` con `unit`, `imei`, `lastSeenAt`, `lastSeenAgeSeconds`, `neverReported`, `escalated`. `hasAnyLine` y `latestCloseDate` permiten distinguir «aún no hay líneas» de «fecha sin línea».
- **Puerta (`DeviceGateResponse`):** `phase` `fase_1|fase_2_plus`; `signals.reportingUnits` con `reportingUnits`, `cohortUnits`, `targetUnits`, `denominator`, `ratio`, `status`, `thresholdLabel`, `source='unit_reporting'`; `signals.continuity` con `totalTrips`, `excludedTrips`, `nonExcludedTrips`, `completeTrips`, `incompleteTrips`, `missingVerdictTrips`, `ratio`, `status`, `source='trip_verdicts'`; `signals.installationDefects` con `correctedUnits`, `reviewedUnits`, `ratio`, `thresholdRatio=0.1`, `thresholdLabel='<= 1 de 10'`, `status`, `source='device_reviews'`; `capture` con `status` `pendiente|exportada`, `exportCount`, `lastExport`; `gateOpen` es verdadero solo con las tres señales en `verde`.
- **Fixture (`DeviceFixtureV1`):** esquema JSON exacto versionado en [contract.yaml](contract.yaml). Top-level `schema='geokontrol.trace-fixture'`, `schemaVersion=1`, `exportedAt`; `trip` con identidad, unidad, relojes, `closeSource`, `verdict` completo y `stops[]` (con `orders[]`); `plannedRoute` vigente completo (`version`, `geometry`, `legs`, totales, `computedAt`); `points[]` normalizados de la ventana `[started_at, closed_at]` ordenados por `originTime` con `source`, `valid`, `ignition`, `speedKmh`, `headingDeg`; `geofenceEvents[]` con `geofenceKind`, `geofenceKey`, `event`, `originTime`. No contiene sobres crudos de Traccar, ni `device.id`, `position.id`, `position.deviceId`, ni `raw`.
- **Sincronización con Traccar (`DeviceTraccarSync`, delta v1.2.0):** campo aditivo `traccarSync` en `DeviceInventoryItem` (y por extensión en `DeviceDetail` y en el `device` embebido de `DeviceVerification`): `status` ∈ `registrado|pendiente|error`, `attempts` entero ≥ 0, `lastAttemptAt`, `lastSyncedAt` (UTC ISO o null), `lastError` (texto ≤ 500 o null). Se lee de `device_traccar_sync` con `LEFT JOIN`; si no hay fila se devuelve `status='pendiente'`, `attempts=0` y marcas/error null, nunca `null`. No hay endpoint nuevo ni cambio de roles; `vendedor` y `administrador` siguen recibiendo `403 FORBIDDEN`.

### Configuración y edición del administrador

- `company_settings.corralon_expected_arrival` (TIME NOT NULL DEFAULT `'20:00'`) es la **única** hora de cierre de jornada; E07 la expone como `dayCloseTime` y la usa el job diario con `APP_TIMEZONE` (`America/Mexico_City` por defecto). No se agrega una segunda columna de hora (`E07-REQ-80`).
- `company_settings.device_city_radius_km` (INTEGER NOT NULL DEFAULT 100, CHECK 1..1000) alimenta el paso 2 de verificación (`E07-REQ-61`).
- `company_settings.device_gate_phase` (TEXT NOT NULL DEFAULT `'fase_1'`, CHECK `fase_1|fase_2_plus`) alimenta la fase mostrada por la puerta (`E07-REQ-98`).
- El administrador edita la configuración por la vía existente `GET/PUT /api/v1/admin/seguimiento/parametros` de E05/E09, con dos campos aditivos (`deviceCityRadiusKm`, `deviceGatePhase`) opcionales en `PUT` que conservan el valor vigente si faltan; la auditoría sigue siendo `telemetry_settings_updated_by/at` y el texto de `corralonExpectedArrival` pasa a rotularse como hora de cierre y hora esperada del corralón. E07 solo lee.

### Códigos de error

- **Nuevos (21):** `DEVICE_NOT_FOUND` (404), `DEVICE_INACTIVE` (409), `DEVICE_UNIT_NOT_ACTIVE` (409), `DEVICE_NOT_LINKED` (409), `DEVICE_CONFIRMATION_REQUIRED` (409), `DEVICE_NO_CHANGE` (409), `DEVICE_VERIFICATION_INCOMPLETE` (409, con `fields.missing`), `DEVICE_INSTALLATION_ALREADY_SIGNED` (409), `DEVICE_REVIEW_NOT_AVAILABLE` (409), `DEVICE_REVIEW_ALREADY_SIGNED` (409), `DEVICE_REVIEWER_SAME_AS_INSTALLER` (409), `DEVICE_REVIEW_NOT_SAME_DAY` (409), `DEVICE_REVIEW_INCOMPLETE` (409), `DEVICE_PHOTO_NOT_FOUND` (404), `DEVICE_PHOTO_INVALID` (400), `DEVICE_PHOTO_TOO_LARGE` (413), `DEVICE_PHOTO_UNSUPPORTED_TYPE` (415), `DEVICE_PHOTO_LOCKED` (409), `DEVICE_ESCALATION_NOT_FOUND` (404), `DEVICE_ESCALATION_ALREADY_ACKNOWLEDGED` (409), `DEVICE_TRIP_NOT_ELIGIBLE` (409).
- **Filas rechazadas del lote:** no son errores HTTP; viajan en `rows[].reasonCode` con el catálogo `device_intake_reason_code` (`IMEI_INVALID`, `ICCID_INVALID`, `MANUAL_CAPTURE_UNCONFIRMED`, `VARIANT_NOT_MCIB0`, `VARIANT_NOT_CONFIRMED`, `LABEL_NOT_CONFIRMED`, `FIRMWARE_REQUIRED`, `SIM_STATUS_REQUIRED`, `UNIT_NOT_ACTIVE`, `UNIT_ALREADY_LINKED`, `IMEI_DUPLICATE`, `ICCID_DUPLICATE`, `DEVICE_ALREADY_ACTIVE_IN_UNIT`).
- **Reutilizados:** `VALIDATION_ERROR` (400 con `fields`), `UNAUTHORIZED` (401), `FORBIDDEN` (403), `TRIP_NOT_FOUND` (404), `INTERNAL_ERROR` (500).
- **Delta v1.2.0 (Traccar):** no agrega códigos HTTP nuevos. Los fallos de sincronización viven en `DeviceTraccarSync.lastError` (`TRACCAR_NOT_CONFIGURED`, `TRACCAR_DUPLICATE_UNIQUE_ID`, `TRACCAR_CONFLICT_UNRESOLVED` y detalles de respuesta/red acotados) y no alteran la respuesta del alta ni de las lecturas.

### Costura aditiva con E05: voltaje y firmware

El FMC130 reporta voltaje en los atributos del sobre de Traccar, pero el normalizador de E05 solo mapea `attributes.ignition`. Para no crear una segunda ingesta ni leer el panel interno de Traccar (AD-40):

1. `TelemetryEvent` (`packages/telemetry/src/traccar.ts`) suma `voltageV: number | null` y `firmware: string | null`, opcionales. `mapTraccarEnvelope` lee `attributes.power` (voltios) y `attributes.softwareVersion` (texto) si existen; si faltan, quedan `null` y **no** se cuarentena el punto. La prueba de humo de E05 contra la versión fijada de Traccar confirma el nombre exacto de los atributos (`OQ-E07-3`).
2. `normalizeAndStore` (`packages/telemetry/src/normalize.ts`) inserta `voltage_v` en `telemetry_points` (columna aditiva nullable). No cambia la llave de contenido ni la deduplicación.
3. `touchDevice` actualiza `devices.last_voltage_v`, `last_voltage_at` y `last_voltage_source='reporte'` y, si llega, `last_reported_firmware`/`last_reported_firmware_at`, con la misma regla de avance por `origin_time` que `last_seen_at`/`last_point_at` (un punto atrasado no pisa la proyección).
4. E07 lee `devices.last_voltage_*` y `devices.last_reported_firmware*` para la salud y para `lastReport` de la verificación; nunca escribe `telemetry_points`. `firmware` registrado en `devices.firmware` solo cambia por actos auditados de E07 (alta, cambio con motivo o firma de verificación); la sugerencia del reporte no pisa el registrado (`E07-REQ-21`, `E07-REQ-22`).
5. En `PUT verification/readings` y al firmar, las lecturas capturadas en sitio se guardan en `device_installations` y actualizan `devices.last_voltage_*` con `last_voltage_source='sitio'`, autor y hora (`E07-REQ-45`, `E07-REQ-62`).

### Registro automático en Traccar (delta v1.2.0, `AD-81`)

- **Alcance y autoridad:** el worker es el único que registra equipos en Traccar mediante el job `devices-traccar-sync` (`apps/worker/src/jobs/device-traccar-sync.ts`, cada 60 s bajo advisory lock local `20261224`, distinto del `20261222` de `devices-daily-line` y `analysis-reconcile`). La API del alta solo deja la intención `pendiente` en `device_traccar_sync` dentro de la transacción del lote; nunca hace HTTP a Traccar ni revierte el alta por un fallo de Traccar (`E07-REQ-113`, `E07-REQ-118`).
- **Configuración y red:** reutiliza `TRACCAR_BASE_URL`, `TRACCAR_API_TOKEN` (en `Authorization: Bearer`, nunca en URL) y `TRACCAR_TIMEOUT_MS` (default 10 000 ms), ya presentes en `infra/docker-compose.yml` para el worker y documentados en `.env.example`; el destino interno es `http://traccar:8082` por la red `internal`. No hay variables, puertos, contenedor, panel ni servicio nuevos (AD-40, `E07-REQ-115`..`E07-REQ-117`).
- **Cliente compartido:** se reutiliza `apps/worker/src/traccar.ts` (el cliente interno de E05) y se le agrega de forma aditiva `createDevice({ name, uniqueId })` que hace `POST /api/devices`; `listDevices` ya hace `GET /api/devices`. No se crea un segundo cliente ni una segunda ingesta y no se modifica el barrido de E05.
- **Selección:** lee solo `devices` con `is_active=true` cuya fila `device_traccar_sync` falte o no sea `registrado`; si a un activo le falta la fila, la crea `pendiente` y lo procesa. Los inactivos quedan fuera y jamás se borran en Traccar (`E07-REQ-124`).
- **Algoritmo por ciclo:**
  1. Toma el advisory lock; si está ocupado registra `devices_traccar_sync_skipped` y termina.
  2. Si falta `TRACCAR_BASE_URL` o `TRACCAR_API_TOKEN`, no hace llamadas HTTP; deja/actualiza los activos no registrados en `pendiente` con `lastError` que empieza por `TRACCAR_NOT_CONFIGURED` y los reintenta. El alta en Geokontrol no falla.
  3. Hace un `GET /api/devices` con Bearer y arma el índice `uniqueId → dispositivos`. Si la llamada falla por red, timeout, `429` o `5xx`, los candidatos quedan `pendiente` con el error acotado; si falla por `4xx`, quedan `error`; en ambos casos se reintentan en el siguiente ciclo.
  4. Por cada candidato: si existe exactamente un dispositivo en Traccar con `uniqueId === imei`, lo reconoce y lo marca `registrado` sin `POST` (`E07-REQ-114`, `E07-REQ-116`); si falta, hace `POST /api/devices` con `{ name: 'Localizador <IMEI>', uniqueId: '<IMEI>' }`; si `GET` devuelve más de un dispositivo con el mismo `uniqueId`, no crea ni borra y marca `error` con `TRACCAR_DUPLICATE_UNIQUE_ID` (`E07-REQ-123`).
  5. `POST 2xx` marca `registrado`, limpia `lastError` y fija `lastSyncedAt`. Un `409` o conflicto de duplicado se resuelve con una relectura de `GET /api/devices`: si el IMEI ya aparece queda `registrado`; si no, queda `error` con `TRACCAR_CONFLICT_UNRESOLVED`. Un `4xx` deja `error` con el detalle; red, timeout, `429` o `5xx` deja `pendiente`. Cada procesamiento incrementa `attempts` y fija `lastAttemptAt`; el error se trunca a 500 caracteres y nunca incluye el token. Un fallo de un equipo no cancela los demás.
- **Estados:** `registrado` = el `uniqueId` existe en Traccar (reconocido o creado); `pendiente` = sin intento, falta de configuración o fallo reintentable; `error` = Traccar rechazó la petición, conflicto sin resolver o duplicado en `GET`. `pendiente` y `error` se reintentan automáticamente cada ciclo; `registrado` no vuelve a llamar `POST`.
- **Identidad y no borrado:** la identidad es `devices.imei` = `uniqueId`; no se usa ni guarda `device.id`, `position.id` ni `position.deviceId` de Traccar. Ningún flujo ejecuta `DELETE /api/devices`; dar de baja en Geokontrol solo cambia `is_active`/`unit_id` y conserva la fila de sincronización.
- **Fila rechazada:** una fila rechazada del lote no crea `devices` ni `device_traccar_sync`, por lo que nunca entra a la selección del job ni se registra en Traccar (`E07-REQ-120`).
- **Lectura y UI:** el estado se expone sin endpoint nuevo en `traccarSync` de `GET /api/v1/devices` y `GET /api/v1/devices/:id` (`supervisor` y `dueño`); la UI actual puede ignorarlo y `E07-S5` lo muestra en inventario/ficha cuando se construya la web (`E07-REQ-121`, `E07-REQ-122`).
- **Observabilidad y pruebas:** logs JSON del worker con resumen por ciclo (`devices_traccar_sync_finished` con candidatos, creados, reconocidos, pendientes, errores y conflictos), `devices_traccar_sync_config_missing`, `devices_traccar_sync_skipped` y `devices_traccar_sync_failed`, sin secretos; el estado por localizador es consultable en base y por API. Pruebas unitarias del job con cliente simulado y pool falso (alta, existente, reintento idempotente, `409` con relectura, duplicado en `GET`, `4xx`, `5xx`/timeout, configuración ausente, inactivo omitido, lock ocupado), integración con lote aceptado/rechazado y Traccar caído/recuperado, baja sin `DELETE`, lectura por rol y migración arriba/abajo/re-arriba en `prepareDatabase`.
- **Alcance de equipos:** aplica a todos los `devices` activos, incluidos los FMC130 restantes de Fase 1 y equipos futuros como FMC003; no requiere cambios en el alta ni en la compuerta de captura FMC130/E08 y `E07-S6` (FMC003) sigue independiente (`E07-REQ-125`).

### Puerta Fase 1: regla de las tres señales

- **Cohorte Fase 1:** las primeras 10 unidades distintas ordenadas por su primer `device_links.linked_at` (empate por `id`) son la tanda estable de Fase 1. En Fase 1 el denominador de unidades reportando es la cuota 10.
- **Unidades reportando (`E07-REQ-97`, `E07-REQ-98`):** cuenta unidades de la cohorte con localizador activo vinculado y `unit_reporting.last_seen_at >= readAt - 24 h`; el resto no cuenta. Verde si `reportingUnits >= 10`; en Fase 2+ verde si la proporción contra la tanda es `>= 0.95`. Con `device_gate_phase='fase_2_plus'` y la tanda sin definir, la señal devuelve `status=rojo` y detalle «Definición de tanda Fase 2+ pendiente» (`OQ-E07-2`).
- **Continuidad (`E07-REQ-99`):** toma viajes con `status IN ('cerrado','cancelado')` de las unidades de la cohorte con `operational_date >=` la fecha local del primer vínculo de la cohorte; lee `trip_verdicts` sin recalcular. `excluido` sale del denominador (`excludedTrips`); sin fila de veredicto o `incompleto` cuentan como no completos (`missingVerdictTrips`, `incompleteTrips`). Devuelve conteo y proporción `completeTrips / nonExcludedTrips`; verde solo si `nonExcludedTrips > 0` y `completeTrips === nonExcludedTrips`. Umbral no se redefine; la regla es la confirmada el 2026-12-17.
- **Defectos de instalación (`E07-REQ-78`, `E07-REQ-100`):** `reviewedUnits` son unidades de la cohorte con revisión del mismo día firmada; `correctedUnits` son las que tienen al menos un defecto `phase='revision_dia'` en estado `corregido`. La proporción es `correctedUnits / reviewedUnits` y el umbral es `<= 0.10` (`<= 1 de 10`); verde solo si `reviewedUnits > 0` y la proporción cumple. Los defectos `posterior` no cuentan.
- **Apertura (`E07-REQ-101`, `E07-REQ-102`):** `gateOpen` es verdadero solo si las tres señales están en verde. `GET /gate` solo lee `unit_reporting`, `trip_verdicts`, `device_reviews` y configuración; no escribe umbrales ni datos de E05.
- **Nota de fase:** el cambio de `device_gate_phase` es configuración administrativa; Fase 1 está operativa por defecto y Fase 2+ no se activa hasta cerrar `OQ-E07-2`.

### Fixture de traza real para E08

- **Elegibilidad:** `trips.status = 'cerrado'` y `trip_verdicts.verdict = 'completo'`; `GET /gate/eligible-trips` los lista con `exported`/`exportCount`. Un viaje abierto o sin veredicto completo devuelve `409 DEVICE_TRIP_NOT_ELIGIBLE`.
- **Exportación:** `POST /api/v1/devices/gate/fixtures` arma `DeviceFixtureV1` con `schema='geokontrol.trace-fixture'`, `schemaVersion=1`, `exportedAt`, `trip` (incluye unidad, relojes, cierre, veredicto, paradas y pedidos), `plannedRoute` vigente (de `trip_planned_routes.is_current`), `points` normalizados de `telemetry_points` en `[started_at, closed_at]` ordenados por `origin_time` (los puntos del localizador con `source='localizador'`; si existen puntos del teléfono se incluyen con su `source` para que E08 reproduzca la preferencia de E05) y `geofenceEvents` del viaje. No hay sobres crudos de Traccar ni ids internos de Traccar (`E07-REQ-105`, `E07-REQ-112`).
- **Descarga y registro:** el mismo `POST` inserta una fila en `device_fixture_exports` con `trip_id`, `unit_id`, `route_version_id`, `schema_name`, `schema_version`, `filename`, `sha256`, `byte_size`, `content`, `exported_by`, `exported_at` y `gate_open_at_export`, y responde el archivo con `Content-Disposition: attachment; filename="traza-real-V<tripNumber>-v1.json"`, `X-Geokontrol-Export-Id` y `X-Geokontrol-Sha256` (`E07-REQ-107`, `E07-REQ-109`).
- **Política:** se permite exportar con la puerta abierta o cerrada si hay viaje elegible; reexportar el mismo viaje crea una fila nueva y conserva las anteriores; `gateOpenAtExport` documenta el estado de la puerta al exportar (`E07-REQ-103`, `E07-REQ-104`, `E07-REQ-111`). Las lecturas son solo `SELECT`; no se modifica telemetría, ruta planeada ni veredicto (`E07-REQ-108`, `INV-10`, `INV-17`).
- **Consumo de E08:** el operador guarda el archivo descargado en `packages/analysis/test/fixtures/e07/traza-real-V<tripNumber>-v1.json`. E08 lo lee como fixture de aceptación de punta a punta además de sus dobles; sin este archivo `E08-S1` puede construirse pero no pasa a `done` y `E08` no se cierra. E08 no cambia API ni DTOs.

## Data schema and migrations

Tres migraciones `dbmate` reversibles con `SET lock_timeout = '5s'`, posteriores a `202612170001_analysis_trip_summaries.sql`; no se edita ninguna migración aplicada, no hay columna de empresa (`AD-1`), no hay PostGIS (`AD-10`) y no se escribe `telemetry_points`/`trips`/`trip_planned_routes`/`trip_verdicts` desde E07 (`INV-10`, `INV-17`). La tercera (`202612240001`) es el delta v1.2.0 de sincronización con Traccar y solo crea una tabla aditiva propia de E07.

### `202612170002_dispositivos_devices.sql`

**`telemetry_points` (alteración aditiva, AD-71):**

- `voltage_v NUMERIC(5,2) NULL CHECK (voltage_v IS NULL OR voltage_v BETWEEN 0 AND 60)`. La escritura la hace el normalizador de E05 al mapear `attributes.power`; E07 solo lee. No cambia la PK, la partición ni los triggers de inmutabilidad.

**`devices` (columnas aditivas, AD-41; no se renombra ni cambia tipo/nulabilidad de `imei`, `unit_id`, `is_active`, `last_seen_at`, `last_point_at`):**

- Identidad y SIM: `iccid TEXT`, `variant TEXT` con `CHECK (variant IS NULL OR variant='MCIB0')`, `sim_status TEXT` (`activa|sin_datos|suspendida`), `sim_status_updated_by UUID REFERENCES users(id)`, `sim_status_updated_at TIMESTAMPTZ`.
- Firmware registrado y sugerencia del reporte: `firmware TEXT`, `firmware_recorded_by UUID REFERENCES users(id)`, `firmware_recorded_at TIMESTAMPTZ`, `last_reported_firmware TEXT`, `last_reported_firmware_at TIMESTAMPTZ`.
- Salud proyectada: `last_voltage_v NUMERIC(5,2)` (`0..60`), `last_voltage_at TIMESTAMPTZ`, `last_voltage_source TEXT` (`reporte|sitio`).
- Captura y registro: `imei_capture_source TEXT` (`escaneo|manual`), `iccid_capture_source TEXT` (`escaneo|manual`), `manual_exception BOOLEAN NOT NULL DEFAULT false`, `manual_exception_confirmed_at TIMESTAMPTZ`, `label_confirmed BOOLEAN NOT NULL DEFAULT false`, `registered_by UUID REFERENCES users(id)`.
- Baja lógica: `deactivated_by UUID REFERENCES users(id)`, `deactivated_at TIMESTAMPTZ`.
- Constraints: `devices_variant_ck`, `devices_sim_status_ck`, `devices_last_voltage_ck`, `devices_last_voltage_source_ck`, `devices_capture_source_ck`, `devices_manual_exception_coherent` (la marca de excepción coincide con al menos un origen manual; los equipos legados sin origen la cumplen por `false`/`NULL`). Índice único parcial `devices_iccid_uidx ON devices (iccid) WHERE iccid IS NOT NULL`.
- **Regla de compatibilidad:** no se agrega índice único de unidad sobre `devices`. El comentario original de E05 admite varios equipos activos apuntando a una unidad (repuesto/legado) y la suite E05 inserta dos activos en la misma unidad para `ingest/status`. La regla de «un solo localizador vigente por unidad» se enforcementa en `device_links` (índice parcial por `unit_id` donde `unlinked_at IS NULL`) y la API mantiene `devices.unit_id` como proyección del vínculo vigente en todas sus escrituras.

**`company_settings` (columnas aditivas, AD-76):**

- `device_city_radius_km INTEGER NOT NULL DEFAULT 100 CHECK (device_city_radius_km BETWEEN 1 AND 1000)`.
- `device_gate_phase TEXT NOT NULL DEFAULT 'fase_1' CHECK (device_gate_phase IN ('fase_1','fase_2_plus'))`.
- Se reutiliza `corralon_expected_arrival` como hora de cierre; no se agrega una segunda hora. La auditoría es el par `telemetry_settings_updated_by/at` existente; E07 no escribe estas columnas.

### `202612170003_dispositivos_operations.sql`

**Alta por lote:**

- `device_intake_batches(id, created_by, created_at, row_count, accepted_count, rejected_count, existing_count)` con `CHECK` de suma coherente.
- `device_intake_rows(id, batch_id FK ON DELETE CASCADE, row_index, imei, iccid, imei_capture_source, iccid_capture_source, manual_confirmed, variant_confirmed, label_confirmed, firmware, sim_status, unit_id FK units, status, reason_code, reason_text, device_id FK devices, created_at)`, `UNIQUE (batch_id, row_index)`, `CHECK` de motivo obligatorio en rechazadas y de excepción manual coherente. Ambas tablas con trigger append-only.

**Vínculo e historial:**

- `device_links(id, device_id FK devices, unit_id FK units, linked_at, linked_by FK users, unlinked_at, unlinked_by FK users, close_reason, replaced_device_id FK devices, replaced_by_device_id FK devices)` con `CHECK` de cierre coherente. Índices únicos parciales `device_links_active_unit_uidx(unit_id) WHERE unlinked_at IS NULL` y `device_links_active_device_uidx(device_id) WHERE unlinked_at IS NULL`; índices de historial por dispositivo y unidad. Trigger `device_links_guard` impide `DELETE` y exige que solo se cierre el vínculo vigente; un vínculo cerrado es inmutable.
- `device_firmware_changes(id, device_id, previous_firmware, new_firmware, reason, actor_id, changed_at)` y `device_sim_changes(id, device_id, previous_sim_status, new_sim_status, actor_id, changed_at)`, con `CHECK` de cambio distinto y triggers append-only.

**Verificación, revisión y defectos:**

- `device_installations(id, device_id UNIQUE FK devices, unit_id FK units, started_at, started_by FK users, voltage_off_v, voltage_on_v, voltage_off_source, voltage_on_source, firmware, firmware_source, readings_recorded_by/at, step_evaluation JSONB, signed_by FK users, signer_name, signed_at, local_date, updated_at)` con `CHECK device_installations_sign_coherent` (si `signed_at` no es nulo deben estar todos los campos de firma, lecturas, firmware y `step_evaluation`). Trigger `device_installations_guard`: una instalación firmada es inmutable; en borrador no cambia `device_id` ni `unit_id`.
- `device_reviews(id, installation_id UNIQUE FK device_installations, device_id FK devices, reviewed_by_name, recorded_by FK users, result, review_snapshot JSONB, signed_at, local_date, created_at)`. Trigger `device_reviews_validate` (antes de insertar): la instalación debe estar firmada, mismo `device_id`, `local_date` igual a la instalación y `lower(btrim(reviewed_by_name)) <> lower(btrim(signer_name))`. Trigger append-only: una revisión firmada no se modifica ni se borra.
- `device_review_defects(id, installation_id FK, review_id FK, phase revision_dia|posterior, description, correction, status sin_corregir|corregido, recorded_by/at, corrected_by/at)` con `CHECK` de corrección coherente y `CHECK` de fase/revisión (`revision_dia` exige `review_id`; `posterior` lo exige nulo). Trigger append-only. Solo los `revision_dia` `corregido` cuentan para la señal de defectos de la puerta.

**Fotos:**

- `device_installation_photos(id, device_id FK devices, unit_id FK units, installation_id NOT NULL FK device_installations, kind montaje|fusible, media_type jpeg|png|webp, byte_size 1..10485760, sha256 BYTEA 32, content BYTEA, uploaded_by FK users, uploaded_at, locked_at)`, `UNIQUE (device_id, kind)` y `CHECK (octet_length(content)=byte_size)`. Trigger `device_installation_photos_guard_locked`: con `locked_at` no nulo se rechaza `UPDATE` y `DELETE`; el reemplazo previo a la firma sobrescribe la fila.

**Línea diaria y escalamientos:**

- `device_daily_lines(close_date PK, closed_at, window_start, timezone, close_time, generated_at, item_count, escalated_count)` con `CHECK window_start = closed_at - interval '24 hours'` y `escalated_count <= item_count`; trigger append-only (sin `UPDATE`/`DELETE`).
- `device_daily_line_escalations(id, device_id FK, unit_id FK, close_date FK device_daily_lines, previous_close_date, imei, unit_code, unit_plate, status pendiente|atendido, created_at, acknowledged_by FK users, acknowledged_at)` con `UNIQUE (device_id, close_date)`, `CHECK previous_close_date = close_date - 1` y `CHECK` de coherencia del acuse. Trigger `device_daily_line_escalations_guard`: no borra y solo permite `pendiente → atendido` con autor y hora, sin tocar la instantánea del aviso.
- `device_daily_line_items(id, close_date FK device_daily_lines, device_id FK, unit_id FK, imei, unit_code, unit_plate, last_seen_at, last_seen_age_seconds, never_reported, escalated)` con `UNIQUE (close_date, device_id)`, `CHECK` de coherencia nunca reportado/edad y trigger append-only.

**Exportaciones del fixture:**

- `device_fixture_exports(id, trip_id FK trips, unit_id FK units, route_version_id FK trip_planned_routes, schema_name, schema_version CHECK = 1, filename, sha256 BYTEA 32, byte_size, content JSONB, exported_by FK users, exported_at, gate_open_at_export)` con índices por viaje y fecha y trigger append-only. Cada reexportación es una fila nueva.

### `202612240001_dispositivos_traccar_sync.sql` (delta v1.2.0, `AD-81`)

**`device_traccar_sync` (tabla aditiva de E07, una fila por localizador):**

- `device_id UUID PRIMARY KEY REFERENCES devices(id)`; `status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('registrado','pendiente','error'))`; `attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0)`; `last_attempt_at TIMESTAMPTZ`; `last_synced_at TIMESTAMPTZ`; `last_error TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 500)`; `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`; `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`.
- No guarda el identificador numérico de Traccar (`device.id`/`position.deviceId`): la identidad es `devices.imei` = `uniqueId`. No lleva columna de empresa (`AD-1`, `INV-15`).
- Índice parcial `device_traccar_sync_pending_idx ON device_traccar_sync (status, device_id) WHERE status IN ('pendiente','error')` para la selección del job.
- Backfill: `INSERT INTO device_traccar_sync (device_id, status) SELECT id, 'pendiente' FROM devices ON CONFLICT (device_id) DO NOTHING;` para que los localizadores existentes (incluidos los FMC130 restantes de Fase 1) entren al reintento automático. El job solo procesa activos; los inactivos quedan sin alta en Traccar.
- `-- migrate:down` elimina el índice y la tabla en orden inverso; no toca tablas de E05, E02 ni E09 ni pierde datos de otras épicas.

**Reversibilidad:** `-- migrate:down` de la primera migración elimina las columnas, constraints e índice en orden inverso (dejando `telemetry_points` y `devices` como estaban); la segunda elimina triggers, funciones, tablas e índices en orden inverso sin tocar tablas de otras épicas; la tercera elimina `device_traccar_sync` y su índice. Las pruebas de integración aplican todas las migraciones arriba, abajo y arriba de nuevo (`apps/api/test/support/index.ts#prepareDatabase`, incluida `202612240001_dispositivos_traccar_sync.sql`).

## Component and state flows

### Módulo y frontera

- `apps/api/src/dispositivos/` concentra el módulo HTTP y dominio (`routes.ts`, `inventory.ts`, `intake.ts`, `links.ts`, `verification.ts`, `photos.ts`, `daily-line.ts`, `gate.ts`, `fixture.ts`, `settings.ts`); `packages/core` contiene schemas Zod, enums y constantes; `apps/worker` suma `jobs/device-daily-line.ts` y, en el delta v1.2.0, `jobs/device-traccar-sync.ts`; `apps/web` agrega `pages/dispositivos/`.
- E07 no crea un segundo cliente de Traccar: el delta v1.2.0 reutiliza el cliente interno del worker (`apps/worker/src/traccar.ts`, el mismo del sweep de E05) y le agrega `createDevice` de forma aditiva (`AD-40`, `AD-81`). E07 no llama OSRM (`INV-11`) y no escribe tablas operativas de E05/E02/E09.
- Todo acto manual usa `request.authUser` de la sesión opaca y hora del servidor; ningún autor se acepta del cuerpo.

### Alta por lote (secuencia)

1. El supervisor envía `rows[]` (1..100) con IMEI/ICCID, origen por campo, confirmación manual, `variantConfirmed`, `labelConfirmed`, firmware, estado de SIM y unidad opcional.
2. La API abre una transacción, carga unidades activas/colegios y crea la cabecera; por cada fila abre un `SAVEPOINT` y valida en orden: formato IMEI/ICCID, confirmación manual si origen manual, variante MCIB0, confirmación de etiqueta, firmware, estado de SIM, unidad activa, duplicados/existente.
3. Para fila válida: crea `devices` con `iccid`, `variant='MCIB0'`, `firmware`, `sim_status`, fuentes de captura, `manual_exception`, `label_confirmed`, `registered_by/at`; inserta fila inicial en `device_firmware_changes` (motivo `Alta por lote`) y `device_sim_changes`; si trae unidad crea `device_links` vigente y fija `devices.unit_id`; si la unidad ya tiene vínculo vigente rechaza la fila con `UNIT_ALREADY_LINKED` (para reemplazo existe el flujo explícito de repuesto).
4. Para duplicado: IMEI existente activo con la misma `unit_id` (incluida refacción nula) devuelve `existente` con `DEVICE_ALREADY_ACTIVE_IN_UNIT` sin crear; en cualquier otro caso `IMEI_DUPLICATE`; ICCID ya asignado a otro equipo `ICCID_DUPLICATE`. Si la inserción choca con un índice único por carrera, el savepoint se revierte y la fila se clasifica como duplicado/existente.
5. Se insertan todas las filas de resultado y la cabecera con conteos; las filas rechazadas nunca crean `devices`, no crean vínculo, no crean `device_traccar_sync` y no habilitan verificación (`E07-REQ-25`..`E07-REQ-30`, `E07-REQ-120`). La respuesta 200 devuelve el lote parcial; el frontend conserva las rechazadas para corregir.
6. Para cada fila aceptada, la misma transacción inserta `device_traccar_sync (device_id, status='pendiente', attempts=0)`; no hace ninguna llamada HTTP a Traccar ni lee `TRACCAR_*` en la API. Si Traccar no está disponible o falta configuración, el lote y el dispositivo activo quedan creados y el job los registrará o reintentará (`E07-REQ-113`, `E07-REQ-118`, `E07-REQ-119`).

### Registro automático en Traccar (secuencia del job `devices-traccar-sync`)

1. **Job cada 60 s:** `apps/worker/src/index.ts` invoca `runDevicesTraccarSync` en el arranque y cada 60 s; toma `pg_try_advisory_lock(20261224)` con `withAdvisoryLock`. Si está ocupado, registra `devices_traccar_sync_skipped` y no hace nada.
2. **Configuración:** obtiene `TRACCAR_BASE_URL` y `TRACCAR_API_TOKEN` del entorno (mismas variables del worker); si falta alguna, no hace HTTP y deja los activos no registrados en `pendiente` con `last_error` de `TRACCAR_NOT_CONFIGURED`, sin afectar el alta ni el proceso.
3. **Selección:** `SELECT` sobre `devices` activos (`is_active=true`) con `LEFT JOIN device_traccar_sync`; candidatos con fila ausente o `status <> 'registrado'`. Para un activo sin fila, crea `pendiente` (`ON CONFLICT DO NOTHING`); nunca selecciona inactivos.
4. **Sincronización:** `GET /api/devices` con Bearer y timeout; índice por `uniqueId`. Por cada candidato:
   - existe una sola coincidencia `uniqueId === imei` → `UPDATE device_traccar_sync SET status='registrado', attempts=attempts+1, last_attempt_at=now, last_synced_at=now, last_error=NULL, updated_at=now`;
   - no existe → `POST /api/devices` con `{ name: 'Localizador <IMEI>', uniqueId: '<IMEI>' }`; `2xx` → igual que el anterior; `409`/duplicado → relectura de `GET /api/devices` y si aparece marca `registrado`, si no `error` con `TRACCAR_CONFLICT_UNRESOLVED`;
   - más de una coincidencia en `GET` → no crea ni borra, marca `error` con `TRACCAR_DUPLICATE_UNIQUE_ID`;
   - error de transporte/timeout/`429`/`5xx` → `pendiente`; `4xx` → `error`; en todos los fallos incrementa `attempts`, fija `last_attempt_at` y guarda `last_error` acotado a 500 caracteres.
5. **Cierre del ciclo:** registra `devices_traccar_sync_finished` con conteos; no ejecuta `DELETE` ni llama a E05/E02/E08; `attempts` y `last_error` quedan visibles en `traccarSync` y en base. Los inactivos conservan su estado y nunca se borran en Traccar (`E07-REQ-124`).

### Vínculo, reasignación, repuesto y baja

- **Vincular sin conflicto:** `devices.is_active=true`, `unit.is_active=true`, sin vínculo vigente en unidad ni en dispositivo; inserta `device_links` abierto con `linked_by/at` y fija `devices.unit_id`.
- **Reasignación:** si el dispositivo tiene vínculo vigente en otra unidad y/o la unidad destino ya tiene vínculo vigente, `confirm=true` es obligatorio; en una transacción con bloqueo `FOR UPDATE` sobre los `devices` y vínculos implicados, cierra el vínculo fuente con `close_reason='reasignacion'` y el vínculo desplazado de la unidad destino con `close_reason='repuesto'` y `replaced_by_device_id`, inserta el nuevo vínculo (con `replaced_device_id` si desplazó) y actualiza `devices.unit_id` de todos los afectados (los desplazados quedan como refacción activa).
- **Repuesto:** `POST /:id/replace` con `replacementDeviceId` activo y sin vínculo; valida que `:id` sea el vigente de la unidad y que el repuesto no sea el mismo; cierra el vínculo anterior con `close_reason='repuesto'`, `replaced_by_device_id=replacement`, inserta el nuevo con `replaced_device_id=old`, copia unidad, autor y hora; la telemetría histórica conserva `device_id` de procedencia y la unidad como sujeto (`AD-2`, `INV-1`, `INV-17`).
- **Baja de vínculo:** `unlinked_at/by`, `close_reason='baja_vinculo'`, `devices.unit_id=NULL`; el localizador queda como refacción activa.
- **Baja de localizador:** cierra vínculo con `baja_localizador`, marca `is_active=false`, `deactivated_by/at`, `unit_id=NULL`; su evidencia y verificación se conservan; no puede vincularse ni verificarse. E05 deja de resolver sus puntos por `is_active=false` y no se toca ningún punto histórico.
- **Historial:** cada cambio deja una fila en `device_links`; la API construye `linksHistory` con `unit`, autor y hora de apertura y cierre. En ningún flujo se ejecuta `UPDATE`/`DELETE` sobre `telemetry_points`, `trips` o `trip_verdicts`.

### Salud y refresco

- `GET /devices` y `GET /devices/:id` leen en una transacción `REPEATABLE READ READ ONLY`: `devices` y sus columnas aditivas, `units`, `unit_reporting` de E05, último punto de cada `device_id` en `telemetry_points` (para `ignition`/`speedKmh`, usando `telemetry_points_device_time_idx`), verificación firmada y metadatos de fotos. Calculan `ageSeconds` contra `serverTime` del servidor.
- La UI consulta al abrir, refresca cada 45 s mientras `document.visibilityState === 'visible'`, pausa al ocultarse y relee al volver; `Actualizar ahora`/`Reintentar` repiten el mismo `GET`. No hay SSE nuevo ni escritura de salud (`E07-REQ-52`, `E07-REQ-55`).
- Si falta un valor, la API devuelve `null` (nunca cero); la UI muestra «sin dato». Si `unit_reporting` no tiene fila para la unidad, `unitReporting=null` y la UI muestra «sin dato».

### Verificación en sitio y revisión

1. **Inicio y borrador:** `POST /verification/start` verifica localizador activo y vínculo a unidad activa; crea `device_installations` con `started_at=now()` y `started_by` de sesión (o devuelve el borrador/firma existente). Lecturas y fotos pueden crear el borrador implícitamente si no existe.
2. **Evaluación determinista (backend, cada lectura y al firmar):**
   - **Paso 1:** `devices.last_seen_at` existe y `now - last_seen_at < 120 s` (hora del servidor). Fallo: causa «No aparece en Traccar: APN o puerto mal; SIM sin datos.».
   - **Paso 2:** último punto del `device_id` con `valid=true` (coordenadas de `telemetry_points`), distancia Haversine al centro `company_settings.dist_center_lat/lng` `<= device_city_radius_km * 1000` (radio por defecto 100 km); sin centro o sin fix falla. Sin fix: causa «Aparece sin fix: montaje bajo metal o antena tapada.»; fuera de radio muestra distancia medida.
   - **Paso 3:** borrador con `voltage_off_v` y `voltage_on_v` no nulos, cada uno en `[11.5,14.5]` o `[23,28]`; ambos con fuente `reporte|sitio`; firmware no vacío. Si falta lectura: `fallido` o `pendiente`; si vale 0: causa «Voltaje en 0: masa mala.»; fuera de rango muestra la lectura medida.
   - **Paso 4:** en `telemetry_points` del `device_id` con `source='localizador'`, los dos últimos puntos con `ignition` no nulo difieren y el `origin_time` del cambio es `>= started_at` del borrador. Fallo: causa «Ignición invertida: ramal equivocado.».
   - **Paso 5:** existe punto aceptado del `device_id` con `unit_id` igual a la unidad vinculada, `origin_time` dentro de la jornada local de hoy y a `<= 300 s` del reloj del servidor (hora UTC); se verifica con la misma condición de jornada de E05. Fallo por reloj: «Hora corrida: zona horaria local en el equipo.» o «Puntos duplicados: no es del equipo: revisar la llave de ingesta.».
   - Cada paso devuelve `aprobado|fallido|pendiente`, `measured`, `probableCause` y `message`; el orden es fijo 1..5 (`E07-REQ-58`..`E07-REQ-66`).
3. **Lecturas y firmware:** `PUT readings` guarda en el borrador `voltage_off_v/on_v`, fuentes, `firmware`, `firmware_source`, `readings_recorded_by/at` y actualiza `devices.last_voltage_*` con `source='sitio'`; no modifica `telemetry_points`. `Leer del último reporte` llena en la UI desde `lastReport` (proyección E05 `last_voltage_v`/`last_reported_firmware`) y el envío se guarda con fuente `reporte`.
4. **Fotos:** `PUT /photos/:kind` valida `Content-Type`, firma mágica JPEG/PNG/WebP y tamaño `<= 10485760`; inserta/actualiza `device_installation_photos` con `sha256`, `byte_size`, `content`, `uploaded_by/at`; la descarga es `GET` autenticado. Antes de firmar se permite reemplazar; al firmar se fija `installation_id` y `locked_at=now()`.
5. **Firma de instalación:** el backend reevalúa los cinco pasos con `now` del servidor; exige los cinco `aprobado`, las dos fotos (`montaje` y `fusible`), firmware y ambas lecturas. Si falta algo responde `409 DEVICE_VERIFICATION_INCOMPLETE` con `fields.missing` (p. ej. `paso_3`, `foto_fusible`). Al firmar: `signed_by=sesión`, `signer_name=users.full_name`, `signed_at=now`, `local_date` en `APP_TIMEZONE`, `step_evaluation` congelado; bloquea fotos; si `firmware` capturado difiere de `devices.firmware`, actualiza el registrado e inserta auditoría con motivo «Verificación en sitio». La firma no se puede repetir (`DEVICE_INSTALLATION_ALREADY_SIGNED`).
6. **Revisión del mismo día:** exige instalación firmada sin revisión y que la fecha local del servidor al firmar sea igual a `installation.local_date`. `reviewedByName` se captura y se compara normalizado contra `signer_name`; el usuario de sesión queda en `recorded_by`. `result='sin_defectos'` exige lista de defectos vacía; `result='con_defectos'` exige al menos un defecto; cualquier defecto `sin_corregir` impide firmar (`DEVICE_REVIEW_INCOMPLETE`). Los defectos `revision_dia` se insertan con `recorded_by/at` y, si están `corregido`, `correction`, `corrected_by/at`. El `review_snapshot` guarda última conexión, voltaje, ignición encendida/apagada y velocidad km/h mostrados al revisor. La revisión firmada y sus defectos son inmutables; correcciones posteriores son filas `posterior`.
7. **Estados derivados:** sin firma de instalación `sin_verificar`; instalación firmada sin revisión `pendiente_revision`; revisión firmada `verificada`. Un paso fallido impide firmar y se muestra en la evaluación; un defecto sin corregir bloquea la firma y no crea estado firmado.

### Fotos: subida, lectura y bloqueo

1. El navegador envía el `Blob` crudo con `Content-Type` a `PUT /api/v1/devices/:id/photos/:kind`; la ruta declara `bodyLimit: 10485760` y el manejador de errores traduce `413` a `DEVICE_PHOTO_TOO_LARGE` y `415` a `DEVICE_PHOTO_UNSUPPORTED_TYPE`, igual que el patrón de E04.
2. La API valida tamaño, tipo declarado, firma mágica y calcula `sha256`; exige localizador activo vinculado a unidad activa y borrador de instalación; en transacción guarda/actualiza la fila y devuelve metadatos sin bytes.
3. `GET` devuelve bytes con cabeceras de no caché y `nosniff`; solo `supervisor` y `dueño`; nunca URL pública. Tras `locked_at`, reemplazar o borrar responde `409 DEVICE_PHOTO_LOCKED`; no existe endpoint `DELETE` para fotos firmadas.

### Línea diaria, escalamiento y tablero

1. **Job `devices-daily-line`** (`apps/worker`, cada 60 s): toma el advisory lock local `20261222`; lee `APP_TIMEZONE`, `company_settings.corralon_expected_arrival` y la fecha/hora local. Calcula la fecha de ayer y hoy; genera la línea de ayer si no existe y la de hoy cuando la hora local ya pasó `close_time`. Para cada `close_date` candidata abre transacción y ejecuta `INSERT ... ON CONFLICT (close_date) DO NOTHING`; si insertó la cabecera, calcula `closed_at` (fecha local + `close_time` en la zona de aplicación convertida a UTC), `window_start=closed_at - 24 h`, y selecciona localizadores `is_active` con `unit_id` a `units.is_active`, excluyendo refacciones; por cada uno busca el último punto aceptado de `telemetry_points` con `device_id` y `origin_time <= closed_at`: si no existe o es anterior a `window_start`, entra como sin reporte (`never_reported=true` si no hay punto alguno, edad nula; si hay anterior, edad = `closed_at - last_seen_at` en segundos). Inserta ítems con instantáneas de unidad/IMEI; inserta escalamientos para los `device_id` presentes en los ítems de `close_date - 1` y marca `escalated=true`; actualiza `item_count`/`escalated_count` en la cabecera dentro de la misma transacción.
2. **Idempotencia y snapshot:** `close_date` es PK; una línea existente no se actualiza ni recalcula. Un fallo a mitad revierte la transacción completa; el siguiente ciclo reintenta. Un punto atrasado posterior no reescribe la fotografía (`E07-REQ-86`, `OQ-E07-1`).
3. **Lectura:** `GET /daily-line` sin fecha devuelve la última línea generada o, si no hay ninguna, `state=no_generada` para hoy con `scheduledCloseAt`; con fecha válida no futura devuelve la línea o `state=no_generada` con `hasAnyLine`/`latestCloseDate`. La línea vacía es `state=generada`, `empty=true`, `itemCount=0`; nunca se confunde con ausencia de línea (`E07-REQ-84`, `E07-REQ-86`, `E07-REQ-87`).
4. **Escalamiento y acuse:** el segundo día consecutivo crea una fila en `device_daily_line_escalations` con `previous_close_date=close_date-1` y `status=pendiente`; la reincidencia al día siguiente crea otra fila para el nuevo `close_date` aunque la anterior esté `atendido`. `GET /escalations` lo consultan supervisor y dueño; `POST /escalations/:id/ack` solo supervisor pasa a `atendido` con `acknowledged_by/at`; el dueño nunca acusa. No hay SMS, correo ni push (`D-8`, `E07-REQ-90`).
5. **Tablero `/monitoreo`:** consume `GET /api/v1/devices/board-summary` al abrir, al recuperar foco y cada 60 s mientras la pestaña está visible; muestra tarjeta compacta de la línea más reciente (hasta 5 filas y enlace a la línea completa) y franja `alert-banner-warn` de escalamientos pendientes (botón de acuse solo supervisor; dueño solo lectura). No se crea un SSE nuevo ni se toca el flujo SSE de E05 (`E07-REQ-83`, `E07-REQ-89`, `E07-REQ-93`).

### Puerta Fase 1 y fixture

1. **Semáforo:** `GET /gate` recalcula las tres señales en el momento de la lectura (no es un snapshot persistido; es de solo lectura) usando la cohorte Fase 1 estable de 10 unidades, `unit_reporting`, `trip_verdicts` y `device_reviews`. Devuelve `phase`, `gateOpen`, señales con `status`, `ratio`, umbrales y detalle, `capture` con estado `pendiente|exportada`, `exportCount` y `lastExport`, y `settings`. La UI no calcula umbrales ni estado; no hay controles de edición en la vista (`E07-REQ-96`..`E07-REQ-102`).
2. **Exportación:** `POST /gate/fixtures` toma `tripId`, verifica `trips.status='cerrado'` y `trip_verdicts.verdict='completo'` (si no, `409 DEVICE_TRIP_NOT_ELIGIBLE`), lee en transacción de solo lectura viaje, unidad, paradas, pedidos, `trip_planned_routes` vigente, puntos de `telemetry_points` en `[started_at, closed_at]` y `geofence_events` del viaje, arma `DeviceFixtureV1`, lo serializa de forma determinista (JSON con orden de claves fijo), calcula `sha256` y `byte_size`, inserta la fila de exportación con autor/hora/`gate_open_at_export`, y responde el archivo con cabeceras de descarga y huella. No escribe ninguna tabla fuente.
3. **Reexportación y estado:** cada exportación crea una fila nueva; `GET /gate` muestra `capture.status='exportada'` si existe al menos una y la última exportación; `GET /gate/eligible-trips` marca `exported` y `exportCount` por viaje. El archivo descargado se guarda en `packages/analysis/test/fixtures/e07/` con el nombre sugerido y es la compuerta dura de E08.

## AI and probabilistic boundaries

No aplica. E07 es administración determinista de dispositivos, verificación en sitio con reglas fijas de la hoja, salud de lecturas de E05 y una puerta de señales calculadas. No usa modelos generativos, inferencia probabilística ni hardware embebido. Las decisiones de negocio cerradas (umbrales, radios, ventanas) se prueban con dobles y con el fixture real de E08.

## Requirement coverage 125/125

Cobertura: `125/125` requisitos `E07-REQ-01`..`E07-REQ-125`, `3/3` mediciones `OKR-3` (`E07-REQ-54`, `E07-REQ-95`, `E07-REQ-97`) y `4/4` invariantes vinculantes (`INV-1`, `INV-2`, `INV-15`, `INV-17`). Los anclajes exactos por endpoint, tabla y decisión están en [contract.yaml](contract.yaml) (`requirements` y `requirements_anchor_map`). `E07-S6` (FMC003) queda planificada y sin requisitos asignados en esta versión.

| Requisitos | Historia dueña | Anclaje principal en este diseño |
|---|---|---|
| `E07-REQ-01`..`07` | S1..S4 | `roles`, `web_guard`, `permissions_enforcement`, `GET /devices`; sin columna de empresa (`AD-1`, `INV-15`) |
| `E07-REQ-08`..`11` | S1, S2, S3 | `GET /devices`/`/:id`, `device_links`, lectura de `unit_reporting` y `telemetry_points`; costura aditiva E05 (`AD-71`) |
| `E07-REQ-12`..`30` | S1 | `POST /intake-batches`, `device_intake_*`, validaciones y lote parcial (AD-73) |
| `E07-REQ-31`..`40` | S1 | `link`/`replace`/`unlink`/`deactivate`, `device_links` con unicidad parcial e historial (AD-72, AD-2, INV-1, INV-17) |
| `E07-REQ-41`..`56` | S2 | `DeviceInventoryItem`/`DeviceHealth`, `serverTime`, `unit_reporting`, `last_voltage_*`, refresco 45 s sin SSE; proyección E05 (`AD-71`, `AD-70`) |
| `E07-REQ-57`..`67` | S2 | `start`, `readings`, `GET verification`, `sign`, evaluación de cinco pasos y causas (AD-74) |
| `E07-REQ-68`..`78` | S2 | `device_installation_photos`, `PUT/GET photos`, `device_installations`, `device_reviews`, `device_review_defects`, `sign`/`review`/`corrections` (AD-74, AD-75) |
| `E07-REQ-79`..`95` | S3 | `devices-daily-line`, `daily-line`, `escalations`, `ack`, `board-summary`, snapshot inmutable y reincidencia (AD-76, AD-77) |
| `E07-REQ-96`..`112` | S4 | `GET /gate`, `eligible-trips`, `POST /gate/fixtures`, `device_fixture_exports`, `DeviceFixtureV1` v1 (AD-78, AD-79) |
| `E07-REQ-113`..`125` | S5 | `POST /intake-batches` crea `device_traccar_sync` pendiente por fila aceptada; `devices-traccar-sync` (lock `20261224`), `GET/POST /api/devices` con Bearer, tabla `device_traccar_sync`, `DeviceTraccarSync` en `GET /devices` y `/:id`, `deactivate` sin `DELETE` (AD-81); E07-S6 independiente |
| `INV-1`, `INV-2`, `INV-15`, `INV-17` | S1, S2, S4, S5 | `source` y `device_id` conservados; `origin_time` UTC; sin `empresa_id`; E07 nunca escribe `telemetry_points` ni fuentes del fixture; la sincronización con Traccar no toca E05/E02/E09 |
| `OKR-3 / KR-3.1`, `KR-3.2` | S2, S3, S4 | `unit_reporting` leído en inventario y puerta; línea diaria como vigilancia; sin recalcular métricas de E05 (`E07-REQ-54`, `E07-REQ-95`, `E07-REQ-97`) |

## Invariants and decisions

### AD-70 — `devices` se amplía de forma aditiva y E07 posee sus propias tablas

- **Binds:** E05, E07.
- **Prevents:** renombrar o cambiar tipo/nulabilidad de las cinco columnas fijadas por E05, crear una segunda ingesta o un segundo almacén de salud, y romper la compatibilidad con el normalizador o con equipos legados.
- **Rule:** `devices` conserva `imei`, `unit_id`, `is_active`, `last_seen_at` y `last_point_at` con su definición original; E07 agrega columnas nullable con default y tablas `device_*` propias; `devices.unit_id` sigue siendo la proyección que lee el normalizador. E07 lee `telemetry_points`, `unit_reporting`, `geofence_events`, `trip_verdicts`, `trips` y `trip_planned_routes` sin escribirlas.
- **Why:** AD-41 y `E07-REQ-11`; cambiar la forma base de `devices` rompería E05 y el legado de pruebas.

### AD-71 — Voltaje y firmware del reporte entran por la costura aditiva de E05

- **Binds:** E05, E07.
- **Prevents:** que E07 cree un segundo cliente de Traccar o un segundo normalizador para leer voltaje, y que un firmware reportado pise el firmware registrado sin autor ni motivo.
- **Rule:** el mapeo de Traccar en E05 acepta `attributes.power` y `attributes.softwareVersion` opcionales; `normalizeAndStore` persiste `telemetry_points.voltage_v` y `touchDevice` proyecta `devices.last_voltage_*` y `last_reported_firmware*` con avance por `origin_time`. E07 solo lee esa proyección y registra firmware por actos auditados propios (`device_firmware_changes`).
- **Why:** mínimo impacto en el contrato de E05 y una sola escritura de telemetría (`AD-8`, `D-3`, `D-5`, `E07-REQ-11`, `E07-REQ-45`, `E07-REQ-49`).

### AD-72 — El vínculo vigente y su historial viven en `device_links`

- **Binds:** E07, E02, E05, E09.
- **Prevents:** dos localizadores vigentes en una unidad, perder el autor/hora de una reasignación o repuesto, y editar la historia de la unidad al cambiar de aparato.
- **Rule:** cada vínculo es una fila de `device_links`; dos índices únicos parciales garantizan un vínculo abierto por unidad y por dispositivo; cerrar un vínculo escribe `unlinked_by/at`, `close_reason` y, en repuesto, el equipo relacionado. `devices.unit_id` se mantiene como proyección. Ningún flujo toca `telemetry_points`, `trips` ni `trip_verdicts`.
- **Why:** AD-2 e INV-17; `E07-REQ-32`..`E07-REQ-40` y conservación de procedencia (`INV-1`).

### AD-73 — Alta por lote parcial con resultado persistido por fila

- **Binds:** E07.
- **Prevents:** que una fila inválida cancele el lote completo, que un IMEI/ICCID duplicado cree un segundo equipo y que una captura manual quede sin marca auditable.
- **Rule:** `POST /intake-batches` abre una transacción con savepoint por fila; cada fila termina `aceptada`, `rechazada` con `reasonCode`/`reasonText`, o `existente` sin duplicar; la excepción manual exige confirmación explícita y se persiste con fuentes por campo y autor; MCIB0 y etiqueta son obligatorios; firmware y estado de SIM se registran; las filas rechazadas no crean `devices` ni habilitan verificación.
- **Why:** `E07-REQ-12`..`E07-REQ-30`; D-1 exige MCIB0 y la hoja ordena escanear, no teclear.

### AD-74 — Verificación determinista, firmas inmutables y correcciones posteriores

- **Binds:** E07, E05.
- **Prevents:** evaluar pasos con reloj o datos del cliente, firmar con pasos fallidos o sin fotos, aceptar el mismo revisor que instaló, reabrir una firma y confundir una corrección con la foto original.
- **Rule:** la API evalúa los pasos 1, 2, 4 y 5 contra `devices`, `telemetry_points` y `company_settings`, y el paso 3 contra las lecturas y firmware del borrador; la firma exige cinco aprobados, dos fotos, firmware y ambas lecturas, congela `step_evaluation` y sella las fotos; `Instaló` y `signer_name` salen de la sesión; `Revisó` es nombre capturado distinto y `recorded_by` es la sesión; la revisión exige mismo día local y cero defectos `sin_corregir`; la firma y la revisión son inmutables por trigger y una corrección posterior es una fila `posterior` con autor y hora.
- **Why:** `E07-REQ-57`..`E07-REQ-78`, INV-2 (hora UTC) y la hoja de instalación; sin firma inmutable no hay evidencia auditable.

### AD-75 — Fotos de instalación en PostgreSQL por API autenticada, inmutables tras firmar

- **Binds:** E07.
- **Prevents:** introducir un servicio de archivos público, heredar sin criterio el límite de E04 y permitir reemplazar evidencia después de firmar.
- **Rule:** `device_installation_photos` guarda `content BYTEA`, tipo, tamaño (máximo 10 MiB), `sha256`, autor, hora y `locked_at`, con dos filas por localizador (`montaje` y `fusible`); la subida es `PUT` autenticado del supervisor y la lectura `GET` autenticado de supervisor o dueño; nunca hay URL pública; al firmar se bloquea con trigger y una corrección posterior se registra como defecto/revisión, no como reemplazo de foto.
- **Why:** patrón E04 (`AD-51`), AD-7 (sin almacén extra) y `E07-REQ-68`..`E07-REQ-71`.

### AD-76 — Configuración única de cierre y radio en `company_settings`, solo lectura para E07

- **Binds:** E05, E07, E09.
- **Prevents:** dos horas de cierre contradictorias, que el supervisor cambie umbrales operativos desde Dispositivos y que E07 escriba configuración de empresa.
- **Rule:** la hora de cierre es `company_settings.corralon_expected_arrival` (default `20:00` en `APP_TIMEZONE`), expuesta como `dayCloseTime`; se agregan `device_city_radius_km` (default 100) y `device_gate_phase` (default `fase_1`); el `administrador` las edita de forma aditiva por `GET/PUT /api/v1/admin/seguimiento/parametros`; E07 solo las lee con `GET /devices/settings`.
- **Why:** decisión de producto 2026-12-17 y `E07-REQ-61`, `E07-REQ-80`, `E07-REQ-98`; reutiliza la auditoría de seguimiento existente.

### AD-77 — Línea diaria como snapshot inmutable generado por el worker y escalamiento con acuse

- **Binds:** E07, E05.
- **Prevents:** recalcular la línea al abrirla, perder la vigilancia del equipo mudo en corralón, escalar dos veces el mismo día, reabrir un aviso atendido y crear canales externos.
- **Rule:** el worker `devices-daily-line` corre cada 60 s bajo advisory lock `20261222`, genera la línea de ayer si falta y la de hoy cuando pasa la hora de cierre local, con ventana `(closed_at - 24 h, closed_at]` sobre `telemetry_points` por `device_id`; incluye nunca reportados, excluye refacciones/localizadores inactivos y guarda cabecera, ítems y escalamientos en una transacción idempotente por `close_date`; la línea es inmutable (`generate-once`); el mismo equipo en dos `close_date` consecutivos crea un escalamiento nuevo; solo el supervisor acusa con autor y hora; el dueño lee; no hay SMS, correo ni push. `GET /board-summary` alimenta `/monitoreo` con relectura 60 s, sin SSE nuevo.
- **Why:** `E07-REQ-79`..`E07-REQ-95`, D-8 y KR-3.1/KR-3.2; un job en base no requiere estado en memoria (`AD-11`).

### AD-78 — Puerta Fase 1 de solo lectura con cohorte estable y tres señales sin recalcular E05

- **Binds:** E07, E05, E08.
- **Prevents:** que cada pantalla calcule umbrales distintos, que la puerta escriba datos de E05, que se cuente un viaje excluido como incompleto y que se abra con una señal roja.
- **Rule:** `GET /gate` lee `unit_reporting`, `trip_verdicts` y `device_reviews`; la cohorte Fase 1 son las primeras 10 unidades por primer `device_links.linked_at`; unidades reportando se cuenta contra la cuota 10 (Fase 1) o ≥95 % de la tanda (Fase 2+, pendiente de definición); continuidad es verde solo con todos los viajes no excluidos con veredicto `completo`, sin contar los `excluido`; defectos es `correctedUnits/reviewedUnits <= 0.10` sobre revisiones del mismo día firmadas; `gateOpen` exige las tres verdes; no hay escrituras ni recálculo.
- **Why:** `E07-REQ-96`..`E07-REQ-102`, hoja de instalación y decisión de producto 2026-12-17 (OQ-14 aplicado por E05).

### AD-79 — Fixture de traza real versionado, registrado y de solo lectura para E08

- **Binds:** E07, E08, E02, E05.
- **Prevents:** exportar un viaje abierto o incompleto, incluir sobres crudos de Traccar, modificar fuentes al exportar, perder la autoría/huella de una reexportación y fijar un formato distinto entre E07 y E08.
- **Rule:** `DeviceFixtureV1` con `schema='geokontrol.trace-fixture'` y `schemaVersion=1` contiene `trip` (metadatos, unidad, veredicto completo, paradas y pedidos), `plannedRoute` vigente, `points` normalizados de la ventana del viaje con `source` y `geofenceEvents`; solo se exporta un viaje cerrado con veredicto completo, con puerta abierta o cerrada; cada exportación (incluida reexportación) inserta una fila append-only en `device_fixture_exports` con viaje, autor, hora, huella, tamaño y contenido; toda lectura es `SELECT` sin tocar telemetría, ruta ni veredicto; el archivo se guarda en `packages/analysis/test/fixtures/e07/traza-real-V<tripNumber>-v1.json` y es la compuerta dura de E08.
- **Why:** `E07-REQ-103`..`E07-REQ-112`, E08-S1/E08, INV-10 e INV-17; un esquema versionado permite verificación de punta a punta.

### AD-80 — Roles, aislamiento y refresco sin SSE nuevo en `/monitoreo`

- **Binds:** E01, E05, E07, web.
- **Prevents:** que vendedor o administrador entren a Dispositivos, que el dueño reciba controles de escritura, que `/monitoreo` abra un segundo flujo en tiempo real y que la UI reemplace la lectura del servidor con cálculos propios.
- **Rule:** las rutas de E07 declaran `config.roles=['supervisor','dueno']` para lectura y `['supervisor']` para escritura; el guard web de `/dispositivos/*` acepta solo esos dos roles y redirige con `REDIRECT_MAP`; el dueño no tiene acciones de escritura, acuse ni exportación; `/monitoreo` consume `GET /devices/board-summary` cada 60 s al estar visible y al enfocar, sin SSE nuevo; la salud refresca cada 45 s con el mismo patrón; no hay columna de empresa (`AD-1`, INV-15).
- **Why:** `E07-REQ-01`..`E07-REQ-07`, `E07-REQ-52`, `E07-REQ-71`, `E07-REQ-93`, D-8, D-11 y AD-9/AD-14.

### AD-81 — Registro automático en Traccar por job del worker y estado propio por localizador

- **Binds:** E07, E05 (cliente interno reutilizado sin cambio de contrato), Traccar (API interna), web (lectura aditiva).
- **Prevents:** acoplar la transacción del alta a la disponibilidad de Traccar; duplicar dispositivos por `uniqueId` ante reintentos o carreras; usar `device.id`/`position.deviceId` como identidad; registrar filas rechazadas; borrar en Traccar al dar de baja; exponer o abrir puertos nuevos; crear un segundo cliente/ingesta; y dejar el estado de sincronización sin trazabilidad.
- **Rule:** el alta por lote solo crea `devices` y `device_traccar_sync (status='pendiente', attempts=0)` para filas aceptadas en la misma transacción; nunca llama a Traccar ni falla por Traccar. El job `devices-traccar-sync` de `apps/worker` corre cada 60 s bajo advisory lock local `20261224` (distinto de `20261222`), reutiliza `TRACCAR_BASE_URL`/`TRACCAR_API_TOKEN` y el cliente interno del worker (`listDevices` existente + `createDevice` aditivo), lee solo `devices` activos no registrados y sincroniza por `uniqueId === imei`: `GET /api/devices` primero, `POST /api/devices` con `{ name: 'Localizador <IMEI>', uniqueId: '<IMEI>' }` solo si falta, relectura ante `409`, `error` ante duplicado en `GET` o `4xx`, `pendiente` ante red/timeout/`429`/`5xx` o configuración ausente, y reintento automático de `pendiente`/`error`; nunca ejecuta `DELETE /api/devices` ni toca inactivos. `device_traccar_sync` guarda `status` (`registrado|pendiente|error`), `attempts`, `last_attempt_at`, `last_synced_at` y `last_error` (≤ 500 caracteres, sin token); `traccarSync` se expone de forma aditiva en `GET /api/v1/devices` y `GET /api/v1/devices/:id` sin endpoint nuevo. No se agrega puerto, variable, panel ni servicio; no se modifica E05 ni E08.
- **Why:** `E07-REQ-113`..`E07-REQ-125`, decisión del dueño 2026-12-24 (PRD v1.2.0), `E07-S5`, AD-11, AD-40, AD-29, AD-41; la sincronización asíncrona en el worker mantiene el alta rápida y reversible y el estado auditable.

## Stack

| Name | Version | Nota |
|---|---|---|
| Node.js | 26 LTS (26.x) | Sin cambio; E07 reutiliza `@geokontrol/core`, `@geokontrol/telemetry` y `@geokontrol/fuel` (solo lectura de `GET /fuel/units` no requiere dependencia nueva). |
| PostgreSQL | 18.x | Tablas nuevas, `BYTEA`, `JSONB`, índices únicos parciales y triggers PL/pgSQL; el delta v1.2.0 agrega la tabla aditiva `device_traccar_sync` (migración `202612240001`); sin extensiones nuevas (sin PostGIS). |
| Fastify | el vigente en el monorepo | Reutiliza `fastify-type-provider-zod`, `config.roles` y el manejador de errores; se agrega el parser binario para fotos con `bodyLimit` de 10 MiB. |
| React | 19.x | Reutiliza tokens y componentes existentes (`DESIGN.md` sin cambios); sin dependencias nuevas. |
| Vitest | el vigente en el monorepo | Dobles de `Pool` e integración con `TEST_DATABASE_URL`; fixture JSON de E08. |

No se agrega un paquete workspace nuevo ni dependencias nuevas: el dominio de E07 vive en `apps/api/src/dispositivos` y los schemas en `packages/core`, con el trabajo diario y la sincronización con Traccar en `apps/worker` (reutilizando `fetch` y el cliente interno ya existente). Si el tamaño del módulo lo pide al construir, se puede extraer lógica pura a `packages/core` sin cambiar el contrato.

## Spine impact and deferred

### Impacto en `arch-spine-geokontrol.md` (propuesto para sincronizar)

- **Contract Index:** actualizar la fila «Alta de dispositivos por lote» para apuntar a este diseño y `contract.yaml` v1.1.0; actualizar «Estado del dispositivo y línea diaria» con dueño `E07`, consumidor `web` y contrato `contract.yaml`; agregar la fila «Fixture de traza real de la puerta Fase 1» con dueño `E07` y consumidor `E08`; agregar «Registro automático de dispositivos en Traccar» con dueño `E07`, consumidor Traccar/API interna y `AD-81` ([este diseño](arch-epic-dispositivos.md), `contract.yaml`).
- **Mapa de capacidades:** `E07` conserva el módulo `dispositivos` y las decisiones `AD-70`..`AD-81`; `E07` lee `unit_reporting`, `telemetry_points`, `geofence_events`, `trip_verdicts`, `units`, `trips` y `trip_planned_routes` sin escribirlas y suma `AD-1`, `AD-2`, `AD-8`, `AD-10`, `AD-11`, `AD-14`, `AD-41`.
- **Contract Index de `E05`:** documentar la extensión aditiva de voltaje/firmware (`AD-71`) y la ampliación aditiva de `/api/v1/admin/seguimiento/parametros` (`AD-76`); las cinco columnas de `devices` no cambian. El delta v1.2.0 no agrega cambios a `E05` (`AD-81`).
- **Decisiones diferidas:** la compuerta de traza real de `E07` Fase 1 es compuerta de cierre de `E08-S1` y `E08`; `E07` no bloquea el inicio de otras épicas salvo esa captura operativa. `E07-S6` (FMC003) queda independiente y fuera de la Fase 1.

### Cambios que exige este contrato a otras épicas / piezas

El delta v1.2.0 (Traccar) **no exige cambios a `E05` ni a `E08`**: reutiliza `TRACCAR_BASE_URL`/`TRACCAR_API_TOKEN` y el cliente interno del worker (`apps/worker/src/traccar.ts`) agregándole `createDevice` de forma aditiva, sin tocar el contrato, las rutas ni la ingesta de E05; la compuerta FMC130/E08 y `E07-S6` (FMC003) no cambian. Las filas de `E05`/`E08` de la tabla son del contrato base v1.0.0 ya vigente.

| Destino | Cambio exigido | Bloqueante para construir |
|---|---|---|
| `E05` (`packages/telemetry/src/traccar.ts`, `normalize.ts`) | Extensión aditiva: `TelemetryEvent.voltageV`/`firmware` opcionales; mapeo de `attributes.power` y `attributes.softwareVersion`; persistir `telemetry_points.voltage_v`; proyectar `devices.last_voltage_*` y `last_reported_firmware*` con avance por `origin_time`. Sin cambio de rutas, sweep, deduplicación ni `unit_reporting`. | Sí para la lectura automática del voltaje; E07 puede construir con la columna y la proyección y captura en sitio mientras E05 agrega el mapeo. |
| `E05` / `E09` (`admin/tracking-settings-routes.ts`, `packages/core/src/schemas.ts`, `TrackingSettingsPanel.tsx`) | Campos aditivos `deviceCityRadiusKm` y `deviceGatePhase` en `GET/PUT /api/v1/admin/seguimiento/parametros`; `PUT` acepta omitidos conservando el valor; rotular `corralonExpectedArrival` como hora de cierre. | Sí para que el administrador configure radio y fase; los defaults de migración permiten construir antes. |
| `E08` (`packages/analysis/test/...`, E08-S1/E08) | Consumir el fixture `DeviceFixtureV1` v1 en `packages/analysis/test/fixtures/e07/traza-real-V<tripNumber>-v1.json` como compuerta dura y verificar la traza de punta a punta además de los dobles. No cambia DTOs ni API. | No para construir E08-S1; **sí** para pasar E08-S1 a `done` y cerrar `E08`. |
| `E01` (`apps/api/src/auth`, `apps/web/src/App.tsx`) | Guard web de `/dispositivos/*` con `supervisor` y `dueno`; `REDIRECT_MAP` ya redirige a los otros dos roles. Sin cambios en auth plugin ni sesión. | No; se agrega al construir la web de E07. |
| `E09` / `E02` | Sin cambios de esquema en `units`, `trips`, `trip_stops`, `trip_stop_orders`, `orders` ni `trip_planned_routes`; E07 solo los lee y reutiliza `GET /api/v1/fuel/units` de E04. | No. |
| `apps/web` (E05 `/monitoreo`) | Sumar entrada `Dispositivos` en navegación de supervisor y dueño; en `/monitoreo` tarjeta compacta y franja de escalamiento con `GET /devices/board-summary` cada 60 s y acuse por `POST /devices/escalations/:id/ack`, sin SSE nuevo; enlaces de retorno. | No; es la superficie de E07-S3. |
| `apps/worker` | Nuevo job `devices-daily-line` (cada 60 s, advisory lock `20261222`, sin costura HTTP) y, por el delta v1.2.0, `devices-traccar-sync` (cada 60 s, advisory lock `20261224`, sin puertos nuevos, con `createDevice` aditivo en el cliente interno de Traccar). | No para E07-S1/S2/S4; sí para E07-S3 y E07-S5. |
| `apps/api` (E07) | Extender `DeviceInventoryItem`/`DeviceDetail` con `traccarSync` aditivo, crear `device_traccar_sync` pendiente en el alta y conservar la fila en la baja; sin endpoint nuevo ni cambio de roles. | No para E07-S1/S2/S4; sí para E07-S5. |
| `infra` / Traccar | Sin cambios: se reutilizan `TRACCAR_BASE_URL`/`TRACCAR_API_TOKEN` del worker, la red `internal`, el contenedor y el panel interno; no se abren puertos ni se agrega servicio. | No. |

### Diferido a `bmad-build`

- Estructura concreta de `apps/api/src/dispositivos/` y componentes React de `apps/web/src/pages/dispositivos/`; pruebas de doble y de integración con `TEST_DATABASE_URL`.
- Textos exactos de `probableCause` y mensajes de `reasonText` (el contrato fija códigos y textos de UX por defecto).
- Implementación del parser binario de fotos con `bodyLimit` (10 MiB), validación de firma mágica y cabeceras de descarga.
- Detalle de consultas `LATERAL`/`DISTINCT ON` para el último punto por `device_id` y la lectura de jornada del paso 5.
- Sembrado de fixtures de prueba y el archivo real del fixture de E08 (operación lo captura en la puerta Fase 1).
- Implementación de `apps/worker/src/jobs/device-traccar-sync.ts`, `createDevice` en el cliente del worker, la escritura de `device_traccar_sync` en el alta/baja y el campo `traccarSync` en los DTOs/consultas de lectura; pruebas unitarias/integración y log JSON del delta v1.2.0 (E07-S5).

### Diferido a otras épicas

- `E03`: app móvil y cola offline; no tiene ruta web de E07.
- `E05`: saldo/recarga/consulta de SIM contra el operador, APN, configuración remota de Traccar, panel interno; fuera de alcance (`E07-REQ-56`, AD-40).
- `E04`/`E06`/`E08`: métricas de consumo, comparación de periodos y ficha planeado contra real; E07 consume el fixture solo como exportador.
- `E06`/`E08`: sin recalcular veredictos ni métricas de E05/E08.

## Open questions

Las catorce preguntas de producto `E07-OQ-01`..`E07-OQ-14` quedaron cerradas el 2026-12-17 y están incorporadas en este diseño. No hay preguntas de producto bloqueantes nuevas.

| ID | Tema | Postura del diseño | Quién responde | ¿Bloquea? |
|---|---|---|---|---|
| `OQ-E07-1` | Reconciliación de la línea diaria con puntos atrasados | La fotografía por `close_date` no se recalcula; un punto atrasado posterior actualiza la salud corriente y la línea siguiente, no la línea emitida. Confirmar si se requiere una corrección explícita de línea cuando el búfer de Traccar entregue un punto con hora anterior al cierre. | Dueño / arquitecto | No; el corte fijo y el snapshot ya se pueden construir. |
| `OQ-E07-2` | Definición operativa de la «tanda» para Fase 2+ | Fase 1 usa la cohorte estable de las primeras 10 unidades vinculadas; en `fase_2_plus` la señal de unidades reportando devuelve `status=rojo` con detalle «Definición de tanda Fase 2+ pendiente» hasta que el dueño defina la tanda (unidades de la fase, primera tanda, flota activa o lote). No se inventa una definición. | Dueño / Sofía | No para Fase 1; bloquea activar `fase_2_plus`. |
| `OQ-E07-3` | Nombre exacto de los atributos de voltaje y firmware en la versión fijada de Traccar | Se asume `attributes.power` (voltios) y `attributes.softwareVersion` (texto), con `null` si faltan; la prueba de humo de E05 contra la versión fijada confirma o corrige el mapeo sin cambiar el contrato de E07. | Arquitecto / E05 | No para construir; validar antes de producción. |

**Compuertas no bloqueantes declaradas:**

- **Captura real del fixture en la puerta Fase 1:** requiere 10 unidades instaladas y un viaje real cerrado con veredicto completo. Sin captura, `E07-S4` se construye y prueba con datos sembrados, pero `E08-S1` no pasa a `done` y `E08` no se cierra.
- **Sincronización de la espina y del PRD padre:** este documento registra los deltas en [Spine impact and deferred](#spine-impact-and-deferred); Sofía/arquitectura la aplican al abrir historias.
- **Validación del atributo de Traccar:** `OQ-E07-3`; la columna y la costura aditiva existen desde la migración para no bloquear la construcción.
- **Diseño técnico y contrato del delta v1.2.0 (Traccar):** resuelto en este documento v1.1.0 y `contract.yaml` v1.1.0 (`AD-81`, migración `202612240001`, `E07-S5` anclada); `E07-S5` puede refinarse y construirse sin preguntas de producto nuevas. `E07-S6` (FMC003) sigue independiente.
