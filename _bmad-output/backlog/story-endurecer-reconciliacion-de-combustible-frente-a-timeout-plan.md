---
title: 'Endurecer la reconciliación de combustible frente a timeout y solapamiento'
type: feature
ticket: 'story-endurecer-reconciliacion-de-combustible-frente-a-timeout'
created: '2026-12-16'
status: built
baseline_revision: '7c752086d08806af1aa2ebbe47720e706a62eb01'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml"
  - "docs/decisions/adr-reconciliacion-combustible-single-flight-y-presupuesto.md"
  - "apps/api/src/fuel/routes.ts"
  - "apps/api/src/fuel/reconciliation-batch.ts"
  - "apps/api/src/fuel/reconciliation-read.ts"
  - "apps/api/src/fuel/reconciliation-write.ts"
  - "apps/api/src/fuel/reconciliation-freeze.ts"
  - "apps/api/src/fuel/load-write.ts"
  - "apps/worker/src/fuel-reconcile-client.ts"
  - "apps/worker/src/jobs/fuel-reconcile.ts"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06, REQ-07, REQ-08, REQ-09, REQ-10, REQ-11, REQ-12, INV-9, INV-11, AD-49, AD-50, AD-56

**Problem:** El cliente del worker corta a los 10 s y libera su advisory lock local mientras la API puede seguir procesando hasta 50 tramos con OSRM y escribir; además la captura/corrección espera el recálculo síncrono con OSRM sin cota de servidor. Dos ciclos concurrentes pueden solaparse y una captura puede quedar colgada ante un OSRM lento.

**Approach:** Hacer del advisory lock de sesión de PostgreSQL (`20261220`, conexión dedicada de `apps/api`) la autoridad single-flight para el endpoint interno y el recálculo síncrono; acotar el lote interno a 6000 ms y el síncrono a 2000 ms comprobados antes de cada tramo y de cada hueco OSRM (`min(OSRM_TIMEOUT_MS, restante)`), abandonando el tramo en curso sin escribir piezas ni comparación, conservando la cola, encolando `segmentIds` explícitos restantes con `reintento_osrm`/`attempts = 0`, y ejecutando el congelamiento aunque se agote el presupuesto; el recálculo síncrono encola `carga`/`correccion` con `attempts = 0` si el lock está ocupado o vence el presupuesto, sin cambiar DTOs ni costura interna.

## Boundaries & Constraints

**Always:** INV-9 (métrica incompleta marcada), INV-11 (OSRM solo en `apps/api`), AD-49/AD-50 (lectura/OSRM sin locks abiertos, cola en base, sin estado en memoria), AD-56 (lock de sesión servidor, presupuestos 6000/2000 ms, congelamiento aunque se agote el presupuesto, contratos intactos). La autoridad es el lock de sesión del servidor; el lock local del worker sigue como atajo.

**Never:** Crear trabajo asíncrono, lease/heartbeat, migración o columnas nuevas; implementar AD-57 (caché versionada/dead-letter) ni AD-58 (overview/detalle consistente); cambiar `FuelLoadDetail`, el contrato de cargas/tramos, `ReconcileFuelRequest`/`ReconcileFuelResponse`, `X-Internal-Token`, `includeFreeze`, conteos o errores; tocar `start-by-unit` de E02, la ventana de reconciliación o las reglas de veredicto de E05; invocar OSRM fuera de `apps/api`.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01, REQ-02, REQ-12 | Lock ocupado | Dos ciclos concurrentes de `POST /api/v1/internal/fuel/reconcile` con OSRM lento | Solo el que obtiene el lock procesa; el segundo responde 200 con `{recalculated:0,retried:0,frozen:0,failed:0}` sin tocar cola ni congelar | Sin error; lock liberado en `finally` |
| REQ-03, REQ-04, REQ-05, REQ-06 | Presupuesto interno agotado | Lote lento que agota 6000 ms; `segmentIds` explícitos sin procesar | Tramo en curso abandonado sin piezas ni comparación; solicitudes existentes intactas; restantes explícitos en cola con `reason='reintento_osrm'`, `attempts=0`; congelamiento elegible corre igual | Sin error 500; respuesta 200 conservadora |
| REQ-07, REQ-08, REQ-09, REQ-10 | Captura/corrección con OSRM lento o lock ocupado | `POST`/`PATCH /api/v1/fuel/loads` | Respuesta `FuelLoadDetail` dentro de ~2000 ms; solicitud `carga`/`correccion` con `attempts=0`; sin comparación parcial; costura interna intacta | Mismos errores y contrato público |
| REQ-11, REQ-12 | Aislamiento y pruebas | Revisión de imports y suite worker + integración PostgreSQL con OSRM falso lento | OSRM solo en `apps/api`; worker solo HTTP con `X-Internal-Token`; pruebas demuestran single-flight, presupuestos y cola conservada | — |

