---
id: 3
type: story
title: "Viaje incompleto, huecos estimados y reconciliación"
parent: epic-combustible
covers: [E04-REQ-47, E04-REQ-48, E04-REQ-49, E04-REQ-50, E04-REQ-51, E04-REQ-52, E04-REQ-53, E04-REQ-54, E04-REQ-55, E04-REQ-75]
okrs: [OKR-2]
invariants: [INV-9, INV-15]
context: [
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible.md,
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/prd-epic-combustible/prd-epic-combustible.md,
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md,
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml,
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md,
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/mockups/combustible-1.html,
  _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md,
  _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md,
  _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml,
]
after: [2]
refined: true
hitl: false
risk: high
---

# Viaje incompleto, huecos estimados y reconciliación

## Description

Un viaje con veredicto incompleto o sin veredicto no se descarta: sus kilómetros observados suman y cada hueco se estima con OSRM entre los puntos reales que lo rodean, marcado como estimado; el tramo se marca incompleto, queda fuera del promedio de flota y recalcula con la ventana heredada de 72 horas hasta el congelamiento.

## Requirements

- **E04-REQ-47 — Viaje incompleto no se descarta:** El sistema shall incluir en el reparto los kilómetros observados y estimados de un Viaje con Veredicto de continuidad incompleto o sin Veredicto.
- **E04-REQ-48 — Hueco estimado con OSRM:** WHEN un Viaje tiene un hueco de telemetría, el sistema shall estimar su distancia con OSRM entre los Puntos válidos que rodean el hueco.
- **E04-REQ-49 — Kilómetros estimados marcados:** El sistema shall marcar como estimados los kilómetros de cada hueco de telemetría.
- **E04-REQ-50 — Tramo incompleto se calcula:** IF un Viaje del Tramo de consumo tiene Veredicto de continuidad incompleto o no tiene Veredicto, THEN el sistema shall calcular el Tramo de consumo.
- **E04-REQ-51 — Tramo incompleto marcado:** El sistema shall mostrar el Tramo de consumo con la píldora «incompleto» y su motivo cuando algún Viaje tenga Veredicto incompleto o sin Veredicto.
- **E04-REQ-52 — Tramo incompleto no comparable:** El sistema shall no mostrar un Tramo de consumo incompleto como comparable a uno completo ([INV-9](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E04-REQ-53 — Reconciliación mientras no hay congelamiento:** WHILE los Veredictos de sus Viajes no estén congelados, WHEN llegan Puntos atrasados que cambian su Veredicto o kilómetros, el sistema shall recalcular el Tramo.
- **E04-REQ-54 — Ventana heredada del veredicto:** El sistema shall heredar la ventana de conciliación de los Veredictos de continuidad, de 72 horas por defecto, para el Tramo de consumo.
- **E04-REQ-55 — Tramo firme al congelarse:** WHEN los Veredictos de continuidad de los Viajes del Tramo se congelan, el sistema shall fijar su reparto, sus kilómetros y su comparación.
- **E04-REQ-75 (OKR-2) — Atribución a todos los viajes:** El sistema shall dejar atribución de consumo a todos los Viajes incluidos en un Tramo de consumo cerrado.

## Invariants & Boundaries

- Binding invariants: `INV-9` (métrica incompleta marcada), `INV-15` (aislamiento por empresa).
- Must not change: la regla del veredicto de continuidad de E05, su umbral ni su ventana de 72 h; E05 sigue siendo el único que calcula `trip_verdicts` y lo congela, y E04 solo lee el veredicto guardado y usa la ventana de `company_settings` sin cambiar sus filas ni reglas. El trigger `trip_verdicts_fuel_enqueue` solo encola y no modifica la fila del veredicto.
- Must not change: `telemetry_points` no se escribe ni se crea; la preferencia de fuente (`classifyPreferred`, ±90 s) y la distancia observada de E05 se respetan; nada de odómetro ni de la ruta planeada como sustituto de lo observado.
- Must not change: OSRM solo lo llama `apps/api` con `osrmClient.route({ originLat, originLng, destLat, destLng })` (servicio `/route`, sin la ruta planeada completa del viaje); ni la web, ni el móvil, ni el worker llaman OSRM; la llamada ocurre fuera de la transacción que escribe el tramo.
- Must not change: si OSRM no responde, el hueco no se estima, queda con su motivo en `unestimatedGaps` y el tramo conserva `incompleto`; nunca se presenta como completo ni se estima a mano. La cuerda entre los extremos del hueco no se suma como observada.
- Must not change: el reparto se marca siempre `attribution_kind = 'reparto_del_tramo'` y la suma de atribuciones coincide al centavo con los totales del tramo; el tramo abierto no calcula piezas, reparto ni comparación; un tramo con `frozen_at` no se recalcula ni se modifica, y una corrección de métricas que lo afecte responde `409 FUEL_SEGMENT_FROZEN`.
- Must not change: la cola de reconciliación y la caché de huecos viven en base (`fuel_segment_recalc_requests`, `fuel_gap_estimates`), no en memoria; la costura interna es `POST /api/v1/internal/fuel/reconcile` con `X-Internal-Token` y queda fuera del alcance cambiar el contrato interno `start-by-unit` de E02.
- Fuera de esta historia: la administración del rendimiento de referencia por el administrador, la vista global, el promedio de flota y los estados de comparación por rol son de la historia 4.4. La versión vigente de comparación del tramo cerrado se escribe en cada recálculo y al congelar porque `E04-REQ-55` la fija y los triggers de congelamiento bloquean altas posteriores; la 4.4 conserva su administración, presentación y pruebas de referencia.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E04-REQ-47, E04-REQ-48, E04-REQ-49 | Viaje con veredicto guardado `incompleto` (y variantes sin fila y `excluido`) y puntos preferidos válidos antes y después de un hueco de celdas de 10 min ancladas en `started_at`; OSRM responde `ruta_disponible` | El viaje no se descarta; los km observados excluyen la cuerda entre los extremos del hueco; el hueco se estima con OSRM entre el último punto real antes y el primero después, se guarda en `estimatedGaps` con `estimated: true` y su distancia, y suma en `distanceEstimatedM`; `distanceM = observed + estimated` en pieza y tramo; el reparto usa los km totales y la atribución conserva `reparto_del_tramo`; la caché `fuel_gap_estimates` guarda el par de puntos reales | Test unitario de `@geokontrol/fuel` con adaptador OSRM falso + Integración (PostgreSQL) |
| E04-REQ-47, E04-REQ-48, E04-REQ-49, E04-REQ-75 | Viaje con veredicto guardado `completo`; corte de una carga llena dentro de un hueco estimado | El viaje `completo` no estima huecos y usa solo la distancia observada; si un corte de llena cae dentro de un hueco estimado, la distancia estimada se reparte por la misma fracción temporal entre el tramo que cierra y el que abre, y cada tramo guarda su parte | Test unitario de `@geokontrol/fuel` + Integración (PostgreSQL) |
| E04-REQ-48, E04-REQ-49, E04-REQ-50, E04-REQ-51, E04-REQ-52 | Hueco sin punto antes o después, OSRM responde `fuera_de_cobertura` o falla con timeout; tramo con viaje incompleto o sin veredicto | El hueco queda en `unestimatedGaps` con su motivo (`sin_punto_antes`, `sin_punto_despues`, `fuera_de_cobertura`, `ruteo_no_disponible`) y aporta 0 km; el tramo se calcula con sus km observados y los huecos que sí se estimaron, queda `completeness = 'incompleto'` con `hueco_sin_estimar` y el motivo del viaje, se muestra con la píldora «incompleto» y su motivo, y su comparación queda incompleta sin desviación válida ni presentación como completo; las atribuciones siguen existiendo para todos los viajes | Test unitario de `@geokontrol/fuel` + Integración (PostgreSQL) + Test de componente web |
| E04-REQ-48, E04-REQ-49, E04-REQ-53 | Fallo transitorio de OSRM en un hueco y reintento posterior; OSRM responde bien después | Ante el fallo, `ruteo_no_disponible` no se cachea, se deja de llamar a OSRM para los huecos restantes de la corrida y la solicitud se reprograma con espera creciente 15/30/60 min (tope 60) y `attempts`; `ruta_disponible` y `fuera_de_cobertura` se cachean y no se vuelven a consultar para el mismo par de puntos; el reintento exitoso agrega los km estimados y retira `hueco_sin_estimar`, sin tocar un tramo congelado; el tramo con veredicto incompleto sigue incompleto por su veredicto | Integración (PostgreSQL) con OSRM falso |
| E04-REQ-53, E04-REQ-54 | Punto atrasado aceptado por push y por barrido de E05 que cambia el veredicto o los km de un viaje dentro de un tramo cerrado no congelado; cambio de veredicto en `trip_verdicts` | Tras `recalculateVerdictsForPoint` y en la misma transacción se llama a `enqueueFuelRecalcForPoint`, que coalesce una fila por tramo con `punto_atrasado` en `fuel_segment_recalc_requests`; el trigger `trip_verdicts_fuel_enqueue` encola `veredicto` al cambiar el veredicto de un viaje con pieza; `POST /api/v1/internal/fuel/reconcile` con `X-Internal-Token` toma hasta 50 solicitudes vencidas (o `segmentIds` de 1 a 100) y recalcula piezas, km, huecos, reparto y la versión vigente de comparación; la solicitud se borra al procesar con éxito; los tramos abiertos y congelados no se encolan; sin token la costura responde `401 UNAUTHORIZED` | Integración (PostgreSQL) + Test API |
| E04-REQ-55, E04-REQ-54 | Tramo cerrado con todos sus viajes con `trip_verdicts.frozen_at` (incluido `excluido`) y sin solicitud pendiente; tramo sin viajes con `closed_at` anterior a la ventana de `company_settings` (72 h por defecto); tramo con viaje abierto sin veredicto o con solicitud pendiente; `includeFreeze = false` | El endpoint interno congela el tramo elegible escribiendo `frozen_at` y reporta `frozen` en la respuesta; el tramo sin viajes se congela solo al cumplirse la ventana `verdict_reconciliation_hours` heredada (probada con valor distinto de 72); un tramo abierto, con viaje sin veredicto o con cola pendiente no se congela; con `includeFreeze = false` no se congela ninguno; ya congelado, sus piezas, km, reparto y comparación vigente rechazan cambios por triggers y una corrección de métricas responde `409 FUEL_SEGMENT_FROZEN`; un punto atrasado posterior no cambia el veredicto congelado de E05 | Integración (PostgreSQL) |
| E04-REQ-53, E04-REQ-55 | Cierre o recálculo de tramo cerrado no congelado con la unidad con referencia y sin referencia; dos recálculos sucesivos; congelamiento | Cada recálculo inserta una versión nueva en `fuel_segment_comparisons` con `is_current = true` y apaga la anterior, copiando la referencia vigente de la unidad (o `null` con motivo `sin_referencia`), consumo en L/100 km, km/L derivado por `l100kmToKmPerL` y desviación solo si el tramo es completo y tiene referencia; la `comparison` vigente viaja en el resumen y el detalle de tramo; al congelar, la comparación vigente queda fija y no admite nuevas versiones por trigger | Integración (PostgreSQL) + Test API |
| E04-REQ-50, E04-REQ-53, E04-REQ-55 | Tramo cerrado no congelado anterior con `calculated_at IS NULL`; ejecución del trabajo del worker `fuel-reconcile` cada 5 min bajo `FUEL_RECONCILE_ADVISORY_LOCK_KEY` con `{}` | El trabajo llama a la costura interna con `X-Internal-Token`; sin `API_BASE_URL` o `INTERNAL_API_TOKEN` registra advertencia y no llama; la reconciliación incluye en el lote los cerrados no congelados con `calculated_at IS NULL` (hasta 50) y los recalcula sin tocar los congelados; la respuesta cuenta `recalculated`, `retried`, `frozen` y `failed`; un fallo de API deja la cola para el siguiente ciclo | Test unitario del worker + Integración (PostgreSQL) |
| E04-REQ-49, E04-REQ-51, E04-REQ-52, E04-REQ-53, E04-REQ-54, E04-REQ-55 | Tramos y detalle en `/combustible/tramos` con un tramo incompleto con huecos estimados y sin estimar, un tramo cerrado en conciliación y un tramo firme | El detalle separa `observados + estimados`, la fila del viaje muestra `+ X.X km estimados` y `Ver huecos` con los huecos estimados y los no estimados con su motivo y `sin estimar`; el tramo incompleto muestra píldora `incompleto` con motivos, nota `No comparable a un tramo completo · fuera del promedio de flota` y sin desviación; el cerrado no firme muestra `en conciliación` con el pie correspondiente; el firme muestra `firme` y `Firme desde <fecha hora>`; los estados de carga, vacío y error se conservan | Test de componente web |

Verify: un tramo con un viaje incompleto o sin veredicto se calcula con sus kilómetros observados y cada hueco estimado con OSRM marcado como estimado; se muestra incompleto y no comparable; un punto atrasado que cambia el veredicto lo recalcula antes del congelamiento y al congelarse queda firme.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible.md, section Requirements (E04-REQ-47..55, 75)
- prd-epic — _bmad-output/initiative-geokontrol/tickets/epic-combustible/prd-epic-combustible/prd-epic-combustible.md, sections E04-UJ-2 (4-5), Requirements e Instrumentation (Contramétrica y Reconciliación)
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md, sections Component and state flows (Huecos y estimación con OSRM, Reparto/comparación y promedio de flota, Reconciliación y congelamiento), Data schema and migrations (fuel_segment_comparisons, fuel_segment_recalc_requests y fuel_gap_estimates), Invariants and decisions (AD-46, AD-48, AD-49, AD-50, AD-53)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml, grupos tramos, interno y automation, DTOs FuelEstimatedGap/FuelUnestimatedGap/FuelSegmentComparison/ReconcileFuelRequest/ReconcileFuelResponse y constants (coverage_cell_minutes, fuel_reconcile_interval_minutes, fuel_reconcile_batch_size, fuel_gap_retry_minutes)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml, veredicto de continuidad, ventana verdict_reconciliation_hours y costura interna X-Internal-Token
- design — _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md, sections Screens and surfaces, State patterns (Tramo cerrado en conciliación, Tramo firme, Tramo incompleto, Tramo incompleto con huecos estimados), Key flows (E04-UJ-2)
- mockup — _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/mockups/combustible-1.html, estados Tramos, detalle incompleto, tramo firme y huecos estimados
- design system — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md, sections Colors y Components

## Notes

- Decision: 2026-12-15 — `E04-REQ-75 (OKR-2)` se comparte con la historia 2: la 2 verificó la atribución a todos los viajes de un tramo cerrado con viajes completos y la 3 verifica que el viaje incompleto o sin veredicto conserva atribución con kilómetros observados y estimados marcados.
- Decision: 2026-12-15 — lo diferido por la revisión de la historia 2 pasa a esta historia: consumidor de `fuel_segment_recalc_requests`, `enqueueFuelRecalcForPoint` en push y barrido de E05, backfill de tramos cerrados no congelados con `calculated_at IS NULL`, costura interna `POST /api/v1/internal/fuel/reconcile` y trabajo `fuel-reconcile` del worker; la ventana de reconciliación se lee de `company_settings` con `loadTrackingSettings` sin cambiar E05.
- Decision: 2026-12-15 - aprobado por el dueño: la historia 4.3 escribe la versión vigente de comparación del tramo cerrado en cada recálculo y al congelar con la referencia vigente de `units` (o `sin_referencia`), porque `E04-REQ-55` manda fijar la comparación al congelarse y los triggers de congelamiento bloquean altas posteriores en `fuel_segment_comparisons`; la administración de la referencia, la vista global, el promedio de flota y los estados de comparación por rol quedan en la historia 4.4.
- Decision: 2026-12-15 - cerrada en `done` por el dueño. Verificación de esta corrida sobre `b94c634` a las 21:08–21:12 locales: `@geokontrol/core` 23/23, `@geokontrol/telemetry` 200/200, `@geokontrol/fuel` 13/13, `@geokontrol/worker` 67/67 (6 archivos), `@geokontrol/web` 213/213 (10 archivos) y `@geokontrol/api` 338/338 (22 archivos, incluido `e04-fuel-reconcile.test.ts` 10/10) contra PostgreSQL 18 desechable en el puerto 55432, con `pnpm -r typecheck` limpio (21:12:20–21:12:51). No aparecieron fallos de reloj. Se revisaron la detección de huecos y la exclusión de la cuerda observada, la costura interna con token y cuerpo opcional, el encolado de puntos atrasados en push y barrido, el backfill de cerrados con `calculated_at IS NULL`, la ventana de congelamiento heredada de `company_settings`, la escritura versionada de la comparación vigente y la exposición de huecos, estados de conciliación y tramo firme en la web; los parches críticos de la revisión quedaron en `b94c634` y los diferidos nuevos en `deferred-work.md`.
