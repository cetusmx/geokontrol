---
title: 'Salida contractual para errores permanentes de la cola'
type: feature
ticket: 'story-salida-contractual-para-errores-permanentes-de-cola'
created: '2026-12-26'
status: built
baseline_revision: '95b298ca521668b6fcbf8d6e24df212213a07ad9'
route: full
route_source: auto
risk: medium
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - "_bmad-output/backlog/story-salida-contractual-para-errores-permanentes-de-cola.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml"
  - "docs/decisions/adr-cola-offline-movil-y-descarte-por-instruccion.md"
  - "infra/migrations/202612260007_mobile_discard_items_audit.sql"
  - "packages/core/src/errors.ts"
  - "packages/core/src/mobile.ts"
  - "apps/api/src/mobile/sync.ts"
  - "apps/api/src/mobile/discards.ts"
  - "apps/api/src/mobile/devices.ts"
  - "apps/api/src/mobile/routes.ts"
  - "apps/api/src/mobile/pairing.ts"
  - "apps/mobile/src/logic/sync.ts"
  - "apps/mobile/src/logic/closeSignal.ts"
  - "apps/mobile/src/storage/localDb.ts"
  - "apps/mobile/src/components/MobileApp.tsx"
  - "apps/mobile/src/components/QueueScreen.tsx"
  - "apps/mobile/src/components/RouteSheetScreen.tsx"
  - "apps/mobile/src/components/CloseSignalPanel.tsx"
  - "apps/web/src/pages/entregas/TelefonosPanel.tsx"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06, REQ-07, REQ-08, REQ-09, REQ-10, REQ-11, REQ-12; INV-14

**Problem:** La cola móvil conserva errores permanentes pero no tiene una salida contractual auditable: el servidor no conoce el inventario del teléfono, la instrucción de descarte solo es por cantidad y se entrega en el canje, y el reemplazo posterior no queda auditado. El dueño decidió el 2026-12-26 que no hay descarte silencioso y que la salida es una instrucción explícita por elemento del supervisor.

**Approach:** Extender la instrucción de descarte existente con `scope='elemento'` (autor, hora, motivo, id/tipo/error), inventario reportado por el teléfono, entrega en canje/route-sheet/sync, acuse por elemento validado en servidor y auditoría append-only del reemplazo UUIDv7; en móvil clasificar permanentes/transitorios, aplicar solo el id+kind exacto y conservar acuses malformados/rechazados; en la web mostrar inventario e historial y permitir instruir el descarte.

## Boundaries & Constraints

**Always:** `INV-14` y `E03-REQ-17` (sin descarte silencioso); instrucción explícita del supervisor con autor, hora, motivo e id/tipo; conservar la instrucción por cantidad y la deduplicación UUIDv7; el servidor no inspecciona SQLite ni borra filas locales; transitorios (red/5xx/RATE_LIMITED/APP_UPDATE_REQUIRED) reintentan sin ofrecer descarte; la señal de cierre sugerido no cierra el viaje; no editar migraciones aplicadas (`202612260007`).

