---
title: 'Cierre de la revisión de la 5.3'
type: bugfix
ticket: ''
created: '2026-12-12'
status: built
baseline_revision: 'f7e30993ad1de35884550ad760e661a55262a78d'
route: 'full'
route_source: 'auto'
risk: 'medium'
review: 'quick'
review_source: 'pinned'
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/plan-5-3-correcciones-de-revision.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-geocercas-arranque-y-alertas-plan.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E05-REQ-30, E05-REQ-32, E05-REQ-33, E05-REQ-38; INV-3, INV-4

**Problem:** La tercera revisión muestra que dos reglas quedaron a medias y oscilaron: `next_stop_id` nulo es ambiguo tras relajar la llave, y el aviso nocturno cambió de criterio dos veces; la recuperación de arranques pierde las salidas que cruzan la medianoche y el aviso mudo fallido no se puede recuperar; el badge del tablero se desvía con otro supervisor; además, la migración bloquea `alerts` y el cursor, el detalle y los logs tienen grietas menores.

**Approach:** Fijar dos reglas definitivas —el final del recorrido se deriva de la evidencia y no de `NULL`; una unidad con el corralón vigente `inside` no está perdida—, alinear la recuperación con la fecha operativa del hecho y hacerla recuperable, serializarla, endurecer la migración y el cursor, y corregir badge, detalle, logs y guardas; con pruebas que observen cada regla. Después de esta pasada la historia queda congelada.

## Boundaries & Constraints

**Always:** la transición del viaje sigue siendo de E02; un punto confirmado no se revierte por un fallo de alertas (`INV-3`); el arribo no toca pedidos ni bitácora (`INV-4`); la fecha operativa es la del hecho, no la del reloj del servidor; una sola alerta activa por condición (`AD-36`).

**Never:** no cambiar el contrato del flujo ni el de la costura interna; no reimplementar el cierre (5.5) ni el ETA vivo (5.4); no volver a mover las dos reglas fijadas (corralón `inside` y terminal por evidencia); no añadir dependencias.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E05-REQ-30 | STOP_DELETED | Parada borrada con `next_stop_id` nulo y paradas pendientes | La evaluación continúa con la primera parada con pin sin entrada | Sin error |
| E05-REQ-30 | ROUTE_DONE | Todas las paradas con pin con entrada | No se reabre ninguna parada | Sin error |
| E05-REQ-33 | INSIDE_CONFIRMED | Unidad `inside` del corralón vigente con o sin permanencia confirmada | No se abre el aviso nocturno | Sin error |
| E05-REQ-38 | MIDNIGHT_EXIT | Salida a las 23:58 con el arranque fallido, revisada a las 00:05 | El trabajo la recupera con la fecha del hecho | Sin error |
| E05-REQ-32 | WARN_LOST | El aviso mudo falló al arrancar | El trabajo horario lo abre para el viaje de hoy sin alerta | Sin error |
| E05-REQ-35 | BADGE_REMOTE | Otro supervisor resuelve con el tablero abierto | El badge baja sin reconectar | Sin error |
| E05-REQ-35 | PHOTO_FAILS | La relectura de alertas falla | La lista conserva la foto previa y el badge no dice `0` | Sin error |
| E05-REQ-36 | START_DETAIL | Alerta de arranque mudo | La fila muestra la hora y la ventana | Sin error |
| E05-REQ-38 | SLOW_API | API caída con cien candidatos | Una sola corrida a la vez; sin notificaciones duplicadas | Sin error |

</frozen-after-approval>

## Code Map

- `packages/telemetry/src/geofences.ts` — `nextRoutableStop` (terminal por evidencia), `evaluateCorralon` (regla `inside`) y `advanceNextStop`.
- `apps/worker/src/daily.ts` — exclusión nocturna, `runPendingStartCheck` (fecha del hecho, lock, contador), recuperación del aviso mudo.
- `apps/worker/src/index.ts`, `start-trip-client.ts` — temporizadores, lock del trabajo y lectura del cuerpo de la costura.
- `apps/api/src/dispatch/start-trip.ts`, `apps/api/src/telemetry/routes.ts` — `onWarnError` y guarda muerta de la relectura de la alerta.
- `infra/migrations/202612110007_trip_live_next_stop_fk.sql` — las dos llaves blandas (`ON DELETE SET NULL`).
- `infra/migrations/202612110008_soft_refs_deploy_safety.sql` — `lock_timeout`, `NOT VALID`/`VALIDATE` y nombres resueltos por catálogo.
- `packages/core/src/schemas.ts` — cursor compartido entre lista y flujo.
- `apps/web/src/pages/MonitoreoPage.tsx`, `lib/telemetry-stream.ts` — badge, relectura fallida y detalle.
- `apps/api/test/api.integration.test.ts`, `apps/web/test/monitoreo.test.tsx`, `apps/worker/test/daily.test.ts` — pruebas que observan las reglas.

