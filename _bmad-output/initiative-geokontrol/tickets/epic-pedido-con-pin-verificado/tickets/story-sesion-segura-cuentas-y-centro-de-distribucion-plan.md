---
title: 'Sesión segura, cuentas y centro de distribución'
type: feature
ticket: '1'
created: '2026-12-07'
status: built
baseline_revision: 'NO_VCS'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran:
  - quick
review_loop_iteration: 0
context:
  - AGENTS.md
  - _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md
  - _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/EXPERIENCE.md
  - _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/mockups/login-cambio-password.html
  - _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/mockups/admin-consola.html
  - _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md
  - _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/contract.yaml
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E01-REQ-16, E01-REQ-17, E01-REQ-18, E01-REQ-19, E01-REQ-20, E01-REQ-21, INV-15

**Problem:** Repo greenfield sin monorepo, Compose/Postgres/OSRM, autenticación opaca, aislamiento de roles, cuentas ni centro de distribución.

**Approach:** Sembrar monorepo `pnpm` ESM (`packages/core`, `apps/api`, `apps/worker`, `apps/web`, `infra/`), migración `dbmate`, CLI `seed-admin` y `osrm-build-extract.sh`, API Fastify+`pg` y UI React Cartografía Táctica (`/login`, `/cambiar-clave`, `/admin/cuentas`, `/admin/empresa`, shells por rol).

## Boundaries & Constraints

**Always:** `INV-15` (instalación única sin `empresa_id`); migraciones `dbmate` reversibles y `api` aborta arranque con migraciones pendientes; `osrm` sin puertos públicos en Compose; `scrypt` + sesión opaca `gk_session` (`HttpOnly`, `SameSite=Lax`, 12 h *sliding* / 7 d tope); `SELECT ... FOR UPDATE` protege último `administrador` activo; auditoría `author_id`/`updated_by` UTC.

**Never:** Columna `empresa_id`; captura de pedidos/OSRM `validate-pin` (`1.2`), autocompletado/entrega conjunta (`1.3`), edición/cancelación (`1.4`), despacho (`E02`), móvil (`E03`) ni análisis (`E06`/`E08`); ORM, JWT/`localStorage`; lógica operativa en shells `/mostrador`, `/despacho`, `/analisis`.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|---|
| E01-REQ-16 | Login, renovación y logout | `POST /auth/login` (`username` mixto), uso posterior, `POST /auth/logout` | Cookie `gk_session` `HttpOnly` `SameSite=Lax`, `expires_at` +12h <= `max_expires_at` (`7d`), luego cookie limpia y `401` | Sin error |
| E01-REQ-16 | Clave errónea o baja en `scrypt` | Clave inválida, `inactive`, o baja concurrente durante hash | `INSERT ... WHERE status='active'` no crea sesión; `401 INVALID_CREDENTIALS`; UI conserva `username` | Alerta danger en `/login` |
| E01-REQ-17 | Aislamiento rol y anónimo | Anónimo, `401` o `vendedor`/`supervisor`/`dueno` en `/admin/*` | API admin `403`; web redirige a `/login` o ruta inicial del rol | Sin fuga de vista |
| E01-REQ-18 | Empresa inicial y guardado | `GET /admin/company` previo; `PUT` datos + coords válidas | `GET` vacío `200`; mapa usa env var; `PUT` persiste `id=1` sin mutar históricos | `400` si coords fuera de rango |
| E01-REQ-19 | Migración, seed y alta | `dbmate up/down/up`, `seed-admin` x2, `POST /admin/users` (<10, duplicado, OK) | Reversible; seed idempotente sin filtrar claves; `201`; `osrm` sin puertos públicos | `400 PASSWORD_POLICY_VIOLATION`; `409 USERNAME_TAKEN` |
| E01-REQ-20 | Último admin concurrente | `PATCH /admin/users/:id` directo o paralelo degradando/desactivando último admin | `FOR UPDATE` serializa; `409 LAST_ACTIVE_ADMIN_PROTECTED`; admin sigue activo | Alerta danger en `/admin/cuentas` |
| E01-REQ-21 | Revocación y cambio clave | Baja/rol/reset; acceso con `must_change_password=true`; `POST /auth/change-password` | Sesiones revocadas (`401`); fuera de `/auth/{me,change-password,logout}` da `403 PASSWORD_CHANGE_REQUIRED`; revoca previas | `400 PASSWORD_POLICY_VIOLATION` / `401 INVALID_CURRENT_PASSWORD` |
| INV-15 | Esquema single-tenant | Inspección DDL de tablas creadas | Cero columnas `empresa_id`; `company_settings` `CHECK (id = 1)` | Falla si existe `empresa_id` |

</frozen-after-approval>

## Code Map

