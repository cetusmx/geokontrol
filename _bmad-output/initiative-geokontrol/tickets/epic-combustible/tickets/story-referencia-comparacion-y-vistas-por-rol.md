---
id: 4
type: story
title: "Referencia, comparación y vistas por rol"
parent: epic-combustible
covers: [E04-REQ-56, E04-REQ-57, E04-REQ-58, E04-REQ-59, E04-REQ-60, E04-REQ-61, E04-REQ-62, E04-REQ-63, E04-REQ-64, E04-REQ-65, E04-REQ-66, E04-REQ-67, E04-REQ-68, E04-REQ-69, E04-REQ-70, E04-REQ-71, E04-REQ-72, E04-REQ-73, E04-REQ-74]
okrs: [OKR-2]
invariants: [INV-9, INV-15]
context: [
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible.md,
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/prd-epic-combustible/prd-epic-combustible.md,
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md,
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml,
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md,
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/mockups/combustible-1.html,
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/mockups/unidades-referencia.html,
  _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md,
  _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md,
]
after: [2, 3]
refined: true
hitl: false
risk: medium
---

# Referencia, comparación y vistas por rol

## Description

El administrador fija y edita el rendimiento de referencia por unidad en litros por 100 km con autor y hora; el consumo del tramo se compara contra la referencia en km/L con su desviación, el promedio de flota es contexto ponderado por kilómetros y el supervisor y el dueño consultan la sección Combustible en sus vistas.

## Requirements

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

## Invariants & Boundaries

