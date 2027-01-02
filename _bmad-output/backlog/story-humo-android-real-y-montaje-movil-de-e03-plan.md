---
title: 'Humo en Android real y montaje móvil de E03 (parte automatizable)'
type: feature
ticket: 'story-humo-android-real-y-montaje-movil-de-e03'
created: '2026-12-29'
status: done
baseline_revision: '08fa4c74eb96a21bfd2dbbf46bab6b979fd9b7d4'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - "_bmad-output/backlog/story-humo-android-real-y-montaje-movil-de-e03.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml"
  - "_bmad-output/initiative-geokontrol/deferred-work.md"
  - "docs/decisions/adr-stack-movil-expo-distribucion-interna-y-version-minima.md"
  - "docs/decisions/adr-cola-offline-movil-y-descarte-por-instruccion.md"
  - "docs/decisions/adr-e03-sincronizacion-normalizador-e05-y-cierre-sugerido.md"
  - "apps/mobile/src/components/MobileApp.tsx"
  - "apps/mobile/src/components/mobile-app/useMobileGps.ts"
  - "apps/mobile/src/components/mobile-app/state.ts"
  - "apps/mobile/src/components/CloseSignalPanel.tsx"
  - "apps/mobile/src/components/QueueScreen.tsx"
  - "apps/mobile/src/components/RouteSheetScreen.tsx"
  - "apps/mobile/src/logic/gps.ts"
  - "apps/mobile/src/logic/sync.ts"
  - "apps/mobile/src/logic/sync/queue.ts"
  - "apps/mobile/src/logic/closeSignal.ts"
  - "apps/mobile/src/logic/session.ts"
  - "apps/mobile/src/location/gpsTask.ts"
  - "apps/mobile/src/location/expoGpsProvider.ts"
  - "apps/mobile/src/storage/localDb.ts"
  - "apps/mobile/src/storage/secureStore.ts"
  - "apps/mobile/src/storage/expoSqliteAdapter.ts"
  - "apps/mobile/test/fixtures.ts"
  - "apps/mobile/vitest.config.ts"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-08, REQ-09, REQ-10; INV-2, INV-14, INV-15

**Problem:** E03 depende de un humo en Android real aún pendiente, pero su parte automatizable falta: no hay montaje de `MobileApp` para backoff/GPS ni para el flujo de cierre sugerido, y la tarea headless `geokontrol-gps-backup` ignora los fixes recibidos cuando Android recrea el proceso antes de montar la app.

**Approach:** Añadir pruebas de montaje de `MobileApp` con temporizador simulado, proveedor GPS inyectado y SQLite local; persistir los fixes headless en una tabla buffer del SQLite existente (migración `PRAGMA user_version` v5) y vaciarla al abrir la app hacia `queue_items` una sola vez, sin duplicados.

## Boundaries & Constraints

**Always:** INV-2 (hora cruda del teléfono sin recalcular en la app; el servidor corrige), INV-14 (cola/buffer durables sin descarte silencioso) e INV-15 (solo viaje/unidad publicados en la caché local). Conservar E03-S1..S5, cola offline, descarte por instrucción, evidencia, cierre sugerido, versiones de app y contrato v1.3.0. La app nunca cierra el viaje ni escribe columnas de cierre, ETA, alertas ni OSRM. Migrar SQLite local por `PRAGMA user_version` conservando colas, auditoría, historial sincronizado e instrucciones.

