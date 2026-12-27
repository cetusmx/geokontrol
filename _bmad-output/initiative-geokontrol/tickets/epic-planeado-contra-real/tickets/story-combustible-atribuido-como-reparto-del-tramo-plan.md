---
title: 'Combustible atribuido como reparto del tramo'
type: feature
ticket: '2'
created: '2026-12-17'
status: done
baseline_revision: '206c0d856d90ad554fea423a0591d36ff8012344'
route: full
route_source: auto
risk: medium
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/epic-planeado-contra-real.md
  - _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/prd-epic-planeado-contra-real/prd-epic-planeado-contra-real.md
  - _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/arch-epic-planeado-contra-real.md
  - _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/ux-epic-planeado-contra-real/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/ux-epic-planeado-contra-real/mockups/analisis-1.html
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible.md
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E08-REQ-06, E08-REQ-37, E08-REQ-38, E08-REQ-39, E08-REQ-40, E08-REQ-41, E08-REQ-56, E08-REQ-62; OKR-1; INV-7, INV-9, INV-15

**Problem:** La historia 8.1 dejó una base del bloque `fuel` y su UI, pero no cubre con pruebas ni completa los estados finos de atribución guardada en E04: falta detectar recálculo junto a piezas existentes, la UI marca «sin atribución» como incompleto/no comparable y no hay pruebas de integración ni de componente de los cuatro estados, incompleto y rótulo literal.

**Approach:** Completar `shapeFuelAttribution` y el bloque `fuel` de la ficha leyendo solo `fuel_segment_trips`, `fuel_segments` y `fuel_segment_recalc_requests` de E04 sin recalcular ni escribir; ajustar `FuelSection` para los estados `con_atribucion`, `sin_atribucion`, `tramo_abierto`, `atribucion_en_calculo` e incompleto; añadir pruebas unitarias, integración PostgreSQL y componente web.

## Boundaries & Constraints

**Always:** `INV-7` cada litro y costo atribuido lleva `attributionKind = 'reparto_del_tramo'` y el rótulo literal «(reparto del tramo)»; `INV-9` si cualquier tramo atribuido es incompleto se copian `segmentCompleteness`, `segmentIncompleteReasons`, `segmentFrozenAt` y el total queda incompleto y no comparable conservando valores disponibles; `INV-15` límite por despliegue sin columna de empresa. E08 solo lee fuentes de E04 y escribe `analysis_trip_summaries`; decimales de litros/costo como cadenas de dos decimales y `shareRatio` de ocho; «sin atribución» sin 0 L ni $0.00; tramo `sin_calcular` o con solicitud pendiente (`dead_lettered_at IS NULL`) es «atribución en cálculo»; tramo abierto aplicable es `tramo_abierto`, distinto de `sin_atribucion`; la vista sigue en solo lectura y relee sin calcular.

**Never:** recalcular reparto, litros, costo o participación; modificar E04/E05, sus tablas, endpoints o migraciones aplicadas; tocar tiempo, pedidos, corredor o veredicto (historia 1); implementar reconciliación, congelamiento por componentes o API por rango de historia 3; agregar acciones de edición o disparar recalculo desde la UI; marcar la historia `done`.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E08-REQ-06,37,38,39 | Atribución guardada | Viaje con una o varias piezas cerradas, incluido solo carga e incompleto | Ficha muestra ítems por tramo y total desde E04 sin recalcular, decimales de dos, `shareRatio`, porción, `attributionKind = 'reparto_del_tramo'` y «(reparto del tramo)» en cada litro y costo | Solo `SELECT` a fuentes; sin llamada a recálculo |
| E08-REQ-40 | Sin atribución | Viaje sin piezas, sin tramo en cálculo ni tramo abierto aplicable | `status = 'sin_atribucion'`, `items = []`, `totals = null`, motivo `sin_atribucion`; UI sin ceros | Sin error |
| E08-REQ-62 | Atribución en cálculo | Tramo cerrado aplicable `sin_calcular` o con solicitud pendiente, con o sin pieza | `status = 'atribucion_en_calculo'`, motivo `atribucion_en_calculo`, datos disponibles si existen; nunca «sin atribución» ni cero | Sin error |
| E08-REQ-62, INV-7 | Tramo abierto | Tramo `abierto` de la unidad solapa el viaje y no hay piezas cerradas | `status = 'tramo_abierto'`, `openSegment`, `totals = null`, motivo `tramo_abierto`; distinto de `sin_atribucion` | Sin error |
| E08-REQ-41, INV-9 | Atribución incompleta | Cualquier pieza en tramo con `completeness = 'incompleto'` y motivos de E04 | Ítem copia completitud, motivos y congelamiento; UI muestra incompleto y no comparable con motivos; total conserva valores y queda incompleto/no comparable | Sin error |
| E08-REQ-56, OKR-1 | Lectura única solo lectura | Dueño o supervisor abre viaje con atribución | La ficha precalculada incluye combustible sin llamadas al operador ni trabajo manual; solo lecturas GET | Sin escrituras públicas |

