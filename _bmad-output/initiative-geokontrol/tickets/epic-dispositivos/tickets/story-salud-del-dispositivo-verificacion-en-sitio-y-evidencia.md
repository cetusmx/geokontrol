---
id: 2
type: story
title: "Salud del dispositivo, verificación en sitio y evidencia"
parent: epic-dispositivos
covers: [E07-REQ-01, E07-REQ-02, E07-REQ-03, E07-REQ-04, E07-REQ-05, E07-REQ-06, E07-REQ-07, E07-REQ-11, E07-REQ-41, E07-REQ-42, E07-REQ-43, E07-REQ-44, E07-REQ-45, E07-REQ-46, E07-REQ-47, E07-REQ-48, E07-REQ-49, E07-REQ-50, E07-REQ-51, E07-REQ-52, E07-REQ-53, E07-REQ-54, E07-REQ-55, E07-REQ-56, E07-REQ-57, E07-REQ-58, E07-REQ-59, E07-REQ-60, E07-REQ-61, E07-REQ-62, E07-REQ-63, E07-REQ-64, E07-REQ-65, E07-REQ-66, E07-REQ-67, E07-REQ-68, E07-REQ-69, E07-REQ-70, E07-REQ-71, E07-REQ-72, E07-REQ-73, E07-REQ-74, E07-REQ-75, E07-REQ-76, E07-REQ-77, E07-REQ-78]
okrs: [OKR-3]
invariants: [INV-2, INV-15, INV-17]
context: [
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/epic-dispositivos.md,
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/prd-epic-dispositivos/prd-epic-dispositivos.md,
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/arch-epic-dispositivos.md,
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/contract.yaml,
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/EXPERIENCE.md,
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/mockups/dispositivos-1.html,
  _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md,
  _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md,
  _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md,
  _bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md,
  _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml,
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml,
  docs/decisions/adr-voltaje-y-firmware-de-localizador-por-extension-aditiva-de-e05.md,
  docs/decisions/adr-foto-comprobante-en-postgresql.md
]
after: [1]
refined: true
hitl: false
risk: high
---

# Salud del dispositivo, verificación en sitio y evidencia

## Description

Supervisor y dueño consultan por localizador la salud y el estado de reporte de la unidad desde E05, con refresco de 45 s mientras la vista está visible y «sin dato» ante valores ausentes. El supervisor completa la verificación en sitio de cinco pasos en orden, captura o lee voltaje y firmware, adjunta las dos fotos obligatorias, firma la instalación y una segunda persona distinta firma la revisión del mismo día con defectos corregidos; las firmas y fotos quedan inmutables.

Recorridos: `E07-UJ-2` y `E07-UJ-6`.

## Requirements

