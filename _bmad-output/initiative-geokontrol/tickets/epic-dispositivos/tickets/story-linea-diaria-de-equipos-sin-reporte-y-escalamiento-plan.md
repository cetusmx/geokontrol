---
title: 'Línea diaria de equipos sin reporte y escalamiento'
type: feature
ticket: '3'
created: '2026-12-18'
status: done
baseline_revision: '1c3b411f7a5dcb9cac106c24351c83ac5baa8aba'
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
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/story-linea-diaria-de-equipos-sin-reporte-y-escalamiento.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/contract.yaml'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/EXPERIENCE.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/mockups/dispositivos-2.html'
  - '_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md'
  - '_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md'
  - '_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md'
  - '_bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml'
---

<frozen-after-approval reason="human-owned intent - do not modify unless human renegotiates">

## Intent

**Traces:** E07-REQ-01, E07-REQ-02, E07-REQ-03, E07-REQ-04, E07-REQ-05, E07-REQ-06, E07-REQ-07, E07-REQ-10, E07-REQ-79, E07-REQ-80, E07-REQ-81, E07-REQ-82, E07-REQ-83, E07-REQ-84, E07-REQ-85, E07-REQ-86, E07-REQ-87, E07-REQ-88, E07-REQ-89, E07-REQ-90, E07-REQ-91, E07-REQ-92, E07-REQ-93, E07-REQ-94, E07-REQ-95; INV-15; OKR-3

**Problem:** E07-S1/S2 ya cubren inventario, vínculo, salud y verificación, pero falta el job de cierre de jornada que emita la línea diaria inmutable, el escalamiento consecutivo con acuse del supervisor y su lectura en Dispositivos y `/monitoreo`.

**Approach:** Implementar E07-S3 de extremo a extremo reutilizando las tablas `device_daily_*` ya migradas: job worker `devices-daily-line` (60 s, lock `20261222`), API de línea/histórico/escalaciones/acuse/board-summary, pestaña `/dispositivos/linea-diaria` y tarjeta/franja en `/monitoreo` con relectura de 60 s sin SSE nuevo.

## Boundaries & Constraints

**Always:** INV-15 (aislamiento del despliegue); AD-76/AD-77/AD-80; E07 nunca escribe `telemetry_points`, `unit_reporting`, `geofence_events`, `trip_verdicts`, `trips`, `device_links` ni `company_settings`; la línea diaria es snapshot inmutable/append-only por `close_date` y no se recalcula ni corrige ante puntos atrasados (OQ-E07-1); el cierre usa `APP_TIMEZONE` y `company_settings.corralon_expected_arrival`; autores y horas de acuse salen de la sesión y del reloj del servidor; solo el supervisor acusa, el dueño lee; sin SMS, correo ni push (D-8); `/monitoreo` no abre SSE nuevo ni toca el flujo de E05.

**Never:** Implementar E07-S4 (puerta Fase 1, semáforo y fixture); editar migraciones aplicadas; recalcular o actualizar líneas emitidas; añadir proveedores de mensajería o rutas de E05; permitir escritura al dueño o acceso a vendedor/administrador.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E07-REQ-10,79,80,81,82 | Job al cierre | `APP_TIMEZONE=America/Mexico_City`, cierre 20:00 o configurado; equipos activos de unidades activas con/sin punto en `(closed_at-24h, closed_at]`, nunca reportado, punto previo a ventana, refacción, unidad/localizador inactivo | Genera ayer si falta y hoy tras el cierre; `closed_at` local convertido a UTC; `window_start=closed_at-24h`; incluye nunca reportados; excluye refacciones/inactivos; idempotente por `close_date` bajo lock `20261222` | Un fallo revierte la transacción y el siguiente ciclo reintenta |
| E07-REQ-83,84,85,86,87 | Lectura e histórico | Línea con ítems, línea vacía, fecha sin línea, hoy antes del cierre, sin histórico, fecha inválida/futura, punto atrasado posterior | `GET /daily-line` por `date` o última generada: `generada` con ítems/instantáneas/antigüedad/escalado o `empty=true`; `no_generada` con `scheduledCloseAt`, `latestCloseDate`, `hasAnyLine`; nunca recalcula | `400 VALIDATION_ERROR` con `fields.date` |
| E07-REQ-88..95 | Escalamiento y acuse | Mismo `device_id` en dos líneas consecutivas; tercer día tras acuse; aviso atendido; dueño; tablero con/sin pendientes | Segunda línea marca `escalated=true` y crea aviso `pendiente` con `previous_close_date=close_date-1`; reincidencia crea fila nueva; acuse solo supervisor guarda autor/hora; dueño sin acuse; tablero/franja solo con pendientes; sin canales externos | `404 DEVICE_ESCALATION_NOT_FOUND`, `409 DEVICE_ESCALATION_ALREADY_ACKNOWLEDGED`, `403 FORBIDDEN` |
| E07-REQ-01..07,83,89,93 | Roles y tablero | Sesiones de los cuatro roles en rutas API y web; `/monitoreo` con foco/visibilidad/error | Supervisor y dueño leen; dueño sin botón de acuse; vendedor/administrador `403` y redirección; `/monitoreo` relee al abrir, enfocar y cada 60 s visible, conserva última lectura y ofrece `Reintentar` | Redirección web por `REDIRECT_MAP`; error conserva última lectura |

