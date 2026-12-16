---
title: 'Cerrar los diferidos de UI de combustible'
type: feature
ticket: 'story-cerrar-diferidos-de-ui-de-combustible'
created: '2026-12-16'
status: 'built'
baseline_revision: '685a12ff5b55774b0d7777ee3e593b5cf5b3cb09'
route: 'full'
route_source: 'auto'
risk: 'low'
review: 'quick'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md'
  - 'apps/web/src/pages/combustible/TramosPanel.tsx'
  - 'apps/web/src/pages/combustible/CargasPanel.tsx'
  - 'apps/web/src/pages/combustible/VistaGlobalPanel.tsx'
  - 'apps/web/src/pages/combustible/LoadDetailDrawer.tsx'
  - 'apps/web/src/pages/combustible/SegmentDetailDrawer.tsx'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06, REQ-07, INV-7, INV-9, INV-15

**Problem:** La UI de Combustible deja diferidos de E04: los selectores de unidad tragan el error de `/fuel/units`, el enlace `?load=` no abre el detalle, la Vista global rotula un cerrado anterior como último cuando hay uno posterior sin calcular, el detalle no explica un hueco partido y la corrección solo descubre un tramo firme al recibir `409`.

**Approach:** Completar solo la capa web consumiendo los DTO actuales: estado de error con `Reintentar` en los tres selectores, lectura de `?load=` en Cargas con mensaje exacto ante `404 FUEL_LOAD_NOT_FOUND`, aviso de cerrado posterior sin calcular en Vista global, nota de porción/distancia asignada en huecos partidos y consulta preventiva de `GET /fuel/segments/:id` al abrir `Corregir carga`, conservando el `409` como respaldo.

## Boundaries & Constraints

**Always:** `INV-7` (reparto exacto; la UI muestra lo recibido), `INV-9` (comparación y referencia conservadas; no recalcular en cliente), `INV-15` (escritura solo `supervisor`; dueño lectura; administrador fuera). Consumir los DTO actuales sin cambiar contratos del API ni convertir unidades. La etiqueta exacta es `Último tramo evaluado`. Ante `404 FUEL_LOAD_NOT_FOUND` mostrar `La carga ya no está disponible.` y permanecer en la lista.

**Never:** No tocar backend, esquemas, migraciones ni pruebas de integración. No convertir km/L a L/100 km ni recalcular desviaciones/comparaciones. Fuera de alcance: instantánea consistente del detalle de tramo y endurecimiento de `overview` (ticket backend aparte).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01 | UNIT_ERROR_RETRY | `GET /fuel/units` falla una vez en Tramos, Cargas o Vista global | Selector muestra error y `Reintentar`; al reintentar con éxito aparecen las unidades, incluidas inactivas | El error no deja el selector como «sin unidades» |
| REQ-02 | LOAD_DEEP_LINK | `/combustible/cargas?load=<id>` con carga existente y con `404 FUEL_LOAD_NOT_FOUND` | Abre el detalle de la carga; con 404 muestra `La carga ya no está disponible.` y permanece en la lista | `404` se muestra como mensaje exacto |
| REQ-03 | LATER_UNEVALUATED | Unidad con `latestSegment` anterior a un cerrado posterior `sin_calcular` en `incompleteSegments` | La celda de último tramo muestra `Último tramo evaluado` y avisa que hay un cerrado posterior sin calcular | Sin falsa etiqueta de último cerrado |
| REQ-04 | SPLIT_GAP | Detalle de tramo con porción distinta de `completa` y huecos | El texto indica que es la porción del intervalo completo y muestra la distancia asignada al tramo | No confunde con hueco completo |
| REQ-05 | FROZEN_PREVENTIVE | `Corregir carga` con `segmentId` y `GET /fuel/segments/:id` devuelve `isFrozen = true` | Métricas (hora, litros, costo, tanque) bloqueadas antes de enviar; nota y foto editables | No se envía PATCH de métricas |
| REQ-06 | FROZEN_FALLBACK | Fallo de la consulta preventiva y `PATCH` responde `409 FUEL_SEGMENT_FROZEN` | Se conserva el bloqueo y la franja de error; solo nota y foto siguen editables | `409` sigue siendo respaldo |

