---
type: epic
title: "E05: Seguimiento en vivo"
parent: initiative-geokontrol
covers: [CAP-4, CAP-5, CAP-9]
okrs: [OKR-1, OKR-3]
invariants: [INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-9, INV-10, INV-11, INV-13, INV-15, INV-17, INV-20]
sources:
  - "_bmad-output/initiative-geokontrol/initiative-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
companions:
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/architecture-geokontrol/decisiones-tecnicas.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml"
after: []
refined: true
risk: high
status: done
---

# E05: Seguimiento en vivo

## Description

Lo usan el supervisor y el dueño: despliega Traccar en contenedor propio con búfer de 14 días, el normalizador compartido de telemetría —módulo `packages/telemetry`, con el push en `apps/api` y el barrido idempotente cada 5 min en `apps/worker`, conversión de nudos a km/h, resolución mínima IMEI→unidad y deduplicación teléfono/localizador (D-2 a D-6, AD-8, AD-30)—, la proyección de posición viva por SSE (AD-4, AD-9, AD-33), la línea de tiempo de jornada de la unidad, las geocercas de corredor/parada/corralón (AD-10, AD-35), las alertas en tablero de arranque sin telemetría, demora, salida de corredor y corralón (D-8, AD-36), y el cierre trazable automático o manual con recálculo de veredicto de continuidad (AD-6, AD-37, AD-38).

Guardado del PRD para esta épica: cada punto declara su fuente; los puntos atrasados se ordenan por hora de origen; el arribo por geocerca es evidencia y no mueve el estado; el cierre lo hace el sistema o el supervisor; el horario del corralón es el esperado con su tolerancia y el umbral del veredicto es la cobertura mínima (ambos configurables, AD-39).

Dos avisos de arranque distintos, y la épica solo posee uno: «no salió» lo detecta y muestra `E02` veinte minutos después de la hora de salida (`E02-REQ-54`); «salió y no reporta» es esta épica (`E05-REQ-32`, `INV-3`). No se duplican ni se suman chequeos paralelos.

## Outcome

El supervisor y el dueño ven en tiempo real dónde está cada unidad, su jornada del día, alertas activas en tablero y el cierre con veredicto de continuidad sin perder puntos atrasados (CAP-4, CAP-5, CAP-9, OKR-1, OKR-3).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
|---|---|---|---|---|---|---|---|
| OKR-1 / KR-1.1 | Tiempo para responder qué pasó en un viaje | Imposible sin llamar | ≤ 10 min | ≤ 2 min | ≤ 30 s | Prueba cronometrada semanal sobre cinco viajes al azar | 4 (jornada y viaje en vivo) |
| OKR-1 / KR-1.2 | Viajes con telemetría y eventos completos | 0 % | 70 % | 90 % | 98 % | Veredicto de continuidad al cierre, mensual | 5 (cierre y veredicto) |
| OKR-3 / KR-3.1 | Unidades con mecanismo de localización reportando | 0 % | 80 % | 95 % | 100 % | Estado diario del dispositivo | 2 (posición viva y tablero) |
| OKR-3 / KR-3.2 | Noches con la unidad registrada en el corralón a la hora esperada | Desconocido | 90 % | 98 % | 100 % | Cruce diario de la geocerca del corralón | 3 (geocercas y alertas) y 5 (cierre y veredicto) |

## Invariants

