---
title: 'Soporte de localizadores FMC003'
type: feature
ticket: '6'
created: '2026-12-25'
status: 'built'
baseline_revision: '45ba463edd616321503817b740ca906c63993e7a'
route: 'full'
route_source: 'auto'
risk: 'high'
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/story-soporte-de-localizadores-fmc003.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/epic-dispositivos.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/prd-epic-dispositivos/prd-epic-dispositivos.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/arch-epic-dispositivos.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/contract.yaml'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/ux-epic-dispositivos.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/EXPERIENCE.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/ux-epic-dispositivos/mockups/dispositivos-1.html'
  - '_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md'
  - '_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md'
  - '_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md'
  - '_bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md'
  - '_bmad-output/architecture-geokontrol/decisiones-tecnicas.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml'
  - 'docs/decisions/adr-soporte-fmc003-modelo-y-evidencia-por-modelo.md'
  - 'docs/decisions/adr-registro-automatico-de-localizadores-en-traccar.md'
  - 'infra/migrations/202612250001_dispositivos_fmc003.sql'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E07-REQ-68, E07-REQ-126, E07-REQ-127, E07-REQ-128, E07-REQ-129, E07-REQ-130, E07-REQ-131, E07-REQ-132, E07-REQ-133, E07-REQ-134, E07-REQ-135, E07-REQ-136, E07-REQ-137, E07-REQ-138, E07-REQ-139, E07-REQ-140, E07-REQ-141, E07-REQ-142, E07-REQ-143; INV-1, INV-2, INV-15, INV-17

**Problem:** El sistema solo admite FMC130 (alta sin modelo, evidencia fija montaje+fusible, causas FMC130, nombre Traccar fijo) y debe admitir FMC003-MCIB0 para candidatos después de la puerta Fase 1 sin cambiar la cohorte FMC130, 10/10, captura real ni E08.

**Approach:** Hacer aditivo el contrato v1.2.0 (`device_model`, `conexion_obd`, motivo/error nuevos, `photos` y `fields.missing` por modelo, `deviceTraccarName(model, imei)`), parametrizar evaluación por modelo con las mismas 5 reglas, filtrar cohorte/defectos/fixture a FMC130 y volver dinámica la UI de alta, inventario, ficha y verificación.

## Boundaries & Constraints

**Always:** INV-15 sin columna de empresa; INV-1/2/17 sin escribir telemetría ni E05; `devices.model` backfill FMC130 y MCIB0 obligatorio en ambos; `model` obligatorio por fila (`null`/vacío/ausente → `MODEL_NOT_CONFIRMED`, otro → `MODEL_UNKNOWN`) sin 400 del lote y sin efectos laterales en fila rechazada; fotos del modelo exclusivamente (`FMC130` montaje+fusible; `FMC003` montaje+conexion_obd), tipo del otro modelo `409 DEVICE_PHOTO_KIND_NOT_FOR_MODEL`, firmadas inmutables; cinco pasos en mismo orden/lógica y causas hoja 6 / anexo 10.5; voltaje o ignición fallidos bloquean firma; correcciones posteriores `POST /verification/corrections` inmutables sin nueva firma y sin mover el semáforo; solo `revision_dia` corregidos cuentan; Traccar `uniqueId=IMEI`, nombre nuevo `FMC130 <IMEI>`/`FMC003 <IMEI>`, existentes no se renombran ni duplican; dueño solo lectura, vendedor/administrador 403.

