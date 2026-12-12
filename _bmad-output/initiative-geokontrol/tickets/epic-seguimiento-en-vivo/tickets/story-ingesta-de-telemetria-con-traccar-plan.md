---
title: 'Ingesta de telemetría con Traccar'
type: feature
ticket: '1'
created: '2026-12-11'
status: built
baseline_revision: 'f588e6f74b431c2bfab2ce9b9bc34814a6b1edc9'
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
  - '_bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E05-REQ-01, E05-REQ-02, E05-REQ-03, E05-REQ-04, E05-REQ-05, E05-REQ-06, E05-REQ-07, E05-REQ-08, E05-REQ-09, E05-REQ-10, E05-REQ-11, E05-REQ-12, E05-REQ-13, E05-REQ-14, E05-REQ-15; INV-1, INV-2, INV-6, INV-15, INV-17, INV-20

**Problem:** No existe el camino equipo → base: ni tablas de telemetría, ni normalizador, ni puente con Traccar, así que ninguna historia posterior de E05 tiene de dónde leer.

**Approach:** Abrir `packages/telemetry` como único escritor (mapeo del sobre, llave de contenido, resolución IMEI→unidad, cuarentena), exponer el push interno y el estado de ingesta en `apps/api`, correr barrido de 5 min y particiones mensuales en `apps/worker`, y sumar Traccar al compose con la costura interna cerrada en el proxy.

## Boundaries & Constraints

**Always:** INV-1 cada punto declara `source`; INV-2 `origin_time` es hora del equipo en UTC y `received_at` la del servidor; INV-6 un punto atrasado se inserta por su hora de origen sin tocar posición viva ni alertas; INV-15 ninguna tabla de telemetría lleva columna de empresa; INV-17 ni UPDATE, DELETE ni TRUNCATE sobre puntos y cuarentena (solo desprender una partición); INV-20 ninguna partición se elimina antes de 36 meses.

**Never:** no abrir un segundo camino de escritura (E03 llamará a este normalizador); no tocar tipos, enums, errores ni constantes de E02, ni el sobre de errores ni el plugin de autenticación de E01; no guardar `position.id` ni `position.deviceId`; nunca 4xx por un punto en cuarentena; no implementar posición viva, SSE, geocercas, alertas, ETA ni veredicto (historias 2 a 5).

**Decisions:** el push se autentica solo con `X-Internal-Token`, que el reenvío de Traccar envía y se verifica contra la versión fijada; no se acepta Basic y el plugin de E01 no se toca. Es un desvío consciente del contrato, que también ofrece Basic: E01 no lo expone y su plugin es intocable; si la versión fijada de Traccar no puede enviar la cabecera, la decisión se reabre. Esta historia entrega solo la API del estado de ingesta; su pantalla llega con el diseño de `/monitoreo` en la historia 2. `corralonConfigured` se deriva de `company_settings.dist_center_lat/lng` hasta que la historia 2 cree `geofences`, y entonces cambia la lectura.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E05-REQ-01 | HAPPY_PUSH | Sobre de Traccar, equipo activo con unidad | Fila en `telemetry_points` con la misma forma venga del push o del barrido | Sin error |
| E05-REQ-02 | IDENTITY | Sobre con `position.id` y `deviceId` | Solo se guarda `device.uniqueId` | Sin error |
| E05-REQ-03 | UNIT_RESOLVED | IMEI de equipo activo con `unit_id` | Fila con esa `unit_id` | Sin error |
| E05-REQ-04 | NO_UNIT | IMEI sin fila, inactivo, o con `unit_id` nulo | Cuarentena `imei_sin_unidad`; push `200` | Nunca 4xx |
| E05-REQ-05 | BAD_ENVELOPE | Sin `uniqueId` o `fixTime` ilegible | Crudo con `payload_invalido`; push `200` | Nunca 4xx |
| E05-REQ-06 | MIXED_BATCH | Uno nuevo, uno repetido, uno en cuarentena | `200 {accepted:1,duplicated:1,quarantined:1}` | Sin token: `401 UNAUTHORIZED` |
| E05-REQ-07 | REPEAT | El mismo sobre dos veces | Una fila; el segundo es duplicado | Sin error |
| E05-REQ-08 | SOURCES | Punto del teléfono y del localizador | Cada fila con su `source` y `origin_time` ≠ `received_at` | Sin error |
| E05-REQ-09 | KNOTS | `speed: 24.7` nudos | `45.74` km/h | Sin error |
| E05-REQ-10 | NO_FIX_OR_ACCURACY | `valid: false`; o teléfono con 800 m | Fila con `valid = false` | Sin error |
| E05-REQ-11 | SWEEP_WINDOW | Cursor en `T`; equipo sin cursor | Pide desde `T - 10 min`; sin cursor, desde `now() - 24 h` | Sin error |
| E05-REQ-12 | SWEEP_FAILS | Traccar responde error | `ingest_runs.error` escrito, cursor quieto | Sin error |
| E05-REQ-14 | PARTITIONS | Mes sin partición siguiente | Crea partición del mes y del siguiente | Sin error |
| E05-REQ-15 | INTERNAL_CLOSED | `PUT`/`DELETE` de un punto; `/internal/*` por el proxy | Excepción de la base; proxy `404` | Sin error |

