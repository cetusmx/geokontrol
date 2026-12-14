---
type: story
title: "Una sola validación de sesión y una sola guarda en el plugin"
refined: true
hitl: false
risk: medium
okrs: []
invariants: [INV-15]
context:
  - "apps/api/src/auth/session.ts"
  - "apps/api/src/auth/plugin.ts"
  - "apps/api/src/telemetry/routes.ts"
after: []
---

# Una sola validación de sesión y una sola guarda en el plugin

## Description

La épica de seguimiento añadió `peekSession` y un cuarto modo de autenticación, y con él una segunda copia de la validación de sesión y de la guarda de roles y contraseña obligatoria. Hoy hay dos verdades sobre la misma cookie: un cambio de regla en una rama no toca la otra.

## Requirements

- **REQ-01 — Predicado único:** WHEN se valida una sesión, los dos caminos shall compartir el mismo predicado —no revocada, usuario activo, `expires_at` y `max_expires_at` vigentes— y el mismo mapeo a `AuthUser`.
- **REQ-02 — Motivo del cierre:** WHEN `peekSession` rechaza una sesión, shall seguir distinguiendo `revoked`, `expired` y `password_required`.
- **REQ-03 — Guarda una sola vez:** WHEN el plugin evalúa `must_change_password` y `roles`, shall hacerlo en un solo lugar para las dos ramas.
- **REQ-04 — Sin deslizamiento en el flujo:** WHEN una ruta usa la lectura que se sondea, shall no actualizar `expires_at` ni reescribir la cookie.
- **REQ-05 — Sin cambio observable:** la corrección shall no cambiar el comportamiento externo de ninguna ruta, y las suites de autenticación, flujo y despacho shall pasar sin cambios en sus aserciones.

## Invariants & Boundaries

- Binding invariants: `INV-15` (aislamiento por empresa; ninguna consulta cruza instalaciones).
- Must not change: el contrato del plugin (`auth: 'public' | 'session' | 'internal' | 'session_peek'`), el nombre de la cookie ni la política de 12 h deslizantes con tope de 7 días.
- Must not change: el comportamiento de reseteo de contraseña y la revocación inmediata por baja, cambio de rol o reseteo.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02 | Sesión vencida por `max_expires_at` consultada por los dos caminos | Ambas la rechazan; la lectura que se sondea informa `expired` | Test unitario |
| REQ-01, REQ-02 | Sesión revocada y usuario desactivado | Ambas rechazan; motivos `revoked` en ambos caminos | Test unitario |
| REQ-03 | Ruta con `roles` y usuario de otro rol | `403 FORBIDDEN` en las dos ramas | Test API |
| REQ-03 | Usuario con `must_change_password` | `PASSWORD_CHANGE_REQUIRED` en las dos ramas | Test API |
| REQ-04 | Flujo SSE abierto 10 minutos | La sesión no se extiende; `expires_at` no cambia | Test del flujo |
| REQ-05 | Suites completas | Mismos resultados que antes del cambio | `pnpm -r test` |

Verify: una regla de sesión se cambia en un solo lugar y las dos lecturas la obedecen; el flujo sigue sin extender la sesión y todo lo demás responde igual.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo-retrospective.md`, H-15 y H-16, acción 4
- code — `apps/api/src/auth/session.ts`, `peekSession` y `authenticateAndSlideSession`
- code — `apps/api/src/auth/plugin.ts`, las dos ramas de guarda
- decision — `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md#ad-33`

## Notes

- Origen: retrospectiva de E05, duplicación medida (14 líneas idénticas en el plugin y ~45 equivalentes en `session.ts`).
- Toca autenticación: el arreglo debe mantener las aserciones actuales sin reescribirlas, y su prueba fuerte es una regla que solo existe en un sitio.
- Es el cuarto ticket de la tanda: después de las correcciones funcionales y antes del refactor grande.

- Decision: 2026-12-14 — cerrado en `done` sobre `ad87fbb`. Verificación propia: API 296/297 (único rojo el de reloj de E02, 11:21), core 23/23, `pnpm -r typecheck` limpio. `evaluateSession` compartido por los dos caminos, el deslizamiento con `FOR UPDATE OF s` dentro de transacción y una sola guarda de roles y contraseña en el plugin; las aserciones existentes no se reescribieron.
