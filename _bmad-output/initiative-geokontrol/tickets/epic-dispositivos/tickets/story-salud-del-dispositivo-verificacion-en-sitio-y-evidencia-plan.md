---
title: 'Salud del dispositivo, verificación en sitio y evidencia'
type: feature
ticket: '2'
created: '2026-12-17'
status: done
baseline_revision: '82c67fb1883dd250e3ea36ca235da08fe1147ec4'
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
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/story-salud-del-dispositivo-verificacion-en-sitio-y-evidencia.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/contract.yaml'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/EXPERIENCE.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/mockups/dispositivos-1.html'
  - '_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md'
  - '_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md'
  - '_bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md'
  - '_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml'
  - '_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml'
  - 'docs/decisions/adr-voltaje-y-firmware-de-localizador-por-extension-aditiva-de-e05.md'
  - 'docs/decisions/adr-foto-comprobante-en-postgresql.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E07-REQ-01, E07-REQ-02, E07-REQ-03, E07-REQ-04, E07-REQ-05, E07-REQ-06, E07-REQ-07, E07-REQ-11, E07-REQ-41, E07-REQ-42, E07-REQ-43, E07-REQ-44, E07-REQ-45, E07-REQ-46, E07-REQ-47, E07-REQ-48, E07-REQ-49, E07-REQ-50, E07-REQ-51, E07-REQ-52, E07-REQ-53, E07-REQ-54, E07-REQ-55, E07-REQ-56, E07-REQ-57, E07-REQ-58, E07-REQ-59, E07-REQ-60, E07-REQ-61, E07-REQ-62, E07-REQ-63, E07-REQ-64, E07-REQ-65, E07-REQ-66, E07-REQ-67, E07-REQ-68, E07-REQ-69, E07-REQ-70, E07-REQ-71, E07-REQ-72, E07-REQ-73, E07-REQ-74, E07-REQ-75, E07-REQ-76, E07-REQ-77, E07-REQ-78; OKR-3

**Problem:** E07-S1 dejó inventario, alta y vínculos, pero la salud sólo se refresca al abrir, no hay costura de voltaje/firmware en E05, faltan los parámetros de radio/fase editables por el administrador y la verificación en sitio con fotos, firma y revisión del mismo día aún no existe.

**Approach:** Completar E07-S2 de extremo a extremo reutilizando las migraciones aplicadas: extensión aditiva de telemetría E05 (AD-71), extensión aditiva de parámetros E05/E09 (AD-76), endpoints y dominio de salud/config/verificación/fotos/revisión con inmutabilidad existente (AD-74/75), refresco web de 45 s y vistas de verificación/evidencia/revisión, con pruebas de core, telemetría, API, integración PostgreSQL y web.

## Boundaries & Constraints

**Always:** INV-2 (hora UTC/origen), INV-15 (aislamiento por despliegue, sin columna de empresa) e INV-17 (puntos de telemetría inmutables); AD-70/71/74/75/76/80; las cinco columnas fijadas de `devices` no cambian; E07 nunca escribe `telemetry_points`, `unit_reporting`, `geofence_events`, `trip_verdicts` ni `company_settings`; autores y horas salen de la sesión y del reloj del servidor; firmas, fotos bloqueadas y defectos son inmutables; correcciones posteriores son filas nuevas `posterior`; el refresco de salud es cada 45 s sólo con pestaña visible, sin SSE nuevo; apertura y rechazo de roles según contrato.