</frozen-after-approval>

## Code Map

- `infra/migrations/202612090003_dispatch_trips.sql` — patrón `-- migrate:up/down`, `uuidv7()`, `NUMERIC(9,6)`, `CHECK ... IN`.
- `packages/core/src/schemas.ts` y `errors.ts` — Zod + `z.infer`, `ERROR_CODES`; aquí van enums, DTOs y los siete códigos nuevos.
- `apps/api/src/app.ts` — `buildApp()` registra plugins sin `prefix` y ya recibe `pool`, `appTimezone`, `internalApiToken`; registrar `telemetryRoutes` como `tripRoutes`.
- `apps/api/src/auth/plugin.ts` — `config.auth: 'internal'` compara `X-Internal-Token`; reutilizar, no modificar. `apps/api/src/db.ts` — `withTransaction`.
- `apps/api/src/dispatch/trip-routes.ts` — patrón de ruta con `ZodTypeProvider`, `schema`, `config.roles` y `config.auth: 'internal'`.
- `apps/worker/src/index.ts` — esqueleto con guard de migraciones y latido; aquí entran barrido y particiones.
- `apps/api/test/infra.test.ts` y `api.integration.test.ts` — asserts de migraciones y `MIGRATION_FILES` enumerado: sumar las dos nuevas o la suite queda en el esquema viejo.
- `infra/docker-compose.yml`, `infra/Caddyfile`, `infra/Dockerfile` — sin Traccar, `handle /api/*` publica lo interno y no conocen `packages/telemetry`.

## Tasks & Acceptance

