---
type: story
title: "Versionar la caché de OSRM y limitar los reintentos de combustible"
refined: true
hitl: false
risk: medium
okrs: []
invariants: []
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md"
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
after: []
---

# Versionar la caché de OSRM y limitar los reintentos de combustible

## Description

Aplica AD-57: versiona `fuel_gap_estimates` por `OSRM_ROUTING_VERSION`, añade estado terminal dead-letter a los reintentos de `ruteo_no_disponible` y evita versiones idénticas de comparación, con una migración nueva y reversible.

## Requirements

- **REQ-01 — Versión de ruteo:** La caché `fuel_gap_estimates` shall incluir `routing_version` en su clave y leer `OSRM_ROUTING_VERSION` con default `v1`.
- **REQ-02 — No reutilizar caché vieja:** La estimación de huecos shall ignorar filas de otras versiones de ruteo sin borrarlas ni recalcular historia congelada.
- **REQ-03 — Reintentos con espera:** `ruteo_no_disponible` shall reintentar con esperas 15/30/60 min hasta `FUEL_GAP_MAX_ATTEMPTS = 4` fallos consecutivos.
- **REQ-04 — Estado terminal:** El cuarto fallo shall marcar `dead_lettered_at`, `terminal_reason = 'ruteo_no_disponible'` y `attempts = 4`, y emitir `fuel_reconcile_dead_letter`.
- **REQ-05 — Dead-letter fuera de la cola:** Las solicitudes dead-letter shall dejar de seleccionarse y quedar fuera del congelamiento como pendientes; el tramo conserva `hueco_sin_estimar` y `ruteo_no_disponible`.
- **REQ-06 — Sin tormenta de versiones:** IF la comparación recalculada es idéntica a la vigente, THEN no shall insertarse una nueva versión en `fuel_segment_comparisons`.
- **REQ-07 — Recuperación:** Una señal nueva antes de congelar shall limpiar `dead_lettered_at`/`terminal_reason` y reiniciar `attempts`; un tramo congelado no se reabre.
- **REQ-08 — Migración reversible:** El cambio shall aplicar con la migración dbmate nueva `202612160002_fuel_reconciliation_cache_dead_letter.sql`, reversible y con deduplicación en `down`.
- **REQ-09 — Trigger y contrato:** El trigger `trip_verdicts_fuel_enqueue` shall limpiar dead-letter y `attempts` al coalescer sin añadir campos a los DTOs públicos.
- **REQ-10 — Pruebas:** Las pruebas shall cubrir caché versionada, cuarto fallo terminal, congelamiento tras dead-letter y reintento idéntico sin nueva comparación.

## Invariants & Boundaries

- Binding invariants: `INV-9`, `INV-11`, `AD-46`, `AD-48`, `AD-50` y `AD-57`.
- Must not change: la regla de celdas/huecos de E05 ni el veredicto guardado; no se rellena un hueco con la ruta planeada; OSRM solo en `apps/api`.
- Must not change: la ventana de reconciliación heredada, el contrato público de tramos/cargas ni los DTOs; un tramo dead-letter sigue `incompleto` con `hueco_sin_estimar` y `ruteo_no_disponible`.
- Must not change: las migraciones aplicadas `202612150005` y `202612160001`; no se editan. La migración nueva debe registrar su versión en las listas de pruebas.
- Recuperación: por señal nueva antes de congelar o por runbook SQL documentado; un tramo congelado no se reabre.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02, REQ-10 | Hueco estimado con `routing_version = v1` y luego `OSRM_ROUTING_VERSION = v2` | El recálculo ignora la fila de `v1` sin borrarla, consulta OSRM de nuevo y guarda bajo `v2`; la historia congelada no se recalcula | Integración (PostgreSQL) con OSRM falso + test unitario `@geokontrol/fuel` |
| REQ-03, REQ-04, REQ-05, REQ-10 | OSRM devuelve `ruteo_no_disponible` cuatro veces consecutivas | Esperas 15/30/60; al cuarto fallo quedan `dead_lettered_at`, `terminal_reason` y `attempts = 4`, se emite `fuel_reconcile_dead_letter`, deja de seleccionarse y el tramo puede congelarse conservando `hueco_sin_estimar` y `ruteo_no_disponible` | Integración (PostgreSQL) con OSRM falso |
| REQ-06, REQ-10 | Reintento con la misma comparación vigente frente a un recálculo con datos cambiados | Si la comparación es idéntica no se inserta versión nueva; si cambia, se agrega la nueva versión con `is_current` coherente | Integración (PostgreSQL) |
| REQ-07, REQ-08, REQ-09 | Señal nueva tras dead-letter antes de congelar; migración arriba/abajo con filas de dos versiones; `trip_verdicts_fuel_enqueue` | La señal nueva limpia dead-letter e intentos; un congelado no se reabre; `up`/`down` aplican y el `down` deduplica la caché; el trigger limpia dead-letter e intentos; los DTOs y errores públicos no cambian | Integración (PostgreSQL) + suite de migraciones |

Verify: cambiar `OSRM_ROUTING_VERSION` deja de reutilizar la caché vieja sin borrarla, el cuarto fallo de OSRM termina en dead-letter sin bloquear congelamiento ni duplicar comparaciones y la migración es reversible.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md`, acción 8 (H-13)
- architecture — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md`, `AD-46`, `AD-48`, `AD-50`, `AD-57`
- contract — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml` v1.2.0, constantes `fuel_gap_max_attempts`, `OSRM_ROUTING_VERSION`, migración propuesta `202612160002_fuel_reconciliation_cache_dead_letter.sql`
- decision — `docs/decisions/adr-cache-osrm-versionada-y-dead-letter-de-combustible.md`
- migrations — `infra/migrations/202612150005_fuel_reconciliation.sql`, `202612160001_fuel_reconciliation_verdict_attempts.sql`

## Notes

- Decision: 2026-12-16 — AD-57 aprobada y documentada por arquitectura (Winston): `OSRM_ROUTING_VERSION` (default `v1`) en la clave de caché, tope de 4 fallos consecutivos con dead-letter y congelamiento que ignora solicitudes dead-letter; migración nueva reversible `202612160002_fuel_reconciliation_cache_dead_letter.sql` (no editar `005` ni `202612160001`); este ticket queda `refined: true`.
- Cualquier ajuste de contrato ya quedó reflejado en `arch-epic-combustible.md` y `contract.yaml` v1.2.0.
- Decision: 2026-12-16 - cerrado en `done`. Verificación de esta corrida sobre `ac67c00` (22:10–22:16 locales): `pnpm -r typecheck` limpio, `@geokontrol/core` 24/24, `@geokontrol/fuel` 18/18, prueba focalizada web de tramos 13/13 y suite completa de API 375/375 (26 archivos) contra PostgreSQL 18 desechable en el puerto 55432. Se revisaron la migración `202612160002` con PK versionada por `routing_version`, `dead_lettered_at`/`terminal_reason` y deduplicación en `down`; el dead-letter al 4.º fallo con log y congelamiento que ignora dead-letter; la ausencia de nueva versión de comparación en reintentos idénticos; la recuperación por señal nueva/runbook y los parches de concurrencia de señal; `deploy.sh` detiene api/worker antes de migrar y `requeue-fuel-dead-letter.sql` quedó versionado. Sin diferidos nuevos y la entrada de `deferred-work.md` de AD-57 quedó resuelta.
