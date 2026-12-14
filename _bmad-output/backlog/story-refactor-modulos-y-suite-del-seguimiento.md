---
type: story
title: "Partir los módulos y la suite que creció el seguimiento"
refined: true
hitl: false
risk: medium
okrs: []
invariants: [INV-15]
context:
  - "packages/telemetry/src/geofences.ts"
  - "apps/worker/src/daily.ts"
  - "apps/api/src/telemetry/journey.ts"
  - "apps/web/src/pages/MonitoreoPage.tsx"
  - "apps/api/test/api.integration.test.ts"
after: []
---

# Partir los módulos y la suite que creció el seguimiento

## Description

La épica de seguimiento dejó un módulo de 1,009 líneas con once responsabilidades, siete trabajos horarios en un archivo, una función de 266 líneas, una pantalla de 1,562 y una suite de API de 9,318. El costo no es estético: cada historia nueva entra a un archivo donde no puede distinguir su parte, y ninguna suite se puede correr por épica.

## Requirements

- **REQ-01 — Geocercas por responsabilidad:** WHEN se lee `packages/telemetry`, la evaluación de corralón, corredor, parada, demora y aviso de arranque shall vivir en módulos separados, y `geofences.ts` shall quedar como orquestador de menos de 400 líneas.
- **REQ-02 — Trabajos por archivo:** WHEN se lee `apps/worker/src`, cada trabajo horario shall tener su archivo, con el sobre de `pg_try_advisory_lock` compartido en un solo ayudante.
- **REQ-03 — Jornada por fuente:** WHEN se lee `loadUnitJourney`, shall quedar partida por fuente de datos, sin una función de más de 100 líneas.
- **REQ-04 — Pantalla por panel:** WHEN se lee `MonitoreoPage.tsx`, la tabla de unidades, el mapa, la jornada y las alertas shall ser componentes propios, y la página shall quedar por debajo de 500 líneas.
- **REQ-05 — Suite por épica:** WHEN se corre la suite de API, shall poder ejecutarse la parte de una épica sin cargar las demás, y ninguna prueba nueva shall entrar al archivo de integración compartido.
- **REQ-06 — Lectores únicos:** WHEN se lee `company_settings`, shall existir un solo lector de parámetros con una sola política de respaldo.

## Invariants & Boundaries

- Must not change: comportamiento observable alguno. Es movimiento de código y extracción, no reescritura; las suites pasan con las mismas aserciones y los mismos conteos.
- Must not change: esquema, migraciones, contrato público ni códigos de error.
- Must not change: el orden de bloqueo ni el consumo de `seq` de ninguna escritura; el refactor no introduces transacciones nuevas.
- Must not change: no se agregan dependencias.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01 | Conteo de líneas y exportaciones | `geofences.ts` < 400 líneas; una responsabilidad por módulo | Conteo en el árbol |
| REQ-02 | Conteo de líneas por trabajo | Un archivo por trabajo; un solo sobre de advisory lock | Conteo y revisión |
| REQ-03 | Tamaño de las funciones de jornada | Ninguna > 100 líneas | Revisión |
| REQ-04 | Tamaño de la página | `MonitoreoPage.tsx` < 500 líneas; cuatro componentes nuevos | Conteo |
| REQ-05 | Ejecución por épica | La suite de E05 corre sola; el archivo compartido no crece | Scripts de prueba |
| REQ-06 | Búsqueda del lector de ajustes | Una sola función de lectura de `company_settings` | `grep` |
| Todos | Suites y typecheck | Mismos resultados que antes: core, telemetría, worker, API y web | `pnpm -r test` y `pnpm -r typecheck` |

Verify: el árbol conserva el comportamiento y las suites en verde, y cada módulo que tocó la épica se puede leer por partes sin perder su responsabilidad.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo-retrospective.md`, H-09 a H-14, H-17 a H-21, H-26
- previous — `_bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/epic-catalogos-operativos-retrospective.md`, acción 14 (nunca aterrizada)
- code — `apps/api/src/dispatch/trips.ts`, que sigue en 3,181 líneas y es el techo del repo

## Notes

- Origen: retrospectiva de E05, vista de crecimiento y duplicación. Es la cuarta vez que el refactor se propone sin ticket; esta vez tiene uno.
- Va al final de la tanda a propósito: hacerlo antes de los arreglos de la tanda obliga a rebasar el movimiento de código sobre los parches.
- Puede partirse en varios tickets si el constructor encuentra que la pantalla y la suite pesan más que el paquete; el orden interno es paquete, worker, API, web y suite.

- Dropped: 2026-12-14 — dividido en seis tickets por decisión del dueño, para no juntar cinco refactors en una sesión y dar a cada uno alcance, umbrales y verificación propios: `story-refactor-geocercas-por-responsabilidad`, `story-refactor-trabajos-del-worker-por-archivo`, `story-refactor-jornada-por-fuente`, `story-refactor-pantalla-monitoreo-por-panel`, `story-refactor-lector-unico-de-ajustes` y `story-refactor-suite-de-api-por-area`. Ninguna de las partes hereda `after` ni queda dependencia pendiente de este ticket.