</frozen-after-approval>

## Code Map

- `apps/web/src/pages/combustible/TramosPanel.tsx` — `loadUnits` hace `catch { setUnits([]) }`; añadir `unitsError` y bloque de error con botón `Reintentar` junto al selector `Unidad`.
- `apps/web/src/pages/combustible/CargasPanel.tsx` — `loadFilterUnits` traga el error; añadir `unitsError`/reintento. No usa `useSearchParams`: añadir enlace profundo `?load=` con ref anti-repetición y normalizar `404 FUEL_LOAD_NOT_FOUND` a `La carga ya no está disponible.`.
- `apps/web/src/pages/combustible/VistaGlobalPanel.tsx` — `loadUnits` traga error; añadir error/reintento. La tabla usa `overview.incompleteSegments` para detectar segmento del mismo `unitId` con `comparison === null` y `closedAt` posterior a `latestSegment.closedAt`; mostrar `Último tramo evaluado` y aviso de cerrado posterior sin calcular en celda y resumen seleccionado.
- `apps/web/src/pages/combustible/SegmentDetailDrawer.tsx` — las porciones partidas ya usan `SEGMENT_PORTION_LABELS/NOTES`; añadir nota cuando `trip.portion !== 'completa'` y haya huecos, indicando porción del intervalo completo y distancia asignada (`gap.distanceM` ya se pinta).
- `apps/web/src/pages/combustible/LoadDetailDrawer.tsx` — `startEditing` pone `frozenLocked=false`; consultar `api.getFuelSegment(load.segmentId ?? detail.segment?.id)` al abrir edición, con secuencia para evitar respuestas tardías; si `res.segment.isFrozen`, activar `frozenLocked`. Si falla, ignorar y dejar que `409 FUEL_SEGMENT_FROZEN` bloquee.
- `apps/web/src/lib/api.ts` — ya expone `getFuelSegment`, `getFuelLoad`, `listFuelUnits`; no modificar.
- `apps/web/test/combustible.test.tsx`, `combustible-tramos.test.tsx`, `combustible-global.test.tsx` — ampliar mocks (`failUnitsOnce`, detalle GET que pueda devolver `Response`, `GET /fuel/segments/:id` para preventivo) y añadir casos sin reescribir aserciones válidas.

## Tasks & Acceptance

**Execution:**
- [x] `apps/web/src/pages/combustible/TramosPanel.tsx` — error y reintento de unidades — REQ-01.
- [x] `apps/web/src/pages/combustible/CargasPanel.tsx` — error/reintento de unidades y enlace profundo `?load=` con 404 exacto — REQ-01, REQ-02.
- [x] `apps/web/src/pages/combustible/VistaGlobalPanel.tsx` — error/reintento de unidades y etiqueta/aviso de último tramo evaluado — REQ-01, REQ-03.
- [x] `apps/web/src/pages/combustible/SegmentDetailDrawer.tsx` — nota de hueco partido con porción y distancia asignada — REQ-04.
- [x] `apps/web/src/pages/combustible/LoadDetailDrawer.tsx` — consulta preventiva de tramo firme al abrir corrección — REQ-05, REQ-06.
- [x] `apps/web/test/combustible.test.tsx` — pruebas de error/reintento de unidades, enlace profundo existente/404 y bloqueo preventivo con consulta exitosa, conservando respaldo 409.
- [x] `apps/web/test/combustible-tramos.test.tsx` — pruebas de error/reintento de unidades y nota de hueco partido.
- [x] `apps/web/test/combustible-global.test.tsx` — pruebas de error/reintento de unidades y `Último tramo evaluado` con aviso.

