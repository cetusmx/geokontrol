---
title: 'Salida a cargar, captura y corrección de la carga (E04-S1)'
type: feature
ticket: '1'
created: '2026-12-15'
status: built
baseline_revision: '16dcb4f5ad822626a136cd7ca8057c0e5bf80735'
route: full
route_source: auto
risk: medium
review: none
review_source: pinned
lenses_ran: []
review_loop_iteration: 0
context:
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible.md
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/prd-epic-combustible/prd-epic-combustible.md
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/mockups/combustible-1.html
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E04-REQ-01, E04-REQ-02, E04-REQ-03, E04-REQ-04, E04-REQ-05, E04-REQ-06, E04-REQ-07, E04-REQ-08, E04-REQ-09, E04-REQ-10, E04-REQ-11, E04-REQ-12, E04-REQ-13, E04-REQ-14, E04-REQ-15, E04-REQ-16, E04-REQ-17, E04-REQ-18, E04-REQ-19, E04-REQ-20, E04-REQ-21, E04-REQ-22, E04-REQ-23, E04-REQ-24, E04-REQ-25; INV-15, INV-18

**Problem:** E04 no tiene aún captura de cargas de combustible, corrección con autoría ni superficie web para el supervisor; la salida a cargar como viaje sin entregas ya existe en E02 y debe seguir intacta.

**Approach:** Agregar el esquema y migraciones de E04, la API `/api/v1/fuel/loads` con foto opcional en PostgreSQL, la reconstrucción de tramos no congelados con sus totales al capturar/corregir, y la pantalla `/combustible/cargas` con captura, detalle, corrección y foto según el contrato; cubrir con pruebas de API, integración y componente web.

## Boundaries & Constraints

**Always:** `INV-15` (sin columna de empresa); `INV-18` (`occurred_at >= captured_at` en captura y contra el `captured_at` original al corregir); la carga se ancla a unidad y no exige viaje; no hay odómetro/kilometraje; litros y costo viajan como cadenas decimales de dos decimales; autor y hora en UTC; solo `supervisor` captura, corrige y gestiona foto; dueño lee; administrador no captura ni consulta cargas; la foto se sirve solo por la API autenticada; los códigos de error son los del contrato.

**Never:** no cambia el contrato de E02/E05 ni `apps/api/src/dispatch/trips.ts`; no se implementa reparto, comparación, referencia, vista global, reconciliación de puntos atrasados, worker `fuel-reconcile` ni catálogo de referencias (historias 2-4); no se agregan dependencias externas; no se edita una migración aplicada.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E04-REQ-01..08 | FUEL_ONLY_TRIP | Alta en despacho sin entregas, una gasolinera activa; formas vacías/sin gasolinera/dos gasolineras | Viaje guardado con su única parada y ciclo normal; inválidas rechazadas | 400 del contrato E02 |
| E04-REQ-04,09 | LOAD_WITHOUT_TRIP | Captura de unidad sin viajes | 201 carga guardada, anclada y visible; gasto/movimiento de la unidad | Sin error |
| E04-REQ-10,11 | ROLE_DENIED | dueño/administrador captura, corrige o foto | Rechazo en API; web sin acciones para dueño; operador sin ruta | 403 FORBIDDEN |
| E04-REQ-12..15 | LOAD_FIELDS | litros `"42.50"`, costo `"1062.50"`, `isFull`; cero, negativos, 3 decimales, sin `isFull` | Válida guarda exactos; inválidas nombran el campo | 400 VALIDATION_ERROR fields |
| E04-REQ-16,17 | PHOTO_CYCLE | Sin foto/nota; nota; JPEG/PNG/WebP hasta 5 MiB; firma/tipo/tamaño inválidos | Ciclo 200/204 con revisión; inválidos rechazados | 400/415/413 FUEL_PHOTO_* |
| E04-REQ-18..20, INV-18 | RETROACTIVE | Sin occurredAt; igual a captura; anterior a captura | Sin occurredAt usa reloj servidor; igual acepta; anterior rechaza; UTC guardado | 400 FUEL_LOAD_RETROACTIVE fields.occurredAt |
| E04-REQ-21 | UNIT_ANCHOR | Unidad existente/inexistente | Asociada; inexistente rechaza | 404 FUEL_UNIT_NOT_FOUND |
| E04-REQ-22..25 | CORRECTION | PATCH parcial; intento de cambiar unidad; hora anterior a captura; tramo congelado | Actualiza, guarda autor/hora y revisión anterior/nueva; unidad no cambia; rechaza retroactiva/congelado | 400 VALIDATION_ERROR/FUEL_LOAD_RETROACTIVE, 409 FUEL_SEGMENT_FROZEN |
| E04-REQ-24 | SEGMENT_REBUILD | Captura/corrección que cambia fronteras o totales | Tramo afectado reconstruido/recalculado; parciales previas fuera de tramo | Sin error |
| E04-REQ-04,10,22 | WEB_CARGAS | `/combustible` supervisor con lista vacía, error de campo, dueño | Campos y mensajes del contrato, sin kilometraje/viaje; dueño sin acciones | Error bajo campo y franja |

