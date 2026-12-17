---
title: 'Versionar la caché de OSRM y limitar los reintentos de combustible'
type: feature
ticket: 'story-versionar-cache-osrm-y-limitar-reintentos-de-combustible'
created: '2026-12-16'
status: built
baseline_revision: '19513e84a8a0ec184bf711701363983ff10f0282'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - "_bmad-output/backlog/story-versionar-cache-osrm-y-limitar-reintentos-de-combustible.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml"
  - "docs/decisions/adr-cache-osrm-versionada-y-dead-letter-de-combustible.md"
  - "infra/migrations/202612150005_fuel_reconciliation.sql"
  - "infra/migrations/202612160001_fuel_reconciliation_verdict_attempts.sql"
  - "packages/fuel/src/distance.ts"
  - "apps/api/src/fuel/reconciliation-read.ts"
  - "apps/api/src/fuel/reconciliation-write.ts"
  - "apps/api/src/fuel/reconciliation-freeze.ts"
  - "apps/api/test/support/index.ts"
  - "apps/api/test/infra.test.ts"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06, REQ-07, REQ-08, REQ-09, REQ-10, INV-9, INV-11, AD-46, AD-48, AD-50, AD-57

**Problem:** `fuel_gap_estimates` se indexa solo por par de puntos y reutiliza distancias de cualquier extracto o perfil OSRM; `ruteo_no_disponible` reintenta sin tope, bloquea el congelamiento y agrega una versión de comparación en cada reintento idéntico.

**Approach:** Añadir `routing_version` a la clave de caché alimentada por `OSRM_ROUTING_VERSION` (default `v1`), leer/escribir solo la versión vigente sin borrar filas viejas ni tocar congelados; limitar `ruteo_no_disponible` a 4 fallos consecutivos con esperas 15/30/60 y dead-letter observable que no bloquea el congelamiento; no insertar comparación nueva en reintentos idénticos; migración dbmate nueva y reversible con deduplicación en `down`; señales nuevas limpian dead-letter y el trigger también.

## Boundaries & Constraints

**Always:** `INV-9` (incompleto marcado con `hueco_sin_estimar`/`ruteo_no_disponible`), `INV-11` (OSRM solo en `apps/api`), `AD-46`/`AD-48`/`AD-50` (sin rellenar con ruta planeada, veredicto intacto, cola en base), `AD-57` (versión en clave, dead-letter tras 4 fallos, congelamiento ignora dead-letter, runbook restringido a no congelados). La migración aplicada `202612150005` y `202612160001` no se editan.

**Never:** Cambiar DTOs públicos, errores públicos, contrato de cargas/tramos, `ReconcileFuelRequest`/`ReconcileFuelResponse`, costura interna, reglas de celdas/huecos de E05 ni ventana de reconciliación; reabrir tramos congelados; borrar filas de versiones viejas al cambiar de versión; invocar OSRM fuera de `apps/api`; crear columnas de empresa.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01, REQ-02, REQ-10 | VERSIÓN_CACHE | Hueco cacheado en `v1`; luego `OSRM_ROUTING_VERSION = v2` y recálculo | Ignora fila `v1` sin borrarla, consulta OSRM de nuevo y guarda bajo `v2`; tramo congelado no se recalcula | Sin error; filas viejas intactas |
| REQ-03, REQ-04, REQ-05, REQ-10 | DEAD_LETTER | OSRM falla 4 veces consecutivas | Esperas 15/30/60 en intentos 1..3; al 4.º `dead_lettered_at`, `terminal_reason='ruteo_no_disponible'`, `attempts=4`, log `fuel_reconcile_dead_letter`; deja de seleccionarse y no bloquea congelamiento; tramo conserva `hueco_sin_estimar` y `ruteo_no_disponible` | Sin error; respuesta conserva contadores |
| REQ-06, REQ-10 | COMPARACIÓN_IDÉNTICA | Reintento `ruteo_no_disponible` con misma comparación vigente; luego datos cambian | No inserta versión nueva si es idéntica; si cambia, agrega versión con `is_current` coherente | Sin error |
| REQ-07, REQ-08, REQ-09 | SEÑAL_MIGRACIÓN_TRIGGER | Señal nueva tras dead-letter antes de congelar; migración arriba/abajo con dos versiones; trigger de veredicto | Señal limpia dead-letter e intentos; congelado no se reabre; `up`/`down` aplican y `down` deduplica; trigger limpia dead-letter e intentos; DTOs intactos | Sin error |

