---
title: 'Dispositivo emparejado y hoja de ruta sin conexión'
type: feature
ticket: story-dispositivo-emparejado-y-hoja-de-ruta-sin-conexion
created: '2026-12-25'
status: done
baseline_revision: 'b6570d4'
route: full
route_source: auto
risk: high
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/prd-epic-entrega-firmada/prd-epic-entrega-firmada.md
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/arch-epic-entrega-firmada.md
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/ux-epic-entrega-firmada.md
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/mockups/entrega-movil.html
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/mockups/telefonos-web.html
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md
  - docs/decisions/adr-credencial-de-dispositivo-y-emparejamiento-por-codigo-temporal.md
  - docs/decisions/adr-cola-offline-movil-y-descarte-por-instruccion.md
  - docs/decisions/adr-stack-movil-expo-distribucion-interna-y-version-minima.md
  - infra/migrations/202612260001_mobile_devices.sql
  - _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada.md
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/ux-system-geokontrol.md
  - _bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml
  - _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/contract.yaml
  - infra/migrations/202612260005_mobile_single_phone_and_clock_audit.sql
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E03-REQ-01, E03-REQ-02, E03-REQ-03, E03-REQ-04, E03-REQ-05, E03-REQ-06, E03-REQ-07, E03-REQ-08, E03-REQ-09, E03-REQ-10, E03-REQ-11, E03-REQ-12, E03-REQ-13, E03-REQ-14, E03-REQ-15, E03-REQ-16, E03-REQ-17, E03-REQ-18, E03-REQ-19, E03-REQ-20, E03-REQ-21, E03-REQ-92, INV-10, INV-14, INV-15, OKR-1

**Problem:** No existe emparejamiento de teléfonos, credencial de dispositivo, hoja de ruta sin conexión ni la app móvil; sin esto el operador no puede recibir su viaje publicado ni conservar trabajo local al revocarse.

**Approach:** Implementar `E03-S1` de extremo a extremo: DTOs/errores/constantes en core; auth `device`, emparejamiento temporal `GK-XXXX-XXXX`, credencial `gkm_`, revocación/rotación, descarte hasta `quantity`, hoja de ruta y cola local en API; app Expo/RN con SecureStore y SQLite local; sección web Entregas/Teléfonos con guard por rol; migraciones existentes verificadas sin editar aplicadas.

## Boundaries & Constraints

**Always:** INV-10 ruta planeada intacta; INV-14 cola local conservada y sincronizada después; INV-15/AD-1 aislamiento por despliegue sin `empresa_id`; AD-5 sin cuenta/sesión/rol de operador; credencial `gkm_` limitada a `/api/v1/mobile/*`; un solo teléfono activo por viaje publicado (`409 MOBILE_TRIP_ALREADY_PAIRED`); código un solo uso, un solo activo, TTL 600 s, hash SHA-256; revocación inmediata conserva cola; cierre/cancelación deja hoja solo lectura sin revocar credencial ni borrar `published_trip_id`; sin OSRM/ETA/alertas en móvil; app usa cabeceras de versión y SecureStore sin backup.

**Never:** E03-S2..S5 completas, captura de firma/eventos, GPS y sync completa, `POST /mobile/sync`; tocar E04/E05/E07/E08, compuerta FMC130, `telemetry_points`, `orders.status`, `trip_verdicts`; editar migraciones aplicadas; crear quinto rol/cuenta de operador.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E03-REQ-06..09 | Emitir/canjear | supervisor + viaje `asignado\|en_curso`; código válido/inválido/usado/expirado/reemitido | `201` código `GK-XXXX-XXXX` + QR; canje `200` credencial única y hoja | `409 PAIRING_TRIP_NOT_ELIGIBLE`, `400 PAIRING_CODE_INVALID`, `429 RATE_LIMITED` |
| E03-REQ-08, OQ-1 | Viaje ocupado | otro `vinculado` o `pendiente_canje` con código vigente | rechaza sin crear/consumir/emitir | `409 MOBILE_TRIP_ALREADY_PAIRED` con `fields.tripId` |
| E03-REQ-10..13 | Revocar/re-vincular | revocar con cola y re-vincular mismo/otro código | token viejo `401 MOBILE_DEVICE_REVOKED`; nueva credencial, rotación `revinculacion`; cola intacta | `404 MOBILE_DEVICE_NOT_FOUND`; rol no supervisor `403 FORBIDDEN` |
| E03-REQ-14..18, OQ-2 | Descarte | instrucción `quantity` ≤ último conteo y saldo no instruido; cola 5→3, 2→5, 2+2 sobre 3, error más nuevo | descarta `captured_at ASC, id ASC` hasta `quantity`; reporta real | `409 MOBILE_QUEUE_WITHOUT_DATA`, `MOBILE_QUEUE_EMPTY`, `DISCARD_QUANTITY_EXCEEDS_KNOWN` |
| E03-REQ-19..21, OQ-5 | Hoja y cierre | viaje activo/cerrado/cancelado; cambio de revisión; viaje no publicado | hoja solo `published_trip_id`, paradas/pedidos/folios, `sheetState`, banderas; caché reemplaza sin tocar cola | `404 MOBILE_TRIP_NOT_PUBLISHED`; `401 UNAUTHORIZED/REVOKED` |
| E03-OQ-4 | Versión mínima | cabeceras `X-GK-App-Version/Build` bajo mínimo | corta captura, conserva cola/hoja | `426 APP_UPDATE_REQUIRED` con `minVersion`/`minBuild` |
| E03-REQ-01..05, 92 | App y aislamiento | sin credencial; sin cuenta; consultas por despliegue | app arranca en Vincular teléfono; sin login/perfil; sin cruces de empresa | 401/403 según corresponda |

