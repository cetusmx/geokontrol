---
title: 'Correcciones de la revisión de la 5.3'
type: bugfix
ticket: ''
created: '2026-12-12'
status: built
baseline_revision: '013c3581e0c0f3d419a83aae7fe00524ee3ef87a'
route: 'full'
route_source: 'auto'
risk: 'medium'
review: 'quick'
review_source: 'pinned'
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-geocercas-arranque-y-alertas-plan.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E05-REQ-30, E05-REQ-32, E05-REQ-33, E05-REQ-34, E05-REQ-38; INV-3, INV-4

**Problem:** La revisión de la 5.3 encontró dos bloqueantes —cancelar un viaje `en_curso` falla por la llave de `trip_live`, y el arranque por telemetría se pierde si la costura falla— y una serie de grietas: el aviso de arranque puede tumbar la ruta interna, el `next_stop` retrocede, abrir una alerta bloquea el contador de más, resolver consume `seq` al rechazar, el aviso nocturno excluye por un estado sin confirmar, la lista acepta un cursor imposible y el tablero no usa la lectura de alertas ni muestra el detalle.

**Approach:** Corregir la llave foránea con una migración, recuperar los arranques pendientes en el trabajo horario del worker, acotar las escrituras del camino caliente (contador, `next_stop`, salida de corredor anclada a la estancia), ajustar el aviso nocturno y validar el cursor; en la web, reconciliar la lista con la API, purgar resoluciones y mostrar el detalle de cada alerta.

## Boundaries & Constraints

**Always:** la transición del viaje sigue siendo de E02 (`startTripByUnit`); un punto confirmado no se revierte por un fallo de la capa de alertas (`INV-3`); el arribo no toca pedidos ni bitácora (`INV-4`); una sola alerta activa por condición (`AD-36`); el `seq` solo se consume cuando una proyección cambia (`AD-32`).

**Never:** no reimplementar el cierre (5.5) ni el ETA vivo (5.4); no cambiar el contrato del flujo; no tocar la ventana inclusiva del aviso mudo (decisión del dueño); no cambiar la semántica de ancho del corredor sin el arquitecto.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E05-REQ-30 | STOP_DELETED | Cancelación de un viaje `en_curso` que borra la parada de `next_stop_id` | La transición de E02 completa; `next_stop_id` queda nulo | Sin error |
| E05-REQ-38 | START_LOST | Falla la llamada de arranque tras registrar la salida | El trabajo horario arranca el viaje pendiente dentro de la compuerta | Sin error |
| E05-REQ-32 | WARN_FAILS | El aviso de arranque falla en la ruta interna | La respuesta refleja el arranque de E02, no el aviso | Sin `500` |
| E05-REQ-30 | NEXT_STOP_ODD | `next_stop_id` apunta a una parada sin pin o ya pasada | Se toma la siguiente parada con pin por secuencia; sin fila viva, la primera | Sin error |
| E05-REQ-34 | ALERT_REPEAT | Punto fuera con la alerta ya activa | No se toma `seq` ni se escribe nada | Sin error |
| E05-REQ-37 | RESOLVE_REJECTED | Resolver una alerta inexistente o cerrada | `404`/`409` sin consumir `seq` | Sin error |
| E05-REQ-33 | NIGHT_STATE | Un solo punto dentro y silencio; corralón recreado | El aviso nocturno no se suprime por una estancia sin confirmar ni por un `id` viejo | Sin error |
| E05-REQ-35 | BAD_CURSOR | `since` no entero seguro | `400 VALIDATION_ERROR` | Sin `500` |
| E05-REQ-35 | LIST_DRIFT | Delta perdido o reconexión | La lista se reconcilia con `GET /telemetry/alerts` al montar | Sin error |
| E05-REQ-36 | DECIDE_BLIND | Alerta de corredor, demora o corralón | La fila muestra el detalle que sustenta la decisión | Sin error |

</frozen-after-approval>

## Code Map

