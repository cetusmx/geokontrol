---
title: 'Geocercas, arranque por salida y alertas'
type: feature
ticket: '3'
created: '2026-12-12'
status: built
baseline_revision: '24fbf664c887d7c5e6ab9f7ae1522773fcc3cb27'
route: 'full'
route_source: 'auto'
risk: 'high'
review: 'quick'
review_source: 'pinned'
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml'
  - '_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml'
  - '_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md'
  - '_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E05-REQ-26, E05-REQ-27, E05-REQ-28, E05-REQ-29, E05-REQ-30, E05-REQ-31, E05-REQ-32, E05-REQ-33, E05-REQ-34, E05-REQ-35, E05-REQ-36, E05-REQ-37, E05-REQ-38, E05-REQ-39; INV-3, INV-4, INV-13, INV-15; OKR-3

**Problem:** La posición viva ya se proyecta, pero nadie evalúa el movimiento contra el plan: no hay evidencia de cruces, el viaje no arranca al salir del corralón y el supervisor no tiene alertas que ver ni resolver.

**Approach:** Evaluar cada punto que avanza la posición viva contra corredor, parada y corralón dentro de la transacción del punto (histéresis y evidencia en `geofence_events`); devolver la señal de arranque y llamar `startTripByUnit` después del commit (en proceso desde `apps/api`, por contrato interno desde `apps/worker`); abrir y resolver las cuatro alertas de esta historia con una por condición; servir `GET /telemetry/alerts` y `POST /telemetry/alerts/:id/resolve`; correr el aviso nocturno de corralón en el worker; y mostrar y resolver las alertas en `/monitoreo`.

## Boundaries & Constraints

**Always:** INV-3 toda alerta guarda su decisión con autor y hora, y el aviso de arranque queda registrado; INV-4 un cruce es evidencia y no cambia el estado de ningún pedido; INV-13 la evaluación y las alertas viven en el backend; INV-15 toda consulta queda dentro del despliegue. La histéresis es de entrada: corredor dos puntos o 5 min fuera, corralón 5 min y dos puntos; la salida es el paso de dentro a fuera, sin tiempo mínimo. La ignición no participa. Los ajustes leen `company_settings` (`AD-39`).

**Never:** sin cierre automático, `cierre_sugerido`, `envios_abiertos` ni `viaje_sin_cerrar` (historia 5.5); sin ETA vivo ni recálculo de `trip_stops.eta_at` (historia 5.4); sin reimplementar la transición de arranque ni tocar el índice de unidad ocupada (E02); sin geometría en SQL ni PostGIS; sin aviso de «viaje asignado sin arrancar» (E02); sin inventar la geocerca del corralón (si falta, no se evalúa, `E05-REQ-39`); sin textos ni severidades nuevas de alerta fuera de `DESIGN.md`.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E05-REQ-26 | STOP_CROSSING | Punto que entra y luego sale del radio de una parada | Dos filas en `geofence_events` con hora de origen y `point_id` | Sin error |
| E05-REQ-27 | ARRIVAL_KEEPS_ORDER | Arribo a una parada con pedidos abiertos | Solo crece `geofence_events`; ningún `order.status` ni `dispatch_events` cambia | Sin error |
| E05-REQ-28 | CORRIDOR_EXIT | Dos puntos fuera del corredor vigente | Una alerta `salida_de_corredor` con la versión en la llave | Sin error |
| E05-REQ-29 | CORRIDOR_RETURN | Punto dentro del corredor con la alerta activa | Alerta resuelta sin autor y con nota del motivo | Sin error |
| E05-REQ-30 | STOP_ARRIVAL | Entrada al radio de la siguiente parada con pin | Entrada registrada, demora resuelta y `trip_live.next_stop_id` avanza | Sin error |
| E05-REQ-31 | DELAY | ETA planeado + 20 min sin arribo | Alerta `demora` con `trip_stop_id` | Una sola por parada; `eta_at` nulo no abre |
| E05-REQ-32 | MUTE_START | Viaje arranca sin punto válido en `[arranque − 30 min, arranque]` | Alerta `arranque_sin_telemetria`; se resuelve con un válido dentro de los 30 min siguientes | Sin error |
| E05-REQ-33 | CORRALON_MISSING | Día sin entrada al corralón tras hora y tolerancia | Alerta `corralon_fuera_de_hora` con unidad y fecha; una entrada posterior ese día la resuelve | Una por unidad y día |
| E05-REQ-34 | DEDUPE | Cinco puntos fuera del corredor | Una sola fila `activa` con esa `dedupe_key` | Sin error |
| E05-REQ-35 | ACTIVE_LIST | Una resuelta y dos activas | Solo las activas, ordenadas por hora de origen, con conteo | Sin error |
| E05-REQ-36 | RESOLVE | `falso_positivo` con nota | `descartada` con `resolved_by`, `resolved_at` y la nota | Sin error |
| E05-REQ-37 | ALREADY_RESOLVED | Resolver dos veces | `409 ALERT_ALREADY_RESOLVED`; primera decisión intacta | Sin error |
| E05-REQ-38 | START_ON_EXIT | Salida del corralón 40 min antes de la salida planeada | Viaje `en_curso` con la hora del punto y sin bitácora | Salida 3 h antes: no arranca |
| E05-REQ-39 | NO_CORRALON | Sin fila de corralón | No se evalúa, no arranca ni cierra; el estado de ingesta lo dice | Sin error |

