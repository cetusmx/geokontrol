---
title: 'Mapa en vivo y tablero en streaming'
type: feature
ticket: '2'
created: '2026-12-12'
status: built
baseline_revision: '4a6a3b638c49ed29176de5b7005485d62f7266ba'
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

**Traces:** E05-REQ-16, E05-REQ-17, E05-REQ-18, E05-REQ-19, E05-REQ-20, E05-REQ-21, E05-REQ-22, E05-REQ-23, E05-REQ-24, E05-REQ-25; INV-1, INV-6, INV-15; OKR-3

**Problem:** La historia 1 guarda puntos, pero no hay posición viva, ni flota consultable, ni flujo de eventos: el tablero no puede mostrar dónde está cada unidad y el despacho sigue sondeando cada 30 s.

**Approach:** Crear las tablas de proyección, geocercas y alertas; escribir la proyección dentro del normalizador (posición que solo avanza, pulso por cualquier fuente, deduplicación a 90 s y 50 m, un solo contador `seq`); servir `GET /telemetry/units` y `GET /telemetry/stream` (SSE con `snapshot`, deltas, reanudación y revocación); añadir `/monitoreo` y cambiar `/despacho` al flujo.

## Boundaries & Constraints

**Always:** INV-1 la posición viva y cada evento declaran `source`; INV-6 un punto atrasado se inserta por su hora de origen sin mover la posición viva, sin consumir `seq` y sin abrir alertas; INV-15 ninguna tabla nueva lleva columna de empresa. La posición viva avanza solo con `origin_time` mayor y punto `valid`; el estado de reporte sale de `unit_reporting`, nunca de la posición viva; el flujo es solo lectura y no extiende la sesión.

**Never:** sin ETA ni escritura de `trip_live` (historia 4); sin geocercas, alertas ni su resolución (historia 3: el evento `alert` se prueba sembrando una fila); sin tocar `trip_stops.eta_at` ni la ruta planeada; sin cierre de viajes (historia 5); sin leer la tabla histórica para el mapa; sin dependencias nuevas ni bus en memoria; sin reabrir el camino de escritura de la ingesta.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E05-REQ-16 | STALE_POINT | Punto válido anterior a la posición viva | Fila intacta y `last_seq` sin cambiar | El punto se guarda; ningún `position` |
| E05-REQ-17 | LATE_BATCH | Dos días de puntos atrasados | Filas insertadas, cero `position`, cero alertas | Sin error |
| E05-REQ-18 | FLEET_LIST | Dos unidades con posición, una sin puntos | Tres filas; la última `sin_telemetria` y `position: null` | Sin error |
| E05-REQ-19 | REPORTING_WINDOW | Teléfono hace 10 min; localizador hace 30 | `reportando` con su fuente; `mudo` la segunda | Sin error |
| E05-REQ-20 | PHONE_COVERED | Teléfono a 40 s y 30 m del localizador | Se guarda, no mueve la posición viva ni `last_seq` | Sin error |
| E05-REQ-21 | SNAPSHOT_FIRST | Abrir y reabrir el flujo | `snapshot` con `units`, `alerts`, `trips`, `serverTime` y `seq`; sin curvas | Sin error |
| E05-REQ-22 | SEQ_ON_CHANGE | Avanzar posición; sembrar una alerta con `seq` mayor | Eventos `position` y `alert` con su `seq`, en orden | Sin error |
| E05-REQ-23 | RESUME_CURSOR | `Last-Event-ID` anterior y otro por delante del servidor | Deltas posteriores al cursor; el cursor se acota a `snapshot.seq` | `since` inválido: `400 VALIDATION_ERROR` |
| E05-REQ-24 | SESSION_REVOKED | Sesión revocada con flujo abierto | Evento `session` y cierre; `expires_at` intacto | Sin error |
| E05-REQ-25 | DESPACHO_STREAM | `/despacho` abierto | Carga inicial, refresco por eventos y al recuperar foco; sin sondeo de 30 s | Sin error |
| INV-1 | SOURCE_DECLARED | Unidad viva de cada fuente | `position.source` y `lastSource` con la fuente real | Sin error |
| INV-6 | LATE_IN_CORRIDOR | Punto atrasado dentro del corredor | Ninguna fila nueva en `alerts` ni evento | Sin error |
| INV-15 | ISOLATION | Esquema nuevo | Ninguna columna de empresa | Sin error |

</frozen-after-approval>

## Code Map

