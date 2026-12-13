---
id: 3
type: story
title: "Geocercas, arranque por salida y alertas"
parent: epic-seguimiento-en-vivo
covers: [E05-REQ-26, E05-REQ-27, E05-REQ-28, E05-REQ-29, E05-REQ-30, E05-REQ-31, E05-REQ-32, E05-REQ-33, E05-REQ-34, E05-REQ-35, E05-REQ-36, E05-REQ-37, E05-REQ-38, E05-REQ-39]
okrs: [OKR-3]
invariants: [INV-3, INV-4, INV-13, INV-15]
context: [_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md, _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml, _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md]
after: [2]
refined: true
hitl: false
risk: high
---

# Geocercas, arranque por salida y alertas

## Description

El ingestor evalúa cada punto que avanza la posición viva contra el corredor, las paradas y el corralón: registra los cruces como evidencia, arranca el viaje asignado cuando la unidad sale y abre las siete alertas del tablero con una sola activa por condición. El supervisor las ve y las resuelve con decisión, nota, autor y hora.

## Requirements

- **E05-REQ-26 — Cruce como evidencia:** WHEN un punto cruza una geocerca, el sistema shall registrar la entrada o la salida con su hora de origen.
- **E05-REQ-27 — Arribo sin mover el pedido:** IF el cruce es la entrada a una parada, THEN el sistema shall dejar intacto el estado del pedido.
- **E05-REQ-28 — Salida de corredor:** WHEN la unidad sale del ancho del corredor vigente de forma sostenida, el sistema shall abrir una alerta `salida_de_corredor`.
- **E05-REQ-29 — Regreso al corredor:** WHEN la unidad vuelve a estar dentro del corredor, el sistema shall resolver sola la alerta de esa salida.
- **E05-REQ-30 — Arribo a parada:** WHEN la unidad entra al radio de la siguiente parada con pin, el sistema shall resolver su alerta de demora y avanzar la parada siguiente.
- **E05-REQ-31 — Demora:** WHEN el ETA planeado de una parada pasa de veinte minutos sin arribo, el sistema shall abrir una alerta `demora`.
- **E05-REQ-32 — Aviso de arranque:** WHEN un viaje arranca sin punto válido en los treinta minutos previos, el sistema shall abrir la alerta `arranque_sin_telemetria`.
- **E05-REQ-33 — Noche sin corralón:** WHEN pasan la hora esperada y su tolerancia sin entrada al corralón del día, el sistema shall abrir una alerta `corralon_fuera_de_hora`.
- **E05-REQ-34 — Una alerta activa por condición:** WHEN el ingestor vuelve a ver la misma condición, el sistema shall mantener una sola alerta activa.
- **E05-REQ-35 — Alertas activas por defecto:** WHEN el supervisor abre las alertas, el sistema shall listar solo las activas ordenadas por hora de origen.
- **E05-REQ-36 — Resolución con autor:** WHEN el supervisor resuelve una alerta, el sistema shall guardar la decisión, la nota, el autor y la hora.
- **E05-REQ-37 — Alerta ya cerrada:** IF la alerta ya estaba resuelta, THEN el sistema shall responder `409 ALERT_ALREADY_RESOLVED`.
- **E05-REQ-38 — Arranque por salida:** WHEN la unidad sale del corralón con viaje asignado hasta sesenta minutos antes de la salida planeada, el sistema shall arrancar ese viaje.
- **E05-REQ-39 — Corralón sin configurar:** IF no hay corralón configurado, THEN el sistema shall no evaluar esa geocerca y señalarlo en el estado de ingesta.

## Invariants & Boundaries