</frozen-after-approval>

## Code Map

- `packages/analysis/src/fuel.ts` — `shapeFuelAttribution`: corregir detección de `atribucion_en_calculo` cuando hay piezas y además un tramo aplicable pendiente; conservar prioridad de estados, totales parciales, `isComplete`, `isFrozen`, `frozenAt`, motivos y `attributionKind`.
- `packages/analysis/test/analysis.test.ts` — añadir casos de estados, piezas múltiples, solicitud pendiente con y sin pieza, dead-letter ignorado, tramo abierto, incompleto y congelamiento.
- `apps/api/src/analysis/builder.ts` — `loadFuelBlock` ya lee `fuel_segment_trips` con `fuel_segments`, solicitudes pendientes y tramo abierto; verificar consultas sin escrituras y usar el comportamiento corregido. No tocar `fuel/` de E04.
- `apps/api/test/integration/e08-analysis-s2.test.ts` — suite nueva PostgreSQL: viajes con piezas E04 insertadas directo, reconciliación interna y `GET /api/v1/analysis/trips/:id`; comparar tablas fuente antes/después y cubrir `sin_atribucion`, `con_atribucion`, `tramo_abierto`, `atribucion_en_calculo` e incompleto/solo carga.
- `apps/web/src/pages/analisis/TripDetailDrawer.tsx` — `FuelSection`: encabezado solo marca incompleto/no comparable cuando hay atribución; tabla reutilizable para datos disponibles; mostrar tramo abierto con `openSegment.openedAt`; conservar rótulo literal y textos UX.
- `apps/web/test/analisis.test.tsx` — pruebas de componente de los cuatro estados, incompleto con motivos y total no comparable, etiqueta literal en litros/costo/total, ausencia de ceros y solo GET.

## Tasks & Acceptance

**Execution:**
- [x] `packages/analysis/src/fuel.ts` — completar detección de cálculo y prioridades del bloque — estado fiel a E04.
- [x] `apps/web/src/pages/analisis/TripDetailDrawer.tsx` — ajustar UI de combustible a estados y rótulo — UX E08.
- [x] `packages/analysis/test/analysis.test.ts` — pruebas unitarias de la matriz de combustible — cubre E08-REQ-37..41,62.
- [x] `apps/api/test/integration/e08-analysis-s2.test.ts` — integración PostgreSQL y API con fuentes E04 reales y snapshot — cubre lectura sin recálculo y estados.
- [x] `apps/web/test/analisis.test.tsx` — pruebas de componente con estados y solo lectura — cubre E08-REQ-38..41,56,62.

