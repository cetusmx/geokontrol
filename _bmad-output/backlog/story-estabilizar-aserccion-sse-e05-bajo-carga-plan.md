---
title: 'Estabilizar la aserción SSE de E05 bajo carga y la suite de integración'
type: bugfix
ticket: story-estabilizar-aserccion-sse-e05-bajo-carga
created: '2026-12-28'
status: done
baseline_revision: 'f71ff145d33f38f2a7b9e4416c6cd587d6f05e8a'
route: full
route_source: auto
risk: low
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - '_bmad-output/backlog/story-estabilizar-aserccion-sse-e05-bajo-carga.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/epic-comparacion-historica-retrospective.md'
  - 'apps/api/test/integration/e05-telemetria-geocercas.test.ts'
  - 'apps/api/vitest.config.ts'
  - 'apps/api/test/support/index.ts'
  - 'apps/api/src/telemetry/routes.ts'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, INV-15

**Problem:** La prueba SSE de E05 espera `event: alert` con un `Promise.race` de 4 s que deja lecturas pendientes y un diagnóstico pobre bajo carga; además el ciclo de 42 migraciones no da contexto ni detecta esquema parcial al fallar.

**Approach:** Sustituir la espera por un lector SSE en `test/support` que parsea eventos, valida orden estricto por `seq`, falla con el estado recibido y cierra el stream siempre; endurecer `prepareDatabase` con diagnóstico por migración/fase y verificación de esquema parcial sin tocar producción.

## Boundaries & Constraints

**Always:** `INV-15` (aislamiento por empresa en el stream autenticado); el snapshot sigue siendo el primer evento; los deltas se ordenan por `seq`; el ciclo reversible de 42 migraciones cabe en `hookTimeout: 30_000`; recursos del stream se liberan en éxito y error.

**Never:** cambiar endpoints SSE, orden de eventos, reglas de E05, timeouts de producción, tablas, migraciones ni comportamiento observable del producto; tocar E02/E03/E04/E06/E07/E08/E09; ocultar una regresión real alargando la espera o ignorando el orden.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01 | Delta de alerta en orden | Snapshot y alerta con `seq` siguiente | Espera determinista del evento con `id` esperado | Sin error |
| REQ-02 | Falta el evento o rompe orden `seq` | Stream cierra, expira o delta con `id <= último` | Fallo explícito con eventos recibidos y `seq` esperado | Error de aserción con diagnóstico |
| REQ-03 | Éxito o error de aserción | Stream abierto con `reader` | `cancel`/`abort`/`releaseLock` y cierre de app antes de seguir | Sin conexiones abiertas |
| REQ-04 | Migración o limpieza falla | Ciclo down/up/down/up de 42 archivos | Error claro con archivo, dirección, fase y estado de `schema_migrations`/tablas | Fallo de hook dentro de 30 s |
| REQ-05 | Varias corridas bajo carga | PostgreSQL 18 nuevo puerto 55432 | Suite completa verde repetida sin cambios de contrato | Sin flake |

</frozen-after-approval>

## Code Map

