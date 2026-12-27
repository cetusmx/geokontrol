---
epic: epic-planeado-contra-real
date: 2026-12-26
verdict: accepted-with-open-items
criteria: declared
headless: false
---

# Retrospectiva - E08: Planeado contra real

> Ejecutada el 2026-12-26 y confirmada por el dueño el 2026-12-27. Revisa la evidencia de la épica tras la adopción de evidencia de E03 y la captura del fixture real de E07 Fase 1. El veredicto confirmado es `accepted-with-open-items` (`criteria: declared`).

## Epic summary

- **Épica revisada:** [`epic-planeado-contra-real.md`](epic-planeado-contra-real.md) - `E08`, capacidad `CAP-10`, `OKR-1` (`KR-1.1`), invariantes `INV-7, INV-9, INV-10, INV-15`; `69` requisitos `E08-REQ-01..E08-REQ-69`; riesgo `medium`; contrato `v1.1.0` (adopción aditiva de E03 `v1.3.0`).
- **Tickets y estado actual (`tickets.py status`), en orden de construcción:**
  - `8.1` *Ficha del viaje: tiempo, pedido, trayectoria y corredor* - `status: done`, `state: done`; compuerta dura de fixture real cumplida el 2026-12-26.
  - `8.2` *Combustible atribuido como reparto del tramo* - `status: done`, `state: done`.
  - `8.3` *Viajes no comparables, reconciliación y base para E06* - `status: done`, `state: done`.
- **Tickets en `built`:** ninguno. **Tickets sin terminar (`pending_tickets`):** ninguno (`[]`).
- **Cobertura (`tickets.py trace epic-planeado-contra-real`):** `refined: true`; `69/69` requisitos cubiertos, `uncovered_ids: []`, `dangling_covers: []`, `covers_drift: []`, `missing_context: []`; `OKR-1` mapeado y `unmapped_okrs: []`; invariantes `INV-7, INV-9, INV-10, INV-15`. **`clean: false` por un solo pendiente documental:** el plan `8.2` no declara en su `context:` el archivo de épica `_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible.md` que el trazador espera (`plan_coverage[8.2].missing_context`); no hay `missing_ids` de requisitos.
- **Rangos Git por plan (`git_evidence.py`; baselines en la historia de `HEAD`, sin merges):**
  - `8.1`: `6a160b8..206c0d8` - `2` commits, `48` archivos, `+8737/-175`.
  - `8.2`: `206c0d8..2f822a9` - `3` commits, `8` archivos, `+1853/-145`.
  - `8.3`: `2f822a9..93ecb1c` - `3` commits, `18` archivos, `+3208/-66`; rango cortado en el cierre de 8.3 antes del trabajo documental de E07 que comparte el mismo intervalo de fechas.
  - Trabajo posterior de E08 fuera de los planes: adopción de evidencia E03 (`0bf7d68`, `2331008`, `91e702e`, contrato `v1.1.0`, pruebas `e08-analysis-e03-evidence.test.ts`) y captura/registro del fixture real (`ad96cd9`).
  - `merge_count: 0`; sin `binary_revisions` reportados en los rangos medidos.
- **Tamaño actual relevante (líneas totales, no churn):** `apps/web/src/pages/analisis/AnalisisPage.tsx` **1,059**; `apps/api/src/analysis/builder.ts` **869**; `apps/api/test/integration/e08-analysis-s3.test.ts` **1,898**; `apps/api/test/integration/e08-analysis-s1.test.ts` **792**; paquete puro `packages/analysis/src/*` entre `7` y `244` líneas por módulo; `apps/api/src/analysis/*` entre `86` y `869` líneas.
- **Inventario de evidencia:** leídos el archivo de épica, los tres tickets/planes con sus notas de implementación, revisión y verificación, `tickets.py status/trace`, contratos E08 `v1.1.0` y E03 `v1.3.0`, PRD/arquitectura/UX citados, `deferred-work.md`, ADR de fixture real, la retro previa de E04 y los commits/rangos anteriores. **Brechas de evidencia:** no hay logs de sesión de conversación para todos los tickets; no se ejecutó una prueba cronometrada de `KR-1.1` sobre cinco viajes reales al azar; la UI se validó con jsdom/componentes y la API con PostgreSQL desechable; la captura real se verificó contra producción y por huella del fixture, sin navegador real automatizado.