**Never:** editar `202612240001` o `202612250001`; cambios a Compose/.env/OSRM/puertos/servicios/endpoints nuevos; cambios a E05/E08/E02/E09/E01/E04 ni a la compuerta FMC130/E08-S1; campos `ignitionSource`/`obdEnabled`/umbral, paso 6, requisito/lista de elegibilidad OBD-II, I/O, 1-Wire, impulsos, CAN, odómetro o combustible OBD; filtro por modelo en inventario o camino «otro modelo» en alta; bloqueo duro por fase; renombrar/duplicar existentes en Traccar; fabricar FMC003 real o marcar cumplida `OQ-E07-3`.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|---------------|---------------------------|----------------|
| E07-REQ-126..130 | Lote mixto | FMC130/FMC003 válidas, modelo ausente/null/vacío/desconocido, variante incorrecta/ausente, refacción/unidad | Válidas crean `devices.model` + `device_traccar_sync` pendiente; rechazadas con texto exacto sin dispositivo/sync/vínculo/Traccar/verificación y `device_intake_rows.model NULL`; FMC003 sin bloqueo de fase | Sin 400 del lote por fila; MCIB0 obligatorio en ambos |
| E07-REQ-131 | Lectura por modelo | GET inventario/ficha/verificación con FMC130/FMC003, roles supervisor/dueño/vendedor/administrador | `model` visible; `photos` exacto `{montaje,fusible}` o `{montaje,conexion_obd}`; dueño lee; sin filtro | Vendedor/administrador 403; UI tolera `model` ausente como `sin dato` |
| E07-REQ-68,132..135 | Fotos y firma | PUT/GET tipos propios y del otro modelo, firma sin una foto, firma completa, reemplazo tras firma, `UPDATE/DELETE` SQL, corrección posterior | Propios guardan/sirven; otro tipo 409 `DEVICE_PHOTO_KIND_NOT_FOR_MODEL`; faltante 409 `DEVICE_VERIFICATION_INCOMPLETE` con `fields.missing` por modelo; firma bloquea ambas fotos; triggers inmutables; corrección posterior fila nueva inmutable | 409 `DEVICE_PHOTO_LOCKED`; corrección no toca firma/fotos/revisión |
| E07-REQ-136..143 | Verificación | 5 pasos FMC130/FMC003 con datos sembrados: 119/121 s, fix dentro/fuera/sin fix, 12/24 V, fuera/0/ausente, transición antes/después/ninguna, jornada/UTC, paso 3 o 4 fallido | Mismos 5 pasos/orden/lógica; causas exactas por modelo (incluye desconexión intermitente, conector OBD, ignición no cambia/invertida); sin campos de configuración, paso 6, OBD-II ni periféricos; firma bloqueada por pasos fallidos | UI FMC003 advierte OBD-II no bloqueante `role="status"` y guía estática |
| E07-REQ-135,78,130 | Puerta y fixture | Revisión con defecto `revision_dia` corregido vs corrección posterior; GET gate/eligible-trips; exportar viaje FMC130 y FMC003 | Solo FMC130 en cohorte/defectos/elegibles, 10/10 intacto, sin cuarto indicador; corrección posterior no mueve semáforo; export FMC003 409 `DEVICE_TRIP_NOT_ELIGIBLE` | E08 sin cambios |
| E07-REQ-128,130,125 | Traccar worker | FMC130/FMC003 nuevos, existente `Localizador <IMEI>`/otro nombre, reintento, rechazado | Crea `{name:'FMC130 <IMEI>'|'FMC003 <IMEI>', uniqueId:IMEI}`; existente reconocido sin POST/renombre/duplicado; rechazado sin fila; sin DELETE | Reintentos y lock 20261224 sin cambios |
| Migración | Ciclo y compatibilidad | `prepareDatabase` arriba/abajo/arriba, inserts legados sin `model`, CHECK inválidos | Backfill/default FMC130, históricos intake NULL, `conexion_obd` aceptado, down reversible NOT VALID, suite FMC130 verde | Valores inválidos rechazados por CHECK |

</frozen-after-approval>

## Code Map

