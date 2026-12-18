---
id: 3
type: story
title: "Viajes no comparables, reconciliación y base para E06"
parent: epic-planeado-contra-real
covers: [E08-REQ-06, E08-REQ-11, E08-REQ-43, E08-REQ-44, E08-REQ-50, E08-REQ-51, E08-REQ-52, E08-REQ-53, E08-REQ-54, E08-REQ-61, E08-REQ-68, E08-REQ-69]
okrs: []
invariants: [INV-7, INV-9, INV-15]
context: [
  _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/epic-planeado-contra-real.md,
  _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/prd-epic-planeado-contra-real/prd-epic-planeado-contra-real.md,
  _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/arch-epic-planeado-contra-real.md,
  _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/contract.yaml,
  _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/ux-epic-planeado-contra-real/EXPERIENCE.md,
  "_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/ux-epic-planeado-contra-real/mockups/analisis-1.html",
  "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md",
  "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml",
  "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml",
  "docs/decisions/adr-resumen-materializado-planeado-contra-real-y-congelamiento-por-componentes.md"
]
after: [1, 2]
refined: true
hitl: false
risk: high
---

# Viajes no comparables, reconciliación y base para E06

## Description

Cierra el gobierno del resumen materializado de E08: cancelados sin métricas frente a excluidos con datos marcados no comparables, incompletos y sin veredicto pendientes; recálculo antes del congelamiento y congelamiento por componentes; y la API por rango que E06 lee para agregar periodos sin recalcular.

## Requirements

