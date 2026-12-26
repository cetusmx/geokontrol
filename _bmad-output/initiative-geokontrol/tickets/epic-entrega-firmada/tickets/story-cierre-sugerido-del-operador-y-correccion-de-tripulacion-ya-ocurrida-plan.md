---
title: 'Cierre sugerido del operador y corrección de tripulación ya ocurrida'
type: feature
ticket: story-cierre-sugerido-del-operador-y-correccion-de-tripulacion-ya-ocurrida
created: '2026-12-25'
status: done
baseline_revision: 'bd057f87601dd4bbbba72de0968c685449d399e5'
route: full
route_source: auto
risk: high
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada.md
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
  - docs/decisions/adr-e03-sincronizacion-normalizador-e05-y-cierre-sugerido.md
  - docs/decisions/adr-correccion-de-tripulacion-de-viaje-cerrado.md
  - docs/decisions/adr-credencial-de-dispositivo-y-emparejamiento-por-codigo-temporal.md
  - docs/decisions/adr-stack-movil-expo-distribucion-interna-y-version-minima.md
  - infra/migrations/202612260001_mobile_devices.sql
  - infra/migrations/202612260003_close_signals.sql
  - infra/migrations/202612260004_crew_correction_audit.sql
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/contract.yaml
  - docs/decisions/adr-evento-de-entrega-append-only-y-evidencia-en-postgresql.md
  - infra/migrations/202612260005_mobile_single_phone_and_clock_audit.sql
---

<frozen-after-approval reason="human-owned intent - do not modify unless human renegotiates">

## Intent

**Traces:** E03-REQ-67, E03-REQ-68, E03-REQ-69, E03-REQ-70, E03-REQ-71, E03-REQ-72, E03-REQ-73, E03-REQ-74, E03-REQ-92, E03-REQ-94, E03-REQ-95, E03-REQ-96, E03-REQ-97, E03-REQ-98, E03-REQ-99, E03-REQ-100, E03-REQ-101, E03-REQ-102, E03-REQ-103, E03-REQ-104; INV-10, INV-14, INV-15, INV-19; OKR-1

**Problem:** El operador aún no puede señalar el regreso al corralón desde la app para que E05 abra o mantenga `cierre_sugerido` sin cerrar el viaje, y el supervisor no puede corregir la tripulación de un viaje cerrado antes de congelar el veredicto con motivo opcional e historial append-only.

**Approach:** Procesar `closeSignals[]` en `POST /api/v1/mobile/sync` con reloj corregido auditado y evaluación pura contra viaje `en_curso`, publicación del teléfono, telemetría preferida de E05 y compuerta; extender de forma aditiva `PATCH /api/v1/dispatch/trips/:id/crew` para `cerrado` no congelado con `reason?` y bitácora `crew_corrected`; añadir la acción/resultado en la app móvil y el formulario/historial en la ficha web de evidencia.

## Boundaries & Constraints

**Always:** `INV-10` ruta planeada intacta al corregir; `INV-14` señal encolada con UUIDv7 y deduplicada; `INV-15` límite por despliegue sin columna de empresa; `INV-19` se corrige la persona, nunca la unidad, con autor, hora y valores. La señal no crea telemetría ni escribe `trips.closed_at`/`closed_by`/`close_source`, `trip_verdicts`, `telemetry_points`, `geofence_events` ni `geofence`; no llama a `closeTrip`; solo `openAlert` de E05 con `dedupe_key='cierre_sugerido:<tripId>'`, `origin_time=capturedAt` corregido y detalle de señal. `capturedAt` corregido = crudo + `(serverNow - deviceNow)`; se guarda crudo y `clock_offset_ms`; futuro > `serverNow + 300 s` responde `CLOSE_SIGNAL_TIME_IN_FUTURE`. Solo viaje `en_curso`, publicado al teléfono, con corralón activo y punto preferido válido dentro del radio en `[capturedAt-5m, capturedAt+2m]` (vecinos ±90 s, `classifyPreferred` de E05), antes de `closeGateAt` (`null` = antes). Corrección solo `supervisor`; `cerrado` sin `trip_verdicts` o `frozen_at IS NULL`; en `cerrado` no aplica `TRIP_OPERATOR_BUSY`; `unitId` distinto siempre `409 TRIP_UNIT_IMMUTABLE`; `cancelado` `409 TRIP_NOT_EDITABLE_IN_STATUS`; congelado `409 TRIP_VERDICT_FROZEN`; motivo opcional 1..500 recortado; evento `dispatch_events:crew_corrected` append-only con autor, hora, `previous`/`next` y `reason`; no se reescribe evidencia ni se tocan paradas, pedidos, ruta, horas, veredicto; sin cuenta ni sesión de operador. App sin ETA/alertas/OSRM y nunca muestra “viaje cerrado” como resultado de la señal.

