---
title: 'El punto atrasado que regresa al corralón deja su evidencia'
type: feature
ticket: 'story-evidencia-de-corralon-desde-punto-atrasado'
created: '2026-12-14'
status: built
baseline_revision: 'c6c9de290defbbccaea675fd77385881ea706251'
route: oneshot
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - packages/telemetry/src/normalize.ts
  - packages/telemetry/src/geofences/corralon.ts
  - packages/telemetry/src/preference.ts
  - apps/worker/src/jobs/pending-close.ts
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, INV-4, INV-6, OKR-3

**Problem:** El normalizador solo evalúa geocercas cuando el punto avanza la posición viva; un regreso al corralón entregado atrasado por el localizador no escribe la fila `entrada`, el viaje no cierra solo y la noche no cuenta para `KR-3.2`.

**Approach:** para un punto aceptado, válido y no avanzado (`advanced = false`), evaluar solo el corralón activo: si el punto cae dentro del radio, derivar la permanencia (5 minutos, dos puntos) de los puntos preferidos y válidos ya guardados —incluido el recién insertado— y escribir la fila `entrada` con la hora y el `point_id` del punto que la completa, de forma idempotente y sin tocar estado, alertas ni viaje.

## Boundaries & Constraints

**Always:** INV-4 (el arribo es evidencia, no estado); INV-6 (un punto atrasado no mueve la posición viva ni consume `seq` ni abre alertas); solo puntos preferidos y válidos; histéresis de 5 minutos y dos puntos; la fila `entrada` enlaza el viaje abierto para que `runPendingCloseCheck` la recupere.

**Never:** no tocar `nextSeq`, `advanceLivePosition`, `shouldAdvanceLivePosition`, la rama `advanced` de `evaluateGeofences`, corredor/parada/demora/alertas, `next_stop_id`, `unit_reporting`, `unit_geofence_state`, el estado del viaje, la fila `salida` atrasada, el esquema, la llave única ni el contrato visible; no cambiar la ventana de preferencia (±90 s, 50 m) ni la histéresis.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01 | LOTE_ATRASADO | Lote atrasado con regreso que completa 5 min y 2 puntos | Una fila `entrada` con la hora y `point_id` del punto que completa; reinsertar el lote no duplica | No error expected |
| REQ-01 | AISLADO | Punto atrasado aislado dentro del radio sin permanencia | Sin fila `entrada` | No error expected |
| REQ-02 | SIN_RUIDO | Mismo lote atrasado con regreso | Posición viva, `last_seq`, `unit_geofence_state` y `next_stop_id` intactos; cero alertas nuevas | No error expected |
| REQ-03 | CUBIERTO | Punto del teléfono cubierto por un localizador dentro del radio | No cuenta como preferido ni produce entrada | No error expected |
| REQ-04 | CIERRE_RECUPERADO | Viaje `en_curso`, entrada atrasada en la compuerta, `runPendingCloseCheck` | Cierra con `closed_at` igual a la hora de la entrada y guarda veredicto | No error expected |
| REQ-05 | CAMINO_NORMAL | Punto que avanza la posición dentro del corralón | Escribe `entrada` y estado como hoy; suites existentes verdes | No error expected |

</frozen-after-approval>

## Code Map

- `packages/telemetry/src/geofences/corralon.ts` -- añadir el cálculo puro de permanencia desde historia y el registro de evidencia atrasada; reutilizar `haversineMeters`, `classifyPreferred`, `minutesBetween`, `loadCorralon`, `loadOpenTrip`, `insertEvent` y las constantes de histéresis. No tocar `evaluateCorralon`, `evaluateReturnGate` ni `hasCorralonExit`.
- `packages/telemetry/src/geofences.ts` -- re-exportar la nueva evidencia/consulta mínima.
- `packages/telemetry/src/normalize.ts` -- rama `else if (valid)` tras `if (advanced)` (~línea 372); no tocar `seq`, posición viva ni la rama normal.
- `packages/telemetry/test/geofences.test.ts` -- pruebas unitarias puras: preferidos, cubiertos, ventana de 5 min, dos puntos y punto que completa.
- `packages/telemetry/test/normalize.test.ts` -- actualizar el caso del atrasado a la nueva rama y cubrir un lote atrasado; atender la consulta nueva del doble.
- `apps/api/test/integration/` y `apps/api/test/support/` -- nueva suite PostgreSQL para los cinco escenarios, reutilizando `createUnitWithDevice`, `ensureCorralon`, `createTrip`, `addStop`, `insertPoint`, `tripRow`, `verdictOf` y `runPendingCloseCheck`.

## Tasks & Acceptance