**Execution:**
- [x] `infra/migrations/202612110001_telemetry_devices.sql` — `devices` con `imei` único, `unit_id` nullable, `is_active`, `last_seen_at`, `last_point_at` — esquema que administra E07 (AD-41).
- [x] `infra/migrations/202612110002_telemetry_points.sql` — `telemetry_points` particionada por mes con `PK (id, origin_time)` y `UNIQUE (origin_time, content_hash)`, `telemetry_quarantine`, `ingest_cursors`, `ingest_runs`, disparador de inmutabilidad sobre el padre y sobre cada partición que la migración crea, y particiones del mes y los tres siguientes — una sola llave de idempotencia y un solo punto de retención.
- [x] `packages/core/src/schemas.ts`, `errors.ts` — enums y DTOs `TraccarForwardedPosition`, `IngestRequest`, `IngestSummary`, `IngestStatus`, `ReportingStatus` y los siete códigos — tipos sin redefinir E02.
- [x] `packages/telemetry/` (`package.json`, `tsconfig.json`, `src/index.ts`, `src/traccar.ts`, `src/normalize.ts`, `src/sweep.ts`, `src/partitions.ts`) — mapeo del sobre, `normalizeAndStore(client, event)` con `source` y `accuracyM` en el evento, creación de la fila de `ingest_cursors` con el primer punto, ventana del barrido y DDL de particiones con su guardia de truncado — paquete que consumen `apps/api`, `apps/worker` y luego E03.
- [x] `apps/api/src/telemetry/routes.ts` — push interno y `GET /api/v1/telemetry/ingest/status` con el estado del equipo derivado de `last_seen_at` — la costura y el estado de ingesta.
- [x] `apps/api/src/app.ts` — registrar `telemetryRoutes` con `pool` y `appTimezone`.
- [x] `apps/worker/src/traccar.ts`, `sweep.ts`, `partitions.ts`, `index.ts` — cliente que resuelve `uniqueId→id` con `GET /api/devices` en cada corrida y pide `GET /api/positions`, bucle de 5 min bajo `pg_try_advisory_lock`, cursor que avanza solo tras confirmar el equipo (`now() - 24 h` sin cursor), corrida en `ingest_runs`, particiones al arrancar y a diario — sin cola ni planificador (AD-30).
- [x] `apps/api/package.json`, `apps/worker/package.json`, `package.json`, `pnpm-lock.yaml` — dependencia `@geokontrol/telemetry` en api y worker, vitest y script `test` en worker y telemetry, script `test` raíz que incluya ambos, y `pnpm install` — el lockfile congelado y la puerta de pruebas deben conocer el paquete.
- [x] `infra/docker-compose.yml`, `infra/Caddyfile`, `infra/Dockerfile`, `.env.example` — `traccar` y `traccar-db` con volumen corto, solo el puerto Teltonika publicado y el panel en `127.0.0.1` para el túnel; `TRACCAR_BASE_URL`/`TRACCAR_API_TOKEN` en `worker`; `TRACCAR_VERSION` con un valor candidato en `.env.example` que el despliegue reemplaza por el verificado; `handle /api/v1/internal/* { respond 404 }` antes de `/api/*`; y en el Dockerfile `COPY` de manifiestos y `src` del paquete nuevo, build en orden core → telemetry → api/worker, y copia de `dist` y `node_modules` solo cuando pnpm las cree — AD-40 y cierre de la costura.
- [ ] Una persona — fijar `TRACCAR_VERSION`, configurar el reenvío JSON por túnel hacia `http://api:3000/api/v1/internal/telemetry/positions` y congelar el primer reenvío real en `packages/telemetry/test/fixtures/`; mientras la instalación no ocurra, el mapeo se sostiene con un fixture sintético construido desde el DTO del contrato y esta tarea lo sustituye antes de cerrar el build — el sobre se verifica contra la versión fijada.
- [x] `packages/telemetry/test/*`, `apps/worker/test/*`, y las pruebas nuevas dentro de `apps/api/test/api.integration.test.ts`, `apps/api/test/infra.test.ts` — cubrir la matriz, incluido `normalizeAndStore` invocado con eventos del teléfono para `source` y `accuracy_m`; esquema sin columna de empresa (INV-15); trigger sobre la partición hija; partición del mes siguiente eliminada y recreada por el trabajo del worker; cursor que avanza solo tras confirmar y no con error; sumar las migraciones a `MIGRATION_FILES` y a la lista fija de `verifyMigrationsApplied`; y corregir el regex de secciones de compose para nombres con guion (`traccar-db`) — una sola suite con base evita dos archivos que se pisan el esquema.

**Acceptance Criteria:**
- E05-REQ-01: WHEN un punto entra por el push o por el barrido, the system shall dejarlo en `telemetry_points` con la misma forma y las mismas columnas.
- E05-REQ-06: WHEN la transacción de un punto se confirma, the system shall responder `200` con aceptados, duplicados y en cuarentena, y solo entonces.
- E05-REQ-08: WHEN se guarda un punto del teléfono y uno del localizador, the system shall registrar en cada fila su fuente y su hora de origen, distinta de la hora de recepción.
- E05-REQ-10: WHEN la posición no trae fix o el punto del teléfono supera cien metros de precisión, the system shall guardarla con `valid` en falso.
- E05-REQ-11: WHEN un equipo tiene cursor, the system shall pedir desde diez minutos antes de ese cursor, y sin cursor desde veinticuatro horas atrás.
- E05-REQ-12: WHEN una corrida del barrido falla contra Traccar, the system shall dejar `ingest_runs.error` escrito y el cursor del equipo sin avanzar.
- E05-REQ-13: WHEN el supervisor abre el estado de ingesta, the system shall devolver la última corrida —`null` antes de la primera—, cada equipo activo con su última marca y su estado, la cuarentena de 24 h y `corralonConfigured`.
- E05-REQ-13: WHEN un equipo reportó en los últimos quince minutos, the system shall mostrarlo `reportando`; con reporte más viejo, `mudo`; sin ningún punto, `sin_telemetria`.
- E05-REQ-14: WHEN el worker arranca y una vez al día, the system shall crear las particiones del mes y del siguiente sin borrar ninguna.
- E05-REQ-15: WHEN el proxy recibe una petición a `/api/v1/internal/*`, the system shall responder `404` sin reenviarla.
- INV-17, INV-20: WHEN se inspecciona `telemetry_points` o `telemetry_quarantine`, the system shall mostrarlas con un disparador que rechaza edición, borrado y truncado, sin ruta que elimine filas de ninguna de las dos.
- INV-15: WHEN se inspecciona el esquema de telemetría, the system shall no tener ninguna columna de empresa en esas tablas.
- INV-6: WHEN llega un punto con hora de origen anterior al último de su unidad, the system shall insertarlo con esa hora y conservarlo junto a los puntos más nuevos.