- `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.env.example`, `.gitignore` -- raíz monorepo ESM.
- `packages/core/src/` -- `roles.ts`, `errors.ts` (`{ code, message, fields? }`), `schemas.ts` (Zod DTOs + clave `>=10` distinta).
- `infra/` -- `docker-compose.yml`, `migrations/202612070001_auth_company_settings.sql`, `scripts/seed-admin.ts`, `scripts/osrm-build-extract.sh`.
- `apps/api/src/` -- `db.ts` (pool + guarda migraciones), `auth/` (`password.ts`, `session.ts`, `plugin.ts`, `routes.ts`), `admin/` (`users-routes.ts`, `company-routes.ts`), `app.ts`, `server.ts`.
- `apps/worker/src/index.ts` -- esqueleto proceso separado.
- `apps/web/src/` -- `styles/tokens.css`, `lib/api.ts`, `auth/AuthContext.tsx`, `components/` (`AdminLayout.tsx`, `RoleShell.tsx`), `pages/` (`LoginPage.tsx`, `ChangePasswordPage.tsx`, `AdminUsersPage.tsx`, `AdminCompanyPage.tsx`).

## Tasks & Acceptance

**Execution:**
- [x] `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.env.example`, `.gitignore` -- configurar workspaces ESM (`apps/*`, `packages/*`) -- base monorepo sin secretos.
- [x] `packages/core/src/` -- exportar roles, redirecciones, sobre de errores y esquemas Zod compartidos -- contrato único entre API y web.
- [x] `infra/` -- crear `docker-compose.yml` (`postgres`, `osrm` sin `ports:`, `api`, `worker`, `proxy`), migración `202612070001_auth_company_settings.sql` reversible (`users`, `sessions`, `company_settings`), `seed-admin.ts` y `osrm-build-extract.sh` -- cumple `AD-1`, `AD-7`, `AD-13`, `AD-14`.
- [x] `apps/api/src/` y `apps/worker/src/index.ts` -- implementar guarda de migraciones pendientes en arranque, `scrypt`, sesión opaca `gk_session` (`12h`/`7d`), hook `must_change_password`, endpoints `/api/v1/auth/*` y `/api/v1/admin/*` con `FOR UPDATE` y revocación inmediata -- cubre `E01-REQ-16`..`21`.
- [x] `apps/web/src/` -- implementar Cartografía Táctica Día/Noche, `/login`, `/cambiar-clave` (con `currentPassword`), `AdminLayout` (`205px`), `/admin/cuentas`, `/admin/empresa` (`42%/58%` mapa + env fallback) y shells `/mostrador`, `/despacho`, `/analisis` -- cubre UI S1.
- [x] `packages/core/test/`, `apps/api/test/`, `apps/web/test/` -- probar política clave, integración API, carreras de concurrencia (`scrypt` + baja y último admin `FOR UPDATE`), `dbmate up/down` + `seed-admin`, aislamiento OSRM y flujos/redirecciones UI -- verifica matriz I/O.

**Acceptance Criteria:**
- E01-REQ-16: WHEN `POST /api/v1/auth/login` valida `lower(username)` y `scrypt` en cuenta `active`, el backend shall crear sesión opaca (`12h` *sliding*, tope `7d`) y emitir `gk_session` `HttpOnly` `SameSite=Lax`.
- E01-REQ-17: WHEN un usuario accede a una ruta fuera de su rol fijo, el sistema shall responder `403` en API y redirigir en web a su inicio (`/mostrador`, `/despacho`, `/analisis`, `/admin/cuentas`).
- E01-REQ-18: WHEN el administrador guarda `PUT /api/v1/admin/company`, el sistema shall validar coordenadas `[-90,90]`/`[-180,180]` y persistir fila única `id=1` sin `empresa_id`.
- E01-REQ-19: WHEN `api` arranca con archivos de `infra/migrations/` ausentes en `schema_migrations`, shall abortar; y WHEN `seed-admin` corre de nuevo, shall ser idempotente sin imprimir claves.
- E01-REQ-21: WHEN `must_change_password=true`, el sistema shall bloquear rutas fuera de `/auth/{me,change-password,logout}` con `403 PASSWORD_CHANGE_REQUIRED` hasta cambiar clave y revocar previas.

## Implementation Notes

- Implementado monorepo `pnpm` ESM (`packages/core`, `apps/api`, `apps/worker`, `apps/web`, `infra/`), migración reversible `dbmate` (`202612070001_auth_company_settings.sql`), `seed-admin` y `osrm-build-extract.sh`.
- Ajustado `infra/docker-compose.yml` (`ghcr.io/amacneil/dbmate:2`, ya que `:v2.38.0` no existe en GHCR) y verificados `dbmate up/down/up`, `seed-admin` x2 y `api.integration.test.ts` contra `postgres:18-alpine`.
- Aplicados parches de revisión rápida (`quick`): entrypoint compilado `apps/api/src/admin/seed-cli.ts` para runtime Compose, paneo libre en `AdminCompanyPage.tsx`, zero-padding en `generateTempPassword()`, redirección ante `401 UNAUTHORIZED` en `changePassword`, formateo de `err.fields` y regex OSRM en `infra.test.ts`.
- Verificación final tras parches: `pnpm -r typecheck`, `core` (5/5), `api` contra `postgres:18-alpine` (10/10), `web` (7/7 + build), `seed-admin`/`seed-cli.js` idempotentes y `docker compose config` en verde.

