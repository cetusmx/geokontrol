---
title: "E07: Dispositivos — Epic PRD"
template: prd-epic
label: "Epic PRD"
version: 1.3.0
description: "One capability's requirements, with or without a parent PRD: journeys, EARS requirements, rules, measures."
not_for: "Work with several capabilities, which needs its outcomes and epic map first (`prd`); a hobby project, or an idea to try before committing (`prototype-plan`); a single story, which is a story ticket from Sofia (`bmad-agent-po`); a regulated or contracted baseline (`srs`)."
agents: [bmad-agent-pm]
facilitation_order: [context, invariants, journeys-and-flows, rules-edge-cases-and-failure-modes, requirements, instrumentation, seams, product-specifics, changes-to-the-parent, chunky-story-slice-map, open-questions]
guidance: C:/Users/rodro/Documents/workspace/Proyectos-Spec-Driven/BMAD/Geokontrol/.agents/skills/bmod-method/doc-templates/guidance-method.md
rubric: C:/Users/rodro/Documents/workspace/Proyectos-Spec-Driven/BMAD/Geokontrol/.agents/skills/bmod-method/doc-templates/rubric-planning.md
lint: uv run "{project-root}/_bmad/method/scripts/spec_lint.py" "{doc}"
status: final
created: "2026-12-17"
updated: "2026-12-25"
view: offer
mode: freeform
sources:
  - "_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/epic-dispositivos.md"
  - "_bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md"
  - "_bmad-output/architecture-geokontrol/decisiones-tecnicas.md (D-1, D-2, D-3, D-4, D-5, D-7, D-8, D-11)"
  - "_bmad-output/initiative-geokontrol/initiative-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md (mapa de épicas E07, CAP-7, OKR-3/KR-3.1, KR-3.2, OQ y riesgos)"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md (AD-1, AD-2, AD-4, AD-7, AD-8, AD-14, AD-41, Contract Index)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml (devices, ingesta, normalizador, cuarentena, unit_reporting, geofence_events, trip_verdicts)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/prd-epic-planeado-contra-real/prd-epic-planeado-contra-real.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/contract.yaml (compuerta dura de traza real para E08-S1)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md y contract.yaml (patrón de fotos por API autenticada)"
  - "infra/migrations/202612110001_telemetry_devices.sql, 202612110003_telemetry_live.sql, 202612110004_telemetry_geofences_alerts.sql, 202612110010_trip_verdicts.sql"
  - "packages/telemetry/src/normalize.ts, packages/telemetry/src/traccar.ts, apps/api/src/telemetry/routes.ts"
  - "Respuestas del dueño al refinamiento de E07 (2026-12-17)"
  - "Decisión del dueño (2026-12-24): registro automático de localizadores en Traccar por API interna con token"
  - "Decisión del dueño (2026-12-25): captura del fixture real con una sola unidad FMC130 instalada y verificada y un viaje real cerrado"
  - "Decisión del dueño (2026-12-25): admitir Teltonika FMC003-MCIB0 como segundo modelo soportado para vehículos candidatos después de la puerta Fase 1"
  - "_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/contract.yaml (v1.1.0; devices aún sin columna model)"
---

# E07: Dispositivos — Epic PRD

## Table of Contents

