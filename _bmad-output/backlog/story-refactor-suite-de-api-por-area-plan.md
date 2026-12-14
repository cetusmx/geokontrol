---
title: 'Partir la suite de integración de la API por área'
type: refactor
ticket: story-refactor-suite-de-api-por-area
created: '2026-12-14'
status: built
baseline_revision: '90b01526323ccdf29ce4be682ddba552d851e41d'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - 'apps/api/test/api.integration.test.ts'
  - 'apps/api/vitest.config.ts'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04

**Problem:** `apps/api/test/api.integration.test.ts` reúne 10,518 líneas y 90 pruebas de E01/E02/E05/E09 con su arranque de migraciones y helpers duplicados dentro de un solo `describe`, de modo que cualquier área obliga a cargar y ejecutar el archivo completo.

**Approach:** Extraer a `apps/api/test/support/` el ciclo de migraciones, la creación del `Pool` y la app, los usuarios/cookies base y los helpers de viajes, puntos, geocercas, corralón y veredicto; repartir las 90 pruebas en archivos por área bajo `apps/api/test/integration/` de 2,500 líneas o menos, cada uno con su propio arranque; fijar `fileParallelism: false` en `apps/api/vitest.config.ts` y eliminar el archivo viejo.

## Boundaries & Constraints

**Always:** conservar los 90 casos y sus aserciones sin fundirlos ni borrarlos; cada archivo de `integration/` debe pasar solo con `TEST_DATABASE_URL`; mantener el orden interno donde los casos dependen de estado; conservar la suite total de API en 297 pruebas o más; dejar el ticket en `built` y registrar lo diferido.

**Never:** tocar código de producción (`apps/api/src`, `packages/*`), esquema, contrato, dependencias, `infra.test.ts` ni las otras suites de prueba existentes; cambiar `vitest.config.ts` más allá de `fileParallelism: false` y su comentario; apuntar la corrida a la base de desarrollo.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01 | Búsqueda del arranque de migraciones | `apps/api/test/` | Una sola definición en `test/support/` | Sin copias en los archivos de prueba |
| REQ-02 | Archivos de `test/integration/` | Reparto por área | Al menos 4 archivos, todos ≤ 2,500 líneas; el archivo viejo no existe | Sin error |
| REQ-03 | Corrida individual | Cada archivo con `TEST_DATABASE_URL` | Pasa solo, sin depender de otros | Sin carreras de esquema |
| REQ-03 | Corrida completa | `pnpm --filter @geokontrol/api test` | Secuencial por `fileParallelism: false`; sin errores de esquema | Sin error |
| REQ-04 | Totales | Suite completa de API | ≥ 297 pruebas en verde; mismas aserciones | Sin casos borrados ni fundidos |

</frozen-after-approval>

## Code Map

