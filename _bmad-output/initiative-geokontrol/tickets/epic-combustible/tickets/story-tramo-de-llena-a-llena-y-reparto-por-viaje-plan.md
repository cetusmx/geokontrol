---
title: 'Tramo de llena a llena y reparto por viaje (E04-S2)'
type: feature
ticket: '2'
created: '2026-12-15'
status: built
baseline_revision: '86e02e76b87adc97816520ff9d79ea1f21a4cc0b'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible.md
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/prd-epic-combustible/prd-epic-combustible.md
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/mockups/combustible-1.html
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E04-REQ-26, E04-REQ-27, E04-REQ-28, E04-REQ-29, E04-REQ-30, E04-REQ-31, E04-REQ-32, E04-REQ-33, E04-REQ-34, E04-REQ-35, E04-REQ-36, E04-REQ-37, E04-REQ-38, E04-REQ-39, E04-REQ-40, E04-REQ-41, E04-REQ-42, E04-REQ-43, E04-REQ-44, E04-REQ-45, E04-REQ-46, E04-REQ-75; INV-7, INV-9, INV-15; OKR-2

**Problem:** La historia 4.1 deriva los tramos y sus totales, pero todavía no reparte litros y costo entre los viajes del intervalo ni expone tramos y detalle en `/combustible`.

**Approach:** Extraer la matemática pura a `@geokontrol/fuel` (tramos, selección de piezas, distancia observada con corte interpolado, reparto en centésimas y conversión), calcular y guardar la atribución de cada tramo cerrado en `apps/api` leyendo el veredicto guardado sin recalcularlo, exponer `GET /fuel/segments`, `GET /fuel/segments/:id` y `GET /fuel/trips/:id/attribution`, y construir la pestaña Tramos con detalle y reparto rotulado «reparto del tramo».

## Boundaries & Constraints

**Always:** `INV-7` (toda atribución es `reparto_del_tramo`), `INV-9` (completitud y motivos persisten con el dato), `INV-15` (sin columna de empresa); litros y costo = parciales intermedias + llena de cierre sin la de apertura; km desde puntos preferidos válidos (`classifyPreferred`, `haversineMeters`), nunca desde OSRM ni odómetro; viajes con salida real en `[opened_at, closed_at)`, de todos los tipos, no cancelados, más la continuación posterior a la apertura; corte interpolado por tiempo; reparto exacto en centésimas con restos mayores y empate determinista; `trip_verdicts` solo se lee; tramo abierto no calcula reparto; roles de lectura `supervisor` y `dueno`.

**Never:** no convierte ni recalcula en la UI; no usa la ruta planeada de OSRM; no implementa viaje incompleto/huecos estimados/reconciliación/congelamiento (historia 4.3), ni referencia/comparación/vista global/administración (historia 4.4); no modifica `trip_verdicts`, `telemetry_points`, `trips` ni migraciones aplicadas; no agrega dependencias externas.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E04-REQ-26..34 | SEGMENT_SEQUENCE | Parcial previa, llena 1, dos parciales, llena 2 | Primera llena abre tramo; parcial previa fuera; intermedias acumulan; segunda cierra y abre siguiente; litros/costo = parciales + cierre sin apertura | Sin error |
| E04-REQ-35..38 | SEGMENT_TRIPS | Viajes de entrega, especial y solo carga con salida en el intervalo + viaje fuera | Entran todos los tipos dentro del intervalo; km por trayectoria preferida válida; km del tramo = suma | Sin error |
| E04-REQ-39 | OBSERVED_DISTANCE | Viaje con recorrido observado distinto de la ruta planeada OSRM | La atribución usa la distancia observada de telemetría | Sin error |
| E04-REQ-40..42 | SPLIT_TRIP | Llena con viaje abierto y puntos antes/después | Viaje partido por interpolación en la hora de la carga; km previos al tramo que cierra y posteriores al que abre; piezas visibles en detalle | Sin error |
| E04-REQ-43..45,75 | ATTRIBUTION | Tramo cerrado con tres viajes de km distintos | Cada viaje recibe litros/costo proporcionales guardados, marcados `reparto_del_tramo`; suma exacta al centavo; todos los viajes con atribución | Sin error |
| E04-REQ-46 | STORED_VERDICT | Viaje con fila en `trip_verdicts` | El reparto copia el veredicto guardado sin recalcular ni escribir `trip_verdicts` | Sin error |
| E04-REQ-44 | WEB_TRAMOS | `/combustible/tramos` con tramo cerrado, abierto y lista vacía; error de red | Lista y detalle con totales/estado y «reparto del tramo»; abierto sin reparto; estados de carga, vacío y error | Franja danger con Reintentar |

</frozen-after-approval>

## Code Map

