---
title: 'Cierre del viaje y veredicto de continuidad'
type: feature
ticket: '5'
created: '2026-12-13'
status: built
baseline_revision: '74f40f56f288f5b50efdc9681635c5a775f70575'
route: 'full'
route_source: 'auto'
risk: 'high'
review: 'quick'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml'
  - '_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E05-REQ-47, E05-REQ-48, E05-REQ-49, E05-REQ-50, E05-REQ-51, E05-REQ-52, E05-REQ-53, E05-REQ-54, E05-REQ-55, E05-REQ-56, E05-REQ-57, E05-REQ-58, E05-REQ-59, E05-REQ-60; INV-5, INV-6, INV-9, INV-15; OKR-1, OKR-3

**Problem:** El viaje nunca se cierra: no existen `closed_by`, `close_source` ni `trip_verdicts`, la entrada sostenida al corralón no dispara el cierre, y la jornada muestra el veredicto nulo aunque la telemetría ya alcanza para juzgar.

**Approach:** Crear el veredicto y las columnas de cierre; implementar una sola `closeTrip` que sirve al cierre manual (endpoint del supervisor con bitácora) y al automático (señal después del commit desde el ingestor, sin autor y sin bitácora); calcular la cobertura por celdas de 10 minutos con puntos preferidos, guardar umbral y versión, recalcular con telemetría atrasada y congelar al vencer la ventana; abrir `cierre_sugerido`, `viaje_sin_cerrar` y `envios_abiertos`, excluir cancelados y exclusiones con motivo; y mostrar el veredicto y las acciones en las pantallas. La compuerta es `planned_return_at − max(30 min, 10 % de la duración)`: la entrada a 50 minutos del regreso en un viaje de 2 h abre `cierre_sugerido` y no cierra (decisión del 2026-12-13; el PO corrige la fila de la historia que decía lo contrario). La exclusión manual tiene su propio endpoint (`POST /dispatch/trips/:id/exclude`, supervisor, motivo obligatorio).

## Boundaries & Constraints

**Always:** INV-5 el cierre registra quién y cuándo —nadie es válido solo si el rastro está en `geofence_events`—; INV-6 un punto atrasado recalcula el veredicto sin reabrir el viaje ni cortar la ingesta; INV-9 toda métrica sin evidencia se marca incompleta y conserva el umbral con el que se calculó; INV-15 todo queda en el despliegue. Una sola función escribe el cierre (`AD-37`) y una sola regla versionada calcula el veredicto (`AD-38`).

**Never:** sin reabrir un viaje cerrado; sin tocar `trip_stops.eta_at` ni la ruta planeada; sin bitácora en el cierre automático (`dispatch_events.author_id` es obligatorio); sin estado `pendiente`; sin recalcular un veredicto congelado o excluido; sin que un fallo del cierre automático revierta el punto que lo disparó; sin reimplementar la cancelación ni el arranque de E02.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E05-REQ-47 | ONE_WRITER | Cierre manual y automático del mismo viaje | Una sola función; `close_source` distingue el disparador | Sin error |
| E05-REQ-48 | MANUAL | Supervisor cierra con motivo | `closed_at`, `closed_by` y `trip_closed` con el motivo | Sin error |
| E05-REQ-49 | NOT_CLOSABLE | Cierre de un viaje `asignado`; de uno `cerrado` | `409 TRIP_NOT_CLOSABLE`; `409 TRIP_ALREADY_CLOSED` | Viaje intacto |
| E05-REQ-50 | BAD_TIME | `closedAt` antes de `started_at` o futuro | `400 VALIDATION_ERROR` con `fields.closedAt` | Sin error |
| E05-REQ-51 | AUTO | Dos puntos en el corralón a 5 min, dentro de la compuerta | Viaje `cerrado` sin endpoint y sin bitácora | El punto queda confirmado aunque el cierre falle |
| E05-REQ-52 | FACT_TIME | Cierre automático | `closed_at` = hora del punto que completó la evidencia; `closed_by` nulo | Sin error |
| E05-REQ-53 | GATE | Entrada 40 min antes del regreso en un viaje de 2 h; entrada en la compuerta o después | `cierre_sugerido` y sigue `en_curso`; luego cierra | Sin error |
| E05-REQ-54 | NO_RETURN | Regreso + 2 h con sugerencia activa; sin ella; regreso planeado nulo | No abre; sin sugerencia, sí; sin regreso no se evalúa | Sin error |
| E05-REQ-55 | OPEN_ORDERS | Cierre con una entrega sin evidencia | `envios_abiertos` con paradas y pedidos, y el viaje cierra | Sin error |
| E05-REQ-56 | VERDICT | 80 % de celdas; sin ruta; `started_at = closed_at` | `completo` con umbral y versión; `incompleto` sin ruta o con cero celdas | Sin error |
| E05-REQ-57 | EXCLUDE | Viaje cancelado; exclusión manual de uno `cerrado` | `excluido` con razón `cancelado` y autor nulo; luego con autor y motivo | `409` si no es excluible |
| E05-REQ-58 | LATE_RECALC | Cerrado el viernes al 70 %; puntos el lunes | Cambia a `completo` dentro de las 72 h; solo puntos dentro del viaje | Sin error |
| E05-REQ-59 | FREEZE | Vencida la ventana llegan puntos | El veredicto no cambia y `frozen_at` queda escrito | Sin error |
| E05-REQ-60 | INCOMPLETE | Métrica sobre un viaje sin veredicto | Aparece sin juzgar; incompleta si se calcula sin evidencia | Sin error |
| INV-6 | LATE_CLOSED | Punto atrasado de un viaje cerrado | Entra a la historia, no reabre, recalcula si no está congelado | Sin error |
| INV-5 | AUTO_TRACE | Cierre automático | El rastro es `geofence_events`; no hay bitácora | Sin error |

