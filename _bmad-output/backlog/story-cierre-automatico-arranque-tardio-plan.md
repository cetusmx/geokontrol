---
title: 'El cierre automático cubre el arranque manual tardío'
type: feature
ticket: story-cierre-automatico-arranque-tardio
created: '2026-12-14'
status: built
baseline_revision: '1232cf00e15ec1f73768dfe14adb82547e646f61'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: []
review_loop_iteration: 0
context:
  - '_bmad-output/backlog/story-cierre-automatico-arranque-tardio.md'
  - 'packages/telemetry/src/geofences.ts'
  - 'apps/worker/src/daily.ts'
  - 'packages/telemetry/src/closing.ts'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, INV-4, INV-5

**Problem:** un viaje que arranca a mano después de que el camión salió del corralón no se cierra nunca solo: la salida queda antes de `started_at` y la ventana actual la rechaza. El aviso `viaje_sin_cerrar` lo provoca la propia operación.

**Approach:** el predicado compartido acepta la salida si cae en la ventana de hoy `[started_at − 1 s, hecho juzgado]` o si es la última salida anterior a `started_at + 1 s` sin ninguna `entrada` intermedia. Esa segunda ventana no tiene borde inferior: la acota la entrada que prueba que la unidad volvió.

## Boundaries & Constraints

**Always:** `INV-4` (el arribo es evidencia) e `INV-5` (cierre trazable con su evidencia). El ancla es la **unidad**; una sola geocerca de corralón activa. La salida elegida viaja con `id` y `originTime` hasta el evento de cierre.

**Never:** migración o cambio de esquema; contrato público; firma de `closeTrip`; compuerta del regreso; camino de escritura de la telemetría; relectura bloqueada del estado en la recuperación; registro de la evidencia ya existente; habilitar más de una geocerca activa o anclar por `geofence_key`; reabrir un viaje cerrado; tocar la medición de la estancia para `KR-3.2`.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01 | Arranque tardío sin entrada intermedia | Salida 15 min antes de `started_at`, sin `entrada` posterior, entrada en la compuerta | Se acepta y el viaje cierra con `closed_at` de la entrada | Sin error |
| REQ-01 | Ventana de hoy | Salida posterior a `started_at` y ≤ hecho juzgado | Se acepta como hasta hoy | Sin error |
| REQ-01, REQ-02 | Salida nueva tras volver | Salida vieja, su `entrada`, y salida nueva antes del arranque | Se usa la salida nueva; la vieja no | Sin error |
| REQ-02 | Solo la salida del viaje anterior | Salida vieja y `entrada` intermedia antes del arranque, sin salida nueva | No se acepta; no cierra ni escribe veredicto; `viaje_sin_cerrar` a las 2 h | Sin error |
| REQ-03 | Arranque por telemetría | `salida.origin_time = started_at` | Se acepta la igualdad exacta y cierra como antes | Sin error |
| REQ-04 | Sin salida previa | Viaje en curso sin ninguna `salida` | No cierra ni escribe veredicto; `viaje_sin_cerrar` es la única salida | Sin error |
| REQ-05 | Inspección del diff | Cambio aplicado | Sin migración, sin ruta, `closeTrip` intacto | n/a |

</frozen-after-approval>

## Code Map

- `packages/telemetry/src/geofences.ts` — `hasCorralonExit` (443-514) devuelve `{ id, originTime } | null` con `CORRALON_EXIT_TOLERANCE_MS = 1_000`; hoy consulta una sola ventana `origin_time >= started_at − 1 s AND <= notAfter`. El SQL pasa a dos candidatas en una consulta. `evaluateReturnGate` (537+) solo consume el resultado.
- `apps/worker/src/daily.ts` — `runPendingCloseCheck`: la relectura con `FOR UPDATE`, `skippedNoExit` y el evento `telemetry_pending_close_closed` ya están; solo cambia el predicado que llama. No tocar esa mecánica.
- `packages/telemetry/src/closing.ts` — `closeTrip` intacto.
- `packages/telemetry/test/geofences.test.ts` — el doble responde `SELECT id, origin_time FROM geofence_events` (234-252) filtrando por ventana; debe emular las dos candidatas y la entrada intermedia. Prueba directa del SQL en 966-1030 (stub con parámetros).
- `apps/worker/test/closing-jobs.test.ts` — el doble de salidas (155-174) filtra por `[from, to]`; el caso «salida anterior al arranque» (434-450) hoy espera rechazo y **cambia de resultado**.
- `apps/api/test/api.integration.test.ts` — caso CIE-27/CIE-28 (9311-9360) con salida 15 min antes del arranque: hoy espera `en_curso`; cambia. Helpers `addCorralonExit`, `addCorralonEntry`, `closeForCleanup`.

