---
title: 'Viaje incompleto, huecos estimados y reconciliación (E04-S3)'
type: feature
ticket: '3'
created: '2026-12-15'
status: built
baseline_revision: 'e84df8f5040ae6077835c7980669169e113478e7'
route: full
route_source: auto
risk: high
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

**Traces:** E04-REQ-47, E04-REQ-48, E04-REQ-49, E04-REQ-50, E04-REQ-51, E04-REQ-52, E04-REQ-53, E04-REQ-54, E04-REQ-55, E04-REQ-75; INV-9, INV-15; OKR-2

**Problem:** Un viaje con veredicto incompleto o sin veredicto no puede descartarse: sus kilómetros observados suman y cada hueco se estima con OSRM entre puntos reales, marcado como estimado. El tramo queda incompleto, no comparable y fuera del promedio; debe reconciliarse ante puntos atrasados y veredictos hasta congelarse.

**Approach:** Extender `@geokontrol/fuel` con detección de huecos por celdas de 10 min ancladas en `started_at`, estimación con adaptador OSRM inyectado, caché de huecos, reparto del estimado por corte temporal, comparación versionada y gancho `enqueueFuelRecalcForPoint`; en `apps/api` recalcular fuera de la transacción durante OSRM, persistir piezas/huecos/comparación, consumir y reprogramar la cola, congelar elegibles y exponer `POST /api/v1/internal/fuel/reconcile`; en `apps/worker` agregar `fuel-reconcile` cada 5 min bajo advisory lock; en `apps/web` mostrar huecos estimados/sin estimar, motivos, estado firme y conciliación.

## Boundaries & Constraints

**Always:** `INV-9` (incompleto marcado y no comparable), `INV-15` (sin columna de empresa), `INV-7` (reparto del tramo), OSRM solo en `apps/api` con `osrmClient.route` y fuera de la transacción de escritura; el veredicto guardado de E05 solo se lee y nunca se recalcula; `telemetry_points` no se escribe; la cuerda del hueco no se suma como observada; `ruta_disponible`/`fuera_de_cobertura` se cachean y `ruteo_no_disponible` no; la cola y caché viven en base; tramo abierto no calcula piezas/reparto y congelado no se modifica (`409 FUEL_SEGMENT_FROZEN`).

