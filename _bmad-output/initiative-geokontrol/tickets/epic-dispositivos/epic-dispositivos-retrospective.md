---
epic: epic-dispositivos
date: 2026-12-26
verdict: accepted-with-open-items
criteria: declared
headless: false
---

# Retrospectiva - E07: Dispositivos

> Ejecutada el 2026-12-26 y confirmada por el dueño el 2026-12-27. Revisa la evidencia de la épica tras la captura real del fixture de traza de Fase 1 (`packages/analysis/test/fixtures/e07/traza-real-V1-v1.json`) y el cierre de `E07-S4`. El veredicto confirmado es `accepted-with-open-items` (`criteria: declared`).

## Epic summary

- **Épica revisada:** [`epic-dispositivos.md`](epic-dispositivos.md) - `E07`, capacidad `CAP-7`, `OKR-3` (`KR-3.1`/`KR-3.2`), invariantes `INV-1, INV-2, INV-15, INV-17`; `143` requisitos `E07-REQ-01..E07-REQ-143`; riesgo `high`; diseño/contrato `v1.3.0` con la admisión de FMC003-MCIB0 y la decisión del dueño del 2026-12-25 sobre la captura con una unidad FMC130.
- **Tickets y estado actual (`tickets.py status`), en orden de construcción:**
  - `7.1` *Alta por lote, vínculo y repuesto* - `status: done`, `state: done`.
  - `7.2` *Salud del dispositivo, verificación en sitio y evidencia* - `status: done`, `state: done`.
  - `7.3` *Línea diaria de equipos sin reporte y escalamiento* - `status: done`, `state: done`.
  - `7.4` *Puerta Fase 1, semáforo y fixture de traza real para E08* - `status: done`, `state: done`; compuerta humana `hitl: true` cumplida el 2026-12-26.
  - `7.5` *Registro automático de localizadores en Traccar* - `status: done`, `state: done`.
  - `7.6` *Soporte de localizadores FMC003* - `status: done`, `state: done`.
- **Tickets en `built`:** ninguno. **Tickets sin terminar (`pending_tickets`):** ninguno (`[]`).
- **Cobertura (`tickets.py trace epic-dispositivos`):** `clean: true`, `refined: true`; `143/143` requisitos cubiertos; `uncovered_ids: []`, `dangling_covers: []`, `covers_drift: []`, `missing_context: []`; `OKR-3` mapeado y `unmapped_okrs: []`; invariantes `INV-1, INV-2, INV-15, INV-17`; los seis planes con `missing_ids: []` y `missing_context: []`.
- **Rangos Git por plan (`git_evidence.py`; baselines en la historia de `HEAD`, sin merges):**
  - `7.1`: `0986362..82c67fb` - `3` commits, `31` archivos, `+6959/-64`.
  - `7.2`: `82c67fb..1c3b411` - `3` commits, `33` archivos, `+7364/-136`.
  - `7.3`: `1c3b411..9bd5c00` - `3` commits, `22` archivos, `+4513/-50`.
  - `7.4`: `9bd5c00..e6c52b5` - `2` commits, `14` archivos, `+5011/-60`; más el rango puntual de captura/cierre `ad96cd9~1..ad96cd9` - `1` commit, `6` archivos, `+10/-2` (fixture real, actualización de plantillas/diferidos y cierre de tickets).
  - `7.5`: `3a3fbd1..b271a8b` - `3` commits, `23` archivos, `+3376/-51` (la especificación/contrato de Traccar previa a `3a3fbd1` queda en la historia documental de la épica).
  - `7.6`: `45ba463..040f785` - `3` commits, `33` archivos, `+2902/-164`; rango cortado en el cierre de 7.6 antes del trabajo documental de E03.
  - `merge_count: 0`; sin `binary_revisions` reportados en los rangos medidos.
- **Tamaño actual relevante (líneas totales, no churn):** `apps/web/src/pages/dispositivos/VerificationPage.tsx` **1,475**; `apps/api/src/dispositivos/verification.ts` **1,011**; `apps/web/src/pages/dispositivos/PhaseGatePanel.tsx` **633**; `apps/api/src/dispositivos/fixture.ts` **606**; `apps/api/src/dispositivos/gate.ts` **350**; `apps/api/src/dispositivos/shared.ts` **763**; suites de integración E07 entre `746` y `1,317` líneas.
- **Inventario de evidencia:** leídos el archivo de épica, los seis tickets/planes con sus notas de implementación y verificación, `tickets.py status/trace`, `deferred-work.md` (entradas de captura, gate, OQ-E07-2/OQ-E07-3 y diferidos), los contratos/PRD/arquitectura/UX citados por las historias, la hoja de instalación y el runbook de captura real, `ADR` de fixture (`adr-fixture-de-traza-real-de-e07-para-e08.md`), la retro previa de E03 y los commits/rangos anteriores. **Brechas de evidencia:** no hay logs de sesión de conversación para todos los tickets; no se ejecutó el humo en Android real ni una prueba física de FMC003; la validación de UI es jsdom/componentes y la de API es PostgreSQL desechable; la prueba de captura real se ejecutó contra producción y su evidencia documental está en `device_fixture_exports` y en el fixture del repo, no en logs de sesión.