## Implementation Notes

- **Una escritura, un mapeo.** `mapTraccarEnvelope(raw)` decide entre `{kind:'event', event}` y `{kind:'quarantine', reason, raw, imei, originTime, source}`; `normalizeAndStore(client, event)` y `storeQuarantine(client, entry)` son las dos ramas. El push de `apps/api` y el barrido de `apps/worker` entran por el mismo par, cada punto en su propia transacción.
- **El evento del teléfono** lleva `source`, `identity` (clientId de E03), `unitId` y `accuracyM`; el localizador resuelve `unitId`/`deviceId` desde `devices` dentro del normalizador. La validez se centraliza en `isPointValid`: `valid=false` del equipo, o `accuracyM > 100` en un punto del teléfono.
- **Llave:** `sha256(source | identidad | origin_time ISO | lat 6 decimales | lng 6 decimales)`; la inserción es `ON CONFLICT ON CONSTRAINT telemetry_points_content_key DO NOTHING` (probado contra la tabla particionada real).
- **Cursor:** el normalizador lo empuja con cada punto confirmado (y crea la fila con el primero, como pide el plan); el barrido lo remata una vez por equipo con el máximo. En el barrido el cursor también avanza cuando el sobre terminó en cuarentena: si no, cada corrida volvería a guardar el mismo sobre cada cinco minutos, porque la cuarentena no tiene llave de deduplicación.
- **Inmutabilidad:** el disparador de fila del padre se clona solo en cada partición (comportamiento de PostgreSQL para tablas particionadas); el de `TRUNCATE` no se propaga, así que la migración y `ensureTelemetryPartitions` instalan uno por partición con `CREATE OR REPLACE TRIGGER`. La suite real comprueba `UPDATE`/`DELETE`/`TRUNCATE` sobre el padre y sobre la hija.
- **Particiones:** la migración siembra `2026_12`…`2027_03`; el helper del worker asegura la del mes en curso y la siguiente, en UTC explícito. La suite de API llama al helper con la fecha de sus puntos para no depender del calendario de ejecución.
- **Costura:** el push acepta solo `X-Internal-Token` (desvío registrado del contrato: E01 no expone Basic y su plugin es intocable). `docker compose config` y una imagen `infra-api` reconstruida confirman que el paquete nuevo se resuelve en runtime; `caddy adapt` confirma que `/api/v1/internal/*` queda antes de `/api/*` y responde `404`.
- **Traccar:** versión candidata `6.18.1` (etiqueta existente en el registro), base propia en la red `internal`, solo el puerto Teltonika `5027` publicado y el panel en `127.0.0.1:8082`. `TRACCAR_BASE_URL` viaja vacío por defecto: sin él el worker mantiene particiones y latido y no arranca un bucle que fallaría cada cinco minutos.
- **Fixture:** `packages/telemetry/test/fixtures/traccar-forwarded-position.json` es sintético, construido desde el DTO del contrato, y su README dice que la captura real del primer reenvío lo sustituye al instalar.
- **Puerta de pruebas:** `apps/api` y `apps/worker` declaran `pretest` que compila `core` y `telemetry`, porque los paquetes del workspace se resuelven por `dist` (la convención que ya usaba `core`); así `pnpm --filter … test` funciona sin un `pnpm build` previo.
- **Frontales de ingesta (revisión):** antes de insertar se comprueba `to_regclass('telemetry_points_YYYY_MM')`; sin partición el punto va a cuarentena `fuera_de_ventana` en vez de romper el `INSERT` (que daría 5xx y un reintento eterno de Traccar). Un `speed` negativo se mapea a `null` por la misma razón (`CHECK (speed_kmh >= 0)`). El cursor se acota con `LEAST(..., now())` para que un equipo con la hora adelantada no deje la ventana del barrido vacía (`from > to`). La cuarentena no reinserta una fila idéntica `(imei, origin_time, reason)`: el solape de 10 min y los reintentos la harían crecer sin poder limpiarse (INV-17), así que la deduplicación es de la sentencia y el esquema no cambia.
- **Barrido por equipo:** el fallo de un equipo se aísla —se anota en `ingest_runs.error`, no avanza su cursor y la corrida sigue con los demás—; solo falla la corrida entera si no se pueden listar los equipos o abrir el `ingest_runs`. La partición y su guardia de `TRUNCATE` se crean en una sola transacción para que un proceso que muere a mitad no deje una partición sin guardia.
- **Retención de Traccar:** la versión fijada ya no tiene clave `database.historyDays` (retirada upstream; el proyecto documenta limpiar por fuera), así que `docker-compose.yml` levanta `traccar-cleanup`, que borra posiciones de más de `TRACCAR_HISTORY_DAYS` (14) una vez al día sin tocar la última posición conocida de cada equipo. Se verifica contra la versión fijada al desplegar. La reversión de la migración usa `DROP FUNCTION … CASCADE` para no caer cuando una partición archivada conserva sus disparadores; revertir con particiones archivadas presentes sigue exigiendo desprenderlas antes, porque `DROP TABLE devices` no arrastra la evidencia archivada a propósito (INV-20).
- **Observación ajena a esta historia:** al correr la suite completa en la última media hora del día local, `apps/api/test/dispatch-trips.test.ts > edita paradas y salida con una versión nueva…` falla con `409`: usa `departureAt = now + 30 min` y el guardián de día operativo de E02 (intacto) rechaza la salida que cruza la medianoche en `America/Mexico_City`. Es un fallo dependiente de la hora: la suite completa pasó en verde con este mismo árbol antes de las 23:30 locales y falló a las 23:31, sin que este cambio toque esa ruta ni ese guardián.
- **Cierre de la puerta del lote:** `IngestRequestSchema` era una unión en la que un cuerpo con `positions` fuera de 1..500 se colaba por la rama del sobre suelto y respondía `200`; la rama suelta ahora rechaza cualquier cuerpo con `positions` y la suite cubre `501 → 400 VALIDATION_ERROR`.
- **Verificación de esta corrida:** `pnpm -r typecheck` y `pnpm build` limpios; `@geokontrol/telemetry` 36/36, `@geokontrol/worker` 10/10 y `@geokontrol/api` 133/134 contra un PostgreSQL 18 desechable (`gktest`), con el único fallo en la prueba de E02 descrita arriba y ninguna prueba de telemetría en rojo.

