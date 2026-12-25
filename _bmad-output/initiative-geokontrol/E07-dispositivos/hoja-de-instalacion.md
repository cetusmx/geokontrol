---
title: "E07 — Hoja de instalación del localizador"
label: "Field checklist"
status: final
created: "2026-12-05"
updated: "2026-12-25"
sources:
  - "_bmad-output/architecture-geokontrol/decisiones-tecnicas.md (D-1, D-4, D-7)"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md (E07, KR-3.1, OQ-14)"
  - "Validación de la cadena de hardware, 2026-12-05"
  - "Decisión del dueño (2026-12-25): captura del fixture con una unidad FMC130 verificada y un viaje completo"
  - "Decisión del dueño (2026-12-25): admitir Teltonika FMC003-MCIB0 como segundo modelo soportado para vehículos candidatos después de la puerta Fase 1"
---

# Hoja de instalación del localizador

Una hoja por unidad, llenada **en el sitio**, con el camión detenido, por personal propio. Arranque en fase de 10 unidades; la primera tanda se revisa entera y de la segunda en adelante por muestreo.

**La regla que ordena todo:** el IMEI y el ICCID se escanean, no se teclean. Un dígito mal transcrito no falla durante la instalación: falla tres semanas después, cuando nadie relaciona las dos cosas.

## 1. Identificación

| Campo | Cómo se obtiene |
|---|---|
| Equipo | FMC130, verificar **MCIB0** en la etiqueta. Si no dice MCIB0, no se instala |
| IMEI | Escaneado; contrastar con la etiqueta del equipo |
| SIM (ICCID) | Escaneado |
| Firmware | Leído del equipo; se registra y no se actualiza sin orden |
| Unidad | Placa o interno, según la hoja de ruta del día |
| Instaló / revisó | Nombre y hora de cada uno |

Si el equipo no es la variante correcta o el IMEI no coincide con la etiqueta, se detiene la instalación. No se "prueba a ver".

## 2. Montaje

- Alimentación permanente 12/24 V **con fusible en el ramal** (el equipo trae fusible interno de 3 A; aun así el ramal va protegido).
- Masa a chasis en punto limpio, lijado, con terminal y tornillo propio. No a tornillo de plástico ni a carrocería pintada.
- Señal de ignición al ramal que se energiza con la llave.
- Dentro de cabina, con vista al cielo y sin metal encima: parabrisas o tablero alto. **Nunca** en caja de carga, en los bajos, ni junto a bocinas o radio.
- Cable sujeto cada 20–30 cm, sin tensión sobre los conectores.
- Foto del montaje y foto del fusible.

## 3. Configuración

| Parámetro | Valor |
|---|---|
| Servidor y puerto | El de Traccar; protocolo Teltonika, Codec 8 Extended |
| APN | El de la SIM del contrato (D-7) |
| Reporte en movimiento | 60 s |
| Reporte detenido | 300 s |
| Disparo por evento | Cambio de ignición |
| Hora | UTC en el equipo |
| Odómetro | Enviar si el equipo lo trae; no se configura adaptador CAN (fuera de alcance de esta decisión) |

## 4. Verificación en el sitio — sin esto no se firma

Cinco comprobaciones, en este orden:

1. El equipo aparece en Traccar con última conexión de menos de 2 minutos.
2. Fix válido —no `valid=false`— y coordenadas dentro de la ciudad.
3. Voltaje entre 11,5 y 14,5 V (o 23–28 V en unidad de 24 V), con motor apagado y encendido.
4. La ignición cambia de estado al girar la llave, y el cambio llega a Traccar.
5. El punto aparece en Geokontrol vinculado a la unidad correcta, con hora de origen en UTC.

## 5. Revisión del mismo día, por una segunda persona

Contra la pantalla de E07, antes de que la unidad salga a ruta:

- última conexión reciente,
- voltaje del reporte,
- ignición encendida y apagada,
- un punto en movimiento con velocidad coherente (el backend convierte nudos; si parece el doble, algo se saltó la conversión).

Un defecto que pasa la noche se convierte en un viaje sin evidencia.

## 6. Defectos que ya sabemos que aparecen

| Síntoma | Causa probable |
|---|---|
| No aparece en Traccar | APN o puerto mal; SIM sin datos |
| Aparece sin fix | Montaje bajo metal o antena tapada |
| Ignición invertida | Ramal equivocado |
| Voltaje en 0 | Masa mala |
| Hora corrida | Zona horaria local en el equipo |
| Puntos duplicados | No es del equipo: revisar la llave de ingesta |

## 7. Puerta entre fases

No es un calendario. Se abre cuando las tres señales están en verde:

| Señal | Qué se mide | Umbral |
|---|---|---|
| Unidades reportando (KR-3.1) | Equipos con reporte en las últimas 24 h | 10 de 10 en la fase 1; ≥ 95 % de la tanda desde la fase 2 |
| Veredicto de continuidad | Proporción de viajes de la tanda con veredicto completo o marcado | El de OQ-14; aquí solo se cuenta |
| Defecto de instalación | Unidades corregidas en la revisión del día | ≤ 1 de cada 10 |

Umbrales confirmados por el dueño el 2026-12-05. En la fase 1 no se pide un porcentaje: se piden los diez, porque 9 de 10 ya es 90 % y la fase 1 es la que enseña a instalar.

**Nota operativa (decisión del dueño del 2026-12-25):** 10 de 10 es la compuerta operativa de escalamiento de la Fase 1 para abrir la puerta entre fases y escalar la flota; la captura de la traza real para `E08` puede hacerse con una sola unidad FMC130 verificada y un viaje completo aunque la puerta esté cerrada.

