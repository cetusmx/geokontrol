---
title: 'Decisiones de costura E03/E05/E02: cierre sugerido y corrección de tripulación'
type: feature
ticket: 'story-decisiones-de-costura-e03-e05-e02'
created: '2026-12-26'
status: built
baseline_revision: '9246f51a904c9d2a15c1f7db2229b26c64659dd6'
route: full
route_source: auto
risk: medium
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - "_bmad-output/backlog/story-decisiones-de-costura-e03-e05-e02.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml"
  - "docs/decisions/adr-e03-sincronizacion-normalizador-e05-y-cierre-sugerido.md"
  - "docs/decisions/adr-correccion-de-tripulacion-de-viaje-cerrado.md"
  - "infra/migrations/202612260007_mobile_discard_items_audit.sql"
  - "infra/migrations/202612260003_close_signals.sql"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06, REQ-07, REQ-08, REQ-09, REQ-10, REQ-11, REQ-12; INV-19

**Problem:** La señal de cierre sugerido evalúa una ventana/radio sin exigir `started_at`, salida del corralón ni prueba anclada al viaje antes de la compuerta, y la corrección de tripulación inserta `dispatch_events:crew_corrected` aunque no cambie nada. Ambas costuras quedaron decididas el 2026-12-26 (AD-89, AD-90) con contratos v1.3.0/v1.2.0 ya actualizados.

**Approach:** Alinear `evaluateCloseSignal`/`processCloseSignal` con la compuerta completa de E05 reutilizando `hasCorralonExit`, `classifyPreferred`, `closeGateAt` y la alerta existente sin cerrar el viaje, y rechazar con `409 TRIP_CREW_NO_CHANGE` el `PATCH /crew` sin cambio real tras normalizar y antes de validar activos/ocupación.

## Boundaries & Constraints

**Always:** `INV-19` (se corrige la persona, no la unidad); E05 conserva compuerta, salida, telemetría preferida, alerta y cierre efectivo; `sin_prueba_corralon` cubre `started_at` nulo, sin salida, sin corralón activo y sin prueba anclada; la señal nunca cierra el viaje ni escribe `close_source`/`closed_by`/`closed_at`; precedencia de `PATCH /crew`: 400 → 404 → 409 `TRIP_UNIT_IMMUTABLE` → estado no editable → 409 `TRIP_CREW_NO_CHANGE` → activos/`TRIP_OPERATOR_BUSY` solo con cambio real → escritura; `reason` solo se guarda con cambio real.

**Never:** no cambiar reglas de E05 ni `hasCorralonExit`; no editar migraciones aplicadas (`202612260003`, `202612260007`); no crear motivo nuevo de cierre; no tocar E04/E05/E07/E08, compuerta FMC130 ni la salida de errores permanentes de cola; no alterar `cerrado` no congelado ni omitir `TRIP_OPERATOR_BUSY` solo en `cerrado`.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|---------------|---------------------------|----------------|
| REQ-01, REQ-04 | STARTED_AT_NULL | Viaje `en_curso` con `started_at` nulo | `no_procede` con `sin_prueba_corralon`, sin alerta | Resultado terminal auditado |
| REQ-02, REQ-04 | NO_EXIT | Viaje iniciado sin salida del corralón | `no_procede` con `sin_prueba_corralon` | Resultado terminal auditado |
| REQ-03, REQ-04 | UNANCHORED_PROOF | Punto preferido antes de `started_at − 1 s`, fuera de ventana o en/después de la compuerta | `no_procede` con `sin_prueba_corralon` | Resultado terminal auditado |
| REQ-03, REQ-04 | AFTER_GATE | `capturedAtCorregido >= gateAt` con prueba anclada antes de la compuerta | `no_procede` con `en_o_despues_de_compuerta` | Resultado terminal auditado |
| REQ-02, REQ-07 | ACCEPTED | Viaje `en_curso`, `started_at`, salida y prueba preferida válidos antes de la compuerta | `aceptada`; alerta `cierre_sugerido` con `startedAt`, `exitEvidenceId`, `exitEvidenceAt`; viaje sin columnas de cierre | Sin error |
| REQ-01, REQ-07 | NON_ACTIVE_TRIP | Viaje `asignado`, `cancelado` o `cerrado` | `no_procede` con `trip_no_en_curso`; sin cierre | Resultado terminal auditado |
| REQ-08, REQ-09, REQ-10 | CREW_NOOP | Operador y conjunto de ayudantes iguales tras normalizar, con o sin motivo distinto | `409 TRIP_CREW_NO_CHANGE`; sin `crew_corrected` ni escritura; sin validar activos/ocupación | Rechazo explícito |
| REQ-11 | CREW_PRECEDENCE | No-op con unidad distinta, estado congelado/cancelado o cambio real en cerrado no congelado | Gana unidad/estado antes del no-op; cambio real en cerrado no congelado escribe evento con `reason` | Códigos de contrato |
| REQ-05, REQ-06, REQ-12 | DOC_AND_SUITES | Contrato v1.3.0/v1.2.0 y suites ejecutadas | Código, pruebas y contratos alineados; fecha y verificación registradas | Sin migración nueva |

