---
title: "E04: Combustible — Epic UX Design"
template: ux-epic
label: "Epic UX Design"
version: 1.0.0
category: ux-product
status: final
created: "2026-12-15"
updated: "2026-12-16"
sources:
  - "../epic-combustible.md"
  - "../prd-epic-combustible/prd-epic-combustible.md"
  - "../arch-epic-combustible/arch-epic-combustible.md"
  - "../arch-epic-combustible/contract.yaml"
  - "../../../../../docs/decisions/adr-overview-combustible-ventana-acotada-y-lectura-consistente.md"
  - "../../../ux-system-geokontrol/DESIGN.md"
  - "../../../ux-system-geokontrol/EXPERIENCE.md"
  - "../../epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md"
  - "../../epic-catalogos-operativos/ux-epic-catalogos-operativos/EXPERIENCE.md"
  - "../../epic-catalogos-operativos/ux-epic-catalogos-operativos/mockups/catalogos-1.html"
  - "EXPERIENCE.md"
  - "mockups/combustible-1.html"
  - "mockups/unidades-referencia.html"
---

# E04: Combustible — Epic UX Design

> Contrato de pantalla de la épica. El detalle vinculante vive en [EXPERIENCE.md](EXPERIENCE.md) y las piezas visuales en [mockups/combustible-1.html](mockups/combustible-1.html) y [mockups/unidades-referencia.html](mockups/unidades-referencia.html). En caso de conflicto prevalecen el `DESIGN.md` del sistema y el `EXPERIENCE.md` de la épica.

## Table of Contents

