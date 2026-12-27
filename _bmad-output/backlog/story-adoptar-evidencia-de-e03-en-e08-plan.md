---
title: 'Adoptar la evidencia de E03 en E08 (E08-REQ-26)'
type: feature
ticket: 'story-adoptar-evidencia-de-e03-en-e08'
created: '2026-12-26'
status: built
baseline_revision: 'e5513fc49620b2491f605b9a95704f7fcb26bea3'
route: full
route_source: auto
risk: medium
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - '_bmad-output/backlog/story-adoptar-evidencia-de-e03-en-e08.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml'
  - '_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/contract.yaml'
  - '_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/prd-epic-planeado-contra-real/prd-epic-planeado-contra-real.md'
  - '_bmad-output/initiative-geokontrol/deferred-work.md'
  - 'infra/migrations/202612260002_delivery_evidence.sql'
  - 'packages/core/src/analysis.ts'
  - 'packages/core/src/mobile.ts'
  - 'packages/analysis/src/stops.ts'
  - 'apps/api/src/analysis/builder.ts'
  - 'apps/api/src/analysis/detail.ts'
  - 'apps/api/src/analysis/shared.ts'
  - 'apps/api/test/integration/e08-analysis-s1.test.ts'
  - 'apps/api/test/integration/e08-analysis-trace-fixture.test.ts'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06, REQ-07; OKR-1; INV-8, INV-15

**Problem:** E08 sigue escribiendo `deliveryEvent = null` aunque E03 v1.3.0 ya expone `delivery_event_analysis_v`; la ruta positiva de E08-REQ-26 y la referencia de evidencia aditiva no llegan al detalle por pedido.

**Approach:** Leer en solo lectura la vista acotada al viaje y sus pedidos, mapear `DeliveryEventForAnalysis`/`toAnalysisDeliveryEvent`, exponer `orders[].evidenceReference` como campo hermano (`firma:<id>|foto:<id>|null`), mantener ausencia sin incompletitud y actualizar el contrato de E08 a v1.1.0 con pruebas de campo, mostrador, ausencia y congelamiento.

## Boundaries & Constraints

**Always:** `INV-8` (evidencia con canal) e `INV-15` (aislamiento por despliegue). `deliveryEvent` conserva exactamente `{ occurredAt, channel, evidence } | null`; `evidenceReference` es campo hermano. `occurredAt` sale de `occurred_at` corregido de la vista; nunca columnas crudas de reloj. Sin evento no hay motivos ni cambios en `complete`, `comparable`, `veredicto` ni arribo E05 (E08-REQ-27). Compatibilidad de lectura con resúmenes antiguos sin `evidenceReference`. El congelamiento por componentes no se reescribe por la llegada del evento.

**Never:** No tocar la compuerta FMC130/E08 ni la captura real de traza E07 (`e08-analysis-trace-fixture.test.ts`, runbook, hoja de instalación, fixtures); no fabricar traza ni cerrar E07-S4/E08/E08-S1. No cambiar alcance ni código de E03/E05/E04/E06/E07/E09 ni backend de entrega/API móvil/web salvo mínimo necesario. No editar migraciones aplicadas ni añadir migración. No cerrar ticket/plan en `done`.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|---------------|---------------------------|----------------|
| REQ-01, REQ-02 | CAMPO | Pedido con `delivery_events.channel='campo'`, firma y `occurred_at` corregido | `deliveryEvent={occurredAt corregido, channel:'campo', evidence:'firma'}`, `evidenceReference='firma:<signatureId>'` | Sin claves extra en `deliveryEvent` |
| REQ-01, REQ-02, REQ-03 | MOSTRADOR | Pedido con `channel='mostrador'`, foto y `occurred_at=received_at` | `deliveryEvent={occurredAt, channel:'mostrador', evidence:'foto_documento'}`, `evidenceReference='foto:<photoId>'` | Sin columnas crudas de reloj |
| REQ-04 | AUSENCIA | Pedido sin evento E03 con arribo E05 | `deliveryEvent=null`, `evidenceReference=null`, sin motivos nuevos, `complete/comparable` y arribo E05 intactos | Resúmenes antiguos sin campo parsean a `null` |
| REQ-01..04 | CONGELADO | Resumen con `content_frozen_at` y llegada posterior de evento E03 | `content` guardado no cambia; detalle sigue sin reescribirse | Reconstrucción respeta congelamiento |
| REQ-05, REQ-06 | CONTRATO/COMPUERTA | Revisión de contrato E08 v1.1.0 y suite condicional E07 | Contrato documenta adopción aditiva y opcional; fixture real y compuerta intactos | Sin cambios en E07/FMC130 |
| REQ-07 | PRUEBAS | Core, analysis e integración PostgreSQL 18 | Cubren DTO/compatibilidad, tres canales/ausencia y congelamiento | Suites en verde |