</frozen-after-approval>

## Code Map

- `packages/core/src/schemas.ts`, `errors.ts`, `index.ts` -- DTOs Zod, constantes, enums y códigos de error E03; exportar `mobile.ts`.
- `apps/api/src/auth/plugin.ts` -- agregar `auth: 'device'` con Bearer `gkm_`, SHA-256, decorar `request.mobileDevice`/`mobileCredential`; `public`/`session` siguen igual; sin cookie en device.
- `apps/api/src/app.ts` -- registrar módulos `mobile` y `mobileDevices`; aceptar opciones de mínimos/reloj/rate-limit para pruebas.
- `apps/api/src/config.ts` -- leer `MOBILE_MIN_APP_VERSION`/`MOBILE_MIN_BUILD`.
- `apps/api/src/mobile/*` -- crypto (código/token/hash), version gate, rate limiter, servicio de dispositivos/emparejamiento/descarte, ensamblado de hoja de ruta, rutas público/device/admin.
- `apps/api/test/*` y `apps/api/test/integration/e03-mobile-s1.test.ts` -- unitarias y PostgreSQL 18 sembrado; `test/support/index.ts` no necesita cambios de migraciones.
- `apps/web/src/App.tsx`, `components/RoleShell.tsx`, `lib/api.ts`, `pages/entregas/*`, `test/entregas-telefonos.test.tsx` -- guard `/entregas*`, shell/pestañas, Teléfonos supervisor y Evidencia solo lectura dueño.
- `apps/mobile/*` -- Expo SDK 58, Expo Router, SecureStore `gk.mobileCredential`/`gk.mobileClientId`, SQLite `queue_items/local_signatures/route_sheet_cache/pending_discard_instructions/local_meta`, pantallas Vincular teléfono/Hoja de ruta/Cola, cabeceras de versión, pruebas Vitest con SQLite real en memoria y mocks RN/Expo.
- `.github/workflows/ci-cd.yml`, `package.json` -- integrar mobile build/test sin romper jobs.

## Tasks & Acceptance

**Execution:**
- [ ] `packages/core/src/mobile.ts` -- definir DTOs, esquemas, constantes, formatos y exportar; agregar códigos de error -- contrato v1.1.0.
- [ ] `apps/api/src/mobile/*` -- implementar crypto, versión, rate limit, servicio y rutas -- cubre REQ-06..21/OQ-1..5.
- [ ] `apps/api/src/auth/plugin.ts`, `app.ts`, `config.ts` -- auth device, registro y env de versión -- REQ-02,05,11,13.
- [ ] `apps/web/src/pages/entregas/*` y rutas/shell/nav -- UI Teléfonos operativa y guard por rol -- REQ-06,10,12,16,55.
- [ ] `apps/mobile/*` -- app Expo con emparejamiento, caché de hoja, SecureStore, cola SQLite y descarte local -- REQ-01..05,14..21.
- [ ] pruebas core, API unitaria/integración, web y mobile + CI -- verificar matriz y OQ.
- [ ] verificar migraciones existentes y documentar diferidos en `deferred-work.md`; actualizar plan a `built`.

**Acceptance Criteria:**
- E03-REQ-01..21 y E03-REQ-92: la API, web y app cumplen los flujos y errores del contrato sin tocar módulos fuera de alcance.
- E03-OQ-1..5: conflicto de teléfono único, descarte hasta `quantity`, version gate 426, hoja solo lectura al cerrar/cancelar.
- INV-10/14/15: ruta intacta, cola conservada, aislamiento por despliegue.

