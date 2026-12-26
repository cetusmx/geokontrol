---
title: 'Reconciliar UX y PRD de E03 con el contrato vigente'
type: chore
ticket: 'story-reconciliar-ux-y-prd-de-e03'
created: '2026-12-26'
status: built
baseline_revision: 'cc74485dffc505d160bd9858ee00087be0ccf845'
route: oneshot
route_source: auto
risk: low
review: quick
review_source: pinned
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml'
  - '_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/prd-epic-entrega-firmada/prd-epic-entrega-firmada.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/ux-epic-entrega-firmada.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/EXPERIENCE.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/mockups/entrega-movil.html'
  - '_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/mockups/telefonos-web.html'
  - '_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/mockups/entrega-web.html'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06

**Problem:** La UX v1.1.0 de E03 conserva el ejemplo de código `GK-7F3K-92` y la frase «varios pedidos del viaje» que contradicen el contrato v1.1.0, y el PRD de épica v1.0.1 mantiene un `E03-REQ-87` literal que pide campos de recepción que mostrador guarda nulos por decisión del dueño.

**Approach:** Pasada documental exclusiva de E03: sustituir todos los ejemplos de código por `GK-XXXX-XXXX`, explicitar la foto compartida de la misma captura `POST /api/v1/deliveries/counter` con rechazo `DELIVERY_PHOTO_ALREADY_USED`, redactar `E03-REQ-87` conforme a la pantalla de mostrador con la leyenda «No capturado por separado · ver documento firmado» y conservar cobertura 104/104 y trace limpio sin tocar código, contratos, migraciones, historias ni PRD padre.

</frozen-after-approval>

## Tasks & Acceptance

**Execution:**
- [ ] `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/EXPERIENCE.md` -- reemplazar ejemplos de código por `GK-XXXX-XXXX` y la regla de foto compartida por la de la misma captura con `DELIVERY_PHOTO_ALREADY_USED` -- REQ-01, REQ-02, REQ-04.
- [ ] `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/ux-epic-entrega-firmada.md` -- actualizar ejemplos de código y la regla de foto compartida en decisiones y recorrido `E03-UJ-2` -- REQ-01, REQ-02, REQ-04.
- [ ] `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/mockups/entrega-movil.html` -- sustituir los códigos de ejemplo por `GK-XXXX-XXXX` -- REQ-01.
- [ ] `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/mockups/telefonos-web.html` -- sustituir los códigos de ejemplo por `GK-XXXX-XXXX` -- REQ-01.
- [ ] `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/mockups/entrega-web.html` -- actualizar la regla de foto compartida de mostrador -- REQ-02, REQ-04.
- [ ] `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/prd-epic-entrega-firmada/prd-epic-entrega-firmada.md` -- redactar `E03-REQ-87` y su nota de revisión conforme a mostrador -- REQ-03, REQ-04.

**Acceptance Criteria:**
- REQ-01: WHEN se busca `GK-` en `EXPERIENCE.md`, `ux-epic-entrega-firmada.md` y mockups de E03, every example shall use `GK-XXXX-XXXX` and no old format remains.
- REQ-02: WHEN se revisa la UX de mostrador, the rule shall state that one photo backs several orders of the same `POST /api/v1/deliveries/counter` capture and that reuse in another capture is rejected with `DELIVERY_PHOTO_ALREADY_USED`.
- REQ-03: WHEN se revisa `E03-REQ-87` en el PRD de épica, the requirement shall match the accepted counter screen: fields not captured separately render as null with the legend and refer to the signed document.
- REQ-04: WHEN se revisa UX, mockups y PRD, the legend shall remain «No capturado por separado · ver documento firmado».
- REQ-05: WHEN se revisa `git diff --stat`, only E03 documents and backlog closure files shall change, with no code, contracts, migrations, other stories, or parent PRD changes.
- REQ-06: WHEN se ejecuta `tickets.py trace epic-entrega-firmada`, coverage shall remain 104/104 with `clean: true`, and `spec_lint` shall report no findings in touched files.

## Implementation Notes

Ruta oneshot: reconciliación documental pequeña y mecánica (menos de 100 líneas, sin código).

