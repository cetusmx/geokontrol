---
title: "Geokontrol — Sistema UX de la iniciativa"
template: ux-system
label: "System UX Design"
version: 1.1.0
category: ux-product
status: final
created: "2026-12-06"
updated: "2026-12-25"
sources:
  - "_bmad-output/initiative-geokontrol/initiative-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/architecture-geokontrol/decisiones-tecnicas.md"
  - "AGENTS.md"
---

# Geokontrol — Sistema UX de la iniciativa

## Table of Contents

- [Design brief and foundation](#design-brief-and-foundation)
- [Visual identity and tokens](#visual-identity-and-tokens)
- [Information architecture](#information-architecture)
- [Component and state patterns](#component-and-state-patterns)
- [Interaction and accessibility](#interaction-and-accessibility)
- [Key system flows](#key-system-flows)
- [Artifacts and handoffs](#artifacts-and-handoffs)
- [Open questions](#open-questions)

## Design brief and foundation

- **Iniciativa:** [initiative-geokontrol.md](../initiative-geokontrol.md) · **PRD:** [prd-geokontrol.md](../prd-geokontrol/prd-geokontrol.md) · **Espina técnica:** [arch-spine-geokontrol.md](../arch-spine-geokontrol/arch-spine-geokontrol.md) · **Decisiones:** [decisiones-tecnicas.md](../../architecture-geokontrol/decisiones-tecnicas.md)
- **Contratos pares:** [DESIGN.md](DESIGN.md) y [EXPERIENCE.md](EXPERIENCE.md).
- **Plataformas:** Web en React 19 (`apps/web`) para Vendedor, Supervisor, Dueño y Administrador; app móvil en React Native (`apps/mobile`, E03) para Operador y firma del cliente final.
- **Postura visual:** Capa de marca sobre **Tailwind CSS**, con **legibilidad práctica de operación** y **logotipo diferido** (marca tipográfica temporal *Geokontrol*).

## Visual identity and tokens

- **Paleta aprobada:** **2. Cartografía Táctica** en **Modo Día** y **Modo Noche** (ver comparativa en [color-themes.html](mockups/color-themes.html) y tokens completos en [DESIGN.md#colors](DESIGN.md#colors)).
- **Tipografía, formas y densidad:** Sans-serif Tailwind con cifras tabulares (`tabular-nums`), monoespaciada para folios/IMEI, UUIDv7 y códigos de emparejamiento y bordes nítidos de herramienta operativa — ver [DESIGN.md#typography](DESIGN.md#typography) y [DESIGN.md#shapes](DESIGN.md#shapes).

## Information architecture

- Arquitectura separada por permisos de rol (`AD-14` / `D-11`) con proporción unificada **40% panel operativo / 60% mapa** para los roles operativos/auditoría, menú lateral ocultable en Supervisor y Dueño, superficies sin mapa a ancho completo con barra lateral ocultable (Combustible, `E04`; Dispositivos, `E07`), y vista administrativa dedicada sin mapa para Administrador, con el campo de referencia de rendimiento por unidad en la pestaña `Unidades` del catálogo (`E09`/`E04`). Sección **Dispositivos** (`/dispositivos`, `E07`) para `Supervisor` (administra localizadores `FMC130` y `FMC003`, alta por lote con modelo y variante MCIB0 por fila, vínculos, verificación en sitio, evidencia dinámica por modelo `montaje`+`fusible`/`montaje`+`conexion_obd`, correcciones posteriores, acuse y exportación) y `Dueño` (solo lectura), con pestañas `Inventario`, `Línea diaria` y `Puerta Fase 1`, modelo visible en inventario y ficha para ambos roles sin filtro por modelo (decisión del dueño 2026-12-25), columna discreta `Traccar` en inventario y sección `Sincronización con Traccar` en la ficha (estado `registrado`/`pendiente`/`error`, intentos, horas y error legible, en solo lectura para ambos roles, con reintento automático del worker cada 60 s y sin botón de reintento manual), verificación en sitio dedicada con cinco pasos iguales para ambos modelos, causas por modelo, advertencia OBD-II no bloqueante en FMC003 (puerto no conmutado y riesgo de desconexión, guía estática de ignición por voltaje 12/24 V o RPM por OBD sin campo de fuente configurada, sin sexto paso ni lista de elegibilidad OBD-II), correcciones posteriores como defecto nuevo inmutable sin nueva firma de revisión y sin mover el semáforo, cuya señal de defectos solo cuenta los defectos corregidos en la revisión del mismo día, aviso discreto no bloqueante si la sincronización Traccar está pendiente o en error, nota de que Fase 1/cohorte/traza real son solo FMC130 y FMC003 para candidatos sin bloqueo duro por fase, y tarjeta/franja de línea diaria y escalamiento en el tablero `E05`; `Vendedor`/`Administrador` fuera. Sección **Análisis** (`/analisis`, `E08`) para `Dueño` y `Supervisor` en solo lectura, con `Planeado contra real` en proporción `40/60` (lista/ficha + mapa de trayectoria contra corredor), entrada por defecto de últimos 7 días ampliable a 3 años o por jornada de unidad + fecha, y `Vendedor`/`Administrador` fuera — contrato completo en [EXPERIENCE.md#information-architecture](EXPERIENCE.md#information-architecture). Sección **Entregas** (`/entregas`, `E03`) para `Supervisor` (`Evidencia`, `Mostrador sin teléfono` en `/entregas/mostrador` y `Teléfonos` en `/entregas/telefonos`) y `Dueño` (`Evidencia` en solo lectura), sin mapa y a ancho completo con barra lateral ocultable: evidencia por viaje/pedido con canal `campo`/`mostrador`, tipo `firma`/`foto_documento`, firma o fotografía servida por API autenticada, solo lo sincronizado; captura en mostrador solo supervisor con foto obligatoria del documento firmado y un evento por pedido cubierto; teléfonos emparejados con código/QR temporal de un solo uso por viaje publicado, última sincronización, revocación inmediata con cola local conservada, re-vinculación, descarte explícito de pendientes con autor/hora/cantidad y publicar otro viaje; corrección de tripulación de viaje cerrado antes de congelar el veredicto con unidad inmutable (`INV-19`) e historial append-only; `Dueño` solo lectura; `Vendedor`/`Administrador` fuera y redirigidos. App del operador (`apps/mobile`, `E03`) sin cuenta ni sesión (`AD-5`): emparejamiento por código/QR temporal, hoja de ruta del único viaje publicado sin conexión, captura por pedido de firma táctil con nombre de quien recibe obligatorio, rol/nota y nota de faltantes opcionales amarradas a la firma, firma compartida en la parada, evento inmutable al guardar (`INV-16`), cola offline con UUIDv7 y estado por elemento, GPS de respaldo solo con viaje `en_curso` (cadencia 60/300 s, precisión > 100 m no válida, nunca define presencia), cierre sugerido que no cierra el viaje y sin ETA/alertas/OSRM en el dispositivo.

## Component and state patterns

- Patrón Maestro-Detalle desplegable en línea, franja de avisos exclusiva en tablero (`D-8`), tres resultados excluyentes de pin (`AD-12`), cola offline móvil (`INV-14`), marcación explícita de reparto (`INV-7`) e incompletitud (`INV-9`), captura independiente de carga con marca de tanque lleno y comprobante opcional, `sin referencia` y kilómetros estimados (`E04`); en `Dispositivos` (`E07`) inventario y ficha de salud con `sin dato` y modelo visible (`FMC130`/`FMC003`) junto a variante MCIB0, columna `Traccar` y sección `Sincronización con Traccar` (`registrado`/`pendiente`/`error`, intentos, último intento, última sincronización y error legible; sin botón de reintento manual; reintento automático cada 60 s), refresco cada 45 s sin SSE nuevo, alta por lote en línea con captura manual confirmada y marcada `excepción manual`, selector explícito de modelo `FMC130`/`FMC003` por fila sin preselección y rechazo de desconocido o sin confirmar por el servidor con motivo (sin camino «otro modelo»), variante MCIB0 por fila y lote parcial (el alta no se bloquea ni se revierte si Traccar falla; nota de Fase 1 solo FMC130 y FMC003 para candidatos sin bloqueo duro por fase), confirmación en línea de reasignación/repuesto con historia intacta (`AD-2`), verificación en sitio de cinco pasos con causa probable según modelo, advertencia OBD-II no bloqueante y guía estática de ignición FMC003 sin campo de fuente configurada, aviso discreto no bloqueante de sincronización, evidencia dinámica por modelo (`montaje`+`fusible` o `montaje`+`conexion_obd`) por API autenticada, revisión del día por segunda persona y correcciones posteriores como defecto nuevo sin editar lo firmado ni requerir nueva firma de revisión, con nota de que solo los defectos corregidos en la revisión del mismo día cuentan para la puerta y que la corrección posterior no mueve el semáforo retroactivamente, línea diaria como fotografía no recalculada con vacío explícito y escalamiento con aviso en tablero y acuse solo supervisor, puerta Fase 1 de solo lectura con tres señales, nota de cohorte FMC130 y fixture JSON versionado exportado solo por supervisor, y dueño en solo lectura sin controles de escritura, corrección posterior ni reintento manual; y en `Análisis` (`E08`) `Diferencia esperada` separada del `Desvío del corredor`, ficha de solo lectura con arribo `E05` + evidencia `E03` opcional, `Reparto del tramo` con `(reparto del tramo)` y estados `sin atribución`/`atribución en cálculo`/`firme`, resumen pendiente/en cálculo sin recalcular y cancelado sin métricas frente a excluido marcado `no comparable`; y en `Entregas` y app del operador (`E03`) emparejamiento con código/QR temporal de un solo uso por viaje publicado y `pendiente de canje`, `Evidencia` en `data-table` + `detail-drawer` con tarjetas de evidencia campo/mostrador, firma/fotografía autenticada y estados de imagen, mostrador en línea con foto obligatoria y datos de recepción opcionales, `Teléfonos` con revocación/descarte explícito/re-vinculación, corrección de tripulación en línea con unidad bloqueada e historial append-only, dueño en solo lectura; en `apps/mobile` `signature-pad` con `Borrar firma`, firma compartida por parada, `Evento guardado` inmutable, `Cliente no firma` sin nota sustituta, cola offline con contador y estado por elemento, aviso de almacenamiento, `GPS activo · respaldo`/`GPS en pausa`/`GPS sin permiso`, `Señalar regreso al corralón` con resultados de compuerta/telemetría y `Teléfono revocado` con cola conservada — ver [EXPERIENCE.md#component-patterns](EXPERIENCE.md#component-patterns) y [EXPERIENCE.md#state-patterns](EXPERIENCE.md#state-patterns).

## Interaction and accessibility

- Selección directa en tabla con sincronización de mapa, máximo un modal encima en web, objetivos táctiles `≥ 44px` en ruta y firma inmutable al guardar (`INV-16`); en `Dispositivos` (`E07`) confirmaciones en línea de vínculo/repuesto/baja, acuse de escalamiento, firma de revisión y registro de corrección posterior, selección explícita de modelo por fila, captura de las dos fotos obligatorias del modelo con cámara o archivo, advertencia OBD-II no bloqueante en FMC003, descarga del fixture en la puerta Fase 1 y refresco de 45 s que conserva la pill/detalle de sincronización con Traccar sin reintento manual; en `Entregas` (`E03`) confirmaciones y paneles en línea de emparejamiento/revocación/descarte/re-vinculación/corrección, captura de foto con vista previa y reintento, `detail-drawer` con `Ver más grande` en línea, y en la app firma editable solo antes de guardar, `Reintentar sincronización` global y por error con deduplicación por UUIDv7, aviso de almacenamiento sin descarte silencioso y `Señalar regreso al corralón` con confirmación que aclara que no cierra el viaje — ver [EXPERIENCE.md#interaction-primitives](EXPERIENCE.md#interaction-primitives).

## Key system flows

- Recorridos maestros del sistema estructurados por protagonista, clímax y rutas de fallo en [EXPERIENCE.md#key-flows](EXPERIENCE.md#key-flows): `UJ-1 — Del pedido a la entrega firmada`, `UJ-1a — Cuando el operador no lleva teléfono` y `UJ-2 — La consulta del dueño`.

> En caso de conflicto entre prototipos o bocetos y los contratos escritos, prevalecen [DESIGN.md](DESIGN.md) y [EXPERIENCE.md](EXPERIENCE.md).

## Artifacts and handoffs

- **Prototipos promovidos (referencia):** [system-direction.html](mockups/system-direction.html) (dirección unificada por rol `40/60`, sidebar ocultable, Maestro-Detalle y Día/Noche) y [color-themes.html](mockups/color-themes.html) (selección de paleta Cartografía Táctica). Por épica: `ux-epic-combustible`, `ux-epic-planeado-contra-real`, `ux-epic-dispositivos` y `ux-epic-entrega-firmada` (app móvil y vistas web de evidencia, mostrador, teléfonos y corrección de tripulación) con sus `EXPERIENCE.md` y mockups en la carpeta de cada épica. En caso de conflicto, prevalecen [DESIGN.md](DESIGN.md) y [EXPERIENCE.md](EXPERIENCE.md).
- **Historial de exploración:** `.working/color-themes-1..3.html` y `.working/directions-1..4.html`.

## Open questions

| Tema pendiente | Responsable | Cuándo se retoma |
|---|---|---|
| Logotipo corporativo e identidad completa de marca | Usuario / Diseño (`brand-identity`) | Cuando se decida crear la marca definitiva; mientras tanto opera con *Geokontrol*. |
| Confirmar en detalle qué vistas secundarias de `E02` y `E06` sin mapa ocupan ancho completo vs `40/60` | Diseño (`ux-epic`) | Al abrir cada épica correspondiente; `E04` queda resuelto en `ux-epic-combustible`: Combustible sin mapa usa ancho completo con barra lateral ocultable; `E07` queda resuelto en `ux-epic-dispositivos`: Dispositivos sin mapa usa ancho completo con barra lateral ocultable y el tablero `/monitoreo` conserva `40/60`; `E08` queda resuelto en `ux-epic-planeado-contra-real`: `/analisis/planeado-contra-real` usa `40/60` con barra lateral ocultable para `Dueño` y `Supervisor`; `E03` queda resuelto en `ux-epic-entrega-firmada`: la sección web `Entregas` no tiene mapa y usa ancho completo con barra lateral ocultable, y la app móvil del operador usa columna única. |