- `infra/migrations/202612110002_telemetry_points.sql` — patrón `-- migrate:up/down`, `uuidv7()`, `NUMERIC(9,6)`, `CHECK ... IN`, `telemetry_reject_mutation()` reutilizable.
- `infra/migrations/202612090001_dispatch_catalogs.sql:2`, `202612090003_dispatch_trips.sql`, `202612070001_auth_company_settings.sql` — `units`, `trips`, `trip_stops`, `users`, `company_settings` (fila `id = 1` creada de forma perezosa en `apps/api/src/admin/catalog-routes.ts:782`).
- `packages/telemetry/src/normalize.ts:244-279` — inserción idempotente y `inserted.rows[0]` en :275; las escrituras de proyección van **después** de :275, fuera del `if (deviceId !== null)` de :270 (un punto del teléfono no tiene `deviceId`). `TelemetryQueryable:17-22`.
- `packages/telemetry/src/traccar.ts:26-48,123` — `TelemetryEvent` (`source`, `unitId`, `valid`) e `isPointValid`.
- `apps/api/src/dispatch/geo.ts:19,33` — `haversineMeters` y `distanceMeters` (usado por `dispatch/shipments.ts:11`); se muda al paquete y se reexporta para no romper ese import.
- `apps/api/src/telemetry/routes.ts:33,70-130` — `deriveDeviceStatus`, `loadIngestStatus` (`corralonConfigured` aún desde `company_settings:93-97`), patrón de ruta.
- `apps/api/src/app.ts:26-46,172-175` — `BuildAppOptions` y registro de `telemetryRoutes`.
- `apps/api/src/auth/plugin.ts:12-21,47-77` — `config.auth` y el *sliding* que corre en **toda** petición autenticada (`authenticateAndSlideSession` + `setSessionCookie`). `auth/session.ts:86-143`.
- `packages/core/src/schemas.ts:1374-1518`, `errors.ts:59-65` — enums y DTOs de E05-S1; `STREAM_UNAVAILABLE` ya existe.
- `apps/web/src/App.tsx:46-63,72-152`, `pages/DispatchPage.tsx:445-448,1276-1286` (sondeo y clave de Google Maps), `pages/dispatch/PlanMap.tsx:33-44,170-246`, `lib/api.ts:131-183`.
- `apps/api/test/api.integration.test.ts:46-58`, `apps/api/test/infra.test.ts:327-376`, `apps/web/test/dispatch.test.tsx:412-610` — listas de migraciones, `fetch` mockeado; jsdom sin `EventSource`; `app.inject` no sirve para un flujo abierto.

## Tasks & Acceptance