- `apps/api/test/support/sse.ts` — nuevo lector SSE de pruebas: `SseEvent`, `SseConnection`, `createSseConnection(response, controller?)`, `openSseStream(url, init)`, `waitForOrderedDelta(...)`, `waitForSseEvent(...)`; parsea frames completos y comentarios `: ping`, valida `id` entero creciente, expone `events`/`partial`, reutiliza la lectura en vuelo y `close()` cancela reader, aborta fetch y libera lock de forma idempotente. Timeout solo como guarda diagnóstica (10 s), nunca como sincronización primaria.
- `apps/api/test/support/index.ts` — `prepareDatabase`: usar un solo `PoolClient`, envolver cada down/up/delete/insert con fase, archivo, versión e índice `n/42`; comprobar tras cada down que `schema_migrations` esté vacía y no queden objetos públicos (tablas, vistas, secuencias, funciones, tipos); tras cada up que estén las 42 versiones; en `catch` inspeccionar versiones y objetos por separado y conservar `cause`. No cambiar `MIGRATION_FILES` ni `hookTimeout`.
- `apps/api/test/integration/e05-telemetria-geocercas.test.ts` — en `serves the snapshot first, emits an alert delta by seq and never slides the session`: sustituir `until`/`TextDecoder`/timers por el lector; comprobar snapshot primero, luego `waitForOrderedDelta` para `alert` con `expectedSeq = second.seq` y `data` de la alerta; limpiar conexión en `finally` y cerrar `streamApp` después; en revocación esperar snapshot, revocar sesión y esperar `event: session` con `reason: revoked`, cerrando cada conexión/app en `finally`. Mantener aserciones de sesión sin deslizar.
- `apps/api/test/sse-reader.test.ts` — nuevo unitario sin DB: chunk partido y ping, evento ausente, timeout con diagnóstico, delta fuera de orden (`id <= último`), cierre/cancelación idempotente en éxito y error.
- `apps/api/vitest.config.ts` — sin cambios: `hookTimeout: 30_000` y `fileParallelism: false` se conservan.
- `apps/api/src/telemetry/routes.ts` — solo lectura como contrato: `openStream` escribe `id: seq`, `event` y `data`; no se modifica.

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/test/support/sse.ts` — crear lector SSE determinista con parseo por frames, orden por `seq`, timeout diagnóstico y `close()` idempotente — elimina carreras de lecturas pendientes y ventanas de 4 s.
- [x] `apps/api/test/support/index.ts` — endurecer `prepareDatabase` con contexto de migración, verificación por fase y diagnóstico de esquema parcial sobre un solo cliente — mantiene el ciclo de 42 dentro de 30 s y explica fallos.
- [x] `apps/api/test/integration/e05-telemetria-geocercas.test.ts` — migrar la prueba SSE y la de revocación al lector, con limpieza garantizada en `finally` — prueba determinista sin cambiar el contrato observado.
- [x] `apps/api/test/sse-reader.test.ts` — cubrir happy path, ausencia/cierre, timeout, orden roto y limpieza — demuestra REQ-02 y REQ-03 sin PostgreSQL.
- [x] Verificación completa: `pnpm -r typecheck`, `pnpm build`, suites unitarias del monorepo y al menos dos corridas de API completa contra PostgreSQL 18 nuevo en 55432 con ciclo de 42 migraciones; retirar contenedor.

**Acceptance Criteria:**
- REQ-01: WHEN llega el delta `event: alert` tras el snapshot, la prueba shall esperarlo por eventos del stream con su `id` de `seq` sin sondeos ni carreras de lecturas.
- REQ-02: IF falta el evento o un delta rompe el orden por `seq`, THEN la prueba shall fallar mostrando los eventos/ids recibidos y el `seq` esperado.
- REQ-03: WHEN la prueba termina o falla, el stream shall cerrar reader, abortar la petición y liberar la app antes de continuar.
- REQ-04: WHEN el ciclo de 42 migraciones falla o deja esquema parcial, el hook shall fallar dentro de 30 s con archivo, fase y estado del esquema.
- REQ-05: WHEN se repite la suite completa de API contra PostgreSQL 18 nuevo, shall pasar sin flake SSE y sin cambios de contrato/producción.

## Implementation Notes

- `apps/api/test/support/sse.ts`: lector por frames con `id` numérico, orden estricto por `seq`, diagnóstico con eventos recibidos y último `data` recortado; `close()` aborta, cancela el reader y libera el lock; seteado en `finally` en E05.
- `apps/api/test/support/index.ts`: `prepareDatabase` usa un solo `PoolClient`, identifica archivo/versión/índice/fase en cada paso y valida tras cada bajada que no queden versiones ni tablas públicas, y tras cada subida las 42 versiones; el `catch` adjunta el estado parcial y conserva `cause`.
- No se tocaron endpoints SSE, orden de eventos, reglas/timeouts de producción, tablas ni migraciones.
- Revisión `bmad-review` posterior: al re-ejecutar E05 con el lector nuevo el flake sí se reprodujo una vez y quedó diagnosticado: `seedAlert` actualizaba `telemetry_stream_seq` y luego insertaba la alerta en dos autocommit separados; un poll entre ambos veía el contador nuevo, avanzaba el cursor al `seq` de la alerta y la omitía para siempre. `seedAlert` ahora confirma ambos cambios en la misma transacción, como hacen los escritores de producción; tras el arreglo E05 pasó 3/3 ejecuciones seguidas y la suite completa quedó verde. También se añadieron `migration-cycle.test.ts` (3 casos con doble de pool) y más casos negativos del lector; las issues de limpieza de objetos, diagnóstico parcial, lectura en vuelo y `session` se parchearon.
- Verificación local (America/Mexico_City): `pnpm -r typecheck` y `pnpm build` OK; `pnpm test` sin `TEST_DATABASE_URL` OK (`core 68`, `telemetry 205`, `analysis 59`, `fuel 18`, `api 313 unitarias/32 archivos omitidos`, `worker 122`, `web 376`, `mobile 67`); `sse-reader.test.ts` + `migration-cycle.test.ts` 13/13. API completa contra PostgreSQL 18 nuevo en 55432 (contenedor retirado al terminar): corridas 17:53–18:01 (60/60, 597/597), 18:02–18:10 (60/60, 597/597), 18:21–18:32 (60/60, 598/598), 18:32–18:42 (60/60, 598/598) y tras los parches de revisión 19:05–19:17 (61/61, 604/604). E05 aislado 34/34 tres veces seguidas 19:04–19:05 tras el arreglo de `seedAlert`.

## Plan Change Log

## Review Triage Log

- Revisión quick (2026-12-28): 3 hallazgos de diagnóstico, todos corregidos con parches pequeños.
  - `apps/api/test/support/index.ts` — el error de `DELETE`/`INSERT` de versión omitía archivo e índice — verdict: low, route: patch. Añadido archivo e índice `n/42` al mensaje.
  - `apps/api/test/support/sse.ts` — un rechazo de `reader.read()` no anexaba eventos recibidos — verdict: low, route: patch. Envuelto el rechazo con `stateSuffix(events)` y cubierto con unitario de stream interrumpido.
  - `apps/api/test/support/sse.ts` — orden roto/delta sin id no mostraba el `seq` esperado — verdict: low, route: patch. Añadido `se esperaba '…' con id …` al diagnóstico y a la aserción unitaria.
- Revisión `bmad-review` (lentes adversarial, edge-case-hunter, verification-gap; 2026-12-28): hallazgos reales corregidos.
  - `apps/api/test/integration/e05-telemetria-geocercas.test.ts` — `seedAlert` no era atómico y reproducía el flake real de la alerta (el poll avanzaba el cursor entre el `UPDATE` del contador y el `INSERT` de la alerta) — verdict: high, route: patch. Ambos pasos se confirman en una transacción.
  - `apps/api/test/support/sse.ts` — lectura en vuelo huérfana tras timeout, timeout por mensaje, buffer parcial y bytes mal etiquetados, falta de validación de `fromSeq`, `session` tratado como delta, duplicados legítimos de `loadDeltas` y timeout de cabeceras/señal externa en `openSseStream` — verdict: medium/low, route: patch. Reutiliza `pendingRead`, usa `SseTimeoutError`, añade buffer parcial/caracteres, tolera reemisión `id === lastSeq`, `AbortSignal.any` y guarda de cabeceras.
  - `apps/api/test/support/index.ts` — la inspección de fallo mezclaba dos consultas y el chequeo de limpieza solo miraba tablas — verdict: medium, route: patch. Inspecciones independientes, objetos públicos (tablas/vistas/secuencias/funciones/tipos sin miembros de extensión) y `release(error)`.
  - `apps/api/test/integration/e05-telemetria-geocercas.test.ts` — la revocación no verificaba que el servidor cerrara el stream — verdict: low, route: patch. Espera el fin del stream tras `session` con diagnóstico.
  - Huecos de verificación: añadidos `migration-cycle.test.ts` (fallo de migración, objeto residual, versión faltante) y casos nuevos del lector (id ausente, snapshot tardío, evento saltado, reemisión, `openSseStream` aborta al cerrar/fallar).
  - Se mantienen sin cambio producción, contrato SSE y `INV-15` (el stream autenticado ya se ejercita en las pruebas existentes); no se añadió `statement_timeout` para no introducir un timeout nuevo bajo carga.

## Design Notes

- El lector reutiliza la misma promesa `pendingRead` entre esperas: un timeout no deja una lectura huérfana que consuma el chunk siguiente si el llamador reintenta; el `finally` de E05 siempre cierra el stream.
- `waitForOrderedDelta` exige `id` numérico, no retrocede y tolera la reemisión del mismo `seq` documentada en `loadDeltas`; falla si ve el `expectedSeq` con otro tipo de evento, un `event` esperado con `id` distinto o un `session` antes del delta. El diagnóstico lista `evento#id` recibidos (con tope), el último `data` y el buffer parcial.
- El chequeo de esquema parcial tras cada down consulta `schema_migrations` y objetos públicos de `pg_class`/`pg_proc`/`pg_type` excluyendo miembros de extensión y `schema_migrations`; si una bajada deja objetos, el mensaje nombra fase y objetos restantes.
- `seedAlert` imita a los escritores de producción: contador y alerta se confirman juntos; separarlos hacía que el stream avanzara el cursor y omitiera la alerta.

