---
epic: epic-comparacion-historica
date: 2026-12-28
verdict: accepted-with-open-items
criteria: declared
headless: false
---

# Retrospectiva - E06: Comparación histórica

> Ejecutada el 2026-12-28. Revisa la evidencia de las cuatro historias de E06 tras su construcción, revisión y despliegue. El veredicto fue confirmado por el dueño el 2026-12-28 como `accepted-with-open-items` (`criteria: declared`).

## Epic summary

- **Épica revisada:** [`epic-comparacion-historica.md`](epic-comparacion-historica.md) - `E06`, capacidad `CAP-8`, `OKR-1` y `OKR-2` (`KR-2.1`/`KR-2.2`), invariantes `INV-7, INV-9, INV-15`; `71` requisitos `E06-REQ-01..E06-REQ-71`; contrato y arquitectura `v1.0.0` con `AD-96..AD-105`, PRD de épica `v1.0.0` y UX de épica con mockups.
- **Decisiones de producto y UX cerradas con el dueño (2026-12-27/28):** `E06-OQ-01`..`E06-OQ-10`, supuestos `A-E06-3`..`A-E06-6` y `UX-OQ-01`..`UX-OQ-08`. La contradicción inicial (Winston anotó recomendaciones UX como confirmadas antes de la respuesta del dueño) se resolvió con la confirmación expresa y quedó registrada en épica/PRD/UX/contrato.
- **Tickets y estado actual (`tickets.py status epic-comparacion-historica`), en orden de construcción:**
  - `6.1` *Informe mensual de consumo contra referencia y entre periodos* - `status: done`, `state: done`, `covers: 39`, riesgo `high`.
  - `6.2` *Desvío y tiempos de entrega en la comparación mensual* - `status: done`, `state: done`, `covers: 13`, riesgo `medium`.
  - `6.3` *Viajes no comparables, muestra mínima y cobertura del periodo* - `status: done`, `state: done`, `covers: 17`, riesgo `medium`.
  - `6.4` *Decisiones de gerencia y medición trimestral (KR-2.2)* - `status: done`, `state: done`, `covers: 20`, riesgo `high`.
- **Tickets en `built`:** ninguno. **Tickets sin terminar (`pending_tickets`):** ninguno (`[]`).
- **Cobertura (`tickets.py trace epic-comparacion-historica`):** `71/71` requisitos cubiertos, `uncovered_ids: []`, `dangling_covers: []`, `covers_drift: []`, `OKR-1` y `OKR-2` mapeados (`unmapped_okrs: []`), invariantes `INV-7, INV-9, INV-15`. **`clean: true` tras la corrección documental del 2026-12-28:** el plan `6.1` ya incluye en su `context:` `_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md` y `EXPERIENCE.md`; `71/71` requisitos, sin `missing_context` ni `missing_ids`.
- **Rangos Git por plan (`git_evidence.py`; baselines en `HEAD`, sin merges):**
  - `6.1`: `e554cfb..4759899` - `3` commits (`9c0216a`, `742b243`, `4759899`), `41` archivos, `+13,174/-116`.
  - `6.2`: `4759899..46dffc3` - `3` commits (`e691f53`, `b861336`, `46dffc3`), `11` archivos, `+3,214/-193`.
  - `6.3`: `46dffc3..fa12f3f` - `3` commits (`97d8251`, `b4cf642`, `fa12f3f`), `13` archivos, `+3,342/-87`.
  - `6.4`: `fa12f3f..3335b37` - `3` commits (`64e162c`, `b808fda`, `3335b37`; este último incluye el ajuste de `hookTimeout` de Vitest y el cierre), `30` archivos, `+9,379/-87`.
  - `merge_count: 0`; sin `binary_revisions` reportados.
