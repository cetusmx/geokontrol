---
id: 1
type: story
title: "Ficha del viaje: tiempo, pedido, trayectoria y corredor"
parent: epic-planeado-contra-real
covers: [E08-REQ-01, E08-REQ-02, E08-REQ-03, E08-REQ-04, E08-REQ-05, E08-REQ-06, E08-REQ-07, E08-REQ-08, E08-REQ-09, E08-REQ-10, E08-REQ-12, E08-REQ-13, E08-REQ-14, E08-REQ-15, E08-REQ-16, E08-REQ-17, E08-REQ-18, E08-REQ-19, E08-REQ-20, E08-REQ-21, E08-REQ-22, E08-REQ-23, E08-REQ-24, E08-REQ-25, E08-REQ-26, E08-REQ-27, E08-REQ-28, E08-REQ-29, E08-REQ-30, E08-REQ-31, E08-REQ-32, E08-REQ-33, E08-REQ-34, E08-REQ-35, E08-REQ-36, E08-REQ-42, E08-REQ-43, E08-REQ-45, E08-REQ-46, E08-REQ-47, E08-REQ-48, E08-REQ-49, E08-REQ-55, E08-REQ-56, E08-REQ-57, E08-REQ-58, E08-REQ-59, E08-REQ-60, E08-REQ-63, E08-REQ-64, E08-REQ-65, E08-REQ-66, E08-REQ-67]
okrs: [OKR-1]
invariants: [INV-9, INV-10, INV-15]
context: [
  _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/epic-planeado-contra-real.md,
  _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/prd-epic-planeado-contra-real/prd-epic-planeado-contra-real.md,
  _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/arch-epic-planeado-contra-real.md,
  _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/contract.yaml,
  _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/ux-epic-planeado-contra-real/EXPERIENCE.md,
  "_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/ux-epic-planeado-contra-real/mockups/analisis-1.html",
  "_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md",
  "_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md",
  "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md",
  "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml",
  "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml",
  "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml"
]
after: ["epic-combustible", "epic-seguimiento-en-vivo"]
refined: true
hitl: false
risk: high
---

# Ficha del viaje: tiempo, pedido, trayectoria y corredor

## Description

Dueño y supervisor abren en Análisis un viaje pasado cerrado desde la jornada o la lista por fecha operativa y leen, desde el resumen materializado, tiempo planeado contra real con la diferencia esperada, pedidos y paradas con arribo de E05 y evidencia E03 opcional, trayectoria contra corredor con el desvío geométrico separado y el veredicto guardado; es la primera historia de E08 y arrastra la compuerta dura de la traza real de E07 Fase 1.

## Requirements

