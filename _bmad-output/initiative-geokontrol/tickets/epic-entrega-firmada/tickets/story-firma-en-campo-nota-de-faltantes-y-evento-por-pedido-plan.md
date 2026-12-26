---
title: 'Firma en campo, nota de faltantes y evento por pedido'
type: feature
ticket: story-firma-en-campo-nota-de-faltantes-y-evento-por-pedido
created: '2026-12-25'
status: done
baseline_revision: 'd2fea59'
route: full
route_source: auto
risk: high
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/prd-epic-entrega-firmada/prd-epic-entrega-firmada.md
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/arch-epic-entrega-firmada.md
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/ux-epic-entrega-firmada.md
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/mockups/entrega-movil.html
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/mockups/entrega-web.html
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md
  - docs/decisions/adr-evento-de-entrega-append-only-y-evidencia-en-postgresql.md
  - docs/decisions/adr-e03-sincronizacion-normalizador-e05-y-cierre-sugerido.md
  - docs/decisions/adr-cola-offline-movil-y-descarte-por-instruccion.md
  - infra/migrations/202612260002_delivery_evidence.sql
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada.md
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/contract.yaml
  - infra/migrations/202612260005_mobile_single_phone_and_clock_audit.sql
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E03-REQ-22, E03-REQ-23, E03-REQ-24, E03-REQ-25, E03-REQ-26, E03-REQ-27, E03-REQ-28, E03-REQ-29, E03-REQ-30, E03-REQ-31, E03-REQ-32, E03-REQ-33, E03-REQ-34, E03-REQ-35, E03-REQ-36, E03-REQ-37, E03-REQ-38, E03-REQ-39, E03-REQ-40, E03-REQ-41, E03-REQ-42, E03-REQ-43, E03-REQ-44, E03-REQ-45, E03-REQ-92, INV-8, INV-15, INV-16, OKR-1

**Problem:** No existe captura de firma de campo, evento de entrega por pedido ni su sincronización idempotente; las entregas no dejan evidencia inmutable ni quedan disponibles como dato opcional para E08.

**Approach:** Implementar E03-S2 de extremo a extremo: DTOs/validaciones en core; procesamiento de firmas/eventos en `POST /api/v1/mobile/sync`, vista/DTO de análisis y lectura web de evidencia de campo solo lectura; captura táctil, firma compartida, estado sin firma, vista inmutable y cola local UUIDv7 en la app; pruebas core/API unitarias e integración PostgreSQL/móvil/web.

## Boundaries & Constraints

**Always:** INV-8 canal+tipo de evidencia; INV-15 aislamiento por despliegue sin `empresa_id`; INV-16 evidencia append-only e inmutable (firma, nombre, rol/nota y faltantes); un evento por pedido; firma compartida por parada; sin firma no hay evento ni nota sustituta; E03 no cambia `orders.status` ni `order_audit_events`; viaje `en_curso`/`cerrado` (incluye veredicto congelado) acepta evento pendiente, `asignado` y `cancelado` lo rechazan; operador resuelto de tripulación vigente, nunca del dispositivo; reloj corregido `raw + (serverNow - deviceNow)` con crudo y `clock_offset_ms`; `received_at` del servidor; UUIDv7 del cliente; idempotencia por `id`; E08 lee `occurred_at` corregido y ausencia no marca incompleto; nunca OSRM/ETA/alertas en móvil.

