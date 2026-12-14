---
title: 'Reconciliar el contrato del seguimiento con lo entregado'
type: chore
ticket: 'story-reconciliar-contrato-del-seguimiento'
created: '2026-12-14'
status: built
baseline_revision: '2ce7409b8285a12e54f2d2be65a880b91e9b2f70'
route: oneshot
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: []
review_loop_iteration: 0
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo.md"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06, REQ-07

**Problem:** El `contract.yaml` de E05 y el de E02 no describen lo que el código ya entrega: migraciones, exclusión, autenticación del push y `session_peek`, escritor de `trip_live`, rutas de administración del corralón y un código muerto; y en E02 faltan `SHIPMENT_CHANGED`, `crew-availability` y el `400` del cursor.

**Approach:** Declarar lo que existe y retirar lo que no se usa en ambos contratos y en el diseño de E05, sin cambiar comportamiento; el único cambio de código es retirar la constante muerta `CORRALON_NOT_CONFIGURED`.

</frozen-after-approval>

## Implementation Notes

Ruta oneshot: el único cambio de código es retirar una constante sin usos; el resto son documentos de contrato y diseño que se reconcilian con el código existente sin inventar comportamiento.

- Cambios realizados: contratos de E05 y E02, diseño técnico de E05, nota de migraciones de la épica, corrección de «cinco» a «seis» en la retrospectiva y retiro de `CORRALON_NOT_CONFIGURED` en `packages/core/src/errors.ts`.
- Quedó fuera el predicado de salida del corralón del cierre automático que `deferred-work.md` apunta a este ticket: no forma parte de los requisitos enumerados del ticket y tocarlo exigía contradecir el AC legado de `E05-REQ-51`; se deja anotado para su ticket propio.
- El HTML exportado de la épica (`arch-epic-seguimiento-en-vivo.html`) es un render y queda desactualizado; no se editó a mano.
- Durante la verificación aparecieron cambios concurrentes ajenos a este ticket en `apps/api/src/auth/` y pruebas de sesión; no se tocaron ni se incluyen en el commit de este ticket. La suite de API reportó esas fallas ajenas y el fallo conocido por reloj de `supports E02-S5 trip life cycle` a las 11:00 locales.

## Plan Change Log

## Review Triage Log

- **Escritores de `trip_live` incompletos** — `low`, **patch**: el contrato y `AD-34` ahora registran que el ingestor limpia las métricas al avanzar la parada y que `apps/api` toma `seq` al recalcular; se añadió `coverage_ratio` a la lectura declarada.
- **AC legado de `E05-REQ-51` contradictorio** — `low`, **patch**: se revirtió la ampliación no pedida del cierre automático en contrato y `AD-37`; queda fuera de este ticket.
- **Predicado de salida declarado más estrecho que el código** — `low`, **patch**: desaparece al revertir la ampliación anterior.
- **Rango de `verdictMinCoverage`** — `low`, **patch**: declarado `>= 0.0001 y <= 1`, igual que el esquema y la UI.
- **Exclusión repetida sobre viaje ya excluido** — `low`, **patch**: la nota de `/exclude` y la tabla de cierre distinguen el 200 sin cambio del 409 por congelado.
- **`SHIPMENT_CHANGED` con pedidos cancelados** — `low`, **patch**: las notas de las rutas declaran la forma real (los pedidos cancelados se excluyen de la comprobación) sin cambiar comportamiento.
- **`TripStop.shipmentIds` ausente** — `low`, **patch**: añadido al DTO de E02, conforme al esquema real.
- **Columnas escritas por administración incompletas** — `low`, **patch**: `written_by_e05` detalla campos del corralón y de los seis parámetros además de la auditoría.
- **Limpieza de `unit_geofence_state` en toda edición** — `low`, **patch**: la nota de `PUT /seguimiento/corralon` ya no dice «del corralón movido».
- **`session_peek` limpia la cookie inválida** — `low`, **patch**: la declaración precisa que no desliza ni reescribe con sesión válida y que limpia la cookie inválida.

## Verification

**Commands:**
- Parsear ambos `contract.yaml` como YAML -- expected: sin errores de parseo.
- `git grep` de rutas, códigos y columnas declaradas en el código -- expected: cada ruta/código existe y `CORRALON_NOT_CONFIGURED` tiene cero coincidencias en `apps/`, `packages/` e `infra/`.
- `pnpm --filter @geokontrol/core test` -- expected: verde.
- `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` -- expected: verde salvo el fallo conocido de reloj `supports E02-S5 trip life cycle` antes de ~12:20 locales.

**Manual checks (if no CLI):**
- El diff de código en `apps/` y `packages/` solo retira la línea de `CORRALON_NOT_CONFIGURED` en `packages/core/src/errors.ts`.
- El HTML exportado de la épica no se edita; se anota si queda desactualizado.