## Plan Change Log

## Review Triage Log

- 2026-12-11 — lente `quick` (1 pase). Conteo: high 0 · medium 5 · low 4 · false 1 · maybe-false 0.

| # | Hallazgo | Veredicto | Ruta | Evidencia |
|---|---|---|---|---|
| 1 | Un `fixTime` fuera de las particiones (o `speed` negativo) hace fallar el `INSERT`, el push responde 5xx y Traccar reintenta para siempre | medium | patch | Real: `mapTraccarEnvelope` acepta cualquier `fixTime` parseable (`packages/telemetry/src/traccar.ts:158-207`) y `normalizeAndStore` inserta sin comprobar partición ni rango de velocidad (`normalize.ts:163`); PostgreSQL falla con "no partition of relation" / `CHECK` negativo y el handler global devuelve 500, el modo de reintento infinito que D-6 prohíbe. El arreglo es mecánico: cuarentena `fuera_de_ventana` cuando el mes del punto no tiene partición y `speed < 0 → null` |
| 2 | Un error de un equipo aborta el barrido para todos los que ordenan después | medium | patch | Real: `sweepDevices` recorre sin `try/catch` por equipo (`apps/worker/src/sweep.ts:168-208`); la excepción sube al `catch` de `runSweepOnce` y termina la corrida con el cursor del equipo fallido intacto, pero sin barrer el resto |
| 3 | Un `fixTime` futuro envenena el cursor y deja al equipo sin barrido y mostrado como `reportando` | medium | patch | Real: `upsertCursor` usa `GREATEST` sin tope (`normalize.ts:227-240`) y `computeSweepWindow` devuelve `from > to`; el tope `LEAST(..., now())` es corrección directa y no inventa reglas |
| 4 | La cuarentena se reinserta en cada corrida por el solape de 10 min y crece sin poder limpiarse | medium | patch | Real: `telemetry_quarantine` no tiene llave de deduplicación (`infra/migrations/202612110002_telemetry_points.sql:53-70`) y el barrido pide `cursor - 10 min` (`apps/worker/src/sweep.ts:177`); un `NOT EXISTS` por `(imei, origin_time, reason)` evita el duplicado sin tocar el esquema |
| 5 | `.env.example` deja el barrido encendido con token vacío y contradice la nota del plan | low | patch | Real: el archivo define `TRACCAR_BASE_URL` con `TRACCAR_API_TOKEN` vacío y `createTraccarFromEnv` solo decide con la URL (`apps/worker/src/traccar.ts:53-64`); se comenta la URL para que copiar la plantilla no arranque corridas fallidas cada cinco minutos |
| 6 | El estado de ingesta no distingue razones de cuarentena ni marca el equipo que transmite sin unidad | false | — | El DTO del contrato fija `quarantinedLast24h: number` y `devices[].status` derivado de `last_seen_at` (`contract.yaml` IngestStatus), y el diseño define `last_seen_at` como la última posición **aceptada**; un punto cuarentenado no es aceptado. Distinguir razones es revisión de E07, no de esta historia |
| 7 | El guardia de `TRUNCATE` de una partición nueva se instala fuera de transacción y podría quedar sin poner | low | patch | Real: `ensureTelemetryPartitions` hace dos sentencias en autocommit (`packages/telemetry/src/partitions.ts:75-84`); envolverlas en una transacción es corrección directa |
| 8 | El `migrate:down` falla si existe una partición archivada que referencia la función | low | patch | Real solo tras archivar (administración futura), pero el `DROP FUNCTION` sin `CASCADE` deja la reversibilidad rota (`infra/migrations/202612110002_telemetry_points.sql:129`) |
| 9 | No hay artefacto que configure `forward.retry` ni la cabecera `X-Internal-Token` del reenvío de Traccar | low | defer | El reenvío es configuración del panel, no del repositorio (`AD-40`), y la tarea humana de la historia ya lo cubre; se difiere con esa evidencia |
| 10 | La retención de 14 días de Traccar no está configurada | medium | patch | Real: `infra/docker-compose.yml` no fija el histórico de posiciones y `AD-40`/`AD-30` cuelgan de él el horizonte de recuperación; se agrega la variable de histórico con su nota de verificación al desplegar |

