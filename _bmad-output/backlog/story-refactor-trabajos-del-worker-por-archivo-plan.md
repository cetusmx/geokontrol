---
title: 'Partir los trabajos horarios del worker por archivo'
type: refactor
ticket: story-refactor-trabajos-del-worker-por-archivo
created: '2026-12-14'
status: built
baseline_revision: '0d15b307913b1615b4c90e89781b273dcbe77226'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - 'apps/worker/src/daily.ts'
  - 'apps/worker/src/index.ts'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04

**Problem:** `apps/worker/src/daily.ts` tiene 1,066 líneas y siete trabajos horarios en un solo archivo, cada uno con su propia copia del sobre de `pg_try_advisory_lock`, lo que mezcla responsabilidades y repite la toma, liberación y registro del candado ocupado.

**Approach:** Mover cada trabajo a `apps/worker/src/jobs/` en su propio archivo (`corralon-check.ts`, `pending-start.ts`, `mute-start.ts`, `pending-close.ts`, `unclosed-trip.ts`, `open-shipments.ts`, `verdict-freeze.ts`), concentrar el candado en `jobs/advisory-lock.ts` y dejar `daily.ts` como barril de reexportación para que `index.ts` y las pruebas conserven sus imports.

## Boundaries & Constraints

**Always:** los nombres de evento de log, las claves numéricas de `advisory_lock`, el SQL literal, los umbrales, la cadencia y el registro de cada trabajo en `index.ts` quedan idénticos; `PendingCloseResult` conserva `skippedNoExit`, `skippedTrips` y el resto de sus campos; el orden de bloqueo y el consumo de `seq` no cambian; la lista de exports públicos de `daily.ts` es idéntica antes y después.

**Never:** cambiar comportamiento, esquema, contrato, dependencias, `packages/telemetry`, `apps/api` ni `index.ts` más allá del import si cambiara el archivo; renombrar funciones, constantes o tipos; reformatear SQL; añadir comentarios nuevos innecesarios.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01 | Tamaño de cada archivo de `jobs/` | `apps/worker/src/jobs/*.ts` | Todos ≤ 400 líneas | Sin error |
| REQ-02 | Búsqueda de `pg_try_advisory_lock` | `apps/worker/src` | Una sola definición en `jobs/advisory-lock.ts` | Sin error |
| REQ-03 | Nombres de evento y claves de candado antes y después | `git diff` + `grep` | Los mismos, literales | Sin error |
| REQ-04 | Suites | `worker` ≥ 60 pruebas y `api` ≥ 297 en verde; `typecheck` y `build` limpios | Mismo comportamiento y conteos o más | Fallos conocidos por reloj no cuentan |

</frozen-after-approval>

## Code Map

- `apps/worker/src/daily.ts` — 1,066 líneas; hoy concentra 7 claves `*_ADVISORY_LOCK_KEY`, interfaces `DailyQueryable`/`DailyClient`/`DailyPool`, opciones/resultados y los siete `run*Check`.
- `apps/worker/src/jobs/advisory-lock.ts` — nuevo: interfaces compartidas del pool/cliente y `withAdvisoryLock`, único sitio con `pg_try_advisory_lock` y `pg_advisory_unlock`; registra `{ event: busyEvent, reason: 'advisory_lock_busy' }`, admite `onError` opcional para el `catch` de corralón, libera en `finally` solo si tomó el candado y siempre llama `release()`.
- `apps/worker/src/jobs/corralon-check.ts` — `DAILY_ADVISORY_LOCK_KEY = 20_261_212` (20_261_212), `DEFAULT_EXPECTED_ARRIVAL`, `DEFAULT_TOLERANCE_MINUTES`, `CorralonCheckResult`, `CorralonCheckOptions`, `runCorralonCheck` y su `catch` con `telemetry_corralon_check_failed`; SQL, comentarios y evento `telemetry_corralon_check_skipped` intactos.
- `apps/worker/src/jobs/pending-start.ts` — `PENDING_START_ADVISORY_LOCK_KEY = 20_261_213`, `PENDING_START_RECOVERY_HOURS = 24`, `PendingStartOptions`, `PendingStartResult`, `runPendingStartCheck`; evento ocupado `telemetry_pending_start_check_skipped`.
- `apps/worker/src/jobs/mute-start.ts` — `MUTE_START_ADVISORY_LOCK_KEY = 20_261_214`, `MUTE_START_RECOVERY_HOURS = 24`, `MuteStartOptions`, `MuteStartResult`, `runMuteStartCheck`; evento ocupado `telemetry_mute_start_check_skipped`.
- `apps/worker/src/jobs/pending-close.ts` — `PENDING_CLOSE_ADVISORY_LOCK_KEY = 20_261_215`, `PendingCloseOptions`, `PendingCloseResult` con `skippedNoExit`/`skippedTrips`, `runPendingCloseCheck`; evento ocupado `telemetry_pending_close_check_skipped`; SQL del candidato, relectura `FOR UPDATE`, `hasCorralonExit` y `closeTrip` intactos.
- `apps/worker/src/jobs/unclosed-trip.ts` — `UNCLOSED_TRIP_ADVISORY_LOCK_KEY = 20_261_216`, `UnclosedTripOptions`, `UnclosedTripResult`, `runUnclosedTripCheck`; evento ocupado `telemetry_unclosed_trip_check_skipped`.
- `apps/worker/src/jobs/open-shipments.ts` — `OPEN_SHIPMENTS_ADVISORY_LOCK_KEY = 20_261_217`, `OpenShipmentsOptions`, `OpenShipmentsResult`, `runOpenShipmentsCheck`; evento ocupado `telemetry_open_shipments_check_skipped`.
- `apps/worker/src/jobs/verdict-freeze.ts` — `VERDICT_FREEZE_ADVISORY_LOCK_KEY = 20_261_218`, `VerdictFreezeOptions`, `VerdictFreezeResult`, `runVerdictFreezeCheck`; evento ocupado `telemetry_verdict_freeze_skipped`.
- `apps/worker/src/daily.ts` — barril final ≤ 100 líneas: conserva el comentario de cabecera y reexporta exactamente los 31 símbolos públicos actuales (7 claves, `DailyQueryable`, `DailyClient`, `DailyPool`, y por cada trabajo sus `*Options`, `*Result` y `run*Check`).
- `apps/worker/src/index.ts` — sin cambios; sigue importando `./daily.js`.
- `apps/worker/src/sweep.ts` — su `runSweepOnce` tenía otra copia del sobre con `SWEEP_ADVISORY_LOCK_KEY = 20_261_211`; por REQ-02 y la verificación de una sola definición de `pg_try_advisory_lock`, pasa a usar el mismo `withAdvisoryLock` conservando clave, SQL, evento `telemetry_sweep_skipped` y resultado.
- `apps/worker/test/daily.test.ts`, `apps/worker/test/closing-jobs.test.ts` — sin cambios; siguen importando `../src/daily.js` y sus dobles buscan `SELECT pg_try_advisory_lock` / `SELECT pg_advisory_unlock`.
- `apps/api/test/api.integration.test.ts` — importa `../../worker/src/daily.js`; sin cambios.

