---
id: 1
type: story
title: "Salida a cargar, captura y corrección de la carga"
parent: epic-combustible
covers: [E04-REQ-01, E04-REQ-02, E04-REQ-03, E04-REQ-04, E04-REQ-05, E04-REQ-06, E04-REQ-07, E04-REQ-08, E04-REQ-09, E04-REQ-10, E04-REQ-11, E04-REQ-12, E04-REQ-13, E04-REQ-14, E04-REQ-15, E04-REQ-16, E04-REQ-17, E04-REQ-18, E04-REQ-19, E04-REQ-20, E04-REQ-21, E04-REQ-22, E04-REQ-23, E04-REQ-24, E04-REQ-25]
okrs: []
invariants: [INV-15, INV-18]
context: [
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible.md,
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/prd-epic-combustible/prd-epic-combustible.md,
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md,
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml,
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md,
  _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/mockups/combustible-1.html,
  _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md,
  _bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md,
]
after: [epic-agrupacion-y-asignacion]
refined: true
hitl: false
risk: medium
---

# Salida a cargar, captura y corrección de la carga

## Description

El supervisor crea desde despacho el viaje sin entregas con una única parada de gasolinera del catálogo y su ciclo normal, y captura cargas de combustible cuando lo decide sin exigir viaje previo, con litros, costo en MXN, marca de tanque lleno, foto y nota opcionales y corrección con autor y hora; el operador y el administrador no capturan.

## Requirements