</frozen-after-approval>

## Code Map

- `apps/api/src/mobile/close-signals.ts` — `EvaluateCloseSignalInput`, `evaluateCloseSignal` y `processCloseSignal`; ya importa `classifyPreferred`, `closeGateAt`, `haversineMeters`, `openAlert`; añadir `hasCorralonExit`/`CORRALON_EXIT_TOLERANCE_MS` de `@geokontrol/telemetry`, leer `started_at` del viaje, ampliar `detail` y reutilizar `sin_prueba_corralon`.
- `apps/api/src/dispatch/trips.ts` — `updateTripCrew` (líneas ~2531-2646); hoy valida operador/ocupación/ayudantes antes de leer `trip_assistants`; reordenar lectura vigente, comparación normalizada/no-op y validación/escritura. `crewCorrectionUnitError` y `crewCorrectionStateError` ya implementan precedencias de unidad/estado.
- `packages/core/src/errors.ts` — `TRIP_CREW_NO_CHANGE` ya existe (409 en contrato); no requiere cambio.
- `packages/telemetry/src/geofences/corralon.ts` — `hasCorralonExit`, `CORRALON_EXIT_TOLERANCE_MS`, `closeGateAt`; reutilizar sin modificar.
- `apps/api/test/mobile-close-signals.test.ts` — pruebas unitarias de evaluación y helpers de tripulación.
- `apps/api/test/integration/e03-cierre-tripulacion-s5.test.ts` — integración PostgreSQL; sembrar salidas de corralón con `addCorralonExit` y cubrir casos nuevos y no-op de tripulación.
- `apps/api/test/support/telemetry.ts` — helpers `addCorralonExit`, `insertPoint`, `ensureCorralon`; reutilizar.
- `infra/migrations/202612260003_close_signals.sql`, `202612260007_mobile_discard_items_audit.sql` — solo verificar que cubren motivos/estructura; no editar.

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/src/mobile/close-signals.ts` — exigir `startedAt`/`exitEvidence` y prueba preferida en `[max(capturedAtCorrector − 5 min, started_at − 1 s), min(capturedAtCorregido + 2 min, gateAt))` estrictamente antes de `gateAt`, con `en_o_despues_de_compuerta` cuando corresponda; `processCloseSignal` llama `hasCorralonExit` y agrega `startedAt`/`exitEvidenceId`/`exitEvidenceAt` al detalle sin cerrar. — REQ-01..REQ-07.
- [x] `apps/api/src/dispatch/trips.ts` — normalizar y comparar tripulación como conjunto/operador en minúsculas antes de validar activos u ocupación; rechazar no-op con `409 TRIP_CREW_NO_CHANGE` sin escribir/evento; conservar precedencias y regla de `cerrado`. — REQ-08..REQ-11.
- [x] `apps/api/test/mobile-close-signals.test.ts` — actualizar fixture y añadir casos de `startedAt` nulo, sin salida, prueba fuera de anclaje/ventana/compuerta, límites de compuerta y normalización de tripulación. — REQ-01..REQ-10.
- [x] `apps/api/test/integration/e03-cierre-tripulacion-s5.test.ts` — sembrar salidas, cubrir casos de compuerta/anclaje/detalle, verificar no escritura de columnas de cierre y matriz de no-op/precedencia/cambio real con `crew_corrected` y `reason`. — REQ-01..REQ-11.
- [x] `apps/api/test/infra.test.ts`, `apps/api/test/integration/e02-despacho.test.ts` — alinear la lista de migraciones con `202612260007` y el caso de ayudante inactivo al preceder el no-op antes de validar activos. — REQ-11, REQ-12.
- [x] `_bmad-output/backlog/story-decisiones-de-costura-e03-e05-e02.md` y `_bmad-output/initiative-geokontrol/deferred-work.md` — registrar fecha/verificación en Notes y resolver los dos diferidos de E03-S5. — REQ-12.

**Acceptance Criteria:**
- REQ-01: WHEN una señal llega para viaje `en_curso` sin `started_at`, the system shall responder `no_procede` con `sin_prueba_corralon`.
- REQ-02: WHEN no existe salida del corralón según `hasCorralonExit`, the system shall responder `no_procede` con `sin_prueba_corralon`.
- REQ-03: WHEN la prueba preferida está fuera del anclaje/ventana o en/después de la compuerta, the system shall no aceptar la señal.
- REQ-04: WHEN se evalúa la señal, the system shall reutilizar reglas de E05 sin crear un tercer camino de cierre.
- REQ-05: WHEN se revisa el contrato de E03 v1.3.0, it shall describir la compuerta completa.
- REQ-06: WHEN se ejecutan las pruebas de `evaluateCloseSignal`, they shall coincidir con la compuerta completa.
- REQ-07: WHEN se acepta una señal, the system shall no cerrar el viaje ni escribir columnas de cierre.
- REQ-08: WHEN el `PATCH /crew` no cambia operador ni conjunto de ayudantes, the system shall responder 409 `TRIP_CREW_NO_CHANGE`.
- REQ-09: WHEN se rechaza el no-op, the system shall no insertar `dispatch_events:crew_corrected`.
- REQ-10: WHEN hay cambio real, the system shall guardar el `reason` normalizado en el evento.
- REQ-11: WHEN se corrige tripulación, the system shall conservar `INV-19`, unidad inmutable y extensión de `cerrado` no congelado.
- REQ-12: WHEN se verifica la corrida, the system shall registrar fecha, resultados y diferidos resueltos.

## Implementation Notes

- 2026-12-26: `evaluateCloseSignal` recibe `startedAt` y `exitEvidence`; reutiliza `hasCorralonExit`, `CORRALON_EXIT_TOLERANCE_MS`, `closeGateAt` y `classifyPreferred` de E05 sin cambios. `sin_prueba_corralon` cubre `started_at` nulo, sin salida, sin corralón activo y sin prueba anclada/antes de compuerta. El detalle de `cierre_sugerido` agrega `startedAt`, `exitEvidenceId`, `exitEvidenceAt`; nunca se llama a `closeTrip` ni se escriben columnas de cierre.
- 2026-12-26: `updateTripCrew` normaliza `operatorId` y `assistantIds` a minúsculas, compara ayudantes como conjunto (`crewCorrectionHasChange`) y decide el no-op tras unidad/estado y antes de validar activos/ocupación; devuelve `409 TRIP_CREW_NO_CHANGE` sin escrituras ni `dispatch_events:crew_corrected`. `reason` solo se registra con cambio real.
- 2026-12-26: `202612260003` cubre los cuatro motivos y `202612260007` ya cubría la estructura necesaria; no se añadió migración nueva. Se actualizó la lista de migraciones de `infra.test.ts` con `202612260007` y el caso de ayudante inactivo de `e02-despacho.test.ts` para probar rechazo con cambio real.
- Verificación 2026-12-26 (America/Mexico_City): `pnpm -r typecheck` (14:47 y 15:12) OK; `pnpm build` 14:49-14:51 OK; suites core 65/65, telemetry 205/205, analysis 18/18, fuel 18/18, worker 117/117, mobile 51/51 (14:49-14:50), web 341/341 (15:12-15:14); suite completa de API 544/544 + 1 suite condicional omitida (545) contra PostgreSQL 18 desechable NUEVO en puerto 55432 con ciclo de migraciones (15:02:01-15:12:17). Diferidos de E03-S5 en `deferred-work.md` marcados como resueltos.
- Revisión `bmad-review` (adversarial, edge-case-hunter, verification-gap), 2026-12-26: parches críticos aplicados. `evaluateCloseSignal` rechaza evidencia de salida o arranque posterior a `capturedAt`; `updateTripCrew` valida duplicados/tope de ayudantes antes del no-op; mensaje de `sin_prueba_corralon` neutralizado en API y móvil; pruebas añadidas para `notAfter=capturedAtCorregido` (salida entre crudo y corregido, salida posterior, ausencia vigente de arranque tardío, entrada intermedia), precedencia del no-op con operador inactivo y viaje `en_curso` con mismo `unitId`; UI web mapea `TRIP_CREW_NO_CHANGE`. Re-verificado 2026-12-26 con `pnpm -r typecheck` (15:35) y `pnpm build` (15:38-15:40); suites focalizadas API 48/48 (15:36), móvil 51/51 (15:37) y web 57/57 (15:38); suite completa de API 545/545 + 1 omitida (546) contra PostgreSQL 18 desechable NUEVO en 55432 (15:42:17-15:53:50) y web 341/341 (15:53:56-15:55:16).

## Plan Change Log

## Review Triage Log

## Design Notes

- `evaluateCloseSignal` sigue siendo puro: recibe `startedAt` y `exitEvidence` ya resueltos por `hasCorralonExit`; `processCloseSignal` es el único que consulta `geofence_events` vía el predicado de E05.
- El no-op de tripulación se decide comparando `operatorId` en minúsculas y `Set(assistantIds)` en minúsculas contra la tripulación vigente; el orden posicional no es cambio. `reason` se normaliza pero no participa en la decisión.
- Sin cambios de migración: `202612260003` cubre los cuatro motivos y `202612260007` ya fue verificada; `reason` viaja en JSONB de `dispatch_events`.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: SUCCESS - OK 2026-12-26 14:47, 15:12 y 15:35
- `pnpm build` -- expected: SUCCESS - OK 2026-12-26 14:49-14:51 y 15:38-15:40
- Suites afectadas (`core` 65, `telemetry` 205, `analysis` 18, `fuel` 18, `api`, `worker` 117, `web` 341, `mobile` 51) -- expected: SUCCESS - OK 2026-12-26 14:49-15:55
- Suite completa de API con `TEST_DATABASE_URL` contra PostgreSQL 18 desechable NUEVO en puerto 55432 (ciclo de migraciones incluido) -- expected: SUCCESS sin pruebas fallidas - OK 2026-12-26 15:02:01-15:12:17 (544+1 omitida 545) y tras revisión 15:42:17-15:53:50 (545 passed | 1 skipped, 546)
