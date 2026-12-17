---
type: story
title: "Endurecer la reconciliación de combustible frente a timeout y solapamiento"
refined: true
hitl: false
risk: medium
okrs: []
invariants: []
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml"
  - "docs/decisions/adr-reconciliacion-combustible-single-flight-y-presupuesto.md"
  - "apps/api/src/fuel/routes.ts"
  - "apps/api/src/fuel/reconciliation-batch.ts"
  - "apps/api/src/fuel/reconciliation-read.ts"
  - "apps/api/src/fuel/reconciliation-write.ts"
  - "apps/api/src/fuel/reconciliation-freeze.ts"
  - "apps/api/src/fuel/load-write.ts"
  - "apps/worker/src/fuel-reconcile-client.ts"
  - "apps/worker/src/jobs/fuel-reconcile.ts"
after: []
---

# Endurecer la reconciliación de combustible frente a timeout y solapamiento

## Description

Aplica AD-56: autoridad single-flight en el servidor con un advisory lock de sesión de PostgreSQL y presupuestos acotados para la invocación interna y el recálculo síncrono de captura/corrección, sin crear un trabajo asíncrono nuevo ni cambiar los contratos públicos.

## Requirements

- **REQ-01 — Autoridad single-flight:** El endpoint interno y el recálculo síncrono shall tomar el advisory lock de sesión `FUEL_RECONCILE_SERVER_LOCK_KEY` (20261220) en una conexión dedicada de `apps/api`.
- **REQ-02 — Lock ocupado:** IF el lock del servidor está ocupado, THEN `POST /api/v1/internal/fuel/reconcile` shall responder `200` con contadores en cero sin tocar cola ni congelar.
- **REQ-03 — Presupuesto interno:** La invocación interna shall respetar `FUEL_RECONCILE_RUN_BUDGET_MS = 6000` antes de cada tramo y de cada hueco OSRM.
- **REQ-04 — Tramo abandonado sin escritura:** IF vence el presupuesto durante un tramo, THEN la API shall abandonarlo sin escribir piezas ni comparación y conservar sus solicitudes.
- **REQ-05 — Congelamiento con presupuesto agotado:** El congelamiento shall ejecutarse aunque se agote el presupuesto y considerar pendientes solo las solicitudes no dead-letter.
- **REQ-06 — Segmentos explícitos restantes:** Los `segmentIds` explícitos no procesados shall encolarse con `reason = 'reintento_osrm'` y `attempts = 0`.
- **REQ-07 — Presupuesto síncrono:** La captura y corrección shall intentar el recálculo con el lock del servidor y presupuesto `FUEL_SYNC_RECALC_BUDGET_MS = 2000`.
- **REQ-08 — Recálculo síncrono diferido:** IF el lock está ocupado o vence el presupuesto, THEN la solicitud shall quedar en cola como `carga` o `correccion` con `attempts = 0`.
- **REQ-09 — Respuesta pública intacta:** La respuesta `FuelLoadDetail` y el contrato de cargas shall conservarse sin cambios aunque el recálculo quede encolado.
- **REQ-10 — Costura interna intacta:** `ReconcileFuelRequest`, `ReconcileFuelResponse`, `X-Internal-Token`, `includeFreeze`, conteos y errores shall conservarse sin cambios.
- **REQ-11 — Aislamiento de procesos:** El aislamiento shall mantenerse: OSRM solo en `apps/api` y el worker usando la costura HTTP con token, sin estado en memoria.
- **REQ-12 — Pruebas:** Las pruebas con OSRM lento y dos ciclos concurrentes shall demostrar single-flight, presupuestos y cola conservada.

## Invariants & Boundaries

- Binding invariants: `INV-9`, `INV-11`, `AD-49`, `AD-50` y `AD-56`.
- Must not change: OSRM solo en `apps/api`; nada de estado en memoria (`AD-11`); el lock local del worker sigue como atajo, la autoridad es el lock de sesión del servidor.
- Must not change: el contrato público de cargas/tramos, la costura `start-by-unit` de E02, las reglas de veredicto de E05 ni la ventana de reconciliación.
- Must not change: los presupuestos se comprueban antes de cada tramo y de cada hueco OSRM, usando `min(OSRM_TIMEOUT_MS, restante)` cuando aplica.
- Fuera de este ticket: la migración y política de caché/dead-letter (AD-57) y el endurecimiento de `overview`/detalle (AD-58).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02, REQ-12 | OSRM lento y dos ciclos concurrentes de `fuel-reconcile`, con corte del cliente | Solo un ciclo toma el lock y actúa; el segundo recibe `200` con contadores en cero sin modificar cola ni congelar; no hay lotes solapados | Test unitario worker + Integración (PostgreSQL) con OSRM falso lento |
| REQ-03, REQ-04, REQ-05, REQ-06 | Lote lento que agota `FUEL_RECONCILE_RUN_BUDGET_MS = 6000`; `segmentIds` explícitos sin procesar | El tramo en curso se abandona sin piezas ni comparación; las solicitudes pendientes permanecen en cola; los `segmentIds` restantes se encolan con `reintento_osrm` y `attempts = 0`; el congelamiento elegible corre igual | Integración (PostgreSQL) con OSRM falso |
| REQ-07, REQ-08, REQ-09, REQ-10 | Captura o corrección con OSRM lento y con lock ocupado | La respuesta conserva `FuelLoadDetail` dentro del presupuesto de 2000 ms; si no hay lock o vence el presupuesto, queda solicitud `carga`/`correccion` con `attempts = 0`; sin comparación parcial; costura interna con mismos campos, conteos y errores | Integración (PostgreSQL) con OSRM falso + Test API |
| REQ-11 | Revisión de imports y worker | OSRM solo se invoca en `apps/api`; el worker solo llama la costura HTTP con `X-Internal-Token`; no hay estado en memoria | Revisión + tests del worker |

Verify: dos ciclos de reconciliación no se solapan gracias al lock de sesión del servidor, lo no procesado queda en cola y captura/corrección responde dentro de 2000 ms sin cambiar contratos.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md`, acciones 7 y 9 (H-12, H-14)
- architecture — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md`, `AD-49`, `AD-50`, `AD-56`
- contract — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml` v1.2.0, costura interna, `automation` y constantes `fuel_reconcile_run_budget_ms`, `fuel_sync_recalc_budget_ms`, `fuel_reconcile_server_lock_key`
- decision — `docs/decisions/adr-reconciliacion-combustible-single-flight-y-presupuesto.md`

## Notes

- Decision: 2026-12-16 — AD-56 aprobada y documentada por arquitectura (Winston): single-flight con advisory lock de sesión del servidor y presupuestos 6000 ms/2000 ms, sin trabajo asíncrono ni lease/heartbeat y sin migración; este ticket queda `refined: true`.
- El texto de la porción de hueco partido en la UI ya quedó entregado en el ticket de diferidos de UI.
- Decision: 2026-12-16 - cerrado en `done`. Verificación de esta corrida sobre `5779d34` (21:07–21:13 locales): `pnpm -r typecheck` limpio, worker 69/69 (6 archivos) y suite completa de API 366/366 (26 archivos) contra PostgreSQL 18 desechable en el puerto 55432. Se revisaron el lock de sesión del servidor, los presupuestos 6000/2000 ms con reloj monótono, el abandono sin escritura, la cola conservada, `reintento_osrm` para `segmentIds` restantes, el congelamiento aun con presupuesto agotado y las pruebas de concurrencia/OSRM lento; los parches de la revisión quedaron en `5779d34`, sin diferidos nuevos y con `deferred-work.md` actualizado.
