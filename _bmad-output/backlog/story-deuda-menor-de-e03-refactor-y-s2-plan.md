---
title: 'Deuda menor de E03: refactor de módulos grandes y deuda S2 de la app'
type: refactor
ticket: 'story-deuda-menor-de-e03-refactor-y-s2'
created: '2026-12-26'
status: built
baseline_revision: '91e702e8851ada598e7ea20a95b65dfab0dabbb3'
route: full
route_source: auto
risk: medium
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - "_bmad-output/backlog/story-deuda-menor-de-e03-refactor-y-s2.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml"
  - "_bmad-output/initiative-geokontrol/deferred-work.md"
  - "apps/mobile/src/components/MobileApp.tsx"
  - "apps/mobile/src/components/SignaturePad.tsx"
  - "apps/mobile/src/logic/sync.ts"
  - "apps/mobile/src/storage/localDb.ts"
  - "apps/api/src/mobile/devices.ts"
  - "apps/api/src/mobile/close-signals.ts"
  - "apps/api/src/mobile/points.ts"
  - "apps/api/src/mobile/discards.ts"
  - "apps/api/src/deliveries/events.ts"
  - "apps/api/src/deliveries/evidence.ts"
  - "apps/web/src/pages/entregas/TelefonosPanel.tsx"
  - "apps/web/src/pages/entregas/EvidencePanel.tsx"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06, REQ-07, REQ-08

**Problem:** E03 dejó módulos gigantes en móvil, API y web, helpers de validación duplicados en API y dos diferidos S2 de la app: un pedido sincronizado vuelve a mostrar «Sin evento de entrega» tras reiniciar y `SignaturePad` re-renderiza por cada movimiento táctil.

**Approach:** Partir los módulos grandes por responsabilidad sin cambiar comportamiento observable, deduplicar los helpers de API en módulos compartidos internos, persistir una proyección local mínima de eventos sincronizados en SQLite con migración por `PRAGMA user_version`, y coalescer movimientos táctiles en `SignaturePad` conservando el trazo guardado.

## Boundaries & Constraints

**Always:** Conservar rutas, DTOs, códigos/mensajes de error, textos visibles, testIDs, accesibilidad, roles/permisos, cola offline, acuses, descartes, reemplazos auditados, auditoría y captura de firma. Mantener los exports públicos consumidos por rutas y pruebas. La app nunca cierra viajes ni escribe columnas de cierre. Separar en commits el refactor puro de los dos cambios de comportamiento local permitidos (REQ-06 y REQ-07).

**Never:** No editar `infra/migrations/` ni contratos de épica; no cambiar `logic/capture.ts` ni el formato de firma; no mover lógica a `packages/core` si implica cambio de contrato; no fijar techos artificiales de líneas; no tocar E02/E04/E05/E07/E08 ni la compuerta FMC130; no reintroducir eventos en cola ni marcar pendientes los ya sincronizados.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|---------------|---------------------------|----------------|
| REQ-01 | TRAZABILIDAD | `tickets.py trace epic-entrega-firmada` tras el cambio | `clean: true`, cobertura 104/104, `plan_coverage` sin `missing_ids` ni cambios de alcance | Sin error |
| REQ-02, REQ-03 | MODULOS_PARTIDOS | Inventario y revisión de imports | `MobileApp`, `sync.ts`, `devices.ts`, `evidence.ts`, `close-signals.ts`, `TelefonosPanel.tsx`, `EvidencePanel.tsx` separados por responsabilidad; exports públicos conservados | `pnpm -r typecheck` limpio |
| REQ-04 | HELPERS_UNICOS | Copias locales de `invalidBatch`, `toIso`, `toIsoNullable`, `toDateOnly` y rango de fechas corregidas | Una definición compartida en `apps/api/src/shared/`; formatos, códigos, campos y mensajes idénticos | Sin copias locales en módulos E03 |
| REQ-05, REQ-08 | SIN_CAMBIO_FUNCIONAL | Suites existentes de API, web y móvil | Pasan sin reescribir aserciones funcionales ni cambios de contrato/comportamiento | Solo imports/rutas ajustados |
| REQ-06 | HISTORIAL_LOCAL | Pedido sincronizado, reinicio lógico de la app con mismo SQLite | El pedido conserva evento y estado `sincronizado`; no vuelve a «Sin evento de entrega»; no hay ítems nuevos en cola | Migración `PRAGMA user_version` conserva colas/auditoría |
| REQ-07 | TRAZO_COALESCED | Serie de movimientos táctiles en `SignaturePad` | Menos re-renderizados que eventos de movimiento; trazo guardado equivalente (viewBox, 2 decimales, clamp, 1..8 trazos, máx 2000 puntos, sin duplicados consecutivos, regla mínima) | Vacía pendientes al soltar/terminar/desmontar sin perder puntos finales |

