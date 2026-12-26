---
title: "E03: Entrega firmada — Diseño Técnico de Épica"
template: arch-epic
label: "Epic Technical Design"
version: 1.1.0
category: delivery
status: final
created: "2026-12-25"
updated: "2026-12-25"
sources:
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/prd-epic-entrega-firmada/prd-epic-entrega-firmada.md (v1.0.0, 104 requisitos E03-REQ-01..104)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/ux-epic-entrega-firmada.md (v1.1.0)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/mockups/entrega-movil.html, entrega-web.html, telefonos-web.html"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md (UJ-1, UJ-1a, CAP-3, OKR-1/KR-1.2, INV-1/2/6/8/10/11/13/14/15/16/17/19, OQ-6)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md y contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md y contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md y contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md y contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/arch-epic-planeado-contra-real.md y contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/arch-epic-dispositivos.md y contract.yaml"
  - "apps/api/src (app.ts, db.ts, auth/plugin.ts, dispatch/trips.ts, dispatch/trip-routes.ts, telemetry/routes.ts, fuel/photo.ts, fuel/load-photo.ts, analysis/builder.ts, analysis/detail.ts)"
  - "apps/worker/src (jobs/verdict-freeze.ts y trabajos existentes sin cambios para E03)"
  - "apps/web/src (App.tsx, components/RoleShell.tsx, pages/MonitoreoPage.tsx, pages/monitoreo/AlertasPanel.tsx, pages/dispositivos/DispositivosPage.tsx)"
  - "packages/core/src (errors.ts, roles.ts, analysis.ts); packages/telemetry/src (normalize.ts, traccar.ts, live.ts, closing.ts, alerts.ts, geofences/corralon.ts, verdict.ts)"
  - "infra/migrations/ (38 migraciones aplicadas: 33 hasta 202612250001 y las cinco nuevas 202612260001..0005)"
  - "Versiones consultadas en npm registry el 2026-12-25 (expo 58.1.5, react-native 0.88.2, react 19.3.0 y módulos compatibles de Expo SDK 58)"
  - "ADR nuevos en docs/decisions/ (credencial y emparejamiento, cola offline, costura E03-E05, evidencia append-only, corrección de tripulación, stack móvil)"
  - "Decisiones del dueño 2026-12-25 sobre las preguntas abiertas de arquitectura E03-OQ-1..5 (un teléfono activo por viaje, descarte hasta quantity, corrección de reloj con auditoría, versión mínima por entorno, despublicación de hoja al cerrar/cancelar sin revocar credencial)"
  - ".env.example e infra/docker-compose.yml (MOBILE_MIN_APP_VERSION, MOBILE_MIN_BUILD)"
---

# E03: Entrega firmada — Diseño Técnico de Épica

## Table of Contents