## Tasks & Acceptance

**Execution:**
- [x] `packages/telemetry/src/geofences.ts` — cuando `next_stop_id` es nulo, la siguiente parada es la primera con pin **sin fila `entrada`** de la unidad; si todas la tienen, el recorrido terminó — el terminal se deriva de la evidencia y una parada borrada no apaga el seguimiento.
- [x] `apps/worker/src/daily.ts` — la exclusión nocturna es `unit_geofence_state.inside` de la llave del corralón vigente, sin exigir permanencia confirmada — una unidad dentro no está perdida y la permanencia solo decide la evidencia de `KR-3.2`.
- [x] `apps/worker/src/daily.ts`, `start-trip-client.ts`, `index.ts` — la recuperación usa la fecha operativa de la salida (`origin_time`), valida el cuerpo de la costura (`started` booleano; un cuerpo ilegible lanza), corre bajo `pg_try_advisory_lock` y no se solapa consigo misma — las salidas nocturnas se recuperan y no se duplican.
- [x] `apps/worker/src/daily.ts` — recuperación del aviso mudo: para viajes de hoy `en_curso` sin `arranque:<tripId>` y sin punto válido en la ventana previa, abre el aviso con la hora del arranque — un fallo del aviso deja de ser definitivo.
- [x] `apps/api/src/dispatch/start-trip.ts`, `apps/api/src/telemetry/routes.ts` — el `onWarnError` se captura dentro de su propio try/catch y la guarda `404` muerta de la relectura de la alerta se retira — una costura nunca responde 500 con el viaje arrancado.
- [x] `infra/migrations/202612110008_soft_refs_deploy_safety.sql` (nueva; la 007 conserva el contenido ya desplegado) — resuelve los nombres de las llaves por `pg_constraint`, usa `lock_timeout`, añade `NOT VALID` y valida aparte; su `down` vuelve a la forma simple de la 007 — el despliegue no bloquea `alerts` ni depende de nombres autogenerados.
- [x] `packages/core/src/schemas.ts` — un `streamCursorSchema` compartido con `Number.isSafeInteger` (sin la cota de longitud contradictoria) para la lista y el flujo — un cursor imposible es `400` en los dos caminos.
- [x] `apps/web/src/pages/MonitoreoPage.tsx` — el badge se relee al ver un delta de resolución, una relectura fallida conserva la foto y no publica `0` sin foto; el detalle quita `routeVersion` y muestra hora esperada, tolerancia y plazo (el plazo lo escribe el backend en `detail`) — el tablero no se desvía con otro supervisor.
- [x] `apps/api/test/*`, `apps/worker/test/*`, `apps/web/test/*` — pruebas: parada borrada que continúa con la siguiente pendiente, recorrido agotado, salida de medianoche recuperada, selección de pendientes contra PostgreSQL con señuelo, aviso mudo recuperado, badge con `counts.activa` mayor que la lista, relectura fallida que conserva la foto, detalle de arranque y lock del trabajo.

**Acceptance Criteria:**
- E05-REQ-30: WHEN se borra la parada proyectada, the system shall continuar con la primera parada con pin sin entrada.
- E05-REQ-30: WHEN todas las paradas con pin tienen entrada, the system shall no evaluar ninguna más.
- E05-REQ-33: WHEN la unidad está `inside` del corralón vigente, the system shall no abrir el aviso nocturno.
- E05-REQ-38: WHEN una salida cruzó la medianoche, the system shall recuperar el arranque con la fecha del hecho.
- E05-REQ-32: WHEN el aviso mudo falló, the system shall abrirlo en el siguiente chequeo para el viaje de hoy.
- E05-REQ-35: WHEN otro supervisor resuelve, the system shall bajar el badge sin reconectar.
- E05-REQ-35: WHEN la relectura falla, the system shall conservar la lista y no mostrar `0`.
- E05-REQ-36: WHEN la alerta es de arranque mudo, the system shall mostrar su hora y ventana.
- E05-REQ-38: WHEN la API no responde, the system shall correr una sola recuperación a la vez.

## Implementation Notes

