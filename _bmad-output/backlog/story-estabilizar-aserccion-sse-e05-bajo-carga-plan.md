---
title: 'Estabilizar la aserción SSE de E05 bajo carga y la suite de integración'
type: bugfix
ticket: story-estabilizar-aserccion-sse-e05-bajo-carga
created: '2026-12-28'
status: built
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

- `apps/api/test/support/sse.ts` — nuevo lector SSE de pruebas: `SseEvent`, `SseConnection`, `createSseConnection(response, controller?)`, `openSseStream(url, init)`, `waitForOrderedDelta(...)`, `waitForSseEvent(...)`; parsea frames completos y comentarios `: ping`, valida `id` entero creciente, expone `events`, y `close()` cancela reader, aborta fetch y libera lock de forma idempotente. Timeout solo como guarda diagnóstica (20 s), nunca como sincronización primaria.
- `apps/api/test/support/index.ts` — `prepareDatabase`: usar un solo `PoolClient`, envolver cada down/up/delete/insert con fase, archivo, versión e índice `n/42`; comprobar tras cada down que `schema_migrations` esté vacía y no queden tablas públicas; tras cada up que estén las 42 versiones; en `catch` adjuntar estado parcial (`schema_migrations` y tablas) y conservar `cause`. No cambiar `MIGRATION_FILES` ni `hookTimeout`.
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
- Verificación local (America/Mexico_City): `pnpm -r typecheck` y `pnpm build` OK; `pnpm test` sin `TEST_DATABASE_URL` OK (`core 68`, `telemetry 205`, `analysis 59`, `fuel 18`, `api 313 unitarias/32 archivos omitidos`, `worker 122`, `web 376`, `mobile 67`); `sse-reader.test.ts` 7/7. API completa contra PostgreSQL 18 nuevo en 55432 (contenedor retirado al terminar): corridas 17:53–18:01 (60/60, 597/597), 18:02–18:10 (60/60, 597/597), y ya con el pulido de diagnósticos 18:21–18:32 (60/60, 598/598) y 18:32–18:42 (60/60, 598/598). No se reprodujo el flake original en estas corridas; el ciclo de 42 migraciones pasó dentro del `hookTimeout: 30_000` en todos los archivos de integración.

## Plan Change Log

## Review Triage Log

- Revisión quick (2026-12-28): 3 hallazgos de diagnóstico, todos corregidos con parches pequeños.
  - `apps/api/test/support/index.ts` — el error de `DELETE`/`INSERT` de versión omitía archivo e índice — verdict: low, route: patch. Añadido archivo e índice `n/42` al mensaje.
  - `apps/api/test/support/sse.ts` — un rechazo de `reader.read()` no anexaba eventos recibidos — verdict: low, route: patch. Envuelto el rechazo con `stateSuffix(events)` y cubierto con unitario de stream interrumpido.
  - `apps/api/test/support/sse.ts` — orden roto/delta sin id no mostraba el `seq` esperado — verdict: low, route: patch. Añadido `se esperaba '…' con id …` al diagnóstico y a la aserción unitaria.

## Design Notes

- El lector consume un solo `reader.read()` por espera: el temporizador solo rechaza si no llega ningún frame antes de la guarda; al expirar la prueba falla y el `finally` cancela el stream, así ningún chunk se pierde en una lectura huérfana.
- `waitForOrderedDelta` exige `id` numérico, estrictamente mayor que el último `seq` visto, y falla si ve el `expectedSeq` con otro tipo de evento o un `event` esperado con `id` distinto. El diagnóstico lista `evento#id` recibidos y el último `data` recortado.
- El chequeo de esquema parcial tras cada down consulta `schema_migrations` y `pg_tables` públicos (excluyendo `schema_migrations`); si una bajada deja objetos, el mensaje nombra las tablas restantes.

## Verification

**Commands:**
- `pnpm -r typecheck` — expected: sin errores.
- `pnpm build` — expected: completo.
- `pnpm --filter @geokontrol/api test apps/api/test/sse-reader.test.ts` — expected: unitarios SSE en verde.
- `pnpm --filter @geokontrol/core test && pnpm --filter @geokontrol/telemetry test && pnpm --filter @geokontrol/analysis test && pnpm --filter @geokontrol/fuel test && pnpm --filter @geokontrol/worker test && pnpm --filter @geokontrol/web test && pnpm --filter @geokontrol/mobile test` — expected: suites unitarias en verde.
- `docker run -d --rm --name gktest-pg -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine` y dos o más corridas de `$env:TEST_DATABASE_URL='postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable'; pnpm --filter @geokontrol/api test` — expected: todas las pruebas de API en verde, ciclo de 42 migraciones dentro de 30 s; retirar el contenedor al terminar.