**Execution:**
- [x] `infra/migrations/202612110003_telemetry_live.sql` — `unit_live_position`, `unit_reporting`, `unit_geofence_state`, `trip_live`, `telemetry_stream_seq` (fila `id = 1`, `last_seq = 0`) con los `CHECK` del contrato.
- [x] `infra/migrations/202612110004_telemetry_geofences_alerts.sql` — `geofences` (`kind IN ('corralon','sitio')`), `geofence_events` (`corredor|parada|corralon|sitio`) append-only, `alerts` con índice parcial único sobre `dedupe_key WHERE status = 'activa'`, y siembra del corralón **solo si** `company_settings.dist_center_lat/lng` existen y no hay fila.
- [x] `packages/core/src/schemas.ts` — enums (`ALERT_TYPES`, `ALERT_STATUSES`, `ALERT_RESOLUTIONS`, `TRIP_VERDICTS`, `GEOFENCE_KINDS`, `GEOFENCE_EVENTS`, `STREAM_SESSION_REASONS`), constantes del flujo (`STREAM_POLL_MS`, `STREAM_HEARTBEAT_MS`, `STREAM_SESSION_RECHECK_MS`, `STREAM_MAX_CLIENTS`) y DTOs `LivePosition`, `UnitLive`, `TelemetryAlert`, `TripLiveStatus`, `StreamSnapshot`, `UnitList`; la regla de 90 s / 50 m vive en `packages/telemetry` (no es constante de contrato).
- [x] `packages/telemetry/src/geo.ts` — `haversineMeters` mudado e `isPreferred(phone, neighbors)` con 90 s y 50 m (`PHONE_MATCH_SECONDS`, `PHONE_MATCH_METERS`).
- [x] `packages/telemetry/src/live.ts` — `advanceLivePosition`, `touchReporting`, `loadCoveringLocalizer` y `nextSeq`: el contador se incrementa con `UPDATE ... RETURNING` cuyo `WHERE` exige que la posición viva vaya a avanzar.
- [x] `packages/telemetry/src/normalize.ts`, `index.ts` — tras insertar de verdad (`inserted.rows[0]`): `unit_reporting` con todo punto aceptado, de cualquier fuente; posición viva solo si `valid` y no cubierto por un localizador; `seq` solo cuando avanza.
- [x] `apps/api/src/auth/session.ts`, `plugin.ts` — `peekSession` (valida sin `UPDATE` y devuelve `{ session } | { reason }`) y un valor `auth: 'session_peek'` que **no** desliza ni reescribe la cookie en la ruta del flujo.
- [x] `apps/api/src/telemetry/live-queries.ts` — `loadUnits` (reporte desde `unit_reporting`), `loadSnapshot` (unidades, alertas activas, viajes `asignado`/`en_curso` con `trip_live`, `TripLiveStatus.seq = trip_live.seq ?? 0`, veredicto `null`) y `loadDeltas(since)`.
- [x] `apps/api/src/telemetry/routes.ts` — `GET /api/v1/telemetry/units` y `GET /api/v1/telemetry/stream`: `snapshot` primero, deltas por `seq`, `: ping` cada 15 s, revalidación cada 5 min con `session` y cierre, `Last-Event-ID`/`?since` acotado a `snapshot.seq` (inválido → `400`), tope con `503 STREAM_UNAVAILABLE`; `loadIngestStatus` pasa a leer `corralonConfigured` de `geofences`.
- [x] `apps/api/src/config.ts`, `app.ts`, `.env.example` — `TELEMETRY_STREAM_MAX_CLIENTS` y `TELEMETRY_STREAM_POLL_MS`, con tiempos inyectables para pruebas.
- [x] `infra/Caddyfile` — `handle /api/v1/telemetry/stream*` antes de `/api/*`, fuera de `encode gzip`, con `flush_interval -1`; `infra.test.ts` y `docker compose config` lo verifican.
- [x] `apps/web/src/lib/telemetry-stream.ts` — hook sobre `EventSource` con la base de `api.ts`, `snapshot`, deltas, estado `reconectando`, mensaje `Flujo no disponible` tras reintentos y cierre en `session`.
- [x] `apps/web/src/pages/dispatch/PlanMap.tsx` — prop nueva de unidades vivas (marcador por unidad con color y etiqueta) sin cambiar el uso actual de la ruta planeada.
- [x] `apps/web/src/pages/MonitoreoPage.tsx`, `App.tsx`, `pages/DispatchPage.tsx` — `/monitoreo` para `supervisor` y `dueno` (tabla de unidades y mapa `40/60`), enlace entre `/despacho` y `/monitoreo`, y quitar el `setInterval` de 30 s: tablero y viajes se refrescan por eventos y al recuperar foco.
- [ ] Pruebas: `packages/telemetry/test/*`, `apps/api/test/*`, `apps/web/test/*` — matriz completa; el flujo se prueba con `app.listen(0)` + `fetch`/`AbortController`; sumar las migraciones a `MIGRATION_FILES` y a la lista fija de `infra.test.ts`.

**Acceptance Criteria:**
- E05-REQ-16: WHEN llega un punto anterior en hora de origen, the system shall no reemplazar `unit_live_position` ni incrementar `last_seq`.
- E05-REQ-17: WHEN llega un lote atrasado, the system shall insertarlo sin emitir evento `position` ni fila en `alerts`.
- E05-REQ-18: WHEN el supervisor abre el tablero, the system shall listar cada unidad activa con posición o `null`, fuente y estado.
- E05-REQ-19: WHEN una unidad reportó en los últimos quince minutos, the system shall mostrarla `reportando` —también si solo reporta por teléfono— y `mudo` después.
- E05-REQ-20: WHEN un punto del teléfono cae a 90 s y 50 m del localizador, the system shall guardarlo sin mover la posición viva ni incrementar `last_seq`.
- E05-REQ-21: WHEN el flujo abre o reanuda, the system shall emitir `snapshot` completo antes de cualquier delta.
- E05-REQ-22: WHEN una proyección cambia, the system shall emitir su evento con el `seq` de esa confirmación.
- E05-REQ-23: WHEN el cliente reconecta con cursor, the system shall emitir `snapshot` y los deltas posteriores a `snapshot.seq`.
- E05-REQ-24: WHEN la sesión se revoca, the system shall emitir `session`, cerrar y no haber extendido la sesión.
- E05-REQ-25: WHEN `/despacho` está abierto, the system shall refrescarlo por eventos y al recuperar foco, sin sondeo de treinta segundos.
- INV-1: WHEN se lee la posición viva o el flujo, the system shall declarar la fuente de cada punto.
- INV-6: WHEN un punto atrasado llega, the system shall no abrir alerta ni emitir posición.
- INV-15: WHEN se inspecciona el esquema nuevo, the system shall no mostrar columnas de empresa.