## Tasks & Acceptance

**Execution:**
- [x] `apps/worker/src/jobs/advisory-lock.ts` — crear el ayudante único `withAdvisoryLock` y los tipos compartidos del pool/cliente — centraliza `pg_try_advisory_lock`, `pg_advisory_unlock` y el log de candado ocupado sin alterar el orden de liberación.
- [x] `apps/worker/src/jobs/corralon-check.ts` — mover `runCorralonCheck`, su clave, constantes, tipos y SQL literal — un archivo ≤ 400 líneas.
- [x] `apps/worker/src/jobs/pending-start.ts` — mover `runPendingStartCheck`, su clave, ventana, tipos y SQL literal — un archivo ≤ 400 líneas.
- [x] `apps/worker/src/jobs/mute-start.ts` — mover `runMuteStartCheck`, su clave, ventana, tipos y SQL literal — un archivo ≤ 400 líneas.
- [x] `apps/worker/src/jobs/pending-close.ts` — mover `runPendingCloseCheck`, su clave, `PendingCloseResult`, `PendingCloseRow` y SQL literal — un archivo ≤ 400 líneas.
- [x] `apps/worker/src/jobs/unclosed-trip.ts` — mover `runUnclosedTripCheck`, su clave, tipos y SQL literal — un archivo ≤ 400 líneas.
- [x] `apps/worker/src/jobs/open-shipments.ts` — mover `runOpenShipmentsCheck`, su clave, tipos y SQL literal — un archivo ≤ 400 líneas.
- [x] `apps/worker/src/jobs/verdict-freeze.ts` — mover `runVerdictFreezeCheck`, su clave y tipos — un archivo ≤ 400 líneas.
- [x] `apps/worker/src/daily.ts` — sustituir por barril con reexportaciones explícitas de los mismos 31 símbolos — ≤ 100 líneas y sin cambios en `index.ts` ni pruebas.
- [x] `apps/worker/src/sweep.ts` — reemplazar su copia del candado por `withAdvisoryLock` conservando `SWEEP_ADVISORY_LOCK_KEY`, el evento `telemetry_sweep_skipped` y el comportamiento — deja una sola definición de `pg_try_advisory_lock` en `jobs/advisory-lock.ts`.
- [x] Verificar conteos, unicidad de `pg_try_advisory_lock`, claves/eventos y suites según `## Verification`.

**Acceptance Criteria:**
- REQ-01: WHEN se lee `apps/worker/src/jobs/`, the system shall tener un archivo por cada trabajo horario con 400 líneas o menos.
- REQ-02: WHEN se busca `pg_try_advisory_lock` en `apps/worker/src`, the system shall encontrar una sola definición, en `jobs/advisory-lock.ts`, que toma, libera y registra el candado ocupado.
- REQ-03: WHEN se compara `git diff` antes y después, the system shall conservar literales los nombres de evento de log, las claves numéricas de candado, la cadencia y el registro en `index.ts`.
- REQ-04: WHEN se corren typecheck, build y las suites de `worker` y `api`, the system shall conservar el comportamiento y los conteos mínimos con `daily.ts` como barril de menos de 100 líneas.

