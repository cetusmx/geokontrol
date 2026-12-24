---
title: 'Alta por lote, vínculo y repuesto'
type: feature
ticket: '1'
created: '2026-12-17'
status: done
baseline_revision: '098636258e34e0e1e941432c1188e8bd50ad94c7'
route: 'full'
route_source: 'auto'
risk: 'high'
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/epic-dispositivos.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/prd-epic-dispositivos/prd-epic-dispositivos.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/arch-epic-dispositivos.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/story-alta-por-lote-vinculo-y-repuesto.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/contract.yaml'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/EXPERIENCE.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/mockups/dispositivos-1.html'
  - '_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md'
  - '_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md'
  - '_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md'
  - '_bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml'
  - '_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E07-REQ-01, E07-REQ-02, E07-REQ-03, E07-REQ-04, E07-REQ-05, E07-REQ-06, E07-REQ-07, E07-REQ-08, E07-REQ-09, E07-REQ-10, E07-REQ-12, E07-REQ-13, E07-REQ-14, E07-REQ-15, E07-REQ-16, E07-REQ-17, E07-REQ-18, E07-REQ-19, E07-REQ-20, E07-REQ-21, E07-REQ-22, E07-REQ-23, E07-REQ-24, E07-REQ-25, E07-REQ-26, E07-REQ-27, E07-REQ-28, E07-REQ-29, E07-REQ-30, E07-REQ-31, E07-REQ-32, E07-REQ-33, E07-REQ-34, E07-REQ-35, E07-REQ-36, E07-REQ-37, E07-REQ-38, E07-REQ-39, E07-REQ-40

**Problem:** E07 carece de módulo Dispositivos: no hay inventario de localizadores, alta por lote con excepción manual auditada, vínculo/reasignación/repuesto con historial, ni UI/guard de `/dispositivos`.

**Approach:** Implementar S1 de extremo a extremo: migraciones base `202612170002/3` más una migración aditiva reversible para relajar checks de filas rechazadas del lote; API `/api/v1/devices*` con roles, transacciones y savepoints; DTOs/constantes/errores en core; pantalla Inventario, panel de alta y ficha con acciones en web; guard/navegación; pruebas core/API/web/integración PostgreSQL.

## Boundaries & Constraints

**Always:** INV-1 (procedencia conservada), INV-15 (aislamiento del despliegue, sin columna de empresa), INV-17 (telemetría inmutable); AD-2/AD-41/AD-70/AD-72/AD-73/AD-80; las cinco columnas fijadas de `devices` no cambian; E07 nunca escribe `telemetry_points`, `trips`, `trip_planned_routes`, `trip_verdicts`, `geofence_events`, `unit_reporting` ni `company_settings`; autores y horas salen de `request.authUser` y del reloj del servidor.

**Never:** Implementar S2/S3/S4 (salud con refresco, verificación/fotos, línea diaria/job, puerta/fixture) salvo el esquema ya migrado y lecturas mínimas del DTO; editar migraciones aplicadas; tocar el plugin de auth; exponer acciones de escritura al dueño ni a vendedor/administrador; tocar OSRM.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E07-REQ-01..07 | Roles y lectura | supervisor/dueño leen; vendedor/admin o dueño escriben | supervisor administra; dueño lee; resto 403 | 403 FORBIDDEN / guard redirige |
| E07-REQ-08..10,12 | Inventario y refacción | activos, inactivos y sin unidad | activos primero, unit.code, imei; refacción sin vínculo | filtros backend |
| E07-REQ-13..30 | Lote mixto | escaneo/manual, formatos, MCIB0, etiqueta, firmware, SIM, unidad, duplicados | 200 con counts y filas aceptada/rechazada/existente; parcial con savepoint | fila rechazada con reasonCode/reasonText, sin device/vínculo/verificación |
| E07-REQ-21..24 | Firmware y SIM | PATCH con motivo/autor | cambio auditado; sin cambio 409 | DEVICE_NO_CHANGE / DEVICE_INACTIVE |
| E07-REQ-31..40 | Vínculo/reasignación/repuesto/bajas | confirmación, unidad ocupada, historial | vínculo vigente único; cierre con autor/hora/motivo; `devices.unit_id` proyección | DEVICE_CONFIRMATION_REQUIRED / NOT_LINKED / UNIT_NOT_ACTIVE |
| INV-1, INV-17 | Historia intacta | puntos/viajes previos | sin cambios; procedencia `device_id` conservada; triggers rechazan mutación | restrict_violation |

</frozen-after-approval>

## Code Map