## Findings

### Reconciliación especificación-implementación y documentación

- **H-01 [Medium - Reconciliación documental - Owner: PO] `tickets.py trace` de E08 queda en `clean: false` por contexto del plan `8.2`.** El plan `story-combustible-atribuido-como-reparto-del-tramo-plan.md` lista arquitectura/contrato de E04 pero no `_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible.md`; el trazador reporta `missing_context` en `8.2` aunque `69/69` requisitos y `missing_ids: []` están completos. **Disposición:** fix-now documental (agregar el archivo de épica al `context:` del plan sin cambiar alcance) vía PO; reejecutar `trace` hasta `clean: true`. **Lección:** incluir el archivo de épica en el `context:` de cada plan cuando el trazador lo exige.
- **H-02 [Medium - Medición de OKR - Owner: dueño/PO] La prueba cronometrada de `KR-1.1` sobre cinco viajes reales al azar no está registrada.** El `Done when` de E08 pide que el dueño responda en ≤2 min Good / ≤10 min Passable sobre cinco viajes pasados al azar; la implementación entrega la vista precalculada y la ficha, y la captura real solo tiene un viaje (2026-12-26, tripNumber 1). **Disposición:** defer/seguimiento con dueño: ejecutar la medición cronometrada cuando existan al menos cinco viajes reales cerrados, sin recalcular ni tocar el código de E08. **Lección:** separar la verificación funcional de la medición de experiencia y registrar la fecha/dueño de la prueba cronometrada.
- **H-03 [Low - Reconciliación de contrato - Owner: arquitecto/PO] Notas históricas de E03 `v1.3.0` siguen describiendo `builder.ts` con `deliveryEvent = null` "futuro".** El contrato de E03 mantiene la nota de su versión `v1.3.0` (`e08_read_contract.current_behavior` y `changes_required.e08`) que habla de adopción futura, mientras E08 `v1.1.0` ya adoptó `delivery_event_analysis_v` y expone `orders[].deliveryEvent` + `orders[].evidenceReference` (`0bf7d68`, `2331008`). El contrato E08 y el código sí están alineados; las entradas diferidas de E08-REQ-26 quedaron marcadas resueltas en `deferred-work.md`. **Disposición:** fix-now documental en E03 (nota de que E08 `v1.1.0` consumió la vista) sin cambiar código ni contrato funcional de E03. **Lección:** cuando otra épica adopta una extensión documental, anotar la referencia cruzada en la épica dueña.
- **H-04 [Low - Diferido - Owner: dev/arquitecto] Un evento de E03 insertado después del cálculo no reencola el resumen automáticamente.** La adopción lee `delivery_event_analysis_v` al reconstruir el resumen y `analysis_calculator_version = 2` cubre el backfill de resúmenes no congelados existentes; no hay trigger sobre `delivery_events` ni `requested_reason='evidencia'`, porque requiere migración nueva y/o tocar la inserción de E03. **Disposición:** accept/defer ya registrado en `deferred-work.md` (reconstrucción por otra señal o reconciliación explícita). **Lección:** documentar la dependencia de reconstrucción cuando la tabla fuente pertenece a otra épica.
- **H-05 [Low - Aceptado explícitamente] Mapper de evidencia duplicado entre `apps/api/src/analysis/builder.ts` y `apps/api/src/deliveries/evidence.ts`.** Ambos leen `delivery_event_analysis_v` con frontera E03/E08 intencional; la revisión de E08 lo dejó diferido/no crítico para no acoplar módulos de épicas distintas. **Disposición:** accept as-is; si se unifica, hacerlo en ticket propio con prueba de equivalencia. **Lección:** registrar la duplicación deliberada para que futuras revisiones no la reabran sin contexto.