**Never:** no implementar administración de referencia por el administrador, vista global/promedio de flota ni presentación/estados por rol (historia 4.4); no cambiar la regla, umbral ni ventana de `trip_verdicts` de E05; no tocar el contrato interno `start-by-unit` de E02; no editar migraciones aplicadas; no agregar dependencias externas.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E04-REQ-47..49 | INCOMPLETE_GAP_ESTIMATE | Viaje `incompleto`/sin fila/`excluido`, puntos válidos preferidos antes y después de hueco de celdas 10 min ancladas en `started_at`, OSRM `ruta_disponible` | No se descarta; observado excluye la cuerda; hueco estimado con OSRM entre extremos, `estimated: true`, suma a `distanceEstimatedM`; `distanceM = observed + estimated`; reparto usa totales; caché guarda par de puntos | Sin error |
| E04-REQ-47..49,75 | COMPLETE_AND_SPLIT_GAP | Viaje `completo`; corte de llena dentro de hueco estimado | `completo` no estima huecos y usa solo observado; el estimado se parte por fracción temporal entre tramos y cada uno guarda su parte | Sin error |
| E04-REQ-48..52 | UNESTIMATED_GAPS | Hueco sin punto antes/después, OSRM `fuera_de_cobertura` o timeout; tramo con viaje incompleto/sin veredicto | Hueco en `unestimatedGaps` con motivo y 0 km; tramo `incompleto` con `hueco_sin_estimar` y motivo del viaje; atribuciones existen; comparación incompleta sin desviación | OSRM no responde no revierte el tramo |
| E04-REQ-48,49,53 | RETRY_BACKOFF_CACHE | Fallo transitorio OSRM y reintento posterior; mismo par de puntos | `ruteo_no_disponible` no se cachea, se cortan llamadas restantes, cola con 15/30/60 min (tope 60) y `attempts`; éxito agrega km, retira `hueco_sin_estimar`, borra solicitud; `ruta_disponible`/`fuera_de_cobertura` no se reconsultan | Solicitud reprogramada |
| E04-REQ-53,54 | LATE_POINT_AND_QUEUE | Punto atrasado aceptado por push y barrido E05; cambio de veredicto; `POST /internal/fuel/reconcile` | `enqueueFuelRecalcForPoint` coalesce `punto_atrasado` por tramo cerrado no congelado; trigger encola `veredicto`; endpoint con `X-Internal-Token` toma hasta 50 solicitudes/backfill o `segmentIds` 1..100, recalcula y borra cola; abiertos/congelados no se encolan | Sin token 401 `UNAUTHORIZED` |
| E04-REQ-55,54 | FREEZE | Tramo cerrado con viajes `trip_verdicts.frozen_at` (incluido `excluido`) sin cola; tramo sin viajes tras ventana `verdict_reconciliation_hours`; abierto/con viaje sin veredicto/con cola; `includeFreeze=false` | Congela elegibles escribiendo `frozen_at` y reporta `frozen`; sin viajes solo al cumplirse ventana heredada; abiertos/sin veredicto/pendientes no; `includeFreeze=false` no congela; triggers bloquean cambios y corrección responde 409 | Trigger y 409 |
| E04-REQ-53,55 | COMPARISON_VERSIONING | Tramo cerrado con y sin referencia; dos recálculos; congelamiento | Cada recálculo inserta versión nueva `is_current` y apaga anterior con referencia vigente o `sin_referencia`, consumo L/100 km, km/L y desviación solo si completo con referencia; viaja en resumen y detalle; al congelar queda fija y sin altas posteriores | Trigger bloquea altas |
| E04-REQ-50,53,55 | WORKER_BACKFILL | Tramos cerrados no congelados con `calculated_at IS NULL`; job `fuel-reconcile` cada 5 min bajo lock con `{}` | Job llama costura con `X-Internal-Token`; sin URL/token advierte y no llama; lote incluye backfill hasta 50 y no toca congelados; respuesta `recalculated/retried/frozen/failed`; fallo API deja cola | Fallo registrado, reintento siguiente ciclo |
| E04-REQ-49,51..55 | WEB_TRAMOS_GAPS | Tramo incompleto con huecos estimados/sin estimar, cerrado en conciliación y firme | Detalle separa observados + estimados, muestra `+ X.X km estimados`, `Ver huecos` con estimados y no estimados con motivo y `sin estimar`; incompleto con píldora/motivos, nota `No comparable a un tramo completo · fuera del promedio de flota`, sin desviación; en conciliación con pie y firme con `Firme desde <fecha hora>` | Estados carga/vacío/error conservados |

</frozen-after-approval>

## Code Map

- `packages/core/src/schemas.ts` — constantes de reconciliación/huecos y DTOs `ReconcileFuelRequest`/`ReconcileFuelResponse` (cuerpo omitido acepta `{}`).
- `packages/fuel/src/distance.ts` — detección de huecos por celdas de 10 min ancladas en `started_at`, `computePieceDistance` con adaptador OSRM, caché, corte temporal del estimado y exclusión de cuerda observada.
- `packages/fuel/src/comparison.ts` — `computeSegmentComparison` en L/100 km, desviación y motivos `sin_referencia`/`sin_consumo`.
- `packages/fuel/src/reconciliation.ts` — `enqueueFuelRecalcForPoint` compartido por `apps/api` y `apps/worker`.
- `apps/api/src/fuel/reconciliation.ts` — `recalculateSegment(s)`, `reconcileFuel`, `freezeEligibleSegments`, `insertComparisonVersion`, lote de solicitudes vencidas + backfill, reintentos 15/30/60 y congelamiento con `loadTrackingSettings`.
- `apps/api/src/fuel/loads.ts`, `routes.ts`, `segments.ts`, `app.ts` — recálculo tras la transacción de captura/corrección, comparación vigente en resumen/detalle, costura interna con `auth: 'internal'` y cliente OSRM inyectado.
- `apps/api/src/telemetry/routes.ts`, `apps/worker/src/sweep.ts` — gancho `enqueueFuelRecalcForPoint` en la misma transacción de `recalculateVerdictsForPoint`.
- `apps/worker/src/fuel-reconcile-client.ts`, `jobs/fuel-reconcile.ts`, `daily.ts`, `index.ts` — cliente HTTP con token, trabajo bajo `FUEL_RECONCILE_ADVISORY_LOCK_KEY`, programación cada 5 min.
- `apps/web/src/pages/combustible/SegmentDetailDrawer.tsx`, `TramosPanel.tsx`, `format.ts` — divulgación `Ver huecos`, motivos de hueco, nota de incompleto, comparación y estado firme.
- Pruebas nuevas/actualizadas: `packages/fuel/test/fuel.test.ts`, `apps/api/test/integration/e04-fuel-reconcile.test.ts`, `apps/api/test/integration/e04-fuel-segments.test.ts`, `apps/worker/test/fuel-reconcile.test.ts`, `apps/web/test/combustible-tramos.test.tsx`.

