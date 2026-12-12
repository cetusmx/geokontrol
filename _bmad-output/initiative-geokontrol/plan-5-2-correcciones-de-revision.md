---
title: 'Correcciones de la revisión de la 5.2'
type: bugfix
ticket: ''
created: '2026-12-12'
status: built
baseline_revision: '664e44d747af846df864f6c1337e27ec65c9c1da'
route: 'full'
route_source: 'auto'
risk: 'medium'
review: 'quick'
review_source: 'pinned'
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-mapa-en-vivo-y-tablero-en-streaming-plan.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E05-REQ-19, E05-REQ-21, E05-REQ-22, E05-REQ-23, E05-REQ-24, E05-REQ-25; OKR-3

**Problem:** La revisión de la historia 5.2 encontró regresiones y huecos reales en lo entregado: el despacho recarga por cada delta, el estado de reporte y la edad se congelan en el mapa, el flujo no ve altas ni bajas de unidades, el rol degradado conserva el flujo, el cupo de conexiones puede fugarse, el corralón tiene dos verdades y el mapa puede centrarse en 0,0.

**Approach:** Corregir esos defectos sin cambiar el contrato: coalescer el refresco del despacho, reconciliar la flota del mapa con `GET /telemetry/units` cada 60 s y al recuperar foco, revalidar el rol en el flujo, endurecer el cierre y el apagado, volver a una sola verdad del corralón con un índice único, y sanear el centro del mapa y el encuadre.

## Boundaries & Constraints

**Always:** el flujo no extiende la sesión y su revocación surte efecto en la siguiente revalidación (`AD-14`, `AD-33`); `unit_reporting` sigue siendo la fuente del estado de reporte; la posición viva sigue avanzando solo por hora de origen (`AD-32`, `INV-6`); el despacho no vuelve al sondeo de 30 s (`E05-REQ-25`).

**Never:** no añadir eventos ni campos al contrato del flujo; no volver a sondear `/despacho`; no tocar E02 ni sus avisos; no escribir `geofences` desde administración; no reabrir la regla de `seq` ni el camino de escritura de la telemetría; no inventar la semántica de resolución de alertas (historia 5.3).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E05-REQ-19 | QUIET_UNIT | Unidad reportando que deja de emitir | Pasa a `mudo` en la siguiente reconciliación (≤ 60 s) con su edad real | Sin error |
| E05-REQ-19 | ROSTER_CHANGE | Unidad activada o desactivada con el flujo abierto | Aparece o desaparece en la tabla y el mapa | Sin error |
| E05-REQ-25 | DELTA_STORM | Diez deltas en un ciclo | Una sola recarga de tablero y viajes, no diez | Sin error |
| E05-REQ-24 | ROLE_DEMOTED | Supervisor degradado con el flujo abierto | Cierre con `session` en la siguiente revalidación | Sin error |
| E05-REQ-24 | ABORT_EARLY | Cliente corta antes de abrir el flujo | El cupo se libera y otra conexión entra | Sin error |
| E05-REQ-24 | CLOSE_FAILS | El socket falla al escribir el cierre | `cleanup` y liberación del cupo ocurren igual | Sin error |
| E05-REQ-21 | SHUTDOWN | `SIGTERM` con flujos abiertos | Los flujos se cierran y el proceso termina | Sin error |
| E05-REQ-18 | BLANK_CENTER | Variables de centro vacías | Centro por defecto, nunca `0,0` | Sin error |
| E05-REQ-18 | MAP_FIT | Llega un delta de posición | El encuadre solo cambia a petición del usuario | Sin error |

</frozen-after-approval>

## Code Map

- `apps/web/src/pages/DispatchPage.tsx:1274-1307` — efecto que recarga por cada `stream.seq` y el refresco por foco; aquí entra el debounce.
- `apps/web/src/lib/telemetry-stream.ts:169-200` — cap de reintentos y estado; distinguir `readyState === CLOSED` de reconexión.
- `apps/web/src/pages/MonitoreoPage.tsx:66-160,229-234` — estado, contadores y `PlanMap`; aquí va la reconciliación de flota y el botón de encuadre.
- `apps/api/src/telemetry/routes.ts:157-233,275-300,396-441` — `openStream`, cierre, revalidación y apertura; `try/finally`, guardia de aborto, rol y logs.
- `apps/api/src/auth/session.ts:73-160` — `peekSession`; devolver el rol ya está en la fila, solo se usa en la revalidación.
- `apps/api/src/server.ts:37-46` — apagado; cerrar conexiones antes de `app.close()`.
- `apps/api/src/telemetry/live-queries.ts:282-300` — `loadTrips(sinceSeq)` sin el filtro de estado del snapshot.
- `infra/migrations/202612110004_telemetry_geofences_alerts.sql:23,88-95` — índice único del corralón y siembra; el estado de ingesta vuelve a leer solo `geofences` (`routes.ts:84-116`).
- `apps/web/src/lib/map.ts:7-14` — centro por defecto; validar vacío y rango.
- `apps/web/src/pages/dispatch/PlanMap.tsx:130-158,170-192` — `PlanMapFitter` ignora `zoom` y reacciona a la flota; pasa a encuadre por petición.
- `apps/api/test/telemetry-stream.test.ts`, `apps/web/test/{monitoreo,dispatch}.test.tsx`, `apps/api/test/api.integration.test.ts` — pruebas de las propiedades corregidas.