- `packages/core/src/schemas.ts` y `errors.ts` -- DTOs, enums, constantes de formato/catálogo y 21 códigos E07.
- `infra/migrations/202612170002_dispositivos_devices.sql`, `202612170003_dispositivos_operations.sql` -- esquema base; añadir `202612170004_dispositivos_intake_schema.sql` para permitir persistir filas rechazadas con captura manual sin confirmar y variante `otra`.
- `apps/api/src/dispositivos/` -- `routes.ts`, `inventory.ts`, `intake.ts`, `links.ts`, `shared.ts`; registrar en `apps/api/src/app.ts`.
- `apps/api/test/support/index.ts` -- añadir las tres migraciones E07 a `MIGRATION_FILES`.
- `apps/web/src/pages/dispositivos/` -- `DispositivosPage.tsx`, `InventoryPanel.tsx`, `BatchIntakePanel.tsx`, `DeviceHealthDrawer.tsx`, helpers.
- `apps/web/src/App.tsx`, `components/RoleShell.tsx`, `lib/api.ts`, encabezados de `MonitoreoPage`, `CombustiblePage`, `AnalisisPage`, `DispatchPage` -- rutas guard, cliente API y navegación Dispositivos.
- Pruebas: `packages/core/test/devices.test.ts`, `apps/api/test/devices.test.ts`, `apps/api/test/integration/e07-dispositivos-s1.test.ts`, `apps/web/test/dispositivos.test.tsx`, ampliación de `apps/api/test/infra.test.ts`.

## Tasks & Acceptance

**Execution:**
- [ ] Migración `202612170004_dispositivos_intake_schema.sql` reversible y registro en `MIGRATION_FILES` -- cubre filas rechazadas auditables.
- [ ] Core: schemas DTO/requests/queries, constantes y códigos de error E07 -- contrato tipado compartido.
- [ ] API Dispositivos: inventario/ficha, alta por lote con savepoint, vínculo/reasignación/repuesto/bajas, firmware/SIM auditados, roles -- S1 backend.
- [ ] Web: cliente API, guard/rutas, navegación, Inventario, alta por lote, ficha y acciones solo supervisor, vista dueño -- S1 UI.
- [ ] Pruebas core/API/UI/integración PostgreSQL incluyendo triggers e historia intacta -- evidencia de aceptación.

**Acceptance Criteria:**
- E07-REQ-12..30: WHEN el supervisor envía un lote mixto, the system shall devolver 200 con conteos y resultado por fila, aceptar válidas y rechazar inválidas sin cancelar el lote ni habilitar verificación.
- E07-REQ-31..40: WHEN el supervisor confirma vínculo/reasignación/repuesto/baja, the system shall registrar autor/hora/motivo e historial, manteniendo un vínculo vigente único y sin tocar puntos ni viajes.
- E07-REQ-01..07: WHEN dueño consulta o supervisor administra, the system shall permitir según rol; vendedor/administrador reciben 403 y la web los redirige.

## Implementation Notes

- Migración nueva `202612170004_dispositivos_intake_schema.sql`: las constraints de coherencia manual y variante permiten persistir filas `rechazada` con origen manual sin confirmar y variante `otra`; el `down` las restaura como `NOT VALID` para no chocar con filas append-only existentes.
- El alta abre una transacción, usa `SAVEPOINT` por fila y persiste la cabecera y todas las filas de resultado al final (el `CHECK` de conteos de la cabecera y los triggers append-only no admiten `UPDATE`).
- `device_links` conserva el historial; `devices.unit_id` se mantiene como proyección y el `eventType` se compone en lectura a partir de `close_reason`, `replaced_device_id` y la relación temporal con el alta.
- UI S1: `/dispositivos` inventario, panel de alta por lote y ficha; pestañas Línea diaria/Puerta Fase 1 y ruta Verificación en sitio quedan protegidas con marcador para S2/S3/S4.
- Pruebas añadidas: `packages/core/test/devices.test.ts`, `apps/api/test/devices.test.ts`, `apps/api/test/integration/e07-dispositivos-s1.test.ts`, `apps/web/test/dispositivos.test.tsx`; se ajustó la lista de columnas de `company_settings` en `e09-catalogos.test.ts` por las dos columnas aditivas de E07 y se añadió la verificación de migraciones E07 en `infra.test.ts`.

## Plan Change Log

## Review Triage Log

## Design Notes

- El alta usa una transacción con `SAVEPOINT` por fila y persiste cabecera/filas al final para respetar el CHECK de conteos y los triggers append-only; las filas rechazadas se auditan sin crear `devices` ni vínculos.
- Los vínculos se cierran solo actualizando `unlinked_at/by/close_reason/replaced_by_device_id`; `devices.unit_id` se mantiene como proyección. `eventType` se compone en lectura a partir de `close_reason`, `replaced_device_id` y la relación temporal con el alta.
- La UI de S2/S3/S4 queda como pestañas/rutas protegidas con marcador, sin llamadas ni lógica fuera de S1.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: sin errores.
- `pnpm build` -- expected: build completo.
- `pnpm --filter @geokontrol/core test` -- expected: verde.
- `pnpm --filter @geokontrol/api test` con `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable` -- expected: verde.
- `pnpm --filter @geokontrol/web test` -- expected: verde.
