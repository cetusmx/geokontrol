---
type: story
title: "El cierre automático cubre el arranque manual tardío"
refined: true
hitl: false
risk: medium
okrs: []
invariants: [INV-4, INV-5]
context:
  - "packages/telemetry/src/geofences.ts"
  - "apps/worker/src/daily.ts"
  - "packages/telemetry/src/closing.ts"
after: [story-cierre-automatico-exige-salida]
---

# El cierre automático cubre el arranque manual tardío

## Description

Hoy un viaje que arranca con el camión ya fuera del corralón no se cierra nunca solo: la evidencia exige una salida posterior al arranque. La regla pasa a preguntar si la unidad estaba fuera al arrancar, mediante la salida que abrió la ausencia vigente, sin admitir la salida de un viaje anterior.

## Requirements

- **REQ-01 — La salida que abre la ausencia:** WHEN cualquiera de los dos caminos evalúa el regreso, el sistema shall aceptar una `salida` del corralón de esa unidad en cualquiera de estos dos casos: cae en `[started_at − 1 s, hecho juzgado]`, o es la última `salida` anterior a `started_at + 1 s` sin ninguna `entrada` entre ella y el arranque.
- **REQ-02 — El viaje anterior no sirve:** IF existe una `entrada` al corralón entre la salida candidata y el arranque, y esa salida no cae en la ventana de `REQ-01`, THEN el sistema shall no aceptarla como evidencia.
- **REQ-03 — Arranque por telemetría intacto:** WHEN el viaje arrancó por la salida del corralón, el sistema shall seguir aceptando la igualdad exacta entre `started_at` y la salida.
- **REQ-04 — Sin salida no hay cierre:** IF no existe ninguna salida previa al arranque, THEN el sistema shall no cerrar ni escribir veredicto, y `viaje_sin_cerrar` sigue siendo la única salida.
- **REQ-05 — Sin esquema nuevo:** la corrección shall no cambiar el esquema, el contrato público ni la firma de `closeTrip`.

## Invariants & Boundaries

- Binding invariants: `INV-4` (el arribo es evidencia), `INV-5` (cierre trazable con su evidencia).
- Must not change: el cierre manual, la compuerta del regreso ni la medición de la estancia para `KR-3.2`.
- Must not change: el límite de una geocerca de corralón activa sigue en pie; el ticket de multi-corralón lo levanta con el modelo por depósito.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01 | Salida 15 minutos antes del arranque manual, sin entrada intermedia | Se acepta y el viaje cierra al volver con la hora de la entrada | Integración (PostgreSQL) |
| REQ-01 | Arranque manual y salida posterior al arranque (ventana actual) | Sigue cerrando: la regla nueva no retira el comportamiento de hoy | Integración (PostgreSQL) |
| REQ-01, REQ-02 | Salida del viaje anterior, su entrada, y salida nueva antes del arranque manual | Se usa la salida nueva; la del viaje anterior no | Integración (PostgreSQL) |
| REQ-02 | Salida del viaje anterior sin salida nueva antes del arranque | No se acepta: hay entrada intermedia; el viaje no cierra | Integración (PostgreSQL) |
| REQ-03 | Arranque por telemetría con igualdad exacta | Sigue cerrando como antes | Integración (PostgreSQL) |
| REQ-04 | Viaje en curso sin ninguna salida previa | No cierra, no escribe veredicto; `viaje_sin_cerrar` a las 2 h | Integración (PostgreSQL) |
| REQ-05 | Inspección del diff | Sin migración, sin ruta nueva, sin cambio en `closeTrip` | Revisión de código |

Verify: un viaje que arranca tarde con el camión fuera cierra solo al volver, y la salida de un viaje anterior nunca justifica el cierre del siguiente.

## References

- source — `_bmad-output/backlog/story-cierre-automatico-exige-salida.md`, decisión del 2026-12-13 de separar la regla
- source — `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo-retrospective.md`, hallazgo H-27
- code — `packages/telemetry/src/geofences.ts`, `hasCorralonExit`
- code — `apps/worker/src/daily.ts`, `runPendingCloseCheck`

## Notes

- Depende de `story-cierre-automatico-exige-salida` porque reescribe el mismo predicado; no lo construyas antes.
- Vale la pena construirlo pronto: el arranque manual tardío es el caso común cuando la telemetría no detecta la salida, y hoy produce un aviso que la propia operación provocó.
- Si el ticket de multi-corralón entra antes que este, la regla se escribe una sola vez con el ancla por geocerca y este ticket se reduce a la parte de la ausencia.
- Decision: 2026-12-14 — cerrado en `done` sobre `2f6ec88`. Verificación propia: `@geokontrol/telemetry` 157/157, `@geokontrol/worker` 59/59, `pnpm -r typecheck` limpio y la suite de API filtrada por la ausencia en verde; los dos rojos de la corrida completa siguen siendo los de reloj (`now + 30 min` y `now + 1 h` cerca de la medianoche). El hueco de la histéresis —la fila `entrada` se fecha con el punto que completa los cinco minutos, no con el regreso— queda como ticket propio, `story-cierre-ausencia-con-histeteresis.md`, para no abrir una tercera vuelta sobre este predicado.
- Observación de pruebas: correr la suite de API con un filtro que case dos bloques (`-t "salida"`) rompe el `beforeAll` por el índice único del corralón activo; en corrida completa no ocurre. Anotado para el ticket de la histéresis.