## Tasks & Acceptance

**Execution:**
- [x] `apps/web/src/pages/DispatchPage.tsx` — coalescer el refresco por flujo con un temporizador de ~750 ms (o solo `alert`/`trip`) y limpiarlo al desmontar — una flota de diez no puede producir diez recargas por ciclo.
- [x] `apps/web/src/pages/MonitoreoPage.tsx` — reconciliar la flota con `GET /telemetry/units` al montar, cada 60 s y al recuperar foco, mezclando por `unitId` y sustituyendo las filas desaparecidas; el SSE sigue siendo la vía principal — estado de reporte y altas/bajas dejan de congelarse.
- [x] `apps/api/src/telemetry/routes.ts` — revalidar el rol en cada revalidación (`supervisor`/`dueno`), con el `roles` de la ruta como única lista; `clearSessionCookie` cuando `session_peek` rechaza una cookie vencida.
- [x] `apps/api/src/telemetry/routes.ts` — `try/finally` en `close`, guardia de aborto antes de abrir (`raw.destroyed || raw.writableEnded` → liberar) y `request.log.warn` en poll, revalidación y rechazo por tope — el cupo no puede fugarse.
- [x] `apps/api/src/telemetry/routes.ts`, `apps/api/src/app.ts`, `apps/api/src/server.ts` — registrar los flujos abiertos y cerrarlos en `onClose`; el apagado termina aunque haya SSE vivos.
- [x] `apps/web/src/lib/telemetry-stream.ts` — tratar `readyState === CLOSED` como fallo fatal (sin reintento infinito), mostrar el mensaje de sesión si la hubo y exponer `retry()`.
- [x] `apps/api/src/telemetry/routes.ts` — `corralonConfigured` vuelve a leer solo `geofences` (`kind = 'corralon' AND is_active`); la ausencia se declara como tal (`E05-REQ-39`).
- [x] `infra/migrations/202612110004_telemetry_geofences_alerts.sql` — índice parcial único de un solo corralón activo; la prueba de infraestructura lo enumera.
- [x] `apps/api/src/telemetry/live-queries.ts` — mismo predicado de viajes activos en snapshot y deltas, con una constante compartida.
- [x] `apps/web/src/lib/map.ts`, `apps/web/src/pages/dispatch/PlanMap.tsx`, `apps/web/src/pages/MonitoreoPage.tsx` — centro válido (cadena vacía y rango) y encuadre solo al montar o a petición (`fitToken` y botón `Centrar flota`), con `zoom` respetado.
- [x] `apps/api/test/*`, `apps/web/test/*` — pruebas de: 403 por rol y por cambio de contraseña al conectar, cupo liberado tras cerrar, orden contador-antes-de-proyecciones, refresco por foco, tope de reintentos, `fitKey` como función pura, evento `alert` y su contador, un solo corralón y `corralonConfigured` desde `geofences`.

**Acceptance Criteria:**
- E05-REQ-19: WHEN una unidad deja de reportar, the system shall mostrarla `mudo` en la siguiente reconciliación con su edad real.
- E05-REQ-19: WHEN una unidad se activa o desactiva, the system shall reflejarlo en la tabla y el mapa sin recargar.
- E05-REQ-25: WHEN llegan varios deltas seguidos, the system shall recargar el despacho una sola vez por ventana.
- E05-REQ-24: WHEN el rol del dueño del flujo deja de estar autorizado, the system shall emitir `session` y cerrar en la siguiente revalidación.
- E05-REQ-24: WHEN el cliente corta antes de abrir o el socket falla al cerrar, the system shall liberar el cupo.
- E05-REQ-21: WHEN el proceso recibe `SIGTERM`, the system shall cerrar los flujos abiertos.
- E05-REQ-18: WHEN el centro por defecto no está configurado, the system shall usar el centro de respaldo y nunca `0,0`.
- E05-REQ-18: WHEN llega un delta de posición, the system shall no cambiar el encuadre sin una petición del usuario.

## Implementation Notes

