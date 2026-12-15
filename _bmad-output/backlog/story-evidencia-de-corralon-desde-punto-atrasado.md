---
type: story
title: "El punto atrasado que regresa al corralón deja su evidencia"
refined: true
hitl: false
risk: medium
okrs: [OKR-3]
invariants: [INV-4, INV-6]
context:
  - "packages/telemetry/src/normalize.ts"
  - "packages/telemetry/src/geofences/corralon.ts"
  - "packages/telemetry/src/preference.ts"
  - "apps/worker/src/jobs/pending-close.ts"
after: []
---

# El punto atrasado que regresa al corralón deja su evidencia

## Description

El normalizador evalúa las geocercas solo cuando el punto mueve la posición viva. Un punto atrasado que es el regreso al corralón —porque el localizador estuvo sin señal y Traccar lo entregó en el barrido— entra a la historia pero no escribe la fila `entrada`; sin ella el viaje no cierra solo, la recuperación horaria no lo ve y la noche no cuenta para `KR-3.2`.

## Requirements

- **REQ-01 — Evidencia de entrada desde la historia:** WHEN un punto aceptado que no avanzó la posición viva cae dentro del radio del corralón activo, el sistema shall calcular la permanencia con los puntos preferidos ya guardados de esa unidad —cinco minutos y al menos dos puntos dentro— y, si se completa, shall escribir la fila `entrada` en `geofence_events` con la hora y el `point_id` del punto que la completa, de forma idempotente.
- **REQ-02 — Sin ruido (`INV-6`):** la evaluación del punto atrasado shall no mover la posición viva, no shall consumir `seq`, no shall abrir ni resolver alertas, no shall avanzar la próxima parada y no shall leer ni escribir `unit_geofence_state`, que es estado cronológico.
- **REQ-03 — Fuente preferida:** la permanencia shall contar solo puntos preferidos y válidos con la misma regla de preferencia que usa el ingestor; un punto del teléfono cubierto por un localizador no shall generar evidencia por sí solo.
- **REQ-04 — El cierre se recupera:** WHEN la fila `entrada` existe y el viaje sigue `en_curso` con la compuerta cumplida, la recuperación horaria shall cerrarlo con la hora de esa entrada, como con cualquier otra.
- **REQ-05 — El camino normal no cambia:** la evaluación de geocercas del punto que avanza la posición viva shall quedar igual; la fila `salida` del corralón no entra en esta historia.

## Invariants & Boundaries

- Binding invariants: `INV-4` (el arribo es evidencia, no estado), `INV-6` (puntos atrasados sin ruido).
- Must not change: `nextSeq`, `advanceLivePosition`, `shouldAdvanceLivePosition`, `unit_reporting`, la evaluación de corredor, parada y demora ni la de alertas.
- Must not change: la llave única `(geofence_key, unit_id, event, origin_time)` que da idempotencia ni el esquema.
- Must not change: la ventana de preferencia (±90 s, 50 m) ni la histéresis (5 min, dos puntos).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01 | Lote atrasado de una unidad con puntos preferidos dentro del radio que completan 5 min y 2 puntos | Una fila `entrada` con la hora del punto que completa; reinsertar el mismo lote no duplica | Integración (PostgreSQL) |
| REQ-01 | Punto atrasado aislado dentro del radio sin permanencia | Sin fila `entrada` | Integración (PostgreSQL) |
| REQ-02 | Lote atrasado con el regreso | Posición viva intacta, `last_seq` intacto, cero alertas nuevas, `unit_geofence_state` sin cambios, `next_stop_id` sin cambios | Integración (PostgreSQL) |
| REQ-03 | Punto del teléfono cubierto por un localizador dentro del radio | No genera permanencia ni `entrada` | Test unitario + integración |
| REQ-04 | Viaje `en_curso`, entrada atrasada en la compuerta; corre la recuperación horaria | El viaje cierra con `closed_at` igual a la hora de la entrada y guarda veredicto | Integración (PostgreSQL) |
| REQ-05 | Punto que avanza la posición dentro del corralón | Escribe `entrada` y estado como hoy; suites existentes verdes | Suites de telemetría, worker y API |

Verify: un regreso que llega atrasado deja su `entrada` en `geofence_events` sin tocar la posición viva ni abrir alertas, y el viaje se cierra con la recuperación horaria como si el punto hubiera llegado a tiempo.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo-retrospective.md`, hallazgo H-32, decisión 32-B del 2026-12-14
- code — `packages/telemetry/src/normalize.ts` (rama de puntos que no avanzan), `packages/telemetry/src/geofences/corralon.ts`, `packages/telemetry/src/preference.ts`
- code — `apps/worker/src/jobs/pending-close.ts` (la recuperación que ya lee `geofence_events`)

## Notes

- Decisión del dueño del 2026-12-14 (H-32, opción B): evaluar solo el corralón en el punto atrasado, calcular la permanencia desde la historia y escribir únicamente evidencia.
- No usa `unit_geofence_state` a propósito: un punto fuera de orden corrompería el estado de trabajo; la permanencia se deriva de los puntos.
- Cierra la entrada de `deferred-work.md` «Un punto atrasado que es el regreso no produce la evidencia de entrada al corralón».

- Decision: 2026-12-14 — cerrado en `done` sobre `9980b17`. Verificación propia: `normalize.ts` llama a `recordCorralonEntryFromHistory` solo en la rama válida, no avanzada y no futura; la función deriva la estancia de los puntos preferidos (`classifyPreferred`), no toca `unit_geofence_state`, `seq`, alertas, posición viva ni viaje, y su única escritura es `geofence_events` idempotente; `@geokontrol/telemetry` 200/200, `@geokontrol/worker` 60/60 y `@geokontrol/api` 307/307 en 18 archivos a las 19:27. Diferidos: el doble entrada residual que registró el constructor y la lectura de historia completa de la unidad en cada punto atrasado, anotada por el PO.