</frozen-after-approval>

## Code Map

- `infra/migrations/202612090003_dispatch_trips.sql:2-34` — `trips` con `closed_at` y sin `closed_by`/`close_source`. `202612090002:39-50` — `dispatch_events.author_id` obligatorio.
- `infra/migrations/202612110006_telemetry_settings.sql:10-17` — cuatro parámetros; faltan `verdict_min_coverage` y `verdict_reconciliation_hours`. `202612110009` es la última versión: la nueva es `010` (el contrato dice `005`; desvío registrado).
- `apps/api/src/dispatch/trips.ts:2572-3050` — `departTrip`, `startTripByUnit`, `cancelTrip`, `concludeCancellation`; `:1400` — `insertDispatchEvent`; `:1143-1279` — `loadTripDetail`.
- `apps/api/src/dispatch/trip-routes.ts:262-342` — `depart`, `cancel`, `conclude-cancellation`; las rutas nuevas van junto a ellas y `board` es solo la inserción posterior.
- `apps/api/src/telemetry/routes.ts:440-483` — push con señal de arranque post-commit; `:566-616` — jornada, track y vivo.
- `packages/telemetry/src/geofences.ts:260-351` — `evaluateCorralon` (permanencia y compuerta del arranque) sin `planned_return_at`; `:493-513` — `advanceNextStop`; `:786-826` — `evaluateGeofences` con el viaje `en_curso`.
- `packages/telemetry/src/geo.ts:96-118` — `isPreferred`; `apps/api/src/telemetry/journey.ts:213-269` — el clasificador de fuente es privado y hay que extraerlo.
- `packages/telemetry/src/normalize.ts:314-355` — solo evalúa el punto que avanza; `sweep.ts:295-315` — punto por transacción.
- `apps/worker/src/daily.ts:105-518` — trabajos horarios con locks; `index.ts:175-198` — temporizadores.
- `apps/web/src/pages/dispatch/TripsPanel.tsx:345-445,577-669` — cajón y bandas de confirmación; `MonitoreoPage.tsx:390-549,1225-1327` — tarjeta viva y jornada.
- `apps/api/test/api.integration.test.ts:6176-6302,7426-7686` — ayudantes de viajes, puntos y geocercas.

## Tasks & Acceptance

