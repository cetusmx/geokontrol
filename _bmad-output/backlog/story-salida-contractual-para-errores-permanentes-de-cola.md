---
type: story
title: "Salida contractual para errores permanentes de la cola"
refined: false
hitl: false
risk: medium
okrs: []
invariants: [INV-14]
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml"
  - "docs/decisions/adr-cola-offline-movil-y-descarte-por-instruccion.md"
  - "packages/core/src/errors.ts"
  - "apps/api/src/mobile/sync.ts"
  - "apps/api/src/mobile/close-signals.ts"
  - "apps/api/src/mobile/discards.ts"
  - "apps/api/src/deliveries/events.ts"
  - "apps/mobile/src/logic/sync.ts"
  - "apps/mobile/src/logic/closeSignal.ts"
  - "apps/mobile/src/storage/localDb.ts"
after: []
---

# Salida contractual para errores permanentes de la cola

## Description

Define con producto y arquitectura una salida auditable para elementos de la cola móvil con error permanente -reloj futuro en cierre sugerido, conflicto de ítem u payload local inválido, incluidos los eventos encolados de S2- sin descarte silencioso y conservando `E03-REQ-17`. Hoy el elemento queda en cola y solo ofrece `Reintentar` con el mismo identificador y hora.

## Requirements

- **REQ-01 - Errores permanentes identificados:** El contrato shall clasificar `CLOSE_SIGNAL_TIME_IN_FUTURE`, `SYNC_ITEM_ID_CONFLICT` y payload local inválido como errores permanentes de cola.
- **REQ-02 - Sin descarte silencioso:** La app shall conservar todo elemento con error permanente hasta una instrucción explícita y auditable.
- **REQ-03 - Salida contractual:** El contrato shall definir una instrucción de descarte, reemplazo o corrección segura para cada error permanente.
- **REQ-04 - Trazabilidad del descarte:** El sistema shall registrar autor, hora, motivo e identificador del elemento descartado o reemplazado.
- **REQ-05 - Reintento de transitorios:** IF un elemento falla por causa transitoria, THEN la app shall conservar el reintento existente sin ofrecer descarte.
- **REQ-06 - Prohibición de descarte silencioso:** La salida shall conservar `E03-REQ-17` sin descartar automáticamente ningún elemento pendiente.
- **REQ-07 - Errores permanentes de eventos:** La salida shall cubrir también los errores permanentes de eventos de entrega encolados de S2.
- **REQ-08 - Pruebas de la salida:** Las pruebas shall cubrir cada error permanente, el descarte o reemplazo auditable y el reintento de un error transitorio.

## Invariants & Boundaries

- Binding invariants: `INV-14` (cola offline) y `E03-REQ-17` (prohibición de descarte silencioso).
- Must not change: el descarte explícito del supervisor con autor, hora y cantidad ni la deduplicación por UUIDv7.
- Must not change: la regla de que la señal de cierre sugerido no cierra el viaje.
- Fuera de este ticket: la política de fotos huérfanas de mostrador y las decisiones de compuerta de cierre sugerido.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02, REQ-03, REQ-04 | Cierre sugerido con reloj futuro, conflicto de ítem o payload local inválido | El elemento permanece en cola hasta una instrucción explícita; la instrucción registra autor, hora, motivo e identificador y la app muestra el estado resultante | Test de contrato + Integración API + Test móvil |
| REQ-05, REQ-06 | Error transitorio de red en un elemento encolado | La app conserva el reintento sin ofrecer descarte y no descarta nada automáticamente | Test móvil + revisión de contrato |
| REQ-07, REQ-08 | Evento de entrega encolado con error permanente | La salida definida aplica también al evento y las pruebas cubren los casos permanentes y transitorios | Test API + Test móvil |

Verify: todo error permanente de la cola tiene una salida contractual auditable sin descarte silencioso y los errores transitorios siguen reintentándose.

## References

- source - `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md`, acción 3 (H-15)
- contract - `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml`, descarte y cola móvil
- decision - `docs/decisions/adr-cola-offline-movil-y-descarte-por-instruccion.md`, `AD-85` y `AD-86`
- evidence - `_bmad-output/initiative-geokontrol/deferred-work.md`, entradas de E03-S2 y E03-S5 sobre errores permanentes

## Notes

- Owner: Sofía/arquitecto, con soporte de desarrollo móvil y API.
- Open question: ¿la salida es descarte explícito del supervisor, reemplazo con nuevo UUIDv7, corrección de reloj o una combinación según el error? La decide producto con arquitectura antes de refinar.
- Open question: ¿los eventos permanentes de S2 comparten la misma instrucción que la señal de cierre o requieren un contrato propio?