**Never:** no tocar E04/E05/E07/E08 ni la compuerta FMC130/E08; no implementar la política de fotos huérfanas ni la compuerta de cierre sugerido; no agregar ETA/alertas/OSRM al móvil; no descartar automáticamente ningún elemento; no crear botón de descarte en la app; no agregar trabajos de worker.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01, REQ-02 | PERMANENT_HELD | Elemento con `CLOSE_SIGNAL_TIME_IN_FUTURE`, `SYNC_ITEM_ID_CONFLICT`, payload inválido o evento S2 permanente | Permanece en `queue_items` como `error` hasta instrucción explícita; reintento manual no lo resuelve ni descarta | Sin descarte automático |
| REQ-03, REQ-12 | ELEMENT_INSTRUCTION | Supervisor envía `{ itemId, itemKind, reason }` sobre error permanente reportado | Instrucción `scope='elemento'`, quantity=1, autor/hora/motivo/tipo/error; una activa por teléfono+elemento | 409 `DISCARD_ITEM_NOT_REPORTED`/`INELIGIBLE`/`ALREADY_INSTRUCTED` |
| REQ-04, REQ-05 | DELIVERY_APPLY | Instrucción pendiente sin entrega y luego route-sheet/sync/canje | Se entrega con `delivered_via` y sigue devolviéndose sin aplicar; la app borra solo tras instrucción y audita `discard_audit` | Error permanente se conserva si no coincide id/kind (`appliedCount=0` con aviso) |
| REQ-06 | REPLACEMENT | Tras descarte explícito, operador captura reemplazo nuevo | UUIDv7 nuevo, `replacesItemId` una vez, `mobile_discard_replacements` append-only y `discard_audit.replacement_*` | `DISCARD_REPLACEMENT_INVALID` sin borrar elemento ni instrucción |
| REQ-07, REQ-08 | TRANSIENT_RETRY | Red/5xx/`RATE_LIMITED`/`APP_UPDATE_REQUIRED` | Elemento sigue pendiente con backoff, sin error permanente ni descarte ofrecido; nada se borra | Reintento actual |
| REQ-09, REQ-10, REQ-11 | ACKS_AND_AUDIT | Acuse por elemento malformado, mismatch, duplicado o rechazado; pruebas | Malformado/rechazado se conserva; mismatch devuelve `DISCARD_ITEM_MISMATCH`; mismo resultado `duplicate=true`; distinto `DISCARD_ALREADY_APPLIED`; suites core/API/móvil/web cubren | Respuestas de contrato |

</frozen-after-approval>

## Code Map