## Implementation Notes

- 2026-12-25: Migraciones `202612260001`..`202612260005` revisadas contra S1 (tablas, `mobile_devices_active_trip_uidx`, indicadores parciales de credencial/código, checks de cola/descarte, columnas de auditoría de reloj): cubren todo lo exigido; no se añadió migración nueva ni se editó una aplicada.
- 2026-12-25: Se añadieron DTOs/constantes/errores en `packages/core/src/mobile.ts` y `errors.ts`; `auth:'device'` en `apps/api/src/auth/plugin.ts`; módulo `apps/api/src/mobile/*` con emparejamiento/canje/revocación/rotación/descarte/hoja/`queue-status`; `MOBILE_MIN_APP_VERSION`/`MOBILE_MIN_BUILD` leídos desde entorno.
- 2026-12-25: Web `Entregas` con guard por rol, pestañas y `Teléfonos` operativo (alias, alta, QR/código, reemisión, revocación con cola conservada, descarte como instrucción, publicar otro viaje, re-vincular). `/entregas` y `/entregas/mostrador` quedan como shell de S4.
- 2026-12-25: `apps/mobile` creada con Expo SDK 58, Expo Router, SecureStore sin backup Android, SQLite (`queue_items`, `local_signatures`, `route_sheet_cache`, `pending_discard_instructions`, `local_meta`), pantallas Vincular teléfono/Hoja de ruta/Cola y avisos de revocado/actualización; descarte local hasta `quantity` y `pending_discard_acks` en `local_meta` para S3.
- 2026-12-25: Pruebas con SQLite real en memoria vía `node:sqlite` y mocks de React Native/Expo; integración PostgreSQL cubre roles, emparejamiento, expiración, un solo uso, conflicto de teléfono único/index, canje concurrente, rotación, revocación, descarte, hoja, cierre/cancelación, versión mínima y rate limit.
- 2026-12-25: Para dejar la suite completa de API en verde con las migraciones E03 ya presentes se ajustaron `apps/api/test/infra.test.ts` (lista de versiones aplicadas) y el cleanup de `apps/api/test/integration/e09-catalogos.test.ts` (no borrar `dispatch_events`, ahora append-only por `202612260004`).
- 2026-12-25: Diferidos registrados en `_bmad-output/initiative-geokontrol/deferred-work.md` (S2 captura, S3 `/mobile/sync`/GPS/acuses, S4 Evidencia/Mostrador, S5 cierre sugerido/tripulación).
- 2026-12-25: Revisión posterior (adversarial, edge-case y verification-gap) y parches críticos: descarte local idempotente por `applied_discard_ids` con transacción SQLite y acuses sin duplicar; `queue-status` reportado después de aplicar descartes y tras canje; orden de bloqueo consistente por `mobile-device` advisory lock entre canje/reemisión/revocación/descarte; `401 UNAUTHORIZED` ya no marca el teléfono como revocado; 426 con aviso de actualización en vinculación; validación semver/trim de `MOBILE_MIN_APP_VERSION`/`MOBILE_MIN_BUILD`; poda del rate limiter; refresco al recuperar conectividad y render de errores de arranque/actualización; cliente móvil con parseo seguro y timeout completo; acciones de fila web con detalle abierto, alias sugerido tras carga y limpieza de viaje no elegible; pruebas nuevas de idempotencia de descarte, sesión/401/426/offline y cliente API.

## Plan Change Log

## Review Triage Log

## Design Notes

- La cola local y la hoja se prueban con el módulo `node:sqlite` de Node 22 sobre el mismo esquema DDL; producción usa `expo-sqlite` mediante un adaptador con la misma interfaz.
- El canje es una transacción con `FOR UPDATE` sobre código y teléfono; el conflicto se reevalúa dentro y la violación del índice parcial se traduce a `409 MOBILE_TRIP_ALREADY_PAIRED`.
- La revisión de hoja es un SHA-256 estable del contenido de la hoja; la caché reemplaza solo `route_sheet_cache`.
- `/entregas` y `/entregas/mostrador` quedan como shell/placeholder de S4; `Teléfonos` es operativo en S1.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: sin errores.
- `pnpm build` -- expected: build de paquetes, api, worker, web y mobile.
- `pnpm --filter @geokontrol/core test`, `pnpm --filter @geokontrol/telemetry test`, `pnpm --filter @geokontrol/api test`, `pnpm --filter @geokontrol/worker test`, `pnpm --filter @geokontrol/web test`, `pnpm --filter @geokontrol/mobile test` -- expected: todas las suites afectadas en verde.
- `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` -- expected: suite de integración completa con PostgreSQL 18 desechable en 55432 en verde.