- `packages/core/src/schemas.ts` — añadir `DEVICE_MODELS`/`DeviceModelSchema`, `conexion_obd`, catálogo 15 de motivos, `DEVICE_PHOTO_REQUIRED_BY_MODEL` + helper de fotos por modelo, `photos` dinámico (inventario/firma), `model` en item/request/result/detail, `DeviceDetail` con correcciones posteriores, `deviceTraccarName(model, imei)` y patrón nombre; sin campos de ignición/OBD/periféricos.
- `packages/core/src/errors.ts` — `DEVICE_PHOTO_KIND_NOT_FOR_MODEL`.
- `apps/api/src/dispositivos/intake.ts` — validar modelo tras confirmación manual y antes de variante; persistir `devices.model` y `device_intake_rows.model`; motivo/texto exactos; rechazo sin efectos laterales.
- `apps/api/src/dispositivos/shared.ts` — leer `d.model`; mapear `model`; `emptyPhotos`/`loadDevicePhotosWithDb` dinámicos por modelo; ficha con correcciones posteriores (`phase='posterior'`).
- `apps/api/src/dispositivos/photos.ts` — validar tipo contra `devices.model` en PUT/GET con `409 DEVICE_PHOTO_KIND_NOT_FOR_MODEL` antes de crear/leer; conservar bloqueo por firma.
- `apps/api/src/dispositivos/evaluation.ts` — causas FMC130 hoja 6 y FMC003 anexo 10.5; `deviceModel` en input; misma lógica de 5 pasos (paso 1 intermitente con reporte previo, paso 3 conector OBD, paso 4 no cambia vs invertida/siempre encendida).
- `apps/api/src/dispositivos/verification.ts` — cargar `model`; pasar a evaluación y `missingSignatureFields`; `mapInstallation`/firma con fotos dinámicas; bloquear dos fotos del modelo; correcciones posteriores sin tocar firma/fotos y relectura con correcciones.
- `apps/api/src/dispositivos/routes.ts` — regex preParsing reconoce `conexion_obd`; GET/PUT fotos usan param ampliado.
- `apps/api/src/dispositivos/gate.ts`, `fixture.ts` — cohorte Fase 1 solo por primer vínculo FMC130, reporte/defectos FMC130; elegibles y export excluyen unidades FMC003 (`DEVICE_TRIP_NOT_ELIGIBLE`); 10/10 y E08 intactos.
- `apps/worker/src/jobs/devices-traccar-sync.ts` — seleccionar `d.model` y crear con `deviceTraccarName(model, imei)`; `uniqueId=IMEI`; existentes intactos.
- `apps/web/src/pages/dispositivos/` — `format.ts`/`AuthenticatedPhoto.tsx` (`conexion_obd`, etiqueta/alt); `BatchIntakePanel.tsx` (selector Modelo * sin preselección, textos, nota fase); `InventoryPanel.tsx` (`Modelo · variante`, sin filtro); `DeviceHealthDrawer.tsx` (pill modelo, Modelo/Variante, fotos/nota OBD/correcciones posteriores); `VerificationPage.tsx` (cabecera/subtítulo/advertencia OBD role=status, guía ignición, fotos dinámicas, faltantes/razón, correcciones posteriores supervisor/dueño); `PhaseGatePanel.tsx` (nota fija de alcance, sin cuarto indicador).
- Pruebas — `packages/core/test/devices.test.ts`, `apps/api/test/devices.test.ts`, `apps/api/test/integration/e07-dispositivos-s6.test.ts` (nueva) y ajustes mínimos s1..s5, `apps/worker/test/devices-traccar-sync.test.ts`, `apps/web/test/dispositivos-s6.test.tsx` (nueva) y fixtures `dispositivos*.test.tsx`; `deferred-work.md` para `OQ-E07-3` y diferidos.
- No tocar: `infra/migrations/202612250001_dispositivos_fmc003.sql`, `202612240001`, `packages/telemetry`, E05/E08/OSRM, Compose/.env.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/src/schemas.ts`, `errors.ts` — contrato v1.2.0 aditivo (modelo, fotos dinámicas, motivo/error, nombre Traccar).
- [x] `apps/api/src/dispositivos/intake.ts` — alta por lote con modelo validado por fila y MCIB0 en ambos, sin efectos laterales en rechazo.
- [x] `apps/api/src/dispositivos/shared.ts`, `inventory.ts`, `photos.ts`, `routes.ts` — modelo y fotos dinámicos, rechazo 409 del tipo ajeno, correcciones posteriores en ficha.
- [x] `apps/api/src/dispositivos/evaluation.ts`, `verification.ts` — causas por modelo, mismos cinco pasos, firma bloqueada por voltaje/ignición, fotos bloqueadas del modelo, correcciones posteriores.
- [x] `apps/api/src/dispositivos/gate.ts`, `fixture.ts` — cohorte/defectos/elegibles/exportación solo FMC130 sin cambiar 10/10 ni E08.
- [x] `apps/worker/src/jobs/devices-traccar-sync.ts` — nombre por modelo al crear, sin renombrar/duplicar existentes.
- [x] `apps/web/src/pages/dispositivos/*` — alta/inventario/ficha/verificación/puerta model-aware con microcopy y accesibilidad del contrato.
- [x] Pruebas core/API/worker/web/integración PostgreSQL y `deferred-work.md` — evidencia de la matriz; `OQ-E07-3` pendiente no bloqueante.

**Acceptance Criteria:**
- E07-REQ-126..130: WHEN se envía un lote mixto, the system shall aceptar FMC130/FMC003 válidos con MCIB0 y rechazar por fila modelo ausente/desconocido o variante inválida sin crear dispositivo, sincronización, vínculo, registro Traccar ni verificación.
- E07-REQ-131: WHEN supervisor o dueño consultan inventario, ficha o verificación, the system shall mostrar `model` y fotos exactas del modelo, rechazar vendedor/administrador y no ofrecer filtro ni campos de configuración.
- E07-REQ-68,132..135: WHEN se consulta o sube una foto o se firma, the system shall aceptar solo tipos del modelo, responder 409 `DEVICE_PHOTO_KIND_NOT_FOR_MODEL` al ajeno, exigir dos fotos con `fields.missing` por modelo, bloquearlas al firmar y registrar correcciones posteriores inmutables sin nueva firma.
- E07-REQ-136..143: WHEN se evalúa una verificación FMC130 o FMC003, the system shall devolver cinco pasos en orden con causas de hoja 6/10.5, bloquear firma por voltaje o ignición y no exponer OBD-II, ignición configurada, paso 6 ni periféricos.
- E07-REQ-78,130: WHEN se revisa, corrige, consulta la puerta, lista elegibles o exporta fixture, the system shall contar solo FMC130 y `revision_dia`, mantener 10/10 y responder `DEVICE_TRIP_NOT_ELIGIBLE` a viajes FMC003.
- E07-REQ-125,128: WHEN el worker sincroniza altas, the system shall crear nuevos en Traccar con nombre por modelo e IMEI y reconocer existentes sin renombrar, duplicar ni borrar.

## Implementation Notes

- Migración `infra/migrations/202612250001_dispositivos_fmc003.sql` revisada: cubre `devices.model` con default/backfill/CHECK, `device_intake_rows.model` nullable/CHECK y `device_installation_photos.kind` con `conexion_obd`; no se editó ni se añadió otra migración. `prepareDatabase` ya la incluye y el ciclo arriba/abajo/arriba se verificó en la suite S6 (incluido `down` que preserva evidencia `conexion_obd` y `up` que re-backfillea FMC130).
- Core: `DeviceModel`, catálogo de 15 motivos, `conexion_obd`, `DEVICE_PHOTO_REQUIRED_BY_MODEL`, `DevicePhotosSchema` estricto por modelo en inventario/detalle, `model` en item/detail/request/result, `DeviceDetail.posteriorCorrections`, `deviceTraccarName(model, imei)` y `ERROR_CODES.DEVICE_PHOTO_KIND_NOT_FOR_MODEL`; sin campos de ignición/OBD/periféricos.
- Alta: orden IMEI/ICCID → confirmación manual → modelo (`MODEL_NOT_CONFIRMED`/`MODEL_UNKNOWN` con texto exacto) → variante MCIB0 → etiqueta → firmware → SIM; fila rechazada no inserta `devices`, `device_traccar_sync`, vínculo, auditoría ni verificación; `device_intake_rows.model` queda NULL en rechazo y guarda el modelo validado en aceptada/existente.
- API lectura/fotos/verificación: `DEVICE_BASE_SELECT` lee `d.model`; fotos construidas solo con las clases del modelo; `PUT/GET photos/:kind` responden 409 `DEVICE_PHOTO_KIND_NOT_FOR_MODEL` al tipo ajeno antes de crear/leer (incluido `preParsing` con `conexion_obd`); cinco pasos idénticos con causas hoja 6 / anexo 10.5 (paso 1 distingue desconexión intermitente con reporte previo, paso 3 conector OBD, paso 4 no cambia vs invertida/siempre encendida); `fields.missing` por modelo; firma bloquea ambas fotos del modelo; correcciones posteriores inmutables visibles en verificación y ficha; triggers intactos.
- Puerta/fixture: cohorte Fase 1 filtra el primer vínculo por `devices.model='FMC130'`; reporte y defectos filtran FMC130; `eligible-trips` y export exigen vínculo vigente FMC130 y exportar viaje FMC003 responde 409 `DEVICE_TRIP_NOT_ELIGIBLE`; sin cuarto indicador y umbral 10/10 sin cambios.
- Worker: selecciona `d.model` y crea `FMC130 <IMEI>`/`FMC003 <IMEI>` con `uniqueId=IMEI`; existente `Localizador <IMEI>` se reconoce sin POST/renombre/duplicado; sin DELETE ni cambios de lock/cadencia.
- Web: alta con `Modelo *` explícito sin preselección ni «otro modelo» y nota de fase; inventario `FMC130 · MCIB0`/`FMC003 · MCIB0`/`sin dato · MCIB0` sin filtro; ficha con pill/modelo/pill variante/nota OBD estática/fotos del modelo/correcciones posteriores; verificación con subtítulo y advertencia OBD `role="status"` no bloqueante, guía estática de ignición, fotos/ayuda/alt/faltantes/razón por modelo y sección de correcciones solo supervisor; dueño en solo lectura; puerta con nota fija de alcance.
- Pruebas añadidas/actualizadas: core 41/41, telemetry 205/205, analysis 18/18, fuel 18/18, worker 117/117, web 305/305 (incluye `dispositivos-s6.test.tsx` 5 casos y fixtures FMC130 actualizados), API 456/456 + 1 omitida condicional (incluye `e07-dispositivos-s6.test.ts` 5 casos con PostgreSQL 18 desechable en 55432). Verificación ejecutada el 2026-12-25: `pnpm -r typecheck` OK; `pnpm build` OK; core (01:16:23–01:16:38), telemetry (01:16:23–01:16:39), worker (01:16:23–01:17:39), web (01:16:23–01:18:04), analysis (01:18:13–01:18:29), fuel (01:18:13–01:18:18), API completa con PostgreSQL desechable (01:18:13–01:23:47, 456/456 y 1 omitida condicional). `OQ-E07-3` permanece pendiente y no se marcó cumplida; registrado en `deferred-work.md`.
- Revisión 2026-12-25 (lentes `adversarial`, `edge-case-hunter`, `verification-gap`): parches críticos aplicados — (1) regex del manejador de errores en `apps/api/src/app.ts` ampliada a `conexion_obd`; (2) exportación de fixture valida estado/veredicto antes de la elegibilidad FMC130; (3) banner de foto usa etiqueta legible `conexión OBD`; (4) microcopy OBD/salud ajustado al texto exacto de historia/UX; (5) `DeviceDetail.posteriorCorrections` opcional y mensaje de `DevicePhotosSchema` corregido; (6) `DeviceIntakeRowResult.model` queda `null` en filas rechazadas, coherente con la auditoría; (7) pruebas nuevas: 413/415 de `conexion_obd`, faltante `foto_conexion_obd` al firmar, detalle filtra solo `phase='posterior'`, precedencia de rechazo de modelo y causa intermitente FMC003 con/sin `hasPriorReport`, y lista de revisión del día sin mezclar corrección posterior. Reejecución enfocada: core 41/41, web dispositivos 21/21, API unitaria 14/14, integración e07 s1..s6 22/22 (S6 5/5), `pnpm -r typecheck` y `pnpm build` OK. La API completa volvió a correr 455/456 con la prueba E05 SSE fallando por timeout bajo carga; el archivo `e05-telemetria-geocercas.test.ts` aislado pasó 34/34 (01:56:14–01:56:38).

## Plan Change Log

## Review Triage Log

- 2026-12-25 — revisión del diff `45ba463..cfbd5f6` con lentes `adversarial`, `edge-case-hunter` y `verification-gap`. Aplicados los parches críticos listados en Implementation Notes (regex de errores `conexion_obd`, orden de inelegibilidad del fixture, microcopy exacto OBD/salud y banner de foto, `posteriorCorrections` opcional/coherente, `DeviceIntakeRowResult.model` nulo en rechazo, pruebas de 413/415 `conexion_obd`, faltante `foto_conexion_obd`, filtro `phase='posterior'` en ficha, precedencia de motivos y causa intermitente FMC003). Se mantiene por contrato/verificación de la historia: cohorte Fase 1 por primer vínculo FMC130, captura/exportación con vínculo vigente FMC130, pasos y causas fijas de hoja 6/10.5 sin detección adicional de dirección de ignición, y `OQ-E07-3` pendiente no bloqueante.

## Design Notes

- Fotos: `DevicePhotosSchema` exige `montaje` y exactamente una de `fusible`/`conexion_obd`; el backend siempre construye el objeto con `devicePhotoKindsForModel(model)` para no filtrar la clase del otro modelo. La UI usa la misma correspondencia para tarjetas, `fields.missing` legibles y `alt`.
- Causas: `evaluateVerification` recibe `deviceModel` (default FMC130 para compatibilidad) y conserva intactos umbrales, orden y reglas; solo selecciona tabla de causas y mensaje de paso 4. `hasPriorReport` se deriva de puntos/`lastSeenAt` para distinguir no conexión de desconexión intermitente en FMC003.
- Cohorte Fase 1: primero se define el primer vínculo de cada unidad y luego se descarta si su `devices.model` no es FMC130; reporte y defectos filtran además el localizador FMC130. Fixture exige vínculo vigente FMC130 en la unidad del viaje.
- Traccar: la identidad sigue siendo `uniqueId=IMEI`; el nombre solo se envía en `POST` de dispositivos nuevos, nunca en lecturas de existentes.
- Correciones posteriores en `DeviceDetail`: campo aditivo `posteriorCorrections` con filas `phase='posterior'` leídas de `device_review_defects`; la verificación las sigue devolviendo en `review.defects`.

## Verification

**Commands:**
- `pnpm -r typecheck` — expected: sin errores.
- `pnpm build` — expected: build completo.
- `pnpm --filter @geokontrol/core test` — expected: verde.
- `pnpm --filter @geokontrol/telemetry test` — expected: verde.
- `pnpm --filter @geokontrol/worker test` — expected: verde.
- `pnpm --filter @geokontrol/web test` — expected: verde.
- `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` — expected: suite completa de API verde con PostgreSQL desechable en 55432.
