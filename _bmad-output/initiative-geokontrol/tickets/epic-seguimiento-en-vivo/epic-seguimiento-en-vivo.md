---
type: epic
title: "E05: Seguimiento en vivo"
parent: initiative-geokontrol
covers: [CAP-4, CAP-5, CAP-9]
okrs: [OKR-1, OKR-3]
invariants: [INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-9, INV-10, INV-11, INV-13, INV-15, INV-17, INV-20]
sources:
  - "_bmad-output/initiative-geokontrol/initiative-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
companions:
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/architecture-geokontrol/decisiones-tecnicas.md"
after: []
refined: false
risk: high
---

# E05: Seguimiento en vivo

## Description

Lo usan el supervisor y el dueño: despliega Traccar en contenedor propio con búfer de 14 días, el worker normalizador único de telemetría (push + barrido idempotente cada 5 min, conversión de nudos a km/h, resolución mínima IMEI→unidad y deduplicación teléfono/localizador — D-2 a D-6, AD-8), la proyección de posición viva por SSE (AD-4, AD-9), la línea de tiempo de jornada de la unidad, las geocercas de corredor/parada/corralón (AD-10), las alertas en tablero de arranque sin telemetría, tiempo excedido y salida de corredor (D-8), y el cierre trazable automático o manual con recálculo de veredicto de continuidad (AD-6).

Guardado del PRD para esta épica: cada punto declara su fuente; los puntos atrasados se ordenan por hora de origen; el aviso es al arrancar, no por ventana de silencio; el arribo por geocerca es evidencia y no mueve el estado; el cierre lo hace el sistema o el supervisor; el horario del corralón se fija en OQ-12 y el umbral del veredicto en OQ-14.

## Outcome

El supervisor y el dueño ven en tiempo real dónde está cada unidad, su jornada del día, alertas activas en tablero y el cierre con veredicto de continuidad sin perder puntos atrasados (CAP-4, CAP-5, CAP-9, OKR-1, OKR-3).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
|---|---|---|---|---|---|---|---|
| OKR-1 / KR-1.1 | Tiempo para responder qué pasó en un viaje | Imposible sin llamar | ≤ 10 min | ≤ 2 min | ≤ 30 s | Prueba cronometrada semanal sobre cinco viajes al azar | Por definir al refinar |
| OKR-1 / KR-1.2 | Viajes con telemetría y eventos completos | 0 % | 70 % | 90 % | 98 % | Veredicto de continuidad al cierre, mensual | Por definir al refinar |
| OKR-3 / KR-3.1 | Unidades con mecanismo de localización reportando | 0 % | 80 % | 95 % | 100 % | Estado diario del dispositivo | Por definir al refinar |
| OKR-3 / KR-3.2 | Noches con la unidad registrada en el corralón a la hora esperada | Desconocido | 90 % | 98 % | 100 % | Cruce diario de la geocerca del corralón (OQ-12) | Por definir al refinar |

## Invariants

- **INV-1 — Fuente declarada:** El sistema shall registrar en cada punto de telemetría la fuente que lo produjo.
- **INV-2 — Hora por fuente:** El sistema shall fechar cada punto con la hora del localizador o, si no lo hay, con la del teléfono corregida contra el servidor.
- **INV-3 — Aviso de arranque:** IF un viaje sale sin primer punto de telemetría, THEN el sistema shall avisar al supervisor y registrar su decisión con autor y hora.
- **INV-4 — El arribo no mueve el estado:** IF el sistema detecta un arribo por geocerca, THEN el sistema shall registrarlo como evidencia sin cambiar el estado del pedido.
- **INV-5 — Cierre trazable:** El sistema shall cerrar un viaje al regreso al corralón o al cierre manual del supervisor, registrando quién y cuándo.
- **INV-6 — Puntos atrasados sin ruido:** IF llega un lote de puntos atrasados, THEN el sistema shall insertarlos por su hora de origen sin tocar la posición viva ni disparar alertas.
- **INV-9 — Métrica incompleta marcada:** El sistema shall marcar toda métrica calculada sobre telemetría incompleta y no mostrarla como comparable a una completa.
- **INV-10 — Ruta planeada intacta:** IF llega un punto de la trayectoria real, THEN el sistema shall guardarlo aparte sin modificar la ruta planeada del viaje.
- **INV-11 — Ruteo solo por el backend:** Solo el backend shall consultar el servicio de ruteo.
- **INV-13 — ETA y alertas en el backend:** El backend shall calcular el tiempo estimado y las alertas de demora, nunca el dispositivo.
- **INV-15 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de una sola empresa.
- **INV-17 — Punto de telemetría inmutable:** El sistema shall no permitir editar ni borrar un punto de telemetría ya almacenado.
- **INV-20 — Retención de telemetría:** El sistema shall conservar cada punto de telemetría al menos tres años desde su captura, sin eliminarlo antes.