- **E08-REQ-06 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de la empresa desplegada ([INV-15](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E08-REQ-11 — Cancelados y excluidos en lista:** IF un Viaje está cancelado o tiene Veredicto excluido, THEN el sistema shall mostrarlo marcado como no comparable con su motivo.
- **E08-REQ-43 — Veredicto incompleto:** IF el Veredicto es incompleto, THEN el sistema shall mostrar «incompleto» con su motivo y no presentarlo como comparable ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E08-REQ-44 — Veredicto excluido:** IF el Veredicto es excluido, THEN el sistema shall mostrar motivo, autor y hora; si el Viaje salió, mostrará sus datos marcados «no comparable».
- **E08-REQ-50 — Actualización previa al congelamiento:** WHILE el Veredicto o la atribución de combustible no estén congelados, WHEN cambian sus fuentes, el sistema shall recalcular la parte afectada.
- **E08-REQ-51 — Congelamiento por componentes:** WHEN el Veredicto se congela, el sistema shall fijar tiempo, Pedidos y desvío; el combustible se fija al congelarse sus Tramos.
- **E08-REQ-52 — Base para E06:** El sistema shall exponer en el módulo `análisis` una API de consulta por Viaje sobre el resumen materializado.
- **E08-REQ-53 — Lectura de E06:** El sistema shall permitir que E06 lea el resumen materializado y agregue periodos sin recalcular la comparación.
- **E08-REQ-54 — Insumos conservados:** El sistema shall conservar en el resumen Viaje, Unidad, fecha operativa, versión de ruta, Veredicto, motivos, Tramos usados y estado de congelamiento.
- **E08-REQ-61 — Congelamiento de combustible:** El sistema shall congelar el combustible cuando sus Tramos se congelen y dejar «sin atribución» sin bloquear el congelamiento del resto.
- **E08-REQ-68 — Sin veredicto:** IF el Viaje no tiene Veredicto guardado, THEN el sistema shall mostrar «sin veredicto (pendiente)» y no presentarlo como comparable.
- **E08-REQ-69 — Consulta por rango para E06:** El sistema shall permitir a E06 leer los resúmenes materializados de un rango de fechas sin recalcular la comparación.

## Invariants & Boundaries

- Binding invariants: `INV-7` (reparto del tramo), `INV-9` (métrica incompleta marcada) e `INV-15` (aislamiento por empresa).
- Must not change: E02, E04 y E05 conservan la propiedad de viajes, paradas, veredictos, tramos y atribución; E08 solo escribe `analysis_trip_summaries`; los triggers de encolado solo insertan/actualizan la fila de resumen y nunca modifican la tabla fuente; un congelado no se reabre.
- Must not change: la ventana y retención de la API, los roles solo lectura `supervisor`/`dueno`, los DTOs y el contrato de E04/E05; OSRM no se llama desde E08; E06 agrega periodos pero el informe mensual, la banda de KR-2.1 y la comparación multi-periodo no son de E08.
- Must not change: los puntos atrasados no sintetizan arribos de E05 ni eventos de parada; el resumen se actualiza solo cuando cambian las fuentes aplicables; si el combustible queda `sin_atribucion` no bloquea el congelamiento de tiempo/desvío/veredicto; `tramo_abierto` no se confunde con `sin_atribucion`.
- Must not change: la migración `202612170001_analysis_trip_summaries.sql` es nueva y reversible, sin columna de empresa y sin modificar columnas existentes; la costura interna `POST /api/v1/internal/analysis/reconcile` exige `X-Internal-Token`, usa lock de sesión del servidor y no viaja por cookie ni URL.
- Fuera de esta historia: el bloque de combustible base (historia 2), la ficha y los endpoints públicos de viaje (historia 1) y la comparación multi-periodo o el informe mensual (E06).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E08-REQ-11, E08-REQ-43, E08-REQ-44, E08-REQ-68 | Viaje cancelado antes de salir; viaje excluido tras salir; viaje con veredicto incompleto; viaje sin fila en `trip_verdicts` | La lista marca cancelados/excluidos como no comparables con motivo; el cancelado no muestra métricas ni mapa y sí hora/motivo de cancelación; el excluido conserva datos disponibles marcados no comparables con motivo, autor y hora; incompleto muestra motivo y no comparable; sin veredicto muestra «Sin veredicto (pendiente de evaluación)» y no comparable | Integración (PostgreSQL) + Test API + Test de componente web |
| E08-REQ-50, E08-REQ-51, E08-REQ-61 | Llegan puntos atrasados, cambia el veredicto o cambia la atribución de combustible antes del congelamiento; luego se congelan los veredictos y los tramos usados; viaje sin atribución | Mientras no está congelado se recalcula la parte afectada; los triggers encolan sin escribir fuentes; al congelarse el veredicto quedan fijos tiempo, paradas, desvío y veredicto; el combustible se fija cuando todos sus tramos usados están congelados; «sin atribución» no bloquea el congelamiento del resto; un componente firme no se recalcula ni se reabre | Integración (PostgreSQL) con triggers y fuentes simuladas + Test unitario |
| E08-REQ-52, E08-REQ-53, E08-REQ-54, E08-REQ-69 | E06 consulta `GET /api/v1/analysis/summaries` por rango con filtros de unidad, veredicto y estado; resúmenes listos, pendientes y congelados | La API exige `from`/`to` dentro de retención, pagina y devuelve resúmenes por viaje con viaje, unidad, fecha operativa, versión de ruta, veredicto, motivos, tramos usados, estado y congelamiento; E06 puede agregar periodos sin recalcular plan-vs-real; no se expone comparación multi-periodo ni informe mensual desde E08 | Integración (PostgreSQL) + Test API |
| Reconciliación interna y backfill (E08-REQ-50, E08-REQ-51, E08-REQ-61, E08-REQ-69) | `POST /api/v1/internal/analysis/reconcile` con y sin token; dos ciclos concurrentes; lote que agota presupuesto; barrido inicial de retención; trabajo del worker sin `API_BASE_URL`/`INTERNAL_API_TOKEN` | Sin token responde `401 UNAUTHORIZED`; el lock de sesión del servidor hace single-flight y el lock ocupado responde `200` con contadores en cero; lote máximo 20 y presupuesto 8000 ms comprobado por viaje; lo no procesado queda `pendiente`; reintentos con espera y `attempts`, `en_calculo` abandonado se reclama; backfill encola cerrados/cancelados dentro de retención; el worker llama cada 60 s bajo lock local o advierte sin configuración | Integración (PostgreSQL) + Test unitario worker |
| Migración y efectos laterales (E08-REQ-06, E08-REQ-49, E08-REQ-51) | Ciclo de migraciones arriba/abajo; revisión de triggers y escrituras | `202612170001_analysis_trip_summaries.sql` aplica y revierte; la tabla no tiene columna de empresa; los cinco triggers solo encolan y no escriben `trips`, `trip_verdicts`, `telemetry_points`, `geofence_events`, `fuel_segments` ni `fuel_segment_trips`; E05/E04 siguen intactos | Suite de migraciones + Integración (PostgreSQL) |
| Estados de UI de no comparables y resumen (E08-REQ-11, E08-REQ-43, E08-REQ-44, E08-REQ-68) | Pestaña Análisis con viaje cancelado, excluido, incompleto y sin veredicto; pie de resumen en conciliación, firme y sin atribución; resumen pendiente y en cálculo | La ficha muestra los avisos y píldoras correctos, distingue cancelado sin métricas de excluido con datos marcados, muestra congelamiento por componente y relee automáticamente mientras está en cálculo sin disparar recálculo ni cambiar la última vista en error | Test de componente web |

Verify: un viaje cancelado no muestra métricas y uno excluido conserva sus datos marcados no comparables con motivo, autor y hora; los cambios de veredicto o combustible recalculan el resumen antes del congelamiento y cada componente queda firme al congelarse; E06 lee resúmenes por rango sin recalcular y la migración/triggers son reversibles y de solo encolado.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/epic-planeado-contra-real.md, section Requirements (E08-REQ-06, 11, 43, 44, 50..54, 61, 68, 69)
- prd-epic — _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/prd-epic-planeado-contra-real/prd-epic-planeado-contra-real.md, sections E08-UJ-2 (1, 3-4), E08-UJ-3 (2-3), Requirements, Seams, Chunky story slice map
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/arch-epic-planeado-contra-real.md, sections Story seam contracts, Data schema and migrations (analysis_trip_summaries, triggers, migración reversible), Component and state flows (reconciliación y congelamiento, backfill, propagación de incompleto), Requirement coverage (AD-59, AD-60, AD-67, AD-68, AD-69)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/contract.yaml, `GET /api/v1/analysis/summaries`, `POST /api/v1/internal/analysis/reconcile`, DTOs AnalysisSummaryRecord/AnalysisSummaryPayload/AnalysisFreeze/AnalysisSummariesResponse, migración `202612170001_analysis_trip_summaries.sql`
- decision — `docs/decisions/adr-resumen-materializado-planeado-contra-real-y-congelamiento-por-componentes.md`
- design — _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/ux-epic-planeado-contra-real/EXPERIENCE.md, secciones bloque de no comparable, Estado del resumen y State patterns
- mockup — _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/ux-epic-planeado-contra-real/mockups/analisis-1.html, estados cancelado, excluido, sin veredicto, pendiente y en cálculo
- contracts — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml (veredicto, geocercas, cierre), `epic-combustible/arch-epic-combustible/contract.yaml` (reparto, completitud, congelamiento de tramos)

## Notes

- Decision: 2026-12-17 — `E08-REQ-43` se comparte con la historia 1: la 1 muestra el veredicto incompleto en la ficha; la 3 cubre excluido, sin veredicto, cancelado, congelamiento por componentes y la API por rango para E06. `E08-REQ-06` aplica a las tres.
- Decision: 2026-12-17 — la tabla, los endpoints base y la generación al cerrar/backfill nacen en la historia 1; la 2 aporta el bloque de combustible; esta 3 completa los estados no comparables, la reconciliación por cambios y congelamiento, la costura interna y la lectura por rango para E06 sin recalcular.
- Decision: 2026-12-17 - cerrado en `done`. Verificación de esta corrida sobre `a009d5b` (19:40–19:51 locales): `pnpm -r typecheck` limpio (19:40:53–19:42:30) y suite completa del monorepo 402/402 en API (30 archivos), `core` 28/28, `telemetry` 200/200, `analysis` 18/18, `fuel` 18/18, `worker` 74/74 y `web` 265/265 contra PostgreSQL 18 desechable en el puerto 55432. Se revisaron `GET /api/v1/analysis/summaries` en `REPEATABLE READ READ ONLY` con from/to obligatorios y retención, filtros y cursor; reconciliación/congelamiento por componentes, `sin_atribucion` sin bloquear content, lote 20/presupuesto/backfill y single-flight; estados cancelado/excluido/incompleto/sin veredicto y pie de congelamiento con relectura sin recalcular. Parches de revisión en `a009d5b`; los diferidos de consolidación de validación/paginación y alcance E06 quedan registrados y la compuerta de traza real de E07 Fase 1 sigue pendiente para cerrar 8.1 y E08.
