---
title: 'Registro automático de localizadores en Traccar'
type: feature
ticket: '5'
created: '2026-12-24'
status: done
baseline_revision: '3a3fbd1c4cc6591c36aa04f50da7b9cb78f6b2f7'
route: 'full'
route_source: 'auto'
risk: 'high'
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/story-registro-automatico-de-localizadores-en-traccar.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/epic-dispositivos.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/prd-epic-dispositivos/prd-epic-dispositivos.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/arch-epic-dispositivos.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/contract.yaml'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/ux-epic-dispositivos.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/EXPERIENCE.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/mockups/dispositivos-1.html'
  - '_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md'
  - '_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md'
  - '_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md'
  - '_bmad-output/initiative-geokontrol/E07-dispositivos/runbook-captura-traza-real-fase-1.md'
  - '_bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml'
  - 'docs/decisions/adr-registro-automatico-de-localizadores-en-traccar.md'
  - 'infra/migrations/202612240001_dispositivos_traccar_sync.sql'
  - 'infra/docker-compose.yml'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E07-REQ-01, E07-REQ-02, E07-REQ-03, E07-REQ-04, E07-REQ-05, E07-REQ-06, E07-REQ-07, E07-REQ-113, E07-REQ-114, E07-REQ-115, E07-REQ-116, E07-REQ-117, E07-REQ-118, E07-REQ-119, E07-REQ-120, E07-REQ-121, E07-REQ-122, E07-REQ-123, E07-REQ-124, E07-REQ-125; INV-15

**Problem:** El alta por lote crea localizadores activos pero no asegura su registro automático en Traccar ni expone el estado de sincronización a supervisor y dueño.

**Approach:** Añadir el job `devices-traccar-sync` cada 60 s con advisory lock `20261224` (reutilizando el cliente interno con `createDevice`), escribir `device_traccar_sync` `pendiente` en el alta aceptada, exponer `traccarSync` aditivo en lecturas de Dispositivos y mostrarlo en inventario, ficha y verificación sin acciones ni reintento manual.

## Boundaries & Constraints

**Always:** INV-15 (aislamiento por despliegue, sin columna de empresa); el alta no depende de Traccar; identidad `uniqueId = IMEI`; `pending` (red/timeout/429/5xx/config ausente) y `error` (4xx/401/409 sin resolver/duplicado GET) se distinguen y se reintentan cada ciclo; lo rechazado nunca crea dispositivo ni fila; la baja no borra en Traccar; `last_error` ≤500 y sin token; dueño solo lectura, vendedor/administrador `403`.

**Never:** editar `202612240001`; agregar migración salvo que falte algo; variables, puertos, servicios, rutas o `POST` nuevos; cambios a `infra/docker-compose.yml` o `.env.example`; cambios en E05, E08, compuerta FMC130/E08, E02/E09; `DELETE /api/devices`; guardar `device.id`/`position.deviceId`; botón de reintento manual o filtro nuevo; implementar FMC003 (`E07-S6`).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E07-REQ-113..118 | Alta y sincronización | Lote con fila aceptada/rechazada/existente; Traccar simulado o caído | Aceptada crea `devices` activo + fila `pendiente` `attempts=0` en la misma transacción; rechazada nada; API sin HTTP; job registra por IMEI en siguiente ciclo; alta no se revierte | Red/timeout/429/5xx/config ausente → `pendiente`; 4xx/401 → `error`; ambos reintentan |
| E07-REQ-114,123 | Idempotencia y conflictos | GET con IMEI existente; POST 409 con relectura con/sin IMEI; GET con duplicado | Existente reconocido sin POST; 409 resuelto con relectura `registrado` o `TRACCAR_CONFLICT_UNRESOLVED`; duplicado `TRACCAR_DUPLICATE_UNIQUE_ID` sin POST ni DELETE | Reintento automático; un fallo no cancela los demás |
| E07-REQ-119,120,122 | Trazabilidad y reintentos | Config ausente; error >500 con token; inactivo; lock ocupado | `attempts`/`last_attempt_at` por intento; `last_synced_at` y `last_error` limpio al registrar; error truncado sin token; inactivos omitidos; lock ocupado omite corrida | Logs JSON sin secretos |
| E07-REQ-121,122,124,125 | Lectura y baja | GET devices/:id, verificación, deactivate, unlink, sin fila de sync | `traccarSync` aditivo sintetizado `pendiente`/0/null si falta fila; baja conserva fila y no borra en Traccar; unlink no toca sync | 403 a vendedor/administrador |
| E07-REQ-06,113,118,119,120,121,122 | UI | Inventario, ficha, verificación y alta con estados y campo ausente | Columna `Traccar` tras Localizador; sección `Sincronización con Traccar`; aviso `role="status"` solo pendiente/error; nota de alta; `sin dato` tolerado; sin botón ni filtro nuevos | Error de refresco conserva última lectura |

