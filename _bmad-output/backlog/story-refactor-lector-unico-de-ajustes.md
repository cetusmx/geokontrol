---
type: story
title: "Un solo lector de los parámetros del seguimiento"
refined: true
hitl: false
risk: medium
okrs: []
invariants: [INV-9, INV-15]
context:
  - "packages/telemetry/src/geofences.ts"
  - "packages/telemetry/src/verdict.ts"
  - "apps/worker/src/daily.ts"
after: [story-refactor-geocercas-por-responsabilidad, story-refactor-trabajos-del-worker-por-archivo]
---

# Un solo lector de los parámetros del seguimiento

## Description

Los seis parámetros del seguimiento se leen con estrategias de respaldo distintas según el archivo: el corralón acepta un 0, el veredicto lo rechaza, los trabajos del worker usan subconsultas. Esta parte deja un solo lector en el paquete compartido con una sola política de respaldo.

## Requirements

- **REQ-01 — Lector único:** WHEN se leen los parámetros del seguimiento (`telemetry_corridor_width_m`, `telemetry_stop_radius_m`, `corralon_expected_arrival`, `corralon_tolerance_minutes`, `verdict_min_coverage`, `verdict_reconciliation_hours`), el sistema shall usar una sola función exportada desde `packages/telemetry` que cargue la fila de `company_settings` y devuelva los seis valores tipados con su respaldo.
- **REQ-02 — Una política de respaldo:** cada valor ausente o no interpretable shall caer a su valor por defecto del contrato. Además: ancho del corredor, radio de parada, cobertura mínima y horas de reconciliación caen al defecto si no son positivos; la tolerancia del corralón admite **0** (su `CHECK` es 0..720 y 0 significa «sin tolerancia») y solo cae al defecto si falta, no es numérica o es negativa; la hora esperada exige `HH:MM` válido. Los valores que la API acepta se respetan tal cual.
- **REQ-03 — Un solo lugar de lectura:** los consumidores del paquete y del worker (evaluación de geocercas, veredicto y trabajos horarios) shall leer a través de esa función; no shall quedar ninguna otra consulta directa a esos seis campos para decidir comportamiento.
- **REQ-04 — Sin cambio sensible:** con valores válidos (todos los que la API acepta y los que la migración siembra) el comportamiento observable shall ser idéntico; si alguna prueba existente depende de la política vieja, se reporta antes de tocarla.

## Invariants & Boundaries

- Binding invariants: `INV-9` (métrica incompleta marcada y umbral conservado), `INV-15` (una instalación por empresa).
- Must not change: los nombres, tipos y `CHECK` de las columnas de `company_settings`, ni los DTO de administración del seguimiento.
- Must not change: el SQL de las evaluaciones salvo la carga de ajustes; ni esquema, contrato o dependencias.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01 | Búsqueda de lectores de los seis campos | Una sola función en `packages/telemetry` | `grep` de los nombres de columna |
| REQ-02 | Fila con valor 0 en corredor, radio, cobertura u horas | Cae al valor por defecto del contrato; prueba unitaria por campo | Test unitario |
| REQ-02 | Tolerancia 0 con hora válida | Se respeta: significa sin tolerancia | Test unitario |
| REQ-02 | Hora mal formada o ausente; tolerancia negativa o no numérica | Caen a sus defectos | Test unitario |
| REQ-02 | Fila con valores válidos en el borde del rango | Se respetan tal cual | Test unitario |
| REQ-03 | Consumidores | Geocercas, veredicto y trabajos usan el lector | Revisión de imports |
| REQ-04 | Suites | `telemetry` ≥ 159, `worker` ≥ 60 y `api` ≥ 297 en verde; `typecheck` limpio | `pnpm --filter … test` |

Verify: hay una sola función que lee los parámetros, con una sola política de respaldo, y todas las suites pasan con los valores que la API acepta.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo-retrospective.md`, H-19
- code — `packages/telemetry/src/geofences.ts`, `packages/telemetry/src/verdict.ts`, `apps/worker/src/daily.ts` (lectores actuales)

## Notes

- Parte 5 de las seis del refactor dividido. Tiene `after` a la parte 1 (geocercas) y la parte 2 (trabajos): el lector único vive en los módulos que esas dos crean y sus consumidores son esos archivos; si corriera antes, se movería dos veces.
- No incluye los lectores de despacho ni los de administración (E02/E09): se quedan como están; este ticket es de los seis parámetros del seguimiento.
- Si al unificar aparece un caso donde la política vieja aceptaba un 0 que el veredicto rechazaba, no es un cambio de comportamiento a esconder: el `CHECK` de la base y la API ya lo impiden, y la prueba unitaria debe cubrirlo.

- Decision: 2026-12-14 — la política de respaldo se precisa por campo: los cuatro valores con rango positivo caen al defecto si son cero o no positivos; la tolerancia admite 0 (`CHECK` 0..720) porque significa «sin tolerancia»; la hora exige `HH:MM` válido. «No positivo cae al defecto» a secas habría cambiado el significado de una tolerancia 0 configurada.