- **Despacho.** El refresco por `stream.seq` pasa por un temporizador de 750 ms (`STREAM_REFRESH_DEBOUNCE_MS`) que se reinicia con cada delta y se limpia al desmontar; tablero, viajes y `refreshKey` se releen una sola vez por ventana. El refresco por foco queda intacto (es la única vía para los avisos de E02).
- **Reconciliación del mapa.** `MonitoreoPage` lee `GET /telemetry/units` al montar, cada `FLEET_RECONCILE_MS = 60 000` y al recuperar el foco, con un `AbortController` y un guardia de secuencia para que una lectura lenta no pise a la siguiente. `reconcileUnits` (en `lib/telemetry-stream.ts`, pura) manda en el **conjunto** —altas y bajas— y por fila toma la posición de `seq` mayor y el pulso de reporte más reciente; en empate gana la foto, que es la que clasificó `mudo` en el instante de la lectura. Una lectura fallida deja `null` y el flujo se queda como está.
- **Rol y cookie.** `STREAM_ROLES` es la única lista, usada por `config.roles` y por `recheckSession`: una degradación emite `session` con `revoked` en el siguiente chequeo. `auth/plugin.ts` borra la cookie cuando `session_peek` rechaza una credencial vencida (el flujo no tenía dónde hacerlo antes de fallar).
- **Cupo y apagado.** `close` usa `try/finally`; `writeEvent` captura la escritura sobre un socket muerto y llama a `cleanup`; `openStream` libera el cupo sin escribir si `raw.destroyed || raw.writableEnded` al abrir. Los flujos vivos se registran en un `Set` que `preClose` y `onClose` del plugin vacían: `app.close()` termina con SSE abiertos (se comprobó que sin el `preClose` la prueba de apagado se cuelga). `server.ts` hace el cierre idempotente y siempre cierra el pool.
- **Contrato del flujo.** No se añadió ni un evento ni un campo.
- **Corralón.** `corralonConfigured` vuelve a leer solo `geofences` (`kind='corralon' AND is_active`); el centro configurado sin geocerca ya no cuenta. El índice parcial único `geofences_active_corralon_uidx` garantiza un solo corralón activo y la prueba de integración comprueba el `23505` y que uno inactivo no compite.
- **Centro y encuadre.** `getDefaultMapCenter` valida cadena vacía, no numérico y rango por coordenada (el `DispatchPage` local también la reutiliza). `buildPlanFitKey` es pura y solo depende del plan, el centro y `fitToken`: un delta de posición no reencuadra. `Centrar flota` incrementa `fitToken`; `PlanMapFitter` respeta `zoom` al volver al centro.
- **Flujo del navegador.** `readyState === CLOSED` es fatal en el primer `error` (401/403/503 o cierre del servidor no se reintentan); el tope de reintentos sigue aplicando a una conexión recuperable. El mensaje de sesión prevalece si el flujo muere después de `session`, y `retry()` reinicia conexión y presupuesto (expuesto como «Reintentar flujo» en `/monitoreo`).
- **Desvíos del plan.** `apps/api/src/app.ts` no necesitó cambios: el registro y cierre de flujos vive en el plugin de telemetría, que ya se registra desde ahí. `apps/api/src/auth/session.ts` tampoco: `peekSession` ya devolvía el rol en la fila.

## Plan Change Log

## Review Triage Log

- 2026-12-12 — lente `quick` (1 pase). Conteo: high 0 · medium 6 · low 4 · false 0 · maybe-false 0.