</frozen-after-approval>

## Code Map

- `packages/telemetry/src/normalize.ts:251-320` — inserta el punto y, solo con fila nueva, escribe pulso, `seq` y posición viva; la evaluación va después de `advanceLivePosition` (línea ~305) con el mismo `client`. `TelemetryQueryable:23-28`.
- `packages/telemetry/src/live.ts:50-87,97-117,125-156` — `advanceLivePosition`, `nextSeq` (sin unidad siempre incrementa), `touchReporting`; `geo.ts:22-38` — `haversineMeters`, `distanceMeters`.
- `apps/api/src/telemetry/routes.ts:407-429` — una transacción por posición; el arranque se dispara **después** del commit.
- `apps/worker/src/sweep.ts:256-258` — `normalizeAndStore` dentro de `withTransactionOnClient`; mismo post-commit. `apps/worker/src/index.ts:47-114` — bucles y apagado donde entra el trabajo horario.
- `apps/api/src/dispatch/trips.ts:2616-2656` — `startTripByUnit` abre su propia transacción; filtra `status IN ('asignado','en_curso')` y `operational_date` del punto; **no mira `planned_departure_at`**. `trip-routes.ts:262-281,345-361` — rutas `depart` e interna `start-by-unit`.
- `infra/migrations/202612110003_telemetry_live.sql:38-60` — `unit_geofence_state`, `trip_live`; `202612110004_telemetry_geofences_alerts.sql:10-94` — `geofences`, `geofence_events`, `alerts` y siembra del corralón; `202612110005` — índice del corralón.
- `infra/migrations/202612090003_dispatch_trips.sql:46-122` — `trip_stops` (`lat`/`lng` nulos solo en `comida`, `eta_at` nulo si OSRM falló) y `trip_planned_routes.geometry [{lat,lng}]`.
- `apps/api/src/dispatch/plan.ts:95-99` — `isRoutableStop`; `trips.ts:1648-1666` — `eta_at` planeado congelado.
- `packages/core/src/schemas.ts:722-759,1533-1652` — enums de viaje y alertas, `AlertResolutionSchema` ya existe; `errors.ts:61-62` — `ALERT_NOT_FOUND`, `ALERT_ALREADY_RESOLVED`.
- `apps/api/src/telemetry/live-queries.ts:168-231` — `ALERT_SELECT` y `loadAlerts` por `seq` para el flujo; `routes.ts:444-539` — patrón de registro de rutas y del flujo.
- `apps/worker/src/index.ts:36-42` — variables del worker (sin `API_BASE_URL` ni `INTERNAL_API_TOKEN` hoy; `APP_TIMEZONE` sí).
- `apps/web/src/pages/MonitoreoPage.tsx:209,282-283,296-325` — conteo de alertas, encabezado y tabla de unidades; `lib/telemetry-stream.ts:188-219` — snapshot y evento `alert`.
- `apps/api/src/admin/company-routes.ts:89-155` — patrón de columnas de configuración; `apps/api/test/dispatch-trips.test.ts` — dobles de E02 que verán las rutas nuevas.

## Tasks & Acceptance