- **Tamaño actual relevante (líneas totales, no churn):** `apps/web/src/pages/analisis/comparacion-historica/components.tsx` **1,726**; `DecisionesPage.tsx` **1,530**; `apps/api/src/analysis/monthly/shared.ts` **824**; `builder.ts` **764**; `packages/analysis/src/monthly/aggregate.ts` **758**; `packages/analysis/src/decisions/measure.ts` **673**; `packages/core/src/analysis-monthly.ts` **672**; `decision-writes.ts` **524**; suites de integración E06 entre `1,289` y `1,438` líneas. Migraciones: `202612270001_analysis_monthly_reports.sql` y la aditiva `202612280001_analysis_decision_measurement_fix.sql` (total del repo: `42`).
- **Inventario de evidencia:** leídos el archivo de épica, PRD de épica, UX/EXPERIENCE/mockups, arquitectura y contrato, las cuatro historias y planes con sus notas de implementación/revisión/verificación, `tickets.py status/trace`, `deferred-work.md`, las migraciones E06, los commits/rangos anteriores, el reporte de revisión de cada historia y la retro previa de E08. **Brechas de evidencia:** no hay logs de sesión de conversación de todos los builds; no se ejecutó una prueba cronometrada de `KR-1.1` sobre cinco viajes reales; la validación en producción del informe mensual con datos reales de un mes cerrado no se corrió (solo pruebas sembradas/PostgreSQL y CI/CD); la UI se verificó en jsdom/componentes, sin navegador real automatizado.

## Findings

### Reconciliación documental y de contrato

- **H-01 [Medium - Reconciliación documental - Owner: PO] `tickets.py trace` de E06 queda en `clean: false` por `context:` incompleto del plan `6.1`.** El plan `story-informe-mensual-de-consumo-referencia-y-periodos-plan.md` no declara `_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md` ni `EXPERIENCE.md` en `context:`, aunque las historias y los entregables UX los citan; los archivos existen. `missing_ids: []` y `plan_missing` solo por este contexto. **Disposición:** fix-now documental (añadir las dos rutas al `context:` del plan sin cambiar alcance) y verificar `clean: true` con `71/71`. **Lección:** incluir en el `context:` del plan los archivos de sistema UX referenciados por la historia/entregables.
- **H-02 [Medium - Reconciliación de contrato - Owner: arquitecto/PO] El contrato E06 `v1.0.0` no documenta la migración aditiva `202612280001`.** El contrato lista solo `202612270001_analysis_monthly_reports.sql` y describe el CHECK original; la construcción S4 añadió `202612280001_analysis_decision_measurement_fix.sql` para permitir `status='no_medible'` con `after_state='comparable'` y trigger de rechazo de `TRUNCATE`, sin editar la aplicada. El hallazgo quedó anotado como no crítico en la revisión de S4. **Disposición:** fix-now documental (registrar la migración aditiva, el ajuste de CHECK/trigger y el total de 42 migraciones en contrato/arquitectura; no tocar migraciones aplicadas). **Lección:** cuando una historia añade una migración aditiva para corregir un CHECK del contrato, actualizar el contrato en la misma pasada.
- **H-03 [Low - Diferido/medición - Owner: dueño/PO] Validación del informe mensual con datos reales de producción y KR-1.1/KR-2.1.** La épica se verificó con pruebas unitarias, integración PostgreSQL sembrada y CI/CD; falta observar un mes calendario cerrado de producción con viajes reales, atribución de combustible y referencias reales, y registrar la calibración de `KR-2.1`/`KR-2.2` (y la prueba cronometrada de cinco viajes de `KR-1.1` heredada de E08). **Disposición:** defer/seguimiento con dueño; no bloquea el software entregado. **Lección:** distinguir «suite verde con datos sembrados» de «primer mes real en producción».
- **H-04 [Low - Mantenimiento - Owner: dev/PO] Módulos grandes y deuda de mantenimiento.** `components.tsx` (1,726), `DecisionesPage.tsx` (1,530), `shared.ts` (824), `builder.ts` (764), `aggregate.ts` (758) y `measure.ts` (673) concentran UI/cálculo/lectura; no hay defecto funcional abierto. **Disposición:** defer/accept; evaluar refactor por responsabilidad en ticket futuro. **Lección:** partir por responsabilidad cuando la UI/contrato mensual vuelva a crecer.
- **H-05 [Info - Verificación] `hookTimeout` de integración y flake SSE de E05 en corrida local.** La primera corrida completa de API con PostgreSQL frío superó el timeout por defecto de 10 s en el `beforeAll` de E06-S4 al ejecutar el ciclo de 42 migraciones (22 archivos arrastrados); se ajustó `hookTimeout: 30_000` en `apps/api/vitest.config.ts`. La segunda corrida local pasó 58/59 archivos y 590/591 pruebas, con una aserción SSE de E05 (`await until event alert`) transitoria bajo carga que pasó aislada `34/34`. El CI completo del commit `3335b37` pasó la suite de API con el ajuste y desplegó (`52400869246` verde). **Disposición:** accept as-is con el ajuste de configuración ya aplicado; vigilar flake SSE de E05 si reaparece. **Lección:** el ciclo de migraciones creció a 42 y el `hookTimeout` explícito es parte del contrato de la suite.