**Never:** Implementar E07-S3 (job de línea diaria, escalamientos, acuse, tablero) ni E07-S4 (puerta Fase 1 y fixture); editar migraciones aplicadas; crear una segunda ingesta o búfer de Traccar; exponer URL pública de fotos; permitir escritura al dueño; aceptar autores del cuerpo; tocar OSRM.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E07-REQ-11,45,49,55 | Seam E05 voltaje/firmware | Sobre Traccar con/sin `attributes.power` y `softwareVersion`; punto atrasado | Mapeo opcional sin cuarentena; `telemetry_points.voltage_v`; proyección `last_voltage_*`/`last_reported_firmware*` sólo avanza por `origin_time`; firmware registrado intacto | Atributos ausentes/inválidos => null; nunca cuarentena |
| E07-REQ-41..56 | Salud y refresco | Dueño/supervisor lee inventario/ficha; datos faltantes; `unit_reporting` ausente; pestaña visible/oculta | Campos con `null`/«sin dato», antigüedad contra `serverTime`, km/h, SIM ICCID/estado, metadatos y fotos; refresco 45 s visible, pausa/oculto, relectura al volver; sin SSE ni escrituras | 403 vendedor/admin; error de refresco conserva última lectura + Reintentar |
| E07-REQ-57..67 | Verificación en sitio | Inicio, `GET` sin escribir, lecturas 12/24 V y firmware, pasos 1/2/4/5 contra E05/telemetría/config | 5 pasos ordenados 1..5 con estado/hechos/causa; paso 1 <120 s; paso 2 Haversine vs radio; paso 3 rangos; paso 4 cambio desde `started_at`; paso 5 unidad/jornada UTC ±300 s; firma sólo con 5 aprobados+2 fotos+firmware | 409 `DEVICE_VERIFICATION_INCOMPLETE` con `fields.missing`; fallo de paso muestra causa de la hoja |
| E07-REQ-68..72 | Evidencia y firma | Fotos JPEG/PNG/WebP <=10 MiB, tipo mágico inválido, >10 MiB, reemplazo antes/después de firmar; roles | `PUT/GET /devices/:id/photos/:kind` autenticado, sha256, autor/hora, `locked_at` al firmar, cabeceras no-store/nosniff/inline; firma guarda `installed_by`/`signer_name` de sesión y `signed_at` servidor | 415/413/400/404/409 `DEVICE_PHOTO_LOCKED`; vendedor/admin 403; dueño lee |
| E07-REQ-73..78 | Revisión del mismo día | Revisiones: mismo revisor normalizado, otro día, sin/con defectos corregidos/sin corregir, corrección posterior | Snapshot de pantalla; revisor capturado distinto, `recorded_by` sesión, `revision_dia` con autor/hora; `sin_corregir` bloquea; revisión y defectos inmutables; `posterior` no cuenta para puerta | 409 `DEVICE_REVIEW_REVIEWER_SAME_AS_INSTALLER`/`NOT_SAME_DAY`/`INCOMPLETE`/`ALREADY_SIGNED`/`NOT_AVAILABLE` |
| E07-REQ-61,80,98 (aditivo E05/E09) | Parámetros admin | GET/PUT `/admin/seguimiento/parametros` con campos nuevos omitidos/presentes; panel E09 | `deviceCityRadiusKm` 1..1000 default 100, `deviceGatePhase` fase_1/fase_2_plus default fase_1; omitidos conservan valor; `corralonExpectedArrival` rotulado cierre; opción fase_2_plus deshabilitada con nota OQ-E07-2; E07 lee con `GET /devices/settings` | 400 VALIDATION_ERROR con campo; auditoría existente; supervisor/dueño 403 en admin |

</frozen-after-approval>

## Code Map

