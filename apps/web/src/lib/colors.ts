/** Paleta fija de seis colores por envío; no se persiste ni se liga al cliente. */
export const PALETTE_SIZE = 6;

export function paletteColor(index: number): string {
  return `var(--c${(index % PALETTE_SIZE) + 1})`;
}

/**
 * Resuelve un token de `tokens.css` en el tema vigente (día o noche) y cae al
 * literal cuando no hay hoja de estilos disponible, como en las pruebas.
 * Google Maps no acepta `var()` como color de trazo.
 */
export function resolveCssColor(variable: string, fallback: string): string {
  if (typeof window === 'undefined' || !window.getComputedStyle) {
    return fallback;
  }
  const value = window
    .getComputedStyle(window.document.documentElement)
    .getPropertyValue(variable)
    .trim();
  return value.length > 0 ? value : fallback;
}

/** Literales de respaldo de la paleta, alineados con `tokens.css`. */
export const PALETTE_FALLBACKS = ['#B45309', '#6D28D9', '#0F766E', '#BE185D', '#4D7C0F', '#7C2D12'];

export function resolvePaletteColor(index: number): string {
  const position = index % PALETTE_SIZE;
  return resolveCssColor(`--c${position + 1}`, PALETTE_FALLBACKS[position]!);
}
