---
title: 'Cola offline, GPS de respaldo y sincronización'
type: feature
ticket: story-cola-offline-gps-de-respaldo-y-sincronizacion
created: '2026-12-25'
status: done
baseline_revision: '51b9740'
route: full
route_source: auto
risk: high
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/prd-epic-entrega-firmada/prd-epic-entrega-firmada.md
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/arch-epic-entrega-firmada.md
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/ux-epic-entrega-firmada.md
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/mockups/entrega-movil.html
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md
  - docs/decisions/adr-cola-offline-movil-y-descarte-por-instruccion.md
  - docs/decisions/adr-e03-sincronizacion-normalizador-e05-y-cierre-sugerido.md
  - infra/migrations/202612260001_mobile_devices.sql
  - infra/migrations/202612260002_delivery_evidence.sql
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada.md
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/mockups/telefonos-web.html
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/contract.yaml
  - docs/decisions/adr-evento-de-entrega-append-only-y-evidencia-en-postgresql.md
  - docs/decisions/adr-stack-movil-expo-distribucion-interna-y-version-minima.md
  - infra/migrations/202612260005_mobile_single_phone_and_clock_audit.sql
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E03-REQ-46, E03-REQ-47, E03-REQ-48, E03-REQ-49, E03-REQ-50, E03-REQ-51, E03-REQ-52, E03-REQ-53, E03-REQ-54, E03-REQ-55, E03-REQ-56, E03-REQ-57, E03-REQ-58, E03-REQ-59, E03-REQ-60, E03-REQ-61, E03-REQ-62, E03-REQ-63, E03-REQ-64, E03-REQ-65, E03-REQ-66, E03-REQ-92, INV-1, INV-2, INV-6, INV-11, INV-13, INV-14, INV-15, INV-17, OKR-1

**Problem:** La sincronización móvil de E03-S2 solo cubre firmas y eventos; faltan los puntos GPS de respaldo con normalizador E05 y auditoría de reloj, los acuses de descarte, el reporte de cola y la cola offline completa con GPS, lotes, reintentos y avisos de almacenamiento en la app.

**Approach:** Ampliar core/API/mobile para `points[]` (vía `normalizeAndStore` y helper post-commit compartido), `discardAcks[]` y `queue-status`; añadir captura GPS de respaldo y sincronización iterativa con backoff/descartes en `apps/mobile`, reutilizando SQLite y sin ETA/OSRM/alertas.

## Boundaries & Constraints

**Always:** INV-1 fuente `telefono`; INV-2 hora corregida `capturedAt + (serverNow - deviceNow)` con crudo y `clock_offset_ms` auditados en `mobile_point_clock_audit`; INV-6 atrasados sin ruido; INV-11/INV-13 sin OSRM/ETA/alertas en app; INV-14 UUIDv7 y deduplicación sin duplicar; INV-15 aislamiento por despliegue; INV-17 solo `normalizeAndStore` escribe telemetría y efectos post-commit de E05 se ejecutan una vez; precisión >100 m `valid=false`; localizador preferido a <90 s/50 m; viaje cerrado/congelado sigue sincronizando y cancelado rechaza; presupuesto 20 MiB con aviso 80 %, bloqueo 95 %/`SQLITE_FULL`, borrador editable y nada descartado en silencio; descarte solo por instrucción `hasta quantity` orden `captured_at ASC, id ASC` con acuse; app sin botón de descarte.

