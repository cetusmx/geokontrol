---
title: 'Partir geofences.ts por responsabilidad'
type: refactor
ticket: story-refactor-geocercas-por-responsabilidad
created: '2026-12-14'
status: built
baseline_revision: '2a91445dbb7cf33f68c17a0a3cb2a4c687199318'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - 'packages/telemetry/src/geofences.ts'
  - 'packages/telemetry/src/index.ts'
  - 'packages/telemetry/test/geofences.test.ts'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, INV-4, INV-5

**Problem:** `packages/telemetry/src/geofences.ts` concentra 1,126 líneas y once responsabilidades, así que cada cambio del seguimiento obliga a leer y tocar un archivo que mezcla corralón, corredor, paradas, demoras, arranque y almacenamiento compartido.

**Approach:** Mover cada evaluación a `packages/telemetry/src/geofences/` en módulos de una responsabilidad (`corralon.ts`, `corredor.ts`, `paradas.ts`, `demora.ts`, `arranque.ts`, más el soporte compartido que necesiten), dejar `geofences.ts` como orquestador de `evaluateGeofences` de 400 líneas o menos y conservar exactamente la superficie pública y el comportamiento.

## Boundaries & Constraints

**Always:** `INV-4` (el arribo es evidencia, no estado) e `INV-5` (cierre trazable con su evidencia). Los movimientos son mecánicos: mismas funciones, constantes, consultas, parámetros, orden de evaluación, histéresis, compuerta, ventana de `hasCorralonExit`, tolerancia de un segundo, llaves de geocerca y claves/textos de log. `packages/telemetry/src/index.ts` sigue reexportando `geofences.js` sin cambios.

**Never:** cambiar comportamiento, esquema, contrato, dependencias, `apps/api/src` ni `apps/worker/src`; renombrar funciones o constantes; reescribir SQL; reducir el total de pruebas de telemetría (≥ 159) ni tocar las suites de API/worker. Partir `geofences.test.ts` es opcional y no se exige en este ticket.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01 | Lectura de módulos | `packages/telemetry/src/geofences/` | Un archivo por responsabilidad; todos ≤ 400 líneas | Sin error |
| REQ-02 | Lectura del orquestador | `packages/telemetry/src/geofences.ts` | ≤ 400 líneas, solo `evaluateGeofences` y reexportaciones, sin SQL de evaluación | Sin error |
| REQ-03 | Exportaciones públicas | `git grep "^export "` antes/después y `@geokontrol/telemetry` | Mismos nombres, firmas y semántica; imports de api/worker intactos | Sin error |
| REQ-04 | Evaluación y pruebas | Suites de telemetría, worker y API | Mismo comportamiento y conteos ≥ 159 / ≥ 60 / ≥ 297; typecheck y build limpios | Fallos conocidos por reloj no cuentan |

</frozen-after-approval>

## Code Map