- `packages/core/src/schemas.ts`, `packages/core/src/errors.ts` -- sumar DTOs/requests/constantes E07-S2 (verificación, pasos, fotos, settings), extender `AdminTrackingSettings`/`UpdateTrackingSettingsRequest` con radio/fase opcionales; 21 códigos ya existen.
- `infra/migrations/202612170002..004` -- ya contienen `telemetry_points.voltage_v`, columnas de `devices`/`company_settings`, tablas y triggers de verificación/fotos/revisión; no se edita migración aplicada. No hace falta migración nueva salvo hallazgo real.
- `packages/telemetry/src/traccar.ts`, `normalize.ts` -- extender `TelemetryEvent` con `voltageV`/`firmware` opcionales, mapear `attributes.power`/`softwareVersion`, insertar `voltage_v`, proyectar en `touchDevice` por `origin_time`.
- `apps/api/src/admin/tracking-settings-routes.ts` -- mapear defaults/campos nuevos y UPSERT que conserva valor actual cuando falta; consulta `GET /admin/seguimiento` incluye ambos.
- `apps/api/src/dispositivos/` -- ampliar `routes.ts` con settings, verificación, review/corrections y fotos; `shared.ts` cargar fotos reales y exponer helper de item; nuevos `settings.ts`, `verification.ts`, `evaluation.ts`, `photos.ts`, `photo.ts` (validación binaria patrón `fuel/photo.ts` con límite 10 MiB).
- `apps/api/src/app.ts` -- traducir 413/415 de `/api/v1/devices/:id/photos/:kind` a `DEVICE_PHOTO_TOO_LARGE`/`DEVICE_PHOTO_UNSUPPORTED_TYPE`.
- `apps/api/test/support/index.ts` -- `MIGRATION_FILES` ya incluye 202612170002..004; sin cambio.
- `apps/web/src/pages/dispositivos/` -- `InventoryPanel.tsx` refresco 45 s visible/pausa/relectura y error conservando lectura; `DeviceHealthDrawer.tsx` frescura, fotos autenticadas y metadatos; nuevo `VerificationPage.tsx` (5 pasos, lecturas, fotos, firma, revisión, solo lectura dueño); `DispositivosPage.tsx` conecta ruta de verificación.
- `apps/web/src/pages/admin/TrackingSettingsPanel.tsx` -- tarjetas de radio y fase, opción fase_2_plus deshabilitada con nota OQ-E07-2, rótulo de hora de cierre.
- `apps/web/src/lib/api.ts`, `apps/web/src/pages/dispositivos/format.ts` -- métodos y tipos de verificación/fotos/settings y formato de frescura.
- Pruebas: `packages/core/test/devices.test.ts`, `packages/telemetry/test/{traccar,normalize}.test.ts`, `apps/api/test/devices.test.ts` (evaluación pura), `apps/api/test/tracking-settings.test.ts` (ajustar doble/expectativas), `apps/api/test/integration/e07-dispositivos-s2.test.ts`, `apps/web/test/dispositivos.test.tsx`/nuevo S2, `apps/web/test/admin-seguimiento.test.tsx`, fixtures de `analisis.test.tsx`/`app.test.tsx` si requieren campos nuevos.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/schemas.ts` -- DTOs/schemas/constantes de salud, verificación, fotos, settings y campos admin aditivos -- contrato tipado.
- [x] `packages/telemetry/src/{traccar,normalize}.ts` -- costura aditiva voltaje/firmware y proyección por `origin_time` -- AD-71.
- [x] `apps/api/src/admin/tracking-settings-routes.ts` -- radio/fase aditivos con omisiones que conservan valor -- AD-76.
- [x] `apps/api/src/dispositivos/*` y `apps/api/src/app.ts` -- settings, evaluación determinista, reading/sign/review/corrections, fotos autenticadas y bloqueo, fotos en inventario/ficha -- AD-74/75.
- [x] `apps/web/src/pages/dispositivos/*`, `apps/web/src/pages/admin/TrackingSettingsPanel.tsx`, `apps/web/src/lib/api.ts` -- refresco 45 s, verificación/evidencia/revisión, solo lectura dueño y panel admin -- UX E07.
- [x] Pruebas core/telemetría/API/integración PostgreSQL (triggers de inmutabilidad y 403 de fotos) y web (refresco con temporizador, flujos de verificación/revisión, panel admin) -- evidencia de aceptación.
- [x] `_bmad-output/initiative-geokontrol/deferred-work.md` -- registrar diferidos/OQ-E07-3 si aplica -- trazabilidad.

**Acceptance Criteria:**
- E07-REQ-45/49/11: WHEN llega un sobre Traccar con `power`/`softwareVersion`, the system shall persistir `voltage_v` y proyectar salud sin cuarentenar ni pisar firmware registrado, avanzando sólo por `origin_time`.
- E07-REQ-41..56: WHEN supervisor o dueño abre Dispositivos, the system shall mostrar salud completa con «sin dato», refrescar cada 45 s sólo visible, pausar al ocultarse y releer al volver sin SSE ni escrituras.
- E07-REQ-57..67: WHEN el supervisor inicia y completa la verificación, the system shall evaluar 5 pasos ordenados y sólo firmar con 5 aprobados, 2 fotos y firmware; con fallo responde 409 con campos faltantes.
- E07-REQ-68..78: WHEN se suben/firman fotos, instalación y revisión, the system shall bloquear e impedir mutaciones sobre firmado, exigir segunda persona distinta del mismo día y corregir defectos sin editar lo firmado.
- E07-REQ-61/80/98: WHEN el administrador edita parámetros, the system shall guardar radio/fase opcionales conservando omitidos, con panel que deshabilita fase_2_plus y rotula la hora de cierre.

## Implementation Notes

- No se agregó migración nueva: las migraciones `202612170002`, `202612170003` y `202612170004` ya cubrían `telemetry_points.voltage_v`, las columnas aditivas de `devices`/`company_settings`, las tablas de verificación/fotos/revisión y los triggers de inmutabilidad; la suite de integración las aplica arriba/abajo.
- La evaluación pura vive en `apps/api/src/dispositivos/evaluation.ts`; `verification.ts` reúne hechos de `devices`, `telemetry_points` y `company_settings` y reutiliza la lectura de inventario/ficha para el DTO `device`.
- Fotos: `apps/api/src/dispositivos/photo.ts` replica el patrón de validación binaria de E04 con límite propio de 10 MiB y `apps/api/src/app.ts` traduce `413`/`415` de `/api/v1/devices/:id/photos/:kind` a `DEVICE_PHOTO_TOO_LARGE`/`DEVICE_PHOTO_UNSUPPORTED_TYPE`.
- `PUT verification/readings` actualiza `devices.last_voltage_*` con origen `sitio` usando la lectura de motor encendido si existe (si no, la de apagado); al firmar se repite la proyección y se audita el cambio de firmware con motivo «Verificación en sitio».
- La UI de verificación usa `AuthenticatedPhoto` para vista previa con `GET` autenticado y fallback a `FileReader` cuando el entorno no ofrece `URL.createObjectURL`; el refresco de salud pausa con `visibilitychange` y conserva la última lectura ante error.
- Se ajustaron pruebas existentes de E05/S1/E09 (arreglos esperados de inserción/touch de telemetría, fixtures de parámetros del panel web y expectativas de campos aditivos) sin cambiar su comportamiento.
- Pruebas ejecutadas: core 35/35, telemetry 204/204, analysis 18/18, fuel 18/18, worker 74/74, web 276/276 y API 423/423 (incluida la integración PostgreSQL completa contra `gktest` en el puerto 55432).

## Plan Change Log

## Review Triage Log

## Design Notes

- La evaluación de pasos será una función pura en `evaluation.ts` (entrada: ahora, settings, último punto válido, centro, lecturas/borrador, pares de ignición, punto de jornada) y la capa SQL sólo reúne hechos; así se prueba cada caso de borde sin base.
- Fotos reutilizan el patrón binario de E04 (`addContentTypeParser` por media type, `preParsing` para tipo/tamaño, `bodyLimit`) con códigos y límite propios de E07 (10 MiB), `sha256`, `locked_at` al firmar.
- La salud del inventario/ficha ya lee `devices.last_voltage_*`, último punto E05 y `unit_reporting`; sólo se añade la carga real de metadatos de fotos y el refresco en UI.
- `PUT readings` actualiza `devices.last_voltage_*` con fuente `sitio` usando la lectura preferida (encendido, si existe; si no, apagado) sin tocar `telemetry_points`; al firmar se repite la proyección y se audita firmware si difiere.
- Revisión: normalización de revisor `trim`+colapso de espacios+minúsculas; fecha local con `getTodayInTimezone(appTimezone)` y `to_char(local_date)`; snapshot toma salud/telemetría al firmar.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: sin errores.
- `pnpm build` -- expected: build completo.
- `pnpm --filter @geokontrol/core test` -- expected: verde.
- `pnpm --filter @geokontrol/telemetry test` -- expected: verde.
- `pnpm --filter @geokontrol/api test` -- expected: verde.
- `pnpm --filter @geokontrol/web test` -- expected: verde.
- `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` -- expected: suite completa verde incluyendo integración PostgreSQL.
