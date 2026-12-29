---
type: story
title: "Estabilizar la aserción SSE de E05 bajo carga y la suite de integración"
refined: true
status: built
hitl: false
risk: low
okrs: []
invariants: [INV-15]
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/epic-comparacion-historica-retrospective.md"
  - "apps/api/test/integration/e05-telemetria-geocercas.test.ts"
  - "apps/api/vitest.config.ts"
after: []
---

# Estabilizar la aserción SSE de E05 bajo carga y la suite de integración

## Description

Evita que la aserción SSE `event: alert` de E05 falle de forma transitoria bajo carga en la suite completa de API, sin ocultar regresiones reales del stream y manteniendo el ciclo de 42 migraciones dentro del `hookTimeout` de 30 s.

## Requirements

- **REQ-01 - Espera determinista:** La prueba SSE de E05 shall esperar el delta de alerta con un helper determinista y diagnóstico claro.
- **REQ-02 - Sin ocultar regresiones:** IF falta el evento o falla el orden por `seq`, THEN la prueba shall fallar con el estado recibido.
- **REQ-03 - Limpieza de streams:** La prueba shall cerrar el stream y liberar recursos tanto en éxito como en error.
- **REQ-04 - Hook de migraciones:** La suite shall ejecutar el ciclo reversible de migraciones dentro del `hookTimeout` de 30 s y fallar con diagnóstico claro.
- **REQ-05 - Repetición bajo carga:** La prueba shall pasar en varias corridas completas de API contra PostgreSQL 18 nuevo sin cambiar contratos ni producción.

## Invariants & Boundaries

- Binding invariants: `INV-15` (aislamiento por empresa en el stream autenticado).
- Must not change: endpoints SSE, orden de eventos, reglas de E05, timeouts de producción ni tablas/migraciones.
- Fuera de este ticket: cambios funcionales de E05 o rediseño del sistema de alertas.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02 | Prueba SSE con snapshot inicial y delta de alerta en orden `seq`; fallo/ausencia simulada | Espera determinista y fallo explícito con estado recibido si falta el evento o se rompe el orden | Test de integración E05 |
| REQ-03, REQ-04 | Corrida completa de API con ciclo de 42 migraciones y cierre de streams | Recursos liberados, esquema completo y `hookTimeout` de 30 s sin dejar base parcial | Suite completa API contra PostgreSQL 18 nuevo |
| REQ-05 | Repetición de la suite completa bajo carga | Varias corridas verdes consecutivas sin flake SSE y sin cambios de contrato/comportamiento | Repetición de suite completa + revisión de diff |

Verify: la suite completa de API pasa repetidamente bajo carga sin el fallo transitorio de la aserción SSE de E05 y sin ocultar errores reales del stream.

## References

- source - `_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/epic-comparacion-historica-retrospective.md`, acción 5 (H-05)
- evidence - `apps/api/vitest.config.ts`, `hookTimeout: 30_000` para el ciclo de 42 migraciones
- test - `apps/api/test/integration/e05-telemetria-geocercas.test.ts`

## Notes

- Owner: QA/dev api.
- Acción de seguimiento no bloqueante de la retrospectiva E06; no cambia el comportamiento de producción.
- Decision: 2026-12-28 - cerrado en `done` sobre `ba77b5c`. Verificación de esta corrida (19:23-19:43 locales): `pnpm -r typecheck` limpio, `pnpm build` OK, suites unitarias verdes (`core` 68/68, `telemetry` 205/205, `analysis` 59/59, `fuel` 18/18, `worker` 122/122, `mobile` 67/67, `web` 376/376; API sin PostgreSQL 320 unitarias y 284 integración omitidas) y suite completa de API 61/61 archivos y 604/604 pruebas contra PostgreSQL 18 desechable NUEVO en el puerto 55432 con ciclo de 42 migraciones. Se revisaron lector SSE determinista, limpieza de streams, `seedAlert` atómico, diagnóstico de `prepareDatabase` y `hookTimeout` 30 s; sin cambios a producción, contrato SSE, orden de eventos, tablas ni migraciones.
