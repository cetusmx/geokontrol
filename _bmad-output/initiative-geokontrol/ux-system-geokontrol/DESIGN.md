---
name: Geokontrol
description: Sistema visual operativo para trazabilidad de entregas, despacho de flota, combustible y app en ruta sobre Tailwind CSS.
status: final
updated: "2026-12-06"
colors:
  surface: '#F4F7FA'
  card: '#FFFFFF'
  muted: '#E6ECF2'
  ink: '#0F172A'
  ink-muted: '#475569'
  primary: '#0B4F8A'
  primary-foreground: '#FFFFFF'
  accent: '#0B6E6D'
  accent-foreground: '#FFFFFF'
  border: '#CBD5E1'
  focus-ring: '#0B4F8A'
  route-deviation: '#DC2626'
  ok-bg: '#D1FAE5'
  ok-foreground: '#065F46'
  warn-bg: '#FEF3C7'
  warn-foreground: '#78350F'
  danger-bg: '#FEE2E2'
  danger-foreground: '#991B1B'
  surface-dark: '#0B121B'
  card-dark: '#121C29'
  muted-dark: '#192638'
  ink-dark: '#E8EEF5'
  ink-muted-dark: '#9FB0C4'
  primary-dark: '#5AA9F0'
  primary-foreground-dark: '#091624'
  accent-dark: '#2EC4B6'
  accent-foreground-dark: '#081C1A'
  border-dark: '#233246'
  focus-ring-dark: '#5AA9F0'
  route-deviation-dark: '#F87171'
  ok-bg-dark: '#0E2E24'
  ok-foreground-dark: '#6EE7B7'
  warn-bg-dark: '#2B200B'
  warn-foreground-dark: '#FCD34D'
  danger-bg-dark: '#321318'
  danger-foreground-dark: '#FCA5A5'
typography:
  note: 'Web usa la pila sans-serif de Tailwind; apps/mobile (React Native) hereda la fuente del sistema en dp con tabular-nums cuando el dispositivo lo soporta.'
  display:
    fontFamily: 'Inter, system-ui, sans-serif'
    fontSize: 22px
    fontWeight: '700'
    lineHeight: '1.2'
    letterSpacing: -0.02em
  heading:
    fontFamily: 'Inter, system-ui, sans-serif'
    fontSize: 16px
    fontWeight: '700'
    lineHeight: '1.3'
    letterSpacing: -0.01em
  body:
    fontFamily: 'Inter, system-ui, sans-serif'
    fontSize: 14px
    fontWeight: '400'
    lineHeight: '1.45'
  caption:
    fontFamily: 'Inter, system-ui, sans-serif'
    fontSize: 12px
    fontWeight: '600'
    lineHeight: '1.35'
  mono:
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
    fontSize: 13px
    fontWeight: '600'
    lineHeight: '1.4'
rounded:
  sm: 4px
  md: 8px
  lg: 12px
  full: 9999px
spacing:
  '1': 4px
  '2': 8px
  '3': 12px
  '4': 16px
  '6': 24px
  '8': 32px
  sidebar-width: 205px
  touch-min: 44px
components:
  brand-badge:
    size: 26px
    background: '{colors.primary}'
    foreground: '{colors.primary-foreground}'
    radius: '{rounded.md}'
  button-primary:
    background: '{colors.primary}'
    foreground: '{colors.primary-foreground}'
    radius: '{rounded.md}'
  button-accent:
    background: '{colors.accent}'
    foreground: '{colors.accent-foreground}'
    radius: '{rounded.md}'
  card-surface:
    background: '{colors.card}'
    border: '{colors.border}'
    radius: '{rounded.lg}'
  data-table:
    background: '{colors.card}'
    row-active-background: '{colors.muted}'
    row-active-outline: '{colors.primary}'
    border: '{colors.border}'
  detail-drawer:
    background: '{colors.surface}'
    border: '{colors.border}'
    accent-border: '{colors.primary}'
    radius: '{rounded.lg}'
  pin-result-card:
    radius: '{rounded.lg}'
    ok-background: '{colors.ok-bg}'
    ok-foreground: '{colors.ok-foreground}'
    warn-background: '{colors.warn-bg}'
    warn-foreground: '{colors.warn-foreground}'
    danger-background: '{colors.danger-bg}'
    danger-foreground: '{colors.danger-foreground}'
  mobile-stop-card:
    background: '{colors.card}'
    border: '{colors.border}'
    radius: '{rounded.lg}'
  map-legend:
    background: '{colors.card}'
    border: '{colors.border}'
    radius: '{rounded.md}'
  alert-banner-warn:
    background: '{colors.warn-bg}'
    foreground: '{colors.warn-foreground}'
    border: '{colors.border}'
  alert-banner-danger:
    background: '{colors.danger-bg}'
    foreground: '{colors.danger-foreground}'
    border: '{colors.border}'
  status-pill:
    radius: '{rounded.full}'
    ok-background: '{colors.ok-bg}'
    ok-foreground: '{colors.ok-foreground}'
    warn-background: '{colors.warn-bg}'
    warn-foreground: '{colors.warn-foreground}'
    danger-background: '{colors.danger-bg}'
    danger-foreground: '{colors.danger-foreground}'
    neutral-background: '{colors.muted}'
    neutral-foreground: '{colors.ink}'
  signature-pad:
    background: '{colors.surface}'
    border: '{colors.border}'
    radius: '{rounded.lg}'
  focus-ring:
    color: '{colors.focus-ring}'
    color-dark: '{colors.focus-ring-dark}'
    width: 2px
