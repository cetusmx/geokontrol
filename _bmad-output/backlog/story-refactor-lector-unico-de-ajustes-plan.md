---
title: 'Un solo lector de los parámetros del seguimiento'
type: refactor
ticket: story-refactor-lector-unico-de-ajustes
created: '2026-12-14'
status: built
baseline_revision: '58374c9c0d693628a3f87372313afccb5b300940'
route: oneshot
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - 'packages/telemetry/src/geofences.ts'
  - 'packages/telemetry/src/verdict.ts'
  - 'apps/worker/src/daily.ts'
  - 'apps/worker/src/jobs/corralon-check.ts'
  - 'packages/telemetry/src/settings.ts'
---

<frozen-after-approval reason="human-owned intent - do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, INV-9, INV-15

**Problem:** Los seis parámetros del seguimiento se leen en tres lugares con políticas de respaldo distintas; un mismo valor inválido o cero puede interpretarse de forma diferente según el módulo que lo lea.

**Approach:** Crear un único lector `loadTrackingSettings(client)` en `packages/telemetry/src/settings.ts`, exportado por `packages/telemetry`, con la política de respaldo por campo acordada, y migrar los tres lectores actuales (geocercas, veredicto y chequeo del corralón) a ese lector sin cambiar el comportamiento con valores válidos.

</frozen-after-approval>

## Tasks & Acceptance

**Execution:**
- [x] `packages/telemetry/src/settings.ts` -- crear el lector único con la política REQ-02 y reexportarlo desde `packages/telemetry/src/index.ts`.
- [x] `packages/telemetry/src/geofences/compartido.ts`, `packages/telemetry/src/geofences.ts` -- eliminar `loadSettings` y consumir el lector único.
- [x] `packages/telemetry/src/verdict.ts` -- eliminar `loadVerdictSettings` y consumir el lector único en los tres llamadores.
- [x] `apps/worker/src/jobs/corralon-check.ts`, `apps/worker/src/daily.ts` -- reemplazar las subconsultas por el lector único; conservar la consulta de geocercas y retirar nombres de columnas de comentarios.
- [x] Pruebas -- cubrir cada campo, bordes y fallbacks; actualizar dobles que reconocen el SQL antiguo.

**Acceptance Criteria:**
- REQ-01: WHEN se leen los parámetros del seguimiento, el sistema shall usar `loadTrackingSettings` exportada por `packages/telemetry`.
- REQ-02: WHEN un valor falta o no es interpretable, shall caer a su defecto; los cuatro campos positivos rechazan ≤ 0, la tolerancia respeta 0, la hora exige `HH:MM` válido.
- REQ-03: WHEN se busca cualquiera de las seis columnas en `packages/telemetry/src` y `apps/worker/src`, shall coincidir solo en `settings.ts`.
- REQ-04: WHEN se usan valores válidos, el comportamiento observable shall ser idéntico y las suites pasan en verde.

## Implementation Notes

Ruta `oneshot`: el cambio es mecánico, de alcance acotado y con una sola política ya decidida en el ticket; no requiere checkpoint de plan.

- Se creó `packages/telemetry/src/settings.ts` con `loadTrackingSettings(client)` y la política REQ-02 por campo; se reexporta desde `packages/telemetry/src/index.ts`.
- Se eliminaron `loadSettings` y `loadVerdictSettings` (sin envoltorios ni consumidores externos) y se migraron `geofences.ts`, `verdict.ts` y `corralon-check.ts` al lector único.
- REQ-04: el detalle histórico de la alerta del corralón guarda la hora como `HH:MM:SS`; `corralon-check.ts` conserva esa forma con `${expected}:00`, mientras el lector entrega `HH:MM`.
- Se actualizaron los dobles de prueba que reconocían el SQL antiguo y se añadió `packages/telemetry/test/settings.test.ts` con cobertura por campo, bordes, ceros y fallbacks.
- Compuerta REQ-03: `git grep` de las seis columnas en `packages/telemetry/src` y `apps/worker/src` coincidió solo en `packages/telemetry/src/settings.ts`. `git grep` de `loadSettings|loadVerdictSettings` no devolvió coincidencias.
- Verificación: `pnpm -r typecheck`, `pnpm build`, telemetría 191/191, worker 60/60 y api 297/297 con base desechable.
- Seguimiento de la revisión: la consulta del lector pide `HH24:MI:SS` y solo acepta segundos en cero (un segundo no nulo cae al default en vez de truncarse); se añadieron pruebas de consumidor con corredor/radio, ventana de reconciliación y umbral configurados, export del barril y detalle completo de la alerta en integración.
- Sin trabajo diferido nuevo para `deferred-work.md`.

## Review Triage Log

- medium | patch | El detalle `expectedArrival` de la alerta pasaba de `HH:MM:SS` a `HH:MM` por usar `to_char` en el lector único; se restauró la forma histórica en `corralon-check.ts` con `${expected}:00` y se cubrió en `daily.test.ts`.
- low | patch | Los dobles de `geofences.test.ts`, `normalize.test.ts` y `sweep.test.ts` aún reconocían el prefijo antiguo de dos columnas; se migraron al prefijo de la consulta de seis columnas con valores completos.
- medium | patch | `to_char(..., 'HH24:MI')` truncaba segundos no nulos de `TIME`; ahora la consulta usa `HH24:MI:SS`, acepta segundos en cero y cae al default si hay segundos no nulos.
- medium | patch | Faltaban pruebas que distinguieran configuración de defaults en corredor/radio, ventana de reconciliación y umbral de exclusión, y aserciones del detalle completo en la integración; añadidas.

## Verification

**Commands:**
- `git grep -n "telemetry_corridor_width_m\|telemetry_stop_radius_m\|corralon_expected_arrival\|corralon_tolerance_minutes\|verdict_min_coverage\|verdict_reconciliation_hours" -- packages/telemetry/src apps/worker/src` -- expected: solo coincidencias en `packages/telemetry/src/settings.ts`.
- `git grep -n "loadSettings\|loadVerdictSettings" -- apps packages` -- expected: sin coincidencias.
- `pnpm -r typecheck` -- expected: SUCCESS.
- `pnpm build` -- expected: SUCCESS.
- `pnpm --filter @geokontrol/telemetry test` -- expected: ≥ 159 casos en verde.
- `pnpm --filter @geokontrol/worker test` -- expected: ≥ 60 casos en verde.
- `pnpm --filter @geokontrol/api test` con base desechable -- expected: ≥ 297 casos en verde (salvo fallo conocido por reloj).
