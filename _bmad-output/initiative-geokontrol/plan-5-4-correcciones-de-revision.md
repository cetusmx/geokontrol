---
title: 'Correcciones de la revisión de la 5.4'
type: bugfix
ticket: ''
created: '2026-12-13'
status: built
baseline_revision: '21e25dc3d38a8fa2bbffdf58d9144f8d95c8de8d'
route: 'full'
route_source: 'auto'
risk: 'medium'
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-jornada-de-la-unidad-y-viaje-en-vivo-plan.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E05-REQ-40, E05-REQ-41, E05-REQ-42, E05-REQ-43, E05-REQ-44, E05-REQ-45, E05-REQ-46; INV-1, INV-9, INV-10, INV-13

**Problem:** La revisión de la 5.4 encontró que el avance de parada de la 5.3 deja las métricas del ETA de la parada anterior en `trip_live` (y el guard de 60 s las publica con el id nuevo); la limpieza de la foto nunca aplica; la consulta de alertas de la jornada no tiene índice; el viaje cerrado desaparece del flujo sin que el panel lo note; el intervalo del vivo no se detiene ni se prueba; y la deduplicación con puntos sin fix, el tope del track y el `session_peek` del vivo no están cubiertos.

**Approach:** Limpiar las métricas cuando cambia la parada (dueño: 5.3), añadir el índice de alertas, corregir la limpieza y el desfase de sesión/tiempo del vivo, tratar la desaparición de un viaje como transición, optimizar y rotular la distancia, permitir leer unidades inactivas, y cerrar las pruebas que hoy no observan las reglas.

## Boundaries & Constraints

**Always:** el plan y `trip_stops.eta_at` no se tocan (`INV-10`); el ETA y la demora se calculan en el backend (`INV-13`); una métrica sin evidencia se marca incompleta (`INV-9`); la fuente se declara en cada punto (`INV-1`); el `seq` solo se consume cuando una proyección cambia (`AD-32`).

**Never:** no cambiar el contrato del flujo ni de la jornada; no tocar el cierre ni el veredicto (5.5); no reimplementar la geometría ni el ETA planeado.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E05-REQ-44 | STOP_ADVANCE | La unidad entra a la parada viva y el ingestor avanza | Las métricas de la parada anterior se limpian; el vivo no publica un ETA ajeno | Sin error |
| E05-REQ-44 | PHOTO_STALE | La parada guardada ya no existe | El vivo devuelve el id observado con campos nulos y lo limpia una vez | Sin error |
| E05-REQ-45 | CONCURRENT | Dos consultas simultáneas del mismo viaje | Una sola llamada a OSRM y una sola escritura | Sin error |
| E05-REQ-45 | STALE_POSITION | Posición viva de hace horas | Devuelve la foto guardada y no calcula desde una posición vieja | Sin error |
| E05-REQ-41 | ALERTS_INDEX | Jornada con alertas de muchas unidades | La consulta usa índice por unidad y hora de origen | Sin error |
| E05-REQ-46 | NO_PLAN_ETA | Parada con `eta_at` nulo y posición viva | ETA calculado y `delayMinutes` nulo | Sin error |
| E05-REQ-43 | NO_FIX | Localizador sin fix y teléfono válido | El teléfono es presencia; el sin fix queda en `entries` como corroboración | Sin error |
| E05-REQ-42 | CLOSED_TRACK | Track de un viaje cerrado con puntos posteriores | Solo los puntos dentro de `[started_at, closed_at)` | Sin error |
| E05-REQ-40 | INACTIVE_UNIT | Jornada de una unidad dada de baja | Se sirve con su historia; `404` solo si no existe | Sin error |
| INV-9 | DISTANCE_GAP | Dos puntos preferidos separados por horas | No se suma ese salto; la distancia se rotula como línea recta | Sin error |

</frozen-after-approval>

## Code Map

