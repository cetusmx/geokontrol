---
type: epic
title: "E03: Entrega firmada"
parent: initiative-geokontrol
covers: [CAP-3]
okrs: [OKR-1]
invariants: [INV-1, INV-2, INV-8, INV-14, INV-15, INV-16, INV-19]
sources:
  - "_bmad-output/initiative-geokontrol/initiative-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
companions:
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
after: []
refined: false
risk: medium
---

# E03: Entrega firmada

## Description

Lo usan el operador en campo (`apps/mobile`, React Native sin cuenta propia por AD-5), el cliente final al firmar y el supervisor en mostrador como contingencia (`UJ-1a`). Entrega la hoja de ruta del viaje con operación sin señal ni datos móviles: captura de firma digital inmutable al guardar (INV-16), nota de faltantes ligada a la firma, cola offline con identidad UUIDv7 generada en el cliente para eventos y puntos GPS de respaldo sincronizados vía el normalizador único de E05 (INV-14, AD-8), y captura de evento en mostrador con fotografía del documento marcado con su canal y evidencia (INV-8).

Guardado del PRD para esta épica: la nota de faltantes se amarra a la firma; la firma solo se corrige mientras se captura; si no hubo teléfono, el supervisor captura la entrega con foto del documento y el evento queda marcado como de mostrador; la entrega la captura el operador en campo y el supervisor solo en su ausencia.

## Outcome

Cada parada cuenta con evento de entrega inmutable y evidencia trazable (firma en campo o foto en mostrador), aun operando sin conexión móvil durante la ruta (CAP-3, OKR-1 / KR-1.2).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
|---|---|---|---|---|---|---|---|
| OKR-1 / KR-1.2 | Viajes con telemetría y eventos completos | 0 % | 70 % | 90 % | 98 % | Veredicto de continuidad al cierre, mensual | Por definir al refinar |

## Invariants

- **INV-1 — Fuente declarada:** El sistema shall registrar en cada punto de telemetría la fuente que lo produjo.
- **INV-2 — Hora por fuente:** El sistema shall fechar cada punto con la hora del localizador o, si no lo hay, con la del teléfono corregida contra el servidor.
- **INV-8 — Evidencia con canal:** El sistema shall marcar cada evento de entrega con su canal de captura y el tipo de evidencia que lo respalda.
- **INV-14 — Cola offline:** El dispositivo shall encolar puntos y eventos sin conexión y sincronizarlos al recuperarla.
- **INV-15 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de una sola empresa.
- **INV-16 — Firma inmutable:** El sistema shall permitir corregir una firma solo mientras se captura, nunca después de guardada.
- **INV-19 — Se corrige la persona, no la unidad:** IF se corrige la tripulación de un viaje, THEN el sistema shall aceptarlo solo si la unidad no cambia, con autor, hora y valores.

## Done when

- Una entrega completada en campo sin cobertura registra firma digital, nota de faltantes opcional y puntos GPS en cola offline, sincronizándose sin duplicados al recuperar conexión o wifi (INV-14, INV-16).
- Una entrega sin teléfono es capturada en mostrador por el supervisor con foto del documento y queda marcada con su canal de captura y tipo de evidencia (INV-8).
- Ningún evento de entrega guardado puede editarse ni borrarse posteriormente.

## Boundaries

- Non-goal: El operador no tiene sesión propia ni permisos por usuario en la app; la app se autentica por dispositivo y hereda el operador de la asignación (AD-5).
- Non-goal: La app no calcula ETA ni alertas de demora (INV-13) ni consulta OSRM (INV-11).
- Touch point: Teléfono del operador — captura de eventos, firma y cola offline sincronizada por HTTP contra la API y normalizador de E05.

## References

- [parent — _bmad-output/initiative-geokontrol/initiative-geokontrol.md, section Capabilities]
- [prd — _bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md, section Epic map (E03) y UJ-1a]
- [architecture — _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md, section Invariants and decisions (AD-5, AD-8) y Stack]

## Notes

- Decision: 2026-12-06 — Mantiene la captura en mostrador (`UJ-1a`) dentro de E03 y vincula E03 a E05 para usar el normalizador único de telemetría (AD-8).
- Open question: OQ-6 — Ventana para corregir la tripulación de un viaje ya ocurrido (dueño, antes de E03).
- Open question: Fijar versión concreta de React Native y Expo vigente al abrir E03 (`arch-spine-geokontrol.md`, Stack).

- Open question: cierre del viaje por el operador desde la app (idea del dueño del 2026-12-14, para decidir al refinar E03). Sería un tercer disparador de `closeTrip`: botón de «cerrar viaje» al volver, solo con el viaje de su unidad en `en_curso`, ubicación probada por la telemetría preferida en el corralón —no por el toque—, `cierre_sugerido` si ocurre antes de la compuerta, encolado sin conexión y sin fechas retroactivas. Coste a decidir: `close_source` hoy solo admite `automatico` y `manual`; el operador no es un `users` y `closed_by`/`dispatch_events.author_id` apuntan a cuentas web, así que registrar su autoría exige migración y decisión de arquitectura, además del diseño de Sally para el botón.
