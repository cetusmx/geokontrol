---
type: story
title: "Deuda abierta de E02: documentación, pruebas por historia y refactor"
refined: false
hitl: false
risk: medium
okrs: []
invariants: [INV-3]
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/epic-agrupacion-y-asignacion-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/tickets.toml"
  - "apps/api/src/dispatch/trips.ts"
  - "apps/api/test/dispatch-trips.test.ts"
  - "apps/api/test/api.integration.test.ts"
  - "apps/web/src/pages/DispatchPage.tsx"
  - "apps/web/src/pages/AdminCompanyPage.tsx"
after: []
---

# Deuda abierta de E02: documentación, pruebas por historia y refactor

## Description

Registra los pendientes no bloqueantes de la retrospectiva de E02 que no se resolvieron en la sincronización documental del contrato v1.1.0 (2026-12-25): alinear la UX de E02 con las enmiendas de la historia 2.5, hacer ejecutable la suite de integración por historia, avisar cuando se omita PostgreSQL en local, cerrar con E05 la decisión sobre `INV-3` en un viaje sin telemetría, completar el `context` de los planes 2.3/2.4 y planificar el refactor de `trips.ts` y `DispatchPage.tsx` con el mapa compartido. No cambia el contrato de E02 v1.1.0 ni el código en esta pasada.

## Requirements

- **REQ-01 - UX alineada:** `EXPERIENCE.md` de E02 shall documentar `Registrar salida` como cuarta acción del drawer y el estado vacío de `Viajes` sin `+ Nuevo viaje`.
- **REQ-02 - Pruebas por historia:** La suite de integración de E02 shall tener fixtures propias en cada caso para ejecutarse por historia sin depender del orden.
- **REQ-03 - Omisión visible:** La ejecución local de `pnpm test` shall hacer visible la omisión de la suite de integración cuando falte `TEST_DATABASE_URL`.
- **REQ-04 - Registro de verificación:** Los planes de cada historia shall registrar quién ejecutó la verificación y con qué resultado.
- **REQ-05 - Decisión INV-3:** La épica de seguimiento shall definir dónde se registra la decisión del supervisor cuando un viaje sale sin telemetría.
- **REQ-06 - Contexto de planes:** Los planes de las historias 2.3 y 2.4 shall incluir en `context` los mockups que sus tickets ya citan.
- **REQ-07 - Refactor del despacho:** Un ticket de refactor shall dividir `trips.ts` y `DispatchPage.tsx` por interés y extraer el mapa compartido con `AdminCompanyPage`.
- **REQ-08 - Sin cambio de contrato:** Los pendientes shall conservar el contrato de E02 v1.1.0 y no cambiar reglas, DTOs ni migraciones.

## Invariants & Boundaries

- Binding invariants: `INV-3` (aviso de arranque y decisión registrada) e `INV-19` (unidad inmutable).
- Must not change: el contrato de E02 v1.1.0 (`AD-20`..`AD-28`, extensión `AD-90`), las migraciones aplicadas ni los contratos de E05/E08 más allá de las notas ya acordadas.
- Must not change: el comportamiento entregado de E02; la suite existente no se debilita al partirla.
- Fuera de este ticket: implementar el refactor o cambiar código en esta pasada documental; la deuda de E03 vive en sus propios tickets de backlog.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-06 | Revisión de `EXPERIENCE.md` de E02 y de los planes 2.3/2.4 | `Registrar salida` documentado, sin `+ Nuevo viaje` en `Viajes`; mockups citados en `context` | Revisión de documentos |
| REQ-02, REQ-03, REQ-04 | Ejecución de la suite de integración por historia y `pnpm test` sin `TEST_DATABASE_URL` | Cada historia corre aislada; la omisión de PostgreSQL es visible en local y los planes registran verificador y resultado | Test API + revisión de salida |
| REQ-05 | Revisión de la épica de seguimiento | Decisión registrada con dueño y fecha | Revisión documental |
| REQ-07, REQ-08 | Ticket de refactor y diff de contrato | Refactor planificado por interés; contrato E02 v1.1.0 sin cambios | Revisión de contrato + estructura |
| Verify | Todas las filas | Pendientes con dueño y sin alterar el contrato vigente | Revisión documental |

Verify: los pendientes de la retrospectiva de E02 quedan con dueño y ruta de cierre sin cambiar el contrato v1.1.0 ni el código ya entregado.

## References

- source - `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/epic-agrupacion-y-asignacion-retrospective.md`, acciones 2, 3, 4, 5, 6 y 7
- architecture - `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md`, sección «Pendientes registrados»
- contract - `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml` v1.1.0
- decision - `docs/decisions/adr-correccion-de-tripulacion-de-viaje-cerrado.md`, `AD-90`
- decision - `docs/decisions/adr-arranque-por-telemetria-sin-autor.md`, `INV-3`

## Notes

- Owner: Sofía/dev api/web y arquitecto; la UX de REQ-01 es de Sally.
- No implementar código en la pasada documental que cierra el contrato de E02 v1.1.0; este ticket ordena la deuda abierta.
- La extensión aditiva de tripulación de E03 ya quedó reflejada en el contrato de E02 v1.1.0 y en la arquitectura de E02 v1.2.0.