- `packages/telemetry/src/geofences.ts:1-1126` — fuente única; exportaciones actuales en líneas 25-29, 37-41, 48-73, 75-108, 445-472, 510, 1089.
- `packages/telemetry/src/geofences.ts:24-62` — constantes de histéresis, `START_TELEMETRY_LOOKBACK_MINUTES`, `CLOSE_GATE_*` y `closeGateAt`.
- `packages/telemetry/src/geofences.ts:110-294` — tipos compartidos, `toNumber`, `minutesBetween`, `capEvidence` y SQL compartido (`loadSettings`, `loadCorralon`, `loadOpenTrip`, `loadState`, `saveState`, `insertEvent`).
- `packages/telemetry/src/geofences.ts:296-647` — corralón: `evaluateCorralon`, `evaluateReturnGate`, `hasCorralonExit`, `CorralonExitWindow`, `CorralonExitEvidence`, `CORRALON_EXIT_TOLERANCE_MS`.
- `packages/telemetry/src/geofences.ts:649-764` — corredor: `parseGeometry`, `evaluateCorridor`.
- `packages/telemetry/src/geofences.ts:766-999` — paradas: `advanceNextStop`, `evaluateStopExits`, `nextRoutableStop`, `loadVisitedStopIds`, `nextStopFromProjection`, `evaluateNextStop`.
- `packages/telemetry/src/geofences.ts:1001-1059` — demora: `evaluateDelays`.
- `packages/telemetry/src/geofences.ts:1061-1080` — aviso de arranque: `resolveStartAlert` y `START_NO_TELEMETRY_WINDOW_MINUTES`.
- `packages/telemetry/src/geofences.ts:1082-1126` — `evaluateGeofences` y su orden fijo de evaluación.
- `packages/telemetry/src/index.ts:11` — `export * from './geofences.js'`; no se toca.
- `packages/telemetry/src/normalize.ts:3` — único import interno de producción: `evaluateGeofences` y tipos.
- `packages/telemetry/test/geofences.test.ts` — 1,769 líneas; importa `../src/geofences.js`; no se toca salvo que sea imprescindible.
- `apps/worker/src/daily.ts`, `apps/api/src/**` — consumidores de `@geokontrol/telemetry`; sin cambios.
- **Exportaciones públicas actuales (19 símbolos):** `GEOFENCE_HYSTERESIS_MINUTES`, `GEOFENCE_HYSTERESIS_POINTS`, `START_TELEMETRY_LOOKBACK_MINUTES`, `CLOSE_GATE_MIN_MINUTES`, `CLOSE_GATE_RATIO`, `TRIP_UNCLOSED_HOURS`, `closeGateAt`, `START_NO_TELEMETRY_WINDOW_MINUTES`, `DELIVERY_ALERT_MINUTES`, `EvaluateGeofencePoint`, `GeofenceEvaluationOptions`, `StartTripSignal`, `CloseTripSignal`, `GeofenceEvaluation`, `CorralonExitWindow`, `CORRALON_EXIT_TOLERANCE_MS`, `CorralonExitEvidence`, `hasCorralonExit`, `evaluateGeofences`.
- **Mapa símbolo → archivo:** `compartido.ts` = `GEOFENCE_HYSTERESIS_MINUTES`, `GEOFENCE_HYSTERESIS_POINTS`, `TRIP_UNCLOSED_HOURS`, los cinco tipos base (`EvaluateGeofencePoint`, `GeofenceEvaluationOptions`, `StartTripSignal`, `CloseTripSignal`, `GeofenceEvaluation`), tipos internos (`*Row`, `GeofenceSettings`) y los seis helpers/SQL compartidos. `corralon.ts` = `START_TELEMETRY_LOOKBACK_MINUTES`, `CLOSE_GATE_MIN_MINUTES`, `CLOSE_GATE_RATIO`, `closeGateAt`, `CorralonExitWindow`, `CORRALON_EXIT_TOLERANCE_MS`, `CorralonExitEvidence`, `hasCorralonExit`, `evaluateCorralon`, `evaluateReturnGate`. `arranque.ts` = `START_NO_TELEMETRY_WINDOW_MINUTES`, `resolveStartAlert`. `corredor.ts` = `evaluateCorridor` (interno). `paradas.ts` = `evaluateNextStop` y helpers (internos). `demora.ts` = `evaluateDelays` (interno). `geofences.ts` = `evaluateGeofences` y reexporta los 19 públicos; `DELIVERY_ALERT_MINUTES` se reexporta directo de `@geokontrol/core`. Los módulos hijos importan de `compartido.ts` y nunca de `geofences.ts`; `compartido.ts` usa `import type { TelemetryQueryable } from '../normalize.js'` para no crear ciclo.

## Tasks & Acceptance

**Execution:**
- [x] `packages/telemetry/src/geofences/compartido.ts` — concentrar tipos, constantes compartidas, helpers y el SQL de `loadSettings`, `loadCorralon`, `loadOpenTrip`, `loadState`, `saveState` e `insertEvent` movido tal cual — evita SQL de evaluación en el orquestador y duplicación entre módulos.
- [x] `packages/telemetry/src/geofences/corralon.ts` — mover `evaluateCorralon`, `evaluateReturnGate`, `hasCorralonExit`, `closeGateAt`, sus constantes, interfaces y SQL sin cambios — una responsabilidad ≤ 400 líneas.
- [x] `packages/telemetry/src/geofences/corredor.ts` — mover `parseGeometry` y `evaluateCorridor` con su SQL intacto — una responsabilidad ≤ 400 líneas.
- [x] `packages/telemetry/src/geofences/paradas.ts` — mover `advanceNextStop`, `evaluateStopExits`, `nextRoutableStop`, `loadVisitedStopIds`, `nextStopFromProjection` y `evaluateNextStop` con su SQL intacto — una responsabilidad ≤ 400 líneas.
- [x] `packages/telemetry/src/geofences/demora.ts` — mover `evaluateDelays` con su SQL intacto — una responsabilidad ≤ 400 líneas.
- [x] `packages/telemetry/src/geofences/arranque.ts` — mover `resolveStartAlert` y `START_NO_TELEMETRY_WINDOW_MINUTES` — una responsabilidad ≤ 400 líneas.
- [x] `packages/telemetry/src/geofences.ts` — dejar solo `evaluateGeofences` y las reexportaciones de la superficie pública exacta (incluido `DELIVERY_ALERT_MINUTES`) — ≤ 400 líneas y sin SQL.
- [x] Verificar exportaciones antes/después, conteos de líneas y suites según `## Verification`.

