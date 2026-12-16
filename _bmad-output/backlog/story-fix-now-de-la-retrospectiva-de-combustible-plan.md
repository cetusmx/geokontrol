---
title: 'Aplicar los arreglos fix-now de la retrospectiva de combustible'
type: refactor
ticket: story-fix-now-de-la-retrospectiva-de-combustible
created: '2026-12-16'
status: built
baseline_revision: '0c42c2a36e69a0a23c8f39e48b5b5de02fee08a5'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml'
  - '_bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md'
  - 'apps/api/src/fuel/loads.ts'
  - 'apps/api/src/fuel/segments.ts'
  - 'apps/api/src/fuel/overview.ts'
  - 'apps/api/src/fuel/reconciliation.ts'
  - 'apps/api/src/admin/fuel-reference-routes.ts'
  - 'packages/core/src/schemas.ts'
  - 'packages/fuel/src/comparison.ts'
  - 'packages/fuel/src/overview.ts'
  - 'packages/fuel/src/attribution.ts'
  - 'apps/web/src/pages/AdminCatalogosPage.tsx'
  - 'apps/web/src/pages/combustible/TramosPanel.tsx'
  - 'apps/web/src/pages/combustible/CargasPanel.tsx'
  - 'apps/web/src/pages/combustible/VistaGlobalPanel.tsx'
  - 'apps/web/src/pages/combustible/SegmentDetailDrawer.tsx'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06, REQ-07, REQ-08, INV-9, INV-15

**Problem:** La retrospectiva de E04 dejó tres remediaciones `fix now`: `GET /api/v1/fuel/loads` acepta un rango invertido mientras Tramos y Vista global lo rechazan, Cargas/Tramos muestran un fallo genérico en lugar del error específico y la web duplica píldoras/motivos; además `@geokontrol/fuel`, la API y el catálogo web repiten helpers de redondeo, formato decimal/fecha y normalización de la referencia.

**Approach:** Rechazar `from > to` en `listFuelLoads` con el mismo `400 VALIDATION_ERROR` de tramos/vista global y validar el rango en cliente en Cargas/Tramos con el mensaje específico; extraer el módulo compartido de píldoras/motivos de tramo en la web; centralizar el redondeo en un helper interno de `@geokontrol/fuel`, los formateadores/lectores JSON en un módulo compartido de la API y la normalización de `fuelReferenceL100km` en un helper de `@geokontrol/core` consumido por API y web.

## Boundaries & Constraints

**Always:** `INV-9` (tramo incompleto no comparable y motivo explícito), `INV-15` (aislamiento por despliegue; sin columna de empresa) y la representación decimal exacta de `AD-54` (cadenas con escala fija: litros/costo/referencia/desviación 2, consumo 4, participación 8). Los textos, estilos, estados y contratos existentes se conservan.

**Never:** cambiar DTOs públicos, rutas, códigos de error, textos de la API ni el comportamiento funcional de captura, tramos, vista global o referencia administrativa; agregar dependencias externas; refactorizar `loads.ts`, `reconciliation.ts` o `schemas.ts` en módulos por dominio; tocar migraciones.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01 | Rango invertido en cargas | `GET /api/v1/fuel/loads?from=2026-12-20&to=2026-12-10` | `400 VALIDATION_ERROR` coherente con `/fuel/segments` y `/fuel/overview` | `fields.from` y `fields.to` con el mensaje de rango |
| REQ-02 | Rango invertido en Cargas/Tramos | Formulario con `Desde` posterior a `Hasta` y clic en Aplicar filtros | Mensaje específico visible sin petición al API | Sin franja genérica «No se pudieron cargar…» |
| REQ-03, REQ-04 | Módulo compartido de tramo | Tramos, Detalle y Vista global renderizan píldoras/motivos | Un único módulo en `pages/combustible/`; mismos textos, clases y estados existentes | Sin cambio visual |
| REQ-05 | Redondeo y formato exactos | Insumos de comparación, consumo acumulado y reparto (positivos/negativos) | Un solo `divRound`/`formatScaled` interno; mismas cadenas que antes | Sin error |
| REQ-06 | Formateadores/lectores API | Valores de fila en `loads`, `segments`, `overview`, `reconciliation` y referencia admin | Un solo `formatFixed`, `iso`/`isoOrNull` y `parseJsonArray` en un módulo compartido | Mismo tratamiento de nulos/JSON inválido |
| REQ-07 | Normalización de referencia | Captura admin y body `PUT` con vacío, sin signo, con `+`, decimales, fuera de rango o >2 decimales | Un helper de `@geokontrol/core` valida y normaliza a 2 decimales; la web vacío = `null` y la API vacío = error de rango | Mensajes exactos existentes |
| REQ-08 | Contratos intactos | Suites E04 de API, core, fuel y web | Todas pasan sin cambiar rutas, DTOs, códigos ni textos | Solo fallos preexistentes por reloj |

