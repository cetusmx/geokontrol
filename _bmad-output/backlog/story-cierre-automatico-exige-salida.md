---
type: story
title: "El cierre automático exige haber salido del corralón"
refined: true
hitl: false
risk: high
okrs: []
invariants: [INV-4, INV-5, INV-6]
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md"
  - "packages/telemetry/src/geofences.ts"
  - "apps/worker/src/daily.ts"
  - "packages/telemetry/src/closing.ts"
after: []
---

# El cierre automático exige haber salido del corralón

## Description

El cierre por telemetría y la recuperación horaria deben aplicar la misma regla: un viaje solo se cierra si la unidad salió del corralón después de arrancar. Hoy la recuperación cierra con la sola entrada y puede fabricar el cierre de un viaje que nunca salió del patio.

## Requirements

- **REQ-01 — Un solo predicado:** WHEN cualquiera de los dos caminos evalúa el regreso, el sistema shall usar el mismo predicado, que exige una `salida` del corralón de esa unidad con `origin_time` entre `started_at − 1 s` y el hecho juzgado, ambos extremos incluidos.
- **REQ-02 — Sin salida no hay cierre:** IF no existe esa `salida`, THEN la recuperación horaria shall no cerrar el viaje ni escribir veredicto, y `viaje_sin_cerrar` sigue siendo la única salida.
- **REQ-03 — Arranque por telemetría:** WHEN el viaje arrancó por la salida del corralón, el sistema shall aceptar la `salida` cuya hora coincide con `started_at` y cerrar como hasta hoy.
- **REQ-04 — Sin esquema nuevo:** la corrección shall no cambiar el esquema, el contrato público ni el camino de escritura de la telemetría, y no shall reabrir un viaje cerrado.

## Invariants & Boundaries

- Binding invariants: `INV-4` (el arribo es evidencia, no estado), `INV-5` (cierre trazable), `INV-6` (un punto atrasado no altera la posición viva ni abre alertas).
- Must not change: el cierre manual, la compuerta del regreso `planned_return_at − max(30 min, 10 %)` ni la firma de `closeTrip`.
- Must not change: la evidencia de la estancia en el corralón para `KR-3.2` sigue midiéndose desde que la unidad entró, no desde `started_at`.
- Límite de v1: una sola geocerca de corralón activa, como impone el ticket de administración; la épica de multi-corralón levanta el límite junto con el modelo por depósito.
- Fuera de alcance por decisión del 2026-12-13: el arranque manual tardío sigue siendo cierre manual. La regla de la ausencia tiene su propio ticket, `story-cierre-automatico-arranque-tardio.md`, que depende de este.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02 | Viaje `en_curso` con entrada al corralón después de la compuerta y sin `salida` | No se cierra, no escribe veredicto; a las 2 h abre `viaje_sin_cerrar` | Integración (PostgreSQL) |
| REQ-01 | Entrada en la compuerta con una `salida` posterior al arranque | El viaje cierra con `closed_at` de la entrada y guarda veredicto | Integración (PostgreSQL) |
| REQ-03 | Arranque por telemetría (`salida.origin_time = started_at`) | Cierra como hoy dentro de la compuerta | Integración (PostgreSQL) |
| REQ-01 | Salida 500 ms antes de `started_at` (desfase de reloj) | Se acepta por la tolerancia de un segundo | Test unitario del predicado |
| REQ-01 | Salida 15 minutos antes de un arranque manual | No se acepta: el viaje no cierra solo (comportamiento documentado, lo cambia el ticket del arranque tardío) | Integración (PostgreSQL) |
| REQ-02 | Candidato `asignado` en la consulta que arranca antes del bucle, sin salida | No se cierra: la guarda decide con el estado releído | Test del trabajador + integración |
| REQ-04 | Inspección del diff | Sin migración nueva, sin ruta nueva, sin cambio en `TripDetail` | Revisión de código |

Verify: un viaje que arranca a mano con el camión dentro del patio no se cierra solo; uno que sale y vuelve dentro de la compuerta se cierra igual que hoy; y un desfase de reloj de menos de un segundo no condena el viaje al cierre manual.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo-retrospective.md`, hallazgo H-27 y acción 1
- code — `apps/worker/src/daily.ts`, `runPendingCloseCheck`
- code — `packages/telemetry/src/geofences.ts`, `evaluateReturnGate`
- decision — `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md#ad-37`

## Notes

- Origen: retrospectiva de E05 del 2026-12-13, hallazgo **H-27** (alto), y la revisión posterior al `built`.
- Decision: 2026-12-13 — regla del borde inferior con **un segundo de tolerancia**, por consistencia con `SAME_START_TOLERANCE_MS` del arranque por telemetría; cubre el desfase de reloj entre localizador y consola sin admitir la salida de un viaje anterior.
- Decision: 2026-12-13 — el arranque manual tardío **queda fuera de este ticket** para reducir el riesgo de la segunda vuelta: sigue siendo cierre manual y así queda escrito. La regla de la ausencia se construye aparte en `story-cierre-automatico-arranque-tardio.md`, que depende de este ticket y reescribe `REQ-01` cuando llegue.
- Decision: 2026-12-13 — v1 opera con **una sola geocerca de corralón activa**, como impone el ticket de administración. Con dos activas el predicado por tipo aceptaría la salida de otro patio, así que el límite es explícito y la épica de multi-corralón lo levanta junto con el modelo por depósito (de qué corralón vuelve cada viaje).
- Es el primer ticket de la tanda de saneamiento: va antes que cualquier épica nueva porque hoy puede guardar un veredicto de un viaje que no ocurrió.
- El caso integrado existente crea `salida` para los dos viajes (`api.integration.test.ts:9163-9166`), así que este defecto no tiene prueba que lo delate.
- Decision: 2026-12-13 — cerrado en `done` tras el pase de parche sobre `97c2968`. Verificación: `@geokontrol/telemetry` 150/150, `@geokontrol/worker` 57/57, `pnpm -r typecheck` limpio y `@geokontrol/api` 264/266 contra PostgreSQL 18 desechable. Los dos rojos son pruebas que dependen del reloj y no de este cambio: `dispatch-trips.test.ts` crea la salida con `now + 30 min` y la jornada crea el viaje asignado con `now + 1 h`; pasada la medianoche caen en el día siguiente (E02 ya lo documentaba; la segunda es de la 5.5). Los cuatro casos del cierre por salida pasaron, incluidos la tolerancia de 500 ms y el rechazo de la salida de quince minutos antes.
