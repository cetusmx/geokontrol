---
type: story
title: "Decisiones de costura E03/E05/E02: cierre sugerido y corrección de tripulación"
refined: true
hitl: false
risk: medium
okrs: []
invariants: [INV-19]
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml"
  - "docs/decisions/adr-e03-sincronizacion-normalizador-e05-y-cierre-sugerido.md"
  - "docs/decisions/adr-correccion-de-tripulacion-de-viaje-cerrado.md"
  - "apps/api/src/mobile/close-signals.ts"
  - "apps/api/src/dispatch/trips.ts"
  - "packages/core/src/errors.ts"
  - "packages/telemetry/src/geofences/corralon.ts"
after: []
---

# Decisiones de costura E03/E05/E02: cierre sugerido y corrección de tripulación

## Description

Cierra las dos decisiones de costura de E03-S5 que el dueño resolvió el 2026-12-26. La señal de cierre sugerido adopta la compuerta completa de E05 y reutiliza sus reglas sin crear un tercer camino de cierre; la corrección de tripulación sin cambio real se rechaza con `TRIP_CREW_NO_CHANGE` sin insertar `dispatch_events:crew_corrected`. El contrato de E03, `evaluateCloseSignal`, `updateTripCrew` y sus pruebas se alinean con ambas decisiones; la app nunca cierra el viaje ni escribe `close_source`, `closed_by` o `closed_at`.

## Requirements

- **REQ-01 - Viaje en curso iniciado:** La señal de cierre sugerido shall exigir viaje `en_curso` y `started_at` no nulo.
- **REQ-02 - Salida del corralón:** La señal shall exigir evidencia de salida del corralón posterior a `started_at` según la regla de E05.
- **REQ-03 - Prueba de corralón anclada:** La telemetría preferida de E05 shall probar corralón dentro del anclaje temporal del viaje y antes de la compuerta.
- **REQ-04 - Sin tercer camino de cierre:** La evaluación shall reutilizar las reglas de E05 sin crear un tercer camino de cierre.
- **REQ-05 - Contrato de cierre sugerido:** El contrato de E03 shall describir la compuerta completa de cierre sugerido.
- **REQ-06 - Evaluación y pruebas alineadas:** `evaluateCloseSignal` y sus pruebas shall alinear la evaluación con la compuerta completa decidida.
- **REQ-07 - Prohibición de cierre desde la app:** La app shall conservar la prohibición de cerrar el viaje y de escribir columnas de cierre.
- **REQ-08 - Corrección sin cambio rechazada:** IF la corrección de tripulación no cambia operador, ayudantes ni motivo tras normalizar, THEN el sistema shall responder `TRIP_CREW_NO_CHANGE`.
- **REQ-09 - Sin evento idéntico:** La corrección de tripulación rechazada shall omitir la inserción de `dispatch_events:crew_corrected`.
- **REQ-10 - Motivo solo con cambio real:** El motivo opcional shall registrarse solo cuando exista un cambio real de tripulación.
- **REQ-11 - Invariantes de tripulación:** La corrección de tripulación shall conservar `INV-19`, la unidad inmutable y la extensión aditiva de viaje cerrado no congelado.
- **REQ-12 - Registro fechado:** Las decisiones shall quedar registradas con fecha en este ticket y en sus notas.

## Invariants & Boundaries