- [Context and inherited system](#context-and-inherited-system) — épica, sistema heredado, patrones reutilizados y huecos del contrato
- [Screens and IA](#screens-and-ia) — tres pestañas en `/combustible`, dos vistas por rol y el campo de referencia en el catálogo
- [Flows and journeys](#flows-and-journeys) — captura independiente, corrección, tramo y reparto, consulta del dueño y referencia
- [States and edge cases](#states-and-edge-cases) — carga, vacío, error, sin permiso, incompleto, sin referencia y storyboards
- [Component and visual deltas](#component-and-visual-deltas) — piezas de épica sobre componentes heredados, cero tokens nuevos
- [Microcopy and accessibility](#microcopy-and-accessibility) — unidades, textos y recorrido por teclado
- [Mockups and visual references](#mockups-and-visual-references) — dos prototipos promovidos
- [System impact and deferred](#system-impact-and-deferred) — correcciones al sistema UX, impacto en `E09` y diferidos
- [Open questions](#open-questions) — preguntas para el dueño y decisiones que se confirman

## Context and inherited system

- **Épica:** [epic-combustible.md](../epic-combustible.md) (`E04`, `CAP-6`, `OKR-2`, 75 requisitos `E04-REQ-01`..`75`), [PRD de épica v1.3.0 final](../prd-epic-combustible/prd-epic-combustible.md), [diseño técnico](../arch-epic-combustible/arch-epic-combustible.md) (`AD-42`..`AD-58`), [contract.yaml](../arch-epic-combustible/contract.yaml) (v1.2.0, 25 DTOs, 15 endpoints) y [ADR de ventana acotada y lectura consistente](../../../../../docs/decisions/adr-overview-combustible-ventana-acotada-y-lectura-consistente.md) (`AD-58`). Las decisiones `E04-OQ-01`..`07` y `OQ-11` están cerradas y no se reabren.
- **Sistema heredado (solo lectura):** [DESIGN.md](../../../ux-system-geokontrol/DESIGN.md) (paleta Cartografía Táctica Día/Noche, tipografía, `rounded`, componentes) y [EXPERIENCE.md del sistema](../../../ux-system-geokontrol/EXPERIENCE.md). `DESIGN.md` local omitido: no hay tokens nuevos ni se propone un sistema visual nuevo.
- **Patrones reutilizados:** de [E09](../../epic-catalogos-operativos/ux-epic-catalogos-operativos/EXPERIENCE.md) y su [mockup](../../epic-catalogos-operativos/ux-epic-catalogos-operativos/mockups/catalogos-1.html) se toma el patrón de catálogo (`catalog-tabs`, tabla densa con conteo, alta en línea, edición en `detail-drawer`, franja `ok`/`danger`, campo de referencia de la unidad ya alineado a `L/100 km`) para la pestaña `Unidades`; de [E02](../../epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md) se toma el despacho del viaje sin entregas con gasolinera del catálogo, que `E04` no reedita; del sistema se toman el patrón Maestro-Detalle, las píldoras `status-pill`, la franja de resultado, el `focus-ring` y la proporción `40/60` cuando hay mapa.
- **Superficies nuevas de `E04`:** `/combustible` (`Tramos`, `Cargas`, `Vista global`) para `supervisor` y `dueño`; campo `Rendimiento de referencia (L/100 km)` en la pestaña `Unidades` de `/admin/catalogos/unidades` solo para `administrador`. La salida a cargar como viaje sin entregas de `E02` no se reimplementa (`E04-REQ-01`..`03`); la captura de la carga es independiente de viaje (`E04-REQ-04`).
- **Decisión de proporción (resuelve la pregunta abierta del sistema para E04):** `Combustible` no tiene mapa, así que usa **ancho completo** con la barra lateral ocultable y la franja de resultado local; no fuerza la proporción `40% / 60%`. Se registra en el `EXPERIENCE.md` del sistema.
- **Dos unidades, dos pantallas:** `/combustible` habla solo en **km/L** (consumo, referencia usada y desviación); `/admin/catalogos/unidades` habla solo en **L/100 km** (captura, edición y columna de referencia). Nunca se ven las dos unidades en la misma pantalla. La conversión la hace una sola vez el backend (`l100kmToKmPerL`); la UI recibe `consumptionKmPerL` / `referenceKmPerL` y solo formatea. La desviación (`deviationPct`) es sobre consumo en L/100 km: positivo = consume más; se muestra como `+3.14 % · consume más que la referencia`, no como porcentaje de km/L.
- **Reglas de producto que la UI respeta:** captura sin viaje previo y sin kilometraje manual; litros > 0 y costo > 0 MXN con dos decimales; marca de tanque lleno obligatoria y sin valor por defecto; hora de captura del servidor y sin fechas retroactivas; foto y nota opcionales; corrección del supervisor con autor y hora que recalcula el tramo; tramo abierto/cerrado de llena a llena con parciales; reparto por viaje marcado como `reparto del tramo` (`INV-7`); tramo incompleto con motivo, no comparable y fuera del promedio de flota (`INV-9`); promedio de flota como contexto ponderado por km, nunca como la vara; `sin referencia` marca la unidad y deja la comparación incompleta; tramo firme al congelarse los veredictos.
- **Decisiones del dueño sobre las preguntas UX (2026-12-15; inciso 1 actualizado el 2026-12-16 por `AD-58`):** (1) `Vista global` abre en los **últimos 30 días** (`Desde` = hoy − 29 días, `Hasta` = hoy en `America/Mexico_City`, editables); `Limpiar filtros` limpia `Unidad` y vuelve a ese rango por defecto y consulta ese rango (ya no consulta todo el histórico); (2) la tabla `Por unidad` incluye además el **consumo acumulado** de los tramos completos de la unidad (`consumptionKmPerL` de `overview.units[]`) con sus conteos; (3) el supervisor conserva la pestaña `Vista global` completa como contexto; (4) la `Hora de la carga` opcional **no se restringe**: se acepta una hora posterior a la captura, solo se rechaza la anterior (`INV-18`).
- **Decisión del dueño del 2026-12-16 (`AD-58`, contrato E04 v1.2.0):** `GET /api/v1/fuel/overview` sin `from`/`to` usa los últimos 30 días calendario en `America/Mexico_City` (`from` = hoy − 29, `to` = hoy); con `from`/`to` exige ambos extremos, `from <= to` y un máximo de 366 días calendario inclusivos, y rechaza lo inválido con `400 VALIDATION_ERROR` y `fields.from`/`fields.to`; `filters.from`/`filters.to` devuelven el rango efectivo y el DTO `FleetFuelSummary` no cambia. `Limpiar filtros` de `Vista global` limpia `Unidad` y vuelve al rango por defecto de últimos 30 días en lugar de consultar todo el histórico; la UI valida rango incompleto (`Indica Desde y Hasta.`), invertido (`La fecha Desde no puede ser posterior a Hasta.`) y muestra el rechazo de más de 366 días (`El rango no puede exceder 366 días calendario.`). Se mantienen las unidades: `Combustible` en `km/L` y el catálogo del administrador en `L/100 km`. Registrado en [EXPERIENCE.md](EXPERIENCE.md#contract-notes-and-gaps) y en el [ADR](../../../../../docs/decisions/adr-overview-combustible-ventana-acotada-y-lectura-consistente.md).

### Huecos del contrato reportados (no se inventó contrato nuevo)

**Decisiones de UX del 2026-12-15 (registradas en [EXPERIENCE.md](EXPERIENCE.md#contract-notes-and-gaps)) y cierre de arquitectura con `AD-55` (`GET /api/v1/fuel/units`, contrato v1.1.0); los puntos opcionales pendientes se indican en cada viñeta:**

- **Inactivas en filtros históricos:** el selector `Unidad` de `Tramos`, `Cargas` y `Vista global` usa `GET /api/v1/fuel/units` (`AD-55`), cuya respuesta es `{ items: FuelUnitOption[] }` (`id`, `code`, `plate`, `isActive`) con todas las unidades, activas e inactivas, activas primero y luego por `code`; las inactivas se muestran atenuadas y etiquetadas `U-05 · JHM-3350-D · inactiva` (texto además del color), y elegirlas filtra su histórico en solo lectura sin reactivarlas ni ofrecerlas en la captura. La captura sigue limitada a activas (`GET /api/v1/dispatch/catalogs`).
- **`correctedByName` en la lista:** `FuelLoadSummary` trae `correctedById` y `correctedAt`, no `correctedByName`; la lista muestra `Corregida <fecha hora>` con `correctedAt` y el autor se ve en `revisions[].actorName` del detalle. No se asume `correctedByName`; añadirlo es opcional y queda declarado pendiente si producto lo quiere en la lista.
- **`tripNumber` en motivos de tramo:** `FuelSegmentReason` trae `code`, `tripId` y `detail`, no `tripNumber` (el backend devuelve `detail: null`); en `Tramos` y en `Tramos incompletos` de `Vista global` se usan etiquetas genéricas de código y solo el detalle resuelve `Viaje V-<tripNumber>` con `trips[]`. No se inventa el folio en la lista; añadir `tripNumber` es opcional y queda pendiente.
- **`frozenAt` en `FuelSegmentRef`:** `FuelLoadDetail.segment` no trae `frozenAt` ni `isFrozen`; al abrir `Corregir carga` con `segmentId`, la UI consulta `GET /fuel/segments/:id` y usa `FuelSegmentSummary.isFrozen`/`frozenAt`, con `409 FUEL_SEGMENT_FROZEN` como última defensa. Añadir `frozenAt` al ref sería comodidad de contrato, no requisito; pendiente declarado.
- **Coherencia con DTOs:** píldoras `sin calcular`, `sin referencia` derivada de `comparison.referenceKmPerL = null`/motivo `sin_referencia`, `No comparable` en Desviación si `isComplete = false`, `—` en Consumo/Referencia y `Se calcula al cerrar` en Desviación del tramo abierto, `inactiva` en la columna `Unidad` de `Vista global`, y motivos genéricos en listas; mapa completo de códigos de motivo, porciones y veredictos en [EXPERIENCE.md](EXPERIENCE.md#component-patterns).
- **E09 alineado a E04:** el campo aparcado de `E09` se actualizó el 2026-12-15 en su `EXPERIENCE.md`, su mockup `catalogos-1.html` y su documento de corrida a `L/100 km` con la columna `Referencia (L/100 km)`, rango `0.01..100.00`, dos decimales, ayuda de vacío = `sin referencia`, errores y auditoría de `unidades-referencia.html`. `E09` sigue administrando el catálogo; `E04` es dueño de la semántica y endpoints de la referencia; la pantalla del administrador habla solo en `L/100 km` y `Combustible` en `km/L` (ver [System impact](#system-impact-and-deferred)).

**Notas vigentes sin cambio de contrato:**

- **Foto en dos pasos:** no hay endpoint que cree la carga con foto; `POST /fuel/loads` crea la carga y `PUT /fuel/loads/:id/photo` sube la foto después. El formulario de captura orquesta la secuencia y contempla el estado «carga guardada, foto falló» sin perder la carga.
- **Sin conteo de tramos:** `GET /fuel/segments` no devuelve conteo; la pestaña `Tramos` no lleva número. `Cargas` sí usa `counts.total`.
- **Referencia en el alta:** `PUT /api/v1/admin/combustible/unidades/:id/referencia` exige una unidad existente; el alta del catálogo (`E09`) se guarda primero y la referencia se envía después si se capturó. Si falla la referencia, la unidad queda creada y el formulario sigue abierto para reintentar.

## Screens and IA

Una sección `Combustible` con tres pestañas que son rutas, una superficie de captura/corrección en línea y un campo nuevo en la pestaña de unidades del administrador. El detalle vinculante está en [EXPERIENCE.md#screens-and-surfaces](EXPERIENCE.md#screens-and-surfaces).

| Superficie | Ruta / disparador | Rol | Propósito | Requisitos |
|---|---|---|---|---|
| **Combustible** | `/combustible` | `supervisor`, `dueño` | Contenedor con barra lateral ocultable y tres pestañas; entrada por defecto del supervisor en `Tramos` y del dueño en `Vista global`. | `E04-REQ-56`, `E04-REQ-57` |
| **Tramos** | `/combustible/tramos` | ambos (dueño lectura) | Filtros, lista de abiertos/cerrados completos y sección aparte `Tramos incompletos`; detalle `detail-drawer` con comparación, cargas, reparto del tramo, piezas partidas y huecos. | `E04-REQ-26`..`E04-REQ-55`, `E04-REQ-73`..`E04-REQ-75` |
| **Cargas** | `/combustible/cargas` | ambos (dueño lectura) | Lista con filtros y conteo, marca de lleno/parcial, pertenencia a tramo, foto y corrección; detalle con revisiones y foto. | `E04-REQ-09`, `E04-REQ-12`..`E04-REQ-25` |
| **Captura de carga** | `＋ Capturar carga` en `Cargas` | solo `supervisor` | Formulario en línea: unidad, litros, costo MXN, tanque lleno/parcial obligatorio sin default, hora de captura, nota y foto opcionales. Sin viaje previo ni odómetro. | `E04-REQ-04`, `E04-REQ-10`, `E04-REQ-12`..`E04-REQ-21` |
| **Detalle y corrección de carga** | Fila de carga o `?load=<id>`; `Corregir carga` solo `supervisor` | ambos (dueño lectura) | Carga completa, tramo o `fuera de tramo`, foto y línea de tiempo; campos corregibles salvo la unidad. | `E04-REQ-16`, `E04-REQ-22`..`E04-REQ-25` |
| **Vista global** | `/combustible/global` | `dueño` (entrada) y `supervisor` (contexto) | Filtros con últimos 30 días por defecto, editables (máximo 366 días calendario inclusivos; `Limpiar filtros` limpia Unidad y vuelve a últimos 30 días); tarjeta de promedio de flota como contexto; tabla por unidad con último tramo cerrado contra su referencia y consumo acumulado de tramos completos; `Tramos incompletos` aparte. | `E04-REQ-57`, `E04-REQ-69`..`E04-REQ-72`, `E04-REQ-74` |
| **Campo de referencia en unidades** | Pestaña `Unidades` de `/admin/catalogos/unidades` | solo `administrador` | Campo `Rendimiento de referencia (L/100 km)` en alta y edición; columna en L/100 km; autor/hora del último cambio; estado `sin referencia`; rango y errores de campo. | `E04-REQ-58`..`E04-REQ-62`, `E04-REQ-66`..`E04-REQ-68` |
| **Navegación** | Barra lateral | `supervisor` y `dueño` | Entrada `Combustible`; el dueño la recibe y ve la misma vista en solo lectura. | `E04-REQ-56`, `E04-REQ-57` |

- **Pestañas:** `Tramos`, `Cargas` (con conteo `counts.total`) y `Vista global`. Son rutas hijas enlazables; recargar conserva la pestaña y `?segment=<id>` / `?load=<id>` abren el detalle correspondiente. `Tramos` no lleva conteo porque el contrato no lo devuelve.
- **Proporción:** ancho completo, sin mapa, barra lateral ocultable de `205 px` a `0 px`. El patrón de catálogo de `E09` se reutiliza para los formularios y tablas, no la rejilla `42/58` de pin (que no aplica aquí).
- **Dos roles, una pantalla:** el `dueño` comparte las tres pestañas en solo lectura, sin botones de captura, corrección, foto ni edición; su entrada por defecto es `Vista global`. El `administrador` no accede a `/combustible` (URL directa redirige a su inicio) y solo ve el campo de referencia en catálogos. El `operador` no tiene ruta web ni captura en la app.
- **Fuera de la UI de `E04`:** creación del viaje de carga en `/despacho` (`E02`), ciclo normal del viaje (`E02`/`E05`), cálculo del tramo y reparto, OSRM para huecos, reconciliación/congelamiento, almacenamiento de la foto y el trigger de veredicto (backend, `arch-epic-combustible.md`). El informe mensual es de `E06` y la ficha de viaje planeado contra real de `E08`.

## Flows and journeys

Los recorridos completos están en [EXPERIENCE.md#key-flows](EXPERIENCE.md#key-flows). Resumen con clímax y fallos:

| Recorrido | Protagonista y clímax | Fallos cubiertos |
|---|---|---|
| **E04-UJ-1 — Salida a cargar, captura, corrección y foto** | El supervisor crea en `Despacho` (E02) el viaje sin entregas con una gasolinera del catálogo si aplica; en `Combustible` captura una carga aunque no haya viaje (unidad, litros, costo MXN, lleno/parcial, hora de captura, nota y foto opcionales) y la franja confirma. Al corregir guarda autor y hora y recalcula el tramo; la foto se adjunta después de guardar. | Litros/costo inválidos o con más de dos decimales, tanque sin marcar, `400 FUEL_LOAD_RETROACTIVE`, `409 FUEL_SEGMENT_FROZEN`, foto > 5 MiB / tipo / archivo inválido, fallo de red que conserva campos, foto que falla después de guardar la carga sin perderla |
| **E04-UJ-2 — Tramo de llena a llena, reparto y reconciliación** | El supervisor abre un tramo cerrado y ve los totales (parciales + llena de cierre, sin la llena de apertura), las cargas, el reparto por viaje como `18.40 L (reparto del tramo)` con participación, las piezas de viaje partido si una llena ocurrió a mitad y los km estimados marcados; compara consumo y referencia en km/L con desviación; ve `en conciliación` hasta quedar `firme`. | OSRM no responde → hueco sin estimar y `incompleto`; sin viajes o sin km → `incompleto` con motivo; unidad sin referencia → comparación incompleta; tramo abierto sin reparto ni comparación |
| **E04-UJ-3 — El dueño consulta su vista global y el detalle** | El dueño entra por `Combustible` → `Vista global` (últimos 30 días por defecto, editables; `Limpiar filtros` limpia Unidad y vuelve a ese rango por defecto); ve el promedio de flota como contexto (peso por km, sin incompletos), por unidad el último tramo cerrado con su comparación contra su referencia y el consumo acumulado de sus tramos completos, y los incompletos listados aparte; abre un tramo con reparto y marcas; todo en solo lectura. | Unidad sin referencia marcada; tramo incompleto no comparable y aparte; sin tramos completos → `Sin tramos completos todavía`; filtro sin resultados; rango incompleto, invertido o mayor a 366 días con mensaje de validación; admin con URL directa redirigido |
| **E04-UJ-4 — El administrador fija o quita la referencia** | En `Catálogos operativos` → `Unidades`, edita el campo en L/100 km (`0.01..100.00`, dos decimales), guarda y la franja confirma autor y hora; las comparaciones nuevas usan la nueva referencia y las anteriores conservan la suya; vacío guarda `sin referencia` y marca la comparación como incompleta. | Fuera de rango o texto → error bajo el campo + franja `danger`; más de dos decimales → `Usa hasta dos decimales.`; error de red conserva el valor; fallo de referencia tras crear la unidad deja la unidad creada y el formulario abierto para reintentar |
| **E04-UJ-5 — Captura independiente y parcial fuera de tramo** | El supervisor captura una parcial de una unidad sin tramo abierto: queda registrada como gasto y movimiento, marcada `fuera de tramo`; la primera carga llena posterior abre un tramo y las parciales previas siguen fuera de tramo. | Sin unidades activas → selector deshabilitado; parcial sin llena previa se explica en la franja y en la fila |

- **Protagonistas y permisos:** el supervisor opera; el dueño consulta; el administrador solo edita la referencia en catálogos; el operador no captura. La UI nunca ofrece una acción de escritura a un rol que el endpoint rechazaría (`E04-REQ-10`, `E04-REQ-11`, `E04-REQ-61`).

## States and edge cases

Matriz completa, storyboards y textos en [EXPERIENCE.md#state-patterns](EXPERIENCE.md#state-patterns). Los estados que el usuario pidió ver explícitamente y su decisión de diseño:

| Estado | Superficie | Decisión de diseño |
|---|---|---|
| **Carga (inicial / guardando / guardado)** | Todas las pestañas, formularios y foto | Esqueletos por fila y conteos `—` sin bloquear la barra lateral; `Guardando…` deshabilita solo la acción en vuelo y bloquea campos; la franja confirma con unidad, litros, costo y marca; si la carga se guardó y la foto falla, la carga no se pierde y se abre el detalle para reintentar la foto. |
| **Vacío** | `Cargas`, `Tramos`, `Tramos incompletos`, `Vista global`, filtros, catálogo | Cada vacío nombra la consecuencia o el siguiente paso: `Sin cargas de combustible.` con `＋ Capturar carga` (supervisor); `Sin tramos de consumo todavía.` explica que un tramo abre con la primera llena y cierra con la siguiente; `Sin resultados con estos filtros.` con `Limpiar filtros` no se confunde con ausencia de datos; `Sin tramos completos todavía` en la tarjeta de flota. |
| **Error** | Listas, captura, corrección, foto, referencia | Franja `danger` con hecho y remedio, nunca códigos crudos; errores de campo bajo el input con `aria-invalid` y `aria-describedby`; se conservan los valores capturados; `Reintentar` en error de carga; mensajes específicos para `FUEL_LOAD_RETROACTIVE`, `FUEL_SEGMENT_FROZEN`, `FUEL_PHOTO_TOO_LARGE`, `FUEL_PHOTO_UNSUPPORTED_TYPE`, `FUEL_PHOTO_INVALID` y para el rango de Vista global: `Indica Desde y Hasta.`, `La fecha Desde no puede ser posterior a Hasta.` y `El rango no puede exceder 366 días calendario.` (`400 VALIDATION_ERROR` con `fields.from`/`fields.to`). |
| **Sin permiso** | `/combustible`, acciones de escritura, catálogo | El rol sin acceso no ve `Combustible` en su navegación y una URL directa redirige al inicio del rol (patrón del sistema); el dueño ve la pantalla sin ninguna acción de escritura; el administrador solo edita la referencia en `/admin/catalogos/unidades`; el operador no tiene ruta web. |
| **Incompleto** | `Tramos`, detalle, `Vista global` | Píldora `incompleto` (`warn`) con sus motivos legibles; consumo y referencia pueden mostrarse, pero no hay cifra de desviación ni comparación válida; nota `No comparable a un tramo completo · fuera del promedio de flota`; se listan en la sección aparte `Tramos incompletos` y en `overview.incompleteSegments[]`; los huecos estimados se marcan como `estimado` y los no estimados se listan con su motivo. |
| **Sin referencia** | `Tramos`, detalle, `Vista global`, pestaña `Unidades` (admin) | Píldora `sin referencia` (`warn`); el consumo del tramo se muestra si existe, pero la comparación queda incompleta con motivo `sin_referencia` y sin desviación; en el detalle `Comparación incompleta: la unidad no tiene rendimiento de referencia.`; en el catálogo, campo vacío = `null`, estado `sin referencia`, último cambio `Sin captura`. |

Otros estados resueltos en el contrato de la épica:

- **Tramo abierto:** litros y costo acumulados de parciales; `—` en km, consumo y comparación; `Se calcula al cerrar`; sin reparto ni comparación.
- **Tramo en conciliación / firme:** cerrado sin `frozenAt` se muestra `en conciliación` y puede recalcularse con puntos atrasados; al congelarse muestra `firme` y deja de cambiar; una corrección que afecte métricas de un tramo firme se rechaza con `409` y aviso; nota y foto siguen disponibles.
- **Viaje partido y km estimados:** cada pieza (`completa`, `antes_del_cierre`, `despues_de_apertura`, `entre_cortes`) se rotula con su porción y nota; `distanceEstimatedM > 0` lleva `estimado` / `incluye X.X km estimados`; `Ver huecos` lista `estimatedGaps` y `unestimatedGaps` con motivo.
- **Detalle de tramo sin viajes / sin km:** `Sin viajes con salida en el intervalo` o `Sin kilómetros de telemetría en los viajes`, atribuciones en 0 y tramo `incompleto`.
- **Foto:** adjuntar/reemplazar/retirar con confirmación en línea al retirar; `Subiendo foto…`; errores de tamaño, tipo, imagen inválida y red; cada cambio deja revisión `foto_adjuntada` / `foto_retirada`; la carga no se borra nunca.
- **Corrección de carga:** `Guardar corrección` deshabilitado sin cambios; `PATCH` parcial; unidad solo lectura; revisión con `changedFields`, actor y hora; campos de métricas bloqueados si el tramo es firme; `400 FUEL_LOAD_RETROACTIVE` contra el `capturedAt` original.
- **Vista global:** filtros `Unidad`/`Desde`/`Hasta` que arrancan en los últimos 30 días (`Desde` = hoy − 29, `Hasta` = hoy en `America/Mexico_City`) y siguen siendo editables; `Limpiar filtros` limpia `Unidad` y vuelve a ese rango por defecto y consulta ese rango (`AD-58`, nunca todo el histórico); con `from`/`to` la ventana exige ambos extremos, `Desde <= Hasta` y máximo 366 días calendario inclusivos, con errores de validación `Indica Desde y Hasta.` (falta un extremo, sin llamada al API), `La fecha Desde no puede ser posterior a Hasta.` (`Desde > Hasta`, sin llamada al API) y `El rango no puede exceder 366 días calendario.` (`400 VALIDATION_ERROR` con `fields.from`/`fields.to`) en franja `danger` sin reemplazar la última vista; con ambas fechas vacías y `Aplicar filtros` se restaura el rango por defecto; tabla `Por unidad` con último tramo cerrado, desviación contra su referencia y `Consumo acumulado` con `N completos · M incompletos`; sin tramos completos la tarjeta dice `Sin tramos completos todavía`; unidad sin tramo muestra `Sin tramo cerrado` y `Sin tramos completos`; unidad inactiva aparece atenuada con píldora `inactiva` en la celda `Unidad`; el selector `Unidad` la incluye etiquetada `· inactiva` vía `GET /api/v1/fuel/units` (`AD-55`); incompletos listados aparte.
- **Catálogo de unidades (admin):** columna de referencia en L/100 km con autor/hora; alta y edición con campo; error de rango, de decimales y de red; estado guardando/guardado; `sin referencia` al dejar vacío; carga inicial y vacío heredados de `E09`.
- **Sesión vencida y desconexión:** heredan el comportamiento del sistema; la desconexión conserva filtros y formulario abierto y reintenta sin recargar.

### Storyboards clave

- **Captura (`K0 -> K1 -> K2`):** formulario con unidad/litros/costo/tanque sin marcar → `Guardando…` → franja `ok` y fila resaltada (o error de campo/retroactiva con valores conservados).
- **Foto (`K0 -> K1 -> K2`):** carga guardada sin foto → `Subiendo foto…` → vista previa y revisión `foto_adjuntada` (o error de foto sin perder la carga).
- **Corrección con tramo firme (`K0 -> K1 -> K2`):** detalle → campos de métricas bloqueados y nota/foto activas → franja `ok` con nueva revisión (o `409` con aviso y valores conservados).
- **Referencia admin (`K0 -> K1 -> K2`):** campo con `8.20` y `Último cambio de referencia` → `Guardando…` → franja `ok` y celda actualizada (o error bajo el campo y franja `danger`).

## Component and visual deltas

Piezas de épica sobre componentes y tokens heredados; cero tokens nuevos, sin `DESIGN.md` local. Detalle de comportamiento en [EXPERIENCE.md#component-patterns](EXPERIENCE.md#component-patterns).

- **`segments-table`:** `data-table` con columna de referencia en km/L, desviación con dirección (`+3.14 % · consume más que la referencia` / `−4.10 % · consume menos`), dos líneas de km cuando hay estimados y sección aparte `Tramos incompletos`.
- **`comparison-block`:** consumo del tramo vs referencia usada conservada en la comparación (`comparison.referenceKmPerL`) y desviación; nunca usa la referencia vigente para un tramo ya cerrado; `No comparable` e `incompleto`/`sin referencia` cuando no aplica.
- **`segment-detail` + `trip-attribution`:** `detail-drawer` con totales sin la llena de apertura, cargas por rol (`apertura`, `parcial`, `cierre`), reparto por viaje con la etiqueta obligatoria `(reparto del tramo)` en litros y costo (`INV-7`), piezas de viaje partido y participación; encabezado `Reparto del tramo`.
- **`estimated-km-mark` + `reason-list`:** marcas textuales `estimado`, separación `observados + estimados`, divulgación `Ver huecos` con `estimatedGaps` y `unestimatedGaps`; motivos legibles por código (`sin_viajes`, `sin_km`, `viaje_incompleto`, `viaje_sin_veredicto`, `viaje_excluido`, `hueco_sin_estimar`, `sin_referencia`, `sin_consumo`).
- **`load-form` + `tank-toggle`:** formulario en línea con litros/costo de dos decimales, selector de unidad activa, control `Lleno`/`Parcial` obligatorio sin valor por defecto, hora de carga opcional no retroactiva, nota y foto opcionales; sin campo de kilometraje.
- **`load-detail` + `revision-timeline` + `photo-block`:** detalle de carga con pertenencia al tramo o `fuera de tramo`, revisiones con actor/hora/campos, foto opcional con vista previa por API autenticada, adjuntar/reemplazar/retirar, errores de 5 MiB/tipo/firma y bloqueo de métricas en tramo firme con nota/foto disponibles.
- **`fleet-context-card` + `fleet-units-table` + `incomplete-segments`:** tarjeta separada `Promedio de flota` con leyenda de contexto (nunca vara), tabla por unidad con último tramo cerrado y comparación contra su referencia, y sección `Tramos incompletos` aparte.
- **`fuel-reference-field`:** campo de la pestaña `Unidades` del administrador en `L/100 km` (sin km/L en la pantalla), rango `0.01..100.00`, dos decimales, ayuda de vacío = `sin referencia`, autor y hora del último cambio, errores de campo; sustituye el campo aparcado en `km/L` de `E09`.

## Microcopy and accessibility

- **Voz operativa:** español directo, sin exclamaciones ni códigos crudos; nombra el hecho y el remedio. Ejemplos completos en [EXPERIENCE.md#microcopy-and-accessibility](EXPERIENCE.md#microcopy-and-accessibility): `"La fecha de la carga no puede ser anterior a su captura."`, `"No se guardó la corrección: el tramo al que afecta esta carga ya quedó firme..."`, `"Sin referencia: comparación incompleta."`, `"18.40 L (reparto del tramo)"`, `"Pieza anterior al corte: el viaje siguió abierto cuando la carga llena cerró este tramo."`, `"Promedio de flota: 7.72 km/L · contexto ponderado por km de tramos completos. No es la vara de comparación."`, `"Captura un valor entre 0.01 y 100.00 L/100 km."`, `"Indica Desde y Hasta."`, `"La fecha Desde no puede ser posterior a Hasta."`, `"El rango no puede exceder 366 días calendario."`.
- **Unidades en texto:** la desviación siempre dice `consume más` / `consume menos que la referencia` (no «% de rendimiento»); la referencia del tramo dice `Referencia usada` con la aclaración de que se conservó al evaluar; el catálogo del administrador habla solo en `L/100 km`; `Combustible` solo en `km/L`.
- **Accesibilidad:** `focus-ring` de `2 px`; pestañas `tablist` con flechas; tablas con `scope="col"`; `tabular-nums` en cifras y `{typography.mono}` en códigos y viajes; errores con `aria-invalid` y `aria-describedby`; franja `ok`/`warn` con `role="status"` y `danger` con `role="alert"`; píldoras siempre con texto además del color; `Lleno`/`Parcial` navegable por teclado y sin preselección; foto con `alt` descriptivo y sin modales extra; botones y campos de `36 px` en web y `44 px` en pantallas estrechas; contraste heredado de `DESIGN.md`.

## Mockups and visual references

Dos prototipos HTML promovidos, con Modo Día y Modo Noche, barra de revisión con estados conmutables y pie de captura con los `E04-REQ` que ilustra cada estado. Son referencia de apariencia y flujo; si discrepan con [EXPERIENCE.md](EXPERIENCE.md), gana el contrato.

| Pieza | Qué muestra | Cómo se usa |
|---|---|---|
| [mockups/combustible-1.html](mockups/combustible-1.html) | `Combustible` sobre Cartografía Táctica: `Tramos` (con `Tramos incompletos` aparte), `Detalle completo` (comparación, cargas, `Reparto del tramo`, pieza de viaje partido, km estimados), `Detalle incompleto` (píldora y motivos, no comparable), `Sin referencia`, `Cargas`, `Capturar`, `Errores` (campos y fecha retroactiva), `Corregir` (foto y revisiones), `Tramo firme`, `Vista global` (rango por defecto de últimos 30 días y `Limpiar filtros` que vuelve a ese rango), `Rango inválido` (validación de fechas de Vista global), `Dueño (solo lectura)`, `Cargando`, `Vacío` y `Sin permiso`. | Referencia visual para `E04-S1`..`E04-S4`; cada estado trae su pie con requisitos. |
| [mockups/unidades-referencia.html](mockups/unidades-referencia.html) | Pestaña `Unidades` del administrador (`E09`) con el campo `Rendimiento de referencia (L/100 km)`: tabla con valores y `sin referencia`, alta, edición con autor/hora, quitar referencia, error de rango, guardado y carga. | Referencia visual para la parte de catálogo de `E04-S4`; solo habla en `L/100 km`. |

## System impact and deferred

### Cambios aplicados al sistema UX en esta corrida

Archivos tocados dentro de `_bmad-output/initiative-geokontrol/ux-system-geokontrol/`:

- **`EXPERIENCE.md`** (corregido lo obsoleto señalado por el PRD y ampliado para E04):
  - `Information Architecture`: fila `Supervisor` con superficies sin mapa a ancho completo; fila `Dueño` suma `Combustible (E04, solo lectura y vista global)` y ancho completo para superficies sin mapa; fila `Administrador` suma catálogos operativos y la referencia de rendimiento por unidad de `E04`. Se añaden las viñetas «Superficie Combustible (E04)» y «Dos unidades, dos pantallas (E04)» con captura independiente de viaje, comprobante opcional, marca de tanque lleno, corrección de carga, `incompleto`, `sin referencia` y km estimados.
  - `Voice and Tone`: ejemplos para `sin referencia`, `incompleto` y km estimados.
  - `Component Patterns`: píldora con `(reparto del tramo)`, variantes de estado de Combustible y viñeta de la superficie (`card-surface`, `data-table`, `detail-drawer`) con la captura independiente, la elección explícita de tanque lleno, la foto opcional y la tarjeta de contexto de flota separada.
  - `State Patterns`: `Permiso de rol denegado` ampliado para Combustible; `Métrica incompleta` ampliada a E04; nuevas filas `Sin referencia`, `Tramo abierto`, `Tramo en conciliación / firme`, `Carga en tramo firme` y `Captura de carga sin viaje`.
  - `Interaction Primitives`: detalle sin mapa debajo de la fila; captura/corrección en línea y en `detail-drawer`; foto en dos pasos sin perder la carga si falla.
  - `Key Flows`: `UJ-1` paso 3 corregido (ya no habla de «salidas de combustible encadenadas»: el viaje de carga es el viaje sin entregas de `E02` con una gasolinera del catálogo, sale y vuelve al centro de distribución y no se encadena con reparto) y paso 5 corregido (ya no dice «al regresar la unidad al almacén» ni captura odómetro: el supervisor captura en `Combustible` cuando lo decide, sin viaje previo, litros, costo MXN, marca de tanque lleno, hora de captura, foto y nota opcionales; corrección con autor y hora); paso 6 habla de regreso al centro de distribución. `UJ-2` ampliado con `Combustible` en la navegación del dueño, su vista global y el detalle de tramo con reparto del tramo, viaje partido, km estimados, `incompleto` y `sin referencia`, más la nota de que solo el `Administrador` fija la referencia en `L/100 km`.
- **`ux-system-geokontrol.md`** (resumen del sistema): arquitectura de información actualizada con Combustible y la decisión de ancho completo para superficies sin mapa; pregunta abierta sobre `E04` marcada como resuelta para esta épica.
- **`DESIGN.md`:** sin cambios; no se introdujeron tokens, colores, tipografías ni componentes visuales nuevos.

### Impacto aguas arriba / otros artefactos

- **`E09` (`ux-epic-catalogos-operativos/EXPERIENCE.md`, `ux-epic-catalogos-operativos.md` y `mockups/catalogos-1.html`):** alineado el 2026-12-15 con `E04`: el campo aparcado en `km/L` se reemplazó por `Rendimiento de referencia (L/100 km)`, columna `Referencia (L/100 km)`, rango `0.01..100.00`, dos decimales, `sin referencia` con `Sin captura` como último cambio, errores, ayuda, auditoría (`updatedByName · updatedAt`) y textos de `unidades-referencia.html`. `E09` conserva la administración del catálogo y `E04` la semántica y endpoints de la referencia; su patrón de catálogo y pin sigue vigente.
- **`E02`:** el mockup ya muestra `Combustible` en la barra lateral del supervisor; no requiere cambios. La parada de gasolinera del viaje de reparto sigue siendo de `E02` y `E04` no la exige.
- **Arquitectura/API:** el origen de unidades inactivas para los filtros históricos quedó resuelto por `AD-55` (`GET /api/v1/fuel/units`, contrato v1.1.0). El 2026-12-16 `AD-58` (contrato v1.2.0) acotó la ventana de `overview` y la lectura consistente; UX alineó `Limpiar filtros` y la validación de rango en `EXPERIENCE.md`, este documento y el mockup. Si producto los quiere, quedan declarados para arquitecto/Sofía ampliar DTOs con `correctedByName` en `FuelLoadSummary`, `tripNumber` en `FuelSegmentReason` y `frozenAt`/`isFrozen` en `FuelSegmentRef`; ninguno bloquea 4.4 porque la UX ya tiene camino de lectura con el contrato actual (etiquetas genéricas en listas, `correctedAt` y `GET /fuel/segments/:id`).

### Diferido (fuera de `E04`)

- Informe mensual, comparación multi-periodo y banda de `KR-2.1` (`E06`).
- Vista completa de viaje planeado contra real y presentación de la atribución en la ficha del viaje (`E08`).
- Captura de combustible en la app del operador: no existe y es non-goal (`E04-REQ-11`, `E03`).
- Búsqueda por texto, orden por columna y paginación de la tabla de unidades en `Vista global` (hoy 20–40 unidades caben; `overview` no pagina).
- Historial completo de versiones de comparación en pantalla (el contrato guarda versiones por tramo; la UI muestra la vigente y su versión/fecha; un historial visible sería otra pantalla).
- Edición de cargas por lote o eliminación de cargas: las cargas no se borran por diseño.

## Open questions

**Cerradas por el dueño el 2026-12-15 (aplicadas a [EXPERIENCE.md](EXPERIENCE.md) y a los mockups):**

- **OQ-UX-E04-01 — Periodo por defecto de `Vista global`:** **últimos 30 días**. Al entrar o abrir `/combustible/global`, `Desde` = fecha local de hoy − 29 días y `Hasta` = fecha local de hoy en `America/Mexico_City`; se envían como `from`/`to` a `overview`. El rango es editable, con máximo de 366 días calendario inclusivos, y `Limpiar filtros` limpia `Unidad` y vuelve a ese rango por defecto y consulta ese rango (actualizado el 2026-12-16 por `AD-58`; ya no lo vacía para consultar todo el histórico). Aplica igual para dueño y supervisor.
- **OQ-UX-E04-02 — Consumo agregado en la tabla `Por unidad`:** **sí**. Se agrega la columna `Consumo acumulado` con `FleetUnitFuelSummary.consumptionKmPerL` (agregado de todos los tramos completos de la unidad) y subtítulo `N completos · M incompletos` con `completeSegmentCount` / `incompleteSegmentCount`; si no hay tramos completos dice `Sin tramos completos`. El último tramo cerrado contra su referencia se conserva como columna principal. El agregado es un dato propio de la unidad y no se compara con la referencia ni con el promedio de flota.
- **OQ-UX-E04-03 — Alcance de `Vista global` para el supervisor:** **está bien ese alcance**. El supervisor conserva la pestaña `Vista global` completa (promedio de flota como contexto + tabla por unidad con último tramo y consumo acumulado + `Tramos incompletos` aparte), en solo lectura del contexto; no captura ni corrige desde ahí.
- **OQ-UX-E04-04 — Hora de la carga futura:** **no se restringe**. `Hora de la carga` sigue opcional, con `Ahora` por defecto; se acepta una hora posterior a la captura sin tope superior en la UI (solo se rechaza una anterior, `INV-18`/`FUEL_LOAD_RETROACTIVE`).

**Decisión del dueño del 2026-12-16 (`AD-58`, contrato E04 v1.2.0, ADR `docs/decisions/adr-overview-combustible-ventana-acotada-y-lectura-consistente.md`):**

- **Ventana de `Vista global`:** sin `from`/`to`, `GET /api/v1/fuel/overview` usa los últimos 30 días calendario en `America/Mexico_City` (`from` = hoy − 29, `to` = hoy) y devuelve el rango efectivo en `filters`; con `from`/`to` exige ambos extremos, `from <= to` y un máximo de 366 días calendario inclusivos, respondiendo `400 VALIDATION_ERROR` con `fields.from`/`fields.to` si falta un extremo, se invierte el rango o se excede el máximo. El DTO `FleetFuelSummary` no cambia y el histórico multi-periodo sigue en `E06`.
- **`Limpiar filtros`:** en `Vista global` limpia `Unidad`, restaura `Desde` = hoy − 29 días y `Hasta` = hoy en `America/Mexico_City` y consulta ese rango; ya no vacía las fechas ni consulta todo el histórico. La UI muestra `Indica Desde y Hasta.` (falta un extremo), `La fecha Desde no puede ser posterior a Hasta.` (`Desde > Hasta`) y `El rango no puede exceder 366 días calendario.` (rechazo del API) en la franja `danger` de filtros; con ambas fechas vacías y `Aplicar filtros` vuelve al rango por defecto. Se mantienen las unidades: `km/L` en `Combustible` y `L/100 km` en el catálogo del administrador. Aplicado en [EXPERIENCE.md](EXPERIENCE.md), `mockups/combustible-1.html` (estado `Rango inválido`) y `deferred-work.md`.

No quedan preguntas abiertas para el dueño. El 2026-12-15 UX cerró los huecos de contrato con decisiones de conducta (filtros con inactivas etiquetadas, `correctedByName` no mostrado en listas, `tripNumber` genérico en listas y resuelto por `trips[]` en detalle, firmeza consultada con `GET /fuel/segments/:id`, coherencia con DTOs) y alineó `E09` a `L/100 km`. El origen de unidades inactivas para los filtros históricos quedó resuelto por `AD-55` (`GET /api/v1/fuel/units`); el 2026-12-16 se alinearon `Limpiar filtros` y la ventana de `Vista global` con `AD-58` (últimos 30 días por defecto, máximo 366 días calendario inclusivos, errores de validación documentados). Siguen pendientes, para arquitectura/Sofía, solo las ampliaciones opcionales de DTOs con `correctedByName`, `tripNumber` o `frozenAt`/`isFrozen` en `FuelSegmentRef`, que no bloquean 4.4 porque el contrato actual ya ofrece un camino de lectura.