- [Context](#context) — objetivo, `CAP-7`, `OKR-3 / KR-3.1 y KR-3.2`, decisiones cerradas el 2026-12-17, deltas v1.2.0 del 2026-12-24, v1.2.1 y v1.3.0 del 2026-12-25, supuestos y fuera de alcance
- [Invariants](#invariants) — invariantes del padre que obligan esta épica
- [Journeys and flows](#journeys-and-flows) — seis recorridos entre supervisor y dueño
- [Rules, edge cases and failure modes](#rules-edge-cases-and-failure-modes) — altas, modelo, sincronización con Traccar, salud, verificación, evidencia, línea diaria, puerta y fixture
- [Requirements](#requirements) — 143 requisitos atómicos en sintaxis EARS
- [Instrumentation](#instrumentation) — medición de `KR-3.1`, soporte de `KR-3.2`, puerta y entregable para `E08`
- [Seams](#seams) — costuras con `E05`, `E08`, `E02`/`E09`, `E01`, Traccar y la evidencia de `E04`
- [Product specifics](#product-specifics) — no aplica
- [Changes to the parent](#changes-to-the-parent) — deltas propuestos al PRD de la iniciativa y a la espina
- [Chunky story slice map](#chunky-story-slice-map) — cinco historias activas, `E07-S6` en borrador y matriz de cobertura
- [Open questions](#open-questions) — catorce decisiones cerradas, deltas v1.2.0, v1.2.1 y v1.3.0, compuertas no bloqueantes y supuestos

## Context

- **Documento padre:** [PRD de la iniciativa](../../../prd-geokontrol/prd-geokontrol.md) · [Ticket de la épica](../epic-dispositivos.md) · [Hoja de instalación](../../../E07-dispositivos/hoja-de-instalacion.md) · [Espina de arquitectura](../../../arch-spine-geokontrol/arch-spine-geokontrol.md) · [Registro de decisiones](../../../../architecture-geokontrol/decisiones-tecnicas.md).
- **Objetivo de la épica:** el supervisor da de alta por lote localizadores Teltonika FMC130 o FMC003, ambos variante MCIB0, escaneando IMEI e ICCID y confirmando el modelo por fila; al aceptar una fila y crear el dispositivo activo, el sistema asegura su registro idempotente en Traccar por IMEI (`uniqueId`) vía API interna con token, sin panel manual ni puertos nuevos; luego los vincula o reasigna a unidades sin partir la historia operativa (AD-2), verifica su instalación en sitio y su evidencia según el modelo, vigila su salud y la línea diaria de equipos sin reporte con escalamiento al dueño, y en la puerta Fase 1 muestra el semáforo de apertura y exporta la traza real completa que desbloquea el cierre de `E08`. La Fase 1 y la captura de la traza real se mantienen con FMC130; FMC003 se habilita para vehículos candidatos después de la puerta Fase 1 y el sistema acepta ambos modelos sin bloqueo duro por fase.
- **Capacidad cubierta:** Administración de dispositivos localizadores por IMEI/SIM y salud diaria ([CAP-7](../../../prd-geokontrol/prd-geokontrol.md#capabilities-matrix)).
- **OKRs que mueve:** [OKR-3 / KR-3.1](../../../prd-geokontrol/prd-geokontrol.md#okrs) — «Unidades con mecanismo de localización reportando»: `Passable` 80 %, `Good` 95 %, `Excellent` 100 %; puerta Fase 1 de `E07`: 10 de 10 y ≥ 95 % de la tanda desde Fase 2. `E07` instrumenta el conteo desde `unit_reporting` de `E05` y la línea diaria de equipos sin reporte. [OKR-3 / KR-3.2](../../../prd-geokontrol/prd-geokontrol.md#okrs) — «Noches con la unidad registrada en el corralón a la hora esperada»: `E07` no recalcula la métrica; su salud, verificación y línea diaria sostienen la presencia que `E05` mide con `geofence_events`.
- **Invariantes vinculantes:** fuente declarada ([INV-1](../../../prd-geokontrol/prd-geokontrol.md#invariants)), hora por fuente ([INV-2](../../../prd-geokontrol/prd-geokontrol.md#invariants)), aislamiento por empresa ([INV-15](../../../prd-geokontrol/prd-geokontrol.md#invariants)) y punto de telemetría inmutable ([INV-17](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **Límites de la épica:** `E07` administra dispositivos y su salud; no duplica la ingesta ni el búfer de Traccar de `E05`; no crea canales externos de alerta (sin SMS, correo ni push: D-8); no parte la historia de la unidad al reasignar (AD-2); no cambia `E05` ni `E02` salvo lo que el contrato exija; no recalcula veredictos ni métricas de consumo; OSRM no entra aquí.

**Decisiones cerradas con el dueño el 2026-12-17 (para que John cierre `E07-OQ-01`..`E07-OQ-14`):**

1. **Salud del localizador:** la vista muestra última conexión, último fix válido, voltaje e ignición, velocidad en km/h, firmware, SIM (ICCID y estado registrado por el supervisor) y metadatos de instalación. No muestra saldo ni recarga olvidada de la SIM en esta versión. Se actualiza al abrir la vista y con refresco periódico cada 30–60 segundos mientras la pestaña está visible, sin un flujo SSE nuevo.
2. **Alta por lote:** IMEI e ICCID se escanean; una captura manual solo se acepta con confirmación explícita y marca de excepción auditada; el modelo (`FMC130` o `FMC003`) y la variante MCIB0 se confirman y validan por fila; un modelo desconocido o un equipo no MCIB0 se rechaza y no se instala.
3. **Duplicados y repuesto:** el lote es parcial (filas válidas entran, filas rechazadas informan motivo); IMEI o ICCID duplicados se rechazan; un equipo ya activo en la misma unidad no duplica; reasignar un equipo de otra unidad exige confirmación, cierra el vínculo anterior con autor y hora y conserva la historia de ambas unidades (AD-2); el reemplazo por repuesto cierra el vínculo del equipo anterior y activa el nuevo.
4. **«Sin reporte» y cierre de jornada:** al cierre de jornada, que por defecto es 20:00 en `America/Mexico_City` y es configurable por empresa, está sin reporte el localizador activo de unidad activa sin ningún punto aceptado en las 24 horas previas al cierre. Un equipo nunca reportado también aparece. La refacción sin unidad activa queda fuera de la línea y del conteo de `KR-3.1`.
5. **Escalamiento:** si el mismo equipo aparece dos líneas diarias consecutivas, la línea se marca escalada y se muestra un aviso en el tablero del supervisor y del dueño en sesión abierta; el supervisor debe marcar el aviso como atendido guardando autor y hora; el dueño lo ve en solo lectura y su acuse no es obligatorio. Sin SMS, correo ni push (D-8).
6. **Evidencia de instalación:** se guardan dos fotografías obligatorias según el modelo —`montaje` y `fusible` en FMC130; `montaje` y `conexion_obd` en FMC003— más instaló y revisó con nombre y hora; la firma es inmutable y sus correcciones posteriores se registran como revisión o defecto; el supervisor captura y el dueño y el supervisor las ven en solo lectura; vendedor y administrador no acceden.
7. **Roles:** el supervisor administra dispositivos, vínculos, verificación, evidencia, acuse y exportación; el dueño lee Dispositivos, verificación, línea diaria y puerta Fase 1 en solo lectura; vendedor y administrador no acceden.
8. **Puerta Fase 1:** `E07` muestra al supervisor y al dueño el semáforo de las tres señales de la hoja —unidades reportando, conteo de veredicto de continuidad leído de `E05` y defectos de instalación corregidos en la revisión del día— y si la puerta está abierta; no modifica umbrales ni datos de `E05`.
9. **Verificación en sitio:** los cinco pasos —última conexión, fix válido y radio, voltaje apagado/encendido, cambio de ignición y punto vinculado con hora UTC— se evalúan en el mismo orden y con la misma lógica para ambos modelos, con guía de causas probables propia del modelo; el voltaje y el firmware los captura o lee `E07` del último reporte y los guarda; la verificación no se firma hasta cumplir los cinco pasos y las dos fotografías obligatorias del modelo. En FMC003 la ignición se configura por voltaje (umbrales de 12 V o 24 V) o por RPM mediante OBD y la verificación advierte que el puerto OBD-II no es conmutado y que el conector puede desconectarse; no hay requisito ni lista de elegibilidad OBD-II como bloqueo de producto.
10. **«Dentro de la ciudad»:** el paso 2 exige fix válido dentro de un radio configurable alrededor del centro de distribución, con 100 km por defecto; no se crea una geocerca de ciudad.
11. **Compuerta de traza real para `E08`:** en la puerta Fase 1, el supervisor exporta desde `E07` un archivo JSON versionado con puntos del localizador, eventos de geocerca, versión de ruta vigente y metadatos del viaje, para guardarlo como fixture en el repositorio; `E07` registra la exportación con autor, hora y huella. No incluye sobres crudos de Traccar. La traza elegida es un viaje cerrado con veredicto completo de una unidad con localizador; para liberar la captura basta una sola unidad FMC130 instalada y verificada y no hace falta abrir el semáforo 10/10 (decisión del dueño del 2026-12-25). Ese fixture es el entregable de `E07` que desbloquea el cierre de `E08-S1` y de `E08`.

**Delta v1.2.0 — Decisión del dueño del 2026-12-24 (registro automático en Traccar):**

- Al aceptar una fila del alta por lote y crear el dispositivo activo en Geokontrol, el sistema asegura su registro en Traccar por IMEI (`uniqueId`), de forma idempotente (`E07-REQ-113`, `E07-REQ-114`).
- El registro se hace vía API interna de Traccar con el token configurado, sin alta manual en el panel y sin abrir puertos nuevos (`E07-REQ-115`..`E07-REQ-117`).
- Si Traccar no está disponible, el alta en Geokontrol no se revierte; la sincronización queda pendiente y se reintenta (`E07-REQ-118`, `E07-REQ-119`).
- Una fila rechazada nunca se registra en Traccar (`E07-REQ-120`).
- El sistema guarda y muestra el estado de sincronización (`registrado`, `pendiente` o `error`) con trazabilidad e intentos, sin duplicados; la baja en Geokontrol no borra el dispositivo en Traccar (`E07-REQ-121`..`E07-REQ-124`).
- Aplica a los FMC130 que faltan de la Fase 1 y a los equipos futuros, incluido FMC003 (`E07-REQ-125`). No cambia la compuerta de captura FMC130/E08 ni el alcance de la Fase 1.

**Delta v1.2.1 — Decisión del dueño del 2026-12-25 (captura del fixture con una sola unidad):**

- La captura del fixture real para `E07-S4` y `E08-S1` se libera con **una sola unidad FMC130 instalada y verificada** con un viaje real cerrado y veredicto completo (`E07-REQ-103`..`E07-REQ-112`).
- El umbral operativo de Fase 1 —10 de 10 unidades reportando y ≤ 1 de 10 defectos de instalación (`E07-REQ-97`, `E07-REQ-98`, `E07-REQ-100`, `E07-REQ-101`)— sigue siendo solo la compuerta para abrir la puerta entre fases y escalar la flota; no bloquea la liberación del software ni el cierre de `E07-S4` ni de `E08-S1`.
- La exportación ya se permite con la puerta cerrada si hay un viaje elegible; el ADR del fixture ya hablaba de una unidad con localizador. No cambian los umbrales de la puerta ni el texto normativo de los requisitos; se aclara su alcance respecto del cierre de historias.

**Delta v1.3.0 — Decisión del dueño del 2026-12-25 (segundo modelo FMC003-MCIB0):**

- Se agrega el modelo Teltonika FMC003-MCIB0 como segundo modelo soportado de localizadores para vehículos candidatos; `MCIB0` sigue siendo obligatorio para ambos modelos (`E07-REQ-126`..`E07-REQ-130`).
- El alta por lote captura, confirma y valida el modelo `FMC130` o `FMC003` por fila; un modelo desconocido se rechaza y no se instala (`E07-REQ-126`..`E07-REQ-128`). El sistema acepta ambos modelos sin bloqueo duro por fase (`E07-REQ-130`).
- El modelo es visible en inventario y ficha para supervisor y dueño (`E07-REQ-131`).
- La evidencia fotográfica obligatoria depende del modelo: `montaje` + `fusible` en FMC130; `montaje` + `conexion_obd` en FMC003; siempre dos fotos obligatorias, firma inmutable y correcciones posteriores como revisión o defecto (`E07-REQ-132`..`E07-REQ-135`).
- La verificación en sitio conserva los cinco pasos y su lógica —última conexión, fix/radio, voltaje apagado/encendido, cambio de ignición y punto vinculado UTC— para ambos modelos, con guía de causas por modelo (`E07-REQ-136`, `E07-REQ-137`).
- FMC003 no usa entradas/salidas, 1-Wire, impulsos ni adaptador CAN; los datos OBD de odómetro y combustible quedan fuera de alcance (`E07-REQ-142`, `E07-REQ-143`).
- La ignición de FMC003 se configura por voltaje (umbrales por 12 V o 24 V) o por RPM mediante OBD, con advertencia de puerto OBD-II no conmutado y riesgo de desconexión (`E07-REQ-138`, `E07-REQ-139`). No se agrega requisito ni lista de elegibilidad OBD-II como bloqueo de producto; la verificación de cinco pasos bloquea la firma si voltaje o ignición no cumplen (`E07-REQ-140`, `E07-REQ-141`).
- La Fase 1 y la captura de la traza real de `E07-S4`/`E08-S1` se mantienen con FMC130 (una unidad instalada y verificada más un viaje real cerrado completo); la cohorte operativa de Fase 1 sigue siendo solo FMC130 y FMC003 se habilita para vehículos candidatos después de la puerta Fase 1. Esta decisión no cambia la compuerta FMC130/E08 ni el alcance ya construido de `E07-S1`..`E07-S5`.
- El registro automático en Traccar de `E07-S5` aplica a ambos modelos; el nombre exacto del dispositivo en Traccar que incluya modelo lo define arquitectura (hoy `Localizador <IMEI>`).
- `OQ-E07-3` se prueba en humo real con el primer FMC003 al recibirlo (`attributes.power` en voltios, `softwareVersion` e ignición configurada); no bloquea construir `E07-S6` con datos sembrados.
- El soporte de FMC003 queda en `E07-S6` «Soporte de localizadores FMC003» con los requisitos `E07-REQ-126`..`E07-REQ-143` y la ampliación de `E07-REQ-68` asignados en borrador (`refined: false`).

**Supuestos de trabajo:**

- `E05` ya fija el esquema mínimo de `devices` (`imei` único, `unit_id` nullable, `is_active`, `last_seen_at`, `last_point_at`) y `E07` lo administra sin renombrar ni cambiar tipo o nulabilidad de esas cinco columnas (AD-41); `E07` agrega de forma aditiva lo que necesita (ICCID, firmware, estado de SIM, último voltaje, identificación e instalación).
- La telemetría existente guarda `origin_time` UTC, coordenadas, `speed_kmh` ya convertida de nudos, `ignition`, `valid` y `source`; el normalizador actual no persiste voltaje. `E07` guarda el último voltaje y el firmware como salud del equipo y los obtiene del último reporte disponible o de la lectura en sitio, sin crear una segunda ruta de ingesta ni un búfer de Traccar.
- `KR-3.1` se mide con `unit_reporting.last_seen_at` de `E05`, que acepta cualquier fuente (localizador o teléfono); la línea diaria y la salud de `E07` hablan del localizador, no del teléfono.
- El «dueño de la operación» del escalamiento es el rol `dueño`.
- La línea diaria es una fotografía del cierre de jornada: se conserva por fecha y no se recalcula al abrirla. Un punto atrasado que llegue después del cierre corrige la salud corriente y el cierre siguiente; no reescribe la fotografía ya emitida (pregunta no bloqueante en [Open questions](#open-questions)).
- La revisión del mismo día la hace una segunda persona distinta de quien instaló, con el camión detenido y antes de que la unidad salga a ruta; un defecto corregido en esa revisión cuenta para la señal de defectos de la puerta Fase 1.
- La fase vigente de la puerta se muestra según la configuración operativa; la Fase 1 usa 10 de 10 y desde la Fase 2 se usa ≥ 95 % de la tanda. La definición operativa de la tanda para Fase 2+ queda como pregunta no bloqueante.
- Las fotografías siguen el patrón ya usado por `E04` (almacenamiento en PostgreSQL y descarga por API autenticada, nunca URL pública); el diseño técnico fija formato, límite de tamaño y endpoint.
- El formato exacto del fixture, su ruta en el repositorio y el esquema JSON los fija el arquitecto en el diseño de `E07`, respetando el contenido y la versión de esquema exigidos aquí.
- La URL interna de Traccar, el token configurado, el esquema de reintentos y la persistencia del estado de sincronización los fija el arquitecto en el diseño del delta v1.2.0; el alta en Geokontrol no depende de que Traccar responda en el momento.
- El modelo del localizador se persiste junto al equipo y se expone en inventario y ficha; el nombre exacto de columna, DTO, tipo de foto `conexion_obd` y la configuración de ignición FMC003 los fija el arquitecto en el diseño de `E07-S6`.
- `OQ-E07-3` para FMC003 se confirma en prueba de humo real con el primer equipo recibido (`attributes.power` en voltios, `softwareVersion` e ignición configurada); construir `E07-S6` con datos sembrados no espera esa prueba.
- La guía de causas de la verificación para FMC003 vive en el anexo de la hoja de instalación; no se agrega lista ni requisito de elegibilidad OBD-II como bloqueo de producto, y la verificación de cinco pasos decide la firma.

**Fuera de alcance de esta épica:**

- Duplicar la ingesta de Traccar, el barrido de 5 minutos, la cuarentena o el búfer de 14 días: pertenecen a `E05`.
- Enviar avisos por SMS, correo, push o cualquier proveedor de mensajería (D-8).
- Recalcular el veredicto de continuidad, las métricas de consumo, el cruce de geocercas o las noches en corralón: pertenecen a `E05`, `E04` y `E08`.
- Configurar equipos Teltonika, cambiar APN, servidor o firmware de forma remota, o adaptar el módulo CAN; la hoja fija la configuración en sitio y el firmware se registra sin actualizarse sin orden.
- Usar en FMC003 entradas/salidas, 1-Wire, impulsos ni adaptador CAN; usar datos OBD de odómetro o combustible en esta versión (`E07-REQ-142`, `E07-REQ-143`).
- Exigir una lista o requisito de elegibilidad OBD-II como bloqueo de producto para FMC003; la verificación de cinco pasos bloquea la firma si voltaje o ignición no cumplen (`E07-REQ-140`, `E07-REQ-141`).
- Consultar saldo, recarga o estado de la SIM contra el operador; el estado de SIM es el que registra el supervisor.
- Exponer el panel de administración de Traccar; sigue siendo interno por túnel (AD-40). El alta automática usa la API interna con token, sin abrir puertos nuevos y sin alta manual en el panel.
- Borrar dispositivos en Traccar al dar de baja un localizador en Geokontrol.
- Incluir equipos FMC003 en la cohorte operativa de Fase 1 ni en la captura de la traza real de `E07-S4`/`E08-S1`; el soporte de FMC003 se construye en `E07-S6` tras la puerta Fase 1, sin bloqueo duro por fase en el sistema.
- Llamar a OSRM o calcular rutas, distancias planeadas o ETAs (INV-11).
- Comparar periodos, calcular bandas de consumo o construir la ficha planeado contra real: son de `E06` y `E08`.

**Punto de partida en el código:** existe la tabla `devices` con `imei`, `unit_id`, `is_active`, `last_seen_at` y `last_point_at`, la ingesta de `E05` con normalizador, cuarentena y barrido, `telemetry_points`, `unit_reporting`, `geofence_events`, `trip_verdicts` y `trip_planned_routes`, y la jornada de la unidad (`GET /api/v1/telemetry/units/:id/journey`). No existe el módulo `dispositivos` ni tabla de ICCID, firmware, voltaje, SIM, evidencia de instalación, verificación, línea diaria, escalamiento o fixture; `/monitoreo` atiende a supervisor y dueño y `/despacho` ya consume el flujo de `E05`.

## Invariants

Esta épica no agrega invariantes locales. Rigen, sin reescritura, la [fuente declarada (INV-1)](../../../prd-geokontrol/prd-geokontrol.md#invariants), la [hora por fuente (INV-2)](../../../prd-geokontrol/prd-geokontrol.md#invariants), el [aislamiento por empresa (INV-15)](../../../prd-geokontrol/prd-geokontrol.md#invariants) —cumplido por instalación con `AD-1`— y el [punto de telemetría inmutable (INV-17)](../../../prd-geokontrol/prd-geokontrol.md#invariants). El texto de estos invariantes vive en el PRD de la iniciativa y cada requisito que los toca los cita. `E07` no modifica `INV-10` (ruta planeada intacta) al exportar el fixture: solo lee.

## Journeys and flows

### E07-UJ-1 — El supervisor da de alta un lote de localizadores FMC130/FMC003 MCIB0 y los vincula a unidades

- **Protagonista:** `supervisor` en `apps/web`, sección Dispositivos.
- **Inicio:** llegan equipos FMC130 o FMC003 MCIB0 con sus SIM y hay que registrarlos antes de instalarlos.
- **Recorrido:**
  1. Abre el alta por lote y escanea IMEI e ICCID de cada equipo; si un dato no se puede escanear, lo captura a mano con confirmación explícita y queda marcada la excepción. Confirma el modelo (`FMC130` o `FMC003`), la variante MCIB0 y que el IMEI coincide con la etiqueta (`E07-REQ-12`..`E07-REQ-20`, `E07-REQ-126`..`E07-REQ-130`).
  2. El sistema valida formato, duplicados, modelo y variante por fila; acepta las filas válidas y rechaza las inválidas con su motivo; un modelo desconocido o un equipo rechazado no se puede instalar (`E07-REQ-25`..`E07-REQ-30`, `E07-REQ-127`, `E07-REQ-128`).
  3. Al aceptar cada fila y crear el dispositivo activo, el sistema asegura su registro idempotente en Traccar por IMEI (`uniqueId`) vía API interna con token; si Traccar no está disponible, el alta no se revierte y la sincronización queda pendiente para reintento; una fila rechazada nunca se registra en Traccar (`E07-REQ-113`..`E07-REQ-120`).
  4. Registra o lee el firmware y el estado de la SIM de cada equipo; el sistema guarda autor y hora de los cambios (`E07-REQ-21`..`E07-REQ-24`).
  5. Vincula cada equipo a la unidad activa del catálogo de `E09`; puede dejar equipos sin unidad como refacción (`E07-REQ-08`, `E07-REQ-09`, `E07-REQ-31`).
  6. **Momento de valor:** el inventario muestra cada localizador con su modelo (`FMC130` o `FMC003`), IMEI, ICCID, variante MCIB0, unidad vigente, origen de captura y estado de sincronización con Traccar (`registrado`, `pendiente` o `error`); las filas rechazadas explican qué corregir (`E07-REQ-08`, `E07-REQ-25`, `E07-REQ-121`, `E07-REQ-131`).
- **Resolución:** el supervisor tiene los equipos identificados, registrados en Traccar (o con sincronización pendiente reintentable) y vinculados, o rechazados con motivo; vendedor y administrador no entran (`E07-REQ-01`..`E07-REQ-06`, `E07-REQ-113`..`E07-REQ-123`). El sistema acepta ambos modelos sin bloqueo duro por fase; la cohorte operativa de Fase 1 sigue siendo solo FMC130 (`E07-REQ-130`).

### E07-UJ-2 — El supervisor verifica en sitio la instalación, guarda evidencia y registra la revisión del día

- **Protagonista:** `supervisor` que instala y una segunda persona que revisa el mismo día; el `dueño` consulta en solo lectura.
- **Inicio:** el localizador ya está instalado en la unidad y hay que comprobar que reporta y que el montaje quedó bien.
- **Recorrido:**
  1. Inicia la verificación en sitio del equipo vinculado; el sistema evalúa en orden las cinco comprobaciones de la hoja con la misma lógica para FMC130 y FMC003: última conexión menor a 2 minutos, fix válido dentro del radio configurable al centro, voltaje en rango con motor apagado y encendido, cambio de ignición que llega a Traccar y punto que aparece en la jornada de `E05` con la unidad correcta y hora UTC (`E07-REQ-57`..`E07-REQ-65`, `E07-REQ-136`). En FMC003 la ignición se configura por umbral de voltaje de 12 V o 24 V o por RPM mediante OBD y la pantalla advierte que el puerto OBD-II no es conmutado y que el conector puede desconectarse (`E07-REQ-138`, `E07-REQ-139`).
  2. Si un paso falla, ve el resultado y la causa probable de la hoja según el modelo del localizador; no puede firmar (`E07-REQ-65`..`E07-REQ-67`, `E07-REQ-137`, `E07-REQ-141`).
  3. Adjunta las dos fotografías obligatorias del modelo —`montaje` y `fusible` en FMC130; `montaje` y `conexion_obd` en FMC003— y registra al instalador con nombre y hora (`E07-REQ-68`, `E07-REQ-69`, `E07-REQ-72`, `E07-REQ-132`..`E07-REQ-134`).
  4. **Momento de valor:** la segunda persona revisa contra la pantalla de `E07` última conexión, voltaje, ignición encendida y apagada y un punto en movimiento con velocidad coherente en km/h; registra nombre, hora y el resultado de la revisión (`E07-REQ-70`, `E07-REQ-73`..`E07-REQ-75`).
  5. Si encuentra un defecto, lo registra con su corrección; un defecto sin corregir impide firmar, un defecto corregido cuenta para la señal de defectos de la puerta y la evidencia firmada es inmutable con correcciones posteriores como revisión o defecto (`E07-REQ-76`..`E07-REQ-78`, `E07-REQ-135`).
- **Resolución y diferencias de rol:** supervisor y dueño leen la verificación y las fotos; solo el supervisor opera y firma; vendedor y administrador reciben rechazo (`E07-REQ-03`..`E07-REQ-06`, `E07-REQ-70`, `E07-REQ-71`).

### E07-UJ-3 — El supervisor reasigna un localizador por repuesto sin partir la historia de la unidad

- **Protagonista:** `supervisor` en Dispositivos, con la caja de repuesto del corralón.
- **Inicio:** el localizador de una unidad muere o se cambia por el repuesto de Fase 1.
- **Recorrido:**
  1. Elige el localizador de repuesto y la unidad destino; si el equipo venía de otra unidad o la unidad ya tenía un localizador vigente, el sistema pide confirmación y explica qué vínculo se cerrará (`E07-REQ-32`..`E07-REQ-35`).
  2. Confirma el reemplazo; el sistema cierra el vínculo anterior con autor y hora, activa el nuevo y conserva la trazabilidad de equipo anterior, equipo nuevo, unidad, autor y hora (`E07-REQ-33`..`E07-REQ-36`, `E07-REQ-40`).
  3. **Momento de valor:** los puntos y viajes ya guardados de la unidad siguen siendo de la unidad; cada punto conserva su localizador de procedencia y nada se edita ni se borra (`E07-REQ-37`, `E07-REQ-38`, AD-2, INV-17).
  4. La salud del equipo nuevo reemplaza la del anterior en la vista y la unidad deja de aparecer como sin reporte cuando el equipo nuevo reporta (`E07-REQ-41`..`E07-REQ-44`).
- **Resolución:** la unidad conserva una sola historia y el inventario muestra el vínculo vigente y el historial de cambios (`E07-REQ-32`, `E07-REQ-37`, `E07-REQ-40`).

### E07-UJ-4 — El cierre de jornada emite la línea diaria y escala al dueño al segundo día

- **Protagonista:** `supervisor` y `dueño` en el tablero en sesión abierta.
- **Inicio:** llega el cierre de jornada configurado (20:00 `America/Mexico_City` por defecto) y hay que saber qué equipos activos no reportaron en las últimas 24 horas.
- **Recorrido:**
  1. Al cierre, el sistema genera la línea diaria con los localizadores activos de unidades activas sin punto aceptado en las 24 horas previas; si un equipo nunca reportó, también entra (`E07-REQ-79`..`E07-REQ-82`).
  2. Supervisor y dueño la ven en el tablero; si no hay equipos sin reporte, la línea lo dice explícitamente; si hay, muestra unidad, IMEI, última conexión y antigüedad (`E07-REQ-83`..`E07-REQ-85`).
  3. **Momento de valor:** el supervisor ve qué unidad mandar a revisar, incluso si el localizador murió con el camión parado en el corralón y no hay viaje abierto que dispare el aviso de `E05` (`E07-REQ-83`, `E07-REQ-95`).
  4. Si el mismo equipo aparece dos días consecutivos, la línea de ese día se marca escalada y aparece un aviso en el tablero del supervisor y del dueño, sin SMS, correo ni push (D-8) (`E07-REQ-88`..`E07-REQ-90`).
  5. El supervisor marca el aviso como atendido con autor y hora; el dueño ve el escalamiento en solo lectura y no requiere acuse; si el equipo sigue sin reporte al día siguiente, hay un nuevo escalamiento (`E07-REQ-91`..`E07-REQ-94`).
- **Resolución:** la línea queda guardada por fecha y consultable después; el escalamiento es visible y trazable sin canales externos (`E07-REQ-86`, `E07-REQ-87`, D-8).

### E07-UJ-5 — El supervisor y el dueño consultan la puerta Fase 1 y el supervisor exporta la traza real para E08

- **Protagonista:** `supervisor` que exporta; `dueño` que consulta el semáforo en solo lectura.
- **Inicio:** al menos una unidad FMC130 está instalada y verificada con un viaje real cerrado; hay que saber si la puerta entre fases se abre y capturar la traza real que espera `E08` (la puerta puede estar cerrada para exportar).
- **Recorrido:**
  1. Abre la puerta Fase 1 y ve las tres señales: unidades reportando en las últimas 24 h contra el umbral de la fase (10 de 10 en Fase 1; ≥ 95 % de la tanda desde Fase 2), conteo y proporción de veredictos de continuidad de la tanda leídos de `E05` sin recalcular, y proporción de unidades corregidas en la revisión del día contra ≤ 1 de 10 (`E07-REQ-96`..`E07-REQ-101`).
  2. La puerta se muestra abierta solo con las tres señales en verde; el semáforo es de solo lectura y no cambia datos ni umbrales de `E05` (`E07-REQ-101`, `E07-REQ-102`).
  3. **Momento de valor:** con la puerta abierta o cerrada, si hay un viaje elegible, el supervisor exporta la traza real de un viaje cerrado con veredicto completo; el archivo JSON versionado incluye puntos del localizador, eventos de geocerca, versión de ruta vigente y metadatos del viaje, sin sobres crudos de Traccar (`E07-REQ-103`..`E07-REQ-106`, `E07-REQ-112`).
  4. Descarga el archivo para guardarlo como fixture en el repositorio; el sistema registra viaje, autor, hora y huella, y muestra la captura como exportada en la puerta (`E07-REQ-107`, `E07-REQ-109`..`E07-REQ-111`).
  5. **Para `E08`:** ese fixture es el entregable de `E07` que desbloquea el cierre de `E08-S1` y de `E08`; la exportación no modifica telemetría, ruta planeada ni veredicto (`E07-REQ-108`, `E07-REQ-110`).
- **Resolución:** el dueño y el supervisor ven el mismo semáforo en solo lectura; solo el supervisor exporta (`E07-REQ-03`, `E07-REQ-06`, `E07-REQ-96`, `E07-REQ-103`).

### E07-UJ-6 — El dueño consulta la salud de los localizadores sin tocar nada

- **Protagonista:** `dueño` en `apps/web`, sección Dispositivos, y en el tablero.
- **Inicio:** el dueño quiere saber si los localizadores están vivos, con fix y con voltaje antes de confiar en la vigilancia.
- **Recorrido:**
  1. Abre Dispositivos y ve por localizador modelo (`FMC130` o `FMC003`), última conexión, último fix válido, su antigüedad, voltaje e ignición, velocidad en km/h, firmware, SIM (ICCID y estado) y metadatos de instalación; la vista se refresca cada 30–60 segundos al abrirla o mantenerla visible (`E07-REQ-41`..`E07-REQ-53`, `E07-REQ-131`).
  2. Ve el estado de reporte de la unidad desde `unit_reporting` de `E05`, sin confundirlo con la salud del equipo; si falta un dato, la vista dice «sin dato» y no inventa cero (`E07-REQ-46`, `E07-REQ-47`, `E07-REQ-53`).
  3. **Momento de valor:** comprueba en la misma vista la línea diaria, el escalamiento y el semáforo de la puerta Fase 1, todo en solo lectura (`E07-REQ-03`, `E07-REQ-06`, `E07-REQ-83`, `E07-REQ-96`).
- **Resolución:** el dueño consulta sin acciones de edición, acuse ni exportación; la escritura sigue siendo del supervisor (`E07-REQ-02`, `E07-REQ-06`).

```mermaid
flowchart TD
  A["Supervisor escanea lote de FMC130/FMC003 MCIB0"] --> B{"¿Fila válida: formato, duplicado, modelo, MCIB0?"}
  B -->|"No"| C["Fila rechazada con motivo; no se instala"]
  B -->|"Sí"| D["Equipo registrado con modelo, IMEI, ICCID, firmware y SIM"]
  D --> E{"¿Unidad asignada?"}
  E -->|"No"| F["Refacción en inventario; fuera de línea diaria"]
  E -->|"Sí"| G["Vínculo vigente con la unidad"]
  G --> H["Verificación en sitio de cinco pasos + fotos del modelo"]
  H --> I{"¿Cinco pasos y dos fotos?"}
  I -->|"No"| J["Sin firma; causa probable mostrada"]
  I -->|"Sí"| K["Instalador firma; segunda persona revisa el mismo día"]
  K --> L{"¿Defecto sin corregir?"}
  L -->|"Sí"| M["No firma; defecto corrigido cuenta para puerta"]
  L -->|"No"| N["Unidad verificada; reporta en E05"]
  N --> O["Cierre de jornada 20:00 local: línea diaria"]
  O --> P{"¿Mismo equipo dos días consecutivos?"}
  P -->|"Sí"| Q["Línea marcada escalada + aviso en tablero (D-8)"]
  Q --> R["Supervisor acusa con autor y hora; dueño solo lee"]
  P -->|"No"| S["Línea diaria visible; vacía si no hay equipos"]
  N --> T["Puerta Fase 1: tres señales en verde"]
  T --> U["Supervisor exporta fixture de traza real para E08"]
```

## Rules, edge cases and failure modes

| Caso | Comportamiento del producto |
|---|---|
| Captura por escaneo | IMEI e ICCID entran por escaneo; una captura manual solo pasa con confirmación explícita y marca de excepción auditada (`E07-REQ-13`..`E07-REQ-15`). |
| Modelo de localizador | El supervisor confirma y el sistema valida por fila el modelo `FMC130` o `FMC003`; un modelo desconocido se rechaza y no se instala (`E07-REQ-126`..`E07-REQ-128`). |
| Variante incorrecta | Si la etiqueta no dice MCIB0 o el supervisor no confirma la variante, la fila se rechaza y no se instala en cualquiera de los dos modelos (`E07-REQ-18`, `E07-REQ-19`, `E07-REQ-129`). |
| Sin bloqueo duro por fase | El sistema acepta `FMC130` y `FMC003` en el alta sin bloqueo duro por fase; la cohorte de Fase 1 sigue siendo solo FMC130 (`E07-REQ-130`). |
| Modelo visible | Inventario y ficha muestran el modelo `FMC130` o `FMC003` al supervisor y al dueño (`E07-REQ-131`). |
| IMEI contra etiqueta | El supervisor confirma que el IMEI escaneado coincide con la etiqueta; sin esa confirmación la fila no avanza (`E07-REQ-20`). |
| Fila inválida en lote | El lote es parcial: las filas válidas se aceptan y cada fila rechazada informa su motivo; no se deshace el lote completo (`E07-REQ-25`, `E07-REQ-26`). |
| Registro automático en Traccar | Al aceptar una fila y crear el dispositivo activo, el sistema lo registra en Traccar por IMEI (`uniqueId`) de forma idempotente, vía API interna con token, sin panel manual ni puertos nuevos (`E07-REQ-113`..`E07-REQ-117`). |
| Traccar no disponible | El alta en Geokontrol no se revierte: el dispositivo queda activo y la sincronización con Traccar queda pendiente con reintento automático (`E07-REQ-118`, `E07-REQ-119`). |
| Fila rechazada en Traccar | Una fila rechazada del alta por lote nunca se registra en Traccar (`E07-REQ-120`). |
| Estado de sincronización | El supervisor y el dueño ven por localizador `registrado`, `pendiente` o `error`, con intentos, hora y error trazados; no hay duplicados por `uniqueId`; la baja en Geokontrol no borra el dispositivo en Traccar (`E07-REQ-121`..`E07-REQ-124`). |
| Alcance del registro automático | Aplica a los FMC130 restantes de Fase 1 y a equipos futuros, incluido FMC003; no cambia la compuerta de captura FMC130/E08 ni el alcance de la Fase 1 (`E07-REQ-125`). |
| Duplicado de IMEI o ICCID | IMEI ya existente o ICCID ya asignado a otro localizador rechaza la fila con motivo de duplicado (`E07-REQ-27`, `E07-REQ-28`). |
| Equipo ya activo en la misma unidad | No se crea duplicado; se informa como existente (`E07-REQ-29`). |
| Equipo sin unidad | Se admite como refacción; queda fuera de la línea diaria y del conteo de `KR-3.1` mientras no tenga unidad activa (`E07-REQ-09`, `E07-REQ-10`). |
| Reasignación entre unidades | Exige confirmación; cierra el vínculo anterior con autor y hora; no crea, divide ni modifica puntos ni viajes de ninguna unidad (AD-2, `E07-REQ-33`..`E07-REQ-38`). |
| Reemplazo por repuesto | Cierra el vínculo del localizador anterior y activa el nuevo en la misma unidad; guarda unidad, equipo anterior, equipo nuevo, autor y hora (`E07-REQ-35`, `E07-REQ-40`). |
| Procedencia histórica | Cada punto ya guardado conserva su localizador de procedencia; nada se edita ni se borra (INV-1, INV-17, `E07-REQ-38`). |
| Salud sin dato | Si falta voltaje, ignición, firmware, SIM o conexión, la vista muestra «sin dato», nunca un cero ni un valor inventado (`E07-REQ-42`..`E07-REQ-51`). |
| Velocidad | La velocidad se muestra en km/h ya convertida de nudos; nunca en nudos (`E07-REQ-48`, `E07-REQ-75`). |
| Cadencia de salud | La vista consulta al abrir y refresca cada 30–60 segundos mientras está visible y la pestaña activa; no crea flujo SSE ni toca la telemetría (`E07-REQ-52`, `E07-REQ-55`). |
| Fase 1 de verificación (paso 1) | Última conexión menor a 2 minutos respecto del servidor (`E07-REQ-59`). |
| Fix dentro de la ciudad (paso 2) | Fix válido y coordenadas dentro del radio configurable alrededor del centro de distribución, 100 km por defecto; no hay geocerca de ciudad (`E07-REQ-60`, `E07-REQ-61`). |
| Voltaje (paso 3) | Lectura entre 11,5 y 14,5 V o entre 23 y 28 V, con motor apagado y encendido; el sistema guarda ambas lecturas (`E07-REQ-62`). |
| Ignición (paso 4) | El cambio de estado al girar la llave llega a Traccar y a Geokontrol (`E07-REQ-63`). |
| Punto vinculado (paso 5) | El punto aparece en la jornada de `E05` de la unidad correcta con hora de origen UTC (`E07-REQ-64`, INV-2). |
| Fallo de verificación | Se muestra el paso fallido y la causa probable de la hoja; la verificación no se firma hasta aprobar los cinco pasos (`E07-REQ-65`..`E07-REQ-67`). |
| Evidencia de instalación | Dos fotos obligatorias según el modelo: `montaje` + `fusible` en FMC130 y `montaje` + `conexion_obd` en FMC003; vinculadas al localizador y a la unidad con autor y hora; las ven supervisor y dueño; vendedor y administrador reciben rechazo (`E07-REQ-68`..`E07-REQ-71`, `E07-REQ-132`..`E07-REQ-134`). |
| Firma y corrección posterior | La evidencia y la firma son inmutables; una corrección posterior se registra como revisión o defecto, no edita lo firmado (`E07-REQ-135`). |
| Verificación por modelo | Los cinco pasos y su lógica son iguales para FMC130 y FMC003; si un paso falla se muestra la causa probable de la hoja según el modelo, y el fallo de voltaje o ignición bloquea la firma (`E07-REQ-136`, `E07-REQ-137`, `E07-REQ-141`). |
| Ignición FMC003 | La ignición se configura por umbral de voltaje de 12 V o 24 V o por RPM mediante OBD, con advertencia de que el puerto OBD-II no es conmutado y el conector puede desconectarse (`E07-REQ-138`, `E07-REQ-139`). |
| Límites FMC003 | FMC003 no usa entradas/salidas, 1-Wire, impulsos ni adaptador CAN; los datos OBD de odómetro y combustible quedan fuera de alcance (`E07-REQ-142`, `E07-REQ-143`). |
| Sin bloqueo de elegibilidad OBD-II | No hay requisito ni lista de elegibilidad OBD-II como bloqueo de producto; la verificación de cinco pasos bloquea la firma si voltaje o ignición no cumplen (`E07-REQ-140`, `E07-REQ-141`). |
| OQ-E07-3 con FMC003 | Se prueba en humo real con el primer FMC003 (`attributes.power` en voltios, `softwareVersion` e ignición configurada); no bloquea construir con datos sembrados (supuesto de trabajo). |
| Revisión del mismo día | La hace una segunda persona distinta de quien instaló, con nombre y hora; revisa última conexión, voltaje, ignición encendida y apagada y un punto en movimiento con velocidad coherente (`E07-REQ-73`..`E07-REQ-75`). |
| Defecto de revisión | Se registra con su corrección y autor y hora; un defecto sin corregir impide firmar; cada unidad corregida cuenta para la señal de defectos de la puerta (`E07-REQ-76`..`E07-REQ-78`). |
| Línea diaria vacía | Si no hay equipos sin reporte, la línea muestra un mensaje explícito; una línea vacía es información, no ausencia de dato (`E07-REQ-84`). |
| Equipo nunca reportado | Un localizador vinculado sin ningún punto aceptado aparece como «sin reporte» (`E07-REQ-82`). |
| Cierre y ventana | El cierre ocurre a las 20:00 en `America/Mexico_City` por defecto, configurable; «sin reporte» son 24 horas móviles previas al cierre (`E07-REQ-79`..`E07-REQ-81`). |
| Fotografía del día | La línea se guarda por fecha de cierre y se consulta sin recalcular al abrir; un punto atrasado posterior no reescribe la fotografía ya emitida (supuesto de trabajo) (`E07-REQ-86`, `E07-REQ-87`). |
| Escalamiento | El mismo equipo en dos líneas consecutivas se marca escalado y genera aviso en tablero del supervisor y del dueño; sin SMS, correo ni push (`E07-REQ-88`..`E07-REQ-90`). |
| Acuse y reincidencia | El supervisor acusa con autor y hora; el dueño no acusa; si el equipo sigue sin reporte al día siguiente se genera un nuevo escalamiento (`E07-REQ-91`..`E07-REQ-94`). |
| Salvaguarda del corralón | La línea diaria incluye equipos de unidades sin viaje abierto; es lo que atrapa un localizador muerto con el camión parado (`E07-REQ-95`). |
| Semáforo de puerta | Las tres señales se leen y muestran; la puerta está abierta solo con las tres en verde; el semáforo no recalcula veredictos ni modifica `E05` (`E07-REQ-96`..`E07-REQ-102`). |
| Fixture de `E08` | Solo se exporta un viaje cerrado con veredicto completo de una unidad con localizador; basta una unidad FMC130 instalada y verificada y un viaje real cerrado, aunque la puerta Fase 1 esté cerrada; el JSON versionado lleva puntos del localizador, eventos de geocerca, versión de ruta vigente y metadatos; no lleva sobres crudos de Traccar (`E07-REQ-103`..`E07-REQ-106`, `E07-REQ-112`). |
| Registro de exportación | La exportación guarda viaje, autor, hora y huella; se permite con la puerta abierta o cerrada si hay viaje elegible; la puerta distingue captura pendiente o exportada; la exportación no toca telemetría, ruta ni veredicto (`E07-REQ-107`..`E07-REQ-111`). |
| Acceso por rol | Supervisor administra y exporta; dueño lee; vendedor y administrador reciben rechazo; cada consulta queda limitada a la empresa desplegada (`E07-REQ-01`..`E07-REQ-07`, `E07-REQ-71`). |

```mermaid
stateDiagram-v2
  [*] --> sin_unidad : Alta aceptada como refacción
  sin_unidad --> vinculado : Vincular a unidad activa
  vinculado --> verificado : Cinco pasos verdes + dos fotos + revisión del día
  verificado --> reportando : Punto aceptado reciente
  reportando --> sin_reporte : 24 h sin punto al cierre
  sin_reporte --> reportando : Punto aceptado
  sin_reporte --> escalado : Segundo cierre consecutivo sin reporte
  escalado --> atendido : Acuse del supervisor con autor y hora
  vinculado --> reemplazado : Reasignación o repuesto confirmado
  reemplazado --> [*]
```

## Requirements

### Acceso, alcance e inventario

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
- **E07-REQ-11 — Sin duplicar ingesta:** El sistema shall consumir la telemetría y el estado de `E05` sin crear una segunda ingesta ni un búfer de Traccar.

### Alta por lote e identificación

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

### Vínculo, reasignación y repuesto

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

### Salud del dispositivo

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

### Verificación en sitio y evidencia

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
- **E07-REQ-68 — Evidencia fotográfica obligatoria:** El sistema shall exigir las dos fotografías obligatorias del modelo del localizador para firmar la verificación.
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

### Línea diaria y escalamiento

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

### Puerta Fase 1 y fixture de traza real

- **E07-REQ-96 — Semáforo Fase 1:** El sistema shall mostrar al supervisor y al dueño el semáforo de la puerta entre fases.
- **E07-REQ-97 (OKR-3) — Señal unidades reportando:** El sistema shall mostrar la señal de unidades reportando en las últimas 24 h desde `unit_reporting` de `E05`.
- **E07-REQ-98 — Umbral por fase:** El sistema shall comparar unidades reportando contra 10 de 10 en Fase 1 y ≥ 95 % de la tanda desde Fase 2.
- **E07-REQ-99 — Señal de continuidad:** El sistema shall mostrar el conteo y la proporción de veredictos de continuidad de la tanda desde `E05` sin recalcularlos.
- **E07-REQ-100 — Señal de defectos:** El sistema shall mostrar la proporción de unidades corregidas en la revisión del mismo día contra el umbral de ≤ 1 de 10.
- **E07-REQ-101 — Apertura de la puerta:** El sistema shall mostrar la puerta abierta solo cuando las tres señales están en verde.
- **E07-REQ-102 — Semáforo de solo lectura:** El sistema shall no modificar umbrales, parámetros ni datos de `E05` al mostrar el semáforo.
- **E07-REQ-103 — Exportar fixture:** El sistema shall ofrecer al supervisor una acción de exportación de traza real en la puerta Fase 1, con la puerta abierta o cerrada.
- **E07-REQ-104 — Traza elegible:** El sistema shall exigir un viaje cerrado con veredicto completo de una unidad con localizador. La exportación no exige la puerta Fase 1 abierta.
- **E07-REQ-105 — Contenido del fixture:** El sistema shall incluir en el fixture puntos del localizador, eventos de geocerca, versión de ruta vigente y metadatos del viaje.
- **E07-REQ-106 — Formato versionado:** El sistema shall generar el fixture como archivo JSON con versión de esquema.
- **E07-REQ-107 — Destino del fixture:** El sistema shall entregar el fixture como archivo descargable para guardarlo en el repositorio.
- **E07-REQ-108 — Lectura sin cambios:** El sistema shall exportar el fixture sin modificar telemetría, ruta planeada ni veredicto ([INV-10](../../../prd-geokontrol/prd-geokontrol.md#invariants), [INV-17](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E07-REQ-109 — Registro de exportación:** WHEN el supervisor exporta el fixture, el sistema shall guardar viaje, autor, hora y huella del archivo.
- **E07-REQ-110 — Entrega a E08:** El sistema shall identificar el fixture exportado como entregable que desbloquea el cierre de `E08`. La puerta 10/10 no condiciona el entregable.
- **E07-REQ-111 — Estado de compuerta E08:** El sistema shall mostrar si la captura de la traza real está pendiente o exportada en la puerta Fase 1.
- **E07-REQ-112 — Fixture sin sobres crudos:** El sistema shall no incluir sobres crudos de Traccar en el fixture de `E08`.

Nota de alcance (delta v1.2.1): `E07-REQ-103`..`E07-REQ-112` no exigen abrir el semáforo 10/10; basta una unidad FMC130 instalada y verificada y un viaje real cerrado con veredicto completo, y la exportación se permite con la puerta cerrada si hay viaje elegible. El umbral 10 de 10 de `E07-REQ-97`, `E07-REQ-98`, `E07-REQ-100` y `E07-REQ-101` se mantiene como compuerta operativa para abrir la puerta entre fases y escalar la flota, no como requisito de liberación del software ni de cierre de `E07-S4`/`E08-S1`.

### Registro automático en Traccar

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

### Soporte de localizadores FMC003

- **E07-REQ-126 — Captura de modelo por fila:** El sistema shall exigir confirmar el modelo `FMC130` o `FMC003` en cada fila del alta por lote.
- **E07-REQ-127 — Validación de modelo:** El sistema shall validar por fila que el modelo confirmado sea `FMC130` o `FMC003`.
- **E07-REQ-128 — Rechazo de modelo desconocido:** IF la fila declara un modelo distinto de `FMC130` o `FMC003`, THEN el sistema shall rechazarla con motivo e impedir la instalación.
- **E07-REQ-129 — Variante MCIB0 para ambos modelos:** El sistema shall exigir la variante MCIB0 en `FMC130` y en `FMC003` y rechazar la fila sin MCIB0.
- **E07-REQ-130 — Sin bloqueo duro por fase:** El sistema shall aceptar `FMC130` y `FMC003` en el alta sin bloqueo duro por fase operativa.
- **E07-REQ-131 — Modelo visible:** El sistema shall conservar y mostrar el modelo del localizador en inventario y ficha para supervisor y dueño.
- **E07-REQ-132 — Evidencia FMC130:** El sistema shall exigir las fotografías `montaje` y `fusible` para firmar la verificación de un `FMC130`.
- **E07-REQ-133 — Evidencia FMC003:** El sistema shall exigir las fotografías `montaje` y `conexion_obd` para firmar la verificación de un `FMC003`.
- **E07-REQ-134 — Dos fotos obligatorias por modelo:** El sistema shall exigir las dos fotografías del modelo y no firmar la verificación si falta alguna.
- **E07-REQ-135 — Firma inmutable y corrección posterior:** El sistema shall mantener inmutable la evidencia firmada y registrar sus correcciones posteriores como revisión o defecto.
- **E07-REQ-136 — Cinco pasos para ambos modelos:** El sistema shall evaluar los cinco pasos en el mismo orden y con la misma lógica para `FMC130` y `FMC003`.
- **E07-REQ-137 — Guía de causas por modelo:** WHEN una comprobación falla, el sistema shall mostrar la causa probable de la hoja según el modelo del localizador.
- **E07-REQ-138 — Ignición FMC003:** El sistema shall admitir en `FMC003` la ignición por umbral de voltaje de 12 V o 24 V, o por RPM mediante OBD.
- **E07-REQ-139 — Advertencia de puerto OBD:** El sistema shall advertir en la verificación de `FMC003` que el puerto OBD-II no es conmutado y el conector puede desconectarse.
- **E07-REQ-140 — Sin bloqueo de elegibilidad OBD-II:** El sistema shall no exigir lista ni requisito de elegibilidad OBD-II como bloqueo de producto para `FMC003`.
- **E07-REQ-141 — Bloqueo por voltaje e ignición:** El sistema shall impedir la firma si la verificación de cinco pasos no aprueba voltaje e ignición.
- **E07-REQ-142 — Límites de periféricos FMC003:** El sistema shall no usar entradas/salidas, 1-Wire, impulsos ni adaptador CAN con `FMC003`.
- **E07-REQ-143 — OBD de odómetro y combustible fuera de alcance:** El sistema shall no usar datos OBD de odómetro ni combustible de `FMC003` en esta versión.

Nota de alcance (delta v1.3.0): `E07-REQ-126`..`E07-REQ-143` y la ampliación de `E07-REQ-68` describen el soporte FMC003 asignado en borrador a `E07-S6` (`refined: false`). No cambian la lógica de los cinco pasos, la compuerta FMC130/E08, la captura del fixture con una unidad FMC130 ya verificada ni el alcance construido de `E07-S1`..`E07-S5`; la cohorte operativa de Fase 1 sigue siendo solo FMC130.

## Instrumentation

- **`OKR-3 / KR-3.1` — medición de la banda:** el PRD de la iniciativa mide «Unidades con mecanismo de localización reportando» con el estado diario del dispositivo; `E07` lo instrumenta desde `unit_reporting.last_seen_at` de `E05`, que acepta cualquier fuente (localizador o teléfono) y se escribe con cada punto aceptado. La puerta Fase 1 exige 10 de 10 unidades y desde Fase 2 ≥ 95 % de la tanda. `E07-REQ-54 (OKR-3)`, `E07-REQ-95 (OKR-3)` y `E07-REQ-97 (OKR-3)` son las cláusulas medibles del sistema: conteo diario desde `unit_reporting`, línea diaria que detecta el localizador muerto sin viaje abierto y señal de la puerta Fase 1. `E07` no recalcula ni reescribe `unit_reporting`.
- **`OKR-3 / KR-3.2` — soporte, no medición:** «Noches con la unidad registrada en el corralón a la hora esperada» se mide en `E05` con `geofence_events` de entrada al corralón dentro de la ventana de `corralon_expected_arrival` y tolerancia vigentes. `E07` sostiene esa métrica al mantener los localizadores identificados, instalados, verificados y con salud visible —última conexión, último fix válido, voltaje, ignición, firmware— y al mostrar la línea diaria de equipos sin reporte; no recalcula noches, geocercas ni veredictos.
- **Contramétrica «Unidades que reportan con huecos»:** la vista de salud separa última conexión (cualquier punto aceptado) de último fix válido y muestra voltaje, ignición, velocidad en km/h y firmware, para que un localizador que reporta pero no sirve sea visible (`E07-REQ-42`..`E07-REQ-51`). La línea diaria complementa la detección del equipo mudo en corralón (`E07-REQ-95`).
- **Puerta Fase 1 — tres señales:** unidades reportando contra umbral de fase (`E07-REQ-97`, `E07-REQ-98`), conteo y proporción de veredictos de continuidad de la tanda leídos de `trip_verdicts` de `E05` sin recalcular (`E07-REQ-99`) y proporción de unidades corregidas en la revisión del día contra ≤ 1 de 10 (`E07-REQ-78`, `E07-REQ-100`). La puerta abre solo con las tres en verde (`E07-REQ-101`) y el semáforo es de solo lectura (`E07-REQ-102`). Este semáforo es la compuerta operativa para abrir la puerta entre fases y escalar la flota; no es requisito para exportar el fixture ni para cerrar `E07-S4`/`E08-S1` (delta v1.2.1).
- **Trazabilidad de actos:** alta con excepción manual y modelo capturado (`E07-REQ-15`, `E07-REQ-126`..`E07-REQ-129`), cambios de firmware y SIM (`E07-REQ-22`, `E07-REQ-24`), vínculos, reasignaciones, reemplazos y bajas (`E07-REQ-36`, `E07-REQ-40`), evidencia por modelo y verificación (`E07-REQ-69`, `E07-REQ-72`, `E07-REQ-73`, `E07-REQ-76`, `E07-REQ-132`..`E07-REQ-135`), sincronización con Traccar (`E07-REQ-121`, `E07-REQ-122`), acuse del supervisor (`E07-REQ-91`) y exportación del fixture (`E07-REQ-109`) guardan autor y hora para auditoría.
- **Cohorte y alcance por modelo:** `KR-3.1` se sigue midiendo sobre `unit_reporting` de `E05` y la puerta Fase 1 conserva la cohorte operativa de solo FMC130; el modelo `FMC003` no altera la medición ni el umbral 10 de 10, y su habilitación para vehículos candidatos ocurre después de la puerta Fase 1 sin bloqueo duro en el alta (`E07-REQ-130`, `E07-REQ-131`). La prueba de humo de `OQ-E07-3` con el primer FMC003 (`attributes.power` en voltios, `softwareVersion` e ignición configurada) es una compuerta operativa no bloqueante para construir `E07-S6` con datos sembrados.
- **Datos que hereda `E08`:** el fixture de traza real exportado desde la puerta Fase 1 (`E07-REQ-103`..`E07-REQ-112`) es la compuerta dura de cierre de `E08-S1` y de `E08`; basta una unidad FMC130 instalada y verificada y un viaje real cerrado con veredicto completo, y la puerta puede estar cerrada al exportar. `E08` lo consume como fixture de aceptación y lo verifica de punta a punta además de sus dobles.
- **Lectura de roles:** supervisor opera y exporta; dueño lee Dispositivos, verificación, línea diaria y semáforo en solo lectura; vendedor y administrador reciben rechazo (`E07-REQ-01`..`E07-REQ-06`, `E07-REQ-71`).

## Seams

| Lado externo / épica | Qué cruza | Quién manda | Qué pasa si no está disponible |
|---|---|---|---|
| `E05` — seguimiento en vivo | `devices` (`imei`, `unit_id`, `is_active`, `last_seen_at`, `last_point_at`, AD-41), `telemetry_points` (hora UTC, lat/lng, `valid`, `speed_kmh`, `ignition`, `source`, `device_id`), `unit_reporting`, `geofence_events`, `trip_verdicts`, `trip_planned_routes`, `GET /api/v1/telemetry/units/:id/journey` y cuarentena | `E05` escribe y posee la ingesta, la telemetría, el pulso de la unidad, las geocercas y el veredicto. `E07` lee y amplía `devices` de forma aditiva sin renombrar ni cambiar tipo o nulabilidad de sus cinco columnas (AD-41); no escribe telemetría ni búfer (`E07-REQ-11`, `E07-REQ-55`) | Sin punto o sin conexión reciente la verificación no pasa y la salud muestra «sin dato»; sin `unit_reporting` la señal de `KR-3.1` queda en cero y se declara; `E07` no inventa telemetría |
| Traccar (puente de protocolo) | Última conexión y último reporte del equipo; lectura de voltaje o estado del último reporte; envío de ignición y puntos que `E05` ya normaliza; alta y sincronización del dispositivo por IMEI (`uniqueId`) vía API interna con token configurado (`E07-REQ-113`..`E07-REQ-120`) | `E05` es dueño del contrato de ingesta, del barrido y del cliente interno de Traccar (D-4, D-5, AD-29, AD-30). `E07` consume estado y última posición sin duplicar la ingesta ni exponer el panel interno (AD-40); el registro automático usa la API interna con token por la red interna existente, sin abrir puertos nuevos (`E07-REQ-115`..`E07-REQ-117`) | Sin Traccar accesible, el alta en Geokontrol no se revierte: la sincronización queda pendiente y se reintenta (`E07-REQ-118`, `E07-REQ-119`); la verificación en sitio no aprueba los pasos que dependen de reporte y muestra la causa probable; la salud conserva la última marca conocida y la línea diaria puede marcar equipos sin reporte |
| `E08` — planeado contra real | Fixture de traza real de un viaje cerrado con veredicto completo de una unidad con localizador: puntos del localizador, eventos de geocerca, versión de ruta vigente y metadatos; archivo JSON versionado exportado desde la puerta Fase 1 con la puerta abierta o cerrada | `E07` / operación ejecuta la captura y exportación en la puerta Fase 1 con una sola unidad FMC130 instalada y verificada; `E08` la usa como fixture de aceptación de `E08-S1` y no la recalcula | Sin la captura real, `E08-S1` puede construirse pero no cerrarse y `E08` no se cierra; `E07` deja la exportación pendiente hasta que exista un viaje cerrado completo de una unidad verificada |
| `E02` / `E09` — despacho y catálogos | Unidades activas e inactivas del catálogo, viajes cerrados y `trip_planned_routes` versionada para el fixture y la puerta | `E02`/`E09` mandan sobre unidades, viajes, paradas y ruta planeada; `E07` solo los lee para vincular, verificar la unidad y exportar el fixture sin modificar (`E07-REQ-31`, `E07-REQ-105`, `E07-REQ-108`) | Sin unidad activa no se puede vincular ni verificar; sin ruta vigente o sin viaje cerrado completo no hay traza exportable y la puerta muestra la señal de continuidad solo con `E05` |
| `E01` — sesión y roles (AD-14) | Cookie de sesión `gk_session` y cuatro roles web: `supervisor`, `dueño`, `vendedor`, `administrador` | `E01` autentica y autoriza; `E07` acepta supervisor para escritura y dueño para lectura; vendedor y administrador reciben rechazo (`E07-REQ-01`..`E07-REQ-07`) | Sin sesión válida no hay acceso; otro rol recibe rechazo |
| `E04` — patrón de evidencia fotográfica | Almacenamiento de fotos en PostgreSQL y descarga por API autenticada bajo `/api/v1/...`, con metadatos de autor, hora y tipo | `E04` fija el patrón operativo; `E07` lo reutiliza para las fotos de montaje, fusible y `conexion_obd` con sus propias reglas de visibilidad por modelo (`E07-REQ-68`..`E07-REQ-71`, `E07-REQ-132`..`E07-REQ-135`) | Sin el patrón, el diseño de `E07` define su propio almacenamiento autenticado; nunca una URL pública |
| OSRM (red interna) | Ninguno | `E07` no lo consulta (INV-11); el fixture no incluye ruteo ni ETA | No aplica; si falta OSRM el armado del viaje es de `E02` y `E07` no interviene |

## Product specifics

No aplica: la épica es una vista web interna de administración de dispositivos, verificación en sitio, salud y tablero; no usa modelos generativos, no es producto de consumo ni hardware embebido. Los localizadores FMC130 MCIB0 y FMC003 MCIB0 son el hardware admitido por D-1 y su operación se gobierna por la hoja de instalación y su anexo FMC003.

## Changes to the parent

Deltas acordados el 2026-12-17 que el PRD de la iniciativa y la espina deben reflejar; no se editaron aquí para no mezclar el PRD padre con el refinamiento de una épica (Sofía y el arquitecto los sincronizan). El delta v1.2.0 del 2026-12-24 suma el registro automático en Traccar, el delta v1.2.1 del 2026-12-25 aclara el alcance de la captura del fixture y el delta v1.3.0 del 2026-12-25 suma el segundo modelo FMC003-MCIB0:

- **Segundo modelo FMC003-MCIB0 (delta v1.3.0, dueño 2026-12-25):** `E07` suma `E07-REQ-126`..`E07-REQ-143` y amplía `E07-REQ-68` para admitir Teltonika FMC003-MCIB0 en vehículos candidatos después de la puerta Fase 1, con MCIB0 obligatorio para ambos modelos y sin bloqueo duro por fase en el sistema. La Fase 1 y la captura de la traza real de `E07-S4`/`E08-S1` se mantienen con FMC130; la cohorte operativa de Fase 1 sigue siendo solo FMC130. La evidencia de FMC003 es `montaje` + `conexion_obd`; la verificación conserva los cinco pasos con causas por modelo; la ignición FMC003 es por voltaje 12/24 V o RPM por OBD con advertencia de puerto OBD-II no conmutado y riesgo de desconexión; no se agrega bloqueo ni lista de elegibilidad OBD-II; quedan fuera de alcance I/O, 1-Wire, impulsos, CAN y datos OBD de odómetro/combustible. El registro automático en Traccar de `E07-S5` aplica a ambos modelos. El soporte queda en `E07-S6` con requisitos asignados en borrador (`refined: false`); no cambia `INV-1`, `INV-2`, `INV-10`, `INV-15`, `INV-17`, `CAP-7`, `KR-3.1`, `KR-3.2` ni el alcance construido de `E07-S1`..`E07-S5`. El contrato/arquitectura de `E07-S6` deben fijar la columna/DTO del modelo, el tipo de foto `conexion_obd`, la configuración de ignición FMC003 y el nombre exacto en Traccar si incluye modelo.
- **Alcance de la captura del fixture (delta v1.2.1, dueño 2026-12-25):** la captura real del fixture para `E07-S4`/`E08-S1` se libera con una sola unidad FMC130 instalada y verificada y un viaje real cerrado con veredicto completo; la exportación se permite con la puerta cerrada si hay viaje elegible, y el ADR del fixture ya hablaba de una unidad con localizador. El umbral 10 de 10 y ≤ 1 de 10 de `E07-REQ-97`/`98`/`100`/`101` se mantiene como compuerta operativa para abrir la puerta entre fases y escalar la flota, no como requisito de liberación del software ni de cierre de `E07-S4`/`E08-S1`. Sin cambios en `INV-1`, `INV-2`, `INV-10`, `INV-15`, `INV-17`, `CAP-7`, `KR-3.1`, `KR-3.2` ni en el texto normativo de los requisitos.
- **Registro automático en Traccar (delta v1.2.0, dueño 2026-12-24):** `E07` suma `E07-REQ-113`..`E07-REQ-125` y la historia `E07-S5` «Registro automático de localizadores en Traccar» después de 7.4; la historia planificada de FMC003 se renumera como `E07-S6`. El alta por lote registra el dispositivo activo en Traccar por IMEI (`uniqueId`) de forma idempotente vía API interna con token configurado, sin panel manual ni puertos nuevos; si Traccar falla, el alta no se revierte y la sincronización queda pendiente con reintento; una fila rechazada nunca se registra; el estado (`registrado`, `pendiente`, `error`), los intentos y el error quedan trazados sin duplicados; la baja en Geokontrol no borra en Traccar; aplica a los FMC130 restantes de Fase 1 y a equipos futuros incluido FMC003. No cambia la compuerta de captura FMC130/E08 ni el alcance de la Fase 1, ni `INV-1`, `INV-2`, `INV-10`, `INV-15`, `INV-17`, `CAP-7`, `KR-3.1` o `KR-3.2`. El contrato y el diseño de `E07` deben fijar la URL interna/token de Traccar, los reintentos y la persistencia del estado de sincronización; el panel de Traccar sigue interno (AD-40).
- **Entrada `E07` del mapa de épicas:** «Lo usa el supervisor, con apoyo del proveedor al instalar» pasa a «lo usa el supervisor, con apoyo en sitio al instalar; el dueño lee en solo lectura la vista, la verificación, la línea diaria y la puerta Fase 1»; «Guardado para esta épica» suma el alta por lote con escaneo y excepción manual marcada, la variante MCIB0 obligatoria, el lote parcial y la reasignación confirmada sin partir la historia (AD-2), los indicadores y cadencia de salud, la verificación en sitio automatizada con voltaje y firmware guardados por `E07` y evidencia fotográfica obligatoria, la línea diaria de 24 h al cierre configurable de 20:00 local con escalamiento y acuse del supervisor, el semáforo de la puerta Fase 1 y la exportación del fixture de traza real para `E08`.
- **UJ y PRD padre:** no hay un recorrido UJ de dispositivos en el PRD de la iniciativa; el PRD de épica añade sus seis recorridos (`E07-UJ-1`..`E07-UJ-6`). El mapa de épicas ya decía que la captura de traza real de la puerta Fase 1 es compuerta de cierre de `E08-S1` y `E08`; se precisa que `E07` la exporta como JSON versionado desde la puerta y registra la exportación.
- **Invariantes, OKRs y sustantivos:** sin cambios en `INV-1`, `INV-2`, `INV-15`, `INV-17`, `KR-3.1`, `KR-3.2`, `CAP-7`. El sustantivo `Dispositivo` suma los estados de salud y la distinción entre vínculo vigente e histórico; `Línea diaria de equipos sin reporte` es un registro de `E07`, no un sustantivo operativo compartido nuevo. No se agrega columna de empresa (AD-1 / INV-15).
- **`AD-14` / D-11 — roles:** el `dueño` suma lectura en solo lectura de `E07` (Dispositivos, verificación, línea diaria y puerta Fase 1); el `supervisor` conserva la administración completa y el acuse; `vendedor` y `administrador` no acceden a `E07`. El guard de `/dispositivos` debe aceptar `supervisor` y `dueño` y redirigir a `vendedor` y `administrador`.
- **`AD-41` — esquema de `devices`:** `E05` fijó `imei`, `unit_id`, `is_active`, `last_seen_at` y `last_point_at`; `E07` los administra sin renombrar ni cambiar tipo o nulabilidad y agrega de forma aditiva ICCID, firmware, estado de SIM, último voltaje, identificación e instalación. `E07` guarda además su propia evidencia, verificación, línea diaria, escalamientos y exportaciones; el diseño técnico fija tablas, columnas, endpoints y migración reversible.
- **Espina / Contract Index:** actualizar las filas «Alta de dispositivos por lote» y «Estado del dispositivo y línea diaria» para apuntar al PRD de épica y al futuro diseño/contrato de `E07`; agregar la fila «Fixture de traza real de la puerta Fase 1» con dueño `E07` y consumidor `E08`. `AD-2`, `AD-4`, `AD-8`, `AD-10`, `AD-13` y `AD-14` no cambian en su regla; `AD-41` suma la administración aditiva de `E07`.
- **Dependencias y orden de arranque:** el PRD padre ya anotó que `E07` no bloquea a nadie salvo que la captura de la traza real de su Fase 1 es compuerta de cierre de `E08-S1` y de `E08`; se mantiene y se precisa que el mecanismo de captura/exportación es requisito de `E07` (`E07-REQ-103`..`E07-REQ-112`). `E07` consume `E05` (ya existente), `E09` (unidades), `E02` (viajes/ruta para el fixture) y `E01` (sesión y roles); no cambia `E05` ni `E02` salvo lecturas y ampliación aditiva de `devices`.
- **OQ y riesgo de aviso:** la decisión de a quién se avisa cuando un equipo deja de reportar (pendiente en la hoja de instalación) queda cerrada por este PRD: aviso en tablero para supervisor y dueño, escalamiento al segundo día consecutivo y acuse obligatorio del supervisor, sin canales externos (D-8). La definición operativa de la «tanda» para el umbral de Fase 2+ queda como pregunta no bloqueante.
- **UX y ruta web:** `E07` necesita su `EXPERIENCE.md` y la entrada `/dispositivos` para supervisor y dueño, además de la línea diaria y el aviso de escalamiento en el tablero; Sally debe producir el flujo antes de construir la web. El sistema UX ya fija paleta, proporción y modo día/noche.

## Chunky story slice map

| Historia | Resultado verificable de punta a punta | Recorridos |
|---|---|---|
| **E07-S1 — Alta por lote, vínculo y repuesto** | El supervisor da de alta por lote localizadores FMC130 MCIB0 escaneando IMEI e ICCID, con excepción manual marcada y auditada cuando haga falta, confirmando variante MCIB0 y coincidencia con la etiqueta; el sistema valida formato, duplicados y variante por fila, acepta filas válidas de forma parcial y rechaza las inválidas con motivo sin habilitar su instalación; registra firmware, estado de SIM y sus cambios con autor y hora; vincula equipos a unidades activas o los deja como refacción; reasigna entre unidades y reemplaza por repuesto con confirmación, cerrando el vínculo anterior con autor y hora y conservando intactos los puntos, viajes y procedencia histórica (AD-2, INV-1, INV-17). | `E07-UJ-1`, `E07-UJ-3` |
| **E07-S2 — Salud del dispositivo, verificación en sitio y evidencia** | Supervisor y dueño ven por localizador última conexión, último fix válido con antigüedad, voltaje e ignición, velocidad en km/h, firmware, SIM (ICCID y estado) y metadatos de instalación; la vista refresca cada 30–60 segundos al abrirla o mantenerla visible sin SSE nuevo, muestra el estado de reporte de la unidad desde `unit_reporting` de `E05` sin recalcular `KR-3.1` y marca «sin dato» cuando falta un valor; el supervisor verifica en sitio las cinco comprobaciones en orden contra Traccar/telemetría/`E05` —última conexión < 2 min, fix válido dentro del radio configurable al centro (100 km por defecto), voltaje 11,5–14,5 V o 23–28 V con motor apagado y encendido, cambio de ignición y punto en jornada con unidad correcta y hora UTC— con causa probable si falla; no firma sin los cinco pasos y dos fotos obligatorias de montaje y fusible; registra instaló/revisó con nombre y hora, exige revisor distinto el mismo día con revisión en pantalla de conexión, voltaje, ignición encendida/apagada y velocidad en km/h, registra defectos con su corrección y cuenta cada unidad corregida para la puerta; supervisor y dueño ven la evidencia, vendedor y administrador reciben rechazo. | `E07-UJ-2`, `E07-UJ-6` |
| **E07-S3 — Línea diaria de equipos sin reporte y escalamiento** | Al cierre de jornada configurable —20:00 en `America/Mexico_City` por defecto— el sistema genera la línea diaria de localizadores activos de unidades activas sin punto aceptado en las 24 h previas al cierre, incluidos los que nunca reportaron y excluidas las refacciones sin unidad; la línea aparece en el tablero para supervisor y dueño, dice explícitamente cuando está vacía y muestra unidad, IMEI, última conexión y antigüedad; se conserva por fecha y se consulta sin recalcular; si el mismo equipo aparece dos días consecutivos se marca escalado y aparece un aviso en el tablero de supervisor y dueño, sin SMS, correo ni push (D-8); el supervisor acusa con autor y hora y el dueño ve el escalamiento en solo lectura sin acuse obligatorio; si el equipo sigue sin reporte al día siguiente hay un nuevo escalamiento. | `E07-UJ-4` |
| **E07-S4 — Puerta Fase 1, semáforo y fixture de traza real para E08** | Supervisor y dueño consultan la puerta entre fases en solo lectura con las tres señales: unidades reportando en 24 h desde `unit_reporting` de `E05` contra el umbral de la fase (10 de 10 en Fase 1; ≥ 95 % de la tanda desde Fase 2), conteo y proporción de veredictos de continuidad de la tanda leídos de `E05` sin recalcular y proporción de unidades corregidas en la revisión del día contra ≤ 1 de 10; la puerta se muestra abierta solo con las tres en verde y no modifica umbrales ni datos de `E05`; en la puerta, con la puerta abierta o cerrada si hay viaje elegible, el supervisor exporta un fixture JSON versionado de un viaje cerrado con veredicto completo de una unidad con localizador —puntos del localizador, eventos de geocerca, versión de ruta vigente y metadatos, sin sobres crudos de Traccar— descargable para guardarlo en el repositorio, con viaje, autor, hora y huella registrados y estado pendiente/exportado visible; ese fixture es el entregable de `E07` que desbloquea el cierre de `E08-S1` y de `E08`. La captura no exige abrir el semáforo 10/10: basta una unidad FMC130 instalada y verificada y un viaje real cerrado, y el umbral 10 de 10 queda como compuerta operativa para abrir la puerta entre fases y escalar la flota. | `E07-UJ-5` |
| **E07-S5 — Registro automático de localizadores en Traccar** | Al aceptar una fila del alta por lote y crear el dispositivo activo en Geokontrol, el sistema asegura su registro en Traccar por IMEI (`uniqueId`) de forma idempotente vía API interna con token configurado, sin alta manual en el panel y sin abrir puertos nuevos; si Traccar no está disponible, el alta en Geokontrol no se revierte y la sincronización queda `pendiente` con reintento automático; una fila rechazada nunca se registra; supervisor y dueño ven el estado `registrado`, `pendiente` o `error` con intentos, hora y error trazados y sin duplicados por `uniqueId`; la baja en Geokontrol no borra el dispositivo en Traccar; aplica a los FMC130 restantes de Fase 1 y a los equipos futuros, incluido FMC003, sin cambiar la compuerta de captura FMC130/E08 ni el alcance de la Fase 1. | `E07-UJ-1` |
| **E07-S6 — Soporte de localizadores FMC003** | Historia en borrador (`refined: false`) que agrega FMC003-MCIB0 como segundo modelo soportado para vehículos candidatos después de la puerta Fase 1, sin bloqueo duro por fase y sin cambiar la cohorte Fase 1 (solo FMC130) ni la captura FMC130/E08: captura, confirmación y validación del modelo por fila con rechazo del desconocido y MCIB0 obligatorio; modelo visible en inventario y ficha; fotos obligatorias `montaje` + `conexion_obd` con firma inmutable y correcciones posteriores como revisión/defecto; verificación de cinco pasos con la misma lógica y causas por modelo; ignición por voltaje 12/24 V o RPM por OBD con advertencia de puerto OBD-II no conmutado y riesgo de desconexión; sin bloqueo de elegibilidad OBD-II; sin entradas/salidas, 1-Wire, impulsos, CAN ni datos OBD de odómetro/combustible. `OQ-E07-3` se prueba en humo real con el primer FMC003 (`attributes.power` en voltios, `softwareVersion` e ignición configurada) sin bloquear construir con datos sembrados. | `E07-UJ-1`, `E07-UJ-2`, `E07-UJ-6` |

Las preguntas `E07-OQ-01`..`E07-OQ-14` quedaron cerradas el 2026-12-17; sus respuestas ya están incorporadas en los requisitos y en las historias. `E07-S4` es la historia que entrega el fixture de la compuerta Fase 1 para `E08`; la captura real en campo se libera con una unidad FMC130 instalada y verificada y un viaje real cerrado con veredicto completo (delta v1.2.1, dueño 2026-12-25), sin exigir abrir el semáforo 10/10. `E07-S5` es la historia del delta v1.2.0 que registra automáticamente los localizadores en Traccar sin panel manual; la compuerta de captura FMC130/E08 y el alcance de la Fase 1 no cambian. `E07-S6` queda en borrador con los requisitos `E07-REQ-126`..`E07-REQ-143` y la ampliación de `E07-REQ-68` asignados, pendiente de refinamiento y de que arquitectura actualice contrato y diseño; no cambia el alcance construido de `E07-S1`..`E07-S5`.

### 100% REQ Coverage Matrix

| Requisito / Invariante | Historia dueña |
|---|---|
| `E07-REQ-01` — Vista Dispositivos | `E07-S1`, `E07-S2`, `E07-S3`, `E07-S4`, `E07-S5` |
| `E07-REQ-02` — Administración del supervisor | `E07-S1`, `E07-S2`, `E07-S3`, `E07-S4`, `E07-S5` |
| `E07-REQ-03` — Lectura del dueño | `E07-S1`, `E07-S2`, `E07-S3`, `E07-S4`, `E07-S5` |
| `E07-REQ-04` — Rechazo a vendedor | `E07-S1`, `E07-S2`, `E07-S3`, `E07-S4`, `E07-S5` |
| `E07-REQ-05` — Rechazo a administrador | `E07-S1`, `E07-S2`, `E07-S3`, `E07-S4`, `E07-S5` |
| `E07-REQ-06` — Solo lectura del dueño | `E07-S1`, `E07-S2`, `E07-S3`, `E07-S4`, `E07-S5` |
| `E07-REQ-07` — Aislamiento por empresa | `E07-S1`, `E07-S2`, `E07-S3`, `E07-S4`, `E07-S5` |
| `E07-REQ-08` — Inventario de localizadores | `E07-S1` |
| `E07-REQ-09` — Alta sin unidad | `E07-S1` |
| `E07-REQ-10` — Exclusión de refacción | `E07-S1`, `E07-S3` |
| `E07-REQ-11` — Sin duplicar ingesta | `E07-S2` |
| `E07-REQ-12` — Alta por lote | `E07-S1` |
| `E07-REQ-13` — Escaneo de IMEI | `E07-S1` |
| `E07-REQ-14` — Escaneo de ICCID | `E07-S1` |
| `E07-REQ-15` — Excepción manual marcada | `E07-S1` |
| `E07-REQ-16` — IMEI válido | `E07-S1` |
| `E07-REQ-17` — ICCID válido | `E07-S1` |
| `E07-REQ-18` — Variante MCIB0 obligatoria | `E07-S1` |
| `E07-REQ-19` — Rechazo de variante incorrecta | `E07-S1` |
| `E07-REQ-20` — Confirmación contra etiqueta | `E07-S1` |
| `E07-REQ-21` — Firmware registrado | `E07-S1` |
| `E07-REQ-22` — Cambio de firmware auditado | `E07-S1` |
| `E07-REQ-23` — Estado de SIM registrado | `E07-S1` |
| `E07-REQ-24` — Cambio de SIM auditado | `E07-S1` |
| `E07-REQ-25` — Resultado por fila | `E07-S1` |
| `E07-REQ-26` — Lote parcial | `E07-S1` |
| `E07-REQ-27` — Duplicado de IMEI rechazado | `E07-S1` |
| `E07-REQ-28` — Duplicado de ICCID rechazado | `E07-S1` |
| `E07-REQ-29` — Equipo ya activo en la misma unidad | `E07-S1` |
| `E07-REQ-30` — Sin instalación de rechazado | `E07-S1` |
| `E07-REQ-31` — Vincular equipo a unidad | `E07-S1` |
| `E07-REQ-32` — Vínculo vigente único | `E07-S1` |
| `E07-REQ-33` — Reasignación con confirmación | `E07-S1` |
| `E07-REQ-34` — Cierre del vínculo anterior | `E07-S1` |
| `E07-REQ-35` — Repuesto en la misma unidad | `E07-S1` |
| `E07-REQ-36` — Autor y hora del vínculo | `E07-S1` |
| `E07-REQ-37` — Historia de la unidad intacta | `E07-S1` |
| `E07-REQ-38` — Procedencia conservada | `E07-S1` |
| `E07-REQ-39` — Baja de vínculo o equipo | `E07-S1` |
| `E07-REQ-40` — Trazabilidad del reemplazo | `E07-S1` |
| `E07-REQ-41` — Vista de salud | `E07-S2` |
| `E07-REQ-42` — Última conexión | `E07-S2` |
| `E07-REQ-43` — Último fix válido | `E07-S2` |
| `E07-REQ-44` — Antigüedad de las marcas | `E07-S2` |
| `E07-REQ-45` — Voltaje y rango | `E07-S2` |
| `E07-REQ-46` — Voltaje sin dato | `E07-S2` |
| `E07-REQ-47` — Ignición actual | `E07-S2` |
| `E07-REQ-48` — Velocidad en km/h | `E07-S2` |
| `E07-REQ-49` — Firmware visible | `E07-S2` |
| `E07-REQ-50` — SIM visible | `E07-S2` |
| `E07-REQ-51` — Metadatos de instalación visibles | `E07-S2` |
| `E07-REQ-52` — Cadencia de refresco | `E07-S2` |
| `E07-REQ-53` — Estado de reporte de la unidad | `E07-S2` |
| `E07-REQ-54 (OKR-3)` — Medición de KR-3.1 | `E07-S2`, `E07-S4` |
| `E07-REQ-55` — Lectura sin escritura | `E07-S2` |
| `E07-REQ-56` — Sin saldo de SIM | `E07-S2` |
| `E07-REQ-57` — Iniciar verificación | `E07-S2` |
| `E07-REQ-58` — Cinco comprobaciones en orden | `E07-S2` |
| `E07-REQ-59` — Paso 1 última conexión | `E07-S2` |
| `E07-REQ-60` — Paso 2 fix y radio | `E07-S2` |
| `E07-REQ-61` — Radio configurable | `E07-S2` |
| `E07-REQ-62` — Paso 3 voltaje | `E07-S2` |
| `E07-REQ-63` — Paso 4 ignición | `E07-S2` |
| `E07-REQ-64` — Paso 5 punto vinculado | `E07-S2` |
| `E07-REQ-65` — Resultado por paso | `E07-S2` |
| `E07-REQ-66` — Diagnóstico de fallo | `E07-S2` |
| `E07-REQ-67` — Sin firma con fallo | `E07-S2` |
| `E07-REQ-68` — Evidencia fotográfica obligatoria | `E07-S2`, `E07-S6` |
| `E07-REQ-69` — Registro de fotografías | `E07-S2` |
| `E07-REQ-70` — Visibilidad de evidencia | `E07-S2` |
| `E07-REQ-71` — Rechazo de evidencia a otros roles | `E07-S2` |
| `E07-REQ-72` — Instalador registrado | `E07-S2` |
| `E07-REQ-73` — Revisor registrado | `E07-S2` |
| `E07-REQ-74` — Segunda persona | `E07-S2` |
| `E07-REQ-75` — Revisión en pantalla | `E07-S2` |
| `E07-REQ-76` — Defecto de revisión | `E07-S2` |
| `E07-REQ-77` — Defecto sin corregir | `E07-S2` |
| `E07-REQ-78` — Defecto para puerta | `E07-S2`, `E07-S4` |
| `E07-REQ-79` — Generación al cierre | `E07-S3` |
| `E07-REQ-80` — Cierre configurable | `E07-S3` |
| `E07-REQ-81` — Ventana de 24 horas | `E07-S3` |
| `E07-REQ-82` — Nunca reportado | `E07-S3` |
| `E07-REQ-83` — Línea diaria visible | `E07-S3` |
| `E07-REQ-84` — Línea vacía explícita | `E07-S3` |
| `E07-REQ-85` — Detalle de la línea | `E07-S3` |
| `E07-REQ-86` — Snapshot diario | `E07-S3` |
| `E07-REQ-87` — Consulta histórica | `E07-S3` |
| `E07-REQ-88` — Escalamiento al segundo día | `E07-S3` |
| `E07-REQ-89` — Aviso en tablero | `E07-S3` |
| `E07-REQ-90` — Aviso solo tablero | `E07-S3` |
| `E07-REQ-91` — Acuse del supervisor | `E07-S3` |
| `E07-REQ-92` — Acuse obligatorio del supervisor | `E07-S3` |
| `E07-REQ-93` — Dueño sin acuse | `E07-S3` |
| `E07-REQ-94` — Reincidencia | `E07-S3` |
| `E07-REQ-95 (OKR-3)` — Línea diaria como vigilancia | `E07-S3` |
| `E07-REQ-96` — Semáforo Fase 1 | `E07-S4` |
| `E07-REQ-97 (OKR-3)` — Señal unidades reportando | `E07-S4` |
| `E07-REQ-98` — Umbral por fase | `E07-S4` |
| `E07-REQ-99` — Señal de continuidad | `E07-S4` |
| `E07-REQ-100` — Señal de defectos | `E07-S4` |
| `E07-REQ-101` — Apertura de la puerta | `E07-S4` |
| `E07-REQ-102` — Semáforo de solo lectura | `E07-S4` |
| `E07-REQ-103` — Exportar fixture | `E07-S4` |
| `E07-REQ-104` — Traza elegible | `E07-S4` |
| `E07-REQ-105` — Contenido del fixture | `E07-S4` |
| `E07-REQ-106` — Formato versionado | `E07-S4` |
| `E07-REQ-107` — Destino del fixture | `E07-S4` |
| `E07-REQ-108` — Lectura sin cambios | `E07-S4` |
| `E07-REQ-109` — Registro de exportación | `E07-S4` |
| `E07-REQ-110` — Entrega a E08 | `E07-S4` |
| `E07-REQ-111` — Estado de compuerta E08 | `E07-S4` |
| `E07-REQ-112` — Fixture sin sobres crudos | `E07-S4` |
| `E07-REQ-113` — Registro automático en Traccar | `E07-S5` |
| `E07-REQ-114` — Registro idempotente | `E07-S5` |
| `E07-REQ-115` — API interna con token | `E07-S5` |
| `E07-REQ-116` — Sin panel manual | `E07-S5` |
| `E07-REQ-117` — Sin puertos nuevos | `E07-S5` |
| `E07-REQ-118` — Alta no revertida | `E07-S5` |
| `E07-REQ-119` — Pendiente y reintento | `E07-S5` |
| `E07-REQ-120` — Fila rechazada excluida | `E07-S5` |
| `E07-REQ-121` — Estado de sincronización visible | `E07-S5` |
| `E07-REQ-122` — Trazabilidad de sincronización | `E07-S5` |
| `E07-REQ-123` — Sin duplicados en Traccar | `E07-S5` |
| `E07-REQ-124` — Baja sin borrado en Traccar | `E07-S5` |
| `E07-REQ-125` — Alcance de equipos | `E07-S5` |
| `E07-REQ-126` — Captura de modelo por fila | `E07-S6` |
| `E07-REQ-127` — Validación de modelo | `E07-S6` |
| `E07-REQ-128` — Rechazo de modelo desconocido | `E07-S6` |
| `E07-REQ-129` — Variante MCIB0 para ambos modelos | `E07-S6` |
| `E07-REQ-130` — Sin bloqueo duro por fase | `E07-S6` |
| `E07-REQ-131` — Modelo visible | `E07-S6` |
| `E07-REQ-132` — Evidencia FMC130 | `E07-S6` |
| `E07-REQ-133` — Evidencia FMC003 | `E07-S6` |
| `E07-REQ-134` — Dos fotos obligatorias por modelo | `E07-S6` |
| `E07-REQ-135` — Firma inmutable y corrección posterior | `E07-S6` |
| `E07-REQ-136` — Cinco pasos para ambos modelos | `E07-S6` |
| `E07-REQ-137` — Guía de causas por modelo | `E07-S6` |
| `E07-REQ-138` — Ignición FMC003 | `E07-S6` |
| `E07-REQ-139` — Advertencia de puerto OBD | `E07-S6` |
| `E07-REQ-140` — Sin bloqueo de elegibilidad OBD-II | `E07-S6` |
| `E07-REQ-141` — Bloqueo por voltaje e ignición | `E07-S6` |
| `E07-REQ-142` — Límites de periféricos FMC003 | `E07-S6` |
| `E07-REQ-143` — OBD de odómetro y combustible fuera de alcance | `E07-S6` |
| `INV-1` — Fuente declarada | `E07-S1` |
| `INV-2` — Hora por fuente | `E07-S2` |
| `INV-15` — Aislamiento por empresa | `E07-S1`, `E07-S2`, `E07-S3`, `E07-S4`, `E07-S5` |
| `INV-17` — Punto de telemetría inmutable | `E07-S1`, `E07-S2`, `E07-S4` |
| `KR-3.1` — medición (OKR-3) | `E07-S2`, `E07-S3`, `E07-S4` |
| `KR-3.2` — soporte por salud del localizador (OKR-3) | `E07-S2`, `E07-S3` |

Cobertura: 143/143 requisitos, 3/3 mediciones `OKR-3` y 4/4 invariantes vinculantes con historia dueña. `E07-S6` queda en borrador con 19 requisitos asignados (`E07-REQ-126`..`E07-REQ-143` nuevos y `E07-REQ-68` ampliado a evidencia por modelo), pendiente de refinamiento (`refined: false`).

## Open questions

Las catorce preguntas de producto quedaron cerradas con el dueño el 2026-12-17. El delta v1.2.0 del 2026-12-24 incorpora el registro automático en Traccar, el delta v1.2.1 del 2026-12-25 fija el alcance de la captura del fixture con una sola unidad FMC130 verificada y un viaje real cerrado, y el delta v1.3.0 del 2026-12-25 suma el segundo modelo FMC003-MCIB0 sin abrir preguntas de producto nuevas. No quedan preguntas de producto abiertas que bloqueen esta épica.

| ID | Decisión cerrada (dueño, 2026-12-17) |
|---|---|
| `E07-OQ-01` | **Salud del localizador:** se muestran última conexión, último fix válido, voltaje e ignición, velocidad en km/h, firmware, SIM (ICCID y estado registrado por el supervisor) y metadatos de instalación. No se muestra saldo ni recarga olvidada de la SIM en esta versión. |
| `E07-OQ-02` | **Cadencia de salud:** la vista consulta al abrir y refresca cada 30–60 segundos mientras la pestaña está visible, sin crear un flujo SSE nuevo. |
| `E07-OQ-03` | **Captura, modelo y variante:** IMEI e ICCID se escanean; la captura manual solo se acepta con confirmación explícita y marca de excepción auditada; el modelo (`FMC130` o `FMC003`) y la variante MCIB0 se confirman y validan por fila; un modelo desconocido o un equipo no MCIB0 se rechaza y no se instala. |
| `E07-OQ-04` | **Duplicados y repuesto:** el lote es parcial y reporta resultado por fila; IMEI o ICCID duplicados se rechazan; un equipo ya activo en la misma unidad no duplica; reasignar de otra unidad exige confirmación, cierra el vínculo anterior con autor y hora y conserva la historia de ambas unidades (AD-2); el reemplazo por repuesto cierra el vínculo anterior y activa el nuevo. |
| `E07-OQ-05` | **«Sin reporte»:** localizador activo de unidad activa sin ningún punto aceptado en las 24 horas móviles previas al cierre; un equipo nunca reportado también aparece; la refacción sin unidad activa queda fuera de la línea y del conteo de `KR-3.1`. |
| `E07-OQ-06` | **Cierre de jornada:** 20:00 en `America/Mexico_City` por defecto, configurable por empresa. |
| `E07-OQ-07` | **Escalamiento:** al segundo día consecutivo con el mismo equipo sin reporte, la línea se marca escalada y se muestra aviso en el tablero del supervisor y del dueño en sesión abierta; el supervisor debe marcar como atendido guardando autor y hora; el dueño ve en solo lectura y su acuse no es obligatorio; sin SMS, correo ni push (D-8); si persiste al día siguiente hay nuevo escalamiento. |
| `E07-OQ-08` | **Evidencia de instalación:** dos fotografías obligatorias según el modelo —`montaje` y `fusible` en FMC130; `montaje` y `conexion_obd` en FMC003—, firma inmutable con correcciones posteriores como revisión o defecto, más instaló y revisó con nombre y hora; el supervisor captura y el dueño y el supervisor las ven en solo lectura; vendedor y administrador no acceden. |
| `E07-OQ-09` | **Roles:** el supervisor administra dispositivos, vínculos, verificación, evidencia, acuse y exportación; el dueño lee Dispositivos, verificación, línea diaria y puerta Fase 1 en solo lectura; vendedor y administrador no acceden. |
| `E07-OQ-10` | **Puerta Fase 1:** `E07` muestra al supervisor y al dueño el semáforo de las tres señales de la hoja y si la puerta está abierta; no modifica umbrales, parámetros ni datos de `E05`. |
| `E07-OQ-11` | **Verificación en sitio:** última conexión, fix válido y radio, voltaje apagado/encendido, cambio de ignición y punto vinculado con hora UTC se evalúan con la misma lógica para FMC130 y FMC003, con causas probables según el modelo; en FMC003 la ignición es por voltaje 12/24 V o RPM por OBD y se advierte que el puerto OBD-II no es conmutado y el conector puede desconectarse; no se firma hasta cumplir los cinco pasos y las dos fotografías del modelo. |
| `E07-OQ-12` | **«Dentro de la ciudad»:** fix válido dentro de un radio configurable alrededor del centro de distribución, con 100 km por defecto; no se crea una geocerca de ciudad. |
| `E07-OQ-13` | **Captura del fixture:** el supervisor exporta desde la puerta Fase 1 un archivo JSON versionado con puntos del localizador, eventos de geocerca, versión de ruta vigente y metadatos del viaje, para guardarlo como fixture en el repositorio; se registra viaje, autor, hora y huella; no incluye sobres crudos de Traccar. |
| `E07-OQ-14` | **Traza completa para `E08`:** se exige un viaje cerrado con veredicto completo; ese fixture es el entregable de `E07` que desbloquea el cierre de `E08-S1` y de `E08`. |

**Preguntas no bloqueantes y compuertas pendientes (no son preguntas de producto abiertas):**

- **Definición operativa de la «tanda» para Fase 2+** — dueño/Sofía; se necesita antes de aplicar el umbral de ≥ 95 % de la tanda al abrir la Fase 2, no para construir la Fase 1. En Fase 1 el umbral es 10 de 10.
- **Reconciliación de la línea diaria con puntos atrasados** — dueño/arquitecto; la fotografía del día se conserva y un punto atrasado posterior no la reescribe; confirmar si se requiere una corrección explícita de la línea cuando el búfer de Traccar entregue un punto con hora anterior al cierre. No bloquea construir la línea con corte fijo.
- **Diseño técnico y contrato de `E07`** — arquitecto; debe fijar tablas/columnas aditivas de `devices`, almacenamiento de fotos, fuente exacta del último voltaje (último reporte de Traccar o captura en sitio), endpoints, migración reversible, formato y ruta del fixture y permisos de API; se necesita antes de construir. `E07` no agrega ingesta ni búfer y no cambia `E05` ni `E02` salvo lo que el contrato exija.
- **Diseño técnico y contrato del delta v1.2.0 (Traccar)** — arquitecto; debe fijar la URL y el token interno de Traccar, el cliente compartido con `E05`, el esquema de reintentos, la persistencia y exposición del estado de sincronización (`registrado`, `pendiente`, `error`) y los cambios de contrato/UX para `E07-S5`; se necesita antes de refinar y construir `E07-S5`.
- **Diseño técnico y contrato de `E07-S6` (FMC003)** — arquitecto; debe fijar la columna/DTO de modelo en `devices`, los valores `FMC130`/`FMC003`, la validación y motivo de rechazo en alta, el tipo de foto `conexion_obd` y su visibilidad, la configuración de ignición FMC003 por voltaje 12/24 V o RPM OBD, la advertencia de puerto OBD-II no conmutado, la guía de causas por modelo y el nombre exacto del dispositivo en Traccar si incluye modelo; se necesita antes de refinar `E07-S6`. No agrega requisito/lista de elegibilidad OBD-II ni cambia la regla de cinco pasos.
- **Prueba de humo real de `OQ-E07-3` con el primer FMC003** — operación/arquitecto; al recibir el primer equipo se confirman `attributes.power` en voltios, `softwareVersion` e ignición configurada; no bloquea construir `E07-S6` con datos sembrados. El dispositivo FMC003 no entra en la cohorte Fase 1 ni en la captura FMC130/E08.
- **Diseño UX de `/dispositivos` y del tablero** — Sally/UX; se necesita `EXPERIENCE.md` de épica y la línea diaria/escalamiento en el tablero antes de construir la web; el sistema UX ya fija paleta, proporción y modo día/noche.
- **Captura real del fixture en la puerta Fase 1** — operación/`E07`; liberada con una sola unidad FMC130 instalada y verificada y un viaje real cerrado con veredicto completo (decisión del dueño del 2026-12-25). El umbral 10 de 10 de la puerta Fase 1 es solo la compuerta operativa para abrir la puerta entre fases y escalar la flota; no bloquea la liberación del software ni el cierre de `E07-S4`/`E08-S1`, y la exportación se permite con la puerta cerrada si hay viaje elegible. Hoy falta la unidad instalada y el viaje real; sin esa captura, `E07-S4` puede construirse y probarse con datos sembrados, pero `E08-S1` no pasa a `done` y `E08` no se cierra.
- **Sincronización del PRD padre y de la espina** — Sofía/arquitecto; se necesita al abrir el refinamiento de historias, con los deltas de [Changes to the parent](#changes-to-the-parent).