**Acceptance Criteria:**
- E08-REQ-37,38,39: WHEN el viaje tiene atribución guardada en E04, el sistema shall mostrar los tramos y el total desde el resumen materializado sin recalcular, con `attributionKind = 'reparto_del_tramo'` y «(reparto del tramo)» en cada litro y costo.
- E08-REQ-40: IF no hay atribución ni tramo abierto aplicable, THEN el sistema shall mostrar «sin atribución» con `totals = null` y sin ceros.
- E08-REQ-62: IF un tramo aplicable está `sin_calcular` o tiene solicitud pendiente no dead-letter, THEN el sistema shall mostrar «atribución en cálculo» y no «sin atribución» ni cero.
- E08-REQ-41: IF cualquier tramo atribuido es incompleto, THEN el sistema shall copiar su completitud, motivos y congelamiento y presentar el total incompleto y no comparable.
- E08-REQ-56, OKR-1: WHEN dueño o supervisor consultan la ficha, el sistema shall servir el combustible desde el resumen sin llamadas al operador ni escrituras y sin salir de solo lectura.

## Implementation Notes

- Construida E08-S2 sobre la base de E08-S1: `shapeFuelAttribution` prioriza `atribucion_en_calculo` si hay cualquier tramo cerrado aplicable `sin_calcular` o con solicitud pendiente (`dead_lettered_at IS NULL`), incluso cuando ya existen piezas de otros tramos; copia `segmentIncompleteReasons` sin compartir referencia y conserva `attributionKind = 'reparto_del_tramo'`.
- `builder.ts` no requirió cambios: sus consultas de solo lectura a `fuel_segment_trips`, `fuel_segments`, `fuel_segment_recalc_requests` y tramo abierto ya alimentan el bloque; la integración verifica con snapshots que las tablas fuente de E04/E05 no cambian.
- `FuelSection` reutiliza tabla y totales para atribución guardada y datos disponibles en cálculo; el encabezado solo marca incompleto/no comparable cuando hay atribución; `tramo_abierto` muestra `openSegment.openedAt`; se conserva el rótulo literal «(reparto del tramo)» y la vista sin acciones de escritura.
- Verificación 2026-12-17: `pnpm -r typecheck` OK (17:10:18); `pnpm build` OK (17:11:22); `@geokontrol/analysis` 17/17 (17:12:50–17:13:41); `@geokontrol/web` 258/258 (17:12:50–17:14:12); `@geokontrol/api` 392/392 con PostgreSQL desechable en 55432 (17:14:17–17:21:22).
- Plan dejado en `built` (no `done`); la compuerta de traza real de E07 Fase 1 sigue siendo del cierre de E08 y la reconciliación/congelamiento/API por rango para E06 queda en la historia 8.3.
- Revisión `bmad-review` (2026-12-17): parches críticos aplicados — solape estricto por intervalos E04 en `builder.ts` y tramo abierto `fuel.ts`, total no comparable/parcial y botón `Actualizar` en atribución en cálculo, motivos por tramo en la tabla, motivos y pie del estado `tramo_abierto`, dedupe de `ReasonList` con `detail`; pruebas de límite contiguo, total excluido y motivo por ítem; eliminada prueba unitaria vacía de dead-letter. Re-verificación: typecheck OK 17:35:21; analysis 17/17 17:36:31–17:37:35; web 259/259 17:38:43–17:40:37; API 392/392 con PostgreSQL 55432 17:38:43–17:45:50; build OK 17:45:57–17:47:43.

## Design Notes

- La prioridad de estado es `atribucion_en_calculo` > `con_atribucion` > `tramo_abierto` > `sin_atribucion`; la solicitud pendiente incluye cualquier tramo cerrado aplicable, aunque ya existan piezas de otros tramos.
- La UI no etiqueta «sin atribución», `tramo_abierto` o `atribución en cálculo` como incompleto/no comparable en el título; solo la atribución incompleta o no comparable por veredicto lo hace.

## Verification

**Commands:**
- `pnpm -r typecheck` — expected: todos los paquetes pasan.
- `pnpm build` — expected: todos los paquetes construyen.
- `pnpm --filter @geokontrol/analysis test` — expected: unitarias de análisis pasan.
- `pnpm --filter @geokontrol/web test` — expected: componente web pasa.
- `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` — expected: unitarias + integración PostgreSQL pasan contra base desechable en 55432.