Si sube la tercera, no se compran veinte equipos más: se reentrena. Si baja la segunda, el problema está en el montaje, no en el localizador.

## 8. Repuestos

Fase 1: un equipo y una SIM. Un localizador muerto en un camión que tiene que salir se resuelve con la caja en el corralón, no con un ticket.

## 9. Línea diaria de equipos sin reporte

Sale con el cierre de jornada, dentro del tablero. No hay SMS, correo ni push: el aviso vive en la sesión abierta (D-8).

- **Dueño:** el supervisor. Es quien la lee y quien manda a revisar la unidad.
- **Escalamiento:** si sale con equipos dos días seguidos, escala al dueño de la operación.
- **Vacía:** si no hay equipos sin reporte, la línea lo dice. Una línea vacía es información, no ausencia de dato.

Esta línea es lo único que atrapa un localizador muerto con el camión parado en el corralón, porque ahí no hay viaje que dispare el aviso de E05.

## 10. Anexo FMC003 — instalación, conexión OBD-II y verificación

**Alcance:** segundo modelo soportado, **Teltonika FMC003-MCIB0**, para vehículos candidatos después de la puerta Fase 1. La Fase 1 y su cohorte operativa siguen siendo solo FMC130; el sistema acepta ambos modelos sin bloqueo duro por fase. `MCIB0` es obligatorio en ambos modelos: si la etiqueta no dice MCIB0, no se instala. Este anexo no modifica las secciones 1–9 para FMC130.

### 10.1 Identificación y alta

- El alta por lote confirma y valida por fila el modelo `FMC130` o `FMC003`; un modelo desconocido se rechaza con motivo y no se instala.
- IMEI e ICCID se escanean y el IMEI se contrasta con la etiqueta, igual que en FMC130.
- Firmware leído del equipo; se registra y no se actualiza sin orden.
- El modelo queda visible en inventario y ficha para supervisor y dueño.

### 10.2 Conexión OBD-II y aseguramiento

- El FMC003 se conecta al **puerto OBD-II** del vehículo; **no** lleva cableado de alimentación 12/24 V, masa a chasis ni cable DIN de ignición.
- Asegurar el conector OBD-II y el cable para que no se suelte con la vibración ni con el contacto del pie del conductor; sujetar el cable cada 20–30 cm sin tensión sobre el conector.
- Dentro de cabina, con vista al cielo y sin metal encima. **Nunca** en caja de carga ni en los bajos.
- Advertencia: el puerto OBD-II del vehículo **no es conmutado** (puede seguir alimentado con la llave apagada) y el conector puede desconectarse; el riesgo de desconexión se explica al instalar y se revisa en la verificación.
- Evidencia fotográfica obligatoria: **`montaje` + `conexion_obd`** (en lugar de `fusible`), con autor y hora. Dos fotos obligatorias, firma inmutable y correcciones posteriores como revisión o defecto.

### 10.3 Configuración

| Parámetro | Valor |
|---|---|
| Servidor y puerto | El de Traccar; protocolo Teltonika, **Codec 8 Extended** |
| APN | El de la SIM del contrato (D-7) |
| Reporte en movimiento | 60 s |
| Reporte detenido | 300 s |
| Hora | UTC en el equipo |
| Fuente de ignición | Por **voltaje** con umbrales según 12 V o 24 V, o por **RPM mediante OBD** |
| Periféricos | Sin entradas/salidas, 1-Wire, impulsos ni adaptador CAN |
| Odómetro y combustible OBD | Fuera de alcance en esta versión |

### 10.4 Verificación en el sitio — sin esto no se firma

Se reutilizan los **cinco pasos de la sección 4, en el mismo orden y con la misma lógica**, para FMC003:

1. El equipo aparece en Traccar con última conexión de menos de 2 minutos.
2. Fix válido —no `valid=false`— y coordenadas dentro de la ciudad.
3. Voltaje entre 11,5 y 14,5 V (o 23–28 V en unidad de 24 V), con motor apagado y encendido.
4. La ignición cambia de estado —por la fuente configurada, voltaje o RPM— al girar la llave o encender el motor, y el cambio llega a Traccar.
5. El punto aparece en Geokontrol vinculado a la unidad correcta, con hora de origen en UTC.

No hay requisito ni lista de elegibilidad OBD-II como bloqueo de producto: la verificación de cinco pasos bloquea la firma si el voltaje o la ignición no cumplen. En la pantalla se muestra la advertencia de puerto OBD-II no conmutado y riesgo de desconexión.

### 10.5 Causas probables propias de FMC003

| Síntoma | Causa probable |
|---|---|
| No aparece en Traccar | APN o puerto mal; SIM sin datos |
| Aparece sin fix | Montaje bajo metal o antena tapada |
| Voltaje en 0 o fuera de rango | Conector OBD-II flojo o desconectado; puerto sin alimentación |
| Ignición no cambia | Fuente de ignición mal configurada: umbral de voltaje 12/24 V o RPM por OBD |
| Ignición invertida o siempre encendida | Umbral de voltaje o condición de RPM mal ajustados |
| Desconexión intermitente | Puerto OBD-II no conmutado o conector sin asegurar; revisar sujeción y riesgo de desconexión |
| Hora corrida | Zona horaria local en el equipo |
| Puntos duplicados | No es del equipo: revisar la llave de ingesta |

La revisión del mismo día por una segunda persona y la puerta entre fases de las secciones 5 y 7 se aplican sin cambios; en FMC003 la evidencia que se revisa es `montaje` + `conexion_obd`.

## Lo que esta hoja no es

No sustituye el alta en E07, ni la prueba de inyección de fallas de la cadena, ni la decisión de a quién se avisa cuando un equipo deja de reportar.
