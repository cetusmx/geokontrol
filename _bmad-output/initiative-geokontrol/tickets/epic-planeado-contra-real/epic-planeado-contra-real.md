---
type: epic
title: "E08: Planeado contra real"
parent: initiative-geokontrol
covers: [CAP-10]
okrs: [OKR-1]
invariants: [INV-7, INV-9, INV-10, INV-15]
sources:
  - "_bmad-output/initiative-geokontrol/initiative-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
companions:
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/prd-epic-planeado-contra-real/prd-epic-planeado-contra-real.md"
after: []
refined: true
risk: medium
status: done
---

# E08: Planeado contra real

## Description

Lo usan el dueño y el supervisor en solo lectura: abren cualquier viaje pasado y consulta en una sola vista precalculada (sin reprocesar historia ni llamar al operador — KR-1.1) el tiempo planeado contra el real por viaje y por pedido, la trayectoria real frente al corredor planeado (INV-10) diferenciando tráfico esperado de desvío, y el combustible atribuido marcado como reparto (INV-7) junto con el veredicto de continuidad (INV-9, AD-6).

Guardado del PRD para esta épica: la comparación es por viaje y por pedido; el tráfico del día se muestra como diferencia esperada, no como desvío.

## Outcome

El dueño (con el supervisor como lector equivalente) responde en menos de dos minutos qué pasó en cualquier viaje pasado en tiempo, desvío y combustible atribuido sin llamar a nadie (CAP-10, OKR-1).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
|---|---|---|---|---|---|---|---|
| OKR-1 / KR-1.1 | Tiempo para responder qué pasó en un viaje | Imposible sin llamar | ≤ 10 min | ≤ 2 min | ≤ 30 s | Prueba cronometrada semanal sobre cinco viajes al azar | `E08-S1`, `E08-S2` |

## Invariants

- **INV-7 — Consumo como reparto:** El sistema shall mostrar la atribución por viaje como reparto dentro del tramo entre cargas, nunca como medición directa.
- **INV-9 — Métrica incompleta marcada:** El sistema shall marcar toda métrica calculada sobre telemetría incompleta y no mostrarla como comparable a una completa.
- **INV-10 — Ruta planeada intacta:** IF llega un punto de la trayectoria real, THEN el sistema shall guardarlo aparte sin modificar la ruta planeada del viaje.
- **INV-15 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de una sola empresa.

## Requirements

