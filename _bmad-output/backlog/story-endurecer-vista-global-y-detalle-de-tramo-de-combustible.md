---
type: story
title: "Endurecer la vista global y el detalle de tramo de combustible"
refined: true
hitl: false
risk: medium
okrs: []
invariants: []
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml"
  - "docs/decisions/adr-overview-combustible-ventana-acotada-y-lectura-consistente.md"
  - "apps/api/src/fuel/overview.ts"
  - "apps/api/src/fuel/segments.ts"
  - "apps/api/src/fuel/reconciliation-read.ts"
  - "apps/web/src/pages/combustible/VistaGlobalPanel.tsx"
  - "apps/api/test/integration/e04-fuel-overview.test.ts"
  - "apps/api/test/integration/e04-fuel-segments.test.ts"
  - "apps/web/test/combustible-global.test.tsx"
after: []
---

# Endurecer la vista global y el detalle de tramo de combustible

## Description

Aplica AD-58 y la decisión del dueño: `overview` sin filtros usa los últimos 30 días locales y con filtros exige una ventana máxima de 366 días; tanto `overview` como el detalle de tramo leen de una instantánea consistente y el recálculo agrupa la telemetría, sin cambiar los DTOs.

## Requirements

- **REQ-01 — Ventana por defecto:** `GET /api/v1/fuel/overview` sin `from`/`to` shall usar los últimos 30 días calendario en `America/Mexico_City` (`from = hoy - 29`, `to = hoy`).
- **REQ-02 — Rango explícito válido:** Con `from`/`to`, el endpoint shall exigir ambos extremos, `from <= to` y ventana inclusiva máxima de 366 días calendario.
- **REQ-03 — Rechazo de rango inválido:** IF falta un extremo, `from > to` o se exceden 366 días, THEN shall responder `400 VALIDATION_ERROR` con `fields.from`/`fields.to`.
- **REQ-04 — Rango efectivo en respuesta:** `filters` shall devolver el rango efectivo aplicado sin añadir campos a los DTOs `FleetFuelSummary` ni `FleetContext`.
- **REQ-05 — Lectura consistente de vista global:** `GET /api/v1/fuel/overview` shall leer unidades, tramos y comparaciones vigentes en una transacción `REPEATABLE READ READ ONLY`.
- **REQ-06 — Lectura consistente del detalle:** `GET /api/v1/fuel/segments/:id` shall cargar cabecera, cargas, viajes y comparación en una transacción `REPEATABLE READ READ ONLY` propia.
- **REQ-07 — Telemetría agrupada:** El recálculo shall leer los viajes candidatos del tramo en una consulta agrupada o ventana común.
- **REQ-08 — Distancias y cortes intactos:** La consulta agrupada shall conservar las ventanas de 90 s, los primeros 20 puntos posteriores y las distancias y cortes calculados.
- **REQ-09 — Limpiar filtros coherente:** En Vista global, `Limpiar filtros` shall volver al rango por defecto de últimos 30 días en lugar de consultar todo el histórico.
- **REQ-10 — Pruebas:** Las pruebas shall cubrir default de 30 días, rechazo de rango inválido, consistencia concurrente y telemetría agrupada sin cambiar totales.

## Invariants & Boundaries

