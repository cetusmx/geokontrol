---
id: 4
type: story
title: "Puerta Fase 1, semáforo y fixture de traza real para E08"
parent: epic-dispositivos
covers: [E07-REQ-01, E07-REQ-02, E07-REQ-03, E07-REQ-04, E07-REQ-05, E07-REQ-06, E07-REQ-07, E07-REQ-54, E07-REQ-78, E07-REQ-96, E07-REQ-97, E07-REQ-98, E07-REQ-99, E07-REQ-100, E07-REQ-101, E07-REQ-102, E07-REQ-103, E07-REQ-104, E07-REQ-105, E07-REQ-106, E07-REQ-107, E07-REQ-108, E07-REQ-109, E07-REQ-110, E07-REQ-111, E07-REQ-112]
okrs: [OKR-3]
invariants: [INV-15, INV-17]
context: [
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/epic-dispositivos.md,
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/prd-epic-dispositivos/prd-epic-dispositivos.md,
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/arch-epic-dispositivos.md,
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/contract.yaml,
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/EXPERIENCE.md,
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/mockups/dispositivos-2.html,
  _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md,
  _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md,
  _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md,
  _bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md,
  _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml,
  _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml,
  _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/epic-planeado-contra-real.md,
  _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/contract.yaml,
  docs/decisions/adr-fixture-de-traza-real-de-e07-para-e08.md
]
after: [3]
refined: true
hitl: true
risk: high
---

# Puerta Fase 1, semáforo y fixture de traza real para E08

## Description

Supervisor y dueño consultan en solo lectura la puerta entre fases con las tres señales de la hoja (unidades reportando desde E05, veredictos de continuidad desde E05 sin recalcular y defectos corregidos en la revisión del día) y la puerta solo aparece abierta con las tres en verde. En la puerta, el supervisor exporta un fixture JSON versionado de un viaje cerrado con veredicto completo —puntos, eventos de geocerca, versión de ruta vigente y metadatos, sin sobres crudos de Traccar— que se descarga, se registra con viaje, autor, hora y huella y queda identificado como entregable que desbloquea `E08-S1` y `E08`.

Paso humano (`hitl: true`): operación instala y verifica al menos una unidad FMC130 y captura un viaje real cerrado completo para guardar el archivo descargado en `packages/analysis/test/fixtures/e07/traza-real-V<tripNumber>-v1.json`; sin esa captura el código y el flujo pueden probarse con datos sembrados, pero la compuerta real de `E08-S1`/`E08` queda pendiente.

Recorridos: `E07-UJ-5`.

## Requirements