### Revisión de diff/lentes (inline, alcance acotado a E06)

- **L-01 [Medium - Verificación] La revisión adversarial/edge-case/verification por historia encontró y corrigió defectos reales de INV-7/INV-9 y de contrato.** Por historia se aplicaron parches críticos en `742b243` (S1: cierre/cola/backoff, lectura sin recálculo, redondeo decimal, CSV/impresión, roles), `b861336` (S2: `sin_referencia` no bloquea desvío/tiempo/arribo, arribo con paradas excluidas, ceros y UI), `b4cf642` (S3: imprimible de unidad, cobertura/fora de periodo, cursor repetido, motivos E04, NULL→100) y `b808fda` (S4: sostenibilidad KR-2.2 solo con mejora, antes pendiente, PATCH de alcance, periodo acotado, rol supervisor antes de 400, cursor/UUID, UI). **Disposición:** accept; las decisiones de no aplicar deltas numéricos en `no_comparable`, totalOrders, arribo de flota y columnas CSV S2 quedaron registradas como fuera del DTO/contrato o no críticas. **Lección:** mantener las fórmulas aprobadas en A-E06-2 estables y no ampliar DTOs sin contrato.
- **L-02 [Info - Aceptado] Sin recálculo de E08/E05/E04 ni OSRM.** El builder lee solo tablas fuente en `REPEATABLE READ` y las pruebas de integración verifican cero escrituras en fuentes, cero llamadas a OSRM y solo lectura de E04/E05/E07/E08; las decisiones no modifican datos operativos. **Disposición:** accept as-is.
- **L-03 [Info - Diferido] `analysis_monthly_reports` y `analysis_manager_decisions` conservan snapshots e inmutabilidad; el cierre por ventana no bloquea con pendientes y lista `sin_congelar`.** Cubierto por pruebas de integración S1/S3/S4; no hay defecto abierto.

## Behavior verification

- **Verificación local y CI:** `pnpm -r typecheck` y `pnpm build` OK; suites unitarias `core 68/68`, `telemetry 205/205`, `analysis 59/59`, `fuel 18/18`, `worker 122/122`, `mobile 67/67`, `web 376/376`; API completa en CI run `52400869246` verde y desplegada; localmente 58/59 archivos y 590/591 con el flake SSE E05 (aislado 34/34) y el `hookTimeout` ajustado en `3335b37`. `https://geokontrol.algor.mx/health` = 200 tras deploy.
- **Flujo ejercitado:** migración `202612270001` + `202612280001` reversible y ciclo de 42 migraciones; cierre mensual automático y worker `analysis-monthly`; estados `en_conciliacion/cerrado`, mes vacío, fuera de periodo, muestra insuficiente/sin datos, no comparables, consumo/referencia, desvío/tiempo/arribo, CSV/impresión auditados; decisiones CRUD/publicación/inmutabilidad/cita/medición automática y vista trimestral; roles dueño/supervisor/vendedor/administrador; `KR-2.1`/`KR-2.2` instrumentación en UI/API.
- **No ejercitado:** prueba con datos reales de un mes calendario cerrado en producción; prueba cronometrada `KR-1.1` de cinco viajes reales; navegador real automatizado; prueba con FMC003 físico (fuera de E06).

