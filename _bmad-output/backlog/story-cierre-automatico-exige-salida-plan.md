---
title: 'El cierre automático exige haber salido del corralón'
type: bugfix
ticket: story-cierre-automatico-exige-salida
created: '2026-12-13'
status: built
baseline_revision: '12c65150b248e6dc88bf3666d44e046dd887c656'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml'
  - 'packages/telemetry/src/geofences.ts'
  - 'apps/worker/src/daily.ts'
  - 'packages/telemetry/src/closing.ts'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, INV-4, INV-5, INV-6

**Problem:** `runPendingCloseCheck` cierra con la sola `entrada` al corralón, mientras `evaluateReturnGate` exige una `salida` posterior a `started_at`. Un viaje que arranca a mano con el camión todavía en el patio se cierra solo, abre `envios_abiertos` y guarda el veredicto de una salida que nunca ocurrió.

**Approach:** extraer a `@geokontrol/telemetry` un predicado único —existe `salida` del corralón de la unidad con `origin_time` inclusivo entre `started_at` y el hecho que se juzga (el punto en la compuerta, la entrada en la recuperación)— y consumirlo desde los dos caminos. Sin salida, la recuperación no cierra y `viaje_sin_cerrar` queda como única salida.

## Boundaries & Constraints

**Always:** `INV-4` (el arribo es evidencia, no estado), `INV-5` (cierre trazable), `INV-6` (un punto atrasado no altera la posición viva ni abre alertas). Ambos caminos aplican el mismo predicado y la misma cota: en la recuperación el extremo superior es la `entrada` del candidato, nunca `now`.

**Never:** migración o cambio de esquema; ruta o contrato público nuevos; cambio en `TripDetail`; firma ni cuerpo de `closeTrip`; cierre manual; compuerta `planned_return_at − max(30 min, 10 %)`; ancla por `trip_id` en la compuerta (rompería la paridad con el ingestor); reabrir un viaje cerrado; cambiar cuál entrada cierra (hoy la más reciente de la compuerta: limitación conocida, fuera de este ticket); medir la estancia de `KR-3.2` desde `started_at`; tocar el fallo preexistente `supports E02-S5 trip life cycle`.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01, REQ-02 | Sin salida | Viaje `en_curso`, entrada en la compuerta, ninguna `salida` | La recuperación no cierra ni escribe veredicto; el viaje sigue `en_curso` y a las 2 h se abre `viaje_sin_cerrar` | Se registra el salto; el trabajo sigue con el siguiente viaje |
| REQ-01 | Salida posterior a la entrada | Entrada en la compuerta y `salida` con `origin_time > entrada` | No cierra: la salida ocurrió después del regreso juzgado | Se registra el salto |
| REQ-01 | Salida en la ventana | Entrada en la compuerta y `salida` con `origin_time > started_at` y `≤ entrada` | Cierra con `closed_at` de la entrada y guarda veredicto | Sin error |
| REQ-03 | Arranque por telemetría | `salida.origin_time = started_at`, entrada dentro de la compuerta | Cierra como hoy; la igualdad cuenta como salida válida | Sin error |
| REQ-02 | Salida anterior al arranque | Entrada en la compuerta y `salida` previa a `started_at` (arranque manual tardío) | No cierra; queda `viaje_sin_cerrar` | Sin error |
| REQ-04 | Inspección del diff | Cambio aplicado | Sin migración, sin ruta, sin `TripDetail`, `closeTrip` intacto | n/a |

</frozen-after-approval>

## Code Map

- `packages/telemetry/src/geofences.ts` — `evaluateReturnGate` (468-530) ya consulta la salida (480-491): `SELECT id FROM geofence_events WHERE unit_id = $1 AND geofence_kind = 'corralon' AND event = 'salida' AND origin_time >= $2 AND origin_time <= $3 LIMIT 1`. Ese SQL pasa a ser el predicado exportado. No tocar `closeGateAt` (48-62) ni `CLOSE_GATE_*`.
- `packages/telemetry/src/index.ts` — `export * from './geofences.js'`: exportar allí publica el predicado.
- `apps/worker/src/daily.ts` — `runPendingCloseCheck` (582-685): consulta de candidatos (608-634, lateral con la última entrada `≤ now`) y bucle con `closeTrip` (637-665). `PendingCloseRow` (561-565) no trae `started_at`. `DailyQueryable` es compatible con `TelemetryQueryable`.
- `packages/telemetry/src/closing.ts` — `closeTrip` (197-366) intacto; `skippedReason` no cambia.
- `apps/worker/test/closing-jobs.test.ts` — doble que enruta por prefijo del SQL aplanado (97-281) y revienta ante lo desconocido (280); `pendingClose` (49-50); el matcher del cierre pendiente es `SELECT t.id AS trip_id, t.unit_id, e.origin_time` (118).
- `apps/api/test/api.integration.test.ts` — helpers `createTrip` (8305), `addCorralonExit` (8446), `addCorralonEntry` (8457), `verdictOf` (8492), `tripRow` (8512); caso 9143-9181 afirma contadores globales (`candidates`/`closed`).
- `packages/telemetry/test/geofences.test.ts` — «nunca salió del corralón» (917-939) cubre la compuerta; el doble de la salida (234-252) casa por texto y respeta los parámetros `from`/`to`: el SQL no se reescribe.

