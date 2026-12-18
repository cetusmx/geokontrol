---
type: initiative
title: "Trazabilidad y ruteo verificable de entregas y combustible"
okrs: [OKR-1, OKR-2, OKR-3]
sources:
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
  - "_bmad-output/architecture-geokontrol/decisiones-tecnicas.md"
  - "_bmad-output/brief-geokontrol/brief-geokontrol.md"
  - "AGENTS.md"
companions:
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/architecture-geokontrol/decisiones-tecnicas.md"
  - "_bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/ux-system-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md"
risk: high
status: in-progress
---

# Trazabilidad y ruteo verificable de entregas y combustible

## Description

Geokontrol convierte cada salida de reparto de una ferretería de materiales para construcción (20 unidades, ~40 viajes diarios en un radio de 100 km con tramos sin señal) en un registro auditable de lo planeado contra lo ocurrido. Reconcilia el [PRD de la iniciativa](prd-geokontrol/prd-geokontrol.md), la [Espina de arquitectura](arch-spine-geokontrol/arch-spine-geokontrol.md), el [registro de decisiones técnicas](../architecture-geokontrol/decisiones-tecnicas.md), la [hoja de instalación de E07](E07-dispositivos/hoja-de-instalacion.md) y el [Sistema UX](ux-system-geokontrol/ux-system-geokontrol.md) ([DESIGN.md](ux-system-geokontrol/DESIGN.md) y [EXPERIENCE.md](ux-system-geokontrol/EXPERIENCE.md)).

## Outcome

El dueño y el supervisor responden por cualquier viaje en tiempo, desvío, combustible atribuido y presencia en corralón sin llamar al operador, comparando periodos automáticamente (OKR-1, OKR-2, OKR-3).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Children |
|---|---|---|---|---|---|---|---|
| OKR-1 / KR-1.1 | Tiempo para responder qué pasó en un viaje | Imposible sin llamar | ≤ 10 min | ≤ 2 min | ≤ 30 s | Prueba cronometrada semanal sobre cinco viajes al azar | E05, E08, E06 (habilitado por E01, E02) |
| OKR-1 / KR-1.2 | Viajes con telemetría y eventos completos | 0 % | 70 % | 90 % | 98 % | Veredicto de continuidad al cierre, mensual | E02, E03, E05 (y viajes de combustible E04) |
| OKR-2 / KR-2.1 | Comparación mensual de consumo por unidad contra su referencia sin trabajo manual | No existe | Una unidad, un mes | Todas las unidades con rastreador | Todas las unidades, todos los meses, con atribución por viaje | Informe generado por el sistema, mensual | E04, E06 |
| OKR-2 / KR-2.2 | Decisiones tomadas a partir de la comparación con efecto medido en el periodo siguiente | No hay dato del que decidir | Una decisión documentada | Tres decisiones con efecto medido | El efecto se sostiene dos periodos | Registro trimestral de decisiones de gerencia con métrica antes/después | E06 |
| OKR-3 / KR-3.1 | Unidades con mecanismo de localización reportando | 0 % | 80 % | 95 % | 100 % | Estado diario del dispositivo (puerta Fase 1 en E07: 10 de 10) | E05, E07 |
| OKR-3 / KR-3.2 | Noches con la unidad registrada en el corralón a la hora esperada | Desconocido | 90 % | 98 % | 100 % | Cruce diario de la geocerca del corralón (horario y tolerancia en OQ-12) | E05, E07 |

## Capabilities