- **E07-REQ-01 — Vista Dispositivos:** El sistema shall ofrecer la sección Dispositivos al rol `supervisor`.
- **E07-REQ-02 — Administración del supervisor:** El sistema shall permitir al supervisor administrar localizadores, vínculos, verificación y evidencia.
- **E07-REQ-03 — Lectura del dueño:** El sistema shall permitir al dueño consultar Dispositivos, verificación, línea diaria y puerta Fase 1 en solo lectura.
- **E07-REQ-04 — Rechazo a vendedor:** IF un Usuario con rol `vendedor` solicita Dispositivos o sus API, THEN el sistema shall rechazar la consulta.
- **E07-REQ-05 — Rechazo a administrador:** IF un Usuario con rol `administrador` solicita Dispositivos o sus API, THEN el sistema shall rechazar la consulta.
- **E07-REQ-06 — Solo lectura del dueño:** El sistema shall no ofrecer al dueño acciones de alta, edición, reasignación, verificación, acuse ni exportación.
- **E07-REQ-07 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de la empresa desplegada ([INV-15](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E07-REQ-11 — Sin duplicar ingesta:** El sistema shall consumir la telemetría y el estado de `E05` sin crear una segunda ingesta ni un búfer de Traccar.
- **E07-REQ-41 — Vista de salud:** El sistema shall mostrar por localizador los indicadores de salud definidos para `E07`.
- **E07-REQ-42 — Última conexión:** El sistema shall mostrar la última conexión del localizador desde `devices.last_seen_at` de `E05`.
- **E07-REQ-43 — Último fix válido:** El sistema shall mostrar el último punto con fix válido desde `devices.last_point_at` de `E05`.
- **E07-REQ-44 — Antigüedad de las marcas:** El sistema shall mostrar la antigüedad de la última conexión y del último fix válido respecto de la hora del servidor.
- **E07-REQ-45 — Voltaje y rango:** El sistema shall mostrar el último voltaje registrado del localizador y su rango esperado.
- **E07-REQ-46 — Voltaje sin dato:** IF el localizador no tiene voltaje registrado, THEN el sistema shall mostrarlo como «sin dato».
- **E07-REQ-47 — Ignición actual:** El sistema shall mostrar el último estado de ignición conocido del localizador o «sin dato» si falta.
- **E07-REQ-48 — Velocidad en km/h:** El sistema shall mostrar la última velocidad del localizador en km/h, ya convertida de nudos.
- **E07-REQ-49 — Firmware visible:** El sistema shall mostrar la versión de firmware registrada del localizador.
- **E07-REQ-50 — SIM visible:** El sistema shall mostrar el ICCID y el estado de la SIM registrados del localizador.
- **E07-REQ-51 — Metadatos de instalación visibles:** El sistema shall mostrar variante MCIB0, unidad vinculada, instaló, revisó y fechas de instalación y revisión.
- **E07-REQ-52 — Cadencia de refresco:** WHEN la vista de Dispositivos está abierta y visible, el sistema shall refrescar la salud cada 30–60 segundos sin crear un flujo SSE nuevo.
- **E07-REQ-53 — Estado de reporte de la unidad:** El sistema shall mostrar el estado de reporte de la unidad desde `unit_reporting` de `E05` sin derivarlo de `devices`.
- **E07-REQ-54 (OKR-3) — Medición de KR-3.1:** El sistema shall contar las unidades con mecanismo de localización reportando en las últimas 24 h desde `unit_reporting`.
- **E07-REQ-55 — Lectura sin escritura:** El sistema shall leer la salud sin modificar puntos de telemetría, proyecciones ni estados de `E05` ([INV-17](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E07-REQ-56 — Sin saldo de SIM:** El sistema shall no mostrar saldo, recarga ni consulta al operador de la SIM en esta versión.
- **E07-REQ-57 — Iniciar verificación:** El sistema shall permitir al supervisor iniciar la verificación en sitio de un localizador vinculado.
- **E07-REQ-58 — Cinco comprobaciones en orden:** El sistema shall evaluar las cinco comprobaciones de la hoja en el orden fijado.
- **E07-REQ-59 — Paso 1 última conexión:** El sistema shall aprobar el paso 1 si la última conexión es menor a 2 minutos respecto del servidor.
- **E07-REQ-60 — Paso 2 fix y radio:** El sistema shall aprobar el paso 2 con fix válido dentro del radio configurable al centro de distribución.
- **E07-REQ-61 — Radio configurable:** El sistema shall permitir configurar el radio de ciudad con valor por defecto de 100 km.
- **E07-REQ-62 — Paso 3 voltaje:** El sistema shall aprobar el paso 3 con voltaje en 11,5–14,5 V o 23–28 V, con motor apagado y encendido.
- **E07-REQ-63 — Paso 4 ignición:** El sistema shall aprobar el paso 4 cuando un cambio de ignición llega a Traccar y a Geokontrol.
- **E07-REQ-64 — Paso 5 punto vinculado:** El sistema shall aprobar el paso 5 cuando el punto aparece en la jornada de `E05` de la unidad correcta con hora UTC.
- **E07-REQ-65 — Resultado por paso:** El sistema shall mostrar el resultado aprobado o fallido de cada comprobación.
- **E07-REQ-66 — Diagnóstico de fallo:** WHEN una comprobación falla, el sistema shall mostrar la causa probable de la hoja de instalación.
- **E07-REQ-67 — Sin firma con fallo:** IF una de las cinco comprobaciones falla, THEN el sistema shall impedir firmar la verificación en sitio.
- **E07-REQ-68 — Evidencia fotográfica obligatoria:** El sistema shall exigir fotografías de montaje y de fusible para firmar la verificación.
- **E07-REQ-69 — Registro de fotografías:** El sistema shall guardar las fotografías vinculadas al localizador y a la unidad con autor y hora.
- **E07-REQ-70 — Visibilidad de evidencia:** El sistema shall permitir al supervisor y al dueño consultar las fotografías de instalación.
- **E07-REQ-71 — Rechazo de evidencia a otros roles:** IF un Usuario con rol `vendedor` o `administrador` solicita las fotografías, THEN el sistema shall rechazar la consulta.
- **E07-REQ-72 — Instalador registrado:** El sistema shall registrar nombre y hora de quien instala el localizador.
- **E07-REQ-73 — Revisor registrado:** El sistema shall registrar nombre y hora de quien revisa la instalación el mismo día.
- **E07-REQ-74 — Segunda persona:** El sistema shall exigir que el revisor sea una persona distinta de quien instaló.
- **E07-REQ-75 — Revisión en pantalla:** El sistema shall mostrar al revisor última conexión, voltaje, ignición encendida y apagada y velocidad en km/h.
- **E07-REQ-76 — Defecto de revisión:** WHEN el revisor detecta un defecto de instalación, el sistema shall registrar el defecto y su corrección con autor y hora.
- **E07-REQ-77 — Defecto sin corregir:** IF la revisión del día deja un defecto sin corregir, THEN el sistema shall impedir firmar la revisión.
- **E07-REQ-78 — Defecto para puerta:** El sistema shall contar como defecto de instalación cada unidad corregida en la revisión del mismo día.

## Invariants & Boundaries

- Binding invariants: `INV-2` (hora por fuente, con `origin_time` UTC en el paso 5), `INV-15` (aislamiento por empresa) e `INV-17` (punto de telemetría inmutable).
- Must not change: E07 nunca crea una segunda ingesta ni un búfer de Traccar (AD-8, AD-40) y nunca escribe `telemetry_points`, `unit_reporting`, `geofence_events` ni `trip_verdicts`; las cinco columnas fijadas de `devices` no cambian; la verificación y la revisión firmadas, las fotos con `locked_at` y los defectos son inmutables; una corrección posterior es una fila `posterior` que no cuenta para la señal de defectos; la firma de instalación y la revisión usan hora del servidor; el semáforo de salud no abre SSE nuevo.
- Dependencies: va después de la historia 1 (inventario, vínculos, columnas aditivas de `devices`, tablas de instalación/fotos/revisión y guard web); consume la proyección de salud de E05, el patrón de fotos autenticadas de E04, `unit_reporting`/`telemetry_points` de E05 y la configuración de `company_settings` editada por administrador vía E05/E09.
- Cambio aditivo E05/telemetría (AD-71): mapear `attributes.power` y `attributes.softwareVersion` en `mapTraccarEnvelope` como campos opcionales (`null` si faltan, sin cuarentenar), persistir `telemetry_points.voltage_v`, y proyectar `devices.last_voltage_v/at/source='reporte'` y `last_reported_firmware/at` con avance por `origin_time`. Las lecturas en sitio actualizan `last_voltage_*` con origen `sitio`; el firmware reportado no pisa el registrado.
- Cambio aditivo E05/E09 admin (AD-76): ampliar `GET/PUT /api/v1/admin/seguimiento` y `/api/v1/admin/seguimiento/parametros` con `deviceCityRadiusKm` (1..1000, default 100) y `deviceGatePhase` (`fase_1|fase_2_plus`, default `fase_1`) opcionales en `PUT` conservando el valor vigente si faltan; rotular `corralonExpectedArrival` como hora de cierre de jornada y hora esperada del corralón; el panel de parámetros de E09 expone ambos campos. E07 solo lee con `GET /api/v1/devices/settings`.
- Fuera de esta historia: alta por lote y vínculos (E07-S1), línea diaria y escalamiento (E07-S3), puerta Fase 1 y fixture (E07-S4).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E07-REQ-01, E07-REQ-02, E07-REQ-03, E07-REQ-04, E07-REQ-05, E07-REQ-06, E07-REQ-07, E07-REQ-11 | Sesiones de los cuatro roles sobre inventario, ficha, verificación y fotos; lectura de salud y de E05 | Supervisor administra y firma; dueño lee salud, verificación y fotos sin acciones; vendedor y administrador reciben `403` y redirección web; cada consulta queda en el despliegue; no existe segunda ingesta ni búfer de Traccar y E05 no se modifica al leer salud | Test API + Test de componente web + Integración (PostgreSQL) |
| E07-REQ-41, E07-REQ-42, E07-REQ-43, E07-REQ-44, E07-REQ-45, E07-REQ-46, E07-REQ-47, E07-REQ-48, E07-REQ-49, E07-REQ-50, E07-REQ-51, E07-REQ-53, E07-REQ-54, E07-REQ-55, E07-REQ-56 | Localizador con conexión y fix recientes, sin voltaje/ignición/velocidad/firmware/SIM, con voltaje fuera de rango y con `unit_reporting` ausente; consulta del dueño con vista abierta | Inventario y ficha muestran todos los indicadores con antigüedad contra `serverTime`, voltaje y rango esperado, velocidad en km/h ya convertida, firmware y SIM registrados, metadatos de instalación y estado de reporte de la unidad desde `unit_reporting`; faltantes muestran `null`/«sin dato» y nunca cero; el conteo de KR-3.1 sale de `unit_reporting`; sin saldo ni recarga de SIM; las lecturas de salud no escriben puntos, proyecciones ni E05 | Integración (PostgreSQL) + Test API + Test de componente web |
| E07-REQ-52 | Vista de Dispositivos abierta con pestaña visible y luego oculta | La vista consulta al abrir, refresca cada 45 s mientras está visible, pausa al ocultarse y relee al volver; no crea SSE nuevo; error de refresco conserva última lectura con hora y ofrece `Reintentar` | Test de componente web (temporizador falso) + Test API |
| E07-REQ-57, E07-REQ-58, E07-REQ-59, E07-REQ-60, E07-REQ-61, E07-REQ-62, E07-REQ-63, E07-REQ-64, E07-REQ-65, E07-REQ-66, E07-REQ-67 | Inicio de verificación de localizador vinculado; paso 1 con conexión de 119 s y 121 s; paso 2 con fix válido dentro/fuera del radio configurable; paso 3 con lecturas 12 V/24 V apagado y encendido, fuera de rango, en 0 o ausentes; paso 4 con cambio de ignición desde `started_at`; paso 5 con punto en jornada, unidad distinta o reloj corrido; intento de firma con paso fallido | `GET /verification` devuelve exactamente 5 pasos en orden 1..5 con `aprobado`/`fallido`/`pendiente`, hechos medidos y causa probable de la hoja; el radio se lee de configuración (100 km por defecto); `PUT readings` guarda ambas lecturas con origen `reporte`/`sitio`, firmware y autor/hora y actualiza `devices.last_voltage_*` sin tocar `telemetry_points`; paso 5 exige unidad vinculada, jornada de E05 y `origin_time` UTC; con un paso fallido `POST sign` responde `409 DEVICE_VERIFICATION_INCOMPLETE` con campos faltantes | Integración (PostgreSQL) + Test API + Test unitario de evaluación + Test de componente web |
| E07-REQ-68, E07-REQ-69, E07-REQ-70, E07-REQ-71, E07-REQ-72 | Subida de fotos `montaje` y `fusible` por supervisor con JPEG/PNG/WebP válido, tipo inválido, tamaño > 10 MiB, después de firmar; descarga por supervisor, dueño, vendedor y administrador | `PUT /devices/:id/photos/:kind` valida `Content-Type`, firma mágica y límite de 10 MiB; guarda `content`, `sha256`, autor y hora vinculados al localizador, unidad e instalación; reemplazo permitido solo antes de firmar; tras firmar `locked_at` bloquea cambios (`409 DEVICE_PHOTO_LOCKED`); `GET` devuelve bytes con `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff` y `Content-Disposition: inline`; vendedor y administrador reciben `403`; la firma exige ambas fotos y registra `installed_by`/`signer_name` de sesión con `signed_at` del servidor | Integración (PostgreSQL) + Test API + Test de componente web |
| E07-REQ-73, E07-REQ-74, E07-REQ-75, E07-REQ-76, E07-REQ-77, E07-REQ-78 | Revisión del mismo día tras instalación firmada: revisor igual al instalador (con mayúsculas/espacios), otro día local, sin defectos, defecto `corregido`, defecto `sin_corregir`, corrección posterior | La revisión exige instalación firmada sin revisión, mismo día local en `America/Mexico_City` y `reviewedByName` distinto de `signer_name`; muestra última conexión, voltaje, ignición encendida/apagada y velocidad km/h; registra revisor capturado, `recorded_by` de sesión, resultado, `review_snapshot` y defectos con autor/hora; `sin_corregir` responde `409 DEVICE_REVIEW_INCOMPLETE`; la revisión firmada y sus defectos son inmutables; la corrección posterior es `phase=posterior` y no cuenta para la señal de defectos; cada unidad con defecto `revision_dia` `corregido` cuenta para la puerta | Integración (PostgreSQL) + Test API + Test de componente web |
| Cambios aditivos E05/E09 admin y E05 telemetría (E07-REQ-11, E07-REQ-45, E07-REQ-49, E07-REQ-55, E07-REQ-61, E07-REQ-62) | Mapeo de sobre Traccar con y sin `attributes.power`/`softwareVersion`; punto atrasado; `GET/PUT /api/v1/admin/seguimiento/parametros` con campos nuevos omitidos y presentes; panel de parámetros de E09 | El punto conserva `voltage_v` y proyecta `last_voltage_*`/`last_reported_firmware*` solo con avance por `origin_time`, sin cuarentenar si faltan atributos; el firmware reportado no pisa el registrado; el administrador edita radio y fase con auditoría existente y los campos omitidos conservan su valor; la opción `fase_2_plus` aparece deshabilitada con nota visible hasta cerrar `OQ-E07-2`; `corralonExpectedArrival` se rotula como hora de cierre; E07 solo lee configuración | Test unitario `@geokontrol/telemetry` + Integración (PostgreSQL) + Test API + Test de componente web |

Verify: la salud muestra «sin dato» en faltantes y refresca cada 45 s; el supervisor no firma con un paso fallido o sin foto de montaje y fusible, el revisor distinto del mismo día firma con defectos corregidos y las firmas y fotos quedan bloqueadas e inmutables tras firmar.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/epic-dispositivos.md, section Requirements (E07-REQ-01..07, 11, 41..78)
- prd-epic — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/prd-epic-dispositivos/prd-epic-dispositivos.md, sections E07-UJ-2, E07-UJ-6, Rules, edge cases and failure modes, Requirements, Seams, Chunky story slice map
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/arch-epic-dispositivos.md, sections Story seam contracts (costura aditiva con E05, configuración del administrador, códigos de error), Data schema and migrations, Component and state flows (salud y refresco, verificación y revisión, fotos), Requirement coverage (AD-70, AD-71, AD-74, AD-75, AD-76, AD-80)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/contract.yaml, `GET /api/v1/devices`, `GET /api/v1/devices/:id`, `GET /api/v1/devices/settings`, `GET /api/v1/devices/:id/verification`, `POST /api/v1/devices/:id/verification/start`, `PUT /api/v1/devices/:id/verification/readings`, `POST /api/v1/devices/:id/verification/sign`, `POST /api/v1/devices/:id/verification/review`, `POST /api/v1/devices/:id/verification/corrections`, `PUT/GET /api/v1/devices/:id/photos/:kind`, DTOs `DeviceHealth`/`DeviceInventoryItem`/`DeviceVerification`/`DeviceInstallationDraft`/`DeviceInstallationSignature`/`DeviceReview`/`DevicePhotoMeta`, tablas `device_installations`/`device_reviews`/`device_review_defects`/`device_installation_photos`, cambios E05 `TelemetryEvent`/`normalizeAndStore`/`touchDevice` y `GET/PUT /api/v1/admin/seguimiento/parametros`
- checklist — _bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md, sections Montaje, Verificación en el sitio, Revisión del mismo día, Defectos que ya sabemos que aparecen
- design — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/EXPERIENCE.md, sections Screens and surfaces (Inventario, Ficha de salud, Verificación en sitio), Component patterns, State patterns, Key flows (E07-UJ-2, E07-UJ-6)
- mockup — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/mockups/dispositivos-1.html, estados Inventario, Verificación, Verificación fallida, Revisión del día, Revisión bloqueada, Dueño (lectura), Cargando, Vacío, Error, Sin permiso
- design system — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md y _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md
- decision — docs/decisions/adr-voltaje-y-firmware-de-localizador-por-extension-aditiva-de-e05.md; docs/decisions/adr-foto-comprobante-en-postgresql.md
- contracts — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml (devices, telemetry_points, unit_reporting, settings), _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml (`GET /api/v1/fuel/units`)

## Notes

- Decision: 2026-12-17 — corte adoptado del mapa de 4 historias del PRD de épica; esta historia comparte `E07-REQ-01..07` con las historias 1, 3 y 4, `E07-REQ-54` con la 4 y `E07-REQ-78` con la 4 conforme a la matriz 100 % del PRD.
- Decision: 2026-12-17 — el contrato resuelve las preguntas de producto de UX: `Instaló`/`signer_name` salen de la sesión (`users.full_name`), `Revisó` es nombre capturado distinto validado normalizado y `recorded_by` es la sesión; radio, cierre y fase los edita el administrador en `company_settings` vía E05/E09; las firmas y fotos son inmutables y las correcciones posteriores son defectos `posterior` que no cuentan para la puerta.
- Cambio aditivo E05/telemetría (AD-71): `TelemetryEvent` suma `voltageV` y `firmware` opcionales; `mapTraccarEnvelope` lee `attributes.power` (voltios) y `attributes.softwareVersion` (texto) si existen; `normalizeAndStore` inserta `telemetry_points.voltage_v`; `touchDevice` proyecta `devices.last_voltage_v`, `last_voltage_at`, `last_voltage_source='reporte'` y `last_reported_firmware`/`last_reported_firmware_at` con la misma regla de avance por `origin_time` que `last_seen_at`, sin cambiar rutas, sweep, deduplicación ni `unit_reporting`. `PUT readings` y la firma actualizan `last_voltage_*` con origen `sitio`; E07 nunca escribe `telemetry_points`.
- Cambio aditivo E05/E09 admin (AD-76): `AdminTrackingSettings` y `UpdateTrackingSettingsRequest` suman `deviceCityRadiusKm` y `deviceGatePhase`; el `PUT /api/v1/admin/seguimiento/parametros` `.strict()` acepta omitidos conservando el valor vigente; el panel `TrackingSettingsPanel.tsx` de E09 muestra ambos campos y rotula `corralonExpectedArrival` como hora de cierre de jornada y hora esperada del corralón; en ese panel la opción `fase_2_plus` queda deshabilitada con nota visible hasta cerrar `OQ-E07-2` (decisión del dueño 2026-12-17, coordinada con S4), mientras el backend conserva el campo y el comportamiento defensivo de la señal en rojo con motivo; la auditoría sigue siendo `telemetry_settings_updated_by/at`; E07 solo lee `company_settings` con `GET /devices/settings` y no agrega una segunda hora de cierre.
- Endpoints de esta historia: lectura `GET /api/v1/devices`, `GET /api/v1/devices/:id`, `GET /api/v1/devices/settings`, `GET /api/v1/devices/:id/verification`, `GET /api/v1/devices/:id/photos/:kind` para `supervisor` y `dueño`; escritura solo `supervisor`: `POST /verification/start`, `PUT /verification/readings`, `POST /verification/sign`, `POST /verification/review`, `POST /verification/corrections`, `PUT /photos/:kind` con `bodyLimit` 10485760. Traduce `413` a `DEVICE_PHOTO_TOO_LARGE` y `415` a `DEVICE_PHOTO_UNSUPPORTED_TYPE`.
- Tablas y reglas: lee `devices`, `telemetry_points`, `unit_reporting`, `company_settings`, `users`; escribe `device_installations`, `device_reviews`, `device_review_defects`, `device_installation_photos` y columnas aditivas de `devices` (lecturas en sitio y auditoría de firmware al firmar). La evaluación de pasos 1, 2, 4 y 5 es determinista en backend contra el reloj del servidor; el paso 3 usa el borrador; `device_reviews_validate` exige instalación firmada, mismo día local y revisor distinto; `device_installations_guard` y `device_installation_photos_guard_locked` bloquean mutaciones tras firmar.
- Open question: OQ-E07-3 — el nombre exacto de los atributos de voltaje y firmware en la versión fijada de Traccar se confirma en la prueba de humo de E05; no bloquea construir y se asume `attributes.power` y `attributes.softwareVersion` con `null` si faltan y sin cuarentenar el punto.
- Assumption: OQ-E07-3 — el mapeo de atributos es aditivo y si la prueba de humo confirma otro nombre se corrige el mapeo sin cambiar el contrato de E07 ni la columna `telemetry_points.voltage_v`.
- Notas para el constructor: el refresco de salud es de 45 s (`30–60 s` del requisito) solo con la pestaña visible, pausa al ocultarse y relee al volver; la antigüedad se calcula contra `serverTime` de la respuesta; `GET /verification` no escribe y `Leer del último reporte` llena la UI con `lastReport` para guardar luego con origen `reporte`; la causa probable de cada paso es la de la hoja (paso 1 APN/puerto/SIM sin datos; paso 2 sin fix bajo metal/antena tapada; paso 3 voltaje en 0 masa mala; paso 4 ignición invertida ramal equivocado; paso 5 hora corrida o puntos duplicados); el criterio del semáforo de continuidad no se implementa aquí, la señal de defectos solo cuenta unidades con defecto `revision_dia` corregido.
- Check beyond criteria (riesgo alto): prueba de integración PostgreSQL que intenta `UPDATE`/`DELETE` sobre una instalación firmada, una revisión firmada y una foto con `locked_at` y verifica que los triggers lo rechazan, más una prueba de descarga autenticada que confirma `403` para vendedor/administrador y cabeceras de no caché y `nosniff` para supervisor/dueño.
- Decision: 2026-12-18 - cerrado en `done`. Verificación de esta corrida sobre `1ad352c` (11:10–11:23 locales): `pnpm -r typecheck` limpio (11:10:29–11:11:47), `pnpm build` OK (11:13:51–11:17:41), `core` 35/35, `telemetry` 205/205, `analysis` 18/18, `fuel` 18/18, `worker` 74/74, suite web 278/278 (15 archivos) y suite de API 424/424 (33 archivos) contra PostgreSQL 18 desechable en el puerto 55432. Se revisaron la costura aditiva E05/telemetría (`attributes.power`/`softwareVersion` → `telemetry_points.voltage_v` y proyección en `devices` sin cuarentenar ni duplicar ingesta), extensión aditiva de administración (`deviceCityRadiusKm`, `deviceGatePhase`, opción `fase_2_plus` deshabilitada con nota), salud con refresco de 45 s sin SSE, verificación determinista de cinco pasos, fotos autenticadas con bloqueo al firmar, firma inmutable, revisión del mismo día por segunda persona distinta y correcciones posteriores, con triggers de inmutabilidad y 403 a vendedor/administrador. Parches de revisión en `1ad352c`; los diferidos (OQ-E07-3, OQ-E07-2 y alcance S3/S4) quedan en `deferred-work.md`.