### Revisión de diff/lentes (inline, alcance acotado a E08)

- **L-01 [Medium - Verificación] La captura real valida el camino de E08, pero la prueba se apoya en un solo viaje y una sola parada.** El viaje `01a2b599-db98-785a-9cc8-5c4a5a80c6cc` (U-01, 359 puntos válidos, 348 posiciones distintas, ruta vigente de 12,625 m) cerró con veredicto `completo` y cobertura `1.0000`; `e08-analysis-trace-fixture.test.ts` consumió el fixture real y pasó sin omisiones. No hay fixture con múltiples paradas/pedidos reales; los dobles de integración cubren varios pedidos/paradas y evidencia E03. **Disposición:** accept/defer; ampliar fixtures reales cuando existan más viajes. **Lección:** la compuerta de un viaje real basta para liberar E08, pero la cobertura de casos multi-parada sigue en pruebas sembradas.
- **L-02 [Info - Aceptado] La adopción de evidencia E03 es aditiva y conserva la ausencia sin incompletitud.** `loadStops` lee la vista en solo lectura acotada por viaje y pedidos, `orders[].deliveryEvent` conserva `{ occurredAt, channel, evidence }`, `orders[].evidenceReference` es `firma:<id>|foto:<id>|null`, los resúmenes antiguos parsean a `null`, el congelamiento legado no se reescribe y `analysis_calculator_version` 2 permite backfill de no congelados (`0bf7d68`, `2331008`); pruebas `e08-analysis-e03-evidence.test.ts` cubren campo, mostrador, ausencia, resumen antiguo y congelado. **Disposición:** accept as-is.
- **L-03 [Info - Flake conocido] `apps/web/test/analisis.test.tsx` puede presentar timeout en corridas paralelas.** En la verificación final la corrida paralela tuvo un fallo transitorio y la corrida web completa aislada pasó `343/343`; ya estaba registrado como flake conocido de la suite web y no es defecto de E08. **Disposición:** accept as-is; repetir aislada si vuelve a aparecer.

## Behavior verification

- **Captura real y E08 de punta a punta (2026-12-26):** el fixture real `packages/analysis/test/fixtures/e07/traza-real-V1-v1.json` coincide byte a byte con la exportación `01a2b5d4-2583-7eeb-ac36-e2e3d6dbad1f` registrada en `device_fixture_exports` (viaje `01a2b599-db98-785a-9cc8-5c4a5a80c6cc`, cerrado 2026-12-27T04:43:06.374Z, veredicto `completo`, cobertura `1.0000`, 70,686 bytes, SHA-256 `37be1e145e7c0641e407a97ceea69d1088f5902a6d807e2b348f73d4d8c27181`). La suite condicional de E08 se ejecutó con ese archivo y pasó.
- **Verificación local (2026-12-26 22:51-23:03 America/Mexico_City):** `pnpm -r typecheck` y `pnpm build` OK; `core` 68/68, `telemetry` 205/205, `analysis` 19/19, `fuel` 18/18, `worker` 117/117, `mobile` 67/67, `web` 343/343 (paralela con flake conocido; aislada 343/343); API completa contra PostgreSQL 18 desechable NUEVO en puerto 55432 con ciclo de 40 migraciones: `52/52` archivos, `552/552` pruebas, sin suites omitidas.
- **No ejercitado:** prueba cronometrada `KR-1.1` sobre cinco viajes reales; navegador real automatizado; segundo viaje real con más paradas/pedidos; FMC003 físico (fuera de E08).

## Previous-retro follow-through

Retro previa considerada en el orden del tablero: [`epic-combustible-retrospective.md`](../epic-combustible/epic-combustible-retrospective.md) (E04).

