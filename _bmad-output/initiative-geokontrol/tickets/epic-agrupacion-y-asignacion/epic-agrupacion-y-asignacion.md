---
type: epic
title: "E02: Agrupación y asignación"
parent: initiative-geokontrol
covers: [CAP-2]
okrs: [OKR-1]
invariants: [INV-10, INV-11, INV-12, INV-13, INV-15, INV-19, INV-21]
sources:
  - "_bmad-output/initiative-geokontrol/initiative-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
companions:
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
after: []
refined: false
risk: medium
---

# E02: Agrupación y asignación

## Description

Lo usa el supervisor de despacho: administra el catálogo base de unidades y operadores, visualiza los pedidos pendientes agrupados por punto de entrega (sin crear paradas automáticamente), arma paradas multi-pedido y asigna unidad, operador y secuencia de viajes encadenables (INV-21). El backend calcula la ruta planeada y el tiempo estimado en OSRM sin volver a geocodificar pines (INV-12), y permite corregir la tripulación manteniendo fija la unidad (INV-19).

Guardado del PRD para esta épica: los pendientes se muestran agrupados por punto; el sistema sugiere la misma parada cuando dos pines caen cerca y el supervisor confirma; también muestra las entregas conjuntas sugeridas desde mostrador para el mismo punto y día, manteniendo en el supervisor la decisión de embarcarlas juntas o separarlas según capacidad de carga; cuando un pedido ya asignado recibe solicitud de cancelación desde mostrador, el supervisor es notificado de inmediato y concluye la cancelación reorganizando el viaje; la parada no se crea sola; agrupa por punto, no por cliente.

## Outcome

El supervisor convierte pedidos pendientes en viajes asignados con paradas agrupadas por punto, ruta planeada intacta, tiempo estimado y responsable claro (CAP-2, OKR-1).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
|---|---|---|---|---|---|---|---|
| OKR-1 / KR-1.1 | Tiempo para responder qué pasó en un viaje (habilitador: ruta planeada y ETA por viaje) | Imposible sin llamar | ≤ 10 min | ≤ 2 min | ≤ 30 s | Prueba cronometrada semanal sobre cinco viajes al azar | Por definir al refinar |
| OKR-1 / KR-1.2 | Viajes con telemetría y eventos completos (habilitador: paradas y pedidos asignados) | 0 % | 70 % | 90 % | 98 % | Veredicto de continuidad al cierre, mensual | Por definir al refinar |

## Invariants

- **INV-10 — Ruta planeada intacta:** IF llega un punto de la trayectoria real, THEN el sistema shall guardarlo aparte sin modificar la ruta planeada del viaje.
- **INV-11 — Ruteo solo por el backend:** Solo el backend shall consultar el servicio de ruteo.
- **INV-12 — Pin capturado una vez:** El sistema shall persistir las coordenadas de un punto de entrega una sola vez, sin volver a geocodificarlas en cada despacho.
- **INV-13 — ETA y alertas en el backend:** El backend shall calcular el tiempo estimado y las alertas de demora, nunca el dispositivo.
- **INV-15 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de una sola empresa.
- **INV-19 — Se corrige la persona, no la unidad:** IF se corrige la tripulación de un viaje, THEN el sistema shall aceptarlo solo si la unidad no cambia, con autor, hora y valores.
- **INV-21 — La cadena manda la ruta:** IF el supervisor encadena un viaje de combustible con uno de reparto, THEN el sistema shall calcular la ruta sobre la secuencia, sin regresos intercalados.

## Done when

- Tres pedidos con el mismo punto de entrega quedan agrupados en una parada confirmada por el supervisor y generan un viaje con ruta planeada, corredor de referencia y ETA calculado en el backend.
- El catálogo base de unidades y operadores queda operativo y la corrección de tripulación registra autor, hora y valores sin alterar la unidad ni el pedido (INV-19).
- La ruta planeada permanece separada para auditoría frente a futuras trayectorias reales (INV-10).

## Boundaries

- Non-goal: No asigna viajes automáticamente sin confirmación del supervisor.
- Non-goal: No captura firma ni ejecuta hoja de ruta en campo (pertenece a `epic-entrega-firmada`) ni registra combustible (pertenece a `epic-combustible`).
- Touch point: Servicio de ruteo autoalojado (OSRM) — cálculo interno de secuencia de paradas y ruta planeada; consume base de `epic-pedido-con-pin-verificado`.

## References

- [parent — _bmad-output/initiative-geokontrol/initiative-geokontrol.md, section Capabilities]
- [prd — _bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md, section Epic map (E02)]
- [architecture — _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md, section Contract index y Capability map]

## Notes

- Open question: OQ-1 — Distancia que agrupa dos pines sugeridos en una misma parada (dueño, antes de E02).
