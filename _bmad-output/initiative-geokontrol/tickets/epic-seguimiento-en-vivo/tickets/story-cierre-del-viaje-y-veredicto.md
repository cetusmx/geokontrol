---
id: 5
type: story
title: "Cierre del viaje y veredicto de continuidad"
parent: epic-seguimiento-en-vivo
covers: [E05-REQ-47, E05-REQ-48, E05-REQ-49, E05-REQ-50, E05-REQ-51, E05-REQ-52, E05-REQ-53, E05-REQ-54, E05-REQ-55, E05-REQ-56, E05-REQ-57, E05-REQ-58, E05-REQ-59, E05-REQ-60]
okrs: [OKR-1, OKR-3]
invariants: [INV-5, INV-6, INV-9, INV-15]
context: [_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md, _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml]
after: [3]
refined: true
hitl: false
risk: high
---

# Cierre del viaje y veredicto de continuidad

## Description

El viaje se cierra solo al volver al corralón dentro de la compuerta, o a mano por el supervisor, con la hora del hecho y sin duplicar el escritor. Al cerrar guarda su veredicto de continuidad con la cobertura y el umbral vigentes; la telemetría atrasada lo corrige mientras la ventana siga abierta y lo congela cuando vence.

## Requirements

- **E05-REQ-47 — Un solo escritor del cierre:** WHEN un viaje se cierra, el sistema shall escribirlo por una sola función, sea automático o manual.
- **E05-REQ-48 — Cierre manual:** WHEN el supervisor cierra un viaje `en_curso`, el sistema shall registrar autor, hora y motivo.
- **E05-REQ-49 — Cierre no permitido:** IF el viaje no está `en_curso`, THEN el sistema shall rechazar el cierre con `409 TRIP_NOT_CLOSABLE`.
- **E05-REQ-50 — Hora del cierre manual:** IF la hora indicada es anterior a la salida o futura, THEN el sistema shall rechazarla con `400 VALIDATION_ERROR` sobre el campo.
- **E05-REQ-51 - Cierre automático:** WHEN la unidad permanece cinco minutos con dos puntos en el corralón y hay evidencia de que estaba fuera al arrancar (una `salida` en `[started_at − 1 s, hecho juzgado]`, o la última `salida` anterior a `started_at + 1 s` sin `entrada` intermedia hasta `started_at + histéresis`), el sistema shall cerrar el viaje en curso si el hecho alcanza la compuerta de E05-REQ-53.
- **E05-REQ-52 — Hora del hecho:** WHEN el cierre es automático, el sistema shall fecharlo con la hora de origen del punto y sin autor.
- **E05-REQ-53 — Compuerta del regreso:** IF la entrada al corralón es anterior a la compuerta, THEN el sistema shall abrir `cierre_sugerido` y no cerrar.
- **E05-REQ-54 — Viaje que no vuelve:** WHEN pasan dos horas del regreso planeado sin cierre ni sugerencia activa, el sistema shall abrir `viaje_sin_cerrar`.
- **E05-REQ-55 — Envíos abiertos:** WHEN el viaje se cierra con envíos sin evidencia de entrega, el sistema shall abrir `envios_abiertos` sin impedir el cierre.
- **E05-REQ-56 (OKR-1) — Veredicto al cerrar:** WHEN el viaje se cierra, el sistema shall guardar su veredicto con la cobertura, el umbral y la versión de la regla.
- **E05-REQ-57 — Exclusión:** WHEN el viaje se cancela o el supervisor lo excluye con motivo, el sistema shall guardar `excluido` con su razón y su autor.
- **E05-REQ-58 — Historia atrasada:** WHEN llegan puntos de un viaje cerrado, el sistema shall recalcular su veredicto mientras la ventana siga abierta.
- **E05-REQ-59 — Congelamiento:** WHEN la ventana de reconciliación vence, el sistema shall congelar el veredicto y no recalcularlo.
- **E05-REQ-60 (OKR-3) — Métrica marcada:** WHEN una métrica se calcula sin evidencia suficiente, el sistema shall marcarla incompleta y no compararla con una completa.

## Invariants & Boundaries