- **INV-1 — Fuente declarada:** El sistema shall registrar en cada punto de telemetría la fuente que lo produjo.
- **INV-2 — Hora por fuente:** El sistema shall fechar cada punto con la hora del localizador o, si no lo hay, con la del teléfono corregida contra el servidor.
- **INV-3 — Aviso de arranque:** IF un viaje sale sin primer punto de telemetría, THEN el sistema shall avisar al supervisor y registrar su decisión con autor y hora.
- **INV-4 — El arribo no mueve el estado:** IF el sistema detecta un arribo por geocerca, THEN el sistema shall registrarlo como evidencia sin cambiar el estado del pedido.
- **INV-5 — Cierre trazable:** El sistema shall cerrar un viaje al regreso al corralón o al cierre manual del supervisor, registrando quién y cuándo.
- **INV-6 — Puntos atrasados sin ruido:** IF llega un lote de puntos atrasados, THEN el sistema shall insertarlos por su hora de origen sin tocar la posición viva ni disparar alertas.
- **INV-9 — Métrica incompleta marcada:** El sistema shall marcar toda métrica calculada sobre telemetría incompleta y no mostrarla como comparable a una completa.
- **INV-10 — Ruta planeada intacta:** IF llega un punto de la trayectoria real, THEN el sistema shall guardarlo aparte sin modificar la ruta planeada del viaje.
- **INV-11 — Ruteo solo por el backend:** Solo el backend shall consultar el servicio de ruteo.
- **INV-13 — ETA y alertas en el backend:** El backend shall calcular el tiempo estimado y las alertas de demora, nunca el dispositivo.
- **INV-15 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de una sola empresa.
- **INV-17 — Punto de telemetría inmutable:** El sistema shall no permitir editar ni borrar un punto de telemetría ya almacenado.
- **INV-20 — Retención de telemetría:** El sistema shall conservar cada punto de telemetría al menos tres años desde su captura, sin eliminarlo antes.

## Requirements

### Ingesta y puente de protocolo

- **E05-REQ-01 — Una sola escritura:** WHEN llega un punto de telemetría, el sistema shall escribirlo por el normalizador compartido, venga del push o del barrido.
- **E05-REQ-02 — Identidad por IMEI:** WHEN llega un sobre de Traccar, el sistema shall identificar el equipo por `device.uniqueId` y descartar sus identificadores internos.
- **E05-REQ-03 — Unidad resuelta:** WHEN el IMEI pertenece a un equipo activo con unidad asignada, el sistema shall asociar el punto a esa unidad.
- **E05-REQ-04 — Equipo sin unidad:** IF el IMEI no resuelve a una unidad, THEN el sistema shall guardar el punto en cuarentena con razón `imei_sin_unidad`.
- **E05-REQ-05 — Sobre ilegible:** IF el sobre no se puede mapear, THEN el sistema shall guardarlo crudo en cuarentena con razón `payload_invalido`.
- **E05-REQ-06 — Confirmación del push:** WHEN la transacción del push se confirma, el sistema shall responder `200` con los aceptados, los duplicados y los puestos en cuarentena.
- **E05-REQ-07 — Idempotencia:** WHEN llega un punto que ya está almacenado, el sistema shall descartarlo sin duplicar la fila.
- **E05-REQ-08 — Fuente y hora:** WHEN el sistema guarda un punto, el sistema shall registrar la fuente que lo produjo y su hora de origen.
- **E05-REQ-09 — Velocidad en km/h:** WHEN la posición llega en nudos, el sistema shall guardar su velocidad en kilómetros por hora.
- **E05-REQ-10 — Punto no válido:** IF la posición no trae fix o el teléfono supera cien metros de precisión, THEN el sistema shall guardarla como evidencia marcada no válida.
- **E05-REQ-11 — Barrido de respaldo:** WHEN pasan cinco minutos, el sistema shall barrer Traccar desde diez minutos antes del cursor de cada equipo.
- **E05-REQ-12 — Cursor tras confirmar:** IF la corrida del barrido falla, THEN el sistema shall no avanzar el cursor del equipo afectado.
- **E05-REQ-13 — Estado de ingesta:** WHEN el supervisor abre el estado de ingesta, el sistema shall mostrar la última corrida, los equipos y la cuarentena del día.
- **E05-REQ-14 — Particiones al día:** WHEN el worker arranca y una vez al día, el sistema shall crear las particiones de telemetría del mes en curso y del siguiente.
- **E05-REQ-15 — Costura interna cerrada:** WHEN el proxy recibe una petición a `/api/v1/internal/*`, el sistema shall responder `404` sin reenviarla.

