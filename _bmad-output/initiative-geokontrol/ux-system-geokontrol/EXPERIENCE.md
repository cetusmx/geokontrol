---
name: Geokontrol
status: final
sources:
  - ../initiative-geokontrol.md
  - ../prd-geokontrol/prd-geokontrol.md
  - ../arch-spine-geokontrol/arch-spine-geokontrol.md
  - ../../architecture-geokontrol/decisiones-tecnicas.md
updated: "2026-12-06"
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
| **Supervisor** (`apps/web`) | Barra lateral ocultable + franja de avisos + **40%** KPIs, tabla y detalle + **60%** mapa | Mapa en vivo (`E05`), Despacho (`E02`), Combustible (`E04`), Mostrador sin teléfono (`E03`), Dispositivos (`E07`) |
| **Dueño** (`apps/web`) | Barra lateral ocultable + **40%** KPIs, tabla de viajes y detalle + **60%** mapa (solo lectura operativa) | Planeado contra real (`E08`), Comparación histórica (`E06`), Mapa en vivo en consulta (`E05`) |
| **Administrador** (`apps/web`) | Barra superior compacta + ancho completo (sin mapa `40/60`) | Gestión de cuentas, roles, restablecimiento temporal de contraseñas y datos de empresa (`E01`) |
| **Operador** (`apps/mobile`) | Pantalla única autenticada por dispositivo, sin menú administrativo | Hoja de ruta asignada, enlace al mapa, nota de faltantes y firma táctil (`E03`) |

- **Menú ocultable:** `Supervisor` y `Dueño` alternan la barra lateral desde la barra superior para ampliar el área `40% / 60%`.
- **Límite de capas:** El sistema abre máximo un modal sobre la vista; los detalles de unidad o viaje se despliegan debajo de la tabla.

→ Referencia visual aprobada: [system-direction.html](mockups/system-direction.html) ([DESIGN.md](DESIGN.md) y `EXPERIENCE.md` prevalecen en conflicto).

## Voice and Tone

El microcopy operativo usa español directo sin adornos ni exclamaciones. Usa los sustantivos del dominio (`Unidad`, `Viaje`, `Parada`, `Punto de entrega` o `Pin`, `Reparto`, `Incompleto`). Los textos siguientes son **ejemplos ilustrativos**; cada épica define su redacción final de pantalla:

| Sí (usar) | No (evitar) |
|---|---|
| `"Ruta disponible · 38 min (24.6 km)"` | `"¡Excelente! Tu ruta quedó lista 🚀"` |
| `"Fuera de cobertura: mueve el pin a una vía transitable"` | `"Error al calcular ruta"` |
| `"Ruteo no disponible: el servicio interno no respondió"` | `"Sin cobertura en este punto"` |
| `"18.4 L (reparto del tramo)"` | `"18.4 L consumidos"` |
| `"Métrica incompleta: excluye este viaje del promedio"` | `"El operador apagó su teléfono"` |
| `"Sin señal · 3 eventos en cola"` | `"Sin internet, intenta más tarde"` |

## Component Patterns