## Done when

- El supervisor abre una unidad y ve en el mapa en vivo (SSE) y en la jornada del día dónde está ahora, su trayectoria ordenada por hora de origen y las alertas activas de arranque, corredor, demora y corralón.
- Puntos enviados con retraso se insertan idempotentes sin mover la posición viva ni disparar alertas falsas, y recalculan el veredicto de continuidad dentro de la ventana de reconciliación (INV-6, AD-6).
- El cierre automático en corralón y el cierre manual con autor/hora registran el veredicto (`completo`, `incompleto` o `excluido`) y sostienen la medición de KR-1.2, KR-3.1 y KR-3.2.

## Boundaries

- Non-goal: Sin envío de SMS, correo ni push externo (D-8: avisos solo por tablero).
- Non-goal: No administra altas masivas de IMEI/SIM ni línea diaria completa de hardware (pertenece a `epic-dispositivos`), aunque provee la resolución mínima `IMEI -> unidad` en el normalizador.
- Touch point: Puente de protocolo (Traccar) — traducción binaria Teltonika FMC130 MCIB0 con búfer de 14 días; owner: `epic-seguimiento-en-vivo`.
- Touch point: Google Maps Platform — visualización de flota en vivo, corredor y geocercas; owner: `epic-seguimiento-en-vivo`.
- Touch point: Servicio de ruteo autoalojado (OSRM) — referencia de corredor y cálculo de ETA en backend.

## References

- [parent — _bmad-output/initiative-geokontrol/initiative-geokontrol.md, section Capabilities]
- [prd — _bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md, section Epic map (E05)]
- [architecture — _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md, section Invariants and decisions (AD-2 a AD-4, AD-6, AD-8 a AD-11)]
- [decisions — _bmad-output/architecture-geokontrol/decisiones-tecnicas.md, section Contrato de ingesta (D-2 a D-8)]

## Notes

- Open question: OQ-2 — Si una cadena de viajes puede cruzar de un día a otro (dueño, antes de E05).
- Open question: OQ-4 — Quién, además del supervisor, puede cerrar un viaje a mano (dueño, antes de E05).
- Open question: OQ-5 — Confirmar frecuencia de reporte del teléfono frente a 60/300 s del localizador fijado en D-7 (arquitecto, antes de E05).
- Open question: OQ-8 — Cómo se configuran el tiempo por parada y el ancho del corredor (dueño, antes de E05).
- Open question: OQ-10 — Plazo tras el cual una métrica sin reconciliar queda como incompleta (dueño, antes de E05).
- Open question: OQ-12 — Horario esperado en el corralón y su tolerancia (dueño, antes de E05).
- Open question: OQ-14 — Cobertura mínima que vuelve completo un veredicto de continuidad (dueño y arquitecto, antes de E05).
- Open question: OQ-15 — Plazo exacto de retención de telemetría y su fuente normativa (dueño y arquitecto, antes de E05).
- Open question: A-6 — Tamaño medido del VPS y monitoreo del host con Traccar, OSRM y Postgres de telemetría (arquitecto, antes de E05).
