---
type: story
title: "Documentación y verificación pendiente de E02"
refined: true
status: built
hitl: false
risk: low
okrs: []
invariants: [INV-3, INV-19]
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/epic-agrupacion-y-asignacion-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/mockups/despacho-supervisor.html"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/mockups/despacho-lofi.html"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/story-consola-de-despacho-plan.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/story-armado-de-viaje-con-ruta-y-tiempos-plan.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/story-tripulacion-disponibilidad-y-publicacion-plan.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/story-paradas-especiales-carga-comida-y-almacen-plan.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/story-vida-del-viaje-y-cancelacion-plan.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/story-tripulacion-disponibilidad-y-publicacion.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/story-paradas-especiales-carga-comida-y-almacen.md"
after: []
---

# Documentación y verificación pendiente de E02

## Description

Cierra solo la parte documental y de registro de la deuda de E02: alinear `EXPERIENCE.md` con la enmienda de la historia 2.5, completar los `context` de los planes 2.3/2.4 con sus mockups, registrar quién ejecutó la verificación y con qué resultado en los planes de E02, y dejar constancia de que `INV-3` ya quedó resuelto por E05. No cambia código, contrato ni comportamiento.

## Requirements

- **REQ-01 - UX de Viajes alineada:** `EXPERIENCE.md` de E02 shall documentar `Registrar salida` como cuarta acción del drawer de viaje.
- **REQ-02 - Sin alta desde Viajes:** `EXPERIENCE.md` de E02 shall retirar `+ Nuevo viaje` del estado vacío de `Viajes` y del flujo de armado.
- **REQ-03 - Mockups en contexto:** Los planes 2.3 y 2.4 shall incluir en `context` los mockups que sus tickets citan (`despacho-supervisor.html` y `despacho-lofi.html`).
- **REQ-04 - Registro de verificación:** Los planes de las historias 2.1 a 2.5 shall registrar quién ejecutó la verificación y con qué resultado.
- **REQ-05 - INV-3 documentado:** La documentación de E02 shall registrar que E05 resuelve la decisión del supervisor con la alerta `arranque_sin_telemetria` y `POST /api/v1/telemetry/alerts/:id/resolve`.
- **REQ-06 - Contrato vigente anotado:** La deuda de E02 shall referenciar el contrato `v1.2.0` y la arquitectura `v1.3.0`, no el estado histórico `v1.1.0`.
- **REQ-07 - Solo documentación:** Este ticket shall no modificar código, DTOs, endpoints, reglas, pruebas ni migraciones.

## Invariants & Boundaries

- Binding invariants: `INV-3` (aviso de arranque y decisión registrada) e `INV-19` (unidad inmutable).
- Must not change: contrato E02 `v1.2.0`, arquitectura `v1.3.0`, migraciones aplicadas ni comportamiento entregado de E02/E03/E05.
- Fuera de este ticket: separar la suite de integración de E02 (ticket B) y refactorizar `trips.ts` y `DispatchPage.tsx` (ticket C).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02 | Revisión de `EXPERIENCE.md` de E02 | `Registrar salida` documentado como cuarta acción; sin `+ Nuevo viaje` en `Viajes` ni en armado | Revisión de documento |
| REQ-03 | Revisión de `context` de planes 2.3 y 2.4 | Mockups citados por sus tickets presentes en ambos planes | Revisión de documentos + `tickets.py trace` |
| REQ-04 | Revisión de planes 2.1 a 2.5 | Cada plan registra ejecutor y resultado de la verificación | Revisión de documentos |
| REQ-05, REQ-06 | Revisión de retrospectiva/arquitectura E02 | `INV-3` remite a E05 `arranque_sin_telemetria` + resolver; contrato `v1.2.0`/arquitectura `v1.3.0` citados | Revisión documental |
| REQ-07 | `git diff` del cambio | Solo documentos/markdown; sin cambios de código, pruebas, contrato ni migraciones | Revisión de diff |

Verify: la documentación y los registros de verificación de E02 quedan alineados con el comportamiento entregado, sin tocar código ni contratos.

## References

- source - `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/epic-agrupacion-y-asignacion-retrospective.md`, acciones 2, 4, 5 y 6
- architecture - `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md`, sección Pendientes registrados
- contract - `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml` v1.2.0
- design - `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md`
- decision - `docs/decisions/adr-arranque-por-telemetria-sin-autor.md`, `INV-3`
- evidence - `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml`, alerta `arranque_sin_telemetria` y `POST /api/v1/telemetry/alerts/:id/resolve`

## Notes

- Owner: Sally (UX), PO y dev/QA según el documento.
- Split aprobado por el dueño el 2026-12-28: este archivo se reutiliza como ticket A; la suite de integración/aviso local vive en `story-suite-integracion-e02-por-historia-y-aviso-local.md`; el refactor vive en `story-refactor-despacho-trips-y-dispatchpage.md`.
- `INV-3` ya está implementado por E05: alerta `arranque_sin_telemetria` y resolución con `resolved_by`/`resolved_at`/`resolution_note`; aquí solo se corrige el registro documental obsoleto.
- No se tocan archivos de tickets/historias ya cerrados salvo documentos de UX/planeación/arquitectura permitidos por este ticket.
- Decision: 2026-12-28 - construido en `built` (no `done`) sobre `acea5a9a94af5d144b8d29a7a3a3120b011a013a`. `EXPERIENCE.md` de E02 queda alineado con la historia 2.5 (`Registrar salida` como cuarta acción del drawer, sin `+ Nuevo viaje` en `Viajes` ni en armado), los planes 2.3/2.4 declaran en `context` los mockups citados, los planes 2.1..2.5 registran ejecutor y resultado de verificación, y retrospectiva/arquitectura/ADR documentan `INV-3` resuelto por `E05` (`arranque_sin_telemetria` + `POST /api/v1/telemetry/alerts/:id/resolve` con `resolved_by`/`resolved_at`/`resolution_note`) con contrato `v1.2.0` y arquitectura `v1.3.0` vigentes; `tickets.py trace epic-agrupacion-y-asignacion` queda `clean: true` con `missing_context: []`; solo cambios Markdown, sin tocar código, pruebas, contrato ni migraciones.
- Decision: 2026-12-29 - cerrado en `done` sobre `639520b`. Verificación: diff de solo Markdown (13 archivos, sin código/pruebas/contrato/migraciones); `tickets.py trace epic-agrupacion-y-asignacion` en `clean: true` con `54/54` requisitos, `missing_context: []` y planes 2.3/2.4 sin contexto faltante; `spec_lint.py` del ticket sin hallazgos. Aplicados UX alineada (Registrar salida, sin alta en Viajes), mockups en context, registros de verificación en planes 2.1..2.5, INV-3 documentado como resuelto por E05 con ventana de 30 min y nota opcional, contrato v1.2.0/arquitectura v1.3.0 anotados y diferidos de HTML/mockups registrados en `deferred-work.md`; parches de revisión en `639520b`.
