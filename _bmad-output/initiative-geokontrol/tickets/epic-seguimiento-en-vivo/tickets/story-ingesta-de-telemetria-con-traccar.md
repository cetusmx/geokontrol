---
id: 1
type: story
title: "Ingesta de telemetría con Traccar"
parent: epic-seguimiento-en-vivo
covers: [E05-REQ-01, E05-REQ-02, E05-REQ-03, E05-REQ-04, E05-REQ-05, E05-REQ-06, E05-REQ-07, E05-REQ-08, E05-REQ-09, E05-REQ-10, E05-REQ-11, E05-REQ-12, E05-REQ-13, E05-REQ-14, E05-REQ-15]
okrs: []
invariants: [INV-1, INV-2, INV-6, INV-15, INV-17, INV-20]
context: [_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md, _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml, _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml, _bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md]
after: [epic-agrupacion-y-asignacion, epic-catalogos-operativos]
refined: true
hitl: true
risk: high
---

# Ingesta de telemetría con Traccar

## Description

Abre la épica con el camino más riesgoso: el equipo reporta a Traccar, Traccar reenvía a Geokontrol y el normalizador compartido guarda el punto con su fuente y su hora, resuelve la unidad por IMEI y deja en cuarentena visible lo que no resuelve. El supervisor estrena la pantalla que hoy no existe para saber si el puente entrega.

## Requirements

- **E05-REQ-01 — Una sola escritura:** WHEN llega un punto de telemetría, el sistema shall escribirlo por el normalizador compartido, venga del push o del barrido.
- **E05-REQ-02 — Identidad por IMEI:** WHEN llega un sobre de Traccar, el sistema shall identificar el equipo por `device.uniqueId` y descartar sus identificadores internos.
- **E05-REQ-03 — Unidad resuelta:** WHEN el IMEI pertenece a un equipo activo con unidad asignada, el sistema shall asociar el punto a esa unidad.
- **E05-REQ-04 — Equipo sin unidad:** IF el IMEI no resuelve a una unidad, THEN el sistema shall guardar el punto en cuarentena con razón `imei_sin_unidad`.
- **E05-REQ-05 — Sobre ilegible:** IF el sobre no se puede mapear, THEN el sistema shall guardarlo crudo en cuarentena con razón `payload_invalido`.
- **E05-REQ-06 — Confirmación del push:** WHEN la transacción del push se confirma, el sistema shall responder `200` con los aceptados, los duplicados y los puestos en cuarentena.
- **E05-REQ-07 — Idempotencia:** WHEN llega un punto que ya está almacenado, el sistema shall descartarlo sin duplicar la fila.
- **E05-REQ-08 — Fuente y hora:** WHEN el sistema guarda un punto, el sistema shall registrar la fuente que lo produjo y su hora de origen.
- **E05-REQ-09 — Velocidad en km/h:** WHEN la posición llega en nudos, el sistema shall guardar su velocidad en kilómetros por hora.
- **E05-REQ-10 — Punto no válido:** IF la posición no trae fix o el teléfono supera cien metros de precisión, THEN el sistema shall guardarla como evidencia marcada no válida.
- **E05-REQ-11 — Barrido de respaldo:** WHEN pasan cinco minutos, el sistema shall barrer Traccar desde diez minutos antes del cursor de cada equipo.
- **E05-REQ-12 — Cursor tras confirmar:** IF la corrida del barrido falla, THEN el sistema shall no avanzar el cursor del equipo afectado.
- **E05-REQ-13 — Estado de ingesta:** WHEN el supervisor abre el estado de ingesta, el sistema shall mostrar la última corrida, los equipos y la cuarentena del día.
- **E05-REQ-14 — Particiones al día:** WHEN el worker arranca y una vez al día, el sistema shall crear las particiones de telemetría del mes en curso y del siguiente.
- **E05-REQ-15 — Costura interna cerrada:** WHEN el proxy recibe una petición a `/api/v1/internal/*`, el sistema shall responder `404` sin reenviarla.

## Invariants & Boundaries