- **E08-REQ-01 — Vista en Análisis:** El sistema shall ofrecer la vista Planeado contra real dentro de la sección Análisis.
- **E08-REQ-02 — Lectura del dueño:** El sistema shall permitir al dueño consultar la vista Planeado contra real en solo lectura.
- **E08-REQ-03 — Lectura del supervisor:** El sistema shall permitir al supervisor consultar la misma vista en solo lectura.
- **E08-REQ-04 — Rechazo a otros roles:** IF un Usuario con rol `vendedor` o `administrador` solicita la vista o su API, THEN el sistema shall rechazar la consulta.
- **E08-REQ-05 — Solo lectura:** El sistema shall no ofrecer acciones de edición sobre Viaje, telemetría, ruta planeada, Veredicto ni combustible desde la vista.
- **E08-REQ-06 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de la empresa desplegada ([INV-15](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E08-REQ-07 — Viajes consultables:** El sistema shall listar los Viajes cerrados de la Unidad y fecha elegidas por `operational_date`, incluidos los Viajes solo de carga.
- **E08-REQ-08 — Selección por jornada o lista:** El sistema shall permitir elegir un Viaje desde la jornada de la Unidad o desde la lista de Viajes.
- **E08-REQ-09 — Ventana inicial:** WHEN el Usuario abre la vista sin filtros, el sistema shall mostrar los Viajes cerrados de hoy−6 a hoy inclusive por `operational_date` en `America/Mexico_City`.
- **E08-REQ-10 — Fechas anteriores:** El sistema shall permitir consultar Viajes cerrados de fechas anteriores dentro de la retención de telemetría de al menos tres años.
- **E08-REQ-12 — Viaje inexistente:** IF el Viaje solicitado no existe, THEN el sistema shall responder `404 TRIP_NOT_FOUND`.
- **E08-REQ-13 — Sin comparación multi-viaje:** El sistema shall limitar cada consulta a un Viaje y no generar comparación entre periodos ni entre Unidades.
- **E08-REQ-14 — Tiempo planeado:** El sistema shall mostrar la salida y el regreso planeados del Viaje desde la versión vigente de la ruta planeada de E02.
- **E08-REQ-15 — Ruta planeada intacta:** El sistema shall leer la versión vigente de `trip_planned_routes` sin modificarla ([INV-10](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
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
- **E08-REQ-29 — Pedido incompleto:** IF falta arribo o el Veredicto es incompleto, THEN el sistema shall marcar la métrica del Pedido como incompleta y no comparable ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E08-REQ-30 — Paradas especiales:** El sistema shall mantener las paradas de gasolinera, comida y almacén dentro del tiempo y corredor del Viaje sin crear filas de Pedido.
- **E08-REQ-31 — Trayectoria real:** El sistema shall mostrar la trayectoria real del Viaje con los puntos guardados por E05, ordenados por hora de origen y con su fuente declarada.
- **E08-REQ-32 — Regla de corredor E05:** El sistema shall evaluar el corredor sobre puntos preferidos válidos con el ancho y la regla de E05 y el módulo compartido de geometría (`AD-10`).
- **E08-REQ-33 — Desvío geométrico:** WHEN la trayectoria real sale del corredor de forma sostenida, el sistema shall mostrar el desvío con distancia y tiempo fuera del corredor.
- **E08-REQ-34 — Diferencia separada del desvío:** El sistema shall mostrar la diferencia esperada de tiempo separada del desvío geométrico del corredor.
- **E08-REQ-35 — Sin ruta planeada:** IF el Viaje no tiene ruta planeada vigente, THEN el sistema shall mostrar la trayectoria real sin corredor y marcar la comparación incompleta.
- **E08-REQ-36 — Sin puntos válidos o suficientes:** IF el Viaje no tiene puntos suficientes para evaluar histéresis, THEN el sistema shall marcar el desvío del corredor como incompleto con su motivo.
- **E08-REQ-42 — Veredicto guardado:** El sistema shall mostrar el Veredicto de continuidad guardado por E05 sin recalcularlo (`AD-6`).
- **E08-REQ-43 — Veredicto incompleto:** IF el Veredicto es incompleto, THEN el sistema shall mostrar «incompleto» con su motivo y no presentarlo como comparable ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E08-REQ-45 — Propagación de incompleto:** El sistema shall propagar la marca de incompleto a toda métrica del Viaje que dependa de telemetría incompleta.
- **E08-REQ-46 — Resumen materializado:** El sistema shall guardar un resumen materializado por Viaje con tiempos, desglose por Pedido, desvío, combustible, Veredicto y completitud por componente.
- **E08-REQ-47 — Lectura sin recálculo:** WHEN el Usuario abre un Viaje, el sistema shall servir el resumen materializado sin recalcular la historia de telemetría.
- **E08-REQ-48 — Cálculo en backend:** El sistema shall calcular el resumen materializado en el backend.
- **E08-REQ-49 — Lectura de fuentes:** El sistema shall no modificar telemetría, ruta planeada, Veredicto ni atribución de combustible al calcular el resumen.
- **E08-REQ-55 (OKR-1) — Vista única precalculada:** El sistema shall reunir tiempo planeado contra real, desvío del corredor y combustible atribuido en una sola vista precalculada por Viaje.
- **E08-REQ-56 (OKR-1) — Respuesta sin llamar:** El sistema shall dejar disponible la respuesta de qué pasó en un Viaje pasado sin llamadas al operador ni trabajo manual.
- **E08-REQ-57 (OKR-1) — Sin reprocesar historia:** WHILE el dueño o el supervisor consultan un Viaje, el sistema shall servir la comparación desde el resumen materializado sin reprocesar la historia de telemetría.
- **E08-REQ-58 — Generación al cerrar:** WHEN un Viaje se cierra, el sistema shall generar o regenerar su resumen materializado sin esperar la primera consulta.
- **E08-REQ-59 — Backfill de retención:** WHEN el módulo `análisis` se despliega, el sistema shall generar los resúmenes de los Viajes cerrados dentro de la retención.
- **E08-REQ-60 — Resumen pendiente:** IF un Viaje consultado no tiene resumen materializado, THEN el sistema shall mostrar «resumen pendiente» sin calcularlo en la lectura.
- **E08-REQ-63 — Fecha operativa:** El sistema shall usar `trips.operational_date` para la selección por Unidad y fecha y para la ventana inicial de hoy−6 a hoy inclusive.
- **E08-REQ-64 — Fecha inválida:** IF la fecha es futura, inválida o anterior a la retención, THEN el sistema shall rechazar la consulta con `400 VALIDATION_ERROR`.
- **E08-REQ-65 — Viaje no cerrado:** IF el Viaje existe pero no está cerrado ni cancelado, THEN el sistema shall rechazar la consulta indicando que no es un Viaje pasado.
- **E08-REQ-66 — Lista vacía:** WHEN la Unidad y fecha no tienen Viajes cerrados, el sistema shall mostrar un estado vacío explícito con la Unidad y la fecha.
- **E08-REQ-67 — Sin ETA planeado:** IF una parada de entrega no tiene `eta_at`, THEN el sistema shall mostrar «sin ETA planeado» y marcar su comparación incompleta.

## Invariants & Boundaries

- Binding invariants: `INV-9` (métrica incompleta marcada), `INV-10` (ruta planeada intacta) e `INV-15` (aislamiento por empresa); `INV-7` se verifica en la historia 2 para el bloque de combustible.
- Must not change: E08 solo escribe `analysis_trip_summaries`; no modifica `trips`, `trip_stops`, `orders`, `trip_planned_routes`, `telemetry_points`, `geofence_events`, `trip_verdicts`, `fuel_segments` ni `fuel_segment_trips`. OSRM no se llama desde E08 (`INV-11`); la UI no recalcula ni envía peticiones de cálculo.
- Must not change: los contratos de E02, E04 y E05; el veredicto guardado se lee sin recalcular (`AD-6`); el corredor reutiliza geometría, preferencia e histéresis de E05 (`AD-10`, `AD-61`); la diferencia esperada nunca se rotula desvío ni se atribuye a tráfico (`E08-REQ-18`).
- Must not change: la ruta planeada se lee de la versión vigente de `trip_planned_routes`; no se usa `created_at` como reloj del viaje; no hay desglose de traslado, servicio ni permanencia; las paradas especiales no crean filas de pedido; E03 no es requisito y su ausencia no marca incompleto.
- Must not change: la vista y la API de `análisis` aceptan solo `supervisor` y `dueno` en solo lectura; vendedor y administrador reciben `403` y la web los redirige a su inicio; el refresco automático solo relee el resumen y nunca dispara cálculo.
- Fuera de esta historia: el bloque `fuel` completo (historia 2); cancelados/excluidos en detalle, congelamiento por componentes, reconciliación interna y API por rango para E06 (historia 3). La ruta positiva de `E08-REQ-26` se verifica cuando exista el contrato de E03; la ausencia de E03 se verifica aquí.
- Compuerta dura de cierre: esta historia puede construirse, pero no pasa a `done` hasta que exista el fixture de la traza real de E07 Fase 1 (puntos del localizador, eventos de geocerca y versión de ruta vigente) y la verificación de punta a punta sobre esa traza, además de los dobles (`E08-OQ-02`). La compuerta se satisface con el fixture real de una sola unidad FMC130 instalada y verificada y un viaje real cerrado completo; no exige 10 unidades instaladas (decisión del dueño del 2026-12-25).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E08-REQ-01, E08-REQ-02, E08-REQ-03, E08-REQ-04, E08-REQ-05, E08-REQ-06 | Sesiones de `dueno`, `supervisor`, `vendedor` y `administrador`; navegación y `/analisis/planeado-contra-real` | Dueño y supervisor ven la misma vista en solo lectura, sin acciones de edición, y reciben la API de análisis; vendedor y administrador reciben `403` y la web los redirige a su inicio; no hay endpoints públicos de escritura; cada consulta queda dentro de la empresa desplegada | Test API + Test de componente web |
| E08-REQ-07, E08-REQ-08, E08-REQ-09, E08-REQ-10, E08-REQ-12, E08-REQ-63, E08-REQ-64, E08-REQ-65, E08-REQ-66 | `GET /api/v1/analysis/trips` en modo lista y jornada; sin filtros, con fechas anteriores dentro de retención, fecha futura/inválida/fuera de retención, viaje inexistente, viaje abierto y lista vacía | Sin filtros devuelve hoy−6..hoy por `operational_date` en `America/Mexico_City` y los filtros efectivos; acepta fechas anteriores hasta la retención y viajes solo de carga; fechas inválidas/futuras/fuera de retención dan `400 VALIDATION_ERROR` con `fields`; viaje inexistente `404 TRIP_NOT_FOUND`; abierto `409 TRIP_NOT_PAST`; jornada vacía muestra estado con unidad y fecha | Integración (PostgreSQL) + Test API + Test de componente web |
| E08-REQ-13, E08-REQ-14, E08-REQ-15, E08-REQ-16, E08-REQ-17, E08-REQ-18, E08-REQ-19, E08-REQ-20, E08-REQ-21, E08-REQ-22 | Viaje cerrado con plan y horas reales; casos sin `started_at`, sin `closed_at`, sin regreso planeado, sin ruta o con `closed_at < started_at`; cierre automático y manual | La ficha es de un solo viaje y muestra plan de la ruta vigente contra `started_at`/`closed_at`, duración y diferencia firmada en minutos con segundos de auditoría rotulada «Diferencia esperada», nunca desvío; no usa `created_at`, no desglosa traslado/servicio/permanencia y muestra origen, autor, hora y motivo del cierre manual; los faltantes marcan tiempo incompleto con su motivo | Test unitario de `@geokontrol/analysis` + Integración (PostgreSQL) + Test de componente web |
| E08-REQ-23, E08-REQ-24, E08-REQ-25, E08-REQ-26, E08-REQ-27, E08-REQ-28, E08-REQ-29, E08-REQ-30, E08-REQ-67 | Viaje con paradas de entrega con varios pedidos, paradas especiales (gasolinera, comida, almacén), parada sin arribo, sin `eta_at`, con y sin evento E03 | Cada parada muestra ETA planeado de E02 y pedidos con folio/estado; el arribo es la primera entrada a la geocerca de parada de E05 (sin sintetizar) y la diferencia firmada; `deliveryEvent` de E03 es opcional y nulo no marca incompleto; sin arribo dice «Sin arribo», sin ETA «Sin ETA planeado»; falta de arribo/ETA o veredicto incompleto marca no comparable; las paradas especiales van aparte sin filas de pedido y comida no se evalúa | Integración (PostgreSQL) + Test API + Test de componente web |
| E08-REQ-31, E08-REQ-32, E08-REQ-33, E08-REQ-34, E08-REQ-35, E08-REQ-36 | Viaje con puntos preferidos válidos, fuente declarada y ancho de corredor; ruta ausente; cero o un punto preferido válido; punto aislado fuera del corredor | La trayectoria se lee de `GET /telemetry/trips/:id/track` sin duplicar puntos en el resumen; el desvío se evalúa con la regla geométrica e histéresis de E05 (dos puntos o cinco minutos fuera) y muestra distancia y tiempo fuera, separado de la diferencia esperada; sin ruta, sin puntos válidos o insuficientes queda incompleto con su motivo y un punto aislado no declara salida sostenida | Test unitario de `@geokontrol/analysis` + Integración (PostgreSQL) + Test de componente web |
| E08-REQ-42, E08-REQ-43, E08-REQ-45 | Viaje con veredicto guardado `completo`; viaje con veredicto `incompleto` | El veredicto se copia de `trip_verdicts` sin recalcularlo; `incompleto` se muestra con motivo y la marca se propaga a tiempo, paradas y corredor como no comparable | Integración (PostgreSQL) + Test API + Test de componente web |
| E08-REQ-46, E08-REQ-47, E08-REQ-48, E08-REQ-49, E08-REQ-55, E08-REQ-56, E08-REQ-57, E08-REQ-58, E08-REQ-59, E08-REQ-60 | Cierre de viaje, despliegue con viajes dentro de retención, consulta de un viaje sin resumen y lectura de uno con resumen listo | El resumen se genera en backend al cerrar y se materializa en `analysis_trip_summaries`; el barrido inicial hace backfill dentro de la retención; sin resumen la lectura responde «resumen pendiente» sin calcularlo; la ficha reúne tiempo, desvío y veredicto en una vista precalculada sin reprocesar telemetría, sin escribir fuentes y sin llamadas al operador | Integración (PostgreSQL) + Test API + Test de componente web |
| Compuerta E07 Fase 1 (E08-OQ-02) | Fixture de traza real capturada en E07 Fase 1: puntos del localizador, eventos de geocerca y versión de ruta vigente | La comparación de un viaje completo se verifica de punta a punta sobre la traza real además de los dobles; sin ese fixture la historia permanece en `built`/revisión y no pasa a `done` | Test de integración con fixture real + revisión de la captura |

Verify: dueño y supervisor abren un viaje pasado cerrado y ven, desde el resumen materializado y sin recalcular, tiempo planeado contra real, paradas y pedidos con arribo de E05, trayectoria contra corredor y veredicto guardado; el viaje abierto se rechaza, el resumen pendiente se muestra sin calcular y la compuerta de traza real de E07 Fase 1 bloquea el cierre en done.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/epic-planeado-contra-real.md, section Requirements (E08-REQ-01..36, 42, 43, 45..60, 63..67)
- prd-epic — _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/prd-epic-planeado-contra-real/prd-epic-planeado-contra-real.md, sections E08-UJ-1, E08-UJ-2 (2), E08-UJ-3 (1), Requirements, Seams, Chunky story slice map
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/arch-epic-planeado-contra-real.md, sections Story seam contracts, Data schema and migrations, Component and state flows (tiempo y pedidos, corredor y desvío), Requirement coverage (AD-59..AD-64, AD-68)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/contract.yaml, endpoints `analysis`, DTOs AnalysisTripListItem/AnalysisTripDetail/AnalysisSummaryPayload, migración `202612170001_analysis_trip_summaries.sql`, automation
- design — _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/ux-epic-planeado-contra-real/EXPERIENCE.md, sections Screens and surfaces (Planeado contra real, Lista de viajes, Por jornada, Ficha del viaje, Mapa), Component patterns, State patterns
- mockup — _bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/ux-epic-planeado-contra-real/mockups/analisis-1.html
- design system — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md y EXPERIENCE.md, superficie Análisis (E08)
- contracts — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml (track, geofence_events, trip_verdicts), `epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml` (plan, paradas, pedidos), `epic-combustible/arch-epic-combustible/contract.yaml` (units)

## Notes

- Decision: 2026-12-17 — `E08-S1` arrastra la compuerta dura de la traza real de E07 Fase 1 (`E08-OQ-02`): puede construirse, pero no pasa a `done` hasta capturar el fixture real y verificar de punta a punta sobre él; `E08` no se cierra sin esa captura.
- Decision: 2026-12-25 — la compuerta dura de la traza real se satisface con el fixture real de una sola unidad FMC130 instalada y verificada con un viaje real cerrado y veredicto completo; no exige 10 unidades instaladas ni que la puerta Fase 1 esté abierta. El umbral 10/10 (y ≤ 1/10 defectos) sigue siendo solo la compuerta operativa para escalar la flota y no bloquea el cierre de `E08-S1` ni de `E08` (PRD de E07 v1.2.1, hoja de instalación y runbook, commit 5db524d).
- Decision: 2026-12-17 — `E08-REQ-56 (OKR-1)` se comparte con la historia 2: la 1 cubre la vista única precalculada de tiempo, paradas y desvío y la 2 el bloque de combustible; `E08-REQ-43` se comparte con la 3 (incompleto en la 1, excluido/sin veredicto/cancelado en la 3) y `E08-REQ-06` aplica a las tres.
- Decision: 2026-12-17 — la ruta positiva de `E08-REQ-26` (evidencia de E03) se verifica cuando exista el contrato de E03; en esta historia se verifica la ausencia de E03 sin error ni motivo de incompleto. El bloque `fuel` se completa en la historia 2 y la reconciliación/E06 en la 3.
- Decision: 2026-12-26 - compuerta dura de traza real cumplida y cerrado en `done`: el fixture real `packages/analysis/test/fixtures/e07/traza-real-V1-v1.json` (viaje real `01a2b599-db98-785a-9cc8-5c4a5a80c6cc` de U-01, cerrado 2026-12-27T04:43:06.374Z, veredicto `completo` con cobertura 1.0000, export id `01a2b5d4-2583-7eeb-ac36-e2e3d6dbad1f`, SHA-256 `37be1e145e7c0641e407a97ceea69d1088f5902a6d807e2b348f73d4d8c27181`) coincide con `device_fixture_exports`; `e08-analysis-trace-fixture.test.ts` se ejecutó sin omitirse en la suite completa de API (52/52 archivos, 552/552 pruebas) contra PostgreSQL 18 desechable NUEVO en puerto 55432 con ciclo de 40 migraciones, junto con `pnpm -r typecheck` y `pnpm build` OK y suites core 68/68, telemetry 205/205, analysis 19/19, fuel 18/18, worker 117/117, mobile 67/67, web 343/343 (2026-12-26 22:51-23:03 locales). Sin cambios a DTOs, endpoints, tabla de resumen ni a la lógica del análisis.