## Findings

### Reconciliación especificación-implementación y operación

- **H-01 [Medium - Reconciliación de especificación - Owner: PO/arquitecto] `Done when` de E07 quedó desactualizado respecto a FMC003.** [`epic-dispositivos.md`](epic-dispositivos.md) todavía dice que `E07-S6` queda en historia borrador (`refined: false`) con requisitos `E07-REQ-126..143`, pero `7.6` fue refinada, construida, revisada y cerrada en `done` (`cfbd5f6`, `1a5ed66`, `040f785`), y el contrato `v1.3.0` ya admite FMC003-MCIB0. **Disposición:** fix-now documental vía `bmad-agent-po`; no cambia código. **Lección:** actualizar el `Done when`/notas de épica cuando una decisión de alcance convierte un borrador en historia ejecutada.
- **H-02 [Medium - Operación/compuerta - Owner: dueño/supervisor] La puerta operativa Fase 1 sigue cerrada y `OQ-E07-2` sigue abierta.** Con una unidad FMC130 (`U-01`) verificada y reportando, la señal de 10/10 unidades de la cohorte no está en verde; `fase_2_plus` permanece deshabilitada hasta definir la tanda (`OQ-E07-2`). Esto **no bloquea** la captura real ni el cierre de `E07-S4`/`E08-S1` por decisión del dueño del 2026-12-25; sí bloquea escalar la flota. **Disposición:** accept/defer con seguimiento en `deferred-work.md` y expansión de la cohorte cuando se instalen/verifiquen más equipos. **Lección:** separar explícitamente la compuerta de captura de software de la compuerta operativa de escalamiento.
- **H-03 [Low - Diferido - Owner: dueño/QA/dispositivos] `OQ-E07-3` para FMC003 físico sigue pendiente.** La prueba real de atributos (`attributes.power` en voltios, `softwareVersion`, ignición configurada) requiere el primer FMC003 físico; el soporte se entregó y probó con datos sembrados. **Disposición:** accept/defer ya registrado en `deferred-work.md`. **Lección:** mantener la prueba de humo de hardware separada del cierre de código cuando no hay equipo disponible.
- **H-04 [Medium - Operación/runbook - Owner: PO/operación] La geocerca del Corralón estaba desfasada durante el viaje real y el cierre automático no se disparó.** En producción, la geocerca `Corralón` estaba en `23.736137,-103.984758` (~75.6 km del centro `24.006225,-104.667364`); el viaje real `01a2b599-db98-785a-9cc8-5c4a5a80c6cc` se cerró manualmente (`close_source = manual`) con veredicto `completo` y cobertura `1.0000`, y después se corrigió la geocerca a `24.006239,-104.667377` radio 200 m. El flujo de cierre automático con la geocerca corregida no se volvió a ejercitar en un segundo viaje real; sí está cubierto por pruebas automatizadas de E05. **Disposición:** fix-now documental en runbook/pre-flight de operación (verificar centro, corralón, radio y parámetros antes de salir); no requiere cambio de código. **Lección:** incluir una comprobación de configuración de geocercas en el prerrequisito de captura real.
- **H-05 [Low - Mantenibilidad - Owner: dev] Crecimiento de módulos de verificación de E07.** `VerificationPage.tsx` (1,475 líneas) y `apps/api/src/dispositivos/verification.ts` (1,011) crecieron entre `7.2`, `7.4` y `7.6`; no hay defecto funcional, pero concentran verificación, evidencia, revisión y soporte de modelos. **Disposición:** defer/accept como deuda de mantenimiento; proponer ticket de refactor si el dueño lo prioriza. **Lección:** partir por responsabilidad antes de añadir un tercer flujo de verificación.
- **H-06 [Info - Verificación] `tickets.py trace epic-dispositivos` limpio y cobertura completa.** No hay requisitos sin cubrir, contextos faltantes ni deriva de planes; la compuerta E08 quedó satisfecha por el fixture real. **Disposición:** accept as-is.

### Revisión de diff/lentes (inline, alcance acotado a E07)