- [Context and inherited spine](#context-and-inherited-spine) — alcance, OKR, invariantes, decisiones heredadas y huecos UX resueltos
- [Codebase grounding](#codebase-grounding) — módulos reales, esquema aplicado y huecos concretos
- [Story seam contracts](#story-seam-contracts) — API móvil, API web, DTOs, errores, permisos y costuras E02/E05/E08
- [Data schema and migrations](#data-schema-and-migrations) — migraciones `202612260001` a `202612260005`, tablas, triggers y reversibilidad
- [Component and state flows](#component-and-state-flows) — emparejamiento, publicación, hoja de ruta, cola, sincronización, mostrador, cierre y tripulación
- [AI and probabilistic boundaries](#ai-and-probabilistic-boundaries) — no aplica
- [Requirement coverage 104/104](#requirement-coverage-104104) — matriz por historia, requisitos e invariantes
- [Invariants and decisions](#invariants-and-decisions) — `AD-83` a `AD-93`
- [Stack](#stack) — versiones fijadas de `apps/mobile` y dependencias web
- [Spine impact and deferred](#spine-impact-and-deferred) — impacto en la espina, cambios exigidos a otras épicas y diferidos
- [Open questions](#open-questions) — resolución de E03-OQ-1..5 y estado sin preguntas abiertas

## Context and inherited spine

- **Documentos rectores:** [Ticket E03](../epic-entrega-firmada.md) · [PRD de épica v1.0.0](../prd-epic-entrega-firmada/prd-epic-entrega-firmada.md) · [UX de épica v1.1.0](../ux-epic-entrega-firmada/ux-epic-entrega-firmada.md) · [EXPERIENCE E03](../ux-epic-entrega-firmada/EXPERIENCE.md) · [PRD de la iniciativa](../../../prd-geokontrol/prd-geokontrol.md) · [Espina de arquitectura](../../../arch-spine-geokontrol/arch-spine-geokontrol.md).
- **Contrato legible por máquina:** [contract.yaml](contract.yaml) (v1.1.0, delta de decisiones del dueño 2026-12-25). Todos los errores usan el sobre único `{ code, message, fields? }` de `apps/api/src/app.ts`.
- **Capacidad y OKR:** `CAP-3` — ejecución de la entrega con firma y evidencia. Mueve `OKR-1 / KR-1.2` («Viajes con telemetría y eventos completos»: `Passable` 70 %, `Good` 90 %, `Excellent` 98 %, veredicto de continuidad al cierre, mensual). `E03` no redefine el veredicto, el umbral ni la compuerta de `E05`; aporta eventos de entrega inmutables y puntos GPS de respaldo del teléfono que alimentan la cobertura cuando no hay localizador.
- **Historias que este contrato sostiene:** `E03-S1` dispositivo emparejado y hoja de ruta sin conexión (`E03-REQ-01`..`21`); `E03-S2` firma en campo, nota de faltantes y evento por pedido (`E03-REQ-22`..`45`); `E03-S3` cola offline, GPS de respaldo y sincronización (`E03-REQ-46`..`66`); `E03-S4` mostrador `UJ-1a`, consulta de evidencia y roles (`E03-REQ-75`..`93`); `E03-S5` cierre sugerido y corrección de tripulación de viaje cerrado (`E03-REQ-67`..`74`, `E03-REQ-94`..`104`).
- **Invariantes vinculantes:** fuente declarada (`INV-1`), hora por fuente (`INV-2`), puntos atrasados sin ruido (`INV-6`), evidencia con canal (`INV-8`), ruta planeada intacta (`INV-10`), ruteo solo por el backend (`INV-11`), ETA y alertas en el backend (`INV-13`), cola offline (`INV-14`), aislamiento por empresa (`INV-15`, cumplido por `AD-1`), firma inmutable (`INV-16`), punto de telemetría inmutable (`INV-17`) y se corrige la persona, no la unidad (`INV-19`).
- **Decisiones heredadas de la espina (solo lectura):**
  - `AD-1`: una instalación por empresa; ninguna tabla de `E03` lleva `empresa_id`.
  - `AD-2`: la unidad es el sujeto del dato operativo; el teléfono y el operador son procedencia o atribución, nunca llave del viaje.
  - `AD-5`: el operador no tiene cuenta ni sesión; la app se autentica por dispositivo y la identidad del operador sale del viaje y su corrección.
  - `AD-7`: un despliegue por compose, sin orquestador ni servicios externos nuevos.
  - `AD-8`: una sola ingesta; el normalizador de `E05` es el único escritor de telemetría. `E03` no inserta en `telemetry_points`.
  - `AD-9`: la app no usa SSE ni WebSocket; sincroniza por HTTP.
  - `AD-11`: `api` y `worker` separados; `E03` no agrega trabajos de worker.
  - `AD-14`: sesión web opaca y cuatro roles; `E03` no agrega un quinto rol ni sesión de operador.
  - `AD-29`/`AD-31`: llave de contenido `sha256(source | identidad | origin_time | lat | lng)`; el `clientId` del teléfono es la identidad; la preferencia de fuente es de lectura.
  - `AD-36`/`AD-37`/`AD-38`: alertas con `dedupe_key`; `closeTrip` tiene dos disparadores y un solo escritor; el veredicto se congela con `frozen_at`.
  - `AD-51`/`AD-75`: fotografía en PostgreSQL servida por API autenticada, sin URL pública.
  - `AD-81`/`AD-82`: `E07` administra localizadores; el teléfono del operador no es un localizador de `devices`.

**Decisiones del dueño del 2026-12-25 sobre las preguntas abiertas de arquitectura (`E03-OQ-1`..`E03-OQ-5`, antes `OQ-E03-1`..`OQ-E03-5`):**

| Decisión | Resolución aplicada | Anclas |
|---|---|---|
| `E03-OQ-1` un solo teléfono activo por viaje | Un viaje publicado no admite más de un teléfono vinculado. Índice parcial único `mobile_devices_active_trip_uidx (published_trip_id) WHERE status = 'vinculado' AND published_trip_id IS NOT NULL`; un `pendiente_canje` no tiene credencial activa y su reserva la cubre el código activo vigente, revalidado en el canje. Conflicto `409 MOBILE_TRIP_ALREADY_PAIRED` al crear emparejamiento, reemitir/publicar código y canjear. Para cambiar de teléfono se revoca el actual y se re-vincula/crea el nuevo, o se publica otro viaje en el actual. | `AD-84`, migración `202612260005`, `publication.single_active_phone`, `E03-REQ-06`..`08` |
| `E03-OQ-2` descarte “hasta `quantity`” | Al re-vincular, después de sincronizar lo elegible de la unidad publicada, la app descarta los elementos restantes más antiguos (`captured_at ASC, id ASC`), sin priorizar errores, hasta `quantity`. Nunca descarta más de lo instruido; registra y reporta `appliedCount` real y `remainingCount`; si hay menos disponibles, descarta los disponibles y lo reporta. Sin descarte silencioso. | `AD-85`, `queue.discard_application`, `DiscardAckResult`, `E03-REQ-16`..`18` |
| `E03-OQ-3` corrección de reloj para todo tiempo del teléfono | La fórmula `capturedAt + (serverNow - deviceNow)` aplica a `originTime` de puntos, `occurredAt` de eventos, `capturedAt` de firma y `capturedAt` de señal de cierre. Se conservan el tiempo crudo y `clock_offset_ms` para auditoría (`INV-2`); `received_at` sigue siendo hora del servidor. `E08` lee el `occurredAt` corregido. | `AD-86`, `AD-87`, `AD-89`, `AD-92`, migración `202612260005`, `mobile_point_clock_audit`, `E03-REQ-38`, `E03-REQ-62` |
| `E03-OQ-4` versión mínima móvil | Se mantiene por variables de entorno `MOBILE_MIN_APP_VERSION` y `MOBILE_MIN_BUILD`; sin pantalla de administrador en `E03`; `426 APP_UPDATE_REQUIRED` sin cambios. Variables cableadas en `.env.example` e `infra/docker-compose.yml` (servicio `api`). | `AD-93`, `auth_modes.version_gate`, `changes_required.ops_env` |
| `E03-OQ-5` cerrar o cancelar un viaje publicado | La hoja activa pasa automáticamente a solo lectura (`sheetState='cerrada_solo_lectura'|'cancelada_solo_lectura'`, banderas de captura en falso) sin revocar la credencial ni borrar `published_trip_id`. La cola pendiente de un viaje cerrado o con veredicto congelado se sigue aceptando; la de un viaje cancelado sigue rechazada. El supervisor publica el siguiente viaje o revoca explícitamente. Sin cambios en `E05` ni `E08` y sin job de worker. | `AD-84`, `AD-89`, `publication.sheet_lifecycle`, `MobileRouteSheet.sheetState`, `TripState.sheetState`, `E03-REQ-19`..`21`, `E03-REQ-68` |

**Huecos UX resueltos por este contrato (`GAP-E03-UX-01`..`GAP-E03-UX-11`):**

| Hueco | Resolución de arquitectura | Decisión |
|---|---|---|
| `GAP-E03-UX-01` emparejamiento, credencial, alias y publicación | Tablas `mobile_devices`, `mobile_device_credentials`, `mobile_pairing_codes`, `mobile_publications`; endpoints `/api/v1/mobile-devices*` y `POST /api/v1/mobile/pairing/redeem`; código `GK-XXXX-XXXX` de 10 min, hash SHA-256, un solo código activo, canje atómico; token Bearer opaco en SecureStore; alias editable; `GET /api/v1/mobile/route-sheet` con `sheetRevision` y `sheetState`; un solo teléfono activo por viaje con índice `mobile_devices_active_trip_uidx` y error `409 MOBILE_TRIP_ALREADY_PAIRED`; flujo de revocar/re-vincular o publicar otro viaje | `AD-83`, `AD-84`, `AD-93` |
| `GAP-E03-UX-02` sincronización, deduplicación, reloj y salida de cola | `POST /api/v1/mobile/sync` por lotes; UUIDv7 del dispositivo para eventos, puntos y señales; evento idempotente por `id`; punto deduplicado por normalizador con `identity = credential.client_id`; corrección de reloj `capturedAt + (serverNow - deviceNow)` para puntos, eventos, firmas y señales, con tiempo crudo y `clock_offset_ms` auditados; resultado por elemento y confirmación que dispara la salida de la cola local | `AD-85`, `AD-86` |
| `GAP-E03-UX-03` evento de entrega y consulta de evidencia | Tablas `delivery_events`, `delivery_signatures`, `delivery_document_photos`; DTO `DeliveryEventEvidence`; `GET /api/v1/deliveries/evidence/trips`, `.../trips/:tripId`, `/signatures/:id/image`, `/photos/:id/content`; roles `supervisor` y `dueño` en lectura; sin editar ni borrar; `delivery_event_analysis_v` para `E08` | `AD-87`, `AD-91`, `AD-92` |
| `GAP-E03-UX-04` mostrador, foto y observación | `GET /api/v1/deliveries/counter/eligible-trips`; `POST /api/v1/deliveries/counter/photos` (JPEG/PNG/WebP, máximo 10 MiB, `BYTEA`); `POST /api/v1/deliveries/counter` por pedidos cubiertos con la misma foto y `observation` opcional; hora del servidor; rechazo `COUNTER_TRIP_NOT_ELIGIBLE` o `TRIP_VERDICT_FROZEN`; sin fecha retroactiva | `AD-88`, `AD-87` |
| `GAP-E03-UX-05` cola local, último conteo conocido y descarte | Esquema SQLite local en `contract.yaml` (`queue_items`, `local_signatures`, `pending_discard_instructions`); columnas `last_queue_*` en `mobile_devices`; `POST /api/v1/mobile/queue-status`; `mobile_discard_instructions` con autor, hora y cantidad; se entrega al canjear y la app descarta como “hasta `quantity`” los elementos restantes más antiguos (`captured_at ASC, id ASC`), confirmando `appliedCount` real y `remainingCount`; sin borrado remoto | `AD-85` |
| `GAP-E03-UX-06` alcance de cola al re-vincular y publicar otro viaje | La cola local guarda `tripId` y `unitId` en cada elemento; la app solo envía lo que corresponde a la unidad publicada; `mobile_publications` prueba que el viaje fue publicado a ese teléfono; el canje cambia `published_trip_id` y rota credencial sin tocar la cola local; cerrar o cancelar deja la hoja en solo lectura sin revocar credencial y la cola de viaje cerrado/congelado se sigue sincronizando | `AD-84`, `AD-85`, `AD-86` |
| `GAP-E03-UX-07` corrección de tripulación de viaje cerrado | Extensión aditiva de `PATCH /api/v1/dispatch/trips/:id/crew` con `reason?`; `cerrado` permitido solo con `trip_verdicts.frozen_at IS NULL`; `TRIP_UNIT_IMMUTABLE`; `TRIP_VERDICT_FROZEN`; `dispatch_events:crew_corrected` append-only con `previous`, `next` y `reason`; operador resuelto de la tripulación vigente | `AD-90` |
| `GAP-E03-UX-08` señal de cierre sugerido y resultado | Tabla `mobile_close_signals` append-only con `captured_at` corregido, `device_captured_at` crudo y `clock_offset_ms`; evaluación con `closeGateAt`, corralón y `classifyPreferred` de `E05` usando el `capturedAt` corregido; resultado `aceptada`/`no_procede` con `close_signal_reason`; abre o mantiene `cierre_sugerido`; nunca llama a `closeTrip` ni escribe campos de cierre; al cerrar/cancelar el viaje la señal pendiente se sincroniza y responde `no_procede` | `AD-89` |
| `GAP-E03-UX-09` rutas, guard de roles, navegación y catálogo de unidades | Rutas `/entregas`, `/entregas/mostrador`, `/entregas/telefonos`; guard `supervisor`/`dueño` (dueño solo `/entregas`); `vendedor` y `administrador` fuera; catálogo de unidades por `GET /api/v1/fuel/units`; sin rol nuevo | `AD-91` |
| `GAP-E03-UX-10` almacenamiento local y umbrales | Presupuesto lógico de cola 20 MiB; aviso al 80 %, bloqueo de nuevos guardados al 95 % o al exceder el presupuesto o ante `SQLITE_FULL`; el borrador actual permanece editable; lo sincronizado sale de SQLite y libera espacio | `AD-85` |
| `GAP-E03-UX-11` evidencia para `E08` | Vista `delivery_event_analysis_v` y DTO `DeliveryEventForAnalysis`; `occurredAt` es `delivery_events.occurred_at` ya corregido; mapeo a `AnalysisDeliveryEvent { occurredAt, channel, evidence }` con `evidence = 'firma'|'foto_documento'`; ausencia = `null`, sin motivo de incompleto; `E08` construido no cambia; ruta positiva futura documentada | `AD-92` |

## Codebase grounding

Se inspeccionaron los módulos aplicados y las migraciones hasta `202612250001`. El estado real que condiciona el diseño es:

| Módulo / archivo | Estado actual | Uso o cambio que exige `E03` |
|---|---|---|
| `apps/api/src/app.ts` | Fastify 5 con `authPlugin` y sobre de errores; registro de rutas por módulo; límite de cuerpo por defecto y manejadores especiales para fotos de `E04`/`E07`. | Registra los módulos nuevos `mobile` (auth de dispositivo y endpoints `/api/v1/mobile/*`) y `deliveries` (evidencia, mostrador y teléfonos web). Agrega manejadores 413/415 para `POST /api/v1/deliveries/counter/photos` con códigos propios. |
| `apps/api/src/auth/plugin.ts` | Modos `public`, `session`, `internal`, `session_peek`; cookie `gk_session`; `roles` por ruta; `allowMustChangePassword`. | Agrega `auth: 'device'` para `${authorization: Bearer <token>}` con hash SHA-256 contra `mobile_device_credentials`; decora `request.mobileDevice` y `request.mobileCredential`; la credencial no acepta cookies ni viceversa. |
| `apps/api/src/auth/session.ts`, `packages/core/src/roles.ts` | Sesión web opaca y cuatro roles; `REDIRECT_MAP` (`vendedor` → `/mostrador`, `administrador` → `/admin/cuentas`). | Sin quinto rol ni sesión de operador. `E03` solo usa `config.roles` con `supervisor` y `dueno` según la ruta. |
| `infra/migrations/202612090003_dispatch_trips.sql`, `202612080003_orders_and_audit.sql` | `trips`, `trip_assistants`, `trip_stops`, `trip_stop_orders`, `orders`, `trip_planned_routes`; estados de viaje `asignado|en_curso|cerrado|cancelado`; pedidos `capturado|asignado|cancelacion_solicitada|cancelado`. | `E03` lee estas tablas y no modifica paradas, pedidos, ruta, horas ni estados. Agrega `trips_evidence_list_idx` para la bandeja de evidencia y FKs desde sus tablas. |
| `apps/api/src/dispatch/trips.ts` (`updateTripCrew`, `loadTripDetail`) | `PATCH /api/v1/dispatch/trips/:id/crew` solo permite `asignado|en_curso`, rechaza cambio de unidad con `TRIP_UNIT_IMMUTABLE`, reinserta ayudantes y escribe `dispatch_events:crew_corrected` con `previous`/`next`, sin `reason`. | Extensión aditiva: acepta `cerrado` si `trip_verdicts.frozen_at IS NULL`; agrega `reason?` al payload; no aplica `TRIP_OPERATOR_BUSY` a un viaje cerrado; no toca evidencia ni veredicto; conserva el resto del comportamiento. |
| `infra/migrations/202612090002_dispatch_shipments.sql` | `dispatch_events` sin trigger de inmutabilidad; solo se inserta desde el código. | La migración `202612260004` la vuelve append-only para garantizar `E03-REQ-102`; `E02` no hace `UPDATE` ni `DELETE` sobre ella. |
| `packages/telemetry/src/normalize.ts`, `traccar.ts`, `live.ts`, `closing.ts`, `alerts.ts`, `geofences/corralon.ts`, `verdict.ts` | `normalizeAndStore` acepta `source = 'telefono'`, `identity`, `unitId`, `deviceId = null`; `PHONE_MAX_ACCURACY_M = 100` en `isPointValid`; `computeContentHash` incluye `source` e `identity`; `openAlert` con `dedupe_key`; `closeGateAt`; `classifyPreferred`; `closeTrip` con dos disparadores. | `E03` llama a `normalizeAndStore` con `source:'telefono'`, `identity: credential.clientId`, `unitId` del viaje y `deviceId:null`. Reutiliza `openAlert`, `closeGateAt`, `classifyPreferred` y la geocerca de corralón; no cambia sus reglas. |
| `apps/api/src/telemetry/routes.ts` | El push interno ejecuta, después del commit del punto, `startTripAndWarn`, `closeTrip` automático y `recalculateVerdictsForPoint` + `enqueueFuelRecalcForPoint`. | Se extrae un helper interno de `E05` para que el push y la sincronización del teléfono ejecuten los mismos efectos post-commit sin duplicar la orquestación (`AD-86`). La señal del operador no usa ese camino. |
| `apps/api/src/fuel/photo.ts`, `fuel/load-photo.ts`, `infra/migrations/202612150003_fuel_load_photos.sql` | Foto `BYTEA` con `media_type`, `byte_size`, `sha256`, validación por firma mágica, `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, descarga autenticada. | Se replica el patrón para `delivery_document_photos` con límite de 10 MiB y descarga `GET /api/v1/deliveries/photos/:id/content`. |
| `apps/api/src/analysis/builder.ts`, `analysis/detail.ts`, `packages/core/src/analysis.ts` | `loadStops` escribe `deliveryEvent: null`; `AnalysisDeliveryEvent` es `{ occurredAt, channel: 'campo'|'mostrador', evidence: string|null }`; el resumen se congela por componentes (`content_frozen_at`). | `E03` crea `delivery_event_analysis_v` y documenta el mapeo futuro; no toca `builder.ts` ni el congelamiento. Cuando `E08` adopte la lectura, llenará `occurredAt`, `channel` y `evidence` sin marcar incompleto por ausencia (`AD-92`). |
| `apps/web/src/App.tsx`, `components/RoleShell.tsx`, `pages/MonitoreoPage.tsx` | Rutas por rol con `RoleShell`; `AlertasPanel` ya consume `cierre_sugerido` de `E05`; no existe la sección `Entregas`. | Agrega `/entregas`, `/entregas/mostrador`, `/entregas/telefonos`, la entrada de navegación para `supervisor` y `dueño`, y el guard por rol. No se cambia la confirmación de cierre de `E05` en `AlertasPanel`. |
| `apps/mobile` | No existe. | Se crea con Expo SDK 58, React Native 0.88.2 y las dependencias fijadas en [Stack](#stack). No hay código de aplicación que romper. |
| `apps/api/test/support/index.ts` | Lista `MIGRATION_FILES` usada por la suite de integración para el ciclo abajo/arriba/abajo/arriba. | Se actualizó con las cuatro migraciones nuevas; la suite `e02-despacho` ejecutó el ciclo reversible completo contra PostgreSQL 18 desechable y pasó. |
| `infra/migrations/202612110010_trip_verdicts.sql`, `202612140001_telemetry_settings_audit.sql` | `trip_verdicts.frozen_at` y `excluded_*`; `alerts` con `cierre_sugerido`; `company_settings` con parámetros de seguimiento. | `E03` lee `trip_verdicts.frozen_at` para mostrador y corrección de tripulación; `E03` no escribe `trip_verdicts` ni cambia parámetros. |

**Huecos concretos encontrados al abrir `E03`:** no existe autenticación de dispositivo móvil, ni emparejamiento, ni endpoint de sincronización del teléfono, ni tablas de eventos de entrega, firma, foto o señales; `updateTripCrew` rechaza `cerrado`; `dispatch_events` no tiene guardia append-only; `E08` todavía escribe `deliveryEvent: null`. El teléfono no puede usar `devices` de `E07` porque esa tabla es de localizadores y su `imei` es la identidad del equipo.

## Story seam contracts

El contrato exacto (DTOs, códigos de error, permisos, tablas, cola local, anclas por requisito) vive en [contract.yaml](contract.yaml). Resumen de decisiones de interfaz:

### Emparejamiento, dispositivo y hoja de ruta (`E03-S1`)

| Operación | Método y ruta | Acceso | Comportamiento clave |
|---|---|---|---|
| Generar código y publicar viaje | `POST /api/v1/mobile-devices` | `supervisor` | Crea `mobile_devices` en `pendiente_canje` con alias (o `Teléfono NN` por defecto) y viaje `asignado`/`en_curso`; emite código `GK-XXXX-XXXX` de 10 min; devuelve el código en claro una sola vez y su `pairingUri` QR. Si el viaje ya tiene otro teléfono no revocado con `published_trip_id` o un código activo vigente de otro teléfono, responde `409 MOBILE_TRIP_ALREADY_PAIRED` y no crea nada. |
| Reemitir o publicar otro viaje | `POST /api/v1/mobile-devices/:id/pairing-codes` | `supervisor` | Invalida el código activo no usado (`reemitido`) e inserta uno nuevo; un índice parcial único garantiza un solo código activo por teléfono. Si el teléfono está `vinculado`, el viaje publicado y la credencial cambian solo al canjear; `published_trip_id` no se toca al emitir. Reemitir el mismo viaje en el mismo teléfono está permitido; si el viaje destino está ocupado por otro teléfono no revocado, `409 MOBILE_TRIP_ALREADY_PAIRED`. Para cambiar de teléfono: revocar el actual y emparejar/re-vincular el nuevo, o publicar otro viaje en el actual para liberar el viaje. |
| Canjear código | `POST /api/v1/mobile/pairing/redeem` | Público con límite de intentos | Valida hash, vigencia, no consumo, no invalidación, viaje `asignado|en_curso`; revalida que otro teléfono no revocado no tenga el mismo `published_trip_id` o código activo (si no, `409 MOBILE_TRIP_ALREADY_PAIRED` y rollback sin consumir código ni emitir credencial; la violación del índice único se traduce igual); revoca credenciales activas del teléfono, emite token opaco `gkm_...` (solo se devuelve en claro), guarda hash y `client_id`; actualiza `published_trip_id`, `mobile_publications`, consume código y devuelve credencial, hoja de ruta con `sheetState`, `sheetRevision` y descartes entregados. |
| Hoja de ruta | `GET /api/v1/mobile/route-sheet` | Dispositivo (`Bearer`) | Devuelve solo el viaje `published_trip_id` con paradas en secuencia, pedidos, folios ERP, datos de entrega, `sheetState` y `sheetRevision`; sin ETA, sin geometría de ruta ni alertas. Si el viaje está `cerrado` o `cancelado`, el servidor deja de servirla como operativa: `sheetState='cerrada_solo_lectura'|'cancelada_solo_lectura'` y banderas de captura en falso; no revoca credencial ni borra `published_trip_id`, y la cola de un viaje cerrado o con veredicto congelado sigue sincronizándose. |
| Listar, ver y editar alias | `GET /api/v1/mobile-devices`, `GET/PATCH /api/v1/mobile-devices/:id` | `supervisor` | Lista con estado, alias, viaje publicado, código activo sin texto, último contacto, última sincronización y último conteo conocido con su hora. `dueño` no accede a `Teléfonos`. |
| Revocar | `POST /api/v1/mobile-devices/:id/revoke` | `supervisor` | Marca `revocado`, revoca credenciales activas e invalida códigos; el siguiente request del teléfono recibe `401 MOBILE_DEVICE_REVOKED`. Al pasar de `vinculado` a `revocado`, libera el viaje en `mobile_devices_active_trip_uidx` para emparejar o re-vincular otro teléfono. No borra la cola local ni el último conteo. |
| Descartar pendientes | `POST /api/v1/mobile-devices/:id/discard-instructions` | `supervisor` | Registra instrucción con `quantity` (≤ último conteo conocido y ≤ saldo no instruido), autor, hora y `known_queue_count`; queda pendiente de entrega hasta el próximo canje; sin contacto no hay borrado remoto. Es “hasta `quantity`”: al re-vincular se descartan los elementos restantes más antiguos y se reporta `appliedCount` real. |
| Estado de cola | `POST /api/v1/mobile/queue-status` | Dispositivo (`Bearer`) | Reporta el conteo local actualizado después de sincronizar; actualiza `last_queue_*`, `last_contact_at` y `last_sync_at` para que la web muestre el último conteo conocido con su hora. |

**Formato del código y credencial:** código `GK-XXXX-XXXX` con alfabeto `23456789ABCDEFGHJKLMNPQRSTUVWXYZ` (32 símbolos, 40 bits), vigencia 600 s, hash SHA-256 en `mobile_pairing_codes.code_hash`; `pairingUri = geokontrol://pair?code=GK-XXXX-XXXX`; la app acepta el URI o el código normalizado. El token de dispositivo es un valor aleatorio de 32 bytes `gkm_<base64url>`; solo se guarda su SHA-256; `client_id` es un UUID estable de instalación generado por la app y viaja en el canje. El teléfono guarda credencial y `client_id` en SecureStore; nunca en SQLite, logs ni backup de Android. Los códigos se muestran una sola vez: si el supervisor pierde el texto antes de canjear, reemite y el anterior queda invalidado.

### Evento de entrega y sincronización móvil (`E03-S2`, `E03-S3`)

- **`POST /api/v1/mobile/sync`**: lote con `deviceNow`, `queue` (conteo al enviar), `signatures[]`, `events[]`, `points[]`, `closeSignals[]` y `discardAcks[]`. Límites: 25 eventos, 10 firmas, 300 puntos, 5 señales, 25 acuses y 2 MiB de cuerpo. Cada elemento se procesa en su propia transacción y devuelve resultado; un error de dominio es permanente y se reporta con `code`/`message` en el ítem; un fallo de infraestructura responde 5xx para que la app reintente el lote completo sin duplicar.
- **Evento de campo (`FieldDeliveryEventInput`)**: `id` UUIDv7 del dispositivo, `tripId`, `orderId`, `signatureId`, `occurredAt` (hora cruda del teléfono), `recipientName` obligatorio, `recipientRole?`, `recipientNote?`, `missingItemsNote?`. La firma viaja aparte en `signatures[]` (`id`, `capturedAt` crudo, `viewBoxWidth`, `viewBoxHeight`, `strokes`, máximo 8 trazos y 2 000 puntos) y puede respaldar varios eventos de la parada; el servidor corrige `occurredAt` y `capturedAt` con el mismo `clockOffsetMs` del lote y guarda el crudo y el offset en `delivery_events` y `delivery_signatures`. Valida `order` dentro de una parada `entrega` del viaje, viaje no `cancelado`, pedido no `cancelado`, un solo evento por pedido y viaje de la unidad publicada en ese teléfono (historial `mobile_publications`). Un viaje cerrado o con veredicto congelado sigue aceptando el evento. Un reintento con el mismo `id` responde `sincronizado` con `duplicate: true` sin modificar nada; otro `id` para el mismo pedido responde `DELIVERY_EVENT_ALREADY_EXISTS`.
- **Punto de teléfono (`PhonePointInput`)**: `id` UUIDv7 de cola (solo correlación), `tripId`, `capturedAt` (reloj del teléfono antes de corrección), `lat`, `lng`, `accuracyM`, `speedKmh?`, `headingDeg?`, `hasFix`. El servidor calcula `originTime = capturedAt + (serverNow - deviceNow)` y llama a `normalizeAndStore` con `source:'telefono'`, `identity: credential.clientId`, `imei:null`, `unitId: trip.unit_id`, `deviceId:null`, `valid: hasFix`, `accuracyM`. En la misma transacción inserta `mobile_point_clock_audit(point_id, device_captured_at crudo, clock_offset_ms, origin_time corregido)` cuando el normalizador acepta un punto nuevo; `telemetry_points` de `E05` no cambia de esquema. La regla `PHONE_MAX_ACCURACY_M = 100` deja `valid=false` cuando corresponde; el punto se guarda, no mueve posición viva ni geocercas. Después del commit se ejecutan los mismos efectos post-commit de `E05` que en el push (`startTrip`, cierre automático si aplica, recálculo de veredicto y encolado de fuel) mediante un helper compartido; `E03` no duplica el normalizador ni agrega un tercer disparador de cierre. La respuesta del punto es `sincronizado` (aceptado o duplicado) o `error` con motivo; una cuarentena del normalizador se reporta como error permanente `TELEMETRY_QUARANTINED` para no salir de la cola en silencio.
- **Resultado por elemento**: `EventSyncResult`, `PointSyncResult`, `CloseSignalSyncResult`, `DiscardAckResult`. `sincronizado`/`aceptada` es acuse de confirmación del servidor y la app elimina el elemento de SQLite tras mostrarlo como confirmado; `error` conserva el elemento con motivo; `no_procede` de la señal es terminal y también sale de la cola, conservando la app el último resultado para mostrarlo. La respuesta incluye `serverTime`, `clockOffsetMs`, `tripState` (con `sheetState`) y `sheetRevision` para que la app refresque la hoja si cambió.
- **Web solo muestra lo sincronizado**: la evidencia lee `delivery_events`; la cola pendiente vive solo en el teléfono hasta que el servidor confirma.

### Evidencia web, mostrador y roles (`E03-S4`)

| Operación | Método y ruta | Acceso | Comportamiento clave |
|---|---|---|---|
| Listar viajes con paradas de entrega | `GET /api/v1/deliveries/evidence/trips` | `supervisor`, `dueño` | Filtros `search` (folio ERP, viaje, unidad), `date` (fecha operativa, hoy por defecto en `APP_TIMEZONE`), `unitId`, `channel`, `status`; paginación por cursor; solo viajes con paradas `entrega`; devuelve conteos de pedidos con evidencia y canales. |
| Detalle de evidencia del viaje | `GET /api/v1/deliveries/evidence/trips/:tripId` | `supervisor`, `dueño` | Viaje, veredicto con `frozenAt`, tripulación vigente, historial `crew_corrected`, elegibilidad de mostrador y corrección, paradas de entrega con pedidos y `event` o `null`; cada evento resuelve `operator` de la tripulación vigente y la URL autenticada de firma o foto. |
| Imagen de firma | `GET /api/v1/deliveries/signatures/:signatureId/image` | `supervisor`, `dueño` | Genera y sirve `image/svg+xml` a partir de `strokes`; `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`. |
| Fotografía del documento | `GET /api/v1/deliveries/photos/:photoId/content` | `supervisor`, `dueño` | Sirve el binario almacenado con su `media_type`, las mismas cabeceras privadas y `Content-Disposition: inline`. |
| Viajes elegibles para mostrador | `GET /api/v1/deliveries/counter/eligible-trips` | `supervisor` | Viajes `en_curso` o `cerrado` con `trip_verdicts` ausente o `frozen_at IS NULL`, con pedidos cubiertos y motivos de exclusión. |
| Subir foto de mostrador | `POST /api/v1/deliveries/counter/photos` | `supervisor` | Cuerpo binario JPEG/PNG/WebP; máximo 10 MiB; valida firma mágica y `sha256`; devuelve `photoId` y metadatos. La foto queda inmutable aunque el guardado posterior falle; se puede reintentar con el mismo `photoId`. |
| Guardar captura en mostrador | `POST /api/v1/deliveries/counter` | `supervisor` | `{ tripId, orderIds[], photoId, observation? }`; sin campo de fecha; valida elegibilidad y que todos los pedidos cubran el viaje y no tengan evento ni estén cancelados; registra un evento por pedido con `occurred_at = received_at = now()` del servidor, canal `mostrador`, tipo `foto_documento`, autor de sesión y `observation` replicada; la misma foto solo puede usarse en esa captura. |

**Rechazos explícitos de mostrador:** viaje `asignado` o `cancelado` → `409 COUNTER_TRIP_NOT_ELIGIBLE`; veredicto congelado → `409 TRIP_VERDICT_FROZEN`; foto ausente o desconocida → `404 DELIVERY_PHOTO_NOT_FOUND`; pedido ajeno o de parada no `entrega` → `409 DELIVERY_ORDER_NOT_IN_TRIP`; pedido `cancelado` → `409 DELIVERY_ORDER_CANCELLED`; pedido con evento → `409 DELIVERY_EVENT_ALREADY_EXISTS`; foto ya usada → `409 DELIVERY_PHOTO_ALREADY_USED`. No hay endpoints de edición ni borrado de evidencia.

### Señal de cierre sugerido y corrección de tripulación (`E03-S3`, `E03-S5`)

- **Señal en el lote de sincronización (`CloseSignalInput`)**: `{ id UUIDv7, tripId, capturedAt }`, donde `capturedAt` es hora cruda del teléfono. El servidor calcula `capturedAtCorregido = capturedAt + (serverNow - deviceNow)` y usa el corregido para toda la evaluación; guarda el crudo, el offset y el corregido. Evaluación por elemento en transacción:
  1. Si `capturedAtCorregido > serverNow + 5 min` → error permanente `CLOSE_SIGNAL_TIME_IN_FUTURE`; si el viaje no está `en_curso` → `no_procede` con `trip_no_en_curso` (incluye viaje ya cerrado o cancelado); si `tripId` no es `published_trip_id` de la credencial → `no_procede` con `trip_no_publicado`.
  2. Si no hay corralón activo o la telemetría preferida de la unidad no prueba el corralón en la ventana de evaluación → `no_procede` con `sin_prueba_corralon`. La ventana es `[capturedAtCorregido - 5 min, capturedAtCorregido + 2 min]` con puntos válidos, `classifyPreferred` de `E05` sobre la ventana más vecinos de preferencia ±90 s, y distancia haversine al corralón ≤ `radius_m` (misma geometría de `E05`). La señal no crea un punto de telemetría.
  3. Compuerta `closeGateAt(planned_departure_at, planned_return_at)`; `gateAt = null` se trata como antes de la compuerta, igual que `E05`. Si `capturedAtCorregido >= gateAt` → `no_procede` con `en_o_despues_de_compuerta`.
  4. Si pasa todo y no hay alerta activa con `dedupe_key = cierre_sugerido:<tripId>`, inserta alerta `cierre_sugerido` con `origin_time = capturedAtCorregido`, `detail` con `signalId`, `mobileDeviceId`, `deviceAlias`, `capturedAt` corregido, `deviceCapturedAt` crudo, `clockOffsetMs`, `receivedAt`, `gateAt`, `plannedReturnAt`, `source: 'senal_operador'` y el `pointId` de la evidencia preferida, consumiendo `seq` por `openAlert`. Si ya hay alerta activa, la mantiene y devuelve su id con `alert_opened: false`. Nunca llama a `closeTrip` ni escribe `trips.closed_at`, `closed_by` o `close_source`. El cierre automático de `E05` por puntos de telemetría (incluido el teléfono como respaldo) sigue su propia regla y no es la señal del operador.
  5. Persiste `mobile_close_signals` con `outcome`, `reason_code`, `alert_id`, `alert_opened`, `captured_at` corregido, `device_captured_at` crudo y `clock_offset_ms`; un reintento con el mismo `id` devuelve el resultado guardado con `duplicate: true`. `no_procede` es terminal para la cola; `aceptada` deja el viaje en `en_curso` y muestra el texto de supervisor confirmará el cierre.
- **Corrección de tripulación**: `PATCH /api/v1/dispatch/trips/:id/crew` (E02) se extiende de forma aditiva con `reason?` (texto libre, 1..500, opcional, recortado). Sigue siendo exclusivo de `supervisor`; `unitId` distinto responde `409 TRIP_UNIT_IMMUTABLE`; `asignado` y `en_curso` conservan la regla actual; `cerrado` se acepta solo si el veredicto no tiene `frozen_at`; `cancelado` responde `409 TRIP_NOT_EDITABLE_IN_STATUS`; `cerrado` congelado responde `409 TRIP_VERDICT_FROZEN`. En `cerrado` no aplica la comprobación de operador ocupado en otro viaje abierto. El evento `dispatch_events:crew_corrected` guarda `previous`/`next` de operador y ayudantes, `reason`, `author_id` y `created_at`; `dispatch_events` es append-only por trigger. No se modifica `trip_verdicts`, paradas, pedidos, ruta ni horas; los eventos de entrega no se reescriben y `operator` se resuelve siempre de la tripulación vigente. `dueño` lee la tripulación y el historial en `GET /api/v1/deliveries/evidence/trips/:tripId`, sin acción de escritura.

### Permisos y rutas web

| Superficie | `supervisor` | `dueño` | `vendedor` | `administrador` |
|---|---|---|---|---|
| `/entregas` (`Evidencia`) | consulta y acciones de ficha | solo lectura, misma tabla, ficha, imágenes e historial | redirige a `/mostrador`; API `403 FORBIDDEN` | redirige a `/admin/cuentas`; API `403 FORBIDDEN` |
| `/entregas/mostrador` | captura | redirige a `/entregas`; API `403` | sin acceso | sin acceso |
| `/entregas/telefonos` | administra teléfonos | redirige a `/entregas`; API `403` | sin acceso | sin acceso |
| `PATCH /api/v1/dispatch/trips/:id/crew` | única escritura | solo lectura vía evidencia | sin acceso | sin acceso |
| `/api/v1/mobile/*` | no usa cookie | no usa cookie | no usa cookie | no usa cookie | credencial de dispositivo, alcance limitado a hoja de ruta, sincronización y estado de cola |

### Contrato de lectura para E08

`E03` emite la vista `delivery_event_analysis_v` con `delivery_event_id`, `order_id`, `trip_id`, `occurred_at`, `received_at`, `channel`, `evidence` (tipo `firma|foto_documento`), `signature_id` y `photo_id`. El DTO de lectura de `E03` para `E08` es `DeliveryEventForAnalysis`:

```text
DeliveryEventForAnalysis {
  orderId, eventId, occurredAt, channel, evidenceType, evidenceReference, receivedAt
}
```

El mapeo al DTO existente de `E08` es `deliveryEvent = { occurredAt, channel, evidence: evidenceType } | null`; `occurredAt` es `delivery_events.occurred_at` ya corregido por el offset del teléfono (o `now()` del servidor en mostrador), `evidence` conserva el tipo `string | null` ya construido y la ausencia de evento sigue siendo `null`. El tiempo crudo y el offset no se exponen a `E08`: quedan en `delivery_events` para auditoría. `evidenceReference` (`firma:<id>` o `foto:<id>`) y las URLs autenticadas quedan disponibles en `delivery_event_analysis_v` y en la API de evidencia, pero `E08` no las exige ni las muestra hoy. `E08` no cambia ahora: `builder.ts` sigue escribiendo `null`, y la ruta positiva futura consistirá en consultar la vista por `orderIds` en `loadStops` y llenar `{ occurredAt, channel, evidence }` sin agregar motivos de incompletitud ni modificar `complete`/`comparable`; el congelamiento por componentes de `E08` sigue mandando sobre resúmenes ya calculados.

## Data schema and migrations

```mermaid
erDiagram
  MOBILE_DEVICES ||--o{ MOBILE_DEVICE_CREDENTIALS : "emite"
  MOBILE_DEVICES ||--o{ MOBILE_PAIRING_CODES : "emite"
  MOBILE_DEVICES ||--o{ MOBILE_PUBLICATIONS : "publica"
  MOBILE_DEVICES ||--o{ MOBILE_DISCARD_INSTRUCTIONS : "recibe"
  TRIPS ||--o{ MOBILE_PAIRING_CODES : "destino"
  TRIPS ||--o{ MOBILE_PUBLICATIONS : "publicado"
  TRIPS ||--o{ MOBILE_DEVICES : "vigente"
  TRIPS ||--o{ DELIVERY_EVENTS : "contiene"
  TRIPS ||--o{ MOBILE_CLOSE_SIGNALS : "evalua"
  ORDERS ||--o| DELIVERY_EVENTS : "un evento"
  TRIP_STOPS ||--o{ DELIVERY_EVENTS : "parada"
  DELIVERY_SIGNATURES ||--o{ DELIVERY_EVENTS : "firma compartida"
  DELIVERY_DOCUMENT_PHOTOS ||--o{ DELIVERY_EVENTS : "foto compartida"
  MOBILE_DEVICES ||--o{ DELIVERY_SIGNATURES : "captura"
  MOBILE_DEVICES ||--o{ MOBILE_CLOSE_SIGNALS : "origina"
  MOBILE_DEVICES ||--o{ MOBILE_POINT_CLOCK_AUDIT : "audita reloj"
  USERS ||--o{ DELIVERY_EVENTS : "autor mostrador"
```

### Tablas y reglas de integridad

| Tabla | Columnas clave y restricciones | Índices y reglas |
|---|---|---|
| `mobile_devices` | `id UUID PK`, `alias TEXT`, `status` (`pendiente_canje|vinculado|revocado`), `published_trip_id` FK `trips`, `published_at`, `app_version`, `app_build`, `device_model`, `os_version`, `last_contact_at`, `last_sync_at`, `last_queue_count/pending/error/deliveries/points/close_signals/oldest_at/reported_at`, `last_revoked_at/by`, auditoría `created_by/at`, `updated_by/at`. `CHECK` de total de cola = pendientes + errores, `vinculado` exige viaje publicado. | `mobile_devices_status_idx`; `mobile_devices_published_trip_idx`; índice parcial único `mobile_devices_active_trip_uidx (published_trip_id) WHERE status = 'vinculado' AND published_trip_id IS NOT NULL` (migración `202612260005`). No guarda token ni cuenta de operador. |
| `mobile_device_credentials` | `id`, `mobile_device_id` FK, `token_hash BYTEA UNIQUE` (32 bytes), `client_id UUID`, `issued_at`, `revoked_at`, `revoked_by`, `revoke_reason` (`revocacion|revinculacion`). | Índice parcial único `mobile_device_credentials_active_uidx (mobile_device_id) WHERE revoked_at IS NULL`: una credencial activa por teléfono. Conserva hashes revocados para responder `MOBILE_DEVICE_REVOKED`. |
| `mobile_pairing_codes` | `id`, `mobile_device_id`, `trip_id`, `code_hash BYTEA UNIQUE`, `created_by`, `created_at`, `expires_at`, `consumed_at`, `consumed_by_credential_id`, `invalidated_at/by`, `invalidation_reason` (`reemitido|revocado`). `CHECK` de vigencia positiva, consumo e invalidación excluyentes. | Índice parcial único `mobile_pairing_codes_active_uidx (mobile_device_id) WHERE consumed_at IS NULL AND invalidated_at IS NULL`: un solo código activo. `mobile_pairing_codes_trip_active_idx` para viaje. |
| `mobile_publications` | `PK (mobile_device_id, trip_id)`, `first_published_at`, `last_published_at`, `last_credential_id`. | Prueba que un viaje fue publicado a ese teléfono; habilita sincronizar cola de viajes de la misma unidad tras re-vincular. |
| `mobile_discard_instructions` | `id`, `mobile_device_id`, `quantity >= 1`, `known_queue_count >= 1`, `requested_by`, `requested_at`, `delivered_at`, `delivered_credential_id`, `applied_at`, `applied_count`, `applied_remaining_count`; `quantity <= known_queue_count`; aplicación coherente con entrega y `applied_count <= quantity`. | `mobile_discard_instructions_device_idx`; índice parcial de pendientes de entrega. No hay `DELETE` remoto de la cola. |
| `delivery_signatures` | `id UUID PK` (UUIDv7 del dispositivo), `mobile_device_id`, `view_box_width/height`, `strokes JSONB`, `stroke_count` 1..8, `point_count` 2..2000, `sha256`, `byte_size` ≤ 64 KiB, `received_at`, `captured_at` corregido, `device_captured_at` crudo y `clock_offset_ms`; `CHECK captured_at = device_captured_at + clock_offset_ms`. | Trigger append-only (`UPDATE/DELETE/TRUNCATE`). La firma se comparte entre eventos de la parada y se conserva su primera captura. |
| `delivery_document_photos` | `id UUID PK DEFAULT uuidv7()`, `media_type` (`image/jpeg|image/png|image/webp`), `byte_size` 1..10 MiB, `sha256` 32 bytes, `content BYTEA`, `uploaded_by`, `uploaded_at`; `CHECK octet_length(content)=byte_size`. | Trigger append-only. Descarga solo por API autenticada. La foto es de mostrador y usa hora del servidor; no tiene tiempo crudo de dispositivo. |
| `delivery_events` | `id UUID PK` (UUIDv7 del dispositivo en campo; uuidv7 del servidor en mostrador), `order_id UNIQUE`, `trip_id`, `trip_stop_id`, `channel`, `evidence_type`, `occurred_at` corregido, `device_occurred_at` crudo, `clock_offset_ms`, `received_at`, `recipient_name/role/note`, `missing_items_note`, `counter_observation`, `signature_id`, `photo_id`, `mobile_device_id`, `recorded_by_user_id`. `CHECK` excluyente campo/mostrador, longitudes, `occurred_at = received_at` en mostrador y `delivery_events_clock_audit_ck` (campo exige crudo+offset y fórmula; mostrador ambos null). | `delivery_events_trip_idx`, `mobile_device_idx`, `signature_idx`, `photo_idx`, `received_idx`; triggers append-only. `UNIQUE(order_id)` garantiza un evento por pedido. |
| `mobile_close_signals` | `id UUID PK` (UUIDv7 del dispositivo), `mobile_device_id`, `trip_id`, `unit_id`, `captured_at` corregido, `device_captured_at` crudo, `clock_offset_ms`, `received_at`, `outcome` (`aceptada|no_procede`), `reason_code`, `alert_id`, `alert_opened`; `CHECK` de combinaciones, alerta obligatoria en aceptada y `captured_at = device_captured_at + clock_offset_ms`. | `mobile_close_signals_trip_idx`, `device_idx`; triggers append-only. No toca `trips`. |
| `mobile_point_clock_audit` | `point_id UUID PK` (id de `telemetry_points` aceptado), `mobile_device_id`, `mobile_credential_id`, `unit_id`, `device_captured_at` crudo, `clock_offset_ms`, `origin_time` corregido, `created_at` servidor; `CHECK origin_time = device_captured_at + clock_offset_ms`. | `mobile_point_clock_audit_device_idx`, `unit_idx`; triggers append-only. Auditoría de reloj de puntos sin cambiar `telemetry_points` de `E05`. |
| `delivery_event_analysis_v` | Vista de lectura: `delivery_event_id`, `order_id`, `trip_id`, `occurred_at`, `received_at`, `channel`, `evidence`, `signature_id`, `photo_id`. | Lectura estable para `E08`; no es tabla ni dispara recálculos. |

### Migraciones nuevas (`infra/migrations/`)

1. `202612260001_mobile_devices.sql`: crea `mobile_devices`, `mobile_device_credentials`, `mobile_pairing_codes`, `mobile_publications` y `mobile_discard_instructions` con sus índices. `down` las elimina en orden inverso. `SET lock_timeout='5s'` en ambas direcciones.
2. `202612260002_delivery_evidence.sql`: crea `delivery_signatures`, `delivery_document_photos`, `delivery_events`, la vista `delivery_event_analysis_v`, los triggers append-only con `delivery_reject_mutation()` y el índice `trips_evidence_list_idx`. `down` elimina vista, tablas, función con `CASCADE` e índice.
3. `202612260003_close_signals.sql`: crea `mobile_close_signals`, sus índices y triggers append-only con `mobile_close_signals_reject_mutation()`. `down` elimina tabla y función.
4. `202612260004_crew_correction_audit.sql`: crea `dispatch_events_reject_mutation()` y triggers append-only en `dispatch_events`. `down` elimina triggers y función. No cambia columnas de `dispatch_events`: `reason` viaja en `payload` JSONB.
5. `202612260005_mobile_single_phone_and_clock_audit.sql`: crea el índice parcial único `mobile_devices_active_trip_uidx (published_trip_id) WHERE status = 'vinculado' AND published_trip_id IS NOT NULL` (falla antes si ya hay duplicados vinculados); agrega `device_occurred_at` y `clock_offset_ms` a `delivery_events`, `captured_at`/`device_captured_at`/`clock_offset_ms` a `delivery_signatures`, `device_captured_at` y `clock_offset_ms` a `mobile_close_signals` con `CHECK` de fórmula y backfill de filas existentes; crea `mobile_point_clock_audit` con triggers append-only. `down` elimina todo en orden inverso y no toca migraciones aplicadas ni `telemetry_points`.

Las cinco se probaron en PostgreSQL 18 desechable (`gktest-pg`): ciclo completo de integración abajo → arriba → abajo → arriba de `apps/api/test/support/index.ts`; la suite `e02-despacho` pasó con las 38 migraciones aplicadas y la migración `202612260005` se ejecutó además dos veces abajo → arriba con `psql`. Ninguna lleva `empresa_id` y ninguna edita una migración ya aplicada.

## Component and state flows

### Emparejamiento, canje, revocación y publicación de otro viaje

```mermaid
sequenceDiagram
  actor S as Supervisor (web)
  participant API as apps/api (mobile + deliveries)
  participant DB as PostgreSQL 18
  participant M as App Android
  S->>API: POST /mobile-devices { alias?, tripId }
  API->>DB: verifica que tripId no esté ocupado por otro teléfono no revocado (published_trip_id o código activo vigente); si sí 409 MOBILE_TRIP_ALREADY_PAIRED
  API->>DB: INSERT mobile_devices(pendiente_canje) + pairing_code hash (10 min)
  API-->>S: device + code (una vez) + pairingUri
  M->>API: POST /mobile/pairing/redeem { code, clientId }
  API->>DB: lock code + device; valida hash, TTL, no usado, trip asignado|en_curso; revalida conflicto de teléfono único
  API->>DB: revoca credenciales activas; INSERT credencial (token hash, client_id); consume código; upsert mobile_publications; published_trip_id = code.trip_id
  API-->>M: token + routeSheet (sheetState) + sheetRevision + descartes entregados
  S->>API: POST /mobile-devices/:id/revoke
  API->>DB: status=revocado (libera mobile_devices_active_trip_uidx); revoca credencial; invalida códigos activos
  M->>API: GET /mobile/route-sheet (token viejo)
  API-->>M: 401 MOBILE_DEVICE_REVOKED (cola local intacta)
```

- **Un solo teléfono activo por viaje (`E03-OQ-1`):** `mobile_devices_active_trip_uidx` es un índice único parcial sobre `published_trip_id` para `status = 'vinculado'`. Un teléfono `pendiente_canje` no tiene credencial activa ni hoja operativa; su código activo vigente reserva el viaje y el canje revalida el conflicto antes de pasar a vinculado. Al crear emparejamiento, reemitir/publicar o canjear, si otro teléfono ya tiene el viaje vinculado o un código activo vigente para ese viaje, la API responde `409 MOBILE_TRIP_ALREADY_PAIRED`; la violación del índice en una carrera también se traduce a ese error. Para cambiar de teléfono se revoca el actual (que sale del índice y conserva su cola) y se crea/re-vincula el nuevo, o se publica otro viaje en el actual.
- **Reemitir antes de canjear:** `POST /pairing-codes` invalida el código anterior (`invalidation_reason='reemitido'`) e inserta uno nuevo en la misma transacción; el índice parcial único impide dos activos. Reemitir el mismo viaje en el mismo teléfono está permitido y no se considera conflicto.
- **Publicar otro viaje:** si el teléfono está `vinculado`, el código nuevo apunta al viaje nuevo; el `published_trip_id` y la credencial cambian solo en el canje. La app reemplaza la hoja visible con la `routeSheet` recibida y conserva la cola local keyed por `tripId`/`unitId`. Los elementos de la misma unidad siguen siendo elegibles; los de otra unidad quedan en cola para otra re-vinculación o descarte.
- **Re-vinculación:** un código nuevo canjeado por el mismo u otro teléfono sobre la misma fila `mobile_devices` rota la credencial y conserva `mobile_publications`; el alias operativo y el último conteo permanecen hasta el siguiente reporte. No se transfiere identidad de operador porque nunca se guardó en el dispositivo ni en la credencial. Si la fila estaba `revocado`, el canje la devuelve a `vinculado` y vuelve a ocupar el viaje en el índice único.
- **Cerrar o cancelar un viaje publicado (`E03-OQ-5`):** la lectura de la hoja deja de servirla como operativa y la marca `cerrada_solo_lectura` o `cancelada_solo_lectura` con capturas en falso; no revoca la credencial, no borra `published_trip_id` y no requiere worker ni cambio en `E05`/`E08`. La cola pendiente de un viaje cerrado o con veredicto congelado se sigue aceptando; la de un viaje cancelado sigue rechazada por `E03-REQ-36`. El supervisor publica el siguiente viaje o revoca el teléfono.

### Cola offline y sincronización

```mermaid
stateDiagram-v2
  [*] --> borrador_captura : Operador abre un pedido
  borrador_captura --> borrador_captura : Edita firma, nombre, rol/nota o faltantes
  borrador_captura --> guardado_local : Guardar entrega (sin espacio: sigue editable)
  guardado_local --> pendiente : INSERT queue_items + local_signatures (UUIDv7)
  pendiente --> sincronizando : Conectividad / apertura / reintento manual
  sincronizando --> sincronizado : Acuse del servidor (item sale de SQLite)
  sincronizando --> pendiente : Error transitorio (backoff 15s, 30s, 60s, luego 5 min)
  sincronizando --> error : Error permanente (motivo visible, se conserva)
  error --> sincronizando : Reintento manual
  sincronizado --> [*]
```

- **Esquema local SQLite** (definido en `contract.yaml`): `queue_items(id TEXT PK, kind, trip_id, unit_id, payload_json, status 'pendiente'|'error', error_code, error_message, attempts, captured_at, last_attempt_at)`; `local_signatures(id TEXT PK, payload_json, created_at)`; `route_sheet_cache(key='published', trip_id, unit_id, revision, payload_json, downloaded_at)`; `pending_discard_instructions(id TEXT PK, quantity, requested_at)`; `local_meta(clave/valor)` para último conteo y estado de UI. `sincronizado` no se persiste como historial: se muestra como acuse en memoria y la fila se elimina de `queue_items`.
- **Cadencia y GPS**: solo con viaje `en_curso` y credencial válida. La app inicia un servicio de ubicación en primer plano de Android (`expo-location` + `expo-task-manager`, notificación visible) y aplica una compuerta de cadencia: guarda un punto cada 60 s si la última velocidad conocida ≥ 5 km/h (movimiento) y cada 300 s si es menor o desconocida (detenido). Registra `accuracyM`, `hasFix`, velocidad en km/h y rumbo; nunca calcula ETA, alertas ni rutas ni llama a OSRM. Si falta permiso de ubicación, la captura de entregas sigue disponible y el indicador muestra `GPS sin permiso` con acceso a ajustes. Si el viaje deja de estar `en_curso` o la credencial se revoca, detiene el servicio.
- **Sin espacio**: presupuesto lógico de cola `20 MiB`; indicador porcentual persistente; banner al `≥ 80 %`; bloqueo de nuevos guardados cuando `≥ 95 %`, cuando el tamaño estimado excede el presupuesto o cuando SQLite devuelve `SQLITE_FULL`. El borrador actual (firma y campos) permanece editable en memoria; no se guarda a medias ni se descarta evidencia. Sincronizar elementos confirmados elimina filas y libera espacio; no existe botón de descarte en la app.
- **Descarte del supervisor (`E03-OQ-2`, hasta `quantity`)**: se registra una instrucción con `quantity`, autor, hora y `known_queue_count`; permanece pendiente hasta el siguiente canje. Al canjear, la respuesta entrega las instrucciones y la app las guarda en `pending_discard_instructions`. Después de intentar sincronizar los elementos elegibles de la unidad publicada, aplica cada instrucción en orden de `requested_at` sobre los `queue_items` restantes ordenados por `captured_at ASC, id ASC` (más antiguos primero, sin priorizar errores) y elimina hasta `quantity`; nunca descarta más de lo instruido ni fuera de la instrucción. Registra y envía `discardAcks` con `appliedCount` real y `remainingCount` en el siguiente `/mobile/sync`; el servidor marca `applied_at`, `applied_count` y `applied_remaining_count`. Si hay menos elementos disponibles, descarta los disponibles, `appliedCount < quantity` y se reporta el remanente. El contrato incluye pruebas de aceptación para 5→3, 2→5, sync previo, dos instrucciones y orden antiguo.
- **Reintentos**: automáticos al recuperar conectividad, al abrir la app con conexión, tras guardar con conexión y con backoff exponencial acotado para errores transitorios; manuales con `Reintentar sincronización` global y `Reintentar` por elemento en `error`. Un error permanente no se reintenta automáticamente para no entrar en bucle; el operador puede reintentarlo manualmente.
- **Reloj (`E03-OQ-3`)**: el lote envía `deviceNow` (hora del teléfono al enviar). El servidor calcula `clockOffsetMs = serverNow - deviceNow` y aplica `correctedAt = deviceCapturedAt + clockOffsetMs` a todo tiempo generado por el teléfono: `originTime` de puntos, `occurredAt` de eventos, `capturedAt` de firma y `capturedAt` de señal de cierre. Conserva el tiempo crudo y el offset para auditoría (`INV-2`): `mobile_point_clock_audit` para puntos (sin cambiar `telemetry_points` de `E05`), y las columnas `device_*` + `clock_offset_ms` en `delivery_events`, `delivery_signatures` y `mobile_close_signals`. `received_at` sigue siendo hora del servidor. La foto y el evento de mostrador usan `now()` del servidor. `E08` lee `delivery_events.occurred_at` ya corregido.

### Captura en mostrador y consulta de evidencia

```mermaid
flowchart TD
  A["Supervisor abre /entregas/mostrador"] --> B{"Viaje en_curso o cerrado y frozen_at IS NULL"}
  B -->|No| B1["409 COUNTER_TRIP_NOT_ELIGIBLE o TRIP_VERDICT_FROZEN"]
  B -->|Sí| C["Selecciona pedidos cubiertos y sube foto JPEG/PNG/WebP ≤ 10 MiB"]
  C --> D["POST /deliveries/counter/photos → photoId"]
  D --> E["POST /deliveries/counter { tripId, orderIds, photoId, observation? }"]
  E --> F{"Todos los pedidos son del viaje, no cancelados y sin evento"}
  F -->|No| F1["409 DELIVERY_ORDER_* / DELIVERY_EVENT_ALREADY_EXISTS"]
  F -->|Sí| G["Un delivery_event por pedido con occurred_at = received_at = now(), canal mostrador, foto_documento, autor de sesión"]
  G --> H["Evidencia inmutable visible para supervisor y dueño; E08 la lee como opcional"]
```

- El dueño nunca tiene acciones de captura, corrección, emparejamiento, revocación, descarte ni publicación; ve la misma tabla, ficha, imágenes, tripulación vigente e historial que el supervisor.
- `vendedor` y `administrador` no ven `Entregas` y la API responde `403 FORBIDDEN` en todas las rutas `/deliveries*` y `/mobile-devices*`.
- Las imágenes se sirven por API autenticada con `Cache-Control: private, no-store`; no existe URL pública ni campo `photoUrl` absoluto en la API.

### Señal de cierre sugerido y corrección de tripulación

```mermaid
sequenceDiagram
  actor O as Operador (app)
  participant API as apps/api
  participant T as packages/telemetry (E05)
  participant DB as PostgreSQL 18
  O->>API: POST /mobile/sync (closeSignals[{id,tripId,capturedAt crudo}])
  API->>DB: lock idempotencia; corrige capturedAt = crudo + (serverNow - deviceNow); valida viaje en_curso y published_trip_id; consulta corralón y puntos preferidos en ventana [corregido - 5m, corregido + 2m]
  alt falta prueba o gate vencido
    API->>DB: INSERT mobile_close_signals(no_procede, reason_code, captured_at corregido, device_captured_at crudo, clock_offset_ms)
    API-->>O: {status:'no_procede', reasonCode, message, capturedAt, deviceCapturedAt, clockOffsetMs}
  else prueba de corralón antes de la compuerta
    API->>T: openAlert(cierre_sugerido:<tripId>, origin_time=capturedAt corregido, detail con señal, crudo y offset)
    API->>DB: INSERT mobile_close_signals(aceptada, alert_id, captured_at corregido, device_captured_at crudo, clock_offset_ms)
    API-->>O: {status:'aceptada', alertOpened, alertId, message, capturedAt, deviceCapturedAt, clockOffsetMs}
  end
  Note over API,DB: Nunca llama a closeTrip ni escribe closed_at/closed_by/close_source
```

- **Corrección de tripulación**: `PATCH /api/v1/dispatch/trips/:id/crew` sobre `cerrado` con `frozen_at IS NULL` actualiza `trips.operator_id` y `trip_assistants`, inserta `dispatch_events:crew_corrected` con `previous`, `next`, `reason`, autor y hora; no toca `trip_verdicts`, paradas, pedidos, ruta, horas ni `delivery_events`. El historial se lee de `dispatch_events` ordenado por `created_at`; `dueño` lo ve en la ficha de evidencia.
- **Cierre efectivo**: sigue siendo la confirmación del supervisor en `E05` (`POST /api/v1/dispatch/trips/:id/close` o cierre automático por telemetría). La señal de `E03` solo abre o mantiene `cierre_sugerido`. Al cerrar o cancelar el viaje publicado, la hoja queda en solo lectura (`sheetState`) sin revocar la credencial y sin job de worker; una señal pendiente responde `no_procede` con `trip_no_en_curso`.

### Registro de versión de la app y actualización dirigida

- La app envía `X-GK-App-Version` y `X-GK-App-Build` en todas las llamadas móviles. El servidor compara contra `MOBILE_MIN_APP_VERSION` y `MOBILE_MIN_BUILD` y responde `426 APP_UPDATE_REQUIRED` con `{ minVersion, minBuild }` cuando el teléfono está por debajo. El `426` no borra la cola local ni la hoja; la app muestra el aviso de actualización y bloquea capturas nuevas hasta actualizar.
- **Decisión del dueño (`E03-OQ-4`):** la versión mínima se mantiene administrada por variables de entorno, sin pantalla de administrador en `E03`. Las variables quedaron cableadas en `.env.example` y en `infra/docker-compose.yml` (servicio `api`) para que el builder las lea.
- `GET /api/v1/mobile-devices` muestra `appVersion`, `appBuild` y `updateRequired` calculado contra la versión mínima vigente; el supervisor identifica teléfonos desactualizados y dirige la instalación del APK. El `administrador` publica la nueva build y fija la versión mínima en el despliegue. No hay actualización OTA ni EAS Update en v1.

## AI and probabilistic boundaries

No aplica: `E03` es captura determinista de firma, evidencia y sincronización; no usa modelos generativos, inferencia probabilística, RAG ni agentes. La única preferencia de fuente (`AD-31`) y el veredicto (`AD-38`) son reglas deterministas de `E05`.

## Requirement coverage 104/104

| Requisitos | Historia | Anclas principales |
|---|---|---|
| `E03-REQ-01`..`07` app, credencial, identidad desde viaje, emparejamiento por supervisor y código por viaje publicado | `E03-S1` | `AD-83`, `AD-84`, `AD-93`; `mobile_devices`, `mobile_pairing_codes`; `POST /api/v1/mobile-devices`, `POST /api/v1/mobile/pairing/redeem`; `X-GK-App-Version`; `mobile_devices_active_trip_uidx`, `MOBILE_TRIP_ALREADY_PAIRED` (`E03-OQ-1`) |
| `E03-REQ-08`..`21` canje, rechazo, revocación, re-vinculación, cola retenida, descarte, hoja de ruta offline | `E03-S1` | `AD-83`, `AD-84`, `AD-85`; `mobile_device_credentials`, `mobile_publications`, `mobile_discard_instructions`; `GET /api/v1/mobile/route-sheet` (`sheetState`), `POST /mobile-devices/:id/revoke`, `POST /mobile-devices/:id/discard-instructions`; descarte hasta `quantity` (`E03-OQ-2`); hoja solo lectura al cerrar/cancelar sin revocar credencial (`E03-OQ-5`) |
| `E03-REQ-22`..`31` captura por pedido, firma y nombre obligatorios, rol/nota y faltantes opcionales, edición solo al capturar, inmutabilidad | `E03-S2` | `AD-87`; `delivery_events`, `delivery_signatures`; triggers append-only; `FieldDeliveryEventInput`, `SignatureInput`; `POST /api/v1/mobile/sync`; `delivery_events_clock_audit_ck`, `delivery_signatures_clock_audit_ck` |
| `E03-REQ-32`..`45` un evento por pedido, firma compartida, no entregados sin evento, sin cambio de estado, canal/tipo, idempotencia UUIDv7, operador desde viaje, exposición E08 | `E03-S2` | `AD-87`, `AD-92`; `UNIQUE(order_id)`; `DeliveryEventEvidence` (`occurredAt` corregido, `deviceOccurredAt`, `clockOffsetMs`); `delivery_event_analysis_v`; `AnalysisDeliveryEvent` |
| `E03-REQ-46`..`55` UUIDv7, cola, sin señal, sincronización automática y manual, deduplicación, estado por elemento, errores conservados, web solo sincronizado y última sincronización | `E03-S3` | `AD-85`, `AD-86`; `queue_items`; `POST /mobile/sync`, `POST /mobile/queue-status`; `mobile_devices.last_queue_*`, `last_contact_at`, `last_sync_at` |
| `E03-REQ-56`..`66` GPS solo en curso, respaldo, cadencia 60/300, precisión/fix, fuente teléfono, normalizador único, hora corregida, >100 m inválida, preferencia localizador, sin ETA/OSRM, indicador y permisos | `E03-S3` | `AD-86`, `AD-93`; `PhonePointInput`; `normalizeAndStore` con `source:'telefono'`; `PHONE_MAX_ACCURACY_M`; `clockOffsetMs` y `mobile_point_clock_audit` (`E03-OQ-3`); servicio de ubicación Android |
| `E03-REQ-67`..`74` cierre sugerido en app, condiciones, prueba de corralón, antes/después de compuerta, no cierra, encolado y confirmación del supervisor | `E03-S5` | `AD-89`; `mobile_close_signals` (`captured_at` corregido, `device_captured_at`, `clock_offset_ms`); `CloseSignalInput`/`CloseSignalSyncResult`; `openAlert('cierre_sugerido')`; `closeGateAt`; sin `closeTrip` |
| `E03-REQ-75`..`85` mostrador solo supervisor, contingencia, foto obligatoria, canal/tipo, evento por pedido, ventana hasta congelar, autor/hora servidor, sin retroactiva, inmutable | `E03-S4` | `AD-88`; `delivery_document_photos`; `POST /deliveries/counter/photos`, `POST /deliveries/counter`; `GET /deliveries/counter/eligible-trips`; `TRIP_VERDICT_FROZEN` |
| `E03-REQ-86`..`93` consulta dueño/supervisor, contenido y firma/foto, solo lectura, rechazo a vendedor/administrador, mostrador exclusivo, aislamiento, E08 | `E03-S4` | `AD-91`, `AD-92`, `AD-87`; `GET /deliveries/evidence/trips`, `.../trips/:tripId`, `/signatures/:id/image`, `/photos/:id/content`; guards web; `delivery_event_analysis_v` |
| `E03-REQ-94`..`104` corrección de viaje cerrado hasta congelar, solo supervisor, unidad inmutable, rechazos, auditoría, evidencia intacta, identidad de tripulación corregida, historial append-only, sin cambios al resto, sin cuenta de operador | `E03-S5` | `AD-90`; `PATCH /dispatch/trips/:id/crew` extendido; `dispatch_events` append-only; `TRIP_VERDICT_FROZEN`, `TRIP_UNIT_IMMUTABLE`; `crewHistory` |
| `INV-1`, `INV-2`, `INV-6`, `INV-8`, `INV-10`, `INV-11`, `INV-13`, `INV-14`, `INV-15`, `INV-16`, `INV-17`, `INV-19` | `E03-S1`..`S5` | `conventions`, `AD-83`..`AD-93`, `tables_created_by_this_epic`, `schema_ownership`, `changes_required` y `requirements_anchor_map` de [contract.yaml](contract.yaml) |

Cobertura: `104/104` requisitos `E03-REQ-01`..`E03-REQ-104`, `5/5` historias `E03-S1`..`E03-S5`, `5/5` recorridos `E03-UJ-1`..`E03-UJ-5` y `12/12` invariantes tocados. `KR-1.2` no cambia umbral: el contrato no altera `trip_verdicts`, `coverage` ni `frozen_at`; aporta eventos y puntos que `E05`/`E08` leen.

## Invariants and decisions

### AD-83 — Credencial opaca de dispositivo y emparejamiento por código temporal de un solo uso

- **Binds:** `E03-S1`, `apps/mobile`, `auth/plugin.ts`
- **Prevents:** crear una cuenta o sesión de operador (`AD-5`), reutilizar la cookie web en la app, permitir códigos reutilizables o dos códigos activos, y que un teléfono prestado conserve acceso después de la revocación.
- **Rule:** La app se autentica con `Authorization: Bearer <token>` contra `mobile_device_credentials.token_hash` (SHA-256); no acepta cookie ni crea usuario. El supervisor emite un código `GK-XXXX-XXXX` de 10 minutos asociado a un viaje `asignado` o `en_curso`; se guarda solo su hash, un índice parcial único admite un código activo por teléfono y el canje es atómico: valida y consume el código, revoca credenciales activas, emite una credencial nueva y actualiza `published_trip_id`. **Enmienda `E03-OQ-1`:** un viaje admite como máximo un teléfono activo (no revocado); `mobile_devices_active_trip_uidx` lo garantiza y crear emparejamiento, reemitir/publicar o canjear contra un viaje ocupado por otro teléfono o con código activo ajeno responde `409 MOBILE_TRIP_ALREADY_PAIRED`; para cambiar de teléfono se revoca el actual y se re-vincula o empareja el nuevo, o se publica otro viaje en el actual. La revocación marca el teléfono y revoca la credencial en la misma transacción; el siguiente request recibe `401 MOBILE_DEVICE_REVOKED`. La credencial no expira sola. El token y `client_id` viven en SecureStore; `client_id` es identidad de la llave de contenido de `E05`, no identidad del operador.
- **Why:** `AD-5` prohíbe la sesión de operador y `E03-REQ-10`..`13` exigen corte inmediato; la credencial opaca en base da revocación sin caché y el código temporal acota el alta a un viaje publicado.

### AD-84 — La publicación del viaje es parte del emparejamiento y la hoja de ruta viaja con revisión

- **Binds:** `E03-S1`, `E03-S3`, `E02`
- **Prevents:** un segundo modelo de viajes en la app, una hoja de ruta congelada que quede obsoleta cuando `E02` corrige paradas antes de salir, y que publicar otro viaje borre la cola local.
- **Rule:** `mobile_devices.published_trip_id` es el único viaje visible y cambia solo al canjear un código válido; un viaje tiene como máximo un teléfono no revocado con ese `published_trip_id` (`mobile_devices_active_trip_uidx`, `E03-OQ-1`). `GET /api/v1/mobile/route-sheet` arma la hoja desde `trips`, `trip_stops`, `trip_stop_orders`, `orders` y la tripulación vigente; devuelve `sheetRevision` calculada del contenido, `sheetState` (`activa|cerrada_solo_lectura|cancelada_solo_lectura`) e incluye `canCaptureDeliveries`, `canCaptureGps` y `canSignalClose` (solo `en_curso`). **Enmienda `E03-OQ-5`:** cerrar o cancelar el viaje deja automáticamente la hoja en solo lectura con capturas deshabilitadas, sin revocar la credencial ni borrar `published_trip_id` y sin job de worker; la cola pendiente de un viaje cerrado o con veredicto congelado se sigue sincronizando. El canje y la sincronización devuelven la revisión vigente; si cambia, la app descarga y reemplaza la hoja cacheada sin tocar `queue_items`. La hoja no incluye ETA, geometría de ruta, distancias ni alertas. Publicar otro viaje emite código hacia otro viaje y conserva la cola local; reemitir el mismo viaje en el mismo teléfono está permitido.
- **Why:** `E03-REQ-19`..`21` y `E03-REQ-15` exigen offline y un solo viaje autorizado; `E02` sigue siendo dueño de paradas y viajes y `E03` no duplica su estado.

### AD-85 — Cola offline SQLite con UUIDv7, nada se descarta en silencio y el descarte es una instrucción del supervisor

- **Binds:** `E03-S1`, `E03-S2`, `E03-S3`, `E03-S5`, `apps/mobile`
- **Prevents:** pérdida silenciosa de evidencia, historial local infinito, borrado remoto sin contacto y bloqueos por almacenamiento que obliguen a descartar.
- **Rule:** La cola local en `expo-sqlite` guarda `queue_items` con `id` UUIDv7, `kind`, `trip_id`, `unit_id`, `payload_json`, `status` (`pendiente|error`), motivo, intentos y horas; las firmas viven en `local_signatures` y los descartes entregados en `pending_discard_instructions`. `sincronizado` es un acuse en memoria y la fila se elimina tras la confirmación del servidor. La app no ofrece descarte; el supervisor registra una instrucción con `quantity`, autor, hora y conteo conocido, que se entrega solo al re-vincular. **Enmienda `E03-OQ-2`:** después de sincronizar los elementos elegibles de la unidad publicada, la app aplica cada instrucción en orden de `requested_at` sobre los `queue_items` restantes ordenados por `captured_at ASC, id ASC` (más antiguos primero, sin priorizar errores) y elimina hasta `quantity`; nunca descarta más de lo instruido ni fuera de la instrucción. Registra `appliedCount` real y `remainingCount`; si hay menos disponibles, descarta los disponibles y lo reporta. La cola tiene presupuesto lógico de 20 MiB, aviso al 80 %, bloqueo de nuevos guardados al 95 % o al exceder el presupuesto o ante `SQLITE_FULL`, conservando el borrador actual editable. `POST /api/v1/mobile/queue-status` reporta el conteo actualizado que la web muestra como último conteo conocido con su hora.
- **Why:** `INV-14`, `E03-REQ-14`..`18`, `E03-REQ-52`, `E03-REQ-53` y `GAP-E03-UX-05`/`10` exigen conservar sin descarte silencioso y hacer visible el último conteo; la instrucción registrada permite al supervisor resolver pendientes no sincronizables sin borrado remoto.

### AD-86 — La sincronización móvil es un outbox idempotente que llama al normalizador único de E05

- **Binds:** `E03-S2`, `E03-S3`, `E05`, `E04` (efectos post-commit)
- **Prevents:** un segundo camino de escritura de telemetría (`AD-8`), puntos o eventos duplicados al reintentar, mezclar la hora del teléfono con la hora de origen y perder efectos de `E05` (cierre automático, veredicto, combustible) en los puntos del teléfono.
- **Rule:** `POST /api/v1/mobile/sync` procesa cada elemento en su propia transacción. Los eventos usan su `id` UUIDv7 como llave de idempotencia y `UNIQUE(order_id)` como unicidad; los puntos se convierten a `TelemetryEvent` con `source:'telefono'`, `identity: credential.client_id`, `imei:null`, `unitId: trip.unit_id`, `deviceId:null`, `originTime: capturedAt + (serverNow - deviceNow)` y se guardan solo con `normalizeAndStore`; después del commit se ejecutan los mismos efectos post-commit que el push interno de `E05` mediante un helper compartido (sin cambiar las reglas ni agregar un tercer disparador de cierre). **Enmienda `E03-OQ-3`:** la misma fórmula `capturedAt + (serverNow - deviceNow)` se aplica a `occurredAt` de eventos, `capturedAt` de firma y `capturedAt` de señal, además de `originTime` de puntos; el tiempo crudo y `clock_offset_ms` se conservan para auditoría (`mobile_point_clock_audit` para puntos, columnas `device_*`/`clock_offset_ms` en las tablas de evidencia y señal) y `received_at` sigue siendo hora del servidor. Un resultado `sincronizado` confirma y saca de la cola; un error de dominio es permanente y se conserva con motivo; un fallo de infraestructura responde 5xx y el reintento es idempotente. La sincronización solo acepta elementos de viajes de la unidad publicada que hayan sido publicados a ese teléfono (`mobile_publications`); el resto permanece local. Un viaje cerrado o con veredicto congelado sigue aceptando eventos y puntos pendientes.
- **Why:** `AD-8`, `AD-29`, `AD-31`, `INV-1`, `INV-2`, `INV-14`, `E03-REQ-46`..`64` y `E03-REQ-15` exigen una sola ingesta y reintentos sin duplicar; el helper compartido evita una segunda orquestación de `E05`.

### AD-87 — Evento de entrega append-only, firma vectorial compartida y foto de documento en PostgreSQL

- **Binds:** `E03-S2`, `E03-S4`, `E08`
- **Prevents:** editar o borrar evidencia (`INV-16`), guardar nota de faltantes sin firma, duplicar eventos por pedido, almacenar imágenes en un servicio externo o URL pública, y cambiar estados de pedidos de `E01`/`E02`.
- **Rule:** `delivery_events` tiene `id` UUID, `order_id UNIQUE`, `trip_id`, `trip_stop_id`, `channel` (`campo|mostrador`), `evidence_type` (`firma|foto_documento`), `occurred_at` (corregido en campo), `device_occurred_at` crudo, `clock_offset_ms`, `received_at`, campos de recepción, `signature_id` o `photo_id`, `mobile_device_id` o `recorded_by_user_id`; un `CHECK` excluyente garantiza coherencia campo/firma y mostrador/foto y `delivery_events_clock_audit_ck` exige crudo+offset y fórmula en campo, ambos nulos en mostrador; los triggers rechazan `UPDATE`, `DELETE` y `TRUNCATE`. `delivery_signatures` guarda `strokes` JSON validado, `captured_at` corregido, `device_captured_at` crudo y `clock_offset_ms` (`E03-OQ-3`), y se comparte entre eventos de la parada conservando su primera captura; `delivery_document_photos` guarda `BYTEA`, tipo, tamaño y `sha256` con límite 10 MiB y usa hora del servidor. La API sirve la firma como SVG generado y la foto como binario por rutas autenticadas con `Cache-Control: private, no-store`. El evento no guarda el operador: el DTO lo resuelve de `trips.operator_id` vigente. `E03` no actualiza `orders.status` ni llama a `closeTrip`.
- **Why:** `INV-8`, `INV-16`, `E03-REQ-22`..`45`, `E03-REQ-85`, `E03-REQ-87` y `E03-REQ-88` exigen inmutabilidad, canal/tipo y evidencia consultable; el patrón de foto de `E04`/`E07` evita un servicio de objetos nuevo (`AD-7`).

### AD-88 — La captura en mostrador es una operación del supervisor con hora del servidor y ventana hasta el congelamiento

- **Binds:** `E03-S4`, `E05`
- **Prevents:** fechas retroactivas, capturas fuera de la ventana de reconciliación, pedidos duplicados o ajenos, y que la web pida campos de recepción que el documento firmado ya contiene.
- **Rule:** `POST /api/v1/deliveries/counter` exige `supervisor` de sesión, `{ tripId, orderIds[], photoId, observation? }` y ningún campo de fecha. Valida en transacción que el viaje esté `en_curso` o `cerrado` con `trip_verdicts.frozen_at IS NULL`; rechaza `asignado`/`cancelado` con `409 COUNTER_TRIP_NOT_ELIGIBLE`, congelado con `409 TRIP_VERDICT_FROZEN`, pedidos fuera del viaje con `DELIVERY_ORDER_NOT_IN_TRIP`, cancelados con `DELIVERY_ORDER_CANCELLED`, con evento con `DELIVERY_EVENT_ALREADY_EXISTS` y foto usada con `DELIVERY_PHOTO_ALREADY_USED`. Crea un evento por pedido con `occurred_at = received_at = now()` del servidor, `channel='mostrador'`, `evidence_type='foto_documento'`, `recorded_by_user_id` de la sesión y `counter_observation` opcional; la misma foto queda referenciada por todos los eventos de la captura. No guarda `recipient_name`, `role`, `note` ni `missing_items_note` en mostrador.
- **Why:** `E03-REQ-75`..`85`, `E03-REQ-91`, `INV-18` y `GAP-E03-UX-04` exigen foto obligatoria, autor y hora del servidor, sin captura retroactiva y un evento por pedido cubierto; el dueño y el supervisor consultan, el vendedor y el administrador quedan fuera.

### AD-89 — La señal de cierre sugerido se evalúa en el servidor contra E05 y nunca cierra el viaje

- **Binds:** `E03-S5`, `E05`
- **Prevents:** convertir el botón de la app en un tercer disparador de cierre, escribir `close_source`/`closed_by`/`closed_at`, abrir `cierre_sugerido` sin prueba de telemetría y duplicar alertas o resultados al reintentar.
- **Rule:** `mobile_close_signals` es append-only e idempotente por `id` UUIDv7. **Enmienda `E03-OQ-3`:** el servidor corrige `capturedAt = crudo + (serverNow - deviceNow)` y evalúa con ese valor corregido, conservando `device_captured_at` crudo y `clock_offset_ms`. Al sincronizar, el servidor exige viaje `en_curso` y `published_trip_id` coincidente; `capturedAt` corregido no puede superar `serverNow + 5 min`; `sin_prueba_corralon` si no hay corralón activo o ningún punto preferido válido en `[capturedAtCorregido - 5 min, capturedAtCorregido + 2 min]` (con `classifyPreferred` sobre la ventana y vecinos ±90 s) está dentro del radio; `en_o_despues_de_compuerta` si `capturedAtCorregido >= closeGateAt(planned_departure_at, planned_return_at)`; si pasa, llama a `openAlert` con `type='cierre_sugerido'`, `dedupe_key='cierre_sugerido:<tripId>'`, `origin_time=capturedAtCorregido` y `detail` de la señal (corregido, crudo y offset), y persiste el resultado `aceptada`/`no_procede` con `alert_id` y `alert_opened`. No llama a `closeTrip` ni escribe columnas de cierre de `trips`. **Enmienda `E03-OQ-5`:** cerrar o cancelar el viaje publicado deja la hoja en solo lectura sin revocar la credencial; una señal pendiente de un viaje ya no `en_curso` responde `no_procede` con `trip_no_en_curso`. El cierre automático de `E05` por telemetría sigue su regla propia (también con puntos del teléfono como respaldo) y el cierre efectivo manual es del supervisor en `apps/web`.
- **Why:** `E03-REQ-67`..`74`, `INV-3`, `AD-37` y `GAP-E03-UX-08` exigen señal y confirmación del supervisor sin tercer disparador; `E05` conserva la compuerta y la alerta.

### AD-90 — La corrección de tripulación de un viaje cerrado es una extensión aditiva de E02 con bitácora append-only

- **Binds:** `E03-S5`, `E02`, `E05`
- **Prevents:** reasignar la unidad de un viaje ocurrido (`INV-19`), corregir después de congelar el veredicto o sobre un viaje cancelado, reescribir la evidencia de entrega y perder la trazabilidad de quién corrigió y por qué.
- **Rule:** `PATCH /api/v1/dispatch/trips/:id/crew` conserva `supervisor` como único rol, `unitId` distinto → `409 TRIP_UNIT_IMMUTABLE` y `asignado|en_curso` con la regla actual. Agrega `cerrado` solo si `trip_verdicts` no tiene `frozen_at`; `cerrado` congelado → `409 TRIP_VERDICT_FROZEN`; `cancelado` → `409 TRIP_NOT_EDITABLE_IN_STATUS`; en `cerrado` no evalúa operador ocupado. Acepta `reason?` (1..500) y escribe `dispatch_events:crew_corrected` con `previous`, `next`, `reason`, `author_id` y `created_at`; la migración `202612260004` hace `dispatch_events` append-only. No modifica `delivery_events`, `trip_verdicts`, paradas, pedidos, ruta ni horas. El operador de los eventos de entrega se resuelve de la tripulación vigente en toda lectura.
- **Why:** `INV-19`, `E03-REQ-94`..`104`, `AD-28` y `OQ-6` exigen corregir personas sin cambiar unidad y sin reescribir evidencia; el historial en `dispatch_events` evita una segunda tabla de auditoría.

### AD-91 — Evidencia y teléfonos con permisos web explícitos y sin quinto rol

- **Binds:** `E03-S1`, `E03-S4`, `apps/web`, `apps/api`
- **Prevents:** que `vendedor` o `administrador` lean evidencia o teléfonos, que `dueño` capture o administre, y que la app use la cookie web.
- **Rule:** `/api/v1/deliveries/evidence*`, `/signatures/:id/image` y `/photos/:id/content` usan `config.roles=['supervisor','dueno']`; `/deliveries/counter*` y `/mobile-devices*` usan `['supervisor']`; `PATCH /dispatch/trips/:id/crew` sigue `['supervisor']`. `/api/v1/mobile/*` usa `auth:'device'` o `public` solo en el canje. En la web, `/entregas` acepta `supervisor` y `dueño`; `/entregas/mostrador` y `/entregas/telefonos` solo `supervisor`; `dueño` en rutas hijas redirige a `/entregas`; `vendedor` y `administrador` no ven la entrada y redirigen a `/mostrador` y `/admin/cuentas`. El dueño no renderiza acciones de escritura; la API las rechaza con `403 FORBIDDEN`.
- **Why:** `AD-14`, `E03-REQ-86`..`91`, `E03-REQ-95` y `GAP-E03-UX-09` fijan los roles de la épica sin agregar un quinto rol ni tocar la sesión web.

### AD-92 — Evidencia opcional para E08 sin cambiar su comportamiento construido

- **Binds:** `E03-S2`, `E03-S4`, `E08`
- **Prevents:** que `E03` bloquee o modifique `E08`, que la ausencia de evento marque incompleto un pedido y que la ruta positiva de `E08-REQ-26` dependa de un contrato no escrito.
- **Rule:** `E03` expone `delivery_event_analysis_v` y el DTO `DeliveryEventForAnalysis` con `orderId`, `eventId`, `occurredAt` (ya corregido en campo; `now()` del servidor en mostrador), `channel`, `evidenceType`, `evidenceReference` y `receivedAt`. `E08` lo consumirá cuando su constructor de resúmenes llame a la lectura por `orderIds` y mapee `orders[].deliveryEvent = { occurredAt, channel, evidence: evidenceType } | null`; la ausencia de fila deja `deliveryEvent=null`, no agrega motivo y no cambia `complete`/`comparable`. En esta épica `builder.ts` no cambia: `deliveryEvent` sigue en `null`; la ruta positiva futura se prueba creando un evento, recalculando un resumen no congelado y verificando `occurredAt` corregido, `channel` y `evidence`; un resumen ya congelado no se reescribe. El tiempo crudo y el offset quedan solo en `delivery_events` y no se exponen a `E08`.
- **Why:** `E03-REQ-44`, `E03-REQ-45`, `E03-REQ-93`, `E08-REQ-26`, `E08-REQ-27` y `GAP-E03-UX-11` exigen un contrato de lectura estable sin reabrir la compuerta FMC130/`E08` ni cambiar el DTO construido.

### AD-93 — Stack móvil fijado, distribución interna y versión mínima aplicada por el servidor

- **Binds:** `E03-S1`, `E03-S3`, `apps/mobile`, `apps/web`
- **Prevents:** que la app quede en una versión de React Native/Expo sin fijar, que teléfonos viejos sigan sincronizando con reglas nuevas y que la distribución dependa de Google Play o de actualizaciones OTA no controladas.
- **Rule:** `apps/mobile` usa Expo SDK 58 (`expo 58.1.5`), React Native `0.88.2`, React `19.3.0` y los módulos compatibles de [Stack](#stack); TypeScript ESM. Se distribuye como APK firmado por el keystore de la empresa mediante EAS Build con perfil `internal` y sideload controlado; no hay EAS Update ni OTA en v1. El servidor valida `X-GK-App-Version`/`X-GK-App-Build` en rutas móviles contra `MOBILE_MIN_APP_VERSION`/`MOBILE_MIN_BUILD` y responde `426 APP_UPDATE_REQUIRED` si el teléfono está por debajo; la app muestra el aviso sin borrar la cola y bloquea capturas nuevas. **Enmienda `E03-OQ-4`:** la versión mínima se mantiene administrada por variables de entorno, sin pantalla de administrador en `E03`; las variables se cablearon en `.env.example` e `infra/docker-compose.yml` (servicio `api`). La web `Teléfonos` muestra versión y `updateRequired`; el supervisor dirige la actualización y el administrador publica la build y fija la versión mínima en el despliegue. La app guarda credencial y `client_id` en `expo-secure-store`, desactiva backup de Android para ese almacén y no persiste secretos en SQLite ni logs.
- **Why:** `E03-REQ-01`, `E03-REQ-02`, `E03-REQ-13`, `E03-REQ-65`, `AD-5`, `AD-7` y `E03-OQ-11` exigen una base móvil concreta, distribución interna y una política de actualización verificable sin agregar servicios externos en tiempo de ejecución.

**Verificación de límites numéricos e invariantes:** ningún `AD-83`..`AD-93` (enmendados por `E03-OQ-1`..`5`) modifica el umbral de `KR-1.2` ni la definición de cobertura/veredicto de `E05`; los eventos y puntos de `E03` solo agregan datos que `E05` y `E08` leen. `INV-1` se cumple en el normalizador único; `INV-2` en la corrección de todo tiempo del teléfono con crudo y offset auditados en `mobile_point_clock_audit`, `delivery_events`, `delivery_signatures` y `mobile_close_signals`; `INV-8` e `INV-16` en los `CHECK` y triggers de `delivery_events`; `INV-14` en SQLite, UUIDv7 y descarte explícito “hasta `quantity`”; `INV-15` por `AD-1`; `INV-19` en la extensión de tripulación; `INV-17` porque `E03` no escribe `telemetry_points`.

## Stack

Versiones consultadas en npm registry el 2026-12-25 y compatibles con `expo@58.1.5` (`bundledNativeModules.json`):

| Name | Version | Nota |
|---|---|---|
| `expo` | `58.1.5` | SDK 58 fijado al abrir `E03`; Android. |
| `react-native` | `0.88.2` | Versión emparejada por Expo SDK 58; no se usa la última `0.89.1` para no romper módulos nativos. |
| `react` | `19.3.0` | Requerida por React Native `0.88.2`. |
| `expo-router` | `~58.1.2` | Pila simple de pantallas de la app. |
| `expo-secure-store` | `~58.0.4` | Credencial y `client_id`; Keystore de Android; sin backup. |
| `expo-sqlite` | `~58.0.20` | Cola local, firmas, hoja cacheada e instrucciones de descarte. |
| `expo-location` | `~58.0.24` | Captura GPS de respaldo y permisos de ubicación. |
| `expo-task-manager` | `~58.0.17` | Tarea de ubicación en segundo plano con servicio en primer plano. |
| `expo-camera` | `~58.0.15` | Escaneo de QR de emparejamiento; alternativa de código manual. |
| `expo-crypto` | `~58.0.9` | Aleatoriedad para UUIDv7 del dispositivo. |
| `expo-device` | `~58.0.5` | Modelo y versión de Android para metadatos del teléfono. |
| `expo-application` | `~58.1.2` | `versionName`/`versionCode` de la app. |
| `expo-network` | `~58.0.6` | Estado de conectividad para reintentos. |
| `@react-native-community/netinfo` | `12.0.1` | Detección de recuperación de conectividad. |
| `react-native-svg` | `15.16.0` | `signature-pad` y trazo vectorial. |
| `react-native-safe-area-context` | `~5.11.1` | Layout seguro de pantalla. |
| `react-native-screens` | `~4.31.0` | Navegación nativa. |
| `expo-build-properties` | `~58.0.12` | Configuración Android del build. |
| `qrcode` | `^1.5.4` | Render del QR en `apps/web`; solo presentación del `pairingUri`. |
| `eas-cli` | `28.5.0` | Herramienta de build/release `internal`; no es dependencia de runtime. |

`apps/api`, `apps/worker` y `packages/*` no agregan dependencias nuevas: reutilizan Fastify, `pg`, Zod, `packages/core`, `packages/telemetry` y `@geokontrol/fuel` ya fijados. Variables de entorno nuevas del servidor: `MOBILE_MIN_APP_VERSION` (semver, por defecto `1.0.0`) y `MOBILE_MIN_BUILD` (entero, por defecto `1`), ya cableadas en `.env.example` e `infra/docker-compose.yml` (servicio `api`). No se agregan secretos al repositorio.

## Spine impact and deferred

### Impacto en `arch-spine-geokontrol.md`

- **Índice de contratos (`Contract index`):** se actualizó la fila «Sincronización de la app y cola offline» de `open` a `decided`, con dueño `E03` y enlace a este documento y a [contract.yaml](contract.yaml) v1.1.0 (`AD-83`..`AD-93`). Se registraron además las filas de «Evento de entrega, firma/foto y evidencia web» y «Señal de cierre sugerido y corrección de tripulación de viaje cerrado». El delta v1.1.0 no agrega AD nuevos: enmienda `AD-83`, `AD-84`, `AD-85`, `AD-86`, `AD-87`, `AD-89`, `AD-92` y `AD-93` con `E03-OQ-1`..`5`.
- **`AD-14`:** se precisó, sin cambiar su regla, que el `supervisor` empareja/revoca teléfonos, captura mostrador y corrige tripulación; `supervisor` y `dueño` consultan la evidencia de `E03` en solo lectura; `vendedor` y `administrador` quedan fuera; el operador de `apps/mobile` sigue sin sesión (`AD-5`).
- **`Stack`:** la fila de React Native/Expo pasa a las versiones fijadas por `AD-93` y a distribución interna por APK/sideload, sin OTA; `MOBILE_MIN_APP_VERSION` y `MOBILE_MIN_BUILD` quedan documentadas en `.env.example` e `infra/docker-compose.yml` (servicio `api`).
- **Sin conflicto con `AD-1`..`AD-82`:** `AD-83`..`AD-93` no debilitan `AD-5`, `AD-8`, `AD-14`, `AD-37`, `AD-38` ni la compuerta FMC130/`E08`. `E03` no reabre `E07`/`E04`.

### Cambios exigidos a otras épicas (aditivos, detallados en `contract.yaml.changes_required`)

- **E02 — despacho:** extender `PATCH /api/v1/dispatch/trips/:id/crew` para `cerrado` con veredicto no congelado, `reason?` opcional y sin chequeo de operador ocupado en cerrado; conservar `TRIP_UNIT_IMMUTABLE` y toda la regla actual de `asignado|en_curso`; escribir `reason` en `dispatch_events:crew_corrected`. No se cambia `TripDetail`, `TripCrew`, `TripStop` ni `TripSummary`; la lectura de historial usa `dispatch_events`.
- **E05 — seguimiento:** sin cambio de contrato ni de reglas. Extraer un helper interno de orquestación post-commit usado por el push y por `POST /api/v1/mobile/sync` (mismos `startTrip`, `closeTrip` automático, recálculo de veredicto y encolado de fuel); `openAlert`, `closeGateAt` y `classifyPreferred` se consumen como están. La señal del operador no usa `closeTrip`. Confirmar que el helper conserva exactamente el comportamiento actual y que `telemetry_points` sigue siendo escrito solo por `normalizeAndStore`.
- **E08 — análisis:** sin cambio en esta épica. Se deja la vista `delivery_event_analysis_v` y el mapeo de `AD-92`; `occurredAt` de la vista es `delivery_events.occurred_at` ya corregido, y la ruta positiva futura de `E08-REQ-26` queda documentada para cuando `E08` adopte la lectura; no se toca la compuerta FMC130/`E08` ni `builder.ts` ahora.
- **E01/auth y `apps/web`:** agregar rutas `/entregas`, `/entregas/mostrador`, `/entregas/telefonos`, guard `supervisor`/`dueño` (dueño solo `/entregas`) y redirecciones de `vendedor`/`administrador`; ninguna ruta nueva de `E03` toca `gk_session` ni roles. `GET /api/v1/fuel/units` se reutiliza para el catálogo de unidades de filtros.
- **`apps/mobile`:** crear la app con el stack de [Stack](#stack), el esquema local de `AD-85`, el servicio de ubicación de `AD-86` y la versión mínima de `AD-93`; mostrar `MOBILE_TRIP_ALREADY_PAIRED`, guardar tiempo crudo de cada elemento y aplicar descarte “hasta `quantity`” por `captured_at ASC`.
- **`apps/worker`:** sin trabajos nuevos. La despublicación de hoja al cerrar/cancelar se evalúa en la lectura de la API y no requiere job; los códigos expirados se resuelven de forma perezosa; las particiones y el congelamiento siguen en `E05`.
- **Despliegue:** `.env.example` e `infra/docker-compose.yml` ya incluyen `MOBILE_MIN_APP_VERSION` y `MOBILE_MIN_BUILD` en el servicio `api`; el builder debe leerlas para la compuerta `426 APP_UPDATE_REQUIRED`.

### Diferido a `bmad-build`

- Estructura interna de `apps/api/src/mobile/` y `apps/api/src/deliveries/`, nombres exactos de archivos y componentes React de `apps/web` y `apps/mobile`.
- Generación del SVG de firma a partir de `strokes`, algoritmo exacto de normalización de trazos y pruebas de render.
- Implementación de la compuerta de cadencia GPS en el servicio de ubicación, manejo de permisos de Android 13/14 y detalles de UI de los 44/48 px.
- Estrategia de pruebas por endpoint (dobles de `Pool` o suite real) y juego de datos de integración para E03.
- Textos exactos de mensajes de error y microcopy: los fija `EXPERIENCE.md`; los códigos y resultados están en `contract.yaml`.
- Pantalla de administrador para cambiar la versión mínima: no se incluye en `E03`; se usa variable de entorno.

## Open questions

No quedan preguntas abiertas de arquitectura. Las cinco preguntas del diseño v1.0.0 fueron resueltas por el dueño el 2026-12-25 y aplicadas en este documento, en [contract.yaml](contract.yaml) v1.1.0, en los ADR y en la migración `202612260005`:

| Decisión | Pregunta original | Resolución del dueño | Aplicada en |
|---|---|---|---|
| `E03-OQ-1` | ¿Más de un teléfono por viaje? | Un solo teléfono activo (no revocado) por viaje publicado; conflicto `409 MOBILE_TRIP_ALREADY_PAIRED`; flujo de revocar/re-vincular o publicar otro viaje. | `AD-83`, `AD-84`, `mobile_devices_active_trip_uidx`, `publication.single_active_phone` |
| `E03-OQ-2` | ¿Descarte exacto o hasta `quantity`? | Hasta `quantity`, empezando por los más antiguos (`captured_at ASC, id ASC`), nunca más de lo instruido; se registra y reporta `appliedCount` real y `remainingCount`; si hay menos, se descartan los disponibles. | `AD-85`, `queue.discard_application`, `DiscardAckResult`, pruebas de aceptación en contrato |
| `E03-OQ-3` | ¿Corrección de reloj a más tiempos? | La fórmula `capturedAt + (serverNow - deviceNow)` aplica a puntos, eventos, firma y señal; se conservan crudo y offset para auditoría (`INV-2`); `E08` lee el `occurredAt` corregido. | `AD-86`, `AD-87`, `AD-89`, `AD-92`, `mobile_point_clock_audit`, columnas de reloj en evidencia/señal, `delivery_event_analysis_v` |
| `E03-OQ-4` | ¿Versión mínima por entorno o pantalla de administrador? | Se mantiene por `MOBILE_MIN_APP_VERSION` y `MOBILE_MIN_BUILD`; sin pantalla de administrador en `E03`; `426 APP_UPDATE_REQUIRED` sin cambios. | `AD-93`, `.env.example`, `infra/docker-compose.yml` (servicio `api`) |
| `E03-OQ-5` | ¿Cerrar/cancelar despublica y revoca el teléfono? | Despublica la hoja activa como solo lectura cerrada/cancelada sin revocar la credencial; la cola de viaje cerrado o con veredicto congelado se sigue sincronizando; el supervisor publica el siguiente viaje o revoca explícitamente. | `AD-84`, `AD-89`, `publication.sheet_lifecycle`, `MobileRouteSheet.sheetState`, `TripState.sheetState` |

Ninguna de estas decisiones cambia los invariantes, el contrato de `E02`/`E05`/`E08` ni las migraciones existentes; el delta se registra como versión aditiva `v1.1.0`.
