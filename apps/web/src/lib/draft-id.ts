function randomBytes(size: number): Uint8Array {
  const bytes = new Uint8Array(size);
  const source = globalThis.crypto;
  if (source && typeof source.getRandomValues === 'function') {
    source.getRandomValues(bytes);
    return bytes;
  }
  // Entorno sin Web Crypto (algunas pruebas): suficiente para identificar un armado.
  for (let index = 0; index < size; index += 1) {
    bytes[index] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

/**
 * UUIDv7 generado en el navegador para identificar el armado antes de tocar el
 * servidor (AD-24): el prefijo es el instante, así que ordena por llegada.
 */
export function uuidv7(now: number = Date.now()): string {
  const bytes = randomBytes(16);
  const timestamp = BigInt(Math.trunc(now));
  for (let index = 0; index < 6; index += 1) {
    const shift = BigInt(8 * (5 - index));
    bytes[index] = Number((timestamp >> shift) & 0xffn);
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;

  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}