- **E04-REQ-01 — Salida como viaje sin entregas:** El sistema shall registrar la salida a cargar combustible como un Viaje sin paradas de entrega.
- **E04-REQ-02 — Única parada de gasolinera:** El sistema shall exigir una única Parada de gasolinera del catálogo de E09 en el Viaje de carga de combustible.
- **E04-REQ-03 — Creación desde despacho:** El sistema shall crear el Viaje de carga de combustible desde la consola de despacho.
- **E04-REQ-04 — Captura independiente de viaje:** El sistema shall permitir al supervisor capturar una Carga de combustible sin exigir un Viaje registrado.
- **E04-REQ-05 — Sin encadenar con reparto:** El sistema shall no encadenar el Viaje de carga de combustible con un Viaje de reparto.
- **E04-REQ-06 — Arranque normal del viaje:** El sistema shall permitir el arranque del Viaje de carga de combustible de forma manual o por salida del corralón según E05.
- **E04-REQ-07 — Cierre normal del viaje:** El sistema shall cerrar el Viaje de carga de combustible por regreso al corralón con compuerta o de forma manual.
- **E04-REQ-08 — Salida y regreso al centro:** El sistema shall iniciar y terminar el Viaje de carga de combustible en el centro de distribución.
- **E04-REQ-09 — Todas las cargas se registran:** El sistema shall registrar toda Carga de combustible capturada por el supervisor como gasto y movimiento de la Unidad.
- **E04-REQ-10 — Captura solo del supervisor:** IF un Usuario distinto del rol `supervisor` intenta capturar una Carga de combustible, THEN el sistema shall rechazar la acción.
- **E04-REQ-11 — Operador sin captura de combustible:** El sistema shall no ofrecer la captura de la Carga de combustible en la aplicación del operador.
- **E04-REQ-12 — Litros, costo y marca de lleno:** El sistema shall registrar en cada Carga de combustible los litros, el costo y la marca de tanque lleno.
- **E04-REQ-13 — Litros válidos:** El sistema shall exigir litros mayores que cero con dos decimales en cada Carga de combustible.
- **E04-REQ-14 — Costo válido en MXN:** El sistema shall exigir un costo mayor que cero en pesos mexicanos, con dos decimales, en cada Carga de combustible.
- **E04-REQ-15 — Marca de lleno obligatoria:** El sistema shall exigir la marca de tanque lleno para guardar una Carga de combustible.
- **E04-REQ-16 — Comprobante fotográfico opcional:** El sistema shall aceptar una fotografía del comprobante como dato opcional de la Carga de combustible.
- **E04-REQ-17 — Nota opcional:** El sistema shall aceptar una nota como dato opcional de la Carga de combustible.
- **E04-REQ-18 — Hora de captura:** El sistema shall registrar la hora de captura de cada Carga de combustible.
- **E04-REQ-19 — Fecha no retroactiva:** IF la fecha de la Carga de combustible es anterior a su captura, THEN el sistema shall rechazar la Carga de combustible ([INV-18](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E04-REQ-20 — Autor y hora de captura:** WHEN los datos de la Carga de combustible son válidos, el sistema shall guardar autor y hora de captura en UTC.
- **E04-REQ-21 — Carga anclada a la unidad:** El sistema shall asociar cada Carga de combustible a la Unidad que la recibe.
- **E04-REQ-22 — Corrección por el supervisor:** El sistema shall permitir al supervisor corregir una Carga de combustible guardada.
- **E04-REQ-23 — Autor y hora de la corrección:** WHEN el supervisor corrige una Carga de combustible, el sistema shall registrar autor y hora de la corrección.
- **E04-REQ-24 — Recalcular tramo al corregir carga:** WHEN el supervisor corrige una Carga de combustible, el sistema shall recalcular el Tramo de consumo afectado.
- **E04-REQ-25 — Corrección sin fecha retroactiva:** IF una corrección deja la fecha de la Carga de combustible anterior a su captura, THEN el sistema shall rechazar la corrección.

## Invariants & Boundaries

- Binding invariants: `INV-15` (aislamiento por empresa), `INV-18` (sin fechas retroactivas).
- Must not change: el contrato de viajes de E02 que ya admite el viaje sin entregas con una única parada de gasolinera, su ciclo de arranque y cierre, ni el de E05 que lo arranca y cierra.
- Must not change: la captura no exige viaje, no pide odómetro ni kilometraje, la hora de captura la fija el servidor y la unidad de la carga no se corrige.
- Must not change: el operador no tiene ruta ni superficie de captura; el administrador no captura ni consulta cargas operativas.
- Must not change: litros y costo viajan como cadenas decimales con dos decimales; el costo en pesos mexicanos; las fechas en UTC con zona.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E04-REQ-01, E04-REQ-02, E04-REQ-03 | Alta desde la consola de despacho de un viaje sin entregas con una parada de gasolinera activa del catálogo; alta sin entregas sin gasolinera o con dos gasolineras | El válido se guarda con esa única parada; las otras formas se rechazan con `400` | Test API + Integración (PostgreSQL) |
| E04-REQ-04, E04-REQ-09 | Captura de una carga para una unidad sin ningún viaje registrado | `201` con la carga guardada, anclada a la unidad y visible en el listado; el viaje no es requisito | Integración (PostgreSQL) |
| E04-REQ-05, E04-REQ-06, E04-REQ-07, E04-REQ-08 | Viaje de carga propio con arranque manual o por salida del corralón, cierre por regreso con compuerta o manual, sin encadenarse con un viaje de reparto | El ciclo normal de E02/E05 opera sobre el viaje de carga y su origen y destino son el centro de distribución | Integración (PostgreSQL) |
| E04-REQ-10, E04-REQ-11 | Captura, corrección o foto solicitada por `dueno` o `administrador`; revisión de la ausencia de ruta del operador | `403 FORBIDDEN` en el API; la web no ofrece las acciones a quien no es supervisor y el operador no tiene ruta de captura | Test negativo (API) + Test de componente web |
| E04-REQ-12, E04-REQ-13, E04-REQ-14, E04-REQ-15 | Captura con litros `"42.50"`, costo `"1062.50"` y `isFull` booleano; capturas con litros cero o negativos, con tres decimales, costo inválido o sin `isFull` | La válida se guarda con los valores exactos; cada inválida responde `400 VALIDATION_ERROR` nombrando el campo en `fields` | Test API + Test de componente web |
| E04-REQ-16, E04-REQ-17 | Captura sin fotografía ni nota; captura con nota; subir, leer, reemplazar y retirar una foto JPEG/PNG/WebP de hasta 5 MiB; archivo con firma inválida, tipo no admitido o mayor a 5 MiB | La captura sin opcionales y con nota se guarda; el ciclo de la foto responde `200`/`204` y agrega su revisión; lo inválido responde `400 FUEL_PHOTO_INVALID`, `415 FUEL_PHOTO_UNSUPPORTED_TYPE` o `413 FUEL_PHOTO_TOO_LARGE` | Test API + Integración (PostgreSQL) + Test de componente web |
| E04-REQ-18, E04-REQ-19, E04-REQ-20 | Captura sin `occurredAt`; captura con `occurredAt` igual a la captura; captura con `occurredAt` anterior a la captura | Sin `occurredAt` se guarda la hora del servidor; la igual se acepta; la anterior responde `400 FUEL_LOAD_RETROACTIVE` con `fields.occurredAt`; autor y hora de captura se guardan en UTC | Integración (PostgreSQL) |
| E04-REQ-21 | Captura con unidad existente y con unidad inexistente | La carga queda asociada a la unidad; la unidad inexistente responde `404 FUEL_UNIT_NOT_FOUND` | Test API |
| E04-REQ-22, E04-REQ-23, E04-REQ-25 | Corrección parcial por el supervisor de litros, costo, marca de lleno, hora o nota; intento de cambiar la unidad; corrección con hora anterior a la captura original | La corrección actualiza la carga, guarda corrección con autor y hora y agrega revisión con valores anteriores y nuevos; la unidad no se corrige; la fecha retroactiva responde `400 FUEL_LOAD_RETROACTIVE` | Integración (PostgreSQL) + Test de componente web |
| E04-REQ-24 | Corrección de litros, costo, marca de lleno u hora de una carga que pertenece a un tramo | El tramo afectado se reconstruye y recalcula sus totales; el reparto completo se verifica en la historia 2 | Integración (PostgreSQL) |
| E04-REQ-04, E04-REQ-10, E04-REQ-22 | Pestaña Cargas y formulario de captura y corrección de `/combustible` con sesión de supervisor, lista vacía, error de campo y sesión de dueño | La lista y el formulario muestran los campos y mensajes del contrato, sin campo de kilometraje ni de viaje; el dueño no ve las acciones de captura ni de corrección | Test de componente web |

Verify: una carga capturada por el supervisor sin viaje previo queda guardada con autor y hora; una fecha anterior a la captura se rechaza; una corrección guarda autor y hora y actualiza el tramo afectado; los roles sin permiso reciben rechazo.

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible.md, section Requirements (E04-REQ-01..25)
- prd-epic — _bmad-output/initiative-geokontrol/tickets/epic-combustible/prd-epic-combustible/prd-epic-combustible.md, sections E04-UJ-1 y Requirements
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md, sections Story seam contracts, Data schema and migrations, Invariants and decisions (AD-42, AD-43, AD-51)
- contract — _bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/contract.yaml, grupos de cargas, fotos y constants
- design — _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md, sections Screens and surfaces, State patterns
- mockup — _bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/mockups/combustible-1.html, estados Cargas, captura, corrección y errores
- design system — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md, sections Colors y Components

## Notes

- Decision: 2026-12-15 — `E04-REQ-24` (recalcular el tramo al corregir una carga) se verifica en su recorrido completo de reparto con la historia 2; la 1 entrega la reconstrucción del tramo y el recálculo de sus totales.
- Decision: 2026-12-15 - los códigos nuevos `FUEL_UNIT_NOT_FOUND`, `FUEL_LOAD_NOT_FOUND`, `FUEL_LOAD_RETROACTIVE`, `FUEL_SEGMENT_FROZEN`, `FUEL_PHOTO_NOT_FOUND`, `FUEL_PHOTO_INVALID`, `FUEL_PHOTO_TOO_LARGE` y `FUEL_PHOTO_UNSUPPORTED_TYPE` viven en el `contract.yaml` de la épica y en su diseño (AD-42, AD-51); no se inventan códigos fuera de esa lista.
- Decision: 2026-12-15 - cerrada en `done` por el dueño. Verificación de esta corrida sobre `532e434` a las 14:21–14:24 locales: `@geokontrol/core` 23/23, `@geokontrol/telemetry` 200/200, `@geokontrol/worker` 60/60, `@geokontrol/web` 204/204 (9 archivos) y `@geokontrol/api` 321/321 (20 archivos) contra PostgreSQL 18 desechable en el puerto 55432, con `pnpm -r typecheck` limpio (14:24:30–14:24:49). No aparecieron fallos de reloj. Se revisaron rutas y roles (`supervisor` captura/corrige/foto; `dueno` lee; `administrador` fuera), INV-18, reconstrucción de tramos, protección de congelados y los tres bloques de pruebas nuevos; los parches críticos de la revisión quedaron en `532e434`. Los hallazgos no críticos de la revisión y los diferidos por corte quedaron anotados en `deferred-work.md`.