**Never:** No tocar `infra/migrations/` PostgreSQL ni el contrato móvil; no cambiar DTOs, rutas, códigos/mensajes ni versiones de app; no tocar E02/E04/E05/E06/E07/E08/E09 ni la compuerta FMC130/E08; no simular ni declarar cumplido el humo en Android real; no marcar REQ-01..REQ-07 ni REQ-11 como cumplidos (`hitl: true`); no dejar el ticket en `done`.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-08 | BACKOFF_MONTAJE | Montaje de `MobileApp` en línea con fallos transitorios 503 y temporizador simulado | Reintenta automáticamente a 15 s, 30 s, 60 s y 300 s; se detiene al tener éxito o desmontar | Sin ETA/alertas/OSRM; proveedor GPS inyectado |
| REQ-08 | GPS_CAMBIO_ESTADO | `tripState` pasa de `asignado` a `en_curso` y luego a `cerrado`/revocado | Controlador GPS inicia servicio en `en_curso` y lo detiene al salir; UI refleja `activo`/`en_pausa` | Permiso denegado no bloquea entregas |
| REQ-09 | CIERRE_EN_LINEA | Señal de cierre confirmada con red | Señal encolada una vez, sincronizada y resultado terminal visible en hoja y cola sin cerrar el viaje | Error permanente se conserva con reintento |
| REQ-09 | CIERRE_SIN_RED | Señal confirmada sin red y luego reconexión | Queda `en cola` en hoja y cola; al volver la red se sincroniza y muestra `aceptada`/`no_procede` en ambas | Sin borrar cola ni hoja; nunca cierra el viaje |
| REQ-10 | HEADLESS_SIN_MONTAJE | Tarea `geokontrol-gps-backup` recibe `locations` sin listener registrado | Cada fix se persiste en buffer durable SQLite con UUIDv7 y dedupe por fix; sobrevive recreación de proceso | Entrega repetida no duplica; fallo de almacenamiento no lanza desde la tarea |
| REQ-10 | APERTURA_SIN_DUPLICADOS | App abre sobre el mismo SQLite con viaje publicado en caché | El buffer se vuelca a `queue_items` con id UUIDv7 y `capturedAt` crudo; sync envía una vez; reapertura no duplica | Sin caché de hoja se conserva el buffer; SQLITE_FULL lo retiene |
| INV-2, INV-14, INV-15 | MIGRACION_V5 | SQLite local v4 con cola, auditoría e historial | Migra a v5 creando el buffer sin perder filas; solo usa viaje/unidad de `route_sheet_cache` | Sin cambios a PostgreSQL |

</frozen-after-approval>

## Code Map

- `apps/mobile/src/storage/localDb.ts` — `LOCAL_SCHEMA_VERSION=4`, `initialize()` con `PRAGMA user_version`, `saveQueueItem`, `getStorageUsage`. Añadir v5 con `gps_fix_buffer` y métodos `saveBufferedGpsFix`, `listBufferedGpsFixes`, `restoreBufferedGpsFixToQueue`.
- `apps/mobile/src/logic/gps.ts` — `RawGpsFix`, `buildPhonePointInput`, `saveGpsPointLocally`, `GpsCaptureController`. Reutilizar sin cambiar comportamiento.
- `apps/mobile/src/location/gpsTask.ts` — ejecutor TaskManager y `handleGpsTaskData` con listener en memoria; hoy ignora si no hay listener.
- `apps/mobile/src/location/expoGpsProvider.ts` — registra listener antes de iniciar el servicio; no cambiar API.
- `apps/mobile/src/components/MobileApp.tsx` — arranque en `useEffect` que inicializa DB, `refreshLocal`, `refreshFromServer` y `runSync`; insertar vaciado del buffer tras `initialize()`.
- `apps/mobile/src/components/mobile-app/useMobileGps.ts` — crea `GpsCaptureController` y llama `syncState` al cambiar `tripStatus`.
- `apps/mobile/src/logic/closeSignal.ts`, `logic/sync/queue.ts`, `logic/sync/batch.ts` — encolado, resultado terminal y sincronización; no cambiar reglas.
- `apps/mobile/src/api/client.ts` — `MobileApiClient`; en pruebas inyectar objeto mock con `getRouteSheet`, `sync`, `reportQueueStatus`, `redeem`.
- `apps/mobile/test/fixtures.ts` — `createNodeSqliteAdapter`, `makeRouteSheet`, `makeRouteSheetResponse`, `textOf`; reutilizar.
- `apps/mobile/test/e03-local-history.test.tsx` — expectativa v3→v4 se ajusta a v5 por la nueva versión del esquema.

