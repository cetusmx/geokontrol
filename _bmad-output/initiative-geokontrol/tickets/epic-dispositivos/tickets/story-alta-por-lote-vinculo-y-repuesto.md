---
id: 1
type: story
title: "Alta por lote, vínculo y repuesto"
parent: epic-dispositivos
covers: [E07-REQ-01, E07-REQ-02, E07-REQ-03, E07-REQ-04, E07-REQ-05, E07-REQ-06, E07-REQ-07, E07-REQ-08, E07-REQ-09, E07-REQ-10, E07-REQ-12, E07-REQ-13, E07-REQ-14, E07-REQ-15, E07-REQ-16, E07-REQ-17, E07-REQ-18, E07-REQ-19, E07-REQ-20, E07-REQ-21, E07-REQ-22, E07-REQ-23, E07-REQ-24, E07-REQ-25, E07-REQ-26, E07-REQ-27, E07-REQ-28, E07-REQ-29, E07-REQ-30, E07-REQ-31, E07-REQ-32, E07-REQ-33, E07-REQ-34, E07-REQ-35, E07-REQ-36, E07-REQ-37, E07-REQ-38, E07-REQ-39, E07-REQ-40]
okrs: []
invariants: [INV-1, INV-15, INV-17]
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
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml
]
after: [epic-seguimiento-en-vivo]
refined: true
hitl: false
risk: high
---

# Alta por lote, vínculo y repuesto

## Description

El supervisor administra el inventario de localizadores Teltonika FMC130 MCIB0: alta por lote con escaneo o excepción manual marcada y auditada, lote parcial con motivo por fila, y vínculo, reasignación, repuesto y baja con autor, hora e historial intacto. La sección Dispositivos queda disponible para supervisor y dueño en la lectura, con vendedor y administrador rechazados y sin tocar la historia operativa de la unidad (AD-2).

Recorridos: `E07-UJ-1` y `E07-UJ-3`.

## Requirements