**Execution:**
- [x] `infra/migrations/202612110006_telemetry_settings.sql` — `company_settings` gana `telemetry_corridor_width_m` (500, 100..5000), `telemetry_stop_radius_m` (150, 20..1000), `corralon_expected_arrival TIME` (`20:00`) y `corralon_tolerance_minutes` (90, 0..720), con `down`; el contrato las atribuye a `202612110005_trip_verdicts`, que aún no existe — la 5.5 las encontrará ya creadas.
- [x] `packages/core/src/schemas.ts` — reutilizar `AlertResolutionSchema`; añadir `AlertListQuerySchema` (`status?`, `since?`, `limit?` 1..500), `AlertListSchema` (`items`, `counts.activa`) y `ResolveAlertRequestSchema` — sin tocar `TelemetryAlert`.
- [x] `packages/telemetry/src/geo.ts` — `distanceToPolylineMeters(point, path)` con proyección local y distancia punto-segmento; camino vacío o de un punto → `Infinity` (sin corredor evaluable).
- [x] `packages/telemetry/src/alerts.ts` — `openAlert` (toma `seq` sin unidad y usa `ON CONFLICT (dedupe_key) WHERE status = 'activa' DO NOTHING`), `resolveAlertAutomatically` (autor nulo, nota del motivo, `seq`) y `resolveAlertManually` (`atendido`→`resuelta`, `falso_positivo`→`descartada`, autor, hora y nota) — una sola alerta activa por condición (`AD-36`).
- [x] `packages/telemetry/src/geofences.ts` — `evaluateGeofences(client, point, { appTimezone })`: carga ajustes y corralón **sin crearlo** (sin fila no evalúa ni arranca, `E05-REQ-39`) y, si el viaje abierto está `en_curso`, la versión vigente y las paradas; corredor y parada solo con `en_curso`; corralón siempre; entrada con histéresis (5 min y dos puntos) y salida como paso dentro→fuera; abre `demora` (`eta_at` no nulo, vencido por 20 min, parada con pin sin entrada), resuelve demora al entrar, resuelve `salida_de_corredor` al volver y `corralon_fuera_de_hora` al entrar ese día; avanza `trip_live.next_stop_id` y `seq`; devuelve `{ startTrip }` con la compuerta de 60 min.
- [x] `packages/telemetry/src/normalize.ts`, `index.ts` — tras avanzar la posición viva, evaluar y propagar `{ startTrip }`; un punto atrasado o cubierto no evalúa (`INV-6`).
- [x] `apps/api/src/telemetry/routes.ts` — tras el commit de cada posición, si hay `startTrip`, llamar a `startTripAndWarn` — `INV-3` en el push.
- [x] `apps/api/src/dispatch/start-trip.ts`, `dispatch/trip-routes.ts` — helper `startTripAndWarn(pool, { unitId, occurredAt, appTimezone })` que delega en `startTripByUnit` y, si arrancó, abre `arranque_sin_telemetria` cuando no hay punto válido en `[started_at − 30 min, started_at)`; se usa en la ruta interna (cubre al worker) y en el handler de `depart` (arranque manual), no dentro de `trips.ts`.
- [x] `apps/worker/src/sweep.ts`, `apps/worker/src/index.ts`, `infra/docker-compose.yml`, `.env.example` — post-commit desde el barrido por `POST /api/v1/internal/dispatch/trips/start-by-unit` con `API_BASE_URL` e `INTERNAL_API_TOKEN` leídos en el worker; un fallo de la llamada no revierte el punto.
- [x] `apps/api/src/telemetry/routes.ts`, `live-queries.ts` — `GET /api/v1/telemetry/alerts` (`supervisor` y `dueno`; `status` por defecto `activa`, orden por hora de origen, `since` por `seq`, `limit` 1..500, `counts.activa` sobre todas las activas) y `POST /api/v1/telemetry/alerts/:id/resolve` (solo `supervisor`; `404`/`409`; `seq` para el flujo) — `E05-REQ-35..37`.
- [x] `apps/api/src/telemetry/live-queries.ts` — separar la lectura de lista (estado, `since`, `limit`, conteo) de `loadAlerts` del flujo: el cursor del flujo no puede avanzar por una fila que la lista filtró.
- [x] `apps/worker/src/daily.ts`, `apps/worker/src/index.ts` — chequeo horario idempotente de `corralon_fuera_de_hora` bajo `pg_try_advisory_lock`: **toda unidad activa** sin `entrada` al corralón ese día, pasada `corralon_expected_arrival + corralon_tolerance_minutes` en `APP_TIMEZONE` — `E05-REQ-33` y `KR-3.2`.
- [x] `apps/web/src/pages/MonitoreoPage.tsx`, `lib/api.ts` — lista de alertas activas bajo la tabla de unidades con `Atender` y `Falso positivo` (nota opcional), alimentada por el snapshot y el evento `alert`; una alerta resuelta desaparece de la lista y descuenta el conteo una sola vez; sin modal.
- [x] `apps/api/test/*`, `packages/telemetry/test/*`, `apps/worker/test/*`, `apps/web/test/*` — matriz completa; sumar la migración a `MIGRATION_FILES`, a la lista fija de `infra.test.ts` y actualizar los dobles de E02 que ahora ven las consultas del aviso de arranque.