## Tasks & Acceptance

**Execution:**
- [x] `apps/mobile/src/storage/localDb.ts` — subir `LOCAL_SCHEMA_VERSION` a 5, crear `gps_fix_buffer` por migración `PRAGMA user_version` y métodos de inserción/lectura/vaciado atómico con dedupe — persistencia durable compatible.
- [x] `apps/mobile/src/logic/gpsBuffer.ts` — serializar fix crudo, clave de dedupe, `persistBufferedGpsFix` y `flushBufferedGpsFixesToQueue` con validación `PhonePointInputSchema` — aislamiento de la conversión al contrato móvil.
- [x] `apps/mobile/src/location/gpsTask.ts` — persistir fixes cuando el ejecutor recibe `locations` sin listener, con proveedor de almacenamiento por defecto (SQLite Expo) e inyectable para pruebas/simulados — REQ-10.
- [x] `apps/mobile/src/components/MobileApp.tsx` — vaciar el buffer al inicializar la base en el arranque antes de refrescar/sincronizar — apertura sin duplicados.
- [x] `apps/mobile/test/story-humo-montaje-movil.test.tsx` — montajes de `MobileApp` para REQ-08 (backoff con temporizador simulado, GPS inyectado, cambio de estado) y REQ-09 (cierre en línea y offline hasta resultado terminal en hoja y cola, sin cierre) — cubre matriz.
- [x] `apps/mobile/test/headless-gps-task.test.tsx` — prueba de ejecutor headless con SQLite simulado, dedupe, migración v4→v5, apertura de app y sync sin duplicados — cubre REQ-10 e invariantes.
- [x] `apps/mobile/test/e03-local-history.test.tsx` — actualizar la aserción de versión local a 5 conservando la prueba de migración — consistencia del esquema.
- [x] `_bmad-output/backlog/story-humo-android-real-y-montaje-movil-de-e03.md`, `story-...-plan.md` y `_bmad-output/initiative-geokontrol/deferred-work.md` — dejar ticket/plan en `built` con decisión, verificación fechada y checklist de humo real pendiente para QA; marcar solo lo automatizable resuelto — trazabilidad.

**Acceptance Criteria:**
- REQ-08: WHEN `MobileApp` monta con temporizador simulado y proveedor GPS inyectado, the app shall reintentar automáticamente la sincronización con backoff 15/30/60/300 s y arrancar/detener el GPS al entrar o salir de `en_curso`, sin ETA, alertas ni OSRM.
- REQ-09: WHEN el operador confirma cierre sugerido en línea o sin red, `MobileApp` shall encolarlo, refrescar hoja y cola, y mostrar el resultado terminal `aceptada`/`no_procede` tras sincronizar, sin cerrar el viaje ni escribir columnas de cierre.
- REQ-10: WHEN Android recrea el proceso y `geokontrol-gps-backup` recibe `locations` antes de montar la app, la tarea shall persistir cada fix durablemente en SQLite y la app al abrir shall volcarlo a la cola y sincronizarlo una vez sin duplicados.
- INV-2, INV-14, INV-15: WHEN se conserva y migra el almacenamiento local, the system shall preservar `capturedAt` crudo, colas/auditoría existentes y el alcance viaje/unidad publicados sin tocar PostgreSQL.

## Implementation Notes

