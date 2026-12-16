---
type: epic
title: "E04: Combustible"
parent: initiative-geokontrol
covers: [CAP-6]
okrs: [OKR-2]
invariants: [INV-7, INV-9, INV-15, INV-18]
sources:
  - "_bmad-output/initiative-geokontrol/initiative-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/prd-epic-combustible/prd-epic-combustible.md"
companions:
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/prd-epic-combustible/prd-epic-combustible.md"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/ux-epic-combustible.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md"
after: []
refined: true
risk: medium
status: done
---

# E04: Combustible

## Description

Lo usan el supervisor y el dueño: registra la salida a cargar como viaje sin entregas de E02 con una única parada de gasolinera del catálogo de E09 y su ciclo normal; captura cargas de combustible independientes de los viajes con litros, costo, marca de tanque lleno, comprobante fotográfico opcional y nota; abre y cierra tramos entre cargas llenas acumulando las parciales; reparte litros y costo entre los viajes cuyo arranque cae en el intervalo, en proporción a sus kilómetros de telemetría, partiendo el viaje si una llena ocurre a mitad; estima con OSRM los huecos de telemetría entre puntos reales, marcados como estimados; y compara el consumo del tramo contra el rendimiento de referencia de la unidad en km/L con su desviación y el promedio de flota como contexto.

**Guardado para esta épica:** la salida a cargar es el viaje sin entregas de E02, con una única parada en una gasolinera del catálogo de E09, creada desde la consola de despacho y con el ciclo normal del viaje; un viaje de reparto puede llevar parada de gasolinera opcional en cualquier posición de la secuencia y no es requisito para entregar; capturar una carga no exige un viaje previo y la captura es del supervisor, no del operador ni del administrador; cada carga registra litros (>0, dos decimales), costo (>0, MXN, dos decimales), marca de tanque lleno y hora de captura, con fotografía del comprobante y nota opcionales, sin fechas retroactivas y corregible por el supervisor con autor y hora; no se captura kilometraje a mano; un tramo abre en una carga llena y cierra en la siguiente llena acumulando parciales intermedias, y las parciales previas a la primera llena quedan registradas fuera de tramo; los kilómetros salen de la telemetría de E05 con puntos preferidos válidos y los huecos de un viaje incompleto se estiman con OSRM, marcados como estimados; el reparto usa los viajes de todos los tipos cuyo arranque cae en el intervalo, incluido el viaje solo de carga, y parte el viaje abierto si una llena ocurre a mitad; un viaje incompleto o sin veredicto no se descarta y el tramo queda con la marca incompleto y fuera del promedio de flota; cada unidad tiene un rendimiento de referencia configurable en litros por 100 km, fijado por gerencia y administrado por el administrador en el catálogo de unidades, mostrado en km/L con una sola conversión, con promedio de flota ponderado por kilómetros como contexto y «sin referencia» incompleta (decisión del 2026-12-14; OQ-11 cerrada).

## Outcome

El dueño y el supervisor cuentan con tramos cerrados entre cargas llenas y consumo atribuido por viaje marcado como reparto contra el rendimiento de referencia de cada unidad (CAP-6, OKR-2).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
|---|---|---|---|---|---|---|---|
| OKR-2 / KR-2.1 | Comparación mensual de consumo por unidad contra su referencia sin trabajo manual | No existe | Una unidad, un mes | Todas las unidades con rastreador | Todas las unidades, todos los meses, con atribución por viaje | Informe generado por el sistema, mensual | E04-S2, E04-S3, E04-S4 (medición mensual en E06) |

## Invariants

- **INV-7 - Consumo como reparto:** El sistema shall mostrar la atribución por viaje como reparto dentro del tramo entre cargas, nunca como medición directa.
- **INV-9 - Métrica incompleta marcada:** El sistema shall marcar toda métrica calculada sobre telemetría incompleta y no mostrarla como comparable a una completa.
- **INV-15 - Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de una sola empresa.
- **INV-18 - Sin fechas retroactivas:** El sistema shall no permitir registrar una carga ni un cierre con fecha anterior a su captura.

