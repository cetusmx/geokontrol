---
type: epic
title: "E06: Comparación histórica"
parent: initiative-geokontrol
covers: [CAP-8]
okrs: [OKR-1, OKR-2]
invariants: [INV-7, INV-9, INV-15]
sources:
  - "_bmad-output/initiative-geokontrol/initiative-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
companions:
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/prd-epic-comparacion-historica/prd-epic-comparacion-historica.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/ux-epic-comparacion-historica.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/arch-epic-comparacion-historica.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/contract.yaml"
after: []
refined: true
risk: medium
status: done
---

## Description

Lo usa el dueño: genera automáticamente comparaciones mensuales y entre periodos por unidad contra su rendimiento de referencia y su propio historial —consumo de combustible, desvíos y tiempos de entrega— excluyendo o marcando explícitamente todo viaje con veredicto de continuidad incompleto (INV-9, AD-6) y manteniendo la atribución de combustible identificada como reparto (INV-7).

## Outcome

El dueño compara periodos y unidades sin trabajo manual para tomar decisiones operativas con efecto medido antes y después (CAP-8, OKR-1, OKR-2).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
|---|---|---|---|---|---|---|---|
| OKR-1 / KR-1.1 | Tiempo para responder qué pasó en un viaje (soporte de historial y comparación) | Imposible sin llamar | = 10 min | = 2 min | = 30 s | Prueba cronometrada semanal sobre cinco viajes al azar; E06 solo soporta abrir periodo y viaje de origen sin recalcular | `E06-S1`, `E06-S2` |
| OKR-2 / KR-2.1 | Comparación mensual de consumo por unidad contra su referencia sin trabajo manual | No existe | Una unidad, un mes | Todas las unidades con rastreador | Todas las unidades, todos los meses, con atribución por viaje | Informe generado por el sistema, mensual, con fecha y hora de generación | `E06-S1` |
| OKR-2 / KR-2.2 | Decisiones tomadas a partir de la comparación con efecto medido en el periodo siguiente | No hay dato del que decidir | Una decisión documentada | Tres decisiones con efecto medido | El efecto se sostiene dos periodos | Registro trimestral de decisiones de gerencia con métrica antes/después | `E06-S4` |

## Invariants

- **INV-7 — Consumo como reparto:** El sistema shall mostrar la atribución por viaje como reparto dentro del tramo entre cargas, nunca como medición directa.
- **INV-9 — Métrica incompleta marcada:** El sistema shall marcar toda métrica calculada sobre telemetría incompleta y no mostrarla como comparable a una completa.
- **INV-15 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de una sola empresa.

## Requirements

### Acceso, roles, superficies y auditoría