</frozen-after-approval>

## Code Map

- `packages/core/src/fuel.ts` — constantes de contrato; agregar `FUEL_GAP_MAX_ATTEMPTS = 4`.
- `packages/fuel/src/reconciliation.ts` — `enqueueFuelRecalcForPoint` debe limpiar `dead_lettered_at`/`terminal_reason` y `attempts` al coalescer; agregar helpers puros `resolveFuelRoutingVersion` (default `v1`) y decisión de reintento/dead-letter para pruebas unitarias.
- `apps/api/src/config.ts`, `app.ts`, `server.ts`, `fuel/routes.ts`, `fuel/load-write.ts` — cargar/pasar `OSRM_ROUTING_VERSION` (default `v1`) hasta captura, corrección y costura interna; `.env.example` y `infra/docker-compose.yml` documentan la variable solo en `api`.
- `apps/api/src/fuel/reconciliation-read.ts` — `loadCachedGaps` filtra `routing_version = $1`; `readSegmentPieces` recibe versión.
- `apps/api/src/fuel/reconciliation-write.ts` — escribe caché con `routing_version` en columnas y `ON CONFLICT` versionado; en `routeUnavailable` incrementa `attempts`, programa 15/30/60 y al 4.º marca dead-letter y emite log estructurado tras commit; en reintento `routeUnavailable` omite insertar comparación si coincide con la vigente (comparación canónica de completitud, motivos, referencia, consumo y desviación).
- `apps/api/src/fuel/reconciliation-batch.ts` — excluye dead-letter de la selección por vencimiento y backfill; propaga versión y logger; cuentas sin cambios.
- `apps/api/src/fuel/reconciliation-freeze.ts` — solicitud pendiente solo con `dead_lettered_at IS NULL`, tanto en elegibilidad como en consulta de candidatos; dead-letter no bloquea.
- `infra/migrations/202612160002_fuel_reconciliation_cache_dead_letter.sql` — nueva y reversible: PK versionada de `fuel_gap_estimates`, columnas/CHECK dead-letter, índice parcial de pendientes, función del trigger limpiando dead-letter e intentos; `down` restaura función previa, índice, deduplica conservando `estimated_at` más reciente y restaura columnas/PK.
- `apps/api/test/support/index.ts`, `apps/api/test/infra.test.ts` — registrar `202612160002` en listas de migraciones y cubrir la migración reversible.
- `apps/api/test/integration/e04-fuel-reconcile.test.ts`, `packages/fuel/test/fuel.test.ts`, `apps/api/test/fuel-core.test.ts` — cubrir versión de caché, dead-letter/congelamiento/log, comparación idéntica vs cambiada, recuperación por señal/runbook y trigger.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/fuel.ts` y `packages/fuel/src/reconciliation.ts` — constante y helpers puros de versión/reintento, limpieza dead-letter en punto atrasado — REQ-01/03/07.
- [x] `infra/migrations/202612160002_fuel_reconciliation_cache_dead_letter.sql` — migración reversible con deduplicación en `down` y trigger actualizado — REQ-08/09.
- [x] `apps/api/src/config.ts`, `app.ts`, `server.ts`, `fuel/routes.ts`, `fuel/load-write.ts`, `reconciliation-read.ts`, `reconciliation-write.ts`, `reconciliation-batch.ts`, `reconciliation-freeze.ts` y compose/env — versión en lectura/escritura de caché, dead-letter/log, comparación idéntica y congelamiento — REQ-01..09.
- [x] `apps/api/test/support/index.ts`, `infra.test.ts`, `integration/e04-fuel-reconcile.test.ts`, `packages/fuel/test/fuel.test.ts`, `apps/api/test/fuel-core.test.ts` — actualizar listas y cubrir matriz — REQ-10.

**Acceptance Criteria:**
- REQ-01/REQ-02: WHEN se estima un hueco, la caché se lee/escribe con `routing_version` de `OSRM_ROUTING_VERSION` (default `v1`) y las filas de otras versiones se ignoran sin borrarse; un congelado no se recalcula.
- REQ-03/REQ-04/REQ-05: WHEN OSRM responde `ruteo_no_disponible` cuatro veces seguidas, las esperas son 15/30/60 y el cuarto fallo marca dead-letter, emite `fuel_reconcile_dead_letter`, deja de seleccionarse y no bloquea el congelamiento.
- REQ-06: IF el reintento `ruteo_no_disponible` produce la misma comparación vigente, THEN no se inserta versión nueva; si cambia, sí se inserta con `is_current` coherente.
- REQ-07/REQ-08/REQ-09: Una señal nueva o el trigger limpian dead-letter e intentos antes de congelar; un congelado no se reabre; la migración `up`/`down` aplica, deduplica y conserva DTOs públicos.

## Implementation Notes

- `OSRM_ROUTING_VERSION` (default `v1`) se resuelve en configuración/app y viaja por opciones internas hasta lectura/escritura de `fuel_gap_estimates`; la PK versionada, el filtro de lectura por `routing_version` y el `ON CONFLICT` versionado ignoran/conviven con filas viejas sin borrarlas ni tocar congelados.
- Migración `202612160002_fuel_reconciliation_cache_dead_letter.sql`: PK versionada, columnas/CHECK dead-letter, índice parcial de pendientes, trigger `trip_verdicts_fuel_enqueue` limpiando dead-letter e intentos; `down` tolera tablas ausentes, restaura la función previa, el índice de cola y deduplica conservando el `estimated_at` más reciente.
- `ruteo_no_disponible`: esperas 15/30/60 en intentos 1..3 y dead-letter al 4.º con `dead_lettered_at`, `terminal_reason='ruteo_no_disponible'`, `attempts=4` y log estructurado `fuel_reconcile_dead_letter` emitido tras el commit; la selección y el congelamiento ignoran solicitudes dead-letter (`dead_lettered_at IS NULL`).
- Reintento `routeUnavailable` con comparación canónica idéntica a la vigente no inserta versión nueva; si cambia (p. ej. referencia) inserta con `is_current` coherente. Señales nuevas (`carga`/`correccion` con pre-encolado, `punto_atrasado`, `veredicto` y trigger) limpian dead-letter e intentos; el tramo congelado no se reabre.
- Pruebas nuevas/actualizadas: integración de caché v1→v2 sin borrar v1 ni recalcular congelado, dead-letter/log/congelamiento, comparación idéntica vs cambiada, runbook sobre no congelado, migración up/down con deduplicación y trigger; unitarias de `@geokontrol/fuel` y config. Revisión quick sin hallazgos. Sin diferidos nuevos.
- Verificación inicial (2026-12-16, hora local): `@geokontrol/core` 24/24 (21:20:46); `@geokontrol/fuel` 18/18 (21:20:54); `pnpm -r typecheck` limpio (21:43:26–21:44:24); `pnpm build` completo (21:44:24–21:45:48); suites E04 50/50 en 5 archivos (21:29:31–21:31:14); suite completa de API 372/372 en 26 archivos (21:31:19–21:37:13) contra PostgreSQL 18 desechable `gktest-pg` en 55432, contenedor detenido al terminar.
- Parches de revisión `bmad-review` (2026-12-16): se eliminó el pre-encolado de captura/corrección y se propaga la señal (`signalReason`) hasta la escritura para limpiar dead-letter/reiniciar `attempts` sin dejar solicitudes colgadas; un reintento idéntico ya no reescribe piezas ni timestamps del tramo; un fallo de OSRM preserva una señal más nueva que llegó durante la lectura; `down` descarta filas dead-letter antes de quitar columnas y usa `to_regclass` sin esquema fijo; se añadieron runbook SQL `infra/scripts/requeue-fuel-dead-letter.sql`, orden seguro de despliegue (detener `api`/`worker` antes de migrar), instrucciones de `OSRM_ROUTING_VERSION` al reconstruir extracto, pin de versión en pruebas y copia neutral de UI; se cerraron huecos de prueba de app/rutas, quinta falla dead-letter, corrección que limpia dead-letter, migración con PK antigua/backfill/trigger y señal concurrente. No se reforzó el CHECK de `attempts = 4` en dead-letter porque el contrato solo exige coherencia `dead_lettered_at`/`terminal_reason`; sin diferidos nuevos.
- Verificación tras parches (2026-12-16, hora local): `pnpm -r typecheck` limpio; web `combustible-tramos.test.tsx` 13/13 (21:56:13); `pnpm build` completo (21:58:36–21:59:59); suites E04 53/53 en 5 archivos (22:00:04–22:01:47); suite completa de API 375/375 en 26 archivos (22:01:51–22:07:30) contra PostgreSQL 18 desechable `gktest-pg` en 55432, contenedor detenido al terminar.

## Plan Change Log

## Review Triage Log

- Ronda 1 (lente quick, 2026-12-16): sin hallazgos.
- Revisión `bmad-review` (lentes adversarial, edge-case-hunter y verification-gap, 2026-12-16) — hallazgos atendidos: despliegue/migración PK (deploy detiene escritores antes de migrar), versión al reconstruir extracto y runbook dead-letter versionado, pin de versión en pruebas y prueba de propagación app/rutas, reintento idéntico sin reescribir piezas/timestamps, señal nueva durante lectura preservada, down descarta dead-letter y usa `to_regclass` sin esquema fijo, copia neutral de UI, pruebas de corrección que limpia dead-letter, quinta falla y trigger restaurado en `down`. No adoptado: CHECK adicional `attempts = 4` en dead-letter (fuera del contrato normativo, que solo exige coherencia entre ambas columnas). Sin diferidos nuevos.

## Design Notes

- `OSRM_ROUTING_VERSION` se resuelve una vez al construir la app/API (`trim` no vacío, default `v1`) y viaja por opciones internas; la base sigue siendo dueña de la clave versionada y las filas viejas quedan auditables.
- El dead-letter se decide en la transacción corta de escritura y el log se emite solo después del commit; un reintento explícito sobre una fila ya dead-letter mantiene `attempts = 4` y no duplica el log. La identidad de comparación se evalúa solo cuando `routeUnavailable = true` en la escritura; un recálculo exitoso conserva el versionado actual.
- La recuperación por runbook usa el `UPDATE` documentado en `AD-57` restringido a `frozen_at IS NULL`; el trigger y los upserts de señales (`veredicto`, `punto_atrasado`, `carga`/`correccion`) limpian `dead_lettered_at`, `terminal_reason`, `attempts` y `last_error`.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: 6 proyectos limpios.
- `pnpm build` -- expected: build completo correcto.
- `pnpm --filter @geokontrol/fuel test` -- expected: suite `@geokontrol/fuel` verde.
- `pnpm --filter @geokontrol/api test -- --run test/integration/e04-combustible.test.ts test/integration/e04-fuel-reconcile.test.ts test/integration/e04-fuel-segments.test.ts test/integration/e04-fuel-overview.test.ts test/integration/e04-fuel-reference-overview.test.ts` con PostgreSQL desechable en `55432` y `TEST_DATABASE_URL` -- expected: suites E04 verdes.
- `TEST_DATABASE_URL=... pnpm --filter @geokontrol/api test` contra PostgreSQL desechable en `55432` -- expected: suite completa de API verde, reportando hora local y cualquier falla preexistente.
