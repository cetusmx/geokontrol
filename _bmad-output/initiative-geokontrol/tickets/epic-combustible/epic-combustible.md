---
type: epic
title: "E04: Combustible"
parent: initiative-geokontrol
covers: [CAP-6]
okrs: [OKR-2]
invariants: [INV-7, INV-9, INV-15, INV-18]
sources:
  - "_bmad-output/initiative-geokontrol/initiative-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
companions:
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
after: []
refined: false
risk: medium
---

# E04: Combustible

## Description

Lo usan el supervisor y el dueño: registra la salida a cargar combustible como viaje propio que sale y vuelve al centro de distribución, captura al regreso litros, costo y odómetro con comprobante sin fechas retroactivas (INV-18), cierra un tramo de consumo entre dos cargas consecutivas y atribuye el consumo a cada viaje del tramo como reparto proporcional (INV-7) contra el rendimiento de referencia de la unidad.

Guardado del PRD para esta épica: la salida se registra antes de cargar y la captura el supervisor, no el operador; la carga se captura al regreso con el comprobante; no hay fechas retroactivas; la salida es un viaje propio que, como el de reparto, sale y vuelve al centro de distribución; cada unidad tiene un rendimiento de referencia configurable en litros por 100 km, cuyo origen se decide en OQ-11.

## Outcome

El dueño y el supervisor cuentan con tramos cerrados entre cargas y consumo atribuido por viaje marcado como reparto contra el rendimiento de referencia de cada unidad (CAP-6, OKR-2).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
|---|---|---|---|---|---|---|---|
| OKR-2 / KR-2.1 | Comparación mensual de consumo por unidad contra su referencia sin trabajo manual | No existe | Una unidad, un mes | Todas las unidades con rastreador | Todas las unidades, todos los meses, con atribución por viaje | Informe generado por el sistema, mensual | Por definir al refinar |

## Invariants

- **INV-7 — Consumo como reparto:** El sistema shall mostrar la atribución por viaje como reparto dentro del tramo entre cargas, nunca como medición directa.
- **INV-9 — Métrica incompleta marcada:** El sistema shall marcar toda métrica calculada sobre telemetría incompleta y no mostrarla como comparable a una completa.
- **INV-15 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de una sola empresa.
- **INV-18 — Sin fechas retroactivas:** El sistema shall no permitir registrar una carga ni un cierre con fecha anterior a su captura.

## Done when

- Dos cargas consecutivas de una unidad cierran un tramo de consumo y reparten litros y costo entre los viajes contenidos usando los kilómetros de telemetría, etiquetando explícitamente el resultado como reparto (INV-7).
- Las cargas con fecha anterior a la captura son rechazadas (INV-18) y los tramos con viajes de telemetría incompleta quedan marcados (INV-9).

## Boundaries

- Non-goal: No mide consumo directo con sensor de tanque ni permite captura por el operador en campo.
- Non-goal: No genera reportes históricos multi-periodo (pertenece a `epic-comparacion-historica`) ni la vista completa de viaje planeado contra real (pertenece a `epic-planeado-contra-real`).

## References

- [parent — _bmad-output/initiative-geokontrol/initiative-geokontrol.md, section Capabilities]
- [prd — _bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md, section Epic map (E04)]
- [architecture — _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md, section Capability map y Consistency conventions]

## Notes

- Decision: 2026-12-09 — Retirado `INV-21` de este ticket, en frontmatter, `Description`, `Invariants` y `Done when`, para alinearlo con su retiro del PRD y de la espina el 2026-12-08: cada viaje, incluido el de combustible, sale y vuelve al centro de distribución, así que no existe la cadena sin regreso. La parada de carga dentro de la secuencia del viaje la entrega `epic-agrupacion-y-asignacion` (E02), no esta épica.
- Decision: 2026-12-14 — OQ-11 cerrada por el dueño (opción D): cada unidad tiene un rendimiento de referencia fijado por gerencia y administrado por el administrador desde el catálogo de unidades; el dueño solo consulta métricas y la vista global. El promedio de la flota es un dato de contexto calculado por el sistema, no la vara de juicio. La referencia se guarda en litros por 100 km y se muestra en km/L con una sola conversión; cada comparación conserva la referencia con la que se hizo; una unidad sin referencia se marca «sin referencia» y su comparación queda incompleta (`INV-9`).

- Decision: 2026-12-14 — Respuestas del dueño a E04-OQ-01..07 registradas en la bitácora de la iniciativa; pendiente que John actualice el PRD de épica y cierre las preguntas.