## Plan Change Log

## Review Triage Log

### Pass 1 (`quick`) — counts: 2 high, 3 medium, 1 low, 1 false, 0 maybe-false

| Finding | Verdict | Route | Evidence |
|---|---|---|---|
| `infra/Dockerfile` / `docker-compose.yml` / `seed-admin.ts` sin entrypoint ejecutable en Compose | `high` | `patch` | `postgres` no expone puertos al host y la etapa `runtime` omite `infra/scripts/` y `apps/api/src/`, dejando sin comando `seed-admin` al despliegue Compose (`E01-REQ-19`, `AD-14`). |
| `apps/web/src/pages/AdminCompanyPage.tsx` `<Map center={mapCenter}>` bloquea el paneo | `high` | `patch` | Se pasa `center` controlado con objeto literal nuevo en cada render sin `onCenterChanged`, impidiendo mover el mapa y reiniciando la vista al teclear (`E01-REQ-18`). |
| `apps/web/src/pages/AdminUsersPage.tsx` `generateTempPassword()` sin zero-padding | `medium` | `patch` | `String(bytes[i]).slice(0, 4)` sin `.padStart(4, '0')` puede generar < 10 caracteres cuando los enteros aleatorios son < 1000 (`E01-REQ-19`, `E01-REQ-21`). |
| `apps/web/src/lib/api.ts` `api.changePassword` suprime `401 UNAUTHORIZED` | `medium` | `patch` | `handleAuthErrors: false` impide redirigir a `/login` con aviso de sesión expirada si la sesión fue revocada antes de enviar `/cambiar-clave` (`E01-REQ-21`, `EXPERIENCE.md`). |
| `apps/web/src/pages/AdminUsersPage.tsx` y `AdminCompanyPage.tsx` ignoran `err.fields` | `medium` | `patch` | Ante `400 VALIDATION_ERROR` (`app.ts`), las vistas muestran solo `'Datos de entrada inválidos.'` y descartan el detalle de `fields` (`contract.yaml`). |
| `*.tsbuildinfo` en el diff pese a `.gitignore` | `false` | `reject` | `.gitignore` ya excluye `*.tsbuildinfo`; aparecieron en el diff sintético `NO_VCS` porque el script temporal no aplicó reglas de `.gitignore`, y son artefactos normales de `tsc -b` / `composite: true`. |
| `apps/api/test/infra.test.ts` usa `\Z` en `RegExp` JS | `low` | `patch` | En `RegExp` de JavaScript `\Z` coincide con literal `'Z'` en lugar de fin de cadena, volviendo frágil la aserción de aislamiento OSRM si cambia el orden de servicios. |

## Design Notes

- **Sesión y carrera `scrypt`:** Cookie `gk_session` guarda 32 bytes *base64url*; Postgres almacena `sha256(token)` en `token_hash BYTEA UNIQUE`. `INSERT INTO sessions ... SELECT ... FROM users WHERE id=$1 AND status='active'` bloquea sesiones si la cuenta cae durante `scrypt`.
- **Último admin:** Al desactivar o cambiar rol de un `administrador`, la transacción bloquea `SELECT id FROM users WHERE role='administrador' AND status='active' FOR UPDATE` y lanza `409 LAST_ACTIVE_ADMIN_PROTECTED` si `rowCount <= 1` y el objetivo pertenece al conjunto.
- **Guarda migraciones y UI:** `db.ts` compara prefijos de `infra/migrations/*.sql` contra `schema_migrations` antes de `listen()`. `/cambiar-clave` exige `currentPassword` (`contract.yaml`) y `/admin/empresa` usa `VITE_DEFAULT_MAP_CENTER_LAT`/`LNG` antes de fijar centro. Node local es `v22.20.0`: usar `"engines": { "node": ">=22.0.0" }`.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: 0 errores TS en todo el monorepo.
- `pnpm --filter @geokontrol/core test` -- expected: tests de esquemas, roles y contraseñas en verde.
- `pnpm --filter @geokontrol/api test` -- expected: tests integración, concurrencia (`scrypt` + último admin `FOR UPDATE`), guarda migraciones y aislamiento OSRM en verde.
- `pnpm --filter @geokontrol/web build` -- expected: build Vite + Tailwind v4 limpio.
- `docker compose -f infra/docker-compose.yml config` -- expected: `osrm` sin `ports:` expuestos; `dbmate up/down/up` y `seed-admin` x2 verificados.

**Manual checks (if no CLI):**
- Verificar `/login`, `/cambiar-clave`, `/admin/cuentas`, `/admin/empresa` y `/mostrador` (Cartografía Táctica Día/Noche, sidebar `205px`, grid `42%/58%`, logout).