### Posición viva y tablero

- **E05-REQ-16 — Posición que solo avanza:** IF llega un punto con hora de origen anterior a la posición viva, THEN el sistema shall no reemplazarla.
- **E05-REQ-17 — Punto atrasado silencioso:** IF el lote trae puntos atrasados, THEN el sistema shall insertarlos sin emitir posición ni abrir alertas.
- **E05-REQ-18 — Flota con posición:** WHEN el supervisor abre el tablero, el sistema shall listar cada unidad activa con su posición, su fuente y su estado de reporte.
- **E05-REQ-19 (OKR-3) — Reporte por cualquier fuente:** WHEN la unidad reportó en los últimos quince minutos, el sistema shall mostrarla `reportando`, con localizador o con teléfono.
- **E05-REQ-20 — Teléfono cubierto:** WHEN un punto del teléfono coincide con uno del localizador en 90 s y 50 m, el sistema shall guardarlo sin mover la posición viva.
- **E05-REQ-21 — Foto inicial del flujo:** WHEN el tablero abre el flujo, el sistema shall emitir un `snapshot` completo antes de cualquier delta.
- **E05-REQ-22 — Orden de confirmación:** WHEN una proyección cambia, el sistema shall emitir su evento con el número de secuencia de esa confirmación.
- **E05-REQ-23 — Reanudación del flujo:** WHEN el cliente reconecta con `Last-Event-ID`, el sistema shall reanudar desde ese cursor sin perder estado.
- **E05-REQ-24 — Sesión revocada:** WHEN la sesión de un flujo abierto se revoca, el sistema shall emitir `session` y cerrar la conexión.
- **E05-REQ-25 — Despacho sin sondeo:** WHEN el despacho está abierto, el sistema shall actualizarlo por el flujo y no por sondeo cada treinta segundos.

### Geocercas y alertas

- **E05-REQ-26 — Cruce como evidencia:** WHEN un punto cruza una geocerca, el sistema shall registrar la entrada o la salida con su hora de origen.
- **E05-REQ-27 — Arribo sin mover el pedido:** IF el cruce es la entrada a una parada, THEN el sistema shall dejar intacto el estado del pedido.
- **E05-REQ-28 — Salida de corredor:** WHEN la unidad sale del ancho del corredor vigente de forma sostenida, el sistema shall abrir una alerta `salida_de_corredor`.
- **E05-REQ-29 — Regreso al corredor:** WHEN la unidad vuelve a estar dentro del corredor, el sistema shall resolver sola la alerta de esa salida.
- **E05-REQ-30 — Arribo a parada:** WHEN la unidad entra al radio de la siguiente parada con pin, el sistema shall resolver su alerta de demora y avanzar la parada siguiente.
- **E05-REQ-31 — Demora:** WHEN el ETA planeado de una parada pasa de veinte minutos sin arribo, el sistema shall abrir una alerta `demora`.
- **E05-REQ-32 — Aviso de arranque:** WHEN un viaje arranca sin punto válido en los treinta minutos previos, el sistema shall abrir la alerta `arranque_sin_telemetria`.
- **E05-REQ-33 — Noche sin corralón:** WHEN pasan la hora esperada y su tolerancia sin entrada al corralón del día, el sistema shall abrir una alerta `corralon_fuera_de_hora`.
- **E05-REQ-34 — Una alerta activa por condición:** WHEN el ingestor vuelve a ver la misma condición, el sistema shall mantener una sola alerta activa.
- **E05-REQ-35 — Alertas activas por defecto:** WHEN el supervisor abre las alertas, el sistema shall listar solo las activas ordenadas por hora de origen.
- **E05-REQ-36 — Resolución con autor:** WHEN el supervisor resuelve una alerta, el sistema shall guardar la decisión, la nota, el autor y la hora.
- **E05-REQ-37 — Alerta ya cerrada:** IF la alerta ya estaba resuelta, THEN el sistema shall responder `409 ALERT_ALREADY_RESOLVED`.
- **E05-REQ-38 — Arranque por salida:** WHEN la unidad sale del corralón con viaje asignado hasta sesenta minutos antes de la salida planeada, el sistema shall arrancar ese viaje.
- **E05-REQ-39 — Corralón sin configurar:** IF no hay corralón configurado, THEN el sistema shall no evaluar esa geocerca y señalarlo en el estado de ingesta.

