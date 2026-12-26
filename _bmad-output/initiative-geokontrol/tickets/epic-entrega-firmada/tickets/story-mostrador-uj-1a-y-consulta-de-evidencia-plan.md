---
title: 'Mostrador UJ-1a y consulta de evidencia'
type: feature
ticket: story-mostrador-uj-1a-y-consulta-de-evidencia
created: '2026-12-25'
status: done
baseline_revision: '7cdd829'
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
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/mockups/entrega-web.html
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md
  - docs/decisions/adr-evento-de-entrega-append-only-y-evidencia-en-postgresql.md
  - docs/decisions/adr-foto-comprobante-en-postgresql.md
  - docs/decisions/adr-correccion-de-tripulacion-de-viaje-cerrado.md
  - docs/decisions/adr-e03-sincronizacion-normalizador-e05-y-cierre-sugerido.md
  - infra/migrations/202612260002_delivery_evidence.sql
  - infra/migrations/202612260004_crew_correction_audit.sql
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada.md
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/mockups/entrega-movil.html
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/contract.yaml
  - infra/migrations/202612260005_mobile_single_phone_and_clock_audit.sql
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E03-REQ-44, E03-REQ-75, E03-REQ-76, E03-REQ-77, E03-REQ-78, E03-REQ-79, E03-REQ-80, E03-REQ-81, E03-REQ-82, E03-REQ-83, E03-REQ-84, E03-REQ-85, E03-REQ-86, E03-REQ-87, E03-REQ-88, E03-REQ-89, E03-REQ-90, E03-REQ-91, E03-REQ-92, E03-REQ-93, INV-8, INV-15, INV-16, OKR-1

**Problem:** El supervisor aún no puede capturar en mostrador la entrega con fotografía obligatoria del documento firmado, y la evidencia web solo cubre campo: faltan foto autenticada, filtros por unidad, identidad de mostrador y la pantalla `/entregas/mostrador`.

**Approach:** Implementar E03-S4 de extremo a extremo: DTOs/errores en core; endpoints de mostrador (`eligible-trips`, subida de foto BYTEA y captura transaccional con un evento por pedido y foto compartida) y lectura de foto en `apps/api`; completar `/entregas` y `/entregas/mostrador` en `apps/web` con roles y estados; pruebas core, unitarias API, integración PostgreSQL y componente web.

## Boundaries & Constraints

**Always:** INV-8 canal y tipo de evidencia en cada evento; INV-15 aislamiento por despliegue sin `empresa_id`; INV-16 evento, firma y foto inmutables (solo inserción, triggers rechazan UPDATE/DELETE/TRUNCATE). Mostrador solo supervisor; evidencia y foto solo supervisor/dueño; vendedor y administrador `403 FORBIDDEN`. Viaje `en_curso` o `cerrado` con `trip_verdicts` ausente o `frozen_at IS NULL`; `asignado`/`cancelado` → `409 COUNTER_TRIP_NOT_ELIGIBLE`, congelado → `409 TRIP_VERDICT_FROZEN`. Foto obligatoria JPEG/PNG/WebP ≤10 MiB validada por firma mágica y sha256; `occurred_at = received_at = now()` del servidor; `recorded_by_user_id` de sesión; `mobile_device_id`, `signature_id` y campos de recepción nulos; `counter_observation` opcional 1..500 replicada; un evento por pedido y la misma foto respalda los pedidos de la misma solicitud; reutilizar foto en otra captura → `409 DELIVERY_PHOTO_ALREADY_USED`. E03 no cambia estados de pedidos ni escribe tablas de E05/E02/E04/E07.