## Implementation Notes

- Refactor mecánico completado: `jobs/advisory-lock.ts` (55 líneas), `corralon-check.ts` (185), `pending-start.ts` (161), `mute-start.ts` (115), `pending-close.ts` (239), `unclosed-trip.ts` (122), `open-shipments.ts` (109), `verdict-freeze.ts` (48) y `daily.ts` como barril (71). `sweep.ts` (363) también usa `withAdvisoryLock` para dejar una sola definición de `pg_try_advisory_lock` en `apps/worker/src`.
- Los 31 exports públicos de `daily.ts`, las 8 claves de candado, los 24 eventos de log y todos los literales SQL de `daily.ts` y `sweep.ts` quedaron idénticos; `index.ts` y las pruebas no cambiaron.
- Revisión quick: dos hallazgos reales corregidos (alcance/orden del `catch` de corralón vía `onError` y reindentado de los dos `UPDATE ingest_runs` de `sweep.ts`), más el registro de verificación en el plan.
- Verificación final 2026-12-14 12:37–12:40 local: typecheck y build limpios; worker 60/60; API con PostgreSQL 18 desechable 297/297 (sin rojos de reloj). Diferido: dividir las suites del worker por trabajo, registrado en `deferred-work.md`.

## Plan Change Log

## Review Triage Log

- Ronda 1 (lente quick, 2026-12-14): 0 high / 1 medium / 2 low / 0 false / 0 maybe-false.
  - `apps/worker/src/jobs/corralon-check.ts` — el `catch` exterior ahora envolvía también `connect`/`release` y registraba `telemetry_corralon_check_failed` después del `finally` — verdict: medium, route: patch. Corregido con `onError` opcional dentro de `withAdvisoryLock`, que conserva el alcance y el orden originales (log antes de liberar, sin capturar `connect` ni `release`).
  - `apps/worker/src/sweep.ts` — los dos literales `UPDATE ingest_runs` se reindentaron al envolverlos — verdict: low, route: patch. Restaurado el texto literal original.
  - `_bmad-output/backlog/story-refactor-trabajos-del-worker-por-archivo-plan.md` — faltaba la evidencia de REQ-04 y las tareas estaban sin marcar — verdict: low, route: patch. Registradas las corridas finales en Implementation Notes y marcadas las tareas al cerrar.

## Design Notes

- **Ayudante único de candado.** `withAdvisoryLock` recibe `pool`, `key`, `busyEvent`, `log`, `run` y un `onError` opcional, toma la conexión, ejecuta `SELECT pg_try_advisory_lock($1) AS locked`, registra `{ event: busyEvent, reason: 'advisory_lock_busy' }` si está ocupado y devuelve `{ acquired: false }`; si lo toma, ejecuta `run(client)`, captura errores solo para avisar `onError` (antes del `finally`) y en `finally` libera con `SELECT pg_advisory_unlock($1)` únicamente cuando lo tomó (ignorando fallos con `.catch(() => undefined)`) y siempre hace `client.release()`. Solo corralón pasa `onError` para conservar su `telemetry_corralon_check_failed` en el mismo punto y orden que antes.
- **Sin archivos extra.** Los tipos compartidos `DailyQueryable`, `DailyClient` y `DailyPool` viven en `advisory-lock.ts` y se reexportan desde `daily.ts`; `errorMessage` se mantiene local en los cuatro trabajos que lo usaban.
- **Reexportación explícita.** `daily.ts` separa valores y tipos para no romper `isolatedModules`, no expone `withAdvisoryLock` ni los nuevos tipos internos, y conserva exactamente los 31 nombres públicos actuales.
- **Barrido incluido.** `sweep.ts` no es uno de los siete trabajos de `daily.ts`, pero tenía la única otra copia del sobre; usar el mismo ayudante deja una sola definición de `pg_try_advisory_lock` sin mover su archivo ni cambiar su clave, SQL o eventos.

## Verification

**Commands:**
- Conteo de líneas de `apps/worker/src/jobs/*.ts` y `apps/worker/src/daily.ts` — expected: cada trabajo y `advisory-lock.ts` ≤ 400; `daily.ts` ≤ 100.
- `git grep -n "pg_try_advisory_lock" -- apps/worker/src` — expected: una sola ocurrencia, en `apps/worker/src/jobs/advisory-lock.ts`.
- `git diff` + `grep` de las 7 claves `*_ADVISORY_LOCK_KEY` y de todos los eventos `telemetry_*`/`advisory_lock_busy` — expected: mismos valores y literales; `index.ts` sin cambios.
- `pnpm -r typecheck` — expected: sin errores.
- `pnpm build` — expected: completo.
- `pnpm --filter @geokontrol/worker test` — expected: ≥ 60 pruebas en verde.
- `docker run -d --rm --name gktest-pg -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine` y `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` — expected: ≥ 297 pruebas; reportar la hora y excluir fallos conocidos por reloj.
