---
type: story
title: "Reiniciar los intentos al encolar por cambio de veredicto"
refined: true
hitl: false
risk: low
okrs: []
invariants: []
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md"
  - "infra/migrations/202612150005_fuel_reconciliation.sql"
  - "packages/fuel/src/reconciliation.ts"
  - "apps/api/test/integration/e04-fuel-reconcile.test.ts"
after: []
---

# Reiniciar los intentos al encolar por cambio de veredicto

## Description

El trigger `trip_verdicts_fuel_enqueue` coalesce una solicitud nueva pero conserva `attempts`, a diferencia del gancho de punto atrasado que lo reinicia. Un cambio de veredicto que llega durante una espera por fallo de OSRM hereda el conteo y puede saltar a la espera de 60 minutos.

## Requirements

- **REQ-01 — Señal nueva reinicia intentos:** `trip_verdicts_fuel_enqueue` shall dejar `attempts = 0`, `last_error = null` y `next_attempt_at = now()` al coalescer una señal nueva.
- **REQ-02 — Migración nueva reversible:** El cambio shall aplicar mediante una migración dbmate nueva y reversible posterior a `202612150005`, sin editarla.
- **REQ-03 — Coalescencia conservada:** Una única fila por tramo shall seguir actualizando motivo, instantes y error sin duplicar solicitudes.
- **REQ-04 — E05 intacto:** El trigger shall seguir siendo de solo encolado sin modificar filas ni reglas de `trip_verdicts`.
- **REQ-05 — Prueba de cola:** Una señal de veredicto tras un fallo con `attempts > 0` shall reiniciar la espera a 15 minutos.

## Invariants & Boundaries

- Binding invariants: `INV-15`, `AD-48` y `AD-50`.
- Must not change: la migración `202612150005_fuel_reconciliation.sql` ni las reglas de veredicto/ventana de E05.
- Must not change: la forma de la cola `fuel_segment_recalc_requests` ni los motivos válidos.
- Fuera de este ticket: el tope de reintentos/dead-letter y la invalidación de caché OSRM (ticket aparte).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-03, REQ-05 | Tramo con solicitud en espera por `ruteo_no_disponible` (`attempts = 2`); inserta/actualiza el veredicto de un viaje con pieza en ese tramo | Una sola fila en `fuel_segment_recalc_requests`, con `reason = 'veredicto'`, `attempts = 0`, `last_error = null` y `next_attempt_at` en el instante de la señal; el siguiente fallo reintenta a los 15 min | Integración (PostgreSQL) |
| REQ-02 | Migraciones arriba/abajo | La migración nueva aplica y revierte; la `005` permanece intacta | Suite de migraciones (`infra.test.ts` / integración) |
| REQ-04 | Trigger sobre `trip_verdicts` | No cambia ni borra la fila del veredicto; solo encola para tramos cerrados no congelados con pieza del viaje | Integración (PostgreSQL) |

Verify: una señal nueva de veredicto reinicia los intentos de la cola a cero mediante una migración nueva reversible, sin tocar E05 ni duplicar solicitudes.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md`, acción 6 (H-11)
- migration — `infra/migrations/202612150005_fuel_reconciliation.sql`
- tests — `apps/api/test/integration/e04-fuel-reconcile.test.ts`

## Notes

- No editar la migración aplicada `202612150005`; agregar una nueva con fecha posterior.
- Mantener el trigger de solo encolado; cualquier cambio de regla de veredicto está fuera de alcance.
- Decision: 2026-12-16 - cerrado en `done`. Verificación de esta corrida sobre `25ffae2` (11:05–11:11 locales): `pnpm -r typecheck` limpio (11:05:00–11:06:00) y suite completa de API 348/348 (25 archivos) contra PostgreSQL 18 desechable en el puerto 55432, incluida la prueba nueva de fallo OSRM con `attempts = 2` → cambio de veredicto → cola reiniciada y siguiente fallo a 15 minutos. La migración `202612160001_fuel_reconciliation_verdict_attempts.sql` es nueva y reversible, actualiza solo `trip_verdicts_fuel_enqueue`, no toca `202612150005` y quedó registrada en las listas de migraciones de prueba; revisión quick sin hallazgos y sin diferidos nuevos.