</frozen-after-approval>

## Code Map

- `infra/migrations/202612150001..005` — cinco migraciones dbmate del diseño: referencia en `units`, cargas/revisiones, fotos, tramos/atribución/comparación y reconciliación (tablas e índices con sus triggers reversibles).
- `packages/core/src/errors.ts`, `schemas.ts` — códigos `FUEL_*`, constantes y DTOs/validación Zod de cargas, foto, filtros y revisión.
- `apps/api/src/fuel/loads.ts`, `photo.ts`, `segment-rebuild.ts`, `routes.ts` — captura, listado/detalle, corrección, foto (parser binario sin dependencia) y reconstrucción de segmentos no congelados; registrar en `app.ts`.
- `apps/api/test/support/index.ts` — agregar migraciones nuevas a `MIGRATION_FILES`; `apps/api/test/fuel-loads.test.ts` y `integration/e04-combustible.test.ts`.
- `apps/web/src/lib/api.ts`, `pages/CombustiblePage.tsx` (y subcomponentes de Cargas), `App.tsx` — ruta `/combustible` para `supervisor`/`dueno`, API cliente y Cargas con captura, detalle, corrección, foto y estados.
- `apps/web/test/combustible.test.tsx` — estados, rol dueño, validaciones y foto.
- `apps/api/src/dispatch/trips.ts`, `trip-routes.ts` — solo lectura/verificación de que el viaje solo de carga ya existe; no se modifican.

## Tasks & Acceptance

**Execution:**
- [ ] `infra/migrations/202612150001..005` — crear esquema y triggers del diseño, con `down` reversible y `lock_timeout`; agregar versiones a `apps/api/test/support/index.ts`.
- [ ] `packages/core/src/errors.ts`, `schemas.ts` — errores y schemas/DTOs de E04-S1 con decimales exactos y validación de fecha/foto/roles.
- [ ] `apps/api/src/fuel/*` y `app.ts` — implementar endpoints de cargas y fotos, transacciones con `FOR UPDATE`, reconstrucción de tramos, corrección y errores del contrato.
- [ ] `apps/web/src/pages/CombustiblePage.tsx`, `lib/api.ts`, `App.tsx` — Cargas con filtros, captura en línea, detalle/revisión, corrección y foto; acciones solo supervisor.
- [ ] `apps/api/test/*`, `apps/web/test/combustible.test.tsx` — pruebas de matriz, integración PostgreSQL y componente.

**Acceptance Criteria:**
- E04-REQ-04,09: WHEN el supervisor captura una carga de una unidad sin viaje, the system shall guardarla anclada a la unidad con autor y hora UTC y mostrarla en el listado.
- E04-REQ-12..15: WHEN litros y costo son cadenas decimales positivas de dos decimales con `isFull`, the system shall guardarlos exactos; si no, the system shall responder `400 VALIDATION_ERROR` nombrando el campo.
- E04-REQ-10,11: WHEN un rol distinto de supervisor captura, corrige o gestiona foto, the system shall rechazar con `403`; la web no ofrecerá esas acciones al dueño.
- E04-REQ-16,17: WHEN se adjunta, lee, reemplaza o retira una foto válida, the system shall completar el ciclo y registrar revisión; archivos inválidos responderán `400/413/415` con `FUEL_PHOTO_*`.
- E04-REQ-18..20,25, INV-18: WHEN la fecha de la carga o de la corrección es anterior a su captura, the system shall rechazar con `FUEL_LOAD_RETROACTIVE`; sin fecha usará el reloj del servidor.
- E04-REQ-22..24: WHEN el supervisor corrige campos o fotografía, the system shall guardar autor/hora y reconstruir el tramo afectado con sus totales; un tramo congelado rechazará cambios de métricas con `409`.
- E04-REQ-01..08: WHEN el supervisor crea en despacho un viaje sin entregas con una gasolinera activa, the system shall aceptarlo y operar su ciclo normal; formas inválidas responderán `400`.

