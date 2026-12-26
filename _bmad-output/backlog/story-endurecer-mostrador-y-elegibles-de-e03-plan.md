---
title: 'Endurecer mostrador y elegibles de E03'
type: feature
ticket: 'story-endurecer-mostrador-y-elegibles-de-e03'
created: '2026-12-26'
status: built
baseline_revision: 'fab4ccb'
route: full
route_source: auto
risk: high
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - "_bmad-output/backlog/story-endurecer-mostrador-y-elegibles-de-e03.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/arch-epic-entrega-firmada.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/EXPERIENCE.md"
  - "docs/decisions/adr-evento-de-entrega-append-only-y-evidencia-en-postgresql.md"
  - "docs/decisions/adr-endurecimiento-de-mostrador-fotos-idempotencia-y-serializacion.md"
  - "infra/migrations/202612260006_counter_hardening.sql"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06, REQ-07, REQ-08, REQ-09, REQ-10, REQ-11, REQ-12; INV-8, INV-15, INV-16

**Problem:** El mostrador de E03 deja fotos huérfanas sin política, no detecta la misma imagen por SHA-256 ni idempotencia de captura, no acota ni agrupa elegibles, y la captura no queda totalmente serializada contra veredicto/cancelación ni optimizada para N pedidos.

**Approach:** Implementar el contrato E03 v1.2.0 (`AD-94`, `AD-95`) extremo a extremo sobre la migración `202612260006`: ciclo de vida de fotos con purga lógica, huella única, parser estructural de imagen, idempotencia por `requestId`, captura serializada y por lote, elegibles paginados con parada/secuencia, y pulido de red/UI en web.

## Boundaries & Constraints

**Always:** INV-8 (canal y tipo de evidencia), INV-15 (aislamiento por empresa sin columna de empresa), INV-16 (eventos, firmas y fotos referenciadas inmutables). La foto compartida solo respalda los pedidos de la misma captura. La hora de mostrador es del servidor y no se acepta fecha retroactiva.

**Never:** No tocar E05/E08/E07/E04, la compuerta FMC130/E08, las reglas de veredicto, la inmutabilidad de firmas/fotos referenciadas/eventos guardados, ni editar migraciones aplicadas. No añadir dependencias, endpoint de borrado, job de worker ni columna de empresa. La salida contractual de errores permanentes de cola queda fuera.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|---------------|---------------------------|----------------|
| REQ-01, REQ-02 | Huerfana vence y foto referenciada | Foto pendiente vencida sin eventos y foto referenciada | Purga marca expirada, content NULL y conserva metadatos; la referenciada no cambia | Trigger rechaza update/delete de referenciada |
| REQ-03 | Misma huella | Misma imagen subida dos veces | Pendiente: 200 reused true misma photoId; referenciada: 409 ALREADY_USED con existingPhotoId; expirada permite 201 nueva | `DELIVERY_PHOTO_ALREADY_USED` |
| REQ-04 | Reintento de captura | Mismo requestId, actor y parametros | 200 duplicate true con respuesta previa; sin eventos nuevos ni revalidar viaje | Parametros/actor distintos: 409 COUNTER_CAPTURE_ID_CONFLICT |
| REQ-05, REQ-06, REQ-07 | Elegibles y ventana | from/to, limit, cursor y varias paradas | Pagina con counts.total, nextCursor, cliente/parada/secuencia; UI agrupa por parada | Fecha/cursor/ventana invalidos: 400 VALIDATION_ERROR |
| REQ-08, REQ-09 | Concurrencia y lote | Veredicto insertado/congelado, cancelacion de viaje/pedido, N pedidos | Captura serializada no cruza el cambio; una insercion de eventos y consultas constantes respecto a N | 409 TRIP_VERDICT_FROZEN / COUNTER_TRIP_NOT_ELIGIBLE / DELIVERY_ORDER_CANCELLED |
| REQ-10, REQ-11, REQ-12 | Imagen invalida, red y UI | Firma magica con estructura invalida, subida lenta, 409 y evidencia | 400 DELIVERY_PHOTO_INVALID; timeout/abort; blob URL cacheada/revocada; refresco tras 409 y contrato/pruebas | Timeout aborta; foto rechazada se limpia conservando viaje/pedidos/observacion |

</frozen-after-approval>

## Code Map