**Never:** editar migraciones aplicadas; tocar E05/E08/E07/E04, la compuerta FMC130/E08, `analysis/builder.ts`, contratos o reglas de cierre de E05; implementar E08 adoptando `evidenceReference`; nuevos trabajos de worker; tercer disparador de `closeTrip`; endpoints nuevos de tripulación o de señal; roles o cuentas nuevas.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E03-REQ-67, 73, 67, INV-14 | Señal offline app | Viaje `en_curso` publicado, sin conexión, doble toque | Confirmación explícita; encola UUIDv7 + hora cruda; botón `Señal de cierre pendiente`; no duplica | Sin espacio bloquea sin borrar |
| E03-REQ-68, 70..72 | Evaluación señal | Viaje `en_curso` publicado con corralón y punto preferido antes/en/después de compuerta; variantes no `en_curso`, no publicado, sin corralón/prueba, `gateAt=null` | `aceptada` con `alertId`/`alertOpened` y `cierre_sugerido` abierto o mantenido; `no_procede` con motivo y sin alerta; nunca cierra | Futuro >300 s `CLOSE_SIGNAL_TIME_IN_FUTURE`; conflicto `SYNC_ITEM_ID_CONFLICT` |
| E03-REQ-71, 92, INV-2 | No cierre y auditoría | Reintento mismo id, otro teléfono, columnas de cierre y telemetría | `duplicate=true` con resultado guardado; `mobile_close_signals` con crudo+offset+corregido; sin cambios en cierre/telemetría/geocercas/veredicto | Item error no revierte otros ítems |
| E03-REQ-94..99, 104, INV-19 | Corrección cerrado | Supervisor, viaje `cerrado` sin veredicto o `frozen_at IS NULL`, operador/ayudantes nuevos, `unitId` igual/distinto/ausente, `reason` opcional | 200 `TripDetail`; actualiza tripulación; un `crew_corrected` con autor, hora, anteriores/nuevos y motivo | `TRIP_UNIT_IMMUTABLE`, `TRIP_VERDICT_FROZEN`, `TRIP_NOT_EDITABLE_IN_STATUS`; roles 403 |
| E03-REQ-100..103 | Evidencia intacta/historial | Corrección con evidencia previa, luego lectura de evidencia e historial; UPDATE/DELETE/TRUNCATE `dispatch_events` | Evidencia intacta; operador leído de tripulación vigente; historial append-only; paradas/pedidos/ruta/horas/veredicto intactos | Trigger `restrict_violation` |
| E03-REQ-74, 89, 92 | Web y rol dueño | Supervisor/dueño en `/entregas`; en_curso/asignado/congelado/cancelado | Formulario solo supervisor en cerrado no congelado; dueño solo lectura con historial; cierre efectivo por E05 sin cambios | Sin permiso/errores de conflicto mapeados; vendedor/admin fuera |

</frozen-after-approval>

## Code Map