**Never:** E03-S5 (forma de corrección de tripulación, `PATCH /crew`, señal de cierre sugerido); tocar E05/E08/E07/E04 ni `analysis/builder.ts` (sigue `deliveryEvent=null`); editar migraciones aplicadas; crear rol/cuenta/sesión de operador; URL pública de evidencia; OSRM/ETA/alertas; trabajos nuevos de worker; captura de mostrador en móvil.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E03-REQ-75..84 | Captura feliz | Supervisor, viaje `en_curso`/`cerrado` no congelado, foto JPEG/PNG/WebP, 2 pedidos, observación opcional | 201 `CounterCaptureResponse`: 2 eventos `mostrador`/`foto_documento` con mismo `photoId`, `occurred_at=received_at=now`, autor de sesión, recepción nula, observación replicada; pedidos sin cambio de estado | Sin fecha retroactiva; campo extra `occurredAt`/`date`/`recipientName` → `400 VALIDATION_ERROR` |
| E03-REQ-77, 81..82 | Rechazos de mostrador | `asignado`, `cancelado`, veredicto congelado, pedido ajeno/cancelado/con evento, foto desconocida/usada, foto inválida/grande/tipo no soportado | Rechazo explícito sin mutar evidencia | `COUNTER_TRIP_NOT_ELIGIBLE`, `TRIP_VERDICT_FROZEN`, `DELIVERY_ORDER_NOT_IN_TRIP`, `DELIVERY_ORDER_CANCELLED`, `DELIVERY_EVENT_ALREADY_EXISTS`, `DELIVERY_PHOTO_NOT_FOUND`, `DELIVERY_PHOTO_ALREADY_USED`, `DELIVERY_PHOTO_INVALID`/`TOO_LARGE`/`UNSUPPORTED_TYPE` |
| E03-REQ-85, 92 | Inmutabilidad/aislamiento | UPDATE/DELETE/TRUNCATE en `delivery_events`/`delivery_document_photos`; roles y token móvil | Triggers rechazan mutaciones; todas las consultas quedan en el despliegue | `restrict_violation`; `403 FORBIDDEN`/`401 UNAUTHORIZED` |
| E03-REQ-86..90 | Consulta y roles | Supervisor y dueño leen lista, detalle, firma y foto; dueño intenta capturar; vendedor/admin leen | Misma lista/ficha/imágenes autenticadas con cabeceras privadas; mostrador solo supervisor | `403`; dueño en web redirige a `/entregas`; vendedor/admin a su inicio |
| E03-REQ-44, 93 | E08 opcional | Evento de mostrador y de campo; pedido sin evento | Vista `delivery_event_analysis_v` y DTO con `occurredAt`, canal, tipo y referencia; mapeo `{occurredAt, channel, evidence}` o `null` | `builder.ts` intacto; ausencia no marca incompleto |
| E03-REQ-91 | UI mostrador/roles | `/entregas` evidencia y `/entregas/mostrador`; `?trip=`/`?order=`/`Escape` | Tabla/filtros/ficha/imágenes para supervisor y dueño; formulario mostrador solo supervisor con estados de error y guard; dueño sin acciones | Redirecciones por guard; `Sin permiso` en API 403 |

</frozen-after-approval>

## Code Map