</frozen-after-approval>

## Code Map

- `packages/core/src/fuel.ts` — constantes de reconciliación; agregar `FUEL_RECONCILE_RUN_BUDGET_MS = 6000`, `FUEL_SYNC_RECALC_BUDGET_MS = 2000`, `FUEL_RECONCILE_SERVER_LOCK_KEY = 20261220`. No tocar schemas/DTOs.
- `packages/fuel/src/distance.ts` — `computePieceDistance` captura errores de `route.route`; exportar `FuelRouteDeadlineError` (o marcar error de presupuesto) y relanzarlo en el `catch` para que un vencimiento aborte sin convertirse en `ruteo_no_disponible`.
- `apps/api/src/fuel/reconciliation-lock.ts` (nuevo) — helper `withTryServerLock(pool, run, onBusy)` con `pool.connect()`, `SELECT pg_try_advisory_lock($1) AS locked`, unlock en `finally` y `client.release(error)` si falla el unlock.
- `apps/api/src/fuel/reconciliation-budget.ts` (nuevo) — `FuelBudget` con deadline monótono (`performance.now()`), `remainingMs()` y `expired()`; errores/resultados de presupuesto.
- `apps/api/src/fuel/reconciliation-read.ts` — `FuelOsrmClient.route` acepta `{ timeoutMs }`; `createRouteAdapter` recibe budget y `osrmTimeoutMs`, comprueba presupuesto antes de cada hueco, usa `timeoutMs = min(osrmTimeoutMs, remainingMs())`, lanza deadline si venció antes/después o si el timeout reportado por OSRM fue acotado por el presupuesto; `readSegmentPieces` propaga.
- `apps/api/src/fuel/reconciliation-write.ts` — sin cambios de esquema; `writeSegmentReconciliation` recibe el budget y lanza `FuelRouteDeadlineError` para revertir la transacción si vence antes de escribir o de confirmar, sin escribir piezas/comparación.
- `apps/api/src/fuel/reconciliation-batch.ts` — `recalculateSegment` acepta budget/osrmTimeoutMs y devuelve `'abandoned'` cuando vence sin escribir; `recalculateSegments` para en seco, reporta no procesados y, con `failureReason`, encola `carga`/`correccion` `attempts=0`; `reconcileFuel` adquiere lock servidor en modo try, responde ceros si ocupado, corre lote con presupuesto 6000, encola `segmentIds` explícitos restantes con `reintento_osrm`/`attempts=0` (preservando solicitud existente del tramo abandonado), y llama `freezeEligibleSegments` aunque el presupuesto se agote.
- `apps/api/src/fuel/reconciliation-freeze.ts` — mantener congelamiento fuera del presupuesto; la consulta de pendientes conserva `NOT EXISTS` (sin columna dead-letter hasta AD-57, por lo que toda fila existente es no dead-letter).
- `apps/api/src/fuel/load-write.ts` — `createFuelLoad`/`updateFuelLoad` intentan recálculo síncrono con `withTryServerLock` y presupuesto 2000 ms; si lock ocupado o presupuesto agotado, encolan todos los tramos afectados con `carga`/`correccion`, `attempts=0`; no escriben comparación parcial; devuelven `FuelLoadDetail` intacto.
- `apps/api/src/fuel/routes.ts` y `apps/api/src/app.ts` — pasar `osrmTimeoutMs` efectivo de `buildApp` a `fuelRoutes` y a captura/corrección; endpoint interno sin cambios de firma/schema.
- `apps/api/src/routing/osrm-client.ts` — `route(params, options?: { timeoutMs?: number })` usa el timeout efectivo recibido sin cambiar `plan()` ni el contrato de E02.
- `apps/api/test/integration/e04-fuel-reconcile.test.ts` — pruebas de lock ocupado/solape, presupuesto interno 6000 ms (abandono sin piezas/comparación, cola conservada, `segmentIds` restantes `reintento_osrm`/attempts 0, lote sin `segmentIds` con solicitud intacta, congelamiento), presupuesto síncrono 2000 ms en captura y corrección, encolado `carga`/`correccion` y contrato intacto. Las pruebas de captura/corrección se concentraron aquí por compartir los helpers de telemetría/OSRM.
- `apps/worker/test/fuel-reconcile.test.ts` — prueba unitaria de worker (corte de cliente lento y siguiente ciclo sin solape con el lock local) y verificación de que solo llama la costura HTTP con token; sin lógica nueva de OSRM ni estado en memoria.
- `apps/api/test/osrm-client.test.ts` — cubre que el timeout efectivo recibido por opción se respeta.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/fuel.ts` — añadir constantes AD-56 — contrato v1.2.0.
- [x] `packages/fuel/src/distance.ts` — propagar error de presupuesto sin degradarlo a ruteo no disponible — REQ-04.
- [x] `apps/api/src/fuel/reconciliation-lock.ts` y `reconciliation-budget.ts` — lock de sesión dedicado y presupuesto reutilizable — REQ-01/03/07.
- [x] `apps/api/src/fuel/reconciliation-read.ts`, `reconciliation-batch.ts`, `reconciliation-freeze.ts` — presupuesto en tramos/huecos, abandono sin escritura, cola conservada/explícitos, congelamiento final — REQ-02..06.
- [x] `apps/api/src/fuel/load-write.ts`, `routes.ts`, `app.ts`, `routing/osrm-client.ts` — recálculo síncrono con lock try y presupuesto 2000 ms, timeout efectivo OSRM — REQ-07..10.
- [x] `apps/api/test/integration/e04-fuel-reconcile.test.ts`, `apps/worker/test/fuel-reconcile.test.ts`, `apps/api/test/osrm-client.test.ts` — pruebas de single-flight, presupuestos, cola y contratos — REQ-12.

**Acceptance Criteria:**
- REQ-01: WHEN el endpoint interno o el recálculo síncrono inicia, el sistema shall tomar `pg_try_advisory_lock(20261220)` en una conexión dedicada de `apps/api` y liberarlo en `finally`.
- REQ-02: IF el lock del servidor está ocupado, THEN `POST /api/v1/internal/fuel/reconcile` shall responder `200` con los cuatro contadores en cero sin seleccionar/tocar cola ni congelar.
- REQ-03: WHEN corre el lote interno, el sistema shall comprobar el presupuesto de 6000 ms antes de cada tramo y de cada hueco OSRM, usando `min(OSRM_TIMEOUT_MS, restante)`.
- REQ-04: IF vence el presupuesto durante un tramo, THEN la API shall abandonarlo sin escribir piezas ni comparación y conservar sus solicitudes en cola.
- REQ-05: WHEN termina el intento de recálculo interno, el sistema shall ejecutar el congelamiento elegible aunque el presupuesto se haya agotado.
- REQ-06: WHEN quedan `segmentIds` explícitos sin procesar por presupuesto, el sistema shall encolarlos con `reason='reintento_osrm'` y `attempts=0`.
- REQ-07: WHEN llega una captura o corrección, el sistema shall intentar el recálculo síncrono con el lock del servidor en modo try y presupuesto de 2000 ms.
- REQ-08: IF el lock está ocupado o vence el presupuesto síncrono, THEN la solicitud shall quedar en cola como `carga` o `correccion` con `attempts=0` sin comparación parcial.
- REQ-09/REQ-10: La respuesta `FuelLoadDetail` y la costura interna shall conservarse sin cambios de campos, token, conteos o errores.
- REQ-11/REQ-12: OSRM shall seguir solo en `apps/api` y las pruebas con OSRM lento y ciclos concurrentes shall demostrar single-flight, presupuestos y cola conservada.

## Implementation Notes

- Constantes AD-56 añadidas en `@geokontrol/core`; el recálculo síncrono y el endpoint interno comparten `withFuelReconcileServerLock` (conexión dedicada, `pg_try_advisory_lock`, release con `Error` si falla el unlock para que el pool descarte la sesión).
- El presupuesto interno cuenta desde la obtención del lock; el síncrono desde el intento de captura/corrección para incluir la espera de la conexión/lock. `createRouteAdapter` aplica el deadline antes de cada hueco OSRM, pasa `min(OSRM_TIMEOUT_MS, restante)` al cliente y convierte el timeout acotado por presupuesto en `FuelRouteDeadlineError`; `writeSegmentReconciliation` revierte por la misma señal si el presupuesto vence antes de confirmar la escritura.
- `recalculateSegments` reporta `unprocessed`/`abandonedSegmentId`; con `failureReason` (síncrono) encola todos los no procesados como `carga`/`correccion` con `attempts=0`; el modo interno sin `segmentIds` no toca solicitudes vencidas y con `segmentIds` explícitos conserva la fila del tramo abandonado (o inserta `reintento_osrm`/`attempts=0` si no existía) y encola los restantes como `reintento_osrm`/`attempts=0`.
- El congelamiento se ejecuta bajo el mismo lock aunque el presupuesto se agote. Sin migración ni columna dead-letter (AD-57 queda fuera), toda fila de `fuel_segment_recalc_requests` se considera pendiente no dead-letter.
- Pruebas nuevas en `e04-fuel-reconcile.test.ts`: single-flight con dos ciclos concurrentes y OSRM bloqueado, agotamiento de 6000 ms con explícitos y sin `segmentIds` (OSRM colgado en el hueco que agota el presupuesto), congelamiento con presupuesto agotado, captura/corrección lentas (2000 ms), corrección con lock ocupado, rollback de escritura con presupuesto vencido y explícito abandonado sin fila previa; worker cubre corte de cliente lento, reintento siguiente y concurrencia real con lock local; `osrm-client` cubre timeout efectivo acotado por opción y por configuración; `fuel-reconciliation-lock.test.ts` cubre `onBusy`, error en `run`, fallo del lock y fallo/no confirmación de unlock.
- Parches de la revisión `bmad-review` (2026-12-16): `withFuelReconcileServerLock` descarta la conexión con el error si falla la consulta del lock o el unlock; `attemptSyncRecalculation` nunca rechaza después del commit (el fallback de encolado se protege); el presupuesto usa `performance.now()`; se eliminó la heurística de tiempo transcurrido y se usa `incidentDetail.reason === 'timeout'` para distinguir el timeout acotado por presupuesto de una falla real de OSRM; pruebas reforzadas con llamadas OSRM colgadas y concurrencia real del worker.

## Plan Change Log

## Review Triage Log

- Quick review (2026-12-16) — findings: 6. Verdicts: high 0, medium 4, low 1, false 1, maybe-false 0.
- F1 `reconciliation-batch.ts` capturaba errores al encolar con `.catch(() => undefined)` — verdict: medium — route: patch — evidence: una falla de inserción podía devolver 200/201 con `failed: 0` sin fila de cola; se eliminó el silenciamiento en `upsertRecalcRequest`/`insertRecalcRequestIfAbsent`.
- F2 `load-write.ts` podía devolver 500 después de confirmar la carga si fallaba la adquisición del lock — verdict: medium — route: patch — evidence: la transacción ya estaba confirmada y el contrato público de captura/corrección exige `FuelLoadDetail`; `attemptSyncRecalculation` ahora captura el fallo y deja la solicitud en cola con `carga`/`correccion`.
- F3 presupuesto síncrono creado después de esperar conexión/lock — verdict: medium — route: patch — evidence: la espera de `pool.connect` y del lock quedaba fuera de los 2000 ms; ahora el presupuesto se crea antes del intento y la espera/lock lo consumen (el bloqueo por agotamiento extremo del pool es comportamiento general del pool ajeno a AD-56).
- F4 sin comprobación de presupuesto entre viajes de lectura sin OSRM — verdict: false — evidence: REQ-03 fija comprobaciones antes de cada tramo y de cada hueco OSRM, ambas implementadas; si el presupuesto vence durante lecturas sin huecos, el tramo se abandona antes de escribir y `writeSegmentReconciliation` verifica de nuevo antes de mutar/confirmar.
- F5 sin comprobación dentro de la transacción de escritura — verdict: medium — route: patch — evidence: si el presupuesto vencía tras el check previo durante la escritura, podía confirmar piezas/comparación; `writeSegmentReconciliation` recibe el presupuesto y lanza `FuelRouteDeadlineError` para revertir la transacción si vence antes de escribir o antes de devolver.
- F6 cobertura faltante del lote sin `segmentIds` y de corrección con presupuesto agotado — verdict: medium — route: patch — evidence: se agregaron pruebas de lote vencido sin `segmentIds` con solicitud intacta y de corrección con OSRM lento (caché invalidada) sin comparación parcial; además se ajustó el Code Map para reflejar dónde quedaron las pruebas.

## Design Notes

- El lock se toma en una conexión dedicada (`pool.connect()`), no en la transacción de escritura; el recálculo lee/escribe en transacciones cortas como hoy (`AD-50`). Si el proceso muere, PostgreSQL libera el lock de sesión.
- El presupuesto es un deadline monótono (`performance.now()`): en el endpoint interno cuenta desde que se obtiene el lock y en captura/corrección desde el intento (incluye espera de conexión/lock). El timeout efectivo de OSRM se pasa por opción al cliente (`min(OSRM_TIMEOUT_MS, remaining)`), y un timeout causado por el deadline (reportado por `incidentDetail.reason === 'timeout'` o por el timer del adaptador) se trata como abandono, no como `ruteo_no_disponible`, para no escribir una comparación parcial.
- En modo interno sin `segmentIds`, las solicitudes vencidas no procesadas quedan intactas y los backfill sin fila se reevalúan por `calculated_at IS NULL`; con `segmentIds` explícitos, los restantes se encolan `reintento_osrm`/`attempts=0`, preservando la fila previa del tramo en curso abandonado si existía.
- El congelamiento corre fuera del presupuesto de recálculo y bajo el mismo lock; dead-letter queda para AD-57 (sin migración aquí), así que hoy toda fila en `fuel_segment_recalc_requests` es pendiente no dead-letter.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: 6 proyectos limpios.
- `pnpm build` -- expected: build completo correcto.
- `pnpm --filter @geokontrol/api test -- --run test/integration/e04-combustible.test.ts test/integration/e04-fuel-reconcile.test.ts test/integration/e04-fuel-segments.test.ts test/integration/e04-fuel-overview.test.ts test/integration/e04-fuel-reference-overview.test.ts` con `TEST_DATABASE_URL` al PostgreSQL desechable en 55432 -- expected: suites E04 verdes.
- `pnpm --filter @geokontrol/worker test` -- expected: suite worker verde.
- `pnpm --filter @geokontrol/api test` con `TEST_DATABASE_URL` en 55432 -- expected: suite completa de API verde (o solo fallas preexistentes ajenas documentadas).
