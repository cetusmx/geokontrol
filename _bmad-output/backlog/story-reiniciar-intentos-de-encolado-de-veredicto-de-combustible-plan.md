---
title: 'Reiniciar los intentos al encolar por cambio de veredicto'
type: bugfix
ticket: story-reiniciar-intentos-de-encolado-de-veredicto-de-combustible
created: '2026-12-16'
status: built
baseline_revision: '2f7f7893da9eaec1aae6231caff7a132281f510a'
route: oneshot
route_source: auto
risk: low
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - '_bmad-output/backlog/story-reiniciar-intentos-de-encolado-de-veredicto-de-combustible.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md'
  - 'infra/migrations/202612150005_fuel_reconciliation.sql'
  - 'packages/fuel/src/reconciliation.ts'
  - 'apps/api/test/integration/e04-fuel-reconcile.test.ts'
  - 'apps/api/test/support/index.ts'
  - 'apps/api/test/infra.test.ts'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, INV-15, AD-48, AD-50

**Problem:** El trigger `trip_verdicts_fuel_enqueue` coalesce una solicitud nueva sin reiniciar `attempts`; un cambio de veredicto durante una espera por fallo de OSRM hereda el conteo y puede saltar a la espera de 60 minutos en lugar de 15.

**Approach:** Reemplazar la función del trigger mediante una migración dbmate nueva y reversible posterior a `202612150005` para que el `ON CONFLICT` deje `attempts = 0`, `last_error = null` y `next_attempt_at = now()`, conservando una sola fila por tramo y el trigger de solo encolado; añadir la prueba de integración de un cambio de veredicto tras un fallo con `attempts > 0` y actualizar las listas de migraciones del soporte de pruebas.

</frozen-after-approval>

## Implementation Notes

- Nueva migración `infra/migrations/202612160001_fuel_reconciliation_verdict_attempts.sql`: `CREATE OR REPLACE FUNCTION trip_verdicts_fuel_enqueue()` agrega `attempts = 0` al `ON CONFLICT (segment_id) DO UPDATE SET`; `migrate:down` restaura la definición previa sin `attempts`. No se editó `202612150005` y el trigger sigue siendo `AFTER INSERT OR UPDATE OF verdict` de solo encolado.
- Listas de migraciones actualizadas en `apps/api/test/support/index.ts` (`MIGRATION_FILES`) y `apps/api/test/infra.test.ts` (caso de `verifyMigrationsApplied`), de modo que el ciclo abajo/arriba de la suite ejercita la migración nueva.
- Prueba nueva en `apps/api/test/integration/e04-fuel-reconcile.test.ts`: tramo con fallo de OSRM en espera (`attempts = 2`, `last_error = 'ruteo_no_disponible'`); al cambiar el veredicto de `excluido` a `incompleto`, queda una sola solicitud con `reason = 'veredicto'`, `attempts = 0`, `last_error = null` y `next_attempt_at` igual a `requested_at` en el instante de la señal; el veredicto no se modifica por el trigger y el siguiente fallo de OSRM reintenta con espera de 15 minutos y `attempts = 1`.
- Verificación (2026-12-16, 10:52–10:58 hora local): `pnpm -r typecheck` limpio; `pnpm build` completo; `pnpm --filter @geokontrol/api test` con PostgreSQL 18 desechable en `55432` (`gktest-pg`): 25 archivos, 348/348 pruebas en verde. Contenedor detenido al terminar. Sin diferidos nuevos.

## Plan Change Log

## Review Triage Log

- Ronda 1 (lente quick, 2026-12-16): sin hallazgos.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: sin errores.
- `pnpm build` -- expected: completo.
- PostgreSQL desechable en `55432` (`docker run -d --rm --name gktest-pg -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine`) y `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` -- expected: verde salvo los dos fallos preexistentes sensibles al reloj local E02-S5 y E05 medianoche si ocurren; reportar hora local.
