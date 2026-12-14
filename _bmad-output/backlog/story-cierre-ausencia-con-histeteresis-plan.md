---
title: 'La ausencia no acepta una estancia que la histéresis aún no escribió'
type: bugfix
ticket: story-cierre-ausencia-con-histeteresis
created: '2026-12-14'
status: built
baseline_revision: '50ed8f22dc1cea3bf0b40fe24691ee1d938ed5fb'
route: oneshot
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: []
review_loop_iteration: 0
context:
  - '_bmad-output/backlog/story-cierre-ausencia-con-histeteresis.md'
  - 'packages/telemetry/src/geofences.ts'
  - 'apps/worker/src/daily.ts'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, INV-4, INV-5

**Problem:** la fila `entrada` del corralón se fecha con el punto que completa los cinco minutos de permanencia, no con el regreso. Un arranque manual dos minutos después de volver deja la entrada fuera de `started_at + 1 s`; la candidata B acepta la salida del viaje anterior y la compuerta abre `cierre_sugerido` sobre un viaje que arrancó con el camión dentro.

**Approach:** solo la candidata B cambia: su `NOT EXISTS` considera intermedia toda `entrada` con `origin_time` en `(salida.origin_time, started_at + GEOFENCE_HYSTERESIS_MINUTES]`. La candidata A, el tope por `notAfter`, la tolerancia de un segundo, la evidencia `{ id, originTime }` y el ancla en unidad quedan intactos. Se incluye la corrección idempotente del corralón del `beforeAll` de la suite de cierre.

</frozen-after-approval>

## Implementation Notes

- Solo cambió la candidata B: el `NOT EXISTS` de la `entrada` intermedia usa un quinto parámetro `started_at + GEOFENCE_HYSTERESIS_MINUTES` (`i.origin_time <= $5`); la salida candidata conserva sus cotas `$3` (`notAfter`) y `$4` (`started_at + 1 s`). A, la tolerancia, la evidencia y el ancla en unidad no cambian.
- Los dobles de telemetría y del trabajador leen el quinto parámetro para la ventana de la entrada; el del trabajador lo expone en `exitEntryBounds`.
- Casos nuevos: unitario de la compuerta con la vuelta 2 min antes, la fila `entrada` 3 min después y el punto a los 5 min (no cierra ni sugiere); unitario del trabajador con la misma secuencia (`skippedNoExit` y quinto parámetro); integración CIE-31 (no cierra, sin veredicto, sin `cierre_sugerido`). Los casos de la vuelta con la entrada ya escrita (CIE-29), la salida de hoy (CIE-26) y el arranque tardío legítimo (CIE-28/CIE-30) siguen verdes.
- `beforeAll` de la suite de cierre: el corralón se inserta con `ON CONFLICT DO NOTHING` y, si no devuelve fila, se lee el activo. La corrida filtrada `-t "salida"` pasa sin la clave duplicada.
- Verificación del 2026-12-14 a las 00:46–00:48 hora local: typecheck, build, telemetry 158 y worker 60 en verde; API 267 de 269, con los dos fallos por reloj conocidos (`supports E02-S5 trip life cycle` antes de ~12:20 y la jornada con `now − 2 h` pasada la medianoche). La corrida filtrada `-t "salida"` pasa 9 de 9.
- Pase de revisión (2026-12-14, 01:02–01:05 local): se añadió la prueba PostgreSQL del camino del ingestor (CIE-32: tres puntos reales, la fila `entrada` a `started_at + 3 min`, sin `cierre_sugerido`), la prueba del borde inclusivo de la histéresis (`+5 min` bloquea, `+5 min + 1 ms` no) y se corrigió el comentario obsoleto de `insertEvent`. Verificación repetida: typecheck, build, telemetry 159, worker 60, API 268 de 270 con los mismos dos fallos por reloj y `-t "salida"` 9 de 9. Diferidos: la cadencia dispersa que escribe la entrada después de la histéresis y el regreso con un solo punto, con sus entradas en `deferred-work.md`.

## Plan Change Log

## Review Triage Log

- Ronda 1 (lente quick, 2026-12-14):
  - La cota por histéresis supone que la fila `entrada` se completa dentro de los 5 min; con cadencia más dispersa la fila cae después de `started_at + 5 min`. **medium · defer**: la regla acordada usa la cota por fila; entrada en `deferred-work.md` con la alternativa del `since`.
  - CIE-31 afirmaba la ausencia de `cierre_sugerido` en la recuperación, que nunca abre esa alerta, y no había caso PostgreSQL del camino del ingestor. **medium · patch**: CIE-32 empuja tres puntos reales y comprueba que no se abre la sugerencia; la aserción de CIE-31 se conserva como guarda.
  - Un regreso con un solo punto dentro del radio no escribe fila `entrada`; la histéresis no puede bloquear la salida vieja. **medium · defer**: limitación previa de la evidencia (dos puntos + cinco minutos); entrada en `deferred-work.md`.
  - El borde inclusivo `started_at + 5 min` no estaba fijado. **low · patch**: prueba unitaria con el borde exacto bloqueado y un milisegundo después aceptado (abre sugerencia).
  - `insertEvent` documentaba que la entrada se ancla en `since` y no en el punto que completa la permanencia. **low · patch**: comentario corregido.
  - El respaldo del corralón en el `beforeAll` puede leer un corralón ajeno o lanzar si el conflicto viene de una fila inactiva. **low · rechazado**: la clave única del corralón activo admite una sola fila y la suite rehace migraciones; el respaldo por activo es la lectura que pidió el ticket y `ON CONFLICT DO NOTHING` cubre el caso real.
  - REQ-02 se leyó como si una `entrada` anterior al arranque por más de la histéresis no bloqueara. **false**: aceptar una salida con una entrada posterior a ella y anterior al arranque significaría que la unidad estaba dentro al arrancar, contra REQ-03; la cláusula se refiere a la entrada anterior a la salida candidata, que es lo que implementa el predicado.
  - La entrada de `deferred-work.md` que describía este defecto sigue abierta. **low · rechazado**: el registro es append-only por regla de la skill; su cierre es papeleo de Sofía.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: sin errores.
- `pnpm build` -- expected: build completo.
- `pnpm --filter @geokontrol/telemetry test` -- expected: verde, con el caso de la vuelta dentro de la histéresis.
- `pnpm --filter @geokontrol/worker test` -- expected: verde, con el caso de la ausencia bloqueada por la histéresis.
- `docker run -d --rm --name gktest-pg -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine` y `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` -- expected: verde salvo los fallos por reloj conocidos; documentar la hora.
- La misma suite filtrada con `-t "salida"` -- expected: el `beforeAll` ya no revienta por la clave única del corralón y los casos corren.
