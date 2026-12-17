---
title: "E04: Combustible — Diseño Técnico de Épica"
template: arch-epic
label: "Epic Technical Design"
version: 1.2.0
category: delivery
status: final
created: "2026-12-15"
updated: "2026-12-16"
sources:
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/prd-epic-combustible/prd-epic-combustible.md (v1.3.0)"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml"
  - "infra/migrations/202612070001..202612140001 (20 migraciones aplicadas)"
  - "apps/api/src (app.ts, auth/plugin.ts, admin/catalog-routes.ts, admin/tracking-settings-routes.ts, dispatch/trips.ts, routing/osrm-client.ts, telemetry/routes.ts)"
  - "apps/worker/src (index.ts, sweep.ts, daily.ts, jobs/verdict-freeze.ts)"
  - "packages/core/src (schemas.ts, errors.ts); packages/telemetry/src (preference.ts, geo.ts, verdict.ts, settings.ts)"
  - "apps/web/src/App.tsx, apps/web/src/pages/AdminCatalogosPage.tsx"
  - "infra/docker-compose.yml, infra/Caddyfile"
---

# E04: Combustible — Diseño Técnico de Épica

## Table of Contents

- [Context and inherited spine](#context-and-inherited-spine) — alcance, bandas, invariantes y decisiones heredadas
- [Codebase grounding](#codebase-grounding) — qué existe de verdad y qué agrega E04 sin romper E02/E05/E09
- [Story seam contracts](#story-seam-contracts) — `/api/v1/fuel/*`, fotos, administración, costura interna y `contract.yaml`
- [Data schema and migrations](#data-schema-and-migrations) — migraciones `202612150001`..`005`, tablas, índices e integridad
- [Component and state flows](#component-and-state-flows) — captura, tramo, kilómetros, huecos, reparto, reconciliación y congelamiento
- [Requirement coverage and OKR-2 instrumentation](#requirement-coverage-and-okr2-instrumentation) — los 75 requisitos y el sustrato de `KR-2.1`
- [Invariants and decisions](#invariants-and-decisions) — decisiones locales `AD-42` a `AD-58`
- [Stack](#stack) — sin dependencias externas nuevas; un paquete workspace nuevo
- [Spine impact and deferred](#spine-impact-and-deferred) — enmiendas propuestas a la espina, diferidos y verificaciones
- [Open questions](#open-questions) — ninguna bloqueante; supuestos adoptados y qué cambia si se firman distinto

## Context and inherited spine

- **Documentos rectores:** [Ticket de E04](../epic-combustible.md) · [PRD de épica](../prd-epic-combustible/prd-epic-combustible.md) (v1.3.0, final, `E04-OQ-01`..`07` cerradas) · [PRD de la iniciativa](../../../prd-geokontrol/prd-geokontrol.md) · [Espina de arquitectura](../../../arch-spine-geokontrol/arch-spine-geokontrol.md).
- **Contratos que ya existen y este diseño consume:** [E02 / despacho](../../epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml) y [E05 / seguimiento en vivo](../../epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml).
- **Capacidad cubierta:** atribución de combustible por tramo y por viaje (`CAP-6`). **OKR que mueve:** `OKR-2 / KR-2.1`, banda `Excellent`: todas las unidades, todos los meses, con atribución por viaje. E04 construye el sustrato —tramos cerrados, comparación contra referencia y atribución por viaje sin trabajo manual—; el informe mensual y la banda son de `E06` (`E04-OQ-07`).
- **Historias que este diseño debe permitir rebanar:** `E04-S1` salida a cargar, captura y corrección; `E04-S2` tramo de llena a llena, kilómetros y reparto; `E04-S3` viaje incompleto, huecos estimados y reconciliación; `E04-S4` referencia, comparación y vistas por rol.

**Bandas que el diseño no puede violar**

| Key result | Passable | Good | Excellent | Qué exige de la arquitectura |
|---|---|---|---|---|
| `KR-2.1` Comparación mensual de consumo por unidad contra su referencia sin trabajo manual | Una unidad, un mes | Todas las unidades con rastreador | Todas las unidades, todos los meses, con atribución por viaje | Cada tramo cerrado guarda su comparación con la referencia usada y cada viaje incluido guarda su reparto; `E06` lee, no recalcula a mano |
| `KR-1.2` Viajes con telemetría y eventos completos (puerta) | 70 % | 90 % | 98 % | E04 lee `trip_verdicts` sin recalcularlo; un veredicto incompleto o ausente no descarta km ni suma como completo |

**Invariantes vinculantes:** consumo como reparto (`INV-7`), métrica incompleta marcada (`INV-9`), aislamiento por empresa (`INV-15`), sin fechas retroactivas (`INV-18`). Se cumplen sin reescribirlos: `INV-15` por `AD-1` (sin columna de empresa); `INV-18` por `CHECK` de base y validación de corrección; `INV-7` por columna de atribución y DTO; `INV-9` por marcas de completitud persistidas y comparación incompleta sin referencia.

**Reglas del PRD que este diseño no reabre (`E04-OQ-01`..`07` cerradas):**

- La salida a cargar es el viaje sin entregas de E02 con una única parada en una gasolinera del catálogo de E09, creada en la consola de despacho y con el ciclo normal del viaje. E04 **no** agrega una ruta de viaje ni toca E02.
- Capturar una carga no exige un viaje previo; es un hecho de la unidad; la captura y la corrección son del `supervisor`; operador y administrador no capturan.
- No hay odómetro ni kilometraje capturado a mano; los km salen de `telemetry_points` con `classifyPreferred`/`isPreferred` y `haversineMeters`. La ruta planeada de OSRM no sustituye lo observado.
- Tramo: abre una llena y cierra la siguiente llena; litros/costo = parciales intermedias + llena de cierre, sin la llena de apertura; las parciales antes de la primera llena quedan registradas fuera de tramo.
- Viaje incompleto o sin veredicto no se descarta: suma km observados y estima cada hueco con OSRM entre puntos reales que lo rodean, marcados como estimados. Si OSRM no responde, el hueco no se estima y el tramo conserva «incompleto».
- El tramo hereda la ventana `verdict_reconciliation_hours` (72 h por defecto) y queda firme cuando los veredictos de sus viajes se congelan (`trip_verdicts.frozen_at`). No se cambia la regla ni la ventana de `trip_verdicts`.
- Referencia por unidad en L/100 km fijada por gerencia y administrada por el `administrador` en el catálogo de unidades; consumo en L/100 km mostrado en km/L con una sola conversión; referencia conservada por comparación; promedio de flota como contexto ponderado por km de tramos completos; sin referencia = «sin referencia» y comparación incompleta (`INV-9`).

**Decisiones heredadas de la espina (solo lectura):**

- Una instalación por empresa (`AD-1`): sin columna de empresa, sin filtro por empresa.
- La unidad es el sujeto del dato operativo (`AD-2`): cargas y tramos se anclan a `unit_id`; el operador y el dispositivo son procedencia.
- Un solo motor de datos (`AD-3`): PostgreSQL 18, sin PostGIS ni series temporales; la geometría y la distancia se calculan en el backend (`AD-10`).
- El veredicto se guarda por viaje (`AD-6`): E04 lo lee como puerta y no lo re-deriva.
- API y worker son procesos separados (`AD-11`): el estado de los trabajos vive en la base; sin memoria compartida.
- El ruteo solo lo consulta el backend (`INV-11`, `AD-13`); el cliente OSRM vive en `apps/api/src/routing/osrm-client.ts` y el worker no recibe `OSRM_BASE_URL`.
- Sesión opaca en PostgreSQL y cuatro roles web (`AD-14`): `supervisor` opera combustible; `dueño` lee; `administrador` administra la referencia en el catálogo de unidades; el operador no tiene cuenta.

**Frontera de la épica en términos de datos.** E04 posee las tablas de cargas, tramos, atribución, comparación y cola de recálculo; lee `units`, `trips`, `trip_stops`, `fuel_stations`, `telemetry_points`, `trip_verdicts` y `company_settings.verdict_reconciliation_hours`; no escribe telemetría (`INV-17`), no recalcula veredictos y no modifica el ciclo de vida de viajes de E02/E05.

## Codebase grounding

Módulos reales inspeccionados en el repositorio, que E04 extiende sin reemplazar:

| Seam vivo | Estado real | Qué hace E04 |
|---|---|---|
| `apps/api/src/app.ts` | `buildApp()` registra plugins sin `prefix`; recibe `pool`, `osrmClient`, `appTimezone`, `internalApiToken`. | Registra `fuelRoutes` con el mismo patrón; usa el `osrmClient` ya construido y el `appTimezone`. Registra las rutas de administración de referencia de E04 en un plugin propio. |
| `apps/api/src/auth/plugin.ts` | `config.auth: 'public' \| 'session' \| 'internal' \| 'session_peek'`; `internal` compara `X-Internal-Token` en tiempo constante y cierra la costura sin token; `roles` aplica 403. | No se toca: E04 declara `roles: ['supervisor','dueno']` para lecturas, `roles: ['supervisor']` para captura/corrección/foto, `roles: ['administrador']` para la referencia y `config.auth: 'internal'` para el endpoint interno de reconciliación. |
| `apps/api/src/admin/catalog-routes.ts` | `AdminUnitSchema`, `PATCH /api/v1/admin/catalogos/unidades/:id`, autoría con `updated_by`/`updated_at` y `COALESCE(updated_by, created_by)`. | E04 **no edita** este archivo ni `AdminUnitSchema`: agrega `admin/fuel-reference-routes.ts` con `GET /api/v1/admin/combustible/referencias` y `PUT /api/v1/admin/combustible/unidades/:id/referencia`, usando el mismo patrón de validación Zod, `AppError`, transacción y `FOR UPDATE`. |
| `apps/api/src/admin/tracking-settings-routes.ts` | Patrón de par de auditoría (`updated_by`/`updated_at` separados) y mapeo de fila a DTO. | E04 reutiliza el patrón con `fuel_reference_updated_by`/`fuel_reference_updated_at` en `units`. |
| `apps/api/src/dispatch/trips.ts` | `assertTripShape` (líneas 649–665) ya acepta un viaje sin entregas con una sola parada `gasolinera`; `saveTrip`, `departTrip`, `closeTripManually` existen; `startTripByUnit` está implementado y probado en E02/E05. | E04 **no lo modifica**. La salida a cargar se crea con el endpoint existente `POST /api/v1/dispatch/trips` y una única parada `gasolinera`; E04 solo agrega la captura independiente. |
| `apps/api/src/routing/osrm-client.ts` | `createOsrmClient()` expone `route(params)` con `outcome`, `distanceMeters`, `incidentDetail`, timeout y `fetch` inyectable; `plan()` es de E02. | E04 usa `osrmClient.route()` únicamente para estimar huecos entre dos puntos reales, dentro de `apps/api`; no toca `plan()` ni el contrato de E02. |
| `apps/api/src/telemetry/routes.ts` y `apps/worker/src/sweep.ts` | Ambos llaman `recalculateVerdictsForPoint(client, { unitId, originTime })` tras confirmar un punto aceptado. El worker no tiene OSRM. | E04 agrega un gancho posterior —`enqueueFuelRecalcForPoint`— para marcar tramos cerrados no congelados afectados por el punto; no cambia el veredicto ni la ingesta. |
| `packages/telemetry/src/preference.ts` | `classifyPreferred(points)` clasifica por lote con la ventana de 90 s/50 m. | E04 lo consume directamente; no reimplementa la preferencia de fuente. |
| `packages/telemetry/src/geo.ts` | `haversineMeters(a,b)`, `distanceMeters`, `PHONE_MATCH_SECONDS`, `isPreferred`. | E04 usa `haversineMeters` para la distancia observada y para interpolar el corte. No agrega PostGIS. |
| `packages/telemetry/src/verdict.ts` | `evaluateTripVerdict`, `recalculateVerdictsForPoint`, `freezeDueVerdicts`, `loadStoredVerdict`; la regla de celdas de 10 min y la ventana de 72 h ya están implementadas. | E04 **lee** `trip_verdicts`; no llama a `evaluateTripVerdict` para decidir consumo. Propone un trigger SQL en `trip_verdicts` que solo encola recálculo de tramos; no cambia columnas ni reglas. |
| `packages/telemetry/src/settings.ts` | `loadTrackingSettings(client)` lee `verdict_reconciliation_hours` de `company_settings` con su valor por defecto. | E04 lo usa para la ventana de reconciliación del tramo; no agrega parámetros nuevos a `company_settings`. |
| `packages/core/src/schemas.ts` y `errors.ts` | Zod + `type X = z.infer`; `ERROR_CODES` centralizado; sobre de error `{ code, message, fields? }`. | Agrega schemas/DTOs de combustible, constantes de decimales/foto y los códigos nuevos de E04. |
| `infra/migrations/` | 20 migraciones dbmate, la última `202612140001_telemetry_settings_audit.sql`; patrón `-- migrate:up/down`, `lock_timeout`, `uuidv7()`, `TIMESTAMPTZ`, texto + `CHECK`, `snake_case`, sin columna de empresa. | Agrega cinco migraciones `202612150001`..`005` con ese patrón. |
| `apps/worker/src/index.ts` y `daily.ts` | Trabajos por intervalos con `withAdvisoryLock` y constantes de clave; `verdict-freeze` corre diario y llama `freezeDueVerdicts`. El worker recibe `API_BASE_URL` e `INTERNAL_API_TOKEN` para la costura `start-by-unit`. | Agrega el trabajo `fuel-reconcile` cada 5 min bajo `FUEL_RECONCILE_ADVISORY_LOCK_KEY`; llama al endpoint interno de E04 para recalcular/congelar. No recibe OSRM ni toca `verdict-freeze`. |
| `infra/Caddyfile` | `/api/v1/internal/*` responde 404 antes de `/api/*`; `/api/*` hace `reverse_proxy api:3000` con `encode gzip`; el flujo SSE tiene su `handle` sin gzip. | No se toca: las rutas de E04 viven bajo `/api/v1/fuel/*` y `/api/v1/admin/combustible/*` (proxy normal con cookie) y la costura interna bajo `/api/v1/internal/fuel/*` queda bloqueada por la regla existente. La foto se sirve por la API, no por archivo estático. |
| `apps/web/src/App.tsx` y `apps/web/src/pages/AdminCatalogosPage.tsx` | Rutas `/despacho`, `/monitoreo`, `/analisis`; `/admin/catalogos/:tab` con `unidades` como pestaña y `CatalogListPanel`. | Agrega la ruta `/combustible` para `supervisor` y `dueno` (misma pantalla, acciones de escritura solo si el rol es `supervisor`) y el campo de referencia en la pestaña de unidades del catálogo, consumiendo la API de E04; no cambia `/despacho`. |
| `apps/api/test/` | Vitest con doble de `Pool` en memoria por SQL y suites de integración `describe.skipIf(!TEST_DB_URL)` que aplican migraciones arriba/abajo. | Repite ambos patrones; añade suite real de integración de cargas, tramos, reparto, huecos, congelamiento y foto. |

**El hueco concreto.** No existe ninguna tabla ni módulo de combustible; `units` no tiene rendimiento de referencia (E09 lo dejó aparcado); `trip_verdicts` existe y ya guarda `verdict`, `threshold`, `rule_version`, `evidence`, `evaluated_at` y `frozen_at`; `telemetry_points` ya tiene índice `(unit_id, origin_time DESC)`; `trips` ya tiene índice `(unit_id, started_at)`; el cliente OSRM solo está en `apps/api`; no hay infraestructura de archivos ni volumen de almacenamiento; el worker ya tiene token interno y URL de API para una costura interna.

## Story seam contracts

El contrato legible por máquina, con DTOs, enums, códigos de error, parámetros y tablas exactas, vive en [contract.yaml](contract.yaml). Todos los errores usan el sobre único `{ code, message, fields? }` de `apps/api/src/app.ts`.

### Convenciones de combustible

- **Decimales exactos:** la base usa `NUMERIC`; la API y los DTOs representan litros, costo MXN, referencia L/100 km y desviación como **cadenas decimales** con escala fija (`"42.50"`, `"1062.50"`), nunca como coma flotante en JavaScript. El consumo y km/L usan 4 decimales; `shareRatio`, 8.
- **Tiempo:** todo instante viaja en UTC ISO-8601 con zona; `capturedAt`, `correctedAt`, `openedAt`, `closedAt`, `frozenAt` son UTC; las fechas de filtro `from`/`to` de listados se interpretan en `APP_TIMEZONE` (`America/Mexico_City`) con rango semiabierto como en E05.
- **Litros y costo de captura:** `liters > 0`, máximo 2 decimales; `costMxn > 0` en MXN, máximo 2 decimales. Se rechazan valores con más de dos decimales (`400 VALIDATION_ERROR` con `fields`).
- **No retroactivo (`INV-18`):** `occurredAt` es la fecha/hora del hecho de carga; si se omite, la API usa el mismo instante que `capturedAt` (reloj del servidor). Si se envía, debe ser `>= capturedAt`; si no, `400 FUEL_LOAD_RETROACTIVE` con `fields.occurredAt`. En una corrección se compara contra el `capturedAt` original, no contra `correctedAt`.
- **Marcas obligatorias:** `isFull` es booleano obligatorio en la captura (no tiene valor por defecto que oculte la decisión); `liters`, `costMxn` y la hora de captura son obligatorios; `note` y la foto son opcionales.

### Cargas de combustible y foto

Lectura: `supervisor` y `dueno`. Captura, corrección y gestión de foto: `supervisor` únicamente. El `administrador` no captura ni consulta cargas operativas; el `operador` no tiene ruta ni sesión web.

| Operación | Método y ruta | Comportamiento clave |
|---|---|---|
| Listar cargas | `GET /api/v1/fuel/loads` | Filtros `unitId?`, `isFull?`, `from?`, `to?` (`YYYY-MM-DD` en `APP_TIMEZONE`), `limit` (1..200, 50 por defecto), `cursor` (id de la última fila). Orden `occurred_at DESC, captured_at DESC, id DESC`. Devuelve `FuelLoadSummary[]` con `segmentId` (tramo al que aportan sus litros/costo; `null` para parciales fuera de tramo) y `hasPhoto`. Cursor inválido = `400 VALIDATION_ERROR` con `fields.cursor`. |
| Capturar | `POST /api/v1/fuel/loads` | Crea `fuel_loads` + revisión `captura`; `capturedBy` sale de la sesión; `capturedAt` lo fija el servidor; `occurredAt` por defecto = `capturedAt`. Ancla a `unit_id`; no exige viaje. Reconstruye la cola no congelada de tramos de la unidad e intenta recalcular los tramos cerrados afectados con presupuesto síncrono acotado (`AD-56`); si el presupuesto o el candado del servidor no alcanzan, deja la solicitud en `fuel_segment_recalc_requests` y responde sin esperar a OSRM. Responde `201 FuelLoadDetail`. |
| Detalle | `GET /api/v1/fuel/loads/:id` | `FuelLoadDetail`: carga + revisiones con autor y hora + metadatos de foto + `segmentId`/`segment` (si aporta) + `outsideSegment` (parcial antes de la primera llena). |
| Corregir | `PATCH /api/v1/fuel/loads/:id` | Solo `supervisor`; cuerpo parcial `occurredAt?`, `liters?`, `costMxn?`, `isFull?`, `note?`; `unitId` no es corregible. Exige al menos un campo (`400 EMPTY_PATCH_PAYLOAD`). Valida `INV-18` contra `captured_at` original. Si el cambio afecta un tramo congelado, `409 FUEL_SEGMENT_FROZEN`; cambios de solo nota o foto se permiten sobre carga congelada. Incrementa `version`, guarda `corrected_by`/`corrected_at` y agrega revisión `correccion` con valores anteriores/nuevos; reconstruye e intenta recalcular los tramos cerrados afectados con el mismo presupuesto síncrono acotado (`AD-56`); si no alcanza, los deja en cola y responde `200 FuelLoadDetail`. |
| Subir/reemplazar foto | `PUT /api/v1/fuel/loads/:id/photo` | Cuerpo binario crudo con `Content-Type: image/jpeg`, `image/png` o `image/webp`; máximo 5 MiB (`5 242 880` bytes). Se valida la firma mágica del archivo, no solo la cabecera. Guarda/reemplaza una sola foto por carga y agrega revisión `foto_adjuntada`. Permite foto aun si el tramo está congelado porque no altera métricas. |
| Leer foto | `GET /api/v1/fuel/loads/:id/photo` | Sesión `supervisor` o `dueno`. Responde bytes con `Content-Type` guardado, `Content-Length`, `Content-Disposition: inline`, `X-Content-Type-Options: nosniff` y `Cache-Control: private, no-store`. Sin foto = `404 FUEL_PHOTO_NOT_FOUND`. La ruta queda bajo `/api/v1/fuel/*`, ya publicada por el `handle /api/*` de Caddy con TLS y cookie; no hay URL pública ni archivo estático. |
| Retirar foto | `DELETE /api/v1/fuel/loads/:id/photo` | Solo `supervisor`; elimina la fila de bytes, conserva la carga y agrega revisión `foto_retirada`; `204`. |

**Foto: decisión de almacenamiento.** No existe infraestructura de archivos y añadir un volumen o servicio de objetos obligaría a respaldar y operar otro almacén por instalación (`AD-7`). E04 guarda el bytea en `fuel_load_photos`, separado de `fuel_loads` para que las consultas de listado no arrastren binarios; el respaldo diario de PostgreSQL ya lo cubre. Retención: la foto vive mientras viva la carga —y las cargas no se eliminan—; reemplazarla o retirarla por el supervisor deja rastro en `fuel_load_revisions` con hash y autor; no hay purga automática en E04 (`INV-20` aplica a telemetría, no a este binario). Límite de tamaño y tipos se validan también en la base (`CHECK`).

### Tramos, reparto, comparación y vista global

| Operación | Método y ruta | Comportamiento clave |
|---|---|---|
| Listar tramos | `GET /api/v1/fuel/segments` | Filtros `unitId?`, `status?` (`abierto`/`cerrado`), `completeness?` (`sin_calcular`/`completo`/`incompleto`), `from?`, `to?` (por `opened_at` en `APP_TIMEZONE`), `limit` (1..200, 50), `cursor`. Orden `opened_at DESC, id DESC`. Devuelve `FuelSegmentSummary[]` con totales, distancias, `completeness`, `incompleteReasons`, `frozenAt` y `comparison` actual (para cerrados). |
| Detalle de tramo | `GET /api/v1/fuel/segments/:id` | `FuelSegmentDetail`: cabecera, cargas de apertura/parciales/cierre, atribución por viaje (`FuelTripAttribution[]`), comparación actual (`FuelSegmentComparison`), `frozenAt`, `calculatedAt`. Lee cabecera, cargas, viajes y comparación desde una instantánea consistente de solo lectura (`AD-58`). Un tramo abierto devuelve litros/costo acumulados y sin atribución ni comparación (`comparison: null`). |
| Atribución de un viaje | `GET /api/v1/fuel/trips/:id/attribution` | Para la ficha de viaje de `E08`: piezas de ese viaje en tramos cerrados, cada una con `attributionKind: 'reparto_del_tramo'` (INV-7), `verdict` leído de `trip_verdicts`, distancias observada/estimada, litros/costo atribuidos y `frozenAt` del tramo. `404 TRIP_NOT_FOUND` si el viaje no existe. |
| Vista global / promedio de flota | `GET /api/v1/fuel/overview` | Para `supervisor` y `dueno` (vista global del dueño y contexto del supervisor). Devuelve `FleetFuelSummary`: promedio de flota ponderado por km de tramos cerrados completos, totales de contexto, `units[]` con resumen por unidad y última comparación, y `incompleteSegments[]` listados aparte. Filtros `unitId?`, `from?`, `to?`; sin rango el servidor aplica últimos 30 días locales y con `from`/`to` exige ambos y una ventana máxima de 366 días calendario (`AD-58`). Lee unidades, tramos y comparaciones de una misma instantánea de solo lectura y `filters` refleja el rango efectivo. El promedio es siempre contexto, nunca la vara de comparación de la unidad (`E04-REQ-70`). |

**Cálculo de consumo y conversión.** El consumo canónico se guarda en `fuel_segment_comparisons.consumption_l100km` con 4 decimales:

```
consumption_l100km = liters / (distance_m / 1000) * 100 = liters * 100000 / distance_m
consumption_km_per_l = 100 / consumption_l100km          // única conversión, en el backend
deviation_pct = (consumption_l100km - reference_l100km) / reference_l100km * 100
```

La UI recibe ambas cifras ya convertidas (`consumptionL100km` y `consumptionKmPerL`) y **no** vuelve a convertir; `referenceL100km` y `referenceKmPerL` salen del mismo helper `l100kmToKmPerL` en `@geokontrol/fuel`. Desviación positiva = consume más litros por 100 km que la referencia (peor rendimiento). Sin referencia: `referenceL100km = null`, `referenceKmPerL = null`, `deviationPct = null`, `complete = false` con motivo `sin_referencia`, y la unidad se marca `hasReference: false` / «sin referencia». Si el segmento está incompleto, `deviationPct = null` y `complete = false`; el consumo y la referencia pueden mostrarse con la píldora `incompleto` pero no como comparación válida (`INV-9`).

**Promedio de flota.** Se calcula al leer `GET /api/v1/fuel/overview` (no se persiste): incluye tramos `status='cerrado'`, `completeness='completo'`, `distance_m > 0` y con comparación actual; `average_l100km = Σ liters / Σ distance_km * 100` (ponderado por km), y `average_km_per_l` con la misma conversión única. Excluye los incompletos, que se devuelven en `incompleteSegments[]` con sus motivos. Una unidad sin referencia sigue aportando su consumo al promedio de flota si su tramo es completo (el promedio no necesita referencia); su comparación propia queda incompleta y se marca `sin_referencia`.

### Unidades para filtros históricos

`GET /api/v1/fuel/units` es el origen mínimo de unidades para el selector `Unidad` de `Tramos`, `Cargas` y `Vista global` (`supervisor` y `dueno`). Devuelve todas las unidades, activas e inactivas, ordenadas con las activas primero y luego por `code`, para que el filtro pueda elegir una unidad dada de baja y consultar su histórico en solo lectura. La captura de cargas sigue ofreciendo solo unidades activas desde `GET /api/v1/dispatch/catalogs`; elegir una inactiva en un filtro no la reactiva ni la habilita para captura. El listado lee solo `units(id, code, plate, is_active)`, que E04 ya lee, y no agrega columnas ni rutas a E02/E09: `GET /api/v1/dispatch/catalogs` sigue devolviendo solo activas para `supervisor`/`dueño`, `GET /api/v1/admin/catalogos` no cambia y `GET /api/v1/fuel/overview` conserva sus filtros (`unitId`, `from`, `to`) sin usarse como catálogo de filtros.

| Operación | Método y ruta | Comportamiento clave |
|---|---|---|
| Listar unidades para filtros | `GET /api/v1/fuel/units` | `roles: [supervisor, dueno]`; devuelve `{ items: FuelUnitOption[] }` con `id`, `code`, `plate`, `isActive`, ordenadas por `is_active DESC, code ASC` (activas primero). Sin paginación: la flota es de 20–40 unidades. |

### Decisiones de contrato del 2026-12-15

- **Unidades inactivas para filtros históricos:** se resuelve con `GET /api/v1/fuel/units` (`AD-55`), sin cambiar E02/E09, `GET /api/v1/admin/catalogos` ni los filtros de `overview`. La UI usa este listado para el selector `Unidad` de `Tramos`, `Cargas` y `Vista global`; la historia 4.4 se realinea para incluirlo.
- **Ampliaciones opcionales de DTO fuera del contrato:** `correctedByName` en `FuelLoadSummary`, `tripNumber` en `FuelSegmentReason` y `frozenAt`/`isFrozen` en `FuelSegmentRef` se mantienen fuera de la versión 1.2.0 por no ser necesarios. La UX ya tiene camino de lectura: `correctedAt` en listas y autor en `revisions[].actorName` del detalle; etiquetas genéricas en listas y resolución de `Viaje V-<tripNumber>` en el detalle contra `trips[]`; firmeza consultada con `GET /api/v1/fuel/segments/:id` (`isFrozen`/`frozenAt`) y `409 FUEL_SEGMENT_FROZEN` como última defensa. Si producto los pide en una lista, se amplía el DTO en una versión posterior; no bloquea 4.4.

### Decisiones de endurecimiento del 2026-12-16

- **Reconciliación single-flight y presupuestos (`AD-56`, H-12 y H-14):** el servidor coordina con un advisory lock de sesión de PostgreSQL; el worker conserva su lock como atajo, pero la autoridad está en `apps/api`. El lote interno corre con presupuesto de 6 s más como mucho una llamada OSRM en curso (timeout 3 s por defecto) y la captura/corrección intenta un recálculo síncrono de hasta 2 s; al agotarse el presupuesto o si el lock está ocupado, la solicitud queda en `fuel_segment_recalc_requests` y la respuesta pública de cargas no cambia. No se agrega un job asíncrono ni se toca `start-by-unit` de E02.
- **Caché OSRM versionada y dead-letter (`AD-57`, H-13):** `fuel_gap_estimates` suma `routing_version` a su clave, alimentada por `OSRM_ROUTING_VERSION` (default `v1`), que el operador actualiza al reconstruir el extracto o cambiar el perfil. Los fallos `ruteo_no_disponible` reintentan 15/30/60 min hasta el cuarto fallo consecutivo y pasan a dead-letter observable; dejan de bloquear el congelamiento y un reintento sin cambio de estado no inserta una versión nueva de comparación. La migración nueva y reversible la construirá el ticket de H-13.
- **Vista global acotada y lecturas consistentes (`AD-58`, H-15 y H-18):** `GET /api/v1/fuel/overview` sin rango usa los últimos 30 días locales y con `from`/`to` exige ambos y máximo 366 días calendario (decisión del dueño del 2026-12-16); `filters` devuelve el rango efectivo y el DTO no cambia. Vista global y detalle de tramo leen en una transacción `REPEATABLE READ READ ONLY`, y el recálculo agrupa la telemetría de todos los viajes del tramo en una consulta común/por ventana sin cambiar distancias ni cortes.

### Administración de la referencia por unidad

Solo `administrador`. Reutiliza el patrón de `catalog-routes.ts` y `tracking-settings-routes.ts`: Zod, `AppError`, transacción, bloqueo `FOR UPDATE`, autor de sesión, y par de auditoría propio (`fuel_reference_updated_by`, `fuel_reference_updated_at`). No se modifica `GET /api/v1/admin/catalogos`, `AdminUnitSchema` ni el contrato de E02; la consola de administración de E04 lee la lista de unidades con referencia desde su propio recurso y muestra el campo en la pestaña de unidades.

| Operación | Método y ruta | Comportamiento clave |
|---|---|---|
| Listar referencias | `GET /api/v1/admin/combustible/referencias` | `{ items: AdminUnitFuelReference[] }` con todas las unidades (activas e inactivas) ordenadas por `code`, su `fuelReferenceL100km` (`null` = sin referencia), `referenceKmPerL` derivada y autor/hora del último cambio de referencia. |
| Fijar/editar referencia | `PUT /api/v1/admin/combustible/unidades/:id/referencia` | Cuerpo `{ fuelReferenceL100km: decimal_string | null }` estricto; rango `0.01..100.00` con dos decimales; `null` borra la referencia. Guarda valor, `fuel_reference_updated_by/at` y también `updated_by/updated_at` de la unidad para que el «último cambio» de E09 siga siendo verdadero. No toca comparaciones ya guardadas (`E04-REQ-66`). `404 CATALOG_ENTRY_NOT_FOUND` si la unidad no existe. |

### Costura interna y automatización

`apps/api` es el único proceso con el cliente OSRM (`AD-11`, `AD-34`, `INV-11`). El cálculo de tramos se ejecuta en `apps/api` a través del paquete compartido `@geokontrol/fuel`; el worker solo programa y llama por una costura interna propia de E04, con `X-Internal-Token`, **sin tocar el contrato interno de E02** (`start-by-unit`):

| Operación | Método y ruta | Comportamiento clave |
|---|---|---|
| Reconciliar combustible | `POST /api/v1/internal/fuel/reconcile` | `config.auth: 'internal'`, `X-Internal-Token` contra `INTERNAL_API_TOKEN`; nunca por cookie ni por URL. Cuerpo opcional `{ segmentIds?: uuid[], includeFreeze?: boolean }` y respuesta `{ recalculated, retried, frozen, failed }` sin cambios (`AD-56`). Si no se pasan `segmentIds`, toma hasta 50 solicitudes vencidas no dead-letter de `fuel_segment_recalc_requests`; recalcula tramos cerrados no congelados dentro de un presupuesto de 6 s (leyendo puntos agrupados y veredictos, llamando OSRM solo para huecos), aplica reintentos 15/30/60 y dead-letter según `AD-57`, y si `includeFreeze` no es `false` congela los tramos elegibles aunque el presupuesto de recálculo se haya agotado. Todo lo anterior ocurre bajo un advisory lock de sesión de PostgreSQL del servidor (`FUEL_RECONCILE_SERVER_LOCK_KEY`); si otro ciclo lo tiene, responde `200` con contadores en cero sin tocar la cola. Bloqueado en el proxy por la regla existente `/api/v1/internal/* -> 404`. |

**Disparadores y proceso:**

- `captura`/`corrección` en `apps/api`: reconstruye la cola no congelada de tramos e intenta recalcular de forma síncrona los tramos cerrados afectados con presupuesto de 2 s (`AD-56`). Si OSRM falla, escribe el resultado incompleto y deja una solicitud de reintento (`carga`/`correccion`); si el presupuesto se agota o el lock del servidor está ocupado, no escribe una comparación parcial y deja la solicitud en `fuel_segment_recalc_requests` para el worker; responde con el estado real (no inventa una estimación) y el contrato público de cargas no cambia.
- `punto atrasado` (push o barrido de E05): tras `recalculateVerdictsForPoint`, se llama a `enqueueFuelRecalcForPoint` dentro de la misma transacción del veredicto; el trigger de `trip_verdicts` encola además cualquier cambio de veredicto. Solo encola tramos cerrados no congelados de la unidad cuyo intervalo y viaje contienen la hora del punto. El push no espera el recálculo.
- `worker`: nuevo trabajo `fuel-reconcile` cada 5 min bajo `pg_try_advisory_lock` (`FUEL_RECONCILE_ADVISORY_LOCK_KEY`), que sigue siendo un atajo local; llama a `POST /api/v1/internal/fuel/reconcile` con `{}`. Si no hay token/URL configurados, registra advertencia y no llama (igual que la costura de arranque de E05). El congelamiento del veredicto (`verdict-freeze`) sigue siendo de E05; el siguiente ciclo de `fuel-reconcile` congela los tramos cuyos viajes ya tienen `trip_verdicts.frozen_at`.
- `tramo abierto`: no se atribuye ni compara hasta cerrarse; al capturar parciales solo se actualizan sus litros/costo. Al capturar la llena de cierre se calcula una vez.

**Códigos de error nuevos de E04** (se agregan a `ERROR_CODES` en `packages/core/src/errors.ts`; hoy no existen): `FUEL_UNIT_NOT_FOUND` (404), `FUEL_LOAD_NOT_FOUND` (404), `FUEL_SEGMENT_NOT_FOUND` (404), `FUEL_PHOTO_NOT_FOUND` (404), `FUEL_LOAD_RETROACTIVE` (400, `fields.occurredAt`), `FUEL_SEGMENT_FROZEN` (409), `FUEL_PHOTO_INVALID` (400, `fields.photo`), `FUEL_PHOTO_TOO_LARGE` (413, `fields.photo`), `FUEL_PHOTO_UNSUPPORTED_TYPE` (415, `fields.photo`). Se reutilizan `VALIDATION_ERROR`, `EMPTY_PATCH_PAYLOAD`, `CATALOG_ENTRY_NOT_FOUND`, `TRIP_NOT_FOUND`, `UNAUTHORIZED`, `FORBIDDEN` e `INTERNAL_ERROR`.

### Costura con otras épicas

| Consumidor | Qué toma de E04 | Cómo |
|---|---|---|
| `E06` — comparación histórica | Tramos cerrados, atribución guardada, referencia conservada en `fuel_segment_comparisons`, promedios y veredicto para el informe mensual y multi-periodo de `KR-2.1` | Lee las tablas de E04 (`fuel_segments`, `fuel_segment_trips`, `fuel_segment_comparisons`) y `trip_verdicts`; no recalcula consumo ni reparto. La banda y la medición mensual siguen siendo de E06. |
| `E08` — planeado contra real | Atribución por viaje marcada `reparto_del_tramo`, veredicto y referencias por segmento | Lee `GET /api/v1/fuel/trips/:id/attribution` (o `fuel_segment_trips`); no recalcula el reparto. |
| `E02` — despacho | Viaje sin entregas con única parada `gasolinera` del catálogo de E09, ciclo normal de arranque/cierre | E04 consume `POST /api/v1/dispatch/trips`, `trips`, `trip_stops`, `fuel_stations` sin cambios. `apps/api/src/dispatch/trips.ts` ya soporta el viaje solo de gasolinera. |
| `E05` — seguimiento | Puntos preferidos válidos, veredicto guardado y congelado, ventana `verdict_reconciliation_hours` | E04 lee `telemetry_points`, `trip_verdicts`, `loadTrackingSettings`, `classifyPreferred`, `isPreferred` y `haversineMeters`; no escribe telemetría ni recalcula el veredicto. Añade un trigger de solo encolado sobre `trip_verdicts`. |
| `E09` — catálogos | Catálogo de unidades y gasolineras | E04 suma la columna nullable `units.fuel_reference_l100km` y su par de auditoría mediante migración propia; las rutas y columnas que E02/E09 leen no cambian. La administración de la referencia tiene endpoints E04 propios. |
| `E01` — sesión y roles | Cookie `gk_session`, roles, `X-Internal-Token`, sobre de error | Reutiliza el plugin de auth y el manejador de errores sin cambios. |
| `E03` — app del operador | Comprobante físico que el supervisor fotografía si quiere | E03 no captura combustible ni tiene ruta de E04 (`E04-REQ-11`). |
| OSRM (red interna) | `osrmClient.route` para distancia de huecos entre dos puntos reales | Solo `apps/api` lo invoca (`INV-11`, `AD-13`); nunca desde web, móvil ni worker. |

## Data schema and migrations

E04 nació con cinco migraciones `dbmate` nuevas, en este orden, reversibles en orden inverso, con `SET lock_timeout = '5s'` como las de E05. La corrección de `H-11` agregó después `202612160001_fuel_reconciliation_verdict_attempts.sql` (reinicia `attempts` en el trigger de veredicto). Este endurecimiento documental no crea migraciones: el ticket de H-13 construirá una migración nueva `202612160002_fuel_reconciliation_cache_dead_letter.sql`, descrita más abajo, sin editar las aplicadas. La última migración aplicada en el repositorio es `202612160001_fuel_reconciliation_verdict_attempts.sql`.

| Archivo | Crea | Altera |
|---|---|---|
| `202612150001_unit_fuel_reference.sql` | — | `units` (+`fuel_reference_l100km`, +`fuel_reference_updated_by`, +`fuel_reference_updated_at`, `CHECK` de rango y coherencia de auditoría) |
| `202612150002_fuel_loads.sql` | `fuel_loads`, `fuel_load_revisions` | funciones/triggers de inmutabilidad de revisiones y de no borrado de cargas |
| `202612150003_fuel_load_photos.sql` | `fuel_load_photos` | — |
| `202612150004_fuel_segments.sql` | `fuel_segments`, `fuel_segment_trips`, `fuel_segment_comparisons` | funciones/triggers de protección de tramos congelados y de sus hijos; índices |
| `202612150005_fuel_reconciliation.sql` | `fuel_segment_recalc_requests`, `fuel_gap_estimates` | trigger `trip_verdicts_fuel_enqueue` en `trip_verdicts` (solo encola recálculos de E04) |

### `units` — rendimiento de referencia por unidad

```sql
ALTER TABLE units
  ADD COLUMN fuel_reference_l100km NUMERIC(5, 2)
    CHECK (fuel_reference_l100km IS NULL
      OR (fuel_reference_l100km >= 0.01 AND fuel_reference_l100km <= 100.00)),
  ADD COLUMN fuel_reference_updated_by UUID REFERENCES users(id),
  ADD COLUMN fuel_reference_updated_at TIMESTAMPTZ,
  ADD CONSTRAINT units_fuel_reference_audit_coherent CHECK (
    (fuel_reference_updated_by IS NULL) = (fuel_reference_updated_at IS NULL)
    AND (fuel_reference_l100km IS NULL OR fuel_reference_updated_at IS NOT NULL)
  );
```

- Nombre: `fuel_reference_l100km` (unidad canónica L/100 km; no se guarda km/L).
- Precisión y rango: `NUMERIC(5,2)`, dos decimales, `0.01..100.00`; `NULL` = «sin referencia». No hay backfill: las unidades existentes nacen sin referencia (`E04-REQ-67`).
- Auditoría: `fuel_reference_updated_by/at` (nullable y sin backfill, mismo patrón que `telemetry_settings_updated_by/at` de E05). La ruta de E04 actualiza además `units.updated_by/updated_at` para no dejar mintiendo la columna «Último cambio» de E09.
- E02 lee `units.id, code, plate, is_active` sin cambios; E09 sigue administrando la fila completa; E04 lee `id, code, plate, is_active, fuel_reference_l100km, fuel_reference_updated_by, fuel_reference_updated_at` y es dueño de la semántica de esos tres campos.

### `fuel_loads` y `fuel_load_revisions` — cargas y auditoría

```sql
CREATE TABLE fuel_loads (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  unit_id UUID NOT NULL REFERENCES units(id),
  occurred_at TIMESTAMPTZ NOT NULL,
  captured_at TIMESTAMPTZ NOT NULL,
  captured_by UUID NOT NULL REFERENCES users(id),
  liters NUMERIC(9, 2) NOT NULL
    CHECK (liters > 0 AND liters = round(liters, 2)),
  cost_mxn NUMERIC(12, 2) NOT NULL
    CHECK (cost_mxn > 0 AND cost_mxn = round(cost_mxn, 2)),
  is_full BOOLEAN NOT NULL,
  note TEXT CHECK (note IS NULL OR (char_length(note) <= 1000 AND length(btrim(note)) > 0)),
  corrected_by UUID REFERENCES users(id),
  corrected_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  CONSTRAINT fuel_loads_no_retroactive CHECK (occurred_at >= captured_at),
  CONSTRAINT fuel_loads_correction_coherent CHECK (
    (corrected_by IS NULL) = (corrected_at IS NULL)
    AND (corrected_at IS NULL OR corrected_at >= captured_at)
  )
);
CREATE INDEX fuel_loads_unit_timeline_idx
  ON fuel_loads (unit_id, occurred_at, captured_at, id);
CREATE INDEX fuel_loads_unit_occurred_idx
  ON fuel_loads (unit_id, occurred_at DESC, id DESC);

CREATE TABLE fuel_load_revisions (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  fuel_load_id UUID NOT NULL REFERENCES fuel_loads(id),
  revision INTEGER NOT NULL CHECK (revision >= 1),
  action TEXT NOT NULL
    CHECK (action IN ('captura', 'correccion', 'foto_adjuntada', 'foto_retirada')),
  actor_id UUID NOT NULL REFERENCES users(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  changed_fields TEXT[] NOT NULL DEFAULT '{}',
  snapshot JSONB NOT NULL,
  CONSTRAINT fuel_load_revisions_load_revision_key UNIQUE (fuel_load_id, revision)
);
CREATE INDEX fuel_load_revisions_load_idx
  ON fuel_load_revisions (fuel_load_id, revision DESC);
```

- No hay columna de kilometraje/odómetro en `fuel_loads`; tapar ese hueco en la base es la forma más simple de cumplir el non-goal.
- `fuel_loads_no_retroactive` cumple `INV-18` también ante escrituras directas; la corrección se valida contra `captured_at` original y no puede bajar `occurred_at` por debajo de él (`E04-REQ-25`).
- `captured_by`/`captured_at` se escriben una vez; `corrected_by`/`corrected_at` guardan la última corrección de campos; toda escritura posterior deja una fila en `fuel_load_revisions` con `snapshot` (valores posteriores, incluida ausencia/presencia y hash de foto), `changed_fields` y autor. La revisión 1 es la captura; las siguientes son correcciones/foto. `version` coincide con el número de revisión vigente.
- `fuel_reject_mutation()` (nombre de E04) bloquea `UPDATE/DELETE/TRUNCATE` en `fuel_load_revisions`; `fuel_loads_no_delete` bloquea `DELETE` en `fuel_loads` (las correcciones son `UPDATE`). Las cargas parciales antes de la primera llena viven en `fuel_loads` con `is_full = false` y `segmentId = null`; nunca se borran (`E04-REQ-34`).

### `fuel_load_photos` — comprobante opcional

```sql
CREATE TABLE fuel_load_photos (
  fuel_load_id UUID PRIMARY KEY REFERENCES fuel_loads(id),
  media_type TEXT NOT NULL
    CHECK (media_type IN ('image/jpeg', 'image/png', 'image/webp')),
  byte_size INTEGER NOT NULL CHECK (byte_size BETWEEN 1 AND 5242880),
  sha256 BYTEA NOT NULL CHECK (octet_length(sha256) = 32),
  content BYTEA NOT NULL,
  uploaded_by UUID NOT NULL REFERENCES users(id),
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fuel_load_photos_size_matches CHECK (octet_length(content) = byte_size)
);
```

Una fila por carga como máximo (la foto es opcional y singular). Se separa de `fuel_loads` para no leer el binario en listados. El `sha256` se calcula en la API y queda también en la revisión; la validación de firma mágica (JPEG `FF D8 FF`, PNG `89 50 4E 47 0D 0A 1A 0A`, WebP `RIFF....WEBP`) vive en `apps/api/src/fuel/photo.ts`, sin dependencias de imagen nuevas.

### `fuel_segments`, `fuel_segment_trips` y `fuel_segment_comparisons`

```sql
CREATE TABLE fuel_segments (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  unit_id UUID NOT NULL REFERENCES units(id),
  opened_by_load_id UUID NOT NULL UNIQUE REFERENCES fuel_loads(id),
  closed_by_load_id UUID UNIQUE REFERENCES fuel_loads(id),
  opened_at TIMESTAMPTZ NOT NULL,
  closed_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'abierto'
    CHECK (status IN ('abierto', 'cerrado')),
  liters NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (liters >= 0),
  cost_mxn NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (cost_mxn >= 0),
  observed_distance_m BIGINT NOT NULL DEFAULT 0 CHECK (observed_distance_m >= 0),
  estimated_distance_m BIGINT NOT NULL DEFAULT 0 CHECK (estimated_distance_m >= 0),
  distance_m BIGINT NOT NULL DEFAULT 0
    CHECK (distance_m >= 0 AND distance_m = observed_distance_m + estimated_distance_m),
  completeness TEXT NOT NULL DEFAULT 'sin_calcular'
    CHECK (completeness IN ('sin_calcular', 'completo', 'incompleto')),
  incomplete_reasons JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(incomplete_reasons) = 'array'),
  frozen_at TIMESTAMPTZ,
  calculated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fuel_segments_closure_coherent CHECK (
    (status = 'cerrado') = (closed_by_load_id IS NOT NULL)
    AND (status = 'cerrado') = (closed_at IS NOT NULL)
    AND (closed_at IS NULL OR closed_at > opened_at)
    AND (status = 'abierto' OR frozen_at IS NULL OR frozen_at >= closed_at)
  ),
  CONSTRAINT fuel_segments_closed_totals CHECK (
    status = 'abierto' OR (liters > 0 AND cost_mxn > 0)
  ),
  CONSTRAINT fuel_segments_open_not_frozen CHECK (
    status = 'cerrado' OR frozen_at IS NULL
  )
);
CREATE UNIQUE INDEX fuel_segments_open_unit_uidx
  ON fuel_segments (unit_id) WHERE status = 'abierto';
CREATE INDEX fuel_segments_unit_opened_idx
  ON fuel_segments (unit_id, opened_at DESC);
CREATE INDEX fuel_segments_closed_idx
  ON fuel_segments (status, closed_at DESC) WHERE status = 'cerrado';
CREATE INDEX fuel_segments_freeze_candidates_idx
  ON fuel_segments (closed_at) WHERE status = 'cerrado' AND frozen_at IS NULL;
```

- `status='abierto'` existe a lo sumo uno por unidad (`fuel_segments_open_unit_uidx`). Cada carga llena es `opened_by_load_id` de un tramo y, salvo la primera, `closed_by_load_id` del anterior: la misma carga cierra un tramo y abre el siguiente (`E04-REQ-27`, `28`).
- `liters` y `cost_mxn` se recalculan desde `fuel_loads` como suma de parciales intermedias más la llena de cierre, sin la llena de apertura (`E04-REQ-29`..`33`). El tramo abierto puede tener 0 parciales; el cerrado siempre tiene la llena de cierre > 0.
- `distance_m` es la suma de las piezas de `fuel_segment_trips`; `observed_distance_m` + `estimated_distance_m` se conservan para marcar estimados y servir a `INV-9`.
- `completeness` y `incomplete_reasons` se escriben al cerrar y en cada recálculo; un tramo abierto queda en `sin_calcular`. El congelamiento (`frozen_at`) es el cierre definitivo de la reconciliación.

```sql
CREATE TABLE fuel_segment_trips (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  segment_id UUID NOT NULL REFERENCES fuel_segments(id) ON DELETE CASCADE,
  trip_id UUID NOT NULL REFERENCES trips(id),
  portion TEXT NOT NULL
    CHECK (portion IN ('completa', 'antes_del_cierre', 'despues_de_apertura', 'entre_cortes')),
  distance_observed_m BIGINT NOT NULL CHECK (distance_observed_m >= 0),
  distance_estimated_m BIGINT NOT NULL CHECK (distance_estimated_m >= 0),
  distance_m BIGINT NOT NULL
    CHECK (distance_m >= 0 AND distance_m = distance_observed_m + distance_estimated_m),
  estimated_gaps JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(estimated_gaps) = 'array'),
  unestimated_gaps JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(unestimated_gaps) = 'array'),
  verdict TEXT CHECK (verdict IS NULL OR verdict IN ('completo', 'incompleto', 'excluido')),
  share_ratio NUMERIC(9, 8) NOT NULL CHECK (share_ratio BETWEEN 0 AND 1),
  liters_attributed NUMERIC(10, 2) NOT NULL CHECK (liters_attributed >= 0),
  cost_mxn_attributed NUMERIC(14, 2) NOT NULL CHECK (cost_mxn_attributed >= 0),
  attribution_kind TEXT NOT NULL DEFAULT 'reparto_del_tramo'
    CHECK (attribution_kind = 'reparto_del_tramo'),
  calculated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fuel_segment_trips_segment_trip_key UNIQUE (segment_id, trip_id)
);
CREATE INDEX fuel_segment_trips_trip_idx
  ON fuel_segment_trips (trip_id, segment_id);
```

- Una pieza por (`segment_id`, `trip_id`): si un viaje empieza antes de la apertura y sigue abierto, su porción posterior se atribuye al tramo que abre (`despues_de_apertura`); si empieza dentro y sigue abierto al cierre, su porción previa queda en el que cierra (`antes_del_cierre`); si ocupa todo el intervalo, `entre_cortes`; si cae entero dentro, `completa`.
- `estimated_gaps` guarda `[{ fromAt, toAt, fromPointId, fromOriginTime, toPointId, toOriginTime, distanceMeters, estimated: true }]`; `unestimated_gaps` guarda los huecos que no se pudieron estimar con el motivo (`sin_punto_antes`, `sin_punto_despues`, `fuera_de_cobertura`, `ruteo_no_disponible`).
- `verdict` es el veredicto guardado leído de `trip_verdicts` en el momento del cálculo (`null` si no hay fila); E04 nunca lo calcula. `attribution_kind` es la marca persistida de `INV-7`; los DTOs la exponen como `attributionKind: 'reparto_del_tramo'`.
- Reparto exacto: los importes se calculan en centésimas (litros/centavos) por `share_ratio` y se reparten por el método de restos mayores, de modo que `Σ liters_attributed = fuel_segments.liters` y `Σ cost_mxn_attributed = fuel_segments.cost_mxn`; empate determinista por `trip_id` y `portion`. Si la distancia total es 0, las filas existen con 0 y el tramo queda `incompleto` con motivo `sin_km` (`E04-REQ-50`, `75`).

```sql
CREATE TABLE fuel_segment_comparisons (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  segment_id UUID NOT NULL REFERENCES fuel_segments(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 1),
  evaluated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reference_l100km NUMERIC(5, 2)
    CHECK (reference_l100km IS NULL OR (reference_l100km >= 0.01 AND reference_l100km <= 100.00)),
  consumption_l100km NUMERIC(8, 4)
    CHECK (consumption_l100km IS NULL OR consumption_l100km > 0),
  deviation_pct NUMERIC(8, 2),
  is_complete BOOLEAN NOT NULL,
  incomplete_reasons JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(incomplete_reasons) = 'array'),
  is_current BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT fuel_segment_comparisons_segment_version_key UNIQUE (segment_id, version),
  CONSTRAINT fuel_segment_comparisons_complete_coherent CHECK (
    is_complete = (
      reference_l100km IS NOT NULL
      AND consumption_l100km IS NOT NULL
      AND deviation_pct IS NOT NULL
    )
    AND (is_complete OR deviation_pct IS NULL)
  )
);
CREATE UNIQUE INDEX fuel_segment_comparisons_current_uidx
  ON fuel_segment_comparisons (segment_id) WHERE is_current;
```

- Cada evaluación de un tramo cerrado agrega una versión nueva y marca la anterior `is_current = false`; así **cada comparación conserva la referencia con la que se calculó** (`E04-REQ-66`) y se puede auditar la reconciliación. `E06` y la API leen `is_current = true`.
- `is_complete` exige tramo completo (`completeness='completo'`, distancia > 0) y referencia no nula. Motivos posibles en `incomplete_reasons`: los del tramo más `sin_referencia` y `sin_consumo`. La referencia se copia de `units.fuel_reference_l100km` al evaluar; un cambio posterior de la referencia no toca versiones anteriores ni tramos congelados.
- El consumo se guarda solo en L/100 km; km/L no tiene columna y se deriva en un único helper al serializar.

**Protección de congelamiento.** Triggers `BEFORE UPDATE OR DELETE` en `fuel_segments` impiden modificar o borrar un tramo con `frozen_at IS NOT NULL`; triggers equivalentes en `fuel_segment_trips` y `fuel_segment_comparisons` consultan el `frozen_at` del padre y rechazan cualquier alta, cambio o baja bajo un tramo congelado. Un tramo no congelado puede reconstruirse por corrección de carga; el congelado es historia (`E04-REQ-55`).

### `fuel_segment_recalc_requests` y `fuel_gap_estimates` — reconciliación sin recalcular de más

```sql
CREATE TABLE fuel_segment_recalc_requests (
  segment_id UUID PRIMARY KEY REFERENCES fuel_segments(id) ON DELETE CASCADE,
  reason TEXT NOT NULL
    CHECK (reason IN ('carga', 'correccion', 'punto_atrasado', 'veredicto', 'reintento_osrm')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  attempts SMALLINT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT
);
CREATE INDEX fuel_segment_recalc_due_idx
  ON fuel_segment_recalc_requests (next_attempt_at);

CREATE TABLE fuel_gap_estimates (
  from_point_id UUID NOT NULL,
  from_origin_time TIMESTAMPTZ NOT NULL,
  to_point_id UUID NOT NULL,
  to_origin_time TIMESTAMPTZ NOT NULL,
  from_lat NUMERIC(9, 6) NOT NULL,
  from_lng NUMERIC(9, 6) NOT NULL,
  to_lat NUMERIC(9, 6) NOT NULL,
  to_lng NUMERIC(9, 6) NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('ruta_disponible', 'fuera_de_cobertura')),
  distance_m INTEGER CHECK (distance_m IS NULL OR distance_m >= 0),
  estimated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (from_point_id, from_origin_time, to_point_id, to_origin_time),
  CONSTRAINT fuel_gap_estimates_outcome_distance CHECK (
    (outcome = 'ruta_disponible') = (distance_m IS NOT NULL)
  )
);
```

- La cola tiene una fila por tramo: todas las señales para el mismo tramo se coalescen (`ON CONFLICT DO UPDATE`); se borra al procesar con éxito o se reprograma con `next_attempt_at` y `attempts` cuando OSRM no respondió. No hay estado en memoria (`AD-11`).
- `fuel_gap_estimates` cachea por par de puntos reales —que son inmutables (`INV-17`)— el resultado estable de OSRM: una distancia `ruta_disponible` o un `fuera_de_cobertura`; no cachea `ruteo_no_disponible`, que es transitorio y se reintenta con tope. La clave incluye la versión de ruteo (`routing_version`, `AD-57`): un extracto o perfil nuevos no reutilizan distancias viejas.
- `trip_verdicts_fuel_enqueue` (`AFTER INSERT OR UPDATE OF verdict ON trip_verdicts`): inserta/actualiza solicitudes `veredicto` para los tramos cerrados no congelados que tengan una pieza de ese viaje y reinicia `attempts`, `last_error` y el estado dead-letter al coalescer una señal nueva. No modifica ninguna fila de `trip_verdicts` ni la lógica de E05; su único efecto es encolar.

**Migración propuesta para H-13 (la construye el ticket, no se crea en esta pasada).** `infra/migrations/202612160002_fuel_reconciliation_cache_dead_letter.sql`, `dbmate`, con `SET lock_timeout = '5s'`:

```sql
-- migrate:up (resumen normativo; el ticket la escribe completa)
ALTER TABLE fuel_gap_estimates
  ADD COLUMN routing_version TEXT NOT NULL DEFAULT 'v1';
ALTER TABLE fuel_gap_estimates
  DROP CONSTRAINT fuel_gap_estimates_pkey,
  ADD CONSTRAINT fuel_gap_estimates_pkey
    PRIMARY KEY (routing_version, from_point_id, from_origin_time, to_point_id, to_origin_time);

ALTER TABLE fuel_segment_recalc_requests
  ADD COLUMN dead_lettered_at TIMESTAMPTZ,
  ADD COLUMN terminal_reason TEXT
    CHECK (terminal_reason IS NULL OR terminal_reason IN ('ruteo_no_disponible')),
  ADD CONSTRAINT fuel_segment_recalc_requests_terminal_coherent
    CHECK ((dead_lettered_at IS NULL) = (terminal_reason IS NULL));
DROP INDEX fuel_segment_recalc_due_idx;
CREATE INDEX fuel_segment_recalc_due_pending_idx
  ON fuel_segment_recalc_requests (next_attempt_at)
  WHERE dead_lettered_at IS NULL;

CREATE OR REPLACE FUNCTION trip_verdicts_fuel_enqueue() ... -- además limpia dead_lettered_at/terminal_reason y attempts

-- migrate:down (reversible, en orden inverso)
-- 1) restaurar la función del trigger a la versión de 202612160001 (sin columnas dead-letter);
-- 2) DROP INDEX fuel_segment_recalc_due_pending_idx; CREATE INDEX fuel_segment_recalc_due_idx ON ... (next_attempt_at);
-- 3) deduplicar fuel_gap_estimates por el par de puntos conservando estimated_at más reciente;
-- 4) quitar CHECK/columnas dead_lettered_at y terminal_reason;
-- 5) quitar PK versionada, DROP COLUMN routing_version y restaurar la PK antigua del par de puntos.
```

La deduplicación del `down` es imprescindible: sin ella la PK antigua fallaría si coexistieron dos versiones del mismo hueco. Las filas de versiones viejas de `fuel_gap_estimates` quedan ignoradas por la API; el runbook de reconstrucción del extracto puede purgarlas con `DELETE FROM fuel_gap_estimates WHERE routing_version <> $1`.

### Integridad transversal

- **FK:** `fuel_loads.unit_id/captured_by/corrected_by`, `fuel_load_revisions.fuel_load_id/actor_id`, `fuel_load_photos.fuel_load_id/uploaded_by`, `fuel_segments.unit_id/opened_by_load_id/closed_by_load_id`, `fuel_segment_trips.segment_id/trip_id`, `fuel_segment_comparisons.segment_id`, `fuel_segment_recalc_requests.segment_id`; todo dentro de la misma base y despliegue (`AD-1`, `INV-15`).
- **CHECK:** litros/costo positivos con dos decimales; `is_full` obligatorio; `INV-18` (`occurred_at >= captured_at`); coherencia de cierre/apertura y totales del tramo; `completitud = is_complete` de la comparación; tamaño y tipo de foto; coherencia de auditoría de la referencia.
- **Unique:** `fuel_load_revisions (fuel_load_id, revision)`; `fuel_segments_open_unit_uidx` (un tramo abierto por unidad); `opened_by_load_id` y `closed_by_load_id` únicos (cada llena abre y cierra una sola vez); `fuel_segment_trips (segment_id, trip_id)`; `fuel_segment_comparisons (segment_id, version)` + índice parcial `is_current`; `fuel_load_photos` PK `fuel_load_id`; `fuel_segment_recalc_requests` PK `segment_id`.
- **INV-7:** columna `attribution_kind` con `CHECK (= 'reparto_del_tramo')`; ningún campo se presenta como medición directa.
- **INV-9:** `completeness`, `incomplete_reasons`, `unestimated_gaps` y `fuel_segment_comparisons.is_complete` viajan con el dato; el promedio de flota excluye incompletos y los lista aparte.
- **INV-17:** E04 no crea ni modifica filas de `telemetry_points`; solo lee el índice existente `telemetry_points_unit_time_idx (unit_id, origin_time DESC)`.
- **INV-18:** `fuel_loads_no_retroactive` y validación de la API antes de guardar; una corrección se rechaza si `occurredAt < captured_at` original y el tramo afectado no se toca.
- **Índices de lectura:** `trips_unit_started_idx (unit_id, started_at)` de E05 para seleccionar viajes por intervalo; `telemetry_points_unit_time_idx` para la trayectoria; `fuel_loads_unit_timeline_idx` para reconstruir una unidad; `fuel_segment_trips_trip_idx` para E08; `fuel_segments_closed_idx` y `fuel_segments_freeze_candidates_idx` para reconciliación y `overview`.

## Component and state flows

### Captura y corrección de una carga

1. El supervisor captura en `POST /api/v1/fuel/loads` (o corrige en `PATCH`). La sesión da `captured_by`/`corrected_by`; el servidor fija `captured_at`; `occurred_at` por defecto es `captured_at`. Se validan litros/costo (>0, dos decimales), `isFull` presente y `occurred_at >= captured_at` (`INV-18`).
2. En una transacción: se bloquea la unidad (`SELECT ... FOR UPDATE` sobre `units` para serializar capturas concurrentes de la misma unidad); se inserta/actualiza `fuel_loads`, se incrementa `version` y se agrega `fuel_load_revisions` con snapshot y campos cambiados. En una corrección que cambia `liters`, `costMxn`, `isFull` u `occurredAt`, se comprueba que ningún tramo congelado se vea afectado; si lo sería, se rechaza con `409 FUEL_SEGMENT_FROZEN`.
3. Se reconstruye la cola no congelada de tramos de la unidad (`rebuildUnitSegments`): se recorre la secuencia ordenada por `(occurred_at, captured_at, id)`. Las cargas `is_full=true` son fronteras: la primera abre un tramo; cada siguiente cierra el abierto y abre uno nuevo en la misma carga; las parciales entre fronteras pertenecen al tramo abierto; las parciales antes de la primera llena no tienen tramo (`segmentId = null`). Los tramos congelados son intocables; se reconstruye solo lo posterior a la última frontera congelada. Si las fronteras de un tramo no cambian, se conserva su id; si cambian, se reemplazan las filas no congeladas por el tramo derivado de las nuevas fronteras.
4. Se actualizan litros/costo del tramo abierto (suma de parciales) y se encolan los tramos cerrados no congelados afectados. Al terminar la transacción, `apps/api` intenta recalcular los tramos cerrados afectados con `recalculateSegment` (ver abajo) bajo el lock de servidor y un presupuesto síncrono de `FUEL_SYNC_RECALC_BUDGET_MS = 2000` (`AD-56`): lee puntos/veredictos, llama OSRM fuera de la transacción si hay huecos y escribe atribución/comparación en una transacción corta. Si OSRM no responde, escribe el tramo incompleto con el motivo y deja una solicitud de reintento; si el presupuesto se agota o el lock está ocupado, abandona el tramo sin escribir una comparación parcial y deja/actualiza su solicitud en `fuel_segment_recalc_requests` (`reason` `carga` o `correccion`, `attempts = 0`) para que la drene el worker.
5. La respuesta es la carga con su detalle, revisión y `segmentId`; el frente puede refrescar los tramos. Una corrección de solo nota o foto no reconstruye el tramo. El contrato público de `POST`/`PATCH` no cambia: el tramo puede quedar `sin_calcular` de forma transitoria hasta el siguiente ciclo de reconciliación.

```mermaid
stateDiagram-v2
  [*] --> abierto: Carga llena sin tramo abierto lo abre
  abierto --> abierto: Parcial acumula litros y costo
  abierto --> cerrado: Siguiente llena cierra el tramo
  cerrado --> abierto: La misma llena abre el siguiente tramo
  cerrado --> cerrado: Punto atrasado / veredicto / corrección recalcula si no está congelado
  cerrado --> congelado: Todos los veredictos de sus viajes están congelados
  congelado --> [*]
```

### Kilómetros por viaje, selección y corte

**Selección de viajes del tramo `[opened_at, closed_at)`:**

1. Viajes de la unidad con `started_at` real dentro de `[opened_at, closed_at)` (`started_at >= opened_at AND started_at < closed_at`), de todos los tipos —incluido el viaje sin entregas de carga—, con `status <> 'cancelado'`. Son los viajes base de `E04-REQ-36`/`37`.
2. **Continuación por corte:** un viaje que empezó antes de `opened_at` y sigue abierto en `opened_at` (`closed_at IS NULL OR closed_at > opened_at`) aporta la porción `[opened_at, min(closed_at, closed_at del tramo)]` con `portion = 'despues_de_apertura'` o `'entre_cortes'`. Es la forma de cumplir `E04-REQ-42` («lo posterior al corte va al tramo que abre») sin contradecir la selección por salida real: la porción posterior tiene **arranque efectivo** en la hora de la llena de apertura. Un viaje que empieza dentro del intervalo y sigue abierto al cerrar aporta `[started_at, closed_at del tramo]` con `portion = 'antes_del_cierre'`; uno que cruza todo el tramo, `'entre_cortes'`; uno contenido, `'completa'`.
3. Para cada pieza, la ventana efectiva es `[a, b]` = intersección del intervalo del viaje con `[opened_at, closed_at]` (el final de un viaje abierto se acota al cierre del tramo; nunca se usa `closed_at = null` como infinito en la distancia). El tramo abierto no calcula piezas ni atribución.

**Distancia observada de una pieza:**

1. Se leen los puntos de la unidad en la ventana del viaje (con los vecinos de `PHONE_MATCH_SECONDS = 90 s` a cada lado para que `classifyPreferred` compare igual que E05), ordenados por `origin_time ASC, source ASC`. `telemetry_points` ya tiene el índice `(unit_id, origin_time DESC)`.
2. Se aplica `classifyPreferred` de `packages/telemetry` y se conservan solo los puntos con `valid = true` y preferidos. Un punto sin fix o un teléfono cubierto por el localizador no aporta distancia.
3. La distancia observada suma `haversineMeters` entre puntos consecutivos dentro de la pieza, **excluyendo** la cuerda entre los dos puntos que rodean un hueco detectado (esa cuerda no es observada; el hueco se estima aparte con OSRM, ver abajo). Se redondea a metros enteros por pieza; la suma del tramo es la suma de sus piezas.
4. **Corte por carga llena (`E04-REQ-40`..`42`):** si `a` o `b` cae dentro de la trayectoria, se localizan los dos puntos preferidos válidos consecutivos que rodean el instante `t` del corte (el último con `origin_time <= t` y el primero con `origin_time > t`). Se interpola la posición linealmente por tiempo: `f = (t - t_i) / (t_{i+1} - t_i)`, `lat = lat_i + f·(lat_{i+1} - lat_i)`, `lng = lng_i + f·(lng_{i+1} - lng_i)`. La pierna `p_i -> p_{i+1}` se parte en `p_i -> corte` y `corte -> p_{i+1}` con `haversineMeters`; la distancia anterior al corte pertenece al tramo que cierra y la posterior al que abre. Si `t` cae antes del primer punto o después del último, la pieza correspondiente no se extrapola (distancia 0 de ese lado) y el motivo de incompletitud queda en la pieza. Si el corte cae dentro de un hueco estimado, la distancia estimada del hueco se reparte por la misma fracción temporal entre los dos tramos.

**Huecos y estimación con OSRM (`E04-REQ-47`..`49`):**

- Se lee el veredicto guardado de `trip_verdicts`; **nunca** se recalcula. Si `verdict = 'completo'`, no se estiman huecos: se usa la distancia observada. Si `verdict = 'incompleto'`, no hay fila (`null`) o es `'excluido'`, el viaje no se descarta: sus puntos observados suman y se buscan huecos.
- **Definición de hueco:** sobre el intervalo efectivo del viaje `[started_at, fin]` (fin = `closed_at` o el cierre del tramo si sigue abierto), se usan las celdas de 10 minutos de E05 (`COVERAGE_CELL_MINUTES`), ancladas en `started_at`, y se marcan cubiertas las que contienen al menos un punto preferido válido. Un hueco es una racha máxima de celdas sin cubrir que tiene al menos un punto preferido válido antes y otro después dentro del intervalo. Los extremos del hueco son el último punto real antes de la racha y el primero después; si falta alguno (borde del viaje), el hueco no se estima y queda en `unestimated_gaps` con `sin_punto_antes`/`sin_punto_despues`. La regla de celdas es la misma de `AD-38`/`AD-35`; solo se lee como geometría de hueco, no se re-deriva el veredicto.
- **Estimación:** para cada hueco con dos extremos se consulta `osrmClient.route({ originLat, originLng, destLat, destLng })` (servicio `/route`, no `/trip`, sin la ruta planeada completa del viaje). Si `outcome = 'ruta_disponible'` y `distanceMeters` es finito, esa distancia es **estimada** y se suma a `distance_estimated_m`; se guarda el hueco en `estimated_gaps` y la distancia en `fuel_gap_estimates` con la `routing_version` vigente (`OSRM_ROUTING_VERSION`, `AD-57`). Si `outcome = 'fuera_de_cobertura'` o `'ruteo_no_disponible'`, el hueco no se suma y queda en `unestimated_gaps`; `fuera_de_cobertura` se cachea, `ruteo_no_disponible` no. Ante un fallo de red/timeout se deja de llamar a OSRM para los huecos restantes de esa corrida (evita multiplicar el timeout) y todos quedan como no estimados. El tramo conserva `completeness = 'incompleto'` y el motivo; no se presenta como comparable a uno completo (`INV-9`). `ruteo_no_disponible` reintenta con espera creciente 15/30/60 min hasta el cuarto fallo consecutivo, que pasa la solicitud a dead-letter terminal; un reintento que reproduce la misma comparación vigente no agrega una versión nueva (`AD-57`).
- La cuerda entre los extremos del hueco no se cuenta como observada (se reemplaza por la estimación); si el hueco no se estima, su distancia queda en cero y el tramo es incompleto. Los puntos reales siempre proceden de `telemetry_points`; nunca se usa la ruta planeada del viaje para rellenar.

### Reparto, comparación y promedio de flota

1. **Litros y costo del tramo:** suma de las cargas con `is_full = false` estrictamente entre la llena de apertura y la llena de cierre en la secuencia de la unidad, más la llena de cierre; excluye la llena de apertura (`E04-REQ-30`..`33`).
2. **Kilómetros del tramo:** suma de `distance_m` de las piezas `fuel_segment_trips`; incluye observados y estimados (`E04-REQ-35`).
3. **Reparto:** para cada pieza, `share_ratio = distance_m / Σ distance_m` (8 decimales); litros y costo se reparten con restos mayores en centésimas para que la suma coincida exactamente con los totales del tramo. Cada fila se guarda con `attribution_kind = 'reparto_del_tramo'`; la API siempre devuelve `litersAttributed`, `costMxnAttributed`, `shareRatio` y `attributionKind` (`E04-REQ-43`..`45`, `75`, `INV-7`).
4. **Incompletitud del tramo:** si alguna pieza tiene veredicto `incompleto`, `null` o `excluido`, o tiene `unestimated_gaps`, o no hay viajes, o la distancia total es 0, el tramo se calcula igual (`completeness = 'incompleto'`) con motivos en `incomplete_reasons` (`viaje_incompleto`, `viaje_sin_veredicto`, `viaje_excluido`, `hueco_sin_estimar`, `sin_viajes`, `sin_km`, cada uno con `tripId` cuando aplica). La píldora «incompleto» y su motivo salen de ahí (`E04-REQ-50`..`52`).
5. **Comparación:** al cerrar (y en cada recálculo) se crea una versión en `fuel_segment_comparisons` con la referencia vigente de la unidad copiada a `reference_l100km`. `consumption_l100km = liters * 100000 / distance_m` si `distance_m > 0`; `deviation_pct` solo si el tramo es completo, hay distancia y hay referencia; si falta la referencia, `is_complete = false` con motivo `sin_referencia`; si está incompleto, `is_complete = false` con los motivos del tramo. `consumptionKmPerL` y `referenceKmPerL` se derivan con `100 / valor` en el backend una sola vez (`E04-REQ-63`..`68`, `73`, `INV-9`).
6. **Promedio de flota:** en `GET /api/v1/fuel/overview` se agregan los tramos cerrados con `completeness = 'completo'` y `distance_m > 0`: `averageL100km = Σ liters / Σ distance_m * 100000`; el `averageKmPerL` es `100 / averageL100km`; los incompletos se excluyen y se devuelven en `incompleteSegments[]` con sus motivos; el promedio viaja en un campo de contexto (`fleet`) separado de la comparación de cada unidad (`E04-REQ-69`..`72`). Una unidad sin referencia se devuelve con `hasReference: false` y su última comparación `complete = false` + `sin_referencia` (`E04-REQ-67`..`68`). La lectura se acota a los últimos 30 días locales por defecto o a una ventana explícita de máximo 366 días calendario (ambos extremos obligatorios) y se hace en una sola instantánea `REPEATABLE READ READ ONLY`; `filters` refleja el rango efectivo (`AD-58`).

### Reconciliación y congelamiento

**Qué se recalcula y cuándo:**

| Señal | Qué se recalcula | Cómo se evita recalcular de más |
|---|---|---|
| Captura de llena que cierra un tramo | Ese tramo: piezas, atribución y comparación; el nuevo tramo abierto solo totales | Una sola vez por captura; los tramos congelados no se tocan; el tramo abierto no calcula piezas |
| Captura de parcial | Solo litros/costo del tramo abierto | No llama OSRM ni recalcula viajes |
| Corrección de carga (`liters`, `cost`, `isFull`, `occurredAt`) | Reconstrucción de la cola no congelada y recálculo de tramos cerrados afectados | Solo desde la última frontera congelada; tramos congelados intactos; una fila de cola por tramo |
| Corrección de solo nota o foto | Nada de métricas; solo revisión de carga | No encola tramo |
| Punto atrasado aceptado (push/barrido E05) | Tramos cerrados no congelados afectados por el punto, si cambia veredicto o distancia | `enqueueFuelRecalcForPoint` filtra por unidad, intervalo del tramo y viaje que contiene la hora; el trigger de veredicto coalesce; el tramo congelado se excluye; solo se recalcula lo encolado en el lote de 50 |
| Cierre de un viaje que estaba abierto cuando se cerró el tramo | Tramos con pieza de ese viaje | Trigger `trip_verdicts_fuel_enqueue` al insertar/actualizar veredicto; una fila de cola por tramo |
| Congelamiento del veredicto (job diario E05) | No recalcula si no hay cola; congela los tramos cuyos viajes ya tienen `frozen_at` | El tramo pasa a `frozen_at` y los triggers bloquean cualquier cambio posterior; no se vuelve a tocar |
| Fallo de OSRM en un hueco | El tramo queda incompleto con el hueco no estimado; se reintenta con espera | `fuel_gap_estimates` versionada cachea aciertos y `fuera_de_cobertura`; `next_attempt_at` con espera creciente (15, 30, 60 min) y `attempts`; al cuarto fallo consecutivo la solicitud pasa a dead-letter terminal (`dead_lettered_at`, `terminal_reason = 'ruteo_no_disponible'`) y deja de bloquear el congelamiento; reintentos con la misma comparación no agregan versión (`AD-57`) |
| Llegada de punto nuevo normal (viaje abierto) | El tramo abierto no calcula; si el viaje está fuera de tramo cerrado no hay nada que recalcular | La consulta de cola solo toca tramos cerrados no congelados |

**Algoritmo de `recalculateSegment(segmentId)` en `apps/api`:**

1. En transacción de lectura: `SELECT ... FOR UPDATE` del tramo; si no existe, nada; si `frozen_at IS NOT NULL` o `status <> 'cerrado'`, no hace nada. Lee viajes candidatos (selección + continuación) y sus `trip_verdicts`, lee la telemetría agrupada de todos los viajes en una consulta común/por ventana (índice de telemetría, `AD-58`) y los `fuel_gap_estimates` de la `routing_version` vigente. No escribe ni mantiene locks de fila mientras consulta OSRM.
2. Fuera de transacción: clasifica puntos con `classifyPreferred`, calcula piezas y huecos, consulta OSRM solo para huecos sin caché de la versión vigente, respetando el deadline del presupuesto (`AD-56`). La lógica pura vive en `@geokontrol/fuel` con un adaptador de ruta inyectado; las pruebas usan un adaptador falso. Si el deadline vence antes de escribir, el tramo se abandona sin escribir piezas ni comparación y su solicitud de cola queda intacta.
3. En una transacción corta: vuelve a leer `frozen_at` y el estado (si otro proceso congeló o corrigió, reintenta o abandona), reemplaza las piezas del tramo (`DELETE`/`INSERT` permitidos solo si sigue sin congelar), actualiza cabecera (totales, distancias, `completeness`, motivos, `calculated_at`), inserta nueva versión de comparación y marca la anterior no vigente (salvo reintento `ruteo_no_disponible` con comparación idéntica, que no versiona), valida que la suma de atribuciones coincida con litros/costo del tramo y persiste `fuel_gap_estimates` con la versión vigente. Según `routeUnavailable`: borra la solicitud de cola o la reprograma con `next_attempt_at` (15/30/60) y `attempts`, pasando a dead-letter al cuarto fallo consecutivo. Un fallo de OSRM no revierte los datos ya leídos; deja el hueco en `unestimated_gaps`.
4. No mantiene una transacción abierta durante OSRM (mismo patrón de E02 con `preparePlan`/`planFromInputs` e `INV-11`).
5. Todo el lote (`reconcileFuel`) corre bajo el advisory lock de sesión del servidor y un presupuesto de 6 s (`AD-56`); al terminar libera lock y conexión en `finally`. El congelamiento se ejecuta después del bucle aunque el presupuesto se haya agotado.

**Congelamiento:**

- Un tramo cerrado y no congelado es elegible cuando **todos** los viajes con pieza en él tienen fila en `trip_verdicts` con `frozen_at IS NOT NULL` (incluye `excluido`, que se escribe congelado) y no tiene solicitud de recálculo pendiente (`dead_lettered_at IS NULL`); una solicitud en dead-letter no bloquea el congelamiento. Un tramo cerrado sin viajes se congela cuando `closed_at <= now() - verdict_reconciliation_hours` (la ventana heredada de `company_settings`, 72 h por defecto, `E04-REQ-54`). Nunca se congela un tramo con un viaje abierto sin veredicto.
- Al congelar se escribe `frozen_at = now()`; desde ese momento los triggers de la base y el servicio rechazan cambios de sus piezas, totales y comparación (`E04-REQ-55`). Si un punto atrasado llega después de la ventana, E05 tampoco cambia el veredicto (`frozen_at` de `trip_verdicts`), así que el tramo queda firme de punta a punta. No se cambia la regla de `trip_verdicts` ni la ventana de 72 horas.

```mermaid
sequenceDiagram
  participant API as apps/api
  participant DB as PostgreSQL
  participant OSRM as OSRM interno
  participant W as apps/worker
  participant E05 as E05 (puntos/veredicto)
  E05->>DB: punto aceptado + recalculateVerdictsForPoint
  E05->>DB: enqueueFuelRecalcForPoint (misma transacción)
  W->>API: POST /api/v1/internal/fuel/reconcile (cada 5 min, token)
  API->>DB: pg_try_advisory_lock del servidor (AD-56); si ocupado, 200 con ceros
  API->>DB: toma solicitudes vencidas no dead-letter (tramo cerrado, no congelado)
  API->>DB: lee telemetría agrupada, trip_verdicts, caché de huecos por routing_version
  API->>OSRM: route puntos reales del hueco (solo si falta caché y queda presupuesto)
  OSRM-->>API: distancia / fuera_de_cobertura / error
  API->>DB: transacción: piezas + reparto + comparación + cola/dead-letter
  API->>DB: congela tramos cuyos veredictos ya tienen frozen_at (dead-letter no bloquea)
  API-->>W: { recalculated, retried, frozen, failed }
```

### Lecturas consistentes, ventana de histórico y telemetría agrupada (`AD-58`)

- **Vista global (`GET /api/v1/fuel/overview`).** La ventana efectiva se calcula en `APP_TIMEZONE`: si faltan `from` y `to`, se usan los últimos 30 días locales (`to` = hoy, `from` = hoy − 29 días); si llegan ambos, se valida `from <= to` y que el rango inclusivo no pase de 366 días calendario; si llega solo uno o se excede el tope, `400 VALIDATION_ERROR` con `fields.from`/`fields.to`. `filters.from`/`filters.to` en la respuesta devuelven el rango efectivo (no `null` cuando se aplicó el default). La ventana es la decisión de producto del dueño del 2026-12-16; `E06` sigue leyendo las tablas directamente para sus periodos largos y la paginación queda fuera de este DTO.
- **Instantánea consistente de vista global.** `loadFuelOverview` abre una transacción `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY` en una conexión del pool y lee dentro de ella las unidades y los tramos cerrados con su comparación vigente actual (un solo query con `LEFT JOIN` a `fuel_segment_comparisons ... is_current` o dos consultas sobre la misma instantánea). Calcula promedio de flota y acumulados con las funciones puras de `@geokontrol/fuel` sin cambiar fórmulas; ninguna escritura concurrente entre unidades, tramos y comparaciones puede mezclar fotos.
- **Instantánea consistente del detalle de tramo.** `GET /api/v1/fuel/segments/:id` ejecuta la cabecera, las cargas, las piezas de viaje y la comparación vigente dentro de una transacción `REPEATABLE READ READ ONLY` de una sola conexión, en lugar de consultas independientes sobre el pool. El DTO `FuelSegmentDetail` no cambia.
- **Telemetría agrupada del recálculo.** Para un tramo, `readSegmentPieces` selecciona primero todos los viajes candidatos y luego lee la telemetría de la unidad en una consulta agrupada/por ventana común: unión de las ventanas `[started_at − 90 s, min(closed_at, closed_at del tramo) + 90 s]` de cada viaje y, para los viajes abiertos, los primeros 20 puntos posteriores a su fin de ventana con `row_number() OVER (PARTITION BY trip_id ORDER BY origin_time, source) <= 20` o `LATERAL` equivalente. El resultado se agrupa por viaje en memoria y se pasa a la misma lógica pura `classifyPreferred`→`detectTripGaps`→`computePieceDistance`; las distancias observadas, estimadas y los cortes deben ser idénticos a los de las consultas por viaje anteriores.

### Foto: subida, lectura y proxy

1. El supervisor elige la carga ya capturada y sube el archivo con `PUT /api/v1/fuel/loads/:id/photo`; el navegador envía el `Blob` con su `Content-Type`. La ruta de Fastify declara `bodyLimit: 5242880` y un parser de contenido para `image/jpeg`, `image/png`, `image/webp` que entrega un `Buffer` (sin `@fastify/multipart` ni dependencia nueva). Cualquier otro `Content-Type` responde `415 FUEL_PHOTO_UNSUPPORTED_TYPE`; un cuerpo mayor responde `413 FUEL_PHOTO_TOO_LARGE`; un buffer vacío o cuya firma mágica no coincide con el tipo responde `400 FUEL_PHOTO_INVALID` con `fields.photo`.
2. La API calcula `sha256`, valida tamaño, escribe/actualiza `fuel_load_photos` y agrega revisión `foto_adjuntada` (o reemplazo) en la misma transacción; guarda `uploaded_by/at` y actualiza el `version` de la carga. `DELETE` elimina la fila de bytes y agrega `foto_retirada`.
3. La lectura `GET /api/v1/fuel/loads/:id/photo` exige sesión `supervisor` o `dueno`; lee `content`/`media_type` y responde el binario con cabeceras de no caché público. Caddy ya reenvía todo `/api/*` al `api` con TLS y cookie; no hay archivo en el filesystem del proxy ni en un volumen público. El bloqueo `/api/v1/internal/*` no afecta a esta ruta.

## Requirement coverage and OKR-2 instrumentation

### Cobertura de los 75 requisitos

| Requisitos | Dónde se cumple | Decisiones |
|---|---|---|
| `E04-REQ-01`..`08` — salida a cargar como viaje sin entregas de E02, única gasolinera de E09, creación en despacho, ciclo normal y salida/regreso al centro | E02 existente (`saveTrip`, `assertTripShape`, `departTrip`, cierre manual/automático de E05); E04 no agrega viaje ni toca E02. La captura es independiente (`REQ-04`) | `AD-43` |
| `E04-REQ-09`..`11` — todas las cargas registradas como gasto/movimiento de la unidad; solo `supervisor` captura; operador sin captura | `fuel_loads` anclada a `unit_id`, sin borrado; rutas con `roles: ['supervisor']`; sin ruta en app del operador | `AD-42`, `AD-14` |
| `E04-REQ-12`..`21` — litros, costo MXN, marca de lleno, foto y nota opcionales, hora de captura, sin fecha retroactiva, autor y hora UTC, anclada a unidad | `fuel_loads` con `NUMERIC`, `CHECK`, `fuel_loads_no_retroactive`, `captured_by/at`; `fuel_load_photos`; validación Zod y DTO decimal | `AD-42`, `AD-51`, `AD-54` |
| `E04-REQ-22`..`25` — corrección por supervisor con autor y hora, recalcula tramo, sin fecha retroactiva | `PATCH /fuel/loads/:id`, `corrected_by/at`, `fuel_load_revisions` append-only, `rebuildUnitSegments` y recálculo; rechazo `FUEL_LOAD_RETROACTIVE` y `FUEL_SEGMENT_FROZEN` | `AD-42`, `AD-44` |
| `E04-REQ-26`..`34` — apertura/cierre por llena, siguiente tramo en la misma llena, parciales acumuladas, litros/costo sin apertura, parciales antes de primera llena fuera de tramo | `fuel_segments` con fronteras `opened_by_load_id`/`closed_by_load_id`, `liters/cost_mxn` desde cargas; `segmentId = null` para parciales previas | `AD-44` |
| `E04-REQ-35`..`45` — km del tramo desde telemetría; viajes por salida real en `[apertura, cierre)` de todos los tipos incluido carga; OSRM no sustituye; viaje partido e interpolado; asignación antes/después del corte; reparto proporcional guardado y marcado | `fuel_segments`, `fuel_segment_trips`; `@geokontrol/fuel` con `classifyPreferred`/`haversineMeters`; continuación post-apertura; `attribution_kind='reparto_del_tramo'`; restos mayores | `AD-45`, `AD-47` |
| `E04-REQ-46`..`52` — veredicto guardado como puerta; incompleto/sin veredicto no se descarta; huecos OSRM entre puntos reales; estimados marcados; tramo incompleto se calcula, se marca y no es comparable | Lectura de `trip_verdicts` sin recalcular; `fuel_gap_estimates`, `estimated_gaps`/`unestimated_gaps`; `completeness`, `incomplete_reasons`, `is_complete` | `AD-46`, `AD-48` |
| `E04-REQ-53`..`55` — reconciliación mientras no hay congelamiento; ventana heredada 72 h; tramo firme al congelarse | `fuel_segments.frozen_at`, `fuel_segment_recalc_requests`, triggers de congelamiento, trigger de veredicto, `loadTrackingSettings` sin cambiar `trip_verdicts` | `AD-48`, `AD-50` |
| `E04-REQ-56`..`61` — sección Combustible del supervisor; vista del dueño solo lectura y global; referencia configurable y solo administrable por `administrador`; autor y hora del cambio; rechazo a otros roles | Rutas `/api/v1/fuel/*` con roles `supervisor`/`dueno`; `/api/v1/admin/combustible/*` solo `administrador`; `units.fuel_reference_updated_by/at`; UI `/combustible` y pestaña de unidades | `AD-52` |
| `E04-REQ-62`..`68` — referencia en L/100 km; consumo en L/100 km; presentación en km/L con una sola conversión; desviación; referencia conservada por comparación; sin referencia marcada e incompleta | `units.fuel_reference_l100km` (L/100 km, 2 dec.); `fuel_segment_comparisons` versionada con `reference_l100km`; helper único `l100kmToKmPerL`; `is_complete=false` + `sin_referencia` | `AD-52`, `AD-53` |
| `E04-REQ-69`..`72` — promedio de flota ponderado por km de completos; contexto y no vara; incompletos fuera y listados aparte | `GET /api/v1/fuel/overview`: `fleet` agregado sobre cerrados completos, `incompleteSegments[]` aparte; `units[].latestSegment.comparison` usa la referencia conservada | `AD-53` |
| `E04-REQ-73`..`75` (OKR-2) — comparación por tramo cerrado; comparación por unidad sin trabajo manual; atribución a todos los viajes de un tramo cerrado | Toda creación/recálculo de tramo cerrado inserta versión de comparación y filas para todos los viajes incluidos; `overview` y `segments/:id` los exponen; E06 los lee | `AD-47`, `AD-53` |

### Instrumentación de `OKR-2 / KR-2.1`

- `E04` deja **sustrato de `Excellent`**: cada tramo cerrado tiene comparación contra la referencia con la referencia usada conservada (`fuel_segment_comparisons.reference_l100km`), cada viaje incluido tiene atribución guardada (`fuel_segment_trips`) y `GET /api/v1/fuel/overview` deja la comparación por unidad disponible sin trabajo manual (`E04-REQ-74`, `75`).
- `E04` **no mide ni aprueba la banda** (`E04-OQ-07`): el informe mensual, la agregación multi-periodo y la lectura de `KR-2.1` son de `E06`, que lee las tablas de E04 y `trip_verdicts`.
- **Trazabilidad:** captura (`captured_by/at`), corrección (`corrected_by/at` + revisiones), cambio de referencia (`fuel_reference_updated_by/at`) y cada versión de comparación (`version`, `evaluated_at`, `reference_l100km`) permiten explicar diferencias de consumo.
- **Contramétrica «viajes marcados sin telemetría»:** `E04` expone los motivos de incompletitud por tramo y pieza (`viaje_incompleto`, `viaje_sin_veredicto`, `hueco_sin_estimar`, `sin_viajes`, `sin_km`), de modo que la proporción de tramos incompletos y unidades sin referencia se puede reportar sin recalcular nada.
- **Congelamiento:** una vez congelado el tramo y el veredicto, los números que lee `E06` son los mismos en enero y en junio (`INV-9`, `AD-48`).

## Invariants and decisions

### AD-42 — La carga es un hecho de la unidad, con autor, hora e historial; no hay odómetro

- **Binds:** captura, corrección, E02, E05, E08, `INV-18`
- **Prevents:** atar la carga a un viaje o a una parada de gasolinera, capturar kilometraje a mano, aceptar fechas retroactivas, corregir una carga sin dejar rastro y permitir que el operador o el administrador capturen.
- **Rule:** `fuel_loads` se ancla a `unit_id` y no referencia `trips` ni `trip_stops`; no tiene columna de odómetro/km. `liters > 0` y `cost_mxn > 0` con dos decimales exactos (`NUMERIC`), `is_full` obligatorio, `occurred_at >= captured_at` (`INV-18`), `captured_by/at` UTC fijados por el servidor, `corrected_by/at` y revisión append-only en `fuel_load_revisions` por cada cambio (captura, corrección, foto). Solo `supervisor` captura y corrige; el operador no tiene ruta y el administrador solo edita la referencia. Una corrección de campos que afecte un tramo congelado se rechaza con `409 FUEL_SEGMENT_FROZEN`; nota y foto pueden corregirse siempre con su revisión.
- **Why:** `AD-2` ya hace de la unidad el sujeto; `INV-18` y `INV-19` exigen persona y hora; el PRD cerró `E04-OQ-02` y `04` sin odómetro y con corrección trazable.
- Cumple `INV-18` e `INV-15`; no cambia `telemetry_points`.

### AD-43 — La salida a cargar sigue siendo el viaje sin entregas de E02; E04 no lo reimplementa

- **Binds:** E02, E04, E09, UX de despacho
- **Prevents:** crear un segundo tipo de «viaje de combustible» en E04 con otro ciclo de vida, cambiar `assertTripShape` o el contrato de E02, y encadenar el viaje de carga con un reparto.
- **Rule:** la salida a cargar se captura con el endpoint existente `POST /api/v1/dispatch/trips` y una única parada `gasolinera` (`fuelStationId` del catálogo de E09); E02 ya la acepta en `assertTripShape` (`apps/api/src/dispatch/trips.ts:649-665`), la rutea y le aplica el ciclo normal de arranque/cierre de E05. E04 no agrega columnas, rutas ni transiciones de viaje. La parada de gasolinera opcional dentro de un viaje de reparto sigue siendo de E02 y no es requisito de entrega.
- **Why:** `E04-OQ-01` lo fijó; `E02-REQ-32` y `E02-REQ-33` ya lo soportan y el contrato de E02 no cambia.
- Cumple `E04-REQ-01`..`08`; evita violar `INV-21` retirada y la frontera de E02.

### AD-44 — El tramo es determinista desde la secuencia de cargas y se congela al cerrar su reconciliación

- **Binds:** tramos, corrección, E06, `INV-9`
- **Prevents:** acumulados que se desincronizan de las cargas, tramos gemelos abiertos, reescribir un tramo ya congelado por una corrección tardía y perder la llena de apertura dentro del total.
- **Rule:** las cargas de una unidad se ordenan por `(occurred_at, captured_at, id)`. Cada `is_full=true` abre un tramo y, si había uno abierto, lo cierra y abre el siguiente en la misma carga; las parciales entre fronteras suman al tramo abierto y las anteriores a la primera llena quedan fuera (`segmentId = null`). Litros y costo del tramo = parciales intermedias + llena de cierre, sin la llena de apertura. Los tramos cerrados son inmutables si `frozen_at IS NOT NULL` (triggers); una corrección reconstruye solo la cola no congelada desde la última frontera congelada. Un tramo se congela cuando todos los viajes con pieza tienen `trip_verdicts.frozen_at` y no hay cola pendiente, o cuando un tramo sin viajes cumplió `verdict_reconciliation_hours` desde `closed_at`; el tramo abierto no se congela.
- **Why:** `E04-REQ-26`..`34`, `53`..`55` y `INV-9` exigen historia firme; derivar los totales de la fuente y bloquear lo congelado evita dos verdades.
- Cumple `E04-REQ-26`..`34`, `55`, `INV-9`; no cambia `trip_verdicts`.

### AD-45 — Los kilómetros salen de la telemetría preferida y válida; el corte por llena se interpola y la continuación cruza la apertura

- **Binds:** kilómetros, viajes, E02, E05, E08, `INV-7`, `INV-10`
- **Prevents:** usar la ruta planeada o cualquier odómetro, sumar puntos sin preferencia de fuente, ignorar el viaje solo de carga, olvidar la parte posterior de un viaje partido por la llena de apertura y usar `closed_at = null` como fin infinito en un tramo cerrado.
- **Rule:** se incluyen los viajes de la unidad con `started_at` en `[opened_at, closed_at)`, de todos los tipos, no cancelados; además la porción posterior de un viaje que estaba abierto en `opened_at` tiene arranque efectivo en esa apertura y se atribuye al tramo que abre (`portion = 'despues_de_apertura'` o `'entre_cortes'`). La distancia de cada pieza se calcula con points preferidos válidos (`classifyPreferred`), `haversineMeters` y corte por interpolación temporal entre los puntos que rodean la hora de la llena; lo anterior va al tramo que cierra y lo posterior al que abre. La ruta planeada de OSRM nunca sustituye esta distancia observada.
- **Why:** `E04-OQ-03` y `E04-REQ-36`..`42`; la continuación es la lectura que hace compatibles «salida real en el intervalo» y «lo posterior al corte va al tramo que abre».
- Cumple `E04-REQ-35`..`42`, `INV-7` e `INV-10`.

### AD-46 — Un hueco se estima con OSRM entre puntos reales, reemplaza la cuerda y se marca; su fallo deja el tramo incompleto

- **Binds:** huecos, OSRM, `INV-9`, `INV-11`, `AD-13`
- **Prevents:** rellenar un viaje con la ruta planeada completa, sumar la cuerda observada y además la estimación (doble conteo), estimar con puntos inventados, borrar la marca de incompleto cuando OSRM falla y llamar OSRM desde el worker, la web o el móvil.
- **Rule:** se lee el veredicto guardado; si no es `completo` (o no hay fila/excluido), los puntos observados suman y cada hueco —racha máxima de celdas de 10 min sin punto preferido válido, con punto real antes y después— se estima con `osrmClient.route` entre esos dos puntos reales. La cuerda entre extremos se excluye de lo observado y se reemplaza por la distancia estimada marcada en `estimated_gaps`; la distancia estimada suma a `distance_estimated_m`. `ruta_disponible` se cachea en `fuel_gap_estimates` por `(routing_version, par de puntos)`; `fuera_de_cobertura` se cachea como no estimable; `ruteo_no_disponible` no se cachea y deja el hueco en `unestimated_gaps`, `completeness='incompleto'` y reintento con espera 15/30/60 hasta dead-letter terminal (`AD-57`). Solo `apps/api` llama OSRM (`INV-11`).
- **Why:** `E04-REQ-47`..`52`, `INV-9` e `INV-11`; estimar entre puntos reales evita sustituir la trayectoria por el plan y el caché evita repetir llamadas.
- Cumple `E04-REQ-46`..`52`, `INV-9`, `INV-11`.

### AD-47 — El reparto se guarda por viaje como «reparto del tramo» y cierra exacto en centésimas

- **Binds:** reparto, E08, `E04-REQ-43`..`45`, `75`, `INV-7`
- **Prevents:** presentar el combustible atribuido como medición directa, perder la atribución al mostrar la ficha del viaje, que la suma de atribuciones no coincida con los litros/costo del tramo y repartir con coma flotante.
- **Rule:** al cerrar el tramo se guarda una fila por pieza de viaje en `fuel_segment_trips` con `attribution_kind = 'reparto_del_tramo'`, `share_ratio`, `liters_attributed` y `cost_mxn_attributed`, repartiendo en centésimas por restos mayores con empate determinista para que la suma coincida exactamente con los totales del tramo. Todos los viajes incluidos tienen fila, incluso con distancia 0; si la distancia total es 0 el tramo queda incompleto (`sin_km`) y las atribuciones valen 0. `GET /api/v1/fuel/trips/:id/attribution` y el detalle de tramo exponen la marca siempre.
- **Why:** `INV-7` y `E04-REQ-43`..`45`, `75`; E08 consume la atribución sin recalcular.
- Cumple `E04-REQ-43`..`45`, `75`, `INV-7`.

### AD-48 — El veredicto de E05 se lee como puerta; la incompletitud y el congelamiento del tramo se derivan de `trip_verdicts`

- **Binds:** veredicto, tramos, E05, E06, `INV-9`, `AD-6`
- **Prevents:** que E04 recalcule cobertura con su propia regla, que un cambio de umbral de E05 altere un tramo sin pasar por el veredicto, que un tramo quede congelado con un viaje abierto y que `excluido` se cuele como completo.
- **Rule:** E04 nunca escribe `trip_verdicts` ni ejecuta `evaluateTripVerdict`. `verdict` se copia al calcular la pieza desde la fila guardada; `null` cuenta como «sin veredicto». `incompleto`, `null` o `excluido` hacen el tramo `incompleto` (con motivos por viaje) sin descartar sus kilómetros; un tramo se congela cuando todos sus viajes tienen `trip_verdicts.frozen_at IS NOT NULL` y no hay cola pendiente, o sin viajes cuando vence `verdict_reconciliation_hours` desde `closed_at`. Se propone un trigger SQL de solo encolado sobre `trip_verdicts`; no se cambia la regla, el umbral ni la ventana de 72 horas de E05.
- **Why:** `AD-6`, `E04-REQ-46`..`55`, `INV-9`; una sola verdad de completitud evita que el mapa y el consumo discrepen.
- Cumple `E04-REQ-46`..`55`, `INV-9`; no cambia E05.

### AD-49 — El cálculo vive en `@geokontrol/fuel` y corre en `apps/api`; el worker solo programa por costura interna de E04

- **Binds:** procesos, worker, OSRM, `AD-11`, `INV-11`
- **Prevents:** que el worker llame OSRM sin cliente configurado, que haya dos implementaciones del cálculo —una en api y otra en worker—, que se toque el contrato interno de E02 (`start-by-unit`) para una necesidad de E04 y que se cree un estado de trabajos en memoria.
- **Rule:** `@geokontrol/fuel` (workspace nuevo, sin dependencias externas) contiene la geometría y matemática puras: selección de piezas, `classifyPreferred`/`haversineMeters`, corte interpolado, huecos, reparto en restos mayores, conversión `l100kmToKmPerL`, consumo y desviación; recibe un adaptador de ruta. `apps/api` —único proceso con `osrmClient`— ejecuta `recalculateSegment` y el congelamiento bajo un advisory lock de sesión de PostgreSQL (`FUEL_RECONCILE_SERVER_LOCK_KEY`) y presupuestos acotados (`AD-56`); el `worker` corre `fuel-reconcile` cada 5 min bajo advisory lock local y llama a `POST /api/v1/internal/fuel/reconcile` con `X-Internal-Token` (contrato interno nuevo de E04, no el de E02). El estado de la cola y de los trabajos vive en la base (`AD-11`); un fallo de API o un timeout del cliente deja la cola para el siguiente ciclo y el lock del servidor evita solapes.
- **Why:** `AD-11` prohíbe memoria compartida y `AD-34`/`INV-11` dejan OSRM en `apps/api`; reutilizar la costura interna con token ya probada en E02/E05 evita exponer OSRM por red o duplicar el cliente.
- Cumple `AD-11`, `INV-11`; no cambia el contrato interno de E02.

### AD-50 — La reconciliación se dispara por señales concretas, se coalesce en base y no recalcula de más

- **Binds:** reconciliación, rendimiento, E05, operación
- **Prevents:** recalcular todos los tramos en cada barrido, recalcular tramos congelados, repetir llamadas OSRM al mismo hueco, perder un recálculo si el worker se reinicia, y bloquear transacciones mientras OSRM responde.
- **Rule:** la cola `fuel_segment_recalc_requests` tiene una fila por tramo (`ON CONFLICT` coalesce); se encola por captura/corrección afectada, por `enqueueFuelRecalcForPoint` en puntos atrasados aceptados y por el trigger de cambio de veredicto; solo tramos cerrados con `frozen_at IS NULL`. `apps/api` toma lotes de hasta 50 solicitudes vencidas no dead-letter con presupuesto de 6 s bajo lock de servidor (`AD-56`), recalcula sin mantener transacción abierta durante OSRM, cachea huecos en `fuel_gap_estimates` versionada por ruteo (`AD-57`), omite congelados y reprograma solo fallos transitorios de OSRM con espera creciente (15/30/60 min) hasta dead-letter al cuarto fallo consecutivo; una solicitud dead-letter no bloquea el congelamiento y un reintento con la misma comparación no agrega versión. El tramo abierto solo actualiza litros/costo al capturar parciales; el cierre y la corrección de campos disparan el cálculo de tramos cerrados con presupuesto síncrono y respaldo en cola. El congelamiento se evalúa después de drenar la cola (o al agotarse el presupuesto).
- **Why:** con 20-40 unidades y la ventana de 72 h, recalcular solo lo sucio y cachear lo estable sostiene el costo; `AD-11` pide estado en base y E02/E05 ya separan lectura de OSRM de la escritura.
- Cumple `E04-REQ-53`..`55`; no duplica la lógica de reconciliación de E05 (solo lee su veredicto y usa su ventana).

### AD-51 — La foto del comprobante se guarda en PostgreSQL y se sirve solo por la API autenticada

- **Binds:** captura, foto, proxy, operación, seguridad
- **Prevents:** agregar un servicio/volumen de archivos por instalación (`AD-7`), exponer una URL pública sin sesión, confiar en el `Content-Type` del navegador, guardar binarios en la tabla de cargas y perder la foto al respaldar solo la base.
- **Rule:** `fuel_load_photos` guarda `content BYTEA` con `media_type` en `image/jpeg`, `image/png`, `image/webp`, `byte_size <= 5 242 880`, `sha256` y una fila por carga; la API valida firma mágica y tamaño con un parser de contenido propio de Fastify (sin dependencia nueva). `PUT/GET/DELETE /api/v1/fuel/loads/:id/photo`: subida y baja solo `supervisor`, lectura `supervisor`/`dueno`; respuesta binaria con `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, `Content-Disposition: inline`. Caddy ya sirve `/api/*` por reverse proxy con TLS y cookie; no hay archivo estático ni ruta pública. Cada alta/reemplazo/baja deja revisión en `fuel_load_revisions`; retención mientras viva la carga, sin purga automática en E04.
- **Why:** a 20-40 unidades las cargas son pocas y el respaldo de PostgreSQL ya existe; un servicio de objetos nuevo violaría la simplicidad de `AD-7` y añadiría una credencial que rotar.
- Cumple `E04-REQ-16`, `INV-15` (misma base/despliegue); no toca `telemetry_points`.

### AD-52 — La referencia por unidad vive en `units` en L/100 km y se administra por API propia con auditoría

- **Binds:** referencia, administración, E09, E02, `OKR-2`
- **Prevents:** guardar km/L como verdad canónica, editar la referencia desde una ruta operativa o por roles no autorizados, cambiar las lecturas de E02/E09, perder el autor/hora del cambio y dejar que un cambio de referencia reescriba comparaciones pasadas.
- **Rule:** `units.fuel_reference_l100km NUMERIC(5,2) NULL` con `CHECK` `0.01..100.00` (`NULL` = sin referencia) y par de auditoría `fuel_reference_updated_by/at`; la migración de E04 la agrega sin tocar las columnas que leen E02/E09. `GET /api/v1/admin/combustible/referencias` y `PUT /api/v1/admin/combustible/unidades/:id/referencia` exigen `administrador`, validan rango/decimales y escriben valor, auditoría propia y `updated_by/at` genéricos. `GET /dispatch/catalogs` no cambia; la consola de administración lee el recurso propio de E04. Las comparaciones guardan su propia copia de la referencia; un cambio aplica solo a comparaciones nuevas.
- **Why:** `E04-OQ-05` y `OQ-11`; `AD-25` permite columnas nullable agregadas sin cambiar lo que lee el despacho, y `E04-REQ-66` exige conservar la referencia por comparación.
- Cumple `E04-REQ-58`..`62`, `66`; no cambia E02/E09.

### AD-53 — La comparación se versiona por tramo, el km/L se convierte una vez y el promedio de flota es contexto ponderado

- **Binds:** comparación, vistas, E06, `INV-9`, `OKR-2`
- **Prevents:** recalcular la comparación vieja con la referencia nueva, convertir L/100 km a km/L en varios lugares con redondeos distintos, usar el promedio de flota como la vara de la unidad, incluir incompletos en el promedio y mostrar una unidad sin referencia como comparable.
- **Rule:** cada evaluación de un tramo cerrado inserta una fila nueva en `fuel_segment_comparisons` (`version`, `is_current`) con `reference_l100km` copiada, `consumption_l100km` (4 dec.), `deviation_pct` (solo si completa y con referencia), `is_complete` y motivos; las anteriores quedan con su referencia. Un reintento `ruteo_no_disponible` que produce exactamente la misma comparación vigente no inserta versión nueva (`AD-57`). El consumo se calcula en L/100 km; `consumptionKmPerL` y `referenceKmPerL` salen de un solo helper `l100kmToKmPerL` en el backend (la UI no convierte). Sin referencia: `is_complete=false`, motivo `sin_referencia` y `hasReference=false`. El promedio de flota se calcula al leer `overview` sobre tramos cerrados `completeness='completo'` y `distance_m>0` con `Σ liters / Σ km * 100` y la ventana acotada de `AD-58`; es un campo `fleet` de contexto, excluye los incompletos y los devuelve en `incompleteSegments[]` aparte.
- **Why:** `E04-REQ-63`..`72` y `INV-9`; E06 necesita comparaciones históricas estables y la unidad se juzga contra su propia referencia, no contra la flota.
- Cumple `E04-REQ-63`..`72`, `INV-9`; deja a E06 el informe mensual.

### AD-54 — Las cantidades decimales viajan como cadenas con escala fija y la base calcula con `NUMERIC`

- **Binds:** API, DTOs, web, contratos compartidos
- **Prevents:** que `42.50` o `1062.50` crucen JavaScript como binario flotante y se redondeen distinto entre la UI, la API y PostgreSQL, y que dos constructores acepten escalas distintas.
- **Rule:** en `packages/core` los campos `liters`, `costMxn`, `referenceL100km`, `deviationPct` son `DecimalString` (regex de decimal con dos decimales fijos en respuesta; hasta dos en entrada), y `consumptionL100km`, `consumptionKmPerL`, `shareRatio` cadenas con la escala declarada (4 y 8 decimales). La API valida con Zod, normaliza a la escala de la base y pasa el string a PostgreSQL `NUMERIC`; las sumas, restas y repartos se hacen en SQL `NUMERIC` o en centésimas enteras en `@geokontrol/fuel`; la UI solo formatea, no convierte unidades.
- **Why:** la espina exige «dinero en decimal exacto, nunca coma flotante» y «combustible en litros con dos decimales»; el contrato debe fijar la representación para que tres capas no discrepen.
- Cumple la convención de dinero y litros de la espina; sin dependencias nuevas.

### AD-55 — Las unidades para filtros históricos salen de un listado propio de E04

- **Binds:** filtros, UI de E04, E02, E09
- **Prevents:** depender de `overview` con filtros para armar el selector de unidades, no poder elegir una unidad inactiva en un filtro histórico y tocar `GET /api/v1/dispatch/catalogs` o `GET /api/v1/admin/catalogos` para exponer inactivas a `supervisor`/`dueño`.
- **Rule:** `GET /api/v1/fuel/units` (`supervisor`, `dueño`) devuelve todas las unidades con `id`, `code`, `plate`, `isActive`, activas primero y luego por `code`, leyendo solo `units(id, code, plate, is_active)`. El selector `Unidad` de `Tramos`, `Cargas` y `Vista global` usa ese listado y puede filtrar el histórico de una inactiva en solo lectura; la captura sigue usando `GET /api/v1/dispatch/catalogs` (solo activas) y una inactiva no se reactiva. `overview` conserva sus filtros y su respuesta; E02/E09 no cambian.
- **Why:** decisión de arquitectura del 2026-12-15 para cerrar el hueco reportado por UX sin acoplar el catálogo de filtros al cálculo de `overview` ni ampliar contratos de E02/E09.
- Cumple `E04-REQ-56`, `E04-REQ-57`; no cambia el contrato de E02/E09.

### AD-56 — La reconciliación es single-flight en el servidor y acota su presupuesto; lo que no alcanza queda en cola

- **Binds:** reconciliación, worker, captura/corrección, rendimiento, `AD-11`, `AD-49`, `AD-50`
- **Prevents:** que dos ciclos de `fuel-reconcile` se solapen cuando el cliente del worker corta a los 10 s, que la API siga procesando 50 tramos sin cota tras un timeout, que un segundo proceso `api` ignore el lock local del worker y que captura/corrección quede colgada esperando OSRM con varios viajes.
- **Rule:** la autoridad de exclusión es un advisory lock de sesión de PostgreSQL del servidor (`pg_try_advisory_lock(FUEL_RECONCILE_SERVER_LOCK_KEY = 20261220)` sobre una conexión dedicada), tomado por `POST /api/v1/internal/fuel/reconcile` y por el intento síncrono de captura/corrección, y liberado en `finally` (o por PostgreSQL al cerrar la conexión si el proceso muere). El lock del worker (`FUEL_RECONCILE_ADVISORY_LOCK_KEY`) sigue como atajo local, no como autoridad. Si el lock del servidor está ocupado, el endpoint interno responde `200` con `{ recalculated: 0, retried: 0, frozen: 0, failed: 0 }` sin tocar cola ni congelar. El lote interno tiene presupuesto `FUEL_RECONCILE_RUN_BUDGET_MS = 6000` ms contados desde que obtiene el lock; se comprueba antes de cada tramo y antes de cada hueco OSRM, cuyo timeout efectivo es el menor entre `OSRM_TIMEOUT_MS` y el restante. Si el presupuesto vence antes de escribir un tramo, ese tramo se abandona sin escribir piezas, comparación ni borrar su solicitud; las solicitudes no procesadas quedan intactas para el siguiente ciclo. Si la llamada traía `segmentIds` explícitos sin fila de cola y el presupuesto impide procesarlos, los restantes se encolan con `reason = 'reintento_osrm'`, `attempts = 0`, `next_attempt_at = now()` para no perderlos. El congelamiento se ejecuta aunque el presupuesto de recálculo se haya agotado (no usa OSRM). La captura/corrección intenta el recálculo síncrono con `FUEL_SYNC_RECALC_BUDGET_MS = 2000` ms y el mismo lock en modo `try`; si no obtiene el lock, vence el presupuesto o el tramo no termina antes del deadline, no escribe comparación parcial y hace `UPSERT` de la solicitud en `fuel_segment_recalc_requests` con `reason = 'carga' | 'correccion'`, `attempts = 0`, `next_attempt_at = now()`, y responde `FuelLoadDetail` igual que hoy. No se agrega trabajo asíncrono con lease/heartbeat, ni estado en memoria, ni cambia el cuerpo/respuesta de la costura interna, ni el contrato público de cargas, ni `start-by-unit` de E02.
- **Why:** `AD-11` exige estado en base y pocos procesos; un advisory lock de sesión es más simple y crash-safe que una tabla de lease con heartbeat, y el presupuesto de 6 s + un timeout OSRM de 3 s cabe bajo el timeout HTTP de 10 s del worker en el caso normal; si no cabe por una anomalía, el lock del servidor sigue impidiendo solapes y el trabajo termina acotado. La cola existente ya es el mecanismo asíncrono; basta con no bloquear la respuesta de captura/corrección.
- **Origen:** decisión de arquitectura del 2026-12-16 (H-12, H-14; acción 7 de la retro); ADR [`adr-reconciliacion-combustible-single-flight-y-presupuesto.md`](../../../../../docs/decisions/adr-reconciliacion-combustible-single-flight-y-presupuesto.md).
- Cumple `E04-REQ-22`, `E04-REQ-53`..`55` sin debilitar `INV-9`/`INV-15`; no cambia el contrato público de cargas ni el de E02/E05.

### AD-57 — La caché de huecos se versiona por ruteo y los fallos permanentes de OSRM terminan en dead-letter

- **Binds:** huecos, OSRM, reconciliación, congelamiento, `AD-13`, `AD-46`, `AD-48`, `AD-50`, `INV-9`
- **Prevents:** reutilizar distancias estimadas de un extracto o perfil OSRM anterior, reintentar `ruteo_no_disponible` para siempre, bloquear el congelamiento por una avería prolongada y acumular una versión de comparación en cada reintento idéntico.
- **Rule:** `OSRM_ROUTING_VERSION` (env de `apps/api`, default `v1`, administrada por el operador al reconstruir el extracto o cambiar el perfil MLD) identifica la versión de ruteo. `fuel_segment_recalc_requests` y `fuel_gap_estimates` se leen/escriben con la versión vigente; `fuel_gap_estimates` la lleva como columna `routing_version` en su clave primaria `(routing_version, from_point_id, from_origin_time, to_point_id, to_origin_time)`. Las filas de otra versión se ignoran; tras cambiar la versión, el siguiente recálculo de un hueco vuelve a consultar OSRM. No se reescriben tramos congelados ni se recalcula toda la historia solo por cambiar la versión. `ruteo_no_disponible` sigue sin cachearse y reintenta con espera 15/30/60 min (`attempts`), hasta `FUEL_GAP_MAX_ATTEMPTS = 4` fallos consecutivos (fallo inicial + tres reintentos); en el cuarto se marca la solicitud como terminal `dead_lettered_at = now()`, `terminal_reason = 'ruteo_no_disponible'`, `attempts = 4` y se emite un log estructurado `fuel_reconcile_dead_letter`; no se vuelve a seleccionar mientras siga dead-letter. El tramo queda `incompleto` con `hueco_sin_estimar` y sus `unestimated_gaps` con `ruteo_no_disponible` (`INV-9`), sin campo nuevo en los DTO públicos. El congelamiento considera pendiente solo una solicitud con `dead_lettered_at IS NULL`, de modo que una solicitud dead-letter no bloquea el congelamiento; la fila dead-letter se conserva como evidencia operativa. Mientras se reintenta, si la comparación calculada es idéntica a la vigente (misma completitud, motivos, referencia, consumo y desviación), no se inserta una versión nueva de `fuel_segment_comparisons`; solo se actualiza la cola. Recuperación: una señal nueva (captura/corrección, punto atrasado o cambio de veredicto) antes de congelar limpia `dead_lettered_at`/`terminal_reason`, reinicia `attempts` y vuelve a encolar; tras corregir OSRM o cambiar la versión, el runbook operativo reencola las solicitudes dead-letter no congeladas con un `UPDATE` documentado (`UPDATE fuel_segment_recalc_requests SET dead_lettered_at = NULL, terminal_reason = NULL, attempts = 0, reason = 'reintento_osrm', requested_at = now(), next_attempt_at = now(), last_error = NULL WHERE dead_lettered_at IS NOT NULL` restringido a tramos `frozen_at IS NULL`). Un tramo ya congelado no se reabre. La migración nueva y reversible la construye el ticket de H-13 y se describe en [Data schema and migrations](#data-schema-and-migrations).
- **Why:** el extracto se reconstruye mensualmente (`AD-13`) y el perfil puede cambiar; una clave sin versión mezcla distancias de mundos distintos y un retry sin tope deja un hueco bloqueando el congelamiento durante una avería. Versionar en la clave evita un borrado coordinado y deja auditables las filas viejas; el dead-letter acota el daño y el congelamiento conserva la marca de incompleto.
- **Origen:** decisión de arquitectura del 2026-12-16 (H-13; acción 8 de la retro); ADR [`adr-cache-osrm-versionada-y-dead-letter-de-combustible.md`](../../../../../docs/decisions/adr-cache-osrm-versionada-y-dead-letter-de-combustible.md).
- Cumple `E04-REQ-47`..`55`, `INV-9` e `INV-11`; no toca la regla de celdas/huecos de E05 ni rellena con ruta planeada.

### AD-58 — La vista global acota su ventana y las lecturas de combustible usan una instantánea consistente

- **Binds:** vista global, detalle de tramo, recálculo, E06, `INV-9`, `INV-15`, `AD-53`
- **Prevents:** cargar todo el histórico de tramos y comparaciones en memoria, devolver totales que no cuadran entre unidades/tramos/comparaciones por leer tres consultas fuera de una instantánea, mezclar cabecera/cargas/viajes/comparación de versiones distintas en el detalle y consultar telemetría una vez por viaje.
- **Rule:** `GET /api/v1/fuel/overview` calcula una ventana efectiva en `APP_TIMEZONE`: sin `from`/`to` son los últimos 30 días calendario locales (`from = hoy − 29`, `to = hoy`); con ambos, exige `from <= to` y una ventana inclusiva máxima de 366 días calendario; con solo uno o con exceso responde `400 VALIDATION_ERROR` con `fields.from`/`fields.to`. `filters.from`/`filters.to` devuelven el rango efectivo; el DTO `FleetFuelSummary` no cambia y `E06` lee las tablas directamente para periodos largos. La lectura de `overview` se ejecuta en una transacción `REPEATABLE READ READ ONLY` de una sola conexión que lee unidades y tramos cerrados con su comparación vigente (consulta única o varias dentro de la misma instantánea) y calcula en `@geokontrol/fuel` sin cambiar fórmulas. `GET /api/v1/fuel/segments/:id` lee cabecera, cargas, piezas y comparación vigente en una transacción `REPEATABLE READ READ ONLY` de una sola conexión, conservando `FuelSegmentDetail`. El recálculo de un tramo lee la telemetría de todos sus viajes candidatos en una consulta agrupada/por ventana común (misma ventana de 90 s y primeros 20 puntos posteriores para viajes abiertos) y agrupa en memoria antes de la lógica pura, de modo que distancias y cortes no cambian.
- **Why:** decisión de producto del dueño del 2026-12-16: últimos 30 días por defecto y tope 366 días (coherente con el default de UX y con que el histórico multi-periodo pertenece a E06), sin paginar el DTO. La instantánea `REPEATABLE READ READ ONLY` resuelve la coherencia sin duplicar en SQL la aritmética decimal de `@geokontrol/fuel`, y agrupar la telemetría elimina una consulta por viaje sin tocar el cálculo.
- **Origen:** decisión de arquitectura y producto del 2026-12-16 (H-15, H-18; acción 10 de la retro); ADR [`adr-overview-combustible-ventana-acotada-y-lectura-consistente.md`](../../../../../docs/decisions/adr-overview-combustible-ventana-acotada-y-lectura-consistente.md).
- Cumple `E04-REQ-69`..`72`, `INV-9`, `INV-15`; no cambia el DTO ni los filtros por fecha local.

## Stack

E04 no agrega dependencias externas ni servicios. Agrega un paquete workspace y una ruta de contenido binario sin biblioteca de multipart.

| Name | Version | Nota |
|---|---|---|
| PostgreSQL | 18.x (ya fijado) | Nuevas tablas `NUMERIC`, `BYTEA`, `JSONB`, `uuidv7()`, triggers PL/pgSQL; sin PostGIS ni extensión nueva (`AD-3`, `AD-10`). |
| `@geokontrol/fuel` | workspace nuevo | Matemática pura de piezas, distancia, corte, huecos, reparto y conversión. Depende de `@geokontrol/core` y `@geokontrol/telemetry`; sin OSRM dentro. |
| Fastify | 5.x (ya fijado) | Parser de contenido propio para `image/jpeg|png|webp` con `bodyLimit` por ruta; no se agrega `@fastify/multipart`. |
| Zod | 4.x (ya fijado) | Schemas de captura, corrección, filtros, DTOs decimales, referencia y reconciliación. |
| `apps/api` | ya existente | Único proceso con `osrmClient` (`OSRM_BASE_URL`) y `internalApiToken`; hospeda `fuelRoutes` y `admin/fuel-reference-routes`. |
| `apps/worker` | ya existente | Nuevo trabajo `fuel-reconcile` cada 5 min bajo advisory lock; usa `API_BASE_URL` e `INTERNAL_API_TOKEN` ya presentes en el compose. No recibe OSRM. |
| Caddy | ya existente | Sin cambios de `Caddyfile`: `/api/v1/fuel/*` y `/api/v1/admin/combustible/*` van por `/api/*`; `/api/v1/internal/*` ya responde 404. |
| Vitest | 4.x (ya fijado) | Doble de `Pool` + suite de integración con `TEST_DATABASE_URL` y adaptador OSRM falso. |

Variables de entorno: `OSRM_ROUTING_VERSION` es nueva y opcional (por defecto `v1`; el operador la actualiza al reconstruir el extracto o cambiar el perfil de ruteo, `AD-57`). Se reutilizan `OSRM_BASE_URL`, `OSRM_TIMEOUT_MS`, `INTERNAL_API_TOKEN`, `API_BASE_URL`, `APP_TIMEZONE`. El tope de foto (`5 242 880` bytes) y los tipos son constantes de contrato en `@geokontrol/core`; los presupuestos de reconciliación (`FUEL_RECONCILE_RUN_BUDGET_MS = 6000`, `FUEL_SYNC_RECALC_BUDGET_MS = 2000`), tope de intentos (`FUEL_GAP_MAX_ATTEMPTS = 4`) y ventana de `overview` (`30`/`366` días) son constantes de contrato en `@geokontrol/core` y `contract.yaml`. Si se necesita cambiar sin recompilar, puede promoverse a variable de entorno en una historia posterior, sin migración.

## Spine impact and deferred

### Enmiendas aplicadas a `arch-spine-geokontrol.md` (2026-12-15)

Las enmiendas que el PRD de E04 pide expresamente y las que la costura nueva exige quedaron aplicadas en la espina el 2026-12-15 (versionado propio de este diseño: 1.1.0; las de endurecimiento del 2026-12-16 se listan abajo y llevan el diseño a 1.2.0):

1. **`AD-6` — Binds:** se sumó `E04`: `Binds: E04, E05, E06, E08`. La regla del veredicto y su ventana de 72 h **no cambian**; E04 lo lee como puerta (`AD-48`) y lo enlaza en `E04-REQ-46`. El radar de acoplamientos también nombra a E04 como consumidor del veredicto.
2. **Contract Index, fila «Veredicto de continuidad por viaje (completo, incompleto, excluido)»:** `Owning epic` es `E04, E05, E06` y la ruta canónica remite al diseño de E05 (AD-6) y a este diseño/contrato, con «E04 lo lee sin recalcular (AD-48)».
3. **Contract Index / `AD-25` — catálogo de unidades:** registra que `units` suma `fuel_reference_l100km NUMERIC(5,2) NULL CHECK 0.01..100.00` y `fuel_reference_updated_by/at` (migración `202612150001`; `NULL` = sin referencia), que E04 lo administra por API propia (`GET/PUT /api/v1/admin/combustible/...`) para el `administrador`, y que E02/E09 conservan sin cambio las columnas que ya leen.
4. **Contract Index, filas nuevas:**
   - «Cargas, tramos y atribución de combustible» — dueño `E04`; consumidores `E06` (informe mensual) y `E08` (ficha del viaje); ruta canónica: este documento y [contract.yaml](contract.yaml) (`AD-42`..`AD-58`).
   - «Foto de comprobante de combustible» — dueño `E04`; almacenamiento en PostgreSQL y lectura autenticada por `/api/v1/fuel/loads/:id/photo` (`AD-51`).
   - «Rendimiento de referencia por unidad» — dueño `E04` sobre `units` con administración `administrador` (`AD-52`).
5. **`AD-11` / `AD-13` — nota de proceso:** `apps/api` sigue siendo el único proceso con el cliente OSRM; para E04 el worker dispara el recálculo por `POST /api/v1/internal/fuel/reconcile` con `X-Internal-Token`, sin estado en memoria y sin cambiar el contrato interno `start-by-unit` de E02 (`AD-49`).
6. **Sin conflicto con `AD-1`..`AD-41`.** No se debilita ningún invariante ni decisión heredada; no se toca `telemetry_points` (`INV-17`) ni se agrega columna de empresa (`AD-1`).

### Enmiendas aplicadas a `arch-spine-geokontrol.md` (2026-12-16)

Con motivo de `AD-56`..`AD-58` (diseño 1.2.0):

1. **`AD-11` — nota de proceso:** se añade que la reconciliación de combustible es single-flight con advisory lock de sesión de PostgreSQL y presupuestos acotados en `apps/api`; captura/corrección que no alcanza queda en `fuel_segment_recalc_requests` y el contrato interno de E04 no cambia.
2. **`AD-13` — nota de proceso:** se registra que `fuel_gap_estimates` se versiona con `OSRM_ROUTING_VERSION` (actualizada al reconstruir extracto o perfil) y que `ruteo_no_disponible` termina en dead-letter tras el cuarto fallo sin bloquear el congelamiento.
3. **Contract Index, fila «Cargas, tramos y atribución de combustible»:** referencia a `AD-42`..`AD-58` y a las decisiones de endurecimiento 2026-12-16.

### Cambios que deben reflejarse fuera de este diseño

- **Contrato de E02 (`reserved_for_other_epics`):** la nota obsoleta que decía «Captura de litros, costo y odómetro sobre la parada de tipo gasolinera; eventual tiempo de servicio por gasolinera» se corrigió el 2026-12-15 en `contract.yaml` de E02, alineada con `E04-OQ-02` (sin odómetro) y `E04-OQ-04` (captura independiente del viaje). El contrato de E02 **no cambia en código, esquema ni comportamiento**.
- **UX (`EXPERIENCE.md`):** las decisiones de UX del 2026-12-15 ya cerraron la conducta de filtros con inactivas, `correctedByName`, `tripNumber`, firmeza del tramo y coherencia de textos; el hueco de contrato de unidades inactivas se resuelve con `GET /api/v1/fuel/units` (`AD-55`) sin ampliar los DTOs opcionales.
- **Sofía / historia 4.4:** debe realinear la historia 4.4 para consumir `GET /api/v1/fuel/units` como origen del selector `Unidad` de `Tramos`, `Cargas` y `Vista global` (activas e inactivas, activas primero, etiqueta `· inactiva`), manteniendo la captura sobre activas del catálogo de despacho y sin cambiar los DTOs opcionales.
- **Sofía / UX y los tres tickets de backlog de endurecimiento (2026-12-16):** Sofía refina los tickets `story-endurecer-reconciliacion-de-combustible-frente-a-timeout`, `story-versionar-cache-osrm-y-limitar-reintentos-de-combustible` y `story-endurecer-vista-global-y-detalle-de-tramo-de-combustible` con `AD-56`..`AD-58` (ver el reporte de arquitectura y `contract.yaml` v1.2.0); UX/Sofía deben ajustar `Vista global` para que «Limpiar filtros» vuelva a los últimos 30 días en lugar de prometer histórico completo (`AD-58`, `OQ-UX-E04-01`). No se editaron historias, tickets ni UX en esta pasada.
- **E06 / E08:** E06 lee `fuel_segments`, `fuel_segment_trips`, `fuel_segment_comparisons` y `trip_verdicts`; E08 lee `GET /api/v1/fuel/trips/:id/attribution` o `fuel_segment_trips`. Ninguna de las dos recalcula reparto ni veredicto.

### Diferido a `bmad-build`

- Nombres exactos de funciones/archivos dentro de `packages/fuel`, `apps/api/src/fuel/` y `apps/api/src/admin/fuel-reference-routes.ts`; la estructura de `apps/web/src/pages/combustible/`.
- Textos de píldoras/motivos, agrupación visual de la vista global y estados vacíos; la paleta vive en `DESIGN.md`.
- Estrategia exacta de pruebas por endpoint (doble en memoria o integración con `TEST_DATABASE_URL`), siguiendo E01/E02/E05.
- Ajuste del `pretest` de `apps/api` para compilar también `@geokontrol/fuel` y el nuevo paquete en `pnpm -r build` (el workspace `packages/*` ya lo incluye).
- Detalle de implementación del parser binario de Fastify y de la validación de firma mágica de imágenes (sin dependencias de imagen).
- Opcional: límite de cuerpo en Caddy si se quiere cortar la subida en el proxy antes de Fastify; la API ya lo garantiza.

### Diferido a otras épicas

- **E06:** informe mensual, comparación multi-periodo y banda de `KR-2.1`.
- **E08:** vista completa planeado contra real y presentación de la atribución en la ficha del viaje.
- **E03:** app del operador; no captura combustible.
- **E07:** dispositivos; nada de E04.
- **E09:** sigue administrando el catálogo; el campo de referencia se administra por la API propia de E04, sin cambiar las rutas existentes.

### Verificación contra el repositorio (qué existe y qué nace aquí)

- **Existe hoy:** migraciones hasta `202612140001_telemetry_settings_audit.sql`; tablas `units`, `users`, `trips`, `trip_stops`, `trip_verdicts`, `telemetry_points`, `company_settings`, `fuel_stations`; índices `trips_unit_started_idx` y `telemetry_points_unit_time_idx`; `osrmClient.route`; `classifyPreferred`, `isPreferred`, `haversineMeters`, `loadTrackingSettings`, `recalculateVerdictsForPoint`, `freezeDueVerdicts`; rutas E02 `POST /api/v1/dispatch/trips` y E05 `POST /api/v1/dispatch/trips/:id/close`; bloqueo `/api/v1/internal/*` en Caddy; `API_BASE_URL` e `INTERNAL_API_TOKEN` en el worker; `ERROR_CODES` con los códigos reutilizados.
- **Nace en E04 por las migraciones propuestas:** `fuel_loads`, `fuel_load_revisions`, `fuel_load_photos`, `fuel_segments`, `fuel_segment_trips`, `fuel_segment_comparisons`, `fuel_segment_recalc_requests`, `fuel_gap_estimates`, columnas de auditoría/referencia en `units` y trigger `trip_verdicts_fuel_enqueue`.
- **Nace en E04 por implementación (no por migración):** rutas `/api/v1/fuel/*`, `/api/v1/admin/combustible/*`, `POST /api/v1/internal/fuel/reconcile`; códigos nuevos listados en el contrato; paquete `@geokontrol/fuel`; ruta `/combustible` y campo de referencia en la pestaña de unidades; trabajo `fuel-reconcile` en el worker.

## Open questions

Ninguna bloquea el arranque: el PRD de épica v1.3.0 cerró `E04-OQ-01`..`07` y `OQ-11`. Estos son supuestos de diseño derivados de esos cierres; si el dueño los cambia, el impacto está acotado.

| # | Supuesto de diseño | Qué cambia si se firma otro |
|---|---|---|
| A-E04-1 | **Hueco = racha de celdas de 10 min sin punto preferido válido**, con punto real antes y después; la cuerda entre extremos se reemplaza por la estimación OSRM (no se suma dos veces). | Cambiar la definición a un umbral de minutos entre puntos o incluir la cuerda como observada altera solo `detectGaps`/`tripDistance` en `@geokontrol/fuel` y las pruebas; no cambia tablas ni rutas. |
| A-E04-8 | **Reconciliación y dead-letter (2026-12-16):** single-flight con advisory lock de sesión del servidor, presupuesto interno de 6 s, presupuesto síncrono de 2 s con respaldo en cola, y dead-letter al cuarto fallo consecutivo de OSRM (15/30/60). | Si se necesitara trabajo asíncrono con lease/heartbeat o reanudación fina, se cambiaría `reconcileFuel`/`recalculateSegments` y el estado de la cola sin tocar los DTO públicos; si el tope de intentos o presupuestos cambian, son constantes de `@geokontrol/core` y `contract.yaml` (el tope de intentos y dead-letter requieren migración). |
| A-E04-2 | **Viaje con veredicto `excluido`:** se incluyen sus km en el tramo y el tramo queda `incompleto` con motivo `viaje_excluido` para no presentarlo como completo (`INV-9`). | Si el dueño prefiere descartar los viajes excluidos del reparto, cambia la selección en `recalculateSegment` y el motivo; no cambia el esquema. |
| A-E04-3 | **Promedio de flota:** incluye tramos cerrados con telemetría completa (`completeness='completo'`) aunque la unidad no tenga referencia; la falta de referencia solo vuelve incompleta la comparación propia. | Si se exige referencia también para el promedio, el filtro de `overview` suma `comparison.complete=true`; sigue sin migración. |
| A-E04-4 | **Corrección y tramos congelados:** una corrección de campos que afectaría un tramo congelado se rechaza con `409 FUEL_SEGMENT_FROZEN`; nota y foto pueden cambiarse siempre con revisión. | Si se permite corregir cargas antiguas congeladas, habría que decidir si se reabre el tramo (rompe `E04-REQ-55`) o si se versiona un tramo histórico nuevo; requiere decisión de producto antes de tocar la regla. |
| A-E04-5 | **Foto:** bytea en PostgreSQL, máximo 5 MiB, tipos JPEG/PNG/WebP, retención mientras viva la carga, sin purga automática. | Si se necesita mayor tamaño u otro tipo, cambian dos `CHECK` y la constante de contrato; si se requiere almacenamiento externo, se reabre `AD-51`/`AD-7`. |
| A-E04-6 | **Formato decimal en API:** cantidades exactas como cadenas decimales con escala fija. | Si la web prefiere números JSON, el cambio se limita a los schemas de `packages/core` y al serializador; la base sigue en `NUMERIC`. |
| A-E04-7 | **Vista global de E04:** `overview` muestra el último tramo cerrado por unidad y el promedio de flota sobre los cerrados de la ventana efectiva; sin filtros son los últimos 30 días locales y con `from`/`to` el máximo es 366 días calendario (decisión del dueño 2026-12-16, `AD-58`). El cálculo mensual, multi-periodo y la banda siguen siendo de E06 (`E04-OQ-07`). | Si el dueño quisiera otro default o tope, cambian solo `fuel_overview_default_days`/`fuel_overview_max_days` y la validación del endpoint; el DTO no cambia. Si pidiera histórico completo sin tope, se reabriría `AD-58` y haría falta agregación SQL y/o paginación (opción descartada en la decisión del 2026-12-16). |