### Jornada y viaje en vivo

- **E05-REQ-40 (OKR-1) — Jornada compuesta:** WHEN el supervisor abre la jornada de una unidad y una fecha, el sistema shall devolverla compuesta y ordenada por hora de origen.
- **E05-REQ-41 — Respuesta acotada:** WHEN la jornada se consulta sobre treinta días de puntos, el sistema shall responder en menos de un segundo.
- **E05-REQ-42 — Trayectoria del viaje:** WHEN se consultan los puntos de un viaje, el sistema shall devolverlos ordenados por hora de origen con su fuente.
- **E05-REQ-43 — Fuente preferida al leer:** WHEN la jornada incluye un punto del teléfono cubierto, el sistema shall mostrarlo como corroboración y no como presencia.
- **E05-REQ-44 — ETA vivo aparte:** WHEN el sistema calcula el ETA vivo, el sistema shall guardarlo en su proyección sin tocar el plan.
- **E05-REQ-45 — Recálculo acotado:** WHEN se sirve el viaje en vivo, el sistema shall recalcular el ETA como máximo cada sesenta segundos o tras doscientos metros.
- **E05-REQ-46 — Demora del viaje:** WHEN el viaje acumula atraso, el sistema shall informar los minutos contra el umbral de veinte minutos de E02.

### Cierre y veredicto

- **E05-REQ-47 — Un solo escritor del cierre:** WHEN un viaje se cierra, el sistema shall escribirlo por una sola función, sea automático o manual.
- **E05-REQ-48 — Cierre manual:** WHEN el supervisor cierra un viaje `en_curso`, el sistema shall registrar autor, hora y motivo.
- **E05-REQ-49 — Cierre no permitido:** IF el viaje no está `en_curso`, THEN el sistema shall rechazar el cierre con `409 TRIP_NOT_CLOSABLE`.
- **E05-REQ-50 — Hora del cierre manual:** IF la hora indicada es anterior a la salida o futura, THEN el sistema shall rechazarla con `400 VALIDATION_ERROR` sobre el campo.
- **E05-REQ-51 - Cierre automático:** WHEN la unidad permanece cinco minutos con dos puntos en el corralón y hay evidencia de que estaba fuera al arrancar (una `salida` en `[started_at − 1 s, hecho juzgado]`, o la última `salida` anterior a `started_at + 1 s` sin `entrada` intermedia hasta `started_at + histéresis`), el sistema shall cerrar el viaje en curso si el hecho alcanza la compuerta de E05-REQ-53.
- **E05-REQ-52 — Hora del hecho:** WHEN el cierre es automático, el sistema shall fecharlo con la hora de origen del punto y sin autor.
- **E05-REQ-53 — Compuerta del regreso:** IF la entrada al corralón es anterior a la compuerta, THEN el sistema shall abrir `cierre_sugerido` y no cerrar.
- **E05-REQ-54 — Viaje que no vuelve:** WHEN pasan dos horas del regreso planeado sin cierre ni sugerencia activa, el sistema shall abrir `viaje_sin_cerrar`.
- **E05-REQ-55 — Envíos abiertos:** WHEN el viaje se cierra con envíos sin evidencia de entrega, el sistema shall abrir `envios_abiertos` sin impedir el cierre.
- **E05-REQ-56 (OKR-1) — Veredicto al cerrar:** WHEN el viaje se cierra, el sistema shall guardar su veredicto con la cobertura, el umbral y la versión de la regla.
- **E05-REQ-57 — Exclusión:** WHEN el viaje se cancela o el supervisor lo excluye con motivo, el sistema shall guardar `excluido` con su razón y su autor.
- **E05-REQ-58 — Historia atrasada:** WHEN llegan puntos de un viaje cerrado, el sistema shall recalcular su veredicto mientras la ventana siga abierta.
- **E05-REQ-59 — Congelamiento:** WHEN la ventana de reconciliación vence, el sistema shall congelar el veredicto y no recalcularlo.
- **E05-REQ-60 (OKR-3) — Métrica marcada:** WHEN una métrica se calcula sin evidencia suficiente, el sistema shall marcarla incompleta y no compararla con una completa.