- `packages/fuel/` — paquete workspace nuevo con la matemática pura (`segments`, `distance`, `attribution`, `conversion`); depende de `@geokontrol/core` y `@geokontrol/telemetry`.
- `apps/api/src/fuel/segment-rebuild.ts`, `loads.ts` — mover la derivación a `@geokontrol/fuel`; `rebuildUnitSegments` devuelve los tramos cerrados afectados y la captura/corrección dispara su recálculo fuera de la transacción.
- `apps/api/src/fuel/segments.ts`, `routes.ts` — calcular/persistir piezas y atribución de tramos cerrados; listar tramos, detalle y atribución de viaje.
- `packages/core/src/schemas.ts` — DTOs y schemas Zod de tramos, piezas, atribución y filtros.
- `packages/fuel/test/fuel.test.ts`, `apps/api/test/fuel-core.test.ts`, `apps/api/test/integration/e04-fuel-segments.test.ts` — pruebas unitarias del paquete y de integración PostgreSQL.
- `apps/web/src/lib/api.ts`, `pages/CombustiblePage.tsx`, `pages/combustible/TramosPanel.tsx`, `SegmentDetailDrawer.tsx`, `format.ts` — pestaña Tramos y detalle.
- `apps/web/test/combustible-tramos.test.tsx` — estados, reparto, tramo abierto e incompletos.
- `apps/api/package.json`, `package.json`, `infra/Dockerfile` — compilar y empaquetar `@geokontrol/fuel`.

## Tasks & Acceptance

**Execution:**
- [x] `packages/fuel` — crear paquete y extraer derivación, distancia interpolada, reparto y conversión.
- [x] `packages/core/src/schemas.ts` — agregar schemas/DTOs de tramos y atribución.
- [x] `apps/api/src/fuel` y `routes.ts` — recalcular tramos cerrados, guardar atribución y exponer endpoints.
- [x] `apps/web/src` — implementar pestaña Tramos con lista, filtros, detalle y reparto.
- [x] Pruebas y configuración de workspace/Docker.

**Acceptance Criteria:**
- [x] E04-REQ-26..34: WHEN se registran llenas y parciales, the system shall derivar los tramos con litros y costo de parciales + cierre sin apertura y parciales previas fuera.
- [x] E04-REQ-35..38: WHEN un tramo cerrado tiene viajes de la unidad con salida real en el intervalo, the system shall incluir todos los tipos y calcular sus km con puntos preferidos válidos.
- [x] E04-REQ-39: WHEN la ruta observada difiere de la planeada, the system shall usar solo la observada de telemetría.
- [x] E04-REQ-40..42: WHEN una llena parte un viaje abierto, the system shall interpolar el corte y asignar cada parte a su tramo.
- [x] E04-REQ-43..45,75: WHEN el tramo se cierra, the system shall guardar atribución proporcional a todos los viajes, exacta al centavo y marcada `reparto_del_tramo`.
- [x] E04-REQ-46: WHEN se calcula el reparto, the system shall leer el veredicto guardado sin recalcularlo ni escribir `trip_verdicts`.
- [x] E04-REQ-44: WHEN se consulta Tramos, the system shall mostrar totales, estado y «reparto del tramo», sin reparto en abiertos, con estados de carga, vacío y error.

## Implementation Notes

- Se creó `packages/fuel` (`@geokontrol/fuel`) y se trasladó ahí la derivación de tramos (`segments.ts`, antes en `apps/api/src/fuel/segment-rebuild.ts`), además de `computeObservedDistance`, `distributeAttribution` y `l100kmToKmPerL`. Se actualizaron `apps/api/package.json` (`pretest` y dependencia), el script `test` raíz, `pnpm-lock.yaml` y `infra/Dockerfile`.
- `apps/api/src/fuel/segments.ts` recalcula los tramos cerrados no congelados al capturar/corregir cargas: selecciona viajes con salida real en `[opened_at, closed_at)` más continuaciones, lee puntos con ±90 s de vecinos (y el primer punto posterior al corte si el viaje sigue abierto), aplica `classifyPreferred`/`haversineMeters`, interpola cortes por tiempo, copia el veredicto guardado de `trip_verdicts` sin escribir ni recalcular, reparte en centésimas con restos mayores y guarda `attribution_kind = 'reparto_del_tramo'`. El tramo abierto solo acumula totales.
- Se agregaron los schemas/DTOs de tramos en `packages/core/src/schemas.ts` y las rutas `GET /api/v1/fuel/segments`, `GET /api/v1/fuel/segments/:id` y `GET /api/v1/fuel/trips/:id/attribution` con lectura `supervisor`/`dueno`; `comparison` viaja `null` hasta la historia 4.4.
- La web reemplaza el marcador de Tramos por `TramosPanel` y `SegmentDetailDrawer`: filtros, cursor, estados de carga/vacío/error, sección de incompletos, detalle en línea, cargas por rol, piezas partidas y reparto rotulado «reparto del tramo»; el tramo abierto no muestra reparto. Se conserva la entrada por defecto en Cargas para no romper 4.1; la entrada por rol y la vista global quedan para 4.4.
- Pruebas: `packages/fuel/test/fuel.test.ts` (5), `apps/api/test/fuel-core.test.ts` actualizado, `apps/api/test/integration/e04-fuel-segments.test.ts` (4, incluye viaje abierto partido por dos llenas, ruta planeada OSRM distinta, veredicto guardado sin escritura y roles/cursor), y `apps/web/test/combustible-tramos.test.tsx` (5).