## Requirements

- **E04-REQ-01 — Salida como viaje sin entregas:** El sistema shall registrar la salida a cargar combustible como un Viaje sin paradas de entrega.
- **E04-REQ-02 — Única parada de gasolinera:** El sistema shall exigir una única Parada de gasolinera del catálogo de E09 en el Viaje de carga de combustible.
- **E04-REQ-03 — Creación desde despacho:** El sistema shall crear el Viaje de carga de combustible desde la consola de despacho.
- **E04-REQ-04 — Captura independiente de viaje:** El sistema shall permitir al supervisor capturar una Carga de combustible sin exigir un Viaje registrado.
- **E04-REQ-05 — Sin encadenar con reparto:** El sistema shall no encadenar el Viaje de carga de combustible con un Viaje de reparto.
- **E04-REQ-06 — Arranque normal del viaje:** El sistema shall permitir el arranque del Viaje de carga de combustible de forma manual o por salida del corralón según E05.
- **E04-REQ-07 — Cierre normal del viaje:** El sistema shall cerrar el Viaje de carga de combustible por regreso al corralón con compuerta o de forma manual.
- **E04-REQ-08 — Salida y regreso al centro:** El sistema shall iniciar y terminar el Viaje de carga de combustible en el centro de distribución.
- **E04-REQ-09 — Todas las cargas se registran:** El sistema shall registrar toda Carga de combustible capturada por el supervisor como gasto y movimiento de la Unidad.
- **E04-REQ-10 — Captura solo del supervisor:** IF un Usuario distinto del rol `supervisor` intenta capturar una Carga de combustible, THEN el sistema shall rechazar la acción.
- **E04-REQ-11 — Operador sin captura de combustible:** El sistema shall no ofrecer la captura de la Carga de combustible en la aplicación del operador.
- **E04-REQ-12 — Litros, costo y marca de lleno:** El sistema shall registrar en cada Carga de combustible los litros, el costo y la marca de tanque lleno.
- **E04-REQ-13 — Litros válidos:** El sistema shall exigir litros mayores que cero con dos decimales en cada Carga de combustible.
- **E04-REQ-14 — Costo válido en MXN:** El sistema shall exigir un costo mayor que cero en pesos mexicanos, con dos decimales, en cada Carga de combustible.
- **E04-REQ-15 — Marca de lleno obligatoria:** El sistema shall exigir la marca de tanque lleno para guardar una Carga de combustible.
- **E04-REQ-16 — Comprobante fotográfico opcional:** El sistema shall aceptar una fotografía del comprobante como dato opcional de la Carga de combustible.
- **E04-REQ-17 — Nota opcional:** El sistema shall aceptar una nota como dato opcional de la Carga de combustible.
- **E04-REQ-18 — Hora de captura:** El sistema shall registrar la hora de captura de cada Carga de combustible.
- **E04-REQ-19 — Fecha no retroactiva:** IF la fecha de la Carga de combustible es anterior a su captura, THEN el sistema shall rechazar la Carga de combustible ([INV-18](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E04-REQ-20 — Autor y hora de captura:** WHEN los datos de la Carga de combustible son válidos, el sistema shall guardar autor y hora de captura en UTC.
- **E04-REQ-21 — Carga anclada a la unidad:** El sistema shall asociar cada Carga de combustible a la Unidad que la recibe.
- **E04-REQ-22 — Corrección por el supervisor:** El sistema shall permitir al supervisor corregir una Carga de combustible guardada.
- **E04-REQ-23 — Autor y hora de la corrección:** WHEN el supervisor corrige una Carga de combustible, el sistema shall registrar autor y hora de la corrección.
- **E04-REQ-24 — Recalcular tramo al corregir carga:** WHEN el supervisor corrige una Carga de combustible, el sistema shall recalcular el Tramo de consumo afectado.
- **E04-REQ-25 — Corrección sin fecha retroactiva:** IF una corrección deja la fecha de la Carga de combustible anterior a su captura, THEN el sistema shall rechazar la corrección.
- **E04-REQ-26 — Apertura por carga llena:** WHEN una Unidad registra una Carga de combustible marcada como llena sin Tramo abierto, el sistema shall abrir un Tramo de consumo.
- **E04-REQ-27 — Cierre por carga llena:** WHEN una Unidad registra una Carga llena con un Tramo de consumo abierto, el sistema shall cerrar el Tramo abierto.
- **E04-REQ-28 — Apertura del siguiente tramo:** WHEN una Carga llena cierra un Tramo de consumo, el sistema shall abrir un Tramo nuevo en la misma Carga.
- **E04-REQ-29 — Parciales acumuladas:** El sistema shall acumular en el Tramo de consumo abierto los litros y el costo de las Cargas parciales intermedias.
- **E04-REQ-30 — Litros del tramo:** El sistema shall calcular los litros del Tramo de consumo sumando las parciales intermedias y la Carga llena de cierre.
- **E04-REQ-31 — Exclusión de apertura en litros:** El sistema shall excluir la Carga llena de apertura de los litros del Tramo de consumo.
- **E04-REQ-32 — Costo del tramo:** El sistema shall calcular el costo del Tramo de consumo sumando los costos de las parciales intermedias y la Carga llena de cierre.
- **E04-REQ-33 — Exclusión de apertura en costo:** El sistema shall excluir la Carga llena de apertura del costo del Tramo de consumo.
- **E04-REQ-34 — Parciales antes de la primera llena:** El sistema shall conservar las Cargas parciales anteriores a la primera Carga llena registradas como Cargas y fuera del Tramo de consumo.
- **E04-REQ-35 — Kilómetros del tramo:** El sistema shall calcular los kilómetros del Tramo de consumo como la suma de los kilómetros de telemetría de sus Viajes.
- **E04-REQ-36 — Viajes por salida real en el intervalo:** El sistema shall incluir en el Tramo de consumo los Viajes de la Unidad cuya salida real caiga dentro de su intervalo.
- **E04-REQ-37 — Todos los tipos de viaje:** El sistema shall incluir en el reparto los Viajes de todos los tipos, incluido el Viaje solo de carga.
- **E04-REQ-38 — Kilómetros observados por viaje:** El sistema shall calcular los kilómetros de cada Viaje con la distancia de su trayectoria de Puntos de telemetría preferidos válidos.
- **E04-REQ-39 — OSRM no sustituye lo observado:** El sistema shall no usar la distancia planeada de OSRM para calcular los kilómetros del Viaje en el reparto.
- **E04-REQ-40 — Viaje partido por carga llena:** IF una Carga marcada como llena ocurre con un Viaje abierto, THEN el sistema shall partir el Viaje en la hora de la Carga.
- **E04-REQ-41 — Interpolación del corte:** WHEN una Carga llena parte un Viaje abierto, el sistema shall interpolar el corte con los Puntos de telemetría alrededor de la hora.
- **E04-REQ-42 — Asignación antes y después del corte:** El sistema shall asignar los kilómetros anteriores al corte al Tramo que cierra y los posteriores al Tramo que abre.
- **E04-REQ-43 — Reparto proporcional:** WHEN el Tramo de consumo se cierra, el sistema shall repartir sus litros y su costo entre los Viajes asociados en proporción a sus kilómetros.
- **E04-REQ-44 — Reparto marcado:** El sistema shall mostrar cada atribución por Viaje como «reparto del tramo», nunca como medición directa ([INV-7](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E04-REQ-45 — Atribución guardada:** El sistema shall guardar la atribución de consumo por Viaje al cerrar el Tramo de consumo.
- **E04-REQ-46 — Veredicto guardado como puerta:** El sistema shall leer el Veredicto de continuidad guardado de cada Viaje para calcular el reparto del Tramo de consumo.
- **E04-REQ-47 — Viaje incompleto no se descarta:** El sistema shall incluir en el reparto los kilómetros observados y estimados de un Viaje con Veredicto de continuidad incompleto o sin Veredicto.
- **E04-REQ-48 — Hueco estimado con OSRM:** WHEN un Viaje tiene un hueco de telemetría, el sistema shall estimar su distancia con OSRM entre los Puntos válidos que rodean el hueco.
- **E04-REQ-49 — Kilómetros estimados marcados:** El sistema shall marcar como estimados los kilómetros de cada hueco de telemetría.
- **E04-REQ-50 — Tramo incompleto se calcula:** IF un Viaje del Tramo de consumo tiene Veredicto de continuidad incompleto o no tiene Veredicto, THEN el sistema shall calcular el Tramo de consumo.
- **E04-REQ-51 — Tramo incompleto marcado:** El sistema shall mostrar el Tramo de consumo con la píldora «incompleto» y su motivo cuando algún Viaje tenga Veredicto incompleto o sin Veredicto.
- **E04-REQ-52 — Tramo incompleto no comparable:** El sistema shall no mostrar un Tramo de consumo incompleto como comparable a uno completo ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E04-REQ-53 — Reconciliación mientras no hay congelamiento:** WHILE los Veredictos de sus Viajes no estén congelados, WHEN llegan Puntos atrasados que cambian su Veredicto o kilómetros, el sistema shall recalcular el Tramo.
- **E04-REQ-54 — Ventana heredada del veredicto:** El sistema shall heredar la ventana de conciliación de los Veredictos de continuidad, de 72 horas por defecto, para el Tramo de consumo.
- **E04-REQ-55 — Tramo firme al congelarse:** WHEN los Veredictos de continuidad de los Viajes del Tramo se congelan, el sistema shall fijar su reparto, sus kilómetros y su comparación.
- **E04-REQ-56 — Sección Combustible del supervisor:** El sistema shall ofrecer al supervisor la sección Combustible con captura, Cargas de combustible, Tramos de consumo, reparto y comparación.
- **E04-REQ-57 — Vista del dueño en solo lectura:** El sistema shall mostrar al dueño la misma vista de Combustible en solo lectura y su vista global.
- **E04-REQ-58 — Referencia configurable por unidad:** El sistema shall permitir configurar un rendimiento de referencia por Unidad.
- **E04-REQ-59 — Administración del administrador:** El sistema shall permitir solo al `administrador` fijar y editar el rendimiento de referencia en el catálogo de unidades.
- **E04-REQ-60 — Autor y hora de la referencia:** WHEN el administrador guarda un rendimiento de referencia, el sistema shall registrar autor y hora del cambio.
- **E04-REQ-61 — Solo el administrador edita la referencia:** IF un Usuario distinto del `administrador` intenta editar el rendimiento de referencia, THEN el sistema shall rechazar la acción.
- **E04-REQ-62 — Guardado en L/100 km:** El sistema shall guardar el rendimiento de referencia en litros por 100 km.
- **E04-REQ-63 — Consumo del tramo en L/100 km:** El sistema shall calcular el consumo del Tramo de consumo en litros por 100 km.
- **E04-REQ-64 — Presentación en km/L:** El sistema shall mostrar el consumo del Tramo y la referencia en km/L con una sola conversión.
- **E04-REQ-65 — Desviación frente a la referencia:** El sistema shall mostrar la desviación del consumo del Tramo frente al rendimiento de referencia de la Unidad.
- **E04-REQ-66 — Referencia conservada por comparación:** El sistema shall guardar en cada comparación el rendimiento de referencia con el que se calculó.
- **E04-REQ-67 — Unidad sin referencia marcada:** IF la Unidad no tiene rendimiento de referencia, THEN el sistema shall marcarla como «sin referencia».
- **E04-REQ-68 — Comparación sin referencia incompleta:** El sistema shall marcar como incompleta la comparación de un Tramo cuya Unidad no tiene rendimiento de referencia ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E04-REQ-69 — Promedio de flota ponderado:** El sistema shall calcular el promedio de flota ponderado por los kilómetros de los Tramos de consumo completos.
- **E04-REQ-70 — Promedio de flota como contexto:** El sistema shall mostrar el promedio de flota como contexto y nunca como la vara de comparación de la Unidad.
- **E04-REQ-71 — Tramos incompletos fuera del promedio:** El sistema shall excluir del promedio de flota los Tramos de consumo incompletos.
- **E04-REQ-72 — Tramos incompletos listados aparte:** El sistema shall listar aparte los Tramos de consumo incompletos.
- **E04-REQ-73 — Comparación por tramo:** WHEN el Tramo de consumo está cerrado, el sistema shall comparar su consumo contra el rendimiento de referencia de la Unidad.
- **E04-REQ-74 (OKR-2) — Comparación por unidad sin trabajo manual:** El sistema shall dejar disponible la comparación de consumo de cada Unidad con referencia contra su rendimiento de referencia sin trabajo manual.
- **E04-REQ-75 (OKR-2) — Atribución a todos los viajes:** El sistema shall dejar atribución de consumo a todos los Viajes incluidos en un Tramo de consumo cerrado.

## Done when

- Una carga llena abre un tramo y la siguiente llena lo cierra acumulando las parciales intermedias; los litros y el costo se reparten entre los viajes de la unidad con arranque real en el intervalo, de todos los tipos incluido el viaje solo de carga, en proporción a sus kilómetros de telemetría, etiquetados como reparto (INV-7).
- Toda carga se captura por el supervisor sin exigir viaje previo, con litros, costo en MXN, marca de tanque lleno y hora de captura sin fecha retroactiva; corregirla guarda autor y hora y recalcula el tramo (INV-18).
- Un tramo con un viaje de veredicto incompleto o sin veredicto se calcula con los kilómetros observados y los huecos estimados por OSRM entre los puntos reales que los rodean; se muestra marcado `incompleto` y no comparable, queda fuera del promedio de flota y recalcula mientras los veredictos no estén congelados, con la ventana heredada de 72 horas por defecto (INV-9).
- El administrador fija la referencia por unidad en L/100 km con autor y hora; el consumo del tramo se compara contra ella y se muestra en km/L; sin referencia la unidad se marca y la comparación queda incompleta; el promedio de flota es contexto ponderado por kilómetros (OKR-2).

## Boundaries

- Non-goal: No mide consumo directo con sensor de tanque ni permite captura por el operador en campo.
- Non-goal: No captura odómetro ni kilometraje a mano; los kilómetros salen de la telemetría de E05.
- Non-goal: No genera reportes históricos multi-periodo (pertenece a `epic-comparacion-historica`) ni la vista completa de viaje planeado contra real (pertenece a `epic-planeado-contra-real`).
- Touch point: OSRM (red interna) — distancia de la ruta planeada y estimación de huecos de telemetría entre puntos reales; solo el backend lo consulta.

## References

- [parent - _bmad-output/initiative-geokontrol/initiative-geokontrol.md, section Capabilities]
- [prd - _bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md, section Epic map (E04)]
- [prd-epic - _bmad-output/initiative-geokontrol/tickets/epic-combustible/prd-epic-combustible/prd-epic-combustible.md, v1.3.0, 75 requisitos]
- [architecture - _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md, section Capability map y Consistency conventions]

## Notes

- Decision: 2026-12-09 - Retirado `INV-21` de este ticket, en frontmatter, `Description`, `Invariants` y `Done when`, para alinearlo con su retiro del PRD y de la espina el 2026-12-08: cada viaje, incluido el de combustible, sale y vuelve al centro de distribución, así que no existe la cadena sin regreso. La parada de carga dentro de la secuencia del viaje la entrega `epic-agrupacion-y-asignacion` (E02), no esta épica.
- Decision: 2026-12-14 - OQ-11 cerrada por el dueño (opción D): cada unidad tiene un rendimiento de referencia fijado por gerencia y administrado por el administrador desde el catálogo de unidades; el dueño solo consulta métricas y la vista global. El promedio de la flota es un dato de contexto calculado por el sistema, no la vara de juicio. La referencia se guarda en litros por 100 km y se muestra en km/L con una sola conversión; cada comparación conserva la referencia con la que se hizo; una unidad sin referencia se marca «sin referencia» y su comparación queda incompleta (`INV-9`).
- Decision: 2026-12-14 - Respuestas del dueño a `E04-OQ-01`..`E04-OQ-07` cerradas y plegadas en `prd-epic-combustible` v1.3.0 (final).
- Decision: 2026-12-15 - Adoptado `prd-epic-combustible` v1.3.0 (final) en un solo pase: 75 requisitos `E04-REQ-01`..`E04-REQ-75` en `Requirements`, `OKRs`, `Done when`, `companions` y referencias; la épica queda `refined: true` y sin preguntas abiertas.
- Decision: 2026-12-15 - Revisado `E02`: `E02-REQ-32` («alta al inicio y reubicación» de la parada de gasolinera) no contradice a `E04-OQ-01`: la parada entra al inicio por defecto y es reubicable a cualquier posición de la secuencia; el contrato de `E02` no cambia.

- [architecture - `_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md`, AD-42..AD-54 y esquema de cargas, tramos, atribución, foto y referencia]
- [contract - `_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml`, 24 DTOs y 14 endpoints]

- Decision: 2026-12-15 — Adoptado rch-epic-combustible (v1, final) con su contract.yaml (24 DTOs, 14 endpoints): decisiones AD-42..AD-54, migraciones propuestas 202612150001..005 y nueve códigos FUEL_* nuevos; el diseño cubre los 75 requisitos y el sustrato de OKR-2. Quedan como supuestos no bloqueantes A-E04-1..7 en el diseño. Las enmiendas a la espina (AD-6, AD-25, Contract Index, nota AD-11/AD-13) y la nota obsoleta de E02 quedan pendientes del arquitecto y anotadas en deferred-work.md.

- [ux-epic - `_bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/ux-epic-combustible.md`, pantallas, flujos, estados y preguntas cerradas]
- [experience - `_bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md`, contrato de experiencia y mapa de requisitos]
- [mockups - `_bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/mockups/combustible-1.html` y `unidades-referencia.html`]

- Decision: 2026-12-15 - Adoptado `ux-epic-combustible` (final) con su `EXPERIENCE.md` y dos mockups promovidos; el sistema UX quedó actualizado (superficie Combustible para supervisor y dueño, dos unidades en dos pantallas, fuera la captura de odómetro y las salidas encadenadas). Preguntas del dueño cerradas en el UX: Vista global abre en últimos 30 días (Mexico/Mexico_City), columna Consumo acumulado por unidad, el supervisor conserva la Vista global completa y la hora de carga opcional admite una hora posterior a la captura sin tope (solo se rechaza la anterior, INV-18).

- Decision: 2026-12-15 — Corte aprobado por el dueño: cuatro entradas en el orden del Chunky story slice map (4.1 salida, captura y corrección; 4.2 tramo y reparto; 4.3 viaje incompleto, huecos y reconciliación; 4.4 referencia, comparación y vistas por rol). La 4.1 y la 4.2 quedan detalladas como Refined Stories con sus casos de verificación; la 4.3 y la 4.4 permanecen delgadas con refine=true para detallarlas al recogerlas. Dependencias: 4.1 tras E02; 4.2 tras 4.1 y E05; 4.3 tras 4.2; 4.4 tras 4.2 y 4.3. El dueño decidió no fijar techos de tamaño por archivo en las historias.
- Decision: 2026-12-16 — E04 cerrada en `done` con retrospectiva `accepted-with-open-items` (epic-combustible-retrospective.md, veredicto y ADR confirmados por el dueño), las cuatro historias 4.1–4.4 en `done`, las acciones fix-now aplicadas en `7549655` y cerradas en `d82d0b4`, y la deuda diferida repartida en 12 tickets de `_bmad-output/backlog/` (9 listos y 3 con decisión de arquitectura/producto pendiente); `deferred-work.md` quedó depurado con las entradas de E04 resueltas o enlazadas a su ticket.