**Acceptance Criteria:**
- REQ-01: WHEN `GET /api/v1/fuel/units` falla, the web shall show an error with `Reintentar` in each `Unidad` selector and reload units (including inactive) on retry.
- REQ-02: WHEN `/combustible/cargas?load=<id>` is opened, the web shall open the load detail, or show `La carga ya no está disponible.` and stay on the list on `404 FUEL_LOAD_NOT_FOUND`.
- REQ-03: WHEN a unit has a later closed `sin_calcular` segment, the `Por unidad` table shall label the shown segment `Último tramo evaluado` and warn about the later uncalculated closed segment.
- REQ-04: WHEN a segment trip is a split portion with gaps, the detail shall state it is the portion of the full interval and show the assigned distance.
- REQ-05: WHEN `Corregir carga` opens with a `segmentId` whose segment has `isFrozen = true`, the metrics fields shall be locked before submitting.
- REQ-06: WHEN the preventive segment query fails, the existing `409 FUEL_SEGMENT_FROZEN` handling shall still lock metrics and preserve the note/photo path.
- REQ-07: The Combustible web component suites shall pass with typecheck and build clean.

## Implementation Notes

Implementado directamente tras la investigación; el dueño del encargo pre-autorizó construir, verificar y confirmar en `main`.

- Revisión quick: se corrigieron los tres hallazgos (ventana de la consulta preventiva con `segmentCheckPending`, altura `36 px` de los tres `Reintentar` y estado vacío de Cargas con detalle standalone). Se añadió la prueba de enlace profundo `?load=` ausente de una lista vacía.
- Verificación final (2026-12-16): `pnpm -r typecheck` 11:45:23–11:48:11; `pnpm build` 11:45:23–11:48:42; `pnpm --filter @geokontrol/web test` 11:48:48–11:50:26 (12 archivos, 243 pruebas); `pnpm --filter @geokontrol/api test` 11:33:54 en adelante (14 archivos/215 pruebas, 11 de integración omitidos sin `TEST_DATABASE_URL`, sin tocar pruebas de integración).

## Plan Change Log

## Review Triage Log

- Review quick, 2026-12-16:
  - `apps/web/src/pages/combustible/LoadDetailDrawer.tsx` — la consulta preventiva era asíncrona y las métricas seguían editables antes de `isFrozen` — verdict: `medium`; route: `patch`; evidence: confirmed in diff; fixed with `segmentCheckPending` disabling metric fields and submit until resolution, preserving `409` fallback.
  - `apps/web/src/pages/combustible/{CargasPanel,TramosPanel,VistaGlobalPanel}.tsx` — botones `Reintentar` con `min-h-[30px]` — verdict: `low`; route: `patch`; evidence: contradice el mínimo de 36 px de `EXPERIENCE.md`; fixed to `min-h-[36px]`.
  - `apps/web/src/pages/combustible/CargasPanel.tsx` — `showEmpty` no excluía `standaloneDetail` — verdict: `medium`; route: `patch`; evidence: confirmado; fixed empty state/table + test for deep link absent from empty list.

## Design Notes

Se mantiene la repetición mínima de los bloques de error de unidades en los tres paneles porque cada filtro tiene layout propio; no se introduce componente compartido fuera del alcance de este ticket. La detección de cerrado posterior usa `overview.incompleteSegments` ya presente en el DTO, sin cambios de contrato. La consulta preventiva de tramo firme reutiliza `api.getFuelSegment` y no bloquea la edición si falla, preservando el `409` como autoridad.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: sin errores.
- `pnpm build` -- expected: build limpio.
- `pnpm --filter @geokontrol/web test` -- expected: todas las pruebas web pasan, incluidas las de Combustible.
- `pnpm --filter @geokontrol/api test` -- expected: suite de API afectada/compilada pasa (sin cambios de integración).