| ID | Capability / Workstream | Owning Children | OKRs Moved |
|---|---|---|---|
| CAP-1 | Captura del pedido con punto verificado y primer tiempo estimado (E01) | epic-pedido-con-pin-verificado | OKR-1 |
| CAP-2 | Agrupación de pedidos por punto y asignación de paradas y viaje (E02) | epic-agrupacion-y-asignacion | OKR-1 |
| CAP-3 | Ejecución de la entrega con firma, nota de faltantes y cola offline (E03) | epic-entrega-firmada | OKR-1 |
| CAP-4 | Rastreo de la unidad con fuente variable normalizada (E05) | epic-seguimiento-en-vivo | OKR-1, OKR-3 |
| CAP-5 | Vigilancia del vehículo en tiempo, corredor y corralón (E05) | epic-seguimiento-en-vivo | OKR-1, OKR-3 |
| CAP-6 | Atribución de combustible por tramo entre cargas y por viaje (E04) | epic-combustible | OKR-2 |
| CAP-7 | Administración de dispositivos localizadores por IMEI/SIM y salud diaria (E07) | epic-dispositivos | OKR-3 |
| CAP-8 | Comparación histórica entre periodos y unidades contra referencia (E06) | epic-comparacion-historica | OKR-1, OKR-2 |
| CAP-9 | Vista operativa de mapa en vivo y jornada de la unidad (E05) | epic-seguimiento-en-vivo | OKR-1, OKR-3 |
| CAP-10 | Comparación planeado contra real de un viaje en tiempo, desvío y combustible (E08) | epic-planeado-contra-real | OKR-1 |
| CAP-11 | Administración de catálogos operativos: unidades, operadores, ayudantes, gasolineras, almacenes y parámetros de despacho (E09) | epic-catalogos-operativos | — (habilita OKR-1) |

## Invariants

- **INV-1 — Fuente declarada:** El sistema shall registrar en cada punto de telemetría la fuente que lo produjo.
- **INV-2 — Hora por fuente:** El sistema shall fechar cada punto con la hora del localizador o, si no lo hay, con la del teléfono corregida contra el servidor.
- **INV-3 — Aviso de arranque:** IF un viaje sale sin primer punto de telemetría, THEN el sistema shall avisar al supervisor y registrar su decisión con autor y hora.
- **INV-4 — El arribo no mueve el estado:** IF el sistema detecta un arribo por geocerca, THEN el sistema shall registrarlo como evidencia sin cambiar el estado del pedido.
- **INV-5 — Cierre trazable:** El sistema shall cerrar un viaje al regreso al corralón o al cierre manual del supervisor, registrando quién y cuándo.
- **INV-6 — Puntos atrasados sin ruido:** IF llega un lote de puntos atrasados, THEN el sistema shall insertarlos por su hora de origen sin tocar la posición viva ni disparar alertas.
- **INV-7 — Consumo como reparto:** El sistema shall mostrar la atribución por viaje como reparto dentro del tramo entre cargas, nunca como medición directa.
- **INV-8 — Evidencia con canal:** El sistema shall marcar cada evento de entrega con su canal de captura y el tipo de evidencia que lo respalda.
- **INV-9 — Métrica incompleta marcada:** El sistema shall marcar toda métrica calculada sobre telemetría incompleta y no mostrarla como comparable a una completa.
- **INV-10 — Ruta planeada intacta:** IF llega un punto de la trayectoria real, THEN el sistema shall guardarlo aparte sin modificar la ruta planeada del viaje.
- **INV-11 — Ruteo solo por el backend:** Solo el backend shall consultar el servicio de ruteo.
- **INV-12 — Pin capturado una vez:** El sistema shall persistir las coordenadas de un punto de entrega una sola vez, sin volver a geocodificarlas en cada despacho.
- **INV-13 — ETA y alertas en el backend:** El backend shall calcular el tiempo estimado y las alertas de demora, nunca el dispositivo.
- **INV-14 — Cola offline:** El dispositivo shall encolar puntos y eventos sin conexión y sincronizarlos al recuperarla.
- **INV-15 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de una sola empresa.
- **INV-16 — Firma inmutable:** El sistema shall permitir corregir una firma solo mientras se captura, nunca después de guardada.
- **INV-17 — Punto de telemetría inmutable:** El sistema shall no permitir editar ni borrar un punto de telemetría ya almacenado.
- **INV-18 — Sin fechas retroactivas:** El sistema shall no permitir registrar una carga ni un cierre con fecha anterior a su captura.
- **INV-19 — Se corrige la persona, no la unidad:** IF se corrige la tripulación de un viaje, THEN el sistema shall aceptarlo solo si la unidad no cambia, con autor, hora y valores.
- **INV-20 — Retención de telemetría:** El sistema shall conservar cada punto de telemetría al menos tres años desde su captura, sin eliminarlo antes.
<!-- INV-21 retirada el 2026-12-08 por decisión del dueño: cada viaje sale y vuelve al centro de distribución, así que no existe la cadena de viajes que la regla suponía. -->