- `apps/api/test/api.integration.test.ts:1-10526` — fuente de las 90 pruebas: cabecera y migraciones 1-146; `describe.skipIf` 84-10526; E01/E01-S4 153-1339; E02-S1..S5 1341-3593; E09-S1..S4 3595-5933; E05 ingesta/posición/geocercas 5935-8229; E05 jornada 8231-9070; E05 cierre y veredicto 9072-10525.
- `apps/api/test/api.integration.test.ts:61-82` — lista fija `MIGRATION_FILES` que se mueve íntegra a soporte.
- `apps/api/vitest.config.ts:1-10` — `defineConfig` con `testTimeout: 30_000`; solo se añade `fileParallelism: false` con comentario.
- `apps/api/test/infra.test.ts` — lista de migraciones de otra suite; no se toca.
- **Destino:** `apps/api/test/support/index.ts` (migraciones, entorno/app/OSRM, usuarios y cookies base), `apps/api/test/support/telemetry.ts` (helpers de viajes, puntos, geocercas, corralón y veredicto), y `apps/api/test/integration/`: `e01-pedidos.test.ts` (8), `e02-despacho.test.ts` (4), `e09-catalogos.test.ts` (4), `e05-telemetria-geocercas.test.ts` (34), `e05-jornada-cierre.test.ts` (40).

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/test/support/index.ts` — mover `MIGRATION_FILES`, `extractMigrationSection`, el ciclo down/up dos veces, `createPool`, `verifyMigrationsApplied`, `buildApp` con OSRM mutable, y helpers de usuarios/cookies base — una sola definición del arranque.
- [x] `apps/api/test/support/telemetry.ts` — centralizar helpers compartidos de viajes, puntos, geocercas, corralón y veredicto con parámetros explícitos — usados por los archivos de integración.
- [x] `apps/api/test/integration/e01-pedidos.test.ts`, `e02-despacho.test.ts`, `e09-catalogos.test.ts` — mover las pruebas de E01/E02/E09 conservando cada caso y aserción; cada uno arranca su entorno desde `support/`.
- [x] `apps/api/test/integration/e05-telemetria-geocercas.test.ts`, `e05-jornada-cierre.test.ts` — dividir E05 en dos archivos ≤ 2,500 líneas con su propio arranque, conservando el orden de los casos.
- [x] `apps/api/vitest.config.ts` — añadir `fileParallelism: false` con comentario sobre las migraciones compartidas — único cambio de configuración admitido.
- [x] Eliminar `apps/api/test/api.integration.test.ts`; verificar archivos, líneas, corridas individuales, suite completa, typecheck y build; dejar el ticket en `built` y registrar lo diferido en `deferred-work.md`.

**Acceptance Criteria:**
- REQ-01: WHEN se busca el arranque de migraciones en `apps/api/test/`, the system shall mostrar una sola definición bajo `test/support/`.
- REQ-02: WHEN se listan `apps/api/test/integration/`, the system shall mostrar al menos cuatro archivos de 2,500 líneas o menos y ningún `api.integration.test.ts`.
- REQ-03: WHEN se corre cada archivo nuevo solo con `TEST_DATABASE_URL`, the system shall pasarlo sin depender de los demás; WHEN corre la suite completa, `vitest.config.ts` shall serializar archivos con `fileParallelism: false` y pasar sin errores de esquema.
- REQ-04: WHEN corre la suite completa de API, the system shall pasar 297 pruebas o más con las mismas aserciones.

## Implementation Notes

- Refactor completado el 2026-12-14. `apps/api/test/support/index.ts` concentra la única definición del arranque: `MIGRATION_FILES`, ciclo reversible abajo/arriba dos veces, `verifyMigrationsApplied`, `createPool`, `buildApp` con el doble mutable de OSRM, usuarios/cookies base (`seedBaseAdmin`, `ensureBaseAdmin`, `ensureUser`, `loginAs`, `createSessionUser`, `cookieFor`, `parseSetCookieValue`). `apps/api/test/support/telemetry.ts` concentra los helpers de viajes, puntos, geocercas, corralón y veredicto.
- `apps/api/test/api.integration.test.ts` se eliminó y sus 90 pruebas quedaron en cinco archivos de `apps/api/test/integration/`: `e01-pedidos.test.ts` (8 pruebas, 1,216 líneas), `e02-despacho.test.ts` (4, 2,283), `e09-catalogos.test.ts` (4, 2,229), `e05-telemetria-geocercas.test.ts` (34, 2,259) y `e05-jornada-cierre.test.ts` (40, 2,122). Todos hacen su propio arranque desde `support/`.
- `apps/api/vitest.config.ts` añadió `fileParallelism: false` con comentario; es el único cambio de configuración. No se tocaron producción, esquema, contrato, dependencias ni otras suites.
- Verificación 2026-12-14: cada archivo de `integration/` pasó solo con `TEST_DATABASE_URL` (8 + 4 + 4 + 34 + 40 = 90); `pnpm --filter @geokontrol/api test` con PostgreSQL 18 desechable terminó 297/297 en verde a las 15:51:57 locales (inicio 15:47:43), 17 archivos, sin errores de esquema; `pnpm -r typecheck` y `pnpm build` limpios.
- Diferido en `_bmad-output/initiative-geokontrol/deferred-work.md`: dividir las demás suites de integración de la API fuera de este ticket y unificar los helpers locales que permanecen por área.

## Plan Change Log

## Review Triage Log

## Design Notes

- **Arranque único:** el ciclo reversible de migraciones (abajo, arriba, abajo, arriba), la verificación de `schema_migrations`, el `Pool`, `buildApp` y el doble mutable de OSRM viven solo en `support/index.ts`; cada archivo hace su propio `beforeAll`/`afterAll` sobre esa fábrica.
- **Helpers con estado explícito:** los helpers de telemetría reciben `pool` y los identificadores que antes capturaban por clausura (`userId`, `operatorId`, `corralonId`, centro), para compartir una sola definición sin alterar los datos que siembran.

## Verification

**Commands:**
- Conteo de líneas y `grep` del arranque de migraciones — expected: ≥ 4 archivos ≤ 2,500 líneas; una definición en `test/support/`; sin `api.integration.test.ts`.
- `pnpm --filter @geokontrol/api exec vitest run apps/api/test/integration/<archivo>.test.ts` — expected: cada archivo pasa solo con `TEST_DATABASE_URL`.
- `pnpm --filter @geokontrol/api test` con PostgreSQL 18 desechable — expected: ≥ 297 pruebas en verde, sin errores de esquema.
- `pnpm -r typecheck` y `pnpm build` — expected: sin errores.
