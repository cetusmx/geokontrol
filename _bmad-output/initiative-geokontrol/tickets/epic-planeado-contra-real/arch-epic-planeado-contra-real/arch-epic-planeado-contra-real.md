---
title: "E08: Planeado contra real — Diseño Técnico de Épica"
template: arch-epic
label: "Epic Technical Design"
version: 1.0.0
category: delivery
status: final
created: "2026-12-17"
updated: "2026-12-17"
sources:
  - "_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/epic-planeado-contra-real.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/prd-epic-planeado-contra-real/prd-epic-planeado-contra-real.md (v1.0.0, 69 requisitos)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/ux-epic-planeado-contra-real/ux-epic-planeado-contra-real.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/ux-epic-planeado-contra-real/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/ux-epic-planeado-contra-real/mockups/analisis-1.html"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml"
  - "apps/api/src (app.ts, db.ts, dispatch/trips.ts, telemetry/routes.ts, telemetry/trip-track.ts, fuel/routes.ts, fuel/segments.ts, auth/plugin.ts)"
  - "apps/worker/src (index.ts, fuel-reconcile-client.ts, jobs/)"
  - "packages/core/src (schemas.ts, fuel.ts, errors.ts, roles.ts)"
  - "packages/telemetry/src (geo.ts, preference.ts, verdict.ts, closing.ts, geofences/corredor.ts, geofences/paradas.ts, geofences/compartido.ts)"
  - "packages/fuel/src (attribution.ts, segments.ts, index.ts)"
  - "apps/web/src/App.tsx, components/RoleShell.tsx"
  - "infra/migrations/202612090003_dispatch_trips.sql, 202612110004_telemetry_geofences_alerts.sql, 202612110010_trip_verdicts.sql, 202612150004_fuel_segments.sql, 202612160002_fuel_reconciliation_cache_dead_letter.sql"
  - "docs/decisions/adr-resumen-materializado-planeado-contra-real-y-congelamiento-por-componentes.md"
---

# E08: Planeado contra real — Diseño Técnico de Épica

## Table of Contents