**Never:** E03-S3 completa (GPS/cola completa/closeSignals/discardAcks), E03-S4 (mostrador/foto de documento/historial completo/corrección de tripulación), E03-S5; tocar E05/E08/E07/E04 ni la compuerta FMC130/E08 (`builder.ts` sigue `deliveryEvent=null`); editar migraciones aplicadas; crear cuenta/sesión/rol de operador; escribir `telemetry_points`, `trip_verdicts`, `trips`, `orders`, `order_audit_events`; URL pública de firma.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E03-REQ-22..30, 92 | Captura campo | Trazo+nombre+rol/nota+faltantes; faltantes sin firma; editar/borrar antes | Guarda evento campo/firma; sin firma botón deshabilitado con razón y sin evento; guardado inmutable | `Falta la firma del cliente.` / `Falta el nombre de quien recibe.` |
| E03-REQ-31..35 | Compartida/parcial | Varios pedidos misma parada; uno no entregado; selección parcial | Evento propio con UUIDv7/occurredAt y mismo `signatureId`; no seleccionados/no entregados sin evento | Rechazo sin mutar otros |
| E03-REQ-36..37, 41..43 | Rechazos/idempotencia | Viaje `asignado`/`cancelado`, pedido cancelado/ajeno/parada especial, segundo evento, reintento mismo UUIDv7 | `DELIVERY_TRIP_NOT_STARTED`/`DELIVERY_TRIP_CANCELLED`/`DELIVERY_ORDER_CANCELLED`/`DELIVERY_ORDER_NOT_IN_TRIP`/`DELIVERY_EVENT_ALREADY_EXISTS`; reintento `duplicate:true` sin reescribir | Estado de pedido intacto; operador de `trips.operator_id` |
| E03-REQ-38..40, 44..45, OQ-3 | Reloj/evidencia/E08 | Crudo con offset; vista y pedido sin evento | `occurred_at`/`captured_at` corregidos + crudo + offset; `delivery_event_analysis_v` fila por evento; DTO `DeliveryEventForAnalysis` con referencia; sin fila `deliveryEvent=null` | Offset inválido/auditoría rechazados por CHECK; vista sin cambiar E08 |
| E03-REQ-92 | Roles web | Supervisor/dueño leen; vendedor/admin/dueño mutando | Evidencia solo lectura para supervisor/dueño; sin editar/borrar | `403 FORBIDDEN` para vendedor/admin |
| E03-REQ-30..31 | Inmutabilidad/migración | UPDATE/DELETE/TRUNCATE firma/evento; ciclo migraciones | Triggers rechazan mutaciones; ciclo reversible | `restrict_violation` |

</frozen-after-approval>

## Code Map