## Done when

- Un evaluador abre cualquier viaje de la semana anterior y responde tiempo, desvío y combustible atribuido en ≤ 2 min Good / ≤ 10 min Passable sin llamar al operador (OKR-1 / KR-1.1, INV-10).
- Al cierre mensual, ≥ 90 % Good (≥ 70 % Passable) de los viajes alcanzan veredicto de continuidad completo sin depender de cierre manual excesivo (OKR-1 / KR-1.2, INV-5, INV-9).
- El sistema genera sin trabajo manual el informe mensual de consumo por unidad contra su referencia con atribución por tramo (OKR-2 / KR-2.1, INV-7) y sostiene la comparación histórica de decisiones (OKR-2 / KR-2.2).
- La flota reporta en ≥ 95 % Good (≥ 80 % Passable; 10 de 10 en Fase 1 de E07) y registra ≥ 98 % Good (≥ 90 % Passable) de noches en corralón con alerta por tablero al arrancar sin telemetría (OKR-3 / KR-3.1, KR-3.2, INV-3).
- Todos los invariantes INV-1 a INV-20 y reglas arquitectónicas AD-1 a AD-19 pasan verificación integrada de extremo a extremo.

## Boundaries

- Non-goal: Cobro y facturación (permanecen en el ERP de la empresa).
- Non-goal: Asignación automática de viajes sin decisión del supervisor.
- Non-goal: Portal o notificación directa al cliente final en v1 (diferido después de v1).
- Non-goal: Flotas subcontratadas o personal tercerizado en v1 (diferido después de v1).
- Non-goal: Multiempresa en una sola base de datos (reemplazado el 2026-12-06 por D-9 / AD-1: una instalación VPS aislada por empresa).
- Non-goal: Canales externos de alerta al supervisor como SMS, correo o push (cerrado el 2026-12-05 por D-8: avisos solo por tablero).
- Touch point: ERP de la empresa — provee folio de venta como clave externa (admitiendo repetición en entregas parciales) sin replicar cobros; owner: epic-pedido-con-pin-verificado (E01).
- Touch point: Google Maps Platform — mapa visual y captura única del pin de entrega; owner: epic-pedido-con-pin-verificado (E01) y epic-seguimiento-en-vivo (E05).
- Touch point: Servicio de ruteo autoalojado (OSRM) — ruta, distancia y ETA internos con reconstrucción mensual fuera de línea en `infra/`; owner: epic-pedido-con-pin-verificado (E01), epic-agrupacion-y-asignacion (E02) y epic-seguimiento-en-vivo (E05).
- Touch point: Puente de protocolo (Traccar) — decodificación Teltonika FMC130 MCIB0 con búfer de 14 días; owner: epic-seguimiento-en-vivo (E05) y epic-dispositivos (E07).
- Touch point: Teléfono del operador — captura de firma, evidencia y respaldo de posición sin cobertura; owner: epic-entrega-firmada (E03) y epic-seguimiento-en-vivo (E05).

## References

- [prd — _bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md, section Capabilities Matrix y Epic map]
- [architecture — _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md, section Invariants and decisions]
- [decisions — _bmad-output/architecture-geokontrol/decisiones-tecnicas.md, section Lo que decidiste en la conversación]
- [brief — _bmad-output/brief-geokontrol/brief-geokontrol.md, section Scope]
- [checklist — _bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md, section Puerta entre fases]
- [ux-system — _bmad-output/initiative-geokontrol/ux-system-geokontrol/ux-system-geokontrol.md, section Information architecture]
- [design-system — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md, section Colors and Components]
- [experience — _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md, section Information Architecture and State Patterns]