**Execution:**
- [x] `infra/migrations/202612110010_trip_verdicts.sql` — `trip_verdicts` con sus `CHECK` y el de exclusión coherente; `trips` + `closed_by`, `close_source` y `trips_close_coherent` con `DO` que aborta ante incoherencias; `company_settings` + `verdict_min_coverage` (0.8) y `verdict_reconciliation_hours` (72); índice `trips (unit_id, started_at)` — el esquema del cierre.
- [x] `packages/core/src/schemas.ts` — `CloseTripRequestSchema` (`closedAt?`, `reason?`), `ExcludeTripRequestSchema` (`reason` obligatorio) y el código `TRIP_NOT_EXCLUDABLE`; la lectura expone solo `verdict` y `coverageRatio` (sin umbral ni congelado, que son de E06) — DTOs sin redefinir E02.
- [x] `packages/telemetry/src/preference.ts` (o `geo.ts`) — clasificador por lotes de fuente extraído de la jornada, con la misma `isPreferred`; lo usan la jornada y la cobertura — una sola regla al leer.
- [x] `packages/telemetry/src/verdict.ts` — `computeCoverage` puro (celdas de 10 min sobre `[started_at, closed_at]`, preferidos válidos, cero celdas = `incompleto`), `evaluateTripVerdict` (umbral, `rule_version=1`, evidencia, sin ruta nunca `completo`), `excludeTripVerdict` (razón y autor; `cancelado` con autor nulo; **terminal**, escribe `frozen_at`) y `freezeDueVerdicts` (une `trips.closed_at`, saltando excluidos) — `AD-38`.
- [x] `packages/telemetry/src/closing.ts` — `closeTrip(client, { tripId, closedAt, closeSource, closedBy, reason })`: bloquea el viaje, exige `en_curso`, escribe estado, hora, autor y fuente, bitácora solo si es manual, veredicto, resuelve `cierre_sugerido` y `viaje_sin_cerrar`, y abre `envios_abiertos` con paradas y pedidos — el único escritor (`AD-37`).
- [x] `packages/telemetry/src/geofences.ts` — `evaluateCorralon` carga `planned_return_at` y `started_at`; la permanencia cuenta solo desde `started_at`; al completarse con el viaje `en_curso`, antes de la compuerta abre `cierre_sugerido` (una vez por episodio y sin reabrir tras `falso_positivo`), en la compuerta o después devuelve la señal de cierre con la hora del punto; `evaluateGeofences` la propaga — `E05-REQ-51..53`.
- [x] `apps/api/src/telemetry/routes.ts` (push), `apps/worker/src/sweep.ts` — tras el commit, si hay señal de cierre, llamar `closeTrip` en su propia transacción (api en proceso; worker con la función del paquete); un fallo se registra y la recuperación horaria lo reintenta; después, si el punto fue aceptado y cae en un viaje cerrado no congelado ni excluido, recalcular su veredicto — `E05-REQ-58`.
- [x] `apps/api/src/dispatch/trip-routes.ts`, `trips.ts` — `POST /dispatch/trips/:id/close` (supervisor; `400` con `fields.closedAt`, `404`, `409 TRIP_NOT_CLOSABLE`/`TRIP_ALREADY_CLOSED`) y `POST /dispatch/trips/:id/exclude` (supervisor, solo `cerrado`, motivo obligatorio; `409 TRIP_NOT_EXCLUDABLE`); la cancelación de E02 escribe `excluido` con razón `cancelado` y autor nulo — `E05-REQ-48..50`, `E05-REQ-57`.
- [x] `apps/api/src/telemetry/journey.ts` — leer `close_source` de `trips` y `verdict`/`coverage_ratio` de `trip_verdicts`; sin fila, sin juzgar — `E05-REQ-56`, `E05-REQ-60`.
- [x] `apps/worker/src/daily.ts`, `index.ts` — trabajos con lock propio: cierres pendientes (salida de corralón dentro de la compuerta y viaje `asignado`/`en_curso` sin cierre), resolución de `envios_abiertos` cuando todas las paradas de entrega tienen evidencia, `viaje_sin_cerrar` (regreso + 2 h sin cierre ni sugerencia activa; regreso nulo no se evalúa) y congelamiento diario — `E05-REQ-54`, `E05-REQ-55`, `E05-REQ-59`.
- [x] `apps/web/src/pages/dispatch/TripsPanel.tsx`, `apps/web/src/pages/MonitoreoPage.tsx`, `lib/api.ts` — `Cerrar viaje` en `en_curso` con motivo opcional, `Excluir del veredicto` con motivo en `cerrado`, y píldoras de veredicto y cobertura en la jornada y la tarjeta viva — el supervisor cierra, excluye y ve el juicio.
- [x] `packages/telemetry/test/*`, `apps/api/test/*`, `apps/worker/test/*`, `apps/web/test/*` — matriz completa, con celda y borde, compuerta 40 min vs compuerta, permanencia anclada a `started_at`, las 72 h, congelamiento, exclusión terminal, `envios_abiertos`, cierre automático sin bitácora, dos cierres en carrera y cierre fallido sin perder el punto.
- [x] Verificación de la entrega completa (decisión de la historia): `docker compose config`, migraciones aplicadas hasta `010` y `/health` de api y proxy tras reconstruir — la épica se valida con esta historia.