</frozen-after-approval>

## Code Map

- `apps/mobile/src/components/MobileApp.tsx` — orquestador; separar estado/efectos por responsabilidad en `components/mobile-app/` y vistas por pantalla.
- `apps/mobile/src/logic/sync.ts` — barrel de `logic/sync/` con captura local, lote, transporte/backoff y cola; conserva `saveCapturedDeliveryLocally`, parsers, `nextSyncBackoffDelayMs`, `syncDeliveryQueue`, `retryDeliveryQueueItem`, `SyncAckView`.
- `apps/mobile/src/storage/localDb.ts` — esquema local v3; añadir proyección de eventos sincronizados y migración v4 por `PRAGMA user_version` sin tocar `infra/migrations/`.
- `apps/mobile/src/components/SignaturePad.tsx` — agrupar movimientos en buffer con RAF/fallback, flush en release/terminate/unmount.
- `apps/api/src/shared/{time,validation}.ts` — helpers únicos `toIso`, `toIsoNullable`, `toDateOnly`, `invalidBatch` y validación de rango de fechas corregidas.
- `apps/api/src/mobile/devices.ts` — barrel de lectura/detalle, alta/edición, emparejamiento, revocación e instrucciones de descarte.
- `apps/api/src/deliveries/evidence.ts` — barrel de mapeo/lectura para análisis, bandeja/detalle de evidencia e imagen de firma.
- `apps/api/src/mobile/close-signals.ts` — barrel de parseo/tiempos, evaluación pura y persistencia `processCloseSignal`.
- `apps/web/src/pages/entregas/{TelefonosPanel,EvidencePanel}.tsx` — separar en `entregas/telefonos/` y `entregas/evidence/` por responsabilidad conservando textos/roles/estado; `EvidenceCard` separa media (firma/foto) si aplica.
- Pruebas nuevas: `apps/mobile/test/` historial local y `SignaturePad`; verificaciones en API/web/mobile existentes.

## Tasks & Acceptance

**Execution:**
- [x] `apps/mobile/src/components/MobileApp.tsx` y `components/mobile-app/*`, `logic/sync.ts` y `logic/sync/*` — partir por responsabilidad y conservar exports/comportamiento.
- [x] `apps/api/src/shared/*`, `deliveries/{counter,evidence,photo,events}.ts`, `mobile/{devices,sheet,discards,points,close-signals}.ts` — compartir helpers y partir módulos E03 por responsabilidad.
- [x] `apps/web/src/pages/entregas/TelefonosPanel.tsx`, `EvidencePanel.tsx`, `EvidenceCard.tsx` — separar por responsabilidad conservando UI/permisos/limpieza.
- [x] `apps/mobile/src/storage/localDb.ts`, `logic/sync/*`, `components/mobile-app/*` — persistir y cargar proyección local de eventos sincronizados; prueba móvil con SQLite simulado.
- [x] `apps/mobile/src/components/SignaturePad.tsx` — coalescing táctil y prueba de componente de re-renderizados/trazo.
- [x] `_bmad-output/initiative-geokontrol/deferred-work.md` — marcar resueltas las dos deudas S2 de historial local y `SignaturePad`.