- **E07-REQ-01 — Vista Dispositivos:** El sistema shall ofrecer la sección Dispositivos al rol `supervisor`.
- **E07-REQ-02 — Administración del supervisor:** El sistema shall permitir al supervisor administrar localizadores, vínculos, verificación y evidencia.
- **E07-REQ-03 — Lectura del dueño:** El sistema shall permitir al dueño consultar Dispositivos, verificación, línea diaria y puerta Fase 1 en solo lectura.
- **E07-REQ-04 — Rechazo a vendedor:** IF un Usuario con rol `vendedor` solicita Dispositivos o sus API, THEN el sistema shall rechazar la consulta.
- **E07-REQ-05 — Rechazo a administrador:** IF un Usuario con rol `administrador` solicita Dispositivos o sus API, THEN el sistema shall rechazar la consulta.
- **E07-REQ-06 — Solo lectura del dueño:** El sistema shall no ofrecer al dueño acciones de alta, edición, reasignación, verificación, acuse ni exportación.
- **E07-REQ-07 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de la empresa desplegada ([INV-15](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E07-REQ-54 (OKR-3) — Medición de KR-3.1:** El sistema shall contar las unidades con mecanismo de localización reportando en las últimas 24 h desde `unit_reporting`.
- **E07-REQ-78 — Defecto para puerta:** El sistema shall contar como defecto de instalación cada unidad corregida en la revisión del mismo día.
- **E07-REQ-96 — Semáforo Fase 1:** El sistema shall mostrar al supervisor y al dueño el semáforo de la puerta entre fases.
- **E07-REQ-97 (OKR-3) — Señal unidades reportando:** El sistema shall mostrar la señal de unidades reportando en las últimas 24 h desde `unit_reporting` de `E05`.
- **E07-REQ-98 — Umbral por fase:** El sistema shall comparar unidades reportando contra 10 de 10 en Fase 1 y ≥ 95 % de la tanda desde Fase 2.
- **E07-REQ-99 — Señal de continuidad:** El sistema shall mostrar el conteo y la proporción de veredictos de continuidad de la tanda desde `E05` sin recalcularlos.
- **E07-REQ-100 — Señal de defectos:** El sistema shall mostrar la proporción de unidades corregidas en la revisión del mismo día contra el umbral de ≤ 1 de 10.
- **E07-REQ-101 — Apertura de la puerta:** El sistema shall mostrar la puerta abierta solo cuando las tres señales están en verde.
- **E07-REQ-102 — Semáforo de solo lectura:** El sistema shall no modificar umbrales, parámetros ni datos de `E05` al mostrar el semáforo.
- **E07-REQ-103 — Exportar fixture:** El sistema shall ofrecer al supervisor una acción de exportación de traza real en la puerta Fase 1.
- **E07-REQ-104 — Traza elegible:** El sistema shall exigir un viaje cerrado con veredicto completo para exportar la traza real.
- **E07-REQ-105 — Contenido del fixture:** El sistema shall incluir en el fixture puntos del localizador, eventos de geocerca, versión de ruta vigente y metadatos del viaje.
- **E07-REQ-106 — Formato versionado:** El sistema shall generar el fixture como archivo JSON con versión de esquema.
- **E07-REQ-107 — Destino del fixture:** El sistema shall entregar el fixture como archivo descargable para guardarlo en el repositorio.
- **E07-REQ-108 — Lectura sin cambios:** El sistema shall exportar el fixture sin modificar telemetría, ruta planeada ni veredicto ([INV-10](../../../prd-geokontrol/prd-geokontrol.md#invariants), [INV-17](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E07-REQ-109 — Registro de exportación:** WHEN el supervisor exporta el fixture, el sistema shall guardar viaje, autor, hora y huella del archivo.
- **E07-REQ-110 — Entrega a E08:** El sistema shall identificar el fixture exportado como entregable de la compuerta Fase 1 que desbloquea el cierre de `E08`.
- **E07-REQ-111 — Estado de compuerta E08:** El sistema shall mostrar si la captura de la traza real está pendiente o exportada en la puerta Fase 1.
- **E07-REQ-112 — Fixture sin sobres crudos:** El sistema shall no incluir sobres crudos de Traccar en el fixture de `E08`.

## Invariants & Boundaries

- Binding invariants: `INV-15` (aislamiento por empresa) e `INV-17` (punto de telemetría inmutable); `E07-REQ-108` conserva además `INV-10` (ruta planeada intacta) sin modificar telemetría, ruta ni veredicto.
- Must not change: `E02`/`E09` poseen unidades, viajes, paradas, pedidos y rutas planeadas; `E05` posee `telemetry_points`, `geofence_events`, `unit_reporting` y `trip_verdicts`; E07 solo lee esas fuentes para el semáforo y el fixture, nunca las edita ni recalcula veredictos; no se llama OSRM; no hay sobres crudos ni ids internos de Traccar; el semáforo no tiene controles de edición de umbrales ni de configuración; la exportación se permite con puerta abierta o cerrada si existe viaje elegible y cada reexportación crea una fila nueva sin borrar anteriores; el dueño lee estado y registro sin selector ni botón.
- Dependencies: va después de la historia 3 por la línea ordenada de módulo API/core/web; necesita la cohorte desde `device_links` de la historia 1, la señal de defectos de `device_reviews`/`device_review_defects` de la historia 2, la configuración `device_gate_phase` de la adición de administración de la historia 2, y los datos de viaje/ruta/veredicto/geocercas de E02/E05. La captura real depende de la operación con al menos una unidad FMC130 instalada y verificada.
- Cambio requerido a E08 (AD-79, contrato E08): consumir el fixture v1 exportado como compuerta dura de cierre de `E08-S1` y de `E08`; el operador guarda el archivo descargado en `packages/analysis/test/fixtures/e07/traza-real-V<tripNumber>-v1.json` y la prueba de E08 verifica la traza de punta a punta además de sus dobles. No cambia la API ni los DTOs de E08.
- Nota de fase: Fase 1 usa la cohorte estable de las primeras 10 unidades distintas por primer `device_links.linked_at` (desempate por `id`); `device_gate_phase` es configuración administrativa de E05/E09 y la opción `fase_2_plus` queda deshabilitada en la pantalla de administración con nota visible hasta cerrar `OQ-E07-2`, mientras el backend conserva la señal en rojo con motivo si el valor ya está fijado en base.
- Fuera de esta historia: alta, vínculos y repuesto (E07-S1), salud, verificación, fotos y revisión (E07-S2), línea diaria y escalamiento (E07-S3).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E07-REQ-01, E07-REQ-02, E07-REQ-03, E07-REQ-04, E07-REQ-05, E07-REQ-06, E07-REQ-07 | Sesiones de los cuatro roles sobre `/dispositivos/puerta-fase-1`, `GET /gate`, `GET /gate/eligible-trips`, `POST /gate/fixtures` | Supervisor y dueño leen semáforo y captura; dueño no ve selector ni exporta (`403` en escritura); vendedor y administrador reciben `403` y redirección web; cada consulta queda en el despliegue | Test API + Test de componente web + Integración (PostgreSQL) |
| E07-REQ-54, E07-REQ-78, E07-REQ-96, E07-REQ-97, E07-REQ-98, E07-REQ-99, E07-REQ-100, E07-REQ-101, E07-REQ-102 | Cohorte Fase 1 de 10 unidades vinculadas en distinto orden; unidades de la cohorte con y sin `unit_reporting` en 24 h; viajes cerrados/cancelados con veredictos `completo`, `incompleto`, `excluido` y sin veredicto; revisiones del día con 0, 1 y 2 unidades corregidas; `device_gate_phase='fase_2_plus'` | `GET /gate` devuelve fase, `gateOpen`, `readAt`, tres señales con valor, proporción, umbral, fuente y estado `verde`/`rojo`, `capture` y `settings`; unidades reportando lee `unit_reporting` de E05 contra 10 de 10 en Fase 1; continuidad lee `trip_verdicts` sin recalcular, excluye `excluido` y queda verde solo si hay viajes no excluidos y todos son `completo`; defectos es `correctedUnits/reviewedUnits <= 0.10` con `reviewedUnits > 0` y solo cubre `revision_dia`; `gateOpen` es verdadero solo con las tres en verde; en `fase_2_plus` la señal de unidades reportando devuelve `rojo` con detalle «Definición de tanda Fase 2+ pendiente»; la pantalla de administración deshabilita la opción `fase_2_plus` con nota visible hasta cerrar `OQ-E07-2`, mientras el backend conserva el comportamiento defensivo; el semáforo solo lee y no escribe E05, umbrales ni configuración | Integración (PostgreSQL) + Test API + Test de componente web |
| E07-REQ-103, E07-REQ-104, E07-REQ-105, E07-REQ-106, E07-REQ-107, E07-REQ-108, E07-REQ-109, E07-REQ-110, E07-REQ-111, E07-REQ-112 | Viaje cerrado con veredicto `completo` y ruta vigente; viaje abierto, cancelado o con veredicto `incompleto`/`excluido`/sin fila; exportación con puerta abierta y cerrada; reexportación del mismo viaje; inspección de tablas fuente antes y después | `GET /gate/eligible-trips` lista solo viajes `cerrado` con `verdict='completo'` con `exported`/`exportCount`; `POST /gate/fixtures` rechaza no elegibles con `409 DEVICE_TRIP_NOT_ELIGIBLE` y viaje inexistente con `404 TRIP_NOT_FOUND`; responde `DeviceFixtureV1` con `schema='geokontrol.trace-fixture'` y `schemaVersion=1`, `trip` (unidad, relojes, cierre, veredicto, paradas y pedidos), `plannedRoute` vigente (`is_current=true`), `points` normalizados de `[started_at, closed_at]` ordenados por `originTime` con `source`/`valid`/`ignition`/`speedKmh`/`headingDeg` y `geofenceEvents` del viaje, sin sobres crudos ni ids internos de Traccar; descarga con `Content-Type application/json; charset=utf-8`, `Content-Disposition attachment; filename="traza-real-V<tripNumber>-v1.json"`, `X-Geokontrol-Export-Id` y `X-Geokontrol-Sha256`; cada exportación inserta fila append-only en `device_fixture_exports` con viaje, autor, hora, huella, tamaño, contenido y `gate_open_at_export`; reexportar crea fila nueva y conserva anteriores; `GET /gate` muestra `capture.status` `pendiente`/`exportada` con `lastExport`; las tablas de telemetría, ruta y veredicto quedan idénticas | Integración (PostgreSQL) + Test API + Test de componente web |
| Cambio requerido a E08 y captura real (E07-REQ-107, E07-REQ-110) | Archivo descargado guardado en `packages/analysis/test/fixtures/e07/traza-real-V<tripNumber>-v1.json`; prueba de E08-S1/E08 con el fixture v1 además de sus dobles | El fixture se identifica como entregable de la compuerta Fase 1 que desbloquea el cierre de `E08-S1` y `E08`; E08 lo consume sin cambios de API ni DTOs; sin captura real, E07-S4 puede probarse con datos sembrados pero la compuerta de cierre de E08 permanece pendiente | Revisión de contrato E08 + Test de integración de E08 con fixture v1 + verificación de captura operativa |

Verify: la puerta solo aparece abierta con las tres señales en verde; la exportación de un viaje elegible descarga `traza-real-V<n>-v1.json` sin sobres crudos, registra viaje, autor, hora y huella y un viaje no elegible responde `DEVICE_TRIP_NOT_ELIGIBLE`; la captura real queda como compuerta operativa de `E08-S1` y `E08`.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/epic-dispositivos.md, section Requirements (E07-REQ-01..07, 54, 78, 96..112)
- prd-epic — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/prd-epic-dispositivos/prd-epic-dispositivos.md, sections E07-UJ-5, Rules, edge cases and failure modes, Requirements, Instrumentation, Seams, Chunky story slice map
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/arch-epic-dispositivos.md, sections Story seam contracts (puerta Fase 1, fixture de traza real para E08), Data schema and migrations, Component and state flows (puerta Fase 1 y fixture), Requirement coverage (AD-78, AD-79, AD-80)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/contract.yaml, `GET /api/v1/devices/gate`, `GET /api/v1/devices/gate/eligible-trips`, `POST /api/v1/devices/gate/fixtures`, DTOs `DeviceGateResponse`/`DeviceGateReportingSignal`/`DeviceGateContinuitySignal`/`DeviceGateDefectsSignal`/`DeviceGateCapture`/`DeviceEligibleTrip`/`DeviceFixtureExport`/`DeviceFixtureV1`, tabla `device_fixture_exports`, `automation.gate`, constantes `device_fixture_*`, `device_gate_*`
- checklist — _bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md, section Puerta entre fases
- decision — docs/decisions/adr-fixture-de-traza-real-de-e07-para-e08.md
- design — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/EXPERIENCE.md, sections Screens and surfaces (Puerta Fase 1), Component patterns, State patterns, Key flows (E07-UJ-5)
- mockup — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/mockups/dispositivos-2.html, estados Puerta abierta, Puerta cerrada, Fixture exportado, Dueño (puerta), Error, Cargando, Sin permiso
- design system — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md y _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md
- contracts — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml (unit_reporting, trip_verdicts, telemetry_points, geofence_events), _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml (trips, paradas, pedidos, trip_planned_routes), _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/contract.yaml (compuerta de traza real de E08)

## Notes

- Decision: 2026-12-17 — corte adoptado del mapa de 4 historias del PRD de épica; esta historia comparte `E07-REQ-01..07` con las historias 1, 2 y 3, `E07-REQ-54` con la 2 y `E07-REQ-78` con la 2 conforme a la matriz 100 % del PRD.
- Open question: OQ-E07-2 — la definición operativa de la «tanda» para Fase 2+ sigue pendiente del dueño/Sofía; no bloquea Fase 1. Decisión del dueño 2026-12-17: la opción `fase_2_plus` debe quedar deshabilitada en la pantalla de administración con nota visible hasta cerrar `OQ-E07-2`; el backend conserva el comportamiento defensivo del contrato: si `device_gate_phase='fase_2_plus'` ya está fijado en base, la señal de unidades reportando devuelve `status=rojo` con detalle «Definición de tanda Fase 2+ pendiente» sin bloquear Fase 1.
- Decision: 2026-12-17 — captura real confirmada por el dueño como paso humano (`hitl: true`) y entregable operativo que desbloquea `E08-S1` y `E08`; la historia se construye y prueba con datos sembrados, y la compuerta real permanece pendiente hasta capturar un viaje real cerrado con veredicto completo.
- Assumption: la cohorte estable de Fase 1 son las primeras 10 unidades distintas ordenadas por su primer `device_links.linked_at` (empate por `id`), y el denominador de unidades reportando en Fase 1 es la cuota 10; el estado de fase vigente viene de `company_settings.device_gate_phase` configurado por administrador.
- Cambio requerido a E08 (AD-79): E08 ya tiene la compuerta documentada en su contrato (`epic-planeado-contra-real/contract.yaml`); E07 entrega el archivo `traza-real-V<tripNumber>-v1.json` y la operación lo guarda en `packages/analysis/test/fixtures/e07/`; la prueba de aceptación de `E08-S1` y `E08` debe consumir el fixture v1 de punta a punta además de sus dobles, sin cambiar DTOs, endpoints ni tabla de resumen de E08. Esta historia identifica el fixture como entregable de la compuerta Fase 1 (`E07-REQ-110`).
- Decision: 2026-12-25 — la captura del fixture real para `E07-S4` y `E08-S1` requiere una sola unidad FMC130 instalada y verificada con un viaje real cerrado y veredicto completo; no exige 10 unidades instaladas. El umbral 10/10 de unidades reportando y ≤ 1/10 defectos sigue siendo solo la compuerta operativa de la puerta Fase 1 para abrir la puerta entre fases y escalar la flota, y no bloquea la liberación del software ni el cierre de `E07-S4`/`E08-S1`. La exportación se permite con la puerta abierta o cerrada si hay un viaje elegible. Sin cambios de código ni en los umbrales de la puerta (PRD de E07 v1.2.1, hoja de instalación y runbook, commit 5db524d).
- Paso humano (`hitl: true`): la captura real exige una sola unidad FMC130 instalada y verificada y un viaje real cerrado con veredicto completo (decisión del dueño del 2026-12-25). Operación elige el viaje elegible en la puerta, descarga el archivo y lo guarda en la ruta del repositorio; sin ese paso el flujo y las pruebas con datos sembrados pueden terminar, pero `E08-S1` no pasa a `done` y `E08` no se cierra.
- Endpoints de esta historia: lectura `GET /api/v1/devices/gate` para `supervisor` y `dueño`; `GET /api/v1/devices/gate/eligible-trips` (query `limit` 1..100, default 50) solo `supervisor`; `POST /api/v1/devices/gate/fixtures` (body `{ tripId }`) solo `supervisor`, responde archivo con `Content-Disposition` y cabeceras de huella. Errores nuevos: `DEVICE_TRIP_NOT_ELIGIBLE` (409) y reutilizado `TRIP_NOT_FOUND` (404).
- Tablas y reglas: `device_fixture_exports(id, trip_id, unit_id, route_version_id, schema_name, schema_version CHECK = 1, filename, sha256 BYTEA 32, byte_size, content JSONB, exported_by, exported_at, gate_open_at_export)` con trigger append-only e índices por viaje y fecha; cada exportación y reexportación inserta fila nueva; la respuesta se serializa de forma determinista con orden de claves fijo y `sha256`/`byte_size` calculados sobre el contenido; toda lectura de fuentes es `SELECT` en transacción de solo lectura y nunca escribe `telemetry_points`, `trips`, `trip_planned_routes` ni `trip_verdicts`; no hay sobres crudos ni campos `raw`, `device.id` de Traccar ni `position.*`.
- Notas para el constructor: `DeviceFixtureV1` incluye `points` de la ventana `[started_at, closed_at]` ordenados por `originTime` (puntos del localizador y, si existen, del teléfono con su `source` para que E08 reproduzca la preferencia de E05); `plannedRoute` es la fila `is_current=true` completa con `geometry`, `legs`, totales y `computedAt`; `trip` incluye `stops` con `orders`; `geofenceEvents` del viaje sale de `geofence_events`; el semáforo se recalcula en cada `GET /gate` sin snapshot persistido y no escribe umbrales; la UI muestra el registro también al dueño y nunca le muestra selector ni botón de exportación; la captura `pendiente`/`exportada` refleja si existe al menos una fila de exportación y la última.
- Check beyond criteria (riesgo alto): prueba de integración PostgreSQL que captura la huella de filas de `telemetry_points`, `trip_planned_routes` y `trip_verdicts` antes y después de exportar y reexportar, verifica que no cambian, que cada exportación agrega fila append-only y que el JSON descargado coincide byte a byte con la huella `X-Geokontrol-Sha256` y con el esquema v1.
- Decision: 2026-12-26 - captura real cumplida y cerrado en `done` sobre el fixture real exportado desde la puerta Fase 1: unidad U-01/GHD-758-D, localizador FMC130 IMEI 865124073599112, viaje real id `01a2b599-db98-785a-9cc8-5c4a5a80c6cc` (operational_date 2026-12-26, tripNumber 1) iniciado 2026-12-27T03:45:08.402Z y cerrado manual 2026-12-27T04:43:06.374Z con veredicto `completo` de E05 y cobertura 1.0000; exportación registrada en `device_fixture_exports` id `01a2b5d4-2583-7eeb-ac36-e2e3d6dbad1f`, archivo `packages/analysis/test/fixtures/e07/traza-real-V1-v1.json`, 70,686 bytes, SHA-256 `37be1e145e7c0641e407a97ceea69d1088f5902a6d807e2b348f73d4d8c27181` (coincide byte a byte con la huella registrada; `gate_open_at_export = false` permitido por la decisión del dueño del 2026-12-25). Se corrigió la geocerca del Corralón a `24.006239,-104.667377` radio 200 m; el viaje se cerró manual porque durante la captura la geocerca aún estaba desfasada, sin afectar el veredicto. Verificación 2026-12-26 22:51-23:03 locales: `pnpm -r typecheck` y `pnpm build` OK; core 68/68, telemetry 205/205, analysis 19/19, fuel 18/18, worker 117/117, mobile 67/67, web 343/343 (corrida web paralela con flake conocido repetida aislada 343/343); API completa contra PostgreSQL 18 desechable NUEVO en puerto 55432 con ciclo de 40 migraciones: 52/52 archivos y 552/552 pruebas, con `e08-analysis-trace-fixture.test.ts` ya ejecutada y en verde (sin suite condicional omitida).