**Acceptance Criteria:**
- E05-REQ-47: WHEN un viaje se cierra, the system shall escribirlo por la misma función, sea manual o automático, y distinguir el disparador en `close_source`.
- E05-REQ-48: WHEN el supervisor cierra con motivo, the system shall guardar autor, hora y la bitácora `trip_closed`.
- E05-REQ-49: WHEN el viaje no está `en_curso`, the system shall responder `409 TRIP_NOT_CLOSABLE` o `TRIP_ALREADY_CLOSED` sin tocarlo.
- E05-REQ-50: WHEN `closedAt` es anterior a la salida o futuro, the system shall responder `400` con `fields.closedAt`.
- E05-REQ-51: WHEN la unidad completa cinco minutos y dos puntos en el corralón desde el arranque del viaje, the system shall cerrarlo sin endpoint y sin que un fallo del cierre pierda el punto.
- E05-REQ-52: WHEN el cierre es automático, the system shall fecharlo con la hora del punto y dejar `closed_by` nulo y sin bitácora.
- E05-REQ-53: WHEN la entrada es anterior a la compuerta, the system shall abrir `cierre_sugerido` una vez por episodio y no cerrar.
- E05-REQ-54: WHEN pasan dos horas del regreso sin cierre ni sugerencia activa, the system shall abrir `viaje_sin_cerrar`; sin regreso planeado no lo evalúa.
- E05-REQ-55: WHEN el viaje cierra con entregas sin evidencia, the system shall abrir `envios_abiertos` con paradas y pedidos sin impedir el cierre.
- E05-REQ-56: WHEN el viaje cierra, the system shall guardar cobertura, umbral y versión; sin ruta o con cero celdas nunca será `completo`.
- E05-REQ-57: WHEN el viaje se cancela o el supervisor excluye uno `cerrado` con motivo, the system shall guardar `excluido` con su razón y su autor, y congelarlo al escribirlo.
- E05-REQ-58: WHEN llegan puntos dentro de un viaje cerrado no congelado ni excluido, the system shall recalcular el veredicto sin reabrir el viaje.
- E05-REQ-59: WHEN la ventana de reconciliación vence, the system shall congelar el veredicto y no recalcularlo.
- E05-REQ-60: WHEN una métrica se calcula sin evidencia, the system shall marcarla incompleta; un viaje sin fila se muestra sin juzgar.
- INV-5: WHEN se cierra automáticamente, the system shall dejar el rastro en `geofence_events` aunque no haya autor.

## Implementation Notes

