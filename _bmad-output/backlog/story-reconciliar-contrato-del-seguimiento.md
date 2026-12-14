---
type: story
title: "Reconciliar el contrato del seguimiento con lo entregado"
refined: true
hitl: true
risk: medium
okrs: []
invariants: []
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml"
after: []
---

# Reconciliar el contrato del seguimiento con lo entregado

## Description

El `contract.yaml` de E05 y el de E02 describen rutas, migraciones y códigos que el código ya no coincide: cuatro desvíos propios y dos desvíos heredados viven solo en `deferred-work.md`. El contrato debe volver a ser la verdad que lee un constructor, o cada épica siguiente hereda la misma deuda.

## Requirements

- **REQ-01 — Migraciones:** WHEN se lee el contrato, el sistema de documentos shall declarar las diez migraciones de telemetría `202612110001`..`010`, con el veredicto en `010` y no en `005`.
- **REQ-02 — Exclusión:** WHEN se lee el contrato, shall declarar `POST /api/v1/dispatch/trips/:id/exclude` con cuerpo, rol y `TRIP_NOT_EXCLUDABLE`.
- **REQ-03 — Autenticación del push:** WHEN se lee el contrato, shall declarar que el push interno acepta solo `X-Internal-Token` y retirar la oferta de HTTP Basic.
- **REQ-04 — Escritor de `trip_live`:** WHEN se lee el contrato, shall declarar que el ingestor escribe `next_stop_id` y `seq` y que el resto de la fila es del API; `AD-34` se enmienda con la misma frase.
- **REQ-05 — Lectura que no desliza:** WHEN se lee el contrato, shall declarar `session_peek` como modo de autenticación de las lecturas que se sondean y las tres rutas que lo usan.
- **REQ-06 — Código muerto:** IF `CORRALON_NOT_CONFIGURED` sigue sin uso, THEN el contrato y `errors.ts` shall retirarlo; si se conserva, shall existir una ruta que lo lance.
- **REQ-07 — Deuda heredada de E02:** WHEN se lee el contrato de E02, shall declarar `SHIPMENT_CHANGED`, `GET /api/v1/dispatch/crew-availability` y el `400` del cursor del listado.

## Invariants & Boundaries

- Must not change: ningún comportamiento del sistema. Este ticket cambia documentos de contrato, no código de ejecución.
- Must not change: los nombres de DTO, enums y códigos que el código ya usa; se declara lo que existe, no se inventa lo que no.
- Must not change: el contrato de E01 ni el sobre de error.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01 | Comparar el bloque `migrations` con `infra/migrations/` | Las diez rutas existen y el veredicto es `010` | Revisión con `grep` |
| REQ-02 | Comparar el bloque de rutas de cierre con `trip-routes.ts` | La ruta de exclusión y su error aparecen | Revisión cruzada |
| REQ-03, REQ-04, REQ-05 | Leer autenticación y escritores del contrato | Sin Basic, `session_peek` declarado, ingestor nombrado en `trip_live` | Revisión cruzada |
| REQ-06 | Buscar el código en el código fuente | Cero usos → retirado; o una ruta que lo lanza | `grep` en `apps/` y `packages/` |
| REQ-07 | Leer el contrato de E02 | Las tres piezas declaradas | Revisión cruzada |
| Todos | YAML del contrato | `contract.yaml` parsea sin errores | Parseo del archivo |

Verify: cualquier constructor que lea el contrato encuentra las rutas, las migraciones y los códigos que el repositorio realmente tiene, y ninguna ruta real queda sin declarar.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo-retrospective.md`, H-02, H-05, H-23 y acción 2
- contract — `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml`
- contract — `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml`
- debt — `_bmad-output/initiative-geokontrol/deferred-work.md`

## Notes

- Origen: retrospectiva de E05 y seguimiento de las 16 acciones de E09 (acción 15, nunca aterrizada).
- Requiere una persona: el arquitecto decide la redacción de `AD-34` y del contrato de E02; el resto es mecánico.
- Es el tercer ticket de la tanda y debe cerrarse dentro de esta misma entrega, no en la siguiente épica.

- Decision: 2026-12-14 — cerrado en `done` sobre `603b3e7`. Verificación propia: ambos `contract.yaml` parsean como YAML, `git grep` sin `CORRALON_NOT_CONFIGURED` en código, core 23/23 y API 296/297 con el único rojo `supports E02-S5 trip life cycle` (reloj, 11:21). Lo que el ticket dejó fuera —el predicado de salida del cierre automático, que contradecía el AC legado de `E05-REQ-51`— se reconcilió en la misma fecha: trigger del contrato y redacción de `E05-REQ-51` en la épica y en la historia 5.5, con su `Decision:`.