**Execution:**
- [x] `packages/telemetry/src/geofences/corralon.ts` -- derivar permanencia de puntos preferidos válidos y registrar `entrada` idempotente con el `trip_id` del viaje abierto.
- [x] `packages/telemetry/src/geofences.ts` -- exportar la función y sus tipos mínimos.
- [x] `packages/telemetry/src/normalize.ts` -- invocar la evidencia del corralón para el punto aceptado válido que no avanzó, sin señales de viaje.
- [x] `packages/telemetry/test/geofences.test.ts` -- cubrir el cálculo puro de permanencia y fuente preferida.
- [x] `packages/telemetry/test/normalize.test.ts` -- cubrir la rama de normalización con lote atrasado y actualizar el doble.
- [x] `apps/api/test/integration/` -- añadir los escenarios REQ-01..04 y REQ-02 de PostgreSQL, incluido el cierre recuperado por `runPendingCloseCheck`.

**Acceptance Criteria:**
- REQ-01: WHEN un punto aceptado, válido y no avanzado cae dentro del radio del corralón activo y la historia preferida completa 5 minutos y dos puntos, the system shall insertar `entrada` con la hora y `point_id` del punto que la completa, de forma idempotente.
- REQ-02: WHEN se evalúa evidencia atrasada del corralón, the system shall no mover la posición viva, no consumir `seq`, no abrir ni resolver alertas, no tocar `unit_geofence_state`, `next_stop_id` ni el estado del viaje.
- REQ-03: WHEN el punto atrasado es un teléfono cubierto por un localizador, the system shall no generarlo como fuente de permanencia ni producir `entrada` por sí solo.
- REQ-04: WHEN existe la `entrada` atrasada enlazada a un viaje `en_curso` con la compuerta cumplida y salida previa, the system shall cerrarlo con `closed_at` igual a la hora de la entrada y guardar veredicto al correr `runPendingCloseCheck`.
- REQ-05: WHEN el punto avanza la posición viva, the system shall conservar la evaluación normal de geocercas sin cambios y no escribir `salida` atrasada.

## Implementation Notes

Ruta oneshot: el cambio de producción es una rama acotada más el cálculo puro de permanencia y su registro; las pruebas concentran el volumen del diff. La permanencia se deriva de la épica de puntos preferidos válidos consecutivos dentro del radio que contiene al punto aceptado, y el punto que completa es el primero de esa estancia que alcanza dos puntos y cinco minutos.

- `packages/telemetry/src/geofences/corralon.ts`: `deriveCorralonEntryEvidence` calcula la estancia y su punto de completado; `recordCorralonEntryFromHistory` comprueba la `entrada` ya existente dentro de los límites de la estancia y luego llama a `insertEvent` con el `trip_id` de `loadOpenTrip`. No toca `unit_geofence_state`, alertas ni señales de viaje.
- `packages/telemetry/src/normalize.ts`: la rama `else if (valid && originTime <= ahora)` queda fuera de `if (advanced)` y no altera la evaluación normal.
- `packages/telemetry/test/geofences.test.ts` y `normalize.test.ts`: cubren permanencia, preferencia, cubiertos, ventana, dos puntos, lote atrasado y punto futuro.
- `apps/api/test/integration/e05-evidencia-corralon-atrasada.test.ts`: cubre los cinco escenarios REQ-01..04/REQ-02 sobre PostgreSQL; la recuperación horaria consume la entrada atrasada y guarda veredicto.
- Verificación ejecutada: typecheck, build, telemetría (200), worker (60) y API con base desechable (307, 18 archivos, ~4 min).

## Plan Change Log

## Review Triage Log

- `medium` - patch: el cálculo desde historia podía insertar una segunda `entrada` de la misma estancia cuando un punto atrasado posterior desplazaba el punto que completa. Se acota la comprobación de `entrada` existente a los límites de la estancia (`since`/`until`) y se añade el caso al itinerario de integración.
- `medium` - patch: un punto válido con hora futura (dentro del margen de reloj) también queda fuera de `advanced`; se excluye de la rama de evidencia atrasada con `originTime <= ahora` y se cubre con prueba unitaria.

## Design Notes

- La consulta de historia lee los puntos de la unidad con `valid` y `source` y aplica `classifyPreferred` antes de filtrar; el punto actual debe ser preferido y estar dentro del radio.
- La estancia se delimita por puntos preferidos válidos dentro/fuera del radio; un punto fuera cierra la estancia anterior. El `insertEvent` con `origin_time` del punto que completa y la restricción única `(geofence_key, unit_id, event, origin_time)` dan la idempotencia.
- La evidencia no abre `cierre_sugerido` ni resuelve avisos: solo enlaza `trip_id` del viaje abierto (`loadOpenTrip`) para que la recuperación horaria existente la consuma.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: SUCCESS
- `pnpm build` -- expected: SUCCESS
- `pnpm --filter @geokontrol/telemetry test` -- expected: SUCCESS
- `pnpm --filter @geokontrol/worker test` -- expected: SUCCESS
- `pnpm --filter @geokontrol/api test` con `TEST_DATABASE_URL` de una base desechable -- expected: SUCCESS (297 o más casos, medir hora)