- **Migración `010`, no `005`.** El contrato atribuye el esquema del cierre a `202612110005_trip_verdicts`, pero ese número es el índice del corralón y los cuatro parámetros del seguimiento se adelantaron a la `006` en la 5.3. La migración real es `202612110010_trip_verdicts.sql`: tabla `trip_verdicts` con su `CHECK` de exclusión coherente, `trips.closed_by`/`close_source`/`trips_close_coherent` (con el `DO` que aborta ante incoherencias), las dos columnas del veredicto en `company_settings` y los índices `trips (unit_id, started_at)` y `trips (closed_at)` parcial. Desvío registrado en `deferred-work.md`.
- **Un solo escritor en el paquete.** `closeTrip` vive en `packages/telemetry/src/closing.ts` y es la única función que escribe el cierre; el cierre manual (`apps/api`) y el automático (push y barrido, después del commit) la llaman con el mismo contrato. La bitácora la escribe la propia función —y no `insertDispatchEvent` de `apps/api`— porque el paquete no puede depender de la app: es una sola sentencia `INSERT` sobre `dispatch_events`, con autor solo en el cierre manual.
- **El disparador decide el rechazo.** El cierre manual responde `409 TRIP_ALREADY_CLOSED`/`TRIP_NOT_CLOSABLE`; el automático se retira en silencio (`closed: false`), porque su señal llegó tarde y el viaje ya está cerrado. La validación de `closedAt` (anterior a `started_at` o futura, `400` con `fields.closedAt`) corre con la fila bloqueada, así que depende del `started_at` real y no de lo que leyó la ruta.
- **Compuerta anclada a la salida real.** La permanencia que decide el cierre parte de `max(entrada a la estancia, started_at)`; la evidencia del corralón para `KR-3.2` sigue contando desde la entrada. `closeGateAt` es pública y unitaria, y sin `planned_return_at` solo se abre la sugerencia: el cierre automático no adivina el regreso.
- **Exclusión.** `POST /api/v1/dispatch/trips/:id/exclude` (supervisor, solo `cerrado`, motivo obligatorio) es el desvío autorizado por el plan; la cancelación de E02 (y la conclusión que deja el viaje sin paradas) escribe `excluido` con razón `cancelado` y autor nulo. Ambos son terminales: la exclusión se guarda con `frozen_at`, y un veredicto que ya se congeló por la ventana no se excluye (`409 TRIP_NOT_EXCLUDABLE`), porque el juicio guardado es historia.
- **Avisos.** `cierre_sugerido:<tripId>` no se reabre dentro de la misma estancia (la fila descartada conserva su hora de origen, posterior al inicio de la permanencia) y una entrada nueva sí puede abrirla otra vez; `closeTrip` resuelve `cierre_sugerido` y `viaje_sin_cerrar` por prefijo y abre `envios:<tripId>` con paradas y pedidos sin bloquear el cierre.
- **Trabajos del worker.** Cuatro trabajos con lock propio: cierres pendientes (`20_261_215`), viaje sin cerrar (`20_261_216`), resolución de envíos abiertos (`20_261_217`, horarios) y congelamiento del veredicto (`20_261_218`, diario). Los tres primeros reintentan cada hora; el congelamiento corre una vez al día.
- **Lecturas.** La jornada une `trip_verdicts` por `LEFT JOIN` y declara `closeSource` y `verdict`; `/live` y el flujo publican `verdict` y `coverageRatio` desde el juicio guardado. El umbral y `frozen_at` no viajan: son de E06.
- **Verificado con PostgreSQL 18 real.** La suite de integración de `apps/api` aplicó las migraciones arriba, abajo y arriba (incluida la `010`) contra una base desechable y pasó completa (78 casos), y el despliegue se reconstruyó: `docker compose config --quiet` sin errores, migración aplicada hasta `010`, `/health` de `api` y del proxy en `ok`, y el worker arrancando con el esquema al día y el congelamiento de veredictos corriendo.


## Plan Change Log

- 2026-12-13 — Sin cambios de alcance. Se ejecutó la matriz como estaba escrita; los desvíos quedan en `Implementation Notes` (migración `010`, escritor único en el paquete, endpoint de exclusión) y en `deferred-work.md` (limpieza de `unit_geofence_state`, alertas de demora que sobreviven al cierre, coste del recálculo por punto).

## Review Triage Log