## Tasks & Acceptance

**Execution:**
- [x] Extender `@geokontrol/fuel` con huecos, estimación/caché, reparto temporal, comparación y encolado de punto atrasado.
- [x] Implementar reconciliación, comparación vigente, costura interna y congelamiento en `apps/api`.
- [x] Agregar trabajo `fuel-reconcile` y cliente interno en `apps/worker`.
- [x] Actualizar detalle/lista de `/combustible/tramos` para huecos, incompleto, conciliación y firme.
- [x] Cubrir con pruebas unitarias, integración PostgreSQL y componente web; registrar diferidos restantes.

**Acceptance Criteria:**
- [x] E04-REQ-47..49: WHEN un viaje no es `completo` y tiene hueco, the system shall estimar con OSRM entre puntos reales marcándolo estimado y excluyendo la cuerda.
- [x] E04-REQ-50..52: WHEN el tramo tiene viaje incompleto/sin veredicto, the system shall calcularlo, marcarlo incompleto con motivos y dejarlo no comparable sin desviación.
- [x] E04-REQ-53..54: WHEN llegan puntos atrasados o cambian veredictos antes de congelar, the system shall encolar/coalescer y recalcular con la ventana heredada.
- [x] E04-REQ-55: WHEN los veredictos están congelados o vence la ventana sin viajes, the system shall fijar el tramo y bloquear cambios posteriores.
- [x] E04-REQ-75: WHEN un tramo cerrado incluye viajes incompletos/sin veredicto, the system shall conservar atribución a todos los viajes.
- [x] INV-9/INV-15/OKR-2: la comparación vigente conserva referencia y el tramo incompleto sigue fuera de promedio y marcado.

## Implementation Notes

- Los huecos se detectan sobre celdas de `COVERAGE_CELL_MINUTES = 10` ancladas en `trip.started_at`; la distancia estimada se asigna a cada pieza con asignación acumulativa `F(t)=round(D·(t-from)/(to-from))` para que un corte dentro del hueco reparta sin perder metros.
- La caché `fuel_gap_estimates` se lee por pares de puntos del viaje y solo se escriben nuevos resultados estables (`ruta_disponible`, `fuera_de_cobertura`). Un `ruteo_no_disponible` activa un cortacircuitos por corrida y reprograma la cola con espera 15/30/60 min.
- `recalculateSegment` separa lectura + OSRM de la transacción corta de escritura; captura/corrección reconstruyen en su transacción y recalcular después del commit. Cada recalculamiento congela/actualiza piezas, persiste huecos y agrega una versión de comparación; el congelamiento agrega la versión final antes de escribir `frozen_at`.
- El lote interno combina solicitudes vencidas y tramos cerrados no congelados con `calculated_at IS NULL` hasta `FUEL_RECONCILE_BATCH_SIZE = 50`; luego congela elegibles salvo `includeFreeze: false`.
- `@geokontrol/fuel` ahora exporta `enqueueFuelRecalcForPoint`; `apps/worker` depende del paquete y su `pretest` lo compila.

## Plan Change Log

- 2026-12-15 — Plan redactado y ejecutado en la misma sesión por instrucción explícita del usuario de construir la historia, verificar y hacer commit en `main`; la historia queda en `built`.