- `packages/core/src/{mobile.ts,errors.ts}` -- DTOs, schemas, constantes y errores del contrato v1.2.0.
- `apps/api/src/deliveries/photo.ts` -- parser estructural JPEG/PNG/WebP, SHA-256, alta/reutilizacion y purga; lectura solo foto activa.
- `apps/api/src/deliveries/counter.ts` -- elegibles con ventana/paginado/campos de parada; captura idempotente, locks fijos, lote y serializacion.
- `apps/api/src/deliveries/routes.ts` -- query schema de elegibles, respuestas 200/201 de foto y captura, estado 200 en replay.
- `apps/web/src/lib/api.ts` -- parametros de elegibles, timeout/abort, cache de blob URL con revocacion y fallback data URL.
- `apps/web/src/pages/entregas/{CounterCapturePanel,EvidenceCard}.tsx` -- agrupacion por parada, ventana/paginacion, requestId estable, reintento/limpieza tras 409, blob URL y timeout.
- `apps/api/test/{delivery-core,integration/e03-mostrador-evidencia-s4}.test.ts`, `packages/core/test/delivery.test.ts`, `apps/web/test/entregas-s4.test.tsx` -- actualizar fixtures/bytes duplicados y cubrir matriz.
- `infra/migrations/202612260006_counter_hardening.sql` -- verificar sin editar; solo nueva migracion reversible si falta algo.

## Tasks & Acceptance

**Execution:**
- [ ] `packages/core/src/mobile.ts` y `errors.ts` -- ampliar DTOs/errores/constantes -- contrato v1.2.0.
- [ ] `apps/api/src/deliveries/photo.ts` -- parser estructural, unicidad SHA-256, purga y lectura -- REQ-01..03, REQ-10.
- [ ] `apps/api/src/deliveries/counter.ts` y `routes.ts` -- elegibles paginados, idempotencia, locks/lote y serializacion -- REQ-04..09.
- [ ] `apps/web/src/lib/api.ts`, `CounterCapturePanel.tsx`, `EvidenceCard.tsx` -- red, agrupacion, ventana/paginacion, 409 y blob URL -- REQ-07, REQ-11.
- [ ] Pruebas core/api/web y fixtures de imagen -- cubrir matriz y actualizar bytes duplicados -- REQ-12.

**Acceptance Criteria:**
- REQ-01: WHEN una foto pendiente vence sin eventos, el sistema shall marcarla expirada y conservar sus metadatos.
- REQ-02: WHEN una foto esta referenciada, el sistema shall impedir su modificacion, borrado o purga.
- REQ-03: WHEN se sube una imagen con huella activa, el sistema shall reutilizar la pendiente o rechazar la referenciada.
- REQ-04: WHEN se reintenta `POST /counter` con el mismo requestId, actor y parametros, el sistema shall devolver 200 duplicate true sin duplicar eventos.
- REQ-05: WHEN se consultan elegibles con ventana y paginacion, el sistema shall devolver counts.total, nextCursor y errores 400 por ventana/cursor invalido.
- REQ-06: WHEN se devuelve un pedido elegible, el sistema shall incluir customerName, tripStopId, stopSequence y stopLabel.
- REQ-07: WHEN la UI muestra pedidos cubiertos, shall agruparlos por parada en orden de secuencia.
- REQ-08: WHEN una captura concurre con veredicto o cancelacion, el sistema shall serializarla sin cruzar el cambio.
- REQ-09: WHEN se capturan N pedidos, las consultas e insercion de eventos shall ser constantes respecto a N.
- REQ-10: WHEN una imagen tiene estructura invalida o excede limites, el sistema shall responder 400 DELIVERY_PHOTO_INVALID.
- REQ-11: WHEN la red se demora o responde 409, la UI shall abortar por timeout, refrescar y limpiar solo lo rechazado.
- REQ-12: WHEN se ejecuta la verificacion, contrato y suites shall estar verdes.

## Implementation Notes