- 2026-12-29: construido sobre `08fa4c74eb96a21bfd2dbbf46bab6b979fd9b7d4`; árbol inicial limpio; solo `apps/mobile` y artefactos BMAD/deferred-work tocados. Sin migraciones PostgreSQL, sin cambios a contrato v1.3.0, DTOs, rutas, versiones de app ni E02/E04/E05/E06/E07/E08/E09/FMC130.
- `localDb.ts`: `LOCAL_SCHEMA_VERSION` 5; `gps_fix_buffer` con `id` UUIDv7, `fix_key` único para dedupe durable (la fila vaciada conserva `flushed_at` 7 días para ignorar reentregas tardías de TaskManager), `trip_id`/`unit_id` capturados de la hoja publicada si existe y `payload_json` crudo; migración idempotente por `PRAGMA user_version` conservando cola, auditoría, instrucciones e historial sincronizado; el buffer activo se refleja en `getStorageUsage`; el vaciado es transaccional/idempotente por id y conserva la fila ante `SQLITE_FULL`.
- `gpsBuffer.ts`: serializa `RawGpsFix` con `capturedAt` crudo (INV-2), valida con `PhonePointInputSchema` y convierte con `buildPhonePointInput`; conserva viaje/unidad de la captura (o usa la hoja publicada en caché si la captura no tenía contexto) y no descarta filas corruptas (las retiene y sigue con las demás).
- `gpsTask.ts`: el ejecutor de `geokontrol-gps-backup`, sin listener en memoria, persiste cada `location` vía `persistBufferedGpsFix`; proveedor inyectable (`setGpsTaskStorageProvider`) y por defecto `geokontrol-campo.db` con expo-sqlite; un fallo de almacenamiento reporta al error listener sin lanzar desde la tarea; el camino con listener y el manejo de errores previos se conservan.
- `MobileApp.tsx`: drena el buffer al inicializar la base, al refrescar sesión en línea, al reconectar y al canjear; el vaciado fallido no bloquea el arranque y el buffer se conserva.
- Pruebas: `story-humo-montaje-movil.test.tsx` (9 pruebas: backoff 15/30/60/300 s con fake timers, cancelación al desmontar y sin reintento si la sync en vuelo termina tras desmontar, activación/detención GPS por `tripState`, cierre sugerido en línea/offline y error permanente con reintento, prohibición ETA/OSRM/alertas) y `headless-gps-task.test.tsx` (11 pruebas: migración v4→v5 con cola/auditoría/instrucciones/historial, retención sin hoja/`SQLITE_FULL`, dedupe por id, identidad viaje/unidad, fallo parcial al error listener + aviso durable sin listener, uso de almacenamiento del buffer activo, fallback de hora sin duplicar, contexto no atribuido a hoja posterior, drenado en reintento de hoja, ejecutor headless con SQLite simulado y sync única al abrir/reapertura). `e03-local-history.test.tsx` ajustado a v5.
- Revisión `@bmad-review` 2026-12-29 (adversarial, edge-case-hunter, verification-gap): parches críticos aplicados — guardia de montaje en `runSync` para no programar backoff tras desmontar; `refreshAndDrain` compartido por arranque/reconexión/canje/reintentos de hoja y sin conexión; aviso durable `gps_task_last_error` si falla la persistencia headless sin errorListener y mensaje en la próxima apertura; lectura tolerante de `route_sheet_cache` corrupta; no atribuir fixes sin viaje/unidad a una hoja descargada después de su captura; `fix_key` con centinela cuando falta timestamp; `PRAGMA busy_timeout = 5000` en el adaptador Expo; pruebas nuevas de los flujos anteriores. Quedan diferidos: el vaciado de filas antiguas de otra unidad sigue el ADR de cola offline (se conservan para re-vinculación/descarte), el buffer activo no se suma a `getQueueCounts` reportados y la durabilidad en archivo/Android real queda para el humo del ticket.
- Verificación 2026-12-29 (America/Mexico_City): `pnpm -r typecheck` OK (14:45:13-14:46:49); `pnpm build` OK con Expo export Android (14:46:54-14:50:51); `pnpm --filter @geokontrol/mobile test` 12 archivos/81 pruebas OK (14:50:59-14:51:19). `pnpm test` completo terminó con **salida no cero (exit 1)** (14:51:24-15:04:12): core 68/68, telemetry 205/205, analysis 59/59, fuel 18/18, API 323/323 unitarias (30 archivos; 285 pruebas de integración PostgreSQL omitidas por falta de `TEST_DATABASE_URL`), worker 122/122 y web 377/378 (26 archivos) con fallo en `dispatch.test.tsx > abre con Atender un viaje que no está en la página cargada` (error jsdom de navegación bajo carga); esa prueba pasó aislada 1/1 (15:04:20-15:04:42) y el fallo es ajeno al diff móvil, que no tocó web. El script raíz se detuvo antes de mobile por `&&`, pero mobile pasó aparte 81/81. Tras los parches de revisión: `pnpm --filter @geokontrol/mobile typecheck` y `@geokontrol/mobile test` 12 archivos/87 pruebas OK (15:38:20-15:38:25); `pnpm -r typecheck` OK (15:39:17-15:40:19) y `pnpm build` OK con Expo Android (15:40:23-15:41:49).
- Revisión quick 2026-12-29 con un subagente: 10 hallazgos triados; parches aplicados para identidad viaje/unidad del buffer, dedupe durable tras vaciado, reporte de fallo de almacenamiento al error listener, presupuesto de almacenamiento del buffer activo, continuidad ante error por fila, drenado en canje/refresco y cobertura de migración/dedupe/backoff al desmontar. Sin hallazgos altos abiertos; el humo Android real no se sustituye por estas pruebas.
- Decision: 2026-12-29 - construido en `built` (no `done`); REQ-08, REQ-09 y la parte automatizada de REQ-10 cubiertos por pruebas; la validación de REQ-10 en dispositivo real y REQ-01..REQ-07/REQ-11 quedan pendientes del checklist de humo real en Notes (`hitl: true`).