- [Context and inherited spine](#context-and-inherited-spine) — alcance, bandas, invariantes, decisiones heredadas y huecos UX
- [Codebase grounding](#codebase-grounding) — módulos reales, datos existentes y huecos concretos
- [Story seam contracts](#story-seam-contracts) — `/api/v1/analysis/*`, DTOs, errores, roles y costuras internas
- [Data schema and migrations](#data-schema-and-migrations) — migración `202612170001`, tabla, triggers, índices y retención
- [Component and state flows](#component-and-state-flows) — generación, reconciliación, congelamiento, lectura y desvío
- [AI and probabilistic boundaries](#ai-and-probabilistic-boundaries) — no aplica
- [Requirement coverage 69/69](#requirement-coverage-6969) — matriz de requisitos e invariantes
- [Invariants and decisions](#invariants-and-decisions) — decisiones locales `AD-59` a `AD-69`
- [Stack](#stack) — sin dependencias externas nuevas; paquete workspace `@geokontrol/analysis`
- [Spine impact and deferred](#spine-impact-and-deferred) — enmiendas a la espina, PRD padre, contratos vecinos y diferidos
- [Open questions](#open-questions) — sin preguntas bloqueantes; supuestos adoptados y compuertas

## Context and inherited spine

- **Documentos rectores:** [Ticket de E08](../epic-planeado-contra-real.md) · [PRD de épica v1.0.0](../prd-epic-planeado-contra-real/prd-epic-planeado-contra-real.md) (final, 69 requisitos `E08-REQ-01`..`E08-REQ-69`) · [UX de épica](../ux-epic-planeado-contra-real/ux-epic-planeado-contra-real.md) · [EXPERIENCE de E08](../ux-epic-planeado-contra-real/EXPERIENCE.md) · [PRD de la iniciativa](../../../prd-geokontrol/prd-geokontrol.md) · [Espina de arquitectura](../../../arch-spine-geokontrol/arch-spine-geokontrol.md).
- **Contrato legible por máquina:** [contract.yaml](contract.yaml) (v1.0.0). Todos los errores usan el sobre único `{ code, message, fields? }` de `apps/api/src/app.ts`.
- **Capacidad cubierta:** comparación planeado contra real de un viaje en tiempo, desvío y combustible (`CAP-10`). **OKR que mueve:** `OKR-1 / KR-1.1` — banda `Good` ≤ 2 min, `Passable` ≤ 10 min, `Excellent` ≤ 30 s; la prueba es cronometrada sobre cinco viajes al azar y no se sustituye por una métrica de servidor. El diseño deja el sustrato de `Good` y `Excellent`: resumen materializado por viaje, API de lectura sin reproceso y una sola vista web.
- **Historias que el diseño debe sostener:** `E08-S1` ficha del viaje (tiempo, pedido, trayectoria y corredor); `E08-S2` combustible atribuido como reparto del tramo; `E08-S3` viajes no comparables, reconciliación y base materializada/API para `E06`. Ninguna historia se abre en esta pasada.
- **Invariantes vinculantes:** consumo como reparto (`INV-7`), métrica incompleta marcada (`INV-9`), ruta planeada intacta (`INV-10`), aislamiento por empresa (`INV-15`, cumplido por `AD-1`). Como lectura de datos escritos, también aplican fuente declarada (`INV-1`), hora por fuente (`INV-2`), el arribo como evidencia que no mueve el pedido (`INV-4`), cierre trazable (`INV-5`), puntos atrasados sin ruido (`INV-6`), ruteo solo por el backend (`INV-11`), ETA y alertas en el backend (`INV-13`), punto inmutable (`INV-17`) y retención de al menos tres años (`INV-20`).

**Decisiones de producto cerradas el 2026-12-17 (no se reabren):**

1. El detalle por pedido usa el arribo por geocerca de parada de `E05` y, cuando exista, la hora, el canal y la evidencia del evento de entrega de `E03`; `E03` no es requisito.
2. La compuerta de traza real es dura: `E08-S1` puede construirse, pero no pasa a `done` hasta que exista el fixture de una traza real completa capturada en la puerta Fase 1 de `E07` (puntos del localizador, eventos de geocerca y versión de ruta vigente) y la verificación de punta a punta sobre esa traza, además de los dobles. `E08` no se cierra sin esa captura.
3. Cualquier viaje pasado cerrado se consulta por unidad y fecha o por lista; ventana inicial de hoy−6 a hoy inclusive por `operational_date` en `America/Mexico_City`, ampliable hasta la retención de al menos tres años; incluye viajes de solo carga y marca cancelados/excluidos como no comparables con su motivo.
4. `dueño` y `supervisor` consultan la misma vista en solo lectura; `vendedor` y `administrador` no acceden; ningún rol edita ni recalcula desde la vista.
5. El sistema no mide tráfico: la diferencia de tiempo real contra planeado se rotula «diferencia esperada» y nunca «desvío»; el desvío es solo la salida geométrica sostenida del corredor con el ancho y la regla de histéresis de `E05` (`AD-10`, `AD-31`, `AD-35`).
6. El desglose de tiempos es total del viaje (`started_at` y `closed_at` contra salida y regreso planeados) y arribo por parada o pedido (`eta_at` contra arribo real); no separa traslado, servicio ni permanencia.
7. `E08` deja en el módulo `análisis` un resumen materializado por viaje con estado de congelamiento por componente y una API de consulta por viaje y por rango de fechas; `E06` lee y agrega periodos sin recalcular la comparación.

**Decisiones heredadas de la espina (solo lectura):**

- Una instalación por empresa (`AD-1`): sin columna de empresa; el límite es el despliegue.
- La unidad es el sujeto del dato operativo (`AD-2`): viaje, puntos, tramos y resumen se anclan a la unidad.
- Un solo motor de datos (`AD-3`): PostgreSQL 18, sin PostGIS ni extensión de series temporales; geometría en el backend (`AD-10`).
- El veredicto se guarda por viaje y se congela al vencer la ventana (`AD-6`): `E08` lo muestra y lo copia; no lo recalcula.
- API e ingesta en procesos separados (`AD-11`): el estado de los trabajos vive en la base; sin memoria compartida.
- Sesión opaca y cuatro roles web (`AD-14`): `dueño` y `supervisor` leen `Análisis`; `vendedor` y `administrador` quedan fuera. La enmienda del 2026-12-17 suma `E08` al alcance de lectura del `supervisor`.

**Huecos UX resueltos por este contrato (`GAP-E08-UX-01`..`GAP-E08-UX-10`):**

| Hueco | Resolución | Decisión |
|---|---|---|
| `GAP-E08-UX-01` contrato de resumen materializado y API de `análisis` | Tabla `analysis_trip_summaries`, estados `pendiente`/`en_calculo`/`listo`, `payload` con bloques y motivos `{code, scope, tripStopId?, orderId?, detail}`, tres lecturas (`trips`, `trips/:id`, `summaries`) | `AD-59`, `AD-62`, `AD-67`, `AD-68` |
| `GAP-E08-UX-02` lista de viajes | `AnalysisTripListItem` aplanado con `verdict`, `summaryStatus`, `isLoadOnly`, `nonComparable`, `nonComparableCode`, `nonComparableReason`, autor/fecha de exclusión, motivo de cancelación, `limit`/`cursor`/`nextCursor` y `counts` opcional | `AD-62`, `AD-68` |
| `GAP-E08-UX-03` cancelación, exclusión y cierre | `closeSource`, `closedByName`, `closeReason`, `closedAt`, `cancelledAt`, `cancelReason`, `excludedByName`, `excludedAt`, `exclusionReason` aplanados en lista y ficha | `AD-68` |
| `GAP-E08-UX-04` atribución de combustible extendida | Bloque `fuel` copiado de `E04` con `segmentCompleteness`, `segmentIncompleteReasons`, `segmentFrozenAt` por tramo y `status` explícito `con_atribucion`/`atribucion_en_calculo`/`tramo_abierto`/`sin_atribucion`; siempre `attributionKind = 'reparto_del_tramo'` | `AD-63` |
| `GAP-E08-UX-05` selector de unidades con inactivas | Se reutiliza `GET /api/v1/fuel/units` (`AD-55`), dueño `E04`, con roles `supervisor` y `dueno`; `E08` y `E06` lo consumen sin nueva ruta | `AD-66` |
| `GAP-E08-UX-06` código de rechazo de viaje abierto | `409 TRIP_NOT_PAST`, distinto de `404 TRIP_NOT_FOUND` | `AD-62` |
| `GAP-E08-UX-07` retención efectiva | `retention.startDate` y `retention.months` en la respuesta de lista y de rango; se calcula desde `TELEMETRY_RETENTION_MONTHS` (piso 36) y se evalúa sobre `trips.operational_date` | `AD-62` |
| `GAP-E08-UX-08` paginación y conteo | `limit` (1..200, defecto 50), `cursor` (UUID del último viaje), `nextCursor` y `includeCount` con `counts.total` solo si se pide | `AD-62` |
| `GAP-E08-UX-09` trayectoria y corredor en el resumen | El resumen guarda métricas, conteos, segmentos de desvío y versión de ruta; la ficha devuelve la geometría de la ruta planeada y la configuración del corredor; la UI compone los puntos con `GET /api/v1/telemetry/trips/:id/track` de `E05`; sin OSRM ni recálculo al abrir | `AD-61`, `AD-64` |
| `GAP-E08-UX-10` evidencia `E03` opcional | `orders[].deliveryEvent: { occurredAt, channel, evidence } | null`; la ausencia es campo nulo y no produce motivo ni incompleto; costura reservada hasta el contrato de `E03` | `AD-65` |

## Codebase grounding

Módulos reales inspeccionados que este diseño extiende sin reemplazar:

| Seam vivo | Estado real | Qué hace `E08` |
|---|---|---|
| `apps/api/src/app.ts` | `buildApp()` registra plugins sin prefijo; recibe `pool`, `appTimezone`, `internalApiToken`; ya registra `fuelRoutes`, `telemetryRoutes`, rutas de despacho y administración. | Registra `analysisRoutes` con el mismo patrón y recibe la zona horaria y el token interno. No toca OSRM ni le pasa `osrmClient` al módulo `análisis` (`INV-11`). |
| `apps/api/src/auth/plugin.ts` | `config.auth: 'public' \| 'session' \| 'internal' \| 'session_peek'`; `roles` aplica `403 FORBIDDEN`; `internal` compara `X-Internal-Token` en tiempo constante y cierra sin token. | No se toca. Las lecturas de `análisis` declaran `roles: ['supervisor', 'dueno']`; no hay rutas de escritura públicas; la costura interna declara `config.auth: 'internal'`. |
| `apps/api/src/db.ts` | `withTransaction`, `withRepeatableReadReadOnly` y verificación de migraciones. | `análisis` usa transacciones cortas para construir y `REPEATABLE READ READ ONLY` para lecturas compuestas de ficha y rango. |
| `apps/api/src/telemetry/routes.ts` y `packages/telemetry/src/verdict.ts` | El push y el barrido insertan puntos, calculan el veredicto (`evaluateTripVerdict`), recalculan veredictos por punto atrasado (`recalculateVerdictsForPoint`) y congelan (`freezeDueVerdicts`). `closeTrip` en `packages/telemetry/src/closing.ts` es el único escritor del cierre y escribe `dispatch_events:trip_closed` con `payload.reason` en el cierre manual. | `E08` no toca la ingesta ni el veredicto. Observa cambios por triggers de base sobre `trips`, `trip_verdicts` y las tablas de `E04`; el recálculo del veredicto por punto atrasado ya actualiza la fila de `trip_verdicts` y eso marca el resumen como pendiente. |
| `apps/api/src/telemetry/trip-track.ts` | `GET /api/v1/telemetry/trips/:id/track` devuelve `{ tripId, points: [{ lat, lng, at, source, valid }] }` ordenado por `origin_time`, sin aplicar preferencia de fuente. | Se reutiliza sin cambios para pintar la trayectoria real de `E08`; la UI no lo llama si el resumen está pendiente, en cálculo o el viaje es cancelado. |
| `apps/api/src/telemetry/journey/` | La jornada compone viajes, puntos, geocercas y bitácora por unidad y fecha. | `E08` no reutiliza la jornada completa: lee `trips`, `trip_stops`, `trip_stop_orders`, `orders`, `trip_planned_routes` y `geofence_events` acotados al viaje durante la generación del resumen. |
| `packages/telemetry/src/geo.ts`, `preference.ts` y `geofences/` | `haversineMeters`, `distanceMeters`, `distanceToPolylineMeters`, `classifyPreferred`, `isPreferred`, `PHONE_MATCH_SECONDS/METERS`, `GEOFENCE_HYSTERESIS_POINTS = 2` y `GEOFENCE_HYSTERESIS_MINUTES = 5`; el corredor de `E05` considera fuera un punto cuando `distanceToPolylineMeters(point, path) > telemetry_corridor_width_m`. | `@geokontrol/analysis` importa la misma geometría, la misma preferencia y las mismas constantes de histéresis. No implementa una segunda regla de corredor ni lee las alertas/eventos de corredor de `E05` como métrica. |
| `packages/telemetry/src/geofences/paradas.ts` | La entrada a la geocerca de parada escribe `geofence_events` con `geofence_kind = 'parada'`, `geofence_key = 'parada:<tripStopId>'`, `event = 'entrada'` y `origin_time`. Solo la siguiente parada con pin se evalúa; la comida no tiene pin. | El resumen toma la **primera** fila `entrada` por `geofence_key` ordenada por `origin_time`; no crea eventos ni sintetiza arribos para puntos atrasados. |
| `apps/api/src/dispatch/trips.ts` y `infra/migrations/202612090003_dispatch_trips.sql` | `trips` tiene `operational_date`, `planned_departure_at`, `planned_return_at`, `started_at`, `closed_at`, `cancelled_at`, `cancelled_by`, `cancel_reason`, `close_source`, `closed_by`; `trip_planned_routes` conserva versiones con una sola `is_current`; `trip_stops` tiene `stop_type`, `eta_at`, `lat`, `lng`, `label`; `trip_stop_orders` une parada y pedido; `orders` tiene `erp_folio` y `status`. | `E08` lee todo sin modificarlo (`INV-10`). `plannedDepartureAt`/`plannedReturnAt` salen de `trips`; la versión vigente de `trip_planned_routes` fija `routeVersion`, geometría y duración planeada de referencia; nunca usa `created_at`. |
| `apps/api/src/fuel/segments.ts`, `routes.ts` y `infra/migrations/202612150004_fuel_segments.sql` | `GET /api/v1/fuel/trips/:id/attribution` devuelve `items[]` con `segmentId`, `segmentStatus`, `openedAt`, `closedAt`, `segmentFrozenAt`, `portion`, `attributionKind`, distancias, `verdict`, `shareRatio`, litros/costo y `totals`; no trae `completeness`/`incompleteReasons` por tramo ni distingue un tramo abierto sin reparto de «sin atribución». `fuel_segments` sí tiene `completeness`, `incomplete_reasons`, `frozen_at`; `fuel_segment_recalc_requests` tiene solicitudes pendientes vs dead-letter; `fuel_segment_trips` tiene la marca `attribution_kind = 'reparto_del_tramo'`. | `E08` copia la atribución de `E04` desde las tablas en el momento de generar el resumen, añade completitud y motivos por tramo, congela la parte de combustible con `fuel_segments.frozen_at` y distingue `tramo_abierto` de `sin_atribucion`. No llama a `E04` por HTTP ni recalcula reparto. |
| `packages/fuel/src/attribution.ts` y `packages/core/src/fuel.ts` | Esquemas Zod de atribución, completitud y motivos; `FuelSegmentReason`, `TripFuelAttribution` y `FuelUnitOption` ya existen. | Se reutilizan tipos y constantes; se agregan en `packages/core` los DTOs `Analysis*` y el código `TRIP_NOT_PAST`. |
| `apps/worker/src/index.ts`, `jobs/fuel-reconcile.ts` y `fuel-reconcile-client.ts` | Trabajos por intervalo con `pg_try_advisory_lock` local; `fuel-reconcile` llama a `POST /api/v1/internal/fuel/reconcile` con `X-Internal-Token` cada 5 min. | `E08` agrega el trabajo `analysis-reconcile`, que llama a `POST /api/v1/internal/analysis/reconcile` cada 60 s y sirve de motor de backfill y reconciliación; no recibe OSRM. |
| `apps/web/src/App.tsx` | `/analisis` existe como marcador `RoleShell` protegido solo para `dueno`; `/combustible`, `/monitoreo` y `/despacho` ya usan `RequireRole`. | El guard de `/analisis` pasa a `roles={['supervisor', 'dueno']}` y `/analisis` redirige a `/analisis/planeado-contra-real`; `vendedor` y `administrador` siguen redirigidos por `REDIRECT_MAP` a `/mostrador` y `/admin/cuentas`. La vista es solo lectura. |
| `packages/core/src/errors.ts` | `ERROR_CODES` centralizado; `TRIP_NOT_FOUND` ya existe; no existe código para viaje no cerrado ni para resumen. | Se agrega `TRIP_NOT_PAST` (409). `VALIDATION_ERROR`, `TRIP_NOT_FOUND`, `UNAUTHORIZED`, `FORBIDDEN` e `INTERNAL_ERROR` se reutilizan. |
| `infra/migrations/` | 25 migraciones aplicadas hasta `202612160002_fuel_reconciliation_cache_dead_letter.sql`; patrón `-- migrate:up/down`, `SET lock_timeout = '5s'`, `uuidv7()`, `TIMESTAMPTZ`, texto + `CHECK`, `JSONB`, triggers PL/pgSQL, sin columna de empresa. | Se agrega una migración reversible `202612170001_analysis_trip_summaries.sql`; no se edita ninguna aplicada. |
| `apps/api/test/` y `packages/*/test/` | Vitest con doble de `Pool` en memoria por SQL y suites de integración `describe.skipIf(!TEST_DATABASE_URL)` que aplican migraciones arriba y abajo. | Se repite el patrón; la prueba de punta a punta de `E08-S1` espera el fixture real de `E07` Fase 1 y además usa dobles deterministas. |

**El hueco concreto.** No existe el módulo `análisis`, ni tabla de resumen materializado, ni API de consulta por viaje o rango, ni listado de viajes cerrados con veredicto y resumen, ni bloque de combustible con completitud por tramo. `trip_verdicts` no tiene una columna `excluded_at`: la exclusión manual escribe `evaluated_at = frozen_at = now()` y `excluded_by`, `exclusion_reason`; el motivo de cierre manual vive en `dispatch_events:trip_closed.payload.reason`; el motivo de cancelación vive en `trips.cancel_reason`; los nombres de autor salen de `users.full_name`. No existen tablas de `E03` ni el fixture de traza real de `E07`.

## Story seam contracts

El contrato legible por máquina, con DTOs, enums, códigos y parámetros exactos, vive en [contract.yaml](contract.yaml). Las lecturas de `análisis` usan `/api/v1/analysis` y aceptan solo `supervisor` y `dueno`; ninguna ruta pública escribe ni recalcula. La UI nunca llama a OSRM (`INV-11`) y nunca envía una petición de cálculo.

### Endpoints públicos de `análisis`

| Operación | Método y ruta | Roles | Comportamiento clave |
|---|---|---|---|
| Listar viajes cerrados o cancelados | `GET /api/v1/analysis/trips` | `supervisor`, `dueno` | Dos modos: rango (`unitId?`, `from?`, `to?`) o jornada (`unitId` obligatorio + `date`). Sin fechas ni `date`, ventana inicial `hoy−6..hoy` en `America/Mexico_City`. Filtra por `trips.operational_date`, incluye `cerrado` y `cancelado`, y ordena por `operational_date DESC, planned_departure_at DESC, trip_number DESC, id DESC`. Paginación `limit` (1..200, defecto 50) y `cursor` (UUID del último viaje); `includeCount=true` agrega `counts.total`; `nextCursor` es el último id si hay más filas. Devuelve `filters` efectivos, `retention` (`months`, `startDate`, `timezone`) y `today`. |
| Ver ficha de un viaje | `GET /api/v1/analysis/trips/:id` | `supervisor`, `dueno` | Devuelve campos aplanados del viaje (identidad, `verdict`, `summaryStatus`, `isLoadOnly`, cierre/cancelación/exclusión), `summary` materializado cuando `summaryStatus='listo'`, `reasons` agregados y `map` con ruta planeada, ancho de corredor y segmentos de desvío. Si el resumen no existe o está pendiente/en cálculo devuelve 200 con `summaryStatus` y `summary: null`, sin calcularlo. Viaje inexistente: `404 TRIP_NOT_FOUND`. Viaje existente pero `asignado` o `en_curso`: `409 TRIP_NOT_PAST`. Viaje `cancelado`: devuelve estado, motivo y hora de cancelación, `summary: AnalysisCancelledSummaryPayload` (o `null` si está pendiente) sin métricas y `map: null`. |
| Resúmenes por rango para `E06` | `GET /api/v1/analysis/summaries` | `supervisor`, `dueno` | Rango obligatorio `from` y `to` (`YYYY-MM-DD`, `operational_date`, dentro de retención), filtros opcionales `unitId`, `verdict` (`completo`, `incompleto`, `excluido`, `sin_veredicto`) y `summaryStatus`, paginación `limit`/`cursor`. Devuelve `AnalysisSummaryRecord[]` con los campos aplanados del viaje, `summaryStatus`, `calculatedAt`, `freeze`, `summary` materializado (o `null` si no está listo) e insumos conservados (`routeVersion`, `verdict`, motivos, tramos usados). `E06` agrega periodos sobre esta lectura sin recalcular plan-vs-real. |

**Validación de fechas y selección (`400 VALIDATION_ERROR` con `fields`):** fecha con formato inválido o calendario imposible; `date` junto con `from` o `to`; `from` sin `to` o `to` sin `from`; `date` sin `unitId`; `from > to`; cualquier fecha posterior a `today` en `America/Mexico_City`; cualquier fecha anterior a `retention.startDate`. En modo rango con `from` y `to` vacíos se aplica la ventana por defecto; si solo llega uno, se rechaza. El mensaje de retención nombra la fecha mínima efectiva: `La fecha está fuera de la retención de 3 años. Puedes consultar desde el <fecha>.` (los meses efectivos se sustituyen por el valor configurado). El backend es la autoridad; la UI valida con los mismos textos y con `retention.startDate` de la respuesta.

**Ventana y retención.** `retention.months = max(TELEMETRY_RETENTION_MONTHS, 36)`; `retention.startDate` es el primer día del mes calendario que resulta de restar `retention.months` meses al mes de `today` en `America/Mexico_City`, de modo que la fecha mínima nunca es más reciente que la partición mensual más vieja que conserva `E05`. La retención se evalúa sobre `trips.operational_date`, no sobre `closed_at` ni `created_at`.

### Costuras que `E08` consume sin cambiar

| Contrato / ruta | Dueño | Uso en `E08` |
|---|---|---|
| `GET /api/v1/fuel/units` (`FuelUnitOption[]`, `AD-55`) | `E04` | Selector de `Unidad` con activas e inactivas, activas primero y luego por `code`; roles `supervisor` y `dueno`. `E08` y `E06` lo reutilizan; no se agrega ruta equivalente ni se cambia `E02`/`E09`. |
| `GET /api/v1/telemetry/trips/:id/track` | `E05` | Puntos reales `{ lat, lng, at, source, valid }` ordenados por hora de origen para el mapa. La UI compone con `summary`/`map` del análisis y este endpoint; no recalcula nada. |
| `trip_planned_routes`, `trip_stops`, `trip_stop_orders`, `orders`, `trips` | `E02` | Lectura de plan, paradas, pedidos y reloj del viaje; `E08` no escribe ni recalcula ruta (`INV-10`). |
| `telemetry_points`, `geofence_events`, `trip_verdicts`, `company_settings.telemetry_corridor_width_m`, `company_settings.verdict_reconciliation_hours` | `E05` | Lectura de puntos preferidos válidos, arribos de parada, veredicto guardado y ancho de corredor; `E08` no escribe telemetría ni veredicto (`INV-17`, `AD-6`). |
| `fuel_segment_trips`, `fuel_segments`, `fuel_segment_recalc_requests` | `E04` | Lectura de atribución, completitud, motivos, congelamiento y estado de recálculo; `E08` no recalcula el reparto (`INV-7`). |
| `users` | `E01` | Nombre legible de `closed_by`, `excluded_by` y `cancelled_by` cuando exista. |
| Contrato futuro de `E03` | `E03` | Campo reservado `orders[].deliveryEvent` con `occurredAt`, `channel` (`campo`/`mostrador`) y `evidence`; hoy siempre `null`; su ausencia no es error ni motivo de incompleto. |

### Costura interna de generación

`apps/worker` ejecuta el trabajo `analysis-reconcile` cada 60 s bajo `pg_try_advisory_lock(ANALYSIS_RECONCILE_ADVISORY_LOCK_KEY)` y llama a `POST /api/v1/internal/analysis/reconcile` con `X-Internal-Token`. La ruta interna declara `config.auth: 'internal'`, queda bloqueada por la regla existente de Caddy `/api/v1/internal/* -> 404` y nunca viaja por cookie ni por URL. Petición `{ tripIds?: uuid[], includeBackfill?: boolean }` y respuesta `{ processed, remaining, failed, backfillEnqueued }`. El servidor toma un advisory lock de sesión (`ANALYSIS_RECONCILE_SERVER_LOCK_KEY`) como autoridad single-flight; si está ocupado responde `200` con contadores en cero. El lote tiene tope de `ANALYSIS_RECONCILE_BATCH_SIZE = 20` resúmenes y presupuesto de `ANALYSIS_RECONCILE_RUN_BUDGET_MS = 8000` ms comprobado antes de cada viaje. Lo no procesado queda en `analysis_trip_summaries` con estado `pendiente`. Ninguna petición de la UI ni de `E06` llama a esta costura.

### DTOs principales

Los nombres y campos exactos están en [contract.yaml](contract.yaml). Resumen de forma:

- **`AnalysisTripListItem`** (lista y base de `AnalysisSummaryRecord`): `id`, `tripNumber`, `operationalDate`, `status`, `unit: { id, code, plate }`, `plannedDepartureAt`, `plannedReturnAt`, `startedAt`, `closedAt`, `closeSource`, `closedByName`, `closeReason`, `cancelledAt`, `cancelReason`, `deliveryStopCount`, `isLoadOnly`, `verdict`, `evaluatedAt`, `verdictFrozenAt`, `excludedByName`, `excludedAt`, `exclusionReason`, `nonComparable`, `nonComparableCode`, `nonComparableReason`, `summaryStatus`, `calculatedAt`.
- **`AnalysisTripDetail`**: los campos aplanados anteriores más `summary: AnalysisSummaryPayload | AnalysisCancelledSummaryPayload | null`, `map: AnalysisMapBlock | null` y `reasons: AnalysisReason[]`. Cuando `summaryStatus` es `pendiente` o `en_calculo`, `summary` y `map` son `null` y `reasons` incluye el motivo de resumen correspondiente; la API nunca calcula en la lectura. En un viaje `cancelado`, `summary` es `AnalysisCancelledSummaryPayload` si el resumen está listo (o `null` si está pendiente), `map` es `null` y no se pintan métricas.
- **`AnalysisSummaryPayload`**: `tripId`, `unitId`, `operationalDate`, `routeVersion`, `routeVersionId`, `computedAt`, `calculatorVersion`, `verdict: AnalysisVerdictBlock`, `time: AnalysisTimeBlock`, `stops: AnalysisStop[]`, `specialStops: AnalysisSpecialStop[]`, `corridor: AnalysisCorridorBlock`, `fuel: AnalysisFuelBlock`, `freeze: AnalysisFreeze`, `reasons: AnalysisReason[]`. Para un viaje cancelado, `AnalysisCancelledSummaryPayload` guarda solo identidad, `cancelled: true`, cancelación, `isLoadOnly`, motivo `viaje_cancelado` e insumos de paradas/pedidos; el `AnalysisSummaryRecord` de rango expone además `freeze` en el primer nivel.
- **`AnalysisReason`**: `{ code, scope, tripStopId?, orderId?, detail }`. `scope` ∈ `viaje`, `veredicto`, `tiempo`, `parada`, `pedido`, `desvio`, `combustible`, `resumen`. `code` es el catálogo fijo del contrato; `detail` es texto legible en español. Los códigos de `E04` se copian con `scope: combustible`.
- **Tiempo (`AnalysisTimeBlock`)**: `plannedDepartureAt`, `plannedReturnAt`, `startedAt`, `closedAt`, `plannedDurationSeconds`, `actualDurationSeconds`, `departureDiffSeconds`, `departureDiffMinutes`, `returnDiffSeconds`, `returnDiffMinutes`, `totalDiffSeconds`, `totalDiffMinutes`, `complete`, `comparable`, `reasons`. Las diferencias firmadas son positivas si lo real es posterior o más largo; los minutos enteros redondean medio lejos de cero y conservan los segundos exactos para auditoría; `totalDiffMinutes` es la «diferencia esperada», nunca un desvío.
- **Paradas (`AnalysisStop` y `AnalysisSpecialStop`)**: por parada de entrega `tripStopId`, `sequence`, `stopType: 'entrega'`, `label`, `lat`, `lng`, `etaAt`, `arrivedAt`, `arrivalDiffSeconds`, `arrivalDiffMinutes`, `hasEta`, `hasArrival`, `complete`, `comparable`, `reasons` y `orders[]` con `orderId`, `erpFolio`, `status` y `deliveryEvent` nulo o `{ occurredAt, channel, evidence }`. `arrivedAt` es la primera `entrada` de `geofence_events` de `parada:<tripStopId>`; todos los pedidos de la parada comparten la hora. Las paradas especiales (`gasolinera`, `comida`, `almacen`) van aparte con `arrivalEvaluated` (`false` en `comida`) y `arrivedAt`; no crean filas de pedido.
- **Corredor (`AnalysisCorridorBlock`)**: `routeVersion`, `routeVersionId`, `corridorWidthM`, `hysteresis: { points: 2, minutes: 5, minPreferredValidPoints: 2 }`, `pointCounts: { total, preferredValid, invalid, phone, localizador }`, `deviation: { complete, comparable, sustainedExits, distanceOutsideM, timeOutsideSeconds, timeOutsideMinutes, maxDistanceOutsideM, segments[], reasons }`. Cada segmento de desvío guarda `startedAt`, `endedAt`, `distanceOutsideM`, `timeOutsideSeconds`, `maxDistanceM` y `geometry: [{ lat, lng }]` con los puntos fuera del corredor dentro de una salida sostenida.
- **Veredicto (`AnalysisVerdictBlock`)**: `verdict`, `comparable`, `coverageRatio`, `threshold`, `ruleVersion`, `evaluatedAt`, `frozenAt`, `excludedBy`, `excludedByName`, `excludedAt`, `exclusionReason`, `reasons`. `excludedAt` es `trip_verdicts.evaluated_at` de la fila `excluido` y, si faltara, `frozen_at`; la exclusión manual escribe ambos con el mismo instante.
- **Combustible (`AnalysisFuelBlock`)**: `status` ∈ `con_atribucion`, `atribucion_en_calculo`, `tramo_abierto`, `sin_atribucion`; `attributionKind: 'reparto_del_tramo'`; `complete`, `comparable`, `items[]`, `totals: { liters, costMxn } | null`, `openSegment: { id, openedAt } | null`, `frozenAt`, `isFrozen`, `reasons`. Cada ítem copia de `E04`: `segmentId`, `segmentStatus`, `openedAt`, `closedAt`, `segmentFrozenAt`, `portion`, `attributionKind`, distancias, `verdict`, `shareRatio`, `litersAttributed`, `costMxnAttributed`, `calculatedAt`, `segmentCompleteness`, `segmentIncompleteReasons`, `isComplete`, `isFrozen`. `litersAttributed` y `costMxnAttributed` viajan como cadenas decimales de dos decimales (`AD-54`).
- **Congelamiento (`AnalysisFreeze`)**: `{ time, corridor, verdict, fuel }`, cada uno `{ state: 'firme' | 'en_conciliacion' | 'sin_atribucion', frozenAt: utc_iso8601 | null }`. `time`, `corridor` y `verdict` comparten `trip_verdicts.frozen_at`; `fuel` sigue a `fuel_segments.frozen_at` de los tramos usados y toma `sin_atribucion` cuando no hay atribución ni tramo abierto, sin bloquear la otra línea.
- **Mapa (`AnalysisMapBlock`)**: `tripId`, `plannedRoute: { version, geometry: [{ lat, lng }], totalDurationSeconds, totalDistanceMeters, computedAt } | null`, `corridorWidthM`, `deviationSegments[]`. La geometría planeada sale de la versión de `trip_planned_routes` registrada en el resumen; los puntos reales no se duplican en el resumen y la UI los pide a `GET /api/v1/telemetry/trips/:id/track` (`AD-64`).

### Códigos de error

- **Nuevo:** `TRIP_NOT_PAST` (`409`) cuando el viaje existe pero su estado es `asignado` o `en_curso` (`E08-REQ-65`). Mensaje: `Este viaje no es un viaje pasado: solo se pueden consultar viajes cerrados o cancelados.`
- **Reutilizados:** `VALIDATION_ERROR` (`400`, con `fields`), `TRIP_NOT_FOUND` (`404`), `UNAUTHORIZED` (`401`), `FORBIDDEN` (`403`), `INTERNAL_ERROR` (`500`).

### Mapa de corte `E08-S1`..`E08-S3`

| Historia | Contrato que consume y produce |
|---|---|
| `E08-S1` — Ficha del viaje: tiempo, pedido, trayectoria y corredor | Tabla de resumen, triggers y trabajos de generación; `GET /api/v1/analysis/trips` y `GET /api/v1/analysis/trips/:id`; bloques `time`, `stops`, `specialStops`, `corridor`, `verdict`, `map`; motivos de tiempo/parada/corredor/veredicto; `409 TRIP_NOT_PAST`; guard web `/analisis` para `supervisor` y `dueno`; compuerta dura del fixture real de `E07` Fase 1. |
| `E08-S2` — Combustible atribuido como reparto del tramo | Bloque `fuel` con `status`, `items[]`, `totals`, `openSegment`, `segmentCompleteness`, `segmentIncompleteReasons`, `segmentFrozenAt`; estados `con_atribucion`, `atribucion_en_calculo`, `tramo_abierto`, `sin_atribucion`; total incompleto no comparable; `attributionKind = 'reparto_del_tramo'`. |
| `E08-S3` — Viajes no comparables, reconciliación y base para `E06` | Campos aplanados de cancelación, exclusión y cierre; `nonComparable*`; `summaryStatus`; congelamiento por componente; `GET /api/v1/analysis/summaries` por rango; reconciliación por triggers y `POST /api/v1/internal/analysis/reconcile`; backfill de retención. |

## Data schema and migrations

Una sola migración `dbmate` reversible, `infra/migrations/202612170001_analysis_trip_summaries.sql`, con `SET lock_timeout = '5s'` como las de `E04`/`E05`. No modifica columnas existentes; agrega una tabla, un índice parcial sobre `trips` para la lista y triggers de solo encolado. No hay columna de empresa (`AD-1`), no hay PostGIS (`AD-10`) y no se escribe `telemetry_points` (`INV-17`).

### `analysis_trip_summaries` — resumen materializado por viaje

```sql
CREATE TABLE analysis_trip_summaries (
  trip_id UUID PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pendiente'
    CHECK (status IN ('pendiente', 'en_calculo', 'listo')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  requested_reason TEXT NOT NULL DEFAULT 'cierre'
    CHECK (requested_reason IN (
      'cierre', 'cancelacion', 'veredicto', 'puntos',
      'combustible', 'backfill', 'version')),
  request_version BIGINT NOT NULL DEFAULT 1 CHECK (request_version >= 1),
  started_at TIMESTAMPTZ,
  started_version BIGINT,
  calculated_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error TEXT,
  calculator_version INTEGER NOT NULL DEFAULT 1 CHECK (calculator_version >= 1),
  content_frozen_at TIMESTAMPTZ,
  fuel_frozen_at TIMESTAMPTZ,
  content JSONB,
  fuel JSONB,
  CONSTRAINT analysis_summary_claim_coherent CHECK (
    status <> 'en_calculo' OR (started_at IS NOT NULL AND started_version IS NOT NULL)
  ),
  CONSTRAINT analysis_summary_listo_coherent CHECK (
    status <> 'listo'
    OR (calculated_at IS NOT NULL AND content IS NOT NULL AND fuel IS NOT NULL)
  )
);

CREATE INDEX analysis_trip_summaries_pending_idx
  ON analysis_trip_summaries (next_attempt_at, trip_id)
  WHERE status = 'pendiente';

CREATE INDEX analysis_trip_summaries_claim_idx
  ON analysis_trip_summaries (started_at)
  WHERE status = 'en_calculo';

CREATE INDEX trips_analysis_list_idx
  ON trips (operational_date DESC, planned_departure_at DESC, trip_number DESC, id DESC)
  WHERE status IN ('cerrado', 'cancelado');
```

- **Una fila por viaje (`trip_id` PK).** La ausencia de fila se lee como `summaryStatus = 'pendiente'`; no se crea al consultar. `status = 'pendiente'` significa en cola o desactualizado; `en_calculo` significa reclamado por una corrida del reconciliador; `listo` significa que `content` y `fuel` tienen la última versión materializada. `content` y `fuel` se separan para preservar un componente congelado mientras el otro se recalcula.
- **`request_version` / `started_version`.** Cada señal de cambio incrementa `request_version` al volver a `pendiente`; el trabajador anota `started_version` al reclamar y al terminar solo deja `listo` si la versión no cambió. Si llegó una señal nueva durante el cálculo, la fila queda `pendiente` y el siguiente ciclo la retoma sin perder el aviso.
- **Contenido de `content` (JSONB):** `tripId`, `unitId`, `unitCode`, `unitPlate`, `operationalDate`, `routeVersionId`, `routeVersion`, `plannedDepartureAt`, `plannedReturnAt`, `startedAt`, `closedAt`, `closeSource`, `closedByName`, `closeReason`, `cancelledAt`, `cancelReason`, `isLoadOnly`, `deliveryStopCount`, `time`, `stops`, `specialStops`, `corridor`, `verdict`, `verdictExcludedByName`, `excludedAt`, `exclusionReason`, `reasons`, `inputs: { routeVersionId, tripStopIds, orderIds, fuelSegmentIds? }`. Conserva los insumos de `E08-REQ-54`: viaje, unidad, fecha operativa, versión de ruta, veredicto, motivos y estado de congelamiento.
- **Contenido de `fuel` (JSONB):** bloque `fuel` completo con `status`, `attributionKind`, `complete`, `comparable`, `items[]`, `totals`, `openSegment`, `frozenAt`, `isFrozen` y `reasons`; `inputs.fuelSegmentIds` y `openSegmentId` documentan los tramos usados.
- **`content_frozen_at` / `fuel_frozen_at`.** `content_frozen_at` se copia de `trip_verdicts.frozen_at` cuando el viaje ya tiene veredicto congelado; fija `time`, `stops`, `corridor` y `verdict`. `fuel_frozen_at` es el máximo `fuel_segments.frozen_at` de los tramos usados cuando todos están congelados; no se escribe si el combustible está `sin_atribucion` o `tramo_abierto`. Un componente con su `*_frozen_at` no se recalcula; el constructor reutiliza su JSONB previo.
- **`calculator_version`.** Constante `ANALYSIS_SUMMARY_CALCULATOR_VERSION = 1`. Un cambio futuro de regla sube la constante; el barrido de backfill encola filas `listo` con versión menor solo si el componente afectado no está congelado, y conserva los componentes congelados.
- **`attempts`, `next_attempt_at`, `last_error`.** Un fallo del constructor deja `status = 'pendiente'`, incrementa `attempts` y reprograma con espera creciente 15/30/60 min hasta 4 intentos; los fallos se registran con log estructurado. Una fila `en_calculo` cuyo `started_at` sea anterior a `now() - 5 min` se considera abandonada y se reclama de nuevo al siguiente ciclo.

### Triggers de encolado (solo inserción/actualización de la fila de resumen)

Todos los triggers llaman a `analysis_request_summary(p_trip_id UUID, p_reason TEXT)` y no modifican la fila fuente. La función hace `INSERT ... ON CONFLICT (trip_id) DO UPDATE SET status = 'pendiente', requested_at = now(), requested_reason = EXCLUDED.requested_reason, request_version = request_version + 1, started_at = NULL, started_version = NULL, next_attempt_at = now(), last_error = NULL` cuando la fila no está completamente congelada (`content_frozen_at IS NULL OR fuel_frozen_at IS NULL`). Si ambos componentes están congelados, no toca nada.

| Trigger | Tabla y evento | Motivo | Cuándo aplica |
|---|---|---|---|
| `trips_analysis_enqueue` | `AFTER UPDATE OF status, closed_at, closed_by, close_source, cancelled_at, cancel_reason, started_at, planned_departure_at, planned_return_at ON trips` | `cierre` o `cancelacion` | `NEW.status IN ('cerrado','cancelado')`; inserta o reactiva la fila para el viaje. Un viaje `asignado`/`en_curso` no se encola. |
| `trip_verdicts_analysis_enqueue` | `AFTER INSERT OR UPDATE OF verdict, frozen_at, excluded_by, exclusion_reason, evaluated_at ON trip_verdicts` | `veredicto` | Siempre; el veredicto nuevo, el cambio a incompleto/completo, la exclusión y el congelamiento actualizan `content` mientras `content_frozen_at IS NULL`. Después de congelar, la función no toca la fila por este trigger. |
| `fuel_segment_trips_analysis_enqueue` | `AFTER INSERT OR UPDATE OR DELETE ON fuel_segment_trips` | `combustible` | Por cada `trip_id` afectado (`NEW` y `OLD`); actualiza `fuel` mientras `fuel_frozen_at IS NULL`. |
| `fuel_segments_analysis_enqueue` | `AFTER UPDATE OF status, closed_at, completeness, incomplete_reasons, frozen_at, calculated_at ON fuel_segments` | `combustible` | Encola viajes de la unidad con `status IN ('cerrado','cancelado')` cuyo intervalo solapa `[opened_at, COALESCE(closed_at, now())]` y cuya fila de resumen tenga `fuel_frozen_at IS NULL`. Cubre el paso de `tramo_abierto` a segmento cerrado y el congelamiento del tramo. |
| `fuel_recalc_requests_analysis_enqueue` | `AFTER INSERT OR UPDATE OR DELETE ON fuel_segment_recalc_requests` | `combustible` | Encola los viajes con pieza en el tramo afectado mientras `fuel_frozen_at IS NULL`. Refleja `atribucion_en_calculo` cuando se encola o se drena el recálculo. |
| `analysis_summaries_backfill` | No es trigger; barrido del reconciliador | `backfill` | Inserta filas `pendiente` para viajes `cerrado`/`cancelado` con `operational_date >= retention.startDate` sin fila o con `calculator_version` menor y componente no congelado. |

Los triggers no escriben `trips`, `trip_verdicts`, `telemetry_points`, `fuel_segments`, `fuel_segment_trips` ni `geofence_events`; su único efecto es encolar. `trip_verdicts` conserva intacta la regla de `E05`; `E04` conserva intacta su reconciliación y sus triggers de congelamiento.

### Migración reversible (`-- migrate:down`)

`DROP TRIGGER` de los cinco triggers, `DROP FUNCTION` de las funciones de trigger y `analysis_request_summary`, `DROP INDEX trips_analysis_list_idx`, `DROP TABLE analysis_trip_summaries`. La migración no altera datos de otras tablas; revertirla no pierde fuentes ni requiere backfill. `analysis_trip_summaries` no tiene borrado por API; `ON DELETE CASCADE` solo aplica si alguna vez se eliminara un viaje en mantenimiento, situación que hoy no ocurre.

### Propiedad de esquema

| Lado | Tablas y columnas |
|---|---|
| `E08` crea y escribe | `analysis_trip_summaries` (todas sus columnas y JSONB) y el índice `trips_analysis_list_idx`. |
| `E08` lee | `trips`, `units`, `trip_stops`, `trip_stop_orders`, `orders`, `trip_planned_routes`, `telemetry_points`, `geofence_events`, `trip_verdicts`, `company_settings`, `dispatch_events` (solo `trip_closed`), `fuel_segments`, `fuel_segment_trips`, `fuel_segment_recalc_requests`, `users`. |
| `E08` no escribe | `telemetry_points`, `trip_planned_routes`, `trip_stops`, `orders`, `trip_verdicts`, `geofence_events`, `fuel_segments`, `fuel_segment_trips`, `company_settings`. |

### Límites e invariantes en el esquema

- `PRIMARY KEY (trip_id)` y `FOREIGN KEY REFERENCES trips(id)` dan un resumen por viaje y evitan huérfanos.
- `CHECK` de `status`, de `requested_reason`, de `calculator_version`, de coherencia de reclamo y de coherencia de `listo`.
- `CHECK` de `request_version >= 1` y `attempts >= 0`; `next_attempt_at` indexado por estado `pendiente`.
- Sin columna de empresa: `AD-1` / `INV-15`.
- Índice parcial de lista sobre `trips` para el orden fijo y los estados consultables.

## Component and state flows

### Arquitectura de módulo y paquete

- **`@geokontrol/analysis`** (workspace nuevo, sin dependencias externas): funciones puras de comparación. Depende de `@geokontrol/core` y `@geokontrol/telemetry`. Expone:
  - `compareTripTime(input)`: duraciones, diferencias firmadas, minutos y motivos de tiempo.
  - `compareStopArrivals(input)`: ETA contra arribo de geocerca, agrupación de pedidos y motivos por parada.
  - `evaluateCorridorDeviation(input)`: puntos preferidos válidos, corredor de `E05`, histéresis y segmentos; reutiliza `classifyPreferred`, `distanceToPolylineMeters`, `haversineMeters`, `GEOFENCE_HYSTERESIS_POINTS` y `GEOFENCE_HYSTERESIS_MINUTES` de `@geokontrol/telemetry`.
  - `shapeFuelAttribution(input)`: construye el bloque de combustible a partir de piezas, segmentos, solicitudes de recálculo y segmento abierto de la unidad.
  - `assembleSummary(input)` y `collectReasons(input)`: unen bloques, propagan incompleto (`INV-9`) y ordenan motivos.
- **`apps/api/src/analysis/`** (módulo `análisis`): lecturas SQL, `loadAnalysisTripList`, `loadAnalysisTripDetail`, `loadAnalysisSummariesByRange`, `buildAnalysisSummary`, `reconcileAnalysisSummary`, `enqueueAnalysisSummary`, rutas `routes.ts`, cliente interno y lectura de ruta planeada/versión.
- **`apps/worker/src/jobs/analysis-reconcile.ts`**: trabajo programado que llama al endpoint interno; no contiene aritmética de comparación ni cliente OSRM.
- **`apps/web/src/pages/analisis/`** (cuando se construya): vista `/analisis/planeado-contra-real`; consume `analysis` y `GET /telemetry/trips/:id/track`; no tiene acciones de escritura.

### Generación al cerrar o cancelar

```mermaid
sequenceDiagram
  participant E as E02/E05 (cierre o cancelación)
  participant DB as PostgreSQL
  participant W as worker analysis-reconcile
  participant API as apps/api (análisis)
  participant T as telemetry_points / trip_verdicts / plan
  E->>DB: UPDATE trips status=cerrado|cancelado, cierre, veredicto
  DB->>DB: trigger analysis_trip_summaries (UPSERT status=pendiente)
  W->>API: POST /api/v1/internal/analysis/reconcile (cada 60 s, token)
  API->>DB: advisory lock de servidor y reclamo en_calculo
  API->>T: lee viaje, turno, plan, geo, pedidos, veredicto, combustible
  API->>API: @geokontrol/analysis arma content y fuel
  API->>DB: UPDATE status=listo, content, fuel, content_frozen_at, fuel_frozen_at
  API-->>W: { processed, remaining, failed, backfillEnqueued }
```

1. El cierre manual, el cierre automático y la cancelación actualizan `trips` y, cuando corresponde, escriben `trip_verdicts`; el trigger encola la fila `pendiente` en la misma transacción. La UI no participa.
2. El trabajador llama al endpoint interno; el servidor toma el lock de sesión, reclama hasta 20 filas `pendiente` vencidas en orden `next_attempt_at, trip_id`, marcándolas `en_calculo` con `started_version = request_version`.
3. Por cada viaje, en una transacción de lectura `REPEATABLE READ READ ONLY`, el constructor lee lo que necesita y calcula `content` y `fuel` con `@geokontrol/analysis` sin llamar a OSRM ni a otro servicio. Si el viaje está `cancelado`, escribe el contenido mínimo de cancelación (`AnalysisCancelledSummaryPayload` con identidad, cancelación, `isLoadOnly`, motivo `viaje_cancelado` e insumos de paradas/pedidos) y no evalúa tiempo, paradas, corredor ni combustible.
4. En una transacción corta de escritura actualiza `content`, `fuel`, `content_frozen_at`, `fuel_frozen_at`, `calculator_version` y `status` (`listo` si `request_version` no cambió; `pendiente` si llegó una señal nueva durante el cálculo). Un fallo deja `pendiente` con `attempts + 1`, `next_attempt_at` y `last_error`.
5. La primera consulta de un viaje nunca crea ni calcula resumen: si la fila no existe devuelve `summaryStatus: 'pendiente'`; si está `pendiente` o `en_calculo`, devuelve ese estado y `summary: null`.

### Reconciliación y congelamiento por componentes

```mermaid
stateDiagram-v2
  [*] --> pendiente: cierre, cancelación o backfill
  pendiente --> en_calculo: reclamo del reconciliador
  en_calculo --> listo: versión de solicitud sin cambios
  en_calculo --> pendiente: llegó señal nueva o fallo con reintento
  listo --> pendiente: veredicto, puntos, combustible o versión cambian
  listo --> listo: componente congelado se conserva
```

- **Contenido (tiempo, paradas/pedidos, corredor y veredicto).** Mientras `content_frozen_at IS NULL`, cada señal sobre `trips`, `trip_verdicts` o puntos atrasados que hace que `E05` reescriba el veredicto vuelve a encolar el resumen. Al construir, si `trip_verdicts.frozen_at IS NOT NULL`, el constructor calcula una última vez con las fuentes vigentes y guarda `content_frozen_at = trip_verdicts.frozen_at`. Desde ese momento, un trigger posterior no modifica `content` y el constructor reutiliza el JSONB previo sin releer telemetría ni geocercas. `fuel` puede seguir cambiando por separado.
- **Combustible.** Mientras `fuel_frozen_at IS NULL`, cada recálculo de tramo, cambio de piezas, congelamiento de tramo o cambio de solicitud de recálculo vuelve a encolar el resumen y actualiza solo `fuel`. Cuando todos los tramos usados tienen `fuel_segments.frozen_at`, el constructor guarda `fuel_frozen_at = max(segmentFrozenAt)`; si no hay atribución ni tramo abierto, `fuel.status = 'sin_atribucion'` y `fuel` queda terminal sin escribir `fuel_frozen_at`, sin bloquear el congelamiento de `content`. Si el tramo abierto se cierra más tarde, el trigger de `fuel_segments` y el de piezas vuelven a encolar y el resumen gana atribución.
- **Puntos atrasados (`INV-6`).** El punto atrasado entra a `telemetry_points` por la ingesta de `E05`; `E05` recalcula el veredicto del viaje cerrado no congelado y actualiza `trip_verdicts`, lo que dispara el trigger de `E08`. El constructor vuelve a leer los puntos y geocercas existentes para el corredor y el tiempo, pero **no sintetiza arribos**: la hora de arribo sigue siendo la fila `entrada` de `geofence_events` que `E05` haya registrado; si no existe, la parada y sus pedidos siguen `sin_arribo` y marcados incompletos (`E08-REQ-28`, `E08-REQ-29`). Si el veredicto ya está congelado, `E05` no lo reescribe y `E08` conserva el contenido congelado.
- **Sin efectos sobre fuentes.** El constructor solo ejecuta `SELECT` sobre las fuentes y `UPDATE/INSERT` sobre `analysis_trip_summaries`. No modifica telemetría, ruta planeada, paradas, pedidos, veredicto ni atribución (`E08-REQ-49`, `INV-10`, `INV-17`).

### Backfill de retención

1. Al arrancar el trabajo `analysis-reconcile`, si `includeBackfill` no es `false`, el endpoint interno calcula `retention.startDate` con `TELEMETRY_RETENTION_MONTHS` (piso 36) y busca viajes `status IN ('cerrado','cancelado')` con `operational_date >= retention.startDate` que no tengan fila en `analysis_trip_summaries` o que tengan `calculator_version < ANALYSIS_SUMMARY_CALCULATOR_VERSION` y algún componente no congelado.
2. Encola esas filas con `requested_reason = 'backfill'` respetando `ON CONFLICT DO UPDATE` y sin tocar componentes congelados; procesa el lote dentro del presupuesto y repite en ciclos sucesivos del trabajador hasta vaciar la retención. El backfill nunca consulta viajes anteriores a `retention.startDate` ni crea resúmenes para viajes abiertos.
3. El backfill deja de enlazar filas congeladas ya listas; si un viaje está en la retención pero su resumen ya está `listo` con la versión vigente, no lo reescribe.

### Algoritmo de tiempo y pedidos

1. **Tiempo del viaje.** Lee `trips.planned_departure_at`, `trips.planned_return_at`, `trips.started_at`, `trips.closed_at` y la fila vigente de `trip_planned_routes` (`version`, geometría, duración). Nunca lee `created_at` (`E08-REQ-19`).
2. **Completitud.** Agrega motivos `sin_started_at` si falta `started_at`, `sin_closed_at` si falta `closed_at`, `sin_regreso_planeado` si falta `planned_return_at`, `sin_ruta_planeada` si no hay fila vigente en `trip_planned_routes` y `closed_at_antes_de_started_at` si `closed_at < started_at`. Con cualquier motivo, `time.complete = false`, `time.comparable = false` y las diferencias que dependan del dato faltante son `null`; nunca inventa minutos.
3. **Diferencias.** `departureDiffSeconds = started_at - planned_departure_at`, `returnDiffSeconds = closed_at - planned_return_at`, `actualDurationSeconds = closed_at - started_at`, `plannedDurationSeconds = planned_return_at - planned_departure_at`, `totalDiffSeconds = actualDurationSeconds - plannedDurationSeconds`. `totalDiffMinutes` redondea `abs(totalDiffSeconds) / 60` medio lejos de cero con el signo de la diferencia; los segundos exactos quedan en `totalDiffSeconds`.
4. **Origen del cierre.** `closeSource` y `closedAt` salen de `trips`; `closedByName` de `users.full_name` sobre `trips.closed_by`; `closeReason` del último `dispatch_events` con `event_type = 'trip_closed'` y `entity_id = trip_id` (`payload->>'reason'`) cuando `closeSource = 'manual'`; en automático `closeReason` es `null`.
5. **Paradas de entrega.** Lee `trip_stops` con `stop_type = 'entrega'` ordenadas por `sequence`, `trip_stop_orders` y `orders` (`erp_folio`, `status`). Para cada parada busca la primera fila de `geofence_events` con `unit_id = trips.unit_id`, `trip_id = trips.id`, `geofence_kind = 'parada'`, `geofence_key = 'parada:<tripStopId>'` y `event = 'entrada'`, ordenada por `origin_time ASC`, y la guarda como `arrivedAt`; la reentrada no cambia el arribo (`E08-REQ-24`). `etaAt` sale de `trip_stops.eta_at`.
6. **Diferencias por parada.** `arrivalDiffSeconds = arrivedAt - etaAt` y `arrivalDiffMinutes` aplican el mismo redondeo firmado. Si falta arribo agrega `sin_arribo` con `scope: parada` y `tripStopId`; si falta ETA agrega `sin_eta_planeado`. Si el veredicto no es `completo` o falta algún dato, la parada y todos sus pedidos quedan `comparable = false`; cada pedido con métrica no comparable agrega o hereda `pedido_incompleto` con `scope: pedido` y `orderId`. La parada comparte `arrivedAt` con todos sus pedidos; no se inventa estado de pedido.
7. **Evidencia `E03`.** Cada pedido lleva `deliveryEvent: null` mientras no exista contrato de `E03`. Cuando exista, el adaptador de `E03` llenará `{ occurredAt, channel, evidence }` por pedido sin exigir el campo para `complete` ni agregar motivo por ausencia (`AD-65`).
8. **Paradas especiales.** Las filas con `stop_type IN ('gasolinera','comida','almacen')` se listan en `specialStops`, sin pedidos. `arrivalEvaluated = false` para `comida` y `arrivedAt = null`; para `gasolinera` y `almacen` se busca la misma evidencia de entrada de parada y `arrivalEvaluated = true`; su ausencia no agrega motivo de incompletitud al viaje. Todas suman al tiempo y corredor del viaje.

### Algoritmo de corredor y desvío (`AD-61`)

1. **Entrada.** Toma la versión vigente de `trip_planned_routes` (`routeVersion`, `geometry` como lista `{lat, lng}`) y `company_settings.telemetry_corridor_width_m`. Si no hay ruta vigente o la geometría tiene menos de dos vértices, `deviation.complete = false`, `deviation.comparable = false`, métricas `null` y motivo `sin_ruta_planeada` con `scope: desvio`; el mapa pinta solo la trayectoria real. No se llama a OSRM ni se recalcula el plan.
2. **Puntos.** Lee `telemetry_points` de la unidad en `[started_at, closed_at]` (con vecinos de `PHONE_MATCH_SECONDS` a cada lado si aplica la preferencia), ordenados por `origin_time ASC, source ASC`. Cuenta `total`, `invalid = valid = false`, `phone`, `localizador` y aplica `classifyPreferred` de `@geokontrol/telemetry`. Solo los puntos con `valid = true` y preferidos alimentan el corredor; los demás se muestran en el mapa como no válidos o corroboración y no entran al cálculo (`AD-31`, `E08-REQ-31`, `E08-REQ-32`).
3. **Insuficiencia.** Si no hay ningún punto preferido válido: `deviation.complete = false`, métricas `null`, motivo `sin_puntos_validos`. Si hay exactamente uno: `deviation.complete = false`, métricas `null`, motivo `puntos_insuficientes`. Con al menos dos puntos preferidos válidos se evalúa la histéresis. Un punto aislado fuera del corredor con menos de dos puntos o menos de cinco minutos no declara salida sostenida (`E08-REQ-36`).
4. **Regla de salida.** Para cada punto preferido válido en orden, `distance = distanceToPolylineMeters(point, geometry)`. El punto está dentro si `distance <= telemetry_corridor_width_m` (misma semántica que `E05`, `AD-35`; el ancho configurado es la distancia máxima a la polilínea). Al primer punto fuera comienza una salida con `since = origin_time`, `evidenceCount = 1`; se confirma como **salida sostenida** cuando `evidenceCount >= 2` o `origin_time - since >= 5 min`, exactamente la histéresis de `E05`. Un punto que vuelve dentro cierra la salida; si la salida no se había confirmado, se descarta como no sostenida. Si el viaje termina estando fuera, la salida confirmada cierra en el último punto preferido válido o en `closed_at`, el que sea anterior y posterior al inicio; si el viaje termina con una salida no confirmada, no cuenta.
5. **Métricas.** Para cada salida confirmada suma `timeOutsideSeconds = fin - since`, `distanceOutsideM` como la suma de `haversineMeters` entre puntos consecutivos preferidos válidos dentro de la salida (incluido el tramo de retorno al primer punto dentro solo para el tiempo, no para distancia fuera), `maxDistanceM` como la máxima `distance` observada y `geometry` como la lista de puntos fuera de esa salida. `sustainedExits = segments.length`, `timeOutsideMinutes` redondea el total de segundos a minutos enteros. Si no hay salidas confirmadas, los contadores son `0` y `distanceOutsideM = 0` con `complete = true`, `comparable = verdict === 'completo'`, mostrando «sin desvío sostenido» (cero válido de evaluación completa, distinto de combustible sin atribución).
6. **Separación del tiempo.** La diferencia esperada vive en `time`; el desvío geométrico vive en `corridor.deviation`. El constructor nunca usa el tiempo fuera del corredor para calcular `totalDiffMinutes` ni la diferencia de tiempo para declarar desvío (`E08-REQ-34`). Los eventos de corredor de `E05` no se leen como métrica.

### Determinación del bloque de combustible (`AD-63`)

1. **Fuentes de lectura.** El constructor lee las piezas de `fuel_segment_trips` del viaje unidas a `fuel_segments` (`status`, `opened_at`, `closed_at`, `completeness`, `incomplete_reasons`, `frozen_at`), las solicitudes pendientes de `fuel_segment_recalc_requests` (`dead_lettered_at IS NULL`) y el tramo abierto de la unidad en `fuel_segments` (`status = 'abierto'`). No llama a `E04` por HTTP y no recalcula litros, costo ni participación.
2. **Tramo abierto aplicable.** Existe `openSegment` cuando la unidad tiene un tramo `abierto` cuyo intervalo `[opened_at, now()]` se solapa con `[COALESCE(started_at, planned_departure_at), COALESCE(closed_at, now())]` del viaje y el viaje no está cancelado. Un viaje cuyo tramo aún está abierto no tiene atribución guardada todavía; se marca `fuel.status = 'tramo_abierto'` con `openSegment` y sin totales ni ceros, distinto de `sin_atribucion`.
3. **Prioridad de estado.**
   - `atribucion_en_calculo`: alguna pieza pertenece a un tramo con `completeness = 'sin_calcular'` o con solicitud pendiente `dead_lettered_at IS NULL`, o existe un tramo cerrado aplicable solicitado sin pieza todavía. Se muestran los motivos `atribucion_en_calculo` y los datos disponibles si existen; nunca se rotula «sin atribución» ni se muestran ceros.
   - `con_atribucion`: hay al menos una pieza en tramos cerrados y ninguna está en cálculo. `items[]` copia cada pieza con `attributionKind = 'reparto_del_tramo'`, `segmentCompleteness`, `segmentIncompleteReasons`, `segmentFrozenAt`, `isFrozen = segmentFrozenAt !== null`, `isComplete = segmentCompleteness === 'completo'`. `totals` suma litros y costo de las piezas en cadenas decimales; `complete = items.every(item.isComplete)`; si un tramo no está completo, se copian sus motivos con `scope: combustible` y el total queda `incompleto · no comparable` (`E08-REQ-41`, `INV-9`). Todas las piezas se exponen siempre con `(reparto del tramo)` (`INV-7`).
   - `tramo_abierto`: no hay piezas de tramos cerrados ni tramo en cálculo, pero existe `openSegment` aplicable. `totals = null`, `items = []`, motivo `tramo_abierto`; no es `sin_atribucion`.
   - `sin_atribucion`: no hay piezas, ni tramo cerrado en cálculo, ni tramo abierto aplicable. `totals = null`, `items = []`, motivo `sin_atribucion`; nunca muestra `0 L` ni `$0.00`.
4. **Congelamiento del combustible.** Si `fuel.status = 'con_atribucion'` y todos los `items[].isFrozen`, `fuel.isFrozen = true` y `fuel.frozenAt = max(segmentFrozenAt)`; si algún tramo usado no está congelado, `isFrozen = false`, `frozenAt = null`. Para `tramo_abierto` o `atribucion_en_calculo`, `isFrozen = false`; para `sin_atribucion`, el estado del componente en `freeze.fuel` es `sin_atribucion` y no bloquea el congelamiento de `time`/`corridor`/`verdict`.

### Propagación de incompleto y comparabilidad (`INV-9`)

- `verdict.comparable = verdict.verdict === 'completo'`; si no hay veredicto, o es `incompleto` o `excluido`, toda métrica dependiente queda `comparable = false` y lleva su marca textual (`no comparable`), sin ocultar los valores disponibles.
- `time.comparable = time.complete && verdict.comparable`; `stops[].comparable = stop.complete && verdict.comparable`; `corridor.deviation.comparable = deviation.complete && verdict.comparable`; `fuel.comparable = fuel.status === 'con_atribucion' && fuel.complete && verdict.comparable`.
- `nonComparable` del viaje es verdadero si `status = 'cancelado'`, si no hay veredicto o si el veredicto no es `completo`. `nonComparableCode` y `nonComparableReason` resumen el motivo para la lista.
- Los viajes cancelados no tienen bloques de métricas; los excluidos tras salir conservan sus bloques disponibles con la marca `no comparable` (`E08-REQ-44`).
- `E08` no recalcula `cobertura` ni el veredicto: copia `coverage_ratio`, `threshold`, `rule_version`, `evidence` derivada y `frozen_at` de `trip_verdicts`; si la cobertura es menor al umbral, agrega `cobertura_insuficiente` con detalle legible.

## AI and probabilistic boundaries

No aplica. `E08` es una vista web interna de consulta y auditoría operativa; no usa modelos generativos, inferencia probabilística ni hardware embebido. Toda comparación es determinista y se prueba con dobles y con la traza real de la compuerta de `E07` Fase 1.

## Requirement coverage 69/69

| Requisito | Dónde se cumple | Decisión |
|---|---|---|
| `E08-REQ-01` Vista en Análisis | Ruta web `/analisis` redirige a `/analisis/planeado-contra-real`; sección en navegación de `dueño` y `supervisor`. | `AD-62`, `AD-68` |
| `E08-REQ-02` Lectura del dueño | `roles: ['supervisor','dueno']` en todas las rutas de `análisis`; UI solo lectura. | `AD-62`, `AD-68` |
| `E08-REQ-03` Lectura del supervisor | Mismo guard y misma vista para `supervisor`; enmienda de `AD-14`. | `AD-68`, espina `AD-14` |
| `E08-REQ-04` Rechazo a otros roles | Auth de `E01` devuelve `403 FORBIDDEN` a `vendedor` y `administrador`; web redirige por `REDIRECT_MAP`. | `AD-68` |
| `E08-REQ-05` Solo lectura | `análisis` no expone `POST/PUT/PATCH/DELETE` públicos; la UI nunca envía peticiones de cálculo. | `AD-59`, `AD-62`, `AD-68` |
| `E08-REQ-06` Aislamiento por empresa | Sin columna de empresa ni filtro; límite por despliegue `AD-1` (`INV-15`). | `AD-59`, `AD-68` |
| `E08-REQ-07` Viajes consultables | Lista filtra `trips.status IN ('cerrado','cancelado')` por `operational_date`; incluye solo carga. | `AD-62` |
| `E08-REQ-08` Selección por jornada o lista | `GET /analysis/trips` con modo jornada (`unitId`+`date`) o rango (`from`+`to`); URL web enlazable. | `AD-62`, `AD-68` |
| `E08-REQ-09` Ventana inicial | Sin fechas ni `date`, `from = hoy−6` y `to = hoy` en `America/Mexico_City`; se devuelve `filters`. | `AD-62` |
| `E08-REQ-10` Fechas anteriores | Rango acepta fechas dentro de `retention.startDate`; retención efectiva expuesta. | `AD-62` |
| `E08-REQ-11` Cancelados y excluidos en lista | `nonComparable`, `nonComparableCode`, `nonComparableReason`, `cancelledAt`, `cancelReason`, `excludedByName`, `excludedAt`, `exclusionReason` aplanados. | `AD-62`, `AD-68` |
| `E08-REQ-12` Viaje inexistente | `GET /analysis/trips/:id` responde `404 TRIP_NOT_FOUND`. | `AD-62` |
| `E08-REQ-13` Sin comparación multi-viaje | Cada lectura de ficha es de un viaje; la API de rango devuelve resúmenes individuales para `E06` y no calcula comparación entre viajes. | `AD-62`, `AD-67` |
| `E08-REQ-14` Tiempo planeado | `plannedDepartureAt`/`plannedReturnAt` de `trips` con `routeVersion` vigente de `trip_planned_routes`. | `AD-60`, `AD-68` |
| `E08-REQ-15` Ruta planeada intacta | `E08` solo lee `trip_planned_routes`; no inserta ni actualiza filas (`INV-10`). | `AD-64` |
| `E08-REQ-16` Tiempo real | `startedAt` de `trips.started_at` y `closedAt` de `trips.closed_at` (`E05`). | `AD-60`, `AD-68` |
| `E08-REQ-17` Duración y diferencia | `plannedDurationSeconds`, `actualDurationSeconds`, diferencias firmadas en segundos y minutos enteros; segundos exactos. | `AD-68` |
| `E08-REQ-18` Diferencia esperada | `totalDiffMinutes` es la «diferencia esperada»; contrato y microcopy prohíben rotularlo desvío o tráfico. | `AD-61`, `AD-68` |
| `E08-REQ-19` Nunca `created_at` | El constructor solo lee `started_at` y `closed_at`; `created_at` no entra al cálculo. | `AD-60` |
| `E08-REQ-20` Tiempo incompleto | Motivos `sin_started_at`, `sin_closed_at`, `sin_regreso_planeado`, `sin_ruta_planeada`, `closed_at_antes_de_started_at`; `time.complete=false`. | `AD-60`, `AD-68` |
| `E08-REQ-21` Origen del cierre | `closeSource`, `closedByName`, `closeReason`, `closedAt` aplanados; motivo manual de `dispatch_events:trip_closed`. | `AD-68` |
| `E08-REQ-22` Duración sin desglose | El DTO no tiene campos de traslado, servicio ni permanencia; solo totales y de parada. | `AD-68` |
| `E08-REQ-23` Paradas de entrega | `stops[]` con `etaAt` de `trip_stops` y `orders[]` con `erpFolio` y `status` de `orders`. | `AD-60`, `AD-68` |
| `E08-REQ-24` Arribo por geocerca E05 | Primera fila `entrada` de `geofence_events` con `geofence_key = 'parada:<tripStopId>'` ordenada por `origin_time`; no se sintetiza. | `AD-60` |
| `E08-REQ-25` Diferencia por parada | `arrivalDiffSeconds` y `arrivalDiffMinutes` firmados; `etaAt` contra `arrivedAt`. | `AD-68` |
| `E08-REQ-26` Evidencia E03 opcional | Campo reservado `orders[].deliveryEvent: { occurredAt, channel, evidence } | null`; se puebla cuando exista contrato `E03`. | `AD-65` |
| `E08-REQ-27` E03 no requerida | `deliveryEvent` nulo no agrega motivo ni marca incompleto; la parada se evalúa con `E05`. | `AD-65` |
| `E08-REQ-28` Sin arribo | Sin fila `entrada` de parada: `arrivedAt = null`, `hasArrival = false`, motivo `sin_arribo`; no inventa hora aunque cambie el veredicto. | `AD-60`, `AD-68` |
| `E08-REQ-29` Pedido incompleto | Parada o pedido sin arribo, sin ETA o con veredicto no completo queda `comparable=false` con `pedido_incompleto`. | `AD-60`, `AD-68` |
| `E08-REQ-30` Paradas especiales | `specialStops[]` para `gasolinera`, `comida`, `almacen` sin pedidos; `comida` no evaluada y su ausencia no vuelve incompleto. | `AD-60`, `AD-68` |
| `E08-REQ-31` Trayectoria real | Puntos ordenados por hora de origen y con `source`/`valid` servidos por `GET /telemetry/trips/:id/track`; la UI compone sin recalcular. | `AD-64` |
| `E08-REQ-32` Regla de corredor E05 | `@geokontrol/analysis` reutiliza `classifyPreferred`, `distanceToPolylineMeters`, `haversineMeters`, histéresis 2 puntos o 5 min y ancho `telemetry_corridor_width_m`. | `AD-61` |
| `E08-REQ-33` Desvío geométrico | Salidas sostenidas con `distanceOutsideM`, `timeOutsideSeconds` y segmentos; `Sin desvío sostenido` con ceros válidos si está completo. | `AD-61` |
| `E08-REQ-34` Diferencia separada del desvío | Bloques `time` y `corridor.deviation` separados; ninguna fórmula cruza tiempo fuera con diferencia esperada. | `AD-61`, `AD-68` |
| `E08-REQ-35` Sin ruta planeada | `deviation.complete=false`, motivo `sin_ruta_planeada`, `map.plannedRoute=null`; trayectoria real visible sin corredor. | `AD-61`, `AD-64` |
| `E08-REQ-36` Sin puntos válidos o suficientes | 0 preferidos válidos → `sin_puntos_validos`; 1 → `puntos_insuficientes`; un punto fuera aislado no declara salida sostenida. | `AD-61` |
| `E08-REQ-37` Atribución leída de E04 | Constructor copia `fuel_segment_trips` y `fuel_segments` sin recalcular reparto. | `AD-63` |
| `E08-REQ-38` Reparto del tramo | Cada ítem lleva `attributionKind = 'reparto_del_tramo'`; `fuel.attributionKind` lo repite; UI rotula `(reparto del tramo)`. | `AD-63` |
| `E08-REQ-39` Litros, costo y tramos | `items[]` por tramo con `shareRatio`, `litersAttributed`, `costMxnAttributed` y `totals` del viaje. | `AD-63` |
| `E08-REQ-40` Sin atribución | `fuel.status = 'sin_atribucion'`, `totals = null`, motivo `sin_atribucion`; nunca ceros. | `AD-63` |
| `E08-REQ-41` Atribución incompleta | `segmentCompleteness`/`segmentIncompleteReasons` por ítem; si algún tramo es incompleto el total queda incompleto y no comparable. | `AD-63` |
| `E08-REQ-42` Veredicto guardado | `verdict` se copia de `trip_verdicts` sin recalcular (`AD-6`). | `AD-59`, `AD-60` |
| `E08-REQ-43` Veredicto incompleto | `verdict.verdict = 'incompleto'`, motivo `veredicto_incompleto` y `comparable=false`. | `AD-60`, `AD-68` |
| `E08-REQ-44` Veredicto excluido | Campos de exclusión aplanados con motivo, autor y hora; datos disponibles con `comparable=false`; cancelado sin métricas. | `AD-60`, `AD-68` |
| `E08-REQ-45` Propagación de incompleto | `comparable` se propaga a tiempo, parada, corredor y combustible; todo motivo lleva `code`, `scope` y `detail`. | `AD-68` |
| `E08-REQ-46` Resumen materializado | `analysis_trip_summaries` guarda `content` y `fuel` con tiempos, pedidos, corredor, combustible, veredicto y congelamiento. | `AD-59` |
| `E08-REQ-47` Lectura sin recálculo | La API de lectura solo consulta la fila; nunca llama al constructor ni a OSRM. | `AD-59` |
| `E08-REQ-48` Cálculo en backend | Builder en `apps/api/src/analysis` y lógica pura en `@geokontrol/analysis`; `apps/worker` solo dispara la costura interna. | `AD-59`, `AD-69` |
| `E08-REQ-49` Lectura de fuentes | El constructor solo hace `SELECT` sobre fuentes y escribe `analysis_trip_summaries`; no modifica telemetría, ruta, veredicto ni combustible. | `AD-59`, `AD-60` |
| `E08-REQ-50` Actualización previa al congelamiento | Triggers sobre `trips`, `trip_verdicts`, `fuel_segment_trips`, `fuel_segments` y `fuel_segment_recalc_requests` reencolan mientras el componente no está congelado. | `AD-60` |
| `E08-REQ-51` Congelamiento por componentes | `content_frozen_at` fija tiempo, pedidos, corredor y veredicto con `trip_verdicts.frozen_at`; `fuel_frozen_at` fija combustible con los tramos; el constructor preserva cada JSONB congelado. | `AD-60` |
| `E08-REQ-52` Base para E06 | `GET /api/v1/analysis/summaries` y `GET /api/v1/analysis/trips/:id` exponen el resumen materializado en el módulo `análisis`. | `AD-67` |
| `E08-REQ-53` Lectura de E06 | `AnalysisSummaryRecord` incluye resumen, motivos, veredicto, insumos y congelamiento; `E06` agrega periodos sin recalcular. | `AD-67` |
| `E08-REQ-54` Insumos conservados | `content.inputs` y el payload guardan viaje, unidad, fecha operativa, versión de ruta, veredicto, motivos y tramos usados. | `AD-59`, `AD-67` |
| `E08-REQ-55` (OKR-1) Vista única precalculada | Una ficha reúne tiempo, paradas/pedidos, corredor, combustible, veredicto y estado de resumen en `GET /analysis/trips/:id`. | `AD-59`, `AD-68` |
| `E08-REQ-56` (OKR-1) Respuesta sin llamar | Todo el contenido de la ficha sale del resumen y del track guardado; no hay trabajo manual ni llamada al operador. | `AD-59`, `AD-64` |
| `E08-REQ-57` (OKR-1) Sin reprocesar historia | La lectura no ejecuta `classifyPreferred`, geometría, cálculo de desvío ni consultas de generación. | `AD-59`, `AD-64` |
| `E08-REQ-58` Generación al cerrar | Trigger sobre `trips` encola `pendiente` en la transacción de cierre o cancelación; el worker genera sin esperar la primera consulta. | `AD-59`, `AD-60`, `AD-69` |
| `E08-REQ-59` Backfill de retención | El reconciliador encola y procesa viajes terminales con `operational_date >= retention.startDate` sin resumen o con versión anterior. | `AD-60`, `AD-69` |
| `E08-REQ-60` Resumen pendiente | Fila ausente o `pendiente` devuelve `summaryStatus='pendiente'`, `summary=null`; nunca calcula en la lectura. | `AD-59`, `AD-62` |
| `E08-REQ-61` Congelamiento de combustible | `fuel_frozen_at` se fija con `max(fuel_segments.frozen_at)` de tramos usados; `sin_atribucion` no bloquea `content_frozen_at`. | `AD-60`, `AD-63` |
| `E08-REQ-62` Atribución en cálculo | `fuel.status='atribucion_en_calculo'` con motivo cuando un tramo está `sin_calcular` o tiene solicitud pendiente; distinto de `tramo_abierto` y `sin_atribucion`. | `AD-63` |
| `E08-REQ-63` Fecha operativa | Lista, jornada y rango filtran por `trips.operational_date`; ventana inicial calculada en `America/Mexico_City`. | `AD-62` |
| `E08-REQ-64` Fecha inválida | Fecha futura, inválida, fuera de retención, rango invertido o incompleto responde `400 VALIDATION_ERROR` con `fields`. | `AD-62` |
| `E08-REQ-65` Viaje no cerrado | Viaje `asignado` o `en_curso` responde `409 TRIP_NOT_PAST`, distinto de `404 TRIP_NOT_FOUND`. | `AD-62` |
| `E08-REQ-66` Lista vacía | La lista vacía devuelve `items: []`, `nextCursor: null` y `filters` con unidad, fecha o rango efectivos para el estado vacío. | `AD-62` |
| `E08-REQ-67` Sin ETA planeado | Parada sin `eta_at`: `etaAt=null`, `hasEta=false`, motivo `sin_eta_planeado`; parada y pedidos no comparables. | `AD-60`, `AD-68` |
| `E08-REQ-68` Sin veredicto | Viaje sin fila en `trip_verdicts`: `verdict=null`, motivo `veredicto_pendiente`, `comparable=false`; no inventa motivo. | `AD-60`, `AD-68` |
| `E08-REQ-69` Consulta por rango para E06 | `GET /api/v1/analysis/summaries` con `from`/`to`, filtros y paginación entrega resúmenes materializados con congelamiento sin recalcular. | `AD-67` |
| `INV-7` Consumo como reparto | `attributionKind = 'reparto_del_tramo'` en cada ítem y en el bloque; UI no rotula como medición directa. | `AD-63` |
| `INV-9` Métrica incompleta marcada | `comparable=false`, motivos por bloque y `nonComparable` del viaje; incompleto nunca se presenta como comparable. | `AD-68` |
| `INV-10` Ruta planeada intacta | Solo `SELECT` sobre `trip_planned_routes`; la versión vigente se registra pero no se altera. | `AD-64` |
| `INV-15` Aislamiento por empresa | Sin columna de empresa; el límite es el despliegue (`AD-1`). | `AD-59` |

Cobertura: 69/69 requisitos de `E08-REQ-01`..`E08-REQ-69` y 4/4 invariantes vinculantes con componente, contrato y decisión.

## Invariants and decisions

### AD-59 — El resumen materializado por viaje vive en `análisis` y la lectura nunca calcula

- **Binds:** `análisis`, API, web, E06, `AD-6`, `AD-11`, `INV-9`, `INV-10`
- **Prevents:** que la ficha recalcule telemetría, corredor o combustible al abrir, que dos pantallas muestren números distintos del mismo viaje, que la primera consulta dispare trabajo y que E06 tenga que rehacer la comparación plan-vs-real.
- **Rule:** El módulo `análisis` guarda una fila por viaje en `analysis_trip_summaries` con `status` en `pendiente`, `en_calculo` o `listo`, `content` y `fuel` en JSONB, `calculator_version` y marcas de congelamiento. El constructor corre en `apps/api` con lógica pura en `@geokontrol/analysis`; solo lee fuentes y solo escribe la tabla de resumen. La API pública (`GET /api/v1/analysis/trips`, `GET /api/v1/analysis/trips/:id`, `GET /api/v1/analysis/summaries`) sirve la fila materializada sin calcular ni llamar a OSRM; si la fila no existe devuelve `summaryStatus='pendiente'` y `summary=null`. Un viaje abierto no tiene resumen y la ficha responde `409 TRIP_NOT_PAST`.
- **Why:** `KR-1.1` exige responder en minutos o segundos sin trabajo manual y `AD-6` ya separa el veredicto guardado de la lectura; materializar por viaje en el módulo que comparte `E06` evita recalcular y deja una sola verdad.
- **Aplica a:** `E08-REQ-46`..`E08-REQ-49`, `E08-REQ-52`..`E08-REQ-60`, `E08-REQ-65`, `INV-10`.

### AD-60 — El congelamiento es por componentes y la reconciliación se encola por señales

- **Binds:** reconciliación, congelamiento, E05, E04, `INV-6`, `INV-9`
- **Prevents:** que un punto atrasado reescriba un veredicto ya congelado o invente un arribo, que el combustible pendiente bloquee tiempo y corredor, que un resumen quede viejo tras un cierre o recálculo, y que el constructor sobrescriba un componente firme.
- **Rule:** `content_frozen_at` se copia de `trip_verdicts.frozen_at` y fija tiempo, paradas/pedidos, corredor y veredicto; `fuel_frozen_at` es el máximo `fuel_segments.frozen_at` de los tramos usados. El constructor reutiliza el JSONB de cualquier componente congelado y solo recalcula el no congelado. Los triggers de `trips`, `trip_verdicts`, `fuel_segment_trips`, `fuel_segments` y `fuel_segment_recalc_requests` encolan `pendiente` con `request_version` creciente mientras el componente esté abierto; `sin_atribucion` no bloquea `content_frozen_at`. Los puntos atrasados actualizan el resumen a través del veredicto recalculado por `E05`, sin sintetizar `geofence_events` de parada. El backfill recorre solo viajes `cerrado`/`cancelado` con `operational_date >= retention.startDate`.
- **Why:** `E05` y `E04` tienen ventanas de reconciliación y congelamiento distintas; un solo instante de congelamiento mentiría en uno de los dos lados y un punto atrasado sin arribo de `E05` no puede crear evidencia que `E05` no emitió.
- **Aplica a:** `E08-REQ-24`, `E08-REQ-28`, `E08-REQ-49`..`E08-REQ-51`, `E08-REQ-58`, `E08-REQ-59`, `E08-REQ-61`, `INV-6`, `INV-9`.

### AD-61 — El desvío del corredor reutiliza la geometría y la histéresis de E05

- **Binds:** corredor, mapa, geometría, E05, `AD-10`, `AD-31`, `AD-35`, `INV-10`
- **Prevents:** dos implementaciones de distancia al corredor que discrepen, contar las alertas de corredor de `E05` como métrica histórica, declarar desvío con un solo punto fuera, confundir tiempo fuera con diferencia esperada de tiempo y agregar PostGIS.
- **Rule:** `@geokontrol/analysis` evalúa el corredor con `classifyPreferred`, `distanceToPolylineMeters`, `haversineMeters` y las constantes `GEOFENCE_HYSTERESIS_POINTS = 2` y `GEOFENCE_HYSTERESIS_MINUTES = 5` de `@geokontrol/telemetry`. Un punto está dentro si su distancia a la polilínea es menor o igual a `company_settings.telemetry_corridor_width_m` (el ancho configurado es la distancia máxima a la polilínea, misma lectura que el código de `E05`). Solo los puntos preferidos válidos entran al cálculo; una salida se confirma con dos puntos consecutivos fuera o cinco minutos fuera y solo las salidas confirmadas suman `sustainedExits`, `distanceOutsideM`, `timeOutsideSeconds` y segmentos. Con menos de dos puntos preferidos válidos el desvío es incompleto (`sin_puntos_validos` o `puntos_insuficientes`); sin ruta vigente de dos o más vértices es incompleto (`sin_ruta_planeada`). La diferencia esperada de tiempo no se calcula ni se rotula con esta regla.
- **Why:** `AD-10` y `AD-35` ya centralizan la geometría y la histéresis; reutilizarlas garantiza que el mapa en vivo y el reporte histórico coincidan sobre el mismo viaje.
- **Aplica a:** `E08-REQ-18`, `E08-REQ-31`..`E08-REQ-36`, `E08-REQ-38`, `INV-10`.

### AD-62 — La API de `análisis` filtra por fecha operativa, acota la retención y distingue el viaje no pasado

- **Binds:** API, selección, paginación, UX, E01, E06
- **Prevents:** mezclar fechas UTC con la jornada local, aceptar fechas sin datos retenidos, devolver una lista vacía como si no existieran viajes, confundir un viaje inexistente con uno abierto y obligar a la UI a inventar paginación o conteo.
- **Rule:** `GET /api/v1/analysis/trips` acepta modo rango (`unitId?`, `from?`, `to?`, ambos o ninguno; sin fechas usa `hoy−6..hoy`) o jornada (`unitId` obligatorio y `date`), sobre `trips.operational_date` en `America/Mexico_City`. `retention.months = max(TELEMETRY_RETENTION_MONTHS, 36)` y `retention.startDate` es el primer día del mes de `today` menos esos meses; toda fecha futura, inválida, invertida, incompleta o anterior a `retention.startDate` responde `400 VALIDATION_ERROR` con `fields`. La lista incluye `cerrado` y `cancelado`, se ordena por `operational_date DESC, planned_departure_at DESC, trip_number DESC, id DESC`, pagina con `limit` (1..200, defecto 50), `cursor` UUID del último viaje y `nextCursor`, y devuelve `counts.total` solo con `includeCount=true`. La ficha de un viaje inexistente responde `404 TRIP_NOT_FOUND`; la de uno `asignado` o `en_curso` responde `409 TRIP_NOT_PAST`. Las rutas aceptan solo `supervisor` y `dueno` y no tienen escritura; `/analisis` redirige a `/analisis/planeado-contra-real` con el mismo guard.
- **Why:** `E08-REQ-09`, `E08-REQ-63` y `E08-REQ-64` fijan la fecha operativa y la retención; un código de error distinto permite a la UI mostrar «Este viaje no es un viaje pasado» sin inventar un 404 que oculte que el viaje existe.
- **Aplica a:** `E08-REQ-01`..`E08-REQ-13`, `E08-REQ-63`..`E08-REQ-66`, `INV-15`.

### AD-63 — El combustible se copia de E04 con estado explícito y sin confundir tramo abierto con «sin atribución»

- **Binds:** combustible, `E04`, `INV-7`, `INV-9`, `E08-S2`
- **Prevents:** recalcular el reparto en `E08`, mostrar `0 L` o `$0.00` cuando no hay atribución, tratar un tramo abierto sin reparto como si el viaje no tuviera atribución, ocultar motivos de incompletitud de `E04` y perder la marca `reparto_del_tramo`.
- **Rule:** El bloque `fuel` se materializa desde `fuel_segment_trips`, `fuel_segments` y `fuel_segment_recalc_requests` sin recalcular. `fuel.status` es `con_atribucion`, `atribucion_en_calculo`, `tramo_abierto` o `sin_atribucion`; `tramo_abierto` aplica cuando existe un tramo abierto de la unidad que solapa el viaje y no hay piezas de tramos cerrados; `sin_atribucion` solo cuando no hay atribución ni tramo abierto aplicable. Cada ítem lleva `attributionKind = 'reparto_del_tramo'`, `segmentCompleteness`, `segmentIncompleteReasons`, `segmentFrozenAt`, `isComplete` e `isFrozen`. `atribucion_en_calculo` cubre `sin_calcular` o solicitud pendiente de recálculo (`dead_lettered_at IS NULL`). Si cualquier tramo atribuido es incompleto, el total queda incompleto y `comparable=false`; si no hay atribución, `totals=null`. El congelamiento del combustible sigue `max(fuel_segments.frozen_at)` de los tramos usados y `sin_atribucion` no bloquea el resto.
- **Why:** `E04` ya es dueño del reparto y de su reconciliación; `E08` no debe hacer una segunda verdad y el usuario necesita distinguir «aún no hay tramo cerrado» de «no hay atribución guardada» y de «se está calculando».
- **Aplica a:** `E08-REQ-37`..`E08-REQ-41`, `E08-REQ-61`, `E08-REQ-62`, `INV-7`, `INV-9`.

### AD-64 — El resumen guarda métricas y geometría del corredor; los puntos reales se leen por el endpoint de E05

- **Binds:** mapa, resumen, E05, `INV-10`, `INV-11`, `AD-6`
- **Prevents:** duplicar 26 millones de puntos en JSONB, que la UI llame a OSRM o recalcule preferencia y corredor al abrir, que el mapa dependa de una lectura de telemetría no materializada para los números y que se modifique la ruta planeada.
- **Rule:** El resumen conserva `routeVersionId`, `routeVersion`, `corridorWidthM`, conteos de puntos, métricas de desvío y segmentos de salida con su geometría; no guarda la lista completa de puntos reales. La ficha de detalle devuelve `map.plannedRoute` leyendo la versión inmutable de `trip_planned_routes` registrada en el resumen, `map.corridorWidthM` y `map.deviationSegments`. La UI compone el mapa con esos datos y con `GET /api/v1/telemetry/trips/:id/track` de `E05`, que entrega `at`, `lat`, `lng`, `source` y `valid`; la UI no clasifica preferencia, no calcula distancias y no llama a OSRM. Sin ruta vigente, `plannedRoute=null` y se pinta solo la trayectoria real.
- **Why:** `E08-REQ-31` ya define el track de `E05` como la lectura de la trayectoria real y `INV-10` prohíbe duplicar o mover el plan; separar geometría estática del corredor y puntos crudos mantiene el resumen compacto y la lectura sin reproceso.
- **Aplica a:** `E08-REQ-15`, `E08-REQ-31`, `E08-REQ-35`, `E08-REQ-47`, `E08-REQ-57`, `INV-10`, `INV-11`.

### AD-65 — La evidencia de entrega de E03 es opcional y queda reservada en el contrato de pedido

- **Binds:** pedidos, `E03`, `E08-S1`, `INV-9`
- **Prevents:** bloquear `E08` hasta que exista `E03`, marcar incompleto un viaje por falta de un evento de entrega y romper el contrato cuando `E03` llegue.
- **Rule:** Cada pedido de `stops[].orders[]` lleva `deliveryEvent: { occurredAt, channel: 'campo'|'mostrador', evidence: string|null } | null`. Mientras no exista contrato de `E03`, el constructor escribe `null` y no agrega motivo ni cambia `complete`/`comparable`. Cuando `E03` defina su evento, el constructor lo lee como evidencia adicional junto al arribo de `E05`; la ausencia del evento no es error. La ruta positiva de `E08-REQ-26` se verifica al existir el contrato de `E03`; `E08-S1` prueba la ausencia con `deliveryEvent = null`.
- **Why:** el propio PRD de `E08` declara `E03` no requerida; reservar el campo evita una segunda versión del DTO de parada y deja la costura sin acoplar el calendario de dos épicas.
- **Aplica a:** `E08-REQ-26`, `E08-REQ-27`, `INV-9`.

### AD-66 — El selector de unidades de `Análisis` reutiliza `GET /api/v1/fuel/units` de E04

- **Binds:** UI, filtros, `E04`, `AD-55`, `E02`, `E09`
- **Prevents:** duplicar un catálogo de unidades históricas, perder unidades inactivas en el selector y tocar `GET /api/v1/admin/catalogos` o `GET /api/v1/dispatch/catalogs` para exponer inactivas.
- **Rule:** `E08` y `E06` consumen `GET /api/v1/fuel/units` (`AD-55`), dueño `E04`, con `roles: ['supervisor','dueno']`, que devuelve todas las unidades con `id`, `code`, `plate`, `isActive`, activas primero y luego por `code`. No se agrega una ruta `GET /api/v1/analysis/units`; la captura sigue usando las unidades activas de despacho y elegir una inactiva en `Análisis` no la reactiva.
- **Why:** la ruta ya existe, tiene los roles y el orden que la UX pide y su única diferencia con un listado de `análisis` sería el prefijo; evitar una segunda ruta con las mismas columnas reduce contratos a mantener.
- **Aplica a:** `E08-REQ-07`, `GAP-E08-UX-05`.

### AD-67 — La API de rango expone resúmenes materializados y congelamiento para E06 sin recalcular

- **Binds:** `E06`, `análisis`, API, `INV-9`
- **Prevents:** que `E06` recalcule plan-vs-real, que agregue viajes sin saber si su resumen está completo o congelado y que `E08` tenga que cambiar su API cuando `E06` abra.
- **Rule:** `GET /api/v1/analysis/summaries` recibe `from` y `to` obligatorios (`YYYY-MM-DD`, `operational_date`, dentro de retención), filtros opcionales `unitId`, `verdict` (`completo`, `incompleto`, `excluido`, `sin_veredicto`) y `summaryStatus`, paginación `limit`/`cursor`. Devuelve `AnalysisSummaryRecord[]` con los campos aplanados del viaje, `summaryStatus`, `calculatedAt`, `freeze` por componente y `summary` materializado (`null` si no está listo), conservando versión de ruta, veredicto, motivos y tramos usados. `E06` agrega periodos y unidades sobre esta lectura; no calcula tiempo, pedidos, corredor ni combustible. Las lecturas de rango usan una transacción `REPEATABLE READ READ ONLY` para devolver una instantánea coherente.
- **Why:** `E08-REQ-52`, `E08-REQ-53`, `E08-REQ-54` y `E08-REQ-69` piden que `E06` lea el resumen y agregue; exponer el registro con su congelamiento permite que `E06` filtre por comparabilidad sin reinterpretar el dato.
- **Aplica a:** `E08-REQ-13`, `E08-REQ-52`..`E08-REQ-54`, `E08-REQ-69`, `INV-9`.

### AD-68 — Los DTOs de lista y ficha son planos, con motivos tipificados y campos de auditoría legibles

- **Binds:** API, web, UX, `INV-9`
- **Prevents:** que la UI infiera el estado de resumen o exclusión desde varias tablas, que se invente el motivo de cierre manual o de cancelación, que la lista y la ficha muestren autores distintos y que un motivo sea texto libre sin código.
- **Rule:** Lista y ficha exponen en el primer nivel `verdict`, `summaryStatus`, `isLoadOnly`, `nonComparable`, `nonComparableCode`, `nonComparableReason`, `closeSource`, `closedByName`, `closeReason`, `closedAt`, `cancelledAt`, `cancelReason`, `excludedByName`, `excludedAt`, `exclusionReason`, `verdictFrozenAt` y `evaluatedAt`. El nombre del autor sale de `users.full_name`; `closeReason` del `dispatch_events:trip_closed.payload.reason` manual; `cancelReason` de `trips.cancel_reason`; `excludedAt` de `trip_verdicts.evaluated_at` de la fila `excluido` (o `frozen_at` si faltara). Todo motivo es `AnalysisReason { code, scope, tripStopId?, orderId?, detail }` con el catálogo fijo del contrato; `detail` es texto legible en español. La API agrega `resumen_pendiente` o `resumen_en_calculo` cuando la ficha se sirve sin resumen listo. Los decimales de combustible viajan como cadenas de dos decimales; los minutos son enteros firmados y conservan segundos de auditoría.
- **Why:** `GAP-E08-UX-01`..`03` y `07`..`09` piden exactamente esos campos planos; un catálogo de motivos estable permite pintar `reason-list-analysis` sin parsear `detail` y deja a `E06` filtrar por código.
- **Aplica a:** `E08-REQ-11`, `E08-REQ-12`, `E08-REQ-17`, `E08-REQ-18`, `E08-REQ-21`, `E08-REQ-43`..`E08-REQ-45`, `E08-REQ-54`, `E08-REQ-66`..`E08-REQ-68`, `INV-9`.

### AD-69 — El reconciliador de análisis es single-flight, acotado y corre en la costura interna de E04/E05

- **Binds:** procesos, worker, API, `AD-11`, `AD-13`
- **Prevents:** que el worker duplique la aritmética, que dos ciclos procesen el mismo viaje, que un lote grande bloquee la API, que un fallo deje la fila `en_calculo` para siempre y que el backfill recorra historial fuera de retención.
- **Rule:** `apps/worker` ejecuta `analysis-reconcile` cada 60 s bajo lock local y llama a `POST /api/v1/internal/analysis/reconcile` con `X-Internal-Token`; la ruta interna se registra con `config.auth: 'internal'`, queda oculta en Caddy y no usa OSRM. El servidor toma `pg_try_advisory_lock(ANALYSIS_RECONCILE_SERVER_LOCK_KEY = 20261221)` sobre una conexión dedicada; si está ocupado responde `200` con contadores en cero. El lote procesa hasta `ANALYSIS_RECONCILE_BATCH_SIZE = 20` filas dentro de `ANALYSIS_RECONCILE_RUN_BUDGET_MS = 8000`, reclama con `request_version`/`started_version`, reintenta fallos 15/30/60 min hasta cuatro intentos y reclama filas `en_calculo` abandonadas tras 5 min. `includeBackfill` encola viajes terminales de la retención sin resumen o con `calculator_version` anterior sin tocar componentes congelados.
- **Why:** `AD-11` separa procesos y exige estado en base; reutilizar el patrón de costura interna y locks asesinos de `E04`/`E05` mantiene una sola implementación de la aritmética y acota el costo por ciclo.
- **Aplica a:** `E08-REQ-48`, `E08-REQ-58`..`E08-REQ-60`, `AD-11`.

## Stack

`E08` no agrega dependencias externas ni servicios. Agrega un paquete workspace, una migración y un trabajo del worker.

| Name | Version | Nota |
|---|---|---|
| PostgreSQL | 18.x (ya fijado) | Nueva tabla `analysis_trip_summaries` con `JSONB`, triggers PL/pgSQL e índices parciales; sin PostGIS (`AD-3`, `AD-10`). |
| `@geokontrol/analysis` | workspace nuevo | Lógica pura de tiempo, paradas/pedidos, corredor, combustible y ensamblado. Depende de `@geokontrol/core` y `@geokontrol/telemetry`; no depende de Fastify, `pg` ni OSRM. |
| Fastify | 5.x (ya fijado) | Rutas `/api/v1/analysis/*` y costura `POST /api/v1/internal/analysis/reconcile` con el plugin de auth existente. |
| Zod | 4.x (ya fijado) | Esquemas `Analysis*` en `@geokontrol/core` y validación de query/params. |
| `apps/api` | ya existente | Módulo `analysis`, builder puro + SQL de lectura y reconciliación; sin `osrmClient`. |
| `apps/worker` | ya existente | Trabajo `analysis-reconcile` cada 60 s bajo advisory lock local; usa `API_BASE_URL` e `INTERNAL_API_TOKEN` existentes. |
| `apps/web` | ya existente | Guard `/analisis` para `supervisor` y `dueno`; vista `/analisis/planeado-contra-real` en `E08-S1`..`S3`; reutiliza `PlanMap`/`MapFallback` y los tokens heredados. |
| Vitest | 4.x (ya fijado) | Doble de `Pool` por SQL y suites de integración con `TEST_DATABASE_URL`; pruebas puras en `packages/analysis/test`. |

Variables de entorno: se reutilizan `APP_TIMEZONE`, `TELEMETRY_RETENTION_MONTHS` (piso 36), `INTERNAL_API_TOKEN` y `API_BASE_URL`. No se agrega variable de entorno obligatoria. Las constantes `ANALYSIS_*` viven en `@geokontrol/core` y en `contract.yaml`. No se agrega `OSRM_BASE_URL` al worker ni al módulo `análisis`.

## Spine impact and deferred

### Enmiendas a `arch-spine-geokontrol.md` (aplicadas el 2026-12-17)

1. **`AD-14` — roles:** se registra que el `supervisor` suma `E08` en solo lectura y el `dueño` ya lo incluye; el guard web `/analisis` acepta `supervisor` y `dueno` y redirige a `vendedor`/`administrador` a su inicio de rol. La sesión y los cuatro roles no cambian.
2. **Contract Index, fila nueva:** «Resumen materializado planeado contra real y API de análisis» — dueño `E08`; consumidor `E06`; ruta canónica a este diseño y a [contract.yaml](contract.yaml) (`AD-59`..`AD-69`, ADR). Registra `analysis_trip_summaries` en el módulo `análisis`, estados `pendiente`/`en_calculo`/`listo`, congelamiento por componentes y API por viaje, lista y rango.
3. **Contract Index, filas existentes:** «Veredicto de continuidad por viaje» suma que `E08` lo lee guardado y congela su resumen con `trip_verdicts.frozen_at`; «Cargas, tramos y atribución de combustible» suma que `E08` copia el bloque extendido con `completeness`/`incompleteReasons`/estado de cálculo y `attributionKind` sin recalcular; «Ruta planeada del viaje y corredor de geocercas» remite a este diseño para la regla histórica de desvío (`AD-61`).
4. **Mapa de capacidades:** `E08` conserva módulo `análisis` + `telemetría` y suma las decisiones locales `AD-59`..`AD-69`; `E06` conserva `análisis` y su consumo de resumen se rige por `AD-67`.
5. **Decisiones diferidas / compuerta:** se agrega que la captura de la traza real de `E07` Fase 1 es compuerta de cierre de `E08-S1` y de `E08`; `E07` deja de ser «no bloquea a nadie» sin matiz.
6. **`AD-6`, `AD-10`, `AD-2`:** sin cambio de regla; `E08` los respeta y los cita. Sin conflicto con `AD-1`..`AD-58`.

### Cambios aplicados en el PRD padre (`prd-geokontrol.md`) el 2026-12-17

- `UJ-2`: el paso 1 mantiene al dueño como protagonista y suma que el supervisor recorre la misma vista en solo lectura.
- `E03`: anota que `E08` leerá hora y canal de captura de su evento de entrega cuando exista contrato; `E03` no bloquea a `E08` y `E08` no bloquea a `E03`.
- `E06`: depende también de `E08` por el resumen materializado y la API por rango; su paso 4 sigue siendo la comparación con el periodo anterior.
- `E07`: la captura de la traza real de Fase 1 es compuerta de cierre de `E08-S1` y de `E08`.
- `E08`: lo usan dueño y supervisor en solo lectura; guardado ampliado con ventana inicial de siete días y retención de tres años, solo carga, cancelados/excluidos no comparables, arribo `E05` con `E03` opcional, diferencia esperada separada del desvío geométrico, desglose por viaje y por pedido, resumen materializado por viaje con API para `E06` y compuerta de traza real de `E07` Fase 1.
- `Orden de arranque`: se matiza «`E07` no bloquea a nadie» con la compuerta de su Fase 1 sobre el cierre de `E08-S1`/`E08`.

### Deltas en contratos vecinos y documentos

- **`E04`:** no cambia su contrato ni su API pública; `E08` lee sus tablas y copia la completitud y los motivos. Si `E04` quisiera exponer la extensión en `GET /api/v1/fuel/trips/:id/attribution`, sería aditiva en una versión posterior sin bloquear `E08`.
- **`E05`:** no cambia su contrato; `E08` reutiliza `GET /api/v1/telemetry/trips/:id/track`, `trip_verdicts`, `geofence_events` y las constantes de histéresis. `E05` no crea eventos de parada para puntos atrasados.
- **`E03`:** nota de reserva en el contrato de `E08` (`deliveryEvent`); cuando `E03` se abra, su contrato puede decidir el tipo exacto del campo `evidence`.
- **`E02`/`E09`:** sin cambio; `E08` solo lee `trips`, paradas, pedidos y `trip_planned_routes`, y `E06`/`E08` reutilizan `GET /api/v1/fuel/units` de `E04`.
- **`apps/web`:** guard de `/analisis` para `supervisor` y `dueno`; redirección de `/analisis` a `/analisis/planeado-contra-real`; `vendedor` y `administrador` siguen fuera.
- **ADR:** [`adr-resumen-materializado-planeado-contra-real-y-congelamiento-por-componentes.md`](../../../../../docs/decisions/adr-resumen-materializado-planeado-contra-real-y-congelamiento-por-componentes.md).

### Diferido a `bmad-build`

- Nombres exactos de archivos y funciones dentro de `apps/api/src/analysis/` y `packages/analysis/src/`.
- Estructura de la vista web `apps/web/src/pages/analisis/` y componentes visuales sobre los tokens heredados de `DESIGN.md`.
- Pruebas de doble de `Pool` por coincidencia de SQL, pruebas puras de `@geokontrol/analysis` y casos de integración con `TEST_DATABASE_URL` que aplican la migración arriba y abajo.
- Fixture de aceptación de la traza real de `E07` Fase 1: ubicación exacta en el árbol de pruebas y formato de almacenamiento; hoy no existe.
- Textos exactos de `detail` por motivo: el contrato fija códigos, `scope` y textos por defecto de UX; el constructor los genera.
- Estrategia de relectura automática cada 10 s de la UI mientras `summaryStatus='en_calculo'`; no cambia el contrato.
- Ajuste del `pretest` de `apps/api` y `pnpm build` para compilar `@geokontrol/analysis` junto con `core`, `telemetry` y `fuel`.

### Diferido a otras épicas

- **`E03`:** contrato del evento de entrega (hora, canal, evidencia) y ruta positiva de `E08-REQ-26`.
- **`E06`:** informe mensual, comparación entre periodos y unidades, bandas `KR-2.1`/`KR-2.2`; consume `GET /api/v1/analysis/summaries` y agrega sin recalcular.
- **`E07`:** captura de la traza real en la puerta Fase 1 (`hoja-de-instalacion.md`); bloquea el cierre de `E08-S1` y de `E08`, no la construcción.
- **`E09`:** catálogos y parámetros; sin cambios por `E08`.

## Open questions

No quedan preguntas de producto abiertas que bloqueen la construcción: `E08-OQ-01`..`E08-OQ-07` están cerradas y aplicadas. Las compuertas pendientes son operativas y de calendario, no decisiones técnicas de `E08`.

| Supuesto de diseño | Valor adoptado | Qué cambia si se firma otro |
|---|---|---|
| `A-E08-1` semántica de `telemetry_corridor_width_m` | Distancia máxima a la polilínea (`distance <= width`), misma lectura que el código de `E05` y `AD-35`. | Cambiar la interpretación a ancho total solo afecta `evaluateCorridorDeviation` y el umbral de `E05`; no cambia esquema ni DTO. |
| `A-E08-2` umbral de puntos insuficientes | Menos de 2 puntos preferidos válidos: 0 → `sin_puntos_validos`; 1 → `puntos_insuficientes`. | Si se exige un mínimo distinto, cambia una constante de `@geokontrol/analysis` y de contrato; no cambia la tabla. |
| `A-E08-3` duración y salida de una salida de corredor | La salida confirmada inicia en el primer punto fuera; cierra en el primer punto dentro, en el último preferido válido o en `closed_at`, el que corresponda; distancia fuera suma haversine de puntos consecutivos dentro de la salida; `maxDistanceM` es la máxima distancia observada. | Un cambio de definición de distancia fuera altera solo el cálculo puro y las pruebas; los segmentos y el resumen se regeneran. |
| `A-E08-4` retención efectiva | `TELEMETRY_RETENTION_MONTHS` con piso 36; `retention.startDate` alineado al primer día del mes de `today` menos los meses configurados. | Si el dueño fija un plazo distinto o una fecha exacta diaria, cambia el helper de retención y la validación; no cambia la tabla. |
| `A-E08-5` `excludedAt` | `trip_verdicts.evaluated_at` de la fila `excluido`; `frozen_at` como respaldo si faltara. | Si `E05` agrega una columna `excluded_at` explícita, el DTO la prefiere sin migración de `E08`. |
| `A-E08-6` `summaryStatus` sin fila | La ausencia de fila se lee como `pendiente`; `en_calculo` solo existe mientras el reconciliador tiene la fila reclamada. | Si se quiere exponer `pendiente` como fila materializada, el reconciliador puede insertarla en el trigger sin cambiar el contrato de lectura. |
| `A-E08-7` extensión de DTO de `E04` | `E08` copia la completitud y los motivos en su resumen; no se cambia `TripFuelAttribution` de `E04` en esta pasada. | Si `E04` expone la versión extendida después, `E08` puede consumirla sin cambiar su DTO público. |
| Compuerta de traza real `E07` Fase 1 | Bloquea el paso a `done` de `E08-S1` y el cierre de `E08`; no bloquea construir dobles ni el contrato. | Si se decide diferir la captura, hace falta una `Decision:` fechada y explícita; no es una omisión. |
| Compuerta de contrato `E03` | La ruta positiva de `E08-REQ-26` se verifica cuando exista `E03`; la ausencia se prueba en `E08-S1`. | Si `E03` no se abre, `E08` funciona con `deliveryEvent = null` y no se bloquea. |