**Acceptance Criteria:**
- REQ-01: WHEN se lee `packages/telemetry/src/geofences/`, the system shall tener corralón (con compuerta y `hasCorralonExit`), corredor, paradas, demora y aviso de arranque en archivos separados de 400 líneas o menos.
- REQ-02: WHEN se lee `packages/telemetry/src/geofences.ts`, the system shall mostrar solo el orquestador de `evaluateGeofences` y reexportaciones, de 400 líneas o menos y sin SQL de evaluación.
- REQ-03: WHEN se compara `git grep "^export "` antes y después y se importa `@geokontrol/telemetry`, the system shall exponer los mismos nombres, firmas y semántica.
- REQ-04: WHEN se corren typecheck, build y las suites de telemetría, worker y API, the system shall conservar el comportamiento y los conteos mínimos sin mover imports de api/worker.

## Implementation Notes

- Refactor mecánico completado: `geofences/compartido.ts` (229 líneas), `corralon.ts` (397), `corredor.ts` (133), `paradas.ts` (248), `demora.ts` (64), `arranque.ts` (27) y `geofences.ts` (111). Las 16 consultas y sus parámetros se conservaron; los 19 exports públicos siguen desde `@geokontrol/telemetry`.
- Verificación 2026-12-14 12:01–12:02 local: typecheck y build limpios; telemetría 159/159; worker 60/60; API con base desechable 297/297. Revisión quick sin hallazgos. Diferido: partir `geofences.test.ts`, registrado en `deferred-work.md`.

## Plan Change Log

## Review Triage Log

- Ronda 1 (lente quick, 2026-12-14): sin hallazgos.

## Design Notes

- **Soporte compartido en `compartido.ts`.** `loadState`, `saveState`, `insertEvent`, `loadSettings`, `loadCorralon` y `loadOpenTrip` los usan varios módulos; centralizarlos deja `geofences.ts` sin SQL y evita copias que los dobles de prueba detectarían. Las 16 consultas de `geofences.ts` y sus parámetros se copian sin reformatear ni reordenar; `corralon.ts` queda cerca de 400 líneas, así que sus tipos/helpers compartidos se quedan en `compartido.ts` y no se añaden comentarios nuevos.
- **Reexportación explícita y tipos.** `geofences.ts` separa `export type { ... }` de las reexportaciones de valores por `isolatedModules` (TS1205), reexporta solo los 19 símbolos públicos actuales sin ampliar la superficie con helpers internos y conserva `index.ts` igual.
- **Pruebas.** La suite de geocercas no necesita dividirse para este ticket; si se difiere, se registra en `_bmad-output/initiative-geokontrol/deferred-work.md` con su motivo. El total de telemetría no puede bajar de 159.

## Verification

**Commands:**
- `git grep "^export " packages/telemetry/src/geofences.ts` antes de tocar código y comparación de los 19 nombres (valores y tipos) desde `@geokontrol/telemetry` después, incluyendo firmas — expected: mismos 19 exports públicos sin TS1205.
- Revisión del diff de las consultas SQL movidas (`git diff -U0 -- packages/telemetry/src/geofences.ts packages/telemetry/src/geofences/`) — expected: mismas 16 consultas, textos y parámetros sin reformatear.
- Conteo de líneas de `packages/telemetry/src/geofences/*.ts` y `packages/telemetry/src/geofences.ts` — expected: todos ≤ 400.
- `pnpm -r typecheck` — expected: sin errores.
- `pnpm build` — expected: completo; ejecutar worker/API después porque consumen `dist`.
- `pnpm --filter @geokontrol/telemetry test` — expected: ≥ 159 pruebas en verde.
- `pnpm --filter @geokontrol/worker test` — expected: ≥ 60 pruebas en verde.
- Base desechable `docker run -d --rm --name gktest-pg -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine` y `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` — expected: ≥ 297 pruebas; reportar la hora y excluir fallos conocidos por reloj.
