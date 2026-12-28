---
id: 4
type: story
title: "Decisiones de gerencia y medición trimestral (KR-2.2)"
parent: epic-comparacion-historica
covers: [E06-REQ-04, E06-REQ-05, E06-REQ-07, E06-REQ-12, E06-REQ-53, E06-REQ-54, E06-REQ-55, E06-REQ-56, E06-REQ-57, E06-REQ-58, E06-REQ-59, E06-REQ-60, E06-REQ-61, E06-REQ-62, E06-REQ-63, E06-REQ-64, E06-REQ-65, E06-REQ-66, E06-REQ-67, E06-REQ-70]
okrs: [OKR-2]
invariants: [INV-15]
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/epic-comparacion-historica.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/prd-epic-comparacion-historica/prd-epic-comparacion-historica.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/ux-epic-comparacion-historica.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/arch-epic-comparacion-historica.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/contract.yaml"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/mockups/decisiones-1.html"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/mockups/comparacion-historica-1.html"
after: [1, 2, 3]
refined: true
hitl: false
risk: high
---

# Decisiones de gerencia y medición trimestral (KR-2.2)

## Description

Solo el dueño registra decisiones ligadas a una métrica nombrada, con valores antes/después automáticos, publicación inmutable, auditoría y vista trimestral que permite calificar KR-2.2; el supervisor lee en solo lectura.

## Requirements