- `packages/core/src/mobile.ts` — DTOs y zod: `QueueItemReport`, `QueueReportResult`, `ReportedQueueItem`, `DiscardReplacement`, `DiscardInstruction`, `DeliveredDiscardInstruction`, `DiscardAckInput/Result`, `QueueSnapshotInput.items` (máx. 500), `MobileDeviceDetail.queueItems`, `SyncResponse/QueueStatusResponse.queueReport` y `pendingDiscardInstructions`, `DiscardInstructionRequest` unión cantidad/elemento; exportar `PERMANENT_QUEUE_ERROR_CODES` y helpers de clasificación. No tocar `errors.ts` salvo si faltara un código.
- `apps/api/src/mobile/discards.ts` — ampliar `parseDiscardAckSlots` (itemId/itemKind), `processDiscardAck` (scope, mismatch, idempotencia por item, `applied_via`/`ack_item_*`), helpers de entrega (`delivered_via`) y carga de instrucciones entregadas; validar reemplazos y guardar `mobile_queue_reported_items`/`mobile_discard_replacements` con `DISCARD_REPLACEMENT_INVALID` sin borrar nada.
- `apps/api/src/mobile/devices.ts` — `loadDeviceDetail` con `queueItems` e historial ampliado + `replacement`; `createDiscardInstruction` con alcance cantidad/elemento, validaciones contra inventario/error permanente/índice activo y saldo 1 por instrucción por elemento.
- `apps/api/src/mobile/routes.ts` — entregar instrucciones en `route-sheet` (`delivered_via='route_sheet'`), `queue-status` (reemplazo de inventario y `queueReport`, sin mover `last_sync_at`), `sync` (entrega en `processSyncRequest` y respuesta), y reenvío de body al `createDiscardInstruction`.
- `apps/api/src/mobile/sync.ts` — actualizar conteo/inventario en transacción, `queueReport`, `pendingDiscardInstructions` y acuses; mantener procesamiento por elemento y errores permanentes. `pairing.ts` — marcar/entregar con `delivered_via='canje'` y DTO ampliado.
- `apps/mobile/src/storage/localDb.ts` — migración local por `PRAGMA user_version`: columnas nuevas en `pending_discard_instructions` (filas previas => `cantidad`) y tabla `discard_audit`; aplicar por cantidad/elemento exacto, guardar auditoría y acuses con itemId/itemKind, conservar acuses malformados/rechazados, métodos de reemplazo y reporte `queue.items`.
- `apps/mobile/src/logic/sync.ts`, `session.ts`, `closeSignal.ts` — `SYNC_ITEM_INVALID_PAYLOAD` local, transitorios (incluido 429), reporte de `queue.items`/`replacesItemId`, recibir/aplicar instrucciones en canje/route-sheet/sync, no borrar en silencio; `closeSignal` y captura enlazan reemplazo UUIDv7 en `discard_audit`.
- `apps/mobile/src/components/{MobileApp,QueueScreen,RouteSheetScreen,CloseSignalPanel}.tsx` — estados permanente/transitorio, aviso de descarte explícito y auditoría/reemplazo, sin botón de descarte ni ETA/OSRM.
- `apps/web/src/pages/entregas/TelefonosPanel.tsx`, `apps/web/src/lib/api.ts` — mostrar `queueItems` y último contacto, emitir instrucción por elemento con motivo obligatorio y ver historial de entrega/aplicación/acuse/reemplazo con estados carga/error/vacío/sin permiso.
- `apps/api/test/mobile-sync-core.test.ts`, `apps/api/test/integration/e03-cola-gps-s3.test.ts` (y nuevo test focalizado de salida), `apps/mobile/test/*`, `apps/web/test/entregas-telefonos.test.tsx` — unitarias e integración PostgreSQL con datos sembrados; actualizar fixtures de DTO ampliados.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/mobile.ts` — ampliar DTOs/errores de clasificación y helpers; exportar constantes de inventario. — REQ-01, REQ-03, REQ-04, REQ-06, REQ-12.
- [x] `apps/api/src/mobile/{discards,devices,routes,sync,pairing}.ts` — implementar inventario reportado, instrucción por elemento, entrega por vía, acuse por elemento/mismatch, reemplazo auditado y DTOs. — REQ-02..REQ-10, REQ-12.
- [x] `apps/mobile/src/{storage,logic,components}` — migración local, clasificación permanente/transitoria, reporte, aplicación por elemento, acuse conservado y UI. — REQ-01..REQ-10.
- [x] `apps/web/src/pages/entregas/TelefonosPanel.tsx`, `apps/web/src/lib/api.ts` — inventario reportado, instrucción por elemento y historial. — REQ-03, REQ-04, REQ-06, REQ-10.
- [x] Pruebas `packages/core`, `apps/api`, `apps/mobile`, `apps/web` según acceptance_tests y matriz. — REQ-11.
- [x] Verificar typecheck/build/suites y PostgreSQL 18 desechable nuevo en 55432 con ciclo de 40 migraciones; registrar horas, ticket/plan en `built` y diferidos. — REQ-11, REQ-12.

**Acceptance Criteria:**
- REQ-01: WHEN el contrato y la app clasifican errores, the system shall marcar como permanentes `CLOSE_SIGNAL_TIME_IN_FUTURE`, `SYNC_ITEM_ID_CONFLICT`, payload inválido y eventos S2 de `sync.permanent_error_codes`.
- REQ-02: WHEN un elemento falla por causa permanente, the app shall conservarlo en cola sin descartarlo automáticamente.
- REQ-03: WHEN el supervisor emite una instrucción por elemento, the system shall registrar autor, hora, motivo, id/tipo y error con una sola activa por elemento.
- REQ-04: WHEN la instrucción se consulta en canje/route-sheet/sync, the system shall entregarla con `delivered_via` y devolverla hasta aplicarla.
- REQ-05: WHEN la app recibe la instrucción por elemento, the app shall retirar solo el `id+kind` exacto y auditar el descarte.
- REQ-06: WHEN se captura un reemplazo tras descarte explícito, the system shall usar UUIDv7 nuevo y auditarlo en local y servidor.
- REQ-07: WHEN falla por causa transitoria, the app shall conservar el reintento con backoff y sin ofrecer descarte.
- REQ-08: WHEN se explora cualquier flujo, the system shall no descartar silenciosamente ningún pendiente o error.
- REQ-09: WHEN hay errores permanentes de eventos S2, the salida shall cubrirlos con instantánea y acuse correspondientes.
- REQ-10: WHEN un acuse es malformado o rechazado, the app shall conservarlo y mostrar aviso sin descartar.
- REQ-11: WHEN se ejecutan las suites, todas las pruebas de permanentes, transitorios, instrucción y reemplazo shall pasar.
- REQ-12: WHEN se revisa el contrato y la migración, ambos shall definir instrucción, entrega, acuse y reemplazo.

## Implementation Notes

- 2026-12-26: `packages/core/src/mobile.ts` amplía DTOs (`QueueItemReport`, `QueueReportResult`, `ReportedQueueItem`, `DiscardReplacement`, `DiscardInstruction`, `DeliveredDiscardInstruction`, `DiscardAckInput/Result`, `QueueSnapshotInput.items` máx. 500, `MobileDeviceDetail.queueItems`, `SyncResponse/QueueStatusResponse.queueReport` y `pendingDiscardInstructions`, unión cantidad/elemento) y exporta `PERMANENT_QUEUE_ERROR_CODES` con helpers de clasificación permanente/transitoria. `errors.ts` ya tenía los códigos del contrato; no se añadieron códigos nuevos.
- 2026-12-26: API `discards.ts`/`devices.ts`/`routes.ts`/`sync.ts`/`pairing.ts` implementan inventario reportado transaccional, validación de instrucción por elemento contra último inventario y error permanente, una activa por teléfono+elemento (409 con respaldo del índice), entrega en route-sheet/sync/canje con `delivered_via`, acuse por elemento con mismatch/idempotencia/0..1, y auditoría append-only de reemplazo UUIDv7 con `DISCARD_REPLACEMENT_INVALID` sin borrar elemento ni instrucción. En sync la entrega se marca después de procesar acuses para que un acuse de una instrucción aún no entregada siga siendo `DISCARD_INSTRUCTION_NOT_FOUND`.
- 2026-12-26: móvil migra SQLite por `PRAGMA user_version` (columnas nuevas en `pending_discard_instructions` conservando filas como `cantidad` y tabla `discard_audit`), aplica solo el `id+kind` exacto con `appliedCount=0` y aviso si no coincide, audita reemplazos, reporta `queue.items`/`replacesItemId` una sola vez, mapea payload local inválido a `SYNC_ITEM_INVALID_PAYLOAD`, trata `RATE_LIMITED`/red/5xx/`APP_UPDATE_REQUIRED` como transitorios y conserva acuses malformados/rechazados. Web muestra inventario reportado, permite instruir descarte por elemento con motivo obligatorio y despliega entrega/aplicación/acuse/reemplazo. Sin cambios en migración 007 ni en E04/E05/E07/E08/worker.
- Verificación 2026-12-26 (America/Mexico_City): `pnpm -r typecheck` (17:34:17–17:36:13) OK; `pnpm build` (17:36:13–17:37:05) OK; core 66/66, telemetry 205/205, analysis 18/18, fuel 18/18, worker 117/117, mobile 57/57 (17:34:18–17:43:58), web 343/343 (17:34:17–17:36:14); suite completa de API 549 passed + 1 skipped (550; 50 passed + 1 skipped files) con `TEST_DATABASE_URL` contra PostgreSQL 18 desechable NUEVO en puerto 55432 y ciclo de 40 migraciones (17:37:20–17:43:31). Integración nueva `e03-cola-permanentes.test.ts` 3/3 cubre inventario, instrucciones por cantidad/elemento, entrega por las tres vías, acuse mismatch/idempotencia/rechazados y reemplazos auditados.
- Re-verificación tras parches de revisión 2026-12-26 (America/Mexico_City): `pnpm -r typecheck` (18:13:51–18:16:08) OK; `pnpm build` (18:16:08–18:17:27) OK; core 66/66, telemetry 205/205, analysis 18/18, fuel 18/18, worker 117/117, mobile 60/60, web 343/343; suite completa de API 550 passed + 1 skipped (551; 50 passed + 1 skipped files) contra PostgreSQL 18 desechable NUEVO en puerto 55432 con ciclo de 40 migraciones (18:17:44–18:24:22). Integración nueva `e03-cola-permanentes.test.ts` 4/4.

## Plan Change Log

## Review Triage Log

- 2026-12-26 `bmad-review` sobre `6a75663` (adversarial, edge-case-hunter, verification-gap). Parches críticos aplicados:
  - Inventario reportado con tope de 500 elementos y priorización de errores permanentes/reemplazos; `errorMessage` acotado para no romper el límite de 2 MiB.
  - Reemplazo reportado en el mismo sync que aplica el acuse: el servidor reemplaza el inventario después de procesar `discardAcks`, y un reemplazo ya auditado con el mismo par instrucción/UUID es idempotente.
  - La app ya no marca como reportado un `replacesItemId` rechazado (`queueReport.rejected`), muestra el motivo y lo reintenta; aplica instrucciones entregadas antes de salidas tempranas del sync; un 400 de `discardAcks` malformados conserva los elementos pendientes.
  - `VALIDATION_ERROR` de ítem se clasifica como permanente compartido para servidor/web/móvil.
  - `applyDiscardInstructions` toma el bloqueo `BEGIN IMMEDIATE` antes de releer estado aplicado; `pending_discard_acks` no parseable se conserva como entrada malformada; el enlace de reemplazo exige trip/order coincidentes y se hace en `saveCapturedDeliveryLocally`; contabilidad de almacenamiento incluye `discard_audit` y columnas nuevas.
  - Pruebas añadidas para tope 500, acuse por elemento enviado en sync, rechazo de reemplazo reintentable, enlace por trip/order, GPS inválido permanente, estado transitorio UI, preservación de acuses malformados, inventario reemplazado/omitido, reemplazo no aplicado/UUIDv4 y reemplazo auditado en el mismo sync que su acuse.
- Hallazgos no críticos o de contrato ya cubiertos no requirieron cambio adicional (filtrado exacto de acuse `cantidad`, validación de `itemErrorCode` como valor fijado por inventario).

## Design Notes

- El inventario reportado es caché de lectura (`mobile_queue_reported_items`): cada `queue.items` reemplaza el anterior en la misma transacción; un elemento con `replacesItemId` inválido sigue almacenado en el inventario y se reporta en `rejected[]` sin borrar instrucción ni fila local.
- La instrucción por elemento exige `status='error'` y `errorCode` permanente del inventario; el servidor fija `itemKind/itemErrorCode` con lo reportado. La entrega marca primero `delivered_at/delivered_via` y luego devuelve todas las entregadas no aplicadas en route-sheet/sync.
- En SQLite, `discard_audit` es la fuente de aplicación local (además de `applied_discard_ids` por compatibilidad); los acuses malformados viven en `local_meta.pending_discard_acks` sin filtrarse al guardar.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: SUCCESS — OK 2026-12-26 17:34:17–17:36:13
- `pnpm build` -- expected: SUCCESS — OK 2026-12-26 17:36:13–17:37:05
- Suites afectadas (`core` 66, `telemetry` 205, `analysis` 18, `fuel` 18, `worker` 117, `mobile` 57, `web` 343) -- expected: SUCCESS — OK 2026-12-26 17:34:17–17:43:58
- Suite completa de API con `TEST_DATABASE_URL` contra PostgreSQL 18 desechable NUEVO en puerto 55432 (ciclo de 40 migraciones) -- expected: SUCCESS sin fallos — OK 2026-12-26 17:37:20–17:43:31 (549 passed | 1 skipped, 550; 50 passed | 1 skipped files)