## Previous-retro follow-through

Retro previa considerada en el orden del tablero: [`epic-planeado-contra-real-retrospective.md`](../epic-planeado-contra-real/epic-planeado-contra-real-retrospective.md) (E08).

- **Acción 1 (dejar `trace` de E08 en `clean: true`):** aterrizó en `49b094e`/`88b297d`; `tickets.py trace epic-planeado-contra-real` quedó `clean: true` con `69/69`. **Cumplida.**
- **Acción 2 (prueba cronometrada `KR-1.1` con cinco viajes reales):** sigue pendiente; no hay evidencia de registros de cinco viajes; se mantiene como seguimiento abierto también para E06 (`H-03`). **No aterrizó.**
- **Acción 3 (referencia cruzada en contrato E03):** aterrizó en `88b297d`/`e554cfb`; el contrato E03 anota que E08 `v1.1.0` adoptó `delivery_event_analysis_v`. **Cumplida.**
- **Acción 4 (reencolado automático al insertar `delivery_events`):** permanece diferido en `deferred-work.md`; no se tocó; sigue abierto como deuda de E03/E06. **Diferida.**
- **Acción 5 (evaluar refactor de `builder.ts`/`AnalisisPage.tsx` y mapper):** sin evidencia de ticket/refactor en este rango; se mantiene como deuda de mantenimiento. **No aterrizó.**

## Action items

Propuestos en la retrospectiva; el dueño decide su aplicación y el ciclo de desarrollo no se ejecuta desde aquí.

1. **[Medium - Reconciliación documental - Owner: PO] Dejar `tickets.py trace epic-comparacion-historica` en `clean: true`.** Añadir `_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md` y `EXPERIENCE.md` al `context:` del plan `6.1` (`story-informe-mensual-de-consumo-referencia-y-periodos-plan.md`), sin cambiar alcance, y verificar `clean: true` con `71/71`. Fuente: H-01.
2. **[Medium - Reconciliación de contrato - Owner: arquitecto/PO] Documentar la migración aditiva `202612280001` en el contrato E06.** Registrar `202612280001_analysis_decision_measurement_fix.sql` (CHECK de `no_medible`/`after_state='comparable'` y trigger de `TRUNCATE`) y el total de 42 migraciones junto a `202612270001`, sin editar aplicadas. Fuente: H-02.
3. **[Medium - Operación/medición - Owner: dueño/PO] Validar el primer mes real en producción y cerrar la medición de KR-2.1/KR-2.2/KR-1.1.** Cuando exista un mes calendario cerrado con viajes reales, revisar el informe generado, su cobertura y las decisiones/efecto; registrar la prueba cronometrada de cinco viajes de `KR-1.1` heredada de E08. No bloquea el código entregado. Fuente: H-03. **Ticket:** [`story-validar-e06-con-primer-mes-real-y-medir-kr.md`](../../backlog/story-validar-e06-con-primer-mes-real-y-medir-kr.md) (`hitl: true`).
4. **[Low - Mantenimiento - Owner: dev/PO] Evaluar refactor de módulos grandes de E06.** Si se prioriza, separar `components.tsx`, `DecisionesPage.tsx`, `shared.ts`, `builder.ts`, `aggregate.ts` y `measure.ts` por responsabilidad, con pruebas existentes como red. Fuente: H-04. **Ticket:** [`story-refactor-de-modulos-grandes-de-e06.md`](../../backlog/story-refactor-de-modulos-grandes-de-e06.md).
5. **[Low - Verificación/operación - Owner: QA/dev] Vigilar el flake SSE de E05.** Si reaparece la aserción `event: alert` bajo carga, aislar el `until`/timeout del stream sin ocultar una regresión real; el `hookTimeout` de API ya quedó en 30 s. Fuente: H-05. **Ticket:** [`story-estabilizar-aserccion-sse-e05-bajo-carga.md`](../../backlog/story-estabilizar-aserccion-sse-e05-bajo-carga.md).