- `infra/migrations/202612110003_telemetry_live.sql:50-60` — `trip_live.next_stop_id` sin `ON DELETE`; la nueva migración `202612110007` altera la llave.
- `apps/api/src/dispatch/trips.ts` (conclusión de cancelación) — borra `trip_stops`; la referencia de `trip_live` queda nula con la llave nueva.
- `apps/api/src/dispatch/start-trip.ts:240-252,267-312` — `startTripAndWarn` y `warnIfStartWasMute`; el `try/catch` vive en el handler de `depart`, no en el helper.
- `apps/worker/src/daily.ts:105-164`, `start-trip-client.ts` — trabajo horario y notificador HTTP del worker: aquí entra la recuperación de arranques.
- `packages/telemetry/src/geofences.ts:340-350` (compuerta), `:390-400` (corredor), `:580-590` (parada) — anclaje de la salida, fallback de la parada y compuerta del arranque.
- `packages/telemetry/src/alerts.ts:41-56,152-183` — apertura y resolución manual; el `seq` se toma antes de decidir.
- `apps/api/src/telemetry/live-queries.ts:252-292` — lista paginada; el cursor `since` se valida en `packages/core/src/schemas.ts` (`AlertListQuerySchema`) y `routes.ts:473-495` solo lo pasa a la consulta.
- `apps/web/src/lib/api.ts:599-613`, `lib/telemetry-stream.ts`, `pages/MonitoreoPage.tsx:263-275,412-448` — cliente sin uso, override de resoluciones y fila de alerta.
- `apps/api/test/api.integration.test.ts` (geocercas), `apps/api/test/dispatch-trips.test.ts` (dobles de E02), `apps/worker/test/daily.test.ts` — pruebas a ampliar.

## Tasks & Acceptance

**Execution:**
- [x] `infra/migrations/202612110007_trip_live_next_stop_fk.sql` — reemplaza la llave de `trip_live.next_stop_id` por `ON DELETE SET NULL`, con `down` — cancelar un viaje en curso deja de fallar.
- [x] `apps/worker/src/daily.ts`, `start-trip-client.ts` — recuperación de arranques pendientes en el trabajo horario: viaje `asignado`, fecha operativa de hoy, `started_at` nulo y salida de corralón registrada dentro de la compuerta de 60 min → `startTripAndWarn` por el notificador; idempotente — `E05-REQ-38` no se pierde si la costura falló.
- [x] `apps/api/src/dispatch/start-trip.ts` — el fallo de `warnIfStartWasMute` se captura dentro de `startTripAndWarn` y no cambia el resultado de E02 — la ruta interna no responde 500 con el viaje ya arrancado.
- [x] `packages/telemetry/src/geofences.ts` — la `salida` de corredor se ancla a `since` (inicio de la estancia fuera), no al punto: dos evaluaciones concurrentes escriben la misma fila; el fallback de `next_stop_id` solo aplica sin fila viva y, si el id no es ruteable, se toma la siguiente por secuencia.
- [x] `packages/telemetry/src/alerts.ts` — `openAlert` comprueba la activa antes de tomar `seq`; la resolución manual lee el estado antes de numerar, de modo que `404` y `409` no consumen número.
- [x] `packages/core/src/schemas.ts` — `since` acotado a un entero seguro (≤ 18 dígitos) con `400 VALIDATION_ERROR`; `apps/api/src/telemetry/routes.ts` y `live-queries.ts` solo lo consumen.
- [x] `apps/worker/src/daily.ts` — la exclusión por estancia abierta exige `evidence_count >= 2` y usa la llave del corralón vigente, no el prefijo — un solo punto dentro no silencia el aviso ni lo hace un `id` viejo.
- [x] `apps/web/src/pages/MonitoreoPage.tsx`, `lib/api.ts`, `lib/telemetry-stream.ts` — reconciliar la lista con `GET /telemetry/alerts` al montar y al reconectar, purgar el override de resueltas cuando la fila sale del flujo, mostrar el `detail` por tipo y unificar los contadores — el tablero deja de derivar y la decisión tiene contexto.
- [x] `apps/api/test/api.integration.test.ts`, `apps/api/test/dispatch-trips.test.ts`, `apps/worker/test/daily.test.ts` — pruebas del 404/409 sin `seq`, del cursor inválido, de la cancelación con parada referenciada, del aviso de arranque en `depart` (con y sin punto válido), de la recuperación del arranque y de `runCorralonCheck` contra PostgreSQL real.

