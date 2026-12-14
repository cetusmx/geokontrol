---
type: story
title: "Partir la suite de integración de la API por área"
refined: true
hitl: false
risk: medium
okrs: []
invariants: []
context:
  - "apps/api/test/api.integration.test.ts"
  - "apps/api/test/support"
after: []
---

# Partir la suite de integración de la API por área

## Description

`apps/api/test/api.integration.test.ts` tiene 10,518 líneas y 90 pruebas de cinco épicas en un solo archivo. Esta parte extrae el arranque común a un módulo de soporte y reparte las pruebas por área en archivos que corren solos.

## Requirements

- **REQ-01 — Soporte compartido:** WHEN una suite de integración arranca, shall obtener migraciones arriba y abajo, `createPool`, usuarios base y los helpers de viajes, puntos y geocercas de un módulo compartido bajo `apps/api/test/support/`; no shall haber copias de ese arranque en los archivos de prueba.
- **REQ-02 — Por área:** las pruebas del archivo viejo shall quedar repartidas en al menos cuatro archivos nuevos bajo `apps/api/test/integration/` —E01/E02 (despacho), E05 (telemetría, cierre y veredicto), E09 (catálogos) y la administración del seguimiento— de **2,500 líneas o menos** cada uno; `api.integration.test.ts` desaparece.
- **REQ-03 — Cada archivo corre solo, sin pisarse:** WHEN se corre un archivo de `integration/` con `TEST_DATABASE_URL`, shall pasar por sí mismo sin depender del orden de los demás. Como cada archivo rehace las migraciones arriba y abajo sobre la misma base, la suite completa no puede correr dos archivos de integración a la vez: `apps/api/vitest.config.ts` shall fijar `fileParallelism: false` con un comentario que lo explique, y la suite completa con `pnpm --filter @geokontrol/api test` shall pasar sin errores de esquema.
- **REQ-04 — Mismas pruebas:** no se borra ni se funde ningún caso; el total de pruebas de API shall ser **297 o más**, y ninguna aserción cambia de sentido.

## Invariants & Boundaries

- Binding invariants: ninguna nueva.
- Must not change: código de producción (`apps/api/src`, `packages/*`), esquema, contrato ni dependencias.
- Must not change: qué prueba cada caso; solo dónde vive y cómo arranca.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01 | Búsqueda del arranque de migraciones | Una sola definición en `test/support/` | `grep` |
| REQ-02 | Archivos de `test/integration/` | Al menos 4, todos ≤ 2,500 líneas; el archivo viejo no existe | Conteo y listado |
| REQ-03 | Corrida individual de cada archivo nuevo | Cada uno pasa solo con `TEST_DATABASE_URL` | `pnpm --filter @geokontrol/api exec vitest run <archivo>` uno por uno |
| REQ-03 | Corrida completa de la API | Sin carreras de migraciones; `fileParallelism: false` en `vitest.config.ts` | `pnpm --filter @geokontrol/api test` |
| REQ-04 | Totales | API ≥ 297 pruebas en verde con la suite completa | `pnpm --filter @geokontrol/api test` |

Verify: cada área tiene su archivo de 2,500 líneas o menos, cada uno pasa solo, y la suite completa sigue con 297 pruebas o más en verde.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo-retrospective.md`, H-12 y H-26
- code — `apps/api/test/api.integration.test.ts` (10,518 líneas y 90 pruebas al abrir el ticket), `apps/api/test/infra.test.ts` (lista fija de migraciones)

## Notes

- Parte 6 de las seis del refactor dividido. Independiente de las demás; la más mecánica pero la de mayor volumen.
- Prohibido quitar o fusionar casos para que el archivo quepa: si un área pasa de 2,500 líneas, se reparte en dos archivos de esa área.
- Ojo con `infra.test.ts` y la lista de migraciones: es otra suite y no se toca.
- Reporta el antes y el después del conteo de pruebas y la lista de archivos con sus líneas.

- Decision: 2026-12-14 — al partir la suite en varios archivos que rehacen migraciones sobre la misma base, la corrida completa de vitest los ejecutaría en paralelo por defecto y se pisarían; se fija `fileParallelism: false` en `apps/api/vitest.config.ts` con comentario. Es el único cambio de configuración admitido.

- Decision: 2026-12-14 — cerrado en `done` sobre `6bc2940`. Verificación propia: el archivo único ya no existe y hay cinco archivos en `test/integration/` de 1,216 a 2,283 líneas (todos ≤ 2,500); `MIGRATION_FILES` solo se define en `test/support/index.ts`; `fileParallelism: false` con su comentario en `vitest.config.ts`; `@geokontrol/api` 297/297 en 17 archivos a las 15:56 y `typecheck` limpio. Con esto terminan las seis partes del refactor de E05.