- **Acción 1 (unificar validación de rango de fechas):** aterrizó en `apps/api/src/fuel/load-list.ts` (`assertValidFuelDateRange` importado y aplicado) y pruebas de E04.
- **Acción 2 (lógica web compartida de estado de tramo):** atada a los tickets de UI de combustible; el backlog `story-cerrar-diferidos-de-ui-de-combustible.md` y `story-endurecer-vista-global-y-detalle-de-tramo-de-combustible.md` están en `done`.
- **Acción 3 (helpers únicos de redondeo/formato):** sin evidencia directa de un cambio adicional en este rango; se mantiene como deuda menor de E04.
- **Acción 4 (partir `loads.ts`/`reconciliation.ts`):** el backlog `story-partir-carga-de-combustible-por-responsabilidad.md` y `story-partir-reconciliacion-de-combustible-por-responsabilidad.md` están en `done`.
- **Acción 5 (separar esquemas de combustible):** `story-separar-esquemas-de-combustible-por-dominio.md` está en `done`.
- **Acción 6 (reiniciar `attempts` en trigger):** `story-reiniciar-intentos-de-encolado-de-veredicto-de-combustible.md` está en `done`.
- **Acción 7 (endurecer `fuel-reconcile`):** `story-endurecer-reconciliacion-de-combustible-frente-a-timeout.md` está en `done`.
- **Acción 8 (caché OSRM/reintentos):** `story-versionar-cache-osrm-y-limitar-reintentos-de-combustible.md` está en `done`.
- **Acción 9 (coste síncrono del recálculo):** sin evidencia directa en este rango; no bloquea E08.
- **Acción 10 (endurecer `GET /fuel/overview`):** sin evidencia directa de cierre en este rango; no bloquea E08.
- **Acción 11 (diferidos de UI):** `story-cerrar-diferidos-de-ui-de-combustible.md` está en `done`.
- **Acción 12 (pruebas independientes de hora local):** `story-pruebas-de-api-independientes-de-la-hora-local.md` está en `done`.
- **Acción 13 (limpiar `deferred-work.md`):** la limpieza documental de E04 y posteriores quedó registrada; queda deuda abierta de E04/E02 en backlog, no bloquea E08.
- **Acción 14 (notas residuales de E04):** `story-limpiar-notas-residuales-de-documentacion-de-e04.md` está en `done`.
- **Conclusión:** las acciones de E04 que tocaban combustible/UI/pruebas quedaron cerradas o con ticket propio en el tablero; las de documentación menor no bloquean E08.

## Action items

Propuestos en la retrospectiva; el dueño decide su aplicación y el ciclo de desarrollo no se ejecuta desde aquí.

1. **[Medium - Reconciliación documental - Owner: PO] Dejar `tickets.py trace epic-planeado-contra-real` en `clean: true`.** Añadir `_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible.md` al `context:` del plan `8.2` (`story-combustible-atribuido-como-reparto-del-tramo-plan.md`), sin cambiar alcance, y verificar `clean: true` con `69/69`. Fuente: H-01.
2. **[Medium - Medición de OKR - Owner: dueño/PO] Registrar la prueba cronometrada de `KR-1.1`.** Cuando existan al menos cinco viajes reales cerrados, cronometrar el uso de la ficha de viaje por el dueño y guardar la evidencia en la épica/`deferred-work.md`; no bloquea el código ya entregado. Fuente: H-02.
3. **[Low - Reconciliación de contrato - Owner: arquitecto/PO] Anotar en E03 `v1.3.0` que E08 `v1.1.0` ya adoptó `delivery_event_analysis_v`.** Agregar nota de referencia cruzada en las secciones `e08_read_contract`/`changes_required.e08` del contrato de E03 (sin editar la migración ni el contrato funcional de E03) para que futuras sesiones no lean la adopción como pendiente. Fuente: H-03.
4. **[Low - Diferido - Owner: dev/arquitecto] Reencolado automático al insertar `delivery_events`.** Mantener en `deferred-work.md` como diferido; si se implementa, hacerlo con migración reversible y prueba de backfill sin editar `202612260002`. Fuente: H-04.
5. **[Low - Backlog/mantenimiento - Owner: dev/PO] Evaluar refactor de `builder.ts`/`AnalisisPage.tsx` y unificación del mapper de evidencia.** No bloquea el cierre; si se prioriza, separar responsabilidades o compartir mapper con prueba de equivalencia. Fuente: H-05/L-01.