- 2026-12-26: verificado `infra/migrations/202612260006_counter_hardening.sql` contra PostgreSQL 18 (ciclo reverso completo de 39 migraciones); no faltó nada y no se añadió migración nueva.
- Core ampliado con `DeliveryPhotoStatus`, `DeliveryPhotoMeta` (`status`/`expiresAt`/`referencedAt`), `CounterPhotoUploadResponse.reused`, `CounterEligibleTripsQuery`, campos de parada/cliente en `CounterEligibleOrder`, `counts`/`nextCursor`, `requestId` obligatorio, `duplicate` y errores `DELIVERY_PHOTO_EXPIRED`/`COUNTER_CAPTURE_ID_CONFLICT`.
- API: parser estructural puro JPEG/PNG/WebP con CRC PNG y límites; unicidad SHA-256 con reutilización de pendiente y conflicto de referenciada; purga lógica oportunista; captura idempotente con hash canónico, locks fijos, lote `FOR SHARE OF o,s,tso`, inserción masiva y respuesta almacenada; elegibles con ventana/paginación/cursor y purga.
- Web: panel de mostrador con agrupación por parada, ventana/paginación, `requestId` estable, timeout/abort 60/30 s, refresco tras 409 y limpieza de foto rechazada conservando selección; evidencia con blob URL cacheada/revocada y fallback data URL.
- Pruebas: actualizados fixtures de imagen a bytes estructuralmente válidos y únicos; añadidas coberturas de parser, purga vs referenciada, SHA-256, idempotencia/replay/conflicto, concurrencia real de veredicto insertado/cancelación de viaje/pedido, conteo constante de consultas, elegibles con ventana/cursor/parada, agrupación web, 409/reintento, blob URL y timeout.
- Verificación 2026-12-26 01:35–01:43 (America/Mexico_City): `pnpm -r typecheck` OK; `pnpm build` OK; `pnpm test` completo OK (core 65, telemetry 205, analysis 18, fuel 18, API 540 + 1 omitida condicional E08, worker 117, web 340, mobile 51) contra PostgreSQL 18 desechable en puerto 55432.
- Diferidos de E03 en `deferred-work.md` marcados con `resolved: 2026-12-26` para los seis bloques cubiertos por este ticket.
- Revisión `bmad-review` (adversarial, edge-case, verification-gap) y parches críticos aplicados el 2026-12-26: la carga de foto ahora respeta `AbortSignal` y aborta la petición al liberar la última referencia de caché; el panel de mostrador poda pedidos ya no elegibles tras refrescar sin pérdida de los vigentes; el parser JPEG rechaza SOF duplicado; se añadieron pruebas de abort de foto y captura con foto pendiente vencida sin purgar. Re-verificado: `pnpm -r typecheck`, `pnpm build`, core 65, delivery-core 10, integración E03-S4 18, web 341, con hora 01:50–01:53 (America/Mexico_City). Además, la suite E03-S4 usa fechas futuras fijas para datos normales y vencimiento relativo a `Date.now()` para la purga, evitando fallos dependientes de la hora local; re-ejecutada 01:55, 18/18.
- 2026-12-26: corregido el `-- migrate:down` de `infra/migrations/202612260006_counter_hardening.sql` (sin tocar el up) para tolerar relación/trigger/columna ausentes con `DO $$ ... to_regclass(...) ... $$` y `ALTER TABLE ... IF EXISTS`; verificado en PostgreSQL 18 nuevo puerto 55432: ciclo directo 39 migraciones down/up/down/up sobre base vacía OK, reversibilidad real de 006 down/up OK, suite completa API 540/540 + 1 suite condicional omitida contra base vacía (02:13–02:19), `pnpm -r typecheck` y `pnpm build` OK (02:12–02:13), suites core 65, telemetry 205, analysis 18, fuel 18, worker 117, web 341 y mobile 51 OK (02:19–02:21).

## Plan Change Log

## Review Triage Log

## Design Notes

- Locks de captura en orden fijo: advisory `delivery_request`, advisory `delivery_trip`, advisory de huella/foto, advisory de pedidos ordenados; luego fila `trips FOR SHARE`, veredicto, foto y lote `FOR SHARE OF o, s, tso`.
- Hash canonico del request: `requestId`, `tripId`, `photoId` normalizados a minusculas, `orderIds` ordenados y `observation` recortada/nula.
- Parser de imagen puro sin dependencias; PNG con CRC32 propio, WebP RIFF exacto y VP8/VP8L/VP8X.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: SUCCESS — ejecutado 2026-12-26 01:34, OK
- `pnpm build` -- expected: SUCCESS — ejecutado 2026-12-26 01:34, OK
- `pnpm test` -- expected: SUCCESS con `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable` — ejecutado 2026-12-26 01:35–01:43, OK (core, telemetry, analysis, fuel, API con ciclo de migraciones, worker, web, mobile)
