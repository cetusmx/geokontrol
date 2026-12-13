---
title: 'Jornada de la unidad y viaje en vivo'
type: feature
ticket: '4'
created: '2026-12-13'
status: built
baseline_revision: '698b69e118b7d51637c587edbc5a0db609bf3dc2'
route: 'full'
route_source: 'auto'
risk: 'medium'
review: 'quick'
review_source: 'pinned'
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml'
  - '_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md'
  - '_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E05-REQ-40, E05-REQ-41, E05-REQ-42, E05-REQ-43, E05-REQ-44, E05-REQ-45, E05-REQ-46; INV-1, INV-9, INV-10, INV-11, INV-13, INV-15; OKR-1

**Problem:** La posición viva, las geocercas y las alertas ya existen, pero el supervisor no puede reconstruir la jornada de una unidad ni ver el ETA vivo de un viaje: `trip_live` solo tiene la próxima parada y la jornada no tiene lector.

**Approach:** Componer la jornada en el backend (viajes, puntos con la preferencia de fuente aplicada, geocercas, alertas y bitácora, ordenados por hora de origen) y la trayectoria de un viaje; calcular el ETA vivo en `apps/api` con OSRM y escribirlo en `trip_live` como máximo cada 60 s o tras 200 m, sin tocar el plan; y abrir en `/monitoreo` el panel de jornada con el viaje en vivo.

## Boundaries & Constraints

**Always:** INV-1 cada punto declara su fuente también al leer; INV-9 una métrica sin evidencia se muestra incompleta, nunca como completa; INV-10 la ruta planeada y `trip_stops.eta_at` no se tocan; INV-11 solo el backend consulta OSRM; INV-13 el ETA y la demora se calculan en el backend; INV-15 toda consulta queda en el despliegue. El ETA vivo lo escribe solo `apps/api`; el worker no lo calcula.

**Never:** sin veredicto ni cierre (historia 5.5); sin recalcular el ETA planeado (`AD-27`); sin borrar ni ocultar el punto del teléfono cubierto (`AD-31`); sin cálculos de ETA o distancia en la pantalla; sin tocar el camino de escritura de la telemetría ni el `next_stop_id` del ingestor; sin inventar entregas que E05 no produce.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E05-REQ-40 | JOURNEY_MIX | Unidad con dos viajes, puntos, geocercas, alertas y bitácora en el día | Viajes, puntos y `entries` ordenados por hora de origen | Sin error |
| E05-REQ-41 | JOURNEY_30D | Treinta días de puntos sembrados, con partición del mes anterior | La jornada del día responde en menos de un segundo, medida en servidor | Sin error |
| E05-REQ-42 | TRACK_ORDER | Puntos de un viaje recibidos desordenados; viaje `asignado` | Ordenados por hora de origen con su fuente; `asignado` devuelve lista vacía | Sin error |
| E05-REQ-43 | PHONE_BOUNDARY | Teléfono a 40 s y 30 m del localizador, cruzando el borde del día | Fuera de `points` (presencia) y en `entries` como corroboración | Sin error |
| E05-REQ-44 | LIVE_FIRST_LEG | Viaje en curso sin fila previa en `trip_live` | Próxima parada derivada de la evidencia; ETA escrito sin tocar el plan | Sin error |
| E05-REQ-45 | LIVE_THROTTLE | Dos consultas sin movimiento y una tras 250 m | La segunda no recalcula; la tercera sí | Sin error |
| E05-REQ-46 | LIVE_DELAY | Llegada proyectada 25 min después del ETA planeado | `delayMinutes: 25` | Sin error |
| INV-9 | ROUTE_DOWN | OSRM no responde con un ETA previo guardado | Devuelve el último ETA guardado y no lo borra | Sin error |
| INV-13 | NO_PLAN_ETA | Parada sin `eta_at` o sin ruta | Campos vivos nulos; cobertura nula marcada incompleta | Sin error |
| INV-15 | FORBIDDEN | Vendedor u operador consultan las tres rutas | `403 FORBIDDEN` | Sin error |

</frozen-after-approval>

## Code Map

