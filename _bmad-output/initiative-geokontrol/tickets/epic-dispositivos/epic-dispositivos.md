---
type: epic
title: "E07: Dispositivos"
parent: initiative-geokontrol
covers: [CAP-7]
okrs: [OKR-3]
invariants: [INV-1, INV-2, INV-15, INV-17]
sources:
  - "_bmad-output/initiative-geokontrol/initiative-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md"
companions:
  - "_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/prd-epic-dispositivos/prd-epic-dispositivos.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/arch-epic-dispositivos.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/ux-epic-dispositivos.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/architecture-geokontrol/decisiones-tecnicas.md"
  - "_bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md"
after: []
refined: true
risk: high
status: done
---

# E07: Dispositivos

## Description

Lo usan el supervisor (con apoyo en sitio al instalar) y el dueño en solo lectura: gestiona el alta por lote de localizadores Teltonika FMC130 o FMC003, ambos variante MCIB0, escaneando IMEI e ICCID de SIM, confirmando modelo y variante por fila con excepción manual marcada y auditada cuando haga falta (D-1, D-7), registra automáticamente el dispositivo activo en Traccar por IMEI (`uniqueId`) de forma idempotente vía API interna con token, sin panel manual ni puertos nuevos, y con sincronización pendiente reintentable si Traccar no está disponible (delta v1.2.0, 2026-12-24), los vincula o reasigna a unidades sin partir la historia operativa de la unidad (AD-2), muestra el modelo y la salud del dispositivo y la verificación en sitio de cinco pasos con evidencia fotográfica obligatoria por modelo (última conexión, fix válido, voltaje, cambio de ignición, velocidad en km/h), genera la línea diaria de equipos sin reporte en tablero con escalamiento al dueño y acuse del supervisor tras dos días consecutivos (D-8), y en la puerta Fase 1 muestra el semáforo de apertura y exporta el fixture de traza real que desbloquea el cierre de `E08`. FMC003-MCIB0 se admite para vehículos candidatos después de la puerta Fase 1, sin bloqueo duro por fase; la Fase 1 y la captura de la traza real siguen con FMC130 (delta v1.3.0, 2026-12-25).

**Guardado para esta épica:** modelo `FMC130` o `FMC003` visible en inventario y ficha para supervisor y dueño; salud con última conexión, último fix válido, voltaje e ignición, velocidad en km/h, firmware, SIM (ICCID y estado) y metadatos de instalación, con refresco de 30–60 s al abrir la vista; sin saldo ni recarga de SIM; línea diaria de 24 h móviles al cierre de jornada configurable (20:00 `America/Mexico_City` por defecto); escalamiento al segundo día consecutivo con aviso en tablero para supervisor y dueño, acuse obligatorio del supervisor con autor y hora y dueño en solo lectura; evidencia obligatoria `montaje` + `fusible` en FMC130 y `montaje` + `conexion_obd` en FMC003, con firma inmutable y correcciones posteriores como revisión/defecto, visible para supervisor y dueño; verificación de cinco pasos con la misma lógica y causas por modelo, con voltaje y firmware capturados o leídos y guardados por `E07`; ignición FMC003 por voltaje 12/24 V o RPM por OBD con advertencia de puerto OBD-II no conmutado y riesgo de desconexión; sin bloqueo de elegibilidad OBD-II ni uso de I/O, 1-Wire, impulsos, CAN u odómetro/combustible OBD; radio de ciudad configurable de 100 km por defecto; fixture JSON versionado de un viaje cerrado completo para `E08`.

## Outcome

El supervisor da de alta cada localizador vinculado a su unidad, verifica su instalación en sitio con evidencia, vigila su salud y detecta al cierre diario cualquier equipo sin reporte; el dueño lo consulta en solo lectura y la puerta Fase 1 queda medida y con traza real exportada para `E08` (CAP-7, OKR-3 / KR-3.1 y soporte de KR-3.2).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
|---|---|---|---|---|---|---|---|
| OKR-3 / KR-3.1 | Unidades con mecanismo de localización reportando | 0 % | 80 % | 95 % | 100 % | Estado diario del dispositivo (puerta Fase 1: 10 de 10; Fase 2+: ≥ 95 %) | `E07-S2`, `E07-S3`, `E07-S4` |
| OKR-3 / KR-3.2 | Noches con la unidad registrada en el corralón a la hora esperada (soporte por salud del localizador) | Desconocido | 90 % | 98 % | 100 % | Cruce diario de la geocerca del corralón | `E07-S2`, `E07-S3` |