**Never:** E03-S4 (mostrador/foto de documento), E03-S5 (`closeSignals` y corrección de tripulación); tocar E05/E08/E07/E04, `apps/worker` ni compuerta FMC130/E08; editar migraciones aplicadas; segundo normalizador o escritura directa de `telemetry_points`/`geofence_events`/`trip_verdicts`; cerrar viajes, cambiar estados de pedidos o `trip_planned_routes`; cuentas/sesión de operador.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E03-REQ-46..53, INV-14 | Cola offline/reintentos | Lote mixto offline, reintento, error permanente, 5xx | UUIDv7 local; estados por elemento/contador; auto/manual; reintento sin duplicar; 5xx conserva pendiente | Error permanente en cola con motivo; sin descarte en app |
| E03-REQ-54..55, E03-REQ-92 | Web/último conteo | Sync y queue-status; descarte instruido; consulta ajena | Web solo sincronizado; `last_queue_*`, contacto/sync; descarte no baja conteo hasta re-vincular | Rol no autorizado rechazado |
| E03-REQ-56..59, 66 | GPS respaldo/cadencia | Viaje asignado/en_curso/cerrado/cancelado; permisos; ≥5/<5 km/h | Captura solo `en_curso`, siempre respaldo; 60/300 s; accuracy/fix/vel/rumbo; indicador y aviso de permiso | Sin permiso bloquea GPS, entregas siguen |
| E03-REQ-60..64, INV-1/2/17 | Normalizador/reloj/preferencia | Puntos `telefono`, reloj ±15 min, accuracy 101, duplicado, localizador cercano | `normalizeAndStore` acepta/duplica/cuarentena; auditoría cruda+offset; `valid=false` >100 m; localizador preferido; efectos post-commit una vez | Cuarentena `TELEMETRY_QUARANTINED`; viaje inválido error permanente |
| E03-REQ-65, 67..74, 92 | Límites/roles/versión | Lotes > límites/2 MiB; closeSignals; cookie/rol; versión baja | 400/413/426/401 del contrato; closeSignals rechazo explícito hasta S5 | Sin mutar evidencia al rechazar |
| E03-OQ-2 | Descartes/acuses | 5→3, 2→5, dos instrucciones, orden antiguo vs error, ack duplicado/conflictivo | `appliedCount`/`remainingCount` reales; `discardAcks` confirmados; `DISCARD_ALREADY_APPLIED`/`NOT_FOUND` | Nunca más de `quantity` |
| E03-REQ-18 | Almacenamiento | 79/80/94/95/100 % y `SQLITE_FULL` | Aviso 80 %, bloqueo 95 %/full, borrador editable, nada borrado | Guardado parcial revertido |

</frozen-after-approval>

## Code Map

- `packages/core/src/mobile.ts`, `packages/core/test/mobile.test.ts` -- DTOs/esquemas/constantes GPS, puntos, acuses y sync; exportaciones actuales.
- `apps/api/src/telemetry/post-commit.ts`, `apps/api/src/telemetry/routes.ts` -- helper post-commit compartido sin cambiar reglas E05; push interno existente lo consume.
- `apps/api/src/mobile/{points,discards,sync,routes}.ts`, `apps/api/src/app.ts` -- procesamiento transaccional de puntos por `normalizeAndStore` + auditoría, `discardAcks`, `closeSignals` rechazado, actualización contacto/sync, `appTimezone`.
- `apps/api/test/{mobile-core,delivery-core}.test.ts`, `apps/api/test/integration/e03-cola-gps-s3.test.ts` -- unitarias e integración PostgreSQL con reloj y efectos sembrados.
- `apps/mobile/src/logic/{gps,sync,session}.ts`, `apps/mobile/src/storage/localDb.ts`, `apps/mobile/src/api/client.ts` -- captura GPS de respaldo, cola SQLite, lotes iterativos/2 MiB, backoff, acuses y queue-status.
- `apps/mobile/src/components/{MobileApp,QueueScreen,RouteSheetScreen,GpsStatus}.tsx`, `apps/mobile/src/{location,config}.ts` -- servicios expo-location/task-manager, indicadores GPS/cola, filtros y avisos; sin ETA/OSRM.
- `apps/mobile/test/*`, `apps/mobile/test/mocks/*` -- pruebas SQLite real encapsulado, proveedor GPS/permisos simulado, sync/backoff/almacenamiento y componentes.
- `apps/web/src/pages/entregas/TelefonosPanel.tsx` -- ya consume `lastContactAt`/`lastSyncAt`/`lastQueue`; verificar sin cambios.

## Tasks & Acceptance

**Execution:**
- [ ] Core -- agregar `PhonePointInput`, `PointSyncResult`, `DiscardAckInput/Result`, constantes GPS/umbrales y schemas de sync con límites/validaciones -- contrato v1.1.0.
- [ ] API telemetría -- extraer helper post-commit compartido y usarlo en push interno y sync móvil -- AD-8/AD-86 sin duplicar efectos.
- [ ] API móvil -- procesar `points[]` por `normalizeAndStore` con autorización, reloj/auditoría y cuarentena; `discardAcks[]`; actualizar `last_*`; rechazar `closeSignals` hasta S5 -- REQ-60..64, 51, 55.
- [ ] App móvil -- GPS de respaldo 60/300 s con permisos/servicio, cola SQLite 20 MiB, lotes iterativos, reintentos/backoff, acuses y UI de cola/GPS -- REQ-46..59, 65..66.
- [ ] Pruebas -- core, API unitaria/integración PostgreSQL S3, app móvil y verificación de suites existentes/migraciones -- matriz completa.
- [ ] Verificación final, commit en `main`, plan a `built` y diferidos en `deferred-work.md`.