**Estado tras confirmación del dueño (2026-12-28):** acciones 1 y 2 aplicadas documentalmente (context del plan `6.1` y `trace` en `clean: true` con `71/71`; migración `202612280001` documentada en contrato/arquitectura/`AGENTS.md` con 42 migraciones); acciones 3 (validación de primer mes real y medición KR), 4 (refactor de mantenimiento) y 5 (vigilancia flake SSE) quedan como seguimiento abierto. Épica cerrada en `done` por el dueño.

## Decision records

- No hay una decisión nueva que requiera ADR en esta retrospectiva: las decisiones `E06-OQ-01`..`E06-OQ-10`, `UX-OQ-01`..`UX-OQ-08` y `A-E06-3`..`A-E06-6` ya quedaron registradas en épica/PRD/UX/contrato y `AD-96..AD-105`; las acciones de arriba son reconciliación documental, medición y mantenimiento.

## Acceptance verdict

- **Veredicto:** **`accepted-with-open-items`** (`criteria: declared`), confirmado por el dueño el 2026-12-28.
- **Criterios declarados:** `E06-REQ-01..E06-REQ-71`, invariantes `INV-7, INV-9, INV-15`, `OKR-1`/`OKR-2` y `Done when` de la épica.
- **Base de evidencia:** las cuatro historias están en `done`; `71/71` requisitos cubiertos, `OKR-1`/`OKR-2` mapeados y sin IDs colgantes; `pnpm -r typecheck`/`pnpm build` OK; suites unitarias verdes (`core 68`, `telemetry 205`, `analysis 59`, `fuel 18`, `worker 122`, `mobile 67`, `web 376`); API completa verde en CI (`52400869246`) con ciclo de 42 migraciones y despliegue correcto; las decisiones y supuestos del dueño están registrados y aplicados; el contrato/UX/arquitectura existen y los parches críticos de revisión están en `main`; la épica cumple el cierre mensual automático, métricas A-E06-2, separación de no comparables/muestra, decisiones inmutables y medición trimestral.
- **Por qué no es `accepted` puro:** quedan hallazgos diferidos/seguimiento no bloqueantes: `trace` con `missing_context` documental en `6.1` (H-01), contrato sin la migración aditiva `202612280001` (H-02), primer mes real/medición KR pendiente (H-03), deuda de mantenimiento (H-04) y vigilancia del flake SSE de E05 (H-05).
- **Por qué no es `rejected`:** no hay tickets sin terminar, no hay defecto bloqueante de código, la suite completa de API en CI y el despliegue están en verde y todos los requisitos tienen implementación y prueba.

## Open questions

- ¿Se corrige en esta misma pasada el `context:` del plan `6.1` para dejar `tickets.py trace` en `clean: true` (H-01)?
- ¿Se documenta `202612280001` en el contrato E06 ahora o en una pasada documental posterior (H-02)?
- ¿Cuándo habrá un mes calendario cerrado con viajes reales para validar el informe y cerrar la medición de `KR-2.1`/`KR-2.2`/`KR-1.1` (H-03)?
- ¿Se abre ticket de refactor para los módulos grandes de E06 o se acepta como deuda de mantenimiento (H-04)?