## Implementation Notes

## Plan Change Log

## Review Triage Log

- 2026-12-12 — lente `quick` (1 pase). Conteo: high 1 · medium 6 · low 4 · false 0 · maybe-false 0.

| # | Hallazgo | Veredicto | Ruta | Evidencia |
|---|---|---|---|---|
| 1 | `loadUnits`/`loadSnapshot`/`loadDeltas` leen el contador después de las filas y usan `Math.max` entre consultas separadas, así que una confirmación entre ambas lecturas queda fuera del `snapshot` y nunca se emite | medium | patch | Real: `live-queries.ts` `Promise.all([UNIT_LIVE_SELECT, loadCurrentSeq])` y `loadDeltas` toman `Math.max` de tres `pool.query` con instantáneas distintas; un `alert` confirmado en el hueco entra en `snapshot.seq` y su fila no está, y `seq > cursor` no lo devuelve. Se corrige leyendo el contador antes de las proyecciones y usando ese número como cursor |
| 2 | `recheckSession` del flujo corre en un `setInterval` sin `try/catch`: un error transitorio de base es un rechazo no manejado que tumba el proceso | high | patch | Real: `routes.ts` `timers.push(setInterval(() => void recheckSession(), ...))` sin captura, y `server.ts` solo registra `SIGINT`/`SIGTERM`; Node 22 aborta por defecto ante un rechazo no manejado. Se envuelve el cuerpo del temporizador |
| 3 | `poll` no tiene guardia de vuelo: dos ciclos solapados pueden retroceder el cursor y reemitir eventos | low | patch | Real: `setInterval(() => void poll(), pollMs)` sin bandera; `cursor = deltas.seq` se asigna siempre. El cliente indexa por unidad/alerta y el duplicado es inofensivo, pero el cursor deja de ser monótono. Guardia de una bandera |
| 4 | El corralón solo se siembra en la migración; un alta que configura el centro después queda sin geocerca y `corralonConfigured` miente | medium | patch | Real: `202612110004` siembra al migrar y `PUT /admin/company` (`company-routes.ts:104-126`) solo actualiza `company_settings`; `seed.ts` no configura el centro, así que una instalación nueva nunca crea la fila. La primera corrección (sembrar desde el alta del centro) rompía los dobles de E01 y escribía una tabla de E05 desde administración, así que el arreglo final deriva `corralonConfigured` del corralón **o** del centro configurado, y la geocerca sigue siendo la fuente de evaluación |
| 5 | Un punto con hora de origen futura (hasta 24 h) deja la posición viva congelada: el reloj adelantado gana la comparación y ningún punto real posterior la reemplaza | medium | patch | Real: `normalize.ts:235` solo cuarentena más de 24 h; `advanceLivePosition` compara `> origin_time` y `touchReporting` sí acota con `LEAST(..., now())`, así que la unidad sigue `reportando` con el pin congelado. Se avanza solo con `originTime <= now()` |
| 6 | `/despacho` perdió el sondeo sin mostrar el estado del flujo: tablero y avisos de E02 pueden quedar viejos sin señal visible | medium | patch | Real: `DispatchPage.tsx` refresca solo por `stream.seq` o foco y no pinta `stream.message`/`status`; el patrón de `EXPERIENCE.md` (`Desconexión SSE`, pérdida de conexión de E02) pide la franja de aviso. Se muestra el mensaje del flujo en la franja |
| 7 | `PlanMap` reajusta el mapa con cada delta de posición: el supervisor no puede desplazar ni ampliar el mapa vivo | medium | patch | Real: `fitKey` incluye `unitId:lat:lng` y `PlanMapFitter` reaplica `fitBounds`/`setZoom` en cada cambio; con deltas cada pocos segundos la vista salta. Se dejan las coordenadas fuera de la clave (solo altas/bajas de unidades y el plan) |
| 8 | `reply.hijack()` descarta las cabeceras de CORS, así que el flujo falla con `VITE_API_BASE_URL` absoluto y `CORS_ORIGIN` configurado | medium | patch | Real: `openStream` llama `raw.writeHead(200, { ...SSE })` sin `reply.getHeaders()`, donde `@fastify/cors` deja `Access-Control-Allow-*`; el navegador rechaza `EventSource` con credenciales. Se mezclan las cabeceras de la respuesta |
| 9 | `toReporting` ignora el `now` inyectado: `serverTime`/`ageSeconds` y el estado de reporte se calculan con instantes distintos | low | patch | Real: `toReporting(row)` llama `deriveDeviceStatus(row.last_seen_at)` sin `now`, mientras `toPosition` y `serverTime` sí lo reciben; en el borde de 15 min la clasificación no es determinista. Se pasa `now` |
| 10 | La rama `expired` del doble de sesión devuelve una sesión válida y ningún caso cubre `expired`/`password_required` | low | patch | Real: `telemetry-stream.test.ts` construye `expires_at` a una hora de distancia y `max_expires_at` a seis días; los dos motivos del contrato quedan sin prueba. Se corrige el doble y se añaden las aserciones |
| 11 | La deduplicación solo mira el teléfono cubierto por un localizador ya guardado; si el teléfono llega primero, mueve la posición y el localizador posterior no la corrige | low | — | El efecto está acotado a una posición a ≤ 50 m y ≤ 90 s, que el siguiente punto del localizador corrige; el arreglo exigiría que la proyección retrocediera o una regla simétrica nueva, que `AD-4`/`AD-32` no admiten. Se descarta por cosmético y por la complejidad del cambio |


