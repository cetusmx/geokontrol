---
id: 2
type: story
title: "Combustible atribuido como reparto del tramo"
parent: epic-planeado-contra-real
covers: [E08-REQ-06, E08-REQ-37, E08-REQ-38, E08-REQ-39, E08-REQ-40, E08-REQ-41, E08-REQ-56, E08-REQ-62]
okrs: [OKR-1]
invariants: [INV-7, INV-9, INV-15]
context: [
  _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/epic-planeado-contra-real.md,
  _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/prd-epic-planeado-contra-real/prd-epic-planeado-contra-real.md,
  _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/arch-epic-planeado-contra-real.md,
  _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/contract.yaml,
  _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/ux-epic-planeado-contra-real/EXPERIENCE.md,
  "_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/ux-epic-planeado-contra-real/mockups/analisis-1.html",
  "_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible.md",
  "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md",
  "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml"
]
after: [1]
refined: true
hitl: false
risk: medium
---

# Combustible atribuido como reparto del tramo

## Description

La ficha del viaje muestra la atribución de combustible guardada por E04 sin recalcularla: litros y costo por tramo y el total del viaje siempre como «reparto del tramo», con estados explícitos de sin atribución, atribución en cálculo, tramo abierto y atribución incompleta no comparable.

## Requirements

