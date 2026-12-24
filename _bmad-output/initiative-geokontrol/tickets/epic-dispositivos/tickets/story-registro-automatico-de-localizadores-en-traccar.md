---
id: 5
type: story
title: "Registro automático de localizadores en Traccar"
parent: epic-dispositivos
covers: [E07-REQ-01, E07-REQ-02, E07-REQ-03, E07-REQ-04, E07-REQ-05, E07-REQ-06, E07-REQ-07, E07-REQ-113, E07-REQ-114, E07-REQ-115, E07-REQ-116, E07-REQ-117, E07-REQ-118, E07-REQ-119, E07-REQ-120, E07-REQ-121, E07-REQ-122, E07-REQ-123, E07-REQ-124, E07-REQ-125]
okrs: []
invariants: [INV-15]
context: [
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/epic-dispositivos.md,
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/prd-epic-dispositivos/prd-epic-dispositivos.md,
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/arch-epic-dispositivos.md,
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/contract.yaml,
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/EXPERIENCE.md,
  _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/mockups/dispositivos-1.html,
  _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md,
  _bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md,
  _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml,
  infra/docker-compose.yml
]
after: [4]
refined: false
hitl: false
risk: high
---

# Registro automático de localizadores en Traccar

## Description

Al aceptar una fila del alta por lote y crear el dispositivo activo en Geokontrol, el sistema registra automáticamente el localizador en Traccar por IMEI (`uniqueId`) de forma idempotente, mediante la API interna de Traccar con el token configurado, sin alta manual en el panel y sin abrir puertos nuevos. Si Traccar no está disponible, el alta en Geokontrol no se revierte: la sincronización queda pendiente y se reintenta. Una fila rechazada nunca se registra. Supervisor y dueño consultan el estado de sincronización (`registrado`, `pendiente` o `error`) con intentos, hora y error trazados, sin duplicados; la baja en Geokontrol no borra el dispositivo en Traccar. Aplica a los FMC130 restantes de Fase 1 y a los equipos futuros, incluido FMC003.

Delta v1.2.0 (decisión del dueño, 2026-12-24). No cambia la compuerta de captura FMC130/E08 ni el alcance de la Fase 1.

Recorridos: `E07-UJ-1`.

## Requirements

