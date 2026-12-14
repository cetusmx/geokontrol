---
type: story
title: "La ausencia no acepta una estancia que la histéresis aún no escribió"
refined: true
hitl: false
risk: medium
okrs: []
invariants: [INV-4, INV-5]
context:
  - "packages/telemetry/src/geofences.ts"
  - "apps/worker/src/daily.ts"
after: [story-cierre-automatico-arranque-tardio]
---

# La ausencia no acepta una estancia que la histéresis aún no escribió

## Description

La regla de la ausencia vigente mira las filas `entrada` del corralón, pero esa fila se fecha con el punto que completa los cinco minutos de permanencia. Una vuelta poco antes de un arranque manual deja la entrada fuera de la ventana y la salida del viaje anterior pasa como evidencia: el sistema sugiere cerrar un viaje que arrancó con el camión dentro.

## Requirements

- **REQ-01 — Ventana de la histéresis:** WHEN se busca la `entrada` intermedia de la ausencia vigente, el sistema shall considerar intermedia toda `entrada` al corralón de la unidad con `origin_time` mayor que la salida candidata y menor o igual a `started_at + GEOFENCE_HYSTERESIS_MINUTES`, porque su hora es la del punto que completó la permanencia.
- **REQ-02 — La salida legítima no se pierde:** WHEN la salida cae en la ventana de hoy (`[started_at − 1 s, hecho juzgado]`), o la `entrada` intermedia es anterior al arranque por más de la histéresis, el sistema shall aceptar la salida como hoy.
- **REQ-03 — Sin sugerencia falsa:** IF la unidad volvió dentro de la histéresis previa al arranque y no salió después, THEN el sistema shall no aceptar la ausencia vieja y no shall abrir `cierre_sugerido` ni cerrar.
- **REQ-04 — Sin esquema nuevo:** la corrección shall no cambiar el esquema, el contrato público, la firma de `closeTrip` ni la compuerta.

## Invariants & Boundaries

- Binding invariants: `INV-4` (el arribo es evidencia), `INV-5` (cierre trazable con su evidencia).
- Must not change: el ancla en unidad, la tolerancia de un segundo, la evidencia devuelta (`{ id, originTime }`) ni el registro en `telemetry_pending_close_closed`.
- Must not change: la fila `entrada` sigue fechándose con el punto que completa la permanencia; este ticket ajusta la lectura, no la escritura.
- Alternativa aceptable si el constructor la prefiere: comprobar en `unit_geofence_state` que la unidad estaba fuera al arrancar, siempre que la prueba demuestre el mismo resultado y no dependa de un estado que otra corrida pueda haber borrado.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-03 | Vuelta 2 min antes de un arranque manual; la fila `entrada` se completa 3 min después del arranque; sin salida posterior | No se acepta la ausencia vieja: no cierra y no abre `cierre_sugerido` | Integración (PostgreSQL) |
| REQ-01 | Vuelta 10 min antes del arranque con la `entrada` ya escrita antes de arrancar | Se bloquea como hoy (la entrada cae dentro de la ventana) | Integración (PostgreSQL) |
| REQ-02 | Salida posterior al arranque dentro de la ventana de hoy | Sigue cerrando | Integración (PostgreSQL) |
| REQ-02 | Arranque manual tardío con salida de hace 15 min y entrada intermedia horas antes | Sigue cerrando: no hay entrada dentro de la histéresis | Integración (PostgreSQL) |
| REQ-04 | Inspección del diff | Sin migración, sin ruta nueva, sin cambio en `closeTrip` | Revisión de código |

Verify: un viaje que arranca minutos después de que el camión volvió no cierra ni sugiere cierre con la salida del viaje anterior, y el arranque tardío legítimo sigue cerrándose solo.

## References

- source — `_bmad-output/backlog/story-cierre-automatico-arranque-tardio-plan.md`, revisión del 2026-12-14 y entrada de `deferred-work.md` con las dos alternativas
- code — `packages/telemetry/src/geofences.ts`, `hasCorralonExit` y `evaluateCorralon` (la `entrada` se inserta con `point.originTime` al completar la permanencia)
- constant — `GEOFENCE_HYSTERESIS_MINUTES = 5` en `packages/telemetry/src/geofences.ts:25`
- code — `apps/worker/src/daily.ts`, `runPendingCloseCheck`

## Notes

- Origen: el constructor del arranque tardío detectó el hueco y lo documentó con sus dos alternativas; esta retrospectiva lo convierte en ticket para que no dependa de un registro de deuda.
- Frecuencia: vuelta al patio y arranque del viaje siguiente antes de salir, dentro de los cinco minutos. Es un aviso falso, no un cierre falso, salvo que el regreso planeado ya haya pasado al arrancar (datos mal puestos).
- Incluye una corrección de prueba barata: el `beforeAll` de la suite de cierre inserta un corralón activo con nombre fijo y rompe cuando dos bloques hacen match con un filtro (`-t "salida"`). Hazlo idempotente (`ON CONFLICT DO NOTHING` y lectura) para que la suite filtrada funcione.
- Si el ticket de multi-corralón entra antes, revisa que la ventana de histéresis se aplique igual por geocerca.
- Decision: 2026-12-14 — cerrado en `done` sobre `4d13c64`. Verificación propia: `@geokontrol/telemetry` 159/159, `@geokontrol/worker` 60/60, `pnpm -r typecheck` limpio y la suite de API filtrada por «salida» 9/9, ya sin la clave duplicada. Los dos rojos de la corrida completa siguen siendo los de reloj. Con esto se cierra la cadena del cierre automático: salida obligatoria, arranque tardío y estancia recién completada.
- Límites que quedan escritos y no se parchean más: la cota supone que la fila `entrada` se completa dentro de los cinco minutos (cadencia dispersa la retrasa) y que el regreso deja al menos dos puntos (un localizador que se apaga al llegar no deja fila). Ambos están en `deferred-work.md` con su escenario, y endurecerlos exige leer el estado de la geocerca o rediseñar la evidencia, no otra cota.
