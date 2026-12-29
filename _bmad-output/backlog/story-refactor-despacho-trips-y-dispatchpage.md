---
type: story
title: "Refactor de despacho: trips.ts, DispatchPage.tsx y mapa compartido"
refined: true
status: built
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
- Decision: 2026-12-29 - construido; estado `built` (no `done`) sobre `2d898fe538b5a32c11b8cc1a7f01327b31c35962`. `trips.ts` (3327 líneas) queda como barril de 68 líneas sobre `trips/{catalogos,planificacion,compartido,guardado,vida-viaje,cancelacion-cierre}.ts` con los 48 exports originales; `DispatchPage.tsx` (2465 -> 1660) compone `ShipmentsPanel`, `DispatchStatus`, `DispatchMapPanel`, `ArmadoPanel`, `TripsPanel`, `BoardStrip` y `PlanMap`; `SharedMap.tsx` centraliza error boundary, proveedor Google Maps, hook de fallo, rejilla/fallback y marcador CD usados por despacho, `AdminCompanyPage`, `PinCaptureBlock`, `PlanMap` y `MapFallback`. Verificación local (2026-12-29): `pnpm -r typecheck` (12:32:04-12:32:52) y `pnpm build` (12:32:52-12:34:05) limpios; `api` `dispatch-trips.test.ts` 55/55 (12:34:18-12:35:13); `web` `dispatch.test.tsx` 50/50 (12:35:13-12:35:37); suites unitarias core 68/68, telemetry 205/205, analysis 59/59, fuel 18/18, worker 122/122, mobile 67/67 y web 376/376 (12:35:37-12:38:03); suite completa API 62/62 archivos y 608/608 pruebas contra PostgreSQL 18 desechable NUEVO en 55432 con ciclo de 42 migraciones (12:38:26-12:47:17), contenedor retirado. Revisión quick con 1 patch (SVG base compartido también en `PlanMap`/`MapFallback`) y sin diferidos nuevos; `bmad-review` posterior aplicó parches críticos al registro ordenado de `gm_authFailure` en `SharedMap`, a las dimensiones derivadas de la rejilla del fallback y a pruebas del hook (`shared-map.test.tsx`), dejando fuera de alcance la duplicación preexistente de `MostradorPage`/`UnidadesMapa`; sin cambios en migraciones, contratos, ADR, fuentes operativas de E03/E04/E05/E08 ni aserciones funcionales.
- Decision: 2026-12-29 - cerrado en `done` sobre `5634475`. Verificación de esta corrida (13:25-13:58 locales): `pnpm -r typecheck` limpio, `pnpm build` OK, suites unitarias verdes (`core` 68/68, `telemetry` 205/205, `analysis` 59/59, `fuel` 18/18, `worker` 122/122, `mobile` 67/67, `web` 378/378; API dispatch-trips 55/55) y suite completa de API 62/62 archivos y 608/608 pruebas contra PostgreSQL 18 desechable NUEVO en el puerto 55432 con ciclo de 42 migraciones. Se revisaron división de `trips.ts` por interés con barril de 48 exports, paneles de `DispatchPage`, `SharedMap` compartido con registro ordenado de `gm_authFailure`, dimensiones derivadas del grid y ausencia de cambios en contrato E02 v1.2.0, AD-90, migraciones y fuentes operativas; parches de revisión en `5634475`.