## Notes

- Decision: 2026-12-06 — Alcance MVP fijo en las 8 épicas (E01..E08) del mapa del PRD con orden de arranque `E01 → E02 → E05 → E04 → E08 → E06` y `E03`/`E07` en paralelo según capacidad.
- Decision: 2026-12-06 — Venta a otra distribuidora resuelta por despliegue físico por empresa (D-9 / AD-1), cumpliendo INV-15 sin columna ni filtro de empresa en la base de datos.
- Decision: 2026-12-05 — OQ-7 cerrada por D-8 (avisos solo en tablero, sin SMS/correo/push) y OQ-9 cerrada por D-1..D-7 (FMC130 MCIB0 + Traccar búfer 14 días + normalizador Node.js + SIM 100 MB reporte 60/300 s).
- Decision: 2026-12-06 — Corte de épicas aprobado con: E01 como dueño de la base compartida (monorepo, Docker Compose, PostgreSQL, OSRM, auth); E05 como dueño de Traccar, worker normalizador y resolución base IMEI→unidad (con E07 esperando a E05); E03 esperando a E05 para conectar la cola offline del teléfono al normalizador único (AD-8) y conservando la captura en mostrador; E08 como prerrequisito explícito de E06 sobre el módulo compartido `análisis`.
- Decision: 2026-12-06 — Carpeta [`brief-geokontrol`](../brief-geokontrol/brief-geokontrol.md) permanece en su ubicación actual para preservar los enlaces de `prd-geokontrol.md`.
- Decision: 2026-12-06 — Adoptado Sistema UX (`ux-system-geokontrol`, `DESIGN.md`, `EXPERIENCE.md`) sobre Tailwind CSS con paleta Cartografía Táctica (Modo Día y Noche), proporción web 40/60, menú ocultable en Supervisor/Dueño, patrón Maestro-Detalle y logotipo corporativo diferido (marca tipográfica temporal *Geokontrol*).
- Decision: 2026-12-06 — OQ-3 cerrada por el dueño: un folio admite entregas parciales y corrección por error de captura, pero un error en la ubicación obliga a cancelar y recapturar; el vendedor cancela directo (`cancelado`, con aviso en tablero al supervisor sin intervención) solo antes de la asignación (`capturado`), y si ya fue asignado solicita la cancelación para que el supervisor la concluya y reorganice el viaje. Además, E01 guarda historial de puntos de entrega verificados por cliente y permite ver/vincular compras previas del mismo cliente en el día al mismo punto como entrega conjunta sugerida (decisión final de viaje del supervisor en E02 por capacidad de carga).
- Open question: Confirmar con el dueño las bandas Passable/Good/Excellent propuestas por el PM en OKR-1..OKR-3 (salvo la puerta Fase 1 de E07 ya confirmada en `hoja-de-instalacion.md`).
- Decision: 2026-12-06 — OQ-13 / A-4 resuelta por el dueño y el arquitecto (D-11 / AD-14): sesión web opaca en PostgreSQL con cookie `HttpOnly` (`SameSite=Lax`, `Secure`), expiración de 12 h por inactividad (*sliding*) y tope de 7 días, revocación inmediata ante baja/cambio de rol/reseteo, `username` único con hash `scrypt` (o `argon2id`) y cuatro roles web fijos: `vendedor` (exclusivo captura/edición/cancelación de pedidos en E01), `supervisor` (operación E02/E03-mostrador/E04/E05/E07), `dueño` (solo lectura operativa y auditoría E05/E06/E08) y `administrador` (gestión de cuentas, roles, reseteo temporal con `must_change_password` y datos de empresa AD-1, sin permisos operativos ni de auditoría y protegido contra desactivar al último administrador activo; primer administrador sembrado por CLI en `infra/`). Operador móvil mantiene autenticación por dispositivo (AD-5).
- Decision: 2026-12-08 — OQ-1 cerrada por el dueño: dos pines a 30 m o menos pertenecen a la misma parada, con confirmación del supervisor; la parada nunca se crea sola.
- Open question: OQ-6 (ventana para corregir tripulación ya ocurrida — dueño, antes de E03).
- Decision: 2026-12-14 — OQ-11 cerrada por el dueño (opción D): la referencia de cada unidad la fija gerencia y la administra el administrador desde el catálogo de unidades (el dueño solo consulta métricas y vista global); el promedio de la flota es contexto calculado por el sistema y no es la vara. Se guarda en L/100 km y se muestra en km/L con una sola conversión; cada comparación conserva la referencia usada; sin referencia la unidad se marca y su comparación queda incompleta (`INV-9`). Registrado en el PRD y en `epic-combustible`; queda lista para refinar E04.
- Open question: OQ-2, OQ-4, OQ-5 (confirmar frecuencia del teléfono frente a 60/300 s del localizador), OQ-8, OQ-10, OQ-12, OQ-14, OQ-15 y A-6 (tamaño medido del VPS — dueño/arquitecto, antes de E05).
- Decision: 2026-12-07 — Adoptado `prd-epic-pedido-con-pin-verificado.md` (`v1.2.0`) en E01 sin cambios a invariantes, OKRs ni decisiones AD; al abrir `E02` (`epic-agrupacion-y-asignacion`) y `E05` (`epic-seguimiento-en-vivo`), sincronizar los ajustes de `Changes to the parent` del PRD de la iniciativa (`updated: 2026-12-07`).
- Decision: 2026-12-09 — Sincronizados al abrir `E02` los ajustes de `Changes to the parent` de su PRD de épica (`v1.3.0`): `INV-21` retirada de este ticket y del PRD (cada viaje sale y vuelve al centro), sustantivo `Almacén` agregado, y ya vigentes del 2026-12-08 los sustantivos Envío/Gasolinera/Parada de comida, el estado `cancelado` del viaje, el corredor de la ruta planeada y la jornada de la unidad.
- Decision: 2026-12-09 — Cerradas con el dueño las preguntas del cierre UX de E02: color por envío con paleta fija de hasta seis colores, nunca ligado al cliente (`E02-REQ-07`/`08` reescritos); plazo del armado de veinte minutos de inactividad configurable por empresa (OQ-UX-01; `E02-REQ-52`/`53`); aviso del viaje asignado sin arrancar detectado y mostrado por E02 veinte minutos tras la hora de salida, sin chequeo paralelo en E05 (OQ-UX-02; `E02-REQ-54`).
- Decision: 2026-12-09 — Creada `epic-catalogos-operativos` (E09, CAP-11) por decisión del dueño: el alta de unidades, operadores, ayudantes, gasolineras y almacenes (pin, nombre, 30 min configurables por almacén) y los parámetros de empresa del despacho (tiempo de servicio por parada, plazo de la reserva) viven en E09; `E02` solo los consume y `epic-seguimiento-en-vivo` pasa a esperar el catálogo de unidades/operadores de E09.
- Decision: 2026-12-10 — Orden de continuación acordado con el dueño al cerrar `E02`: primero `epic-catalogos-operativos` (E09), porque es la épica más barata, no tiene preguntas abiertas propias y libera los catálogos con los que el despacho opera de verdad; después `epic-seguimiento-en-vivo` (E05), que desbloquea E03, E04, E06, E07 y E08. El orden de la tabla ya lo refleja y no se toca. Antes de refinar E05 hay que cerrar con el dueño y el arquitecto OQ-2, OQ-4, OQ-5, OQ-8, OQ-10, OQ-12, OQ-14, OQ-15 y A-6.
- Decision: 2026-12-10 — `E02` cerrada en `done` con retrospectiva `accepted-with-open-items` y dos registros de decisión escritos en `docs/decisions/`. Quedan dos deudas fuera del código entregado: el arquitecto debe declarar en `contract.yaml` los desvíos que la API ya expone (`SHIPMENT_CHANGED` en la conclusión y en la edición de paradas, `shipmentIds` en `TripStop`, `GET /dispatch/crew-availability` y el `400 VALIDATION_ERROR` del cursor), y UX debe alinear `EXPERIENCE.md` con `Registrar salida` y sin `+ Nuevo viaje`. La siguiente épica sigue siendo `epic-catalogos-operativos` (E09).
- Decision: 2026-12-11 - `E09` (`epic-catalogos-operativos`) cerrada en `done` con sus cinco entradas: las historias 9.1 a 9.3 y los dos bugs de costura de su retrospectiva (9.4, viaje guardado que el parametro reescribia; 9.5, tripulacion sin corregir con un miembro desactivado). El chequeo de cierre paso contra la evidencia de implementacion, no contra estados de hijos: 26 de 26 requisitos, `INV-15` con el conjunto exacto de columnas, `OKR-1` por `E09-REQ-15` y las tres clausulas de `Done when` con prueba, con las suites en verde (web 132, API 102 y 15 de integracion contra PostgreSQL 18). El veredicto `accepted-with-open-items` queda superado por los dos arreglos; las acciones 3 a 11 y 14 a 16 siguen diferidas en `deferred-work.md`. La siguiente epica sigue siendo `epic-seguimiento-en-vivo` (E05), que solo espera cerrar OQ-2, OQ-4, OQ-5, OQ-8, OQ-10, OQ-12, OQ-14, OQ-15 y A-6 con el dueno y el arquitecto.
- Decision: 2026-12-13 — `E05` (`epic-seguimiento-en-vivo`) cerrada en `done` con retrospectiva `accepted-with-open-items`, con la comprobación de cierre hecha contra el código (60 de 60 requisitos y las tres cláusulas de `Done when`) y `A-6` medida en la parte que el entorno permite: 419 MiB del stack en reposo sobre 7.60 GiB de host y ≈ 26 GB de disco al piso de 36 meses de retención de telemetría.
- Decision: 2026-12-13 — Abierta en `_bmad-output/backlog/` la tanda de saneamiento de la deuda de E05, en este orden de construcción: (1) `story-cierre-automatico-exige-salida` (el cierre fantasma, H-27); (2) `story-corralon-y-parametros-del-seguimiento` (el hueco que E09 no cubrió); (3) `story-reconciliar-contrato-del-seguimiento` (los cuatro desvíos propios y los dos heredados de E02); (4) `story-validacion-de-sesion-compartida` (la doble validación de sesión); (5) `story-refactor-modulos-y-suite-del-seguimiento` (el refactor que E09 propuso tres veces). Viven en `backlog/` y no en E09 para no reabrir una épica cerrada; el refactor va al final para no rebasar los parches.
- Decision: 2026-12-13 — Regla de cierre adoptada con el dueño: ninguna épica se cierra con deuda que no tenga ticket que la posea o una `Decision:` fechada que la levante; `deferred-work.md` deja de ser un depósito y pasa a ser el índice de lo que ya tiene dueño. Fuera de la tanda quedan, por necesitar decisión del dueño o del arquitecto, la hora que cierra el veredicto (H-28) y la evidencia de geocerca desde un punto atrasado (H-32); del lado de la interfaz, `H-29` —el arranque del viaje no llega al tablero— queda como sexto candidato.
- Decision: 2026-12-14 — Cerrada la cadena del cierre automático con tres tickets (`story-cierre-automatico-exige-salida`, `story-cierre-automatico-arranque-tardio`, `story-cierre-ausencia-con-histeteresis`). Cuatro pases destaparon una condición nueva cada uno —la salida obligatoria, el arranque tardío, la histéresis y su cadencia— y ninguna la encontró una prueba en verde: las halló la revisión o el constructor. De ahí la decisión adoptada con el dueño para `epic-planeado-contra-real` (E08): su primera historia se verifica contra una traza de telemetría real grabada, no solo contra dobles, y la captura ocurre en la puerta Fase 1 de E07 junto con el reenvío real de Traccar. a 9.3 y los dos bugs de costura de su retrospectiva (9.4, viaje guardado que el parametro reescribia; 9.5, tripulacion sin corregir con un miembro desactivado). El chequeo de cierre paso contra la evidencia de implementacion, no contra estados de hijos: 26 de 26 requisitos, `INV-15` con el conjunto exacto de columnas, `OKR-1` por `E09-REQ-15` y las tres clausulas de `Done when` con prueba, con las suites en verde (web 132, API 102 y 15 de integracion contra PostgreSQL 18). El veredicto `accepted-with-open-items` queda superado por los dos arreglos; las acciones 3 a 11 y 14 a 16 siguen diferidas en `deferred-work.md`. La siguiente epica sigue siendo `epic-seguimiento-en-vivo` (E05), que solo espera cerrar OQ-2, OQ-4, OQ-5, OQ-8, OQ-10, OQ-12, OQ-14, OQ-15 y A-6 con el dueno y el arquitecto.