**Estado tras confirmación del dueño (2026-12-27):** acciones 1 y 3 aplicadas documentalmente (`context:` del plan `8.2` corregido y `tickets.py trace epic-planeado-contra-real` verificado en `clean: true` con `69/69`; nota de referencia cruzada en contrato de E03 `v1.3.0`); acciones 2 (prueba cronometrada `KR-1.1`), 4 (reencolado automático diferido) y 5 (mantenimiento) quedan como seguimiento abierto, sin bloquear el cierre. Épica cerrada en `done` por el dueño.

## Decision records

- No hay una decisión nueva que requiera ADR en esta retrospectiva: la adopción aditiva de evidencia E03 está documentada en el contrato E08 `v1.1.0` (`0bf7d68`, `2331008`), y la compuerta de traza real quedó registrada en la decisión del dueño del 2026-12-25 y en el runbook/hoja de E07. Las acciones de arriba son reconciliación documental, medición y seguimiento.

## Acceptance verdict

- **Veredicto:** **`accepted-with-open-items`** (`criteria: declared`), confirmado por el dueño el 2026-12-27.
- **Criterios declarados:** `E08-REQ-01..E08-REQ-69`, invariantes `INV-7, INV-9, INV-10, INV-15`, `OKR-1` y `Done when` de la épica.
- **Base de evidencia:** los tres tickets están en `done`; `69/69` requisitos cubiertos, `OKR-1` mapeado y sin IDs colgantes; el contrato `v1.1.0` está alineado con la adopción de E03 y `orders[].evidenceReference`; el fixture real de E07 fue capturado y coincidió con `device_fixture_exports`; la suite condicional `e08-analysis-trace-fixture.test.ts` se ejecutó sin omitirse y pasó en la suite completa de API (`52/52` archivos, `552/552` pruebas) contra PostgreSQL 18 desechable NUEVO en 55432 con 40 migraciones; typecheck, build y suites unitarias en verde. La ficha lee resúmenes materializados sin recalcular y el flujo real cerró con veredicto `completo` y cobertura `1.0000`.
- **Por qué no es `accepted` puro:** quedan elementos abiertos nombrados y no bloqueantes: `trace` con `missing_context` documental en `8.2` (H-01), prueba cronometrada `KR-1.1` sin registrar (H-02), nota histórica de E03 sin referencia cruzada (H-03), reencolado automático diferido (H-04) y fixture real de una sola parada (L-01). Ninguno rompe DTOs, endpoints, cálculo ni la compuerta real.
- **Por qué no es `rejected`:** no hay tickets sin terminar, no hay defecto bloqueante de código, la compuerta dura de traza real se cumplió y el flujo se verificó de punta a punta con la suite condicional ejecutada.

## Open questions

- ¿Se corrige en esta misma pasada el `context:` del plan `8.2` para dejar `tickets.py trace` en `clean: true` (H-01)?
- ¿Cuándo y con qué cinco viajes se hará la prueba cronometrada de `KR-1.1` (H-02)?
- ¿Se anota la referencia cruzada en el contrato de E03 (H-03) ahora o en una pasada documental posterior?
- ¿Se abre ticket para unificar el mapper de evidencia o se mantiene la frontera E03/E08 como deuda aceptada (H-05)?
