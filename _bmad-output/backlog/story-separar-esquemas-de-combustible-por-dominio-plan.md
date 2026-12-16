---
title: 'Separar los esquemas de combustible por dominio'
type: refactor
ticket: 'story-separar-esquemas-de-combustible-por-dominio'
created: '2026-12-16'
status: built
baseline_revision: 'e3b2248aee3f136c94e968bf666c291aa7d62656'
route: full
route_source: auto
risk: low
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml'
  - 'packages/core/src/schemas.ts'
  - 'packages/core/src/index.ts'
  - 'packages/fuel/src/index.ts'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04; INV-15; AD-54

**Problem:** Los esquemas, DTOs y constantes de combustible (E04) crecieron dentro de `packages/core/src/schemas.ts` y comparten archivo con los de otras épicas; cada cambio de combustible obliga a navegar un archivo de 2,804 líneas que mezcla dominios.

**Approach:** Mover literalmente el bloque de combustible (constantes, helpers decimales, DTOs, esquemas de cargas/tramos/referencia/vista global) a un módulo de dominio `packages/core/src/fuel.ts`, reexportado por `packages/core/src/index.ts`, dejando `schemas.ts` sin ese bloque y sin cambios en el resto de esquemas. Extraer solo el helper privado `IsoDateTimeSchema` a un módulo interno `iso-datetime.ts` (no reexportado) para que `schemas.ts` y `fuel.ts` lo compartan sin exportarlo ni crear ciclos.

## Boundaries & Constraints

**Always:** `INV-15` (sin columna/aislamiento nuevos) y `AD-54` (decimales como cadena con escala fija); conservar literalmente todos los nombres y tipos exportados, validaciones, mensajes, escalas decimales, uniones, defaults y privados del bloque; mantener reexportación completa desde `@geokontrol/core`; conservar sin cambios `packages/fuel`, API, web, contrato HTTP y códigos de error.

**Never:** cambiar el contrato HTTP, los DTOs públicos, los códigos de error, el resto de esquemas de `packages/core/src/schemas.ts`, `packages/fuel/src/`, la web, migraciones, dependencias ni pruebas; agregar exports nuevos a `@geokontrol/core`; renombrar símbolos o dividir otros dominios.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01, REQ-02 | Inspección de `packages/core/src` y `@geokontrol/core` | Bloque de combustible en `schemas.ts` | Esquemas/DTOs/constantes de combustible en `fuel.ts`, reexportados por `index.ts` con exactamente los mismos nombres y tipos; `schemas.ts` sin el bloque | Sin error |
| REQ-03 | Esquemas de combustible tras el movimiento | `FuelLitersSchema`, `FuelCostMxnSchema`, `FuelLoadListQuerySchema`, `FuelReferenceL100kmSchema`, `normalizeFuelReferenceL100km`, `parseFuelDecimalCents`, `formatFuelDecimalCents` y demás DTOs | Mismos `parse`/`safeParse`, mensajes, escalas, uniones y defaults; mismos tipos inferidos | Mismos mensajes de validación |
| REQ-04 | Suites del monorepo | `typecheck`, build con core primero y suites core, fuel, api y web | Todas en verde sin reescribir aserciones ni agregar dependencias; diff limitado a `packages/core/src/` y el plan | Sin fallos nuevos; reportar hora y diferidos |

</frozen-after-approval>

## Code Map