- `packages/core/src/mobile.ts` -- agregar enums/DTOs/constantes de firma, evento, evidencia, sync, análisis y helpers UUIDv7; exportar por `index.ts`.
- `apps/api/src/deliveries/{signature,events,evidence,routes}.ts` -- canonicalización/sha256/SVG de firma, procesamiento transaccional de eventos/firmas, lectura de `delivery_event_analysis_v`, DTO `DeliveryEventForAnalysis`, lectura web de evidencia de campo y `/signatures/:id/image`.
- `apps/api/src/mobile/routes.ts`, `apps/api/src/app.ts` -- `POST /api/v1/mobile/sync` (device+version+2 MiB), registro de `deliveries/routes.ts`; error handler `413 PAYLOAD_TOO_LARGE`.
- `infra/migrations/202612260002` y `202612260005` -- ya cubren tablas/triggers/vista/auditoría de reloj; verificar y no editar.
- `apps/mobile/src/logic/{uuidv7,capture,sync}.ts`, `src/storage/localDb.ts`, `src/api/client.ts` -- UUIDv7 con expo-crypto, reglas de captura/estado, guardado local firma/cola, envío sync, acuses/errores/reintento; extender SQLite existente sin romper S1.
- `apps/mobile/src/components/{SignaturePad,DeliveryCaptureSheet,ImmutableEventCard,NoSignatureState}.tsx`, `RouteSheetScreen.tsx`, `MobileApp.tsx` -- captura táctil/SVG, compartida, inmutable, sin firma, estados por pedido y navegación; mocks RN/SVG/Expo.
- `apps/web/src/pages/entregas/{EvidencePanel,EvidenceCard}.tsx`, `EntregasPage.tsx`, `src/lib/api.ts` -- tabla/detalle de evidencia de campo solo lectura por rol, sin editar/borrar; contrato `evidence-card` de campo.
- `apps/api/test/*`, `apps/api/test/integration/e03-entrega-campo-s2.test.ts`, `apps/mobile/test/*`, `apps/web/test/entregas-evidencia.test.tsx` -- unitarias/integración PostgreSQL, componentes móviles y web.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/mobile.ts` -- DTOs, schemas, constantes, UUIDv7, enums y errores de S2 -- contrato v1.1.0.
- [x] `apps/api/src/deliveries/*` -- firma canónica/sha256, procesamiento de evento/firma con reloj, vista/DTO de análisis y lectura de evidencia campo; rutas de lectura e imagen de firma -- REQ-30..45, 92.
- [x] `apps/api/src/mobile/routes.ts`, `app.ts` -- `POST /mobile/sync` eventos/firmas, validación, lote, transacción por ítem, body limit -- REQ-22..45.
- [x] `apps/mobile/src/*` -- captura táctil, validaciones, firma compartida, sin firma, vista inmutable, cola local/estado/reintento y sync -- REQ-22..40.
- [x] `apps/web/src/pages/entregas/*` -- Evidencia de campo tabla+detalle solo lectura para supervisor/dueño, evidencia-card sin editar/borrar -- REQ-44, 86..92 (parte campo).
- [x] pruebas core/API/móvil/web/integración PostgreSQL + verificación de migraciones existentes y ciclo -- matriz completa.
- [x] verificar con `pnpm -r typecheck`, `pnpm build`, suites afectadas y API completa en PostgreSQL 55432; commit en main; `deferred-work.md`; plan a `built`.

**Acceptance Criteria:**
- E03-REQ-22..45 y E03-REQ-92: captura campo, firma compartida, nota de faltantes amarrada, inmutabilidad, rechazos, idempotencia, reloj corregido y evidencia opcional para E08 se cumplen sin efectos colaterales.
- INV-8/INV-15/INV-16: canal/tipo coherentes, aislamiento por despliegue, evidencia solo inserción y rechazo de mutaciones en DB.
- App y web cumplen estados/microcopy de campo; E03-S3/S4/S5 y E08/E05/E07/E04 no se alteran.

## Implementation Notes

- 2026-12-25: Migraciones `202612260002` y `202612260005` revisadas contra E03-S2: cubren `delivery_signatures`, `delivery_events`, CHECK de canal/tipo/textos/fórmula de reloj, triggers append-only, vista `delivery_event_analysis_v`, `device_occurred_at/device_captured_at/clock_offset_ms`; no se editó ninguna aplicada ni se añadió migración nueva. El ciclo reversible se ejerció con `prepareDatabase` en la integración PostgreSQL.
- 2026-12-25: Core `packages/core/src/mobile.ts` amplía DTOs/esquemas/constantes de firma, evento de campo, sync, evidencia y análisis (incluye `toAnalysisDeliveryEvent` y `isUuidV7`); `SyncRequestSchema` tipado y `SyncRequestEnvelopeSchema` para validación por ítem del endpoint.
- 2026-12-25: API nueva en `apps/api/src/deliveries/` (`signature.ts`, `events.ts`, `evidence.ts`, `routes.ts`) y `apps/api/src/mobile/sync.ts`; `POST /api/v1/mobile/sync` con auth device, version gate, límite 2 MiB (`413 PAYLOAD_TOO_LARGE`), clock offset por lote, transacción por evento, locks de concurrencia por evento/pedido, firma canónica/sha256 reutilizable, idempotencia por UUIDv7 y rechazos de contrato. `points/closeSignals/discardAcks` se aceptan vacíos y quedan para S3/S5.
- 2026-12-25: `delivery_event_analysis_v` se lee con `DeliveryEventForAnalysis` (`occurredAt` corregido, canal, tipo, referencia `firma:<id>|foto:<id>`) y `toAnalysisDeliveryEvent`; `builder.ts` de E08 no se tocó (`deliveryEvent: null`) y la ausencia de evento no marca incompleto.
- 2026-12-25: App móvil: `SignaturePad`, `DeliveryCaptureSheet`, `NoSignatureState`, `ImmutableEventCard`, lógica `capture.ts`/`uuidv7.ts` (expo-crypto)/`sync.ts`; cola SQLite sobre `queue_items`/`local_signatures` con UUIDv7, firma compartida, nota de faltantes por pedido, estados pendiente/sincronizado/error y reintento automático (guardar con señal, reconexión, apertura) y manual; sin GPS/ETA/alertas/OSRM. `RouteSheetScreen` muestra estado por pedido, `Capturar entrega` y `Ver evento`.
- 2026-12-25: Web: `EvidencePanel`/`EvidenceCard` en `/entregas` con filtros básicos, tabla de viajes y detalle por pedido en solo lectura para supervisor y dueño; firma autenticada vía `GET /api/v1/deliveries/signatures/:id/image` (cabeceras privadas/no-store), sin editar/borrar; vendedor/administrador siguen rechazados por guard y `403 FORBIDDEN` en API. La captura en mostrador, foto de documento, historial completo de tripulación y corrección de tripulación quedan para S4/S5 (registrado en `deferred-work.md`).
- 2026-12-25: Pruebas añadidas: `packages/core/test/delivery.test.ts`, `apps/api/test/delivery-core.test.ts`, `apps/api/test/integration/e03-entrega-campo-s2.test.ts` (8 casos PostgreSQL: firma compartida, reloj/auditoría, idempotencia/reintento, rechazos, viaje cerrado congelado, triggers/CHECK, vista/DTO/E08/API evidencia/roles/imagen, concurrencia), `apps/mobile/test/delivery.test.tsx` (9 casos) y `apps/web/test/entregas-evidencia.test.tsx` (4 casos).
- 2026-12-25: Verificación ejecutada: `pnpm -r typecheck` OK (~17:40); `pnpm build` OK (~17:40, incluye Expo export); suites core 51/51, telemetry 205/205 y worker 117/117 (~17:41-17:42), web 317/317 (~17:41-17:42), mobile 23/23 (~17:41); suite completa API con PostgreSQL desechable en 55432: 43 archivos / 486 tests pasaron, 1 omitido (~17:42-17:47). Diferidos en `deferred-work.md`.
- 2026-12-25: Revisión `bmad-review` (adversarial, edge-case-hunter, verification-gap) y parches críticos aplicados: fecha calendario validada en filtros (`2026-02-31` → `400`), rechazo `400 VALIDATION_ERROR` de reloj fuera de rango INTEGER y de `points/closeSignals/discardAcks` no vacíos, propagación de errores inesperados de `buildRouteSheet` y actualización de la hoja con `tripState` del sync, normalización de UUID a minúsculas, mapeo de errores de datos PostgreSQL a error de ítem, join de evidencia acotado al viaje/parada, cursor inexistente rechazado, escape de `\` en búsqueda, firma no degenerada, pedidos cancelados excluidos de captura/firma compartida, validación local de payload/firma antes de armar lote, mutex de `runSync`, banner de error de sincronización, `Volver a la captura` en `Sin firma`, tope de 2000 puntos en release, fallback de pantalla de evento, cancelación/raza de peticiones web, paginación «Cargar más viajes» y fila de tabla accesible por teclado. Pruebas añadidas para esos casos; verificación final: `pnpm -r typecheck` y `pnpm build` OK (~18:03-18:05); core 52/52, telemetry 205/205, worker 117/117, web 318/318, mobile 25/25 (~18:04-18:06); API completa PostgreSQL: 43 archivos / 487 tests pasaron, 1 omitido (~18:06-18:10).

## Design Notes

- El endpoint `/mobile/sync` procesa solo `events[]`/`signatures[]`; acepta arrays vacíos de `points`/`closeSignals`/`discardAcks` y responde resultados vacíos para ellos hasta S3. Un error de dominio se devuelve por ítem; fallo de infraestructura responde 5xx.
- La firma se valida y persiste en la transacción del primer evento que la usa; el `sha256` cubre `{viewBoxWidth, viewBoxHeight, strokes}` canónico, no la hora. Reutilización por id con mismo hash conserva primera captura; hash distinto `SIGNATURE_ID_CONFLICT`.
- `received_at` y `serverNow` salen del reloj inyectable de la app (`options.mobile.now`); la corrección usa milisegundos enteros y fechas UTC.
- Web de S2 muestra evidencia de campo sincronizada (tabla + detalle + firma autenticada) reutilizando los DTOs de evidencia del contrato; mostrador/foto/historial de correcciones completos quedan para S4.

## Review Triage Log

- 2026-12-25 — Revisión `bmad-review` sobre `2075925` (adversarial, edge-case-hunter, verification-gap): 20 hallazgos adversariales, 16 edge-case y 9 verification-gap. **Parcheados como críticos**: rango de reloj/INTEGER y fechas calendario inválidas (`400` en vez de `500`); rechazo explícito de `points/closeSignals/discardAcks` no vacíos para no simular éxito; `tripState` del sync aplicado a la hoja y error de `buildRouteSheet` no silenciado; join de evidencia acotado a viaje/parada; UUID en minúsculas; errores PostgreSQL de datos como error de ítem; cursor inválido y escape de búsqueda; evidencia de firma no degenerada; pedidos cancelados fuera de captura/compartida; validación local de payloads y firmas; mutex de `runSync`; banner de error de sincronización; `Volver a la captura`; tope de puntos en release; fallback de evento; carreras de peticiones web, paginación y acceso por teclado. **Diferidos justificados** (registrados en `deferred-work.md`): proyección local de pedidos ya sincronizados tras reiniciar la app (el contrato no conserva historial completo en el teléfono), división automática de lotes >25 y backoff temporal (E03-S3), resolución de errores permanentes por descarte/instrucción (E03-S3/S1), coalescing de mover en `SignaturePad` (optimización), y prueba de montaje de `MobileApp` para auto-sync (cubierto el cableado por lógica/efectos y pruebas de `syncDeliveryQueue`).

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: sin errores.
- `pnpm build` -- expected: build de todos los paquetes y apps.
- `pnpm --filter @geokontrol/core test`, `pnpm --filter @geokontrol/telemetry test`, `pnpm --filter @geokontrol/worker test`, `pnpm --filter @geokontrol/mobile test`, `pnpm --filter @geokontrol/web test` -- expected: suites en verde.
- `docker run -d --rm --name gktest-pg -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine` y `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` -- expected: suite completa API + integración PostgreSQL en verde.