| # | Finding | Verdict | Route | Evidence / resolution |
|---|---|---|---|---|
| 1 | `geofences.ts:336-386` — la permanencia anclada en `started_at` también gobernaba la evidencia de entrada al corralón (`geofence_events`, `corralon:<unit>:<fecha>`, `KR-3.2`) | medium | patch | Verificado: un solo `dwelled` gobernaba la fila `entrada` y la compuerta. Se separaron las dos permanencias: la evidencia sigue midiéndose desde `since` y solo `closeDwelled` usa `max(since, started_at)`. Con prueba en `geofences.test.ts`. |
| 2 | `verdict.ts:365-379` y `trips.ts:2709` — la exclusión reescribía un veredicto congelado porque el `ON CONFLICT` no miraba `frozen_at` | medium | patch | Verificado: `freezeDueVerdicts` congela y la exclusión manual lo pisaba. Se añadió `frozen_at IS NULL` al `ON CONFLICT` y `excludeTripFromVerdict` responde `409 TRIP_NOT_EXCLUDABLE` con `loadStoredVerdict`. Pruebas unitaria e integración. |
| 3 | `daily.ts:743` — `lateMinutes` medía desde el vencimiento (`planned_return_at + 2 h`), no desde el regreso | medium | patch | Verificado en la SQL: un viaje 5 h tarde reportaba 180. Ahora resta `planned_return_at`. |
| 4 | `daily.ts:763` — `viaje_sin_cerrar` no vuelve a abrirse una vez resuelta la alerta | false | — | La llave por viaje resuelta al cerrar es una decisión del plan (`Design Notes`, «Avisos y llaves») y la matriz solo exige abrirla; reabrir una alerta que una persona atendió pelearía con su decisión. El viaje sigue visible como `en_curso` en el tablero. |
| 5 | `closing.ts:279` — el cierre automático escribía `updated_by = NULL` y borraba el último editor humano | low | patch | Verificado: E02 no toca `updated_by` al arrancar por telemetría. Ahora `CASE WHEN $4 = 'manual' THEN $3 ELSE updated_by END`. |
| 6 | Suite 5.5 — faltaba el caso de dos cierres en carrera que la tarea daba por cubierto | low | patch | Verificado: todos los casos eran secuenciales. Se añadió `Promise.all` de dos cierres manuales: uno `200`, otro `409 TRIP_ALREADY_CLOSED`, un solo `trip_closed` y una sola fila de veredicto. |
| 7 | `trip-live.ts:115` / `live-queries.ts:348` — el respaldo de `trip_live.coverage_ratio` era código muerto y podía publicar cobertura de un `excluido` | low | patch | Verificado: `writeTripLive` no escribe esa columna. Se eliminó el respaldo y la columna seleccionada; la cobertura sale solo de `trip_verdicts`. |
| 8 | `schemas.ts` — comentario obsoleto en `CLOSE_SOURCES` y línea en blanco doble | low | patch | Corregido el comentario (la jornada ya lee `close_source`) y el espaciado. |
| 9 | `dispatch-trips.test.ts:1444`, `telemetry-journey.test.ts:791,1415` — sentencias pegadas a la línea del `if`/`it` | low | patch | Formato restaurado; sin cambio de comportamiento. |

### Segunda revisión (`bmad-review`, lentes adversarial / edge-case / verification-gap)

