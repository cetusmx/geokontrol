---
type: story
title: "Versionar la caché de OSRM y limitar los reintentos de combustible"
refined: false
hitl: false
risk: medium
okrs: []
invariants: []
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md"
  - "infra/migrations/202612150005_fuel_reconciliation.sql"
  - "packages/fuel/src/distance.ts"
  - "apps/api/src/fuel/reconciliation.ts"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml"
after: []
---

# Versionar la caché de OSRM y limitar los reintentos de combustible

## Description

`fuel_gap_estimates` se indexa solo por par de puntos reales, sin versión del extracto ni del perfil de ruteo; además, `ruteo_no_disponible` reintenta 15/30/60 sin tope ni estado terminal. Un extracto nuevo reutiliza distancias viejas y una avería prolongada puede bloquear para siempre el congelamiento y acumular versiones de comparación por cada reintento.

## Requirements

- **REQ-01 — Caché invalidable o versionada:** La caché `fuel_gap_estimates` anterior no shall reutilizarse cuando cambie el extracto OSRM o el perfil de ruteo.
- **REQ-02 — Reintentos con estado terminal:** Los fallos permanentes de OSRM shall dejar de reprogramarse tras un tope definido y quedar en estado terminal observable.
- **REQ-03 — Sin tormenta de versiones:** Un hueco con fallo permanente shall dejar de agregar versiones nuevas de comparación en cada reintento.
- **REQ-04 — Contrato y operación:** El arquitecto shall documentar la clave o invalidación de caché y la política de dead-letter y recuperación.
- **REQ-05 — Pruebas:** Las pruebas shall cubrir la no reutilización de caché, el tope de intentos y el congelamiento tras el estado terminal.

## Invariants & Boundaries

- Binding invariants: `INV-9`, `INV-11`, `AD-46`, `AD-48`, `AD-50`.
- Must not change: la regla de celdas/huecos de E05 ni el veredicto guardado; no se rellena un hueco con la ruta planeada.
- Must not change: la ventana de reconciliación heredada ni el contrato público de tramos/cargas.
- Si se requiere cambio de esquema, shall hacerse con migración dbmate nueva y reversible; no se edita `202612150005`.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-05 | Hueco estimado con un extracto/perfil y luego cambio de versión o invalidación | El recálculo no reutiliza la distancia vieja de `fuel_gap_estimates`; consulta OSRM de nuevo | Integración (PostgreSQL) con OSRM falso + test unitario `@geokontrol/fuel` |
| REQ-02, REQ-03, REQ-05 | OSRM devuelve `ruteo_no_disponible` repetidamente | Tras el tope el hueco pasa a estado terminal, deja de reprogramarse y el tramo no queda bloqueado para congelarse; no crece una versión por reintento | Integración (PostgreSQL) con OSRM falso |
| REQ-04 | Documento de arquitectura y contrato | Clave/versión o invalidación y política de dead-letter quedan documentadas y enlazadas | Revisión de `arch-epic-combustible.md` y `contract.yaml` |

Verify: cambiar el extracto o perfil invalida la caché anterior y una avería prolongada de OSRM termina en un estado terminal que no bloquea el congelamiento ni multiplica comparaciones.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md`, acción 8 (H-13)
- architecture — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md`, `AD-46`, `AD-48`, `AD-50`
- migration — `infra/migrations/202612150005_fuel_reconciliation.sql`

## Notes

- Open question: ¿versionar `fuel_gap_estimates` por extracto/perfil en la clave o invalidarla al reconstruir el mapa, y cuál es el tope/estado terminal de `ruteo_no_disponible`? Lo decide arquitecto (Winston) antes de construir; por eso `refined: false`.
- Cualquier cambio de contrato debe reflejarse en `arch-epic-combustible.md` y `contract.yaml` antes de implementar.