---

# Geokontrol — Sistema de Diseño (`DESIGN.md`)

> Contrato visual canónico de `initiative-geokontrol`. En caso de conflicto con prototipos o bocetos, prevalecen `DESIGN.md` y [EXPERIENCE.md](EXPERIENCE.md). Referencias visuales aprobadas: [system-direction.html](mockups/system-direction.html) y [color-themes.html](mockups/color-themes.html).

## Brand & Style

Geokontrol es una plataforma operativa de logística y reparto regional para ferretería de materiales para construcción. Adopta una postura visual de **Cartografía Táctica** construida como delta sobre **Tailwind CSS**: limpia, sobria y de alto contraste práctico bajo luz de mostrador y cabina. El logotipo corporativo queda diferido para una fase posterior; la interfaz usa la marca tipográfica temporal *Geokontrol* acompañada de `brand-badge` (`26px x 26px`, `{rounded.md}`, relleno `{colors.primary}`).

## Colors

Paleta **Cartografía Táctica** (explorada y seleccionada en [color-themes.html](mockups/color-themes.html)) disponible en **Modo Día** y **Modo Noche**:

- **Superficie cartográfica (`{colors.surface}` `#F4F7FA`, `{colors.card}` `#FFFFFF`, `{colors.muted}` `#E6ECF2`):** fondo frío ligero que evita competir con Google Maps Platform y sostiene contraste `16.6:1` contra `{colors.ink}` (`#0F172A`).
- **Primario cobalto (`{colors.primary}` `#0B4F8A` / `{colors.primary-foreground}` `#FFFFFF`, `8.4:1`):** acción principal de cada pantalla, elemento activo de navegación, foco de teclado (`{colors.focus-ring}`) y trazo de ruta planeada.
- **Acento teal GPS (`{colors.accent}` `#0B6E6D` / `{colors.accent-foreground}` `#FFFFFF`, `6.06:1`):** acciones secundarias de mapa, pin verificado y trayectoria real en corredor normal.
- **Desvío en mapa (`{colors.route-deviation}` `#DC2626` / `{colors.route-deviation-dark}` `#F87171`):** trazo de trayectoria real cuando sale del corredor planeado.
- **Modo Noche (`*-dark`):** superficie `#0B121B` con tinta `#E8EEF5` (`16.1:1`), primario `#5AA9F0` (`7.26:1`) y acento `#2EC4B6` (`8.13:1`).
- **Semánticos operativos:** `ok-bg`/`ok-foreground` para ruta disponible, entrega firmada o veredicto completo; `warn-bg`/`warn-foreground` para demora, cola offline, reparto o métrica incompleta; `danger-bg`/`danger-foreground` para fuera de cobertura, desvío del corredor o alerta crítica.

## Typography

En web hereda la pila sans-serif de **Tailwind CSS** (`Inter, system-ui, sans-serif`); en `apps/mobile` (**React Native**) hereda la tipografía del sistema operativo con escala equivalente en `dp` y cifras tabulares cuando la plataforma lo soporta:

- **Display (`{typography.display}`):** `22px` peso `700` para títulos de vista.
- **Heading (`{typography.heading}`):** `16px` peso `700` para encabezados de tarjetas y detalle desplegable.
- **Body (`{typography.body}`):** `14px` peso `400` con `tabular-nums` obligatorio en ETA, minutos, kilómetros y litros.
- **Caption (`{typography.caption}`):** `12px` peso `600` en mayúsculas cortas para etiquetas de KPI y encabezados de tabla densa.
- **Mono (`{typography.mono}`):** `13px` peso `600` para folios ERP, IMEI, fuente de telemetría e IDs de viaje.

## Layout & Spacing

Escala base de **Tailwind (`4px`)**. En web de escritorio, toda vista con mapa aplica una proporción fija **40% panel operativo izquierdo / 60% mapa derecho**:

- **Vendedor (`apps/web`):** barra superior compacta sin barra lateral; el área completa se divide `40% / 60%`.
- **Supervisor y Dueño (`apps/web`):** barra lateral izquierda colapsable (`{spacing.sidebar-width}` `205px`) que el usuario oculta o muestra en cualquier momento para trabajar a todo lo ancho en la misma proporción `40% / 60%`. En pantallas estrechas, el menú lateral colapsa arriba y las columnas apilan verticalmente.
- **Operador (`apps/mobile`):** columna única vertical con objetivo táctil mínimo `{spacing.touch-min}` (`44px`, `48px` en CTAs principales).

## Elevation & Depth

Superficies planas definidas por borde nítido (`1px solid {colors.border}`) sobre `{colors.surface}`. No se usan sombras decorativas ni degradados; la elevación se reserva para `map-legend` y diálogos modales únicos.

## Shapes

Esquinas técnicas de herramienta operativa: `{rounded.sm}` (`4px`) en insignias internas, `{rounded.md}` (`8px`) en botones, campos, `map-legend`, `brand-badge` y filas activas, `{rounded.lg}` (`12px`) en tarjetas, contenedores, `pin-result-card`, `mobile-stop-card` y `signature-pad`, y `{rounded.full}` (`9999px`) exclusivamente en `status-pill`.

## Components

Hereda los utilitarios de **Tailwind CSS** y define como delta de marca:

- **Distintivo temporal (`brand-badge`):** cuadrado de `26px`, fondo `{colors.primary}`, texto `{colors.primary-foreground}` y radio `{rounded.md}`.
- **Botón primario y acento (`button-primary`, `button-accent`):** relleno `{colors.primary}` o `{colors.accent}`, altura mínima `36px` en web y `48px` en CTA móvil.
- **Tarjeta y contenedor (`card-surface`):** fondo `{colors.card}`, borde `1px solid {colors.border}`, radio `{rounded.lg}`.
- **Tabla maestra densa (`data-table`):** filas compactas sobre `{colors.card}` con resaltado activo en `{colors.muted}` y contorno `{colors.primary}`.
- **Detalle desplegable en línea (`detail-drawer`):** tarjeta sobre `{colors.surface}` con borde izquierdo de `4px` en `{colors.primary}` debajo de la fila seleccionada.
- **Resultado de validación vial (`pin-result-card`):** contenedor en `{rounded.lg}` que toma pares `ok`, `warn` o `danger` según respuesta de OSRM.
- **Tarjeta de parada móvil (`mobile-stop-card`):** contenedor en `{colors.card}` con borde `{colors.border}` y separación vertical de `8px`.
- **Leyenda flotante del mapa (`map-legend`):** caja compacta en `{colors.card}` con borde `{colors.border}` y radio `{rounded.md}`.
- **Franja de avisos (`alert-banner-warn`, `alert-banner-danger`):** barra superior de ancho completo exclusiva para avisos en sesión web (`D-8`).
- **Píldora de estado (`status-pill`):** radio `{rounded.full}` con variantes `ok`, `warn`, `danger` y `neutral`.
- **Área de firma táctil (`signature-pad`):** borde punteado `2px` en `{colors.border}`, altura mínima `92px` en móvil.
- **Anillo de foco (`focus-ring`):** contorno visible de `2px` en `{colors.focus-ring}` (`{colors.focus-ring-dark}` en noche) para navegación por teclado.

## Do's and Don'ts

- **Sí:** mantener la proporción `40% / 60%` y mostrar cifras operativas con `tabular-nums`.
- **Sí:** distinguir ruta planeada (`{colors.primary}`) de trayectoria real (`{colors.accent}`) y desvío (`{colors.route-deviation}`).
- **No:** usar fondos saturados, degradados o tarjetas con sombras pesadas junto al mapa.
- **No:** mostrar combustible como medición directa ni ocultar etiquetas de métrica incompleta.