- `packages/telemetry/src/geofences.ts:484-499` — `advanceNextStop`; al cambiar de parada hay que limpiar las métricas que describen la anterior.
- `infra/migrations/202612110004_telemetry_geofences_alerts.sql:80-83` — índices de `alerts`; falta `(unit_id, origin_time DESC)`.
- `apps/api/src/telemetry/trip-live.ts:148-163,261-291,347-364` — parada viva, limpieza y escritura condicional.
- `apps/api/src/telemetry/journey.ts:292-298,409,498-506` — unidad inactiva, `preferred` y distancia.
- `packages/core/src/schemas.ts:288-350,1819-1838` — medianoche en zona y fecha de la jornada.
- `apps/web/src/pages/MonitoreoPage.tsx:645,686,698-755,1126-1140; lib/datetime.ts:63-80; lib/api.ts getTripTrack` — fecha por defecto, transición del viaje, intervalo del vivo, fecha vacía, helper duplicado y cliente muerto.
- `apps/web/src/pages/dispatch/PlanMap.tsx:83-114,236-242` — clave de encuadre y `legCount`.
- `apps/api/test/telemetry-journey.test.ts`, `apps/api/test/api.integration.test.ts`, `apps/web/test/monitoreo.test.tsx` — pruebas a ampliar.

## Tasks & Acceptance

**Execution:**
- [x] `packages/telemetry/src/geofences.ts` — `advanceNextStop` limpia `eta_at`, `delay_minutes`, `distance_remaining_m`, `point_origin_time` y `coverage_ratio` al cambiar la parada, conservando el `seq`; una métrica pertenece a una parada y no sobrevive al avance — `E05-REQ-44`.
- [x] `infra/migrations/202612110009_alerts_unit_time.sql` — índice `alerts_unit_time_idx (unit_id, origin_time DESC)` con su `down`; suma a `MIGRATION_FILES` y a la lista de versiones — `E05-REQ-41`.
- [x] `apps/api/src/telemetry/trip-live.ts` — la limpieza usa el id observado (no `null`); una guarda en proceso por viaje evita dos cálculos concurrentes; una posición viva con más de quince minutos devuelve la foto guardada sin calcular — `E05-REQ-44`, `E05-REQ-45`.
- [x] `apps/api/src/telemetry/journey.ts` — sirve unidades inactivas (solo `404` si no existen); al sumar distancia ignora saltos de más de quince minutos entre puntos y la pantalla lo rotula «en línea recta» — `E05-REQ-40`, `INV-9`.
- [x] `packages/core/src/schemas.ts` — `JourneyDateSchema` propio; la medianoche en zona se resuelve a fixpoint acotado y se comprueba `to > from`; `entrega` queda documentada como reservada — la fecha no hereda la semántica de despacho.
- [x] `apps/web/src/pages/MonitoreoPage.tsx`, `lib/datetime.ts`, `lib/api.ts` — el intervalo del vivo se detiene si el viaje no está en curso, se pausa con la pestaña oculta, duplica el retardo tras fallos y limpia el error al volver; la fecha vacía conserva la última y no acepta futuras; la presencia se rotula `preferred && valid`; se importa `getTodayInTimezone` de core y se retira el helper y el cliente del track si no tienen consumidor — el panel no miente ni sondea de más.
- [x] `apps/web/src/pages/dispatch/PlanMap.tsx` — encuadre por intención (centro + `fitToken`) cuando el consumidor lo pide, para que un refresco de la jornada no reencuadre — no rompe el encuadre del despacho.
- [x] `apps/api/test/*`, `apps/web/test/*` — pruebas: punto sin fix en la deduplicación y en presencia, track de viaje cerrado, vivo sin ETA planeado (con posición), `expires_at` intacto en `/live`, escritura rechazada por foto más nueva y parada distinta, intervalo del vivo disparado, fixtures de la 5.4 anclados a la mañana local, y la transición por desaparición del viaje.

**Acceptance Criteria:**
- E05-REQ-44: WHEN el ingestor avanza la parada, the system shall no publicar las métricas de la parada anterior con el id nuevo.
- E05-REQ-44: WHEN la parada guardada ya no existe, the system shall devolver sus campos vivos nulos y limpiar la foto una sola vez.
- E05-REQ-45: WHEN dos consultas coinciden, the system shall hacer una sola llamada a OSRM y una sola escritura.
- E05-REQ-45: WHEN la posición viva tiene más de quince minutos, the system shall no recalcular desde ella.
- E05-REQ-46: WHEN la parada no tiene ETA planeado, the system shall calcular el ETA vivo y dejar la demora nula.
- E05-REQ-43: WHEN el único localizador cercano no tiene fix, the system shall mantener el teléfono válido como presencia.
- E05-REQ-42: WHEN se pide el track de un viaje cerrado, the system shall cortar en `closed_at`.
- E05-REQ-40: WHEN la unidad está dada de baja, the system shall servir su jornada.
- E05-REQ-41: WHEN la jornada lee alertas, the system shall usar el índice por unidad y hora de origen.
- INV-9: WHEN dos puntos preferidos están separados por horas, the system shall no sumar el salto y rotular la distancia.

