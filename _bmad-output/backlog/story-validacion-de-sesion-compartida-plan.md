---
title: 'Una sola validación de sesión y una sola guarda en el plugin'
type: refactor
ticket: story-validacion-de-sesion-compartida
created: '2026-12-14'
status: built
baseline_revision: '2ce7409b8285a12e54f2d2be65a880b91e9b2f70'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - 'apps/api/src/auth/session.ts'
  - 'apps/api/src/auth/plugin.ts'
  - 'apps/api/src/telemetry/routes.ts'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, INV-15

**Problem:** `peekSession` y `authenticateAndSlideSession` validan la misma cookie con dos copias de la unión, revocación, usuario activo, expiraciones y mapeo a `AuthUser`; el plugin repite además la guarda de `mustChangePassword` y `roles` en las ramas `session_peek` y `session`. Un cambio de regla en una rama deja la otra atrás.

**Approach:** Cargar la fila de sesión con una sola consulta y decidir con un solo `evaluateSession(row, now)`; el camino con deslizamiento conserva su `UPDATE` en SQL para calcular la nueva expiración con `LEAST` y solo lo ejecuta tras la validación. El plugin unifica la guarda de contraseña obligatoria y roles después de resolver la sesión por cualquiera de las dos ramas.

## Boundaries & Constraints

**Always:** `INV-15` (aislamiento por empresa; ninguna consulta cruza instalaciones). El flujo SSE no extiende la sesión ni reescribe la cookie (`AD-14`, `AD-33`). Se conservan la cookie `gk_session`, la política de 12 h deslizantes con tope de 7 días, el reseteo de contraseña y la revocación inmediata.

**Never:** cambiar el contrato `auth: 'public' | 'session' | 'internal' | 'session_peek'`, el nombre de la cookie, las rutas, los códigos de error ni el comportamiento observable. No mover el cálculo de la nueva expiración a JavaScript ni duplicar el predicado de sesión en SQL.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01, REQ-02 | `max_expires_at` vencido | Fila con `max_expires_at <= now` por los dos caminos | Ambas rechazan; `peekSession` informa `expired` | Rechazo sin deslizar ni escribir cookie |
| REQ-01, REQ-02 | Sesión revocada | `revoked_at` no nulo | Ambas rechazan; `peekSession` informa `revoked` | Rechazo sin `UPDATE` de deslizamiento |
| REQ-01, REQ-02 | Usuario desactivado | `user_status != 'active'` | Ambas rechazan; `peekSession` informa `revoked` | Rechazo sin `UPDATE` de deslizamiento |
| REQ-03 | Rol no autorizado | Usuario `vendedor` en ruta con `roles` | `403 FORBIDDEN` en `session` y en `session_peek` | Misma guarda para ambas ramas |
| REQ-03 | Contraseña obligatoria pendiente | `must_change_password = true` | `403 PASSWORD_CHANGE_REQUIRED` en `session` y en `session_peek` | `allowMustChangePassword` sigue eximiendo |
| REQ-04 | Flujo SSE abierto | Revalidaciones periódicas con la sesión vigente | `expires_at` no cambia y no hay `UPDATE` de deslizamiento | La cookie no se reescribe |
| REQ-05 | Suites existentes | Autenticación, flujo y despacho | Mismas aserciones y resultados externos | Sin cambio observable |

</frozen-after-approval>

## Code Map

- `apps/api/src/auth/session.ts:73-226` — `SessionPeekRow`/`SessionLookupRow`, `peekSession` y `authenticateAndSlideSession`; unificar en una consulta de fila completa, `evaluateSession` y un `UPDATE` SQL separado solo para la rama con deslizamiento.
- `apps/api/src/auth/plugin.ts:75-133` — dos ramas con catorce líneas duplicadas de guarda; resolver la sesión por rama y ejecutar una sola vez `mustChangePassword` y `roles`.
- `apps/api/src/telemetry/routes.ts:342-364` — revalidación del flujo: sigue usando `peekSession` y su guarda de `password_required`/rol; no se toca el flujo.
- Dobles de `Pool` que traducen la consulta de sesión: `routes.test.ts`, `dispatch.test.ts`, `dispatch-trips.test.ts`, `orders.test.ts`, `admin-catalogs.test.ts`, `tracking-settings.test.ts`, `telemetry-alerts.test.ts`, `telemetry-journey.test.ts`; actualizar solo el manejo de la consulta de sesión y el `UPDATE` separado, sin tocar aserciones.
- `apps/api/test/telemetry-stream.test.ts` — doble del flujo que ya devuelve la fila completa y casos de motivos de cierre; añadir observación de que la revalidación no actualiza la sesión.
- `apps/api/test/api.integration.test.ts:357-382`, `:6757-6806`, `:6919-6924` — aserciones existentes de deslizamiento con tope y de no deslizamiento en lecturas/flujo; conservar intactas.

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/src/auth/session.ts` — extraer la fila de sesión completa, `evaluateSession(row, now)` con el predicado único y el mapeo a `AuthUser`; `peekSession` y `authenticateAndSlideSession` lo consumen; el deslizamiento bloquea la fila (`FOR UPDATE OF s`) dentro de una transacción y hace su `UPDATE` en SQL solo si la evaluación devuelve sesión.
- [x] `apps/api/src/auth/plugin.ts` — resolver la sesión y la cookie por rama y aplicar una sola guarda de `mustChangePassword` y `roles` para ambas.
- [x] Dobles de sesión de las suites de API — enseñarles la consulta de fila única y el `UPDATE` separado de `last_activity_at`/`expires_at`, conservando sus aserciones; el doble de despacho no cuenta el `UPDATE sessions` del plugin como escritura del viaje para `failCommitWith`.
- [x] `apps/api/test/auth-session.test.ts` — casos de `evaluateSession`, paridad de rechazo/ aceptación de los dos caminos ante `max_expires_at` vencido, revocación y usuario inactivo, y guarda de rol/contraseña obligatoria igual en `session` y `session_peek`.
- [x] `apps/api/test/telemetry-stream.test.ts` — caso de revalidaciones del flujo sin `UPDATE` de sesión ni cambio de `expires_at`.
- [x] Verificar con los comandos de `## Verification` y reportar la hora local.