- Binding invariants: `INV-9` (métrica incompleta marcada), `INV-15` (aislamiento por empresa).
- Must not change: `GET /api/v1/admin/catalogos`, `AdminUnitSchema` ni las rutas y columnas de unidades que leen E02 y E09; la referencia se administra por el recurso propio de E04 en la pestaña de unidades y una unidad sin referencia se marca `sin referencia` sin romper el catálogo.
- Must not change: la referencia se guarda en L/100 km (`units.fuel_reference_l100km`, `NUMERIC(5,2)`, rango `0.01..100.00`, `NULL` = sin referencia); la pantalla de administración habla solo en L/100 km y las pantallas de Combustible muestran km/L; la UI no convierte, los DTO traen `consumptionKmPerL` y `referenceKmPerL` derivados por `l100kmToKmPerL` en el backend.
- Must not change: la regla del veredicto de continuidad de E05, la ventana de reconciliación de 72 h ni el cálculo de tramos, huecos, reconciliación y congelamiento de 4.3; la 4.3 escribe la versión de comparación del tramo cerrado y su referencia conservada y la 4.4 no modifica comparaciones ya guardadas al cambiar la referencia.
- Must not change: el promedio de flota es contexto ponderado por km de tramos cerrados completos con distancia > 0 y comparación vigente; nunca es la vara de la unidad; los tramos incompletos quedan fuera y se listan aparte; el consumo acumulado por unidad se calcula solo sobre sus tramos completos y no se compara con el promedio ni con la referencia.
- Must not change: el reparto sigue marcado como `reparto_del_tramo` (INV-7) y no se recalcula aquí; un tramo abierto no tiene comparación y muestra `Se calcula al cerrar`; el dueño no ve acciones de escritura y el administrador no captura cargas ni entra a Combustible; `E06` sigue siendo dueño del informe mensual y la banda de `KR-2.1`.
- Fuera de esta historia: el informe mensual, la comparación multi-periodo y la banda de `KR-2.1` (E06); la ficha completa de viaje planeado contra real (E08); cambios de esquema no previstos en las migraciones de 4.1 (las columnas de referencia y la tabla de comparaciones ya existen).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E04-REQ-58, E04-REQ-59, E04-REQ-60, E04-REQ-61, E04-REQ-62 | `GET /api/v1/admin/combustible/referencias` y `PUT /api/v1/admin/combustible/unidades/:id/referencia` con sesión de `administrador`; fijar `"8.20"`, editarlo y retirarlo con `null`; intentos con `supervisor`, `dueno` y `operador`; valores `0`, `100.01`, `"8.205"`, no numérico y campos extra; unidad inexistente | El listado devuelve todas las unidades activas e inactivas ordenadas por código con `fuelReferenceL100km` (dos decimales o `null`), `referenceKmPerL` derivado y autor/hora del último cambio; el `PUT` guarda el valor en `units.fuel_reference_l100km` en L/100 km, registra `fuel_reference_updated_by/at` y `updated_by/at` en UTC y responde el recurso actualizado; `null` deja `sin referencia` conservando la auditoría; los demás roles reciben `403`; los valores inválidos responden `400 VALIDATION_ERROR` con `fields.fuelReferenceL100km`; la unidad inexistente responde `404 CATALOG_ENTRY_NOT_FOUND`; `GET /admin/catalogos` y el alta/edición de E09 siguen intactos | Integración (PostgreSQL) + Test API |
| E04-REQ-63, E04-REQ-64, E04-REQ-65, E04-REQ-73 | Tramo cerrado completo con distancia > 0 y unidad con referencia frente a tramo abierto y tramo sin distancia | El consumo se calcula en L/100 km a 4 decimales con `litros * 100000 / distancia_m` y se guarda en la comparación vigente; `consumptionKmPerL` y `referenceKmPerL` salen a 4 decimales de `l100kmToKmPerL`; la desviación a 2 decimales con signo es `(consumo - referencia) / referencia * 100` (positiva = consume más L/100 km); la UI de Tramos y del detalle muestra consumo y referencia en km/L y la dirección `consume más`, `consume menos` o `igual que la referencia`, nunca como «% de rendimiento km/L»; un tramo abierto no tiene comparación y muestra `Se calcula al cerrar` | Test unitario de `@geokontrol/fuel` + Integración (PostgreSQL) + Test de componente web |
| E04-REQ-64, E04-REQ-66 | Referencia A fijada por el administrador y un tramo cerrado evaluado con ella; después el administrador cambia la referencia a B; nuevo tramo cerrado y tramo no congelado que recalcula | La comparación y el tramo ya evaluados conservan la referencia A y su desviación; el cambio por `PUT` no toca comparaciones guardadas; el tramo nuevo o recalculado no congelado recibe una comparación nueva con la referencia B y la versión anterior queda `isCurrent = false`; un tramo congelado mantiene su comparación y su referencia; la UI muestra «Referencia usada» con el subtítulo de referencia conservada al evaluar el tramo | Integración (PostgreSQL) + Test API |
| E04-REQ-67, E04-REQ-68 | Unidad sin referencia; alta o retiro de referencia con `null`; tramo cerrado de esa unidad | La unidad se marca `sin referencia` en listados, detalle y catálogo; su comparación vigente tiene `referenceL100km = null`, `referenceKmPerL = null`, `deviationPct = null`, `isComplete = false` con motivo `sin_referencia`; el consumo del tramo puede mostrarse pero no hay desviación válida ni presentación como comparable; si además el tramo está incompleto se muestran ambas píldoras y ambos motivos y el bloque dice `No comparable · sin referencia`; las comparaciones anteriores a retirar la referencia conservan la suya | Integración (PostgreSQL) + Test API + Test de componente web |
| E04-REQ-69, E04-REQ-70, E04-REQ-71, E04-REQ-72 | `GET /api/v1/fuel/overview` con tramos cerrados completos de varias unidades, tramos incompletos, una unidad sin referencia y una unidad sin tramos; filtros `unitId`, `from` y `to` (fechas locales de `America/Mexico_City` aplicadas a `closedAt`); sesiones de `supervisor`, `dueno` y `administrador` | El promedio de flota es `Σ litros / Σ km * 100` ponderado por km de los cerrados con `completeness = 'completo'`, `distanceM > 0` y comparación vigente (incluye unidades sin referencia, excluye incompletos) y su km/L sale de `l100kmToKmPerL`; `incompleteSegments` lista aparte los cerrados incompletos con sus motivos; los totales `totalDistanceM`, `totalLiters`, `segmentCount` e `incompleteSegmentCount` son coherentes; `units[]` incluye todas las unidades (activas e inactivas) con referencia o `hasReference = false`, conteos de completos e incompletos, consumo acumulado solo de completos o `null`, `latestSegment` con su comparación conservada o `null`; los filtros recortan unidades, flota e incompletos de forma coherente; el administrador recibe `403` | Integración (PostgreSQL) + Test API |
| E04-REQ-56, E04-REQ-57 | Sesión de `supervisor`, `dueno` y `administrador` en `/combustible` | El `supervisor` entra por defecto a `/combustible/tramos` y conserva captura, corrección, foto y la Vista global completa; el `dueno` entra por defecto a `/combustible/global`, recorre Tramos, Cargas y Vista global y abre detalles sin ver botones de captura, corrección, foto ni edición; el `administrador` no ve la entrada en su navegación y la URL directa lo redirige a su inicio; `Combustible` aparece en la navegación de supervisor y dueño; la vista de Tramos y Cargas del dueño es la misma en solo lectura | Test de componente web |
| E04-REQ-69, E04-REQ-70, E04-REQ-71, E04-REQ-72 | Pestaña `Vista global` en `/combustible/global` con rango inicial de últimos 30 días (`Desde` = hoy − 29 días, `Hasta` = hoy en `America/Mexico_City`), filtros editables, `Limpiar filtros`, datos con completos, incompletos y unidades sin tramos o sin referencia | La tarjeta `Promedio de flota` muestra `averageKmPerL`, la leyenda de contexto ponderado por km de tramos completos que no es la vara y los totales, o `Promedio de flota: sin tramos completos todavía`; la tabla `Por unidad` muestra unidad (con píldora `inactiva` si aplica), referencia en km/L o `sin referencia`, último tramo cerrado con consumo y desviación o `Sin tramo cerrado`/`No comparable`, `Consumo acumulado` con `N completos · M incompletos` o `Sin tramos completos`, y estado; el promedio nunca se usa como referencia de la fila; al seleccionar una unidad aparece `Abrir tramo`, que navega a `/combustible/tramos?segment=<id>`; `Tramos incompletos` se lista aparte con la nota de no comparables y fuera del promedio; el rango por defecto viaja como `from`/`to` y `Limpiar filtros` consulta todo el histórico; hay estados de carga, vacío, sin resultados por filtro y error con `Reintentar` | Test de componente web |
| E04-REQ-58, E04-REQ-59, E04-REQ-60, E04-REQ-61, E04-REQ-62, E04-REQ-64, E04-REQ-67, E04-REQ-68 | Pestaña `Unidades` de `/admin/catalogos/unidades` con sesión de `administrador`: alta y edición con referencia, valor fuera de rango o con tres decimales, guardado exitoso, retiro de referencia y fallo del guardado de la referencia; sesiones de otros roles | La columna `Referencia (L/100 km)` muestra el valor a dos decimales o la píldora `sin referencia` y el autor/hora del último cambio o `Sin captura`; el alta y el `detail-drawer` incluyen el campo con rango `0.01 a 100.00`, ayuda de vacío = sin referencia y errores de campo y franja; vacío guarda `null`; primero se guardan los campos de E09 y luego la referencia si cambió (en alta primero se crea la unidad); si falla la referencia la unidad queda guardada y el drawer sigue abierto para reintentar; las franjas `ok` confirman el valor nuevo y que las comparaciones ya cerradas conservan la suya; el administrador solo ve `L/100 km` en esta pantalla y ningún otro rol ve ni edita el campo ni entra a las rutas E04 | Test de componente web + Integración (PostgreSQL) |