- `packages/core/src/mobile.ts` -- agregar `CloseSignalInputSchema`, `CloseSignalSyncResultSchema`, enums/constantes de señal (ventanas, vecinos, tolerancia) y tipar `SyncRequest/Response.closeSignals`; ya existen `CrewCorrectionEntry` y `EvidenceTripDetail`. `packages/core/src/schemas.ts` -- ampliar `UpdateTripCrewRequestSchema` (`reason?` 1..500 recortado→null, `assistantIds` 0..5 sin duplicados, `unitId` nullable), sin cambiar `TripDetailSchema`; agregar `CREW_CORRECTION_REASON_MAX=500`.
- `apps/api/src/mobile/close-signals.ts` (nuevo) -- parseo estricto por lote (`CloseSignalInput`), corrección de reloj validando rango, función pura `evaluateCloseSignal` (futuro, estado, publicación, corralón activo, `classifyPreferred` sobre ventana ampliada ±90 s y radio haversine, compuerta) y `processCloseSignal` transaccional (idempotencia/conflicto por id con advisory lock, `openAlert`/recuperación de alerta activa, INSERT `mobile_close_signals` con `captured_at` corregido/crudo/offset/`received_at`, sin tocar columnas de cierre ni telemetría). `base de datos`: `mobile_close_signals`, `geofences`, `telemetry_points`, `trips`, `alerts` (lecturas + `openAlert`); `device alias` consultado del teléfono.
- `apps/api/src/mobile/sync.ts` -- quitar rechazo de `closeSignals`, procesar cada señal en su transacción, mapear resultado/errores por ítem y devolver `results.closeSignals`; mantener `last_*`/`last_sync_at` y resto de ítems sin cambios.
- `apps/api/src/dispatch/trips.ts`, `trip-routes.ts` -- `updateTripCrew` con `reason?`, chequeo de unidad primero, `cerrado` permitido solo sin veredicto congelado (`FOR SHARE` a `trip_verdicts`), sin `TRIP_OPERATOR_BUSY` en cerrado, `cancelado` rechazado, evento con `reason`; ruta pasa `reason`. `apps/api/src/deliveries/evidence.ts` ya lee `crewHistory` y operador vigente; no se reescribe evidencia.
- `infra/migrations/202612260003_close_signals.sql`, `202612260004_crew_correction_audit.sql`, `202612260005_mobile_single_phone_and_clock_audit.sql` -- verificar cobertura; no editar. No se prevé migración nueva.
- `apps/mobile/src/logic/closeSignal.ts` (nuevo), `logic/sync.ts`, `storage/localDb.ts` (meta result), `components/CloseSignalPanel.tsx` (nuevo), `RouteSheetScreen.tsx`, `QueueScreen.tsx`, `MobileApp.tsx` -- encolar `close_signal` UUIDv7/hora cruda sin duplicar, enviar `closeSignals[]` por lotes, conservar `error` y reintentar, guardar resultado terminal en `local_meta`, mostrar estados y nunca “viaje cerrado”; respetar 426 conservando cola/hoja; sin ETA/OSRM/alertas.
- `apps/web/src/lib/api.ts` (`updateTripCrew` con `reason?`/`unitId?`), `pages/entregas/CrewCorrectionForm.tsx` (nuevo), `EvidencePanel.tsx` -- formulario solo supervisor con catálogos de `GET /dispatch/catalogs`, unidad bloqueada, motivo opcional, errores de conflicto, franja ok y recarga de detalle; dueño sin formulario y con historial; `AlertasPanel`/cierre E05 sin cambios.
- Pruebas: `packages/core/test/close-crew.test.ts` (nuevo), `apps/api/test/mobile-close-signals.test.ts` (nuevo), `apps/api/test/integration/e03-cierre-tripulacion-s5.test.ts` (nuevo), `apps/mobile/test/s5-cierre-tripulacion.test.tsx` (nuevo), `apps/web/test/entregas-s5-tripulacion.test.tsx` (nuevo); ajustar `apps/api/test/integration/e03-cola-gps-s3.test.ts` y `e02-despacho.test.ts` por el cambio intencional de `closeSignals` y `cerrado`.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/{mobile,schemas}.ts` -- contratos de señal/resultado, constantes y request de tripulación con motivo -- E03-REQ-67..73, 94..99.
- [x] `apps/api/src/mobile/close-signals.ts` + `sync.ts` -- evaluación pura y transaccional de `closeSignals[]` con reloj auditado, alerta E05 y sin cierre -- E03-REQ-68..74, 92, INV-14.
- [x] `apps/api/src/dispatch/{trips,trip-routes}.ts` -- extensión aditiva de corrección de tripulación cerrada no congelada con motivo y bitácora append-only -- E03-REQ-94..104, INV-19.
- [x] `apps/mobile/src/**` -- acción/confirmación/encolado/sincronización y UI de resultado del cierre sugerido -- E03-REQ-67, 73, 74, INV-14.
- [x] `apps/web/src/**` -- formulario de corrección de tripulación, historial append-only y estados por rol/conflicto -- E03-REQ-94..104.
- [x] Pruebas core/API unitarias e integración PostgreSQL/móvil/web -- matriz completa, roles, concurrencia, append-only y no escrituras prohibidas.
- [x] Verificación completa y commit en `main`; plan en `built` y diferidos en `deferred-work.md`.

**Acceptance Criteria:**
- E03-REQ-67..74: WHEN el operador señala regreso en viaje `en_curso` publicado y la telemetría preferida prueba corralón antes de la compuerta, the system shall responder `aceptada` y abrir o mantener `cierre_sugerido` sin cerrar el viaje; en los demás casos shall responder `no_procede` con motivo o error reintentable según contrato.
- E03-REQ-94..104: WHEN el supervisor corrige la tripulación de un viaje `cerrado` no congelado, the system shall actualizar solo operador y ayudantes, registrar `crew_corrected` con autor/hora/anteriores/nuevos/motivo y conservar evidencia, ruta, paradas, pedidos, horas y veredicto.
- E03-REQ-92, INV-10/14/15/19, OKR-1: aislamiento por despliegue, cola offline sin duplicar, unidad inmutable y trazabilidad verificadas por pruebas.

## Implementation Notes

- 2026-12-25: Migraciones `202612260003`, `202612260004` y `202612260005` revisadas contra E03-S5: ya cubren `mobile_close_signals` (append-only, CHECK de resultado/motivo/alerta y auditoría crudo+offset+corregido), triggers append-only de `dispatch_events` y la auditoría de reloj; no faltó nada, no se añadió migración ni se editó una aplicada. `prepareDatabase` ejerció el ciclo reversible en la suite de integración.
- 2026-12-25: Core añade `CloseSignalInput`, `CloseSignalSyncResult`, enums/constantes de ventana/vecinos/tolerancia, tipa `closeSignals[]` en `SyncRequest/Response`, amplía `UpdateTripCrewRequestSchema` (`reason?` 1..500 recortado→null, `assistantIds` 0..5 sin duplicados, `unitId` nullable) y conserva `TripDetailSchema` sin cambios.
- 2026-12-25: API: nuevo `apps/api/src/mobile/close-signals.ts` con parseo por lote, corrección de reloj validada, evaluación pura (`evaluateCloseSignal` con `classifyPreferred`, ventana ampliada ±90 s, radio haversine y `closeGateAt`) y procesamiento transaccional con advisory lock por id, conflicto entre teléfonos, `openAlert`/mantenimiento de `cierre_sugerido` de E05 e inserción en `mobile_close_signals`; `sync.ts` procesa cada señal en su transacción. `updateTripCrew` de E02 acepta `cerrado` sin veredicto o con `frozen_at` nulo (con `FOR SHARE` en `trip_verdicts`), no evalúa `TRIP_OPERATOR_BUSY` en cerrado, mantiene unidad inmutable en cualquier estado, rechaza `cancelado` y registra `reason` en `crew_corrected`; `trip-routes.ts` pasa `reason`.
- 2026-12-25: App móvil: `logic/closeSignal.ts` encola una única señal por viaje con UUIDv7 y hora cruda, guarda el resultado terminal en `local_meta` y formatea motivos; `sync.ts` envía `closeSignals[]` por lotes, elimina aceptadas/no procede, conserva errores para reintento y respeta `426`; `CloseSignalPanel` muestra acción/confirmación/estados en la hoja y `QueueScreen` el resultado; sin ETA/OSRM/alertas.
- 2026-12-25: Web: `CrewCorrectionForm` en la ficha `Evidencia` para supervisor en viaje cerrado no congelado con catálogos de `/dispatch/catalogs`, unidad bloqueada (INV-19), operador/ayudantes (0..5), motivo opcional, franja de error/conflicto conservando valores y guardado con recarga de tripulación vigente/historial/operador de evidencia; dueño en solo lectura sin formulario; `AlertasPanel` y `POST /dispatch/trips/:id/close` de E05 intactos.
- 2026-12-25: Pruebas añadidas: `packages/core/test/close-crew.test.ts` (4), `apps/api/test/mobile-close-signals.test.ts` (6), `apps/api/test/integration/e03-cierre-tripulacion-s5.test.ts` (6 casos PostgreSQL: lote/roles/versión/revocado, aceptada/mantenida/reintento/futuro/conflicto/auditoría/append-only, cada motivo de no_procede, corralón inactivo, compuerta nula, concurrencia de alerta e id, corrección cerrada con evidencia intacta e historial, congelado/cancelado/unidad/ocupado/abiertos), `apps/mobile/test/s5-cierre-tripulacion.test.tsx` (5) y `apps/web/test/entregas-s5-tripulacion.test.tsx` (6); ajustados `e03-cola-gps-s3` (closeSignals ahora se procesa) y `e02-despacho` (cerrado no congelado acepta corrección).
- 2026-12-25: Verificación ejecutada: `pnpm -r typecheck` OK (21:44-21:45); `pnpm build` OK (21:45-21:46, incluye Expo export Android); core 65/65 (21:36), telemetry 205/205 (21:36), analysis 18/18 (21:44), fuel 18/18 (21:44), worker 117/117 (21:45), mobile 51/51 (21:36), web 336/336 (21:36-21:38); suite completa API con PostgreSQL 18 desechable en 55432: 49 archivos pasaron y 1 omitido, 529 tests pasaron y 1 omitido (21:38-21:43). Diferidos no bloqueantes en `deferred-work.md`.
- 2026-12-25: Revisión `bmad-review` y parches críticos aplicados (ver Review Triage Log). Verificación posterior: `pnpm -r typecheck` OK (22:02-22:03); `pnpm build` OK (22:02-22:03, incluye Expo export Android); mobile 51/51 (22:03), web 337/337 (22:03-22:05), S5 integración 8/8 (22:02:41), suite completa API con PostgreSQL 18 desechable en 55432: 49 archivos pasaron y 1 omitido, 531 tests pasaron y 1 omitido (22:05-22:10).

## Plan Change Log

## Review Triage Log

- 2026-12-25 - Revisión `bmad-review` sobre `731996b` (adversarial, edge-case-hunter, verification-gap). **Parcheados críticos**: bloqueo `FOR SHARE` de viaje y teléfono dentro de la transacción de la señal y relectura del `published_trip_id` vigente; idempotencia/conflicto por `id` antes de validar tiempo/viaje; serialización de encolado local por viaje, guarda de doble confirmación en `CloseSignalPanel`, `runSync` reprogramado si se pide durante una sincronización en curso y confirmación que no espera a la red; guardado del resultado terminal antes de borrar el ítem de cola; estado vacío de `QueueScreen` suprimido cuando hay resultado; fallo de recarga web tras PATCH con franja `danger` y protección contra respuestas tardías de otro viaje. Pruebas añadidas: doble encolado concurrente, limpieza de resultado previo, fallos de guardado local, lote mixto aislado, viaje inexistente `SYNC_ITEM_OUTSIDE_AUTHORIZED_UNIT`, cierre concurrente contra señal y recarga fallida en web. **Diferidos justificados** en `deferred-work.md`: recuperación contractual de señal con error permanente, alineación futura con la compuerta completa de E05 (salida/`started_at`) y corrección sin cambio real. Sin cambios en E05/E08/E07/E04.

## Design Notes

- La evaluación de la señal se separa en función pura sobre puntos candidatos y corralón para cubrir cada motivo sin base; la transacción solo lee el viaje/teléfono/corralón/telemetría, abre o mantiene la alerta de E05 e inserta la señal append-only.
- La corrección de tripulación reutiliza el endpoint y el DTO `TripDetail`; la identidad del operador en la evidencia sigue saliendo de `trips.operator_id`, por lo que corregir no reescribe eventos ni firmas.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: sin errores.
- `pnpm build` -- expected: build de todos los paquetes y apps.
- `pnpm --filter @geokontrol/core test`, `pnpm --filter @geokontrol/telemetry test`, `pnpm --filter @geokontrol/api test`, `pnpm --filter @geokontrol/worker test`, `pnpm --filter @geokontrol/web test`, `pnpm --filter @geokontrol/mobile test` -- expected: suites en verde.
- PostgreSQL desechable en 55432 y `TEST_DATABASE_URL=... pnpm --filter @geokontrol/api test` -- expected: suite completa API + integración PostgreSQL en verde.