## Done when

- El supervisor abre una unidad y ve en el mapa en vivo (SSE) y en la jornada del día dónde está ahora, su trayectoria ordenada por hora de origen y las alertas activas de arranque, corredor, demora y corralón.
- Puntos enviados con retraso se insertan idempotentes sin mover la posición viva ni disparar alertas falsas, y recalculan el veredicto de continuidad dentro de la ventana de reconciliación (INV-6, AD-6).
- El cierre automático en corralón y el cierre manual con autor/hora registran el veredicto (`completo`, `incompleto` o `excluido`) y sostienen la medición de KR-1.2, KR-3.1 y KR-3.2.

## Boundaries

- Non-goal: Sin envío de SMS, correo ni push externo (D-8: avisos solo por tablero).
- Non-goal: No administra altas masivas de IMEI/SIM ni línea diaria completa de hardware (pertenece a `epic-dispositivos`), aunque provee la resolución mínima `IMEI -> unidad` en el normalizador.
- Touch point: Puente de protocolo (Traccar) — traducción binaria Teltonika FMC130 MCIB0 con búfer de 14 días; owner: `epic-seguimiento-en-vivo`.
- Touch point: Google Maps Platform — visualización de flota en vivo, corredor y geocercas; owner: `epic-seguimiento-en-vivo`.
- Touch point: Servicio de ruteo autoalojado (OSRM) — referencia de corredor y cálculo de ETA en backend.

## References

- [parent — _bmad-output/initiative-geokontrol/initiative-geokontrol.md, section Capabilities]
- [prd — _bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md, section Epic map (E05)]
- [architecture — _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md, section Invariants and decisions (AD-2 a AD-4, AD-6, AD-8 a AD-11)]
- [decisions — _bmad-output/architecture-geokontrol/decisiones-tecnicas.md, section Contrato de ingesta (D-2 a D-8)]

## Notes