**Acceptance Criteria:**
- E05-REQ-26: WHEN un punto cruza una geocerca, the system shall registrar `entrada` o `salida` con su hora de origen y el punto que la probó.
- E05-REQ-27: WHEN el cruce es una entrada a parada, the system shall no cambiar el estado de ningún pedido ni escribir bitácora.
- E05-REQ-28: WHEN la unidad sale del corredor dos puntos o cinco minutos, the system shall abrir `salida_de_corredor` con la versión de ruta en su llave.
- E05-REQ-29: WHEN la unidad vuelve al corredor, the system shall resolver esa alerta sin autor y con la nota del motivo.
- E05-REQ-30: WHEN la unidad entra al radio de la siguiente parada con pin, the system shall registrar la entrada, resolver su demora y avanzar `next_stop_id`.
- E05-REQ-31: WHEN el ETA planeado más veinte minutos pasa sin arribo, the system shall abrir una sola alerta `demora` con su parada, y no abrirla si el ETA es nulo.
- E05-REQ-32: WHEN un viaje arranca sin punto válido en los treinta minutos previos al arranque, the system shall abrir `arranque_sin_telemetria` y resolverla con un punto válido dentro de los treinta minutos siguientes.
- E05-REQ-33: WHEN pasa la hora esperada y su tolerancia sin entrada al corralón, the system shall abrir `corralon_fuera_de_hora` una vez por unidad y día, y resolverla con una entrada posterior el mismo día.
- E05-REQ-34: WHEN el ingestor vuelve a ver la misma condición, the system shall mantener una sola alerta activa.
- E05-REQ-35: WHEN el supervisor abre las alertas, the system shall listar solo las activas ordenadas por hora de origen, con su conteo, y permitir filtrar por estado y cursor.
- E05-REQ-36: WHEN el supervisor resuelve una alerta, the system shall guardar decisión, nota, autor y hora.
- E05-REQ-37: WHEN la alerta ya estaba resuelta, the system shall responder `409 ALERT_ALREADY_RESOLVED` sin tocar la primera decisión.
- E05-REQ-38: WHEN la unidad sale del corralón con viaje asignado hasta sesenta minutos antes de la salida planeada, the system shall arrancar ese viaje con la hora del punto; una salida más temprana no arranca.
- E05-REQ-39: WHEN no hay corralón, the system shall no evaluar esa geocerca, no crear una y declararlo en el estado de ingesta.
- INV-4: WHEN se registra un arribo, the system shall dejar el pedido y la bitácora en su estado previo.

## Implementation Notes

