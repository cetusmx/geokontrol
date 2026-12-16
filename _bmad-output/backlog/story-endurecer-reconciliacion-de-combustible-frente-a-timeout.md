---
type: story
title: "Endurecer la reconciliación de combustible frente a timeout y solapamiento"
refined: false
hitl: false
risk: medium
okrs: []
invariants: []
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md"
  - "apps/worker/src/fuel-reconcile-client.ts"
  - "apps/worker/src/jobs/fuel-reconcile.ts"
  - "apps/api/src/fuel/reconciliation.ts"
  - "apps/api/src/fuel/loads.ts"
  - "apps/api/src/fuel/routes.ts"
after: []
---

# Endurecer la reconciliación de combustible frente a timeout y solapamiento

## Description

El cliente del worker corta a los 10 s y libera su advisory lock, pero la API puede seguir procesando hasta 50 tramos con OSRM y escribir; el siguiente ciclo puede solaparse. Además, la captura y corrección esperan el recálculo síncrono con OSRM. Esta historia endurece el ciclo y acota el coste del recálculo.

## Requirements

- **REQ-01 — Sin solapamiento:** `fuel-reconcile` shall impedir que un segundo ciclo ejecute otro lote mientras el primero siga procesando o escribiendo.
- **REQ-02 — Timeout no deja trabajo huérfano:** La API shall acotar o cancelar su trabajo ante timeout y conservar en la cola las solicitudes no procesadas.
- **REQ-03 — Coste síncrono acotado:** El recálculo de captura/corrección shall tener presupuesto acotado o ejecutarse por la cola ante OSRM lento.
- **REQ-04 — Contrato interno y respuestas:** La costura interna shall conservar token, lote, `includeFreeze`, conteos y errores del contrato.
- **REQ-05 — Pruebas:** Las pruebas con OSRM lento y dos ciclos concurrentes shall demostrar ausencia de solapamiento y de bloqueo indefinido.

## Invariants & Boundaries

- Binding invariants: `INV-9`, `INV-11`, `AD-49` y `AD-50`.
- Must not change: OSRM solo en `apps/api`; el worker solo llama la costura HTTP con `X-Internal-Token`; nada de estado en memoria (`AD-11`).
- Must not change: el contrato público de cargas/tramos, las reglas de veredicto de E05 ni la ventana de reconciliación.
- Fuera de este ticket: invalidación de caché OSRM/dead-letter y rendimiento de `overview` (tickets aparte).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02, REQ-05 | OSRM lento y dos ciclos de `fuel-reconcile` simultáneos | Un solo ciclo actúa; el timeout del cliente no deja otro lote solapado ni solicitudes perdidas | Test unitario worker + Integración (PostgreSQL) con OSRM falso lento |
| REQ-03, REQ-05 | Captura o corrección que dispara recálculo con OSRM lento | La petición no queda colgada más allá del presupuesto; si queda en cola, la solicitud de recálculo persiste | Integración (PostgreSQL) con OSRM falso |
| REQ-04 | Costura interna y suites E04 existentes | Mismo contrato interno, conteos y errores; pruebas de reconciliación pasan | Test API + Integración (PostgreSQL) |

Verify: dos ciclos de reconciliación no se solapan aunque el cliente corte por timeout, la cola no pierde pendientes y captura/corrección no queda bloqueada indefinidamente por OSRM.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md`, acciones 7 y 9 (H-12, H-14; pregunta abierta de la retrospectiva)
- architecture — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md`, `AD-49`, `AD-50`
- contract — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml`, costura interna y automation

## Notes

- Open question: ¿`fuel-reconcile` debe pasar a trabajo asíncrono con lease/candado en base o basta acotar el lote y el timeout del cliente, y cuál es el presupuesto de OSRM para captura/corrección? Debe decidirlo dev/arquitecto (Winston) antes de construir; por eso `refined: false`.
- El texto de la porción de hueco partido en la UI va en el ticket de diferidos de UI, no aquí.
