---
type: story
title: "Aplicar los arreglos fix-now de la retrospectiva de combustible"
refined: true
hitl: false
risk: medium
okrs: []
invariants: []
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md"
  - "apps/api/src/fuel/loads.ts"
  - "apps/api/src/fuel/segments.ts"
  - "apps/api/src/fuel/overview.ts"
  - "apps/api/src/admin/fuel-reference-routes.ts"
  - "packages/fuel/src/comparison.ts"
  - "packages/fuel/src/overview.ts"
  - "packages/fuel/src/attribution.ts"
  - "apps/web/src/pages/combustible/TramosPanel.tsx"
  - "apps/web/src/pages/combustible/CargasPanel.tsx"
  - "apps/web/src/pages/combustible/VistaGlobalPanel.tsx"
  - "apps/web/src/pages/combustible/SegmentDetailDrawer.tsx"
after: []
---

# Aplicar los arreglos fix-now de la retrospectiva de combustible

## Description

Cierra las tres remediaciones pequeñas que la retrospectiva de E04 marcó como `fix now` (acciones 1, 2 y 3): validar el rango de fechas de forma uniforme, compartir la lógica de estado/motivos de tramo en la web y unificar los helpers de redondeo y formato decimal/fecha.

## Requirements

- **REQ-01 — Rango de fechas uniforme en API:** El sistema shall rechazar `GET /api/v1/fuel/loads` con `from > to` con `400 VALIDATION_ERROR` y `fields.from`/`fields.to`.
- **REQ-02 — Rango de fechas en Cargas y Tramos:** La interfaz de Cargas y Tramos shall mostrar el error específico de rango y bloquear la consulta cuando `Desde` supere `Hasta`.
- **REQ-03 — Estado y motivos compartidos:** La lógica de píldoras, `noComparableDetail` y deduplicación de motivos shall vivir en un único módulo de `apps/web/src/pages/combustible/`.
- **REQ-04 — Sin cambios de interfaz:** Tramos, Detalle y Vista global shall conservar textos, estilos, estados y comportamiento visible al usar el módulo compartido.
- **REQ-05 — Redondeo único en `@geokontrol/fuel`:** `divRound` y `formatScaled` shall existir una sola vez en un helper interno de `@geokontrol/fuel`.
- **REQ-06 — Formato único en la API:** `formatFixed`, `iso`/`isoOrNull` y `parseJsonArray` shall unificarse en un módulo compartido de `apps/api/src/fuel/` y referencia administrativa.
- **REQ-07 — Normalización única de la referencia:** La validación y normalización de `fuelReferenceL100km` shall compartirse desde un helper de `@geokontrol/core` entre API y web.
- **REQ-08 — Contrato intacto:** Los DTOs, rutas, códigos de error y textos de la API shall conservarse sin cambios.

## Invariants & Boundaries

- Binding invariants: `INV-9`, `INV-15` y la representación decimal exacta de `AD-54`.
- Must not change: el contrato HTTP de E04 ni los DTOs públicos; no se agregan dependencias externas.
- Must not change: el comportamiento funcional de captura, carga, tramos, vista global y referencia administrativa; solo se corrige la validación de rango y se deduplican helpers.
- Fuera de este ticket: los refactors grandes de `loads.ts`, `reconciliation.ts` y `schemas.ts` y los diferidos de rendimiento/arquitectura, que van en tickets propios.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01 | `GET /api/v1/fuel/loads?from=2026-12-16&to=2026-12-15` | `400 VALIDATION_ERROR` con `fields.from`/`fields.to`, coherente con tramos y vista global | Test API + Integración (PostgreSQL) |
| REQ-02 | Cargas y Tramos con `Desde` posterior a `Hasta` | Error específico de rango visible, sin petición al API y sin franja genérica de carga fallida | Test de componente web |
| REQ-03, REQ-04 | Suite web de Combustible | Tramos, Detalle y Vista global consumen un único módulo de píldoras/motivos; las aserciones de textos y estados existentes pasan sin cambios | Test de componente web + revisión de imports |
| REQ-05 | Pruebas de `@geokontrol/fuel` | Un solo helper de redondeo/formato sirve comparación, vista global y reparto; mismas salidas en todos los casos existentes | Test unitario de `@geokontrol/fuel` |
| REQ-06, REQ-07, REQ-08 | Suites de API E04 | Un solo `formatFixed`, `iso`/`isoOrNull` y `parseJsonArray` en módulos compartidos y un solo helper de normalización de referencia; todas las pruebas de API E04 pasan sin cambiar contratos | Test API + Integración (PostgreSQL) |

Verify: los rangos invertidos responden igual en cargas, tramos y vista global; la web comparte píldoras y motivos; los helpers de redondeo y formato quedan únicos y todas las suites E04 pasan sin cambios de contrato.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md`, acciones 1, 2 y 3 (H-07, H-08, H-09, H-10)
- contract — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml`, `AD-54` y validaciones de filtros
- design — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md`, estados de filtros y mensajes de error

## Notes

- Acciones marcadas `fix now` en la retrospectiva de E04 del 2026-12-16; no cambian alcance funcional.
- Las pruebas de la suite E04 deben servir de red de seguridad; no se reescriben aserciones salvo las nuevas de rango invertido.
- Decision: 2026-12-16 - cerrado en `done` por el dueño. Verificación de esta corrida sobre `7549655` (00:51–00:56 locales): `@geokontrol/core` 24/24, `@geokontrol/fuel` 17/17, `@geokontrol/telemetry` 200/200, `@geokontrol/worker` 67/67, `@geokontrol/web` 235/235 (12 archivos) y suite completa de API 345/347 (25 archivos) contra PostgreSQL 18 desechable en el puerto 55432; las dos únicas fallas son las pruebas preexistentes sensibles al reloj local (E02-S5 y E05 medianoche). El subconjunto E04 más helpers (`e04-*`, `fuel-shared`, `fuel-core`) pasó 40/40 (7 archivos) y `pnpm -r typecheck` quedó limpio (00:55:23–00:55:50). Se comprobaron el rechazo de rango invertido en `loads`, el error específico en Cargas/Tramos, el módulo compartido `segmentStatus.tsx` y los helpers únicos de decimales, formato y normalización de referencia; los 4 hallazgos de la revisión quick quedaron parchados en `7549655`.