## Implementation Notes

- **La métrica pertenece a la parada (E05-REQ-44).** `advanceNextStop` toma su `seq` como siempre y, en la rama de actualización, pone `eta_at`, `delay_minutes`, `distance_remaining_m`, `point_origin_time` y `coverage_ratio` en `NULL`. El `seq` sí se escribe: el cambio de parada viaja por el flujo (`AD-32`). Sin `point_origin_time`, `shouldRecompute` de la 5.4 encuentra el motivo para recalcular y el ETA nuevo es de la parada nueva. Es un cambio de escritor que hay que leer junto a `AD-34`: el ingestor también escribe `trip_live`, pero solo la parada y este borrado; el ETA sigue siendo del `api`. La prueba del doble exige que la sentencia ponga **cada** una de las cinco columnas en `NULL` y que el `seq` se consuma.
- **Limpieza con el id observado (E05-REQ-44).** La rama sin próxima parada de `loadTripLive` escribe la foto con `stored.next_stop_id`, no con `null`: la condición `trip_live.next_stop_id IS NOT DISTINCT FROM EXCLUDED.next_stop_id` exige la misma parada y con `null` la limpieza nunca aplicaba. La respuesta publica ese id observado con los campos vivos nulos, y la segunda lectura ya no escribe porque `hasLiveValue` es falso. Efecto colateral deliberado: `computedAt` viaja nulo cuando la fila no tiene métricas vivas, porque fecha un cálculo y no una escritura de limpieza.
- **Una consulta, un cálculo (E05-REQ-45).** `loadTripLive` se envuelve con un `Map` de promesas en vuelo por `tripId`: la segunda consulta simultánea espera la foto de la primera y no abre otro cálculo. Es estado de instancia; entre procesos la última palabra sigue siendo la escritura condicional (`computed_at` más nueva y misma parada).
- **Fuera de curso no hay foto.** Un viaje `asignado`, `cerrado` o `cancelado` no tiene una proyección vigente: `finishStoredPhoto` limpia una sola vez la foto guardada —con el id observado, el mismo camino que la limpieza sin próxima parada— y publica sus campos vivos nulos. El lector del flujo (`toTripLive`) usa el mismo criterio para `computedAt`: una fila sin métricas no fecha un cálculo, así que el snapshot, los deltas y `/live` no discrepan sobre una foto limpia.
- **Posición vieja, ETA viejo (E05-REQ-45).** Una `unit_live_position` con más de `DEVICE_REPORTING_WINDOW_MINUTES` (15, el `device_reporting_window_minutes` del contrato) devuelve la foto guardada sin llamar a OSRM ni escribir. La constante es la misma que usa la distancia de la jornada, para no inventar un segundo «quince minutos» en el sistema.
- **Distancia honesta (INV-9).** La suma de la jornada ignora el segmento cuando sus dos puntos están separados por más de quince minutos —un hueco sin telemetría, no trayectoria— y la pantalla rotula siempre la suma «en línea recta», para no confundirla con el kilometraje ruteado del plan.
- **Fecha de la jornada (`E05-REQ-40`).** `JourneyDateSchema` valida `YYYY-MM-DD` y día calendario real sin heredar el día operativo de E02; `zonedMidnightUtc` se resuelve a punto fijo acotado (cuatro pasadas) y `dayRangeInTimezone` rechaza un `to <= from` en vez de servir una ventana vacía. `entrega` queda documentada como entrada reservada del vocabulario de la línea de tiempo.
- **Panel sin ruido (`E05-REQ-40`, `E05-REQ-45`).** El sondeo del vivo pasa de `setInterval` a un `setTimeout` encadenado con guarda de lectura en vuelo —una sola cadena: la vuelta a la pestaña no abre otra—; se detiene cuando `/live` ya no dice `en_curso`, se pausa con `document.hidden` (y lee en el acto al volver), duplica el retardo tras un fallo con tope de cinco minutos y limpia el error en la primera lectura buena. El cierre *no* llega por el flujo —solo publica viajes activos—, así que es la foto viva la que manda releer la jornada, una vez por viaje. La fecha del selector se recalcula al volver a la pestaña y al elegir fecha (una pantalla abierta tras la medianoche puede elegir el día nuevo), rechaza vacío y futuro y conserva la última válida. La presencia de un punto se rotula `preferred && valid`: un localizador sin fix es corroboración. La trayectoria se parte donde hay un hueco de más de quince minutos, igual que la distancia, para no dibujar un recorrido que la unidad no hizo. Una unidad dada de baja se declara en el panel. `getTodayInTimezone` se importa del core y se retiran `todayInTimezone` y `getTripTrack`, que quedaron sin consumidor.
- **Encuadre por intención (`E05-REQ-40`).** `PlanMap` acepta `fitMode: 'intent'`: la clave de encuadre pasa a ser centro más `fitToken`, así que una relectura de la jornada que trae otra ruta no mueve el mapa. El despacho no pasa la prop y conserva la clave por geometría.
- **Verificación (2026-12-13).** Pasada completa: `@geokontrol/core` 23/23, `@geokontrol/telemetry` 96/96, `@geokontrol/worker` 42/42, `@geokontrol/web` 180/180 y `@geokontrol/api` 234/235 contra PostgreSQL 18 desechable (`TEST_DATABASE_URL`); `pnpm -r typecheck` y `pnpm build` limpios. Tras la revisión de implementación: `telemetry-journey.test.ts` 30/30, `geofences.test.ts` 21/21, `monitoreo.test.tsx` 32/32 e `infra`+`telemetry-stream`+`api.integration` 98/99, con typecheck de `core`, `telemetry`, `api` y `web` limpio. El único rojo sigue siendo `api.integration.test.ts > supports E02-S5 trip life cycle`, el caso de E02 dependiente del reloj (`minutesLate` de un viaje con salida fija al mediodía), documentado como ajeno en las historias 5.1, 5.3 y 5.4.