- Decision: 2026-12-14 — El refactor de E05 se divide en seis tickets con umbrales numéricos y verificación propia, y el ticket paraguas se marca `dropped`: (1) `story-refactor-geocercas-por-responsabilidad` (geofences.ts ≤ 400 líneas, módulos ≤ 400); (2) `story-refactor-trabajos-del-worker-por-archivo` (un archivo por trabajo, candado único); (3) `story-refactor-jornada-por-fuente` (funciones ≤ 100 líneas); (4) `story-refactor-pantalla-monitoreo-por-panel` (página ≤ 500, paneles ≤ 400); (5) `story-refactor-lector-unico-de-ajustes` (un lector y una política de respaldo); (6) `story-refactor-suite-de-api-por-area` (archivos ≤ 2,500 líneas, cada uno corre solo, API ≥ 297 pruebas). Orden recomendado: 1 y 2 pueden ir en cualquier orden; 5 va después de ambas porque toca sus archivos; 3, 4 y 6 son independientes.

- Decision: 2026-12-14 — Cerrada H-28 (hora que cierra el veredicto), opción A: el cierre manual sin `closedAt` usa la `origin_time` de la última `entrada` al corralón posterior a `started_at` y no posterior a `now()`, o `now()` si no hay ninguna; la hora explícita manda. Ticket `_bmad-output/backlog/story-hora-del-cierre-manual-por-evidencia.md`. La idea del dueño de un cierre disparado por el operador desde la app se registró como pregunta abierta de E03, fuera del alcance de esta decisión.
- Decision: 2026-12-14 — Cerrada H-32 (evidencia de geocerca desde un punto atrasado), opción B: el punto atrasado evalúa solo el corralón, deriva la permanencia de los puntos preferidos guardados y escribe únicamente la fila `entrada`, sin posición viva, `seq`, alertas ni estado. Ticket `_bmad-output/backlog/story-evidencia-de-corralon-desde-punto-atrasado.md`; la entrada de `deferred-work.md` queda resuelta.

