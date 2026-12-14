---
title: "E05: Seguimiento en vivo — Diseño Técnico de Épica"
template: arch-epic
label: "Epic Technical Design"
version: 1.1.0
category: delivery
status: final
created: "2026-12-11"
updated: "2026-12-11"
sources:
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo.md"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/architecture-geokontrol/decisiones-tecnicas.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml"
  - "_bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md"
  - "apps/api/src (app.ts, auth, dispatch, routing, db) — código entregado por E01 y E02"
  - "apps/worker/src/index.ts — esqueleto sin trabajos"
  - "apps/web/src (App.tsx, pages/dispatch, lib/api.ts, components/MapFallback.tsx)"
  - "packages/core/src (schemas.ts, errors.ts)"
  - "infra/ (docker-compose.yml, Caddyfile, migrations)"
---

# E05: Seguimiento en vivo — Diseño Técnico de Épica

## Table of Contents

- [Context and inherited spine](#context-and-inherited-spine) — Ticket, PRD, bandas de OKR y decisiones heredadas en solo lectura
- [Codebase grounding](#codebase-grounding) — Qué existe de verdad y qué hueco deja E02
- [Story seam contracts](#story-seam-contracts) — `/api/v1/telemetry/*`, cierre del viaje, flujo SSE y `contract.yaml`
- [Data schema and migrations](#data-schema-and-migrations) — Puntos particionados, proyección viva, geocercas, alertas y veredicto
- [Component and state flows](#component-and-state-flows) — Push, barrido, geocerca, cierre y reconciliación
- [Invariants and decisions](#invariants-and-decisions) — Decisiones locales `AD-29` a `AD-41`
- [Stack](#stack) — Traccar fijado, flujo SSE sin dependencias nuevas
- [Spine impact and deferred](#spine-impact-and-deferred) — Índice de contratos, obligación sobre E07 y diferidos
- [Open questions](#open-questions) — Parámetros del dueño adoptados como supuesto y A-6

## Context and inherited spine

- **Documentos rectores:** [Ticket de E05](../epic-seguimiento-en-vivo.md) · [Iniciativa](../../../initiative-geokontrol.md) · [PRD](../../../prd-geokontrol/prd-geokontrol.md) · [Espina de arquitectura](../../../arch-spine-geokontrol/arch-spine-geokontrol.md) · [Registro de decisiones](../../../../architecture-geokontrol/decisiones-tecnicas.md).
- **Contratos que ya existen y este diseño consume:** [Diseño de E02](../../epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md) y su [contract.yaml](../../epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml).
- **Capacidades que cubre:** rastreo de la unidad con fuente variable (`CAP-4`), vigilancia del vehículo —tiempo, corredor y corralón— (`CAP-5`) y vista operativa del mapa y la jornada (`CAP-9`).

**El ticket no tiene requisitos numerados.** A diferencia de E02, `epic-seguimiento-en-vivo.md` fija invariantes, `Done when` y fronteras, pero no `E05-REQ-xx`. Este diseño cita `INV-N`, `CAP-N` y `OKR-N` y los nombra por su apodo; la numeración de requisitos y el corte en historias los asigna Sofía al rebanar. Donde el diseño impone una regla comprobable, la deja escrita como decisión local `AD-n`, no como requisito inventado.

**Bandas que el diseño no puede violar**

| Key result | Passable | Good | Lo que exige de la arquitectura |
|---|---|---|---|
| `KR-1.1` Tiempo para responder qué pasó en un viaje | ≤ 10 min | ≤ 2 min | La jornada de la unidad se sirve ya compuesta por el backend; la pantalla no reprocesa historia (`Excellent` ≤ 30 s no se alcanza con consultas ad hoc) |
| `KR-1.2` Viajes con telemetría y eventos completos | 70 % | 90 % | Ingesta sin pérdida más veredicto guardado y recalculado con telemetría atrasada (`AD-38`) |
| `KR-3.1` Unidades con mecanismo de localización reportando | 80 % | 95 % | Última posición aceptada por unidad, de cualquier fuente (`unit_reporting`, `AD-32`), nunca inferida de la posición viva |
| `KR-3.2` Noches con la unidad registrada en el corralón | 90 % | 98 % | Evidencia de geocerca de corralón con hora de origen, contra un horario y una tolerancia configurables (`AD-35`, `AD-39`) |

**Cómo se verifica cada banda**

| Banda | Prueba |
|---|---|
| `KR-1.1` | Prueba cronometrada semanal sobre cinco viajes al azar, como dice el PRD. El diseño añade una prueba de servidor: la jornada de una unidad-día con 30 días de puntos sembrados responde en menos de 1 s. |
| `KR-1.2` | Veredicto guardado al cierre y tras la reconciliación; el cálculo mensual lee `trip_verdicts` y no recalcula. |
| `KR-3.1` | Conteo diario de unidades con `unit_reporting.last_seen_at` dentro de las últimas 24 h, sea localizador o teléfono. |
| `KR-3.2` | Conteo diario de `geofence_events` de entrada al corralón dentro de `corralon_expected_arrival` ± `corralon_tolerance_minutes`. |

**Invariantes vinculantes:** fuente declarada (`INV-1`), hora por fuente (`INV-2`), aviso de arranque (`INV-3`), el arribo no mueve el estado (`INV-4`), cierre trazable (`INV-5`), puntos atrasados sin ruido (`INV-6`), métrica incompleta marcada (`INV-9`), ruta planeada intacta (`INV-10`), ruteo solo por el backend (`INV-11`), ETA y alertas en el backend (`INV-13`), aislamiento por empresa (`INV-15`), punto inmutable (`INV-17`), retención de tres años (`INV-20`).

**Decisiones heredadas de la espina (solo lectura):**

- Una instalación por empresa (`AD-1`): sin columna de empresa; el límite es el despliegue.
- La unidad es el sujeto del dato operativo (`AD-2`): el punto se ancla a la unidad y el IMEI es procedencia.
- Un solo motor de datos (`AD-3`): PostgreSQL con particiones mensuales y retención por archivo de particiones; sin extensión de series temporales.
- La posición viva es una proyección (`AD-4`): una fila por unidad que solo avanza; el mapa nunca lee la tabla histórica.
- El veredicto se guarda por viaje (`AD-6`): `completo`, `incompleto` o `excluido`, recalculado al cerrar y al entrar historia atrasada.
- Una sola ingesta para las tres modalidades (`AD-8`): el normalizador es el único escritor, con la misma llave y la misma deduplicación.
- El mapa vivo se sirve por eventos del servidor (`AD-9`): SSE, sin WebSocket y sin canal de vuelta.
- La geometría se calcula en el backend (`AD-10`): distancia a polilínea y cruce de geocerca en un módulo compartido, sin PostGIS.
- API e ingesta en procesos separados (`AD-11`): `api` y `worker` desde la misma imagen, sin estado compartido en memoria.
- El extracto de OSRM se corta por instalación y se reconstruye por calendario (`AD-13`).
- Sesión opaca en PostgreSQL y cuatro roles web (`AD-14`): `supervisor` opera el mapa y el cierre manual; `dueño` solo lee.

**Decisiones heredadas de E01 y E02 que este diseño usa sin redefinir:**

- La costura interna existe y está protegida: `POST /api/v1/internal/dispatch/trips/start-by-unit` con `X-Internal-Token` (`AD-26` del contrato de E02).
- El reloj del viaje se ancla en la salida real: `started_at` es la salida del centro y la duración real es `closed_at - started_at`; la carga en el centro queda fuera.
- La ruta planeada es append-only y versionada, con una sola versión `is_current` y geometría `[{lat,lng}]` en JSONB (`AD-23`): es la referencia del corredor.
- El ETA planeado se compone en un solo módulo y **no se recalcula después** (`AD-27`): E05 no lo reescribe.
- El tablero de despacho sondea cada 30 s y su aviso de viaje sin arrancar se deriva al leer (`AD-26`): E05 retira el sondeo, no el aviso.
- `dispatch_events.author_id` es `NOT NULL`: un acto automático no escribe bitácora de despacho. E02 ya resolvió así el arranque por telemetría (`started_by = NULL`, sin fila) y E05 sigue esa regla.

**Frontera de la épica, en términos de datos.** E05 no administra altas de hardware —eso es `epic-dispositivos`— pero sí resuelve `IMEI -> unidad` y sí escribe el estado de conexión que `KR-3.1` mide. E05 no implementa la sincronización del teléfono —eso es `E03`— pero el normalizador acepta su fuente y aplica la misma deduplicación.

## Codebase grounding

Módulos reales inspeccionados en el repositorio, que E05 extiende sin reemplazar:

| Seam vivo | Estado real | Qué hace E05 |
|---|---|---|
| `apps/api/src/app.ts` | `buildApp()` registra plugins sin `prefix`; cada ruta declara su ruta absoluta. Recibe `pool`, `osrmClient`, `appTimezone`, `internalApiToken`. | Registra `telemetryRoutes` con el mismo patrón y usa el `osrmClient` y el `internalApiToken` ya construidos. |
| `apps/api/src/auth/plugin.ts` | `config.auth: 'public' \| 'session' \| 'internal'`; `internal` compara `X-Internal-Token` contra `INTERNAL_API_TOKEN` en tiempo constante y **sin token configurado la costura queda cerrada**. Cada petición de sesión hace *sliding* de 12 h y bloquea con `PASSWORD_CHANGE_REQUIRED`. | Añade `config.auth: 'internal'` al endpoint de push y `roles: ['supervisor','dueno']` a los de lectura. Añade `session_peek`, que valida la cookie **sin** deslizarla ni reescribirla, para las lecturas periódicas y el flujo SSE (ver `AD-33`). |
| `apps/api/src/auth/session.ts` | `authenticateAndSlideSession(pool, token)` devuelve `{ user, sessionId, expiresAt }` y extiende la sesión. | E05 añade `peekSession(pool, token)`, que valida sin extender, para revalidar el flujo abierto. |
| `apps/api/src/dispatch/trips.ts` | `startTripByUnit(pool, { unitId, occurredAt, appTimezone })` busca el viaje abierto de la unidad **en la fecha operativa del punto** y devuelve `{ trip, started }`; es idempotente, no escribe si ya está `en_curso` y no deja fila en `dispatch_events`. `departTrip`, `cancelTrip` y `concludeCancellation` sí escriben `dispatch_events` porque son actos humanos. | Lo dispara la salida del corralón; añade `closeTrip` con la misma forma (`withTransaction`, autor y hora). El cierre manual escribe `dispatch_events`; el automático, no. |
| `apps/api/src/dispatch/plan.ts` | `composePlan`, `serviceMinutesForStop`, `isRoutableStop`; el ETA planeado se compone una vez y queda en `trip_stops.eta_at`. | E05 **no** lo toca: el ETA vivo va a una proyección propia (`AD-34`). |
| `apps/api/src/dispatch/geo.ts` | Solo `haversineMeters` y `distanceMeters` (semiverseno, metros enteros). | E05 añade distancia punto-polilínea y radio, y las mueve al paquete compartido para que las usen ingestor, API y reportes (`AD-35`). |
| `apps/api/src/dispatch/trip-routes.ts` | Rutas de despacho con Zod, `roles`, `withTransaction`; `POST /api/v1/internal/dispatch/trips/start-by-unit` con `config.auth: 'internal'`. | Replica el patrón para `/api/v1/telemetry/*` y añade `POST /api/v1/dispatch/trips/:id/close`. |
| `packages/core/src/schemas.ts` | Zod + `type X = z.infer`; `ORDER_STATUSES`, `TRIP_STATUSES`, `DISPATCH_EVENT_TYPES` ya incluyen `trip_closed`. | Añade los esquemas de telemetría y los tipos de alerta; `trip_closed` ya existe en E02 y solo lo emite el cierre manual. |
| `packages/core/src/errors.ts` | `ERROR_CODES` como objeto de constantes; `AppError(status, code, message, fields?)`. | Añade siete códigos nuevos; el sobre `{ code, message, fields? }` no cambia. |
| `infra/migrations/` | 9 archivos `YYYYMMDDNNNN_*.sql` reversibles con `dbmate`; `uuidv7()`, `TIMESTAMPTZ`, `NUMERIC(9,6)`, texto + `CHECK ... IN (...)`, `snake_case`, sin columna de empresa. | Añade once migraciones con ese patrón, incluida la primera tabla particionada del repositorio. |
| `apps/worker/src/index.ts` | Esqueleto: guard de migraciones, latido de 60 s. **Sin cola, sin cron, sin biblioteca de trabajos.** | Es el contenedor de la ingesta: bucle de barrido de 5 min con *advisory lock*, creación de particiones y trabajos de cierre y veredicto. |
| `infra/docker-compose.yml` | `postgres`, `api`, `worker`, `osrm`, `proxy`; nada de Traccar; el `worker` no recibe `INTERNAL_API_TOKEN`. | Añade `traccar` y `traccar-db`, publica solo el puerto del protocolo y entrega al `worker` el token interno, la URL y el token de Traccar. |
| `infra/Caddyfile` | `handle /api/* { reverse_proxy api:3000 }` con `encode gzip` global: **todo `/api/` queda publicado**, incluidas las rutas internas. | E05 separa el flujo SSE (sin compresión) y bloquea `/api/v1/internal/*` en el proxy (`AD-40`). |
| `apps/web/src/App.tsx` | Rutas `/mostrador`, `/despacho`, `/admin/*` y `/analisis` (esta última, `RoleShell` de relleno). No hay ruta de monitoreo. | Añade `/monitoreo` para `supervisor` y `dueno`, y hace que `/despacho` consuma el flujo en vez del sondeo. |
| `apps/web/src/pages/dispatch/PlanMap.tsx` | `@vis.gl/react-google-maps` con `MapFallback` y `MapErrorBoundary`; sin `EventSource`. | Reutiliza el mapa y añade el hook de flujo; no hay dependencia nueva ni clave de Google nueva (`AD-19` de E01). |
| `apps/api/test/` | Vitest; doble de `Pool` en memoria por coincidencia de SQL y suite real `describe.skipIf(!TEST_DB_URL)` que aplica migraciones arriba y abajo. | Repite ambos patrones; añade la suite real de particiones, idempotencia y disparadores de inmutabilidad. |

**El hueco concreto.** No existe ninguna tabla de telemetría, ni canal de tiempo real, ni trabajos en el `worker`, ni servicio de Traccar en el compose, ni columna de cierre manual en `trips`. El contrato de arranque por unidad está implementado y probado en E02 pero **nadie lo llama**. La ruta planeada existe y es la referencia del corredor, pero nada la evalúa contra movimiento. `/despacho` refresca por sondeo y no hay pantalla de monitoreo.

## Story seam contracts

El contrato legible por máquina, con DTOs, enums, códigos de error y parámetros exactos, vive en [contract.yaml](contract.yaml). Todos los errores usan el sobre único `{ code, message, fields? }` que ya aplica `setErrorHandler` en `apps/api/src/app.ts`.

Lectura bajo `/api/v1/telemetry`, roles `supervisor` y `dueno`. Escritura de tablero —resolver un aviso— y cierre manual: `supervisor`. Ingesta: `config.auth: 'internal'`, fuera de la cookie de sesión. `GET /api/v1/telemetry/units`, `GET /api/v1/telemetry/trips/:id/live` y `GET /api/v1/telemetry/stream` usan `config.auth: 'session_peek'`: validan la cookie sin deslizar la sesión ni reescribirla (`AD-33`).

### Ingesta y puente de protocolo

| Operación | Método y ruta | Comportamiento clave |
|---|---|---|
| Push de Traccar | `POST /api/v1/internal/telemetry/positions` | Acepta **una posición por petición**, en el sobre de reenvío de Traccar, y también un lote `{ positions: [...] }` para reenvíos manuales y pruebas. Responde `200` **solo después de confirmar la transacción**; si no, Traccar reintenta y el duplicado es inofensivo (D-5). Devuelve `{ accepted, duplicated, quarantined }`. Idempotente por llave de contenido (`AD-29`). Se autentica solo con `X-Internal-Token`, comparado en tiempo constante; el token **nunca** viaja en la URL (`AD-40`). |
| Estado de ingesta | `GET /api/v1/telemetry/ingest/status` | Última corrida del barrido, equipos vistos, puntos aceptados en 24 h y equipos en cuarentena. Es la pantalla que hoy no existe para saber si el puente entrega (D-6). Solo `supervisor` y `dueno`. |

**Sobre de reenvío (contrato de entrada).** Es el JSON que Traccar publica en su *forwarding*, no una invención nuestra:

```json
{
  "device": { "id": 42, "uniqueId": "356938035643809" },
  "position": {
    "id": 918273, "deviceId": 42,
    "fixTime": "2026-12-11T14:32:10.000+00:00",
    "latitude": 21.1219, "longitude": -101.6824,
    "speed": 24.7, "course": 187.5, "valid": true,
    "attributes": { "ignition": true }
  }
}
```

- El IMEI sale de `device.uniqueId`. `position.deviceId` es un identificador interno y numérico de Traccar: **nunca** se usa como identidad y no se guarda.
- `position.id` se descarta por la misma razón que el `positionId` de D-5.
- `speed` llega en nudos y se guarda en km/h; `fixTime` llega con desplazamiento UTC y se normaliza a instante UTC.
- El mapeo de campos se verifica contra la documentación de la **versión fijada de Traccar** antes de construir, y la prueba de humo es la de la hoja de instalación: el primer punto aparece en la jornada de la unidad correcta con hora UTC. Si `device.uniqueId` falta o no es un IMEI, la posición va a cuarentena con razón `payload_invalido`, que es visible y distinta de `imei_sin_unidad`; así una flota entera en cuarentena se ve como un error de contrato y no como equipos sin alta. La captura real del primer reenvío durante la instalación se congela como fixture de prueba, y todo payload que no mapee se guarda crudo en cuarentena: un cambio de versión se ve en una pantalla, no en la métrica.

### Posición viva y mapa

| Operación | Método y ruta | Comportamiento clave |
|---|---|---|
| Flota con posición | `GET /api/v1/telemetry/units` | Una fila por unidad activa con su posición viva, su hora de origen, su fuente y el estado de reporte de la unidad (`reportando`, `mudo`, `sin_telemetria`), derivado de `unit_reporting` y de cualquier fuente. Lee la proyección, nunca la tabla histórica (`AD-4`, `AD-32`). |
| Flujo del tablero | `GET /api/v1/telemetry/stream` | `text/event-stream` con `snapshot` inicial y deltas por `seq`; reanuda con `Last-Event-ID` o `?since=<seq>`. Reemplaza el sondeo de 30 s de `/despacho` (`AD-26` de E02, `AD-33`). |
| Viaje en vivo | `GET /api/v1/telemetry/trips/:id/live` | Próxima parada, ETA vivo, demora en minutos, distancia restante y cobertura. No modifica `trip_stops.eta_at` (`AD-34`). |

Eventos del flujo:

| `event` | `data` | Cuándo |
|---|---|---|
| `snapshot` | `{ units: UnitLive[], alerts: TelemetryAlert[], trips: TripLiveStatus[], serverTime, seq }` | Al abrir, **siempre**, incluso al reanudar. Es la verdad completa y hace que un cursor viejo nunca pierda estado. |
| `position` | `UnitLive` | La proyección de una unidad avanzó. Un punto atrasado **no** lo emite (`INV-6`). |
| `alert` | `TelemetryAlert` | Se abrió o se resolvió un aviso. |
| `trip` | `TripLiveStatus` | Cambió el estado del viaje, su ETA vivo o su veredicto. |
| `session` | `{ reason }` | La sesión se revocó o expiró: el cliente cierra y manda a `/login`. |

Todos los eventos llevan `id: <seq>`. Las tres proyecciones (`unit_live_position`, `alerts`, `trip_live`) toman su `seq` de **un solo contador en base** que se incrementa bajo bloqueo de fila dentro de la transacción de escritura, así que el orden de `seq` es el orden de confirmación y un lector que avanza a `max(seq)` no pierde un evento confirmado después con número menor (`AD-32`).

### Jornada de la unidad

| Operación | Método y ruta | Comportamiento clave |
|---|---|---|
| Jornada | `GET /api/v1/telemetry/units/:id/journey?date=YYYY-MM-DD` | Devuelve, ya compuesta y ordenada por hora de origen: los viajes del día operativo con su ruta planeada y su veredicto, los puntos efectivos, los eventos de geocerca, las alertas y la bitácora `dispatch_events`. El cliente pinta; no une fuentes (`KR-1.1`). |
| Puntos de un viaje | `GET /api/v1/telemetry/trips/:id/track` | Trayectoria real ordenada por hora de origen, con fuente declarada. Es la lectura que `E08` comparará contra el plan; E05 solo la sirve (`INV-10`). |

La jornada aplica la preferencia de fuente en el backend y marca cada punto con su `source`; el punto del teléfono no se borra, se muestra como corroboración (`AD-31`).

### Alertas del tablero

| Operación | Método y ruta | Comportamiento clave |
|---|---|---|
| Alertas | `GET /api/v1/telemetry/alerts?status=activa&since=<seq>` | Por defecto, solo activas, ordenadas por hora de origen. El tablero y el flujo leen la misma fila (`AD-36`). |
| Resolver | `POST /api/v1/telemetry/alerts/:id/resolve` | Cuerpo `{ resolution: 'atendido' \| 'falso_positivo', note?: string }`. `atendido` deja la alerta en `resuelta`; `falso_positivo`, en `descartada`. Guarda `resolved_by`, `resolved_at` y la nota: es la decisión con autor y hora que exige `INV-3`. `409 ALERT_ALREADY_RESOLVED` si ya estaba cerrada. |

### Cierre del viaje

| Operación | Método y ruta | Comportamiento clave |
|---|---|---|
| Cerrar a mano | `POST /api/v1/dispatch/trips/:id/close` | Solo `supervisor`, solo `en_curso`. Cuerpo `{ closedAt?, reason? }`; un `closedAt` anterior a `started_at` o futuro responde `400 VALIDATION_ERROR` con `fields.closedAt` (`INV-18`). Escribe `closed_by`, `close_source = 'manual'`, `closed_at` y `dispatch_events:trip_closed`; calcula el veredicto (`AD-37`, `AD-38`). |
| Excluir a mano | `POST /api/v1/dispatch/trips/:id/exclude` | Solo `supervisor`, solo `cerrado` y con veredicto no congelado salvo que ya esté excluido. Cuerpo `{ reason }` obligatorio; responde `TripDetail`; `409 TRIP_NOT_EXCLUDABLE` si el viaje no está cerrado o el veredicto congelado no es ya excluido (`E05-REQ-57`). Excluir no cambia el estado del viaje; repetirlo sobre un viaje ya excluido devuelve 200 sin cambio. |
| Cerrar solo | el ingestor | La entrada sostenida al corralón cierra el viaje con `close_source = 'automatico'` y `closed_by = NULL`. No escribe `dispatch_events` —`author_id` es `NOT NULL` y un acto automático no tiene autor— y su rastro es la columna del viaje más los `geofence_events` que lo probaron. |

**Códigos de error nuevos:** `TRIP_NOT_CLOSABLE`, `TRIP_ALREADY_CLOSED`, `TRIP_NOT_EXCLUDABLE`, `ALERT_NOT_FOUND`, `ALERT_ALREADY_RESOLVED`, `TELEMETRY_UNIT_UNKNOWN`, `STREAM_UNAVAILABLE`.

`TELEMETRY_UNIT_UNKNOWN` no es un error del push: un equipo sin unidad resuelta se **cuarentena** y el lote responde `200` con `quarantined > 0`, porque un 4xx haría que Traccar reintentara para siempre un punto que nunca va a resolver (D-6).

### Costura con otras épicas

| Consumidor | Qué toma | Cómo |
|---|---|---|
| `E02` | Retirar el sondeo de `/despacho` | Consume el mismo flujo SSE; `GET /dispatch/board` se queda como carga inicial y para el aviso de viaje sin arrancar, que sigue siendo de E02. |
| `E03` | Escribir puntos y eventos del teléfono | Llama al normalizador compartido (`packages/telemetry`) desde su endpoint de sincronización. No hay segundo camino de escritura (`AD-8`, `AD-30`). |
| `E04` | Kilómetros y paradas por gasolinera | Lee `telemetry_points` por unidad y ventana; no reinterpreta la geocerca. |
| `E06` | Comparación entre periodos | Lee `trip_verdicts` para excluir lo incompleto; no recalcula el veredicto. |
| `E07` | Alta y salud del dispositivo | Administra `devices` sobre el esquema que fija `AD-41`, sin renombrar ni cambiar la nulabilidad de `imei`, `unit_id`, `is_active`, `last_seen_at`, `last_point_at`. |
| `E08` | Plan contra real | Lee `GET /api/v1/telemetry/trips/:id/track` y las versiones de `trip_planned_routes`. |

## Data schema and migrations

Once migraciones `dbmate`, en este orden, reversibles en orden inverso. Las particiones se crean explícitamente: no se agrega `pg_partman` ni ninguna extensión (`AD-3`).

| Archivo | Crea | Altera |
|---|---|---|
| `202612110001_telemetry_devices.sql` | `devices` | — |
| `202612110002_telemetry_points.sql` | `telemetry_points` (particionada), `telemetry_quarantine`, `ingest_cursors`, `ingest_runs` | — |
| `202612110003_telemetry_live.sql` | `unit_live_position`, `unit_reporting`, `unit_geofence_state`, `trip_live`, `telemetry_stream_seq` | — |
| `202612110004_telemetry_geofences_alerts.sql` | `geofences`, `geofence_events`, `alerts` | — |
| `202612110005_geofences_active_corralon.sql` | — | índice único parcial `geofences_active_corralon_uidx` (un solo corralón activo) |
| `202612110006_telemetry_settings.sql` | — | `company_settings` (+`telemetry_corridor_width_m`, +`telemetry_stop_radius_m`, +`corralon_expected_arrival`, +`corralon_tolerance_minutes`) |
| `202612110007_trip_live_next_stop_fk.sql` | — | `trip_live.next_stop_id` y `alerts.trip_stop_id` a `ON DELETE SET NULL` |
| `202612110008_soft_refs_deploy_safety.sql` | — | endurece las llaves blandas de `007` (`NOT VALID` + `VALIDATE`, `lock_timeout`) |
| `202612110009_alerts_unit_time.sql` | — | índice `alerts_unit_time_idx (unit_id, origin_time DESC)` |
| `202612110010_trip_verdicts.sql` | `trip_verdicts` | `trips` (+`closed_by`, +`close_source`, +`trips_close_coherent`, índices `trips_unit_started_idx` y `trips_closed_at_idx`), `company_settings` (+`verdict_min_coverage`, +`verdict_reconciliation_hours`) |
| `202612140001_telemetry_settings_audit.sql` | — | `company_settings` (+`telemetry_settings_updated_by`, +`telemetry_settings_updated_at`), `geofences` (+`updated_by`); nullable y sin backfill |

### `devices` — resolución mínima IMEI → unidad

```sql
CREATE TABLE devices (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  imei TEXT NOT NULL,
  unit_id UUID REFERENCES units(id),
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_seen_at TIMESTAMPTZ,
  last_point_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX devices_imei_uidx ON devices (imei);
CREATE INDEX devices_unit_idx ON devices (unit_id) WHERE is_active;
```

`unit_id` es nullable a propósito: un equipo puede darse de alta antes de tener unidad (E07) y el normalizador lo manda a cuarentena mientras siga nulo. Varios equipos pueden apuntar a la misma unidad —el repuesto—; cambiar de equipo no crea ni divide la historia de la unidad (`AD-2`). `last_seen_at` es la última posición **aceptada**, con o sin fix, y describe el equipo para `E07`; `last_point_at` es la última posición con `valid = true`. `KR-3.1` **no** se mide aquí: una unidad rastreada solo por teléfono no tiene fila en esta tabla y contaría como muda. Se mide en `unit_reporting`.

### `telemetry_points` — append-only y particionada por mes

```sql
CREATE TABLE telemetry_points (
  id UUID NOT NULL DEFAULT uuidv7(),
  unit_id UUID NOT NULL REFERENCES units(id),
  device_id UUID REFERENCES devices(id),
  source TEXT NOT NULL CHECK (source IN ('localizador', 'telefono')),
  origin_time TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  lat NUMERIC(9, 6) NOT NULL,
  lng NUMERIC(9, 6) NOT NULL,
  speed_kmh NUMERIC(6, 2) CHECK (speed_kmh >= 0),
  heading_deg SMALLINT CHECK (heading_deg BETWEEN 0 AND 359),
  ignition BOOLEAN,
  valid BOOLEAN NOT NULL DEFAULT true,
  accuracy_m SMALLINT,
  content_hash BYTEA NOT NULL,
  PRIMARY KEY (id, origin_time),
  CONSTRAINT telemetry_points_content_key UNIQUE (origin_time, content_hash)
) PARTITION BY RANGE (origin_time);
```

- `source` cumple `INV-1`; `origin_time` es la hora del equipo (o del teléfono corregida) y `received_at` la del servidor (`INV-2`). Nada se ordena por `received_at`.
- `valid = false` marca un punto sin fix y **no** se descarta: es evidencia de bloqueo (D-3). Ni la proyección ni las alertas lo usan como posición. Un punto del teléfono es `valid = false` si la app no trae fix o si `accuracy_m > 100`; sin esa regla, un punto con ochocientos metros de error movería el corredor y el corralón de una unidad que solo lleva teléfono.
- La llave de contenido es `sha256(source | identidad | origin_time UTC | lat 6 decimales | lng 6 decimales)`, donde `identidad` es el IMEI para el localizador y el identificador de dispositivo que da la app para el teléfono. Incluye `source` para que un punto del teléfono y uno del localizador en el mismo segundo **no colisionen**: se guardan los dos y la deduplicación es de lectura (`AD-31`).
- `UNIQUE (origin_time, content_hash)` incluye la clave de partición y hace la inserción idempotente con `ON CONFLICT DO NOTHING` (D-5).
- La llave primaria incluye `origin_time` porque una tabla particionada no admite una única columna: es la forma correcta, no un compromiso.
- Índices por partición: `(unit_id, origin_time DESC)` y `(device_id, origin_time DESC)`. Se declaran en la tabla padre y PostgreSQL los replica.

**Creación y retención de particiones.** La migración crea los meses en curso y los tres siguientes (`telemetry_points_2026_12` … `telemetry_points_2027_03`). El `worker` asegura la del mes en curso y la del siguiente al arrancar y una vez al día, con `CREATE TABLE ... PARTITION OF ... FOR VALUES FROM (...) TO (...)` y nombre `telemetry_points_YYYY_MM`. Ninguna partición se elimina antes de cumplir `TELEMETRY_RETENTION_MONTHS` (por defecto 36, `INV-20` y OQ-15): al cumplirse el plazo, un script de `infra/scripts/` la desprende y la archiva; nunca se hace `DELETE` sobre filas.

**Inmutabilidad.** Un disparador `BEFORE UPDATE OR DELETE` y `BEFORE TRUNCATE` sobre la tabla padre lanza excepción (`INV-17`). El desprendimiento de una partición no es `DELETE` y sigue permitido para la archivación.

### `telemetry_quarantine` — lo que no resuelve, no se tira

```sql
CREATE TABLE telemetry_quarantine (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  imei TEXT,
  source TEXT NOT NULL,
  origin_time TIMESTAMPTZ,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reason TEXT NOT NULL CHECK (reason IN ('imei_sin_unidad', 'payload_invalido', 'fuera_de_ventana')),
  payload JSONB NOT NULL
);
```

Append-only, con el mismo disparador. Alimenta la pantalla de estado de ingesta y la revisión de `E07`. Un punto en cuarentena no es pérdida silenciosa (D-6); `imei` queda nullable porque un sobre inválido puede no traerlo.

### `ingest_cursors` y `ingest_runs`

```sql
CREATE TABLE ingest_cursors (
  device_id UUID PRIMARY KEY REFERENCES devices(id),
  last_origin_time TIMESTAMPTZ NOT NULL,
  last_swept_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ingest_runs (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  started_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ,
  devices INTEGER NOT NULL DEFAULT 0,
  accepted INTEGER NOT NULL DEFAULT 0,
  duplicated INTEGER NOT NULL DEFAULT 0,
  quarantined INTEGER NOT NULL DEFAULT 0,
  error TEXT
);
```

El cursor vive en la base y no en memoria, porque `api` y `worker` son procesos distintos y cualquiera puede reiniciarse (`AD-11`). El barrido pide `last_origin_time - 10 min` y avanza el cursor al máximo `origin_time` **después** de confirmar (`AD-30`). Si un equipo no tiene fila de cursor —primer barrido tras el alta—, la ventana arranca en `now() - 24 h`; el push crea la fila cuando llega su primer punto.

### `unit_live_position` — la proyección que solo avanza

```sql
CREATE TABLE unit_live_position (
  unit_id UUID PRIMARY KEY REFERENCES units(id),
  lat NUMERIC(9, 6) NOT NULL,
  lng NUMERIC(9, 6) NOT NULL,
  origin_time TIMESTAMPTZ NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('localizador', 'telefono')),
  speed_kmh NUMERIC(6, 2),
  heading_deg SMALLINT,
  ignition BOOLEAN,
  point_id UUID NOT NULL,
  seq BIGINT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

La escritura es una sola sentencia, y su `WHERE` es la regla de `INV-6`:

```sql
INSERT INTO unit_live_position (...) VALUES (...)
ON CONFLICT (unit_id) DO UPDATE SET ... , seq = $seq
WHERE EXCLUDED.origin_time > unit_live_position.origin_time;
```

Con un punto atrasado el `DO UPDATE` no se ejecuta: no cambia la fila, no consume un `seq` nuevo y **no se emite nada por el flujo**. La fila guarda `source` para que la pantalla pueda decir de dónde viene (`INV-1`). No guarda estado de geocerca: eso vive en `unit_geofence_state` para que una entrada y una salida tengan transición explícita.

### `unit_reporting` — el pulso de la unidad, de cualquier fuente

```sql
CREATE TABLE unit_reporting (
  unit_id UUID PRIMARY KEY REFERENCES units(id),
  last_seen_at TIMESTAMPTZ NOT NULL,
  last_valid_point_at TIMESTAMPTZ,
  last_source TEXT NOT NULL CHECK (last_source IN ('localizador', 'telefono')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

Se escribe con **todo punto aceptado**, avance o no la posición viva: mide el conducto, no el dato, y por eso un punto atrasado también la actualiza. Es la fuente de `KR-3.1` y del estado `reportando` del mapa, y es la razón por la que una unidad rastreada solo por teléfono cuenta igual que la que lleva localizador. Sin esta tabla, `KR-3.1` leería `devices.last_seen_at` y toda la flota sin localizador aparecería muda (`AD-32`).

### `telemetry_stream_seq` — el cursor del flujo

```sql
CREATE TABLE telemetry_stream_seq (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  last_seq BIGINT NOT NULL DEFAULT 0
);
```

Cada transacción que cambia una proyección toma su número al inicio con `UPDATE telemetry_stream_seq SET last_seq = last_seq + 1 WHERE id = 1 RETURNING last_seq`. El bloqueo de fila serializa la escritura de telemetría —menos de un punto por segundo— y garantiza que `seq` crece en el orden en que se confirma. Tomarlo al inicio y no al final evita el interbloqueo entre el push y el barrido cuando ambos tocan la misma unidad. Un rollback deja un hueco en la numeración: es inocuo, porque el lector pide `seq > cursor` y nunca espera números consecutivos.

### `unit_geofence_state`

```sql
CREATE TABLE unit_geofence_state (
  unit_id UUID NOT NULL REFERENCES units(id),
  geofence_key TEXT NOT NULL,
  inside BOOLEAN NOT NULL,
  since TIMESTAMPTZ NOT NULL,
  evidence_count SMALLINT NOT NULL DEFAULT 0,
  last_point_id UUID,
  PRIMARY KEY (unit_id, geofence_key)
);
```

`geofence_key` es estable y legible: `corralon:<id>`, `corredor:<tripId>:<routeVersion>`, `parada:<tripStopId>`. La llave incluye la versión de la ruta para que un recálculo del plan no arrastre el estado del corredor anterior. Es estado de trabajo, no evidencia: la evidencia durable es `geofence_events`.

### `geofences` y `geofence_events`

```sql
CREATE TABLE geofences (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  kind TEXT NOT NULL CHECK (kind IN ('corralon', 'sitio')),
  name TEXT NOT NULL,
  lat NUMERIC(9, 6) NOT NULL,
  lng NUMERIC(9, 6) NOT NULL,
  radius_m INTEGER NOT NULL CHECK (radius_m BETWEEN 10 AND 5000),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX geofences_kind_name_uidx ON geofences (kind, lower(name));

CREATE TABLE geofence_events (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  unit_id UUID NOT NULL REFERENCES units(id),
  trip_id UUID REFERENCES trips(id),
  geofence_kind TEXT NOT NULL CHECK (geofence_kind IN ('corredor', 'parada', 'corralon', 'sitio')),
  geofence_key TEXT NOT NULL,
  event TEXT NOT NULL CHECK (event IN ('entrada', 'salida')),
  origin_time TIMESTAMPTZ NOT NULL,
  point_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT geofence_events_idempotent UNIQUE (geofence_key, unit_id, event, origin_time)
);
CREATE INDEX geofence_events_unit_time_idx ON geofence_events (unit_id, origin_time DESC);
CREATE INDEX geofence_events_trip_idx ON geofence_events (trip_id, geofence_kind);
```

Solo el corralón es una fila de `geofences`, y su `radius_m` es **el único radio de corralón del sistema**. El corredor se **deriva** de la versión vigente de `trip_planned_routes` más `company_settings.telemetry_corridor_width_m`, y la parada se deriva de su `lat`/`lng` más `telemetry_stop_radius_m`. Guardar una fila por corredor y por viaje sería duplicar la ruta planeada, que ya es la fuente (`AD-23` de E02).

`geofence_events` es append-only y es **la evidencia durable** de `INV-4` y de `KR-3.2`: la noche cuenta si hay una fila de `entrada` al corralón con hora de origen dentro de la ventana esperada. No escribe ningún estado de pedido.

La migración siembra el corralón desde `company_settings.dist_center_lat/lng` con `radius_m = 200` cuando el centro ya está configurado y no hay fila. Si no existe, el ingestor **no inventa** una: no evalúa corralón, no arranca ni cierra por telemetría, y `GET /telemetry/ingest/status` devuelve `corralonConfigured: false`. El corralón y los seis parámetros del seguimiento se administran en `GET /api/v1/admin/seguimiento`, `PUT /api/v1/admin/seguimiento/corralon` y `PUT /api/v1/admin/seguimiento/parametros` (solo `administrador`), con autor y hora en `company_settings.telemetry_settings_updated_by/at` y `geofences.updated_by` (`AD-39`).

### `alerts`

```sql
CREATE TABLE alerts (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  type TEXT NOT NULL CHECK (type IN (
    'arranque_sin_telemetria', 'demora', 'salida_de_corredor',
    'corralon_fuera_de_hora', 'envios_abiertos',
    'cierre_sugerido', 'viaje_sin_cerrar')),
  status TEXT NOT NULL DEFAULT 'activa' CHECK (status IN ('activa', 'resuelta', 'descartada')),
  unit_id UUID NOT NULL REFERENCES units(id),
  trip_id UUID REFERENCES trips(id),
  trip_stop_id UUID REFERENCES trip_stops(id),
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  origin_time TIMESTAMPTZ NOT NULL,
  dedupe_key TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  seq BIGINT NOT NULL,
  resolved_at TIMESTAMPTZ,
  resolved_by UUID REFERENCES users(id),
  resolution_note TEXT
);
CREATE UNIQUE INDEX alerts_active_dedupe_uidx ON alerts (dedupe_key) WHERE status = 'activa';
CREATE INDEX alerts_status_opened_idx ON alerts (status, opened_at DESC);
CREATE INDEX alerts_trip_idx ON alerts (trip_id);
```

El índice parcial único sobre `dedupe_key` con `status = 'activa'` es la regla de `AD-36`: una alerta activa por condición, aunque el ingestor vuelva a ver la misma salida cinco veces. `seq` se toma del contador al abrir **y al resolver**, para que la resolución también viaje por el flujo. `origin_time` es la hora del hecho —la del punto que lo disparó—, no la del reloj del servidor.

### `trip_live` y `trip_verdicts`

```sql
CREATE TABLE trip_live (
  trip_id UUID PRIMARY KEY REFERENCES trips(id),
  next_stop_id UUID REFERENCES trip_stops(id),
  eta_at TIMESTAMPTZ,
  delay_minutes INTEGER,
  distance_remaining_m INTEGER,
  coverage_ratio NUMERIC(5, 4),
  point_origin_time TIMESTAMPTZ,
  computed_at TIMESTAMPTZ,
  seq BIGINT NOT NULL
);

CREATE TABLE trip_verdicts (
  trip_id UUID PRIMARY KEY REFERENCES trips(id),
  verdict TEXT NOT NULL CHECK (verdict IN ('completo', 'incompleto', 'excluido')),
  coverage_ratio NUMERIC(5, 4),
  threshold NUMERIC(5, 4) NOT NULL,
  rule_version SMALLINT NOT NULL,
  evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  evaluated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  frozen_at TIMESTAMPTZ,
  excluded_by UUID REFERENCES users(id),
  exclusion_reason TEXT,
  CONSTRAINT trip_verdicts_exclusion_coherent CHECK (
    (verdict = 'excluido' AND exclusion_reason IS NOT NULL)
    OR (verdict <> 'excluido' AND exclusion_reason IS NULL AND excluded_by IS NULL))
);
```

`trip_live` es una proyección de lectura y se puede sobrescribir sin límite: no es un hecho, es una foto. La escribe **solo `apps/api`**, que es el único proceso con el cliente de OSRM (`AD-34`). `trip_verdicts` es un juicio guardado y **congelado** al cerrar la ventana; conserva el umbral y la versión de la regla con que se calculó, para que un cambio de parámetro no reescriba la historia (`INV-9`). No hay veredicto `pendiente`: un viaje sin fila todavía no está juzgado, y `TripLiveStatus.verdict` viaja `null`. Un `excluido` exige `exclusion_reason`, y `excluded_by` queda nulo cuando la exclusión es del sistema —viaje cancelado— y lleva autor cuando la decide una persona.

### Alteraciones

```sql
ALTER TABLE trips
  ADD COLUMN closed_by UUID REFERENCES users(id),
  ADD COLUMN close_source TEXT CHECK (close_source IS NULL OR close_source IN ('automatico', 'manual')),
  ADD CONSTRAINT trips_close_coherent CHECK (
    (status = 'cerrado') = (closed_at IS NOT NULL)
    AND (close_source IS NULL OR closed_at IS NOT NULL));

ALTER TABLE company_settings
  ADD COLUMN telemetry_corridor_width_m INTEGER NOT NULL DEFAULT 500
    CHECK (telemetry_corridor_width_m BETWEEN 100 AND 5000),
  ADD COLUMN telemetry_stop_radius_m INTEGER NOT NULL DEFAULT 150
    CHECK (telemetry_stop_radius_m BETWEEN 20 AND 1000),
  ADD COLUMN corralon_expected_arrival TIME NOT NULL DEFAULT '20:00',
  ADD COLUMN corralon_tolerance_minutes INTEGER NOT NULL DEFAULT 90
    CHECK (corralon_tolerance_minutes BETWEEN 0 AND 720),
  ADD COLUMN verdict_min_coverage NUMERIC(5, 4) NOT NULL DEFAULT 0.8000
    CHECK (verdict_min_coverage BETWEEN 0 AND 1),
  ADD COLUMN verdict_reconciliation_hours INTEGER NOT NULL DEFAULT 72
    CHECK (verdict_reconciliation_hours BETWEEN 1 AND 720);
```

`trips_close_coherent` no puede agregarse como válido si hubiera viajes `cerrado` sin `closed_at`; hoy no hay ninguno porque nada escribe `cerrado`. La migración lo verifica antes con un `DO` que aborta si encuentra filas incoherentes, para que falle en ensayo y no en producción.

La demora **no** agrega columna ni umbral: usa `delivery_alert_minutes = 20` del contrato de E02. Un segundo umbral sería dos verdades sobre el mismo atraso.

## Component and state flows

### Push: Traccar llama, el normalizador escribe

```mermaid
sequenceDiagram
  participant EQ as Equipo FMC130
  participant PH as Teléfono (E03)
  participant TR as Traccar
  participant API as api
  participant DB as PostgreSQL
  participant SSE as Flujo SSE
  EQ->>TR: posición por TCP (Codec 8E)
  TR->>API: POST /internal/telemetry/positions (token)
  PH->>API: sincronización E03, source=telefono
  API->>API: normaliza (hash, nudos→km/h, uniqueId→unidad)
  API->>DB: BEGIN; toma telemetry_stream_seq
  API->>DB: insert puntos ON CONFLICT DO NOTHING
  API->>DB: cuarentena si no resuelve; devices y unit_reporting
  API->>DB: avanza unit_live_position WHERE origin_time mayor
  API->>DB: evalúa geocercas, abre/resuelve alertas, arranca o cierra
  API->>DB: COMMIT
  API-->>TR: 200 { accepted, duplicated, quarantined }
  SSE->>DB: SELECT ... WHERE seq > cursor (cada 2 s)
  SSE-->>API: emite position / alert / trip
```

El push hace todo en **una transacción por posición**: insertar, proyectar, evaluar y alertar. Si la transacción no confirma, no hay `200` y Traccar reintenta. El teléfono entra por el endpoint de sincronización de `E03`, que llama al mismo módulo: no hay un segundo camino de escritura, y su reconciliación es la cola offline de esa épica (`INV-14`), no el barrido de Traccar. El flujo SSE no recibe un aviso interno: lee la proyección (`AD-33`). El ETA vivo no se calcula aquí: es del `api` al servir la pantalla (`AD-34`).

### Barrido: completa lo que el push perdió

```mermaid
flowchart TD
  A["worker despierta cada 5 min"] --> B{"pg_try_advisory_lock(ingesta)"}
  B -- no --> A
  B -- sí --> C["asegura particiones del mes y del siguiente"]
  C --> D["por equipo activo con unidad"]
  D --> E["GET Traccar /api/positions?deviceId&from=cursor-10min&to=now"]
  E --> F["normaliza y escribe con el mismo normalizador"]
  F --> G["cursor.last_origin_time = max(origin_time) tras COMMIT"]
  G --> D
  D --> H["registra ingest_runs"]
  H --> I["recalcula veredictos de viajes cerrados con puntos atrasados"]
  I --> A
```

El solape de 10 minutos es deliberado: cuesta puntos duplicados que `ON CONFLICT DO NOTHING` absorbe y evita perder el que llegó justo en el borde. El *advisory lock* evita dos barridos simultáneos si el proceso se reinicia a mitad. Si Traccar no responde, la corrida se registra con `error` y el cursor **no** avanza: el siguiente intento vuelve a pedir la misma ventana. El barrido tampoco calcula ETA ni escribe `trip_live`: eso necesita OSRM y OSRM solo se llama desde `apps/api`.

### Evaluación por punto que avanza la posición viva

1. **Corralón, salida:** si el estado previo era `inside` y el punto cae fuera, escribe `geofence_events:salida` y, si la unidad tiene un viaje `asignado` con `planned_departure_at - 60 min <= origin_time`, llama a `startTripByUnit` con la hora del punto. El `api` lo llama en proceso; el `worker`, por el contrato interno.
2. **Corralón, entrada:** distancia al centro ≤ `geofences.radius_m` y permanencia real —dentro durante 5 min con al menos 2 puntos—, venga de localizador o de teléfono. Escribe `geofence_events:entrada`. Si el punto cae en la compuerta —`planned_return_at - max(30 min, 10 % de la duración planeada)`— o después, cierra (`AD-37`); si cae antes, abre `cierre_sugerido` y no cierra.
3. **Corredor:** distancia a la polilínea de la versión vigente ≤ `telemetry_corridor_width_m`. Salida sostenida abre alerta; la entrada de vuelta la resuelve.
4. **Parada:** distancia al pin de la siguiente parada no visitada ≤ `telemetry_stop_radius_m`. La entrada es **evidencia** (`INV-4`): escribe `geofence_events`, resuelve la alerta de demora de esa parada y avanza la siguiente parada; no cambia el estado del pedido. Las paradas sin pin —la comida— no se evalúan.
5. **Demora:** `now > trip_stops.eta_at + delivery_alert_minutes` y la parada con pin sin evidencia de arribo.
6. **ETA vivo:** lo calcula el `api` al servir `GET /telemetry/trips/:id/live` o al empujar un `trip` por el flujo, como máximo cada 60 s por viaje o antes si el camión se movió más de 200 m (`AD-34`).
7. **Viaje sin cerrar:** el barrido abre `viaje_sin_cerrar` cuando `planned_return_at + 2 h` pasó y el viaje sigue `en_curso`. Es la única salida para el camión que no vuelve al radio o que se queda fuera del patio, y evita que la unidad quede tomada por el índice de `AD-21` sin que nadie sepa por qué.

La distancia se mide con proyección local equirectangular a metros y distancia punto-segmento sobre la polilínea. Es suficiente para 100 km de radio y evita PostGIS (`AD-10`).

### Estados del viaje

```mermaid
stateDiagram-v2
  [*] --> asignado: POST /dispatch/trips
  asignado --> en_curso: POST /trips/:id/depart (manual)
  asignado --> en_curso: salida del corralón (telemetría)
  asignado --> cancelado: POST /trips/:id/cancel
  en_curso --> cerrado: entrada sostenida desde la compuerta del regreso
  en_curso --> cerrado: POST /trips/:id/close (supervisor)
  cerrado --> cerrado: llega telemetría atrasada (solo veredicto)
  cancelado --> [*]
  cerrado --> [*]
```

Un viaje `cerrado` sigue aceptando puntos: entran a la historia, actualizan `trip_verdicts` mientras la ventana siga abierta y **no** reabren el viaje (`INV-6`, `AD-38`). Un viaje `cancelado` no se juzga: su veredicto es `excluido` con razón `cancelado` y autor nulo.

### Cierre automático

1. La unidad tiene un viaje `en_curso`.
2. Llega un punto que avanza la posición viva y cae dentro del corralón.
3. `unit_geofence_state` acumula evidencia: dentro durante 5 min con al menos 2 puntos, **de cualquier fuente**. La ignición no participa: un teléfono no la reporta y una regla que la exija dejaría sin cerrar a toda la flota rastreada por teléfono.
4. Compuerta: si el punto cae antes de `planned_return_at - max(30 min, 10 % de la duración planeada)`, el ingestor **no cierra** y abre `cierre_sugerido`. Es la vuelta a cargar a media ruta, no el final del turno.
5. Si cae en la compuerta o después, cierra: `closed_at` es la `origin_time` del punto que completó la evidencia, no `now()` (la hora del hecho manda, `INV-2`).
6. Escribe `close_source = 'automatico'`, `closed_by = NULL`, **sin** `dispatch_events`, y calcula el veredicto. La prueba del cierre son los `geofence_events` que lo dispararon.
7. Si pasan 2 h desde `planned_return_at` y el viaje sigue `en_curso`, el barrido abre `viaje_sin_cerrar`: el camión no volvió o volvió fuera del radio. El detalle guarda los minutos de retraso y si la unidad sigue reportando, porque «sigue en ruta» y «sin reporte» son problemas distintos. Sin esa alerta, la unidad queda tomada y el despacho siguiente falla con `TRIP_UNIT_BUSY` sin decir por qué.

Si al cerrar quedan pedidos sin evidencia de entrega, abre la alerta `envios_abiertos` con la lista. **No bloquea el cierre**: el PRD pide visibilizar los envíos abiertos, no impedir que el viaje termine.

### Veredicto de continuidad

- **Cobertura.** El intervalo `[started_at, closed_at]` se divide en celdas de **10 minutos**. Una celda está cubierta si contiene al menos un punto efectivo con `valid = true`. `coverage_ratio = celdas cubiertas / celdas totales`. La celda es de 10 y no de 5 por la cadencia: con 300 s detenido, una celda de 5 minutos queda en el límite y un punto que cae en el borde deja la celda vecina vacía sin que falte telemetría. Con 10 minutos entran dos puntos por celda y el hueco que se ve es un hueco real. Un viaje de 6 h son 36 celdas y un 80 % permite unos 70 minutos sin dato; es una cuenta que el dueño puede explicar sin conocer el sistema.
- **Regla.** `completo` si la cobertura alcanza `verdict_min_coverage` **y** existen `started_at`, `closed_at` y una ruta planeada vigente. `incompleto` en cualquier otro caso. `excluido` si el viaje se canceló —razón `cancelado`, autor nulo— o si el supervisor lo excluye con motivo, autor y hora.
- **Recálculo.** Al cerrar y en cada barrido que haya insertado puntos dentro de `[started_at, closed_at]` de un viaje cerrado con `frozen_at IS NULL`. Un trabajo nocturno congela los que ya salieron de `verdict_reconciliation_hours`.
- **Versión.** `rule_version = 1` para esta regla. Cambiar la regla sube la versión; los veredictos viejos conservan la suya y no se recalculan (`INV-9`).
- **Sin ruta vigente.** Un viaje cuya ruta no se pudo calcular nunca es `completo`; es la consecuencia honesta de que la cobertura se juzgue contra un plan que existe (`INV-9`).

### Puntos atrasados (INV-6)

| Qué llega | Historia | Posición viva | Alertas | Veredicto |
|---|---|---|---|---|
| Punto con `origin_time` mayor | Se inserta | Avanza y emite `position` | Se evalúa | No aplica |
| Punto con `origin_time` menor | Se inserta | No se toca | **No se disparan** | Se recalcula si cae en un viaje cerrado no congelado |
| Punto de un equipo sin unidad | Cuarentena | No se toca | No se disparan | No aplica |

La segunda fila es la que evita el ruido que el invariante prohíbe: un lote de dos días de puntos perdidos no produce cien alertas de corredor ni una posición viva falsa.

### Flujo SSE

Un lector por conexión: al abrir emite `snapshot` y fija el cursor; después, cada 2 s, consulta `unit_live_position`, `alerts` y `trip_live` por `seq > cursor`, emite lo que cambió y avanza. Cada 15 s envía una línea de comentario (`: ping`) para que el proxy no cierre la conexión. Cada 5 min revalida la sesión **sin** hacer *sliding*; si está revocada, emite `event: session` y cierra (`AD-14`, `AD-33`). Al reconectar, el navegador manda `Last-Event-ID`; como el `snapshot` llega siempre primero, un cursor viejo no pierde estado y los deltas repetidos son inofensivos porque el cliente indexa por `unitId` y por `id` de alerta.

## Invariants and decisions

### AD-29 — La ingesta tiene una sola escritura y una llave de contenido

- **Binds:** ingesta, barrido, E03
- **Prevents:** dos llaves de idempotencia distintas entre el push y el barrido, que un reintento de Traccar duplique puntos, que el `positionId` —secuencia local de Traccar— se use como identidad y se rompa al reconstruir su base, y que un punto del teléfono desaparezca por chocar con uno del localizador.
- **Rule:** `packages/telemetry` expone `normalizeAndStore(client, event)` y es el único camino de escritura de telemetría. La identidad del equipo es `device.uniqueId` (IMEI); `position.id` y `position.deviceId` se descartan. La llave es `sha256(source | identidad | origin_time UTC | lat 6 decimales | lng 6 decimales)`; la inserción es `ON CONFLICT DO NOTHING`; el push responde `200` solo tras confirmar. Un evento sin unidad resuelta va a `telemetry_quarantine` y nunca se descarta; un sobre malformado se cuarentena como `payload_invalido`. La velocidad entra en nudos y se guarda en km/h. Un punto se guarda con `valid = false` —sin fix, o del teléfono con `accuracy_m > 100`— y nunca se usa como posición.
- **Why:** D-5 lo fija y `INV-1`, `INV-2`, `INV-6` e `INV-17` caen todos sobre el mismo punto de escritura; duplicar ese punto garantiza una discrepancia.
- Cumple `INV-1`, `INV-2`, `INV-6` e `INV-17`; D-3 y D-5 sin cambios.

### AD-30 — El push y el barrido comparten el normalizador, y el cursor vive en la base

- **Binds:** ingesta, barrido, E03
- **Prevents:** dos implementaciones de «normalizar» —una en el `api` y otra en el `worker`— que conviertan unidades o dedupliquen distinto, y un cursor en memoria que se pierda al reiniciar el contenedor.
- **Rule:** el módulo compartido se consume desde `apps/api` (push) y desde `apps/worker` (barrido). El barrido corre cada 5 min bajo `pg_try_advisory_lock`, pide `last_origin_time - 10 min` por equipo —o `now() - 24 h` si no hay cursor—, escribe con el mismo normalizador y avanza `ingest_cursors` solo tras confirmar. No se agrega cola, cron externo ni biblioteca de planificación.
- **Why:** `AD-8` pide un normalizador y `AD-11` dos procesos; el paquete compartido es la única forma de cumplir ambos sin estado compartido.
- Cumple `INV-6` y D-5; el horizonte de recuperación es el búfer de 14 días de Traccar (D-2, D-6).

### AD-31 — La deduplicación de fuentes es de lectura y vive en un solo módulo

- **Binds:** ingesta, proyección, jornada, E03, E08
- **Prevents:** que el mapa, la jornada y los reportes apliquen la regla de 90 s / 50 m cada uno a su manera, que alguien borre o «limpie» el punto del teléfono, y que una regla de distancia escrita en SQL discrepe de la del backend.
- **Rule:** los dos puntos se guardan. `packages/telemetry` expone `isPreferred(point, neighbors)`: cuando un punto del localizador y uno del teléfono de la misma unidad caen a menos de 90 s y 50 m, el del localizador es el preferido. El normalizador la aplica antes de avanzar la proyección —un punto del teléfono cubierto por el localizador se guarda y **no** mueve la posición viva— y los lectores la aplican sobre la ventana que ya traen. Presencia, corredor, corralón y distancia usan solo puntos preferidos; el del teléfono queda como corroboración y como evidencia del acto de entrega.
- **Why:** D-5 lo fija como regla de lectura, `INV-17` prohíbe resolverlo borrando y `AD-10` prohíbe mover la geometría a la base; un módulo es el único lugar donde la regla no se puede olvidar.
- Cumple `INV-1`, `INV-6` e `INV-17`; el teléfono nunca define presencia.

### AD-32 — La posición viva avanza solo por hora de origen y el flujo numera en orden de confirmación

- **Binds:** proyección, mapa, flujo, `KR-3.1`
- **Prevents:** que un lote de puntos atrasados mueva el camión en pantalla y dispare alertas falsas, y que el flujo salte un evento porque su número se asignó antes de confirmar.
- **Rule:** `unit_live_position` se escribe con `ON CONFLICT (unit_id) DO UPDATE ... WHERE EXCLUDED.origin_time > unit_live_position.origin_time`; solo esa rama usa el `seq` que la transacción tomó de `telemetry_stream_seq` al inicio. Cualquier cambio de `alerts` o `trip_live` toma también su número, incluida la resolución. El estado de reporte se lee de `unit_reporting`, que se actualiza con todo punto aceptado —también con el atrasado—, y **nunca** de esta fila: así una unidad rastreada solo por teléfono cuenta igual que una con localizador.
- **Why:** `AD-4` ya decidió la proyección; lo que faltaba fijar es que la monotonía es del `WHERE` y que el contador serializa la escritura para que `seq` y confirmación coincidan.
- Cumple `INV-6` y `KR-3.1`; `INV-1` se conserva porque la fila guarda su fuente.

### AD-33 — El flujo SSE es un lector con cursor, no un bus en memoria

- **Binds:** tablero, flujo, E02
- **Prevents:** un *hub* de eventos en memoria que se rompe con dos procesos, un contrato interno nuevo solo para empujar al `api`, un WebSocket que nadie pidió y un cursor que se queda corto y pierde la resolución de una alerta.
- **Rule:** `GET /api/v1/telemetry/stream` emite `snapshot` al abrir y después lee `unit_live_position`, `alerts` y `trip_live` por `seq > cursor` cada 2 s; manda `: ping` cada 15 s y revalida la sesión cada 5 min **sin** *sliding*. Un solo contador ordena el flujo y toda escritura de proyección consume número, así que la resolución de una alerta también llega. E05 cambia `/despacho` para consumir el mismo flujo y retira su sondeo de 30 s; `GET /dispatch/board` se queda como carga inicial.
- **Why:** el mapa solo escucha y `AD-9` prohíbe el canal de vuelta; con 40 unidades y menos de un punto por segundo, una consulta barata cada 2 s es más simple que cualquier bus.
- Cumple `AD-9` y `AD-26` de E02; `AD-14` se mantiene porque la revocación cierra el flujo en menos de 5 min y el flujo no extiende la sesión.

### AD-34 — El ETA vivo no reescribe el plan y lo calcula solo el `api`

- **Binds:** mapa, viaje en vivo, E08
- **Prevents:** que el mapa mueva `trip_stops.eta_at` y destruya la comparación plan-contra-real, que dos pantallas muestren demoras distintas, y que el `worker` llame a OSRM desde un proceso que no tiene el cliente.
- **Rule:** el ingestor (`apps/api` en el push y `apps/worker` en el barrido, vía `packages/telemetry`) escribe `trip_live.next_stop_id` y `seq` al avanzar la parada; al hacerlo limpia `eta_at`, `delay_minutes`, `distance_remaining_m`, `point_origin_time` y `coverage_ratio`. El resto de la fila —`eta_at`, `delay_minutes`, `distance_remaining_m`, `point_origin_time`, `computed_at`— lo escribe `apps/api` al servir `GET /telemetry/trips/:id/live` o al empujar un evento `trip`, y se recalcula como máximo cada 60 s por viaje o antes si el camión se movió más de 200 m. `trip_stops.eta_at` y `trip_planned_routes` no se tocan. La demora usa `delivery_alert_minutes = 20` del contrato de E02. Mientras no se haya calculado, `etaAt`, `delayMinutes`, `distanceRemainingM` y `coverageRatio` viajan `null`.
- **Why:** `INV-10` separa plan y real, `AD-27` de E02 congela el plan, `INV-13` deja el cálculo en el backend y `AD-11` separa procesos; el avance de parada no depende de OSRM y puede hacerlo el ingestor compartido, mientras el ETA vivo sigue siendo del `api`.
- Cumple `INV-10`, `INV-13` y `KR-1.1`.

### AD-35 — La geocerca es evidencia, no estado, y su geometría vive en un solo módulo

- **Binds:** geocercas, alertas, cierre, E08, `KR-3.2`
- **Prevents:** dos implementaciones de «distancia al corredor» —una en el ingestor y otra en el reporte— que discrepen sobre el mismo punto, dos radios de corralón con dueños distintos, y que una entrada de geocerca cambie el estado de un pedido.
- **Rule:** `packages/telemetry` calcula radio y distancia punto-polilínea con proyección local a metros. El corredor se deriva de la versión vigente de `trip_planned_routes` y del ancho configurado; la parada, de su pin y su radio; el corralón, de su fila en `geofences`, cuyo `radius_m` es el único radio del sistema. El cruce se registra en `geofence_events` como `entrada` o `salida`, con hora de origen, y **no** escribe `order_status`. La histéresis de entrada al corralón exige dentro durante 5 min **y** al menos 2 puntos; la del corredor, dos puntos consecutivos **o** 5 min; la de salida, el paso de dentro a fuera. Las tres son de tiempo y puntos, no de aparato: valen igual para localizador y teléfono. `KR-3.2` se mide contando esas filas de entrada dentro de la ventana esperada, no leyendo `unit_geofence_state`.
- **Why:** `AD-10` prohíbe PostGIS y exige un módulo compartido; `INV-4` prohíbe que el arribo mueva el pedido; `unit_geofence_state` es estado de trabajo y se sobrescribe, así que la evidencia tiene que ser append-only.
- Cumple `INV-4`, `INV-10` y `KR-3.2`.

### AD-36 — Las alertas son filas con ciclo de vida y una llave de deduplicación

- **Binds:** tablero, alertas, `INV-3`, `KR-3.2`
- **Prevents:** que la misma salida de corredor abra una alerta por punto, que el aviso de arranque se pierda por no tener dónde vivir, que la decisión del supervisor no quede registrada y que dos constructores inventen dos llaves de deduplicación para el mismo tipo.
- **Rule:** siete tipos, una fila por condición activa gracias al índice parcial único, y resolución con `resolution` (`atendido` o `falso_positivo`), `resolved_by`, `resolved_at` y nota. La resolución automática deja `resolved_by = NULL` y lo dice en la nota; la manual exige decisión y autor.

| Tipo | Se abre cuando | `dedupe_key` | Se resuelve |
|---|---|---|---|
| `arranque_sin_telemetria` | El viaje arranca y la unidad no tiene punto válido en `[started_at - 30 min, started_at]` | `arranque:<tripId>` | Solo, si llega un punto válido dentro de los 30 min siguientes; si no, con decisión del supervisor |
| `demora` | `now > trip_stops.eta_at + 20 min` y la parada con pin no tiene entrada de geocerca | `demora:<tripId>:<tripStopId>` | Solo, con la entrada de geocerca de esa parada; o con decisión |
| `salida_de_corredor` | Un punto efectivo queda fuera del ancho durante dos puntos consecutivos o 5 min | `corredor:<tripId>:<routeVersion>:<epoch de la salida>` | Solo, al volver dentro; o con decisión |
| `corralon_fuera_de_hora` | Pasado `corralon_expected_arrival + corralon_tolerance_minutes` no hay entrada al corralón ese día | `corralon:<unitId>:<YYYY-MM-DD>` | Solo, con una entrada posterior el mismo día; o con decisión |
| `envios_abiertos` | El viaje se cierra y alguna parada de entrega no tiene evidencia de arribo ni estado final del pedido | `envios:<tripId>` | Solo, cuando todos los pedidos alcanzan estado final o evidencia; o con decisión |
| `cierre_sugerido` | Entrada sostenida al corralón antes de `planned_return_at - max(30 min, 10 % de la duración planeada)` con el viaje `en_curso` | `cierre_sugerido:<tripId>` | Solo, cuando el viaje cierra; o con decisión (`falso_positivo` significa «sigue en ruta» y no vuelve a abrirse hasta la próxima entrada) |
| `viaje_sin_cerrar` | Pasaron 2 h desde `planned_return_at`, el viaje sigue `en_curso` y no hay un `cierre_sugerido` activo del mismo viaje | `viaje_sin_cerrar:<tripId>` | Solo, cuando el viaje cierra; o con decisión. El `detail` guarda `lateMinutes` y si la unidad sigue reportando |

El aviso de viaje asignado que no arranca sigue siendo de E02 y **no** se duplica aquí: `arranque_sin_telemetria` es el caso complementario —el viaje salió y el equipo no reporta— y así lo nombra el ticket en sus cambios pendientes.

### AD-37 — El cierre tiene dos disparadores y un solo escritor

- **Binds:** cierre, viaje, E05, E08
- **Prevents:** dos cierres distintos —uno del `worker` y otro del endpoint— con horas o autores diferentes, que el cierre se lleve por delante pedidos que siguen abiertos, que el cierre automático escriba una bitácora que exige autor, y que un viaje que nunca vuelve deje la unidad tomada en silencio.
- **Rule:** una sola función `closeTrip` escribe el cierre. El disparador automático es la entrada sostenida al corralón —5 min y 2 puntos, de cualquier fuente, **sin** ignición— con la compuerta `origin_time >= planned_return_at - max(30 min, 10 % de la duración planeada)`; por debajo de esa compuerta solo abre `cierre_sugerido`. Deja `closed_by = NULL`, `close_source = 'automatico'` y **ninguna** fila en `dispatch_events`; su prueba son los `geofence_events`. El manual es `POST /api/v1/dispatch/trips/:id/close` con `supervisor`, exige `en_curso` y sí escribe `dispatch_events:trip_closed` con autor y hora. `closed_at` es la hora del hecho (`origin_time` o `closedAt`), nunca `now()` en el caso automático. Ambos calculan el veredicto. El viaje cerrado sigue aceptando puntos.
- **Why:** `INV-5` exige saber quién y cuándo —y «nadie» es una respuesta válida solo si el rastro está en otro lado—, `INV-6` exige que el cierre no corte la ingesta y `INV-2` que la hora sea la del hecho.
- Cumple `INV-2`, `INV-5` e `INV-6`; OQ-4 se adopta como `supervisor` únicamente (ver [Open questions](#open-questions)).

### AD-38 — El veredicto se calcula con reglas versionadas y se congela al cerrar la ventana

- **Binds:** veredicto, E06, E08, `KR-1.2`
- **Prevents:** que el mapa, la comparación y el reporte calculen «completo» cada uno a su manera, que un cambio de umbral reescriba la historia de meses pasados, y que un cuarto estado sin productor se cuele en las consultas de E06.
- **Rule:** cobertura por celdas de 10 minutos con puntos preferidos válidos —la celda es de 10 y no de 5 porque con 300 s de cadencia detenida una celda de 5 queda en el límite y el borde inventa huecos—; `completo` si alcanza `verdict_min_coverage` y existen `started_at`, `closed_at` y ruta vigente; `incompleto` en el resto; `excluido` si el viaje se canceló o el supervisor lo excluye con motivo, autor y hora. Se guarda `threshold`, `rule_version`, `evidence` y `evaluated_at`; se recalcula mientras `frozen_at IS NULL` y la ventana `verdict_reconciliation_hours` siga abierta. Solo hay tres valores: un viaje sin fila todavía no está juzgado. Toda métrica de completitud lee esta tabla y no lo re-deriva.
- **Why:** `AD-6` ya lo decide; lo que faltaba es que el juicio quede congelado con su umbral para que `KR-1.2` signifique lo mismo en enero y en junio.
- Cumple `INV-9`, `AD-6` y `KR-1.2`.

### AD-39 — Los parámetros del seguimiento viven en `company_settings`, no en constantes

- **Binds:** geocercas, veredicto, tablero, operación
- **Prevents:** que OQ-8, OQ-10, OQ-12 y OQ-14 se conviertan en constantes enterradas en el código y que una decisión del dueño obligue a una migración o a rebanar de nuevo.
- **Rule:** ancho del corredor, radio de parada, horario y tolerancia esperados del corralón, cobertura mínima y horas de reconciliación son columnas de `company_settings` con rango `CHECK` y valor por defecto declarado; el radio del corralón es de `geofences` y no se duplica aquí. Cambiarlos es una edición de configuración, no una migración, y la fila guarda `telemetry_settings_updated_by` y `telemetry_settings_updated_at` (con `geofences.updated_by` para el corralón). La administración se expone en `GET /api/v1/admin/seguimiento`, `PUT /api/v1/admin/seguimiento/corralon` y `PUT /api/v1/admin/seguimiento/parametros`, solo `administrador`. La retención es la excepción: es una variable de entorno con piso de 36 meses, porque es infraestructura y no una preferencia operativa.
- **Why:** el dueño aún no ha firmado esos valores y el diseño no puede esperar; fijarlos como configuración permite construir y rectificar sin tocar esquema.
- Cumple `INV-15` (una fila de configuración por despliegue) y deja OQ-8/10/12/14 resolubles después del arranque.

### AD-40 — Traccar entra al compose con su propia base y sin exponer su panel

- **Binds:** infraestructura, ingesta, operación
- **Prevents:** que el panel de Traccar quede en internet, que su base comparta contenedor con el ruteo, y que las rutas internas de la API se publiquen por el proxy sin querer.
- **Rule:** `traccar` y `traccar-db` son servicios propios con volumen corto y retención de 14 días; se publica **solo** el puerto del protocolo Teltonika, el panel queda en la red `internal` y se alcanza por túnel para la instalación, y el reenvío apunta a `http://api:3000/api/v1/internal/telemetry/positions`, autenticado solo con `X-Internal-Token`; el token nunca viaja en la URL. La captura real del primer reenvío se congela como fixture de prueba y todo payload que no mapee se guarda crudo en cuarentena. El `Caddyfile` bloquea `/api/v1/internal/*` con un `respond 404` antes del `handle /api/*` y sirve `/api/v1/telemetry/stream` **sin** `encode gzip`. La versión de Traccar se fija a mano al desplegar y se actualiza a mano (D-4).
- **Why:** D-4 exige contenedor propio y `INV-11` deja OSRM sin puertos públicos; el panel de Traccar administra equipos, así que es una superficie de administración que se usa desde dentro, no una pantalla de operación.
- La hoja de instalación de `E07` sigue siendo ejecutable: sus comprobaciones 1 y 4 se hacen por el túnel, que es el mismo camino que usa quien instala.

### AD-41 — E05 fija el esquema mínimo de `devices`; E07 lo administra

- **Binds:** E05, E07
- **Prevents:** que E07 diseñe los equipos con otra forma y rompa la resolución `IMEI -> unidad`, y que el alta de hardware quede bloqueada esperando un diseño que no existe.
- **Rule:** `devices` se crea en `202612110001` con `imei` único, `unit_id` nullable, `is_active`, `last_seen_at` y `last_point_at`. E05 lee y escribe `last_seen_at`/`last_point_at`; E07 construye alta, baja, ICCID, firmware, instalación y pantallas sin renombrar ni cambiar el tipo o la nulabilidad de esas cinco columnas. Varios equipos pueden apuntar a la misma unidad; cambiar de equipo no crea ni divide la historia de la unidad.
- **Why:** es el mismo patrón que `AD-25` de E02 y por la misma razón: el esquema es el contrato que dos épicas podrían implementar de forma incompatible.
- Cumple `AD-2`; `KR-3.1` no depende de esta tabla sino de `unit_reporting`.

## Stack

E05 agrega **un servicio** y **un paquete**, y ninguna dependencia de aplicación nueva.

| Name | Version | Nota |
|---|---|---|
| Traccar | 6.x estable, fijada a mano al desplegar | D-4. Contenedor propio con su base; el panel no se publica. El reenvío JSON es configuración de Traccar, no código, y su forma se verifica contra la versión fijada. |
| PostgreSQL | 18.x (ya fijado) | `traccar-db` usa la misma imagen con su propio volumen; la base de negocio gana la primera tabla particionada. Sin PostGIS (`AD-10`). |
| `packages/telemetry` | workspace nuevo | Normalizador, geometría de geocercas, preferencia de fuente y cálculo del veredicto. Lo consumen `apps/api`, `apps/worker` y, desde E03, la sincronización del teléfono. |
| Fastify | 5.x (ya fijado) | El flujo SSE se escribe sobre `reply.raw` con `flush`; no se agrega `@fastify/sse`. |
| `@vis.gl/react-google-maps` | `^1.10.2` (ya fijado) | El mapa en vivo reutiliza `PlanMap`, `MapFallback` y `MapErrorBoundary`, la misma clave y la misma política de uso que fijó `AD-19` de E01. |
| Vitest | 4.x (ya fijado) | Suite real con `TEST_DB_URL` para particiones, idempotencia, inmutabilidad y recálculo del veredicto. |

Variables de entorno nuevas: `TRACCAR_BASE_URL`, `TRACCAR_API_TOKEN` (token de administración para el barrido), `INTERNAL_API_TOKEN` (ya existe; el `worker` la recibe ahora), `TELEMETRY_RETENTION_MONTHS` (36), `TELEMETRY_STREAM_MAX_CLIENTS` (20), `TELEMETRY_STREAM_POLL_MS` (2000). Ningún secreto va al repositorio.

## Spine impact and deferred

### Impacto en `arch-spine-geokontrol.md`

- **Índice de contratos:** registrar o actualizar estas filas, apuntando a este documento y a [contract.yaml](contract.yaml).
  - «Ingesta de telemetría (push + barrido, llave idempotente)»: deja de decir «se detalla en el diseño de E05» y apunta aquí, con `AD-29` y `AD-30`.
  - «Veredicto de continuidad por viaje»: apunta aquí, con `AD-38`.
  - «Posición viva y flujo SSE» (nueva): `E05` produce; `E02` consume para retirar el sondeo.
  - «Geocercas de corredor, parada y corralón» (nueva): `E05` produce; `E08` las lee como evidencia de arribo y `KR-3.2` se mide con ellas.
  - «Cierre del viaje» (nueva): `E05` produce; `E02` deja de ser dueño de la transición `en_curso -> cerrado`.
  - «Equipos: resolución `IMEI -> unidad`» (nueva): esquema fijado por `AD-41`, administrado por `E07`.
- **Decisiones de la espina que conviene enmendar, sin conflicto:**
  - `AD-4`: añadir que la proyección publica `seq` y que la antigüedad del dato se juzga contra 60 s en movimiento y 300 s detenido, mientras el estado de reporte se lee de `unit_reporting`.
  - `AD-6`: precisar que el veredicto se congela al cerrar la ventana de reconciliación, que conserva el umbral con el que se calculó y que no tiene estado provisional.
  - `AD-9`: precisar que el flujo es un lector con cursor, que no hay *hub* en memoria ni WebSocket y que un solo contador ordena los eventos.
  - `AD-3`: añadir que la retención se resuelve desprendiendo y archivando particiones y que el `worker` crea las mensuales.
  - `AD-14`: registrar que un flujo abierto no extiende la sesión y que su revocación surte efecto en el siguiente chequeo, como máximo cinco minutos después.
- **Sin conflicto con `AD-1`..`AD-28`.** Ninguna decisión local debilita un invariante ni una decisión heredada. `AD-33` retira el sondeo de E02 y cumple la promesa que `AD-26` de E02 ya había escrito.

### Obligación que este diseño crea sobre `E07`

1. `E07` construye su alta, baja y salud de equipos sobre `devices` (`202612110001`), leyendo este documento antes de escribir su propio esquema.
2. `E07` es dueño de la asignación `IMEI -> unidad`; E05 solo resuelve y cuarentena. Un equipo sin unidad no es un error de E05.
3. La verificación de la hoja de instalación —«el punto aparece en Geokontrol vinculado a la unidad correcta, con hora de origen en UTC»— se hace con `GET /api/v1/telemetry/units/:id/journey`, no con una pantalla nueva.
4. `KR-3.1` se mide con `unit_reporting.last_seen_at`, que escribe el ingestor de E05 con cualquier fuente y que E07 muestra sin recalcular; `devices.last_seen_at` es la salud del equipo, no el pulso de la unidad.

### Cambios que el ticket de E05 debe reflejar

Ninguno cambia el alcance ni las capacidades; cuatro precisan cómo se lee:

- **Requisitos numerados.** El ticket no tiene `E05-REQ-xx`. Al rebanar conviene asignarlos, porque cinco épicas ya citan requisitos por número y esta no.
- **Dos avisos distintos de arranque.** El ticket dice «aviso de arranque sin telemetría» y el PRD dice que el viaje asignado sin arrancar lo detecta E02 a los 20 minutos. Son dos condiciones: «salió y no reporta» es de E05 (`INV-3`); «no salió» es de E02. El ticket debería nombrarlas por separado.
- **El normalizador no es un proceso.** El ticket dice «el worker normalizador único de telemetría». Es un módulo compartido: el push entra por `api` y el barrido corre en `worker` (`AD-30`). Conviene corregir la frase para que nadie construya un servicio que no existe.
- **Cierre manual.** El ticket deja OQ-4 abierto —«quién, además del supervisor, puede cerrar a mano»—. El diseño adopta `supervisor` únicamente; si el dueño amplía, es un cambio de `roles` en un endpoint, no de esquema.

### Diferido a `bmad-build`

- Estructura interna de `apps/api/src/telemetry/`, `apps/worker/src/` y `packages/telemetry/`; nombres de funciones y archivos.
- Hook de flujo en la web, decimación de la polilínea para el mapa y agrupación de marcadores con 40 unidades.
- Textos exactos de las alertas, severidad y color; la paleta vive en `DESIGN.md` y no se fija aquí.
- Estrategia de prueba por endpoint —doble de `Pool` en memoria o suite real— siguiendo el patrón de E01 y E02.
- Configuración exacta del reenvío JSON en Traccar y del puerto del protocolo en el host: se verifica contra la documentación de la versión fijada al desplegar, con la prueba de humo de la hoja de instalación.

### Diferido a otras épicas

- **`E03`:** sincronización del teléfono, cola sin conexión y su endpoint; solo llama al normalizador compartido. La app no consume el flujo SSE (`AD-9`).
- **`E04`:** kilómetros y paradas a partir de `telemetry_points`; no reinterpreta la geocerca.
- **`E06`:** comparación entre periodos leyendo `trip_verdicts`.
- **`E07`:** administración de `devices` y la pantalla de salud del equipo.
- **`E09`:** edición del corralón y de los parámetros del seguimiento sobre las columnas de `AD-39`.
- **`E08`:** comparación del plan contra la trayectoria real, incluida la evaluación de desvíos a nivel reporte.

## Open questions

Ninguna bloquea el arranque. Las preguntas del dueño y la medición del host se adoptan con un valor provisional, y el diseño deja explícito qué cambia si el valor firmado es otro.

| # | Pregunta | Dueño | Valor adoptado | Qué cambia si se firma otro |
|---|---|---|---|---|
| OQ-8 | Ancho del corredor y tiempo por parada | Dueño | Corredor 500 m; radio de parada 150 m | Solo configuración (`AD-39`); ninguna migración ni historia nueva. |
| OQ-10 | Plazo tras el cual una métrica sin reconciliar queda incompleta | Dueño | **72 h** (`verdict_reconciliation_hours`) | 72 h cubre el fin de semana completo: un viaje del viernes se puede corregir hasta el lunes. Acortarlo a 48 congela el domingo por la noche. El esquema no cambia. |
| OQ-12 | Horario esperado en el corralón y su tolerancia | Dueño | 20:00 local ± 90 min | Solo configuración. `KR-3.2` se mide contra el valor vigente al cerrar cada día. |
| OQ-14 | Cobertura mínima que vuelve completo un veredicto | Dueño y arquitecto | 80 % de celdas de 10 min | Cambia el umbral de las evaluaciones nuevas; las congeladas conservan el suyo (`AD-38`). La celda de 10 min está cerrada por diseño, no por decisión del dueño. |
| OQ-15 | Plazo exacto de retención de telemetría | Dueño y arquitecto | 36 meses (piso de `INV-20`) | Variables de entorno y archivo de particiones; no toca el modelo. |
| OQ-5 | Frecuencia de reporte del teléfono frente a 60/300 s | Arquitecto | **Cerrada aquí:** el teléfono reporta cada 60 s en movimiento y 300 s detenido, igual que el localizador, y nunca define presencia (`AD-31`). | Nada: el teléfono es corroboración, así que su frecuencia no mueve ninguna métrica. |
| OQ-2 | Si una cadena de viajes puede cruzar de un día a otro | Dueño | Se mantiene la fecha operativa: `startTripByUnit` busca el viaje con la fecha del punto | Si una cadena cruza la medianoche, el arranque por telemetría dejaría de encontrarla y la jornada partiría el viaje. Requiere decisión antes de la primera cadena nocturna, no antes de construir. |
| OQ-4 | Quién, además del supervisor, puede cerrar a mano | Dueño | Solo `supervisor` (`AD-37`) | Cambia una lista de `roles` en un endpoint. |
| A-6 | Tamaño medido del VPS y monitoreo del host | Arquitecto | Estimación: se suman Traccar (~1 GB) y su base (~0,5 GB) a los 4–5,5 GB ya estimados: **8 GB alcanzan, 16 GB dejan sitio para compartir**. | La medición sigue pendiente y **debe hacerse antes del cierre de la épica**: 14 días con el búfer lleno, `docker stats` por servicio, `pg_database_size` de negocio y de telemetría, y latencia del barrido con 40 equipos simulados. |

**Riesgo asumido al cerrar con valores provisionales.** Un corredor de 500 m en ciudad puede producir salidas falsas en calles paralelas; un umbral de 80 % puede marcar incompletos viajes que el dueño considera completos. Ambos son configurables y se ajustan sin rebanar, pero el ajuste **debe ocurrir antes de que `KR-1.2` y `KR-3.2` se reporten como medida**: un umbral mal puesto no rompe el sistema, ensucia la métrica.
