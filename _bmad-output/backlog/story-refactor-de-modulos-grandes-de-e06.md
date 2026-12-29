---
type: story
title: "Refactor de módulos grandes de E06 por responsabilidad"
refined: true
status: built
hitl: false
risk: medium
okrs: []
invariants: [INV-7, INV-9, INV-15]
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/epic-comparacion-historica-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/arch-epic-comparacion-historica.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/contract.yaml"
  - "apps/api/src/analysis/monthly/shared.ts"
  - "apps/api/src/analysis/monthly/builder.ts"
  - "packages/analysis/src/monthly/aggregate.ts"
  - "packages/analysis/src/decisions/measure.ts"
  - "apps/web/src/pages/analisis/comparacion-historica/components.tsx"
  - "apps/web/src/pages/analisis/comparacion-historica/DecisionesPage.tsx"
after: []
---

# Refactor de módulos grandes de E06 por responsabilidad

## Description

Parte los módulos que E06 hizo crecer (`components.tsx`, `DecisionesPage.tsx`, `shared.ts`, `builder.ts`, `aggregate.ts`, `measure.ts`) por responsabilidad para reducir la deuda de mantenimiento sin cambiar contratos, DTOs, rutas, textos, reglas de cálculo ni comportamiento observable.

## Requirements

- **REQ-01 - Web del informe separada:** `components.tsx` shall separarse por bloques de informe/cobertura/no comparables/imprimible, conservando textos, estados y `data-testid` existentes.
- **REQ-02 - Web de decisiones separada:** `DecisionesPage.tsx` shall separarse por lista, formulario/detalle, publicación/corrección y trimestral, conservando roles, estados y validaciones actuales.
- **REQ-03 - API mensual separada:** `apps/api/src/analysis/monthly/shared.ts` y `builder.ts` shall separarse por lectura/serialización y construcción/agregación del periodo, conservando DTOs, errores y transacciones.
- **REQ-04 - Lógica pura separada:** `packages/analysis/src/monthly/aggregate.ts` y `decisions/measure.ts` shall separarse por cálculo de consumo/desvío/tiempo/arribo y por medición de decisiones, conservando fórmulas A-E06-2 y resultados.
- **REQ-05 - Sin cambio funcional:** El refactor shall conservar rutas, DTOs, códigos/mensajes de error, textos visibles, reglas `INV-7`/`INV-9`/`INV-15`, permisos y auditoría.
- **REQ-06 - Pruebas conservadas:** Las suites de `@geokontrol/analysis`, API, worker y web shall pasar sin reescribir aserciones funcionales salvo imports/rutas por el refactor.
- **REQ-07 - Sin migraciones:** El refactor shall no añadir ni editar migraciones ni tocar fuentes operativas de E02/E03/E04/E05/E07/E08/E09.

## Invariants & Boundaries

- Binding invariants: `INV-7`, `INV-9`, `INV-15`.
- Must not change: contrato E06 `v1.0.0`, DTOs, endpoints, errores, cálculo de informes/decisiones, auditoría ni migraciones aplicadas.
- Fuera de este ticket: nuevas funcionalidades de E06, cambios de UX o de datos.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02 | Inventario de módulos web e imports | Módulos separados por responsabilidad; textos/estados/roles conservados | Revisión de estructura + `pnpm --filter @geokontrol/web test` |
| REQ-03, REQ-04 | Inventario de módulos API/analysis | Separación por responsabilidad sin cambiar DTOs ni fórmulas A-E06-2 | Revisión + `pnpm --filter @geokontrol/analysis test` + `pnpm --filter @geokontrol/api test` |
| REQ-05, REQ-06, REQ-07 | Suites completas y diff de migraciones | Comportamiento, contratos y pruebas existentes intactos; sin migraciones nuevas/editadas | `pnpm -r typecheck`, `pnpm build`, suites y revisión de diff |

Verify: los módulos quedan divididos por responsabilidad y todas las suites existentes de E06 y del monorepo pasan sin cambio de comportamiento ni migraciones.

## References

- source - `_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/epic-comparacion-historica-retrospective.md`, acción 4 (H-04)
- architecture - `_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/arch-epic-comparacion-historica.md`
- contract - `_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/contract.yaml` v1.0.0

## Notes

- Owner: dev api/web/analysis.
- No fijar techos artificiales de líneas; la separación es por responsabilidad.
- Diferido/acción abierta de la retrospectiva E06 (`accepted-with-open-items`).
- Decision: 2026-12-28 - cerrado en `done` sobre `ca26140`. Verificación de esta corrida (22:39-23:08 locales): `pnpm -r typecheck` limpio, `pnpm build` OK, suites unitarias verdes (`core` 68/68, `telemetry` 205/205, `analysis` 59/59, `fuel` 18/18, `worker` 122/122, `mobile` 67/67, `web` 376/376) y suite completa de API 61/61 archivos y 604/604 pruebas contra PostgreSQL 18 desechable NUEVO en el puerto 55432 con ciclo de 42 migraciones. Se revisaron división por responsabilidad de web/API/analysis, barrels con superficie explícita, imports internos sin barrels innecesarios, handlers async tipados, `persistMonthlyReport` único, pruebas existentes conservadas y ausencia de cambios en migraciones/contratos/fuentes operativas; parches de revisión en `ca26140`.