</frozen-after-approval>

## Code Map

- `infra/migrations/202612170003_dispositivos_operations.sql` -- ya crea `device_daily_lines` (PK `close_date`, CHECK ventana, trigger append-only), `device_daily_line_items` (UNIQUE fecha/device, CHECK never_reported, trigger append-only) y `device_daily_line_escalations` (UNIQUE device/date, CHECK consecutivo y acuse, guard pendiente→atendido). No requiere migración nueva si se inserta cabecera con conteos finales; no editar aplicadas.
- `packages/core/src/schemas.ts`, `analysis.ts` -- añadir DTOs/enums/constantes E07-S3 (`DeviceDailyLine`, `DeviceDailyLineItem`, `DeviceEscalation`, `DeviceEscalationList`, `DeviceBoardSummary`, queries/params) y helper de hora local→UTC; reutilizar `getTodayInTimezone`, `addCalendarDays`, `isValidCalendarDate`, `DeviceUnitRefSchema`, `DeviceActorRefSchema`. `packages/core/src/errors.ts` ya tiene códigos nuevos.
- `apps/worker/src/jobs/device-daily-line.ts`, `daily.ts`, `index.ts` -- nuevo job `devices-daily-line`: lock local `20261222`, intervalo 60 s, lee `close_time` con `loadTrackingSettings`, candidatas ayer/hoy, transacción por fecha, `INSERT ... ON CONFLICT (close_date) DO NOTHING`, ítems/escalamientos y conteos; exportar en `daily.ts` y arrancar en `index.ts` bajo `setInterval`.
- `apps/api/src/dispositivos/daily-line.ts`, `routes.ts` -- lecturas con `withRepeatableReadReadOnly`, acuse transaccional, reglas de fecha futura/validación, mapeo a DTOs; registrar `GET /daily-line`, `GET /escalations`, `POST /escalations/:id/ack`, `GET /board-summary` antes de `/:id`; `GET /settings` ya existe.
- `apps/web/src/pages/dispositivos/DailyLinePanel.tsx`, `DispositivosPage.tsx`, `format.ts` -- pestaña `/dispositivos/linea-diaria` con `?date=`, estados línea con equipos/vacía/no generada/carga/error, avisos y acuse en línea solo supervisor; reemplazar marcador de S1.
- `apps/web/src/pages/monitoreo/DeviceBoardPanels.tsx`, `MonitoreoPage.tsx`, `apps/web/src/lib/api.ts` -- tarjeta compacta (hasta 5 filas, enlace a línea completa, vacío/no generada/carga/error+Reintentar) y franja `alert-banner-warn` de pendientes; relectura al abrir/foco/cada 60 s visible conservando última lectura; tipos/métodos API.
- Pruebas: `packages/core/test/devices.test.ts`, `apps/api/test/device-daily-line.test.ts`, `apps/worker/test/device-daily-line.test.ts`, `apps/api/test/integration/e07-dispositivos-s3.test.ts`, `apps/web/test/dispositivos-s3.test.tsx`, `apps/web/test/monitoreo.test.tsx` (aserción de temporizadores de 60 s ajustada sin cambiar E05), prueba estática sin SMS/correo/push/HTTP en worker.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/schemas.ts` -- DTOs, enums, constantes, queries y helper de cierre local→UTC -- contrato tipado compartido.
- [x] `apps/worker/src/jobs/device-daily-line.ts`, `apps/worker/src/daily.ts`, `apps/worker/src/index.ts` -- job idempotente `devices-daily-line` cada 60 s con lock `20261222` -- generación al cierre.
- [x] `apps/api/src/dispositivos/daily-line.ts`, `apps/api/src/dispositivos/routes.ts` -- endpoints de línea, histórico, escalaciones, acuse y board-summary con roles y errores del contrato -- backend E07-S3.
- [x] `apps/web/src/pages/dispositivos/DailyLinePanel.tsx`, `DispositivosPage.tsx`, `format.ts`, `apps/web/src/lib/api.ts`, `apps/web/src/pages/monitoreo/DeviceBoardPanels.tsx`, `MonitoreoPage.tsx` -- UI de línea diaria y tablero con refresco 60 s sin SSE -- superficie supervisor/dueño.
- [x] Pruebas core/worker/API/web e integración PostgreSQL con reloj/zona controlados, punto atrasado y triggers append-only -- evidencia de aceptación.
- [x] `_bmad-output/initiative-geokontrol/deferred-work.md` -- registrar OQ-E07-1 y hallazgos no bloqueantes -- trazabilidad.

**Acceptance Criteria:**
- E07-REQ-79/80/81/82: WHEN pasa la hora de cierre en `APP_TIMEZONE`, the system shall emitir una línea por `close_date` con equipos activos de unidades activas sin punto aceptado en las 24 h previas, incluyendo nunca reportados y excluyendo refacciones e inactivos, de forma idempotente.
- E07-REQ-86/87: WHEN se consulta una fecha o la última línea, the system shall devolver la fotografía guardada sin recalcularla, distinguiendo línea vacía explícita de línea no generada.
- E07-REQ-88/89/91/92/93/94: WHEN el mismo equipo aparece en dos líneas consecutivas, the system shall crear un aviso pendiente para supervisor y dueño, permitir acuse solo al supervisor con autor y hora y generar un aviso nuevo en la reincidencia.
- E07-REQ-01..07/83/90: WHEN supervisor o dueño abre Dispositivos o `/monitoreo`, the system shall mostrar línea y avisos según rol, sin canales externos ni SSE nuevo, rechazando vendedor y administrador.

## Implementation Notes

- No se añadió migración nueva: `infra/migrations/202612170003_dispositivos_operations.sql` ya define `device_daily_lines` (PK `close_date`, CHECK `window_start = closed_at - interval '24 hours'`, trigger append-only), `device_daily_line_items` (UNIQUE fecha/device, CHECK de coherencia nunca reportado/edad, trigger append-only) y `device_daily_line_escalations` (UNIQUE device/date, CHECK consecutivo y acuse, guard pendiente→atendido). Los triggers existentes prueban `append-only` en la integración.
- La cabecera append-only se inserta con `item_count`/`escalated_count` finales calculados antes del insert y `ON CONFLICT (close_date) DO NOTHING RETURNING close_date`; si la cabecera ya existía no se escriben ítems ni escalamientos. El worker mantiene una transacción por `close_date` dentro del advisory lock local `20261222`.
- `packages/core` añade DTOs/enums/constantes/queries de E07-S3 y `localWallClockToUtc(date, HH:MM, timezone)` con punto fijo para DST; reutiliza `addCalendarDays`, `getTodayInTimezone`, `isValidCalendarDate` y los códigos de error ya presentes.
- `apps/worker/src/jobs/device-daily-line.ts` lee `company_settings.corralon_expected_arrival` con `loadTrackingSettings`, genera ayer si falta y hoy cuando la hora local ya pasó el cierre, calcula `closed_at` y `window_start`, consulta el último punto aceptado por `device_id` con `origin_time <= closed_at`, incluye nunca reportados, excluye refacciones/unidades inactivas/localizadores inactivos y crea el aviso para los `device_id` presentes en `close_date - 1`.
- `apps/api/src/dispositivos/daily-line.ts` expone `GET /daily-line`, `GET /escalations`, `POST /escalations/:id/ack` (solo supervisor, `FOR UPDATE` transaccional) y `GET /board-summary` con lecturas `REPEATABLE READ READ ONLY`; `GET /devices/settings` ya existía de S2 y queda cubierto por las pruebas de E07-S3.
- La UI entrega `DailyLinePanel` en `/dispositivos/linea-diaria?date=...` (estados con equipos, vacía explícita, no generada, sin histórico, carga, error y sin permiso; avisos y acuse en línea solo supervisor) y `DeviceBoardPanels` en `/monitoreo` (tarjeta compacta hasta 5 filas con enlace a la línea completa, vacío/no generada/carga/error+Reintentar, franja `alert-banner-warn` solo con pendientes, dueño en solo lectura). La relectura es al abrir, al enfocar y cada 60 s con pestaña visible; conserva la última lectura si falla y no abre un SSE nuevo.
- Pruebas añadidas: `packages/core/test/devices.test.ts`, `apps/worker/test/device-daily-line.test.ts`, `apps/api/test/device-daily-line.test.ts`, `apps/api/test/integration/e07-dispositivos-s3.test.ts`, `apps/web/test/dispositivos-s3.test.tsx` (incluye prueba estática de ausencia de SMS/correo/push y de HTTP en el job).
- Verificación ejecutada el 2026-12-18 (`America/Mexico_City`): `pnpm -r typecheck` OK; `pnpm build` OK; core 37/37 (11:50/12:15), telemetry 205/205 (12:15), analysis 18/18 (12:16), fuel 18/18 (12:16), worker 78/78 (11:50/12:17), web 285/285 (12:04–12:06), API completa con PostgreSQL desechable `gktest` en `localhost:55432` 433/433 (12:06–12:15, incluye `e07-dispositivos-s3.test.ts` 5/5 a las 11:58). Todo verde.
- Diferidos registrados en `_bmad-output/initiative-geokontrol/deferred-work.md`: OQ-E07-1 sin corrección de líneas emitidas; `unit_is_active` no congelado en el ítem; colisión de la llave de advisory lock `20261222` con `analysis-reconcile` (se respeta la llave del contrato); E07-S4 fuera de alcance.
- Parches de revisión aplicados el 2026-12-18: el worker comparte constantes de `@geokontrol/core`, filtra `telemetry_points.source='localizador'` y aísla fallos por fecha para no bloquear la otra línea y reintentar; la UI valida fecha futura/inválida y conserva el selector en error, evita mostrar la línea anterior bajo otra fecha, invalida lecturas en vuelo tras acuse, distingue carga/error de avisos y usa la zona devuelta por la API al formatear horas; se añadieron pruebas de DST, último punto, unidad inactiva posterior, error/reintento de avisos/acuse/tablero y del temporizador de E05.

## Plan Change Log

## Review Triage Log

## Design Notes

- La cabecera `device_daily_lines` es append-only: el job calcula ítems y escalamientos antes de insertar la cabecera con `item_count`/`escalated_count` finales y `ON CONFLICT (close_date) DO NOTHING`, luego inserta ítems y avisos en la misma transacción; si la cabecera ya existía no escribe nada.
- La ventana es `(closed_at - 24 h, closed_at]` sobre `telemetry_points` por `device_id` con `origin_time <= closed_at`; un punto anterior a la ventana deja `neverReported=false` con antigüedad `closed_at - last_seen_at`; sin punto alguno `neverReported=true`.
- El acuse usa `SELECT ... FOR UPDATE` en transacción y actualiza solo `pendiente→atendido` con autor de `request.authUser` y hora del servidor; el trigger de base respalda la coherencia.
- `/monitoreo` agrega una lectura independiente `GET /api/v1/devices/board-summary` al abrir, en `focus` y cada 60 s con pestaña visible; un error conserva la última lectura y muestra `Reintentar`; no crea otro `EventSource`.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: sin errores.
- `pnpm build` -- expected: build completo.
- `pnpm --filter @geokontrol/core test` -- expected: verde.
- `pnpm --filter @geokontrol/worker test` -- expected: verde.
- `pnpm --filter @geokontrol/api test` -- expected: verde.
- `pnpm --filter @geokontrol/web test` -- expected: verde.
- `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` -- expected: suite completa verde incluyendo integración PostgreSQL.