- Decision: 2026-12-11 - Adoptado el diseño de épica [`arch-epic-seguimiento-en-vivo`](arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md) (`v1.1.0`, `status: final`) y su [`contract.yaml`](arch-epic-seguimiento-en-vivo/contract.yaml): decisiones `AD-29` a `AD-41`, once migraciones fijadas y siete códigos de error nuevos. Se consume sin redefinir los tipos de E02 ni los de E01.
- Decision: 2026-12-11 - Requisitos numerados `E05-REQ-01` a `E05-REQ-60` asignados al rebanar, porque cinco épicas ya citan requisitos por número y esta no tenía ninguno. Cada historia apunta a los suyos y el mapeo por capacidad vive en su tabla de `covers`.
- Decision: 2026-12-11 - Dos avisos de arranque separados: «no salió» es de `E02` (`E02-REQ-54`) y «salió y no reporta» es de esta épica (`E05-REQ-32`, `INV-3`). No hay chequeo paralelo en `E05`.
- Decision: 2026-12-11 - El normalizador es un módulo compartido (`packages/telemetry`), no un proceso: el push entra por `apps/api` y el barrido corre en `apps/worker` (`AD-30`). La descripción del ticket quedó corregida para que nadie construya un servicio que no existe.
- Decision: 2026-12-11 - Los parámetros que el dueño aún no firma se adoptan como configuración provisional y no bloquean ninguna historia: corredor 500 m y radio de parada 150 m (OQ-8), reconciliación 72 h (OQ-10), corralón 20:00 ± 90 min (OQ-12), cobertura mínima 80 % de celdas de 10 min (OQ-14) y retención 36 meses (OQ-15, piso de `INV-20`). Cambiarlos es edición de configuración (`AD-39`).
- Decision: 2026-12-11 - OQ-5 cerrada por el arquitecto: el teléfono reporta cada 60 s en movimiento y 300 s detenido, igual que el localizador, y nunca define presencia (`AD-31`); OQ-4 adoptado como `supervisor` únicamente (`AD-37`), ampliarlo es una lista de roles; OQ-2 se mantiene con la fecha operativa del punto y solo hay que decidirlo antes de la primera cadena que cruce la medianoche.
- Decision: 2026-12-11 - Cierre manual solo para `supervisor`: el automático deja `closed_by` nulo, `close_source = automatico` y ninguna fila en `dispatch_events`; su prueba son los `geofence_events`.
- Open question: A-6 — la medición del host sigue pendiente y **debe hacerse antes de cerrar la épica**: catorce días con el búfer de Traccar lleno, `docker stats` por servicio, `pg_database_size` de negocio y de telemetría, y latencia del barrido con cuarenta equipos simulados. Hasta entonces rige la estimación de 8 GB con 16 GB para compartir el host.
- Open question: la pantalla `/monitoreo` —mapa en vivo, jornada y alertas— no tiene diseño de épica: la `ux-system` fija paleta y patrones, y el despacho de `E02` aporta su `EXPERIENCE.md`, pero no existe flujo ni estado de pantalla para esta épica. Se ofrece a Sally en chat aparte antes de construir la historia 2.
- Decision: 2026-12-11 — Rebanado en cinco historias, una por costura del diseño, en orden 1 → 5: ingesta y puente; campo en vivo y flujo; geocercas y alertas; jornada y viaje en vivo; cierre y veredicto. La 1 prueba el camino más riesgoso (equipo → punto en base); la 3 va antes de la 4 porque la jornada solo muestra alertas y geocercas que existen; la 2 crea las tablas de geocercas y alertas aunque su comportamiento llegue en la 3, porque el `snapshot` del flujo declara ambas listas. No hay historia de preparación ni de despliegue: Traccar entra con la 1 y la entrega del stack se valida con la 5.
- Decision: 2026-12-13 — Cerrada en `done` con retrospectiva [`accepted-with-open-items`](epic-seguimiento-en-vivo-retrospective.md). La comprobación de cierre contrastó los 60 requisitos y las tres cláusulas de `Done when` contra el código, no contra los estados de las historias. `A-6` quedó medida aquí: 419 MiB del stack en reposo sobre 7.60 GiB de host, 806,400 puntos (14 días × 40 equipos × 1 punto por minuto) ≈ 317 MB con ≈ 412 bytes por punto, y 63.1 millones de puntos ≈ 26 GB al piso de 36 meses de retención; el búfer de Traccar y la latencia del barrido con cuarenta equipos quedan para el despliegue. Siguen abiertas con acción propia: el cierre por recuperación horaria que puede cerrar un viaje sin salida (H-27), la composición provisional de `/monitoreo`, el ticket del corralón en `epic-catalogos-operativos` y las decisiones sobre la hora que cierra el veredicto y la evidencia de geocerca desde un punto atrasado.

- Decision: 2026-12-14 — Reconciliada la redacción de `E05-REQ-51` con lo construido: el cierre automático exige la evidencia de salida (ventana de hoy con un segundo de tolerancia, o la salida que abre la ausencia vigente sin entrada intermedia hasta la histéresis) y la compuerta de `E05-REQ-53`. El trigger del `contract.yaml` ya lo declara; ningún cambio de comportamiento.
