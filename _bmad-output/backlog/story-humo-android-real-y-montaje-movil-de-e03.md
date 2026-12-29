---
type: story
title: "Humo en Android real y montaje móvil de E03"
refined: true
status: built
hitl: true
risk: high
okrs: []
invariants: [INV-2, INV-14, INV-15]
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml"
  - "docs/decisions/adr-stack-movil-expo-distribucion-interna-y-version-minima.md"
  - "docs/decisions/adr-cola-offline-movil-y-descarte-por-instruccion.md"
  - "docs/decisions/adr-e03-sincronizacion-normalizador-e05-y-cierre-sugerido.md"
  - "apps/mobile/src/components/MobileApp.tsx"
  - "apps/mobile/src/logic/gps.ts"
  - "apps/mobile/src/logic/sync.ts"
  - "apps/mobile/src/logic/closeSignal.ts"
  - "apps/mobile/src/location/gpsTask.ts"
  - "apps/mobile/src/storage/localDb.ts"
after: []
---

# Humo en Android real y montaje móvil de E03

## Description

Cierra el pendiente operativo de E03 antes de distribuir la app: ejecutar el humo en un teléfono Android real del GPS en primer plano, backoff, permisos, cola sin red, cierre sugerido y conservación tras `426 APP_UPDATE_REQUIRED`; añadir pruebas de montaje de `MobileApp` para auto-sync/backoff/GPS y cierre sugerido; y persistir de forma durable los fixes GPS en la tarea headless cuando Android recrea el proceso. Un responsable de Operación/QA ejecuta el humo en dispositivo real; desarrollo aporta las pruebas automatizadas y la persistencia headless.

## Requirements

- **REQ-01 - Servicio de ubicación visible:** WHEN la app captura con un viaje `en_curso`, el servicio de ubicación en primer plano shall mostrar una notificación visible.
- **REQ-02 - Cadencia real:** La captura GPS shall registrar puntos cada 60 s en movimiento y cada 300 s detenida con la pantalla bloqueada.
- **REQ-03 - Permisos denegados o revocados:** IF el permiso de ubicación falta o se revoca, THEN la app shall avisar con acceso a ajustes y reanudar la captura al concederlo.
- **REQ-04 - Detención de la captura:** WHEN el viaje se cierra, se cancela o el teléfono se revoca, la app shall detener la captura GPS.
- **REQ-05 - Cola sin red:** WHILE no hay conectividad, la app shall encolar eventos, puntos y cierre sugerido y sincronizarlos sin duplicados al volver la red.
- **REQ-06 - Cierre sugerido real:** La app shall confirmar en línea o encolar sin red la señal de cierre sugerido y mostrar su resultado sin cerrar el viaje.
- **REQ-07 - Conservación tras 426:** WHEN el servidor responde `426 APP_UPDATE_REQUIRED`, la app shall conservar la cola y la hoja de ruta y mostrar el aviso de actualización.
- **REQ-08 - Montaje auto-sync y GPS:** La prueba de montaje de `MobileApp` shall ejercitar con temporizador simulado el reintento automático con backoff y la activación o detención del controlador GPS.
- **REQ-09 - Montaje de cierre sugerido:** La prueba de montaje de `MobileApp` shall ejercitar el flujo de cierre sugerido desde el encolado hasta el resultado terminal en hoja y cola.
- **REQ-10 - Persistencia headless de fixes:** WHEN Android recrea el proceso, la tarea `geokontrol-gps-backup` shall persistir de forma durable todo fix recibido antes de montar la app.
- **REQ-11 - Evidencia del humo:** La ejecución del humo shall registrar dispositivo, versión, fecha, resultado y evidencia por cada caso del checklist.

## Invariants & Boundaries

- Binding invariants: `INV-2` (hora del teléfono corregida), `INV-14` (cola offline) y `INV-15` (aislamiento por empresa).
- Must not change: las reglas de E05, el normalizador único ni la prohibición de ETA, alertas u OSRM en la app.
- Must not change: la compuerta FMC130/E08 ni la captura real de traza de E07.
- Fuera de este ticket: el flujo de salida para errores permanentes de cola y el endurecimiento de mostrador.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02, REQ-03, REQ-04 | Teléfono Android real con viaje `en_curso`, pantalla bloqueada, permiso revocado y cierre o revocación | Notificación visible, puntos a 60/300 s, aviso y reanudación al conceder permiso, captura detenida al cerrar o revocar | Checklist de humo en dispositivo real |
| REQ-05, REQ-06, REQ-07 | Vuelo en modo avión, cierre sugerido y respuesta `426 APP_UPDATE_REQUIRED` | Eventos, puntos y señal encolados y sincronizados sin duplicados; resultado visible sin cerrar el viaje; cola y hoja conservadas tras 426 | Checklist de humo en dispositivo real |
| REQ-08, REQ-09 | Montaje de `MobileApp` con temporizador simulado y proveedor GPS inyectado | Reintento automático con backoff, activación y detención del GPS y flujo completo de cierre sugerido observables | Test de componente móvil |
| REQ-10 | Tarea `geokontrol-gps-backup` ejecutada con el proceso recreado y la app sin montar | El fix recibido queda persistido y se sincroniza al abrir la app; no se ignora | Test de la tarea headless con almacenamiento simulado + humo en dispositivo |
| REQ-11 | Corrida de humo documentada | Registro completo por dispositivo, versión, fecha, caso y evidencia | Checklist firmado en Notes o enlace adjunto |

