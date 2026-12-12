---
title: 'El parámetro del despacho reescribe un viaje ya guardado (9.4)'
type: bugfix
ticket: '4'
created: '2026-12-11'
status: built
baseline_revision: 'f7133751b52a0d2c2ed181d88b389c0c52c8b530'
route: oneshot
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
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

**Problem:** Al concluir una cancelación, el recálculo de un viaje `asignado` congela el pin y los minutos de gasolineras y almacenes, pero las paradas de entrega vuelven a leer `company_settings.stop_service_minutes`. Si el administrador cambió ese parámetro después de guardar el viaje, la entrega restante cambia de minutos y la versión nueva de la ruta los guarda, así que el plan y su tiempo estimado se mueven por el parámetro y no por la parada que se canceló.

**Approach:** Reutilizar en el recálculo automático de `concludeCancellation` los `service_minutes` guardados de cada parada de entrega, por la misma vía congelada que ya usan gasolineras y almacenes. El alta de un viaje y el replan explícito del supervisor siguen leyendo el parámetro vigente.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| BUG-01 | DELIVERY_MINUTES_FROZEN | Viaje asignado con dos entregas guardadas a 20 min; el parámetro sube a 45; se concluye la cancelación de una entrega | La parada restante conserva 20 minutos en `trip_stops` y en el detalle | — |
| BUG-02 | ROUTE_COMPOSITION | Misma secuencia que BUG-01 | La versión nueva registra 1200 s de servicio por la parada que permanece, no 2700 | — |
| BUG-03 | PARAMETER_ONLY | Solo cambia el tiempo de servicio, sin concluir nada | Ningún viaje guardado cambia sus paradas, sus horas ni su ruta vigente; lo cubren las aserciones de `api.integration.test.ts:4893-4917`, que se conservan antes de concluir | — |
| BUG-04 | NEW_TRIP_USES_CURRENT | Un viaje se guarda por primera vez | La entrega suma el valor vigente en ese momento; el congelado no alcanza al alta ni al replan explícito | — |
| BUG-05 | REGRESSION_SEAM | La suite corre la conclusión después de cambiar el parámetro | Falla sin el arreglo y pasa con él, en la suite por defecto y contra PostgreSQL | — |
| BUG-06 | NO_FIX_NEEDED | La reproducción se corre antes de editar | Si ya pasa, se registra en `Notes` y el bug se cierra sin cambio | — |

## Decisions

- **La versión nueva se crea (AD-23).** El recálculo de una cancelación concluida sigue insertando una versión de `trip_planned_routes`; el defecto es que esa versión releía los minutos del parámetro, no que exista (dueño, 2026-12-11).
- **El congelado solo aplica al recálculo automático.** El alta de un viaje y el replan explícito del supervisor siguen leyendo el parámetro y el catálogo vigentes (dueño, 2026-12-11).

</frozen-after-approval>

## Implementation Notes

Ruta `oneshot`: el cambio de producción son unas diez líneas efectivas en `trips.ts`; con pruebas, ADR y bitácoras el commit toca seis archivos, tres de ellos de documentación. No añade superficie pública. Riesgo `high` heredado del ticket: sin el arreglo se corrompe en silencio el registro auditable de un viaje guardado.

