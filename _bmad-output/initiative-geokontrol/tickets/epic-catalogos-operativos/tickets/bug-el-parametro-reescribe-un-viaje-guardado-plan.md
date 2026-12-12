---
title: 'El parámetro del despacho reescribe un viaje ya guardado (9.4)'
type: bugfix
ticket: '4'
created: '2026-12-11'
status: draft
baseline_revision: ''
route: oneshot
route_source: auto
risk: high
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml
  - docs/decisions/adr-congelar-pin-y-minutos-de-paradas-especiales.md
  - _bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/epic-catalogos-operativos-retrospective.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** BUG-01, BUG-02, BUG-03, BUG-04, BUG-05, BUG-06 (ticket); `E09-REQ-22` (referencia del padre)

**Problem:** Al concluir una cancelación, el recálculo de un viaje `asignado` congela el pin y los minutos de gasolineras y almacenes, pero las paradas de entrega vuelven a leer `company_settings.stop_service_minutes`. Si el administrador cambió ese parámetro después de guardar el viaje, la entrega restante cambia de minutos y su tiempo estimado se mueve sin que nadie edite el viaje.

**Approach:** Congelar también los `service_minutes` guardados de cada parada de entrega en el recálculo automático de `concludeCancellation`, sin tocar el replan explícito del supervisor ni el guardado de un viaje nuevo, que siguen leyendo el parámetro vigente.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| BUG-01 | DELIVERY_MINUTES_FROZEN | Viaje asignado con dos entregas guardadas a 20 min; el parámetro sube a 45; se concluye la cancelación de una entrega | La parada restante conserva 20 minutos en `trip_stops` y en el detalle | — |
| BUG-02 | ROUTE_COMPOSITION | Misma secuencia que BUG-01 | La ruta que escriba la conclusión compone sus minutos con 20, no con 45 | — |
| BUG-03 | ETA_FROM_STORED_MINUTES | Misma secuencia que BUG-01 | Las horas y la duración se derivan de 20; el parámetro no mueve el plan | — |
| BUG-04 | NEW_TRIP_USES_CURRENT | Parámetro en 45 y se guarda un viaje nuevo | La entrega suma 45 (el congelado no alcanza al alta) | — |
| BUG-05 | REGRESSION_SEAM | La suite corre la conclusión después de cambiar el parámetro | Falla sin el arreglo y pasa con él | — |

</frozen-after-approval>

## Implementation Notes

Ruta `oneshot`: el cambio de producción son unas quince líneas en `trips.ts` más una prueba de integración; no toca más de dos archivos ni añade superficie pública. Riesgo `high` heredado del ticket: sin el arreglo se corrompe en silencio el registro auditable de un viaje guardado.

## Open Questions

1. **BUG-02 dice «shall no crear una versión nueva de la ruta planeada», pero el contrato de E02 dice lo contrario.** Al retirar la parada del pedido cancelado la ruta cambia de forma, y el contrato de `POST /trips/:id/conclude-cancellation` ordena «recalcula e inserta una versión nueva de `trip_planned_routes`» con `status=asignado` (y la prueba de 9.2 ya lo afirma). ¿Qué hago?
   - **A (recomendado):** congelo los minutos de entrega y dejo que la conclusión versione la ruta como hoy; BUG-02 se lee como «la versión nueva no absorbe el parámetro» y Sofía corrige la redacción.
   - **B:** implemento BUG-02 literal (no crear versión), lo que deja la ruta vigente apuntando a la parada cancelada y rompe el contrato y la prueba de 9.2.

## Verification

**Commands:**
- `pnpm --filter @geokontrol/api test` — esperado: verde; los 15 casos de integración se omiten sin base.
- `$env:TEST_DATABASE_URL='postgres://…'; pnpm --filter @geokontrol/api exec vitest run test/api.integration.test.ts` — esperado: 15/15 contra PostgreSQL 18, incluido el caso nuevo de la costura.
- `pnpm typecheck` — esperado: sin errores.

**Ambiente:** PostgreSQL 18 desechable en `localhost:55432` y el doble HTTP de OSRM dentro de la suite; sin `TEST_DATABASE_URL` el caso se omite.
