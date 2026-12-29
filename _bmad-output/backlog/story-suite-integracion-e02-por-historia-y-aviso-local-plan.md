---
title: 'Suite de integración de E02 por historia y aviso local de PostgreSQL'
type: chore
ticket: 'story-suite-integracion-e02-por-historia-y-aviso-local'
created: '2026-12-29'
status: done
baseline_revision: '7ded79d339137b4a55e67902330a587939b8b7fd'
route: full
route_source: auto
risk: medium
review: 'quick'
review_source: 'auto'
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - '_bmad-output/backlog/story-suite-integracion-e02-por-historia-y-aviso-local.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/epic-agrupacion-y-asignacion-retrospective.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml'
  - 'apps/api/test/integration/e02-despacho.test.ts'
  - 'apps/api/test/support/index.ts'
  - 'apps/api/vitest.config.ts'
  - 'apps/api/package.json'
  - 'package.json'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06, INV-15

**Problem:** La suite `e02-despacho.test.ts` encadena las historias: las filas de E02-S3 viven dentro del `it` de E02-S2, E02-S4 y E02-S5 reutilizan usuarios/sesiones creados por E02-S2, y varias aserciones dependen de filas globales dejadas por casos previos. Además, `pnpm test` local sin `TEST_DATABASE_URL` reporta verde con la integración PostgreSQL omitida sin aviso claro.

**Approach:** Hacer que cada `it` de E02 cree su propio entorno (admin, empresa, usuarios, sesiones, catálogos, pedidos y viajes), extraer E02-S3 a un `it` con fixtures propias y limpiar los datos de E02 antes de cada caso; conservar todas las aserciones funcionales y publicar un aviso explícito desde la configuración de Vitest cuando falte `TEST_DATABASE_URL`.

## Boundaries & Constraints

**Always:** INV-15 (aislamiento por empresa en fixtures y sesiones); conservar la cobertura y las aserciones funcionales de E02-S1..S5; mantener `hookTimeout: 30_000` y el ciclo reversible de las 42 migraciones; dejar el aviso visible solo en local cuando falta `TEST_DATABASE_URL`, sin ensuciar el CI cuando la variable está definida.

**Never:** tocar código de producción, endpoints, DTOs, reglas, contrato `v1.2.0` ni migraciones aplicadas; debilitar, omitir o fusionar aserciones/casos existentes; hacer fallar las pruebas unitarias sin base; cambiar el esquema o el comportamiento de E03/E04/E05/E08; abordar los tickets A (documental) o C (refactor de despacho).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|---------------|---------------------------|----------------|
| REQ-01 | E02-S3 extraído | `e02-despacho.test.ts` ejecutado con `-t "E02-S3"` o completo | E02-S3 corre en su propio `it` con fixtures propias y verdes | No error esperado |
| REQ-02 | Caso aislado y orden/repetido | Cada `it` con `-t`, y suite en orden arbitrario o repetida | Cada caso crea sus usuarios, sesiones, catálogos, pedidos y viajes; todos verdes sin depender del orden | No error esperado |
| REQ-03 | E02-S4 aislado | `e02-despacho.test.ts -t "E02-S4"` con PostgreSQL 18 nuevo | E02-S4 crea su admin/empresa/usuarios/sesiones y siembra catálogos/pedidos propios | No reutiliza sesiones de E02-S2 |
| REQ-04 | Aviso local sin base | `pnpm test` sin `TEST_DATABASE_URL` | Salida con aviso explícito de integración PostgreSQL omitida y comando para ejecutarla; unitarias verdes | Sin fallo por falta de base |
| REQ-04 | CI con base | `TEST_DATABASE_URL` definido | Sin aviso de omisión; integración API/E02 se ejecuta normalmente | No aplica |
| REQ-05 | Cobertura conservada | Diff de `e02-despacho.test.ts` y corrida completa E02 | S1..S5 y todas las aserciones funcionales existentes se conservan verdes | No error esperado |
| REQ-06 | Solo pruebas/config/docs | Diff del cambio | Solo pruebas, configuración de test y documentación; producción, contrato y migraciones intactos | Typecheck y build limpios |

</frozen-after-approval>

## Code Map