## Design Notes

- **Un mapeo, una escritura.** `mapTraccarEnvelope` decide entre evento y `{quarantine: reason, raw}`; `normalizeAndStore(client, event)` corre en la transacción del llamador y actualiza `devices.last_seen_at`/`last_point_at`. E03 construirá el mismo `TelemetryEvent`, no un segundo camino.
- **Fuente y precisión:** el mapeo de Traccar fija `source = 'localizador'`; una cuarentena por sobre ilegible también guarda `localizador`, que es `NOT NULL`. `normalizeAndStore` recibe `source` y `accuracyM` para que las pruebas del teléfono (REQ-08, REQ-10) entren por el mismo camino sin endpoint nuevo.
- **Llave:** `sha256(source | identidad | origin_time ISO | lat 6 decimales | lng 6 decimales)`; incluye `source` para que teléfono y localizador del mismo segundo no colisionen.
- **Push:** una transacción por posición; fallo de base responde 5xx y Traccar reintenta el lote, que es idempotente. Lote de 1..500; más es `400 VALIDATION_ERROR`. Crea la fila de `ingest_cursors` con el primer punto, con `last_origin_time` y `last_swept_at = now()`.
- **Equipo activo:** solo un `devices.is_active = true` con `unit_id` resuelve; un equipo inactivo o sin unidad va a cuarentena `imei_sin_unidad`, igual que un IMEI sin fila.
- **Rumbo:** `course` se redondea al entero más cercano y se normaliza módulo 360 para caber en `heading_deg SMALLINT`; nulo se ignora.
- **Barrido:** recorre solo equipos con fila en `devices`; un IMEI que Traccar conoce y Geokontrol no es un alta pendiente de E07 y no produce punto, y un IMEI sin unidad sí va a cuarentena. `GET /api/devices` resuelve `uniqueId→id` en cada corrida; `GET /api/positions` pide `cursor - 10 min` o `now() - 24 h` sin cursor; el cursor avanza tras confirmar cada equipo y la corrida se cierra en `ingest_runs`. `position.deviceId` nunca se guarda.
- **Estado del equipo:** `reportando` si `last_seen_at` cae dentro de 15 min, `mudo` después, `sin_telemetria` sin punto; `lastSweepRun` viaja `null` antes de la primera corrida.
- **Particiones:** `CREATE TABLE IF NOT EXISTS telemetry_points_YYYY_MM PARTITION OF ...`, sin `pg_partman`; la migración y el helper instalan en cada partición el guardia de `TRUNCATE`, porque un truncado directo a la partición no pasa por el disparador del padre. `TELEMETRY_RETENTION_MONTHS` solo se declara en `.env.example` para el archivado, que no es de esta historia.
- **Traccar:** `traccar/traccar:${TRACCAR_VERSION:-…}` con base propia en la red `internal`, solo el puerto Teltonika en el host y el panel en `127.0.0.1` para el túnel; `.env.example` trae un valor candidato para que todo comando de compose parsee y el despliegue lo reemplaza por el verificado. El push acepta solo `X-Internal-Token`: es el desvío registrado del contrato.
- **Límite de la verificación:** el `Verify:` de la historia habla de ver el punto en la jornada; aquí se comprueba en `telemetry_points` y en el estado de ingesta, y la jornada llega en la historia 4.