## Plan Change Log

## Review Triage Log

- 2026-12-15 — Revisión `quick` sobre el diff (un solo lente). Hallazgos reales y parchados: (1) en viaje todavía abierto al cierre, la ventana de puntos no traía el primer punto posterior al corte si quedaba a más de 90 s, truncando la interpolación; se agrega la consulta del primer punto posterior y la prueba de integración usa un viaje `en_curso` con `closed_at = NULL`. (2) `TramosPanel` mostraba «Cargando tramos…» tras cargar una lista sin tramos principales (solo incompletos o error); se corrige el placeholder y se omite la tabla principal cuando corresponde. (3) El detalle sin viajes elegía `sin_km` por distancia 0 aunque el motivo persistido fuera `sin_viajes`; se prioriza el motivo guardado. (4) Un enlace profundo a un tramo fuera de la página listada no pintaba el detalle; se añade sección de detalle independiente. (5) Un tramo cerrado sin comparación mostraba «Se calcula al cerrar»; ahora muestra «—». (6) El mensaje de franja por tramo inexistente ahora es siempre «El tramo ya no está disponible.». (7) El estado vacío del supervisor ofrece «＋ Capturar carga». Sin diferidos nuevos.
- 2026-12-15 — Segunda pasada `bmad-review` (adversarial, edge-case-hunter, verification-gap). Parches críticos aplicados: recálculo dentro de la misma transacción de captura/corrección (sin ventana post-commit inconsistente) y recálculo de tramos cerrados previos con `calculated_at IS NULL` cuando se toca la unidad; puntos posteriores acotados para viajes abiertos; filtro SQL de cargas del tramo y error de integridad si faltan fronteras; rechazo `400` de rango `from > to`; tipo único `FuelTripPortionValue`; enlaces profundos reactivos, detalle independiente sin vacío contradictorio, error 404 vs transitorio con reintento, fallo de paginación sin reiniciar la lista, y estados `sin_calcular`/comparación nula en UI. Pruebas nuevas: corrección de carga con regeneración de atribución, viajes cancelados, `sin_viajes`/`sin_km`, veredictos `incompleto`/`excluido`, `despues_de_apertura`, atribución multi-tramo, 403 en detalle/atribución, rango invertido, punto inválido y separación web de incompletos. Lo de reconciliación de puntos atrasados/veredictos, cola `fuel_segment_recalc_requests` y backfill masivo queda en la historia 4.3.

## Design Notes

- El reparto usa centésimas enteras y restos mayores con empate por `tripId`; `shareRatio` se formatea a 8 decimales.
- La distancia por pieza carga puntos con ±90 s de vecinos, aplica `classifyPreferred`, conserva preferidos válidos y suma haversine con interpolación temporal en los cortes.
- El tramo abierto solo actualiza totales; los cerrados no congelados recalculan piezas y atribución al capturar/corregir cargas.

## Verification

**Commands:**
- `pnpm -r typecheck` — 2026-12-15 19:12:05–19:12:45: limpio (6 proyectos).
- `pnpm build` — 2026-12-15 19:12:49–19:13:49: limpio (solo warnings conocidos de Zod/chunk de Vite).
- `pnpm --filter @geokontrol/core test` — 2026-12-15 19:19:47–19:20:10: 23/23.
- `pnpm --filter @geokontrol/telemetry test` — 2026-12-15 19:19:47–19:20:11: 200/200 (11 archivos).
- `pnpm --filter @geokontrol/fuel test` — 2026-12-15 19:19:47–19:20:11: 5/5.
- `pnpm --filter @geokontrol/worker test` — 2026-12-15 19:19:47–19:20:50: 60/60 (5 archivos).
- `pnpm --filter @geokontrol/web test` — 2026-12-15 19:19:47–19:21:40: 210/210 (10 archivos, incluido `combustible-tramos.test.tsx`).
- `pnpm --filter @geokontrol/api test` con `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable` — 2026-12-15 19:13:54–19:19:35: 21 archivos, 328/328; incluye `integration/e04-fuel-segments.test.ts` (7/7) y no apareció el fallo conocido de reloj de E02-S5.
