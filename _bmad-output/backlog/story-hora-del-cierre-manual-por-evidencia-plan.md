---
title: 'El cierre manual sin hora usa la hora del regreso'
type: feature
ticket: 'story-hora-del-cierre-manual-por-evidencia'
created: '2026-12-14'
status: built
baseline_revision: '398dcdea986e65c4e60ee4156d480b6edc28747c'
route: oneshot
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - packages/telemetry/src/closing.ts
  - packages/telemetry/src/verdict.ts
  - apps/api/src/dispatch/trips.ts
  - apps/api/src/dispatch/trip-routes.ts
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, INV-5, INV-18, OKR-1

**Problem:** El cierre manual sin `closedAt` fecha el viaje con el reloj del clic; un viaje que volvió al corralón horas antes queda juzgado distinto que si lo hubiera cerrado el sistema.

**Approach:** En `closeTrip`, solo para cierre manual y solo si `closedAt` viene ausente, resolver la hora desde la última `entrada` al corralón de la unidad con `origin_time > started_at` y `origin_time <= now`, o `now` si no hay ninguna. La hora explícita, el cierre automático y el resto del cierre no cambian.

## Boundaries & Constraints

**Always:** INV-5 (cierre trazable con autor, hora y evidencia); INV-18 (la hora elegida nunca es anterior a `started_at` ni futura); un cierre manual sin hora y sin entrada posterior al arranque usa `now()`.

**Never:** No tocar el cierre automático, la compuerta del regreso, `hasCorralonExit`, la fórmula del veredicto, el esquema, el contrato de la ruta ni la marca de tiempo del evento `trip_closed`.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01 | HAPPY_PATH | Cierre manual sin hora con `entrada` al corralón a las T | `closed_at` = T | No error expected |
| REQ-01 | NO_RETURN | Viaje sin `entrada` posterior a `started_at` | `closed_at` = hora del cierre | No error expected |
| REQ-01 | MULTIPLE_ENTRIES | Dos entradas posteriores a la salida | Se usa la última | No error expected |
| REQ-02 | EXPLICIT_WINS | `closedAt` explícito distinto de la entrada | Se respeta el explícito | No error expected |
| REQ-02 | INVALID_EXPLICIT | `closedAt` anterior a `started_at` o futuro | Rechazo | `400 VALIDATION_ERROR` con `fields.closedAt` |
| REQ-03 | SAME_VERDICT | Mismo escenario cerrado por automático y manual sin hora | Mismo `closed_at` y mismo veredicto | No error expected |
| REQ-04 | CONTRACT | Cuerpo, respuesta y bitácora | Sin cambios; `trip_closed` conserva autor, motivo y hora del acto | No error expected |

</frozen-after-approval>

## Code Map

- `packages/telemetry/src/closing.ts` — `closeTrip` ya bloquea la fila del viaje y tiene `unit_id`, `started_at` y `now`; ahí se resuelve la hora por defecto antes de validar `INV-18`. `dispatch_events` se inserta sin `created_at`, así que conserva la hora del acto.
- `apps/api/src/dispatch/trips.ts` — `closeTripManually` ya delega en `closeTrip`; no se toca el escritor.
- `apps/api/test/support/telemetry.ts` — `addCorralonEntry`/`addCorralonExit` insertan la evidencia; reutilizar.
- `apps/api/test/integration/e05-jornada-cierre.test.ts` — suite PostgreSQL de cierre; añadir los casos REQ-01..03 y conservar E05-REQ-48..53.
- `packages/telemetry/test/closing.test.ts` — doble de `closeTrip`; atender la nueva consulta y cubrir el valor por defecto.
- `apps/api/test/dispatch-trips.test.ts` — doble de `Pool`; atender la nueva consulta de `geofence_events`.

## Tasks & Acceptance

**Execution:**
- [x] `packages/telemetry/src/closing.ts` — resolver `closed_at` manual sin `closedAt` con la última `entrada` al corralón de la unidad en `(started_at, now]`, o `now`.
- [x] `packages/telemetry/test/closing.test.ts` — extender el doble y cubrir entrada más reciente y ausencia de entrada.
- [x] `apps/api/test/dispatch-trips.test.ts` — devolver vacío para la consulta nueva del doble.
- [x] `apps/api/test/integration/e05-jornada-cierre.test.ts` — añadir las pruebas de integración de REQ-01..03/REQ-02.

**Acceptance Criteria:**
- REQ-01: WHEN el cierre manual no recibe `closedAt`, the system shall usar la última `entrada` al corralón de la unidad posterior a `started_at` y no posterior a `now`, o `now` si no existe.
- REQ-02: WHEN el cierre manual recibe `closedAt`, the system shall respetarlo con las validaciones actuales.
- REQ-03: WHEN el mismo escenario se cierra automático o manual sin hora tras un regreso evidenciado, the system shall guardar el mismo `closed_at` y veredicto.
- REQ-04: WHEN se cierra manualmente, the system shall conservar cuerpo, respuesta, autor, motivo y la marca de tiempo del acto en `dispatch_events`.

## Implementation Notes

Ruta oneshot: el cambio de producción es una consulta acotada y una rama de sustitución del valor por defecto dentro de `closeTrip`; las pruebas concentran el volumen del diff.

- `closeTrip` resuelve la hora con `loadLatestCorralonReturn` dentro de la transacción y con la fila del viaje ya bloqueada; el cierre automático y el `closedAt` explícito no consultan la evidencia.
- El evento `trip_closed` se sigue insertando sin `created_at` explícito, así que su marca de tiempo es la del acto; el `payload.closedAt` refleja la hora de cierre efectiva.
- Se ajustaron comentarios de contrato y pantalla que todavía describían el reloj del backend como hora por defecto, y se limpió el viaje del caso negativo con `closeForCleanup` para no dejar candidatos en la base compartida.

## Review Triage Log

- `false` — `loadLatestCorralonReturn` sin salida ni `hasCorralonExit`: REQ-01 y la instrucción de la historia fijan la regla exacta (última `entrada` de la unidad con `origin_time > started_at` y `<= now`), y la historia prohíbe cambiar la compuerta del regreso o `hasCorralonExit`.
- `low` — patch: comentarios obsoletos sobre la hora por defecto en `packages/core/src/schemas.ts`, `apps/api/src/dispatch/trips.ts`, `apps/web/src/lib/api.ts` y `apps/web/src/pages/dispatch/TripsPanel.tsx` actualizados a la regla nueva.
- `medium` — patch: el caso negativo de integración dejaba el viaje `en_curso` como candidato permanente; se cierra con `closeForCleanup` tras verificar los rechazos.
- `low` — patch: en el cierre del plan se marcaron las tareas y se cambió el estado a `built`.

## Verification

**Commands:**
- `pnpm -r typecheck` — expected: SUCCESS
- `pnpm build` — expected: SUCCESS
- `pnpm --filter @geokontrol/telemetry test` — expected: SUCCESS
- `pnpm --filter @geokontrol/worker test` — expected: SUCCESS
- `pnpm --filter @geokontrol/api test` con `TEST_DATABASE_URL` apuntando a una base desechable — expected: SUCCESS (297 o más casos, medir hora)