## Implementation Notes

- Se crearon las cinco migraciones `202612150001`..`005` del diseño (`units` con referencia, `fuel_loads`/`fuel_load_revisions` append-only, `fuel_load_photos`, tramos/atribución/comparación con protección de congelamiento y cola/caché de reconciliación más trigger de veredictos) y se registraron en `MIGRATION_FILES`.
- La API nueva vive en `apps/api/src/fuel/` (`loads.ts`, `photo.ts`, `segment-rebuild.ts`, `routes.ts`), registrada en `app.ts`. Implementa listado/detalle con cursor, captura/corrección transaccionales con `FOR UPDATE`, validación `INV-18`, revisión con snapshot anterior/nuevo, reconstrucción determinista de tramos no congelados y fotos binarias con firma mágica y límite de 5 MiB (`FUEL_PHOTO_*`). La corrección sobre tramo firme responde `409 FUEL_SEGMENT_FROZEN`; nota y foto siguen permitidas.
- La web agrega `/combustible` y `/combustible/cargas` para `supervisor`/`dueno`: pestaña Cargas con filtros, captura en línea, detalle bajo la fila, corrección parcial, historial de revisiones y foto; el dueño no ve acciones de escritura. `Tramos` y `Vista global` quedan como marcadores hasta 4.2/4.4.
- Se actualizó el guardián de migraciones de `apps/api/test/infra.test.ts` con las cinco versiones nuevas.

## Plan Change Log

## Review Triage Log

- 2026-12-15 — Revisión `bmad-review` (adversarial, edge-case-hunter, verification-gap). Parches críticos aplicados: `createFuelLoad` exige unidad activa (`404 FUEL_UNIT_NOT_FOUND`); dos llenas con la misma hora se rechazan con `400 VALIDATION_ERROR` antes de violar el `CHECK`; `correctionAffectsFrozen` protege también las cargas que abren o cierran un tramo congelado; cursor con `unitId` en mayúsculas se compara normalizado; el detalle de carga restablece `saving` tras corregir y bloquea métricas tras `409` permitiendo solo nota; el listado web descarta respuestas viejas, respeta filtros al insertar una captura y distingue error de carga de `Cargando…`; el encabezado de fila no captura teclas del botón `Corregir`; helpers de fecha por defecto usan `APP_TIMEZONE`; la foto se cachea por hash; las pestañas tienen navegación por teclado; el formulario conserva el aviso de tramo firme sin reintentar métricas. Pruebas nuevas: unidad inactiva, hora duplicada, frontera congelada, cursor en mayúsculas, error inicial de lista y segunda edición tras corregir. Verificación posterior: `typecheck` limpio; `api` 321/321 y `web` 204/204 a las 14:08–14:10; `build` limpio a las 14:11.

## Design Notes

- Los tramos no congelados se derivan determinísticamente de la secuencia `(occurred_at, captured_at, id)`: cada llena abre un tramo y cierra el anterior; los totales excluyen la apertura e incluyen parciales y cierre. Las fronteras congeladas se conservan y cualquier corrección de métricas que las toque responde `409 FUEL_SEGMENT_FROZEN`.
- La foto se guarda como `BYTEA` en `fuel_load_photos`, separada de `fuel_loads`; el parser de Fastify valida tipo declarado, límite de 5 MiB y firma mágica, y la lectura autenticada responde con `Cache-Control: private, no-store` y `nosniff`.

## Verification

**Commands:**
- `pnpm -r typecheck` — 2026-12-15 13:21:33–13:22:17: limpio.
- `pnpm build` — 2026-12-15 13:23:02–13:24:41: limpio (solo warnings de Zod/chunk de Vite).
- `pnpm --filter @geokontrol/core test` — 13:11:54: 23/23.
- `pnpm --filter @geokontrol/telemetry test` — 13:12:00: 200/200.
- `pnpm --filter @geokontrol/worker test` — 13:12:26: 60/60.
- `pnpm --filter @geokontrol/web test` — 13:22:17: 203/203 (9 archivos, incluido `combustible.test.tsx`).
- `pnpm --filter @geokontrol/api test` con `TEST_DATABASE_URL` de base desechable en puerto 55432 — 13:17:41–13:20:39: 20 archivos, 319/319; no apareció el fallo conocido de reloj de E02-S5 a esa hora. La suite cubre `fuel-core.test.ts` y `integration/e04-combustible.test.ts` (8 pruebas).
