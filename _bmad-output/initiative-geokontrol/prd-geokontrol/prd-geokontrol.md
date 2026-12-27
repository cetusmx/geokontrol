---
title: "Geokontrol — PRD de la iniciativa"
template: prd
label: "Initiative PRD"
version: 1.8.0
description: "Outcomes, guardrails and the epic map for work with several capabilities."
not_for: "Multi-initiative programs (`prd-program`); one capability's detailed requirements (`prd-epic`); deciding whether to build (`opportunity`) or writing down why (`brief`); a hobby project, or an idea to try before committing (`prototype-plan`); a regulated or contracted baseline (`srs`); what a business signs for when the builder is a separate party (`brd`)."
agents: [bmad-agent-pm]
facilitation_order: [problem-and-users, journeys, scope-and-non-goals, okrs, invariants, shared-nouns-and-seams, capabilities-matrix, epic-map, deferred-decisions-and-risks]
guidance: C:/Users/rodro/Documents/workspace/Proyectos-Spec-Driven/BMAD/Geokontrol/.agents/skills/bmod-method/doc-templates/guidance-method.md
rubric: C:/Users/rodro/Documents/workspace/Proyectos-Spec-Driven/BMAD/Geokontrol/.agents/skills/bmod-method/doc-templates/rubric-planning.md
forbid_id_prefixes: [FR, REQ]
lint: uv run "{project-root}/_bmad/method/scripts/spec_lint.py" "{doc}"
status: final
created: "2026-12-05"
updated: "2026-12-25"
view: offer
mode: freeform
sources:
  - "_bmad-output/brief-geokontrol/brief-geokontrol.md (Product Brief, status final)"
  - "AGENTS.md (contexto del repo: greenfield BMAD, stack y restricciones no obvias)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/prd-epic-entrega-firmada/prd-epic-entrega-firmada.md (v1.0.1, deltas de Changes to the parent y cierre de OQ-6, 2026-12-25)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md (accepted-with-open-items, 2026-12-25)"
---

<!-- The template, from .agents\skills\bmod-method\doc-templates\template-prd.md. -->

<!-- purpose: The contract several epics build under: what the work is for, how success is graded, what none of them may break, and how it splits. People, architects and coding agents read it in ten to fifteen minutes. -->

<!-- stance: This document stays thin. Sort every detail by how far a change to it would reach: what several epics must agree on belongs here, and what touches one epic is saved for that epic and kept out of every other section. In the read-back, before any section is worked, propose provisional epics — the cohesive capabilities in the journey the user just walked, each a name and a line — and let the user confirm or reshuffle them; they stay open while scope, OKRs, invariants and seams settle and are finalized second-to-last in the Epic map. From then on, when the user gives a detail that belongs to one epic, never turn it away and never expand it here: write it in their words under that epic's `Saved for this epic` in the Epic map and say where it went. When only one capability comes out, or the user says this is for one epic, say so and offer `prd-epic` in its place. When the capabilities share no outcome, invariant or noun, say this looks like more than one initiative and ask which to take first, or offer `prd-program` when they belong together under one multi-initiative program. Journeys are captured, not authored: the user narrates and you structure. Stop when the document is ready to slice; going deeper is each epic's job. -->

<!-- opening: Whether this is a new product or a change to an existing one, which decides how much of what exists the document must respect. The brain dump runs uninterrupted: why this exists, who it is for and the rough arc from start to finish, with any brief, research, notes or code to read. -->

<!-- inputs: Under a program, read its `prd-program` first and ask only for what differs here. For a change to an existing product, read the code or its architecture document before asking anything it answers. A business requirements document among the sources: keep its ids. Only the user knows who it is for, what is out and what success looks like. -->

