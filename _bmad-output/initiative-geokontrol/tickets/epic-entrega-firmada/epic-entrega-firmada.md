---
type: epic
title: "E03: Entrega firmada"
parent: initiative-geokontrol
covers: [CAP-3]
okrs: [OKR-1]
invariants: [INV-1, INV-2, INV-8, INV-14, INV-15, INV-16, INV-19]
sources:
  - "_bmad-output/initiative-geokontrol/initiative-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
companions:
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/prd-epic-entrega-firmada/prd-epic-entrega-firmada.md"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/arch-epic-entrega-firmada.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/ux-epic-entrega-firmada.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md"
after: []
refined: true
risk: medium
status: done
---

# E03: Entrega firmada

## Description

Lo usan el operador en campo (`apps/mobile`, React Native + Expo para Android sin cuenta propia por AD-5), el cliente final al firmar y el supervisor en mostrador como contingencia (`UJ-1a`), con consulta de evidencia por dueño y supervisor en solo lectura. Entrega la hoja de ruta del viaje publicado con operación sin señal ni datos móviles: captura por pedido de firma digital con trazo y nombre de quien recibe, rol/nota opcional y nota de faltantes amarrada a la firma, inmutable al guardar (INV-16); cola offline con identidad UUIDv7 generada en el dispositivo para eventos, puntos GPS de respaldo y señal de cierre sugerido (INV-14); puntos sincronizados vía el normalizador único de E05 (AD-8, INV-1, INV-2); captura en mostrador con fotografía del documento firmado, canal y tipo de evidencia (`INV-8`) hasta el congelamiento del veredicto de E05; corrección de tripulación de viaje cerrado antes de congelar sin cambiar la unidad (INV-19, OQ-6); y emparejamiento/revocación del teléfono por el supervisor con código temporal por viaje publicado (AD-5).

Guardado del PRD para esta épica: la nota de faltantes se amarra a la firma; la firma solo se corrige mientras se captura; si no hubo teléfono o el teléfono falló, el supervisor captura la entrega con foto del documento y el evento queda marcado como de mostrador; la entrega la captura el operador en campo y el supervisor solo en su ausencia. El cierre de viaje sigue siendo de E05 y del supervisor: la app solo puede señalarlo para `cierre_sugerido` cuando la telemetría preferida prueba corralón antes de la compuerta, sin cerrar el viaje ni escribir `close_source`/`closed_by`/`closed_at`. E03 no cambia el estado de los pedidos de E01/E02, no agrega sesión de operador (AD-5), no calcula ETA ni alertas ni llama a OSRM (INV-11, INV-13) y no reabre la compuerta FMC130/E08 ni el alcance de E07.

## Outcome

Cada parada cuenta con evento de entrega inmutable y evidencia trazable (firma en campo o foto en mostrador), aun operando sin conexión móvil durante la ruta, y el supervisor puede capturar en mostrador y corregir tripulación con trazabilidad (CAP-3, OKR-1 / KR-1.2).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
|---|---|---|---|---|---|---|---|
| OKR-1 / KR-1.2 | Viajes con telemetría y eventos completos | 0 % | 70 % | 90 % | 98 % | Veredicto de continuidad al cierre, mensual | `E03-S1`, `E03-S2`, `E03-S3`, `E03-S4`, `E03-S5` |

## Invariants

- **INV-1 — Fuente declarada:** El sistema shall registrar en cada punto de telemetría la fuente que lo produjo.
- **INV-2 — Hora por fuente:** El sistema shall fechar cada punto con la hora del localizador o, si no lo hay, con la del teléfono corregida contra el servidor.
- **INV-8 — Evidencia con canal:** El sistema shall marcar cada evento de entrega con su canal de captura y el tipo de evidencia que lo respalda.
- **INV-14 — Cola offline:** El dispositivo shall encolar puntos y eventos sin conexión y sincronizarlos al recuperarla.
- **INV-15 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de una sola empresa.
- **INV-16 — Firma inmutable:** El sistema shall permitir corregir una firma solo mientras se captura, nunca después de guardada.
- **INV-19 — Se corrige la persona, no la unidad:** IF se corrige la tripulación de un viaje, THEN el sistema shall aceptarlo solo si la unidad no cambia, con autor, hora y valores.

## Requirements