**Implementación (2026-12-11).**
- `apps/api/src/dispatch/trips.ts`: `concludeCancellation` arma `frozenStops` con **todas** las paradas que permanecen (se quitó el filtro de tipo) y la rama `entrega` de `resolvePlanStops` usa `frozen?.serviceMinutes ?? serviceMinutesForStop(...)`. Los envíos, el pin, `deliveryPointId` y `customerCount` siguen saliendo de `dispatch_shipments`; no hubo cambio de firmas.
- `docs/decisions/adr-congelar-pin-y-minutos-de-paradas-especiales.md`: la decisión se amplió a los minutos de las entregas en el recálculo automático y ahora gobierna el criterio de viaje guardado que la historia refina bajo `E09-REQ-22`.
- Pruebas: unitaria en `dispatch-trips.test.ts:3668` (guarda a 15, cambia el parámetro a 45, concluye y exige 15) e integración en `E09-S3` (cancela `CATP-1`, exige 20 min, ruta v2 con 1200 s de servicio y 2400 s de total, `trip_planned_routes` v1 2400 / v2 1200).
- Sorpresa: el doble de `Pool` expone `setCompany` en `ctx.pool`, no en el contexto de la prueba; la primera corrida falló por eso y no por el arreglo.
- Verificación: `dispatch-trips.test.ts` 49/49; `pnpm --filter @geokontrol/api test` 102 verdes con 15 omitidas; integración 15/15 contra `postgres:18-alpine`; `pnpm typecheck` sin errores. Con el código previo al arreglo, la unitaria falla con `expected 45 to be 15` (BUG-05).

**Revisión `quick` (2026-12-11).** Se aplicaron cuatro correcciones: la comida también honra el minuto congelado si alguna vez difiere (`trips.ts:489-493`), la unitaria afirma `service_seconds` de la versión nueva (900, no 2700), una prueba nueva cubre el replan explícito leyendo el parámetro vigente (45) y el ADR precisa qué criterio de `E09-REQ-22` gobierna.

**Revisión `bmad-review` (2026-12-11, tres lentes).** Se aplicaron: `service_minutes` entra en la huella de concurrencia; los comentarios de `FrozenPlanStop`, del recálculo y de `updateTripStops` dicen qué se congela y qué se recompone; el ADR acota «parámetros del despacho» y nombra el commit de la extensión; una prueba heterogénea (`[entrega, entrega, almacén]`, cancela la primera) fija el emparejamiento por `clientId` —falla con `[15, 15]` si el mapa se arma por índice—; y otra prueba cubre el alta con el parámetro ya en 45. El resto de los hallazgos quedó diferido en `deferred-work.md`.

**Costuras del arreglo (estado previo al cambio, 2026-12-11):**
- `apps/api/src/dispatch/trips.ts` armaba `frozenStops` saltando toda parada que no fuera `gasolinera` o `almacen`. El arreglo quitó ese filtro: cada parada que permanece entra al mapa con `remainingInputs[index]!.clientId` (que `planInputFromStop` deriva como `stop-<sequence>`), su `Number(stop.service_minutes)` y su pin y rótulo guardados.
- La rama `entrega` de `resolvePlanStops` llamaba `serviceMinutesForStop` sin mirar `frozen`; ahora usa `frozen?.serviceMinutes ?? serviceMinutesForStop(...)`. **No** devuelve temprano: `shipmentIds`, `deliveryPointId`, `customerCount` y el `404` de envío inexistente siguen saliendo de `dispatch_shipments`.
- Se actualizaron los comentarios que decían «sólo para paradas especiales».
- No se tocaron `saveTrip`, `updateTripStops` ni el armado de borrador. La comida conserva su constante de 60 salvo que llegue un valor congelado; `en_curso` y `willCancelTrip` no recalculan.
- `docs/decisions/adr-congelar-pin-y-minutos-de-paradas-especiales.md`: la decisión cubre los minutos de las entregas en el recálculo automático.

**Pruebas:**
- Unitaria, `apps/api/test/dispatch-trips.test.ts:3668` (conclusión de una cancelación con el viaje asignado): tras guardar el viaje con los 15 min por defecto del doble, `ctx.pool.setCompany({ stop_service_minutes: 45 })` antes de concluir y afirmar que la parada restante conserva 15. Falla sin el arreglo en la suite por defecto (BUG-05).
- Integración, extender el caso `E09-S3` (`apps/api/test/api.integration.test.ts:4499`, la suite sigue en 15 casos): después de las aserciones de no cambio (`:4893-4917`), solicitar la cancelación de `CATP-1` con `vendorAuth` y concluir con `supervisorAuth` (el pedido de la primera parada, para que la sobreviviente conserve `sequence` 2 y delate una clave por índice). Afirmar: una sola parada `entrega` con `serviceMinutes` 20 en detalle y en `trip_stops`; `plannedRoute.serviceSeconds` 1200; `totalDurationSeconds` 2400 (2 tramos × 600 + 1200); `trip_planned_routes` `[v1 2400 s, v2 1200 s]` con v2 vigente.