- `apps/api/test/integration/e02-despacho.test.ts` — estado base en `7ded79d`: suite E02 con 4 `it`; E02-S3 embebido en el `it` de E02-S2 (líneas ~782-1016) y E02-S4/S5 iniciaban sesión con usuarios creados en E02-S2.
- `apps/api/test/support/index.ts` — `TEST_DB_URL`, `createIntegrationEnvironment`, `parseSetCookieValue`, `seedBaseAdmin`, `BASE_ADMIN`, `loginAs`; `createIntegrationEnvironment` ya ejecuta el ciclo reversible de 42 migraciones. No requiere cambios funcionales.
- `apps/api/vitest.config.ts` — `testTimeout: 30_000`, `hookTimeout: 30_000`, `fileParallelism: false`; aquí o en `globalSetup` se publica el aviso local de omisión cuando falta `TEST_DATABASE_URL`.
- `apps/api/package.json` — `test: vitest run`; `pretest` compila core/telemetry/fuel/analysis. No requiere cambios de script.
- `package.json` — `pnpm test` orquesta todos los paquetes; el aviso de `@geokontrol/api` debe verse en esa salida sin fallar el comando.
- `infra/migrations/202612260004_crew_correction_audit.sql` — `dispatch_events` es append-only con triggers `BEFORE UPDATE OR DELETE` y `BEFORE TRUNCATE`; la limpieza de fixtures de prueba desactiva solo el trigger de `DELETE` dentro de una transacción de test y lo reactiva antes del `COMMIT`.

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/test/integration/e02-despacho.test.ts` — extraer helpers de admin/empresa/usuarios/pedidos, limpiar fixtures del suite sobre base desechable en `beforeEach` (trigger append-only desactivado solo dentro de la limpieza) y reiniciar el mock OSRM por caso — REQ-02, REQ-03.
- [x] `apps/api/test/integration/e02-despacho.test.ts` — sacar E02-S3 del `it` de E02-S2 a un `it` propio con usuarios, sesiones, catálogos, pedidos y dos viajes abiertos semilla para conservar los folios y aserciones existentes — REQ-01, REQ-05.
- [x] `apps/api/test/integration/e02-despacho.test.ts` — hacer que E02-S2, E02-S4 y E02-S5 siembren su admin/empresa/usuarios/sesiones sin reutilizar datos de casos previos — REQ-02, REQ-03.
- [x] `apps/api/vitest.config.ts` y `apps/api/test/global-setup.ts` — mostrar, solo cuando falta `TEST_DATABASE_URL` fuera de CI, un aviso explícito de integración PostgreSQL omitida y de cómo ejecutarla, manteniendo `hookTimeout: 30_000` — REQ-04.
- [x] `_bmad-output/backlog/story-suite-integracion-e02-por-historia-y-aviso-local.md` y su plan — registrar verificación con hora local, pruebas por caso/completas, diferidos y dejar ambos en `built` — REQ-06.

**Acceptance Criteria:**
- REQ-01: WHEN se ejecuta `e02-despacho.test.ts`, the system shall correr E02-S3 en un `it` propio con fixtures propias.
- REQ-02: WHEN se ejecuta cada `it` con filtro `-t` o la suite completa en cualquier orden, the system shall pasar cada caso creando sus usuarios, sesiones, catálogos, pedidos y viajes propios.
- REQ-03: WHEN se ejecuta solo E02-S4 con PostgreSQL 18 nuevo, the system shall iniciar sesión y sembrar sus fixtures sin reutilizar datos previos.
- REQ-04: WHEN se ejecuta `pnpm test` local sin `TEST_DATABASE_URL`, the system shall mostrar un aviso explícito de omisión de la integración PostgreSQL y cómo ejecutarla, sin hacer fallar las unitarias ni ensuciar el CI con base.
- REQ-05: WHEN se compara la suite E02 con la línea base, the system shall conservar todas las aserciones funcionales existentes y la cobertura de las cinco historias.
- REQ-06: WHEN se revisan el diff, `pnpm -r typecheck` y `pnpm build`, the system shall limitar el cambio a pruebas/configuración de test/documentación sin tocar producción, contrato ni migraciones.

## Implementation Notes

Construido sobre `7ded79d339137b4a55e67902330a587939b8b7fd` en `main`.

- `apps/api/test/integration/e02-despacho.test.ts`:
  - `beforeEach` limpia en una transacción las filas de auth/comercial/despacho de la suite sobre la base desechable (incluye `alerts`, `geofences`, `operational_incidents` antes de `osrm_validations`, y `trip_verdicts`/`analysis_trip_summaries` por cascada de `trips`; `PUT /admin/company` crea la fila de `geofences` y los arranques/cierres generan las demás filas). Reinicia el mock OSRM y asevera que `dispatch_events_immutable` queda habilitado (`tgenabled='O'`) tras el `COMMIT`; solo lo desactiva dentro de la limpieza y el `ROLLBACK` restaura cualquier fallo. Requiere el rol dueño de las tablas y el nombre del trigger de la migración `202612260004`.
  - Helpers compartidos de siembra (`seedAdminAndCompany`, `createRoleUser`, `createTestOrder`, `shipmentFor`) y respuestas OSRM deterministas (`validationRouteOsrmResponse`, `planOsrmResponse`, que responde validación para dos coordenadas).
  - E02-S1 conserva sus fixtures y usa los helpers comunes.
  - E02-S2, E02-S4 y E02-S5 crean su admin, empresa, usuarios, sesiones y datos (E02-S2 usa `s.trips`/`d.trips`/`v.trips`; E02-S4 usa `s.special`/`v.special`; E02-S5 usa `s.life`/`v.life`/`d.life`). Las salidas de S2, S3 y S4 se fijan al mediodía del día operativo para no cruzar medianoche local.
  - E02-S3 es un `it` propio (`supports E02-S3 crew, confirmed busy operator and unit release on PostgreSQL 18`) con usuarios/sesiones `s.crew`/`d.crew`/`v.crew`, catálogos y pedidos; siembra dos viajes abiertos semilla V-01/V-02 (el segundo con `Operador Uno` y confirmación de operador ocupado) para conservar intactas las aserciones de folios V-03..V-06, `TRIP_OPERATOR_BUSY`, conteos y tablas.
  - Se conservan todas las aserciones funcionales existentes; no se cambia el número de folio esperado ni ningún comportamiento asertado. `shipmentFor` falla con mensaje explícito si falta `shipment_id`.
- `apps/api/vitest.config.ts`, `apps/api/test/global-setup.ts` y `apps/api/test/global-setup.test.ts`: `globalSetup` imprime un aviso explícito en español cuando falta `TEST_DATABASE_URL` fuera de CI (nombra la integración PostgreSQL de E02/API omitida, la variable `TEST_DATABASE_URL` y los comandos `docker run` y `pnpm --filter @geokontrol/api test`); con la variable definida o en CI no imprime nada. Se mantiene `hookTimeout: 30_000` y hay prueba unitaria del aviso.
- Diferidos: ninguno nuevo. Los tickets A (documental, ya hecho) y C (refactor de despacho) permanecen fuera de este alcance sin cambios.

## Plan Change Log

## Review Triage Log

- Revisión `quick` de cierre (2026-12-29): 0 hallazgos; solo pruebas/configuración/documentación, aserciones funcionales conservadas y verificación completa en verde.
- Revisión por lentes (2026-12-29): parches aplicados al orden de limpieza (`operational_incidents` antes de `osrm_validations`), aserción del trigger activo, respuesta OSRM de validación para dos coordenadas, salida fija al mediodía en S2/S3/S4, guarda `CI` y redacción del aviso, prueba unitaria de `global-setup`, `shipmentFor` explícito y documentación del alcance real de la limpieza/casillas del plan. Sin hallazgos críticos abiertos.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: limpio en todo el monorepo.
- `pnpm build` -- expected: compilación completa sin errores.
- `pnpm test` sin `TEST_DATABASE_URL` -- expected: aviso visible de omisión de integración PostgreSQL de E02/API y todas las unitarias verdes.
- PostgreSQL 18 desechable NUEVO en 55432: `docker run -d --rm --name gktest-pg -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine` y `$env:TEST_DATABASE_URL='postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable'`; `pnpm --filter @geokontrol/api exec vitest run test/integration/e02-despacho.test.ts -t "<caso>"` por caso y la suite aislada completa -- expected: E02-S1..S5 verdes, incluido E02-S4 aislado y E02-S3 en su `it`, con ciclo de 42 migraciones.
- `$env:TEST_DATABASE_URL='...'; pnpm --filter @geokontrol/api test` contra PostgreSQL 18 desechable NUEVO en 55432 -- expected: suite completa de API verde con ciclo de 42 migraciones; reportar hora local y fallos; retirar contenedor.
- `git diff --name-only` y `git diff --stat` -- expected: solo pruebas/config/docs; sin producción, contrato ni migraciones.

**Resultados tras parches de revisión (hora local America/Mexico_City, 2026-12-29):**
- `pnpm -r typecheck`: OK.
- `pnpm build`: OK 01:59:31–02:01:23.
- `pnpm test` sin `TEST_DATABASE_URL`: exit 0, 01:48:50–01:59:15; aviso de omisión visible en la salida de `@geokontrol/api`; unitarias verdes: core 68/68, telemetry 205/205, analysis 59/59, fuel 18/18, API 323 passed | 285 skipped (608; 30 archivos passed | 32 skipped), worker 122/122, web 376/376, mobile 67/67.
- PostgreSQL 18 desechable NUEVO en 55432 con ciclo de 42 migraciones (`schema_migrations`=42, `202612280001`):
  - E02 aislada por caso con `-t`: S1 01:29:13–01:29:48, S2 01:29:48–01:30:17, S3 01:30:17–01:30:45, S4 01:30:45–01:31:08, S5 01:31:08–01:31:38; cada una 1 passed | 4 skipped, exit 0.
  - E02 completa: 5/5, 01:31:38–01:32:18; E02 con `--sequence.shuffle --sequence.seed=20261229`: 5/5, 01:32:18–01:32:58.
- PostgreSQL 18 desechable NUEVO en 55432 para la suite completa de API: `pnpm --filter @geokontrol/api test` 62/62 archivos y 608/608 pruebas, 01:33:18–01:48:39, exit 0, sin aviso por falta de `TEST_DATABASE_URL` (AVISO_COUNT=0); contenedor retirado al terminar.
- Diff: solo `apps/api/test/integration/e02-despacho.test.ts`, `apps/api/vitest.config.ts`, `apps/api/test/global-setup.ts`, `apps/api/test/global-setup.test.ts` y documentación (`ticket`/plan); sin producción, contrato ni migraciones.
- Verificación de cierre 2026-12-29 02:04-02:23 (America/Mexico_City): typecheck/build OK; pnpm test sin PG con aviso visible y unitarias verdes; API completa 62/62 archivos y 608/608 pruebas con PostgreSQL 18 desechable NUEVO en 55432 y ciclo de 42 migraciones, sin aviso de omisión. Ticket cerrado en done.
