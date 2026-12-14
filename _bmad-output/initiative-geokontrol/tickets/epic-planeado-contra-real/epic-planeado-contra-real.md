---
type: epic
title: "E08: Planeado contra real"
parent: initiative-geokontrol
covers: [CAP-10]
okrs: [OKR-1]
invariants: [INV-7, INV-9, INV-10, INV-15]
sources:
  - "_bmad-output/initiative-geokontrol/initiative-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
companions:
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
after: []
refined: false
risk: medium
---

# E08: Planeado contra real

## Description

Lo usa el dueño: abre cualquier viaje de la semana pasada y consulta en una sola vista precalculada (sin reprocesar historia ni llamar al operador — KR-1.1) el tiempo planeado contra el real por viaje y por pedido, la trayectoria real frente al corredor planeado (INV-10) diferenciando tráfico esperado de desvío, y el combustible atribuido marcado como reparto (INV-7) junto con el veredicto de continuidad (INV-9, AD-6).

Guardado del PRD para esta épica: la comparación es por viaje y por pedido; el tráfico del día se muestra como diferencia esperada, no como desvío.

## Outcome

El dueño responde en menos de dos minutos qué pasó en cualquier viaje pasado en tiempo, desvío y combustible atribuido sin llamar a nadie (CAP-10, OKR-1).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
|---|---|---|---|---|---|---|---|
| OKR-1 / KR-1.1 | Tiempo para responder qué pasó en un viaje | Imposible sin llamar | ≤ 10 min | ≤ 2 min | ≤ 30 s | Prueba cronometrada semanal sobre cinco viajes al azar | Por definir al refinar |

## Invariants

- **INV-7 — Consumo como reparto:** El sistema shall mostrar la atribución por viaje como reparto dentro del tramo entre cargas, nunca como medición directa.
- **INV-9 — Métrica incompleta marcada:** El sistema shall marcar toda métrica calculada sobre telemetría incompleta y no mostrarla como comparable a una completa.
- **INV-10 — Ruta planeada intacta:** IF llega un punto de la trayectoria real, THEN el sistema shall guardarlo aparte sin modificar la ruta planeada del viaje.
- **INV-15 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de una sola empresa.

## Done when

- En prueba cronometrada sobre cinco viajes pasados al azar, el dueño abre la ficha de viaje y responde tiempo planeado vs. real (por viaje y por pedido), desvío del corredor y combustible atribuido en ≤ 2 min Good / ≤ 10 min Passable (KR-1.1).
- Los viajes con telemetría incompleta muestran explícitamente su veredicto y advierten que la métrica no es comparable (INV-9).
- La vista lee resúmenes materializados sin recalcular la historia de telemetría al abrir la pantalla (AD-6).

## Boundaries

- Non-goal: No compara múltiples periodos ni múltiples unidades en serie histórica (pertenece a `epic-comparacion-historica`).
- Non-goal: No recalcula ni modifica puntos reales ni ruta planeada desde la pantalla de consulta.

## References

- [parent — _bmad-output/initiative-geokontrol/initiative-geokontrol.md, section Capabilities]
- [prd — _bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md, section Epic map (E08) y UJ-2]
- [architecture — _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md, section Context and inherited invariants]

## Notes

- Open question: Confirmar al refinar si el detalle por pedido usa tiempos de arribo por geocerca de parada (E05) o requiere además marcas de entrega de E03 cuando existan.
- Decision: 2026-12-14 — **La primera historia de esta épica se verifica contra una traza de telemetría real grabada, no solo contra dobles.** La retrospectiva de E05 dejó la lección: cuatro pases sobre la regla del cierre automático y todas las condiciones nuevas —la salida obligatoria, el arranque tardío, la histéresis de la entrada y su cadencia— las encontró la revisión o el constructor, nunca una prueba en verde, porque los dobles modelan el mundo ideal. Como E08 compara el plan contra la trayectoria real, arrastraría el mismo sesgo. Al refinar, la historia que sirve `GET /telemetry/trips/:id/track` y compone la comparación debe incluir: (a) la captura de una traza real de al menos un viaje completo, con puntos del localizador, eventos de geocerca y la versión de ruta vigente, guardada como fixture; (b) su verificación de punta a punta sobre esa traza, además de los dobles. La captura ocurre en la puerta Fase 1 de E07 (`hoja-de-instalacion.md`), junto con el reenvío real de Traccar que ya está diferido; hasta entonces la historia puede construirse, pero no cerrarse. Si al refinar se decide diferir la captura, hace falta una `Decision:` fechada que lo diga, no un olvido.