- `infra/migrations/202612110002_telemetry_points.sql:5-31` — `telemetry_points` particionada, `telemetry_points_unit_time_idx (unit_id, origin_time DESC)` por partición; la ventana del día se sirve por rango.
- `infra/migrations/202612110003_telemetry_live.sql:7-60` — `unit_live_position`, `trip_live`; `point_origin_time` es una hora, no una coordenada.
- `infra/migrations/202612110004_telemetry_geofences_alerts.sql:28-83` — `geofence_events (unit_id, origin_time DESC)`; `alerts` con índice por `trip_id`, sin `(unit_id, origin_time)`.
- `infra/migrations/202612090002_dispatch_shipments.sql:39-50` — `dispatch_events` con `entity_type` trip/shipment; `202612090003_dispatch_trips.sql:2-120` — `trips` (sin `close_source`), `trip_stops`, `trip_planned_routes`.
- `apps/api/src/routing/osrm-client.ts:179-297` — `route({originLat,originLng,destLat,destLng})` devuelve `etaSeconds|distanceMeters` o un `outcome` sin lanzar; `:336-352` — `plan()` para varios puntos.
- `apps/api/src/app.ts:139-151,179-186` — el cliente OSRM se construye ahí y hoy no se pasa a `telemetryRoutes`.
- `apps/api/src/dispatch/trips.ts:1143-1270` — `loadTripDetail` con paradas, ruta vigente y bitácora (`entity_type='trip'`); `:1881-1959` — `listTrips` por fecha operativa.
- `apps/api/src/dispatch/plan.ts:94-99,115-183` — `isRoutableStop` y composición del ETA planeado (no se toca).
- `packages/telemetry/src/geofences.ts:484-499,580-621` — el ingestor escribe `next_stop_id`/`seq` solo al entrar a una parada; `nextStopFromProjection` es el fallback por evidencia.
- `packages/telemetry/src/geo.ts:22-118` — `haversineMeters`, `distanceMeters`, `isPreferred` (90 s / 50 m, ventana simétrica).
- `packages/core/src/schemas.ts:768-774,1160-1177,1609-1623` — `CatalogUnit`, `DispatchEvent`, `TripLiveStatus`; `:259-281` — fechas en la zona de la app (falta el rango UTC del día).
- `apps/api/src/telemetry/routes.ts:444-560` — registro de telemetría y roles; `live-queries.ts:317-360` — lectura de `trip_live`.
- `apps/web/src/pages/MonitoreoPage.tsx:163-200,567-723` — fila de unidad sin selección, tabla y `PlanMap`; `pages/dispatch/PlanMap.tsx:48-98,124-157` — props, `buildPlanFitKey` y piernas.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/schemas.ts` — `JourneyQuerySchema` (`date?`), `JourneyEntrySchema` (`kind`, `originTime`, `payload` con `preferred` cuando es punto), `JourneyPointSchema` **sin** `preferred` (solo preferidos), `UnitJourneySchema` (`unit`, `date`, `trips` con `plannedRoute` y `closeSource`), `TripTrackSchema`, `CLOSE_SOURCES` y `dayRangeInTimezone(tz, date)` que devuelve `from`/`to` en UTC — contrato de jornada y ventana sargable.
- [x] `apps/api/src/telemetry/journey.ts` — unidad activa o `404 TELEMETRY_UNIT_UNKNOWN`; viajes del día operativo con ruta vigente (`closeSource` y `verdict` nulos hasta la 5.5); puntos en `[from − 90 s, to + 90 s)` para decidir con `isPreferred` y emitir solo los de `[from, to)`; `points` solo preferidos; `entries` con todos los puntos (`preferred`), `geofence_events`, alertas por `origin_time`, viajes (`started_at`/`closed_at`) y `dispatch_events` de esos viajes; orden por hora de origen; `summary` sobre preferidos — `E05-REQ-40`, `E05-REQ-41`, `E05-REQ-43`.
- [x] `apps/api/src/telemetry/trip-track.ts` — puntos en `[started_at, closed_at o ahora)`; si `started_at` es nulo (`asignado`) devuelve lista vacía; `404 TRIP_NOT_FOUND` — `E05-REQ-42`.
- [x] `apps/api/src/telemetry/trip-live.ts` — parada viva: `trip_live.next_stop_id` o, si no hay fila, la primera parada rutable sin entrada (sin escribirla); recalcula si no hay cálculo, si `computed_at` tiene ≥60 s o si la posición viva está a >200 m del punto de `point_origin_time` (buscado en `telemetry_points`); ruta OSRM a la parada; `eta_at`, `delay_minutes`, `distance_remaining_m`, `point_origin_time`, `computed_at` y `seq` tomado antes; escribe con `UPDATE … WHERE computed_at < nuevo AND next_stop_id IS NOT DISTINCT FROM el usado`; si no actualiza, conserva lo guardado — `E05-REQ-44..46`.
- [x] `apps/api/src/telemetry/routes.ts`, `apps/api/src/app.ts` — `osrm` en `TelemetryRoutesOptions` y cableado; `GET /units/:id/journey`, `GET /trips/:id/track` y `GET /trips/:id/live` para `supervisor` y `dueno`, con esquemas y `404` — las tres lecturas del contrato.
- [x] `apps/web/src/pages/MonitoreoPage.tsx`, `apps/web/src/lib/api.ts` — seleccionar la unidad abre su jornada (fecha por defecto hoy): línea de tiempo de `entries`, mapa con la trayectoria preferida y la ruta planeada del día, y tarjeta del viaje en vivo (próxima parada, ETA, demora, distancia y cobertura marcada incompleta); se relee al cambiar la parada viva o cada minuto, no por su propio `seq`; estados de carga, vacío y error — el supervisor ve y abre la jornada.
- [x] `apps/web/src/pages/dispatch/PlanMap.tsx` — prop `tracks` (piernas de trayectoria real) que se dibuja sin entrar en la clave de encuadre; el encuadre solo cambia al seleccionar unidad o fecha — no rompe “encuadra la flota una sola vez”.
- [x] `apps/api/test/api.integration.test.ts`, `apps/api/test/telemetry-journey.test.ts`, `apps/web/test/monitoreo.test.tsx` — matriz completa, con la jornada de treinta días (partición del mes anterior, 1 440 puntos/día, calentamiento y medición en servidor), el borde del día con el par teléfono/localizador, el recálculo (quieta y 250 m), el fallo de OSRM con ETA previo y los 403.

**Acceptance Criteria:**
- E05-REQ-40: WHEN el supervisor abre la jornada de una unidad y una fecha, the system shall devolver viajes, puntos, geocercas, alertas y bitácora compuestos y ordenados por hora de origen.
- E05-REQ-41: WHEN la unidad tiene treinta días de puntos, the system shall responder la jornada del día en menos de un segundo.
- E05-REQ-42: WHEN se consultan los puntos de un viaje, the system shall devolverlos por hora de origen con su fuente.
- E05-REQ-43: WHEN un punto del teléfono está a 90 s y 50 m del localizador, the system shall mostrarlo como corroboración y no como presencia, aunque el borde del día los separe.
- E05-REQ-44: WHEN se consulta el viaje en vivo, the system shall escribir el ETA en `trip_live` sin tocar `trip_stops.eta_at` ni la ruta planeada y sin pisar `next_stop_id`.
- E05-REQ-45: WHEN el ETA se calculó hace menos de sesenta segundos y la unidad se movió menos de doscientos metros, the system shall no recalcularlo.
- E05-REQ-46: WHEN la llegada proyectada supera el ETA planeado de la próxima parada, the system shall informar la demora en minutos contra el umbral de veinte.
- INV-9: WHEN no hay ruta o no hay ETA planeado, the system shall marcar la métrica como incompleta y no inventar un valor.
- INV-13: WHEN el supervisor consulta el viaje en vivo, the system shall recibir ETA y demora calculados por el backend.

## Implementation Notes

- **`points` es el punto efectivo.** `points` lleva los preferidos **y con fix** (`valid`), que es lo que `D-3` llama punto efectivo: un punto sin fix no es presencia aunque su lat/lng exista. El que no califica no desaparece: sigue en `entries` con su `preferred` y su `valid`, y la línea de tiempo lo declara «sin fix».
- **La trayectoria del viaje no aplica la preferencia.** `GET /trips/:id/track` sirve la huella completa —ordenada por hora de origen y con la fuente declarada— porque es la lectura que E08 comparará contra el plan; ocultar ahí el punto del teléfono haría imposible auditar el par. La presencia (jornada y mapa) sí la aplica, y el punto del teléfono nunca define presencia (`AD-31`).
- **La parada derivada se escribe una sola vez.** Sin fila en `trip_live`, la primera parada con pin sin `entrada` se escribe en el `INSERT` —no hay valor previo que pisar y el ETA necesita decir a qué parada pertenece—. En la rama de actualización `next_stop_id` **no** está en el `SET` y la condición exige que sea la misma parada con la que se calculó: la 5.3 lo posee y la 5.4 no lo pisa nunca.
- **ETA vivo solo para `en_curso`.** Un viaje `asignado` no ha salido y uno cerrado ya terminó: la lectura devuelve la foto guardada (o nulos) y no inventa una trayectoria que no está ocurriendo. Cuando la secuencia de paradas termina, la foto se limpia una sola vez para no publicar una demora que ya no existe.
- **La tarjeta del viaje resuelve el nombre de la parada con E02.** El contrato de `TripLiveStatus` solo trae `nextStopId` (un uuid), así que la pantalla lee el detalle del viaje una vez por viaje —no en cada recálculo— para pintar «Parada 3 · Materiales Pérez» y mostrar el ETA planeado junto al vivo como evidencia de `INV-10`. Si esa lectura falla, la tarjeta sigue mostrando ETA, demora y distancia.
- **Relectura de la tarjeta.** Se dispara al cambiar la parada viva (delta `trip` del flujo) o cada minuto; el `seq` de su propia respuesta no la dispara, porque lo mueve cada cálculo y la relectura entraría en bucle.
- **Verificación de esta corrida (2026-12-13).** `@geokontrol/core` 22/22, `@geokontrol/telemetry` 95/95, `@geokontrol/worker` 42/42, `@geokontrol/web` 171/171 y `@geokontrol/api` 217/218 contra PostgreSQL 18 desechable (`TEST_DATABASE_URL`). La jornada del día con treinta días sembrados (43 200 puntos, 1 440 en el día consultado) respondió en **~28 ms** en el servidor, muy por debajo del segundo de `E05-REQ-41`. El único rojo es `dispatch-trips.test.ts > edita paradas y salida con una versión nueva`, ya documentado en las historias 5.1 y 5.3: usa `departureAt = now + 30 min` y el guardián de día operativo de E02 rechaza la salida que cruza la medianoche local; la corrida ocurrió a las 23:4x locales. Ajeno a esta historia. `pnpm -r typecheck` y `pnpm build` limpios.
- **Estabilización de fixtures de la 5.3 (2026-12-13).** Al correr la suite completa pasada la medianoche, dos casos de geocercas de la 5.3 anclados a `Date.now()` fallaron porque la salida caía en un día local y la salida planeada en otro; se anclaron a las 10:00 locales del día en curso (o del anterior si la corrida es antes de esa hora, para no sembrar puntos futuros). El único rojo que queda es el caso de E02 `supports E02-S5 trip life cycle`, que usa una salida fija al mediodía y solo pasa después de las ~12:20 locales; ya estaba documentado en las historias 5.1 y 5.3 y es ajeno a esta historia.
- **Sin comprobación manual en navegador.** El entorno de esta corrida no tiene OSRM de Google Maps ni sesión sembrada; la jornada, la tarjeta viva, el mapa y los estados se cubren con las pruebas de componente (26 en `monitoreo.test.tsx`).

## Plan Change Log

- **Correcciones de la revisión (2026-12-13).** La deduplicación de lectura filtra vecinos por `valid` (como `loadCoveringLocalizer`) y usa una ventana deslizante de ±90 s sobre los localizadores ordenados en vez de comparar contra todos; `trips` se ordena por salida real (nulos al final) con el folio de desempate; la parada guardada sin pin publica su id con ETA, demora, distancia y hora de cálculo nulos en vez de emparejar el ETA anterior; el punto de referencia prefiere localizador con fix y luego cualquier punto con fix; `/trips/:id/live` valida con `session_peek`; la tarjeta usa el estado de `/live`, oculta las métricas fuera de `en_curso`, la jornada se relee cuando el flujo cambia el estado de un viaje y el encuadre se pide cuando la trayectoria ya llegó; la demora se pinta contra el umbral de 20 min de E02 destacando solo el exceso; la prueba de treinta días siembra las dos fuentes y dos alertas (63 ms medidos). Verificación de esta revisión: `@geokontrol/api` 20/20 en `telemetry-journey.test.ts` y 8/8 en la suite real de la jornada, `@geokontrol/web` 26/26 en `monitoreo.test.tsx`, `@geokontrol/core` 22/22 y `@geokontrol/telemetry` 95/95.
- **Fixtures del arranque por salida ancladas a hora local (2026-12-13).** Los tres casos de `Geocercas, arranque y alertas` que comparan la fecha operativa del punto con la del viaje (`arranca el viaje asignado al salir del corralón`, `no arranca cuando la salida ocurre tres horas antes` y `sin corralón no evalúa esa geocerca`) usan `localMorningAnchor()`: 10:00 locales de un día completo en UTC, o el mismo bloque del día anterior si la corrida aún no llega a esa hora para que ningún punto caiga en el futuro y se cuarentene. Las aserciones no cambian. Corrida del archivo completo contra PostgreSQL desechable a las 00:20 locales: **56/57**; el único rojo es `supports E02-S5 trip life cycle…`, prueba de E02 dependiente del reloj por su salida fija a `midday` (documentada, ajena a esta historia).

## Review Triage Log

- 2026-12-13 — lente `quick` (1 pase). Conteo: high 0 · medium 5 · low 5 · false 0 · maybe-false 0.

| # | Hallazgo | Veredicto | Ruta | Evidencia |
|---|---|---|---|---|
| 1 | La deduplicación al leer incluye localizadores sin fix, mientras el ingestor solo cubre con localizadores válidos: un teléfono que sí es presencia puede caer a corroboración | medium | patch | Real: `classifyPoints` arma `localizers` sin filtrar `valid` y `loadCoveringLocalizer` del ingestor filtra `AND valid`; el plan exige la misma regla. Se filtra por `valid` y se compara solo la ventana de ±90 s |
| 2 | Si `next_stop_id` apunta a una parada sin pin, se devuelve el ETA de la parada anterior junto al id de la nueva | medium | patch | Real: `resolveLiveStop` devuelve `null` y la rama de limpieza no puede actualizar porque la parada no coincide; la foto vieja se empareja con la parada nueva. Se devuelve el id guardado con los campos vivos nulos, sin inventar |
| 3 | El ETA no se calcula al empujar un `trip` por el flujo, solo al servir `/live` | low | defer | `AD-34` admite ambos caminos; calcular en el poll del flujo bloquea el lector con OSRM y el plan no lo incluyó. La tarjeta lo calcula al abrir; se anota como deuda del flujo en tiempo real |
| 4 | Un viaje que se cierra con la pantalla abierta sigue mostrándose «en curso» con su último ETA | medium | patch | Real: el flujo hace `upsert` y no poda viajes, la tarjeta no relee la jornada al cerrar y la píldora está fija en «en curso». Se usa el estado de `/live`, se detiene la métrica al cerrar y se relee la jornada al cambiar el estado del viaje |
| 5 | La demora no se expresa contra el umbral de veinte de E02 | low | patch | Real: `E05-REQ-46` y `AD-34` nombran el umbral y la tarjeta pinta igual 3 que 45 minutos. Se muestra el umbral y se marca el exceso |
| 6 | El punto de referencia del guard de 200 m se elige entre dos puntos de la misma hora sin orden | low | patch | Real: la llave única es `(origin_time, content_hash)`, así que teléfono y localizador pueden compartir segundo. Se prefiere el localizador válido y, si no, el válido |
| 7 | El mapa no se encuadra a la jornada cuando llega después del clic y la unidad no tiene ruta planeada | low | patch | Real: el `fitToken` sube al seleccionar, la jornada llega después y `tracks` no entra en la clave. Se sube el token cuando la jornada con trazo termina de cargar |
| 8 | La prueba de rendimiento siembra una sola fuente y no mide el costo de la deduplicación | medium | patch | Real: `classifyPoints` compara teléfono × localizador de todo el día (O(n²)); con 1 440 + 1 440 son ~2 M semiversenos. Se implementa búsqueda por ventana y se siembra el día con ambas fuentes en la prueba |
| 9 | Los viajes se ordenan por folio, no por hora de origen | low | patch | Real: la matriz pide orden por hora de origen; `ORDER BY trip_number` deja un viaje sin arrancar detrás de uno ya iniciado. Se ordena por `started_at` (nulos al final) y folio como desempate |
| 10 | `/live` se consulta cada minuto con la ruta de sesión normal y desliza la sesión | medium | patch | Real: la reconciliación de unidades usa `session_peek` justamente para no extender la sesión; la tarjeta del viaje la extendería cada minuto. Se usa `session_peek` en `/live` |


## Design Notes

- **Jornada compuesta por el backend.** El cliente pinta; no une fuentes (`KR-1.1`). La ventana del día se calcula en `APP_TIMEZONE` y se consulta como rango UTC semiabierto, que es lo que el índice por unidad y hora de origen puede servir.
- **Preferencia de fuente al leer.** Misma `isPreferred` que usa el ingestor, con vecinos ±90 s alrededor de la ventana para no cortar el par en el borde: `points` son los preferidos (presencia y trazo) y `entries` trae todos los puntos con `preferred` en su `payload`; el cubierto no desaparece (`AD-31`, `INV-1`).
- **Trayectoria de la proyección.** La parada viva sale de `trip_live.next_stop_id`; si no hay fila, se deriva de la evidencia igual que el ingestor, sin escribirla. La 5.3 posee `next_stop_id`; la 5.4 nunca lo pisa.
- **Demora del viaje.** `delayMinutes = max(0, round((now + eta) − eta_planeado))` de la próxima parada; sin ETA planeado, sin ruta o sin posición viaja nulo. Cobertura nula hasta la 5.5, marcada incompleta (`INV-9`).
- **Recálculo seguro.** Referencia de distancia: el punto de `(unit_id, point_origin_time)` en `telemetry_points`. La escritura es condicional (`computed_at` más nueva y misma parada) para que dos consultas simultáneas no se pisen; el `seq` tomado antes y no usado queda como hueco inocuo.
- **Fallo de ruteo.** No borra lo guardado: devuelve el último ETA y la pantalla lo marca con la hora en que se calculó; sin cálculo previo, campos nulos.
- **Sin pantalla nueva.** La jornada y el viaje en vivo viven en `/monitoreo`, que sigue sin diseño de épica: se reutilizan `data-table`, `detail-drawer`, `status-pill` y `PlanMap` con la paleta de `DESIGN.md`.

## Verification

**Commands:**
- `pnpm --filter @geokontrol/api test` con `TEST_DATABASE_URL` — esperado: jornada, track, fuente preferida, ETA, recálculo, fallo de OSRM y rendimiento de treinta días en verde.
- `pnpm --filter @geokontrol/web test` — esperado: selección de unidad, jornada, mapa y tarjeta del viaje en vivo.
- `pnpm -r typecheck` y `pnpm build` — esperado: sin errores en core, telemetry, api, worker y web.

**Manual checks (if no CLI):**
- Abrir `/monitoreo`, seleccionar una unidad con viajes del día: la línea de tiempo y el mapa muestran puntos, cruces, alertas y bitácora por hora de origen; abrir el viaje en curso muestra la próxima parada con su ETA y minutos de demora, y el ETA planeado de las paradas no cambia.