**Acceptance Criteria:**
- E05-REQ-30: WHEN se cancela un viaje `en_curso` cuya parada está referenciada por `trip_live`, the system shall completar la transición y dejar `next_stop_id` nulo.
- E05-REQ-38: WHEN un viaje asignado tiene salida de corralón registrada sin arranque, the system shall arrancarlo en el siguiente chequeo dentro de la compuerta.
- E05-REQ-32: WHEN el aviso de arranque falla, the system shall devolver el resultado de E02 sin `500`.
- E05-REQ-30: WHEN `next_stop_id` no es una parada con pin vigente, the system shall no retroceder a una parada anterior.
- E05-REQ-34: WHEN la condición ya tiene alerta activa, the system shall no consumir `seq`.
- E05-REQ-37: WHEN la alerta no existe o ya está cerrada, the system shall responder `404`/`409` sin mover el cursor.
- E05-REQ-33: WHEN solo hay un punto dentro o el corralón se recreó, the system shall no suprimir el aviso nocturno por ese estado.
- E05-REQ-35: WHEN `since` no es un entero seguro, the system shall responder `400`.
- E05-REQ-35: WHEN el tablero abre, the system shall reconciliar la lista de alertas con la lectura del backend.
- E05-REQ-36: WHEN el supervisor ve una alerta, the system shall mostrar el detalle que sustenta su decisión.

## Implementation Notes