- Binding invariants: `INV-5` (cierre trazable), `INV-6` (puntos atrasados sin ruido), `INV-9` (métrica incompleta marcada), `INV-15` (aislamiento por empresa).
- Must not change: el cierre manual es solo de `supervisor` y solo con `en_curso`; el automático deja `closed_by` nulo y no escribe `dispatch_events`, porque su autor no existe y `author_id` es obligatorio.
- Must not change: el cierre no reabre el viaje ni corta la ingesta; un viaje `cerrado` sigue aceptando puntos.
- Must not change: no hay veredicto `pendiente`; un viaje sin fila todavía no está juzgado.
- Must not change: los umbrales se leen de `company_settings` y el veredicto guarda con cuál se calculó; un cambio de parámetro no reescribe el pasado.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E05-REQ-47 | Cierre manual y cierre automático del mismo viaje | Una sola ruta de escritura; `close_source` distingue el disparador | Test unitario |
| E05-REQ-48 | Supervisor cierra con motivo | `closed_at`, `closed_by` y `dispatch_events:trip_closed` con el motivo | Integración (PostgreSQL) |
| E05-REQ-49 | Cierre manual de un viaje `asignado` | `409 TRIP_NOT_CLOSABLE` y el viaje intacto | Test negativo |
| E05-REQ-50 | `closedAt` anterior a `started_at` y `closedAt` futuro | `400 VALIDATION_ERROR` con `fields.closedAt` | Test negativo |
| E05-REQ-51 | Dos puntos en el corralón separados cinco minutos, con `salida` previa que pruebe que estaba fuera al arrancar, dentro de la compuerta | Viaje `cerrado` sin endpoint y sin bitácora | Integración (PostgreSQL) |
| E05-REQ-52 | Cierre automático | `closed_at` igual a la hora de origen del punto que completó la evidencia, `closed_by` nulo | Integración (PostgreSQL) |
| E05-REQ-53 | Entrada al corralón 40 min antes del regreso planeado en un viaje de 2 h | Alerta `cierre_sugerido` abierta y el viaje sigue `en_curso` | Integración (PostgreSQL) |
| E05-REQ-53 | Entrada al corralón a 50 min del regreso planeado en un viaje de 2 h | El viaje cierra: la compuerta es `planned_return_at - max(30 min, 10 %)` | Integración (PostgreSQL) |
| E05-REQ-54 | Regreso planeado más dos horas sin cierre y con `cierre_sugerido` activo | `viaje_sin_cerrar` **no** se abre; sin sugerencia activa, sí | Integración (PostgreSQL) |
| E05-REQ-55 | Cierre con una entrega sin evidencia | Alerta `envios_abiertos` con la lista y el viaje igual cierra | Integración (PostgreSQL) |
| E05-REQ-56 | Los dos puntos a 300 s dentro de una celda de 10 min; un punto en el borde | La celda cuenta una vez; el borde no vacía la celda vecina | Test unitario del veredicto |
| E05-REQ-56 | Viaje completo con 80 % de celdas cubiertas | `completo` con `threshold`, `rule_version` y `evidence` | Integración (PostgreSQL) |
| E05-REQ-56 | Viaje sin ruta vigente | `incompleto`, nunca `completo` | Integración (PostgreSQL) |
| E05-REQ-57 | Viaje cancelado; supervisor excluye otro con motivo | `excluido` con razón `cancelado` y autor nulo; el segundo con autor y motivo | Integración (PostgreSQL) |
| E05-REQ-58 | Viernes cerrado con 70 %; el lunes entran puntos atrasados | Cambia a `completo` dentro de la ventana de 72 h | Integración (PostgreSQL) |
| E05-REQ-59 | Vencida la ventana, llegan más puntos | El veredicto congelado no cambia; `frozen_at` escrito | Integración (PostgreSQL) |
| E05-REQ-60 | Métrica de completitud sobre un viaje sin veredicto | Aparece marcada incompleta y fuera de la comparación | Test API |

Verify: Un viaje de dos horas que vuelve cuarenta minutos antes del regreso planeado no cierra y abre su sugerencia; uno que vuelve a cincuenta minutos del regreso cierra; uno que no vuelve abre el aviso de dos horas sin duplicar la sugerencia; y un viaje del viernes con puntos que llegan el lunes cambia a completo dentro de la ventana y ya no cambia al congelarse.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo.md, section Requirements (E05-REQ-47..60)
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md#component-and-state-flows (estados del viaje, cierre automático, veredicto y puntos atrasados)
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md#invariants-and-decisions (AD-37, AD-38, AD-39)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml, grupos cierre, automation.jobs y settings
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#invariants-and-decisions (AD-21, AD-23, AD-27)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml, estados del viaje y `delivery_alert_minutes`
- schema — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml, group tables_created_by_this_epic: trip_verdicts y las alteraciones de trips y company_settings

## Notes

- Decision: 2026-12-11 — un cierre automático no escribe bitácora de despacho: `dispatch_events.author_id` es `NOT NULL` y un acto del sistema no tiene autor; su prueba son los `geofence_events`.
- Decision: 2026-12-11 — el envío abierto se visibiliza y no bloquea el cierre: el PRD pide mostrarlo, no impedir que el turno termine.
- Assumption: la ventana de reconciliación y la cobertura mínima se leen de `company_settings` con los valores provisionales del diseño (72 h y 80 %); si el dueño firma otros, no hay migración ni historia nueva.
- Decision: 2026-12-11 - La entrega a producción del stack completo -Traccar, worker, api, web y proxy con su `Caddyfile`- se valida con esta historia, por ser la última de la épica; no hay historia de despliegue aparte.
- Decision: 2026-12-13 — cerrada en `done` por el dueño. Verificación de esta corrida sobre `0f5b1b8` a las 15:16 locales: `@geokontrol/core` 23/23, `@geokontrol/telemetry` 146/146, `@geokontrol/worker` 50/50, `@geokontrol/api` 263/263 contra PostgreSQL 18 desechable y `@geokontrol/web` 185/185, con `pnpm -r typecheck` limpio y sin ningún rojo (la prueba de E02 que dependía de la hora pasó en esta corrida). De las dos revisiones quedaron 40 hallazgos: 27 corregidos, 4 diferidos con su razón en `deferred-work.md` (punto atrasado que produce la entrada al corralón, coste del recálculo por punto, limpieza de `unit_geofence_state` y alertas de demora que sobreviven al cierre) y 9 descartados.

- Decision: 2026-12-14 — `E05-REQ-51` y su fila de verificación se reconcilian con lo construido: el cierre automático exige la evidencia de salida (`hasCorralonExit` con sus dos ventanas) y la compuerta; se corrige la redacción que hablaba solo de permanencia.
