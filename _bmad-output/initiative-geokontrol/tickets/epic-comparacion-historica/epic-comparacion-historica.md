---
type: epic
title: "E06: Comparación histórica"
parent: initiative-geokontrol
covers: [CAP-8]
okrs: [OKR-1, OKR-2]
invariants: [INV-7, INV-9, INV-15]
sources:
  - "_bmad-output/initiative-geokontrol/initiative-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
companions:
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
after: []
refined: false
risk: medium
---

# E06: Comparación histórica

## Description

Lo usa el dueño: genera automáticamente comparaciones mensuales y entre periodos por unidad contra su rendimiento de referencia y su propio historial —consumo de combustible, desvíos y tiempos de entrega— excluyendo o marcando explícitamente todo viaje con veredicto de continuidad incompleto (INV-9, AD-6) y manteniendo la atribución de combustible identificada como reparto (INV-7).

## Outcome

El dueño compara periodos y unidades sin trabajo manual para tomar decisiones operativas con efecto medido antes y después (CAP-8, OKR-1, OKR-2).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
|---|---|---|---|---|---|---|---|
| OKR-1 / KR-1.1 | Tiempo para responder qué pasó en un viaje (soporte de historial y comparación) | Imposible sin llamar | ≤ 10 min | ≤ 2 min | ≤ 30 s | Prueba cronometrada semanal sobre cinco viajes al azar | Por definir al refinar |
| OKR-2 / KR-2.1 | Comparación mensual de consumo por unidad contra su referencia sin trabajo manual | No existe | Una unidad, un mes | Todas las unidades con rastreador | Todas las unidades, todos los meses, con atribución por viaje | Informe generado por el sistema, mensual | Por definir al refinar |
| OKR-2 / KR-2.2 | Decisiones tomadas a partir de la comparación con efecto medido en el periodo siguiente | No hay dato del que decidir | Una decisión documentada | Tres decisiones con efecto medido | El efecto se sostiene dos periodos | Registro trimestral de decisiones de gerencia con métrica antes/después | Por definir al refinar |

## Invariants

- **INV-7 — Consumo como reparto:** El sistema shall mostrar la atribución por viaje como reparto dentro del tramo entre cargas, nunca como medición directa.
- **INV-9 — Métrica incompleta marcada:** El sistema shall marcar toda métrica calculada sobre telemetría incompleta y no mostrarla como comparable a una completa.
- **INV-15 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de una sola empresa.

## Done when

- Al cierre de un mes, el sistema produce sin intervención manual la comparación de consumo por unidad contra su referencia y entre periodos (KR-2.1).
- Los viajes marcados con veredicto incompleto se excluyen de las comparaciones comparables o se separan con etiqueta explícita (INV-9, contramétrica de muestra sesgada).
- Permite registrar decisiones de gerencia ligadas a una métrica nombrada para medir su efecto antes/después en el periodo siguiente (KR-2.2).

## Boundaries

- Non-goal: No reemplaza la vista detallada de un viaje individual (pertenece a `epic-planeado-contra-real`).
- Non-goal: No recalcula veredictos de continuidad (lee el veredicto persistido por `epic-seguimiento-en-vivo` según AD-6).

## References

- [parent — _bmad-output/initiative-geokontrol/initiative-geokontrol.md, section Capabilities]
- [prd — _bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md, section Epic map (E06) y OKR-2]
- [architecture — _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md, section Invariants and decisions (AD-6)]
