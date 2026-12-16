---
type: story
title: "Agregar las pruebas faltantes de filtros y triggers de combustible"
refined: true
hitl: false
risk: low
okrs: []
invariants: []
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md"
  - "apps/api/test/integration/e04-combustible.test.ts"
  - "apps/api/test/integration/e04-fuel-segments.test.ts"
  - "apps/api/test/integration/e04-fuel-reconcile.test.ts"
  - "infra/migrations/202612150005_fuel_reconciliation.sql"
after: []
---

# Agregar las pruebas faltantes de filtros y triggers de combustible

## Description

La revisión de 4.1 y la retrospectiva de E04 dejaron pendientes pruebas de los filtros de los listados de cargas y tramos y de los triggers de encolado, cubriendo solo parte de su comportamiento. Esta historia agrega esa cobertura sin cambiar código de producción.

## Requirements

- **REQ-01 — Filtros de cargas:** Las pruebas de `GET /api/v1/fuel/loads` shall cubrir filtros combinados, zona local, límite, cursor válido/inválido y rango invertido.
- **REQ-02 — Filtros de tramos:** Las pruebas de `GET /api/v1/fuel/segments` shall cubrir filtros combinados, fechas locales, cursor y rango invertido.
- **REQ-03 — Trigger de veredicto:** Las pruebas de base shall verificar que `trip_verdicts_fuel_enqueue` encola solo cerrados no congelados con pieza y coalesce.
- **REQ-04 — Encolado por punto atrasado:** Las pruebas de `enqueueFuelRecalcForPoint` shall verificar cerrados no congelados afectados y excluir abiertos y congelados.
- **REQ-05 — Sin cambios de producción:** El cambio shall limitarse a pruebas y helpers de prueba sin modificar código de producción ni esquema.

## Invariants & Boundaries

- Binding invariants: `INV-15`, `AD-48`, `AD-50`.
- Must not change: comportamiento, contratos, migraciones o datos de producción.
- Must not change: la regla de veredicto y la ventana de reconciliación de E05.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02 | Listados con filtros combinados, cursor inválido y rango invertido | Cada caso devuelve lo esperado, rechaza lo inválido con `400 VALIDATION_ERROR` y no deja estado inconsistente | Integración (PostgreSQL) + Test API |
| REQ-03 | Inserción/actualización de veredicto en tramos abiertos, cerrados, congelados y sin pieza del viaje | Solo los cerrados no congelados con pieza reciben solicitud `veredicto`, una fila por tramo; la fila de veredicto queda intacta | Integración (PostgreSQL) |
| REQ-04 | Punto atrasado dentro y fuera del intervalo del tramo y del viaje; tramo abierto o congelado | Se encola solo el cerrado no congelado afectado, con `attempts = 0` y motivo `punto_atrasado`; abiertos y congelados no se encolan | Integración (PostgreSQL) |
| REQ-05 | Diff | Sin cambios fuera de pruebas y helpers | Revisión de diff |

Verify: los filtros de ambos listados y los dos caminos de encolado tienen pruebas de integración que fallarían si el comportamiento se rompiera, sin tocar código de producción.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md`, acción 11 (H-18, parte de pruebas)
- migration — `infra/migrations/202612150005_fuel_reconciliation.sql`
- tests — `apps/api/test/integration/e04-combustible.test.ts`, `e04-fuel-segments.test.ts`, `e04-fuel-reconcile.test.ts`

## Notes

- Solo pruebas; si una prueba descubre un defecto real, no arreglarlo aquí sin reportarlo: abrir el ticket correspondiente.
- Reutilizar el patrón de las suites E04 existentes con la base desechable.
- Decision: 2026-12-16 - cerrado en `done`. Verificación de esta corrida sobre `805f9a0` (14:06–14:12 locales): `pnpm -r typecheck` limpio (14:06:27–14:07:34) y suite completa de API 352/352 (25 archivos) contra PostgreSQL 18 desechable en el puerto 55432. Se revisó que el diff solo tocara pruebas de integración de E04 y el plan; se cubren filtros combinados, bordes de cursor, fechas/UUID inválidos y rango invertido en ambos listados, y el trigger `trip_verdicts_fuel_enqueue` más `enqueueFuelRecalcForPoint` con piezas de otros viajes, viajes activos/que cruzan apertura/futuros/ausentes y bordes exactos de intervalo; los 4 hallazgos quick quedaron reforzados en `805f9a0`, sin defectos de producción ni diferidos nuevos.