**Acceptance Criteria:**
- REQ-01: WHEN se valida una sesión por cualquiera de los dos caminos, the system shall aplicar el mismo predicado de fila y el mismo mapeo a `AuthUser`.
- REQ-02: WHEN `peekSession` rechaza una sesión, the system shall devolver `revoked` o `expired`; la guarda shall seguir produciendo `password_required`.
- REQ-03: WHEN el plugin evalúa `must_change_password` y `roles`, the system shall hacerlo una sola vez para `session` y `session_peek`.
- REQ-04: WHEN una ruta `session_peek` o el flujo SSE valida la sesión, the system shall no actualizar `expires_at` ni reescribir la cookie.
- REQ-05: WHEN corren las suites de autenticación, flujo y despacho, the system shall conservar las aserciones y los resultados externos sin cambios.

## Implementation Notes

- **Sesión única:** `loadSessionRow` hace la única unión `sessions`/`users`; `evaluateSession(row, now)` decide `revoked` (revocación o usuario no activo) o `expired` (`expires_at` o `max_expires_at` no posteriores a `now`) y mapea `AuthUser`. `peekSession` la usa sin escribir; `authenticateAndSlideSession` la usa dentro de `withTransaction` con `SELECT ... FOR UPDATE OF s` y, solo si acepta, ejecuta el `UPDATE ... LEAST(now() + 12 h, max_expires_at)` en SQL que devuelve la nueva expiración.
- **Guarda única del plugin:** `session` y `session_peek` resuelven primero una `AuthenticatedSession`; después comparten `request.authUser/sessionId/sessionToken`, el `403 PASSWORD_CHANGE_REQUIRED` y el `403 FORBIDDEN`. Solo la rama `session` llama a `setSessionCookie`; las dos limpian la cookie en el `401`.
- **Dobles de sesión:** las ocho suites que interceptaban `WITH valid_session AS` ahora responden la consulta única y el `UPDATE` de deslizamiento; en `dispatch-trips.test.ts`, `failCommitWith` ignora el `UPDATE sessions` del plugin porque pertenece a la transacción de autenticación, no a la del viaje. No se reescribieron aserciones existentes.
- **Pruebas nuevas:** `apps/api/test/auth-session.test.ts` cubre `evaluateSession`, paridad de los dos caminos ante `max_expires_at` vencido, revocación y usuario inactivo (sin `UPDATE` en rechazo), y paridad de guardas de rol/contraseña/allow-change/cookie/401. `telemetry-stream.test.ts` añade el caso de revalidaciones periódicas sin `UPDATE` de sesión ni cambio de `expires_at`.
- **Verificación final (2026-12-14, 11:12–11:13 hora local):** `pnpm -r typecheck` sin errores; `pnpm build` completo; `pnpm --filter @geokontrol/api test` con PostgreSQL 18 desechable en `55432`: 296 de 297 pruebas verdes, con el único fallo conocido por reloj `supports E02-S5 trip life cycle` antes de ~12:20 locales. La corrida dirigida `auth-session.test.ts` + `telemetry-stream.test.ts` pasa 35/35 y el caso `STOP_SEQUENCE_CONFLICT` de `dispatch-trips.test.ts` pasa tras el ajuste del doble.

## Plan Change Log

## Review Triage Log

- Ronda 1 (lente quick, 2026-12-14). 2 hallazgos: 1 medium, 1 low.
- `apps/api/src/auth/session.ts:186-205` — **medium · patch** — verificado: separar `SELECT`/`evaluateSession` del `UPDATE` por `id` abría una carrera en la que una revocación o desactivación concurrente podía quedar aceptada y extender una sesión ya inválida. Corregido con `withTransaction`, `SELECT ... FOR UPDATE OF s` y el mismo `evaluateSession`; el `UPDATE` sigue en SQL y no duplica el predicado. El doble de `dispatch-trips.test.ts` ignora el `UPDATE sessions` del plugin en `failCommitWith`.
- Plan de la historia (casillas de ejecución y notas vacías) — **low · patch** — verificado: se marcaron las tareas y se registraron las notas de implementación y la verificación con hora local.

## Design Notes

- **Un solo predicado:** `evaluateSession(row, now)` recibe la fila ya unida de `sessions` y `users`; primero distingue `revoked` (`revoked_at` no nulo o usuario no activo) y después `expired` (`expires_at` o `max_expires_at` no posteriores a `now`). Devuelve el `AuthenticatedSession` con `AuthUser` ya mapeado.
- **Deslizamiento en SQL:** solo tras una evaluación válida se ejecuta `UPDATE sessions SET last_activity_at = now(), expires_at = LEAST(now() + $2 horas, max_expires_at) WHERE id = $1 RETURNING expires_at`; la fórmula de 12 h y el tope de 7 días siguen viviendo en SQL. Un rechazo no escribe la fila ni la cookie.
- **Guarda única del plugin:** ambas ramas resuelven una `AuthenticatedSession` y luego comparten la asignación a `request` y los dos `403`; la rama `session_peek` no llama a `setSessionCookie`.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: sin errores.
- `pnpm build` -- expected: completo.
- `docker run -d --rm --name gktest-pg -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine` y `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` -- expected: verde salvo el rojo conocido de E02 por reloj si ocurre antes de ~12:20 locales; reportar la hora.
