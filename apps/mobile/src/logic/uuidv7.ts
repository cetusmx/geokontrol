import * as Crypto from 'expo-crypto';

function hex(byte: number): string {
  return byte.toString(16).padStart(2, '0');
}

/**
 * UUIDv7 (48 bits de tiempo Unix ms + versión 7 + variante RFC 4122 + azar)
 * usando expo-crypto. El dispositivo genera el identificador al nacer el hecho.
 */
export async function generateUuidV7(now: Date = new Date()): Promise<string> {
  const random = await Crypto.getRandomBytesAsync(10);
  const bytes = new Uint8Array(16);
  let timestamp = BigInt(Math.max(0, Math.trunc(now.getTime())));
  for (let index = 5; index >= 0; index -= 1) {
    bytes[index] = Number(timestamp & 0xffn);
    timestamp >>= 8n;
  }
  for (let index = 0; index < 10; index += 1) {
    bytes[6 + index] = random[index] ?? 0;
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hexBytes = Array.from(bytes, hex);
  return [
    hexBytes.slice(0, 4).join(''),
    hexBytes.slice(4, 6).join(''),
    hexBytes.slice(6, 8).join(''),
    hexBytes.slice(8, 10).join(''),
    hexBytes.slice(10, 16).join(''),
  ].join('-');
}
