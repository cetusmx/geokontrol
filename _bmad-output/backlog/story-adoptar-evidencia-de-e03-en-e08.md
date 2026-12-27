---
type: story
title: "Adoptar la evidencia de E03 en E08 (E08-REQ-26)"
refined: true
hitl: false
risk: medium
okrs: [OKR-1]
invariants: [INV-8, INV-15]
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/epic-planeado-contra-real.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/prd-epic-planeado-contra-real/prd-epic-planeado-contra-real.md"
  - "infra/migrations/202612260002_delivery_evidence.sql"
  - "packages/core/src/mobile.ts"
  - "apps/api/src/analysis/builder.ts"
  - "apps/api/test/integration/e08-analysis-trace-fixture.test.ts"
after: []
---

# Adoptar la evidencia de E03 en E08 (E08-REQ-26)

## Description

Adopta de forma aditiva en E08 la evidencia de entrega de E03: `loadStops` lee `delivery_event_analysis_v` o `DeliveryEventForAnalysis` para llenar `{ occurredAt, channel, evidence }` y `evidenceReference` cuando existe evento, sin marcar incompleto el detalle por ausencia y sin tocar la compuerta FMC130/E07.

## Requirements

- **REQ-01 - Lectura de evidencia:** `loadStops` de E08 shall leer `delivery_event_analysis_v` o `DeliveryEventForAnalysis` cuando exista un evento de E03.
- **REQ-02 - Datos del evento:** El detalle por pedido de E08 shall exponer `occurredAt`, `channel` y `evidence` del evento de entrega.
- **REQ-03 - Referencia de evidencia:** El detalle por pedido de E08 shall exponer `evidenceReference` cuando corresponda.
- **REQ-04 - Ausencia no marca incompleto:** IF no existe evento de E03, THEN E08 shall mantener válido el detalle con el arribo de E05 sin marcarlo incompleto.
- **REQ-05 - Contrato de E08 actualizado:** El contrato de E08 shall documentar la adopción aditiva de la evidencia de E03 y su referencia.
- **REQ-06 - Compuerta FMC130 intacta:** La compuerta FMC130/E07 y la captura real de traza shall permanecer sin cambios.
- **REQ-07 - Pruebas de los tres casos:** Las pruebas de E08 shall cubrir evento de campo, evento de mostrador y ausencia de evento de E03.

## Invariants & Boundaries

- Binding invariants: `INV-8` (evidencia con canal) e `INV-15` (aislamiento por empresa).
- Must not change: la compuerta FMC130/E08, la captura real de traza de E07 ni el alcance de E03.
- Must not change: las reglas de arribo de geocerca de E05 ni el veredicto de continuidad.
- Fuera de este ticket: el endurecimiento general de E08 y la medición mensual de `KR-1.2` en E06.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02, REQ-03 | Viaje con evento de entrega de campo y otro de mostrador | El detalle por pedido muestra `occurredAt`, `channel`, `evidence` y `evidenceReference` correctos | Integración (PostgreSQL) + Test API |
| REQ-04 | Viaje sin evento de entrega de E03 con arribo de E05 | El detalle por pedido sigue válido y no se marca incompleto por ausencia | Test API + Integración (PostgreSQL) |
| REQ-05, REQ-06, REQ-07 | Contrato de E08 y suite de análisis | Contrato actualizado con la adopción aditiva, compuerta FMC130 intacta y pruebas de los tres casos en verde | Revisión de contrato + Suite E08 |

Verify: un viaje con evidencia de E03 muestra el evento y su referencia en E08, uno sin evidencia sigue válido y la compuerta FMC130/E07 permanece sin cambios.

## References

- source - `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md`, acción 6 (H-07)
- contract - `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml`, `changes_required.e08`
- prd - `_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/prd-epic-planeado-contra-real/prd-epic-planeado-contra-real.md`, `E08-REQ-26`
- evidence - `_bmad-output/initiative-geokontrol/deferred-work.md`, entrada de E03-S4 sobre adopción aditiva en E08
- status - 2026-12-25: E03 quedó en done con contrato v1.1.0 y la vista `delivery_event_analysis_v` existe; E02 actualizó su contrato a v1.1.0. Este ticket sigue siendo la ruta positiva de E08-REQ-26 y no cambia el contrato de E08 hasta que se decida.