| # | Finding (lente) | Verdict | Route | Evidence / resolution |
|---|---|---|---|---|
| 10 | `verdict.ts:235` — `hasRoute` sin `is_current` contaba una ruta sustituida (adv 1, edge claim 6) | medium | patch | `trip_planned_routes` tiene `is_current` y su índice único marca la vigente; el `EXISTS` ahora exige `AND is_current`. |
| 11 | `journey.ts` / `JourneyTripSchema` — la jornada no publicaba la cobertura que la tarea promete (adv 4) | medium | patch | Se selecciona `v.coverage_ratio`, el esquema gana `coverageRatio` y la píldora pinta el porcentaje. |
| 12 | `MonitoreoPage.tsx` — la cobertura solo se pintaba en la rama viva, donde nunca existe (adv 2) | medium | patch | La rama `!live` publica `trip-live-closed-coverage` con la cobertura del juicio guardado. |
| 13 | `live-queries.ts` — el join a `trip_verdicts` del flujo SSE era coste puro (adv 3, edge claim 8) | low | patch | El flujo solo proyecta viajes activos: se revirtió el join y sus campos. |
| 14 | `trips.ts:2711` — la exclusión descartaba `written: false` y respondía `200` (adv 5) | medium | patch | Se comprueba el estado devuelto y se responde `409 TRIP_NOT_EXCLUDABLE`. |
| 15 | `trips.ts:2847` — la anulación escribe autor nulo (adv 6) | false | — | La matriz de la historia exige `excluido` con razón `cancelado` y autor nulo: la decisión es del hecho, no de la persona. |
| 16 | `trips.ts:3060` — `concludeCancellation` excluye el viaje entero (adv 7) | false | — | La exclusión solo corre en la rama `willCancelTrip` (`asignado`); la rama `en_curso` borra la parada y no toca el veredicto. |
| 17 | `daily.ts:861` — `runOpenShipmentsCheck` contaba resueltos sin mirar el resultado (adv 8) | low | patch | Resuelve por `dedupe_key` de la fila, cuenta lo devuelto y aísla cada alerta con `failed`. |
| 18 | `daily.ts:626` — la recuperación de cierres no exigía entrada posterior al arranque (adv 9) | low | patch | `AND e.origin_time >= t.started_at`. |
| 19 | `daily.ts:756` — una sugerencia vieja silencia `viaje_sin_cerrar` (adv 10) | false | — | La matriz exige suprimir el aviso con sugerencia activa: la unidad volvió y espera decisión. |
| 20 | `normalize.ts:366` — un punto atrasado que es el regreso no produce la evidencia de entrada (adv 11) | medium | defer | Herencia de 5.3 (`if (advanced)`), no de este diff; registrado en `deferred-work.md` con el escenario offline. |
| 21 | `routes.ts:519` — el recálculo por punto relee el intervalo completo (adv 12) | low | defer | Amplía la entrada ya registrada en `deferred-work.md` con la relectura y la latencia del push. |
| 22 | `010.sql:67` / `verdict.ts:444` — el índice de `closed_at` no era sargable (adv 13) | low | patch | El plazo se resta del reloj: `t.closed_at <= $2 - $1 * interval '1 hour'`. |
| 23 | `closing.ts:197` — la hora manual no se contrasta con la evidencia (adv 14) | low | false | La matriz solo exige rechazar antes de la salida o en el futuro; exigir más inventaría política de cierre. |
| 24 | `TripsPanel.tsx` — el cajón no muestra veredicto ni cobertura (adv 15) | low | false | El plan pone las píldoras en jornada y tarjeta viva y prohíbe redefinir el DTO de E02; el 409 se muestra al reintentar. |
| 25 | `trips.ts:2679` — cierre y exclusión no devuelven veredicto ni envíos abiertos (adv 16) | low | false | Mismo motivo: `TripDetail` es de E02 y el plan pide no redefinirlo. |
| 26 | `verdict.ts:98` vs `journey.ts:253` — ventanas de clasificación distintas (adv 17, edge 4) | medium | patch | La consulta trae ±`PHONE_MATCH_SECONDS` y se clasifica el lote completo; celdas y conteos solo del intervalo. |
| 27 | `verdict.ts:405` — `current!` lanzaba `TypeError` (adv 18) | low | patch | Guarda con `409 TRIP_NOT_EXCLUDABLE` si la fila desapareció. |
| 28 | Suite de integración sin limpieza de `company_settings`/corralón (adv 19) | false | — | Cada corrida reaplica las migraciones `down/up`, que recrean el esquema. |
| 29 | `worker/src/index.ts` — import en una línea y constante duplicada (adv 20) | low | patch | Import multilínea y una sola `HOURLY_CHECK_INTERVAL_MS`. |
| 30 | `deferred-work.md` sin los dos huecos funcionales (adv 21) | low | patch | Añadidas las entradas del punto atrasado y del recálculo con relectura. |
| 31 | `schemas.ts:1958` — comentario obsoleto de `JourneyTripSchema` (adv 22) | low | patch | Describe la semántica real del veredicto y la cobertura nulos. |
| 32 | `geofences.ts:377` — un viaje arrancado tarde se cerraba cinco minutos después con la unidad aún en el patio (edge 1) | medium | patch | El cierre exige una `salida` del corralón entre `started_at` y el punto; sin ella no hay regreso. |
| 33 | `closing.ts:258` — un punto con reloj adelantado fechaba el cierre en el futuro (edge 2) | low | patch | `skipped('future_point')`; la recuperación horaria lo cierra cuando la hora ya pasó. |
| 34 | `010.sql:71` — `verdict_min_coverage = 0` declaraba completo un viaje sin puntos (edge 3) | low | patch | `loadVerdictSettings` cae al valor del contrato si el umbral o la ventana no son mayores que cero. |
| 35 | `closing.ts:270` — el cierre manual sin autor reventaba contra `author_id NOT NULL` (edge 5) | low | patch | `400 VALIDATION_ERROR` con `fields.closedBy`. |
| 36 | `trip-live.ts` — `trip_live.coverage_ratio` quedó huérfana en la lectura (edge deletion) | low | patch | Se quitó de `LIVE_SELECT`, del `RETURNING` y de `LiveRow`; la cobertura sale del veredicto. |
| 37 | `daily.ts:608` — la consulta de `runPendingCloseCheck` no se probaba contra PostgreSQL real (gap) | medium | patch | Prueba de integración: dos entradas, una dentro y otra antes de la compuerta; un candidato y un cierre. |
| 38 | `trips.ts:3058` — `concludeCancellation` sin prueba del veredicto (gap) | low | patch | Se afirma `excluido` con razón `cancelado` y autor nulo. |
| 39 | `closing.ts:274` — `updated_by` del cierre automático sin prueba (gap) | low | patch | Se fija un editor humano y se afirma que se conserva tras el cierre automático. |
| 40 | `trip-routes.ts:329` — `/exclude` sin prueba de rol (gap) | low | patch | `403` con rol `dueno` y veredicto intacto. |

