---
type: story
title: "Separar los esquemas de combustible por dominio"
refined: true
hitl: false
risk: low
okrs: []
invariants: []
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md"
  - "packages/core/src/schemas.ts"
  - "packages/core/src/index.ts"
  - "packages/fuel/src/index.ts"
after: []
---

# Separar los esquemas de combustible por dominio

## Description

Los DTOs y esquemas Zod de combustible crecieron dentro de `packages/core/src/schemas.ts` y comparten archivo con los de otras épicas. Esta parte los extrae a un módulo de dominio reexportado por `@geokontrol/core`, sin cambiar los exports públicos.

## Requirements

- **REQ-01 — Módulo de dominio:** Los esquemas, DTOs y constantes de combustible shall vivir en un módulo de dominio reexportado por `@geokontrol/core`.
- **REQ-02 — Exports públicos intactos:** Todos los nombres y tipos exportados shall seguir disponibles desde `@geokontrol/core` para API, web y `@geokontrol/fuel`.
- **REQ-03 — Validaciones idénticas:** Reglas, mensajes, escalas decimales, uniones y defaults de combustible shall conservarse sin deriva.
- **REQ-04 — Suites verdes:** `core`, `fuel`, `api` y `web` shall pasar sin reescribir aserciones ni agregar dependencias.

## Invariants & Boundaries

- Binding invariants: `AD-54` (decimales como cadena con escala fija) e `INV-15`.
- Must not change: el contrato HTTP, los DTOs públicos, los códigos de error ni el resto de esquemas de `packages/core/src/schemas.ts`.
- Must not change: el paquete `@geokontrol/fuel` ni la web en su comportamiento.
- Coordinación: E06 aún no empieza; mantener los exports es lo que evita romper futuros consumidores.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02 | `packages/core/src/` y `@geokontrol/core` | Los esquemas de combustible quedan en un módulo de dominio y se reexportan con los mismos nombres | Revisión + `pnpm -r typecheck` |
| REQ-03 | Esquemas de combustible | Mismos `parse`, `safeParse`, mensajes y tipos en las pruebas de core/fuel/api | `pnpm --filter @geokontrol/core test` + `@geokontrol/fuel test` |
| REQ-04 | Suites de API y web | Las pruebas de API E04 y web de Combustible pasan sin cambios de contrato | `pnpm --filter @geokontrol/api test` + `@geokontrol/web test` |

Verify: el bloque de combustible sale de `schemas.ts` a su módulo de dominio sin cambiar ningún export público ni validación, con todas las suites en verde.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md`, acción 5 (H-06)
- contract — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml`, DTOs y `AD-54`
- precedent — retrospectiva de E05, H-13 (dividir `schemas.ts` por dominio al tocarlo otra épica)

## Notes

- Cambio mecánico de ubicación con reexport; no aprovechar para renombrar ni cambiar formas de DTO.
- Si el build nota que otros dominios ya están listos para separarse, no ampliar el alcance sin ticket.
- Decision: 2026-12-16 - cerrado en `done`. Verificación de esta corrida sobre `897ba24` (19:13–19:19 locales): `pnpm -r typecheck` limpio, `@geokontrol/core` 24/24, `@geokontrol/fuel` 17/17 y suite completa de API 352/352 (25 archivos) contra PostgreSQL 18 desechable en el puerto 55432. Se revisó el bloque de combustible movido a `packages/core/src/fuel.ts` y reexportado por `@geokontrol/core`, con `IsoDateTimeSchema` compartido en `iso-datetime.ts`; sin cambios en contrato HTTP, errores, API, web, pruebas ni dependencias, y superficie pública conservada; los retoques de fin de línea y plan quedaron en `897ba24`; sin diferidos nuevos.