**Acceptance Criteria:**
- REQ-46..66 + REQ-92: cola offline con UUIDv7 sin duplicar, GPS de respaldo solo `en_curso` con cadencia y normalizador único, reloj auditado, descarte instruido con acuses y cola reportada.
- INV-1/2/6/11/13/14/15/17: fuente, reloj, atrasados, sin OSRM/ETA, idempotencia, aislamiento y telemetría solo por E05 se conservan.
- App sin descarte silencioso ni historial completo; almacenamiento 80/95/`SQLITE_FULL` bloquea guardados conservando borrador; E03-S4/S5, E05/E08/E07/E04 y worker intactos.

## Implementation Notes

- 2026-12-25: Migraciones `202612260001`, `202612260002` y `202612260005` revisadas contra E03-S3: cubren `mobile_devices.last_*`, `mobile_discard_instructions` (aplicación acotada), `mobile_publications`, `delivery_events/signatures`, columnas de reloj y `mobile_point_clock_audit` con formula CHECK y triggers append-only; `telemetry_quarantine` ya acepta `source='telefono'`. No se editó migración aplicada ni se añadió migración nueva; `prepareDatabase` ejercitó el ciclo reversible abajo/arriba/abajo/arriba.
- 2026-12-25: Core `packages/core/src/mobile.ts` añade `PhonePointInput`, `PointSyncResult`, `DiscardAckInput/Result`, constantes GPS/umbrales/lotes y `SyncRequest/Response` tipados para puntos, acuses y `closeSignals` aún reservado a S5; `errors.ts` ya contenía los códigos del contrato.
- 2026-12-25: E05: se extrajo `apps/api/src/telemetry/post-commit.ts` (`runTelemetryPostCommitEffects`) con `startTripAndWarn`, `closeTrip(closeSource='automatico')`, `recalculateVerdictsForPoint` y `enqueueFuelRecalcForPoint`, aislando cada efecto con try/catch; el push interno y `POST /api/v1/mobile/sync` lo comparten sin cambiar reglas ni escribir telemetría fuera de `normalizeAndStore`.
- 2026-12-25: API móvil: `apps/api/src/mobile/points.ts` valida `PhonePointInput`, autoriza viaje/unidad/publicación (cerrado o congelado acepta; asignado/cancelado/otredad rechaza), corrige reloj `capturedAt + (serverNow - deviceNow)` validando rango, llama a `normalizeAndStore` con `source='telefono'`, `identity=client_id`, `deviceId=null`, audita solo aceptados en `mobile_point_clock_audit`, distingue duplicado de punto vs cuarentena (`TELEMETRY_QUARANTINED`) y devuelve efectos post-commit; `discards.ts` procesa acuses por instrucción del mismo teléfono entregada, idempotentes/conflictivos y acotados a `quantity`; `sync.ts` actualiza `last_queue_*`/contacto al recibir y `last_sync_at` al terminar, rechaza explícitamente `closeSignals` no vacío hasta S5 y conserva `queue-status` sin mover `last_sync_at`. `app.ts` pasa `appTimezone` a móvil.
- 2026-12-25: App móvil: `logic/gps.ts` implementa captura de respaldo con `GpsCaptureController` (solo `en_curso` y credencial válida, cadencia 60/300 s según velocidad ≥5 km/h, m/s→km/h a 2 decimales, precisión/fix/rumbo, sin descarte por precisión, cola SQLite con UUIDv7) y `location/` implementa `expo-location` + `expo-task-manager` con servicio en primer plano Android (`app.json` con plugin/permisos); `logic/sync.ts` arma lotes iterativos en orden de antigüedad por 25 eventos/10 firmas/300 puntos/25 acuses/2 MiB, reintenta transitorios con backoff 15/30/60/300 s y conserva errores permanentes, envía `discardAcks` con `appliedAt`, elimina confirmados y reporta `queue-status`; `localDb.ts` guarda acuses con `appliedAt`; UI añade `GpsStatusBlock` (chip/desplegable/permiso), filtros y detalle por tipo en `QueueScreen`, acuses en memoria, avisos 80/95/`SQLITE_FULL` y borrador editable; sin ETA/OSRM/alertas ni botón de descarte.
- 2026-12-25: Pruebas añadidas: `packages/core/test/mobile-s3.test.ts` (5), `apps/api/test/mobile-sync-core.test.ts` (6), `apps/api/test/mobile-points-mapping.test.ts` (3), `apps/api/test/integration/e03-cola-gps-s3.test.ts` (7 casos PostgreSQL con reloj ±15 min, lote mixto, auditoría, precisión 100/101, preferencia de localizador, cuarentena, viajes, efectos E05, descartes, queue-status, concurrencia y triggers) y `apps/mobile/test/s3-gps-queue.test.tsx` (13).
- 2026-12-25: Verificación ejecutada: `pnpm -r typecheck` OK (~18:52); `pnpm build` OK (~18:53, incluye Expo export Android); suites core 57/57, telemetry 205/205, analysis 18/18, fuel 18/18, worker 117/117, web 318/318 (~18:54-18:55), mobile 38/38 (~18:55); suite completa API con PostgreSQL 18 desechable en puerto 55432: 46 archivos / 503 tests pasaron, 1 omitido (~18:56-19:00). Diferidos en `deferred-work.md` (humo en Android real del servicio en primer plano y prueba de montaje de `MobileApp` para temporizador/backoff).
- 2026-12-25: Revisión `bmad-review` (adversarial, edge-case-hunter, verification-gap) y parches críticos aplicados: GPS recién capturado se sincroniza automáticamente con conexión; sync corta sin bucle ante 4xx con acuses pendientes y conserva acuses hasta `applied=true`/error visible (sin borrar malformados ni sobredimensionados); `refreshMobileSession` sincroniza elementos elegibles antes de aplicar descartes entregados; `GpsCaptureController` serializa fixes, usa la velocidad del fix actual para 60/300 s, detiene proveedor huérfano al iniciar/reconciliar, propaga errores de tarea como `sin permiso` y reconsulta permiso al volver a foreground (`AppState`); cuarentena de teléfono incluye huella `position.fixTime` por `clientId` y consulta acotada para no colisionar entre teléfonos; reintento automático solo se reprograma si quedan pendientes elegibles o acuses. Pruebas añadidas para proveedor Expo/TaskManager, 4xx con acuse, conservación de acuses, orden sync→descarte, guardado GPS bloqueado, `hasFix=false`, `appTimezone` no por defecto, `ConnectivityBar` sincronizando y props nuevas de `RouteSheetScreen`.
- 2026-12-25: Verificación tras parches de revisión: `pnpm -r typecheck` OK (~19:16); `pnpm build` OK (~19:16-19:17); core 57/57, telemetry 205/205, analysis 18/18, fuel 18/18, worker 117/117, web 318/318 (~19:17-19:18), mobile 46/46 (~19:18); suite completa API con PostgreSQL 18 desechable en 55432: 46 archivos / 504 tests pasaron, 1 omitido (~19:17-19:22). Diferido nuevo en `deferred-work.md`: persistencia headless de fixes GPS si Android recrea el proceso.