- **E07-REQ-01 — Vista Dispositivos:** El sistema shall ofrecer la sección Dispositivos al rol `supervisor`.
- **E07-REQ-02 — Administración del supervisor:** El sistema shall permitir al supervisor administrar localizadores, vínculos, verificación y evidencia.
- **E07-REQ-03 — Lectura del dueño:** El sistema shall permitir al dueño consultar Dispositivos, verificación, línea diaria y puerta Fase 1 en solo lectura.
- **E07-REQ-04 — Rechazo a vendedor:** IF un Usuario con rol `vendedor` solicita Dispositivos o sus API, THEN el sistema shall rechazar la consulta.
- **E07-REQ-05 — Rechazo a administrador:** IF un Usuario con rol `administrador` solicita Dispositivos o sus API, THEN el sistema shall rechazar la consulta.
- **E07-REQ-06 — Solo lectura del dueño:** El sistema shall no ofrecer al dueño acciones de alta, edición, reasignación, verificación, acuse ni exportación.
- **E07-REQ-07 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de la empresa desplegada ([INV-15](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E07-REQ-113 — Registro automático en Traccar:** WHEN el alta por lote acepta una fila y crea un dispositivo activo, el sistema shall registrarlo en Traccar por IMEI (`uniqueId`).
- **E07-REQ-114 — Registro idempotente:** El sistema shall reutilizar el dispositivo de Traccar con el mismo `uniqueId` y no crear duplicados ante reintentos.
- **E07-REQ-115 — API interna con token:** El sistema shall registrar el dispositivo mediante la API interna de Traccar con el token configurado.
- **E07-REQ-116 — Sin panel manual:** El sistema shall registrar el dispositivo sin requerir alta manual en el panel de Traccar.
- **E07-REQ-117 — Sin puertos nuevos:** El sistema shall llamar a la API interna de Traccar por la red interna existente sin abrir puertos nuevos.
- **E07-REQ-118 — Alta no revertida:** IF Traccar no está disponible, THEN el sistema shall mantener el dispositivo activo en Geokontrol sin revertir el alta.
- **E07-REQ-119 — Pendiente y reintento:** IF el registro en Traccar falla, THEN el sistema shall dejar la sincronización pendiente y reintentarla automáticamente.
- **E07-REQ-120 — Fila rechazada excluida:** El sistema shall no registrar en Traccar ningún dispositivo de una fila rechazada del alta por lote.
- **E07-REQ-121 — Estado de sincronización visible:** El sistema shall mostrar al supervisor y al dueño el estado de sincronización por localizador: `registrado`, `pendiente` o `error`.
- **E07-REQ-122 — Trazabilidad de sincronización:** El sistema shall guardar por localizador el estado de sincronización, los intentos, la hora del último intento y el error.
- **E07-REQ-123 — Sin duplicados en Traccar:** El sistema shall garantizar un solo dispositivo de Traccar por `uniqueId` y rechazar altas duplicadas.
- **E07-REQ-124 — Baja sin borrado en Traccar:** WHEN el supervisor da de baja un localizador en Geokontrol, el sistema shall no borrar su dispositivo de Traccar.
- **E07-REQ-125 — Alcance de equipos:** El sistema shall aplicar el registro automático en Traccar a los FMC130 pendientes de la Fase 1 y a los equipos futuros, incluido FMC003.

## Invariants & Boundaries

- Binding invariants: `INV-15` (aislamiento por empresa).
- Must not change: la compuerta de captura FMC130/E08 ni el alcance de la Fase 1; las cinco columnas fijadas de `devices` (`imei`, `unit_id`, `is_active`, `last_seen_at`, `last_point_at`) conservan nombre, tipo y nulabilidad (AD-41); E05 conserva la ingesta, telemetría, barrido, cuarentena y búfer; E02/E09 conservan unidades, viajes, paradas y rutas; E07 nunca escribe `telemetry_points`, `trips`, `trip_planned_routes`, `trip_verdicts`, `geofence_events`, `unit_reporting` ni `company_settings`; el panel de Traccar sigue interno (AD-40) y no se abren puertos nuevos; sin OSRM.
- Dependencies: va después de `E07-S4` (7.4) por el orden del mapa de corte (`after: [4]`); consume el alta por lote de `E07-S1` y el cliente interno de Traccar de `E05` con token configurado. El contrato, el diseño técnico y la UX del delta (URL/token interno, reintentos y persistencia/exposición del estado) deben actualizarse antes de refinar y construir.
- Fuera de esta historia: la compuerta de captura FMC130/E08 y el alcance de la Fase 1; el soporte de equipos FMC003, planificado como `E07-S6`; salud, verificación, fotos y revisión (`E07-S2`); línea diaria y escalamiento (`E07-S3`); puerta Fase 1 y fixture (`E07-S4`).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E07-REQ-01, E07-REQ-02, E07-REQ-03, E07-REQ-04, E07-REQ-05, E07-REQ-06, E07-REQ-07 | Sesiones de `supervisor`, `dueño`, `vendedor` y `administrador` sobre Dispositivos y el estado de sincronización | Supervisor administra; dueño lee el estado sin acciones de escritura; vendedor y administrador reciben rechazo; cada consulta queda limitada al despliegue | Test API + Test de componente web + Integración (PostgreSQL) |
| E07-REQ-113, E07-REQ-114, E07-REQ-115, E07-REQ-116, E07-REQ-117 | Alta por lote con filas válidas y Traccar disponible; reintento del mismo IMEI; inspección de la llamada interna y de la red | Al aceptar la fila y crear el dispositivo activo se registra en Traccar por `uniqueId` vía API interna con el token configurado; reintentar reutiliza el mismo dispositivo sin duplicar; no hay alta manual ni puertos nuevos | Integración (PostgreSQL) + Test API con Traccar simulado |
| E07-REQ-118, E07-REQ-119, E07-REQ-120 | Traccar no disponible o falla el registro; lote mixto con fila rechazada | El dispositivo activo permanece en Geokontrol con estado `pendiente` y reintento automático; la fila rechazada nunca se registra en Traccar | Integración (PostgreSQL) + Test API con Traccar simulado |
| E07-REQ-121, E07-REQ-122, E07-REQ-123, E07-REQ-124, E07-REQ-125 | Dispositivos en estados `registrado`, `pendiente` y `error`; duplicado por `uniqueId`; baja de localizador; FMC130 de Fase 1 y FMC003 | Estado visible para supervisor y dueño con intentos, hora y error trazados; un solo dispositivo por `uniqueId`; la baja no borra en Traccar; el registro aplica a FMC130 de Fase 1 y equipos futuros incluido FMC003; compuerta FMC130/E08 y alcance de Fase 1 sin cambios | Integración (PostgreSQL) + Test API + Test de componente web |

Verify: al aceptar una fila del alta se crea el dispositivo activo y se registra una sola vez en Traccar por `uniqueId` mediante la API interna con token; si Traccar falla el alta permanece activa con sincronización pendiente y reintento; una fila rechazada nunca se registra; el estado y sus intentos son visibles; dar de baja no borra en Traccar.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/epic-dispositivos.md, section Requirements (E07-REQ-01..07, 113..125)
- prd-epic — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/prd-epic-dispositivos/prd-epic-dispositivos.md, sections Context (delta v1.2.0), E07-UJ-1, Rules, edge cases and failure modes, Requirements, Seams, Chunky story slice map
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/arch-epic-dispositivos.md y contract.yaml v1.1.0 (`AD-81`, job `devices-traccar-sync`, `DeviceTraccarSync`, migración `202612240001_dispositivos_traccar_sync.sql`; E07-S5 anclada al contrato)
- checklist — _bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md, sections Identificación y Verificación en el sitio
- design — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/EXPERIENCE.md y mockups/dispositivos-1.html (pendientes de actualizar para el estado de sincronización)
- contracts — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml (devices, ingesta y Traccar)

## Notes

- Decision: 2026-12-24 — delta v1.2.0 aprobado por el dueño: el alta de un localizador registra automáticamente el equipo en Traccar; no se acepta el alta manual en el panel como paso operativo. Aplica a los FMC130 restantes de Fase 1 y a los equipos futuros, incluido FMC003.
- Assumption: la URL y el token interno de Traccar (`TRACCAR_BASE_URL`/`TRACCAR_API_TOKEN`), el esquema de reintentos y la persistencia/exposición del estado de sincronización quedan fijados por el arquitecto en el contrato y el diseño v1.1.0 (`AD-81`, job `devices-traccar-sync` cada 60 s, `device_traccar_sync`, `DeviceTraccarSync` aditivo); el cliente interno reutiliza la red interna existente sin abrir puertos nuevos (AD-40).
- Assumption: el soporte de equipos FMC003 queda planificado como `E07-S6`, fuera de la Fase 1 y fuera del alcance de esta historia; el registro automático lo contempla como equipo futuro.
- Out of scope: no cambia la compuerta de captura FMC130/E08 ni el alcance de la Fase 1; no borra dispositivos en Traccar al dar de baja en Geokontrol; no crea segunda ingesta ni búfer de Traccar.