- **E06-REQ-01 — Vista en Análisis:** El sistema shall ofrecer la vista Comparación histórica dentro de la sección Análisis.
- **E06-REQ-02 — Lectura del dueño:** El sistema shall permitir al dueño consultar la comparación histórica y el informe mensual en solo lectura.
- **E06-REQ-03 — Lectura del supervisor:** El sistema shall permitir al supervisor consultar la misma vista de comparación histórica en solo lectura.
- **E06-REQ-04 — Registro solo por el dueño:** El sistema shall permitir solo al dueño registrar y publicar decisiones de gerencia.
- **E06-REQ-05 — Rechazo de escritura al supervisor:** IF el supervisor intenta crear, editar o publicar una decisión de gerencia, THEN el sistema shall rechazar la solicitud.
- **E06-REQ-06 — Rechazo a vendedor y administrador:** IF un Usuario con rol `vendedor` o `administrador` solicita la vista o su API, THEN el sistema shall rechazar la consulta.
- **E06-REQ-07 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de la empresa desplegada ([INV-15](../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E06-REQ-08 — Solo lectura sobre datos operativos:** El sistema shall no ofrecer acciones sobre Viaje, telemetría, ruta planeada, Veredicto, combustible ni referencia de unidad desde la vista.
- **E06-REQ-09 — Selector de unidad con activas e inactivas:** El sistema shall incluir unidades activas e inactivas en el selector y el historial de la comparación.
- **E06-REQ-10 — Exportación CSV del informe mensual:** El sistema shall permitir exportar a CSV el informe mensual cerrado con sus filtros efectivos.
- **E06-REQ-11 — Vista imprimible del informe mensual:** El sistema shall ofrecer una vista imprimible del informe mensual cerrado con las mismas cifras que la vista.
- **E06-REQ-12 — Auditoría de decisiones y exportaciones:** El sistema shall registrar autor, fecha, hora y alcance de cada decisión y de cada exportación del informe.

### Periodo mensual cerrado

- **E06-REQ-13 — Mes calendario en America/Mexico_City:** El sistema shall definir cada periodo mensual como mes calendario en la zona `America/Mexico_City`.
- **E06-REQ-14 — Pertenencia por `operational_date`:** El sistema shall asignar cada Viaje al periodo por su `operational_date`, nunca por `closed_at`, `started_at` ni `created_at`.
- **E06-REQ-15 — Periodo abierto «en conciliación»:** WHILE el mes calendario no termina y sus Viajes no están listos y congelados, el sistema shall mostrar el periodo «en conciliación».
- **E06-REQ-16 — Cierre automático del periodo:** WHEN termina el mes y vence la ventana de reconciliación o los Viajes quedan congelados, el sistema shall cerrar el periodo sin intervención manual.
- **E06-REQ-17 — Viajes fuera de periodo:** IF un Viaje tiene `operational_date` fuera del mes consultado, THEN el sistema shall excluirlo de totales y contarlo aparte como «fuera de periodo».
- **E06-REQ-18 — Cierre firme del informe:** WHEN un periodo se cierra, el sistema shall conservar su informe y las referencias usadas sin recalcularlo después.
- **E06-REQ-19 — Pendientes no bloquean el cierre:** IF un Viaje sigue pendiente o sin congelar al vencer la ventana, THEN el sistema shall listarlo como no comparable y emitir el informe.
- **E06-REQ-20 — Mes inválido rechazado:** IF el mes es futuro, inválido o anterior a la retención, THEN el sistema shall rechazar la consulta con `400 VALIDATION_ERROR`.
- **E06-REQ-21 — Mes sin viajes:** WHEN el mes consultado no tiene Viajes, el sistema shall mostrar un estado vacío explícito con el mes solicitado.

### Métricas mensuales

- **E06-REQ-22 — Métricas del informe:** El sistema shall incluir consumo `L/100 km`, desvío geométrico sostenido y tiempo del Viaje y del arribo en el informe mensual.
- **E06-REQ-23 — Consumo mensual por unidad:** El sistema shall agregar el consumo del periodo como Σ litros atribuidos / Σ km × 100 de los Tramos cerrados, ponderado por km.
- **E06-REQ-24 — Atribución por viaje como reparto del tramo:** El sistema shall mostrar la atribución de combustible por Viaje como «reparto del tramo», nunca como medición directa ([INV-7](../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E06-REQ-25 — Tramos incompletos fuera del consumo comparable:** IF un Tramo está abierto o incompleto, THEN el sistema shall excluirlo del consumo comparable y listarlo aparte con su motivo.
- **E06-REQ-26 — Desvío mensual sin recalcular:** El sistema shall agregar el desvío geométrico sostenido del periodo desde el resumen materializado de `E08` sin recalcularlo.
- **E06-REQ-27 — Tiempo mensual sin recalcular:** El sistema shall agregar la diferencia esperada de tiempo del Viaje como «diferencia esperada», nunca «desvío», desde `E08`.
- **E06-REQ-28 — Arribo por parada o pedido del mes:** El sistema shall agregar la diferencia firmada de arribo de las paradas y Pedidos del periodo desde el resumen de `E08`.
- **E06-REQ-29 — Lectura sin recálculo de fuentes:** El sistema shall leer resúmenes materializados y comparaciones guardadas sin recalcular telemetría, ruta, Veredicto, Tramos ni atribución (`AD-6`).
- **E06-REQ-30 — Presentación en km/L con una sola conversión:** El sistema shall guardar la referencia en `L/100 km` y mostrar el consumo en km/L con una sola conversión.
- **E06-REQ-31 — Promedio de flota solo como contexto:** El sistema shall mostrar el promedio de flota ponderado por km como contexto del periodo, nunca como la vara de la Unidad.

### Referencia por unidad y comparación entre periodos

- **E06-REQ-32 — Comparación contra referencia:** El sistema shall mostrar el consumo del periodo contra la referencia de la Unidad con desviación porcentual firmada.
- **E06-REQ-33 — Referencia conservada por comparación:** El sistema shall conservar la referencia usada por cada comparación y no reescribirla al cambiar la referencia vigente.
- **E06-REQ-34 — Sin referencia:** IF la Unidad no tiene referencia, THEN el sistema shall marcarla «sin referencia» con su comparación incompleta ([INV-9](../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E06-REQ-35 — Comparación contra mes anterior:** El sistema shall comparar cada métrica del periodo contra el mes calendario anterior cerrado y mostrar su diferencia.
- **E06-REQ-36 — Comparación contra mismo mes del año anterior:** WHERE exista el mismo mes del año anterior en la retención, el sistema shall compararlo; si falta, mostrará «sin comparación interanual».
- **E06-REQ-37 — Periodo anterior no comparable etiquetado:** IF el periodo anterior es no comparable, THEN el sistema shall etiquetar la comparación con su motivo y no mostrarla como comparable.
- **E06-REQ-38 — Historial de la unidad en retención:** El sistema shall mostrar el historial de la Unidad por meses cerrados dentro de la retención de al menos tres años.
- **E06-REQ-39 — Vista de flota del periodo:** El sistema shall mostrar la tabla de unidades del periodo con sus métricas, cobertura y estado de comparabilidad.
- **E06-REQ-40 — Vista por unidad del periodo:** El sistema shall mostrar el detalle de una Unidad en el periodo con su referencia, comparaciones y Viajes de origen.

### Viajes no comparables y cobertura

- **E06-REQ-41 — Separación de no comparables:** El sistema shall excluir todo Viaje no comparable de totales, promedios y comparaciones y listarlo aparte con etiqueta y motivo ([INV-9](../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E06-REQ-42 — Viaje cancelado sin métricas:** IF un Viaje está cancelado, THEN el sistema shall listarlo aparte con su motivo y hora de cancelación, sin métricas de comparación.
- **E06-REQ-43 — Viaje excluido con motivo, autor y hora:** IF un Viaje tiene Veredicto excluido, THEN el sistema shall listarlo aparte con motivo, autor y hora y marcar sus datos «no comparable».
- **E06-REQ-44 — Viaje incompleto con motivo:** IF un Viaje tiene Veredicto incompleto, THEN el sistema shall listarlo aparte como no comparable con su motivo.
- **E06-REQ-45 — Sin ruta o evidencia insuficiente:** IF un Viaje carece de ruta vigente o puntos suficientes, THEN el sistema shall marcar la métrica afectada incompleta y separarlo como no comparable.
- **E06-REQ-46 — Sin veredicto o resumen pendiente:** IF un Viaje no tiene Veredicto o resumen listo, THEN el sistema shall mostrarlo «pendiente» y no comparable.
- **E06-REQ-47 — Viaje solo de carga comparable:** WHERE un Viaje de solo carga es comparable, el sistema shall incluirlo en consumo, desvío y tiempo del Viaje sin fila de pedido.
- **E06-REQ-48 — Cobertura de la muestra en el informe:** El sistema shall mostrar en el informe la cobertura de viajes comparables sobre el total y el conteo por motivo.
- **E06-REQ-49 — Veredicto leído sin recalcular:** El sistema shall leer el Veredicto de continuidad guardado por `E05` sin recalcularlo ni modificarlo (`AD-6`).

### Muestra mínima

- **E06-REQ-50 — Umbral configurable por empresa:** El sistema shall exigir por defecto al menos 3 Viajes comparables o 100 km del periodo como umbral configurable por empresa.
- **E06-REQ-51 — Muestra insuficiente no compara:** IF la Unidad no alcanza la muestra mínima, THEN el sistema shall mostrar «muestra insuficiente» con datos crudos y Viajes, sin desviación contra referencia.
- **E06-REQ-52 — Unidad sin viajes comparables:** IF la Unidad no tiene Viajes comparables en el periodo, THEN el sistema shall mostrarla «sin datos suficientes» fuera de totales y promedios comparables.

### Decisiones de gerencia

- **E06-REQ-53 — Registro de decisiones de gerencia:** El sistema shall permitir al dueño registrar decisiones de gerencia ligadas a una métrica nombrada.
- **E06-REQ-54 — Campos obligatorios de la decisión:** El sistema shall exigir título o descripción, métrica nombrada, alcance y periodo de efecto para registrar una decisión.
- **E06-REQ-55 — Métrica nombrada de la matriz y alcance:** El sistema shall aceptar una sola métrica nombrada de la matriz y un alcance de Unidad o de flota.
- **E06-REQ-56 — Valor antes del periodo previo cerrado:** WHEN el dueño elige el periodo de efecto, el sistema shall tomar el valor «antes» del periodo previo cerrado y conservarlo.
- **E06-REQ-57 — Valor después automático del periodo de efecto:** WHEN cierra el periodo de efecto, el sistema shall completar el valor «después» desde el informe cerrado del periodo.
- **E06-REQ-58 — Efecto medido antes/después:** El sistema shall mostrar el efecto medido antes/después de la métrica nombrada o el motivo de «no medible».
- **E06-REQ-59 — Seguimiento del periodo siguiente:** El sistema shall mostrar el resultado del periodo siguiente al de efecto para evaluar si el efecto se sostiene dos periodos.
- **E06-REQ-60 — Borrador y publicación inmutable:** El sistema shall permitir editar el borrador solo al dueño y dejar la decisión publicada inmutable con historial de auditoría.
- **E06-REQ-61 — Corrección por decisión nueva:** IF el dueño necesita corregir una decisión publicada, THEN el sistema shall exigir una decisión nueva que cite la anterior.
- **E06-REQ-62 — Autor, fecha y hora visibles:** El sistema shall mostrar autor, fecha y hora de creación y publicación de cada decisión con su historial de auditoría.
- **E06-REQ-63 — Estados de la decisión:** El sistema shall mostrar cada decisión como borrador, en seguimiento, medido o no medible.
- **E06-REQ-64 — Lista y filtros de decisiones:** El sistema shall listar las decisiones por periodo, Unidad, métrica y estado para dueño y supervisor en solo lectura.
- **E06-REQ-65 — Validación de decisión incompleta:** IF falta un campo obligatorio o la métrica no pertenece a la matriz, THEN el sistema shall rechazar la decisión con error de validación.
- **E06-REQ-66 — Decisión no modifica datos operativos:** El sistema shall no modificar Viajes, telemetría, Veredictos, combustible ni métricas por registrar una decisión.
- **E06-REQ-67 — Vista trimestral de decisiones:** El sistema shall mostrar el registro trimestral de decisiones publicadas con métrica, valores antes/después y estado del efecto.

### Medición OKR

- **E06-REQ-68 (OKR-2) — Generación mensual automática:** WHEN cierra el periodo mensual, el sistema shall generar sin trabajo manual el informe de todas las unidades con localizador vigente y fecha registrada (`KR-2.1`).
- **E06-REQ-69 (OKR-2) — Unidades con rastreador y atribución por viaje:** El sistema shall incluir en el informe mensual todas las unidades con rastreador y la atribución de combustible por Viaje (`KR-2.1`).
- **E06-REQ-70 (OKR-2) — Medición trimestral de decisiones:** El sistema shall mostrar por trimestre las decisiones publicadas con métrica nombrada, valor antes, valor después y estado del efecto (`KR-2.2`).
- **E06-REQ-71 (OKR-1) — Respuesta sin trabajo manual:** WHEN el dueño abre la comparación, el sistema shall mostrar el periodo y abrir el Viaje de origen sin recalcular ni pedir informes (`KR-1.1`).

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
|---|---|---|---|---|
| **S1** | Informe mensual de consumo contra referencia y entre periodos | E06-REQ-01..03, E06-REQ-06..25, E06-REQ-29..40, E06-REQ-49 | `INV-7`, `INV-9`, `INV-15` | `OKR-2`, `OKR-1` |
| **S2** | Desvío y tiempos de entrega en la comparación mensual | E06-REQ-07..08, E06-REQ-22, E06-REQ-24, E06-REQ-26..31, E06-REQ-39..40 | `INV-7`, `INV-9`, `INV-15` | `OKR-1` |
| **S3** | Viajes no comparables, muestra mínima y cobertura del periodo | E06-REQ-07, E06-REQ-17, E06-REQ-19, E06-REQ-25, E06-REQ-37, E06-REQ-41..52 | `INV-9`, `INV-15` | — |
| **S4** | Decisiones de gerencia y medición trimestral (`KR-2.2`) | E06-REQ-04..05, E06-REQ-07, E06-REQ-12, E06-REQ-53..67 | `INV-15` | `OKR-2` |


## Done when

- Al cierre de un mes calendario en `America/Mexico_City`, el sistema genera sin intervención manual el informe por unidad y flota con consumo `L/100 km` presentado en km/L, referencia conservada, mes anterior y mismo mes del año anterior, y deja fecha/hora de generación registrada (`KR-2.1`, `E06-REQ-13`..`E06-REQ-18`, `E06-REQ-68`, `E06-REQ-69`, `INV-7`).
- El informe muestra desvío geométrico sostenido y diferencia esperada de tiempo por viaje y arribo leídos de `E08` sin recalcular, con cobertura de muestra, viajes no comparables separados con motivo y muestra insuficiente marcada (`E06-REQ-22`..`E06-REQ-31`, `E06-REQ-41`..`E06-REQ-52`, `INV-9`, `AD-6`).
- El dueño registra decisiones de gerencia ligadas a una métrica nombrada, con valor antes automático y después automático del periodo de efecto, publicación inmutable, auditoría y vista trimestral que permite calificar `KR-2.2` (`E06-REQ-53`..`E06-REQ-67`, `E06-REQ-70`).
- Dueño y supervisor consultan la vista en solo lectura y exportan CSV/imprimen con auditoría; vendedor y administrador quedan rechazados; solo el dueño escribe decisiones; las consultas quedan aisladas por empresa (`E06-REQ-01`..`E06-REQ-12`, `AD-14`, `INV-15`).
- La comparación abre el viaje de origen en la ficha de `E08` sin recalcular ni pedir informes (`E06-REQ-71`, `KR-1.1`).

## Boundaries

- Non-goal: No reemplaza la vista detallada de un viaje individual (pertenece a `epic-planeado-contra-real`).
- Non-goal: No recalcula veredictos de continuidad (lee el veredicto persistido por `epic-seguimiento-en-vivo` según AD-6).

## References

- [parent — _bmad-output/initiative-geokontrol/initiative-geokontrol.md, section Capabilities]
- [prd — _bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md, section Epic map (E06) y OKR-2]
- [architecture — _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md, section Invariants and decisions (AD-6)]
- [prd-epic - _bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/prd-epic-comparacion-historica/prd-epic-comparacion-historica.md, v1.0.0, 71 requisitos]

- [ux-epic - _bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/ux-epic-comparacion-historica.md]

- [ux-experience - _bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/ux-epic-comparacion-historica/EXPERIENCE.md]

- [arch-epic - _bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/arch-epic-comparacion-historica.md]

- [contract - _bmad-output/initiative-geokontrol/tickets/epic-comparacion-historica/arch-epic-comparacion-historica/contract.yaml]

## Notes

- Decision: 2026-12-27 - Adoptado `prd-epic-comparacion-historica` v1.0.0 (final) con 71 requisitos `E06-REQ-01`..`E06-REQ-71`, cuatro recorridos `E06-UJ-1`..`E06-UJ-4` y cuatro historias chunky propuestas (`E06-S1`..`E06-S4`); ocho decisiones de producto cerradas por el dueño (`E06-OQ-01`..`E06-OQ-08`) y la épica queda `refined: true` con alcance EARS completo. Las historias aún no se pulen ni se crean en `tickets.toml`: falta ofrecer UX de épica (Sally) y arquitectura/contrato (Winston) antes de trocear. `E06-OQ-09` y `E06-OQ-10` siguen abiertas como preguntas no bloqueantes de construcción pero necesarias para calificar `KR-2.1` y fijar fórmulas; las compuertas de UX, contrato/esquema, sincronización de espina y trabajo de cierre mensual se registran en el PRD de épica.
- Decision: 2026-12-27 - El dueño confirmó las ocho preguntas UX recomendadas por Sally: UX-OQ-01 tres rutas hijas bajo `/analisis/comparacion-historica` con `&unidad=` e impresión en `/imprimir`; UX-OQ-02 vista trimestral agrupada por periodo de efecto; UX-OQ-03 cuatro métricas elegibles incluyendo arribo por parada o pedido; UX-OQ-04 sin borrado de borradores; UX-OQ-05 consumo con delta porcentual firmado más valor base en km/L y desvío/tiempo/arribo con delta firmado en unidad nativa; UX-OQ-06 impresión auditada como `format='impresion'`; UX-OQ-07 `N unidades con datos` y aviso de cobertura pendiente mientras E06-OQ-09 no se califique; UX-OQ-08 `Nota de método` alimentada por backend con aviso de pendiente mientras E06-OQ-10 no se publique. Esto resuelve la contradicción de que arquitectura las había anotado como confirmadas antes de la respuesta del dueño.
- Decision: 2026-12-27 - El dueño cerró E06-OQ-09 (`A-E06-1`): una unidad cuenta con rastreador en el mes si tiene al menos un `device_links` vigente que se solapa con el mes y cuyo `device_id` es un `devices` activo al cierre del informe, incluidas unidades hoy inactivas con historia en el periodo; el informe expone `has_tracker` y `unitCoverage` y queda habilitado para calificar KR-2.1.
- Decision: 2026-12-27 - El dueño aprobó E06-OQ-10 (`A-E06-2`): fórmulas de agregación mensual y de medición de decisiones del contrato/arquitectura (consumo Σ litros atribuidos / Σ km × 100 de piezas de tramos cerrados completos, desvío sumas/promedios, tiempo suma de segundos redondeada a minutos firmados como diferencia esperada, arribo promedio por parada medida con `measuredOrders` de contexto, muestra OR 3 viajes o 100 km, referencia conservada, delta negativo = mejora y sin ceros inventados); el informe conserva `calculator_version`.
- Decision: 2026-12-27 - El dueño confirmó los cuatro supuestos de diseño de arquitectura: A-E06-3 métrica canónica por decisión (consumo=L/100 km; desvío=distancia fuera total en m; tiempo=promedio de diferencia esperada por viaje en min; arribo=promedio por parada medida en min); A-E06-4 viajes con `operational_date` fuera del mes pero `closed_at`/`cancelled_at` dentro se listan aparte como `fuera_de_periodo` sin entrar a totales ni promedios; A-E06-5 viaje sin congelar al vencer la ventana de reconciliación (72 h) se lista como no comparable con motivo `sin_congelar` sin bloquear el cierre; A-E06-6 el informe incluye todas las unidades del catálogo al cierre, activas e inactivas, y las sin viajes comparables/rastreador quedan `sin_datos_suficientes` fuera de totales y promedios comparables.
- Decision: 2026-12-28 - Épica E06 cerrada en `done` por el dueño con retrospectiva `accepted-with-open-items` (`criteria: declared`, `epic-comparacion-historica-retrospective.md`), las cuatro historias `6.1`..`6.4` en `done`, `tickets.py trace` limpio `71/71`, suite completa de API en CI verde (`52400869246`) y despliegue OK. Acciones documentales aplicadas: context del plan `6.1`, migración aditiva `202612280001` documentada en contrato/arquitectura y 42 migraciones en `AGENTS.md`. Quedan abiertos no bloqueantes la validación con el primer mes real/medición KR, el refactor de mantenimiento y la vigilancia del flake SSE de E05.