- **E03-REQ-01 — App móvil del operador:** El sistema shall ofrecer la app del operador en `apps/mobile` con React Native, Expo vigente al abrir `E03` y APK interno Android o sideload controlado.
- **E03-REQ-02 — Autenticación por dispositivo:** La app shall autenticarse con una credencial propia del dispositivo, sin crear ni usar sesión de Usuario para el operador (`AD-5`).
- **E03-REQ-03 — Sin cuenta de operador:** El sistema shall no crear cuenta, perfil, contraseña ni rol web para el operador (`AD-5`).
- **E03-REQ-04 — Identidad desde el viaje:** El sistema shall derivar la identidad del operador del Evento de entrega desde el Viaje y su corrección registrada, nunca de la credencial (`AD-5`).
- **E03-REQ-05 — Permisos acotados de la credencial:** El sistema shall limitar la credencial del dispositivo a la hoja de ruta publicada y la sincronización del Viaje autorizado, sin permisos web.
- **E03-REQ-06 — Emparejamiento por el supervisor:** El sistema shall permitir al supervisor emparejar un teléfono desde `apps/web` mediante un código temporal de un solo uso presentado como QR o texto.
- **E03-REQ-07 — Código por viaje publicado:** El sistema shall emitir el código de emparejamiento asociado a un Viaje publicado concreto (`asignado` o `en_curso`).
- **E03-REQ-08 — Canje por credencial del dispositivo:** WHEN la app canjea un código válido, el sistema shall emitir credencial del dispositivo, invalidar el código y publicar la hoja de ruta del Viaje.
- **E03-REQ-09 — Rechazo de código inválido:** IF el código es inválido, ya fue usado o expiró, THEN el sistema shall rechazar el canje sin emitir credencial.
- **E03-REQ-10 — Revocación inmediata:** El sistema shall permitir al supervisor revocar un teléfono desde `apps/web` con corte inmediato de su acceso.
- **E03-REQ-11 — Rechazo de dispositivo revocado:** IF un dispositivo está revocado, THEN el sistema shall rechazar toda lectura y toda sincronización con respuesta de no autorizado.
- **E03-REQ-12 — Teléfono prestado o cambiado:** WHEN el supervisor revoca un teléfono prestado o cambiado y emite un código nuevo, el sistema shall re-vincularlo sin transferir identidad ni crear sesión.
- **E03-REQ-13 — Vigencia de la credencial:** El sistema shall mantener vigente la credencial del dispositivo hasta su revocación o re-vinculación, sin expiración automática.
- **E03-REQ-14 — Cola retenida al revocar:** IF el dispositivo se revoca con cola offline pendiente, THEN el sistema shall conservar los elementos locales del teléfono sin borrarlos.
- **E03-REQ-15 — Sincronización tras re-vincular:** WHEN el dispositivo se re-vincula con un código válido, el sistema shall sincronizar la cola de Viajes de la misma unidad y conservar el resto.
- **E03-REQ-16 — Descarte explícito de pendientes:** El sistema shall exigir al supervisor el descarte explícito de pendientes no sincronizables y registrar autor, hora y cantidad.
- **E03-REQ-17 — Prohibición de descarte silencioso:** El sistema shall no descartar automáticamente en silencio ningún evento, punto o señal pendiente de la cola local.
- **E03-REQ-18 — Conservación y aviso de almacenamiento:** La app shall conservar los pendientes hasta sincronizar o descartarlos explícitamente, y avisar al operador antes de agotar el espacio local.
- **E03-REQ-19 — Contenido de la hoja de ruta:** La app shall mostrar la hoja de ruta del Viaje con las paradas en secuencia, sus Pedidos, folios del ERP y datos de entrega.
- **E03-REQ-20 — Hoja de ruta sin conexión:** WHEN el Viaje se publica al dispositivo, la app shall descargar la hoja de ruta para mostrarla aunque no haya conexión.
- **E03-REQ-21 — Límite al viaje autorizado:** La app shall mostrar únicamente la hoja de ruta del Viaje autorizado por el código vigente.
- **E03-REQ-22 — Captura por pedido:** La app shall permitir al operador capturar la entrega de cada Pedido de la parada.
- **E03-REQ-23 — Trazo de firma obligatorio:** La app shall exigir un trazo de firma del cliente para guardar el Evento de entrega.
- **E03-REQ-24 — Nombre de quien recibe obligatorio:** La app shall exigir el nombre de quien recibe la entrega para guardar el Evento de entrega.
- **E03-REQ-25 — Rol o parentesco opcional:** La app shall permitir capturar el rol o parentesco de quien recibe y una nota opcional de recepción.
- **E03-REQ-26 — Nota de faltantes opcional:** La app shall permitir agregar una nota de faltantes opcional al Evento de entrega.
- **E03-REQ-27 — Nota amarrada a la firma:** El sistema shall guardar la nota de faltantes amarrada a la firma del Evento de entrega, sin admitir nota sin evento.
- **E03-REQ-28 — Sin firma no se guarda evento:** IF el cliente no firma, THEN la app shall no guardar el Evento de entrega del Pedido.
- **E03-REQ-29 — Edición solo durante la captura:** WHILE la captura no se guarda, la app shall permitir editar o borrar trazo, nombre, rol o parentesco y nota de faltantes.
- **E03-REQ-30 (OKR-1) — Inmutabilidad al guardar:** WHEN el Evento de entrega se guarda, el sistema shall volver inmutables firma, nombre, rol o parentesco y nota de faltantes ([INV-16](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-31 — Evento append-only:** El sistema shall registrar el Evento de entrega solo por inserción, sin permitir editar ni borrar uno guardado ([INV-16](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-32 (OKR-1) — Un evento por pedido entregado:** El sistema shall registrar un Evento de entrega por cada Pedido entregado de la parada.
- **E03-REQ-33 — Firma compartida en la parada:** WHEN un cliente firma por varios Pedidos de la parada, la app shall permitir que el mismo trazo respalde cada Evento de entrega.
- **E03-REQ-34 — Pedidos no entregados sin evento:** IF un Pedido de la parada no se entrega, THEN el sistema shall no registrar Evento de entrega para ese Pedido.
- **E03-REQ-35 — Entrega parcial:** WHEN solo una parte de los Pedidos de la parada se entrega, el sistema shall registrar eventos solo para los entregados sin modificar los demás.
- **E03-REQ-36 — Pedido cancelado o ajeno rechazado:** IF un Pedido está cancelado o fuera de la parada del Viaje, THEN el sistema shall rechazar su Evento de entrega.
- **E03-REQ-37 — Sin cambio de estado del Pedido:** El sistema shall no modificar el estado del Pedido de `E01`/`E02` al capturar ni sincronizar un Evento de entrega.
- **E03-REQ-38 — Hora de captura y canal campo:** El sistema shall registrar en el Evento de entrega su hora de captura (`occurredAt` en UTC) y canal `campo` en la app.
- **E03-REQ-39 — Tipo de evidencia de campo:** El sistema shall marcar el Evento de entrega de campo con tipo de evidencia `firma` y referencia a firma y nota de faltantes.
- **E03-REQ-40 (OKR-1) — Evidencia con canal:** El sistema shall guardar en cada Evento de entrega su canal de captura (`campo` o `mostrador`) y el tipo de evidencia que lo respalda ([INV-8](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-41 (OKR-1) — Un solo evento por pedido:** El sistema shall rechazar un segundo Evento de entrega distinto para un Pedido que ya tiene uno.
- **E03-REQ-42 — Idempotencia del evento por UUIDv7:** WHEN llega un Evento de entrega con el mismo UUIDv7 ya guardado, el sistema shall responder éxito sin duplicarlo ni modificar el evento guardado ([INV-14](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-43 — Operador del evento desde el viaje:** El sistema shall resolver el operador del Evento de entrega desde el Viaje y su corrección registrada, nunca del dispositivo (`AD-5`).
- **E03-REQ-44 (OKR-1) — Exposición opcional a E08:** WHERE exista un Evento de entrega de `E03`, el sistema shall exponer a `E08` su `occurredAt`, canal, tipo de evidencia y referencia como dato opcional.
- **E03-REQ-45 — Ausencia de evento no marca incompleto en E08:** El sistema shall permitir que `E08` mantenga válido el detalle por Pedido con el arribo de `E05` cuando no exista Evento de entrega de `E03`.
- **E03-REQ-46 — UUIDv7 generado en el dispositivo:** La app shall generar un UUIDv7 en el dispositivo para cada Evento de entrega, punto GPS y señal de cierre sugerido antes de sincronizarlos ([INV-14](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-47 — Elementos encolados:** La app shall encolar puntos GPS, Eventos de entrega y la señal de cierre sugerido cuando no haya conexión ([INV-14](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-48 — Estado sin señal:** WHILE no hay conexión, la app shall conservar la cola local y mostrar «Sin señal» con el número de pendientes.
- **E03-REQ-49 — Sincronización automática:** WHEN la app recupera conectividad o se abre con conexión, el sistema shall reintentar la sincronización de la cola automáticamente.
- **E03-REQ-50 — Reintento manual:** La app shall ofrecer al operador un reintento manual de sincronización de la cola.
- **E03-REQ-51 — Deduplicación al reintentar:** WHEN un elemento se reintenta, el sistema shall deduplicar Eventos por UUIDv7 y puntos por la llave del normalizador, sin duplicarlos ([INV-14](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-52 — Estado por elemento y contador:** La app shall mostrar al operador el estado de sincronización por elemento (`pendiente`, `sincronizado` o `error`) y un contador de pendientes.
- **E03-REQ-53 — Error permanente conservado:** IF un elemento falla de forma permanente, THEN la app shall mostrarlo como error con motivo, conservarlo en cola y permitir reintento.
- **E03-REQ-54 (OKR-1) — Web solo muestra lo sincronizado:** El sistema shall mostrar en `apps/web` solo los Eventos de entrega y puntos sincronizados, nunca pendientes de la cola local.
- **E03-REQ-55 — Última sincronización visible:** El sistema shall mostrar al supervisor la última sincronización de cada teléfono emparejado.
- **E03-REQ-56 — Captura GPS solo con viaje en curso:** La app shall capturar la posición del teléfono solo mientras el Viaje publicado esté `en_curso`.
- **E03-REQ-57 — Puntos GPS siempre como respaldo:** WHILE el Viaje está `en_curso`, la app shall capturar puntos GPS como respaldo aunque la unidad tenga localizador (`AD-31`).
- **E03-REQ-58 — Cadencia de 60 y 300 segundos:** La app shall capturar la posición cada 60 s en movimiento y cada 300 s detenido, con la cadencia de `E05`.
- **E03-REQ-59 — Precisión y fix del punto:** La app shall registrar la precisión en metros y la marca de fix de cada punto GPS.
- **E03-REQ-60 — Fuente teléfono y unidad:** La app shall enviar cada punto al endpoint de sincronización con fuente `telefono` y la unidad del Viaje autorizado.
- **E03-REQ-61 — Normalizador único de E05:** El sistema shall enviar los puntos del teléfono al normalizador compartido de `E05`, sin permitir que la app escriba telemetría por su cuenta (`AD-8`).
- **E03-REQ-62 — Hora del teléfono corregida:** El sistema shall fechar cada punto del teléfono con la hora del teléfono corregida contra el servidor ([INV-2](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-63 — Precisión máxima de 100 metros:** El sistema shall guardar el punto del teléfono con `valid = false` cuando su precisión supere 100 m, sin mover la posición viva ni las geocercas (`E05`).
- **E03-REQ-64 — Preferencia del localizador:** El sistema shall guardar el punto del teléfono como corroboración y preferir el localizador cuando coinciden a menos de 90 s y 50 m (`AD-31`).
- **E03-REQ-65 — Sin ETA, alertas ni OSRM en el dispositivo:** La app shall no calcular ETA ni alertas de demora y no consultar OSRM ([INV-11](../../../prd-geokontrol/prd-geokontrol.md#invariants), [INV-13](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-66 — Indicador de GPS y permisos:** La app shall mostrar al operador el estado de captura GPS y, si faltan permisos de ubicación, un aviso con acceso a ajustes.
- **E03-REQ-67 — Acción de cierre sugerido en la app:** La app shall ofrecer al operador la acción de señalar el regreso al corralón para el Viaje `en_curso` publicado al dispositivo.
- **E03-REQ-68 — Condiciones de la señal:** IF el Viaje no está `en_curso` o no corresponde al Viaje publicado al dispositivo, THEN el sistema shall rechazar la señal de cierre sugerido.
- **E03-REQ-69 — Prueba de telemetría preferida:** El sistema shall aceptar la señal de cierre sugerido solo si la telemetría preferida de `E05` prueba la unidad dentro del corralón a esa hora.
- **E03-REQ-70 — Cierre sugerido antes de la compuerta:** WHEN la señal válida ocurre antes de la compuerta de `E05`, el sistema shall abrir o mantener `cierre_sugerido` sin cerrar el Viaje.
- **E03-REQ-71 — La señal no cierra el viaje:** El sistema shall no cerrar el Viaje ni escribir `close_source`, `closed_by` o `closed_at` por la acción del operador.
- **E03-REQ-72 — Señal en o después de la compuerta:** IF la señal ocurre en o después de la compuerta de `E05`, THEN el sistema shall no abrir `cierre_sugerido` y dejar el cierre a `E05`.
- **E03-REQ-73 — Señal encolada sin conexión:** WHILE no hay conexión, la app shall encolar la señal de cierre sugerido con UUIDv7 y hora de captura para evaluar al sincronizar.
- **E03-REQ-74 — Confirmación del cierre por supervisor:** El sistema shall mantener el cierre efectivo del Viaje como decisión del supervisor en `apps/web` según `E05`.
- **E03-REQ-75 (OKR-1) — Captura en mostrador por el supervisor:** El sistema shall permitir al supervisor capturar un Evento de entrega en mostrador desde `apps/web`.
- **E03-REQ-76 (OKR-1) — Condición de contingencia:** El sistema shall permitir la captura en mostrador cuando no hubo teléfono o el teléfono falló en campo.
- **E03-REQ-77 (OKR-1) — Foto del documento obligatoria:** La captura en mostrador shall exigir una fotografía del documento firmado por el cliente.
- **E03-REQ-78 (OKR-1) — Canal mostrador:** El sistema shall marcar el Evento de entrega de mostrador con canal `mostrador`.
- **E03-REQ-79 (OKR-1) — Tipo de evidencia foto_documento:** El sistema shall marcar el Evento de entrega de mostrador con tipo de evidencia `foto_documento` y referencia a la fotografía.
- **E03-REQ-80 (OKR-1) — Evento por pedido en mostrador:** El sistema shall registrar un Evento de mostrador por Pedido cubierto y permitir compartir la misma fotografía entre esos eventos.
- **E03-REQ-81 (OKR-1) — Plazo hasta el congelamiento del veredicto:** El sistema shall permitir la captura en mostrador con el Viaje `en_curso` o `cerrado` mientras el Veredicto de continuidad de `E05` no esté congelado.
- **E03-REQ-82 (OKR-1) — Rechazo fuera de estado o plazo:** IF el Viaje está `asignado`, `cancelado` o su Veredicto está congelado, THEN el sistema shall rechazar la captura en mostrador con un error explícito.
- **E03-REQ-83 — Autor y hora de captura en mostrador:** El sistema shall guardar en el Evento de entrega de mostrador el autor de la sesión web del supervisor y la hora de captura.
- **E03-REQ-84 — Hora de captura sin retroactividad:** El sistema shall fechar el Evento de mostrador con la hora de captura y no aceptar una fecha retroactiva declarada.
- **E03-REQ-85 (OKR-1) — Inmutabilidad del evento de mostrador:** El sistema shall no permitir editar ni borrar un Evento de entrega de mostrador guardado ([INV-16](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-86 — Consulta de evidencia por dueño y supervisor:** El sistema shall permitir al dueño y al supervisor consultar los Eventos de entrega en solo lectura.
- **E03-REQ-87 — Contenido de la consulta de evidencia:** La consulta shall mostrar canal, tipo de evidencia, hora, autor de mostrador, nombre, rol/nota, faltantes; en mostrador, los campos de recepción quedan nulos con `No capturado por separado · ver documento firmado`.
- **E03-REQ-88 — Consulta de firma y fotografía:** La consulta shall incluir la imagen de la firma de campo y la fotografía del documento firmado de mostrador.
- **E03-REQ-89 — Dueño en solo lectura:** El sistema shall no ofrecer al dueño acciones de captura, edición, sincronización forzada ni descarte sobre la evidencia.
- **E03-REQ-90 — Rechazo a vendedor y administrador:** IF un Usuario con rol `vendedor` o `administrador` solicita las vistas o la API de evidencia de `E03`, THEN el sistema shall rechazar el acceso.
- **E03-REQ-91 — Mostrador reservado al supervisor:** El sistema shall no permitir la captura en mostrador al dueño, al vendedor, al administrador ni a la app móvil.
- **E03-REQ-92 — Aislamiento por empresa:** El sistema shall limitar cada consulta y credencial a los datos de la empresa desplegada ([INV-15](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-93 — Evento de mostrador expuesto a E08:** El sistema shall exponer a `E08` el Evento de entrega de mostrador con `occurredAt`, canal `mostrador` y evidencia `foto_documento`.
- **E03-REQ-94 — Corrección de viaje cerrado hasta congelar:** El sistema shall permitir al supervisor corregir operador y ayudantes de un Viaje `cerrado` con Veredicto de `E05` no congelado.
- **E03-REQ-95 — Exclusiva del supervisor:** El sistema shall permitir la corrección de tripulación de un Viaje cerrado solo al rol `supervisor`.
- **E03-REQ-96 — Unidad inmutable:** IF la corrección incluye una unidad distinta de la del Viaje, THEN el sistema shall rechazarla sin cambiar la unidad ([INV-19](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-97 — Rechazo con veredicto congelado:** IF el Veredicto del Viaje cerrado está congelado, THEN el sistema shall rechazar la corrección de tripulación.
- **E03-REQ-98 — Rechazo de viaje cancelado:** IF el Viaje está `cancelado`, THEN el sistema shall rechazar la corrección de tripulación.
- **E03-REQ-99 — Auditoría de la corrección:** El sistema shall registrar cada corrección con autor (supervisor de la sesión), hora, valores anteriores y nuevos de operador y ayudantes, y motivo opcional.
- **E03-REQ-100 — Evidencia de entrega intacta:** El sistema shall conservar sin reescribir la firma, la nota de faltantes y los Eventos de entrega del Viaje al corregir la tripulación.
- **E03-REQ-101 — Identidad desde la tripulación corregida:** El sistema shall resolver la identidad del operador de los Eventos de entrega desde la tripulación corregida vigente, nunca del dispositivo.
- **E03-REQ-102 — Historial append-only de correcciones:** El sistema shall conservar el historial de correcciones en solo adición, sin borrar correcciones anteriores.
- **E03-REQ-103 — Sin cambios en el resto del viaje:** El sistema shall no modificar paradas, Pedidos, ruta planeada, horas del Viaje ni Veredicto al corregir la tripulación.
- **E03-REQ-104 — Sin cuenta de operador:** El sistema shall registrar la corrección con una cuenta web de Usuario, sin crear ni usar cuenta o sesión de operador.

## Done when

- Una entrega completada en campo sin cobertura registra firma digital, nota de faltantes opcional y puntos GPS en cola offline, sincronizándose sin duplicados al recuperar conexión o wifi (INV-14, INV-16).
- Una entrega sin teléfono o con teléfono fallido es capturada en mostrador por el supervisor con foto del documento y queda marcada con su canal de captura y tipo de evidencia (INV-8), dentro de la ventana hasta el congelamiento del veredicto de E05.
- Ningún evento de entrega guardado puede editarse ni borrarse posteriormente.
- La corrección de tripulación de un viaje cerrado se acepta solo antes del congelamiento del veredicto y sin cambiar la unidad, con autor, hora y valores (INV-19).

## Boundaries

- Non-goal: El operador no tiene sesión propia ni permisos por usuario en la app; la app se autentica por dispositivo y hereda el operador de la asignación y su corrección (AD-5).
- Non-goal: La app no calcula ETA ni alertas de demora (INV-13) ni consulta OSRM (INV-11).
- Non-goal: No se agrega un tercer disparador de `closeTrip` ni la app cierra el viaje; solo registra la señal de `cierre_sugerido` sin escribir `close_source`, `closed_by` o `closed_at`.
- Non-goal: No cambia el estado de los pedidos de E01/E02 ni reabre contratos de E01/E02/E05/E08 salvo la costura aditiva que el contrato requiera; no reabre la compuerta FMC130/E08 ni el alcance de E07.
- Touch point: Teléfono del operador — captura de eventos, firma y cola offline sincronizada por HTTP contra la API y normalizador de E05.

## References

- [parent — _bmad-output/initiative-geokontrol/initiative-geokontrol.md, section Capabilities]
- [prd — _bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md, section Epic map (E03) y UJ-1a]
- [prd-epic - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/prd-epic-entrega-firmada/prd-epic-entrega-firmada.md, v1.0.1, 104 requisitos]
- [architecture — _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md, section Invariants and decisions (AD-5, AD-8, AD-14) y Stack]

## Notes

- Decision: 2026-12-06 — Mantiene la captura en mostrador (`UJ-1a`) dentro de E03 y vincula E03 a E05 para usar el normalizador único de telemetría (AD-8).
- Decision: 2026-12-25 — Adoptado `prd-epic-entrega-firmada` v1.0.0 (final) en E03 con 104 requisitos `E03-REQ-01`..`E03-REQ-104`, cinco historias propuestas (`E03-S1`..`E03-S5`) y once decisiones de producto cerradas (`E03-OQ-01`..`E03-OQ-11`): (01) OQ-6 cerrada: solo supervisor corrige tripulación de viaje cerrado mientras el veredicto de E05 no esté congelado, unidad inmutable (INV-19), autor, hora, valores anteriores/nuevos y motivo opcional, evidencia de entrega no reescrita y identidad del operador desde la tripulación corregida; (02) cierre de viaje por operador: no es tercer disparador de `closeTrip`, solo señal en cola para `cierre_sugerido` si el viaje está `en_curso`, es el viaje publicado y la telemetría preferida de E05 prueba corralón antes de la compuerta, sin cerrar ni escribir `close_source`/`closed_by`/`closed_at`, con confirmación del supervisor en web; (03) firma en campo: trazo y nombre de quien recibe obligatorios, rol/nota opcional, nota de faltantes opcional amarrada a la firma, editable solo mientras se captura e inmutable al guardar (INV-16), sin firma no hay evento; (04) mostrador UJ-1a: sin teléfono o teléfono fallido/apagado/sin batería/sin firma en campo, captura solo supervisor, foto del documento firmado obligatoria, canal mostrador y tipo foto_documento, viaje en_curso o cerrado hasta congelar veredicto, dueño y supervisor consultan en solo lectura incluida la imagen; (05) GPS del teléfono: solo con viaje en_curso, siempre como respaldo aunque haya localizador, cadencia 60/300 s de E05, precisión >100 m inválida en el normalizador, nunca define presencia (AD-31), sin ETA/alertas/OSRM en dispositivo (INV-11/INV-13); (06) cola offline: puntos, eventos y señal de cierre sugerido con UUIDv7 del dispositivo, reintento automático y manual sin duplicar, estado por elemento y contador para operador, web solo lo sincronizado con última sincronización, nada se descarta en silencio, límites técnicos de almacenamiento/compresión los fija arquitectura con aviso al operador; (07) auth por dispositivo: supervisor web empareja con código/QR temporal de un solo uso por viaje publicado, la app canjea por credencial propia, revocación inmediata, teléfono prestado/cambiado se revoca y re-vincula, identidad del operador desde el viaje y su corrección, sin cuenta/sesión de operador, credencial sin expiración automática; (08) revocación con cola pendiente: conserva la cola, al re-vincular sincroniza lo de viajes de la misma unidad y el resto se conserva para re-vincular o descarte explícito del supervisor con autor, hora y cantidad; (09) pedidos/paradas/E08: un evento por pedido con occurredAt, canal campo/mostrador, tipo de evidencia y referencia, firma compartida en parada pero evento por pedido, entregas parciales y pedidos no entregados sin evento para los no entregados, cancelados/reprogramados por su épica, append-only, E03 no cambia estados de E01/E02, E08 lee hora, canal y evidencia como opcional y la ausencia no marca incompleto; (10) roles web: supervisor captura mostrador, administra teléfonos y corrige tripulación, supervisor y dueño consultan evidencia en solo lectura incluida firma y foto, vendedor y administrador rechazados, dueño sin escritura, operador solo app por dispositivo; (11) plataforma y distribución: React Native + Expo vigente al abrir E03, Android, APK interno/EAS o sideload controlado, actualización dirigida; versiones exactas de React Native y Expo las fija el arquitecto al abrir la épica. La épica queda `refined: true` y sin preguntas de producto abiertas; quedan como compuertas o dependencias el diseño de arquitectura y contrato de E03, el diseño UX de épica, las costuras aditivas con E02/E05, la ruta positiva de E08-REQ-26 cuando exista el contrato de E03, la sincronización de deltas al PRD padre y a la espina y la definición técnica de distribución Android.
- Decision: 2026-12-25 — Se adopta verbatim el «Chunky story slice map» de `prd-epic-entrega-firmada` v1.0.0 con las cinco historias `E03-S1`..`E03-S5`, la cobertura 104/104 y los requisitos compartidos de la matriz (`E03-REQ-44` en `E03-S2`/`E03-S4`; `E03-REQ-92` en `E03-S1`..`E03-S5`). Orden y dependencias: `E03-S1` primero; `E03-S2` tras `E03-S1`; `E03-S3` tras `E03-S1` y `E03-S2`; `E03-S4` tras `E03-S1` (puede ir en paralelo con `E03-S2`/`E03-S3`; comparte contratos y módulos con ambas, por lo que en un solo carril se recomienda `S2 → S3 → S4`); `E03-S5` tras `E03-S3` y la extensión aditiva de `E02`/`E05`. Las historias quedan en borrador para aprobación del dueño (`refined: false`, sin plan ni estado).
- Decision: 2026-12-25 — Las diferencias de redacción entre PRD, UX y `contract.yaml` v1.1.0 se resuelven a favor del contrato y de las decisiones del dueño del 2026-12-25: (1) el formato vinculante del código de emparejamiento es `GK-XXXX-XXXX`; el ejemplo `GK-7F3K-92` de UX/mockups es ilustrativo y debe corregirse en una revisión de UX; (2) la fotografía de mostrador se comparte entre los pedidos cubiertos de una misma solicitud de captura y su reutilización en otra captura se rechaza con `DELIVERY_PHOTO_ALREADY_USED` (el texto «varios pedidos del viaje» de UX se interpreta como «de la captura»); (3) en mostrador los campos de recepción quedan nulos y la evidencia los muestra como «No capturado por separado · ver documento firmado», cumpliendo `E03-REQ-87` sin inventar datos; (4) `E03-REQ-44` expone la referencia en `delivery_event_analysis_v` y `DeliveryEventForAnalysis.evidenceReference`, mientras el `AnalysisDeliveryEvent` construido de `E08` conserva `{ occurredAt, channel, evidence }` sin campo de referencia y sin cambiar `builder.ts` ni la compuerta FMC130/`E08`. Aplicado por `story-reconciliar-ux-y-prd-de-e03` el 2026-12-26.
- Decision: 2026-12-25 — Para que `tickets.py trace` mapee `OKR-1` sin cambiar el PRD, se anota `(OKR-1)` en los requisitos que la sección `Instrumentation` del PRD v1.0.0 nombra como soporte de la medición de `KR-1.2` (`E03-REQ-30`, `32`, `40`, `41`, `44`, `54`, `75`..`82` y `85`) en este ticket de épica y en las historias que los cubren; el texto de cada requisito y la numeración se conservan.
- Decision: 2026-12-25 — El dueño aprobó el corte de E03 (commit `d66e474`, cinco historias en borrador, cobertura 104/104) y aceptó las precisiones sobre los desajustes detectados: (5) los conteos de migraciones de `AGENTS.md` y la arquitectura (`5` migraciones nuevas de E03, `38` en total) son deuda documental para la próxima pasada y no bloquean; (6) `occurredAt` corregido + `deviceOccurredAt` crudo (igual para la firma y la señal con `capturedAt` corregido y `deviceCapturedAt` crudo) queda explícito en las historias como aplicación de `E03-OQ-3`/`E03-REQ-38`. Las historias `E03-S1`..`E03-S5` quedan refinadas y listas en el tablero.
- Decision: 2026-12-25 - E03 cerrada en `done` con retrospectiva `accepted-with-open-items` (`criteria: declared`, confirmada por el dueño y registrada en `epic-entrega-firmada-retrospective.md`), las cinco historias 3.1-3.5 en `done`, `tickets.py trace` en `clean: true` tras corregir los metadatos de los planes 3.1-3.5, `7` tickets de backlog con dueño creados para las acciones importantes y la deuda de E03 en `deferred-work.md` depurada (`6` entradas resueltas/obsoletas con evidencia y `16` enlazadas a los tickets, sin borrar pendientes ni tocar otras épicas). No se tocó código, contratos, PRD padre, UX ni migraciones.