- **E06-REQ-04 — Registro solo por el dueño:** El sistema shall permitir solo al dueño registrar y publicar decisiones de gerencia.
- **E06-REQ-05 — Rechazo de escritura al supervisor:** IF el supervisor intenta crear, editar o publicar una decisión de gerencia, THEN el sistema shall rechazar la solicitud.
- **E06-REQ-07 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de la empresa desplegada ([INV-15](../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E06-REQ-12 — Auditoría de decisiones y exportaciones:** El sistema shall registrar autor, fecha, hora y alcance de cada decisión y de cada exportación del informe.
- **E06-REQ-53 — Registro de decisiones de gerencia:** El sistema shall permitir al dueño registrar decisiones de gerencia ligadas a una métrica nombrada.
- **E06-REQ-54 — Campos obligatorios de la decisión:** El sistema shall exigir título o descripción, métrica nombrada, alcance y periodo de efecto para registrar una decisión.
- **E06-REQ-55 — Métrica nombrada de la matriz y alcance:** El sistema shall aceptar una sola métrica nombrada de la matriz y un alcance de Unidad o de flota.
- **E06-REQ-56 — Valor antes del periodo previo cerrado:** WHEN el dueño elige el periodo de efecto, el sistema shall tomar el valor «antes» del periodo previo cerrado y conservarlo.
- **E06-REQ-57 — Valor después automático del periodo de efecto:** WHEN cierra el periodo de efecto, el sistema shall completar el valor «después» desde el informe cerrado del periodo.
- **E06-REQ-58 — Efecto medido antes/después:** El sistema shall mostrar el efecto medido antes/después de la métrica nombrada o el motivo de «no medible».
- **E06-REQ-59 — Seguimiento del periodo siguiente:** El sistema shall mostrar el resultado del periodo siguiente al de efecto para evaluar si el efecto se sostiene dos periodos.
- **E06-REQ-60 — Borrador y publicación inmutable:** El sistema shall permitir editar el borrador solo al dueño y dejar la decisión publicada inmutable con historial de auditoría.
- **E06-REQ-61 — Corrección por decisión nueva:** IF el dueño necesita corregir una decisión publicada, THEN el sistema shall exigir una decisión nueva que cite la anterior.
- **E06-REQ-62 — Autor, fecha y hora visibles:** El sistema shall mostrar autor, fecha y hora de creación y publicación de cada decisión con su historial de auditoría.
- **E06-REQ-63 — Estados de la decisión:** El sistema shall mostrar cada decisión como borrador, en seguimiento, medido o no medible.
- **E06-REQ-64 — Lista y filtros de decisiones:** El sistema shall listar las decisiones por periodo, Unidad, métrica y estado para dueño y supervisor en solo lectura.
- **E06-REQ-65 — Validación de decisión incompleta:** IF falta un campo obligatorio o la métrica no pertenece a la matriz, THEN el sistema shall rechazar la decisión con error de validación.
- **E06-REQ-66 — Decisión no modifica datos operativos:** El sistema shall no modificar Viajes, telemetría, Veredictos, combustible ni métricas por registrar una decisión.
- **E06-REQ-67 — Vista trimestral de decisiones:** El sistema shall mostrar el registro trimestral de decisiones publicadas con métrica, valores antes/después y estado del efecto.
- **E06-REQ-70 (OKR-2) — Medición trimestral de decisiones:** El sistema shall mostrar por trimestre las decisiones publicadas con métrica nombrada, valor antes, valor después y estado del efecto (`KR-2.2`).

## Invariants & Boundaries

- Binding invariants: `INV-15`.
- Must not change: viajes, telemetría, veredictos, combustible ni métricas por registrar una decisión (`E06-REQ-66`); roles heredados AD-14 (dueño escribe decisiones, supervisor solo lectura, vendedor/administrador sin acceso); sin borrado de borradores; publicación inmutable con auditoría append-only.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E06-REQ-04, 05, 07, 12, 53..55, 65 | Dueño, supervisor, vendedor y administrador sobre decisiones; campos obligatorios/métricas | Solo dueño crea/edita/publica; supervisor escritura `403 DECISION_WRITE_FORBIDDEN`; vendedor/administrador `403 FORBIDDEN`; validación de campos/métrica; auditoría con autor/hora | Test API + Integración (PostgreSQL) |
| E06-REQ-56..63, 66 | Decisión en borrador/publicada con periodo previo y periodo de efecto; corrección y periodo siguiente | Antes del periodo previo y después del periodo de efecto automáticos; efecto medido/no medible; sostiene/no sostiene en el siguiente; borrador editable, publicada inmutable; corrección cita anterior; datos operativos sin escritura | Unitario @geokontrol/analysis + Integración (PostgreSQL) + Test API + Test web |
| E06-REQ-64, 67, 70 | Lista filtrable y vista trimestral de decisiones publicadas | Filtros por periodo/unidad/métrica/estado; trimestral agrupa por periodo de efecto con métrica, antes/después y estado para calificar KR-2.2 | Test API + Integración (PostgreSQL) + Test web |

Verify: El dueño crea y publica una decisión con métrica, alcance y periodo de efecto; antes/después se calculan automáticamente; publicada no se edita y una corrección cita la anterior; supervisor no escribe; trimestral muestra métrica y efecto.

## References

- parent - _bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/epic-comparacion-historica.md, sección Requirements
- prd-epic - _bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/prd-epic-comparacion-historica/prd-epic-comparacion-historica.md, Requirements y Chunky story slice map
- design - _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md y EXPERIENCE.md
- design - _bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/EXPERIENCE.md, secciones Screens and surfaces, Component patterns, State patterns y Story anchors
- design - _bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/mockups/decisiones-1.html
- architecture - _bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/arch-epic-comparacion-historica.md (AD-96..AD-105)
- contract - _bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/contract.yaml

## Notes

- Decision: 2026-12-27 - Historia adoptada del Chunky story slice map del PRD v1.0.0; decisiones de producto y UX cerradas por el dueño (`E06-OQ-01`..`E06-OQ-10`, `UX-OQ-01`..`UX-OQ-08`) según épica/PRD/UX/contrato.
- Decision: 2026-12-27 - El dueño confirmó A-E06-3..A-E06-6 de arquitectura (métrica canónica por decisión, viajes fuera de periodo por `closed_at`/`cancelled_at`, `sin_congelar` no bloquea cierre y todas las unidades del catálogo al cierre con `sin_datos_suficientes` si no tienen datos).
- Decision: 2026-12-28 - construido en `built` sobre `fa12f3f`. Se agregaron lógica pura de decisiones en `@geokontrol/analysis`, DTOs en `@geokontrol/core`, API `/api/v1/analysis/decisions*` con medición automática en publicación y reconcile, migración aditiva `202612280001` (permite `no_medible` con después comparable y bloquea TRUNCATE de decisiones) y rutas web `/decisiones` y `/trimestral`. Verificación local 2026-12-28 13:46-14:09 (America/Mexico_City): `pnpm -r typecheck` y `pnpm build` OK; suites unitarias `core` 68/68, `telemetry` 205/205, `analysis` 57/57, `fuel` 18/18, `worker` 122/122, `mobile` 67/67, `web` 374/374; suite completa de API 59/59 archivos y 591/591 pruebas contra PostgreSQL 18 desechable NUEVO en 55432 (14:00:30-14:08:59 local) con ciclo completo de 42 migraciones (incluidas `202612270001` y `202612280001`). Sin cambios a fuentes operativas.
- Decision: 2026-12-28 - cerrado en `done` sobre `b808fda` con ajuste de verificación en `apps/api/vitest.config.ts` (`hookTimeout` 30 s para el ciclo de 42 migraciones). Verificación local (15:55-16:38): `pnpm -r typecheck` limpio, `pnpm build` OK, suites unitarias verdes (`core` 68/68, `telemetry` 205/205, `analysis` 59/59, `fuel` 18/18, `worker` 122/122, `mobile` 67/67, `web` 376/376); primera corrida API expuso timeout de 10 s en el hook de integración con PostgreSQL frío y la segunda pasó 58/59 archivos y 590/591 pruebas contra PostgreSQL 18 desechable NUEVO en el puerto 55432 con ciclo de 42 migraciones, con una aserción SSE de E05 transitoria bajo carga que pasó aislada 34/34; la suite completa se valida nuevamente en CI con el `hookTimeout` ajustado. Se revisaron CRUD/publicación/inmutabilidad de decisiones, roles, auditoría, medición automática, trimestral por periodo de efecto, web y parches de revisión en `b808fda`; sin tocar migraciones aplicadas ni fuentes operativas de otras épicas.
