---
type: story
title: "Salida contractual para errores permanentes de la cola"
refined: true
hitl: false
risk: medium
okrs: []
invariants: [INV-14]
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml"
  - "docs/decisions/adr-cola-offline-movil-y-descarte-por-instruccion.md"
  - "packages/core/src/errors.ts"
  - "packages/core/src/mobile.ts"
  - "infra/migrations/202612260001_mobile_devices.sql"
  - "apps/api/src/mobile/sync.ts"
  - "apps/api/src/mobile/close-signals.ts"
  - "apps/api/src/mobile/discards.ts"
  - "apps/api/src/deliveries/events.ts"
  - "apps/mobile/src/logic/sync.ts"
  - "apps/mobile/src/logic/closeSignal.ts"
  - "apps/mobile/src/storage/localDb.ts"
after: []
---

# Salida contractual para errores permanentes de la cola

## Description

Define e implementa la salida auditable decidida por el dueño el 2026-12-26 para elementos de la cola móvil con error permanente: una instrucción explícita del supervisor con autor, hora, motivo e identificador/tipo del elemento, entregada al teléfono con el mismo patrón de instrucciones de descarte existente al re-vincular o sincronizar. No hay descarte silencioso; la app conserva el elemento hasta esa instrucción, los errores transitorios mantienen el reintento actual y, tras un descarte explícito, el operador puede generar un reemplazo nuevo con UUIDv7 nuevo cuando aplique, con reemplazo auditado.

## Requirements

- **REQ-01 - Errores permanentes identificados:** El contrato shall clasificar `CLOSE_SIGNAL_TIME_IN_FUTURE`, `SYNC_ITEM_ID_CONFLICT` y payload local inválido como errores permanentes de cola.
- **REQ-02 - Sin descarte silencioso:** La app shall conservar todo elemento con error permanente hasta recibir una instrucción explícita del supervisor.
- **REQ-03 - Instrucción explícita y auditable:** El sistema shall emitir una instrucción explícita del supervisor con autor, hora, motivo e identificador y tipo del elemento.
- **REQ-04 - Entrega al teléfono:** La instrucción shall entregarse al teléfono al re-vincular o sincronizar con el patrón de descarte existente.
- **REQ-05 - Aplicación local:** La app shall retirar el elemento identificado solo tras recibir su instrucción explícita.
- **REQ-06 - Reemplazo auditado:** Tras un descarte explícito, el operador shall poder generar un reemplazo con UUIDv7 nuevo y auditado cuando aplique.
- **REQ-07 - Reintento de transitorios:** IF un elemento falla por causa transitoria, THEN la app shall conservar el reintento actual sin ofrecer descarte.
- **REQ-08 - Prohibición de descarte silencioso:** El sistema shall conservar `E03-REQ-17` sin descartar automáticamente ningún elemento pendiente o en error.
- **REQ-09 - Errores permanentes de eventos:** La salida shall cubrir también los errores permanentes de eventos de entrega encolados de S2.
- **REQ-10 - Acuses y cola:** La salida shall cubrir los acuses de descarte y el estado local de la cola sin descarte silencioso.
- **REQ-11 - Pruebas de la salida:** Las pruebas shall cubrir cada error permanente, la instrucción auditable, el reemplazo auditado y el reintento de un transitorio.
- **REQ-12 - Contrato de la salida:** El contrato shall definir la instrucción por elemento, su entrega, su acuse y el reemplazo auditado.

## Invariants & Boundaries

- Binding invariants: `INV-14` (cola offline) y `E03-REQ-17` (prohibición de descarte silencioso).
- Must not change: el descarte explícito del supervisor con autor y hora ni la deduplicación por UUIDv7; la instrucción por elemento extiende el patrón existente sin descarte silencioso ni borrado remoto.
- Must not change: la regla de que la señal de cierre sugerido no cierra el viaje.
- Fuera de este ticket: la política de fotos huérfanas de mostrador y las decisiones de compuerta de cierre sugerido.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02, REQ-03, REQ-04, REQ-05 | Señal con `CLOSE_SIGNAL_TIME_IN_FUTURE`, conflicto de ítem, payload local inválido o evento S2 permanente | El elemento permanece en cola hasta la instrucción explícita; la instrucción registra autor, hora, motivo e identificador/tipo, se entrega al re-vincular o sincronizar y solo entonces se aplica | Test de contrato + Integración API + Test móvil |
| REQ-06 | Descarte explícito de un elemento permanente y captura posterior | El operador genera un reemplazo con UUIDv7 nuevo y quedan auditados el descarte y el reemplazo | Test móvil + Integración API |
| REQ-07, REQ-08 | Error transitorio de red en un elemento encolado | La app conserva el reintento sin ofrecer descarte y no descarta nada automáticamente | Test móvil + revisión de contrato |
| REQ-09, REQ-10, REQ-11, REQ-12 | Eventos S2 permanentes, acuses/cola y suites | La salida cubre cada error permanente y acuses; las pruebas cubren permanentes, reemplazo y transitorio; contrato y migración lo definen | Test API + Test móvil + revisión de contrato y migración |