</frozen-after-approval>

## Code Map

- `apps/api/src/fuel/loads.ts:118-124,451-475` — `iso`/`isoOrNull` locales y `listFuelLoads` sin validar rango; importar helpers compartidos y rechazar `from > to` antes de consultar.
- `apps/api/src/fuel/segments.ts:89-118,253-259` — `iso`/`isoOrNull`/`formatFixed`/`parseJsonArray` locales y validación de rango a conservar; usar el módulo compartido y el mismo helper de rango.
- `apps/api/src/fuel/overview.ts:40-52,90-96` — `iso`/`formatFixed` locales y validación de rango; usar el módulo compartido.
- `apps/api/src/fuel/reconciliation.ts:101-112` — `parseJsonArray` local; importar el compartido.
- `apps/api/src/admin/fuel-reference-routes.ts:31-43` — `formatFixed`/`isoOrNull` locales; importar los compartidos de `../fuel/shared.js`.
- `packages/fuel/src/comparison.ts:24-38`, `overview.ts:23-37`, `attribution.ts:21-25` — copias de `divRound`/`formatScaled`; mover a `packages/fuel/src/decimal.ts` interno (sin exportar en `index.ts`) y adaptar la llamada de atribución a `formatScaled(value, 8)`.
- `packages/core/src/schemas.ts:2652-2690` — `FuelReferenceL100kmSchema` con validación/normalización duplicada; extraer `normalizeFuelReferenceL100km(raw, { allowEmpty? })` exportado y construir el esquema sobre él.
- `apps/web/src/pages/AdminCatalogosPage.tsx:104-135` — `normalizeFuelReference` local con los mismos mensajes; reemplazar por el helper de `@geokontrol/core`.
- `apps/web/src/pages/combustible/TramosPanel.tsx:46-110,279-286,353-370,642-650` — `SegmentStatusPills`, `noComparableDetail`, deduplicación/formato de motivos, catch genérico y filtros sin validación; usar `segmentStatus.tsx`, añadir `filterError` y bloquear petición.
- `apps/web/src/pages/combustible/SegmentDetailDrawer.tsx:19-95` — `StatusPills`, deduplicación de motivos y predicado de sin referencia; usar el módulo compartido.
- `apps/web/src/pages/combustible/VistaGlobalPanel.tsx:41-72` — `noComparableDetail` y `segmentReasonsText`; usar el módulo compartido conservando la vista.
- `apps/web/src/pages/combustible/CargasPanel.tsx:88-119,154-167,422-504` — catch genérico y filtros sin validación; añadir `filterError`, bloquear consulta con rango invertido y mostrar aviso como Vista global.
- `apps/api/test/integration/e04-combustible.test.ts:750-813` — ampliar el caso de filtros con rango invertido; `apps/api/test/e04-fuel-segments.test.ts` y `e04-fuel-overview.test.ts` ya cubren su rechazo.
- `apps/web/test/combustible.test.tsx`, `combustible-tramos.test.tsx`, `combustible-global.test.tsx` — añadir casos de rango invertido en Cargas/Tramos y conservar los de Tramos/Detalle/Vista global.
- `packages/core/test/core.test.ts`, `packages/fuel/test/decimal.test.ts` — pruebas del helper de referencia y del helper decimal interno; `apps/api/test/fuel-shared.test.ts` — pruebas del módulo compartido de API.

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/src/fuel/shared.ts` — crear helper único con `iso`, `isoOrNull`, `formatFixed`, `parseJsonArray` y la validación de rango de fechas que lanza `400 VALIDATION_ERROR` con `fields.from/to` — elimina las copias de la API.
- [x] `apps/api/src/fuel/loads.ts`, `segments.ts`, `overview.ts`, `reconciliation.ts` y `apps/api/src/admin/fuel-reference-routes.ts` — reemplazar copias locales por imports del módulo compartido y aplicar la validación de rango en `listFuelLoads` — cumple REQ-01 y REQ-06 sin cambiar contratos.
- [x] `packages/fuel/src/decimal.ts` — mover `divRound` y `formatScaled` como helper interno; actualizar `comparison.ts`, `overview.ts` y `attribution.ts` para consumirlo — una sola aritmética de redondeo (REQ-05).
- [x] `packages/core/src/schemas.ts` — exportar `normalizeFuelReferenceL100km` con las reglas/mensajes actuales y construir `FuelReferenceL100kmSchema` sobre él; reemplazar el helper local de `apps/web/src/pages/AdminCatalogosPage.tsx` — una sola normalización (REQ-07).
- [x] `apps/web/src/pages/combustible/segmentStatus.tsx` — extraer `SegmentStatusPills`, `noComparableDetail`, deduplicación y texto de motivos compartidos; consumirlo en `TramosPanel.tsx`, `SegmentDetailDrawer.tsx` y `VistaGlobalPanel.tsx` — REQ-03/REQ-04.
- [x] `apps/web/src/pages/combustible/CargasPanel.tsx` y `TramosPanel.tsx` — validar `Desde ≤ Hasta` antes de consultar, limpiar el error al filtrar/limpiar y mostrar el mensaje específico en la franja de filtros; manejar `400` de rango sin franja genérica — REQ-02.
- [x] Pruebas — añadir caso de rango invertido en `e04-combustible.test.ts`, casos de componente en Cargas/Tramos, pruebas de `normalizeFuelReferenceL100km` en core, del helper decimal en `decimal.test.ts` y del módulo compartido en `fuel-shared.test.ts` — cubre la matriz y REQ-01..08.
- [x] Verificar con `pnpm -r typecheck`, `pnpm build`, suites de core, fuel, web y API (con PostgreSQL desechable en 55432) y reportar hora local y fallos preexistentes de reloj.

**Acceptance Criteria:**
- REQ-01: WHEN `GET /api/v1/fuel/loads` recibe `from > to`, the system shall responder `400 VALIDATION_ERROR` con `fields.from` y `fields.to`.
- REQ-02: WHEN `Desde` supera `Hasta` en Cargas o Tramos, the system shall mostrar el error específico y no enviar la consulta ni la franja genérica de fallo.
- REQ-03: WHEN Tramos, Detalle o Vista global muestran estado/motivos de tramo, the system shall consumir un único módulo de `apps/web/src/pages/combustible/`.
- REQ-04: WHEN se ejecutan las pruebas web existentes de Combustible, the system shall conservar textos, estilos, estados y comportamiento visible.
- REQ-05: WHEN comparación, vista global y reparto calculan decimales, the system shall usar un único `divRound`/`formatScaled` interno de `@geokontrol/fuel` con las mismas salidas.
- REQ-06: WHEN los módulos de combustible de la API formatean decimales/fechas o leen JSON, the system shall usar un único módulo compartido en `apps/api/src/fuel/`.
- REQ-07: WHEN API o web validan/normalizan `fuelReferenceL100km`, the system shall usar el helper único de `@geokontrol/core` con los mismos mensajes y resultados.
- REQ-08: WHEN corren las suites E04, the system shall conservar DTOs, rutas, códigos de error y textos sin cambios.

## Implementation Notes

- **API compartida:** `apps/api/src/fuel/shared.ts` concentra `iso`, `isoOrNull`, `formatFixed`, `parseJsonArray` y `assertValidFuelDateRange`; `loads.ts`, `segments.ts`, `overview.ts`, `reconciliation.ts` y `admin/fuel-reference-routes.ts` importan de ahí, y `listFuelLoads` rechaza `from > to` con el mismo `400 VALIDATION_ERROR` (`fields.from/to`) que tramos y vista global.
- **Redondeo interno:** `packages/fuel/src/decimal.ts` (no reexportado en `src/index.ts`) aloja `divRound`/`formatScaled`; comparación, vista global y reparto lo consumen, con `attribution.ts` llamando `formatScaled(shareScaled, 8)`.
- **Referencia única:** `normalizeFuelReferenceL100km(raw, { allowEmpty })` en `packages/core/src/schemas.ts` conserva mensajes y reglas; `FuelReferenceL100kmSchema` y `AdminCatalogosPage.tsx` lo usan (web con `allowEmpty: true`).
- **Web compartida:** `apps/web/src/pages/combustible/segmentStatus.tsx` concentra `SegmentStatusPills`, `comparisonNoReference`, `noComparableDetail`, `dedupeReasons`, `reasonText`, `reasonsText` y `segmentReasonsText`; Tramos conserva su lista de motivos sin deduplicar (usa `reasonText`), Detalle y Vista global usan la deduplicación compartida.
- **Rango en UI:** Cargas y Tramos agregan `filterError` con la franja de Vista global, bloquean la consulta cuando `Desde > Hasta`, invalidan la petición en curso y limpian `loadError`; ante `400` con `fields.from/to` muestran el mensaje específico y no la franja genérica.
- **Pruebas nuevas:** `apps/api/test/fuel-shared.test.ts` (4 casos), `packages/fuel/test/decimal.test.ts` (2 casos), caso del helper de referencia en `packages/core/test/core.test.ts` (1 caso), dos casos de rango invertido en `apps/web/test/combustible.test.tsx`/`combustible-tramos.test.tsx` y aserciones de `from > to` en `apps/api/test/integration/e04-combustible.test.ts`.
- **Verificación final (2026-12-16, 00:46–00:50 hora local):** `pnpm -r typecheck` limpio; `pnpm build` completo; `@geokontrol/core` 24/24; `@geokontrol/fuel` 17/17 (2 archivos); `@geokontrol/web` 235/235 (12 archivos); `@geokontrol/api` con PostgreSQL 18 desechable en `55432` (`gktest-pg`): 345/347 en 25 archivos, con solo los dos fallos preexistentes sensibles al reloj local: `e02-despacho.test.ts > supports E02-S5 trip life cycle` y `e05-jornada-cierre.test.ts > lee el cierre y el veredicto en la jornada y en el viaje en vivo`. Todas las pruebas E04 pasaron. Sin diferidos nuevos.

## Plan Change Log

## Review Triage Log

- Ronda 1 (lente quick, 2026-12-16). 4 hallazgos: 3 medium, 1 low; todos `patch` y corregidos.
- `apps/web/src/pages/combustible/TramosPanel.tsx` — **medium · patch** — verificado: al usar `reasonsText` con deduplicación en la fila, un tramo con motivos repetidos por piezas del mismo viaje perdía una repetición visible; se cambió a `segment.incompleteReasons.map(reasonText).join(' · ')` para conservar el texto original.
- `apps/web/src/pages/combustible/CargasPanel.tsx`, `TramosPanel.tsx` — **medium · patch** — verificado: un submit con rango invertido no invalidaba una petición en curso y su éxito podía limpiar `filterError` y sobreescribir la lista; ahora se incrementa `listSeqRef`, se apagan los indicadores de carga y se limpia `loadError` antes de salir.
- `apps/web/src/pages/combustible/CargasPanel.tsx`, `TramosPanel.tsx` — **low · patch** — verificado: tras un fallo previo, el nuevo error de rango convivía con la franja genérica; se limpia `loadError` en la validación cliente.
- `_bmad-output/backlog/story-fix-now-de-la-retrospectiva-de-combustible-plan.md` — **low · patch** — verificado: el Code Map y las tareas nombraban archivos de prueba distintos a los creados; se actualizaron a `apps/api/test/fuel-shared.test.ts` y `packages/fuel/test/decimal.test.ts`.

## Design Notes

- **Módulo API `apps/api/src/fuel/shared.ts`:** exporta `iso`, `isoOrNull`, `formatFixed`, `parseJsonArray` y `assertValidFuelDateRange(from, to)`; los cuatro primeros se mueven con su implementación exacta y el último concentra el mensaje `La fecha Desde no puede ser posterior a Hasta.` con `fields.from/to`. `loads.ts`, `segments.ts`, `overview.ts`, `reconciliation.ts` y `admin/fuel-reference-routes.ts` lo consumen; no se toca la lógica de negocio ni las consultas.
- **Helper decimal interno:** `packages/fuel/src/decimal.ts` exporta `divRound` y `formatScaled(value, decimals)` (escala `10n ** BigInt(decimals)`); `attribution.ts` reemplaza su variante `(value, scale, decimals)` por `formatScaled(shareScaled, 8)` porque `SHARE_SCALE` es `10^8`. No se reexporta desde `src/index.ts` para no ampliar la superficie pública.
- **Referencia en core:** `normalizeFuelReferenceL100km(raw, { allowEmpty })` replica las reglas y mensajes existentes: `trim`, vacío (`null` solo con `allowEmpty`, si no error de rango), patrón decimal con hasta dos decimales, rechazo de negativos, rango `0.01..100.00` en centésimas exactas y salida a dos decimales con `formatFuelDecimalCents`; el esquema Zod y `AdminCatalogosPage` lo consumen sin duplicar reglas.
- **Módulo web `segmentStatus.tsx`:** exporta `SegmentStatusPills` (mismo markup/clases), `comparisonNoReference`, `noComparableDetail(comparison, completeness?)`, `dedupeReasons(reasons)` con clave `code|tripId|detail` y `segmentReasonsText`/`reasonText`; Tramos, Detalle y Vista global conservan exactamente los textos y estilos actuales.
- **Error de rango web:** Cargas y Tramos agregan estado `filterError` y renderizan la franja con `role="alert"` y el mismo estilo de Vista global; el submit con `filterFrom > filterTo` devuelve temprano sin llamar a `loadLoads`/`loadSegments`. El catch de carga detecta `ApiError` 400 con `fields.from`/`fields.to` para mostrar el mensaje específico y nunca convertir ese caso en franja genérica.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: sin errores.
- `pnpm build` -- expected: completo.
- `pnpm --filter @geokontrol/core test` -- expected: verde.
- `pnpm --filter @geokontrol/fuel test` -- expected: verde.
- `pnpm --filter @geokontrol/web test` -- expected: verde.
- PostgreSQL desechable en `55432` (`docker run -d --rm --name gktest-pg -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine`) y `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` -- expected: verde salvo los dos fallos preexistentes sensibles al reloj local E02-S5 y E05 medianoche si ocurren; reportar hora local.