## Review Triage Log

- 2026-12-15 — Revisión `bmad-review` con lentes adversarial, edge-case-hunter y verification-gap sobre `e2209bf`. Parches críticos aplicados: (1) el congelamiento de tramos sin piezas exige que no existan viajes no cancelados que solapen el intervalo, evitando congelar como `sin_viajes` un tramo con viajes aún sin pieza; (2) el recálculo captura una instantánea temporal de la base y solo borra la solicitud de cola anterior a ella, y valida `updated_at` bajo lock para no pisar cambios concurrentes; (3) un fallo de recálculo posterior a captura/corrección deja solicitud de reintento `carga`/`correccion`; (4) la cuerda de un hueco de borde ya no se suma como observada y los huecos fuera de la pieza no consultan OSRM ni activan `routeUnavailable`; (5) `enqueueFuelRecalcForPoint` reinicia `attempts` en una señal nueva, se usa la constante `FUEL_RECONCILE_SEGMENT_IDS_MAX`, y la UI dejó de mostrar `+ 0.0 km estimados` en tramos completos y eliminó copy duplicado de incompleto. Pruebas nuevas: escalada 15/30/60/tope, bloqueo de congelamiento por cola y veredicto no congelado, backfill real sin cola, encolado desde el barrido del worker, congelamiento de tramo sin calcular con comparación versión 1, huecos de borde/pieza en `@geokontrol/fuel`, timeout del cliente del worker y comparación web completa/incompleta. Diferidos registrados en `deferred-work.md`: timeout/lock servidor del worker, invalidación/versión de caché OSRM y dead-letter de reintentos, presupuesto síncrono de captura y presentación de hueco parcial.

## Design Notes

- La comparación se escribe en cada recálculo y al congelar con la referencia vigente de `units`; sin referencia o sin consumo agrega `sin_referencia`/`sin_consumo` y queda `isComplete=false`.
- La UI no convierte unidades ni estima huecos: solo presenta los DTO y divulgación de huecos.

## Verification

**Commands:**
- `pnpm -r typecheck` — 2026-12-15 20:41:23–20:42:08: limpio (6 proyectos).
- `pnpm build` — 2026-12-15 20:41:23–20:42:22: limpio (solo warnings conocidos de Zod/chunk de Vite).
- `pnpm --filter @geokontrol/core test` — 2026-12-15 20:42:29–20:42:38: 23/23.
- `pnpm --filter @geokontrol/telemetry test` — 2026-12-15 20:42:29–20:42:39: 200/200 (11 archivos).
- `pnpm --filter @geokontrol/fuel test` — 2026-12-15 20:42:29–20:42:39: 11/11.
- `pnpm --filter @geokontrol/worker test` — 2026-12-15 20:42:44–20:43:37: 66/66 (6 archivos, incluido `fuel-reconcile.test.ts`).
- `pnpm --filter @geokontrol/web test` — 2026-12-15 20:42:44–20:43:50: 212/212 (10 archivos, incluido `combustible-tramos.test.tsx` 8/8).
- `pnpm --filter @geokontrol/api test` con `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable` — 2026-12-15 20:43:54–20:46:46: 22 archivos, 336/336; incluye `integration/e04-fuel-reconcile.test.ts` (8/8) y `integration/e04-fuel-segments.test.ts`; no apareció el fallo conocido de reloj de E02-S5.

**Post-review patches (2026-12-15):**
- `pnpm -r typecheck` — 20:58:50–20:59:15: limpio (6 proyectos).
- `pnpm --filter @geokontrol/fuel test` — 20:59:01–20:59:04: 13/13.
- `pnpm --filter @geokontrol/worker test` — 20:59:22–20:59:26: 67/67.
- `pnpm --filter @geokontrol/web test -- combustible-tramos.test.tsx` — 20:59:01–20:59:18: 9/9.
- `pnpm --filter @geokontrol/api test` con PostgreSQL desechable 55432 — 21:00:06–21:02:54: 22 archivos, 338/338 (incluye `e04-fuel-reconcile.test.ts` 10/10).