## Tasks & Acceptance

**Execution:**
- [x] `packages/telemetry/src/geofences.ts` -- exportar `hasCorralonExit(client, { unitId, startedAt, notAfter })` con el SQL y la ventana inclusiva de la compuerta, y usarlo desde `evaluateReturnGate` con `notAfter = point.originTime` -- un solo predicado.
- [x] `apps/worker/src/daily.ts` -- seleccionar `t.started_at` y tiparlo en `PendingCloseRow`; dentro del `try` de cada candidato, consultar `hasCorralonExit(client, { unitId, startedAt, notAfter: new Date(row.origin_time) })`; si no hay salida, `skippedTrips += 1`, evento `telemetry_pending_close_skipped` con `reason: 'no_exit'` y `continue`; actualizar los comentarios de `candidates` y `skippedTrips`.
- [x] `apps/worker/test/closing-jobs.test.ts` -- ajustar el matcher al `started_at`, guardar en el doble los parámetros del predicado y filtrar de verdad por `[startedAt, notAfter]`; `pendingClose` gana `startedAt`; casos «con salida cierra» (afirmando los tres parámetros), «sin salida no cierra» y «salida anterior al arranque no cierra».
- [x] `apps/api/test/api.integration.test.ts` -- tras el caso 9181, añadir: (a) entrada en la compuerta, sin salida y `planned_return_at = now − 3 h` → la recuperación no cierra, `verdictOf` es `null`, el viaje sigue `en_curso` y `runUnclosedTripCheck` abre `viaje_sin_cerrar`; (b) salida `started_at + 1 min` → cierra con `closed_at` de la entrada y veredicto, y una segunda corrida no reescribe nada; (c) dos viajes: salida igual a `started_at` cierra y salida anterior a `started_at` no cierra. Afirmar por `trip_id` y por log, nunca por contadores globales; reforzar 9143 con `closed_at` y veredicto.
- [x] Verificar con los comandos de `## Verification`.

**Acceptance Criteria:**
- REQ-01: WHEN cualquiera de los dos caminos evalúa el regreso, the system shall aplicar el mismo predicado exportado, que exige una `salida` del corralón con `origin_time` entre `started_at` y el hecho juzgado, con ambos extremos incluidos.
- REQ-02: IF no existe esa `salida`, THEN la recuperación horaria shall no cerrar el viaje ni escribir veredicto, y `viaje_sin_cerrar` shall seguir siendo la única salida.
- REQ-03: WHEN el viaje arrancó por la salida del corralón, the system shall aceptar la `salida` cuya hora coincide con `started_at` y cerrar como hoy dentro de la compuerta.
- REQ-04: The system shall not cambiar el esquema, el contrato público, el camino de escritura de la telemetría, la firma de `closeTrip` ni reabrir un viaje cerrado.

## Implementation Notes

- (2026-12-13, pase posterior a `built`) La revisión `bmad-review` señaló consecuencias reales y se corrigieron: el bucle ahora salta el viaje sin salida y sigue con el siguiente (hay caso de dos candidatos en el doble), el predicado tiene prueba directa que fija SQL, parámetros, tipo/evento, ventana inclusiva y ancla en unidad, el log del salto lleva `unitId`, y la limpieza de la suite cierra por `closeTrip` manual en vez de SQL crudo.
- (2026-12-13, pase del parche del dueño) La spec del ticket cambió y el código se alineó: el borde inferior del predicado es `started_at − 1 s` (`CORRALON_EXIT_TOLERANCE_MS`), `hasCorralonExit` devuelve la `salida` usada (`id` y `origin_time`) y el cierre la registra en `telemetry_pending_close_closed` con `tripId`, `unitId`, `closedAt` y la hora de la salida. La recuperación ya no decide con el `status` del snapshot: relee `status` y `started_at` con `FOR UPDATE` dentro de la transacción del cierre, deja a `closeTrip` el motivo real cuando el viaje ya no está `en_curso` y salta con `reason: 'no_exit'` cuando sigue en curso sin salida. `skippedNoExit` separa ese motivo de los demás saltos, en el resultado y en `telemetry_pending_close_finished`. La carrera del arranque tiene caso en el doble (candidato `asignado`, relectura `en_curso`) y los bordes tienen prueba: 500 ms antes se acepta, 15 minutos antes no.

## Plan Change Log

