---
id: 3
type: story
title: "Línea diaria de equipos sin reporte y escalamiento"
parent: epic-dispositivos
covers: [E07-REQ-01, E07-REQ-02, E07-REQ-03, E07-REQ-04, E07-REQ-05, E07-REQ-06, E07-REQ-07, E07-REQ-10, E07-REQ-79, E07-REQ-80, E07-REQ-81, E07-REQ-82, E07-REQ-83, E07-REQ-84, E07-REQ-85, E07-REQ-86, E07-REQ-87, E07-REQ-88, E07-REQ-89, E07-REQ-90, E07-REQ-91, E07-REQ-92, E07-REQ-93, E07-REQ-94, E07-REQ-95]
okrs: [OKR-3]
invariants: [INV-15]
context: [
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/epic-dispositivos.md,
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/prd-epic-dispositivos/prd-epic-dispositivos.md,
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/arch-epic-dispositivos.md,
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/contract.yaml,
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/EXPERIENCE.md,
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/mockups/dispositivos-2.html,
  _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md,
  _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md,
  _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md,
  _bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md,
  _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml
]
after: [2]
refined: true
hitl: false
risk: high
---

# Línea diaria de equipos sin reporte y escalamiento

## Description

Al cierre de jornada configurable (20:00 `America/Mexico_City` por defecto) el worker `devices-daily-line` genera por fecha un snapshot inmutable de localizadores activos de unidades activas sin punto aceptado en las 24 h previas, incluidos los nunca reportados y excluidas las refacciones. Supervisor y dueño leen la línea en Dispositivos y en el tablero, ven el vacío explícito y reciben el aviso de escalamiento al segundo día consecutivo; solo el supervisor acusa con autor y hora y no hay SMS, correo ni push (D-8).

Recorridos: `E07-UJ-4`.

## Requirements