- **E08-REQ-06 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de la empresa desplegada ([INV-15](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E08-REQ-37 — Atribución leída de E04:** El sistema shall mostrar la atribución de combustible del Viaje leída de E04 sin recalcularla.
- **E08-REQ-38 — Reparto del tramo:** El sistema shall mostrar cada litro y costo atribuido como «reparto del tramo», nunca como medición directa ([INV-7](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E08-REQ-39 — Litros, costo y tramos:** El sistema shall mostrar litros y costo atribuidos por Tramo de consumo y el total del Viaje cuando exista atribución guardada.
- **E08-REQ-40 — Sin atribución:** IF el Viaje no tiene atribución de combustible guardada, THEN el sistema shall mostrar «sin atribución» y no cero litros ni costo cero.
- **E08-REQ-41 — Atribución incompleta:** IF cualquier Tramo atribuido es incompleto, THEN el sistema shall mostrar la marca de incompleto de E04 y presentarla como no comparable ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E08-REQ-56 (OKR-1) — Respuesta sin llamar:** El sistema shall dejar disponible la respuesta de qué pasó en un Viaje pasado sin llamadas al operador ni trabajo manual.
- **E08-REQ-62 — Atribución en cálculo:** IF el Tramo aplicable está `sin_calcular` o en recálculo, THEN el sistema shall mostrar «atribución en cálculo» y no «sin atribución» ni cero.

## Invariants & Boundaries

- Binding invariants: `INV-7` (consumo como reparto), `INV-9` (métrica incompleta marcada) e `INV-15` (aislamiento por empresa).
- Must not change: E04 conserva el dueño de la atribución, el reparto, la comparación y los estados de los tramos; E08 solo lee `fuel_segment_trips`, `fuel_segments` y `fuel_segment_recalc_requests` y copia los datos sin recalcular ni modificar nada.
- Must not change: cada litro y costo atribuido lleva `attributionKind = 'reparto_del_tramo'` y se rotula «(reparto del tramo)»; nunca se presenta como consumo directo; los decimales viajan como cadenas de dos decimales (`AD-54`).
- Must not change: «sin atribución» no muestra 0 L ni $0.00; un tramo `sin_calcular` o en recálculo se muestra como «atribución en cálculo» y no como «sin atribución»; si cualquier tramo atribuido es incompleto, se copia su completitud y motivos y el total queda incompleto y no comparable.
- Must not change: la ficha sigue siendo de solo lectura para dueño y supervisor; no hay corrección, captura ni recálculo desde Análisis; el refresco de la vista solo relee el resumen.
- Fuera de esta historia: el tiempo, los pedidos, el corredor y el veredicto de la ficha (historia 1); el congelamiento por componentes, la reconciliación y la API por rango para E06 (historia 3).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E08-REQ-06, E08-REQ-37, E08-REQ-38, E08-REQ-39 | Viaje con atribución guardada en E04 en uno o varios tramos, incluido viaje solo de carga e incompleto | La ficha muestra los tramos y el total desde E04 sin recalcular, con litros y costo como cadenas de dos decimales, participación y porción; cada ítem y el total llevan `attributionKind = 'reparto_del_tramo'` y la UI rotula «(reparto del tramo)» en cada litro y costo; no se llama a E04 para recalcular | Integración (PostgreSQL) + Test API + Test de componente web |
| E08-REQ-40, E08-REQ-62 | Viaje sin atribución guardada; viaje con tramo abierto; viaje con tramo `sin_calcular` o con solicitud de recálculo pendiente | Sin atribución muestra «sin atribución» con total nulo y sin ceros; tramo abierto se distingue de sin atribución; tramo `sin_calcular` o en recálculo muestra «atribución en cálculo» y no «sin atribución» ni cero | Test unitario de `@geokontrol/analysis` + Integración (PostgreSQL) + Test de componente web |
| E08-REQ-41 | Viaje con cualquier tramo atribuido incompleto en E04 | El ítem copia `segmentCompleteness`, `segmentIncompleteReasons` y estado de congelamiento; la ficha muestra la marca de incompleto con sus motivos y el total queda incompleto y no comparable, conservando los litros y costos disponibles | Integración (PostgreSQL) + Test de componente web |
| E08-REQ-56 | Dueño o supervisor consultan un viaje con atribución | La vista única precalculada incluye el combustible atribuido sin llamadas al operador, sin trabajo manual y sin reprocesar la historia | Test de componente web + Integración (PostgreSQL) |

Verify: la ficha muestra la atribución de E04 con litros y costo por tramo y total como reparto del tramo; sin atribución no muestra ceros; el tramo en cálculo se distingue de sin atribución; y un tramo incompleto copia su marca y motivo y deja el total no comparable.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/epic-planeado-contra-real.md, section Requirements (E08-REQ-06, 37..41, 56, 62)
- prd-epic — _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/prd-epic-planeado-contra-real/prd-epic-planeado-contra-real.md, sections E08-UJ-1 (5), E08-UJ-2 (2), E08-UJ-3 (1), Requirements, Seams (E04)
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/arch-epic-planeado-contra-real.md, sections Story seam contracts, Component and state flows (Determinación del bloque de combustible), Requirement coverage (AD-63, AD-68)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/contract.yaml, DTOs AnalysisSummaryPayload/AnalysisFuelBlock/AnalysisFuelItem/AnalysisFuelTotals/AnalysisFuelOpenSegment y `GET /api/v1/analysis/trips/:id`
- contract E04 — _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml, atribución `reparto_del_tramo`, completitud y congelamiento de tramos
- design — _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/ux-epic-planeado-contra-real/EXPERIENCE.md, sección Combustible atribuido (`fuel-attribution-block`) y estados
- mockup — _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/ux-epic-planeado-contra-real/mockups/analisis-1.html, estados de combustible
- design system — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md y EXPERIENCE.md

## Notes

- Decision: 2026-12-17 — `E08-REQ-56 (OKR-1)` se comparte con la historia 1; esta historia aporta el bloque de combustible de la vista única. `E08-REQ-62` (atribución en cálculo) es de esta historia.
- Decision: 2026-12-17 — el bloque `fuel` se apoya en la tabla y la API de resumen creadas en la historia 1; la historia 2 completa el constructor, la persistencia y la UI del bloque de combustible sin recalcular E04.
- Decision: 2026-12-17 - cerrado en `done`. Verificación de esta corrida sobre `45e881a` (17:51–17:58 locales): `pnpm -r typecheck` limpio, `@geokontrol/analysis` 17/17, suite web 259/259 (13 archivos) y suite de API 392/392 (29 archivos) contra PostgreSQL 18 desechable en el puerto 55432. Se revisaron el bloque `fuel` con `attributionKind = 'reparto_del_tramo'` y rótulo literal en litros/costo/total, estados `con_atribucion`/`sin_atribucion` sin ceros/`tramo_abierto`/`atribucion_en_calculo`, copia de completitud/motivos/congelamiento de E04 y total incompleto no comparable, y la integración con fuentes E04 reales sin escribir ni recalcular; los parches de revisión quedaron en `45e881a` y no hay diferidos nuevos de esta historia.