## Design Notes

- **Un escritor, dos disparadores, sin perder el punto.** `closeTrip` en el paquete compartido: el manual llega con autor y motivo y escribe `dispatch_events`; el automático llega por una señal del evaluador **después del commit**, con autor nulo y sin bitácora. Si el cierre falla, el punto ya está confirmado y la recuperación horaria lo reintenta.
- **Compuerta.** `planned_return_at − max(30 min, 10 % de (planned_return − planned_departure))`. Sin `planned_return_at` no se cierra automáticamente: se abre `cierre_sugerido` y decide el supervisor. La permanencia que decide el cierre cuenta solo desde `started_at`, para que un viaje que sale del patio a mano no se cierre con la estancia anterior; la evidencia de la estancia —entrada, aviso del día y `KR-3.2`— se sigue midiendo desde que la unidad entró.
- **Cobertura.** Celdas de 10 minutos sobre `[started_at, closed_at]`; una celda cuenta una vez si contiene un punto preferido y válido; cero celdas es `incompleto`. `completo` exige umbral, salida, cierre y ruta vigente.
- **Recálculo y congelamiento.** Los puntos atrasados dentro de un viaje cerrado se detectan tras confirmar la inserción y recalculan en su propia transacción si no está congelado ni excluido; el trabajo diario congela los que superaron `closed_at + verdict_reconciliation_hours`. Un excluido se congela al escribirse, porque un viaje cancelado no tiene `closed_at`.
- **Exclusión.** Cancelar escribe `excluido` con razón `cancelado` y autor nulo; la exclusión manual exige motivo y autor, solo sobre un viaje `cerrado`, y no cambia el estado del viaje (`POST /dispatch/trips/:id/exclude`, desvío registrado).
- **Avisos y llaves.** `cierre_sugerido:<tripId>` no se reabre tras `falso_positivo` hasta la próxima entrada; `viaje_sin_cerrar:<tripId>` se resuelve al cerrar; `envios:<tripId>` se abre al cerrar con la lista de paradas y pedidos y se resuelve en el trabajo horario cuando todas las paradas de entrega tienen evidencia.

## Verification

**Commands:**
- `pnpm --filter @geokontrol/telemetry test` — esperado: celdas, compuerta, clasificador y cierre en verde.
- `pnpm --filter @geokontrol/api test` con `TEST_DATABASE_URL` — esperado: cierre manual y automático, compuerta, `envios_abiertos`, `viaje_sin_cerrar`, recálculo y congelamiento, exclusión y lectura del veredicto.
- `pnpm --filter @geokontrol/worker test` — esperado: cierres pendientes, envíos abiertos y congelamiento.
- `pnpm --filter @geokontrol/web test` — esperado: acciones de cierre y exclusión y píldoras de veredicto.
- `pnpm -r typecheck`, `pnpm build` y `docker compose config --quiet` — esperado: sin errores.

**Manual checks (if no CLI):**
- Un viaje de dos horas que vuelve 40 minutos antes del regreso no cierra y abre su sugerencia; en la compuerta o después cierra. Uno que no vuelve abre el aviso de dos horas. Un viaje del viernes con puntos el lunes cambia a completo dentro de la ventana y ya no cambia al congelarse. Tras reconstruir, `/health` responde y el worker arranca con el esquema en `010`.