| # | Hallazgo | Veredicto | Ruta | Evidencia |
|---|---|---|---|---|
| 1 | El mapa vivo no encuadra la flota al montar: sin ids de unidad en la clave y con la flota aún vacía, el fitter se queda en `setCenter`/`setZoom(11)` hasta que el usuario pulsa `Centrar flota` | medium | patch | Real: `PlanMapFitter` solo reacciona a `fitKey` (`PlanMap.tsx:174-191`) y `buildPlanFitKey` no incluye la flota; en `/monitoreo` `stops`, `legCount` y `candidateCount` están vacíos, así que el `snapshot` no provoca encuadre. Se encuadra una vez cuando llega la primera flota |
| 2 | La reconciliación de 60 s usa la ruta de sesión normal y reintroduce el *sliding* que `session_peek` evita | medium | patch | Real: `api.listTelemetryUnits` va por `authenticateAndSlideSession` (`auth/session.ts:189-196`), que extiende `expires_at` en cada petición; una pestaña abierta mantendría la sesión viva, contra `AD-14`/`AD-33` y el `Always` del plan. La lectura pasa a `session_peek` |
| 3 | `openStream` devuelve `active: true` aunque el `snapshot` falló y `cleanup` ya corrió, dejando un cierre muerto en `streamClosers` | low | patch | Real: solo la guardia inicial devuelve `active: false`; si `writeEvent` del snapshot llama `cleanup`, la ruta agrega igual el `close` al conjunto. Devuelve `active: !closed` |
| 4 | El `: ping` escribe con `raw.write` sin `try` ni `cleanup`, fuera del endurecimiento que el caso `CLOSE_FAILS` modela | low | patch | Real: `routes.ts:324-329` escribe directo en el intervalo; una excepción ahí no libera por la vía probada. Se usa la escritura capturada |
| 5 | El índice único del corralón se agregó a `202612110004`, migración ya aplicada por el commit de la 5.2; una base existente no lo recibe | medium | patch | Real: `202612110004` existe desde `5f56483` y `dbmate` razona por versión; solo la suite lo ve porque re-ejecuta `up`/`down`. Pasa a una migración nueva `202612110005` |
| 6 | Con `corralonConfigured` leído solo de `geofences`, ninguna aplicación inserta el corralón: una instalación nueva queda en `false` y la 5.3 no evaluaría corralón | medium | defer | Real y ya registrado en `deferred-work.md`; es la consecuencia aceptada del plan (una sola verdad) y la historia 5.3 debe garantizar o declarar la ausencia (`E05-REQ-39`). No se duplica la entrada |
| 7 | El predicado de viajes en los deltas suprime el cambio de estado de un viaje que sale de `asignado`/`en_curso`, y el delta solo hace `upsert` | low | defer | Real para las historias 4/5, pero hoy ningún consumidor pinta `stream.trips` y la imposibilidad de expresar desapariciones ya está registrada para la 5.4. El predicado es el que hace consistente snapshot y deltas |
| 8 | La prueba de `DELTA_STORM` agrupa los diez `emit` en un solo `act`, así que React ya los colapsa: pasaría sin el debounce | medium | patch | Real: `dispatch.test.tsx:2985-3058` emite dentro de un `act`, una sola actualización y un solo efecto. Se emiten en tareas separadas dentro de la ventana y se comprueba además la limpieza al desmontar |
| 9 | Sobreviven tres copias del centro por defecto sin validar (`MostradorPage`, `PinCaptureBlock`, `AdminCompanyPage`) que aún pueden caer en `0,0` | low | patch | Real: las tres conservan `Number(env ?? 21.1219)`, y `Number('')` es `0`; el helper nuevo ya valida. Reutilizarlo es una corrección directa y elimina el mismo defecto latente |
| 10 | `/despacho` puede quedar en `no_disponible` sin botón: la franja pinta el mensaje pero su `Reintentar` solo aparece con error de tablero | medium | patch | Real: con `CLOSED` fatal al primer error (`telemetry-stream.ts:246-260`), un 401/403/503 deja el tablero sin refresco por eventos hasta el foco, y `stream.retry` solo está cableado en `/monitoreo`. Se expone el reintento en la franja |


## Design Notes

- **Dos vías, una verdad.** El flujo SSE sigue siendo la actualización principal; `GET /telemetry/units` solo reconcilia (cada 60 s y al foco) para cubrir lo que el flujo no expresa: altas, bajas, el paso a `mudo` y la edad del dato. `E05-REQ-25` prohíbe el sondeo de 30 s del despacho, no una reconciliación lenta del mapa.
- **Debounce del despacho.** Un temporizador de un solo disparo por ventana evita la tormenta; el tablero y la lista se releen una vez con el último estado.
- **Rol y sesión.** La revalidación compara el rol contra `config.roles` de la misma ruta; una cookie vencida se borra al conectar para que el navegador deje de reintentar con credencial muerta.
- **Cupo y apagado.** `close` usa `try/finally`; el aborto previo a abrir libera el cupo sin escribir; `onClose` del servidor recorre las conexiones registradas y las termina.
- **Corralón.** `geofences` es la única verdad y el índice parcial garantiza uno activo; la siembra de la migración cubre las instalaciones existentes y la historia 5.3 verá la ausencia como «no configurado».

## Verification

**Commands:**
- `pnpm --filter @geokontrol/api test` con `TEST_DATABASE_URL` — esperado: flujo, roles, cupo y corralón en verde.
- `pnpm --filter @geokontrol/web test` — esperado: reconciliación, debounce, encuadre y reintentos en verde.
- `pnpm --filter @geokontrol/telemetry test` — esperado: sin regresiones de proyección.
- `pnpm -r typecheck` y `pnpm build` — esperado: sin errores.

**Manual checks (if no CLI):**
- Con dos unidades reportando, cerrar el flujo y reabrirlo: el mapa conserva la última proyección, se reconcilia y las unidades dadas de baja desaparecen en menos de un minuto. Degradar un supervisor con el flujo abierto: cierra con `session`.