## Verification

**Commands:**
- `pnpm --filter @geokontrol/telemetry test` — esperado: mapeo contra el fixture, llave, nudos, rumbo, `source`, `received_at` distinto de `origin_time`, `accuracy_m`, `valid`, cuarentena, ventana y particiones en verde.
- `pnpm --filter @geokontrol/worker test` — esperado: el cursor avanza solo tras confirmar, no avanza con error de Traccar y el advisory lock ocupado salta la corrida.
- `pnpm --filter @geokontrol/api test` con `TEST_DATABASE_URL` — esperado: push, cuarentena, idempotencia, inmutabilidad, particiones, esquema sin columna de empresa y estado de ingesta contra PostgreSQL real.
- `pnpm -r typecheck` y `pnpm build` — esperado: sin errores en core, telemetry, api y worker.

**Manual checks (if no CLI):**
- `POST` sin `X-Internal-Token` → `401`; con token e IMEI sin unidad → `200` con `quarantined: 1`, visible en el estado de ingesta. Petición a `/api/v1/internal/telemetry/positions` por el proxy → `404`.
- **Segundo fallo ajeno, misma familia (diagnóstico superado por el de abajo):** a las 00:08 del 2026-12-12 la suite de API (134/135) falló en `api.integration.test.ts > supports E02-S5 trip life cycle`. La causa real es la de la línea siguiente; se conserva la entrada para no reescribir el registro.
- **Lote de la revisión `bmad-review` (primer pase, 14 puntos):** cuarentena con huella estable e índice, overflow de velocidad y precisión, barrido apagado sin token, tope de `last_seen_at`, corridas abandonadas recicladas fuera del barrido, `ensureTelemetryPartitions` solo con cliente, CI con las suites nuevas, pruebas del cliente Traccar, aislamiento de fixtures y pruebas de rol, ventana de 24 h, orden de `lastSweepRun` y exclusión de equipos inactivos. El mismo pase corrigió dos errores del lote anterior: la detección de pool confundía un `PoolClient` (ya no hay unión pool/cliente) y la clave de cuarentena volvía a crecer con cada reenvío (ahora huella de `fixTime` y coordenadas, no del JSON completo).
- **Diferidos con dueño:** paginación y conteo del estado y particiones de meses pasados (historia 2 o E09), `CHECK` de IMEI y baja de equipos (E07), exposición del puerto Teltonika (documento de despliegue). El índice editado dentro de la migración `202612110002` se acepta porque ninguna base está migrada todavía; en cuanto exista una, exige migración nueva.
- **Diagnóstico preciso del fallo de E02:** la prueba del tablero crea el viaje con salida fija a las 12:00 locales y le resta 25 minutos; solo pasa después de las ~12:20 locales. Verificado consultando `trips` tras la corrida (`planned_departure_at` a las 18:00 UTC con `now` a las 17:16 UTC) y confirmado que falla igual en el commit anterior al lote, así que es ajeno a esta historia.