- **Terminal por evidencia (E05-REQ-30).** `nextStopFromProjection` decide la siguiente parada cuando la fila viva existe: con `next_stop_id` no nulo se conserva la regla anterior —el id solo avanza y un id sin pin o fuera del plan no se adivina—, y con `NULL` la siguiente es la primera parada con pin **sin fila `entrada`** de la unidad (`loadVisitedStopIds`). El recorrido solo termina cuando todas la tienen; así una cancelación que deja la proyección sin parada no apaga el seguimiento y un `NULL` no reabre una parada ya visitada. Sin fila viva se mantiene la primera con pin: el viaje aún no tiene evidencia de evaluación.
- **Aviso nocturno (E05-REQ-33).** La exclusión es `unit_geofence_state.inside` de la llave `corralon:<corralón vigente>`: una unidad dentro no está perdida. La permanencia confirmada —dos puntos y cinco minutos— sigue siendo la evidencia de `KR-3.2`, pero ya no decide este aviso. La llave se resuelve con el `id` del corralón vigente, así que un id viejo de un corralón recreado no silencia la noche.
- **Recuperación del arranque (E05-REQ-38).** La fecha operativa sale de `e.origin_time` (`t.operational_date = (e.origin_time AT TIME ZONE tz)::date`), igual que `startTripByUnit`, y la salida se acota a las últimas 24 h para no arrancar viajes viejos que quedaron `asignado`. Corre bajo `pg_try_advisory_lock(PENDING_START_ADVISORY_LOCK_KEY)` en un cliente dedicado, así que dos corridas —el temporizador anterior y el nuevo, o dos procesos— no se solapan; la segunda devuelve `skipped: true`. El notificador valida el cuerpo de la costura: `started` debe ser booleano y un cuerpo ilegible lanza, para contarlo como fallo y reintentarlo en vez de darlo por perdido.
- **Aviso mudo recuperable (E05-REQ-32).** `runMuteStartCheck` es un trabajo horario propio (con su propio `pg_try_advisory_lock`) que abre `arranque_sin_telemetria` para viajes `en_curso` con un arranque de las últimas 24 h, sin ninguna fila `arranque:<tripId>` y sin punto válido en `[started_at − 30 min, started_at]`; la hora del aviso es la del arranque. La ventana es sobre el hecho y **no** por fecha operativa: un arranque manual después de la medianoche de un viaje fechado el día anterior también se recupera. La llave y la comprobación previa evitan el duplicado.
- **Costura (E05-REQ-32).** El reporte de `onWarnError` va en su propio `try/catch`: un logger que revienta tampoco convierte en `500` una costura con el viaje arrancado. La guarda `404` retirada es la de la relectura de la alerta recién resuelta en `apps/api/src/telemetry/routes.ts`, que era inalcanzable después de `resolveAlertManually`; no había ninguna guarda `404` en `trip-routes.ts` (la ruta interna responde `200` con `trip: null` cuando no arranca).
- **Migración segura.** El archivo `202612110007` se queda con el contenido ya publicado en `07b1282` —las dos llaves a `ON DELETE SET NULL`, sin tocar el nombre—, porque un entorno que ya lo aplicó no vuelve a ejecutarlo. El endurecimiento va en una migración nueva, `202612110008_soft_refs_deploy_safety.sql`: la llave se localiza por `pg_constraint` (columna + `contype = 'f'`), se reemplaza por una de nombre fijo con `ON DELETE SET NULL NOT VALID`, se valida aparte con `VALIDATE CONSTRAINT` y todo corre con `SET lock_timeout = '5s'`/`RESET`. Su `down` vuelve a la forma simple de la 007 con `to_regclass` para tolerar una base sin tablas. La prueba de catálogo de la suite real compara `pg_get_constraintdef(c.oid)` y exige `ON DELETE SET NULL` en las llaves de `trip_live` y `alerts`.
- **Cursor compartido.** `StreamCursorSchema` (regex + `Number.isSafeInteger`, sin cota de longitud) lo usan `TelemetryStreamQuerySchema` y `AlertListQuerySchema`, y la cabecera `Last-Event-ID` lo revalida con el mismo esquema. Un cursor fuera de rango seguro es `400` en la lista, en el query del flujo y en la cabecera.
- **Tablero (E05-REQ-35, E05-REQ-36).** Un delta de resolución con `seq` nuevo relee `GET /telemetry/alerts`, así que el badge baja sin reconectar cuando otro supervisor resuelve. Una relectura fallida no toca `serverAlerts` ni `alertCount`: la foto y el número anterior siguen publicados y el badge no cae a `0` por un error de red. El detalle del corredor ya no pinta `routeVersion`; el del corralón pinta hora esperada, tolerancia y plazo (`detail.deadlineAt`, que escribe `runCorralonCheck`); el del arranque pinta hora y ventana.

## Plan Change Log

