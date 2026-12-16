---
type: story
title: "Partir la reconciliación de combustible por responsabilidad"
refined: true
hitl: false
risk: medium
okrs: []
invariants: []
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md"
  - "apps/api/src/fuel/reconciliation.ts"
  - "apps/api/src/fuel/segments.ts"
  - "apps/api/src/fuel/routes.ts"
  - "apps/api/test/integration/e04-fuel-reconcile.test.ts"
after: []
---

# Partir la reconciliación de combustible por responsabilidad

## Description

`apps/api/src/fuel/reconciliation.ts` mezcla lectura/OSRM, escritura corta con comparación, congelamiento y el lote HTTP de reconciliación. Esta parte separa esas fases en módulos hermanos sin cambiar el contrato ni el comportamiento.

## Requirements

- **REQ-01 — Módulos por responsabilidad:** Lectura/OSRM, escritura/comparación, congelamiento y lote HTTP shall vivir en módulos separados bajo `apps/api/src/fuel/`.
- **REQ-02 — Costura interna intacta:** La costura interna shall conservar token, validación de `segmentIds` e `includeFreeze`, forma de respuesta y conteos.
- **REQ-03 — Comportamiento idéntico:** Selección de viajes, huecos, caché, reintentos, backfill, congelamiento y comparación shall conservarse sin cambios.
- **REQ-04 — Sin transacción durante OSRM:** La llamada a OSRM shall permanecer fuera de la transacción de escritura y fuera del worker.
- **REQ-05 — Pruebas intactas:** Las suites de reconciliación y congelamiento shall pasar sin reescribir aserciones ni agregar dependencias.

## Invariants & Boundaries

- Binding invariants: `INV-9`, `INV-15`, `AD-46`, `AD-48`, `AD-49` y `AD-50`.
- Must not change: la regla del veredicto y la ventana de 72 h de E05, la costura `start-by-unit` de E02 ni los endpoints públicos de tramos/atribución.
- Must not change: el esquema, las migraciones, la cola o la caché; este ticket es solo separación de módulos.
- Fuera de este ticket: endurecer timeout/solapamiento, invalidar la caché o limitar reintentos (van en sus tickets con decisión de arquitectura).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01 | Inventario de `apps/api/src/fuel/` | Las cuatro fases viven en módulos distintos y los imports muestran la dirección de dependencias | Revisión de estructura + `pnpm -r typecheck` |
| REQ-02, REQ-03 | Suite E04 de reconciliación | Huecos, caché, reintentos, congelamiento, backfill, comparación y costura interna pasan sin cambios | `e04-fuel-reconcile.test.ts` + `e04-fuel-segments.test.ts` |
| REQ-04 | Revisión de código y worker | OSRM solo se invoca desde `apps/api` y fuera de transacciones; el worker solo usa HTTP con token | Revisión + tests del worker |
| REQ-05 | Suite API E04 completa | `pnpm --filter @geokontrol/api test` en verde con la base desechable | Integración (PostgreSQL) |

Verify: la reconciliación queda separada por fases manteniendo exactamente el contrato interno, el congelamiento y las pruebas E04 en verde.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md`, acción 4 (H-05)
- architecture — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md`, `AD-46`, `AD-48`, `AD-49`, `AD-50`
- tests — `apps/api/test/integration/e04-fuel-reconcile.test.ts`, `e04-fuel-segments.test.ts`

## Notes

- Refactor de mantenimiento sin cambio funcional; separar por fase, no por número de líneas.
- No mezclar con el endurecimiento de timeout/lease ni con la política de caché/dead-letter, que requieren decisión previa.