Verify: el checklist en Android real pasa completo y las pruebas de montaje y persistencia headless demuestran los flujos sin depender de mocks de red física.

## References

- source - `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md`, acción 2 (H-12)
- contract - `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml`, sincronización móvil, GPS de respaldo y cierre sugerido
- decision - `docs/decisions/adr-stack-movil-expo-distribucion-interna-y-version-minima.md`, `AD-93`
- decision - `docs/decisions/adr-e03-sincronizacion-normalizador-e05-y-cierre-sugerido.md`, `AD-86` y `AD-89`
- evidence - `_bmad-output/initiative-geokontrol/deferred-work.md`, entradas de E03-S3 y E03-S5 sobre humo Android, montaje y persistencia headless

## Notes

- Owner: Operación/QA con soporte de desarrollo.
- `hitl: true`: Operación/QA ejecuta el humo en un teléfono Android real antes de distribuir la app; el resto del ticket es automatizable.
- Pendiente operativo declarado en la aceptación `accepted-with-open-items` de E03; no bloquea el código ya construido, sí la aceptación operativa para distribuir.
- La persistencia headless debe validarse primero en el humo real; si el buffer durable exige cambiar el contrato móvil, registrar la decisión antes de implementarlo.
- Decision: 2026-12-29 - parte automatizable construida; estado `built` (no `done`) sobre `08fa4c74eb96a21bfd2dbbf46bab6b979fd9b7d4`. REQ-08 y REQ-09 quedan cubiertos por montajes de `MobileApp` con temporizador simulado, proveedor GPS inyectado y SQLite local (`apps/mobile/test/story-humo-montaje-movil.test.tsx`): backoff automático 15/30/60/300 s, activación/detención del GPS al cambiar el estado del viaje y cierre sugerido en línea y sin red hasta resultado terminal en hoja y cola sin cerrar el viaje ni escribir columnas de cierre. REQ-10 queda cubierto en su parte automatizada por la tabla local `gps_fix_buffer` (migración `PRAGMA user_version` v5 que conserva colas, auditoría e historial), persistencia de `locations` en la tarea headless sin listener, aviso durable de fallo y vaciado idempotente a `queue_items` al abrir la app (`apps/mobile/test/headless-gps-task.test.tsx`); la validación en dispositivo Android real sigue pendiente en el checklist de humo. No se tocó `infra/migrations/` PostgreSQL, el contrato móvil v1.3.0, DTOs, rutas, versiones de app ni E02/E04/E05/E06/E07/E08/E09 ni la compuerta FMC130/E08. REQ-01..REQ-07 y REQ-11 NO se marcan cumplidos: el humo en Android real sigue pendiente de Operación/QA (`hitl: true`).

- Revisión `@bmad-review` 2026-12-29: triaje de lentes adversarial, edge-case-hunter y verification-gap; parches aplicados en `MobileApp` (sin reintentos tras desmontar, drenado del buffer en reintentos de hoja/sin conexión, aviso de error durable de la tarea), `gpsTask`/`gpsBuffer` (aviso durable sin errorListener, tolerancia a caché corrupta, no atribuir fixes sin contexto a una hoja descargada después de su captura, fallback de hora con dedupe), `expoSqliteAdapter` (`busy_timeout`) y pruebas adicionales; el humo real sigue sin ejecutarse y el ticket permanece en `built`.

## Evidencia del humo en Android real (pendiente de Operación/QA)

> No ejecutado en esta construcción. Completar en un teléfono Android real antes de distribuir la app; no marcar casillas sin evidencia adjunta.

- Responsable: ____________________  Fecha: __________  Hora local: __________
- Dispositivo/modelo: ____________________  Android: __________
- App `versionName`: __________  `versionCode`: __________  APK/build: ____________________
- Evidencia (carpeta, fotos, logs o enlace): ________________________________________

| Caso / REQ | Checklist observable | Resultado (pasa/falla) | Evidencia |
| --- | --- | --- | --- |
| REQ-01 | Viaje `en_curso`: servicio de ubicación en primer plano con notificación visible | [ ] | |
| REQ-02 | Cadencia 60 s en movimiento y 300 s detenida con pantalla bloqueada | [ ] | |
| REQ-03 | Permiso denegado/revocado: aviso con acceso a ajustes y reanudación al concederlo | [ ] | |
| REQ-04 | Viaje cerrado/cancelado o teléfono revocado: captura GPS detenida | [ ] | |
| REQ-05 | Modo avión: eventos, puntos y cierre sugerido encolados; al volver la red sincronizados sin duplicados | [ ] | |
| REQ-06 | Cierre sugerido en línea y sin red: confirmación/encolado, resultado visible sin cerrar el viaje | [ ] | |
| REQ-07 | Respuesta `426 APP_UPDATE_REQUIRED`: cola y hoja conservadas y aviso de actualización visible | [ ] | |
| REQ-10 | Recreación del proceso Android: la tarea `geokontrol-gps-backup` conserva el fix y la app lo sincroniza al abrir sin duplicados | [ ] | |
| REQ-11 | Registro completo por dispositivo, versión, fecha, resultado y evidencia por caso | [ ] | |

- Firma QA/Operación: ____________________  Conclusión: ____________________