</frozen-after-approval>

## Code Map

- `packages/core/src/schemas.ts` — añadir `DEVICE_TRACCAR_SYNC_*`, `DeviceTraccarSyncSchema`, `DeviceTraccarSync` y `traccarSync` a `DeviceInventoryItemSchema` (herencia a `DeviceDetail` y `DeviceVerification.device`).
- `apps/api/src/dispositivos/shared.ts` — `LEFT JOIN device_traccar_sync` en `DEVICE_BASE_SELECT`; mapear `traccarSync` sintetizando `pendiente`/`attempts=0`/null si falta fila; cubre inventario, ficha y verificación (`loadInventoryItemWithDb`).
- `apps/api/src/dispositivos/intake.ts` — insertar fila `device_traccar_sync` `pendiente`/`attempts=0` tras crear `devices` aceptado, dentro de la misma transacción; nunca en rechazada/existente.
- `apps/worker/src/traccar.ts` — añadir `TraccarHttpError` con `status` y método aditivo `createDevice({ name, uniqueId })` (`POST /api/devices`, Bearer, JSON, timeout interno); conservar `listDevices` y sweep.
- `apps/worker/src/jobs/devices-traccar-sync.ts` — nuevo job con advisory lock 20261224, asegurar filas de activos, seleccionar activos no `registrado`, config ausente, GET indexado por `uniqueId`, POST/relectura 409, estados/attempts/timestamps/error sanitizado, sin `DELETE`, logs del contrato.
- `apps/worker/src/daily.ts`, `apps/worker/src/index.ts` — exportar y arrancar el job en el arranque y cada 60 s; apagar timer en shutdown. Reutilizar el `traccar` de `createTraccarFromEnv`.
- `apps/web/src/pages/dispositivos/format.ts` — helpers de etiqueta/tono/error legible de `traccarSync` y aviso de verificación.
- `apps/web/src/pages/dispositivos/InventoryPanel.tsx`, `DeviceHealthDrawer.tsx`, `VerificationPage.tsx`, `BatchIntakePanel.tsx` — columna, sección, aviso y nota de alta; sin reintento ni filtro.
- `_bmad-output/initiative-geokontrol/E07-dispositivos/runbook-captura-traza-real-fase-1.md` — quitar alta manual y explicar registro automático, verificación de `registrado` y diagnóstico `pendiente`/`error`.
- Pruebas: `packages/core/test/devices.test.ts`, `apps/worker/test/devices-traccar-sync.test.ts`, `apps/api/test/integration/e07-dispositivos-s5.test.ts`, `apps/web/test/dispositivos-s5.test.tsx`; actualizar fixtures tipados existentes que construyan `DeviceInventoryItem`.
- No tocar: `infra/migrations/202612240001_dispositivos_traccar_sync.sql`, `infra/docker-compose.yml`, `.env.example`, E05/E08/OSRM, `packages/telemetry`.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/schemas.ts` — constantes, enum, DTO y schema `traccarSync` — contrato compartido aditivo.
- [x] `apps/worker/src/traccar.ts` — error HTTP con estado y `createDevice` aditivo — cliente interno reutilizado.
- [x] `apps/worker/src/jobs/devices-traccar-sync.ts`, `daily.ts`, `index.ts` — job, lock y arranque cada 60 s — registro automático idempotente.
- [x] `apps/api/src/dispositivos/shared.ts`, `intake.ts` — lectura aditiva con síntesis y alta con fila `pendiente` — API sin HTTP ni endpoint nuevo.
- [x] `apps/web/src/pages/dispositivos/format.ts`, `InventoryPanel.tsx`, `DeviceHealthDrawer.tsx`, `VerificationPage.tsx`, `BatchIntakePanel.tsx` — columna, sección, aviso y nota — superficie supervisor/dueño.
- [x] `_bmad-output/initiative-geokontrol/E07-dispositivos/runbook-captura-traza-real-fase-1.md` — actualizar operación y solución de problemas — sin alta manual.
- [x] Pruebas core/worker/API+PostgreSQL/web y actualización de `deferred-work.md` — evidencia de la matriz y diferidos.

**Acceptance Criteria:**
- E07-REQ-113..118: WHEN se acepta una fila del lote, the system shall crear el localizador activo y la fila `pendiente` sin llamar a Traccar, y el worker shall registrarlo por `uniqueId` con token en el siguiente ciclo aunque Traccar falle o falte configuración.
- E07-REQ-114,119,122,123: WHEN el worker procesa activos, the system shall reconocer existentes, resolver 409 con relectura, marcar `error` en 4xx/401/duplicado y `pendiente` en red/timeout/429/5xx/config ausente, reintentando ambos, con intentos, horas y error ≤500 sin token y sin `DELETE`.
- E07-REQ-120,124,125: WHEN una fila se rechaza o un localizador se da de baja o desvincula, the system shall no crear ni borrar en Traccar, conservar la fila de sincronización y omitir inactivos, aplicando a activos FMC130 y futuros sin tocar la compuerta FMC130/E08.
- E07-REQ-01..07,121,122: WHEN supervisor o dueño consultan inventario, ficha, verificación y alta, the system shall mostrar `traccarSync` en solo lectura según contrato, rechazar a vendedor/administrador y limitar al despliegue.

## Implementation Notes

- Migración `infra/migrations/202612240001_dispositivos_traccar_sync.sql`: revisada contra `AD-81` y el contrato v1.1.0; ya cubre tabla, PK/FK, CHECK de estado/intentos/`last_error` ≤500, índice parcial, backfill de todos los `devices` (incluidos inactivos) y `down` reversible sin columna de empresa ni id numérico de Traccar. No se añadió migración nueva ni se editó la aplicada.
- Core: `DEVICE_TRACCAR_SYNC_STATUSES`, `DeviceTraccarSyncSchema`, `DeviceTraccarSync`, `pendingDeviceTraccarSync()`, `deviceTraccarName()`, constantes `DEVICE_TRACCAR_SYNC_*` y códigos `TRACCAR_NOT_CONFIGURED`/`TRACCAR_DUPLICATE_UNIQUE_ID`/`TRACCAR_CONFLICT_UNRESOLVED`; `DeviceInventoryItem.traccarSync` hereda a `DeviceDetail` y `DeviceVerification.device`.
- Worker: `TraccarHttpError` con `status` conserva el mensaje previo y `createDevice({ name, uniqueId })` envía `POST /api/devices` con Bearer, `Content-Type: application/json` y el cuerpo del contrato; el cliente interno no cambia sweep/posiciones. `runDevicesTraccarSync` usa advisory lock `20261224`, asegura filas faltantes de activos, omite inactivos, clasifica GET/POST (red/timeout/429/5xx/config ausente → `pendiente`; 4xx/401, 409 sin resolver, duplicado en GET → `error`), relee GET tras 409, incrementa `attempts`/`last_attempt_at`, fija `last_synced_at`, limpia/sanea `last_error` (≤500, token redactado) y registra los cuatro eventos del contrato sin secretos; nunca llama `DELETE`. Arranca en el arranque y cada 60 s en `apps/worker/src/index.ts` con el `traccar` de `createTraccarFromEnv()`; admite además construcción desde `env` si no se inyecta cliente.
- API: `DEVICE_BASE_SELECT` hace `LEFT JOIN device_traccar_sync` y sintetiza `pendiente`/`attempts=0`/null si falta fila; `createIntakeBatch` inserta la fila `pendiente`/`attempts=0` en la misma transacción al crear un `devices` aceptado y nunca para rechazada/existente. Sin rutas, roles ni `POST` nuevos; `deactivate`/`unlink` ya conservan la fila y no tocan Traccar.
- Web: columna `Traccar` tras `Localizador` con pills y `aria-label`, `sin dato` tolerado y sin filtro/botón nuevos; sección `Sincronización con Traccar` tras Salud con intentos (`0 · sin intentos todavía`), horas locales, mapeo legible de los tres códigos con crudo en mono y notas fija/inactivo; aviso `role="status"` discreto en verificación solo para `pendiente`/`error`; nota de no dependencia de Traccar en el panel y franja del alta.
- Runbook actualizado en secciones 2, 3 y 6: sin alta manual en el panel de Traccar, registro automático por el worker, verificación de `registrado` en inventario/ficha/API y diagnóstico de `pendiente`/`error` con logs/configuración del worker.
- Pruebas añadidas: core 40/40 (incluye constantes/enum/DTO y `lastError` ≤500), worker 103/103 (9 archivos; `devices-traccar-sync.test.ts` cubre alta única, existente, config ausente, red/timeout/429/5xx/401/4xx, 409 resuelto/no resuelto, duplicado GET, reintentos, inactivos, lock ocupado, truncado/token, un fallo no cancela los demás, cero `DELETE`, `createDevice` HTTP), API+PostgreSQL 445/445 y 1 omitida condicional (E08 fixture real), incluida `e07-dispositivos-s5.test.ts` (3 casos: alta/lectura/síntesis/roles, Traccar caído+recuperación+409+duplicado, baja/unlink/inactivos), web 300/300 (18 archivos; `dispositivos-s5.test.tsx` 4 casos).
- Verificación ejecutada el 2026-12-24 (hora local) antes de la revisión: `pnpm -r typecheck` OK (19:29–19:30); `pnpm build` OK (19:39); core 40/40 (19:41:55–19:42:00), telemetry 205/205 (19:41:55–19:42:01), analysis 18/18 (19:42:05–19:42:06), fuel 18/18 (19:41:55–19:42:01), worker 103/103 (19:42:46–19:42:56), web 300/300 (19:42:14–19:43:17), API completa con PostgreSQL desechable en `localhost:55432` 445/445 y 1 omitida condicional (19:43:37–19:47:21). Todo verde tras la última edición de código.
- Diferidos registrados en `_bmad-output/initiative-geokontrol/deferred-work.md`: precisión del texto de `E07-REQ-119` en el PRD de épica y corrección documental de `TRACCAR_TIMEOUT_MS` en contrato/arquitectura (no se toca Compose ni `.env.example` según decisión del dueño).
- Parches de la revisión 2026-12-24 (lentes `adversarial`, `edge-case-hunter`, `verification-gap`): (1) una falla de red/timeout/429/5xx o no-4xx en la relectura `GET` tras `409` queda `pendiente` con el detalle saneado, y solo un `4xx` real queda `error` (sin prefijo engañoso `TRACCAR_CONFLICT_UNRESOLVED`); (2) la actualización de fallo de ciclo se acota a los `device_id` candidatos seleccionados (`ANY($4::uuid[])`) para no tocar altas concurrentes y no pisar `registrado`; (3) `GET` no-4xx (p. ej. `302`) se clasifica como reintentable `pendiente` en lugar de `error`; (4) el cliente interno drena el cuerpo de respuestas no-2xx y del `POST` exitoso para no retener sockets; (5) el log `devices_traccar_sync_crashed` del worker usa `sanitizeTraccarError` con el token del entorno; (6) las pills de sincronización llevan `role="group"` para que el `aria-label` tenga rol semántico válido; (7) los bloques de error tienen `break-words`/`break-all` para errores largos; (8) en localizador inactivo la tarjeta de intentos dice `Sin reintento mientras esté inactivo` (la nota fija requerida se conserva verbatim); (9) el cliente interno usa `DEVICE_TRACCAR_SYNC_TIMEOUT_MS_DEFAULT` y el runbook aclara que Compose no pasa `TRACCAR_TIMEOUT_MS` y aplica el default de 10 000 ms.
- Pruebas de regresión añadidas a la revisión: worker +12 casos (115/115: `registrado` intacto en fallo GET, actualización acotada a candidatos, `GET 302`, relectura 409 con 503/timeout/401/duplicado, log `failed` redactado con unlock/release, fallback de `env`, ciclo completo con `createTraccarClient` y fetch simulado que verifica Bearer/JSON/GET antes de POST/cero DELETE/cuerpos drenados, `GET 401` real, wiring estático del índice); API+PostgreSQL +2 casos (447/447: `lastError` truncado sin token a través de PostgreSQL/API, migración down/up con backfill de activos e inactivos; además se afirma síntesis sin fila en inventario/verificación y `traccarSync` en `error` con `lastError` vía API); web ampliado (300/300: ficha sin campo `traccarSync`, fallback `Error al sincronizar con Traccar.`, copy de inactivo y `role="group"`).
- Verificación posterior a los parches de revisión (2026-12-24, hora local): `pnpm -r typecheck` OK (20:06–20:07); `pnpm build` OK (20:09:03–20:09:31); core 40/40 (20:09:42–20:09:48), telemetry 205/205 (20:09:42–20:09:50), analysis 18/18 (20:10:02–20:10:07), fuel 18/18 (20:09:42–20:09:50), worker 115/115 (20:10:16–20:10:23), web 300/300 (20:09:43–20:10:41), API completa con PostgreSQL desechable en `localhost:55432` 447/447 y 1 omitida condicional (20:10:55–20:14:13). Todo verde.

## Plan Change Log

## Review Triage Log

- 2026-12-24 — revisión de diff `3a3fbd1..2bf2228` con lentes `adversarial`, `edge-case-hunter` y `verification-gap`. Se aplicaron los parches críticos listados en Implementation Notes (clasificación de relectura 409 y GET no-4xx, actualización acotada a candidatos, drenado de cuerpos HTTP, redacción de log de caída, accesibilidad/overflow/copy inactivo, constante de timeout y runbook) más pruebas de regresión. Se difirieron a `deferred-work.md` la vista compacta de inventario (no existe en la base actual) y una prueba de integración runtime del wiring de timers del worker (cubierto por verificación estática). Se mantienen por contrato/verificación de la historia: el conteo de `attempts` en configuración ausente, mostrar tal cual los detalles de error no mapeados y la clasificación por `status` numérico en errores del cliente simulado.

## Design Notes

- El job usa el advisory lock compartido `withAdvisoryLock` con clave 20261224 y un solo client; si el lock está ocupado registra `devices_traccar_sync_skipped` y no consulta ni escribe.
- `TraccarHttpError` conserva el mensaje existente `Traccar respondió <status> en <path>` y añade `status` para clasificar 401/4xx, 409, 429 y 5xx sin parsear mensajes.
- `last_error` se sanea con el token (si el job lo recibe para redacción), se trunca a 500 caracteres y ante vacío usa `Error al sincronizar con Traccar.`.
- El alta y el job nunca llaman `DELETE`; la baja solo cambia `is_active`/`unit_id` y conserva `device_traccar_sync`.

## Verification

**Commands:**
- `pnpm -r typecheck` — expected: sin errores.
- `pnpm build` — expected: build completo.
- `pnpm --filter @geokontrol/core test` — expected: verde.
- `pnpm --filter @geokontrol/telemetry test` — expected: verde.
- `pnpm --filter @geokontrol/worker test` — expected: verde.
- `pnpm --filter @geokontrol/web test` — expected: verde.
- `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` — expected: suite completa de API verde con PostgreSQL desechable en 55432.