- **Histéresis del corredor.** El cruce (`salida`/`entrada` en `geofence_events`) se escribe en el paso dentro→fuera y en la vuelta, sin tiempo mínimo; la **alerta** `salida_de_corredor` espera dos puntos consecutivos fuera o cinco minutos, que es la tabla de `AD-36`. Así `E05-REQ-26` (evidencia del cruce) y `E05-REQ-28` (alerta sostenida) no se contradicen. La llave de la salida se ancla al primer punto fuera (`since`), de modo que el `entrada` posterior la resuelve sin ambigüedad.
- **Corralón.** La `entrada` exige cinco minutos y dos puntos y se escribe una sola vez por estancia, con la hora y el `point_id` del punto que la completa; resuelve el aviso del día de ese punto (una estancia que cruza la medianoche no deja el aviso de esa noche a medias). La `salida` es inmediata. Sin estado previo no se inventa un cruce: se registra el estado fuera y no se arranca. El aviso `corralon_fuera_de_hora` se resuelve en la misma evaluación que completa la entrada (`E05-REQ-33`); el chequeo horario solo abre y excluye a la unidad que sigue dentro.
- **Salida de parada.** La entrada se evalúa en la siguiente parada con pin y la salida se revisa solo sobre las paradas del viaje abierto que el estado aún marca dentro, para cumplir `E05-REQ-26` (entrada y salida) sin recorrer estados de viajes anteriores.
- **Cruce de corredor.** La `salida` se escribe solo en una transición real dentro→fuera; sin estado previo (la unidad pudo salir antes de que el sistema la viera) no se inventa, aunque la alerta sí se abre al acumular su evidencia.
- **Salida de parada.** La entrada se evalúa en la siguiente parada con pin y la salida se revisa sobre las paradas que el estado aún marca dentro, para cumplir `E05-REQ-26` (entrada y salida) sin recorrer todas las paradas en cada punto.
- **Ventana del aviso mudo.** El punto que prueba la salida del corralón cae en `started_at` y cuenta como telemetría viva: la consulta usa `[started_at − 30 min, started_at]` inclusive, como escribe `AD-36`. Con el intervalo semiabierto del plan, un arranque por telemetría abriría un aviso que el siguiente punto resolvería.
- **Reintentos.** `startTripAndWarn` solo evalúa el aviso cuando la hora real del arranque coincide con la que se está disparando (±1 s): una llamada repetida no reabre un aviso ya resuelto. En el push y en `depart` el fallo del aviso se registra y no convierte en error una operación ya confirmada.
- **Pruebas.** La suite real de PostgreSQL (`TEST_DATABASE_URL`) cubre evidencia, dedupe, resolución, arranque por salida y la salida temprana que no arranca, arranque mudo, demora, corralón y ausencia de corralón. Los dobles cubren la evaluación por punto, el chequeo del worker y la pantalla.

## Plan Change Log

## Review Triage Log

- 2026-12-12 — lente `quick` (1 pase). Conteo: high 0 · medium 6 · low 2 · false 0 · maybe-false 0.

| # | Hallazgo | Veredicto | Ruta | Evidencia |
|---|---|---|---|---|
| 1 | La `entrada` al corralón guarda la hora del inicio de la estancia con el `point_id` del punto que completó la permanencia, y la resolución usa la fecha de ese punto: un cruce de medianoche deja el aviso del día anterior abierto | medium | patch | Real: `geofences.ts` inserta con `originTime: since` y `point.pointId`; la resolución usa `localDate` del punto actual. `E05-REQ-26` pide hora y punto coherentes y `E05-REQ-33` la entrada del día. Se escribe con la hora del punto que completa la permanencia y una sola vez por estancia |
| 2 | Una unidad que permanece días en el corralón recibe el aviso nocturno cada noche y lo cierra en el siguiente punto: la `entrada` se escribe una sola vez por estancia | medium | patch | Real: `daily.ts` busca una `entrada` con fecha de hoy y `geofences.ts` no repite la fila; en el siguiente punto la resolución vuelve a cerrar. El chequeo nocturno excluye a la unidad cuyo estado de corralón sigue `inside` |
| 3 | El primer punto de un viaje ya fuera del corredor escribe una `salida` sin `entrada` previa, y la prueba unitaria asertaba una llave que nunca existe | medium | patch | Real: `continuing` es falso también sin estado y la rama graba el cruce; `geofences.test.ts` busca `corredor:1` cuando la llave real es `corredor:<tripId>:<version>`. Se graba el cruce solo en el paso dentro→fuera y se corrige la aserción |
| 4 | La resolución manual bloquea la alerta y después toma el contador del flujo, al revés que la apertura: inversión de orden de bloqueo entre la ingesta y la resolución | medium | patch | Real: `resolveAlertManually` hace `SELECT … FOR UPDATE` y luego `nextSeq`; `openAlert` y la resolución automática toman el `seq` primero. Se toma el número antes y se decide con `UPDATE … WHERE status='activa'`, sin bloqueo explícito |
| 5 | El dueño ve `Atender` y `Falso positivo` en `/monitoreo`, pero resolver es solo del supervisor | low | patch | Real: `MonitoreoPage` pinta las acciones para todo el que ve la pantalla y `App.tsx` admite `dueno`; la ruta responde 403. Se ocultan las acciones para quien no es supervisor |
| 6 | Las salidas de parada se buscan sobre todas las filas `parada:%` acumuladas de la unidad, y una parada de un viaje cerrado nunca recibe su `salida` | medium | patch | Real: `evaluateStopExits` consulta por `unit_id` y prefijo; el estado no se limpia y crece con la vida de la unidad. Se acota la consulta a las paradas del viaje abierto y la limpieza de filas viejas queda diferida a la 5.5, que es la dueña del cierre |
| 7 | `GET /telemetry/alerts` combina un cursor `since` por `seq` con orden por hora de origen y un `limit`: una página truncada pierde alertas que el cursor ya no devuelve | medium | patch | Real: `loadAlertList` ordena por `origin_time` y corta por `limit` aunque filtre `seq > since`. Con `since` se ordena por `seq`; sin él, por hora de origen |
| 8 | En el arranque manual, `startTripAndWarn` re-deriva el viaje por la fecha operativa de la hora indicada y puede no encontrarlo (salida después de medianoche), saltándose el aviso de arranque mudo | medium | patch | Real: `start-trip.ts` ignora el viaje que E02 acaba de arrancar y `startTripByUnit` filtra por `operational_date` de `occurredAt`. El handler de `depart` evalúa el aviso con el viaje conocido; el camino de telemetría conserva el helper |