- **L-01 [Low - Verificación] La aceptación real de E07-S4 se apoya en la captura de producción y no en un segundo viaje automatizado.** El fixture real y la huella coinciden; la prueba condicional de E08 corre sin omisiones. Falta repetir el viaje con la geocerca ya corregida para observar cierre automático de punta a punta en producción. **Disposición:** defer (operación), ya cubierto por H-04.
- **L-02 [Info - Aceptado] Exportación con puerta cerrada (`gate_open_at_export = false`).** Es el comportamiento permitido por la decisión del dueño del 2026-12-25 y está cubierto por la prueba de integración de E07-S4; no es defecto. **Disposición:** accept as-is.
- **L-03 [Info - Diferido] `OQ-E07-2` y `OQ-E07-3`** permanecen como preguntas abiertas en el contrato/PRD, fuera del alcance de captura de fixture. **Disposición:** defer/accept.

## Behavior verification

- **Captura real de punta a punta en producción (2026-12-26):** el localizador FMC130 de `U-01` (`865124073599112`) reportó movimiento real con ignición, velocidad y voltaje; el viaje real `01a2b599-db98-785a-9cc8-5c4a5a80c6cc` (operational_date `2026-12-26`, tripNumber `1`) quedó `cerrado` con veredicto `completo` de E05 y cobertura `1.0000`, ruta planeada vigente de 12,625 m. Se exportó el fixture desde la puerta Fase 1 con registro append-only `01a2b5d4-2583-7eeb-ac36-e2e3d6dbad1f` (`traza-real-V1-v1.json`, 70,686 bytes, SHA-256 `37be1e145e7c0641e407a97ceea69d1088f5902a6d807e2b348f73d4d8c27181`), coincidente byte a byte con `packages/analysis/test/fixtures/e07/traza-real-V1-v1.json`.
- **Verificación local (2026-12-26 22:51-23:03 America/Mexico_City):** `pnpm -r typecheck` y `pnpm build` OK; `core` 68/68, `telemetry` 205/205, `analysis` 19/19, `fuel` 18/18, `worker` 117/117, `mobile` 67/67, `web` 343/343 (corrida web paralela con flake conocido repetida aislada 343/343); API completa contra PostgreSQL 18 desechable NUEVO en puerto 55432 con ciclo de 40 migraciones: `52` archivos y `552` pruebas en verde, con `e08-analysis-trace-fixture.test.ts` ejecutada y **sin suite condicional omitida**.
- **No ejercitado:** humo en Android real (fuera de E07), FMC003 físico (diferido OQ-E07-3), segundo viaje real con corralón corregido para observar cierre automático en producción, prueba de navegador real (jsdom/componentes).

## Previous-retro follow-through

Retro previa considerada en el orden del tablero: [`epic-entrega-firmada-retrospective.md`](../epic-entrega-firmada/epic-entrega-firmada-retrospective.md) (E03).

- **Acción 1 (sincronizar deltas PRD/contrato/conteos):** aterrizó en `e0ce23e` y `cc74485`; `AGENTS.md`/espina/contrato E02 quedaron sincronizados.
- **Acción 2 (humo Android real y montaje móvil):** sigue abierta en `story-humo-android-real-y-montaje-movil-de-e03.md` (`hitl: true`), fuera de E07.
- **Acción 3 (salida contractual de errores permanentes de cola):** aterrizó en `6a75663`, `d341200`, `e5513fc`; backlog en `done`.
- **Acción 4 (endurecer mostrador y elegibles):** aterrizó en `257bbc2`, `ce34b2b`, `bb4004b`, `1f76b91`, `fd9409c`.
- **Acción 5 (decisiones de costura E03/E05/E02):** aterrizó en `5017517`, `5a672a5`, `95b298c`.
- **Acción 6 (adoptar evidencia E03 en E08):** aterrizó en `0bf7d68`, `2331008`, `91e702e`; contrato E08 `v1.1.0` y `evidenceReference` hermano en `orders[]`.
- **Acción 7 (reconciliar UX/PRD de E03):** aterrizó en `2f0b099` y `17475a9`; el backlog quedó en `done`.
- **Acción 8 (limpiar deuda diferida E03):** aterrizó en el cierre `e5513fc` y la actualización de `deferred-work.md`.
- **Acción 9 (trace limpio):** aterrizó; `tickets.py trace` de E03 y E07 quedan `clean: true`.
- **Acción 10/11 (refactor/S2):** aterrizaron en `0664938`, `6aac60c`, `8282d0a`, `6d6c3c5`, `5d2d2e5`, `c45d28d`.
- **Acción 12 (actualizar `AGENTS.md`):** aterrizó en `e0ce23e`/`cc74485`; estado documental vigente.
- **No evidencia de pendiente nueva:** las acciones de E03 relacionadas con E07/E08 cerradas; la única abierta de E03 es el humo Android real, ya con ticket `hitl: true`.

## Action items

