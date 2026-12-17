---
title: 'Limpiar las notas residuales de documentación de E04'
type: chore
ticket: 'story-limpiar-notas-residuales-de-documentacion-de-e04'
created: '2026-12-16'
status: built
baseline_revision: '768c0a50ad55e719c42201f11a9ddb8bd1cdf816'
route: oneshot
route_source: auto
risk: low
review: 'quick'
review_source: 'pinned'
lenses_ran: []
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md'
  - '_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/ux-epic-combustible.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05

**Problem:** Quedaron notas de documentación desfasadas tras la sincronización de E04: el diseño de E02 aún menciona odómetro sobre la parada de gasolinera, AD-14 no lista E04 entre las lecturas del dueño, la portada de UX tiene el conteo viejo de DTOs/endpoints y el texto de filtros quedó redactado para antes de AD-55.

**Approach:** Corregir solo esos documentos (Markdown y HTML sincronizado) para alinearlos con `E04-OQ-02`, `E04-OQ-04`, `E04-REQ-57`, el contrato v1.1.0 y `AD-55`, sin tocar código, contratos, historias ni tickets.

</frozen-after-approval>

## Tasks & Acceptance

**Execution:**
- [ ] `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md` -- quitar mención obsoleta de captura de litros/odómetro sobre la parada de gasolinera en Diferido a otras épicas -- alinea con `E04-OQ-02` y `E04-OQ-04` sin cambiar el contrato de E02.
- [ ] `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.html` -- sincronizar la misma fila E04 en la proyección HTML -- mantiene Markdown y HTML coherentes.
- [ ] `_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md` -- agregar E04 (Combustible) a la lectura en solo lectura del dueño en AD-14 -- coherente con `E04-REQ-57`.
- [ ] `_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.html` -- sincronizar AD-14 en la proyección HTML -- mantiene Markdown y HTML coherentes.
- [ ] `_bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/ux-epic-combustible.md` -- actualizar portada a contrato v1.1.0 con 25 DTOs y 15 endpoints, y retirar el fallback obsoleto de inactivas en filtros -- refleja `AD-55`.
- [ ] `_bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md` -- cambiar el texto de filtros para usar `GET /api/v1/fuel/units` (`AD-55`) sin fallback obsoleto -- alinear la UX con el contrato v1.1.0.

**Acceptance Criteria:**
- REQ-01: WHEN se busca `odómetro`/`odometro` en el diseño de E02 (md/html), the system shall mostrar cero menciones a captura de odómetro o litros sobre la parada y el contrato de E02 seguirá intacto.
- REQ-02: WHEN se revisa AD-14 en la espina (md/html), the system shall listar E04 entre las lecturas en solo lectura del dueño.
- REQ-03: WHEN se revisa la portada de `ux-epic-combustible`, the system shall mostrar `v1.1.0`, 25 DTOs y 15 endpoints.
- REQ-04: WHEN se revisa el texto de filtros de `EXPERIENCE.md`, the system shall usar `GET /api/v1/fuel/units` (`AD-55`) sin el fallback obsoleto.
- REQ-05: WHEN se revisa `git diff --stat`, the system shall mostrar solo documentación sin cambios en `src/`, migraciones ni contratos.

## Implementation Notes

Ruta oneshot: limpieza documental pequeña y mecánica (<=100 líneas, sin código).

- Editados los seis documentos del plan; la revisión rápida detectó además el HTML de E02 desalineado con el Markdown, dos anotaciones obsoletas en `mockups/combustible-1.html` y el encabezado de huecos de la portada UX; los tres se corrigieron.
- `pnpm -r typecheck` en verde (6 proyectos). `contract.yaml` de E04 verificado: versión 1.1.0, 25 DTOs y 15 endpoints.

## Review Triage Log

- low | patch | HTML de E02 terminaba con texto viejo frente al Markdown — corregido para coincidir.
- low | patch | `mockups/combustible-1.html` conservaba el condicional previo a `AD-55` en dos leyendas — actualizado a `GET /api/v1/fuel/units`.
- low | patch | La portada UX presentaba los huecos solo como cerrados por UX — se añade el cierre por arquitectura con `AD-55`.

## Verification

**Commands:**
- búsqueda de `odómetro|odometro|litros` en el diseño de E02 (md/html) -- expected: sin menciones a captura sobre la parada de gasolinera.
- búsqueda de `E04` junto a `dueño` en AD-14 (md/html) -- expected: E04 presente en lectura del dueño.
- búsqueda de `25 DTOs`, `15 endpoints`, `v1.1.0` en portada UX -- expected: presentes; `24 DTOs`/`14 endpoints` ausentes.
- búsqueda de fallback obsoleto (`dispatch/catalogs` en filtros, "Mientras no", "hueco pendiente" de inactivas) en UX -- expected: ausente; `GET /api/v1/fuel/units` y `AD-55` presentes.
- `git diff --stat` y `git status --porcelain` -- expected: solo documentos del plan; sin `src/`, migraciones ni contratos.
- `pnpm -r typecheck` -- expected: sin errores (confirmación rápida de que nada se rompió).