Verify: todo error permanente de la cola y sus acuses tienen una instrucción explícita y auditable del supervisor sin descarte silencioso, el reemplazo posterior usa UUIDv7 nuevo auditado y los errores transitorios siguen reintentándose.

## References

- source - `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md`, acción 3 (H-15)
- contract - `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml`, descarte y cola móvil
- decision - `docs/decisions/adr-cola-offline-movil-y-descarte-por-instruccion.md`, `AD-85` y `AD-86`
- evidence - `_bmad-output/initiative-geokontrol/deferred-work.md`, entradas de E03-S2 y E03-S5 sobre errores permanentes

## Notes

- Owner: Sofía/arquitecto (Winston), con soporte de desarrollo móvil y API.
- Decision: 2026-12-26 — Salida contractual de errores permanentes: NO hay descarte silencioso. La salida es una instrucción explícita y auditable del supervisor (autor, hora, motivo e identificador/tipo del elemento) entregada al teléfono con el mismo patrón de instrucciones de descarte existente, aplicada al re-vincular/sincronizar, para `CLOSE_SIGNAL_TIME_IN_FUTURE`, `SYNC_ITEM_ID_CONFLICT`, payload local inválido y los errores permanentes de eventos de entrega de S2; la app conserva el elemento hasta esa instrucción. Después de un descarte explícito, el operador puede generar un reemplazo nuevo con UUIDv7 nuevo cuando aplique (reemplazo auditado). Los errores transitorios mantienen el reintento actual y no ofrecen descarte. Cubrir también acuses/cola y pruebas de cada caso.
- Deltas para Winston (arquitecto) — contrato: la instrucción actual de `mobile_discard_instructions` es por cantidad (`quantity` hasta N elementos más antiguos, autor, hora, entrega solo en canje y acuse `discardAcks`). El contrato de E03 debe ampliar el patrón para instrucción explícita por elemento con autor, hora, motivo e identificador/tipo del elemento, entregada al re-vincular/sincronizar: actualizar `queue_no_silent_discard`, `queue.discard_application` (`delivery`, `eligible_scope`, `order`, `constraints`, `acceptance_tests`), DTOs `DiscardInstruction`, `DeliveredDiscardInstruction`, `DiscardAckInput` y `DiscardAckResult`, endpoints `POST /api/v1/mobile-devices/:id/discard-instructions`, `GET /api/v1/mobile-devices/:id`, canje (`pendingDiscardInstructions`), `GET /api/v1/mobile/route-sheet` y `POST /api/v1/mobile/sync` (entrega y acuse), `sync.permanent_error_codes`, `close_signal.app_states` y `error_codes_added`. Debe fijar cómo conoce y valida el servidor el identificador/tipo del elemento cuando no inspecciona SQLite, cómo se identifica el acuse por elemento, cómo se audita el reemplazo con UUIDv7 nuevo (campos y respuesta/registro), qué errores/códigos nuevos se añaden a `packages/core/src/errors.ts` y cómo se tratan acuses malformados o rechazados sin descarte silencioso. Debe conservar la semántica del descarte explícito existente y la deduplicación por UUIDv7.
- Deltas para Winston (arquitecto) — migración: añadir una migración aditiva nueva (no editar `202612260001_mobile_devices.sql`, aplicada) para la instrucción por elemento y su auditoría: columnas o tablas para identificador/tipo del elemento, motivo, entrega, aplicación y acuse, más restricciones e índices para evitar instrucciones activas duplicadas por elemento; si el reemplazo auditado requiere persistencia en servidor, incluirlo en la misma migración con su vínculo al descarte original. Mantener fuera de alcance la política de fotos huérfanas y la compuerta de cierre sugerido.
- Verificación documental de esta refinación: `tickets.py status`/`next` muestra ambos tickets en `backlog` listos para construir (`refined: true`, sin preguntas abiertas en el cuerpo) y `spec_lint` sin hallazgos en los dos archivos; no se tocó código, contrato, migraciones ni PRD.
- Decision: 2026-12-26 - construido en `built` (no `done`) sobre `95b298ca521668b6fcbf8d6e24df212213a07ad9`. Implementados DTOs/helpers en core, inventario reportado en `mobile_queue_reported_items`, instrucción `scope='elemento'` con autor/hora/motivo/error, entrega en canje/route-sheet/sync con `delivered_via`, acuse por elemento con mismatch/idempotencia/0..1, reemplazo UUIDv7 auditado append-only con `DISCARD_REPLACEMENT_INVALID`, migración local SQLite de `pending_discard_instructions`/`discard_audit`, reporte `queue.items`/`replacesItemId`, clasificación permanente/transitoria, acuses malformados/rechazados conservados y UI web de inventario/instrucción/historial. Verificación (America/Mexico_City): `pnpm -r typecheck` (17:34:17–17:36:13), `pnpm build` (17:36:13–17:37:05), core 66/66, telemetry 205/205, analysis 18/18, fuel 18/18, worker 117/117, mobile 57/57, web 343/343 y suite completa de API 549 passed + 1 skipped (550) contra PostgreSQL 18 desechable NUEVO en puerto 55432 con ciclo de 40 migraciones (17:37:20–17:43:31). No se añadió migración nueva: `202612260007_mobile_discard_items_audit.sql` ya cubría la estructura y no se editó. Diferidos: humo en Android real de la UI nueva en `story-humo-android-real-y-montaje-movil-de-e03.md` y `deferred-work.md`; política de fotos huérfanas y compuerta de cierre sugerido permanecen fuera de alcance.
- Revisión `bmad-review` 2026-12-26 (adversarial, edge-case-hunter, verification-gap) con parches críticos aplicados: tope de 500 en inventario reportado, inventario procesado después de acuses para auditar reemplazos en el mismo sync, replay idempotente de reemplazo, no marcar rechazados como reportados, aplicación de instrucciones ante salidas tempranas, bloqueo de aplicación local, preservación de acuses no parseables, enlace de reemplazo por viaje/pedido, `VALIDATION_ERROR` permanente y contabilidad de `discard_audit`. Re-verificado (America/Mexico_City): `pnpm -r typecheck` (18:13:51–18:16:08), `pnpm build` (18:16:08–18:17:27), core 66/66, telemetry 205/205, analysis 18/18, fuel 18/18, worker 117/117, mobile 60/60, web 343/343 y suite completa de API 550 passed + 1 skipped (551) contra PostgreSQL 18 desechable NUEVO en puerto 55432 con ciclo de 40 migraciones (18:17:44–18:24:22).
- Decision: 2026-12-26 - cerrado en `done` sobre `d341200`. Verificación de esta corrida (18:29–18:39 locales): `pnpm -r typecheck` limpio, `pnpm build` OK, suites unitarias verdes (`core` 66/66, `telemetry` 205/205, `analysis` 18/18, `fuel` 18/18, `worker` 117/117, `mobile` 60/60, web 343/343) y suite completa de API 550/550 (+ 1 suite condicional omitida del fixture real E08) contra PostgreSQL 18 desechable NUEVO en el puerto 55432 con ciclo de 40 migraciones. Se revisaron inventario reportado `mobile_queue_reported_items`/queueItems y tope 500 priorizando permanentes, instrucción por elemento con motivo obligatorio y una activa por teléfono+elemento, entrega por canje/route_sheet/sync con `delivered_via`, acuse por elemento con mismatch/idempotencia/conservación de rechazados, reemplazo UUIDv7 auditado en `mobile_discard_replacements` y vínculo precisando viaje/pedido, clasificación permanente/transitoria sin descarte silencioso, migración SQLite conservando pendientes por cantidad, UI de estados/historial y Teléfonos con inventario/instrucción por elemento. Parches de revisión en `d341200`; diferidos actualizados en `deferred-work.md`.