- Decision: 2026-12-14 — Respuestas del dueño a las siete preguntas del PRD de épica de E04 (para que John cierre E04-OQ-01..07): (01) la salida a cargar usa el viaje sin entregas con parada de gasolinera única de E02 y su ciclo normal; la parada de gasolinera puede ir en cualquier posición de un viaje con entregas; capturar una carga no exige viaje previo y todas las cargas se registran. (02) Odómetro fuera de captura, cálculo y PRD; kilómetros por Traccar; OSRM solo para ruta planeada y desvíos. Método de tanque lleno: marca de «lleno» en la captura; tramo entre dos llenos consecutivos; parciales se acumulan; litros del tramo = parciales + llena que cierra; un lleno a mitad de viaje parte el viaje por tiempo con telemetría. (03) Viajes de la unidad con arranque dentro del tramo, todos los tipos incluidos los de carga; km por viaje de la telemetría y reparto proporcional; huecos estimados con OSRM entre los puntos reales que los flanquean (opción A), marcados como estimados. (04) Captura por el supervisor; litros, costo MXN y marca de lleno obligatorios; foto de comprobante y nota opcionales; hora de captura sin retrofechar; corrección con autor y hora que recalcula. (05) Comparación por tramo en km/L contra la referencia; promedio de flota ponderado por km como contexto; supervisor captura y consulta, dueño solo lectura. (06) El tramo hereda la ventana de reconciliación de los veredictos (verdict_reconciliation_hours, 72 h por defecto) y recalcula con puntos atrasados hasta el congelamiento; el tramo incompleto se calcula y muestra con su píldora, no es comparable (INV-9) y queda fuera del promedio de flota. (07) E04 apunta al sustrato de Excellent; la medición mensual y la banda son de E06.

