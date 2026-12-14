---
type: story
title: "Partir los trabajos horarios del worker por archivo"
refined: true
hitl: false
risk: medium
okrs: []
invariants: []
context:
  - "apps/worker/src/daily.ts"
  - "apps/worker/src/index.ts"
after: []
---

# Partir los trabajos horarios del worker por archivo

## Description

`apps/worker/src/daily.ts` tiene 1,066 líneas y siete trabajos horarios en un solo archivo, cada uno con su propia copia del sobre de `pg_try_advisory_lock`. Esta parte deja un archivo por trabajo y un solo ayudante para el candado.

## Requirements

- **REQ-01 — Un archivo por trabajo:** WHEN se lee `apps/worker/src/jobs/`, cada trabajo horario shall vivir en su archivo (`corralon-check.ts`, `pending-start.ts`, `mute-start.ts`, `pending-close.ts`, `unclosed-trip.ts`, `open-shipments.ts`, `verdict-freeze.ts`), con **400 líneas o menos** cada uno.
- **REQ-02 — Un solo candado:** WHEN un trabajo toma su `pg_try_advisory_lock`, shall usar un único ayudante compartido (`apps/worker/src/jobs/advisory-lock.ts`), con un solo lugar donde se toma, se libera y se registra el evento de bloqueo ocupado.
- **REQ-03 — Registro intacto:** los nombres de evento de log, las claves numéricas de `advisory_lock`, la cadencia y el registro de cada trabajo en `index.ts` shall quedar idénticos a los de hoy.
- **REQ-04 — Sin cambio de comportamiento:** las consultas, los umbrales y el resultado de cada trabajo (`PendingCloseResult` con `skippedNoExit`, etc.) shall quedar iguales; `daily.ts` desaparece o queda como registro de menos de 100 líneas.

## Invariants & Boundaries

- Binding invariants: ninguna nueva; se conservan las reglas de cada trabajo tal como están.
- Must not change: el orden de bloqueo, el consumo de `seq`, el SQL de los trabajos, sus claves de candado, sus nombres de evento ni su cadencia.
- Must not change: esquema, contrato, dependencias.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01 | Tamaño de cada archivo de `jobs/` | Todos ≤ 400 líneas | Conteo de líneas |
| REQ-02 | Búsqueda de `pg_try_advisory_lock` | Una sola definición en `advisory-lock.ts` | `grep` |
| REQ-03 | Nombres de evento y claves de candado antes y después | Los mismos, literales | `git diff` + `grep` |
| REQ-04 | Suites | `worker` ≥ 60 pruebas y `api` ≥ 297 en verde; `typecheck` limpio | `pnpm --filter … test` |

Verify: un archivo por trabajo, todas las claves y eventos iguales, y las suites de worker y API en verde con los mismos conteos o más.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo-retrospective.md`, H-10 y H-21 (sobre del candado)
- code — `apps/worker/src/daily.ts` (1,066 líneas al abrir el ticket), `apps/worker/src/index.ts`, `apps/worker/test/*.test.ts`

## Notes

- Parte 2 de las seis del refactor dividido. No depende de la parte 1; puede hacerse antes o después, pero no a la vez que la del lector de ajustes, que también toca los trabajos.
- Las pruebas del worker usan dobles por coincidencia de SQL: si al mover un trabajo se toca su SQL, las pruebas lo dirán; no se toca.
- Los nombres de archivo son la sugerencia de este ticket; si la convención del repo pide otra, se respeta y se anota cuál en el plan.

- Decision: 2026-12-14 — cerrado en `done` sobre `7e14d41`. Verificación propia: ocho archivos en `jobs/` de 48 a 239 líneas y `daily.ts` como barril de 71; una sola definición de `pg_try_advisory_lock` en `jobs/advisory-lock.ts`; `sweep.ts` pasa por el mismo ayudante sin cambiar su clave ni sus eventos; `@geokontrol/worker` 60/60, `@geokontrol/api` 297/297 a las 12:5x y `typecheck` limpio. Diferido dividir las suites del worker por trabajo.