- `packages/core/src/schemas.ts:2145-2804` — bloque de combustible a mover: constantes `FUEL_*`, `parseFuelDecimalCents`/`formatFuelDecimalCents`, `decimal2InputSchema`, DTOs de cargas, tramos/atribución, reconciliación, referencia y vista global (`Fleet*`). Depende de `z`, `isValidCalendarDate`, `IsoDateTimeSchema`, `TripVerdictSchema`; `BooleanQuerySchema`, `FuelCalendarDateSchema`, `FuelDecimal*Schema`, `FleetLatestSegmentSchema` y mensajes son privados del bloque.
- `packages/core/src/schemas.ts:1285-1289` — `IsoDateTimeSchema` privado compartido por schemas y combustible; pasa a módulo interno `iso-datetime.ts` para no añadir un export público ni un ciclo.
- `packages/core/src/schemas.ts:244` y `1681` — `isValidCalendarDate` y `TripVerdictSchema` ya exportados; `fuel.ts` los importa de `./schemas.js` sin modificar `schemas.ts` en esos puntos.
- `packages/core/src/index.ts:1-3` — añade `export * from './fuel.js';` tras los exports actuales; no cambia los tres existentes.
- `packages/core/package.json` y `tsconfig.json` — `exports` apunta a `index.ts`/`dist`; sin cambios.
- `packages/fuel/src/*` y `apps/web`, `apps/api` — consumidores de `@geokontrol/core`; no se editan.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/iso-datetime.ts` — crear módulo interno con `IsoDateTimeSchema` movido literalmente de `schemas.ts` — REQ-01, REQ-03.
- [x] `packages/core/src/fuel.ts` — crear módulo de dominio con el bloque completo de combustible movido literalmente de `schemas.ts`, importando `z`, `IsoDateTimeSchema`, `isValidCalendarDate` y `TripVerdictSchema` — REQ-01, REQ-03.
- [x] `packages/core/src/schemas.ts` — eliminar el bloque de combustible y la definición local de `IsoDateTimeSchema`; importar este último de `./iso-datetime.js` — REQ-01, REQ-02.
- [x] `packages/core/src/index.ts` — reexportar `fuel.js` junto a `schemas.js` — REQ-01, REQ-02.
- [x] Verificar typecheck, build con core primero y suites core, fuel, api y web con PostgreSQL desechable; registrar horas y diferidos — REQ-04.

**Acceptance Criteria:**
- REQ-01: WHEN se inspecciona `packages/core/src/`, the system shall presentar el bloque de combustible en `fuel.ts`, reexportado por `@geokontrol/core`.
- REQ-02: WHEN se compara la superficie exportada de `@geokontrol/core` antes y después, the system shall conservar exactamente los mismos nombres y tipos exportados.
- REQ-03: WHEN se ejercitan los esquemas de combustible, the system shall conservar reglas, mensajes, escalas decimales, uniones y defaults sin deriva.
- REQ-04: WHEN corren typecheck, build y las suites de core, fuel, api y web, the system shall pasar sin reescribir aserciones ni agregar dependencias.

## Implementation Notes

Implementado por subagente según plan; el dueño del encargo pre-autorizó construir, verificar y confirmar en `main`.

- `fuel.ts` contiene 660 líneas del bloque de combustible movidas literalmente (comparación byte a byte contra `e3b2248:packages/core/src/schemas.ts:2145-2804`, sin CRLF remanentes), más 3 imports; `iso-datetime.ts` conserva literalmente `IsoDateTimeSchema`; `schemas.ts` pierde el bloque y la definición local de ese helper; `index.ts` añade `export * from './fuel.js';`. La superficie exportada conserva exactamente 513 símbolos, sin faltantes ni altas.
- Verificación (2026-12-16, hora local): `pnpm -r typecheck` limpio 15:42:40–15:43:56; `pnpm --filter @geokontrol/core build` 15:44:01–15:44:07 y `pnpm build` limpio 15:44:07–15:45:51; `@geokontrol/core` 24/24 en 1 archivo 15:46:00–15:46:16; `@geokontrol/fuel` 17/17 en 2 archivos 15:46:00–15:46:19; `@geokontrol/web` 245/245 en 12 archivos 15:46:00–15:48:05; `@geokontrol/api` 352/352 en 25 archivos 15:48:26–15:55:26 contra PostgreSQL 18 desechable `gktest-pg` en 55432 (el `pretest` recompiló core, telemetry y fuel); `@geokontrol/worker` 67/67 en 6 archivos 16:06:42–16:07:23. Sin fallos; contenedor desechable retirado.
- Revisión `bmad-review` posterior: se normalizaron los dos CRLF introducidos en `fuel.ts` (ahora bloque byte a byte idéntico a `e3b2248`); verificación posterior `pnpm -r typecheck` 16:07:54–16:08:59, core build 16:08:59–16:09:06, core 24/24 16:09:12–16:09:20, fuel 17/17 16:09:12–16:09:21 y worker 67/67 16:09:12–16:09:48. Sin diferidos nuevos.

## Plan Change Log

## Review Triage Log

- Review quick, 2026-12-16: sin hallazgos (inspección del diff por subagente sin contexto). Se comprobó la reexportación desde `index.ts`, el movimiento literal del bloque y la ausencia de cambios en contrato, errores y otros esquemas.
- Revisión `bmad-review`, 2026-12-16: adversarial reportó 11 hallazgos (2 CRLF espurios en `fuel.ts`, acoplamiento de imports con `schemas.ts`, falta de pruebas de superficie/barrera, helper interno en `iso-datetime.ts`, nota que citaba `HEAD` en vez del baseline, falta de suite worker, plan en `built`/ticket sin cerrar, referencia de arquitectura desactualizada, mezcla de subdominios en `fuel.ts` y evidencia de review quick); edge-case-hunter y verification-gap sin hallazgos. Se parcheó lo crítico real: CRLF normalizados en `fuel.ts` (bloque byte a byte idéntico al baseline), nota corregida a `e3b2248`, worker verificado y triage registrado. El resto se rechaza por ser fuera del alcance mecánico del ticket o preferencia estructural sin defecto; `status: built` es intencional por instrucción del dueño.

## Design Notes

Dependencias internas (A → B significa que A importa de B; grafo acíclico verificado):
- `iso-datetime.ts` → `zod`.
- `fuel.ts` → `zod`, `iso-datetime.ts`, `schemas.ts` (`isValidCalendarDate`, `TripVerdictSchema`).
- `schemas.ts` → `zod`, `roles.ts`, `iso-datetime.ts`.
- `index.ts` → reexporta `roles.ts`, `errors.ts`, `schemas.ts` y `fuel.ts`.

`fuel.ts` no es importado por `schemas.ts`; así no hay ciclo, y `IsoDateTimeSchema` no se añade a la superficie pública de `@geokontrol/core` porque `iso-datetime.ts` no se reexporta en `index.ts`. Los cuerpos, nombres, mensajes, escalas, uniones y defaults se mueven literalmente; no se consolidan helpers ni se reescriben esquemas.

## Verification

**Commands:**
- `pnpm -r typecheck` — expected: limpio en todo el monorepo. Registrado 2026-12-16 15:42:40–15:43:56.
- `pnpm --filter @geokontrol/core build && pnpm build` — expected: core compilado primero y build completo sin errores. Registrado core 15:44:01–15:44:07 y build 15:44:07–15:45:51.
- `pnpm --filter @geokontrol/core test` — expected: suite core en verde sin cambios. Registrado 24/24 en 1 archivo, 2026-12-16 15:46:00–15:46:16.
- `pnpm --filter @geokontrol/fuel test` — expected: suite fuel en verde sin cambios. Registrado 17/17 en 2 archivos, 2026-12-16 15:46:00–15:46:19.
- `docker run -d --rm --name gktest-pg -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine` y `$env:TEST_DATABASE_URL='postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable'; pnpm --filter @geokontrol/api test` — expected: suite completa de API en verde contra PostgreSQL desechable en 55432; registrar hora y fallos; retirar el contenedor. Registrado 352/352 en 25 archivos, 2026-12-16 15:48:26–15:55:26, sin fallos.
- `pnpm --filter @geokontrol/web test` — expected: suite web en verde sin cambios; registrar hora. Registrado 245/245 en 12 archivos, 2026-12-16 15:46:00–15:48:05.
- `pnpm --filter @geokontrol/worker test` — expected: suite worker en verde sin cambios; registrar hora. Registrado 67/67 en 6 archivos, 2026-12-16 16:06:42–16:07:23.
- Tras parche de CRLF en `fuel.ts`: `pnpm -r typecheck` 16:07:54–16:08:59, core build 16:08:59–16:09:06, `@geokontrol/core` 24/24 16:09:12–16:09:20, `@geokontrol/fuel` 17/17 16:09:12–16:09:21 y `@geokontrol/worker` 67/67 16:09:12–16:09:48.
