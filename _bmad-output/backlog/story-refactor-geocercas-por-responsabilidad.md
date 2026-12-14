---
type: story
title: "Partir geofences.ts por responsabilidad"
refined: true
hitl: false
risk: medium
okrs: []
invariants: [INV-4, INV-5]
context:
  - "packages/telemetry/src/geofences.ts"
  - "packages/telemetry/src/index.ts"
after: []
---

# Partir geofences.ts por responsabilidad

## Description

`packages/telemetry/src/geofences.ts` tiene 1,126 líneas y once responsabilidades en un archivo. Esta parte la divide en módulos por responsabilidad y deja `geofences.ts` como orquestador delgado, sin cambiar comportamiento ni la superficie pública.

## Requirements

- **REQ-01 — Módulos por responsabilidad:** WHEN se lee `packages/telemetry/src`, la evaluación de corralón (con su compuerta del regreso y `hasCorralonExit`), corredor, paradas, demoras y aviso de arranque shall vivir en archivos separados bajo `geofences/` (`corralon.ts`, `corredor.ts`, `paradas.ts`, `demora.ts`, `arranque.ts`), cada uno de **400 líneas o menos**.
- **REQ-02 — Orquestador delgado:** `geofences.ts` shall quedar como orquestador de `evaluateGeofences` con **400 líneas o menos**, sin SQL propio de evaluación.
- **REQ-03 — Superficie pública idéntica:** cada función, constante, interfaz y tipo que hoy exporta `geofences.ts` shall seguir importándose desde `@geokontrol/telemetry` con el mismo nombre, firma y semántica; los llamadores de `apps/api` y `apps/worker` no cambian.
- **REQ-04 — Sin cambio de comportamiento:** el orden de evaluación, las llaves de geocerca, las histéresis, la compuerta del regreso, la ventana del predicado de salida y los textos del log shall quedar iguales.

## Invariants & Boundaries

- Binding invariants: `INV-4` (el arribo es evidencia, no estado), `INV-5` (cierre trazable con su evidencia).
- Must not change: `hasCorralonExit` ni su SQL; la tolerancia de un segundo; la histéresis de entrada; ninguna ruta del API ni del worker.
- Must not change: esquema, contrato, dependencias, nombres de eventos de log.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01 | Tamaño de cada archivo de `geofences/` | Todos ≤ 400 líneas | Conteo de líneas |
| REQ-02 | Tamaño de `geofences.ts` | ≤ 400 líneas | Conteo de líneas |
| REQ-03 | Lista de exportaciones antes y después | Las mismas, desde `@geokontrol/telemetry` | `grep "^export"` antes y después |
| REQ-04 | Suites y typecheck | `telemetry` ≥ 159 pruebas y `worker` ≥ 60 en verde; `typecheck` limpio | `pnpm --filter … test` |

Verify: `geofences.ts` queda como orquestador de 400 líneas o menos y los módulos nuevos de 400 o menos, con las mismas exportaciones y todas las suites en verde.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo-retrospective.md`, H-09
- code — `packages/telemetry/src/geofences.ts` (1,126 líneas al abrir el ticket) y su prueba `packages/telemetry/test/geofences.test.ts`

## Notes

- Es la parte 1 de las seis en que se dividió `story-refactor-modulos-y-suite-del-seguimiento` (dropeado el 2026-12-14) para no juntar cinco refactors en una sola sesión.
- Hacerla antes que la parte del lector de ajustes: esa toca los mismos archivos y se movería dos veces.
- Si `geofences.test.ts` queda demasiado grande para una sola lectura, se puede partir por módulo con el mismo total de pruebas o más; el conteo de 159 no puede bajar.
- No renombres funciones ni constantes al moverlas: la superficie pública no cambia.

- Decision: 2026-12-14 — cerrado en `done` sobre `67cb9f2`. Verificación propia: `geofences.ts` 111 líneas y módulos de 27 a 397 (todos ≤ 400); 18 exports públicos reexportados con lista explícita, sin filtrar helpers; `@geokontrol/telemetry` 159/159, `@geokontrol/worker` 60/60 y `@geokontrol/api` 297/297 contra PostgreSQL 18 desechable a las 12:12 (sin rojos de reloj). Queda diferido partir `geofences.test.ts` (1,769 líneas).