Propuestos en la retrospectiva; el dueño decide su aplicación y el ciclo de desarrollo no se ejecuta desde aquí.

1. **[Medium - Reconciliación de especificación - Owner: PO/arquitecto] Actualizar `Done when` y notas de E07 para FMC003-MCIB0.** Reemplazar en [`epic-dispositivos.md`](epic-dispositivos.md) el texto que deja `E07-S6` como borrador (`refined: false`) por su estado real refinado/entregado (`7.6` en `done`), conservando la compuerta de captura FMC130/E08 y `OQ-E07-3` como humo físico pendiente. Fuente: H-01, `040f785`.
2. **[Medium - Operación/runbook - Owner: PO/operación] Añadir pre-flight de geocercas a la captura real.** Antes de un viaje real, verificar en administración que el centro, la geocerca del corralón y su radio corresponden al sitio; dejar constancia de que el viaje de captura puede cerrarse manualmente si la geocerca estaba desactualizada. Fuente: H-04, runbook de captura real.
3. **[Low - Backlog/mantenimiento - Owner: dev/PO] Evaluar refactor de verificación de dispositivos.** Si se prioriza, separar `VerificationPage.tsx` y `apps/api/src/dispositivos/verification.ts` por pasos, evidencia y soporte FMC130/FMC003; no bloquea el cierre. Fuente: H-05.
4. **[Medium - Operación/escalamiento - Owner: dueño/supervisor] Mantener `OQ-E07-2` y la compuerta 10/10 en seguimiento.** Instalar/verificar más unidades FMC130 de la cohorte y definir la tanda Fase 2+ antes de abrir la puerta entre fases; no bloquea la captura ya cumplida. Fuente: H-02.
5. **[Low - Diferido - Owner: dueño/QA] Probar FMC003 físico cuando llegue.** Registrar los atributos reales (`power`, `softwareVersion`, ignición) en la prueba de humo y cerrar `OQ-E07-3`. Fuente: H-03.

**Estado tras confirmación del dueño (2026-12-27):** acciones 1 y 2 aplicadas documentalmente (`epic-dispositivos.md` con `Done when` de FMC003 al día y runbook con pre-flight de geocercas); acciones 3 (refactor de verificación), 4 (escalamiento 10/10 y `OQ-E07-2`) y 5 (`OQ-E07-3` físico) quedan como seguimiento abierto, sin bloquear el cierre. Épica cerrada en `done` por el dueño.

## Decision records

- No hay una decisión nueva que requiera ADR en esta retrospectiva: la captura con una unidad FMC130 y la admisión de FMC003-MCIB0 ya quedaron registradas en la hoja de instalación, el runbook, el contrato/PRD `E07 v1.3.0` y `adr-fixture-de-traza-real-de-e07-para-e08.md`. Las acciones de arriba son reconciliación documental/operativa y seguimiento.

## Acceptance verdict

- **Veredicto:** **`accepted-with-open-items`** (`criteria: declared`), confirmado por el dueño el 2026-12-27.
- **Criterios declarados:** `E07-REQ-01..E07-REQ-143`, invariantes `INV-1, INV-2, INV-15, INV-17`, `OKR-3` y `Done when` de la épica.
- **Base de evidencia:** los seis tickets están en `done`; `tickets.py trace` está limpio con `143/143` requisitos y sin `missing_context`; el fixture real fue capturado, registrado y coincidió con la huella de `device_fixture_exports`; la suite condicional de E08 ya no se omite y la suite completa de API (52 archivos, 552 pruebas) junto con typecheck, build y suites unitarias está en verde. La compuerta operativa 10/10 permanece cerrada por decisión de alcance y no impide el cierre de la captura, pero queda como elemento abierto junto con `OQ-E07-2`, `OQ-E07-3`, la reconciliación de `Done when` y el pre-flight de geocercas.
- **Por qué no es `accepted` puro:** quedan hallazgos diferidos/seguimiento operativo y documental nombrados en H-01..H-05.
- **Por qué no es `rejected`:** no hay tickets sin terminar, no hay defecto bloqueante de código y la compuerta dura de captura real se cumplió y verificó de punta a punta.

## Open questions

- ¿Se actualiza el `Done when` de E07 para reflejar FMC003 entregado (`H-01`) en esta misma pasada o se delega a PO?
- ¿Cuándo se instalarán/verificarán las unidades restantes para mover la compuerta 10/10 (`H-02`) y cuándo se definirá la tanda Fase 2+ (`OQ-E07-2`)?
- ¿Se agrega el pre-flight de geocercas al runbook/operación (`H-04`) antes de la siguiente captura o se deja como lección de operación?
- ¿Se abre ticket de backlog para el refactor de verificación (`H-05`) o se acepta como deuda de mantenimiento?