## Invariants

- **INV-1 — Fuente declarada:** El sistema shall registrar en cada punto de telemetría la fuente que lo produjo.
- **INV-2 — Hora por fuente:** El sistema shall fechar cada punto con la hora del localizador o, si no lo hay, con la del teléfono corregida contra el servidor.
- **INV-15 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de una sola empresa.
- **INV-17 — Punto de telemetría inmutable:** El sistema shall no permitir editar ni borrar un punto de telemetría ya almacenado.

## Requirements

### Acceso, alcance e inventario

- **E07-REQ-01 — Vista Dispositivos:** El sistema shall ofrecer la sección Dispositivos al rol `supervisor`.
- **E07-REQ-02 — Administración del supervisor:** El sistema shall permitir al supervisor administrar localizadores, vínculos, verificación y evidencia.
- **E07-REQ-03 — Lectura del dueño:** El sistema shall permitir al dueño consultar Dispositivos, verificación, línea diaria y puerta Fase 1 en solo lectura.
- **E07-REQ-04 — Rechazo a vendedor:** IF un Usuario con rol `vendedor` solicita Dispositivos o sus API, THEN el sistema shall rechazar la consulta.
- **E07-REQ-05 — Rechazo a administrador:** IF un Usuario con rol `administrador` solicita Dispositivos o sus API, THEN el sistema shall rechazar la consulta.
- **E07-REQ-06 — Solo lectura del dueño:** El sistema shall no ofrecer al dueño acciones de alta, edición, reasignación, verificación, acuse ni exportación.
- **E07-REQ-07 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de la empresa desplegada ([INV-15](../../prd-geokontrol/prd-geokontrol.md#invariants)).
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
- **E07-REQ-37 — Historia de la unidad intacta:** El sistema shall no crear, dividir, editar ni borrar puntos, viajes o vínculos históricos al cambiar el localizador ([AD-2](../../arch-spine-geokontrol/arch-spine-geokontrol.md#ad-2--la-unidad-es-el-sujeto-del-dato-operativo), [INV-17](../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E07-REQ-38 — Procedencia conservada:** El sistema shall conservar el localizador de procedencia en cada punto de telemetría ya guardado ([INV-1](../../prd-geokontrol/prd-geokontrol.md#invariants)).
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
- **E07-REQ-55 — Lectura sin escritura:** El sistema shall leer la salud sin modificar puntos de telemetría, proyecciones ni estados de `E05` ([INV-17](../../prd-geokontrol/prd-geokontrol.md#invariants)).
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
- **E07-REQ-90 — Aviso solo tablero:** El sistema shall no enviar avisos de `E07` por SMS, correo ni push ([D-8](../../../architecture-geokontrol/decisiones-tecnicas.md)).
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
- **E07-REQ-103 — Exportar fixture:** El sistema shall ofrecer al supervisor una acción de exportación de traza real en la puerta Fase 1.
- **E07-REQ-104 — Traza elegible:** El sistema shall exigir un viaje cerrado con veredicto completo para exportar la traza real.
- **E07-REQ-105 — Contenido del fixture:** El sistema shall incluir en el fixture puntos del localizador, eventos de geocerca, versión de ruta vigente y metadatos del viaje.
- **E07-REQ-106 — Formato versionado:** El sistema shall generar el fixture como archivo JSON con versión de esquema.
- **E07-REQ-107 — Destino del fixture:** El sistema shall entregar el fixture como archivo descargable para guardarlo en el repositorio.
- **E07-REQ-108 — Lectura sin cambios:** El sistema shall exportar el fixture sin modificar telemetría, ruta planeada ni veredicto ([INV-10](../../prd-geokontrol/prd-geokontrol.md#invariants), [INV-17](../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E07-REQ-109 — Registro de exportación:** WHEN el supervisor exporta el fixture, el sistema shall guardar viaje, autor, hora y huella del archivo.
- **E07-REQ-110 — Entrega a E08:** El sistema shall identificar el fixture exportado como entregable de la compuerta Fase 1 que desbloquea el cierre de `E08`.
- **E07-REQ-111 — Estado de compuerta E08:** El sistema shall mostrar si la captura de la traza real está pendiente o exportada en la puerta Fase 1.
- **E07-REQ-112 — Fixture sin sobres crudos:** El sistema shall no incluir sobres crudos de Traccar en el fixture de `E08`.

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

## Done when

- El supervisor da de alta un lote de localizadores FMC130 MCIB0 escaneando IMEI e ICCID, confirma variante MCIB0 y etiqueta, ve resultado por fila con lote parcial, los vincula a unidades y comprueba en pantalla salud y verificación en sitio de cinco pasos con fotos de montaje y fusible y revisión del día por segunda persona.
- Al aceptar una fila del alta por lote y crear el dispositivo activo, el sistema lo registra en Traccar por IMEI (`uniqueId`) de forma idempotente vía API interna con token configurado, sin alta manual en el panel y sin abrir puertos nuevos; si Traccar no está disponible, el alta en Geokontrol no se revierte y la sincronización queda pendiente con reintento automático; una fila rechazada nunca se registra en Traccar; supervisor y dueño ven el estado `registrado`, `pendiente` o `error` con intentos, hora y error trazados y sin duplicados; la baja en Geokontrol no borra el dispositivo en Traccar; aplica a los FMC130 restantes de Fase 1 y a los equipos futuros, incluido FMC003, sin cambiar la compuerta de captura FMC130/E08 ni el alcance de la Fase 1.
- Cambiar un localizador por repuesto reasigna la procedencia sin dividir ni alterar el historial de puntos ni viajes de la unidad (AD-2), guardando autor y hora del vínculo anterior y del nuevo.
- La línea diaria de equipos sin reporte aparece en el tablero al cierre de jornada configurable (20:00 `America/Mexico_City` por defecto) incluso cuando está vacía, mide 24 h móviles, señala los equipos con dos días consecutivos sin reporte y escala con aviso en tablero para supervisor y dueño, con acuse obligatorio del supervisor y sin canales externos (D-8).
- El dueño lee Dispositivos, verificación, línea diaria y puerta Fase 1 en solo lectura; vendedor y administrador no acceden; el supervisor opera y acusa.
- La puerta Fase 1 muestra las tres señales de la hoja y el supervisor exporta el fixture JSON versionado de una traza real de viaje cerrado completo —puntos del localizador, geocercas, versión de ruta vigente y metadatos— que desbloquea el cierre de `E08-S1` y de `E08`.
- El soporte de FMC003-MCIB0 quedó refinado, construido, revisado y cerrado en la historia `E07-S6` (`done`, commits `cfbd5f6`/`1a5ed66`/`040f785`) con los requisitos `E07-REQ-126`..`E07-REQ-143` y la ampliación de `E07-REQ-68` asignados: modelo confirmado y validado por fila, modelo visible, fotos por modelo, verificación de cinco pasos con causas por modelo, ignición FMC003 por voltaje o RPM con advertencia OBD, sin elegibilidad OBD-II como bloqueo y sin I/O, 1-Wire, impulsos, CAN ni odómetro/combustible OBD. `OQ-E07-3` se prueba en humo real con el primer FMC003 físico (`attributes.power` en voltios, `softwareVersion` e ignición configurada), sin bloquear construir con datos sembrados y registrado como diferido en `deferred-work.md`; no cambia la compuerta FMC130/E08 ni el alcance construido de `E07-S1`..`E07-S6`.

## Boundaries

- Non-goal: Usar en FMC003 entradas/salidas, 1-Wire, impulsos, adaptador CAN o datos OBD de odómetro y combustible; exigir lista o requisito de elegibilidad OBD-II como bloqueo de producto; incluir FMC003 en la cohorte operativa de Fase 1 o en la captura FMC130/E08.
- Non-goal: Sin canales externos de alerta (SMS, correo o push) para equipos sin reporte (D-8).
- Non-goal: No duplica la ingesta ni el búfer de Traccar (consume el contenedor y normalizador establecidos en `epic-seguimiento-en-vivo`).
- Touch point: Puente de protocolo (Traccar) — lectura de estado/última conexión, verificación de puntos ingresados por `epic-seguimiento-en-vivo` y registro automático del localizador activo por IMEI (`uniqueId`) vía API interna con token configurado, por la red interna existente y sin abrir puertos nuevos ni exponer el panel (AD-40); el alta en Geokontrol no se revierte si Traccar no está disponible y la sincronización queda pendiente con reintento.

## References

- [parent — _bmad-output/initiative-geokontrol/initiative-geokontrol.md, section Capabilities]
- [prd — _bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md, section Epic map (E07)]
- [prd-epic — _bmad-output/initiative-geokontrol/tickets/epic-dispositivos/prd-epic-dispositivos/prd-epic-dispositivos.md, v1.3.0, 143 requisitos]
- [checklist — _bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md, section Verificación en el sitio y Línea diaria]
- [decisions — _bmad-output/architecture-geokontrol/decisiones-tecnicas.md, section Lo que decidiste en la conversación (D-1, D-4, D-7, D-8)]

## Notes

- Decision: 2026-12-05 — Umbrales de puerta Fase 1 (10 de 10 unidades, ≤ 1 de 10 defectos), aviso solo en tablero (D-8) y línea diaria con escalamiento al segundo día confirmados por el dueño en `hoja-de-instalacion.md`.
- Decision: 2026-12-17 — Desglose de historias en borrador adoptado verbatim del mapa de 4 historias del PRD de épica (`E07-S1` Alta por lote, vínculo y repuesto; `E07-S2` Salud del dispositivo, verificación en sitio y evidencia; `E07-S3` Línea diaria de equipos sin reporte y escalamiento; `E07-S4` Puerta Fase 1, semáforo y fixture de traza real para E08) con la matriz 100 % de requisitos del PRD, incluida la cobertura compartida de `E07-REQ-01..07` en las cuatro historias, `E07-REQ-10` en S1/S3, `E07-REQ-54` en S2/S4 y `E07-REQ-78` en S2/S4. Orden y dependencias: S1 tras `epic-seguimiento-en-vivo`; S2 tras S1; S3 tras S2; S4 tras S3 por la línea ordenada de módulo API/core/web y compartir tablas/contrato; la captura real del fixture de S4 es compuerta operativa de `E08-S1`/`E08` (`hitl: true`). Riesgo confirmado `high` en las cuatro historias y en la épica; las cuatro historias quedan `refined: true` y listas según sus dependencias tras la aprobación del dueño del 2026-12-17; `OQ-E07-1` (snapshot sin corrección por puntos atrasados), `OQ-E07-2` (tanda Fase 2+ sin definir, señal en rojo con motivo) y `OQ-E07-3` (atributos de Traccar a confirmar en prueba de humo) quedan como supuestos o preguntas abiertas no bloqueantes en S3, S4 y S2 respectivamente.
- Decision: 2026-12-17 — Aprobadas por el dueño las cuatro decisiones del corte de E07: (1) `risk: high` en las cuatro historias y en la épica; (2) la opción `fase_2_plus` queda deshabilitada en la pantalla de administración con nota visible hasta cerrar `OQ-E07-2`, mientras el backend conserva la señal en rojo con motivo; (3) cobertura compartida de la matriz del PRD (`E07-REQ-01..07`, `E07-REQ-10`, `E07-REQ-54`, `E07-REQ-78`) aceptada tal cual sin mover ids; (4) captura real de S4 confirmada como paso humano (`hitl: true`) y entregable operativo que desbloquea `E08-S1` y `E08`, con la historia construible y probable con datos sembrados. Las cuatro historias quedan `refined: true` y listas según sus dependencias; la alineación breve de UX pendiente (notas obsoletas de Sally y etiquetas de mockups) queda registrada en `deferred-work.md`.
- Decision: 2026-12-25 — Decisión del dueño: se agrega el modelo Teltonika FMC003-MCIB0 como segundo modelo soportado de localizadores para vehículos candidatos. La Fase 1 y la captura de la traza real de `E07-S4`/`E08-S1` se mantienen con FMC130 (una unidad FMC130 instalada y verificada + viaje real cerrado completo); la cohorte operativa de Fase 1 sigue siendo solo FMC130 y FMC003 se habilita para vehículos candidatos después de la puerta Fase 1; el sistema aceptará ambos modelos sin bloqueo duro por fase. Adoptado el delta v1.3.0 de `prd-epic-dispositivos` con `E07-REQ-126`..`E07-REQ-143` y la ampliación de `E07-REQ-68` (captura y validación de modelo por fila con rechazo del desconocido, MCIB0 obligatorio para ambos, sin bloqueo por fase, modelo visible en inventario y ficha, fotos `montaje` + `fusible` en FMC130 y `montaje` + `conexion_obd` en FMC003 con firma inmutable y correcciones como revisión/defecto, verificación de cinco pasos con misma lógica y causas por modelo, ignición FMC003 por voltaje 12/24 V o RPM por OBD con advertencia de puerto OBD-II no conmutado y riesgo de desconexión, sin requisito/lista de elegibilidad OBD-II como bloqueo, sin I/O, 1-Wire, impulsos, CAN ni datos OBD de odómetro/combustible). `OQ-E07-3` se prueba en humo real con el primer FMC003 al recibirlo (`attributes.power` en voltios, `softwareVersion` e ignición configurada) y no bloquea construir con datos sembrados. El registro automático en Traccar de `E07-S5` aplica a ambos modelos. `E07-S6` «Soporte de localizadores FMC003» (entrada 7.6) queda en borrador con requisitos asignados y `refined: false`; no cambia la compuerta FMC130/E08 ni el alcance ya construido de `E07-S1`..`E07-S5`.
- Decision: 2026-12-24 — Adoptado el delta v1.2.0 de `prd-epic-dispositivos` por decisión del dueño: el alta de un localizador registra automáticamente el equipo en Traccar; no se acepta el alta manual en el panel como paso operativo. Se suman 13 requisitos `E07-REQ-113`..`E07-REQ-125` (registro idempotente por `uniqueId` al aceptar la fila y crear el dispositivo activo; API interna de Traccar con token configurado sin panel manual ni puertos nuevos; alta no revertida con sincronización pendiente y reintento si Traccar no está disponible; fila rechazada nunca registrada; estado `registrado`/`pendiente`/`error` con trazabilidad e intentos y sin duplicados; baja en Geokontrol sin borrar en Traccar; alcance a los FMC130 restantes de Fase 1 y a equipos futuros incluido FMC003). El mapa de corte suma la historia `E07-S5` «Registro automático de localizadores en Traccar» después de 7.4 (`after: [4]`) y renumera la historia planificada de FMC003 como `E07-S6`. No cambia la compuerta de captura FMC130/E08 ni el alcance de la Fase 1. El contrato, el diseño técnico y la UX del delta (URL/token interno, reintentos y persistencia/exposición del estado) quedan pendientes antes de refinar y construir `E07-S5`.
- Decision: 2026-12-17 — Adoptado `prd-epic-dispositivos` v1.0.0 (final) en un solo pase: 112 requisitos `E07-REQ-01`..`E07-REQ-112`, cuatro historias propuestas (`E07-S1`..`E07-S4`) y catorce decisiones de producto cerradas (`E07-OQ-01`..`E07-OQ-14`). Quedan cerradas las preguntas de salud y cadencia (última conexión, último fix válido, voltaje e ignición, velocidad km/h, firmware, SIM ICCID/estado y metadatos de instalación; refresco 30–60 s al abrir la vista; sin saldo ni recarga), alta por lote (escaneo con excepción manual marcada, MCIB0 obligatorio, lote parcial, duplicados y reasignación confirmada por repuesto sin partir historia AD-2), línea diaria (24 h móviles al cierre configurable 20:00 `America/Mexico_City`, vacía explícita, escalamiento al segundo día con aviso en tablero para supervisor y dueño, acuse obligatorio del supervisor y dueño en solo lectura, sin canales externos D-8), evidencia obligatoria de montaje y fusible visible para supervisor y dueño, roles (supervisor administra; dueño lee; vendedor y administrador rechazados), verificación en sitio automática con voltaje y firmware guardados por `E07`, radio de ciudad configurable de 100 km por defecto, puerta Fase 1 con semáforo para supervisor y dueño, y fixture JSON versionado de un viaje cerrado completo exportado desde E07 para desbloquear `E08-S1` y `E08`. No quedan preguntas de producto abiertas; las compuertas no bloqueantes y deltas al padre están en la sección `Open questions` y `Changes to the parent` del PRD de épica.
- Decision: 2026-12-27 - Épica E07 cerrada en `done` por el dueño con retrospectiva `accepted-with-open-items` (`criteria: declared`, `epic-dispositivos-retrospective.md`), todos los tickets `7.1`..`7.6` en `done`, `tickets.py trace` limpio `143/143` y captura real del fixture `packages/analysis/test/fixtures/e07/traza-real-V1-v1.json` verificada contra `device_fixture_exports` y suite condicional E08 en verde. Acciones documentales aplicadas: `Done when` de FMC003 al día y pre-flight de geocercas en el runbook. Quedan abiertos no bloqueantes `OQ-E07-2` (tanda Fase 2+ y compuerta 10/10), `OQ-E07-3` (humo FMC003 físico), el refactor de verificación y un segundo viaje real con corralón corregido para observar cierre automático en producción.