- Editados `EXPERIENCE.md`, `ux-epic-entrega-firmada.md`, los tres mockups (`entrega-movil.html`, `telefonos-web.html`, `entrega-web.html`), `prd-epic-entrega-firmada.md` y la línea `E03-REQ-87` del ticket de épica `epic-entrega-firmada.md`.
- `E03-REQ-87` queda como cláusula EARS de 25 palabras, cubre los campos de recepción en campo y el estado nulo de recepción de mostrador con la leyenda y la remisión al documento firmado; la nota de revisión se actualizó al 2026-12-26. No se tocaron código, contratos, migraciones, historias ni PRD padre.
- Revisión quick: 4 hallazgos parchados (frase de foto compartida en `ux-epic` estados/GAP, `E03-REQ-87` desfasado en el ticket de épica, precisión de la cláusula `E03-REQ-87` y códigos crudos en microcopy visible de mostrador). Los otros 2 hallazgos sobre texto normativo del PRD fuera de `E03-REQ-87` quedan fuera del alcance explícito de `REQ-03`.
- Verificación final (2026-12-26): `spec_lint` 0 hallazgos en los 3 Markdown activos; `tickets.py trace epic-entrega-firmada` con `clean: true`, 104/104 y sin colgantes; `git grep` sin `GK-7F3K-92`, `GK-0000-00` ni «varios pedidos/eventos del viaje» en UX y mockups; los tres mockups renderizan todas sus vistas en jsdom sin errores (23/15/17 vistas).

## Review Triage Log

- Revisión quick, 2026-12-26:
  - `ux-epic-entrega-firmada.md:214,340` — persistían «varios eventos del viaje» y una descripción incompleta de la foto compartida — verdict: `medium`; route: `patch`; evidence: contradicen `REQ-02` y el contrato v1.1.0; corregido a misma captura con `POST /api/v1/deliveries/counter` y `DELIVERY_PHOTO_ALREADY_USED`.
  - `epic-entrega-firmada.md:141` — `E03-REQ-87` conservaba la redacción vieja — verdict: `medium`; route: `patch`; evidence: el ticket de épica es documento de E03 y quedaba contradictorio con el PRD reconciliado; alineado con la misma cláusula.
  - `prd-epic-entrega-firmada.md:336` — la cláusula podía leerse como que canal/tipo/hora/autor quedan nulos en mostrador y abreviaba los campos — verdict: `medium`; route: `patch`; evidence: el estado nulo aplica solo a recepción; redactada como «recepción nula» con los campos y 25 palabras para pasar `spec_lint`.
  - `EXPERIENCE.md:190,422` y `entrega-web.html:647` — el endpoint y el código de error crudos estaban dentro de la nota fija visible — verdict: `medium`; route: `patch`; evidence: `ux-epic-entrega-firmada.md:258` prohíbe códigos crudos en la voz de UI; se limpió la nota visible y la regla explícita con contrato quedó en la especificación de mostrador.
  - `prd-epic-entrega-firmada.md:212` — la tabla de reglas de mostrador dice «varios eventos de la parada» — verdict: `low`; route: `reject (alcance)`; evidence: `REQ-03` pide conservar el resto del texto normativo del PRD sin cambios fuera de `E03-REQ-87`; la regla de captura quedó explícita en la UX.
  - `prd-epic-entrega-firmada.md:135` — el paso de recorrido no repite la salvedad de mostrador — verdict: `low`; route: `reject (alcance)`; evidence: `REQ-03` limita los cambios del PRD a `E03-REQ-87` y su nota; la fila de reglas 213 y la cláusula nueva cubren la consulta de mostrador.

## Verification

**Commands:**
- `git diff --stat` y `git status --porcelain` -- expected: solo documentos de E03 y plan/cierre del ticket de backlog.
- búsqueda de formatos viejos (`GK-7F3K-92|GK-0000-00`) en UX, mockups y PRD de E03 -- expected: sin resultados.
- búsqueda de `varios pedidos del viaje` en documentos de E03 -- expected: sin resultados.
- búsqueda de `DELIVERY_PHOTO_ALREADY_USED`, `POST /api/v1/deliveries/counter` y `No capturado por separado · ver documento firmado` en UX, mockups y PRD -- expected: presentes y coherentes.
- `uv run "_bmad/method/scripts/spec_lint.py" <archivos Markdown tocados>` -- expected: sin hallazgos.
- `uv run "_bmad/method/scripts/tickets.py" --project-root "." trace epic-entrega-firmada` -- expected: `clean: true`, `104/104` requisitos cubiertos.
- render de los tres mockups en jsdom recorriendo todas sus vistas -- expected: sin errores de script y `root` poblado.
