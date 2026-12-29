---
type: story
title: "Refactor de despacho: trips.ts, DispatchPage.tsx y mapa compartido"
refined: true
hitl: false
risk: medium
okrs: []
invariants: [INV-10, INV-15, INV-19]
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/epic-agrupacion-y-asignacion-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md"
  - "apps/api/src/dispatch/trips.ts"
  - "apps/api/src/dispatch/trip-routes.ts"
  - "apps/web/src/pages/DispatchPage.tsx"
  - "apps/web/src/pages/AdminCompanyPage.tsx"
  - "apps/web/src/pages/dispatch/PlanMap.tsx"
  - "apps/web/src/pages/dispatch/MapErrorBoundary.tsx"
  - "apps/web/src/pages/dispatch/ArmadoPanel.tsx"
  - "apps/web/src/pages/dispatch/TripsPanel.tsx"
  - "apps/web/src/components/MapFallback.tsx"
  - "apps/api/test/dispatch-trips.test.ts"
  - "apps/api/test/integration/e02-despacho.test.ts"
  - "apps/web/test/dispatch.test.tsx"
after: []
---

# Refactor de despacho: trips.ts, DispatchPage.tsx y mapa compartido

## Description

Parte `apps/api/src/dispatch/trips.ts` y `apps/web/src/pages/DispatchPage.tsx` por responsabilidad y extrae a un módulo compartido el mapa/error boundary que hoy duplican el despacho y `AdminCompanyPage`, sin cambiar contrato, comportamiento, textos ni pruebas funcionales.

## Requirements

- **REQ-01 - API de despacho partida:** `trips.ts` shall separarse por catálogos/parámetros, planificación, guardado, vida del viaje y cancelación.
- **REQ-02 - Exports compatibles:** Los módulos de despacho shall conservar los exports que consumen rutas, worker y pruebas existentes.
- **REQ-03 - UI de despacho por paneles:** `DispatchPage.tsx` shall separarse por paneles de envíos, viajes, armado y estado/avisos, reutilizando `pages/dispatch/*`.
- **REQ-04 - Mapa compartido:** `DispatchPage.tsx` y `AdminCompanyPage.tsx` shall usar el mismo mapa/error boundary compartido sin duplicar configuración ni fallback.
- **REQ-05 - Sin cambio funcional:** El refactor shall conservar rutas, DTOs, códigos/mensajes de error, textos visibles, permisos, auditoría y reglas de E02/E03.
- **REQ-06 - Pruebas conservadas:** Las suites de API, integración E02 y web shall pasar sin reescribir aserciones funcionales salvo imports o rutas por el refactor.
- **REQ-07 - Sin migraciones:** El refactor shall no añadir ni editar migraciones ni tocar datos operativos o fuentes de E03/E04/E05/E08.

## Invariants & Boundaries

- Binding invariants: `INV-10` (ruta planeada intacta), `INV-15` (aislamiento por empresa), `INV-19` (unidad inmutable).
- Must not change: contrato E02 `v1.2.0`, extensión de tripulación `AD-90`/`TRIP_CREW_NO_CHANGE`, reglas de despacho, permisos y UI observable.
- Fuera de este ticket: nuevas funcionalidades de despacho, cambios de UX y deuda documental o de pruebas (tickets A y B).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02 | Inventario de `trips.ts` e imports de rutas/pruebas | Módulos separados por interés y exports compatibles | Revisión + `pnpm -r typecheck` + `pnpm --filter @geokontrol/api test` |
| REQ-03, REQ-04 | Inventario de `DispatchPage.tsx`/`AdminCompanyPage.tsx` | Paneles separados y mapa/error boundary compartido sin duplicación | Revisión + `pnpm --filter @geokontrol/web test` |
| REQ-05, REQ-06 | Diff de contrato y suites existentes | Comportamiento y contrato intactos; pruebas funcionales conservadas verdes | `pnpm -r typecheck`, `pnpm build`, API completa con PostgreSQL y web |
| REQ-07 | Revisión de diff | Sin migraciones ni cambios de datos/fuentes de otras épicas | Revisión de diff |

Verify: los módulos de despacho quedan divididos por responsabilidad, el mapa se comparte sin duplicación y todas las suites existentes pasan sin cambio de comportamiento ni contrato.

## References

- source - `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/epic-agrupacion-y-asignacion-retrospective.md`, acción 7
- architecture - `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md`, sección Pendientes registrados
- contract - `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml` v1.2.0
- design - `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md`

## Notes

- Owner: dev api/web.
- Split aprobado por el dueño el 2026-12-28; `DispatchPage` ya tiene `pages/dispatch/PlanMap.tsx` y paneles parciales, así que el refactor debe reutilizarlos y completar lo faltante, no duplicar.
- No fijar techos artificiales de líneas; la separación es por responsabilidad.
- La extensión de tripulación de E03 (`AD-90`, `TRIP_CREW_NO_CHANGE`) y la evidencia de entrega deben quedar intactas.
