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

- **REQ-01 — Un solo predicado:** WHEN cualquiera de los dos caminos evalúa el regreso, el sistema shall usar el mismo predicado, que exige que la unidad estuviera fuera del corralón al arrancar: la última `salida` de esa unidad anterior a `started_at` —con una tolerancia de un segundo— y ninguna `entrada` entre esa salida y el arranque.
- **REQ-02 — Sin salida no hay cierre:** IF no existe esa `salida`, THEN la recuperación horaria shall no cerrar el viaje ni escribir veredicto, y `viaje_sin_cerrar` sigue siendo la única salida.
- **REQ-03 — Arranque por telemetría:** WHEN el viaje arrancó por la salida del corralón, el sistema shall aceptar la `salida` cuya hora coincide con `started_at` y cerrar como hasta hoy.
- **REQ-04 — Arranque manual tardío:** WHEN el supervisor arranca el viaje después de que la unidad salió, el sistema shall aceptar la salida que abrió la ausencia vigente y cerrar el viaje al volver con la hora de la entrada.
- **REQ-05 — La salida del viaje anterior no cuenta:** IF hay una `entrada` al corralón entre esa `salida` y `started_at`, THEN el sistema shall no usarla como evidencia de regreso.
- **REQ-06 — Sin esquema nuevo:** la corrección shall no cambiar el esquema, el contrato público ni el camino de escritura de la telemetría, y no shall reabrir un viaje cerrado.

## Invariants & Boundaries

- Binding invariants: `INV-4` (el arribo es evidencia, no estado), `INV-5` (cierre trazable), `INV-6` (un punto atrasado no altera la posición viva ni abre alertas).
- Must not change: el cierre manual, la compuerta del regreso `planned_return_at − max(30 min, 10 %)` ni la firma de `closeTrip`.
- Must not change: la evidencia de la estancia en el corralón para `KR-3.2` sigue midiéndose desde que la unidad entró, no desde `started_at`.
- Límite de v1: una sola geocerca de corralón activa, como impone el ticket de administración; la épica de multi-corralón levanta el límite junto con el modelo por depósito.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02 | Viaje `en_curso` con entrada al corralón después de la compuerta y sin `salida` | No se cierra, no escribe veredicto; a las 2 h abre `viaje_sin_cerrar` | Integración (PostgreSQL) |
| REQ-01 | Entrada en la compuerta con una `salida` previa al arranque y sin entrada intermedia | El viaje cierra con `closed_at` de la entrada y guarda veredicto | Integración (PostgreSQL) |
| REQ-03 | Arranque por telemetría (`salida.origin_time = started_at`) | Cierra como hoy dentro de la compuerta | Integración (PostgreSQL) |
| REQ-01 | Salida 500 ms antes de `started_at` (desfase de reloj) | Se acepta por la tolerancia de un segundo | Test unitario del predicado |
| REQ-04 | Salida 15 minutos antes del arranque manual, sin entrada intermedia | Se acepta y el viaje cierra al volver | Integración (PostgreSQL) |
| REQ-05 | Salida del viaje anterior, entrada de regreso y salida nueva antes del arranque manual | Se usa la salida nueva; la del viaje anterior no | Integración (PostgreSQL) |
| REQ-05 | Salida del viaje anterior sin salida nueva antes del arranque | No se acepta: hay entrada intermedia | Integración (PostgreSQL) |
| REQ-06 | Inspección del diff | Sin migración nueva, sin ruta nueva, sin cambio en `TripDetail` | Revisión de código |

Verify: un viaje que arranca a mano con el camión dentro del patio no se cierra solo; uno que arranca con el camión ya fuera cierra al volver, aunque el supervisor lo haya arrancado tarde; y la salida de un viaje anterior nunca justifica el cierre del siguiente.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo-retrospective.md`, hallazgo H-27 y acción 1
- code — `apps/worker/src/daily.ts`, `runPendingCloseCheck`
- code — `packages/telemetry/src/geofences.ts`, `evaluateReturnGate`
- decision — `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md#ad-37`

## Notes

- Origen: retrospectiva de E05 del 2026-12-13, hallazgo **H-27** (alto), y la revisión posterior al `built`.
- Decision: 2026-12-13 — regla del borde inferior con **un segundo de tolerancia**, por consistencia con `SAME_START_TOLERANCE_MS` del arranque por telemetría; cubre el desfase de reloj entre localizador y consola sin admitir la salida de un viaje anterior.
- Decision: 2026-12-13 — el arranque manual tardío **sí** cuenta: la evidencia es la salida que abrió la ausencia vigente al arrancar, no la primera salida posterior al arranque. Exige que no haya una `entrada` entre esa salida y `started_at`; esa condición es la que impide tomar la salida del viaje anterior.
- Decision: 2026-12-13 — v1 opera con **una sola geocerca de corralón activa**, como impone el ticket de administración. Con dos activas el predicado por tipo aceptaría la salida de otro patio, así que el límite es explícito y la épica de multi-corralón lo levanta junto con el modelo por depósito (de qué corralón vuelve cada viaje).
- Es el primer ticket de la tanda de saneamiento: va antes que cualquier épica nueva porque hoy puede guardar un veredicto de un viaje que no ocurrió.
- El caso integrado existente crea `salida` para los dos viajes (`api.integration.test.ts:9163-9166`), así que este defecto no tiene prueba que lo delate.