**Acceptance Criteria:**
- REQ-01: WHEN se ejecuta `tickets.py trace epic-entrega-firmada`, the system shall reportar `clean: true` y 104/104.
- REQ-02: WHEN se revisan móvil `MobileApp.tsx` y `logic/sync.ts`, shall estar separados por pantalla/efecto/estado y cola/lote/transporte/captura local.
- REQ-03: WHEN se revisan `devices.ts`, `evidence.ts`, `close-signals.ts`, `TelefonosPanel.tsx` y `EvidencePanel.tsx`, shall estar separados por responsabilidad.
- REQ-04: WHEN se buscan copias locales de `invalidBatch`, `toIso`, `toIsoNullable`, `toDateOnly` y validación de rango, shall existir solo helpers compartidos de API.
- REQ-05: WHEN se ejecutan las suites existentes, shall pasar sin cambios de contrato, DTOs, errores, textos ni comportamiento.
- REQ-06: WHEN un pedido sincronizado se recarga tras reinicio lógico con el mismo SQLite, shall conservar su evento sincronizado y no mostrar «Sin evento de entrega».
- REQ-07: WHEN `SignaturePad` recibe una serie de movimientos táctiles, shall re-renderizar menos veces que eventos y guardar el trazo equivalente.
- REQ-08: WHEN se añaden pruebas de historial y trazo, las suites existentes shall conservarse sin reescribir aserciones funcionales.

## Implementation Notes