- Pase posterior a `built` desde `bmad-review`: se añadieron las verificaciones que la revisión marcó como brechas (dos candidatos con el salto primero, prueba directa del predicado y ancla en unidad) y se cambió la limpieza de pruebas a `closeTrip`. KEEP: el SQL del predicado, su ventana inclusiva, `notAfter = entrada` y `closeTrip` intacto.
- Pase del parche del dueño (2026-12-13): borde inferior con un segundo de tolerancia, evidencia de la salida en el cierre, relectura bloqueada del estado y contador `skippedNoExit`. KEEP: el predicado compartido, `notAfter = hecho juzgado`, la compuerta y `closeTrip` sin cambios; el arranque manual tardío sigue fuera y el ancla sigue en la unidad.

## Review Triage Log

- Ronda 1 (revisión de plan, 2026-12-13): aceptados — `notAfter` es la entrada y su prueba; mecánica del doble (matcher, parámetros, `started_at`); aislamiento de la base compartida y orden de casos; `cierre_sugerido` no se afirma en la recuperación (ya cubierto en `geofences.test.ts:917`); justificación del ancla en unidad corregida. Rechazados por alcance — ancla por `trip_id` (rompe la paridad con la compuerta), elección de la primera entrada ≥ compuerta (cambia `closed_at` más allá del ticket), prueba de empate de timestamps (inalcanzable con la ingesta).
- Ronda 2 (lente quick sobre el diff):
  - `packages/telemetry/src/geofences.ts:527-531` — la compuerta pasa `notAfter = point.originTime` pero ninguna prueba lo fija; las pruebas existentes usan una salida siempre dentro de la ventana (`geofences.test.ts:745,779,800,867`) y el único caso negativo no tiene salida, así que un cambio a `now` o un intercambio de cotas seguiría verde. **low · patch**: añadir el caso con salida posterior al punto.
  - `apps/worker/src/daily.ts:561-566` — el comentario de `skippedTrips` incluye «una entrada anterior al arranque», que la consulta de candidatos ya descarta con `e.origin_time >= t.started_at` (`daily.ts:626`); el motivo no puede aparecer por este trabajo. **low · patch**: corregir el comentario.
  - `_bmad-output/.../contract.yaml:372-377` y la AC de E05-REQ-51 siguen describiendo el cierre automático sin la salida. **low · defer**: deriva preexistente (la compuerta exige salida desde la 5.3), el contrato público no se toca por `REQ-04` y su reconciliación es del ticket hermano `story-reconciliar-contrato-del-seguimiento.md`.
  - `apps/api/test/api.integration.test.ts` — los casos nuevos dejan CIE-25 y CIE-28 `en_curso` como candidatos perpetuos, y el caso 9143 afirma contadores globales; hoy verde solo por el orden de declaración. **low · patch**: cerrar esos viajes al final de cada caso, como limpieza.

## Design Notes

El predicado es una función y no un fragmento SQL compartido: el trabajador ya abre una transacción por candidato y la flota abierta es pequeña, así que un `SELECT` extra por candidato no pesa, y una función con nombre se lee y se prueba mejor que un `EXISTS` interpolado con parámetros distintos en cada consulta.

La ventana es inclusiva en ambos extremos: `origin_time = started_at` es el arranque por telemetría (`REQ-03`, misma `Date` exacta porque `startTripByUnit` copia la hora de la salida) y `origin_time = entrada` es la entrada que completa la permanencia. El borde inferior admite un segundo (`started_at − 1 s`) por el desfase de reloj entre localizador y consola; una salida 15 minutos antes sigue siendo del viaje anterior. El ancla es la **unidad**, igual que la compuerta: es la paridad que pide `REQ-01`. Consecuencia conocida y preexistente: una `started_at` retroactiva a mano puede aceptar la salida del viaje anterior de esa unidad.

Sin salida, la recuperación cuenta el viaje en `skippedNoExit` y lo registra en el log con `reason: 'no_exit'`; no escribe estado ni veredicto. Los demás saltos (`not_in_progress`, `already_closed`) van a `skippedTrips`, y el evento de cierre enlaza la `salida` usada para `INV-5`. La única salida operativa sigue siendo `viaje_sin_cerrar` (o el cierre manual). El viaje se queda como candidato en cada corrida: es esperado y el log por viaje lo dice. Sin `planned_return_at` ninguno de los dos caminos cierra automáticamente.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: sin errores.
- `pnpm build` -- expected: build completo; deja `core` y `telemetry` frescos antes de las suites.
- `pnpm --filter @geokontrol/telemetry test` -- expected: verde, incluido «no cierra ni sugiere si la unidad nunca salió del corralón».
- `pnpm --filter @geokontrol/worker test` -- expected: verde con los casos nuevos; su `pretest` compila `core` y `telemetry`, no invocar `vitest` contra un `dist` viejo.
- `docker run -d --rm --name gktest-pg -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine` y `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` -- expected: verde salvo el fallo preexistente `supports E02-S5 trip life cycle` antes de ~12:20 local; la suite rehace migraciones y destruye esa base.
