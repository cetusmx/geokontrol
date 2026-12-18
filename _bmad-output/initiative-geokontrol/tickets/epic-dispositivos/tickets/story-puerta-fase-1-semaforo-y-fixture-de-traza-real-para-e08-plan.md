---
title: 'Puerta Fase 1, semáforo y fixture de traza real para E08'
type: feature
ticket: '4'
created: '2026-12-18'
status: built
baseline_revision: '9bd5c00f30a6d9399a4815488e02411198c939f9'
route: 'full'
route_source: 'auto'
risk: 'high'
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/story-puerta-fase-1-semaforo-y-fixture-de-traza-real-para-e08.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/epic-dispositivos.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/prd-epic-dispositivos/prd-epic-dispositivos.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/arch-epic-dispositivos.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/contract.yaml'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/EXPERIENCE.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/mockups/dispositivos-2.html'
  - '_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md'
  - '_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md'
  - '_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md'
  - '_bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml'
  - '_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml'
  - '_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/epic-planeado-contra-real.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/contract.yaml'
  - 'docs/decisions/adr-fixture-de-traza-real-de-e07-para-e08.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E07-REQ-01, E07-REQ-02, E07-REQ-03, E07-REQ-04, E07-REQ-05, E07-REQ-06, E07-REQ-07, E07-REQ-54, E07-REQ-78, E07-REQ-96, E07-REQ-97, E07-REQ-98, E07-REQ-99, E07-REQ-100, E07-REQ-101, E07-REQ-102, E07-REQ-103, E07-REQ-104, E07-REQ-105, E07-REQ-106, E07-REQ-107, E07-REQ-108, E07-REQ-109, E07-REQ-110, E07-REQ-111, E07-REQ-112; INV-15, INV-17; OKR-3

**Problem:** Falta la puerta entre fases con su semáforo de tres señales de solo lectura y la exportación versionada y registrada de una traza real para E08; sin ella el supervisor no puede verificar la tanda Fase 1 ni entregar el fixture que desbloquea E08-S1/E08.

**Approach:** Implementar E07-S4 reutilizando `device_fixture_exports`, `device_links`, `device_reviews`, `unit_reporting`, `trip_verdicts` y la telemetría de E05/E02: calcular el semáforo en cada lectura, exponer viajes elegibles y exportar `geokontrol.trace-fixture` v1 de forma determinista y append-only, y construir la vista `/dispositivos/puerta-fase-1` para supervisor y dueño.

## Boundaries & Constraints

**Always:** INV-15 e INV-17; INV-10 sobre la ruta planeada; semáforo y exportación solo leen fuentes de E05/E02/E09 y nunca escriben telemetría, viajes, rutas planeadas, veredictos ni configuración; `gateOpen` solo con las tres señales verdes; cohorte Fase 1 estable de 10 unidades; `fase_2_plus` devuelve señal roja con «Definición de tanda Fase 2+ pendiente» (OQ-E07-2); fixture solo de viaje `cerrado` con veredicto `completo`, permitido con puerta abierta o cerrada, reexportable con fila nueva append-only, serialización determinista sin sobres crudos de Traccar; dueño solo lectura, escritura y exportación solo supervisor; vendedor/administrador 403 y redirección web; sin OSRM ni canales externos.

**Never:** editar migraciones aplicadas; fabricar un fixture real falso ni marcar la compuerta real de E08 como cumplida; recalcular veredictos o umbrales de E05; modificar API/DTOs de E08; implementar alcance de E07-S1/S2/S3; tocar Traccar/OSRM; exponer selector o exportación al dueño.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E07-REQ-96..102 | Semáforo Fase 1 | Cohorte de 10 unidades vinculadas; reporte 24 h; viajes cerrados/cancelados con veredictos completo/incompleto/excluido/sin fila; revisiones del día con 0, 1 y 2 corregidas; `fase_2_plus` | `GET /gate` devuelve fase, `gateOpen`, `readAt`, tres señales con valor/proporción/umbral/fuente/estado y captura; abierta solo con las tres verdes; excluido no cuenta; defectos ≤0.10 con revisadas >0; en Fase 2+ rojo con detalle pendiente; solo lectura | 401/403; sin escrituras a fuentes ni configuración |
| E07-REQ-01..07,54,78 | Roles e aislamiento | Sesiones supervisor, dueño, vendedor, administrador | Supervisor/dueño leen `/gate`; solo supervisor lista elegibles y exporta; dueño 403 en escritura; vendedor/administrador 403; web redirige según rol | 403 FORBIDDEN |
| E07-REQ-103..112 | Exportación fixture | Viaje cerrado + veredicto completo + ruta vigente + paradas/pedidos + puntos ventana + geocercas; viaje abierto/incompleto/inexistente; reexportación; puerta abierta/cerrada | Descarga `traza-real-V<n>-v1.json` con cabeceras y `X-Geokontrol-Sha256` igual al byte a byte; JSON v1 sin sobres crudos; fila nueva append-only por exportación con autor/hora/huella/tamaño/contenido/estado puerta; fuentes idénticas antes y después | 404 TRIP_NOT_FOUND; 409 DEVICE_TRIP_NOT_ELIGIBLE; 400 VALIDATION_ERROR |
| E07-REQ-103,111 | UI Puerta Fase 1 | Supervisor/dueño; abierta/cerrada; captura pendiente/exportada; sin elegibles; carga/error/sin permiso | Semáforo con tres tarjetas y fase; selector/exportación solo supervisor; dueño lee estado y registro; descarga archivo y aviso de entregable E08 | Error con Reintentar; error de exportación conserva selección y estado pendiente |

