---
type: story
title: "Limpiar las notas residuales de documentación de E04"
refined: true
hitl: false
risk: low
okrs: []
invariants: []
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/ux-epic-combustible.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md"
after: []
---

# Limpiar las notas residuales de documentación de E04

## Description

Quedaron notas de documentación desfasadas tras la sincronización de E04: el diseño de E02 aún menciona odómetro en la parada de gasolinera, AD-14 no lista E04 entre las lecturas del dueño, la portada de UX tiene el conteo viejo de DTOs/endpoints y el texto de filtros quedó redactado para antes de AD-55.

## Requirements

- **REQ-01 — Diseño de E02 actualizado:** El diseño de E02 shall dejar de mencionar captura de odómetro o litros sobre la parada de gasolinera.
- **REQ-02 — AD-14 con E04:** AD-14 de la espina shall listar a E04 entre las lecturas en solo lectura del dueño.
- **REQ-03 — Portada de UX:** La portada de `ux-epic-combustible` shall reflejar `v1.1.0` con 25 DTOs y 15 endpoints.
- **REQ-04 — Texto de filtros alineado:** El texto de filtros de `EXPERIENCE.md` shall usar `GET /api/v1/fuel/units` (`AD-55`) sin el fallback obsoleto.
- **REQ-05 — Sin cambios de comportamiento:** El cambio shall ser solo documental sin tocar código, contratos ni decisiones de producto o arquitectura.

## Invariants & Boundaries

- Binding invariants: ninguno nuevo; se conservan las decisiones de E04 (`AD-55`, `E04-OQ-02`, `E04-OQ-04`) y la lectura del dueño.
- Must not change: `contract.yaml` de E02 ni el de E04, migraciones, código, UX ya decidida en `unidades-referencia.html` y documentos de corrida del archivo.
- Fuera de este ticket: cualquier nota residual que requiera decisión de producto o arquitectura nueva.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01 | Búsqueda de `odómetro`/`odometro` en diseño de E02 (md/html) | Sin menciones a captura de odómetro ni de litros sobre la parada; el contrato E02 sigue intacto | Revisión de texto + búsqueda |
| REQ-02 | Revisión de AD-14 en la espina | E04 aparece en la lectura del dueño y la regla de solo lectura es coherente con el contrato | Revisión de texto |
| REQ-03 | Portada de `ux-epic-combustible` y texto de filtros | Conteo 25 DTOs/15 endpoints y filtros con inactivas vía `GET /api/v1/fuel/units`; sin fallback obsoleto | Revisión de texto |
| REQ-04 | Diff | Solo documentación; sin cambios en `src/`, migraciones ni contratos | `git diff --stat` |

Verify: las cuatro notas documentales quedan alineadas con E04 sin cambiar código, contratos ni comportamiento.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md`, acción 14 (H-20)
- architecture — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md`, `AD-55` y unidades para filtros
- ux — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md`, selector de unidad de filtros históricos

## Notes

- Es limpieza documental de bajo riesgo; si `arch-spine-geokontrol.html` es proyección del Markdown, mantenerlo sincronizado igual que hizo Winston.
- No tocar los archivos de historia ni los tickets.
- Decision: 2026-12-16 - cerrado en `done`. Verificación de esta corrida sobre `5f42e20` (19:42–19:43 locales): `pnpm -r typecheck` limpio (19:42:53–19:43:57) y diff solo documental (sin archivos de código); se revisaron la eliminación de la nota de odómetro en el diseño de E02 (md/html), E04 en la lectura del dueño de AD-14 (md/html), la portada de `ux-epic-combustible` con 25 DTOs/15 endpoints y `GET /api/v1/fuel/units` como origen de filtros con `FuelUnitOption { id, code, plate, isActive }`, sin fallback obsoleto; los parches de la revisión quedaron en `5f42e20` y no hay diferidos nuevos.