- **E07-REQ-01 — Vista Dispositivos:** El sistema shall ofrecer la sección Dispositivos al rol `supervisor`.
- **E07-REQ-02 — Administración del supervisor:** El sistema shall permitir al supervisor administrar localizadores, vínculos, verificación y evidencia.
- **E07-REQ-03 — Lectura del dueño:** El sistema shall permitir al dueño consultar Dispositivos, verificación, línea diaria y puerta Fase 1 en solo lectura.
- **E07-REQ-04 — Rechazo a vendedor:** IF un Usuario con rol `vendedor` solicita Dispositivos o sus API, THEN el sistema shall rechazar la consulta.
- **E07-REQ-05 — Rechazo a administrador:** IF un Usuario con rol `administrador` solicita Dispositivos o sus API, THEN el sistema shall rechazar la consulta.
- **E07-REQ-06 — Solo lectura del dueño:** El sistema shall no ofrecer al dueño acciones de alta, edición, reasignación, verificación, acuse ni exportación.
- **E07-REQ-07 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de la empresa desplegada ([INV-15](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E07-REQ-10 — Exclusión de refacción:** IF un localizador no está vinculado a una unidad activa, THEN el sistema shall excluirlo de la línea diaria y del conteo de `KR-3.1`.
- **E07-REQ-79 — Generación al cierre:** El sistema shall generar la línea diaria de equipos sin reporte al cierre de jornada.
- **E07-REQ-80 — Cierre configurable:** El sistema shall cerrar la jornada a las 20:00 en `America/Mexico_City` por defecto, configurable por empresa.
- **E07-REQ-81 — Ventana de 24 horas:** El sistema shall marcar «sin reporte» el localizador activo de unidad activa sin punto aceptado en las 24 h previas al cierre.
- **E07-REQ-82 — Nunca reportado:** IF un localizador vinculado nunca envió un punto aceptado, THEN el sistema shall incluirlo como «sin reporte».
- **E07-REQ-83 — Línea diaria visible:** El sistema shall mostrar la línea diaria en el tablero al supervisor y al dueño.
- **E07-REQ-84 — Línea vacía explícita:** WHEN no hay equipos sin reporte, el sistema shall mostrar la línea vacía con un mensaje explícito.
- **E07-REQ-85 — Detalle de la línea:** El sistema shall mostrar por equipo sin reporte unidad, IMEI, última conexión y antigüedad.
- **E07-REQ-86 — Snapshot diario:** El sistema shall conservar la línea diaria generada por fecha de cierre sin recalcularla al abrirla.
- **E07-REQ-87 — Consulta histórica:** El sistema shall permitir al supervisor y al dueño consultar las líneas diarias anteriores por fecha.
- **E07-REQ-88 — Escalamiento al segundo día:** WHEN el mismo localizador aparece dos líneas diarias consecutivas, el sistema shall marcarlo como escalado.
- **E07-REQ-89 — Aviso en tablero:** WHEN existe un escalamiento, el sistema shall mostrar un aviso en el tablero del supervisor y del dueño.
- **E07-REQ-90 — Aviso solo tablero:** El sistema shall no enviar avisos de `E07` por SMS, correo ni push ([D-8](../../../../architecture-geokontrol/decisiones-tecnicas.md)).
- **E07-REQ-91 — Acuse del supervisor:** El sistema shall permitir al supervisor marcar el aviso como atendido guardando autor y hora.
- **E07-REQ-92 — Acuse obligatorio del supervisor:** El sistema shall exigir el acuse del supervisor para cerrar el aviso del día.
- **E07-REQ-93 — Dueño sin acuse:** El sistema shall permitir al dueño ver el escalamiento en solo lectura sin exigirle acuse.
- **E07-REQ-94 — Reincidencia:** IF el equipo sigue sin reporte en la línea del día siguiente, THEN el sistema shall generar un nuevo escalamiento aunque el anterior esté atendido.
- **E07-REQ-95 (OKR-3) — Línea diaria como vigilancia:** El sistema shall mantener la línea diaria para detectar un localizador muerto en corralón aunque no haya viaje abierto.

## Invariants & Boundaries

- Binding invariants: `INV-15` (aislamiento por empresa).
- Must not change: E07 nunca escribe `telemetry_points`, `unit_reporting`, `geofence_events`, `trip_verdicts`, `trips` ni `device_links`; la línea diaria es un snapshot inmutable por `close_date` y no se recalcula al abrirla; un punto atrasado posterior actualiza la salud corriente y la línea siguiente, nunca la emitida; el aviso vive solo en el tablero y en Dispositivos, sin SMS, correo ni push; el tablero `/monitoreo` no abre un SSE nuevo ni toca el SSE de E05; el dueño nunca acusa.
- Dependencies: va después de la historia 2 por la línea ordenada de módulo API/core/web y porque consume la configuración de cierre y el endpoint de ajustes de dispositivo; consume `devices`/`device_links` de la historia 1, `telemetry_points`, `unit_reporting` y `company_settings.corralon_expected_arrival` de E05, unidades de E09 y el tablero `/monitoreo` de E05.
- Cambios aditivos requeridos: job nuevo `devices-daily-line` en `apps/worker` (cada 60 s, advisory lock local `20261222`, sin costura HTTP ni estado en memoria, escribe directo en PostgreSQL); en `apps/web` `/monitoreo` suma tarjeta compacta de línea diaria y franja `alert-banner-warn` de escalamientos con relectura al abrir, al enfocar y cada 60 s visible, acuse solo supervisor y solo lectura del dueño; nueva pestaña `/dispositivos/linea-diaria` con histórico por `?date=YYYY-MM-DD`; no se agrega flujo SSE ni se modifican rutas de E05.
- Fuera de esta historia: alta, vínculos y repuesto (E07-S1), salud, verificación, fotos y revisión (E07-S2), puerta Fase 1 y fixture (E07-S4).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E07-REQ-01, E07-REQ-02, E07-REQ-03, E07-REQ-04, E07-REQ-05, E07-REQ-06, E07-REQ-07 | Sesiones de los cuatro roles sobre `/dispositivos/linea-diaria`, `/api/v1/devices/daily-line`, `/escalations`, `/board-summary` y `/escalations/:id/ack` | Supervisor y dueño leen línea, histórico y avisos; dueño no tiene botón ni puede acusar (`403` en escritura); vendedor y administrador reciben `403` y redirección web; cada consulta queda en el despliegue | Test API + Test de componente web + Integración (PostgreSQL) |
| E07-REQ-10, E07-REQ-79, E07-REQ-80, E07-REQ-81, E07-REQ-82 | Job `devices-daily-line` con `APP_TIMEZONE=America/Mexico_City`, cierre 20:00 y cierre configurado distinto; equipos activos de unidades activas con y sin punto aceptado en la ventana `(closed_at - 24 h, closed_at]`, equipo nunca reportado, punto anterior a la ventana, refacción sin unidad, unidad inactiva y localizador inactivo | El worker genera la línea de ayer si falta y la de hoy cuando la hora local pasó el cierre, con `closed_at` calculado en la zona de aplicación y `window_start = closed_at - 24 h`; incluye activos de unidades activas sin punto aceptado y nunca reportados con `neverReported=true`; excluye refacciones, unidades inactivas y localizadores inactivos; corre bajo advisory lock y es idempotente por `close_date` | Test unitario/integración worker (reloj controlado) + Integración (PostgreSQL) |
| E07-REQ-83, E07-REQ-84, E07-REQ-85, E07-REQ-86, E07-REQ-87 | Consulta de línea por fecha con ítems, línea generada vacía, fecha sin línea, hoy antes del cierre, sin histórico y fecha inválida o futura; punto atrasado insertado después del cierre | `GET /daily-line` devuelve por `date=YYYY-MM-DD` o última generada: `state=generada` con `items` de unidad, IMEI, última conexión, antigüedad, `neverReported` y `escalated`, o `empty=true` e `itemCount=0` con mensaje explícito; `state=no_generada` con `scheduledCloseAt`, `latestCloseDate` y `hasAnyLine` cuando no existe; nunca recalcula ni reescribe el snapshot; fecha inválida/futura responde `400 VALIDATION_ERROR` con `fields.date`; la UI muestra `Fotografía del cierre · no se recalcula al abrir` | Integración (PostgreSQL) + Test API + Test de componente web |
| E07-REQ-88, E07-REQ-89, E07-REQ-90, E07-REQ-91, E07-REQ-92, E07-REQ-93, E07-REQ-94, E07-REQ-95 | Mismo `device_id` en dos líneas consecutivas; tercer día consecutivo tras acuse; aviso atendido; consulta del dueño; tablero con y sin pendientes; ausencia de proveedores de mensajería | La línea del segundo día marca `escalated=true` y crea una fila `pendiente` en `device_daily_line_escalations` con `previous_close_date=close_date-1`; el tablero y la pestaña muestran el aviso para supervisor y dueño, la franja solo con pendientes y sin canales externos; `POST /escalations/:id/ack` solo supervisor pasa a `atendido` con `acknowledged_by` y `acknowledged_at` del servidor; el dueño ve el aviso sin acuse; reincidencia al día siguiente crea una fila nueva aunque la anterior esté atendida; la línea detecta el localizador muerto en corralón sin viaje abierto | Integración (PostgreSQL) + Test API + Test de componente web + prueba estática de ausencia de SMS/correo/push |
| Cambios aditivos worker y web `/monitoreo` (E07-REQ-83, E07-REQ-89, E07-REQ-90, E07-REQ-93) | Arranque del worker en cada ciclo; tablero `/monitoreo` con sesiones de supervisor y dueño, foco/visibilidad y error de lectura | El worker ejecuta el job cada 60 s bajo advisory lock y no llama a HTTP; `/monitoreo` lee `GET /api/v1/devices/board-summary` al abrir, al enfocar y cada 60 s visible, conserva la última lectura si falla, ofrece `Reintentar`, muestra acuse en línea solo al supervisor y solo lectura al dueño, y no abre un SSE nuevo | Test unitario worker + Test de componente web + revisión de red |

Verify: al pasar la hora de cierre la línea incluye nunca reportados y excluye refacciones; un equipo repetido dos fechas consecutivas genera escalamiento reincidente y el acuse del supervisor guarda autor y hora sin canales externos.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/epic-dispositivos.md, section Requirements (E07-REQ-01..07, 10, 79..95)
- prd-epic — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/prd-epic-dispositivos/prd-epic-dispositivos.md, sections E07-UJ-4, Rules, edge cases and failure modes, Requirements, Instrumentation, Seams, Chunky story slice map
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/arch-epic-dispositivos.md, sections Story seam contracts, Data schema and migrations, Component and state flows (línea diaria, escalamiento y tablero), Requirement coverage (AD-76, AD-77, AD-80)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/contract.yaml, `GET /api/v1/devices/daily-line`, `GET /api/v1/devices/escalations`, `POST /api/v1/devices/escalations/:id/ack`, `GET /api/v1/devices/board-summary`, `GET /api/v1/devices/settings`, DTOs `DeviceDailyLine`/`DeviceDailyLineItem`/`DeviceEscalation`/`DeviceEscalationList`/`DeviceBoardSummary`, tablas `device_daily_lines`/`device_daily_line_items`/`device_daily_line_escalations`, `automation.daily_line`
- checklist — _bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md, section Línea diaria de equipos sin reporte
- design — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/EXPERIENCE.md, sections Screens and surfaces (Línea diaria, Tablero — Línea diaria y aviso), Component patterns, State patterns, Key flows (E07-UJ-4)
- mockup — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/mockups/dispositivos-2.html, estados Línea diaria, Línea vacía, Línea no generada, Aviso atendido, Tablero supervisor, Tablero dueño, Error, Cargando, Sin permiso
- design system — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md y _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md
- contracts — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml (devices, telemetry_points, unit_reporting, company_settings, `/monitoreo`), _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml (`GET /api/v1/fuel/units`)

## Notes

- Decision: 2026-12-17 — corte adoptado del mapa de 4 historias del PRD de épica; esta historia comparte `E07-REQ-01..07` con las historias 1, 2 y 4 y `E07-REQ-10` con la 1 conforme a la matriz 100 % del PRD.
- Assumption: OQ-E07-1 — la línea diaria es una fotografía por `close_date` que no se recalcula ni se corrige al llegar un punto atrasado posterior; ese punto actualiza la salud corriente y la línea siguiente, no la emitida. Si el dueño o el arquitecto piden una corrección explícita de línea, será un cambio posterior con su propio registro; no bloquea construir el corte fijo.
- Cambios aditivos worker (AD-11, AD-77): nueva tarea `devices-daily-line` cada 60 s con advisory lock local `20261222`; lee `APP_TIMEZONE` y `company_settings.corralon_expected_arrival` (sin segunda columna de hora), calcula fecha de ayer/hoy, inserta con `ON CONFLICT (close_date) DO NOTHING` y una transacción idempotente por fecha que escribe cabecera, ítems y escalamientos; snapshot lee `telemetry_points` por `device_id` con `origin_time` en `(closed_at - 24 h, closed_at]`. No toca tablas de E05 ni agrega estado en memoria.
- Cambios aditivos web `/monitoreo` (AD-80): tarjeta compacta `Línea diaria de equipos sin reporte` en columna izquierda con hasta 5 filas, enlace `Ver línea completa` a `/dispositivos/linea-diaria?date=<fecha>` y vacío explícito; franja superior `alert-banner-warn` de ancho completo solo con escalamientos pendientes; acuse en línea solo supervisor con `POST /escalations/:id/ack`, dueño en solo lectura; relectura al abrir, enfocar y cada 60 s visible con `GET /board-summary`; sin SSE nuevo y conservando última lectura si falla. La ruta `/dispositivos/linea-diaria` vive bajo el guard de la historia 1.
- Endpoints de esta historia: `GET /api/v1/devices/daily-line` (query `date`), `GET /api/v1/devices/escalations` (query `status=pendiente|atendido|todos`, default `pendiente`), `POST /api/v1/devices/escalations/:id/ack` solo `supervisor`, `GET /api/v1/devices/board-summary` y `GET /api/v1/devices/settings` para `supervisor` y `dueño`. Errores nuevos: `DEVICE_ESCALATION_NOT_FOUND` (404), `DEVICE_ESCALATION_ALREADY_ACKNOWLEDGED` (409), `VALIDATION_ERROR` para fecha inválida/futura.
- Tablas y reglas: `device_daily_lines` (PK `close_date`, `CHECK window_start = closed_at - interval '24 hours'`, append-only), `device_daily_line_items` (`UNIQUE (close_date, device_id)`, instantáneas de unidad/IMEI, `never_reported`, `last_seen_age_seconds`, append-only) y `device_daily_line_escalations` (`UNIQUE (device_id, close_date)`, `previous_close_date = close_date - 1`, `pendiente -> atendido` solo con autor y hora). El cálculo de `closed_at` usa la fecha local + hora de cierre en `APP_TIMEZONE` convertida a UTC; `never_reported=true` y edad nula solo si no existe ningún punto aceptado del equipo con `origin_time <= closed_at`; si existe un punto anterior a la ventana, `never_reported=false` y la edad es `closed_at - last_seen_at`; un fallo a mitad revierte la transacción y el siguiente ciclo reintenta.
- Open question: OQ-E07-1 — confirmar si operación requiere una corrección explícita de una línea ya emitida cuando el búfer de Traccar entregue un punto con hora anterior al cierre; no bloquea construir la línea con corte fijo.
- Notas para el constructor: los textos de UI usan la hora de cierre y la zona devueltas por la API; la línea vacía es información y se distingue de `no_generada`; `hasAnyLine`/`latestCloseDate` distinguen «aún no hay líneas» de «fecha sin línea»; el dueño no tiene controles de acuse; la reincidencia crea siempre una fila nueva para el nuevo `close_date`; no se envían SMS, correo ni push (D-8).
- Check beyond criteria (riesgo alto): corrida de integración con reloj/zona controlados que genera dos líneas consecutivas, acusa el primer aviso, inserta un punto atrasado con hora anterior al primer cierre y demuestra que la primera línea y su escalamiento no cambian mientras la tercera línea crea un aviso nuevo para el mismo equipo.
- Decision: 2026-12-18 - cerrado en `done`. Verificación de esta corrida sobre `6b28ec5` (12:46–13:07 locales): `pnpm -r typecheck` limpio (12:46:52–12:48:41), `pnpm build` OK (12:52:43–12:56:11), `core` 37/37, `telemetry` 205/205, `analysis` 18/18, `fuel` 18/18, `worker` 80/80, suite web 288/288 (16 archivos) y suite de API 433/433 (35 archivos) contra PostgreSQL 18 desechable en el puerto 55432. Se revisaron el job `devices-daily-line` cada 60 s con lock `20261222`, ventana móvil de 24 h al cierre configurable en `America/Mexico_City`, snapshot append-only por `close_date`, nunca reportados, exclusión de refacciones/inactivos, escalamiento al segundo día consecutivo con reincidencia, acuse solo supervisor y dueño en solo lectura (D-8), endpoints de línea/avisos/board-summary y tablero `/monitoreo` sin SSE nuevo; la integración con reloj/zona controlados cubre inmutabilidad ante punto atrasado e idempotencia. Parches de revisión en `6b28ec5`; los diferidos (OQ-E07-1, `unit_is_active` no congelado, colisión del lock `20261222` con `analysis-reconcile` y alcance S4) quedan en `deferred-work.md`.
