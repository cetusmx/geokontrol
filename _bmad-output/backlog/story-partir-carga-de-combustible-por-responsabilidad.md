---
type: story
title: "Partir la carga de combustible por responsabilidad"
refined: true
hitl: false
risk: medium
okrs: []
invariants: []
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md"
  - "apps/api/src/fuel/loads.ts"
  - "apps/api/src/fuel/routes.ts"
  - "apps/api/test/integration/e04-combustible.test.ts"
after: []
---

# Partir la carga de combustible por responsabilidad

## Description

`apps/api/src/fuel/loads.ts` concentra listado, captura, corrección, reconstrucción de tramos, detalle y fotos. Esta parte separa esas responsabilidades en módulos hermanos bajo `apps/api/src/fuel/` sin cambiar el contrato ni el comportamiento.

## Requirements

- **REQ-01 — Módulos por responsabilidad:** El listado, la captura/corrección, el detalle y las fotos shall vivir en módulos separados bajo `apps/api/src/fuel/`.
- **REQ-02 — Composición delgada:** `loads.ts` shall quedar como punto de composición delgado sin volver a concentrar esas cuatro áreas.
- **REQ-03 — Contrato y comportamiento idénticos:** Rutas, DTOs, errores, transacciones, bloqueos, validaciones, autor/hora y textos shall conservarse sin cambios.
- **REQ-04 — Pruebas intactas:** Las suites de API e integración de E04 shall pasar sin reescribir aserciones funcionales.
- **REQ-05 — Sin cambios de alcance:** El cambio shall limitarse a módulos de `apps/api/src/fuel/` sin nuevas funcionalidades, dependencias ni esquema.

## Invariants & Boundaries

- Binding invariants: `INV-15`, `INV-18` y `AD-54` (decimales exactos en DTO).
- Must not change: `contract.yaml` de E04, los endpoints de cargas/fotos ni el comportamiento de congelamiento (`409 FUEL_SEGMENT_FROZEN`).
- Must not change: el contrato de E02/E05; no se toca `segments.ts`, `reconciliation.ts` ni la web.
- Fuera de este ticket: partir `reconciliation.ts`, `schemas.ts` o los componentes web; eso va en tickets aparte.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02 | Inventario de `apps/api/src/fuel/` | Listado, captura/corrección, detalle y fotos viven en módulos distintos con dependencias claras desde `routes.ts` | Revisión de imports/estructura + `pnpm -r typecheck` |
| REQ-03, REQ-04 | Suite E04 de cargas y fotos | Todos los casos de captura, corrección, cursor, foto, roles y errores pasan sin cambios de contrato | `e04-combustible.test.ts` + `fuel-core.test.ts` + `pnpm --filter @geokontrol/api test` |
| REQ-05 | Revisión del diff | Sin cambios de rutas, DTOs, esquemas, dependencias ni comportamiento funcional | `git diff --stat` + revisión de contrato |

Verify: las responsabilidades de cargas y fotos quedan separadas en módulos claros y todas las pruebas E04 de la API pasan sin cambios de contrato ni de comportamiento.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md`, acción 4 (H-04)
- contract — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml`, grupos cargas y fotos
- tests — `apps/api/test/integration/e04-combustible.test.ts`, `apps/api/test/fuel-core.test.ts`

## Notes

- Refactor de mantenimiento sin cambio funcional; no fijar techos de líneas por archivo, la separación es por responsabilidad.
- Hacer antes o en paralelo con el ticket hermano de `reconciliation.ts`, sin mezclar ambos diffs si es posible.
- Decision: 2026-12-16 - cerrado en `done`. Verificación de esta corrida sobre `f3511d0` (14:40–14:46 locales): `pnpm -r typecheck` limpio (14:40:40–14:41:52) y suite completa de API 352/352 (25 archivos) contra PostgreSQL 18 desechable en el puerto 55432. Se revisó la separación en `load-shared.ts`, `load-list.ts`, `load-detail.ts`, `load-write.ts` y `load-photo.ts` con `loads.ts` como fachada de reexportaciones; sin cambios en `routes.ts`, DTOs, SQL ni pruebas funcionales, y sin ciclos en el grafo de imports. Los dos hallazgos documentales de la revisión quedaron corregidos en `f3511d0`; sin diferidos nuevos.