## Design Notes

- **Evaluación después del avance.** Solo un punto válido que avanza `unit_live_position` se evalúa: los atrasados y los cubiertos por el localizador no abren alertas ni evidencia (`INV-6`). Corre dentro de la transacción del punto; el arranque, que vive en otra transacción de E02, se dispara después del commit.
- **Qué evalúa cada geocerca.** Corredor, parada y demora solo con el viaje `en_curso` (un viaje `asignado` en el patio no puede «salirse del corredor»); el corralón se evalúa siempre para poder arrancar. Sin versión vigente o con geometría de menos de dos puntos no se evalúa corredor; sin `eta_at` no se abre demora.
- **Compuerta del arranque.** El evaluador exige `origin_time >= planned_departure_at − 60 min` y la misma fecha operativa que usa `startTripByUnit`; si el viaje ya está `en_curso` no hay señal ni aviso.
- **Desviación registrada de `AD-34`.** El ingestor (api y worker) escribe **solo** `trip_live.next_stop_id` y `seq`, que no dependen de OSRM; `eta_at`, `delay_minutes`, `distance_remaining_m`, `coverage_ratio` y `computed_at` siguen siendo de `apps/api` y de la historia 5.4. Se anota como desvío en `deferred-work.md` para que el arquitecto enmiende `AD-34`.
- **Llaves de `dedupe_key`:** `corredor:<tripId>:<version>:<epoch de la salida>`, `demora:<tripId>:<tripStopId>`, `arranque:<tripId>`, `corralon:<unitId>:<YYYY-MM-DD>`. La resolución automática del corredor busca la activa por prefijo `corredor:<tripId>:<version>:`; la del corralón, por la llave del día.
- **Resolución.** `atendido` deja `resuelta`; `falso_positivo`, `descartada`; ambas guardan autor, hora y nota, toman `seq` y llegan por el flujo. La automática deja autor nulo y lo dice en la nota; la decisión se lee del estado, porque `TelemetryAlert` no tiene campo `resolution`.
- **Sin superficie nueva en `/despacho`:** las alertas son de E05 y viven en `/monitoreo`; la franja de E02 sigue con sus avisos.
- **Corralón.** Sin fila no se evalúa y no se crea: la migración lo siembra cuando el centro ya existía y su edición es de E09 (`AD-39`); el estado de ingesta ya declara la ausencia.

## Verification

**Commands:**
- `pnpm --filter @geokontrol/telemetry test` — esperado: distancia a polilínea, histéresis de entrada, llaves y compuerta de arranque en verde.
- `pnpm --filter @geokontrol/api test` con `TEST_DATABASE_URL` — esperado: evidencia, dedupe, resolución, arranque por salida (y la salida temprana que no arranca), arranque mudo, demora, corralón y no corralón contra PostgreSQL real.
- `pnpm --filter @geokontrol/worker test` — esperado: aviso nocturno idempotente y arranque desde el barrido.
- `pnpm --filter @geokontrol/web test` — esperado: lista de alertas, resolución con decisión y nota, y descuento del conteo.
- `pnpm -r typecheck` y `pnpm build` — esperado: sin errores en core, telemetry, api, worker y web.

**Manual checks (if no CLI):**
- Con un viaje asignado y una unidad en el corralón, mover el punto fuera del radio: el viaje pasa a `en_curso` sin bitácora. Salir del corredor abre una sola alerta y volver la resuelve. Entrar al radio de la siguiente parada resuelve su demora sin mover pedidos. Un viaje arrancado mudo abre su aviso, y un día sin entrada al corralón abre el suyo.