<!-- writing: Outcomes, capabilities and guardrails, not granular behavior (`FR` and `REQ` belong in each epic's `prd-epic`, never here). Global ids (`OKR-N`, `INV-N`, `CAP-N`, `UJ-N`, `OQ-N`, and `E01`, `E02` for epics) carry a short bold handle where defined. Write invariants in EARS Ubiquitous/Unwanted syntax and follow `guidance-method.md` ASD-STE100 rules across prose. Shape cues: Problem and users half a page, an epic three to five lines. Padding to look thorough is the failure. -->

<!-- done when: The document is ready to slice, not complete: the OKRs are agreed, each with its three bands and how production measures it; the invariants and shared nouns are settled enough that the first epic will not corner the second; the Capabilities Matrix maps every `CAP-N` to owning `E01..` epics and `OKR-N` targets; every decision put off names the epic or person who will make it; the epic map is agreed and the first epic is chosen. The user remembers making every decision in it, and nothing was invented to fill a section. -->

# Geokontrol — PRD de la iniciativa

## Table of Contents

- [Problem and users](#problem-and-users)
- [Journeys](#journeys)
- [Scope and non-goals](#scope-and-non-goals)
- [OKRs](#okrs)
- [Invariants](#invariants)
- [Shared nouns and seams](#shared-nouns-and-seams)
- [Capabilities Matrix](#capabilities-matrix)
- [Epic map](#epic-map)
- [Deferred decisions and risks](#deferred-decisions-and-risks)

## Problem and users
<!-- Half a page at most. One line on who reads this and the inputs it builds on, with where they live. Then the problem and who has it, what this is, why it matters, and why now when timing matters; and who it serves, with their jobs, and the non-users when the boundary is not obvious. Ask who has the problem worst and what it costs them. -->

Lo leen los arquitectos, Sofía (product owner) y quien construya cada épica. Se apoya en el [brief del producto](../../brief-geokontrol/brief-geokontrol.md) y en `AGENTS.md`; no repite el argumento de negocio, lo fija para trocearlo.

La ferretería mueve su reparto sin medición objetiva: 20 unidades, 20 operadores y unos 40 viajes diarios de uno a tres pedidos, en un radio de 100 km que mezcla ciudad, poblados satélite y carretera sin cobertura. Hoy no existe registro ni cronometraje de viajes ni de combustible. Nadie vigila una salida ni cuestiona cuánto duró, la empresa percibe abuso del vehículo y no sabe si de noche está guardado en el corralón.

Cinco preguntas quedan sin respuesta, y las tres primeras son las del brief:

- **Tiempo:** el viaje se planea con duración estimada, calculada al capturar el pin en presencia del cliente; se registra la hora real de arribo y salida; se compara lo real contra lo estimado, con el tráfico del día como diferencia esperada.
- **Desvío:** se planea la geometría de la ruta; se graba la trayectoria; se detecta cuánto se salió del corredor y por dónde.
- **Combustible:** se registran litros, costo y marca de tanque lleno; se atribuyen por viaje; se comparan contra la referencia de la unidad y contra su historial.
- **Presencia:** se define el horario en que la unidad debe estar guardada; se detectan las salidas de la geocerca del corralón.
- **Responsabilidad:** la asignación fija quién respondió por el viaje, con qué unidad y qué pedidos, y el viaje conserva su evidencia.

Geokontrol es el sistema que convierte cada viaje en un registro verificable de lo planeado contra lo ocurrido: fija el punto de entrega una vez, arma el viaje con ruta y tiempo estimado, registra lo que pasa en el camino y conserva la evidencia. Importa porque sin ese registro la gerencia confunde un problema de ruta con un problema de conducta, y castiga a la persona equivocada.

**Quién lo usa**

- **Dueño (gerencia):** decide por percepción y quiere abrir un viaje de la semana pasada y ver qué pasó.
- **Supervisor de despacho:** arma unos 40 viajes al día, asigna, registra combustible, administra los dispositivos y hoy no tiene con qué seguir nada.
- **Operador:** recibe la hoja de ruta, entrega y recaba la firma. Es el usuario más expuesto y su adopción decide si hay datos.
- **Cliente final:** nuevo en v1. No pide ni rastrea, pero firma la recepción en el dispositivo del operador.

**No usuarios:** el cliente no hace pedidos ni consulta el estado por el sistema, y el cobro sigue en el ERP.

**Quién sufre más, y por qué hoy no se puede contestar**

La pregunta por el dolor comparado no tiene respuesta con la información actual: desvío, combustible y tiempo son invisibles, y nadie puede jerarquizar lo que nunca ha visto. Eso no es una falla del cuestionario, es el problema mismo. Si la empresa pudiera ordenar estas cinco por lo que le duelen, no necesitaría el sistema. La prioridad sale de la exposición y de la dependencia entre capacidades, no del recuerdo.

## Journeys
<!-- The few end-to-end flows, UJ-N, each with a named person, where they start, what they get, and the steps between at the level of capabilities, with the epic that carries each step. No screens, filters or error messages, which belong to the epics. Structure them from the user's own telling and confirm. diagram: a flowchart for a journey that branches or passes between people or systems, in place of walking it in prose. -->

### UJ-1 — Del pedido a la entrega firmada

Capturado del relato del usuario y confirmado en conversación.

1. **Vendedor.** Cierra la venta en el ERP y abre Geokontrol con el folio del ticket. Registra cliente, domicilio y fecha aproximada de entrega. (E01)
2. **Vendedor, con el cliente presente.** Coloca el pin en la ubicación que el cliente señala; el sistema calcula el tiempo estimado en ese momento. Es el paso de mayor peso del recorrido y se hace delante del cliente. (E01)
3. **Supervisor.** Asigna el pedido a un operador y decide cuántos pedidos van en el viaje. La asignación fija quién responde por el viaje. (E02)
4. **Supervisor, antes de salir.** Registra la salida a cargar combustible cuando la carga se requiere; no hay periodicidad, porque un tanque lleno alcanza para uno o varios viajes. Esa salida es un viaje propio: sale del centro y vuelve a él. (E04)
5. **Operador.** Recorre los puntos y entrega. En cada parada el cliente firma digitalmente la recepción de conformidad: la firma captura trazo y nombre de quien recibe, con rol o parentesco y nota opcionales; la identidad del operador sale del viaje y no de la credencial del teléfono. (E03)
6. **Operador.** Si el pedido va incompleto, agrega una nota de faltantes y el cliente firma igual: la nota queda amarrada a la firma y ampara lo pendiente; sin firma no se guarda evento de entrega. (E03)
7. **Supervisor.** Captura la carga de combustible cuando lo considera, con litros, costo, marca de tanque lleno y comprobante fotográfico opcional; no exige un viaje previo. (E04)
8. **Sistema.** Cierra el viaje al detectar el regreso de la unidad al corralón. El supervisor puede cerrarlo a mano cuando el localizador se quedó sin datos, y puede revisar cualquier viaje en cualquier momento. El operador puede señalar el regreso desde la app para sugerir el cierre, pero el cierre efectivo sigue siendo automático de `E05` o manual del supervisor. (E03, E05)

### UJ-1a — Cuando el operador no lleva teléfono

Variante de UJ-1, aceptada como excepción.

1. El viaje se asigna igual y el localizador registra la posición y la hora. (E02, E05)
2. No hay eventos en campo: la entrega no se firma en el dispositivo.
3. Al regreso, cuando no hubo teléfono o el teléfono falló, el supervisor captura los eventos con fotografía obligatoria del documento firmado por el cliente. (E03)
4. El viaje se cierra con la evidencia marcada como capturada en mostrador, no en campo, con canal `mostrador` y tipo `foto_documento`, dentro de la ventana hasta el congelamiento del veredicto de `E05`; el dueño y el supervisor la consultan en solo lectura. (E03)

### UJ-2 — La consulta del dueño

Capturado del relato del usuario; es el recorrido que sostiene OKR-1.

1. **Dueño.** Abre una unidad y elige un viaje de la semana pasada; el supervisor puede recorrer la misma vista en solo lectura. (E05)
2. **Dueño.** Ve el tiempo planeado contra el real y cuánto se salió del corredor. (E08)
3. **Dueño.** Ve el combustible que se le atribuye, marcado como reparto del tramo. (E04, E08)
4. **Dueño.** Compara ese viaje con el periodo anterior, sin pedirle el informe a nadie: ve el informe mensual generado sin trabajo manual con la vista por unidad y flota, la cobertura de muestra, los viajes no comparables separados con su motivo y el registro de decisiones de gerencia para medir el efecto en el periodo siguiente; el supervisor recorre la misma vista en solo lectura. (E06)

## Scope and non-goals
<!-- Crisp bullets, settled before the metrics and seams drift: in now; later, each with what would bring it in; and never, what this is not and will not become, so no epic adds the nearby thing. Ask what a builder or a stakeholder would assume is in and is not, and which request the user expects in the first review and will turn down. When the work changes an existing product, add a table of what stays as it is, what changes, what is added and what must not change, and ask what users of the current product rely on that nobody wrote down. Then weigh the epic map against the team and the date: when it looks ambitious, say so in your own words, name the epics that could wait and why, and make the case for a first release small enough to finish, test fully and win with. Press hardest on an idea being tested and ease off where a mandate or regulation fixes the scope. The call is the user's: what they keep stays. Headless, list the candidates as an open question and cut nothing. -->

**Dentro de v1**

- Captura del pedido en presencia del cliente: folio del ERP, cliente, domicilio, fecha y pin validado. El pin se captura una sola vez.
- Tiempo estimado calculado al capturar el pin, como referencia del viaje.
- Asignación de uno o varios pedidos por viaje, con operador y unidad; la asignación fija quién responde por el viaje.
- Hoja de ruta con estados, nota de faltantes, evidencia y cola offline.
- Firma digital del cliente en el dispositivo del operador. El cliente final sí interactúa con el sistema en v1.
- Tres modalidades de rastreo, mezclables entre unidades: teléfono, localizador instalado, o ambos.
- Mapa en vivo de toda la flota en una sola pantalla, para supervisor y dueño.
- Jornada de la unidad: sus viajes del día, uno abierto a la vez, su combustible, su salida del corralón y su telemetría en una línea de tiempo.
- Aviso de tiempo excedido y de salida del corredor.
- Registro de salidas a cargar combustible y captura de cargas con litros, costo y marca de tanque lleno.
- Comparación planeado contra real por viaje y por pedido, y comparación entre periodos.
- Verificación de que la unidad está guardada en el corralón fuera de horario.
- Cierre automático del viaje al regresar al corralón, con cierre manual del supervisor.

| Modalidad | Qué aporta | Qué no aporta |
|---|---|---|
| Teléfono del operador | Posición mientras la app vive, estados y firma | Presencia si el teléfono se queda atrás o se apaga |
| Localizador en la unidad | Posición, ignición y energía independientes del operador | Firma del cliente |
| Ambos | Redundancia y contraste entre fuentes | Duplicación que la ingesta debe resolver |

La elección de componentes —localizador, puente de protocolo y normalizador en el backend— y su contrato se tratan en la arquitectura, no aquí; la cadena ya elegida queda en el [registro de decisiones técnicas](../../architecture-geokontrol/decisiones-tecnicas.md). Este PRD solo fija la promesa: una unidad se puede rastrear sin depender de la voluntad del operador, y el resto del sistema no distingue de dónde vino el punto.

**Después de v1** — propuesta del PM, para corregir

- Portal o aviso al cliente final: cuando el cliente pida seguir su entrega sin llamar.
- Flotas subcontratadas o personal tercerizado: cuando la empresa deje de operar su propio reparto.
- Optimización automática de la asignación: cuando haya historial suficiente para proponer sin supervisión.
- Venta a otra distribuidora con datos separados: cuando la primera operación esté estable y medida.

**Nunca** — propuesta del PM, para corregir

- Cobro y facturación: viven en el ERP y no se replican aquí.
- El sistema no asigna solo: propone, y el supervisor decide.

**Riesgo de alcance, aceptado**

Ocho épicas, dos fuentes de telemetría y una app que opera sin datos es más que un primer lanzamiento cómodo. La decisión del usuario es que el MVP es todo lo listado: no se recorta ninguna épica. Queda como riesgo aceptado, no como discusión abierta. Con el alcance fijo, la única palanca que queda es el orden, y por eso la primera épica importa: define qué se puede mostrar antes y qué sigue esperando por ella.

**Cierre único, métrica que espera**

Hay un solo cierre operativo, y la métrica espera a que la telemetría se reconcilie. Los puntos son del equipo, no del cierre: un viaje cerrado acepta puntos atrasados y recalcula su veredicto de continuidad. Pasado el plazo de reconciliación, el veredicto pasa a incompleto y el viaje queda fuera de la comparación; el plazo se fija en OQ-10.

## OKRs
<!-- What the delivery must prove, graded before anything is built. Ask what the user wants shown or proven when this ships, and who will judge it, in a message that proposes nothing, so their answer is not anchored on yours. Once they have answered, propose the key results with all three bands filled in, grounded in this domain and in what the journeys and epics suggest, each marked as your proposal for the user to react to and sharpen: most people freeze when asked for graded numbers from a blank page. A key result is a business outcome, or a quality the product must show, such as speed, reliability, accuracy, cost or adoption. One to three objectives, each an outcome in a sentence, with its key results in a table: OKR-N, the measure, where it stands today when known, then a column for each of three bands, Passable (the floor to ship: below it the release is held or rolled back), Good (the target for this delivery) and Excellent (the long-horizon stretch, which shows where the design must leave room), how production will measure it and when it is read, and the epics that move it. No key result stands until it names how it will be measured; one nobody can measure is cut or becomes an open question. A band the user has not reacted to stays tagged as yours. Press when the three sit so close they are one target, when Passable is where things already stand, or when every key result counts output shipped and none counts what changed for the user. Then the counter-metrics, each naming the key result it keeps honest. Done when the user could grade the finished delivery Passable, Good or Excellent from this table alone. -->

El dueño es el juez. La expresión que busca no es entusiasmo: es tranquilidad al saber que puede responder por cualquier viaje sin llamar a nadie, y que sus decisiones de costo se apoyan en una comparación que se produce sola. "Control total" y "100%" no se pueden calificar; se convierten en números verificables en las tablas siguientes.

**OKR-1 — Responder sin llamar a nadie**

El dueño abre un viaje de la semana pasada y sabe si tardó de más, si se desvió y cuánto combustible consumió.

| ID | Key result | Hoy | Passable | Good | Excellent | Cómo se mide | Épicas |
|---|---|---|---|---|---|---|---|
| KR-1.1 | Tiempo para responder qué pasó en un viaje | Imposible sin llamar | ≤ 10 min | ≤ 2 min | ≤ 30 s | Prueba cronometrada sobre cinco viajes al azar, semanal | E05, E08, E06 |
| KR-1.2 | Viajes con telemetría y eventos completos | 0 % | 70 % | 90 % | 98 % | Veredicto de continuidad al cierre, mensual | E02–E05 |

**OKR-2 — Convertir el gasto en una comparación**

La empresa deja de mirar consumos aislados y compara periodos y unidades contra su propia referencia.

| ID | Key result | Hoy | Passable | Good | Excellent | Cómo se mide | Épicas |
|---|---|---|---|---|---|---|---|
| KR-2.1 | Comparación mensual de consumo por unidad contra su referencia, sin trabajo manual | No existe | Una unidad, un mes | Todas las unidades con rastreador | Todas las unidades, todos los meses, con atribución por viaje | Informe que genera el sistema, mensual | E04, E06 |
| KR-2.2 | Decisiones tomadas a partir de la comparación, con efecto medido en el periodo siguiente | No hay dato del que decidir | Una decisión documentada | Tres decisiones con efecto medido | El efecto se sostiene dos periodos | Registro de decisiones de gerencia, trimestral; efecto = una métrica nombrada por decisión, con antes y después del periodo siguiente | E06 |

E06 califica `KR-2.1` por el informe mensual automático con fecha/hora de generación y `KR-2.2` por el registro trimestral de decisiones con métrica nombrada y valores antes/después; la cobertura de muestra del informe es la contramétrica visible de viajes no comparables.

**OKR-3 — Ninguna unidad fuera de vista**

El dueño sabe dónde está cada unidad ahora, y si estaba donde debía estar anoche.

| ID | Key result | Hoy | Passable | Good | Excellent | Cómo se mide | Épicas |
|---|---|---|---|---|---|---|---|
| KR-3.1 | Unidades con mecanismo de localización reportando | 0 % | 80 % | 95 % | 100 % | Estado diario del dispositivo | E05, E07 |
| KR-3.2 | Noches con la unidad registrada en el corralón a la hora esperada | Desconocido | 90 % | 98 % | 100 % | Cruce de la geocerca del corralón, diario; el horario y su tolerancia se fijan en OQ-12 | E05, E07 |

**Contramétricas** — cada una vigila el key result que podría falsearse

| Contramétrica | Vigila | Qué delata |
|---|---|---|
| Viajes cerrados a mano por el supervisor | KR-1.1 | Si casi todos se cierran a mano, la respuesta de dos minutos es una ficción |
| Viajes marcados sin telemetría | KR-2.1 | Si son muchos, la comparación se hace sobre una muestra sesgada |
| Unidades que reportan con huecos | KR-3.1 | Un dispositivo que reporta no es un dispositivo que sirve |

Las bandas son propuestas del PM, sin reacción del usuario todavía.

**Objetivo prioritario:** OKR-1, respondido por el dueño. Es el que decide qué épica va primero.

## Invariants
<!-- Binary pass or fail rules inherited by every epic, written in EARS Ubiquitous or Unwanted syntax: `- **INV-N — <short handle>:** <Subject> shall <rule>.` or `- **INV-N — <short handle>:** IF <unwanted condition>, THEN <Subject> shall <response>.` Coach it as a workout: ask what must always or never hold before you propose any, and never open with a drafted list. A quality that can be better or worse is an OKR, not an invariant: when it also needs a floor, the invariant cites the OKR by handle and id and takes its Passable band, so each number lives in one place. No generic non-functional list. A rule from a `brd` or a parent document keeps its id. -->

Propuesta del PM, armada con las decisiones de la conversación y con las restricciones de `AGENTS.md`. Ninguna épica puede saltarse una.

**Fuente y tiempo**

- **INV-1 — Fuente declarada:** El sistema shall registrar en cada punto de telemetría la fuente que lo produjo.
- **INV-2 — Hora por fuente:** El sistema shall fechar cada punto con la hora del localizador o, si no lo hay, con la del teléfono corregida contra el servidor.

**El viaje**

- **INV-3 — Aviso de arranque:** IF un viaje sale sin primer punto de telemetría, THEN el sistema shall avisar al supervisor y registrar su decisión con autor y hora.
- **INV-4 — El arribo no mueve el estado:** IF el sistema detecta un arribo por geocerca, THEN el sistema shall registrarlo como evidencia sin cambiar el estado del pedido.
- **INV-5 — Cierre trazable:** El sistema shall cerrar un viaje al regreso al corralón o al cierre manual del supervisor, registrando quién y cuándo.
- **INV-6 — Puntos atrasados sin ruido:** IF llega un lote de puntos atrasados, THEN el sistema shall insertarlos por su hora de origen sin tocar la posición viva ni disparar alertas.

**La medición**

- **INV-7 — Consumo como reparto:** El sistema shall mostrar la atribución por viaje como reparto dentro del tramo entre cargas, nunca como medición directa.
- **INV-8 — Evidencia con canal:** El sistema shall marcar cada evento de entrega con su canal de captura y el tipo de evidencia que lo respalda.
- **INV-9 — Métrica incompleta marcada:** El sistema shall marcar toda métrica calculada sobre telemetría incompleta y no mostrarla como comparable a una completa.

**Con lo que el sistema no habla**

- **INV-10 — Ruta planeada intacta:** IF llega un punto de la trayectoria real, THEN el sistema shall guardarlo aparte sin modificar la ruta planeada del viaje.
- **INV-11 — Ruteo solo por el backend:** Solo el backend shall consultar el servicio de ruteo.
- **INV-12 — Pin capturado una vez:** El sistema shall persistir las coordenadas de un punto de entrega una sola vez, sin volver a geocodificarlas en cada despacho.
- **INV-13 — ETA y alertas en el backend:** El backend shall calcular el tiempo estimado y las alertas de demora, nunca el dispositivo.
- **INV-14 — Cola offline:** El dispositivo shall encolar puntos y eventos sin conexión y sincronizarlos al recuperarla.
- **INV-15 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de una sola empresa.

**Lo que no se puede reescribir**

- **INV-16 — Firma inmutable:** El sistema shall permitir corregir una firma solo mientras se captura, nunca después de guardada.
- **INV-17 — Punto de telemetría inmutable:** El sistema shall no permitir editar ni borrar un punto de telemetría ya almacenado.
- **INV-18 — Sin fechas retroactivas:** El sistema shall no permitir registrar una carga ni un cierre con fecha anterior a su captura.
- **INV-19 — Se corrige la persona, no la unidad:** IF se corrige la tripulación de un viaje, THEN el sistema shall aceptarlo solo si la unidad no cambia, con autor, hora y valores.
- **INV-20 — Retención de telemetría:** El sistema shall conservar cada punto de telemetría al menos tres años desde su captura, sin eliminarlo antes.

<!-- INV-21 retirada el 2026-12-08 por decisión del dueño: cada viaje sale y vuelve al centro de distribución, así que no existe la cadena de viajes que la regla suponía. -->

## Shared nouns and seams
<!-- A table of the five to fifteen nouns more than one epic touches: what each is, its major states, and which system holds its record. Draft it from what the user has said and ask which are wrong, missing or owned elsewhere; a noun only one epic uses is left to that epic. diagram: er, when three or more of the nouns relate; state, for a noun whose lifecycle several epics move. Then the seams: each system or contract outside this work that it touches, what crosses, and who owns the other side. diagram: flowchart of those systems and what moves between them. -->

Borrador del PM a partir de lo hablado. Un sustantivo que solo use una épica no está aquí.

| Sustantivo | Qué es | Estados principales | Dónde vive el registro |
|---|---|---|---|
| **Empresa** | El dueño de la operación; delimita todo lo demás | — | Base relacional |
| **Cliente** | Quien recibe y firma; atributo del pedido, nunca llave; conserva historial de puntos de entrega verificados | — | Base relacional |
| **Unidad** | El vehículo de reparto; guarda su rendimiento de referencia en litros por 100 km | disponible, en viaje, en corralón, fuera de servicio | Base relacional |
| **Dispositivo** | El teléfono del operador (credencial propia de `E03`, sin cuenta de operador) o el localizador instalado | vinculado, reportando, sin reporte | Base relacional; el puente de protocolo solo traduce |
| **Mecanismo de localización** | Vínculo entre la unidad y su dispositivo | teléfono, localizador, ambos | Base relacional |
| **Usuario** | Vendedor, supervisor, dueño o administrador (web con sesión) y operador (móvil sin sesión, AD-5) | activo, inactivo | Base relacional |
| **Pedido** | La venta que hay que entregar; uno o más por parada y más de uno por folio en entregas parciales | capturado, asignado a una parada, entregado, entregado con nota, devuelto, cancelación solicitada, cancelado | Base relacional |
| **Envío** | Uno o varios pedidos con el mismo pin de destino; unidad del listado de despacho y parada antes de asignarse a un viaje | pendiente, asignado a un viaje | Base relacional |
| **Punto de entrega** | El pin verificado del cliente | — | Base relacional |
| **Viaje** | La salida de una unidad con cero o más paradas; empieza y termina en el centro de distribución y no se encadena con otro | asignado, en curso, cerrado, cancelado | Base relacional |
| **Parada** | Un punto de entrega dentro de un viaje, con uno o más pedidos | pendiente, arribada, atendida | Base relacional |
| **Parada de comida** | Bloque de una hora dentro de la secuencia de un viaje; no tiene pin ni entra al ruteo | — | Base relacional |
| **Gasolinera** | Punto de carga con pin y nombre, en catálogo propio que administra el administrador | activa, inactiva | Base relacional |
| **Almacén** | Punto de carga secundario con pin, nombre y tiempo de carga propio (30 min por defecto, configurable), en catálogo que administra el administrador | activo, inactivo | Base relacional |
| **Evento de entrega** | El acto de entregar un pedido: firma o fotografía del documento firmado, nota de faltantes, canal y tipo de evidencia; uno por pedido, solo adición | capturado en campo, capturado en mostrador | Base relacional, inmutable |
| **Punto de telemetría** | Una lectura de posición de una unidad | almacenado, inmutable | Series temporales |
| **Veredicto de continuidad** | El juicio sobre si la telemetría y los eventos de un viaje alcanzan para medirlo | completo, incompleto, excluido | Backend; se recalcula al reconciliar |
| **Carga de combustible** | Litros, costo, marca de tanque lleno y comprobante opcional de una carga | — | Base relacional |
| **Tramo de consumo** | El intervalo entre una carga llena y la siguiente; acumula las parciales intermedias | abierto, cerrado | Base relacional |
| **Geocerca** | Corredor de ruta, radio de parada y corralón | — | Base relacional |
| **Alerta** | Tiempo excedido, salida de corredor o arranque sin telemetría | abierta, atendida | Base relacional |

**Pivotes del modelo**

- **Unidad:** pivote de la operación. Todo lo que se vigila cuelga de ella: viajes, telemetría, combustible y corralón. Es el ancla de la evidencia.
- **Punto:** pivote de la entrega. Agrupa los pedidos que se resuelven en una visita, y manda sobre el pedido: un cliente puede tener varios pedidos en la misma dirección, y el viaje debe resolverlos de una vez.
- **Pedido:** registro comercial con folio. Sobrevive al viaje y a la unidad, y no cambia cuando cambia la tripulación. Un mismo folio del ERP puede respaldar varios pedidos activos en entregas parciales; el folio puede corregirse por error de captura, pero un error en la ubicación exige cancelar el pedido y capturar uno nuevo.
- **Cliente:** atributo, nunca llave. Un cliente puede tener varias obras en direcciones distintas, y juntarlas en una parada manda la unidad a la dirección equivocada.
- **Tripulación:** operador, vehículo y hasta cinco ayudantes del catálogo. El ayudante es una atribución del viaje, no un usuario con cuenta. Se corrige la persona sin cambiar la unidad ([INV-19](#invariants)).

La unidad no puede ser la llave del pedido: el pedido existe antes de que se le asigne unidad, y sigue existiendo si el viaje se corrige. Si la llave fuera la unidad, corregir la tripulación cambiaría la identidad del pedido.

**Costuras**

| Sistema | Qué cruza | Quién manda |
|---|---|---|
| ERP de la empresa | Folio de la venta | El administrador del ERP en la empresa; Geokontrol lo guarda como clave (no única por entregas parciales) y no lo replica |
| Google Maps Platform | Captura del pin y mapas | Google para el mapa; Geokontrol para el pin ya validado |
| Servicio de ruteo autoalojado | Ruta, distancia y tiempo estimado | El proveedor, que opera el servidor; solo el backend lo consulta |
| Puente de protocolo del localizador | Posiciones binarias decodificadas | El proveedor del localizador; no es fuente de verdad |
| Teléfono del operador | Hoja de ruta, eventos de entrega con firma, puntos GPS de respaldo y señal de cierre sugerido | Geokontrol en cuanto se sincroniza; la app usa credencial de dispositivo y no calcula ETA ni consulta OSRM |
| Canal de aviso fuera del tablero | Mensajes al supervisor | Por decidir en OQ-7; si entra un proveedor externo, él responde por la entrega |

## Capabilities Matrix
<!-- Map durable product capabilities (`CAP-1`, `CAP-2`, ...) to shippable delivery epics (`E01`..) and `OKR-N` targets using table columns `| ID | Capability | Owning Epics | OKRs Moved |`. Support 1:1, 1:many (e.g., an MVP epic plus a later hardening epic sharing one `CAP-N`), and many:1 mappings so epics stay shippable while capabilities stay durable. -->

| ID | Capability | Owning Epics | OKRs Moved |
|---|---|---|---|
| CAP-1 | Captura del pedido con punto verificado | E01 | KR-1.1 |
| CAP-2 | Agrupación por punto y asignación de paradas | E02 | KR-1.1 |
| CAP-3 | Ejecución de la entrega con firma y evidencia | E03 | KR-1.2 |
| CAP-4 | Rastreo de la unidad con fuente variable | E05 | KR-1.2, KR-3.1 |
| CAP-5 | Vigilancia del vehículo: tiempo, corredor y corralón | E05 | KR-1.1, KR-3.2 |
| CAP-6 | Atribución de combustible por tramo y por viaje | E04 | KR-2.1 |
| CAP-7 | Administración de dispositivos y su salud | E07 | KR-3.1 |
| CAP-8 | Comparación histórica entre periodos | E06 | KR-1.1, KR-2.1, KR-2.2 |
| CAP-9 | Vista operativa: mapa en vivo y jornada de la unidad | E05 | KR-1.1, KR-3.1 |
| CAP-10 | Comparación planeado contra real de un viaje | E08 | KR-1.1 |
| CAP-11 | Administración de catálogos operativos (unidades, operadores, ayudantes, gasolineras, almacenes) y parámetros de despacho | E09 | — (habilita KR-1.1/KR-1.2) |

E05 sostiene tres capacidades y mueve cuatro key results: es la más pesada y la que concentra el riesgo. CAP-10 es la promesa central —"responder sin llamar a nadie"— y por eso tiene épica propia.

## Epic map
<!-- Proposed provisionally in the read-back and confirmed here once scope, OKRs, invariants, seams, and Capabilities Matrix settle. The epics are this initiative's shippable vertical slices, taken from the journey the user walked: each is something a person could see working by itself. When describing one takes an "and" that joins two things which each stand alone, it is two. Put a split the user brings to the same test. Each gets a `### E01: <Name>` heading, then three to five lines: the `CAP-N` IDs it owns, what it delivers and for whom, one outcome someone could check when it is done, the `OKR-N` IDs it moves, and what it needs from another epic. No requirement list. Under it, `Saved for this epic:` holds the single-epic details the user gave, in their words, one line each. Name the epic to take up first and why, and ask which the user is least sure of. Done when the user would defend the split and the first epic is chosen. -->

### E01: Pedido con pin verificado

**CAP-1.** Lo usa el vendedor, con el cliente delante. Entrega el pedido con folio, cliente, domicilio, fecha y pin validado, y devuelve el primer tiempo estimado.
**Se comprueba:** un pedido queda registrado y muestra su tiempo estimado, capturado una sola vez.
**Mueve:** KR-1.1. **Sin dependencias.**
**Guardado para esta épica:** el pin se valida contra la red vial, dentro del radio y cerca de una vía transitable desde el centro de distribución configurado por el administrador; si la obra no tiene acceso directo, se ancla el punto de acceso; el cliente conserva un historial de puntos de entrega verificados para reutilizar ubicaciones en compras siguientes sin re-fijar el pin, y mover el pin de un domicilio guardado antes de guardar actualiza ese punto sin alterar pedidos históricos; al capturar, el vendedor ve aviso si el cliente tiene envíos previos del mismo día y puede vincular los que vayan al mismo punto como entrega conjunta sugerida (domicilios distintos se gestionan por separado); el folio admite repetición en entregas parciales y corrección por error de captura, mientras que un error en la ubicación obliga a cancelar y recapturar; el vendedor cancela directo solo mientras está `capturado` (estado `cancelado`, con aviso al supervisor en tablero sin intervención), si ya fue asignado queda bloqueada toda edición desde mostrador y solo solicita la cancelación para que el supervisor la concluya.

### E02: Agrupación y asignación

**CAP-2.** Lo usa el supervisor. Entrega la agrupación de pedidos por punto, la creación de paradas y el viaje con ruta y tiempo.
**Se comprueba:** tres pedidos del mismo punto entran en una parada y el sistema devuelve la ruta y el tiempo del viaje.
**Mueve:** KR-1.1. **Depende de E01.**
**Guardado para esta épica:** los pendientes se muestran agrupados por punto; el sistema sugiere la misma parada cuando dos pines caen a 30 m o menos y el supervisor confirma; también muestra los vínculos de entrega conjunta sugeridos desde mostrador para el mismo punto y día (los envíos a domicilios distintos se gestionan por separado), pero el supervisor decide si van en el mismo viaje según capacidad de carga; el viaje sale y vuelve al centro de distribución, la unidad tiene un viaje abierto a la vez y puede hacer varios el mismo día; el tiempo estimado suma la duración de OSRM y el tiempo de servicio por parada —quince minutos por defecto, configurables por empresa— y la parada de comida reserva una hora en la posición que el supervisor elija; una vez asignado el pedido, el vendedor ya no puede editar ningún campo desde mostrador; cuando un pedido ya asignado recibe solicitud de cancelación desde mostrador, el supervisor es notificado de inmediato y concluye la cancelación reorganizando el viaje; la parada no se crea sola; agrupa por punto, no por cliente. El viaje puede cargar en un almacén secundario del catálogo: la parada única entra al inicio y las varias se ordenan minimizando el tiempo de viaje, con su tiempo de carga (30 min por defecto, configurable por almacén) en el total; el armado reserva cada envío por veinte minutos de inactividad, plazo configurable por empresa, conservando lo armado al expirar para retomarlo; el color de cada envío en el mapa sale de una paleta fija, nunca del cliente; y un viaje asignado que pasa veinte minutos su hora de salida sin arrancar produce un aviso no bloqueante en el tablero.

### E03: Entrega firmada

**CAP-3.** La usan el operador en campo con la app móvil (`apps/mobile`, React Native + Expo para Android, distribución interna por APK), el cliente al firmar, el supervisor en mostrador como contingencia (`UJ-1a`) y el dueño o supervisor en consulta de solo lectura. Entrega la hoja de ruta sin conexión, la firma digital con nota de faltantes, el evento de entrega por pedido con evidencia y canal, la cola offline, la captura en mostrador con foto obligatoria y la corrección de tripulación de viaje cerrado antes de congelar el veredicto (`OQ-6`).
**Se comprueba:** una entrega hecha sin conexión aparece completa, con su firma, al sincronizar; el supervisor puede capturar en mostrador una entrega sin teléfono y corregir la tripulación ya ocurrida con trazabilidad.
**Mueve:** KR-1.2. **Depende de E01, E02 y E05.**
**Guardado para esta épica:** la firma en campo captura trazo y nombre de quien recibe, con rol o parentesco y nota opcionales; la nota de faltantes se amarra a la firma y sin firma no se guarda evento; firma y nota se corrigen solo mientras se captura y quedan inmutables al guardar (`INV-16`); un evento por pedido con canal `campo` o `mostrador`, tipo de evidencia (`firma` o `foto_documento`) y hora de captura, sin cambiar el estado de los pedidos de `E01`/`E02`; si no hubo teléfono o el teléfono falló, el supervisor captura en mostrador con fotografía obligatoria del documento firmado, dentro de la ventana hasta el congelamiento del veredicto de `E05`, y dueño y supervisor consultan la evidencia en solo lectura; en mostrador no se capturan nombre, rol, nota ni faltantes por separado: la consulta muestra el estado nulo y remite al documento firmado (`E03-REQ-87`); la cola offline guarda puntos GPS, eventos y señal de cierre sugerido con UUIDv7 y los sincroniza sin duplicar; el GPS del teléfono es respaldo solo con el viaje `en_curso`, con cadencia de `E05`, y nunca define presencia; el supervisor empareja el teléfono con código temporal por viaje publicado y lo revoca de inmediato; el operador puede señalar el regreso para `cierre_sugerido` sin cerrar el viaje, que sigue siendo decisión de `E05` y del supervisor; el supervisor corrige la tripulación de un viaje cerrado solo mientras el veredicto de `E05` no esté congelado, sin cambiar la unidad (`INV-19`) y con autor, hora, valores y motivo opcional (`OQ-6`, cerrada el 2026-12-25); `E03` no calcula ETA ni alertas ni consulta OSRM y no agrega cuenta de operador (`AD-5`, `INV-11`, `INV-13`); `E08` lee la evidencia de `E03` como dato opcional sin bloquearse mutuamente.

### E04: Combustible

**CAP-6.** Lo usan el supervisor y el dueño. Entrega el registro de la salida y de la carga, y la atribución del consumo por tramo y por viaje.
**Se comprueba:** una carga marcada como llena abre un tramo y la siguiente carga llena lo cierra con las parciales intermedias, y el consumo del tramo se reparte entre los viajes cuyo arranque cae en el intervalo, marcado como reparto.
**Mueve:** KR-2.1 (aporta el sustrato de Excellent; la medición mensual y la banda son de E06). **Depende de E02 y de E05**, porque los kilómetros salen de la telemetría.
**Guardado para esta épica:** la salida a cargar es el viaje sin entregas de E02, con una única parada en una gasolinera del catálogo de E09, creada desde la consola de despacho y con el ciclo normal del viaje; un viaje de reparto puede llevar parada de gasolinera opcional en cualquier posición de la secuencia y no es requisito para entregar; capturar una carga no exige un viaje previo y la captura es del supervisor, no del operador ni del administrador; cada carga registra litros (>0, dos decimales), costo (>0, MXN, dos decimales), marca de tanque lleno y hora de captura, con fotografía del comprobante y nota opcionales, sin fechas retroactivas y corregible por el supervisor con autor y hora; no se captura kilometraje a mano; un tramo abre en una carga llena y cierra en la siguiente llena acumulando parciales intermedias, y las parciales previas a la primera llena quedan registradas fuera de tramo; los kilómetros salen de la telemetría de E05 con puntos preferidos válidos y los huecos de un viaje incompleto se estiman con OSRM, marcados como estimados; el reparto usa los viajes de todos los tipos cuyo arranque cae en el intervalo, incluido el viaje solo de carga, y parte el viaje abierto si una llena ocurre a mitad; un viaje incompleto o sin veredicto no se descarta y el tramo queda con la marca incompleto y fuera del promedio de flota; cada unidad tiene un rendimiento de referencia configurable en litros por 100 km, fijado por gerencia y administrado por el administrador en el catálogo de unidades, mostrado en km/L con una sola conversión, con promedio de flota ponderado por kilómetros como contexto y «sin referencia» incompleta (decisión del 2026-12-14; OQ-11 cerrada).

### E05: Seguimiento en vivo

**CAP-4, CAP-5, CAP-9.** Lo usan el supervisor y el dueño. Entrega la telemetría normalizada de una o dos fuentes, el mapa de la flota, la jornada de la unidad y las alertas de tiempo, corredor y corralón.
**Se comprueba:** el supervisor abre una unidad y ve, en el mapa y en su línea de tiempo, dónde está ahora y qué hizo hoy.
**Mueve:** KR-1.1, KR-1.2, KR-3.1, KR-3.2. **Depende de E02.**
**Guardado para esta épica:** cada punto declara su fuente; los puntos atrasados se ordenan por hora de origen; el aviso es al arrancar, no por ventana de silencio; el arribo por geocerca es evidencia y no mueve el estado; el cierre ocurre automáticamente al regresar la unidad al almacén o manualmente por el supervisor en caso de excepción, y conviene visibilizar qué envíos permanecen abiertos después de cierto tiempo (sin medir rapidez al supervisor al cerrar); el aviso del viaje asignado sin arrancar lo detecta y muestra `E02` veinte minutos tras la hora de salida y `E05` no crea un chequeo paralelo; el horario del corralón se fija en OQ-12 y el umbral del veredicto en OQ-14.

### E06: Comparación histórica

**CAP-8.** Lo usa el dueño para consultar la comparación y registrar decisiones de gerencia; el supervisor consulta en solo lectura. Entrega la comparación de periodos y de unidades contra su referencia, sin trabajo manual.
**Se comprueba:** el sistema produce sin intervención manual el informe de un mes calendario cerrado en `America/Mexico_City` y excluye o separa con motivo los viajes con telemetría incompleta.
**Mueve:** KR-1.1, KR-2.1 y KR-2.2. **Depende de E04, E05 y E08** (las tres en `done`: lee el resumen materializado por viaje y su API de rango sin recalcular plan-vs-real, las comparaciones/reparto de combustible y el veredicto guardado).
**Guardado para esta épica:** cada periodo es un mes calendario en `America/Mexico_City` y los viajes pertenecen por `operational_date`; el periodo se cierra automáticamente al terminar el mes cuando los viajes tienen resumen listo y congelado o vence la ventana de reconciliación de 72 h; las métricas son consumo `L/100 km` presentado en km/L con una sola conversión, desvío geométrico sostenido y diferencia esperada de tiempo por viaje y arribo por parada o pedido; cada unidad se compara contra su referencia conservada (`OQ-11`, promedio de flota solo como contexto), el mes anterior y el mismo mes del año anterior en retención de tres años; viajes cancelados, excluidos, incompletos, sin ruta, sin veredicto o con resumen pendiente quedan fuera de totales, promedios y comparaciones y se listan aparte con su motivo y cobertura de muestra (`INV-9`, `AD-6`); la muestra mínima es configurable por empresa (3 viajes comparables o 100 km por defecto); solo el dueño registra decisiones de gerencia con métrica nombrada, alcance y periodo de efecto, valor antes del periodo previo cerrado, valor después automático del informe del periodo de efecto, publicación inmutable y auditoría (`KR-2.2`); `/analisis` ofrece la sección Comparación histórica con CSV e impresión auditados; `AD-14` se amplía para que el dueño escriba decisiones en `/analisis` y el supervisor permanezca en solo lectura; el informe mensual automático con fecha/hora y el registro trimestral permiten calificar `KR-2.1` y `KR-2.2` (`E06-OQ-09` y `E06-OQ-10` siguen abiertas para la definición operativa de «unidad con rastreador» y las fórmulas exactas de agregación).

### E07: Dispositivos

**CAP-7.** Lo usa el supervisor, con apoyo del proveedor al instalar. Entrega el alta del localizador por IMEI y SIM, su vínculo con la unidad y su salud.
**Se comprueba:** se da de alta un IMEI, se vincula a una unidad y se ve su última conexión y su voltaje.
**Mueve:** KR-3.1. **Sin dependencia dura para su operación;** E05 lo aprovecha cuando existe. La captura de una traza real completa en su puerta Fase 1 (puntos del localizador, eventos de geocerca y versión de ruta vigente) es compuerta de cierre de `E08-S1` y de `E08`.

### E08: Planeado contra real

**CAP-10.** Lo usan el dueño y el supervisor en solo lectura. Entrega la vista de un viaje con su tiempo planeado contra el real, su desvío del corredor y el combustible que se le atribuye.
**Se comprueba:** el dueño o el supervisor abre un viaje de la semana pasada y responde, sin llamar a nadie, cuánto tardó de más, cuánto se desvió y cuánto consumió.
**Mueve:** KR-1.1. **Depende de E04 y de E05**, porque compara lo planeado con telemetría y consumo ya calculados; tiene dependencia blanda de `E03` para la evidencia opcional de entrega.
**Guardado para esta épica:** la comparación es por viaje y por pedido; el tráfico del día se muestra como diferencia esperada, no como desvío. Se consulta cualquier viaje pasado cerrado por unidad y fecha o desde la lista, con ventana inicial de los últimos siete días calendario en `America/Mexico_City` ampliable a la retención de al menos tres años; incluye viajes de solo carga y marca cancelados y excluidos como no comparables con su motivo. El detalle por pedido usa el arribo por geocerca de parada de `E05` y, cuando exista, la hora y el canal de captura de `E03` como evidencia opcional. El desglose es tiempo total del viaje (salida y regreso planeados contra `started_at` y `closed_at`) y arribo por parada o pedido (ETA planeado contra arribo real), sin separar traslado, servicio ni permanencia. El desvío es solo la salida geométrica sostenida del corredor con la regla y el ancho de `E05`; el combustible se lee de `E04` como reparto del tramo. `E08` deja en el módulo `análisis` un resumen materializado por viaje con su API de consulta y por rango para que `E06` lea y agregue periodos sin recalcular. La primera historia no pasa a `done` hasta capturar en `E07` Fase 1 una traza real completa como fixture y verificar sobre ella; `E08` no se cierra sin esa captura.

### E09: Administración de catálogos operativos

**CAP-11.** La usa el administrador. Entrega el alta, la baja y la edición de los catálogos que el despacho consume —unidades, operadores, ayudantes (solo nombre), gasolineras y almacenes (pin, nombre y tiempo de carga por almacén)— y los parámetros de empresa del despacho: tiempo de servicio por parada y plazo de la reserva del armado.
**Se comprueba:** el administrador da de alta un almacén con pin, nombre y 30 minutos de carga, y el supervisor lo agrega como parada en el despacho.
**Mueve:** — (habilita KR-1.1 y KR-1.2 vía E02). **Depende de E01** (módulo de administración, sesión opaca y roles).
**Guardado para esta épica:** el ayudante se registra con solo el nombre; el alta del almacén pide pin, nombre y tiempo de carga con 30 minutos por defecto; la tripulación y los viajes solo se consumen desde el despacho, nunca se administran aquí; el rendimiento de referencia de la unidad en litros por 100 km se administra en el catálogo de unidades (OQ-11, 2026-12-14).

### Orden de arranque

**E01 primero.** No depende de nada y es el paso de mayor peso: el pin puesto delante del cliente. E02 le sigue porque sin viaje no hay nada que medir.

**E09 abre en paralelo con E02**: sus catálogos y parámetros se necesitan al asignar tripulación y paradas de carga (`E02-S3`/`S4`), y `E05` espera de ella el catálogo de unidades y operadores.

Después van **E05**, que sostiene tres capacidades y cuatro key results, y **E04**, cuyos kilómetros salen de la telemetría de E05. **E08** viene enseguida: es la respuesta que el dueño pidió y la razón de ser del sistema. **E06** cierra la cadena, comparando periodos con datos ya completos. **E03** y **E07** se abren donde el equipo tenga espacio: E03 es la app del operador y la de mayor exigencia de adopción, y quedó cerrada en `done` el 2026-12-25; E07 no bloquea a nadie salvo que la captura de la traza real de su Fase 1 es compuerta de cierre de `E08-S1` y de `E08`.

El brief pedía "combustible primero". La dependencia de la telemetría lo reordena a **E01 → E02 → E05 → E04**, y así el combustible sigue siendo la primera medición de costo que se entrega.

**El precio de ese orden:** sin E03, la entrega se captura en mostrador con foto del documento. Es el costo de medir primero el vehículo, que es el propósito mayor del sistema.

**El tamaño se descubre en el arranque de cada épica, no aquí.** El usuario no puede juzgar todavía si una épica está bien cortada, y es correcto: cada épica se abre con su propio arranque, cuando hay contexto para decidir su alcance real. Este mapa fija el orden y las dependencias, no el esfuerzo.

## Deferred decisions and risks
<!-- This is the section for open questions. A table of what is deliberately not decided here: each decision or question (OQ-N), the epic that will settle it or the person who owns it, and when it is needed. Then the risks to the whole, each with what is being done; a risk inside one epic is saved for that epic. When several teams, a dated launch or users who must move are involved, the gates, each with an owner and a needed-by date. diagram: gantt, when the user gave the dates. -->

**Decisiones diferidas**

| ID | Decisión | Quién la resuelve | Cuándo se necesita |
|---|---|---|---|
| OQ-2 | Si una cadena de viajes puede cruzar de un día a otro | Dueño (gerencia) | Antes de E05 |
| OQ-4 | Quién, además del supervisor, puede cerrar un viaje a mano | Dueño (gerencia) | Antes de E05 |
| OQ-5 | Frecuencia de reporte del localizador y del teléfono | Arquitecto | Antes de E05 |
| OQ-7 | Si el aviso al supervisor sale del tablero o también por otro canal | Dueño (gerencia) | Antes de E05 |
| OQ-8 | Ancho del corredor de la ruta planeada y sus alertas | Dueño (gerencia) | Antes de E05 |
| OQ-9 | Validación de la cadena de hardware del registro de decisiones en `bmad-party-mode` | Dueño y arquitecto | Antes de E07 |
| OQ-10 | Plazo tras el cual una métrica sin reconciliar queda como incompleta | Dueño (gerencia) | Antes de E05 |
| OQ-12 | Horario esperado en el corralón y su tolerancia | Dueño (gerencia) | Antes de E05 |
| OQ-14 | Cobertura mínima que vuelve "completo" un veredicto de continuidad | Dueño y arquitecto | Antes de E05 |
| OQ-15 | Plazo de retención de telemetría y su fuente normativa (hoy: tres años, propuesta del PM) | Dueño y arquitecto | Antes de E05 |

Dueño (gerencia) es la misma persona que el documento llama "el dueño"; no es un rol técnico.

**Decisiones cerradas:**
- **OQ-1 (2026-12-08, dueño):** dos pines a 30 m o menos pertenecen a la misma parada. El sistema los propone juntos y el supervisor confirma; la parada nunca se crea sola.
- **OQ-8 parcial (2026-12-08, dueño):** el tiempo de servicio por parada es de quince minutos por defecto y configurable por empresa. El ancho del corredor sigue abierto (OQ-8).
- **OQ-3 (2026-12-06, dueño):** Un folio anulado en el ERP se cancela en Geokontrol (`cancelado`, sin borrarse) y, si se genera un nuevo folio en el ERP, se captura un pedido nuevo. El folio admite varios pedidos activos para entregas parciales y puede corregirse por error de captura; un error en la ubicación obliga a cancelar y recapturar. El vendedor cancela directo solo mientras el pedido no está asignado (`capturado`), avisando en tablero al supervisor sin intervención; si ya está asignado, el vendedor solicita la cancelación y el supervisor la concluye de inmediato para reorganizar el viaje.
- **OQ-13 (2026-12-06, dueño y arquitecto — D-11 / AD-14):** Sesión web opaca en PostgreSQL con cookie `HttpOnly` (`SameSite=Lax`, `Secure`), expiración de 12 h por inactividad (*sliding*) y tope de 7 días, revocación inmediata ante baja/cambio de rol/reseteo y credenciales con `username` único + hash `scrypt` (o `argon2id`). Cuatro roles web fijos: `vendedor` (exclusivo mostrador E01), `supervisor` (despacho, mostrador sin teléfono, combustible, mapa vivo y dispositivos), `dueño` (solo lectura operativa y auditoría) y `administrador` (alta/baja de cuentas, roles, reseteo temporal con cambio obligatorio al ingresar y datos de empresa, sin acceso operativo ni de auditoría y sin desactivar al último administrador; primer administrador sembrado por CLI en `infra/`). Operador móvil sigue sin cuenta propia (AD-5).
- **OQ-11 (2026-12-14, dueño):** cada unidad tiene un rendimiento de referencia fijado por gerencia y administrado por el administrador en el catálogo de unidades; se guarda en litros por 100 km y se muestra en km/L con una sola conversión; el promedio de flota es contexto, no la vara; cada comparación conserva su referencia; sin referencia la unidad se marca «sin referencia» y su comparación queda incompleta (INV-9).
- **OQ-6 (2026-12-25, dueño):** solo el supervisor corrige la tripulación de un viaje ya ocurrido, sobre un viaje `cerrado` mientras el veredicto de continuidad de `E05` no esté congelado; la unidad no cambia (`INV-19`), se guardan autor, hora, valores anteriores y nuevos de operador y ayudantes y motivo opcional, la evidencia de entrega no se reescribe y la identidad del operador se lee de la tripulación corregida vigente.

**Riesgos del conjunto**

| Riesgo | Qué se hace |
|---|---|
| Alcance fijo con ocho épicas y una de ellas la más pesada | El orden es la palanca: E05 va tercera y concentra el riesgo |
| Dependencia de un proveedor de hardware y de la cobertura de la SIM | El teléfono queda como respaldo por unidad y el sistema acepta tres modalidades |
| Resistencia del operador, que es el medido | El cierre manual y la marca de "sin telemetría" son actos del supervisor, no del operador; ninguna métrica incompleta lo señala |
| Zonas sin cobertura dentro del radio | El veredicto de continuidad excluye o marca los viajes incompletos antes de comparar |
| Un solo desarrollador como proveedor | Este PRD y las épicas son el contrato; sin ellos el conocimiento vive en una cabeza |
