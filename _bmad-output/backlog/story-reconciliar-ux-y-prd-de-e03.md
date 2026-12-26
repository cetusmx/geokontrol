---
type: story
title: "Reconciliar UX y PRD de E03 con el contrato vigente"
refined: true
hitl: false
risk: low
okrs: []
invariants: []
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/prd-epic-entrega-firmada/prd-epic-entrega-firmada.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/ux-epic-entrega-firmada.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/mockups/entrega-movil.html"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/mockups/telefonos-web.html"
after: []
---

# Reconciliar UX y PRD de E03 con el contrato vigente

## Description

Alinea los documentos de E03 con las decisiones del dueño y el contrato v1.1.0: formato de código `GK-XXXX-XXXX`, fotografía compartida por captura con rechazo en otra captura, y redacción de `E03-REQ-87` conforme a la pantalla de mostrador aceptada. Es una pasada documental sin cambios de código, contratos ni migraciones.

## Requirements

- **REQ-01 - Formato de código:** `EXPERIENCE.md` y los mockups shall mostrar el formato `GK-XXXX-XXXX` en todos los ejemplos.
- **REQ-02 - Foto por captura:** La UX shall describir la foto compartida entre pedidos de la misma captura y el rechazo en otra captura con `DELIVERY_PHOTO_ALREADY_USED`.
- **REQ-03 - Texto de E03-REQ-87:** El PRD de épica shall redactar `E03-REQ-87` conforme a la pantalla de mostrador aceptada.
- **REQ-04 - Leyenda de campos no capturados:** La UI y el PRD shall conservar la leyenda "No capturado por separado — ver documento firmado".
- **REQ-05 - Sin cambio de alcance:** La reconciliación shall ser documental y no cambiar comportamiento, código, contratos ni migraciones.
- **REQ-06 - Trazabilidad conservada:** La actualización shall conservar la cobertura 104/104 y `tickets.py trace` limpio para E03.

## Invariants & Boundaries

- Binding invariants: ninguno nuevo; se conservan las decisiones del dueño del 2026-12-25 y la interpretación aceptada de `E03-REQ-87`.
- Must not change: el PRD padre, que sincroniza John; el código, los contratos y las migraciones.
- Must not change: el formato vinculante `GK-XXXX-XXXX` ni la regla de foto compartida por la misma captura.
- Fuera de este ticket: la sincronización de deltas al PRD padre y a la iniciativa.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01 | Búsqueda de `GK-` en `EXPERIENCE.md` y mockups de E03 | Todos los ejemplos usan `GK-XXXX-XXXX` sin conservar `GK-7F3K-92` | Revisión de texto |
| REQ-02 | Textos de foto compartida en UX | La regla dice misma captura y rechazo en otra captura con `DELIVERY_PHOTO_ALREADY_USED` | Revisión de texto |
| REQ-03, REQ-04 | Revisión de `E03-REQ-87` en el PRD de épica y de la pantalla de mostrador | El requisito coincide con la leyenda de campos no capturados y no promete datos que mostrador deja nulos | Revisión de PRD + UX |
| REQ-05, REQ-06 | Diff documental y `tickets.py trace epic-entrega-firmada` | Solo cambian documentos de E03; cobertura 104/104 y `clean: true` | `git diff --stat` + `tickets.py trace` |

Verify: UX y PRD de E03 dicen lo mismo que el contrato vigente en el formato del código, la foto compartida y la consulta de mostrador, sin tocar código ni el PRD padre.

## References

- source - `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md`, acción 7 (H-03, H-04)
- decision - `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada.md`, decisiones del dueño del 2026-12-25
- contract - `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml`, credencial y foto de mostrador
- ux - `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/EXPERIENCE.md`

## Notes

- Owner: Sally/Sofía.
- Es reconciliación documental; el PRD padre lo sincroniza John en su propia pasada.
- No reescribir requisitos fuera de `E03-REQ-87` ni cambiar la cobertura.
- Decision: 2026-12-26 — cerrado en `done` sobre `ff3cde3`. Verificación de esta corrida: `spec_lint` sin hallazgos en PRD de épica, UX de épica y `EXPERIENCE.md`; `tickets.py trace epic-entrega-firmada` con `clean: true`, cobertura 104/104 y sin colgantes; `git grep` de `GK-` en UX y PRD de E03 muestra solo `GK-XXXX-XXXX` y sin `GK-7F3K-92`, `GK-0000-00` ni «varios pedidos del viaje»; los tres mockups renderizan sus 23/15/17 vistas en jsdom sin errores. `E03-REQ-87` reconciliado en el PRD de épica y en el ticket de épica conforme a mostrador con «No capturado por separado · ver documento firmado»; foto compartida de la misma captura `POST /api/v1/deliveries/counter` con rechazo `DELIVERY_PHOTO_ALREADY_USED`; sin tocar código, contratos, migraciones, historias ni PRD padre. Revisión quick y `bmad-review` posteriores: parches críticos aplicados en el PRD de épica (tabla de reglas, recorridos y `E03-REQ-87`), UX/mockup de mostrador (foto ya guardada y recuperación de `DELIVERY_PHOTO_ALREADY_USED`) y plan; historias cerradas y huecos de contrato preexistentes quedan fuera de alcance.