- **E08-REQ-01 — Vista en Análisis:** El sistema shall ofrecer la vista Planeado contra real dentro de la sección Análisis.
- **E08-REQ-02 — Lectura del dueño:** El sistema shall permitir al dueño consultar la vista Planeado contra real en solo lectura.
- **E08-REQ-03 — Lectura del supervisor:** El sistema shall permitir al supervisor consultar la misma vista en solo lectura.
- **E08-REQ-04 — Rechazo a otros roles:** IF un Usuario con rol `vendedor` o `administrador` solicita la vista o su API, THEN el sistema shall rechazar la consulta.
- **E08-REQ-05 — Solo lectura:** El sistema shall no ofrecer acciones de edición sobre Viaje, telemetría, ruta planeada, Veredicto ni combustible desde la vista.
- **E08-REQ-06 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de la empresa desplegada ([INV-15](../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E08-REQ-07 — Viajes consultables:** El sistema shall listar los Viajes cerrados de la Unidad y fecha elegidas por `operational_date`, incluidos los Viajes solo de carga.
- **E08-REQ-08 — Selección por jornada o lista:** El sistema shall permitir elegir un Viaje desde la jornada de la Unidad o desde la lista de Viajes.
- **E08-REQ-09 — Ventana inicial:** WHEN el Usuario abre la vista sin filtros, el sistema shall mostrar los Viajes cerrados de hoy−6 a hoy inclusive por `operational_date` en `America/Mexico_City`.
- **E08-REQ-10 — Fechas anteriores:** El sistema shall permitir consultar Viajes cerrados de fechas anteriores dentro de la retención de telemetría de al menos tres años.
- **E08-REQ-11 — Cancelados y excluidos en lista:** IF un Viaje está cancelado o tiene Veredicto excluido, THEN el sistema shall mostrarlo marcado como no comparable con su motivo.
- **E08-REQ-12 — Viaje inexistente:** IF el Viaje solicitado no existe, THEN el sistema shall responder `404 TRIP_NOT_FOUND`.
- **E08-REQ-13 — Sin comparación multi-viaje:** El sistema shall limitar cada consulta a un Viaje y no generar comparación entre periodos ni entre Unidades.
- **E08-REQ-14 — Tiempo planeado:** El sistema shall mostrar la salida y el regreso planeados del Viaje desde la versión vigente de la ruta planeada de E02.
- **E08-REQ-15 — Ruta planeada intacta:** El sistema shall leer la versión vigente de `trip_planned_routes` sin modificarla ([INV-10](../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E08-REQ-16 — Tiempo real:** El sistema shall mostrar la salida y el regreso reales del Viaje con `started_at` de E02 y `closed_at` de E05.
- **E08-REQ-17 — Duración y diferencia:** El sistema shall mostrar duración planeada, duración real y diferencia firmada en minutos enteros, conservando segundos para auditoría.
- **E08-REQ-18 — Diferencia esperada:** El sistema shall etiquetar la diferencia de tiempo real contra planeado como «diferencia esperada», nunca como «desvío».
- **E08-REQ-19 — Nunca `created_at`:** El sistema shall comparar el plan contra el real entre `started_at` y `closed_at`, nunca contra `created_at`.
- **E08-REQ-20 — Tiempo incompleto:** IF falta `started_at`, `closed_at`, regreso planeado o ruta vigente, o `closed_at < started_at`, THEN el sistema shall marcar el tiempo incompleto.
- **E08-REQ-21 — Origen del cierre:** El sistema shall mostrar si el Viaje cerró de forma automática o manual, con autor, hora y motivo cuando sea manual.
- **E08-REQ-22 — Duración sin desglose:** El sistema shall no mostrar un desglose separado de tiempo de traslado ni de servicio o permanencia.
- **E08-REQ-23 — Paradas de entrega:** El sistema shall mostrar por cada parada de entrega el ETA planeado de E02 y sus Pedidos con folio del ERP y estado actual.
- **E08-REQ-24 — Arribo por geocerca E05:** El sistema shall tomar la hora real de arribo de la primera entrada a la geocerca de parada registrada por E05.
- **E08-REQ-25 — Diferencia por parada:** El sistema shall mostrar la diferencia firmada entre el arribo real y el ETA planeado de cada parada de entrega.
- **E08-REQ-26 — Evidencia E03 opcional:** WHERE exista un Evento de entrega de E03 para un Pedido, el sistema shall mostrar hora y canal de captura junto al arribo de E05.
- **E08-REQ-27 — E03 no requerida:** El sistema shall mostrar el detalle por Pedido con el arribo de E05 aunque no exista Evento de entrega de E03.
- **E08-REQ-28 — Sin arribo:** IF una parada de entrega no tiene entrada de geocerca de E05, THEN el sistema shall mostrarla como «sin arribo» sin inventar hora.
- **E08-REQ-29 — Pedido incompleto:** IF falta arribo o el Veredicto es incompleto, THEN el sistema shall marcar la métrica del Pedido como incompleta y no comparable ([INV-9](../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E08-REQ-30 — Paradas especiales:** El sistema shall mantener las paradas de gasolinera, comida y almacén dentro del tiempo y corredor del Viaje sin crear filas de Pedido.
- **E08-REQ-31 — Trayectoria real:** El sistema shall mostrar la trayectoria real del Viaje con los puntos guardados por E05, ordenados por hora de origen y con su fuente declarada.
- **E08-REQ-32 — Regla de corredor E05:** El sistema shall evaluar el corredor sobre puntos preferidos válidos con el ancho y la regla de E05 y el módulo compartido de geometría (`AD-10`).
- **E08-REQ-33 — Desvío geométrico:** WHEN la trayectoria real sale del corredor de forma sostenida, el sistema shall mostrar el desvío con distancia y tiempo fuera del corredor.
- **E08-REQ-34 — Diferencia separada del desvío:** El sistema shall mostrar la diferencia esperada de tiempo separada del desvío geométrico del corredor.
- **E08-REQ-35 — Sin ruta planeada:** IF el Viaje no tiene ruta planeada vigente, THEN el sistema shall mostrar la trayectoria real sin corredor y marcar la comparación incompleta.
- **E08-REQ-36 — Sin puntos válidos o suficientes:** IF el Viaje no tiene puntos suficientes para evaluar histéresis, THEN el sistema shall marcar el desvío del corredor como incompleto con su motivo.
- **E08-REQ-37 — Atribución leída de E04:** El sistema shall mostrar la atribución de combustible del Viaje leída de E04 sin recalcularla.
- **E08-REQ-38 — Reparto del tramo:** El sistema shall mostrar cada litro y costo atribuido como «reparto del tramo», nunca como medición directa ([INV-7](../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E08-REQ-39 — Litros, costo y tramos:** El sistema shall mostrar litros y costo atribuidos por Tramo de consumo y el total del Viaje cuando exista atribución guardada.
- **E08-REQ-40 — Sin atribución:** IF el Viaje no tiene atribución de combustible guardada, THEN el sistema shall mostrar «sin atribución» y no cero litros ni costo cero.
- **E08-REQ-41 — Atribución incompleta:** IF cualquier Tramo atribuido es incompleto, THEN el sistema shall mostrar la marca de incompleto de E04 y presentarla como no comparable ([INV-9](../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E08-REQ-42 — Veredicto guardado:** El sistema shall mostrar el Veredicto de continuidad guardado por E05 sin recalcularlo (`AD-6`).
- **E08-REQ-43 — Veredicto incompleto:** IF el Veredicto es incompleto, THEN el sistema shall mostrar «incompleto» con su motivo y no presentarlo como comparable ([INV-9](../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E08-REQ-44 — Veredicto excluido:** IF el Veredicto es excluido, THEN el sistema shall mostrar motivo, autor y hora; si el Viaje salió, mostrará sus datos marcados «no comparable».
- **E08-REQ-45 — Propagación de incompleto:** El sistema shall propagar la marca de incompleto a toda métrica del Viaje que dependa de telemetría incompleta.
- **E08-REQ-46 — Resumen materializado:** El sistema shall guardar un resumen materializado por Viaje con tiempos, desglose por Pedido, desvío, combustible, Veredicto y completitud por componente.
- **E08-REQ-47 — Lectura sin recálculo:** WHEN el Usuario abre un Viaje, el sistema shall servir el resumen materializado sin recalcular la historia de telemetría.
- **E08-REQ-48 — Cálculo en backend:** El sistema shall calcular el resumen materializado en el backend.
- **E08-REQ-49 — Lectura de fuentes:** El sistema shall no modificar telemetría, ruta planeada, Veredicto ni atribución de combustible al calcular el resumen.
- **E08-REQ-50 — Actualización previa al congelamiento:** WHILE el Veredicto o la atribución de combustible no estén congelados, WHEN cambian sus fuentes, el sistema shall recalcular la parte afectada.
- **E08-REQ-51 — Congelamiento por componentes:** WHEN el Veredicto se congela, el sistema shall fijar tiempo, Pedidos y desvío; el combustible se fija al congelarse sus Tramos.
- **E08-REQ-52 — Base para E06:** El sistema shall exponer en el módulo `análisis` una API de consulta por Viaje sobre el resumen materializado.
- **E08-REQ-53 — Lectura de E06:** El sistema shall permitir que E06 lea el resumen materializado y agregue periodos sin recalcular la comparación.
- **E08-REQ-54 — Insumos conservados:** El sistema shall conservar en el resumen Viaje, Unidad, fecha operativa, versión de ruta, Veredicto, motivos, Tramos usados y estado de congelamiento.
- **E08-REQ-55 (OKR-1) — Vista única precalculada:** El sistema shall reunir tiempo planeado contra real, desvío del corredor y combustible atribuido en una sola vista precalculada por Viaje.
- **E08-REQ-56 (OKR-1) — Respuesta sin llamar:** El sistema shall dejar disponible la respuesta de qué pasó en un Viaje pasado sin llamadas al operador ni trabajo manual.
- **E08-REQ-57 (OKR-1) — Sin reprocesar historia:** WHILE el dueño o el supervisor consultan un Viaje, el sistema shall servir la comparación desde el resumen materializado sin reprocesar la historia de telemetría.
- **E08-REQ-58 — Generación al cerrar:** WHEN un Viaje se cierra, el sistema shall generar o regenerar su resumen materializado sin esperar la primera consulta.
- **E08-REQ-59 — Backfill de retención:** WHEN el módulo `análisis` se despliega, el sistema shall generar los resúmenes de los Viajes cerrados dentro de la retención.
- **E08-REQ-60 — Resumen pendiente:** IF un Viaje consultado no tiene resumen materializado, THEN el sistema shall mostrar «resumen pendiente» sin calcularlo en la lectura.
- **E08-REQ-61 — Congelamiento de combustible:** El sistema shall congelar el combustible cuando sus Tramos se congelen y dejar «sin atribución» sin bloquear el congelamiento del resto.
- **E08-REQ-62 — Atribución en cálculo:** IF el Tramo aplicable está `sin_calcular` o en recálculo, THEN el sistema shall mostrar «atribución en cálculo» y no «sin atribución» ni cero.
- **E08-REQ-63 — Fecha operativa:** El sistema shall usar `trips.operational_date` para la selección por Unidad y fecha y para la ventana inicial de hoy−6 a hoy inclusive.
- **E08-REQ-64 — Fecha inválida:** IF la fecha es futura, inválida o anterior a la retención, THEN el sistema shall rechazar la consulta con `400 VALIDATION_ERROR`.
- **E08-REQ-65 — Viaje no cerrado:** IF el Viaje existe pero no está cerrado ni cancelado, THEN el sistema shall rechazar la consulta indicando que no es un Viaje pasado.
- **E08-REQ-66 — Lista vacía:** WHEN la Unidad y fecha no tienen Viajes cerrados, el sistema shall mostrar un estado vacío explícito con la Unidad y la fecha.
- **E08-REQ-67 — Sin ETA planeado:** IF una parada de entrega no tiene `eta_at`, THEN el sistema shall mostrar «sin ETA planeado» y marcar su comparación incompleta.
- **E08-REQ-68 — Sin veredicto:** IF el Viaje no tiene Veredicto guardado, THEN el sistema shall mostrar «sin veredicto (pendiente)» y no presentarlo como comparable.
- **E08-REQ-69 — Consulta por rango para E06:** El sistema shall permitir a E06 leer los resúmenes materializados de un rango de fechas sin recalcular la comparación.

## Done when

- En prueba cronometrada sobre cinco viajes pasados al azar, el dueño abre la ficha de viaje y responde tiempo planeado vs. real (por viaje y por pedido), desvío del corredor y combustible atribuido en ≤ 2 min Good / ≤ 10 min Passable (KR-1.1).
- Los viajes con telemetría incompleta muestran explícitamente su veredicto y advierten que la métrica no es comparable (INV-9).
- La vista lee resúmenes materializados sin recalcular la historia de telemetría al abrir la pantalla (AD-6).

## Boundaries

- Non-goal: No compara múltiples periodos ni múltiples unidades en serie histórica (pertenece a `epic-comparacion-historica`).
- Non-goal: No recalcula ni modifica puntos reales ni ruta planeada desde la pantalla de consulta.

## References

- [parent — _bmad-output/initiative-geokontrol/initiative-geokontrol.md, section Capabilities]
- [prd — _bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md, section Epic map (E08) y UJ-2]
- [prd-epic - _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/prd-epic-planeado-contra-real/prd-epic-planeado-contra-real.md, v1.0.0, 69 requisitos]
- [architecture — _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md, section Context and inherited invariants]

## Notes

- Decision: 2026-12-17 — Adoptado `prd-epic-planeado-contra-real` v1.0.0 (final) en E08 con 69 requisitos `E08-REQ-01`..`E08-REQ-69`, tres historias propuestas (`E08-S1`..`E08-S3`) y siete decisiones de producto cerradas (`E08-OQ-01`..`E08-OQ-07`), más los parches de revisión de comportamiento (generación y backfill del resumen, congelamiento por componentes, atribución en cálculo, `operational_date`, errores de fecha y viaje abierto, resumen pendiente, sin ETA planeado, sin veredicto y consulta por rango para E06): (01) el detalle por pedido usa arribos por geocerca de parada de E05 y, cuando exista, muestra también la hora y el canal del evento de entrega de E03, sin exigir E03; (02) la compuerta de traza real queda dura: `E08-S1` puede construirse pero no pasa a `done` hasta capturar en E07 Fase 1 una traza real completa (puntos del localizador, geocercas y versión de ruta vigente), guardarla como fixture y verificar de punta a punta sobre ella, además de los dobles; `E08` no se cierra sin esa captura; (03) cualquier viaje pasado cerrado se consulta por unidad y fecha o lista de viajes, con ventana inicial de últimos siete días calendario en America/Mexico_City ampliable hasta la retención de tres años, incluidos viajes de solo carga y marcando cancelados/excluidos como no comparables; (04) dueño y supervisor consultan la misma vista en solo lectura, vendedor y administrador no acceden; (05) el sistema no mide tráfico: la diferencia de tiempo real contra planeado se muestra como «diferencia esperada» y nunca como desvío, y el desvío es solo la salida geométrica sostenida del corredor con la regla y el ancho de E05; (06) el desglose es tiempo total del viaje (salida y regreso planeados contra `started_at` y `closed_at`) y arribo por parada o pedido (ETA planeado contra arribo real), sin separar traslado, servicio ni permanencia; (07) E08 deja en el módulo `analisis` un resumen materializado por viaje con su API de consulta y E06 lee y agrega periodos sin recalcular. La épica queda `refined: true` y sin preguntas de producto abiertas; quedan como compuertas o dependencias la captura real de E07 Fase 1, el contrato de E03 para la evidencia de entrega, el diseño UX de `/analisis` y la sincronización de los deltas al PRD padre y a la espina.
- Decision: 2026-12-14 — **La primera historia de esta épica se verifica contra una traza de telemetría real grabada, no solo contra dobles.** La retrospectiva de E05 dejó la lección: cuatro pases sobre la regla del cierre automático y todas las condiciones nuevas —la salida obligatoria, el arranque tardío, la histéresis de la entrada y su cadencia— las encontró la revisión o el constructor, nunca una prueba en verde, porque los dobles modelan el mundo ideal. Como E08 compara el plan contra la trayectoria real, arrastraría el mismo sesgo. Al refinar, la historia que sirve `GET /telemetry/trips/:id/track` y compone la comparación debe incluir: (a) la captura de una traza real de al menos un viaje completo, con puntos del localizador, eventos de geocerca y la versión de ruta vigente, guardada como fixture; (b) su verificación de punta a punta sobre esa traza, además de los dobles. La captura ocurre en la puerta Fase 1 de E07 (`hoja-de-instalacion.md`), junto con el reenvío real de Traccar que ya está diferido; hasta entonces la historia puede construirse, pero no cerrarse. Si al refinar se decide diferir la captura, hace falta una `Decision:` fechada que lo diga, no un olvido.

- Decision: 2026-12-17 — Corte aprobado por el dueño: tres entradas en el orden del mapa del PRD (8.1 ficha del viaje: tiempo, pedido, trayectoria y corredor; 8.2 combustible atribuido como reparto del tramo; 8.3 viajes no comparables, reconciliación y base para E06), con dependencias 8.1 tras E04/E05, 8.2 tras 8.1 y 8.3 tras 8.1 y 8.2. Las tres historias quedan refinadas con sus 69 requisitos cubiertos (8.1: 53, 8.2: 8 y 8.3: 12, compartiendo 06/43/56 según la matriz), sin techos de tamaño por archivo. 8.1 arrastra la compuerta dura de la traza real de E07 Fase 1 y la ruta positiva de E03 se verificará cuando exista su contrato.
- Decision: 2026-12-27 - Épica E08 cerrada en `done` por el dueño con retrospectiva `accepted-with-open-items` (`criteria: declared`, `epic-planeado-contra-real-retrospective.md`), historias `8.1`..`8.3` en `done`, `tickets.py trace` limpio `69/69` tras corregir el `context:` del plan `8.2`, fixture real de E07 capturado y coincidente con `device_fixture_exports`, y suite condicional `e08-analysis-trace-fixture.test.ts` ejecutada y en verde sin omisiones (API 52/52 archivos, 552/552 pruebas). Quedan abiertos no bloqueantes la prueba cronometrada `KR-1.1` sobre cinco viajes reales, el reencolado automático al insertar `delivery_events`, la nota cruzada en contrato E03 aplicada y la evaluación de mantenimiento del mapper/`builder.ts`/`AnalisisPage.tsx`.