- 2026-12-26: inicio sobre `91e702e8851ada598e7ea20a95b65dfab0dabbb3`; árbol limpio; 40 migraciones hasta `202612260007`.
- Refactor puro (commit `0664938`, con ajuste de imports Metro en `6d6c3c5`): `MobileApp.tsx` (982→649) separado en `components/mobile-app/{state,useMobileGps,BootScreens,QueueView,CaptureView,EventView,SheetView,styles}.ts(x)`; `logic/sync.ts` (919→20) convertido en barrel de `logic/sync/{types,localCapture,transport,batch,queue}.ts`; `devices.ts` (863→10) en `device-{read,admin,pairing,revoke,discards}.ts`; `evidence.ts` (660→13) en `evidence-{analysis,trips,signature}.ts`; `close-signals.ts` (619→17) en `close-signal-{input,evaluation,persist}.ts`; `TelefonosPanel.tsx` (1515→611) en `telefonos/{shared,PairingPanel,PhoneListView,PhoneDetailPanel,QueueReportSection,DiscardAuditList}.tsx`; `EvidencePanel.tsx` (881→368) en `evidence/{shared,EvidenceFilters,EvidenceTripList,EvidenceTripDetail,EvidenceMedia}.tsx`; `EvidenceCard.tsx` conserva tarjetas y usa `EvidenceMedia` para firma/foto y limpieza. Helpers únicos en `apps/api/src/shared/time.ts` (`toIso`, `toIsoNullable`, `toDateOnly`) y `shared/validation.ts` (`invalidBatch`, `isSafeCorrectedDate` con `MIN_SAFE_YEAR`/`MAX_SAFE_YEAR`), sin copias locales en módulos E03; se revisaron `analysis`, `fuel`, `dispositivos` y `dispatch` y no se tocaron por la restricción de no modificar esas épicas.
- REQ-06 (commit `6aac60c`): `localDb.ts` sube `LOCAL_SCHEMA_VERSION` a 4 con migración `PRAGMA user_version` que crea `synced_delivery_events` conservando colas/discardes/auditoría; `sync/batch.ts` guarda la proyección del evento y su firma antes de borrar el ítem sincronizado; `mobile-app/state.ts` y `MobileApp.tsx` cargan la proyección con estado `sincronizado` sin reencolar. Prueba nueva `e03-local-history.test.tsx` con adaptador `node:sqlite` compartido entre instancias, reinicio lógico, montaje de `MobileApp` y migración v3→v4.
- REQ-07 (commit `8282d0a`): `SignaturePad.tsx` agrupa movimientos en buffer por cuadro (`requestAnimationFrame` con fallback `setTimeout`), vacía pendientes en release/terminate/unmount y conserva viewBox, redondeo 0.01, clamp, 1..8 trazos, máximo 2000 puntos, deduplicación consecutiva y regla mínima. Prueba nueva `signature-pad-coalescing.test.tsx` verifica 1 render por 6 movimientos y trazo guardado igual a la secuencia esperada.
- Verificación 2026-12-26 (America/Mexico_City): `tickets.py trace epic-entrega-firmada` `clean: true`, 104/104, `plan_coverage` sin `missing_ids`; `pnpm -r typecheck` OK (20:43:42-20:44:09 y 20:54:52-20:55:23); `pnpm build` OK (20:45:33-20:46:28; incluye Expo export Android tras corregir imports `.js` en Metro); `core` 68/68, `telemetry` 205/205, `analysis` 19/19, `fuel` 18/18, `worker` 117/117, `mobile` 64/64, `web` 343/343 (20:46:39-20:48:07, aislada); suite completa API 551/551 + 1 suite condicional omitida (552) contra PostgreSQL 18 desechable NUEVO en puerto 55432 con ciclo de 40 migraciones (20:48:12-20:54:01), contenedor retirado. Sin migraciones PostgreSQL nuevas ni cambios a `infra/migrations/`, contratos, DTOs, rutas, códigos/mensajes, textos visibles ni compuerta FMC130/E08.
- Revisión `bmad-review` 2026-12-26 (adversarial, edge-case-hunter, verification-gap): parches críticos aplicados — el historial sincronizado queda fuera del presupuesto de bloqueo de la cola, se poda al cambiar de viaje publicado y se filtra por viaje al refrescar; DDL v4 idempotente; fallo al guardar la proyección no aborta la sincronización ya confirmada; se restaura el wrapper `flex:1` de la hoja; `SignaturePad` limpia pendientes si cambia `readOnly`; pruebas añadidas de montaje de `MobileApp` tras reinicio, tope de 2000 puntos y fallback `setTimeout`.
- Decision: 2026-12-26 - construido en `built` (no `done`) sobre `91e702e8851ada598e7ea20a95b65dfab0dabbb3`, con refactor, REQ-06 y REQ-07 en commits separados; los diferidos S2 de historial local y `SignaturePad` se marcan resueltos en `deferred-work.md`.

## Plan Change Log

## Review Triage Log

## Design Notes

- Proyección local: tabla SQLite nueva (historial de eventos sincronizados) con id de evento, pedido, viaje, firma y payload; nunca escribe `queue_items`. Se guarda antes de borrar el ítem sincronizado y se limpia la firma huérfana como hoy.
- `SignaturePad`: buffer FIFO por cuadro (`requestAnimationFrame` con fallback a `setTimeout`) que aplica todos los puntos pendientes en un solo `onChange`; `release`/`terminate`/desmontaje vacían el buffer y aplican la misma regla de trazo mínimo.

## Verification

**Commands:**
- `uv run "_bmad/method/scripts/tickets.py" --project-root "." trace epic-entrega-firmada` -- expected: `clean: true`, cobertura 104/104 y `plan_coverage` sin `missing_ids`.
- `pnpm -r typecheck` -- expected: SUCCESS en los 8 proyectos.
- `pnpm build` -- expected: SUCCESS.
- `pnpm --filter @geokontrol/core test`, `telemetry`, `analysis`, `fuel`, `worker`, `mobile`, `web` -- expected: SUCCESS.
- `pnpm --filter @geokontrol/api test` con `TEST_DATABASE_URL` contra PostgreSQL 18 desechable nuevo en 55432 con ciclo de 40 migraciones -- expected: SUCCESS, contenedor retirado al final.