## Design Notes

- **`seq` sin huecos visibles.** El contador se toma al inicio del bloque de proyección y bajo su bloqueo, pero su `WHERE` lo incrementa solo si la posición viva va a avanzar: `UPDATE telemetry_stream_seq SET last_seq = last_seq + 1 WHERE id = 1 AND NOT EXISTS (SELECT 1 FROM unit_live_position WHERE unit_id = $1 AND origin_time >= $2) RETURNING last_seq`. Todos los escritores de proyección toman el contador primero (orden de `AD-32`, sin interbloqueo); atrasado o cubierto no lo tocan y el lector nunca pierde un `seq` confirmado después.
- **Avance.** `INSERT ... ON CONFLICT (unit_id) DO UPDATE SET ... WHERE EXCLUDED.origin_time > unit_live_position.origin_time RETURNING unit_id`; sin fila devuelta no hay evento. La prueba comprueba `last_seq` antes y después.
- **Deduplicación.** `loadCoveringLocalizer` busca localizador válido de la unidad en `[t - 90 s, t + 90 s]` e `isPreferred` confirma ≤ 50 m: el teléfono se guarda, actualiza `unit_reporting` y no la posición viva.
- **Lector, no bus.** `reply.hijack()` sobre `reply.raw` (`text/event-stream`, `Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no`), intervalos limpiados en `close`; el plugin cuenta conexiones por instancia para el tope de 20. `cursor = snapshot.seq` —el `snapshot` es la verdad completa— y un `Last-Event-ID` mayor se acota en vez de dejar al lector mudo.
- **`trip_live` sin escritor.** La historia 4 la escribe; aquí solo se lee. `TripLiveStatus.seq` viaja con el valor de la fila y `0` cuando no la hay, para no romper el serializador. `useTelemetryStream` se prueba con un doble de `EventSource`; el flujo de API con `app.listen(0)` porque `inject` no termina nunca.
- **Avisos de despacho.** El contrato del flujo no tiene evento de avisos de E02, así que las cancelaciones solicitadas se ven al recargar el tablero por cualquier evento o al volver el foco; el sondeo de 30 s no vuelve.

## Verification

**Commands:**
- `pnpm --filter @geokontrol/telemetry test` — esperado: distancia, deduplicación 90 s / 50 m, avance de posición y `seq` en verde.
- `pnpm --filter @geokontrol/api test` con `TEST_DATABASE_URL` — esperado: migraciones 003/004, proyección, flota, flujo (snapshot, deltas, reanudación, revocación, tope) y estado de ingesta con corralón desde `geofences`, contra PostgreSQL real.
- `pnpm --filter @geokontrol/web test` — esperado: `/monitoreo` pinta unidades y estado, y `/despacho` se refresca por eventos sin temporizador de 30 s.
- `pnpm -r typecheck`, `pnpm build` y `docker compose -f infra/docker-compose.yml config --quiet` — esperado: sin errores; `caddy adapt` confirma el flujo sin `gzip`.

**Manual checks (if no CLI):**
- Abrir `/monitoreo` con dos unidades reportando: tabla y mapa con posición y fuente; al cortar el flujo aparece `Reconectando flujo en vivo` y al volver se reanuda. Enviar un punto de hace dos días: el pin no se mueve ni aparece alerta; uno del teléfono cubierto: se guarda y el pin no se mueve.
