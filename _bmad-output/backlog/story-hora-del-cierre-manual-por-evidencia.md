---
type: story
title: "El cierre manual sin hora usa la hora del regreso"
refined: true
hitl: false
risk: medium
okrs: [OKR-1]
invariants: [INV-5, INV-18]
context:
  - "packages/telemetry/src/closing.ts"
  - "packages/telemetry/src/verdict.ts"
  - "apps/api/src/dispatch/trips.ts"
  - "apps/api/src/dispatch/trip-routes.ts"
after: []
---

# El cierre manual sin hora usa la hora del regreso

## Description

Hoy el cierre manual sin `closedAt` fecha el viaje con la hora del clic. El mismo viaje sale `completo` si lo cerró el sistema al volver y `incompleto` si lo cerró el supervisor horas después desde el escritorio, lo que sesga `KR-1.2` según quién cierre. Esta historia hace que la hora por defecto del cierre manual sea la misma que usa el cierre automático.

## Requirements

- **REQ-01 — Hora del regreso por defecto:** WHEN el supervisor cierra un viaje `en_curso` sin indicar `closedAt`, el sistema shall usar como `closed_at` la `origin_time` de la última `entrada` al corralón de esa unidad posterior a `started_at` y no posterior a `now()`; si no existe ninguna, shall usar `now()`.
- **REQ-02 — La hora explícita manda:** WHEN el supervisor indica `closedAt`, el sistema shall usarla como hoy, con las mismas validaciones (ni anterior a `started_at` ni futura, `400 VALIDATION_ERROR` con `fields.closedAt`).
- **REQ-03 — Mismo juicio por los dos caminos:** WHEN el mismo viaje se cierra por el automático o a mano sin hora después de un regreso evidenciado, el sistema shall guardar el mismo `closed_at` y producir el mismo veredicto.
- **REQ-04 — Sin cambio de contrato ni de esquema:** el cuerpo de `POST /api/v1/dispatch/trips/:id/close`, su respuesta, el autor y el motivo de la bitácora y los códigos de error shall quedar iguales; la hora del acto la conserva el evento de despacho.

## Invariants & Boundaries

- Binding invariants: `INV-5` (cierre trazable: autor, hora y evidencia), `INV-18` (sin fechas retroactivas: la hora elegida sigue sin poder ser anterior a la salida ni futura).
- Must not change: el cierre automático, la compuerta del regreso, el predicado de salida del corralón ni la fórmula del veredicto.
- Must not change: un viaje sin entrada al corralón después de su salida sigue usando `now()` —el viaje que nunca volvió no se acorta—.
- Must not change: esquema, migraciones ni dependencias.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01 | Viaje `en_curso` con `entrada` al corralón a las 17:03; cierre manual sin hora a las 23:00 | `closed_at` = 17:03 y el veredicto es el mismo que el del cierre automático | Integración (PostgreSQL) |
| REQ-01 | Viaje `en_curso` sin ninguna `entrada` posterior a `started_at`; cierre manual sin hora | `closed_at` = hora del cierre (tolerancia de segundos en la prueba) | Integración (PostgreSQL) |
| REQ-01 | Dos entradas al corralón después de la salida | Se usa la última | Integración (PostgreSQL) |
| REQ-02 | `closedAt` explícito distinto de la entrada | Se respeta el explícito | Integración (PostgreSQL) |
| REQ-02 | `closedAt` anterior a `started_at` o futuro | `400 VALIDATION_ERROR` con `fields.closedAt` | Test negativo |
| REQ-03 | Mismo escenario cerrado por el automático y a mano sin hora | Mismo `closed_at` y mismo veredicto | Integración (PostgreSQL) |
| REQ-04 | Cuerpo, respuesta y bitácora | Sin cambios; `trip_closed` conserva autor, motivo y su marca de tiempo | Revisión del diff + pruebas existentes |

Verify: un viaje que vuelve a las 17:03 y se cierra a mano a las 23:00 sin indicar hora queda juzgado igual que si lo hubiera cerrado el sistema a las 17:03, y uno que nunca volvió sigue cerrando con la hora del cierre.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo-retrospective.md`, hallazgo H-28, decisión 28-A del 2026-12-14
- code — `packages/telemetry/src/closing.ts` (`closeTrip`, `closeTripManually`), `packages/telemetry/src/verdict.ts` (celdas de 10 min)
- code — `apps/api/src/dispatch/trip-routes.ts` (`POST /api/v1/dispatch/trips/:id/close`)

## Notes

- Decisión del dueño del 2026-12-14 (H-28, opción A): la hora por defecto del cierre manual es la del regreso evidenciado; la explícita manda.
- La hora del evento de despacho (`trip_closed`) sigue siendo la del acto: el autor del cierre y el momento en que lo hizo no se pierden.
- Cierre por el operador desde la app del conductor: idea del dueño del 2026-12-14, anotada como pregunta abierta de E03, fuera de esta historia.

- Decision: 2026-12-14 — cerrado en `done` sobre `5ec7944`. Verificación propia: `loadLatestCorralonReturn` dentro de `closeTrip` solo para cierre manual sin `closedAt` (última `entrada` con `origin_time > started_at` y `<= now`, o `now`); el diff fuera de `closing.ts` son comentarios actualizados en esquema, ruta, web y despacho, sin cambio de contrato; `@geokontrol/telemetry` 194/194, `@geokontrol/worker` 60/60 y `@geokontrol/api` 302/302 a las 18:5x, con la comparación de veredicto contra el cierre automático en verde. Sin diferidos nuevos.
