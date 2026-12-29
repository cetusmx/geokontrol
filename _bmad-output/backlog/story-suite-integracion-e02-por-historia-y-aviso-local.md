---
type: story
title: "Suite de integración de E02 por historia y aviso local de PostgreSQL"
refined: true
status: built
hitl: false
risk: medium
okrs: []
invariants: [INV-15]
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/epic-agrupacion-y-asignacion-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml"
  - "apps/api/test/integration/e02-despacho.test.ts"
  - "apps/api/test/support/index.ts"
  - "apps/api/vitest.config.ts"
  - "apps/api/package.json"
  - "package.json"
after: []
---

# Suite de integración de E02 por historia y aviso local de PostgreSQL

## Description

Hace que la suite de integración de E02 pueda ejecutarse por historia sin depender del orden de casos previos y que la omisión de PostgreSQL al correr `pnpm test` en local sea visible con un aviso explícito. Conserva todas las aserciones funcionales existentes y no cambia contrato ni comportamiento de producción.

## Requirements

- **REQ-01 - Caso E02-S3 independiente:** La suite `e02-despacho.test.ts` shall mover las verificaciones de E02-S3 a un `it` propio con fixtures propias.
- **REQ-02 - Casos autocontenidos:** Cada `it` de `e02-despacho.test.ts` shall crear los usuarios, sesiones, catálogos y pedidos que necesita para pasar ejecutado solo.
- **REQ-03 - E02-S4 sin datos previos:** El caso E02-S4 shall iniciar sesión y sembrar sus fixtures sin reutilizar datos de casos anteriores.
- **REQ-04 - Omisión visible en local:** WHEN falta `TEST_DATABASE_URL`, la ejecución local de `pnpm test` shall mostrar un aviso explícito de que la integración PostgreSQL fue omitida y cómo ejecutarla.
- **REQ-05 - Cobertura conservada:** La suite de integración de E02 shall conservar todas las aserciones funcionales actuales sin debilitar ni omitir casos.
- **REQ-06 - Sin cambio de producto:** El cambio shall limitarse a pruebas, configuración de test y documentación, sin tocar endpoints, DTOs, reglas ni migraciones.

## Invariants & Boundaries

- Binding invariants: `INV-15` (aislamiento por empresa en fixtures y sesiones).
- Must not change: contrato E02 `v1.2.0`, comportamiento de producción, esquema/migraciones aplicadas ni aserciones funcionales existentes.
- Fuera de este ticket: deuda documental de E02 (ticket A) y refactor de despacho (ticket C).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02, REQ-04 | Ejecución de `e02-despacho.test.ts` con filtro por caso y en orden normal contra PostgreSQL 18 nuevo | E02-S1..S5 corren independientes; E02-S3 en su `it`; todos verdes sin depender del orden | Test de integración API filtrado y completo |
| REQ-03 | E02-S4 ejecutado solo con PostgreSQL 18 nuevo | Inicia sesión y siembra lo necesario; pasa sin reutilizar datos de otros casos | Test de integración API aislado |
| REQ-04, REQ-05 | `pnpm test` local sin `TEST_DATABASE_URL` y suite API completa con PostgreSQL | Aviso visible de omisión de integración; sin PostgreSQL las unitarias pasan; con PostgreSQL todas las pruebas de E02 pasan | Salida de `pnpm test` + suite completa API |
| REQ-06 | Revisión de diff | Solo pruebas, configuración de test y documentación; sin código de producción, contrato ni migraciones | Revisión de diff + `pnpm -r typecheck` + `pnpm build` |

Verify: cada historia de E02 puede correr su integración de forma aislada, la suite completa sigue verde y `pnpm test` local avisa claramente cuando PostgreSQL no está configurado.

## References

- source - `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/epic-agrupacion-y-asignacion-retrospective.md`, acciones 3 y 4
- architecture - `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md`, sección Pendientes registrados
- contract - `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml` v1.2.0
- test - `apps/api/test/integration/e02-despacho.test.ts`
- test support - `apps/api/test/support/index.ts`

## Notes

- Owner: dev/QA.
- Split aprobado por el dueño el 2026-12-28; el archivo real de integración es `apps/api/test/integration/e02-despacho.test.ts` (el antiguo `api.integration.test.ts` ya no existe).
- No cambiar aserciones funcionales existentes salvo imports, helpers o extracción de `it`/fixtures.
- Decision: 2026-12-29 - construido; estado `built` (no `done`) sobre `7ded79d339137b4a55e67902330a587939b8b7fd`. `e02-despacho.test.ts` tiene cinco `it` autocontenidos (E02-S3 extraído con fixtures propias y dos viajes semilla V-01/V-02 para conservar aserciones; E02-S2/S4/S5 siembran sus propios usuarios/sesiones; limpieza transaccional del suite sobre base desechable incluyendo `alerts`/`geofences` y aserción de trigger activo; salidas fijas al mediodía en S2/S3/S4; respuesta OSRM de validación para dos coordenadas). `vitest.config.ts` + `test/global-setup.ts` avisan explícitamente cuando falta `TEST_DATABASE_URL`, sin ruido en CI, con prueba unitaria en `test/global-setup.test.ts`. Verificación local tras parches de revisión: typecheck/build OK, `pnpm test` sin base avisa y deja unitarias verdes (323 API passed/285 skipped; 608 API en total), E02 por caso y completa/aleatoria 5/5, API completa 608/608 con PostgreSQL 18 desechable nuevo en 55432 y ciclo de 42 migraciones; solo pruebas/config/docs, sin producción, contrato ni migraciones.
- Decision: 2026-12-29 - cerrado en `done` sobre `c7600f6`. Verificación de esta corrida (02:04-02:23 locales): `pnpm -r typecheck` limpio, `pnpm build` OK; `pnpm test` sin `TEST_DATABASE_URL` exit 0 con aviso visible de omisión de integración PostgreSQL y unitarias verdes (core 68/68, telemetry 205/205, analysis 59/59, fuel 18/18, API 323 passed/285 skipped, worker 122/122, web 376/376, mobile 67/67); suite completa de API 62/62 archivos y 608/608 pruebas contra PostgreSQL 18 desechable NUEVO en 55432 con ciclo de 42 migraciones y sin aviso de omisión. Se revisaron casos E02-S1..S5 autocontenidos, limpieza de fixtures y orden aleatorio, respuesta OSRM de validación, aviso condicionado por CI/TEST_DATABASE_URL y `hookTimeout: 30 s`; solo pruebas/configuración/documentación, sin cambios a producción, contrato ni migraciones; parches de revisión en `c7600f6`.