## Review Triage Log

| Finding | Verdict | Route | Evidence and action |
|---|---|---|---|
| El recálculo reenvía el envío del pedido cancelado a la parada que permanece y puede mover su pin | medium | defer | Real y anterior a 9.4: `shipmentsByStop(pre.rows)` sin `excludeOrderId` (`trips.ts:2844`) frente a `ordersGroupedByShipment`, que sí excluye; `replaceTripStops` escribe pin y `delivery_point_id` del primer envío (`:2093-2113`). Requiere una prueba con dos envíos en una parada, fuera del alcance del bug. Entrada en `deferred-work.md`. |
| `comida` ignoraba el valor congelado mientras los comentarios y el ADR decían «cada parada» | low | patch | La rama de comida usa `frozen?.serviceMinutes ?? serviceMinutesForStop('comida', …)`; hoy no cambia nada (siempre 60) y la regla queda cierta. |
| El `verify` de `tickets.toml` y el texto de la historia 9.3 siguen diciendo «sin versión nueva de ruta» | medium | defer | Contradicen BUG-02/03 corregidos, el contrato y las pruebas; corregir el ticket es de PO. Entrada en `deferred-work.md`. |
| El ADR afirma gobernar `E09-REQ-22` cuya letra en la épica dice lo contrario | low | patch | El ADR precisa que gobierna el criterio de viaje guardado que la historia refina bajo `E09-REQ-22`; la reconciliación de la épica sigue en la acción 13 de la retrospectiva. |
| Sin prueba de que el replan explícito lee el parámetro vigente | medium | patch | Prueba nueva: guarda a 15, cambia el parámetro a 45, `PATCH /trips/:id/stops` y exige 45. |
| BUG-02 solo se afirmaba en la suite que necesita base | medium | patch | La unitaria ahora exige `service_seconds` 900 (15 min) en la versión nueva; sin el arreglo sería 2700. |
| `cancellation_concluded` puede registrar `recalculation: 'v+1'` sin versión nueva | low | defer | Anterior a 9.4: la etiqueta no mira `willCancelTrip` (`trips.ts:3011-3012` frente a `:2934-2954`). Entrada en `deferred-work.md`. |

## Verification

**Commands:**
- `pnpm --filter @geokontrol/api exec vitest run test/dispatch-trips.test.ts` — esperado: verde, incluida la conclusión con el parámetro cambiado.
- `pnpm --filter @geokontrol/api test` — esperado: verde; los 15 casos de integración se omiten sin base.
- `$env:TEST_DATABASE_URL='postgres://…'; pnpm --filter @geokontrol/api exec vitest run test/api.integration.test.ts` — esperado: 15/15 contra PostgreSQL 18, con el caso E09-S3 extendido.
- `pnpm typecheck` — esperado: sin errores.

**Ambiente:** PostgreSQL 18 desechable en `localhost:55432` y el doble HTTP de OSRM dentro de la suite; sin `TEST_DATABASE_URL` el caso de integración se omite.

## Notes

- Reproducción previa al arreglo (2026-12-11, retrospectiva E09 F1): viaje de dos entregas a 20 minutos, parámetro a 45, conclusión → la entrega restante quedó en 45, la ruta pasó a `v2` con 2700 s de servicio y 3900 s de total. Con el código previo, la unitaria nueva falla con `expected 45 to be 15`.
- BUG-06 no aplica: la reproducción no pasaba con el código previo; el bug se corrige.
- Emparejamiento: con el mapa armado por índice en vez de por `clientId`, la prueba heterogénea falla con `[15, 15]` en lugar de `[15, 45]`.