## Notes

- Owner: Sofía/arquitecto E08.
- Se aborda cuando se endurezca E08; no tocar la compuerta FMC130/E07 ni la captura real de traza.
- `evidenceReference` usa la referencia `firma:<id>|foto:<id>` ya expuesta por E03; la ausencia de evento no convierte en incompleto el detalle.
- Decision: 2026-12-26 - construido en `built` (no `done`) sobre `e5513fc49620b2491f605b9a95704f7fcb26bea3`. `loadStops` lee en solo lectura `delivery_event_analysis_v` acotado al viaje y sus pedidos, mapea `DeliveryEventForAnalysis`/`toAnalysisDeliveryEvent` y expone `orders[].deliveryEvent` `{ occurredAt corregido, channel, evidence }` y el campo hermano `orders[].evidenceReference` (`firma:<id>|foto:<id>|null`); sin evento no agrega motivos ni cambia `complete`/`comparable`/veredicto/arribo E05 y los resúmenes antiguos sin el campo parsean a `null`. Contrato E08 v1.1.0 actualizado; sin migración nueva (vista en `202612260002_delivery_evidence.sql`); compuerta FMC130/E08 y suite condicional del fixture real de E07 intactas. Verificación (America/Mexico_City): typecheck 19:18:44–19:19:17, build 19:19:17–19:20:11, core 68/68, analysis 19/19, telemetry 205/205, fuel 18/18, worker 117/117, mobile 60/60, web 343/343 y API 551 passed + 1 skipped (552) con PostgreSQL 18 desechable NUEVO en puerto 55432 y ciclo de 40 migraciones (19:08:42–19:15:08). Diferido actualizado en `deferred-work.md`; los diferidos nuevos de la revisión se registran abajo.
- Revisión `bmad-review` 2026-12-26 (adversarial, edge-case-hunter, verification-gap) con parches críticos: `analysis_calculator_version` 2 para backfill; resumen congelado legado no se reescribe por defaults de `evidenceReference`; `AnalysisDeliveryEvent` estricto y `evidenceReference` coherente; lectura de vista filtrada por viaje/pedidos, determinista y tolerante a filas inválidas; precisión de `occurred_at` en contrato. Diferido en `deferred-work.md` el reencolado automático al insertar `delivery_events` (requiere migración/E03 fuera de alcance). Re-verificado: typecheck, build, core 68/68, analysis 19/19, web 343/343 y API 551 passed + 1 skipped contra PostgreSQL 18 desechable NUEVO en 55432 con ciclo de 40 migraciones.
- Decision: 2026-12-26 - cerrado en `done` sobre `2331008`. Verificación de esta corrida (19:53–20:03 locales): `pnpm -r typecheck` limpio, `pnpm build` OK, suites unitarias verdes (`core` 68/68, `telemetry` 205/205, `analysis` 19/19, `fuel` 18/18, `worker` 117/117, `mobile` 60/60, web 343/343 — la corrida web paralela tuvo dos fallos transitorios conocidos y la corrida web completa aislada pasó 343/343) y suite completa de API 551/551 (+ 1 suite condicional omitida del fixture real E08) contra PostgreSQL 18 desechable NUEVO en el puerto 55432 con ciclo de 40 migraciones. Se revisaron lectura en solo lectura de `delivery_event_analysis_v` acotada por viaje y pedidos, mapeo `DeliveryEventForAnalysis`/`toAnalysisDeliveryEvent`, `orders[].deliveryEvent` exacto `{ occurredAt corregido, channel, evidence }` y campo hermano `orders[].evidenceReference` (`firma:<id>|foto:<id>|null`), ausencia sin motivo/incompletitud y arribo E05 intacto, compatibilidad con resúmenes antiguos, congelamiento legado sin reescritura, versionado de calculadora 2/backfill y validación estricta/coherente. Contrato E08 v1.1.0 actualizado; compuerta FMC130/E08 y suite condicional del fixture real de E07 intactas; sin migración nueva ni edición de aplicadas. Diferido de reencolado automático al insertar `delivery_events` registrado en `deferred-work.md`.
