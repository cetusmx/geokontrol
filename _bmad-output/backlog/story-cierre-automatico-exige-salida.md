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

- **REQ-01 — Un solo predicado:** WHEN cualquiera de los dos caminos evalúa el regreso, el sistema shall usar el mismo predicado, que exige una `salida` del corralón con `origin_time` entre `started_at` y la entrada que completa la permanencia.
- **REQ-02 — Sin salida no hay cierre:** IF no existe esa `salida`, THEN la recuperación horaria shall no cerrar el viaje ni abrir `cierre_sugerido`, y `viaje_sin_cerrar` sigue siendo la única salida.
- **REQ-03 — Arranque por telemetría:** WHEN el viaje arrancó por la salida del corralón, el sistema shall aceptar la `salida` cuya hora coincide con `started_at` y cerrar como hasta hoy.
- **REQ-04 — Sin esquema nuevo:** la corrección shall no cambiar el esquema, el contrato público ni el camino de escritura de la telemetría, y no shall reabrir un viaje cerrado.

## Invariants & Boundaries

- Binding invariants: `INV-4` (el arribo es evidencia, no estado), `INV-5` (cierre trazable), `INV-6` (un punto atrasado no altera la posición viva ni abre alertas).
- Must not change: el cierre manual, la compuerta del regreso `planned_return_at − max(30 min, 10 %)` ni la firma de `closeTrip`.
- Must not change: la evidencia de la estancia en el corralón para `KR-3.2` sigue midiéndose desde que la unidad entró, no desde `started_at`.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02 | Viaje `en_curso` con entrada al corralón después de la compuerta y sin `salida` | No se cierra, no abre `cierre_sugerido`; a las 2 h abre `viaje_sin_cerrar` | Integración (PostgreSQL) |
| REQ-01 | Misma entrada con una `salida` posterior a `started_at` | El viaje cierra con `closed_at` de la entrada y guarda veredicto | Integración (PostgreSQL) |
| REQ-03 | Viaje arrancado por la salida del corralón (`salida.origin_time = started_at`) | Cierra como hoy al volver dentro de la compuerta | Integración (PostgreSQL) |
| REQ-02 | `salida` anterior a `started_at` (arranque manual tardío) | No cierra; la compuerta no dispara y queda `viaje_sin_cerrar` | Integración (PostgreSQL) |
| REQ-04 | Inspección del diff | Sin migración nueva, sin ruta nueva, sin cambio en `TripDetail` | Revisión de código |

Verify: un viaje que arranca a mano con el camión dentro del patio no se cierra solo, y uno que sale y vuelve dentro de la compuerta se cierra igual que hoy.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo-retrospective.md`, hallazgo H-27 y acción 1
- code — `apps/worker/src/daily.ts`, `runPendingCloseCheck`
- code — `packages/telemetry/src/geofences.ts`, `evaluateReturnGate`
- decision — `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md#ad-37`

## Notes

- Origen: retrospectiva de E05 del 2026-12-13, hallazgo **H-27** (alto). Cubre también la deuda de la 5.3 sobre la serialización por unidad solo en la parte que toca el cierre.
- Es el primer ticket de la tanda de saneamiento: va antes que cualquier épica nueva porque hoy puede guardar un veredicto de un viaje que no ocurrió.
- El caso integrado existente crea `salida` para los dos viajes (`api.integration.test.ts:9163-9166`), así que este defecto no tiene prueba que lo delate.