- Decision: 2026-12-16 - `E04` (`epic-combustible`) cerrada en `done` con retrospectiva `accepted-with-open-items` y tres ADR escritos en `docs/decisions/`; sus cuatro historias 4.1 a 4.4 están en `done`, el fix-now de la retro quedó aplicado (`7549655`, cerrado en `d82d0b4`) y la deuda abierta se repartió en 12 tickets de `_bmad-output/backlog/` (9 refinados para construir y 3 esperando decisión de arquitectura/producto), con `deferred-work.md` depurado y enlazado a cada ticket.

- Decision: 2026-12-17 — Adoptado `prd-epic-planeado-contra-real` v1.0.0 (final) en E08 (`refined: true`), con 69 requisitos y siete decisiones de producto cerradas: detalle por pedido con arribo de geocerca de E05 más evento de entrega de E03 cuando exista; compuerta dura de traza real capturada en E07 Fase 1 para cerrar `E08-S1` y la épica; consulta de cualquier viaje pasado cerrado con ventana inicial de siete días ampliable a la retención, incluidos viajes de solo carga y marcando cancelados/excluidos como no comparables; lectura por dueño y supervisor en solo lectura; diferencia de tiempo como «diferencia esperada» separada del desvío geométrico del corredor con la regla de E05; desglose por viaje total y arribo por parada o pedido; y base de resumen materializado por viaje con API en el módulo `analisis` para que E06 agregue periodos sin recalcular. Quedan como compuertas o dependencias la captura real de E07 Fase 1, el contrato de E03 para la evidencia de entrega, el diseño UX de `/analisis` y la sincronización de los deltas al PRD padre y a la espina.