- Binding invariants: `INV-19` (se corrige la persona, no la unidad) y las reglas de cierre de E05.
- Must not change: la prohibición de cerrar el viaje desde la app ni la escritura de `close_source`, `closed_by` o `closed_at` por la señal.
- Must not change: la captura real de FMC130/E08 ni las reglas de normalización de telemetría.
- Must not change: la extensión aditiva de tripulación de viaje cerrado no congelado (`cerrado` con veredicto no congelado, `reason?`, `TRIP_VERDICT_FROZEN`, sin `TRIP_OPERATOR_BUSY` en `cerrado`) y la unidad inmutable.
- Fuera de este ticket: la salida contractual para errores permanentes de cola y el endurecimiento de mostrador.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02, REQ-03, REQ-04 | Señal con viaje asignado, `en_curso` sin `started_at`, sin salida del corralón, sin prueba preferida en ventana o después de la compuerta | La evaluación no acepta la señal, no abre `cierre_sugerido` y no cierra el viaje; con la compuerta completa cumple reutilizando las reglas de E05 | Revisión de contrato + Test API |
| REQ-05, REQ-06, REQ-07 | Contrato de E03 y pruebas de `evaluateCloseSignal` | Contrato, evaluación y pruebas coinciden con la compuerta completa; la señal nunca escribe columnas de cierre | Revisión de contrato + Test API + suite API |
| REQ-08, REQ-09, REQ-10 | `PATCH /crew` con operador, ayudantes y motivo iguales tras normalizar; después con cambio real | Sin cambio: `TRIP_CREW_NO_CHANGE` sin `crew_corrected`; con cambio real hay evento y motivo guardado | Test API + Integración PostgreSQL |
| REQ-11, REQ-12 | Corrección de viaje cerrado no congelado, congelado o cancelado y revisión documental | `INV-19` y la extensión cerrada se conservan; decisiones fechadas en ticket y Notes | Test API + Integración + revisión documental |

Verify: la señal de cierre sugerido aplica la compuerta completa de E05 sin cierre ni tercer camino, la corrección de tripulación sin cambio real responde `TRIP_CREW_NO_CHANGE` sin evento, y `INV-19` y la extensión de viaje cerrado no congelado siguen vigentes.

## References

- source - `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md`, acción 5 (H-13, H-14)
- contract - `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml`, `close_signal_processing` y extensión de tripulación
- decision - `docs/decisions/adr-e03-sincronizacion-normalizador-e05-y-cierre-sugerido.md`, `AD-89`
- decision - `docs/decisions/adr-correccion-de-tripulacion-de-viaje-cerrado.md`, `AD-90`
- evidence - `_bmad-output/initiative-geokontrol/deferred-work.md`, entradas de E03-S5 sobre compuerta completa y no-op

## Notes

