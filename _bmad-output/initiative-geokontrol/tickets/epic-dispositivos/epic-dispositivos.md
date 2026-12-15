---
type: epic
title: "E07: Dispositivos"
parent: initiative-geokontrol
covers: [CAP-7]
okrs: [OKR-3]
invariants: [INV-1, INV-2, INV-15, INV-17]
sources:
  - "_bmad-output/initiative-geokontrol/initiative-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md"
companions:
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/architecture-geokontrol/decisiones-tecnicas.md"
  - "_bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md"
after: []
refined: false
risk: medium
---

# E07: Dispositivos

## Description

Lo usa el supervisor (con apoyo en sitio al instalar): gestiona el alta por lote de localizadores Teltonika FMC130 variante MCIB0 escaneando IMEI e ICCID de SIM (D-1, D-7), los vincula o reasigna a unidades sin partir la historia operativa de la unidad (AD-2), muestra la vista de verificación en sitio de cinco pasos (última conexión, fix válido, voltaje, cambio de ignición, velocidad en km/h) y genera la línea diaria de equipos sin reporte en tablero con escalamiento al dueño tras dos días consecutivos (`hoja-de-instalacion.md`, D-8).

## Outcome

El supervisor da de alta cada localizador vinculado a su unidad, verifica su instalación en sitio y detecta al cierre diario cualquier equipo sin reporte (CAP-7, OKR-3 / KR-3.1).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
|---|---|---|---|---|---|---|---|
| OKR-3 / KR-3.1 | Unidades con mecanismo de localización reportando | 0 % | 80 % | 95 % | 100 % | Estado diario del dispositivo (puerta Fase 1: 10 de 10; Fase 2+: ≥ 95 %) | Por definir al refinar |
| OKR-3 / KR-3.2 | Noches con la unidad registrada en el corralón a la hora esperada (soporte por salud del localizador) | Desconocido | 90 % | 98 % | 100 % | Cruce diario de la geocerca del corralón | Por definir al refinar |

## Invariants

- **INV-1 — Fuente declarada:** El sistema shall registrar en cada punto de telemetría la fuente que lo produjo.
- **INV-2 — Hora por fuente:** El sistema shall fechar cada punto con la hora del localizador o, si no lo hay, con la del teléfono corregida contra el servidor.
- **INV-15 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de una sola empresa.
- **INV-17 — Punto de telemetría inmutable:** El sistema shall no permitir editar ni borrar un punto de telemetría ya almacenado.

## Done when

- El supervisor da de alta un localizador FMC130 MCIB0 por IMEI e ICCID, lo vincula a una unidad y comprueba en pantalla última conexión, fix válido, voltaje, ignición y velocidad en km/h según la hoja de instalación.
- Cambiar un localizador por repuesto reasigna la procedencia sin dividir ni alterar el historial de puntos ni viajes de la unidad (AD-2).
- La línea diaria de equipos sin reporte aparece en el tablero al cierre de jornada (incluso cuando está vacía) y señala los equipos con dos días consecutivos sin reporte para escalamiento (D-8).

## Boundaries

- Non-goal: Sin canales externos de alerta (SMS, correo o push) para equipos sin reporte (D-8).
- Non-goal: No duplica la ingesta ni el búfer de Traccar (consume el contenedor y normalizador establecidos en `epic-seguimiento-en-vivo`).
- Touch point: Puente de protocolo (Traccar) — lectura de estado/última conexión y verificación de puntos ingresados por `epic-seguimiento-en-vivo`.

## References

- [parent — _bmad-output/initiative-geokontrol/initiative-geokontrol.md, section Capabilities]
- [prd — _bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md, section Epic map (E07)]
- [checklist — _bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md, section Verificación en el sitio y Línea diaria]
- [decisions — _bmad-output/architecture-geokontrol/decisiones-tecnicas.md, section Lo que decidiste en la conversación (D-1, D-4, D-7, D-8)]

## Notes

- Decision: 2026-12-05 — Umbrales de puerta Fase 1 (10 de 10 unidades, ≤ 1 de 10 defectos), aviso solo en tablero (D-8) y línea diaria con escalamiento al segundo día confirmados por el dueño en `hoja-de-instalacion.md`.

- Open question: vigilancia más estrecha de los dispositivos para reducir viajes incompletos (idea del dueño del 2026-12-14): decidir al refinar qué indicadores de salud se muestran y con qué cadencia —última conexión y último fix válido, voltaje, ignición, estado de la SIM y saldo/recarga olvidada, firmware— además de la línea diaria de equipos sin reporte que ya fija la épica.