## Verification

**Commands:**
- `pnpm -r typecheck` — expected: sin errores.
- `pnpm build` — expected: completo.
- `pnpm --filter @geokontrol/api test apps/api/test/sse-reader.test.ts` — expected: unitarios SSE en verde.
- `pnpm --filter @geokontrol/core test && pnpm --filter @geokontrol/telemetry test && pnpm --filter @geokontrol/analysis test && pnpm --filter @geokontrol/fuel test && pnpm --filter @geokontrol/worker test && pnpm --filter @geokontrol/web test && pnpm --filter @geokontrol/mobile test` — expected: suites unitarias en verde.
- `docker run -d --rm --name gktest-pg -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine` y dos o más corridas de `$env:TEST_DATABASE_URL='postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable'; pnpm --filter @geokontrol/api test` — expected: todas las pruebas de API en verde, ciclo de 42 migraciones dentro de 30 s; retirar el contenedor al terminar.
- Verificación de cierre 2026-12-28 19:23-19:43 (America/Mexico_City): typecheck/build OK; core 68/68, telemetry 205/205, analysis 59/59, fuel 18/18, worker 122/122, mobile 67/67, web 376/376; API sin PostgreSQL 320/320 unitarias; API completa 61/61 archivos y 604/604 pruebas con PostgreSQL 18 desechable NUEVO en 55432 y ciclo de 42 migraciones. Ticket cerrado en done.
