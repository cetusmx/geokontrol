---
name: Geokontrol
status: final
sources:
  - ../initiative-geokontrol.md
  - ../prd-geokontrol/prd-geokontrol.md
  - ../arch-spine-geokontrol/arch-spine-geokontrol.md
  - ../../architecture-geokontrol/decisiones-tecnicas.md
updated: "2026-12-17"
---

# Geokontrol — Contrato de Experiencia (`EXPERIENCE.md`)

> Contrato de experiencia compartida de `initiative-geokontrol`. En caso de conflicto con prototipos o bocetos, prevalecen [DESIGN.md](DESIGN.md) y `EXPERIENCE.md`. Referencias visuales aprobadas: [system-direction.html](mockups/system-direction.html) y [color-themes.html](mockups/color-themes.html).

## Foundation

- **Plataformas:** `apps/web` (React 19 sobre Tailwind CSS) atiende a `Vendedor`, `Supervisor`, `Dueño` y `Administrador`. `apps/mobile` (React Native, `E03`) atiende al `Operador` y al cliente final.
- **Autenticación de campo:** `apps/mobile` autentica el dispositivo sin cuenta de usuario ([operador sin sesión, AD-5](../arch-spine-geokontrol/arch-spine-geokontrol.md#ad-5--el-operador-no-tiene-sesión-propia)).
- **Modos visuales:** `apps/web` y `apps/mobile` ofrecen **Modo Día** y **Modo Noche**.
- **Legibilidad práctica:** La interfaz usa contraste alto en mostrador y objetivos táctiles de al menos `44 px` en móvil sin estándar regulado.
- **Restricciones heredadas:** El tablero web concentra todos los avisos ([solo por tablero, D-8](../../architecture-geokontrol/decisiones-tecnicas.md#lo-que-decidiste-en-la-conversaci%C3%B3n)). El pin acepta tres respuestas ([sin excepciones de cobertura, AD-12](../arch-spine-geokontrol/arch-spine-geokontrol.md#ad-12--la-captura-del-pin-no-admite-excepciones-de-cobertura)). La app opera sin señal ([cola offline, INV-14](../prd-geokontrol/prd-geokontrol.md#invariants)). El sistema marca consumo como reparto ([INV-7](../prd-geokontrol/prd-geokontrol.md#invariants)) y métricas parciales como incompletas ([INV-9](../prd-geokontrol/prd-geokontrol.md#invariants)).

## Information Architecture

La navegación muestra únicamente las vistas autorizadas para la sesión activa.

| Rol | Navegación y proporción | Superficies habilitadas |
|---|---|---|
| **Vendedor** (`apps/web`) | Barra superior compacta; **40%** pedidos y captura a la izquierda + **60%** mapa a la derecha | Mostrador: captura con pin (`E01`) y pedidos del día |
| **Supervisor** (`apps/web`) | Barra lateral ocultable + franja de avisos + **40%** KPIs, tabla y detalle + **60%** mapa; superficies sin mapa a ancho completo | Mapa en vivo (`E05`), Despacho (`E02`), Combustible (`E04`), Mostrador sin teléfono (`E03`), Dispositivos (`E07`), Análisis — Planeado contra real (`E08`, solo lectura) |
| **Dueño** (`apps/web`) | Barra lateral ocultable + **40%** KPIs, tabla de viajes y detalle + **60%** mapa (solo lectura operativa); superficies sin mapa a ancho completo | Análisis — Planeado contra real (`E08`, solo lectura), Comparación histórica (`E06`), Combustible (`E04`, solo lectura y vista global), Mapa en vivo en consulta (`E05`) |
| **Administrador** (`apps/web`) | Barra superior compacta + ancho completo (sin mapa `40/60`, salvo bloque de pin dentro de un formulario) | Gestión de cuentas, roles, restablecimiento temporal de contraseñas y datos de empresa (`E01`), catálogos operativos (`E09`, incluida la referencia de rendimiento por unidad de `E04`) |
| **Operador** (`apps/mobile`) | Pantalla única autenticada por dispositivo, sin menú administrativo | Hoja de ruta asignada, enlace al mapa, nota de faltantes y firma táctil (`E03`) |

- **Menú ocultable:** `Supervisor` y `Dueño` alternan la barra lateral desde la barra superior para ampliar el área `40% / 60%`.
- **Superficie Combustible (`E04`):** ruta `/combustible` para `Supervisor` y `Dueño`, sin mapa y a ancho completo con barra lateral ocultable. El `Supervisor` captura y corrige cargas, adjunta o retira la fotografía del comprobante y consulta tramos, reparto y comparación; el `Dueño` ve la misma vista en solo lectura y su vista global, y recibe la entrada `Combustible` en su navegación. La captura de una carga es independiente de un viaje: unidad, litros, costo en MXN, marca de tanque lleno obligatoria y hora de captura, con fotografía del comprobante y nota opcionales; no se captura kilometraje a mano. Corregir una carga guarda autor y hora y recalcula el tramo afectado. Los kilómetros salen de la telemetría; los huecos estimados con OSRM se marcan como estimados. El reparto por viaje se muestra como `reparto del tramo`, el promedio de flota es contexto ponderado por kilómetros (nunca la vara), los tramos incompletos se marcan `incompleto` con su motivo, se listan aparte y quedan fuera del promedio, y una unidad sin rendimiento de referencia se marca `sin referencia` con comparación incompleta.
- **Dos unidades, dos pantallas (`E04`):** `/combustible` muestra consumo y referencia en `km/L`; `/admin/catalogos/unidades` captura y muestra la referencia en litros por 100 km (`L/100 km`). Ninguna pantalla mezcla las dos unidades y la interfaz no convierte: recibe las cifras ya derivadas del backend. Solo el `Administrador` edita la referencia.
- **Superficie Análisis (`E08`):** sección `Análisis` en la barra lateral de `Supervisor` y `Dueño`; `/analisis` redirige a `/analisis/planeado-contra-real`. Ambos roles ven la misma vista en solo lectura y no existen acciones de edición, cierre, recálculo, captura ni corrección; `Vendedor` y `Administrador` no ven la entrada y la URL directa redirige al inicio de su rol. La vista con mapa usa la proporción `40%` panel operativo izquierdo (selector, lista de viajes y ficha en `detail-drawer`) / `60%` mapa derecho (trayectoria real contra corredor planeado) con barra lateral ocultable; en pantallas estrechas se apila. Selección por `Lista de viajes` (entrada por defecto: últimos siete días calendario en `America/Mexico_City`, `hoy − 6` a `hoy`, ampliable hasta la retención de tres años) o por `Por jornada` (`Unidad` + `Fecha` operativa); incluye viajes de solo carga y marca cancelados/excluidos como `no comparable` con motivo. La ficha separa la **`Diferencia esperada`** de tiempo (salida/regreso planeados contra `started_at`/`closed_at`, duración y diferencia firmada; nunca se rotula como desvío ni tráfico, sin desglose de traslado/servicio/permanencia) del **`Desvío del corredor`** (solo salida geométrica sostenida con ancho y regla de `E05`, distancia y tiempo fuera). Por parada/pedido muestra ETA planeado contra arribo de geocerca de `E05` (primera entrada) y evidencia de `E03` con hora y canal cuando exista (opcional); sin arribo dice `Sin arribo`, sin ETA dice `Sin ETA planeado`; paradas especiales no crean filas de pedido. El combustible atribuido se lee de `E04` sin recalcular como `Reparto del tramo`, con `(reparto del tramo)` en cada litro y costo (`INV-7`) y estados `sin atribución`, `atribución en cálculo`, `incompleto/no comparable` y `firme`/`en conciliación`. El veredicto guardado de `E05` distingue `completo`, `incompleto`, `excluido` (conserva datos marcados `no comparable` con motivo, autor y hora) y `sin veredicto (pendiente de evaluación)`; el viaje `cancelado` no muestra métricas. El resumen materializado se lee sin recalcular: `Resumen pendiente` no calcula al abrir y `Resumen en cálculo` muestra esqueletos y relectura sin disparar cálculo. `E06` vivirá como otra vista de la misma sección cuando exista.
- **Límite de capas:** El sistema abre máximo un modal sobre la vista; los detalles de unidad o viaje se despliegan debajo de la tabla.

→ Referencia visual aprobada: [system-direction.html](mockups/system-direction.html) ([DESIGN.md](DESIGN.md) y `EXPERIENCE.md` prevalecen en conflicto).

## Voice and Tone

El microcopy operativo usa español directo sin adornos ni exclamaciones. Usa los sustantivos del dominio (`Unidad`, `Viaje`, `Parada`, `Punto de entrega` o `Pin`, `Reparto`, `Incompleto`). Los textos siguientes son **ejemplos ilustrativos**; cada épica define su redacción final de pantalla:

| Sí (usar) | No (evitar) |
|---|---|
| `"Ruta disponible · 38 min (24.6 km)"` | `"¡Excelente! Tu ruta quedó lista 🚀"` |
| `"Fuera de cobertura: mueve el pin a una vía transitable"` | `"Error al calcular ruta"` |
| `"Ruteo no disponible: el servicio interno no respondió"` | `"Sin cobertura en este punto"` |
| `"18.40 L (reparto del tramo)"` | `"18.40 L consumidos"` |
| `"Métrica incompleta: excluye este viaje del promedio"` | `"El operador apagó su teléfono"` |
| `"Sin señal · 3 eventos en cola"` | `"Sin internet, intenta más tarde"` |
| `"Sin referencia: comparación incompleta"` | `"Sin datos de referencia"` |
| `"Incompleto: viaje V-12 sin veredicto · no comparable"` | `"Valor aproximado"` |
| `"Incluye 13.6 km estimados por hueco de telemetría"` | `"Kilómetros calculados"` |
| `"La fecha de la carga no puede ser anterior a su captura"` | `"Fecha inválida"` |
| `"Diferencia esperada: +23 min · real posterior al plan"` | `"Desvío de tiempo por tráfico"` |
| `"Diferencia esperada de tiempo: no es desvío ni tráfico"` | `"Retraso esperado por tráfico"` |
| `"Desvío sostenido: 4.8 km y 12 min fuera del corredor"` | `"Se desvió mucho"` |
| `"Sin atribución: este viaje no tiene reparto de combustible guardado"` | `"0.00 L · $0.00"` |
| `"Atribución en cálculo: E04 está calculando el reparto del tramo"` | `"Sin atribución"` |
| `"Resumen pendiente: no se calcula al abrir la vista"` | `"Cargando análisis…"` |
| `"Sin veredicto (pendiente de evaluación)"` | `"Pendiente / desconocido"` |
| `"Sin viajes cerrados para U-01 el 16 dic 2026"` | `"No hay datos"` |
| `"La fecha está fuera de la retención de 3 años. Puedes consultar desde el 17 dic 2023"` | `"Fecha inválida (400)"` |

## Component Patterns

- **Tarjeta y botones (`card-surface`, `button-primary`, `button-accent`):** El sistema agrupa paneles en `card-surface`, reserva `button-primary` para la acción principal y usa `button-accent` en acciones de mapa.
- **Maestro-Detalle (`data-table` + `detail-drawer`):** Al seleccionar una fila, el sistema resalta la fila en `data-table`, despliega `detail-drawer` debajo y centra el mapa derecho.
- **Franja de avisos (`alert-banner-*`):** En el área del `Supervisor`, la franja apila avisos abiertos ([D-8](../../architecture-geokontrol/decisiones-tecnicas.md#lo-que-decidiste-en-la-conversaci%C3%B3n), [INV-3](../prd-geokontrol/prd-geokontrol.md#invariants)) y ofrece acción directa para atender cada alerta.
- **Resultado del pin (`pin-result-card`):** El sistema muestra `Ruta disponible`, `Fuera de cobertura` o `Ruteo no disponible` y bloquea el guardado cuando no hay ruta ([AD-12](../arch-spine-geokontrol/arch-spine-geokontrol.md#ad-12--la-captura-del-pin-no-admite-excepciones-de-cobertura)).
- **Tarjeta de parada (`mobile-stop-card`):** `apps/mobile` muestra folio, referencia, botón de mapa externo, acceso a nota de faltantes y `signature-pad` por cada parada asignada.
- **Leyenda de mapa (`map-legend`):** El visor mantiene fija la leyenda diferenciando ruta planeada, trayectoria real, desvío y pin único. En `Análisis` (`E08`) suma las etiquetas textuales `Parada de entrega`/`Parada especial`, `Punto de corroboración (teléfono)` y `Punto no válido (excluido del corredor)`; la leyenda no depende solo del color.
- **Píldora de estado (`status-pill`):** El sistema etiqueta el combustible atribuido con `(reparto del tramo)` ([INV-7](../prd-geokontrol/prd-geokontrol.md#invariants)) y toda métrica parcial con `incompleto` ([INV-9](../prd-geokontrol/prd-geokontrol.md#invariants)). En Combustible, `abierto` usa variante neutra, `completo` usa `ok`, `incompleto` usa `warn` y `sin referencia` usa `warn`; el estado nunca depende solo del color. Los kilómetros estimados llevan la marca textual `estimado` y los tramos cerrados no congelados se muestran `en conciliación` hasta quedar `firme`. En `Análisis` (`E08`), `completo` usa `ok`, `incompleto`/`excluido`/`sin veredicto` usan `warn`, `cancelado` y `solo carga` usan `neutral`, y `no comparable`, `firme`, `en conciliación`, `resumen pendiente`, `resumen en cálculo`, `atribución en cálculo` y `sin atribución` siempre llevan texto además del color.
- **Combustible (`card-surface`, `data-table`, `detail-drawer`):** la captura de una carga es independiente de un viaje y se abre en un formulario en línea sobre la tabla de `Cargas`; la corrección y la fotografía del comprobante viven en el `detail-drawer` de la carga. La marca de tanque lleno exige elección explícita (no hay valor por defecto), la fotografía del comprobante y la nota son opcionales, y la unidad no se corrige después de capturar la carga. El detalle de un tramo muestra sus cargas (apertura, parciales, cierre), el reparto por viaje marcado como `reparto del tramo`, las piezas de viaje partido y la marca de kilómetros estimados. El promedio de flota vive en una tarjeta de contexto separada de la comparación de cada unidad.
- **Análisis (`E08`, `card-surface`, `data-table`, `detail-drawer`, `map-legend`):** vista `Planeado contra real` en `40/60` con barra lateral ocultable. El panel izquierdo contiene pestañas de modo `Lista de viajes` / `Por jornada`, filtros con `Unidad` (incluidas inactivas etiquetadas `· inactiva`), fechas operativas en `America/Mexico_City`, tabla de viajes cerrados con píldoras de veredicto y `no comparable` con motivo, y la ficha en `detail-drawer` debajo de la fila seleccionada. La ficha ordena `Tiempo del viaje` (`Diferencia esperada` firmada en minutos enteros con segundos de auditoría y origen del cierre), `Pedidos y paradas` (ETA planeado contra arribo de geocerca de `E05`, evidencia `E03` opcional con hora y canal, paradas especiales sin pedidos), `Trayectoria y corredor` (`Desvío del corredor` con salidas sostenidas, distancia y tiempo fuera; la diferencia esperada va aparte y nunca se llama desvío ni tráfico), `Combustible atribuido` (`Reparto del tramo` leído de `E04` con `(reparto del tramo)`, estados `sin atribución`/`atribución en cálculo`/`incompleto no comparable` y `firme`/`en conciliación`) y `Estado del resumen` por componente. El mapa derecho dibuja ruta planeada, trayectoria real, desvío, paradas, corroboración y puntos no válidos. `cancelado` no muestra métricas; `excluido` conserva datos disponibles marcados `no comparable` con motivo, autor y hora; `sin ruta planeada vigente` pinta la trayectoria real sin corredor; el resumen pendiente no se calcula al abrir la vista y el resumen en cálculo se relee sin calcular. No hay acciones de escritura: solo filtros, selección, `Reintentar` y `Actualizar` (relectura).

## State Patterns

| Estado | Superficie | Comportamiento del sistema |
|---|---|---|
| **Carga inicial** | `apps/web` (`40/60`) | El sistema muestra esqueletos en `data-table` y en el mapa sin bloquear la barra lateral. |
| **Carga en validación** | Mostrador (`E01`) y `apps/mobile` (`E03`) | El sistema deshabilita el botón de envío y muestra indicador de progreso mientras consulta OSRM o sincroniza. |
| **Foco de teclado** | `apps/web` | El navegador dibuja `focus-ring` de `2 px` sobre filas, botones y el botón de menú lateral. |
| **Vacío operativo** | `E01`..`E08`, `apps/mobile` | El panel muestra el conteo real (unidades, pedidos o dispositivos) y un botón hacia el siguiente paso del rol. |
| **Fuera de cobertura** | Mostrador (`E01`) | El sistema muestra `Fuera de cobertura`, bloquea el guardado y mantiene editable el pin en el mapa. |
| **Ruteo no disponible** | Mostrador (`E01`) | El sistema muestra `Ruteo no disponible`, registra incidente operativo y bloquea el guardado sin estimar a mano. |
| **Error de guardado** | `apps/web` | El sistema conserva los campos capturados y muestra el mensaje del error debajo del formulario sin recargar la página. |
| **Desconexión SSE** | Tablero Vivo (`E05`, [AD-9](../arch-spine-geokontrol/arch-spine-geokontrol.md#ad-9--el-mapa-vivo-se-sirve-por-eventos-del-servidor)) | El tablero muestra `Reconectando flujo en vivo`, mantiene la última proyección visible y reanuda al reconectar. |
| **Cola offline móvil** | `apps/mobile` (`E03`) | La app muestra `Sin señal · N eventos en cola`, guarda puntos y firmas localmente y sincroniza al reconectar ([INV-14](../prd-geokontrol/prd-geokontrol.md#invariants)). |
| **Puntos atrasados** | Tablero Vivo (`E05`) | El normalizador inserta el lote por hora de origen sin mover el pin vivo ni disparar alertas ([INV-6](../prd-geokontrol/prd-geokontrol.md#invariants)). |
| **Permiso de rol denegado** | `apps/web` | El sistema oculta las vistas no autorizadas en la navegación y redirige accesos por URL directa al inicio del rol. El `Administrador` no abre `/combustible` ni captura cargas; solo edita la referencia en el catálogo de unidades. El `Dueño` ve `/combustible` sin acciones de captura, corrección ni foto. En `Análisis` (`E08`), `Dueño` y `Supervisor` ven la misma vista en solo lectura; `Vendedor` y `Administrador` no ven `Análisis` y la URL directa redirige a `/mostrador` o `/admin/cuentas`. |
| **Permiso móvil denegado** | `apps/mobile` (`E03`) | Si faltan permisos de GPS o cámara, la app muestra aviso para abrir ajustes y recuerda captura en mostrador. |
| **Métrica incompleta** | Combustible (`E04`), Análisis (`E06`, `E08`) | El sistema marca el tramo con `incompleto` y su motivo, no lo presenta como comparable a uno completo y, en Combustible, lo lista aparte y lo excluye del promedio de flota ([INV-9](../prd-geokontrol/prd-geokontrol.md#invariants)). Los kilómetros estimados de un hueco se marcan como `estimado`. En `E08`, el veredicto `incompleto` o `sin veredicto (pendiente de evaluación)` y toda métrica afectada (tiempo, parada/pedido, corredor o combustible) llevan `incompleto` + `no comparable` con motivos legibles; el `excluido` marca sus datos disponibles como `no comparable`; el `cancelado` no muestra métricas. |
| **Ventana inicial de Análisis (`E08`)** | Análisis (`/analisis/planeado-contra-real`) | Sin filtros, `Lista de viajes` muestra los viajes cerrados de los últimos siete días calendario en `America/Mexico_City` (`hoy − 6` a `hoy` por `operational_date`), ampliable hasta la retención de tres años. `Por jornada` exige `Unidad` y `Fecha` operativa. Fecha futura, inválida, invertida o fuera de retención muestra franja `danger` con el mensaje y conserva la última lista; el vacío de jornada nombra unidad y fecha y el vacío de ventana inicial distingue «sin viajes cerrados en los últimos 7 días». |
| **Resumen pendiente / en cálculo (`E08`)** | Ficha de viaje y mapa | `Resumen pendiente` aparece cuando no hay resumen materializado y no se calcula al abrir la vista; `Resumen en cálculo` muestra píldora, esqueletos y relectura automática sin disparar cálculo. El congelamiento se muestra por componente (`Tiempo, pedidos y desvío` y `Combustible`) como `firme desde …` o `en conciliación`; `sin atribución` no bloquea el congelamiento del resto. |
| **Viaje cancelado vs excluido (`E08`)** | Lista y ficha de Análisis | Cancelado: estado, motivo y hora de cancelación, sin métricas, mapa sin trayectoria. Excluido tras salir: motivo, autor y hora de exclusión y datos disponibles marcados `no comparable`. `Sin veredicto` no se inventa ni se presenta como comparable. |
| **Combustible atribuido en Análisis (`E08`)** | Ficha de viaje | Leído de `E04` sin recalcular como `Reparto del tramo`; litros y costo con `(reparto del tramo)` ([INV-7](../prd-geokontrol/prd-geokontrol.md#invariants)); por tramo y total del viaje; `sin atribución` sin ceros, `atribución en cálculo` distinto de sin atribución, e `incompleto` con motivos de `E04` que vuelve el total no comparable; píldoras `firme`/`en conciliación`. |
| **Diferencia esperada separada del desvío (`E08`)** | Ficha y mapa de Análisis | La diferencia de tiempo real contra planeado se rotula siempre `Diferencia esperada` (minutos enteros firmados y segundos de auditoría) y nunca como desvío ni tráfico. El `Desvío del corredor` es solo la salida geométrica sostenida con ancho y regla de `E05` (`AD-10`), con distancia y tiempo fuera; sin ruta planeada vigente o sin puntos suficientes se marca incompleto con motivo. |
| **Sin referencia** | Combustible y catálogo de unidades (`E04`, `E09`) | La unidad se marca `sin referencia`; la comparación de su tramo queda incompleta y sin desviación ([INV-9](../prd-geokontrol/prd-geokontrol.md#invariants)). En el catálogo, el campo vacío guarda `null` y solo el `Administrador` fija o edita la referencia en `L/100 km`. |
| **Tramo abierto** | Combustible (`E04`) | El tramo acumula litros y costo de las parciales; no muestra distancia, reparto ni comparación hasta que la siguiente carga llena lo cierra. |
| **Tramo en conciliación / firme** | Combustible (`E04`) | Un tramo cerrado no congelado se muestra `en conciliación` y puede recalcularse con puntos atrasados; al congelarse sus veredictos queda `firme` y su reparto y comparación ya no cambian. |
| **Carga en tramo firme** | Combustible (`E04`) | Una corrección que cambie litros, costo, marca de lleno u hora se rechaza con `409 FUEL_SEGMENT_FROZEN`; la nota y la fotografía del comprobante sí se pueden corregir con su revisión. |
| **Captura de carga sin viaje** | Combustible (`E04`) | El `Supervisor` captura unidad, litros, costo en MXN, marca de tanque lleno y hora de captura, con fotografía del comprobante y nota opcionales, sin exigir un viaje previo ni kilometraje manual. Una fecha anterior a la captura se rechaza ([INV-18](../prd-geokontrol/prd-geokontrol.md#invariants)). |

## Interaction Primitives

- **Selección en tabla:** El usuario hace clic o presiona `Enter` sobre una fila para abrir `detail-drawer` debajo y centrar el mapa; en superficies sin mapa, como `Combustible`, el detalle se despliega debajo de la fila sin mover el mapa. En `Análisis` (`E08`) la selección abre la ficha del viaje debajo de la fila y centra el mapa derecho; `Escape` o clic en la misma fila lo cierra y devuelve el foco.
- **Filtros y modos de Análisis (`E08`):** `Lista de viajes` y `Por jornada` son pestañas enlazables; los filtros se aplican con `Enter`/`Aplicar filtros`/`Consultar jornada`; `Limpiar filtros` restablece el modo activo; `Reintentar` y `Actualizar` solo repiten lecturas y nunca disparan recálculo.
- **Alternancia de menú:** El supervisor o el dueño pulsa el botón de menú para alternar la barra lateral entre `205 px` y `0 px`.
- **Captura y corrección de carga:** en `Combustible`, la captura se abre en línea sobre la tabla de `Cargas` y la corrección en el `detail-drawer` de la carga. La fotografía del comprobante se adjunta después de guardar la carga; si falla la foto, la carga ya guardada se conserva y la foto se puede reintentar. Un solo formulario de carga abierto a la vez y `Escape` lo cierra devolviendo el foco al disparador.
- **Firma única antes de guardar:** En `apps/mobile`, el cliente o el operador borra y repite el trazo antes de guardar; al confirmar, el sistema vuelve inmutable la firma ([INV-16](../prd-geokontrol/prd-geokontrol.md#invariants)).
- **Objetivos táctiles:** En `apps/mobile`, cada botón de acción y zona de firma mide al menos `44 px` de alto (`48 px` en confirmaciones).

## Key Flows

### UJ-1 — Del pedido a la entrega firmada

1. **Vendedor (Mostrador):** Inicia sesión en la vista `40/60`, captura folio ERP, cliente, domicilio, fecha aproximada y coloca el pin (`E01`).
2. **Clímax de mostrador:** El backend consulta OSRM y devuelve `Ruta disponible` con el primer tiempo estimado; el vendedor guarda el pin una sola vez ([INV-12](../prd-geokontrol/prd-geokontrol.md#invariants)).
3. **Supervisor (Despacho):** Agrupa pedidos por punto verificado y asigna unidad y operador. Si la unidad necesita cargar combustible, crea en la consola de despacho un Viaje sin entregas con una única parada en una gasolinera del catálogo (`E02`, `E04`); el viaje sale y vuelve al centro de distribución, cumple el ciclo normal del viaje y no se encadena con un viaje de reparto.
4. **Operador (`apps/mobile`):** Recorre la hoja de ruta y captura firma digital y nota de faltantes en cada parada (`E03`).
5. **Supervisor (Combustible):** Cuando lo decide, sin exigir un viaje previo, captura la carga en la sección `Combustible`: unidad, litros, costo en MXN, marca de tanque lleno y hora de captura, con fotografía del comprobante y nota opcionales; no captura kilometraje a mano. El sistema guarda autor y hora y asocia la carga a la unidad (`E04`). Si corrige una carga guardada, el sistema registra autor y hora y recalcula el tramo afectado.
6. **Cierre:** El sistema cierra el viaje por geocerca al regreso al centro de distribución, o el supervisor ejecuta cierre manual cuando falta dato ([INV-5](../prd-geokontrol/prd-geokontrol.md#invariants), `E05`).
- **Rutas de fallo:** Si OSRM responde `Fuera de cobertura` o `Ruteo no disponible`, el sistema bloquea el guardado ([AD-12](../arch-spine-geokontrol/arch-spine-geokontrol.md#ad-12--la-captura-del-pin-no-admite-excepciones-de-cobertura)). Sin señal en ruta, `apps/mobile` encola puntos y firmas ([INV-14](../prd-geokontrol/prd-geokontrol.md#invariants)). Si la unidad arranca sin telemetría, la franja alerta al supervisor ([INV-3](../prd-geokontrol/prd-geokontrol.md#invariants)). En Combustible, una fecha de carga anterior a su captura se rechaza ([INV-18](../prd-geokontrol/prd-geokontrol.md#invariants)); una corrección sobre un tramo firme no cambia litros, costo, marca de lleno ni hora.

### UJ-1a — Cuando el operador no lleva teléfono

1. **Supervisor:** Asigna el viaje normalmente mientras el localizador instalado registra posición e ignición (`E02`, `E05`).
2. **Operador:** Recaba firma en documento físico en cada parada.
3. **Clímax en mostrador:** Al regreso, el supervisor abre `Mostrador sin teléfono`, captura la entrega y adjunta foto del documento firmado (`E03`).
- **Rutas de fallo:** El sistema etiqueta el evento como captura en mostrador ([INV-8](../prd-geokontrol/prd-geokontrol.md#invariants)) y exige autor y hora sin alterar la ruta planeada.

### UJ-2 — La consulta del dueño

1. **Dueño (Gerencia):** Inicia sesión en su vista `40/60` con menú ocultable y abre `Combustible` (`E04`) desde su barra lateral o `Planeado contra real` (`E08`).
2. **Vista global de Combustible:** En `Vista global` ve el promedio de flota como contexto ponderado por kilómetros, el último tramo cerrado de cada unidad con su comparación contra la referencia de esa unidad y los tramos incompletos listados aparte. El dueño no captura ni corrige cargas ni fotos; la vista es de solo lectura.
3. **Detalle del tramo:** Abre un tramo y ve sus cargas, el reparto por viaje marcado como `reparto del tramo` ([INV-7](../prd-geokontrol/prd-geokontrol.md#invariants)), la pieza de un viaje partido si una carga llena ocurrió a mitad, los kilómetros estimados marcados y la comparación en `km/L` contra la referencia con la que se calculó.
4. **Selección en viajes (`Análisis`):** Abre `Análisis` → `Planeado contra real`; la ventana inicial en `Lista de viajes` trae los viajes cerrados de los últimos siete días calendario en `America/Mexico_City` (hoy − 6 a hoy), o cambia a `Por jornada` con unidad y fecha. Selecciona un viaje en `data-table`; el `detail-drawer` muestra tiempo planeado contra real con la `Diferencia esperada` (nunca desvío ni tráfico), el arribo por parada/pedido contra ETA con evidencia `E03` opcional, el `Desvío del corredor` separado y el combustible atribuido como `Reparto del tramo` leído de `E04`; el mapa derecho muestra trayectoria real contra corredor planeado. La ficha es de solo lectura, incluye viajes de solo carga y marca cancelados/excluidos como `no comparable`; si el veredicto es incompleto o no hay veredicto, lo advierte con su motivo (`INV-9`), y si el resumen está pendiente o en cálculo lo indica sin recalcular.
5. **Comparación:** Abre `Comparación histórica` para contrastar periodos contra la referencia de cada unidad (`E06`).
- **Rutas de fallo:** Si un tramo tiene viajes incompletos o sin veredicto, el sistema lo marca `incompleto` con su motivo, no lo presenta como comparable y lo lista aparte del promedio de flota; si la unidad no tiene referencia, la marca `sin referencia` y su comparación queda incompleta ([INV-9](../prd-geokontrol/prd-geokontrol.md#invariants)). Los kilómetros estimados por huecos de telemetría se muestran marcados como estimados. En `Análisis`, un viaje sin ruta planeada vigente o sin puntos suficientes marca su corredor incompleto; un viaje cancelado no muestra métricas; un excluido conserva sus datos marcados `no comparable`; un resumen pendiente no se calcula al abrir y un resumen en cálculo se relee sin recalcular.
- **Referencia de la unidad:** el `Administrador` fija o edita el rendimiento de referencia por unidad en `L/100 km` desde `/admin/catalogos/unidades`; la comparación nueva usa la nueva referencia y las anteriores conservan la suya (`E04`).