- 2026-12-12 — Implementación de la pasada. La migración `202612110007` conserva el contenido publicado en `07b1282` y el endurecimiento vive en la nueva `202612110008_soft_refs_deploy_safety.sql`; las dos entran en `MIGRATION_FILES` y en la lista de versiones de la guarda. El cursor compartido se exporta como `StreamCursorSchema` (convención PascalCase del archivo). La recuperación del aviso mudo vive en `runMuteStartCheck`, con temporizador propio en `index.ts`, para no mezclar su idempotencia con la recuperación de arranques. El trabajo de arranques pendientes devuelve `skipped` (lock tomado) y `skippedTrips` (2xx sin arranque) para no confundir las dos causas.
- 2026-12-12 — `conclude-cancellation` conserva su guarda `404` propia: no era la guarda muerta que pedía el plan y su retiro pertenece a E02.

## Review Triage Log

- 2026-12-12 — lente `quick` (1 pase). Conteo: high 0 · medium 2 · low 2 · false 0 · maybe-false 0.

| # | Hallazgo | Veredicto | Ruta | Evidencia |
|---|---|---|---|---|
| 1 | La migración endurecida conserva la versión `202612110007` que ya existe en `07b1282`: una base que la aplicó no recibe los nombres por catálogo ni `NOT VALID`/`VALIDATE`, y la verificación de arranque tampoco lo nota | medium | patch | Real: `db.ts` deriva la versión del prefijo y `deploy.sh` corre `dbmate up`; el archivo viejo existe en la base del diff. Se restaura `007` tal como se publicó y el endurecimiento pasa a `202612110008`, que corre en ambas |
| 2 | La recuperación del aviso mudo filtra por `operational_date` de `started_at`: un arranque manual después de la medianoche de un viaje del día anterior queda fuera y el aviso perdido sigue siendo definitivo | medium | patch | Real: `departTrip` fija `started_at` sin tocar `operational_date`, y `trip-routes.ts` ya evita la búsqueda por fecha para no perder la salida. Se acota por una ventana de 24 h sobre `started_at` y la llave `arranque:<tripId>` sigue evitando duplicados |
| 3 | La prueba unitaria de STOP_DELETED no modela la parada borrada: solo siembra la entrada de la primera y el arreglo no incluye la tercera pendiente | low | patch | Real: el caso real con secuencias 1 y 3 está solo en la suite de PostgreSQL, que se salta sin `TEST_DATABASE_URL`. Se corrige el fixture para que observe la regla sin base |
| 4 | El plan quedó desalineado: el Code Map nombra el archivo viejo, la tarea atribuye el cambio a `trip-routes.ts` (que no se tocó) y las notas citan `confdeltype` cuando la prueba compara el texto de la definición | low | patch | Real en `plan-5-3-cierre-de-revision.md`; se corrigen las tres referencias |


## Design Notes

- **Dos reglas congeladas.** (1) El final del recorrido se decide por la evidencia: una parada con pin sin fila `entrada` sigue pendiente, aunque `next_stop_id` sea nulo por una cancelación. (2) Una unidad con el estado `inside` del corralón vigente no está perdida; la permanencia confirmada solo decide si hay `entrada` para `KR-3.2`. No se vuelven a mover.
- **Fecha del hecho.** La recuperación de arranques usa la fecha operativa de `origin_time`, igual que `startTripByUnit`; el reloj del trabajo solo decide cuándo mirar, no qué fecha.
- **Aviso recuperable.** El aviso mudo se abre por hechos deterministas (hora de arranque y puntos previos), así que un trabajo puede abrirlo tarde sin inventar nada; la llave `arranque:<tripId>` evita el duplicado.
- **Migración segura.** `lock_timeout` corto, `NOT VALID` y `VALIDATE` fuera de la ventana, y los nombres de las llaves resueltos por catálogo: el despliegue no debe poder bloquear la ingesta.

## Verification

**Commands:**
- `pnpm --filter @geokontrol/telemetry test` — esperado: terminal por evidencia y reglas en verde.
- `pnpm --filter @geokontrol/api test` con `TEST_DATABASE_URL` — esperado: parada borrada, salida de medianoche, selección de pendientes y migración.
- `pnpm --filter @geokontrol/worker test` — esperado: aviso nocturno, recuperación y lock.
- `pnpm --filter @geokontrol/web test` — esperado: badge, relectura y detalle.
- `pnpm -r typecheck` y `pnpm build` — esperado: sin errores.

**Manual checks (if no CLI):**
- Cancelar un pedido de una parada intermedia: el viaje sigue evaluando las paradas restantes. Una unidad dentro del corralón no recibe el aviso nocturno. Con la API caída al salir a las 23:58, el chequeo de la madrugada arranca el viaje.