- Decision: 2026-12-17 — Adoptado `prd-epic-dispositivos` v1.0.0 (final) en E07 (`refined: true`), con 112 requisitos y catorce decisiones de producto cerradas: salud con última conexión, último fix válido, voltaje e ignición, velocidad km/h, firmware, SIM ICCID/estado y metadatos de instalación, refresco 30–60 s al abrir la vista y sin saldo ni recarga; alta por lote con escaneo, excepción manual marcada, MCIB0 obligatorio, lote parcial, duplicados rechazados y reasignación confirmada por repuesto sin partir la historia de la unidad (AD-2); línea diaria de 24 h móviles al cierre configurable 20:00 `America/Mexico_City`, vacía explícita, escalamiento al segundo día con aviso en tablero para supervisor y dueño, acuse obligatorio del supervisor con autor y hora y dueño en solo lectura, sin canales externos (D-8); evidencia obligatoria de montaje y fusible visible para supervisor y dueño; roles supervisor administra, dueño lee y vendedor/administrador rechazados; verificación en sitio automática con voltaje y firmware guardados por E07 y radio de ciudad configurable de 100 km por defecto; puerta Fase 1 con semáforo de las tres señales para supervisor y dueño; y fixture JSON versionado de un viaje cerrado completo —puntos del localizador, eventos de geocerca, versión de ruta vigente y metadatos, sin sobres crudos de Traccar— exportado desde E07 para desbloquear el cierre de `E08-S1` y de `E08`. Quedan como compuertas no bloqueantes el diseño técnico/contrato de E07, el `EXPERIENCE.md` de `/dispositivos`, la definición de la tanda para Fase 2+, la reconciliación de puntos atrasados en la línea diaria, la captura real del fixture en Fase 1 y la sincronización de los deltas al PRD padre y a la espina.