- **E07-REQ-01 — Vista Dispositivos:** El sistema shall ofrecer la sección Dispositivos al rol `supervisor`.
- **E07-REQ-02 — Administración del supervisor:** El sistema shall permitir al supervisor administrar localizadores, vínculos, verificación y evidencia.
- **E07-REQ-03 — Lectura del dueño:** El sistema shall permitir al dueño consultar Dispositivos, verificación, línea diaria y puerta Fase 1 en solo lectura.
- **E07-REQ-04 — Rechazo a vendedor:** IF un Usuario con rol `vendedor` solicita Dispositivos o sus API, THEN el sistema shall rechazar la consulta.
- **E07-REQ-05 — Rechazo a administrador:** IF un Usuario con rol `administrador` solicita Dispositivos o sus API, THEN el sistema shall rechazar la consulta.
- **E07-REQ-06 — Solo lectura del dueño:** El sistema shall no ofrecer al dueño acciones de alta, edición, reasignación, verificación, acuse ni exportación.
- **E07-REQ-07 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de la empresa desplegada ([INV-15](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E07-REQ-08 — Inventario de localizadores:** El sistema shall listar los localizadores activos e inactivos con su unidad vigente y su última salud.
- **E07-REQ-09 — Alta sin unidad:** El sistema shall permitir dar de alta un localizador sin unidad asignada como refacción.
- **E07-REQ-10 — Exclusión de refacción:** IF un localizador no está vinculado a una unidad activa, THEN el sistema shall excluirlo de la línea diaria y del conteo de `KR-3.1`.
- **E07-REQ-12 — Alta por lote:** El sistema shall permitir al supervisor dar de alta un lote de localizadores desde Dispositivos.
- **E07-REQ-13 — Escaneo de IMEI:** El sistema shall exigir la captura del IMEI por escaneo en cada fila del lote.
- **E07-REQ-14 — Escaneo de ICCID:** El sistema shall exigir la captura del ICCID por escaneo en cada fila del lote.
- **E07-REQ-15 — Excepción manual marcada:** IF el supervisor captura un IMEI o ICCID a mano, THEN el sistema shall exigir confirmación explícita y registrar la marca de excepción.
- **E07-REQ-16 — IMEI válido:** El sistema shall rechazar una fila con IMEI de formato inválido.
- **E07-REQ-17 — ICCID válido:** El sistema shall rechazar una fila con ICCID de formato inválido.
- **E07-REQ-18 — Variante MCIB0 obligatoria:** El sistema shall exigir confirmar la variante MCIB0 en cada fila del alta.
- **E07-REQ-19 — Rechazo de variante incorrecta:** IF la variante no es MCIB0, THEN el sistema shall rechazar la fila e impedir la instalación.
- **E07-REQ-20 — Confirmación contra etiqueta:** El sistema shall exigir al supervisor confirmar que el IMEI escaneado coincide con la etiqueta del equipo.
- **E07-REQ-21 — Firmware registrado:** El sistema shall registrar la versión de firmware leída del equipo en la identificación del localizador.
- **E07-REQ-22 — Cambio de firmware auditado:** WHEN el supervisor cambia el firmware registrado, el sistema shall guardar autor, hora y motivo del cambio.
- **E07-REQ-23 — Estado de SIM registrado:** El sistema shall registrar el estado de la SIM (`activa`, `sin_datos` o `suspendida`) indicado por el supervisor.
- **E07-REQ-24 — Cambio de SIM auditado:** WHEN el supervisor cambia el estado de la SIM, el sistema shall guardar autor y hora del cambio.
- **E07-REQ-25 — Resultado por fila:** El sistema shall devolver por cada fila del lote si fue aceptada o rechazada con su motivo.
- **E07-REQ-26 — Lote parcial:** IF una fila del lote es rechazada, THEN el sistema shall aceptar las filas válidas y no cancelar el lote completo.
- **E07-REQ-27 — Duplicado de IMEI rechazado:** IF el IMEI ya existe en el inventario, THEN el sistema shall rechazar la fila con motivo de duplicado.
- **E07-REQ-28 — Duplicado de ICCID rechazado:** IF el ICCID ya está asignado a otro localizador, THEN el sistema shall rechazar la fila con motivo de duplicado.
- **E07-REQ-29 — Equipo ya activo en la misma unidad:** IF el localizador ya está activo en la misma unidad, THEN el sistema shall no crear un duplicado y reportarlo como existente.
- **E07-REQ-30 — Sin instalación de rechazado:** El sistema shall no habilitar la verificación en sitio de una fila rechazada.
- **E07-REQ-31 — Vincular equipo a unidad:** El sistema shall permitir al supervisor vincular un localizador activo a una unidad activa del catálogo.
- **E07-REQ-32 — Vínculo vigente único:** El sistema shall registrar un solo localizador vigente por unidad y conservar los vínculos anteriores.
- **E07-REQ-33 — Reasignación con confirmación:** IF el localizador está vinculado a otra unidad, THEN el sistema shall exigir confirmación antes de reasignarlo.
- **E07-REQ-34 — Cierre del vínculo anterior:** WHEN el supervisor confirma una reasignación, el sistema shall cerrar el vínculo anterior con autor y hora.
- **E07-REQ-35 — Repuesto en la misma unidad:** WHEN el supervisor confirma un repuesto, el sistema shall cerrar el vínculo del localizador anterior y activar el nuevo.
- **E07-REQ-36 — Autor y hora del vínculo:** El sistema shall guardar autor y hora en cada alta de vínculo, reasignación, reemplazo y baja.
- **E07-REQ-37 — Historia de la unidad intacta:** El sistema shall no crear, dividir, editar ni borrar puntos, viajes o vínculos históricos al cambiar el localizador ([AD-2](../../../arch-spine-geokontrol/arch-spine-geokontrol.md#ad-2--la-unidad-es-el-sujeto-del-dato-operativo), [INV-17](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E07-REQ-38 — Procedencia conservada:** El sistema shall conservar el localizador de procedencia en cada punto de telemetría ya guardado ([INV-1](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E07-REQ-39 — Baja de vínculo o equipo:** El sistema shall permitir al supervisor dar de baja un vínculo o un localizador con autor y hora.
- **E07-REQ-40 — Trazabilidad del reemplazo:** El sistema shall registrar unidad, localizador anterior, localizador nuevo, autor y hora en cada reemplazo.

## Invariants & Boundaries

- Binding invariants: `INV-1` (fuente declarada), `INV-15` (aislamiento por empresa) e `INV-17` (punto de telemetría inmutable).
- Must not change: las cinco columnas fijadas de `devices` (`imei`, `unit_id`, `is_active`, `last_seen_at`, `last_point_at`) conservan nombre, tipo y nulabilidad (AD-41); E05 conserva la ingesta, telemetría, barrido, cuarentena y búfer; E02/E09 conservan unidades, viajes, paradas y rutas; E07 nunca escribe `telemetry_points`, `trips`, `trip_planned_routes`, `trip_verdicts`, `geofence_events`, `unit_reporting` ni `company_settings`; sin columna de empresa (AD-1) y sin OSRM.
- Dependencies: la épica espera a `epic-seguimiento-en-vivo` (E05) por el contenedor de Traccar, el worker normalizador y la tabla `devices`; consume sesión y roles de E01, unidades de E09 y el selector `GET /api/v1/fuel/units` de E04. Las historias 2 a 4 comparten este módulo API/web y van después de esta en la misma línea ordenada.
- Fuera de esta historia: salud y refresco (E07-S2), verificación, firma, fotos y revisión (E07-S2), línea diaria y escalamiento (E07-S3), puerta Fase 1 y fixture (E07-S4).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E07-REQ-01, E07-REQ-02, E07-REQ-03, E07-REQ-04, E07-REQ-05, E07-REQ-06, E07-REQ-07 | Sesiones de `supervisor`, `dueño`, `vendedor` y `administrador` sobre `/dispositivos` y `/api/v1/devices*` | Supervisor administra; dueño lee sin acciones de escritura; vendedor y administrador reciben `403 FORBIDDEN` y la web los redirige a `/mostrador` o `/admin/cuentas`; cada consulta queda limitada al despliegue; sin columna de empresa | Test API + Test de componente web + Integración (PostgreSQL) |
| E07-REQ-08, E07-REQ-09, E07-REQ-10, E07-REQ-12 | Inventario vacío y con equipos activos, inactivos y refacciones; alta de lote sin unidad | `GET /devices` lista activos e inactivos con unidad vigente y salud ordenados activos primero, `unit.code`, `imei`; un equipo sin unidad queda como refacción y se excluye de línea diaria y `KR-3.1`; alta de lote solo para supervisor | Integración (PostgreSQL) + Test API + Test de componente web |
| E07-REQ-13, E07-REQ-14, E07-REQ-15, E07-REQ-16, E07-REQ-17, E07-REQ-18, E07-REQ-19, E07-REQ-20, E07-REQ-21, E07-REQ-22, E07-REQ-23, E07-REQ-24, E07-REQ-25, E07-REQ-26, E07-REQ-27, E07-REQ-28, E07-REQ-29, E07-REQ-30 | Lote mixto (1..100 filas): escaneo válido, captura manual confirmada y sin confirmar, IMEI/ICCID inválidos, variante no MCIB0 o sin confirmar, etiqueta sin confirmar, firmware y SIM presentes/ausentes, IMEI/ICCID duplicados, equipo ya activo en la misma unidad, unidad inactiva | `POST /devices/intake-batches` responde 200 con conteos y resultado por fila `aceptada`/`rechazada`/`existente` y motivo; filas válidas se crean con firmware, SIM, fuentes de captura y `manual_exception` auditada; las rechazadas no crean `devices`, no crean vínculo ni habilitan verificación; la existente no duplica; `PATCH /:id/firmware` exige motivo y guarda autor/hora/motivo, y `PATCH /:id/sim` guarda autor y hora del cambio de estado | Integración (PostgreSQL) + Test API + Test de componente web |
| E07-REQ-31, E07-REQ-32, E07-REQ-33, E07-REQ-34, E07-REQ-35, E07-REQ-36, E07-REQ-37, E07-REQ-38, E07-REQ-39, E07-REQ-40 | Vincular repuesto a unidad activa; reasignar desde otra unidad; unidad destino ocupada; reemplazar por repuesto; dar de baja vínculo y localizador; intentar cambiar historial o telemetría | Vincular sin conflicto no pide confirmación; reasignación y repuesto con `confirm=true` cierran el vínculo anterior con autor/hora y motivo; reemplazo guarda unidad, anterior, nuevo, autor y hora; un solo vínculo vigente por unidad y por localizador; bajas conservan historial y evidencia; puntos, viajes y `device_id` de procedencia no se editan ni borran; triggers rechazan `UPDATE`/`DELETE` de vínculos cerrados y telemetría | Integración (PostgreSQL) + Test API |
| Cambios aditivos y migraciones (E07-REQ-07, E07-REQ-08, E07-REQ-15, E07-REQ-32, E07-REQ-37) | Ciclo de migraciones arriba/abajo; inspección de columnas, índices y triggers; guard web de `/dispositivos/*` | `202612170002_dispositivos_devices.sql` y `202612170003_dispositivos_operations.sql` aplican y revierten; `devices` suma solo columnas aditivas con `devices_iccid_uidx`; `telemetry_points.voltage_v` queda nullable; `company_settings` suma radio y fase; tablas `device_*` sin columna de empresa y con triggers append-only/guard; el guard web acepta solo `supervisor`/`dueño` y la navegación muestra Dispositivos a ambos | Suite de migraciones + Integración (PostgreSQL) + Test de componente web |

Verify: un supervisor da de alta un lote mixto con una fila manual confirmada y una rechazada, vincula un equipo y luego lo reemplaza por repuesto; la fila rechazada no habilita verificación, el vínculo anterior se cierra con autor y hora y los puntos y viajes ya guardados de la unidad no cambian.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/epic-dispositivos.md, section Requirements (E07-REQ-01..10, 12..40)
- prd-epic — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/prd-epic-dispositivos/prd-epic-dispositivos.md, sections E07-UJ-1, E07-UJ-3, Rules, edge cases and failure modes, Requirements, Chunky story slice map
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/arch-epic-dispositivos.md, sections Story seam contracts, Data schema and migrations, Component and state flows (alta por lote, vínculo/repuesto), Requirement coverage (AD-70, AD-72, AD-73, AD-80)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/contract.yaml, `GET /api/v1/devices`, `GET /api/v1/devices/:id`, `POST /api/v1/devices/intake-batches`, `POST /api/v1/devices/:id/link`, `POST /api/v1/devices/:id/replace`, `POST /api/v1/devices/:id/unlink`, `POST /api/v1/devices/:id/deactivate`, `PATCH /api/v1/devices/:id/firmware`, `PATCH /api/v1/devices/:id/sim`, DTOs `DeviceInventoryItem`/`DeviceDetail`/`DeviceIntake*`/`DeviceLinkRecord`, tablas `device_intake_*`/`device_links`/`device_firmware_changes`/`device_sim_changes`, migraciones `202612170002_dispositivos_devices.sql` y `202612170003_dispositivos_operations.sql`
- checklist — _bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md, sections Identificación, Repuestos, Documentos base
- design — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/EXPERIENCE.md, sections Screens and surfaces (Dispositivos, Inventario, Alta por lote, Ficha de salud, Vínculo/reasignación/repuesto), Component patterns, State patterns, Key flows (E07-UJ-1, E07-UJ-3)
- mockup — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/mockups/dispositivos-1.html, estados Inventario, Alta por lote, Alta: rechazos, Vínculo / repuesto, Dueño (lectura), Cargando, Vacío, Error, Sin permiso
- design system — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md y _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md
- contracts — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml (tabla `devices`, esquema base AD-41), _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml (`GET /api/v1/fuel/units`)

## Notes

- Decision: 2026-12-17 — corte adoptado del mapa de 4 historias del PRD de épica; esta historia comparte `E07-REQ-01..07` con las historias 2 a 4 y `E07-REQ-10` con la historia 3 conforme a la matriz 100 % del PRD. Se mantiene la cobertura verbatim del mapa sin mover alcance.
- Decision: 2026-12-17 — las dos migraciones del contrato se crean en esta primera historia como base de esquema reversible para no fragmentar las tablas `device_*` en migraciones no previstas; las historias 2 a 4 consumen tablas y triggers resultantes sin editarlas.
- Cambio aditivo E05/telemetría (AD-71): la migración `202612170002_dispositivos_devices.sql` suma `telemetry_points.voltage_v` nullable y las columnas aditivas de `devices` (`iccid`, `variant`, `firmware`, `sim_status`, `last_voltage_*`, `last_reported_firmware*`, captura, registro y baja); el mapeo de atributos de Traccar y la proyección de salud se implementan en la historia 2. Las cinco columnas fijadas de AD-41 no cambian.
- Cambio aditivo E01/web (AD-80, AD-14): guard web de `/dispositivos/*` con `supervisor` y `dueño` y redirección de `vendedor`/`administrador` por `REDIRECT_MAP`; entrada de navegación `Dispositivos` en encabezados y barra lateral de ambos roles; el dueño no renderiza acciones de escritura ni recibe rutas de escritura. No se modifica el plugin de autenticación.
- Endpoints de esta historia: `GET /api/v1/devices`, `GET /api/v1/devices/:id`, `POST /api/v1/devices/intake-batches`, `POST /api/v1/devices/:id/link`, `POST /api/v1/devices/:id/replace`, `POST /api/v1/devices/:id/unlink`, `POST /api/v1/devices/:id/deactivate`, `PATCH /api/v1/devices/:id/firmware`, `PATCH /api/v1/devices/:id/sim`; se consume `GET /api/v1/fuel/units` de E04 (ya construido, `done`) para el selector de unidades activas e inactivas sin duplicar el catálogo. Las lecturas aceptan `supervisor` y `dueño`; toda escritura solo `supervisor`; `vendedor` y `administrador` reciben `403`.
- Tablas y reglas: `device_intake_batches`, `device_intake_rows`, `device_links`, `device_firmware_changes`, `device_sim_changes`, `devices` (columnas aditivas). `device_links_active_unit_uidx` y `device_links_active_device_uidx` garantizan un vínculo vigente; el alta parcial usa un `SAVEPOINT` por fila y persiste también las rechazadas; `devices.unit_id` es proyección del vínculo vigente; el repuesto acepta solo repuesto activo sin unidad y exige `confirm=true` cuando hay reasignación o unidad destino ocupada; las filas rechazadas no crean `devices` ni habilitan verificación.
- Notas para el constructor: el servidor es la autoridad de formato (`^\\d{15}$` para IMEI, `^\\d{18,22}$` para ICCID), no se exige Luhn; todos los autores y horas salen de `request.authUser` y del reloj del servidor; el alta y cada cambio deben dejar auditoría y motivo cuando el contrato lo pida (`DEVICE_NO_CHANGE`, `DEVICE_CONFIRMATION_REQUIRED`, `DEVICE_INACTIVE`, `DEVICE_UNIT_NOT_ACTIVE`, `DEVICE_NOT_LINKED`); los códigos de motivo de fila viajan en `rows[].reasonCode` con el catálogo de 13 códigos; no hay endpoint de edición ni borrado de historial.
- Check beyond criteria (riesgo alto): prueba de integración PostgreSQL que verifica que tras reasignar o reemplazar por repuesto, `telemetry_points` y viajes previos permanecen sin cambios, la procedencia `device_id` se conserva y los triggers rechazan `UPDATE`/`DELETE` sobre vínculos cerrados y puntos existentes.
- Decision: 2026-12-17 - cerrado en `done`. Verificación de esta corrida sobre `f0fb935` (23:28–23:41 locales): `pnpm -r typecheck` limpio (23:28:50–23:30:03), `pnpm build` OK (23:39:30–23:41:07), `core` 33/33, suite web 270/270 (14 archivos) y suite de API 412/412 (32 archivos) contra PostgreSQL 18 desechable en el puerto 55432. Se revisaron roles/rechazo a vendedor y administrador, inventario con refacciones y salud mínima, alta por lote parcial con SAVEPOINT por fila y excepción manual auditada (13 reasonCode), vínculo único vigente, reasignación/repuesto con confirmación, baja, auditoría de firmware/SIM, triggers de inmutabilidad e historia de telemetría/viajes intacta. Parches de revisión en `f0fb935`; los diferidos (pestañas S2–S4 con marcador y endurecimiento del down de `202612170004`) quedan registrados en `deferred-work.md`.