- **Llave blanda (E05-REQ-30).** `202612110007_trip_live_next_stop_fk.sql` relaja las dos referencias a paradas que E02 puede borrar: `trip_live.next_stop_id` y `alerts.trip_stop_id`, ambas a `ON DELETE SET NULL`. El `down` usa `ALTER TABLE IF EXISTS` porque la suite de PostgreSQL aplica los `down` en orden inverso sobre una base vacía. La prueba real reproduce el bloqueante con las dos filas: `conclude-cancellation` sobre un viaje `en_curso` con `trip_live` y una `demora` apuntando a la parada que se retira; antes era violación de llave foránea y ahora la transición completa, la proyección queda sin parada y la alerta conserva su decisión sin referencia.
- **Recuperación del arranque (E05-REQ-38).** `runPendingStartCheck` vive en `apps/worker/src/daily.ts` y corre cada hora desde `index.ts`, con el mismo notificador del barrido. La consulta usa `JOIN LATERAL` sobre las salidas del corralón **de ese viaje** (`g.trip_id = t.id`) dentro de la compuerta (`planned_departure_at - 60 min`), filtra `status = 'asignado'`, `started_at IS NULL` y la fecha operativa de hoy en `APP_TIMEZONE`: una salida anterior al viaje o de un viaje cancelado no lo arranca. El notificador devuelve `{ started }` de la respuesta de E02; solo `started: true` cuenta como recuperado y el resto se registra como `telemetry_pending_start_skipped`.
- **Aviso que no tumba el arranque (E05-REQ-32).** `startTripAndWarn` captura el fallo de `warnIfStartWasMute` con un `onWarnError` opcional; la ruta interna y el push lo registran en su `request.log`. El handler de `depart` conserva su propio `try/catch` con el viaje conocido (hallazgo #8 de la 5.3).
- **Camino caliente (E05-REQ-28, E05-REQ-34).** `openAlert` comprueba la llave activa antes de `nextSeq`, y `resolveAlertManually` lee el estado antes de numerar: `404` y `409` no mueven el cursor. La carrera entre dos aperturas o dos resoluciones puede dejar un hueco de `seq`, inocuo para un lector que pide `seq > cursor` (AD-32). La salida de corredor sigue anclada al punto que la cruza: dos evaluaciones concurrentes del mismo punto escriben una sola fila por la llave de evidencia, y la carrera entre puntos distintos necesita serialización por unidad, diferida.
- **Parada siguiente (E05-REQ-30).** `nextRoutableStop` solo arranca en la primera parada con pin cuando no hay fila viva; con fila, un id sin pin se resuelve a la siguiente por secuencia y un id fuera del plan no se adivina —nunca se retrocede.
- **Cursor (E05-REQ-35).** `AlertListQuerySchema.since` exige un entero seguro de hasta 18 dígitos; el resto responde `400 VALIDATION_ERROR` por el manejador de Zod de `app.ts`. La lectura del flujo (`TelemetryStreamQuerySchema`) no se tocó.
- **Aviso nocturno (E05-REQ-33).** La exclusión por estancia se apoya en la `entrada` de esa estancia: la fila de `unit_geofence_state` del corralón vigente, dentro, con un `geofence_events` de `entrada` del mismo `unit_id` y llave con `origin_time >= since`. Esa evidencia solo existe cuando se cumplieron los dos puntos y los cinco minutos; un `evidence_count` suelto no prueba la permanencia y un id de corralón viejo no silencia la noche.
- **Tablero (E05-REQ-35, E05-REQ-36).** La página lee `GET /telemetry/alerts` al montar y cuando el flujo se cae o vuelve, y mezcla esa foto con los deltas (`reconcileAlerts`); la base de la mezcla solo aporta activas, así que una fila cerrada que quedó en la foto no reaparece. El override de una resolución se conserva mientras la foto o el flujo sigan mostrando la alerta activa, y resolver quita la fila de la foto local y descuenta el conteo. El detalle por tipo sale de `alerts.detail` (corredor: distancia y ancho; demora: ETA y minutos; corralón: hora sin segundos y tolerancia; arranque: hora y ventana); un tipo sin forma propia no muestra detalle. El badge usa el `counts.activa` del backend sin quedar por debajo de la lista visible.
- **Pruebas.** `runCorralonCheck` contra PostgreSQL real vive en `apps/api/test/api.integration.test.ts`, que importa `apps/worker/src/daily.ts` para reutilizar la suite que ya aplica migraciones arriba y abajo; allí también se cubren la cancelación con parada referenciada y el chequeo nocturno idempotente, incluida la llave de un corralón viejo. Los dobles cubren el 404/409 sin `seq`, el cursor inseguro, el aviso en `depart` con y sin punto válido, la costura que no devuelve `500` con el aviso roto y la recuperación de arranques.

## Plan Change Log

- 2026-12-12 — `start-trip-client.ts` no requirió cambios funcionales: la recuperación reutiliza el notificador existente y solo se amplió su comentario para documentar el reintento horario.
- 2026-12-12 — `runPendingStartCheck` se ejecuta en su propio temporizador horario (`index.ts`) en vez de dentro de `runCorralonCheck`: el aviso nocturno corre bajo `pg_try_advisory_lock` y la recuperación de arranques no necesita el bloqueo.
- 2026-12-12 — Revisión de la implementación: la llave blanda cubre también `alerts.trip_stop_id`; la salida de corredor vuelve a anclarse al punto (la carrera entre evaluaciones concurrentes necesita serialización por unidad, diferida); la recuperación exige `g.trip_id = t.id` y cuenta solo `started: true`; la exclusión nocturna usa la `entrada` de la estancia en vez de `evidence_count >= 2`; el badge del tablero usa `counts.activa` y el detalle ya no inventa texto genérico.

## Review Triage Log

- 2026-12-12 — lente `quick` (1 pase). Conteo: high 1 · medium 5 · low 5 · false 0 · maybe-false 0.

| # | Hallazgo | Veredicto | Ruta | Evidencia |
|---|---|---|---|---|
| 1 | El bloqueante quedó a medias: `alerts.trip_stop_id` sigue con `NO ACTION` y una `demora` de la parada que se borra vuelve a romper la cancelación | high | patch | Real: `202612110004:66` declara la llave sin `ON DELETE` y `geofences.ts` la escribe para cada demora; `trips.ts` borra la parada en cancelación y replan. La migración 007 la relaja igual que `next_stop_id`, y la prueba lo cubre con una demora real |
| 2 | Anclar la salida de corredor a `since` es un no-op: con `wasInside` verdadero, `since` es la hora del propio punto | medium | patch | Real: `continuing` es falso cuando vino de dentro, así que el evento queda con la hora del punto, igual que antes. Se revierte el cambio y su prueba; la carrera entre dos evaluaciones queda diferida porque necesita serialización por unidad |
| 3 | La recuperación de arranques correlaciona la salida solo por unidad: una salida anterior al alta del viaje o de un viaje cancelado puede arrancarlo | medium | patch | Real: el `JOIN LATERAL` usa `g.unit_id = t.unit_id` sin `g.trip_id = t.id`; `startTripByUnit` no revisa `planned_departure_at`. Se exige que la salida pertenezca al viaje |
| 4 | La recuperación cuenta cualquier 2xx como arranque y no distingue «no encontró el viaje» | medium | patch | Real: el notificador responde 200 con `started: false` cuando la fecha operativa no coincide; el contador sube y el viaje sigue asignado. Se cuenta solo `started: true` y se registra el resto |
| 5 | La exclusión nocturna por `evidence_count >= 2` no exige los cinco minutos: una estancia sin `entrada` suprime el aviso igual | medium | patch | Real: la entrada se escribe con dos puntos **y** cinco minutos (`geofences.ts`), y la consulta del aviso solo mira el contador. Se exige una fila `entrada` posterior al inicio de la estancia |
| 6 | Resolver una alerta que solo vino de la lectura del backend la deja reaparecer: el override se purga al no estar en el flujo | high | patch | Real: las alertas de la foto no están en `stream.alerts`, el efecto de purga las borra y la fila vuelve desde `serverAlerts`; el segundo clic da 409. Se conserva el override hasta que la foto deje de traerla y se retira de la foto al resolver |
| 7 | El tablero ignora `counts.activa` y topa en 500 | low | patch | Real: la API ya calcula el conteo sobre todas las activas y la pantalla usa `alerts.length`; se usa el conteo del backend para la insignia |
| 8 | El detalle del corralón muestra `20:00:00` | low | patch | Real: `daily.ts` guarda `corralon_expected_arrival::text` con segundos y la fila lo imprime tal cual; se recorta a `HH:MM` |
| 9 | El detalle genérico filtra claves internas (`routeVersion: 2`) al tablero | low | patch | Real: `genericAlertDetail` imprime `clave: valor`, contra el vocabulario operativo de `EXPERIENCE.md`. El fallback deja de mostrarse |
| 10 | El cambio de proyección por `ON DELETE SET NULL` no toma `seq` | low | — | Real, pero el viaje cancelado sale del conjunto activo que filtra `loadTrips`; un `seq` no cambiaría lo que el flujo emite. Es la limitación conocida de remociones, diferida a la 5.4/5.5 |
| 11 | Tres pruebas quedaron con la línea de apertura fundida con el cuerpo | low | patch | Real: edición de espacios en `geofences.test.ts`; se restaura la forma original |
| 12 | El plan atribuye el cambio del cursor a `routes.ts` y `live-queries.ts`, que no se tocaron | low | patch | Real: el cambio vive en `packages/core/src/schemas.ts`; se corrigen la tarea y el Code Map |


## Design Notes

- **Llave de la proyección.** `next_stop_id` y `trip_stop_id` son referencias blandas: el cierre y la cancelación de E02 pueden borrar la parada, así que `ON DELETE SET NULL` conserva la proyección y la alerta sin bloquear la transición.
- **Recuperación del arranque.** La salida de corralón ya quedó como evidencia en `geofence_events` de ese viaje; el trabajo horario la usa como intención pendiente (viaje `asignado`, `started_at` nulo, salida dentro de la compuerta de 60 min) y llama al mismo notificador del barrido, contando solo lo que E02 confirma. Es idempotente porque `startTripByUnit` lo es.
- **Camino caliente.** Abrir una alerta deja de tomar el contador cuando ya hay una activa. La salida de corredor queda anclada al punto que cruza; la carrera entre dos evaluaciones concurrentes de puntos distintos necesita serialización por unidad y queda diferida.
- **Aviso nocturno.** La unidad solo se excluye si la estancia tiene su `entrada` —dos puntos y cinco minutos— sobre el corralón vigente y posterior al inicio de la estancia; estar dentro por un punto no cuenta como noche registrada.
- **Tablero.** La lista se reconcilia al montar con la lectura paginada (el cliente ya existía), la base de la mezcla solo aporta activas y el override de resueltas se conserva mientras la foto o el flujo sigan mostrando la alerta; el detalle por tipo viene de `alerts.detail`.

## Verification

**Commands:**
- `pnpm --filter @geokontrol/telemetry test` — esperado: alertas, geocercas y anclajes en verde.
- `pnpm --filter @geokontrol/api test` con `TEST_DATABASE_URL` — esperado: cancelación, cursor, arranque manual, recuperación y corralón real.
- `pnpm --filter @geokontrol/worker test` — esperado: aviso nocturno y recuperación de arranques.
- `pnpm --filter @geokontrol/web test` — esperado: reconciliación, detalle y contadores.
- `pnpm -r typecheck` y `pnpm build` — esperado: sin errores.

**Manual checks (if no CLI):**
- Cancelar un viaje en curso después de que la unidad entró a una parada deja el viaje cancelado y la proyección sin parada. Con la API caída durante una salida, el siguiente chequeo del worker arranca el viaje. El tablero muestra el detalle de cada alerta y el conteo coincide con el backend al reconectar.
