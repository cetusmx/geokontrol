---
title: "Geokontrol — Trazabilidad y Ruteo de Reparto"
template: brief
label: "Product Brief"
version: 1.4.0
description: "Concise 1–2 page product brief — a leaner alternative to a full PRD."
not_for: "Multi-capability contracts needing formal requirements (`prd`); formal funding decisions on cost and return (`business-case`); stress-testing whether a concept survives scrutiny (`prfaq`); testing a problem before any solution exists (`opportunity`)."
agents: [bmad-agent-analyst]
facilitation_order: [problem, solution, what-makes-it-different, who-it-serves, success-criteria, scope, vision, executive-summary]
guidance: C:/Users/rodro/Documents/workspace/Proyectos-Spec-Driven/BMAD/Geokontrol/.agents/skills/bmod-method/doc-templates/guidance-method.md
rubric: C:/Users/rodro/Documents/workspace/Proyectos-Spec-Driven/BMAD/Geokontrol/.agents/skills/bmod-method/doc-templates/rubric-planning.md
view: always
status: final
created: 2026-12-04
updated: 2026-12-05
mode: freeform
sources:
  - "Documento de Lineamientos Arquitectónicos.docx (lineamientos técnicos y arquitectónicos, contenido idéntico a logistica.pdf)"
  - "AGENTS.md (contexto del repo: greenfield BMAD, stack, restricciones no obvias)"
---

# Geokontrol — Trazabilidad y Ruteo de Reparto

## Executive summary

Geokontrol es el sistema con el que una ferretería de materiales para construcción deja de adivinar qué pasa en su reparto. Con 20 unidades y unos 40 viajes diarios en un radio de 100 km, hoy nadie puede responder si un operador tardó más de lo que exigía la entrega, si se apartó del recorrido o si el combustible corresponde a los kilómetros trabajados. Sin ese registro, la gerencia confunde un problema de ruta con un problema de conducta.

El sistema fija cada punto de entrega una sola vez sobre el mapa, arma viajes multi-pedido con ruta y tiempo estimado, y entrega al operador una hoja de ruta que funciona sin cobertura. Durante el viaje compara lo real contra lo planeado, alerta al supervisor cuando el tiempo excede la tolerancia o la unidad abandona el corredor, y registra cada carga de combustible contra la unidad para medirla contra el rendimiento que debería tener. Queda un historial que se abre: qué se planeó, qué ocurrió y cuánto costó en tiempo y combustible.

Su valor no está en la cantidad de funciones, sino en medir la entrega que esta operación realmente hace —obra sin dirección, descarga lenta, devolución de sobrante, tramos sin señal— y en devolverle al dueño la comparación con su propio pasado. El arranque pone el combustible primero, tratado como atribución por viaje y por parada, no como litros por kilómetro. Está construido para una empresa y preparado para venderse a la siguiente.

## Problem

La ferretería mueve su reparto sin medición objetiva: 20 unidades, 20 operadores, unos 40 viajes diarios de 1 a 3 pedidos, en un radio de 100 km que mezcla ciudad, poblados satélite y carretera sin cobertura. Tres preguntas quedan sin respuesta:

- **Tiempo:** no se sabe si un operador dedicó más tiempo del que exigía la entrega. Sin tiempo estándar por parada ni hora real de arribo, una demora legítima y una negligencia se ven iguales.
- **Desvío:** no hay geometría planeada contra trayectoria real, así que no existe evidencia para auditar.
- **Combustible:** no se sabe si el consumo corresponde a los kilómetros y horas realmente trabajados.

`[SUPUESTO: el control depende de la palabra del operador y de llamadas del supervisor; no hay registro histórico consultable]`

`[SUPUESTO: el costo del status quo son horas improductivas, desvíos no autorizados y combustible no explicado; no se mide en dinero]`

## Solution

Un sistema de trazabilidad y ruteo, operado por la ferretería, que convierte cada viaje en un registro verificable de lo planeado contra lo ocurrido:

- **Catálogo georreferenciado:** el punto se fija una vez y se valida contra la red vial —dentro del radio y cerca de una vía transitable—. Cuando una obra no tiene acceso directo, se ancla el punto de acceso y la entrega queda referida a la obra.
- **Despacho:** el supervisor arma el viaje con unidad, operador, ayudantes y pedidos; el sistema devuelve ruta, distancia y tiempo por tramo.
- **App del operador:** hoja de ruta, arribo, entrega completa o parcial, devolución de sobrante, incidencia y evidencia; transmite su posición sin cobertura y sincroniza al recuperar señal.
- **Motor de seguimiento:** alerta cuando el tiempo real excede el estimado más la tolerancia, y cuando la unidad sale de un corredor configurable alrededor de la ruta planeada. Conserva la telemetría.
- **Combustible:** cada carga se registra contra la unidad con litros, costo y odómetro. El sistema compara el consumo contra dos referencias —el rendimiento esperado de la unidad y su propio historial— y atribuye el consumo a cada viaje y cada parada.
- **Tablero:** mapa en vivo, alertas e historial planeado contra real, por viaje y por pedido.

`[SUPUESTO: el sistema es de uso interno; el cliente final no interactúa con él en v1]`

## What makes it different

No compite por cantidad de funciones. Compite por tres cosas:

- **Mide la entrega que esta ferretería hace:** obra sin dirección, descarga lenta, devolución de sobrante, tramos sin cobertura. El last-mile asume direcciones de comercio electrónico; el rastreador GPS asume que la entrega es un punto en el mapa.
- **Devuelve comparación, no un tablero:** el dueño ve su primer periodo contra el cuarto, y cada unidad contra el rendimiento que debería tener. Dos varas a la vez: la referencia registrada y el propio historial.
- **Costo fijo y predecible:** un VPS, ruteo autoalojado y coordenadas capturadas una vez. Sin facturación por ruta, por geocodificación ni por licencia de unidad.

| Alternativa | Dónde gana | Dónde pierde frente a Geokontrol |
|---|---|---|
| Planilla, WhatsApp y llamadas | Costo cero, nadie aprende nada nuevo | Sin evidencia, sin tiempos ni combustible, no escala a 40 viajes |
| GPS con sensor de combustible | Mide consumo mejor y sin desarrollo | Sabe dónde está la unidad, no qué pasó en la entrega |
| TMS o SaaS de last-mile | Despacho y ruteo maduros, soporte de proveedor | Supone direcciones formales y conectividad; costo por unidad y poca disposición a cambios |

`[SUPUESTO: la ventaja defendible es el encaje en la operación de obra más la evidencia comparativa, no el precio ni la cantidad de funciones]`

## Who it serves

**Primer cliente: una ferretería de materiales para construcción**, con flota y personal propios; el cobro ocurre en la venta y queda fuera del sistema.

- **Gerencia:** hoy decide por percepción; quiere abrir un viaje de la semana pasada y ver qué pasó, cuánto tardó y cuánto combustible consumió.
- **Supervisor de despacho:** arma unos 40 viajes al día sin forma de seguirlos; necesita enterarse del desvío mientras ocurre y no llamar para saber dónde va una unidad.
- **Operador:** recibe su hoja de ruta y reporta estados. Es el usuario más expuesto —el sistema lo mide— y su adopción decide si hay datos o teléfonos apagados.
- **El desarrollador, como proveedor:** necesita que lo construido para esta ferretería se venda a otra empresa sin reescribirlo.

## Success criteria

En orden:

1. **Respuesta (habilitante):** para cualquier viaje de la semana anterior, gerencia responde sin llamar al operador si tardó de más, si se desvió y cuánto combustible consumió, en menos de dos minutos.
2. **Cambio (la que decide):** comparación entre dos periodos con los registros del propio sistema —desvíos, tiempo medio por parada y litros por 100 km—. La produce el sistema sin trabajo manual; sin diferencia medible, no cumplió aunque la app funcione.
3. **Adopción (condición de las anteriores):** los viajes diarios llegan con telemetría y estados completos. Un teléfono apagado no produce dato y contamina la comparación.

`[SUPUESTO: no hay línea base histórica; el primer periodo es la referencia y no el pasado real. El rendimiento esperado por unidad mitiga ese hueco, pero es una referencia declarada, no un histórico. El operador conduce distinto cuando sabe que lo miden, así que ese periodo sobrestima la mejora]`

`[SUPUESTO: los umbrales de cada métrica los fija el cliente]`

Las llamadas del supervisor no las registra ningún sistema hoy; si se usan como señal, se cuentan a mano.

## Scope

**Dentro de v1:** catálogo con pin verificado; despacho multi-pedido con ruta y ETA; app con estados, evidencia y cola offline; alertas de tiempo y de recorrido; tablero planeado contra real; combustible con cada carga registrada desde la web con el vale y un rendimiento de referencia por unidad —litros por 100 km, ajustable por tipo de ruta—; modelo con ámbito de empresa operando una sola.

**Fuera de v1:** cobro y facturación —se cobra en la venta—; personal tercerizado o flotas subcontratadas; portal o notificación al cliente final.

**Orden de arranque:** combustible primero, entregado como atribución por viaje y por parada contra un rendimiento de referencia y contra el propio historial; desvíos y cumplimiento con el cliente después, dentro del mismo sistema.

`[SUPUESTO: la carga la registra un administrativo y no el operador; si la registra el operador, el dato es autodeclaración y sirve para atribuir, no para auditar]`

`[SUPUESTO: el tamaño de la flota no se fija en el diseño; debe servir igual para 20 unidades que para varias veces más]`

## Vision

Geokontrol se convierte en el servicio que el desarrollador comercializa a otras empresas con flota propia y radio regional: distribuidores de materiales, comercializadoras, mayoristas. La misma base se replica con configuración, no con código nuevo, y el histórico se vuelve decisión: costo real por entrega y rendimiento por unidad y por operador.

## Open questions

- ¿Quién registra la carga de combustible: el operador en la app al salir de la gasolinera, o un administrativo desde la web con el vale?
- ¿De dónde sale el rendimiento de referencia por unidad: ficha del fabricante, promedio de la flota o valor que fija el cliente? Y ¿se ajusta por tipo de ruta o de carga, o se declara uno solo por vehículo?
- ¿Quién configura el tiempo por parada, el corredor de desvío y la ventana de tolerancia, y con qué criterio: zona, tipo de ruta, tipo de material?
- ¿Cómo se avisa al supervisor una alerta: solo dentro del tablero, o también fuera de la aplicación?