## Plan Change Log

- 2026-12-13 — Revisión de implementación. La transición de cierre sale de `/live` y no de una desaparición del flujo: el flujo solo publica viajes activos, así que un viaje cerrado no emite nada y el panel se enteraba nunca; se relee la jornada una vez por viaje cuando la foto deja de decir `en_curso`, y la prueba lo conduce por esa respuesta. El sondeo encadenado gana guarda de lectura en vuelo para que la visibilidad no abra una segunda cadena. `finishStoredPhoto` limpia también la foto de un viaje `cerrado`/`cancelado` y `toTripLive` enmascara `computedAt` con el mismo criterio que `/live`. La migración `202612110009` fija `lock_timeout` antes del índice para no bloquear la ingesta sin límite. La fecha de hoy se recalcula al volver a la pestaña y al elegir fecha; la trayectoria se parte en los huecos que la distancia ya excluía; una unidad dada de baja se declara en el panel; y el fixture de la jornada vuelve a atar la hora del cruce de geocerca con la de su punto.

- 2026-12-13 — Implementación de la pasada. El índice de alertas vive en una migración nueva (`202612110009_alerts_unit_time.sql`) para que llegue a las instalaciones ya migradas, y entra en `MIGRATION_FILES` y en la lista de versiones de la guarda. La limpieza del vivo reutiliza `writeTripLive` con el id observado en vez de una segunda sentencia, y `computedAt` deja de viajar cuando la fila no tiene métricas vivas. La guarda de concurrencia es un `Map` de promesas por viaje en `apps/api`, no un candado en base: el plan pedía «una guarda en proceso». El panel cambia `setInterval` por `setTimeout` encadenado porque el plan exige pausar y duplicar el retardo, y añade `fitMode` a `PlanMap` con `geometry` por defecto para no tocar el despacho. Los fixtures del vivo se anclan al reloj (`now` menos dos minutos) para que la regla de quince minutos no los invalide, y el viaje cerrado de la suite real se ancla a la mañana local del día consultado.

## Review Triage Log

- 2026-12-13 — lente `quick` (1 pase). Conteo: high 0 · medium 6 · low 5 · false 0 · maybe-false 0 · defer 2.