- Binding invariants: `INV-3` (aviso de arranque con decisión registrada), `INV-4` (el arribo no mueve el estado), `INV-13` (ETA y alertas en el backend), `INV-15` (aislamiento por empresa).
- Must not change: el arranque del viaje se delega en `startTripByUnit` de E02, que es idempotente y no escribe bitácora; esta historia no reimplementa la transición ni el índice de unidad ocupada.
- Must not change: la geometría se calcula en el módulo compartido con proyección local; no entra PostGIS ni se mueve la regla a SQL.
- Must not change: el aviso de viaje asignado sin arrancar sigue siendo de E02; esta historia solo abre el caso complementario «salió y no reporta».
- Must not change: el arribo es evidencia; ningún pedido cambia de estado por un cruce de geocerca.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E05-REQ-26 | Punto que entra y luego sale del radio de una parada | Dos filas en `geofence_events` con hora de origen y el punto que las probó | Integración (PostgreSQL) |
| E05-REQ-27 | Arribo a una parada con pedidos abiertos | Pedidos con el mismo estado que antes del cruce; solo `geofence_events` crece | Integración (PostgreSQL) |
| E05-REQ-28 | Dos puntos consecutivos fuera del corredor vigente | Una sola alerta `salida_de_corredor` con la versión de ruta en su llave | Integración (PostgreSQL) |
| E05-REQ-29 | Regreso dentro del corredor | La alerta de esa salida queda resuelta sin autor y lo dice en la nota | Integración (PostgreSQL) |
| E05-REQ-30 | Entrada al radio de la siguiente parada con pin | Su alerta de demora se resuelve y la próxima parada avanza en `trip_live` | Integración (PostgreSQL) |
| E05-REQ-31 | ETA planeado más veinte minutos sin arribo | Alerta `demora` con `tripStopId`; no se abre otra al siguiente punto | Integración (PostgreSQL) |
| E05-REQ-32 | Viaje arranca sin punto válido en los treinta minutos previos | Alerta `arranque_sin_telemetria`; si llega un punto válido a los diez minutos, se resuelve sola | Integración (PostgreSQL) |
| E05-REQ-33 | Día sin entrada al corralón tras hora y tolerancia | Alerta `corralon_fuera_de_hora` con la unidad y la fecha en su llave | Test del trabajo diario |
| E05-REQ-34 | Cinco puntos fuera del corredor | Una sola fila `activa` con esa `dedupe_key` | Integración (PostgreSQL) |
| E05-REQ-35 | Alertas con una resuelta y dos activas | Solo las dos activas, ordenadas por hora de origen | Test API |
| E05-REQ-36 | Resolución `falso_positivo` con nota | `descartada` con `resolved_by`, `resolved_at` y la nota | Test API + DB |
| E05-REQ-37 | Resolver la misma alerta dos veces | `409 ALERT_ALREADY_RESOLVED` y la primera decisión intacta | Test negativo |
| E05-REQ-38 | Salida del corralón 40 min antes de la salida planeada | El viaje asignado pasa a `en_curso` con la hora del punto y sin bitácora | Integración (PostgreSQL) |
| E05-REQ-39 | Empresa sin fila de corralón | No se evalúa el corralón, no arranca ni cierra, y el estado de ingesta lo dice | Test API |

Verify: Una unidad que sale del corralón arranca su viaje asignado; salir del corredor abre una sola alerta que se resuelve al volver; el arribo a una parada la resuelve sin mover el pedido; un viaje que arranca mudo abre su aviso; y una noche sin entrada al corralón abre la suya.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo.md, section Requirements (E05-REQ-26..39)
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md#component-and-state-flows (evaluación por punto, cierre automático)
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md#invariants-and-decisions (AD-35, AD-36, AD-39)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml, grupos alertas, settings y constants
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#invariants-and-decisions (AD-21, AD-23, AD-27)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml, sección de paradas especiales y `start-by-unit`
- design — _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md#state-patterns

## Notes

- Decision: 2026-12-11 — las siete alertas son filas con ciclo de vida y una llave de deduplicación; una activa por condición gracias al índice parcial único y no por lógica de la aplicación.
- Decision: 2026-12-11 — la histéresis es de tiempo y puntos, igual para localizador y teléfono: el corredor exige dos puntos consecutivos o cinco minutos; el corralón, cinco minutos y dos puntos; la ignición no participa.
- Assumption: los textos de las alertas y su severidad los fija el constructor sobre la paleta de `DESIGN.md`; el diseño los difiere a `bmad-build` y aquí solo se fijan el tipo, la condición y la llave.
- Decision: 2026-12-12 — cerrada en `done` por el dueño. Verificación de esta corrida sobre `6dc4115`: `@geokontrol/telemetry` 95/95, `@geokontrol/worker` 42/42, `@geokontrol/api` 193/193 contra PostgreSQL 18 desechable y `@geokontrol/web` 164/164, más `pnpm -r typecheck` limpio. Los ocho hallazgos de la revisión quedaron corregidos; el desvío de `AD-34` (el ingestor solo escribe `next_stop_id` y `seq`) y la limpieza del estado de paradas de viajes cerrados siguen anotados en `deferred-work.md`, esta última a cargo de la 5.5.