- `packages/core/src/mobile.ts` -- ya tiene enums, constantes, `DeliveryEventEvidence`, `PhotoEvidenceRef`, `SignatureEvidenceRef`, DTOs de evidencia y `DeliveryEventForAnalysis`; agregar `DeliveryPhotoMetaSchema`, `CounterEligibleOrderSchema`, `CounterEligibleTripSchema`, `CounterEligibleTripsResponseSchema`, `CreateCounterCaptureRequestSchema` (`.strict()`, `orderIds` UUID sin duplicados, `observation` opcional 1..500 recortado → null), `CounterCaptureResponseSchema`, `DeliveryPhotoParamsSchema`. `errors.ts` ya trae los códigos de entrega/mostrador.
- `apps/api/src/deliveries/evidence.ts` -- exportar `TripListRow` y `mapTripSummary` para reutilización en elegibilidad; el detalle ya arma firma/foto, operador vigente, `recordedByUser`/`recordedByMobileDevice`, `crewHistory` y elegibilidad (`canCaptureCounter`, `canCorrectCrew`). No reescribir DTOs.
- `apps/api/src/deliveries/photo.ts` (nuevo) -- firma mágica JPEG/PNG/WebP, `validateDeliveryPhoto` (400/413/415), `deliveryPhotoSha256Hex`, `storeDeliveryPhoto` (INSERT `delivery_document_photos` con `uploaded_by` y `uploaded_at` del servidor, retorna `DeliveryPhotoMeta`) y `loadDeliveryPhotoBinary` (404 `DELIVERY_PHOTO_NOT_FOUND`).
- `apps/api/src/deliveries/counter.ts` (nuevo) -- `listCounterEligibleTrips` (viajes `en_curso`/`cerrado` con `trip_verdicts` ausente o `frozen_at IS NULL`, orden fecha/salida DESC, pedidos de paradas `entrega` con `hasEvent`/`eligible`/`reason`); `createCounterCapture` transaccional con advisory locks por viaje/foto/pedido, validación de estado/veredicto/foto/pedidos, `now()` único para `occurred_at=received_at`, `newUuidV7()`, INSERT por pedido con foto compartida y respuesta `CounterCaptureResponse`; mapear únicos/CHECK a errores de contrato.
- `apps/api/src/deliveries/routes.ts` -- registrar `GET /counter/eligible-trips` (supervisor), `POST /counter/photos` (supervisor, parser binario JPEG/PNG/WebP con `bodyLimit` 10 MiB, preParsing de tipo/tamaño), `POST /counter` (supervisor, body `CreateCounterCaptureRequestSchema`, 201), `GET /photos/:photoId/content` (supervisor/dueño, binario con cabeceras privadas). `apps/api/src/app.ts`: mapear 413/415 de `/api/v1/deliveries/counter/photos` a `DELIVERY_PHOTO_TOO_LARGE`/`DELIVERY_PHOTO_UNSUPPORTED_TYPE`.
- `infra/migrations/202612260002_delivery_evidence.sql`, `...0005`: ya cubren tablas, CHECK de canal/evidencia/tiempo/observación, triggers append-only, vista y auditoría de reloj; verificar sin editar. No se prevé migración nueva.
- `apps/web/src/lib/api.ts` -- métodos `listCounterEligibleTrips`, `uploadDeliveryPhoto` (POST binario), `createCounterCapture`, `getDeliveryPhotoDataUrl` (fetch autenticado → data URL); ya existen `listFuelUnits` y `getDeliverySignatureImage`.
- `apps/web/src/pages/entregas/EntregasPage.tsx` -- sustituir placeholder de mostrador por `CounterCapturePanel`; mantener guards/tabs/owner solo lectura.
- `apps/web/src/pages/entregas/EvidencePanel.tsx` -- filtro `Unidad` desde `GET /api/v1/fuel/units`, validación de fecha (`Indica una fecha válida.`), `?order=` resaltado, `Escape` cierra, franja de ventana de conciliación/congelado/cancelado/asignado, enlace `Capturar en mostrador` solo supervisor si elegible, `Historial de correcciones` y estados vacío/error/sin permiso.
- `apps/web/src/pages/entregas/EvidenceCard.tsx` -- imagen de fotografía autenticada (`Cargando fotografía…`, error con `Reintentar`, `Ver más grande`/`Cerrar vista`, alt con folio) además de la firma; mantener mostrador con `Observación`/`Autor`/`No capturado por separado · ver documento firmado` y solo lectura.
- `apps/web/src/pages/entregas/CounterCapturePanel.tsx` (nuevo) -- carga de viajes elegibles, `?trip=<id>` elegible/no elegible con rechazo específico vía detalle, selector `Viaje *`, casillas `Pedidos cubiertos *` con deshabilitados/motivos, foto obligatoria con vista previa/cámara/archivo, `Subiendo foto…`, error + `Reintentar`, observación opcional, resumen fijo canal/tipo/autor/hora servidor, guardado y franja ok con folios, mapeo de 400/403/409/404, reutilización de `photoId` si falla la captura, limpieza al guardar.
- `apps/api/test/delivery-core.test.ts`, `packages/core/test/delivery.test.ts` -- validaciones y unitarias de foto/elegibilidad/paginación/errores.
- `apps/api/test/integration/e03-mostrador-evidencia-s4.test.ts` (nuevo) -- PostgreSQL con usuarios de cuatro roles, viajes/estados/veredictos, pedidos, foto compartida, rechazos, inmutabilidad, consulta campo+mostrador, cabeceras, roles, vista E08 y ausencia.
- `apps/web/test/entregas-evidencia.test.tsx`, nuevo `entregas-s4.test.tsx` -- componentes/roles/estados.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/mobile.ts` -- DTOs, schemas y constantes de mostrador/foto/evidencia -- contrato v1.1.0.
- [x] `apps/api/src/deliveries/{photo,counter,routes,evidence}.ts` + `apps/api/src/app.ts` -- endpoints de mostrador, foto y lectura autenticada -- REQ-44, 75..93.
- [x] `apps/web/src/lib/api.ts` + `apps/web/src/pages/entregas/{EntregasPage,EvidencePanel,EvidenceCard,CounterCapturePanel}.tsx` -- evidencia completa y mostrador por rol -- REQ-75..93.
- [x] `packages/core/test/*`, `apps/api/test/*`, `apps/api/test/integration/e03-mostrador-evidencia-s4.test.ts`, `apps/web/test/entregas-*.test.tsx` -- cobertura de matriz, roles, límites, inmutabilidad e E08.
- [x] Verificación completa (`pnpm -r typecheck`, `pnpm build`, suites y API con PostgreSQL 55432), commit en `main`, plan en `built` y `deferred-work.md`.

**Acceptance Criteria:**
- E03-REQ-75..85: WHEN el supervisor sube una foto válida y captura pedidos elegibles de un viaje `en_curso`/`cerrado` sin congelar, the system shall crear un evento inmutable por pedido con canal `mostrador`, tipo `foto_documento`, misma foto, autor de sesión y hora del servidor, rechazando fuera de ventana, duplicados, cancelados, pedidos ajenos y foto reutilizada.
- E03-REQ-86..92: WHEN supervisor o dueño consultan evidencia o imágenes, the system shall servir solo lo sincronizado con cabeceras privadas y sin acciones de escritura para el dueño, mientras vendedor/administrador reciben 403 y redirección web.
- E03-REQ-44, 93: WHEN existe evento de campo o mostrador, the system shall exponerlo en `delivery_event_analysis_v`/`DeliveryEventForAnalysis` sin modificar `builder.ts`.

## Implementation Notes

- 2026-12-25: Migraciones `202612260002`, `202612260004` y `202612260005` revisadas contra S4: ya cubren `delivery_document_photos` (BYTEA, tipo, tamaño, sha256, `uploaded_by`), `delivery_events` (canal/tipo, campos de mostrador nulos, `occurred_at = received_at`, auditoría de reloj), triggers append-only, vista `delivery_event_analysis_v` y bitácora `dispatch_events`. No faltó nada; no se añadió migración ni se editó una aplicada. El ciclo reversible se ejerció vía `prepareDatabase` en la suite de integración.
- 2026-12-25: Core amplía `packages/core/src/mobile.ts` con `DeliveryPhotoMeta`, `DeliveryPhotoMediaType`, `CounterEligibleOrder/Trip`, `CounterEligibleTripsResponse`, `CreateCounterCaptureRequest` estricto (orderIds sin duplicados, observation 1..500 recortada→null), `CounterCaptureResponse` y `DeliveryPhotoParams`.
- 2026-12-25: API: nuevos `apps/api/src/deliveries/photo.ts` (firma mágica JPEG/PNG/WebP, límite 10 MiB, SHA-256, almacenamiento/lectura BYTEA) y `counter.ts` (elegibilidad y captura transaccional con advisory locks, UUIDv7 de servidor, `now()` único para `occurred_at=received_at`, foto compartida y `DELIVERY_PHOTO_ALREADY_USED`); rutas en `routes.ts` y mapeo 413/415 en `app.ts`. `evidence.ts` expone `TRIP_EVIDENCE_SELECT`/`mapTripSummary` para reutilizar el DTO de viaje. `POST /counter/photos` valida tipo/tamaño antes de leer el cuerpo y responde 201; `GET /photos/:id/content` sirve binario con cabeceras privadas.
- 2026-12-25: Web: `EvidencePanel` completo (filtro Unidad desde `/api/v1/fuel/units`, validación de fecha, `?trip`/`?order`, Escape, franja de ventana/congelado/cancelado/asignado, enlace `Capturar en mostrador` solo supervisor, tripulación vigente e historial); `EvidenceCard` con fotografía autenticada y estados de carga/error/ampliar; `CounterCapturePanel` en `/entregas/mostrador` solo supervisor con elegibilidad, rechazos específicos, pedidos cubiertos con exclusiones, foto obligatoria con vista previa/reintento, observación opcional, resumen fijo, guardado y limpieza; guards de S1 intactos y dueño sin acciones de escritura.
- 2026-12-25: Pruebas añadidas/actualizadas: `packages/core/test/delivery.test.ts` (S4), `apps/api/test/delivery-core.test.ts` (foto/UUIDv7), `apps/api/test/integration/e03-mostrador-evidencia-s4.test.ts` (8 casos PostgreSQL con usuarios de cuatro roles, campo+mostrador, foto compartida, rechazos, inmutabilidad, cabeceras, filtros/cursor, E08 y no efectos colaterales), `apps/web/test/entregas-s4.test.tsx` (8 casos) y ajuste de `entregas-evidencia.test.tsx` (supervisor ve el enlace de mostrador).
- 2026-12-25: Verificación ejecutada: `pnpm -r typecheck` OK (20:08-20:09); `pnpm build` OK (20:10, incluye Expo export); core 61/61 (20:11), telemetry 205/205 (20:11), analysis 18/18 (20:12), fuel 18/18 (20:12), worker 117/117 (20:13), web 326/326 (20:11-20:13), mobile 46/46 (20:11); suite completa API con PostgreSQL desechable en 55432: 47 archivos / 514 tests pasaron, 1 omitido (20:13-20:18).
- 2026-12-25: Revisión `bmad-review` (adversarial, edge-case-hunter, verification-gap) y parches críticos aplicados: deduplicación de `orderIds` sin distinguir mayúsculas; hora del servidor tomada dentro de la transacción tras los locks; `FOR SHARE` sobre viaje/veredicto/pedido para serializar congelamiento/cancelación concurrente; advisory locks de 64 bits (`hashtextextended`); eliminado `loadDeliveryPhotoMeta` sin uso; en web, `CounterCapturePanel` sincroniza `?trip` con el selector, evita selección obsoleta y carreras de carga, bloquea doble envío, conserva `photoId` si falla solo la captura, no limpia `uploadedPhotoId` en `DELIVERY_PHOTO_ALREADY_USED`, corrige FileReader/cámara y ofrece «Ver viajes elegibles»; `api.ts` infiere MIME por extensión y cachea la foto por `photoId`; `EvidencePanel` incluye la fecha en filtros activos y evita doble activación de fila; pruebas nuevas de concurrencia de foto/veredicto, viaje sin paradas de entrega, límite exacto 10 MiB, duplicados con distinto casing, preselección `?trip`, reintento con mismo `photoId`, MIME vacío, banner congelado y limpieza de fecha.
- 2026-12-25: Verificación tras parches: `pnpm -r typecheck` OK (20:41); `pnpm build` OK (20:41-20:42); core 61/61, telemetry 205/205, analysis 18/18, fuel 18/18, worker 117/117 (20:42-20:44); web 330/330 (20:42-20:44); mobile 46/46 (20:42); suite completa API con PostgreSQL desechable en 55432: 47 archivos / 517 tests pasaron, 1 omitido (20:44-20:51). Diferidos no críticos en `deferred-work.md`.

## Plan Change Log

## Review Triage Log

- 2026-12-25 — Revisión `bmad-review` sobre `0e9f767` (adversarial 20, edge-case-hunter 11, verification-gap 6): **parcheados** duplicado case-insensitive de `orderIds`, TOCTOU con `FOR SHARE` en viaje/veredicto/pedido, `now()` dentro de la transacción tras locks, locks de 64 bits, código muerto, selección/URL/refresco/carrera de carga/doble envío/FileReader/cámara/estado no elegible en mostrador, MIME vacío y caché de fotos, filtro de fecha y activación de fila en Evidencia, retención de `photoId` en fallo de captura y no limpiar en `ALREADY_USED`, más pruebas de concurrencia de foto y congelamiento, viaje sin paradas, límite 10 MiB, casing, `?trip` elegible, reintento de foto, banner congelado y fecha. **Diferidos justificados** en `deferred-work.md`: limpieza/retención de fotos huérfanas, política de reutilización por SHA-256 e idempotencia ante respuesta perdida, paginación/ventana de elegibles y campos de cliente/referencia en `CounterEligibleOrder`, serialización total de veredicto insertado concurrentemente, optimizaciones de lote/timeout de red/URL de blob, validación estructural de imagen y refresco de elegibles ante 409.

## Design Notes

- La foto se guarda en `delivery_document_photos` (BYTEA) y se comparte entre los eventos de una sola solicitud `POST /counter`; la comprobación `DELIVERY_PHOTO_ALREADY_USED` se hace dentro de la transacción con advisory lock por foto para que dos solicitudes concurrentes no compartan la misma foto.
- El servidor genera los UUIDv7 de los eventos de mostrador y usa el mismo `now` inyectable para `occurred_at` y `received_at`, cumpliendo el CHECK de hora de servidor.
- La UI de mostrador sube la foto al guardar y conserva `photoId` si falla la captura posterior para permitir reintento con el mismo identificador.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: sin errores.
- `pnpm build` -- expected: build de todos los paquetes y apps.
- `pnpm --filter @geokontrol/core test`, `pnpm --filter @geokontrol/telemetry test`, `pnpm --filter @geokontrol/analysis test`, `pnpm --filter @geokontrol/fuel test`, `pnpm --filter @geokontrol/worker test`, `pnpm --filter @geokontrol/web test`, `pnpm --filter @geokontrol/mobile test` -- expected: suites en verde.
- `docker run -d --rm --name gktest-pg -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine` y `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` -- expected: suite completa API + integración PostgreSQL en verde.