| # | Hallazgo | Veredicto | Ruta | Evidencia |
|---|---|---|---|---|
| 1 | La relectura de la jornada por desaparición del viaje no puede dispararse en producción: el flujo no emite `cerrado` ni remociones | medium | patch | Real: `loadTrips` filtra activos y el cliente hace `upsert`; la prueba emite un `snapshot` o un `trip` cerrado que el backend no produce. Se dispara la relectura cuando `/live` deja de decir `en_curso` |
| 2 | El sondeo encadenado puede abrir dos cadenas: la visibilidad llama a `load()` con una petición en vuelo y `timer` ya nulo | medium | patch | Real: `load()` anula `timer` al entrar y `schedule()` no limpia el anterior. Guarda de vuelo y limpieza antes de encadenar |
| 3 | Un viaje cancelado conserva su ETA aunque la parada quedó nula | medium | patch | Real: la limpieza solo corre para `en_curso`; con `cancelado` y parada borrada se publica ETA sin parada. Se limpia con el id observado y se devuelven campos nulos |
| 4 | El flujo y `/live` discrepan en `computedAt`: `toTripLive` no enmascara | medium | patch | Real: la limpieza deja `computed_at` y el flujo publica una fecha para una foto sin métricas. Se enmascara igual que en `buildStatus` |
| 5 | La guarda anti-abanico es por instancia y el criterio pide una sola llamada a OSRM | low | defer | Ya registrado: con dos procesos de `api` la escritura condicional evita pisar la foto, no el cálculo; el despliegue actual es un solo proceso. Se mantiene diferido |
| 6 | El índice de alertas se crea sin `lock_timeout` | medium | patch | Real: `CREATE INDEX` bloquea `alerts` en el camino de ingesta; la migración anterior ya usa `lock_timeout` para eso. Se añade `SET LOCAL lock_timeout` |
| 7 | `todayDate` se congela al montar: pasada la medianoche el selector no puede elegir el día en curso | low | patch | Real: `useMemo(..., [])`. Se recalcula al volver la visibilidad y al cambiar la fecha |
| 8 | La unidad dada de baja se puede leer por API pero ninguna pantalla lo dice | low | patch | Real: el comentario afirma que la pantalla lo declara y no lo hace. Se muestra una nota en el panel cuando `unit.isActive` es falso |
| 9 | La prueba del avance de parada no observa las cinco columnas ni la conservación del `seq` | medium | patch | Real: el doble pone todo a nulo cuando el SQL contiene `eta_at = NULL`, así que omitir las demás pasa. Se asertan las columnas del `SET` y el `seq` |
| 10 | El trazo del mapa une los puntos que la distancia excluye | low | patch | Real: la cifra ignora saltos de más de 15 min y la polilínea los dibuja. Se parte el trazo en el hueco |
| 11 | El comentario de `advanceNextStop` sigue diciendo que el ETA es solo del api | low | patch | Real: la función ahora limpia métricas. Se corrige el comentario y se registra el cambio de escritor en el plan |
| 12 | La guarda en proceso se indexa solo por viaje y comparte errores | low | defer | En producción un viaje se consulta con el mismo reloj y un error se propaga al segundo lector; el acoplamiento es de pruebas. Se anota |
| 13 | El fixture movió un punto y dejó una entrada de geocerca 34 min antes de su punto | low | patch | Real: el evento `parada:` conserva `point_id` de un punto anterior. Se ajusta el fixture |


## Design Notes

- **La métrica pertenece a la parada.** `advanceNextStop` limpia las métricas al cambiar `next_stop_id`; el lector nunca tiene que adivinar si un ETA es de la parada actual. La limpieza de una foto huérfana usa el id observado, no `null`.
- **Una consulta, un cálculo.** La guarda en proceso por viaje evita el abanico de OSRM cuando varios supervisores miran el mismo viaje; la escritura condicional sigue siendo la última palabra entre procesos.
- **Posición vieja, ETA viejo.** Un `unit_live_position` con más de quince minutos no sirve para proyectar: se devuelve la última foto y la pantalla la declara con su hora.
- **Distancia honesta.** La suma ignora saltos de más de quince minutos y se rotula «en línea recta», para no compararla con el kilometraje ruteado del plan (`INV-9`).
- **Encuadre por intención.** `PlanMap` encuadra por `fitToken` cuando el consumidor no quiere que la geometría lo mueva; el despacho conserva su comportamiento.

## Verification

**Commands:**
- `pnpm --filter @geokontrol/telemetry test` — esperado: avance de parada sin métricas viejas.
- `pnpm --filter @geokontrol/api test` con `TEST_DATABASE_URL` — esperado: jornada, vivo, índice, track cerrado y pruebas nuevas.
- `pnpm --filter @geokontrol/web test` — esperado: panel, intervalo, fecha y distancia.
- `pnpm -r typecheck` y `pnpm build` — esperado: sin errores.

**Manual checks (if no CLI):**
- Con un viaje en curso, entrar a la parada viva: la tarjeta pasa a la siguiente sin mostrar el ETA de la anterior. Cerrar el viaje con la pantalla abierta: la tarjeta deja de sondear y la jornada se relee. Dejar la pestaña oculta: el sondeo se pausa.