## Plan Change Log

## Review Triage Log

- Revisión quick 2026-12-29 (lens `quick`):
  - `localDb.ts`/`gpsBuffer.ts` identidad de viaje/unidad perdida en buffer → `patch`: columnas `trip_id`/`unit_id` al persistir y uso de la fila en el vaciado; prueba de cambio de hoja añadida.
  - `gpsBuffer.ts`/`localDb.ts` dedupe no sobrevive al vaciado → `patch`: `flushed_at` conserva la clave única 7 días; prueba de reentrega tardía añadida.
  - `gpsTask.ts`/`localDb.ts` `SQLITE_FULL` silencioso → `patch`: se reporta al error listener sin lanzar; prueba añadida.
  - `localDb.ts` buffer fuera del presupuesto → `patch`: las filas activas cuentan en `getStorageUsage`; el vaciado sigue sin bloquearse para no perder evidencia.
  - `gpsBuffer.ts` coordenadas no finitas retenidas → `defer`: un fix sin coordenadas finitas no cumple `PhonePointInputSchema`; se conserva sin descarte silencioso y se contabiliza como retenido; sin cambio de contrato.
  - `localDb.ts`/`gpsBuffer.ts`/`MobileApp.tsx` error por fila abortaba el vaciado/arranque → `patch`: captura por fila en el vaciado y drenado protegido en `MobileApp`.
  - `MobileApp.tsx` drenado ausente en canje/refresco → `patch`: drenado en `handleRedeem`, arranque, reconexión y refresco de sesión.
  - `headless-gps-task.test.tsx` migración incompleta y fallo sin prueba → `patch`: semillas de historial/instrucciones y prueba de error listener añadidas.
  - `story-humo-montaje-movil.test.tsx` cancelación de backoff al desmontar → `patch`: prueba añadida; error permanente de cierre ya cubierto por `s5-cierre-tripulacion.test.tsx`.
  - `plan` estado/verificación → `patch`: plan en `built` con notas fechadas.