## Tasks & Acceptance

**Execution:**
- [x] `packages/telemetry/src/geofences.ts` -- sustituir la consulta por una CTE con `UNION ALL` de las candidatas A (`origin_time` en `[started_at − 1 s, notAfter]`) y B (`origin_time <= started_at + 1 s` y `NOT EXISTS` una `entrada` de la unidad con `origin_time > salida.origin_time AND <= started_at + 1 s`), ordenar por `origin_time DESC LIMIT 1` y devolver la evidencia; parámetros `unitId`, `started_at − 1 s`, `notAfter`, `started_at + 1 s` -- una sola ida a la base y el mismo predicado para los dos caminos.
- [x] `packages/telemetry/test/geofences.test.ts` -- emular las dos candidatas en el doble, actualizar la prueba directa (SQL, cuatro parámetros, `NOT EXISTS`) y añadir: 15 min antes sin entrada intermedia se acepta; salida del viaje anterior con entrada intermedia no; igualdad exacta se acepta; sin salida, `null`.
- [x] `apps/worker/test/closing-jobs.test.ts` -- emular la candidata B en el doble de salidas, convertir el caso de salida 15 min antes en «cierra por la ausencia vigente» con el motivo escrito, y conservar el resto de los casos.
- [x] `apps/api/test/api.integration.test.ts` -- actualizar CIE-27/CIE-28 para que el arranque tardío sin entrada intermedia cierre con `closed_at` de la entrada y un comentario del cambio de regla; añadir «salida del viaje anterior con entrada intermedia no cierra y abre `viaje_sin_cerrar`» y «salida vieja + entrada + salida nueva usa la nueva».
- [x] Verificar con los comandos de `## Verification`.

**Acceptance Criteria:**
- REQ-01: WHEN se evalúa el regreso, the system shall aceptar la `salida` que cae en `[started_at − 1 s, hecho juzgado]` o la última anterior a `started_at + 1 s` sin `entrada` intermedia.
- REQ-02: IF hay una `entrada` entre la salida candidata y el arranque y la salida no cae en la ventana de hoy, THEN the system shall no aceptarla.
- REQ-03: WHEN el viaje arrancó por la salida del corralón, the system shall seguir aceptando la igualdad exacta con `started_at`.
- REQ-04: IF no existe ninguna salida previa, THEN the system shall no cerrar ni escribir veredicto y `viaje_sin_cerrar` shall seguir siendo la única salida.
- REQ-05: The system shall not cambiar el esquema, el contrato público ni la firma de `closeTrip`.

## Implementation Notes

- `hasCorralonExit` quedó en una consulta con CTE `exit_candidate` (`UNION ALL` de A y B), `ORDER BY origin_time DESC LIMIT 1` y cuatro parámetros (`unitId`, `started_at − 1 s`, `notAfter`, `started_at + 1 s`). `evaluateReturnGate` y `runPendingCloseCheck` no cambiaron su mecánica: solo cambian las filas que recibe el predicado.
- La `entrada` intermedia del `NOT EXISTS` se filtra por `i.geofence_kind = 'corralon'` además de la unidad: una entrada de `parada` de la misma unidad no prueba que el camión estuviera en el patio. Sigue sin anclarse por `geofence_key` ni por `trip_id`.
- Los dobles de las dos suites reconocen la sentencia por la cabecera `WITH exit_candidate AS` y emulan las dos candidatas, la entrada intermedia y el desempate por la más nueva.
- CIE-27/CIE-28 se conservan: CIE-27 prueba la igualdad exacta y CIE-28 pasa de rechazo a cierre por la ausencia vigente, con el comentario del cambio de regla. Se añadieron CIE-29 (salida del viaje anterior con entrada intermedia: no cierra y deja `viaje_sin_cerrar`) y CIE-30 (salida vieja + entrada + salida nueva: usa la nueva).
- Verificación del 2026-12-14 a las 00:05–00:11 hora local (`America/Mexico_City`): `pnpm -r typecheck`, `pnpm build`, `pnpm --filter @geokontrol/telemetry test` (157) y `pnpm --filter @geokontrol/worker test` (59) en verde. La suite de la API contra PostgreSQL 18 desechable dio 266 de 268: fallan `supports E02-S5 trip life cycle` y `lee el cierre y el veredicto en la jornada y en el viaje en vivo`, los dos fallos por reloj ya conocidos (el primero antes de ~12:20; el segundo porque `now − 2 h` cae en la fecha operativa anterior al correr pasada la medianoche). Las cinco pruebas del predicado afectado pasan en una corrida filtrada.
- Pase de revisión (2026-12-14, 00:31 local): se acotó la candidata B también por `notAfter` (la evidencia no puede ser posterior al hecho juzgado), se corrigieron los comentarios de `startedAt` y de `evaluateReturnGate`, y las pruebas CIE-29/CIE-30 insertan los hechos del viaje anterior con `trip_id` nulo para probar el ancla en unidad. Repetidas las suites: telemetry 157, worker 59 y API 266/268 con los mismos dos fallos por reloj. Diferidos: el hueco de la `entrada` retrasada por la histéresis y el coste de la ventana sin borde inferior, con su entrada en `deferred-work.md`.

