---
type: story
title: "Partir la jornada de la unidad por fuente de datos"
refined: true
hitl: false
risk: low
okrs: []
invariants: [INV-10]
context:
  - "apps/api/src/telemetry/journey.ts"
  - "apps/api/src/telemetry/live-queries.ts"
after: []
---

# Partir la jornada de la unidad por fuente de datos

## Description

`apps/api/src/telemetry/journey.ts` tiene 514 líneas y una sola función `loadUnitJourney` de unas 266 líneas que compone seis fuentes. Esta parte la divide por fuente, sin cambiar el orden, el formato del DTO ni la respuesta.

## Requirements

- **REQ-01 — Por fuente:** WHEN se lee `apps/api/src/telemetry/journey.ts`, la carga de viajes, puntos con su preferencia de fuente, eventos de geocerca, alertas y bitácora shall vivir en funciones o módulos separados por fuente y `loadUnitJourney` shall quedar como compositor.
- **REQ-02 — Tope de función:** ninguna función de `journey.ts` (ni de los módulos que nazcan de él) shall superar **100 líneas**.
- **REQ-03 — Respuesta idéntica:** el DTO `UnitJourney`, el orden por `origin_time`, el recorte del día, la clasificación de fuente y el resumen shall quedar exactamente iguales; la ruta `GET /api/v1/telemetry/units/:id/journey` no cambia.
- **REQ-04 — Sin cambio de SQL:** las consultas se mueven con su texto y sus parámetros; no se reescriben.

## Invariants & Boundaries

- Binding invariants: `INV-10` (la ruta planeada y el ETA planeado no se tocan).
- Must not change: el contrato de `UnitJourney`, el orden de las entradas, la ventana UTC del día ni el tiempo de respuesta medido en la prueba de treinta días.
- Must not change: esquema, contrato, dependencias.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01 | Lectura de `journey.ts` | Una función o módulo por fuente; `loadUnitJourney` compone | Revisión de código |
| REQ-02 | Tamaño de función | Ninguna > 100 líneas | Conteo en el diff |
| REQ-03 | Suite de jornada | `telemetry-journey.test.ts` y la integración en verde sin cambiar aserciones | `pnpm --filter @geokontrol/api test` con `TEST_DATABASE_URL` |
| REQ-04 | Diff de SQL | Las cadenas de consulta no cambian | `git diff` |

Verify: la jornada responde igual, ordena igual y la prueba de treinta días sigue bajo un segundo, con funciones de 100 líneas o menos.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo-retrospective.md`, H-14
- code — `apps/api/src/telemetry/journey.ts` (514 líneas al abrir el ticket) y `apps/api/test/telemetry-journey.test.ts`

## Notes

- Parte 3 de las seis del refactor dividido. Independiente de las demás.
- La prueba de rendimiento de treinta días (`E05-REQ-41`) es la señal de que no se cambió el plan de consultas: compruébala con su tiempo.

- Decision: 2026-12-14 — cerrado en `done` sobre `648c9e9`. Verificación propia: `journey.ts` 96 líneas y siete módulos de 39 a 165, ninguna función > 100 líneas (`loadUnitJourney` 52); SQL idéntico (7/7) y sin cambios en `routes.ts`; `@geokontrol/api` 297/297 a las 14:21 y `typecheck` limpio. Diferido partir `telemetry-journey.test.ts` y unificar los helpers `iso`/`toNumber` (H-21).