- Revisión `@bmad-review` 2026-12-29 (lentes adversarial, edge-case-hunter, verification-gap; 33 hallazgos con solapamientos):
  - Aplicados: guardia de montaje y cancelación de backoff en `runSync`; `refreshAndDrain` en reintentos de hoja/sin conexión; aviso durable `gps_task_last_error` sin errorListener y reporte de proveedor caído; lectura tolerante de caché corrupta; protección INV-15 para fixes sin contexto frente a hojas descargadas después; centinela de dedupe sin timestamp; `PRAGMA busy_timeout`; pruebas de uso de almacenamiento, fallback de hora, dedupe tras vaciado, fallo parcial, error permanente en montaje y reintento con buffer; corrección de conteos y de la salida no cero de `pnpm test`.
  - Diferidos/aceptados: filas de otra unidad se conservan en cola para re-vinculación/descarte (ADR de cola offline); buffer activo sigue fuera de `getQueueCounts`/snapshot reportado; cuota explícita de filas corruptas/antiguas y limpieza de filas vaciadas sin nueva escritura; prueba de concurrencia SQLite con dos conexiones y durabilidad en archivo/Android real (humo HITL).

## Design Notes

- `geokontrol-gps-backup` persiste fixes crudos en `gps_fix_buffer` (tabla local en `geokontrol-campo.db`) cuando no hay listener en memoria. La clave única combina tiempo crudo y valores del fix para deduplicar entregas repetidas de TaskManager, y la fila vaciada se conserva con `flushed_at` siete días para ignorar reentregas tras el vaciado. El id es UUIDv7 generado en el dispositivo al recibir el fix.
- Al abrir la app, `flushBufferedGpsFixesToQueue` usa el viaje/unidad guardados en cada fila o, si la captura no tenía contexto, los de `route_sheet_cache` publicados; construye `PhonePointInput` con `buildPhonePointInput` y mueve cada fila a `queue_items` en transacción: si el id ya está en cola marca la fila como vaciada (dedupe); ante `SQLITE_FULL` conserva la fila activa. No se cambia el contrato móvil ni se añade migración PostgreSQL; el buffer es almacenamiento local compatible.
- Las pruebas de montaje usan `act`, fake timers y un doble de `MobileApiClient`; las de headless usan `createNodeSqliteAdapter` sobre el mismo `DatabaseSync` entre dos instancias para simular recreación de proceso y almacenamiento durable.

## Verification

**Commands:**
- `pnpm -r typecheck` -- ejecutado 2026-12-29 15:39:17-15:40:19 -06:00 tras parches de revisión: SUCCESS en 8 proyectos.
- `pnpm build` -- ejecutado 2026-12-29 15:40:23-15:41:49 -06:00: SUCCESS, incluye Expo export Android (`_expo/static/js/android/entry-da45261c24fa0b2801e414f806f5ef7b.hbc`).
- `pnpm --filter @geokontrol/mobile test` -- ejecutado 2026-12-29 15:38:20-15:38:25 -06:00 tras parches de revisión: SUCCESS, 12 archivos / 87 pruebas (incluye REQ-08/09 y REQ-10).
- `pnpm test` -- ejecutado 2026-12-29 14:51:24-15:04:12 -06:00: FAILED (exit 1); core 68/68, telemetry 205/205, analysis 59/59, fuel 18/18, API 323/323 unitarias + 285 omitidas por falta de `TEST_DATABASE_URL`, worker 122/122, web 377/378 con fallo intermitente ajeno en `dispatch.test.tsx` que pasó aislado 1/1 en 15:04:20-15:04:42; mobile se ejecutó aparte 87/87.

**Manual checks:**
- Checklist de humo en Android real (REQ-01..REQ-07, REQ-10 y REQ-11) completado el 2027-01-02 en Moto g56 5G/Android 16 con APK 1.0.1; evidencia registrada en el ticket (`status: done`).

- 2027-01-02: humo Android real completado en Moto g56 5G/Android 16 con APK 1.0.1 (versionCode 2, EAS `f85ed1d3-2cf2-4b86-b80b-c82f034a03d3`): notificación visible, cadencia 60/300 s, permiso revocado/reanudado, detención al cerrar, cola offline sin duplicados (1 entrega, 2 cierres, 106/106 puntos), cierre sugerido en línea/sin red, 426 con cola/hoja conservadas y persistencia headless (fix `2027-01-02T06:30:51.642Z` tras proceso matado). Hallazgo REQ-01 corregido en `905f07b`. Ticket y plan en `done`.