- Binding invariants: `INV-9`, `INV-15`, `AD-53` y `AD-58`.
- Must not change: la fórmula del promedio ponderado, el consumo acumulado solo de completos, la exclusión de incompletos ni la clasificación de tramos; `E06` sigue leyendo las tablas directamente.
- Must not change: los DTOs `FleetFuelSummary`, `FleetContext` y `FuelSegmentDetail`, ni los contratos de `GET /api/v1/fuel/overview` y `GET /api/v1/fuel/segments/:id` más allá del rechazo de rango y el rango efectivo.
- Must not change: la ventana por defecto de 30 días se calcula en `America/Mexico_City`; el máximo es de 366 días calendario inclusivos.
- Coordinación UX: `Limpiar filtros` ya no promete histórico completo; Sally debe actualizar el texto de `EXPERIENCE.md` y el mockup para que apunte a los últimos 30 días.
- Fuera de este ticket: el endurecimiento de `fuel-reconcile`/caché (AD-56/AD-57), que van en sus tickets.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02, REQ-03, REQ-04, REQ-10 | `GET /api/v1/fuel/overview` sin filtros, con rango válido de 366 días inclusivos, con solo un extremo, con `from > to` y con 367 días | Sin filtros aplica últimos 30 días locales y los devuelve en `filters`; el rango de hasta 366 días se acepta; faltante, invertido o > 366 responde `400 VALIDATION_ERROR` con `fields.from`/`fields.to`; los DTOs no cambian | Integración (PostgreSQL) + Test API |
| REQ-05, REQ-10 | Vista global con varias unidades, completos, incompletos y sin referencia; escritura concurrente durante la lectura | Flota, totales, consumo acumulado, unidades e incompletos pertenecen a la misma instantánea `REPEATABLE READ READ ONLY` y cuadran | Integración (PostgreSQL) |
| REQ-06, REQ-10 | Detalle de tramo con escritura concurrente | Cabecera, cargas, viajes y comparación corresponden a la misma instantánea coherente | Integración (PostgreSQL) |
| REQ-07, REQ-08, REQ-10 | Recálculo de tramo con varios viajes candidatos y piezas | Una consulta agrupada/ventana común reemplaza las consultas por pieza; ventanas de 90 s, primeros 20 puntos posteriores, distancias observadas y cortes quedan idénticos | Test unitario + Integración (PostgreSQL) |
| REQ-09 | Pestaña Vista global con filtros aplicados y clic en `Limpiar filtros` | Vuelve a `Desde = hoy - 29` y `Hasta = hoy` en `America/Mexico_City` y consulta ese rango, no todo el histórico | Test de componente web |

Verify: `overview` usa por defecto 30 días locales y rechaza rangos incompletos o mayores a 366 días, ambas lecturas salen de una instantánea consistente, la telemetría se agrupa sin cambiar totales y `Limpiar filtros` vuelve a 30 días.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md`, acción 10 (H-15) y parte de H-18
- architecture — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md`, `AD-53`, `AD-58` y promedio de flota
- contract — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml` v1.2.0, vista global, `FuelSegmentDetail` y constante `fuel_overview_max_days`
- decision — `docs/decisions/adr-overview-combustible-ventana-acotada-y-lectura-consistente.md`
- design — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md`, Vista global y filtros (actualizar texto de `Limpiar filtros`)

## Notes

- Decision: 2026-12-16 — AD-58 aprobada y documentada por arquitectura (Winston) con decisión de producto del dueño: `overview` sin filtros usa últimos 30 días locales, `from`/`to` son ambos obligatorios con máximo 366 días inclusivos, `400 VALIDATION_ERROR` con `fields.from`/`to`, `filters` devuelve el rango efectivo y los DTOs no cambian; lecturas en `REPEATABLE READ READ ONLY`; este ticket queda `refined: true`.
- Pendiente de UX/Sofía: Sally debe actualizar el texto de «Limpiar filtros» en `EXPERIENCE.md` y el mockup de Vista global; el cambio de comportamiento y su prueba web van en este ticket.
- Decision: 2026-12-16 - cerrado en `done`. Verificación de esta corrida sobre `c4ff1a8` (23:25–23:32 locales): `pnpm -r typecheck` limpio, suite web completa 246/246 (12 archivos) y suite completa de API 383/383 (27 archivos) contra PostgreSQL 18 desechable en el puerto 55432. Se revisaron el default de 30 días locales, la validación de ambos extremos con máximo 366 días y `400 VALIDATION_ERROR` en `fields.from`/`to`, `filters` con rango efectivo, las transacciones `REPEATABLE READ READ ONLY` de `overview` y detalle, la telemetría agrupada en el recálculo y el comportamiento de `Limpiar filtros` volviendo a 30 días con prueba web; los parches de revisión quedaron en `c4ff1a8`, sin defectos funcionales y solo queda el diferido documental de UX registrado en `deferred-work.md`.