- Binding invariants: `INV-1` (fuente declarada), `INV-2` (hora por fuente), `INV-6` (puntos atrasados sin ruido), `INV-15` (aislamiento por empresa), `INV-17` (punto inmutable), `INV-20` (retención mínima de tres años).
- Must not change: el contrato interno de arranque por unidad de E02 ni los tipos, enums y errores del despacho; el sobre de errores y el plugin de autenticación de E01; `delivery_alert_minutes = 20` sigue siendo de E02.
- Must not change: la llave de contenido incluye `source`, así que un punto del teléfono y uno del localizador en el mismo segundo no colisionan; la deduplicación entre fuentes es de lectura y llega con `AD-31`.
- Must not change: ningún punto se borra ni se edita; el desprendimiento de una partición vencida no es `DELETE`.
- Esta historia hace una parte una persona: configurar el reenvío JSON en el panel de Traccar por túnel y correr la prueba de humo de la hoja de instalación con un FMC130 real. La captura de ese primer reenvío se congela como fixture de prueba.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E05-REQ-01 | Un punto por el push y otro por el barrido | Ambos entran por la misma función y quedan con la misma forma | Test unitario del normalizador |
| E05-REQ-02 | Sobre de Traccar con `position.id` y `deviceId` | Se guardan la identidad `uniqueId` y ninguno de los dos identificadores internos | Test unitario |
| E05-REQ-03 | IMEI de equipo activo con unidad | El punto queda con la `unit_id` de esa unidad | Test API + DB |
| E05-REQ-04 | IMEI de equipo sin unidad | Fila en `telemetry_quarantine` con `imei_sin_unidad` y el push responde `200` con `quarantined: 1` | Integración (PostgreSQL) |
| E05-REQ-05 | Payload que no mapea | Se guarda crudo con `payload_invalido` y aparece en el estado de ingesta; el push responde `200` | Integración (PostgreSQL) |
| E05-REQ-06 | Lote con uno nuevo, uno repetido y uno en cuarentena | `200` con `accepted: 1`, `duplicated: 1`, `quarantined: 1` | Test API |
| E05-REQ-07 | El mismo sobre dos veces | Una sola fila; el segundo responde como duplicado | Integración (PostgreSQL) |
| E05-REQ-08 | Punto del teléfono y punto del localizador | Cada fila con su `source` y su `origin_time` distinto de `received_at` | Test API + DB |
| E05-REQ-09 | Posición con `speed: 24.7` nudos | Se guarda 45,74 km/h | Test unitario |
| E05-REQ-10 | Posición sin fix y punto del teléfono con 800 m de precisión | Fila guardada con `valid = false` | Test API + DB |
| E05-REQ-11 | Corrida del barrido con cursor previo | Pide desde el cursor menos diez minutos | Test unitario del barrido |
| E05-REQ-12 | Traccar responde error en la corrida | `ingest_runs.error` queda escrito y el cursor no avanza | Test unitario + integración |
| E05-REQ-13 | Estado de ingesta tras una corrida | Última corrida, equipos con su marca, cuarentena de 24 h y `corralonConfigured` | Test API |
| E05-REQ-14 | Worker arranca en un mes sin partición siguiente | Crea las dos particiones del mes y del siguiente | Integración (PostgreSQL) |
| INV-17, INV-20 | `PUT`/`DELETE` sobre un punto y `DELETE` de cuarentena | Excepción de la base; ninguna fila cambia | Integración (PostgreSQL) |
| INV-17, INV-20 | Inspección de `telemetry_points` | Particionada por mes con llave `(id, origin_time)` y disparador que rechaza edición | Integración (PostgreSQL) |
| INV-15 | Inspección del esquema | Ninguna tabla de telemetría con columna de empresa | Test de esquema |
| E05-REQ-06 | Push sin `X-Internal-Token` | `401 UNAUTHORIZED` | Test negativo |
| E05-REQ-15 | Petición a `/api/v1/internal/telemetry/positions` por el proxy | `404` y nunca llega al proceso de la API | Prueba de humo con el `Caddyfile` |

Verify: Un sobre de Traccar del FMC130 aparece en la jornada de la unidad correcta con hora de origen UTC, el mismo reenvío repetido no duplica la fila, un IMEI sin unidad queda en cuarentena visible con el push en 200, y un payload que no mapea se guarda crudo y se ve en el estado de ingesta.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo.md, section Requirements (E05-REQ-01..15)
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md#story-seam-contracts (ingesta y puente de protocolo)
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md#invariants-and-decisions (AD-29, AD-30, AD-40, AD-41)
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md#data-schema-and-migrations (devices, telemetry_points, cuarentena, cursor y corridas)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml, grupos ingesta, automation y tables_created_by_this_epic
- schema — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml, group tables_created_by_this_epic: devices, telemetry_points, telemetry_quarantine, ingest_cursors e ingest_runs
- checklist — _bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md, section Puerta entre fases

## Notes

- Decision: 2026-12-11 — el barrido corre en `apps/worker` bajo `pg_try_advisory_lock` cada cinco minutos y comparte el normalizador con el push; no se agrega cola ni biblioteca de planificación (AD-30).
- Decision: 2026-12-11 — un equipo sin unidad y un payload ilegible responden `200` con la cuarentena contada, nunca un 4xx: un error del push haría que Traccar reintentara para siempre (D-6).
- Assumption: la versión de Traccar se fija a mano al desplegar y el mapeo del sobre se verifica contra esa versión antes de construir; el fixture del primer reenvío real se captura en la puerta Fase 1 de E07.
- Decision: 2026-12-12 — cerrada en `done` por el dueño con el fixture de ingesta todavía sintético. Verificación de esta corrida: `@geokontrol/telemetry` 45/45, `@geokontrol/worker` 15/15 y `@geokontrol/api` 135/136 contra PostgreSQL 18 desechable, con el único rojo en la prueba de E02 que depende de la hora (falla antes de ~12:20 locales) y es ajena a esta historia. Fijar `TRACCAR_VERSION`, configurar el reenvío JSON por túnel y sustituir `packages/telemetry/test/fixtures/traccar-forwarded-position.json` por la captura real pasan a la puerta Fase 1 de E07 y quedan registrados en `deferred-work.md`.