</frozen-after-approval>

## Code Map

- `packages/core/src/analysis.ts` — `AnalysisOrderRefSchema`: añadir `evidenceReference: z.string().nullable().default(null)` aditivo; `AnalysisDeliveryEventSchema` intacto.
- `packages/core/src/mobile.ts` — reutilizar `DeliveryEventForAnalysisSchema`, `toAnalysisDeliveryEvent`, `evidenceReferenceForEvent` sin cambiar su forma.
- `packages/analysis/src/stops.ts` — `StopOrderInput.evidenceReference?` y `compareStopArrivals` lo copia a `AnalysisOrderRef` sin tocar completitud/motivos.
- `apps/api/src/analysis/builder.ts` — `loadStops` consulta `delivery_event_analysis_v WHERE trip_id = $1` (solo lectura), mapea fila→`DeliveryEventForAnalysis` y puebla `deliveryEvent`/`evidenceReference` por pedido; nunca lee reloj crudo. Ruta congelada existente queda intacta.
- Contrato E08 — v1.1.0, delta/nota 2026-12-26, `AnalysisOrderRef.evidenceReference`, `read_by_e08.delivery_event_analysis_v`, sección de adopción opcional/solo lectura, `reserved_for_other_epics` E03 actualizado y `inherits` E03 v1.3.0.
- Pruebas — `packages/core/test/analysis.test.ts`; `packages/analysis/test/analysis.test.ts`; `apps/web/test/analisis.test.tsx` (fixture con campo nuevo); `apps/api/test/integration/e08-analysis-s1.test.ts` (expectativa `evidenceReference: null`); nuevo `apps/api/test/integration/e08-analysis-e03-evidence.test.ts` con datos sembrados respetando CHECK E03 y PostgreSQL 18.
- `deferred-work.md` — entrada E03-S4 de adopción en E08: añadir `resolved` 2026-12-26 sin tocar la compuerta FMC130/E07.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/analysis.ts` — campo aditivo `evidenceReference` con default de lectura `null` — REQ-03, REQ-04.
- [x] `packages/analysis/src/stops.ts` — `StopOrderInput`/`compareStopArrivals` propagan `evidenceReference` sin alterar métricas — REQ-03, REQ-04.
- [x] `apps/api/src/analysis/builder.ts` — lectura de `delivery_event_analysis_v` por viaje/pedidos y mapeo al DTO — REQ-01..REQ-04.
- [x] `contract.yaml` E08 — versión 1.1.0, adopción aditiva/opcional documentada y reserved E03 actualizado — REQ-05.
- [x] Pruebas core/analysis/web/API e integración PostgreSQL 18 con campo, mostrador, ausencia, resumen antiguo y congelado — REQ-07.
- [x] `deferred-work.md`, ticket y plan — actualizar resolución/diferidos, nota de construcción y dejar ticket/plan en `built` — REQ-05, REQ-06.

**Acceptance Criteria:**
- REQ-01: WHEN `loadStops` construye un viaje con evento E03, the system shall leer `delivery_event_analysis_v` acotado a ese viaje y poblar sus pedidos.
- REQ-02: WHEN existe evento E03, the system shall exponer `occurredAt`, `channel` y `evidence` sin claves adicionales y con `occurredAt` corregido.
- REQ-03: WHEN existe evento E03, the system shall exponer `evidenceReference` como `firma:<signatureId>` o `foto:<photoId>`.
- REQ-04: WHEN no existe evento E03 o el resumen es antiguo sin el campo, the system shall mantener `deliveryEvent`/`evidenceReference` en `null` sin agregar motivos ni cambiar `complete`, `comparable`, veredicto o arribo E05.
- REQ-05: WHEN se revisa el contrato de E08, it shall documentar la adopción aditiva v1.1.0 y la entrada E03 actualizada.
- REQ-06: WHEN se revisa la suite E07/FMC130, it shall permanecer sin cambios y la suite condicional seguir omitida sin fixture real.
- REQ-07: WHEN se ejecutan las pruebas, they shall cubrir campo, mostrador, ausencia, compatibilidad y congelamiento.

## Verification

**Commands:**
- `pnpm -r typecheck` — expected: OK.
- `pnpm build` — expected: OK.
- Suites unitarias core, telemetry, analysis, fuel, worker, mobile, web — expected: verdes.
- `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` contra PostgreSQL 18 desechable NUEVO con ciclo de 40 migraciones — expected: verdes, fixture real omitido.

## Implementation Notes

- 2026-12-26: `packages/core/src/analysis.ts` añade `evidenceReference: z.string().nullable().default(null)` como campo hermano de `deliveryEvent`; los resúmenes guardados sin el campo parsean a `null` y `AnalysisDeliveryEvent` conserva exactamente `{ occurredAt, channel, evidence }`.
- 2026-12-26: `packages/analysis/src/stops.ts` propaga `evidenceReference` en `StopOrderInput`/`compareStopArrivals` sin tocar `complete`, `comparable` ni motivos.
- 2026-12-26: `apps/api/src/analysis/builder.ts` `loadStops` lee `delivery_event_analysis_v` en solo lectura acotado por `trip_id`, mapea con `DeliveryEventForAnalysisSchema`/`evidenceReferenceForEvent`/`toAnalysisDeliveryEvent` y puebla `orders[].deliveryEvent` (occurredAt corregido de la vista, sin reloj crudo) y `orders[].evidenceReference` (`firma:<id>`/`foto:<id>`/null). La ausencia no agrega motivos y el camino congelado existente conserva `content`.
- 2026-12-26: Contrato E08 sube a v1.1.0 (delta, `e03_evidence_adoption`, `AnalysisOrderRef.evidenceReference`, `read_by_e08.delivery_event_analysis_v`, `inherits` E03 v1.3.0, `reserved_for_other_epics` E03 y nota 2026-12-26). Sin migración nueva ni cambios a E03/E05/E04/E06/E07/E09; compuerta FMC130/E08 y `e08-analysis-trace-fixture.test.ts` intactos.
- Verificación 2026-12-26 (America/Mexico_City, -06:00): `pnpm -r typecheck` (19:18:44–19:19:17) OK; `pnpm build` (19:19:17–19:20:11) OK; `core` 68/68 (19:07:44), `analysis` 19/19 (19:07:53), `telemetry` 205/205, `fuel` 18/18, `worker` 117/117, `mobile` 60/60 (19:16:33–19:18:14), `web` 343/343 (19:16:35–19:18:14); suite completa de API 551 passed + 1 skipped (552; 51 passed + 1 skipped files) con `TEST_DATABASE_URL` contra PostgreSQL 18 desechable NUEVO en puerto 55432 y ciclo de 40 migraciones (19:08:42–19:15:08). Nueva integración `e08-analysis-e03-evidence.test.ts` 1/1 cubre campo, mostrador, ausencia, E05 intacto, resumen antiguo y congelamiento; el contenedor `gktest-pg` fue retirado.
- Revisión `bmad-review` 2026-12-26 (adversarial, edge-case-hunter, verification-gap) con parches críticos aplicados: `analysis_calculator_version` sube a 2 para backfill de resúmenes no congelados anteriores; la rama congelada preserva `content` legado sin inyectar defaults de `evidenceReference` ni reescribirlo; `AnalysisDeliveryEvent` es estricto y `evidenceReference` exige formato y coherencia con el evento; `loadStops` filtra la vista por `trip_id` y `order_id` de las paradas, ordena por `delivery_event_id` y omite filas inválidas sin tumbar el resumen; contrato actualizado sobre `occurred_at` persistido corregido por E03. Queda diferido en `deferred-work.md` el reencolado automático al insertar `delivery_events`, que requiere migración/E03 fuera de alcance. Re-verificación: typecheck 19:39:34, build 19:47:10–19:49:29, core 68/68, analysis 19/19, web 343/343 (19:50:00–19:51:11) y API 551 passed + 1 skipped (552) contra PostgreSQL 18 desechable NUEVO en puerto 55432 (19:40:50–19:47:00), contenedor retirado.

## Plan Change Log

## Review Triage Log

- 2026-12-26 `bmad-review`: 13 hallazgos adversariales, 1 edge-case y 2 verification-gap. Parches aplicados: congelamiento legado sin reescritura, versión de calculadora 2, validación estricta/coherente de evidencia, consulta de vista acotada/determinista/robusta y precisión documental de `occurred_at`. Diferido: trigger/reencolado automático al insertar evento E03 (requiere migración o cambio de E03). No críticos: cobertura web de evento no nulo y pedido mixto en la misma parada.