- Owner: Dueño/arquitecto (Winston), con soporte de desarrollo API.
- Aclaración 2026-12-25: la extensión aditiva de tripulación de viaje cerrado (`cerrado` con veredicto no congelado, `reason?`, `TRIP_VERDICT_FROZEN`, sin `TRIP_OPERATOR_BUSY` en `cerrado`) ya quedó reflejada en el contrato de E02 v1.1.0 y en su arquitectura v1.2.0; no está pendiente de este ticket.
- Decision: 2026-12-26 — Cierre sugerido: SE ADOPTA la compuerta completa de E05 para evaluar la señal del operador. El viaje debe estar `en_curso`, iniciado (`started_at` no nulo), con salida del corralón posterior a `started_at` y con telemetría preferida de E05 que pruebe corralón dentro del anclaje temporal/ventana del viaje y antes de la compuerta. Se reutilizan las reglas de E05 sin crear un tercer camino de cierre. El contrato de E03, `evaluateCloseSignal` y sus pruebas deben alinearse; la app nunca cierra el viaje ni escribe `close_source`, `closed_by` o `closed_at`.
- Decision: 2026-12-26 — Corrección de tripulación sin cambio real: SE RECHAZA explícitamente como no-op, con error dedicado `TRIP_CREW_NO_CHANGE`, sin insertar `dispatch_events:crew_corrected`, cuando operador, ayudantes y motivo (si aplica) no cambian tras normalizar. El motivo opcional solo se registra cuando hay un cambio real. Se conservan `INV-19`, la unidad inmutable y la extensión aditiva de viaje cerrado no congelado ya acordada.
- Deltas para Winston (arquitecto) — cierre sugerido: actualizar el contrato de E03 (`close_signal_processing.validations`, `accepted`, `close_signal.source_of_truth`, `schema_ownership.read_by_e03` y `changes_required.e05`) para exigir viaje `en_curso` con `started_at` no nulo, la evidencia de salida del corralón con el predicado de E05 (`hasCorralonExit`: salida en `[started_at − 1 s, hecho juzgado]` o ausencia vigente) y la prueba preferida dentro del anclaje temporal/ventana del viaje y antes de la compuerta. El contrato debe fijar si `started_at` nulo o la ausencia de salida usa el `reasonCode` existente `sin_prueba_corralon` o uno nuevo; un motivo nuevo exige migración aditiva nueva porque `202612260003` (aplicada) tiene `mobile_close_signals_reason_ck` con los cuatro motivos actuales y no se edita. `evaluateCloseSignal` requiere recibir `startedAt` y la evidencia de salida (o consumir el predicado de E05) y E03 necesita leer `geofence_events` a través de esa regla; confirmar que `hasCorralonExit` de `@geokontrol/telemetry` se reutiliza sin cambiar E05. Enmendar `AD-89` si refleja la compuerta nueva, sin crear tercer camino de cierre.
- Deltas para Winston (arquitecto) — corrección de tripulación: añadir `TRIP_CREW_NO_CHANGE` a `packages/core/src/errors.ts` y a los contratos de E02 (`dispatch_crew_extension`) y E03 (`e02_extension.errors`, `changes_required.e02`), fijando el código HTTP de rechazo (los errores de regla actuales usan 409). El contrato debe precisar la normalización de la comparación (identificador de operador, conjunto de ayudantes y `reason` recortado, vacío como nulo), la precedencia frente a `TRIP_UNIT_IMMUTABLE`, estado no editable y validación de miembros activos, y si un motivo distinto con tripulación idéntica también es no-op (la decisión dice que el motivo solo se registra cuando hay cambio real). No requiere migración: `reason` viaja en el payload JSONB de `dispatch_events`; actualizar `AD-90` si aplica.
- Decision: 2026-12-26 — construido en `built` (no `done`) sobre `9246f51a904c9d2a15c1f7db2229b26c64659dd6`. Verificación de esta corrida (America/Mexico_City): `pnpm -r typecheck` OK (14:47 y 15:12), `pnpm build` OK (14:49-14:51), suites core 65/65, telemetry 205/205, analysis 18/18, fuel 18/18, worker 117/117, mobile 51/51 (14:49-14:50) y web 341/341 (15:12-15:14); suite completa de API 544/544 + 1 suite condicional omitida (545) contra PostgreSQL 18 desechable NUEVO en el puerto 55432 con ciclo de migraciones (15:02:01-15:12:17). No se añadió migración; `202612260003` y `202612260007` cubren lo necesario. Los dos diferidos de E03-S5 en `deferred-work.md` quedaron marcados como resueltos. El ticket de salida contractual para errores permanentes de cola sigue fuera de este trabajo.
- Revisión `bmad-review` 2026-12-26: parches críticos aplicados (guarda temporal de evidencia en `evaluateCloseSignal`, validación de forma de ayudantes antes del no-op en `updateTripCrew`, mensaje neutral de `sin_prueba_corralon`, pruebas de `notAfter=capturedAtCorregido`/ausencia vigente/operador inactivo/`en_curso` y mapeo web de `TRIP_CREW_NO_CHANGE`). Hallazgos no críticos o ya cubiertos por el contrato (orden de ayudantes como conjunto, detalle de alerta mantenida, auditoría de causa de rechazo) no cambiaron el alcance.
- Decision: 2026-12-26 - cerrado en `done` sobre `5a672a5`. Verificación de esta corrida (16:22–16:34 locales): `pnpm -r typecheck` limpio, `pnpm build` OK, suites unitarias verdes (`core` 65/65, `telemetry` 205/205, `analysis` 18/18, `fuel` 18/18, `worker` 117/117, `mobile` 51/51, web 341/341) y suite completa de API 545/545 (+ 1 suite condicional omitida del fixture real E08) contra PostgreSQL 18 desechable NUEVO en el puerto 55432 con ciclo de migraciones. Se revisaron cierre sugerido con compuerta completa E05 (`started_at` no nulo, salida vía `hasCorralonExit`, prueba preferida anclada en ventana y estrictamente antes de `gateAt`, `sin_prueba_corralon` para arranque/salida/corralón/prueba, guardas temporales, detalle de alerta y no escritura de campos de cierre), y `PATCH /crew` con normalización, precedencia exacta, `409 TRIP_CREW_NO_CHANGE` sin evento/escritura para no-op (incluido motivo distinto), validación de duplicados/tope y conservación de INV-19/cerrado no congelado/unidad inmutable; UI web mapea el no-op. Parches de revisión en `5a672a5`; diferidos de E03-S5 resueltos en `deferred-work.md`.