## Plan Change Log

## Review Triage Log

- 2026-12-25 — Revisión `bmad-review` sobre `1a45648` (lentes adversarial, edge-case-hunter, verification-gap). **Parcheados críticos**: auto-sync de GPS al encolar con red; bucle infinito de sync con acuses ante 4xx; orden sync→descarte en `refreshMobileSession`; cadencia GPS por velocidad del fix actual y serialización de fixes; detención de proveedor huérfano/error de tarea/`AppState` tras permisos; colisión de cuarentena entre teléfonos; conservación y visibilidad de acuses no confirmados; reintento automático acotado a pendientes elegibles; pruebas añadidas de proveedor Expo, 4xx+acuse, orden sync→descarte, guardado bloqueado, `hasFix=false`, `appTimezone`, `ConnectivityBar` y `RouteSheetScreen`. **Diferidos** (registrados en `deferred-work.md`): persistencia headless de fixes GPS al recrear el proceso Android (requiere validación en dispositivo real) y prueba de montaje de `MobileApp` para temporizador/backoff y cableado GPS.

## Design Notes

- El helper post-commit de E05 se extrae tal cual: `startTripAndWarn`, `closeTrip(closeSource='automatico')`, `recalculateVerdictsForPoint` y `enqueueFuelRecalcForPoint` en su propio try/catch para no revertir el punto confirmado.
- Los puntos del teléfono se procesan en transacción propia por ítem; la auditoría de reloj solo se inserta si `normalizeAndStore` acepta un punto nuevo y una cuarentena se reporta `TELEMETRY_QUARANTINED`.
- La app arma lotes en orden de antigüedad, recorta por límites y 2 MiB, itera mientras haya pendientes y aplica backoff 15/30/60 s → 5 min solo ante fallos transitorios.
- `mobile_point_clock_audit`, `mobile_devices`, `mobile_discard_instructions` y columnas de reloj ya existen en migraciones 202612260001/2/5; no se requiere migración nueva.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: sin errores.
- `pnpm build` -- expected: build de todos los paquetes y apps.
- `pnpm --filter @geokontrol/core test`, `pnpm --filter @geokontrol/telemetry test`, `pnpm --filter @geokontrol/worker test`, `pnpm --filter @geokontrol/mobile test`, `pnpm --filter @geokontrol/web test` -- expected: suites en verde.
- `docker run -d --rm --name gktest-pg -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine` y `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` -- expected: suite completa API + integración PostgreSQL en verde.