- **Tarjeta y botones (`card-surface`, `button-primary`, `button-accent`):** El sistema agrupa paneles en `card-surface`, reserva `button-primary` para la acción principal y usa `button-accent` en acciones de mapa.
- **Maestro-Detalle (`data-table` + `detail-drawer`):** Al seleccionar una fila, el sistema resalta la fila en `data-table`, despliega `detail-drawer` debajo y centra el mapa derecho.
- **Franja de avisos (`alert-banner-*`):** En el área del `Supervisor`, la franja apila avisos abiertos ([D-8](../../architecture-geokontrol/decisiones-tecnicas.md#lo-que-decidiste-en-la-conversaci%C3%B3n), [INV-3](../prd-geokontrol/prd-geokontrol.md#invariants)) y ofrece acción directa para atender cada alerta.
- **Resultado del pin (`pin-result-card`):** El sistema muestra `Ruta disponible`, `Fuera de cobertura` o `Ruteo no disponible` y bloquea el guardado cuando no hay ruta ([AD-12](../arch-spine-geokontrol/arch-spine-geokontrol.md#ad-12--la-captura-del-pin-no-admite-excepciones-de-cobertura)).
- **Tarjeta de parada (`mobile-stop-card`):** `apps/mobile` muestra folio, referencia, botón de mapa externo, acceso a nota de faltantes y `signature-pad` por cada parada asignada.
- **Leyenda de mapa (`map-legend`):** El visor mantiene fija la leyenda diferenciando ruta planeada, trayectoria real, desvío y pin único.
- **Píldora de estado (`status-pill`):** El sistema etiqueta el combustible atribuido con `(reparto)` ([INV-7](../prd-geokontrol/prd-geokontrol.md#invariants)) y todo viaje parcial con `Incompleto` ([INV-9](../prd-geokontrol/prd-geokontrol.md#invariants)).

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
| **Permiso de rol denegado** | `apps/web` | El sistema oculta las vistas no autorizadas en la navegación y redirige accesos por URL directa al inicio del rol. |
| **Permiso móvil denegado** | `apps/mobile` (`E03`) | Si faltan permisos de GPS o cámara, la app muestra aviso para abrir ajustes y recuerda captura en mostrador. |
| **Métrica incompleta** | Análisis (`E06`, `E08`) | El sistema marca el viaje con `Incompleto` y lo excluye de comparaciones contra viajes completos ([INV-9](../prd-geokontrol/prd-geokontrol.md#invariants)). |

## Interaction Primitives

- **Selección en tabla:** El usuario hace clic o presiona `Enter` sobre una fila para abrir `detail-drawer` debajo y centrar el mapa.
- **Alternancia de menú:** El supervisor o el dueño pulsa el botón de menú para alternar la barra lateral entre `205 px` y `0 px`.
- **Firma única antes de guardar:** En `apps/mobile`, el cliente o el operador borra y repite el trazo antes de guardar; al confirmar, el sistema vuelve inmutable la firma ([INV-16](../prd-geokontrol/prd-geokontrol.md#invariants)).
- **Objetivos táctiles:** En `apps/mobile`, cada botón de acción y zona de firma mide al menos `44 px` de alto (`48 px` en confirmaciones).

## Key Flows

### UJ-1 — Del pedido a la entrega firmada

1. **Vendedor (Mostrador):** Inicia sesión en la vista `40/60`, captura folio ERP, cliente, domicilio, fecha aproximada y coloca el pin (`E01`).
2. **Clímax de mostrador:** El backend consulta OSRM y devuelve `Ruta disponible` con el primer tiempo estimado; el vendedor guarda el pin una sola vez ([INV-12](../prd-geokontrol/prd-geokontrol.md#invariants)).
3. **Supervisor (Despacho):** Agrupa pedidos por punto verificado, asigna unidad y operador, y registra salidas de combustible encadenadas si aplica (`E02`, `E04`).
4. **Operador (`apps/mobile`):** Recorre la hoja de ruta y captura firma digital y nota de faltantes en cada parada (`E03`).
5. **Supervisor (Regreso):** Al regresar la unidad al almacén, recibe el comprobante del operador y captura litros, costo y odómetro (`E04`).
6. **Cierre:** El sistema cierra el viaje por geocerca al regreso al corralón, o el supervisor ejecuta cierre manual cuando falta dato ([INV-5](../prd-geokontrol/prd-geokontrol.md#invariants), `E05`).
- **Rutas de fallo:** Si OSRM responde `Fuera de cobertura` o `Ruteo no disponible`, el sistema bloquea el guardado ([AD-12](../arch-spine-geokontrol/arch-spine-geokontrol.md#ad-12--la-captura-del-pin-no-admite-excepciones-de-cobertura)). Sin señal en ruta, `apps/mobile` encola puntos y firmas ([INV-14](../prd-geokontrol/prd-geokontrol.md#invariants)). Si la unidad arranca sin telemetría, la franja alerta al supervisor ([INV-3](../prd-geokontrol/prd-geokontrol.md#invariants)).

### UJ-1a — Cuando el operador no lleva teléfono

1. **Supervisor:** Asigna el viaje normalmente mientras el localizador instalado registra posición e ignición (`E02`, `E05`).
2. **Operador:** Recaba firma en documento físico en cada parada.
3. **Clímax en mostrador:** Al regreso, el supervisor abre `Mostrador sin teléfono`, captura la entrega y adjunta foto del documento firmado (`E03`).
- **Rutas de fallo:** El sistema etiqueta el evento como captura en mostrador ([INV-8](../prd-geokontrol/prd-geokontrol.md#invariants)) y exige autor y hora sin alterar la ruta planeada.

### UJ-2 — La consulta del dueño

1. **Dueño (Gerencia):** Inicia sesión en su vista `40/60` con menú ocultable y abre `Planeado contra real` (`E08`).
2. **Selección:** Filtra la semana anterior y selecciona un viaje en `data-table`.
3. **Clímax de auditoría:** `detail-drawer` y el mapa muestran tiempo planeado contra real, desvío del corredor y combustible atribuido como reparto ([INV-7](../prd-geokontrol/prd-geokontrol.md#invariants)) sin llamar al operador.
4. **Comparación:** Abre `Comparación histórica` para contrastar periodos contra la referencia de cada unidad (`E06`).
- **Rutas de fallo:** Si el viaje tiene huecos fuera del umbral, el sistema muestra `Incompleto` y lo separa de promedios completos ([INV-9](../prd-geokontrol/prd-geokontrol.md#invariants)).