Verify: el administrador guarda la referencia con autor y hora; el tramo cerrado muestra su consumo en km/L contra la referencia con la referencia conservada; una unidad sin referencia se marca y su comparación queda incompleta; el promedio de flota excluye los tramos incompletos y se muestra como contexto.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible.md, section Requirements (E04-REQ-56..74)
- prd-epic — _bmad-output/initiative-geokontrol/tickets/epic-combustible/prd-epic-combustible/prd-epic-combustible.md, sections E04-UJ-3, E04-UJ-4, Requirements, Instrumentation y Product specifics
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md, sections Story seam contracts, Data schema and migrations (units fuel_reference y fuel_segment_comparisons), Component and state flows (Reparto, comparación y promedio de flota; Administración de la referencia por unidad), Invariants and decisions (AD-52, AD-53, AD-54)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml, grupos vista_global y administracion, DTOs FuelSegmentComparison, FleetContext, FleetUnitFuelSummary, FleetFuelSummary, AdminUnitFuelReference y UpdateUnitFuelReferenceRequest, revisión de roles y settings.reference
- design — _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md, sections Screens and surfaces (Vista global, Campo de referencia de la unidad, Combustible), Component patterns (comparison-block, fleet-context-card, fuel-reference-field), State patterns y Key flows (E04-UJ-3 y E04-UJ-4)
- mockup — _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/mockups/combustible-1.html, estados Vista global, sin referencia, dueño solo lectura y detalle de tramo
- mockup — _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/mockups/unidades-referencia.html, columna y campo Rendimiento de referencia en Unidades (alta, edición, sin referencia, error de rango)
- design system — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md, sections Colors y Components

## Notes

- Decision: 2026-12-15 — la escritura de la versión de comparación del tramo cerrado (con la referencia vigente conservada o `sin_referencia`) quedó en la historia 4.3 por decisión aprobada del dueño; esta historia 4.4 completa la administración de la referencia por el administrador, la presentación y pruebas de comparación por tramo y por rol, la vista global con el promedio de flota como contexto y el consumo acumulado por unidad.
- Decision: 2026-12-15 — la Vista global abre con los últimos 30 días en `America/Mexico_City` (hoy − 29 días a hoy), el supervisor conserva la Vista global completa y el dueño la usa como entrada; `Limpiar filtros` consulta todo el histórico disponible.
- Decision: 2026-12-15 — historia aprobada por el dueño; queda `refined: true` para construirla cuando cierre la historia 4.3.