</frozen-after-approval>

## Code Map

- `packages/core/src/schemas.ts` — DTOs, enums, constantes y queries E07-S4 (`DeviceGate*`, `DeviceEligibleTrip*`, `DeviceFixtureV1`, `DeviceFixtureExport`); seguir convenciones Zod existentes.
- `apps/api/src/dispositivos/gate.ts` — nuevo cálculo puro y de solo lectura del semáforo, cohorte estable y captura; reutilizar `loadDeviceSettingsWithDb`, `withRepeatableReadReadOnly`, `getTodayInTimezone`.
- `apps/api/src/dispositivos/fixture.ts` — nuevos `listEligibleDeviceTrips`, `exportDeviceFixture` y serializador determinista; lectura en `REPEATABLE READ READ ONLY`, inserción append-only en `device_fixture_exports` (ya existe en migración `202612170003`; no requiere migración nueva).
- `apps/api/src/dispositivos/routes.ts` — registrar `GET /api/v1/devices/gate`, `GET /api/v1/devices/gate/eligible-trips`, `POST /api/v1/devices/gate/fixtures` antes de `/:id` con roles, schemas y cabeceras de descarga.
- `apps/web/src/lib/api.ts` — métodos `getDeviceGate`, `listEligibleDeviceTrips`, `exportDeviceFixture` (respuesta cruda con cabeceras).
- `apps/web/src/pages/dispositivos/PhaseGatePanel.tsx` — nueva vista de puerta con estados completos, selector/exportación supervisor y solo lectura dueño; reutilizar `format.ts`, tokens y patrones de `DailyLinePanel`.
- `apps/web/src/pages/dispositivos/DispositivosPage.tsx` — reemplazar marcador de Puerta Fase 1 por `PhaseGatePanel`.
- Pruebas: `packages/core/test/devices.test.ts`, `apps/api/test/device-gate.test.ts`, `apps/api/test/integration/e07-dispositivos-s4.test.ts`, `apps/web/test/dispositivos-s4.test.tsx` y preparación condicional de aceptación E08 en `apps/api/test/integration/e08-analysis-trace-fixture.test.ts`.
- No tocar: migraciones aplicadas, `packages/telemetry`, `packages/analysis`, cálculo de E05/E08, `TrackingSettingsPanel` (ya cumple OQ-E07-2), pruebas actuales de E08.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/schemas.ts` — agregar constantes, enums, DTOs y schemas de puerta, viajes elegibles y fixture v1 — contrato tipado compartido.
- [x] `apps/api/src/dispositivos/gate.ts` — calcular cohorte estable, señales de reporte/continuidad/defectos, captura y `gateOpen` en solo lectura — semáforo E07-S4.
- [x] `apps/api/src/dispositivos/fixture.ts` — listar viajes elegibles, construir/serializar fixture v1 determinista, insertar registro append-only y responder bytes/huella — entrega para E08.
- [x] `apps/api/src/dispositivos/routes.ts` — exponer y proteger los tres endpoints con validaciones y cabeceras de descarga — API E07-S4.
- [x] `apps/web/src/lib/api.ts`, `apps/web/src/pages/dispositivos/PhaseGatePanel.tsx`, `DispositivosPage.tsx` — UI de semáforo, captura, descarga y estados por rol — superficie supervisor/dueño.
- [x] Pruebas core/API/integración PostgreSQL/web y preparación condicional de aceptación E08 — evidencia de semáforo, roles, huella, inmutabilidad, reexportación y UI.
- [x] `_bmad-output/initiative-geokontrol/deferred-work.md` — registrar captura real pendiente y hallazgos no bloqueantes — trazabilidad HITL.

**Acceptance Criteria:**
- E07-REQ-96..102: WHEN supervisor o dueño consulta `GET /gate`, the system shall calcular fase, tres señales y `gateOpen` desde E05/E07 sin escribir fuentes ni configuración, abriendo solo con las tres verdes y devolviendo rojo con detalle pendiente en Fase 2+ sin tanda.
- E07-REQ-103..112: WHEN supervisor exporta un viaje elegible, the system shall descargar `traza-real-V<n>-v1.json` con huella coincidente, registrar cada exportación/reexportación en fila append-only y dejar fuentes intactas.
- E07-REQ-01..07,54,78: WHEN las sesiones de los cuatro roles usan la puerta, the system shall permitir lectura a supervisor/dueño, limitar lista y exportación a supervisor y rechazar/redirigir a vendedor/administrador.
- E07-REQ-103,111: WHEN la vista `/dispositivos/puerta-fase-1` carga, the system shall mostrar estados de semáforo y captura, descargar el archivo con aviso de entregable E08 y ocultar selector/exportación al dueño.

## Implementation Notes

- No se añadió migración: `infra/migrations/202612170003_dispositivos_operations.sql` ya define `device_fixture_exports` con `content JSONB`, `sha256 BYTEA`, `schema_version CHECK = 1`, índices y trigger append-only. No se editó ninguna migración aplicada.
- `gate.ts` calcula la cohorte Fase 1 con `DISTINCT ON (unit_id)` del primer `device_links.linked_at` (orden `linked_at, id`) limitada a 10; reporte exige vínculo vigente con `devices.is_active=true` y `unit_reporting.last_seen_at >= readAt - 24 h`; continuidad cuenta viajes `cerrado/cancelado` de la cohorte con `operational_date >=` fecha local del primer vínculo; defectos cuenta revisiones firmadas de la cohorte y defectos `revision_dia` corregidos. Todo corre en `REPEATABLE READ READ ONLY`; `fase_2_plus` devuelve `status=rojo` con detalle exacto de OQ-E07-2.
- `fixture.ts` lee viaje, ruta `is_current`, paradas/pedidos, puntos de la unidad en `[started_at, closed_at]` (localizador y teléfono con `source`) y geocercas del viaje dentro de una transacción de solo lectura; normaliza una copia `DeviceFixtureV1`, la serializa con orden de claves fijo, calcula `sha256`/tamaño sobre esos bytes y luego inserta la fila append-only en una transacción aparte con el mismo `exportedAt`. La respuesta envía los mismos bytes como `Buffer` con `Content-Type application/json; charset=utf-8`, `Content-Disposition`, `X-Geokontrol-Export-Id` y `X-Geokontrol-Sha256`.
- `PhaseGatePanel.tsx` reemplaza el marcador de la pestaña: semáforo, tres tarjetas con fuente/umbral/estado, tarjeta de captura con selector y exportación solo supervisor, registro visible al dueño, descarga con `URL.createObjectURL`, estados de carga/error/sin permiso/puerta abierta/cerrada/sin elegibles/pendiente/exportada. El dueño no consulta `eligible-trips` ni ve selector o botón.
- Pruebas añadidas: core 2 casos nuevos; API unitaria `device-gate.test.ts`; integración `e07-dispositivos-s4.test.ts` (roles, cohorte, señales, Fase 2+, solo lectura, huella de `telemetry_points`/`trip_planned_routes`/`trip_verdicts` antes/después de exportar y reexportar, cabeceras, bytes vs SHA-256, esquema v1, append-only y reexportación con puerta cerrada); web `dispositivos-s4.test.tsx` (6 casos). Se añadió `e08-analysis-trace-fixture.test.ts`, que consume condicionalmente el futuro fixture real v1 y hoy queda omitida porque no existe captura real.
- Verificación ejecutada el 2026-12-18 (hora local): `pnpm -r typecheck` OK; `pnpm build` OK; core 39/39 (14:02), telemetry 205/205 (14:03), analysis 18/18 (14:04), fuel 18/18 (14:02), worker 80/80 (14:05), web 294/294 (14:02–14:05), API completa con PostgreSQL desechable `gktest` en `localhost:55432` 441/441 y 1 omitida (13:54–14:02; integración E07-S4 3/3 a las 13:36 y prueba condicional E08 omitida). Todo verde.
- Diferido registrado en `_bmad-output/initiative-geokontrol/deferred-work.md`: captura real del fixture v1 pendiente de operación (`hitl: true`); sin archivo en `packages/analysis/test/fixtures/e07/traza-real-V<tripNumber>-v1.json`, la compuerta de cierre de `E08-S1`/`E08` permanece pendiente y no se marcó como cumplida.

## Plan Change Log

## Review Triage Log

## Design Notes

- La cohorte Fase 1 se fija por `DISTINCT ON (unit_id)` del primer `device_links.linked_at` (desempate por `id`) y se limita a 10 unidades; nunca incluye unidades posteriores.
- En `fase_2_plus` la señal de reporte conserva los conteos observados pero deja el denominador de tanda en 0, proporción nula y detalle exacto «Definición de tanda Fase 2+ pendiente».
- El fixture se arma con claves en orden fijo y se serializa una sola vez; los mismos bytes se hashean, se responden y se guardan como `content::jsonb`, con `exported_at` igual a `exportedAt`.
- Las lecturas del fixture ocurren en transacción de solo lectura y la fila de exportación se inserta en una transacción aparte, de modo que las tablas fuente nunca reciben escritura.

## Verification

**Commands:**
- `pnpm -r typecheck` — expected: sin errores.
- `pnpm build` — expected: build completo.
- `pnpm --filter @geokontrol/core test` — expected: verde.
- `pnpm --filter @geokontrol/api test` — expected: verde (incluye integración PostgreSQL con `TEST_DATABASE_URL`).
- `pnpm --filter @geokontrol/web test` — expected: verde.
- `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` — expected: suite completa de API verde.