## Plan Change Log

## Review Triage Log

- Ronda 1 (lente quick sobre el diff, 2026-12-14):
  - `packages/telemetry/src/geofences.ts` — la fila `entrada` se escribe al completar la histéresis de 5 min, así que una vuelta al patio minutos antes de un arranque manual queda registrada después de `started_at + 1 s` y B acepta la salida anterior. **medium · defer**: la regla quedó cerrada por el dueño y arreglarlo cambia REQ-02; entrada en `deferred-work.md` con la alternativa del `since` de `unit_geofence_state`.
  - `packages/telemetry/src/geofences.ts:445` — el comentario de `startedAt` decía que una salida anterior es del viaje previo, contra la regla nueva. **low · patch**: corregido.
  - `packages/telemetry/src/geofences.ts:557-574` — la doc de `evaluateReturnGate` no mencionaba la ausencia vigente. **low · patch**: corregida.
  - `packages/telemetry/src/geofences.ts` — la candidata B no se acotaba por `notAfter` y podía devolver una salida posterior al hecho juzgado. **low · patch**: `AND e.origin_time <= $3` y dobles alineados.
  - `apps/api/test/api.integration.test.ts` — CIE-29/CIE-30 insertaban los hechos del viaje anterior con el `trip_id` evaluado, así que no probaban el ancla en unidad. **low · patch**: esas filas van con `trip_id` nulo.
  - `packages/telemetry/src/geofences.ts` (ramo B) — sin borde inferior recorre la historia de la unidad en los dos caminos, con la fila del viaje bloqueada. **low · defer**: entrada en `deferred-work.md`; acotarlo exige tope o índice y el ticket no cambia el esquema.

## Design Notes

La candidata B se evalúa por salida con `NOT EXISTS` de una `entrada` en `(salida.origin_time, started_at + 1 s]`. Basta con la salida más nueva de cada tipo porque una entrada posterior a la última salida prueba que la unidad ya estaba dentro al arrancar; una salida anterior tendría esa misma entrada después. El `UNION ALL` puede repetir una salida que cae en las dos ventanas: el `ORDER BY origin_time DESC LIMIT 1` elige una sola y la evidencia no cambia.

La ventana de la ausencia no lleva borde inferior a propósito: lo que la limita es la entrada intermedia, no una antigüedad. Una salida de hace días sin entrada posterior sigue probando que la unidad estaba fuera al arrancar; la entrada de un viaje cerrado no la invalida. El ancla sigue en la unidad y el límite de una geocerca activa no se toca.

El caso de integración existente que afirmaba el rechazo de los 15 minutos se conserva y se reescribe con el motivo: el ticket anterior documentó el rechazo como comportamiento temporal, este lo levanta. No se borra porque su viaje sigue probando la igualdad exacta (`REQ-03`).

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: sin errores.
- `pnpm build` -- expected: build completo.
- `pnpm --filter @geokontrol/telemetry test` -- expected: verde, con los casos de las dos ventanas.
- `pnpm --filter @geokontrol/worker test` -- expected: verde, con el caso de arranque tardío ahora cerrándose.
- `docker run -d --rm --name gktest-pg -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine` y `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` -- expected: verde salvo los fallos por reloj conocidos (`supports E02-S5 trip life cycle` antes de ~12:20 y la jornada con `now + 1 h` cerca de medianoche); la suite destruye esa base.
